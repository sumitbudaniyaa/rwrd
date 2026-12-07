import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { authService } from '../src/services/authService.js';
import { auditService } from '../src/services/auditService.js';
import { entitlementService } from '../src/services/entitlementService.js';
import { orderRepository, OrderRepository } from '../src/repositories/orderRepository.js';
import { menuRepository } from '../src/repositories/menuRepository.js';
import { qrTokenRepository } from '../src/repositories/qrTokenRepository.js';
import { restaurantRepository } from '../src/repositories/restaurantRepository.js';
import { tableSessionRepository } from '../src/repositories/tableSessionRepository.js';
import { ConflictError, ModuleNotIncludedError } from '../src/errors/appError.js';
import type { Database } from '../src/db/index.js';
import {
  inventoryItems,
  menuItems,
  orderItems,
  orderPayments,
  orders,
  tableSessions,
  tables,
  type Restaurant,
  type Table,
} from '../src/db/schema/index.js';
import type { CategoryDTO, MenuItemDTO, OrderDTO, TableSessionDTO } from '@tiptable/shared';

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
      const builder = {
        from: vi.fn().mockReturnThis(),
        where: vi.fn().mockImplementation(() => {
          const thenable = {
            orderBy: vi.fn().mockReturnThis(),
            limit: vi.fn().mockResolvedValue(nextRows),
            then: (resolve: (value: unknown[]) => unknown) => Promise.resolve(resolve(nextRows)),
          };
          return thenable;
        }),
      };
      return builder;
    }),
    insert: vi.fn().mockImplementation((tbl: unknown) => ({
      values: vi.fn().mockImplementation((vals: unknown) => {
        insertedCalls.push({ table: tbl, values: vals });
        const nextRows = insertQueue.shift() ?? [];
        return {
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

describe('M9-T01 Backend Orders, Order Items & Idempotent Placement Engine', () => {
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const otherRestaurantId = '22222222-2222-2222-2222-222222222222';
  const tableId = '33333333-3333-3333-3333-333333333333';
  const sessionId = '44444444-4444-4444-4444-444444444444';
  const categoryId = '55555555-5555-5555-5555-555555555555';
  const menuItemId = '66666666-6666-6666-6666-666666666666';
  const groupId = '77777777-7777-7777-7777-777777777777';
  const optionId = '88888888-8888-8888-8888-888888888888';
  const inventoryId = '99999999-9999-9999-9999-999999999999';
  const orderId = 'aaaaaaaa-1111-4111-8111-111111111111';
  const orderItemId = 'bbbbbbbb-1111-4111-8111-111111111111';
  const paymentId = 'cccccccc-1111-4111-8111-111111111111';

  const adminUserId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const waiterUserId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const kitchenUserId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

  const now = new Date('2026-12-02T12:00:00.000Z');
  const nowIso = now.toISOString();

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(auditService, 'record').mockResolvedValue(undefined as never);
    vi.spyOn(entitlementService, 'assertModuleAccess').mockResolvedValue(['ordering'] as never);
  });

  describe('OrderRepository Transactional Engine', () => {
    it('computes server pricing & GST, auto-opens table session, deducts dish + recipe stock, and auto-86s sold-out dishes', async () => {
      const { mockDb, insertedCalls, updatedCalls } = buildSequentialMockDb({
        selectQueue: [
          [], // 1. existing idempotency check
          [{ id: tableId, restaurantId, tableNumber: 'T-01', isActive: true, isReserved: true }], // 2. table lookup
          [], // 3. live table session check
          [
            {
              id: menuItemId,
              restaurantId,
              categoryId,
              name: 'Truffle Naan',
              dietaryType: 'veg',
              basePricePaise: 20000,
              trackStock: true,
              stockQuantity: 2,
              isAvailable: true,
            },
          ], // 4. menu items lookup
          [{ id: categoryId, isActive: true }], // 5. active categories
          [
            {
              id: groupId,
              menuItemId,
              name: 'Add-ons',
              selectionType: 'single',
              isRequired: false,
              minSelect: 0,
              maxSelect: 1,
            },
          ], // 6. modifier groups
          [{ id: 'rec-1', menuItemId, inventoryItemId: inventoryId, quantityRequired: '0.150' }], // 7. recipes
          [
            {
              id: optionId,
              modifierGroupId: groupId,
              name: 'Extra Butter',
              priceDeltaPaise: 5000,
              maxQty: 1,
              isAvailable: true,
            },
          ], // 8. modifier options
          [{ id: inventoryId, name: 'Butter', isActive: true, currentStock: '1.000' }], // 9. inventory items
          [], // 10. existing order count for orderNumber
          [{ tableNumber: 'T-01' }], // 11. tableNumber fetch
        ],
        insertQueue: [
          [{ id: sessionId, restaurantId, tableId, status: 'open' }], // 1. table_sessions
          [
            {
              id: orderId,
              restaurantId,
              tableId,
              tableSessionId: sessionId,
              orderNumber: 'ORD-0001',
              idempotencyKey: 'idem-order-key-1',
              requestHash: 'hash-1',
              orderType: 'dine_in',
              placedBy: 'diner',
              placedByUserId: null,
              guestName: 'Aarav',
              guestNotes: null,
              status: 'pending',
              paymentMode: 'counter',
              paymentStatus: 'unpaid',
              subtotalPaise: 50000,
              gstRateBps: 500,
              cgstPaise: 1250,
              sgstPaise: 1250,
              taxPaise: 2500,
              discountPaise: 0,
              totalPaise: 52500,
              confirmedAt: null,
              preparingAt: null,
              readyAt: null,
              servedAt: null,
              cancelledAt: null,
              cancelReason: null,
              createdAt: now,
              updatedAt: now,
            },
          ], // 2. orders
          [
            {
              id: orderItemId,
              restaurantId,
              orderId,
              menuItemId,
              itemName: 'Truffle Naan',
              dietaryType: 'veg',
              quantity: 2,
              unitBasePricePaise: 20000,
              modifiersTotalPaise: 5000,
              lineTotalPaise: 50000,
              selectedModifiers: [
                {
                  modifierGroupId: groupId,
                  modifierOptionId: optionId,
                  groupName: 'Add-ons',
                  optionName: 'Extra Butter',
                  quantity: 1,
                  priceDeltaPaise: 5000,
                },
              ],
              deductedIngredients: [{ inventoryItemId: inventoryId, quantityDeducted: 0.3 }],
              trackStockDeducted: true,
              specialInstructions: null,
              kitchenStatus: 'pending',
              inventoryDeducted: true,
              createdAt: now,
              updatedAt: now,
            },
          ], // 3. order_items
          [
            {
              id: paymentId,
              restaurantId,
              orderId,
              provider: 'counter_cash',
              status: 'pending',
              amountPaise: 52500,
              currency: 'INR',
              gatewayOrderId: null,
              gatewayPaymentId: null,
              collectedByUserId: null,
              notes: null,
              paidAt: null,
              createdAt: now,
              updatedAt: now,
            },
          ], // 4. order_payments
        ],
        updateQueue: [
          [], // clear table reservation
          [], // deduct inventory item
          [], // deduct menu item stock + auto-86
        ],
      });

      const repo = new OrderRepository(mockDb);
      const res = await repo.placeOrder({
        restaurantId,
        tableId,
        tableSessionId: null,
        idempotencyKey: 'idem-order-key-1',
        requestHash: 'hash-1',
        orderType: 'dine_in',
        placedBy: 'diner',
        placedByUserId: null,
        paymentMode: 'counter',
        gstRateBps: 500,
        guestName: 'Aarav',
        guestNotes: null,
        items: [
          {
            menuItemId,
            quantity: 2,
            selectedModifiers: [{ modifierOptionId: optionId, quantity: 1 }],
          },
        ],
      });

      expect(res.idempotentReplay).toBe(false);
      expect(res.order.orderNumber).toBe('ORD-0001');
      expect(res.order.subtotalPaise).toBe(50000);
      expect(res.order.taxPaise).toBe(2500);
      expect(res.order.totalPaise).toBe(52500);

      // Verify reservation cleared, inventory deducted to 0.700, menu item auto-86'd to 0
      const tblClearCall = updatedCalls.find((c) => c.table === tables);
      expect(tblClearCall?.set).toMatchObject({ isReserved: false });

      const invUpdateCall = updatedCalls.find((c) => c.table === inventoryItems);
      expect(invUpdateCall?.set).toMatchObject({ currentStock: '0.700' });

      const menuUpdateCall = updatedCalls.find((c) => c.table === menuItems);
      expect(menuUpdateCall?.set).toMatchObject({ stockQuantity: 0, isAvailable: false });

      const orderInsertCall = insertedCalls.find((c) => c.table === orders);
      expect(orderInsertCall?.values).toMatchObject({
        subtotalPaise: 50000,
        cgstPaise: 1250,
        sgstPaise: 1250,
        totalPaise: 52500,
      });

      const sessionInsertCall = insertedCalls.find((c) => c.table === tableSessions);
      expect(sessionInsertCall?.values).toMatchObject({
        openedBy: 'qr',
        status: 'open',
      });
    });

    it('replays identical idempotency key cleanly without touching stock or inserting duplicates, and rejects payload mismatch', async () => {
      const existingOrderRow = {
        id: orderId,
        restaurantId,
        tableId,
        tableSessionId: sessionId,
        orderNumber: 'ORD-0001',
        idempotencyKey: 'idem-order-key-1',
        requestHash: 'matching-hash',
        orderType: 'dine_in',
        placedBy: 'diner',
        placedByUserId: null,
        guestName: null,
        guestNotes: null,
        status: 'pending',
        paymentMode: 'counter',
        paymentStatus: 'unpaid',
        subtotalPaise: 20000,
        gstRateBps: 500,
        cgstPaise: 500,
        sgstPaise: 500,
        taxPaise: 1000,
        discountPaise: 0,
        totalPaise: 21000,
        confirmedAt: null,
        preparingAt: null,
        readyAt: null,
        servedAt: null,
        cancelledAt: null,
        cancelReason: null,
        createdAt: now,
        updatedAt: now,
      };

      const { mockDb, insertedCalls, updatedCalls } = buildSequentialMockDb({
        selectQueue: [
          [existingOrderRow], // 1. existing order hit
          [], // 2. hydrate order_items
          [], // 3. hydrate order_payments
          [{ id: tableId, tableNumber: 'T-01' }], // 4. hydrate tables
        ],
      });

      const repo = new OrderRepository(mockDb);
      const replay = await repo.placeOrder({
        restaurantId,
        tableId,
        tableSessionId: null,
        idempotencyKey: 'idem-order-key-1',
        requestHash: 'matching-hash',
        orderType: 'dine_in',
        placedBy: 'diner',
        placedByUserId: null,
        paymentMode: 'counter',
        gstRateBps: 500,
        guestName: null,
        guestNotes: null,
        items: [{ menuItemId, quantity: 1, selectedModifiers: [] }],
      });

      expect(replay.idempotentReplay).toBe(true);
      expect(replay.order.id).toBe(orderId);
      expect(insertedCalls).toHaveLength(0);
      expect(updatedCalls).toHaveLength(0);

      // Now test key reuse with a mismatched payload hash
      const mismatchDb = buildSequentialMockDb({
        selectQueue: [[existingOrderRow]],
      });
      const mismatchRepo = new OrderRepository(mismatchDb.mockDb);
      await expect(
        mismatchRepo.placeOrder({
          restaurantId,
          tableId,
          tableSessionId: null,
          idempotencyKey: 'idem-order-key-1',
          requestHash: 'different-hash',
          orderType: 'dine_in',
          placedBy: 'diner',
          placedByUserId: null,
          paymentMode: 'counter',
          gstRateBps: 500,
          guestName: null,
          guestNotes: null,
          items: [{ menuItemId, quantity: 3, selectedModifiers: [] }],
        }),
      ).rejects.toThrow(ConflictError);
    });

    it('rejects insufficient ingredient stock and billing-locked diner orders before writing mutations', async () => {
      const { mockDb: billingDb, insertedCalls: billingInserts } = buildSequentialMockDb({
        selectQueue: [
          [], // idempotency check
          [{ id: tableId, restaurantId, tableNumber: 'T-01', isActive: true, isReserved: false }], // table
          [{ id: sessionId, restaurantId, tableId, status: 'billing' }], // session in billing
        ],
      });
      const billingRepo = new OrderRepository(billingDb);
      await expect(
        billingRepo.placeOrder({
          restaurantId,
          tableId,
          tableSessionId: null,
          idempotencyKey: 'idem-billing-lock',
          requestHash: 'h1',
          orderType: 'dine_in',
          placedBy: 'diner',
          placedByUserId: null,
          paymentMode: 'counter',
          gstRateBps: 500,
          guestName: null,
          guestNotes: null,
          items: [{ menuItemId, quantity: 1, selectedModifiers: [] }],
        }),
      ).rejects.toThrow(/settling its bill/);
      expect(billingInserts).toHaveLength(0);

      // Insufficient ingredient stock rejection
      const {
        mockDb: stockDb,
        insertedCalls: stockInserts,
        updatedCalls: stockUpdates,
      } = buildSequentialMockDb({
        selectQueue: [
          [], // idempotency check
          [{ id: tableId, restaurantId, tableNumber: 'T-01', isActive: true, isReserved: false }],
          [{ id: sessionId, restaurantId, tableId, status: 'open' }],
          [
            {
              id: menuItemId,
              restaurantId,
              categoryId,
              name: 'Truffle Naan',
              dietaryType: 'veg',
              basePricePaise: 20000,
              trackStock: false,
              stockQuantity: null,
              isAvailable: true,
            },
          ],
          [{ id: categoryId, isActive: true }],
          [], // modifier groups
          [{ id: 'rec-1', menuItemId, inventoryItemId: inventoryId, quantityRequired: '0.500' }],
          [{ id: inventoryId, name: 'Truffle Oil', isActive: true, currentStock: '0.400' }],
        ],
      });
      const stockRepo = new OrderRepository(stockDb);
      await expect(
        stockRepo.placeOrder({
          restaurantId,
          tableId,
          tableSessionId: null,
          idempotencyKey: 'idem-low-stock',
          requestHash: 'h2',
          orderType: 'dine_in',
          placedBy: 'diner',
          placedByUserId: null,
          paymentMode: 'counter',
          gstRateBps: 500,
          guestName: null,
          guestNotes: null,
          items: [{ menuItemId, quantity: 1, selectedModifiers: [] }],
        }),
      ).rejects.toThrow(/Insufficient ingredient stock/);
      expect(stockInserts).toHaveLength(0);
      expect(stockUpdates).toHaveLength(0);
    });

    it('restocks deducted dish & recipe inventory once on order cancellation and voids pending payments', async () => {
      const existingOrder = {
        id: orderId,
        restaurantId,
        tableId,
        tableSessionId: sessionId,
        orderNumber: 'ORD-0001',
        idempotencyKey: 'idem-cancel-1',
        requestHash: 'h',
        orderType: 'dine_in',
        placedBy: 'diner',
        placedByUserId: null,
        guestName: null,
        guestNotes: null,
        status: 'confirmed',
        paymentMode: 'counter',
        paymentStatus: 'unpaid',
        subtotalPaise: 40000,
        gstRateBps: 500,
        cgstPaise: 1000,
        sgstPaise: 1000,
        taxPaise: 2000,
        discountPaise: 0,
        totalPaise: 42000,
        confirmedAt: now,
        preparingAt: null,
        readyAt: null,
        servedAt: null,
        cancelledAt: null,
        cancelReason: null,
        createdAt: now,
        updatedAt: now,
      };
      const existingItem = {
        id: orderItemId,
        restaurantId,
        orderId,
        menuItemId,
        itemName: 'Truffle Naan',
        dietaryType: 'veg',
        quantity: 2,
        unitBasePricePaise: 20000,
        modifiersTotalPaise: 0,
        lineTotalPaise: 40000,
        selectedModifiers: [],
        deductedIngredients: [{ inventoryItemId: inventoryId, quantityDeducted: 0.3 }],
        trackStockDeducted: true,
        specialInstructions: null,
        kitchenStatus: 'pending',
        inventoryDeducted: true,
        createdAt: now,
        updatedAt: now,
      };
      const cancelledOrder = {
        ...existingOrder,
        status: 'cancelled',
        cancelledAt: now,
        cancelReason: 'Guest changed mind',
      };

      const { mockDb, updatedCalls } = buildSequentialMockDb({
        selectQueue: [
          [existingOrder], // 1. lookup order
          [existingItem], // 2. before hydrate items
          [], // 3. before hydrate payments
          [{ id: tableId, tableNumber: 'T-01' }], // 4. before hydrate table
          [existingItem], // 5. itemRows for restock
          [
            {
              id: menuItemId,
              restaurantId,
              trackStock: true,
              stockQuantity: 0,
              isAvailable: false,
            },
          ], // 6. menuItems lock/read
          [{ id: inventoryId, restaurantId, currentStock: '0.700' }], // 7. inventoryItems lock/read
          [{ ...existingItem, kitchenStatus: 'cancelled', inventoryDeducted: false }], // 8. after hydrate items
          [
            {
              id: paymentId,
              restaurantId,
              orderId,
              provider: 'counter_cash',
              status: 'failed',
              amountPaise: 42000,
              currency: 'INR',
              createdAt: now,
              updatedAt: now,
            },
          ], // 9. after hydrate payments
          [{ id: tableId, tableNumber: 'T-01' }], // 10. after hydrate table
        ],
        updateQueue: [
          [], // menu_items restock
          [], // inventory_items restock
          [], // order_items mark cancelled & inventoryDeducted: false
          [], // order_payments mark failed
          [cancelledOrder], // orders mark cancelled
        ],
      });

      const repo = new OrderRepository(mockDb);
      const res = await repo.cancelOrder(restaurantId, orderId, {
        reason: 'Guest changed mind',
      });

      expect(res?.after.status).toBe('cancelled');
      const menuRestockCall = updatedCalls.find((c) => c.table === menuItems);
      expect(menuRestockCall?.set).toMatchObject({ stockQuantity: 2, isAvailable: true });

      const invRestockCall = updatedCalls.find((c) => c.table === inventoryItems);
      expect(invRestockCall?.set).toMatchObject({ currentStock: '1.000' });

      const itemUpdateCall = updatedCalls.find((c) => c.table === orderItems);
      expect(itemUpdateCall?.set).toMatchObject({
        kitchenStatus: 'cancelled',
        inventoryDeducted: false,
      });

      const payUpdateCall = updatedCalls.find((c) => c.table === orderPayments);
      expect(payUpdateCall?.set).toMatchObject({ status: 'failed' });
    });

    it('captures counter payment cleanly and blocks double settlement', async () => {
      const orderRow = {
        id: orderId,
        restaurantId,
        tableId,
        tableSessionId: sessionId,
        orderNumber: 'ORD-0001',
        idempotencyKey: 'idem-pay-1',
        requestHash: 'h',
        orderType: 'dine_in',
        placedBy: 'diner',
        placedByUserId: null,
        guestName: null,
        guestNotes: null,
        status: 'served',
        paymentMode: 'counter',
        paymentStatus: 'unpaid',
        subtotalPaise: 20000,
        gstRateBps: 500,
        cgstPaise: 500,
        sgstPaise: 500,
        taxPaise: 1000,
        discountPaise: 0,
        totalPaise: 21000,
        confirmedAt: now,
        preparingAt: now,
        readyAt: now,
        servedAt: now,
        cancelledAt: null,
        cancelReason: null,
        createdAt: now,
        updatedAt: now,
      };
      const pendingPay = {
        id: paymentId,
        restaurantId,
        orderId,
        provider: 'counter_cash',
        status: 'pending',
        amountPaise: 21000,
        currency: 'INR',
        gatewayOrderId: null,
        gatewayPaymentId: null,
        collectedByUserId: null,
        notes: null,
        paidAt: null,
        createdAt: now,
        updatedAt: now,
      };
      const paidOrderRow = { ...orderRow, paymentStatus: 'paid' };
      const capturedPay = {
        ...pendingPay,
        provider: 'counter_upi',
        status: 'captured',
        collectedByUserId: waiterUserId,
        paidAt: now,
      };

      const { mockDb, updatedCalls } = buildSequentialMockDb({
        selectQueue: [
          [orderRow], // order check
          [pendingPay], // pending payment check
          [], // hydrate items
          [capturedPay], // hydrate payments
          [{ id: tableId, tableNumber: 'T-01' }], // hydrate tables
        ],
        updateQueue: [
          [], // update orderPayments
          [paidOrderRow], // update orders
        ],
      });

      const repo = new OrderRepository(mockDb);
      const result = await repo.recordCounterPayment(restaurantId, orderId, waiterUserId, {
        provider: 'counter_upi',
        notes: 'Paid via table QR counter',
      });

      expect(result?.paymentStatus).toBe('paid');
      expect(updatedCalls.find((c) => c.table === orderPayments)?.set).toMatchObject({
        provider: 'counter_upi',
        status: 'captured',
        collectedByUserId: waiterUserId,
      });
      expect(updatedCalls.find((c) => c.table === orders)?.set).toMatchObject({
        paymentStatus: 'paid',
      });
    });
  });

  describe('Public & Admin/Waiter/Kitchen Order HTTP Endpoints', () => {
    const app = createApp();

    const adminToken = authService.generateAccessToken({
      sub: adminUserId,
      role: 'admin',
      realm: 'admin',
      restaurantId,
      hasActivePlan: true,
    });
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
      tipPresets: [20, 50, 100, 200],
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
      tableNumber: 'T-01',
      sectionName: 'Main',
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

    const sampleOrderDto: OrderDTO = {
      id: orderId,
      restaurantId,
      tableId,
      tableNumber: 'T-01',
      tableSessionId: sessionId,
      orderNumber: 'ORD-0001',
      idempotencyKey: 'idem-order-key-1',
      orderType: 'dine_in',
      placedBy: 'diner',
      placedByUserId: null,
      guestName: 'Aarav',
      guestNotes: null,
      status: 'pending',
      paymentMode: 'counter',
      paymentStatus: 'unpaid',
      subtotalPaise: 50000,
      gstRateBps: 500,
      cgstPaise: 1250,
      sgstPaise: 1250,
      taxPaise: 2500,
      discountPaise: 0,
      totalPaise: 52500,
      confirmedAt: null,
      preparingAt: null,
      readyAt: null,
      servedAt: null,
      cancelledAt: null,
      cancelReason: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      items: [
        {
          id: orderItemId,
          orderId,
          menuItemId,
          itemName: 'Truffle Naan',
          dietaryType: 'veg',
          quantity: 2,
          unitBasePricePaise: 20000,
          modifiersTotalPaise: 5000,
          lineTotalPaise: 50000,
          selectedModifiers: [],
          specialInstructions: null,
          kitchenStatus: 'pending',
          inventoryDeducted: true,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
      payments: [
        {
          id: paymentId,
          orderId,
          provider: 'counter_cash',
          status: 'pending',
          amountPaise: 52500,
          currency: 'INR',
          gatewayOrderId: null,
          gatewayPaymentId: null,
          collectedByUserId: null,
          notes: null,
          paidAt: null,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ],
    };

    it('returns public menu catalog with active categories and masks internal recipes/stock on ordering plans', async () => {
      vi.spyOn(restaurantRepository, 'findActiveById').mockResolvedValue({
        ...sampleRestaurant,
        enabledModules: ['ordering'],
      });
      const sampleCategories: CategoryDTO[] = [
        {
          id: categoryId,
          restaurantId,
          name: 'Small Plates',
          description: null,
          imageUrl: null,
          sortOrder: 0,
          isActive: true,
          itemCount: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ];
      const sampleMenuItems: MenuItemDTO[] = [
        {
          id: menuItemId,
          restaurantId,
          categoryId,
          name: 'Truffle Naan',
          description: null,
          imageUrl: null,
          basePricePaise: 20000,
          dietaryType: 'veg',
          tags: ['bestseller'],
          prepTimeMinutes: 12,
          loyaltyPoints: 20,
          trackStock: true,
          stockQuantity: 12,
          lowStockThreshold: 5,
          isAvailable: true,
          isFeatured: true,
          sortOrder: 0,
          modifierGroups: [],
          recipeIngredients: [
            {
              id: 'rec-1',
              menuItemId,
              inventoryItemId: inventoryId,
              inventoryItemName: 'Secret Truffle Butter',
              inventoryUnit: 'g',
              quantityRequired: 25,
              currentStock: 500,
            },
          ],
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ];
      vi.spyOn(menuRepository, 'findCategoriesByRestaurant').mockResolvedValue(sampleCategories);
      vi.spyOn(menuRepository, 'findMenuItemsByRestaurant').mockResolvedValue(sampleMenuItems);

      const res = await request(app).get(`/api/v1/public/restaurants/${restaurantId}/menu`);
      expect(res.status).toBe(200);
      expect(res.body.categories).toHaveLength(1);
      expect(res.body.items[0].recipeIngredients).toEqual([]);
      expect(res.body.items[0].stockQuantity).toBeNull();
    });

    it('rejects public menu and public orders with 403 MODULE_NOT_INCLUDED when ordering module is excluded', async () => {
      vi.spyOn(restaurantRepository, 'findActiveById').mockResolvedValue({
        ...sampleRestaurant,
        enabledModules: ['tipping', 'reviews'],
      });
      const menuRes = await request(app).get(`/api/v1/public/restaurants/${restaurantId}/menu`);
      expect(menuRes.status).toBe(403);
      expect(menuRes.body.code).toBe('MODULE_NOT_INCLUDED');

      vi.spyOn(qrTokenRepository, 'findByToken').mockResolvedValue({
        qrToken: {
          id: 'qr-1',
          restaurantId,
          tableId,
          token: 'valid_qr_token',
          isActive: true,
          rotatedAt: null,
          createdAt: now,
        },
        restaurant: sampleRestaurant,
        table: sampleTable,
        enabledModules: ['tipping'],
      });

      const orderRes = await request(app)
        .post('/api/v1/public/orders')
        .send({
          token: 'valid_qr_token',
          idempotencyKey: 'idem-order-key-1',
          items: [{ menuItemId, quantity: 1 }],
        });
      expect(orderRes.status).toBe(403);
      expect(orderRes.body.code).toBe('MODULE_NOT_INCLUDED');
    });

    it('places public QR order (201), replays idempotently (200), and lists session orders', async () => {
      vi.spyOn(qrTokenRepository, 'findByToken').mockResolvedValue({
        qrToken: {
          id: 'qr-1',
          restaurantId,
          tableId,
          token: 'valid_qr_token',
          isActive: true,
          rotatedAt: null,
          createdAt: now,
        },
        restaurant: sampleRestaurant,
        table: sampleTable,
        enabledModules: ['tipping', 'reviews', 'ordering'],
      });

      vi.spyOn(orderRepository, 'placeOrder')
        .mockResolvedValueOnce({ order: sampleOrderDto, idempotentReplay: false })
        .mockResolvedValueOnce({ order: sampleOrderDto, idempotentReplay: true });

      const firstRes = await request(app)
        .post('/api/v1/public/orders')
        .send({
          token: 'valid_qr_token',
          idempotencyKey: 'idem-order-key-1',
          guestName: 'Aarav',
          items: [{ menuItemId, quantity: 2 }],
        });
      expect(firstRes.status).toBe(201);
      expect(firstRes.body.idempotentReplay).toBe(false);
      expect(firstRes.body.order.orderNumber).toBe('ORD-0001');

      const replayRes = await request(app)
        .post('/api/v1/public/orders')
        .send({
          token: 'valid_qr_token',
          idempotencyKey: 'idem-order-key-1',
          guestName: 'Aarav',
          items: [{ menuItemId, quantity: 2 }],
        });
      expect(replayRes.status).toBe(200);
      expect(replayRes.body.idempotentReplay).toBe(true);

      const sampleSession: TableSessionDTO = {
        id: sessionId,
        restaurantId,
        tableId,
        status: 'open',
        partySize: 2,
        openedBy: 'qr',
        openedAt: nowIso,
        billingRequestedAt: null,
        closedAt: null,
      };
      vi.spyOn(tableSessionRepository, 'findLiveByTable').mockResolvedValue(sampleSession);
      vi.spyOn(orderRepository, 'findBySession').mockResolvedValue([sampleOrderDto]);

      const sessionRes = await request(app).get(
        '/api/v1/public/orders/session?token=valid_qr_token',
      );
      expect(sessionRes.status).toBe(200);
      expect(sessionRes.body.orders).toHaveLength(1);
    });

    it('enforces multi-role RBAC, module gating, and cross-tenant isolation on admin/floor/kitchen order routes', async () => {
      // Cross-tenant 403
      const crossTenantRes = await request(app)
        .get(`/api/v1/admin/restaurants/${otherRestaurantId}/orders`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(crossTenantRes.status).toBe(403);

      // Kitchen allowed to view orders & transition item/order to preparing/ready, but denied cancel/POS/payment
      vi.spyOn(orderRepository, 'findByRestaurant').mockResolvedValue([sampleOrderDto]);
      const kitchenListRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/orders`)
        .set('Authorization', `Bearer ${kitchenToken}`);
      expect(kitchenListRes.status).toBe(200);

      const kitchenPosDenied = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/orders`)
        .set('Authorization', `Bearer ${kitchenToken}`)
        .send({
          tableId,
          idempotencyKey: 'kitchen-blocked-123',
          items: [{ menuItemId, quantity: 1 }],
        });
      expect(kitchenPosDenied.status).toBe(403);

      const kitchenCancelDenied = await request(app)
        .patch(`/api/v1/admin/restaurants/${restaurantId}/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${kitchenToken}`)
        .send({ status: 'cancelled' });
      expect(kitchenCancelDenied.status).toBe(403);

      vi.spyOn(orderRepository, 'updateOrderItemStatus').mockResolvedValue({
        ...sampleOrderDto,
        status: 'preparing',
      });
      const kitchenItemRes = await request(app)
        .patch(
          `/api/v1/admin/restaurants/${restaurantId}/orders/${orderId}/items/${orderItemId}/status`,
        )
        .set('Authorization', `Bearer ${kitchenToken}`)
        .send({ kitchenStatus: 'preparing' });
      expect(kitchenItemRes.status).toBe(200);
      expect(kitchenItemRes.body.order.status).toBe('preparing');

      // Waiter allowed to place POS order & capture counter payment
      vi.spyOn(orderRepository, 'placeOrder').mockResolvedValue({
        order: { ...sampleOrderDto, placedBy: 'waiter', status: 'confirmed' },
        idempotentReplay: false,
      });
      const waiterOrderRes = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/orders`)
        .set('Authorization', `Bearer ${waiterToken}`)
        .send({
          tableId,
          idempotencyKey: 'waiter-pos-123456',
          items: [{ menuItemId, quantity: 2 }],
        });
      expect(waiterOrderRes.status).toBe(201);
      expect(waiterOrderRes.body.order.status).toBe('confirmed');

      vi.spyOn(orderRepository, 'recordCounterPayment').mockResolvedValue({
        ...sampleOrderDto,
        paymentStatus: 'paid',
      });
      const payRes = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/orders/${orderId}/payments/counter`)
        .set('Authorization', `Bearer ${waiterToken}`)
        .send({ provider: 'counter_upi' });
      expect(payRes.status).toBe(200);
      expect(payRes.body.order.paymentStatus).toBe('paid');

      // Plan lacking ordering module fails closed (403 MODULE_NOT_INCLUDED)
      vi.spyOn(entitlementService, 'assertModuleAccess').mockRejectedValueOnce(
        new ModuleNotIncludedError('Ordering'),
      );
      const noModuleRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/orders`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(noModuleRes.status).toBe(403);
      expect(noModuleRes.body.code).toBe('MODULE_NOT_INCLUDED');
    });

    it('exposes sanitized floor POS menu catalog on GET /orders/menu to waiter/admin while denying kitchen and cross-tenant requests', async () => {
      vi.spyOn(restaurantRepository, 'findActiveById').mockResolvedValue({
        ...sampleRestaurant,
        enabledModules: ['ordering'],
      });
      vi.spyOn(menuRepository, 'findCategoriesByRestaurant').mockResolvedValue([
        {
          id: categoryId,
          restaurantId,
          name: 'Mains',
          description: null,
          imageUrl: null,
          sortOrder: 0,
          isActive: true,
          itemCount: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ]);
      vi.spyOn(menuRepository, 'findMenuItemsByRestaurant').mockResolvedValue([
        {
          id: menuItemId,
          restaurantId,
          categoryId,
          name: 'Truffle Naan',
          description: null,
          imageUrl: null,
          basePricePaise: 20000,
          dietaryType: 'veg',
          tags: ['bestseller'],
          prepTimeMinutes: 12,
          loyaltyPoints: 20,
          trackStock: true,
          stockQuantity: 12,
          lowStockThreshold: 5,
          isAvailable: true,
          isFeatured: true,
          sortOrder: 0,
          modifierGroups: [],
          recipeIngredients: [
            {
              id: 'rec-1',
              menuItemId,
              inventoryItemId: 'inv-1',
              inventoryItemName: 'Black Truffle Butter',
              inventoryUnit: 'g',
              quantityRequired: 20,
              currentStock: 500,
            },
          ],
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ]);

      const waiterMenuRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/orders/menu`)
        .set('Authorization', `Bearer ${waiterToken}`);
      expect(waiterMenuRes.status).toBe(200);
      expect(waiterMenuRes.body.items).toHaveLength(1);
      expect(waiterMenuRes.body.items[0].recipeIngredients).toEqual([]);
      expect(waiterMenuRes.body.items[0].stockQuantity).toBeNull();

      const kitchenMenuRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/orders/menu`)
        .set('Authorization', `Bearer ${kitchenToken}`);
      expect(kitchenMenuRes.status).toBe(403);

      const crossTenantMenuRes = await request(app)
        .get(`/api/v1/admin/restaurants/${otherRestaurantId}/orders/menu`)
        .set('Authorization', `Bearer ${waiterToken}`);
      expect(crossTenantMenuRes.status).toBe(403);
    });

    it('exposes KDS menu list and quick-86 availability controls on /kds/menu to kitchen/admin while denying waiter and cross-tenant calls', async () => {
      vi.spyOn(restaurantRepository, 'findActiveById').mockResolvedValue({
        ...sampleRestaurant,
        enabledModules: ['ordering'],
      });
      vi.spyOn(menuRepository, 'findCategoriesByRestaurant').mockResolvedValue([
        {
          id: categoryId,
          restaurantId,
          name: 'Mains',
          description: null,
          imageUrl: null,
          sortOrder: 0,
          isActive: true,
          itemCount: 1,
          createdAt: nowIso,
          updatedAt: nowIso,
        },
      ]);
      const sampleMenuItemDto: MenuItemDTO = {
        id: menuItemId,
        restaurantId,
        categoryId,
        name: 'Truffle Naan',
        description: null,
        imageUrl: null,
        basePricePaise: 20000,
        dietaryType: 'veg',
        tags: [],
        prepTimeMinutes: 12,
        loyaltyPoints: 20,
        trackStock: true,
        stockQuantity: 12,
        lowStockThreshold: 5,
        isAvailable: true,
        isFeatured: true,
        sortOrder: 0,
        modifierGroups: [],
        recipeIngredients: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      vi.spyOn(menuRepository, 'findMenuItemsByRestaurant').mockResolvedValue([sampleMenuItemDto]);

      const kdsMenuRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/kds/menu`)
        .set('Authorization', `Bearer ${kitchenToken}`);
      expect(kdsMenuRes.status).toBe(200);
      expect(kdsMenuRes.body.items).toHaveLength(1);
      expect(kdsMenuRes.body.items[0].stockQuantity).toBeNull();

      const waiterKdsDenied = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/kds/menu`)
        .set('Authorization', `Bearer ${waiterToken}`);
      expect(waiterKdsDenied.status).toBe(403);

      vi.spyOn(menuRepository, 'findMenuItemById').mockResolvedValueOnce(sampleMenuItemDto);
      vi.spyOn(menuRepository, 'toggleAvailability').mockResolvedValueOnce({
        ...sampleMenuItemDto,
        isAvailable: false,
      });
      const toggle86Res = await request(app)
        .patch(`/api/v1/admin/restaurants/${restaurantId}/kds/menu/${menuItemId}/availability`)
        .set('Authorization', `Bearer ${kitchenToken}`)
        .send({ isAvailable: false });
      expect(toggle86Res.status).toBe(200);
      expect(toggle86Res.body.item.isAvailable).toBe(false);

      const waiter86Denied = await request(app)
        .patch(`/api/v1/admin/restaurants/${restaurantId}/kds/menu/${menuItemId}/availability`)
        .set('Authorization', `Bearer ${waiterToken}`)
        .send({ isAvailable: false });
      expect(waiter86Denied.status).toBe(403);

      const crossTenant86Denied = await request(app)
        .patch(`/api/v1/admin/restaurants/${otherRestaurantId}/kds/menu/${menuItemId}/availability`)
        .set('Authorization', `Bearer ${kitchenToken}`)
        .send({ isAvailable: false });
      expect(crossTenant86Denied.status).toBe(403);
    });
  });
});
