"use server";

import { and, asc, eq, exists, gt, ilike, inArray, isNull, or, sql } from "drizzle-orm";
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
import {
  createLeadSchema,
  leadCategorySchema,
  parseLeadCategory,
  leadStatusSchema,
} from "./schemas";
import { staffLeadAccessCondition, staffFollowUpAccessCondition } from "./access";
import { readImportSourceData, readManualSourceData } from "./source-fields";
import {
  autoMapLeadImportColumns,
  leadImportColumnValues,
  type LeadImportColumn,
  type LeadImportTarget,
} from "./import-mapping";
import { normalizeImportPriority, parseLeadImportFile } from "./import-parser";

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

export type LeadImportPreviewState = {
  error: string | null;
  fileName: string | null;
  sheetName: string | null;
  headers: string[];
  sampleRows: string[][];
  autoMapping: LeadImportColumn[];
  totalRows: number;
};

export async function searchLeadAssigneesAction(input: {
  query: string;
  leadId?: string;
  after?: { id: string; fullName: string } | null;
}) {
  const parsed = z.object({
    query: z.string().trim().max(100),
    leadId: z.uuid().optional(),
    after: z.object({ id: z.uuid(), fullName: z.string().max(150) }).nullable().optional(),
  }).safeParse(input);
  if (!parsed.success || (parsed.data.query.length === 1)) {
    return { users: [], nextCursor: null };
  }

  const session = await getSession();
  if (!session || !can(session.role, "leads.view")) return { users: [], nextCursor: null };
  if (parsed.data.leadId && !can(session.role, "leads.assign")) return { users: [], nextCursor: null };

  if (parsed.data.leadId) {
    const [lead] = await db
      .select({ category: leads.category, assignedTo: leads.assignedTo })
      .from(leads)
      .where(and(eq(leads.id, parsed.data.leadId), isNull(leads.deletedAt)))
      .limit(1);
    if (!lead) return { users: [], nextCursor: null };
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
      if (!categoryAccess.length) return { users: [], nextCursor: null };
    }
  }

  const conditions = [
    eq(users.active, true),
    isNull(users.deletedAt),
  ];
  if (parsed.data.query.length >= 2) {
    conditions.push(or(
      ilike(users.fullName, `%${parsed.data.query}%`),
      ilike(users.username, `%${parsed.data.query}%`),
    )!);
  }
  if (parsed.data.after) {
    conditions.push(or(
      gt(users.fullName, parsed.data.after.fullName),
      and(eq(users.fullName, parsed.data.after.fullName), gt(users.id, parsed.data.after.id)),
    )!);
  }
  const rows = await db
    .selectDistinct({ id: users.id, fullName: users.fullName, username: users.username })
    .from(users)
    .leftJoin(userLeadCategories, eq(userLeadCategories.userId, users.id))
    .where(and(...conditions))
    .orderBy(asc(users.fullName), asc(users.id))
    .limit(51);
  const page = rows.slice(0, 50);
  const lastUser = page[page.length - 1];
  return {
    users: page,
    nextCursor: rows.length > 50 && lastUser
      ? { id: lastUser.id, fullName: lastUser.fullName }
      : null,
  };
}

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

const importFileLimit = 512 * 1024;
const leadImportMappingSchema = z.array(z.enum(leadImportColumnValues)).max(200);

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
      state: draft.state,
      country: draft.country,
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
  revalidatePath("/dashboard");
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

function getLeadImportFile(formData: FormData) {
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) {
    return { file: null, error: "Choose a CSV, TSV, or Excel .xlsx file." };
  }
  if (file.size > importFileLimit) {
    return { file: null, error: "Import files must be 512 KB or smaller." };
  }
  return { file, error: null };
}

function mappedCell(
  row: string[],
  mapping: LeadImportColumn[],
  target: LeadImportTarget,
) {
  for (let index = 0; index < mapping.length; index += 1) {
    if (mapping[index] !== target) continue;
    const value = row[index]?.trim() ?? "";
    if (value) return value;
  }
  return "";
}

export async function previewLeadImportAction(
  formData: FormData,
): Promise<LeadImportPreviewState> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!can(session.role, "leads.create")) {
    return {
      error: "You do not have permission to import leads.",
      fileName: null,
      sheetName: null,
      headers: [],
      sampleRows: [],
      autoMapping: [],
      totalRows: 0,
    };
  }

  const { file, error } = getLeadImportFile(formData);
  if (error || !file) {
    return {
      error: error ?? "Choose a CSV, TSV, or Excel .xlsx file.",
      fileName: null,
      sheetName: null,
      headers: [],
      sampleRows: [],
      autoMapping: [],
      totalRows: 0,
    };
  }

  let sheet: Awaited<ReturnType<typeof parseLeadImportFile>>;
  try {
    sheet = await parseLeadImportFile(file);
  } catch (error) {
    return {
      error: error instanceof Error ? error.message : "Could not read the import file.",
      fileName: null,
      sheetName: null,
      headers: [],
      sampleRows: [],
      autoMapping: [],
      totalRows: 0,
    };
  }
  if (sheet.records.length > 500) {
    return {
      error: "Import up to 500 leads at a time.",
      fileName: null,
      sheetName: null,
      headers: [],
      sampleRows: [],
      autoMapping: [],
      totalRows: 0,
    };
  }

  return {
    error: null,
    fileName: file.name,
    sheetName: sheet.sheetName,
    headers: sheet.headers,
    sampleRows: sheet.records.slice(0, 3).map(({ row }) =>
      sheet.headers.map((_, index) => (row[index] ?? "").slice(0, 120)),
    ),
    autoMapping: autoMapLeadImportColumns(
      sheet.headers,
      sheet.records.slice(0, 20).map(({ row }) => row),
    ),
    totalRows: sheet.records.length,
  };
}

export async function importLeadsAction(formData: FormData): Promise<LeadImportState> {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!can(session.role, "leads.create")) {
    return { ...initialImportState, error: "You do not have permission to import leads." };
  }

  const { file, error } = getLeadImportFile(formData);
  if (error || !file) {
    return {
      ...initialImportState,
      error: error ?? "Choose a CSV, TSV, or Excel .xlsx file.",
    };
  }

  let sheet: Awaited<ReturnType<typeof parseLeadImportFile>>;
  try {
    sheet = await parseLeadImportFile(file);
  } catch (error) {
    return {
      ...initialImportState,
      error: error instanceof Error ? error.message : "Could not read the import file.",
    };
  }
  if (sheet.records.length > 500) {
    return { ...initialImportState, error: "Import up to 500 leads at a time." };
  }

  let rawMapping: unknown;
  try {
    rawMapping = JSON.parse(String(formData.get("mapping") ?? ""));
  } catch {
    return { ...initialImportState, error: "Review the column mapping before importing." };
  }
  const parsedMapping = leadImportMappingSchema.safeParse(rawMapping);
  if (!parsedMapping.success || parsedMapping.data.length !== sheet.headers.length) {
    return { ...initialImportState, error: "The column mapping does not match this file." };
  }
  const mapping = parsedMapping.data;
  if (!mapping.includes("name") || !mapping.includes("phone")) {
    return {
      ...initialImportState,
      error: "Map one column to Lead name and one to Phone number before importing.",
    };
  }

  const defaultPackageId = formData.get("defaultPackageId");
  const [sources, availablePackages] = await Promise.all([
    db
      .select({ id: leadSources.id, name: leadSources.name })
      .from(leadSources)
      .where(and(eq(leadSources.active, true), isNull(leadSources.deletedAt))),
    db
      .select({ id: packages.id, name: packages.name, price: packages.price })
      .from(packages)
      .where(and(eq(packages.status, "ACTIVE"), isNull(packages.deletedAt))),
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
    return { ...initialImportState, error: "Choose an active package." };
  }
  const packagePriceById = new Map(
    availablePackages.map((availablePackage) => [
      availablePackage.id,
      availablePackage.price,
    ]),
  );

  const sheetPhones = [
    ...new Set(
      sheet.records
        .map(({ row }) => normalizePhoneForDedupe(mappedCell(row, mapping, "phone")))
        .filter(Boolean),
    ),
  ];
  const existingPhoneRows = sheetPhones.length
    ? await db
        .select({ phone: leads.phone })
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

  const validRows: { rowNumber: number; draft: LeadDraft }[] = [];
  const seenPhones = new Set<string>();
  const errors: string[] = [];
  let errorCount = 0;
  const addError = (message: string) => {
    errorCount += 1;
    if (errors.length < 10) errors.push(message);
  };

  for (const { row, rowNumber } of sheet.records) {
    const rowPhone = normalizePhoneForDedupe(mappedCell(row, mapping, "phone"));
    if (existingPhones.has(rowPhone)) {
      addError(`Row ${rowNumber}: This phone number already belongs to a lead. Existing lead skipped.`);
      continue;
    }

    const packageName = mappedCell(row, mapping, "package").toLowerCase();
    const sourceName = mappedCell(row, mapping, "source").toLowerCase();
    const selectedPackage = packageName
      ? packageByName.get(packageName)
      : defaultPackage;
    const source = sourceName ? sourceByName.get(sourceName) : undefined;

    if (packageName && !selectedPackage) {
      addError(`Row ${rowNumber}: Package "${packageName.slice(0, 80)}" was not found or is inactive.`);
      continue;
    }
    if (sourceName && !source) {
      addError(`Row ${rowNumber}: Source "${sourceName.slice(0, 80)}" was not found or is inactive.`);
      continue;
    }

    const category = parseLeadCategory(mappedCell(row, mapping, "category"));
    if (category.error) {
      addError(`Row ${rowNumber}: ${category.error}`);
      continue;
    }
    const sourceData = readImportSourceData(sheet.headers, row);
    const budget = parseBudget(mappedCell(row, mapping, "budget"));
    const parsed = createLeadSchema.safeParse({
      name: mappedCell(row, mapping, "name"),
      phone: mappedCell(row, mapping, "phone"),
      alternatePhone: mappedCell(row, mapping, "alternatePhone"),
      category: category.category,
      email: mappedCell(row, mapping, "email"),
      company: mappedCell(row, mapping, "company"),
      city: mappedCell(row, mapping, "city"),
      state: mappedCell(row, mapping, "state"),
      country: mappedCell(row, mapping, "country"),
      description: mappedCell(row, mapping, "description"),
      sourceData,
      status: parseLeadStatus(mappedCell(row, mapping, "status")),
      sourceId: source?.id,
      packageId: selectedPackage?.id,
      budget,
      priority: normalizeImportPriority(mappedCell(row, mapping, "priority")),
      nextFollowUpAt: mappedCell(row, mapping, "nextFollowUpAt"),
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
      addError(`Row ${rowNumber}: Phone number is repeated in this file.`);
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
      skipped: sheet.records.length,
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
        state: draft.state,
        country: draft.country,
        description: draft.description,
        sourceData: Object.keys(draft.sourceData).length ? draft.sourceData : null,
        sourceId: draft.sourceId,
        packageId: draft.packageId,
        budget: draft.budget ?? packagePriceById.get(draft.packageId ?? "") ?? null,
        status: draft.status,
        priority: draft.priority,
        isExisting: false,
        createdBy: session.userId,
        createdAt: new Date(Date.now() + index),
      })),
    )
    .onConflictDoNothing()
    .returning({ id: leads.id, phone: leads.phone });

  const validByPhone = new Map(newRows.map((entry) => [entry.draft.phone, entry]));
  const createdPhones = new Set(createdRows.map((created) => created.phone));
  const conflictRows = newRows.filter(({ draft }) => !createdPhones.has(draft.phone));
  for (const entry of conflictRows) {
    addError(`Row ${entry.rowNumber}: This phone number already belongs to a lead. Existing lead skipped.`);
  }

  const followUpValues = createdRows.flatMap((created) => {
    if (!created.phone) {
      throw new Error("Sheet import created a lead without its required phone number.");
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
  }

  revalidatePath("/leads");
  return {
    error: null,
    imported: createdRows.length,
    skipped: sheet.records.length - createdRows.length,
    errors:
      errorCount > errors.length
        ? [...errors, `${errorCount - errors.length} more row errors.`]
        : errors,
  };
}
