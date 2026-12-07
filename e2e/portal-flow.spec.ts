import { test, expect } from '@playwright/test';

test.describe('Portal Platform Operations & Multi-Branch Group Linking Flow (Desktop 1280px)', () => {
  test.use({
    viewport: { width: 1280, height: 800 },
  });

  const tenantRestaurantId = '11111111-1111-4111-8111-111111111111';
  const siblingRestaurantId = '22222222-2222-4222-8222-222222222222';
  const groupId = '10000000-0000-4000-8000-000000000001';

  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });

    await page.route('**/api/v1/portal/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({}),
      });
    });

    await page.route('**/api/v1/portal/auth/refresh', async (route) => {
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({
          type: 'https://glup.in/errors/unauthorized',
          title: 'Unauthorized',
          status: 401,
          detail: 'No portal refresh cookie',
          code: 'UNAUTHORIZED',
        }),
      });
    });

    await page.route('**/api/v1/portal/auth/login', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'x-csrf-token': 'e2e-portal-csrf-token' },
        body: JSON.stringify({
          accessToken: 'valid-portal-super-admin-token',
          expiresInSeconds: 900,
          user: {
            id: '99991111-1111-4111-8111-111111111111',
            email: 'admin@tiptable.in',
            fullName: 'Platform Operator',
            role: 'super_admin',
          },
        }),
      });
    });

    await page.route('**/api/v1/portal/auth/me', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: {
            id: '99991111-1111-4111-8111-111111111111',
            email: 'admin@tiptable.in',
            fullName: 'Platform Operator',
            role: 'super_admin',
          },
        }),
      });
    });

    await page.route('**/api/v1/portal/metrics*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          summary: {
            activeRestaurants: 2,
            suspendedRestaurants: 0,
            totalRestaurants: 2,
            newRestaurants30d: 2,
            churnedRestaurants: 0,
            churnRatePercent: 0,
            scansToday: 185,
            scansAllTime: 4820,
            tipsInitiatedTodayCount: 42,
            tipsInitiatedTodayVolumeInr: 4200,
            tipsInitiatedAllTimeCount: 940,
            tipsInitiatedAllTimeVolumeInr: 89400,
            reviewTapsToday: 18,
            reviewTapsAllTime: 310,
            estimatedMrrInr: 41958,
            inboundLeadsCount: 8,
            pendingLeadsCount: 2,
          },
          timeline30d: [],
        }),
      });
    });

    await page.route('**/api/v1/portal/restaurants*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          restaurants: [
            {
              id: tenantRestaurantId,
              groupId,
              name: 'The Bombay Canteen',
              slug: 'the-bombay-canteen',
              logoUrl: null,
              googleReviewUrl: 'https://g.page/r/bombay',
              tipPresets: [50, 100, 200],
              minTipInr: 10,
              maxTipInr: 5000,
              tippingEnabled: true,
              reviewsEnabled: true,
              isActive: true,
              isSuspended: false,
              suspensionReason: null,
              createdAt: '2026-12-01T00:00:00.000Z',
              updatedAt: '2026-12-01T00:00:00.000Z',
              lifecycleStage: 'active',
              planName: 'Full Stack Suite',
              staffCount: 14,
              tableCount: 28,
            },
            {
              id: siblingRestaurantId,
              groupId,
              name: 'O Pedro',
              slug: 'o-pedro-bkc',
              logoUrl: null,
              googleReviewUrl: 'https://g.page/r/opedro',
              tipPresets: [50, 100, 200],
              minTipInr: 10,
              maxTipInr: 5000,
              tippingEnabled: true,
              reviewsEnabled: true,
              isActive: true,
              isSuspended: false,
              suspensionReason: null,
              createdAt: '2026-12-01T00:00:00.000Z',
              updatedAt: '2026-12-01T00:00:00.000Z',
              lifecycleStage: 'active',
              planName: 'Full Stack Suite',
              staffCount: 19,
              tableCount: 35,
            },
          ],
          pagination: { limit: 50, offset: 0, count: 2 },
        }),
      });
    });

    await page.route('**/api/v1/portal/groups*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          groups: [
            {
              id: groupId,
              name: 'Hunger Inc Hospitality',
              slug: 'hunger-inc-hospitality',
              outletCount: 2,
              memberCount: 2,
            },
          ],
        }),
      });
    });

    await page.route('**/api/v1/portal/billing/plans*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ plans: [] }),
      });
    });

    await page.route('**/api/v1/portal/billing/modules*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ modules: [], durationDiscounts: [] }),
      });
    });

    await page.route('**/api/v1/portal/billing/subscriptions*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ subscriptions: [] }),
      });
    });

    await page.route('**/api/v1/portal/billing/invoices*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ invoices: [], pagination: { limit: 50, offset: 0, count: 0 } }),
      });
    });

    await page.route('**/api/v1/portal/leads*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          leads: [
            {
              id: 'lead-1',
              restaurantName: 'Bastian Bandra',
              contactName: 'Ranjit Roy',
              email: 'ranjit@bastian.in',
              phone: '+919876543210',
              city: 'Mumbai',
              notes: null,
              status: 'new',
              captchaVerified: true,
              createdAt: '2026-12-01T00:00:00.000Z',
              updatedAt: '2026-12-01T00:00:00.000Z',
            },
          ],
          pagination: { limit: 50, offset: 0, count: 1 },
        }),
      });
    });
  });

  test('platform operator logs in, reviews restaurants, billing, and inbound leads', async ({
    page,
  }) => {
    await page.goto('http://localhost:3002/login');

    await expect(page.getByText('glup Control Plane')).toBeVisible();
    await page.getByPlaceholder('operator@glup.in').fill('admin@tiptable.in');
    await page.getByPlaceholder('••••••••••••').fill('PortalSuperSecret123!');
    await page.getByRole('button', { name: 'Sign In to Control Plane' }).click();

    await expect(page.getByText(/4,200|₹4,200/i).first()).toBeVisible();

    await page.getByRole('link', { name: 'Restaurants', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Restaurant Tenants' })).toBeVisible();
    await expect(page.getByText('The Bombay Canteen')).toBeVisible();
    await expect(page.getByText('O Pedro')).toBeVisible();

    await page.getByRole('link', { name: 'Billing & Plans', exact: true }).click();
    await expect(page.getByRole('heading', { name: /Billing/i })).toBeVisible();

    await page.getByRole('link', { name: 'Inbound Leads', exact: true }).click();
    await expect(page.getByText('Bastian Bandra')).toBeVisible();
    await expect(page.getByText('Ranjit Roy')).toBeVisible();
  });
});
