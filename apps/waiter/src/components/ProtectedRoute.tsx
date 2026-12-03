import React from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import { HugeiconsIcon } from '@hugeicons/react';
import { LockKeyIcon, Logout01Icon, Store01Icon } from '@hugeicons/core-free-icons';
import { GlupLogo } from '@tiptable/ui';
import { useAuth } from '../context/AuthContext.js';
import { waiterEnv } from '../config/env.js';

export const ProtectedRoute: React.FC = () => {
  const {
    user,
    restaurant,
    isAuthenticated,
    isLoading,
    hasFloorAccess,
    hasOrderingEntitlement,
    logout,
  } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-stone-50 text-stone-600 gap-3">
        <div className="w-8 h-8 border-2 border-indigo-600 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm font-medium">Loading Waiter Portal...</p>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }

  if (!hasFloorAccess) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50 p-6">
        <div className="max-w-md w-full bg-white border border-stone-200 rounded-2xl p-6 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center">
            <HugeiconsIcon icon={LockKeyIcon} size={24} strokeWidth={1.5} />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-stone-900">Floor Access Required</h1>
            <p className="text-sm text-stone-600">
              Your account role (<span className="font-medium">{user.role}</span>) does not have
              access to the Waiter Portal. Only Waiter, Manager, or Owner accounts may operate floor
              tables and POS billing.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-stone-900 text-white text-sm font-medium hover:bg-stone-800 transition-colors"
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
      <div className="min-h-screen flex items-center justify-center bg-stone-50 p-6">
        <div className="max-w-md w-full bg-white border border-stone-200 rounded-2xl p-6 text-center space-y-4">
          <div className="flex justify-center">
            <GlupLogo size="md" />
          </div>
          <div className="mx-auto w-12 h-12 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center">
            <HugeiconsIcon icon={Store01Icon} size={24} strokeWidth={1.5} />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-semibold text-stone-900">Ordering Suite Not Enabled</h1>
            <p className="text-sm text-stone-600">
              {restaurant?.name || 'This restaurant'} does not have the{' '}
              <span className="font-medium">Ordering Suite</span> module active on its subscription.
              Activate Ordering in the Restaurant Admin Billing settings to use Waiter POS & floor
              management.
            </p>
          </div>
          <div className="flex flex-col gap-2 pt-2">
            {waiterEnv.VITE_ADMIN_APP_URL && (
              <a
                href={waiterEnv.VITE_ADMIN_APP_URL}
                target="_blank"
                rel="noreferrer"
                className="w-full inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-medium hover:bg-indigo-700 transition-colors"
              >
                Open Admin Billing
              </a>
            )}
            <button
              type="button"
              onClick={() => void logout()}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-stone-200 text-stone-700 text-sm font-medium hover:bg-stone-50 transition-colors"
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
