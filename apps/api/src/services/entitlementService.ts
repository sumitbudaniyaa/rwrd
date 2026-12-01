import { eq } from 'drizzle-orm';
import {
  calculateCustomPlanPricing,
  MODULE_METADATA,
  normalizeEnabledModules,
  type CustomPlanQuoteResult,
  type PlanDurationMonths,
  type PlanModuleKey,
} from '@tiptable/shared';
import { db } from '../db/index.js';
import { withTenantContext } from '../db/rls.js';
import {
  billingDurationDiscounts,
  billingPlans,
  moduleCatalog,
  subscriptions,
  type BillingDurationDiscount,
  type ModuleCatalog,
} from '../db/schema/index.js';
import { getRedisClient } from '../cache/redis.js';
import { BadRequestError, ModuleNotIncludedError } from '../errors/appError.js';
import { evaluateSubscriptionLifecycle } from '../utils/subscriptionStatus.js';
import { logger } from '../utils/logger.js';

const ENTITLEMENT_CACHE_PREFIX = 'entitlements:';
const ENTITLEMENT_TTL_MS = 15_000;

interface CachedEntitlement {
  modules: PlanModuleKey[];
  expiresAt: number;
}

const localEntitlementCache = new Map<string, CachedEntitlement>();

export class EntitlementService {
  /**
   * Clears in-memory cache (used primarily in test isolation or local invalidation).
   */
  clearLocalCache(): void {
    localEntitlementCache.clear();
  }

  /**
   * Invalidates cached module entitlements for a specific restaurant across local memory & Redis.
   */
  async invalidate(restaurantId: string): Promise<void> {
    localEntitlementCache.delete(restaurantId);

    try {
      const redis = getRedisClient();
      if (redis.status === 'ready') {
        await redis.del(`${ENTITLEMENT_CACHE_PREFIX}${restaurantId}`);
      }
    } catch (error) {
      logger.warn({ error, restaurantId }, 'Failed to invalidate entitlement cache in Redis');
    }
  }

  /**
   * Retrieves active module entitlements for a restaurant tenant.
   * Returns `[]` (fail-closed) when subscription is unpaid, cancelled, past grace period, or missing.
   */
  async getTenantEntitlements(restaurantId: string): Promise<PlanModuleKey[]> {
    const now = Date.now();
    const cached = localEntitlementCache.get(restaurantId);
    if (cached && cached.expiresAt > now) {
      return cached.modules;
    }

    try {
      const redis = getRedisClient();
      if (redis.status === 'ready') {
        const raw = await redis.get(`${ENTITLEMENT_CACHE_PREFIX}${restaurantId}`);
        if (raw) {
          const parsed = normalizeEnabledModules(JSON.parse(raw) as string[]);
          localEntitlementCache.set(restaurantId, {
            modules: parsed,
            expiresAt: now + ENTITLEMENT_TTL_MS,
          });
          return parsed;
        }
      }
    } catch (error) {
      logger.warn({ error, restaurantId }, 'Failed to read entitlement cache from Redis');
    }

    const [sub] = await withTenantContext(restaurantId, (executor) =>
      executor
        .select({
          status: subscriptions.status,
          currentPeriodEnd: subscriptions.currentPeriodEnd,
          enabledModules: subscriptions.enabledModules,
          planModules: billingPlans.enabledModules,
        })
        .from(subscriptions)
        .leftJoin(billingPlans, eq(subscriptions.planId, billingPlans.id))
        .where(eq(subscriptions.restaurantId, restaurantId))
        .limit(1),
    );

    const lifecycle = evaluateSubscriptionLifecycle(sub, { nowMs: now });
    const modules = lifecycle.hasActivePlan
      ? normalizeEnabledModules(sub?.enabledModules ?? sub?.planModules)
      : [];

    localEntitlementCache.set(restaurantId, {
      modules,
      expiresAt: now + ENTITLEMENT_TTL_MS,
    });

    try {
      const redis = getRedisClient();
      if (redis.status === 'ready') {
        await redis.set(
          `${ENTITLEMENT_CACHE_PREFIX}${restaurantId}`,
          JSON.stringify(modules),
          'EX',
          Math.ceil(ENTITLEMENT_TTL_MS / 1000),
        );
      }
    } catch (error) {
      logger.warn({ error, restaurantId }, 'Failed to write entitlement cache to Redis');
    }

    return modules;
  }

  /**
   * Checks whether a restaurant's active subscription includes the requested module.
   */
  async hasModule(restaurantId: string, moduleKey: PlanModuleKey): Promise<boolean> {
    const modules = await this.getTenantEntitlements(restaurantId);
    return modules.includes(moduleKey);
  }

  /**
   * Enforces module access and throws RFC 7807 `403 MODULE_NOT_INCLUDED` if missing.
   */
  async assertModuleAccess(
    restaurantId: string,
    required: PlanModuleKey | readonly PlanModuleKey[],
  ): Promise<void> {
    const enabled = await this.getTenantEntitlements(restaurantId);
    const requiredList = Array.isArray(required) ? required : [required];

    for (const key of requiredList) {
      if (!enabled.includes(key)) {
        const meta = MODULE_METADATA[key as PlanModuleKey];
        throw new ModuleNotIncludedError(meta?.label || String(key));
      }
    }
  }

  /**
   * Resolves enabled modules directly from an already-fetched subscription/plan join row.
   */
  resolveModulesFromJoin(
    subscription:
      | {
          enabledModules?: readonly string[] | null | undefined;
          planModules?: readonly string[] | null | undefined;
          status?: string | null | undefined;
          currentPeriodEnd?: Date | string | null | undefined;
        }
      | null
      | undefined,
  ): PlanModuleKey[] {
    const lifecycle = evaluateSubscriptionLifecycle(subscription);
    if (!lifecycle.hasActivePlan) {
      return [];
    }
    return normalizeEnabledModules(subscription?.enabledModules ?? subscription?.planModules);
  }

  /**
   * Lists configurable platform modules and duration discount tiers from PostgreSQL.
   */
  async getModuleCatalogAndDiscounts(): Promise<{
    modules: ModuleCatalog[];
    durationDiscounts: BillingDurationDiscount[];
  }> {
    const modules = await db.select().from(moduleCatalog).orderBy(moduleCatalog.sortOrder);
    const durationDiscounts = await db
      .select()
      .from(billingDurationDiscounts)
      .orderBy(billingDurationDiscounts.durationMonths);

    return { modules, durationDiscounts };
  }

  /**
   * Computes authoritative server-side pricing for a custom combination of modules and duration.
   */
  async quoteCustomPlan(
    requestedModules: readonly PlanModuleKey[],
    durationMonths: PlanDurationMonths,
  ): Promise<CustomPlanQuoteResult> {
    const { modules: catalogRows, durationDiscounts } = await this.getModuleCatalogAndDiscounts();
    const discountRow = durationDiscounts.find(
      (d) => d.durationMonths === durationMonths && d.isActive,
    );

    if (!discountRow) {
      throw new BadRequestError(
        `Billing duration of ${durationMonths} month(s) is unavailable`,
        'INVALID_BILLING_DURATION',
      );
    }

    try {
      return calculateCustomPlanPricing({
        selectedModules: requestedModules,
        moduleRates: catalogRows.map((m) => ({
          key: m.key,
          monthlyPriceInr: m.monthlyPriceInr,
          isActive: m.isActive,
        })),
        durationMonths,
        discountPercent: discountRow.discountPercent,
      });
    } catch (error) {
      throw new BadRequestError(
        error instanceof Error ? error.message : 'Unable to quote selected module combination',
        'INVALID_CUSTOM_PLAN_SELECTION',
      );
    }
  }

  /**
   * Retrieves hydrated subscription + module details for the Admin Settings screen.
   */
  async getSubscriptionForSettings(restaurantId: string) {
    const [sub] = await withTenantContext(restaurantId, (executor) =>
      executor
        .select({
          id: subscriptions.id,
          status: subscriptions.status,
          currentPeriodStart: subscriptions.currentPeriodStart,
          currentPeriodEnd: subscriptions.currentPeriodEnd,
          trialEndsAt: subscriptions.trialEndsAt,
          enabledModules: subscriptions.enabledModules,
          customPlanName: subscriptions.customPlanName,
          customPriceInr: subscriptions.customPriceInr,
          customDurationMonths: subscriptions.customDurationMonths,
          customMonthlyFeeInr: subscriptions.customMonthlyFeeInr,
          planId: billingPlans.id,
          planName: billingPlans.name,
          planCode: billingPlans.code,
          priceInr: billingPlans.priceInr,
          durationMonths: billingPlans.durationMonths,
          monthlyFeeInr: billingPlans.monthlyFeeInr,
          planEnabledModules: billingPlans.enabledModules,
        })
        .from(subscriptions)
        .leftJoin(billingPlans, eq(subscriptions.planId, billingPlans.id))
        .where(eq(subscriptions.restaurantId, restaurantId))
        .limit(1),
    );
    return sub ?? null;
  }

  /**
   * Formats a human-readable custom plan title for invoices, subscriptions, and settings.
   */
  buildCustomPlanName(modules: readonly PlanModuleKey[]): string {
    const normalized = normalizeEnabledModules(modules);
    if (normalized.length === 0) return 'Custom Plan';
    const names = normalized.map((m) => MODULE_METADATA[m].shortLabel);
    return `Custom Plan (${names.join(' + ')})`;
  }
}

export const entitlementService = new EntitlementService();
