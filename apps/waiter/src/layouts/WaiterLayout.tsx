import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  AddCircleIcon,
  GridTableIcon,
  Logout01Icon,
  Notification01Icon,
  ReceiptDollarIcon,
  ShoppingBag02Icon,
  Wifi01Icon,
} from '@hugeicons/core-free-icons';
import { GlupLogo, useToast } from '@tiptable/ui';
import { useAuth } from '../context/AuthContext.js';
import { useRealtime } from '../context/RealtimeContext.js';
import { api } from '../services/api.js';
import { WaiterCallDrawer } from '../components/WaiterCallDrawer.js';
import { PosOrderBuilderModal } from '../components/PosOrderBuilderModal.js';

export const WaiterLayout: React.FC = () => {
  const { user, restaurant, logout } = useAuth();
  const { status: socketStatus } = useRealtime();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [callsDrawerOpen, setCallsDrawerOpen] = useState(false);
  const [quickPosOpen, setQuickPosOpen] = useState(false);
  const [busyCallId, setBusyCallId] = useState<string | null>(null);

  const restaurantId = restaurant?.id || '';

  const { data: floorData } = useQuery({
    queryKey: ['waiter', 'floor', restaurantId],
    queryFn: () => api.getFloorState(restaurantId),
    enabled: Boolean(restaurantId),
    refetchInterval: socketStatus === 'connected' ? 30_000 : 8_000,
  });

  const respondCallMutation = useMutation({
    mutationFn: ({ callId, action }: { callId: string; action: 'acknowledge' | 'resolve' }) =>
      api.respondWaiterCall(restaurantId, callId, action),
    onMutate: ({ callId }) => setBusyCallId(callId),
    onSettled: () => setBusyCallId(null),
    onSuccess: (res, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'floor', restaurantId] });
      toast.success(
        vars.action === 'acknowledge' ? 'Call Acknowledged' : 'Call Resolved',
        `Table ${res.waiterCall.tableNumber}`,
      );
    },
    onError: (err) => {
      toast.error('Call Update Failed', err instanceof Error ? err.message : 'Please try again');
    },
  });

  const pendingCallsCount = floorData?.summary.pendingCallsCount ?? 0;
  const activeCalls = floorData?.waiterCalls ?? [];
  const tables = floorData?.tables ?? [];

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex flex-col bg-stone-50">
      <header className="sticky top-0 z-30 bg-white border-b border-stone-200 px-4 sm:px-6 py-3">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2.5">
              <GlupLogo size="sm" />
              <div className="h-5 w-px bg-stone-200" />
              <div>
                <p className="text-sm font-semibold text-stone-900 leading-tight">
                  {restaurant?.name || 'Waiter Portal'}
                </p>
                <p className="text-[11px] text-stone-500">
                  {user?.fullName} · <span className="capitalize">{user?.role}</span>
                </p>
              </div>
            </div>

            <nav className="flex items-center gap-1 bg-stone-100 p-1 rounded-xl">
              <NavLink
                to="/"
                end
                className={({ isActive }) =>
                  `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    isActive
                      ? 'bg-white text-stone-900 shadow-sm'
                      : 'text-stone-600 hover:text-stone-900'
                  }`
                }
              >
                <HugeiconsIcon icon={GridTableIcon} size={15} strokeWidth={1.5} />
                Floor Map
              </NavLink>
              <NavLink
                to="/orders"
                className={({ isActive }) =>
                  `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    isActive
                      ? 'bg-white text-stone-900 shadow-sm'
                      : 'text-stone-600 hover:text-stone-900'
                  }`
                }
              >
                <HugeiconsIcon icon={ReceiptDollarIcon} size={15} strokeWidth={1.5} />
                Orders & Billing
              </NavLink>
              <NavLink
                to="/takeaway"
                className={({ isActive }) =>
                  `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    isActive
                      ? 'bg-white text-stone-900 shadow-sm'
                      : 'text-stone-600 hover:text-stone-900'
                  }`
                }
              >
                <HugeiconsIcon icon={ShoppingBag02Icon} size={15} strokeWidth={1.5} />
                Takeaway
              </NavLink>
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <span
              title={`Real-time status: ${socketStatus}`}
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${
                socketStatus === 'connected'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-stone-100 text-stone-600 border-stone-200'
              }`}
            >
              <HugeiconsIcon icon={Wifi01Icon} size={13} strokeWidth={1.5} />
              {socketStatus === 'connected' ? 'Live' : 'Sync'}
            </span>

            <button
              type="button"
              onClick={() => setQuickPosOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 transition-colors"
            >
              <HugeiconsIcon icon={AddCircleIcon} size={16} strokeWidth={1.5} />
              <span className="hidden sm:inline">New Order</span>
            </button>

            <button
              type="button"
              onClick={() => setCallsDrawerOpen(true)}
              aria-label="Open Waiter Calls Queue"
              className={`relative inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                pendingCallsCount > 0
                  ? 'bg-amber-50 border-amber-300 text-amber-900 hover:bg-amber-100'
                  : 'bg-white border-stone-200 text-stone-700 hover:bg-stone-50'
              }`}
            >
              <HugeiconsIcon icon={Notification01Icon} size={16} strokeWidth={1.5} />
              <span>Calls</span>
              {activeCalls.length > 0 && (
                <span
                  data-testid="waiter-calls-badge"
                  className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-600 text-white"
                >
                  {activeCalls.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Sign out"
              className="p-2 rounded-xl border border-stone-200 bg-white text-stone-600 hover:bg-stone-100 hover:text-stone-900 transition-colors"
            >
              <HugeiconsIcon icon={Logout01Icon} size={16} strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5">
        <Outlet />
      </main>

      <WaiterCallDrawer
        open={callsDrawerOpen}
        calls={activeCalls}
        busyCallId={busyCallId}
        onClose={() => setCallsDrawerOpen(false)}
        onRespond={(callId, action) => respondCallMutation.mutate({ callId, action })}
      />

      <PosOrderBuilderModal
        open={quickPosOpen}
        initialTable={null}
        tables={tables}
        onClose={() => setQuickPosOpen(false)}
      />
    </div>
  );
};
