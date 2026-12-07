import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { OrderDTO, OrderPaymentProvider } from '@tiptable/shared';
import { App } from '../src/App.js';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Waiter Split Billing, Takeaway Queue & Printable Receipts (M12-T02)', () => {
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const tblId = '22222222-2222-2222-2222-222222222222';
  const sessId = '33333333-3333-3333-3333-333333333333';
  const orderId1 = '77777777-7777-7777-7777-777777777777';
  const itemId1 = '88888888-1111-4111-8111-111111111111';
  const itemId2 = '88888888-2222-4222-8222-222222222222';
  const nowIso = '2026-12-07T14:00:00.000Z';

  beforeEach(() => {
    vi.restoreAllMocks();
    window.history.replaceState({}, '', '/orders');
  });

  afterEach(() => {
    cleanup();
  });

  it('splits a dine-in bill equally & by items and opens 80mm printable GST receipt / KOT preview', async () => {
    const splitCalls: Array<{ url: string; body: unknown }> = [];
    const printSpy = vi.fn();
    Object.defineProperty(window, 'print', { value: printSpy, writable: true });

    let ordersState: OrderDTO[] = [
      {
        id: orderId1,
        restaurantId,
        tableId: tblId,
        tableNumber: 'T-02',
        tableSessionId: sessId,
        orderNumber: 'ORD-0041',
        tokenNumber: null,
        idempotencyKey: 'key-ord-41',
        orderType: 'dine_in',
        placedBy: 'waiter',
        placedByUserId: 'waiter-1',
        guestName: 'Meera & Friends',
        guestNotes: 'Less oil on Dal',
        status: 'served',
        paymentMode: 'counter',
        paymentStatus: 'unpaid',
        subtotalPaise: 50000,
        gstRateBps: 500,
        cgstPaise: 1250,
        sgstPaise: 1250,
        taxPaise: 2500,
        discountPaise: 0,
        totalPaise: 52500,
        paidPaise: 0,
        remainingPaise: 52500,
        takeawayCollectedAt: null,
        confirmedAt: nowIso,
        preparingAt: nowIso,
        readyAt: nowIso,
        servedAt: nowIso,
        cancelledAt: null,
        cancelReason: null,
        createdAt: nowIso,
        updatedAt: nowIso,
        items: [
          {
            id: itemId1,
            orderId: orderId1,
            menuItemId: 'm-1',
            itemName: 'Truffle Butter Naan',
            dietaryType: 'veg',
            quantity: 2,
            unitBasePricePaise: 10000,
            modifiersTotalPaise: 0,
            lineTotalPaise: 20000,
            selectedModifiers: [],
            specialInstructions: null,
            kitchenStatus: 'served',
            inventoryDeducted: false,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
          {
            id: itemId2,
            orderId: orderId1,
            menuItemId: 'm-2',
            itemName: 'Dal Makhani',
            dietaryType: 'veg',
            quantity: 1,
            unitBasePricePaise: 30000,
            modifiersTotalPaise: 0,
            lineTotalPaise: 30000,
            selectedModifiers: [],
            specialInstructions: 'Extra ginger juliennes',
            kitchenStatus: 'served',
            inventoryDeducted: false,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ],
        payments: [],
      },
    ];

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
      if (url.includes('/orders/takeaway-queue')) {
        return jsonResponse({ orders: [] });
      }
      if (url.endsWith(`/restaurants/${restaurantId}/orders?limit=100`)) {
        return jsonResponse({ orders: ordersState });
      }
      if (url.endsWith(`/orders/${orderId1}/payments/split`) && init?.method === 'POST') {
        const parsed = JSON.parse(String(init.body)) as {
          mode: string;
          payments: Array<{ provider: string; amountPaise: number; splitLabel?: string }>;
        };
        splitCalls.push({ url, body: parsed });

        const updatedOrder: OrderDTO = {
          ...ordersState[0]!,
          paymentStatus: 'paid',
          paidPaise: 52500,
          remainingPaise: 0,
          payments: parsed.payments.map((p, idx) => ({
            id: `pay-${idx + 1}`,
            orderId: orderId1,
            provider: p.provider as OrderPaymentProvider,
            status: 'captured',
            amountPaise: p.amountPaise,
            currency: 'INR',
            splitLabel: p.splitLabel ?? `Share ${idx + 1}`,
            splitItems: null,
            gatewayOrderId: null,
            gatewayPaymentId: null,
            collectedByUserId: 'waiter-1',
            notes: null,
            paidAt: nowIso,
            createdAt: nowIso,
            updatedAt: nowIso,
          })),
        };
        ordersState = [updatedOrder];
        return jsonResponse({ order: updatedOrder });
      }
      return jsonResponse({ error: 'unexpected endpoint' }, 404);
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('ORD-0041')).toBeInTheDocument();
    });

    // Open Split Bill modal
    fireEvent.click(screen.getByRole('button', { name: /Split Bill/i }));

    const splitDialog = await screen.findByRole('dialog', { name: /Split bill for ORD-0041/i });
    expect(within(splitDialog).getByText('Equal Group Split')).toBeInTheDocument();

    // Change Guest 1 method to UPI & submit 2-way equal split
    const guest1Select = within(splitDialog).getByLabelText('Payment method for Guest 1');
    fireEvent.change(guest1Select, { target: { value: 'counter_upi' } });
    fireEvent.click(within(splitDialog).getByRole('button', { name: /Record Split Payment/i }));

    await waitFor(() => {
      expect(splitCalls).toHaveLength(1);
    });

    expect(splitCalls[0]!.body).toMatchObject({
      mode: 'equal',
      payments: [
        { provider: 'counter_upi', amountPaise: 26250, splitLabel: 'Guest 1 (2-way)' },
        { provider: 'counter_cash', amountPaise: 26250, splitLabel: 'Guest 2 (2-way)' },
      ],
    });

    // Open Print Receipt preview on paid split order
    fireEvent.click(await screen.findByRole('button', { name: /^Print$/i }));
    const printDialog = await screen.findByRole('dialog', {
      name: /Printable GST receipt for ORD-0041/i,
    });
    expect(within(printDialog).getByText('GST Tax Invoice')).toBeInTheDocument();
    expect(within(printDialog).getAllByText(/Guest 1 \(2-way\)/).length).toBeGreaterThanOrEqual(2);

    fireEvent.click(within(printDialog).getByRole('button', { name: /Print Receipt/i }));
    expect(printSpy).toHaveBeenCalledTimes(1);

    // Switch to KOT Slip view
    fireEvent.click(within(printDialog).getByRole('button', { name: /Kitchen KOT Slip/i }));
    expect(within(printDialog).getByText('Kitchen Order Ticket (KOT)')).toBeInTheDocument();
    expect(within(printDialog).getByText(/Extra ginger juliennes/)).toBeInTheDocument();
  });

  it('computes proportional GST-inclusive item split shares in SplitBillModal', async () => {
    const itemSplitCalls: Array<unknown> = [];
    const orderDto: OrderDTO = {
      id: orderId1,
      restaurantId,
      tableId: tblId,
      tableNumber: 'T-02',
      tableSessionId: sessId,
      orderNumber: 'ORD-0041',
      tokenNumber: null,
      idempotencyKey: 'key-ord-41',
      orderType: 'dine_in',
      placedBy: 'waiter',
      placedByUserId: 'waiter-1',
      guestName: 'Meera & Friends',
      guestNotes: null,
      status: 'served',
      paymentMode: 'counter',
      paymentStatus: 'unpaid',
      subtotalPaise: 50000,
      gstRateBps: 500,
      cgstPaise: 1250,
      sgstPaise: 1250,
      taxPaise: 2500,
      discountPaise: 0,
      totalPaise: 52500,
      paidPaise: 0,
      remainingPaise: 52500,
      takeawayCollectedAt: null,
      confirmedAt: nowIso,
      preparingAt: nowIso,
      readyAt: nowIso,
      servedAt: nowIso,
      cancelledAt: null,
      cancelReason: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      items: [
        {
          id: itemId1,
          orderId: orderId1,
          menuItemId: 'm-1',
          itemName: 'Truffle Butter Naan',
          dietaryType: 'veg',
          quantity: 2,
          unitBasePricePaise: 10000,
          modifiersTotalPaise: 0,
          lineTotalPaise: 20000,
          selectedModifiers: [],
          specialInstructions: null,
          kitchenStatus: 'served',
          inventoryDeducted: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
        {
          id: itemId2,
          orderId: orderId1,
          menuItemId: 'm-2',
          itemName: 'Dal Makhani',
          dietaryType: 'veg',
          quantity: 1,
          unitBasePricePaise: 30000,
          modifiersTotalPaise: 0,
          lineTotalPaise: 30000,
          selectedModifiers: [],
          specialInstructions: null,
          kitchenStatus: 'served',
          inventoryDeducted: false,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      payments: [],
    };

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
      if (url.includes('/tables/floor') || url.includes('/orders/takeaway-queue')) {
        return jsonResponse({
          tables: [],
          waiterCalls: [],
          orders: [],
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
      if (url.endsWith(`/restaurants/${restaurantId}/orders?limit=100`)) {
        return jsonResponse({ orders: [orderDto] });
      }
      if (url.endsWith(`/orders/${orderId1}/payments/split`) && init?.method === 'POST') {
        const body = JSON.parse(String(init.body));
        itemSplitCalls.push(body);
        return jsonResponse({
          order: {
            ...orderDto,
            paidPaise: 10500,
            remainingPaise: 42000,
          },
        });
      }
      return jsonResponse({ error: 'unexpected' }, 404);
    });

    render(<App />);
    await waitFor(() => {
      expect(screen.getByText('ORD-0041')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Split Bill/i }));
    const splitDialog = await screen.findByRole('dialog', { name: /Split bill for ORD-0041/i });
    fireEvent.click(within(splitDialog).getByRole('button', { name: /By Items Ordered/i }));

    fireEvent.click(
      within(splitDialog).getByRole('button', {
        name: /Increase split quantity for Truffle Butter Naan/i,
      }),
    );
    fireEvent.click(within(splitDialog).getByRole('button', { name: /Record Split Payment/i }));

    await waitFor(() => {
      expect(itemSplitCalls).toHaveLength(1);
    });

    expect(itemSplitCalls[0]).toMatchObject({
      mode: 'items',
      payments: [
        {
          provider: 'counter_upi',
          amountPaise: 10500,
          splitLabel: 'Guest Share',
          splitItems: [{ orderItemId: itemId1, itemName: 'Truffle Butter Naan', quantity: 1 }],
        },
      ],
    });
  });

  it('displays takeaway pickup counter queue with TK tokens and marks ready parcels collected', async () => {
    window.history.replaceState({}, '', '/takeaway');
    const collectCalls: string[] = [];

    let queueState: OrderDTO[] = [
      {
        id: 'tk-ord-1',
        restaurantId,
        tableId: null,
        tableNumber: null,
        tableSessionId: null,
        orderNumber: 'ORD-0051',
        tokenNumber: 'TK-01',
        idempotencyKey: 'tk-1',
        orderType: 'takeaway',
        placedBy: 'waiter',
        placedByUserId: 'waiter-1',
        guestName: 'Riya Kapoor',
        guestNotes: null,
        status: 'preparing',
        paymentMode: 'counter',
        paymentStatus: 'unpaid',
        subtotalPaise: 18000,
        gstRateBps: 500,
        cgstPaise: 450,
        sgstPaise: 450,
        taxPaise: 900,
        discountPaise: 0,
        totalPaise: 18900,
        paidPaise: 0,
        remainingPaise: 18900,
        takeawayCollectedAt: null,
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
            id: 'tki-1',
            orderId: 'tk-ord-1',
            menuItemId: 'm-1',
            itemName: 'Masala Chai Flask',
            dietaryType: 'veg',
            quantity: 1,
            unitBasePricePaise: 18000,
            modifiersTotalPaise: 0,
            lineTotalPaise: 18000,
            selectedModifiers: [],
            specialInstructions: null,
            kitchenStatus: 'preparing',
            inventoryDeducted: false,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ],
        payments: [],
      },
      {
        id: 'tk-ord-2',
        restaurantId,
        tableId: null,
        tableNumber: null,
        tableSessionId: null,
        orderNumber: 'ORD-0052',
        tokenNumber: 'TK-02',
        idempotencyKey: 'tk-2',
        orderType: 'takeaway',
        placedBy: 'waiter',
        placedByUserId: 'waiter-1',
        guestName: 'Arjun Nair',
        guestNotes: null,
        status: 'ready',
        paymentMode: 'counter',
        paymentStatus: 'paid',
        subtotalPaise: 30000,
        gstRateBps: 500,
        cgstPaise: 750,
        sgstPaise: 750,
        taxPaise: 1500,
        discountPaise: 0,
        totalPaise: 31500,
        paidPaise: 31500,
        remainingPaise: 0,
        takeawayCollectedAt: null,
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
            id: 'tki-2',
            orderId: 'tk-ord-2',
            menuItemId: 'm-2',
            itemName: 'Chicken Kathi Roll',
            dietaryType: 'non_veg',
            quantity: 1,
            unitBasePricePaise: 30000,
            modifiersTotalPaise: 0,
            lineTotalPaise: 30000,
            selectedModifiers: [],
            specialInstructions: null,
            kitchenStatus: 'ready',
            inventoryDeducted: false,
            createdAt: nowIso,
            updatedAt: nowIso,
          },
        ],
        payments: [],
      },
    ];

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
      if (url.endsWith(`/restaurants/${restaurantId}/orders/takeaway-queue`)) {
        return jsonResponse({ orders: queueState });
      }
      if (url.endsWith(`/orders/tk-ord-2/takeaway/collect`) && init?.method === 'POST') {
        collectCalls.push('tk-ord-2');
        const collected: OrderDTO = {
          ...queueState[1]!,
          status: 'served',
          servedAt: nowIso,
          takeawayCollectedAt: nowIso,
        };
        queueState = [queueState[0]!, collected];
        return jsonResponse({ order: collected });
      }
      return jsonResponse({ error: 'unexpected' }, 404);
    });

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Takeaway Counter Queue')).toBeInTheDocument();
      expect(screen.getByText('TK-01')).toBeInTheDocument();
      expect(screen.getByText('TK-02')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Mark Collected/i }));

    await waitFor(() => {
      expect(collectCalls).toEqual(['tk-ord-2']);
    });
  });
});
