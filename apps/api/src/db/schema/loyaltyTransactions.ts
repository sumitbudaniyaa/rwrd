import {
  pgTable,
  uuid,
  varchar,
  integer,
  timestamp,
  index,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { LoyaltyTransactionType } from '@tiptable/shared';
import { restaurants } from './restaurants';
import { dinerLoyaltyProfiles, loyaltyRewards } from './loyalty';
import { orders } from './orders';

export const loyaltyTransactions = pgTable(
  'loyalty_transactions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id, { onDelete: 'cascade' }),
    dinerProfileId: uuid('diner_profile_id')
      .notNull()
      .references(() => dinerLoyaltyProfiles.id, { onDelete: 'cascade' }),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    rewardId: uuid('reward_id').references(() => loyaltyRewards.id, { onDelete: 'set null' }),
    entryType: varchar('entry_type', { length: 30 }).$type<LoyaltyTransactionType>().notNull(),
    pointsDelta: integer('points_delta').notNull(),
    balanceAfter: integer('balance_after').notNull(),
    description: varchar('description', { length: 240 }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_loyalty_tx_profile_created').on(
      table.restaurantId,
      table.dinerProfileId,
      table.createdAt,
    ),
    uniqueIndex('uq_loyalty_tx_order_entry')
      .on(table.orderId, table.entryType)
      .where(sql`${table.orderId} is not null`),
  ],
);

export type LoyaltyTransactionRow = typeof loyaltyTransactions.$inferSelect;
export type NewLoyaltyTransactionRow = typeof loyaltyTransactions.$inferInsert;
