export const PLAN_GRACE_PERIOD_MS = 2 * 24 * 60 * 60 * 1000; // 48 hours = 2 days

export type EffectiveSubscriptionStatus = 'unpaid' | 'trial' | 'active' | 'past_due' | 'cancelled';

export type SubscriptionLifecycleStage =
  'unpaid' | 'trial' | 'active' | 'grace_period' | 'past_due' | 'cancelled' | 'suspended';

export interface SubscriptionLifecycleInput {
  status?: string | null | undefined;
  currentPeriodEnd?: Date | string | null | undefined;
}

export interface EvaluatedSubscriptionLifecycle {
  status: EffectiveSubscriptionStatus;
  lifecycleStage: SubscriptionLifecycleStage;
  hasActivePlan: boolean;
  inGracePeriod: boolean;
  isExpired: boolean;
  currentPeriodEnd: string | null;
  gracePeriodEndsAt: string | null;
}

/**
 * Evaluates live subscription lifecycle state from DB status and billing period timestamps,
 * enforcing the 48-hour post-expiration grace window cleanly across Admin & Super Admin.
 */
export function evaluateSubscriptionLifecycle(
  sub: SubscriptionLifecycleInput | null | undefined,
  options?: {
    isRestaurantActive?: boolean | undefined;
    isRestaurantSuspended?: boolean | undefined;
    nowMs?: number | undefined;
  },
): EvaluatedSubscriptionLifecycle {
  const nowMs = options?.nowMs ?? Date.now();
  const isSuspended = Boolean(options?.isRestaurantSuspended);

  if (!sub || !sub.status || sub.status === 'unpaid' || options?.isRestaurantActive === false) {
    return {
      status: 'unpaid',
      lifecycleStage: isSuspended ? 'suspended' : 'unpaid',
      hasActivePlan: false,
      inGracePeriod: false,
      isExpired: false,
      currentPeriodEnd: null,
      gracePeriodEndsAt: null,
    };
  }

  let periodEndMs: number | null = null;
  let currentPeriodEnd: string | null = null;
  if (sub.currentPeriodEnd) {
    const parsedDate = new Date(sub.currentPeriodEnd);
    if (!Number.isNaN(parsedDate.getTime())) {
      periodEndMs = parsedDate.getTime();
      currentPeriodEnd = parsedDate.toISOString();
    }
  }

  if (sub.status === 'cancelled') {
    return {
      status: 'cancelled',
      lifecycleStage: isSuspended ? 'suspended' : 'cancelled',
      hasActivePlan: false,
      inGracePeriod: false,
      isExpired: true,
      currentPeriodEnd,
      gracePeriodEndsAt: null,
    };
  }

  const graceEndMs = periodEndMs !== null ? periodEndMs + PLAN_GRACE_PERIOD_MS : null;

  if (sub.status === 'past_due' || (graceEndMs !== null && nowMs > graceEndMs)) {
    return {
      status: 'past_due',
      lifecycleStage: isSuspended ? 'suspended' : 'past_due',
      hasActivePlan: false,
      inGracePeriod: false,
      isExpired: true,
      currentPeriodEnd,
      gracePeriodEndsAt: null,
    };
  }

  const baseStatus: 'active' | 'trial' = sub.status === 'trial' ? 'trial' : 'active';
  const inGracePeriod =
    periodEndMs !== null && graceEndMs !== null && nowMs > periodEndMs && nowMs <= graceEndMs;
  const gracePeriodEndsAt =
    inGracePeriod && graceEndMs !== null ? new Date(graceEndMs).toISOString() : null;

  return {
    status: baseStatus,
    lifecycleStage: isSuspended ? 'suspended' : inGracePeriod ? 'grace_period' : baseStatus,
    hasActivePlan: !isSuspended,
    inGracePeriod,
    isExpired: false,
    currentPeriodEnd,
    gracePeriodEndsAt,
  };
}
