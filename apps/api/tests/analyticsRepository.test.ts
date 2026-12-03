import { describe, it, expect, vi } from 'vitest';
import { AnalyticsRepository } from '../src/repositories/analyticsRepository.js';
import type { Database } from '../src/db/index.js';

function createSequentialSelectDb(selectQueue: unknown[][]) {
  const queue = [...selectQueue];
  const mockDb = {
    select: vi.fn().mockImplementation(() => {
      const nextRows = queue.shift() ?? [];
      const builder = {
        from: vi.fn().mockReturnThis(),
        innerJoin: vi.fn().mockReturnThis(),
        leftJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockImplementation(() => ({
          orderBy: vi.fn().mockResolvedValue(nextRows),
          then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(resolve(nextRows)),
        })),
      };
      return builder;
    }),
  } as unknown as Database;

  return mockDb;
}

describe('M11-T03 AnalyticsRepository Aggregation Pipelines', () => {
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const table1Id = '22222222-2222-2222-2222-222222222222';
  const startDate = new Date('2026-11-27T18:30:00.000Z'); // 2026-11-28 00:00 IST
  const endDate = new Date('2026-11-28T18:29:59.999Z'); // 2026-11-28 23:59:59 IST

  it('computes module-aware sales revenue, Kitchen Prep SLA, top dishes, and order-to-tip conversion under APP_TIMEZONE boundaries', async () => {
    // 2026-11-27T19:00:00Z is 2026-11-28 00:30:00 IST -> must bucket into '2026-11-28'
    const lateNightIstOrderTime = new Date('2026-11-27T19:00:00.000Z');
    const order1ReadyTime = new Date(lateNightIstOrderTime.getTime() + 10 * 60_000); // 10 mins (within 12m warn)
    const order2StartTime = new Date('2026-11-28T08:00:00.000Z');
    const order2ReadyTime = new Date(order2StartTime.getTime() + 24 * 60_000); // 24 mins (> 20m critical)

    const mockDb = createSequentialSelectDb([
      // 1. pageEvents
      [
        { eventType: 'qr_scan', createdAt: lateNightIstOrderTime },
        { eventType: 'qr_scan', createdAt: order2StartTime },
        { eventType: 'staff_view', createdAt: lateNightIstOrderTime },
      ],
      // 2. tipIntents
      [
        {
          id: 'tip-1',
          tableId: table1Id,
          amountInr: 150,
          createdAt: lateNightIstOrderTime,
          staffId: 'stf-1',
          displayName: 'Aarav',
          roleLabel: 'Captain',
        },
      ],
      // 3. reviewTaps
      [{ createdAt: order2StartTime }],
      // 4. activeStaffRows
      [{ id: 'stf-1', displayName: 'Aarav', roleLabel: 'Captain' }],
      // 5. orders
      [
        {
          id: 'ord-1',
          tableId: table1Id,
          orderType: 'dine_in',
          status: 'ready',
          paymentStatus: 'paid',
          taxPaise: 2500,
          totalPaise: 52500,
          confirmedAt: lateNightIstOrderTime,
          preparingAt: lateNightIstOrderTime,
          readyAt: order1ReadyTime,
          createdAt: lateNightIstOrderTime,
        },
        {
          id: 'ord-2',
          tableId: null,
          orderType: 'takeaway',
          status: 'served',
          paymentStatus: 'unpaid',
          taxPaise: 1000,
          totalPaise: 21000,
          confirmedAt: order2StartTime,
          preparingAt: order2StartTime,
          readyAt: order2ReadyTime,
          createdAt: order2StartTime,
        },
        {
          id: 'ord-3',
          tableId: table1Id,
          orderType: 'dine_in',
          status: 'cancelled',
          paymentStatus: 'unpaid',
          taxPaise: 500,
          totalPaise: 10500,
          confirmedAt: null,
          preparingAt: null,
          readyAt: null,
          createdAt: order2StartTime,
        },
      ],
      // 6. orderItems joined with orders
      [
        {
          orderId: 'ord-1',
          orderStatus: 'ready',
          menuItemId: 'dish-1',
          itemName: 'Butter Chicken',
          dietaryType: 'non_veg',
          quantity: 2,
          lineTotalPaise: 50000,
          kitchenStatus: 'ready',
        },
        {
          orderId: 'ord-2',
          orderStatus: 'served',
          menuItemId: 'dish-2',
          itemName: 'Garlic Naan',
          dietaryType: 'veg',
          quantity: 4,
          lineTotalPaise: 20000,
          kitchenStatus: 'served',
        },
        {
          orderId: 'ord-3',
          orderStatus: 'cancelled',
          menuItemId: 'dish-1',
          itemName: 'Butter Chicken',
          dietaryType: 'non_veg',
          quantity: 1,
          lineTotalPaise: 25000,
          kitchenStatus: 'cancelled',
        },
      ],
    ]);

    const repo = new AnalyticsRepository(mockDb);
    const result = await repo.getAnalytics(restaurantId, startDate, endDate, 'Asia/Kolkata', {
      enabledModules: ['tipping', 'reviews', 'ordering'],
      kdsWarnMinutes: 12,
      kdsCriticalMinutes: 20,
    });

    expect(result.orderingSummary).toEqual({
      totalOrders: 2,
      cancelledOrdersCount: 1,
      paidOrdersCount: 1,
      unpaidOrdersCount: 1,
      dineInOrdersCount: 1,
      takeawayOrdersCount: 1,
      grossSalesPaise: 73500,
      paidSalesPaise: 52500,
      taxTotalPaise: 3500,
      averageOrderValuePaise: 36750,
    });

    expect(result.kitchenSla).toEqual({
      measuredOrdersCount: 2,
      avgPrepMinutes: 17,
      p95PrepMinutes: 24,
      warnThresholdMinutes: 12,
      criticalThresholdMinutes: 20,
      withinWarnCount: 1,
      warnCount: 0,
      criticalBreachCount: 1,
      slaCompliancePercent: 50,
    });

    expect(result.topDishes).toEqual([
      {
        menuItemId: 'dish-1',
        itemName: 'Butter Chicken',
        dietaryType: 'non_veg',
        quantitySold: 2,
        orderCount: 1,
        revenuePaise: 50000,
      },
      {
        menuItemId: 'dish-2',
        itemName: 'Garlic Naan',
        dietaryType: 'veg',
        quantitySold: 4,
        orderCount: 1,
        revenuePaise: 20000,
      },
    ]);

    expect(result.conversionInsights).toEqual({
      dineInOrdersCount: 1,
      sameDayTableMatchedTipsCount: 1,
      dineInTipConversionPercent: 100,
      overallOrderToTipPercent: 50,
      scansToOrderConversionPercent: 100,
    });

    expect(result.dailyTimeline).toHaveLength(1);
    expect(result.dailyTimeline[0]).toMatchObject({
      date: '2026-11-28',
      scans: 2,
      ordersCount: 2,
      salesVolumePaise: 73500,
      paidSalesPaise: 52500,
    });
  });

  it('skips querying disabled modules cleanly when only ordering is contracted', async () => {
    const mockDb = createSequentialSelectDb([
      // 1. pageEvents
      [{ eventType: 'qr_scan', createdAt: new Date('2026-11-28T10:00:00.000Z') }],
      // 2. orders (skips tipIntents, reviewTaps, staff)
      [],
      // 3. orderItems
      [],
    ]);

    const repo = new AnalyticsRepository(mockDb);
    const result = await repo.getAnalytics(restaurantId, startDate, endDate, 'Asia/Kolkata', {
      enabledModules: ['ordering'],
    });

    expect((mockDb.select as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(3);
    expect(result.enabledModules).toEqual(['ordering']);
    expect(result.metrics.tipsInitiatedCount).toBe(0);
    expect(result.metrics.reviewTaps).toBe(0);
    expect(result.orderingSummary?.totalOrders).toBe(0);
  });
});
