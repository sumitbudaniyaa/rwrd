import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { ToastProvider } from '@tiptable/ui';
import { DashboardOverview } from '../src/screens/DashboardOverview.js';
import {
  api,
  type AdminUser,
  type AnalyticsResponse,
  type StaffAdminItem,
} from '../src/services/api.js';
import { AuthContext } from '../src/context/AuthContext.js';

const mockAnalytics: AnalyticsResponse = {
  dateRange: { startDate: '2026-11-01', endDate: '2026-11-07' },
  metrics: {
    scans: 150,
    staffViews: 85,
    tipsInitiatedCount: 30,
    tipsInitiatedVolumeInr: 2500,
    reviewTaps: 12,
  },
  dailyTimeline: [],
  staffBreakdown: [],
};

const mockAuthValue = {
  user: {
    id: 'user-1',
    email: 'admin@bombaycanteen.com',
    fullName: 'Sarah Miller',
    role: 'owner' as const,
    restaurantId: 'rest-1',
    hasActivePlan: true,
    subscriptionStatus: 'active' as const,
  },
  restaurant: {
    id: 'rest-1',
    name: 'The Bombay Canteen',
    slug: 'the-bombay-canteen',
    logoUrl: null,
    googleReviewUrl: 'https://maps.app.goo.gl/example',
  },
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
  refreshUser: vi.fn(),
};

function renderOverview(staffList: StaffAdminItem[], userOverrides: Partial<AdminUser> = {}) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

  vi.spyOn(api, 'getAnalytics').mockResolvedValue(mockAnalytics);
  vi.spyOn(api, 'getStaffList').mockResolvedValue({ staff: staffList });

  const baseUser: AdminUser = { ...mockAuthValue.user };
  const authValue = {
    ...mockAuthValue,
    user: {
      ...baseUser,
      ...userOverrides,
    },
  };

  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AuthContext.Provider value={authValue}>
          <BrowserRouter>
            <DashboardOverview />
          </BrowserRouter>
        </AuthContext.Provider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('DashboardOverview Screen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders greeting and Manage Staff button', async () => {
    renderOverview([]);

    expect(screen.getByRole('button', { name: /Manage Staff/i })).toBeInTheDocument();
  });

  it('renders cursive "add staff" callout with freestyle arrow when restaurant has no staff members', async () => {
    renderOverview([]);

    await waitFor(() => {
      expect(screen.getByText('add staff')).toBeInTheDocument();
      expect(screen.getByLabelText('Add staff callout')).toBeInTheDocument();
    });
  });

  it('hides cursive "add staff" callout when restaurant already has active staff', async () => {
    const mockStaffItem: StaffAdminItem = {
      id: 'staff-1',
      restaurantId: 'rest-1',
      displayName: 'Aarav Patel',
      roleLabel: 'Head Server',
      maskedVpa: 'aarav@upi',
      photoUrl: null,
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };

    renderOverview([mockStaffItem]);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Manage Staff/i })).toBeInTheDocument();
    });

    expect(screen.queryByText('add staff')).toBeNull();
    expect(screen.queryByLabelText('Add staff callout')).toBeNull();
    expect(screen.queryByLabelText('Subscription grace period warning')).toBeNull();
  });

  it('renders grace period subscription renewal card with concise copy and opens renewal dialog', async () => {
    const periodEndIso = new Date(Date.now() - 20 * 60 * 60 * 1000).toISOString();
    const graceEndIso = new Date(Date.now() + 28 * 60 * 60 * 1000).toISOString();

    vi.spyOn(api, 'getRestaurantSettings').mockResolvedValue({
      restaurant: {
        id: 'rest-1',
        name: 'The Bombay Canteen',
        slug: 'the-bombay-canteen',
        logoUrl: null,
        googleReviewUrl: 'https://maps.app.goo.gl/example',
        tipPresets: [20, 50, 100, 200],
        minTipInr: 10,
        maxTipInr: 5000,
        isActive: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
      subscription: {
        id: 'sub-1',
        status: 'active',
        planId: 'plan-3m',
        planName: '3 Months',
        planCode: 'quarterly',
        priceInr: 269,
        durationMonths: 3,
        monthlyFeeInr: 90,
        currentPeriodStart: '2026-08-28T00:00:00Z',
        currentPeriodEnd: periodEndIso,
        trialEndsAt: null,
      },
    });

    vi.spyOn(api, 'getBillingPlans').mockResolvedValue({
      plans: [
        {
          id: 'plan-1m',
          name: '1 Month',
          code: 'monthly',
          priceInr: 99,
          durationMonths: 1,
          monthlyFeeInr: 99,
        },
        {
          id: 'plan-3m',
          name: '3 Months',
          code: 'quarterly',
          priceInr: 269,
          durationMonths: 3,
          monthlyFeeInr: 90,
        },
        {
          id: 'plan-6m',
          name: '6 Months',
          code: 'semi_annual',
          priceInr: 549,
          durationMonths: 6,
          monthlyFeeInr: 92,
        },
        {
          id: 'plan-12m',
          name: '12 Months (Yearly)',
          code: 'yearly',
          priceInr: 1029,
          durationMonths: 12,
          monthlyFeeInr: 86,
        },
      ],
    });

    const paySpy = vi.spyOn(api, 'completeOnboardingPayment').mockResolvedValue({
      message: 'Plan "12 Months (Yearly)" successfully activated',
      accessToken: 'renewed.token',
      subscription: {
        planId: 'plan-12m',
        planName: '12 Months (Yearly)',
        priceInr: 1029,
        durationMonths: 12,
        status: 'active',
        currentPeriodEnd: '2027-11-28T00:00:00Z',
      },
      hasActivePlan: true,
    });

    renderOverview([], {
      inGracePeriod: true,
      currentPeriodEnd: periodEndIso,
      gracePeriodEndsAt: graceEndIso,
    });

    await waitFor(() => {
      expect(screen.getByLabelText('Subscription grace period warning')).toBeInTheDocument();
    });

    expect(screen.getByTestId('grace-warning-icon')).toBeInTheDocument();
    expect(screen.getByText('subscription ending')).toBeInTheDocument();
    expect(screen.getByText('subscription ending')).not.toHaveClass('font-serif');
    expect(screen.getByText(/1 day .* left/i)).toBeInTheDocument();
    expect(screen.queryByText(/renew to continue using services/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/2-day grace period/i)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Renew Subscription/i }));

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByRole('radiogroup', { name: /Subscription plans/i })).toBeInTheDocument();
    });

    const dialogTitleHeading = screen.getByText('renew subscription');
    expect(dialogTitleHeading).toBeInTheDocument();
    expect(dialogTitleHeading).not.toHaveClass('font-serif');
    expect(dialogTitleHeading.parentElement?.querySelector('svg')).toBeNull();
    expect(screen.queryByText(/Plan ended on/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Keep your highlighted plan/i)).not.toBeInTheDocument();
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(screen.getByText('Current')).toBeInTheDocument();
    // Current 3 Months plan is pre-selected by default so admin can immediately repeat or pick another
    expect(screen.getByRole('radio', { name: /3 Months/i })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByRole('button', { name: /Repeat & Renew • ₹269/i })).toBeInTheDocument();

    // Dialog container holds fixed width class on FadeIn shell and compact h-8 footer buttons
    const dialog = screen.getByRole('dialog');
    expect(dialog.firstElementChild).toHaveClass('w-full', 'max-w-xl');

    // Selecting 12 Months (Yearly) keeps the renew button concise and compact on one line
    fireEvent.click(screen.getByRole('radio', { name: /12 Months \(Yearly\)/i }));

    const cancelButton = screen.getByRole('button', { name: /^Cancel$/i });
    const renewButton = screen.getByRole('button', { name: /Renew • ₹1029/i });
    expect(cancelButton).toHaveClass('h-8', 'whitespace-nowrap');
    expect(renewButton).toHaveClass('h-8', 'whitespace-nowrap');
    expect(renewButton).not.toHaveClass('h-9');

    fireEvent.click(renewButton);

    await waitFor(() => {
      expect(paySpy).toHaveBeenCalledWith('plan-12m');
      expect(mockAuthValue.refreshUser).toHaveBeenCalled();
    });
  });
});
