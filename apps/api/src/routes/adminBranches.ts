import { Router, type NextFunction, type Request, type Response } from 'express';
import { CreateBranchOutletSchema, SwitchBranchInputSchema } from '@tiptable/shared';
import { ForbiddenError } from '../errors/appError.js';
import {
  RESTAURANT_MANAGEMENT_ROLES,
  RESTAURANT_OWNER_ROLES,
  requireAuth,
  requireRole,
} from '../middleware/rbac.js';
import { branchRepository } from '../repositories/branchRepository.js';
import { auditService } from '../services/auditService.js';
import { authService } from '../services/authService.js';

export const adminBranchesRouter = Router();

/**
 * GET /api/v1/admin/auth/branches
 * Lists outlets in the authenticated manager/owner's restaurant group with per-outlet plan status.
 */
adminBranchesRouter.get(
  '/admin/auth/branches',
  requireAuth('admin'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const currentRestaurantId = req.user!.restaurantId;
      if (!currentRestaurantId) {
        throw new ForbiddenError('Restaurant context is required');
      }
      if (req.user?.isImpersonated) {
        throw new ForbiddenError('Support impersonation sessions cannot enumerate sibling outlets');
      }

      const result = await branchRepository.findAccessibleBranches(
        req.user!.id,
        currentRestaurantId,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/auth/switch-branch
 * Issues a freshly signed single-tenant JWT & rotated refresh session pinned to targetRestaurantId.
 */
adminBranchesRouter.post(
  '/admin/auth/switch-branch',
  requireAuth('admin'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const currentRestaurantId = req.user!.restaurantId;
      if (!currentRestaurantId) {
        throw new ForbiddenError('Restaurant context is required');
      }

      const input = SwitchBranchInputSchema.parse(req.body);
      const result = await authService.switchBranch({
        userId: req.user!.id,
        currentRestaurantId,
        targetRestaurantId: input.targetRestaurantId,
        rawRefreshToken: req.cookies?.tiptable_admin_rf,
        isImpersonated: req.user!.isImpersonated,
        metadata: {
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        },
      });

      res.cookie('tiptable_admin_rf', result.refreshToken, authService.getCookieOptions('admin'));

      await auditService.record({
        restaurantId: result.payload.switchedToRestaurantId,
        actorId: req.user!.id,
        actorType: 'restaurant_user',
        action: 'BRANCH_OUTLET_SWITCHED',
        entityType: 'restaurant',
        entityId: result.payload.switchedToRestaurantId,
        beforeState: { restaurantId: result.payload.switchedFromRestaurantId },
        afterState: {
          restaurantId: result.payload.switchedToRestaurantId,
          role: result.payload.user.role,
          enabledModules: result.payload.user.enabledModules,
        },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(200).json(result.payload);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/branches
 * Self-serve creation of a sibling branch outlet under the Owner's group with an independent unpaid plan.
 */
adminBranchesRouter.post(
  '/admin/branches',
  requireAuth('admin'),
  requireRole(RESTAURANT_OWNER_ROLES),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const currentRestaurantId = req.user!.restaurantId;
      if (!currentRestaurantId) {
        throw new ForbiddenError('Restaurant context is required');
      }
      if (req.user?.isImpersonated) {
        throw new ForbiddenError('Support impersonation sessions cannot create branch outlets');
      }

      const input = CreateBranchOutletSchema.parse(req.body);
      const created = await branchRepository.createSiblingBranchOutlet({
        ownerUserId: req.user!.id,
        currentRestaurantId,
        input,
      });

      await auditService.record({
        restaurantId: created.branch.restaurantId,
        actorId: req.user!.id,
        actorType: 'restaurant_user',
        action: 'BRANCH_OUTLET_CREATED',
        entityType: 'restaurant',
        entityId: created.branch.restaurantId,
        afterState: {
          groupId: created.group.id,
          groupName: created.group.name,
          name: created.branch.name,
          slug: created.branch.slug,
        },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  },
);
