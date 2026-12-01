import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { db } from '../src/db/index.js';
import { authService } from '../src/services/authService.js';
import { auditService } from '../src/services/auditService.js';
import { entitlementService } from '../src/services/entitlementService.js';
import { staffRepository } from '../src/repositories/staffRepository.js';
import { RestaurantRepository } from '../src/repositories/restaurantRepository.js';
import { QrTokenRepository } from '../src/repositories/qrTokenRepository.js';
import { ModuleNotIncludedError } from '../src/errors/appError.js';

describe('M8-T02 Modular Custom Plans & Feature Entitlements', () => {
  const app = createApp();
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const adminUserId = '22222222-2222-2222-2222-222222222222';
  const superAdminId = '99999999-9999-9999-9999-999999999999';
  const supportUserId = '88888888-8888-8888-8888-888888888888';

  const ownerToken = authService.generateAccessToken({
    sub: adminUserId,
    role: 'owner',
    realm: 'admin',
    restaurantId,
    hasActivePlan: true,
  });

  const superAdminToken = authService.generateAccessToken({
    sub: superAdminId,
    role: 'super_admin',
    realm: 'portal',
  });

  const supportToken = authService.generateAccessToken({
    sub: supportUserId,
    role: 'support',
    realm: 'portal',
  });

  const seededCatalog = [
    {
      key: 'tipping',
      name: 'UPI Direct Tipping',
      description: 'Direct zero-commission P2P waitstaff tipping',
      monthlyPriceInr: 99,
      sortOrder: 1,
      isActive: true,
    },
    {
      key: 'reviews',
      name: 'Google Review Booster',
      description: 'Frictionless Google review tap and Place ID links',
      monthlyPriceInr: 99,
      sortOrder: 2,
      isActive: true,
    },
    {
      key: 'ordering',
      name: 'Complete Ordering Suite',
      description: 'QR self-ordering, Waiter Portal, Kitchen KDS, loyalty, and online payments',
      monthlyPriceInr: 799,
      sortOrder: 3,
      isActive: true,
    },
  ];

  const seededDiscounts = [
    { durationMonths: 1, label: 'Monthly', discountPercent: 0, isActive: true },
    { durationMonths: 3, label: 'Quarterly (Save 10%)', discountPercent: 10, isActive: true },
    { durationMonths: 6, label: 'Half-Yearly (Save 12%)', discountPercent: 12, isActive: true },
    { durationMonths: 12, label: 'Annual (Save 15%)', discountPercent: 15, isActive: true },
  ];

  beforeEach(() => {
    vi.restoreAllMocks();
    entitlementService.clearLocalCache();
  });

  describe('EntitlementService core behavior', () => {
    it('fails closed (returns []) when subscription is unpaid or expired past grace', async () => {
      vi.spyOn(db, 'transaction').mockImplementationOnce(async (cb: any) => {
        const mockTx = {
          execute: vi.fn().mockResolvedValue([]),
          select: () => ({
            from: () => ({
              leftJoin: () => ({
                where: () => ({
                  limit: () =>
                    Promise.resolve([
                      {
                        status: 'unpaid',
                        currentPeriodEnd: new Date(Date.now() + 86_400_000),
                        enabledModules: ['tipping', 'reviews', 'ordering'],
                        planModules: ['tipping', 'reviews', 'ordering'],
                      },
                    ]),
                }),
              }),
            }),
          }),
        };
        return cb(mockTx);
      });

      const modules = await entitlementService.getTenantEntitlements(restaurantId);
      expect(modules).toEqual([]);
    });

    it('caches normalized modules and invalidates cleanly on entitlement change', async () => {
      const txSpy = vi.spyOn(db, 'transaction').mockImplementation(async (cb: any) => {
        const mockTx = {
          execute: vi.fn().mockResolvedValue([]),
          select: () => ({
            from: () => ({
              leftJoin: () => ({
                where: () => ({
                  limit: () =>
                    Promise.resolve([
                      {
                        status: 'active',
                        currentPeriodEnd: new Date(Date.now() + 30 * 86_400_000),
                        enabledModules: ['ordering', 'tipping', 'ordering'],
                        planModules: null,
                      },
                    ]),
                }),
              }),
            }),
          }),
        };
        return cb(mockTx);
      });

      const first = await entitlementService.getTenantEntitlements(restaurantId);
      const second = await entitlementService.getTenantEntitlements(restaurantId);

      expect(first).toEqual(['tipping', 'ordering']);
      expect(second).toEqual(['tipping', 'ordering']);
      expect(txSpy).toHaveBeenCalledTimes(1);

      await entitlementService.invalidate(restaurantId);
      await entitlementService.getTenantEntitlements(restaurantId);
      expect(txSpy).toHaveBeenCalledTimes(2);
    });

    it('assertModuleAccess throws 403 MODULE_NOT_INCLUDED when requested module is absent', async () => {
      vi.spyOn(entitlementService, 'getTenantEntitlements').mockResolvedValueOnce(['ordering']);

      await expect(entitlementService.assertModuleAccess(restaurantId, 'tipping')).rejects.toThrow(
        ModuleNotIncludedError,
      );
    });

    it('quoteCustomPlan computes authoritative server pricing from catalog + duration discounts', async () => {
      vi.spyOn(entitlementService, 'getModuleCatalogAndDiscounts').mockResolvedValueOnce({
        modules: seededCatalog as any,
        durationDiscounts: seededDiscounts as any,
      });

      const quote = await entitlementService.quoteCustomPlan(['tipping', 'ordering'], 3);
      // 99 + 799 = 898/mo * 3 = 2694 gross; 10% off = 269 savings => 2425
      expect(quote.baseMonthlyInr).toBe(898);
      expect(quote.savingsInr).toBe(269);
      expect(quote.discountPercent).toBe(10);
      expect(quote.totalPriceInr).toBe(2425);
    });
  });

  describe('Route enforcement across public and admin endpoints (403 MODULE_NOT_INCLUDED)', () => {
    const activeRestaurantStub = {
      id: restaurantId,
      name: 'Glup Test Kitchen',
      slug: 'glup-test-kitchen',
      logoUrl: null,
      googleReviewUrl: 'https://g.page/r/test/review',
      tipPresets: [20, 50, 100, 200],
      minTipInr: 10,
      maxTipInr: 5000,
      tippingEnabled: true,
      reviewsEnabled: true,
      isActive: true,
      isSuspended: false,
      suspensionReason: null,
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-01T00:00:00Z'),
      enabledModules: ['ordering'],
    };

    const resolvedQrStub = {
      qrToken: {
        id: 'qr-tok-1',
        token: 'valid_table_token_123',
        restaurantId,
        tableId: '44444444-4444-4444-4444-444444444444',
        isActive: true,
        expiresAt: null,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      },
      restaurant: activeRestaurantStub,
      table: {
        id: '44444444-4444-4444-4444-444444444444',
        restaurantId,
        label: 'Table 4',
        isActive: true,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        updatedAt: new Date('2026-01-01T00:00:00Z'),
      },
      enabledModules: ['ordering'],
    };

    it('blocks tipping and reviews endpoints when restaurant only purchased ordering', async () => {
      vi.spyOn(entitlementService, 'getTenantEntitlements').mockResolvedValue(['ordering']);
      vi.spyOn(RestaurantRepository.prototype, 'findActiveById').mockResolvedValue(
        activeRestaurantStub as any,
      );
      vi.spyOn(RestaurantRepository.prototype, 'findById').mockResolvedValue(
        activeRestaurantStub as any,
      );
      vi.spyOn(QrTokenRepository.prototype, 'findByToken').mockResolvedValue(resolvedQrStub as any);

      const publicStaffRes = await request(app).get(
        `/api/v1/public/restaurants/${restaurantId}/staff`,
      );
      expect(publicStaffRes.status).toBe(403);
      expect(publicStaffRes.body.code).toBe('MODULE_NOT_INCLUDED');

      const publicIntentRes = await request(app).post('/api/v1/public/tips/intent').send({
        token: 'valid_table_token_123',
        staffId: '33333333-3333-3333-3333-333333333333',
        amountInr: 100,
      });
      expect(publicIntentRes.status).toBe(403);
      expect(publicIntentRes.body.code).toBe('MODULE_NOT_INCLUDED');

      const publicReviewRes = await request(app)
        .post(`/api/v1/public/restaurants/${restaurantId}/review-tap`)
        .send({ token: 'valid_table_token_123', source: 'home_card' });
      expect(publicReviewRes.status).toBe(403);
      expect(publicReviewRes.body.code).toBe('MODULE_NOT_INCLUDED');

      const adminStaffRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/staff`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(adminStaffRes.status).toBe(403);
      expect(adminStaffRes.body.code).toBe('MODULE_NOT_INCLUDED');

      const adminPlacesRes = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/places-search`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ query: 'Brik Oven' });
      expect(adminPlacesRes.status).toBe(403);
      expect(adminPlacesRes.body.code).toBe('MODULE_NOT_INCLUDED');

      const adminSettingsRes = await request(app)
        .put(`/api/v1/admin/restaurants/${restaurantId}/settings`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ tippingEnabled: true });
      expect(adminSettingsRes.status).toBe(403);
      expect(adminSettingsRes.body.code).toBe('MODULE_NOT_INCLUDED');
    });

    it('allows tipping endpoints while blocking reviews endpoints when plan has ordering + tipping', async () => {
      vi.spyOn(entitlementService, 'getTenantEntitlements').mockResolvedValue([
        'tipping',
        'ordering',
      ]);
      vi.spyOn(RestaurantRepository.prototype, 'findActiveById').mockResolvedValue({
        ...activeRestaurantStub,
        enabledModules: ['tipping', 'ordering'],
      } as any);
      vi.spyOn(staffRepository, 'findAllByRestaurant').mockResolvedValueOnce([]);

      const adminStaffRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/staff`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(adminStaffRes.status).toBe(200);
      expect(adminStaffRes.body.staff).toEqual([]);

      const reviewTapRes = await request(app)
        .post(`/api/v1/public/restaurants/${restaurantId}/review-tap`)
        .send({ token: 'valid_table_token_123', source: 'home_card' });
      expect(reviewTapRes.status).toBe(403);
      expect(reviewTapRes.body.code).toBe('MODULE_NOT_INCLUDED');
    });
  });

  describe('Admin custom plan quote & onboarding checkout', () => {
    it('POST /api/v1/admin/billing/quote returns authoritative quote from catalog', async () => {
      vi.spyOn(entitlementService, 'getModuleCatalogAndDiscounts').mockResolvedValueOnce({
        modules: seededCatalog as any,
        durationDiscounts: seededDiscounts as any,
      });

      const res = await request(app)
        .post('/api/v1/admin/billing/quote')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ modules: ['ordering', 'reviews'], durationMonths: 12 });

      expect(res.status).toBe(200);
      expect(res.body.quote.modules).toEqual(['reviews', 'ordering']);
      expect(res.body.quote.discountPercent).toBe(15);
      // 99 + 799 = 898/mo * 12 = 10776 gross -> 15% discount = 1616 -> 9160
      expect(res.body.quote.totalPriceInr).toBe(9160);
    });

    it('POST /api/v1/admin/billing/onboarding/pay creates custom subscription, syncs experience toggles, and clears cache', async () => {
      vi.spyOn(entitlementService, 'getModuleCatalogAndDiscounts').mockResolvedValueOnce({
        modules: seededCatalog as any,
        durationDiscounts: seededDiscounts as any,
      });

      let updatedSubValues: any = null;
      let updatedRestaurantValues: any = null;
      let insertedInvoiceValues: any = null;

      vi.spyOn(db, 'transaction').mockImplementationOnce(async (cb: any) => {
        const mockTx = {
          execute: vi.fn().mockResolvedValue([]),
          select: () => ({
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ id: 'sub-existing-1' }]),
              }),
            }),
          }),
          update: () => ({
            set: (val: any) => {
              if ('customPlanName' in val) {
                updatedSubValues = val;
              } else if ('isActive' in val) {
                updatedRestaurantValues = val;
              }
              return {
                where: () => Promise.resolve(),
              };
            },
          }),
          insert: () => ({
            values: (val: any) => {
              insertedInvoiceValues = val;
              return {
                returning: () => Promise.resolve([{ id: 'inv-1', ...val }]),
              };
            },
          }),
        };
        return cb(mockTx);
      });

      const invalidateSpy = vi.spyOn(entitlementService, 'invalidate').mockResolvedValueOnce();
      const auditSpy = vi.spyOn(auditService, 'record').mockResolvedValueOnce({} as any);

      const res = await request(app)
        .post('/api/v1/admin/billing/onboarding/pay')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ modules: ['ordering'], durationMonths: 1 });

      expect(res.status).toBe(200);
      expect(res.body.hasActivePlan).toBe(true);
      expect(res.body.enabledModules).toEqual(['ordering']);
      expect(res.body.subscription.planId).toBeNull();
      expect(res.body.subscription.priceInr).toBe(799);
      expect(updatedSubValues.enabledModules).toEqual(['ordering']);
      expect(updatedSubValues.customPlanName).toBe('Custom Plan (Ordering)');
      expect(updatedRestaurantValues.tippingEnabled).toBe(false);
      expect(updatedRestaurantValues.reviewsEnabled).toBe(false);
      expect(insertedInvoiceValues.amountInr).toBe(799);
      expect(insertedInvoiceValues.status).toBe('paid');
      expect(invalidateSpy).toHaveBeenCalledWith(restaurantId);
      expect(auditSpy).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'SUBSCRIPTION_ACTIVATED', entityId: 'sub-existing-1' }),
      );
    });
  });

  describe('Portal catalog, discounts, plans & per-tenant entitlement management', () => {
    it('GET /api/v1/portal/billing/modules returns catalog and duration discounts', async () => {
      vi.spyOn(entitlementService, 'getModuleCatalogAndDiscounts').mockResolvedValueOnce({
        modules: seededCatalog as any,
        durationDiscounts: seededDiscounts as any,
      });

      const res = await request(app)
        .get('/api/v1/portal/billing/modules')
        .set('Authorization', `Bearer ${supportToken}`);

      expect(res.status).toBe(200);
      expect(res.body.modules).toHaveLength(3);
      expect(res.body.durationDiscounts).toHaveLength(4);
    });

    it('PATCH /api/v1/portal/billing/modules/:key allows super_admin update with audit log and blocks support', async () => {
      const forbiddenRes = await request(app)
        .patch('/api/v1/portal/billing/modules/ordering')
        .set('Authorization', `Bearer ${supportToken}`)
        .send({ monthlyPriceInr: 899 });
      expect(forbiddenRes.status).toBe(403);

      vi.spyOn(db, 'transaction').mockImplementationOnce(async (cb: any) => {
        const mockTx = {
          execute: vi.fn().mockResolvedValue([]),
          select: () => ({
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([seededCatalog[2]]),
              }),
            }),
          }),
          update: () => ({
            set: (val: any) => ({
              where: () => ({
                returning: () => Promise.resolve([{ ...seededCatalog[2], ...val }]),
              }),
            }),
          }),
        };
        return cb(mockTx);
      });

      const auditSpy = vi.spyOn(auditService, 'record').mockResolvedValueOnce({} as any);

      const okRes = await request(app)
        .patch('/api/v1/portal/billing/modules/ordering')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ monthlyPriceInr: 899 });

      expect(okRes.status).toBe(200);
      expect(okRes.body.module.monthlyPriceInr).toBe(899);
      expect(auditSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'MODULE_CATALOG_UPDATED',
          entityId: 'ordering',
        }),
      );
    });

    it('PATCH /api/v1/portal/billing/discounts/:durationMonths allows super_admin update and logs audit', async () => {
      vi.spyOn(db, 'transaction').mockImplementationOnce(async (cb: any) => {
        const mockTx = {
          execute: vi.fn().mockResolvedValue([]),
          select: () => ({
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([seededDiscounts[1]]),
              }),
            }),
          }),
          update: () => ({
            set: (val: any) => ({
              where: () => ({
                returning: () => Promise.resolve([{ ...seededDiscounts[1], ...val }]),
              }),
            }),
          }),
        };
        return cb(mockTx);
      });

      const auditSpy = vi.spyOn(auditService, 'record').mockResolvedValueOnce({} as any);

      const res = await request(app)
        .patch('/api/v1/portal/billing/discounts/3')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({ discountPercent: 12, label: 'Quarterly (Save 12%)' });

      expect(res.status).toBe(200);
      expect(res.body.discount.discountPercent).toBe(12);
      expect(auditSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'DURATION_DISCOUNT_UPDATED',
          entityId: '3',
        }),
      );
    });

    it('POST /api/v1/portal/billing/plans creates a custom preset bundle with enabledModules', async () => {
      vi.spyOn(db, 'select').mockReturnValueOnce({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([]),
          }),
        }),
      } as any);

      vi.spyOn(db, 'insert').mockReturnValueOnce({
        values: (val: any) => ({
          returning: () =>
            Promise.resolve([
              {
                ...val,
              },
            ]),
        }),
      } as any);

      const auditSpy = vi.spyOn(auditService, 'record').mockResolvedValueOnce({} as any);

      const res = await request(app)
        .post('/api/v1/portal/billing/plans')
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          code: 'ordering_tipping_qtr',
          name: 'Ordering + Tipping Quarterly',
          priceInr: 2425,
          monthlyFeeInr: 808,
          durationMonths: 3,
          enabledModules: ['ordering', 'tipping'],
        });

      expect(res.status).toBe(201);
      expect(res.body.plan.enabledModules).toEqual(['tipping', 'ordering']);
      expect(auditSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'PLAN_CREATED',
          entityType: 'billing_plan',
          afterState: expect.objectContaining({
            code: 'ordering_tipping_qtr',
            enabledModules: ['tipping', 'ordering'],
          }),
        }),
      );
    });

    it('PUT /api/v1/portal/restaurants/:id/entitlements assigns modules, syncs toggles, logs audit, and invalidates cache', async () => {
      vi.spyOn(entitlementService, 'getModuleCatalogAndDiscounts').mockResolvedValueOnce({
        modules: seededCatalog as any,
        durationDiscounts: seededDiscounts as any,
      });

      let restUpdates: any = null;
      let selectCallCount = 0;

      vi.spyOn(db, 'transaction').mockImplementationOnce(async (cb: any) => {
        const mockTx = {
          execute: vi.fn().mockResolvedValue([]),
          select: () => ({
            from: () => ({
              where: () => ({
                limit: () => {
                  selectCallCount += 1;
                  if (selectCallCount === 1) {
                    return Promise.resolve([{ id: restaurantId, name: 'Toit Brewpub' }]);
                  }
                  return Promise.resolve([
                    {
                      id: 'sub-1',
                      planId: 'plan-1',
                      enabledModules: ['tipping', 'reviews'],
                      status: 'active',
                      currentPeriodEnd: new Date(Date.now() + 20 * 86_400_000),
                    },
                  ]);
                },
              }),
            }),
          }),
          update: () => ({
            set: (val: any) => {
              if ('isActive' in val) {
                restUpdates = val;
              }
              return {
                where: () => Promise.resolve(),
              };
            },
          }),
        };
        return cb(mockTx);
      });

      const invalidateSpy = vi.spyOn(entitlementService, 'invalidate').mockResolvedValueOnce();
      const auditSpy = vi.spyOn(auditService, 'record').mockResolvedValueOnce({} as any);

      const res = await request(app)
        .put(`/api/v1/portal/restaurants/${restaurantId}/entitlements`)
        .set('Authorization', `Bearer ${superAdminToken}`)
        .send({
          enabledModules: ['ordering', 'reviews'],
          durationMonths: 1,
          reason: 'Upgraded to Ordering + Reviews',
        });

      expect(res.status).toBe(200);
      expect(res.body.enabledModules).toEqual(['reviews', 'ordering']);
      expect(res.body.priceInr).toBe(898);
      expect(restUpdates.tippingEnabled).toBe(false);
      expect(restUpdates.reviewsEnabled).toBeUndefined();
      expect(invalidateSpy).toHaveBeenCalledWith(restaurantId);
      expect(auditSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'TENANT_ENTITLEMENTS_UPDATED',
          entityId: 'sub-1',
        }),
      );
    });
  });
});
