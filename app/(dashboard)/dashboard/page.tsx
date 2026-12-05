import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import Link from "next/link";
import { redirect } from "next/navigation";
import { db } from "@/src/db";
import { auditLogs, customers, followups, leads, tasks, users } from "@/src/db/schema";
import { getSession } from "@/src/lib/auth/session";
import {
  ArrowRight,
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarClock,
  CheckSquare2,
  Users,
} from "lucide-react";
import { LeadPhoneSearch } from "@/src/features/leads/lead-phone-search";

type DashboardStats = {
  totalLeads: number;
  wonLeads: number;
  activeCustomers: number;
  openTasks: number;
};

export const instant = false;

function formatDate(value: Date) {
  return new Intl.DateTimeFormat("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  }).format(value);
}



export default async function DashboardPage() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.mustChangePassword) redirect("/change-password");

  const [statsResult, upcomingFollowups, assignedLeads] = await Promise.all([
    db.execute<DashboardStats>(sql`
      with lead_stats as (
        select
          count(*)::int as "totalLeads",
          count(*) filter (where ${leads.status} = 'WON')::int as "wonLeads"
        from ${leads}
        where ${leads.deletedAt} is null
      )
      select
        lead_stats."totalLeads",
        lead_stats."wonLeads",
        (
          select count(*)::int
          from ${customers}
          where ${customers.deletedAt} is null
            and ${customers.status} = 'ACTIVE'
        ) as "activeCustomers",
        (
          select count(*)::int
          from ${tasks}
          where ${tasks.deletedAt} is null
            and ${tasks.status} in ('TODO', 'IN_PROGRESS', 'BLOCKED')
        ) as "openTasks"
      from lead_stats
    `),
    db
      .select({
        id: followups.id,
        dueAt: followups.dueAt,
        isOverdue: sql<boolean>`${followups.dueAt} < now()`,
        type: followups.type,
        name: sql<string>`coalesce(${leads.name}, ${customers.name}, 'Follow-up')`,
        phone: sql<string | null>`coalesce(${leads.phone}, ${customers.phone})`,
        leadAssignedTo: leads.assignedTo,
      })
      .from(followups)
      .leftJoin(leads, sql`${followups.leadId} = ${leads.id}`)
      .leftJoin(customers, sql`${followups.customerId} = ${customers.id}`)
      .where(
        and(
          inArray(followups.status, ["PENDING", "RESCHEDULED"]),
          isNull(followups.deletedAt),
        ),
      )
      .orderBy(followups.dueAt)
      .limit(5),
    db
      .select({
        id: leads.id,
        leadNumber: leads.leadNumber,
        name: leads.name,
        phone: leads.phone,
        status: leads.status,
        priority: leads.priority,
        category: leads.category,
        updatedAt: leads.updatedAt,
      })
      .from(leads)
      .where(and(eq(leads.assignedTo, session.userId), isNull(leads.deletedAt)))
      .orderBy(sql`${leads.updatedAt} desc`)
      .limit(5),
  ]);
  const stats = statsResult.rows[0];
  if (!stats) throw new Error("Dashboard statistics query returned no result.");

  const assignedLeadIds = assignedLeads.map((lead) => lead.id);
  const assignedByRows =
    assignedLeadIds.length === 0
      ? []
      : await db
          .selectDistinctOn([auditLogs.entityId], {
            entityId: auditLogs.entityId,
            assignedByName: users.fullName,
            assignedAt: auditLogs.createdAt,
          })
          .from(auditLogs)
          .leftJoin(users, eq(auditLogs.actorId, users.id))
          .where(
            and(
              eq(auditLogs.entityType, "LEAD"),
              eq(auditLogs.action, "LEAD_ASSIGNED"),
              inArray(auditLogs.entityId, assignedLeadIds),
            ),
          )
          .orderBy(auditLogs.entityId, desc(auditLogs.createdAt));
  const assignedByMap = new Map(
    assignedByRows
      .filter((row) => row.entityId)
      .map((row) => [row.entityId as string, row]),
  );


  const conversionRate = stats.totalLeads
    ? `${Math.round((stats.wonLeads / stats.totalLeads) * 100)}%`
    : "0%";
  const kpis = [
    {
      label: "Total leads",
      value: stats.totalLeads,
      icon: Users,
      iconTone: "bg-primary/10 text-primary",
    },
    {
      label: "Active customers",
      value: stats.activeCustomers,
      icon: BriefcaseBusiness,
      iconTone: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
    },
    {
      label: "Conversion rate",
      value: conversionRate,
      icon: ArrowUpRight,
      iconTone: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    },
    {
      label: "Open tasks",
      value: stats.openTasks,
      icon: CheckSquare2,
      iconTone: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
    },
  ];

  return (
    <div className="workspace-page space-y-6 pb-8 sm:space-y-8">
      <header className="relative isolate overflow-hidden rounded-[1.75rem] border border-white/10 bg-gradient-to-br from-[#123d69] via-primary to-[#071d35] px-5 py-7 text-primary-foreground shadow-xl shadow-primary/15 sm:px-8 sm:py-9">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full border-[2.5rem] border-white/[0.07]" />
        <div aria-hidden="true" className="pointer-events-none absolute right-28 top-16 h-40 w-40 rounded-full bg-white/[0.04] blur-2xl" />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.08] px-3 py-1.5 text-[0.6875rem] font-semibold uppercase tracking-[0.16em] text-white/75">
              <CalendarClock aria-hidden="true" className="h-3.5 w-3.5" />
              {new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeZone: "Asia/Kolkata" }).format(new Date())}
            </div>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight sm:text-3xl">Welcome back, {session.fullName}</h1>
            <p className="mt-2 max-w-xl text-sm leading-6 text-white/70">Your workspace at a glance. Review your pipeline and plan the next customer conversations.</p>
          </div>
          <Link href="/leads" className="inline-flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-white px-5 text-sm font-semibold text-primary shadow-lg shadow-black/10 transition hover:-translate-y-0.5 hover:bg-white/90">
            Manage leads <ArrowRight aria-hidden="true" className="h-4 w-4" />
          </Link>
        </div>
      </header>

      {session.role === "STAFF" && <LeadPhoneSearch />}

      <section aria-label="Performance overview" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4 sm:gap-4">
        {kpis.map((kpi, index) => {
          const Icon = kpi.icon;
          const value = typeof kpi.value === "number" ? new Intl.NumberFormat("en-IN").format(kpi.value) : kpi.value;
          return (
            <article key={kpi.label} className="group relative overflow-hidden rounded-2xl border bg-card p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg sm:p-6">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-medium text-muted-foreground">{kpi.label}</p>
                <span className={`grid h-11 w-11 place-items-center rounded-2xl ${kpi.iconTone}`}><Icon aria-hidden="true" className="h-[1.125rem] w-[1.125rem]" /></span>
              </div>
              <div className="mt-5 flex items-end justify-between">
                <p className="text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl">{value}</p>
                <span className="text-xs font-medium text-muted-foreground">{index === 2 ? "of total leads" : "in your workspace"}</span>
              </div>
              <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-0.5 origin-left scale-x-0 bg-primary/70 transition-transform duration-200 group-hover:scale-x-100" />
            </article>
          );
        })}
      </section>

      <section className="grid items-start gap-5 xl:grid-cols-2 xl:gap-6">
        <article className="overflow-hidden rounded-2xl border bg-card shadow-sm">
          <div className="flex items-start justify-between gap-3 border-b px-5 py-5 sm:px-6">
            <div>
              <div className="flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><Users aria-hidden="true" className="h-[1.125rem] w-[1.125rem]" /></span>
                <div><h2 className="font-semibold tracking-tight">Assigned leads</h2><p className="mt-0.5 text-xs text-muted-foreground">Your active pipeline</p></div>
              </div>
            </div>
            <Link href="/leads?scope=assigned" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-primary transition-colors hover:bg-primary/5">View all <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" /></Link>
          </div>
          <div className="flex items-center justify-between border-b bg-muted/25 px-5 py-3 text-xs text-muted-foreground sm:px-6">
            <span>Recently updated</span><span className="rounded-full bg-background px-2.5 py-1 font-semibold text-foreground">{assignedLeads.length} shown</span>
          </div>
          {assignedLeads.length > 0 ? (
            <div className="space-y-3 p-4 sm:p-5">
              {assignedLeads.map((lead) => {
                const assignedBy = assignedByMap.get(lead.id);
                return (
                  <Link key={lead.id} href={`/leads/${lead.id}`} className="group block rounded-xl border bg-background p-4 transition hover:border-primary/30 hover:bg-muted/20 hover:shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0"><p className="truncate font-semibold tracking-tight group-hover:text-primary">{lead.name}</p><p className="mt-1 text-xs font-medium text-muted-foreground">{lead.leadNumber}</p></div>
                      <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-1 text-[0.6875rem] font-semibold text-primary">{lead.status.replaceAll("_", " ")}</span>
                    </div>
                    <div className="mt-4 grid grid-cols-2 gap-3 border-t pt-3">
                      <div className="min-w-0"><p className="text-[0.625rem] font-semibold uppercase tracking-wider text-muted-foreground">Contact</p><p className="mt-1 truncate text-xs font-medium">{session.role === "STAFF" ? "XXX-XXX-XXXX" : lead.phone || "No phone added"}</p></div>
                      <div className="min-w-0"><p className="text-[0.625rem] font-semibold uppercase tracking-wider text-muted-foreground">Assigned by</p><p className="mt-1 truncate text-xs font-medium">{assignedBy?.assignedByName ?? "Not recorded"}</p></div>
                    </div>
                  </Link>
                );
              })}
            </div>
          ) : (
            <div className="px-5 py-12 text-center sm:px-6"><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-muted text-muted-foreground"><Users aria-hidden="true" className="h-5 w-5" /></div><p className="mt-3 text-sm font-semibold">No assigned leads yet</p><p className="mt-1 text-sm text-muted-foreground">Leads assigned to you will appear here.</p></div>
          )}
        </article>

        <article className="overflow-hidden rounded-2xl border bg-card shadow-sm">
          <div className="flex items-start justify-between gap-3 border-b px-5 py-5 sm:px-6">
            <div className="flex items-center gap-3">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300"><CalendarClock aria-hidden="true" className="h-[1.125rem] w-[1.125rem]" /></span>
              <div><h2 className="font-semibold tracking-tight">Next follow-ups</h2><p className="mt-0.5 text-xs text-muted-foreground">Keep every conversation moving</p></div>
            </div>
            <Link href="/leads" className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-primary transition-colors hover:bg-primary/5">View leads <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" /></Link>
          </div>
          <div className="flex items-center justify-between border-b bg-muted/25 px-5 py-3 text-xs text-muted-foreground sm:px-6">
            <span>Upcoming schedule</span><span className="rounded-full bg-background px-2.5 py-1 font-semibold text-foreground">{upcomingFollowups.length} scheduled</span>
          </div>
          {upcomingFollowups.length > 0 ? (
            <div className="space-y-3 p-4 sm:p-5">
              {upcomingFollowups.map((followup) => (
                <article key={followup.id} className="rounded-xl border bg-background p-4 transition hover:border-primary/25 hover:shadow-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate font-semibold tracking-tight">{followup.name}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {session.role === "STAFF"
                          ? "XXX-XXX-XXXX"
                          : followup.phone ?? followup.type}
                      </p>
                    </div>
                    <span className={`shrink-0 rounded-full px-2.5 py-1 text-[0.6875rem] font-semibold ${followup.isOverdue ? "bg-destructive/10 text-destructive" : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"}`}>{followup.isOverdue ? "Overdue" : "Scheduled"}</span>
                  </div>
                  <div className="mt-4 grid grid-cols-2 gap-3 border-t pt-3">
                    <div><p className="text-[0.625rem] font-semibold uppercase tracking-wider text-muted-foreground">Follow-up type</p><p className="mt-1 text-xs font-medium">{followup.type.replaceAll("_", " ")}</p></div>
                    <div><p className="text-[0.625rem] font-semibold uppercase tracking-wider text-muted-foreground">Due date</p><p className="mt-1 text-xs font-medium">{formatDate(followup.dueAt)}</p></div>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="px-5 py-12 text-center sm:px-6"><div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-muted text-muted-foreground"><CalendarClock aria-hidden="true" className="h-5 w-5" /></div><p className="mt-3 text-sm font-semibold">You&apos;re all caught up</p><p className="mt-1 text-sm text-muted-foreground">Scheduled follow-ups will appear here.</p></div>
          )}
        </article>
      </section>
    </div>
  );
}
