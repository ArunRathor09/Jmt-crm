import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/src/db";

export async function GET() {
  try {
    await db.execute(sql`select 1`);
    return NextResponse.json({
      status: "ok",
      service: "jmt-crm",
      timestamp: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json(
      {
        status: "error",
        service: "jmt-crm",
        timestamp: new Date().toISOString(),
      },
      { status: 503 },
    );
  }
}
