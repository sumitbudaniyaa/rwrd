import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  BulkGenerateTablesSchema,
  RespondWaiterCallSchema,
  SeatTableSessionSchema,
  UpdateTableConfigSchema,
} from '@tiptable/shared';
import { BadRequestError } from '../errors/appError.js';
import {
  RESTAURANT_FLOOR_ROLES,
  RESTAURANT_MANAGEMENT_ROLES,
  requireAuth,
  requireModule,
  requireRole,
  requireTenant,
} from '../middleware/rbac.js';
import { tableSessionService } from '../services/tableSessionService.js';

export const adminTablesRouter = Router();

const UuidSchema = z.string().uuid('Valid UUID identifier is required');

function parseUuid(raw: string | undefined, label: string): string {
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
 * GET /api/v1/admin/restaurants/:restaurantId/tables/floor
 * Returns live table occupancy states, active sessions, and open waiter calls.
 */
adminTablesRouter.get(
  '/admin/restaurants/:restaurantId/tables/floor',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_FLOOR_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const floorState = await tableSessionService.getFloorState(restaurantId);
      res.status(200).json(floorState);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/restaurants/:restaurantId/tables/bulk
 * Bulk-generates uniquely numbered tables with individual QR tokens.
 */
adminTablesRouter.post(
  '/admin/restaurants/:restaurantId/tables/bulk',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const input = BulkGenerateTablesSchema.parse(req.body);
      const created = await tableSessionService.bulkCreateTables(
        restaurantId,
        input,
        actorContext(req),
      );
      res.status(201).json({ created });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PATCH /api/v1/admin/restaurants/:restaurantId/tables/:tableId
 * Updates table capacity, section, name, or reservation hold details.
 */
adminTablesRouter.patch(
  '/admin/restaurants/:restaurantId/tables/:tableId',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const tableId = parseUuid(req.params.tableId, 'tableId');
      const input = UpdateTableConfigSchema.parse(req.body);
      const table = await tableSessionService.updateTableConfig(
        restaurantId,
        tableId,
        input,
        actorContext(req),
      );
      res.status(200).json({ table });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/restaurants/:restaurantId/tables/:tableId/seat
 * Seats a party (opens an active table session idempotently).
 */
adminTablesRouter.post(
  '/admin/restaurants/:restaurantId/tables/:tableId/seat',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_FLOOR_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const tableId = parseUuid(req.params.tableId, 'tableId');
      const input = SeatTableSessionSchema.parse(req.body ?? {});
      const result = await tableSessionService.seatTable(
        restaurantId,
        tableId,
        input,
        actorContext(req),
      );
      res.status(result.created ? 201 : 200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/restaurants/:restaurantId/tables/:tableId/request-bill
 * Transitions a live table session into billing state.
 */
adminTablesRouter.post(
  '/admin/restaurants/:restaurantId/tables/:tableId/request-bill',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_FLOOR_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const tableId = parseUuid(req.params.tableId, 'tableId');
      const session = await tableSessionService.requestBill(
        restaurantId,
        tableId,
        actorContext(req),
      );
      res.status(200).json({ session });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/restaurants/:restaurantId/tables/:tableId/free
 * Closes active table session, clears open waiter calls, and frees the table.
 */
adminTablesRouter.post(
  '/admin/restaurants/:restaurantId/tables/:tableId/free',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_FLOOR_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const tableId = parseUuid(req.params.tableId, 'tableId');
      const result = await tableSessionService.freeTable(restaurantId, tableId, actorContext(req));
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/admin/restaurants/:restaurantId/waiter-calls
 */
adminTablesRouter.get(
  '/admin/restaurants/:restaurantId/waiter-calls',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_FLOOR_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const activeOnly = req.query.activeOnly !== 'false';
      const waiterCalls = await tableSessionService.listWaiterCalls(restaurantId, activeOnly);
      res.status(200).json({ waiterCalls });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/restaurants/:restaurantId/waiter-calls/:callId/respond
 * Acknowledges or resolves a diner service call.
 */
adminTablesRouter.post(
  '/admin/restaurants/:restaurantId/waiter-calls/:callId/respond',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_FLOOR_ROLES),
  requireModule('ordering'),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const callId = parseUuid(req.params.callId, 'callId');
      const input = RespondWaiterCallSchema.parse(req.body);
      const waiterCall = await tableSessionService.respondWaiterCall(
        restaurantId,
        callId,
        input,
        actorContext(req),
      );
      res.status(200).json({ waiterCall });
    } catch (error) {
      next(error);
    }
  },
);
