import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { ToastProvider } from '@tiptable/ui';
import type { PlanModuleKey } from '@tiptable/shared';
import { App } from '../src/App.js';
import { DashboardOverview } from '../src/screens/DashboardOverview.js';
import { AnalyticsScreen } from '../src/screens/AnalyticsScreen.js';
import { StaffManagementScreen } from '../src/screens/StaffManagementScreen.js';
import { InventoryManagementScreen } from '../src/screens/InventoryManagementScreen.js';
import { SettingsScreen } from '../src/screens/SettingsScreen.js';
import { AuthContext } from '../src/context/AuthContext.js';
import { api } from '../src/services/api.js';

const restaurantId = '11111111-1111-1111-1111-111111111111';

function renderWithAdminAuth(
  ui: React.ReactElement,
  enabledModules: PlanModuleKey[],
  role: 'owner' | 'manager' = 'owner',
) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });

  const authValue = {
    user: {
      id: 'usr-admin-1',
      email: 'owner@bombaycanteen.com',
      fullName: 'Sameer Seth',
      role,
      restaurantId,
      hasActivePlan: true,
      subscriptionStatus: 'active',
      enabledModules,
    },
    restaurant: {
      id: restaurantId,
      name: 'The Bombay Canteen',
      slug: 'bombay-canteen',
      googleReviewUrl: null,
      enabledModules,
    },
    accessToken: 'mock.admin.jwt',
    tempToken: null,
    isAuthenticated: true,
    isLoading: false,
    impersonation: null,
    login: vi.fn(),
    register: vi.fn(),
    verifyMfa: vi.fn(),
    logout: vi.fn(),
    logoutAll: vi.fn(),
    cancelMfa: vi.fn(),
    exitImpersonation: vi.fn(),
    refreshUser: vi.fn(),
  };

  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider position="bottom-right">
        <AuthContext.Provider value={authValue}>
          <BrowserRouter>{ui}</BrowserRouter>
        </AuthContext.Provider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('M11-T01 Modular Admin Shell & Plan-Gated Navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Ordering Overview KPIs & readiness snapshot on ordering-only plan while skipping tipping queries', async () => {
    const staffSpy = vi.spyOn(api, 'getStaffList').mockResolvedValue({ staff: [] });
    vi.spyOn(api, 'getAnalytics').mockResolvedValue({
      dateRange: { startDate: '2026-12-01', endDate: '2026-12-03' },
      metrics: {
        scans: 42,
        staffViews: 0,
        tipsInitiatedCount: 0,
        tipsInitiatedVolumeInr: 0,
        reviewTaps: 0,
      },
      dailyTimeline: [],
      staffBreakdown: [],
    });
    vi.spyOn(api, 'getOrders').mockResolvedValue({
      orders: [
        {
          id: 'ord-1',
          restaurantId,
          tableId: 'tbl-1',
          tableNumber: 'T1',
          tableSessionId: 'sess-1',
          orderNumber: 'ORD-001',
          idempotencyKey: 'idem-1',
          orderType: 'dine_in',
          placedBy: 'diner',
          placedByUserId: null,
          guestName: null,
          guestNotes: null,
          status: 'ready',
          paymentMode: 'counter',
          paymentStatus: 'unpaid',
          subtotalPaise: 34000,
          gstRateBps: 500,
          cgstPaise: 850,
          sgstPaise: 850,
          taxPaise: 1700,
          discountPaise: 0,
          totalPaise: 35700,
          confirmedAt: null,
          preparingAt: null,
          readyAt: null,
          servedAt: null,
          cancelledAt: null,
          cancelReason: null,
          createdAt: '2026-12-03T10:00:00.000Z',
          updatedAt: '2026-12-03T10:00:00.000Z',
          items: [],
          payments: [],
        },
        {
          id: 'ord-2',
          restaurantId,
          tableId: 'tbl-2',
          tableNumber: 'T2',
          tableSessionId: 'sess-2',
          orderNumber: 'ORD-002',
          idempotencyKey: 'idem-2',
          orderType: 'dine_in',
          placedBy: 'waiter',
          placedByUserId: 'usr-w-1',
          guestName: null,
          guestNotes: null,
          status: 'preparing',
          paymentMode: 'counter',
          paymentStatus: 'unpaid',
          subtotalPaise: 20000,
          gstRateBps: 500,
          cgstPaise: 500,
          sgstPaise: 500,
          taxPaise: 1000,
          discountPaise: 0,
          totalPaise: 21000,
          confirmedAt: null,
          preparingAt: null,
          readyAt: null,
          servedAt: null,
          cancelledAt: null,
          cancelReason: null,
          createdAt: '2026-12-03T10:05:00.000Z',
          updatedAt: '2026-12-03T10:05:00.000Z',
          items: [],
          payments: [],
        },
      ],
    });
    vi.spyOn(api, 'getMenuCatalog').mockResolvedValue({
      categories: [],
      items: [
        {
          id: 'dish-1',
          restaurantId,
          categoryId: 'cat-1',
          name: 'Butter Chicken',
          description: null,
          imageUrl: null,
          basePricePaise: 42000,
          dietaryType: 'non_veg',
          tags: [],
          prepTimeMinutes: 15,
          loyaltyPoints: 0,
          trackStock: false,
          stockQuantity: null,
          lowStockThreshold: 5,
          isAvailable: true,
          isFeatured: false,
          sortOrder: 0,
          modifierGroups: [],
          recipeIngredients: [],
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
        {
          id: 'dish-2',
          restaurantId,
          categoryId: 'cat-1',
          name: 'Truffle Naan',
          description: null,
          imageUrl: null,
          basePricePaise: 18000,
          dietaryType: 'veg',
          tags: [],
          prepTimeMinutes: 10,
          loyaltyPoints: 0,
          trackStock: true,
          stockQuantity: 0,
          lowStockThreshold: 2,
          isAvailable: false,
          isFeatured: false,
          sortOrder: 1,
          modifierGroups: [],
          recipeIngredients: [],
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
    });
    vi.spyOn(api, 'getInventory').mockResolvedValue({
      items: [
        {
          id: 'inv-1',
          restaurantId,
          name: 'Malai Paneer',
          sku: null,
          unit: 'kg',
          currentStock: 1,
          lowStockThreshold: 3,
          costPerUnitPaise: 32000,
          isActive: true,
          isLowStock: true,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      ],
      summary: { totalItems: 1, lowStockCount: 1, outOfStockCount: 0 },
    });
    vi.spyOn(api, 'getFloorState').mockResolvedValue({
      tables: [],
      waiterCalls: [],
      summary: {
        totalTables: 10,
        vacantCount: 6,
        occupiedCount: 3,
        billingCount: 1,
        reservedCount: 0,
        pendingCallsCount: 2,
      },
    });

    renderWithAdminAuth(<DashboardOverview />, ['ordering']);

    await waitFor(() => {
      expect(screen.getByText('Active Orders')).toBeInTheDocument();
      expect(screen.getByText('1 ready to serve')).toBeInTheDocument();
    });

    expect(screen.getByText('Menu Availability')).toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.getByText("1 86'd off menu")).toBeInTheDocument();
    expect(screen.getByText('Inventory Alerts')).toBeInTheDocument();
    expect(screen.getByText('Tables Occupied')).toBeInTheDocument();
    expect(screen.getByText('4/10')).toBeInTheDocument();
    expect(screen.getByText('2 waiter calls')).toBeInTheDocument();
    expect(screen.getByText('Truffle Naan')).toBeInTheDocument();
    expect(screen.getByText('Malai Paneer (1 kg)')).toBeInTheDocument();

    expect(screen.queryByRole('button', { name: /Manage Staff/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Tips Initiated')).not.toBeInTheDocument();
    expect(screen.queryByText('Google Review Taps')).not.toBeInTheDocument();
    expect(staffSpy).not.toHaveBeenCalled();

    expect(screen.getByRole('link', { name: /Waiter Portal/i })).toHaveAttribute(
      'href',
      'http://localhost:3004',
    );
    expect(screen.getByRole('link', { name: /Kitchen KDS/i })).toHaveAttribute(
      'href',
      'http://localhost:3005',
    );
  });

  it('locks Staff Roster and Inventory screens when user visits restricted module URL directly', () => {
    const staffSpy = vi.spyOn(api, 'getStaffList').mockResolvedValue({ staff: [] });
    const invSpy = vi.spyOn(api, 'getInventory').mockResolvedValue({
      items: [],
      summary: { totalItems: 0, lowStockCount: 0, outOfStockCount: 0 },
    });

    const { unmount } = renderWithAdminAuth(<StaffManagementScreen />, ['ordering']);
    expect(screen.getByText('Direct UPI Tipping Required')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Upgrade Plan in Billing/i })).toHaveAttribute(
      'href',
      '/onboarding/payment',
    );
    expect(staffSpy).not.toHaveBeenCalled();
    unmount();

    renderWithAdminAuth(<InventoryManagementScreen />, ['tipping', 'reviews']);
    expect(screen.getByText('Complete Ordering Suite Required')).toBeInTheDocument();
    expect(invSpy).not.toHaveBeenCalled();
  });

  it('renders active plan module badges and Waiter/Kitchen portal links in AdminLayout', async () => {
    vi.spyOn(api, 'refresh').mockResolvedValue({
      accessToken: 'valid.admin.jwt',
      expiresInSeconds: 900,
    });
    vi.spyOn(api, 'getMe').mockResolvedValue({
      user: {
        id: 'usr-1',
        email: 'owner@orderonly.in',
        fullName: 'Vikram Rao',
        role: 'owner',
        restaurantId,
        hasActivePlan: true,
        enabledModules: ['ordering'],
      },
      restaurant: {
        id: restaurantId,
        name: 'Order Kitchen',
        slug: 'order-kitchen',
        adminLayout: 'sidebar',
        enabledModules: ['ordering'],
      },
    });
    vi.spyOn(api, 'getAnalytics').mockResolvedValue({
      dateRange: { startDate: '2026-12-01', endDate: '2026-12-03' },
      metrics: {
        scans: 10,
        staffViews: 0,
        tipsInitiatedCount: 0,
        tipsInitiatedVolumeInr: 0,
        reviewTaps: 0,
      },
      dailyTimeline: [],
      staffBreakdown: [],
    });
    vi.spyOn(api, 'getOrders').mockResolvedValue({ orders: [] });
    vi.spyOn(api, 'getMenuCatalog').mockResolvedValue({ categories: [], items: [] });
    vi.spyOn(api, 'getInventory').mockResolvedValue({
      items: [],
      summary: { totalItems: 0, lowStockCount: 0, outOfStockCount: 0 },
    });
    vi.spyOn(api, 'getFloorState').mockResolvedValue({
      tables: [],
      waiterCalls: [],
      summary: {
        totalTables: 0,
        vacantCount: 0,
        occupiedCount: 0,
        billingCount: 0,
        reservedCount: 0,
        pendingCallsCount: 0,
      },
    });

    window.history.pushState({}, 'Admin Overview', '/admin');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByLabelText('Active plan modules')).toBeInTheDocument();
      expect(screen.getByLabelText('Live operational portals')).toBeInTheDocument();
    });

    const portalStrip = screen.getByLabelText('Live operational portals');
    expect(screen.getByText('Ordering')).toBeInTheDocument();
    expect(within(portalStrip).getByRole('link', { name: /Waiter Floor/i })).toHaveAttribute(
      'href',
      'http://localhost:3004',
    );
    expect(within(portalStrip).getByRole('link', { name: /Kitchen KDS/i })).toHaveAttribute(
      'href',
      'http://localhost:3005',
    );
  });

  it('locks Google Review & Tip Preset editors in Settings and hides disabled module cards in Analytics on ordering-only plan', async () => {
    vi.spyOn(api, 'getRestaurantSettings').mockResolvedValue({
      restaurant: {
        id: restaurantId,
        name: 'Order Only Kitchen',
        slug: 'order-only-kitchen',
        logoUrl: null,
        googleReviewUrl: '',
        tipPresets: [20, 50],
        minTipInr: 10,
        maxTipInr: 5000,
        tippingEnabled: false,
        reviewsEnabled: false,
        hasActiveStaff: false,
        enabledModules: ['ordering'],
        isActive: true,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    });

    const { unmount } = renderWithAdminAuth(<SettingsScreen />, ['ordering']);
    await waitFor(() => {
      expect(screen.getByText('Google Review Integration Locked')).toBeInTheDocument();
      expect(screen.getByText('Tip Presets & Bounds Locked')).toBeInTheDocument();
    });
    unmount();

    vi.spyOn(api, 'getAnalytics').mockResolvedValue({
      dateRange: { startDate: '2026-12-01', endDate: '2026-12-03' },
      metrics: {
        scans: 120,
        staffViews: 0,
        tipsInitiatedCount: 0,
        tipsInitiatedVolumeInr: 0,
        reviewTaps: 0,
      },
      dailyTimeline: [],
      staffBreakdown: [],
    });

    renderWithAdminAuth(<AnalyticsScreen />, ['ordering']);
    await waitFor(() => {
      expect(screen.getByText('Total Scans')).toBeInTheDocument();
    });
    expect(screen.getByText(/Ordering Plan Telemetry/i)).toBeInTheDocument();
    expect(screen.queryByText('Staff Page Views')).not.toBeInTheDocument();
    expect(screen.queryByText('Tips Initiated')).not.toBeInTheDocument();
    expect(screen.queryByText('Review Taps')).not.toBeInTheDocument();
    expect(screen.queryByText('waitstaff tips initiated performance')).not.toBeInTheDocument();
  });
});
