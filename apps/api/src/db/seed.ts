import { hash } from '@node-rs/argon2';
import { MODULE_METADATA, type PlanModuleKey } from '@tiptable/shared';
import { db } from './index.js';
import {
  billingDurationDiscounts,
  billingPlans,
  moduleCatalog,
  platformUsers,
} from './schema/index.js';
import { logger } from '../utils/logger.js';

/**
 * Baseline System Seed
 * Provisions only essential system tiers, module catalog pricing, and platform administration credentials.
 * Zero demo restaurants, fake waitstaff, or mock table telemetry are seeded.
 */
export async function seed(): Promise<void> {
  logger.info('Starting baseline system database seed...');

  // 1. Provision platform module pricing catalog (configurable in Company Portal)
  const moduleSeeds: Array<{
    key: PlanModuleKey;
    name: string;
    description: string;
    monthlyPriceInr: number;
    includedCapabilities: string[];
    sortOrder: number;
    isActive: boolean;
  }> = [
    {
      key: 'tipping',
      name: MODULE_METADATA.tipping.label,
      description: MODULE_METADATA.tipping.summary,
      monthlyPriceInr: 99,
      includedCapabilities: MODULE_METADATA.tipping.includedCapabilities,
      sortOrder: 1,
      isActive: true,
    },
    {
      key: 'reviews',
      name: MODULE_METADATA.reviews.label,
      description: MODULE_METADATA.reviews.summary,
      monthlyPriceInr: 99,
      includedCapabilities: MODULE_METADATA.reviews.includedCapabilities,
      sortOrder: 2,
      isActive: true,
    },
    {
      key: 'ordering',
      name: MODULE_METADATA.ordering.label,
      description: MODULE_METADATA.ordering.summary,
      monthlyPriceInr: 799,
      includedCapabilities: MODULE_METADATA.ordering.includedCapabilities,
      sortOrder: 3,
      isActive: true,
    },
  ];

  for (const mod of moduleSeeds) {
    await db
      .insert(moduleCatalog)
      .values(mod)
      .onConflictDoUpdate({
        target: moduleCatalog.key,
        set: {
          name: mod.name,
          description: mod.description,
          monthlyPriceInr: mod.monthlyPriceInr,
          includedCapabilities: mod.includedCapabilities,
          sortOrder: mod.sortOrder,
          isActive: mod.isActive,
          updatedAt: new Date(),
        },
      });
  }

  // 2. Provision billing cycle multi-month discounts for Custom Plan Builder
  const durationDiscounts = [
    { durationMonths: 1, label: '1 Month', discountPercent: 0, isActive: true },
    { durationMonths: 3, label: '3 Months', discountPercent: 10, isActive: true },
    { durationMonths: 6, label: '6 Months', discountPercent: 12, isActive: true },
    { durationMonths: 12, label: '12 Months', discountPercent: 15, isActive: true },
  ];

  for (const discount of durationDiscounts) {
    await db
      .insert(billingDurationDiscounts)
      .values(discount)
      .onConflictDoUpdate({
        target: billingDurationDiscounts.durationMonths,
        set: {
          label: discount.label,
          discountPercent: discount.discountPercent,
          isActive: discount.isActive,
        },
      });
  }

  // 3. Provision standard SaaS subscription billing plans
  const standardPlans: Array<{
    name: string;
    code: string;
    monthlyFeeInr: number;
    priceInr: number;
    durationMonths: number;
    enabledModules: PlanModuleKey[];
    isCustom: boolean;
    maxStaff: number;
    maxTables: number;
    isActive: boolean;
  }> = [
    {
      name: '1 Month',
      code: 'monthly',
      monthlyFeeInr: 99,
      priceInr: 99,
      durationMonths: 1,
      enabledModules: ['tipping', 'reviews'],
      isCustom: false,
      maxStaff: 50,
      maxTables: 100,
      isActive: true,
    },
    {
      name: '3 Months',
      code: 'quarterly',
      monthlyFeeInr: 90,
      priceInr: 269,
      durationMonths: 3,
      enabledModules: ['tipping', 'reviews'],
      isCustom: false,
      maxStaff: 50,
      maxTables: 100,
      isActive: true,
    },
    {
      name: '6 Months',
      code: 'semi_annual',
      monthlyFeeInr: 92,
      priceInr: 549,
      durationMonths: 6,
      enabledModules: ['tipping', 'reviews'],
      isCustom: false,
      maxStaff: 50,
      maxTables: 100,
      isActive: true,
    },
    {
      name: '12 Months (Yearly)',
      code: 'yearly',
      monthlyFeeInr: 86,
      priceInr: 1029,
      durationMonths: 12,
      enabledModules: ['tipping', 'reviews'],
      isCustom: false,
      maxStaff: 50,
      maxTables: 100,
      isActive: true,
    },
    {
      name: 'Ordering + Tipping (1 Month)',
      code: 'ordering_tipping_monthly',
      monthlyFeeInr: 898,
      priceInr: 898,
      durationMonths: 1,
      enabledModules: ['tipping', 'ordering'],
      isCustom: false,
      maxStaff: 50,
      maxTables: 100,
      isActive: true,
    },
    {
      name: 'All-in-One Suite (1 Month)',
      code: 'full_suite_monthly',
      monthlyFeeInr: 997,
      priceInr: 997,
      durationMonths: 1,
      enabledModules: ['tipping', 'reviews', 'ordering'],
      isCustom: false,
      maxStaff: 50,
      maxTables: 100,
      isActive: true,
    },
    {
      name: 'Pro Plan',
      code: 'pro',
      monthlyFeeInr: 1999,
      priceInr: 1999,
      durationMonths: 1,
      enabledModules: ['tipping', 'reviews', 'ordering'],
      isCustom: false,
      maxStaff: 50,
      maxTables: 100,
      isActive: false, // Retired legacy tier
    },
  ];

  for (const plan of standardPlans) {
    await db
      .insert(billingPlans)
      .values(plan)
      .onConflictDoUpdate({
        target: billingPlans.code,
        set: {
          name: plan.name,
          monthlyFeeInr: plan.monthlyFeeInr,
          priceInr: plan.priceInr,
          durationMonths: plan.durationMonths,
          enabledModules: plan.enabledModules,
          isCustom: plan.isCustom,
          isActive: plan.isActive,
          updatedAt: new Date(),
        },
      });
  }

  // 2. Platform Super Admin (System operations & portal support)
  const superAdminPasswordHash = await hash('12345678', {
    memoryCost: 19456,
    timeCost: 2,
    outputLen: 32,
    parallelism: 1,
  });

  await db
    .insert(platformUsers)
    .values({
      email: 'sumit@glup.in',
      passwordHash: superAdminPasswordHash,
      fullName: 'Sumit (Super Admin)',
      role: 'super_admin',
      isActive: true,
      totpSecretEncrypted: 'dummy_encrypted_totp_seed',
      totpEnabled: false,
    })
    .onConflictDoUpdate({
      target: platformUsers.email,
      set: {
        passwordHash: superAdminPasswordHash,
        isActive: true,
      },
    });

  logger.info('Baseline system database seed completed successfully (0 tenant fixtures seeded).');
}

// Execute directly if run via CLI
if (process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js')) {
  seed()
    .then(() => process.exit(0))
    .catch((err) => {
      logger.error({ err }, 'Seed execution failed');
      process.exit(1);
    });
}
