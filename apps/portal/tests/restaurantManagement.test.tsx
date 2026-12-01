import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { RestaurantManagementScreen } from '../src/screens/RestaurantManagementScreen.js';
import { api, type PortalRestaurantsResponse } from '../src/services/api.js';
import { AuthContext } from '../src/context/AuthContext.js';

const mockRestaurantsResponse: PortalRestaurantsResponse = {
  restaurants: [
    {
      id: 'rest-001',
      name: 'The Bombay Canteen',
      slug: 'the-bombay-canteen',
      logoUrl: null,
      googleReviewUrl: 'https://maps.app.goo.gl/bombaycanteen123',
      tipPresets: [20, 50, 100, 200],
      minTipInr: 10,
      maxTipInr: 5000,
      isActive: true,
      isSuspended: false,
      suspensionReason: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    },
    {
      id: 'rest-002',
      name: 'Toit Brewpub',
      slug: 'toit-brewpub',
      logoUrl: null,
      googleReviewUrl: 'https://maps.app.goo.gl/toit123',
      tipPresets: [30, 60, 120, 250],
      minTipInr: 20,
      maxTipInr: 10000,
      isActive: true,
      isSuspended: true,
      suspensionReason: 'Overdue monthly plan',
      createdAt: '2026-01-05T00:00:00.000Z',
      updatedAt: '2026-01-10T00:00:00.000Z',
    },
    {
      id: 'rest-003',
      name: 'Unpaid Signup Bistro',
      slug: 'unpaid-signup-bistro',
      logoUrl: null,
      googleReviewUrl: '',
      tipPresets: [20, 50, 100],
      minTipInr: 10,
      maxTipInr: 2000,
      isActive: false,
      isSuspended: false,
      suspensionReason: null,
      subscriptionStatus: 'unpaid',
      planName: null,
      planPriceInr: null,
      createdAt: '2026-02-01T00:00:00.000Z',
      updatedAt: '2026-02-01T00:00:00.000Z',
    },
  ],
  pagination: {
    limit: 50,
    offset: 0,
    count: 3,
  },
};

const createMockAuthContext = (role: 'super_admin' | 'support' | 'finance' = 'super_admin') => ({
  user: {
    id: 'usr-1',
    email: 'admin@tiptable.in',
    fullName: 'Ananya Deshmukh',
    role,
  },
  accessToken: 'dummy-token',
  isAuthenticated: true,
  isLoading: false,
  login: vi.fn(),
  logout: vi.fn(),
});

const renderWithProviders = (
  ui: React.ReactElement,
  role: 'super_admin' | 'support' | 'finance' = 'super_admin',
) => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={createMockAuthContext(role)}>
        <BrowserRouter>{ui}</BrowserRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
};

describe('RestaurantManagementScreen Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders restaurant list with active and suspended establishments', async () => {
    vi.spyOn(api, 'getRestaurants').mockResolvedValueOnce(mockRestaurantsResponse);

    renderWithProviders(<RestaurantManagementScreen />);

    expect(screen.getByText('Restaurant Tenants')).toBeDefined();

    await waitFor(() => {
      expect(screen.getByText('The Bombay Canteen')).toBeDefined();
    });

    expect(screen.getByText('the-bombay-canteen')).toBeDefined();
    expect(screen.getAllByText('Active').length).toBeGreaterThan(0);

    expect(screen.getByText('Toit Brewpub')).toBeDefined();
    expect(screen.getByText('toit-brewpub')).toBeDefined();
    expect(screen.getAllByText('Suspended').length).toBeGreaterThan(0);
    expect(screen.getByText('Overdue monthly plan')).toBeDefined();
  });

  it('super admin can open onboard modal and submit new restaurant provisioning', async () => {
    vi.spyOn(api, 'getRestaurants').mockResolvedValue(mockRestaurantsResponse);
    const onboardSpy = vi.spyOn(api, 'onboardRestaurant').mockResolvedValueOnce({
      restaurant: {
        ...mockRestaurantsResponse.restaurants[0]!,
        id: 'new-rest-id',
        name: 'Brik Oven',
        slug: 'brik-oven',
      },
      owner: {
        id: 'new-owner-id',
        email: 'owner@brikoven.com',
        fullName: 'Anirudh K',
        role: 'owner',
      },
      rootQrToken: 'hex-token-1234',
    });

    renderWithProviders(<RestaurantManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText('The Bombay Canteen')).toBeDefined();
    });

    const onboardBtn = screen.getByLabelText('Onboard New Restaurant');
    fireEvent.click(onboardBtn);

    await waitFor(() => {
      expect(screen.getByText('Onboard New Restaurant')).toBeDefined();
    });

    // Fill form
    fireEvent.change(screen.getByPlaceholderText(/e\.g\. The Bombay Canteen/i), {
      target: { value: 'Brik Oven' },
    });
    fireEvent.change(screen.getByPlaceholderText(/https:\/\/maps\.app\.goo\.gl\/\.\.\./i), {
      target: { value: 'https://maps.app.goo.gl/brik123' },
    });
    fireEvent.change(screen.getByPlaceholderText(/e\.g\. Sameer Seth/i), {
      target: { value: 'Anirudh K' },
    });
    fireEvent.change(screen.getByPlaceholderText(/owner@establishment\.com/i), {
      target: { value: 'owner@brikoven.com' },
    });
    fireEvent.change(screen.getByPlaceholderText(/At least 8 chars/i), {
      target: { value: 'SecurePassword123!' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Re-enter password/i), {
      target: { value: 'SecurePassword123!' },
    });

    const submitBtn = screen.getByRole('button', { name: /Provision Restaurant/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(onboardSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Brik Oven',
          slug: 'brik-oven',
          ownerEmail: 'owner@brikoven.com',
        }),
      );
    });
  }, 15000);

  it('super admin can suspend restaurant with custom reason', async () => {
    vi.spyOn(api, 'getRestaurants').mockResolvedValue(mockRestaurantsResponse);
    const statusSpy = vi.spyOn(api, 'updateRestaurantStatus').mockResolvedValueOnce({
      restaurant: {
        ...mockRestaurantsResponse.restaurants[0]!,
        isSuspended: true,
        suspensionReason: 'Overdue bill',
      },
    });

    renderWithProviders(<RestaurantManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText('The Bombay Canteen')).toBeDefined();
    });

    const suspendBtn = screen.getAllByRole('button', { name: /^Suspend$/i })[0]!;
    fireEvent.click(suspendBtn);

    await waitFor(() => {
      expect(screen.getByText(/Suspend "The Bombay Canteen"/i)).toBeDefined();
    });

    const reasonInput = screen.getByPlaceholderText(/e\.g\. Overdue payment/i);
    fireEvent.change(reasonInput, { target: { value: 'Subscription non-payment' } });

    const confirmBtn = screen.getByRole('button', { name: /Confirm Suspension/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(statusSpy).toHaveBeenCalledWith('rest-001', 'suspend', 'Subscription non-payment');
    });
  });

  it('super admin clicking delete opens custom confirmation dialog box and can cancel or confirm', async () => {
    vi.spyOn(api, 'getRestaurants').mockResolvedValue(mockRestaurantsResponse);
    const deleteSpy = vi.spyOn(api, 'deleteRestaurant').mockResolvedValueOnce({
      message: 'Restaurant and all associated tenant data permanently deleted',
    });

    renderWithProviders(<RestaurantManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText('The Bombay Canteen')).toBeDefined();
    });

    // Find and click Delete button for the first restaurant
    const deleteBtn = screen.getAllByRole('button', { name: /^Delete$/i })[0]!;
    fireEvent.click(deleteBtn);

    // Dialog should be open with warning and restaurant name
    await waitFor(() => {
      expect(screen.getByText(/Delete "The Bombay Canteen"\?/i)).toBeDefined();
      expect(screen.getByText(/Destructive Action Warning/i)).toBeDefined();
      expect(
        screen.getByText(/permanently purge all staff, dining tables, QR codes/i),
      ).toBeDefined();
    });

    // Test Cancel button dismisses dialog
    const cancelBtn = screen.getByRole('button', { name: /Cancel/i });
    fireEvent.click(cancelBtn);

    await waitFor(() => {
      expect(screen.queryByText(/Delete "The Bombay Canteen"\?/i)).toBeNull();
    });
    expect(deleteSpy).not.toHaveBeenCalled();

    // Reopen dialog and confirm deletion
    fireEvent.click(deleteBtn);
    await waitFor(() => {
      expect(screen.getByText(/Delete "The Bombay Canteen"\?/i)).toBeDefined();
    });

    const confirmDeleteBtn = screen.getByRole('button', { name: /Delete Restaurant/i });
    fireEvent.click(confirmDeleteBtn);

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('rest-001');
    });
  });

  it('support role cannot see onboarding or suspension controls (RBAC)', async () => {
    vi.spyOn(api, 'getRestaurants').mockResolvedValueOnce(mockRestaurantsResponse);

    renderWithProviders(<RestaurantManagementScreen />, 'support');

    await waitFor(() => {
      expect(screen.getByText('The Bombay Canteen')).toBeDefined();
    });

    // Support can view restaurants and impersonate, but not onboard or suspend
    expect(screen.queryByLabelText('Onboard New Restaurant')).toBeNull();
    expect(screen.queryByText('Suspend')).toBeNull();
    expect(screen.queryByText('Reactivate')).toBeNull();
  });

  it('renders Unpaid status badge for onboarding tenants without payment and filters correctly', async () => {
    const getRestaurantsSpy = vi
      .spyOn(api, 'getRestaurants')
      .mockResolvedValue(mockRestaurantsResponse);

    renderWithProviders(<RestaurantManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText('Unpaid Signup Bistro')).toBeDefined();
      expect(screen.getByText('Pending Payment')).toBeDefined();
    });

    // Click "Unpaid" filter tab
    const unpaidTab = screen.getByRole('button', { name: /^Unpaid$/i });
    fireEvent.click(unpaidTab);

    await waitFor(() => {
      expect(getRestaurantsSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          status: 'unpaid',
        }),
      );
    });
  });

  it('clicking a restaurant row opens slide-over details drawer showing all details and operational metrics', async () => {
    vi.spyOn(api, 'getRestaurants').mockResolvedValue(mockRestaurantsResponse);
    const getDetailsSpy = vi.spyOn(api, 'getRestaurantDetails').mockResolvedValue({
      restaurant: mockRestaurantsResponse.restaurants[0]!,
      owner: {
        id: 'owner-001',
        fullName: 'Sameer Seth',
        email: 'sameer@bombaycanteen.com',
        role: 'admin',
        totpEnabled: true,
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      subscription: {
        id: 'sub-001',
        status: 'active',
        currentPeriodStart: '2026-01-01T00:00:00.000Z',
        currentPeriodEnd: '2026-04-01T00:00:00.000Z',
        trialEndsAt: null,
        planId: 'plan-001',
        planName: 'Quarterly Growth',
        planCode: 'quarterly',
        priceInr: 249,
        monthlyFeeInr: 99,
      },
      stats: {
        staffCount: 12,
        tablesCount: 24,
        qrTokensCount: 24,
        rootQrToken: 'test-root-token',
        tipsCount: 145,
        totalTipsAmountInr: 18500,
        reviewClicksCount: 89,
        invoicesCount: 2,
        totalBilledInr: 498,
      },
    });

    renderWithProviders(<RestaurantManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText('The Bombay Canteen')).toBeDefined();
    });

    // Redundant Details button should not render; clicking the row opens the details drawer
    expect(screen.queryByRole('button', { name: /Details/i })).toBeNull();

    // Click on the restaurant row
    const restaurantRow = screen.getByText('The Bombay Canteen').closest('tr')!;
    fireEvent.click(restaurantRow);

    await waitFor(() => {
      expect(getDetailsSpy).toHaveBeenCalledWith('rest-001');
      expect(screen.getByText('Operational & Telemetry Metrics')).toBeDefined();
      expect(screen.getByText('Primary Account Owner')).toBeDefined();
      expect(screen.getByText('Subscription & Billing')).toBeDefined();
      expect(screen.getByText('Guest Experience Configuration')).toBeDefined();
      expect(screen.getByText('Establishment Profile & Coordinates')).toBeDefined();
      expect(screen.getByText('Sameer Seth')).toBeDefined();
      expect(screen.getByText('sameer@bombaycanteen.com')).toBeDefined();
      expect(screen.getByText('Quarterly Growth')).toBeDefined();
      expect(screen.queryByText(/MFA/i)).toBeNull();
    });

    // Click Close button dismisses drawer
    const closeBtn = screen.getByRole('button', { name: /^Close$/i });
    fireEvent.click(closeBtn);

    await waitFor(() => {
      expect(screen.queryByText('Operational & Telemetry Metrics')).toBeNull();
    });
  });

  it('displays Grace Period and Past Due live badges across rows, filter tabs, and drawer header', async () => {
    vi.spyOn(api, 'getRestaurants').mockResolvedValueOnce({
      restaurants: [
        {
          ...mockRestaurantsResponse.restaurants[0]!,
          id: 'rest-grace',
          name: 'Grace Bistro',
          slug: 'grace-bistro',
          subscriptionStatus: 'active',
          lifecycleStage: 'grace_period',
          inGracePeriod: true,
          gracePeriodEndsAt: '2026-12-03T00:00:00.000Z',
          planName: '6 Months',
          planPriceInr: 549,
        },
        {
          ...mockRestaurantsResponse.restaurants[0]!,
          id: 'rest-pastdue',
          name: 'Expired Masala',
          slug: 'expired-masala',
          subscriptionStatus: 'past_due',
          lifecycleStage: 'past_due',
          inGracePeriod: false,
          currentPeriodEnd: '2026-11-20T00:00:00.000Z',
          planName: '1 Month',
          planPriceInr: 99,
        },
      ],
      pagination: { limit: 50, offset: 0, count: 2 },
    });

    vi.spyOn(api, 'getRestaurantDetails').mockResolvedValueOnce({
      restaurant: {
        ...mockRestaurantsResponse.restaurants[0]!,
        id: 'rest-pastdue',
        name: 'Expired Masala',
        slug: 'expired-masala',
        subscriptionStatus: 'past_due',
        lifecycleStage: 'past_due',
        inGracePeriod: false,
        currentPeriodEnd: '2026-11-20T00:00:00.000Z',
      },
      owner: {
        id: 'usr-pastdue',
        fullName: 'Rohan Sharma',
        email: 'rohan@expiredmasala.com',
        role: 'admin',
        totpEnabled: false,
        isActive: true,
        createdAt: '2026-01-01T00:00:00.000Z',
      },
      subscription: {
        id: 'sub-pastdue',
        status: 'past_due',
        lifecycleStage: 'past_due',
        inGracePeriod: false,
        gracePeriodEndsAt: null,
        currentPeriodStart: '2026-10-20T00:00:00.000Z',
        currentPeriodEnd: '2026-11-20T00:00:00.000Z',
        trialEndsAt: null,
        planId: 'plan-1m',
        planName: '1 Month',
        planCode: 'monthly',
        priceInr: 99,
        monthlyFeeInr: 99,
      },
      stats: {
        staffCount: 4,
        tablesCount: 10,
        qrTokensCount: 10,
        rootQrToken: 'pastdue-token',
        tipsCount: 20,
        totalTipsAmountInr: 1200,
        reviewClicksCount: 12,
        invoicesCount: 1,
        totalBilledInr: 99,
      },
    });

    renderWithProviders(<RestaurantManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText('Grace Bistro')).toBeInTheDocument();
      expect(screen.getByText('Expired Masala')).toBeInTheDocument();
    });

    // Status filter tabs and row badges
    expect(screen.getAllByText('Grace Period').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Past Due').length).toBeGreaterThanOrEqual(2);

    // Open drawer for Expired Masala -> header and subscription section must show Past Due, not Active
    fireEvent.click(screen.getByText('Expired Masala').closest('tr')!);

    await waitFor(() => {
      expect(screen.getByText('Subscription & Billing')).toBeInTheDocument();
    });
    expect(screen.getAllByText('Past Due').length).toBeGreaterThanOrEqual(3);
    expect(screen.queryByText('MFA Inactive')).not.toBeInTheDocument();
    expect(screen.queryByText('MFA Enabled')).not.toBeInTheDocument();
  });

  it('allows super admin to customize contracted modules for a restaurant', async () => {
    vi.spyOn(api, 'getRestaurants').mockResolvedValueOnce(mockRestaurantsResponse);
    vi.spyOn(api, 'getBillingPlans').mockResolvedValueOnce({ plans: [] });
    vi.spyOn(api, 'getBillingModules').mockResolvedValueOnce({
      modules: [
        {
          key: 'tipping',
          name: 'Direct UPI Tipping',
          description: 'Direct zero-commission P2P waitstaff tipping',
          monthlyPriceInr: 99,
          includedCapabilities: [],
          sortOrder: 1,
          isActive: true,
        },
        {
          key: 'reviews',
          name: 'Google Reviews Booster',
          description: 'Google Maps review booster',
          monthlyPriceInr: 99,
          includedCapabilities: [],
          sortOrder: 2,
          isActive: true,
        },
        {
          key: 'ordering',
          name: 'Complete Ordering Suite',
          description: 'QR self-ordering, Waiter Portal, KDS, Loyalty & Razorpay',
          monthlyPriceInr: 799,
          includedCapabilities: [],
          sortOrder: 3,
          isActive: true,
        },
      ],
      durationDiscounts: [
        { durationMonths: 1, label: 'Monthly', discountPercent: 0, isActive: true },
      ],
    });
    vi.spyOn(api, 'getRestaurantDetails').mockResolvedValueOnce({
      restaurant: {
        ...mockRestaurantsResponse.restaurants[0]!,
        enabledModules: ['tipping', 'reviews'],
      },
      owner: null,
      subscription: {
        id: 'sub-custom-1',
        status: 'active',
        currentPeriodStart: '2026-11-01T00:00:00.000Z',
        currentPeriodEnd: '2026-12-01T00:00:00.000Z',
        trialEndsAt: null,
        planId: null,
        planName: 'Custom Plan (Tipping + Reviews)',
        planCode: 'custom',
        priceInr: 198,
        monthlyFeeInr: 198,
        durationMonths: 1,
        enabledModules: ['tipping', 'reviews'],
      },
      stats: {
        staffCount: 4,
        tablesCount: 10,
        qrTokensCount: 10,
        rootQrToken: 'tok-1',
        tipsCount: 12,
        totalTipsAmountInr: 900,
        reviewClicksCount: 5,
        invoicesCount: 1,
        totalBilledInr: 198,
      },
    });
    const updateEntitlementsSpy = vi.spyOn(api, 'updateTenantEntitlements').mockResolvedValueOnce({
      message: 'Updated modules for restaurant (Custom Plan (Tipping + Reviews + Ordering))',
      subscriptionId: 'sub-custom-1',
      enabledModules: ['tipping', 'reviews', 'ordering'],
      customPlanName: 'Custom Plan (Tipping + Reviews + Ordering)',
      priceInr: 997,
      monthlyFeeInr: 997,
      durationMonths: 1,
    });

    renderWithProviders(<RestaurantManagementScreen />, 'super_admin');

    await waitFor(() => {
      expect(screen.getByText('The Bombay Canteen')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('The Bombay Canteen').closest('tr')!);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Customize Plan Modules/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Customize Plan Modules/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Save Tenant Entitlements/i })).toBeInTheDocument();
      expect(screen.getByText('₹799/mo')).toBeInTheDocument();
    });

    const orderingCheckbox = screen.getByLabelText(/Complete Ordering Suite/i);
    fireEvent.click(orderingCheckbox);

    fireEvent.click(screen.getByRole('button', { name: /Save Tenant Entitlements/i }));

    await waitFor(() => {
      expect(updateEntitlementsSpy).toHaveBeenCalledWith(
        'rest-001',
        expect.objectContaining({
          enabledModules: ['tipping', 'reviews', 'ordering'],
          durationMonths: 1,
        }),
      );
    });
  });
});
