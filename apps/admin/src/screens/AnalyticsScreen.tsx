import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  QrCodeIcon,
  UserGroupIcon,
  SentIcon,
  StarIcon,
  Download01Icon,
  Calendar01Icon,
  AlertCircleIcon,
  Clock01Icon,
  Restaurant01Icon,
  ReceiptDollarIcon,
  Tag01Icon,
} from '@hugeicons/core-free-icons';
import {
  DIETARY_TYPE_METADATA,
  formatPaiseInr,
  type AnalyticsExportType,
  type DietaryType,
} from '@tiptable/shared';
import { SlideUp, StaggerList, FadeIn, Badge } from '@tiptable/ui';
import { motion } from 'framer-motion';
import { DateRangePickerDropdown } from '../components/motion/date-range-picker.js';
import { MotionButton } from '../components/motion/button.js';
import { useAuth } from '../context/AuthContext.js';
import { resolveAdminModules } from '../lib/modules.js';
import { api } from '../services/api.js';

type DateFilterType = 'today' | '7d' | '30d' | 'custom';

export const AnalyticsScreen: React.FC = () => {
  const { user, restaurant } = useAuth();
  const [filterType, setFilterType] = useState<DateFilterType>('30d');
  const [customStart, setCustomStart] = useState<string>('');
  const [customEnd, setCustomEnd] = useState<string>('');
  const [exportingType, setExportingType] = useState<AnalyticsExportType | 'default' | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const isExporting = exportingType !== null;

  const formatLocalYmd = (d: Date): string => {
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };

  // Compute today's local calendar date (YYYY-MM-DD) dynamically so midnight rollover updates immediately
  const now = new Date();
  const todayStr = formatLocalYmd(now);
  const clientTimeZone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
    } catch {
      return undefined;
    }
  }, []);

  // Compute startDate & endDate strings based on active filter
  const getDateRange = () => {
    if (filterType === 'today') {
      return { startDate: todayStr, endDate: todayStr };
    }
    if (filterType === '7d') {
      const past = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
      return {
        startDate: formatLocalYmd(past),
        endDate: todayStr,
      };
    }
    if (filterType === '30d') {
      const past = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 30);
      return {
        startDate: formatLocalYmd(past),
        endDate: todayStr,
      };
    }
    // Custom: ensure dates cannot be later than today
    const safeStart = customStart && customStart > todayStr ? todayStr : customStart;
    const safeEnd = customEnd && customEnd > todayStr ? todayStr : customEnd;
    return {
      startDate: safeStart || undefined,
      endDate: safeEnd || undefined,
    };
  };

  const activeRange = getDateRange();

  // Incomplete custom range check (e.g., only start or only end is selected)
  const isCustomIncomplete =
    filterType === 'custom' && Boolean((customStart && !customEnd) || (!customStart && customEnd));

  const {
    data: analytics,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: [
      'admin-analytics',
      restaurant?.id,
      filterType,
      customStart,
      customEnd,
      todayStr,
      clientTimeZone,
    ],
    queryFn: () => {
      if (!restaurant?.id) throw new Error('Restaurant not selected');
      const params: { startDate?: string; endDate?: string } = {};
      if (activeRange.startDate) params.startDate = activeRange.startDate;
      if (activeRange.endDate) params.endDate = activeRange.endDate;
      return api.getAnalytics(restaurant.id, params);
    },
    enabled: Boolean(restaurant?.id) && !isCustomIncomplete,
  });

  const { tippingAllowed, reviewsAllowed, orderingAllowed } = resolveAdminModules({
    subscriptionModules: analytics?.enabledModules,
    restaurantModules: restaurant?.enabledModules,
    userModules: user?.enabledModules,
  });

  const getDietaryMeta = (dietaryType: string) =>
    Object.prototype.hasOwnProperty.call(DIETARY_TYPE_METADATA, dietaryType)
      ? DIETARY_TYPE_METADATA[dietaryType as DietaryType]
      : null;

  const handleExportCsv = async (reportType?: AnalyticsExportType) => {
    if (!restaurant?.id || isCustomIncomplete) return;
    try {
      setExportingType(reportType ?? 'default');
      setExportError(null);
      const params: {
        startDate?: string;
        endDate?: string;
        type?: AnalyticsExportType;
      } = {};
      if (activeRange.startDate) params.startDate = activeRange.startDate;
      if (activeRange.endDate) params.endDate = activeRange.endDate;
      if (reportType) params.type = reportType;
      await api.downloadAnalyticsCsv(restaurant.id, params);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Failed to export CSV report');
    } finally {
      setExportingType(null);
    }
  };

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* Header & Controls */}
      <SlideUp>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
          <div>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif tracking-tight text-stone-900 dark:text-stone-100 font-normal leading-[1.08] text-left">
              analytics & telemetry
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm text-stone-500 dark:text-stone-400 font-sans tracking-tight">
              {orderingAllowed && tippingAllowed
                ? 'Unified revenue, food sales, kitchen prep SLA, diner scans, reviews, and tips initiated.'
                : orderingAllowed
                  ? 'Track food sales volume, kitchen prep SLA, top-selling dishes, and diner QR scans.'
                  : 'Track diner QR scans, waitstaff interactions, Google review taps, and tips initiated.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <MotionButton
              variant="outline"
              size="sm"
              onClick={() => handleExportCsv()}
              disabled={isExporting || isLoading}
              className="px-3.5 py-2"
              aria-label="Export Analytics CSV"
            >
              <HugeiconsIcon
                icon={Download01Icon}
                className="w-4 h-4 text-stone-600 dark:text-stone-300"
              />
              <span>{exportingType === 'default' ? 'Exporting...' : 'Export CSV'}</span>
            </MotionButton>
            {orderingAllowed && (
              <>
                <MotionButton
                  variant="outline"
                  size="sm"
                  onClick={() => handleExportCsv('orders')}
                  disabled={isExporting || isLoading}
                  className="px-3 py-2"
                  aria-label="Export Orders CSV"
                >
                  <HugeiconsIcon
                    icon={ReceiptDollarIcon}
                    className="w-3.5 h-3.5 text-stone-600 dark:text-stone-300"
                  />
                  <span>
                    {exportingType === 'orders' ? 'Exporting Orders...' : 'Export Orders CSV'}
                  </span>
                </MotionButton>
                <MotionButton
                  variant="outline"
                  size="sm"
                  onClick={() => handleExportCsv('dishes')}
                  disabled={isExporting || isLoading}
                  className="px-3 py-2"
                  aria-label="Export Dishes CSV"
                >
                  <HugeiconsIcon
                    icon={Restaurant01Icon}
                    className="w-3.5 h-3.5 text-stone-600 dark:text-stone-300"
                  />
                  <span>
                    {exportingType === 'dishes' ? 'Exporting Dishes...' : 'Export Dishes CSV'}
                  </span>
                </MotionButton>
              </>
            )}
          </div>
        </div>
      </SlideUp>

      {/* Date Range Selector Pills with beUI motion sliding pill */}
      <SlideUp delay={50}>
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-3 sm:gap-4 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs p-3.5 rounded-2xl border border-stone-200/70 dark:border-stone-800 shadow-2xs min-w-0">
          <motion.div
            layoutRoot
            className="flex flex-wrap items-center gap-1.5 min-w-0 w-full sm:w-auto"
          >
            <span className="text-xs font-medium text-stone-400 dark:text-stone-500 uppercase tracking-wider mr-1.5 flex items-center gap-1 select-none shrink-0">
              <HugeiconsIcon icon={Calendar01Icon} className="w-3.5 h-3.5" />
              Period:
            </span>
            {(
              [
                { id: 'today', label: 'Today' },
                { id: '7d', label: 'Last 7 Days' },
                { id: '30d', label: 'Last 30 Days' },
                { id: 'custom', label: 'Custom' },
              ] as const
            ).map((opt) => {
              const isSelected = filterType === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setFilterType(opt.id)}
                  className={`relative px-3 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition-colors cursor-pointer select-none outline-none focus:outline-none ${
                    isSelected
                      ? 'text-stone-50 dark:text-stone-950'
                      : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 hover:bg-stone-100/70 dark:hover:bg-stone-800/70'
                  }`}
                >
                  {isSelected && (
                    <motion.span
                      layoutId="analytics-period-active-pill"
                      className="absolute inset-0 bg-stone-900 dark:bg-[#FFE862] rounded-xl shadow-2xs -z-0"
                      transition={{
                        type: 'spring',
                        stiffness: 245,
                        damping: 36,
                        mass: 1.2,
                      }}
                    />
                  )}
                  <span className="relative z-10 transition-colors duration-150">{opt.label}</span>
                </button>
              );
            })}
          </motion.div>

          {filterType === 'custom' && (
            <SlideUp delay={20} className="w-full sm:w-auto">
              <DateRangePickerDropdown
                value={
                  customStart
                    ? customEnd
                      ? { from: customStart, to: customEnd }
                      : { from: customStart }
                    : null
                }
                max={todayStr}
                onValueChange={(range) => {
                  const from =
                    range?.from && range.from > todayStr ? todayStr : (range?.from ?? '');
                  const to = range?.to && range.to > todayStr ? todayStr : (range?.to ?? '');
                  setCustomStart(from);
                  setCustomEnd(to);
                }}
                placeholder="Select date range"
                showSummary={true}
                triggerClassName="w-full sm:w-auto justify-between text-xs h-8 px-2.5 rounded-xl border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 hover:bg-stone-50 dark:hover:bg-stone-700"
                calendarClassName="rounded-2xl border-stone-200/80 dark:border-stone-800 shadow-lg bg-white dark:bg-stone-900"
              />
            </SlideUp>
          )}
        </div>
      </SlideUp>

      {exportError && (
        <FadeIn>
          <div className="p-3.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-900 rounded-2xl text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2 shadow-2xs">
            <HugeiconsIcon icon={AlertCircleIcon} className="w-4 h-4 text-rose-500 shrink-0" />
            <span>{exportError}</span>
          </div>
        </FadeIn>
      )}

      {/* Incomplete Custom Date Range Guidance State */}
      {isCustomIncomplete && (
        <SlideUp>
          <div className="p-12 text-center bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs border border-stone-200/70 dark:border-stone-800 rounded-2xl shadow-2xs">
            <div className="w-10 h-10 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/70 dark:border-amber-900/80 flex items-center justify-center text-amber-700 dark:text-amber-400 mx-auto mb-3 shadow-2xs">
              <HugeiconsIcon icon={Calendar01Icon} className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <p className="text-base font-medium text-stone-900 dark:text-stone-100 font-serif">
              {customStart && !customEnd
                ? 'Please select an end date'
                : 'Please select a start date'}
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 max-w-sm mx-auto">
              {customStart && !customEnd
                ? `Start date selected (${customStart}). Choose an end date in the calendar to load analytics.`
                : `End date selected (${customEnd}). Choose a start date in the calendar to load analytics.`}
            </p>
          </div>
        </SlideUp>
      )}

      {/* Loading State */}
      {!isCustomIncomplete && isLoading && (
        <div className="p-16 text-center text-stone-400 dark:text-stone-500 text-sm flex flex-col items-center justify-center">
          <div className="w-6 h-6 border-2 border-stone-900 dark:border-stone-200 border-t-transparent rounded-full animate-spin mb-2" />
          <span>Loading analytics metrics...</span>
        </div>
      )}

      {/* Error State */}
      {!isCustomIncomplete && isError && (
        <div className="p-8 text-center bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs border border-rose-200/80 dark:border-rose-900 rounded-2xl shadow-2xs">
          <p className="text-sm font-medium text-rose-700 dark:text-rose-400">
            Failed to load analytics data.
          </p>
          <MotionButton variant="outline" size="sm" onClick={() => refetch()} className="mt-4">
            Retry
          </MotionButton>
        </div>
      )}

      {/* Metrics Grid */}
      {!isCustomIncomplete && analytics && (
        <>
          <StaggerList className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Total Scans */}
            <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs p-5 shadow-2xs hover:shadow-xs hover:border-stone-300/80 dark:hover:border-stone-700 transition-all duration-200 flex flex-col justify-between h-full min-h-[128px]">
              <div className="flex items-center justify-between mb-4">
                <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                  Total Scans
                </span>
                <div className="w-8 h-8 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300 shadow-2xs">
                  <HugeiconsIcon icon={QrCodeIcon} className="w-4 h-4" strokeWidth={1.5} />
                </div>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100 tracking-tight font-sans">
                  {analytics.metrics.scans.toLocaleString('en-IN')}
                </span>
                <Badge variant="neutral">Placard Scans</Badge>
              </div>
            </div>

            {/* Staff Views (when Tipping is enabled) */}
            {tippingAllowed && (
              <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs p-5 shadow-2xs hover:shadow-xs hover:border-stone-300/80 dark:hover:border-stone-700 transition-all duration-200 flex flex-col justify-between h-full min-h-[128px]">
                <div className="flex items-center justify-between mb-4">
                  <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                    Staff Page Views
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300 shadow-2xs">
                    <HugeiconsIcon icon={UserGroupIcon} className="w-4 h-4" strokeWidth={1.5} />
                  </div>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100 tracking-tight font-sans">
                    {analytics.metrics.staffViews.toLocaleString('en-IN')}
                  </span>
                  <Badge variant="neutral">Diner Visits</Badge>
                </div>
              </div>
            )}

            {/* Tips Initiated (Invariant: Never "Tips received") */}
            {tippingAllowed && (
              <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs p-5 shadow-2xs hover:shadow-xs hover:border-stone-300/80 dark:hover:border-stone-700 transition-all duration-200 flex flex-col justify-between h-full min-h-[128px]">
                <div className="flex items-center justify-between mb-4">
                  <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                    Tips Initiated
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300 shadow-2xs">
                    <HugeiconsIcon icon={SentIcon} className="w-4 h-4" strokeWidth={1.5} />
                  </div>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100 tracking-tight font-sans">
                    {analytics.metrics.tipsInitiatedCount.toLocaleString('en-IN')}
                  </span>
                  <Badge variant="success">
                    ₹{analytics.metrics.tipsInitiatedVolumeInr.toLocaleString('en-IN')} initiated
                  </Badge>
                </div>
              </div>
            )}

            {/* Google Review Taps (when Reviews is enabled) */}
            {reviewsAllowed && (
              <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs p-5 shadow-2xs hover:shadow-xs hover:border-stone-300/80 dark:hover:border-stone-700 transition-all duration-200 flex flex-col justify-between h-full min-h-[128px]">
                <div className="flex items-center justify-between mb-4">
                  <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                    Review Taps
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300 shadow-2xs">
                    <HugeiconsIcon icon={StarIcon} className="w-4 h-4" strokeWidth={1.5} />
                  </div>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100 tracking-tight font-sans">
                    {analytics.metrics.reviewTaps.toLocaleString('en-IN')}
                  </span>
                  <Badge variant="warning">Google Direct</Badge>
                </div>
              </div>
            )}
          </StaggerList>

          {orderingAllowed && !tippingAllowed && (
            <SlideUp delay={80}>
              <div className="p-4 bg-stone-100/70 dark:bg-stone-900/80 border border-stone-200/80 dark:border-stone-800 rounded-2xl text-xs text-stone-600 dark:text-stone-300 flex items-center justify-between gap-3">
                <span>
                  <strong className="text-stone-900 dark:text-stone-100">
                    Ordering Plan Telemetry:{' '}
                  </strong>
                  Real-time active order volume, menu availability, and stock alerts are summarized
                  on Overview; tipster metrics are hidden because Direct UPI Tipping is not enabled
                  on this plan.
                </span>
              </div>
            </SlideUp>
          )}

          {/* Ordering Sales & Kitchen SLA KPI Cards */}
          {orderingAllowed && analytics.orderingSummary && (
            <StaggerList className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Gross Food Sales */}
              <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs p-5 shadow-2xs hover:shadow-xs hover:border-stone-300/80 dark:hover:border-stone-700 transition-all duration-200 flex flex-col justify-between h-full min-h-[128px]">
                <div className="flex items-center justify-between mb-4">
                  <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                    Gross Food Sales
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300 shadow-2xs">
                    <HugeiconsIcon icon={ReceiptDollarIcon} className="w-4 h-4" strokeWidth={1.5} />
                  </div>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100 tracking-tight font-sans">
                    {formatPaiseInr(analytics.orderingSummary.grossSalesPaise)}
                  </span>
                  <Badge variant="neutral">
                    {analytics.orderingSummary.totalOrders.toLocaleString('en-IN')} orders
                  </Badge>
                </div>
              </div>

              {/* Paid Settled Sales */}
              <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs p-5 shadow-2xs hover:shadow-xs hover:border-stone-300/80 dark:hover:border-stone-700 transition-all duration-200 flex flex-col justify-between h-full min-h-[128px]">
                <div className="flex items-center justify-between mb-4">
                  <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                    Paid Settled Sales
                  </span>
                  <div className="w-8 h-8 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300 shadow-2xs">
                    <HugeiconsIcon icon={Tag01Icon} className="w-4 h-4" strokeWidth={1.5} />
                  </div>
                </div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100 tracking-tight font-sans">
                    {formatPaiseInr(analytics.orderingSummary.paidSalesPaise)}
                  </span>
                  <Badge variant="success">
                    AOV {formatPaiseInr(analytics.orderingSummary.averageOrderValuePaise)}
                  </Badge>
                </div>
              </div>

              {/* Kitchen Avg Prep SLA */}
              {analytics.kitchenSla && (
                <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs p-5 shadow-2xs hover:shadow-xs hover:border-stone-300/80 dark:hover:border-stone-700 transition-all duration-200 flex flex-col justify-between h-full min-h-[128px]">
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                      Kitchen Avg Prep SLA
                    </span>
                    <div className="w-8 h-8 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300 shadow-2xs">
                      <HugeiconsIcon icon={Clock01Icon} className="w-4 h-4" strokeWidth={1.5} />
                    </div>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100 tracking-tight font-sans">
                      {analytics.kitchenSla.avgPrepMinutes !== null
                        ? `${analytics.kitchenSla.avgPrepMinutes} min`
                        : '—'}
                    </span>
                    <Badge
                      variant={analytics.kitchenSla.criticalBreachCount > 0 ? 'warning' : 'success'}
                    >
                      {analytics.kitchenSla.slaCompliancePercent !== null
                        ? `${analytics.kitchenSla.slaCompliancePercent}% on-time`
                        : 'No prep data'}
                    </Badge>
                  </div>
                </div>
              )}

              {/* Order-to-Tip Conversion or Unpaid/Cancelled Summary */}
              {tippingAllowed && analytics.conversionInsights ? (
                <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs p-5 shadow-2xs hover:shadow-xs hover:border-stone-300/80 dark:hover:border-stone-700 transition-all duration-200 flex flex-col justify-between h-full min-h-[128px]">
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                      Order-to-Tip Conversion
                    </span>
                    <div className="w-8 h-8 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300 shadow-2xs">
                      <HugeiconsIcon icon={SentIcon} className="w-4 h-4" strokeWidth={1.5} />
                    </div>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100 tracking-tight font-sans">
                      {analytics.conversionInsights.dineInTipConversionPercent}%
                    </span>
                    <Badge variant="neutral">
                      {analytics.conversionInsights.sameDayTableMatchedTipsCount}/
                      {analytics.conversionInsights.dineInOrdersCount} dine-in
                    </Badge>
                  </div>
                </div>
              ) : (
                <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs p-5 shadow-2xs hover:shadow-xs hover:border-stone-300/80 dark:hover:border-stone-700 transition-all duration-200 flex flex-col justify-between h-full min-h-[128px]">
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                      Unpaid & Cancelled
                    </span>
                    <div className="w-8 h-8 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300 shadow-2xs">
                      <HugeiconsIcon
                        icon={Restaurant01Icon}
                        className="w-4 h-4"
                        strokeWidth={1.5}
                      />
                    </div>
                  </div>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100 tracking-tight font-sans">
                      {analytics.orderingSummary.unpaidOrdersCount.toLocaleString('en-IN')}
                    </span>
                    <Badge variant="warning">
                      {analytics.orderingSummary.cancelledOrdersCount} cancelled
                    </Badge>
                  </div>
                </div>
              )}
            </StaggerList>
          )}

          {/* Kitchen SLA, Channel Split & Conversion Insights */}
          {orderingAllowed &&
            analytics.orderingSummary &&
            (analytics.kitchenSla || (tippingAllowed && analytics.conversionInsights)) && (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {analytics.kitchenSla && (
                  <SlideUp delay={90}>
                    <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs shadow-2xs p-6 h-full flex flex-col justify-between gap-5">
                      <div>
                        <div className="flex items-center justify-between gap-3">
                          <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                            kitchen prep SLA & channel mix
                          </h2>
                          <Badge variant="neutral">
                            {analytics.kitchenSla.measuredOrdersCount} measured
                          </Badge>
                        </div>
                        <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                          Ticket prep cycle times ({analytics.kitchenSla.warnThresholdMinutes}m warn
                          / {analytics.kitchenSla.criticalThresholdMinutes}m critical) and
                          fulfillment split.
                        </p>
                      </div>

                      <div className="grid grid-cols-3 gap-3 text-xs">
                        <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/60 dark:border-emerald-900/60">
                          <div className="text-emerald-700 dark:text-emerald-300 font-medium">
                            On-Time (≤{analytics.kitchenSla.warnThresholdMinutes}m)
                          </div>
                          <div className="mt-1 text-lg font-semibold text-stone-900 dark:text-stone-100">
                            {analytics.kitchenSla.withinWarnCount}
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-900/60">
                          <div className="text-amber-700 dark:text-amber-300 font-medium">
                            Warn ({analytics.kitchenSla.warnThresholdMinutes}–
                            {analytics.kitchenSla.criticalThresholdMinutes}m)
                          </div>
                          <div className="mt-1 text-lg font-semibold text-stone-900 dark:text-stone-100">
                            {analytics.kitchenSla.warnCount}
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/60 dark:border-rose-900/60">
                          <div className="text-rose-700 dark:text-rose-300 font-medium">
                            Critical (&gt;{analytics.kitchenSla.criticalThresholdMinutes}m)
                          </div>
                          <div className="mt-1 text-lg font-semibold text-stone-900 dark:text-stone-100">
                            {analytics.kitchenSla.criticalBreachCount}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-stone-100 dark:border-stone-800 text-xs text-stone-600 dark:text-stone-400">
                        <span>
                          P95 Prep:{' '}
                          <strong className="text-stone-900 dark:text-stone-100">
                            {analytics.kitchenSla.p95PrepMinutes !== null
                              ? `${analytics.kitchenSla.p95PrepMinutes} min`
                              : '—'}
                          </strong>
                        </span>
                        <span>
                          Dine-in{' '}
                          <strong className="text-stone-900 dark:text-stone-100">
                            {analytics.orderingSummary.dineInOrdersCount}
                          </strong>{' '}
                          · Takeaway{' '}
                          <strong className="text-stone-900 dark:text-stone-100">
                            {analytics.orderingSummary.takeawayOrdersCount}
                          </strong>
                        </span>
                        <span>
                          Tax / GST:{' '}
                          <strong className="text-stone-900 dark:text-stone-100">
                            {formatPaiseInr(analytics.orderingSummary.taxTotalPaise)}
                          </strong>
                        </span>
                      </div>
                    </div>
                  </SlideUp>
                )}

                {tippingAllowed && analytics.conversionInsights && (
                  <SlideUp delay={95}>
                    <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs shadow-2xs p-6 h-full flex flex-col justify-between gap-5">
                      <div>
                        <div className="flex items-center justify-between gap-3">
                          <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                            order-to-tip conversion funnel
                          </h2>
                          <Badge variant="success">
                            {analytics.conversionInsights.sameDayTableMatchedTipsCount} matched
                          </Badge>
                        </div>
                        <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                          Same-day dine-in table orders matched against diner UPI tip intents
                          initiated.
                        </p>
                      </div>

                      <div className="grid grid-cols-3 gap-3 text-xs">
                        <div className="p-3 rounded-xl bg-stone-50/80 dark:bg-stone-800/60 border border-stone-200/60 dark:border-stone-700/60">
                          <div className="text-stone-500 dark:text-stone-400 font-medium">
                            Scan → Order
                          </div>
                          <div className="mt-1 text-lg font-semibold text-stone-900 dark:text-stone-100">
                            {analytics.conversionInsights.scansToOrderConversionPercent !== null
                              ? `${analytics.conversionInsights.scansToOrderConversionPercent}%`
                              : '—'}
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-stone-50/80 dark:bg-stone-800/60 border border-stone-200/60 dark:border-stone-700/60">
                          <div className="text-stone-500 dark:text-stone-400 font-medium">
                            Dine-In → Tip Link
                          </div>
                          <div className="mt-1 text-lg font-semibold text-stone-900 dark:text-stone-100">
                            {analytics.conversionInsights.dineInTipConversionPercent}%
                          </div>
                        </div>
                        <div className="p-3 rounded-xl bg-stone-50/80 dark:bg-stone-800/60 border border-stone-200/60 dark:border-stone-700/60">
                          <div className="text-stone-500 dark:text-stone-400 font-medium">
                            Overall Order → Tip
                          </div>
                          <div className="mt-1 text-lg font-semibold text-stone-900 dark:text-stone-100">
                            {analytics.conversionInsights.overallOrderToTipPercent}%
                          </div>
                        </div>
                      </div>

                      <div className="pt-3 border-t border-stone-100 dark:border-stone-800 text-[11px] text-stone-500 dark:text-stone-400">
                        {analytics.conversionInsights.sameDayTableMatchedTipsCount} tips initiated
                        correlated across {analytics.conversionInsights.dineInOrdersCount} active
                        dine-in table orders in the selected range.
                      </div>
                    </div>
                  </SlideUp>
                )}
              </div>
            )}

          {/* Top-Selling Dishes Leaderboard */}
          {orderingAllowed && analytics.topDishes && (
            <SlideUp delay={98}>
              <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs shadow-2xs overflow-hidden">
                <div className="p-6 border-b border-stone-100 dark:border-stone-800 flex items-center justify-between gap-4">
                  <div>
                    <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                      top-selling dishes leaderboard
                    </h2>
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                      Highest-grossing non-cancelled menu items ranked by food revenue and units
                      sold.
                    </p>
                  </div>
                  <div className="w-8 h-8 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300 shrink-0">
                    <HugeiconsIcon icon={Restaurant01Icon} className="w-4 h-4" strokeWidth={1.5} />
                  </div>
                </div>

                {analytics.topDishes.length === 0 ? (
                  <div className="p-10 text-center text-xs text-stone-400 dark:text-stone-500">
                    No dish sales recorded in this period.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead className="bg-stone-50/60 dark:bg-stone-800/80 text-stone-500 dark:text-stone-400 border-b border-stone-100 dark:border-stone-800 font-semibold uppercase tracking-wider text-[10px]">
                        <tr>
                          <th className="py-3.5 px-6">Dish</th>
                          <th className="py-3.5 px-6">Dietary</th>
                          <th className="py-3.5 px-6 text-right">Units Sold</th>
                          <th className="py-3.5 px-6 text-right">Orders</th>
                          <th className="py-3.5 px-6 text-right">Revenue</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                        {analytics.topDishes.map((dish, idx) => {
                          const dietaryMeta = getDietaryMeta(dish.dietaryType);
                          return (
                            <tr
                              key={dish.menuItemId ?? `${dish.itemName}-${idx}`}
                              className="hover:bg-stone-50/60 dark:hover:bg-stone-800/40 transition-colors"
                            >
                              <td className="py-3.5 px-6 font-medium text-stone-900 dark:text-stone-100">
                                <span className="inline-flex items-center gap-2">
                                  <span className="text-[11px] font-mono text-stone-400 dark:text-stone-500">
                                    #{idx + 1}
                                  </span>
                                  <span>{dish.itemName}</span>
                                </span>
                              </td>
                              <td className="py-3.5 px-6 text-stone-500 dark:text-stone-400">
                                <span className="inline-flex items-center gap-1.5">
                                  {dietaryMeta && (
                                    <span
                                      className={`w-2 h-2 rounded-full ${dietaryMeta.dotColorClass}`}
                                    />
                                  )}
                                  <span>{dietaryMeta?.shortLabel ?? dish.dietaryType}</span>
                                </span>
                              </td>
                              <td className="py-3.5 px-6 text-right font-medium text-stone-900 dark:text-stone-100">
                                {dish.quantitySold.toLocaleString('en-IN')}
                              </td>
                              <td className="py-3.5 px-6 text-right text-stone-600 dark:text-stone-400">
                                {dish.orderCount.toLocaleString('en-IN')}
                              </td>
                              <td className="py-3.5 px-6 text-right font-semibold text-stone-950 dark:text-white">
                                {formatPaiseInr(dish.revenuePaise)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </SlideUp>
          )}

          {/* Daily Activity Timeline */}
          <SlideUp delay={100}>
            <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs shadow-2xs p-6">
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight mb-1">
                daily telemetry breakdown
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mb-5">
                Activity trends across days in the selected period.
              </p>

              {analytics.dailyTimeline.length === 0 ? (
                <p className="text-xs text-stone-400 dark:text-stone-500 py-6 text-center">
                  No telemetry recorded in this date range.
                </p>
              ) : (
                <div className="divide-y divide-stone-100 dark:divide-stone-800 max-h-64 overflow-y-auto">
                  {analytics.dailyTimeline.map((day) => (
                    <div
                      key={day.date}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-4 text-xs text-stone-600 dark:text-stone-400 hover:bg-stone-50/70 dark:hover:bg-stone-800/50 px-2.5 rounded-xl transition-colors"
                    >
                      <span className="font-mono font-medium text-stone-900 dark:text-stone-100 shrink-0">
                        {day.date}
                      </span>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 sm:gap-6">
                        <span>
                          <strong className="text-stone-900 dark:text-stone-100">
                            {day.scans}
                          </strong>{' '}
                          scans
                        </span>
                        {orderingAllowed && typeof day.ordersCount === 'number' && (
                          <span>
                            <strong className="text-stone-900 dark:text-stone-100">
                              {day.ordersCount}
                            </strong>{' '}
                            orders ({formatPaiseInr(day.salesVolumePaise ?? 0)} gross,{' '}
                            {formatPaiseInr(day.paidSalesPaise ?? 0)} settled)
                          </span>
                        )}
                        {tippingAllowed && (
                          <>
                            <span>
                              <strong className="text-stone-900 dark:text-stone-100">
                                {day.staffViews}
                              </strong>{' '}
                              staff views
                            </span>
                            <span>
                              <strong className="text-stone-950 dark:text-white font-semibold">
                                {day.tipsInitiatedCount}
                              </strong>{' '}
                              tips initiated (₹{day.tipsInitiatedVolumeInr.toLocaleString('en-IN')})
                            </span>
                          </>
                        )}
                        {reviewsAllowed && (
                          <span>
                            <strong className="text-amber-700 dark:text-amber-400">
                              {day.reviewTaps}
                            </strong>{' '}
                            reviews
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </SlideUp>

          {/* Waitstaff Performance Breakdown Table */}
          {tippingAllowed && (
            <>
              <SlideUp delay={150}>
                <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs shadow-2xs overflow-hidden">
                  <div className="p-6 border-b border-stone-100 dark:border-stone-800">
                    <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                      waitstaff tips initiated performance
                    </h2>
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                      Ranked waiter tipping activity initiated through customer table scans.
                    </p>
                  </div>

                  {analytics.staffBreakdown.length === 0 ? (
                    <div className="p-12 text-center text-xs text-stone-400 dark:text-stone-500">
                      No staff tipping activity recorded in this period.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs border-collapse">
                        <thead className="bg-stone-50/60 dark:bg-stone-800/80 text-stone-500 dark:text-stone-400 border-b border-stone-100 dark:border-stone-800 font-semibold uppercase tracking-wider text-[10px]">
                          <tr>
                            <th className="py-3.5 px-6">Waitstaff Member</th>
                            <th className="py-3.5 px-6">Role</th>
                            <th className="py-3.5 px-6 text-right">Tips Initiated</th>
                            <th className="py-3.5 px-6 text-right">Volume Initiated</th>
                            <th className="py-3.5 px-6 text-right">Avg. Tip Amount</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                          {analytics.staffBreakdown.map((s, idx) => (
                            <tr
                              key={s.staffId}
                              className="hover:bg-stone-50/60 dark:hover:bg-stone-800/40 transition-colors"
                            >
                              <td className="py-3.5 px-6 font-medium text-stone-900 dark:text-stone-100">
                                <span className="inline-flex items-center gap-2">
                                  <span className="text-[11px] font-mono text-stone-400 dark:text-stone-500">
                                    #{idx + 1}
                                  </span>
                                  <span>{s.displayName}</span>
                                </span>
                              </td>
                              <td className="py-3.5 px-6 text-stone-500 dark:text-stone-400">
                                {s.roleLabel}
                              </td>
                              <td className="py-3.5 px-6 text-right font-medium text-stone-900 dark:text-stone-100">
                                {s.tipsInitiatedCount}
                              </td>
                              <td className="py-3.5 px-6 text-right font-semibold text-stone-950 dark:text-white">
                                ₹{s.tipsInitiatedVolumeInr.toLocaleString('en-IN')}
                              </td>
                              <td className="py-3.5 px-6 text-right text-stone-600 dark:text-stone-400">
                                ₹{s.averageTipInr.toLocaleString('en-IN')}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </SlideUp>

              {/* Legal / Non-Custodial Compliance Notice */}
              <SlideUp delay={200}>
                <div className="p-4 bg-stone-50/70 dark:bg-stone-900/70 border border-stone-200/70 dark:border-stone-800 rounded-2xl text-xs text-stone-500 dark:text-stone-400 flex items-start gap-3 shadow-2xs">
                  <HugeiconsIcon
                    icon={AlertCircleIcon}
                    className="w-4 h-4 text-stone-400 dark:text-stone-500 shrink-0 mt-0.5"
                  />
                  <div className="leading-relaxed">
                    <strong className="text-stone-800 dark:text-stone-200">
                      Direct Non-Custodial UPI Invariant:{' '}
                    </strong>
                    All tip numbers represent payment intents initiated by diners directly to staff
                    UPI VPAs using deep links. glup never holds, intercepts, or settles customer
                    funds.
                  </div>
                </div>
              </SlideUp>
            </>
          )}
        </>
      )}
    </div>
  );
};
