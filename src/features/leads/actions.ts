"use server";

import { and, eq, exists, inArray, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/src/db";
import {
  auditLogs,
  followups,
  customers,
  leadQueries,
  leadSources,
  leads,
  packages,
  priorityEnum,
  tasks,
  userLeadCategories,
  users,
} from "@/src/db/schema";
import { can } from "@/src/lib/auth/rbac";
import { getSession } from "@/src/lib/auth/session";
import { z } from "zod";
import { normalizeCsvHeader, parseCsv } from "./csv";
import {
  createLeadSchema,
  leadCategorySchema,
  parseLeadCategory,
  leadStatusSchema,
} from "./schemas";
import { staffLeadAccessCondition, staffFollowUpAccessCondition } from "./access";
import { readCsvSourceData, readManualSourceData } from "./source-fields";

export type LeadActionState = {
  error: string | null;
  success: boolean;
};

export type LeadImportState = {
  error: string | null;
  imported: number;
  skipped: number;
  errors: string[];
};

export type FollowUpScheduleState = {
  error: string | null;
  success: boolean;
};

type LeadDraft = ReturnType<typeof createLeadSchema.parse>;

const initialImportState: LeadImportState = {
  error: null,
  imported: 0,
  skipped: 0,
  errors: [],
};

const followUpTypes = ["CALL", "WHATSAPP", "EMAIL", "MEETING", "TASK"] as const;

const scheduleFollowUpSchema = z.object({
  leadId: z.uuid(),
  dueAt: z
    .array(z.string().trim().min(1, "Choose a follow-up date and time.").max(40))
    .min(1, "Add at least one follow-up time.")
    .max(20, "You can schedule up to 20 follow-up times at once."),
  type: z.enum(followUpTypes),
  priority: z.enum(priorityEnum.enumValues),
  notes: z.string().trim().max(2000, "Notes must be 2000 characters or fewer."),
});

function parseFollowUpDate(value?: string) {
  if (!value) return null;
  if (!value.includes("T")) return undefined;

  const hasTimezone = /(?:Z|[+-]\d{2}:\d{2})$/i.test(value);
  const dateValue = hasTimezone
    ? value
    : `${value}${value.length === 16 ? ":00" : ""}+05:30`;
  const parsed = new Date(dateValue);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

function cellAtAny(row: string[], headerIndexes: Map<string, number>, names: string[]) {
  for (const name of names) {
    const value = cellAt(row, headerIndexes, name);
    if (value) return value;
  }
  return "";
}

function parseLeadStatus(value: string) {
  const normalized = value.trim().toUpperCase().replace(/[\s-]+/g, "_");
  const aliases: Record<string, string> = {
    OPEN: "NEW",
    NEW_LEAD: "NEW",
    IN_PROGRESS: "CONTACTED",
    IN_PROGRESS_CONTACT: "CONTACTED",
    CONVERTED: "WON",
    CLOSED_WON: "WON",
    CLOSED_LOST: "LOST",
    SPAM: "JUNK",
  };
  const candidate = aliases[normalized] ?? normalized;
  const parsed = leadStatusSchema.safeParse(candidate);
  return parsed.success ? parsed.data : "NEW";
}

function parseBudget(value: string) {
  const normalized = value.trim().replace(/^(?:₹|INR)\s*/i, "").replace(/,/g, "");
  return /^\d+$/.test(normalized) ? normalized : "";
}

function normalizePhoneForDedupe(value: string) {
  return value.replace(/\D/g, "");
}

async function validateLeadReferences(draft: LeadDraft) {
  let sourceId: string | null = draft.sourceId ?? null;
  let packageId: string | null = draft.packageId ?? null;
  let packagePrice: number | null = null;

  if (sourceId) {
    const [source] = await db
      .select({ id: leadSources.id })
      .from(leadSources)
      .where(
        and(
          eq(leadSources.id, sourceId),
          eq(leadSources.active, true),
          isNull(leadSources.deletedAt),
        ),
      )
      .limit(1);
    if (!source) return { error: "Choose an active lead source." as const };
  }

  if (packageId) {
    const [selectedPackage] = await db
      .select({ id: packages.id, price: packages.price })
      .from(packages)
      .where(
        and(
          eq(packages.id, packageId),
          eq(packages.status, "ACTIVE"),
          isNull(packages.deletedAt),
        ),
      )
      .limit(1);
    if (!selectedPackage) {
      return { error: "Choose an active package." as const };
    }
    packageId = selectedPackage.id;
    packagePrice = selectedPackage.price;
  }

  sourceId = sourceId ?? null;
  return { sourceId, packageId, packagePrice };
}

async function insertLead(draft: LeadDraft, userId: string) {
  const references = await validateLeadReferences(draft);
  if ("error" in references) return { error: references.error };

  const [createdLead] = await db
    .insert(leads)
    .values({
      name: draft.name,
      phone: draft.phone,
      alternatePhone: draft.alternatePhone,
      market: "DOMESTIC",
      serviceType: null,
      category: draft.category ?? null,
      email: draft.email,
      company: draft.company,
      city: draft.city,
      description: draft.description,
      sourceData: Object.keys(draft.sourceData).length ? draft.sourceData : null,
      sourceId: references.sourceId,
      packageId: references.packageId,
      budget: draft.budget ?? references.packagePrice,
      status: draft.status,
      priority: draft.priority,
      isExisting: draft.category !== null,
      createdBy: userId,
    })
    .onConflictDoNothing()
    .returning({ id: leads.id });

  if (!createdLead) return { error: "A lead with this phone number already exists." };

  const nextFollowUpAt = parseFollowUpDate(draft.nextFollowUpAt);
  if (draft.nextFollowUpAt && !nextFollowUpAt) {
    return { error: "Enter the next follow-up as a valid date and time." };
  }
  if (nextFollowUpAt) {
    await db.insert(followups).values({
      leadId: createdLead.id,
      assignedTo: userId,
      type: "CALL",
      dueAt: nextFollowUpAt,
      priority: draft.priority,
      createdBy: userId,
    });
    await db
      .update(leads)
      .set({ isExisting: true, updatedAt: new Date(), version: sql`${leads.version} + 1` })
      .where(eq(leads.id, createdLead.id));
  }

  return { error: null };
}

export async function createLeadAction(
  _previousState: LeadActionState,
  formData: FormData,
): Promise<LeadActionState> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!can(session.role, "leads.create")) {
    return { error: "You do not have permission to create leads.", success: false };
  }

  const parsed = createLeadSchema.safeParse({
    name: formData.get("name"),
    phone: formData.get("phone"),
    alternatePhone: formData.get("alternatePhone"),
    category: formData.get("category"),
    email: formData.get("email"),
    company: formData.get("company"),
    city: formData.get("city"),
    description: formData.get("description"),
    sourceData: readManualSourceData(formData),
    status: formData.get("status"),
    sourceId: formData.get("sourceId"),
    packageId: formData.get("packageId"),
    budget: formData.get("budget"),
    priority: formData.get("priority"),
    nextFollowUpAt: formData.get("nextFollowUpAt"),
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Check the lead details and try again.",
      success: false,
    };
  }
  if (!parsed.data.category) {
    return { error: "Select a lead category.", success: false };
  }

  const nextFollowUpAt = parseFollowUpDate(parsed.data.nextFollowUpAt);
  if (parsed.data.nextFollowUpAt && !nextFollowUpAt) {
    return { error: "Enter the next follow-up as a valid date and time.", success: false };
  }

  const result = await insertLead(parsed.data, session.userId);
  if (result.error) return { error: result.error, success: false };

  revalidatePath("/leads");
  return { error: null, success: true };
}

export async function scheduleLeadFollowUpAction(
  _previousState: FollowUpScheduleState,
  formData: FormData,
): Promise<FollowUpScheduleState> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!can(session.role, "leads.edit") && !can(session.role, "tasks.manage")) {
    return { error: "You do not have permission to schedule follow-ups.", success: false };
  }

  const parsed = scheduleFollowUpSchema.safeParse({
    leadId: formData.get("leadId"),
    dueAt: formData.getAll("dueAt"),
    type: formData.get("type"),
    priority: formData.get("priority"),
    notes: formData.get("notes") ?? "",
  });
  if (!parsed.success) {
    return {
      error: parsed.error.issues[0]?.message ?? "Check the follow-up details and try again.",
      success: false,
    };
  }

  const dueAtValues = parsed.data.dueAt.map(parseFollowUpDate);
  if (!dueAtValues.every((dueAt): dueAt is Date => dueAt instanceof Date)) {
    return { error: "Enter valid follow-up dates and times.", success: false };
  }
  const now = Date.now();
  if (dueAtValues.some((dueAt) => dueAt.getTime() <= now)) {
    return { error: "Choose future follow-up dates and times.", success: false };
  }
  if (new Set(dueAtValues.map((dueAt) => dueAt.getTime())).size !== dueAtValues.length) {
    return { error: "Each follow-up time must be unique.", success: false };
  }

  const [lead] = await db
    .select({ id: leads.id })
    .from(leads)
    .where(
      and(
        eq(leads.id, parsed.data.leadId),
        isNull(leads.deletedAt),
        session.role === "STAFF" ? staffLeadAccessCondition(session.userId) : undefined,
      ),
    )
    .limit(1);
  if (!lead) {
    return { error: "This lead was not found, is no longer active, or is outside your access.", success: false };
  }

  await db.insert(followups).values(
    dueAtValues.map((dueAt) => ({
      leadId: lead.id,
      assignedTo: session.userId,
      type: parsed.data.type,
      dueAt,
      priority: parsed.data.priority,
      outcomeNote: parsed.data.notes || null,
      createdBy: session.userId,
    })),
  );
  await db
    .update(leads)
    .set({ isExisting: true, updatedAt: new Date(), version: sql`${leads.version} + 1` })
    .where(eq(leads.id, lead.id));

  revalidatePath("/leads");
  revalidatePath(`/leads/${lead.id}`);
  revalidatePath("/follow-ups");
  return { error: null, success: true };
}

export async function completeLeadFollowUpAction(formData: FormData) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!can(session.role, "leads.edit") && !can(session.role, "tasks.manage")) {
    throw new Error("You do not have permission to complete follow-ups.");
  }

  const parsed = z
    .object({ followUpId: z.uuid() })
    .safeParse({ followUpId: formData.get("followUpId") });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid follow-up.");
  }

  const [completedFollowUp] = await db
    .update(followups)
    .set({
      status: "COMPLETED",
      updatedAt: new Date(),
    })
    .where(
      and(
        eq(followups.id, parsed.data.followUpId),
        inArray(followups.status, ["PENDING", "RESCHEDULED"]),
        isNull(followups.deletedAt),
        session.role === "STAFF" ? staffFollowUpAccessCondition(session.userId) : undefined,
      ),
    )
    .returning({ leadId: followups.leadId });
  if (!completedFollowUp) {
    throw new Error("This follow-up was not found or is no longer open.");
  }

  revalidatePath("/follow-ups");
  revalidatePath("/leads");
  if (completedFollowUp.leadId) {
    revalidatePath(`/leads/${completedFollowUp.leadId}`);
  }
}

export async function updateLeadStatusAction(formData: FormData) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!can(session.role, "leads.edit")) {
    throw new Error("You do not have permission to update lead stages.");
  }

  const parsed = z
    .object({
      leadId: z.uuid(),
      status: leadStatusSchema,
    })
    .safeParse({
      leadId: formData.get("leadId"),
      status: formData.get("status"),
    });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid lead stage.");
  }

  const [updatedLead] = await db
    .update(leads)
    .set({
      status: parsed.data.status,
      updatedBy: session.userId,
      updatedAt: new Date(),
      version: sql`${leads.version} + 1`,
    })
    .where(and(eq(leads.id, parsed.data.leadId), isNull(leads.deletedAt)))
    .returning({ id: leads.id });
  if (!updatedLead) throw new Error("This lead was not found or is no longer active.");

  revalidatePath("/leads");
  revalidatePath(`/leads/${updatedLead.id}`);
}

export async function permanentlyDeleteLeadAction(formData: FormData) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "SUPER_ADMIN") {
    throw new Error("Only a super admin can permanently delete leads.");
  }

  const parsed = z
    .object({
      leadId: z.uuid(),
      confirmName: z.string().trim().min(1).max(150),
    })
    .safeParse({
      leadId: formData.get("leadId"),
      confirmName: formData.get("confirmName"),
    });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid lead deletion request.");
  }

  const [lead] = await db
    .select({ id: leads.id, name: leads.name })
    .from(leads)
    .where(and(eq(leads.id, parsed.data.leadId), isNull(leads.deletedAt)))
    .limit(1);
  if (!lead) throw new Error("This lead was not found or is no longer active.");
  if (parsed.data.confirmName !== lead.name) {
    throw new Error("The lead name confirmation does not match.");
  }

  const activeLead = db
    .select({ id: leads.id })
    .from(leads)
    .where(
      and(
        eq(leads.id, lead.id),
        eq(leads.name, lead.name),
        isNull(leads.deletedAt),
      ),
    );
  const [, , , deletedLeads] = await db.batch([
    db
      .select({ id: leads.id })
      .from(leads)
      .where(
        and(
          eq(leads.id, lead.id),
          eq(leads.name, lead.name),
          isNull(leads.deletedAt),
        ),
      )
      .for("update"),
    db
      .update(tasks)
      .set({ leadId: null, updatedAt: new Date() })
      .where(and(eq(tasks.leadId, lead.id), exists(activeLead))),
    db
      .update(customers)
      .set({ sourceLeadId: null, updatedAt: new Date() })
      .where(and(eq(customers.sourceLeadId, lead.id), exists(activeLead))),
    db
      .delete(leads)
      .where(
        and(
          eq(leads.id, lead.id),
          eq(leads.name, lead.name),
          isNull(leads.deletedAt),
        ),
      )
      .returning({ id: leads.id }),
  ]);
  if (deletedLeads.length === 0) {
    throw new Error("This lead changed before it could be deleted. Refresh and try again.");
  }

  revalidatePath("/leads");
  revalidatePath(`/leads/${lead.id}`);
  revalidatePath("/dashboard");
}

export async function bulkDeleteLeadsAction(leadIds: string[]) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!can(session.role, "leads.delete")) {
    return { error: "You do not have permission to delete leads.", deleted: 0 };
  }

  const parsed = z.array(z.uuid()).min(1).max(50).safeParse(leadIds);
  if (!parsed.success) {
    return { error: "Select between 1 and 50 valid leads.", deleted: 0 };
  }
  const uniqueIds = [...new Set(parsed.data)];
  if (uniqueIds.length !== parsed.data.length) {
    return { error: "The selection contains duplicate leads. Refresh and try again.", deleted: 0 };
  }

  const activeTaskLeads = db
    .select({ id: leads.id })
    .from(leads)
    .where(
      and(
        eq(leads.id, tasks.leadId),
        inArray(leads.id, uniqueIds),
        isNull(leads.deletedAt),
      ),
    );
  const activeCustomerLeads = db
    .select({ id: leads.id })
    .from(leads)
    .where(
      and(
        eq(leads.id, customers.sourceLeadId),
        inArray(leads.id, uniqueIds),
        isNull(leads.deletedAt),
      ),
    );
  const [, , , deletedLeads] = await db.batch([
    db
      .select({ id: leads.id })
      .from(leads)
      .where(and(inArray(leads.id, uniqueIds), isNull(leads.deletedAt)))
      .for("update"),
    db
      .update(tasks)
      .set({ leadId: null, updatedAt: new Date() })
      .where(and(inArray(tasks.leadId, uniqueIds), exists(activeTaskLeads))),
    db
      .update(customers)
      .set({ sourceLeadId: null, updatedAt: new Date() })
      .where(and(inArray(customers.sourceLeadId, uniqueIds), exists(activeCustomerLeads))),
    db
      .delete(leads)
      .where(and(inArray(leads.id, uniqueIds), isNull(leads.deletedAt)))
      .returning({ id: leads.id }),
  ]);
  if (deletedLeads.length === 0) {
    return { error: "None of the selected leads are still active. Refresh and try again.", deleted: 0 };
  }

  revalidatePath("/leads");
  revalidatePath("/dashboard");
  return { error: null, deleted: deletedLeads.length };
}

export async function assignLeadAction(formData: FormData) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!can(session.role, "leads.assign")) {
    throw new Error("You do not have permission to assign leads.");
  }

  const parsed = z
    .object({
      leadId: z.uuid(),
      assignedTo: z.union([z.uuid(), z.literal("")]),
    })
    .safeParse({
      leadId: formData.get("leadId"),
      assignedTo: formData.get("assignedTo"),
    });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid lead assignment.");
  }

  const assigneeId = parsed.data.assignedTo || null;
  const [lead] = await db
    .select({
      category: leads.category,
      assignedTo: leads.assignedTo,
      hasFollowUp: exists(
        db.select({ id: followups.id })
          .from(followups)
          .where(and(eq(followups.leadId, leads.id), isNull(followups.deletedAt))),
      ),
    })
    .from(leads)
    .where(and(eq(leads.id, parsed.data.leadId), isNull(leads.deletedAt)))
    .limit(1);
  if (!lead) throw new Error("This lead was not found or is no longer active.");
  if (session.role === "STAFF" && lead.assignedTo !== session.userId) {
    const categoryAccess = lead.category
      ? await db
          .select({ category: userLeadCategories.category })
          .from(userLeadCategories)
          .where(and(
            eq(userLeadCategories.userId, session.userId),
            eq(userLeadCategories.category, lead.category),
          ))
          .limit(1)
      : [];
    if (!categoryAccess.length) {
      throw new Error("You do not have access to assign this lead.");
    }
  }
  if (assigneeId) {
    const [activeAssignee] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, assigneeId), eq(users.active, true), isNull(users.deletedAt)))
      .limit(1);
    if (!activeAssignee) throw new Error("Choose an active team member.");
  }

  const [updatedLead] = await db
    .update(leads)
    .set({
      assignedTo: assigneeId,
      isExisting: Boolean(assigneeId || lead.category || lead.hasFollowUp),
      updatedBy: session.userId,
      updatedAt: new Date(),
      version: sql`${leads.version} + 1`,
    })
    .where(and(eq(leads.id, parsed.data.leadId), isNull(leads.deletedAt)))
    .returning({ id: leads.id });
  if (!updatedLead) throw new Error("This lead was not found or is no longer active.");

  await db.insert(auditLogs).values({
    actorId: session.userId,
    action: "LEAD_ASSIGNED",
    entityType: "LEAD",
    entityId: updatedLead.id,
    before: { assignedTo: lead.assignedTo },
    after: { assignedTo: assigneeId },
  });

  revalidatePath("/leads");
  revalidatePath(`/leads/${updatedLead.id}`);
}

export async function updateLeadCategoryAction(formData: FormData) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!can(session.role, "leads.edit")) {
    throw new Error("You do not have permission to change lead categories.");
  }

  const parsed = z
    .object({
      leadId: z.uuid(),
      category: z.union([leadCategorySchema, z.literal("")]),
    })
    .safeParse({
      leadId: formData.get("leadId"),
      category: formData.get("category"),
    });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid lead category.");
  }

  const [lead] = await db
    .select({
      category: leads.category,
      assignedTo: leads.assignedTo,
      hasFollowUp: exists(
        db.select({ id: followups.id })
          .from(followups)
          .where(and(eq(followups.leadId, leads.id), isNull(followups.deletedAt))),
      ),
    })
    .from(leads)
    .where(and(eq(leads.id, parsed.data.leadId), isNull(leads.deletedAt)))
    .limit(1);
  if (!lead) throw new Error("This lead was not found or is no longer active.");

  const [updatedLead] = await db
    .update(leads)
    .set({
      category: parsed.data.category || null,
      isExisting: Boolean(parsed.data.category || lead.assignedTo || lead.hasFollowUp),
      updatedBy: session.userId,
      updatedAt: new Date(),
      version: sql`${leads.version} + 1`,
    })
    .where(and(eq(leads.id, parsed.data.leadId), isNull(leads.deletedAt)))
    .returning({ id: leads.id });
  if (!updatedLead) throw new Error("This lead was not found or is no longer active.");

  await db.insert(auditLogs).values({
    actorId: session.userId,
    action: "LEAD_CATEGORY_UPDATED",
    entityType: "LEAD",
    entityId: updatedLead.id,
    before: { category: lead.category },
    after: { category: parsed.data.category || null },
  });

  revalidatePath("/leads");
  revalidatePath(`/leads/${updatedLead.id}`);
}

export async function closeLeadQueryAction(formData: FormData) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!can(session.role, "leads.edit")) {
    throw new Error("You do not have permission to close lead queries.");
  }

  const parsed = z
    .object({ queryId: z.uuid(), leadId: z.uuid() })
    .safeParse({
      queryId: formData.get("queryId"),
      leadId: formData.get("leadId"),
    });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid lead query.");
  }

  const [closedQuery] = await db
    .update(leadQueries)
    .set({
      status: "CLOSED",
      closedAt: new Date(),
      closedBy: session.userId,
    })
    .where(
      and(
        eq(leadQueries.id, parsed.data.queryId),
        eq(leadQueries.leadId, parsed.data.leadId),
        eq(leadQueries.status, "OPEN"),
      ),
    )
    .returning({ id: leadQueries.id });
  if (!closedQuery) throw new Error("This query is already closed or no longer exists.");

  revalidatePath("/leads");
  revalidatePath(`/leads/${parsed.data.leadId}`);
}

export async function createLeadQueryAction(formData: FormData) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!can(session.role, "leads.edit")) {
    throw new Error("You do not have permission to create lead queries.");
  }

  const parsed = z.uuid().safeParse(formData.get("leadId"));
  if (!parsed.success) throw new Error("Invalid lead.");

  const [lead] = await db
    .select({ id: leads.id, assignedTo: leads.assignedTo })
    .from(leads)
    .where(and(eq(leads.id, parsed.data), isNull(leads.deletedAt)))
    .limit(1);
  if (!lead) throw new Error("This lead was not found or is no longer active.");
  if (!lead.assignedTo) throw new Error("Assign this lead to a team member before creating a query.");

  const [createdQuery] = await db
    .insert(leadQueries)
    .values({
      leadId: lead.id,
      assignedTo: lead.assignedTo,
      assignedBy: session.userId,
    })
    .onConflictDoNothing()
    .returning({ id: leadQueries.id });
  if (!createdQuery) throw new Error("This lead already has an open query.");

  revalidatePath("/leads");
  revalidatePath(`/leads/${lead.id}`);
}

function cellAt(row: string[], headerIndexes: Map<string, number>, name: string) {
  const index = headerIndexes.get(name);
  return index === undefined ? "" : (row[index] ?? "").trim();
}

function previewCell(row: string[], headerIndexes: Map<string, number>, name: string) {
  const value = cellAt(row, headerIndexes, name);
  return value.length > 80 ? `${value.slice(0, 77)}...` : value;
}

export async function importLeadsAction(
  _previousState: LeadImportState,
  formData: FormData,
): Promise<LeadImportState> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!can(session.role, "leads.create")) {
    return { ...initialImportState, error: "You do not have permission to import leads." };
  }

  const file = formData.get("file");
  const defaultPackageId = formData.get("defaultPackageId");
  if (!(file instanceof File) || file.size === 0) {
    return { ...initialImportState, error: "Choose a CSV file to import." };
  }
  if (file.size > 512 * 1024) {
    return { ...initialImportState, error: "CSV files must be 512 KB or smaller." };
  }

  let rows: string[][];
  let csvText: string;
  try {
    csvText = (await file.text()).replace(/^\uFEFF/, "");
    const header = csvText.split(/\r?\n/, 1)[0] ?? "";
    const delimiter = header.includes("\t") && !header.includes(",") ? "\t" : ",";
    rows = parseCsv(csvText, delimiter);
  } catch (error) {
    return {
      ...initialImportState,
      error: error instanceof Error ? error.message : "Could not read the CSV file.",
    };
  }

  const nonEmptyRecords = rows
    .map((row, index) => ({ row, rowNumber: index + 1 }))
    .filter(({ row }) => row.some((cell) => cell.trim() !== ""));
  if (nonEmptyRecords.length < 2) {
    return { ...initialImportState, error: "The CSV needs a header row and at least one lead." };
  }
  if (nonEmptyRecords.length > 501) {
    return { ...initialImportState, error: "Import up to 500 leads at a time." };
  }

  const headers = nonEmptyRecords[0].row.map(normalizeCsvHeader);
  const headerIndexes = new Map(headers.map((header, index) => [header, index]));
  const nameColumn = ["name", "fullname"].find((name) => headerIndexes.has(name));
  const phoneColumn = ["phone", "phonenumber", "mobilenumber", "whatsappnumber"].find(
    (name) => headerIndexes.has(name),
  );
  if (!nameColumn || !phoneColumn) {
    return {
      ...initialImportState,
      error: "The file must include Name/Full Name and Phone/Phone Number columns.",
    };
  }

  const [sources, availablePackages] = await Promise.all([
    db
      .select({ id: leadSources.id, name: leadSources.name })
      .from(leadSources)
      .where(and(eq(leadSources.active, true), isNull(leadSources.deletedAt))),
    db
      .select({ id: packages.id, name: packages.name, price: packages.price })
      .from(packages)
      .where(
        and(
          eq(packages.status, "ACTIVE"),
          isNull(packages.deletedAt),
        ),
      ),
  ]);
  const sourceByName = new Map(sources.map((source) => [source.name.toLowerCase(), source]));
  const packageByName = new Map(
    availablePackages.map((availablePackage) => [
      availablePackage.name.toLowerCase(),
      availablePackage,
    ]),
  );
  const defaultPackage =
    typeof defaultPackageId === "string"
      ? availablePackages.find((availablePackage) => availablePackage.id === defaultPackageId)
      : undefined;
  if (defaultPackageId && !defaultPackage) {
    return {
      ...initialImportState,
      error: "Choose an active package.",
    };
  }
  const packagePriceById = new Map(
    availablePackages.map((availablePackage) => [
      availablePackage.id,
      availablePackage.price,
    ]),
  );

  const sheetPhones = [
    ...new Set(
      nonEmptyRecords
        .slice(1)
        .map(({ row }) => normalizePhoneForDedupe(cellAt(row, headerIndexes, phoneColumn)))
        .filter(Boolean),
    ),
  ];
  const existingPhoneRows = sheetPhones.length
    ? await db
        .select({ id: leads.id, phone: leads.phone })
        .from(leads)
        .where(
          and(
            isNull(leads.deletedAt),
            inArray(
              sql<string>`regexp_replace(coalesce(${leads.phone}, ''), '[^0-9]', '', 'g')`,
              sheetPhones,
            ),
          ),
        )
    : [];
  const existingPhones = new Set(
    existingPhoneRows.map(({ phone }) => normalizePhoneForDedupe(phone ?? "")),
  );
  if (existingPhoneRows.length > 0) {
    await db
      .update(leads)
      .set({ isExisting: true })
      .where(
        and(
          inArray(leads.id, existingPhoneRows.map(({ id }) => id)),
          eq(leads.isExisting, false),
        ),
      );
    revalidatePath("/leads");
  }

  const validRows: { rowNumber: number; draft: LeadDraft }[] = [];
  const seenPhones = new Set<string>();
  const errors: string[] = [];
  let errorCount = 0;
  const addError = (message: string) => {
    errorCount += 1;
    if (errors.length < 10) errors.push(message);
  };

  for (const { row, rowNumber } of nonEmptyRecords.slice(1)) {
    const rowPhone = normalizePhoneForDedupe(cellAt(row, headerIndexes, phoneColumn));
    if (existingPhones.has(rowPhone)) {
      addError(`Row ${rowNumber}: This phone number already belongs to a lead. Existing lead skipped.`);
      continue;
    }

    const packageName = cellAt(row, headerIndexes, "package").toLowerCase();
    const sourceName = cellAt(row, headerIndexes, "source").toLowerCase();
    const selectedPackage = packageName
      ? packageByName.get(packageName)
      : defaultPackage;
    const source = sourceName ? sourceByName.get(sourceName) : undefined;

    if (packageName && !selectedPackage) {
      addError(`Row ${rowNumber}: Package "${previewCell(row, headerIndexes, "package")}" was not found or is inactive.`);
      continue;
    }
    if (sourceName && !source) {
      addError(`Row ${rowNumber}: Source "${previewCell(row, headerIndexes, "source")}" was not found or is inactive.`);
      continue;
    }

    const priority = cellAt(row, headerIndexes, "priority").toUpperCase() || "MEDIUM";
    const category = parseLeadCategory(cellAt(row, headerIndexes, "category"));
    if (category.error) {
      addError(`Row ${rowNumber}: ${category.error}`);
      continue;
    }
    const sourceData = readCsvSourceData(nonEmptyRecords[0].row, row);
    const budget = parseBudget(
      cellAtAny(row, headerIndexes, [
        "price",
        "budget",
        "whatisyourapproximatebudgetperperson",
      ]),
    );
    const parsed = createLeadSchema.safeParse({
      name: cellAtAny(row, headerIndexes, ["name", "fullname"]),
      phone: cellAtAny(row, headerIndexes, [
        "phone",
        "phonenumber",
        "mobilenumber",
        "whatsappnumber",
      ]),
      alternatePhone: cellAtAny(row, headerIndexes, [
        "alternatephone",
        "whatsappnumber",
      ]),
      category: category.category,
      email: cellAtAny(row, headerIndexes, ["email", "emailaddress"]),
      company: cellAt(row, headerIndexes, "company"),
      city: cellAt(row, headerIndexes, "city"),
      description: cellAt(row, headerIndexes, "description"),
      sourceData,
      status: parseLeadStatus(cellAt(row, headerIndexes, "leadstatus")),
      sourceId: source?.id,
      packageId: selectedPackage?.id,
      budget,
      priority: ["LOW", "MEDIUM", "HIGH", "HOT"].includes(priority)
        ? priority
        : "MEDIUM",
      nextFollowUpAt: cellAt(row, headerIndexes, "nextfollowup"),
    });
    if (!parsed.success) {
      addError(`Row ${rowNumber}: ${parsed.error.issues[0]?.message ?? "Invalid lead details."}`);
      continue;
    }

    const hasFollowUpTimezone =
      !parsed.data.nextFollowUpAt ||
      /(?:Z|[+-]\d{2}:\d{2})$/i.test(parsed.data.nextFollowUpAt);
    const followUpDate = parseFollowUpDate(parsed.data.nextFollowUpAt);
    if (parsed.data.nextFollowUpAt && (!hasFollowUpTimezone || !followUpDate)) {
      addError(`Row ${rowNumber}: Next Follow-up must be an ISO date/time with timezone.`);
      continue;
    }
    const normalizedPhone = normalizePhoneForDedupe(parsed.data.phone);
    if (seenPhones.has(normalizedPhone)) {
      addError(`Row ${rowNumber}: Phone number is repeated in this CSV.`);
      continue;
    }

    seenPhones.add(normalizedPhone);
    validRows.push({ rowNumber, draft: parsed.data });
  }

  const newRows = validRows.filter(({ draft, rowNumber }) => {
    const normalizedPhone = normalizePhoneForDedupe(draft.phone);
    if (existingPhones.has(normalizedPhone)) {
      addError(`Row ${rowNumber}: This phone number already belongs to a lead. Existing lead skipped.`);
      return false;
    }
    existingPhones.add(normalizedPhone);
    return true;
  });

  if (newRows.length === 0) {
    return {
      error: null,
      imported: 0,
      skipped: nonEmptyRecords.length - 1,
      errors,
    };
  }

  const createdRows = await db
    .insert(leads)
    .values(
      newRows.map(({ draft }, index) => ({
        name: draft.name,
        phone: draft.phone,
        alternatePhone: draft.alternatePhone,
        market: "DOMESTIC",
        serviceType: null,
        category: draft.category ?? null,
        email: draft.email,
        company: draft.company,
        city: draft.city,
        description: draft.description,
        sourceData: Object.keys(draft.sourceData).length ? draft.sourceData : null,
        sourceId: draft.sourceId,
        packageId: draft.packageId,
        budget: draft.budget ?? packagePriceById.get(draft.packageId ?? "") ?? null,
        status: draft.status,
        priority: draft.priority,
        isExisting: draft.category !== null,
        createdBy: session.userId,
        createdAt: new Date(Date.now() + index),
      })),
    )
    .onConflictDoNothing()
    .returning({ id: leads.id, phone: leads.phone });

  const validByPhone = new Map(newRows.map((entry) => [entry.draft.phone, entry]));
  const createdPhones = new Set(createdRows.map((created) => created.phone));
  const conflictRows = newRows.filter(({ draft }) => !createdPhones.has(draft.phone));
  if (conflictRows.length > 0) {
    await db
      .update(leads)
      .set({ isExisting: true })
      .where(
        and(
          isNull(leads.deletedAt),
          inArray(
            sql<string>`regexp_replace(coalesce(${leads.phone}, ''), '[^0-9]', '', 'g')`,
            [...new Set(conflictRows.map(({ draft }) => normalizePhoneForDedupe(draft.phone)))],
          ),
          eq(leads.isExisting, false),
        ),
      );
  }
  for (const entry of conflictRows) {
    addError(`Row ${entry.rowNumber}: This phone number already belongs to a lead. Existing lead skipped.`);
  }

  const followUpValues = createdRows.flatMap((created) => {
    if (!created.phone) {
      throw new Error("CSV import created a lead without its required phone number.");
    }
    const entry = validByPhone.get(created.phone);
    const dueAt = parseFollowUpDate(entry?.draft.nextFollowUpAt);
    if (!entry || !dueAt) return [];
    return [{
      leadId: created.id,
      assignedTo: session.userId,
      type: "CALL",
      dueAt,
      priority: entry.draft.priority,
      createdBy: session.userId,
    }];
  });
  if (followUpValues.length > 0) {
    await db.insert(followups).values(followUpValues);
    await db
      .update(leads)
      .set({ isExisting: true, updatedAt: new Date(), version: sql`${leads.version} + 1` })
      .where(inArray(leads.id, followUpValues.map(({ leadId }) => leadId)));
  }

  revalidatePath("/leads");
  return {
    error: null,
    imported: createdRows.length,
    skipped: nonEmptyRecords.length - 1 - createdRows.length,
    errors:
      errorCount > errors.length
        ? [...errors, `${errorCount - errors.length} more row errors.`]
        : errors,
  };
}
