import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  ArrowLeft,
  Building2,
  CalendarClock,
  Clock3,
  Mail,
  MessageCircle,
  Package,
  PhoneCall,
  Plane,
  UserRound,
} from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/src/db";
import { assignLeadAction } from "@/src/features/leads/actions";
import {
  auditLogs,
  followups,
  leadQueries,
  leadSources,
  leads,
  packages,
  users,
  userLeadCategories,
} from "@/src/db/schema";
import { formatCurrency, formatDate, getWhatsAppUrl } from "@/src/features/leads/format";
import { can } from "@/src/lib/auth/rbac";
import { getSession } from "@/src/lib/auth/session";

const priorityClasses = {
  LOW: "bg-muted text-muted-foreground",
  MEDIUM: "bg-primary/10 text-primary",
  HIGH: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  HOT: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  COLD: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
};

export const instant = false;

function DetailItem({
  label,
  value,
}: {
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 break-words text-sm font-medium">{value ?? "—"}</dd>
    </div>
  );
}

export default async function LeadDetailsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!can(session.role, "leads.view")) redirect("/dashboard");
  const assignedCategories = session.role === "STAFF"
    ? (await db.select({ category: userLeadCategories.category }).from(userLeadCategories).where(eq(userLeadCategories.userId, session.userId))).map((row) => row.category)
    : null;

  const parsedId = z.uuid().safeParse((await params).id);
  if (!parsedId.success) notFound();

  const [lead] = await db
    .select({
      id: leads.id,
      assignedTo: leads.assignedTo,
      name: leads.name,
      phone: leads.phone,
      alternatePhone: leads.alternatePhone,
      email: leads.email,
      company: leads.company,
      description: leads.description,
      sourceData: leads.sourceData,
      category: leads.category,
      city: leads.city,
      state: leads.state,
      country: leads.country,
      budget: leads.budget,
      status: leads.status,
      priority: leads.priority,
      lostReason: leads.lostReason,
      expectedCloseDate: leads.expectedCloseDate,
      createdAt: leads.createdAt,
      updatedAt: leads.updatedAt,
      sourceName: leadSources.name,
      packageName: packages.name,
      packageDescription: packages.description,
      packagePrice: packages.price,
      packageCategory: packages.category,
      packageDurationDays: packages.durationDays,
      packageFeatures: packages.features,
    })
    .from(leads)
    .leftJoin(leadSources, eq(leads.sourceId, leadSources.id))
    .leftJoin(packages, eq(leads.packageId, packages.id))
    .where(and(eq(leads.id, parsedId.data), isNull(leads.deletedAt)))
    .limit(1);

  if (
    !lead ||
    (assignedCategories &&
      lead.assignedTo !== session.userId &&
      (!lead.category || !assignedCategories.includes(lead.category)))
  ) {
    notFound();
  }

  const [followUpRows, nextFollowUpRows, assignmentQueryRows, assignmentHistoryRows, activeUserRows] = await Promise.all([
    db
      .select({
        id: followups.id,
        type: followups.type,
        status: followups.status,
        dueAt: followups.dueAt,
        outcomeNote: followups.outcomeNote,
        priority: followups.priority,
      })
      .from(followups)
      .where(and(eq(followups.leadId, lead.id), isNull(followups.deletedAt)))
      .orderBy(desc(followups.dueAt))
      .limit(20),
    db
        .select({
          dueAt: followups.dueAt,
          isOverdue: sql<boolean>`${followups.dueAt} < now()`,
        })
      .from(followups)
      .where(
        and(
          eq(followups.leadId, lead.id),
          inArray(followups.status, ["PENDING", "RESCHEDULED"]),
          isNull(followups.deletedAt),
        ),
      )
      .orderBy(followups.dueAt)
      .limit(1),
    db
      .select({
        id: leadQueries.id,
        status: leadQueries.status,
        assignedAt: leadQueries.assignedAt,
        closedAt: leadQueries.closedAt,
        assigneeName: users.fullName,
      })
      .from(leadQueries)
      .leftJoin(users, eq(leadQueries.assignedTo, users.id))
      .where(eq(leadQueries.leadId, lead.id))
      .orderBy(desc(leadQueries.assignedAt))
      .limit(20),
    db
      .select({
        id: auditLogs.id,
        actorName: users.fullName,
        before: auditLogs.before,
        after: auditLogs.after,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.actorId, users.id))
      .where(
        and(
          eq(auditLogs.entityType, "LEAD"),
          eq(auditLogs.entityId, lead.id),
          eq(auditLogs.action, "LEAD_ASSIGNED"),
        ),
      )
      .orderBy(desc(auditLogs.createdAt))
      .limit(20),
    db
      .select({
        id: users.id,
        fullName: users.fullName,
        category: userLeadCategories.category,
      })
      .from(users)
      .leftJoin(userLeadCategories, eq(userLeadCategories.userId, users.id))
      .where(and(eq(users.active, true), isNull(users.deletedAt)))
      .orderBy(users.fullName),
  ]);
  const activeUsers = [...new Map(activeUserRows.map((user) => [user.id, {
    id: user.id,
    fullName: user.fullName,
    categories: activeUserRows
      .filter((row) => row.id === user.id && row.category)
      .map((row) => row.category!),
  }])).values()];

  const sourceEntries = Object.entries(lead.sourceData ?? {});
  const whatsappUrl = getWhatsAppUrl(lead.alternatePhone ?? lead.phone);
  const nextFollowUp = nextFollowUpRows[0] ?? null;

  return (
    <div className="workspace-page space-y-6">
      <Link
        href="/leads"
        className="inline-flex items-center gap-2 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to all leads
      </Link>

      <header className="overflow-hidden rounded-2xl border bg-card shadow-sm">
        <div className="bg-gradient-to-br from-primary/10 via-primary/5 to-transparent px-5 py-6 sm:px-7 sm:py-8">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex min-w-0 items-start gap-4">
              <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-primary text-lg font-semibold text-primary-foreground shadow-sm">
                {lead.name.trim().slice(0, 1).toUpperCase()}
              </div>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-primary">
                  Lead record
                </p>
                <h1 className="mt-1 truncate text-2xl font-semibold tracking-tight sm:text-3xl">
                  {lead.name}
                </h1>
                {lead.company && (
                  <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                    <Building2 className="h-4 w-4" />
                    {lead.company}
                  </p>
                )}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="rounded-full bg-background px-2.5 py-1 text-xs font-medium">
                    {lead.status.replaceAll("_", " ")}
                  </span>
                  <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${priorityClasses[lead.priority]}`}>
                    {lead.priority} priority
                  </span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 lg:justify-end">
              {lead.phone && (
                <a
                  href={`tel:${lead.phone}`}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-primary px-4 text-sm font-medium text-primary-foreground shadow-sm transition-opacity hover:opacity-90"
                >
                  <PhoneCall className="h-4 w-4" />
                  Call lead
                </a>
              )}
              {whatsappUrl && (
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex h-10 items-center gap-2 rounded-lg border bg-card px-4 text-sm font-medium transition-colors hover:bg-accent"
                >
                  <MessageCircle className="h-4 w-4 text-emerald-700" />
                  WhatsApp
                </a>
              )}
            </div>
          </div>
        </div>
      </header>

      <section className="grid gap-4 md:grid-cols-3" aria-label="Lead summary">
        <article className="rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <Package className="h-4 w-4 text-primary" />
            Selected package
          </div>
          <p className="mt-3 text-lg font-semibold">{lead.packageName ?? "No package selected"}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {lead.packageCategory ?? "Package details"}
            {lead.packageDurationDays ? ` · ${lead.packageDurationDays} days` : ""}
          </p>
        </article>
        <article className="rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <Plane className="h-4 w-4 text-primary" />
            Budget and package price
          </div>
          <p className="mt-3 text-lg font-semibold">{formatCurrency(lead.budget)}</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Package price: {formatCurrency(lead.packagePrice)}
          </p>
        </article>
        <article className="rounded-xl border bg-card p-5 shadow-sm">
          <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <CalendarClock className="h-4 w-4 text-primary" />
            Next follow-up
          </div>
          <p className="mt-3 text-lg font-semibold">
            {nextFollowUp ? formatDate(nextFollowUp.dueAt) : "Not scheduled"}
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            {nextFollowUp?.isOverdue ? "Overdue" : "Local time (IST)"}
          </p>
        </article>
      </section>

      <div className="grid gap-6 xl:grid-cols-[1.15fr_0.85fr]">
        <div className="space-y-6">
          <section className="rounded-xl border bg-card p-5 shadow-sm sm:p-6">
            <div className="mb-5 flex items-start justify-between gap-3">
              <div>
                <h2 className="font-semibold tracking-tight">Assignment history</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Who assigned this lead and to which team member.
                </p>
              </div>
              <UserRound className="mt-1 h-4 w-4 text-primary" />
            </div>
            {assignmentHistoryRows.length === 0 ? (
              <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
                This lead has not been assigned yet.
              </p>
            ) : (
              <ol className="space-y-4">
                {assignmentHistoryRows.map((entry) => {
                  const beforeChange =
                    entry.before && typeof entry.before === "object"
                      ? entry.before as Record<string, unknown>
                      : null;
                  const afterChange =
                    entry.after && typeof entry.after === "object"
                      ? entry.after as Record<string, unknown>
                      : null;
                  const beforeId =
                    typeof beforeChange?.assignedTo === "string" ? beforeChange.assignedTo : null;
                  const afterId =
                    typeof afterChange?.assignedTo === "string" ? afterChange.assignedTo : null;
                  const beforeName =
                    activeUsers.find((user) => user.id === beforeId)?.fullName ?? "Unassigned";
                  const afterName =
                    activeUsers.find((user) => user.id === afterId)?.fullName ??
                    (afterId ? "Former team member" : "Unassigned");
                  return (
                    <li key={entry.id} className="rounded-lg border bg-muted/10 p-3.5">
                      <p className="text-sm font-medium">
                        {beforeId ? `${beforeName} → ${afterName}` : `Assigned to ${afterName}`}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {entry.actorName ?? "Former team member"} · {formatDate(entry.createdAt)}
                      </p>
                    </li>
                  );
                })}
              </ol>
            )}
            {assignmentHistoryRows.length === 20 && (
              <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">
                Showing the latest 20 assignment changes.
              </p>
            )}
          </section>

          <section className="rounded-xl border bg-card p-5 shadow-sm sm:p-6">
            <div className="mb-5">
              <h2 className="font-semibold tracking-tight">Contact and lead details</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Core information captured for this prospect.
              </p>
            </div>
            <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2">
              <DetailItem
                label="Calling number"
                value={
                  lead.phone ? (
                    <a href={`tel:${lead.phone}`} className="text-primary hover:underline">
                      {lead.phone}
                    </a>
                  ) : "Not provided"
                }
              />
              <DetailItem
                label="WhatsApp number"
                value={lead.alternatePhone ?? lead.phone}
              />
              <DetailItem
                label="Email"
                value={
                  lead.email ? (
                    <a href={`mailto:${lead.email}`} className="inline-flex items-center gap-1.5 text-primary hover:underline">
                      <Mail className="h-3.5 w-3.5" />
                      {lead.email}
                    </a>
                  ) : null
                }
              />
              <DetailItem label="Lead source" value={lead.sourceName} />
              <DetailItem
                label="Category"
                value={
                  lead.category === "TICKET"
                    ? "Ticket"
                    : lead.category === "VISA"
                      ? "Visa"
                      : lead.category === "HOLIDAY"
                        ? "Holiday"
                        : null
                }
              />
              <DetailItem
                label="Location"
                value={
                  [lead.city, lead.state, lead.country].filter(Boolean).join(", ") || null
                }
              />
              <DetailItem label="Expected close date" value={lead.expectedCloseDate ? formatDate(lead.expectedCloseDate) : null} />
              <DetailItem label="Created" value={formatDate(lead.createdAt)} />
              <DetailItem label="Last updated" value={formatDate(lead.updatedAt)} />
              <DetailItem label="Lost reason" value={lead.lostReason} />
            </dl>
            {lead.description && (
              <div className="mt-6 border-t pt-5">
                <h3 className="text-xs font-medium text-muted-foreground">Description and notes</h3>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">{lead.description}</p>
              </div>
            )}
            {lead.packageDescription && (
              <div className="mt-6 border-t pt-5">
                <h3 className="text-xs font-medium text-muted-foreground">Package description</h3>
                <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6">{lead.packageDescription}</p>
                {(lead.packageFeatures ?? []).length > 0 && (
                  <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                    {(lead.packageFeatures ?? []).map((feature) => (
                      <li key={feature} className="flex items-start gap-2 text-sm text-muted-foreground">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                        {feature}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>

          {can(session.role, "leads.assign") && (
            <section className="rounded-xl border bg-card p-5 shadow-sm sm:p-6">
              <div className="mb-4 flex items-center gap-2">
                <UserRound className="h-4 w-4 text-primary" />
                <div>
                  <h2 className="font-semibold tracking-tight">Lead owner</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Assign this lead to a team member, including another department.
                  </p>
                </div>
              </div>
              <form action={assignLeadAction} className="flex flex-col gap-2 sm:flex-row">
                <input type="hidden" name="leadId" value={lead.id} />
                <label className="sr-only" htmlFor={`lead-assignee-${lead.id}`}>
                  Assign {lead.name} to a team member
                </label>
                <select
                  id={`lead-assignee-${lead.id}`}
                  name="assignedTo"
                  defaultValue={lead.assignedTo ?? ""}
                  className="field-control h-10 min-w-0 flex-1 px-3 text-sm outline-none"
                >
                  <option value="">Unassigned</option>
                  {lead.assignedTo && !activeUsers.some((user) => user.id === lead.assignedTo) && (
                    <option value={lead.assignedTo} disabled>
                      Current owner unavailable
                    </option>
                  )}
                  {activeUsers.map((user) => (
                    <option key={user.id} value={user.id}>
                      {user.fullName}
                      {user.categories.length ? ` (${user.categories.join(", ")})` : ""}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="h-10 shrink-0 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90"
                >
                  Assign owner
                </button>
              </form>
            </section>
          )}

          <section className="rounded-xl border bg-card p-5 shadow-sm sm:p-6">
            <div className="mb-5">
              <h2 className="font-semibold tracking-tight">Additional sheet details</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Filled spreadsheet columns and other custom information imported with this lead.
              </p>
            </div>
            {sourceEntries.length === 0 ? (
              <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
                No additional sheet details are available for this lead.
              </p>
            ) : (
              <dl className="grid gap-3 sm:grid-cols-2">
                {sourceEntries.map(([label, value]) => (
                  <div key={label} className="min-w-0 rounded-lg border bg-muted/10 p-3.5">
                    <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
                    <dd className="mt-1.5 whitespace-pre-wrap break-words text-sm">{value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        </div>

        <section className="rounded-xl border bg-card p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold tracking-tight">Follow-up history</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Recent scheduled calls and outcomes.
              </p>
            </div>
            <Clock3 className="mt-1 h-4 w-4 text-primary" />
          </div>
          {followUpRows.length === 0 ? (
            <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
              No follow-ups have been scheduled for this lead.
            </p>
          ) : (
            <ol className="space-y-5">
              {followUpRows.map((followUp, index) => (
                <li key={followUp.id} className="relative flex gap-3">
                  {index < followUpRows.length - 1 && (
                    <span aria-hidden="true" className="absolute left-[0.4375rem] top-5 h-full w-px bg-border" />
                  )}
                  <span
                    className={`relative mt-1 h-4 w-4 shrink-0 rounded-full border-4 border-background ${
                      followUp.status === "COMPLETED" ? "bg-emerald-500" : "bg-primary"
                    }`}
                  />
                  <div className="min-w-0 flex-1 pb-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium">{followUp.type.replaceAll("_", " ")}</p>
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[0.6875rem] font-medium text-muted-foreground">
                        {followUp.status.replaceAll("_", " ")}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {formatDate(followUp.dueAt)} · {followUp.priority} priority
                    </p>
                    {followUp.outcomeNote && (
                      <p className="mt-2 whitespace-pre-wrap break-words rounded-lg bg-muted/30 p-3 text-sm text-muted-foreground">
                        {followUp.outcomeNote}
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          )}
          {followUpRows.length === 20 && (
            <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">
              Showing the most recent 20 follow-ups.
            </p>
          )}
        </section>

        <section className="rounded-xl border bg-card p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold tracking-tight">Assignment query history</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Open queries and previous owner assignments.
              </p>
            </div>
            <Clock3 className="mt-1 h-4 w-4 text-primary" />
          </div>
          {assignmentQueryRows.length === 0 ? (
            <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">
              No assignment queries yet. Assign an owner from the Leads summary to start tracking.
            </p>
          ) : (
            <ol className="space-y-4">
              {assignmentQueryRows.map((query) => {
                const endAt = query.closedAt ?? new Date();
                const daysOpen = Math.max(
                  0,
                  Math.floor((endAt.getTime() - query.assignedAt.getTime()) / 86_400_000),
                );
                return (
                  <li key={query.id} className="rounded-lg border bg-muted/10 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium">
                        {query.assigneeName ?? "Former team member"}
                      </p>
                      <span
                        className={`rounded-full px-2.5 py-1 text-[0.6875rem] font-semibold ${
                          query.status === "OPEN"
                            ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                            : "bg-muted text-muted-foreground"
                        }`}
                      >
                        {query.status} · {daysOpen} {daysOpen === 1 ? "day" : "days"}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Assigned {formatDate(query.assignedAt)}
                      {query.closedAt ? ` · Closed ${formatDate(query.closedAt)}` : ""}
                    </p>
                  </li>
                );
              })}
            </ol>
          )}
          {assignmentQueryRows.length === 20 && (
            <p className="mt-4 border-t pt-3 text-xs text-muted-foreground">
              Showing the latest 20 assignment queries.
            </p>
          )}
        </section>
      </div>
    </div>
  );
}
