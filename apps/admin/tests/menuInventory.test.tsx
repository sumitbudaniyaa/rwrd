import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { ToastProvider } from '@tiptable/ui';
import type { CategoryDTO, InventoryItemDTO, MenuItemDTO, PlanModuleKey } from '@tiptable/shared';
import { MenuManagementScreen } from '../src/screens/MenuManagementScreen.js';
import { InventoryManagementScreen } from '../src/screens/InventoryManagementScreen.js';
import { api } from '../src/services/api.js';
import { AuthContext } from '../src/context/AuthContext.js';

const restaurantId = '11111111-1111-1111-1111-111111111111';
const catId = '22222222-2222-2222-2222-222222222222';
const dishId = '33333333-3333-3333-3333-333333333333';
const invId = '44444444-4444-4444-4444-444444444444';

const mockCategory: CategoryDTO = {
  id: catId,
  restaurantId,
  name: 'Curries',
  description: 'House gravies',
  imageUrl: null,
  sortOrder: 0,
  isActive: true,
  itemCount: 1,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const mockInventoryItem: InventoryItemDTO = {
  id: invId,
  restaurantId,
  name: 'Malai Paneer',
  sku: 'ING-PAN-01',
  unit: 'kg',
  currentStock: 1.5,
  lowStockThreshold: 2,
  costPerUnitPaise: 32000,
  isActive: true,
  isLowStock: true,
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const mockMenuItem: MenuItemDTO = {
  id: dishId,
  restaurantId,
  categoryId: catId,
  name: 'Paneer Tikka Masala',
  description: 'Roasted cottage cheese',
  imageUrl: null,
  basePricePaise: 34000,
  dietaryType: 'veg',
  tags: ['bestseller'],
  prepTimeMinutes: 15,
  loyaltyPoints: 20,
  trackStock: false,
  stockQuantity: null,
  lowStockThreshold: 5,
  isAvailable: true,
  isFeatured: true,
  sortOrder: 0,
  modifierGroups: [],
  recipeIngredients: [],
  createdAt: '2026-12-01T00:00:00.000Z',
  updatedAt: '2026-12-01T00:00:00.000Z',
};

function renderWithAuth(
  ui: React.ReactElement,
  enabledModules: PlanModuleKey[] = ['tipping', 'reviews', 'ordering'],
) {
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
}

describe('Admin Menu & Inventory Screens (M8-T04)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Menu & Modifiers catalog, toggles dish availability, and opens Add Dish with modifier builders', async () => {
    vi.spyOn(api, 'getMenuCatalog').mockResolvedValue({
      categories: [mockCategory],
      items: [mockMenuItem],
    });
    vi.spyOn(api, 'getInventory').mockResolvedValue({
      items: [mockInventoryItem],
      summary: { totalItems: 1, lowStockCount: 1, outOfStockCount: 0 },
    });
    const toggleSpy = vi
      .spyOn(api, 'toggleMenuItemAvailability')
      .mockResolvedValue({ item: { ...mockMenuItem, isAvailable: false } });

    renderWithAuth(<MenuManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText('Paneer Tikka Masala')).toBeInTheDocument();
    });
    expect(screen.getByText('₹340')).toBeInTheDocument();

    const availSwitch = screen.getByLabelText('Toggle availability for Paneer Tikka Masala');
    fireEvent.click(availSwitch);

    await waitFor(() => {
      expect(toggleSpy).toHaveBeenCalledWith(restaurantId, dishId, false);
    });

    fireEvent.click(screen.getByRole('button', { name: /Add Dish/i }));
    expect(screen.getByText('Add New Dish')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /\+ Portion Sizes/i }));
    expect(screen.getByDisplayValue('Portion Size')).toBeInTheDocument();
  });

  it('renders Inventory ledger with low-stock alert and submits stock restock adjustment', async () => {
    vi.spyOn(api, 'getInventory').mockResolvedValue({
      items: [mockInventoryItem],
      summary: { totalItems: 1, lowStockCount: 1, outOfStockCount: 0 },
    });
    const adjustSpy = vi
      .spyOn(api, 'adjustInventoryStock')
      .mockResolvedValue({ item: { ...mockInventoryItem, currentStock: 6.5, isLowStock: false } });

    renderWithAuth(<InventoryManagementScreen />);

    await waitFor(() => {
      expect(screen.getByText('Malai Paneer')).toBeInTheDocument();
    });
    expect(screen.getByText('1.5 kg')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Adjust' }));
    expect(screen.getByText(/Adjust Stock · Malai Paneer/i)).toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('5'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: /Apply Adjustment/i }));

    await waitFor(() => {
      expect(adjustSpy).toHaveBeenCalledWith(restaurantId, invId, {
        delta: 5,
        reason: 'restock',
      });
    });
  });

  it('shows Ordering plan upgrade lock when enabledModules omits ordering', () => {
    renderWithAuth(<MenuManagementScreen />, ['tipping', 'reviews']);
    expect(screen.getByText('Complete Ordering Suite Required')).toBeInTheDocument();
  });
});
