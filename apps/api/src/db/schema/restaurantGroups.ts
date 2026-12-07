import { pgTable, uuid, varchar, timestamp, index } from 'drizzle-orm/pg-core';

export const restaurantGroups = pgTable(
  'restaurant_groups',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: varchar('name', { length: 120 }).notNull(),
    slug: varchar('slug', { length: 100 }).unique().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_restaurant_groups_slug').on(table.slug)],
);

export type RestaurantGroup = typeof restaurantGroups.$inferSelect;
export type NewRestaurantGroup = typeof restaurantGroups.$inferInsert;
