import {
  DEFAULT_ENABLED_MODULES,
  normalizeEnabledModules,
  type PlanModuleKey,
} from '@tiptable/shared';

export interface AdminModuleSources {
  subscriptionModules?: readonly string[] | null | undefined;
  restaurantModules?: readonly string[] | null | undefined;
  userModules?: readonly string[] | null | undefined;
}

export interface AdminModuleResolution {
  activeModules: PlanModuleKey[];
  hasExplicitModules: boolean;
  tippingAllowed: boolean;
  reviewsAllowed: boolean;
  orderingAllowed: boolean;
}

/**
 * Resolves enabled platform modules for the Admin dashboard.
 * Priority: active subscription -> restaurant record -> authenticated user claims -> platform default.
 */
export function resolveAdminModules({
  subscriptionModules,
  restaurantModules,
  userModules,
}: AdminModuleSources): AdminModuleResolution {
  const rawModules = subscriptionModules ?? restaurantModules ?? userModules;
  const hasExplicitModules = Array.isArray(rawModules);
  const activeModules = hasExplicitModules
    ? normalizeEnabledModules(rawModules)
    : [...DEFAULT_ENABLED_MODULES];

  return {
    activeModules,
    hasExplicitModules,
    tippingAllowed: activeModules.includes('tipping'),
    reviewsAllowed: activeModules.includes('reviews'),
    orderingAllowed: activeModules.includes('ordering'),
  };
}
