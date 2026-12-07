import { test, expect } from '@playwright/test';

test.describe('Customer Scan-to-Tip & QR Ordering Flow (Mobile 375px)', () => {
  test.use({
    viewport: { width: 375, height: 812 },
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });

  const mockRestaurantId = '11111111-1111-4111-8111-111111111111';
  const mockTableId = '22222222-2222-4222-8222-222222222222';
  const mockTableToken = 'valid_table_token_4';

  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });

    const createdOrders: Array<Record<string, unknown>> = [];

    // 1. Mock GET /api/v1/public/restaurants/token/:token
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
            id: mockTableId,
            tableNumber: 'Table 4',
            section: 'Main Dining Room',
            seats: 4,
            status: 'occupied',
            activeSession: {
              id: '33333333-3333-4333-8333-333333333333',
              status: 'active',
              partySize: 2,
              openedAt: '2026-12-07T16:00:00.000Z',
            },
          },
        }),
      });
    });

    // 2. Mock GET /api/v1/public/orders/session
    await page.route('**/api/v1/public/orders/session*', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          tableId: mockTableId,
          tableNumber: 'Table 4',
          sessionId: '33333333-3333-4333-8333-333333333333',
          orders: createdOrders,
        }),
      });
    });

    // 3. Mock GET /api/v1/public/loyalty/overview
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

    // 4. Mock GET /api/v1/public/restaurants/:id/staff
    await page.route(`**/api/v1/public/restaurants/${mockRestaurantId}/staff*`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          staff: [
            {
              id: '44444444-4444-4444-8444-444444444441',
              displayName: 'Ramesh Kumar',
              roleLabel: 'Captain Waiter',
              photoUrl: null,
            },
            {
              id: '44444444-4444-4444-8444-444444444442',
              displayName: 'Priya Sharma',
              roleLabel: 'Server',
              photoUrl: null,
            },
          ],
        }),
      });
    });

    // 5. Mock POST /api/v1/public/tips/intent
    await page.route('**/api/v1/public/tips/intent', async (route) => {
      const payload = JSON.parse(route.request().postData() || '{}') as { amountInr?: number };
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          intentId: '55555555-5555-4555-8555-555555555555',
          upiLink: `upi://pay?pa=ramesh@okaxis&pn=Ramesh%20Kumar&am=${payload.amountInr ?? 100}.00&cu=INR&tn=Tip`,
          payeeName: 'Ramesh Kumar',
          amountInr: payload.amountInr ?? 100,
          restaurantName: 'The Bombay Canteen',
        }),
      });
    });

    // 6. Mock POST /api/v1/public/restaurants/:id/review-tap
    await page.route(
      `**/api/v1/public/restaurants/${mockRestaurantId}/review-tap`,
      async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ success: true }),
        });
      },
    );

    // 7. Mock Menu + Session Join + Order Submission
    await page.route(`**/api/v1/public/restaurants/${mockRestaurantId}/menu*`, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          categories: [
            {
              id: '66666666-6666-4666-8666-666666666661',
              restaurantId: mockRestaurantId,
              name: 'Small Plates',
              description: null,
              sortOrder: 1,
              isActive: true,
              createdAt: '2026-12-07T16:00:00.000Z',
              updatedAt: '2026-12-07T16:00:00.000Z',
            },
          ],
          items: [
            {
              id: '77777777-7777-4777-8777-777777777771',
              restaurantId: mockRestaurantId,
              categoryId: '66666666-6666-4666-8666-666666666661',
              name: 'Truffle Butter Kulcha',
              description: 'Charred sourdough kulcha with whipped truffle butter',
              pricePaise: 32000,
              dietaryType: 'veg',
              imageUrl: null,
              isAvailable: true,
              isPopular: true,
              prepTimeMinutes: 12,
              stockQuantity: 20,
              lowStockThreshold: 5,
              modifierGroups: [],
              sortOrder: 1,
              createdAt: '2026-12-07T16:00:00.000Z',
              updatedAt: '2026-12-07T16:00:00.000Z',
            },
          ],
        }),
      });
    });

    await page.route('**/api/v1/public/table-sessions/join', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          created: false,
          tableNumber: 'Table 4',
          session: {
            id: '33333333-3333-4333-8333-333333333333',
            restaurantId: mockRestaurantId,
            tableId: mockTableId,
            status: 'active',
            partySize: 2,
            openedAt: '2026-12-07T16:00:00.000Z',
            closedAt: null,
          },
        }),
      });
    });

    await page.route('**/api/v1/public/orders', async (route) => {
      const order = {
        id: '88888888-8888-4888-8888-888888888881',
        restaurantId: mockRestaurantId,
        tableId: mockTableId,
        tableNumber: 'Table 4',
        tableSessionId: '33333333-3333-4333-8333-333333333333',
        orderNumber: 'ORD-101',
        orderType: 'dine_in',
        queueTokenNumber: null,
        status: 'pending',
        paymentMode: 'counter',
        paymentStatus: 'unpaid',
        placedBy: 'diner',
        guestName: null,
        guestNotes: null,
        subtotalPaise: 32000,
        gstPaise: 1600,
        discountPaise: 0,
        totalPaise: 33600,
        loyaltyPointsEarned: 0,
        loyaltyPointsRedeemed: 0,
        paidPaise: 0,
        remainingPaise: 33600,
        payments: [],
        items: [
          {
            id: '99999999-9999-4999-8999-999999999991',
            menuItemId: '77777777-7777-4777-8777-777777777771',
            itemName: 'Truffle Butter Kulcha',
            quantity: 1,
            unitPricePaise: 32000,
            modifiersTotalPaise: 0,
            lineTotalPaise: 32000,
            selectedModifiers: [],
            specialInstructions: null,
            kitchenStatus: 'pending',
          },
        ],
        createdAt: '2026-12-07T16:05:00.000Z',
        updatedAt: '2026-12-07T16:05:00.000Z',
      };
      createdOrders.push(order);
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ order, idempotentReplay: false }),
      });
    });
  });

  test('walks through customer scan-to-tip non-custodial flow and un-gated review card', async ({
    page,
  }) => {
    await page.goto(`http://localhost:3000/t/${mockTableToken}`);

    // Greeting Screen
    await expect(page.getByText('The Bombay Canteen')).toBeVisible();
    await expect(page.getByText(/Table 4/i)).toBeVisible();
    await expect(page.getByRole('heading', { name: /You are here to/i })).toBeVisible();

    // Navigate to Staff Selection
    await page.getByRole('button', { name: /Make the people who fed you happy/i }).click();
    await expect(page.getByRole('heading', { name: /Whose day is it/i })).toBeVisible();
    await expect(page.getByText('Ramesh Kumar')).toBeVisible();
    await expect(page.getByText('Priya Sharma')).toBeVisible();

    // Select Server -> Amount Screen
    await page.getByText('Ramesh Kumar').click();
    await expect(
      page.getByRole('heading', { name: /How much would you like to tip/i }),
    ).toBeVisible();
    await page.getByRole('button', { name: '₹100', exact: true }).click();
    await page.getByRole('button', { name: /Spread happiness/i }).click();

    // Pay Screen (non-custodial disclaimer + completion confirmation)
    await expect(page.getByText(/glup never touches your funds/i)).toBeVisible();
    await expect(page.getByText(/₹100/)).toBeVisible();
    await page.getByRole('button', { name: /I have completed payment/i }).click();

    // Thanks Screen -> non-custodial "Tip initiated" compliance + un-gated Google Review CTA
    await expect(page.getByText(/Tip initiated for Ramesh Kumar/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Leave a Google Review/i })).toBeVisible();
  });

  test('allows diner to browse QR menu catalog and inspect dish availability', async ({ page }) => {
    await page.goto(`http://localhost:3000/t/${mockTableToken}`);

    await page.getByRole('button', { name: /Order food & drinks/i }).click();
    await expect(page.getByText('Small Plates').first()).toBeVisible();
    await expect(page.getByText('Truffle Butter Kulcha')).toBeVisible();
  });
});
