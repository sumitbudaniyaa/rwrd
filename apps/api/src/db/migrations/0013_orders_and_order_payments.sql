CREATE TABLE "order_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"menu_item_id" uuid,
	"item_name" varchar(120) NOT NULL,
	"dietary_type" varchar(20) NOT NULL,
	"quantity" integer NOT NULL,
	"unit_base_price_paise" integer NOT NULL,
	"modifiers_total_paise" integer NOT NULL,
	"line_total_paise" integer NOT NULL,
	"selected_modifiers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"deducted_ingredients" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"track_stock_deducted" boolean DEFAULT false NOT NULL,
	"special_instructions" varchar(300),
	"kitchen_status" varchar(20) DEFAULT 'pending' NOT NULL,
	"inventory_deducted" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"provider" varchar(30) DEFAULT 'counter_cash' NOT NULL,
	"status" varchar(30) DEFAULT 'pending' NOT NULL,
	"amount_paise" integer NOT NULL,
	"currency" varchar(10) DEFAULT 'INR' NOT NULL,
	"gateway_order_id" varchar(128),
	"gateway_payment_id" varchar(128),
	"gateway_signature" varchar(256),
	"collected_by_user_id" uuid,
	"notes" varchar(250),
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"table_id" uuid,
	"table_session_id" uuid,
	"order_number" varchar(32) NOT NULL,
	"idempotency_key" varchar(128) NOT NULL,
	"request_hash" varchar(64) NOT NULL,
	"order_type" varchar(20) DEFAULT 'dine_in' NOT NULL,
	"placed_by" varchar(20) DEFAULT 'diner' NOT NULL,
	"placed_by_user_id" uuid,
	"guest_name" varchar(100),
	"guest_notes" varchar(500),
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"payment_mode" varchar(20) DEFAULT 'counter' NOT NULL,
	"payment_status" varchar(20) DEFAULT 'unpaid' NOT NULL,
	"subtotal_paise" integer NOT NULL,
	"gst_rate_bps" integer NOT NULL,
	"cgst_paise" integer NOT NULL,
	"sgst_paise" integer NOT NULL,
	"tax_paise" integer NOT NULL,
	"discount_paise" integer DEFAULT 0 NOT NULL,
	"total_paise" integer NOT NULL,
	"confirmed_at" timestamp with time zone,
	"preparing_at" timestamp with time zone,
	"ready_at" timestamp with time zone,
	"served_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" varchar(250),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_orders_tenant_idempotency" UNIQUE("restaurant_id","idempotency_key"),
	CONSTRAINT "uq_orders_tenant_order_number" UNIQUE("restaurant_id","order_number")
);
--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_menu_item_id_menu_items_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_payments" ADD CONSTRAINT "order_payments_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_payments" ADD CONSTRAINT "order_payments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_payments" ADD CONSTRAINT "order_payments_collected_by_user_id_restaurant_users_id_fk" FOREIGN KEY ("collected_by_user_id") REFERENCES "public"."restaurant_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_table_id_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "public"."tables"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_table_session_id_table_sessions_id_fk" FOREIGN KEY ("table_session_id") REFERENCES "public"."table_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_placed_by_user_id_restaurant_users_id_fk" FOREIGN KEY ("placed_by_user_id") REFERENCES "public"."restaurant_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_order_items_tenant_order" ON "order_items" USING btree ("restaurant_id","order_id");--> statement-breakpoint
CREATE INDEX "idx_order_items_tenant_kitchen_status" ON "order_items" USING btree ("restaurant_id","kitchen_status");--> statement-breakpoint
CREATE INDEX "idx_order_payments_tenant_order" ON "order_payments" USING btree ("restaurant_id","order_id");--> statement-breakpoint
CREATE INDEX "idx_order_payments_gateway_order" ON "order_payments" USING btree ("gateway_order_id");--> statement-breakpoint
CREATE INDEX "idx_orders_tenant_status_created" ON "orders" USING btree ("restaurant_id","status","created_at");--> statement-breakpoint
CREATE INDEX "idx_orders_tenant_session" ON "orders" USING btree ("restaurant_id","table_session_id");--> statement-breakpoint
CREATE INDEX "idx_orders_tenant_table" ON "orders" USING btree ("restaurant_id","table_id");--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "orders", "order_items", "order_payments" TO tiptable_app;--> statement-breakpoint

ALTER TABLE "orders" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "orders" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "orders";--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "orders"
  FOR ALL
  USING (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  )
  WITH CHECK (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  );--> statement-breakpoint

ALTER TABLE "order_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "order_items" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "order_items";--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "order_items"
  FOR ALL
  USING (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  )
  WITH CHECK (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  );--> statement-breakpoint

ALTER TABLE "order_payments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "order_payments" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "order_payments";--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "order_payments"
  FOR ALL
  USING (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  )
  WITH CHECK (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  );