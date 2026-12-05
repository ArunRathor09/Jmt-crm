import { and, isNull, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/src/db";
import { leads } from "@/src/db/schema";
import { getSession } from "@/src/lib/auth/session";

export async function POST(request: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (session.role !== "STAFF") {
    return NextResponse.json({ error: "Phone search is available only to staff users." }, { status: 403 });
  }

  const body = await request.json().catch(() => null);
  const phone = typeof body?.phone === "string" ? body.phone.trim() : "";
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 7) {
    return NextResponse.json({ error: "Enter a complete phone number." }, { status: 400 });
  }

  const normalizedPhone = sql<string>`regexp_replace(coalesce(${leads.phone}, ''), '[^0-9]', '', 'g')`;
  const normalizedAlternatePhone = sql<string>`regexp_replace(coalesce(${leads.alternatePhone}, ''), '[^0-9]', '', 'g')`;
  const results = await db
    .select({
      id: leads.id,
      leadNumber: leads.leadNumber,
      name: leads.name,
      status: leads.status,
    })
    .from(leads)
    .where(
      and(
        isNull(leads.deletedAt),
        sql`(${normalizedPhone} = ${digits} or ${normalizedAlternatePhone} = ${digits})`,
      ),
    )
    .limit(10);

  return NextResponse.json({ results });
}
