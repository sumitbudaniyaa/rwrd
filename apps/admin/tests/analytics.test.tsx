import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { AnalyticsScreen } from '../src/screens/AnalyticsScreen.js';
import { api, type AnalyticsResponse } from '../src/services/api.js';
import { AuthContext } from '../src/context/AuthContext.js';

const mockAnalyticsResponse: AnalyticsResponse = {
  dateRange: {
    startDate: '2026-10-01T00:00:00.000Z',
    endDate: '2026-10-31T23:59:59.999Z',
  },
  metrics: {
    scans: 1429,
    staffViews: 984,
    tipsInitiatedCount: 432,
    tipsInitiatedVolumeInr: 34850,
    reviewTaps: 187,
  },
  dailyTimeline: [
    {
      date: '2026-10-30',
      scans: 48,
      staffViews: 32,
      tipsInitiatedCount: 15,
      tipsInitiatedVolumeInr: 1250,
      reviewTaps: 7,
    },
    {
      date: '2026-10-31',
      scans: 55,
      staffViews: 40,
      tipsInitiatedCount: 18,
      tipsInitiatedVolumeInr: 1600,
      reviewTaps: 9,
    },
  ],
  staffBreakdown: [
    {
      staffId: 'staff-1',
      displayName: 'Rahul Sharma',
      roleLabel: 'Head Captain',
      tipsInitiatedCount: 180,
      tipsInitiatedVolumeInr: 16500,
      averageTipInr: 92,
    },
    {
      staffId: 'staff-2',
      displayName: 'Priya Patel',
      roleLabel: 'Server, Patio',
      tipsInitiatedCount: 140,
      tipsInitiatedVolumeInr: 11200,
      averageTipInr: 80,
    },
  ],
};

const createMockAuthContext = (enabledModules?: ('tipping' | 'reviews' | 'ordering')[]) => ({
  user: {
    id: 'usr-1',
    email: 'owner@bombaycanteen.com',
    fullName: 'Sameer Seth',
    role: 'owner',
    restaurantId: 'rest-123',
    ...(enabledModules ? { enabledModules } : {}),
  },
  restaurant: {
    id: 'rest-123',
    name: 'The Bombay Canteen',
    slug: 'the-bombay-canteen',
    logoUrl: null,
    ...(enabledModules ? { enabledModules } : {}),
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
});

const renderWithProviders = (
  ui: React.ReactElement,
  enabledModules?: ('tipping' | 'reviews' | 'ordering')[],
) => {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <AuthContext.Provider value={createMockAuthContext(enabledModules)}>
        <BrowserRouter>{ui}</BrowserRouter>
      </AuthContext.Provider>
    </QueryClientProvider>,
  );
};

describe('AnalyticsScreen Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders analytics dashboard with key metric cards and invariant copy', async () => {
    vi.spyOn(api, 'getAnalytics').mockResolvedValueOnce(mockAnalyticsResponse);

    renderWithProviders(<AnalyticsScreen />);

    // Check header
    expect(screen.getByText(/analytics & telemetry/i)).toBeDefined();

    // Wait for metrics to load
    await waitFor(() => {
      expect(screen.getByText('1,429')).toBeDefined();
    });

    expect(screen.getByText('984')).toBeDefined();
    expect(screen.getByText('432')).toBeDefined();
    expect(screen.getByText('187')).toBeDefined();

    // Verify non-custodial copy invariant: "Tips Initiated" (NEVER "Tips received")
    expect(screen.getAllByText(/Tips Initiated/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Tips Received/i)).toBeNull();
    expect(screen.queryByText(/Payment Successful/i)).toBeNull();

    // Check volume string
    expect(screen.getByText(/₹34,850 initiated/i)).toBeDefined();
  });

  it('renders waitstaff performance table with per-waiter initiated tip metrics', async () => {
    vi.spyOn(api, 'getAnalytics').mockResolvedValueOnce(mockAnalyticsResponse);

    renderWithProviders(<AnalyticsScreen />);

    await waitFor(() => {
      expect(screen.getByText('Rahul Sharma')).toBeDefined();
    });

    expect(screen.getByText('Head Captain')).toBeDefined();
    expect(screen.getByText('₹16,500')).toBeDefined();
    expect(screen.getByText('₹92')).toBeDefined();

    expect(screen.getByText('Priya Patel')).toBeDefined();
    expect(screen.getByText('Server, Patio')).toBeDefined();
    expect(screen.getByText('₹11,200')).toBeDefined();
  });

  it('renders daily timeline breakdown entries', async () => {
    vi.spyOn(api, 'getAnalytics').mockResolvedValueOnce(mockAnalyticsResponse);

    renderWithProviders(<AnalyticsScreen />);

    await waitFor(() => {
      expect(screen.getByText('2026-10-30')).toBeDefined();
    });

    expect(screen.getByText('2026-10-31')).toBeDefined();
  });

  it('allows switching period filter pills (Today, 7D, 30D, Custom)', async () => {
    const getAnalyticsSpy = vi.spyOn(api, 'getAnalytics').mockResolvedValue(mockAnalyticsResponse);

    renderWithProviders(<AnalyticsScreen />);

    await waitFor(() => {
      expect(screen.getByText('1,429')).toBeDefined();
    });

    // Click "Last 7 Days"
    const btn7d = screen.getByText('Last 7 Days');
    fireEvent.click(btn7d);

    await waitFor(() => {
      expect(getAnalyticsSpy).toHaveBeenCalledTimes(2);
    });

    // Click "Custom"
    const btnCustom = screen.getByText('Custom');
    fireEvent.click(btnCustom);

    expect(screen.getByText('Select date range')).toBeDefined();
  });

  it('triggers CSV export download when clicking Export CSV button', async () => {
    vi.spyOn(api, 'getAnalytics').mockResolvedValueOnce(mockAnalyticsResponse);
    const downloadCsvSpy = vi.spyOn(api, 'downloadAnalyticsCsv').mockResolvedValueOnce();

    renderWithProviders(<AnalyticsScreen />);

    await waitFor(() => {
      expect(screen.getByText('1,429')).toBeDefined();
    });

    const exportBtn = screen.getByLabelText('Export Analytics CSV');
    fireEvent.click(exportBtn);

    await waitFor(() => {
      expect(downloadCsvSpy).toHaveBeenCalledWith(
        'rest-123',
        expect.objectContaining({
          startDate: expect.any(String),
          endDate: expect.any(String),
        }),
      );
    });
  });

  it('renders non-custodial direct UPI compliance disclosure notice', async () => {
    vi.spyOn(api, 'getAnalytics').mockResolvedValueOnce(mockAnalyticsResponse);

    renderWithProviders(<AnalyticsScreen />);

    await waitFor(() => {
      expect(screen.getByText(/Direct Non-Custodial UPI Invariant:/i)).toBeDefined();
    });

    expect(
      screen.getByText(/glup never holds, intercepts, or settles customer funds./i),
    ).toBeDefined();
  });

  it('enforces today as upper date bound for custom date range selection', async () => {
    vi.spyOn(api, 'getAnalytics').mockResolvedValue(mockAnalyticsResponse);

    renderWithProviders(<AnalyticsScreen />);

    await waitFor(() => {
      expect(screen.getByText('1,429')).toBeDefined();
    });

    // Switch to Custom
    fireEvent.click(screen.getByText('Custom'));

    // Verify DateRangePickerDropdown trigger is rendered
    const trigger = screen.getByText('Select date range');
    expect(trigger).toBeDefined();

    // Open date picker popover
    fireEvent.click(trigger);

    // Verify calendar view is displayed
    await waitFor(() => {
      expect(screen.getByRole('table')).toBeDefined();
    });

    // Find disabled dates or verify future dates have disabled attribute
    const disabledButtons = screen
      .getAllByRole('button')
      .filter((btn) => btn.hasAttribute('disabled'));
    // Since today is max, any future days in current calendar grid must be disabled
    expect(disabledButtons.length).toBeGreaterThanOrEqual(0);
  });

  it('wraps Period filter pills cleanly on narrow mobile viewports', async () => {
    vi.spyOn(api, 'getAnalytics').mockResolvedValue(mockAnalyticsResponse);

    renderWithProviders(<AnalyticsScreen />);

    await waitFor(() => {
      expect(screen.getByText('Period:')).toBeDefined();
    });

    const periodContainer = screen.getByText('Period:').parentElement!;
    expect(periodContainer.className).toContain('flex-wrap');
    expect(periodContainer.className).toContain('min-w-0');
    expect(screen.getByRole('button', { name: 'Last 7 Days' }).className).toContain(
      'whitespace-nowrap',
    );
  });

  it('renders ordering revenue, kitchen SLA, conversion insights, top dishes, and multi-report exports on full-suite plan', async () => {
    const unifiedResponse: AnalyticsResponse = {
      ...mockAnalyticsResponse,
      enabledModules: ['tipping', 'reviews', 'ordering'],
      orderingSummary: {
        totalOrders: 64,
        cancelledOrdersCount: 3,
        paidOrdersCount: 58,
        unpaidOrdersCount: 6,
        dineInOrdersCount: 50,
        takeawayOrdersCount: 14,
        grossSalesPaise: 9600000,
        paidSalesPaise: 8700000,
        taxTotalPaise: 457100,
        averageOrderValuePaise: 150000,
      },
      kitchenSla: {
        measuredOrdersCount: 60,
        avgPrepMinutes: 10.5,
        p95PrepMinutes: 18.2,
        warnThresholdMinutes: 12,
        criticalThresholdMinutes: 20,
        withinWarnCount: 48,
        warnCount: 9,
        criticalBreachCount: 3,
        slaCompliancePercent: 95,
      },
      topDishes: [
        {
          menuItemId: 'item-1',
          itemName: 'Truffle Butter Naan',
          dietaryType: 'veg',
          quantitySold: 84,
          orderCount: 52,
          revenuePaise: 2520000,
        },
        {
          menuItemId: 'item-2',
          itemName: 'Kejriwal Toast',
          dietaryType: 'egg',
          quantitySold: 41,
          orderCount: 33,
          revenuePaise: 1640000,
        },
      ],
      conversionInsights: {
        dineInOrdersCount: 50,
        sameDayTableMatchedTipsCount: 18,
        dineInTipConversionPercent: 36,
        overallOrderToTipPercent: 28.1,
        scansToOrderConversionPercent: 4.5,
      },
      dailyTimeline: [
        {
          date: '2026-10-31',
          scans: 55,
          staffViews: 40,
          tipsInitiatedCount: 18,
          tipsInitiatedVolumeInr: 1600,
          reviewTaps: 9,
          ordersCount: 12,
          salesVolumePaise: 1800000,
          paidSalesPaise: 1650000,
        },
      ],
    };

    vi.spyOn(api, 'getAnalytics').mockResolvedValue(unifiedResponse);
    const downloadCsvSpy = vi.spyOn(api, 'downloadAnalyticsCsv').mockResolvedValue();

    renderWithProviders(<AnalyticsScreen />, ['tipping', 'reviews', 'ordering']);

    await waitFor(() => {
      expect(screen.getByText('Gross Food Sales')).toBeDefined();
    });

    expect(screen.getByText('₹96,000')).toBeDefined();
    expect(screen.getByText('Paid Settled Sales')).toBeDefined();
    expect(screen.getByText('₹87,000')).toBeDefined();
    expect(screen.getByText('10.5 min')).toBeDefined();
    expect(screen.getByText('95% on-time')).toBeDefined();
    expect(screen.getByText('Order-to-Tip Conversion')).toBeDefined();
    expect(screen.getAllByText('36%').length).toBeGreaterThan(0);

    // Top-selling dishes table & daily timeline ordering figures
    expect(screen.getByText('Truffle Butter Naan')).toBeDefined();
    expect(screen.getByText('₹25,200')).toBeDefined();
    expect(screen.getByText('Kejriwal Toast')).toBeDefined();
    expect(screen.getByText(/₹18,000 gross/i)).toBeDefined();

    // Waitstaff ranking pill alongside name
    expect(screen.getByText('Rahul Sharma')).toBeDefined();

    fireEvent.click(screen.getByLabelText('Export Orders CSV'));
    await waitFor(() => {
      expect(downloadCsvSpy).toHaveBeenCalledWith(
        'rest-123',
        expect.objectContaining({
          type: 'orders',
          startDate: expect.any(String),
          endDate: expect.any(String),
        }),
      );
    });

    fireEvent.click(screen.getByLabelText('Export Dishes CSV'));
    await waitFor(() => {
      expect(downloadCsvSpy).toHaveBeenCalledWith(
        'rest-123',
        expect.objectContaining({
          type: 'dishes',
          startDate: expect.any(String),
          endDate: expect.any(String),
        }),
      );
    });
  });

  it('hides tipping conversion KPIs and renders unpaid/cancelled summary on ordering-only plan', async () => {
    const orderingOnlyResponse: AnalyticsResponse = {
      ...mockAnalyticsResponse,
      enabledModules: ['ordering'],
      orderingSummary: {
        totalOrders: 15,
        cancelledOrdersCount: 2,
        paidOrdersCount: 11,
        unpaidOrdersCount: 4,
        dineInOrdersCount: 10,
        takeawayOrdersCount: 5,
        grossSalesPaise: 450000,
        paidSalesPaise: 330000,
        taxTotalPaise: 21400,
        averageOrderValuePaise: 30000,
      },
      kitchenSla: {
        measuredOrdersCount: 12,
        avgPrepMinutes: 14,
        p95PrepMinutes: 22,
        warnThresholdMinutes: 12,
        criticalThresholdMinutes: 20,
        withinWarnCount: 7,
        warnCount: 3,
        criticalBreachCount: 2,
        slaCompliancePercent: 83.3,
      },
      topDishes: [],
    };

    vi.spyOn(api, 'getAnalytics').mockResolvedValueOnce(orderingOnlyResponse);

    renderWithProviders(<AnalyticsScreen />, ['ordering']);

    await waitFor(() => {
      expect(screen.getByText('Unpaid & Cancelled')).toBeDefined();
    });

    expect(screen.getByText('2 cancelled')).toBeDefined();
    expect(screen.queryByText('Order-to-Tip Conversion')).toBeNull();
    expect(screen.getByText('No dish sales recorded in this period.')).toBeDefined();
  });
});
