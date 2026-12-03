import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { AnalyticsExportTypeSchema, type AnalyticsExportType } from '@tiptable/shared';
import { analyticsRepository } from '../repositories/analyticsRepository.js';
import { entitlementService } from '../services/entitlementService.js';
import {
  RESTAURANT_MANAGEMENT_ROLES,
  requireAuth,
  requireRole,
  requireTenant,
} from '../middleware/rbac.js';
import { ModuleNotIncludedError, ValidationError } from '../errors/appError.js';
import { env } from '../config/env.js';
import {
  formatDateInTimeZone,
  getDayEndUtc,
  getDayStartUtc,
  isValidTimeZone,
  shiftYmd,
} from '../utils/timezone.js';

export const adminAnalyticsRouter = Router();

const AnalyticsQuerySchema = z.object({
  startDate: z.string().optional(),
  endDate: z.string().optional(),
  tz: z.string().trim().max(64).optional(),
  type: AnalyticsExportTypeSchema.optional(),
});

const YMD_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function parseDateRange(query: unknown): {
  startDate: Date;
  endDate: Date;
  timeZone: string;
  exportType?: AnalyticsExportType;
} {
  const parsed = AnalyticsQuerySchema.safeParse(query);
  if (!parsed.success) {
    throw new ValidationError('Invalid query parameters', [
      {
        name: parsed.error.issues[0]?.path.join('.') || 'query',
        reason: parsed.error.issues[0]?.message || 'Invalid query',
      },
    ]);
  }

  const { startDate: startStr, endDate: endStr, tz, type } = parsed.data;
  const timeZone = tz || env.APP_TIMEZONE;
  if (!isValidTimeZone(timeZone)) {
    throw new ValidationError('Invalid timezone parameter', [
      { name: 'tz', reason: 'Expected a valid IANA timezone identifier (e.g. Asia/Kolkata)' },
    ]);
  }

  let endDate: Date;
  if (endStr) {
    const trimmedEnd = endStr.trim();
    if (YMD_REGEX.test(trimmedEnd)) {
      if (isNaN(Date.parse(`${trimmedEnd}T00:00:00Z`))) {
        throw new ValidationError(
          'Invalid endDate format. Expected ISO-8601 string or YYYY-MM-DD.',
          [{ name: 'endDate', reason: 'Invalid date format' }],
        );
      }
      endDate = getDayEndUtc(trimmedEnd, timeZone);
    } else {
      const endMs = Date.parse(trimmedEnd);
      if (isNaN(endMs)) {
        throw new ValidationError(
          'Invalid endDate format. Expected ISO-8601 string or YYYY-MM-DD.',
          [{ name: 'endDate', reason: 'Invalid date format' }],
        );
      }
      endDate = new Date(endMs);
    }
  } else {
    endDate = new Date();
  }

  let startDate: Date;
  if (startStr) {
    const trimmedStart = startStr.trim();
    if (YMD_REGEX.test(trimmedStart)) {
      if (isNaN(Date.parse(`${trimmedStart}T00:00:00Z`))) {
        throw new ValidationError(
          'Invalid startDate format. Expected ISO-8601 string or YYYY-MM-DD.',
          [{ name: 'startDate', reason: 'Invalid date format' }],
        );
      }
      startDate = getDayStartUtc(trimmedStart, timeZone);
    } else {
      const startMs = Date.parse(trimmedStart);
      if (isNaN(startMs)) {
        throw new ValidationError(
          'Invalid startDate format. Expected ISO-8601 string or YYYY-MM-DD.',
          [{ name: 'startDate', reason: 'Invalid date format' }],
        );
      }
      startDate = new Date(startMs);
    }
  } else {
    // Default to 30 calendar days prior in the target timezone
    const endYmd = formatDateInTimeZone(endDate, timeZone);
    startDate = getDayStartUtc(shiftYmd(endYmd, -30), timeZone);
  }

  if (startDate.getTime() > endDate.getTime()) {
    throw new ValidationError('startDate cannot be after endDate', [
      { name: 'startDate', reason: 'startDate must be before or equal to endDate' },
    ]);
  }

  return {
    startDate,
    endDate,
    timeZone,
    ...(type ? { exportType: type } : {}),
  };
}

function escapeCsvCell(val: string | number): string {
  const raw = String(val);
  // Prevent CSV formula injection (CWE-1236) in spreadsheet applications
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (safe.includes(',') || safe.includes('"') || safe.includes('\n') || safe.includes('\r')) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * GET /api/v1/admin/restaurants/:restaurantId/analytics
 * Returns module-aware aggregated telemetry, food sales, SLA prep metrics, dish & staff leaderboards.
 * Invariant: Label everything strictly as "Tips initiated", never "Tips received".
 */
adminAnalyticsRouter.get(
  '/admin/restaurants/:restaurantId/analytics',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const { startDate, endDate, timeZone } = parseDateRange(req.query);
      const enabledModules = await entitlementService.getTenantEntitlements(restaurantId);

      const data = await analyticsRepository.getAnalytics(
        restaurantId,
        startDate,
        endDate,
        timeZone,
        { enabledModules },
      );

      res.json(data);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/admin/restaurants/:restaurantId/analytics/export
 * Downloads RFC 4180 CSV export (`type=tips` | `orders` | `dishes`) in the date window.
 */
adminAnalyticsRouter.get(
  '/admin/restaurants/:restaurantId/analytics/export',
  requireAuth('admin'),
  requireTenant('restaurantId'),
  requireRole(RESTAURANT_MANAGEMENT_ROLES),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const { startDate, endDate, timeZone, exportType } = parseDateRange(req.query);
      const enabledModules = await entitlementService.getTenantEntitlements(restaurantId);

      const hasTipping = enabledModules.includes('tipping');
      const hasOrdering = enabledModules.includes('ordering');

      const resolvedType: AnalyticsExportType =
        exportType ?? (hasTipping ? 'tips' : hasOrdering ? 'orders' : 'tips');

      if (resolvedType === 'tips' && !hasTipping) {
        throw new ModuleNotIncludedError(
          'tipping',
          'Direct UPI Tipping module is required to export tip intent CSV reports',
        );
      }

      if ((resolvedType === 'orders' || resolvedType === 'dishes') && !hasOrdering) {
        throw new ModuleNotIncludedError(
          'ordering',
          'Complete Ordering Suite module is required to export order or dish analytics CSV reports',
        );
      }

      const filenameDate = formatDateInTimeZone(startDate, timeZone);
      let csvLines: string[];
      let filename: string;

      if (resolvedType === 'orders') {
        const rows = await analyticsRepository.getOrdersForExport(
          restaurantId,
          startDate,
          endDate,
          timeZone,
        );
        const headers = [
          'Order Number',
          'Date (Local TZ)',
          'Table',
          'Order Type',
          'Source',
          'Status',
          'Payment Status',
          'Subtotal (INR)',
          'GST (INR)',
          'Total (INR)',
          'Prep Minutes',
        ];
        csvLines = [headers.join(',')];
        for (const r of rows) {
          csvLines.push(
            [
              escapeCsvCell(r.orderNumber),
              escapeCsvCell(r.createdAtLocal),
              escapeCsvCell(r.tableNumber),
              escapeCsvCell(r.orderType),
              escapeCsvCell(r.placedBy),
              escapeCsvCell(r.status),
              escapeCsvCell(r.paymentStatus),
              escapeCsvCell(r.subtotalInr),
              escapeCsvCell(r.taxInr),
              escapeCsvCell(r.totalInr),
              escapeCsvCell(r.prepMinutes),
            ].join(','),
          );
        }
        filename = `glup-orders-revenue-${restaurantId}-${filenameDate}.csv`;
      } else if (resolvedType === 'dishes') {
        const rows = await analyticsRepository.getTopDishesForExport(
          restaurantId,
          startDate,
          endDate,
        );
        const headers = ['Dish Name', 'Dietary Type', 'Units Sold', 'Orders', 'Revenue (INR)'];
        csvLines = [headers.join(',')];
        for (const r of rows) {
          csvLines.push(
            [
              escapeCsvCell(r.itemName),
              escapeCsvCell(r.dietaryType),
              escapeCsvCell(r.quantitySold),
              escapeCsvCell(r.orderCount),
              escapeCsvCell(r.revenueInr),
            ].join(','),
          );
        }
        filename = `glup-top-dishes-${restaurantId}-${filenameDate}.csv`;
      } else {
        const rows = await analyticsRepository.getTipIntentsForExport(
          restaurantId,
          startDate,
          endDate,
        );
        const headers = [
          'Tip Intent ID',
          'Date (UTC)',
          'Staff Name',
          'Role',
          'Amount (INR)',
          'Status',
          'Table Number',
        ];
        csvLines = [headers.join(',')];
        for (const r of rows) {
          csvLines.push(
            [
              escapeCsvCell(r.id),
              escapeCsvCell(r.createdAt),
              escapeCsvCell(r.staffName),
              escapeCsvCell(r.roleLabel),
              escapeCsvCell(r.amountInr),
              escapeCsvCell(r.status),
              escapeCsvCell(r.tableNumber),
            ].join(','),
          );
        }
        filename = `tiptable-tips-initiated-${restaurantId}-${filenameDate}.csv`;
      }

      const csvContent = csvLines.join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.status(200).send(csvContent);
    } catch (error) {
      next(error);
    }
  },
);
