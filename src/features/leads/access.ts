import "server-only";

import { and, eq, exists, isNull, or } from "drizzle-orm";
import { db } from "@/src/db";
import { customers, followups, leads, userLeadCategories } from "@/src/db/schema";

export function staffLeadAccessCondition(userId: string) {
  return or(
    eq(leads.assignedTo, userId),
    exists(
      db
        .select({ userId: userLeadCategories.userId })
        .from(userLeadCategories)
        .where(
          and(
            eq(userLeadCategories.userId, userId),
            eq(userLeadCategories.category, leads.category),
          ),
        ),
    ),
  );
}

export function staffFollowUpAccessCondition(userId: string) {
  return or(
    eq(followups.assignedTo, userId),
    exists(
      db
        .select({ id: leads.id })
        .from(leads)
        .where(
          and(
            eq(leads.id, followups.leadId),
            isNull(leads.deletedAt),
            staffLeadAccessCondition(userId),
          ),
        ),
    ),
    exists(
      db
        .select({ id: customers.id })
        .from(customers)
        .where(
          and(
            eq(customers.id, followups.customerId),
            eq(customers.assignedTo, userId),
            isNull(customers.deletedAt),
          ),
        ),
    ),
  );
}
