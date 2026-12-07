import { test, expect } from '@playwright/test';

test.describe('Restaurant Admin Console & Multi-Branch Flow (Desktop 1280px)', () => {
  test.use({
    viewport: { width: 1280, height: 800 },
  });

  const branchAId = '11111111-1111-4111-8111-111111111111';
  const branchBId = '22222222-2222-4222-8222-222222222222';
  const groupId = '10000000-0000-4000-8000-000000000001';

  const branchARestaurant = {
    id: branchAId,
    name: 'Bombay Canteen — Lower Parel',
    slug: 'bombay-canteen-lower-parel',
    logoUrl: null,
    googleReviewUrl: 'https://g.page/r/bombay-lp',
    tipPresets: [20, 50, 100, 200],
    minTipInr: 10,
    maxTipInr: 5000,
    tippingEnabled: true,
    reviewsEnabled: true,
    adminLayout: 'pill',
    hasActivePlan: true,
    enabledModules: ['tipping', 'reviews', 'ordering'],
    subscriptionStatus: 'active',
    inGracePeriod: false,
    currentPeriodEnd: '2027-01-01T00:00:00.000Z',
    gracePeriodEndsAt: null,
    lastPlanId: null,
  };

  const branchBRestaurant = {
    ...branchARestaurant,
    id: branchBId,
    name: 'Bombay Canteen — Bandra',
    slug: 'bombay-canteen-bandra',
    googleReviewUrl: 'https://g.page/r/bombay-bandra',
  };

  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });

    await page.route('**/socket.io/**', (route) => route.abort());
    await page.route('**/api/v1/admin/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({}),
      });
    });

    let currentRestaurant = branchARestaurant;
    const branchAStaff = [
      {
        id: 'staff-1',
        restaurantId: branchAId,
        displayName: 'Rahul Sharma',
        roleLabel: 'Head Captain',
        maskedVpa: 'r***l@okaxis',
        photoUrl: null,
        isActive: true,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'staff-2',
        restaurantId: branchAId,
        displayName: 'Anita Desai',
        roleLabel: 'Server',
        maskedVpa: 'a***a@ybl',
        photoUrl: null,
        isActive: true,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    ];

    await page.route('**/api/v1/admin/auth/refresh', async (route) => {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          type: 'https://glup.in/errors/unauthorized',
          title: 'Unauthorized',
          status: 401,
          detail: 'No active session cookie',
          code: 'UNAUTHORIZED',
        }),
      });
    });

    await page.route('**/api/v1/admin/auth/login', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'x-csrf-token': 'e2e-admin-csrf-token' },
        body: JSON.stringify({
          mfaRequired: false,
          accessToken: 'mock-admin-jwt-branch-a',
          expiresInSeconds: 900,
          user: {
            id: 'aaaa1111-1111-4111-8111-111111111111',
            email: 'owner@bombaycanteen.in',
            fullName: 'Sameer Seth',
            role: 'owner',
            hasActivePlan: true,
            enabledModules: ['tipping', 'reviews', 'ordering'],
          },
          restaurant: currentRestaurant,
        }),
      });
    });

    await page.route('**/api/v1/admin/auth/me', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: {
            id: 'aaaa1111-1111-4111-8111-111111111111',
            email: 'owner@bombaycanteen.in',
            fullName: 'Sameer Seth',
            role: 'owner',
            hasActivePlan: true,
            enabledModules: ['tipping', 'reviews', 'ordering'],
          },
          restaurant: currentRestaurant,
        }),
      });
    });

    await page.route('**/api/v1/admin/auth/branches', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          group: { id: groupId, name: 'Hunger Inc Hospitality', slug: 'hunger-inc' },
          currentRestaurantId: currentRestaurant.id,
          branches: [
            {
              restaurantId: branchAId,
              name: branchARestaurant.name,
              slug: branchARestaurant.slug,
              logoUrl: null,
              adminLayout: 'pill',
              isActive: true,
              isSuspended: false,
              role: 'owner',
              hasActivePlan: true,
              subscriptionStatus: 'active',
              enabledModules: ['tipping', 'reviews', 'ordering'],
              isCurrent: currentRestaurant.id === branchAId,
              isHomeBranch: true,
            },
            {
              restaurantId: branchBId,
              name: branchBRestaurant.name,
              slug: branchBRestaurant.slug,
              logoUrl: null,
              adminLayout: 'pill',
              isActive: true,
              isSuspended: false,
              role: 'owner',
              hasActivePlan: true,
              subscriptionStatus: 'active',
              enabledModules: ['tipping', 'reviews', 'ordering'],
              isCurrent: currentRestaurant.id === branchBId,
              isHomeBranch: false,
            },
          ],
        }),
      });
    });

    await page.route('**/api/v1/admin/auth/switch-branch', async (route) => {
      const body = JSON.parse(route.request().postData() || '{}') as {
        targetRestaurantId?: string;
      };
      currentRestaurant =
        body.targetRestaurantId === branchBId ? branchBRestaurant : branchARestaurant;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          accessToken: `mock-admin-jwt-${currentRestaurant.id}`,
          expiresInSeconds: 900,
          switchedFromRestaurantId: branchAId,
          switchedToRestaurantId: currentRestaurant.id,
          user: {
            id: 'aaaa1111-1111-4111-8111-111111111111',
            email: 'owner@bombaycanteen.in',
            fullName: 'Sameer Seth',
            role: 'owner',
            hasActivePlan: true,
            enabledModules: ['tipping', 'reviews', 'ordering'],
          },
          restaurant: currentRestaurant,
        }),
      });
    });

    await page.route('**/api/v1/admin/restaurants/*/staff*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ staff: branchAStaff }),
      });
    });

    await page.route('**/api/v1/admin/restaurants/*/tables*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tables: [
            {
              id: 'table-1',
              tableNumber: 'Table 1',
              sectionName: 'Patio',
              seats: 4,
              isActive: true,
              qrToken: 'tok_table_1',
              effectiveStatus: 'free',
            },
          ],
          rootQr: {
            token: 'root_tok_1',
            isActive: true,
            url: 'http://localhost:3000/t/root_tok_1',
          },
        }),
      });
    });

    await page.route('**/api/v1/admin/restaurants/*/analytics*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          dateRange: {
            startDate: '2026-11-08',
            endDate: '2026-12-07',
          },
          enabledModules: ['tipping', 'reviews', 'ordering'],
          metrics: {
            scans: 482,
            staffViews: 240,
            tipsInitiatedCount: 114,
            tipsInitiatedVolumeInr: 9690,
            reviewTaps: 64,
          },
          dailyTimeline: [],
          staffBreakdown: [
            {
              staffId: 'staff-1',
              displayName: 'Rahul Sharma',
              roleLabel: 'Head Captain',
              tipsInitiatedCount: 68,
              tipsInitiatedVolumeInr: 5780,
              averageTipInr: 85,
            },
          ],
        }),
      });
    });

    await page.route('**/api/v1/admin/restaurants/*/orders*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          orders: [],
          countsByStatus: {
            pending: 0,
            confirmed: 0,
            preparing: 0,
            ready: 0,
            served: 0,
            cancelled: 0,
          },
        }),
      });
    });

    await page.route('**/api/v1/admin/restaurants/*/menu*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ categories: [], items: [] }),
      });
    });

    await page.route('**/api/v1/admin/restaurants/*/inventory*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ items: [] }),
      });
    });

    await page.route('**/api/v1/admin/restaurants/*/floor*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tables: [],
          waiterCalls: [],
          summary: {
            totalTables: 1,
            vacantCount: 1,
            occupiedCount: 0,
            billingCount: 0,
            reservedCount: 0,
            pendingWaiterCallsCount: 0,
          },
        }),
      });
    });
  });

  test('owner signs in, switches outlet branch, and navigates staff and analytics views', async ({
    page,
  }) => {
    await page.goto('http://localhost:4101/login');

    await expect(page.getByRole('heading', { name: /welcome back/i })).toBeVisible();
    await page.getByLabel('Email').fill('owner@bombaycanteen.in');
    await page.locator('#password').fill('SecurePassword123!');
    await page.getByRole('button', { name: 'Sign In' }).click();

    // Lands in authenticated shell with BranchSwitcher showing current outlet
    const switcherBtn = page.getByRole('button', { name: 'Switch branch outlet' });
    await expect(switcherBtn).toBeVisible();
    await expect(switcherBtn).toContainText('Bombay Canteen — Lower Parel');

    // Open switcher and switch to sibling Bandra outlet
    await switcherBtn.click();
    await expect(page.getByText('Hunger Inc Hospitality')).toBeVisible();
    await page.getByRole('option', { name: /Bombay Canteen — Bandra/i }).click();
    await expect(switcherBtn).toContainText('Bombay Canteen — Bandra');

    // Navigate via SPA controls to Staff and Analytics
    await page.getByRole('button', { name: 'Manage Staff' }).first().click();
    await expect(page.getByRole('heading', { name: /staff management/i })).toBeVisible();
    await expect(page.getByText('Rahul Sharma')).toBeVisible();
    await expect(page.getByText('r***l@okaxis')).toBeVisible();

    await page.getByText('Menu', { exact: true }).last().click();
    await page.getByRole('button', { name: 'Analytics' }).click();
    await expect(page.getByRole('heading', { name: /analytics & telemetry/i })).toBeVisible();
    await expect(page.getByText('482')).toBeVisible();
  });
});
