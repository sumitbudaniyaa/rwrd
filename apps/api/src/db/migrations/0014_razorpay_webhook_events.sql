CREATE TABLE "payment_webhook_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"event_id" varchar(128) NOT NULL,
	"provider" varchar(30) DEFAULT 'razorpay' NOT NULL,
	"event_type" varchar(80) NOT NULL,
	"restaurant_id" uuid,
	"order_id" uuid,
	"gateway_order_id" varchar(128),
	"gateway_payment_id" varchar(128),
	"payload_hash" varchar(64) NOT NULL,
	"processed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_payment_webhook_events_event_id" UNIQUE("event_id")
);
--> statement-breakpoint
ALTER TABLE "order_payments" ADD COLUMN "gateway_event_id" varchar(128);--> statement-breakpoint
ALTER TABLE "payment_webhook_events" ADD CONSTRAINT "payment_webhook_events_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_webhook_events" ADD CONSTRAINT "payment_webhook_events_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_payment_webhook_events_gateway_order" ON "payment_webhook_events" USING btree ("gateway_order_id");--> statement-breakpoint

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE "payment_webhook_events" TO tiptable_app;--> statement-breakpoint

ALTER TABLE "payment_webhook_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "payment_webhook_events" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "payment_webhook_events";--> statement-breakpoint
CREATE POLICY "tenant_isolation_policy" ON "payment_webhook_events"
  FOR ALL
  USING (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  )
  WITH CHECK (
    current_setting('app.rls_bypass', true) = 'on'
    OR restaurant_id = NULLIF(current_setting('app.current_restaurant_id', true), '')::uuid
  );