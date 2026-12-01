import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import type { ReactElement } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BillingManagementScreen } from '../src/screens/BillingManagementScreen.js';
import {
  api,
  type SubscriptionItem,
  type InvoiceItem,
  type InvoicesResponse,
  type AutoSuspendSweepResult,
  type BillingPlanItem,
} from '../src/services/api.js';
import { AuthContext } from '../src/context/AuthContext.js';

const mockSubscriptions: SubscriptionItem[] = [
  {
    id: 'sub-1',
    restaurantId: 'rest-1',
    restaurantName: 'Toit Brewpub',
    restaurantSlug: 'toit-brewpub',
    isRestaurantSuspended: false,
    planId: 'plan-standard',
    planName: 'Standard Flat',
    planCode: 'standard',
    monthlyFeeInr: 999,
    status: 'active',
    trialEndsAt: null,
    currentPeriodStart: '2026-11-01T00:00:00.000Z',
    currentPeriodEnd: '2026-12-01T00:00:00.000Z',
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
  },
  {
    id: 'sub-2',
    restaurantId: 'rest-2',
    restaurantName: 'Delinquent Cafe',
    restaurantSlug: 'delinquent-cafe',
    isRestaurantSuspended: true,
    planId: 'plan-standard',
    planName: 'Standard Flat',
    planCode: 'standard',
    monthlyFeeInr: 999,
    status: 'past_due',
    trialEndsAt: null,
    currentPeriodStart: '2026-10-01T00:00:00.000Z',
    currentPeriodEnd: '2026-11-01T00:00:00.000Z',
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-11-06T00:00:00.000Z',
  },
  {
    id: 'sub-3',
    restaurantId: 'rest-3',
    restaurantName: 'Unpaid Onboarding Diner',
    restaurantSlug: 'unpaid-onboarding-diner',
    isRestaurantActive: false,
    isRestaurantSuspended: false,
    planId: null,
    planName: null,
    planCode: null,
    monthlyFeeInr: null,
    status: 'unpaid',
    trialEndsAt: null,
    currentPeriodStart: null,
    currentPeriodEnd: null,
    createdAt: '2026-11-10T00:00:00.000Z',
    updatedAt: '2026-11-10T00:00:00.000Z',
  },
  {
    id: 'sub-4',
    restaurantId: 'rest-4',
    restaurantName: 'Jaipur Cafe',
    restaurantSlug: 'jaipur-cafe',
    isRestaurantActive: false,
    isRestaurantSuspended: false,
    planId: 'legacy-starter',
    planName: '1 Month',
    planCode: 'starter',
    monthlyFeeInr: 99,
    status: 'unpaid',
    trialEndsAt: null,
    currentPeriodStart: '2026-11-10T16:45:50.000Z',
    currentPeriodEnd: '2026-11-10T16:45:50.000Z',
    createdAt: '2026-11-10T16:45:50.000Z',
    updatedAt: '2026-11-10T16:45:50.000Z',
  },
];

const mockInvoices: InvoiceItem[] = [
  {
    id: 'inv-1',
    invoiceNumber: 'INV-100001',
    restaurantId: 'rest-1',
    restaurantName: 'Toit Brewpub',
    subscriptionId: 'sub-1',
    amountInr: 999,
    status: 'unpaid',
    dueDate: '2026-11-20',
    paidAt: null,
    createdAt: '2026-11-06T00:00:00.000Z',
  },
  {
    id: 'inv-2',
    invoiceNumber: 'INV-100002',
    restaurantId: 'rest-2',
    restaurantName: 'Delinquent Cafe',
    subscriptionId: 'sub-2',
    amountInr: 999,
    status: 'paid',
    dueDate: '2026-10-15',
    paidAt: '2026-10-14T00:00:00.000Z',
    createdAt: '2026-10-01T00:00:00.000Z',
  },
];

const mockPlans: BillingPlanItem[] = [
  {
    id: 'plan-quarterly',
    code: 'quarterly',
    name: 'Quarterly Growth',
    priceInr: 2699,
    monthlyFeeInr: 899,
    durationMonths: 3,
    maxStaff: 50,
    maxTables: 100,
    isActive: true,
  },
];

const mockInvoicesResponse: InvoicesResponse = {
  invoices: mockInvoices,
  pagination: {
    limit: 50,
    offset: 0,
    count: 2,
  },
};

const renderWithProviders = (
  ui: ReactElement,
  userRole: 'super_admin' | 'support' | 'finance' = 'super_admin',
) => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
    },
  });

  const mockAuthContext = {
    user: {
      id: 'usr-portal-1',
      email: 'staff@tiptable.in',
      fullName: 'Portal Staff',
      role: userRole,
    },
    accessToken: 'mock-portal-token',
    isAuthenticated: true,
    isLoading: false,
    login: vi.fn(),
    logout: vi.fn(),
  };

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={mockAuthContext}>
        <BrowserRouter>{ui}</BrowserRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
};

describe('BillingManagementScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(api, 'getSubscriptions').mockResolvedValue({ subscriptions: mockSubscriptions });
    vi.spyOn(api, 'getInvoices').mockResolvedValue(mockInvoicesResponse);
    vi.spyOn(api, 'getBillingPlans').mockResolvedValue({ plans: mockPlans });
    vi.spyOn(api, 'getBillingModules').mockResolvedValue({
      modules: [
        {
          key: 'tipping',
          name: 'Direct UPI Tipping',
          description: 'Direct P2P waitstaff UPI tipping',
          monthlyPriceInr: 99,
          includedCapabilities: [],
          sortOrder: 1,
          isActive: true,
        },
        {
          key: 'reviews',
          name: 'Google Reviews Booster',
          description: '1-tap Google review links',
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
        { durationMonths: 3, label: 'Quarterly', discountPercent: 10, isActive: true },
      ],
    });
  });

  it('renders billing header, stats overview, and subscriptions list', async () => {
    renderWithProviders(<BillingManagementScreen />);

    expect(screen.getByText('Billing & Subscriptions')).toBeInTheDocument();
    expect(
      screen.getByText(/Flat SaaS subscription management \(0% commission on tips\)/),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Toit Brewpub')).toBeInTheDocument();
      expect(screen.getByText('Delinquent Cafe')).toBeInTheDocument();
      expect(screen.getByText('/toit-brewpub')).toBeInTheDocument();
      expect(screen.getByText('Unpaid Onboarding Diner')).toBeInTheDocument();
      expect(screen.getByText('Jaipur Cafe')).toBeInTheDocument();
      expect(screen.getAllByText('Pending Selection')).toHaveLength(2);
      expect(screen.getAllByText('Inactive QR')).toHaveLength(2);
      expect(screen.getAllByText('Pending Payment')).toHaveLength(2);
      // Ensure the legacy unpaid plan data is strictly masked out
      expect(screen.queryByText('1 Month')).not.toBeInTheDocument();
    });

    expect(screen.getByText('Active Subscriptions')).toBeInTheDocument();
    expect(screen.getByText('Past Due / Delinquent')).toBeInTheDocument();
  });

  it('switches to Invoices Ledger tab and displays invoice records', async () => {
    renderWithProviders(<BillingManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText('Toit Brewpub')).toBeInTheDocument();
    });

    // Switch tab
    const invoicesTab = screen.getByRole('button', { name: /Invoices Ledger/i });
    fireEvent.click(invoicesTab);

    await waitFor(() => {
      expect(screen.getByText('INV-100001')).toBeInTheDocument();
      expect(screen.getByText('INV-100002')).toBeInTheDocument();
      expect(screen.getByText('Mark Paid')).toBeInTheDocument();
    });
  });

  it('calls updateInvoiceStatus when Mark Paid button is clicked', async () => {
    const markPaidSpy = vi.spyOn(api, 'updateInvoiceStatus').mockResolvedValue({
      invoice: {
        ...mockInvoices[0]!,
        status: 'paid',
        paidAt: new Date().toISOString(),
      },
    });

    renderWithProviders(<BillingManagementScreen />);

    // Switch to invoices tab
    const invoicesTab = screen.getByRole('button', { name: /Invoices Ledger/i });
    fireEvent.click(invoicesTab);

    await waitFor(() => {
      expect(screen.getByText('Mark Paid')).toBeInTheDocument();
    });

    const markPaidButton = screen.getByText('Mark Paid');
    fireEvent.click(markPaidButton);

    await waitFor(() => {
      expect(markPaidSpy).toHaveBeenCalledWith('inv-1', 'mark_paid');
    });
  });

  it('opens grace period sweep confirmation modal and triggers sweep', async () => {
    const sweepResult: AutoSuspendSweepResult = {
      evaluatedInvoicesCount: 1,
      newlySuspendedCount: 1,
      suspendedEstablishments: [
        {
          restaurantId: 'rest-2',
          restaurantName: 'Delinquent Cafe',
          invoiceNumber: 'INV-099999',
        },
      ],
    };

    const sweepSpy = vi.spyOn(api, 'runAutoSuspendCheck').mockResolvedValue(sweepResult);

    renderWithProviders(<BillingManagementScreen />);

    const sweepButton = screen.getByRole('button', { name: /Run Grace Period Sweep/i });
    fireEvent.click(sweepButton);

    await waitFor(() => {
      expect(screen.getByText('Run Grace Period Enforcement Sweep')).toBeInTheDocument();
      expect(
        screen.getByText(/Evaluates overdue invoices against the platform 7-day grace rule/),
      ).toBeInTheDocument();
    });

    const executeButton = screen.getByRole('button', { name: /Execute Sweep/i });
    fireEvent.click(executeButton);

    await waitFor(() => {
      expect(sweepSpy).toHaveBeenCalled();
      expect(screen.queryByText('Run Grace Period Enforcement Sweep')).toBeNull();
    });
  });

  it('hides mutation buttons for support role', async () => {
    renderWithProviders(<BillingManagementScreen />, 'support');

    expect(screen.getByText('Read-only Finance Access')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Run Grace Period Sweep/i }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Create Invoice/i })).not.toBeInTheDocument();
  });

  it('switches to SaaS Plans Pricing tab and opens edit price modal for super admin', async () => {
    const updateSpy = vi.spyOn(api, 'updateBillingPlan').mockResolvedValue({
      plan: {
        ...mockPlans[0]!,
        priceInr: 2999,
        monthlyFeeInr: 999,
      },
    });

    renderWithProviders(<BillingManagementScreen />, 'super_admin');

    // Click SaaS Plans Pricing tab
    const plansTab = screen.getByRole('button', { name: /SaaS Plans Pricing/i });
    fireEvent.click(plansTab);

    await waitFor(() => {
      expect(screen.getByText('SaaS Subscription Pricing Architecture')).toBeInTheDocument();
      expect(screen.getByText('Quarterly Growth')).toBeInTheDocument();
      expect(screen.getByText('₹2699')).toBeInTheDocument();
    });

    // Click Edit Pricing
    const editBtn = screen.getByRole('button', { name: /Edit Pricing/i });
    fireEvent.click(editBtn);

    await waitFor(() => {
      expect(screen.getByText(/Edit Plan Pricing: Quarterly Growth/)).toBeInTheDocument();
    });

    // Change total price and verify real-time auto-calculation of monthly fee
    const priceInput = screen.getByLabelText(/Total Price/i);
    const monthlyInput = screen.getByLabelText(/Monthly Fee/i) as HTMLInputElement;

    fireEvent.change(priceInput, { target: { value: '3000' } });
    // Plan duration is 3 months, so 3000 / 3 = 1000
    expect(monthlyInput.value).toBe('1000');

    // Submit form
    const saveBtn = screen.getByRole('button', { name: /Save Price Changes/i });
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        'plan-quarterly',
        expect.objectContaining({
          priceInr: 3000,
          monthlyFeeInr: 1000,
        }),
      );
    });
  });

  it('allows super admin to open delete confirmation dialog and safely delete a plan', async () => {
    const deleteSpy = vi.spyOn(api, 'deleteBillingPlan').mockResolvedValueOnce({
      message:
        'Plan has associated subscription records and was safely deactivated. Existing subscribers will continue until period end.',
      planId: 'plan-quarterly',
      action: 'deactivated',
    });

    renderWithProviders(<BillingManagementScreen />, 'super_admin');

    // Click SaaS Plans Pricing tab
    const plansTab = screen.getByRole('button', { name: /SaaS Plans Pricing/i });
    fireEvent.click(plansTab);

    await waitFor(() => {
      expect(screen.getByText('Quarterly Growth')).toBeInTheDocument();
    });

    // Click Delete button on the plan
    const deleteBtn = screen.getByRole('button', { name: /Delete Quarterly Growth plan/i });
    fireEvent.click(deleteBtn);

    // Verify confirmation modal opens
    await waitFor(() => {
      expect(screen.getByText(/Delete "Quarterly Growth" Plan\?/i)).toBeInTheDocument();
      expect(screen.getByText(/Grandfathered Subscriber Protection/i)).toBeInTheDocument();
      expect(
        screen.getByText(
          /If any restaurants currently subscribe to this tier, the plan is safely archived/i,
        ),
      ).toBeInTheDocument();
    });

    // Confirm deletion in dialog
    const confirmDeleteBtn = screen.getByRole('button', { name: /^Delete Plan$/i });
    fireEvent.click(confirmDeleteBtn);

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('plan-quarterly');
    });
  });

  it('renders Grace Period and Past Due live badges and QR statuses cleanly', async () => {
    vi.spyOn(api, 'getSubscriptions').mockResolvedValueOnce({
      subscriptions: [
        {
          id: 'sub-grace',
          restaurantId: 'rest-grace',
          restaurantName: 'Grace Cafe',
          restaurantSlug: 'grace-cafe',
          isRestaurantActive: true,
          isRestaurantSuspended: false,
          planId: 'plan-6m',
          planName: '6 Months',
          planCode: 'semi_annual',
          monthlyFeeInr: 91,
          priceInr: 549,
          durationMonths: 6,
          status: 'active',
          lifecycleStage: 'grace_period',
          inGracePeriod: true,
          gracePeriodEndsAt: '2026-12-02T00:00:00.000Z',
          trialEndsAt: null,
          currentPeriodStart: '2026-06-01T00:00:00.000Z',
          currentPeriodEnd: '2026-11-30T00:00:00.000Z',
          createdAt: '2026-06-01T00:00:00.000Z',
          updatedAt: '2026-11-30T00:00:00.000Z',
        },
        {
          id: 'sub-pastdue',
          restaurantId: 'rest-pastdue',
          restaurantName: 'Lapsed Bistro',
          restaurantSlug: 'lapsed-bistro',
          isRestaurantActive: true,
          isRestaurantSuspended: false,
          planId: 'plan-1m',
          planName: '1 Month',
          planCode: 'monthly',
          monthlyFeeInr: 99,
          priceInr: 99,
          durationMonths: 1,
          status: 'past_due',
          lifecycleStage: 'past_due',
          inGracePeriod: false,
          gracePeriodEndsAt: null,
          trialEndsAt: null,
          currentPeriodStart: '2026-10-20T00:00:00.000Z',
          currentPeriodEnd: '2026-11-20T00:00:00.000Z',
          createdAt: '2026-10-20T00:00:00.000Z',
          updatedAt: '2026-11-23T00:00:00.000Z',
        },
      ],
    });

    renderWithProviders(<BillingManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText('Grace Cafe')).toBeInTheDocument();
      expect(screen.getByText('Lapsed Bistro')).toBeInTheDocument();
    });

    expect(screen.getByText('1 currently in 48h grace window')).toBeInTheDocument();
    expect(screen.getByText('Grace QR')).toBeInTheDocument();
    expect(screen.getByText('Expired QR')).toBeInTheDocument();
    expect(screen.getAllByText('Grace Period').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Past Due').length).toBeGreaterThanOrEqual(2);
  });

  it('allows super admin to edit module catalog pricing and create a modular bundle plan', async () => {
    const updateModuleSpy = vi.spyOn(api, 'updateBillingModule').mockResolvedValueOnce({
      module: {
        key: 'ordering',
        name: 'Complete Ordering Suite',
        description: 'QR self-ordering, Waiter Portal, KDS, Loyalty & Razorpay',
        monthlyPriceInr: 899,
        includedCapabilities: [],
        sortOrder: 3,
        isActive: true,
      },
    });
    const createPlanSpy = vi.spyOn(api, 'createBillingPlan').mockResolvedValueOnce({
      id: 'plan-new-1',
      code: 'ordering_tipping_monthly',
      name: 'Ordering + Tipping Monthly',
      priceInr: 898,
      monthlyFeeInr: 898,
      durationMonths: 1,
      enabledModules: ['tipping', 'ordering'],
      isActive: true,
    } as any);

    renderWithProviders(<BillingManagementScreen />, 'super_admin');

    fireEvent.click(screen.getByRole('button', { name: /SaaS Plans Pricing/i }));

    await waitFor(() => {
      expect(screen.getByText('Modular Capability Catalog')).toBeInTheDocument();
      expect(screen.getByText('Complete Ordering Suite')).toBeInTheDocument();
      expect(screen.getByText('₹799')).toBeInTheDocument();
    });

    const editRateBtns = screen.getAllByRole('button', { name: /^Edit Rate$/i });
    fireEvent.click(editRateBtns[2]!);

    await waitFor(() => {
      expect(screen.getByText(/Edit Module Rate: Complete Ordering Suite/i)).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Base Monthly Price/i), {
      target: { value: '899' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Module Rate/i }));

    await waitFor(() => {
      expect(updateModuleSpy).toHaveBeenCalledWith(
        'ordering',
        expect.objectContaining({ monthlyPriceInr: 899 }),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: /Create Plan Bundle/i }));

    await waitFor(() => {
      expect(screen.getByText('Create Preset Plan Bundle')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Display Name/i), {
      target: { value: 'Ordering + Tipping Monthly' },
    });
    fireEvent.change(screen.getByLabelText(/Plan Code/i), {
      target: { value: 'ordering_tipping_monthly' },
    });
    fireEvent.click(screen.getAllByRole('button', { name: /^Create Plan Bundle$/i }).pop()!);

    await waitFor(() => {
      expect(createPlanSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'Ordering + Tipping Monthly',
          code: 'ordering_tipping_monthly',
          enabledModules: ['tipping', 'ordering'],
        }),
      );
    });
  });
});
