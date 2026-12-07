import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import postgres from 'postgres';
import { PlacePublicOrderSchema } from '@tiptable/shared';
import { createApp } from '../src/app.js';
import { env } from '../src/config/env.js';
import { authService } from '../src/services/authService.js';
import { loyaltyService } from '../src/services/loyaltyService.js';
import { impersonationSessionService } from '../src/services/impersonationSessionService.js';
import { encryptVpa, decryptVpa } from '../src/services/crypto.js';
import { QrTokenRepository } from '../src/repositories/qrTokenRepository.js';
import { RestaurantRepository } from '../src/repositories/restaurantRepository.js';
import { StaffRepository } from '../src/repositories/staffRepository.js';
import { PageEventRepository } from '../src/repositories/pageEventRepository.js';
import { CSRF_COOKIE_NAME, CSRF_HEADER_NAME } from '../src/middleware/csrf.js';
import type { Restaurant, Staff } from '../src/db/schema/index.js';

describe('M12-T03 Enterprise OWASP Top-10 & RLS Security Audit', () => {
  const app = createApp();
  const auditSql = postgres(env.DATABASE_URL, { max: 1, connect_timeout: 5 });

  const restaurantAId = '11111111-1111-4111-8111-111111111111';
  const restaurantBId = '22222222-2222-4222-8222-222222222222';
  const dinerProfileId = 'dddd1111-1111-4111-8111-111111111111';
  const adminUserId = 'aaaa1111-1111-4111-8111-111111111111';
  const portalAdminId = '99991111-1111-4111-8111-111111111111';
  const portalSupportId = '99992222-2222-4222-8222-222222222222';
  const now = new Date('2026-12-07T16:00:00.000Z');

  const restaurantBFixture: Restaurant = {
    id: restaurantBId,
    groupId: null,
    name: 'Audit Bistro Bandra',
    slug: 'audit-bistro-bandra',
    logoUrl: null,
    googleReviewUrl: 'https://g.page/r/audit-bistro',
    tipPresets: [20, 50, 100, 200],
    minTipInr: 10,
    maxTipInr: 5000,
    tippingEnabled: true,
    reviewsEnabled: true,
    adminLayout: 'pill',
    isActive: true,
    isSuspended: false,
    suspensionReason: null,
    createdAt: now,
    updatedAt: now,
  };

  const adminRestaurantAToken = authService.generateAccessToken({
    sub: adminUserId,
    role: 'owner',
    realm: 'admin',
    restaurantId: restaurantAId,
    hasActivePlan: true,
  });

  const portalSuperAdminToken = authService.generateAccessToken({
    sub: portalAdminId,
    role: 'super_admin',
    realm: 'portal',
  });

  const portalSupportToken = authService.generateAccessToken({
    sub: portalSupportId,
    role: 'support',
    realm: 'portal',
  });

  const impersonatedAdminToken = authService.generateAccessToken({
    sub: adminUserId,
    role: 'owner',
    realm: 'admin',
    restaurantId: restaurantAId,
    hasActivePlan: true,
    isImpersonated: true,
    impersonationRequestId: '77777777-7777-4777-8777-777777777777',
    impersonatorId: portalSupportId,
    impersonatorEmail: 'support@tiptable.in',
  });

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await auditSql.end({ timeout: 5 });
  });

  describe('OWASP A01 — Broken Access Control & Cross-Realm / Cross-Tenant Isolation', () => {
    it('blocks cross-realm JWT tokens across admin, portal, and diner endpoints with 401', async () => {
      const { token: dinerToken } = loyaltyService.signDinerToken(dinerProfileId, restaurantAId);

      const portalOnAdminMe = await request(app)
        .get('/api/v1/admin/auth/me')
        .set('Authorization', `Bearer ${portalSuperAdminToken}`);
      expect(portalOnAdminMe.status).toBe(401);

      const portalOnBranches = await request(app)
        .get('/api/v1/admin/auth/branches')
        .set('Authorization', `Bearer ${portalSuperAdminToken}`);
      expect(portalOnBranches.status).toBe(401);

      const adminOnPortal = await request(app)
        .get('/api/v1/portal/restaurants')
        .set('Authorization', `Bearer ${adminRestaurantAToken}`);
      expect(adminOnPortal.status).toBe(401);

      const dinerOnAdmin = await request(app)
        .get('/api/v1/admin/auth/me')
        .set('Authorization', `Bearer ${dinerToken}`);
      expect(dinerOnAdmin.status).toBe(401);

      const dinerOnPortal = await request(app)
        .get('/api/v1/portal/restaurants')
        .set('Authorization', `Bearer ${dinerToken}`);
      expect(dinerOnPortal.status).toBe(401);
    });

    it('rejects diner loyalty token belonging to Restaurant A when querying Restaurant B', async () => {
      const { token: restaurantADinerToken } = loyaltyService.signDinerToken(
        dinerProfileId,
        restaurantAId,
      );

      vi.spyOn(QrTokenRepository.prototype, 'findByToken').mockResolvedValueOnce({
        qrToken: {
          id: 'qr-b-1',
          restaurantId: restaurantBId,
          tableId: null,
          token: 'qr-token-rest-b',
          isActive: true,
          createdAt: now,
          rotatedAt: null,
        },
        restaurant: restaurantBFixture,
        table: null,
        enabledModules: ['ordering'],
      });

      const res = await request(app)
        .get('/api/v1/public/loyalty/me?token=qr-token-rest-b')
        .set('Authorization', `Bearer ${restaurantADinerToken}`);

      expect(res.status).toBe(403);
      expect(res.body.status).toBe(403);
      expect(res.body.detail).toMatch(/does not belong to this restaurant/i);
    });

    it('rejects cross-tenant admin API access between restaurants with 403', async () => {
      const res = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantBId}/staff`)
        .set('Authorization', `Bearer ${adminRestaurantAToken}`);

      expect(res.status).toBe(403);
    });

    it('enforces portal support role boundaries on super-admin group linking', async () => {
      const res = await request(app)
        .post(`/api/v1/portal/restaurants/${restaurantBId}/group-link`)
        .set('Authorization', `Bearer ${portalSupportToken}`)
        .send({ groupName: 'Should Be Forbidden For Support' });

      expect(res.status).toBe(403);
    });

    it('blocks impersonated sessions from privileged branch switching', async () => {
      vi.spyOn(impersonationSessionService, 'verifyActive').mockResolvedValueOnce(true);

      const res = await request(app)
        .post('/api/v1/admin/auth/switch-branch')
        .set('Authorization', `Bearer ${impersonatedAdminToken}`)
        .send({ targetRestaurantId: restaurantBId });

      expect(res.status).toBe(403);
      expect(res.body.code).toBe('FORBIDDEN');
    });
  });

  describe('OWASP A02 & A05 — Cryptographic Hygiene, VPA Non-Exposure & Security Headers', () => {
    it('emits hardened Helmet CSP, HSTS, nosniff, and X-Frame-Options headers without X-Powered-By', async () => {
      const res = await request(app).get('/healthz');

      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['strict-transport-security']).toBeTruthy();
      expect(res.headers['content-security-policy']).toContain("default-src 'self'");
      expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(res.headers['content-security-policy']).toContain("object-src 'none'");
      expect(res.headers['x-powered-by']).toBeUndefined();
    });

    it('never exposes encrypted or masked staff VPAs in public staff directory responses', async () => {
      const encrypted = encryptVpa('secret.waiter@ybl');

      vi.spyOn(RestaurantRepository.prototype, 'findActiveById').mockResolvedValueOnce({
        ...restaurantBFixture,
        enabledModules: ['tipping'],
      });
      vi.spyOn(PageEventRepository.prototype, 'create').mockResolvedValueOnce(
        {} as unknown as Awaited<ReturnType<PageEventRepository['create']>>,
      );

      const mockedStaffRow: Staff = {
        id: '55555555-5555-4555-8555-555555555555',
        restaurantId: restaurantBId,
        displayName: 'Aarav',
        roleLabel: 'Server',
        photoUrl: null,
        vpaEncrypted: encrypted.ciphertext,
        vpaIv: encrypted.iv,
        vpaTag: encrypted.tag,
        vpaMasked: 's***@ybl',
        isActive: true,
        isOnShift: true,
        consentRecordedAt: now,
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };

      vi.spyOn(StaffRepository.prototype, 'findActiveByRestaurant').mockResolvedValueOnce([
        mockedStaffRow,
      ]);

      const res = await request(app).get(`/api/v1/public/restaurants/${restaurantBId}/staff`);
      expect(res.status).toBe(200);
      expect(res.body.staff).toEqual([
        {
          id: mockedStaffRow.id,
          displayName: 'Aarav',
          roleLabel: 'Server',
          photoUrl: null,
        },
      ]);

      const serialized = JSON.stringify(res.body);
      expect(serialized).not.toContain('vpaEncrypted');
      expect(serialized).not.toContain('vpaMasked');
      expect(serialized).not.toContain('@ybl');
      expect(serialized).not.toContain(encrypted.ciphertext);
    });

    it('uses randomized IVs for AES-256-GCM VPA encryption and rejects tampered auth tags', () => {
      const first = encryptVpa('server.one@okaxis');
      const second = encryptVpa('server.one@okaxis');

      expect(first.iv).not.toBe(second.iv);
      expect(first.ciphertext).not.toBe(second.ciphertext);
      expect(decryptVpa(first)).toBe('server.one@okaxis');
      expect(decryptVpa(second)).toBe('server.one@okaxis');

      const tamperedTag = Buffer.from(first.tag, 'base64');
      tamperedTag[0] = (tamperedTag[0] ?? 0) ^ 0xff;
      expect(() =>
        decryptVpa({
          ciphertext: first.ciphertext,
          iv: first.iv,
          tag: tamperedTag.toString('base64'),
        }),
      ).toThrow();
    });
  });

  describe('OWASP A03, A04 & A08 — Input Validation, RFC 7807 Hygiene, CSRF & Webhook Signatures', () => {
    it('returns sanitized RFC 7807 400 envelopes on malformed UUID path parameters', async () => {
      const responses = await Promise.all([
        request(app).get('/api/v1/public/restaurants/not-a-uuid/menu'),
        request(app)
          .get('/api/v1/admin/restaurants/not-a-uuid/staff')
          .set('Authorization', `Bearer ${adminRestaurantAToken}`),
        request(app)
          .get('/api/v1/portal/restaurants/not-a-uuid')
          .set('Authorization', `Bearer ${portalSuperAdminToken}`),
      ]);

      for (const res of responses) {
        expect([400, 403, 422]).toContain(res.status);
        expect(res.headers['content-type']).toContain('application/problem+json');
        expect(res.body).toEqual(
          expect.objectContaining({
            type: expect.any(String),
            title: expect.any(String),
            status: res.status,
            detail: expect.any(String),
            instance: expect.any(String),
          }),
        );
        expect(JSON.stringify(res.body)).not.toContain('22P02');
        expect(res.body.stack).toBeUndefined();
      }
    });

    it('fails closed when unconfigured and rejects invalid HMAC-SHA256 Razorpay webhooks with 403', async () => {
      const emptyRes = await request(app)
        .post('/api/v1/webhooks/razorpay')
        .set('content-type', 'application/json')
        .send('');
      expect(emptyRes.status).toBe(400);

      const mutableEnv = env as { RAZORPAY_WEBHOOK_SECRET?: string | undefined };
      const originalSecret = mutableEnv.RAZORPAY_WEBHOOK_SECRET;
      try {
        mutableEnv.RAZORPAY_WEBHOOK_SECRET = undefined;
        const failClosedRes = await request(app)
          .post('/api/v1/webhooks/razorpay')
          .set('content-type', 'application/json')
          .set('x-razorpay-signature', 'deadbeefinvalidhmacsignature')
          .set('x-razorpay-event-id', 'evt_unconfigured_001')
          .send({ event: 'payment.captured', payload: {} });
        expect(failClosedRes.status).toBe(503);
        expect(failClosedRes.body.code).toBe('PAYMENT_GATEWAY_NOT_CONFIGURED');

        mutableEnv.RAZORPAY_WEBHOOK_SECRET = 'audit-webhook-secret-123';
        const tamperedRes = await request(app)
          .post('/api/v1/webhooks/razorpay')
          .set('content-type', 'application/json')
          .set('x-razorpay-signature', 'deadbeefinvalidhmacsignature')
          .set('x-razorpay-event-id', 'evt_tamper_001')
          .send({ event: 'payment.captured', payload: {} });
        expect(tamperedRes.status).toBe(403);
        expect(tamperedRes.body.code).toBe('INVALID_WEBHOOK_SIGNATURE');
      } finally {
        mutableEnv.RAZORPAY_WEBHOOK_SECRET = originalSecret;
      }
    });

    it('strips client-supplied price override fields on PlacePublicOrderSchema', () => {
      const maliciousPayload = {
        token: 'table-qr-token-1',
        idempotencyKey: 'idem-order-security-001',
        orderType: 'dine_in',
        paymentMode: 'online',
        totalPaise: 1,
        subtotalPaise: 1,
        gstPaise: 0,
        discountPaise: 999999,
        items: [
          {
            menuItemId: '55555555-5555-4555-8555-555555555555',
            quantity: 2,
            unitPricePaise: 1,
            lineTotalPaise: 1,
          },
        ],
      };

      const parsed = PlacePublicOrderSchema.parse(maliciousPayload) as unknown as Record<
        string,
        unknown
      >;
      expect(parsed.totalPaise).toBeUndefined();
      expect(parsed.subtotalPaise).toBeUndefined();
      expect(parsed.gstPaise).toBeUndefined();
      expect(parsed.discountPaise).toBeUndefined();

      const item = (parsed.items as Array<Record<string, unknown>>)[0];
      expect(item?.unitPricePaise).toBeUndefined();
      expect(item?.lineTotalPaise).toBeUndefined();
    });

    it('blocks cookie-authenticated mutations missing double-submit CSRF tokens', async () => {
      const missingHeader = await request(app)
        .post('/api/v1/admin/auth/switch-branch')
        .set('Authorization', `Bearer ${adminRestaurantAToken}`)
        .set('Cookie', [`${CSRF_COOKIE_NAME}=csrf-token-val`, 'tiptable_admin_rf=refresh-val'])
        .send({ targetRestaurantId: restaurantBId });

      expect(missingHeader.status).toBe(403);

      const mismatchedHeader = await request(app)
        .post('/api/v1/admin/auth/switch-branch')
        .set('Authorization', `Bearer ${adminRestaurantAToken}`)
        .set('Cookie', [`${CSRF_COOKIE_NAME}=csrf-token-val`, 'tiptable_admin_rf=refresh-val'])
        .set(CSRF_HEADER_NAME, 'wrong-csrf-token')
        .send({ targetRestaurantId: restaurantBId });

      expect(mismatchedHeader.status).toBe(403);
    });
  });

  describe('Database Defense-in-Depth — Live PostgreSQL RLS Catalog Verification', () => {
    it('confirms EVERY public table with restaurant_id and root restaurants enforces FORCE ROW LEVEL SECURITY', async () => {
      const rows = await auditSql<
        Array<{
          table_name: string;
          rls_enabled: boolean;
          rls_forced: boolean;
          has_restaurant_id: boolean;
          policy_count: number;
        }>
      >`
        SELECT
          c.relname AS table_name,
          c.relrowsecurity AS rls_enabled,
          c.relforcerowsecurity AS rls_forced,
          EXISTS (
            SELECT 1
            FROM information_schema.columns col
            WHERE col.table_schema = 'public'
              AND col.table_name = c.relname
              AND col.column_name = 'restaurant_id'
          ) AS has_restaurant_id,
          (
            SELECT count(*)::int
            FROM pg_policies p
            WHERE p.schemaname = 'public'
              AND p.tablename = c.relname
          ) AS policy_count
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public'
          AND c.relkind = 'r'
        ORDER BY c.relname
      `;

      expect(rows.length).toBeGreaterThanOrEqual(34);

      const tenantTables = rows.filter(
        (r) => r.has_restaurant_id || r.table_name === 'restaurants',
      );
      expect(tenantTables.length).toBeGreaterThanOrEqual(34);

      const unguarded = tenantTables.filter(
        (r) => !r.rls_enabled || !r.rls_forced || r.policy_count < 1,
      );
      expect(unguarded).toEqual([]);
    });
  });
});
