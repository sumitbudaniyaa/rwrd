import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Add01Icon,
  Award01Icon,
  CheckmarkCircle02Icon,
  Delete02Icon,
  Edit02Icon,
  FavouriteIcon,
  GiftIcon,
  Shield01Icon,
  SparklesIcon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons';
import {
  formatPaiseInr,
  LOYALTY_REWARD_TYPES,
  paiseToRupees,
  rupeesToPaise,
  type CreateLoyaltyRewardInput,
  type LoyaltyRewardDTO,
  type LoyaltyRewardType,
} from '@tiptable/shared';
import { Badge, SlideUp, StaggerList, useToast } from '@tiptable/ui';
import { ModuleLockedCard } from '../components/ModuleLockedCard.js';
import { MotionButton } from '../components/motion/button.js';
import { Input } from '../components/motion/input.js';
import { useAuth } from '../context/AuthContext.js';
import { resolveAdminModules } from '../lib/modules.js';
import { api } from '../services/api.js';

function formatRewardSummary(reward: LoyaltyRewardDTO): string {
  if (reward.rewardType === 'fixed_discount' && reward.discountPaise) {
    return `${formatPaiseInr(reward.discountPaise)} instant discount`;
  }
  if (reward.rewardType === 'percent_discount' && reward.discountPercent) {
    const cap =
      reward.maxDiscountPaise && reward.maxDiscountPaise > 0
        ? ` (max ${formatPaiseInr(reward.maxDiscountPaise)})`
        : '';
    return `${reward.discountPercent}% off food subtotal${cap}`;
  }
  if (reward.rewardType === 'free_item') {
    return `Free ${reward.freeMenuItemName ?? 'selected menu dish'}`;
  }
  return `${reward.pointsCost} points`;
}

export const LoyaltyManagementScreen: React.FC = () => {
  const { user, restaurant } = useAuth();
  const { orderingAllowed } = resolveAdminModules({
    restaurantModules: restaurant?.enabledModules,
    userModules: user?.enabledModules,
  });
  const queryClient = useQueryClient();
  const toast = useToast();

  // Program Settings State
  const [isEnabled, setIsEnabled] = useState(false);
  const [pointsPer100Inr, setPointsPer100Inr] = useState('10');
  const [welcomeBonusPoints, setWelcomeBonusPoints] = useState('50');
  const [pointExpiryDays, setPointExpiryDays] = useState('');

  // Reward Editor State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingRewardId, setEditingRewardId] = useState<string | null>(null);
  const [rewardTitle, setRewardTitle] = useState('');
  const [rewardDescription, setRewardDescription] = useState('');
  const [rewardType, setRewardType] = useState<LoyaltyRewardType>('fixed_discount');
  const [pointsCost, setPointsCost] = useState('100');
  const [discountInr, setDiscountInr] = useState('100');
  const [discountPercent, setDiscountPercent] = useState('15');
  const [maxDiscountInr, setMaxDiscountInr] = useState('');
  const [freeMenuItemId, setFreeMenuItemId] = useState('');
  const [minOrderInr, setMinOrderInr] = useState('0');
  const [rewardActive, setRewardActive] = useState(true);

  const loyaltyQuery = useQuery({
    queryKey: ['admin-loyalty', restaurant?.id],
    queryFn: () => {
      if (!restaurant?.id) throw new Error('Restaurant not selected');
      return api.getLoyaltyOverview(restaurant.id);
    },
    enabled: Boolean(restaurant?.id && orderingAllowed),
  });

  const menuQuery = useQuery({
    queryKey: ['admin-menu-loyalty-picker', restaurant?.id],
    queryFn: () => {
      if (!restaurant?.id) throw new Error('Restaurant not selected');
      return api.getMenuCatalog(restaurant.id);
    },
    enabled: Boolean(restaurant?.id && orderingAllowed),
  });

  useEffect(() => {
    const prog = loyaltyQuery.data?.program;
    if (!prog) return;
    setIsEnabled(prog.isEnabled);
    setPointsPer100Inr(String(prog.pointsPer100Inr));
    setWelcomeBonusPoints(String(prog.welcomeBonusPoints));
    setPointExpiryDays(prog.pointExpiryDays ? String(prog.pointExpiryDays) : '');
  }, [loyaltyQuery.data?.program]);

  const updateProgramMutation = useMutation({
    mutationFn: () => {
      if (!restaurant?.id) throw new Error('Restaurant not selected');
      const expiryParsed = pointExpiryDays.trim() ? Number(pointExpiryDays.trim()) : null;
      return api.updateLoyaltyProgram(restaurant.id, {
        isEnabled,
        pointsPer100Inr: Math.max(0, Math.round(Number(pointsPer100Inr) || 0)),
        welcomeBonusPoints: Math.max(0, Math.round(Number(welcomeBonusPoints) || 0)),
        pointExpiryDays:
          expiryParsed && Number.isFinite(expiryParsed) ? Math.round(expiryParsed) : null,
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-loyalty', restaurant?.id] });
      toast.success(
        'Loyalty settings saved',
        isEnabled ? 'Diners can now opt in via DPDP-consented OTP.' : 'Loyalty program paused.',
      );
    },
    onError: (err) => {
      toast.error(
        'Failed to update loyalty program',
        err instanceof Error ? err.message : undefined,
      );
    },
  });

  const resetRewardForm = () => {
    setEditingRewardId(null);
    setRewardTitle('');
    setRewardDescription('');
    setRewardType('fixed_discount');
    setPointsCost('100');
    setDiscountInr('100');
    setDiscountPercent('15');
    setMaxDiscountInr('');
    setFreeMenuItemId('');
    setMinOrderInr('0');
    setRewardActive(true);
    setIsFormOpen(false);
  };

  const openEditReward = (reward: LoyaltyRewardDTO) => {
    setEditingRewardId(reward.id);
    setRewardTitle(reward.title);
    setRewardDescription(reward.description ?? '');
    setRewardType(reward.rewardType);
    setPointsCost(String(reward.pointsCost));
    setDiscountInr(reward.discountPaise ? String(paiseToRupees(reward.discountPaise)) : '100');
    setDiscountPercent(reward.discountPercent ? String(reward.discountPercent) : '15');
    setMaxDiscountInr(
      reward.maxDiscountPaise ? String(paiseToRupees(reward.maxDiscountPaise)) : '',
    );
    setFreeMenuItemId(reward.freeMenuItemId ?? '');
    setMinOrderInr(String(paiseToRupees(reward.minOrderPaise)));
    setRewardActive(reward.isActive);
    setIsFormOpen(true);
  };

  const saveRewardMutation = useMutation({
    mutationFn: () => {
      if (!restaurant?.id) throw new Error('Restaurant not selected');
      const payload: CreateLoyaltyRewardInput = {
        title: rewardTitle.trim(),
        description: rewardDescription.trim() ? rewardDescription.trim() : null,
        rewardType,
        pointsCost: Math.max(1, Math.round(Number(pointsCost) || 100)),
        discountPaise:
          rewardType === 'fixed_discount' ? rupeesToPaise(Number(discountInr) || 0) : null,
        discountPercent:
          rewardType === 'percent_discount' ? Math.round(Number(discountPercent) || 10) : null,
        maxDiscountPaise:
          rewardType === 'percent_discount' && maxDiscountInr.trim()
            ? rupeesToPaise(Number(maxDiscountInr) || 0)
            : null,
        freeMenuItemId: rewardType === 'free_item' && freeMenuItemId ? freeMenuItemId : null,
        minOrderPaise: rupeesToPaise(Number(minOrderInr) || 0),
        isActive: rewardActive,
        sortOrder: 0,
      };

      if (editingRewardId) {
        return api.updateLoyaltyReward(restaurant.id, editingRewardId, payload);
      }
      return api.createLoyaltyReward(restaurant.id, payload);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-loyalty', restaurant?.id] });
      toast.success(
        editingRewardId ? 'Reward perk updated' : 'Reward perk created',
        rewardTitle.trim(),
      );
      resetRewardForm();
    },
    onError: (err) => {
      toast.error('Could not save loyalty perk', err instanceof Error ? err.message : undefined);
    },
  });

  const toggleRewardActiveMutation = useMutation({
    mutationFn: (reward: LoyaltyRewardDTO) => {
      if (!restaurant?.id) throw new Error('Restaurant not selected');
      return api.updateLoyaltyReward(restaurant.id, reward.id, { isActive: !reward.isActive });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-loyalty', restaurant?.id] });
    },
  });

  const deleteRewardMutation = useMutation({
    mutationFn: (rewardId: string) => {
      if (!restaurant?.id) throw new Error('Restaurant not selected');
      return api.deleteLoyaltyReward(restaurant.id, rewardId);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-loyalty', restaurant?.id] });
      toast.success('Reward perk deleted');
    },
    onError: (err) => {
      toast.error('Failed to delete reward', err instanceof Error ? err.message : undefined);
    },
  });

  if (!orderingAllowed) {
    return (
      <div className="space-y-6 max-w-4xl mx-auto">
        <ModuleLockedCard moduleKey="ordering" />
      </div>
    );
  }

  const summary = loyaltyQuery.data?.summary;
  const rewards = loyaltyQuery.data?.rewards ?? [];
  const menuItems = menuQuery.data?.items ?? [];

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* Header */}
      <SlideUp>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
          <div>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif tracking-tight text-stone-900 dark:text-stone-100 font-normal leading-[1.08] text-left">
              diner loyalty & perks
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm text-stone-500 dark:text-stone-400 font-sans tracking-tight">
              Configure opt-in points accrual, repeat-diner rewards, and DPDP Act 2023 privacy
              rules.
            </p>
          </div>
          <MotionButton
            type="button"
            variant="primary"
            size="sm"
            onClick={() => {
              resetRewardForm();
              setIsFormOpen(true);
            }}
            className="shrink-0"
          >
            <HugeiconsIcon icon={Add01Icon} className="w-4 h-4" strokeWidth={1.6} />
            <span>New Loyalty Perk</span>
          </MotionButton>
        </div>
      </SlideUp>

      {/* Anonymized Loyalty KPI Summary */}
      <StaggerList className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 p-5 shadow-2xs flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Enrolled Diners
            </span>
            <div className="w-8 h-8 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300">
              <HugeiconsIcon icon={UserGroupIcon} className="w-4 h-4" strokeWidth={1.5} />
            </div>
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-4">
            <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100">
              {(summary?.enrolledDinersCount ?? 0).toLocaleString('en-IN')}
            </span>
            <Badge variant="neutral">OTP Opt-in</Badge>
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 p-5 shadow-2xs flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Points Outstanding
            </span>
            <div className="w-8 h-8 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300">
              <HugeiconsIcon icon={Award01Icon} className="w-4 h-4" strokeWidth={1.5} />
            </div>
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-4">
            <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100">
              {(summary?.totalPointsOutstanding ?? 0).toLocaleString('en-IN')}
            </span>
            <Badge variant="success">
              {(summary?.totalPointsIssued ?? 0).toLocaleString('en-IN')} issued
            </Badge>
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 p-5 shadow-2xs flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Points Redeemed
            </span>
            <div className="w-8 h-8 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300">
              <HugeiconsIcon icon={GiftIcon} className="w-4 h-4" strokeWidth={1.5} />
            </div>
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-4">
            <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100">
              {(summary?.totalPointsRedeemed ?? 0).toLocaleString('en-IN')}
            </span>
            <Badge variant="warning">{summary?.redemptionsCount ?? 0} redemptions</Badge>
          </div>
        </div>

        <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 p-5 shadow-2xs flex flex-col justify-between min-h-[120px]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
              Saved Dish Favorites
            </span>
            <div className="w-8 h-8 rounded-xl bg-stone-50 dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700 flex items-center justify-center text-stone-600 dark:text-stone-300">
              <HugeiconsIcon icon={FavouriteIcon} className="w-4 h-4" strokeWidth={1.5} />
            </div>
          </div>
          <div className="flex items-baseline justify-between gap-2 mt-4">
            <span className="text-3xl font-semibold text-stone-900 dark:text-stone-100">
              {(summary?.totalFavoritesCount ?? 0).toLocaleString('en-IN')}
            </span>
            <Badge variant="neutral">Verified Sync</Badge>
          </div>
        </div>
      </StaggerList>

      {/* Program Rules Card */}
      <SlideUp delay={80}>
        <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 shadow-2xs p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-stone-100 dark:border-stone-800 pb-4">
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                loyalty rules & DPDP consent policy
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Points award automatically upon food order settlement and clamp cleanly on refunds.
              </p>
            </div>
            <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
              <input
                type="checkbox"
                aria-label="Enable Diner Loyalty Program"
                checked={isEnabled}
                onChange={(e) => setIsEnabled(e.target.checked)}
                className="w-4 h-4 rounded border-stone-300 text-stone-900 focus:ring-stone-900"
              />
              <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                {isEnabled ? 'Loyalty Enabled' : 'Loyalty Paused'}
              </span>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <Input
              label="Points per ₹100 Spent"
              id="loyalty-points-per-100"
              type="number"
              value={pointsPer100Inr}
              onChange={setPointsPer100Inr}
            />
            <Input
              label="Welcome Bonus Points"
              id="loyalty-welcome-bonus"
              type="number"
              value={welcomeBonusPoints}
              onChange={setWelcomeBonusPoints}
            />
            <Input
              label="Expiry Window (Days, optional)"
              id="loyalty-expiry-days"
              type="number"
              placeholder="Never expires"
              value={pointExpiryDays}
              onChange={setPointExpiryDays}
            />
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
            <div className="flex items-start gap-2 text-xs text-stone-500 dark:text-stone-400">
              <HugeiconsIcon
                icon={Shield01Icon}
                className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                strokeWidth={1.5}
              />
              <span>
                Phone numbers are AES-256-GCM encrypted per venue with DPDP Act 2023 consent logging
                and diner self-service erasure.
              </span>
            </div>

            <MotionButton
              type="button"
              variant="primary"
              size="sm"
              disabled={updateProgramMutation.isPending}
              onClick={() => updateProgramMutation.mutate()}
            >
              <HugeiconsIcon icon={CheckmarkCircle02Icon} className="w-4 h-4" strokeWidth={1.5} />
              <span>
                {updateProgramMutation.isPending ? 'Saving Rules...' : 'Save Loyalty Settings'}
              </span>
            </MotionButton>
          </div>
        </div>
      </SlideUp>

      {/* Reward Editor Drawer/Card */}
      {isFormOpen && (
        <SlideUp delay={90}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              saveRewardMutation.mutate();
            }}
            className="rounded-2xl border border-stone-300 dark:border-stone-700 bg-white dark:bg-stone-900 p-6 shadow-xs space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                {editingRewardId ? 'Edit Loyalty Perk' : 'Create Loyalty Perk'}
              </h3>
              <button
                type="button"
                onClick={resetRewardForm}
                className="text-xs text-stone-500 hover:text-stone-900 dark:hover:text-stone-100 cursor-pointer"
              >
                Cancel
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <Input
                label="Perk Title"
                id="reward-title-input"
                required
                placeholder="e.g. ₹100 Off Next Order"
                value={rewardTitle}
                onChange={setRewardTitle}
              />
              <Input
                label="Points Required"
                id="reward-points-cost"
                type="number"
                required
                value={pointsCost}
                onChange={setPointsCost}
              />
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label
                  htmlFor="reward-type-select"
                  className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5"
                >
                  Reward Type
                </label>
                <select
                  id="reward-type-select"
                  value={rewardType}
                  onChange={(e) => setRewardType(e.target.value as LoyaltyRewardType)}
                  className="w-full px-3 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-xs text-stone-900 dark:text-stone-100"
                >
                  {LOYALTY_REWARD_TYPES.map((rt) => (
                    <option key={rt} value={rt}>
                      {rt === 'fixed_discount'
                        ? 'Flat Discount (₹)'
                        : rt === 'percent_discount'
                          ? 'Percentage Discount (%)'
                          : 'Free Dish'}
                    </option>
                  ))}
                </select>
              </div>

              {rewardType === 'fixed_discount' && (
                <Input
                  label="Discount Amount (₹)"
                  id="reward-discount-inr"
                  type="number"
                  required
                  value={discountInr}
                  onChange={setDiscountInr}
                />
              )}

              {rewardType === 'percent_discount' && (
                <>
                  <Input
                    label="Discount (%)"
                    id="reward-discount-pct"
                    type="number"
                    required
                    value={discountPercent}
                    onChange={setDiscountPercent}
                  />
                  <Input
                    label="Max Cap (₹, optional)"
                    id="reward-max-discount-inr"
                    type="number"
                    placeholder="No cap"
                    value={maxDiscountInr}
                    onChange={setMaxDiscountInr}
                  />
                </>
              )}

              {rewardType === 'free_item' && (
                <div>
                  <label
                    htmlFor="reward-free-item-select"
                    className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5"
                  >
                    Free Menu Dish
                  </label>
                  <select
                    id="reward-free-item-select"
                    required
                    value={freeMenuItemId}
                    onChange={(e) => setFreeMenuItemId(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-xs text-stone-900 dark:text-stone-100"
                  >
                    <option value="">Select dish...</option>
                    {menuItems.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({formatPaiseInr(m.basePricePaise)})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <Input
                label="Min Food Subtotal (₹)"
                id="reward-min-order-inr"
                type="number"
                value={minOrderInr}
                onChange={setMinOrderInr}
              />
            </div>

            <Input
              label="Description (optional)"
              id="reward-description-input"
              placeholder="Short terms shown to repeat diners at checkout"
              value={rewardDescription}
              onChange={setRewardDescription}
            />

            <div className="flex items-center justify-between pt-2">
              <label className="inline-flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rewardActive}
                  onChange={(e) => setRewardActive(e.target.checked)}
                />
                <span>Active for diner redemption</span>
              </label>

              <MotionButton
                type="submit"
                variant="primary"
                size="sm"
                disabled={saveRewardMutation.isPending}
              >
                <HugeiconsIcon icon={SparklesIcon} className="w-4 h-4" strokeWidth={1.5} />
                <span>
                  {saveRewardMutation.isPending
                    ? 'Saving...'
                    : editingRewardId
                      ? 'Update Perk'
                      : 'Create Perk'}
                </span>
              </MotionButton>
            </div>
          </form>
        </SlideUp>
      )}

      {/* Configured Rewards Table */}
      <SlideUp delay={120}>
        <div className="rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 shadow-2xs overflow-hidden">
          <div className="p-6 border-b border-stone-100 dark:border-stone-800 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                redeemable loyalty rewards
              </h2>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                Perks diners can redeem using points during table checkout.
              </p>
            </div>
            <Badge variant="neutral">{rewards.length} configured</Badge>
          </div>

          {rewards.length === 0 ? (
            <div className="p-10 text-center text-xs text-stone-400 dark:text-stone-500">
              No loyalty perks configured yet. Click &ldquo;New Loyalty Perk&rdquo; to reward repeat
              guests.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-stone-50/60 dark:bg-stone-800/80 text-stone-500 dark:text-stone-400 border-b border-stone-100 dark:border-stone-800 font-semibold uppercase tracking-wider text-[10px]">
                  <tr>
                    <th className="py-3.5 px-6">Perk</th>
                    <th className="py-3.5 px-6">Benefit</th>
                    <th className="py-3.5 px-6 text-right">Points Cost</th>
                    <th className="py-3.5 px-6">Status</th>
                    <th className="py-3.5 px-6 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                  {rewards.map((reward) => (
                    <tr
                      key={reward.id}
                      className="hover:bg-stone-50/60 dark:hover:bg-stone-800/40 transition-colors"
                    >
                      <td className="py-3.5 px-6">
                        <p className="font-semibold text-stone-900 dark:text-stone-100">
                          {reward.title}
                        </p>
                        {reward.description && (
                          <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                            {reward.description}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-6 text-stone-700 dark:text-stone-300">
                        <p>{formatRewardSummary(reward)}</p>
                        {reward.minOrderPaise > 0 && (
                          <p className="text-[11px] text-stone-400 mt-0.5">
                            Min order {formatPaiseInr(reward.minOrderPaise)}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-6 text-right font-semibold text-stone-900 dark:text-stone-100">
                        {reward.pointsCost.toLocaleString('en-IN')} pts
                      </td>
                      <td className="py-3.5 px-6">
                        <button
                          type="button"
                          onClick={() => toggleRewardActiveMutation.mutate(reward)}
                          className="cursor-pointer"
                        >
                          <Badge variant={reward.isActive ? 'success' : 'neutral'}>
                            {reward.isActive ? 'Active' : 'Paused'}
                          </Badge>
                        </button>
                      </td>
                      <td className="py-3.5 px-6 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            aria-label={`Edit ${reward.title}`}
                            onClick={() => openEditReward(reward)}
                            className="p-1.5 rounded-lg border border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 cursor-pointer"
                          >
                            <HugeiconsIcon
                              icon={Edit02Icon}
                              className="w-3.5 h-3.5"
                              strokeWidth={1.5}
                            />
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${reward.title}`}
                            onClick={() => deleteRewardMutation.mutate(reward.id)}
                            className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                          >
                            <HugeiconsIcon
                              icon={Delete02Icon}
                              className="w-3.5 h-3.5"
                              strokeWidth={1.5}
                            />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </SlideUp>
    </div>
  );
};
