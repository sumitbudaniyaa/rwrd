CREATE TABLE "restaurant_groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(120) NOT NULL,
	"slug" varchar(100) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "restaurant_groups_slug_unique" UNIQUE("slug")
);
--> statement-breakpoint
CREATE TABLE "restaurant_group_memberships" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"group_id" uuid NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" varchar(50) DEFAULT 'manager' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_branch_membership_tenant_user" UNIQUE("restaurant_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "restaurants" ADD COLUMN "group_id" uuid;--> statement-breakpoint
ALTER TABLE "restaurant_group_memberships" ADD CONSTRAINT "restaurant_group_memberships_group_id_restaurant_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."restaurant_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_group_memberships" ADD CONSTRAINT "restaurant_group_memberships_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_group_memberships" ADD CONSTRAINT "restaurant_group_memberships_user_id_restaurant_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."restaurant_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_restaurant_groups_slug" ON "restaurant_groups" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "idx_branch_membership_user" ON "restaurant_group_memberships" USING btree ("user_id","is_active");--> statement-breakpoint
CREATE INDEX "idx_branch_membership_group_rest" ON "restaurant_group_memberships" USING btree ("group_id","restaurant_id");--> statement-breakpoint
ALTER TABLE "restaurants" ADD CONSTRAINT "restaurants_group_id_restaurant_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."restaurant_groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_restaurants_group" ON "restaurants" USING btree ("group_id");
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "restaurant_groups" TO tiptable_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "restaurant_group_memberships" TO tiptable_app;--> statement-breakpoint

ALTER TABLE "restaurant_group_memberships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "restaurant_group_memberships" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "restaurant_group_memberships";--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "restaurant_group_memberships"
  FOR ALL
  USING (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  )
  WITH CHECK (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  );