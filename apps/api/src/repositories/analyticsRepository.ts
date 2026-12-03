import { eq, and, gte, lte, desc, isNull } from 'drizzle-orm';
import {
  PLAN_MODULE_KEYS,
  type AnalyticsDailyTimelinePoint,
  type AnalyticsDateRange,
  type AnalyticsMetricSummary,
  type AnalyticsResponseDTO,
  type KitchenPrepSlaMetrics,
  type OrderToTipConversionMetrics,
  type OrderingAnalyticsSummary,
  type PlanModuleKey,
  type StaffLeaderboardItem,
  type TopDishLeaderboardItem,
} from '@tiptable/shared';
import { db, type Database } from '../db/index.js';
import { withTenantContext } from '../db/rls.js';
import {
  orderItems,
  orders,
  pageEvents,
  reviewTaps,
  staff,
  tables,
  tipIntents,
} from '../db/schema/index.js';
import { env } from '../config/env.js';
import { formatDateInTimeZone } from '../utils/timezone.js';

export type { AnalyticsDateRange, AnalyticsMetricSummary as MetricSummary };
export type DailyDataPoint = AnalyticsDailyTimelinePoint;
export type StaffBreakdownItem = StaffLeaderboardItem;
export type AnalyticsResponse = AnalyticsResponseDTO;

export interface TipIntentExportRow {
  id: string;
  createdAt: string;
  staffName: string;
  roleLabel: string;
  amountInr: number;
  status: string;
  tableNumber: string;
}

export interface OrderAnalyticsExportRow {
  orderNumber: string;
  createdAtLocal: string;
  tableNumber: string;
  orderType: string;
  placedBy: string;
  status: string;
  paymentStatus: string;
  subtotalInr: string;
  taxInr: string;
  totalInr: string;
  prepMinutes: string;
}

export interface TopDishExportRow {
  itemName: string;
  dietaryType: string;
  quantitySold: number;
  orderCount: number;
  revenueInr: string;
}

export interface AnalyticsQueryOptions {
  enabledModules?: readonly PlanModuleKey[];
  kdsWarnMinutes?: number;
  kdsCriticalMinutes?: number;
}

interface RawOrderItemRow {
  orderId: string;
  orderStatus: string;
  menuItemId: string | null;
  itemName: string;
  dietaryType: string;
  quantity: number;
  lineTotalPaise: number;
  kitchenStatus: string;
}

function aggregateTopDishes(rows: readonly RawOrderItemRow[]): TopDishLeaderboardItem[] {
  const dishMap = new Map<
    string,
    {
      menuItemId: string | null;
      itemName: string;
      dietaryType: string;
      quantitySold: number;
      revenuePaise: number;
      orderIds: Set<string>;
    }
  >();

  for (const item of rows) {
    if (item.orderStatus === 'cancelled' || item.kitchenStatus === 'cancelled') continue;
    const key = item.menuItemId ?? item.itemName;
    let entry = dishMap.get(key);
    if (!entry) {
      entry = {
        menuItemId: item.menuItemId,
        itemName: item.itemName,
        dietaryType: item.dietaryType,
        quantitySold: 0,
        revenuePaise: 0,
        orderIds: new Set<string>(),
      };
      dishMap.set(key, entry);
    }
    entry.quantitySold += item.quantity;
    entry.revenuePaise += item.lineTotalPaise;
    entry.orderIds.add(item.orderId);
  }

  return Array.from(dishMap.values())
    .map((entry) => ({
      menuItemId: entry.menuItemId,
      itemName: entry.itemName,
      dietaryType: entry.dietaryType,
      quantitySold: entry.quantitySold,
      orderCount: entry.orderIds.size,
      revenuePaise: entry.revenuePaise,
    }))
    .sort((a, b) => b.revenuePaise - a.revenuePaise || b.quantitySold - a.quantitySold);
}

export class AnalyticsRepository {
  constructor(private readonly database: Database = db) {}

  private runTenant<T>(restaurantId: string, fn: (executor: Database) => Promise<T>): Promise<T> {
    return this.database !== db ? fn(this.database) : withTenantContext(restaurantId, fn);
  }

  /**
   * Retrieves module-aware aggregated analytics for a restaurant within a local-timezone date window.
   */
  async getAnalytics(
    restaurantId: string,
    startDate: Date,
    endDate: Date,
    timeZone: string = env.APP_TIMEZONE,
    options: AnalyticsQueryOptions = {},
  ): Promise<AnalyticsResponse> {
    const activeModules: PlanModuleKey[] = options.enabledModules
      ? [...options.enabledModules]
      : [...PLAN_MODULE_KEYS];
    const includeTipping = activeModules.includes('tipping');
    const includeReviews = activeModules.includes('reviews');
    const includeOrdering = activeModules.includes('ordering');
    const warnThreshold = options.kdsWarnMinutes ?? env.KDS_WARN_MINUTES;
    const criticalThreshold = options.kdsCriticalMinutes ?? env.KDS_CRITICAL_MINUTES;

    const { eventRows, intentRows, reviewRows, activeStaffRows, orderRows, orderItemRows } =
      await this.runTenant(restaurantId, async (executor) => {
        // 1. Fetch Page Events (Scans & Staff Views)
        const events = await executor
          .select({
            eventType: pageEvents.eventType,
            createdAt: pageEvents.createdAt,
          })
          .from(pageEvents)
          .where(
            and(
              eq(pageEvents.restaurantId, restaurantId),
              gte(pageEvents.createdAt, startDate),
              lte(pageEvents.createdAt, endDate),
            ),
          );

        // 2. Fetch Tip Intents (only when Tipping is enabled)
        const intents = includeTipping
          ? await executor
              .select({
                id: tipIntents.id,
                tableId: tipIntents.tableId,
                amountInr: tipIntents.amountInr,
                createdAt: tipIntents.createdAt,
                staffId: tipIntents.staffId,
                displayName: staff.displayName,
                roleLabel: staff.roleLabel,
              })
              .from(tipIntents)
              .innerJoin(staff, eq(tipIntents.staffId, staff.id))
              .where(
                and(
                  eq(tipIntents.restaurantId, restaurantId),
                  gte(tipIntents.createdAt, startDate),
                  lte(tipIntents.createdAt, endDate),
                ),
              )
          : [];

        // 3. Fetch Google Review Taps (only when Reviews is enabled)
        const reviews = includeReviews
          ? await executor
              .select({
                createdAt: reviewTaps.createdAt,
              })
              .from(reviewTaps)
              .where(
                and(
                  eq(reviewTaps.restaurantId, restaurantId),
                  gte(reviewTaps.createdAt, startDate),
                  lte(reviewTaps.createdAt, endDate),
                ),
              )
          : [];

        // 4. Fetch all active staff for leaderboard baseline
        const staffRows = includeTipping
          ? await executor
              .select({
                id: staff.id,
                displayName: staff.displayName,
                roleLabel: staff.roleLabel,
              })
              .from(staff)
              .where(
                and(
                  eq(staff.restaurantId, restaurantId),
                  eq(staff.isActive, true),
                  isNull(staff.deletedAt),
                ),
              )
          : [];

        // 5. Fetch Orders (when Ordering Suite is enabled)
        const fetchedOrders = includeOrdering
          ? await executor
              .select({
                id: orders.id,
                tableId: orders.tableId,
                orderType: orders.orderType,
                status: orders.status,
                paymentStatus: orders.paymentStatus,
                taxPaise: orders.taxPaise,
                totalPaise: orders.totalPaise,
                confirmedAt: orders.confirmedAt,
                preparingAt: orders.preparingAt,
                readyAt: orders.readyAt,
                createdAt: orders.createdAt,
              })
              .from(orders)
              .where(
                and(
                  eq(orders.restaurantId, restaurantId),
                  gte(orders.createdAt, startDate),
                  lte(orders.createdAt, endDate),
                ),
              )
          : [];

        // 6. Fetch Order Items joined with Orders for top-selling dish leaderboard
        const fetchedOrderItems = includeOrdering
          ? await executor
              .select({
                orderId: orderItems.orderId,
                orderStatus: orders.status,
                menuItemId: orderItems.menuItemId,
                itemName: orderItems.itemName,
                dietaryType: orderItems.dietaryType,
                quantity: orderItems.quantity,
                lineTotalPaise: orderItems.lineTotalPaise,
                kitchenStatus: orderItems.kitchenStatus,
              })
              .from(orderItems)
              .innerJoin(orders, eq(orderItems.orderId, orders.id))
              .where(
                and(
                  eq(orderItems.restaurantId, restaurantId),
                  eq(orders.restaurantId, restaurantId),
                  gte(orders.createdAt, startDate),
                  lte(orders.createdAt, endDate),
                ),
              )
          : [];

        return {
          eventRows: events,
          intentRows: intents,
          reviewRows: reviews,
          activeStaffRows: staffRows,
          orderRows: fetchedOrders,
          orderItemRows: fetchedOrderItems,
        };
      });

    // Core KPI aggregates
    let scans = 0;
    let staffViews = 0;
    const dailyMap = new Map<string, DailyDataPoint>();

    const getDailyBucket = (dateStr: string): DailyDataPoint => {
      let bucket = dailyMap.get(dateStr);
      if (!bucket) {
        bucket = {
          date: dateStr,
          scans: 0,
          staffViews: 0,
          tipsInitiatedCount: 0,
          tipsInitiatedVolumeInr: 0,
          reviewTaps: 0,
          ...(includeOrdering ? { ordersCount: 0, salesVolumePaise: 0, paidSalesPaise: 0 } : {}),
        };
        dailyMap.set(dateStr, bucket);
      }
      return bucket;
    };

    for (const ev of eventRows) {
      const day = formatDateInTimeZone(ev.createdAt, timeZone);
      const bucket = getDailyBucket(day);
      if (ev.eventType === 'qr_scan') {
        scans++;
        bucket.scans++;
      } else if (includeTipping && ev.eventType === 'staff_view') {
        staffViews++;
        bucket.staffViews++;
      }
    }

    // Populate tip intents & staff leaderboard
    let tipsInitiatedCount = 0;
    let tipsInitiatedVolumeInr = 0;
    const staffMap = new Map<
      string,
      {
        staffId: string;
        displayName: string;
        roleLabel: string;
        count: number;
        volume: number;
      }
    >();

    for (const s of activeStaffRows) {
      staffMap.set(s.id, {
        staffId: s.id,
        displayName: s.displayName,
        roleLabel: s.roleLabel || 'Server',
        count: 0,
        volume: 0,
      });
    }

    for (const intent of intentRows) {
      tipsInitiatedCount++;
      tipsInitiatedVolumeInr += intent.amountInr;

      const day = formatDateInTimeZone(intent.createdAt, timeZone);
      const bucket = getDailyBucket(day);
      bucket.tipsInitiatedCount++;
      bucket.tipsInitiatedVolumeInr += intent.amountInr;

      let staffEntry = staffMap.get(intent.staffId);
      if (!staffEntry) {
        staffEntry = {
          staffId: intent.staffId,
          displayName: intent.displayName,
          roleLabel: intent.roleLabel || 'Server',
          count: 0,
          volume: 0,
        };
        staffMap.set(intent.staffId, staffEntry);
      }
      staffEntry.count++;
      staffEntry.volume += intent.amountInr;
    }

    // Populate review taps
    const reviewTapsCount = reviewRows.length;
    for (const rev of reviewRows) {
      const day = formatDateInTimeZone(rev.createdAt, timeZone);
      const bucket = getDailyBucket(day);
      bucket.reviewTaps++;
    }

    // Ordering revenue, SLA, top dishes, and conversion aggregations
    let orderingSummary: OrderingAnalyticsSummary | undefined;
    let kitchenSla: KitchenPrepSlaMetrics | undefined;
    let topDishes: TopDishLeaderboardItem[] | undefined;
    let conversionInsights: OrderToTipConversionMetrics | undefined;

    if (includeOrdering) {
      let totalOrders = 0;
      let cancelledOrdersCount = 0;
      let paidOrdersCount = 0;
      let unpaidOrdersCount = 0;
      let dineInOrdersCount = 0;
      let takeawayOrdersCount = 0;
      let grossSalesPaise = 0;
      let paidSalesPaise = 0;
      let taxTotalPaise = 0;

      const dineInTableDayKeys = new Set<string>();
      const prepDurationsMin: number[] = [];
      let withinWarnCount = 0;
      let warnCount = 0;
      let criticalBreachCount = 0;

      for (const order of orderRows) {
        if (order.status === 'cancelled') {
          cancelledOrdersCount++;
          continue;
        }

        totalOrders++;
        grossSalesPaise += order.totalPaise;
        taxTotalPaise += order.taxPaise;

        if (order.paymentStatus === 'paid') {
          paidOrdersCount++;
          paidSalesPaise += order.totalPaise;
        } else {
          unpaidOrdersCount++;
        }

        const day = formatDateInTimeZone(order.createdAt, timeZone);
        const bucket = getDailyBucket(day);
        bucket.ordersCount = (bucket.ordersCount ?? 0) + 1;
        bucket.salesVolumePaise = (bucket.salesVolumePaise ?? 0) + order.totalPaise;
        if (order.paymentStatus === 'paid') {
          bucket.paidSalesPaise = (bucket.paidSalesPaise ?? 0) + order.totalPaise;
        }

        if (order.orderType === 'dine_in') {
          dineInOrdersCount++;
          if (order.tableId) {
            dineInTableDayKeys.add(`${day}:${order.tableId}`);
          }
        } else {
          takeawayOrdersCount++;
        }

        if (order.readyAt) {
          const anchor = order.preparingAt ?? order.confirmedAt ?? order.createdAt;
          const prepMins = Math.max(0, (order.readyAt.getTime() - anchor.getTime()) / 60_000);
          prepDurationsMin.push(prepMins);
          if (prepMins <= warnThreshold) {
            withinWarnCount++;
          } else if (prepMins <= criticalThreshold) {
            warnCount++;
          } else {
            criticalBreachCount++;
          }
        }
      }

      orderingSummary = {
        totalOrders,
        cancelledOrdersCount,
        paidOrdersCount,
        unpaidOrdersCount,
        dineInOrdersCount,
        takeawayOrdersCount,
        grossSalesPaise,
        paidSalesPaise,
        taxTotalPaise,
        averageOrderValuePaise: totalOrders > 0 ? Math.round(grossSalesPaise / totalOrders) : 0,
      };

      const measuredCount = prepDurationsMin.length;
      prepDurationsMin.sort((a, b) => a - b);
      const avgPrepMinutes =
        measuredCount > 0
          ? Math.round((prepDurationsMin.reduce((a, b) => a + b, 0) / measuredCount) * 10) / 10
          : null;
      const p95Index =
        measuredCount > 0 ? Math.min(measuredCount - 1, Math.ceil(0.95 * measuredCount) - 1) : -1;
      const p95PrepMinutes =
        p95Index >= 0 ? Math.round(prepDurationsMin[p95Index]! * 10) / 10 : null;

      kitchenSla = {
        measuredOrdersCount: measuredCount,
        avgPrepMinutes,
        p95PrepMinutes,
        warnThresholdMinutes: warnThreshold,
        criticalThresholdMinutes: criticalThreshold,
        withinWarnCount,
        warnCount,
        criticalBreachCount,
        slaCompliancePercent:
          measuredCount > 0 ? Math.round((withinWarnCount / measuredCount) * 1000) / 10 : null,
      };

      // Top-selling dishes aggregation
      topDishes = aggregateTopDishes(orderItemRows).slice(0, 10);

      // Order-to-Tip conversion insights (same local day + table match)
      let sameDayTableMatchedTipsCount = 0;
      if (includeTipping) {
        for (const intent of intentRows) {
          if (!intent.tableId) continue;
          const intentDay = formatDateInTimeZone(intent.createdAt, timeZone);
          if (dineInTableDayKeys.has(`${intentDay}:${intent.tableId}`)) {
            sameDayTableMatchedTipsCount++;
          }
        }
      }

      conversionInsights = {
        dineInOrdersCount,
        sameDayTableMatchedTipsCount,
        dineInTipConversionPercent:
          dineInOrdersCount > 0
            ? Math.min(
                100,
                Math.round((sameDayTableMatchedTipsCount / dineInOrdersCount) * 1000) / 10,
              )
            : 0,
        overallOrderToTipPercent:
          totalOrders > 0 && includeTipping
            ? Math.min(100, Math.round((tipsInitiatedCount / totalOrders) * 1000) / 10)
            : 0,
        scansToOrderConversionPercent:
          scans > 0 ? Math.min(100, Math.round((totalOrders / scans) * 1000) / 10) : null,
      };
    }

    const dailyTimeline = Array.from(dailyMap.values()).sort((a, b) =>
      a.date.localeCompare(b.date),
    );

    const staffBreakdown: StaffLeaderboardItem[] = Array.from(staffMap.values())
      .map((item) => ({
        staffId: item.staffId,
        displayName: item.displayName,
        roleLabel: item.roleLabel,
        tipsInitiatedCount: item.count,
        tipsInitiatedVolumeInr: item.volume,
        averageTipInr: item.count > 0 ? Math.round(item.volume / item.count) : 0,
      }))
      .sort((a, b) => b.tipsInitiatedVolumeInr - a.tipsInitiatedVolumeInr);

    return {
      dateRange: {
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
      },
      enabledModules: activeModules,
      metrics: {
        scans,
        staffViews,
        tipsInitiatedCount,
        tipsInitiatedVolumeInr,
        reviewTaps: reviewTapsCount,
      },
      ...(orderingSummary ? { orderingSummary } : {}),
      ...(kitchenSla ? { kitchenSla } : {}),
      ...(topDishes ? { topDishes } : {}),
      ...(conversionInsights ? { conversionInsights } : {}),
      dailyTimeline,
      staffBreakdown,
    };
  }

  /**
   * Retrieves raw tip intent records joined with staff and table details for RFC 4180 CSV export.
   */
  async getTipIntentsForExport(
    restaurantId: string,
    startDate: Date,
    endDate: Date,
  ): Promise<TipIntentExportRow[]> {
    const rows = await this.runTenant(restaurantId, (executor) =>
      executor
        .select({
          id: tipIntents.id,
          createdAt: tipIntents.createdAt,
          amountInr: tipIntents.amountInr,
          status: tipIntents.status,
          staffName: staff.displayName,
          roleLabel: staff.roleLabel,
          tableNumber: tables.tableNumber,
        })
        .from(tipIntents)
        .innerJoin(staff, eq(tipIntents.staffId, staff.id))
        .leftJoin(tables, eq(tipIntents.tableId, tables.id))
        .where(
          and(
            eq(tipIntents.restaurantId, restaurantId),
            gte(tipIntents.createdAt, startDate),
            lte(tipIntents.createdAt, endDate),
          ),
        )
        .orderBy(desc(tipIntents.createdAt)),
    );

    return rows.map((r) => ({
      id: r.id,
      createdAt: r.createdAt.toISOString(),
      staffName: r.staffName,
      roleLabel: r.roleLabel || 'Server',
      amountInr: r.amountInr,
      status: r.status,
      tableNumber: r.tableNumber ?? 'General',
    }));
  }

  /**
   * Retrieves food order ledger rows with GST totals and prep turnaround for CSV export.
   */
  async getOrdersForExport(
    restaurantId: string,
    startDate: Date,
    endDate: Date,
    timeZone: string = env.APP_TIMEZONE,
  ): Promise<OrderAnalyticsExportRow[]> {
    const rows = await this.runTenant(restaurantId, (executor) =>
      executor
        .select({
          orderNumber: orders.orderNumber,
          createdAt: orders.createdAt,
          tableNumber: tables.tableNumber,
          orderType: orders.orderType,
          placedBy: orders.placedBy,
          status: orders.status,
          paymentStatus: orders.paymentStatus,
          subtotalPaise: orders.subtotalPaise,
          taxPaise: orders.taxPaise,
          totalPaise: orders.totalPaise,
          confirmedAt: orders.confirmedAt,
          preparingAt: orders.preparingAt,
          readyAt: orders.readyAt,
        })
        .from(orders)
        .leftJoin(tables, eq(orders.tableId, tables.id))
        .where(
          and(
            eq(orders.restaurantId, restaurantId),
            gte(orders.createdAt, startDate),
            lte(orders.createdAt, endDate),
          ),
        )
        .orderBy(desc(orders.createdAt)),
    );

    return rows.map((r) => {
      let prepMinutes = '';
      if (r.readyAt && r.status !== 'cancelled') {
        const anchor = r.preparingAt ?? r.confirmedAt ?? r.createdAt;
        prepMinutes = String(
          Math.max(0, Math.round((r.readyAt.getTime() - anchor.getTime()) / 60_000)),
        );
      }
      return {
        orderNumber: r.orderNumber,
        createdAtLocal: `${formatDateInTimeZone(r.createdAt, timeZone)} (${r.createdAt.toISOString()})`,
        tableNumber: r.tableNumber ?? 'Takeaway',
        orderType: r.orderType,
        placedBy: r.placedBy,
        status: r.status,
        paymentStatus: r.paymentStatus,
        subtotalInr: (r.subtotalPaise / 100).toFixed(2),
        taxInr: (r.taxPaise / 100).toFixed(2),
        totalInr: (r.totalPaise / 100).toFixed(2),
        prepMinutes,
      };
    });
  }

  /**
   * Retrieves top-selling dish totals for RFC 4180 CSV export.
   */
  async getTopDishesForExport(
    restaurantId: string,
    startDate: Date,
    endDate: Date,
  ): Promise<TopDishExportRow[]> {
    const rows = await this.runTenant(restaurantId, (executor) =>
      executor
        .select({
          orderId: orderItems.orderId,
          orderStatus: orders.status,
          menuItemId: orderItems.menuItemId,
          itemName: orderItems.itemName,
          dietaryType: orderItems.dietaryType,
          quantity: orderItems.quantity,
          lineTotalPaise: orderItems.lineTotalPaise,
          kitchenStatus: orderItems.kitchenStatus,
        })
        .from(orderItems)
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .where(
          and(
            eq(orderItems.restaurantId, restaurantId),
            eq(orders.restaurantId, restaurantId),
            gte(orders.createdAt, startDate),
            lte(orders.createdAt, endDate),
          ),
        ),
    );

    return aggregateTopDishes(rows).map((entry) => ({
      itemName: entry.itemName,
      dietaryType: entry.dietaryType,
      quantitySold: entry.quantitySold,
      orderCount: entry.orderCount,
      revenueInr: (entry.revenuePaise / 100).toFixed(2),
    }));
  }
}

export const analyticsRepository = new AnalyticsRepository();
