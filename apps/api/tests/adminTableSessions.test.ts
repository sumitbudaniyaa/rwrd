import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { authService } from '../src/services/authService.js';
import { auditService } from '../src/services/auditService.js';
import { entitlementService } from '../src/services/entitlementService.js';
import { QrTokenRepository } from '../src/repositories/qrTokenRepository.js';
import { tableRepository } from '../src/repositories/tableRepository.js';
import { tableSessionRepository } from '../src/repositories/tableSessionRepository.js';
import { waiterCallRepository } from '../src/repositories/waiterCallRepository.js';
import { StaffRepository } from '../src/repositories/staffRepository.js';
import { PageEventRepository } from '../src/repositories/pageEventRepository.js';
import { ModuleNotIncludedError } from '../src/errors/appError.js';
import type { Restaurant, Table } from '../src/db/schema/index.js';
import type { TableSessionDTO, WaiterCallDTO } from '@tiptable/shared';

describe('M8-T05 Table Sessions & Waiter Call Queue APIs', () => {
  const app = createApp();
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const otherRestaurantId = '22222222-2222-2222-2222-222222222222';
  const tableId = '33333333-3333-3333-3333-333333333333';
  const sessionId = '44444444-4444-4444-4444-444444444444';
  const callId = '55555555-5555-5555-5555-555555555555';
  const adminUserId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const waiterUserId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const kitchenUserId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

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

  const now = new Date('2026-12-02T10:00:00.000Z');
  const nowIso = now.toISOString();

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
    tableNumber: 'Table 4',
    sectionName: 'Terrace',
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

  const sampleSession: TableSessionDTO = {
    id: sessionId,
    restaurantId,
    tableId,
    status: 'open',
    partySize: 4,
    openedBy: 'staff',
    openedAt: nowIso,
    billingRequestedAt: null,
    closedAt: null,
  };

  const sampleWaiterCall: WaiterCallDTO = {
    id: callId,
    restaurantId,
    tableId,
    tableNumber: 'Table 4',
    sectionName: 'Terrace',
    tableSessionId: sessionId,
    reason: 'water',
    note: 'Extra glasses please',
    status: 'pending',
    acknowledgedByUserId: null,
    acknowledgedAt: null,
    resolvedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(entitlementService, 'assertModuleAccess').mockResolvedValue();
    vi.spyOn(auditService, 'record').mockResolvedValue({ id: 'audit-1' } as never);
  });

  describe('Admin & Floor Table Session Lifecycle', () => {
    it('returns live floor state summary combining tables, active sessions, and pending calls', async () => {
      vi.spyOn(tableRepository, 'findByRestaurant').mockResolvedValueOnce([
        sampleTable,
        {
          ...sampleTable,
          id: '33333333-3333-3333-3333-333333333334',
          tableNumber: 'Table 5',
          isReserved: true,
          reservationName: 'Sharma',
        },
      ]);
      vi.spyOn(tableSessionRepository, 'findLiveByRestaurant').mockResolvedValueOnce([
        sampleSession,
      ]);
      vi.spyOn(QrTokenRepository.prototype, 'findByRestaurant').mockResolvedValueOnce([
        {
          id: 'qr-t4',
          restaurantId,
          tableId,
          token: 'tok-table-4',
          isActive: true,
          rotatedAt: null,
          createdAt: now,
        },
      ]);
      vi.spyOn(waiterCallRepository, 'findByRestaurant').mockResolvedValueOnce([sampleWaiterCall]);

      const res = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/tables/floor`)
        .set('Authorization', `Bearer ${waiterToken}`);

      expect(res.status).toBe(200);
      expect(res.body.summary).toEqual({
        totalTables: 2,
        vacantCount: 0,
        occupiedCount: 1,
        billingCount: 0,
        reservedCount: 1,
        pendingCallsCount: 1,
      });
      expect(res.body.tables[0].effectiveStatus).toBe('occupied');
      expect(res.body.tables[0].pendingCallsCount).toBe(1);
      expect(res.body.tables[1].effectiveStatus).toBe('reserved');
    });

    it('bulk-creates tables with unique QR tokens and updates table reservation config', async () => {
      vi.spyOn(tableRepository, 'bulkCreate').mockResolvedValueOnce([
        sampleTable,
        { ...sampleTable, id: 'tbl-2', tableNumber: 'Table 5' },
      ]);
      const rotateSpy = vi.spyOn(QrTokenRepository.prototype, 'rotate').mockResolvedValue({
        id: 'qr-new',
        restaurantId,
        tableId,
        token: 'generated-qr',
        isActive: true,
        rotatedAt: null,
        createdAt: now,
      });

      const bulkRes = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/tables/bulk`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ count: 2, prefix: 'Table', seats: 4, sectionName: 'Terrace' });

      expect(bulkRes.status).toBe(201);
      expect(bulkRes.body.created).toHaveLength(2);
      expect(rotateSpy).toHaveBeenCalledTimes(2);

      vi.spyOn(tableRepository, 'findById').mockResolvedValue(sampleTable);
      vi.spyOn(tableRepository, 'updateConfig').mockResolvedValueOnce({
        ...sampleTable,
        seats: 6,
        isReserved: true,
        reservationName: 'Mehta',
      });
      vi.spyOn(tableRepository, 'findByRestaurant').mockResolvedValueOnce([
        {
          ...sampleTable,
          seats: 6,
          isReserved: true,
          reservationName: 'Mehta',
        },
      ]);
      vi.spyOn(tableSessionRepository, 'findLiveByRestaurant').mockResolvedValueOnce([]);
      vi.spyOn(QrTokenRepository.prototype, 'findByRestaurant').mockResolvedValueOnce([]);
      vi.spyOn(waiterCallRepository, 'findByRestaurant').mockResolvedValueOnce([]);

      const patchRes = await request(app)
        .patch(`/api/v1/admin/restaurants/${restaurantId}/tables/${tableId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ seats: 6, isReserved: true, reservationName: 'Mehta', reservationPartySize: 5 });

      expect(patchRes.status).toBe(200);
      expect(patchRes.body.table.seats).toBe(6);
      expect(patchRes.body.table.effectiveStatus).toBe('reserved');
    });

    it('seats, marks bill requested, frees a table session, and responds to waiter calls', async () => {
      vi.spyOn(tableRepository, 'findById').mockResolvedValue(sampleTable);
      vi.spyOn(tableSessionRepository, 'ensureLiveSession').mockResolvedValueOnce({
        session: sampleSession,
        created: true,
      });

      const seatRes = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/tables/${tableId}/seat`)
        .set('Authorization', `Bearer ${waiterToken}`)
        .send({ partySize: 4 });

      expect(seatRes.status).toBe(201);
      expect(seatRes.body.session.status).toBe('open');

      vi.spyOn(tableSessionRepository, 'requestBill').mockResolvedValueOnce({
        ...sampleSession,
        status: 'billing',
        billingRequestedAt: nowIso,
      });
      const billRes = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/tables/${tableId}/request-bill`)
        .set('Authorization', `Bearer ${waiterToken}`);

      expect(billRes.status).toBe(200);
      expect(billRes.body.session.status).toBe('billing');

      vi.spyOn(waiterCallRepository, 'respond').mockResolvedValueOnce({
        ...sampleWaiterCall,
        status: 'acknowledged',
        acknowledgedByUserId: waiterUserId,
        acknowledgedAt: nowIso,
      });
      const ackRes = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/waiter-calls/${callId}/respond`)
        .set('Authorization', `Bearer ${waiterToken}`)
        .send({ action: 'acknowledge' });

      expect(ackRes.status).toBe(200);
      expect(ackRes.body.waiterCall.status).toBe('acknowledged');

      vi.spyOn(tableSessionRepository, 'closeSession').mockResolvedValueOnce({
        ...sampleSession,
        status: 'closed',
        closedAt: nowIso,
      });
      const freeRes = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/tables/${tableId}/free`)
        .set('Authorization', `Bearer ${waiterToken}`);

      expect(freeRes.status).toBe(200);
      expect(freeRes.body.freed).toBe(true);
      expect(freeRes.body.closedSession.status).toBe('closed');
    });
  });

  describe('Public QR Token Enrichment & Diner Waiter Calls', () => {
    it('enriches public QR token resolution with live table state when ordering module is enabled', async () => {
      vi.spyOn(QrTokenRepository.prototype, 'findByToken').mockResolvedValueOnce({
        qrToken: {
          id: 'qr-1',
          restaurantId,
          tableId,
          token: 'table4_qr',
          isActive: true,
          rotatedAt: null,
          createdAt: now,
        },
        restaurant: sampleRestaurant,
        table: sampleTable,
        enabledModules: ['tipping', 'reviews', 'ordering'],
      });
      vi.spyOn(PageEventRepository.prototype, 'create').mockResolvedValueOnce({} as never);
      vi.spyOn(StaffRepository.prototype, 'hasActiveStaff').mockResolvedValueOnce(true);
      vi.spyOn(tableSessionRepository, 'findLiveByTable').mockResolvedValueOnce({
        ...sampleSession,
        status: 'billing',
      });

      const res = await request(app).get('/api/v1/public/restaurants/token/table4_qr');
      expect(res.status).toBe(200);
      expect(res.body.table).toEqual({
        id: tableId,
        tableNumber: 'Table 4',
        section: 'Terrace',
        seats: 4,
        status: 'billing',
        activeSession: {
          id: sessionId,
          status: 'billing',
          partySize: 4,
          openedAt: nowIso,
        },
      });
    });

    it('lets diner join session and call waiter for a table QR token, rejecting missing ordering module or root QR', async () => {
      vi.spyOn(QrTokenRepository.prototype, 'findByToken').mockResolvedValue({
        qrToken: {
          id: 'qr-1',
          restaurantId,
          tableId,
          token: 'table4_qr',
          isActive: true,
          rotatedAt: null,
          createdAt: now,
        },
        restaurant: sampleRestaurant,
        table: sampleTable,
        enabledModules: ['ordering'],
      });
      vi.spyOn(tableSessionRepository, 'ensureLiveSession').mockResolvedValueOnce({
        session: { ...sampleSession, openedBy: 'qr' },
        created: true,
      });

      const joinRes = await request(app)
        .post('/api/v1/public/table-sessions/join')
        .send({ token: 'table4_qr', partySize: 3 });

      expect(joinRes.status).toBe(201);
      expect(joinRes.body.session.openedBy).toBe('qr');

      vi.spyOn(waiterCallRepository, 'createPublicCall').mockResolvedValueOnce({
        call: sampleWaiterCall,
        deduplicated: false,
      });
      const callRes = await request(app)
        .post('/api/v1/public/waiter-calls')
        .send({ token: 'table4_qr', reason: 'water', note: 'Extra glasses please' });

      expect(callRes.status).toBe(201);
      expect(callRes.body.call.reason).toBe('water');

      // Missing ordering module returns 403 MODULE_NOT_INCLUDED
      vi.spyOn(QrTokenRepository.prototype, 'findByToken').mockResolvedValueOnce({
        qrToken: {
          id: 'qr-2',
          restaurantId,
          tableId,
          token: 'tip_only_qr',
          isActive: true,
          rotatedAt: null,
          createdAt: now,
        },
        restaurant: sampleRestaurant,
        table: sampleTable,
        enabledModules: ['tipping', 'reviews'],
      });
      const blockedRes = await request(app)
        .post('/api/v1/public/waiter-calls')
        .send({ token: 'tip_only_qr', reason: 'assistance' });
      expect(blockedRes.status).toBe(403);
      expect(blockedRes.body.code).toBe('MODULE_NOT_INCLUDED');

      // Root QR without table returns 400 TABLE_REQUIRED
      vi.spyOn(QrTokenRepository.prototype, 'findByToken').mockResolvedValueOnce({
        qrToken: {
          id: 'qr-root',
          restaurantId,
          tableId: null,
          token: 'root_qr',
          isActive: true,
          rotatedAt: null,
          createdAt: now,
        },
        restaurant: sampleRestaurant,
        table: null,
        enabledModules: ['ordering'],
      });
      const rootQrRes = await request(app)
        .post('/api/v1/public/waiter-calls')
        .send({ token: 'root_qr', reason: 'bill' });
      expect(rootQrRes.status).toBe(400);
      expect(rootQrRes.body.code).toBe('TABLE_REQUIRED');
    });
  });

  describe('RBAC, Cross-Tenant & Entitlement Protection', () => {
    it('blocks kitchen role, restricts bulk creation from waiter, blocks cross-tenant, and enforces ordering module', async () => {
      const kitchenFloorRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/tables/floor`)
        .set('Authorization', `Bearer ${kitchenToken}`);
      expect(kitchenFloorRes.status).toBe(403);

      const waiterBulkRes = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/tables/bulk`)
        .set('Authorization', `Bearer ${waiterToken}`)
        .send({ count: 5, prefix: 'Table', seats: 4 });
      expect(waiterBulkRes.status).toBe(403);

      const crossTenantRes = await request(app)
        .get(`/api/v1/admin/restaurants/${otherRestaurantId}/tables/floor`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(crossTenantRes.status).toBe(403);

      vi.spyOn(entitlementService, 'assertModuleAccess').mockRejectedValueOnce(
        new ModuleNotIncludedError('Complete Ordering Suite'),
      );
      const moduleBlockedRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/waiter-calls`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(moduleBlockedRes.status).toBe(403);
      expect(moduleBlockedRes.body.code).toBe('MODULE_NOT_INCLUDED');
    });
  });
});
