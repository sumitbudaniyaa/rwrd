import { describe, it, expect } from 'vitest';
import {
  computeLoyaltyRewardDiscountPaise,
  computeOrderEarnedPoints,
  CreateLoyaltyRewardSchema,
  DPDP_LOYALTY_CONSENT_VERSION,
  maskDinerPhone,
  normalizeDinerPhone,
  RequestDinerOtpSchema,
} from '../src/index.js';

describe('Loyalty Schemas, Phone Normalization & Helpers (M12-T01)', () => {
  it('normalizes 10-digit Indian mobile numbers and E.164 inputs consistently', () => {
    expect(normalizeDinerPhone('9876543210')).toBe('+919876543210');
    expect(normalizeDinerPhone('098765 43210')).toBe('+919876543210');
    expect(normalizeDinerPhone('+91 98765-43210')).toBe('+919876543210');
    expect(maskDinerPhone('+919876543210')).toBe('+91 ••••••3210');
  });

  it('requires explicit DPDP Act 2023 consent before issuing an OTP challenge', () => {
    const rejected = RequestDinerOtpSchema.safeParse({
      token: 'qr-table-1',
      phone: '9876543210',
      consentAccepted: false,
      consentVersion: DPDP_LOYALTY_CONSENT_VERSION,
    });
    expect(rejected.success).toBe(false);

    const accepted = RequestDinerOtpSchema.parse({
      token: 'qr-table-1',
      phone: '9876543210',
      consentAccepted: true,
    });
    expect(accepted.phone).toBe('+919876543210');
    expect(accepted.consentVersion).toBe(DPDP_LOYALTY_CONSENT_VERSION);
  });

  it('computes fixed, percent-capped, and free-item reward discounts in integer paise', () => {
    expect(
      computeLoyaltyRewardDiscountPaise({
        rewardType: 'fixed_discount',
        discountPaise: 10000,
        minOrderPaise: 50000,
        subtotalPaise: 40000,
      }),
    ).toBe(0);

    expect(
      computeLoyaltyRewardDiscountPaise({
        rewardType: 'fixed_discount',
        discountPaise: 10000,
        minOrderPaise: 50000,
        subtotalPaise: 65000,
      }),
    ).toBe(10000);

    expect(
      computeLoyaltyRewardDiscountPaise({
        rewardType: 'percent_discount',
        discountPercent: 20,
        maxDiscountPaise: 15000,
        minOrderPaise: 0,
        subtotalPaise: 100000,
      }),
    ).toBe(15000);

    expect(
      computeLoyaltyRewardDiscountPaise({
        rewardType: 'free_item',
        minOrderPaise: 0,
        subtotalPaise: 45000,
        freeItemUnitPricePaise: 18000,
      }),
    ).toBe(18000);
  });

  it('computes earned loyalty points from net spend and item bonuses with integer flooring', () => {
    expect(
      computeOrderEarnedPoints({
        pointsPer100Inr: 10,
        netFoodTotalPaise: 49900,
        itemBonusPoints: 15,
      }),
    ).toBe(49 + 15);
  });

  it('validates type-specific fields when creating loyalty rewards', () => {
    const missingItem = CreateLoyaltyRewardSchema.safeParse({
      title: 'Free Dessert',
      rewardType: 'free_item',
      pointsCost: 100,
    });
    expect(missingItem.success).toBe(false);
  });
});
