CREATE TABLE "table_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"table_id" uuid NOT NULL,
	"status" varchar(20) DEFAULT 'open' NOT NULL,
	"party_size" integer,
	"opened_by" varchar(20) DEFAULT 'staff' NOT NULL,
	"opened_by_user_id" uuid,
	"closed_by_user_id" uuid,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"billing_requested_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "waiter_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"table_id" uuid NOT NULL,
	"table_session_id" uuid,
	"reason" varchar(30) DEFAULT 'assistance' NOT NULL,
	"note" varchar(250),
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"acknowledged_by_user_id" uuid,
	"acknowledged_at" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tables" ADD COLUMN "seats" integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE "tables" ADD COLUMN "is_reserved" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tables" ADD COLUMN "reservation_name" varchar(120);--> statement-breakpoint
ALTER TABLE "tables" ADD COLUMN "reservation_party_size" integer;--> statement-breakpoint
ALTER TABLE "tables" ADD COLUMN "reservation_time" varchar(50);--> statement-breakpoint
ALTER TABLE "tables" ADD COLUMN "reservation_note" varchar(250);--> statement-breakpoint
ALTER TABLE "table_sessions" ADD CONSTRAINT "table_sessions_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_sessions" ADD CONSTRAINT "table_sessions_table_id_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "public"."tables"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_sessions" ADD CONSTRAINT "table_sessions_opened_by_user_id_restaurant_users_id_fk" FOREIGN KEY ("opened_by_user_id") REFERENCES "public"."restaurant_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "table_sessions" ADD CONSTRAINT "table_sessions_closed_by_user_id_restaurant_users_id_fk" FOREIGN KEY ("closed_by_user_id") REFERENCES "public"."restaurant_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waiter_calls" ADD CONSTRAINT "waiter_calls_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waiter_calls" ADD CONSTRAINT "waiter_calls_table_id_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "public"."tables"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waiter_calls" ADD CONSTRAINT "waiter_calls_table_session_id_table_sessions_id_fk" FOREIGN KEY ("table_session_id") REFERENCES "public"."table_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waiter_calls" ADD CONSTRAINT "waiter_calls_acknowledged_by_user_id_restaurant_users_id_fk" FOREIGN KEY ("acknowledged_by_user_id") REFERENCES "public"."restaurant_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_table_sessions_one_live_per_table" ON "table_sessions" USING btree ("restaurant_id","table_id") WHERE "table_sessions"."status" IN ('open', 'billing');--> statement-breakpoint
CREATE INDEX "idx_table_sessions_tenant_status" ON "table_sessions" USING btree ("restaurant_id","status");--> statement-breakpoint
CREATE INDEX "idx_waiter_calls_tenant_status_time" ON "waiter_calls" USING btree ("restaurant_id","status","created_at");--> statement-breakpoint
CREATE INDEX "idx_waiter_calls_table_status" ON "waiter_calls" USING btree ("restaurant_id","table_id","status");--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "table_sessions", "waiter_calls" TO tiptable_app;--> statement-breakpoint

ALTER TABLE "table_sessions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "table_sessions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "table_sessions";--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "table_sessions"
  FOR ALL
  USING (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  )
  WITH CHECK (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  );--> statement-breakpoint

ALTER TABLE "waiter_calls" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "waiter_calls" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "waiter_calls";--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "waiter_calls"
  FOR ALL
  USING (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  )
  WITH CHECK (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  );