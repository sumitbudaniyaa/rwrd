import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { DPDP_LOYALTY_CONSENT_VERSION, type MenuItemDTO, type OrderDTO } from '@tiptable/shared';
import { App } from '../src/App.js';
import { api } from '../src/services/api.js';

describe('M12-T01 Customer Loyalty, Favorites & DPDP Consent Flows', () => {
  const restaurantId = '11111111-1111-4111-8111-111111111111';
  const tableId = '22222222-2222-4222-8222-222222222222';
  const catId = '33333333-3333-4333-8333-333333333333';
  const itemId = '44444444-4444-4444-8444-444444444444';
  const rewardId = '55555555-5555-4555-8555-555555555555';
  const challengeId = '66666666-6666-4666-8666-666666666666';
  const profileId = '77777777-7777-4777-8777-777777777777';
  const nowIso = '2026-12-04T12:00:00.000Z';

  const mockResolvedOrdering = {
    restaurant: {
      id: restaurantId,
      name: 'Bombay Canteen',
      slug: 'bombay-canteen',
      logoUrl: null,
      googleReviewUrl: 'https://maps.app.goo.gl/bombay',
      tipPresets: [20, 50, 100],
      minTipInr: 10,
      maxTipInr: 5000,
      tippingEnabled: true,
      reviewsEnabled: true,
      enabledModules: ['tipping', 'reviews', 'ordering'] as ('tipping' | 'reviews' | 'ordering')[],
      hasActiveStaff: true,
    },
    table: {
      id: tableId,
      tableNumber: '04',
      section: 'Main',
      seats: 4,
      status: 'occupied' as const,
      activeSession: null,
    },
  };

  const mockMenu = {
    categories: [
      {
        id: catId,
        restaurantId,
        name: 'Small Plates',
        description: null,
        imageUrl: null,
        sortOrder: 0,
        isActive: true,
        itemCount: 1,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    items: [
      {
        id: itemId,
        restaurantId,
        categoryId: catId,
        name: 'Kejriwal Toast',
        description: 'Signature sourdough cheese toast',
        imageUrl: null,
        basePricePaise: 40000,
        dietaryType: 'egg',
        tags: ['signature'],
        prepTimeMinutes: 12,
        loyaltyPoints: 25,
        trackStock: false,
        stockQuantity: null,
        lowStockThreshold: 0,
        isAvailable: true,
        isFeatured: true,
        sortOrder: 0,
        modifierGroups: [],
        recipeIngredients: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ] as MenuItemDTO[],
  };

  const mockReward = {
    id: rewardId,
    restaurantId,
    title: '₹100 Loyalty Off',
    description: 'Valid on orders ₹200+',
    rewardType: 'fixed_discount' as const,
    pointsCost: 150,
    discountPaise: 10000,
    discountPercent: null,
    maxDiscountPaise: null,
    freeMenuItemId: null,
    freeMenuItemName: null,
    minOrderPaise: 20000,
    isActive: true,
    sortOrder: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('toggles guest favorites, enforces DPDP consent before OTP, redeems reward at checkout, and erases diner profile', async () => {
    vi.spyOn(api, 'resolveToken').mockResolvedValue(mockResolvedOrdering);
    vi.spyOn(api, 'joinTableSession').mockResolvedValue({
      session: {
        id: 'sess-1',
        restaurantId,
        tableId,
        status: 'open',
        partySize: null,
        openedBy: 'qr',
        openedAt: nowIso,
        billingRequestedAt: null,
        closedAt: null,
      },
      created: false,
      tableNumber: '04',
    });
    vi.spyOn(api, 'getMenu').mockResolvedValue(mockMenu);
    vi.spyOn(api, 'getLoyaltyOverview').mockResolvedValue({
      program: {
        isEnabled: true,
        pointsPer100Inr: 10,
        welcomeBonusPoints: 50,
        pointExpiryDays: null,
        consentNoticeVersion: DPDP_LOYALTY_CONSENT_VERSION,
      },
      rewards: [mockReward],
      profile: null,
    });

    const requestOtpSpy = vi.spyOn(api, 'requestLoyaltyOtp').mockResolvedValue({
      challengeId,
      expiresInSeconds: 300,
      phoneMasked: '+91 ••••••3210',
      deliveryChannel: 'dev_console',
    });

    const verifiedProfile = {
      id: profileId,
      restaurantId,
      phoneMasked: '+91 ••••••3210',
      displayName: 'Aarav',
      pointsBalance: 250,
      lifetimePointsEarned: 250,
      lifetimePointsRedeemed: 0,
      visitCount: 2,
      dpdpConsentVersion: DPDP_LOYALTY_CONSENT_VERSION,
      dpdpConsentRecordedAt: nowIso,
      favoriteMenuItemIds: [itemId],
      recentTransactions: [],
    };

    const verifyOtpSpy = vi.spyOn(api, 'verifyLoyaltyOtp').mockResolvedValue({
      dinerToken: 'diner-jwt-123',
      expiresInSeconds: 2592000,
      profile: verifiedProfile,
      isNewEnrollment: true,
    });

    const placedOrder: OrderDTO = {
      id: 'ord-loyalty-1',
      restaurantId,
      tableId,
      tableNumber: '04',
      tableSessionId: 'sess-1',
      orderNumber: 'ORD-0011',
      idempotencyKey: 'idem-11',
      orderType: 'dine_in',
      placedBy: 'diner',
      placedByUserId: null,
      guestName: null,
      guestNotes: null,
      status: 'pending',
      paymentMode: 'counter',
      paymentStatus: 'unpaid',
      subtotalPaise: 40000,
      gstRateBps: 500,
      cgstPaise: 1000,
      sgstPaise: 1000,
      taxPaise: 2000,
      discountPaise: 10000,
      totalPaise: 32000,
      loyaltyDinerId: profileId,
      loyaltyRewardId: rewardId,
      loyaltyPointsRedeemed: 150,
      loyaltyPointsEarned: 0,
      confirmedAt: null,
      preparingAt: null,
      readyAt: null,
      servedAt: null,
      cancelledAt: null,
      cancelReason: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      items: [],
      payments: [],
    };

    const placeOrderSpy = vi.spyOn(api, 'placeOrder').mockResolvedValue({
      order: placedOrder,
      idempotentReplay: false,
    });
    vi.spyOn(api, 'getSessionOrders').mockResolvedValue({
      tableId,
      tableNumber: '04',
      sessionId: 'sess-1',
      orders: [placedOrder],
    });
    vi.spyOn(api, 'getWaiterCallStatus').mockResolvedValue({
      tableId,
      tableNumber: '04',
      calls: [],
      activeSession: null,
    });
    const eraseSpy = vi.spyOn(api, 'eraseLoyaltyProfile').mockResolvedValue({ deleted: true });

    window.history.pushState({}, 'Menu', '/t/qr-table-4/menu');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Kejriwal Toast')).toBeInTheDocument();
      expect(screen.getByText('+25 pts')).toBeInTheDocument();
    });

    // Toggle favorite heart locally before OTP opt-in
    fireEvent.click(screen.getByLabelText('Toggle favorite for Kejriwal Toast'));
    expect(screen.getByText('Favorites (1)')).toBeInTheDocument();

    // Open Loyalty modal
    fireEvent.click(screen.getByLabelText('Open loyalty rewards'));
    await waitFor(() => {
      expect(screen.getByText('Bombay Canteen Perks')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Mobile Number/i), { target: { value: '9876543210' } });

    // Submit without DPDP consent -> rejected in UI
    fireEvent.click(screen.getByRole('button', { name: /Send 6-Digit Verification OTP/i }));
    expect(screen.getByText(/Please accept the DPDP Act 2023 consent notice/i)).toBeInTheDocument();
    expect(requestOtpSpy).not.toHaveBeenCalled();

    // Check DPDP consent checkbox and request OTP
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Send 6-Digit Verification OTP/i }));

    await waitFor(() => {
      expect(requestOtpSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          token: 'qr-table-4',
          phone: '9876543210',
          consentAccepted: true,
        }),
      );
      expect(screen.getByLabelText(/6-Digit Verification Code/i)).toBeInTheDocument();
    });

    // Update overview mock to return verified profile strictly when dinerToken is sent
    vi.spyOn(api, 'getLoyaltyOverview').mockImplementation(async (_t, dToken) => ({
      program: {
        isEnabled: true,
        pointsPer100Inr: 10,
        welcomeBonusPoints: 50,
        pointExpiryDays: null,
        consentNoticeVersion: DPDP_LOYALTY_CONSENT_VERSION,
      },
      rewards: [mockReward],
      profile: dToken ? verifiedProfile : null,
    }));

    // Verify OTP & confirm guest favorite synced
    fireEvent.change(screen.getByLabelText(/6-Digit Verification Code/i), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Verify & Unlock Perks/i }));

    await waitFor(() => {
      expect(verifyOtpSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          token: 'qr-table-4',
          challengeId,
          otp: '123456',
          syncFavoriteMenuItemIds: [itemId],
        }),
      );
      expect(screen.getByText('Verified Loyalty Wallet')).toBeInTheDocument();
      expect(screen.getAllByText('250 pts').length).toBeGreaterThan(0);
    });

    // Test self-service DPDP Erasure confirmation flow before closing
    fireEvent.click(screen.getByRole('button', { name: /Erase My Data/i }));
    fireEvent.click(screen.getByRole('button', { name: /Confirm Permanent Erase/i }));
    await waitFor(() => {
      expect(eraseSpy).toHaveBeenCalledWith('qr-table-4', 'diner-jwt-123');
    });

    // Re-open or test Checkout Redemption cleanly with a fresh verified session
    vi.spyOn(api, 'requestLoyaltyOtp').mockResolvedValueOnce({
      challengeId,
      expiresInSeconds: 300,
      phoneMasked: '+91 ••••••3210',
      deliveryChannel: 'dev_console',
    });
    vi.spyOn(api, 'verifyLoyaltyOtp').mockResolvedValueOnce({
      dinerToken: 'diner-jwt-456',
      expiresInSeconds: 2592000,
      profile: verifiedProfile,
      isNewEnrollment: false,
    });

    fireEvent.click(screen.getByLabelText('Open loyalty rewards'));
    fireEvent.change(screen.getByLabelText(/Mobile Number/i), { target: { value: '9876543210' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Send 6-Digit Verification OTP/i }));
    await waitFor(() => {
      expect(screen.getByLabelText(/6-Digit Verification Code/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/6-Digit Verification Code/i), {
      target: { value: '654321' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Verify & Unlock Perks/i }));
    await waitFor(() => {
      expect(screen.getByText('Verified Loyalty Wallet')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByLabelText('Close loyalty drawer'));

    // Add dish and redeem ₹100 Loyalty Off in CartCheckoutDrawer
    fireEvent.click(screen.getByRole('button', { name: '+ Add' }));
    fireEvent.click(screen.getByRole('button', { name: /View Cart/i }));

    await waitFor(() => {
      expect(screen.getByText('Your Table Cart')).toBeInTheDocument();
      expect(screen.getByText('₹100 Loyalty Off')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('₹100 Loyalty Off').closest('button')!);
    expect(screen.getByText('−₹100')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Send Order to Kitchen/i }));
    await waitFor(() => {
      expect(placeOrderSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          loyaltyRewardId: rewardId,
        }),
        'diner-jwt-456',
      );
    });
  });
});
