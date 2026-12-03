ALTER TABLE "leads" ADD COLUMN "is_existing" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "leads" ALTER COLUMN "is_existing" SET DEFAULT false;