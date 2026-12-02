import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import {
  isAdministrativeRole,
  RESTAURANT_ROLE_METADATA,
  normalizeRestaurantRole,
} from '@tiptable/shared';
import { useAuth } from '../context/AuthContext.js';

export const ProtectedRoute: React.FC<{ allowUnpaid?: boolean }> = ({ allowUnpaid = false }) => {
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-stone-50 dark:bg-stone-950">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-stone-800 dark:border-stone-200 border-t-transparent rounded-full animate-spin" />
          <p className="text-xs font-medium text-stone-500 dark:text-stone-400">
            Verifying session...
          </p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    const isPrefixed = location.pathname.startsWith('/admin');
    return (
      <Navigate to={isPrefixed ? '/admin/login' : '/login'} state={{ from: location }} replace />
    );
  }

  // Strictly block floor (waiter) & kitchen operator sessions from Restaurant Admin Dashboard
  if (user && !isAdministrativeRole(user.role)) {
    const normalizedRole = normalizeRestaurantRole(user.role);
    const meta = RESTAURANT_ROLE_METADATA[normalizedRole];
    return (
      <div className="min-h-screen flex items-center justify-center p-6 bg-[#FAFAF9] dark:bg-stone-950 font-sans">
        <div className="max-w-md w-full p-6 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 shadow-sm text-center space-y-4">
          <div className="inline-flex px-3 py-1 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 text-xs font-semibold">
            {meta.label}
          </div>
          <h1 className="text-lg font-semibold text-stone-900 dark:text-stone-100">
            Admin Console Access Restricted
          </h1>
          <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
            Your account ({user.fullName}) is scoped to {meta.shortLabel} operations. Administrative
            controls require an Owner or Floor Manager account.
          </p>
          <button
            type="button"
            onClick={() => void logout()}
            className="cursor-pointer w-full py-2.5 px-4 rounded-xl bg-stone-900 dark:bg-[#FFE862] text-white dark:text-stone-950 text-xs font-semibold hover:bg-black dark:hover:bg-[#F5DE53] transition-colors"
          >
            Sign Out
          </button>
        </div>
      </div>
    );
  }

  const isPrefixed = location.pathname.startsWith('/admin');
  const paymentPath = isPrefixed ? '/admin/onboarding/payment' : '/onboarding/payment';

  // If user has not completed plan payment, strictly gate access and redirect to payment screen
  if (user && user.hasActivePlan === false) {
    if (!allowUnpaid && location.pathname !== paymentPath) {
      return <Navigate to={paymentPath} replace />;
    }
  }

  // If user already has an active plan and tries to visit payment wall, send to dashboard
  if (user && user.hasActivePlan === true && location.pathname === paymentPath) {
    return <Navigate to={isPrefixed ? '/admin' : '/'} replace />;
  }

  return <Outlet />;
};
