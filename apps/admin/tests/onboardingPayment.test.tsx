import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { OnboardingPaymentScreen } from '../src/screens/OnboardingPaymentScreen.js';
import { AuthContext } from '../src/context/AuthContext.js';
import { api } from '../src/services/api.js';

const mockUnpaidUser = {
  id: 'usr-123',
  email: 'owner@establishment.com',
  fullName: 'Vikram Batra',
  role: 'admin',
  restaurantId: 'rest-123',
  hasActivePlan: false,
};

const mockRestaurant = {
  id: 'rest-123',
  name: 'O Pedro',
  slug: 'o-pedro',
  logoUrl: null,
};

const mockBillingPlans = [
  {
    id: 'plan-1',
    name: '1 Month',
    code: 'monthly',
    priceInr: 99,
    durationMonths: 1,
    monthlyFeeInr: 99,
  },
  {
    id: 'plan-2',
    name: '3 Months',
    code: 'quarterly',
    priceInr: 269,
    durationMonths: 3,
    monthlyFeeInr: 90,
  },
  {
    id: 'plan-3',
    name: '6 Months',
    code: 'semi_annual',
    priceInr: 549,
    durationMonths: 6,
    monthlyFeeInr: 91,
  },
  {
    id: 'plan-4',
    name: '12 Months',
    code: 'yearly',
    priceInr: 1029,
    durationMonths: 12,
    monthlyFeeInr: 85,
  },
];

const renderWithContext = (
  ui: React.ReactElement,
  refreshUserMock = vi.fn(),
  userOverrides?: Partial<typeof mockUnpaidUser> & {
    subscriptionStatus?: string;
    lastPlanId?: string | null;
  },
) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });

  const authValue = {
    user: { ...mockUnpaidUser, ...userOverrides },
    restaurant: mockRestaurant,
    accessToken: 'mock.token',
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
    refreshUser: refreshUserMock,
  };

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={authValue}>
        <BrowserRouter>{ui}</BrowserRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
};

describe('Onboarding Payment Screen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders plan options and allows selecting and completing payment', async () => {
    vi.spyOn(api, 'getBillingPlans').mockResolvedValueOnce({ plans: mockBillingPlans });
    const paySpy = vi.spyOn(api, 'completeOnboardingPayment').mockResolvedValueOnce({
      message: 'Plan "6 Months" successfully activated',
      accessToken: 'fresh.paid.token',
      subscription: {
        planId: 'plan-3',
        planName: '6 Months',
        priceInr: 549,
        durationMonths: 6,
        status: 'active',
        currentPeriodEnd: '2027-05-10T00:00:00Z',
      },
      hasActivePlan: true,
    });
    const refreshUserMock = vi.fn().mockResolvedValue(undefined);

    renderWithContext(<OnboardingPaymentScreen />, refreshUserMock);

    // Headline and restaurant branding
    expect(screen.getByText(/activate your establishment/i)).toBeInTheDocument();
    expect(screen.getByText('O Pedro')).toBeInTheDocument();

    // Verify removed clutter is NOT in the document
    expect(screen.queryByText(/mandatory plan activation/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/instant qr placards/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/direct staff upi/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/48-hour grace protection/i)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/authorized establishment billing and credentialing/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/instant activation via upi deep link or standard checkout/i),
    ).not.toBeInTheDocument();

    // Verify plans and beUI duration tabs are displayed
    await waitFor(() => {
      expect(screen.getAllByText('1 Month').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('3 Months').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('6 Months').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByText('12 Months').length).toBeGreaterThanOrEqual(1);
      expect(screen.getAllByRole('tab')).toHaveLength(4);
    });

    // Verify beUI tabs interaction: click 1 Month tab
    const tabs = screen.getAllByRole('tab');
    fireEvent.click(tabs[0]!); // Click '1 Month' tab

    // Check pricing values
    expect(screen.getByText('₹99')).toBeInTheDocument();
    expect(screen.getByText('₹269')).toBeInTheDocument();
    expect(screen.getByText('₹549')).toBeInTheDocument();
    expect(screen.getByText('₹1029')).toBeInTheDocument();

    // Check sticky dock typography: plan name on line 1 without dash, price on line 2
    expect(screen.getByText('1 Month Plan Selected')).toBeInTheDocument();
    expect(screen.getByText('₹99 INR')).toBeInTheDocument();
    expect(screen.queryByText(/1 Month Plan Selected —/i)).not.toBeInTheDocument();

    // Click Proceed to Pay
    const proceedBtn = screen.getByRole('button', { name: /proceed to pay/i });
    fireEvent.click(proceedBtn);

    // Modal opens
    await waitFor(() => {
      expect(screen.getByText(/complete plan payment/i)).toBeInTheDocument();
      expect(screen.getByText(/standard upi deep link/i)).toBeInTheDocument();
    });

    // Click Confirm & Activate
    const confirmBtn = screen.getByRole('button', { name: /confirm & activate/i });
    fireEvent.click(confirmBtn);

    await waitFor(() => {
      expect(paySpy).toHaveBeenCalledWith('plan-1');
      expect(refreshUserMock).toHaveBeenCalled();
    });
  });

  it('renders reactivation copy, replaces Popular with Last Chosen Plan, and pre-selects lastPlanId when subscription ended', async () => {
    vi.spyOn(api, 'getBillingPlans').mockResolvedValueOnce({ plans: mockBillingPlans });
    const paySpy = vi.spyOn(api, 'completeOnboardingPayment').mockResolvedValueOnce({
      message: 'Plan "1 Month" successfully activated',
      accessToken: 'fresh.reactivated.token',
      subscription: {
        planId: 'plan-1',
        planName: '1 Month',
        priceInr: 99,
        durationMonths: 1,
        status: 'active',
        currentPeriodEnd: '2027-01-30T00:00:00Z',
      },
      hasActivePlan: true,
    });
    const refreshUserMock = vi.fn().mockResolvedValue(undefined);

    renderWithContext(<OnboardingPaymentScreen />, refreshUserMock, {
      hasActivePlan: false,
      subscriptionStatus: 'past_due',
      lastPlanId: 'plan-1',
    });

    expect(screen.getByText(/subscription reactivation/i)).toBeInTheDocument();
    expect(screen.getByText(/reactivate your subscription/i)).toBeInTheDocument();
    expect(screen.getByText(/your subscription has ended/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Last Chosen')).toBeInTheDocument();
      expect(screen.getByText('Last Chosen Plan')).toBeInTheDocument();
      expect(screen.getByText('1 Month Plan Selected')).toBeInTheDocument();
      expect(screen.getByText('₹99 INR')).toBeInTheDocument();
    });

    expect(screen.queryByText('Popular')).not.toBeInTheDocument();
    expect(screen.queryByText('Popular (6 Mos)')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /proceed to pay/i }));

    await waitFor(() => {
      expect(screen.getByText(/reactivate plan payment/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /confirm & reactivate/i }));

    await waitFor(() => {
      expect(paySpy).toHaveBeenCalledWith('plan-1');
      expect(refreshUserMock).toHaveBeenCalled();
    });
  });

  it('supports Build Custom Plan mode with server quote and custom module checkout', async () => {
    vi.spyOn(api, 'getBillingPlans').mockResolvedValueOnce({ plans: mockBillingPlans });
    vi.spyOn(api, 'getBillingModules').mockResolvedValueOnce({
      modules: [
        {
          key: 'tipping',
          name: 'Direct UPI Tipping',
          description: 'Direct waitstaff UPI tipping',
          monthlyPriceInr: 99,
          includedCapabilities: ['Encrypted Waitstaff VPAs'],
          sortOrder: 1,
          isActive: true,
        },
        {
          key: 'reviews',
          name: 'Google Reviews Booster',
          description: '1-tap Google review booster',
          monthlyPriceInr: 99,
          includedCapabilities: ['Place ID Generator'],
          sortOrder: 2,
          isActive: true,
        },
        {
          key: 'ordering',
          name: 'Complete Ordering Suite',
          description: 'QR self-ordering, Waiter Portal, Kitchen KDS, loyalty & Razorpay',
          monthlyPriceInr: 799,
          includedCapabilities: ['QR Digital Menu', 'Waiter Portal & KDS'],
          sortOrder: 3,
          isActive: true,
        },
      ],
      durationDiscounts: [
        { durationMonths: 1, label: 'Monthly', discountPercent: 0, isActive: true },
        { durationMonths: 3, label: 'Quarterly', discountPercent: 10, isActive: true },
      ],
    });
    const quoteSpy = vi.spyOn(api, 'quoteCustomPlan').mockImplementation(async (mods, dur) => {
      const subtotal = mods.reduce((sum, m) => sum + (m === 'ordering' ? 799 : 99), 0);
      const disc = dur === 3 ? 10 : 0;
      const raw = subtotal * dur;
      const total = Math.round((raw * (100 - disc)) / 100);
      return {
        quote: {
          modules: mods,
          durationMonths: dur,
          baseMonthlyInr: subtotal,
          discountPercent: disc,
          effectiveMonthlyInr: Math.round(total / dur),
          totalPriceInr: total,
          savingsInr: raw - total,
        },
      };
    });
    const paySpy = vi.spyOn(api, 'completeOnboardingPayment').mockResolvedValueOnce({
      message: 'Custom plan activated',
      accessToken: 'fresh.custom.token',
      subscription: {
        planId: null,
        planName: 'Custom Plan (Tipping + Ordering)',
        priceInr: 2425,
        durationMonths: 3,
        enabledModules: ['tipping', 'ordering'],
        status: 'active',
        currentPeriodEnd: '2027-03-01T00:00:00Z',
      },
      hasActivePlan: true,
      enabledModules: ['tipping', 'ordering'],
    });
    const refreshUserMock = vi.fn().mockResolvedValue(undefined);

    renderWithContext(<OnboardingPaymentScreen />, refreshUserMock);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Build Custom Plan/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Build Custom Plan/i }));

    await waitFor(() => {
      expect(screen.getByText('Complete Ordering Suite')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Google Reviews Booster/i }));
    fireEvent.click(screen.getByRole('button', { name: /Complete Ordering Suite/i }));
    fireEvent.click(screen.getByRole('button', { name: /3 Months/i }));

    await waitFor(() => {
      expect(quoteSpy).toHaveBeenCalledWith(['tipping', 'ordering'], 3);
      expect(screen.getByText('Total: ₹2425 INR')).toBeInTheDocument();
      expect(screen.getByText('Custom (Tipping + Ordering) Plan Selected')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /proceed to pay/i }));

    await waitFor(() => {
      expect(screen.getByText(/complete plan payment/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /confirm & activate/i }));

    await waitFor(() => {
      expect(paySpy).toHaveBeenCalledWith({
        modules: ['tipping', 'ordering'],
        durationMonths: 3,
      });
      expect(refreshUserMock).toHaveBeenCalled();
    });
  });
});
