ALTER TABLE "restaurant_users" DROP CONSTRAINT "uq_restaurant_users_restaurant_id";--> statement-breakpoint
ALTER TABLE "restaurant_users" ALTER COLUMN "email" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "restaurant_users" ALTER COLUMN "password_hash" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "restaurant_users" ADD COLUMN "staff_code" varchar(32);--> statement-breakpoint
ALTER TABLE "restaurant_users" ADD COLUMN "pin_hash" varchar(255);--> statement-breakpoint
ALTER TABLE "restaurant_users" ADD COLUMN "last_login_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "idx_restaurant_users_tenant_role" ON "restaurant_users" USING btree ("restaurant_id","role");--> statement-breakpoint
ALTER TABLE "restaurant_users" ADD CONSTRAINT "uq_restaurant_users_tenant_staff_code" UNIQUE("restaurant_id","staff_code");