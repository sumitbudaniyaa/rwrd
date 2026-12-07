import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Alert01Icon,
  ArrowUpRight01Icon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  FireIcon,
  Invoice01Icon,
  PackageCheckIcon,
  RefreshIcon,
  Restaurant01Icon,
  Search01Icon,
} from '@hugeicons/core-free-icons';
import {
  computeOrderPaymentBalances,
  formatPaiseInr,
  type OrderDTO,
  type OrderStatus,
} from '@tiptable/shared';
import { Badge, SlideUp, StaggerList, useToast } from '@tiptable/ui';
import { adminEnv } from '../config/env.js';
import { ModuleLockedCard } from '../components/ModuleLockedCard.js';
import { OrderKotBillDrawer, type OrderDrawerTab } from '../components/OrderKotBillDrawer.js';
import { MotionButton } from '../components/motion/button.js';
import { useAuth } from '../context/AuthContext.js';
import { useRealtime } from '../context/RealtimeContext.js';
import { resolveAdminModules } from '../lib/modules.js';
import { api, ApiError } from '../services/api.js';

type OrderFilterTab = 'all' | 'active' | 'preparing' | 'ready' | 'served' | 'cancelled';
type PaymentFilter = 'all' | 'unpaid' | 'paid';
type TypeFilter = 'all' | 'dine_in' | 'takeaway';

function formatElapsedMinutes(
  createdAtIso: string,
  nowMs: number,
): { label: string; mins: number } {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(createdAtIso).getTime()) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return {
    label: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
    mins,
  };
}

function statusBadgeVariant(
  status: OrderStatus,
): 'neutral' | 'success' | 'warning' | 'danger' | 'accent' {
  if (status === 'ready') return 'accent';
  if (status === 'served') return 'success';
  if (status === 'preparing' || status === 'confirmed') return 'warning';
  if (status === 'cancelled') return 'danger';
  return 'neutral';
}

export const OrdersPage: React.FC = () => {
  const { user, restaurant } = useAuth();
  const { status: socketStatus } = useRealtime();
  const queryClient = useQueryClient();
  const toast = useToast();
  const restaurantId = user?.restaurantId || restaurant?.id || '';

  const { orderingAllowed } = resolveAdminModules({
    restaurantModules: restaurant?.enabledModules,
    userModules: user?.enabledModules,
  });

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [statusFilter, setStatusFilter] = useState<OrderFilterTab>('all');
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedOrderState, setSelectedOrderState] = useState<{
    order: OrderDTO;
    tab: OrderDrawerTab;
  } | null>(null);

  useEffect(() => {
    if (!orderingAllowed) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [orderingAllowed]);

  const {
    data: ordersData,
    isLoading,
    refetch,
    isFetching,
  } = useQuery({
    queryKey: ['admin-orders', restaurantId],
    queryFn: () => (restaurantId ? api.getOrders(restaurantId, { limit: 100 }) : Promise.reject()),
    enabled: Boolean(restaurantId) && orderingAllowed,
    staleTime: 10_000,
  });

  const markServedMutation = useMutation({
    mutationFn: (orderId: string) => api.updateOrderStatus(restaurantId, orderId, 'served'),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-orders', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['admin-overview-orders', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['admin-table-floor', restaurantId] });
      toast.success('Order Marked Served', `${res.order.orderNumber} completed.`);
    },
    onError: (err) => {
      toast.error(
        'Action Failed',
        err instanceof ApiError ? err.problem.detail : 'Unable to mark order served.',
      );
    },
  });

  const collectTakeawayMutation = useMutation({
    mutationFn: (orderId: string) => api.collectTakeawayOrder(restaurantId, orderId),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-orders', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['admin-overview-orders', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['admin-table-floor', restaurantId] });
      toast.success(
        'Takeaway Collected',
        `${res.order.tokenNumber || res.order.orderNumber} marked handed over.`,
      );
    },
    onError: (err) => {
      toast.error(
        'Collection Failed',
        err instanceof ApiError ? err.problem.detail : 'Unable to collect takeaway order.',
      );
    },
  });

  if (!orderingAllowed) {
    return (
      <ModuleLockedCard
        moduleKey="ordering"
        title="Complete Ordering Suite Required"
        description="Live Orders, Kitchen Telemetry, KOT printing, and counter billing oversight require the Complete Ordering Suite module on your glup plan."
      />
    );
  }

  const orders = ordersData?.orders ?? [];

  // Live Kitchen Telemetry metrics
  const activeOrders = orders.filter(
    (o) =>
      o.status === 'pending' ||
      o.status === 'confirmed' ||
      o.status === 'preparing' ||
      o.status === 'ready',
  );
  const waitingKitchenCount = orders.filter(
    (o) => o.status === 'pending' || o.status === 'confirmed',
  ).length;
  const preparingCount = orders.filter((o) => o.status === 'preparing').length;
  const readyCount = orders.filter((o) => o.status === 'ready').length;

  let slaWarnCount = 0;
  let slaCriticalCount = 0;
  for (const order of activeOrders) {
    if (order.status === 'ready') continue;
    const elapsedMins = formatElapsedMinutes(order.createdAt, nowMs).mins;
    if (elapsedMins >= adminEnv.VITE_KDS_CRITICAL_MINUTES) {
      slaCriticalCount += 1;
    } else if (elapsedMins >= adminEnv.VITE_KDS_WARN_MINUTES) {
      slaWarnCount += 1;
    }
  }

  const prepDurationsMin: number[] = [];
  for (const order of orders) {
    if (!order.readyAt) continue;
    const startMs = new Date(order.preparingAt || order.confirmedAt || order.createdAt).getTime();
    const readyMs = new Date(order.readyAt).getTime();
    if (Number.isFinite(startMs) && Number.isFinite(readyMs) && readyMs >= startMs) {
      prepDurationsMin.push((readyMs - startMs) / 60_000);
    }
  }
  const avgPrepMinutes =
    prepDurationsMin.length > 0
      ? Math.max(
          1,
          Math.round(prepDurationsMin.reduce((a, b) => a + b, 0) / prepDurationsMin.length),
        )
      : null;

  const unpaidCounterPaise = orders
    .filter((o) => o.status !== 'cancelled' && o.paymentStatus !== 'paid')
    .reduce((sum, o) => {
      const bal = computeOrderPaymentBalances(o.totalPaise, o.payments);
      return sum + (o.remainingPaise ?? bal.remainingPaise);
    }, 0);

  const filteredOrders = orders.filter((order) => {
    if (statusFilter === 'active') {
      if (
        order.status !== 'pending' &&
        order.status !== 'confirmed' &&
        order.status !== 'preparing' &&
        order.status !== 'ready'
      ) {
        return false;
      }
    } else if (statusFilter !== 'all' && order.status !== statusFilter) {
      return false;
    }

    if (paymentFilter === 'unpaid' && order.paymentStatus === 'paid') return false;
    if (paymentFilter === 'paid' && order.paymentStatus !== 'paid') return false;
    if (typeFilter !== 'all' && order.orderType !== typeFilter) return false;

    const q = searchQuery.toLowerCase().trim();
    if (q) {
      const hay = [
        order.orderNumber,
        order.tokenNumber ?? '',
        order.tableNumber ?? 'takeaway',
        order.guestName ?? '',
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }

    return true;
  });

  // Resolve latest snapshot from cache when an order drawer is open
  const drawerOrder = selectedOrderState
    ? (orders.find((o) => o.id === selectedOrderState.order.id) ?? selectedOrderState.order)
    : null;

  return (
    <div className="space-y-7 max-w-6xl mx-auto">
      {/* Header */}
      <SlideUp>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-1">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif tracking-tight text-stone-900 dark:text-stone-100 font-normal leading-[1.08]">
                live orders &amp; kitchen
              </h1>
              <span
                aria-label="Realtime sync status"
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                  socketStatus === 'connected'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : 'bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 border-stone-200 dark:border-stone-700'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    socketStatus === 'connected' ? 'bg-emerald-500 animate-pulse' : 'bg-stone-400'
                  }`}
                />
                <span>{socketStatus === 'connected' ? 'Live Sync' : 'Live Feed'}</span>
              </span>
            </div>
            <p className="mt-1.5 text-xs sm:text-sm text-stone-500 dark:text-stone-400">
              Monitor incoming KOT tickets, kitchen prep SLAs, and GST bill settlement across
              tables.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <a
              href={adminEnv.VITE_WAITER_APP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
            >
              <span>Waiter POS</span>
              <HugeiconsIcon icon={ArrowUpRight01Icon} className="w-3.5 h-3.5" />
            </a>
            <a
              href={adminEnv.VITE_KITCHEN_APP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-stone-900 dark:bg-[#FFE862] text-white dark:text-stone-950 text-xs font-semibold hover:bg-black dark:hover:bg-[#F5DE53] transition-colors"
            >
              <span>Open KDS</span>
              <HugeiconsIcon icon={ArrowUpRight01Icon} className="w-3.5 h-3.5" />
            </a>
            <MotionButton
              variant="outline"
              size="sm"
              isLoading={isFetching}
              onClick={() => void refetch()}
            >
              <HugeiconsIcon icon={RefreshIcon} className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </MotionButton>
          </div>
        </div>
      </SlideUp>

      {/* Live Kitchen Telemetry Cards */}
      <StaggerList className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 p-5 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              In Kitchen Queue
            </span>
            <HugeiconsIcon icon={FireIcon} className="w-4 h-4 text-amber-500" strokeWidth={1.6} />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100">
              {waitingKitchenCount + preparingCount}
            </span>
            <Badge variant={preparingCount > 0 ? 'warning' : 'neutral'}>
              {waitingKitchenCount} queued · {preparingCount} cooking
            </Badge>
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 p-5 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Ready To Serve
            </span>
            <HugeiconsIcon
              icon={CheckmarkCircle02Icon}
              className="w-4 h-4 text-emerald-500"
              strokeWidth={1.6}
            />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100">
              {readyCount}
            </span>
            <Badge variant={readyCount > 0 ? 'accent' : 'neutral'}>
              {readyCount > 0 ? 'Pickup at pass' : 'Pass clear'}
            </Badge>
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 p-5 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              SLA Breach Watch
            </span>
            <HugeiconsIcon
              icon={Alert01Icon}
              className={`w-4 h-4 ${slaCriticalCount > 0 ? 'text-rose-500' : 'text-stone-400'}`}
              strokeWidth={1.6}
            />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100">
              {slaWarnCount + slaCriticalCount}
            </span>
            <Badge
              variant={slaCriticalCount > 0 ? 'danger' : slaWarnCount > 0 ? 'warning' : 'success'}
            >
              {slaCriticalCount > 0
                ? `${slaCriticalCount} > ${adminEnv.VITE_KDS_CRITICAL_MINUTES}m critical`
                : slaWarnCount > 0
                  ? `${slaWarnCount} > ${adminEnv.VITE_KDS_WARN_MINUTES}m warn`
                  : 'Within SLA'}
            </Badge>
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 p-5 shadow-2xs flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Avg Prep Time
            </span>
            <HugeiconsIcon
              icon={Clock01Icon}
              className="w-4 h-4 text-stone-400"
              strokeWidth={1.6}
            />
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100">
              {avgPrepMinutes !== null ? `${avgPrepMinutes}m` : '—'}
            </span>
            <Badge variant={unpaidCounterPaise > 0 ? 'warning' : 'neutral'}>
              {formatPaiseInr(unpaidCounterPaise)} unpaid
            </Badge>
          </div>
        </div>
      </StaggerList>

      {/* Filters & Search Bar */}
      <SlideUp delay={60}>
        <div className="bg-white/90 dark:bg-stone-900/90 border border-stone-200/80 dark:border-stone-800 rounded-2xl p-4 space-y-3 shadow-2xs">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `All (${orders.length})` },
                { id: 'active', label: `Active (${activeOrders.length})` },
                { id: 'preparing', label: `Preparing (${preparingCount})` },
                { id: 'ready', label: `Ready (${readyCount})` },
                { id: 'served', label: 'Served' },
                { id: 'cancelled', label: 'Cancelled' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  statusFilter === tab.id
                    ? 'bg-stone-900 text-white dark:bg-[#FFE862] dark:text-stone-950'
                    : 'bg-stone-100/80 dark:bg-stone-800 text-stone-600 dark:text-stone-300 hover:bg-stone-200/80 dark:hover:bg-stone-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-sm">
              <HugeiconsIcon
                icon={Search01Icon}
                className="w-4 h-4 text-stone-400 absolute left-3 top-2.5"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search #order number, table, or guest..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50/80 dark:bg-stone-950 text-stone-900 dark:text-stone-100"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                aria-label="Filter by payment status"
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value as PaymentFilter)}
                className="px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-200"
              >
                <option value="all">All Payments</option>
                <option value="unpaid">Unpaid Only</option>
                <option value="paid">Paid Only</option>
              </select>

              <select
                aria-label="Filter by order type"
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
                className="px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-800 dark:text-stone-200"
              >
                <option value="all">Dine-In &amp; Takeaway</option>
                <option value="dine_in">Dine-In</option>
                <option value="takeaway">Takeaway</option>
              </select>
            </div>
          </div>
        </div>
      </SlideUp>

      {/* Orders Feed */}
      <SlideUp delay={90}>
        <div className="bg-white/90 dark:bg-stone-900/90 border border-stone-200/80 dark:border-stone-800 rounded-2xl shadow-2xs overflow-hidden">
          {isLoading ? (
            <div className="py-12 text-center text-xs text-stone-500 dark:text-stone-400">
              Loading live orders...
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-2">
              <HugeiconsIcon
                icon={Restaurant01Icon}
                className="w-8 h-8 mx-auto text-stone-400"
                strokeWidth={1.5}
              />
              <p className="text-sm font-semibold text-stone-800 dark:text-stone-200">
                No orders match these filters
              </p>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                New diner QR and waiter POS tickets will stream here automatically in real time.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-stone-100 dark:divide-stone-800">
              {filteredOrders.map((order) => {
                const isTerminal = order.status === 'served' || order.status === 'cancelled';
                const elapsed = formatElapsedMinutes(order.createdAt, nowMs);
                const isCritical =
                  !isTerminal && elapsed.mins >= adminEnv.VITE_KDS_CRITICAL_MINUTES;
                const isWarn =
                  !isTerminal && !isCritical && elapsed.mins >= adminEnv.VITE_KDS_WARN_MINUTES;
                const bal = computeOrderPaymentBalances(order.totalPaise, order.payments);
                const paidAmount = order.paidPaise ?? bal.paidPaise;
                const remainingAmount =
                  order.paymentStatus === 'paid' ? 0 : (order.remainingPaise ?? bal.remainingPaise);

                return (
                  <div
                    key={order.id}
                    data-testid={`admin-order-row-${order.orderNumber}`}
                    className="p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:bg-stone-50/70 dark:hover:bg-stone-800/40 transition-colors"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-stone-900 dark:text-stone-100">
                          {order.orderNumber}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-stone-100 dark:bg-stone-800 text-xs font-semibold text-stone-700 dark:text-stone-300">
                          {order.tableNumber
                            ? `Table ${order.tableNumber}`
                            : order.tokenNumber
                              ? `Takeaway · ${order.tokenNumber}`
                              : 'Takeaway'}
                        </span>
                        <Badge variant={statusBadgeVariant(order.status)}>
                          {order.status.toUpperCase()}
                        </Badge>
                        <Badge variant={order.paymentStatus === 'paid' ? 'success' : 'warning'}>
                          {order.paymentStatus === 'paid'
                            ? 'PAID'
                            : paidAmount > 0
                              ? `PARTIAL · DUE ${formatPaiseInr(remainingAmount)}`
                              : 'UNPAID'}
                        </Badge>
                        {!isTerminal && (
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-mono font-semibold px-2 py-0.5 rounded-md ${
                              isCritical
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                                : isWarn
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                                  : 'text-stone-500 dark:text-stone-400'
                            }`}
                          >
                            <HugeiconsIcon icon={Clock01Icon} className="w-3 h-3" />
                            <span>{elapsed.label}</span>
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-stone-600 dark:text-stone-400 truncate">
                        {order.items.length > 0
                          ? order.items
                              .map((item) => `${item.quantity}x ${item.itemName}`)
                              .join(' · ')
                          : 'Order ticket'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                      <span className="font-mono text-sm font-semibold text-stone-950 dark:text-white pr-1">
                        {formatPaiseInr(order.totalPaise)}
                      </span>

                      {order.status === 'ready' && order.orderType === 'takeaway' && (
                        <MotionButton
                          variant="outline"
                          size="sm"
                          disabled={collectTakeawayMutation.isPending}
                          onClick={() => collectTakeawayMutation.mutate(order.id)}
                        >
                          <HugeiconsIcon icon={PackageCheckIcon} className="w-3.5 h-3.5" />
                          <span>Mark Collected</span>
                        </MotionButton>
                      )}

                      {order.status === 'ready' && order.orderType !== 'takeaway' && (
                        <MotionButton
                          variant="outline"
                          size="sm"
                          disabled={markServedMutation.isPending}
                          onClick={() => markServedMutation.mutate(order.id)}
                        >
                          Mark Served
                        </MotionButton>
                      )}

                      <MotionButton
                        variant="outline"
                        size="sm"
                        onClick={() => setSelectedOrderState({ order, tab: 'kot' })}
                      >
                        <HugeiconsIcon icon={FireIcon} className="w-3.5 h-3.5" />
                        <span>View KOT</span>
                      </MotionButton>

                      <MotionButton
                        variant="primary"
                        size="sm"
                        onClick={() => setSelectedOrderState({ order, tab: 'bill' })}
                      >
                        <HugeiconsIcon icon={Invoice01Icon} className="w-3.5 h-3.5" />
                        <span>View Bill</span>
                      </MotionButton>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </SlideUp>

      <OrderKotBillDrawer
        order={drawerOrder}
        initialTab={selectedOrderState?.tab ?? 'kot'}
        restaurantId={restaurantId}
        restaurantName={restaurant?.name || 'Restaurant'}
        nowMs={nowMs}
        warnMinutes={adminEnv.VITE_KDS_WARN_MINUTES}
        criticalMinutes={adminEnv.VITE_KDS_CRITICAL_MINUTES}
        onClose={() => setSelectedOrderState(null)}
      />
    </div>
  );
};
