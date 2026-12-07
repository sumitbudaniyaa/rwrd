import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Alert01Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  CreditCardPosIcon,
  DivideSignIcon,
  FireIcon,
  Invoice01Icon,
  PackageCheckIcon,
  PrinterIcon,
  ReceiptDollarIcon,
  Restaurant01Icon,
} from '@hugeicons/core-free-icons';
import {
  computeEqualSplitShares,
  computeItemSplitAmountPaise,
  computeOrderPaymentBalances,
  formatPaiseInr,
  type OrderDTO,
  type OrderItemKitchenStatus,
  type OrderPaymentProvider,
  type OrderStatus,
  type SplitPaymentTenderInput,
} from '@tiptable/shared';
import { Badge, useToast } from '@tiptable/ui';
import { Drawer } from './motion/drawer.js';
import { MotionButton } from './motion/button.js';
import { api, ApiError } from '../services/api.js';

export type OrderDrawerTab = 'kot' | 'bill';

type CounterProvider = Extract<
  OrderPaymentProvider,
  'counter_cash' | 'counter_upi' | 'counter_card'
>;

interface OrderKotBillDrawerProps {
  order: OrderDTO | null;
  initialTab?: OrderDrawerTab;
  restaurantId: string;
  restaurantName: string;
  nowMs: number;
  warnMinutes: number;
  criticalMinutes: number;
  onClose: () => void;
}

function formatElapsedTimer(
  createdAtIso: string,
  nowMs: number,
): { label: string; minutes: number } {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(createdAtIso).getTime()) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return {
    label: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
    minutes: mins,
  };
}

function nextKitchenItemStatus(current: OrderItemKitchenStatus): OrderItemKitchenStatus | null {
  if (current === 'pending') return 'preparing';
  if (current === 'preparing') return 'ready';
  if (current === 'ready') return 'served';
  return null;
}

function itemActionLabel(current: OrderItemKitchenStatus): string {
  if (current === 'pending') return 'Start';
  if (current === 'preparing') return 'Ready';
  if (current === 'ready') return 'Serve';
  return 'Served';
}

function orderStatusBadgeVariant(
  status: OrderStatus,
): 'neutral' | 'success' | 'warning' | 'danger' | 'accent' {
  if (status === 'ready') return 'accent';
  if (status === 'served') return 'success';
  if (status === 'preparing' || status === 'confirmed') return 'warning';
  if (status === 'cancelled') return 'danger';
  return 'neutral';
}

const PROVIDER_LABELS: Record<OrderPaymentProvider, string> = {
  counter_cash: 'Counter Cash',
  counter_upi: 'Counter UPI',
  counter_card: 'Counter Card',
  razorpay: 'Razorpay Online',
};

export const OrderKotBillDrawer: React.FC<OrderKotBillDrawerProps> = ({
  order,
  initialTab = 'kot',
  restaurantId,
  restaurantName,
  nowMs,
  warnMinutes,
  criticalMinutes,
  onClose,
}) => {
  const queryClient = useQueryClient();
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<OrderDrawerTab>(initialTab);
  const [counterProvider, setCounterProvider] = useState<CounterProvider>('counter_cash');
  const [paymentNote, setPaymentNote] = useState('');
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [settlementMode, setSettlementMode] = useState<'full' | 'equal' | 'items'>('full');
  const [splitWays, setSplitWays] = useState<number>(2);
  const [shareProviders, setShareProviders] = useState<Record<number, CounterProvider>>({});
  const [selectedShares, setSelectedShares] = useState<Record<number, boolean>>({});
  const [itemSplitQtys, setItemSplitQtys] = useState<Record<string, number>>({});
  const [itemSplitLabel, setItemSplitLabel] = useState('Guest Share');
  const [itemSplitProvider, setItemSplitProvider] = useState<CounterProvider>('counter_upi');

  React.useEffect(() => {
    setActiveTab(initialTab);
    setIsCancelling(false);
    setCancelReason('');
    setPaymentNote('');
    setSettlementMode('full');
    setSplitWays(2);
    setShareProviders({});
    setSelectedShares({ 0: true, 1: true });
    setItemSplitQtys({});
    setItemSplitLabel('Guest Share');
    setItemSplitProvider('counter_upi');
  }, [order?.id, initialTab]);

  React.useEffect(() => {
    if (!order || typeof document === 'undefined') return;
    document.body.classList.add('has-admin-drawer-print');
    return () => {
      document.body.classList.remove('has-admin-drawer-print');
    };
  }, [order]);

  const invalidateOrderQueries = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-orders', restaurantId] });
    void queryClient.invalidateQueries({ queryKey: ['admin-overview-orders', restaurantId] });
    void queryClient.invalidateQueries({ queryKey: ['admin-table-floor', restaurantId] });
    void queryClient.invalidateQueries({ queryKey: ['admin-menu-catalog', restaurantId] });
    void queryClient.invalidateQueries({ queryKey: ['admin-inventory', restaurantId] });
  };

  const statusMutation = useMutation({
    mutationFn: (vars: {
      orderId: string;
      status: Exclude<OrderStatus, 'pending' | 'cancelled'>;
    }) => api.updateOrderStatus(restaurantId, vars.orderId, vars.status),
    onSuccess: (res) => {
      invalidateOrderQueries();
      toast.success('Order Status Updated', `${res.order.orderNumber} is now ${res.order.status}.`);
    },
    onError: (err) => {
      toast.error(
        'Status Update Failed',
        err instanceof ApiError ? err.problem.detail : 'Unable to update order status.',
      );
    },
  });

  const itemMutation = useMutation({
    mutationFn: (vars: {
      orderId: string;
      itemId: string;
      kitchenStatus: OrderItemKitchenStatus;
    }) => api.updateOrderItemStatus(restaurantId, vars.orderId, vars.itemId, vars.kitchenStatus),
    onSuccess: () => {
      invalidateOrderQueries();
    },
    onError: (err) => {
      toast.error(
        'Item Update Failed',
        err instanceof ApiError ? err.problem.detail : 'Unable to update kitchen item.',
      );
    },
  });

  const paymentMutation = useMutation({
    mutationFn: (vars: { orderId: string; provider: CounterProvider; notes?: string }) =>
      api.recordCounterPayment(restaurantId, vars.orderId, {
        provider: vars.provider,
        ...(vars.notes?.trim() ? { notes: vars.notes.trim() } : {}),
      }),
    onSuccess: (res) => {
      invalidateOrderQueries();
      setPaymentNote('');
      toast.success(
        'Counter Payment Recorded',
        `${res.order.orderNumber} settled (${formatPaiseInr(res.order.totalPaise)}).`,
      );
    },
    onError: (err) => {
      toast.error(
        'Payment Recording Failed',
        err instanceof ApiError ? err.problem.detail : 'Unable to record counter payment.',
      );
    },
  });

  const cancelMutation = useMutation({
    mutationFn: (vars: { orderId: string; reason: string }) =>
      api.cancelOrder(restaurantId, vars.orderId, vars.reason),
    onSuccess: (res) => {
      invalidateOrderQueries();
      setIsCancelling(false);
      setCancelReason('');
      toast.info(
        'Order Cancelled',
        `${res.order.orderNumber} cancelled and tracked inventory restored.`,
      );
    },
    onError: (err) => {
      toast.error(
        'Cancellation Failed',
        err instanceof ApiError ? err.problem.detail : 'Unable to cancel order.',
      );
    },
  });

  const splitMutation = useMutation({
    mutationFn: (vars: {
      orderId: string;
      mode: 'equal' | 'items' | 'custom';
      payments: SplitPaymentTenderInput[];
    }) =>
      api.recordSplitPayments(restaurantId, vars.orderId, {
        mode: vars.mode,
        payments: vars.payments,
      }),
    onSuccess: (res) => {
      invalidateOrderQueries();
      setItemSplitQtys({});
      toast.success(
        'Split Payment Recorded',
        res.order.remainingPaise === 0
          ? `${res.order.orderNumber} paid in full.`
          : `${formatPaiseInr(res.order.paidPaise ?? 0)} paid · ${formatPaiseInr(res.order.remainingPaise ?? 0)} due.`,
      );
    },
    onError: (err) => {
      toast.error(
        'Split Recording Failed',
        err instanceof ApiError ? err.problem.detail : 'Unable to record split payment.',
      );
    },
  });

  const collectTakeawayMutation = useMutation({
    mutationFn: (orderId: string) => api.collectTakeawayOrder(restaurantId, orderId),
    onSuccess: (res) => {
      invalidateOrderQueries();
      toast.success(
        'Takeaway Collected',
        `${res.order.tokenNumber || res.order.orderNumber} collected at counter.`,
      );
    },
    onError: (err) => {
      toast.error(
        'Collection Failed',
        err instanceof ApiError ? err.problem.detail : 'Unable to mark takeaway collected.',
      );
    },
  });

  const paymentBalance = order
    ? computeOrderPaymentBalances(order.totalPaise, order.payments)
    : { paidPaise: 0, remainingPaise: 0 };
  const paidPaise = order?.paidPaise ?? paymentBalance.paidPaise;
  const remainingPaise =
    order?.paymentStatus === 'paid' ? 0 : (order?.remainingPaise ?? paymentBalance.remainingPaise);
  const equalShares = remainingPaise > 0 ? computeEqualSplitShares(remainingPaise, splitWays) : [];
  const selectedShareIndices = equalShares
    .map((_, index) => index)
    .filter((index) => selectedShares[index] !== false);
  const selectedEqualTotalPaise = selectedShareIndices.reduce(
    (sum, index) => sum + (equalShares[index] ?? 0),
    0,
  );
  const itemSplitTotalPaise =
    order && remainingPaise > 0
      ? computeItemSplitAmountPaise({
          orderSubtotalPaise: order.subtotalPaise,
          orderTotalPaise: order.totalPaise,
          alreadyPaidPaise: paidPaise,
          selectedItems: order.items
            .map((item) => ({
              lineTotalPaise: item.lineTotalPaise,
              itemQuantity: item.quantity,
              splitQuantity: itemSplitQtys[item.id] ?? 0,
            }))
            .filter((entry) => entry.splitQuantity > 0),
        })
      : 0;

  const isTerminal = order ? order.status === 'served' || order.status === 'cancelled' : true;
  const elapsed = order
    ? formatElapsedTimer(order.createdAt, nowMs)
    : { label: '00:00', minutes: 0 };
  const isCritical = !isTerminal && elapsed.minutes >= criticalMinutes;
  const isWarn = !isTerminal && !isCritical && elapsed.minutes >= warnMinutes;

  const cgstRatePct = order ? (order.gstRateBps / 200).toFixed(1).replace(/\.0$/, '') : '2.5';
  const sgstRatePct = cgstRatePct;

  return (
    <Drawer
      open={Boolean(order)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      side="right"
      ariaLabel={order ? `Order ${order.orderNumber} KOT and Bill` : 'Order details'}
      backdropClassName="z-[200] bg-stone-950/55 dark:bg-black/75 backdrop-blur-xs print:hidden"
      className="admin-print-drawer z-[201] w-full max-w-xl bg-white dark:bg-stone-950 border-l border-stone-200 dark:border-stone-800 shadow-2xl flex flex-col"
    >
      {order && (
        <>
          {/* Drawer Header */}
          <div className="px-6 py-4 border-b border-stone-200/80 dark:border-stone-800 flex items-start justify-between gap-3 bg-stone-50/70 dark:bg-stone-900/70">
            <div className="space-y-1.5 min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100 font-mono">
                  {order.orderNumber}
                </h2>
                {order.tokenNumber && <Badge variant="accent">TOKEN {order.tokenNumber}</Badge>}
                <Badge variant={orderStatusBadgeVariant(order.status)}>
                  {order.status.toUpperCase()}
                </Badge>
                <Badge variant={order.paymentStatus === 'paid' ? 'success' : 'warning'}>
                  {order.paymentStatus === 'paid'
                    ? 'PAID'
                    : paidPaise > 0
                      ? `DUE ${formatPaiseInr(remainingPaise)}`
                      : 'UNPAID'}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-stone-400">
                <span className="font-medium text-stone-800 dark:text-stone-200">
                  {order.tableNumber
                    ? `Table ${order.tableNumber}`
                    : order.tokenNumber
                      ? `Takeaway Counter · ${order.tokenNumber}`
                      : 'Takeaway Counter'}
                </span>
                <span>•</span>
                <span className="capitalize">Source: {order.placedBy}</span>
                {order.guestName && (
                  <>
                    <span>•</span>
                    <span>Guest: {order.guestName}</span>
                  </>
                )}
                {!isTerminal && (
                  <>
                    <span>•</span>
                    <span
                      className={`inline-flex items-center gap-1 font-mono font-semibold px-2 py-0.5 rounded-md ${
                        isCritical
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
                          : isWarn
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                            : 'bg-stone-100 text-stone-700 dark:bg-stone-800 dark:text-stone-300'
                      }`}
                    >
                      <HugeiconsIcon icon={Clock01Icon} className="w-3.5 h-3.5" />
                      <span>{elapsed.label}</span>
                    </span>
                  </>
                )}
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close order drawer"
              className="p-2 rounded-xl border border-stone-200 dark:border-stone-800 text-stone-500 hover:text-stone-900 dark:text-stone-400 dark:hover:text-white hover:bg-white dark:hover:bg-stone-800 transition-colors cursor-pointer print:hidden"
            >
              <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" strokeWidth={1.6} />
            </button>
          </div>

          {/* Segmented View Toggle */}
          <div className="px-6 py-3 border-b border-stone-200/70 dark:border-stone-800 flex items-center justify-between gap-2 bg-white dark:bg-stone-950 print:hidden">
            <div className="inline-flex p-1 rounded-xl bg-stone-100 dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800">
              <button
                type="button"
                onClick={() => setActiveTab('kot')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === 'kot'
                    ? 'bg-stone-900 text-white dark:bg-[#FFE862] dark:text-stone-950 shadow-2xs'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                <HugeiconsIcon icon={FireIcon} className="w-3.5 h-3.5" />
                <span>KOT Ticket</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('bill')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  activeTab === 'bill'
                    ? 'bg-stone-900 text-white dark:bg-[#FFE862] dark:text-stone-950 shadow-2xs'
                    : 'text-stone-600 dark:text-stone-400 hover:text-stone-900 dark:hover:text-white'
                }`}
              >
                <HugeiconsIcon icon={Invoice01Icon} className="w-3.5 h-3.5" />
                <span>Tax Bill &amp; Settlement</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                if (typeof window !== 'undefined' && typeof window.print === 'function') {
                  window.print();
                }
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
            >
              <HugeiconsIcon icon={PrinterIcon} className="w-3.5 h-3.5" />
              <span>{activeTab === 'kot' ? 'Print KOT' : 'Print Bill'}</span>
            </button>
          </div>

          {/* Drawer Content */}
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
            {activeTab === 'kot' ? (
              <div className="space-y-4">
                <div className="rounded-2xl border border-stone-200/80 dark:border-stone-800 bg-stone-50/60 dark:bg-stone-900/60 p-4 space-y-3">
                  <div className="flex items-center justify-between text-[11px] uppercase tracking-wider font-semibold text-stone-500 dark:text-stone-400 border-b border-stone-200/70 dark:border-stone-800 pb-2">
                    <span className="inline-flex items-center gap-1.5">
                      <HugeiconsIcon icon={Restaurant01Icon} className="w-3.5 h-3.5" />
                      Kitchen Order Ticket
                    </span>
                    <span className="font-mono">
                      {new Date(order.createdAt).toLocaleTimeString('en-IN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>

                  {order.guestNotes && (
                    <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200">
                      <strong>Kitchen Note:</strong> {order.guestNotes}
                    </div>
                  )}

                  {order.cancelReason && (
                    <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-900 text-xs text-rose-800 dark:text-rose-300">
                      <strong>Cancelled Reason:</strong> {order.cancelReason}
                    </div>
                  )}

                  <div className="divide-y divide-stone-200/60 dark:divide-stone-800">
                    {order.items.map((item) => {
                      const nextStatus = nextKitchenItemStatus(item.kitchenStatus);
                      return (
                        <div
                          key={item.id}
                          className="py-3 first:pt-1 last:pb-1 flex items-start justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="px-2 py-0.5 rounded-md bg-stone-900 dark:bg-[#FFE862] text-white dark:text-stone-950 font-mono text-xs font-bold">
                                {item.quantity}x
                              </span>
                              <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                                {item.itemName}
                              </span>
                            </div>
                            {item.selectedModifiers.length > 0 && (
                              <p className="text-[11px] text-stone-500 dark:text-stone-400 pl-9">
                                {item.selectedModifiers
                                  .map((m) =>
                                    m.quantity > 1
                                      ? `${m.quantity}x ${m.optionName}`
                                      : m.optionName,
                                  )
                                  .join(', ')}
                              </p>
                            )}
                            {item.specialInstructions && (
                              <p className="text-[11px] text-amber-700 dark:text-amber-300 pl-9 italic">
                                Note: {item.specialInstructions}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <Badge
                              variant={
                                item.kitchenStatus === 'ready'
                                  ? 'accent'
                                  : item.kitchenStatus === 'served'
                                    ? 'success'
                                    : item.kitchenStatus === 'preparing'
                                      ? 'warning'
                                      : item.kitchenStatus === 'cancelled'
                                        ? 'danger'
                                        : 'neutral'
                              }
                            >
                              {item.kitchenStatus}
                            </Badge>
                            {!isTerminal && nextStatus && (
                              <button
                                type="button"
                                disabled={itemMutation.isPending}
                                onClick={() =>
                                  itemMutation.mutate({
                                    orderId: order.id,
                                    itemId: item.id,
                                    kitchenStatus: nextStatus,
                                  })
                                }
                                aria-label={`${itemActionLabel(item.kitchenStatus)} ${item.itemName}`}
                                className="px-2.5 py-1 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-[11px] font-semibold text-stone-800 dark:text-stone-100 hover:bg-stone-100 dark:hover:bg-stone-700 transition-colors cursor-pointer print:hidden"
                              >
                                {itemActionLabel(item.kitchenStatus)}
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Lifecycle Action Controls */}
                {!isTerminal && (
                  <div className="rounded-2xl border border-stone-200/80 dark:border-stone-800 p-4 space-y-3 bg-white dark:bg-stone-900 print:hidden">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 block">
                      Kitchen &amp; Floor Status Controls
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {order.status === 'pending' && (
                        <MotionButton
                          variant="outline"
                          size="sm"
                          disabled={statusMutation.isPending}
                          onClick={() =>
                            statusMutation.mutate({ orderId: order.id, status: 'confirmed' })
                          }
                        >
                          Confirm Order
                        </MotionButton>
                      )}
                      {(order.status === 'pending' || order.status === 'confirmed') && (
                        <MotionButton
                          variant="primary"
                          size="sm"
                          disabled={statusMutation.isPending}
                          onClick={() =>
                            statusMutation.mutate({ orderId: order.id, status: 'preparing' })
                          }
                        >
                          Start Preparing
                        </MotionButton>
                      )}
                      {(order.status === 'confirmed' || order.status === 'preparing') && (
                        <MotionButton
                          variant="primary"
                          size="sm"
                          disabled={statusMutation.isPending}
                          onClick={() =>
                            statusMutation.mutate({ orderId: order.id, status: 'ready' })
                          }
                        >
                          Mark Ready
                        </MotionButton>
                      )}
                      {(order.status === 'preparing' || order.status === 'ready') &&
                        order.orderType === 'takeaway' && (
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
                      {(order.status === 'preparing' || order.status === 'ready') &&
                        order.orderType !== 'takeaway' && (
                          <MotionButton
                            variant="outline"
                            size="sm"
                            disabled={statusMutation.isPending}
                            onClick={() =>
                              statusMutation.mutate({ orderId: order.id, status: 'served' })
                            }
                          >
                            <HugeiconsIcon icon={CheckmarkCircle02Icon} className="w-3.5 h-3.5" />
                            <span>Mark Served</span>
                          </MotionButton>
                        )}
                      <MotionButton
                        variant="ghost"
                        size="sm"
                        disabled={cancelMutation.isPending}
                        onClick={() => setIsCancelling((prev) => !prev)}
                        className="text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 ml-auto"
                      >
                        Cancel Order
                      </MotionButton>
                    </div>

                    {isCancelling && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (cancelReason.trim().length < 2) return;
                          cancelMutation.mutate({
                            orderId: order.id,
                            reason: cancelReason.trim(),
                          });
                        }}
                        className="pt-3 border-t border-stone-100 dark:border-stone-800 space-y-2.5"
                      >
                        <label
                          htmlFor="cancelOrderReason"
                          className="block text-xs font-medium text-rose-700 dark:text-rose-300"
                        >
                          Cancellation Reason (restores deducted dish &amp; recipe inventory)
                        </label>
                        <div className="flex gap-2">
                          <input
                            id="cancelOrderReason"
                            type="text"
                            required
                            minLength={2}
                            value={cancelReason}
                            onChange={(e) => setCancelReason(e.target.value)}
                            placeholder="e.g. Guest changed selection"
                            className="flex-1 px-3 py-1.5 rounded-xl text-xs border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                          />
                          <MotionButton
                            variant="primary"
                            size="sm"
                            type="submit"
                            isLoading={cancelMutation.isPending}
                            disabled={cancelReason.trim().length < 2}
                            className="bg-rose-600 hover:bg-rose-700 text-white"
                          >
                            Confirm Cancel
                          </MotionButton>
                        </div>
                      </form>
                    )}
                  </div>
                )}
              </div>
            ) : (
              /* Tax Bill & Counter Settlement View */
              <div className="space-y-4">
                <div className="rounded-2xl border border-stone-200/80 dark:border-stone-800 bg-stone-50/50 dark:bg-stone-900/60 p-5 space-y-4">
                  <div className="text-center border-b border-dashed border-stone-300 dark:border-stone-700 pb-3 space-y-0.5">
                    <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                      {restaurantName}
                    </h3>
                    <p className="text-[11px] font-mono text-stone-500 dark:text-stone-400">
                      TAX INVOICE · {order.orderNumber} ·{' '}
                      {order.tableNumber
                        ? `Table ${order.tableNumber}`
                        : order.tokenNumber
                          ? `Takeaway · ${order.tokenNumber}`
                          : 'Takeaway'}
                    </p>
                  </div>

                  <div className="divide-y divide-stone-200/60 dark:divide-stone-800 text-xs">
                    {order.items.map((item) => (
                      <div key={item.id} className="py-2.5 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-medium text-stone-900 dark:text-stone-100">
                            {item.quantity} × {item.itemName}
                          </p>
                          {item.selectedModifiers.length > 0 && (
                            <p className="text-[11px] text-stone-500 dark:text-stone-400">
                              + {item.selectedModifiers.map((m) => m.optionName).join(', ')}
                            </p>
                          )}
                        </div>
                        <span className="font-mono font-semibold text-stone-900 dark:text-stone-100 shrink-0">
                          {formatPaiseInr(item.lineTotalPaise)}
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="border-t border-dashed border-stone-300 dark:border-stone-700 pt-3 space-y-1.5 text-xs">
                    <div className="flex justify-between text-stone-600 dark:text-stone-400">
                      <span>Subtotal</span>
                      <span className="font-mono">{formatPaiseInr(order.subtotalPaise)}</span>
                    </div>
                    {order.taxPaise > 0 && (
                      <>
                        <div className="flex justify-between text-stone-600 dark:text-stone-400">
                          <span>CGST ({cgstRatePct}%)</span>
                          <span className="font-mono">{formatPaiseInr(order.cgstPaise)}</span>
                        </div>
                        <div className="flex justify-between text-stone-600 dark:text-stone-400">
                          <span>SGST ({sgstRatePct}%)</span>
                          <span className="font-mono">{formatPaiseInr(order.sgstPaise)}</span>
                        </div>
                      </>
                    )}
                    {order.discountPaise > 0 && (
                      <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                        <span>Discount</span>
                        <span className="font-mono">-{formatPaiseInr(order.discountPaise)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-bold text-stone-950 dark:text-white pt-2 border-t border-stone-200 dark:border-stone-800">
                      <span>Grand Total</span>
                      <span className="font-mono">{formatPaiseInr(order.totalPaise)}</span>
                    </div>
                    {paidPaise > 0 && (
                      <>
                        <div className="flex justify-between text-xs text-emerald-700 dark:text-emerald-400">
                          <span>Paid to Date</span>
                          <span className="font-mono font-semibold">
                            {formatPaiseInr(paidPaise)}
                          </span>
                        </div>
                        <div className="flex justify-between text-xs font-bold text-amber-700 dark:text-amber-300">
                          <span>Balance Due</span>
                          <span className="font-mono">{formatPaiseInr(remainingPaise)}</span>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* Recorded Payment Ledger */}
                <div className="rounded-2xl border border-stone-200/80 dark:border-stone-800 p-4 space-y-2.5 bg-white dark:bg-stone-900">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
                    <HugeiconsIcon icon={ReceiptDollarIcon} className="w-3.5 h-3.5" />
                    Payment Ledger
                  </span>
                  {order.payments.length > 0 ? (
                    <div className="space-y-2">
                      {order.payments.map((pay) => (
                        <div
                          key={pay.id}
                          className="p-2.5 rounded-xl bg-stone-50 dark:bg-stone-950/60 border border-stone-200/60 dark:border-stone-800 flex items-center justify-between text-xs"
                        >
                          <div>
                            <p className="font-semibold text-stone-900 dark:text-stone-100">
                              {pay.splitLabel ? `${pay.splitLabel} · ` : ''}
                              {PROVIDER_LABELS[pay.provider]}
                            </p>
                            {pay.splitItems && pay.splitItems.length > 0 && (
                              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                                {pay.splitItems
                                  .map((si) => `${si.quantity}x ${si.itemName}`)
                                  .join(', ')}
                              </p>
                            )}
                            {pay.notes && (
                              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                                {pay.notes}
                              </p>
                            )}
                          </div>
                          <div className="text-right">
                            <p className="font-mono font-semibold text-stone-900 dark:text-stone-100">
                              {formatPaiseInr(pay.amountPaise)}
                            </p>
                            <Badge variant={pay.status === 'captured' ? 'success' : 'neutral'}>
                              {pay.status}
                            </Badge>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-stone-500 dark:text-stone-400">
                      No captured payments yet.
                    </p>
                  )}
                </div>

                {/* Counter Settlement & Bill Split Form */}
                {order.status !== 'cancelled' &&
                  order.paymentStatus !== 'paid' &&
                  remainingPaise > 0 && (
                    <div className="rounded-2xl border border-stone-200/80 dark:border-stone-800 p-4 space-y-3 bg-white dark:bg-stone-900 print:hidden">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400 flex items-center gap-1.5">
                          <HugeiconsIcon icon={CreditCardPosIcon} className="w-3.5 h-3.5" />
                          Settle Counter Bill
                        </span>
                        <div className="inline-flex p-0.5 rounded-lg bg-stone-100 dark:bg-stone-800 text-[11px] font-semibold">
                          {(
                            [
                              { id: 'full', label: 'Full Balance' },
                              { id: 'equal', label: 'Equal Split' },
                              { id: 'items', label: 'Item Split' },
                            ] as const
                          ).map((tab) => (
                            <button
                              key={tab.id}
                              type="button"
                              onClick={() => setSettlementMode(tab.id)}
                              className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                                settlementMode === tab.id
                                  ? 'bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 shadow-2xs'
                                  : 'text-stone-500 dark:text-stone-400'
                              }`}
                            >
                              {tab.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {settlementMode === 'full' ? (
                        <>
                          <div className="grid grid-cols-3 gap-2">
                            {(
                              [
                                { id: 'counter_cash', label: 'Cash' },
                                { id: 'counter_upi', label: 'Counter UPI' },
                                { id: 'counter_card', label: 'Card POS' },
                              ] as const
                            ).map((opt) => (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => setCounterProvider(opt.id)}
                                className={`py-2 px-2.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                                  counterProvider === opt.id
                                    ? 'border-stone-900 bg-stone-900 text-white dark:border-[#FFE862] dark:bg-[#FFE862] dark:text-stone-950'
                                    : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800'
                                }`}
                              >
                                {opt.label}
                              </button>
                            ))}
                          </div>
                          <input
                            type="text"
                            value={paymentNote}
                            onChange={(e) => setPaymentNote(e.target.value)}
                            placeholder="Optional receipt / UPI reference note..."
                            className="w-full px-3 py-2 rounded-xl text-xs border border-stone-200 dark:border-stone-700 bg-stone-50/70 dark:bg-stone-950 text-stone-900 dark:text-stone-100"
                          />
                          <MotionButton
                            variant="primary"
                            size="sm"
                            className="w-full"
                            isLoading={paymentMutation.isPending}
                            onClick={() =>
                              paymentMutation.mutate({
                                orderId: order.id,
                                provider: counterProvider,
                                notes: paymentNote,
                              })
                            }
                          >
                            Record Counter Payment • {formatPaiseInr(remainingPaise)}
                          </MotionButton>
                        </>
                      ) : settlementMode === 'equal' ? (
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs text-stone-600 dark:text-stone-400">
                              Split into equal shares:
                            </span>
                            <div className="flex items-center gap-1">
                              {[2, 3, 4].map((ways) => (
                                <button
                                  key={ways}
                                  type="button"
                                  onClick={() => {
                                    setSplitWays(ways);
                                    const next: Record<number, boolean> = {};
                                    for (let idx = 0; idx < ways; idx += 1) next[idx] = true;
                                    setSelectedShares(next);
                                  }}
                                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border cursor-pointer ${
                                    splitWays === ways
                                      ? 'bg-stone-900 text-white border-stone-900 dark:bg-[#FFE862] dark:text-stone-950'
                                      : 'border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300'
                                  }`}
                                >
                                  {ways}x
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="space-y-1.5">
                            {equalShares.map((amt, idx) => (
                              <div
                                key={idx}
                                className="flex items-center justify-between gap-2 p-2 rounded-xl border border-stone-200/80 dark:border-stone-800 text-xs"
                              >
                                <label className="flex items-center gap-2 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={selectedShares[idx] !== false}
                                    onChange={(e) =>
                                      setSelectedShares((prev) => ({
                                        ...prev,
                                        [idx]: e.target.checked,
                                      }))
                                    }
                                  />
                                  <span className="font-medium text-stone-900 dark:text-stone-100">
                                    Guest {idx + 1}
                                  </span>
                                </label>
                                <span className="font-mono font-semibold text-stone-900 dark:text-stone-100">
                                  {formatPaiseInr(amt)}
                                </span>
                                <select
                                  aria-label={`Split share ${idx + 1} method`}
                                  value={shareProviders[idx] ?? 'counter_cash'}
                                  onChange={(e) =>
                                    setShareProviders((prev) => ({
                                      ...prev,
                                      [idx]: e.target.value as CounterProvider,
                                    }))
                                  }
                                  className="px-2 py-1 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-[11px]"
                                >
                                  <option value="counter_cash">Cash</option>
                                  <option value="counter_upi">UPI</option>
                                  <option value="counter_card">Card POS</option>
                                </select>
                              </div>
                            ))}
                          </div>

                          <MotionButton
                            variant="primary"
                            size="sm"
                            className="w-full"
                            disabled={selectedEqualTotalPaise <= 0}
                            isLoading={splitMutation.isPending}
                            onClick={() =>
                              splitMutation.mutate({
                                orderId: order.id,
                                mode: 'equal',
                                payments: selectedShareIndices.map((idx) => ({
                                  provider: shareProviders[idx] ?? 'counter_cash',
                                  amountPaise: equalShares[idx]!,
                                  splitLabel: `Guest ${idx + 1} (${splitWays}-way)`,
                                })),
                              })
                            }
                          >
                            <HugeiconsIcon icon={DivideSignIcon} className="w-3.5 h-3.5" />
                            <span>
                              Record Selected Splits • {formatPaiseInr(selectedEqualTotalPaise)}
                            </span>
                          </MotionButton>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={itemSplitLabel}
                              maxLength={80}
                              onChange={(e) => setItemSplitLabel(e.target.value)}
                              placeholder="Share label (e.g. Guest 1)"
                              className="px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-xs"
                            />
                            <select
                              aria-label="Admin item split method"
                              value={itemSplitProvider}
                              onChange={(e) =>
                                setItemSplitProvider(e.target.value as CounterProvider)
                              }
                              className="px-2.5 py-1.5 rounded-lg border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-xs"
                            >
                              <option value="counter_cash">Cash</option>
                              <option value="counter_upi">Counter UPI</option>
                              <option value="counter_card">Card POS</option>
                            </select>
                          </div>

                          <div className="space-y-1.5">
                            {order.items.map((item) => {
                              const picked = itemSplitQtys[item.id] ?? 0;
                              return (
                                <div
                                  key={item.id}
                                  className="flex items-center justify-between gap-2 p-2 rounded-xl border border-stone-200/80 dark:border-stone-800 text-xs"
                                >
                                  <span className="truncate">{item.itemName}</span>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setItemSplitQtys((prev) => ({
                                          ...prev,
                                          [item.id]: Math.max(0, (prev[item.id] ?? 0) - 1),
                                        }))
                                      }
                                      className="w-6 h-6 rounded border border-stone-200 dark:border-stone-700 font-bold"
                                    >
                                      -
                                    </button>
                                    <span className="font-mono w-8 text-center">
                                      {picked}/{item.quantity}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setItemSplitQtys((prev) => ({
                                          ...prev,
                                          [item.id]: Math.min(
                                            item.quantity,
                                            (prev[item.id] ?? 0) + 1,
                                          ),
                                        }))
                                      }
                                      className="w-6 h-6 rounded border border-stone-200 dark:border-stone-700 font-bold"
                                    >
                                      +
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>

                          <MotionButton
                            variant="primary"
                            size="sm"
                            className="w-full"
                            disabled={itemSplitTotalPaise <= 0}
                            isLoading={splitMutation.isPending}
                            onClick={() => {
                              const splitItems = order.items
                                .filter((item) => (itemSplitQtys[item.id] ?? 0) > 0)
                                .map((item) => ({
                                  orderItemId: item.id,
                                  itemName: item.itemName,
                                  quantity: itemSplitQtys[item.id]!,
                                  amountPaise: Math.round(
                                    (item.lineTotalPaise * itemSplitQtys[item.id]!) / item.quantity,
                                  ),
                                }));
                              splitMutation.mutate({
                                orderId: order.id,
                                mode: 'items',
                                payments: [
                                  {
                                    provider: itemSplitProvider,
                                    amountPaise: itemSplitTotalPaise,
                                    splitLabel: itemSplitLabel.trim() || 'Item Share',
                                    splitItems,
                                  },
                                ],
                              });
                            }}
                          >
                            <HugeiconsIcon icon={DivideSignIcon} className="w-3.5 h-3.5" />
                            <span>Collect Item Share • {formatPaiseInr(itemSplitTotalPaise)}</span>
                          </MotionButton>
                        </div>
                      )}
                    </div>
                  )}

                <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-900/70 border border-stone-200/70 dark:border-stone-800 text-[11px] text-stone-500 dark:text-stone-400 flex items-start gap-2">
                  <HugeiconsIcon icon={Alert01Icon} className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Food order settlement totals are independent of zero-commission peer-to-peer
                    waitstaff UPI tip intents.
                  </span>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </Drawer>
  );
};
