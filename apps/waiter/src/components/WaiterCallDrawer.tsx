import React from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  BellDotIcon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Clock01Icon,
  Notification01Icon,
} from '@hugeicons/core-free-icons';
import { WAITER_CALL_REASON_METADATA, type WaiterCallDTO } from '@tiptable/shared';

interface WaiterCallDrawerProps {
  open: boolean;
  calls: WaiterCallDTO[];
  busyCallId: string | null;
  onClose: () => void;
  onRespond: (callId: string, action: 'acknowledge' | 'resolve') => void;
}

function formatRelativeAge(isoDate: string): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  return `${Math.floor(diffMin / 60)}h ${diffMin % 60}m ago`;
}

export const WaiterCallDrawer: React.FC<WaiterCallDrawerProps> = ({
  open,
  calls,
  busyCallId,
  onClose,
  onRespond,
}) => {
  if (!open) return null;

  const sortedCalls = [...calls].sort((a, b) => {
    if (a.status !== b.status) {
      return a.status === 'pending' ? -1 : 1;
    }
    return new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
  });

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-stone-950/35 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Waiter service calls queue"
    >
      <div className="w-full max-w-md bg-white h-full border-l border-stone-200 flex flex-col">
        <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
              <HugeiconsIcon icon={Notification01Icon} size={20} strokeWidth={1.5} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-stone-900">Waiter Calls Queue</h2>
              <p className="text-xs text-stone-500">
                {sortedCalls.filter((c) => c.status === 'pending').length} pending ·{' '}
                {sortedCalls.length} active
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close waiter call drawer"
            className="p-2 rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-800 transition-colors"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.5} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {sortedCalls.length === 0 ? (
            <div className="text-center py-12 px-4">
              <div className="mx-auto w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-3">
                <HugeiconsIcon icon={CheckmarkCircle02Icon} size={24} strokeWidth={1.5} />
              </div>
              <p className="text-sm font-medium text-stone-900">All clear on the floor</p>
              <p className="text-xs text-stone-500 mt-1">
                No active guest service calls waiting right now.
              </p>
            </div>
          ) : (
            sortedCalls.map((call) => {
              const reasonMeta = WAITER_CALL_REASON_METADATA[call.reason];
              const isPending = call.status === 'pending';
              const isBusy = busyCallId === call.id;

              return (
                <div
                  key={call.id}
                  className={`rounded-xl border p-4 space-y-3 ${
                    isPending ? 'border-amber-300 bg-amber-50/40' : 'border-stone-200 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-stone-900">
                          Table {call.tableNumber}
                        </span>
                        {call.sectionName && (
                          <span className="text-xs text-stone-500">({call.sectionName})</span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 mt-1">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-stone-100 text-stone-700">
                          <HugeiconsIcon icon={BellDotIcon} size={12} strokeWidth={1.5} />
                          {reasonMeta?.label || call.reason}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${
                            isPending
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-indigo-50 text-indigo-700'
                          }`}
                        >
                          {isPending ? 'Pending' : 'Acknowledged'}
                        </span>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 text-xs text-stone-500 whitespace-nowrap">
                      <HugeiconsIcon icon={Clock01Icon} size={13} strokeWidth={1.5} />
                      {formatRelativeAge(call.createdAt)}
                    </span>
                  </div>

                  {call.note && (
                    <p className="text-xs text-stone-700 bg-white border border-stone-200 rounded-lg px-3 py-2">
                      “{call.note}”
                    </p>
                  )}

                  <div className="flex items-center gap-2">
                    {isPending && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onRespond(call.id, 'acknowledge')}
                        className="flex-1 px-3 py-2 rounded-lg border border-stone-300 bg-white text-xs font-semibold text-stone-800 hover:bg-stone-50 disabled:opacity-50 transition-colors"
                      >
                        {isBusy ? 'Updating...' : 'Acknowledge'}
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onRespond(call.id, 'resolve')}
                      className="flex-1 px-3 py-2 rounded-lg bg-stone-900 text-xs font-semibold text-white hover:bg-stone-800 disabled:opacity-50 transition-colors"
                    >
                      {isBusy ? 'Updating...' : 'Resolve Call'}
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
