import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App.js';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Kitchen KDS Auth, RBAC & Ordering Entitlement Gating (M10-T03)', () => {
  const restaurantId = '11111111-1111-1111-1111-111111111111';

  beforeEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/login');
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('authenticates kitchen chef via Shift PIN and loads KDS lanes', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/admin/auth/refresh')) {
        return jsonResponse({ error: 'No cookie' }, 401);
      }
      if (url.endsWith('/admin/auth/pin-login')) {
        return jsonResponse({
          mfaRequired: false,
          accessToken: 'kitchen-jwt',
          expiresInSeconds: 900,
          user: {
            id: 'kitchen-1',
            email: null,
            staffCode: 'chef-kabir',
            fullName: 'Chef Kabir',
            role: 'kitchen',
            restaurantId,
            enabledModules: ['ordering'],
          },
        });
      }
      if (url.endsWith('/admin/auth/me')) {
        return jsonResponse({
          user: {
            id: 'kitchen-1',
            email: null,
            staffCode: 'chef-kabir',
            fullName: 'Chef Kabir',
            role: 'kitchen',
            restaurantId,
            enabledModules: ['ordering'],
          },
          restaurant: {
            id: restaurantId,
            name: 'Bombay Canteen',
            slug: 'bombay-canteen',
            enabledModules: ['ordering'],
          },
        });
      }
      if (url.includes('/orders?limit=')) {
        return jsonResponse({ orders: [] });
      }
      if (url.includes('/kds/menu')) {
        return jsonResponse({ categories: [], items: [] });
      }
      return jsonResponse({}, 404);
    });

    render(<App />);

    await screen.findByText('Kitchen Display System');
    fireEvent.change(screen.getByLabelText('Restaurant Code (Slug)'), {
      target: { value: 'bombay-canteen' },
    });
    fireEvent.change(screen.getByLabelText('Staff Code or Email'), {
      target: { value: 'chef-kabir' },
    });
    fireEvent.change(screen.getByLabelText('Shift PIN (4–6 digits)'), {
      target: { value: '2468' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Start Kitchen Shift/i }));

    await screen.findByText('Live Kitchen Display Lanes');
    expect(screen.getByText('Bombay Canteen')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('/admin/auth/pin-login'),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('blocks waiter accounts from Kitchen KDS Portal cleanly', async () => {
    window.history.replaceState({}, '', '/');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/admin/auth/refresh')) {
        return jsonResponse({ accessToken: 'waiter-jwt', expiresInSeconds: 900 });
      }
      if (url.endsWith('/admin/auth/me')) {
        return jsonResponse({
          user: {
            id: 'waiter-1',
            email: null,
            staffCode: 'rohan-w1',
            fullName: 'Rohan Server',
            role: 'waiter',
            restaurantId,
            enabledModules: ['ordering'],
          },
          restaurant: {
            id: restaurantId,
            name: 'Bombay Canteen',
            slug: 'bombay-canteen',
            enabledModules: ['ordering'],
          },
        });
      }
      return jsonResponse({}, 404);
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Kitchen Display Access Required')).toBeInTheDocument();
    });
  });

  it('blocks restaurants without ordering module entitlement', async () => {
    window.history.replaceState({}, '', '/');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/admin/auth/refresh')) {
        return jsonResponse({ accessToken: 'admin-jwt', expiresInSeconds: 900 });
      }
      if (url.endsWith('/admin/auth/me')) {
        return jsonResponse({
          user: {
            id: 'admin-1',
            email: 'owner@venue.in',
            fullName: 'Owner',
            role: 'admin',
            restaurantId,
            enabledModules: ['tipping'],
          },
          restaurant: {
            id: restaurantId,
            name: 'Tipping Only Cafe',
            slug: 'tipping-only',
            enabledModules: ['tipping'],
          },
        });
      }
      return jsonResponse({}, 404);
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Ordering Suite Not Enabled')).toBeInTheDocument();
    });
  });
});
