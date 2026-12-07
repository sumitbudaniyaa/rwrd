import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  AdjustInventoryStockSchema,
  CreateInventoryItemSchema,
  UpdateInventoryItemSchema,
} from '@tiptable/shared';
import { BadRequestError } from '../errors/appError.js';
import {
  RESTAURANT_MANAGEMENT_ROLES,
  requireAuth,
  requireModule,
  requireRole,
  requireTenant,
} from '../middleware/rbac.js';
import { inventoryService } from '../services/inventoryService.js';

export const adminInventoryRouter = Router();

const UuidSchema = z.string().guid('Valid UUID identifier is required');

function parseInventoryId(raw: string | undefined): string {
  const parsed = UuidSchema.safeParse(raw);
  if (!parsed.success) {
    throw new BadRequestError('Invalid inventoryId UUID parameter');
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
 * GET /api/v1/admin/restaurants/:restaurantId/inventory
 */
adminInventoryRouter.get(
  '/admin/restaurants/:restaurantId/inventory',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const items = await inventoryService.listInventory(restaurantId);
      const lowStockCount = items.filter((item) => item.isLowStock).length;
      const outOfStockCount = items.filter(
        (item) => item.isActive && item.currentStock <= 0,
      ).length;

      res.status(200).json({
        items,
        summary: {
          totalItems: items.length,
          lowStockCount,
          outOfStockCount,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/restaurants/:restaurantId/inventory
 */
adminInventoryRouter.post(
  '/admin/restaurants/:restaurantId/inventory',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const input = CreateInventoryItemSchema.parse(req.body);
      const item = await inventoryService.createInventoryItem(
        restaurantId,
        input,
        actorContext(req),
      );
      res.status(201).json({ item });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PATCH /api/v1/admin/restaurants/:restaurantId/inventory/:inventoryId
 */
adminInventoryRouter.patch(
  '/admin/restaurants/:restaurantId/inventory/:inventoryId',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const inventoryId = parseInventoryId(req.params.inventoryId);
      const input = UpdateInventoryItemSchema.parse(req.body);
      const item = await inventoryService.updateInventoryItem(
        restaurantId,
        inventoryId,
        input,
        actorContext(req),
      );
      res.status(200).json({ item });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/restaurants/:restaurantId/inventory/:inventoryId/adjust
 */
adminInventoryRouter.post(
  '/admin/restaurants/:restaurantId/inventory/:inventoryId/adjust',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const inventoryId = parseInventoryId(req.params.inventoryId);
      const input = AdjustInventoryStockSchema.parse(req.body);
      const item = await inventoryService.adjustInventoryStock(
        restaurantId,
        inventoryId,
        input,
        actorContext(req),
      );
      res.status(200).json({ item });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * DELETE /api/v1/admin/restaurants/:restaurantId/inventory/:inventoryId
 */
adminInventoryRouter.delete(
  '/admin/restaurants/:restaurantId/inventory/:inventoryId',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const inventoryId = parseInventoryId(req.params.inventoryId);
      await inventoryService.deleteInventoryItem(restaurantId, inventoryId, actorContext(req));
      res.status(200).json({ deleted: true });
    } catch (error) {
      next(error);
    }
  },
);
