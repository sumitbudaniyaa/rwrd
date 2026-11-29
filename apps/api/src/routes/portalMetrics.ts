import { Router, type Request, type Response, type NextFunction } from 'express';
import { requireAuth, requireRole } from '../middleware/rbac.js';
import { portalIpAllowlist } from '../middleware/ipAllowlist.js';
import { platformMetricsRepository } from '../repositories/platformMetricsRepository.js';
import { ValidationError } from '../errors/appError.js';
import { env } from '../config/env.js';
import { isValidTimeZone } from '../utils/timezone.js';

export const portalMetricsRouter = Router();

portalMetricsRouter.use(portalIpAllowlist());

/**
 * GET /api/v1/portal/metrics
 * Returns global KPI aggregates and 30-day trend lines across all establishments.
 * Accessible by super_admin, support, and finance roles.
 */
portalMetricsRouter.get(
  '/portal/metrics',
  requireAuth('portal'),
  requireRole(['super_admin', 'support', 'finance']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const rawTz = typeof req.query.tz === 'string' ? req.query.tz.trim() : '';
      const timeZone = rawTz || env.APP_TIMEZONE;
      if (!isValidTimeZone(timeZone)) {
        throw new ValidationError('Invalid timezone parameter', [
          { name: 'tz', reason: 'Expected a valid IANA timezone identifier (e.g. Asia/Kolkata)' },
        ]);
      }

      const metrics = await platformMetricsRepository.getGlobalMetrics(timeZone);
      res.status(200).json(metrics);
    } catch (error) {
      next(error);
    }
  },
);
