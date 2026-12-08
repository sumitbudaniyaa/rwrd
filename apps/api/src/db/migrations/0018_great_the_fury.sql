DROP INDEX IF EXISTS "idx_restaurants_group";--> statement-breakpoint
ALTER TABLE "restaurants" DROP CONSTRAINT IF EXISTS "restaurants_group_id_restaurant_groups_id_fk";--> statement-breakpoint
ALTER TABLE "restaurants" DROP COLUMN IF EXISTS "group_id";--> statement-breakpoint
DROP POLICY IF EXISTS "tenant_isolation_policy" ON "restaurant_group_memberships";--> statement-breakpoint
ALTER TABLE IF EXISTS "restaurant_group_memberships" DISABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP TABLE IF EXISTS "restaurant_group_memberships" CASCADE;--> statement-breakpoint
DROP TABLE IF EXISTS "restaurant_groups" CASCADE;
