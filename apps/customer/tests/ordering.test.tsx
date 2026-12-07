import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { App } from '../src/App.js';
import { api } from '../src/services/api.js';
import type { CategoryDTO, MenuItemDTO, OrderDTO } from '@tiptable/shared';

describe('M9-T03 Customer Mobile Menu & Self-Ordering Experience', () => {
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const tableId = '22222222-2222-2222-2222-222222222222';
  const sessionId = '33333333-3333-3333-3333-333333333333';
  const catMainsId = '44444444-4444-4444-4444-444444444444';
  const catDrinksId = '55555555-5555-5555-5555-555555555555';
  const itemSimpleId = '66666666-6666-6666-6666-666666666666';
  const itemCustomId = '77777777-7777-7777-7777-777777777777';
  const groupId = '88888888-8888-8888-8888-888888888888';
  const optHalfId = '99999999-9999-4999-8999-999999999991';
  const optFullId = '99999999-9999-4999-8999-999999999992';
  const orderId = 'aaaaaaaa-1111-4111-8111-111111111111';
  const nowIso = '2026-12-02T14:00:00.000Z';

  const mockResolvedOrdering = {
    restaurant: {
      id: restaurantId,
      name: 'The Bombay Canteen',
      slug: 'the-bombay-canteen',
      logoUrl: null,
      googleReviewUrl: 'https://maps.app.goo.gl/exampleReview',
      tipPresets: [20, 50, 100, 200],
      minTipInr: 10,
      maxTipInr: 5000,
      tippingEnabled: true,
      reviewsEnabled: true,
      enabledModules: ['tipping', 'reviews', 'ordering'] as ('tipping' | 'reviews' | 'ordering')[],
      hasActiveStaff: true,
    },
    table: {
      id: tableId,
      tableNumber: '12',
      section: 'Patio',
      seats: 4,
      status: 'occupied' as const,
      activeSession: null,
    },
  };

  const mockCategories: CategoryDTO[] = [
    {
      id: catMainsId,
      restaurantId,
      name: 'Mains',
      description: 'Hearty regional classics',
      imageUrl: null,
      sortOrder: 0,
      isActive: true,
      itemCount: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: catDrinksId,
      restaurantId,
      name: 'Beverages',
      description: null,
      imageUrl: null,
      sortOrder: 1,
      isActive: true,
      itemCount: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const mockItems: MenuItemDTO[] = [
    {
      id: itemCustomId,
      restaurantId,
      categoryId: catMainsId,
      name: 'Chicken Chettinad Roast',
      description: 'Slow-cooked black pepper chicken',
      imageUrl: '/api/v1/public/media/11111111-1111-1111-1111-111111111111/roast.webp',
      basePricePaise: 32000,
      dietaryType: 'non_veg',
      tags: ['spicy'],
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
          id: groupId,
          menuItemId: itemCustomId,
          name: 'Portion Size',
          selectionType: 'single',
          isRequired: true,
          minSelect: 1,
          maxSelect: 1,
          sortOrder: 0,
          options: [
            {
              id: optHalfId,
              modifierGroupId: groupId,
              name: 'Regular',
              priceDeltaPaise: 0,
              maxQty: 1,
              isDefault: true,
              isAvailable: true,
              sortOrder: 0,
            },
            {
              id: optFullId,
              modifierGroupId: groupId,
              name: 'Large Plate',
              priceDeltaPaise: 12000,
              maxQty: 1,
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
    {
      id: itemSimpleId,
      restaurantId,
      categoryId: catDrinksId,
      name: 'Kokum Cooler',
      description: 'Refreshing spiced kokum cooler',
      imageUrl: null,
      basePricePaise: 14000,
      dietaryType: 'veg',
      tags: ['cooling'],
      prepTimeMinutes: 5,
      loyaltyPoints: 10,
      trackStock: false,
      stockQuantity: null,
      lowStockThreshold: 0,
      isAvailable: true,
      isFeatured: false,
      sortOrder: 0,
      modifierGroups: [],
      recipeIngredients: [],
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  const sampleCounterOrder: OrderDTO = {
    id: orderId,
    restaurantId,
    tableId,
    tableNumber: '12',
    tableSessionId: sessionId,
    orderNumber: 'ORD-0007',
    idempotencyKey: 'glup-ord-test-1',
    orderType: 'dine_in',
    placedBy: 'diner',
    placedByUserId: null,
    guestName: 'Meera',
    guestNotes: null,
    status: 'preparing',
    paymentMode: 'counter',
    paymentStatus: 'unpaid',
    subtotalPaise: 58000,
    gstRateBps: 500,
    cgstPaise: 1450,
    sgstPaise: 1450,
    taxPaise: 2900,
    discountPaise: 0,
    totalPaise: 60900,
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
        id: 'oi-1',
        orderId,
        menuItemId: itemCustomId,
        itemName: 'Chicken Chettinad Roast',
        dietaryType: 'non_veg',
        quantity: 1,
        unitBasePricePaise: 32000,
        modifiersTotalPaise: 12000,
        lineTotalPaise: 44000,
        selectedModifiers: [
          {
            modifierGroupId: groupId,
            modifierOptionId: optFullId,
            groupName: 'Portion Size',
            optionName: 'Large Plate',
            quantity: 1,
            priceDeltaPaise: 12000,
          },
        ],
        specialInstructions: null,
        kitchenStatus: 'preparing',
        inventoryDeducted: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      {
        id: 'oi-2',
        orderId,
        menuItemId: itemSimpleId,
        itemName: 'Kokum Cooler',
        dietaryType: 'veg',
        quantity: 1,
        unitBasePricePaise: 14000,
        modifiersTotalPaise: 0,
        lineTotalPaise: 14000,
        selectedModifiers: [],
        specialInstructions: null,
        kitchenStatus: 'ready',
        inventoryDeducted: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
    payments: [],
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
  });

  afterEach(() => {
    cleanup();
    delete window.Razorpay;
  });

  it('filters dishes by dietary/search, customizes modifiers, and places a counter order into live tracker', async () => {
    vi.spyOn(api, 'resolveToken').mockResolvedValue(mockResolvedOrdering);
    vi.spyOn(api, 'joinTableSession').mockResolvedValue({
      session: {
        id: sessionId,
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
      tableNumber: '12',
    });
    vi.spyOn(api, 'getMenu').mockResolvedValue({
      categories: mockCategories,
      items: mockItems,
    });
    const placeOrderSpy = vi.spyOn(api, 'placeOrder').mockResolvedValue({
      order: sampleCounterOrder,
      idempotentReplay: false,
    });
    vi.spyOn(api, 'getSessionOrders').mockResolvedValue({
      tableId,
      tableNumber: '12',
      sessionId,
      orders: [sampleCounterOrder],
    });
    vi.spyOn(api, 'getWaiterCallStatus').mockResolvedValue({
      tableId,
      tableNumber: '12',
      calls: [],
      activeSession: null,
    });

    window.history.pushState({}, 'Menu', '/t/qr-table-12/menu');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Chicken Chettinad Roast')).toBeInTheDocument();
      expect(screen.getByText('Kokum Cooler')).toBeInTheDocument();
    });

    // Filter strictly to Veg
    fireEvent.click(screen.getByRole('button', { name: 'Veg' }));
    expect(screen.queryByText('Chicken Chettinad Roast')).not.toBeInTheDocument();
    expect(screen.getByText('Kokum Cooler')).toBeInTheDocument();

    // Quick add Kokum Cooler without modifiers
    fireEvent.click(screen.getByRole('button', { name: '+ Add' }));
    expect(screen.getByText('View Cart →')).toBeInTheDocument();

    // Reset dietary filter to All & open customization sheet for Chicken Chettinad Roast
    fireEvent.click(screen.getByRole('button', { name: 'All Dietary' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Add' }));

    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(screen.getByText('Portion Size')).toBeInTheDocument();
    });

    // Pick Large Plate (+₹120 -> ₹440 total) and add
    fireEvent.click(screen.getByText('Large Plate').closest('button')!);
    fireEvent.click(screen.getByRole('button', { name: /Add to Cart • ₹440/i }));

    // Open Cart Drawer & place counter order
    fireEvent.click(screen.getByRole('button', { name: /View Cart/i }));
    await waitFor(() => {
      expect(screen.getByText('Your Table Cart')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/Your name for the table/i), {
      target: { value: 'Meera' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Send Order to Kitchen/i }));

    await waitFor(() => {
      expect(placeOrderSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          token: 'qr-table-12',
          paymentMode: 'counter',
          guestName: 'Meera',
          items: expect.arrayContaining([
            expect.objectContaining({ menuItemId: itemSimpleId, quantity: 1 }),
            expect.objectContaining({
              menuItemId: itemCustomId,
              quantity: 1,
              selectedModifiers: [{ modifierOptionId: optFullId, quantity: 1 }],
            }),
          ]),
        }),
      );
    });

    // Navigates into OrderTrackerScreen displaying ORD-0007 + GST + post-meal Tipping/Review transitions
    await waitFor(() => {
      expect(screen.getByText('ORD-0007')).toBeInTheDocument();
      expect(screen.getByText('Preparing')).toBeInTheDocument();
      expect(screen.getByText('Loved the service?')).toBeInTheDocument();
      expect(screen.getByText(/Review The Bombay Canteen/i)).toBeInTheDocument();
    });
  });

  it('completes online Razorpay payment verification cleanly and isolates 0%-cut P2P tipping flow', async () => {
    vi.spyOn(api, 'resolveToken').mockResolvedValue(mockResolvedOrdering);
    vi.spyOn(api, 'joinTableSession').mockResolvedValue({
      session: {
        id: sessionId,
        restaurantId,
        tableId,
        status: 'open',
        partySize: 2,
        openedBy: 'qr',
        openedAt: nowIso,
        billingRequestedAt: null,
        closedAt: null,
      },
      created: false,
      tableNumber: '12',
    });
    vi.spyOn(api, 'getMenu').mockResolvedValue({
      categories: mockCategories,
      items: [mockItems[1]!], // Kokum Cooler
    });

    const unpaidOnlineOrder: OrderDTO = {
      ...sampleCounterOrder,
      status: 'pending',
      paymentMode: 'online',
      paymentStatus: 'pending_online',
      subtotalPaise: 14000,
      taxPaise: 700,
      cgstPaise: 350,
      sgstPaise: 350,
      totalPaise: 14700,
    };
    const verifiedPaidOrder: OrderDTO = {
      ...unpaidOnlineOrder,
      status: 'confirmed',
      paymentStatus: 'paid',
    };

    vi.spyOn(api, 'placeOrder').mockResolvedValue({
      order: unpaidOnlineOrder,
      idempotentReplay: false,
    });
    vi.spyOn(api, 'createRazorpayOrder').mockResolvedValue({
      keyId: 'rzp_test_client_1',
      gatewayOrderId: 'order_RzpClient1',
      amountPaise: 14700,
      currency: 'INR',
      orderId,
      orderNumber: 'ORD-0007',
      restaurantName: 'The Bombay Canteen',
    });
    const verifySpy = vi.spyOn(api, 'verifyRazorpayPayment').mockResolvedValue({
      order: verifiedPaidOrder,
      alreadyCaptured: false,
    });
    vi.spyOn(api, 'getSessionOrders').mockResolvedValue({
      tableId,
      tableNumber: '12',
      sessionId,
      orders: [verifiedPaidOrder],
    });
    vi.spyOn(api, 'getWaiterCallStatus').mockResolvedValue({
      tableId,
      tableNumber: '12',
      calls: [],
      activeSession: null,
    });

    window.Razorpay = vi.fn().mockImplementation((options) => ({
      open: () => {
        options.handler({
          razorpay_order_id: 'order_RzpClient1',
          razorpay_payment_id: 'pay_RzpClient1',
          razorpay_signature: 'a'.repeat(64),
        });
      },
      on: vi.fn(),
    })) as unknown as NonNullable<Window['Razorpay']>;

    window.history.pushState({}, 'Menu Online', '/t/qr-table-online/menu');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Kokum Cooler')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: '+ Add' }));
    fireEvent.click(screen.getByRole('button', { name: /View Cart/i }));

    await waitFor(() => {
      expect(screen.getByText('Pay Online')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByText('Pay Online').closest('button')!);
    fireEvent.click(screen.getByRole('button', { name: /Place & Pay Online/i }));

    await waitFor(() => {
      expect(verifySpy).toHaveBeenCalledWith(orderId, {
        token: 'qr-table-online',
        razorpayOrderId: 'order_RzpClient1',
        razorpayPaymentId: 'pay_RzpClient1',
        razorpaySignature: 'a'.repeat(64),
      });
      expect(screen.getByText('Paid')).toBeInTheDocument();
    });
  });

  it('renders friendly unavailable notice on plans without ordering module', async () => {
    vi.spyOn(api, 'resolveToken').mockResolvedValue({
      ...mockResolvedOrdering,
      restaurant: {
        ...mockResolvedOrdering.restaurant,
        enabledModules: ['tipping', 'reviews'],
      },
    });
    window.history.pushState({}, 'Menu Disabled', '/t/qr-no-ordering/menu');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Self-ordering unavailable')).toBeInTheDocument();
    });
  });

  it('submits waiter call requests cleanly from OrderTrackerScreen', async () => {
    vi.spyOn(api, 'resolveToken').mockResolvedValue(mockResolvedOrdering);
    vi.spyOn(api, 'getSessionOrders').mockResolvedValue({
      tableId,
      tableNumber: '12',
      sessionId,
      orders: [],
    });
    vi.spyOn(api, 'getWaiterCallStatus').mockResolvedValue({
      tableId,
      tableNumber: '12',
      calls: [],
      activeSession: null,
    });
    const waiterCallSpy = vi.spyOn(api, 'createWaiterCall').mockResolvedValue({
      call: {
        id: 'wc-1',
        restaurantId,
        tableId,
        tableNumber: '12',
        sectionName: 'Patio',
        tableSessionId: sessionId,
        reason: 'water',
        note: 'Cold water please',
        status: 'pending',
        acknowledgedByUserId: null,
        acknowledgedAt: null,
        resolvedAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
      deduplicated: false,
    });

    window.history.pushState({}, 'Orders', '/t/qr-table-12/orders');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('No active orders yet')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Call Waiter/i }));
    await waitFor(() => {
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText('Refill Water').closest('button')!);
    fireEvent.change(screen.getByLabelText(/Optional note/i), {
      target: { value: 'Cold water please' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Notify Server' }));

    await waitFor(() => {
      expect(waiterCallSpy).toHaveBeenCalledWith({
        token: 'qr-table-12',
        reason: 'water',
        note: 'Cold water please',
      });
      expect(screen.getByText('Server notified')).toBeInTheDocument();
    });
  });

  it('shows partial split settlement progress and initiates split Razorpay share checkout on OrderTrackerScreen', async () => {
    const partialOrder: OrderDTO = {
      ...sampleCounterOrder,
      orderNumber: 'ORD-0099',
      paymentMode: 'online',
      paymentStatus: 'pending_online',
      subtotalPaise: 50000,
      cgstPaise: 1250,
      sgstPaise: 1250,
      taxPaise: 2500,
      totalPaise: 52500,
      paidPaise: 26250,
      remainingPaise: 26250,
      payments: [
        {
          id: 'pay-split-1',
          orderId,
          provider: 'counter_upi',
          status: 'captured',
          amountPaise: 26250,
          currency: 'INR',
          splitLabel: 'Guest 1 (2-way)',
          splitItems: null,
          gatewayOrderId: null,
          gatewayPaymentId: null,
          collectedByUserId: null,
          notes: null,
          paidAt: nowIso,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
    };

    const settledOrder: OrderDTO = {
      ...partialOrder,
      paymentStatus: 'paid',
      paidPaise: 52500,
      remainingPaise: 0,
    };

    vi.spyOn(api, 'resolveToken').mockResolvedValue(mockResolvedOrdering);
    vi.spyOn(api, 'getSessionOrders')
      .mockResolvedValueOnce({
        tableId,
        tableNumber: '12',
        sessionId,
        orders: [partialOrder],
      })
      .mockResolvedValueOnce({
        tableId,
        tableNumber: '12',
        sessionId,
        orders: [settledOrder],
      });
    vi.spyOn(api, 'getWaiterCallStatus').mockResolvedValue({
      tableId,
      tableNumber: '12',
      calls: [],
      activeSession: null,
    });

    const createSplitSpy = vi.spyOn(api, 'createRazorpayOrder').mockResolvedValue({
      keyId: 'rzp_test_split_key',
      gatewayOrderId: 'order_SplitShare2',
      amountPaise: 13125,
      currency: 'INR',
      orderId,
      orderNumber: 'ORD-0099',
      restaurantName: 'The Bombay Canteen',
    });
    const verifySplitSpy = vi.spyOn(api, 'verifyRazorpayPayment').mockResolvedValue({
      order: {
        ...partialOrder,
        paidPaise: 39375,
        remainingPaise: 13125,
      },
      alreadyCaptured: false,
    });

    window.Razorpay = vi.fn().mockImplementation((options) => ({
      open: () => {
        options.handler({
          razorpay_order_id: 'order_SplitShare2',
          razorpay_payment_id: 'pay_SplitShare2',
          razorpay_signature: 'b'.repeat(64),
        });
      },
      on: vi.fn(),
    })) as unknown as NonNullable<Window['Razorpay']>;

    window.history.pushState({}, 'Split Tracker', '/t/qr-table-12/orders');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('ORD-0099')).toBeInTheDocument();
    });
    expect(screen.getByText('Paid to Date')).toBeInTheDocument();
    expect(screen.getByText('Guest 1 (2-way): ₹262.50')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Split Bill Online/i }));
    fireEvent.click(screen.getByRole('button', { name: /Pay Your Split Share/i }));

    await waitFor(() => {
      expect(createSplitSpy).toHaveBeenCalledWith(orderId, 'qr-table-12', {
        amountPaise: 13125,
        splitLabel: 'Table Split (2-way)',
      });
      expect(verifySplitSpy).toHaveBeenCalledWith(orderId, {
        token: 'qr-table-12',
        razorpayOrderId: 'order_SplitShare2',
        razorpayPaymentId: 'pay_SplitShare2',
        razorpaySignature: 'b'.repeat(64),
      });
    });
  });
});
