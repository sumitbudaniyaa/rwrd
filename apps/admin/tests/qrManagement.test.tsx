import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import QRCode from 'qrcode';
import { QrManagementScreen } from '../src/screens/QrManagementScreen.js';
import { api, type QrListResponse } from '../src/services/api.js';
import { AuthContext } from '../src/context/AuthContext.js';

// Mock QRCode library
vi.mock('qrcode', () => ({
  default: {
    toCanvas: vi.fn(),
    toDataURL: vi.fn().mockResolvedValue('data:image/png;base64,mockPngDataUrl'),
    toString: vi.fn().mockResolvedValue('<svg>mockSvg</svg>'),
  },
}));

const mockQrData: QrListResponse = {
  restaurant: {
    id: 'rest-123',
    name: 'The Bombay Canteen',
    slug: 'the-bombay-canteen',
    logoUrl: 'https://cdn.tiptable.in/logo.png',
  },
  tokens: [
    {
      id: 'qr-root-1',
      restaurantId: 'rest-123',
      tableId: null,
      tableNumber: null,
      sectionName: null,
      token: 'root-token-xyz',
      customerUrl: 'http://localhost:3000/r/root-token-xyz',
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
    },
    {
      id: 'qr-table-1',
      restaurantId: 'rest-123',
      tableId: 'tbl-1',
      tableNumber: 'Table 4',
      sectionName: 'Terrace',
      token: 'table-token-abc',
      customerUrl: 'http://localhost:3000/r/table-token-abc',
      isActive: true,
      createdAt: '2026-01-01T00:00:00Z',
    },
  ],
};

const mockAuthContext = {
  user: {
    id: 'usr-1',
    email: 'owner@bombaycanteen.com',
    fullName: 'Sameer Seth',
    role: 'owner',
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
};

const renderWithProviders = (ui: React.ReactElement) => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={mockAuthContext}>
        <BrowserRouter>{ui}</BrowserRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
};

describe('QrManagementScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders root restaurant QR and table placards list', async () => {
    vi.spyOn(api, 'getQrList').mockResolvedValueOnce(mockQrData);

    renderWithProviders(<QrManagementScreen />);

    expect(screen.getByText('Loading QR tokens and table placards...')).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/general restaurant QR/i)).toBeInTheDocument();
    });

    expect(screen.getByText('Universal / Standing')).toBeInTheDocument();
    expect(screen.getByText('Table 4')).toBeInTheDocument();
    expect(screen.getByText('Terrace')).toBeInTheDocument();

    // Table card action buttons with vector icons and text
    expect(screen.getAllByRole('button', { name: /^PNG$/i })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: /^SVG$/i })).toHaveLength(2);
    expect(screen.getByRole('button', { name: /^Placard$/i })).toBeInTheDocument();
  });

  it('downloads PNG and SVG files when clicking download buttons', async () => {
    vi.spyOn(api, 'getQrList').mockResolvedValueOnce(mockQrData);

    renderWithProviders(<QrManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText(/general restaurant QR/i)).toBeInTheDocument();
    });

    const pngBtns = screen.getAllByRole('button', { name: /^PNG$/i });
    fireEvent.click(pngBtns[0]!);

    await waitFor(() => {
      expect(QRCode.toDataURL).toHaveBeenCalledWith(
        'http://localhost:3000/r/root-token-xyz',
        expect.any(Object),
      );
    });

    const svgBtns = screen.getAllByRole('button', { name: /^SVG$/i });
    fireEvent.click(svgBtns[0]!);

    await waitFor(() => {
      expect(QRCode.toString).toHaveBeenCalledWith(
        'http://localhost:3000/r/root-token-xyz',
        expect.objectContaining({ type: 'svg' }),
      );
    });
  });

  it('opens Add Dining Table modal and submits new table creation', async () => {
    vi.spyOn(api, 'getQrList').mockResolvedValueOnce(mockQrData);
    const createTableSpy = vi.spyOn(api, 'createTable').mockResolvedValueOnce({
      table: {
        id: 'tbl-2',
        tableNumber: 'Table 7',
        sectionName: 'Courtyard',
      },
      token: {
        id: 'qr-tbl-2',
        restaurantId: 'rest-123',
        tableId: 'tbl-2',
        tableNumber: 'Table 7',
        sectionName: 'Courtyard',
        token: 'new-token-table-7',
        customerUrl: 'http://localhost:3000/r/new-token-table-7',
        isActive: true,
        createdAt: '2026-01-02T00:00:00Z',
      },
    });

    renderWithProviders(<QrManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText(/general restaurant QR/i)).toBeInTheDocument();
    });

    const addBtn = screen.getByRole('button', { name: /Add Dining Table/i });
    fireEvent.click(addBtn);

    expect(screen.getByText('Table Number / Identifier')).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText(/e.g. Table 1, T-12, Booth 3/i), {
      target: { value: 'Table 7' },
    });
    fireEvent.change(screen.getByPlaceholderText(/e.g. Ground Floor, Terrace, Bar/i), {
      target: { value: 'Courtyard' },
    });

    const submitBtn = screen.getByRole('button', { name: /^Create Table$/i });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(createTableSpy).toHaveBeenCalledWith('rest-123', {
        tableNumber: 'Table 7',
        sectionName: 'Courtyard',
      });
    });
  });

  it('opens Rotate Token modal, warns about deactivation, and confirms rotation', async () => {
    vi.spyOn(api, 'getQrList').mockResolvedValueOnce(mockQrData);
    const rotateSpy = vi.spyOn(api, 'rotateQrToken').mockResolvedValueOnce({
      token: {
        id: 'qr-root-new',
        restaurantId: 'rest-123',
        tableId: null,
        tableNumber: null,
        sectionName: null,
        token: 'new-root-token-999',
        customerUrl: 'http://localhost:3000/r/new-root-token-999',
        isActive: true,
        createdAt: '2026-01-02T00:00:00Z',
      },
    });

    renderWithProviders(<QrManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText(/general restaurant QR/i)).toBeInTheDocument();
    });

    const rotateBtns = screen.getAllByRole('button', { name: /Rotate/i });
    fireEvent.click(rotateBtns[0]!);

    expect(screen.getByText(/Rotate Restaurant QR\?/i)).toBeInTheDocument();
    expect(screen.getByText(/Rotating this token will/i)).toBeInTheDocument();

    const confirmRotateBtn = screen.getByLabelText('Confirm token rotation');
    fireEvent.click(confirmRotateBtn);

    await waitFor(() => {
      expect(rotateSpy).toHaveBeenCalledWith('rest-123', null);
    });
  });

  it('opens Print Placard modal with bilingual copy and triggers window.print()', async () => {
    vi.spyOn(api, 'getQrList').mockResolvedValueOnce(mockQrData);
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});

    renderWithProviders(<QrManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText(/general restaurant QR/i)).toBeInTheDocument();
    });

    const printPlacardBtns = screen.getAllByRole('button', { name: /Print Placard/i });
    fireEvent.click(printPlacardBtns[0]!);

    expect(screen.getByRole('heading', { name: /print table placard/i })).toBeInTheDocument();
    expect(screen.getByText('Scan to tip your waiter directly via UPI')).toBeInTheDocument();
    expect(
      screen.getByText('अपने वेटर को सीधे UPI द्वारा टिप देने के लिए स्कैन करें'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Powered by/i)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'glup' })).toBeInTheDocument();
    expect(screen.queryByText(/Safe & Direct Peer-to-Peer/i)).toBeNull();

    const printPdfBtn = screen.getByRole('button', { name: /Print \/ Save PDF/i });
    fireEvent.click(printPdfBtn);

    expect(printSpy).toHaveBeenCalledTimes(1);
  });

  it('copies customer URL to clipboard and provides direct open link', async () => {
    vi.spyOn(api, 'getQrList').mockResolvedValueOnce(mockQrData);
    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });

    renderWithProviders(<QrManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText(/general restaurant QR/i)).toBeInTheDocument();
    });

    // Check Open Link anchor tags exist
    const openLinks = screen.getAllByRole('link', { name: /Open/i });
    expect(openLinks.length).toBeGreaterThanOrEqual(2);
    expect(openLinks[0]).toHaveAttribute('href', 'http://localhost:3000/r/root-token-xyz');
    expect(openLinks[0]).toHaveAttribute('target', '_blank');

    // Test Copy button
    const copyButtons = screen.getAllByRole('button', { name: /Copy/i });
    fireEvent.click(copyButtons[0]!);

    await waitFor(() => {
      expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
        'http://localhost:3000/r/root-token-xyz',
      );
    });
  });

  it('opens Delete Table modal, confirms deletion, and calls api.deleteTable', async () => {
    vi.spyOn(api, 'getQrList').mockResolvedValueOnce(mockQrData);
    const deleteSpy = vi.spyOn(api, 'deleteTable').mockResolvedValueOnce({
      message: 'Dining table deleted successfully',
      tableId: 'tbl-1',
    });

    renderWithProviders(<QrManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText(/Table 4/i)).toBeInTheDocument();
    });

    const deleteBtn = screen.getByRole('button', { name: /Delete table/i });
    fireEvent.click(deleteBtn);

    expect(screen.getByText(/delete Table 4\?/i)).toBeInTheDocument();
    expect(screen.getByText(/All associated QR tokens will be/i)).toBeInTheDocument();

    const confirmDeleteBtn = screen.getByLabelText('Confirm dining table deletion');
    fireEvent.click(confirmDeleteBtn);

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('rest-123', 'tbl-1');
    });
  });

  it('uses mobile-safe wrapping and non-overflowing URL container classes for the general QR card', async () => {
    vi.spyOn(api, 'getQrList').mockResolvedValueOnce(mockQrData);

    renderWithProviders(<QrManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText('http://localhost:3000/r/root-token-xyz')).toBeInTheDocument();
    });

    const urlBox = screen.getByText('http://localhost:3000/r/root-token-xyz');
    expect(urlBox.className).toContain('w-full');
    expect(urlBox.className).toContain('min-w-0');
    expect(urlBox.className).toContain('sm:min-w-[200px]');
    expect(urlBox.className).not.toMatch(/(?:^|\s)min-w-\[200px\](?:\s|$)/);
  });

  it('renders Live Floor Occupancy, Diner Service Queue, and waiter actions when ordering is enabled', async () => {
    vi.spyOn(api, 'getQrList').mockResolvedValueOnce(mockQrData);
    vi.spyOn(api, 'getFloorState').mockResolvedValueOnce({
      tables: [
        {
          id: 'tbl-1',
          restaurantId: 'rest-123',
          tableNumber: 'Table 4',
          sectionName: 'Terrace',
          seats: 4,
          isActive: true,
          isReserved: false,
          reservationName: null,
          reservationPartySize: null,
          reservationTime: null,
          reservationNote: null,
          effectiveStatus: 'occupied',
          activeSession: {
            id: 'sess-1',
            restaurantId: 'rest-123',
            tableId: 'tbl-1',
            status: 'open',
            partySize: 4,
            openedBy: 'qr',
            openedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
            billingRequestedAt: null,
            closedAt: null,
          },
          pendingCallsCount: 1,
          qrToken: 'table-token-abc',
          customerUrl: 'http://localhost:3000/r/table-token-abc',
        },
      ],
      waiterCalls: [
        {
          id: 'call-1',
          restaurantId: 'rest-123',
          tableId: 'tbl-1',
          tableNumber: 'Table 4',
          sectionName: 'Terrace',
          tableSessionId: 'sess-1',
          reason: 'water',
          note: 'Two glasses please',
          status: 'pending',
          acknowledgedByUserId: null,
          acknowledgedAt: null,
          resolvedAt: null,
          createdAt: new Date(Date.now() - 2 * 60_000).toISOString(),
          updatedAt: new Date(Date.now() - 2 * 60_000).toISOString(),
        },
      ],
      summary: {
        totalTables: 1,
        vacantCount: 0,
        occupiedCount: 1,
        billingCount: 0,
        reservedCount: 0,
        pendingCallsCount: 1,
      },
    });
    const ackSpy = vi.spyOn(api, 'respondWaiterCall').mockResolvedValueOnce({
      waiterCall: {
        id: 'call-1',
        restaurantId: 'rest-123',
        tableId: 'tbl-1',
        tableNumber: 'Table 4',
        sectionName: 'Terrace',
        tableSessionId: 'sess-1',
        reason: 'water',
        note: 'Two glasses please',
        status: 'acknowledged',
        acknowledgedByUserId: 'usr-1',
        acknowledgedAt: new Date().toISOString(),
        resolvedAt: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    });
    const freeSpy = vi.spyOn(api, 'freeTableSession').mockResolvedValueOnce({
      closedSession: null,
      freed: true,
    });

    const orderingAuthContext = {
      ...mockAuthContext,
      user: { ...mockAuthContext.user, enabledModules: ['ordering' as const] },
      restaurant: { ...mockAuthContext.restaurant, enabledModules: ['ordering' as const] },
    };

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <AuthContext.Provider value={orderingAuthContext}>
          <BrowserRouter>
            <QrManagementScreen />
          </BrowserRouter>
        </AuthContext.Provider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Live Floor Occupancy')).toBeInTheDocument();
    });

    expect(screen.getByText('Diner Service Queue')).toBeInTheDocument();
    expect(screen.getByText('Occupied: 1')).toBeInTheDocument();
    expect(screen.getByText(/Two glasses please/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Acknowledge' }));
    await waitFor(() => {
      expect(ackSpy).toHaveBeenCalledWith('rest-123', 'call-1', 'acknowledge');
    });

    const floorButtons = screen.getAllByRole('button', { name: /Table 4/i });
    fireEvent.click(floorButtons[0]!);
    expect(screen.getByRole('button', { name: 'Free Table' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Free Table' }));

    await waitFor(() => {
      expect(freeSpy).toHaveBeenCalledWith('rest-123', 'tbl-1');
    });
  });
});
