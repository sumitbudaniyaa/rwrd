import {
  pgTable,
  uuid,
  varchar,
  integer,
  boolean,
  timestamp,
  jsonb,
  index,
  unique,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type {
  DeductedIngredientSnapshot,
  OrderItemKitchenStatus,
  OrderPaymentMode,
  OrderPaymentProvider,
  OrderPaymentRecordStatus,
  OrderPaymentStatus,
  OrderPlacedBy,
  OrderStatus,
  OrderType,
  SelectedModifierSnapshot,
  SplitItemAllocation,
} from '@tiptable/shared';
import { restaurants } from './restaurants';
import { tables } from './tables';
import { tableSessions } from './tableSessions';
import { restaurantUsers } from './restaurantUsers';
import { menuItems } from './menu';
import { dinerLoyaltyProfiles, loyaltyRewards } from './loyalty';

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id, { onDelete: 'cascade' }),
    tableId: uuid('table_id').references(() => tables.id, { onDelete: 'set null' }),
    tableSessionId: uuid('table_session_id').references(() => tableSessions.id, {
      onDelete: 'set null',
    }),
    orderNumber: varchar('order_number', { length: 32 }).notNull(),
    tokenNumber: varchar('token_number', { length: 24 }),
    idempotencyKey: varchar('idempotency_key', { length: 128 }).notNull(),
    requestHash: varchar('request_hash', { length: 64 }).notNull(),
    orderType: varchar('order_type', { length: 20 })
      .$type<OrderType>()
      .default('dine_in')
      .notNull(),
    placedBy: varchar('placed_by', { length: 20 })
      .$type<OrderPlacedBy>()
      .default('diner')
      .notNull(),
    placedByUserId: uuid('placed_by_user_id').references(() => restaurantUsers.id, {
      onDelete: 'set null',
    }),
    guestName: varchar('guest_name', { length: 100 }),
    guestNotes: varchar('guest_notes', { length: 500 }),
    status: varchar('status', { length: 20 }).$type<OrderStatus>().default('pending').notNull(),
    paymentMode: varchar('payment_mode', { length: 20 })
      .$type<OrderPaymentMode>()
      .default('counter')
      .notNull(),
    paymentStatus: varchar('payment_status', { length: 20 })
      .$type<OrderPaymentStatus>()
      .default('unpaid')
      .notNull(),
    subtotalPaise: integer('subtotal_paise').notNull(),
    gstRateBps: integer('gst_rate_bps').notNull(),
    cgstPaise: integer('cgst_paise').notNull(),
    sgstPaise: integer('sgst_paise').notNull(),
    taxPaise: integer('tax_paise').notNull(),
    discountPaise: integer('discount_paise').default(0).notNull(),
    totalPaise: integer('total_paise').notNull(),
    loyaltyDinerId: uuid('loyalty_diner_id').references(() => dinerLoyaltyProfiles.id, {
      onDelete: 'set null',
    }),
    loyaltyRewardId: uuid('loyalty_reward_id').references(() => loyaltyRewards.id, {
      onDelete: 'set null',
    }),
    loyaltyPointsRedeemed: integer('loyalty_points_redeemed').default(0).notNull(),
    loyaltyPointsEarned: integer('loyalty_points_earned').default(0).notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    preparingAt: timestamp('preparing_at', { withTimezone: true }),
    readyAt: timestamp('ready_at', { withTimezone: true }),
    servedAt: timestamp('served_at', { withTimezone: true }),
    takeawayCollectedAt: timestamp('takeaway_collected_at', { withTimezone: true }),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: varchar('cancel_reason', { length: 250 }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('uq_orders_tenant_idempotency').on(table.restaurantId, table.idempotencyKey),
    unique('uq_orders_tenant_order_number').on(table.restaurantId, table.orderNumber),
    index('idx_orders_tenant_status_created').on(table.restaurantId, table.status, table.createdAt),
    index('idx_orders_tenant_session').on(table.restaurantId, table.tableSessionId),
    index('idx_orders_tenant_table').on(table.restaurantId, table.tableId),
  ],
);

export const orderItems = pgTable(
  'order_items',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id, { onDelete: 'cascade' }),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    menuItemId: uuid('menu_item_id').references(() => menuItems.id, { onDelete: 'set null' }),
    itemName: varchar('item_name', { length: 120 }).notNull(),
    dietaryType: varchar('dietary_type', { length: 20 }).notNull(),
    quantity: integer('quantity').notNull(),
    unitBasePricePaise: integer('unit_base_price_paise').notNull(),
    modifiersTotalPaise: integer('modifiers_total_paise').notNull(),
    lineTotalPaise: integer('line_total_paise').notNull(),
    selectedModifiers: jsonb('selected_modifiers')
      .$type<SelectedModifierSnapshot[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    deductedIngredients: jsonb('deducted_ingredients')
      .$type<DeductedIngredientSnapshot[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    trackStockDeducted: boolean('track_stock_deducted').default(false).notNull(),
    specialInstructions: varchar('special_instructions', { length: 300 }),
    kitchenStatus: varchar('kitchen_status', { length: 20 })
      .$type<OrderItemKitchenStatus>()
      .default('pending')
      .notNull(),
    inventoryDeducted: boolean('inventory_deducted').default(false).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_order_items_tenant_order').on(table.restaurantId, table.orderId),
    index('idx_order_items_tenant_kitchen_status').on(table.restaurantId, table.kitchenStatus),
  ],
);

export const orderPayments = pgTable(
  'order_payments',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id, { onDelete: 'cascade' }),
    orderId: uuid('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    provider: varchar('provider', { length: 30 })
      .$type<OrderPaymentProvider>()
      .default('counter_cash')
      .notNull(),
    status: varchar('status', { length: 30 })
      .$type<OrderPaymentRecordStatus>()
      .default('pending')
      .notNull(),
    amountPaise: integer('amount_paise').notNull(),
    currency: varchar('currency', { length: 10 }).default('INR').notNull(),
    gatewayOrderId: varchar('gateway_order_id', { length: 128 }),
    gatewayPaymentId: varchar('gateway_payment_id', { length: 128 }),
    gatewaySignature: varchar('gateway_signature', { length: 256 }),
    gatewayEventId: varchar('gateway_event_id', { length: 128 }),
    collectedByUserId: uuid('collected_by_user_id').references(() => restaurantUsers.id, {
      onDelete: 'set null',
    }),
    splitLabel: varchar('split_label', { length: 80 }),
    splitItems: jsonb('split_items').$type<SplitItemAllocation[]>(),
    notes: varchar('notes', { length: 250 }),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_order_payments_tenant_order').on(table.restaurantId, table.orderId),
    index('idx_order_payments_gateway_order').on(table.gatewayOrderId),
  ],
);

export const paymentWebhookEvents = pgTable(
  'payment_webhook_events',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    eventId: varchar('event_id', { length: 128 }).notNull(),
    provider: varchar('provider', { length: 30 }).default('razorpay').notNull(),
    eventType: varchar('event_type', { length: 80 }).notNull(),
    restaurantId: uuid('restaurant_id').references(() => restaurants.id, { onDelete: 'cascade' }),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'cascade' }),
    gatewayOrderId: varchar('gateway_order_id', { length: 128 }),
    gatewayPaymentId: varchar('gateway_payment_id', { length: 128 }),
    payloadHash: varchar('payload_hash', { length: 64 }).notNull(),
    processedAt: timestamp('processed_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('uq_payment_webhook_events_event_id').on(table.eventId),
    index('idx_payment_webhook_events_gateway_order').on(table.gatewayOrderId),
  ],
);

export type OrderRow = typeof orders.$inferSelect;
export type NewOrderRow = typeof orders.$inferInsert;
export type OrderItemRow = typeof orderItems.$inferSelect;
export type NewOrderItemRow = typeof orderItems.$inferInsert;
export type OrderPaymentRow = typeof orderPayments.$inferSelect;
export type NewOrderPaymentRow = typeof orderPayments.$inferInsert;
export type PaymentWebhookEventRow = typeof paymentWebhookEvents.$inferSelect;
export type NewPaymentWebhookEventRow = typeof paymentWebhookEvents.$inferInsert;
