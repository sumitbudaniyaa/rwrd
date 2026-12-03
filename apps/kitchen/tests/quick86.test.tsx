import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../src/App.js';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Kitchen Quick 86 / Stock-Out Controls (M10-T03)', () => {
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const catId = '44444444-4444-4444-4444-444444444444';
  const item1Id = '55555555-5555-5555-5555-555555555555';
  const nowIso = '2026-12-03T12:00:00.000Z';

  beforeEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    cleanup();
  });

  it('toggles dish availability (In Stock -> 86d) and updates out-of-stock badge count', async () => {
    let menuItem = {
      id: item1Id,
      restaurantId,
      categoryId: catId,
      name: 'Malabar Parotta',
      description: null,
      imageUrl: null,
      basePricePaise: 15000,
      dietaryType: 'veg',
      tags: [],
      prepTimeMinutes: 10,
      loyaltyPoints: 15,
      trackStock: true,
      stockQuantity: null,
      lowStockThreshold: 0,
      isAvailable: true,
      isFeatured: false,
      sortOrder: 0,
      modifierGroups: [],
      recipeIngredients: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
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
      if (url.includes('/orders?limit=')) {
        return jsonResponse({ orders: [] });
      }
      if (url.endsWith(`/restaurants/${restaurantId}/kds/menu`)) {
        return jsonResponse({
          categories: [
            {
              id: catId,
              restaurantId,
              name: 'Breads',
              description: null,
              imageUrl: null,
              sortOrder: 0,
              isActive: true,
              itemCount: 1,
              createdAt: nowIso,
              updatedAt: nowIso,
            },
          ],
          items: [menuItem],
        });
      }
      if (url.endsWith(`/kds/menu/${item1Id}/availability`) && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { isAvailable: boolean };
        menuItem = { ...menuItem, isAvailable: body.isAvailable };
        return jsonResponse({ item: menuItem });
      }
      return jsonResponse({}, 404);
    });

    render(<App />);

    await screen.findByText('Live Kitchen Display Lanes');
    fireEvent.click(screen.getByRole('button', { name: /Open Quick 86 Stock Controls/i }));

    const drawer = await screen.findByRole('dialog', { name: /Quick 86 Stock Controls/i });
    await within(drawer).findByText('Malabar Parotta');

    fireEvent.click(within(drawer).getByRole('button', { name: /In Stock \(86\)/i }));

    await within(drawer).findByRole('button', { name: /86'd · Restore/i });
    await waitFor(() => expect(screen.getByTestId('kds-out-badge')).toHaveTextContent('1'));

    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining(`/kds/menu/${item1Id}/availability`),
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ isAvailable: false }),
      }),
    );
  });
});
