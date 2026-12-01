"use server";

import { hash } from "@node-rs/argon2";
import { and, eq, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { db } from "@/src/db";
import { accountsSecurity, auditLogs, sessions, userLeadCategories, users } from "@/src/db/schema";
import { getSession } from "@/src/lib/auth/session";

const categories = ["TICKET", "VISA", "HOLIDAY"] as const;
const usernameSchema = z.string().trim().min(3).max(100).regex(/^[a-zA-Z0-9._-]+$/);
const passwordSchema = z.string().min(12).max(128)
  .regex(/[a-z]/).regex(/[A-Z]/).regex(/[0-9]/).regex(/[^A-Za-z0-9]/);

async function requireSuperAdmin() {
  const session = await getSession();
  if (!session) redirect("/login");
  if (session.role !== "SUPER_ADMIN") redirect("/dashboard");
  return session;
}

function fail(message: string): never {
  redirect(`/users?error=${encodeURIComponent(message)}`);
}

function success(message: string): never {
  revalidatePath("/users");
  redirect(`/users?success=${encodeURIComponent(message)}`);
}

export async function createUserAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const parsed = z.object({
    fullName: z.string().trim().min(2).max(150),
    email: z.email().trim().max(255),
    username: usernameSchema,
    password: passwordSchema,
    categories: z.array(z.enum(categories)).min(1),
  }).safeParse({
    fullName: formData.get("fullName"),
    email: String(formData.get("email") ?? "").trim().toLowerCase(),
    username: String(formData.get("username") ?? "").trim().toLowerCase(),
    password: formData.get("password"),
    categories: formData.getAll("categories"),
  });
  if (!parsed.success) fail(parsed.error.issues[0]?.message ?? "Please check the user details.");

  const passwordHash = await hash(parsed.data.password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  try {
    const [user] = await db.insert(users).values({
      fullName: parsed.data.fullName,
      email: parsed.data.email,
      username: parsed.data.username,
      passwordHash,
      role: "STAFF",
      mustChangePassword: true,
      createdBy: actor.userId,
      updatedBy: actor.userId,
    }).returning({ id: users.id });
    await db.insert(userLeadCategories).values(parsed.data.categories.map((category) => ({ userId: user.id, category })));
    await db.insert(accountsSecurity).values({ userId: user.id });
    await db.insert(auditLogs).values({ actorId: actor.userId, action: "USER_CREATED", entityType: "USER", entityId: user.id, after: { username: parsed.data.username, categories: parsed.data.categories } });
  } catch (error) {
    if (error && typeof error === "object" && "code" in error && error.code === "23505") {
      fail("Email ya username pehle se registered hai.");
    }
    throw error;
  }
  success("User account created. Share the temporary password securely.");
}

export async function resetUserPasswordAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const parsed = z.object({ userId: z.uuid(), password: passwordSchema }).safeParse({
    userId: formData.get("userId"), password: formData.get("password"),
  });
  if (!parsed.success) fail(parsed.error.issues[0]?.message ?? "Enter a strong temporary password.");
  const [target] = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, parsed.data.userId)).limit(1);
  if (!target || target.role === "SUPER_ADMIN") fail("This account cannot be reset here.");
  const passwordHash = await hash(parsed.data.password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  await db.update(users).set({ passwordHash, mustChangePassword: true, version: sql`${users.version} + 1`, updatedBy: actor.userId, updatedAt: new Date() }).where(eq(users.id, target.id));
  await db.update(sessions).set({ revokedAt: new Date(), updatedAt: new Date() }).where(and(eq(sessions.userId, target.id), isNull(sessions.revokedAt)));
  await db.insert(auditLogs).values({ actorId: actor.userId, action: "USER_PASSWORD_RESET", entityType: "USER", entityId: target.id });
  success("Temporary password updated. User must change it after signing in.");
}

export async function updateUserAccessAction(formData: FormData) {
  const actor = await requireSuperAdmin();
  const parsed = z.object({ userId: z.uuid(), active: z.enum(["true", "false"]), categories: z.array(z.enum(categories)).min(1) }).safeParse({
    userId: formData.get("userId"), active: formData.get("active"), categories: formData.getAll("categories"),
  });
  if (!parsed.success) fail("Select at least one work category.");
  const [target] = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, parsed.data.userId)).limit(1);
  if (!target || target.role === "SUPER_ADMIN") fail("This account cannot be edited here.");
  await db.update(users).set({ active: parsed.data.active === "true", updatedBy: actor.userId, updatedAt: new Date() }).where(eq(users.id, target.id));
  await db.delete(userLeadCategories).where(eq(userLeadCategories.userId, target.id));
  await db.insert(userLeadCategories).values(parsed.data.categories.map((category) => ({ userId: target.id, category })));
  if (parsed.data.active === "false") await db.update(sessions).set({ revokedAt: new Date(), updatedAt: new Date() }).where(eq(sessions.userId, target.id));
  await db.insert(auditLogs).values({ actorId: actor.userId, action: "USER_ACCESS_UPDATED", entityType: "USER", entityId: target.id, after: { active: parsed.data.active === "true", categories: parsed.data.categories } });
  success("User access and work categories updated.");
}
