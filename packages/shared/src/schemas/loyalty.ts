import { z } from 'zod';

export const LOYALTY_REWARD_TYPES = ['fixed_discount', 'percent_discount', 'free_item'] as const;
export const LoyaltyRewardTypeSchema = z.enum(LOYALTY_REWARD_TYPES);
export type LoyaltyRewardType = z.infer<typeof LoyaltyRewardTypeSchema>;

export const LOYALTY_TRANSACTION_TYPES = [
  'earn_order',
  'redeem_reward',
  'welcome_bonus',
  'refund_clawback',
  'redemption_refund',
  'admin_adjust',
] as const;
export const LoyaltyTransactionTypeSchema = z.enum(LOYALTY_TRANSACTION_TYPES);
export type LoyaltyTransactionType = z.infer<typeof LoyaltyTransactionTypeSchema>;

export const DPDP_LOYALTY_CONSENT_VERSION = 'dpdp-loyalty-v1' as const;

const E164_PHONE_REGEX = /^\+[1-9]\d{7,14}$/;
const SIX_DIGIT_OTP_REGEX = /^\d{6}$/;

/**
 * Normalizes diner phone numbers into canonical E.164 format.
 * Supports 10-digit Indian mobile numbers (e.g. 9876543210 / 09876543210 -> +919876543210)
 * as well as explicit E.164 numbers (+<country><number>).
 */
export function normalizeDinerPhone(raw: string): string {
  const cleaned = raw.replace(/[\s\-()]/g, '');
  if (/^[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  if (/^0[6-9]\d{9}$/.test(cleaned)) {
    return `+91${cleaned.slice(1)}`;
  }
  if (/^91[6-9]\d{9}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  return cleaned.startsWith('+') ? cleaned : `+${cleaned}`;
}

export function isValidDinerPhone(raw: string): boolean {
  return E164_PHONE_REGEX.test(normalizeDinerPhone(raw));
}

export function maskDinerPhone(e164Phone: string): string {
  const trimmed = e164Phone.trim();
  if (trimmed.length <= 4) {
    return '••••';
  }
  const last4 = trimmed.slice(-4);
  if (trimmed.startsWith('+91') && trimmed.length >= 10) {
    return `+91 ••••••${last4}`;
  }
  return `••••••${last4}`;
}

/**
 * Computes authoritative integer-paise loyalty reward discount.
 * Free-item rewards discount up to 1 base unit of the matched menu item in the order.
 */
export function computeLoyaltyRewardDiscountPaise(params: {
  rewardType: LoyaltyRewardType;
  discountPaise?: number | null;
  discountPercent?: number | null;
  maxDiscountPaise?: number | null;
  minOrderPaise: number;
  subtotalPaise: number;
  freeItemUnitPricePaise?: number | null;
}): number {
  const safeSubtotal = Math.max(0, Math.round(params.subtotalPaise));
  if (safeSubtotal < Math.max(0, Math.round(params.minOrderPaise))) {
    return 0;
  }

  if (params.rewardType === 'fixed_discount') {
    const fixed = Math.max(0, Math.round(params.discountPaise ?? 0));
    return Math.min(safeSubtotal, fixed);
  }

  if (params.rewardType === 'percent_discount') {
    const pct = Math.max(0, Math.min(100, Math.round(params.discountPercent ?? 0)));
    const rawDiscount = Math.round((safeSubtotal * pct) / 100);
    const capped =
      typeof params.maxDiscountPaise === 'number' && params.maxDiscountPaise > 0
        ? Math.min(rawDiscount, Math.round(params.maxDiscountPaise))
        : rawDiscount;
    return Math.min(safeSubtotal, capped);
  }

  // free_item: requires matching item in the cart/order and discounts 1 base unit
  const freeUnitPrice = Math.max(0, Math.round(params.freeItemUnitPricePaise ?? 0));
  return Math.min(safeSubtotal, freeUnitPrice);
}

/**
 * Computes loyalty points accrued on an order strictly using integer math.
 */
export function computeOrderEarnedPoints(params: {
  pointsPer100Inr: number;
  netFoodTotalPaise: number;
  itemBonusPoints: number;
}): number {
  const spendRate = Math.max(0, Math.round(params.pointsPer100Inr));
  const netPaise = Math.max(0, Math.round(params.netFoodTotalPaise));
  // 100 INR == 10,000 paise
  const spendPoints = Math.floor((netPaise * spendRate) / 10000);
  const itemBonus = Math.max(0, Math.round(params.itemBonusPoints));
  return spendPoints + itemBonus;
}

export const DinerPhoneSchema = z
  .string()
  .trim()
  .min(8, 'Phone number is too short')
  .max(20, 'Phone number is too long')
  .transform(normalizeDinerPhone)
  .refine(
    (val) => E164_PHONE_REGEX.test(val),
    'Enter a valid 10-digit mobile or E.164 phone number',
  );

export const RequestDinerOtpSchema = z.object({
  token: z.string().trim().min(1, 'QR token is required').max(128),
  phone: DinerPhoneSchema,
  displayName: z.string().trim().min(1).max(100).nullable().optional(),
  consentAccepted: z.literal(true, {
    errorMap: () => ({
      message: 'Explicit DPDP Act 2023 consent is required before verification',
    }),
  }),
  consentVersion: z.string().trim().min(1).max(40).default(DPDP_LOYALTY_CONSENT_VERSION),
});
export type RequestDinerOtpInput = z.infer<typeof RequestDinerOtpSchema>;

export const VerifyDinerOtpSchema = z.object({
  token: z.string().trim().min(1, 'QR token is required').max(128),
  challengeId: z.string().uuid('Challenge ID must be a valid UUID'),
  otp: z.string().trim().regex(SIX_DIGIT_OTP_REGEX, 'OTP must be a 6-digit verification code'),
  displayName: z.string().trim().min(1).max(100).nullable().optional(),
  syncFavoriteMenuItemIds: z
    .array(z.string().uuid('Menu item ID must be a valid UUID'))
    .max(50)
    .optional(),
});
export type VerifyDinerOtpInput = z.infer<typeof VerifyDinerOtpSchema>;

export const ToggleDinerFavoriteSchema = z.object({
  token: z.string().trim().min(1, 'QR token is required').max(128),
  menuItemId: z.string().uuid('Menu item ID must be a valid UUID'),
});
export type ToggleDinerFavoriteInput = z.infer<typeof ToggleDinerFavoriteSchema>;

export const UpdateLoyaltyProgramSchema = z.object({
  isEnabled: z.boolean(),
  pointsPer100Inr: z.number().int().min(0).max(500),
  welcomeBonusPoints: z.number().int().min(0).max(5000),
  pointExpiryDays: z.number().int().min(7).max(1095).nullable().optional(),
  consentNoticeVersion: z.string().trim().min(1).max(40).optional(),
});
export type UpdateLoyaltyProgramInput = z.infer<typeof UpdateLoyaltyProgramSchema>;

const LoyaltyRewardBaseSchema = z.object({
  title: z.string().trim().min(2, 'Reward title must be at least 2 characters').max(120),
  description: z.string().trim().max(300).nullable().optional(),
  rewardType: LoyaltyRewardTypeSchema,
  pointsCost: z.number().int().min(1, 'Points cost must be at least 1').max(100000),
  discountPaise: z.number().int().min(100).max(10000000).nullable().optional(),
  discountPercent: z.number().int().min(1).max(100).nullable().optional(),
  maxDiscountPaise: z.number().int().min(100).max(10000000).nullable().optional(),
  freeMenuItemId: z.string().uuid('Menu item ID must be a valid UUID').nullable().optional(),
  minOrderPaise: z.number().int().min(0).max(10000000).default(0),
  isActive: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});

function validateLoyaltyRewardFields(
  val: z.infer<typeof LoyaltyRewardBaseSchema>,
  ctx: z.RefinementCtx,
): void {
  if (val.rewardType === 'fixed_discount' && (!val.discountPaise || val.discountPaise <= 0)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['discountPaise'],
      message: 'Fixed discount reward requires a positive discount amount',
    });
  }
  if (
    val.rewardType === 'percent_discount' &&
    (!val.discountPercent || val.discountPercent < 1 || val.discountPercent > 100)
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['discountPercent'],
      message: 'Percent discount reward requires a percentage between 1 and 100',
    });
  }
  if (val.rewardType === 'free_item' && !val.freeMenuItemId) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['freeMenuItemId'],
      message: 'Free item reward requires selecting a menu item',
    });
  }
}

export const CreateLoyaltyRewardSchema = LoyaltyRewardBaseSchema.superRefine(
  validateLoyaltyRewardFields,
);
export type CreateLoyaltyRewardInput = z.infer<typeof CreateLoyaltyRewardSchema>;

export const UpdateLoyaltyRewardSchema = LoyaltyRewardBaseSchema.partial();
export type UpdateLoyaltyRewardInput = z.infer<typeof UpdateLoyaltyRewardSchema>;

export interface LoyaltyRewardDTO {
  id: string;
  restaurantId: string;
  title: string;
  description: string | null;
  rewardType: LoyaltyRewardType;
  pointsCost: number;
  discountPaise: number | null;
  discountPercent: number | null;
  maxDiscountPaise: number | null;
  freeMenuItemId: string | null;
  freeMenuItemName: string | null;
  minOrderPaise: number;
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface LoyaltyProgramDTO {
  id: string;
  restaurantId: string;
  isEnabled: boolean;
  pointsPer100Inr: number;
  welcomeBonusPoints: number;
  pointExpiryDays: number | null;
  consentNoticeVersion: string;
  updatedAt: string;
}

export interface LoyaltyTransactionDTO {
  id: string;
  orderId: string | null;
  rewardId: string | null;
  entryType: LoyaltyTransactionType;
  pointsDelta: number;
  balanceAfter: number;
  description: string;
  createdAt: string;
}

export interface DinerLoyaltyProfileDTO {
  id: string;
  restaurantId: string;
  phoneMasked: string;
  displayName: string | null;
  pointsBalance: number;
  lifetimePointsEarned: number;
  lifetimePointsRedeemed: number;
  visitCount: number;
  dpdpConsentVersion: string;
  dpdpConsentRecordedAt: string;
  favoriteMenuItemIds: string[];
  recentTransactions: LoyaltyTransactionDTO[];
}

export interface PublicLoyaltyOverviewDTO {
  program: {
    isEnabled: boolean;
    pointsPer100Inr: number;
    welcomeBonusPoints: number;
    pointExpiryDays: number | null;
    consentNoticeVersion: string;
  };
  rewards: LoyaltyRewardDTO[];
  profile: DinerLoyaltyProfileDTO | null;
}

export interface AdminLoyaltyAnalyticsSummaryDTO {
  enrolledDinersCount: number;
  totalPointsOutstanding: number;
  totalPointsIssued: number;
  totalPointsRedeemed: number;
  totalFavoritesCount: number;
  redemptionsCount: number;
}

export interface AdminLoyaltyOverviewResponseDTO {
  program: LoyaltyProgramDTO;
  rewards: LoyaltyRewardDTO[];
  summary: AdminLoyaltyAnalyticsSummaryDTO;
}

export interface RequestDinerOtpResponseDTO {
  challengeId: string;
  expiresInSeconds: number;
  phoneMasked: string;
  deliveryChannel: 'dev_console' | 'webhook' | 'disabled';
  devOtpHint?: string;
}

export interface VerifyDinerOtpResponseDTO {
  dinerToken: string;
  expiresInSeconds: number;
  profile: DinerLoyaltyProfileDTO;
  isNewEnrollment: boolean;
}
