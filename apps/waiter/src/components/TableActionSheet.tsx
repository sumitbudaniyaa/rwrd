import React, { useEffect, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  AddCircleIcon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Invoice01Icon,
  ReceiptDollarIcon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons';
import type { TableWithSessionDTO } from '@tiptable/shared';

interface TableActionSheetProps {
  table: TableWithSessionDTO | null;
  busyAction: string | null;
  onClose: () => void;
  onSeat: (tableId: string, partySize: number) => Promise<void>;
  onRequestBill: (tableId: string) => Promise<void>;
  onFreeTable: (tableId: string) => Promise<void>;
  onOpenPosOrder: (table: TableWithSessionDTO) => void;
  onOpenSettlement: (table: TableWithSessionDTO) => void;
}

export const TableActionSheet: React.FC<TableActionSheetProps> = ({
  table,
  busyAction,
  onClose,
  onSeat,
  onRequestBill,
  onFreeTable,
  onOpenPosOrder,
  onOpenSettlement,
}) => {
  const [partySize, setPartySize] = useState<number>(table?.seats ?? 2);

  useEffect(() => {
    if (table) {
      setPartySize(table.seats || 2);
    }
  }, [table]);

  if (!table) return null;

  const isSeated = Boolean(table.activeSession);
  const isBilling = table.effectiveStatus === 'billing';
  const presetSizes = Array.from(new Set([2, 4, 6, table.seats])).sort((a, b) => a - b);

  return (
    <div
      className="fixed inset-0 z-40 flex items-end sm:items-center justify-center bg-stone-950/35 p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Table ${table.tableNumber} controls`}
    >
      <div className="w-full sm:max-w-md bg-white rounded-t-2xl sm:rounded-2xl border border-stone-200 p-5 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-semibold text-stone-900">Table {table.tableNumber}</h2>
              <span
                className={`px-2.5 py-0.5 rounded-full text-xs font-medium capitalize ${
                  table.effectiveStatus === 'vacant'
                    ? 'bg-emerald-50 text-emerald-700'
                    : table.effectiveStatus === 'occupied'
                      ? 'bg-indigo-50 text-indigo-700'
                      : table.effectiveStatus === 'billing'
                        ? 'bg-amber-50 text-amber-700'
                        : 'bg-purple-50 text-purple-700'
                }`}
              >
                {table.effectiveStatus}
              </span>
            </div>
            <p className="text-xs text-stone-500 mt-0.5">
              {table.sectionName ? `${table.sectionName} · ` : ''}
              Capacity {table.seats} seats
              {table.pendingCallsCount > 0 ? ` · ${table.pendingCallsCount} open call(s)` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close table controls"
            className="p-2 rounded-lg text-stone-500 hover:bg-stone-100"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.5} />
          </button>
        </div>

        {table.isReserved && !isSeated && (
          <div className="rounded-xl bg-purple-50 border border-purple-200 p-3 text-xs text-purple-900 space-y-0.5">
            <p className="font-semibold">
              Reserved{table.reservationName ? ` for ${table.reservationName}` : ''}
            </p>
            <p className="text-purple-700">
              {table.reservationPartySize ? `Party of ${table.reservationPartySize}` : ''}
              {table.reservationTime ? ` · ${table.reservationTime}` : ''}
              {table.reservationNote ? ` · ${table.reservationNote}` : ''}
            </p>
          </div>
        )}

        {!isSeated ? (
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-xs font-medium text-stone-700 flex items-center gap-1.5">
                <HugeiconsIcon icon={UserGroupIcon} size={15} strokeWidth={1.5} />
                Party Size
              </label>
              <div className="flex flex-wrap gap-2">
                {presetSizes.map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => setPartySize(size)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                      partySize === size
                        ? 'bg-indigo-600 text-white border-indigo-600'
                        : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                    }`}
                  >
                    {size} Guests
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                disabled={busyAction === 'seat'}
                onClick={() => void onSeat(table.id, partySize)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50 transition-colors"
              >
                <HugeiconsIcon icon={CheckmarkCircle02Icon} size={18} strokeWidth={1.5} />
                {busyAction === 'seat' ? 'Seating...' : `Seat Party (${partySize})`}
              </button>
              <button
                type="button"
                onClick={() => onOpenPosOrder(table)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-stone-200 bg-white text-stone-800 text-sm font-medium hover:bg-stone-50 transition-colors"
              >
                <HugeiconsIcon icon={AddCircleIcon} size={18} strokeWidth={1.5} />
                Take POS Order Directly
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-xl bg-stone-50 border border-stone-200 px-3.5 py-2.5 text-xs text-stone-600 flex items-center justify-between">
              <span>
                Active session ({table.activeSession?.partySize ?? table.seats} guests ·{' '}
                {table.activeSession?.openedBy === 'qr' ? 'QR self-joined' : 'Staff seated'})
              </span>
              <span className="font-mono text-stone-800">
                {new Date(table.activeSession!.openedAt).toLocaleTimeString([], {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                onClick={() => onOpenPosOrder(table)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 transition-colors"
              >
                <HugeiconsIcon icon={AddCircleIcon} size={18} strokeWidth={1.5} />
                Add Table POS Order
              </button>

              <button
                type="button"
                onClick={() => onOpenSettlement(table)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-stone-200 bg-white text-stone-900 text-sm font-medium hover:bg-stone-50 transition-colors"
              >
                <HugeiconsIcon icon={ReceiptDollarIcon} size={18} strokeWidth={1.5} />
                View Table Orders & Settle Bill
              </button>

              {!isBilling && (
                <button
                  type="button"
                  disabled={busyAction === 'request-bill'}
                  onClick={() => void onRequestBill(table.id)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-amber-200 bg-amber-50 text-amber-800 text-sm font-medium hover:bg-amber-100 disabled:opacity-50 transition-colors"
                >
                  <HugeiconsIcon icon={Invoice01Icon} size={18} strokeWidth={1.5} />
                  {busyAction === 'request-bill' ? 'Requesting...' : 'Mark Table as Billing'}
                </button>
              )}

              <button
                type="button"
                disabled={busyAction === 'free'}
                onClick={() => void onFreeTable(table.id)}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-rose-200 bg-rose-50 text-rose-700 text-sm font-medium hover:bg-rose-100 disabled:opacity-50 transition-colors"
              >
                {busyAction === 'free' ? 'Freeing Table...' : 'Close Session & Free Table'}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
