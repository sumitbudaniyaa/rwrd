import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { restaurantRepository } from '../src/repositories/restaurantRepository.js';
import { staffRepository } from '../src/repositories/staffRepository.js';
import { authService } from '../src/services/authService.js';
import { auditService } from '../src/services/auditService.js';
import { entitlementService } from '../src/services/entitlementService.js';
import { env } from '../src/config/env.js';
import type { Restaurant } from '../src/db/schema/index.js';

describe('Admin Restaurant Settings Routes', () => {
  const app = createApp();
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const otherRestaurantId = '22222222-2222-2222-2222-222222222222';
  const adminUserId = '33333333-3333-3333-3333-333333333333';

  const adminToken = authService.generateAccessToken({
    sub: adminUserId,
    role: 'admin',
    realm: 'admin',
    restaurantId,
  });

  const mockRestaurantRecord: Restaurant = {
    id: restaurantId,
    groupId: null,
    name: 'The Bombay Canteen',
    slug: 'the-bombay-canteen',
    logoUrl: 'https://cdn.tiptable.in/restaurants/bombay-canteen.png',
    googleReviewUrl: 'https://maps.app.goo.gl/bombaycanteen123',
    tipPresets: [20, 50, 100, 200],
    minTipInr: 10,
    maxTipInr: 5000,
    tippingEnabled: true,
    reviewsEnabled: true,
    adminLayout: 'pill',
    isActive: true,
    isSuspended: false,
    suspensionReason: null,
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(staffRepository, 'hasActiveStaff').mockResolvedValue(true);
    vi.spyOn(entitlementService, 'getTenantEntitlements').mockResolvedValue(['tipping', 'reviews']);
    vi.spyOn(entitlementService, 'getSubscriptionForSettings').mockResolvedValue({
      id: 'sub-1',
      status: 'active',
      currentPeriodStart: new Date('2026-01-01T00:00:00Z'),
      currentPeriodEnd: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      trialEndsAt: null,
      enabledModules: ['tipping', 'reviews'],
      customPlanName: null,
      customPriceInr: null,
      customDurationMonths: null,
      customMonthlyFeeInr: null,
      planId: 'plan-1',
      planName: '1 Month',
      planCode: 'monthly',
      priceInr: 99,
      durationMonths: 1,
      monthlyFeeInr: 99,
      planEnabledModules: ['tipping', 'reviews'],
    });
  });

  it('GET /api/v1/admin/restaurants/:id/settings returns restaurant profile and limits', async () => {
    vi.spyOn(restaurantRepository, 'findById').mockResolvedValueOnce(mockRestaurantRecord);

    const res = await request(app)
      .get(`/api/v1/admin/restaurants/${restaurantId}/settings`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.restaurant.id).toBe(restaurantId);
    expect(res.body.restaurant.name).toBe('The Bombay Canteen');
    expect(res.body.restaurant.googleReviewUrl).toBe('https://maps.app.goo.gl/bombaycanteen123');
    expect(res.body.restaurant.tipPresets).toEqual([20, 50, 100, 200]);
    expect(res.body.restaurant.minTipInr).toBe(10);
    expect(res.body.restaurant.maxTipInr).toBe(5000);
    expect(res.body.restaurant.tippingEnabled).toBe(true);
    expect(res.body.restaurant.reviewsEnabled).toBe(true);
    expect(res.body.restaurant.adminLayout).toBe('pill');
  });

  it('GET /api/v1/admin/restaurants/:id/settings strictly forbids cross-tenant access with 403', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/restaurants/${otherRestaurantId}/settings`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('PUT /api/v1/admin/restaurants/:id/settings updates settings and logs audit event', async () => {
    vi.spyOn(restaurantRepository, 'findById').mockResolvedValueOnce(mockRestaurantRecord);
    vi.spyOn(restaurantRepository, 'update').mockResolvedValueOnce({
      ...mockRestaurantRecord,
      name: 'The Bombay Canteen & Bar',
      googleReviewUrl: 'https://g.page/r/newreview123',
      tipPresets: [30, 60, 120, 250],
      minTipInr: 20,
      maxTipInr: 10000,
    });
    const auditSpy = vi.spyOn(auditService, 'record').mockResolvedValueOnce({} as any);

    const res = await request(app)
      .put(`/api/v1/admin/restaurants/${restaurantId}/settings`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'The Bombay Canteen & Bar',
        googleReviewUrl: 'https://g.page/r/newreview123',
        tipPresets: [30, 60, 120, 250],
        minTipInr: 20,
        maxTipInr: 10000,
      });

    expect(res.status).toBe(200);
    expect(res.body.restaurant.name).toBe('The Bombay Canteen & Bar');
    expect(res.body.restaurant.googleReviewUrl).toBe('https://g.page/r/newreview123');
    expect(res.body.restaurant.tipPresets).toEqual([30, 60, 120, 250]);

    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'RESTAURANT_SETTINGS_UPDATED',
        restaurantId,
        actorId: adminUserId,
      }),
    );
  });

  it('PUT /api/v1/admin/restaurants/:id/settings rejects non-Google review URLs with 422', async () => {
    const res = await request(app)
      .put(`/api/v1/admin/restaurants/${restaurantId}/settings`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        googleReviewUrl: 'https://yelp.com/biz/bombay-canteen',
      });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  it('PUT /api/v1/admin/restaurants/:id/settings rejects when maxTipInr < minTipInr with 422', async () => {
    const res = await request(app)
      .put(`/api/v1/admin/restaurants/${restaurantId}/settings`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        minTipInr: 500,
        maxTipInr: 100,
      });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('VALIDATION_FAILED');
  });

  it('PUT /api/v1/admin/restaurants/:id/settings allows admin to update operational tip presets', async () => {
    vi.spyOn(restaurantRepository, 'findById').mockResolvedValueOnce(mockRestaurantRecord);
    vi.spyOn(restaurantRepository, 'update').mockResolvedValueOnce({
      ...mockRestaurantRecord,
      tipPresets: [25, 50, 75, 100],
    });
    vi.spyOn(auditService, 'record').mockResolvedValueOnce({} as any);

    const res = await request(app)
      .put(`/api/v1/admin/restaurants/${restaurantId}/settings`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        tipPresets: [25, 50, 75, 100],
      });

    expect(res.status).toBe(200);
    expect(res.body.restaurant.tipPresets).toEqual([25, 50, 75, 100]);
  });

  it('PUT /api/v1/admin/restaurants/:id/settings rejects enabling tipping when restaurant has no active staff with 400', async () => {
    vi.spyOn(restaurantRepository, 'findById').mockResolvedValueOnce(mockRestaurantRecord);
    vi.spyOn(staffRepository, 'hasActiveStaff').mockResolvedValueOnce(false);

    const res = await request(app)
      .put(`/api/v1/admin/restaurants/${restaurantId}/settings`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        tippingEnabled: true,
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('ACTIVE_STAFF_REQUIRED');
  });

  it('PUT /api/v1/admin/restaurants/:id/settings rejects enabling Google reviews when review URL is missing with 400', async () => {
    vi.spyOn(restaurantRepository, 'findById').mockResolvedValueOnce({
      ...mockRestaurantRecord,
      googleReviewUrl: '',
    });

    const res = await request(app)
      .put(`/api/v1/admin/restaurants/${restaurantId}/settings`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reviewsEnabled: true,
      });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('REVIEW_URL_REQUIRED');
  });

  it('PUT /api/v1/admin/restaurants/:id/settings automatically enables Google reviews when valid review URL is provided', async () => {
    vi.spyOn(restaurantRepository, 'findById').mockResolvedValueOnce({
      ...mockRestaurantRecord,
      googleReviewUrl: '',
      reviewsEnabled: false,
    });
    const updateSpy = vi.spyOn(restaurantRepository, 'update').mockResolvedValueOnce({
      ...mockRestaurantRecord,
      googleReviewUrl: 'https://maps.app.goo.gl/newreview123',
      reviewsEnabled: true,
    });
    vi.spyOn(auditService, 'record').mockResolvedValueOnce({} as any);

    const res = await request(app)
      .put(`/api/v1/admin/restaurants/${restaurantId}/settings`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        googleReviewUrl: 'https://maps.app.goo.gl/newreview123',
      });

    expect(res.status).toBe(200);
    expect(updateSpy).toHaveBeenCalledWith(
      restaurantId,
      expect.objectContaining({
        googleReviewUrl: 'https://maps.app.goo.gl/newreview123',
        reviewsEnabled: true,
      }),
    );
  });

  it('PUT /api/v1/admin/restaurants/:id/settings updates adminLayout between pill and sidebar and records audit state', async () => {
    vi.spyOn(restaurantRepository, 'findById').mockResolvedValueOnce(mockRestaurantRecord);
    const updateSpy = vi.spyOn(restaurantRepository, 'update').mockResolvedValueOnce({
      ...mockRestaurantRecord,
      adminLayout: 'sidebar',
    });
    const auditSpy = vi.spyOn(auditService, 'record').mockResolvedValueOnce({} as any);

    const res = await request(app)
      .put(`/api/v1/admin/restaurants/${restaurantId}/settings`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ adminLayout: 'sidebar' });

    expect(res.status).toBe(200);
    expect(updateSpy).toHaveBeenCalledWith(restaurantId, { adminLayout: 'sidebar' });
    expect(res.body.restaurant.adminLayout).toBe('sidebar');
    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        beforeState: expect.objectContaining({ adminLayout: 'pill' }),
        afterState: expect.objectContaining({ adminLayout: 'sidebar' }),
      }),
    );
  });

  it('PUT /api/v1/admin/restaurants/:id/settings rejects invalid adminLayout value with 400/422', async () => {
    const res = await request(app)
      .put(`/api/v1/admin/restaurants/${restaurantId}/settings`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ adminLayout: 'drawer' });

    expect([400, 422]).toContain(res.status);
  });

  describe('POST /api/v1/admin/restaurants/:id/places-search', () => {
    it('returns guidance message and zero fake place IDs when no Google Places API key is configured', async () => {
      vi.spyOn(restaurantRepository, 'findById').mockResolvedValueOnce(mockRestaurantRecord);
      const originalKey = env.GOOGLE_PLACES_API_KEY;
      (env as Record<string, unknown>).GOOGLE_PLACES_API_KEY = undefined;

      try {
        const res = await request(app)
          .post(`/api/v1/admin/restaurants/${restaurantId}/places-search`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ query: 'The Bombay Canteen' });

        expect(res.status).toBe(200);
        expect(Array.isArray(res.body.results)).toBe(true);
        expect(res.body.hasApiKey).toBe(false);
        expect(res.body.message).toContain('Google Places API key is not configured');
      } finally {
        (env as Record<string, unknown>).GOOGLE_PLACES_API_KEY = originalKey;
      }
    });

    it('queries Google Places API when key is configured and returns candidates with review URLs', async () => {
      vi.spyOn(restaurantRepository, 'findById').mockResolvedValueOnce(mockRestaurantRecord);

      const res = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/places-search`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ query: 'The Bombay Canteen Mumbai' });

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.results)).toBe(true);
      expect(res.body.hasApiKey).toBe(true);
      expect(res.body.results.length).toBeLessThanOrEqual(5);
      if (res.body.results.length > 0) {
        expect(res.body.results[0].placeId).toMatch(/^ChIJ/);
        expect(res.body.results[0].reviewUrl).toContain(
          'https://search.google.com/local/writereview?placeid=',
        );
      }
    });

    it('returns direct place candidate when query is already a Place ID', async () => {
      vi.spyOn(restaurantRepository, 'findById').mockResolvedValueOnce(mockRestaurantRecord);

      const customPlaceId = 'ChIJN1t_tDeuEmsRUsoyG83frY4';
      const res = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/places-search`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ query: customPlaceId });

      expect(res.status).toBe(200);
      expect(res.body.results).toHaveLength(1);
      expect(res.body.results[0].placeId).toBe(customPlaceId);
      expect(res.body.results[0].reviewUrl).toBe(
        `https://search.google.com/local/writereview?placeid=${customPlaceId}`,
      );
    });

    it('extracts Place ID when query is a Google review URL containing placeid param', async () => {
      vi.spyOn(restaurantRepository, 'findById').mockResolvedValueOnce(mockRestaurantRecord);

      const customPlaceId = 'ChIJ8f8U8vPP5zsRD5e-z4w5VvE';
      const reviewUrlQuery = `https://search.google.com/local/writereview?placeid=${customPlaceId}`;
      const res = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/places-search`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ query: reviewUrlQuery });

      expect(res.status).toBe(200);
      expect(res.body.results).toHaveLength(1);
      expect(res.body.results[0].placeId).toBe(customPlaceId);
      expect(res.body.results[0].reviewUrl).toBe(
        `https://search.google.com/local/writereview?placeid=${customPlaceId}`,
      );
    });

    it('rejects empty query with 400 Bad Request', async () => {
      const res = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/places-search`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ query: ' ' });

      expect(res.status).toBe(400);
    });

    it('enforces multi-tenancy: admin cannot search places for other restaurant (403)', async () => {
      const otherRestaurantId = 'rest-9999';
      const res = await request(app)
        .post(`/api/v1/admin/restaurants/${otherRestaurantId}/places-search`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ query: 'The Bombay Canteen' });

      expect(res.status).toBe(403);
    });
  });
});
