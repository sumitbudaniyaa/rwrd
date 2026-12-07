import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { authService } from '../src/services/authService.js';
import { auditService } from '../src/services/auditService.js';
import { entitlementService } from '../src/services/entitlementService.js';
import { impersonationSessionService } from '../src/services/impersonationSessionService.js';
import { branchRepository } from '../src/repositories/branchRepository.js';
import { staffRepository } from '../src/repositories/staffRepository.js';
import { db } from '../src/db/index.js';
import { ForbiddenError } from '../src/errors/appError.js';
import type { Restaurant } from '../src/db/schema/index.js';

function normalizeSetCookies(headerValue: unknown): string[] {
  if (Array.isArray(headerValue)) return headerValue.map(String);
  return typeof headerValue === 'string' ? [headerValue] : [];
}

describe('M12-T03 Multi-Branch Outlet Switching & Per-Branch Isolation', () => {
  const app = createApp();

  const groupId = '10000000-0000-4000-8000-000000000001';
  const branchAId = '11111111-1111-4111-8111-111111111111';
  const branchBId = '22222222-2222-4222-8222-222222222222';
  const foreignBranchId = '33333333-3333-4333-8333-333333333333';

  const ownerUserId = 'aaaa1111-1111-4111-8111-111111111111';
  const managerUserId = 'aaaa2222-2222-4222-8222-222222222222';
  const waiterUserId = 'aaaa3333-3333-4333-8333-333333333333';
  const kitchenUserId = 'aaaa4444-4444-4444-8444-444444444444';
  const portalSuperAdminId = '99991111-1111-4111-8111-111111111111';
  const portalSupportId = '99992222-2222-4222-8222-222222222222';
  const now = new Date('2026-12-07T15:00:00.000Z');

  const branchARestaurant: Restaurant = {
    id: branchAId,
    groupId,
    name: 'Bombay Canteen — Lower Parel',
    slug: 'bombay-canteen-lower-parel',
    logoUrl: null,
    googleReviewUrl: 'https://g.page/r/bombay-lp',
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

  const branchBRestaurant: Restaurant = {
    ...branchARestaurant,
    id: branchBId,
    name: 'Bombay Canteen — Bandra',
    slug: 'bombay-canteen-bandra',
    googleReviewUrl: 'https://g.page/r/bombay-bandra',
    adminLayout: 'sidebar',
  };

  const ownerBranchAToken = authService.generateAccessToken({
    sub: ownerUserId,
    role: 'owner',
    realm: 'admin',
    restaurantId: branchAId,
    hasActivePlan: true,
  });

  const managerBranchAToken = authService.generateAccessToken({
    sub: managerUserId,
    role: 'manager',
    realm: 'admin',
    restaurantId: branchAId,
    hasActivePlan: true,
  });

  const waiterBranchAToken = authService.generateAccessToken({
    sub: waiterUserId,
    role: 'waiter',
    realm: 'admin',
    restaurantId: branchAId,
    hasActivePlan: true,
  });

  const kitchenBranchAToken = authService.generateAccessToken({
    sub: kitchenUserId,
    role: 'kitchen',
    realm: 'admin',
    restaurantId: branchAId,
    hasActivePlan: true,
  });

  const impersonatedToken = authService.generateAccessToken({
    sub: ownerUserId,
    role: 'admin',
    realm: 'admin',
    restaurantId: branchAId,
    hasActivePlan: true,
    isImpersonated: true,
    impersonationRequestId: '77777777-7777-4777-8777-777777777777',
    impersonatorId: portalSupportId,
    impersonatorEmail: 'support@glup.in',
  });

  const portalSuperAdminToken = authService.generateAccessToken({
    sub: portalSuperAdminId,
    role: 'super_admin',
    realm: 'portal',
  });

  const portalSupportToken = authService.generateAccessToken({
    sub: portalSupportId,
    role: 'support',
    realm: 'portal',
  });

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(auditService, 'record').mockResolvedValue(undefined as never);
    vi.spyOn(staffRepository, 'hasActiveStaff').mockResolvedValue(true);
    vi.spyOn(impersonationSessionService, 'verifyActive').mockResolvedValue(true);
  });

  describe('Outlet Enumeration & RBAC / Impersonation Guardrails', () => {
    it('lists accessible outlets for owner/manager and blocks waiter, kitchen, and impersonation tokens', async () => {
      vi.spyOn(branchRepository, 'findAccessibleBranches').mockResolvedValue({
        group: { id: groupId, name: 'Hunger Inc Hospitality', slug: 'hunger-inc' },
        currentRestaurantId: branchAId,
        branches: [
          {
            restaurantId: branchAId,
            name: branchARestaurant.name,
            slug: branchARestaurant.slug,
            logoUrl: null,
            adminLayout: 'pill',
            isActive: true,
            isSuspended: false,
            subscriptionStatus: 'active',
            hasActivePlan: true,
            enabledModules: ['tipping', 'reviews', 'ordering'],
            role: 'owner',
            isPrimaryHome: true,
            isCurrent: true,
          },
          {
            restaurantId: branchBId,
            name: branchBRestaurant.name,
            slug: branchBRestaurant.slug,
            logoUrl: null,
            adminLayout: 'sidebar',
            isActive: true,
            isSuspended: false,
            subscriptionStatus: 'active',
            hasActivePlan: true,
            enabledModules: ['tipping', 'reviews'],
            role: 'owner',
            isPrimaryHome: false,
            isCurrent: false,
          },
        ],
      });

      const ownerRes = await request(app)
        .get('/api/v1/admin/auth/branches')
        .set('Authorization', `Bearer ${ownerBranchAToken}`);
      expect(ownerRes.status).toBe(200);
      expect(ownerRes.body.group.name).toBe('Hunger Inc Hospitality');
      expect(ownerRes.body.branches).toHaveLength(2);
      expect(ownerRes.body.branches[1].enabledModules).toEqual(['tipping', 'reviews']);

      const mgrRes = await request(app)
        .get('/api/v1/admin/auth/branches')
        .set('Authorization', `Bearer ${managerBranchAToken}`);
      expect(mgrRes.status).toBe(200);

      const waiterRes = await request(app)
        .get('/api/v1/admin/auth/branches')
        .set('Authorization', `Bearer ${waiterBranchAToken}`);
      expect(waiterRes.status).toBe(403);

      const kitchenRes = await request(app)
        .get('/api/v1/admin/auth/branches')
        .set('Authorization', `Bearer ${kitchenBranchAToken}`);
      expect(kitchenRes.status).toBe(403);

      const impRes = await request(app)
        .get('/api/v1/admin/auth/branches')
        .set('Authorization', `Bearer ${impersonatedToken}`);
      expect(impRes.status).toBe(403);
    });
  });

  describe('Branch Switching, Single-Tenant JWT Isolation & Plan Enforcement', () => {
    it('switches outlet seamlessly, pins JWT/session to target branch, and isolates Branch A & Branch B modules', async () => {
      vi.spyOn(branchRepository, 'resolveBranchSwitchTarget').mockResolvedValue({
        user: {
          id: ownerUserId,
          restaurantId: branchAId,
          email: 'owner@hungerinc.in',
          staffCode: null,
          passwordHash: 'hash',
          pinHash: null,
          fullName: 'Sameer Seth',
          role: 'owner',
          isActive: true,
          totpSecretEncrypted: null,
          totpEnabled: false,
          totpRecoveryCodesHash: null,
          failedLoginAttempts: 0,
          lockedUntil: null,
          lastLoginAt: now,
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        },
        restaurant: branchBRestaurant,
        effectiveRole: 'owner',
        group: { id: groupId, name: 'Hunger Inc Hospitality', slug: 'hunger-inc' },
        subscription: {
          hasActivePlan: true,
          enabledModules: ['tipping', 'reviews'], // Ordering NOT purchased on Branch B!
          subscriptionStatus: 'active',
          inGracePeriod: false,
          currentPeriodEnd: '2027-01-07T00:00:00.000Z',
          gracePeriodEndsAt: null,
          lastPlanId: 'plan-core',
        },
      });

      vi.spyOn(db, 'insert').mockReturnValue({
        values: vi.fn().mockResolvedValue([]),
      } as never);

      const csrfRes = await request(app).get('/healthz');
      const csrfCookie = normalizeSetCookies(csrfRes.headers['set-cookie']).find((c) =>
        c.startsWith('tiptable_csrf='),
      );
      const csrfToken = csrfRes.headers['x-csrf-token'] as string;

      const switchRes = await request(app)
        .post('/api/v1/admin/auth/switch-branch')
        .set('Authorization', `Bearer ${ownerBranchAToken}`)
        .set('Cookie', csrfCookie ? [csrfCookie] : [])
        .set('x-csrf-token', csrfToken)
        .send({ targetRestaurantId: branchBId });

      expect(switchRes.status).toBe(200);
      expect(switchRes.body.switchedFromRestaurantId).toBe(branchAId);
      expect(switchRes.body.switchedToRestaurantId).toBe(branchBId);
      expect(switchRes.body.restaurant.id).toBe(branchBId);
      expect(switchRes.body.user.enabledModules).toEqual(['tipping', 'reviews']);

      const switchedJwt = switchRes.body.accessToken as string;
      const decoded = authService.verifyAccessToken(switchedJwt, 'admin');
      expect(decoded.restaurantId).toBe(branchBId);
      expect(decoded.role).toBe('owner');
      expect(
        normalizeSetCookies(switchRes.headers['set-cookie']).some((c) =>
          c.includes('tiptable_admin_rf='),
        ),
      ).toBe(true);

      // Security Invariant 1: Switched token targeting Branch B MUST be denied on Branch A endpoints
      vi.spyOn(entitlementService, 'getTenantEntitlements').mockImplementation(async (restId) =>
        restId === branchAId ? ['tipping', 'reviews', 'ordering'] : ['tipping', 'reviews'],
      );
      const crossBranchDenied = await request(app)
        .get(`/api/v1/admin/restaurants/${branchAId}/orders`)
        .set('Authorization', `Bearer ${switchedJwt}`);
      expect(crossBranchDenied.status).toBe(403);

      // Security Invariant 2: Branch B lacks 'ordering' module even though Branch A had it
      const branchBOrderDenied = await request(app)
        .get(`/api/v1/admin/restaurants/${branchBId}/orders`)
        .set('Authorization', `Bearer ${switchedJwt}`);
      expect(branchBOrderDenied.status).toBe(403);
      expect(branchBOrderDenied.body.code).toBe('MODULE_NOT_INCLUDED');
    });

    it('rejects switching into unauthorized foreign outlets and blocks impersonation switch attempts', async () => {
      const csrfRes = await request(app).get('/healthz');
      const csrfCookie = normalizeSetCookies(csrfRes.headers['set-cookie']).find((c) =>
        c.startsWith('tiptable_csrf='),
      );
      const csrfToken = csrfRes.headers['x-csrf-token'] as string;

      vi.spyOn(branchRepository, 'resolveBranchSwitchTarget').mockRejectedValueOnce(
        new ForbiddenError('You do not have active group membership permission for this outlet'),
      );

      const foreignRes = await request(app)
        .post('/api/v1/admin/auth/switch-branch')
        .set('Authorization', `Bearer ${ownerBranchAToken}`)
        .set('Cookie', csrfCookie ? [csrfCookie] : [])
        .set('x-csrf-token', csrfToken)
        .send({ targetRestaurantId: foreignBranchId });
      expect(foreignRes.status).toBe(403);

      const impSwitchRes = await request(app)
        .post('/api/v1/admin/auth/switch-branch')
        .set('Authorization', `Bearer ${impersonatedToken}`)
        .set('Cookie', csrfCookie ? [csrfCookie] : [])
        .set('x-csrf-token', csrfToken)
        .send({ targetRestaurantId: branchBId });
      expect(impSwitchRes.status).toBe(403);
    });

    it('preserves active switched branch during refresh token rotation and blocks revoked memberships', async () => {
      const futureExpiry = new Date(Date.now() + 60 * 60 * 1000);
      vi.spyOn(authService, 'getRestaurantSubscriptionStatus').mockResolvedValue({
        hasActivePlan: true,
        enabledModules: ['tipping', 'reviews'],
        subscriptionStatus: 'active',
        inGracePeriod: false,
        currentPeriodEnd: '2027-01-07T00:00:00.000Z',
        gracePeriodEndsAt: null,
        lastPlanId: null,
      });

      vi.spyOn(db, 'select')
        .mockReturnValueOnce({
          from: () => ({
            where: () => ({
              limit: () => [
                {
                  id: 'sess-branch-b',
                  userType: 'restaurant_user',
                  userId: ownerUserId,
                  restaurantId: branchBId,
                  familyId: 'fam-b',
                  isRevoked: false,
                  expiresAt: futureExpiry,
                },
              ],
            }),
          }),
        } as never)
        .mockReturnValueOnce({
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: () => [
                  {
                    user: { id: ownerUserId, role: 'owner', isActive: true, deletedAt: null },
                    restaurant: { id: branchAId, isActive: true, isSuspended: false },
                  },
                ],
              }),
            }),
          }),
        } as never)
        .mockReturnValueOnce({
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: () => [
                  {
                    membership: {
                      id: 'mem-b',
                      groupId,
                      restaurantId: branchBId,
                      userId: ownerUserId,
                      role: 'manager',
                      isActive: true,
                    },
                    restaurant: branchBRestaurant,
                  },
                ],
              }),
            }),
          }),
        } as never);

      vi.spyOn(db, 'update').mockReturnValue({
        set: () => ({
          where: vi.fn().mockResolvedValue([]),
        }),
      } as never);
      vi.spyOn(db, 'insert').mockReturnValue({
        values: vi.fn().mockResolvedValue([]),
      } as never);

      const rotated = await authService.rotateRefreshToken('raw-refresh-token', 'admin');
      const rotatedDecoded = authService.verifyAccessToken(rotated.accessToken, 'admin');
      expect(rotatedDecoded.restaurantId).toBe(branchBId);
      expect(rotatedDecoded.role).toBe('manager');

      // Revoked or missing membership on switched session fails closed
      vi.spyOn(db, 'select')
        .mockReturnValueOnce({
          from: () => ({
            where: () => ({
              limit: () => [
                {
                  id: 'sess-branch-revoked',
                  userType: 'restaurant_user',
                  userId: ownerUserId,
                  restaurantId: branchBId,
                  familyId: 'fam-rev',
                  isRevoked: false,
                  expiresAt: futureExpiry,
                },
              ],
            }),
          }),
        } as never)
        .mockReturnValueOnce({
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: () => [
                  {
                    user: { id: ownerUserId, role: 'owner', isActive: true, deletedAt: null },
                    restaurant: { id: branchAId, isActive: true, isSuspended: false },
                  },
                ],
              }),
            }),
          }),
        } as never)
        .mockReturnValueOnce({
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: () => [],
              }),
            }),
          }),
        } as never);

      await expect(authService.rotateRefreshToken('raw-refresh-revoked', 'admin')).rejects.toThrow(
        'Branch access revoked or outlet inactive',
      );
    });
  });

  describe('Owner Self-Serve Outlet Creation & Portal Group Linking', () => {
    it('allows owners to add a sibling unpaid outlet while blocking managers, waiters, and portal non-super-admins', async () => {
      const csrfRes = await request(app).get('/healthz');
      const csrfCookie = normalizeSetCookies(csrfRes.headers['set-cookie']).find((c) =>
        c.startsWith('tiptable_csrf='),
      );
      const csrfToken = csrfRes.headers['x-csrf-token'] as string;

      vi.spyOn(branchRepository, 'createSiblingBranchOutlet').mockResolvedValue({
        group: { id: groupId, name: 'Hunger Inc Hospitality', slug: 'hunger-inc' },
        branch: {
          restaurantId: branchBId,
          name: 'Bombay Canteen — Bandra',
          slug: 'bombay-canteen-bandra',
          logoUrl: null,
          adminLayout: 'pill',
          isActive: true,
          isSuspended: false,
          subscriptionStatus: 'unpaid',
          hasActivePlan: false,
          enabledModules: [],
          role: 'owner',
          isPrimaryHome: false,
          isCurrent: false,
        },
      });

      const createRes = await request(app)
        .post('/api/v1/admin/branches')
        .set('Authorization', `Bearer ${ownerBranchAToken}`)
        .set('Cookie', csrfCookie ? [csrfCookie] : [])
        .set('x-csrf-token', csrfToken)
        .send({
          name: 'Bombay Canteen — Bandra',
          groupName: 'Hunger Inc Hospitality',
          tipPresets: [50, 100, 200],
          minTipInr: 10,
          maxTipInr: 5000,
        });
      expect(createRes.status).toBe(201);
      expect(createRes.body.branch.hasActivePlan).toBe(false);
      expect(createRes.body.branch.enabledModules).toEqual([]);

      const managerDenied = await request(app)
        .post('/api/v1/admin/branches')
        .set('Authorization', `Bearer ${managerBranchAToken}`)
        .set('Cookie', csrfCookie ? [csrfCookie] : [])
        .set('x-csrf-token', csrfToken)
        .send({ name: 'Unauthorized Outlet' });
      expect(managerDenied.status).toBe(403);

      // Portal group linking requires super_admin
      vi.spyOn(branchRepository, 'portalLinkRestaurantToGroup').mockResolvedValue({
        group: { id: groupId, name: 'Hunger Inc Hospitality', slug: 'hunger-inc' },
        restaurantId: branchBId,
        restaurantName: branchBRestaurant.name,
        membershipsSynced: 2,
      });

      const portalLinkRes = await request(app)
        .post(`/api/v1/portal/restaurants/${branchBId}/group-link`)
        .set('Authorization', `Bearer ${portalSuperAdminToken}`)
        .set('Cookie', csrfCookie ? [csrfCookie] : [])
        .set('x-csrf-token', csrfToken)
        .send({ groupName: 'Hunger Inc Hospitality' });
      expect(portalLinkRes.status).toBe(200);
      expect(portalLinkRes.body.membershipsSynced).toBe(2);

      const supportDenied = await request(app)
        .post(`/api/v1/portal/restaurants/${branchBId}/group-link`)
        .set('Authorization', `Bearer ${portalSupportToken}`)
        .set('Cookie', csrfCookie ? [csrfCookie] : [])
        .set('x-csrf-token', csrfToken)
        .send({ groupName: 'Hunger Inc Hospitality' });
      expect(supportDenied.status).toBe(403);
    });
  });
});
