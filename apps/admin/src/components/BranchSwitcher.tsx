import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  AddCircleIcon,
  ArrowDown01Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Store01Icon,
} from '@hugeicons/core-free-icons';
import { MODULE_METADATA, isOwnerAdminRole, type BranchOutletSummaryDTO } from '@tiptable/shared';
import { useToast } from '@tiptable/ui';
import { useAuth } from '../context/AuthContext.js';
import { api, ApiError } from '../services/api.js';
import { MotionButton } from './motion/button.js';

export const BranchSwitcher: React.FC = () => {
  const { user, restaurant, impersonation, switchBranch } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [menuOpen, setMenuOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [branchName, setBranchName] = useState('');
  const [groupName, setGroupName] = useState('');
  const [reviewUrl, setReviewUrl] = useState('');
  const [switchingToId, setSwitchingToId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const isImpersonated = Boolean(impersonation);
  const isOwnerAdmin = !user?.role || isOwnerAdminRole(user.role);

  const { data } = useQuery({
    queryKey: ['admin-branches', restaurant?.id, user?.id],
    queryFn: async () => {
      try {
        return await api.getBranches();
      } catch {
        return null;
      }
    },
    enabled: Boolean(restaurant?.id && user?.id && !isImpersonated),
    retry: false,
    staleTime: 60_000,
  });

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
    };
  }, [menuOpen]);

  const createBranchMutation = useMutation({
    mutationFn: () =>
      api.createBranchOutlet({
        name: branchName.trim(),
        ...(groupName.trim() ? { groupName: groupName.trim() } : {}),
        ...(reviewUrl.trim() ? { googleReviewUrl: reviewUrl.trim() } : {}),
        tipPresets: [20, 50, 100, 200],
        minTipInr: 10,
        maxTipInr: 5000,
      }),
    onSuccess: async (res) => {
      setCreateOpen(false);
      setMenuOpen(false);
      setBranchName('');
      setGroupName('');
      setReviewUrl('');
      await queryClient.invalidateQueries({ queryKey: ['admin-branches'] });
      toast.success(
        'Outlet Created',
        `${res.branch.name} added under ${res.group.name}. Activate its plan to launch.`,
      );
      if (switchBranch) {
        try {
          const switched = await switchBranch(res.branch.restaurantId);
          if (!switched.user.hasActivePlan) {
            navigate('/onboarding/payment');
          }
        } catch {
          // Stay on current branch if switch aborted
        }
      }
    },
    onError: (err) => {
      toast.error(
        'Outlet Creation Failed',
        err instanceof ApiError ? err.problem.detail : 'Unable to create branch outlet.',
      );
    },
  });

  if (!restaurant || isImpersonated) {
    return null;
  }

  const branches: BranchOutletSummaryDTO[] = data?.branches ?? [
    {
      restaurantId: restaurant.id,
      name: restaurant.name,
      slug: restaurant.slug,
      logoUrl: restaurant.logoUrl ?? null,
      adminLayout: restaurant.adminLayout ?? 'pill',
      isActive: true,
      isSuspended: false,
      subscriptionStatus: user?.subscriptionStatus || 'active',
      hasActivePlan: Boolean(user?.hasActivePlan),
      enabledModules: restaurant.enabledModules ?? user?.enabledModules ?? ['tipping', 'reviews'],
      role: isOwnerAdmin ? 'owner' : 'manager',
      isPrimaryHome: true,
      isCurrent: true,
    },
  ];

  const handleSelectBranch = async (branch: BranchOutletSummaryDTO) => {
    if (branch.isCurrent || !switchBranch || switchingToId) {
      setMenuOpen(false);
      return;
    }
    setSwitchingToId(branch.restaurantId);
    try {
      const res = await switchBranch(branch.restaurantId);
      setMenuOpen(false);
      if (!res.user.hasActivePlan) {
        navigate('/onboarding/payment');
      }
    } catch (err) {
      toast.error(
        'Outlet Switch Failed',
        err instanceof ApiError ? err.problem.detail : 'Unable to switch active outlet.',
      );
    } finally {
      setSwitchingToId(null);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={menuOpen}
        aria-label="Switch branch outlet"
        onClick={() => setMenuOpen((prev) => !prev)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-stone-200/90 dark:border-stone-700 bg-stone-50/90 dark:bg-stone-800/80 hover:bg-stone-100 dark:hover:bg-stone-800 text-xs font-semibold text-stone-800 dark:text-stone-100 transition-colors cursor-pointer max-w-[200px]"
      >
        <HugeiconsIcon icon={Store01Icon} className="w-3.5 h-3.5 shrink-0 text-stone-500" />
        <span className="truncate">{restaurant.name}</span>
        <HugeiconsIcon
          icon={ArrowDown01Icon}
          className={`w-3.5 h-3.5 shrink-0 text-stone-400 transition-transform ${menuOpen ? 'rotate-180' : ''}`}
        />
      </button>

      {menuOpen && (
        <div
          role="listbox"
          aria-label="Hospitality group outlets"
          className="absolute left-0 mt-2 w-72 rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-900 shadow-xl p-2 space-y-1.5 z-50"
        >
          <div className="px-2.5 py-1.5 border-b border-stone-100 dark:border-stone-800 flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-stone-400 dark:text-stone-500">
                {data?.group?.name || 'Active Outlet'}
              </p>
              <p className="text-[11px] text-stone-500 dark:text-stone-400">
                {branches.length} {branches.length === 1 ? 'outlet linked' : 'outlets in group'}
              </p>
            </div>
          </div>

          <div className="max-h-64 overflow-y-auto space-y-1">
            {branches.map((branch) => (
              <button
                key={branch.restaurantId}
                type="button"
                role="option"
                aria-selected={branch.isCurrent}
                disabled={switchingToId === branch.restaurantId}
                onClick={() => void handleSelectBranch(branch)}
                className={`w-full text-left p-2.5 rounded-xl border transition-colors cursor-pointer flex items-start justify-between gap-2 ${
                  branch.isCurrent
                    ? 'border-stone-900 bg-stone-900/5 dark:border-[#FFE862]/60 dark:bg-[#FFE862]/10'
                    : 'border-transparent hover:bg-stone-50 dark:hover:bg-stone-800/70'
                }`}
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                      {branch.name}
                    </span>
                    {!branch.hasActivePlan && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/50 text-amber-800 dark:text-amber-200 text-[9px] font-bold uppercase">
                        Unpaid
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {branch.enabledModules.map((mod) => (
                      <span
                        key={mod}
                        className="px-1.5 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-[9px] font-semibold text-stone-600 dark:text-stone-300"
                      >
                        {MODULE_METADATA[mod].shortLabel}
                      </span>
                    ))}
                  </div>
                </div>

                {branch.isCurrent && (
                  <HugeiconsIcon
                    icon={CheckmarkCircle02Icon}
                    className="w-4 h-4 shrink-0 text-emerald-600 dark:text-[#FFE862] mt-0.5"
                  />
                )}
              </button>
            ))}
          </div>

          {isOwnerAdmin && (
            <div className="pt-1 border-t border-stone-100 dark:border-stone-800">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setCreateOpen(true);
                }}
                className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-stone-900 dark:bg-[#FFE862] text-white dark:text-stone-950 text-xs font-semibold hover:bg-stone-800 dark:hover:bg-[#F5DE53] transition-colors cursor-pointer"
              >
                <HugeiconsIcon icon={AddCircleIcon} className="w-3.5 h-3.5" />
                <span>Add Branch Outlet</span>
              </button>
            </div>
          )}
        </div>
      )}

      {createOpen && (
        <div
          className="fixed inset-0 z-[210] flex items-center justify-center bg-stone-950/55 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Add new branch outlet"
        >
          <div className="w-full max-w-md rounded-2xl border border-stone-200 dark:border-stone-800 bg-white dark:bg-stone-950 p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                  Add Branch Outlet
                </h2>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  Provisions a fresh isolated outlet under your group with its own independent
                  subscription and PostgreSQL RLS boundary.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close add outlet dialog"
                className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100 dark:hover:bg-stone-800"
              >
                <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (branchName.trim().length < 2) return;
                createBranchMutation.mutate();
              }}
              className="space-y-3"
            >
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                  Outlet Name
                </span>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={branchName}
                  onChange={(e) => setBranchName(e.target.value)}
                  placeholder="e.g. Bombay Canteen — Bandra"
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 text-xs text-stone-900 dark:text-stone-100"
                />
              </label>

              {!data?.group && (
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                    Hospitality Group Name
                  </span>
                  <input
                    type="text"
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder={`Default: ${restaurant.name} Group`}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 text-xs text-stone-900 dark:text-stone-100"
                  />
                </label>
              )}

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-stone-700 dark:text-stone-300">
                  Google Review URL (optional)
                </span>
                <input
                  type="url"
                  value={reviewUrl}
                  onChange={(e) => setReviewUrl(e.target.value)}
                  placeholder="https://g.page/r/..."
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-stone-50 dark:bg-stone-900 text-xs text-stone-900 dark:text-stone-100"
                />
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <MotionButton
                  variant="outline"
                  size="sm"
                  type="button"
                  onClick={() => setCreateOpen(false)}
                >
                  Cancel
                </MotionButton>
                <MotionButton
                  variant="primary"
                  size="sm"
                  type="submit"
                  disabled={branchName.trim().length < 2}
                  isLoading={createBranchMutation.isPending}
                >
                  Create Outlet
                </MotionButton>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
