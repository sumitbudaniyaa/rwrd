import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { authService } from '../src/services/authService.js';
import { auditService } from '../src/services/auditService.js';
import { entitlementService } from '../src/services/entitlementService.js';
import { loyaltyRepository } from '../src/repositories/loyaltyRepository.js';
import { orderRepository, OrderRepository } from '../src/repositories/orderRepository.js';
import { qrTokenRepository } from '../src/repositories/qrTokenRepository.js';
import { razorpayService } from '../src/services/razorpayService.js';
import { realtimeBus } from '../src/realtime/realtimeBus.js';
import { BadRequestError, ConflictError, ModuleNotIncludedError } from '../src/errors/appError.js';
import type { Database } from '../src/db/index.js';
import { orderItems, orders, type Restaurant, type Table } from '../src/db/schema/index.js';
import type { OrderDTO } from '@tiptable/shared';

function buildSequentialMockDb(options: {
  selectQueue?: unknown[][];
  insertQueue?: unknown[][];
  updateQueue?: unknown[][];
}) {
  const selectQueue = [...(options.selectQueue ?? [])];
  const insertQueue = [...(options.insertQueue ?? [])];
  const updateQueue = [...(options.updateQueue ?? [])];

  const insertedCalls: Array<{ table: unknown; values: unknown }> = [];
  const updatedCalls: Array<{ table: unknown; set: unknown }> = [];

  const mockDb = {
    select: vi.fn().mockImplementation(() => {
      const nextRows = selectQueue.shift() ?? [];
      return {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockImplementation(() => ({
          orderBy: vi.fn().mockReturnThis(),
          limit: vi.fn().mockResolvedValue(nextRows),
          then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(resolve(nextRows)),
        })),
      };
    }),
    insert: vi.fn().mockImplementation((tbl: unknown) => ({
      values: vi.fn().mockImplementation((vals: unknown) => {
        insertedCalls.push({ table: tbl, values: vals });
        const nextRows = insertQueue.shift() ?? [];
        return {
          onConflictDoNothing: vi.fn().mockReturnValue({
            returning: vi.fn().mockResolvedValue(nextRows),
          }),
          returning: vi.fn().mockResolvedValue(nextRows),
        };
      }),
    })),
    update: vi.fn().mockImplementation((tbl: unknown) => ({
      set: vi.fn().mockImplementation((vals: unknown) => {
        updatedCalls.push({ table: tbl, set: vals });
        const nextRows = updateQueue.shift() ?? [];
        return {
          where: vi.fn().mockImplementation(() => ({
            returning: vi.fn().mockResolvedValue(nextRows),
            then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(resolve(nextRows)),
          })),
        };
      }),
    })),
  } as unknown as Database;

  return { mockDb, insertedCalls, updatedCalls };
}

describe('M12-T02 Split Payments, Partial Online Checkout & Takeaway Counter Queue', () => {
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const otherRestaurantId = '22222222-2222-2222-2222-222222222222';
  const tableId = '33333333-3333-3333-3333-333333333333';
  const sessionId = '44444444-4444-4444-4444-444444444444';
  const categoryId = '55555555-5555-5555-5555-555555555555';
  const menuItemId = '66666666-6666-6666-6666-666666666666';
  const orderId = 'aaaaaaaa-1111-4111-8111-111111111111';
  const orderItemId = 'bbbbbbbb-1111-4111-8111-111111111111';
  const paymentId1 = 'cccccccc-1111-4111-8111-111111111111';
  const paymentId2 = 'dddddddd-1111-4111-8111-111111111111';

  const waiterUserId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const kitchenUserId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  const loyaltyDinerId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

  const now = new Date('2026-12-07T14:00:00.000Z');
  const nowIso = now.toISOString();

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(auditService, 'record').mockResolvedValue(undefined as never);
    vi.spyOn(entitlementService, 'assertModuleAccess').mockResolvedValue(['ordering'] as never);
  });

  describe('OrderRepository Split Payment & Takeaway Counter Logic', () => {
    it('assigns sequential TK-XX token numbers to takeaway orders while leaving dine-in orders null', async () => {
      const createdTakeawayOrder = {
        id: orderId,
        restaurantId,
        tableId: null,
        tableSessionId: null,
        orderNumber: 'ORD-0003',
        tokenNumber: 'TK-02',
        idempotencyKey: 'takeaway-idem-1',
        requestHash: 'hash-1',
        orderType: 'takeaway',
        placedBy: 'waiter',
        placedByUserId: waiterUserId,
        guestName: 'Meera',
        guestNotes: 'No cutlery',
        status: 'confirmed',
        paymentMode: 'counter',
        paymentStatus: 'unpaid',
        subtotalPaise: 20000,
        gstRateBps: 500,
        cgstPaise: 500,
        sgstPaise: 500,
        taxPaise: 1000,
        discountPaise: 0,
        totalPaise: 21000,
        takeawayCollectedAt: null,
        confirmedAt: now,
        preparingAt: null,
        readyAt: null,
        servedAt: null,
        cancelledAt: null,
        cancelReason: null,
        createdAt: now,
        updatedAt: now,
      };

      const { mockDb, insertedCalls } = buildSequentialMockDb({
        selectQueue: [
          [], // existing idempotency
          [
            {
              id: menuItemId,
              restaurantId,
              categoryId,
              name: 'Paneer Tikka Roll',
              dietaryType: 'veg',
              basePricePaise: 20000,
              trackStock: false,
              stockQuantity: null,
              isAvailable: true,
            },
          ], // menu items
          [{ id: categoryId, isActive: true }], // categories
          [], // modifier groups
          [], // recipes
          [
            { id: 'ord-1', orderType: 'takeaway' },
            { id: 'ord-2', orderType: 'dine_in' },
          ], // existing order count + takeaway count
        ],
        insertQueue: [
          [createdTakeawayOrder],
          [
            {
              id: orderItemId,
              restaurantId,
              orderId,
              menuItemId,
              itemName: 'Paneer Tikka Roll',
              dietaryType: 'veg',
              quantity: 1,
              unitBasePricePaise: 20000,
              modifiersTotalPaise: 0,
              lineTotalPaise: 20000,
              selectedModifiers: [],
              specialInstructions: null,
              kitchenStatus: 'pending',
              inventoryDeducted: false,
              createdAt: now,
              updatedAt: now,
            },
          ],
          [
            {
              id: paymentId1,
              restaurantId,
              orderId,
              provider: 'counter_cash',
              status: 'pending',
              amountPaise: 21000,
              currency: 'INR',
              splitLabel: null,
              splitItems: null,
              gatewayOrderId: null,
              gatewayPaymentId: null,
              collectedByUserId: null,
              notes: null,
              paidAt: null,
              createdAt: now,
              updatedAt: now,
            },
          ],
        ],
      });

      const repo = new OrderRepository(mockDb);
      const res = await repo.placeOrder({
        restaurantId,
        tableId: null,
        tableSessionId: null,
        idempotencyKey: 'takeaway-idem-1',
        requestHash: 'hash-1',
        orderType: 'takeaway',
        placedBy: 'waiter',
        placedByUserId: waiterUserId,
        paymentMode: 'counter',
        gstRateBps: 500,
        guestName: 'Meera',
        guestNotes: 'No cutlery',
        items: [{ menuItemId, quantity: 1, selectedModifiers: [] }],
      });

      expect(res.order.orderNumber).toBe('ORD-0003');
      expect(res.order.tokenNumber).toBe('TK-02');
      expect(res.order.paidPaise).toBe(0);
      expect(res.order.remainingPaise).toBe(21000);
      const insertedOrder = insertedCalls.find((c) => c.table === orders)?.values as {
        tokenNumber?: string | null;
      };
      expect(insertedOrder.tokenNumber).toBe('TK-02');
    });

    it('records partial split payments, enforces remaining balance cap, and awards loyalty once fully paid', async () => {
      const loyaltySpy = vi
        .spyOn(loyaltyRepository, 'awardPointsForPaidOrderTx')
        .mockResolvedValue(40);

      const baseOrderRow = {
        id: orderId,
        restaurantId,
        tableId,
        tableSessionId: sessionId,
        orderNumber: 'ORD-0010',
        tokenNumber: null,
        idempotencyKey: 'split-key-1',
        requestHash: 'h',
        orderType: 'dine_in',
        placedBy: 'diner',
        placedByUserId: null,
        guestName: 'Rohan',
        guestNotes: null,
        status: 'served',
        paymentMode: 'counter',
        paymentStatus: 'unpaid',
        subtotalPaise: 50000,
        gstRateBps: 500,
        cgstPaise: 1250,
        sgstPaise: 1250,
        taxPaise: 2500,
        discountPaise: 0,
        totalPaise: 52500,
        loyaltyDinerId,
        loyaltyRewardId: null,
        loyaltyPointsRedeemed: 0,
        loyaltyPointsEarned: 0,
        takeawayCollectedAt: null,
        confirmedAt: now,
        preparingAt: now,
        readyAt: now,
        servedAt: now,
        cancelledAt: null,
        cancelReason: null,
        createdAt: now,
        updatedAt: now,
      };
      const pendingPlaceholder = {
        id: paymentId1,
        restaurantId,
        orderId,
        provider: 'counter_cash',
        status: 'pending',
        amountPaise: 52500,
        currency: 'INR',
        splitLabel: null,
        splitItems: null,
        gatewayOrderId: null,
        gatewayPaymentId: null,
        collectedByUserId: null,
        notes: null,
        paidAt: null,
        createdAt: now,
        updatedAt: now,
      };

      const capturedShare1 = {
        ...pendingPlaceholder,
        provider: 'counter_upi',
        status: 'captured',
        amountPaise: 26250,
        splitLabel: 'Guest 1',
        collectedByUserId: waiterUserId,
        paidAt: now,
      };

      // Step 1: Collect partial Share 1 (26250 of 52500) -> stays unpaid, loyalty NOT awarded yet
      const partialSetup = buildSequentialMockDb({
        selectQueue: [
          [baseOrderRow],
          [pendingPlaceholder],
          [], // hydrate items
          [capturedShare1], // hydrate payments
          [{ id: tableId, tableNumber: 'T-02' }],
        ],
        updateQueue: [
          [], // update pendingPlaceholder -> capturedShare1
          [{ ...baseOrderRow, paymentStatus: 'unpaid' }],
        ],
      });

      const partialRepo = new OrderRepository(partialSetup.mockDb);
      const partialResult = await partialRepo.recordSplitPayments(
        restaurantId,
        orderId,
        waiterUserId,
        {
          mode: 'equal',
          payments: [{ provider: 'counter_upi', amountPaise: 26250, splitLabel: 'Guest 1' }],
        },
      );

      expect(partialResult?.paymentStatus).toBe('unpaid');
      expect(partialResult?.paidPaise).toBe(26250);
      expect(partialResult?.remainingPaise).toBe(26250);
      expect(loyaltySpy).not.toHaveBeenCalled();

      // Step 2: Reject overpayment above remaining 26250
      const overpaySetup = buildSequentialMockDb({
        selectQueue: [[baseOrderRow], [capturedShare1]],
      });
      const overpayRepo = new OrderRepository(overpaySetup.mockDb);
      await expect(
        overpayRepo.recordSplitPayments(restaurantId, orderId, waiterUserId, {
          mode: 'custom',
          payments: [{ provider: 'counter_cash', amountPaise: 30000, splitLabel: 'Guest 2' }],
        }),
      ).rejects.toThrow(ConflictError);

      // Step 3: Collect remaining 26250 with split items -> marks 'paid' and awards loyalty points
      const capturedShare2 = {
        ...pendingPlaceholder,
        id: paymentId2,
        provider: 'counter_card',
        status: 'captured',
        amountPaise: 26250,
        splitLabel: 'Guest 2',
        splitItems: [{ orderItemId, itemName: 'Dal Makhani', quantity: 1, amountPaise: 26250 }],
        collectedByUserId: waiterUserId,
        paidAt: now,
      };
      const paidSetup = buildSequentialMockDb({
        selectQueue: [
          [baseOrderRow],
          [capturedShare1],
          [], // hydrate items
          [capturedShare1, capturedShare2],
          [{ id: tableId, tableNumber: 'T-02' }],
        ],
        insertQueue: [[]], // insert Share 2
        updateQueue: [[{ ...baseOrderRow, paymentStatus: 'paid' }]],
      });

      const paidRepo = new OrderRepository(paidSetup.mockDb);
      const settledResult = await paidRepo.recordSplitPayments(
        restaurantId,
        orderId,
        waiterUserId,
        {
          mode: 'items',
          payments: [
            {
              provider: 'counter_card',
              amountPaise: 26250,
              splitLabel: 'Guest 2',
              splitItems: [
                { orderItemId, itemName: 'Dal Makhani', quantity: 1, amountPaise: 26250 },
              ],
            },
          ],
        },
      );

      expect(settledResult?.paymentStatus).toBe('paid');
      expect(settledResult?.paidPaise).toBe(52500);
      expect(settledResult?.remainingPaise).toBe(0);
      expect(settledResult?.loyaltyPointsEarned).toBe(40);
      expect(loyaltySpy).toHaveBeenCalledTimes(1);
    });

    it('creates and captures partial Razorpay split payments cleanly without closing order until full balance settles', async () => {
      const baseOrderRow = {
        id: orderId,
        restaurantId,
        tableId,
        tableSessionId: sessionId,
        orderNumber: 'ORD-0020',
        tokenNumber: null,
        idempotencyKey: 'rzp-split-1',
        requestHash: 'h',
        orderType: 'dine_in',
        placedBy: 'diner',
        placedByUserId: null,
        guestName: null,
        guestNotes: null,
        status: 'pending',
        paymentMode: 'online',
        paymentStatus: 'pending_online',
        subtotalPaise: 50000,
        gstRateBps: 500,
        cgstPaise: 1250,
        sgstPaise: 1250,
        taxPaise: 2500,
        discountPaise: 0,
        totalPaise: 52500,
        loyaltyDinerId: null,
        takeawayCollectedAt: null,
        confirmedAt: null,
        preparingAt: null,
        readyAt: null,
        servedAt: null,
        cancelledAt: null,
        cancelReason: null,
        createdAt: now,
        updatedAt: now,
      };
      const pendingPartial = {
        id: paymentId1,
        restaurantId,
        orderId,
        provider: 'razorpay',
        status: 'pending',
        amountPaise: 26250,
        currency: 'INR',
        splitLabel: 'Share 1 of 2',
        splitItems: null,
        gatewayOrderId: 'order_Split1',
        gatewayPaymentId: null,
        collectedByUserId: null,
        notes: null,
        paidAt: null,
        createdAt: now,
        updatedAt: now,
      };

      const prepareSetup = buildSequentialMockDb({
        selectQueue: [
          [baseOrderRow],
          [], // no prior payments
          [], // hydrate items
          [pendingPartial],
          [{ id: tableId, tableNumber: 'T-01' }],
        ],
        insertQueue: [[]],
      });
      const prepareRepo = new OrderRepository(prepareSetup.mockDb);
      const prepared = await prepareRepo.prepareRazorpayOrder(
        restaurantId,
        orderId,
        async ({ totalPaise }) => {
          expect(totalPaise).toBe(26250);
          return { gatewayOrderId: 'order_Split1' };
        },
        { amountPaise: 26250, splitLabel: 'Share 1 of 2' },
      );
      expect(prepared?.amountPaise).toBe(26250);
      expect(prepared?.gatewayOrderId).toBe('order_Split1');

      const capturedPartial = {
        ...pendingPartial,
        status: 'captured',
        gatewayPaymentId: 'pay_Split1',
        paidAt: now,
      };
      const captureSetup = buildSequentialMockDb({
        selectQueue: [
          [baseOrderRow],
          [pendingPartial],
          [], // hydrate items
          [capturedPartial],
          [{ id: tableId, tableNumber: 'T-01' }],
        ],
        updateQueue: [
          [], // order_payments -> captured
          [
            {
              ...baseOrderRow,
              status: 'confirmed',
              paymentStatus: 'pending_online',
              confirmedAt: now,
            },
          ],
        ],
      });
      const captureRepo = new OrderRepository(captureSetup.mockDb);
      const captured = await captureRepo.captureRazorpayPayment(restaurantId, {
        orderId,
        gatewayOrderId: 'order_Split1',
        gatewayPaymentId: 'pay_Split1',
      });

      expect(captured?.alreadyCaptured).toBe(false);
      expect(captured?.order.status).toBe('confirmed');
      expect(captured?.order.paymentStatus).toBe('pending_online');
      expect(captured?.order.paidPaise).toBe(26250);
      expect(captured?.order.remainingPaise).toBe(26250);

      // Webhook validation checks exact paymentRow amount (26250), not full order total (52500)
      const webhookSetup = buildSequentialMockDb({
        selectQueue: [
          [], // event lookup
          [{ ...capturedPartial, status: 'pending', gatewayPaymentId: null }], // paymentRow
          [baseOrderRow], // orderRow
          [baseOrderRow], // captureRazorpayPayment -> order
          [pendingPartial], // captureRazorpayPayment -> payments
          [], // hydrate items
          [capturedPartial], // hydrate payments
          [{ id: tableId, tableNumber: 'T-01' }],
        ],
        insertQueue: [[{ id: 'evt-split-1' }]],
        updateQueue: [
          [],
          [
            {
              ...baseOrderRow,
              status: 'confirmed',
              paymentStatus: 'pending_online',
              confirmedAt: now,
            },
          ],
        ],
      });
      const webhookRepo = new OrderRepository(webhookSetup.mockDb);
      const webhookOutcome = await webhookRepo.processRazorpayWebhookEvent({
        eventId: 'evt_split_1',
        eventType: 'payment.captured',
        gatewayOrderId: 'order_Split1',
        gatewayPaymentId: 'pay_Split1',
        amountPaise: 26250,
        currency: 'INR',
        payloadHash: 'hash-split-1',
      });
      expect(webhookOutcome.deduplicated).toBe(false);
      expect(webhookOutcome.order?.remainingPaise).toBe(26250);
    });

    it('marks takeaway orders collected with timestamp and rejects non-takeaway orders', async () => {
      const readyTakeaway = {
        id: orderId,
        restaurantId,
        tableId: null,
        tableSessionId: null,
        orderNumber: 'ORD-0030',
        tokenNumber: 'TK-05',
        idempotencyKey: 'tk-5',
        requestHash: 'h',
        orderType: 'takeaway',
        placedBy: 'waiter',
        placedByUserId: waiterUserId,
        guestName: 'Ananya',
        guestNotes: null,
        status: 'ready',
        paymentMode: 'counter',
        paymentStatus: 'paid',
        subtotalPaise: 20000,
        gstRateBps: 500,
        cgstPaise: 500,
        sgstPaise: 500,
        taxPaise: 1000,
        discountPaise: 0,
        totalPaise: 21000,
        takeawayCollectedAt: null,
        confirmedAt: now,
        preparingAt: now,
        readyAt: now,
        servedAt: null,
        cancelledAt: null,
        cancelReason: null,
        createdAt: now,
        updatedAt: now,
      };
      const collectedTakeaway = {
        ...readyTakeaway,
        status: 'served',
        servedAt: now,
        takeawayCollectedAt: now,
      };

      const collectSetup = buildSequentialMockDb({
        selectQueue: [
          [readyTakeaway],
          [], // before hydrate items
          [], // before hydrate payments
          [], // after hydrate items
          [], // after hydrate payments
        ],
        updateQueue: [
          [collectedTakeaway], // update orders
          [], // update order_items
        ],
      });
      const collectRepo = new OrderRepository(collectSetup.mockDb);
      const outcome = await collectRepo.collectTakeawayOrder(restaurantId, orderId);

      expect(outcome?.after.status).toBe('served');
      expect(outcome?.after.tokenNumber).toBe('TK-05');
      expect(outcome?.after.takeawayCollectedAt).toBeTruthy();
      expect(collectSetup.updatedCalls.some((c) => c.table === orderItems)).toBe(true);

      const dineInSetup = buildSequentialMockDb({
        selectQueue: [[{ ...readyTakeaway, orderType: 'dine_in', tokenNumber: null }]],
      });
      const dineInRepo = new OrderRepository(dineInSetup.mockDb);
      await expect(dineInRepo.collectTakeawayOrder(restaurantId, orderId)).rejects.toThrow(
        BadRequestError,
      );
    });
  });

  describe('HTTP Routes: Split Payments, Takeaway Queue & Collection', () => {
    const app = createApp();

    const waiterToken = authService.generateAccessToken({
      sub: waiterUserId,
      role: 'waiter',
      realm: 'admin',
      restaurantId,
      hasActivePlan: true,
    });
    const kitchenToken = authService.generateAccessToken({
      sub: kitchenUserId,
      role: 'kitchen',
      realm: 'admin',
      restaurantId,
      hasActivePlan: true,
    });

    const sampleRestaurant: Restaurant = {
      id: restaurantId,
      groupId: null,
      name: 'Bombay Canteen',
      slug: 'bombay-canteen',
      logoUrl: null,
      googleReviewUrl: 'https://g.page/r/bombay',
      tipPresets: [20, 50, 100],
      minTipInr: 1,
      maxTipInr: 10000,
      tippingEnabled: true,
      reviewsEnabled: true,
      adminLayout: 'pill',
      isActive: true,
      isSuspended: false,
      suspensionReason: null,
      createdAt: now,
      updatedAt: now,
    };

    const sampleTable: Table = {
      id: tableId,
      restaurantId,
      tableNumber: 'T-04',
      sectionName: 'Patio',
      seats: 4,
      isActive: true,
      isReserved: false,
      reservationName: null,
      reservationPartySize: null,
      reservationTime: null,
      reservationNote: null,
      createdAt: now,
      updatedAt: now,
    };

    const sampleTakeawayDto: OrderDTO = {
      id: orderId,
      restaurantId,
      tableId: null,
      tableNumber: null,
      tableSessionId: null,
      orderNumber: 'ORD-0040',
      tokenNumber: 'TK-07',
      idempotencyKey: 'tk-07-key',
      orderType: 'takeaway',
      placedBy: 'waiter',
      placedByUserId: waiterUserId,
      guestName: 'Kabir',
      guestNotes: null,
      status: 'ready',
      paymentMode: 'counter',
      paymentStatus: 'unpaid',
      subtotalPaise: 40000,
      gstRateBps: 500,
      cgstPaise: 1000,
      sgstPaise: 1000,
      taxPaise: 2000,
      discountPaise: 0,
      totalPaise: 42000,
      paidPaise: 0,
      remainingPaise: 42000,
      takeawayCollectedAt: null,
      confirmedAt: nowIso,
      preparingAt: nowIso,
      readyAt: nowIso,
      servedAt: null,
      cancelledAt: null,
      cancelReason: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      items: [],
      payments: [],
    };

    it('serves GET /orders/takeaway-queue to waiter & kitchen while enforcing tenant & module gating', async () => {
      vi.spyOn(orderRepository, 'findTakeawayQueue').mockResolvedValue([sampleTakeawayDto]);

      const waiterRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/orders/takeaway-queue`)
        .set('Authorization', `Bearer ${waiterToken}`);
      expect(waiterRes.status).toBe(200);
      expect(waiterRes.body.orders[0].tokenNumber).toBe('TK-07');

      const kitchenRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/orders/takeaway-queue`)
        .set('Authorization', `Bearer ${kitchenToken}`);
      expect(kitchenRes.status).toBe(200);

      const crossTenantRes = await request(app)
        .get(`/api/v1/admin/restaurants/${otherRestaurantId}/orders/takeaway-queue`)
        .set('Authorization', `Bearer ${waiterToken}`);
      expect(crossTenantRes.status).toBe(403);

      vi.spyOn(entitlementService, 'assertModuleAccess').mockRejectedValueOnce(
        new ModuleNotIncludedError('Ordering'),
      );
      const gatedRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/orders/takeaway-queue`)
        .set('Authorization', `Bearer ${waiterToken}`);
      expect(gatedRes.status).toBe(403);
      expect(gatedRes.body.code).toBe('MODULE_NOT_INCLUDED');
    });

    it('records split payments on POST /orders/:orderId/payments/split and collects takeaway on POST /takeaway/collect', async () => {
      const splitUpdated: OrderDTO = {
        ...sampleTakeawayDto,
        paymentStatus: 'paid',
        paidPaise: 42000,
        remainingPaise: 0,
      };
      vi.spyOn(orderRepository, 'recordSplitPayments').mockResolvedValue(splitUpdated);
      const paymentEventSpy = vi.spyOn(realtimeBus, 'emitOrderPaymentUpdated');

      const splitRes = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/orders/${orderId}/payments/split`)
        .set('Authorization', `Bearer ${waiterToken}`)
        .send({
          mode: 'equal',
          payments: [
            { provider: 'counter_upi', amountPaise: 21000, splitLabel: 'Share 1' },
            { provider: 'counter_cash', amountPaise: 21000, splitLabel: 'Share 2' },
          ],
        });
      expect(splitRes.status).toBe(200);
      expect(splitRes.body.order.paymentStatus).toBe('paid');
      expect(paymentEventSpy).toHaveBeenCalledWith(splitUpdated, 'counter');

      const kitchenDeniedSplit = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/orders/${orderId}/payments/split`)
        .set('Authorization', `Bearer ${kitchenToken}`)
        .send({
          mode: 'equal',
          payments: [{ provider: 'counter_cash', amountPaise: 42000 }],
        });
      expect(kitchenDeniedSplit.status).toBe(403);

      const collectedDto: OrderDTO = {
        ...splitUpdated,
        status: 'served',
        servedAt: nowIso,
        takeawayCollectedAt: nowIso,
      };
      vi.spyOn(orderRepository, 'collectTakeawayOrder').mockResolvedValue({
        before: splitUpdated,
        after: collectedDto,
      });
      const statusEventSpy = vi.spyOn(realtimeBus, 'emitOrderStatusChanged');

      const collectRes = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/orders/${orderId}/takeaway/collect`)
        .set('Authorization', `Bearer ${waiterToken}`)
        .send({});
      expect(collectRes.status).toBe(200);
      expect(collectRes.body.order.status).toBe('served');
      expect(collectRes.body.order.takeawayCollectedAt).toBe(nowIso);
      expect(statusEventSpy).toHaveBeenCalledWith(collectedDto, 'ready');

      const kitchenDeniedCollect = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/orders/${orderId}/takeaway/collect`)
        .set('Authorization', `Bearer ${kitchenToken}`)
        .send({});
      expect(kitchenDeniedCollect.status).toBe(403);
    });

    it('creates partial Razorpay checkout share when diner passes amountPaise & splitLabel', async () => {
      vi.spyOn(razorpayService, 'getPublicKeyId').mockReturnValue('rzp_test_split');
      vi.spyOn(qrTokenRepository, 'findByToken').mockResolvedValue({
        qrToken: {
          id: 'qr-1',
          restaurantId,
          tableId,
          token: 'qr_token_valid',
          isActive: true,
          rotatedAt: null,
          createdAt: now,
        },
        restaurant: sampleRestaurant,
        table: sampleTable,
        enabledModules: ['ordering'],
      });
      const dineInOrder: OrderDTO = {
        ...sampleTakeawayDto,
        tableId,
        tableNumber: 'T-04',
        orderType: 'dine_in',
        tokenNumber: null,
      };
      vi.spyOn(orderRepository, 'findById').mockResolvedValue(dineInOrder);
      const prepareSpy = vi.spyOn(orderRepository, 'prepareRazorpayOrder').mockResolvedValue({
        order: dineInOrder,
        gatewayOrderId: 'order_SplitShare1',
        amountPaise: 21000,
        reusedGatewayOrder: false,
      });

      const res = await request(app)
        .post(`/api/v1/public/orders/${orderId}/payments/razorpay/create`)
        .send({
          token: 'qr_token_valid',
          amountPaise: 21000,
          splitLabel: 'Share 1 of 2',
        });

      expect(res.status).toBe(200);
      expect(res.body.amountPaise).toBe(21000);
      expect(res.body.gatewayOrderId).toBe('order_SplitShare1');
      expect(prepareSpy).toHaveBeenCalledWith(restaurantId, orderId, expect.any(Function), {
        amountPaise: 21000,
        splitLabel: 'Share 1 of 2',
      });
    });
  });
});
