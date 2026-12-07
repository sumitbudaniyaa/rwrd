import React, { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  ArrowUpRight01Icon,
  Cancel01Icon,
  Logout01Icon,
  Menu01Icon,
} from '@hugeicons/core-free-icons';
import { MODULE_METADATA, isOwnerAdminRole } from '@tiptable/shared';
import { adminEnv } from '../config/env.js';
import { useAuth } from '../context/AuthContext.js';
import { resolveAdminModules } from '../lib/modules.js';
import { FloatingMenu, type MenuItem } from '../components/ui/liquid-morph-floating-menu.js';
import { SharedLayoutBg } from '../components/motion/shared-layout-bg.js';
import { Drawer } from '../components/motion/drawer.js';
import { ThemeToggle } from '../components/motion/theme-toggle.js';
import { ImpersonationApprovalModal } from '../components/ImpersonationApprovalModal.js';
import { ActiveImpersonationPill } from '../components/ActiveImpersonationPill.js';
import { BranchSwitcher } from '../components/BranchSwitcher.js';
import { GlupLogo } from '@tiptable/ui';

interface AdminNavItem {
  label: string;
  path: string;
  active: boolean;
}

export const AdminLayout: React.FC = () => {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, restaurant, logout, impersonation, exitImpersonation } = useAuth();
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  const hasPaid = Boolean(user?.hasActivePlan || user?.subscriptionStatus === 'active');
  const isOwnerAdmin = !user?.role || isOwnerAdminRole(user.role);
  const { activeModules, hasExplicitModules, tippingAllowed, reviewsAllowed, orderingAllowed } =
    resolveAdminModules({
      restaurantModules: restaurant?.enabledModules,
      userModules: user?.enabledModules,
    });
  const isReviewLinkMissing =
    !restaurant?.googleReviewUrl || restaurant.googleReviewUrl.trim() === '';
  const showReviewBanner = hasPaid && reviewsAllowed && isReviewLinkMissing;
  const layoutStyle = restaurant?.adminLayout === 'sidebar' ? 'sidebar' : 'pill';

  const handleLogout = async () => {
    setIsMobileSidebarOpen(false);
    await logout();
    navigate('/login');
  };

  const userInitials =
    user?.fullName
      ?.split(' ')
      .map((n) => n[0])
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'AD';

  const userRoleDisplay = user?.role
    ? user.role.charAt(0).toUpperCase() + user.role.slice(1)
    : 'Staff';

  const adminNavItems: AdminNavItem[] = [
    {
      label: 'Overview',
      path: '/',
      active:
        location.pathname === '/' ||
        location.pathname === '/admin' ||
        location.pathname === '/admin/',
    },
    ...(tippingAllowed
      ? [
          {
            label: 'Staff Roster',
            path: '/staff',
            active:
              location.pathname.startsWith('/staff') ||
              location.pathname.startsWith('/admin/staff'),
          },
        ]
      : []),
    ...(orderingAllowed
      ? [
          {
            label: 'Live Orders',
            path: '/orders',
            active:
              location.pathname.startsWith('/orders') ||
              location.pathname.startsWith('/admin/orders'),
          },
          {
            label: 'Menu',
            path: '/menu',
            active:
              location.pathname.startsWith('/menu') || location.pathname.startsWith('/admin/menu'),
          },
          {
            label: 'Inventory',
            path: '/inventory',
            active:
              location.pathname.startsWith('/inventory') ||
              location.pathname.startsWith('/admin/inventory'),
          },
          {
            label: 'Loyalty',
            path: '/loyalty',
            active:
              location.pathname.startsWith('/loyalty') ||
              location.pathname.startsWith('/admin/loyalty'),
          },
        ]
      : []),
    {
      label: 'QR Management',
      path: '/qr',
      active: location.pathname.startsWith('/qr') || location.pathname.startsWith('/admin/qr'),
    },
    {
      label: 'Analytics',
      path: '/analytics',
      active:
        location.pathname.startsWith('/analytics') ||
        location.pathname.startsWith('/admin/analytics'),
    },
    {
      label: 'Settings',
      path: '/settings',
      active:
        location.pathname.startsWith('/settings') ||
        location.pathname.startsWith('/admin/settings'),
    },
    ...(isOwnerAdmin
      ? [
          {
            label: 'Team & Access',
            path: '/team',
            active:
              location.pathname.startsWith('/team') || location.pathname.startsWith('/admin/team'),
          },
          {
            label: 'Audit Log',
            path: '/audit',
            active:
              location.pathname.startsWith('/audit') ||
              location.pathname.startsWith('/admin/audit'),
          },
        ]
      : []),
    {
      label: 'Support',
      path: '/support',
      active:
        location.pathname.startsWith('/support') || location.pathname.startsWith('/admin/support'),
    },
  ];

  const floatingMenuItems: MenuItem[] = [
    ...adminNavItems.map((item) => ({
      label: item.label,
      active: item.active,
      onClick: () => navigate(item.path),
    })),
    {
      label: 'Log Out',
      isDanger: true,
      onClick: handleLogout,
    },
  ];

  const renderTopBanners = () => (
    <>
      {/* Support Impersonation Banner */}
      {impersonation?.isImpersonated && (
        <div
          role="alert"
          className="bg-amber-500 text-stone-950 px-6 py-2.5 text-xs font-medium flex items-center justify-between border-b border-amber-600 shadow-sm"
        >
          <div className="flex items-center gap-2.5">
            <span>
              <strong>Impersonation Mode:</strong> You are viewing this account as Platform Staff
              (Staff ID: {impersonation.impersonatorId || 'Support'}). All actions are strictly
              audited.
            </span>
          </div>
          <button
            type="button"
            onClick={exitImpersonation}
            className="px-3 py-1 bg-stone-950 hover:bg-stone-800 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer"
          >
            Exit Impersonation
          </button>
        </div>
      )}

      {/* Missing Google Review Link Banner */}
      {showReviewBanner && (
        <div
          role="alert"
          aria-label="Google review link missing notification"
          className="bg-[#FFE862]/25 dark:bg-amber-500/15 border-b border-[#FFE862]/80 dark:border-amber-400/30 px-6 sm:px-8 py-2.5 text-xs text-stone-900 dark:text-amber-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 shadow-2xs backdrop-blur-md"
        >
          <div className="flex items-center gap-2">
            <span>
              <strong>Google Review Link Missing:</strong> Add your Google review link so diners can
              leave 5-star ratings directly when scanning table QR codes.
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate('/settings')}
            className="px-3.5 py-1 bg-stone-900 hover:bg-black text-white dark:bg-[#FFE862] dark:hover:bg-[#F5DE53] dark:text-stone-950 rounded-lg text-xs font-semibold transition-colors shrink-0 cursor-pointer self-start sm:self-auto"
          >
            Add Review Link
          </button>
        </div>
      )}
    </>
  );

  const renderSidebarCards = (onNavigate?: () => void) => (
    <div className="w-full max-w-[216px] flex-1 flex flex-col justify-between gap-6">
      {/* Navigation Card styled like opened FloatingMenu — hover-only glide, yellow active text */}
      <nav
        aria-label="Admin sidebar links"
        className="w-full rounded-[28px] bg-[#242424] shadow-2xl px-3 py-4"
        style={{
          fontFamily: "'Aeonik TRIAL', 'Poppins', 'Inter', sans-serif",
          letterSpacing: '-0.02em',
        }}
      >
        <SharedLayoutBg
          inset={0}
          activeId={null}
          layoutId={onNavigate ? 'admin-mobile-sidebar-pill' : 'admin-desktop-sidebar-pill'}
          pillClassName="bg-white/[0.07] rounded-[16px] border-0 border-none shadow-none"
          className="flex flex-col gap-1 w-full"
        >
          {adminNavItems.map((item) => (
            <button
              key={item.path}
              type="button"
              onClick={() => {
                navigate(item.path);
                onNavigate?.();
              }}
              aria-current={item.active ? 'page' : undefined}
              className="w-full flex items-center justify-center py-2 px-3 rounded-[16px] cursor-pointer select-none transition-colors relative z-10 outline-none focus:outline-none"
            >
              <span
                className={`relative z-10 text-xs sm:text-[13px] tracking-wide uppercase whitespace-nowrap transition-colors duration-200 ${
                  item.active
                    ? 'text-[#FFE862] font-bold'
                    : 'text-stone-300 hover:text-white font-medium'
                }`}
                style={{ letterSpacing: '0.04em' }}
              >
                {item.label}
              </span>
            </button>
          ))}
        </SharedLayoutBg>
      </nav>

      {/* Ordering Portals Quick Launch when Ordering Suite is enabled */}
      {orderingAllowed && (
        <div
          aria-label="Live operational portals"
          className="rounded-2xl border border-stone-200/80 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 p-3 space-y-1.5 shadow-2xs"
        >
          <span className="block px-1 text-[10px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500">
            Live Portals
          </span>
          <a
            href={adminEnv.VITE_WAITER_APP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
          >
            <span>Waiter Floor</span>
            <HugeiconsIcon icon={ArrowUpRight01Icon} className="w-3.5 h-3.5" strokeWidth={1.6} />
          </a>
          <a
            href={adminEnv.VITE_KITCHEN_APP_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center justify-between px-2.5 py-1.5 rounded-xl text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
          >
            <span>Kitchen KDS</span>
            <HugeiconsIcon icon={ArrowUpRight01Icon} className="w-3.5 h-3.5" strokeWidth={1.6} />
          </a>
        </div>
      )}

      {/* Normal transparent Log Out button anchored at bottom with subtle light hover */}
      <div className="mt-auto pt-2 w-full">
        <button
          type="button"
          onClick={handleLogout}
          className="w-full flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-transparent text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300 hover:bg-stone-200/60 dark:hover:bg-stone-800/70 text-xs sm:text-sm font-medium transition-colors cursor-pointer outline-none focus:outline-none"
        >
          <HugeiconsIcon icon={Logout01Icon} className="w-4 h-4 shrink-0" strokeWidth={1.6} />
          <span>Log Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div
      data-admin-layout={layoutStyle}
      className="min-h-screen bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 flex flex-col font-sans relative transition-colors duration-200"
    >
      {/* Top Sticky Notification Banners & Header */}
      <div className="sticky top-0 z-40 w-full flex flex-col">
        {renderTopBanners()}

        <header className="bg-white/95 dark:bg-stone-900/95 backdrop-blur-md border-b border-stone-200 dark:border-stone-800 px-6 sm:px-8 py-3.5 flex items-center justify-between shadow-xs transition-colors duration-200">
          {/* Left: Mobile Sidebar Toggle (when sidebar active) + Brand */}
          <div className="flex items-center gap-2.5">
            {layoutStyle === 'sidebar' && (
              <button
                type="button"
                aria-label="Open navigation menu"
                aria-haspopup="dialog"
                aria-expanded={isMobileSidebarOpen}
                onClick={() => setIsMobileSidebarOpen(true)}
                className="md:hidden p-2 -ml-2 rounded-xl border border-stone-200/80 dark:border-stone-800 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
              >
                <HugeiconsIcon icon={Menu01Icon} className="w-4 h-4" strokeWidth={1.75} />
              </button>
            )}
            <GlupLogo size="md" />
            <span className="px-2 py-0.5 rounded-md text-[9px] font-semibold tracking-wider text-stone-500 dark:text-stone-400 bg-stone-100 dark:bg-stone-800 uppercase border border-stone-200/60 dark:border-stone-700 hidden sm:inline-block">
              Admin
            </span>
            <BranchSwitcher />
            {(hasPaid || hasExplicitModules) && activeModules.length > 0 && (
              <div
                aria-label="Active plan modules"
                className="hidden lg:flex items-center gap-1.5 pl-1"
              >
                {activeModules.map((mod) => (
                  <span
                    key={mod}
                    className="px-2 py-0.5 rounded-full text-[10px] font-semibold tracking-tight bg-stone-100 dark:bg-stone-800 text-stone-600 dark:text-stone-300 border border-stone-200/70 dark:border-stone-700"
                  >
                    {MODULE_METADATA[mod].shortLabel}
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Right: Minimal Theme Toggle & User Session */}
          <div className="flex items-center gap-2.5 sm:gap-3.5">
            {orderingAllowed && layoutStyle === 'pill' && (
              <div className="hidden md:flex items-center gap-1.5">
                <a
                  href={adminEnv.VITE_WAITER_APP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-stone-200/80 dark:border-stone-700 text-[11px] font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                >
                  <span>Waiter Floor</span>
                  <HugeiconsIcon icon={ArrowUpRight01Icon} className="w-3 h-3" strokeWidth={1.6} />
                </a>
                <a
                  href={adminEnv.VITE_KITCHEN_APP_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border border-stone-200/80 dark:border-stone-700 text-[11px] font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                >
                  <span>Kitchen KDS</span>
                  <HugeiconsIcon icon={ArrowUpRight01Icon} className="w-3 h-3" strokeWidth={1.6} />
                </a>
              </div>
            )}
            <ThemeToggle variant="circle-blur" start="top-right" />
            <div className="h-4 w-px bg-stone-200/80 dark:bg-stone-800" aria-hidden="true" />
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-full bg-stone-200 dark:bg-stone-800 flex items-center justify-center text-xs font-semibold text-stone-700 dark:text-stone-200">
                {userInitials}
              </div>
              <div className="hidden md:block text-left">
                <p className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate max-w-[120px]">
                  {user?.fullName || 'Admin'}
                </p>
                <p className="text-[11px] text-stone-500 dark:text-stone-400 capitalize">
                  {userRoleDisplay}
                </p>
              </div>
            </div>
          </div>
        </header>
      </div>

      {layoutStyle === 'sidebar' ? (
        <div className="flex-1 flex min-w-0">
          {/* Desktop Docked Opened-Pill Sidebar */}
          <aside
            aria-label="Admin sidebar navigation"
            className="hidden md:flex md:w-[244px] shrink-0 pl-5 pr-2 py-6 self-start sticky top-[61px] h-[calc(100dvh-61px)]"
          >
            {renderSidebarCards()}
          </aside>

          {/* Mobile Drawer Sidebar */}
          <Drawer
            open={layoutStyle === 'sidebar' && isMobileSidebarOpen}
            onOpenChange={setIsMobileSidebarOpen}
            side="left"
            ariaLabel="Mobile admin navigation"
            labels={{ close: 'Close navigation backdrop' }}
            backdropClassName="z-[150] md:hidden bg-stone-900/45 dark:bg-black/65 backdrop-blur-xs"
            className="z-[151] md:hidden w-[248px] max-w-[80vw] bg-stone-50 dark:bg-stone-950 dark:border-stone-800 p-4 justify-between gap-3 overflow-y-auto shadow-2xl"
          >
            <div className="flex justify-end">
              <button
                type="button"
                aria-label="Close navigation menu"
                onClick={() => setIsMobileSidebarOpen(false)}
                className="p-2 rounded-xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white cursor-pointer"
              >
                <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
            {renderSidebarCards(() => setIsMobileSidebarOpen(false))}
          </Drawer>

          {/* Main Content Area */}
          <main className="flex-1 flex flex-col min-w-0 overflow-y-auto">
            <div className="p-6 sm:p-8 max-w-7xl w-full mx-auto pb-12">
              <Outlet />
            </div>
          </main>
        </div>
      ) : (
        <>
          {/* Main Content Area - Full width with bottom padding for floating menu */}
          <main className="flex-1 flex flex-col min-w-0 overflow-y-auto">
            <div className="p-6 sm:p-8 max-w-7xl w-full mx-auto pb-32">
              <Outlet />
            </div>
          </main>

          {/* Liquid Morph Floating Navigation Menu */}
          <FloatingMenu items={floatingMenuItems} />
        </>
      )}

      {/* Active Platform Support Access Floating Pill */}
      <ActiveImpersonationPill />

      {/* Real-Time Platform Support Impersonation Request Consent Modal */}
      <ImpersonationApprovalModal />
    </div>
  );
};
