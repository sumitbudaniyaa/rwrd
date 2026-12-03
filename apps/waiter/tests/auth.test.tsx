import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from '../src/App.js';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Waiter Portal Auth, RBAC & Ordering Entitlement Gating (M10-T02)', () => {
  const restaurantId = '11111111-1111-1111-1111-111111111111';

  beforeEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/login');
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('authenticates waitstaff via Shift PIN and lands on Live Floor Map', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/admin/auth/refresh')) {
        return jsonResponse({ error: 'No cookie' }, 401);
      }
      if (url.endsWith('/admin/auth/pin-login')) {
        return jsonResponse({
          mfaRequired: false,
          accessToken: 'waiter-jwt-token',
          expiresInSeconds: 900,
          user: {
            id: 'waiter-1',
            email: null,
            staffCode: 'rohan-w1',
            fullName: 'Rohan Server',
            role: 'waiter',
            restaurantId,
            enabledModules: ['tipping', 'reviews', 'ordering'],
          },
        });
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
            hasActivePlan: true,
            enabledModules: ['tipping', 'reviews', 'ordering'],
          },
          restaurant: {
            id: restaurantId,
            name: 'Bombay Canteen',
            slug: 'bombay-canteen',
            enabledModules: ['tipping', 'reviews', 'ordering'],
          },
        });
      }
      if (url.includes('/tables/floor')) {
        return jsonResponse({
          tables: [],
          waiterCalls: [],
          summary: {
            totalTables: 0,
            vacantCount: 0,
            occupiedCount: 0,
            billingCount: 0,
            reservedCount: 0,
            pendingCallsCount: 0,
          },
        });
      }
      return jsonResponse({}, 404);
    });

    render(<App />);

    await screen.findByText('Waiter Floor Portal');
    fireEvent.change(screen.getByLabelText('Restaurant Code (Slug)'), {
      target: { value: 'bombay-canteen' },
    });
    fireEvent.change(screen.getByLabelText('Staff Code or Email'), {
      target: { value: 'rohan-w1' },
    });
    fireEvent.change(screen.getByLabelText('Shift PIN (4–6 digits)'), {
      target: { value: '1234' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Start Shift with PIN/i }));

    await screen.findByText('Live Floor Map');
    expect(screen.getByText('Bombay Canteen')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining('/admin/auth/pin-login'),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('blocks kitchen accounts from Waiter Portal with Floor Access Required screen', async () => {
    window.history.replaceState({}, '', '/');

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/admin/auth/refresh')) {
        return jsonResponse({ accessToken: 'kitchen-jwt', expiresInSeconds: 900 });
      }
      if (url.endsWith('/admin/auth/me')) {
        return jsonResponse({
          user: {
            id: 'kitchen-1',
            email: null,
            staffCode: 'chef-1',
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
      return jsonResponse({}, 404);
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Floor Access Required')).toBeInTheDocument();
    });
    expect(screen.getByText(/kitchen/i)).toBeInTheDocument();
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
            enabledModules: ['tipping', 'reviews'],
          },
          restaurant: {
            id: restaurantId,
            name: 'Tipping Only Cafe',
            slug: 'tipping-only',
            enabledModules: ['tipping', 'reviews'],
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
