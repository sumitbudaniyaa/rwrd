CREATE TABLE "billing_duration_discounts" (
	"duration_months" integer PRIMARY KEY NOT NULL,
	"label" varchar(50) NOT NULL,
	"discount_percent" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "module_catalog" (
	"key" varchar(50) PRIMARY KEY NOT NULL,
	"name" varchar(100) NOT NULL,
	"description" varchar(500) NOT NULL,
	"monthly_price_inr" integer NOT NULL,
	"included_capabilities" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "subscriptions" ALTER COLUMN "plan_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_plans" ADD COLUMN "enabled_modules" jsonb DEFAULT '["tipping","reviews"]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_plans" ADD COLUMN "is_custom" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "billing_plans" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "enabled_modules" jsonb DEFAULT '["tipping","reviews"]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "custom_plan_name" varchar(120);--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "custom_price_inr" integer;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "custom_monthly_fee_inr" integer;--> statement-breakpoint
ALTER TABLE "subscriptions" ADD COLUMN "custom_duration_months" integer;--> statement-breakpoint
UPDATE "subscriptions" AS s SET "enabled_modules" = p."enabled_modules" FROM "billing_plans" AS p WHERE s."plan_id" = p."id";--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'tiptable_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "module_catalog", "billing_duration_discounts" TO tiptable_app;
  END IF;
END
$$;