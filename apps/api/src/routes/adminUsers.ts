import { Router, type Request, type Response, type NextFunction } from 'express';
import {
  CreateRestaurantUserSchema,
  RestaurantUserRoleSchema,
  UpdateRestaurantUserSchema,
  isOwnerAdminRole,
  normalizeRestaurantRole,
  type RestaurantUserDTO,
} from '@tiptable/shared';
import { z } from 'zod';
import { restaurantUserRepository } from '../repositories/restaurantUserRepository.js';
import { auditService } from '../services/auditService.js';
import { hashPassword } from '../utils/authCrypto.js';
import {
  RESTAURANT_OWNER_ROLES,
  requireAuth,
  requireRole,
  requireTenant,
} from '../middleware/rbac.js';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../errors/appError.js';
import type { RestaurantUser } from '../db/schema/index.js';

export const adminUsersRouter = Router();

const UuidSchema = z.string().guid('Valid UUID identifier is required');

export function toRestaurantUserDTO(user: RestaurantUser): RestaurantUserDTO {
  return {
    id: user.id,
    restaurantId: user.restaurantId,
    fullName: user.fullName,
    email: user.email,
    staffCode: user.staffCode,
    role: normalizeRestaurantRole(user.role),
    isActive: user.isActive,
    hasPin: Boolean(user.pinHash),
    hasPassword: Boolean(user.passwordHash),
    totpEnabled: user.totpEnabled,
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

/**
 * GET /api/v1/admin/restaurants/:restaurantId/users
 * Lists multi-role portal users (admin, manager, waiter, kitchen) for the tenant.
 * Restricted to admin/owner role.
 */
adminUsersRouter.get(
  '/admin/restaurants/:restaurantId/users',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_OWNER_ROLES),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const roleQuery = typeof req.query.role === 'string' ? req.query.role.trim() : undefined;

      if (roleQuery) {
        const parsedRole = RestaurantUserRoleSchema.safeParse(roleQuery);
        if (!parsedRole.success) {
          throw new ValidationError('Invalid role filter parameter');
        }
      }

      const rows = await restaurantUserRepository.findByRestaurant(restaurantId, roleQuery);
      res.status(200).json({ users: rows.map(toRestaurantUserDTO) });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/restaurants/:restaurantId/users
 * Provisions a manager, waiter, kitchen, or secondary admin account within the restaurant.
 * Restricted to admin/owner role.
 */
adminUsersRouter.post(
  '/admin/restaurants/:restaurantId/users',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_OWNER_ROLES),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const parsed = CreateRestaurantUserSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid team user payload', [
          {
            name: parsed.error.issues[0]?.path.join('.') || 'body',
            reason: parsed.error.issues[0]?.message || 'Validation failed',
          },
        ]);
      }

      const input = parsed.data;

      if (input.email) {
        const existingEmail = await restaurantUserRepository.findAnyByEmail(input.email);
        if (existingEmail) {
          throw new ConflictError('A restaurant user with this email already exists');
        }
      }

      if (input.staffCode) {
        const existingCode = await restaurantUserRepository.findByStaffCode(
          restaurantId,
          input.staffCode,
        );
        if (existingCode) {
          throw new ConflictError('A staff login code with this identifier already exists');
        }
      }

      const passwordHash = input.password ? await hashPassword(input.password) : null;
      const pinHash = input.pin ? await hashPassword(input.pin) : null;

      const created = await restaurantUserRepository.create(restaurantId, {
        restaurantId,
        fullName: input.fullName,
        role: input.role,
        email: input.email ?? null,
        staffCode: input.staffCode ?? null,
        passwordHash,
        pinHash,
        isActive: true,
      });

      await auditService.record({
        restaurantId,
        actorId: req.user!.id,
        actorType: 'restaurant_user',
        action: 'RESTAURANT_USER_CREATED',
        entityType: 'restaurant_user',
        entityId: created.id,
        afterState: {
          fullName: created.fullName,
          role: created.role,
          email: created.email,
          staffCode: created.staffCode,
          hasPin: Boolean(created.pinHash),
          hasPassword: Boolean(created.passwordHash),
        },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(201).json({ user: toRestaurantUserDTO(created) });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PATCH /api/v1/admin/restaurants/:restaurantId/users/:userId
 * Updates role, active status, staff code, email, password, or shift PIN.
 * Enforces last-admin invariant and revokes active sessions on deactivation/demotion.
 */
adminUsersRouter.patch(
  '/admin/restaurants/:restaurantId/users/:userId',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_OWNER_ROLES),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const userIdParsed = UuidSchema.safeParse(req.params.userId);
      if (!userIdParsed.success) {
        throw new BadRequestError('Invalid user ID format');
      }
      const userId = userIdParsed.data;

      const parsed = UpdateRestaurantUserSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid team user update payload', [
          {
            name: parsed.error.issues[0]?.path.join('.') || 'body',
            reason: parsed.error.issues[0]?.message || 'Validation failed',
          },
        ]);
      }

      const existing = await restaurantUserRepository.findById(restaurantId, userId);
      if (!existing) {
        throw new NotFoundError('Team user not found');
      }

      const input = parsed.data;
      const existingIsAdmin = isOwnerAdminRole(existing.role) && existing.isActive;
      const nextRole = input.role ?? existing.role;
      const nextIsActive = input.isActive ?? existing.isActive;
      const willStillBeActiveAdmin = isOwnerAdminRole(nextRole) && nextIsActive;

      if (existingIsAdmin && !willStillBeActiveAdmin) {
        if (req.user!.id === existing.id) {
          throw new BadRequestError(
            'You cannot deactivate or demote your own administrator account',
            'SELF_LOCKOUT_PREVENTED',
          );
        }
        const activeAdmins = await restaurantUserRepository.countActiveAdmins(restaurantId);
        if (activeAdmins <= 1) {
          throw new BadRequestError(
            'At least one active administrator account is required for this restaurant',
            'LAST_ADMIN_REQUIRED',
          );
        }
      }

      const nextEmail = input.email !== undefined ? input.email : existing.email;
      const nextStaffCode = input.staffCode !== undefined ? input.staffCode : existing.staffCode;
      if (!nextEmail && !nextStaffCode) {
        throw new ValidationError('Account must retain an email address or a staff login code');
      }

      if (input.email && input.email !== existing.email) {
        const dupEmail = await restaurantUserRepository.findAnyByEmail(input.email);
        if (dupEmail && dupEmail.id !== existing.id) {
          throw new ConflictError('A restaurant user with this email already exists');
        }
      }

      if (input.staffCode && input.staffCode !== existing.staffCode) {
        const dupCode = await restaurantUserRepository.findByStaffCode(
          restaurantId,
          input.staffCode,
        );
        if (dupCode && dupCode.id !== existing.id) {
          throw new ConflictError('A staff login code with this identifier already exists');
        }
      }

      const nextPasswordHash =
        input.password !== undefined ? await hashPassword(input.password) : existing.passwordHash;
      const nextPinHash =
        input.pin === null
          ? null
          : input.pin !== undefined
            ? await hashPassword(input.pin)
            : existing.pinHash;

      if (!nextPasswordHash && !nextPinHash) {
        throw new ValidationError('Account must retain at least a password or a shift PIN');
      }
      if (nextPasswordHash && !nextEmail) {
        throw new ValidationError(
          'An email address is required while password login is configured',
        );
      }

      const updated = await restaurantUserRepository.update(restaurantId, userId, {
        ...(input.fullName !== undefined ? { fullName: input.fullName } : {}),
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.staffCode !== undefined ? { staffCode: input.staffCode } : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.password !== undefined ? { passwordHash: nextPasswordHash } : {}),
        ...(input.pin !== undefined ? { pinHash: nextPinHash } : {}),
      });

      if (!updated) {
        throw new NotFoundError('Team user not found');
      }

      // Immediately revoke active sessions if disabled, demoted, or credentials rotated
      if (
        input.isActive === false ||
        (input.role !== undefined && input.role !== existing.role) ||
        input.password !== undefined ||
        input.pin !== undefined
      ) {
        await restaurantUserRepository.revokeSessions(restaurantId, userId);
      }

      await auditService.record({
        restaurantId,
        actorId: req.user!.id,
        actorType: 'restaurant_user',
        action: 'RESTAURANT_USER_UPDATED',
        entityType: 'restaurant_user',
        entityId: userId,
        beforeState: {
          fullName: existing.fullName,
          role: existing.role,
          email: existing.email,
          staffCode: existing.staffCode,
          isActive: existing.isActive,
        },
        afterState: {
          fullName: updated.fullName,
          role: updated.role,
          email: updated.email,
          staffCode: updated.staffCode,
          isActive: updated.isActive,
        },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(200).json({ user: toRestaurantUserDTO(updated) });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * DELETE /api/v1/admin/restaurants/:restaurantId/users/:userId
 * Soft deletes a secondary restaurant user account and revokes all sessions.
 */
adminUsersRouter.delete(
  '/admin/restaurants/:restaurantId/users/:userId',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_OWNER_ROLES),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const userIdParsed = UuidSchema.safeParse(req.params.userId);
      if (!userIdParsed.success) {
        throw new BadRequestError('Invalid user ID format');
      }
      const userId = userIdParsed.data;

      if (req.user!.id === userId) {
        throw new BadRequestError(
          'You cannot delete your own active administrator account',
          'SELF_LOCKOUT_PREVENTED',
        );
      }

      const existing = await restaurantUserRepository.findById(restaurantId, userId);
      if (!existing) {
        throw new NotFoundError('Team user not found');
      }

      if (isOwnerAdminRole(existing.role) && existing.isActive) {
        const activeAdmins = await restaurantUserRepository.countActiveAdmins(restaurantId);
        if (activeAdmins <= 1) {
          throw new BadRequestError(
            'At least one active administrator account is required for this restaurant',
            'LAST_ADMIN_REQUIRED',
          );
        }
      }

      await restaurantUserRepository.softDelete(restaurantId, userId);
      await restaurantUserRepository.revokeSessions(restaurantId, userId);

      await auditService.record({
        restaurantId,
        actorId: req.user!.id,
        actorType: 'restaurant_user',
        action: 'RESTAURANT_USER_DELETED',
        entityType: 'restaurant_user',
        entityId: userId,
        beforeState: {
          fullName: existing.fullName,
          role: existing.role,
          email: existing.email,
          staffCode: existing.staffCode,
        },
        afterState: { deleted: true },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(200).json({ message: 'Team user removed successfully', userId });
    } catch (error) {
      next(error);
    }
  },
);
