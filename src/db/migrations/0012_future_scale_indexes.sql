CREATE EXTENSION IF NOT EXISTS "pg_trgm";

CREATE INDEX "users_email_lower_idx" ON "users" (lower("email"));
CREATE INDEX "users_username_lower_idx" ON "users" (lower("username"));
CREATE INDEX "users_full_name_trgm_idx" ON "users" USING gin ("full_name" gin_trgm_ops);
CREATE INDEX "users_role_name_live_idx"
  ON "users" ("role", "full_name", "id")
  WHERE "deleted_at" is null;
CREATE INDEX "users_active_name_live_idx"
  ON "users" ("full_name", "id")
  WHERE "active" = true and "deleted_at" is null;
CREATE INDEX "leads_existing_created_idx"
  ON "leads" ("is_existing", "created_at", "id")
  WHERE "deleted_at" is null;
CREATE INDEX "leads_name_trgm_idx" ON "leads" USING gin ("name" gin_trgm_ops);
CREATE INDEX "leads_phone_trgm_idx" ON "leads" USING gin ("phone" gin_trgm_ops);
CREATE INDEX "leads_email_trgm_idx" ON "leads" USING gin ("email" gin_trgm_ops);
CREATE INDEX "leads_company_trgm_idx" ON "leads" USING gin ("company" gin_trgm_ops);
CREATE INDEX "leads_city_trgm_idx" ON "leads" USING gin ("city" gin_trgm_ops);
