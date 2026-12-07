import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ToastProvider } from '@tiptable/ui';
import { AuthProvider } from '../src/context/AuthContext.js';
import { AdminLayout } from '../src/layouts/AdminLayout.js';
import { api } from '../src/services/api.js';

describe('M12-T03 Admin Multi-Branch Outlet Switcher UI', () => {
  const branchAId = '11111111-1111-4111-8111-111111111111';
  const branchBId = '22222222-2222-4222-8222-222222222222';
  const branchCId = '33333333-3333-4333-8333-333333333333';
  const groupId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

  beforeEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  function renderLayoutWithAuth() {
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: 0 },
        mutations: { retry: false },
      },
    });
    return {
      queryClient,
      ...render(
        <QueryClientProvider client={queryClient}>
          <ToastProvider position="bottom-right">
            <AuthProvider>
              <MemoryRouter initialEntries={['/']}>
                <Routes>
                  <Route path="/" element={<AdminLayout />}>
                    <Route index element={<div>Branch Home Content</div>} />
                  </Route>
                  <Route
                    path="/onboarding/payment"
                    element={<div>Activate Branch Plan Wall</div>}
                  />
                </Routes>
              </MemoryRouter>
            </AuthProvider>
          </ToastProvider>
        </QueryClientProvider>,
      ),
    };
  }

  it('switches outlets, updates per-branch modules dynamically, and clears prior branch caches', async () => {
    vi.spyOn(api, 'refresh').mockResolvedValue({
      accessToken: 'jwt-branch-a',
      expiresInSeconds: 900,
    });
    vi.spyOn(api, 'getMe').mockResolvedValue({
      user: {
        id: 'owner-1',
        email: 'owner@hungerinc.in',
        fullName: 'Sameer Seth',
        role: 'owner',
        restaurantId: branchAId,
        hasActivePlan: true,
        enabledModules: ['tipping', 'reviews', 'ordering'],
        subscriptionStatus: 'active',
      },
      restaurant: {
        id: branchAId,
        name: 'Bombay Canteen LP',
        slug: 'bombay-lp',
        googleReviewUrl: 'https://g.page/r/lp',
        enabledModules: ['tipping', 'reviews', 'ordering'],
        adminLayout: 'sidebar',
      },
    });
    vi.spyOn(api, 'getBranches').mockResolvedValue({
      group: { id: groupId, name: 'Hunger Inc Hospitality', slug: 'hunger-inc' },
      currentRestaurantId: branchAId,
      branches: [
        {
          restaurantId: branchAId,
          name: 'Bombay Canteen LP',
          slug: 'bombay-lp',
          logoUrl: null,
          adminLayout: 'sidebar',
          isActive: true,
          isSuspended: false,
          subscriptionStatus: 'active',
          hasActivePlan: true,
          enabledModules: ['tipping', 'reviews', 'ordering'],
          role: 'owner',
          isPrimaryHome: true,
          isCurrent: true,
        },
        {
          restaurantId: branchBId,
          name: 'Bombay Canteen Bandra',
          slug: 'bombay-bandra',
          logoUrl: null,
          adminLayout: 'pill',
          isActive: true,
          isSuspended: false,
          subscriptionStatus: 'active',
          hasActivePlan: true,
          enabledModules: ['tipping', 'reviews'],
          role: 'owner',
          isPrimaryHome: false,
          isCurrent: false,
        },
      ],
    });
    const switchSpy = vi.spyOn(api, 'switchBranch').mockResolvedValue({
      accessToken: 'jwt-branch-b',
      expiresInSeconds: 900,
      switchedFromRestaurantId: branchAId,
      switchedToRestaurantId: branchBId,
      user: {
        id: 'owner-1',
        email: 'owner@hungerinc.in',
        staffCode: null,
        fullName: 'Sameer Seth',
        role: 'owner',
        restaurantId: branchBId,
        totpEnabled: false,
        hasActivePlan: true,
        enabledModules: ['tipping', 'reviews'],
        subscriptionStatus: 'active',
        inGracePeriod: false,
        currentPeriodEnd: '2027-01-01T00:00:00.000Z',
        gracePeriodEndsAt: null,
        lastPlanId: 'plan-core',
      },
      restaurant: {
        id: branchBId,
        name: 'Bombay Canteen Bandra',
        slug: 'bombay-bandra',
        logoUrl: null,
        googleReviewUrl: 'https://g.page/r/bandra',
        tippingEnabled: true,
        reviewsEnabled: true,
        enabledModules: ['tipping', 'reviews'],
        adminLayout: 'pill',
        hasActiveStaff: true,
      },
    });

    const { queryClient } = renderLayoutWithAuth();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Switch branch outlet/i })).toBeInTheDocument();
    });

    // Ordering modules & Waiter/KDS links are present on Branch A
    expect(screen.getByText('Live Orders')).toBeInTheDocument();
    queryClient.setQueryData(['stale-branch-a-orders'], { count: 99 });

    fireEvent.click(screen.getByRole('button', { name: /Switch branch outlet/i }));
    expect(await screen.findByText('Hunger Inc Hospitality')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('option', { name: /Bombay Canteen Bandra/i }));

    await waitFor(() => {
      expect(switchSpy).toHaveBeenCalledWith(branchBId);
      expect(screen.getByRole('button', { name: /Switch branch outlet/i })).toHaveTextContent(
        'Bombay Canteen Bandra',
      );
    });

    // Prior Branch A cache evicted & Ordering nav links hidden on Tipping+Reviews Bandra outlet
    expect(queryClient.getQueryData(['stale-branch-a-orders'])).toBeUndefined();
    expect(screen.queryByText('Live Orders')).not.toBeInTheDocument();
  });

  it('creates a new unpaid sibling outlet for Owners and routes to plan activation', async () => {
    vi.spyOn(api, 'refresh').mockResolvedValue({
      accessToken: 'jwt-branch-a',
      expiresInSeconds: 900,
    });
    vi.spyOn(api, 'getMe').mockResolvedValue({
      user: {
        id: 'owner-1',
        email: 'owner@hungerinc.in',
        fullName: 'Sameer Seth',
        role: 'owner',
        restaurantId: branchAId,
        hasActivePlan: true,
        enabledModules: ['tipping', 'reviews'],
        subscriptionStatus: 'active',
      },
      restaurant: {
        id: branchAId,
        name: 'Bombay Canteen LP',
        slug: 'bombay-lp',
        googleReviewUrl: 'https://g.page/r/lp',
        enabledModules: ['tipping', 'reviews'],
        adminLayout: 'pill',
      },
    });
    vi.spyOn(api, 'getBranches').mockResolvedValue({
      group: null,
      currentRestaurantId: branchAId,
      branches: [
        {
          restaurantId: branchAId,
          name: 'Bombay Canteen LP',
          slug: 'bombay-lp',
          logoUrl: null,
          adminLayout: 'pill',
          isActive: true,
          isSuspended: false,
          subscriptionStatus: 'active',
          hasActivePlan: true,
          enabledModules: ['tipping', 'reviews'],
          role: 'owner',
          isPrimaryHome: true,
          isCurrent: true,
        },
      ],
    });
    const createSpy = vi.spyOn(api, 'createBranchOutlet').mockResolvedValue({
      group: { id: groupId, name: 'Bombay Hospitality', slug: 'bombay-hospitality' },
      branch: {
        restaurantId: branchCId,
        name: 'Bombay Canteen Juhu',
        slug: 'bombay-canteen-juhu',
        logoUrl: null,
        adminLayout: 'pill',
        isActive: true,
        isSuspended: false,
        subscriptionStatus: 'unpaid',
        hasActivePlan: false,
        enabledModules: [],
        role: 'owner',
        isPrimaryHome: false,
        isCurrent: false,
      },
    });
    vi.spyOn(api, 'switchBranch').mockResolvedValue({
      accessToken: 'jwt-branch-c',
      expiresInSeconds: 900,
      switchedFromRestaurantId: branchAId,
      switchedToRestaurantId: branchCId,
      user: {
        id: 'owner-1',
        email: 'owner@hungerinc.in',
        staffCode: null,
        fullName: 'Sameer Seth',
        role: 'owner',
        restaurantId: branchCId,
        totpEnabled: false,
        hasActivePlan: false,
        enabledModules: [],
        subscriptionStatus: 'unpaid',
        inGracePeriod: false,
        currentPeriodEnd: null,
        gracePeriodEndsAt: null,
        lastPlanId: null,
      },
      restaurant: {
        id: branchCId,
        name: 'Bombay Canteen Juhu',
        slug: 'bombay-canteen-juhu',
        logoUrl: null,
        googleReviewUrl: '',
        tippingEnabled: false,
        reviewsEnabled: false,
        enabledModules: [],
        adminLayout: 'pill',
        hasActiveStaff: false,
      },
    });

    renderLayoutWithAuth();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Switch branch outlet/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Switch branch outlet/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add Branch Outlet/i }));

    const dialog = await screen.findByRole('dialog', { name: /Add new branch outlet/i });
    fireEvent.change(screen.getByPlaceholderText(/Bombay Canteen — Bandra/i), {
      target: { value: 'Bombay Canteen Juhu' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Group/i), {
      target: { value: 'Bombay Hospitality' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Create Outlet/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        name: 'Bombay Canteen Juhu',
        groupName: 'Bombay Hospitality',
        tipPresets: [20, 50, 100, 200],
        minTipInr: 10,
        maxTipInr: 5000,
      });
      expect(dialog).not.toBeInTheDocument();
      expect(screen.getByText('Activate Branch Plan Wall')).toBeInTheDocument();
    });
  });
});
