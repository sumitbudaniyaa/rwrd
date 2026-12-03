import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { HugeiconsIcon } from '@hugeicons/react';
import { LockKeyIcon, Logout01Icon, Store01Icon } from '@hugeicons/core-free-icons';
import { GlupLogo } from '@tiptable/ui';
import { useAuth } from '../context/AuthContext.js';
import { kitchenEnv } from '../config/env.js';

export const ProtectedRoute: React.FC = () => {
  const {
    user,
    restaurant,
    isAuthenticated,
    isLoading,
    hasKitchenAccess,
    hasOrderingEntitlement,
    logout,
  } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-950 text-slate-300 gap-3">
        <div className="w-8 h-8 border-2 border-amber-400 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-medium">Loading Kitchen Display...</p>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  if (!hasKitchenAccess) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 p-6">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center">
            <HugeiconsIcon icon={LockKeyIcon} size={24} strokeWidth={1.5} />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-white">Kitchen Display Access Required</h1>
            <p className="text-sm text-slate-400">
              Your account role (<span className="font-semibold text-slate-200">{user.role}</span>)
              cannot access the KDS portal. Sign in with a Kitchen, Manager, or Owner account.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-100 text-slate-950 text-sm font-semibold hover:bg-white transition-colors"
          >
            <HugeiconsIcon icon={Logout01Icon} size={18} strokeWidth={1.5} />
            Switch Account
          </button>
        </div>
      </div>
    );
  }

  if (!hasOrderingEntitlement) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 p-6">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 text-center space-y-4">
          <div className="flex justify-center">
            <GlupLogo size="md" className="text-white" />
          </div>
          <div className="mx-auto w-12 h-12 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
            <HugeiconsIcon icon={Store01Icon} size={24} strokeWidth={1.5} />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-white">Ordering Suite Not Enabled</h1>
            <p className="text-sm text-slate-400">
              {restaurant?.name || 'This restaurant'} does not have the{' '}
              <span className="font-semibold text-slate-200">Ordering Suite</span> module active on
              its plan. Enable Ordering in Admin Billing to use the Kitchen Display System.
            </p>
          </div>
          <div className="flex flex-col gap-2 pt-2">
            {kitchenEnv.VITE_ADMIN_APP_URL && (
              <a
                href={kitchenEnv.VITE_ADMIN_APP_URL}
                target="_blank"
                rel="noreferrer"
                className="w-full inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-amber-400 text-slate-950 text-sm font-semibold hover:bg-amber-300 transition-colors"
              >
                Open Admin Billing
              </a>
            )}
            <button
              type="button"
              onClick={() => void logout()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-slate-700 text-slate-200 text-sm font-medium hover:bg-slate-800 transition-colors"
            >
              <HugeiconsIcon icon={Logout01Icon} size={18} strokeWidth={1.5} />
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <Outlet />;
};
