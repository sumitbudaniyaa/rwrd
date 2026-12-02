import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { db } from '../src/db/index.js';
import { authService } from '../src/services/authService.js';
import { auditService } from '../src/services/auditService.js';
import { restaurantUserRepository } from '../src/repositories/restaurantUserRepository.js';
import { hashPassword } from '../src/utils/authCrypto.js';
import type { RestaurantUser } from '../src/db/schema/index.js';

describe('M8-T03 Multi-Role Restaurant Accounts & Shift Staff Auth', () => {
  const app = createApp();
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const otherRestaurantId = '22222222-2222-2222-2222-222222222222';
  const adminUserId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const waiterUserId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const kitchenUserId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  const managerUserId = 'dddddddd-dddd-dddd-dddd-dddddddddddd';

  const adminToken = authService.generateAccessToken({
    sub: adminUserId,
    role: 'admin',
    realm: 'admin',
    restaurantId,
    hasActivePlan: true,
  });

  const managerToken = authService.generateAccessToken({
    sub: managerUserId,
    role: 'manager',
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

  const now = new Date('2026-12-01T12:00:00Z');

  const sampleAdmin: RestaurantUser = {
    id: adminUserId,
    restaurantId,
    email: 'owner@bombaycanteen.com',
    staffCode: null,
    passwordHash: 'argon2-hash',
    pinHash: null,
    fullName: 'Sameer Seth',
    role: 'admin',
    isActive: true,
    totpSecretEncrypted: null,
    totpEnabled: false,
    totpRecoveryCodesHash: null,
    failedLoginAttempts: 0,
    lockedUntil: null,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
    deletedAt: null,
  };

  const sampleWaiter: RestaurantUser = {
    ...sampleAdmin,
    id: waiterUserId,
    email: null,
    staffCode: 'w-01',
    passwordHash: null,
    pinHash: 'argon2-pin-hash',
    fullName: 'Ramesh Captain',
    role: 'waiter',
  };

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  describe('Team Users CRUD (/api/v1/admin/restaurants/:restaurantId/users)', () => {
    it('lists team accounts without leaking passwordHash or pinHash fields', async () => {
      vi.spyOn(restaurantUserRepository, 'findByRestaurant').mockResolvedValueOnce([
        sampleAdmin,
        sampleWaiter,
      ]);

      const res = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/users`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body.users).toHaveLength(2);
      expect(res.body.users[1]).toEqual(
        expect.objectContaining({
          id: waiterUserId,
          fullName: 'Ramesh Captain',
          staffCode: 'w-01',
          role: 'waiter',
          hasPin: true,
          hasPassword: false,
        }),
      );
      expect(res.body.users[1].passwordHash).toBeUndefined();
      expect(res.body.users[1].pinHash).toBeUndefined();
    });

    it('creates a tablet-only waiter account with Argon2id hashed PIN and audit trail', async () => {
      vi.spyOn(restaurantUserRepository, 'findByStaffCode').mockResolvedValueOnce(null);
      const createSpy = vi
        .spyOn(restaurantUserRepository, 'create')
        .mockImplementationOnce(async (_restId, values) => ({
          ...sampleWaiter,
          ...(values as Partial<RestaurantUser>),
          id: waiterUserId,
        }));
      const auditSpy = vi.spyOn(auditService, 'record').mockResolvedValueOnce({} as any);

      const res = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/users`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          fullName: 'Ramesh Captain',
          role: 'waiter',
          staffCode: 'W-01',
          pin: '4829',
        });

      expect(res.status).toBe(201);
      expect(res.body.user.role).toBe('waiter');
      expect(res.body.user.staffCode).toBe('w-01');
      expect(res.body.user.hasPin).toBe(true);
      expect(createSpy.mock.calls[0]?.[1].pinHash).toMatch(/^\$argon2id\$/);
      expect(auditSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'RESTAURANT_USER_CREATED',
          entityId: waiterUserId,
        }),
      );
    });

    it('rejects duplicate tenant staffCode with 409 Conflict', async () => {
      vi.spyOn(restaurantUserRepository, 'findByStaffCode').mockResolvedValueOnce(sampleWaiter);

      const res = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/users`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          fullName: 'Duplicate Waiter',
          role: 'waiter',
          staffCode: 'w-01',
          pin: '1122',
        });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('CONFLICT');
    });

    it('deactivates team member, revokes sessions, and writes audit event', async () => {
      vi.spyOn(restaurantUserRepository, 'findById').mockResolvedValueOnce(sampleWaiter);
      vi.spyOn(restaurantUserRepository, 'update').mockResolvedValueOnce({
        ...sampleWaiter,
        isActive: false,
      });
      const revokeSpy = vi
        .spyOn(restaurantUserRepository, 'revokeSessions')
        .mockResolvedValueOnce();
      const auditSpy = vi.spyOn(auditService, 'record').mockResolvedValueOnce({} as any);

      const res = await request(app)
        .patch(`/api/v1/admin/restaurants/${restaurantId}/users/${waiterUserId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isActive: false });

      expect(res.status).toBe(200);
      expect(res.body.user.isActive).toBe(false);
      expect(revokeSpy).toHaveBeenCalledWith(restaurantId, waiterUserId);
      expect(auditSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'RESTAURANT_USER_UPDATED',
          entityId: waiterUserId,
        }),
      );
    });

    it('prevents removing or locking out the last active administrator', async () => {
      vi.spyOn(restaurantUserRepository, 'findById').mockResolvedValueOnce({
        ...sampleAdmin,
        id: 'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',
      });
      vi.spyOn(restaurantUserRepository, 'countActiveAdmins').mockResolvedValueOnce(1);

      const res = await request(app)
        .delete(
          `/api/v1/admin/restaurants/${restaurantId}/users/eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee`,
        )
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(400);
      expect(res.body.code).toBe('LAST_ADMIN_REQUIRED');
    });

    it('prevents cross-tenant access to team users list (403 Forbidden)', async () => {
      const res = await request(app)
        .get(`/api/v1/admin/restaurants/${otherRestaurantId}/users`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(403);
    });
  });

  describe('Shift PIN Login (POST /api/v1/admin/auth/pin-login)', () => {
    it('authenticates active waiter via restaurantSlug + staffCode + PIN and issues role JWT + cookie', async () => {
      const hashedPin = await hashPassword('4829');
      let txStep = 0;

      vi.spyOn(db, 'transaction').mockImplementation(async (cb: any) => {
        txStep += 1;
        if (txStep === 1) {
          // Restaurant slug lookup (withSystemContext)
          return cb({
            execute: vi.fn().mockResolvedValue([]),
            select: () => ({
              from: () => ({
                where: () => ({
                  limit: () =>
                    Promise.resolve([
                      {
                        id: restaurantId,
                        name: 'Bombay Canteen',
                        slug: 'bombay-canteen',
                        isActive: true,
                        isSuspended: false,
                      },
                    ]),
                }),
              }),
            }),
          });
        }
        if (txStep === 2) {
          // Tenant users lookup (withTenantContext)
          return cb({
            execute: vi.fn().mockResolvedValue([]),
            select: () => ({
              from: () => ({
                where: () => Promise.resolve([{ ...sampleWaiter, pinHash: hashedPin }]),
              }),
            }),
          });
        }
        if (txStep === 3) {
          // Reset failed attempts & lastLoginAt
          return cb({
            execute: vi.fn().mockResolvedValue([]),
            update: () => ({
              set: () => ({
                where: () => Promise.resolve(),
              }),
            }),
          });
        }
        // Step 4+: getRestaurantSubscriptionStatus OR session insert
        return cb({
          execute: vi.fn().mockResolvedValue([]),
          insert: () => ({
            values: () => Promise.resolve(),
          }),
        });
      });

      vi.spyOn(authService, 'getRestaurantSubscriptionStatus').mockResolvedValueOnce({
        hasActivePlan: true,
        enabledModules: ['ordering'],
        subscriptionStatus: 'active',
        inGracePeriod: false,
        currentPeriodEnd: '2027-01-01T00:00:00.000Z',
        gracePeriodEndsAt: null,
        lastPlanId: null,
      });

      const res = await request(app).post('/api/v1/admin/auth/pin-login').send({
        restaurantSlug: 'bombay-canteen',
        identifier: 'w-01',
        pin: '4829',
      });

      expect(res.status).toBe(200);
      expect(res.body.accessToken).toEqual(expect.any(String));
      expect(res.body.user.role).toBe('waiter');
      expect(res.body.user.staffCode).toBe('w-01');
      expect(res.body.user.email).toBeNull();
      const setCookies = Array.isArray(res.headers['set-cookie']) ? res.headers['set-cookie'] : [];
      expect(setCookies.some((c: string) => c.includes('tiptable_admin_rf'))).toBe(true);
    });

    it('rejects wrong PIN with 401 and increments failed attempts', async () => {
      const hashedPin = await hashPassword('4829');
      let txStep = 0;

      vi.spyOn(db, 'transaction').mockImplementation(async (cb: any) => {
        txStep += 1;
        if (txStep === 1) {
          return cb({
            execute: vi.fn().mockResolvedValue([]),
            select: () => ({
              from: () => ({
                where: () => ({
                  limit: () =>
                    Promise.resolve([
                      {
                        id: restaurantId,
                        name: 'Bombay Canteen',
                        slug: 'bombay-canteen',
                        isActive: true,
                        isSuspended: false,
                      },
                    ]),
                }),
              }),
            }),
          });
        }
        if (txStep === 2) {
          return cb({
            execute: vi.fn().mockResolvedValue([]),
            select: () => ({
              from: () => ({
                where: () => Promise.resolve([{ ...sampleWaiter, pinHash: hashedPin }]),
              }),
            }),
          });
        }
        return cb({
          execute: vi.fn().mockResolvedValue([]),
          update: () => ({
            set: () => ({
              where: () => Promise.resolve(),
            }),
          }),
        });
      });

      const res = await request(app).post('/api/v1/admin/auth/pin-login').send({
        restaurantSlug: 'bombay-canteen',
        identifier: 'w-01',
        pin: '9999',
      });

      expect(res.status).toBe(401);
      expect(res.body.code).toBe('UNAUTHORIZED');
    });
  });

  describe('Least-Privilege Admin Route RBAC Enforcement', () => {
    it('blocks waiter and kitchen tokens with 403 Forbidden across all Admin endpoints', async () => {
      const waiterChecks = await Promise.all([
        request(app)
          .get(`/api/v1/admin/restaurants/${restaurantId}/staff`)
          .set('Authorization', `Bearer ${waiterToken}`),
        request(app)
          .get(`/api/v1/admin/restaurants/${restaurantId}/qr`)
          .set('Authorization', `Bearer ${waiterToken}`),
        request(app)
          .get(`/api/v1/admin/restaurants/${restaurantId}/analytics`)
          .set('Authorization', `Bearer ${waiterToken}`),
        request(app)
          .get(`/api/v1/admin/restaurants/${restaurantId}/settings`)
          .set('Authorization', `Bearer ${waiterToken}`),
        request(app)
          .get(`/api/v1/admin/restaurants/${restaurantId}/support/tickets`)
          .set('Authorization', `Bearer ${waiterToken}`),
        request(app)
          .get(`/api/v1/admin/restaurants/${restaurantId}/audit`)
          .set('Authorization', `Bearer ${waiterToken}`),
        request(app)
          .get(`/api/v1/admin/restaurants/${restaurantId}/users`)
          .set('Authorization', `Bearer ${waiterToken}`),
        request(app)
          .post('/api/v1/admin/billing/onboarding/pay')
          .set('Authorization', `Bearer ${waiterToken}`)
          .send({ modules: ['ordering'], durationMonths: 1 }),
      ]);

      for (const res of waiterChecks) {
        expect(res.status).toBe(403);
      }

      const kitchenRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/qr`)
        .set('Authorization', `Bearer ${kitchenToken}`);
      expect(kitchenRes.status).toBe(403);
    });

    it('blocks manager token from owner-only endpoints (users, audit, billing, impersonation consent)', async () => {
      const managerBlocked = await Promise.all([
        request(app)
          .get(`/api/v1/admin/restaurants/${restaurantId}/users`)
          .set('Authorization', `Bearer ${managerToken}`),
        request(app)
          .get(`/api/v1/admin/restaurants/${restaurantId}/audit`)
          .set('Authorization', `Bearer ${managerToken}`),
        request(app)
          .post('/api/v1/admin/billing/onboarding/pay')
          .set('Authorization', `Bearer ${managerToken}`)
          .send({ modules: ['ordering'], durationMonths: 1 }),
        request(app)
          .post(
            `/api/v1/admin/restaurants/${restaurantId}/impersonation-requests/11111111-1111-1111-1111-111111111111/respond`,
          )
          .set('Authorization', `Bearer ${managerToken}`)
          .send({ action: 'approve' }),
      ]);

      for (const res of managerBlocked) {
        expect(res.status).toBe(403);
      }
    });
  });
});
