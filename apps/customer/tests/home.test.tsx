import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { App } from '../src/App.js';
import { api } from '../src/services/api.js';

describe('Customer Screen 1: Home', () => {
  const mockResolveData = {
    restaurant: {
      id: '11111111-1111-1111-1111-111111111111',
      name: 'The Bombay Canteen',
      slug: 'the-bombay-canteen',
      logoUrl: 'https://media.tiptable.in/restaurants/logo.png',
      googleReviewUrl: 'https://maps.app.goo.gl/exampleReview',
      tipPresets: [20, 50, 100, 200],
      minTipInr: 10,
      maxTipInr: 5000,
    },
    table: {
      id: '22222222-2222-2222-2222-222222222222',
      tableNumber: 'Table 14',
      section: 'Terrace Garden',
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders restaurant branding, header without table badge, and serif greeting', async () => {
    vi.spyOn(api, 'resolveToken').mockResolvedValue(mockResolveData);
    window.history.pushState({}, 'Home', '/t/valid-token-123');

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('The Bombay Canteen')).toBeInTheDocument();
    });

    expect(screen.queryByText('Table 14')).not.toBeInTheDocument();
    expect(screen.queryByText('Terrace Garden')).not.toBeInTheDocument();
    expect(screen.getByText('You are here to...')).toBeInTheDocument();
    expect(screen.getByText('Make the people who fed you happy')).toBeInTheDocument();
    expect(screen.getByText('Review us')).toBeInTheDocument();
    expect(screen.queryByAltText('The Bombay Canteen')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'glup' })).toBeInTheDocument();
    expect(screen.queryByText(/Powered by glup/i)).not.toBeInTheDocument();
  });

  it('displays friendly error screen when QR token resolution fails', async () => {
    vi.spyOn(api, 'resolveToken').mockRejectedValue(new Error('Token not found'));
    window.history.pushState({}, 'Error', '/t/invalid-token');

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Table unavailable')).toBeInTheDocument();
    });
  });

  it('triggers review telemetry and opens Google Review link on click', async () => {
    vi.spyOn(api, 'resolveToken').mockResolvedValue(mockResolveData);
    const trackSpy = vi.spyOn(api, 'trackReviewTap').mockResolvedValue(undefined);
    const windowOpenSpy = vi.spyOn(window, 'open').mockImplementation(() => null);

    window.history.pushState({}, 'Home', '/t/valid-token-123');

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Review us')).toBeInTheDocument();
    });

    const reviewButton = screen.getByText('Review us').closest('button')!;
    fireEvent.click(reviewButton);

    expect(trackSpy).toHaveBeenCalledWith('11111111-1111-1111-1111-111111111111', {
      token: 'valid-token-123',
      source: 'home_card',
    });
    expect(windowOpenSpy).toHaveBeenCalledWith(
      'https://maps.app.goo.gl/exampleReview',
      '_blank',
      'noopener,noreferrer',
    );
  });

  it('redirects /r/:token QR link format directly to restaurant home screen', async () => {
    vi.spyOn(api, 'resolveToken').mockResolvedValue(mockResolveData);
    window.history.pushState({}, 'QR Link', '/r/valid-token-123');

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('The Bombay Canteen')).toBeInTheDocument();
    });
    expect(window.location.pathname).toBe('/t/valid-token-123');
  });

  it('renders NoTokenScreen fallback when visiting base domain without token', async () => {
    window.history.pushState({}, 'Root', '/');

    render(<App />);

    expect(screen.getByText('scan table QR code')).toBeInTheDocument();
  });

  it('hides review card when googleReviewUrl is empty or null', async () => {
    vi.spyOn(api, 'resolveToken').mockResolvedValue({
      ...mockResolveData,
      restaurant: {
        ...mockResolveData.restaurant,
        googleReviewUrl: null,
        hasActiveStaff: true,
      },
    });
    window.history.pushState({}, 'Home', '/t/token-no-review');

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Make the people who fed you happy')).toBeInTheDocument();
    });
    expect(screen.queryByText('Review us')).not.toBeInTheDocument();
  });

  it('hides tip card when restaurant has no active staff', async () => {
    vi.spyOn(api, 'resolveToken').mockResolvedValue({
      ...mockResolveData,
      restaurant: {
        ...mockResolveData.restaurant,
        hasActiveStaff: false,
        googleReviewUrl: 'https://maps.app.goo.gl/exampleReview',
      },
    });
    window.history.pushState({}, 'Home', '/t/token-no-staff');

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Review us')).toBeInTheDocument();
    });
    expect(screen.queryByText('Make the people who fed you happy')).not.toBeInTheDocument();
  });

  it('renders setup holding view with heart illustration when both tipping and reviews are unavailable', async () => {
    vi.spyOn(api, 'resolveToken').mockResolvedValue({
      ...mockResolveData,
      restaurant: {
        ...mockResolveData.restaurant,
        hasActiveStaff: false,
        googleReviewUrl: null,
      },
    });
    window.history.pushState({}, 'Home', '/t/token-setting-up');

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText(/The Bombay Canteen is setting up/i)).toBeInTheDocument();
      expect(screen.getByText(/come back later/i)).toBeInTheDocument();
      expect(screen.getByAltText('glup heart')).toBeInTheDocument();
    });
    // Top standalone restaurant name header and bottom footer logo are removed
    expect(screen.queryByRole('heading', { level: 2 })).not.toBeInTheDocument();
    expect(screen.queryByRole('contentinfo')).not.toBeInTheDocument();
    expect(screen.queryByText('Make the people who fed you happy')).not.toBeInTheDocument();
    expect(screen.queryByText('Review us')).not.toBeInTheDocument();
  });

  it('respects restaurant enabledModules by hiding uncontracted tipping/review options', async () => {
    vi.spyOn(api, 'resolveToken').mockResolvedValueOnce({
      ...mockResolveData,
      restaurant: {
        ...mockResolveData.restaurant,
        tippingEnabled: true,
        reviewsEnabled: true,
        hasActiveStaff: true,
        googleReviewUrl: 'https://maps.app.goo.gl/exampleReview',
        enabledModules: ['reviews'],
      },
    });
    window.history.pushState({}, 'Home', '/t/token-reviews-only');

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Review us')).toBeInTheDocument();
    });
    expect(screen.queryByText('Make the people who fed you happy')).not.toBeInTheDocument();
    expect(screen.queryByText('Order food & drinks')).not.toBeInTheDocument();
  });

  it('unlocks ordering card, table badge, and Call Waiter CTA when ordering module is included', async () => {
    vi.spyOn(api, 'resolveToken').mockResolvedValueOnce({
      restaurant: {
        ...mockResolveData.restaurant,
        enabledModules: ['tipping', 'reviews', 'ordering'],
        hasActiveStaff: true,
      },
      table: {
        ...mockResolveData.table,
        seats: 4,
        status: 'occupied',
      },
    });
    vi.spyOn(api, 'getSessionOrders').mockResolvedValueOnce({
      tableId: mockResolveData.table.id,
      tableNumber: 'Table 14',
      sessionId: 'sess-1',
      orders: [],
    });

    window.history.pushState({}, 'Home', '/t/token-full-suite');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Order food & drinks')).toBeInTheDocument();
    });
    expect(screen.getByText(/Table Table 14/i)).toBeInTheDocument();
    expect(screen.getByText('Call waiter or request bill')).toBeInTheDocument();
    expect(screen.getByText('Make the people who fed you happy')).toBeInTheDocument();
    expect(screen.getByText('Review us')).toBeInTheDocument();
  });
});
