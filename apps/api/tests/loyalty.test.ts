import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { DPDP_LOYALTY_CONSENT_VERSION } from '@tiptable/shared';
import { createApp } from '../src/app.js';
import { db, type Database } from '../src/db/index.js';
import { dinerLoyaltyProfiles, loyaltyTransactions, restaurants } from '../src/db/schema/index.js';
import { OrderRepository } from '../src/repositories/orderRepository.js';
import { loyaltyRepository } from '../src/repositories/loyaltyRepository.js';
import { qrTokenRepository, type ResolvedQrToken } from '../src/repositories/qrTokenRepository.js';
import { auditService } from '../src/services/auditService.js';
import { authService } from '../src/services/authService.js';
import { entitlementService } from '../src/services/entitlementService.js';
import { loyaltyService } from '../src/services/loyaltyService.js';
import { otpProviderService } from '../src/services/otpProviderService.js';
import { clearRateLimitMemoryStore } from '../src/middleware/rateLimiter.js';

function buildLoyaltyMockDb(options: {
  selectQueue?: unknown[][];
  insertQueue?: unknown[][];
  updateQueue?: unknown[][];
  deleteQueue?: unknown[][];
}) {
  const selectQueue = [...(options.selectQueue ?? [])];
  const insertQueue = [...(options.insertQueue ?? [])];
  const updateQueue = [...(options.updateQueue ?? [])];
  const deleteQueue = [...(options.deleteQueue ?? [])];

  const insertedCalls: Array<{ table: unknown; values: unknown }> = [];
  const updatedCalls: Array<{ table: unknown; set: unknown }> = [];

  const mockDb = {
    select: vi.fn().mockImplementation(() => {
      const nextRows = selectQueue.shift() ?? [];
      const builder = {
        from: vi.fn().mockReturnThis(),
        leftJoin: vi.fn().mockReturnThis(),
        where: vi.fn().mockImplementation(() => {
          const thenable = {
            orderBy: vi.fn().mockImplementation(() => ({
              limit: vi.fn().mockResolvedValue(nextRows),
              then: (resolve: (val: unknown) => void) => resolve(nextRows),
            })),
            limit: vi.fn().mockResolvedValue(nextRows),
            then: (resolve: (val: unknown) => void) => resolve(nextRows),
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
        const returnObj = {
          onConflictDoNothing: vi.fn().mockImplementation(() => ({
            returning: vi.fn().mockResolvedValue(nextRows),
            then: (resolve: (val: unknown) => void) => resolve(nextRows),
          })),
          returning: vi.fn().mockResolvedValue(nextRows),
          then: (resolve: (val: unknown) => void) => resolve(nextRows),
        };
        return returnObj;
      }),
    })),
    update: vi.fn().mockImplementation((tbl: unknown) => ({
      set: vi.fn().mockImplementation((vals: unknown) => {
        updatedCalls.push({ table: tbl, set: vals });
        const nextRows = updateQueue.shift() ?? [];
        return {
          where: vi.fn().mockImplementation(() => ({
            returning: vi.fn().mockResolvedValue(nextRows),
            then: (resolve: (val: unknown) => void) => resolve(nextRows),
          })),
        };
      }),
    })),
    delete: vi.fn().mockImplementation(() => ({
      where: vi.fn().mockImplementation(() => {
        const nextRows = deleteQueue.shift() ?? [];
        return {
          returning: vi.fn().mockResolvedValue(nextRows),
          then: (resolve: (val: unknown) => void) => resolve(nextRows),
        };
      }),
    })),
  } as unknown as Database;

  return { mockDb, insertedCalls, updatedCalls };
}

describe('M12-T01 Diner Loyalty, Favorites & Repeat-Diner Perks', () => {
  const restaurantId = '11111111-1111-4111-8111-111111111111';
  const otherRestaurantId = '22222222-2222-4222-8222-222222222222';
  const tableId = '33333333-3333-4333-8333-333333333333';
  const profileId = '44444444-4444-4444-8444-444444444444';
  const rewardId = '55555555-5555-4555-8555-555555555555';
  const menuItemId = '66666666-6666-4666-8666-666666666666';
  const ownerId = '88888888-8888-4888-8888-888888888888';

  const fixtureDate = new Date('2026-12-01T00:00:00.000Z');
  const qrResolved: ResolvedQrToken = {
    qrToken: {
      id: 'qr-1',
      restaurantId,
      tableId,
      token: 'qr-ordering-table-1',
      isActive: true,
      createdAt: fixtureDate,
      rotatedAt: null,
    },
    restaurant: {
      id: restaurantId,
      groupId: null,
      name: 'Bombay Canteen',
      slug: 'bombay-canteen',
      logoUrl: null,
      googleReviewUrl: 'https://g.page/bombay',
      tipPresets: [20, 50, 100],
      minTipInr: 10,
      maxTipInr: 5000,
      tippingEnabled: true,
      reviewsEnabled: true,
      adminLayout: 'pill',
      isActive: true,
      isSuspended: false,
      suspensionReason: null,
      createdAt: fixtureDate,
      updatedAt: fixtureDate,
    },
    table: {
      id: tableId,
      restaurantId,
      tableNumber: 'T-01',
      sectionName: 'Main',
      seats: 4,
      isReserved: false,
      reservationName: null,
      reservationPartySize: null,
      reservationTime: null,
      reservationNote: null,
      isActive: true,
      createdAt: fixtureDate,
      updatedAt: fixtureDate,
    },
    enabledModules: ['tipping', 'reviews', 'ordering'],
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    clearRateLimitMemoryStore();
  });

  describe('OrderRepository Transactional Loyalty Integration', () => {
    it('redeems fixed discount loyalty reward atomically at order placement and debits points ledger', async () => {
      const now = new Date();
      const { mockDb, insertedCalls, updatedCalls } = buildLoyaltyMockDb({
        selectQueue: [
          [], // 1. idempotency check
          [{ id: tableId, restaurantId, tableNumber: 'T-01', isActive: true }], // 2. table lookup
          [{ id: 'sess-1', restaurantId, tableId, status: 'open' }], // 3. active table session
          [
            {
              id: menuItemId,
              restaurantId,
              categoryId: 'cat-1',
              name: 'Butter Chicken',
              dietaryType: 'non_veg',
              basePricePaise: 50000,
              trackStock: false,
              stockQuantity: null,
              isAvailable: true,
              loyaltyPoints: 10,
              deletedAt: null,
            },
          ], // 4. menuItems
          [{ id: 'cat-1', isActive: true }], // 5. categories
          [], // 6. modifierGroups
          [], // 5. recipeIngredients
          [
            {
              id: profileId,
              restaurantId,
              pointsBalance: 300,
              lifetimePointsRedeemed: 50,
            },
          ], // 6. dinerLoyaltyProfiles lock/read
          [
            {
              id: rewardId,
              restaurantId,
              title: '₹100 Loyalty Off',
              rewardType: 'fixed_discount',
              pointsCost: 150,
              discountPaise: 10000,
              discountPercent: null,
              maxDiscountPaise: null,
              freeMenuItemId: null,
              minOrderPaise: 25000,
              isActive: true,
            },
          ], // 7. loyaltyRewards
          [], // 8. existing order number sequence
          [{ tableNumber: 'T-01' }], // 9. table number lookup
        ],
        insertQueue: [
          [
            {
              id: 'ord-loyalty-1',
              restaurantId,
              tableId,
              tableSessionId: 'sess-1',
              orderNumber: 'ORD-0001',
              idempotencyKey: 'diner-loyalty-idem-01',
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
              discountPaise: 10000,
              totalPaise: 42500,
              loyaltyDinerId: profileId,
              loyaltyRewardId: rewardId,
              loyaltyPointsRedeemed: 150,
              loyaltyPointsEarned: 0,
              confirmedAt: null,
              preparingAt: null,
              readyAt: null,
              servedAt: null,
              cancelledAt: null,
              cancelReason: null,
              createdAt: now,
              updatedAt: now,
            },
          ], // orders insert
          [], // loyaltyTransactions insert
          [
            {
              id: 'oi-1',
              orderId: 'ord-loyalty-1',
              menuItemId,
              itemName: 'Butter Chicken',
              dietaryType: 'non_veg',
              quantity: 1,
              unitBasePricePaise: 50000,
              modifiersTotalPaise: 0,
              lineTotalPaise: 50000,
              selectedModifiers: [],
              specialInstructions: null,
              kitchenStatus: 'pending',
              inventoryDeducted: false,
              createdAt: now,
              updatedAt: now,
            },
          ], // orderItems insert
          [
            {
              id: 'op-1',
              orderId: 'ord-loyalty-1',
              provider: 'counter_cash',
              status: 'pending',
              amountPaise: 42500,
              currency: 'INR',
              gatewayOrderId: null,
              gatewayPaymentId: null,
              collectedByUserId: null,
              notes: null,
              paidAt: null,
              createdAt: now,
              updatedAt: now,
            },
          ], // orderPayments insert
        ],
      });

      const repo = new OrderRepository(mockDb);
      const res = await repo.placeOrder({
        restaurantId,
        tableId,
        tableSessionId: null,
        idempotencyKey: 'diner-loyalty-idem-01',
        requestHash: 'hash-1',
        orderType: 'dine_in',
        placedBy: 'diner',
        placedByUserId: null,
        paymentMode: 'counter',
        gstRateBps: 500,
        guestName: 'Aarav',
        guestNotes: null,
        loyaltyDinerId: profileId,
        loyaltyRewardId: rewardId,
        items: [{ menuItemId, quantity: 1, selectedModifiers: [] }],
      });

      expect(res.order.discountPaise).toBe(10000);
      expect(res.order.totalPaise).toBe(42500);
      expect(res.order.loyaltyPointsRedeemed).toBe(150);

      const profileDebit = updatedCalls.find((u) => u.table === dinerLoyaltyProfiles);
      expect(profileDebit?.set).toMatchObject({
        pointsBalance: 150,
        lifetimePointsRedeemed: 200,
      });

      const txInsert = insertedCalls.find((i) => i.table === loyaltyTransactions);
      expect(txInsert?.values).toMatchObject({
        entryType: 'redeem_reward',
        pointsDelta: -150,
        balanceAfter: 150,
        rewardId,
      });
    });

    it('rejects insufficient loyalty points and missing free-item dish cleanly', async () => {
      const insufficientDb = buildLoyaltyMockDb({
        selectQueue: [
          [], // 1. idempotency
          [{ id: tableId, restaurantId, tableNumber: 'T-01', isActive: true }], // 2. table
          [{ id: 'sess-1', restaurantId, tableId, status: 'open' }], // 3. session
          [
            {
              id: menuItemId,
              restaurantId,
              categoryId: 'cat-1',
              name: 'Butter Chicken',
              dietaryType: 'non_veg',
              basePricePaise: 50000,
              trackStock: false,
              stockQuantity: null,
              isAvailable: true,
              loyaltyPoints: 10,
              deletedAt: null,
            },
          ], // 4. menuItems
          [{ id: 'cat-1', isActive: true }], // 5. categories
          [], // 6. modifierGroups
          [], // 7. recipeIngredients
          [
            {
              id: profileId,
              restaurantId,
              pointsBalance: 40,
              lifetimePointsRedeemed: 0,
            },
          ], // 7. diner profile
          [
            {
              id: rewardId,
              restaurantId,
              title: '₹100 Loyalty Off',
              rewardType: 'fixed_discount',
              pointsCost: 150,
              discountPaise: 10000,
              discountPercent: null,
              maxDiscountPaise: null,
              freeMenuItemId: null,
              minOrderPaise: 0,
              isActive: true,
            },
          ], // 8. reward
        ],
      });

      const repo1 = new OrderRepository(insufficientDb.mockDb);
      await expect(
        repo1.placeOrder({
          restaurantId,
          tableId,
          tableSessionId: null,
          idempotencyKey: 'idem-insufficient-pts',
          requestHash: 'hash-insufficient',
          orderType: 'dine_in',
          placedBy: 'diner',
          placedByUserId: null,
          paymentMode: 'counter',
          gstRateBps: 500,
          guestName: 'Aarav',
          guestNotes: null,
          loyaltyDinerId: profileId,
          loyaltyRewardId: rewardId,
          items: [{ menuItemId, quantity: 1, selectedModifiers: [] }],
        }),
      ).rejects.toThrow(/Insufficient loyalty points/i);

      const missingDishId = '99999999-9999-4999-8999-999999999999';
      const missingFreeItemDb = buildLoyaltyMockDb({
        selectQueue: [
          [], // 1. idempotency
          [{ id: tableId, restaurantId, tableNumber: 'T-01', isActive: true }], // 2. table
          [{ id: 'sess-1', restaurantId, tableId, status: 'open' }], // 3. session
          [
            {
              id: menuItemId,
              restaurantId,
              categoryId: 'cat-1',
              name: 'Butter Chicken',
              dietaryType: 'non_veg',
              basePricePaise: 50000,
              trackStock: false,
              stockQuantity: null,
              isAvailable: true,
              loyaltyPoints: 10,
              deletedAt: null,
            },
          ], // 4. menuItems
          [{ id: 'cat-1', isActive: true }], // 5. categories
          [], // 6. modifierGroups
          [], // 7. recipeIngredients
          [
            {
              id: profileId,
              restaurantId,
              pointsBalance: 500,
              lifetimePointsRedeemed: 0,
            },
          ], // 7. diner profile
          [
            {
              id: rewardId,
              restaurantId,
              title: 'Free Gulab Jamun',
              rewardType: 'free_item',
              pointsCost: 100,
              discountPaise: null,
              discountPercent: null,
              maxDiscountPaise: null,
              freeMenuItemId: missingDishId,
              minOrderPaise: 0,
              isActive: true,
            },
          ], // 8. reward
        ],
      });

      const repo2 = new OrderRepository(missingFreeItemDb.mockDb);
      await expect(
        repo2.placeOrder({
          restaurantId,
          tableId,
          tableSessionId: null,
          idempotencyKey: 'idem-missing-free-item',
          requestHash: 'hash-missing-free',
          orderType: 'dine_in',
          placedBy: 'diner',
          placedByUserId: null,
          paymentMode: 'counter',
          gstRateBps: 500,
          guestName: 'Aarav',
          guestNotes: null,
          loyaltyDinerId: profileId,
          loyaltyRewardId: rewardId,
          items: [{ menuItemId, quantity: 1, selectedModifiers: [] }],
        }),
      ).rejects.toThrow(/free-item reward dish must be included/i);
    });

    it('awards order loyalty points on counter settlement and reverses points upon cancellation', async () => {
      const now = new Date();
      const { mockDb, insertedCalls, updatedCalls } = buildLoyaltyMockDb({
        selectQueue: [
          [
            {
              id: 'ord-1',
              restaurantId,
              tableId,
              tableSessionId: 'sess-1',
              orderNumber: 'ORD-0009',
              idempotencyKey: 'idem-9',
              status: 'confirmed',
              paymentMode: 'counter',
              paymentStatus: 'unpaid',
              subtotalPaise: 50000,
              discountPaise: 10000,
              totalPaise: 42500,
              loyaltyDinerId: profileId,
              loyaltyRewardId: rewardId,
              loyaltyPointsRedeemed: 100,
              loyaltyPointsEarned: 0,
            },
          ], // existing order lookup in recordCounterPayment
          [], // pending orderPayments
          [
            {
              id: 'prog-1',
              restaurantId,
              isEnabled: true,
              pointsPer100Inr: 10,
              welcomeBonusPoints: 50,
            },
          ], // loyaltyPrograms inside awardPointsForPaidOrderTx
          [
            {
              id: profileId,
              restaurantId,
              pointsBalance: 200,
              lifetimePointsEarned: 300,
              visitCount: 2,
            },
          ], // dinerLoyaltyProfiles inside awardPointsForPaidOrderTx
          [{ quantity: 2, itemLoyaltyPoints: 15 }], // orderItems + menuItems bonus
          [], // hydrate orderItems
          [], // hydrate orderPayments
          [{ tableNumber: 'T-01' }], // hydrate tables
        ],
        insertQueue: [
          [{ id: 'op-captured' }], // payment insert
          [{ id: 'tx-earn' }], // loyaltyTransactions earn_order insert
        ],
        updateQueue: [
          [
            {
              id: 'ord-1',
              restaurantId,
              tableId,
              tableSessionId: 'sess-1',
              orderNumber: 'ORD-0009',
              idempotencyKey: 'idem-9',
              orderType: 'dine_in',
              placedBy: 'diner',
              placedByUserId: null,
              guestName: 'Aarav',
              guestNotes: null,
              status: 'confirmed',
              paymentMode: 'counter',
              paymentStatus: 'paid',
              subtotalPaise: 50000,
              gstRateBps: 500,
              cgstPaise: 1250,
              sgstPaise: 1250,
              taxPaise: 2500,
              discountPaise: 10000,
              totalPaise: 42500,
              loyaltyDinerId: profileId,
              loyaltyRewardId: rewardId,
              loyaltyPointsRedeemed: 100,
              loyaltyPointsEarned: 0,
              confirmedAt: now,
              preparingAt: null,
              readyAt: null,
              servedAt: null,
              cancelledAt: null,
              cancelReason: null,
              createdAt: now,
              updatedAt: now,
            },
          ],
        ],
      });

      const repo = new OrderRepository(mockDb);
      const settled = await repo.recordCounterPayment(restaurantId, 'ord-1', ownerId, {
        provider: 'counter_cash',
      });

      // Net food = 40000 paise -> (40000*10)/10000 = 40 spend pts + 2*15 = 30 item bonus = 70 pts
      expect(settled?.loyaltyPointsEarned).toBe(70);
      expect(insertedCalls.find((i) => i.table === loyaltyTransactions)?.values).toMatchObject({
        entryType: 'earn_order',
        pointsDelta: 70,
        balanceAfter: 270,
      });
      expect(updatedCalls.find((u) => u.table === dinerLoyaltyProfiles)?.set).toMatchObject({
        pointsBalance: 270,
        lifetimePointsEarned: 370,
        visitCount: 3,
      });

      // Now verify cancelOrder reverses redeemed (+100) and earned (-70) points cleanly
      const cancelMock = buildLoyaltyMockDb({
        selectQueue: [
          [
            {
              id: 'ord-1',
              restaurantId,
              tableId,
              tableSessionId: 'sess-1',
              orderNumber: 'ORD-0009',
              idempotencyKey: 'idem-9',
              orderType: 'dine_in',
              placedBy: 'diner',
              placedByUserId: null,
              guestName: 'Aarav',
              guestNotes: null,
              status: 'confirmed',
              paymentMode: 'counter',
              paymentStatus: 'paid',
              subtotalPaise: 50000,
              gstRateBps: 500,
              cgstPaise: 1250,
              sgstPaise: 1250,
              taxPaise: 2500,
              discountPaise: 10000,
              totalPaise: 42500,
              loyaltyDinerId: profileId,
              loyaltyRewardId: rewardId,
              loyaltyPointsRedeemed: 100,
              loyaltyPointsEarned: 70,
              confirmedAt: now,
              preparingAt: null,
              readyAt: null,
              servedAt: null,
              cancelledAt: null,
              cancelReason: null,
              createdAt: now,
              updatedAt: now,
            },
          ], // existing order lookup
          [], // hydrateBefore orderItems
          [], // hydrateBefore payments
          [{ tableNumber: 'T-01' }], // hydrateBefore table
          [], // orderItems inventory check
          [
            {
              id: profileId,
              restaurantId,
              pointsBalance: 270,
              lifetimePointsEarned: 370,
              lifetimePointsRedeemed: 100,
            },
          ], // profile lookup in reverseLoyaltyForOrderTx
          [], // hydrateAfter orderItems
          [], // hydrateAfter payments
          [{ tableNumber: 'T-01' }], // hydrateAfter table
        ],
        insertQueue: [[{ id: 'tx-refund' }], [{ id: 'tx-clawback' }]],
        updateQueue: [
          [], // orderItems cancel
          [], // orderPayments fail
          [
            {
              id: 'ord-1',
              restaurantId,
              tableId,
              tableSessionId: 'sess-1',
              orderNumber: 'ORD-0009',
              idempotencyKey: 'idem-9',
              orderType: 'dine_in',
              placedBy: 'diner',
              placedByUserId: null,
              guestName: 'Aarav',
              guestNotes: null,
              status: 'cancelled',
              paymentMode: 'counter',
              paymentStatus: 'paid',
              subtotalPaise: 50000,
              gstRateBps: 500,
              cgstPaise: 1250,
              sgstPaise: 1250,
              taxPaise: 2500,
              discountPaise: 10000,
              totalPaise: 42500,
              loyaltyDinerId: profileId,
              loyaltyRewardId: rewardId,
              loyaltyPointsRedeemed: 100,
              loyaltyPointsEarned: 70,
              confirmedAt: now,
              preparingAt: null,
              readyAt: null,
              servedAt: null,
              cancelledAt: now,
              cancelReason: 'Kitchen out of ingredients',
              createdAt: now,
              updatedAt: now,
            },
          ],
        ],
      });

      const cancelRepo = new OrderRepository(cancelMock.mockDb);
      const cancelRes = await cancelRepo.cancelOrder(restaurantId, 'ord-1', {
        reason: 'Kitchen out of ingredients',
      });
      expect(cancelRes?.after.status).toBe('cancelled');
      // Balance 270 + 100 redeemed refund - 70 earned clawback = 300
      expect(
        cancelMock.updatedCalls.find((u) => u.table === dinerLoyaltyProfiles)?.set,
      ).toMatchObject({
        pointsBalance: 300,
        lifetimePointsEarned: 300,
        lifetimePointsRedeemed: 0,
      });
    });
  });

  describe('Public & Admin Loyalty HTTP Endpoints, DPDP Consent & Isolation', () => {
    it('enforces ordering entitlement on public loyalty endpoints (403 MODULE_NOT_INCLUDED)', async () => {
      const app = createApp();
      vi.spyOn(qrTokenRepository, 'findByToken').mockResolvedValueOnce({
        ...qrResolved,
        enabledModules: ['tipping', 'reviews'],
      });

      const res = await request(app).get(
        '/api/v1/public/loyalty/overview?token=qr-ordering-table-1',
      );
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('MODULE_NOT_INCLUDED');
    });

    it('rejects OTP issuance without explicit DPDP Act 2023 consent (422)', async () => {
      const app = createApp();
      const res = await request(app).post('/api/v1/public/loyalty/otp/request').send({
        token: 'qr-ordering-table-1',
        phone: '9876543210',
        consentAccepted: false,
      });
      expect(res.status).toBe(422);
    });

    it('completes DPDP OTP issuance, timing-safe OTP verification, favorite sync, and self-service DPDP erasure', async () => {
      const app = createApp();
      vi.spyOn(qrTokenRepository, 'findByToken').mockResolvedValue({ ...qrResolved });
      vi.spyOn(loyaltyRepository, 'getOrCreateProgram').mockResolvedValue({
        id: 'prog-1',
        restaurantId,
        isEnabled: true,
        pointsPer100Inr: 10,
        welcomeBonusPoints: 50,
        pointExpiryDays: null,
        consentNoticeVersion: DPDP_LOYALTY_CONSENT_VERSION,
        updatedAt: '2026-12-04T00:00:00.000Z',
      });
      vi.spyOn(loyaltyRepository, 'countRecentOtpChallenges').mockResolvedValueOnce(0);

      let storedOtp = '';
      let storedChallengeId = '';
      let storedOtpHash = '';
      vi.spyOn(otpProviderService, 'sendOtp').mockImplementationOnce(async (payload) => {
        storedOtp = payload.otp;
        return { deliveryChannel: 'dev_console' };
      });
      vi.spyOn(loyaltyRepository, 'createOtpChallenge').mockImplementationOnce(async (p) => {
        storedChallengeId = p.id;
        storedOtpHash = p.otpHash;
        return {
          ...p,
          attempts: 0,
          consumedAt: null,
          createdAt: new Date(),
        };
      });

      const reqRes = await request(app).post('/api/v1/public/loyalty/otp/request').send({
        token: 'qr-ordering-table-1',
        phone: '9876543210',
        displayName: 'Aarav',
        consentAccepted: true,
      });

      expect(reqRes.status).toBe(201);
      expect(reqRes.body.phoneMasked).toBe('+91 ••••••3210');
      expect(reqRes.body.devOtpHint).toBeUndefined(); // Never returned in test mode
      expect(storedOtp).toMatch(/^\d{6}$/);

      // Mock wrong OTP -> increments attempts and returns 401
      vi.spyOn(loyaltyRepository, 'findOtpChallengeById').mockResolvedValue({
        id: storedChallengeId,
        restaurantId,
        phoneHash: loyaltyService.computePhoneHash(restaurantId, '+919876543210'),
        phoneCiphertext: 'ct',
        phoneIv: 'iv',
        phoneTag: 'tag',
        phoneMasked: '+91 ••••••3210',
        displayName: 'Aarav',
        otpHash: storedOtpHash,
        consentVersion: DPDP_LOYALTY_CONSENT_VERSION,
        consentRecordedAt: new Date(),
        consentIpHash: null,
        attempts: 0,
        maxAttempts: 5,
        expiresAt: new Date(Date.now() + 300_000),
        consumedAt: null,
        createdAt: new Date(),
      });
      const incSpy = vi.spyOn(loyaltyRepository, 'incrementOtpAttempts').mockResolvedValueOnce();

      const badVerifyRes = await request(app)
        .post('/api/v1/public/loyalty/otp/verify')
        .send({
          token: 'qr-ordering-table-1',
          challengeId: storedChallengeId,
          otp: storedOtp === '000000' ? '111111' : '000000',
        });
      expect(badVerifyRes.status).toBe(401);
      expect(incSpy).toHaveBeenCalledTimes(1);

      // Valid OTP -> upserts profile, syncs favorite, records audit log, issues scoped diner JWT
      const auditSpy = vi.spyOn(auditService, 'record').mockResolvedValue({} as never);
      const createdProfile = {
        id: profileId,
        restaurantId,
        phoneMasked: '+91 ••••••3210',
        displayName: 'Aarav',
        pointsBalance: 50,
        lifetimePointsEarned: 50,
        lifetimePointsRedeemed: 0,
        visitCount: 0,
        dpdpConsentVersion: DPDP_LOYALTY_CONSENT_VERSION,
        dpdpConsentRecordedAt: '2026-12-04T00:00:00.000Z',
        favoriteMenuItemIds: [menuItemId],
        recentTransactions: [],
      };
      vi.spyOn(loyaltyRepository, 'verifyChallengeAndUpsertProfile').mockResolvedValueOnce({
        profile: createdProfile,
        isNewEnrollment: true,
      });

      const verifyRes = await request(app)
        .post('/api/v1/public/loyalty/otp/verify')
        .send({
          token: 'qr-ordering-table-1',
          challengeId: storedChallengeId,
          otp: storedOtp,
          syncFavoriteMenuItemIds: [menuItemId],
        });
      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.isNewEnrollment).toBe(true);
      expect(verifyRes.body.profile.favoriteMenuItemIds).toContain(menuItemId);
      const dinerToken = verifyRes.body.dinerToken as string;

      // Cross-tenant diner token check against Restaurant 2 QR -> 403 Forbidden
      vi.spyOn(qrTokenRepository, 'findByToken').mockResolvedValueOnce({
        ...qrResolved,
        restaurant: { ...qrResolved.restaurant, id: otherRestaurantId },
      });
      const crossTenantRes = await request(app)
        .post('/api/v1/public/loyalty/favorites/toggle')
        .set('Authorization', `Bearer ${dinerToken}`)
        .send({ token: 'qr-other-venue', menuItemId });
      expect(crossTenantRes.status).toBe(403);

      // Self-service DPDP erasure
      vi.spyOn(loyaltyRepository, 'getDinerProfileDTO').mockResolvedValueOnce(createdProfile);
      vi.spyOn(loyaltyRepository, 'deleteDinerProfile').mockResolvedValueOnce(true);

      const eraseRes = await request(app)
        .delete('/api/v1/public/loyalty/me?token=qr-ordering-table-1')
        .set('Authorization', `Bearer ${dinerToken}`);
      expect(eraseRes.status).toBe(200);
      expect(eraseRes.body.deleted).toBe(true);
      expect(auditSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'DINER_LOYALTY_ERASED_DPDP',
          entityId: profileId,
        }),
      );
    });

    it('enforces Admin RBAC, tenant scoping, and ordering entitlement on /admin/restaurants/:id/loyalty', async () => {
      const app = createApp();
      vi.spyOn(db, 'select').mockImplementation(() => {
        const mockSelect = {
          from: vi.fn().mockImplementation((tbl: unknown) => ({
            where: vi.fn().mockImplementation(() => ({
              limit: vi
                .fn()
                .mockResolvedValue(
                  tbl === restaurants
                    ? [{ id: restaurantId, isActive: true, isSuspended: false }]
                    : [{ id: ownerId, deletedAt: null }],
                ),
            })),
          })),
        };
        return mockSelect as never;
      });
      vi.spyOn(entitlementService, 'assertModuleAccess').mockResolvedValue();
      vi.spyOn(entitlementService, 'getTenantEntitlements').mockResolvedValue([
        'tipping',
        'reviews',
        'ordering',
      ]);

      const ownerToken = authService.generateAccessToken({
        sub: ownerId,
        role: 'owner',
        realm: 'admin',
        restaurantId,
      });
      const waiterToken = authService.generateAccessToken({
        sub: ownerId,
        role: 'waiter',
        realm: 'admin',
        restaurantId,
      });

      // Waiter cannot access loyalty management
      const waiterRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/loyalty`)
        .set('Authorization', `Bearer ${waiterToken}`);
      expect(waiterRes.status).toBe(403);

      // Cross-tenant admin cannot inspect or mutate another venue's loyalty program
      const crossAdminRes = await request(app)
        .get(`/api/v1/admin/restaurants/${otherRestaurantId}/loyalty`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(crossAdminRes.status).toBe(403);

      vi.spyOn(loyaltyRepository, 'getOrCreateProgram').mockResolvedValueOnce({
        id: 'prog-1',
        restaurantId,
        isEnabled: true,
        pointsPer100Inr: 15,
        welcomeBonusPoints: 50,
        pointExpiryDays: null,
        consentNoticeVersion: DPDP_LOYALTY_CONSENT_VERSION,
        updatedAt: '2026-12-04T00:00:00.000Z',
      });
      vi.spyOn(loyaltyRepository, 'listRewards').mockResolvedValueOnce([]);
      vi.spyOn(loyaltyRepository, 'getAdminAnalyticsSummary').mockResolvedValueOnce({
        enrolledDinersCount: 12,
        totalPointsOutstanding: 1400,
        totalPointsIssued: 2100,
        totalPointsRedeemed: 700,
        totalFavoritesCount: 38,
        redemptionsCount: 9,
      });

      const okRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/loyalty`)
        .set('Authorization', `Bearer ${ownerToken}`);
      expect(okRes.status).toBe(200);
      expect(okRes.body.summary.enrolledDinersCount).toBe(12);
    });
  });
});
