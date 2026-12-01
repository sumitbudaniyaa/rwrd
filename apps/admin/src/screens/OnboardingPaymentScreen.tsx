import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  CheckmarkCircle02Icon,
  ArrowRight01Icon,
  Store01Icon,
  Tick01Icon,
  Logout01Icon,
  Wallet01Icon,
} from '@hugeicons/core-free-icons';
import { FadeIn, GlupLogo, SlideUp, useToast } from '@tiptable/ui';
import {
  MODULE_METADATA,
  calculateCustomPlanPricing,
  normalizeEnabledModules,
  type PlanModuleKey,
  type PlanDurationMonths,
  type ModuleCatalogItem,
  type DurationDiscountTier,
  type CustomPlanQuoteResult,
} from '@tiptable/shared';
import { StatefulButton, type ButtonState } from '../components/motion/button.js';
import { ThemeToggle } from '../components/motion/theme-toggle.js';
import { useAuth } from '../context/AuthContext.js';
import { api, setAccessToken, type BillingPlanItem, ApiError } from '../services/api.js';

const TAB_SPRING = {
  type: 'spring',
  stiffness: 340,
  damping: 30,
  mass: 0.8,
} as const;

export const OnboardingPaymentScreen: React.FC = () => {
  const navigate = useNavigate();
  const { user, restaurant, logout, refreshUser } = useAuth();
  const toast = useToast();

  const [plans, setPlans] = useState<BillingPlanItem[]>([]);
  const [selectedPlanId, setSelectedPlanId] = useState<string>('');
  const [isLoadingPlans, setIsLoadingPlans] = useState(true);
  const [plansLoadError, setPlansLoadError] = useState<string | null>(null);
  const [planMode, setPlanMode] = useState<'preset' | 'custom'>('preset');
  const [catalogModules, setCatalogModules] = useState<ModuleCatalogItem[]>([]);
  const [discountTiers, setDiscountTiers] = useState<
    Array<DurationDiscountTier & { isActive?: boolean }>
  >([]);
  const [selectedModules, setSelectedModules] = useState<PlanModuleKey[]>(['tipping', 'reviews']);
  const [customDuration, setCustomDuration] = useState<PlanDurationMonths>(1);
  const [serverQuote, setServerQuote] = useState<CustomPlanQuoteResult | null>(null);
  const [isQuotingCustom, setIsQuotingCustom] = useState(false);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [paymentStatus, setPaymentStatus] = useState<ButtonState>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const manualSelectionRef = useRef(false);

  const isReactivation = Boolean(
    !user?.hasActivePlan &&
    (user?.subscriptionStatus === 'past_due' ||
      user?.subscriptionStatus === 'cancelled' ||
      user?.lastPlanId),
  );

  const handleSelectPlan = (planId: string) => {
    manualSelectionRef.current = true;
    setSelectedPlanId(planId);
  };

  const loadPlans = React.useCallback(
    async (isMountedCheck?: () => boolean) => {
      setIsLoadingPlans(true);
      setPlansLoadError(null);
      try {
        const [plansResult, modulesResult] = await Promise.allSettled([
          api.getBillingPlans(),
          api.getBillingModules(),
        ]);
        if (isMountedCheck && !isMountedCheck()) return;

        if (modulesResult.status === 'fulfilled') {
          setCatalogModules(modulesResult.value.modules.filter((m) => m.isActive));
          setDiscountTiers(modulesResult.value.durationDiscounts);
        }

        if (plansResult.status === 'fulfilled') {
          const res = plansResult.value;
          if (res.plans && res.plans.length > 0) {
            setPlans(res.plans);
            if (!manualSelectionRef.current) {
              const lastChosenPlan = user?.lastPlanId
                ? res.plans.find((p) => p.id === user.lastPlanId)
                : undefined;
              const defaultPick =
                lastChosenPlan || res.plans.find((p) => p.durationMonths === 6) || res.plans[0];
              if (defaultPick) setSelectedPlanId(defaultPick.id);
            }
          } else {
            setPlans([]);
            setPlansLoadError('No active subscription plans are available right now.');
          }
        } else {
          setPlans([]);
          setPlansLoadError('Could not load subscription plans. Please retry.');
        }
      } catch {
        if (isMountedCheck && !isMountedCheck()) return;
        setPlans([]);
        setPlansLoadError('Could not load subscription plans. Please retry.');
      } finally {
        if (!isMountedCheck || isMountedCheck()) {
          setIsLoadingPlans(false);
        }
      }
    },
    [user?.lastPlanId],
  );

  // Fetch active SaaS tiers from backend
  useEffect(() => {
    let mounted = true;
    void loadPlans(() => mounted);
    return () => {
      mounted = false;
    };
  }, [loadPlans]);

  // Pre-select the last chosen plan once user metadata arrives if the user hasn't picked one yet
  useEffect(() => {
    if (!manualSelectionRef.current && user?.lastPlanId && plans.length > 0) {
      const matched = plans.find((p) => p.id === user.lastPlanId);
      if (matched) {
        setSelectedPlanId(matched.id);
      }
    }
  }, [plans, user?.lastPlanId]);

  // Sync initial custom selection from current user modules when available
  useEffect(() => {
    const existing = normalizeEnabledModules(user?.enabledModules ?? restaurant?.enabledModules);
    if (existing.length > 0) {
      setSelectedModules(existing);
    }
  }, [user?.enabledModules, restaurant?.enabledModules]);

  // Fetch authoritative server quote whenever custom builder selections change
  useEffect(() => {
    if (planMode !== 'custom' || selectedModules.length === 0) return;
    let active = true;
    setIsQuotingCustom(true);

    api
      .quoteCustomPlan(selectedModules, customDuration)
      .then((res) => {
        if (active) setServerQuote(res.quote);
      })
      .catch(() => {
        // Ignore transient network quote failure; local catalog estimate still prevents stale totals
      })
      .finally(() => {
        if (active) setIsQuotingCustom(false);
      });

    return () => {
      active = false;
    };
  }, [planMode, selectedModules, customDuration]);

  const activePlanList = plans;
  const currentPlan = activePlanList.find((p) => p.id === selectedPlanId) || activePlanList[0];

  const customPreviewQuote: CustomPlanQuoteResult | null = React.useMemo(() => {
    if (
      serverQuote &&
      normalizeEnabledModules(serverQuote.modules).join(',') === selectedModules.join(',') &&
      serverQuote.durationMonths === customDuration
    ) {
      return serverQuote;
    }
    if (catalogModules.length === 0 || selectedModules.length === 0) return null;
    const tier = discountTiers.find((d) => d.durationMonths === customDuration);
    try {
      return calculateCustomPlanPricing({
        selectedModules,
        moduleRates: catalogModules,
        durationMonths: customDuration,
        discountPercent: tier?.discountPercent ?? 0,
      });
    } catch {
      return null;
    }
  }, [serverQuote, catalogModules, discountTiers, selectedModules, customDuration]);

  const customPlanSummaryName = React.useMemo(() => {
    const names = selectedModules.map((m) => MODULE_METADATA[m]?.shortLabel ?? m);
    return `Custom (${names.join(' + ')})`;
  }, [selectedModules]);

  const activeSelection =
    planMode === 'custom'
      ? customPreviewQuote
        ? {
            name: customPlanSummaryName,
            priceInr: customPreviewQuote.totalPriceInr,
            durationMonths: customPreviewQuote.durationMonths,
          }
        : null
      : currentPlan
        ? {
            name: currentPlan.name,
            priceInr: currentPlan.priceInr,
            durationMonths: currentPlan.durationMonths,
          }
        : null;

  const handleToggleModule = (modKey: PlanModuleKey) => {
    setSelectedModules((prev) => {
      const exists = prev.includes(modKey);
      if (exists && prev.length === 1) return prev;
      return exists ? prev.filter((k) => k !== modKey) : normalizeEnabledModules([...prev, modKey]);
    });
  };

  const handleOpenPayment = () => {
    setErrorMessage(null);
    setIsModalOpen(true);
  };

  const handleConfirmPayment = async () => {
    if (planMode === 'preset' && !currentPlan) return;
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
          : await api.completeOnboardingPayment(currentPlan!.id);
      if (res.accessToken) {
        setAccessToken(res.accessToken);
      }
      await refreshUser?.();
      setPaymentStatus('success');
      toast.success(
        isReactivation ? 'Subscription Reactivated' : 'Subscription Activated',
        `Your ${res.subscription.planName} plan is now active! ${isReactivation ? 'Welcome back.' : 'Welcome aboard.'}`,
      );
      setTimeout(() => {
        setIsModalOpen(false);
        navigate('/', { replace: true });
      }, 700);
    } catch (err) {
      setPaymentStatus('idle');
      const msg =
        err instanceof ApiError
          ? err.problem.detail || err.problem.title
          : 'Failed to complete plan payment. Please try again.';
      setErrorMessage(msg);
      toast.error(isReactivation ? 'Reactivation Failed' : 'Activation Failed', msg);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAF9] dark:bg-stone-950 text-stone-900 dark:text-stone-100 font-sans flex flex-col justify-between selection:bg-[#FFE862]/40 transition-colors duration-200">
      {/* Top Bar */}
      <header className="w-full border-b border-stone-200/80 dark:border-stone-800 bg-white/80 dark:bg-stone-900/90 backdrop-blur-md px-6 py-3.5 flex items-center justify-between sticky top-0 z-40 transition-colors duration-200">
        <div className="flex items-center gap-3">
          <GlupLogo size="md" />
          <div className="h-4 w-px bg-stone-200 dark:bg-stone-800" />
          <span className="text-xs font-medium text-stone-500 dark:text-stone-400 tracking-tight">
            {isReactivation ? 'Subscription Reactivation' : 'Establishment Onboarding'}
          </span>
        </div>

        <div className="flex items-center gap-3">
          {restaurant?.name && (
            <div className="hidden sm:flex items-center gap-2 px-3 py-1 bg-stone-100 dark:bg-stone-800 rounded-full border border-stone-200/60 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200">
              <HugeiconsIcon
                icon={Store01Icon}
                className="w-3.5 h-3.5 text-stone-500 dark:text-stone-400"
              />
              <span>{restaurant.name}</span>
            </div>
          )}
          <ThemeToggle variant="circle-blur" start="top-right" />
          <button
            type="button"
            onClick={() => logout()}
            className="cursor-pointer flex items-center gap-1.5 px-3 py-1 text-xs font-medium text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-100 transition-colors"
          >
            <HugeiconsIcon icon={Logout01Icon} className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      {/* Main Content Area */}
      <main className="max-w-5xl mx-auto w-full px-4 sm:px-6 py-10 pb-28 flex-1 flex flex-col items-center">
        <FadeIn>
          <div className="text-center max-w-xl mx-auto">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-stone-900 dark:text-stone-100">
              {isReactivation ? 'reactivate your subscription' : 'activate your establishment'}
            </h1>
            {isReactivation && (
              <p className="mt-2.5 text-sm text-stone-600 dark:text-stone-400">
                Your subscription has ended. Reactivate a plan to restore your table QR codes and
                staff tipping.
              </p>
            )}
          </div>
        </FadeIn>

        {/* Plan Load Error Retry State */}
        {!isLoadingPlans && plansLoadError && (
          <div className="mt-8 w-full max-w-md rounded-2xl border border-rose-200 dark:border-rose-900 bg-rose-50/70 dark:bg-rose-950/40 p-5 text-center space-y-3">
            <p className="text-xs font-medium text-rose-800 dark:text-rose-300">{plansLoadError}</p>
            <button
              type="button"
              onClick={() => void loadPlans()}
              className="px-4 py-2 rounded-xl bg-stone-900 dark:bg-[#FFE862] hover:bg-black dark:hover:bg-[#F5DE53] text-white dark:text-stone-950 text-xs font-semibold transition-colors cursor-pointer"
            >
              Retry Loading Plans
            </button>
          </div>
        )}

        {/* Mode Switcher: Preset Bundles vs Build Custom Plan */}
        {!isLoadingPlans && (catalogModules.length > 0 || activePlanList.length > 0) && (
          <FadeIn delay={20}>
            <div className="mt-6 inline-flex items-center gap-1 p-1 rounded-xl bg-stone-100 dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800">
              <button
                type="button"
                onClick={() => setPlanMode('preset')}
                className={`cursor-pointer px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  planMode === 'preset'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-2xs'
                    : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                }`}
              >
                Preset Bundles
              </button>
              <button
                type="button"
                onClick={() => setPlanMode('custom')}
                className={`cursor-pointer px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  planMode === 'custom'
                    ? 'bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 shadow-2xs'
                    : 'text-stone-500 dark:text-stone-400 hover:text-stone-900 dark:hover:text-stone-200'
                }`}
              >
                Build Custom Plan
              </button>
            </div>
          </FadeIn>
        )}

        {/* beUI Segmented Tabs Selector (Preset Mode) */}
        {planMode === 'preset' && !isLoadingPlans && activePlanList.length > 0 && (
          <FadeIn delay={40}>
            <div className="flex items-center justify-center mt-7">
              <div
                role="tablist"
                aria-label="Subscription billing duration"
                className="inline-flex items-center p-1.5 bg-stone-100/90 dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xs max-w-full overflow-x-auto"
              >
                {activePlanList.map((plan) => {
                  const isSelected = selectedPlanId === plan.id;
                  const isYearly = plan.durationMonths === 12;
                  const isSemi = plan.durationMonths === 6;
                  const isLastChosen =
                    isReactivation && Boolean(user?.lastPlanId) && plan.id === user?.lastPlanId;

                  return (
                    <button
                      key={plan.id}
                      type="button"
                      role="tab"
                      aria-selected={isSelected}
                      onClick={() => handleSelectPlan(plan.id)}
                      className={`relative px-4 py-2 rounded-xl text-xs font-semibold transition-colors duration-150 cursor-pointer select-none outline-none focus:outline-none whitespace-nowrap ${
                        isSelected
                          ? 'text-stone-900 dark:text-stone-100'
                          : 'text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-200'
                      }`}
                    >
                      {isSelected && (
                        <motion.span
                          layoutId="beui-plan-tab-active-pill"
                          className="absolute inset-0 bg-white dark:bg-stone-800 rounded-xl shadow-xs border border-stone-200/60 dark:border-stone-700"
                          transition={TAB_SPRING}
                        />
                      )}
                      <span className="relative z-10 flex items-center gap-1.5">
                        <span>{plan.name}</span>
                        {isLastChosen && (
                          <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-md bg-[#FFE862] text-stone-900 border border-amber-300">
                            Last Chosen
                          </span>
                        )}
                        {!isReactivation && isSemi && (
                          <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-md bg-[#FFE862] text-stone-900 border border-amber-300">
                            Popular
                          </span>
                        )}
                        {isYearly && !isLastChosen && (
                          <span className="text-[10px] font-bold px-1.5 py-0.2 rounded-md bg-stone-900 dark:bg-white text-white dark:text-stone-900">
                            Save 15%
                          </span>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </FadeIn>
        )}

        {/* Custom Plan Builder View */}
        {planMode === 'custom' && !isLoadingPlans && (
          <div className="w-full max-w-4xl mt-8 space-y-6">
            <SlideUp delay={50}>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {catalogModules.map((mod) => {
                  const isChecked = selectedModules.includes(mod.key);
                  const meta = MODULE_METADATA[mod.key];
                  return (
                    <button
                      key={mod.key}
                      type="button"
                      onClick={() => handleToggleModule(mod.key)}
                      aria-pressed={isChecked}
                      className={`text-left p-5 rounded-2xl border transition-all duration-200 flex flex-col justify-between gap-4 cursor-pointer ${
                        isChecked
                          ? 'bg-white dark:bg-stone-900 border-stone-900 dark:border-[#FFE862] ring-2 ring-stone-900/10 dark:ring-[#FFE862]/20 shadow-md'
                          : 'bg-white/80 dark:bg-stone-900/70 border-stone-200 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700'
                      }`}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2 mb-3">
                          <span className="text-sm font-bold text-stone-900 dark:text-stone-100">
                            {mod.name}
                          </span>
                          <span
                            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                              isChecked
                                ? 'bg-stone-900 dark:bg-[#FFE862] border-stone-900 dark:border-[#FFE862] text-white dark:text-stone-950'
                                : 'border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-900'
                            }`}
                          >
                            {isChecked && <HugeiconsIcon icon={Tick01Icon} className="w-3 h-3" />}
                          </span>
                        </div>
                        <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
                          {mod.description}
                        </p>
                        <ul className="mt-3 pt-3 border-t border-stone-100 dark:border-stone-800 space-y-1.5">
                          {(mod.includedCapabilities.length > 0
                            ? mod.includedCapabilities
                            : (meta?.includedCapabilities ?? [])
                          ).map((cap) => (
                            <li
                              key={cap}
                              className="flex items-center gap-1.5 text-[11px] text-stone-600 dark:text-stone-300"
                            >
                              <HugeiconsIcon
                                icon={CheckmarkCircle02Icon}
                                className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0"
                              />
                              <span>{cap}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div className="pt-2 border-t border-stone-100 dark:border-stone-800 flex items-baseline justify-between">
                        <span className="text-xl font-extrabold font-mono text-stone-900 dark:text-stone-100">
                          ₹{mod.monthlyPriceInr}
                        </span>
                        <span className="text-[11px] text-stone-500 dark:text-stone-400 font-medium">
                          / month
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </SlideUp>

            {catalogModules.length === 0 && (
              <div className="p-6 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-center text-xs text-stone-500 dark:text-stone-400">
                Modular catalog is currently unavailable. Please switch to Preset Bundles or retry.
              </div>
            )}

            {discountTiers.length > 0 && (
              <SlideUp delay={90}>
                <div className="p-5 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                        Billing Commitment Term
                      </h3>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        Choose your billing cycle; longer terms unlock automatic platform discounts.
                      </p>
                    </div>
                    {isQuotingCustom && (
                      <span className="text-[11px] font-mono text-stone-400">
                        Verifying server rate...
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {discountTiers.map((tier) => {
                      const isDurSelected = customDuration === tier.durationMonths;
                      return (
                        <button
                          key={tier.durationMonths}
                          type="button"
                          onClick={() => setCustomDuration(tier.durationMonths)}
                          className={`cursor-pointer p-3 rounded-xl border text-left transition-all ${
                            isDurSelected
                              ? 'border-stone-900 dark:border-[#FFE862] bg-stone-50 dark:bg-stone-800'
                              : 'border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-stone-900 dark:text-stone-100">
                              {tier.durationMonths} {tier.durationMonths === 1 ? 'Month' : 'Months'}
                            </span>
                            {tier.discountPercent > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                                -{tier.discountPercent}%
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-stone-500 dark:text-stone-400 block mt-0.5">
                            {tier.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {customPreviewQuote && (
                    <div className="pt-3 border-t border-stone-100 dark:border-stone-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <span className="text-stone-600 dark:text-stone-300 font-medium">
                        {customPlanSummaryName} • ₹{customPreviewQuote.effectiveMonthlyInr}/mo
                        {customPreviewQuote.savingsInr > 0 && (
                          <span className="ml-2 text-emerald-600 dark:text-emerald-400 font-semibold">
                            (You save ₹{customPreviewQuote.savingsInr})
                          </span>
                        )}
                      </span>
                      <span className="text-base font-extrabold font-mono text-stone-900 dark:text-stone-100">
                        Total: ₹{customPreviewQuote.totalPriceInr} INR
                      </span>
                    </div>
                  )}
                </div>
              </SlideUp>
            )}
          </div>
        )}

        {/* Pricing Cards Grid */}
        <div className={planMode === 'preset' ? 'w-full mt-8' : 'hidden'}>
          {isLoadingPlans ? (
            <div className="flex justify-center py-12">
              <div className="w-6 h-6 border-2 border-stone-800 dark:border-stone-200 border-t-transparent rounded-full animate-spin" />
            </div>
          ) : (
            <SlideUp delay={100}>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                {activePlanList.map((plan) => {
                  const isSelected = selectedPlanId === plan.id;
                  const monthlyEquivalent = Math.round(plan.priceInr / plan.durationMonths);
                  const isYearly = plan.durationMonths === 12;
                  const isSemi = plan.durationMonths === 6;
                  const isLastChosen =
                    isReactivation && Boolean(user?.lastPlanId) && plan.id === user?.lastPlanId;

                  return (
                    <div
                      key={plan.id}
                      onClick={() => handleSelectPlan(plan.id)}
                      className={`relative flex flex-col justify-between p-6 sm:p-7 rounded-2xl border transition-all duration-300 ease-out cursor-pointer ${
                        isSelected
                          ? 'bg-white dark:bg-stone-900 border-stone-900 dark:border-[#FFE862] shadow-lg scale-[1.01]'
                          : 'bg-white/80 dark:bg-stone-900/70 border-stone-200 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 hover:bg-white dark:hover:bg-stone-900 shadow-2xs'
                      }`}
                    >
                      {/* beUI Smooth Active Card Highlight */}
                      <AnimatePresence>
                        {isSelected && (
                          <motion.div
                            initial={{ opacity: 0, scale: 0.98 }}
                            animate={{ opacity: 1, scale: 1 }}
                            exit={{ opacity: 0, scale: 0.98 }}
                            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                            className="absolute -inset-[2px] rounded-[18px] border-2 border-stone-900 dark:border-[#FFE862] ring-4 ring-stone-900/10 dark:ring-[#FFE862]/20 pointer-events-none z-10"
                          />
                        )}
                      </AnimatePresence>

                      {/* Badge if Last Chosen, Best Value, or Popular */}
                      {(isLastChosen || isYearly || (!isReactivation && isSemi)) && (
                        <div
                          className={`absolute -top-3 right-5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold tracking-tight shadow-2xs z-20 ${
                            isLastChosen
                              ? 'bg-[#FFE862] text-stone-900 border border-amber-300'
                              : isYearly
                                ? 'bg-stone-900 dark:bg-white text-white dark:text-stone-900'
                                : 'bg-[#FFE862] text-stone-900 border border-amber-300'
                          }`}
                        >
                          {isLastChosen
                            ? 'Last Chosen Plan'
                            : isYearly
                              ? 'Best Value (15% Off)'
                              : 'Popular (6 Mos)'}
                        </div>
                      )}

                      <div>
                        {/* Radio Selector & Plan Name */}
                        <div className="flex items-center justify-between mb-4">
                          <h3 className="text-base sm:text-lg font-bold text-stone-900 dark:text-stone-100">
                            {plan.name}
                          </h3>
                          <div
                            className={`w-5 h-5 rounded-full border flex items-center justify-center transition-all ${
                              isSelected
                                ? 'border-stone-900 dark:border-[#FFE862] bg-stone-900 dark:bg-[#FFE862] text-white dark:text-stone-950'
                                : 'border-stone-300 dark:border-stone-600 bg-white dark:bg-stone-900'
                            }`}
                          >
                            {isSelected && <HugeiconsIcon icon={Tick01Icon} className="w-3 h-3" />}
                          </div>
                        </div>

                        {/* Price */}
                        <div className="mb-5">
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-3xl sm:text-4xl font-extrabold font-mono tracking-tight text-stone-900 dark:text-stone-100">
                              ₹{plan.priceInr}
                            </span>
                            <span className="text-xs text-stone-500 dark:text-stone-400 font-medium">
                              total
                            </span>
                          </div>
                          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 font-medium">
                            ₹{monthlyEquivalent}/month billing
                          </p>
                          <div className="flex flex-wrap gap-1.5 mt-2.5">
                            {(plan.enabledModules && plan.enabledModules.length > 0
                              ? plan.enabledModules
                              : (['tipping', 'reviews'] as PlanModuleKey[])
                            ).map((mod) => (
                              <span
                                key={mod}
                                className="px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 text-[10px] font-semibold"
                              >
                                {MODULE_METADATA[mod]?.shortLabel ?? mod}
                              </span>
                            ))}
                          </div>
                        </div>

                        {/* Core Invariants Included */}
                        <div className="space-y-2.5 border-t border-stone-100 dark:border-stone-800 pt-4 text-xs text-stone-600 dark:text-stone-400">
                          <div className="flex items-center gap-2">
                            <HugeiconsIcon
                              icon={CheckmarkCircle02Icon}
                              className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                            />
                            <span>Unlimited tables & QRs</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <HugeiconsIcon
                              icon={CheckmarkCircle02Icon}
                              className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                            />
                            <span>Zero tip fund custody</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <HugeiconsIcon
                              icon={CheckmarkCircle02Icon}
                              className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                            />
                            <span>Staff shifts & VPA routing</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <HugeiconsIcon
                              icon={CheckmarkCircle02Icon}
                              className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0"
                            />
                            <span>48h plan grace window</span>
                          </div>
                        </div>
                      </div>

                      {/* Select Pill */}
                      <button
                        type="button"
                        className={`w-full mt-6 py-2.5 px-4 rounded-xl text-xs sm:text-sm font-semibold transition-all duration-200 cursor-pointer ${
                          isSelected
                            ? 'bg-stone-900 dark:bg-[#FFE862] text-white dark:text-stone-950 shadow-xs'
                            : 'bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-700'
                        }`}
                      >
                        <span>{isSelected ? 'Selected' : 'Choose Plan'}</span>
                      </button>
                    </div>
                  );
                })}
              </div>
            </SlideUp>
          )}
        </div>

        {/* Sticky Selected Plan Floating Bar */}
        {activeSelection && (
          <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 w-full max-w-lg px-4 pointer-events-none">
            <SlideUp delay={50}>
              <div className="pointer-events-auto px-5 py-3.5 sm:px-6 sm:py-3.5 rounded-2xl bg-stone-900/95 backdrop-blur-md border border-stone-800 shadow-2xl shadow-stone-950/40 flex flex-col sm:flex-row items-center justify-between gap-3 sm:gap-4 transition-all duration-300">
                <div className="text-center sm:text-left">
                  <p className="text-xs sm:text-sm font-semibold text-white">
                    {activeSelection.name} Plan Selected
                  </p>
                  <p className="text-[#FFE862] font-mono font-bold text-sm sm:text-base leading-tight mt-0.5">
                    ₹{activeSelection.priceInr} INR
                  </p>
                </div>

                <StatefulButton
                  state="idle"
                  onClick={handleOpenPayment}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#FFE862] hover:bg-[#FADC32] text-stone-900 text-xs font-bold shadow-sm flex items-center justify-center gap-2 shrink-0 transition-transform active:scale-[0.98] cursor-pointer"
                >
                  <span>Proceed to Pay</span>
                  <HugeiconsIcon icon={ArrowRight01Icon} className="w-3.5 h-3.5" />
                </StatefulButton>
              </div>
            </SlideUp>
          </div>
        )}
      </main>

      {/* Payment Simulation & Checkout Modal */}
      {isModalOpen &&
        activeSelection &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/50 dark:bg-black/75 backdrop-blur-xs animate-fade-in font-sans">
            <FadeIn>
              <div className="bg-white dark:bg-stone-900 rounded-2xl max-w-md w-full border border-stone-200/90 dark:border-stone-800 shadow-2xl p-6 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-stone-100 dark:border-stone-800">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-400 flex items-center justify-center">
                      <HugeiconsIcon icon={Wallet01Icon} className="w-4 h-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                        {isReactivation ? 'Reactivate Plan Payment' : 'Complete Plan Payment'}
                      </h3>
                      <p className="text-[11px] text-stone-500 dark:text-stone-400">
                        {activeSelection.name} Subscription Tier
                      </p>
                    </div>
                  </div>

                  <span className="text-base font-bold text-stone-900 dark:text-stone-100">
                    ₹{activeSelection.priceInr}
                  </span>
                </div>

                {errorMessage && (
                  <div className="p-2.5 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-xl text-xs text-rose-700 dark:text-rose-300">
                    {errorMessage}
                  </div>
                )}

                {/* Simulated Payment Gateway / UPI Interface */}
                <div className="p-4 bg-stone-50 dark:bg-stone-800/60 rounded-xl border border-stone-200/80 dark:border-stone-700 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-stone-500 dark:text-stone-400 font-medium">
                      Billed To
                    </span>
                    <span className="font-semibold text-stone-900 dark:text-stone-100">
                      {restaurant?.name || user?.fullName || 'Registered Admin'}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-stone-500 dark:text-stone-400 font-medium">
                      Payment Method
                    </span>
                    <span className="font-semibold text-stone-900 dark:text-stone-100 flex items-center gap-1">
                      <span>Standard UPI Deep Link</span>
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-xs">
                    <span className="text-stone-500 dark:text-stone-400 font-medium">
                      Active Duration
                    </span>
                    <span className="font-semibold text-stone-900 dark:text-stone-100">
                      {activeSelection.durationMonths} Month
                      {activeSelection.durationMonths > 1 ? 's' : ''} (+ 48h grace)
                    </span>
                  </div>

                  <div className="p-2 bg-white dark:bg-stone-900 rounded-lg border border-stone-200/60 dark:border-stone-700 text-[11px] text-stone-600 dark:text-stone-300 text-center">
                    Simulating instant UPI payment response. In production, this completes via
                    integrated checkout intent.
                  </div>
                </div>

                {/* Action Buttons */}
                <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                  <button
                    type="button"
                    onClick={() => setIsModalOpen(false)}
                    disabled={paymentStatus === 'loading'}
                    className="cursor-pointer disabled:cursor-not-allowed px-3.5 py-2 text-xs font-medium text-stone-700 dark:text-stone-200 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-xl hover:bg-stone-50 dark:hover:bg-stone-700 transition-colors"
                  >
                    Cancel
                  </button>

                  <StatefulButton
                    state={paymentStatus}
                    onClick={handleConfirmPayment}
                    className="px-4 py-2 text-xs font-semibold text-white dark:text-stone-950 bg-stone-900 hover:bg-black dark:bg-[#FFE862] dark:hover:bg-[#F5DE53] rounded-xl shadow-2xs transition-all"
                  >
                    {isReactivation ? 'Confirm & Reactivate' : 'Confirm & Activate'}
                  </StatefulButton>
                </div>
              </div>
            </FadeIn>
          </div>,
          document.body,
        )}
    </div>
  );
};
