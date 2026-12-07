import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('Automated Accessibility Audit (WCAG 2.1 AA & 48px Tap Targets) (M12-T03)', () => {
  test.describe('Customer App Accessibility', () => {
    test.use({
      viewport: { width: 375, height: 812 },
    });

    const mockRestaurantId = '11111111-1111-4111-8111-111111111111';
    const mockTableToken = 'valid_table_token_4';

    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });

      await page.route(`**/api/v1/public/restaurants/token/${mockTableToken}`, async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            restaurant: {
              id: mockRestaurantId,
              name: 'The Bombay Canteen',
              slug: 'the-bombay-canteen',
              logoUrl: null,
              googleReviewUrl:
                'https://search.google.com/local/writereview?placeid=ChIJN1t_tDeuEmsRUsoyG83frY4',
              tipPresets: [50, 100, 200],
              minTipInr: 10,
              maxTipInr: 5000,
              tippingEnabled: true,
              reviewsEnabled: true,
              hasActiveStaff: true,
              enabledModules: ['tipping', 'reviews', 'ordering'],
            },
            table: {
              id: '22222222-2222-4222-8222-222222222222',
              tableNumber: 'Table 4',
              section: 'Main Dining Room',
              seats: 4,
              status: 'occupied',
              activeSession: null,
            },
          }),
        });
      });

      await page.route('**/api/v1/public/orders/session*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            tableId: '22222222-2222-4222-8222-222222222222',
            tableNumber: 'Table 4',
            sessionId: null,
            orders: [],
          }),
        });
      });

      await page.route('**/api/v1/public/loyalty/overview*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            enabled: false,
            program: null,
            diner: null,
            rewards: [],
          }),
        });
      });
    });

    test('Customer Greeting Screen has zero WCAG 2.1 AA critical/serious violations', async ({
      page,
    }) => {
      await page.goto(`http://localhost:3000/t/${mockTableToken}`);
      await expect(page.getByRole('heading', { name: /You are here to/i })).toBeVisible();

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();

      const criticalOrSerious = results.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious',
      );
      expect(criticalOrSerious).toEqual([]);
    });

    test('Customer interactive action cards meet the 48px minimum touch target standard', async ({
      page,
    }) => {
      await page.goto(`http://localhost:3000/t/${mockTableToken}`);

      const primaryBtn = page.getByRole('button', { name: /Make the people who fed you happy/i });
      await expect(primaryBtn).toBeVisible();
      const box = await primaryBtn.boundingBox();
      expect(box).not.toBeNull();
      if (box) {
        expect(box.height).toBeGreaterThanOrEqual(48);
        expect(box.width).toBeGreaterThanOrEqual(48);
      }
    });
  });

  test.describe('Landing Site Accessibility', () => {
    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
    });

    test('Landing Home Page satisfies WCAG 2.1 AA standards', async ({ page }) => {
      await page.goto('http://localhost:3003/');

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();

      const criticalOrSerious = results.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious',
      );
      expect(criticalOrSerious).toEqual([]);
    });

    test('Privacy Policy (/privacy) and Terms (/terms) comply with accessible document structure', async ({
      page,
    }) => {
      await page.goto('http://localhost:3003/privacy');
      const privacyResults = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(
        privacyResults.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious'),
      ).toEqual([]);

      await page.goto('http://localhost:3003/terms');
      const termsResults = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();
      expect(
        termsResults.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious'),
      ).toEqual([]);
    });

    test('Pricing ROI Calculator sliders and Inbound Demo Form inputs have accessible labels', async ({
      page,
    }) => {
      await page.goto('http://localhost:3003/#pricing');

      await expect(page.getByRole('slider', { name: 'Active Dining Tables' })).toBeVisible();
      await expect(
        page.getByRole('slider', { name: 'Average Daily Covers per Table' }),
      ).toBeVisible();
      await expect(page.getByRole('switch')).toBeVisible();

      await expect(page.getByLabel('Restaurant / Outlet Name *')).toBeVisible();
      await expect(page.getByLabel('City *')).toBeVisible();
      await expect(page.getByLabel('Your Name / Title *')).toBeVisible();
      await expect(page.getByLabel('Work Email *')).toBeVisible();
      await expect(page.getByLabel('Phone / WhatsApp Number *')).toBeVisible();
    });
  });

  test.describe('Admin & Portal Console Accessibility', () => {
    test.use({
      viewport: { width: 1280, height: 800 },
    });

    test.beforeEach(async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
    });

    test('Admin Login Screen has accessible form controls and zero critical/serious violations', async ({
      page,
    }) => {
      await page.route('**/api/v1/admin/auth/refresh', (route) => route.fulfill({ status: 401 }));
      await page.goto('http://localhost:3001/login');
      await expect(page.getByRole('heading', { name: /welcome back/i })).toBeVisible();

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();

      const criticalOrSerious = results.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious',
      );
      expect(criticalOrSerious).toEqual([]);
    });

    test('Portal Login Screen has accessible form controls and zero critical/serious violations', async ({
      page,
    }) => {
      await page.route('**/api/v1/portal/auth/refresh', (route) => route.fulfill({ status: 401 }));
      await page.goto('http://localhost:3002/login');
      await expect(page.getByText('glup Control Plane')).toBeVisible();

      const results = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();

      const criticalOrSerious = results.violations.filter(
        (v) => v.impact === 'critical' || v.impact === 'serious',
      );
      expect(criticalOrSerious).toEqual([]);
    });
  });
});
