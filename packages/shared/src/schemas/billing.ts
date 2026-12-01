import { z } from 'zod';

export const PLAN_MODULE_KEYS = ['tipping', 'reviews', 'ordering'] as const;
export const PlanModuleKeySchema = z.enum(PLAN_MODULE_KEYS);
export type PlanModuleKey = z.infer<typeof PlanModuleKeySchema>;

export const DEFAULT_ENABLED_MODULES: readonly PlanModuleKey[] = ['tipping', 'reviews'];

export const SUPPORTED_PLAN_DURATIONS = [1, 3, 6, 12] as const;
export const PlanDurationMonthsSchema = z.union([
  z.literal(1),
  z.literal(3),
  z.literal(6),
  z.literal(12),
]);
export type PlanDurationMonths = z.infer<typeof PlanDurationMonthsSchema>;

export const MODULE_METADATA: Record<
  PlanModuleKey,
  {
    label: string;
    shortLabel: string;
    summary: string;
    includedCapabilities: string[];
  }
> = {
  tipping: {
    label: 'Direct UPI Tipping',
    shortLabel: 'Tipping',
    summary: 'Zero-commission direct peer-to-peer waitstaff UPI tipping and analytics.',
    includedCapabilities: [
      'Encrypted Waitstaff VPAs (AES-256-GCM)',
      'Instant NPCI UPI Deep Links (0% cut)',
      'Initiated Tips & Leaderboard Analytics',
    ],
  },
  reviews: {
    label: 'Google Reviews Booster',
    shortLabel: 'Reviews',
    summary: 'Un-gated 1-tap Google Maps review prompts and Place ID link generator.',
    includedCapabilities: [
      'Places Autocomplete & Maps URL Parser',
      'Diner Post-Tip / Post-Meal Review Prompt',
      'Review Intent Click Telemetry',
    ],
  },
  ordering: {
    label: 'Complete Ordering Suite',
    shortLabel: 'Ordering',
    summary:
      'QR self-ordering, dedicated Waiter Portal, Kitchen KDS, Menu & Inventory, Loyalty, and Razorpay.',
    includedCapabilities: [
      'Customer QR Digital Menu & Self-Ordering',
      'Dedicated Waiter Portal & Call-Waiter Queue',
      'Real-time Kitchen Display System (KDS)',
      'Menu Modifiers, Inventory Stock & Loyalty',
      'Counter & Online Payments (Razorpay)',
    ],
  },
};

/**
 * Deduplicates and sorts module keys in canonical platform order.
 */
export function normalizeEnabledModules(
  modules: readonly string[] | null | undefined,
): PlanModuleKey[] {
  if (!Array.isArray(modules) || modules.length === 0) {
    return [];
  }
  const allowed = new Set<string>(PLAN_MODULE_KEYS);
  const picked = new Set<PlanModuleKey>();
  for (const mod of modules) {
    if (allowed.has(mod)) {
      picked.add(mod as PlanModuleKey);
    }
  }
  return PLAN_MODULE_KEYS.filter((key) => picked.has(key));
}

export const ModuleCatalogItemSchema = z.object({
  key: PlanModuleKeySchema,
  name: z.string().min(1).max(100),
  description: z.string().min(1).max(500),
  monthlyPriceInr: z.number().int().positive(),
  includedCapabilities: z.array(z.string()).default([]),
  sortOrder: z.number().int().nonnegative(),
  isActive: z.boolean(),
});
export type ModuleCatalogItem = z.infer<typeof ModuleCatalogItemSchema>;

export const DurationDiscountTierSchema = z.object({
  durationMonths: PlanDurationMonthsSchema,
  label: z.string().min(1).max(50),
  discountPercent: z.number().int().min(0).max(90),
});
export type DurationDiscountTier = z.infer<typeof DurationDiscountTierSchema>;

export const CustomModulesArraySchema = z
  .array(PlanModuleKeySchema)
  .min(1, 'Select at least one module')
  .transform((mods) => normalizeEnabledModules(mods));

export const OnboardingPayRequestSchema = z.union([
  z.object({
    planId: z.string().uuid('Valid plan ID is required'),
  }),
  z.object({
    modules: CustomModulesArraySchema,
    durationMonths: PlanDurationMonthsSchema,
  }),
]);
export type OnboardingPayRequest = z.infer<typeof OnboardingPayRequestSchema>;

export const UpdateModuleCatalogSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  description: z.string().trim().min(1).max(500).optional(),
  monthlyPriceInr: z
    .number()
    .int()
    .positive('Monthly price must be a positive integer in INR')
    .optional(),
  isActive: z.boolean().optional(),
});
export type UpdateModuleCatalogInput = z.infer<typeof UpdateModuleCatalogSchema>;

export const CreateBillingPlanSchema = z.object({
  name: z.string().trim().min(1).max(100),
  code: z
    .string()
    .trim()
    .min(2)
    .max(50)
    .regex(/^[a-z0-9_-]+$/i, 'Code may only contain letters, numbers, underscores, and hyphens'),
  durationMonths: PlanDurationMonthsSchema,
  priceInr: z.number().int().positive('Total price must be a positive integer in INR'),
  monthlyFeeInr: z
    .number()
    .int()
    .positive('Monthly fee must be a positive integer in INR')
    .optional(),
  enabledModules: CustomModulesArraySchema,
  isActive: z.boolean().optional().default(true),
});
export type CreateBillingPlanInput = z.infer<typeof CreateBillingPlanSchema>;

export const UpdateTenantEntitlementsSchema = z.object({
  enabledModules: CustomModulesArraySchema,
  customPriceInr: z
    .number()
    .int()
    .positive('Custom price must be a positive integer in INR')
    .optional(),
  customMonthlyFeeInr: z
    .number()
    .int()
    .positive('Custom monthly fee must be a positive integer in INR')
    .optional(),
  durationMonths: PlanDurationMonthsSchema.optional(),
  reason: z.string().trim().max(300).optional(),
});
export type UpdateTenantEntitlementsInput = z.infer<typeof UpdateTenantEntitlementsSchema>;

export interface CustomPlanQuoteResult {
  modules: PlanModuleKey[];
  durationMonths: PlanDurationMonths;
  baseMonthlyInr: number;
  discountPercent: number;
  effectiveMonthlyInr: number;
  totalPriceInr: number;
  savingsInr: number;
}

/**
 * Deterministic server & client integer INR pricing calculator for modular plans.
 * Authoritative billing always evaluates against live database catalog rows on the backend.
 */
export function calculateCustomPlanPricing(input: {
  selectedModules: readonly PlanModuleKey[];
  moduleRates: ReadonlyArray<{
    key: PlanModuleKey;
    monthlyPriceInr: number;
    isActive?: boolean | undefined;
  }>;
  durationMonths: PlanDurationMonths;
  discountPercent: number;
}): CustomPlanQuoteResult {
  const normalized = normalizeEnabledModules(input.selectedModules);
  if (normalized.length === 0) {
    throw new Error('At least one module is required to calculate pricing');
  }

  const rateMap = new Map<PlanModuleKey, number>();
  for (const item of input.moduleRates) {
    if (item.isActive === false) continue;
    rateMap.set(item.key, item.monthlyPriceInr);
  }

  let baseMonthlyInr = 0;
  for (const mod of normalized) {
    const rate = rateMap.get(mod);
    if (rate === undefined) {
      throw new Error(`Module '${mod}' is unavailable or inactive in pricing catalog`);
    }
    baseMonthlyInr += rate;
  }

  const clampedDiscount = Math.max(0, Math.min(90, Math.round(input.discountPercent)));
  const rawTotalInr = baseMonthlyInr * input.durationMonths;
  const totalPriceInr = Math.max(1, Math.round((rawTotalInr * (100 - clampedDiscount)) / 100));
  const effectiveMonthlyInr = Math.max(1, Math.round(totalPriceInr / input.durationMonths));
  const savingsInr = Math.max(0, rawTotalInr - totalPriceInr);

  return {
    modules: normalized,
    durationMonths: input.durationMonths,
    baseMonthlyInr,
    discountPercent: clampedDiscount,
    effectiveMonthlyInr,
    totalPriceInr,
    savingsInr,
  };
}
