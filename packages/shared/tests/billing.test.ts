import { describe, it, expect } from 'vitest';
import {
  normalizeEnabledModules,
  calculateCustomPlanPricing,
  OnboardingPayRequestSchema,
} from '../src/index.js';

describe('Modular Billing Schemas & Pricing Helpers', () => {
  const sampleCatalog = [
    { key: 'tipping' as const, monthlyPriceInr: 99, isActive: true },
    { key: 'reviews' as const, monthlyPriceInr: 99, isActive: true },
    { key: 'ordering' as const, monthlyPriceInr: 799, isActive: true },
  ];

  it('normalizes module keys in canonical order without duplicates', () => {
    expect(normalizeEnabledModules(['ordering', 'tipping', 'ordering', 'unknown'])).toEqual([
      'tipping',
      'ordering',
    ]);
    expect(normalizeEnabledModules([])).toEqual([]);
    expect(normalizeEnabledModules(null)).toEqual([]);
  });

  it('calculates monthly and discounted multi-month pricing cleanly', () => {
    const monthlyOrderPlusTip = calculateCustomPlanPricing({
      selectedModules: ['ordering', 'tipping'],
      moduleRates: sampleCatalog,
      durationMonths: 1,
      discountPercent: 0,
    });
    expect(monthlyOrderPlusTip).toEqual({
      modules: ['tipping', 'ordering'],
      durationMonths: 1,
      baseMonthlyInr: 898,
      discountPercent: 0,
      effectiveMonthlyInr: 898,
      totalPriceInr: 898,
      savingsInr: 0,
    });

    const annualAllInOne = calculateCustomPlanPricing({
      selectedModules: ['tipping', 'reviews', 'ordering'],
      moduleRates: sampleCatalog,
      durationMonths: 12,
      discountPercent: 15,
    });
    expect(annualAllInOne.baseMonthlyInr).toBe(997);
    expect(annualAllInOne.totalPriceInr).toBe(Math.round(997 * 12 * 0.85));
    expect(annualAllInOne.savingsInr).toBe(997 * 12 - annualAllInOne.totalPriceInr);
  });

  it('throws when no active modules match', () => {
    expect(() =>
      calculateCustomPlanPricing({
        selectedModules: [],
        moduleRates: sampleCatalog,
        durationMonths: 1,
        discountPercent: 0,
      }),
    ).toThrow(/At least one module/);

    expect(() =>
      calculateCustomPlanPricing({
        selectedModules: ['ordering'],
        moduleRates: [{ key: 'ordering', monthlyPriceInr: 799, isActive: false }],
        durationMonths: 1,
        discountPercent: 0,
      }),
    ).toThrow(/unavailable or inactive/);
  });

  it('validates both preset planId and custom module onboarding checkout payloads', () => {
    const presetParsed = OnboardingPayRequestSchema.safeParse({
      planId: '11111111-1111-1111-1111-111111111111',
    });
    expect(presetParsed.success).toBe(true);

    const customParsed = OnboardingPayRequestSchema.safeParse({
      modules: ['ordering', 'tipping'],
      durationMonths: 6,
    });
    expect(customParsed.success).toBe(true);
    if (customParsed.success && 'modules' in customParsed.data) {
      expect(customParsed.data.modules).toEqual(['tipping', 'ordering']);
    }

    const emptyModules = OnboardingPayRequestSchema.safeParse({
      modules: [],
      durationMonths: 1,
    });
    expect(emptyModules.success).toBe(false);
  });
});
