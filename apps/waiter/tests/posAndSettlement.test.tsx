import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../src/App.js';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Waiter Table POS Order Builder & Counter Bill Settlement (M10-T02)', () => {
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const tblId = '22222222-2222-2222-2222-222222222222';
  const sessId = '33333333-3333-3333-3333-333333333333';
  const catId = '44444444-4444-4444-4444-444444444444';
  const item1Id = '55555555-5555-5555-5555-555555555555';
  const item86Id = '66666666-6666-6666-6666-666666666666';
  const orderId = '77777777-7777-7777-7777-777777777777';
  const nowIso = '2026-12-03T11:45:00.000Z';

  beforeEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    cleanup();
  });

  it('builds and fires a table POS order while respecting 86d availability, then captures counter payment', async () => {
    const ordersList = [
      {
        id: orderId,
        restaurantId,
        tableId: tblId,
        tableNumber: 'T-05',
        tableSessionId: sessId,
        orderNumber: 'ORD-0010',
        idempotencyKey: 'existing-key-1',
        orderType: 'dine_in',
        placedBy: 'diner',
        placedByUserId: null,
        guestName: 'Aarav',
        guestNotes: null,
        status: 'ready',
        paymentMode: 'counter',
        paymentStatus: 'unpaid',
        subtotalPaise: 25000,
        gstRateBps: 500,
        cgstPaise: 625,
        sgstPaise: 625,
        taxPaise: 1250,
        discountPaise: 0,
        totalPaise: 26250,
        confirmedAt: nowIso,
        preparingAt: nowIso,
        readyAt: nowIso,
        servedAt: null,
        cancelledAt: null,
        cancelReason: null,
        createdAt: nowIso,
        updatedAt: nowIso,
        items: [
          {
            id: 'oi-1',
            orderId,
            menuItemId: item1Id,
            itemName: 'Butter Garlic Naan',
            dietaryType: 'veg',
            quantity: 2,
            unitBasePricePaise: 12500,
            modifiersTotalPaise: 0,
            lineTotalPaise: 25000,
            selectedModifiers: [],
            specialInstructions: null,
            kitchenStatus: 'ready',
            inventoryDeducted: true,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ],
        payments: [],
      },
    ];

    const postedBodies: unknown[] = [];

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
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
      if (url.includes('/tables/floor')) {
        return jsonResponse({
          tables: [
            {
              id: tblId,
              restaurantId,
              tableNumber: 'T-05',
              sectionName: 'Lounge',
              seats: 4,
              isActive: true,
              isReserved: false,
              reservationName: null,
              reservationPartySize: null,
              reservationTime: null,
              reservationNote: null,
              effectiveStatus: 'occupied',
              activeSession: {
                id: sessId,
                restaurantId,
                tableId: tblId,
                status: 'open',
                partySize: 3,
                openedBy: 'staff',
                openedAt: nowIso,
                billingRequestedAt: null,
                closedAt: null,
              },
              pendingCallsCount: 0,
              qrToken: 'qr-t5',
              customerUrl: 'http://localhost:3000/r/qr-t5',
            },
          ],
          waiterCalls: [],
          summary: {
            totalTables: 1,
            vacantCount: 0,
            occupiedCount: 1,
            billingCount: 0,
            reservedCount: 0,
            pendingCallsCount: 0,
          },
        });
      }
      if (url.endsWith(`/restaurants/${restaurantId}/orders/menu`)) {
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
              itemCount: 2,
              createdAt: nowIso,
              updatedAt: nowIso,
            },
          ],
          items: [
            {
              id: item1Id,
              restaurantId,
              categoryId: catId,
              name: 'Butter Garlic Naan',
              description: 'Wood-fired sourdough naan',
              imageUrl: null,
              basePricePaise: 12500,
              dietaryType: 'veg',
              tags: [],
              prepTimeMinutes: 8,
              loyaltyPoints: 10,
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
            {
              id: item86Id,
              restaurantId,
              categoryId: catId,
              name: 'Sold Out Pudding',
              description: null,
              imageUrl: null,
              basePricePaise: 22000,
              dietaryType: 'veg',
              tags: [],
              prepTimeMinutes: 5,
              loyaltyPoints: 15,
              trackStock: true,
              stockQuantity: null,
              lowStockThreshold: 0,
              isAvailable: false,
              isFeatured: false,
              sortOrder: 1,
              modifierGroups: [],
              recipeIngredients: [],
              createdAt: nowIso,
              updatedAt: nowIso,
            },
          ],
        });
      }
      if (url.endsWith(`/restaurants/${restaurantId}/orders`) && init?.method === 'POST') {
        postedBodies.push(JSON.parse(String(init.body)));
        return jsonResponse(
          { order: { ...ordersList[0], orderNumber: 'ORD-0011' }, idempotentReplay: false },
          201,
        );
      }
      if (
        url.includes(`/restaurants/${restaurantId}/orders`) &&
        (!init?.method || init.method === 'GET')
      ) {
        return jsonResponse({ orders: ordersList });
      }
      if (url.endsWith(`/orders/${orderId}/payments/counter`)) {
        ordersList[0] = { ...ordersList[0]!, paymentStatus: 'paid' };
        return jsonResponse({ order: ordersList[0] });
      }
      return jsonResponse({}, 404);
    });

    render(<App />);

    // Open T-05 controls -> Add Table POS Order
    fireEvent.click(await screen.findByRole('button', { name: /Table T-05/i }));
    const sheet = await screen.findByRole('dialog', { name: /Table T-05 controls/i });
    fireEvent.click(within(sheet).getByRole('button', { name: /Add Table POS Order/i }));

    const posDialog = await screen.findByRole('dialog', { name: /Table-side POS Order Builder/i });
    const naanBtn = await within(posDialog).findByRole('button', { name: /Butter Garlic Naan/i });
    const soldOutBtn = within(posDialog).getByRole('button', { name: /Sold Out Pudding/i });
    expect(soldOutBtn).toBeDisabled();

    fireEvent.click(naanBtn);
    fireEvent.click(within(posDialog).getByRole('button', { name: /Place Order to Kitchen/i }));

    await waitFor(() => expect(postedBodies).toHaveLength(1));
    expect(postedBodies[0]).toMatchObject({
      tableId: tblId,
      tableSessionId: sessId,
      orderType: 'dine_in',
      paymentMode: 'counter',
      items: [{ menuItemId: item1Id, quantity: 1 }],
    });

    // Navigate to Orders & Billing -> capture counter UPI settlement
    fireEvent.click(screen.getByRole('link', { name: /Orders & Billing/i }));
    await screen.findByText('ORD-0010');

    fireEvent.change(screen.getByLabelText('Counter method for ORD-0010'), {
      target: { value: 'counter_upi' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Capture Counter Pay/i }));

    await screen.findByText('Paid');
    expect(fetchSpy).toHaveBeenCalledWith(
      expect.stringContaining(`/orders/${orderId}/payments/counter`),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ provider: 'counter_upi' }),
      }),
    );
  });

  it('supports modifier selection on customized items and table BillSettlementDrawer flow', async () => {
    const customItemId = '88888888-8888-8888-8888-888888888888';
    const grpId = '99999999-9999-9999-9999-999999999991';
    const optSmallId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa1';
    const optLargeId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaa2';
    const postedPayloads: unknown[] = [];
    let freedTable = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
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
      if (url.includes('/tables/floor')) {
        return jsonResponse({
          tables: [
            {
              id: tblId,
              restaurantId,
              tableNumber: 'T-05',
              sectionName: 'Lounge',
              seats: 4,
              isActive: true,
              isReserved: false,
              reservationName: null,
              reservationPartySize: null,
              reservationTime: null,
              reservationNote: null,
              effectiveStatus: freedTable ? 'vacant' : 'billing',
              activeSession: freedTable
                ? null
                : {
                    id: sessId,
                    restaurantId,
                    tableId: tblId,
                    status: 'billing',
                    partySize: 2,
                    openedBy: 'staff',
                    openedAt: nowIso,
                    billingRequestedAt: nowIso,
                    closedAt: null,
                  },
              pendingCallsCount: 0,
              qrToken: 'qr-t5',
              customerUrl: 'http://localhost:3000/r/qr-t5',
            },
          ],
          waiterCalls: [],
          summary: {
            totalTables: 1,
            vacantCount: freedTable ? 1 : 0,
            occupiedCount: 0,
            billingCount: freedTable ? 0 : 1,
            reservedCount: 0,
            pendingCallsCount: 0,
          },
        });
      }
      if (url.endsWith(`/restaurants/${restaurantId}/orders/menu`)) {
        return jsonResponse({
          categories: [
            {
              id: catId,
              restaurantId,
              name: 'Plates',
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
              id: customItemId,
              restaurantId,
              categoryId: catId,
              name: 'Prawn Biryani',
              description: null,
              imageUrl: null,
              basePricePaise: 40000,
              dietaryType: 'non_veg',
              tags: [],
              prepTimeMinutes: 18,
              loyaltyPoints: 30,
              trackStock: false,
              stockQuantity: null,
              lowStockThreshold: 0,
              isAvailable: true,
              isFeatured: true,
              sortOrder: 0,
              modifierGroups: [
                {
                  id: grpId,
                  name: 'Portion Size',
                  selectionType: 'single',
                  isRequired: true,
                  minSelect: 1,
                  maxSelect: 1,
                  sortOrder: 0,
                  options: [
                    {
                      id: optSmallId,
                      name: 'Regular',
                      priceDeltaPaise: 0,
                      isDefault: true,
                      isAvailable: true,
                      sortOrder: 0,
                    },
                    {
                      id: optLargeId,
                      name: 'Jumbo',
                      priceDeltaPaise: 15000,
                      isDefault: false,
                      isAvailable: true,
                      sortOrder: 1,
                    },
                  ],
                },
              ],
              recipeIngredients: [],
              createdAt: nowIso,
              updatedAt: nowIso,
            },
          ],
        });
      }
      if (url.endsWith(`/restaurants/${restaurantId}/orders`) && init?.method === 'POST') {
        postedPayloads.push(JSON.parse(String(init.body)));
        return jsonResponse(
          {
            order: {
              id: orderId,
              restaurantId,
              tableId: tblId,
              tableNumber: 'T-05',
              tableSessionId: sessId,
              orderNumber: 'ORD-0012',
              idempotencyKey: 'key-12',
              orderType: 'dine_in',
              placedBy: 'waiter',
              placedByUserId: 'waiter-1',
              guestName: null,
              guestNotes: null,
              status: 'confirmed',
              paymentMode: 'counter',
              paymentStatus: 'unpaid',
              subtotalPaise: 55000,
              gstRateBps: 500,
              cgstPaise: 1375,
              sgstPaise: 1375,
              taxPaise: 2750,
              discountPaise: 0,
              totalPaise: 57750,
              confirmedAt: nowIso,
              preparingAt: null,
              readyAt: null,
              servedAt: null,
              cancelledAt: null,
              cancelReason: null,
              createdAt: nowIso,
              updatedAt: nowIso,
              items: [],
              payments: [],
            },
            idempotentReplay: false,
          },
          201,
        );
      }
      if (
        url.includes(`/restaurants/${restaurantId}/orders`) &&
        (!init?.method || init.method === 'GET')
      ) {
        return jsonResponse({
          orders: [
            {
              id: orderId,
              restaurantId,
              tableId: tblId,
              tableNumber: 'T-05',
              tableSessionId: sessId,
              orderNumber: 'ORD-0012',
              idempotencyKey: 'key-12',
              orderType: 'dine_in',
              placedBy: 'waiter',
              placedByUserId: 'waiter-1',
              guestName: null,
              guestNotes: null,
              status: 'ready',
              paymentMode: 'counter',
              paymentStatus: 'paid',
              subtotalPaise: 55000,
              gstRateBps: 500,
              cgstPaise: 1375,
              sgstPaise: 1375,
              taxPaise: 2750,
              discountPaise: 0,
              totalPaise: 57750,
              confirmedAt: nowIso,
              preparingAt: nowIso,
              readyAt: nowIso,
              servedAt: null,
              cancelledAt: null,
              cancelReason: null,
              createdAt: nowIso,
              updatedAt: nowIso,
              items: [
                {
                  id: 'oi-12',
                  orderId,
                  menuItemId: customItemId,
                  itemName: 'Prawn Biryani',
                  dietaryType: 'non_veg',
                  quantity: 1,
                  unitBasePricePaise: 40000,
                  modifiersTotalPaise: 15000,
                  lineTotalPaise: 55000,
                  selectedModifiers: [],
                  specialInstructions: null,
                  kitchenStatus: 'ready',
                  inventoryDeducted: true,
                  createdAt: nowIso,
                  updatedAt: nowIso,
                },
              ],
              payments: [],
            },
          ],
        });
      }
      if (url.endsWith(`/tables/${tblId}/free`)) {
        freedTable = true;
        return jsonResponse({ closedSession: null, freed: true });
      }
      return jsonResponse({}, 404);
    });

    render(<App />);

    // Customize Prawn Biryani with Jumbo option
    fireEvent.click(await screen.findByRole('button', { name: /Table T-05/i }));
    const sheet1 = await screen.findByRole('dialog', { name: /Table T-05 controls/i });
    fireEvent.click(within(sheet1).getByRole('button', { name: /Add Table POS Order/i }));

    const posDialog = await screen.findByRole('dialog', { name: /Table-side POS Order Builder/i });
    fireEvent.click(await within(posDialog).findByRole('button', { name: /Prawn Biryani/i }));

    await screen.findByText('Portion Size');
    fireEvent.click(screen.getByRole('button', { name: /Jumbo/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add to KOT Ticket/i }));
    fireEvent.click(within(posDialog).getByRole('button', { name: /Place Order to Kitchen/i }));

    await waitFor(() => expect(postedPayloads).toHaveLength(1));
    expect(postedPayloads[0]).toMatchObject({
      items: [
        {
          menuItemId: customItemId,
          quantity: 1,
          selectedModifiers: [{ modifierOptionId: optLargeId, quantity: 1 }],
        },
      ],
    });

    // Open Bill Settlement drawer & free paid table
    fireEvent.click(screen.getByRole('button', { name: /Table T-05/i }));
    const sheet2 = await screen.findByRole('dialog', { name: /Table T-05 controls/i });
    fireEvent.click(
      within(sheet2).getByRole('button', { name: /View Table Orders & Settle Bill/i }),
    );

    const settleDrawer = await screen.findByRole('dialog', {
      name: /Table T-05 bill settlement/i,
    });
    await within(settleDrawer).findByText('ORD-0012');
    fireEvent.click(within(settleDrawer).getByRole('button', { name: /^Free Table$/i }));

    await waitFor(() => expect(freedTable).toBe(true));
  });
});
