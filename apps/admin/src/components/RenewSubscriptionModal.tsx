import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon, Tick01Icon } from '@hugeicons/core-free-icons';
import { FadeIn, useToast } from '@tiptable/ui';
import {
  MODULE_METADATA,
  calculateCustomPlanPricing,
  normalizeEnabledModules,
  type PlanModuleKey,
  type PlanDurationMonths,
  type CustomPlanQuoteResult,
} from '@tiptable/shared';
import { MotionButton, StatefulButton, type ButtonState } from './motion/button.js';
import { useAuth } from '../context/AuthContext.js';
import { api, ApiError, setAccessToken, type BillingPlanItem } from '../services/api.js';

export interface RenewSubscriptionModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const RenewSubscriptionModal: React.FC<RenewSubscriptionModalProps> = ({
  isOpen,
  onClose,
}) => {
  const { restaurant, refreshUser } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [planMode, setPlanMode] = useState<'preset' | 'custom'>('preset');
  const [selectedModules, setSelectedModules] = useState<PlanModuleKey[]>(['tipping', 'reviews']);
  const [customDuration, setCustomDuration] = useState<PlanDurationMonths>(1);
  const [serverQuote, setServerQuote] = useState<CustomPlanQuoteResult | null>(null);
  const [paymentStatus, setPaymentStatus] = useState<ButtonState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const { data: settingsData, isLoading: isLoadingSettings } = useQuery({
    queryKey: ['restaurant-settings', restaurant?.id],
    queryFn: () => {
      if (!restaurant?.id) throw new Error('Restaurant not selected');
      return api.getRestaurantSettings(restaurant.id);
    },
    enabled: isOpen && Boolean(restaurant?.id),
    staleTime: 30_000,
  });

  const { data: plansData, isLoading: isLoadingPlans } = useQuery({
    queryKey: ['admin-billing-plans'],
    queryFn: () => api.getBillingPlans(),
    enabled: isOpen,
    staleTime: 60_000,
  });

  const { data: modulesData } = useQuery({
    queryKey: ['admin-billing-modules'],
    queryFn: () => api.getBillingModules(),
    enabled: isOpen && planMode === 'custom',
    staleTime: 60_000,
  });

  const currentSub = settingsData?.subscription ?? null;
  const activePlans: BillingPlanItem[] = plansData?.plans ?? [];
  const hasActiveCurrentPlan = Boolean(
    currentSub?.planId && activePlans.some((plan) => plan.id === currentSub.planId),
  );

  useEffect(() => {
    if (!isOpen) {
      setPaymentStatus('idle');
      setErrorMessage(null);
      return;
    }

    const existingModules = normalizeEnabledModules(currentSub?.enabledModules);
    if (existingModules.length > 0) {
      setSelectedModules(existingModules);
    }
    if (
      currentSub?.durationMonths === 1 ||
      currentSub?.durationMonths === 3 ||
      currentSub?.durationMonths === 6 ||
      currentSub?.durationMonths === 12
    ) {
      setCustomDuration(currentSub.durationMonths);
    }
    if (currentSub && !currentSub.planId && existingModules.length > 0) {
      setPlanMode('custom');
    }

    if (currentSub?.planId && activePlans.some((plan) => plan.id === currentSub.planId)) {
      setSelectedPlanId(currentSub.planId);
    } else if (activePlans.length > 0) {
      setSelectedPlanId((prev) =>
        activePlans.some((p) => p.id === prev) ? prev : activePlans[0]!.id,
      );
    }
  }, [
    isOpen,
    currentSub?.planId,
    currentSub?.enabledModules,
    currentSub?.durationMonths,
    currentSub,
    activePlans,
  ]);

  useEffect(() => {
    if (!isOpen || planMode !== 'custom' || selectedModules.length === 0) return;
    let active = true;
    api
      .quoteCustomPlan(selectedModules, customDuration)
      .then((res) => {
        if (active) setServerQuote(res.quote);
      })
      .catch(() => {
        // Fallback to catalog client calculator below if transient error occurs
      });
    return () => {
      active = false;
    };
  }, [isOpen, planMode, selectedModules, customDuration]);

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  const effectivePlan: BillingPlanItem | null =
    activePlans.find((p) => p.id === selectedPlanId) || activePlans[0] || null;
  const isRepeatingCurrent = Boolean(
    planMode === 'preset' &&
    effectivePlan &&
    currentSub?.planId &&
    effectivePlan.id === currentSub.planId,
  );
  const catalogModules = (modulesData?.modules ?? []).filter((m) => m.isActive);
  const discountTiers = modulesData?.durationDiscounts ?? [];

  let customQuote: CustomPlanQuoteResult | null = null;
  if (planMode === 'custom') {
    if (
      serverQuote &&
      normalizeEnabledModules(serverQuote.modules).join(',') === selectedModules.join(',') &&
      serverQuote.durationMonths === customDuration
    ) {
      customQuote = serverQuote;
    } else if (catalogModules.length > 0 && selectedModules.length > 0) {
      try {
        customQuote = calculateCustomPlanPricing({
          selectedModules,
          moduleRates: catalogModules,
          durationMonths: customDuration,
          discountPercent:
            discountTiers.find((d) => d.durationMonths === customDuration)?.discountPercent ?? 0,
        });
      } catch {
        customQuote = null;
      }
    }
  }

  const customName = `Custom (${selectedModules.map((m) => MODULE_METADATA[m]?.shortLabel ?? m).join(' + ')})`;
  const activeSummary =
    planMode === 'custom'
      ? customQuote
        ? { name: customName, priceInr: customQuote.totalPriceInr }
        : null
      : effectivePlan
        ? { name: effectivePlan.name, priceInr: effectivePlan.priceInr }
        : null;

  const isLoading = isLoadingSettings || isLoadingPlans;

  const handleConfirmRenewal = async () => {
    if (planMode === 'preset' && !effectivePlan) return;
    if (planMode === 'custom' && selectedModules.length === 0) return;

    setPaymentStatus('loading');
    setErrorMessage(null);

    try {
      const res =
        planMode === 'custom'
          ? await api.completeOnboardingPayment({
              modules: selectedModules,
              durationMonths: customDuration,
            })
          : await api.completeOnboardingPayment(effectivePlan!.id);
      if (res.accessToken) {
        setAccessToken(res.accessToken);
      }
      await refreshUser?.();
      if (restaurant?.id) {
        await queryClient.invalidateQueries({
          queryKey: ['restaurant-settings', restaurant.id],
        });
      }
      setPaymentStatus('success');
      toast.success(
        'Subscription Renewed',
        `Your ${res.subscription.planName} plan is now active and your grace warning has been cleared.`,
      );
      setTimeout(() => {
        onClose();
      }, 450);
    } catch (err) {
      setPaymentStatus('idle');
      const msg =
        err instanceof ApiError
          ? err.problem.detail || err.problem.title
          : 'Failed to complete renewal payment. Please try again.';
      setErrorMessage(msg);
      toast.error('Renewal Failed', msg);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="renew-subscription-dialog-title"
      className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-stone-900/60 dark:bg-black/75 backdrop-blur-sm animate-fade-in font-sans"
    >
      <FadeIn className="w-full max-w-xl">
        <div className="bg-white dark:bg-stone-900 rounded-2xl w-full border border-stone-200/90 dark:border-stone-800 shadow-2xl overflow-hidden">
          {/* Header — Clean Typography Without Heading Icons */}
          <div className="px-6 pt-6 pb-4 border-b border-stone-100 dark:border-stone-800 flex items-center justify-between gap-4">
            <div>
              <h3
                id="renew-subscription-dialog-title"
                className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight"
              >
                renew subscription
              </h3>
              {restaurant?.name && (
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                  {restaurant.name}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              disabled={paymentStatus === 'loading'}
              aria-label="Close renewal dialog"
              className="p-1.5 rounded-lg text-stone-400 dark:text-stone-500 hover:text-stone-800 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer shrink-0"
            >
              <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" strokeWidth={1.75} />
            </button>
          </div>

          <div className="p-6 space-y-4 max-h-[75dvh] overflow-y-auto">
            {isLoading ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2.5">
                <div className="w-6 h-6 border-2 border-stone-800 dark:border-stone-200 border-t-transparent rounded-full animate-spin" />
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  Loading subscription plans...
                </p>
              </div>
            ) : (
              <>
                {currentSub && !hasActiveCurrentPlan && (
                  <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-950/40 border border-amber-200/90 dark:border-amber-900/70 text-xs text-amber-900 dark:text-amber-200">
                    Your previous tier ({currentSub.planName}) is archived. Please choose an active
                    plan below to continue.
                  </div>
                )}

                <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-stone-100 dark:bg-stone-800/80 border border-stone-200/80 dark:border-stone-700">
                  <button
                    type="button"
                    onClick={() => setPlanMode('preset')}
                    className={`cursor-pointer px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      planMode === 'preset'
                        ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-2xs'
                        : 'text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
                    }`}
                  >
                    Preset Plans
                  </button>
                  <button
                    type="button"
                    onClick={() => setPlanMode('custom')}
                    className={`cursor-pointer px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      planMode === 'custom'
                        ? 'bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 shadow-2xs'
                        : 'text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
                    }`}
                  >
                    Build Custom Plan
                  </button>
                </div>

                {planMode === 'preset' ? (
                  activePlans.length > 0 ? (
                    <div
                      role="radiogroup"
                      aria-label="Subscription plans"
                      className="grid grid-cols-1 sm:grid-cols-2 gap-3"
                    >
                      {activePlans.map((plan) => {
                        const isCurrent = Boolean(
                          currentSub?.planId && currentSub.planId === plan.id,
                        );
                        const isSelected = effectivePlan?.id === plan.id;
                        const monthlyEq = Math.round(plan.priceInr / plan.durationMonths);

                        return (
                          <button
                            key={plan.id}
                            type="button"
                            role="radio"
                            aria-checked={isSelected}
                            onClick={() => setSelectedPlanId(plan.id)}
                            className={`relative text-left p-4 rounded-2xl border transition-all duration-150 flex flex-col justify-between gap-3 cursor-pointer ${
                              isSelected
                                ? 'bg-[#FAFAF9] dark:bg-stone-800 border-stone-900 dark:border-[#FFE862] ring-1 ring-stone-900 dark:ring-[#FFE862] shadow-xs'
                                : isCurrent
                                  ? 'bg-amber-50/40 dark:bg-amber-950/25 border-amber-300/90 dark:border-amber-700/70 hover:border-stone-400 dark:hover:border-stone-500'
                                  : 'bg-white dark:bg-stone-900 border-stone-200/90 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 hover:bg-stone-50/60 dark:hover:bg-stone-800/60'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="text-sm font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                                    {plan.name}
                                  </span>
                                  {isCurrent && (
                                    <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[#FFE862] text-stone-950 border border-amber-300/80">
                                      Current
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-stone-500 dark:text-stone-400 font-sans">
                                  ₹{monthlyEq}/month
                                </p>
                                <div className="flex flex-wrap gap-1 pt-0.5">
                                  {(plan.enabledModules && plan.enabledModules.length > 0
                                    ? plan.enabledModules
                                    : (['tipping', 'reviews'] as PlanModuleKey[])
                                  ).map((mod) => (
                                    <span
                                      key={mod}
                                      className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-700/70 text-stone-600 dark:text-stone-300 text-[10px] font-medium"
                                    >
                                      {MODULE_METADATA[mod]?.shortLabel ?? mod}
                                    </span>
                                  ))}
                                </div>
                              </div>

                              <div
                                className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${
                                  isSelected
                                    ? 'bg-stone-900 dark:bg-[#FFE862] border-stone-900 dark:border-[#FFE862] text-white dark:text-stone-950'
                                    : 'bg-white dark:bg-stone-900 border-stone-300 dark:border-stone-600'
                                }`}
                              >
                                {isSelected && (
                                  <HugeiconsIcon icon={Tick01Icon} className="w-2.5 h-2.5" />
                                )}
                              </div>
                            </div>

                            <div className="pt-2 border-t border-stone-100 dark:border-stone-700/70 flex items-baseline justify-between">
                              <span className="text-lg font-mono font-bold text-stone-900 dark:text-stone-100">
                                ₹{plan.priceInr}
                              </span>
                              <span className="text-[11px] text-stone-500 dark:text-stone-400">
                                {plan.durationMonths}{' '}
                                {plan.durationMonths === 1 ? 'month' : 'months'}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-700 text-xs text-stone-600 dark:text-stone-300 text-center">
                      No active billing plans are currently available. Please contact support.
                    </div>
                  )
                ) : (
                  <div className="space-y-3">
                    <div className="space-y-2">
                      {catalogModules.map((mod) => {
                        const checked = selectedModules.includes(mod.key);
                        return (
                          <label
                            key={mod.key}
                            className={`flex items-start justify-between gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                              checked
                                ? 'bg-stone-50 dark:bg-stone-800 border-stone-900 dark:border-[#FFE862]'
                                : 'bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-700'
                            }`}
                          >
                            <div className="flex items-start gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={checked && selectedModules.length === 1}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedModules((prev) =>
                                      normalizeEnabledModules([...prev, mod.key]),
                                    );
                                  } else if (selectedModules.length > 1) {
                                    setSelectedModules((prev) => prev.filter((k) => k !== mod.key));
                                  }
                                }}
                                className="mt-0.5 rounded border-stone-300 dark:border-stone-600 cursor-pointer"
                              />
                              <div>
                                <span className="block text-xs font-semibold text-stone-900 dark:text-stone-100">
                                  {mod.name}
                                </span>
                                <span className="block text-[11px] text-stone-500 dark:text-stone-400">
                                  {mod.description}
                                </span>
                              </div>
                            </div>
                            <span className="text-xs font-mono font-bold text-stone-900 dark:text-stone-100 shrink-0">
                              ₹{mod.monthlyPriceInr}/mo
                            </span>
                          </label>
                        );
                      })}
                    </div>

                    {discountTiers.length > 0 && (
                      <div className="grid grid-cols-4 gap-2">
                        {discountTiers.map((tier) => (
                          <button
                            key={tier.durationMonths}
                            type="button"
                            onClick={() => setCustomDuration(tier.durationMonths)}
                            className={`cursor-pointer p-2 rounded-xl border text-center transition-colors ${
                              customDuration === tier.durationMonths
                                ? 'border-stone-900 dark:border-[#FFE862] bg-stone-50 dark:bg-stone-800'
                                : 'border-stone-200 dark:border-stone-700'
                            }`}
                          >
                            <span className="block text-xs font-bold text-stone-900 dark:text-stone-100">
                              {tier.durationMonths}m
                            </span>
                            <span className="block text-[10px] text-stone-500 dark:text-stone-400">
                              {tier.discountPercent > 0 ? `-${tier.discountPercent}%` : 'Std'}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {errorMessage && (
                  <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
                    {errorMessage}
                  </div>
                )}
              </>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 py-3.5 bg-stone-50/70 dark:bg-stone-900/80 border-t border-stone-100 dark:border-stone-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-stone-600 dark:text-stone-400 flex-1 min-w-0 truncate">
              {activeSummary ? (
                <>
                  <span className="font-medium text-stone-800 dark:text-stone-200">
                    {activeSummary.name}
                  </span>
                  <span> • ₹{activeSummary.priceInr} via UPI</span>
                </>
              ) : (
                <span>Select a plan to continue</span>
              )}
            </div>
            <div className="flex items-center justify-end gap-2 shrink-0">
              <MotionButton
                variant="outline"
                size="sm"
                onClick={onClose}
                disabled={paymentStatus === 'loading'}
                className="h-8 px-3 whitespace-nowrap shrink-0"
              >
                Cancel
              </MotionButton>
              <StatefulButton
                variant="primary"
                size="sm"
                state={paymentStatus}
                disabled={isLoading || !activeSummary}
                loadingText="Processing..."
                successText="Renewed"
                onClick={handleConfirmRenewal}
                className="h-8 px-3.5 py-1.5 whitespace-nowrap shrink-0"
              >
                {activeSummary
                  ? isRepeatingCurrent
                    ? `Repeat & Renew • ₹${activeSummary.priceInr}`
                    : `Renew • ₹${activeSummary.priceInr}`
                  : 'Renew'}
              </StatefulButton>
            </div>
          </div>
        </div>
      </FadeIn>
    </div>,
    document.body,
  );
};
