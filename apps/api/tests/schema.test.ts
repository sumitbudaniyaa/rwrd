import { describe, it, expect } from 'vitest';
import { getTableName } from 'drizzle-orm';
import {
  restaurants,
  restaurantUsers,
  platformUsers,
  sessions,
  staff,
  tables,
  qrTokens,
  tipIntents,
  reviewTaps,
  pageEvents,
  leads,
  billingPlans,
  moduleCatalog,
  billingDurationDiscounts,
  subscriptions,
  invoices,
  auditLogs,
  featureFlags,
  impersonationRequests,
  categories,
  menuItems,
  modifierGroups,
  modifierOptions,
  inventoryItems,
  recipeIngredients,
  tableSessions,
  waiterCalls,
  orders,
  orderItems,
  orderPayments,
  paymentWebhookEvents,
} from '../src/db/schema/index.js';

describe('Drizzle Database Schema Definitions', () => {
  it('exports all 31 checked database tables with correct SQL names', () => {
    expect(getTableName(restaurants)).toBe('restaurants');
    expect(getTableName(restaurantUsers)).toBe('restaurant_users');
    expect(getTableName(platformUsers)).toBe('platform_users');
    expect(getTableName(sessions)).toBe('sessions');
    expect(getTableName(staff)).toBe('staff');
    expect(getTableName(tables)).toBe('tables');
    expect(getTableName(qrTokens)).toBe('qr_tokens');
    expect(getTableName(tipIntents)).toBe('tip_intents');
    expect(getTableName(reviewTaps)).toBe('review_taps');
    expect(getTableName(pageEvents)).toBe('page_events');
    expect(getTableName(leads)).toBe('leads');
    expect(getTableName(billingPlans)).toBe('billing_plans');
    expect(getTableName(moduleCatalog)).toBe('module_catalog');
    expect(getTableName(billingDurationDiscounts)).toBe('billing_duration_discounts');
    expect(getTableName(subscriptions)).toBe('subscriptions');
    expect(getTableName(invoices)).toBe('invoices');
    expect(getTableName(auditLogs)).toBe('audit_logs');
    expect(getTableName(featureFlags)).toBe('feature_flags');
    expect(getTableName(impersonationRequests)).toBe('impersonation_requests');
    expect(getTableName(categories)).toBe('categories');
    expect(getTableName(menuItems)).toBe('menu_items');
    expect(getTableName(modifierGroups)).toBe('modifier_groups');
    expect(getTableName(modifierOptions)).toBe('modifier_options');
    expect(getTableName(inventoryItems)).toBe('inventory_items');
    expect(getTableName(recipeIngredients)).toBe('recipe_ingredients');
    expect(getTableName(tableSessions)).toBe('table_sessions');
    expect(getTableName(waiterCalls)).toBe('waiter_calls');
    expect(getTableName(orders)).toBe('orders');
    expect(getTableName(orderItems)).toBe('order_items');
    expect(getTableName(orderPayments)).toBe('order_payments');
    expect(getTableName(paymentWebhookEvents)).toBe('payment_webhook_events');
  });

  it('validates restaurant schema defaults', () => {
    expect(restaurants.isActive.default).toBe(true);
    expect(restaurants.isSuspended.default).toBe(false);
    expect(restaurants.minTipInr.default).toBe(1);
    expect(restaurants.maxTipInr.default).toBe(10000);
  });

  it('validates billing plans schema defaults and multi-role user columns', () => {
    expect(billingPlans.priceInr.default).toBe(99);
    expect(billingPlans.durationMonths.default).toBe(1);
    expect(billingPlans.isActive.default).toBe(true);
    expect(restaurantUsers.staffCode.name).toBe('staff_code');
    expect(restaurantUsers.pinHash.name).toBe('pin_hash');
    expect(restaurantUsers.lastLoginAt.name).toBe('last_login_at');
    expect(restaurantUsers.email.notNull).toBe(false);
    expect(restaurantUsers.passwordHash.notNull).toBe(false);
  });
});
