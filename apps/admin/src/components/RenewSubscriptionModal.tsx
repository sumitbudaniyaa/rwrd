import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon, Tick01Icon } from '@hugeicons/core-free-icons';
import { FadeIn, useToast } from '@tiptable/ui';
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

    if (currentSub?.planId && activePlans.some((plan) => plan.id === currentSub.planId)) {
      setSelectedPlanId(currentSub.planId);
    } else if (activePlans.length > 0) {
      setSelectedPlanId((prev) =>
        activePlans.some((p) => p.id === prev) ? prev : activePlans[0]!.id,
      );
    }
  }, [isOpen, currentSub?.planId, activePlans]);

  if (!isOpen || typeof document === 'undefined') {
    return null;
  }

  const effectivePlan: BillingPlanItem | null =
    activePlans.find((p) => p.id === selectedPlanId) || activePlans[0] || null;
  const isRepeatingCurrent = Boolean(
    effectivePlan && currentSub?.planId && effectivePlan.id === currentSub.planId,
  );
  const isLoading = isLoadingSettings || isLoadingPlans;

  const handleConfirmRenewal = async () => {
    if (!effectivePlan) return;
    setPaymentStatus('loading');
    setErrorMessage(null);

    try {
      const res = await api.completeOnboardingPayment(effectivePlan.id);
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
        `Your ${effectivePlan.name} plan is now active and your grace warning has been cleared.`,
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

                {activePlans.length > 0 ? (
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
                              {plan.durationMonths} {plan.durationMonths === 1 ? 'month' : 'months'}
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
              {effectivePlan ? (
                <>
                  <span className="font-medium text-stone-800 dark:text-stone-200">
                    {effectivePlan.name}
                  </span>
                  <span> • ₹{effectivePlan.priceInr} via UPI</span>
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
                disabled={isLoading || !effectivePlan}
                loadingText="Processing..."
                successText="Renewed"
                onClick={handleConfirmRenewal}
                className="h-8 px-3.5 py-1.5 whitespace-nowrap shrink-0"
              >
                {effectivePlan
                  ? isRepeatingCurrent
                    ? `Repeat & Renew • ₹${effectivePlan.priceInr}`
                    : `Renew • ₹${effectivePlan.priceInr}`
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
