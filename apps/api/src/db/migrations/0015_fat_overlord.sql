CREATE TABLE "diner_favorites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"diner_profile_id" uuid NOT NULL,
	"menu_item_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_diner_favorites_item" UNIQUE("restaurant_id","diner_profile_id","menu_item_id")
);
--> statement-breakpoint
CREATE TABLE "diner_loyalty_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"phone_hash" varchar(64) NOT NULL,
	"phone_ciphertext" text NOT NULL,
	"phone_iv" varchar(64) NOT NULL,
	"phone_tag" varchar(64) NOT NULL,
	"phone_masked" varchar(24) NOT NULL,
	"display_name" varchar(100),
	"points_balance" integer DEFAULT 0 NOT NULL,
	"lifetime_points_earned" integer DEFAULT 0 NOT NULL,
	"lifetime_points_redeemed" integer DEFAULT 0 NOT NULL,
	"visit_count" integer DEFAULT 0 NOT NULL,
	"dpdp_consent_version" varchar(40) NOT NULL,
	"dpdp_consent_recorded_at" timestamp with time zone NOT NULL,
	"dpdp_consent_ip_hash" varchar(64),
	"last_verified_at" timestamp with time zone NOT NULL,
	"last_activity_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_diner_loyalty_tenant_phone" UNIQUE("restaurant_id","phone_hash")
);
--> statement-breakpoint
CREATE TABLE "diner_otp_challenges" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"phone_hash" varchar(64) NOT NULL,
	"phone_ciphertext" text NOT NULL,
	"phone_iv" varchar(64) NOT NULL,
	"phone_tag" varchar(64) NOT NULL,
	"phone_masked" varchar(24) NOT NULL,
	"display_name" varchar(100),
	"otp_hash" varchar(64) NOT NULL,
	"consent_version" varchar(40) NOT NULL,
	"consent_recorded_at" timestamp with time zone NOT NULL,
	"consent_ip_hash" varchar(64),
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loyalty_programs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"is_enabled" boolean DEFAULT false NOT NULL,
	"points_per_100_inr" integer DEFAULT 10 NOT NULL,
	"welcome_bonus_points" integer DEFAULT 0 NOT NULL,
	"point_expiry_days" integer,
	"consent_notice_version" varchar(40) DEFAULT 'dpdp-loyalty-v1' NOT NULL,
	"updated_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_loyalty_programs_restaurant" UNIQUE("restaurant_id")
);
--> statement-breakpoint
CREATE TABLE "loyalty_rewards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"title" varchar(120) NOT NULL,
	"description" varchar(300),
	"reward_type" varchar(30) NOT NULL,
	"points_cost" integer NOT NULL,
	"discount_paise" integer,
	"discount_percent" integer,
	"max_discount_paise" integer,
	"free_menu_item_id" uuid,
	"min_order_paise" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "loyalty_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"restaurant_id" uuid NOT NULL,
	"diner_profile_id" uuid NOT NULL,
	"order_id" uuid,
	"reward_id" uuid,
	"entry_type" varchar(30) NOT NULL,
	"points_delta" integer NOT NULL,
	"balance_after" integer NOT NULL,
	"description" varchar(240) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "loyalty_diner_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "loyalty_reward_id" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "loyalty_points_redeemed" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "loyalty_points_earned" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "diner_favorites" ADD CONSTRAINT "diner_favorites_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diner_favorites" ADD CONSTRAINT "diner_favorites_diner_profile_id_diner_loyalty_profiles_id_fk" FOREIGN KEY ("diner_profile_id") REFERENCES "public"."diner_loyalty_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diner_favorites" ADD CONSTRAINT "diner_favorites_menu_item_id_menu_items_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diner_loyalty_profiles" ADD CONSTRAINT "diner_loyalty_profiles_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diner_otp_challenges" ADD CONSTRAINT "diner_otp_challenges_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_programs" ADD CONSTRAINT "loyalty_programs_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_programs" ADD CONSTRAINT "loyalty_programs_updated_by_user_id_restaurant_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."restaurant_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_rewards" ADD CONSTRAINT "loyalty_rewards_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_rewards" ADD CONSTRAINT "loyalty_rewards_free_menu_item_id_menu_items_id_fk" FOREIGN KEY ("free_menu_item_id") REFERENCES "public"."menu_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_diner_profile_id_diner_loyalty_profiles_id_fk" FOREIGN KEY ("diner_profile_id") REFERENCES "public"."diner_loyalty_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "loyalty_transactions" ADD CONSTRAINT "loyalty_transactions_reward_id_loyalty_rewards_id_fk" FOREIGN KEY ("reward_id") REFERENCES "public"."loyalty_rewards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_diner_favorites_profile" ON "diner_favorites" USING btree ("restaurant_id","diner_profile_id");--> statement-breakpoint
CREATE INDEX "idx_diner_loyalty_tenant_activity" ON "diner_loyalty_profiles" USING btree ("restaurant_id","last_activity_at");--> statement-breakpoint
CREATE INDEX "idx_diner_otp_challenges_lookup" ON "diner_otp_challenges" USING btree ("restaurant_id","phone_hash","created_at");--> statement-breakpoint
CREATE INDEX "idx_loyalty_rewards_tenant_active" ON "loyalty_rewards" USING btree ("restaurant_id","is_active","sort_order");--> statement-breakpoint
CREATE INDEX "idx_loyalty_tx_profile_created" ON "loyalty_transactions" USING btree ("restaurant_id","diner_profile_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_loyalty_tx_order_entry" ON "loyalty_transactions" USING btree ("order_id","entry_type") WHERE "loyalty_transactions"."order_id" is not null;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_loyalty_diner_id_diner_loyalty_profiles_id_fk" FOREIGN KEY ("loyalty_diner_id") REFERENCES "public"."diner_loyalty_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_loyalty_reward_id_loyalty_rewards_id_fk" FOREIGN KEY ("loyalty_reward_id") REFERENCES "public"."loyalty_rewards"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "loyalty_programs" TO tiptable_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "loyalty_rewards" TO tiptable_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "diner_loyalty_profiles" TO tiptable_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "diner_otp_challenges" TO tiptable_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "diner_favorites" TO tiptable_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "loyalty_transactions" TO tiptable_app;--> statement-breakpoint

ALTER TABLE "loyalty_programs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "loyalty_programs" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "loyalty_programs";--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "loyalty_programs"
  FOR ALL
  USING (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  )
  WITH CHECK (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  );--> statement-breakpoint

ALTER TABLE "loyalty_rewards" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "loyalty_rewards" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "loyalty_rewards";--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "loyalty_rewards"
  FOR ALL
  USING (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  )
  WITH CHECK (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  );--> statement-breakpoint

ALTER TABLE "diner_loyalty_profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "diner_loyalty_profiles" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "diner_loyalty_profiles";--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "diner_loyalty_profiles"
  FOR ALL
  USING (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  )
  WITH CHECK (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  );--> statement-breakpoint

ALTER TABLE "diner_otp_challenges" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "diner_otp_challenges" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "diner_otp_challenges";--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "diner_otp_challenges"
  FOR ALL
  USING (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  )
  WITH CHECK (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  );--> statement-breakpoint

ALTER TABLE "diner_favorites" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "diner_favorites" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "diner_favorites";--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "diner_favorites"
  FOR ALL
  USING (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  )
  WITH CHECK (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  );--> statement-breakpoint

ALTER TABLE "loyalty_transactions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "loyalty_transactions" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "loyalty_transactions";--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "loyalty_transactions"
  FOR ALL
  USING (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  )
  WITH CHECK (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  );
