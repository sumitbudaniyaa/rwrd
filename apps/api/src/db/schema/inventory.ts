import {
  pgTable,
  uuid,
  varchar,
  integer,
  numeric,
  boolean,
  timestamp,
  index,
  unique,
} from 'drizzle-orm/pg-core';
import type { InventoryUnit } from '@tiptable/shared';
import { restaurants } from './restaurants';
import { menuItems } from './menu';

export const inventoryItems = pgTable(
  'inventory_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id, { onDelete: 'cascade' }),
    name: varchar('name', { length: 120 }).notNull(),
    sku: varchar('sku', { length: 64 }),
    unit: varchar('unit', { length: 20 }).$type<InventoryUnit>().default('g').notNull(),
    currentStock: numeric('current_stock', { precision: 12, scale: 3 }).default('0.000').notNull(),
    lowStockThreshold: numeric('low_stock_threshold', { precision: 12, scale: 3 })
      .default('5.000')
      .notNull(),
    costPerUnitPaise: integer('cost_per_unit_paise'),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (table) => [index('idx_inventory_items_tenant_active').on(table.restaurantId, table.isActive)],
);

export const recipeIngredients = pgTable(
  'recipe_ingredients',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id, { onDelete: 'cascade' }),
    menuItemId: uuid('menu_item_id')
      .notNull()
      .references(() => menuItems.id, { onDelete: 'cascade' }),
    inventoryItemId: uuid('inventory_item_id')
      .notNull()
      .references(() => inventoryItems.id, { onDelete: 'cascade' }),
    quantityRequired: numeric('quantity_required', { precision: 12, scale: 3 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('uq_recipe_ingredient_item').on(table.menuItemId, table.inventoryItemId),
    index('idx_recipe_ingredients_tenant').on(table.restaurantId, table.menuItemId),
    index('idx_recipe_ingredients_inventory').on(table.restaurantId, table.inventoryItemId),
  ],
);

export type InventoryItem = typeof inventoryItems.$inferSelect;
export type NewInventoryItem = typeof inventoryItems.$inferInsert;
export type RecipeIngredient = typeof recipeIngredients.$inferSelect;
export type NewRecipeIngredient = typeof recipeIngredients.$inferInsert;
