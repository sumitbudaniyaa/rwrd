import { describe, it, expect } from 'vitest';
import {
  CreateBranchOutletSchema,
  PortalLinkRestaurantGroupSchema,
  SwitchBranchInputSchema,
  isGroupSwitchEligibleRole,
  normalizeGroupSlug,
} from '../src/schemas/branches.js';

describe('M12-T03 Multi-Branch Outlet Schemas & Helpers', () => {
  it('validates switch branch UUID inputs cleanly', () => {
    const valid = SwitchBranchInputSchema.safeParse({
      targetRestaurantId: '11111111-1111-4111-8111-111111111111',
    });
    expect(valid.success).toBe(true);

    const invalid = SwitchBranchInputSchema.safeParse({
      targetRestaurantId: 'not-a-uuid',
    });
    expect(invalid.success).toBe(false);
  });

  it('validates CreateBranchOutletSchema bounds and HTTPS review links', () => {
    const ok = CreateBranchOutletSchema.safeParse({
      name: 'Bombay Canteen — Bandra',
      groupName: 'Hunger Inc Hospitality',
      googleReviewUrl: 'https://g.page/r/bombay-bandra/review',
      tipPresets: [50, 100, 200],
      minTipInr: 10,
      maxTipInr: 5000,
    });
    expect(ok.success).toBe(true);

    const badUrl = CreateBranchOutletSchema.safeParse({
      name: 'Bandra Outlet',
      googleReviewUrl: 'https://evil-phishing.example.com/review',
    });
    expect(badUrl.success).toBe(false);

    const badBounds = CreateBranchOutletSchema.safeParse({
      name: 'Bandra Outlet',
      minTipInr: 500,
      maxTipInr: 100,
    });
    expect(badBounds.success).toBe(false);
  });

  it('enforces PortalLinkRestaurantGroupSchema groupId or groupName requirement and role eligibility', () => {
    expect(PortalLinkRestaurantGroupSchema.safeParse({}).success).toBe(false);
    expect(
      PortalLinkRestaurantGroupSchema.safeParse({ groupName: 'Tastehouse Brands' }).success,
    ).toBe(true);

    expect(isGroupSwitchEligibleRole('owner')).toBe(true);
    expect(isGroupSwitchEligibleRole('admin')).toBe(true);
    expect(isGroupSwitchEligibleRole('manager')).toBe(true);
    expect(isGroupSwitchEligibleRole('waiter')).toBe(false);
    expect(isGroupSwitchEligibleRole('kitchen')).toBe(false);
    expect(normalizeGroupSlug('Bombay Canteen & Co.!')).toBe('bombay-canteen-co');
  });
});
