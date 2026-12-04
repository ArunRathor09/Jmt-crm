import { and, asc, count, eq, inArray, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { KeyRound, ShieldCheck, UserPlus, UsersRound } from "lucide-react";
import Link from "next/link";
import { db } from "@/src/db";
import { PasswordField } from "@/src/components/forms/password-field";
import { UsernameField } from "@/src/components/forms/username-field";
import { userLeadCategories, users } from "@/src/db/schema";
import { createUserAction, resetUserPasswordAction, updateUserAccessAction } from "@/src/features/users/actions";
import { getSession } from "@/src/lib/auth/session";

export const instant = false;

const categoryOptions = [
  { value: "TICKET", label: "Ticket" },
  { value: "VISA", label: "Visa" },
  { value: "HOLIDAY", label: "Holiday" },
] as const;
type Query = { error?: string; success?: string; field?: string; page?: string };
const USERS_PER_PAGE = 50;

export default async function UsersPage({ searchParams }: { searchParams: Promise<Query> }) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "SUPER_ADMIN") redirect("/dashboard");
  const params = await searchParams;
  const requestedPage = Number(params.page);
  const safeRequestedPage =
    Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const staffCondition = and(eq(users.role, "STAFF"), isNull(users.deletedAt));
  const [staffCountRows, activeCountRows] = await Promise.all([
    db.select({ value: count() }).from(users).where(staffCondition),
    db.select({ value: count() }).from(users).where(and(staffCondition, eq(users.active, true))),
  ]);
  const totalStaff = staffCountRows[0]?.value ?? 0;
  const activeStaff = activeCountRows[0]?.value ?? 0;
  const totalPages = Math.max(1, Math.ceil(totalStaff / USERS_PER_PAGE));
  const page = Math.min(safeRequestedPage, totalPages);
  const pageUsers = await db.select({ id: users.id }).from(users)
    .where(staffCondition)
    .orderBy(asc(users.fullName), asc(users.id))
    .limit(USERS_PER_PAGE)
    .offset((page - 1) * USERS_PER_PAGE);
  const rows = pageUsers.length === 0 ? [] : await db.select({
    id: users.id, fullName: users.fullName, email: users.email, username: users.username,
    active: users.active, createdAt: users.createdAt, mustChangePassword: users.mustChangePassword,
    category: userLeadCategories.category,
  }).from(users)
    .leftJoin(userLeadCategories, eq(userLeadCategories.userId, users.id))
    .where(and(inArray(users.id, pageUsers.map(({ id }) => id)), isNull(users.deletedAt)))
    .orderBy(asc(users.fullName), asc(users.id), asc(userLeadCategories.category));
  const userMap = new Map<string, (typeof rows)[number] & { categories: string[] }>();
  for (const row of rows) {
    const user = userMap.get(row.id) ?? { ...row, categories: [] };
    if (row.category) user.categories.push(row.category);
    userMap.set(row.id, user);
  }
  const staff = [...userMap.values()];
  const usernameError = params.field === "username" ||
    params.error === "Username can only contain letters, numbers, periods, underscores, and hyphens."
    ? params.error
    : undefined;
  const inputClass = "mt-1.5 h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/10";

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-3 xl:h-[calc(100dvh-8rem)] xl:min-h-[37.5rem] xl:overflow-hidden">
      <section className="relative flex shrink-0 flex-wrap items-center justify-between gap-3 overflow-hidden rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950 px-5 py-3.5 text-white shadow-lg">
        <div className="pointer-events-none absolute -right-6 -top-24 h-52 w-52 rounded-full bg-indigo-400/20 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/15 bg-white/10 text-indigo-100"><ShieldCheck className="h-5 w-5" /></span>
          <div><p className="text-[0.625rem] font-semibold uppercase tracking-[0.16em] text-indigo-200">Super admin workspace</p><h1 className="text-xl font-semibold tracking-tight">Team access</h1></div>
          <p className="hidden max-w-md border-l border-white/15 pl-3 text-xs leading-5 text-slate-300 lg:block">Create accounts, manage access, and route leads to the right specialists.</p>
        </div>
        <div className="relative flex items-center gap-4 rounded-xl border border-white/10 bg-white/10 px-3 py-2 backdrop-blur">
          <div className="flex items-center gap-2"><UsersRound className="h-4 w-4 text-indigo-200" /><span className="text-sm font-semibold">{totalStaff}</span><span className="text-xs text-slate-300">Team</span></div>
          <span className="h-5 w-px bg-white/15" />
          <div className="flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-emerald-400" /><span className="text-sm font-semibold">{activeStaff}</span><span className="text-xs text-slate-300">Active</span></div>
        </div>
      </section>

      {params.error && !usernameError && <p role="alert" className="shrink-0 rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-2.5 text-sm text-destructive">{params.error}</p>}
      {params.success && <p role="status" className="shrink-0 rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-4 py-2.5 text-sm text-emerald-700 dark:text-emerald-300">{params.success}</p>}

      <section className="grid gap-4 xl:min-h-0 xl:flex-1 xl:grid-cols-[minmax(26.25rem,0.95fr)_minmax(0,1.05fr)]">
        <div className="rounded-2xl border border-border/80 bg-card p-4 shadow-sm xl:min-h-0 xl:overflow-y-auto">
          <div className="mb-3 flex items-start gap-3"><span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><UserPlus className="h-4 w-4" /></span><div><h2 className="text-sm font-semibold">Create a team account</h2><p className="mt-0.5 text-[0.6875rem] leading-4 text-muted-foreground">The user can sign in immediately with their email or username.</p></div></div>
          <form action={createUserAction} className="space-y-3">
            <fieldset className="space-y-2"><legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">1. Account details</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="block text-xs font-medium">Full name<input required name="fullName" autoComplete="name" className={inputClass} placeholder="e.g. Aisha Khan" /></label>
                <label className="block text-xs font-medium">Work email<input required name="email" type="email" autoComplete="email" className={inputClass} placeholder="aisha@company.com" /></label>
              </div>
            </fieldset>
            <fieldset className="space-y-2 border-t border-border/70 pt-3"><legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">2. Sign-in details</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                <UsernameField serverError={usernameError} />
                <PasswordField id="confirm-user-password" name="confirmPassword" label="Confirm password" placeholder="Enter it again" compact />
                <PasswordField id="create-user-password" name="password" label="Account password" placeholder="Create a secure password" showGuidance compact className="sm:col-span-2" />
              </div>
            </fieldset>
            <fieldset className="border-t border-border/70 pt-3"><legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">3. Lead access</legend><div className="mt-2 grid grid-cols-3 gap-2">{categoryOptions.map((category) => <label key={category.value} className="flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-border/80 px-2.5 text-xs font-medium transition-colors hover:border-primary/40 hover:bg-primary/5"><input type="checkbox" name="categories" value={category.value} className="h-3.5 w-3.5 accent-primary" />{category.label}</label>)}</div></fieldset>
            <div className="flex items-center gap-2 rounded-lg border border-primary/15 bg-primary/[0.04] px-3 py-2 text-[0.625rem] leading-4 text-muted-foreground"><ShieldCheck className="h-4 w-4 shrink-0 text-primary" />Credentials are stored securely. Share the password through a trusted channel.</div>
            <button className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90"><UserPlus className="h-4 w-4" />Create active account</button>
          </form>
        </div>

        <div className="flex min-h-0 flex-col gap-3 xl:overflow-hidden">
          <div className="flex shrink-0 flex-wrap items-end justify-between gap-3">
            <div><h2 className="text-base font-semibold">Team members</h2><p className="mt-0.5 text-xs text-muted-foreground">Manage account status, lead access, and password resets. Showing {staff.length} of {totalStaff}.</p></div>
            {totalPages > 1 && (
              <nav aria-label="Team member pages" className="flex items-center gap-2">
                {page > 1 ? <Link href={`/users?page=${page - 1}`} className="rounded-lg border px-3 py-2 text-xs font-medium transition-colors hover:bg-accent">Previous</Link> : <span className="rounded-lg border px-3 py-2 text-xs text-muted-foreground/50">Previous</span>}
                <span className="text-xs tabular-nums text-muted-foreground">Page {page} of {totalPages}</span>
                {page < totalPages ? <Link href={`/users?page=${page + 1}`} className="rounded-lg border px-3 py-2 text-xs font-medium transition-colors hover:bg-accent">Next</Link> : <span className="rounded-lg border px-3 py-2 text-xs text-muted-foreground/50">Next</span>}
              </nav>
            )}
          </div>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
          {staff.length === 0 ? <div className="rounded-2xl border border-dashed p-8 text-center text-sm text-muted-foreground">No staff accounts yet. Create the first team login to get started.</div> : staff.map((user) => (
            <article key={user.id} className="rounded-2xl border border-border/80 bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-full bg-gradient-to-br from-indigo-500/15 to-primary/10 text-sm font-semibold text-primary">{user.fullName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span><div><h3 className="font-semibold">{user.fullName}</h3><p className="mt-0.5 text-xs text-muted-foreground">@{user.username} · {user.email}</p></div></div><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${user.active ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground"}`}>{user.active ? "Active" : "Disabled"}</span></div>
              {user.mustChangePassword && <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">Password update required at next sign in.</p>}
              <form action={updateUserAccessAction} className="mt-4 border-t border-border/70 pt-4"><input type="hidden" name="userId" value={user.id} /><p className="mb-2 text-[0.6875rem] font-semibold uppercase tracking-wide text-muted-foreground">Lead access</p><div className="flex flex-wrap items-center gap-2">{categoryOptions.map((category) => <label key={category.value} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs"><input type="checkbox" name="categories" value={category.value} defaultChecked={user.categories.includes(category.value)} className="accent-primary" />{category.label}</label>)}<select name="active" defaultValue={String(user.active)} aria-label={`Status for ${user.fullName}`} className="ml-auto h-9 rounded-lg border bg-background px-2.5 text-xs"><option value="true">Active</option><option value="false">Disabled</option></select><button className="h-9 rounded-lg bg-secondary px-3 text-xs font-semibold hover:bg-secondary/80">Save access</button></div></form>
              <details className="mt-3 border-t border-border/70 pt-3"><summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground"><KeyRound className="h-3.5 w-3.5" />Set a new password</summary><form action={resetUserPasswordAction} className="mt-3 space-y-3"><input type="hidden" name="userId" value={user.id} /><PasswordField id={`reset-password-${user.id}`} name="password" label="New password" placeholder="Create a new password" showGuidance compact /><button className="h-10 rounded-lg border border-primary/25 px-3 text-xs font-semibold text-primary hover:bg-primary/5">Update password</button></form><p className="mt-2 text-[0.6875rem] leading-5 text-muted-foreground">This replaces the current password and signs out all active sessions. Share the new credentials securely.</p></details>
            </article>
          ))}
          </div>
        </div>
      </section>
    </div>
  );
}
