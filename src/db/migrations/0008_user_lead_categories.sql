CREATE TABLE "user_lead_categories" (
	"user_id" uuid NOT NULL,
	"category" "lead_category" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_lead_category_unique" UNIQUE("user_id", "category")
);
--> statement-breakpoint
ALTER TABLE "user_lead_categories" ADD CONSTRAINT "user_lead_categories_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
