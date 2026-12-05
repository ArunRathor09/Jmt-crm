import {
  asc,
  and,
  desc,
  eq,
  exists,
  gte,
  ilike,
  inArray,
  isNull,
  lt,
  notExists,
  or,
  sql,
} from "drizzle-orm";
import {
  ArrowRight,
  ChevronDown,
  Plus,
  Search,
  SlidersHorizontal,
  Upload,
  Users,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { db } from "@/src/db";
import {
  auditLogs,
  followups,
  leadCategoryEnum,
  leadQueries,
  leadStatusEnum,
  leads,
  packages,
  priorityEnum,
  users as usersTable,
  userLeadCategories,
} from "@/src/db/schema";
import { LeadAutoRefresh } from "@/src/features/leads/lead-auto-refresh";
import {
  LeadBulkActions,
  LeadBulkSelectionProvider,
  LeadRowCheckbox,
  LeadSelectAllCheckbox,
} from "@/src/features/leads/lead-bulk-selection";
import { LeadDateFilter, type LeadDateRange } from "@/src/features/leads/lead-date-filter";
import { LeadEditDialog } from "@/src/features/leads/lead-edit-dialog";
import { LeadAssigneePicker } from "@/src/features/leads/lead-assignee-picker";
import { LeadsFilterForm } from "@/src/features/leads/leads-filter-form";
import { formatDate } from "@/src/features/leads/format";
import { LeadTableAssignee } from "@/src/features/leads/lead-table-assignee";
import { can } from "@/src/lib/auth/rbac";
import { getSession } from "@/src/lib/auth/session";
import { z } from "zod";

type LeadPageQuery = {
  q?: string;
  category?: string;
  status?: string;
  priority?: string;
  assignee?: string;
  queryStatus?: string;
  packageId?: string;
  dateRange?: string;
  fromDate?: string;
  toDate?: string;
  view?: string;
  scope?: string;
  page?: string;
};

const LEADS_PER_PAGE = 50;
const BUSINESS_TIME_ZONE = "Asia/Kolkata";

function isValidDateInput(value?: string): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function getBusinessDate(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BUSINESS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const dateParts = new Map(parts.map(({ type, value }) => [type, value]));
  return `${dateParts.get("year")}-${dateParts.get("month")}-${dateParts.get("day")}`;
}

function shiftDate(date: string, days: number) {
  const shifted = new Date(`${date}T00:00:00.000Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

function getDateStart(date: string) {
  return new Date(`${date}T00:00:00+05:30`);
}

function getLeadDateBounds(
  range: LeadDateRange,
  fromDate: string,
  toDate: string,
  now: Date,
): { start?: Date; end?: Date } | null {
  const today = getBusinessDate(now);
  if (range === "today") {
    return { start: getDateStart(today), end: getDateStart(shiftDate(today, 1)) };
  }
  if (range === "yesterday") {
    const yesterday = shiftDate(today, -1);
    return { start: getDateStart(yesterday), end: getDateStart(today) };
  }
  if (range === "last7days") {
    return { start: getDateStart(shiftDate(today, -6)), end: getDateStart(shiftDate(today, 1)) };
  }
  if (range === "thisMonth") {
    const monthStart = `${today.slice(0, 7)}-01`;
    const nextMonthStart = new Date(`${monthStart}T00:00:00.000Z`);
    nextMonthStart.setUTCMonth(nextMonthStart.getUTCMonth() + 1);
    return {
      start: getDateStart(monthStart),
      end: getDateStart(nextMonthStart.toISOString().slice(0, 10)),
    };
  }

  const validFromDate = isValidDateInput(fromDate) ? fromDate : "";
  const validToDate = isValidDateInput(toDate) ? toDate : "";
  if (!validFromDate && !validToDate) return null;
  if (validFromDate && validToDate && validFromDate > validToDate) return null;
  return {
    start: validFromDate ? getDateStart(validFromDate) : undefined,
    end: validToDate ? getDateStart(shiftDate(validToDate, 1)) : undefined,
  };
}

export const instant = false;

function parsePage(value?: string) {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 1;
}

function LeadPagination({
  page,
  totalPages,
  params,
}: {
  page: number;
  totalPages: number;
  params: LeadPageQuery;
}) {
  if (totalPages <= 1) return null;

  const hrefForPage = (targetPage: number) => {
    const query = new URLSearchParams();
    for (const key of [
      "q",
      "category",
      "status",
      "priority",
      "assignee",
      "queryStatus",
      "packageId",
      "dateRange",
      "fromDate",
      "toDate",
      "view",
      "scope",
    ] as const) {
      const value = params[key];
      if (value) query.set(key, value);
    }
    query.set("page", String(targetPage));
    return `/leads?${query.toString()}`;
  };
  const buttonClass =
    "inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors hover:bg-accent";

  return (
    <footer className="flex shrink-0 justify-end border-t bg-card px-4 py-3 sm:px-5">
      <nav aria-label={`Lead pagination, page ${page} of ${totalPages}`} className="flex items-center gap-2">
        {page > 1 ? (
          <Link href={hrefForPage(page - 1)} className={buttonClass}>
            <ArrowRight className="h-3.5 w-3.5 rotate-180" />
            Previous
          </Link>
        ) : (
          <span aria-disabled="true" className={`${buttonClass} opacity-45`}>
            <ArrowRight className="h-3.5 w-3.5 rotate-180" />
            Previous
          </span>
        )}
        <span className="px-1 text-xs tabular-nums text-muted-foreground">
          Page {page} of {totalPages}
        </span>
        {page < totalPages ? (
          <Link href={hrefForPage(page + 1)} className={buttonClass}>
            Next
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        ) : (
          <span aria-disabled="true" className={`${buttonClass} opacity-45`}>
            Next
            <ArrowRight className="h-3.5 w-3.5" />
          </span>
        )}
      </nav>
    </footer>
  );
}

export default function LeadsPage({
  searchParams,
}: {
  searchParams: Promise<LeadPageQuery>;
}) {
  return (
    <Suspense fallback={<LeadsPageFallback />}>
      <LeadsContent searchParams={searchParams} />
    </Suspense>
  );
}

function LeadsPageFallback() {
  return (
    <div
      role="status"
      aria-label="Loading leads"
      className="workspace-page leads-workspace flex flex-col gap-3"
    >
      <div className="flex shrink-0 items-center justify-between gap-3">
        <div className="space-y-2">
          <div className="h-7 w-32 animate-pulse rounded-md bg-muted" />
          <div className="h-4 w-64 animate-pulse rounded-md bg-muted" />
        </div>
        <div className="h-10 w-32 animate-pulse rounded-xl bg-muted" />
      </div>
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border bg-card shadow-sm">
        <div className="shrink-0 space-y-3 border-b p-4">
          <div className="h-6 w-40 animate-pulse rounded-md bg-muted" />
          <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="h-9 animate-pulse rounded-lg bg-muted" />
            ))}
          </div>
        </div>
        <div className="min-h-0 flex-1 divide-y overflow-hidden">
          {Array.from({ length: 8 }, (_, index) => (
            <div key={index} className="flex h-[4.25rem] items-center gap-4 px-5">
              <div className="h-4 w-8 animate-pulse rounded bg-muted" />
              <div className="h-4 w-40 animate-pulse rounded bg-muted" />
              <div className="h-4 w-28 animate-pulse rounded bg-muted" />
              <div className="ml-auto h-8 w-20 animate-pulse rounded-lg bg-muted" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

async function LeadsContent({
  searchParams,
}: {
  searchParams: Promise<LeadPageQuery>;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (!can(session.role, "leads.view")) redirect("/dashboard");
  const assignedCategories = session.role === "STAFF"
    ? (await db.select({ category: userLeadCategories.category }).from(userLeadCategories).where(eq(userLeadCategories.userId, session.userId))).map((row) => row.category)
    : null;

  const params = await searchParams;
  const isAssignedScope = params.scope === "assigned";
  const isExistingView = params.view === "existing";
  const filterState = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) filterState.set(key, value);
  }
  const search = params.q?.trim().slice(0, 100) ?? "";
  const parsedPackageId = z.uuid().safeParse(params.packageId);
  const selectedPackageId = parsedPackageId.success ? parsedPackageId.data : "";

  const parsedAssignee = z.uuid().safeParse(params.assignee);
  const selectedAssignee = parsedAssignee.success
    ? parsedAssignee.data
    : params.assignee === "unassigned"
      ? "unassigned"
      : "";
  const selectedStatus = leadStatusEnum.enumValues.find((status) => status === params.status);
  const selectedCategory = leadCategoryEnum.enumValues.find(
    (category) => category === params.category,
  );
  const selectedPriority = priorityEnum.enumValues.find((priority) => priority === params.priority);
  const dateRanges = ["today", "yesterday", "last7days", "thisMonth", "custom"] as const;
  const selectedDateRange = dateRanges.find((range) => range === params.dateRange) ?? "";
  const selectedFromDate = isValidDateInput(params.fromDate) ? params.fromDate : "";
  const selectedToDate = isValidDateInput(params.toDate) ? params.toDate : "";
  const queryStatuses = ["OPEN", "CLOSED", "NONE"] as const;
  const selectedQueryStatus = queryStatuses.find((status) => status === params.queryStatus);
  const conditions = [isNull(leads.deletedAt)];
  if (assignedCategories) {
    const categoryAccess = assignedCategories.length
      ? inArray(leads.category, assignedCategories)
      : null;
    conditions.push(
      categoryAccess
        ? or(categoryAccess, eq(leads.assignedTo, session.userId))!
        : eq(leads.assignedTo, session.userId),
    );
  }

  if (selectedPackageId) conditions.push(eq(leads.packageId, selectedPackageId));
  if (selectedDateRange) {
    const dateBounds = getLeadDateBounds(
      selectedDateRange,
      selectedFromDate,
      selectedToDate,
      new Date(),
    );
    if (dateBounds?.start) conditions.push(gte(leads.createdAt, dateBounds.start));
    if (dateBounds?.end) conditions.push(lt(leads.createdAt, dateBounds.end));
  }
  if (search) {
    conditions.push(
      or(
        ilike(leads.name, `%${search}%`),
        ilike(leads.phone, `%${search}%`),
        ilike(leads.email, `%${search}%`),
        ilike(leads.city, `%${search}%`),
      )!,
    );
  }
  if (selectedStatus) conditions.push(eq(leads.status, selectedStatus));
  if (selectedCategory) conditions.push(eq(leads.category, selectedCategory));
  if (selectedPriority) conditions.push(eq(leads.priority, selectedPriority));
  if (selectedAssignee === "unassigned") {
    conditions.push(isNull(leads.assignedTo));
  } else if (selectedAssignee) {
    conditions.push(eq(leads.assignedTo, selectedAssignee));
  }
  const openQueriesForLead = db
    .select({ id: leadQueries.id })
    .from(leadQueries)
    .where(and(eq(leadQueries.leadId, leads.id), eq(leadQueries.status, "OPEN")));
  if (selectedQueryStatus === "OPEN") {
    conditions.push(exists(openQueriesForLead));
  } else if (selectedQueryStatus === "CLOSED") {
    conditions.push(
      exists(
        db
          .select({ id: leadQueries.id })
          .from(leadQueries)
          .where(and(eq(leadQueries.leadId, leads.id), eq(leadQueries.status, "CLOSED"))),
      ),
      notExists(openQueriesForLead),
    );
  } else if (selectedQueryStatus === "NONE") {
    conditions.push(notExists(openQueriesForLead));
    conditions.push(
      notExists(
        db
          .select({ id: leadQueries.id })
          .from(leadQueries)
          .where(eq(leadQueries.leadId, leads.id)),
      ),
    );
  }

  const activeViewCondition = isAssignedScope
    ? eq(leads.assignedTo, session.userId)
    : eq(leads.isExisting, isExistingView);
  const otherViewCondition = eq(leads.isExisting, !isExistingView);
  const assignedScopeCondition = eq(leads.assignedTo, session.userId);
  const [countResult, otherViewCountResult, assignedCountResult, packageOptions] = await Promise.all([
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(leads)
      .where(and(...conditions, activeViewCondition)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(leads)
      .where(and(...conditions, otherViewCondition)),
    db
      .select({ count: sql<number>`count(*)::int` })
      .from(leads)
      .where(and(...conditions, assignedScopeCondition)),
    db
      .select({ id: packages.id, name: packages.name })
      .from(packages)
      .where(isNull(packages.deletedAt))
      .orderBy(asc(packages.name)),
  ]);
  const [selectedAssigneeUser] = selectedAssignee && selectedAssignee !== "unassigned"
    ? await db
        .select({ fullName: usersTable.fullName })
        .from(usersTable)
        .where(and(
          eq(usersTable.id, selectedAssignee),
          eq(usersTable.active, true),
          isNull(usersTable.deletedAt),
        ))
        .limit(1)
    : [];
  const totalLeads = countResult[0]?.count ?? 0;
  const otherViewTotal = otherViewCountResult[0]?.count ?? 0;
  const assignedLeadsTotal = assignedCountResult[0]?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalLeads / LEADS_PER_PAGE));
  const page = Math.min(parsePage(params.page), totalPages);
  const leadRows = await db
    .select({
      id: leads.id,
      leadNumber: leads.leadNumber,
      name: leads.name,
      phone: leads.phone,
      email: leads.email,
      city: leads.city,
      status: leads.status,
      priority: leads.priority,
      category: leads.category,
      assignedTo: leads.assignedTo,
      assignedToName: usersTable.fullName,
      createdAt: leads.createdAt,
      updatedAt: leads.updatedAt,
    })
    .from(leads)
    .leftJoin(usersTable, eq(leads.assignedTo, usersTable.id))
    .where(and(...conditions, activeViewCondition))
    .orderBy(desc(leads.createdAt), desc(leads.id))
    .limit(LEADS_PER_PAGE)
    .offset((page - 1) * LEADS_PER_PAGE);

  const leadIds = leadRows.map((lead) => lead.id);
  const upcomingFollowups =
    leadIds.length === 0
      ? []
      : await db
          .selectDistinctOn([followups.leadId], {
            leadId: followups.leadId,
            dueAt: followups.dueAt,
            isOverdue: sql<boolean>`${followups.dueAt} < now()`,
          })
          .from(followups)
          .where(
            and(
              inArray(followups.leadId, leadIds),
              inArray(followups.status, ["PENDING", "RESCHEDULED"]),
              isNull(followups.deletedAt),
            ),
          )
          .orderBy(
            followups.leadId,
            sql`abs(extract(epoch from (${followups.dueAt} - now())))`,
            followups.dueAt,
          );
  const nextFollowUpByLead = new Map<string, { dueAt: Date; isOverdue: boolean }>();
  for (const followup of upcomingFollowups) {
    if (followup.leadId && !nextFollowUpByLead.has(followup.leadId)) {
      nextFollowUpByLead.set(followup.leadId, {
        dueAt: followup.dueAt,
        isOverdue: followup.isOverdue,
      });
    }
  }

  const latestQueries =
    leadIds.length === 0
      ? []
      : await db
          .selectDistinctOn([leadQueries.leadId], {
            id: leadQueries.id,
            leadId: leadQueries.leadId,
            status: leadQueries.status,
            assignedAt: leadQueries.assignedAt,
            closedAt: leadQueries.closedAt,
          })
          .from(leadQueries)
          .where(inArray(leadQueries.leadId, leadIds))
          .orderBy(leadQueries.leadId, desc(leadQueries.assignedAt));
  const latestQueryByLead = new Map(latestQueries.map((query) => [query.leadId, query]));
  const assignedByRows =
    leadIds.length === 0
      ? []
      : await db
          .selectDistinctOn([auditLogs.entityId], {
            entityId: auditLogs.entityId,
            assignedByName: usersTable.fullName,
            assignedAt: auditLogs.createdAt,
          })
          .from(auditLogs)
          .leftJoin(usersTable, eq(auditLogs.actorId, usersTable.id))
          .where(
            and(
              eq(auditLogs.entityType, "LEAD"),
              eq(auditLogs.action, "LEAD_ASSIGNED"),
              inArray(auditLogs.entityId, leadIds),
            ),
          )
          .orderBy(auditLogs.entityId, desc(auditLogs.createdAt));
  const assignedByMap = new Map(
    assignedByRows
      .filter((row) => row.entityId)
      .map((row) => [row.entityId as string, row]),
  );

  const canAssignLeads = can(session.role, "leads.assign");
  const canEditLeads = can(session.role, "leads.edit");
  const canDeleteLeads = session.role === "SUPER_ADMIN" && can(session.role, "leads.delete");
  const canExportLeads = can(session.role, "leads.export");
  const canSelectLeads = canDeleteLeads || canExportLeads;
  const canScheduleFollowUp = canEditLeads || can(session.role, "tasks.manage");
  const activeFilterCount = [
    search,
    selectedCategory,
    selectedStatus,
    selectedPriority,
    selectedAssignee,
    selectedQueryStatus,
    selectedPackageId,
    selectedDateRange || selectedFromDate || selectedToDate,
  ].filter(Boolean).length;
  const hrefForView = (view: "new" | "existing") => {
    const query = new URLSearchParams(filterState);
    query.delete("page");
    query.delete("scope");
    query.set("view", view);
    return `/leads?${query.toString()}`;
  };
  const hrefForAssignedScope = () => {
    const query = new URLSearchParams(filterState);
    query.delete("page");
    query.delete("view");
    query.set("scope", "assigned");
    return `/leads?${query.toString()}`;
  };

  return (
    <LeadBulkSelectionProvider
      key={leadRows.map((lead) => lead.id).join(":")}
      leadIds={leadRows.map((lead) => lead.id)}
      rows={
        canExportLeads
          ? leadRows.map((lead) => ({
              ...lead,
              createdAt: formatDate(lead.createdAt),
            }))
          : []
      }
      canDelete={canDeleteLeads}
      canExport={canExportLeads}
    >
      <div className="workspace-page leads-workspace flex min-h-0 flex-col gap-2 overflow-hidden">
        <LeadAutoRefresh />
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950 px-4 py-3 text-white shadow-lg shadow-slate-950/10 sm:px-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/10 text-sky-300 shadow-inner shadow-white/5">
              <Users className="h-[1.125rem] w-[1.125rem]" />
            </span>
            <div className="min-w-0">
              <p className="text-[0.5625rem] font-semibold uppercase tracking-[0.16em] text-sky-300">Sales workspace</p>
              <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">Leads</h1>
              <p className="hidden text-xs text-white/65 sm:block">
                Manage ownership, pipeline stages, and follow-ups.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {can(session.role, "leads.create") && (
              <>
                <Link
                  href="/leads/add"
                  className="inline-flex h-9 items-center gap-2 rounded-xl bg-white px-3.5 text-xs font-semibold text-slate-950 shadow-sm transition-all hover:-translate-y-0.5 hover:bg-slate-100 hover:shadow-md sm:text-sm"
                >
                  <Plus className="h-4 w-4" />
                  Add lead
                </Link>
                {!isExistingView && (
                  <Link
                    href="/leads/add#csv-import"
                    className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/15 bg-white/10 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-white/15 sm:text-sm"
                  >
                    <Upload aria-hidden="true" className="h-4 w-4" />
                    Import
                  </Link>
                )}
              </>
            )}
          </div>
        </header>

        <section
          id="lead-summary"
          className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl border border-border/80 bg-card shadow-lg shadow-primary/[0.04]"
          aria-labelledby="lead-summary-heading"
        >
        <div className="shrink-0 border-b bg-gradient-to-r from-primary/[0.07] via-accent/20 to-card p-3 sm:p-4">
          <div className="pb-1">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="grid h-10 w-10 place-items-center rounded-xl border border-primary/10 bg-primary/10 text-primary shadow-sm">
                <Users className="h-4 w-4" />
              </span>
              <div>
                <h2 id="lead-summary-heading" className="font-semibold tracking-tight">
                  {isAssignedScope
                    ? "Assigned to me"
                    : isExistingView
                      ? "Existing leads"
                      : "Lead summary"}
                </h2>
                <p className="text-xs text-muted-foreground">
                  Showing <span className="font-semibold tabular-nums text-foreground">{totalLeads}</span> matching {totalLeads === 1 ? "lead" : "leads"}
                </p>
              </div>
            </div>
            <div className="flex min-w-0 flex-wrap items-center gap-2 rounded-2xl border border-border/80 bg-background/75 p-1.5 shadow-sm">
            {isExistingView && can(session.role, "leads.create") && (
              <Link
                href="/leads/add#csv-import"
                className="inline-flex h-9 shrink-0 items-center gap-2 rounded-xl border border-primary/20 bg-card px-3 text-xs font-semibold text-primary transition-colors hover:border-primary/40 hover:bg-primary/5 sm:text-sm"
              >
                <Upload aria-hidden="true" className="h-4 w-4" />
                Import leads
              </Link>
            )}
            {canSelectLeads && <LeadBulkActions />}
            <div className="flex shrink-0 items-center gap-1 rounded-xl bg-muted/70 p-1">
              <Link
                href={hrefForAssignedScope()}
                aria-current={isAssignedScope ? "page" : undefined}
                className={`inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-semibold ${
                  isAssignedScope
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-background"
                }`}
              >
                <Users className="h-3.5 w-3.5" /> Assigned to me{" "}
                <span className="tabular-nums opacity-75">{assignedLeadsTotal}</span>
              </Link>
              <Link
                href={hrefForView("new")}
                aria-current={!isExistingView ? "page" : undefined}
                className={`inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-semibold ${
                  !isExistingView
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-background"
                }`}
              >
                <Users className="h-3.5 w-3.5" /> New leads{" "}
                <span className="tabular-nums opacity-75">
                  {isExistingView ? otherViewTotal : totalLeads}
                </span>
              </Link>
              <Link
                href={hrefForView("existing")}
                aria-current={isExistingView ? "page" : undefined}
                className={`inline-flex h-9 items-center gap-2 rounded-lg px-3 text-xs font-semibold ${
                  isExistingView
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:bg-background"
                }`}
              >
                <Users className="h-3.5 w-3.5" /> Existing leads{" "}
                <span className="tabular-nums opacity-75">
                  {isExistingView ? totalLeads : otherViewTotal}
                </span>
              </Link>
            </div>
            </div>
          </div>
          </div>

          <details open={activeFilterCount > 0} className="group mt-3">
            <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-3 rounded-xl border border-primary/15 bg-background/80 px-3 py-2 text-sm font-semibold text-foreground shadow-sm transition-colors hover:border-primary/30 hover:bg-primary/[0.04] [&::-webkit-details-marker]:hidden">
              <span className="inline-flex items-center gap-2">
                <SlidersHorizontal aria-hidden="true" className="h-4 w-4 text-primary" />
                Filters
                {activeFilterCount > 0 && (
                  <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[0.625rem] font-bold tabular-nums text-primary-foreground">
                    {activeFilterCount}
                  </span>
                )}
                <span className="hidden text-xs font-normal text-muted-foreground sm:inline">
                  {activeFilterCount > 0 ? "Filters active" : "Search and refine lead list"}
                </span>
              </span>
              <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
            </summary>
          <LeadsFilterForm
            key={filterState.toString()}
            action="/leads"
            className="mt-2 space-y-3 rounded-xl border border-border/70 bg-background/75 p-3 shadow-inner sm:p-4"
          >
            <input type="hidden" name="view" value={isExistingView ? "existing" : "new"} />
            {isAssignedScope && <input type="hidden" name="scope" value="assigned" />}
            <div className="grid grid-cols-1 gap-2 min-[26.25rem]:grid-cols-2 sm:grid-cols-3 xl:grid-cols-4">
              <div className="relative min-w-0 min-[26.25rem]:col-span-2 sm:col-span-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  name="q"
                  defaultValue={search}
                  placeholder="Name, phone or email"
                  aria-label="Search leads"
                  className="field-control h-10 w-full min-w-0 px-3 pl-9 text-sm outline-none"
                />
              </div>
              <LeadDateFilter
                selectedRange={selectedDateRange}
                fromDate={selectedFromDate}
                toDate={selectedToDate}
              />
              <select
                name="packageId"
                defaultValue={selectedPackageId}
                aria-label="Filter by package"
                className="field-control h-10 w-full min-w-0 px-2 text-xs outline-none sm:px-3 sm:text-sm"
              >
                <option value="">All packages</option>
                {packageOptions.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
              <select
                name="category"
                defaultValue={selectedCategory ?? ""}
                className="field-control h-10 w-full min-w-0 px-2 text-xs outline-none sm:px-3 sm:text-sm"
                aria-label="Lead category"
              >
                <option value="">All categories</option>
                <option value="TICKET">Ticket</option>
                <option value="VISA">Visa</option>
                <option value="HOLIDAY">Holiday</option>
              </select>
              <select
                name="status"
                defaultValue={selectedStatus ?? ""}
                className="field-control h-10 w-full min-w-0 px-2 text-xs outline-none sm:px-3 sm:text-sm"
                aria-label="Pipeline stage"
              >
                <option value="">All stages</option>
                {leadStatusEnum.enumValues.map((status) => (
                  <option key={status} value={status}>
                    {status.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
              <select
                name="priority"
                defaultValue={selectedPriority ?? ""}
                className="field-control h-10 w-full min-w-0 px-2 text-xs outline-none sm:px-3 sm:text-sm"
                aria-label="Lead priority"
              >
                <option value="">All priorities</option>
                {priorityEnum.enumValues.map((priority) => (
                  <option key={priority} value={priority}>
                    {priority}
                  </option>
                ))}
              </select>
              <LeadAssigneePicker
                id="leads-filter-assignee"
                name="assignee"
                initialId={selectedAssignee}
                initialName={selectedAssignee === "unassigned" ? "Unassigned" : selectedAssigneeUser?.fullName ?? ""}
                filter
                label="Filter by assigned team member"
                className="field-control h-10 w-full min-w-0 px-2 text-xs outline-none sm:px-3 sm:text-sm"
              />
              <select
                name="queryStatus"
                defaultValue={selectedQueryStatus ?? ""}
                className="field-control h-10 w-full min-w-0 px-2 text-xs outline-none sm:px-3 sm:text-sm"
                aria-label="Query status"
              >
                <option value="">All queries</option>
                <option value="OPEN">Open queries</option>
                <option value="CLOSED">Closed queries</option>
                <option value="NONE">No query</option>
              </select>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3">
              <p className="text-xs text-muted-foreground" aria-live="polite">
                {activeFilterCount > 0
                  ? `${activeFilterCount} filter${activeFilterCount === 1 ? "" : "s"} active`
                  : "Use filters to narrow this list."}
              </p>
              <div className="flex items-center gap-2">
                {activeFilterCount > 0 && (
                  <Link
                    href={
                      isAssignedScope
                        ? "/leads?scope=assigned"
                        : isExistingView
                          ? "/leads?view=existing"
                          : "/leads"
                    }
                    className="inline-flex h-9 items-center justify-center rounded-lg border border-input bg-card px-3 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/30 hover:bg-accent hover:text-foreground"
                  >
                    Clear all
                  </Link>
                )}
                <button
                  type="submit"
                  className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90"
                >
                  <Search aria-hidden="true" className="h-3.5 w-3.5" />
                  Apply filters
                </button>
              </div>
            </div>
          </LeadsFilterForm>
          </details>
        </div>

        <div className="shrink-0 border-y border-border/70 bg-gradient-to-r from-background via-primary/[0.025] to-background px-4 py-3 sm:px-5">
          <div>
            <h2 className="text-sm font-semibold tracking-tight">
              {isAssignedScope
                ? "Assigned lead records"
                : isExistingView
                  ? "Existing lead records"
                  : "Lead records"}
            </h2>
          </div>
        </div>

        <div
          role="region"
          aria-label={isExistingView ? "Existing leads table" : "Leads table"}
          tabIndex={0}
          className="isolate min-h-0 flex-1 overflow-auto overscroll-contain scroll-smooth bg-gradient-to-b from-background/70 to-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
        >
          <table className="w-full min-w-[93.75rem] border-separate border-spacing-0 text-left text-xs sm:text-sm">
            <thead className="sticky top-0 z-50 bg-gradient-to-b from-muted/95 to-muted/85 text-[0.6875rem] uppercase tracking-wide text-muted-foreground shadow-[0_8px_12px_-12px_rgba(15,23,42,0.65)] backdrop-blur-md">
              <tr>
                {canSelectLeads && (
                  <th className="sticky left-0 top-0 z-40 w-11 min-w-11 border-r bg-muted/95 px-3 py-3 text-center font-semibold backdrop-blur-sm">
                    <LeadSelectAllCheckbox />
                  </th>
                )}
                <th className={`sticky top-0 z-40 w-14 min-w-14 border-r bg-muted/95 px-2 py-3 font-semibold backdrop-blur-sm sm:w-16 sm:min-w-16 sm:px-4 ${canSelectLeads ? "left-11" : "left-0"}`}>S.No</th>
                <th className="sticky top-0 z-30 min-w-[7.8125rem] bg-muted/95 px-3 py-3 font-semibold backdrop-blur-sm">Lead ID</th>
                <th className={`sticky top-0 z-40 w-[6.5rem] min-w-[6.5rem] border-r bg-muted/95 px-2 py-3 font-semibold backdrop-blur-sm sm:w-[9.6875rem] sm:min-w-[9.6875rem] sm:px-3 ${canSelectLeads ? "left-[6.25rem] sm:left-[6.75rem]" : "left-14 sm:left-16"}`}>Lead name</th>
                <th className="sticky top-0 z-30 min-w-[8.75rem] bg-muted/95 px-3 py-3 font-semibold backdrop-blur-sm">Phone</th>
                <th className="sticky top-0 z-30 min-w-[11.875rem] bg-muted/95 px-3 py-3 font-semibold backdrop-blur-sm">Email</th>
                <th className="sticky top-0 z-30 min-w-[8.125rem] bg-muted/95 px-3 py-3 font-semibold backdrop-blur-sm">City</th>
                <th className="sticky top-0 z-30 min-w-[9.0625rem] bg-muted/95 px-3 py-3 font-semibold backdrop-blur-sm">Stage</th>
                <th className="sticky top-0 z-30 min-w-[6.25rem] bg-muted/95 px-3 py-3 font-semibold backdrop-blur-sm">Priority</th>
                <th className="sticky top-0 z-30 min-w-[6.875rem] bg-muted/95 px-3 py-3 font-semibold backdrop-blur-sm">Category</th>
                <th className="sticky top-0 z-30 min-w-[13rem] bg-muted/95 px-3 py-3 font-semibold backdrop-blur-sm">Assigned owner</th>
                <th className="sticky top-0 z-30 min-w-[10rem] bg-muted/95 px-3 py-3 font-semibold backdrop-blur-sm">Assigned by</th>
                <th className="sticky top-0 z-30 min-w-[10.625rem] bg-muted/95 px-3 py-3 font-semibold backdrop-blur-sm">Assignment query</th>
                <th className="sticky top-0 z-30 min-w-[10.625rem] bg-muted/95 px-3 py-3 font-semibold backdrop-blur-sm">Next follow-up</th>
                <th className="sticky right-0 top-0 z-40 w-[5.5rem] min-w-[5.5rem] border-l bg-muted/95 px-1 py-3 text-right font-semibold backdrop-blur-sm sm:w-32 sm:min-w-32 sm:px-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {leadRows.map((lead, index) => {
                const nextFollowUp = nextFollowUpByLead.get(lead.id) ?? null;
                const assignmentQuery = latestQueryByLead.get(lead.id) ?? null;
                const queryAgeDays = assignmentQuery
                  ? Math.max(
                      0,
                      Math.floor(
                        ((assignmentQuery.closedAt ?? new Date()).getTime() -
                          assignmentQuery.assignedAt.getTime()) /
                          86_400_000,
                      ),
                    )
                  : null;
                const hasBeenUpdated = lead.updatedAt.getTime() > lead.createdAt.getTime();
                return (
                  <tr key={lead.id} className="group align-middle transition-colors duration-200 odd:bg-card even:bg-muted/25 hover:bg-primary/[0.055]">
                    {canSelectLeads && (
                      <td className="sticky left-0 z-20 w-11 min-w-11 border-r bg-card px-3 py-3 text-center group-hover:bg-muted">
                        <LeadRowCheckbox leadId={lead.id} leadName={lead.name} />
                      </td>
                    )}
                    <td className={`sticky z-20 w-14 min-w-14 border-r bg-card px-2 py-3 text-xs font-medium tabular-nums text-muted-foreground group-hover:bg-muted sm:w-16 sm:min-w-16 sm:px-4 ${canSelectLeads ? "left-11" : "left-0"}`}>
                      {(page - 1) * LEADS_PER_PAGE + index + 1}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 font-mono text-xs font-medium text-muted-foreground">{lead.leadNumber}</td>
                    <td className={`sticky z-20 w-[6.5rem] min-w-[6.5rem] border-r bg-card px-2 py-3 group-hover:bg-muted sm:w-[9.6875rem] sm:min-w-[9.6875rem] sm:px-3 ${canSelectLeads ? "left-[6.25rem] sm:left-[6.75rem]" : "left-14 sm:left-16"}`}>
                      <Link
                        href={`/leads/${lead.id}`}
                        className="block truncate font-semibold text-foreground hover:text-primary"
                      >
                        {lead.name}
                      </Link>
                      <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                        {hasBeenUpdated ? "Updated" : "Added"}{" "}
                        {formatDate(hasBeenUpdated ? lead.updatedAt : lead.createdAt)}
                      </p>
                    </td>
                    <td className="px-3 py-3">
                      {lead.phone ? (
                        <a href={`tel:${lead.phone}`} className="text-primary hover:underline">
                          {lead.phone}
                        </a>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="max-w-[15rem] truncate px-3 py-3">
                      {lead.email ? (
                        <a href={`mailto:${lead.email}`} className="text-muted-foreground hover:text-primary">
                          {lead.email}
                        </a>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {lead.city || <span className="text-muted-foreground">—</span>}
                    </td>
                    <td className="px-3 py-3">
                      <span className="inline-flex rounded-full border border-primary/15 bg-primary/5 px-2.5 py-1 text-[0.6875rem] font-medium text-primary">
                        {lead.status.replaceAll("_", " ")}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-1 text-[0.6875rem] font-medium ${
                          lead.priority === "HIGH" || lead.priority === "HOT"
                            ? "border-orange-500/20 bg-orange-500/10 text-orange-700 dark:text-orange-300"
                            : lead.priority === "COLD"
                              ? "border-sky-500/20 bg-sky-500/10 text-sky-700 dark:text-sky-300"
                              : "border-border bg-muted text-muted-foreground"
                        }`}
                      >
                        {lead.priority}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      {lead.category ? (
                        <span className="inline-flex rounded-full border bg-primary/5 px-2.5 py-1 text-xs font-medium">
                          {lead.category === "TICKET" ? "Ticket" : lead.category === "VISA" ? "Visa" : "Holiday"}
                        </span>
                      ) : (
                        <span className="text-xs text-muted-foreground">Not set</span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-sm">
                      {canAssignLeads && (
                        <LeadTableAssignee
                          leadId={lead.id}
                          leadName={lead.name}
                          assignedTo={lead.assignedTo}
                          assignedToName={lead.assignedToName}
                        />
                      )}
                      {!canAssignLeads && (
                        <span className={lead.assignedToName ? "font-medium" : "text-muted-foreground"}>
                          {lead.assignedToName ?? "Unassigned"}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 text-sm">
                      {assignedByMap.get(lead.id)?.assignedByName ? (
                        <>
                          <span className="font-medium">{assignedByMap.get(lead.id)?.assignedByName}</span>
                          {assignedByMap.get(lead.id)?.assignedAt && (
                            <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                              {formatDate(assignedByMap.get(lead.id)!.assignedAt)}
                            </p>
                          )}
                        </>
                      ) : (
                        <span className="text-xs text-muted-foreground">Not recorded</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {assignmentQuery ? (
                        <>
                          <span
                            className={`inline-flex rounded-full px-2 py-1 text-xs font-medium ${
                              assignmentQuery.status === "OPEN"
                                ? "bg-primary/10 text-primary"
                                : "bg-muted text-muted-foreground"
                            }`}
                          >
                            {assignmentQuery.status === "OPEN" ? "Open" : "Closed"} · {queryAgeDays}{" "}
                            {queryAgeDays === 1 ? "day" : "days"}
                          </span>
                          <p className="mt-1 text-[0.6875rem] text-muted-foreground">
                            Assigned {formatDate(assignmentQuery.assignedAt)}
                          </p>
                        </>
                      ) : (
                        <span className="text-xs text-muted-foreground">No query generated</span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {nextFollowUp ? (
                        <div className="space-y-1">
                          <span className="block font-medium">{formatDate(nextFollowUp.dueAt)}</span>
                          {nextFollowUp.isOverdue && (
                            <span className="inline-flex rounded-full bg-destructive/10 px-2 py-0.5 text-[0.625rem] font-semibold text-destructive">
                              Overdue
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-xs text-muted-foreground">Not scheduled</span>
                      )}
                    </td>
                    <td className="sticky right-0 z-20 w-[5.5rem] min-w-[5.5rem] border-l bg-card px-1 py-3 group-hover:bg-muted sm:w-32 sm:min-w-32 sm:px-2">
                      <div className="flex items-center justify-end gap-1 sm:gap-2">
                        {(canEditLeads || canScheduleFollowUp) && (
                          <LeadEditDialog
                            leadId={lead.id}
                            leadName={lead.name}
                            status={lead.status}
                            priority={lead.priority}
                            category={lead.category}
                            assignedTo={lead.assignedTo}
                            assignmentQuery={
                              assignmentQuery
                                ? {
                                    id: assignmentQuery.id,
                                    status: assignmentQuery.status,
                                    assignedAt: assignmentQuery.assignedAt.toISOString(),
                                    closedAt: assignmentQuery.closedAt?.toISOString() ?? null,
                                    daysOpen: queryAgeDays ?? 0,
                                  }
                                : null
                            }
                            assignedToName={lead.assignedToName}
                            canEdit={canEditLeads}
                            canScheduleFollowUp={canScheduleFollowUp}
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {leadRows.length === 0 && (
                <tr>
                  <td colSpan={14 + (canSelectLeads ? 1 : 0)} className="px-5 py-16 text-center">
                    <p className="font-medium">No leads found</p>
                    <p className="mt-1 text-sm text-muted-foreground">
                      {isExistingView
                        ? "Existing leads matched from uploaded sheets will appear here."
                        : "Adjust the filters or import a CSV to add new leads."}
                    </p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <LeadPagination page={page} totalPages={totalPages} params={params} />
        </section>
      </div>
    </LeadBulkSelectionProvider>
  );
}
