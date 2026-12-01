import { and, asc, eq, isNull } from "drizzle-orm";
import { redirect } from "next/navigation";
import { KeyRound, ShieldCheck, UserPlus, UsersRound } from "lucide-react";
import { db } from "@/src/db";
import { userLeadCategories, users } from "@/src/db/schema";
import { createUserAction, resetUserPasswordAction, updateUserAccessAction } from "@/src/features/users/actions";
import { getSession } from "@/src/lib/auth/session";

export const instant = false;

const categoryOptions = [
  { value: "TICKET", label: "Ticket" },
  { value: "VISA", label: "Visa" },
  { value: "HOLIDAY", label: "Holiday" },
] as const;
type Query = { error?: string; success?: string };

export default async function UsersPage({ searchParams }: { searchParams: Promise<Query> }) {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "SUPER_ADMIN") redirect("/dashboard");
  const params = await searchParams;
  const rows = await db.select({
    id: users.id, fullName: users.fullName, email: users.email, username: users.username,
    active: users.active, createdAt: users.createdAt, mustChangePassword: users.mustChangePassword,
    category: userLeadCategories.category,
  }).from(users)
    .leftJoin(userLeadCategories, eq(userLeadCategories.userId, users.id))
    .where(and(eq(users.role, "STAFF"), isNull(users.deletedAt)))
    .orderBy(asc(users.fullName));
  const userMap = new Map<string, (typeof rows)[number] & { categories: string[] }>();
  for (const row of rows) {
    const user = userMap.get(row.id) ?? { ...row, categories: [] };
    if (row.category) user.categories.push(row.category);
    userMap.set(row.id, user);
  }
  const staff = [...userMap.values()];
  const inputClass = "mt-1.5 h-11 w-full rounded-xl border border-border bg-background px-3.5 text-sm outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/10";

  return (
    <div className="mx-auto max-w-7xl space-y-7">
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 p-7 text-white shadow-xl sm:p-9">
        <div className="pointer-events-none absolute -right-10 -top-24 h-72 w-72 rounded-full bg-indigo-400/20 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-medium text-indigo-100"><ShieldCheck className="h-3.5 w-3.5" /> Super admin workspace</div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Team access</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-slate-300">Create secure CRM accounts, manage team access, and route leads to the right specialists from one workspace.</p>
          </div>
          <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-white/10 px-4 py-3 backdrop-blur">
            <UsersRound className="h-5 w-5 text-indigo-200" /><div><p className="text-2xl font-semibold leading-none">{staff.length}</p><p className="mt-1 text-xs text-slate-300">Team accounts</p></div>
            <span className="mx-1 h-9 w-px bg-white/15" />
            <div><p className="text-2xl font-semibold leading-none">{staff.filter((user) => user.active).length}</p><p className="mt-1 text-xs text-slate-300">Active</p></div>
          </div>
        </div>
      </section>

      {params.error && <p role="alert" className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm text-destructive">{params.error}</p>}
      {params.success && <p role="status" className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">{params.success}</p>}

      <section className="grid gap-6 xl:grid-cols-[minmax(300px,0.8fr)_minmax(0,1.5fr)]">
        <div className="rounded-2xl border border-border/80 bg-card p-5 shadow-sm sm:p-6">
          <div className="mb-5 flex items-start gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-primary/10 text-primary"><UserPlus className="h-5 w-5" /></span><div><h2 className="font-semibold">Create a team account</h2><p className="mt-1 text-xs leading-5 text-muted-foreground">Set the account password once. The user can sign in to the CRM immediately with their email or username.</p></div></div>
          <form action={createUserAction} className="space-y-5">
            <fieldset className="space-y-3"><legend className="mb-2 text-sm font-semibold">1. Account details</legend>
              <label className="block text-sm font-medium">Full name<input required name="fullName" autoComplete="name" className={inputClass} placeholder="e.g. Aisha Khan" /></label>
              <label className="block text-sm font-medium">Work email<input required name="email" type="email" autoComplete="email" className={inputClass} placeholder="aisha@company.com" /></label>
            </fieldset>
            <fieldset className="space-y-3 border-t border-border/70 pt-4"><legend className="mb-2 text-sm font-semibold">2. Sign-in details</legend>
              <label className="block text-sm font-medium">Username<input required name="username" autoComplete="username" minLength={3} maxLength={100} pattern="[a-zA-Z0-9._-]+" className={inputClass} placeholder="aisha.khan" /><span className="mt-1 block text-xs font-normal text-muted-foreground">Use letters, numbers, dots, underscores, or hyphens.</span></label>
              <label className="block text-sm font-medium">Account password<input required name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} className={inputClass} placeholder="Create a secure password" /><span className="mt-1 block text-xs font-normal text-muted-foreground">12+ characters with uppercase, lowercase, number, and symbol.</span></label>
              <label className="block text-sm font-medium">Confirm password<input required name="confirmPassword" type="password" autoComplete="new-password" minLength={12} maxLength={128} className={inputClass} placeholder="Enter the same password again" /></label>
            </fieldset>
            <fieldset className="border-t border-border/70 pt-4"><legend className="text-sm font-semibold">3. Work categories</legend><p className="mt-1 text-xs leading-5 text-muted-foreground">Categories determine which leads this team member can access and receive.</p><div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">{categoryOptions.map((category) => <label key={category.value} className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-border/80 px-3 text-sm font-medium transition-colors hover:border-primary/40 hover:bg-primary/5"><input type="checkbox" name="categories" value={category.value} className="h-4 w-4 accent-primary" />{category.label}</label>)}</div></fieldset>
            <div className="rounded-xl border border-primary/15 bg-primary/[0.04] px-3.5 py-3 text-xs leading-5 text-muted-foreground"><ShieldCheck className="mr-1.5 inline h-3.5 w-3.5 text-primary" />Credentials are stored securely. Share the password with the user through a trusted channel.</div>
            <button className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90"><UserPlus className="h-4 w-4" />Create active account</button>
          </form>
        </div>

        <div className="space-y-4">
          <div className="flex items-end justify-between gap-3"><div><h2 className="text-lg font-semibold">Team members</h2><p className="mt-1 text-sm text-muted-foreground">Manage account status, lead access, and password resets.</p></div></div>
          {staff.length === 0 ? <div className="rounded-2xl border border-dashed p-10 text-center text-sm text-muted-foreground">No staff accounts yet. Create the first team login to get started.</div> : staff.map((user) => (
            <article key={user.id} className="rounded-2xl border border-border/80 bg-card p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3"><div className="flex items-center gap-3"><span className="grid h-11 w-11 place-items-center rounded-full bg-gradient-to-br from-indigo-500/15 to-primary/10 text-sm font-semibold text-primary">{user.fullName.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</span><div><h3 className="font-semibold">{user.fullName}</h3><p className="mt-0.5 text-xs text-muted-foreground">@{user.username} · {user.email}</p></div></div><span className={`rounded-full px-2.5 py-1 text-xs font-medium ${user.active ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-muted text-muted-foreground"}`}>{user.active ? "Active" : "Disabled"}</span></div>
              {user.mustChangePassword && <p className="mt-3 text-xs text-amber-700 dark:text-amber-300">Password update required at next sign in.</p>}
              <form action={updateUserAccessAction} className="mt-4 border-t border-border/70 pt-4"><input type="hidden" name="userId" value={user.id} /><p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Lead access</p><div className="flex flex-wrap items-center gap-2">{categoryOptions.map((category) => <label key={category.value} className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs"><input type="checkbox" name="categories" value={category.value} defaultChecked={user.categories.includes(category.value)} className="accent-primary" />{category.label}</label>)}<select name="active" defaultValue={String(user.active)} aria-label={`Status for ${user.fullName}`} className="ml-auto h-9 rounded-lg border bg-background px-2.5 text-xs"><option value="true">Active</option><option value="false">Disabled</option></select><button className="h-9 rounded-lg bg-secondary px-3 text-xs font-semibold hover:bg-secondary/80">Save access</button></div></form>
              <details className="mt-3 border-t border-border/70 pt-3"><summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground"><KeyRound className="h-3.5 w-3.5" />Set a new password</summary><form action={resetUserPasswordAction} className="mt-3 flex flex-wrap gap-2"><input type="hidden" name="userId" value={user.id} /><input required name="password" type="password" autoComplete="new-password" minLength={12} maxLength={128} placeholder="New password (12+ characters)" className="h-10 min-w-0 flex-1 rounded-lg border bg-background px-3 text-xs" /><button className="h-10 rounded-lg border border-primary/25 px-3 text-xs font-semibold text-primary hover:bg-primary/5">Update password</button></form><p className="mt-2 text-[11px] leading-5 text-muted-foreground">This replaces the current password and signs out all active sessions. Share the new credentials securely.</p></details>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}
