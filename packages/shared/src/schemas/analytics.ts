import { z } from 'zod';
import type { PlanModuleKey } from './billing.js';

export const ANALYTICS_EXPORT_TYPES = ['tips', 'orders', 'dishes'] as const;
export const AnalyticsExportTypeSchema = z.enum(ANALYTICS_EXPORT_TYPES);
export type AnalyticsExportType = z.infer<typeof AnalyticsExportTypeSchema>;

export interface AnalyticsDateRange {
  startDate: string;
  endDate: string;
}

export interface AnalyticsMetricSummary {
  scans: number;
  staffViews: number;
  tipsInitiatedCount: number;
  tipsInitiatedVolumeInr: number;
  reviewTaps: number;
}

export interface OrderingAnalyticsSummary {
  totalOrders: number;
  cancelledOrdersCount: number;
  paidOrdersCount: number;
  unpaidOrdersCount: number;
  dineInOrdersCount: number;
  takeawayOrdersCount: number;
  grossSalesPaise: number;
  paidSalesPaise: number;
  taxTotalPaise: number;
  averageOrderValuePaise: number;
}

export interface KitchenPrepSlaMetrics {
  measuredOrdersCount: number;
  avgPrepMinutes: number | null;
  p95PrepMinutes: number | null;
  warnThresholdMinutes: number;
  criticalThresholdMinutes: number;
  withinWarnCount: number;
  warnCount: number;
  criticalBreachCount: number;
  slaCompliancePercent: number | null;
}

export interface TopDishLeaderboardItem {
  menuItemId: string | null;
  itemName: string;
  dietaryType: string;
  quantitySold: number;
  orderCount: number;
  revenuePaise: number;
}

export interface OrderToTipConversionMetrics {
  dineInOrdersCount: number;
  sameDayTableMatchedTipsCount: number;
  dineInTipConversionPercent: number;
  overallOrderToTipPercent: number;
  scansToOrderConversionPercent: number | null;
}

export interface AnalyticsDailyTimelinePoint {
  date: string; // YYYY-MM-DD in local restaurant timezone
  scans: number;
  staffViews: number;
  tipsInitiatedCount: number;
  tipsInitiatedVolumeInr: number;
  reviewTaps: number;
  ordersCount?: number;
  salesVolumePaise?: number;
  paidSalesPaise?: number;
}

export interface StaffLeaderboardItem {
  staffId: string;
  displayName: string;
  roleLabel: string;
  tipsInitiatedCount: number;
  tipsInitiatedVolumeInr: number;
  averageTipInr: number;
}

export interface AnalyticsResponseDTO {
  dateRange: AnalyticsDateRange;
  enabledModules?: PlanModuleKey[];
  metrics: AnalyticsMetricSummary;
  orderingSummary?: OrderingAnalyticsSummary;
  kitchenSla?: KitchenPrepSlaMetrics;
  topDishes?: TopDishLeaderboardItem[];
  conversionInsights?: OrderToTipConversionMetrics;
  dailyTimeline: AnalyticsDailyTimelinePoint[];
  staffBreakdown: StaffLeaderboardItem[];
}
