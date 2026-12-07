import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { ToastProvider } from '@tiptable/ui';
import type { OrderDTO, PlanModuleKey } from '@tiptable/shared';
import { OrdersPage } from '../src/screens/OrdersPage.js';
import { RealtimeProvider } from '../src/context/RealtimeContext.js';
import { AuthContext } from '../src/context/AuthContext.js';
import { api } from '../src/services/api.js';

const restaurantId = '11111111-1111-1111-1111-111111111111';

const nowIso = new Date().toISOString();
const twentyFiveMinsAgoIso = new Date(Date.now() - 25 * 60_000).toISOString();
const tenMinsAgoIso = new Date(Date.now() - 10 * 60_000).toISOString();
const twoMinsAgoIso = new Date(Date.now() - 2 * 60_000).toISOString();

const mockOrders: OrderDTO[] = [
  {
    id: 'ord-1',
    restaurantId,
    tableId: 'tbl-1',
    tableNumber: '4',
    tableSessionId: 'sess-1',
    orderNumber: 'ORD-101',
    idempotencyKey: 'idem-101',
    orderType: 'dine_in',
    placedBy: 'diner',
    placedByUserId: null,
    guestName: 'Rohan',
    guestNotes: 'Less spicy',
    status: 'preparing',
    paymentMode: 'counter',
    paymentStatus: 'unpaid',
    subtotalPaise: 40000,
    gstRateBps: 500,
    cgstPaise: 1000,
    sgstPaise: 1000,
    taxPaise: 2000,
    discountPaise: 0,
    totalPaise: 42000,
    confirmedAt: twentyFiveMinsAgoIso,
    preparingAt: twentyFiveMinsAgoIso,
    readyAt: null,
    servedAt: null,
    cancelledAt: null,
    cancelReason: null,
    createdAt: twentyFiveMinsAgoIso,
    updatedAt: twentyFiveMinsAgoIso,
    items: [
      {
        id: 'item-1',
        orderId: 'ord-1',
        menuItemId: 'dish-1',
        itemName: 'Butter Chicken',
        dietaryType: 'non_veg',
        quantity: 1,
        unitBasePricePaise: 40000,
        modifiersTotalPaise: 0,
        lineTotalPaise: 40000,
        selectedModifiers: [
          {
            modifierGroupId: 'grp-1',
            modifierOptionId: 'opt-1',
            groupName: 'Spice',
            optionName: 'Mild',
            quantity: 1,
            priceDeltaPaise: 0,
          },
        ],
        specialInstructions: 'No nuts',
        kitchenStatus: 'preparing',
        inventoryDeducted: true,
        createdAt: twentyFiveMinsAgoIso,
        updatedAt: twentyFiveMinsAgoIso,
      },
    ],
    payments: [],
  },
  {
    id: 'ord-2',
    restaurantId,
    tableId: null,
    tableNumber: null,
    tableSessionId: null,
    orderNumber: 'ORD-102',
    idempotencyKey: 'idem-102',
    orderType: 'takeaway',
    placedBy: 'waiter',
    placedByUserId: 'usr-waiter-1',
    guestName: 'Asha',
    guestNotes: null,
    status: 'ready',
    paymentMode: 'counter',
    paymentStatus: 'unpaid',
    subtotalPaise: 20000,
    gstRateBps: 500,
    cgstPaise: 500,
    sgstPaise: 500,
    taxPaise: 1000,
    discountPaise: 0,
    totalPaise: 21000,
    confirmedAt: tenMinsAgoIso,
    preparingAt: tenMinsAgoIso,
    readyAt: twoMinsAgoIso,
    servedAt: null,
    cancelledAt: null,
    cancelReason: null,
    createdAt: tenMinsAgoIso,
    updatedAt: nowIso,
    items: [
      {
        id: 'item-2',
        orderId: 'ord-2',
        menuItemId: 'dish-2',
        itemName: 'Masala Dosa',
        dietaryType: 'veg',
        quantity: 2,
        unitBasePricePaise: 10000,
        modifiersTotalPaise: 0,
        lineTotalPaise: 20000,
        selectedModifiers: [],
        specialInstructions: null,
        kitchenStatus: 'ready',
        inventoryDeducted: true,
        createdAt: tenMinsAgoIso,
        updatedAt: twoMinsAgoIso,
      },
    ],
    payments: [],
  },
];

function renderOrdersPage(enabledModules: PlanModuleKey[] = ['tipping', 'reviews', 'ordering']) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });

  const authValue = {
    user: {
      id: 'usr-admin-1',
      email: 'owner@bombaycanteen.com',
      fullName: 'Sameer Seth',
      role: 'owner',
      restaurantId,
      hasActivePlan: true,
      enabledModules,
    },
    restaurant: {
      id: restaurantId,
      name: 'The Bombay Canteen',
      slug: 'bombay-canteen',
      enabledModules,
    },
    accessToken: 'mock.admin.jwt',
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
    refreshUser: vi.fn(),
  };

  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider position="bottom-right">
        <AuthContext.Provider value={authValue}>
          <RealtimeProvider>
            <BrowserRouter>
              <OrdersPage />
            </BrowserRouter>
          </RealtimeProvider>
        </AuthContext.Provider>
      </ToastProvider>
    </QueryClientProvider>,
  );
}

describe('M11-T02 OrdersPage, Kitchen Telemetry & KOT/Bill Drawer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('locks Live Orders behind Complete Ordering Suite upgrade card when ordering is excluded', () => {
    const getOrdersSpy = vi.spyOn(api, 'getOrders').mockResolvedValue({ orders: [] });
    renderOrdersPage(['tipping', 'reviews']);

    expect(screen.getByText('Complete Ordering Suite Required')).toBeInTheDocument();
    expect(getOrdersSpy).not.toHaveBeenCalled();
  });

  it('renders Kitchen Telemetry SLA metrics, filters orders, and advances KOT item status', async () => {
    vi.spyOn(api, 'getOrders').mockResolvedValue({ orders: mockOrders });
    const itemSpy = vi.spyOn(api, 'updateOrderItemStatus').mockResolvedValueOnce({
      order: {
        ...mockOrders[0]!,
        status: 'ready',
        items: [{ ...mockOrders[0]!.items[0]!, kitchenStatus: 'ready' }],
      },
    });

    renderOrdersPage();

    await waitFor(() => {
      expect(screen.getByText('ORD-101')).toBeInTheDocument();
      expect(screen.getByText('ORD-102')).toBeInTheDocument();
    });

    // Kitchen telemetry SLA critical detection for 25m ticket & avg prep duration for 8m ready order
    expect(screen.getByText('In Kitchen Queue')).toBeInTheDocument();
    expect(screen.getByText('Ready To Serve')).toBeInTheDocument();
    expect(screen.getByText(/1 > 20m critical/i)).toBeInTheDocument();
    expect(screen.getByText('8m')).toBeInTheDocument();

    // Search filter narrows to takeaway ORD-102
    fireEvent.change(screen.getByPlaceholderText(/Search #order number/i), {
      target: { value: 'ORD-102' },
    });
    expect(screen.queryByText('ORD-101')).not.toBeInTheDocument();
    expect(screen.getByText('ORD-102')).toBeInTheDocument();

    // Clear search and inspect ORD-101 KOT drawer
    fireEvent.change(screen.getByPlaceholderText(/Search #order number/i), {
      target: { value: '' },
    });

    const row101 = screen.getByTestId('admin-order-row-ORD-101');
    fireEvent.click(within(row101).getByRole('button', { name: /View KOT/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('dialog', { name: /Order ORD-101 KOT and Bill/i }),
      ).toBeInTheDocument();
    });
    expect(screen.getByText(/Less spicy/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Ready Butter Chicken/i }));
    await waitFor(() => {
      expect(itemSpy).toHaveBeenCalledWith(restaurantId, 'ord-1', 'item-1', 'ready');
    });
  });

  it('opens Tax Bill view, captures Counter UPI payment, and cancels an order with reason', async () => {
    vi.spyOn(api, 'getOrders').mockResolvedValue({ orders: mockOrders });
    const paySpy = vi.spyOn(api, 'recordCounterPayment').mockResolvedValueOnce({
      order: { ...mockOrders[1]!, paymentStatus: 'paid' },
    });
    const cancelSpy = vi.spyOn(api, 'cancelOrder').mockResolvedValueOnce({
      order: { ...mockOrders[0]!, status: 'cancelled', cancelReason: 'Out of stock' },
    });

    renderOrdersPage();

    await waitFor(() => {
      expect(screen.getByTestId('admin-order-row-ORD-102')).toBeInTheDocument();
    });

    const row102 = screen.getByTestId('admin-order-row-ORD-102');
    fireEvent.click(within(row102).getByRole('button', { name: /View Bill/i }));

    const dialog = await screen.findByRole('dialog', { name: /Order ORD-102 KOT and Bill/i });
    expect(within(dialog).getByText(/TAX INVOICE · ORD-102/i)).toBeInTheDocument();
    expect(within(dialog).getByText('CGST (2.5%)')).toBeInTheDocument();
    expect(within(dialog).getByText('SGST (2.5%)')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /Counter UPI/i }));
    fireEvent.click(within(dialog).getByRole('button', { name: /Record Counter Payment/i }));

    await waitFor(() => {
      expect(paySpy).toHaveBeenCalledWith(restaurantId, 'ord-2', {
        provider: 'counter_upi',
      });
    });

    fireEvent.click(within(dialog).getByRole('button', { name: /KOT Ticket/i }));
    fireEvent.click(within(dialog).getByRole('button', { name: /Cancel Order/i }));
    fireEvent.change(within(dialog).getByLabelText(/Cancellation Reason/i), {
      target: { value: 'Out of stock' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Confirm Cancel/i }));

    await waitFor(() => {
      expect(cancelSpy).toHaveBeenCalledWith(restaurantId, 'ord-2', 'Out of stock');
    });
  });

  it('displays takeaway TK token badge, collects ready takeaway parcels, and records split bills', async () => {
    const takeawayWithToken: OrderDTO = {
      ...mockOrders[1]!,
      tokenNumber: 'TK-08',
    };
    vi.spyOn(api, 'getOrders').mockResolvedValue({ orders: [takeawayWithToken] });
    const collectSpy = vi.spyOn(api, 'collectTakeawayOrder').mockResolvedValueOnce({
      order: {
        ...takeawayWithToken,
        status: 'served',
        takeawayCollectedAt: nowIso,
      },
    });
    const splitSpy = vi.spyOn(api, 'recordSplitPayments').mockResolvedValueOnce({
      order: {
        ...takeawayWithToken,
        paymentStatus: 'paid',
        paidPaise: 21000,
        remainingPaise: 0,
      },
    });

    renderOrdersPage();

    const row = await screen.findByTestId('admin-order-row-ORD-102');
    expect(within(row).getByText('Takeaway · TK-08')).toBeInTheDocument();

    fireEvent.click(within(row).getByRole('button', { name: /Mark Collected/i }));
    await waitFor(() => {
      expect(collectSpy).toHaveBeenCalledWith(restaurantId, 'ord-2');
    });

    fireEvent.click(within(row).getByRole('button', { name: /View Bill/i }));
    const dialog = await screen.findByRole('dialog', { name: /Order ORD-102 KOT and Bill/i });
    expect(within(dialog).getByText('TOKEN TK-08')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /Equal Split/i }));
    fireEvent.click(within(dialog).getByRole('button', { name: /Record Selected Splits/i }));

    await waitFor(() => {
      expect(splitSpy).toHaveBeenCalledWith(restaurantId, 'ord-2', {
        mode: 'equal',
        payments: [
          { provider: 'counter_cash', amountPaise: 10500, splitLabel: 'Guest 1 (2-way)' },
          { provider: 'counter_cash', amountPaise: 10500, splitLabel: 'Guest 2 (2-way)' },
        ],
      });
    });
  });
});
