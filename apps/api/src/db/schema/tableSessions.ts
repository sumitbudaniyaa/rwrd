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
import type {
  SessionOpenedBy,
  TableSessionStatus,
  WaiterCallReason,
  WaiterCallStatus,
} from '@tiptable/shared';
import { restaurants } from './restaurants';
import { tables } from './tables';
import { restaurantUsers } from './restaurantUsers';

export const tableSessions = pgTable(
  'table_sessions',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id, { onDelete: 'cascade' }),
    tableId: uuid('table_id')
      .notNull()
      .references(() => tables.id, { onDelete: 'cascade' }),
    status: varchar('status', { length: 20 }).$type<TableSessionStatus>().default('open').notNull(),
    partySize: integer('party_size'),
    openedBy: varchar('opened_by', { length: 20 })
      .$type<SessionOpenedBy>()
      .default('staff')
      .notNull(),
    openedByUserId: uuid('opened_by_user_id').references(() => restaurantUsers.id, {
      onDelete: 'set null',
    }),
    closedByUserId: uuid('closed_by_user_id').references(() => restaurantUsers.id, {
      onDelete: 'set null',
    }),
    openedAt: timestamp('opened_at', { withTimezone: true }).defaultNow().notNull(),
    billingRequestedAt: timestamp('billing_requested_at', { withTimezone: true }),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('uq_table_sessions_one_live_per_table')
      .on(table.restaurantId, table.tableId)
      .where(sql`${table.status} IN ('open', 'billing')`),
    index('idx_table_sessions_tenant_status').on(table.restaurantId, table.status),
  ],
);

export const waiterCalls = pgTable(
  'waiter_calls',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id, { onDelete: 'cascade' }),
    tableId: uuid('table_id')
      .notNull()
      .references(() => tables.id, { onDelete: 'cascade' }),
    tableSessionId: uuid('table_session_id').references(() => tableSessions.id, {
      onDelete: 'set null',
    }),
    reason: varchar('reason', { length: 30 })
      .$type<WaiterCallReason>()
      .default('assistance')
      .notNull(),
    note: varchar('note', { length: 250 }),
    status: varchar('status', { length: 20 })
      .$type<WaiterCallStatus>()
      .default('pending')
      .notNull(),
    acknowledgedByUserId: uuid('acknowledged_by_user_id').references(() => restaurantUsers.id, {
      onDelete: 'set null',
    }),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_waiter_calls_tenant_status_time').on(
      table.restaurantId,
      table.status,
      table.createdAt,
    ),
    index('idx_waiter_calls_table_status').on(table.restaurantId, table.tableId, table.status),
  ],
);

export type TableSession = typeof tableSessions.$inferSelect;
export type NewTableSession = typeof tableSessions.$inferInsert;
export type WaiterCall = typeof waiterCalls.$inferSelect;
export type NewWaiterCall = typeof waiterCalls.$inferInsert;
