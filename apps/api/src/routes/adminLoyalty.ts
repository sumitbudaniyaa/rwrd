import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  CreateLoyaltyRewardSchema,
  UpdateLoyaltyProgramSchema,
  UpdateLoyaltyRewardSchema,
} from '@tiptable/shared';
import { BadRequestError } from '../errors/appError.js';
import {
  RESTAURANT_MANAGEMENT_ROLES,
  requireAuth,
  requireModule,
  requireRole,
  requireTenant,
} from '../middleware/rbac.js';
import { loyaltyService } from '../services/loyaltyService.js';

export const adminLoyaltyRouter = Router();

const UuidSchema = z.string().uuid('Valid UUID identifier is required');

function parseUuidParam(raw: string | undefined, label: string): string {
  const parsed = UuidSchema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequestError(`Invalid ${label} UUID parameter`);
  }
  return parsed.data;
}

function actorContext(req: Request) {
  return {
    actorId: req.user!.id,
    ipAddress: req.ip,
    userAgent: req.get('user-agent'),
  };
}

/**
 * GET /api/v1/admin/restaurants/:restaurantId/loyalty
 * Returns loyalty program settings, configured rewards, and anonymized enrollment metrics.
 */
adminLoyaltyRouter.get(
  '/admin/restaurants/:restaurantId/loyalty',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const overview = await loyaltyService.getAdminOverview(restaurantId);
      res.status(200).json(overview);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PATCH /api/v1/admin/restaurants/:restaurantId/loyalty/program
 * Updates loyalty program earn rates, welcome bonus, and DPDP consent configuration.
 */
adminLoyaltyRouter.patch(
  '/admin/restaurants/:restaurantId/loyalty/program',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const input = UpdateLoyaltyProgramSchema.parse(req.body);
      const program = await loyaltyService.updateProgram(restaurantId, input, actorContext(req));
      res.status(200).json({ program });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/restaurants/:restaurantId/loyalty/rewards
 * Creates a redeemable repeat-diner perk or reward tier.
 */
adminLoyaltyRouter.post(
  '/admin/restaurants/:restaurantId/loyalty/rewards',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const input = CreateLoyaltyRewardSchema.parse(req.body);
      const reward = await loyaltyService.createReward(restaurantId, input, actorContext(req));
      res.status(201).json({ reward });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PATCH /api/v1/admin/restaurants/:restaurantId/loyalty/rewards/:rewardId
 * Updates a redeemable loyalty reward.
 */
adminLoyaltyRouter.patch(
  '/admin/restaurants/:restaurantId/loyalty/rewards/:rewardId',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const rewardId = parseUuidParam(req.params.rewardId, 'rewardId');
      const input = UpdateLoyaltyRewardSchema.parse(req.body);
      const reward = await loyaltyService.updateReward(
        restaurantId,
        rewardId,
        input,
        actorContext(req),
      );
      res.status(200).json({ reward });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * DELETE /api/v1/admin/restaurants/:restaurantId/loyalty/rewards/:rewardId
 * Deletes a redeemable loyalty reward.
 */
adminLoyaltyRouter.delete(
  '/admin/restaurants/:restaurantId/loyalty/rewards/:rewardId',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const rewardId = parseUuidParam(req.params.rewardId, 'rewardId');
      await loyaltyService.deleteReward(restaurantId, rewardId, actorContext(req));
      res.status(204).send();
    } catch (error) {
      next(error);
    }
  },
);
