import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { eq, and, desc, isNull, gte, lt, lte, ne, or, ilike, type SQL } from 'drizzle-orm';
import { randomInt } from 'node:crypto';
import {
  CreateBillingPlanSchema,
  CustomModulesArraySchema,
  normalizeEnabledModules,
  PlanDurationMonthsSchema,
  PlanModuleKeySchema,
  UpdateModuleCatalogSchema,
} from '@tiptable/shared';
import { db } from '../db/index.js';
import { withSystemContext, withTenantContext } from '../db/rls.js';
import {
  billingDurationDiscounts,
  billingPlans,
  invoices,
  moduleCatalog,
  restaurants,
  subscriptions,
} from '../db/schema/index.js';
import { auditService } from '../services/auditService.js';
import { entitlementService } from '../services/entitlementService.js';
import { requireAuth, requireRole } from '../middleware/rbac.js';
import { portalIpAllowlist } from '../middleware/ipAllowlist.js';
import { BadRequestError, NotFoundError, ValidationError } from '../errors/appError.js';
import { logger } from '../utils/logger.js';
import { accountLifecycleService } from '../services/accountLifecycleService.js';
import {
  evaluateSubscriptionLifecycle,
  PLAN_GRACE_PERIOD_MS,
} from '../utils/subscriptionStatus.js';

export const portalBillingRouter = Router();

// Apply IP allowlist protection
portalBillingRouter.use(portalIpAllowlist());

const UuidSchema = z.string().guid('Valid UUID identifier is required');

function parseUuidParam(value: string | undefined, label: string): string {
  const parsed = UuidSchema.safeParse(value);
  if (!parsed.success) {
    throw new BadRequestError(`Invalid ${label} format`);
  }
  return parsed.data;
}

const CreateInvoiceSchema = z.object({
  restaurantId: z.string().guid('Valid restaurant ID is required'),
  amountInr: z.number().int().positive('Amount must be a positive integer in INR'),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Due date must be in YYYY-MM-DD format'),
  notes: z.string().trim().max(255).optional(),
});

const UpdateInvoiceStatusSchema = z.object({
  action: z.enum(['mark_paid', 'void']),
});

const UpdateBillingPlanSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  priceInr: z.number().int().positive('Price must be a positive integer in INR').optional(),
  monthlyFeeInr: z
    .number()
    .int()
    .positive('Monthly fee must be a positive integer in INR')
    .optional(),
  enabledModules: CustomModulesArraySchema.optional(),
  isActive: z.boolean().optional(),
  maxStaff: z.number().int().positive().optional(),
  maxTables: z.number().int().positive().optional(),
});

const UpdateDiscountSchema = z.object({
  discountPercent: z.number().int().min(0).max(90),
  isActive: z.boolean().optional(),
});

/**
 * GET /api/v1/portal/billing/modules
 * Lists configurable platform modules and duration discount tiers.
 */
portalBillingRouter.get(
  '/portal/billing/modules',
  requireAuth('portal'),
  requireRole(['super_admin', 'support', 'finance']),
  async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const catalog = await entitlementService.getModuleCatalogAndDiscounts();
      res.status(200).json(catalog);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PATCH /api/v1/portal/billing/modules/:key
 * Updates per-module monthly INR price, metadata, or active flag (Super Admin only).
 */
portalBillingRouter.patch(
  '/portal/billing/modules/:key',
  requireAuth('portal'),
  requireRole(['super_admin']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const keyParsed = PlanModuleKeySchema.safeParse(req.params.key);
      if (!keyParsed.success) {
        throw new BadRequestError('Invalid module key');
      }
      const key = keyParsed.data;

      const parsed = UpdateModuleCatalogSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid module catalog update payload', [
          {
            name: parsed.error.issues[0]?.path.join('.') || 'body',
            reason: parsed.error.issues[0]?.message || 'Validation failed',
          },
        ]);
      }

      const [existing] = await db
        .select()
        .from(moduleCatalog)
        .where(eq(moduleCatalog.key, key))
        .limit(1);

      if (!existing) {
        throw new NotFoundError('Module catalog entry not found');
      }

      const updatePayload: Record<string, unknown> = {
        updatedAt: new Date(),
      };
      if (parsed.data.name !== undefined) updatePayload.name = parsed.data.name;
      if (parsed.data.description !== undefined)
        updatePayload.description = parsed.data.description;
      if (parsed.data.monthlyPriceInr !== undefined) {
        updatePayload.monthlyPriceInr = parsed.data.monthlyPriceInr;
      }
      if (parsed.data.isActive !== undefined) updatePayload.isActive = parsed.data.isActive;

      const [updated] = await db
        .update(moduleCatalog)
        .set(updatePayload)
        .where(eq(moduleCatalog.key, key))
        .returning();

      await auditService.record({
        actorId: req.user!.id,
        actorType: 'platform_user',
        action: 'MODULE_CATALOG_UPDATED',
        entityType: 'module_catalog',
        entityId: key,
        beforeState: {
          name: existing.name,
          monthlyPriceInr: existing.monthlyPriceInr,
          isActive: existing.isActive,
        },
        afterState: {
          name: updated?.name,
          monthlyPriceInr: updated?.monthlyPriceInr,
          isActive: updated?.isActive,
        },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(200).json({ module: updated });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PATCH /api/v1/portal/billing/discounts/:durationMonths
 * Updates multi-month discount percentage for a billing cycle (Super Admin only).
 */
portalBillingRouter.patch(
  '/portal/billing/discounts/:durationMonths',
  requireAuth('portal'),
  requireRole(['super_admin']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const durNum = Number(req.params.durationMonths);
      const durParsed = PlanDurationMonthsSchema.safeParse(durNum);
      if (!durParsed.success) {
        throw new BadRequestError('Duration must be 1, 3, 6, or 12 months');
      }
      const durationMonths = durParsed.data;

      const parsed = UpdateDiscountSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid duration discount payload', [
          {
            name: parsed.error.issues[0]?.path.join('.') || 'body',
            reason: parsed.error.issues[0]?.message || 'Validation failed',
          },
        ]);
      }

      const [updated] = await db
        .update(billingDurationDiscounts)
        .set({
          discountPercent: parsed.data.discountPercent,
          ...(parsed.data.isActive !== undefined ? { isActive: parsed.data.isActive } : {}),
        })
        .where(eq(billingDurationDiscounts.durationMonths, durationMonths))
        .returning();

      if (!updated) {
        throw new NotFoundError('Duration discount entry not found');
      }

      await auditService.record({
        actorId: req.user!.id,
        actorType: 'platform_user',
        action: 'DURATION_DISCOUNT_UPDATED',
        entityType: 'billing_duration_discount',
        entityId: String(durationMonths),
        afterState: {
          durationMonths,
          discountPercent: updated.discountPercent,
          isActive: updated.isActive,
        },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(200).json({ discount: updated });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/portal/billing/plans
 * Creates a reusable modular subscription bundle (Super Admin only).
 */
portalBillingRouter.post(
  '/portal/billing/plans',
  requireAuth('portal'),
  requireRole(['super_admin']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = CreateBillingPlanSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid billing plan creation payload', [
          {
            name: parsed.error.issues[0]?.path.join('.') || 'body',
            reason: parsed.error.issues[0]?.message || 'Validation failed',
          },
        ]);
      }

      const monthlyFeeInr =
        parsed.data.monthlyFeeInr ??
        Math.max(1, Math.round(parsed.data.priceInr / parsed.data.durationMonths));

      const [created] = await db
        .insert(billingPlans)
        .values({
          name: parsed.data.name,
          code: parsed.data.code.toLowerCase(),
          durationMonths: parsed.data.durationMonths,
          priceInr: parsed.data.priceInr,
          monthlyFeeInr,
          enabledModules: parsed.data.enabledModules,
          isCustom: false,
          isActive: parsed.data.isActive,
        })
        .returning();

      await auditService.record({
        actorId: req.user!.id,
        actorType: 'platform_user',
        action: 'PLAN_CREATED',
        entityType: 'billing_plan',
        entityId: created!.id,
        afterState: {
          name: created!.name,
          code: created!.code,
          priceInr: created!.priceInr,
          durationMonths: created!.durationMonths,
          enabledModules: created!.enabledModules,
        },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(201).json({ plan: created });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/portal/billing/plans
 * Lists platform subscription plans (active by default, or all if ?all=true).
 */
portalBillingRouter.get(
  '/portal/billing/plans',
  requireAuth('portal'),
  requireRole(['super_admin', 'support', 'finance']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const includeAll = (req.query.all as string) === 'true';
      const plans = await db
        .select()
        .from(billingPlans)
        .where(includeAll ? undefined : eq(billingPlans.isActive, true))
        .orderBy(billingPlans.durationMonths);

      res.status(200).json({ plans });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PATCH /api/v1/portal/billing/plans/:id
 * Updates plan pricing and metadata (Super Admin only).
 */
portalBillingRouter.patch(
  '/portal/billing/plans/:id',
  requireAuth('portal'),
  requireRole(['super_admin']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const planId = parseUuidParam(req.params.id, 'plan ID');

      const parsed = UpdateBillingPlanSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid billing plan update payload', [
          {
            name: parsed.error.issues[0]?.path.join('.') || 'body',
            reason: parsed.error.issues[0]?.message || 'Validation failed',
          },
        ]);
      }

      const [existing] = await db
        .select()
        .from(billingPlans)
        .where(eq(billingPlans.id, planId))
        .limit(1);

      if (!existing) {
        throw new NotFoundError('Billing plan not found');
      }

      const updatePayload: Record<string, unknown> = {
        updatedAt: new Date(),
      };
      if (parsed.data.name !== undefined) updatePayload.name = parsed.data.name;
      if (parsed.data.priceInr !== undefined) {
        updatePayload.priceInr = parsed.data.priceInr;
        if (parsed.data.monthlyFeeInr === undefined) {
          updatePayload.monthlyFeeInr = Math.round(
            parsed.data.priceInr / (existing.durationMonths || 1),
          );
        }
      }
      if (parsed.data.monthlyFeeInr !== undefined) {
        updatePayload.monthlyFeeInr = parsed.data.monthlyFeeInr;
      }
      if (parsed.data.enabledModules !== undefined) {
        updatePayload.enabledModules = parsed.data.enabledModules;
      }
      if (parsed.data.isActive !== undefined) updatePayload.isActive = parsed.data.isActive;
      if (parsed.data.maxStaff !== undefined) updatePayload.maxStaff = parsed.data.maxStaff;
      if (parsed.data.maxTables !== undefined) updatePayload.maxTables = parsed.data.maxTables;

      const [updated] = await db
        .update(billingPlans)
        .set(updatePayload)
        .where(eq(billingPlans.id, planId))
        .returning();

      if (!updated) {
        throw new Error('Failed to update billing plan');
      }

      await auditService.record({
        actorId: req.user!.id,
        actorType: 'platform_user',
        action: 'PLAN_PRICE_UPDATED',
        entityType: 'billing_plan',
        entityId: planId,
        beforeState: {
          name: existing.name,
          priceInr: existing.priceInr,
          monthlyFeeInr: existing.monthlyFeeInr,
          enabledModules: existing.enabledModules,
          isActive: existing.isActive,
        },
        afterState: {
          name: updated.name,
          priceInr: updated.priceInr,
          monthlyFeeInr: updated.monthlyFeeInr,
          enabledModules: updated.enabledModules,
          isActive: updated.isActive,
        },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      res.status(200).json({ plan: updated });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * DELETE /api/v1/portal/billing/plans/:id
 * Deletes or deactivates a billing plan (Super Admin only).
 * If subscribers currently reference the plan, safely deactivates (isActive = false) so existing
 * subscribers continue uninterrupted until period end (+ grace). Future signups/onboardings cannot pick it.
 * If 0 subscribers reference the plan, performs a clean database deletion.
 */
portalBillingRouter.delete(
  '/portal/billing/plans/:id',
  requireAuth('portal'),
  requireRole(['super_admin']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const planId = parseUuidParam(req.params.id, 'plan ID');

      const [existing] = await db
        .select()
        .from(billingPlans)
        .where(eq(billingPlans.id, planId))
        .limit(1);

      if (!existing) {
        throw new NotFoundError('Billing plan not found');
      }

      // Check if any subscriptions reference this plan
      const [existingSub] = await withSystemContext('portal_delete_plan_check', (executor) =>
        executor
          .select({ id: subscriptions.id })
          .from(subscriptions)
          .where(eq(subscriptions.planId, planId))
          .limit(1),
      );

      if (existingSub) {
        // Safe deactivation: preserve historical & current period subscriber foreign keys
        await db
          .update(billingPlans)
          .set({
            isActive: false,
          })
          .where(eq(billingPlans.id, planId));

        await auditService.record({
          actorId: req.user!.id,
          actorType: 'platform_user',
          action: 'PLAN_DELETED',
          entityType: 'billing_plan',
          entityId: planId,
          beforeState: {
            name: existing.name,
            code: existing.code,
            priceInr: existing.priceInr,
            isActive: existing.isActive,
          },
          afterState: {
            name: existing.name,
            code: existing.code,
            priceInr: existing.priceInr,
            isActive: false,
            deletionType: 'archived_due_to_subscribers',
          },
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        });

        logger.info(
          { planId, planName: existing.name, actorId: req.user!.id },
          'Billing plan archived/deactivated due to active or historical subscriptions',
        );

        res.status(200).json({
          message:
            'Plan has associated subscription records and was safely deactivated. Existing subscribers will continue until period end.',
          planId,
          action: 'deactivated',
        });
        return;
      }

      // No subscribers reference this plan: perform clean hard deletion
      await db.delete(billingPlans).where(eq(billingPlans.id, planId));

      await auditService.record({
        actorId: req.user!.id,
        actorType: 'platform_user',
        action: 'PLAN_DELETED',
        entityType: 'billing_plan',
        entityId: planId,
        beforeState: {
          name: existing.name,
          code: existing.code,
          priceInr: existing.priceInr,
          isActive: existing.isActive,
        },
        afterState: {
          deletionType: 'hard_deleted',
        },
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      });

      logger.info(
        { planId, planName: existing.name, actorId: req.user!.id },
        'Billing plan permanently deleted',
      );

      res.status(200).json({
        message: 'Plan successfully deleted.',
        planId,
        action: 'deleted',
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/portal/billing/subscriptions
 * Lists subscriptions with joined restaurant details, plan tiers, and overdue indicators.
 * Supports status, planId, and restaurant search filters.
 */
portalBillingRouter.get(
  '/portal/billing/subscriptions',
  requireAuth('portal'),
  requireRole(['super_admin', 'support', 'finance']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const status = (req.query.status as string)?.trim().toLowerCase() || 'all';
      const planId = (req.query.planId as string)?.trim();
      const search = (req.query.search as string)?.trim();

      const now = new Date();
      const graceCutoff = new Date(now.getTime() - PLAN_GRACE_PERIOD_MS);
      const conditions: (SQL<unknown> | undefined)[] = [];

      if (status === 'unpaid') {
        conditions.push(
          or(
            eq(subscriptions.status, 'unpaid'),
            isNull(subscriptions.id),
            eq(restaurants.isActive, false),
          ),
        );
      } else if (status === 'active') {
        conditions.push(
          and(
            eq(subscriptions.status, 'active'),
            eq(restaurants.isActive, true),
            eq(restaurants.isSuspended, false),
            or(
              isNull(subscriptions.currentPeriodEnd),
              gte(subscriptions.currentPeriodEnd, graceCutoff),
            ),
          ),
        );
      } else if (status === 'trial') {
        conditions.push(
          and(
            eq(subscriptions.status, 'trial'),
            eq(restaurants.isActive, true),
            eq(restaurants.isSuspended, false),
            or(
              isNull(subscriptions.currentPeriodEnd),
              gte(subscriptions.currentPeriodEnd, graceCutoff),
            ),
          ),
        );
      } else if (status === 'grace_period') {
        conditions.push(
          and(
            eq(restaurants.isActive, true),
            eq(restaurants.isSuspended, false),
            or(eq(subscriptions.status, 'active'), eq(subscriptions.status, 'trial')),
            lt(subscriptions.currentPeriodEnd, now),
            gte(subscriptions.currentPeriodEnd, graceCutoff),
          ),
        );
      } else if (status === 'past_due') {
        conditions.push(
          and(
            eq(restaurants.isActive, true),
            or(
              eq(subscriptions.status, 'past_due'),
              and(
                or(eq(subscriptions.status, 'active'), eq(subscriptions.status, 'trial')),
                lt(subscriptions.currentPeriodEnd, graceCutoff),
              ),
            ),
          ),
        );
      } else if (status !== 'all') {
        conditions.push(eq(subscriptions.status, status));
      }

      if (planId && planId !== 'all') {
        if (planId === 'unpaid') {
          conditions.push(or(eq(subscriptions.status, 'unpaid'), isNull(subscriptions.planId)));
        } else {
          conditions.push(eq(subscriptions.planId, planId));
        }
      }

      if (search) {
        const searchCondition = or(
          ilike(restaurants.name, `%${search}%`),
          ilike(restaurants.slug, `%${search}%`),
        );
        if (searchCondition) {
          conditions.push(searchCondition);
        }
      }

      const activeConditions = conditions.filter((c): c is SQL<unknown> => c !== undefined);

      const rows = await withSystemContext('portal_list_subscriptions', (executor) =>
        executor
          .select({
            id: subscriptions.id,
            restaurantId: restaurants.id,
            restaurantName: restaurants.name,
            restaurantSlug: restaurants.slug,
            isRestaurantActive: restaurants.isActive,
            isRestaurantSuspended: restaurants.isSuspended,
            planId: subscriptions.planId,
            planName: billingPlans.name,
            planCode: billingPlans.code,
            monthlyFeeInr: billingPlans.monthlyFeeInr,
            durationMonths: billingPlans.durationMonths,
            priceInr: billingPlans.priceInr,
            planEnabledModules: billingPlans.enabledModules,
            enabledModules: subscriptions.enabledModules,
            customPlanName: subscriptions.customPlanName,
            customPriceInr: subscriptions.customPriceInr,
            customMonthlyFeeInr: subscriptions.customMonthlyFeeInr,
            customDurationMonths: subscriptions.customDurationMonths,
            status: subscriptions.status,
            trialEndsAt: subscriptions.trialEndsAt,
            currentPeriodStart: subscriptions.currentPeriodStart,
            currentPeriodEnd: subscriptions.currentPeriodEnd,
            createdAt: subscriptions.createdAt,
            updatedAt: subscriptions.updatedAt,
          })
          .from(restaurants)
          .leftJoin(subscriptions, eq(restaurants.id, subscriptions.restaurantId))
          .leftJoin(billingPlans, eq(subscriptions.planId, billingPlans.id))
          .where(activeConditions.length > 0 ? and(...activeConditions) : undefined)
          .orderBy(desc(restaurants.createdAt)),
      );

      const nowMs = now.getTime();
      const mapped = rows.map((r) => {
        const evaluated = evaluateSubscriptionLifecycle(
          {
            status: r.status,
            currentPeriodEnd: r.currentPeriodEnd,
          },
          {
            isRestaurantActive: r.isRestaurantActive,
            isRestaurantSuspended: r.isRestaurantSuspended,
            nowMs,
          },
        );
        const isUnpaid = evaluated.status === 'unpaid';
        const effectiveModules = isUnpaid
          ? []
          : normalizeEnabledModules(r.enabledModules ?? r.planEnabledModules);
        return {
          id: r.id || `unpaid-${r.restaurantId}`,
          restaurantId: r.restaurantId,
          restaurantName: r.restaurantName,
          restaurantSlug: r.restaurantSlug,
          isRestaurantActive: r.isRestaurantActive,
          isRestaurantSuspended: r.isRestaurantSuspended,
          planId: isUnpaid ? null : r.planId || null,
          planName: isUnpaid ? null : r.customPlanName || r.planName || 'Custom Plan',
          planCode: isUnpaid ? null : r.planId ? r.planCode || null : 'custom',
          monthlyFeeInr: isUnpaid ? null : (r.customMonthlyFeeInr ?? r.monthlyFeeInr ?? null),
          durationMonths: isUnpaid ? null : (r.customDurationMonths ?? r.durationMonths ?? null),
          priceInr: isUnpaid ? null : (r.customPriceInr ?? r.priceInr ?? null),
          enabledModules: effectiveModules,
          status: evaluated.status,
          lifecycleStage: evaluated.lifecycleStage,
          inGracePeriod: evaluated.inGracePeriod,
          gracePeriodEndsAt: evaluated.gracePeriodEndsAt,
          trialEndsAt: isUnpaid ? null : r.trialEndsAt ? r.trialEndsAt.toISOString() : null,
          currentPeriodStart: isUnpaid
            ? null
            : r.currentPeriodStart
              ? r.currentPeriodStart.toISOString()
              : null,
          currentPeriodEnd: isUnpaid ? null : evaluated.currentPeriodEnd,
          createdAt: r.createdAt ? r.createdAt.toISOString() : new Date().toISOString(),
          updatedAt: r.updatedAt ? r.updatedAt.toISOString() : new Date().toISOString(),
        };
      });

      res.status(200).json({ subscriptions: mapped });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/portal/billing/invoices
 * Lists invoice records with status and restaurant filters.
 */
portalBillingRouter.get(
  '/portal/billing/invoices',
  requireAuth('portal'),
  requireRole(['super_admin', 'support', 'finance']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const status = (req.query.status as string)?.trim().toLowerCase() || 'all';
      const restaurantId = (req.query.restaurantId as string)?.trim();
      const limit = Math.min(Number(req.query.limit) || 50, 100);
      const offset = Math.max(Number(req.query.offset) || 0, 0);

      const conditions: SQL[] = [];
      if (status !== 'all' && ['paid', 'unpaid', 'void'].includes(status)) {
        conditions.push(eq(invoices.status, status));
      }
      if (restaurantId) {
        conditions.push(eq(invoices.restaurantId, parseUuidParam(restaurantId, 'restaurant ID')));
      }

      const rows = await withSystemContext('portal_list_invoices', (executor) =>
        executor
          .select({
            id: invoices.id,
            invoiceNumber: invoices.invoiceNumber,
            restaurantId: invoices.restaurantId,
            restaurantName: restaurants.name,
            subscriptionId: invoices.subscriptionId,
            amountInr: invoices.amountInr,
            status: invoices.status,
            dueDate: invoices.dueDate,
            paidAt: invoices.paidAt,
            createdAt: invoices.createdAt,
          })
          .from(invoices)
          .innerJoin(restaurants, eq(invoices.restaurantId, restaurants.id))
          .where(conditions.length > 0 ? and(...conditions) : undefined)
          .orderBy(desc(invoices.createdAt))
          .limit(limit)
          .offset(offset),
      );

      res.status(200).json({
        invoices: rows,
        pagination: {
          limit,
          offset,
          count: rows.length,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/portal/billing/invoices
 * Generates an invoice for a restaurant tenant.
 * Restricted to super_admin and finance.
 */
portalBillingRouter.post(
  '/portal/billing/invoices',
  requireAuth('portal'),
  requireRole(['super_admin', 'finance']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const parsed = CreateInvoiceSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(
          'Invoice creation validation failed',
          parsed.error.issues.map((i) => ({
            name: i.path.join('.'),
            reason: i.message,
          })),
        );
      }

      const { restaurantId, amountInr, dueDate } = parsed.data;

      const newInvoice = await withTenantContext(restaurantId, async (executor) => {
        // 1. Verify restaurant exists
        const [restaurant] = await executor
          .select()
          .from(restaurants)
          .where(eq(restaurants.id, restaurantId))
          .limit(1);

        if (!restaurant) {
          throw new NotFoundError('Restaurant not found');
        }

        // 2. Locate or ensure subscription for this restaurant
        let [subscription] = await executor
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.restaurantId, restaurantId))
          .limit(1);

        if (!subscription) {
          // Fallback: Link to starter plan if no subscription row exists yet
          const [defaultPlan] = await executor
            .select()
            .from(billingPlans)
            .where(eq(billingPlans.isActive, true))
            .limit(1);

          if (!defaultPlan) {
            throw new ValidationError(
              'No active billing plan is available to create a subscription',
            );
          }

          const now = new Date();
          const oneMonthLater = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

          const [createdSub] = await executor
            .insert(subscriptions)
            .values({
              restaurantId,
              planId: defaultPlan.id,
              status: 'active',
              currentPeriodStart: now,
              currentPeriodEnd: oneMonthLater,
            })
            .returning();

          subscription = createdSub;
        }

        // 3. Generate unique invoice number using CSPRNG
        const invoiceNumber = `INV-${Date.now().toString().slice(-6)}-${randomInt(1000, 10000)}`;

        const [createdInvoice] = await executor
          .insert(invoices)
          .values({
            restaurantId,
            subscriptionId: subscription!.id,
            invoiceNumber,
            amountInr,
            status: 'unpaid',
            dueDate,
          })
          .returning();

        // 4. Audit log
        await auditService.record({
          restaurantId,
          actorId: req.user!.id,
          actorType: 'platform_user',
          action: 'INVOICE_CREATED',
          entityType: 'invoice',
          entityId: createdInvoice!.id,
          beforeState: null,
          afterState: {
            invoiceNumber,
            amountInr,
            dueDate,
            restaurantName: restaurant.name,
          },
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        });

        return createdInvoice!;
      });

      res.status(201).json({
        invoice: {
          id: newInvoice!.id,
          invoiceNumber: newInvoice!.invoiceNumber,
          restaurantId: newInvoice!.restaurantId,
          amountInr: newInvoice!.amountInr,
          status: newInvoice!.status,
          dueDate: newInvoice!.dueDate,
          createdAt: newInvoice!.createdAt,
        },
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * PATCH /api/v1/portal/billing/invoices/:id/status
 * Updates invoice payment status (mark as paid or void).
 * Restricted to super_admin and finance.
 */
portalBillingRouter.patch(
  '/portal/billing/invoices/:id/status',
  requireAuth('portal'),
  requireRole(['super_admin', 'finance']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const invoiceId = parseUuidParam(req.params.id, 'invoice ID');

      const parsed = UpdateInvoiceStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError('Invalid status update request');
      }

      const updatedInvoice = await withSystemContext(
        'portal_update_invoice_status',
        async (executor) => {
          const [existingInvoice] = await executor
            .select()
            .from(invoices)
            .where(eq(invoices.id, invoiceId))
            .limit(1);

          if (!existingInvoice) {
            throw new NotFoundError('Invoice not found');
          }

          const newStatus = parsed.data.action === 'mark_paid' ? 'paid' : 'void';
          const paidAt = parsed.data.action === 'mark_paid' ? new Date() : null;

          const [savedInvoice] = await executor
            .update(invoices)
            .set({
              status: newStatus,
              paidAt,
            })
            .where(eq(invoices.id, invoiceId))
            .returning();

          // Audit log
          await auditService.record({
            restaurantId: existingInvoice.restaurantId,
            actorId: req.user!.id,
            actorType: 'platform_user',
            action: 'INVOICE_STATUS_UPDATED',
            entityType: 'invoice',
            entityId: invoiceId,
            beforeState: { status: existingInvoice.status },
            afterState: { status: newStatus, paidAt },
            ipAddress: req.ip,
            userAgent: req.get('user-agent'),
          });

          return savedInvoice;
        },
      );

      res.status(200).json({ invoice: updatedInvoice });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/portal/billing/auto-suspend-check
 * Evaluates invoices past the 7-day grace period.
 * Automatically suspends delinquent restaurant accounts and marks subscriptions past_due.
 * Restricted to super_admin and finance.
 */
portalBillingRouter.post(
  '/portal/billing/auto-suspend-check',
  requireAuth('portal'),
  requireRole(['super_admin', 'finance']),
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const suspendedEstablishments: Array<{
        restaurantId: string;
        restaurantName: string;
        invoiceNumber: string;
      }> = [];

      // 1. Evaluate Expired Plans past 2-day grace period
      const PLAN_GRACE_PERIOD_DAYS = 2;
      const planGraceThreshold = new Date(
        Date.now() - PLAN_GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000,
      );

      const { evaluatedSubscriptionsCount, evaluatedInvoicesCount } = await withSystemContext(
        'portal_billing_auto_suspend',
        async (executor) => {
          const expiredSubscriptions = await executor
            .select({
              subscriptionId: subscriptions.id,
              restaurantId: subscriptions.restaurantId,
              currentPeriodEnd: subscriptions.currentPeriodEnd,
              restaurantName: restaurants.name,
              isSuspended: restaurants.isSuspended,
            })
            .from(subscriptions)
            .innerJoin(restaurants, eq(subscriptions.restaurantId, restaurants.id))
            .where(
              and(
                lte(subscriptions.currentPeriodEnd, planGraceThreshold),
                ne(subscriptions.status, 'cancelled'),
                ne(subscriptions.status, 'past_due'),
              ),
            );

          for (const item of expiredSubscriptions) {
            if (!item.isSuspended) {
              const reason = `Automatic suspension: Plan expired on ${item.currentPeriodEnd.toISOString().slice(0, 10)}; 2-day grace period concluded`;

              // 1. Suspend restaurant
              await executor
                .update(restaurants)
                .set({
                  isSuspended: true,
                  suspensionReason: reason,
                  updatedAt: new Date(),
                })
                .where(eq(restaurants.id, item.restaurantId));

              // 2. Mark subscription past_due
              await executor
                .update(subscriptions)
                .set({
                  status: 'past_due',
                  updatedAt: new Date(),
                })
                .where(eq(subscriptions.id, item.subscriptionId));

              // 3. Record immutable audit log
              await auditService.record({
                restaurantId: item.restaurantId,
                actorId: req.user!.id,
                actorType: 'system',
                action: 'RESTAURANT_SUSPENDED',
                entityType: 'restaurant',
                entityId: item.restaurantId,
                beforeState: { isSuspended: false },
                afterState: { isSuspended: true, suspensionReason: reason },
                ipAddress: req.ip,
                userAgent: req.get('user-agent'),
              });

              logger.warn(
                {
                  restaurantId: item.restaurantId,
                  subscriptionId: item.subscriptionId,
                  reason,
                },
                'Restaurant automatically suspended due to expired plan past 2-day grace period',
              );

              suspendedEstablishments.push({
                restaurantId: item.restaurantId,
                restaurantName: item.restaurantName,
                invoiceNumber: 'PLAN-EXP-2D',
              });
            }
          }

          // 2. Evaluate Overdue Invoices beyond 7-day grace period
          const INVOICE_GRACE_PERIOD_DAYS = 7;
          const invoiceGraceThreshold = new Date(
            Date.now() - INVOICE_GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000,
          );
          const invoiceGraceThresholdDateStr = invoiceGraceThreshold.toISOString().slice(0, 10);

          // Find all unpaid invoices where dueDate <= invoiceGraceThresholdDateStr
          const overdueInvoices = await executor
            .select({
              invoiceId: invoices.id,
              invoiceNumber: invoices.invoiceNumber,
              restaurantId: invoices.restaurantId,
              dueDate: invoices.dueDate,
              amountInr: invoices.amountInr,
              restaurantName: restaurants.name,
              isSuspended: restaurants.isSuspended,
            })
            .from(invoices)
            .innerJoin(restaurants, eq(invoices.restaurantId, restaurants.id))
            .where(
              and(
                eq(invoices.status, 'unpaid'),
                lte(invoices.dueDate, invoiceGraceThresholdDateStr),
              ),
            );

          for (const item of overdueInvoices) {
            if (!item.isSuspended) {
              const reason = `Automatic suspension: Overdue invoice #${item.invoiceNumber} beyond 7-day grace period`;

              // 1. Suspend restaurant
              await executor
                .update(restaurants)
                .set({
                  isSuspended: true,
                  suspensionReason: reason,
                  updatedAt: new Date(),
                })
                .where(eq(restaurants.id, item.restaurantId));

              // 2. Mark subscription past_due
              await executor
                .update(subscriptions)
                .set({
                  status: 'past_due',
                  updatedAt: new Date(),
                })
                .where(eq(subscriptions.restaurantId, item.restaurantId));

              // 3. Record immutable audit log
              await auditService.record({
                restaurantId: item.restaurantId,
                actorId: req.user!.id,
                actorType: 'system',
                action: 'RESTAURANT_SUSPENDED',
                entityType: 'restaurant',
                entityId: item.restaurantId,
                beforeState: { isSuspended: false },
                afterState: { isSuspended: true, suspensionReason: reason },
                ipAddress: req.ip,
                userAgent: req.get('user-agent'),
              });

              logger.warn(
                {
                  restaurantId: item.restaurantId,
                  invoiceNumber: item.invoiceNumber,
                  reason,
                },
                'Restaurant automatically suspended due to overdue invoice',
              );

              suspendedEstablishments.push({
                restaurantId: item.restaurantId,
                restaurantName: item.restaurantName,
                invoiceNumber: item.invoiceNumber,
              });
            }
          }

          return {
            evaluatedSubscriptionsCount: expiredSubscriptions.length,
            evaluatedInvoicesCount: overdueInvoices.length,
          };
        },
      );

      // 3. Evaluate Unpaid Accounts Exceeding 14-Day Limit
      const unpaidPurgeResult = await accountLifecycleService.purgeUnpaidExpiredRestaurants();

      res.status(200).json({
        evaluatedSubscriptionsCount,
        evaluatedInvoicesCount,
        newlySuspendedCount: suspendedEstablishments.length,
        suspendedEstablishments,
        evaluatedUnpaidCount: unpaidPurgeResult.evaluatedCount,
        purgedUnpaidCount: unpaidPurgeResult.purgedCount,
        purgedUnpaidRestaurants: unpaidPurgeResult.purgedRestaurants,
      });
    } catch (error) {
      next(error);
    }
  },
);
