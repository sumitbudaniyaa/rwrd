import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { ToastProvider } from '@tiptable/ui';
import { SettingsScreen } from '../src/screens/SettingsScreen.js';
import { api, type RestaurantSettings } from '../src/services/api.js';
import { AuthContext } from '../src/context/AuthContext.js';

const mockRestaurantSettings: RestaurantSettings = {
  id: 'rest-123',
  name: 'The Bombay Canteen',
  slug: 'the-bombay-canteen',
  logoUrl: 'https://cdn.tiptable.in/logo.png',
  googleReviewUrl: 'https://maps.app.goo.gl/bombaycanteen123',
  tipPresets: [20, 50, 100, 200],
  minTipInr: 10,
  maxTipInr: 5000,
  hasActiveStaff: true,
  isActive: true,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const createMockAuthContext = (role = 'admin') => ({
  user: {
    id: 'usr-1',
    email: 'admin@bombaycanteen.com',
    fullName: 'Sameer Seth',
    role,
    restaurantId: 'rest-123',
  },
  restaurant: {
    id: 'rest-123',
    name: 'The Bombay Canteen',
    slug: 'the-bombay-canteen',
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
});

const renderWithProviders = (ui: React.ReactElement, role = 'admin') => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider position="bottom-right">
        <AuthContext.Provider value={createMockAuthContext(role)}>
          <BrowserRouter>{ui}</BrowserRouter>
        </AuthContext.Provider>
      </ToastProvider>
    </QueryClientProvider>,
  );
};

describe('SettingsScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders settings screen with pre-filled restaurant configurations in read-only view mode', async () => {
    vi.spyOn(api, 'getRestaurantSettings').mockResolvedValueOnce({
      restaurant: mockRestaurantSettings,
    });

    renderWithProviders(<SettingsScreen />);

    expect(screen.getByText('Loading restaurant configuration...')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('The Bombay Canteen')).toBeInTheDocument();
    });

    expect(screen.getByText('https://maps.app.goo.gl/bombaycanteen123')).toBeInTheDocument();
    expect(screen.getByText('₹20')).toBeInTheDocument();
    expect(screen.getByText('₹50')).toBeInTheDocument();
    expect(screen.getByText('₹100')).toBeInTheDocument();
    expect(screen.getByText('₹200')).toBeInTheDocument();
    expect(screen.getByText('Min: ₹10 · Max: ₹5000')).toBeInTheDocument();

    // Verify Edit buttons exist for fields
    const editButtons = screen.getAllByRole('button', { name: /^Edit$/i });
    expect(editButtons.length).toBeGreaterThanOrEqual(4);
  });

  it('allows editing and saving restaurant legal name field-wise only when modified', async () => {
    vi.spyOn(api, 'getRestaurantSettings').mockResolvedValue({
      restaurant: mockRestaurantSettings,
    });
    const updateSpy = vi.spyOn(api, 'updateRestaurantSettings').mockResolvedValueOnce({
      restaurant: {
        ...mockRestaurantSettings,
        name: 'The Bombay Canteen & Bar',
      },
    });

    renderWithProviders(<SettingsScreen />, 'admin');

    await waitFor(() => {
      expect(screen.getByText('The Bombay Canteen')).toBeInTheDocument();
    });

    // Click Edit next to name
    const editBtns = screen.getAllByRole('button', { name: /^Edit$/i });
    expect(editBtns[0]).toBeDefined();
    fireEvent.click(editBtns[0]!);

    // Name input appears
    const nameInput = screen.getByDisplayValue('The Bombay Canteen');
    expect(nameInput).toBeInTheDocument();

    // Save button should initially be disabled because no edit made
    const saveBtn = screen.getByRole('button', { name: /^Save$/i });
    expect(saveBtn).toBeDisabled();

    // Make an edit
    fireEvent.change(nameInput, { target: { value: 'The Bombay Canteen & Bar' } });
    expect(saveBtn).not.toBeDisabled();

    // Click Save
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('rest-123', {
        name: 'The Bombay Canteen & Bar',
      });
    });

    expect(screen.getByText('Restaurant settings updated successfully.')).toBeInTheDocument();
  });

  it('validates Google review URL during field edit and saves only on valid modification', async () => {
    vi.spyOn(api, 'getRestaurantSettings').mockResolvedValue({
      restaurant: mockRestaurantSettings,
    });
    const updateSpy = vi.spyOn(api, 'updateRestaurantSettings').mockResolvedValueOnce({
      restaurant: {
        ...mockRestaurantSettings,
        googleReviewUrl: 'https://g.page/r/newreview',
      },
    });

    renderWithProviders(<SettingsScreen />);

    await waitFor(() => {
      expect(screen.getByText('https://maps.app.goo.gl/bombaycanteen123')).toBeInTheDocument();
    });

    // Find and click Edit for Google Review URL (second edit button in list)
    const editReviewBtn = screen.getAllByRole('button', { name: /^Edit$/i })[1];
    expect(editReviewBtn).toBeDefined();
    fireEvent.click(editReviewBtn!);

    const urlInput = screen.getByDisplayValue('https://maps.app.goo.gl/bombaycanteen123');

    // Change to invalid URL
    fireEvent.change(urlInput, { target: { value: 'https://yelp.com/biz/restaurant' } });

    expect(
      screen.getByText(/URL must be an official Google Maps \/ Business link/i),
    ).toBeInTheDocument();

    const saveBtn = screen.getByRole('button', { name: /^Save$/i });
    expect(saveBtn).toBeDisabled();

    // Change to valid URL
    fireEvent.change(urlInput, { target: { value: 'https://g.page/r/newreview' } });
    expect(saveBtn).not.toBeDisabled();

    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('rest-123', {
        googleReviewUrl: 'https://g.page/r/newreview',
      });
    });
  });

  it('adds and removes quick-pick tip chips with field-wise save', async () => {
    vi.spyOn(api, 'getRestaurantSettings').mockResolvedValue({
      restaurant: mockRestaurantSettings,
    });
    const updateSpy = vi.spyOn(api, 'updateRestaurantSettings').mockResolvedValueOnce({
      restaurant: {
        ...mockRestaurantSettings,
        tipPresets: [50, 100, 200, 500],
      },
    });

    renderWithProviders(<SettingsScreen />);

    await waitFor(() => {
      expect(screen.getByText('₹20')).toBeInTheDocument();
    });

    // Click Edit on tip presets (third Edit button)
    const editPresetBtn = screen.getAllByRole('button', { name: /^Edit$/i })[2];
    expect(editPresetBtn).toBeDefined();
    fireEvent.click(editPresetBtn!);

    // Remove ₹20
    const removeBtn = screen.getByLabelText('Remove ₹20');
    fireEvent.click(removeBtn);

    expect(screen.queryByText('₹20')).not.toBeInTheDocument();

    // Add ₹500
    const chipInput = screen.getByPlaceholderText('+ Add ₹');
    fireEvent.change(chipInput, { target: { value: '500' } });
    const addBtn = screen.getByTitle('Add chip');
    fireEvent.click(addBtn);

    expect(screen.getByText('₹500')).toBeInTheDocument();

    // Save field
    const saveBtn = screen.getByRole('button', { name: /^Save$/i });
    expect(saveBtn).not.toBeDisabled();
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('rest-123', {
        tipPresets: [50, 100, 200, 500],
      });
    });
  });

  it('allows canceling field edits and restores saved values', async () => {
    vi.spyOn(api, 'getRestaurantSettings').mockResolvedValue({
      restaurant: mockRestaurantSettings,
    });

    renderWithProviders(<SettingsScreen />);

    await waitFor(() => {
      expect(screen.getByText('Min: ₹10 · Max: ₹5000')).toBeInTheDocument();
    });

    // Click Edit on tip limits
    const editBoundsBtn = screen.getAllByRole('button', { name: /^Edit$/i })[3];
    expect(editBoundsBtn).toBeDefined();
    fireEvent.click(editBoundsBtn!);

    // Inputs appear
    const minInput = screen.getByDisplayValue('10');
    fireEvent.change(minInput, { target: { value: '50' } });

    // Click Cancel
    const cancelBtn = screen.getByRole('button', { name: /^Cancel$/i });
    fireEvent.click(cancelBtn);

    // View mode restored with original values
    expect(screen.getByText('Min: ₹10 · Max: ₹5000')).toBeInTheDocument();
  });

  it('renders active subscription plan details without grace buffer protection copy', async () => {
    vi.spyOn(api, 'getRestaurantSettings').mockResolvedValue({
      restaurant: mockRestaurantSettings,
      subscription: {
        id: 'sub-active-1',
        status: 'active',
        planId: 'plan-6m',
        planName: '6 Months',
        planCode: 'semi_annual',
        priceInr: 549,
        durationMonths: 6,
        monthlyFeeInr: 92,
        currentPeriodStart: '2026-05-01T00:00:00.000Z',
        currentPeriodEnd: '2026-11-01T00:00:00.000Z',
        trialEndsAt: null,
      },
    });

    renderWithProviders(<SettingsScreen />);

    await waitFor(() => {
      expect(screen.getByText('Active Subscription Tier')).toBeInTheDocument();
      expect(screen.getByText('6 Months')).toBeInTheDocument();
      expect(screen.getByText('Billing Duration')).toBeInTheDocument();
      expect(screen.getByText('Period Expiration')).toBeInTheDocument();
    });

    // Verify Grace Buffer Protection is absent
    expect(screen.queryByText(/Grace Buffer Protection/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/48-Hour Renewal Buffer/i)).not.toBeInTheDocument();
  });

  it('allows toggling guest experience controls for tipping and reviews', async () => {
    vi.spyOn(api, 'getRestaurantSettings').mockResolvedValue({
      restaurant: {
        ...mockRestaurantSettings,
        tippingEnabled: true,
        reviewsEnabled: true,
      },
    });
    const updateSpy = vi.spyOn(api, 'updateRestaurantSettings').mockResolvedValue({
      restaurant: {
        ...mockRestaurantSettings,
        tippingEnabled: false,
        reviewsEnabled: false,
      },
    });

    renderWithProviders(<SettingsScreen />);

    await waitFor(() => {
      expect(screen.getByText('guest experience controls')).toBeInTheDocument();
      expect(screen.getByText('Waitstaff Tipping Option')).toBeInTheDocument();
      expect(screen.getByText('Google Review Option')).toBeInTheDocument();
    });

    // Toggle tipping switch
    const tippingSwitch = screen.getByRole('switch', { name: /Toggle waitstaff tipping option/i });
    expect(tippingSwitch).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(tippingSwitch);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('rest-123', { tippingEnabled: false });
      expect(screen.getByText('Tipping Disabled')).toBeInTheDocument();
    });
    expect(screen.queryByText('Settings Saved')).not.toBeInTheDocument();

    // Toggle reviews switch
    const reviewsSwitch = screen.getByRole('switch', { name: /Toggle Google review option/i });
    expect(reviewsSwitch).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(reviewsSwitch);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('rest-123', { reviewsEnabled: false });
      expect(screen.getByText('Google Reviews Disabled')).toBeInTheDocument();
    });
    expect(screen.queryByText('Settings Saved')).not.toBeInTheDocument();
  });

  it('disables and locks guest experience toggles when staff or review link prerequisites are missing', async () => {
    vi.spyOn(api, 'getRestaurantSettings').mockResolvedValue({
      restaurant: {
        ...mockRestaurantSettings,
        hasActiveStaff: false,
        googleReviewUrl: '',
        tippingEnabled: true,
        reviewsEnabled: true,
      },
    });

    renderWithProviders(<SettingsScreen />);

    await waitFor(() => {
      expect(screen.getByText('guest experience controls')).toBeInTheDocument();
    });

    // Both badges must show DISABLED despite database columns being true
    const badges = screen.getAllByText('DISABLED');
    expect(badges.length).toBeGreaterThanOrEqual(2);

    // Switches must be disabled
    const tippingSwitch = screen.getByRole('switch', { name: /Toggle waitstaff tipping option/i });
    const reviewsSwitch = screen.getByRole('switch', { name: /Toggle Google review option/i });
    expect(tippingSwitch).toBeDisabled();
    expect(reviewsSwitch).toBeDisabled();

    // Guidance text and links must be displayed
    expect(screen.getByText(/No active team members/i)).toBeInTheDocument();
    expect(screen.getByText(/Google review link missing/i)).toBeInTheDocument();
  });

  it('opens Google Review Link Generator modal, searches places, and applies generated review URL', async () => {
    vi.spyOn(api, 'getRestaurantSettings').mockResolvedValue({
      restaurant: {
        ...mockRestaurantSettings,
        googleReviewUrl: '',
      },
    });

    const searchPlacesSpy = vi.spyOn(api, 'searchGooglePlaces').mockResolvedValue({
      results: [
        {
          placeId: 'ChIJ1234567890abcdef',
          name: 'The Bombay Canteen Mumbai',
          address: 'Unit 1, Process House, Mumbai',
          reviewUrl: 'https://search.google.com/local/writereview?placeid=ChIJ1234567890abcdef',
        },
      ],
    });

    const updateSpy = vi.spyOn(api, 'updateRestaurantSettings').mockResolvedValue({
      restaurant: {
        ...mockRestaurantSettings,
        googleReviewUrl: 'https://search.google.com/local/writereview?placeid=ChIJ1234567890abcdef',
        reviewsEnabled: true,
      },
    });

    renderWithProviders(<SettingsScreen />);

    await waitFor(() => {
      expect(screen.getByText('google review integration')).toBeInTheDocument();
    });

    // Click "Generate Review Link" button
    const generateBtn = screen.getByRole('button', { name: /Generate Review Link/i });
    fireEvent.click(generateBtn);

    // Modal opens
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /generate google review link/i }),
      ).toBeInTheDocument();
    });

    expect(searchPlacesSpy).toHaveBeenCalledWith('rest-123', 'The Bombay Canteen');

    // Matching location and generated URL should appear
    await waitFor(() => {
      expect(screen.getByText('Unit 1, Process House, Mumbai')).toBeInTheDocument();
      expect(
        screen.getByText(
          'https://search.google.com/local/writereview?placeid=ChIJ1234567890abcdef',
        ),
      ).toBeInTheDocument();
    });

    // Click "Save & Enable Reviews"
    const saveReviewBtn = screen.getByRole('button', { name: /Save & Enable Reviews/i });
    fireEvent.click(saveReviewBtn);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('rest-123', {
        googleReviewUrl: 'https://search.google.com/local/writereview?placeid=ChIJ1234567890abcdef',
      });
      expect(screen.getByText('Review Link Saved')).toBeInTheDocument();
    });
    expect(screen.queryByText('Settings Saved')).not.toBeInTheDocument();
  });

  it('immediately extracts Place ID and previews direct review URL when manager pastes direct Place ID', async () => {
    vi.spyOn(api, 'getRestaurantSettings').mockResolvedValue({
      restaurant: {
        ...mockRestaurantSettings,
        googleReviewUrl: '',
      },
    });

    renderWithProviders(<SettingsScreen />);

    await waitFor(() => {
      expect(screen.getByText('google review integration')).toBeInTheDocument();
    });

    // Click "Generate Review Link" button
    const generateBtn = screen.getByRole('button', { name: /Generate Review Link/i });
    fireEvent.click(generateBtn);

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: /generate google review link/i }),
      ).toBeInTheDocument();
    });

    // Input direct Place ID
    const searchInput = screen.getByPlaceholderText(
      /e\.g\. The Bombay Canteen, maps\.app\.goo\.gl/i,
    );
    fireEvent.change(searchInput, {
      target: { value: 'ChIJN1t_tDeuEmsRUsoyG83frY4' },
    });

    const searchBtn = screen.getByRole('button', { name: /^Search$/i });
    fireEvent.click(searchBtn);

    await waitFor(() => {
      expect(
        screen.getByText(
          'https://search.google.com/local/writereview?placeid=ChIJN1t_tDeuEmsRUsoyG83frY4',
        ),
      ).toBeInTheDocument();
    });
  });

  it('renders graphical navigation layout options defaulting to Menu Pill and saves Sidebar selection', async () => {
    vi.spyOn(api, 'getRestaurantSettings').mockResolvedValue({
      restaurant: mockRestaurantSettings,
    });
    const updateSpy = vi.spyOn(api, 'updateRestaurantSettings').mockResolvedValueOnce({
      restaurant: {
        ...mockRestaurantSettings,
        adminLayout: 'sidebar',
      },
    });

    renderWithProviders(<SettingsScreen />);

    await waitFor(() => {
      expect(screen.getByText('navigation layout')).toBeInTheDocument();
    });

    const layoutGroup = screen.getByRole('radiogroup', {
      name: /Admin navigation layout options/i,
    });
    expect(layoutGroup).toBeInTheDocument();

    const pillOption = screen.getByRole('radio', { name: /Menu Pill/i });
    const sidebarOption = screen.getByRole('radio', { name: /Sidebar/i });
    expect(pillOption).toHaveAttribute('aria-checked', 'true');
    expect(sidebarOption).toHaveAttribute('aria-checked', 'false');

    const saveBtn = screen.getByRole('button', { name: /Save Layout/i });
    expect(saveBtn).toBeDisabled();

    fireEvent.click(sidebarOption);
    expect(sidebarOption).toHaveAttribute('aria-checked', 'true');
    expect(pillOption).toHaveAttribute('aria-checked', 'false');
    expect(saveBtn).toBeEnabled();

    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('rest-123', { adminLayout: 'sidebar' });
    });
  });

  it('locks uncontracted Tipping & Reviews switches with NOT IN PLAN upgrade CTA for ordering-only plan', async () => {
    vi.spyOn(api, 'getRestaurantSettings').mockResolvedValueOnce({
      restaurant: {
        ...mockRestaurantSettings,
        tippingEnabled: false,
        reviewsEnabled: false,
        enabledModules: ['ordering'],
      },
      subscription: {
        id: 'sub-order-1',
        status: 'active',
        planId: null,
        planName: 'Custom Plan (Ordering)',
        planCode: null,
        priceInr: 799,
        durationMonths: 1,
        monthlyFeeInr: 799,
        enabledModules: ['ordering'],
        currentPeriodStart: '2026-12-01T00:00:00.000Z',
        currentPeriodEnd: '2027-01-01T00:00:00.000Z',
        trialEndsAt: null,
      },
    });

    renderWithProviders(<SettingsScreen />);

    await waitFor(() => {
      expect(screen.getByText('Custom Plan (Ordering)')).toBeInTheDocument();
    });

    expect(screen.getByText('Complete Ordering Suite')).toBeInTheDocument();
    expect(screen.getAllByText('NOT IN PLAN')).toHaveLength(2);
    expect(
      screen.getByText(/Direct UPI Tipping is not included in your active plan/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Google Reviews Booster is not included in your active plan/i),
    ).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: /Toggle waitstaff tipping option/i })).toBeDisabled();
    expect(screen.getByRole('switch', { name: /Toggle Google review option/i })).toBeDisabled();
  });
});
