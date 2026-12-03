import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { analyticsRepository } from '../src/repositories/analyticsRepository.js';
import { authService } from '../src/services/authService.js';
import { entitlementService } from '../src/services/entitlementService.js';

describe('Admin Analytics Routes', () => {
  const app = createApp();
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const otherRestaurantId = '22222222-2222-2222-2222-222222222222';
  const ownerUserId = '33333333-3333-3333-3333-333333333333';

  const ownerToken = authService.generateAccessToken({
    sub: ownerUserId,
    role: 'owner',
    realm: 'admin',
    restaurantId,
  });

  const mockAnalyticsData = {
    dateRange: {
      startDate: '2026-10-01T00:00:00.000Z',
      endDate: '2026-10-31T23:59:59.999Z',
    },
    enabledModules: ['tipping', 'reviews', 'ordering'] as ('tipping' | 'reviews' | 'ordering')[],
    metrics: {
      scans: 1420,
      staffViews: 980,
      tipsInitiatedCount: 430,
      tipsInitiatedVolumeInr: 34500,
      reviewTaps: 185,
    },
    orderingSummary: {
      totalOrders: 240,
      cancelledOrdersCount: 4,
      paidOrdersCount: 225,
      unpaidOrdersCount: 15,
      dineInOrdersCount: 200,
      takeawayOrdersCount: 40,
      grossSalesPaise: 18450000,
      paidSalesPaise: 17325000,
      taxTotalPaise: 878571,
      averageOrderValuePaise: 76875,
    },
    kitchenSla: {
      measuredOrdersCount: 230,
      avgPrepMinutes: 10.4,
      p95PrepMinutes: 18.2,
      warnThresholdMinutes: 12,
      criticalThresholdMinutes: 20,
      withinWarnCount: 205,
      warnCount: 20,
      criticalBreachCount: 5,
      slaCompliancePercent: 89.1,
    },
    topDishes: [
      {
        menuItemId: 'dish-1',
        itemName: 'Butter Chicken',
        dietaryType: 'non_veg',
        quantitySold: 120,
        orderCount: 95,
        revenuePaise: 5040000,
      },
    ],
    conversionInsights: {
      dineInOrdersCount: 200,
      sameDayTableMatchedTipsCount: 74,
      dineInTipConversionPercent: 37,
      overallOrderToTipPercent: 100,
      scansToOrderConversionPercent: 16.9,
    },
    dailyTimeline: [
      {
        date: '2026-10-01',
        scans: 45,
        staffViews: 30,
        tipsInitiatedCount: 14,
        tipsInitiatedVolumeInr: 1100,
        reviewTaps: 6,
        ordersCount: 12,
        salesVolumePaise: 960000,
        paidSalesPaise: 900000,
      },
    ],
    staffBreakdown: [
      {
        staffId: 'staff-1',
        displayName: 'Aarav Patel',
        roleLabel: 'Senior Captain',
        tipsInitiatedCount: 210,
        tipsInitiatedVolumeInr: 18500,
        averageTipInr: 88,
      },
    ],
  };

  const mockExportRows = [
    {
      id: 'intent-101',
      createdAt: '2026-10-01T12:00:00.000Z',
      staffName: 'Aarav Patel',
      roleLabel: 'Senior Captain',
      amountInr: 100,
      status: 'initiated',
      tableNumber: 'Table 4',
    },
    {
      id: 'intent-102',
      createdAt: '2026-10-01T13:30:00.000Z',
      staffName: 'Neha Sharma',
      roleLabel: 'Server, Outdoor',
      amountInr: 50,
      status: 'initiated',
      tableNumber: 'General',
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(entitlementService, 'getTenantEntitlements').mockResolvedValue([
      'tipping',
      'reviews',
      'ordering',
    ]);
  });

  it('GET /api/v1/admin/restaurants/:restaurantId/analytics returns aggregated analytics with ordering metrics', async () => {
    const repoSpy = vi
      .spyOn(analyticsRepository, 'getAnalytics')
      .mockResolvedValueOnce(mockAnalyticsData);

    const res = await request(app)
      .get(`/api/v1/admin/restaurants/${restaurantId}/analytics`)
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(repoSpy).toHaveBeenCalledWith(
      restaurantId,
      expect.any(Date),
      expect.any(Date),
      expect.any(String),
      { enabledModules: ['tipping', 'reviews', 'ordering'] },
    );
    expect(res.body.metrics.scans).toBe(1420);
    expect(res.body.metrics.tipsInitiatedCount).toBe(430);
    expect(res.body.orderingSummary.grossSalesPaise).toBe(18450000);
    expect(res.body.kitchenSla.slaCompliancePercent).toBe(89.1);
    expect(res.body.topDishes[0].itemName).toBe('Butter Chicken');
    expect(res.body.conversionInsights.dineInTipConversionPercent).toBe(37);
  });

  it('GET /api/v1/admin/restaurants/:restaurantId/analytics parses custom date filters', async () => {
    const spy = vi
      .spyOn(analyticsRepository, 'getAnalytics')
      .mockResolvedValueOnce(mockAnalyticsData);

    const res = await request(app)
      .get(
        `/api/v1/admin/restaurants/${restaurantId}/analytics?startDate=2026-10-01&endDate=2026-10-15&tz=UTC`,
      )
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(1);
    const [calledRestaurantId, calledStart, calledEnd, calledTimeZone] = spy.mock.calls[0]!;
    expect(calledRestaurantId).toBe(restaurantId);
    expect(calledStart.toISOString()).toContain('2026-10-01T00:00:00');
    expect(calledEnd.toISOString()).toContain('2026-10-15T23:59:59');
    expect(calledTimeZone).toBe('UTC');
  });

  it('GET /api/v1/admin/restaurants/:restaurantId/analytics uses 12:00 AM local timezone boundaries so post-midnight IST scans count under Today', async () => {
    const spy = vi
      .spyOn(analyticsRepository, 'getAnalytics')
      .mockResolvedValueOnce(mockAnalyticsData);

    const res = await request(app)
      .get(
        `/api/v1/admin/restaurants/${restaurantId}/analytics?startDate=2026-11-28&endDate=2026-11-28&tz=Asia/Kolkata`,
      )
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(spy).toHaveBeenCalledTimes(1);
    const [calledRestaurantId, calledStart, calledEnd, calledTimeZone] = spy.mock.calls[0]!;
    expect(calledRestaurantId).toBe(restaurantId);
    expect(calledStart.toISOString()).toBe('2026-11-27T18:30:00.000Z');
    expect(calledEnd.toISOString()).toBe('2026-11-28T18:29:59.999Z');
    expect(calledTimeZone).toBe('Asia/Kolkata');

    // A scan at 02:08 AM IST (2026-11-27T20:38:00.000Z) falls inside the IST Today window
    const afterMidnightIstScan = new Date('2026-11-27T20:38:00.000Z');
    expect(afterMidnightIstScan.getTime()).toBeGreaterThanOrEqual(calledStart.getTime());
    expect(afterMidnightIstScan.getTime()).toBeLessThanOrEqual(calledEnd.getTime());
  });

  it('GET /api/v1/admin/restaurants/:restaurantId/analytics rejects invalid date strings with 422', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/restaurants/${restaurantId}/analytics?startDate=not-a-valid-date`)
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(422);
    expect(res.body.title).toBe('Unprocessable Entity');
  });

  it('GET /api/v1/admin/restaurants/:restaurantId/analytics rejects when startDate > endDate with 422', async () => {
    const res = await request(app)
      .get(
        `/api/v1/admin/restaurants/${restaurantId}/analytics?startDate=2026-10-20&endDate=2026-10-10`,
      )
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(422);
    expect(res.body.detail).toContain('startDate cannot be after endDate');
  });

  it('enforces tenant boundary: returns 403 Forbidden on cross-tenant analytics access', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/restaurants/${otherRestaurantId}/analytics`)
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('FORBIDDEN');
  });

  it('requires authentication: returns 401 Unauthorized without token', async () => {
    const res = await request(app).get(`/api/v1/admin/restaurants/${restaurantId}/analytics`);

    expect(res.status).toBe(401);
  });

  it('GET /api/v1/admin/restaurants/:restaurantId/analytics/export streams RFC 4180 CSV for tips, orders, and dishes with module enforcement', async () => {
    vi.spyOn(analyticsRepository, 'getTipIntentsForExport').mockResolvedValueOnce(mockExportRows);

    const res = await request(app)
      .get(`/api/v1/admin/restaurants/${restaurantId}/analytics/export?startDate=2026-10-01`)
      .set('Authorization', `Bearer ${ownerToken}`);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.headers['content-disposition']).toContain('attachment; filename=');
    expect(res.text).toContain(
      'Tip Intent ID,Date (UTC),Staff Name,Role,Amount (INR),Status,Table Number',
    );
    expect(res.text).toContain(
      'intent-101,2026-10-01T12:00:00.000Z,Aarav Patel,Senior Captain,100,initiated,Table 4',
    );
    expect(res.text).toContain('"Server, Outdoor"');

    // Orders CSV export with formula injection sanitization
    vi.spyOn(analyticsRepository, 'getOrdersForExport').mockResolvedValueOnce([
      {
        orderNumber: 'ORD-501',
        createdAtLocal: '2026-10-01 (2026-10-01T18:00:00.000Z)',
        tableNumber: '=SUM(A1:A2)',
        orderType: 'dine_in',
        placedBy: 'diner',
        status: 'ready',
        paymentStatus: 'paid',
        subtotalInr: '400.00',
        taxInr: '20.00',
        totalInr: '420.00',
        prepMinutes: '11',
      },
    ]);
    const ordersCsvRes = await request(app)
      .get(
        `/api/v1/admin/restaurants/${restaurantId}/analytics/export?type=orders&startDate=2026-10-01`,
      )
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(ordersCsvRes.status).toBe(200);
    expect(ordersCsvRes.text).toContain(
      'Order Number,Date (Local TZ),Table,Order Type,Source,Status,Payment Status,Subtotal (INR),GST (INR),Total (INR),Prep Minutes',
    );
    expect(ordersCsvRes.text).toContain("'=SUM(A1:A2)");
    expect(ordersCsvRes.text).toContain('420.00');

    // Top Dishes CSV export
    vi.spyOn(analyticsRepository, 'getTopDishesForExport').mockResolvedValueOnce([
      {
        itemName: 'Paneer Tikka Masala',
        dietaryType: 'veg',
        quantitySold: 25,
        orderCount: 18,
        revenueInr: '8500.00',
      },
    ]);
    const dishesCsvRes = await request(app)
      .get(
        `/api/v1/admin/restaurants/${restaurantId}/analytics/export?type=dishes&startDate=2026-10-01`,
      )
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(dishesCsvRes.status).toBe(200);
    expect(dishesCsvRes.text).toContain('Dish Name,Dietary Type,Units Sold,Orders,Revenue (INR)');
    expect(dishesCsvRes.text).toContain('Paneer Tikka Masala,veg,25,18,8500.00');

    // Enforces 403 MODULE_NOT_INCLUDED if plan excludes ordering
    vi.spyOn(entitlementService, 'getTenantEntitlements').mockResolvedValueOnce([
      'tipping',
      'reviews',
    ]);
    const blockedRes = await request(app)
      .get(
        `/api/v1/admin/restaurants/${restaurantId}/analytics/export?type=orders&startDate=2026-10-01`,
      )
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body.code).toBe('MODULE_NOT_INCLUDED');
  });
});
