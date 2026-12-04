CREATE SEQUENCE "lead_number_seq" START WITH 1 INCREMENT BY 1 NO MINVALUE NO MAXVALUE CACHE 1;

ALTER TABLE "leads" ADD COLUMN "lead_number" varchar(32);

WITH numbered_leads AS (
  SELECT "id", row_number() OVER (ORDER BY "created_at", "id") AS number
  FROM "leads"
)
UPDATE "leads"
SET "lead_number" = 'LEAD-' || to_char(numbered_leads.number, 'FM000000')
FROM numbered_leads
WHERE "leads"."id" = numbered_leads."id";

SELECT setval(
  'lead_number_seq',
  greatest((SELECT count(*) FROM "leads"), 1),
  (SELECT count(*) > 0 FROM "leads")
);

ALTER TABLE "leads"
  ALTER COLUMN "lead_number"
  SET DEFAULT 'LEAD-' || to_char(nextval('lead_number_seq'), 'FM000000');
ALTER TABLE "leads" ALTER COLUMN "lead_number" SET NOT NULL;

CREATE UNIQUE INDEX "leads_lead_number_unique" ON "leads" ("lead_number");
