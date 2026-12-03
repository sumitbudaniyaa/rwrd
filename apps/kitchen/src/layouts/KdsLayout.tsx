import React, { useState } from 'react';
import { Outlet, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Cancel01Icon,
  Logout01Icon,
  Notification01Icon,
  UnavailableIcon,
  VolumeHighIcon,
  VolumeOffIcon,
  Wifi01Icon,
} from '@hugeicons/core-free-icons';
import { GlupLogo } from '@tiptable/ui';
import { useAuth } from '../context/AuthContext.js';
import { useRealtime } from '../context/RealtimeContext.js';
import { api } from '../services/api.js';
import { QuickStockDrawer } from '../components/QuickStockDrawer.js';

export const KdsLayout: React.FC = () => {
  const { user, restaurant, logout } = useAuth();
  const {
    status: socketStatus,
    soundEnabled,
    toggleSound,
    latestAlertOrder,
    dismissAlertBanner,
  } = useRealtime();
  const navigate = useNavigate();
  const [stockDrawerOpen, setStockDrawerOpen] = useState(false);

  const restaurantId = restaurant?.id || '';

  const { data: menuData } = useQuery({
    queryKey: ['kitchen', 'menu', restaurantId],
    queryFn: () => api.getKdsMenu(restaurantId),
    enabled: Boolean(restaurantId),
    staleTime: 30_000,
  });

  const outOfStockCount = (menuData?.items ?? []).filter((item) => !item.isAvailable).length;

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-30 bg-slate-900 border-b border-slate-800 px-4 sm:px-6 py-3">
        <div className="max-w-[1600px] mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <GlupLogo size="sm" className="text-white" />
            <span className="px-2 py-0.5 rounded-md bg-amber-400 text-slate-950 text-[11px] font-extrabold uppercase tracking-wider">
              KDS
            </span>
            <div className="h-5 w-px bg-slate-700" />
            <div>
              <p className="text-sm font-semibold text-white leading-tight">
                {restaurant?.name || 'Kitchen Display'}
              </p>
              <p className="text-[11px] text-slate-400">
                {user?.fullName} · <span className="capitalize">{user?.role}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                socketStatus === 'connected'
                  ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40'
                  : 'bg-slate-800 text-slate-300 border-slate-700'
              }`}
            >
              <HugeiconsIcon icon={Wifi01Icon} size={13} strokeWidth={1.5} />
              {socketStatus === 'connected' ? 'Live' : 'Sync'}
            </span>

            <button
              type="button"
              onClick={toggleSound}
              aria-label={soundEnabled ? 'Mute order chime' : 'Unmute order chime'}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                soundEnabled
                  ? 'border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                  : 'border-slate-700 bg-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              <HugeiconsIcon
                icon={soundEnabled ? VolumeHighIcon : VolumeOffIcon}
                size={16}
                strokeWidth={1.5}
              />
              <span className="hidden sm:inline">{soundEnabled ? 'Sound On' : 'Muted'}</span>
            </button>

            <button
              type="button"
              onClick={() => setStockDrawerOpen(true)}
              aria-label="Open Quick 86 Stock Controls"
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                outOfStockCount > 0
                  ? 'border-rose-500/50 bg-rose-500/20 text-rose-200 hover:bg-rose-500/30'
                  : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
            >
              <HugeiconsIcon icon={UnavailableIcon} size={16} strokeWidth={1.5} />
              <span>Quick 86</span>
              {outOfStockCount > 0 && (
                <span
                  data-testid="kds-out-badge"
                  className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold"
                >
                  {outOfStockCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleLogout()}
              aria-label="Sign out"
              className="p-2 rounded-xl border border-slate-700 bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white transition-colors"
            >
              <HugeiconsIcon icon={Logout01Icon} size={16} strokeWidth={1.5} />
            </button>
          </div>
        </div>
      </header>

      {/* Visual Incoming KOT Flash Banner */}
      {latestAlertOrder && (
        <div
          role="status"
          className="bg-amber-400 text-slate-950 px-4 py-2.5 border-b border-amber-500"
        >
          <div className="max-w-[1600px] mx-auto flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-bold">
              <HugeiconsIcon icon={Notification01Icon} size={18} strokeWidth={1.75} />
              <span>
                Incoming Order {latestAlertOrder.orderNumber} —{' '}
                {latestAlertOrder.tableNumber
                  ? `Table ${latestAlertOrder.tableNumber}`
                  : 'Takeaway'}{' '}
                ({latestAlertOrder.items.length} item line
                {latestAlertOrder.items.length === 1 ? '' : 's'})
              </span>
            </div>
            <button
              type="button"
              onClick={dismissAlertBanner}
              aria-label="Dismiss new order alert"
              className="p-1 rounded-lg hover:bg-black/10"
            >
              <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={1.75} />
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 max-w-[1600px] w-full mx-auto px-4 sm:px-6 py-5">
        <Outlet />
      </main>

      <QuickStockDrawer open={stockDrawerOpen} onClose={() => setStockDrawerOpen(false)} />
    </div>
  );
};
