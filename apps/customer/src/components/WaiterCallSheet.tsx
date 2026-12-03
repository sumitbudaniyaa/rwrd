import React, { useEffect, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Invoice01Icon,
  Notification01Icon,
  RestaurantIcon,
} from '@hugeicons/core-free-icons';
import type { WaiterCallDTO, WaiterCallReason } from '@tiptable/shared';
import { useToast } from '@tiptable/ui';
import { ApiError, api } from '../services/api.js';

interface WaiterCallSheetProps {
  isOpen: boolean;
  onClose: () => void;
  token: string;
  tableNumber?: string | null | undefined;
  defaultReason?: WaiterCallReason;
  onSuccess?: (call: WaiterCallDTO) => void;
}

const REASON_OPTIONS: Array<{
  reason: WaiterCallReason;
  label: string;
  hint: string;
}> = [
  { reason: 'assistance', label: 'Need Assistance', hint: 'Bring a server to your table' },
  { reason: 'water', label: 'Refill Water', hint: 'Request fresh water or ice' },
  { reason: 'cutlery', label: 'Cutlery / Napkins', hint: 'Plates, spoons, or tissues' },
  { reason: 'bill', label: 'Request Bill', hint: 'Prepare final check & close table' },
];

export const WaiterCallSheet: React.FC<WaiterCallSheetProps> = ({
  isOpen,
  onClose,
  token,
  tableNumber,
  defaultReason = 'assistance',
  onSuccess,
}) => {
  const toast = useToast();
  const [selectedReason, setSelectedReason] = useState<WaiterCallReason>(defaultReason);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sentCall, setSentCall] = useState<{ call: WaiterCallDTO; deduplicated: boolean } | null>(
    null,
  );

  useEffect(() => {
    if (isOpen) {
      setSelectedReason(defaultReason);
      setErrorMessage(null);
      setSentCall(null);
    }
  }, [isOpen, defaultReason]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || submitting) return;
    setSubmitting(true);
    setErrorMessage(null);

    try {
      const response = await api.createWaiterCall({
        token,
        reason: selectedReason,
        note: note.trim() ? note.trim() : undefined,
      });
      setSentCall(response);
      toast.success(
        response.deduplicated ? 'Waiter request updated' : 'Waiter notified',
        selectedReason === 'bill'
          ? 'Your server is preparing your check.'
          : 'A team member will be at your table shortly.',
      );
      setNote('');
      onSuccess?.(response.call);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.problem.detail || err.message
          : 'Could not notify waitstaff right now. Please try again.';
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
      aria-labelledby="waiter-call-title"
    >
      <div className="w-full max-w-[420px] rounded-t-3xl sm:rounded-3xl bg-[#FAFAF9] border border-stone-200 shadow-xl p-5 pb-6 animate-in slide-in-from-bottom duration-200">
        <div className="flex items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-xl bg-[#FFE862]/30 border border-[#FFE862]/60 flex items-center justify-center text-stone-900 shrink-0">
              <HugeiconsIcon icon={Notification01Icon} className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <div>
              <h2
                id="waiter-call-title"
                className="font-serif text-xl font-normal text-stone-900 leading-tight"
              >
                Call Waiter
              </h2>
              <p className="text-xs text-stone-500 font-sans">
                {tableNumber ? `Table ${tableNumber}` : 'Send a quick request to your server'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close waiter call modal"
            className="w-8 h-8 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center cursor-pointer transition-colors"
          >
            <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {sentCall ? (
          <div className="rounded-2xl bg-white border border-stone-200/80 p-4 text-center space-y-3">
            <div className="w-11 h-11 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center mx-auto">
              <HugeiconsIcon icon={CheckmarkCircle02Icon} className="w-6 h-6" strokeWidth={1.5} />
            </div>
            <div>
              <p className="font-serif text-lg text-stone-900">
                {sentCall.deduplicated ? 'Request already active' : 'Server notified'}
              </p>
              <p className="mt-1 text-xs text-stone-500 font-sans">
                {sentCall.call.reason === 'bill'
                  ? 'Your table has been marked for billing and your server is on the way.'
                  : 'Someone from the floor team will assist you shortly.'}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-2">
              {REASON_OPTIONS.map((opt) => {
                const active = selectedReason === opt.reason;
                const icon = opt.reason === 'bill' ? Invoice01Icon : RestaurantIcon;
                return (
                  <button
                    key={opt.reason}
                    type="button"
                    onClick={() => setSelectedReason(opt.reason)}
                    className={`text-left p-3 rounded-2xl border transition-all cursor-pointer ${
                      active
                        ? 'bg-[#FFE862]/25 border-stone-900 shadow-2xs'
                        : 'bg-white border-stone-200/80 hover:border-stone-300'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 mb-1">
                      <HugeiconsIcon
                        icon={icon}
                        className="w-4 h-4 text-stone-800"
                        strokeWidth={1.5}
                      />
                      <span className="text-xs font-semibold text-stone-900">{opt.label}</span>
                    </div>
                    <p className="text-[11px] text-stone-500 leading-snug">{opt.hint}</p>
                  </button>
                );
              })}
            </div>

            <div>
              <label
                htmlFor="waiter-call-note"
                className="block text-[11px] font-medium text-stone-600 mb-1"
              >
                Optional note
              </label>
              <input
                id="waiter-call-note"
                type="text"
                maxLength={250}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Two extra glasses, hot water..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-stone-200 text-xs text-stone-900 placeholder:text-stone-400 focus:border-stone-900"
              />
            </div>

            {errorMessage && (
              <p role="alert" className="text-xs text-rose-600 font-medium">
                {errorMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-60 text-white text-xs font-semibold tracking-wide cursor-pointer transition-all"
            >
              {submitting ? 'Sending request...' : 'Notify Server'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
