import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  CancelOrderSchema,
  DietaryTypeSchema,
  OrderStatusSchema,
  OrderTypeSchema,
  PlaceStaffOrderSchema,
  RecordCounterPaymentSchema,
  RecordSplitPaymentsSchema,
  ToggleMenuItemAvailabilitySchema,
  UpdateOrderItemStatusSchema,
  UpdateOrderStatusSchema,
} from '@tiptable/shared';
import { BadRequestError, ValidationError } from '../errors/appError.js';
import {
  RESTAURANT_FLOOR_ROLES,
  RESTAURANT_KITCHEN_ROLES,
  RESTAURANT_ORDER_VIEW_ROLES,
  requireAuth,
  requireModule,
  requireRole,
  requireTenant,
} from '../middleware/rbac.js';
import { menuService } from '../services/menuService.js';
import { orderService } from '../services/orderService.js';

export const adminOrdersRouter = Router();

const UuidSchema = z.string().guid('Valid UUID identifier is required');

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
 * GET /api/v1/admin/restaurants/:restaurantId/orders
 * Lists orders for kitchen, waitstaff, and management dashboards.
 */
adminOrdersRouter.get(
  '/admin/restaurants/:restaurantId/orders',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_ORDER_VIEW_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
      const statusRaw =
        typeof req.query.status === 'string' && req.query.status.trim() !== ''
          ? OrderStatusSchema.parse(req.query.status.trim())
          : undefined;
      const orderTypeRaw =
        typeof req.query.orderType === 'string' && req.query.orderType.trim() !== ''
          ? OrderTypeSchema.parse(req.query.orderType.trim())
          : undefined;
      const tableSessionIdRaw =
        typeof req.query.tableSessionId === 'string' && req.query.tableSessionId.trim() !== ''
          ? parseUuidParam(req.query.tableSessionId.trim(), 'tableSessionId')
          : undefined;
      const tableIdRaw =
        typeof req.query.tableId === 'string' && req.query.tableId.trim() !== ''
          ? parseUuidParam(req.query.tableId.trim(), 'tableId')
          : undefined;
      const limitRaw =
        typeof req.query.limit === 'string' && req.query.limit.trim() !== ''
          ? Number(req.query.limit.trim())
          : undefined;

      const ordersList = await orderService.listOrders(restaurantId, {
        status: statusRaw,
        orderType: orderTypeRaw,
        tableSessionId: tableSessionIdRaw,
        tableId: tableIdRaw,
        limit: Number.isFinite(limitRaw) ? limitRaw : undefined,
      });

      res.status(200).json({ orders: ordersList });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/admin/restaurants/:restaurantId/orders/takeaway-queue
 * Lists takeaway counter orders grouped by token/prep readiness for pickup management.
 */
adminOrdersRouter.get(
  '/admin/restaurants/:restaurantId/orders/takeaway-queue',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_ORDER_VIEW_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
      const ordersList = await orderService.getTakeawayQueue(restaurantId);
      res.status(200).json({ orders: ordersList });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/admin/restaurants/:restaurantId/orders/menu
 * Read-only floor POS menu catalog accessible to waitstaff & managers (masks internal recipe costs).
 */
adminOrdersRouter.get(
  '/admin/restaurants/:restaurantId/orders/menu',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_FLOOR_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
      const categoryId =
        typeof req.query.categoryId === 'string' && req.query.categoryId.trim() !== ''
          ? parseUuidParam(req.query.categoryId.trim(), 'categoryId')
          : undefined;
      const dietaryRaw =
        typeof req.query.dietaryType === 'string' && req.query.dietaryType.trim() !== ''
          ? req.query.dietaryType.trim()
          : undefined;
      if (dietaryRaw && !DietaryTypeSchema.safeParse(dietaryRaw).success) {
        throw new ValidationError('Invalid dietaryType filter');
      }
      const search =
        typeof req.query.search === 'string' && req.query.search.trim() !== ''
          ? req.query.search.trim()
          : undefined;

      const catalog = await orderService.getPublicMenu(restaurantId, {
        categoryId,
        dietaryType: dietaryRaw ? DietaryTypeSchema.parse(dietaryRaw) : undefined,
        search,
        includeUnavailable: true,
      });

      res.status(200).json(catalog);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/admin/restaurants/:restaurantId/orders/:orderId
 * Fetches full hydrated order detail with items and payment ledger.
 */
adminOrdersRouter.get(
  '/admin/restaurants/:restaurantId/orders/:orderId',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_ORDER_VIEW_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
      const orderId = parseUuidParam(req.params.orderId, 'orderId');
      const order = await orderService.getOrder(restaurantId, orderId);
      res.status(200).json({ order });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/restaurants/:restaurantId/orders
 * Places a staff/waiter-entered dine-in or takeaway order with idempotency and atomic inventory deduction.
 */
adminOrdersRouter.post(
  '/admin/restaurants/:restaurantId/orders',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_FLOOR_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
      const input = PlaceStaffOrderSchema.parse(req.body);
      const result = await orderService.placeStaffOrder(
        restaurantId,
        input,
        req.user!.role,
        actorContext(req),
      );
      res.status(result.idempotentReplay ? 200 : 201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PATCH /api/v1/admin/restaurants/:restaurantId/orders/:orderId/status
 * Advances order lifecycle status (kitchen roles constrained to preparing/ready).
 */
adminOrdersRouter.patch(
  '/admin/restaurants/:restaurantId/orders/:orderId/status',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_ORDER_VIEW_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
      const orderId = parseUuidParam(req.params.orderId, 'orderId');
      const input = UpdateOrderStatusSchema.parse(req.body);
      const order = await orderService.updateOrderStatus(
        restaurantId,
        orderId,
        input,
        req.user!.role,
        actorContext(req),
      );
      res.status(200).json({ order });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/restaurants/:restaurantId/orders/:orderId/cancel
 * Cancels an unserved order and atomically restocks tracked menu items & recipe ingredients.
 */
adminOrdersRouter.post(
  '/admin/restaurants/:restaurantId/orders/:orderId/cancel',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_FLOOR_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
      const orderId = parseUuidParam(req.params.orderId, 'orderId');
      const input = CancelOrderSchema.parse(req.body);
      const order = await orderService.cancelOrder(restaurantId, orderId, input, actorContext(req));
      res.status(200).json({ order });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PATCH /api/v1/admin/restaurants/:restaurantId/orders/:orderId/items/:itemId/status
 * Updates individual dish preparation status on the KDS and syncs parent order state.
 */
adminOrdersRouter.patch(
  '/admin/restaurants/:restaurantId/orders/:orderId/items/:itemId/status',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_ORDER_VIEW_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
      const orderId = parseUuidParam(req.params.orderId, 'orderId');
      const itemId = parseUuidParam(req.params.itemId, 'itemId');
      const input = UpdateOrderItemStatusSchema.parse(req.body);
      const order = await orderService.updateOrderItemStatus(
        restaurantId,
        orderId,
        itemId,
        input.kitchenStatus,
        req.user!.role,
        actorContext(req),
      );
      res.status(200).json({ order });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/restaurants/:restaurantId/orders/:orderId/payments/counter
 * Marks an order as paid via counter cash, UPI, or card by floor/management staff.
 */
adminOrdersRouter.post(
  '/admin/restaurants/:restaurantId/orders/:orderId/payments/counter',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_FLOOR_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
      const orderId = parseUuidParam(req.params.orderId, 'orderId');
      const input = RecordCounterPaymentSchema.parse(req.body);
      const order = await orderService.recordCounterPayment(
        restaurantId,
        orderId,
        input,
        actorContext(req),
      );
      res.status(200).json({ order });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/restaurants/:restaurantId/orders/:orderId/payments/split
 * Records multiple equal, item-wise, or custom split tenders across order_payments.
 */
adminOrdersRouter.post(
  '/admin/restaurants/:restaurantId/orders/:orderId/payments/split',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_FLOOR_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
      const orderId = parseUuidParam(req.params.orderId, 'orderId');
      const input = RecordSplitPaymentsSchema.parse(req.body);
      const order = await orderService.recordSplitPayments(
        restaurantId,
        orderId,
        input,
        actorContext(req),
      );
      res.status(200).json({ order });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/restaurants/:restaurantId/orders/:orderId/takeaway/collect
 * Marks a takeaway order as picked up at the counter with collection timestamp.
 */
adminOrdersRouter.post(
  '/admin/restaurants/:restaurantId/orders/:orderId/takeaway/collect',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_FLOOR_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
      const orderId = parseUuidParam(req.params.orderId, 'orderId');
      const order = await orderService.collectTakeawayOrder(
        restaurantId,
        orderId,
        actorContext(req),
      );
      res.status(200).json({ order });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/admin/restaurants/:restaurantId/kds/menu
 * Read-only masked menu catalog for Kitchen Display System (KDS) quick-86 stock-out board.
 */
adminOrdersRouter.get(
  '/admin/restaurants/:restaurantId/kds/menu',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_KITCHEN_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
      const search =
        typeof req.query.search === 'string' && req.query.search.trim() !== ''
          ? req.query.search.trim()
          : undefined;
      const catalog = await orderService.getPublicMenu(restaurantId, {
        search,
        includeUnavailable: true,
      });
      res.status(200).json(catalog);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PATCH /api/v1/admin/restaurants/:restaurantId/kds/menu/:itemId/availability
 * Enables Kitchen / Management staff to immediately 86 or re-enable an item live across all portals.
 */
adminOrdersRouter.patch(
  '/admin/restaurants/:restaurantId/kds/menu/:itemId/availability',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_KITCHEN_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = parseUuidParam(req.params.restaurantId, 'restaurantId');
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
