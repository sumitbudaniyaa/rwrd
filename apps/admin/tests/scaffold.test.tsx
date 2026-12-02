import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { App } from '../src/App.js';
import { api } from '../src/services/api.js';

describe('Admin App Scaffolding & Minimal Design System', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(api, 'refresh').mockResolvedValue({
      accessToken: 'valid.admin.jwt',
      expiresInSeconds: 900,
    });
    vi.spyOn(api, 'getMe').mockResolvedValue({
      user: {
        id: 'usr-1',
        email: 'owner@bombaycanteen.com',
        fullName: 'Sarah Miller',
        role: 'owner',
      },
      restaurant: {
        id: 'rest-1',
        name: 'The Bombay Canteen',
        slug: 'the-bombay-canteen',
      },
    });
    vi.spyOn(api, 'getStaffList').mockResolvedValue({ staff: [] });
    vi.spyOn(api, 'getRestaurantSettings').mockResolvedValue({
      restaurant: {
        id: 'rest-1',
        name: 'The Bombay Canteen',
        slug: 'the-bombay-canteen',
        logoUrl: null,
        googleReviewUrl: 'https://maps.app.goo.gl/bombaycanteen',
        tipPresets: [20, 50, 100, 200],
        minTipInr: 10,
        maxTipInr: 5000,
        isActive: true,
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    });
    vi.spyOn(api, 'getQrList').mockResolvedValue({
      restaurant: {
        id: 'rest-1',
        name: 'The Bombay Canteen',
        slug: 'the-bombay-canteen',
        logoUrl: null,
      },
      tokens: [],
    });
    vi.spyOn(api, 'getAnalytics').mockResolvedValue({
      dateRange: { startDate: '2026-11-01', endDate: '2026-11-07' },
      metrics: {
        scans: 1429,
        staffViews: 984,
        tipsInitiatedCount: 432,
        tipsInitiatedVolumeInr: 34850,
        reviewTaps: 187,
      },
      dailyTimeline: [],
      staffBreakdown: [],
    });
  });

  it('renders admin shell with sidebar navigation, tenant pill, and metrics overview', async () => {
    window.history.pushState({}, 'Admin Overview', '/admin');

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('glup')).toBeInTheDocument();
    });

    // Brand and header
    expect(screen.getAllByText('Admin').length).toBeGreaterThanOrEqual(1);

    // Navigation items
    expect(screen.getByText('Overview')).toBeInTheDocument();
    expect(screen.getByText('Staff Roster')).toBeInTheDocument();
    expect(screen.getByText('QR Management')).toBeInTheDocument();
    expect(screen.getByText('Analytics')).toBeInTheDocument();
    expect(screen.getByText('Settings')).toBeInTheDocument();
    expect(screen.getByText('Audit Log')).toBeInTheDocument();
    expect(screen.getByText('Log Out')).toBeInTheDocument();

    // Invariant check: metrics must label tips as initiated, never received
    expect(screen.getByText('Tips Initiated')).toBeInTheDocument();
    expect(screen.getByText(/recent tips initiated/i)).toBeInTheDocument();
    expect(screen.queryByText(/tips received/i)).toBeNull();
  });

  it('navigates cleanly between admin tabs', async () => {
    window.history.pushState({}, 'Admin Overview', '/admin');

    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Staff Roster')).toBeInTheDocument();
    });

    // Click Staff Roster
    const staffTab = screen.getByText('Staff Roster');
    fireEvent.click(staffTab);

    expect(screen.getByText(/staff management/i)).toBeInTheDocument();
    expect(screen.getByText(/Manage your waitstaff roster/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Add Team Member/i).length).toBeGreaterThanOrEqual(1);

    // Click Settings
    const settingsTab = screen.getByText('Settings');
    fireEvent.click(settingsTab);

    await waitFor(() => {
      expect(screen.getByText(/restaurant settings/i)).toBeInTheDocument();
    });
  });

  it('switches admin shell to sidebar layout when restaurant adminLayout is set to sidebar', async () => {
    vi.spyOn(api, 'getMe').mockResolvedValueOnce({
      user: {
        id: 'usr-1',
        email: 'owner@bombaycanteen.com',
        fullName: 'Sarah Miller',
        role: 'owner',
      },
      restaurant: {
        id: 'rest-1',
        name: 'The Bombay Canteen',
        slug: 'the-bombay-canteen',
        adminLayout: 'sidebar',
      },
    });

    window.history.pushState({}, 'Admin Overview', '/admin');

    render(<App />);

    await waitFor(() => {
      expect(screen.getByLabelText('Admin sidebar navigation')).toBeInTheDocument();
    });

    const sidebarAside = screen.getByLabelText('Admin sidebar navigation');
    const sidebarLinks = screen.getByLabelText('Admin sidebar links');
    expect(sidebarLinks).toBeInTheDocument();
    expect(sidebarLinks).not.toHaveClass('border-[#FFE862]');
    expect(screen.queryByText('Venue')).not.toBeInTheDocument();
    // Log Out is rendered at the bottom outside Admin sidebar links with transparent default styling
    expect(within(sidebarLinks).queryByRole('button', { name: /Log Out/i })).toBeNull();
    const logoutBtn = within(sidebarAside).getByRole('button', { name: /Log Out/i });
    expect(logoutBtn).toBeInTheDocument();
    expect(logoutBtn).toHaveClass('bg-transparent');
    expect(logoutBtn.parentElement).not.toHaveClass('bg-[#242424]');

    const layoutShell = document.querySelector('[data-admin-layout="sidebar"]');
    expect(layoutShell).not.toBeNull();

    const qrButton = screen.getByRole('button', { name: /QR Management/i });
    fireEvent.click(qrButton);

    await waitFor(() => {
      expect(screen.getByText(/table & QR management/i)).toBeInTheDocument();
    });

    // Active sidebar item matches the opened Menu Pill dark + #FFE862 text aesthetic
    expect(qrButton).toHaveAttribute('aria-current', 'page');
    expect(qrButton).not.toHaveClass('bg-[#FFE862]');
    expect(within(qrButton).getByText('QR Management')).toHaveClass('text-[#FFE862]');

    // Verify mobile sidebar opens with beUI motion Drawer (dialog + portal backdrop)
    const openMenuBtn = screen.getByRole('button', { name: /Open navigation menu/i });
    fireEvent.click(openMenuBtn);
    const mobileDrawer = screen.getByRole('dialog', { name: 'Mobile admin navigation' });
    expect(mobileDrawer).toHaveAttribute('aria-modal', 'true');
    expect(mobileDrawer).not.toHaveAttribute('aria-hidden', 'true');
    expect(openMenuBtn).toHaveAttribute('aria-expanded', 'true');
    expect(document.body.style.overflow).toBe('hidden');

    // Verify sidebar interactive controls & mobile backdrop expose cursor-pointer
    expect(qrButton).toHaveClass('cursor-pointer');
    expect(logoutBtn).toHaveClass('cursor-pointer');
    const backdrop = screen.getByRole('button', { name: 'Close navigation backdrop' });
    expect(backdrop).toHaveClass('cursor-pointer');

    // Dismiss via backdrop click — exit gate marks dialog aria-hidden immediately, then unmounts
    fireEvent.click(backdrop);
    expect(openMenuBtn).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Mobile admin navigation' })).toBeNull();
    });
    expect(document.body.style.overflow).toBe('');

    // Re-open and dismiss with Escape key via beUI focus-trap overlay layer
    fireEvent.click(openMenuBtn);
    expect(screen.getByRole('dialog', { name: 'Mobile admin navigation' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(openMenuBtn).toHaveAttribute('aria-expanded', 'false');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Mobile admin navigation' })).toBeNull();
    });
  });

  it('defines global pointer cursor and disabled not-allowed rules in Admin CSS base layer', () => {
    const css = readFileSync(resolve(__dirname, '../src/styles/index.css'), 'utf8');
    expect(css).toContain('a[href],');
    expect(css).toContain('button:not(:disabled),');
    expect(css).toContain('select:not(:disabled),');
    expect(css).toContain("input[type='checkbox']:not(:disabled),");
    expect(css).toContain("input[type='radio']:not(:disabled),");
    expect(css).toContain("input[type='file']:not(:disabled)");
    expect(css).toContain('cursor: pointer;');
    expect(css).toContain('button:disabled,');
    expect(css).toContain("[aria-disabled='true']");
    expect(css).toContain('cursor: not-allowed;');
  });

  it('hides Staff Roster nav item when restaurant plan does not include tipping', async () => {
    vi.spyOn(api, 'getMe').mockResolvedValueOnce({
      user: {
        id: 'usr-1',
        email: 'owner@orderonly.in',
        fullName: 'Vikram Rao',
        role: 'owner',
        hasActivePlan: true,
        enabledModules: ['ordering'],
      },
      restaurant: {
        id: 'rest-1',
        name: 'Order Only Kitchen',
        slug: 'order-only-kitchen',
        adminLayout: 'sidebar',
        enabledModules: ['ordering'],
      },
    });

    window.history.pushState({}, 'Admin Overview', '/admin');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('QR Management')).toBeInTheDocument();
    });

    expect(screen.queryByText('Staff Roster')).not.toBeInTheDocument();
    expect(screen.getByText('Menu')).toBeInTheDocument();
    expect(screen.getByText('Inventory')).toBeInTheDocument();
  });

  it('hides Menu and Inventory nav items when plan excludes ordering', async () => {
    vi.spyOn(api, 'getMe').mockResolvedValueOnce({
      user: {
        id: 'usr-1',
        email: 'owner@tiponly.in',
        fullName: 'Meera Tip',
        role: 'owner',
        hasActivePlan: true,
        enabledModules: ['tipping', 'reviews'],
      },
      restaurant: {
        id: 'rest-1',
        name: 'Tip Only Cafe',
        slug: 'tip-only-cafe',
        adminLayout: 'sidebar',
        enabledModules: ['tipping', 'reviews'],
      },
    });

    window.history.pushState({}, 'Admin Overview', '/admin');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Staff Roster')).toBeInTheDocument();
    });

    expect(screen.queryByText('Menu')).not.toBeInTheDocument();
    expect(screen.queryByText('Inventory')).not.toBeInTheDocument();
  });

  it('hides Team & Access and Audit Log for manager role and restricts waiter from Admin Console', async () => {
    vi.spyOn(api, 'getMe').mockResolvedValueOnce({
      user: {
        id: 'usr-mgr-1',
        email: 'manager@bistro.in',
        fullName: 'Rohan Manager',
        role: 'manager',
        hasActivePlan: true,
        enabledModules: ['tipping', 'ordering'],
      },
      restaurant: {
        id: 'rest-1',
        name: 'Bistro',
        slug: 'bistro',
        adminLayout: 'sidebar',
        enabledModules: ['tipping', 'ordering'],
      },
    });

    window.history.pushState({}, 'Admin Overview', '/admin');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('QR Management')).toBeInTheDocument();
    });

    expect(screen.queryByText('Team & Access')).not.toBeInTheDocument();
    expect(screen.queryByText('Audit Log')).not.toBeInTheDocument();

    vi.spyOn(api, 'getMe').mockResolvedValueOnce({
      user: {
        id: 'usr-waiter-1',
        email: null,
        staffCode: 'w-01',
        fullName: 'Arjun Captain',
        role: 'waiter',
        hasActivePlan: true,
        enabledModules: ['ordering'],
      },
      restaurant: {
        id: 'rest-1',
        name: 'Bistro',
        slug: 'bistro',
        enabledModules: ['ordering'],
      },
    });

    window.history.pushState({}, 'Admin Overview', '/admin');
    render(<App />);

    await waitFor(() => {
      expect(screen.getByText('Admin Console Access Restricted')).toBeInTheDocument();
    });
  });
});
