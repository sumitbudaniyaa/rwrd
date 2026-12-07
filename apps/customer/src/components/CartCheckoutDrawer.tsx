import React, { useEffect, useMemo, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Add01Icon,
  Award01Icon,
  Cancel01Icon,
  CreditCardIcon,
  Delete02Icon,
  GiftIcon,
  Remove01Icon,
  Store01Icon,
} from '@hugeicons/core-free-icons';
import {
  ORDER_BOUNDS,
  calculateOrderPricing,
  computeLoyaltyRewardDiscountPaise,
  computeOrderLineTotalPaise,
  formatPaiseInr,
  type OrderDTO,
  type OrderPaymentMode,
  type TableFloorStatus,
} from '@tiptable/shared';
import { useToast } from '@tiptable/ui';
import { useCart } from '../context/CartContext.js';
import { useOptionalDinerLoyalty } from '../context/DinerLoyaltyContext.js';
import { loadRazorpayCheckout } from '../lib/razorpay.js';
import { ApiError, api } from '../services/api.js';

interface CartCheckoutDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  token: string;
  restaurantName: string;
  tableStatus?: TableFloorStatus | undefined;
  onOrderSuccess: (order: OrderDTO) => void;
}

export const CartCheckoutDrawer: React.FC<CartCheckoutDrawerProps> = ({
  isOpen,
  onClose,
  token,
  restaurantName,
  tableStatus,
  onOrderSuccess,
}) => {
  const {
    items,
    totalCount,
    pricingPreview,
    idempotencyKey,
    updateLineQuantity,
    removeLine,
    clearCart,
    toOrderItemsInput,
  } = useCart();
  const loyalty = useOptionalDinerLoyalty();
  const toast = useToast();

  const [paymentMode, setPaymentMode] = useState<OrderPaymentMode>('counter');
  const [guestName, setGuestName] = useState('');
  const [guestNotes, setGuestNotes] = useState('');
  const [selectedRewardId, setSelectedRewardId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setErrorMessage(null);
    }
  }, [isOpen]);

  const activeRewardEvaluation = useMemo(() => {
    if (!loyalty.profile || !selectedRewardId) {
      return { reward: null, discountPaise: 0 };
    }
    const reward = loyalty.rewards.find((r) => r.id === selectedRewardId) ?? null;
    if (!reward || loyalty.profile.pointsBalance < reward.pointsCost) {
      return { reward: null, discountPaise: 0 };
    }
    const matchedFreeLine =
      reward.rewardType === 'free_item' && reward.freeMenuItemId
        ? items.find((line) => line.menuItemId === reward.freeMenuItemId)
        : undefined;
    const discountPaise = computeLoyaltyRewardDiscountPaise({
      rewardType: reward.rewardType,
      discountPaise: reward.discountPaise,
      discountPercent: reward.discountPercent,
      maxDiscountPaise: reward.maxDiscountPaise,
      minOrderPaise: reward.minOrderPaise,
      subtotalPaise: pricingPreview.subtotalPaise,
      freeItemUnitPricePaise: matchedFreeLine?.unitBasePricePaise ?? null,
    });
    if (discountPaise <= 0) {
      return { reward: null, discountPaise: 0 };
    }
    return { reward, discountPaise };
  }, [loyalty.profile, loyalty.rewards, selectedRewardId, items, pricingPreview.subtotalPaise]);

  useEffect(() => {
    if (selectedRewardId && !activeRewardEvaluation.reward) {
      setSelectedRewardId(null);
    }
  }, [selectedRewardId, activeRewardEvaluation.reward]);

  const effectivePricing = useMemo(() => {
    if (activeRewardEvaluation.discountPaise <= 0) {
      return pricingPreview;
    }
    return calculateOrderPricing(
      [pricingPreview.subtotalPaise],
      ORDER_BOUNDS.DEFAULT_GST_BPS,
      activeRewardEvaluation.discountPaise,
    );
  }, [pricingPreview, activeRewardEvaluation.discountPaise]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) {
    return null;
  }

  const launchOnlineCheckout = async (order: OrderDTO) => {
    try {
      const checkout = await api.createRazorpayOrder(order.id, token);
      const RazorpayCtor = await loadRazorpayCheckout();

      const verificationOrder = await new Promise<OrderDTO>((resolve) => {
        let settled = false;
        const instance = new RazorpayCtor({
          key: checkout.keyId,
          amount: checkout.amountPaise,
          currency: checkout.currency,
          name: restaurantName,
          description: `Order ${checkout.orderNumber}`,
          order_id: checkout.gatewayOrderId,
          ...(guestName.trim() ? { prefill: { name: guestName.trim() } } : {}),
          theme: { color: '#1C1917' },
          modal: {
            escape: true,
            backdropclose: true,
            ondismiss: () => {
              if (!settled) {
                settled = true;
                toast.warning(
                  'Payment pending',
                  'Your order is saved. You can retry online payment or settle at the counter.',
                );
                resolve(order);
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
              toast.success('Payment verified', `Order ${verified.order.orderNumber} confirmed.`);
              resolve(verified.order);
            } catch {
              toast.warning(
                'Awaiting payment confirmation',
                'Check the order tracker to confirm or retry payment.',
              );
              resolve(order);
            }
          },
        });

        instance.on('payment.failed', () => {
          if (!settled) {
            settled = true;
            toast.warning(
              'Online payment not completed',
              'Retry online checkout or pay at the counter from your order tracker.',
            );
            resolve(order);
          }
        });

        instance.open();
      });

      onOrderSuccess(verificationOrder);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.problem.detail || err.message
          : err instanceof Error
            ? err.message
            : 'Online checkout could not start.';
      toast.warning('Order placed — payment pending', `${msg} Complete payment from tracker.`);
      onOrderSuccess(order);
    }
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (items.length === 0 || submitting) return;

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const effectiveRewardId = activeRewardEvaluation.reward?.id ?? null;
      const effectiveKey = effectiveRewardId
        ? `${idempotencyKey}:${effectiveRewardId.slice(0, 8)}`
        : idempotencyKey;

      const orderInput = {
        token,
        idempotencyKey: effectiveKey,
        orderType: 'dine_in' as const,
        paymentMode,
        guestName: guestName.trim() ? guestName.trim() : null,
        guestNotes: guestNotes.trim() ? guestNotes.trim() : null,
        ...(effectiveRewardId ? { loyaltyRewardId: effectiveRewardId } : {}),
        items: toOrderItemsInput(),
      };

      const response = loyalty.dinerToken
        ? await api.placeOrder(orderInput, loyalty.dinerToken)
        : await api.placeOrder(orderInput);

      const placedOrder = response.order;
      clearCart();
      setSelectedRewardId(null);
      void loyalty.refreshLoyalty();

      if (paymentMode === 'counter') {
        toast.success(
          'Order sent to kitchen',
          `Order ${placedOrder.orderNumber} • Pay at counter when ready.`,
        );
        onOrderSuccess(placedOrder);
        return;
      }

      await launchOnlineCheckout(placedOrder);
      void loyalty.refreshLoyalty();
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.problem.detail || err.message
          : 'Could not place your order right now. Please try again.';
      setErrorMessage(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-stone-900/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-drawer-title"
    >
      <div className="w-full max-w-[420px] max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#FAFAF9] border border-stone-200 shadow-xl overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 bg-white border-b border-stone-200/70 flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2
              id="cart-drawer-title"
              className="font-serif text-xl font-normal text-stone-900 leading-tight"
            >
              Your Table Cart
            </h2>
            <p className="text-xs text-stone-500 font-sans mt-0.5">
              {totalCount} {totalCount === 1 ? 'item' : 'items'} • {restaurantName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            aria-label="Close cart drawer"
            className="w-8 h-8 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center cursor-pointer"
          >
            <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleCheckout} className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {tableStatus === 'billing' && (
              <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-900">
                Your table currently has an active bill request. Ask your server if you need to add
                fresh items to the check.
              </div>
            )}

            {items.length === 0 ? (
              <div className="rounded-2xl bg-white border border-stone-200/80 p-6 text-center space-y-2">
                <p className="font-serif text-lg text-stone-900">Your cart is empty</p>
                <p className="text-xs text-stone-500">
                  Add dishes from the menu to place a table order.
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-2.5">
                  {items.map((line) => {
                    const lineTotal = computeOrderLineTotalPaise(
                      line.unitBasePricePaise,
                      line.selectedModifiers,
                      line.quantity,
                    ).lineTotalPaise;
                    return (
                      <div
                        key={line.lineKey}
                        className="rounded-2xl bg-white border border-stone-200/80 p-3.5 space-y-2"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-stone-900 truncate">
                              {line.name}
                            </p>
                            {line.selectedModifiers.length > 0 && (
                              <p className="text-[11px] text-stone-500 mt-0.5">
                                {line.selectedModifiers.map((m) => m.optionName).join(', ')}
                              </p>
                            )}
                            {line.specialInstructions && (
                              <p className="text-[11px] italic text-stone-500 mt-0.5">
                                &ldquo;{line.specialInstructions}&rdquo;
                              </p>
                            )}
                          </div>
                          <span className="text-xs font-semibold text-stone-900 shrink-0">
                            {formatPaiseInr(lineTotal)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between pt-1">
                          <button
                            type="button"
                            onClick={() => removeLine(line.lineKey)}
                            className="inline-flex items-center gap-1 text-[11px] text-stone-500 hover:text-rose-600 cursor-pointer"
                          >
                            <HugeiconsIcon
                              icon={Delete02Icon}
                              className="w-3.5 h-3.5"
                              strokeWidth={1.5}
                            />
                            <span>Remove</span>
                          </button>

                          <div className="inline-flex items-center rounded-xl border border-stone-200 bg-[#FAFAF9]">
                            <button
                              type="button"
                              aria-label={`Decrease quantity for ${line.name}`}
                              onClick={() => updateLineQuantity(line.lineKey, -1)}
                              className="p-1.5 text-stone-700 hover:text-stone-900 cursor-pointer"
                            >
                              <HugeiconsIcon
                                icon={Remove01Icon}
                                className="w-3.5 h-3.5"
                                strokeWidth={1.5}
                              />
                            </button>
                            <span className="px-2 text-xs font-semibold text-stone-900 min-w-[20px] text-center">
                              {line.quantity}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase quantity for ${line.name}`}
                              onClick={() => updateLineQuantity(line.lineKey, 1)}
                              className="p-1.5 text-stone-700 hover:text-stone-900 cursor-pointer"
                            >
                              <HugeiconsIcon
                                icon={Add01Icon}
                                className="w-3.5 h-3.5"
                                strokeWidth={1.5}
                              />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Guest notes (DPDP-minimal: no phone/email collected) */}
                <div className="rounded-2xl bg-white border border-stone-200/80 p-3.5 space-y-2.5">
                  <div>
                    <label
                      htmlFor="checkout-guest-name"
                      className="block text-[11px] font-medium text-stone-600 mb-1"
                    >
                      Your name for the table (optional)
                    </label>
                    <input
                      id="checkout-guest-name"
                      type="text"
                      maxLength={100}
                      value={guestName}
                      onChange={(e) => setGuestName(e.target.value)}
                      placeholder="First name only"
                      className="w-full px-3 py-2 rounded-xl bg-[#FAFAF9] border border-stone-200 text-xs text-stone-900 placeholder:text-stone-400 focus:border-stone-900"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="checkout-guest-notes"
                      className="block text-[11px] font-medium text-stone-600 mb-1"
                    >
                      Kitchen / table note (optional)
                    </label>
                    <input
                      id="checkout-guest-notes"
                      type="text"
                      maxLength={500}
                      value={guestNotes}
                      onChange={(e) => setGuestNotes(e.target.value)}
                      placeholder="Serve starters together, allergies..."
                      className="w-full px-3 py-2 rounded-xl bg-[#FAFAF9] border border-stone-200 text-xs text-stone-900 placeholder:text-stone-400 focus:border-stone-900"
                    />
                  </div>
                </div>

                {/* Payment Mode Choice */}
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-600">
                    Payment Preference
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPaymentMode('counter')}
                      className={`text-left p-3 rounded-2xl border transition-all cursor-pointer ${
                        paymentMode === 'counter'
                          ? 'bg-[#FFE862]/25 border-stone-900 shadow-2xs'
                          : 'bg-white border-stone-200/80 hover:border-stone-300'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 mb-1">
                        <HugeiconsIcon
                          icon={Store01Icon}
                          className="w-4 h-4 text-stone-900"
                          strokeWidth={1.5}
                        />
                        <span className="text-xs font-semibold text-stone-900">Pay at Counter</span>
                      </div>
                      <p className="text-[11px] text-stone-500 leading-snug">
                        Pay by cash, UPI, or card after dining
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setPaymentMode('online')}
                      className={`text-left p-3 rounded-2xl border transition-all cursor-pointer ${
                        paymentMode === 'online'
                          ? 'bg-[#FFE862]/25 border-stone-900 shadow-2xs'
                          : 'bg-white border-stone-200/80 hover:border-stone-300'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 mb-1">
                        <HugeiconsIcon
                          icon={CreditCardIcon}
                          className="w-4 h-4 text-stone-900"
                          strokeWidth={1.5}
                        />
                        <span className="text-xs font-semibold text-stone-900">Pay Online</span>
                      </div>
                      <p className="text-[11px] text-stone-500 leading-snug">
                        Instant UPI, card & wallet via Razorpay
                      </p>
                    </button>
                  </div>
                </div>

                {/* Opt-In Repeat-Diner Loyalty Perks */}
                {loyalty.program?.isEnabled && (
                  <div className="rounded-2xl bg-white border border-stone-200/80 p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <HugeiconsIcon
                          icon={Award01Icon}
                          className="w-4 h-4 text-amber-600"
                          strokeWidth={1.5}
                        />
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-700">
                          Loyalty Perks
                        </span>
                      </div>
                      {loyalty.profile ? (
                        <span className="text-[11px] font-semibold text-stone-900 bg-[#FFE862]/40 px-2 py-0.5 rounded-full">
                          {loyalty.profile.pointsBalance} pts available
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={loyalty.openModal}
                          className="text-[11px] font-semibold text-stone-900 underline cursor-pointer"
                        >
                          Sign in with OTP
                        </button>
                      )}
                    </div>

                    {loyalty.profile ? (
                      loyalty.rewards.length === 0 ? (
                        <p className="text-[11px] text-stone-500">
                          Earn {loyalty.program.pointsPer100Inr} pts per ₹100 when this order
                          settles.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {loyalty.rewards.map((reward) => {
                            const hasPoints = loyalty.profile!.pointsBalance >= reward.pointsCost;
                            const meetsMin = pricingPreview.subtotalPaise >= reward.minOrderPaise;
                            const matchedFreeLine =
                              reward.rewardType === 'free_item' && reward.freeMenuItemId
                                ? items.find((line) => line.menuItemId === reward.freeMenuItemId)
                                : undefined;
                            const previewDiscount = computeLoyaltyRewardDiscountPaise({
                              rewardType: reward.rewardType,
                              discountPaise: reward.discountPaise,
                              discountPercent: reward.discountPercent,
                              maxDiscountPaise: reward.maxDiscountPaise,
                              minOrderPaise: reward.minOrderPaise,
                              subtotalPaise: pricingPreview.subtotalPaise,
                              freeItemUnitPricePaise: matchedFreeLine?.unitBasePricePaise ?? null,
                            });
                            const eligible = hasPoints && meetsMin && previewDiscount > 0;
                            const selected = activeRewardEvaluation.reward?.id === reward.id;

                            return (
                              <button
                                key={reward.id}
                                type="button"
                                disabled={!eligible}
                                onClick={() =>
                                  setSelectedRewardId((prev) =>
                                    prev === reward.id ? null : reward.id,
                                  )
                                }
                                className={`w-full text-left p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 transition-all ${
                                  selected
                                    ? 'bg-[#FFE862]/30 border-stone-900 font-semibold'
                                    : eligible
                                      ? 'bg-[#FAFAF9] border-stone-200 hover:border-stone-300 cursor-pointer'
                                      : 'bg-stone-50 border-stone-100 text-stone-400 cursor-not-allowed'
                                }`}
                              >
                                <span className="inline-flex items-center gap-1.5 min-w-0">
                                  <HugeiconsIcon
                                    icon={GiftIcon}
                                    className="w-3.5 h-3.5 shrink-0"
                                    strokeWidth={1.5}
                                  />
                                  <span className="truncate">{reward.title}</span>
                                </span>
                                <span className="text-[11px] shrink-0">
                                  {selected
                                    ? `Applied −${formatPaiseInr(previewDiscount)}`
                                    : eligible
                                      ? `${reward.pointsCost} pts`
                                      : !hasPoints
                                        ? `Need ${reward.pointsCost} pts`
                                        : !meetsMin
                                          ? `Min ${formatPaiseInr(reward.minOrderPaise)}`
                                          : 'Add dish to cart'}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      )
                    ) : (
                      <p className="text-[11px] text-stone-500">
                        Verify via DPDP-consented OTP to earn points & unlock rewards on this table
                        order.
                      </p>
                    )}
                  </div>
                )}

                {/* Estimated GST Breakdown */}
                <div className="rounded-2xl bg-white border border-stone-200/80 p-3.5 space-y-1.5 text-xs">
                  <div className="flex justify-between text-stone-600">
                    <span>Item Subtotal</span>
                    <span>{formatPaiseInr(effectivePricing.subtotalPaise)}</span>
                  </div>
                  <div className="flex justify-between text-stone-500">
                    <span>Estimated GST (CGST + SGST)</span>
                    <span>{formatPaiseInr(effectivePricing.taxPaise)}</span>
                  </div>
                  {effectivePricing.discountPaise > 0 && (
                    <div className="flex justify-between text-emerald-700 font-medium">
                      <span>Loyalty Reward Discount</span>
                      <span>−{formatPaiseInr(effectivePricing.discountPaise)}</span>
                    </div>
                  )}
                  <div className="pt-1.5 border-t border-stone-200/70 flex justify-between font-semibold text-stone-900">
                    <span>Estimated Total</span>
                    <span>{formatPaiseInr(effectivePricing.totalPaise)}</span>
                  </div>
                  <p className="text-[10px] text-stone-400">
                    Final total is verified strictly on the server when placing your order.
                  </p>
                </div>
              </>
            )}

            {errorMessage && (
              <p role="alert" className="text-xs text-rose-600 font-medium">
                {errorMessage}
              </p>
            )}
          </div>

          {items.length > 0 && (
            <div className="p-4 sm:p-5 bg-white border-t border-stone-200/70 shrink-0">
              <button
                type="submit"
                disabled={submitting}
                className="w-full py-3.5 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-60 active:scale-[0.99] text-white text-xs font-semibold tracking-wide cursor-pointer transition-all"
              >
                {submitting
                  ? 'Placing order...'
                  : paymentMode === 'online'
                    ? `Place & Pay Online • ${formatPaiseInr(effectivePricing.totalPaise)}`
                    : `Send Order to Kitchen • ${formatPaiseInr(effectivePricing.totalPaise)}`}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
};
