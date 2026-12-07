ALTER TABLE "order_payments" ADD COLUMN "split_label" varchar(80);--> statement-breakpoint
ALTER TABLE "order_payments" ADD COLUMN "split_items" jsonb;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "token_number" varchar(24);--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "takeaway_collected_at" timestamp with time zone;