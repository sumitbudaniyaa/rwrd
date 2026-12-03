import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { ToastProvider } from '@tiptable/ui';
import { TeamManagementScreen } from '../src/screens/TeamManagementScreen.js';
import { api } from '../src/services/api.js';
import { AuthContext } from '../src/context/AuthContext.js';
import type { RestaurantUserDTO } from '@tiptable/shared';

const mockUsers: RestaurantUserDTO[] = [
  {
    id: 'usr-admin-1',
    restaurantId: 'rest-123',
    fullName: 'Sameer Seth',
    email: 'owner@bombaycanteen.com',
    staffCode: null,
    role: 'admin',
    isActive: true,
    hasPin: false,
    hasPassword: true,
    totpEnabled: true,
    lastLoginAt: null,
    createdAt: '2026-11-01T00:00:00Z',
    updatedAt: '2026-11-01T00:00:00Z',
  },
  {
    id: 'usr-waiter-1',
    restaurantId: 'rest-123',
    fullName: 'Ramesh Captain',
    email: null,
    staffCode: 'w-01',
    role: 'waiter',
    isActive: true,
    hasPin: true,
    hasPassword: false,
    totpEnabled: false,
    lastLoginAt: null,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
  },
];

const renderWithProviders = (ui: React.ReactElement) => {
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
      role: 'admin',
      restaurantId: 'rest-123',
      hasActivePlan: true,
      enabledModules: ['tipping', 'ordering'] as ('tipping' | 'ordering')[],
    },
    restaurant: {
      id: 'rest-123',
      name: 'The Bombay Canteen',
      slug: 'bombay-canteen',
      enabledModules: ['tipping', 'ordering'] as ('tipping' | 'ordering')[],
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

  return render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider position="bottom-right">
        <AuthContext.Provider value={authValue}>
          <BrowserRouter>{ui}</BrowserRouter>
        </AuthContext.Provider>
      </ToastProvider>
    </QueryClientProvider>,
  );
};

describe('TeamManagementScreen (M8-T03)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders team accounts with role filters and PIN/Password badges', async () => {
    vi.spyOn(api, 'getTeamUsers').mockResolvedValueOnce({ users: mockUsers });

    renderWithProviders(<TeamManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText('Sameer Seth')).toBeInTheDocument();
      expect(screen.getByText('Ramesh Captain')).toBeInTheDocument();
    });

    expect(screen.getByText('Code: w-01')).toBeInTheDocument();
    expect(screen.getByText('PIN Enabled')).toBeInTheDocument();
    expect(screen.getByText('You')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Waiter$/i }));
    expect(screen.queryByText('Sameer Seth')).not.toBeInTheDocument();
    expect(screen.getByText('Ramesh Captain')).toBeInTheDocument();
  });

  it('allows creating a new Kitchen KDS account with staffCode and PIN', async () => {
    vi.spyOn(api, 'getTeamUsers').mockResolvedValue({ users: mockUsers });
    const createSpy = vi.spyOn(api, 'createTeamUser').mockResolvedValueOnce({
      user: {
        ...mockUsers[1]!,
        id: 'usr-kitchen-1',
        fullName: 'Vikram Line Chef',
        staffCode: 'kds-01',
        role: 'kitchen',
      },
    });

    renderWithProviders(<TeamManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText('Sameer Seth')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Add Portal Account/i }));

    fireEvent.change(screen.getByLabelText(/Full Name/i), {
      target: { value: 'Vikram Line Chef' },
    });
    fireEvent.change(screen.getByLabelText(/Access Role/i), {
      target: { value: 'kitchen' },
    });
    fireEvent.change(screen.getByLabelText(/Staff Login Code/i), {
      target: { value: 'kds-01' },
    });
    fireEvent.change(screen.getByLabelText(/Shift PIN/i), {
      target: { value: '7744' },
    });

    fireEvent.click(screen.getByRole('button', { name: /Create Account/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith('rest-123', {
        fullName: 'Vikram Line Chef',
        role: 'kitchen',
        staffCode: 'kds-01',
        pin: '7744',
      });
    });
  });

  it('allows disabling and removing a secondary team user', async () => {
    vi.spyOn(api, 'getTeamUsers').mockResolvedValue({ users: mockUsers });
    const updateSpy = vi.spyOn(api, 'updateTeamUser').mockResolvedValueOnce({
      user: { ...mockUsers[1]!, isActive: false },
    });
    const deleteSpy = vi
      .spyOn(api, 'deleteTeamUser')
      .mockResolvedValueOnce({ message: 'Removed', userId: 'usr-waiter-1' });

    renderWithProviders(<TeamManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText('Ramesh Captain')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /^Disable$/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('rest-123', 'usr-waiter-1', { isActive: false });
    });

    fireEvent.click(screen.getByRole('button', { name: /Remove Ramesh Captain/i }));
    await waitFor(() => {
      expect(screen.getByText(/Remove Ramesh Captain\?/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirm Remove/i }));
    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('rest-123', 'usr-waiter-1');
    });
  });

  it('renders Waitstaff & Kitchen access summary cards and rotates Shift PIN cleanly', async () => {
    vi.spyOn(api, 'getTeamUsers').mockResolvedValue({ users: mockUsers });
    const resetPinSpy = vi.spyOn(api, 'updateTeamUser').mockResolvedValueOnce({
      user: { ...mockUsers[1]!, hasPin: true },
    });

    renderWithProviders(<TeamManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText('Ramesh Captain')).toBeInTheDocument();
      expect(
        screen.getByLabelText('Waitstaff and kitchen portal access controls'),
      ).toBeInTheDocument();
    });

    expect(screen.getByText('Waitstaff Floor Access')).toBeInTheDocument();
    expect(screen.getByText('Kitchen Display Access')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open Waiter Portal/i })).toHaveAttribute(
      'href',
      'http://localhost:3004',
    );
    expect(screen.getByRole('link', { name: /Open Kitchen KDS/i })).toHaveAttribute(
      'href',
      'http://localhost:3005',
    );

    fireEvent.click(screen.getByRole('button', { name: /Reset PIN for Ramesh Captain/i }));
    await waitFor(() => {
      expect(
        screen.getByRole('dialog', { name: /Reset Shift PIN for Ramesh Captain/i }),
      ).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText(/New 4–6 Digit Shift PIN/i), {
      target: { value: '5912' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save New PIN/i }));

    await waitFor(() => {
      expect(resetPinSpy).toHaveBeenCalledWith('rest-123', 'usr-waiter-1', { pin: '5912' });
    });
  });
});
