import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { io as createClient, type Socket as ClientSocket } from 'socket.io-client';
import type { Redis } from 'ioredis';
import type {
  ClientToServerEvents,
  MenuItemDTO,
  OrderDTO,
  RealtimeConnectedPayload,
  RealtimeEventEnvelope,
  ServerToClientEvents,
  TableSessionDTO,
  WaiterCallDTO,
} from '@tiptable/shared';
import { createApp } from '../src/app.js';
import * as dbClient from '../src/db/client.js';
import * as redisClient from '../src/cache/redis.js';
import { initSocketServer, type SocketServerHandle } from '../src/realtime/socketServer.js';
import { realtimeBus } from '../src/realtime/realtimeBus.js';
import { authService } from '../src/services/authService.js';
import { auditService } from '../src/services/auditService.js';
import { entitlementService } from '../src/services/entitlementService.js';
import { impersonationSessionService } from '../src/services/impersonationSessionService.js';
import { QrTokenRepository } from '../src/repositories/qrTokenRepository.js';
import { menuRepository } from '../src/repositories/menuRepository.js';
import { orderRepository } from '../src/repositories/orderRepository.js';
import { tableRepository } from '../src/repositories/tableRepository.js';
import { tableSessionRepository } from '../src/repositories/tableSessionRepository.js';
import { waiterCallRepository } from '../src/repositories/waiterCallRepository.js';
import type { Restaurant, Table } from '../src/db/schema/index.js';

type TypedClientSocket = ClientSocket<ServerToClientEvents, ClientToServerEvents>;

function waitForConnectError(
  socket: TypedClientSocket,
): Promise<Error & { data?: { code?: string } }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for connect_error')), 3000);
    socket.once('connect', () => {
      clearTimeout(timer);
      reject(new Error('Expected connection rejection, but socket connected'));
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      resolve(err as Error & { data?: { code?: string } });
    });
  });
}

function waitForConnectedEvent(socket: TypedClientSocket): Promise<RealtimeConnectedPayload> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error('Timed out waiting for realtime:connected')),
      3000,
    );
    socket.once('realtime:connected', (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
    socket.once('connect_error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
  });
}

function waitForEvent<K extends keyof ServerToClientEvents>(
  socket: TypedClientSocket,
  event: K,
): Promise<Parameters<ServerToClientEvents[K]>[0]> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for event '${String(event)}'`)),
      3000,
    );
    (socket.once as (ev: string, listener: (payload: unknown) => void) => void)(
      String(event),
      (payload) => {
        clearTimeout(timer);
        resolve(payload as Parameters<ServerToClientEvents[K]>[0]);
      },
    );
  });
}

describe('M10-T01 Tenant-Isolated Socket.IO Real-Time Event Hub', () => {
  const restAId = '11111111-1111-1111-1111-111111111111';
  const restBId = '22222222-2222-2222-2222-222222222222';
  const tableA1Id = '33333333-3333-3333-3333-333333333333';
  const tableA2Id = '33333333-4444-4444-4444-444444444444';
  const categoryId = '44444444-4444-4444-4444-444444444444';
  const menuItemId = '55555555-5555-5555-5555-555555555555';
  const orderId = '66666666-6666-6666-6666-666666666666';
  const orderItemId = '77777777-7777-7777-7777-777777777777';
  const sessionId = '88888888-8888-8888-8888-888888888888';
  const callId = '99999999-9999-9999-9999-999999999999';
  const staffAId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const waiterAId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const kitchenAId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  const staffBId = 'dddddddd-dddd-dddd-dddd-dddddddddddd';
  const portalStaffId = 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
  const impReqId = 'ffffffff-ffff-ffff-ffff-ffffffffffff';

  const now = new Date('2026-12-03T12:00:00.000Z');
  const nowIso = now.toISOString();

  const staffAToken = authService.generateAccessToken({
    sub: staffAId,
    role: 'admin',
    realm: 'admin',
    restaurantId: restAId,
    hasActivePlan: true,
  });
  const waiterAToken = authService.generateAccessToken({
    sub: waiterAId,
    role: 'waiter',
    realm: 'admin',
    restaurantId: restAId,
    hasActivePlan: true,
  });
  const kitchenAToken = authService.generateAccessToken({
    sub: kitchenAId,
    role: 'kitchen',
    realm: 'admin',
    restaurantId: restAId,
    hasActivePlan: true,
  });
  const staffBToken = authService.generateAccessToken({
    sub: staffBId,
    role: 'admin',
    realm: 'admin',
    restaurantId: restBId,
    hasActivePlan: true,
  });
  const portalToken = authService.generateAccessToken({
    sub: portalStaffId,
    role: 'super_admin',
    realm: 'portal',
  });
  const supportPortalToken = authService.generateAccessToken({
    sub: portalStaffId,
    role: 'support',
    realm: 'portal',
  });

  const restA: Restaurant = {
    id: restAId,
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

  const tableA1: Table = {
    id: tableA1Id,
    restaurantId: restAId,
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

  const tableA2: Table = {
    ...tableA1,
    id: tableA2Id,
    tableNumber: 'T-02',
  };

  const sampleOrder: OrderDTO = {
    id: orderId,
    restaurantId: restAId,
    tableId: tableA1Id,
    tableNumber: 'T-01',
    tableSessionId: sessionId,
    orderNumber: 'ORD-0001',
    idempotencyKey: 'idem-socket-test-1',
    orderType: 'dine_in',
    placedBy: 'diner',
    placedByUserId: staffAId,
    guestName: 'Riya',
    guestNotes: 'No onions',
    status: 'pending',
    paymentMode: 'counter',
    paymentStatus: 'unpaid',
    subtotalPaise: 30000,
    gstRateBps: 500,
    cgstPaise: 750,
    sgstPaise: 750,
    taxPaise: 1500,
    discountPaise: 0,
    totalPaise: 31500,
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
        itemName: 'Malabar Parotta',
        dietaryType: 'veg',
        quantity: 2,
        unitBasePricePaise: 15000,
        modifiersTotalPaise: 0,
        lineTotalPaise: 30000,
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
        id: 'aaaaaaaa-1111-1111-1111-aaaaaaaaaaaa',
        orderId,
        provider: 'counter_cash',
        status: 'pending',
        amountPaise: 31500,
        currency: 'INR',
        gatewayOrderId: null,
        gatewayPaymentId: null,
        collectedByUserId: waiterAId,
        notes: null,
        paidAt: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      },
    ],
  };

  const sampleSession: TableSessionDTO = {
    id: sessionId,
    restaurantId: restAId,
    tableId: tableA1Id,
    status: 'open',
    partySize: 4,
    openedBy: 'staff',
    openedAt: nowIso,
    billingRequestedAt: null,
    closedAt: null,
  };

  const sampleWaiterCall: WaiterCallDTO = {
    id: callId,
    restaurantId: restAId,
    tableId: tableA1Id,
    tableNumber: 'T-01',
    sectionName: 'Main',
    tableSessionId: sessionId,
    reason: 'water',
    note: 'Carafe please',
    status: 'pending',
    acknowledgedByUserId: null,
    acknowledgedAt: null,
    resolvedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const sampleMenuItem: MenuItemDTO = {
    id: menuItemId,
    restaurantId: restAId,
    categoryId,
    name: 'Malabar Parotta',
    description: 'Flaky layered flatbread',
    imageUrl: null,
    basePricePaise: 15000,
    dietaryType: 'veg',
    tags: [],
    prepTimeMinutes: 10,
    loyaltyPoints: 15,
    trackStock: true,
    stockQuantity: 4,
    lowStockThreshold: 2,
    isAvailable: true,
    isFeatured: false,
    sortOrder: 0,
    modifierGroups: [],
    recipeIngredients: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  let app: ReturnType<typeof createApp>;
  let httpServer: http.Server;
  let socketHandle: SocketServerHandle | null = null;
  let baseUrl = '';
  const openClients: TypedClientSocket[] = [];

  async function bootServer(opts?: Parameters<typeof initSocketServer>[1]) {
    app = createApp();
    httpServer = http.createServer(app);
    socketHandle = await initSocketServer(httpServer, {
      enableRedisAdapter: false,
      ...opts,
    });
    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = httpServer.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${addr.port}`;
  }

  function connectClient(auth: { token?: string; qrToken?: string }): TypedClientSocket {
    const client: TypedClientSocket = createClient(baseUrl, {
      path: '/socket.io',
      transports: ['websocket'],
      autoConnect: true,
      reconnection: false,
      auth,
    });
    openClients.push(client);
    return client;
  }

  beforeEach(() => {
    vi.restoreAllMocks();
    realtimeBus.resetTelemetry();
    vi.spyOn(auditService, 'record').mockResolvedValue({} as never);
    vi.spyOn(entitlementService, 'hasModule').mockResolvedValue(true);
    vi.spyOn(entitlementService, 'assertModuleAccess').mockResolvedValue(undefined);
    vi.spyOn(QrTokenRepository.prototype, 'findByToken').mockImplementation(async (token) => {
      if (token === 'qr-a1') {
        return {
          qrToken: {
            id: 'qr-1',
            restaurantId: restAId,
            tableId: tableA1Id,
            token: 'qr-a1',
            isActive: true,
            rotatedAt: null,
            createdAt: now,
          },
          restaurant: restA,
          table: tableA1,
          enabledModules: ['tipping', 'reviews', 'ordering'],
        };
      }
      if (token === 'qr-a2') {
        return {
          qrToken: {
            id: 'qr-2',
            restaurantId: restAId,
            tableId: tableA2Id,
            token: 'qr-a2',
            isActive: true,
            rotatedAt: null,
            createdAt: now,
          },
          restaurant: restA,
          table: tableA2,
          enabledModules: ['tipping', 'reviews', 'ordering'],
        };
      }
      if (token === 'qr-no-ordering') {
        return {
          qrToken: {
            id: 'qr-3',
            restaurantId: restAId,
            tableId: tableA1Id,
            token: 'qr-no-ordering',
            isActive: true,
            rotatedAt: null,
            createdAt: now,
          },
          restaurant: restA,
          table: tableA1,
          enabledModules: ['tipping', 'reviews'],
        };
      }
      return null;
    });
  });

  afterEach(async () => {
    while (openClients.length > 0) {
      const client = openClients.pop();
      client?.disconnect();
    }
    if (socketHandle) {
      await socketHandle.close();
      socketHandle = null;
    }
    if (httpServer && httpServer.listening) {
      await new Promise<void>((resolve) => {
        httpServer.close(() => resolve());
      });
    }
    realtimeBus.resetTelemetry();
  });

  it('rejects unauthenticated, portal-realm, revoked impersonation, and un-entitled handshakes', async () => {
    await bootServer();

    const noAuthErr = await waitForConnectError(connectClient({}));
    expect(noAuthErr.data?.code).toBe('UNAUTHORIZED');

    const portalErr = await waitForConnectError(connectClient({ token: portalToken }));
    expect(portalErr.data?.code).toBe('UNAUTHORIZED');

    const badRoleToken = authService.generateAccessToken({
      sub: staffAId,
      role: 'guest_viewer',
      realm: 'admin',
      restaurantId: restAId,
      hasActivePlan: true,
    });
    const roleErr = await waitForConnectError(connectClient({ token: badRoleToken }));
    expect(roleErr.data?.code).toBe('FORBIDDEN_ROLE');

    const revokedImpToken = authService.generateAccessToken({
      sub: staffAId,
      role: 'admin',
      realm: 'admin',
      restaurantId: restAId,
      hasActivePlan: true,
      isImpersonated: true,
      impersonationRequestId: impReqId,
      impersonatorId: portalStaffId,
    });
    vi.spyOn(impersonationSessionService, 'verifyActive').mockResolvedValueOnce(false);
    const impErr = await waitForConnectError(connectClient({ token: revokedImpToken }));
    expect(impErr.data?.code).toBe('UNAUTHORIZED');

    vi.spyOn(entitlementService, 'hasModule').mockResolvedValueOnce(false);
    const moduleErr = await waitForConnectError(connectClient({ token: staffAToken }));
    expect(moduleErr.data?.code).toBe('MODULE_NOT_INCLUDED');

    const dinerNoModErr = await waitForConnectError(connectClient({ qrToken: 'qr-no-ordering' }));
    expect(dinerNoModErr.data?.code).toBe('MODULE_NOT_INCLUDED');
  });

  it('enforces strict restaurant:<id> room isolation and rejects cross-tenant room joins', async () => {
    await bootServer();

    const staffA = connectClient({ token: waiterAToken });
    const connA = await waitForConnectedEvent(staffA);
    expect(connA).toMatchObject({
      audience: 'staff',
      restaurantId: restAId,
      tableId: null,
      room: `restaurant:${restAId}`,
    });

    const staffB = connectClient({ token: staffBToken });
    const connB = await waitForConnectedEvent(staffB);
    expect(connB.room).toBe(`restaurant:${restBId}`);

    const dinerA1 = connectClient({ qrToken: 'qr-a1' });
    const connDiner = await waitForConnectedEvent(dinerA1);
    expect(connDiner).toMatchObject({
      audience: 'diner',
      restaurantId: restAId,
      tableId: tableA1Id,
      room: `diner:table:${restAId}:${tableA1Id}`,
    });

    // Cross-tenant join by staff A -> rejected & counted
    const crossStaffAck = await staffA.emitWithAck('room:join', {
      room: `restaurant:${restBId}`,
    });
    expect(crossStaffAck).toMatchObject({
      ok: false,
      code: 'FORBIDDEN_CROSS_TENANT',
    });

    // Staff joining own room succeeds idempotently
    const ownStaffAck = await staffA.emitWithAck('room:join', {
      room: `restaurant:${restAId}`,
    });
    expect(ownStaffAck).toEqual({
      ok: true,
      room: `restaurant:${restAId}`,
    });

    // Diner attempting to join staff room OR another table fails closed
    const dinerStaffJoinAck = await dinerA1.emitWithAck('room:join', {
      room: `restaurant:${restAId}`,
    });
    expect(dinerStaffJoinAck).toMatchObject({
      ok: false,
      code: 'FORBIDDEN_CROSS_TENANT',
    });

    const dinerOtherTableAck = await dinerA1.emitWithAck('room:join', {
      room: `diner:table:${restAId}:${tableA2Id}`,
    });
    expect(dinerOtherTableAck).toMatchObject({
      ok: false,
      code: 'FORBIDDEN_CROSS_TENANT',
    });

    // Cross-tenant leak assertion
    const receivedByB: unknown[] = [];
    staffB.on('order:created', (evt) => receivedByB.push(evt));

    const orderForA = waitForEvent(staffA, 'order:created');
    realtimeBus.emitOrderCreated(sampleOrder);
    await orderForA;

    await new Promise((r) => setTimeout(r, 80));
    expect(receivedByB).toHaveLength(0);
    expect(realtimeBus.getTelemetrySnapshot().crossTenantJoinRejections).toBe(3);
  });

  it('delivers post-commit REST events for orders, kitchen items, payments, auto-86, tables, and waiter calls cleanly', async () => {
    await bootServer();

    const adminSocket = connectClient({ token: staffAToken });
    const kitchenSocket = connectClient({ token: kitchenAToken });
    const dinerT1 = connectClient({ qrToken: 'qr-a1' });
    const dinerT2 = connectClient({ qrToken: 'qr-a2' });

    await Promise.all([
      waitForConnectedEvent(adminSocket),
      waitForConnectedEvent(kitchenSocket),
      waitForConnectedEvent(dinerT1),
      waitForConnectedEvent(dinerT2),
    ]);

    const t2Orders: unknown[] = [];
    const t2Calls: unknown[] = [];
    const dinerConfigEvents: unknown[] = [];
    dinerT2.on('order:created', (e) => t2Orders.push(e));
    dinerT2.on('waiter_call:created', (e) => t2Calls.push(e));
    dinerT1.on('table:config_updated', (e) => dinerConfigEvents.push(e));

    // 1. Place order -> order:created + auto-stock 86 event
    vi.spyOn(orderRepository, 'placeOrder').mockImplementationOnce(async (params) => {
      params.onMenuAvailabilityChanged?.([
        { menuItemId, itemName: 'Malabar Parotta', isAvailable: false },
      ]);
      return { order: sampleOrder, idempotentReplay: false };
    });

    const staffCreatedP = waitForEvent(kitchenSocket, 'order:created');
    const dinerCreatedP = waitForEvent(dinerT1, 'order:created');
    const auto86P = waitForEvent(dinerT1, 'menu:item_availability_changed');

    const orderRes = await request(app)
      .post('/api/v1/public/orders')
      .send({
        token: 'qr-a1',
        idempotencyKey: 'idem-socket-test-1',
        orderType: 'dine_in',
        paymentMode: 'counter',
        items: [{ menuItemId, quantity: 2 }],
      });
    expect(orderRes.status).toBe(201);

    const [staffCreated, dinerCreated, auto86Evt] = await Promise.all([
      staffCreatedP,
      dinerCreatedP,
      auto86P,
    ]);
    expect(staffCreated.payload.order.placedByUserId).toBe(staffAId);
    expect(dinerCreated.payload.order.placedByUserId).toBeNull();
    expect(dinerCreated.payload.order.payments[0]?.collectedByUserId).toBeNull();
    expect(auto86Evt.payload).toEqual({
      menuItemId,
      itemName: 'Malabar Parotta',
      isAvailable: false,
      source: 'auto_stock_86',
    });

    // 2. KDS item status update -> order:item_status_changed
    vi.spyOn(orderRepository, 'updateOrderItemStatus').mockResolvedValueOnce({
      ...sampleOrder,
      status: 'preparing',
      items: [{ ...sampleOrder.items[0]!, kitchenStatus: 'preparing' }],
    });
    const itemEvtP = waitForEvent(adminSocket, 'order:item_status_changed');
    const kdsRes = await request(app)
      .patch(`/api/v1/admin/restaurants/${restAId}/orders/${orderId}/items/${orderItemId}/status`)
      .set('Authorization', `Bearer ${kitchenAToken}`)
      .send({ kitchenStatus: 'preparing' });
    expect(kdsRes.status).toBe(200);
    const itemEvt = await itemEvtP;
    expect(itemEvt.payload.kitchenStatus).toBe('preparing');

    // 3. Diner waiter call -> waiter_call:created & respond -> waiter_call:updated
    vi.spyOn(waiterCallRepository, 'createPublicCall').mockResolvedValueOnce({
      call: sampleWaiterCall,
      deduplicated: false,
    });
    const callCreatedP = waitForEvent(adminSocket, 'waiter_call:created');
    const callRes = await request(app).post('/api/v1/public/waiter-calls').send({
      token: 'qr-a1',
      reason: 'water',
      note: 'Carafe please',
    });
    expect(callRes.status).toBe(201);
    const callCreated = await callCreatedP;
    expect(callCreated.payload.waiterCall.tableNumber).toBe('T-01');

    vi.spyOn(waiterCallRepository, 'respond').mockResolvedValueOnce({
      ...sampleWaiterCall,
      status: 'acknowledged',
      acknowledgedByUserId: waiterAId,
      acknowledgedAt: nowIso,
    });
    const callUpdatedDinerP = waitForEvent(dinerT1, 'waiter_call:updated');
    const respRes = await request(app)
      .post(`/api/v1/admin/restaurants/${restAId}/waiter-calls/${callId}/respond`)
      .set('Authorization', `Bearer ${waiterAToken}`)
      .send({ action: 'acknowledge' });
    expect(respRes.status).toBe(200);
    const callUpdatedDiner = await callUpdatedDinerP;
    expect(callUpdatedDiner.payload.waiterCall.acknowledgedByUserId).toBeNull();

    // 4. Seat / Free table + Table Config update (config is staff-only)
    vi.spyOn(tableRepository, 'findById').mockResolvedValue(tableA1);
    vi.spyOn(tableSessionRepository, 'ensureLiveSession').mockResolvedValueOnce({
      session: sampleSession,
      created: true,
    });
    const sessionEvtP = waitForEvent(dinerT1, 'table:session_updated');
    const seatRes = await request(app)
      .post(`/api/v1/admin/restaurants/${restAId}/tables/${tableA1Id}/seat`)
      .set('Authorization', `Bearer ${waiterAToken}`)
      .send({ partySize: 4 });
    expect(seatRes.status).toBe(201);
    expect((await sessionEvtP).payload.action).toBe('seated');

    vi.spyOn(tableRepository, 'updateConfig').mockResolvedValueOnce({
      ...tableA1,
      isReserved: true,
      reservationName: 'Private VIP',
    });
    vi.spyOn(tableRepository, 'findByRestaurant').mockResolvedValueOnce([
      { ...tableA1, isReserved: true, reservationName: 'Private VIP' },
    ]);
    vi.spyOn(tableSessionRepository, 'findLiveByRestaurant').mockResolvedValueOnce([sampleSession]);
    vi.spyOn(QrTokenRepository.prototype, 'findByRestaurant').mockResolvedValueOnce([]);
    vi.spyOn(waiterCallRepository, 'findByRestaurant').mockResolvedValueOnce([]);
    const staffTableCfgP = waitForEvent(adminSocket, 'table:config_updated');
    const patchTblRes = await request(app)
      .patch(`/api/v1/admin/restaurants/${restAId}/tables/${tableA1Id}`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({ isReserved: true, reservationName: 'Private VIP' });
    expect(patchTblRes.status).toBe(200);
    expect((await staffTableCfgP).payload.table.reservationName).toBe('Private VIP');

    // 5. Menu availability admin toggle
    vi.spyOn(menuRepository, 'findMenuItemById').mockResolvedValueOnce(sampleMenuItem);
    vi.spyOn(menuRepository, 'toggleAvailability').mockResolvedValueOnce({
      ...sampleMenuItem,
      isAvailable: false,
    });
    const menuToggleP = waitForEvent(adminSocket, 'menu:item_availability_changed');
    const toggleRes = await request(app)
      .patch(`/api/v1/admin/restaurants/${restAId}/menu/items/${menuItemId}/availability`)
      .set('Authorization', `Bearer ${staffAToken}`)
      .send({ isAvailable: false });
    expect(toggleRes.status).toBe(200);
    expect((await menuToggleP).payload.source).toBe('admin');

    // 6. Counter payment capture -> order:payment_updated (sanitized collector ID for diner)
    vi.spyOn(orderRepository, 'recordCounterPayment').mockResolvedValueOnce({
      ...sampleOrder,
      paymentStatus: 'paid',
      payments: [
        {
          ...sampleOrder.payments[0]!,
          provider: 'counter_upi',
          status: 'captured',
          collectedByUserId: waiterAId,
          paidAt: nowIso,
        },
      ],
    });
    const staffPayEvtP = waitForEvent(adminSocket, 'order:payment_updated');
    const dinerPayEvtP = waitForEvent(dinerT1, 'order:payment_updated');
    const payRes = await request(app)
      .post(`/api/v1/admin/restaurants/${restAId}/orders/${orderId}/payments/counter`)
      .set('Authorization', `Bearer ${waiterAToken}`)
      .send({ provider: 'counter_upi' });
    expect(payRes.status).toBe(200);
    const [staffPayEvt, dinerPayEvt] = await Promise.all([staffPayEvtP, dinerPayEvtP]);
    expect(staffPayEvt.payload.paymentStatus).toBe('paid');
    expect(staffPayEvt.payload.order.payments[0]?.collectedByUserId).toBe(waiterAId);
    expect(dinerPayEvt.payload.order.payments[0]?.collectedByUserId).toBeNull();

    await new Promise((r) => setTimeout(r, 60));
    expect(t2Orders).toHaveLength(0);
    expect(t2Calls).toHaveLength(0);
    expect(dinerConfigEvents).toHaveLength(0);
  });

  it('supports telemetry ping RTT, auth:refresh rotation, graceful Redis adapter fallback, and /portal/system/health metrics', async () => {
    const fakePub = {
      status: 'wait',
      connect: vi.fn().mockRejectedValue(new Error('Redis connection refused')),
      duplicate: vi.fn().mockReturnValue({
        status: 'wait',
        connect: vi.fn(),
        on: vi.fn(),
        disconnect: vi.fn(),
      }),
      on: vi.fn(),
      disconnect: vi.fn(),
      quit: vi.fn(),
    } as unknown as Redis;

    await bootServer({
      enableRedisAdapter: true,
      redisPubClient: fakePub,
      redisSubClient: fakePub.duplicate(),
    });
    expect(socketHandle?.adapterMode).toBe('memory');

    const staffA = connectClient({ token: staffAToken });
    await waitForConnectedEvent(staffA);

    const pong = await staffA.emitWithAck('telemetry:ping', { clientSentAtMs: Date.now() });
    expect(pong.ok).toBe(true);
    expect(pong.serverReceivedAtMs).toBeGreaterThan(0);

    const refreshOk = await staffA.emitWithAck('auth:refresh', { token: waiterAToken });
    expect(refreshOk).toEqual({ ok: true, room: `restaurant:${restAId}` });

    // Trigger sample emit to populate latency telemetry
    const evtP: Promise<RealtimeEventEnvelope<unknown>> = waitForEvent(staffA, 'order:created');
    realtimeBus.emitOrderCreated(sampleOrder);
    await evtP;

    vi.spyOn(dbClient, 'checkDbConnection').mockResolvedValue(true);
    vi.spyOn(redisClient, 'checkRedisConnection').mockResolvedValue(true);
    const healthRes = await request(app)
      .get('/api/v1/portal/system/health')
      .set('Authorization', `Bearer ${supportPortalToken}`);

    expect(healthRes.status).toBe(200);
    expect(healthRes.body.components.realtime).toMatchObject({
      status: 'degraded',
      initialized: true,
      adapter: 'memory',
      redisAdapterConfigured: true,
      connectedSockets: 1,
      staffSockets: 1,
      dinerSockets: 0,
      activeRestaurantRooms: 1,
      eventsEmitted: 2,
      emitErrors: 0,
    });
    expect(healthRes.body.components.realtime.avgEmitLatencyMs).toBeGreaterThanOrEqual(0);
    expect(healthRes.body.components.realtime.p95EmitLatencyMs).toBeGreaterThanOrEqual(0);

    // Refreshing with a token from Restaurant B must reject and force-disconnect
    const refreshBad = await staffA.emitWithAck('auth:refresh', { token: staffBToken });
    expect(refreshBad).toMatchObject({
      ok: false,
      code: 'FORBIDDEN_CROSS_TENANT',
    });
  });
});
