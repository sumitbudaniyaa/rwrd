import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { DPDP_LOYALTY_CONSENT_VERSION, type PlanModuleKey } from '@tiptable/shared';
import { ToastProvider } from '@tiptable/ui';
import { AuthContext } from '../src/context/AuthContext.js';
import { LoyaltyManagementScreen } from '../src/screens/LoyaltyManagementScreen.js';
import { api } from '../src/services/api.js';

function renderWithModules(enabledModules: PlanModuleKey[]) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
  });

  const authValue = {
    user: {
      id: 'usr-1',
      email: 'owner@bombaycanteen.com',
      fullName: 'Sameer Seth',
      role: 'owner',
      restaurantId: 'rest-123',
      hasActivePlan: true,
      enabledModules,
    },
    restaurant: {
      id: 'rest-123',
      name: 'Bombay Canteen',
      slug: 'bombay-canteen',
      enabledModules,
    },
    accessToken: 'dummy-token',
    tempToken: null,
    isLoading: false,
    isAuthenticated: true,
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
          <BrowserRouter>
            <LoyaltyManagementScreen />
          </BrowserRouter>
        </AuthContext.Provider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('M12-T01 Admin Loyalty Management Screen', () => {
  const nowIso = '2026-12-04T00:00:00.000Z';

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('locks Loyalty configuration behind Complete Ordering Suite entitlement when excluded', () => {
    const overviewSpy = vi.spyOn(api, 'getLoyaltyOverview').mockResolvedValue({} as never);
    renderWithModules(['tipping', 'reviews']);

    expect(screen.getByText('Complete Ordering Suite Required')).toBeInTheDocument();
    expect(overviewSpy).not.toHaveBeenCalled();
  });

  it('renders KPIs, updates program configuration, creates a reward perk, and deletes a reward', async () => {
    vi.spyOn(api, 'getMenuCatalog').mockResolvedValue({ categories: [], items: [] });
    vi.spyOn(api, 'getLoyaltyOverview').mockResolvedValue({
      program: {
        id: 'prog-1',
        restaurantId: 'rest-123',
        isEnabled: false,
        pointsPer100Inr: 10,
        welcomeBonusPoints: 50,
        pointExpiryDays: null,
        consentNoticeVersion: DPDP_LOYALTY_CONSENT_VERSION,
        updatedAt: nowIso,
      },
      rewards: [
        {
          id: 'rew-1',
          restaurantId: 'rest-123',
          title: 'Free Chai',
          description: 'Complimentary cutting chai',
          rewardType: 'fixed_discount',
          pointsCost: 80,
          discountPaise: 5000,
          discountPercent: null,
          maxDiscountPaise: null,
          freeMenuItemId: null,
          freeMenuItemName: null,
          minOrderPaise: 0,
          isActive: true,
          sortOrder: 0,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      summary: {
        enrolledDinersCount: 18,
        totalPointsOutstanding: 2450,
        totalPointsIssued: 3100,
        totalPointsRedeemed: 650,
        totalFavoritesCount: 44,
        redemptionsCount: 7,
      },
    });

    const updateProgSpy = vi.spyOn(api, 'updateLoyaltyProgram').mockResolvedValue({
      program: {
        id: 'prog-1',
        restaurantId: 'rest-123',
        isEnabled: true,
        pointsPer100Inr: 15,
        welcomeBonusPoints: 100,
        pointExpiryDays: 180,
        consentNoticeVersion: DPDP_LOYALTY_CONSENT_VERSION,
        updatedAt: nowIso,
      },
    });

    const createRewardSpy = vi.spyOn(api, 'createLoyaltyReward').mockResolvedValue({
      reward: {
        id: 'rew-2',
        restaurantId: 'rest-123',
        title: '₹150 Repeat Perk',
        description: null,
        rewardType: 'fixed_discount',
        pointsCost: 200,
        discountPaise: 15000,
        discountPercent: null,
        maxDiscountPaise: null,
        freeMenuItemId: null,
        freeMenuItemName: null,
        minOrderPaise: 50000,
        isActive: true,
        sortOrder: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    });

    const deleteRewardSpy = vi.spyOn(api, 'deleteLoyaltyReward').mockResolvedValue();

    renderWithModules(['tipping', 'reviews', 'ordering']);

    await waitFor(() => {
      expect(screen.getByText('Free Chai')).toBeInTheDocument();
      expect(screen.getByText('2,450')).toBeInTheDocument();
    });

    // Enable program & save settings
    fireEvent.click(screen.getByLabelText('Enable Diner Loyalty Program'));
    fireEvent.change(screen.getByLabelText('Points per ₹100 Spent'), { target: { value: '15' } });
    fireEvent.change(screen.getByLabelText('Welcome Bonus Points'), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText('Expiry Window (Days, optional)'), {
      target: { value: '180' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save Loyalty Settings/i }));

    await waitFor(() => {
      expect(updateProgSpy).toHaveBeenCalledWith('rest-123', {
        isEnabled: true,
        pointsPer100Inr: 15,
        welcomeBonusPoints: 100,
        pointExpiryDays: 180,
      });
    });

    // Open New Loyalty Perk form and submit
    fireEvent.click(screen.getByRole('button', { name: /New Loyalty Perk/i }));
    fireEvent.change(screen.getByLabelText('Perk Title'), {
      target: { value: '₹150 Repeat Perk' },
    });
    fireEvent.change(screen.getByLabelText('Points Required'), { target: { value: '200' } });
    fireEvent.change(screen.getByLabelText('Discount Amount (₹)'), { target: { value: '150' } });
    fireEvent.change(screen.getByLabelText('Min Food Subtotal (₹)'), { target: { value: '500' } });
    fireEvent.click(screen.getByRole('button', { name: /Create Perk/i }));

    await waitFor(() => {
      expect(createRewardSpy).toHaveBeenCalledWith(
        'rest-123',
        expect.objectContaining({
          title: '₹150 Repeat Perk',
          rewardType: 'fixed_discount',
          pointsCost: 200,
          discountPaise: 15000,
          minOrderPaise: 50000,
        }),
      );
    });

    // Delete existing reward
    fireEvent.click(screen.getByLabelText('Delete Free Chai'));
    await waitFor(() => {
      expect(deleteRewardSpy).toHaveBeenCalledWith('rest-123', 'rew-1');
    });
  });
});
