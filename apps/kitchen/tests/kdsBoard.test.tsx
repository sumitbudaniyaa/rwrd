import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { App } from '../src/App.js';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Kitchen KDS Lanes, Prep Timers, Item Toggles & Sound Mute (M10-T03)', () => {
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const ord1Id = '22222222-2222-2222-2222-222222222222';
  const item1Id = '33333333-3333-3333-3333-333333333333';
  const nowIso = new Date(Date.now() - 5 * 60 * 1000).toISOString();

  beforeEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/');
  });

  afterEach(() => {
    cleanup();
  });

  it('renders 4 KDS lanes, toggles individual dish completion, advances Pending -> Preparing -> Ready, and toggles audio mute', async () => {
    let ordersState = [
      {
        id: ord1Id,
        restaurantId,
        tableId: 'tbl-4',
        tableNumber: 'T-04',
        tableSessionId: 'sess-4',
        orderNumber: 'ORD-0101',
        idempotencyKey: 'kds-key-101',
        orderType: 'dine_in',
        placedBy: 'diner',
        placedByUserId: null,
        guestName: 'Meera',
        guestNotes: 'Serve hot with mint chutney',
        status: 'pending',
        paymentMode: 'counter',
        paymentStatus: 'unpaid',
        subtotalPaise: 32000,
        gstRateBps: 500,
        cgstPaise: 800,
        sgstPaise: 800,
        taxPaise: 1600,
        discountPaise: 0,
        totalPaise: 33600,
        confirmedAt: null,
        preparingAt: null,
        readyAt: null,
        servedAt: null,
        cancelledAt: null,
        cancelReason: null,
        createdAt: nowIso,
        updatedAt: nowIso,
        items: [
          {
            id: item1Id,
            orderId: ord1Id,
            menuItemId: 'menu-1',
            itemName: 'Paneer Tikka',
            dietaryType: 'veg',
            quantity: 2,
            unitBasePricePaise: 16000,
            modifiersTotalPaise: 0,
            lineTotalPaise: 32000,
            selectedModifiers: [
              {
                modifierGroupId: 'mg-1',
                modifierOptionId: 'mo-1',
                groupName: 'Spice',
                optionName: 'Medium',
                quantity: 1,
                priceDeltaPaise: 0,
              },
            ],
            specialInstructions: 'No char',
            kitchenStatus: 'pending',
            inventoryDeducted: true,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ],
        payments: [],
      },
    ];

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
        return jsonResponse({ orders: ordersState });
      }
      if (url.includes('/kds/menu')) {
        return jsonResponse({ categories: [], items: [] });
      }
      if (url.endsWith(`/orders/${ord1Id}/status`) && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { status: string };
        ordersState = ordersState.map((o) =>
          o.id === ord1Id
            ? {
                ...o,
                status: body.status,
                items: o.items.map((it) => ({
                  ...it,
                  kitchenStatus: body.status === 'ready' ? 'ready' : 'preparing',
                })),
              }
            : o,
        );
        return jsonResponse({ order: ordersState[0] });
      }
      if (url.endsWith(`/orders/${ord1Id}/items/${item1Id}/status`) && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { kitchenStatus: string };
        ordersState = ordersState.map((o) => ({
          ...o,
          status: 'preparing',
          items: o.items.map((it) =>
            it.id === item1Id ? { ...it, kitchenStatus: body.kitchenStatus } : it,
          ),
        }));
        return jsonResponse({ order: ordersState[0] });
      }
      return jsonResponse({}, 404);
    });

    render(<App />);

    await screen.findByText('ORD-0101');
    expect(screen.getByLabelText('Pending lane')).toBeInTheDocument();
    expect(screen.getByLabelText('Preparing lane')).toBeInTheDocument();
    expect(screen.getByLabelText('Ready lane')).toBeInTheDocument();
    expect(screen.getByLabelText('Served lane')).toBeInTheDocument();
    expect(screen.getByText(/Serve hot with mint chutney/i)).toBeInTheDocument();
    expect(screen.getByText(/\* No char/i)).toBeInTheDocument();

    // Audio chime mute toggle
    fireEvent.click(screen.getByRole('button', { name: /Mute order chime/i }));
    expect(screen.getByRole('button', { name: /Unmute order chime/i })).toBeInTheDocument();

    // Toggle individual item readiness
    fireEvent.click(screen.getByRole('button', { name: /Toggle Paneer Tikka ready status/i }));
    await waitFor(() =>
      expect(fetchSpy).toHaveBeenCalledWith(
        expect.stringContaining(`/orders/${ord1Id}/items/${item1Id}/status`),
        expect.objectContaining({
          method: 'PATCH',
          body: JSON.stringify({ kitchenStatus: 'ready' }),
        }),
      ),
    );

    // Move Preparing ticket -> Mark Ready (kitchen user cannot see Mark Served button!)
    const prepLane = screen.getByLabelText('Preparing lane');
    const readyBtn = await within(prepLane).findByRole('button', { name: /Mark Ready/i });
    fireEvent.click(readyBtn);

    const readyLane = screen.getByLabelText('Ready lane');
    await within(readyLane).findByText('ORD-0101');
    expect(within(readyLane).queryByRole('button', { name: /Mark Served/i })).toBeNull();
  });

  it('highlights takeaway TK token numbers and opens printable KOT slip on KDS card', async () => {
    const printSpy = vi.fn();
    Object.defineProperty(window, 'print', { value: printSpy, writable: true });

    const takeawayTicket = {
      id: 'ord-tk-4',
      restaurantId,
      tableId: null,
      tableNumber: null,
      tableSessionId: null,
      orderNumber: 'ORD-0104',
      tokenNumber: 'TK-04',
      idempotencyKey: 'kds-tk-4',
      orderType: 'takeaway',
      placedBy: 'waiter',
      placedByUserId: 'waiter-1',
      guestName: 'Ananya',
      guestNotes: 'Pack chutney separately',
      status: 'preparing',
      paymentMode: 'counter',
      paymentStatus: 'paid',
      subtotalPaise: 24000,
      gstRateBps: 500,
      cgstPaise: 600,
      sgstPaise: 600,
      taxPaise: 1200,
      discountPaise: 0,
      totalPaise: 25200,
      confirmedAt: nowIso,
      preparingAt: nowIso,
      readyAt: null,
      servedAt: null,
      cancelledAt: null,
      cancelReason: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      items: [
        {
          id: 'tki-4',
          orderId: 'ord-tk-4',
          menuItemId: 'menu-2',
          itemName: 'Rava Masala Dosa',
          dietaryType: 'veg',
          quantity: 2,
          unitBasePricePaise: 12000,
          modifiersTotalPaise: 0,
          lineTotalPaise: 24000,
          selectedModifiers: [],
          specialInstructions: 'Crisp roast',
          kitchenStatus: 'preparing',
          inventoryDeducted: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      payments: [],
    };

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
      if (url.includes('/orders?limit=')) {
        return jsonResponse({ orders: [takeawayTicket] });
      }
      if (url.includes('/kds/menu')) {
        return jsonResponse({ categories: [], items: [] });
      }
      return jsonResponse({}, 404);
    });

    render(<App />);

    await screen.findByText('TAKEAWAY · TK-04');

    fireEvent.click(screen.getByRole('button', { name: /Print KOT ORD-0104/i }));
    const printDialog = await screen.findByRole('dialog', {
      name: /Print KOT slip for ORD-0104/i,
    });
    expect(within(printDialog).getByText('KITCHEN ORDER TICKET')).toBeInTheDocument();
    expect(within(printDialog).getByText(/Pack chutney separately/i)).toBeInTheDocument();

    fireEvent.click(within(printDialog).getByRole('button', { name: /Print KOT Slip/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);
  });
});
