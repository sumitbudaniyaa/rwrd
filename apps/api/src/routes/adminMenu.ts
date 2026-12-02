import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  CreateCategorySchema,
  CreateMenuItemSchema,
  DietaryTypeSchema,
  ReorderCategoriesSchema,
  ToggleMenuItemAvailabilitySchema,
  UpdateCategorySchema,
  UpdateMenuItemSchema,
} from '@tiptable/shared';
import { BadRequestError, ValidationError } from '../errors/appError.js';
import {
  RESTAURANT_MANAGEMENT_ROLES,
  requireAuth,
  requireModule,
  requireRole,
  requireTenant,
} from '../middleware/rbac.js';
import { menuService } from '../services/menuService.js';

export const adminMenuRouter = Router();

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
 * GET /api/v1/admin/restaurants/:restaurantId/menu
 * Convenience catalog endpoint returning both categories and items with modifiers & recipes.
 */
adminMenuRouter.get(
  '/admin/restaurants/:restaurantId/menu',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const categoryIdRaw =
        typeof req.query.categoryId === 'string' && req.query.categoryId.trim() !== ''
          ? req.query.categoryId.trim()
          : undefined;
      const dietaryRaw =
        typeof req.query.dietaryType === 'string' && req.query.dietaryType.trim() !== ''
          ? req.query.dietaryType.trim()
          : undefined;
      const search =
        typeof req.query.search === 'string' && req.query.search.trim() !== ''
          ? req.query.search.trim()
          : undefined;
      const availableOnly = req.query.availableOnly === 'true';

      if (categoryIdRaw && !UuidSchema.safeParse(categoryIdRaw).success) {
        throw new ValidationError('Invalid categoryId filter');
      }
      if (dietaryRaw && !DietaryTypeSchema.safeParse(dietaryRaw).success) {
        throw new ValidationError('Invalid dietaryType filter');
      }

      const catalog = await menuService.getCatalog(restaurantId, {
        categoryId: categoryIdRaw,
        dietaryType: dietaryRaw ? DietaryTypeSchema.parse(dietaryRaw) : undefined,
        availableOnly,
        search,
      });

      res.status(200).json(catalog);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/admin/restaurants/:restaurantId/menu/categories
 */
adminMenuRouter.get(
  '/admin/restaurants/:restaurantId/menu/categories',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const categories = await menuService.listCategories(restaurantId);
      res.status(200).json({ categories });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/restaurants/:restaurantId/menu/categories
 */
adminMenuRouter.post(
  '/admin/restaurants/:restaurantId/menu/categories',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const input = CreateCategorySchema.parse(req.body);
      const category = await menuService.createCategory(restaurantId, input, actorContext(req));
      res.status(201).json({ category });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PATCH /api/v1/admin/restaurants/:restaurantId/menu/categories/reorder
 */
adminMenuRouter.patch(
  '/admin/restaurants/:restaurantId/menu/categories/reorder',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const input = ReorderCategoriesSchema.parse(req.body);
      const categories = await menuService.reorderCategories(
        restaurantId,
        input,
        actorContext(req),
      );
      res.status(200).json({ categories });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PATCH /api/v1/admin/restaurants/:restaurantId/menu/categories/:categoryId
 */
adminMenuRouter.patch(
  '/admin/restaurants/:restaurantId/menu/categories/:categoryId',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const categoryId = parseUuidParam(req.params.categoryId, 'categoryId');
      const input = UpdateCategorySchema.parse(req.body);
      const category = await menuService.updateCategory(
        restaurantId,
        categoryId,
        input,
        actorContext(req),
      );
      res.status(200).json({ category });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * DELETE /api/v1/admin/restaurants/:restaurantId/menu/categories/:categoryId
 */
adminMenuRouter.delete(
  '/admin/restaurants/:restaurantId/menu/categories/:categoryId',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const categoryId = parseUuidParam(req.params.categoryId, 'categoryId');
      await menuService.deleteCategory(restaurantId, categoryId, actorContext(req));
      res.status(200).json({ deleted: true });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/admin/restaurants/:restaurantId/menu/items
 */
adminMenuRouter.get(
  '/admin/restaurants/:restaurantId/menu/items',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const categoryIdRaw =
        typeof req.query.categoryId === 'string' && req.query.categoryId.trim() !== ''
          ? req.query.categoryId.trim()
          : undefined;
      const dietaryRaw =
        typeof req.query.dietaryType === 'string' && req.query.dietaryType.trim() !== ''
          ? req.query.dietaryType.trim()
          : undefined;
      const search =
        typeof req.query.search === 'string' && req.query.search.trim() !== ''
          ? req.query.search.trim()
          : undefined;

      if (categoryIdRaw && !UuidSchema.safeParse(categoryIdRaw).success) {
        throw new ValidationError('Invalid categoryId filter');
      }
      if (dietaryRaw && !DietaryTypeSchema.safeParse(dietaryRaw).success) {
        throw new ValidationError('Invalid dietaryType filter');
      }

      const items = await menuService.listMenuItems(restaurantId, {
        categoryId: categoryIdRaw,
        dietaryType: dietaryRaw ? DietaryTypeSchema.parse(dietaryRaw) : undefined,
        availableOnly: req.query.availableOnly === 'true',
        search,
      });

      res.status(200).json({ items });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/restaurants/:restaurantId/menu/items
 */
adminMenuRouter.post(
  '/admin/restaurants/:restaurantId/menu/items',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const input = CreateMenuItemSchema.parse(req.body);
      const item = await menuService.createMenuItem(restaurantId, input, actorContext(req));
      res.status(201).json({ item });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/admin/restaurants/:restaurantId/menu/items/:itemId
 */
adminMenuRouter.get(
  '/admin/restaurants/:restaurantId/menu/items/:itemId',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const itemId = parseUuidParam(req.params.itemId, 'itemId');
      const item = await menuService.getMenuItem(restaurantId, itemId);
      res.status(200).json({ item });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PATCH /api/v1/admin/restaurants/:restaurantId/menu/items/:itemId
 */
adminMenuRouter.patch(
  '/admin/restaurants/:restaurantId/menu/items/:itemId',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const itemId = parseUuidParam(req.params.itemId, 'itemId');
      const input = UpdateMenuItemSchema.parse(req.body);
      const item = await menuService.updateMenuItem(restaurantId, itemId, input, actorContext(req));
      res.status(200).json({ item });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PATCH /api/v1/admin/restaurants/:restaurantId/menu/items/:itemId/availability
 */
adminMenuRouter.patch(
  '/admin/restaurants/:restaurantId/menu/items/:itemId/availability',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const itemId = parseUuidParam(req.params.itemId, 'itemId');
      const input = ToggleMenuItemAvailabilitySchema.parse(req.body);
      const item = await menuService.toggleAvailability(
        restaurantId,
        itemId,
        input.isAvailable,
        actorContext(req),
      );
      res.status(200).json({ item });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * DELETE /api/v1/admin/restaurants/:restaurantId/menu/items/:itemId
 */
adminMenuRouter.delete(
  '/admin/restaurants/:restaurantId/menu/items/:itemId',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const itemId = parseUuidParam(req.params.itemId, 'itemId');
      await menuService.deleteMenuItem(restaurantId, itemId, actorContext(req));
      res.status(200).json({ deleted: true });
    } catch (error) {
      next(error);
    }
  },
);
