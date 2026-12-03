import React from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { CheckmarkCircle02Icon, Clock01Icon, FireIcon } from '@hugeicons/core-free-icons';
import type { OrderDTO, OrderItemKitchenStatus, OrderStatus } from '@tiptable/shared';
import { kitchenEnv } from '../config/env.js';

interface KdsTicketCardProps {
  order: OrderDTO;
  nowMs: number;
  canMarkServed: boolean;
  busyOrderId: string | null;
  busyItemId: string | null;
  onUpdateOrderStatus: (
    orderId: string,
    status: Exclude<OrderStatus, 'pending' | 'cancelled'>,
  ) => void;
  onToggleItemStatus: (orderId: string, itemId: string, nextStatus: OrderItemKitchenStatus) => void;
}

function formatPrepTimer(
  createdAtIso: string,
  nowMs: number,
): {
  label: string;
  elapsedMinutes: number;
} {
  const diffSec = Math.max(0, Math.floor((nowMs - new Date(createdAtIso).getTime()) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return {
    label: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
    elapsedMinutes: mins,
  };
}

export const KdsTicketCard: React.FC<KdsTicketCardProps> = ({
  order,
  nowMs,
  canMarkServed,
  busyOrderId,
  busyItemId,
  onUpdateOrderStatus,
  onToggleItemStatus,
}) => {
  const timer = formatPrepTimer(order.createdAt, nowMs);
  const isCompleted = order.status === 'ready' || order.status === 'served';
  const isCritical = !isCompleted && timer.elapsedMinutes >= kitchenEnv.VITE_KDS_CRITICAL_MINUTES;
  const isWarn =
    !isCompleted && !isCritical && timer.elapsedMinutes >= kitchenEnv.VITE_KDS_WARN_MINUTES;

  const cardToneClass = isCritical
    ? 'border-rose-500 bg-rose-950/25'
    : isWarn
      ? 'border-amber-500/80 bg-amber-950/15'
      : order.status === 'ready'
        ? 'border-emerald-500/60 bg-emerald-950/15'
        : 'border-slate-700 bg-slate-900';

  const headerToneClass = isCritical
    ? 'bg-rose-600 text-white'
    : isWarn
      ? 'bg-amber-500 text-slate-950'
      : order.status === 'preparing'
        ? 'bg-sky-600 text-white'
        : order.status === 'ready'
          ? 'bg-emerald-600 text-white'
          : order.status === 'served'
            ? 'bg-slate-800 text-slate-300'
            : 'bg-indigo-600 text-white';

  const isOrderBusy = busyOrderId === order.id;

  return (
    <article
      data-testid={`kds-ticket-${order.orderNumber}`}
      className={`rounded-2xl border overflow-hidden flex flex-col ${cardToneClass}`}
    >
      {/* High-contrast Ticket Header */}
      <div className={`px-4 py-2.5 flex items-center justify-between gap-2 ${headerToneClass}`}>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="text-sm font-extrabold tracking-tight">{order.orderNumber}</span>
            <span className="px-2 py-0.5 rounded-md bg-black/25 text-xs font-bold">
              {order.tableNumber ? `Table ${order.tableNumber}` : 'TAKEAWAY'}
            </span>
          </div>
          {order.guestName && <p className="text-[11px] opacity-90 truncate">{order.guestName}</p>}
        </div>

        <div className="inline-flex items-center gap-1 font-mono text-sm font-bold px-2 py-1 rounded-lg bg-black/25">
          <HugeiconsIcon icon={Clock01Icon} size={14} strokeWidth={1.75} />
          <span>{timer.label}</span>
        </div>
      </div>

      {/* Special Order Instructions */}
      {order.guestNotes && (
        <div className="px-4 py-2 bg-amber-400/15 border-b border-amber-500/30 text-xs font-semibold text-amber-300">
          Kitchen Note: {order.guestNotes}
        </div>
      )}

      {/* Items Checklist */}
      <div className="p-3.5 space-y-2 flex-1">
        {order.items.map((item) => {
          const itemDone = item.kitchenStatus === 'ready' || item.kitchenStatus === 'served';
          const itemPreparing = item.kitchenStatus === 'preparing';
          const canToggle =
            order.status !== 'ready' &&
            order.status !== 'served' &&
            item.kitchenStatus !== 'cancelled' &&
            busyItemId !== item.id;
          const nextItemStatus: OrderItemKitchenStatus = itemDone ? 'preparing' : 'ready';

          return (
            <button
              key={item.id}
              type="button"
              disabled={!canToggle}
              onClick={() => onToggleItemStatus(order.id, item.id, nextItemStatus)}
              aria-label={`Toggle ${item.itemName} ready status`}
              className={`w-full text-left rounded-xl border p-2.5 flex items-start justify-between gap-2 transition-colors ${
                itemDone
                  ? 'border-emerald-500/30 bg-emerald-950/20 text-slate-400'
                  : itemPreparing
                    ? 'border-sky-500/40 bg-sky-950/25 text-white hover:border-sky-400'
                    : 'border-slate-800 bg-slate-950/70 text-white hover:border-slate-600'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <span className="px-2 py-0.5 rounded-md bg-slate-800 text-amber-300 text-xs font-extrabold shrink-0">
                  {item.quantity}x
                </span>
                <div className="min-w-0">
                  <p className={`text-sm font-semibold ${itemDone ? 'line-through' : ''}`}>
                    {item.itemName}
                  </p>
                  {item.selectedModifiers.length > 0 && (
                    <p className="text-xs text-slate-300 mt-0.5">
                      {item.selectedModifiers
                        .map((m) => `${m.optionName}${m.quantity > 1 ? ` x${m.quantity}` : ''}`)
                        .join(', ')}
                    </p>
                  )}
                  {item.specialInstructions && (
                    <p className="text-xs font-semibold text-amber-300 mt-0.5">
                      * {item.specialInstructions}
                    </p>
                  )}
                </div>
              </div>

              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold uppercase shrink-0 ${
                  itemDone
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : itemPreparing
                      ? 'bg-sky-500/20 text-sky-300'
                      : 'bg-slate-800 text-slate-300'
                }`}
              >
                {item.kitchenStatus}
              </span>
            </button>
          );
        })}
      </div>

      {/* Lane Transition Footer */}
      {(order.status === 'pending' ||
        order.status === 'confirmed' ||
        order.status === 'preparing' ||
        (order.status === 'ready' && canMarkServed)) && (
        <div className="p-3 border-t border-slate-800 bg-slate-950/60">
          {(order.status === 'pending' || order.status === 'confirmed') && (
            <button
              type="button"
              disabled={isOrderBusy}
              onClick={() => onUpdateOrderStatus(order.id, 'preparing')}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-sky-500 text-slate-950 text-xs font-extrabold uppercase tracking-wide hover:bg-sky-400 disabled:opacity-50 transition-colors"
            >
              <HugeiconsIcon icon={FireIcon} size={16} strokeWidth={1.75} />
              {isOrderBusy ? 'Updating...' : 'Start Preparing'}
            </button>
          )}

          {order.status === 'preparing' && (
            <button
              type="button"
              disabled={isOrderBusy}
              onClick={() => onUpdateOrderStatus(order.id, 'ready')}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-emerald-500 text-slate-950 text-xs font-extrabold uppercase tracking-wide hover:bg-emerald-400 disabled:opacity-50 transition-colors"
            >
              <HugeiconsIcon icon={CheckmarkCircle02Icon} size={16} strokeWidth={1.75} />
              {isOrderBusy ? 'Updating...' : 'Mark Ready'}
            </button>
          )}

          {order.status === 'ready' && canMarkServed && (
            <button
              type="button"
              disabled={isOrderBusy}
              onClick={() => onUpdateOrderStatus(order.id, 'served')}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 rounded-xl bg-slate-200 text-slate-950 text-xs font-extrabold uppercase tracking-wide hover:bg-white disabled:opacity-50 transition-colors"
            >
              {isOrderBusy ? 'Updating...' : 'Mark Served'}
            </button>
          )}
        </div>
      )}
    </article>
  );
};
