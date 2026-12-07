import {
  pgTable,
  uuid,
  varchar,
  integer,
  boolean,
  text,
  timestamp,
  index,
  unique,
} from 'drizzle-orm/pg-core';
import type { LoyaltyRewardType } from '@tiptable/shared';
import { restaurants } from './restaurants';
import { restaurantUsers } from './restaurantUsers';
import { menuItems } from './menu';

export const loyaltyPrograms = pgTable(
  'loyalty_programs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id, { onDelete: 'cascade' }),
    isEnabled: boolean('is_enabled').default(false).notNull(),
    pointsPer100Inr: integer('points_per_100_inr').default(10).notNull(),
    welcomeBonusPoints: integer('welcome_bonus_points').default(0).notNull(),
    pointExpiryDays: integer('point_expiry_days'),
    consentNoticeVersion: varchar('consent_notice_version', { length: 40 })
      .default('dpdp-loyalty-v1')
      .notNull(),
    updatedByUserId: uuid('updated_by_user_id').references(() => restaurantUsers.id, {
      onDelete: 'set null',
    }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [unique('uq_loyalty_programs_restaurant').on(table.restaurantId)],
);

export const loyaltyRewards = pgTable(
  'loyalty_rewards',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id, { onDelete: 'cascade' }),
    title: varchar('title', { length: 120 }).notNull(),
    description: varchar('description', { length: 300 }),
    rewardType: varchar('reward_type', { length: 30 }).$type<LoyaltyRewardType>().notNull(),
    pointsCost: integer('points_cost').notNull(),
    discountPaise: integer('discount_paise'),
    discountPercent: integer('discount_percent'),
    maxDiscountPaise: integer('max_discount_paise'),
    freeMenuItemId: uuid('free_menu_item_id').references(() => menuItems.id, {
      onDelete: 'set null',
    }),
    minOrderPaise: integer('min_order_paise').default(0).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    sortOrder: integer('sort_order').default(0).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_loyalty_rewards_tenant_active').on(
      table.restaurantId,
      table.isActive,
      table.sortOrder,
    ),
  ],
);

export const dinerLoyaltyProfiles = pgTable(
  'diner_loyalty_profiles',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id, { onDelete: 'cascade' }),
    phoneHash: varchar('phone_hash', { length: 64 }).notNull(),
    phoneCiphertext: text('phone_ciphertext').notNull(),
    phoneIv: varchar('phone_iv', { length: 64 }).notNull(),
    phoneTag: varchar('phone_tag', { length: 64 }).notNull(),
    phoneMasked: varchar('phone_masked', { length: 24 }).notNull(),
    displayName: varchar('display_name', { length: 100 }),
    pointsBalance: integer('points_balance').default(0).notNull(),
    lifetimePointsEarned: integer('lifetime_points_earned').default(0).notNull(),
    lifetimePointsRedeemed: integer('lifetime_points_redeemed').default(0).notNull(),
    visitCount: integer('visit_count').default(0).notNull(),
    dpdpConsentVersion: varchar('dpdp_consent_version', { length: 40 }).notNull(),
    dpdpConsentRecordedAt: timestamp('dpdp_consent_recorded_at', { withTimezone: true }).notNull(),
    dpdpConsentIpHash: varchar('dpdp_consent_ip_hash', { length: 64 }),
    lastVerifiedAt: timestamp('last_verified_at', { withTimezone: true }).notNull(),
    lastActivityAt: timestamp('last_activity_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('uq_diner_loyalty_tenant_phone').on(table.restaurantId, table.phoneHash),
    index('idx_diner_loyalty_tenant_activity').on(table.restaurantId, table.lastActivityAt),
  ],
);

export const dinerOtpChallenges = pgTable(
  'diner_otp_challenges',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id, { onDelete: 'cascade' }),
    phoneHash: varchar('phone_hash', { length: 64 }).notNull(),
    phoneCiphertext: text('phone_ciphertext').notNull(),
    phoneIv: varchar('phone_iv', { length: 64 }).notNull(),
    phoneTag: varchar('phone_tag', { length: 64 }).notNull(),
    phoneMasked: varchar('phone_masked', { length: 24 }).notNull(),
    displayName: varchar('display_name', { length: 100 }),
    otpHash: varchar('otp_hash', { length: 64 }).notNull(),
    consentVersion: varchar('consent_version', { length: 40 }).notNull(),
    consentRecordedAt: timestamp('consent_recorded_at', { withTimezone: true }).notNull(),
    consentIpHash: varchar('consent_ip_hash', { length: 64 }),
    attempts: integer('attempts').default(0).notNull(),
    maxAttempts: integer('max_attempts').default(5).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_diner_otp_challenges_lookup').on(
      table.restaurantId,
      table.phoneHash,
      table.createdAt,
    ),
  ],
);

export const dinerFavorites = pgTable(
  'diner_favorites',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id, { onDelete: 'cascade' }),
    dinerProfileId: uuid('diner_profile_id')
      .notNull()
      .references(() => dinerLoyaltyProfiles.id, { onDelete: 'cascade' }),
    menuItemId: uuid('menu_item_id')
      .notNull()
      .references(() => menuItems.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('uq_diner_favorites_item').on(
      table.restaurantId,
      table.dinerProfileId,
      table.menuItemId,
    ),
    index('idx_diner_favorites_profile').on(table.restaurantId, table.dinerProfileId),
  ],
);

export type LoyaltyProgramRow = typeof loyaltyPrograms.$inferSelect;
export type NewLoyaltyProgramRow = typeof loyaltyPrograms.$inferInsert;
export type LoyaltyRewardRow = typeof loyaltyRewards.$inferSelect;
export type NewLoyaltyRewardRow = typeof loyaltyRewards.$inferInsert;
export type DinerLoyaltyProfileRow = typeof dinerLoyaltyProfiles.$inferSelect;
export type NewDinerLoyaltyProfileRow = typeof dinerLoyaltyProfiles.$inferInsert;
export type DinerOtpChallengeRow = typeof dinerOtpChallenges.$inferSelect;
export type DinerFavoriteRow = typeof dinerFavorites.$inferSelect;
