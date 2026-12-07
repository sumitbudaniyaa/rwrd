import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowLeft01Icon,
  ArrowRight01Icon,
  CheckmarkCircle02Icon,
  CreditCardIcon,
  DivideSignIcon,
  FavouriteIcon,
  Invoice01Icon,
  Notification01Icon,
  RestaurantIcon,
  StarIcon,
} from '@hugeicons/core-free-icons';
import {
  computeEqualSplitShares,
  computeOrderPaymentBalances,
  formatPaiseInr,
  type OrderDTO,
  type OrderStatus,
} from '@tiptable/shared';
import { GlupLogo, useToast } from '@tiptable/ui';
import { WaiterCallSheet } from '../components/WaiterCallSheet.js';
import { useRestaurant } from '../context/RestaurantContext.js';
import { loadRazorpayCheckout } from '../lib/razorpay.js';
import { ApiError, api } from '../services/api.js';
import { ErrorScreen } from './ErrorScreen.js';
import { LoadingScreen } from './LoadingScreen.js';

const KITCHEN_STEPS: Array<{ key: OrderStatus; label: string }> = [
  { key: 'pending', label: 'Placed' },
  { key: 'confirmed', label: 'Confirmed' },
  { key: 'preparing', label: 'Preparing' },
  { key: 'ready', label: 'Ready' },
  { key: 'served', label: 'Served' },
];

const STATUS_STEP_INDEX: Record<OrderStatus, number> = {
  pending: 0,
  confirmed: 1,
  preparing: 2,
  ready: 3,
  served: 4,
  cancelled: -1,
};

const PAYMENT_BADGE_MAP: Record<OrderDTO['paymentStatus'], { label: string; style: string }> = {
  paid: { label: 'Paid', style: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  pending_online: {
    label: 'Online Payment Pending',
    style: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  unpaid: { label: 'Pay at Counter', style: 'bg-stone-100 text-stone-700 border-stone-200' },
  failed: { label: 'Payment Failed', style: 'bg-rose-50 text-rose-700 border-rose-200' },
  refunded: { label: 'Refunded', style: 'bg-stone-100 text-stone-700 border-stone-200' },
};

export const OrderTrackerScreen: React.FC = () => {
  const { restaurant, table, token, isLoading, isError } = useRestaurant();
  const navigate = useNavigate();
  const toast = useToast();

  const [waiterCallOpen, setWaiterCallOpen] = useState(false);
  const [payingOrderId, setPayingOrderId] = useState<string | null>(null);
  const [splitPanelOrderId, setSplitPanelOrderId] = useState<string | null>(null);
  const [splitWaysByOrder, setSplitWaysByOrder] = useState<Record<string, number>>({});

  const activeModules = restaurant?.enabledModules;
  const hasExplicitModules = Array.isArray(activeModules);
  const isOrderingEntitled = Boolean(hasExplicitModules && activeModules?.includes('ordering'));
  const isTippingEntitled = !hasExplicitModules || activeModules!.includes('tipping');
  const isReviewsEntitled = !hasExplicitModules || activeModules!.includes('reviews');

  const sessionOrdersQuery = useQuery({
    queryKey: ['public-session-orders', token],
    queryFn: () => api.getSessionOrders(token),
    enabled: Boolean(token && restaurant?.id && isOrderingEntitled),
    refetchInterval: (query) => {
      const ordersList = query.state.data?.orders ?? [];
      const hasLiveOrder = ordersList.some(
        (o) => o.status !== 'served' && o.status !== 'cancelled',
      );
      return hasLiveOrder ? 8000 : false;
    },
  });

  const waiterStatusQuery = useQuery({
    queryKey: ['public-waiter-status', token],
    queryFn: () => api.getWaiterCallStatus(token),
    enabled: Boolean(token && restaurant?.id && isOrderingEntitled && table),
    refetchInterval: (query) => ((query.state.data?.calls?.length ?? 0) > 0 ? 10000 : false),
  });

  if (isLoading || (isOrderingEntitled && sessionOrdersQuery.isLoading)) {
    return <LoadingScreen />;
  }

  if (isError || !restaurant) {
    return <ErrorScreen />;
  }

  if (!isOrderingEntitled) {
    return (
      <main className="flex-1 flex flex-col items-center justify-center px-5 customer-page-shell max-w-[420px] mx-auto w-full text-center gap-4">
        <p className="font-serif text-xl text-stone-900">Order tracking unavailable</p>
        <button
          type="button"
          onClick={() => navigate(`/t/${token}`)}
          className="px-5 py-2.5 rounded-xl bg-stone-900 text-white text-xs font-semibold cursor-pointer"
        >
          Back to Table Home
        </button>
      </main>
    );
  }

  const orders = sessionOrdersQuery.data?.orders ?? [];
  const activeCalls = waiterStatusQuery.data?.calls ?? [];

  const handleRetryOnlinePayment = async (
    order: OrderDTO,
    splitOptions?: { amountPaise?: number; splitLabel?: string },
  ) => {
    if (payingOrderId) return;
    setPayingOrderId(order.id);
    try {
      const checkout = await api.createRazorpayOrder(order.id, token, splitOptions);
      const RazorpayCtor = await loadRazorpayCheckout();

      await new Promise<void>((resolve) => {
        let settled = false;
        const instance = new RazorpayCtor({
          key: checkout.keyId,
          amount: checkout.amountPaise,
          currency: checkout.currency,
          name: restaurant.name,
          description: splitOptions?.splitLabel
            ? `${splitOptions.splitLabel} • ${checkout.orderNumber}`
            : `Order ${checkout.orderNumber}`,
          order_id: checkout.gatewayOrderId,
          theme: { color: '#1C1917' },
          modal: {
            escape: true,
            backdropclose: true,
            ondismiss: () => {
              if (!settled) {
                settled = true;
                resolve();
              }
            },
          },
          handler: async (rsp) => {
            if (settled) return;
            settled = true;
            try {
              const verified = await api.verifyRazorpayPayment(order.id, {
                token,
                razorpayOrderId: rsp.razorpay_order_id,
                razorpayPaymentId: rsp.razorpay_payment_id,
                razorpaySignature: rsp.razorpay_signature,
              });
              const stillDue = verified.order.remainingPaise ?? 0;
              toast.success(
                stillDue === 0 ? 'Payment verified' : 'Split payment verified',
                stillDue === 0
                  ? `Order ${order.orderNumber} marked as paid.`
                  : `${formatPaiseInr(checkout.amountPaise)} received · ${formatPaiseInr(stillDue)} remaining.`,
              );
              setSplitPanelOrderId(null);
              await sessionOrdersQuery.refetch();
            } catch {
              toast.error('Verification failed', 'Please retry or settle at the counter.');
            }
            resolve();
          },
        });
        instance.on('payment.failed', () => {
          if (!settled) {
            settled = true;
            toast.warning('Payment failed', 'You can try again or pay at the counter.');
            resolve();
          }
        });
        instance.open();
      });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.problem.detail || err.message
          : err instanceof Error
            ? err.message
            : 'Online payment could not start';
      toast.error('Online checkout unavailable', msg);
    } finally {
      setPayingOrderId(null);
    }
  };

  const handleReviewTap = () => {
    if (!restaurant.googleReviewUrl) return;
    api
      .trackReviewTap(restaurant.id, {
        token,
        source: 'post_tip_reminder',
      })
      .catch(() => {
        // Non-blocking review telemetry
      });
    window.open(restaurant.googleReviewUrl, '_blank', 'noopener,noreferrer');
  };

  const showTipCard = Boolean(
    isTippingEntitled && restaurant.tippingEnabled !== false && restaurant.hasActiveStaff !== false,
  );
  const showReviewCard = Boolean(
    isReviewsEntitled &&
    restaurant.reviewsEnabled !== false &&
    restaurant.googleReviewUrl &&
    restaurant.googleReviewUrl.trim().length > 0,
  );

  return (
    <main className="flex-1 flex flex-col max-w-[420px] mx-auto w-full bg-[#FAFAF9] min-h-[100dvh] pb-10">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-[#FAFAF9]/95 backdrop-blur-xs border-b border-stone-200/80 px-4 py-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => navigate(`/t/${token}`)}
          aria-label="Back to table home"
          className="w-9 h-9 rounded-full bg-white border border-stone-200 flex items-center justify-center text-stone-700 hover:bg-stone-50 cursor-pointer shrink-0"
        >
          <HugeiconsIcon icon={ArrowLeft01Icon} className="w-4 h-4" strokeWidth={1.5} />
        </button>

        <div className="min-w-0 text-center flex-1">
          <h1 className="font-serif text-base font-medium text-stone-900 truncate">
            Your Table Orders
          </h1>
          <p className="text-[11px] text-stone-500 font-sans truncate">
            {restaurant.name}
            {table ? ` • Table ${table.tableNumber}` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate(`/t/${token}/menu`)}
          className="px-3 h-9 rounded-full bg-stone-900 text-white text-[11px] font-semibold hover:bg-stone-800 cursor-pointer shrink-0"
        >
          + Menu
        </button>
      </header>

      <div className="flex-1 px-4 py-4 space-y-4">
        {/* Live Waiter Call Status Banner */}
        {activeCalls.length > 0 && (
          <div className="rounded-2xl bg-[#FFE862]/25 border border-[#FFE862]/70 p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <HugeiconsIcon
                icon={Notification01Icon}
                className="w-4 h-4 text-stone-900 shrink-0"
                strokeWidth={1.5}
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-stone-900">
                  {activeCalls[0]!.status === 'acknowledged'
                    ? 'Server is on the way'
                    : 'Server request sent'}
                </p>
                <p className="text-[11px] text-stone-600 truncate">
                  Reason: {activeCalls[0]!.reason}
                </p>
              </div>
            </div>
            <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-white text-stone-800 border border-stone-200 shrink-0">
              {activeCalls[0]!.status}
            </span>
          </div>
        )}

        {orders.length === 0 ? (
          <div className="rounded-2xl bg-white border border-stone-200/80 p-6 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-stone-100 border border-stone-200/60 flex items-center justify-center mx-auto text-stone-700">
              <HugeiconsIcon icon={RestaurantIcon} className="w-6 h-6" strokeWidth={1.5} />
            </div>
            <div>
              <h2 className="font-serif text-xl text-stone-900">No active orders yet</h2>
              <p className="mt-1 text-xs text-stone-500">
                Browse the menu to send fresh dishes straight to the kitchen.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate(`/t/${token}/menu`)}
              className="px-5 py-2.5 rounded-xl bg-stone-900 text-white text-xs font-semibold cursor-pointer"
            >
              Browse Menu
            </button>
          </div>
        ) : (
          orders.map((order) => {
            const stepIndex = STATUS_STEP_INDEX[order.status];
            const balance = computeOrderPaymentBalances(order.totalPaise, order.payments);
            const paidAmount =
              order.paymentStatus === 'paid'
                ? order.totalPaise
                : (order.paidPaise ?? balance.paidPaise);
            const remainingAmount =
              order.paymentStatus === 'paid' ? 0 : (order.remainingPaise ?? balance.remainingPaise);
            const capturedShares = order.payments.filter((p) => p.status === 'captured');
            const paymentBadge = PAYMENT_BADGE_MAP[order.paymentStatus];
            const canPayOnline =
              order.status !== 'cancelled' && order.paymentStatus !== 'paid' && remainingAmount > 0;
            const splitWays = splitWaysByOrder[order.id] ?? 2;
            const equalShareAmounts =
              remainingAmount > 0 ? computeEqualSplitShares(remainingAmount, splitWays) : [];
            const mySharePaise = equalShareAmounts[0] ?? remainingAmount;
            const isSplitExpanded = splitPanelOrderId === order.id;

            return (
              <article
                key={order.id}
                className="rounded-2xl bg-white border border-stone-200/80 shadow-2xs p-4 space-y-3.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-serif text-lg font-medium text-stone-900">
                        {order.orderNumber}
                      </h2>
                      {order.tokenNumber && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-stone-900 text-white">
                          Token {order.tokenNumber}
                        </span>
                      )}
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${paymentBadge.style}`}
                      >
                        {order.paymentStatus !== 'paid' && paidAmount > 0
                          ? `Partial • Due ${formatPaiseInr(remainingAmount)}`
                          : paymentBadge.label}
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-500 mt-0.5">
                      {new Date(order.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                      {order.guestName ? ` • ${order.guestName}` : ''}
                    </p>
                  </div>
                  <span className="text-sm font-semibold text-stone-900">
                    {formatPaiseInr(order.totalPaise)}
                  </span>
                </div>

                {/* Progress Stepper */}
                {order.status === 'cancelled' ? (
                  <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
                    Order cancelled
                    {order.cancelReason ? ` — ${order.cancelReason}` : ''}
                  </div>
                ) : (
                  <div className="grid grid-cols-5 gap-1 pt-1">
                    {KITCHEN_STEPS.map((step, idx) => {
                      const reached = idx <= stepIndex;
                      return (
                        <div key={step.key} className="flex flex-col items-center gap-1">
                          <div
                            className={`h-1.5 w-full rounded-full transition-colors ${
                              reached ? 'bg-stone-900' : 'bg-stone-200'
                            }`}
                          />
                          <span
                            className={`text-[10px] ${
                              reached ? 'font-semibold text-stone-900' : 'text-stone-400'
                            }`}
                          >
                            {step.label}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Items */}
                <div className="divide-y divide-stone-100 border-t border-b border-stone-100 py-1">
                  {order.items.map((line) => (
                    <div key={line.id} className="py-2 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-stone-900">
                          {line.quantity}× {line.itemName}
                        </p>
                        {line.selectedModifiers.length > 0 && (
                          <p className="text-[11px] text-stone-500">
                            {line.selectedModifiers.map((m) => m.optionName).join(', ')}
                          </p>
                        )}
                        <span className="inline-block mt-0.5 text-[10px] capitalize px-1.5 py-0.5 rounded bg-stone-100 text-stone-600">
                          {line.kitchenStatus}
                        </span>
                      </div>
                      <span className="text-xs font-medium text-stone-700 shrink-0">
                        {formatPaiseInr(line.lineTotalPaise)}
                      </span>
                    </div>
                  ))}
                </div>

                {/* GST Bill Breakdown */}
                <div className="space-y-1 text-[11px] text-stone-500">
                  <div className="flex justify-between">
                    <span>Subtotal</span>
                    <span>{formatPaiseInr(order.subtotalPaise)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>CGST + SGST ({(order.gstRateBps / 100).toFixed(1)}%)</span>
                    <span>{formatPaiseInr(order.taxPaise)}</span>
                  </div>
                  {order.discountPaise > 0 && (
                    <div className="flex justify-between text-emerald-700 font-medium">
                      <span>Loyalty Reward Discount</span>
                      <span>−{formatPaiseInr(order.discountPaise)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-xs font-semibold text-stone-900 pt-1">
                    <span>Total</span>
                    <span>{formatPaiseInr(order.totalPaise)}</span>
                  </div>
                  {paidAmount > 0 && order.paymentStatus !== 'paid' && (
                    <>
                      <div className="flex justify-between text-emerald-700 font-medium">
                        <span>Paid to Date</span>
                        <span>{formatPaiseInr(paidAmount)}</span>
                      </div>
                      <div className="flex justify-between text-stone-900 font-semibold">
                        <span>Balance Due</span>
                        <span>{formatPaiseInr(remainingAmount)}</span>
                      </div>
                    </>
                  )}
                  {capturedShares.length > 0 && (
                    <div className="pt-1 flex flex-wrap gap-1.5">
                      {capturedShares.map((share, idx) => (
                        <span
                          key={share.id}
                          className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-medium text-emerald-800"
                        >
                          {share.splitLabel || `Share ${idx + 1}`}:{' '}
                          {formatPaiseInr(share.amountPaise)}
                        </span>
                      ))}
                    </div>
                  )}
                  {((order.loyaltyPointsRedeemed ?? 0) > 0 ||
                    (order.loyaltyPointsEarned ?? 0) > 0) && (
                    <div className="pt-1 flex flex-wrap items-center gap-1.5">
                      {(order.loyaltyPointsRedeemed ?? 0) > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[10px] font-semibold text-amber-800">
                          −{order.loyaltyPointsRedeemed} pts redeemed
                        </span>
                      )}
                      {(order.loyaltyPointsEarned ?? 0) > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-800">
                          +{order.loyaltyPointsEarned} pts earned
                        </span>
                      )}
                    </div>
                  )}
                </div>

                {canPayOnline && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={payingOrderId === order.id}
                      onClick={() => handleRetryOnlinePayment(order)}
                      className="w-full py-2.5 rounded-xl bg-[#FFE862] hover:bg-[#ffe13d] disabled:opacity-60 text-stone-900 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <HugeiconsIcon icon={CreditCardIcon} className="w-4 h-4" strokeWidth={1.5} />
                      <span>
                        {payingOrderId === order.id
                          ? 'Opening Razorpay Checkout...'
                          : order.paymentStatus === 'pending_online' ||
                              order.paymentStatus === 'failed'
                            ? `Complete Online Payment • ${formatPaiseInr(remainingAmount)}`
                            : `Pay Online Now • ${formatPaiseInr(remainingAmount)}`}
                      </span>
                    </button>

                    {remainingAmount >= 200 && (
                      <button
                        type="button"
                        onClick={() =>
                          setSplitPanelOrderId((prev) => (prev === order.id ? null : order.id))
                        }
                        className="w-full py-2 rounded-xl border border-stone-200 bg-stone-50 hover:bg-stone-100 text-stone-800 text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <HugeiconsIcon
                          icon={DivideSignIcon}
                          className="w-3.5 h-3.5"
                          strokeWidth={1.5}
                        />
                        <span>
                          {isSplitExpanded ? 'Hide Split Options' : 'Split Bill Online (2–6x)'}
                        </span>
                      </button>
                    )}

                    {isSplitExpanded && remainingAmount >= 200 && (
                      <div className="rounded-xl border border-stone-200 bg-stone-50/80 p-3 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-stone-700">
                            Split remaining balance:
                          </span>
                          <div className="flex items-center gap-1">
                            {[2, 3, 4, 5, 6].map((ways) => (
                              <button
                                key={ways}
                                type="button"
                                onClick={() =>
                                  setSplitWaysByOrder((prev) => ({ ...prev, [order.id]: ways }))
                                }
                                className={`px-2 py-1 rounded-lg text-[11px] font-semibold border cursor-pointer ${
                                  splitWays === ways
                                    ? 'bg-stone-900 text-white border-stone-900'
                                    : 'bg-white text-stone-700 border-stone-200'
                                }`}
                              >
                                {ways}x
                              </button>
                            ))}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={payingOrderId === order.id || mySharePaise < 100}
                          onClick={() =>
                            handleRetryOnlinePayment(order, {
                              amountPaise: mySharePaise,
                              splitLabel: `Table Split (${splitWays}-way)`,
                            })
                          }
                          className="w-full py-2 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <HugeiconsIcon
                            icon={CreditCardIcon}
                            className="w-3.5 h-3.5"
                            strokeWidth={1.5}
                          />
                          <span>Pay Your Split Share • {formatPaiseInr(mySharePaise)}</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })
        )}

        {/* Quick Floor Actions */}
        {table && (
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setWaiterCallOpen(true)}
              className="py-3 px-3 rounded-2xl bg-white border border-stone-200/80 hover:border-stone-300 text-xs font-semibold text-stone-800 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <HugeiconsIcon icon={Notification01Icon} className="w-4 h-4" strokeWidth={1.5} />
              <span>Call Waiter</span>
            </button>
            <button
              type="button"
              onClick={() => {
                api
                  .createWaiterCall({ token, reason: 'bill' })
                  .then((res) => {
                    toast.success(
                      res.deduplicated ? 'Bill already requested' : 'Bill requested',
                      'Your server is preparing your check.',
                    );
                    waiterStatusQuery.refetch();
                  })
                  .catch((err) => {
                    toast.error(
                      'Could not request bill',
                      err instanceof ApiError ? err.problem.detail : 'Please ask your waiter.',
                    );
                  });
              }}
              className="py-3 px-3 rounded-2xl bg-white border border-stone-200/80 hover:border-stone-300 text-xs font-semibold text-stone-800 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <HugeiconsIcon icon={Invoice01Icon} className="w-4 h-4" strokeWidth={1.5} />
              <span>Request Bill</span>
            </button>
          </div>
        )}

        {/* Post-Meal Tipping & Google Review Transition */}
        {orders.length > 0 && (showTipCard || showReviewCard) && (
          <section className="pt-2 space-y-2.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 px-1">
              After your meal
            </p>

            {showTipCard && (
              <button
                type="button"
                onClick={() => navigate(`/t/${token}/staff`)}
                className="w-full text-left p-4 rounded-2xl bg-white border border-stone-200/80 hover:border-stone-300 shadow-2xs flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#FFE862]/30 border border-[#FFE862]/60 flex items-center justify-center text-stone-900 shrink-0">
                    <HugeiconsIcon icon={FavouriteIcon} className="w-5 h-5" strokeWidth={1.5} />
                  </div>
                  <div>
                    <h3 className="font-serif text-base font-medium text-stone-900">
                      Loved the service?
                    </h3>
                    <p className="text-xs text-stone-500 mt-0.5">
                      Tip your waitstaff directly via 0%-cut P2P UPI
                    </p>
                  </div>
                </div>
                <HugeiconsIcon
                  icon={ArrowRight01Icon}
                  className="w-4 h-4 text-stone-400 shrink-0"
                  strokeWidth={1.5}
                />
              </button>
            )}

            {showReviewCard && (
              <button
                type="button"
                onClick={handleReviewTap}
                className="w-full text-left p-4 rounded-2xl bg-white border border-stone-200/80 hover:border-stone-300 shadow-2xs flex items-center justify-between gap-3 cursor-pointer"
              >
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-stone-100 border border-stone-200 flex items-center justify-center text-stone-800 shrink-0">
                    <HugeiconsIcon icon={StarIcon} className="w-5 h-5" strokeWidth={1.5} />
                  </div>
                  <div>
                    <h3 className="font-serif text-base font-medium text-stone-900">
                      Review {restaurant.name}
                    </h3>
                    <p className="text-xs text-stone-500 mt-0.5">
                      Share your dining experience on Google Reviews
                    </p>
                  </div>
                </div>
                <HugeiconsIcon
                  icon={CheckmarkCircle02Icon}
                  className="w-4 h-4 text-stone-400 shrink-0"
                  strokeWidth={1.5}
                />
              </button>
            )}
          </section>
        )}

        <footer className="pt-4 text-center">
          <GlupLogo size="md" tone="dark" className="mx-auto" />
        </footer>
      </div>

      <WaiterCallSheet
        isOpen={waiterCallOpen}
        onClose={() => setWaiterCallOpen(false)}
        token={token}
        tableNumber={table?.tableNumber}
        onSuccess={() => {
          waiterStatusQuery.refetch();
        }}
      />
    </main>
  );
};
