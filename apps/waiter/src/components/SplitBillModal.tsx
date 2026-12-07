import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Cancel01Icon,
  CheckmarkCircle02Icon,
  DivideSignIcon,
  UserMultiple02Icon,
} from '@hugeicons/core-free-icons';
import {
  computeEqualSplitShares,
  computeItemSplitAmountPaise,
  computeOrderPaymentBalances,
  formatPaiseInr,
  type OrderDTO,
  type OrderPaymentProvider,
  type SplitPaymentTenderInput,
} from '@tiptable/shared';
import { useToast } from '@tiptable/ui';
import { useAuth } from '../context/AuthContext.js';
import { api } from '../services/api.js';

type CounterProvider = Extract<
  OrderPaymentProvider,
  'counter_cash' | 'counter_upi' | 'counter_card'
>;

interface SplitBillModalProps {
  order: OrderDTO | null;
  onClose: () => void;
  onSettled?: (updatedOrder: OrderDTO) => void;
}

const PROVIDER_LABELS: Record<CounterProvider, string> = {
  counter_cash: 'Cash',
  counter_upi: 'UPI',
  counter_card: 'Card POS',
};

export const SplitBillModal: React.FC<SplitBillModalProps> = ({ order, onClose, onSettled }) => {
  const { restaurant } = useAuth();
  const restaurantId = restaurant?.id || '';
  const queryClient = useQueryClient();
  const toast = useToast();

  const [mode, setMode] = useState<'equal' | 'items'>('equal');
  const [splitCount, setSplitCount] = useState<number>(2);
  const [shareProviders, setShareProviders] = useState<Record<number, CounterProvider>>({});
  const [selectedShares, setSelectedShares] = useState<Record<number, boolean>>({});

  // Item-wise state
  const [itemSplitQuantities, setItemSplitQuantities] = useState<Record<string, number>>({});
  const [itemSplitLabel, setItemSplitLabel] = useState<string>('Guest Share');
  const [itemProvider, setItemProvider] = useState<CounterProvider>('counter_upi');

  useEffect(() => {
    setMode('equal');
    setSplitCount(2);
    setShareProviders({});
    setSelectedShares({ 0: true, 1: true });
    setItemSplitQuantities({});
    setItemSplitLabel('Guest Share');
    setItemProvider('counter_upi');
  }, [order?.id]);

  const { paidPaise, remainingPaise } = useMemo(() => {
    if (!order) return { paidPaise: 0, remainingPaise: 0 };
    return computeOrderPaymentBalances(order.totalPaise, order.payments);
  }, [order]);

  const equalShares = useMemo(
    () => (remainingPaise > 0 ? computeEqualSplitShares(remainingPaise, splitCount) : []),
    [remainingPaise, splitCount],
  );

  const selectedEqualIndices = useMemo(() => {
    return equalShares.map((_, index) => index).filter((index) => selectedShares[index] !== false);
  }, [equalShares, selectedShares]);

  const selectedEqualTotalPaise = useMemo(
    () => selectedEqualIndices.reduce((sum, index) => sum + (equalShares[index] ?? 0), 0),
    [equalShares, selectedEqualIndices],
  );

  const itemSplitAmountPaise = useMemo(() => {
    if (!order || remainingPaise <= 0) return 0;
    const selectedItems = order.items
      .map((item) => ({
        lineTotalPaise: item.lineTotalPaise,
        itemQuantity: item.quantity,
        splitQuantity: itemSplitQuantities[item.id] ?? 0,
      }))
      .filter((entry) => entry.splitQuantity > 0);
    if (selectedItems.length === 0) return 0;
    return computeItemSplitAmountPaise({
      orderSubtotalPaise: order.subtotalPaise,
      orderTotalPaise: order.totalPaise,
      alreadyPaidPaise: paidPaise,
      selectedItems,
    });
  }, [order, paidPaise, remainingPaise, itemSplitQuantities]);

  const splitMutation = useMutation({
    mutationFn: (payload: {
      mode: 'equal' | 'items' | 'custom';
      payments: SplitPaymentTenderInput[];
    }) => api.recordSplitPayments(restaurantId, order!.id, payload),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'orders', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'floor', restaurantId] });
      const stillDue = res.order.remainingPaise ?? 0;
      toast.success(
        stillDue === 0 ? 'Bill Fully Settled' : 'Partial Split Captured',
        stillDue === 0
          ? `${res.order.orderNumber} paid in full`
          : `${formatPaiseInr(res.order.paidPaise ?? 0)} paid · ${formatPaiseInr(stillDue)} remaining`,
      );
      onSettled?.(res.order);
      onClose();
    },
    onError: (err) => {
      toast.error(
        'Split Settlement Failed',
        err instanceof Error ? err.message : 'Unable to capture split payment',
      );
    },
  });

  if (!order) return null;

  const capturedPayments = order.payments.filter((p) => p.status === 'captured');

  const handleSplitCountChange = (count: number) => {
    const safeCount = Math.max(2, Math.min(12, count));
    setSplitCount(safeCount);
    const nextSelected: Record<number, boolean> = {};
    for (let i = 0; i < safeCount; i += 1) {
      nextSelected[i] = true;
    }
    setSelectedShares(nextSelected);
  };

  const handleSubmitEqualSplit = () => {
    if (selectedEqualIndices.length === 0) {
      toast.warning('Select At Least One Share', 'Pick one or more guest shares to capture.');
      return;
    }
    const payments: SplitPaymentTenderInput[] = selectedEqualIndices.map((index) => ({
      provider: shareProviders[index] ?? 'counter_cash',
      amountPaise: equalShares[index]!,
      splitLabel: `Guest ${index + 1} (${splitCount}-way)`,
    }));
    splitMutation.mutate({ mode: 'equal', payments });
  };

  const handleSubmitItemSplit = () => {
    if (itemSplitAmountPaise <= 0) {
      toast.warning('Select Dish Quantities', 'Pick at least one item quantity for this share.');
      return;
    }
    const splitItems = order.items
      .filter((item) => (itemSplitQuantities[item.id] ?? 0) > 0)
      .map((item) => ({
        orderItemId: item.id,
        itemName: item.itemName,
        quantity: itemSplitQuantities[item.id]!,
        amountPaise: Math.round(
          (item.lineTotalPaise * itemSplitQuantities[item.id]!) / item.quantity,
        ),
      }));

    splitMutation.mutate({
      mode: 'items',
      payments: [
        {
          provider: itemProvider,
          amountPaise: itemSplitAmountPaise,
          splitLabel: itemSplitLabel.trim() || 'Item Split',
          splitItems,
        },
      ],
    });
  };

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-950/45 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Split bill for ${order.orderNumber}`}
    >
      <div className="bg-white rounded-2xl border border-stone-200 shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <HugeiconsIcon icon={DivideSignIcon} size={18} strokeWidth={1.5} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-stone-900">
                Split Bill — {order.orderNumber}
              </h2>
              <p className="text-xs text-stone-500">
                Total {formatPaiseInr(order.totalPaise)} · Paid {formatPaiseInr(paidPaise)} ·{' '}
                <span className="font-semibold text-amber-700">
                  Due {formatPaiseInr(remainingPaise)}
                </span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close split bill dialog"
            className="p-2 rounded-lg text-stone-500 hover:bg-stone-100"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.5} />
          </button>
        </div>

        <div className="px-5 py-3 bg-stone-50 border-b border-stone-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1 bg-stone-200/70 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setMode('equal')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'equal' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'
              }`}
            >
              <HugeiconsIcon icon={UserMultiple02Icon} size={14} strokeWidth={1.5} />
              Equal Group Split
            </button>
            <button
              type="button"
              onClick={() => setMode('items')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'items' ? 'bg-white text-stone-900 shadow-sm' : 'text-stone-600'
              }`}
            >
              By Items Ordered
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {capturedPayments.length > 0 && (
            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 space-y-1">
              <p className="text-[11px] font-semibold text-emerald-800 uppercase tracking-wide">
                Already Captured ({capturedPayments.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {capturedPayments.map((p, idx) => (
                  <span
                    key={p.id}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white text-emerald-800 border border-emerald-200 text-[11px] font-medium"
                  >
                    {p.splitLabel || `Share ${idx + 1}`}: {formatPaiseInr(p.amountPaise)}
                  </span>
                ))}
              </div>
            </div>
          )}

          {remainingPaise <= 0 ? (
            <div className="py-10 text-center text-sm text-emerald-700 font-medium">
              This order is already paid in full.
            </div>
          ) : mode === 'equal' ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-stone-700">Split Ways:</span>
                <div className="flex items-center gap-1.5">
                  {[2, 3, 4, 5, 6].map((ways) => (
                    <button
                      key={ways}
                      type="button"
                      onClick={() => handleSplitCountChange(ways)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        splitCount === ways
                          ? 'bg-stone-900 text-white border-stone-900'
                          : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                      }`}
                    >
                      {ways}x
                    </button>
                  ))}
                  <input
                    type="number"
                    min={2}
                    max={12}
                    aria-label="Custom split ways"
                    value={splitCount}
                    onChange={(e) => handleSplitCountChange(Number(e.target.value) || 2)}
                    className="w-16 px-2.5 py-1.5 rounded-lg border border-stone-200 text-xs font-semibold text-center"
                  />
                </div>
              </div>

              <div className="space-y-2">
                {equalShares.map((sharePaise, index) => {
                  const isChecked = selectedShares[index] !== false;
                  const provider = shareProviders[index] ?? 'counter_cash';
                  return (
                    <div
                      key={index}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3 ${
                        isChecked
                          ? 'border-stone-300 bg-white'
                          : 'border-stone-200 bg-stone-50 opacity-70'
                      }`}
                    >
                      <label className="flex items-center gap-2.5 cursor-pointer flex-1">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) =>
                            setSelectedShares((prev) => ({ ...prev, [index]: e.target.checked }))
                          }
                          className="rounded border-stone-300 text-indigo-600 focus:ring-indigo-500"
                        />
                        <div>
                          <p className="text-xs font-semibold text-stone-900">Guest {index + 1}</p>
                          <p className="text-[11px] text-stone-500">
                            {isChecked ? 'Collecting now' : 'Leave unpaid for now'}
                          </p>
                        </div>
                      </label>

                      <span className="text-sm font-bold text-stone-900 tabular-nums">
                        {formatPaiseInr(sharePaise)}
                      </span>

                      <select
                        aria-label={`Payment method for Guest ${index + 1}`}
                        value={provider}
                        disabled={!isChecked}
                        onChange={(e) =>
                          setShareProviders((prev) => ({
                            ...prev,
                            [index]: e.target.value as CounterProvider,
                          }))
                        }
                        className="px-2.5 py-1.5 rounded-lg border border-stone-200 bg-white text-xs font-medium"
                      >
                        {(Object.keys(PROVIDER_LABELS) as CounterProvider[]).map((key) => (
                          <option key={key} value={key}>
                            {PROVIDER_LABELS[key]}
                          </option>
                        ))}
                      </select>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-stone-600">Share Label</span>
                  <input
                    type="text"
                    value={itemSplitLabel}
                    maxLength={80}
                    onChange={(e) => setItemSplitLabel(e.target.value)}
                    placeholder="e.g. Seat 2 / Rahul"
                    className="w-full px-3 py-1.5 rounded-xl border border-stone-200 text-xs"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] font-semibold text-stone-600">Tender Method</span>
                  <select
                    aria-label="Item split payment method"
                    value={itemProvider}
                    onChange={(e) => setItemProvider(e.target.value as CounterProvider)}
                    className="w-full px-3 py-1.5 rounded-xl border border-stone-200 bg-white text-xs font-medium"
                  >
                    {(Object.keys(PROVIDER_LABELS) as CounterProvider[]).map((key) => (
                      <option key={key} value={key}>
                        {PROVIDER_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="space-y-2">
                {order.items.map((item) => {
                  const qtySelected = itemSplitQuantities[item.id] ?? 0;
                  return (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-stone-200 p-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-stone-900 truncate">
                          {item.itemName}
                        </p>
                        <p className="text-[11px] text-stone-500">
                          {item.quantity} ordered · {formatPaiseInr(item.lineTotalPaise)} (pre-tax)
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setItemSplitQuantities((prev) => ({
                              ...prev,
                              [item.id]: Math.max(0, (prev[item.id] ?? 0) - 1),
                            }))
                          }
                          aria-label={`Decrease split quantity for ${item.itemName}`}
                          className="w-7 h-7 rounded-lg border border-stone-200 text-xs font-bold hover:bg-stone-100"
                        >
                          -
                        </button>
                        <span className="w-8 text-center text-xs font-bold tabular-nums">
                          {qtySelected}/{item.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setItemSplitQuantities((prev) => ({
                              ...prev,
                              [item.id]: Math.min(item.quantity, (prev[item.id] ?? 0) + 1),
                            }))
                          }
                          aria-label={`Increase split quantity for ${item.itemName}`}
                          className="w-7 h-7 rounded-lg border border-stone-200 text-xs font-bold hover:bg-stone-100"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-stone-200 bg-stone-50 flex items-center justify-between gap-3">
          <div className="text-xs">
            <span className="text-stone-500">Collecting now: </span>
            <span className="text-sm font-bold text-stone-900">
              {formatPaiseInr(mode === 'equal' ? selectedEqualTotalPaise : itemSplitAmountPaise)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-2 rounded-xl border border-stone-200 bg-white text-xs font-semibold text-stone-700 hover:bg-stone-100"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={
                remainingPaise <= 0 ||
                splitMutation.isPending ||
                (mode === 'equal' ? selectedEqualTotalPaise <= 0 : itemSplitAmountPaise <= 0)
              }
              onClick={mode === 'equal' ? handleSubmitEqualSplit : handleSubmitItemSplit}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold hover:bg-stone-800 disabled:opacity-45"
            >
              <HugeiconsIcon icon={CheckmarkCircle02Icon} size={15} strokeWidth={1.5} />
              {splitMutation.isPending ? 'Recording...' : 'Record Split Payment'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
