import {
  pgTable,
  uuid,
  varchar,
  integer,
  boolean,
  timestamp,
  date,
  jsonb,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';
import type { PlanModuleKey } from '@tiptable/shared';
import { restaurants } from './restaurants';

export const moduleCatalog = pgTable('module_catalog', {
  key: varchar('key', { length: 50 }).$type<PlanModuleKey>().primaryKey(),
  name: varchar('name', { length: 100 }).notNull(),
  description: varchar('description', { length: 500 }).notNull(),
  monthlyPriceInr: integer('monthly_price_inr').notNull(),
  includedCapabilities: jsonb('included_capabilities')
    .$type<string[]>()
    .default(sql`'[]'::jsonb`)
    .notNull(),
  sortOrder: integer('sort_order').default(0).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const billingDurationDiscounts = pgTable('billing_duration_discounts', {
  durationMonths: integer('duration_months').primaryKey(),
  label: varchar('label', { length: 50 }).notNull(),
  discountPercent: integer('discount_percent').default(0).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
});

export const billingPlans = pgTable('billing_plans', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: varchar('name', { length: 100 }).notNull(),
  code: varchar('code', { length: 50 }).unique().notNull(), // 'monthly', 'quarterly', 'semi_annual', 'yearly'
  monthlyFeeInr: integer('monthly_fee_inr').notNull(),
  priceInr: integer('price_inr').default(99).notNull(),
  durationMonths: integer('duration_months').default(1).notNull(),
  enabledModules: jsonb('enabled_modules')
    .$type<PlanModuleKey[]>()
    .default(sql`'["tipping","reviews"]'::jsonb`)
    .notNull(),
  isCustom: boolean('is_custom').default(false).notNull(),
  maxStaff: integer('max_staff'),
  maxTables: integer('max_tables'),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const subscriptions = pgTable('subscriptions', {
  id: uuid('id').defaultRandom().primaryKey(),
  restaurantId: uuid('restaurant_id')
    .unique()
    .notNull()
    .references(() => restaurants.id, { onDelete: 'cascade' }),
  planId: uuid('plan_id').references(() => billingPlans.id),
  enabledModules: jsonb('enabled_modules')
    .$type<PlanModuleKey[]>()
    .default(sql`'["tipping","reviews"]'::jsonb`)
    .notNull(),
  customPlanName: varchar('custom_plan_name', { length: 120 }),
  customPriceInr: integer('custom_price_inr'),
  customMonthlyFeeInr: integer('custom_monthly_fee_inr'),
  customDurationMonths: integer('custom_duration_months'),
  status: varchar('status', { length: 50 }).default('trial').notNull(), // 'trial', 'active', 'past_due', 'cancelled'
  trialEndsAt: timestamp('trial_ends_at', { withTimezone: true }),
  currentPeriodStart: timestamp('current_period_start', { withTimezone: true }).notNull(),
  currentPeriodEnd: timestamp('current_period_end', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const invoices = pgTable('invoices', {
  id: uuid('id').defaultRandom().primaryKey(),
  restaurantId: uuid('restaurant_id')
    .notNull()
    .references(() => restaurants.id, { onDelete: 'cascade' }),
  subscriptionId: uuid('subscription_id')
    .notNull()
    .references(() => subscriptions.id),
  invoiceNumber: varchar('invoice_number', { length: 100 }).unique().notNull(),
  amountInr: integer('amount_inr').notNull(),
  status: varchar('status', { length: 50 }).default('unpaid').notNull(), // 'unpaid', 'paid', 'void'
  dueDate: date('due_date').notNull(),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
});

export type ModuleCatalog = typeof moduleCatalog.$inferSelect;
export type BillingDurationDiscount = typeof billingDurationDiscounts.$inferSelect;
export type BillingPlan = typeof billingPlans.$inferSelect;
export type Subscription = typeof subscriptions.$inferSelect;
export type Invoice = typeof invoices.$inferSelect;
