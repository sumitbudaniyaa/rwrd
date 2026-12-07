import crypto from 'node:crypto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { auditService } from '../src/services/auditService.js';
import { decryptVpa, encryptVpa } from '../src/services/crypto.js';
import { razorpayService } from '../src/services/razorpayService.js';
import { orderRepository, OrderRepository } from '../src/repositories/orderRepository.js';
import { QrTokenRepository } from '../src/repositories/qrTokenRepository.js';
import { RestaurantRepository } from '../src/repositories/restaurantRepository.js';
import { StaffRepository } from '../src/repositories/staffRepository.js';
import { TipIntentRepository } from '../src/repositories/tipIntentRepository.js';
import { PageEventRepository } from '../src/repositories/pageEventRepository.js';
import { ConflictError } from '../src/errors/appError.js';
import type { Database } from '../src/db/index.js';
import {
  orderPayments,
  orders,
  type Restaurant,
  type Staff,
  type Table,
  type TipIntent,
} from '../src/db/schema/index.js';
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
          onConflictDoNothing: vi.fn().mockImplementation(() => ({
            returning: vi.fn().mockResolvedValue(nextRows),
          })),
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

describe('M9-T02 Razorpay Online Checkout & Webhook Integration', () => {
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const tableId = '33333333-3333-3333-3333-333333333333';
  const otherTableId = '33333333-4444-4444-4444-333333333333';
  const sessionId = '44444444-4444-4444-4444-444444444444';
  const orderId = 'aaaaaaaa-1111-4111-8111-111111111111';
  const paymentId = 'cccccccc-1111-4111-8111-111111111111';
  const staffId = '55555555-5555-5555-5555-555555555555';

  const now = new Date('2026-12-02T14:00:00.000Z');
  const nowIso = now.toISOString();

  const origKeyId = env.RAZORPAY_KEY_ID;
  const origKeySecret = env.RAZORPAY_KEY_SECRET;
  const origWebhookSecret = env.RAZORPAY_WEBHOOK_SECRET;

  beforeEach(() => {
    vi.restoreAllMocks();
    env.RAZORPAY_KEY_ID = 'rzp_test_unit_key_id';
    env.RAZORPAY_KEY_SECRET = 'rzp_test_unit_secret_32chars_min';
    env.RAZORPAY_WEBHOOK_SECRET = 'rzp_test_webhook_secret_32chars';
    vi.spyOn(auditService, 'record').mockResolvedValue(undefined as never);
  });

  afterEach(() => {
    env.RAZORPAY_KEY_ID = origKeyId;
    env.RAZORPAY_KEY_SECRET = origKeySecret;
    env.RAZORPAY_WEBHOOK_SECRET = origWebhookSecret;
  });

  describe('RazorpayService Cryptography & Gateway Calls', () => {
    it('creates Razorpay order using integer paise + Basic Auth and verifies checkout & webhook HMAC signatures timing-safely', async () => {
      const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
        new Response(
          JSON.stringify({
            id: 'order_RzpTest12345',
            amount: 52500,
            currency: 'INR',
            receipt: 'ORD-0001',
            status: 'created',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

      const created = await razorpayService.createOrder({
        amountPaise: 52500,
        currency: 'INR',
        receipt: 'ORD-0001',
        notes: { restaurantId, orderId },
      });

      expect(created.id).toBe('order_RzpTest12345');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [, init] = fetchSpy.mock.calls[0]!;
      expect((init?.headers as Record<string, string>).Authorization).toMatch(/^Basic /);
      expect(JSON.parse(String(init?.body))).toMatchObject({
        amount: 52500,
        currency: 'INR',
        receipt: 'ORD-0001',
      });

      // Valid checkout signature
      const validCheckoutSig = crypto
        .createHmac('sha256', env.RAZORPAY_KEY_SECRET!)
        .update('order_RzpTest12345|pay_Rzp999')
        .digest('hex');

      expect(
        razorpayService.verifyCheckoutSignature({
          razorpayOrderId: 'order_RzpTest12345',
          razorpayPaymentId: 'pay_Rzp999',
          razorpaySignature: validCheckoutSig,
        }),
      ).toBe(true);

      // Tampered payment ID or truncated signature rejected safely
      expect(
        razorpayService.verifyCheckoutSignature({
          razorpayOrderId: 'order_RzpTest12345',
          razorpayPaymentId: 'pay_Tampered',
          razorpaySignature: validCheckoutSig,
        }),
      ).toBe(false);
      expect(
        razorpayService.verifyCheckoutSignature({
          razorpayOrderId: 'order_RzpTest12345',
          razorpayPaymentId: 'pay_Rzp999',
          razorpaySignature: 'not-valid-hex',
        }),
      ).toBe(false);

      // Webhook raw buffer HMAC
      const rawPayload = Buffer.from('{"event":"payment.captured"}', 'utf8');
      const webhookSig = crypto
        .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET!)
        .update(rawPayload)
        .digest('hex');
      expect(razorpayService.verifyWebhookSignature(rawPayload, webhookSig)).toBe(true);
      expect(
        razorpayService.verifyWebhookSignature(
          Buffer.from('{"event": "payment.captured"}'),
          webhookSig,
        ),
      ).toBe(false);
    });

    it('throws 503 PAYMENT_GATEWAY_NOT_CONFIGURED when Razorpay credentials are unset', async () => {
      env.RAZORPAY_KEY_ID = '';
      env.RAZORPAY_KEY_SECRET = '';
      env.RAZORPAY_WEBHOOK_SECRET = '';

      expect(() => razorpayService.getPublicKeyId()).toThrow(/not configured/);
      expect(() => razorpayService.verifyWebhookSignature('abc', 'def')).toThrow(/not configured/);
    });
  });

  describe('OrderRepository Razorpay Persistence & Webhook Atomicity', () => {
    const baseOrderRow = {
      id: orderId,
      restaurantId,
      tableId,
      tableSessionId: sessionId,
      orderNumber: 'ORD-0001',
      idempotencyKey: 'idem-rzp-1',
      requestHash: 'h',
      orderType: 'dine_in' as const,
      placedBy: 'diner' as const,
      placedByUserId: null,
      guestName: 'Aarav',
      guestNotes: null,
      status: 'pending' as const,
      paymentMode: 'counter' as const,
      paymentStatus: 'unpaid' as const,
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
    };

    it('reuses existing pending Razorpay gateway_order_id cleanly and converts pending counter rows on first initiation', async () => {
      const pendingCounterPay = {
        id: paymentId,
        restaurantId,
        orderId,
        provider: 'counter_cash' as const,
        status: 'pending' as const,
        amountPaise: 52500,
        currency: 'INR',
        gatewayOrderId: null,
        gatewayPaymentId: null,
        gatewaySignature: null,
        gatewayEventId: null,
        collectedByUserId: null,
        notes: null,
        paidAt: null,
        createdAt: now,
        updatedAt: now,
      };
      const updatedOrderRow = {
        ...baseOrderRow,
        paymentMode: 'online' as const,
        paymentStatus: 'pending_online' as const,
      };
      const updatedPayRow = {
        ...pendingCounterPay,
        provider: 'razorpay' as const,
        gatewayOrderId: 'order_RzpNew1',
      };

      const { mockDb, updatedCalls } = buildSequentialMockDb({
        selectQueue: [
          [baseOrderRow], // order check
          [pendingCounterPay], // existing order_payments
          [], // hydrate items
          [updatedPayRow], // hydrate payments
          [{ id: tableId, tableNumber: 'T-01' }], // hydrate tables
        ],
        updateQueue: [
          [], // update orderPayments with provider=razorpay + gatewayOrderId
          [updatedOrderRow], // update orders paymentMode=online, paymentStatus=pending_online
        ],
      });

      const repo = new OrderRepository(mockDb);
      const allocator = vi.fn().mockResolvedValue({ gatewayOrderId: 'order_RzpNew1' });
      const created = await repo.prepareRazorpayOrder(restaurantId, orderId, allocator);

      expect(allocator).toHaveBeenCalledTimes(1);
      expect(created?.reusedGatewayOrder).toBe(false);
      expect(created?.gatewayOrderId).toBe('order_RzpNew1');
      expect(updatedCalls.find((c) => c.table === orderPayments)?.set).toMatchObject({
        provider: 'razorpay',
        gatewayOrderId: 'order_RzpNew1',
      });

      // Second call with matching active Razorpay pending row reuses gatewayOrderId without invoking allocator
      const reuseDb = buildSequentialMockDb({
        selectQueue: [
          [updatedOrderRow],
          [updatedPayRow],
          [],
          [updatedPayRow],
          [{ id: tableId, tableNumber: 'T-01' }],
        ],
      });
      const reuseRepo = new OrderRepository(reuseDb.mockDb);
      const neverAllocator = vi.fn();
      const reused = await reuseRepo.prepareRazorpayOrder(restaurantId, orderId, neverAllocator);

      expect(neverAllocator).not.toHaveBeenCalled();
      expect(reused?.reusedGatewayOrder).toBe(true);
      expect(reused?.gatewayOrderId).toBe('order_RzpNew1');
    });

    it('rejects tampered webhook amount and processes valid payment.captured idempotently once', async () => {
      const targetOrder = {
        ...baseOrderRow,
        paymentMode: 'online' as const,
        paymentStatus: 'pending_online' as const,
      };
      const targetPay = {
        id: paymentId,
        restaurantId,
        orderId,
        provider: 'razorpay' as const,
        status: 'pending' as const,
        amountPaise: 52500,
        currency: 'INR',
        gatewayOrderId: 'order_RzpLive1',
        gatewayPaymentId: null,
        gatewaySignature: null,
        gatewayEventId: null,
        collectedByUserId: null,
        notes: null,
        paidAt: null,
        createdAt: now,
        updatedAt: now,
      };

      // Amount mismatch rejected cleanly
      const mismatchSetup = buildSequentialMockDb({
        selectQueue: [
          [], // payment_webhook_events check
          [targetPay], // orderPayments lookup
          [targetOrder], // orders lookup
        ],
      });
      const mismatchRepo = new OrderRepository(mismatchSetup.mockDb);
      await expect(
        mismatchRepo.processRazorpayWebhookEvent({
          eventId: 'evt_tamper_1',
          eventType: 'payment.captured',
          gatewayOrderId: 'order_RzpLive1',
          gatewayPaymentId: 'pay_RzpLive1',
          amountPaise: 100, // tampered down from 52500
          currency: 'INR',
          payloadHash: 'hash-tamper',
        }),
      ).rejects.toThrow(ConflictError);

      // Valid webhook capture + confirmation
      const paidOrderRow = {
        ...targetOrder,
        status: 'confirmed' as const,
        paymentStatus: 'paid' as const,
        confirmedAt: now,
      };
      const capturedPayRow = {
        ...targetPay,
        status: 'captured' as const,
        gatewayPaymentId: 'pay_RzpLive1',
        paidAt: now,
      };

      const validSetup = buildSequentialMockDb({
        selectQueue: [
          [], // webhook event check
          [targetPay], // orderPayments lookup
          [targetOrder], // orders lookup
          [targetOrder], // captureRazorpayPayment -> order lookup
          [targetPay], // captureRazorpayPayment -> payment rows
          [], // hydrate items
          [capturedPayRow], // hydrate payments
          [{ id: tableId, tableNumber: 'T-01' }], // hydrate tables
        ],
        insertQueue: [[{ id: 'evt-row-1' }]], // payment_webhook_events insert
        updateQueue: [
          [], // orderPayments -> captured
          [paidOrderRow], // orders -> paid + confirmed
        ],
      });
      const validRepo = new OrderRepository(validSetup.mockDb);
      const processed = await validRepo.processRazorpayWebhookEvent({
        eventId: 'evt_valid_1',
        eventType: 'payment.captured',
        gatewayOrderId: 'order_RzpLive1',
        gatewayPaymentId: 'pay_RzpLive1',
        amountPaise: 52500,
        currency: 'INR',
        payloadHash: 'hash-valid',
      });

      expect(processed.deduplicated).toBe(false);
      expect(processed.order?.paymentStatus).toBe('paid');
      expect(processed.order?.status).toBe('confirmed');
      expect(validSetup.updatedCalls.find((c) => c.table === orders)?.set).toMatchObject({
        paymentStatus: 'paid',
        status: 'confirmed',
      });
    });
  });

  describe('HTTP Endpoints: Checkout, Raw-Body Webhook & Tipping Isolation', () => {
    const app = createApp();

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
      idempotencyKey: 'idem-rzp-1',
      orderType: 'dine_in',
      placedBy: 'diner',
      placedByUserId: null,
      guestName: 'Aarav',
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
      confirmedAt: null,
      preparingAt: null,
      readyAt: null,
      servedAt: null,
      cancelledAt: null,
      cancelReason: null,
      createdAt: nowIso,
      updatedAt: nowIso,
      items: [],
      payments: [],
    };

    it('creates and verifies public Razorpay checkout orders while failing closed on invalid signature, missing ordering module, or wrong table token', async () => {
      vi.spyOn(QrTokenRepository.prototype, 'findByToken').mockResolvedValue({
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

      vi.spyOn(orderRepository, 'findById').mockResolvedValue(sampleOrderDto);
      vi.spyOn(orderRepository, 'prepareRazorpayOrder').mockResolvedValue({
        order: sampleOrderDto,
        gatewayOrderId: 'order_RzpHttp1',
        reusedGatewayOrder: false,
      });

      const createRes = await request(app)
        .post(`/api/v1/public/orders/${orderId}/payments/razorpay/create`)
        .send({ token: 'valid_qr_token' });

      expect(createRes.status).toBe(200);
      expect(createRes.body).toEqual({
        keyId: 'rzp_test_unit_key_id',
        gatewayOrderId: 'order_RzpHttp1',
        amountPaise: 52500,
        currency: 'INR',
        orderId,
        orderNumber: 'ORD-0001',
        restaurantName: 'Bombay Canteen',
      });

      // Verify valid signature
      const validSig = crypto
        .createHmac('sha256', env.RAZORPAY_KEY_SECRET!)
        .update('order_RzpHttp1|pay_RzpHttp1')
        .digest('hex');

      vi.spyOn(orderRepository, 'captureRazorpayPayment').mockResolvedValue({
        order: { ...sampleOrderDto, status: 'confirmed', paymentStatus: 'paid' },
        alreadyCaptured: false,
      });

      const verifyOk = await request(app)
        .post(`/api/v1/public/orders/${orderId}/payments/razorpay/verify`)
        .send({
          token: 'valid_qr_token',
          razorpayOrderId: 'order_RzpHttp1',
          razorpayPaymentId: 'pay_RzpHttp1',
          razorpaySignature: validSig,
        });
      expect(verifyOk.status).toBe(200);
      expect(verifyOk.body.order.paymentStatus).toBe('paid');
      expect(verifyOk.body.order.status).toBe('confirmed');

      // Tampered signature rejected with 403 INVALID_PAYMENT_SIGNATURE
      const verifyBad = await request(app)
        .post(`/api/v1/public/orders/${orderId}/payments/razorpay/verify`)
        .send({
          token: 'valid_qr_token',
          razorpayOrderId: 'order_RzpHttp1',
          razorpayPaymentId: 'pay_RzpHttp1',
          razorpaySignature: '0'.repeat(64),
        });
      expect(verifyBad.status).toBe(403);
      expect(verifyBad.body.code).toBe('INVALID_PAYMENT_SIGNATURE');

      // Wrong table QR token rejected with 404 (cannot probe another table's order)
      vi.spyOn(orderRepository, 'findById').mockResolvedValue({
        ...sampleOrderDto,
        tableId: otherTableId,
      });
      const wrongTable = await request(app)
        .post(`/api/v1/public/orders/${orderId}/payments/razorpay/create`)
        .send({ token: 'valid_qr_token' });
      expect(wrongTable.status).toBe(404);

      // Missing ordering module rejected with 403 MODULE_NOT_INCLUDED
      vi.spyOn(QrTokenRepository.prototype, 'findByToken').mockResolvedValueOnce({
        qrToken: {
          id: 'qr-1',
          restaurantId,
          tableId,
          token: 'tipping_only_token',
          isActive: true,
          rotatedAt: null,
          createdAt: now,
        },
        restaurant: sampleRestaurant,
        table: sampleTable,
        enabledModules: ['tipping', 'reviews'],
      });
      const blockedModule = await request(app)
        .post(`/api/v1/public/orders/${orderId}/payments/razorpay/create`)
        .send({ token: 'tipping_only_token' });
      expect(blockedModule.status).toBe(403);
      expect(blockedModule.body.code).toBe('MODULE_NOT_INCLUDED');
    });

    it('authenticates raw-body Razorpay webhook requests via timing-safe HMAC-SHA256 without CSRF failure', async () => {
      const rawJsonString = JSON.stringify(
        {
          event: 'payment.captured',
          payload: {
            payment: {
              entity: {
                id: 'pay_Webhook123',
                order_id: 'order_Webhook123',
                amount: 52500,
                currency: 'INR',
              },
            },
          },
        },
        null,
        2,
      );
      const validWebhookSig = crypto
        .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET!)
        .update(rawJsonString)
        .digest('hex');

      const procSpy = vi.spyOn(orderRepository, 'processRazorpayWebhookEvent').mockResolvedValue({
        deduplicated: false,
        ignored: false,
        restaurantId,
        order: { ...sampleOrderDto, paymentStatus: 'paid', status: 'confirmed' },
      });

      const okRes = await request(app)
        .post('/api/v1/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', validWebhookSig)
        .set('x-razorpay-event-id', 'evt_rzp_webhook_1')
        .send(rawJsonString);

      expect(okRes.status).toBe(200);
      expect(okRes.body).toEqual({
        received: true,
        status: 'processed',
        eventType: 'payment.captured',
      });
      expect(procSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          eventId: 'evt_rzp_webhook_1',
          eventType: 'payment.captured',
          gatewayOrderId: 'order_Webhook123',
          gatewayPaymentId: 'pay_Webhook123',
          amountPaise: 52500,
          currency: 'INR',
        }),
      );

      // Replay event returns 200 duplicate
      procSpy.mockResolvedValueOnce({ deduplicated: true, ignored: false });
      const dupRes = await request(app)
        .post('/api/v1/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', validWebhookSig)
        .set('x-razorpay-event-id', 'evt_rzp_webhook_1')
        .send(rawJsonString);
      expect(dupRes.status).toBe(200);
      expect(dupRes.body.status).toBe('duplicate');

      // Invalid signature rejected with 403 INVALID_WEBHOOK_SIGNATURE
      const badSigRes = await request(app)
        .post('/api/v1/webhooks/razorpay')
        .set('Content-Type', 'application/json')
        .set('x-razorpay-signature', 'f'.repeat(64))
        .send(rawJsonString);
      expect(badSigRes.status).toBe(403);
      expect(badSigRes.body.code).toBe('INVALID_WEBHOOK_SIGNATURE');
    });

    it('keeps non-custodial 0%-cut P2P staff UPI tipping strictly isolated even when Razorpay is disabled', async () => {
      env.RAZORPAY_KEY_ID = '';
      env.RAZORPAY_KEY_SECRET = '';
      env.RAZORPAY_WEBHOOK_SECRET = '';

      vi.spyOn(RestaurantRepository.prototype, 'findActiveById').mockResolvedValue({
        ...sampleRestaurant,
        enabledModules: ['tipping', 'ordering'],
      });
      vi.spyOn(QrTokenRepository.prototype, 'findByToken').mockResolvedValue({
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
        enabledModules: ['tipping', 'ordering'],
      });

      const encryptedVpa = encryptVpa('rahul@okaxis');
      expect(decryptVpa(encryptedVpa)).toBe('rahul@okaxis');

      const staffRow: Staff = {
        id: staffId,
        restaurantId,
        displayName: 'Rahul Sharma',
        roleLabel: 'Captain',
        photoUrl: null,
        vpaEncrypted: encryptedVpa.ciphertext,
        vpaIv: encryptedVpa.iv,
        vpaTag: encryptedVpa.tag,
        vpaMasked: 'r***@okaxis',
        consentRecordedAt: now,
        isActive: true,
        isOnShift: true,
        deletedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      vi.spyOn(StaffRepository.prototype, 'findById').mockResolvedValue(staffRow);
      vi.spyOn(TipIntentRepository.prototype, 'create').mockResolvedValue({
        id: '99999999-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        restaurantId,
        staffId,
        tableId,
        amountInr: 100,
        status: 'initiated',
        deviceOs: 'iOS',
        deviceBrowser: 'Mobile Safari',
        createdAt: now,
      } as TipIntent);
      vi.spyOn(PageEventRepository.prototype, 'create').mockResolvedValue(undefined as never);

      const tipRes = await request(app).post('/api/v1/public/tips/intent').send({
        restaurantId,
        staffId,
        amountInr: 100,
        token: 'valid_qr_token',
      });

      expect(tipRes.status).toBe(201);
      expect(tipRes.body.upiLink).toContain('upi://pay?');
      expect(tipRes.body.upiLink).toContain('pa=rahul@okaxis');
    });
  });
});
