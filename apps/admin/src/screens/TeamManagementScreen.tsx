import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Add01Icon,
  ArrowUpRight01Icon,
  Cancel01Icon,
  Delete01Icon,
  Edit01Icon,
  Alert01Icon,
  LockIcon,
  RefreshIcon,
  UserCheck01Icon,
} from '@hugeicons/core-free-icons';
import {
  RESTAURANT_USER_ROLES,
  RESTAURANT_ROLE_METADATA,
  type RestaurantUserDTO,
  type RestaurantUserRole,
  type CreateRestaurantUserInput,
  type UpdateRestaurantUserInput,
} from '@tiptable/shared';
import { Badge, SlideUp, useToast } from '@tiptable/ui';
import { adminEnv } from '../config/env.js';
import { MotionButton } from '../components/motion/button.js';
import { useAuth } from '../context/AuthContext.js';
import { resolveAdminModules } from '../lib/modules.js';
import { api, ApiError } from '../services/api.js';

export const TeamManagementScreen: React.FC = () => {
  const { user, restaurant } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const restaurantId = user?.restaurantId || restaurant?.id || '';

  const [roleFilter, setRoleFilter] = useState<'all' | RestaurantUserRole>('all');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<RestaurantUserDTO | null>(null);
  const [deletingMember, setDeletingMember] = useState<RestaurantUserDTO | null>(null);
  const [pinResetMember, setPinResetMember] = useState<RestaurantUserDTO | null>(null);
  const [rotatePinValue, setRotatePinValue] = useState('');
  const [rotatePinError, setRotatePinError] = useState<string | null>(null);

  const [fullName, setFullName] = useState('');
  const [role, setRole] = useState<RestaurantUserRole>('waiter');
  const [email, setEmail] = useState('');
  const [staffCode, setStaffCode] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const { orderingAllowed: hasOrderingModule } = resolveAdminModules({
    restaurantModules: restaurant?.enabledModules,
    userModules: user?.enabledModules,
  });

  const { data, isLoading } = useQuery({
    queryKey: ['admin-team-users', restaurantId],
    queryFn: () => (restaurantId ? api.getTeamUsers(restaurantId) : Promise.reject()),
    enabled: Boolean(restaurantId),
  });

  const usersList = data?.users ?? [];
  const waiterAccounts = usersList.filter((u) => u.role === 'waiter');
  const kitchenAccounts = usersList.filter((u) => u.role === 'kitchen');
  const activeWaiterCount = waiterAccounts.filter((u) => u.isActive).length;
  const activeKitchenCount = kitchenAccounts.filter((u) => u.isActive).length;
  const filteredUsers =
    roleFilter === 'all' ? usersList : usersList.filter((u) => u.role === roleFilter);

  const closeModals = () => {
    setIsModalOpen(false);
    setEditingMember(null);
    setDeletingMember(null);
    setPinResetMember(null);
    setRotatePinValue('');
    setRotatePinError(null);
    setFullName('');
    setRole('waiter');
    setEmail('');
    setStaffCode('');
    setPassword('');
    setPin('');
    setFormError(null);
  };

  const openCreateModal = (initialRole: RestaurantUserRole = 'waiter') => {
    closeModals();
    setRole(initialRole);
    setIsModalOpen(true);
  };

  const openEditModal = (member: RestaurantUserDTO) => {
    setFormError(null);
    setEditingMember(member);
    setFullName(member.fullName);
    setRole(member.role);
    setEmail(member.email ?? '');
    setStaffCode(member.staffCode ?? '');
    setPassword('');
    setPin('');
    setIsModalOpen(true);
  };

  const createMutation = useMutation({
    mutationFn: (payload: CreateRestaurantUserInput) => api.createTeamUser(restaurantId, payload),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-team-users', restaurantId] });
      toast.success(
        'Team Account Created',
        `${res.user.fullName} (${RESTAURANT_ROLE_METADATA[res.user.role].shortLabel}) is ready to sign in.`,
      );
      closeModals();
    },
    onError: (err) => {
      const msg = err instanceof ApiError ? err.problem.detail : 'Failed to create team account.';
      setFormError(msg);
      toast.error('Account Creation Failed', msg);
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({ userId, payload }: { userId: string; payload: UpdateRestaurantUserInput }) =>
      api.updateTeamUser(restaurantId, userId, payload),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-team-users', restaurantId] });
      toast.success('Account Updated', `Saved changes for ${res.user.fullName}.`);
      closeModals();
    },
    onError: (err) => {
      const msg = err instanceof ApiError ? err.problem.detail : 'Failed to update team account.';
      setFormError(msg);
      toast.error('Update Failed', msg);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (userId: string) => api.deleteTeamUser(restaurantId, userId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-team-users', restaurantId] });
      toast.info('Account Removed', 'Portal login access has been revoked.');
      closeModals();
    },
    onError: (err) => {
      const msg = err instanceof ApiError ? err.problem.detail : 'Failed to remove team account.';
      toast.error('Removal Failed', msg);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (editingMember) {
      const payload: UpdateRestaurantUserInput = {
        fullName: fullName.trim(),
        role,
        email: email.trim() ? email.trim().toLowerCase() : null,
        staffCode: staffCode.trim() ? staffCode.trim().toLowerCase() : null,
      };
      if (password.trim()) payload.password = password;
      if (pin.trim()) payload.pin = pin.trim();
      updateMutation.mutate({ userId: editingMember.id, payload });
      return;
    }

    const payload: CreateRestaurantUserInput = {
      fullName: fullName.trim(),
      role,
      ...(email.trim() ? { email: email.trim().toLowerCase() } : {}),
      ...(staffCode.trim() ? { staffCode: staffCode.trim().toLowerCase() } : {}),
      ...(password.trim() ? { password } : {}),
      ...(pin.trim() ? { pin: pin.trim() } : {}),
    };
    createMutation.mutate(payload);
  };

  const roleBadgeVariant = (r: RestaurantUserRole) => {
    switch (r) {
      case 'admin':
        return 'accent' as const;
      case 'manager':
        return 'success' as const;
      default:
        return 'neutral' as const;
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6 font-sans">
      <SlideUp>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-100 lowercase">
              team & portal access
            </h1>
            <p className="text-sm text-stone-500 dark:text-stone-400 mt-1">
              Provision least-privilege logins and 4–6 digit tablet PINs for Managers, Waiters, and
              Kitchen staff.
            </p>
          </div>

          <MotionButton
            type="button"
            variant="primary"
            size="sm"
            onClick={() => openCreateModal('waiter')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold shrink-0"
          >
            <HugeiconsIcon icon={Add01Icon} className="w-4 h-4" strokeWidth={1.75} />
            <span>Add Portal Account</span>
          </MotionButton>
        </div>
      </SlideUp>

      {/* Dedicated Waitstaff & Kitchen Operational Access Cards */}
      <SlideUp delay={25}>
        <div
          aria-label="Waitstaff and kitchen portal access controls"
          className="grid grid-cols-1 md:grid-cols-2 gap-4"
        >
          {/* Waitstaff Portal Access Card */}
          <div className="rounded-2xl border border-stone-200/80 dark:border-stone-800 bg-white/95 dark:bg-stone-900/95 p-5 shadow-2xs space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                    Waitstaff Floor Access
                  </h2>
                  <Badge variant={hasOrderingModule ? 'success' : 'warning'}>
                    {hasOrderingModule ? `${activeWaiterCount} active` : 'Ordering Locked'}
                  </Badge>
                </div>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                  Scoped to live floor map, table POS ordering, service calls, and counter billing.
                </p>
              </div>
              <a
                href={adminEnv.VITE_WAITER_APP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 shrink-0"
              >
                <span>Open Waiter Portal</span>
                <HugeiconsIcon icon={ArrowUpRight01Icon} className="w-3 h-3" />
              </a>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-stone-100 dark:border-stone-800 text-xs">
              <span className="text-stone-500 dark:text-stone-400">
                PIN Ready:{' '}
                <strong className="text-stone-800 dark:text-stone-200">
                  {waiterAccounts.filter((w) => w.hasPin).length}/{waiterAccounts.length}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => openCreateModal('waiter')}
                className="cursor-pointer text-xs font-semibold text-stone-800 dark:text-[#FFE862] hover:underline"
              >
                + Add Waiter Login
              </button>
            </div>
          </div>

          {/* Kitchen KDS Access Card */}
          <div className="rounded-2xl border border-stone-200/80 dark:border-stone-800 bg-white/95 dark:bg-stone-900/95 p-5 shadow-2xs space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                    Kitchen Display Access
                  </h2>
                  <Badge variant={hasOrderingModule ? 'success' : 'warning'}>
                    {hasOrderingModule ? `${activeKitchenCount} active` : 'Ordering Locked'}
                  </Badge>
                </div>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                  Scoped strictly to KDS ticket lanes, prep timers, item readiness, and Quick-86.
                </p>
              </div>
              <a
                href={adminEnv.VITE_KITCHEN_APP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-stone-200 dark:border-stone-700 text-[11px] font-semibold text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 shrink-0"
              >
                <span>Open Kitchen KDS</span>
                <HugeiconsIcon icon={ArrowUpRight01Icon} className="w-3 h-3" />
              </a>
            </div>
            <div className="flex items-center justify-between pt-2 border-t border-stone-100 dark:border-stone-800 text-xs">
              <span className="text-stone-500 dark:text-stone-400">
                PIN Ready:{' '}
                <strong className="text-stone-800 dark:text-stone-200">
                  {kitchenAccounts.filter((k) => k.hasPin).length}/{kitchenAccounts.length}
                </strong>
              </span>
              <button
                type="button"
                onClick={() => openCreateModal('kitchen')}
                className="cursor-pointer text-xs font-semibold text-stone-800 dark:text-[#FFE862] hover:underline"
              >
                + Add Kitchen Login
              </button>
            </div>
          </div>
        </div>
      </SlideUp>

      {/* Role Filter Pills */}
      <SlideUp delay={40}>
        <div className="flex flex-wrap items-center gap-1.5">
          {(['all', ...RESTAURANT_USER_ROLES] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setRoleFilter(tab)}
              className={`cursor-pointer px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                roleFilter === tab
                  ? 'bg-stone-900 dark:bg-[#FFE862] text-white dark:text-stone-950'
                  : 'bg-white dark:bg-stone-900 text-stone-600 dark:text-stone-400 border border-stone-200 dark:border-stone-800 hover:text-stone-900 dark:hover:text-stone-100'
              }`}
            >
              {tab === 'all'
                ? `All Accounts (${usersList.length})`
                : RESTAURANT_ROLE_METADATA[tab].shortLabel}
            </button>
          ))}
        </div>
      </SlideUp>

      {/* Accounts List */}
      <SlideUp delay={80}>
        <div className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-2xl shadow-2xs overflow-hidden">
          {isLoading ? (
            <div className="py-12 text-center text-xs text-stone-500 dark:text-stone-400">
              Loading team accounts...
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-2">
              <HugeiconsIcon
                icon={UserCheck01Icon}
                className="w-8 h-8 mx-auto text-stone-400"
                strokeWidth={1.5}
              />
              <p className="text-sm font-medium text-stone-700 dark:text-stone-300">
                No accounts in this role filter
              </p>
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Create a Manager, Waiter, or Kitchen login to share access safely across shifts.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-stone-100 dark:divide-stone-800">
              {filteredUsers.map((member) => {
                const isSelf = member.id === user?.id;
                const roleMeta = RESTAURANT_ROLE_METADATA[member.role];
                const needsCredential = !member.hasPin && !member.hasPassword;
                return (
                  <div
                    key={member.id}
                    className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-stone-50/60 dark:hover:bg-stone-800/40 transition-colors"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                          {member.fullName}
                        </span>
                        <Badge variant={roleBadgeVariant(member.role)}>{roleMeta.shortLabel}</Badge>
                        <Badge variant={member.isActive ? 'success' : 'danger'}>
                          {member.isActive ? 'Active' : 'Disabled'}
                        </Badge>
                        {needsCredential && <Badge variant="warning">No PIN / Password</Badge>}
                        {isSelf && (
                          <span className="px-2 py-0.5 rounded-full bg-stone-100 dark:bg-stone-800 text-[10px] font-semibold text-stone-600 dark:text-stone-300">
                            You
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-xs text-stone-500 dark:text-stone-400 font-mono">
                        {member.email && <span>{member.email}</span>}
                        {member.staffCode && (
                          <span className="px-2 py-0.5 rounded bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300">
                            Code: {member.staffCode}
                          </span>
                        )}
                        {member.hasPin && (
                          <span className="text-emerald-700 dark:text-emerald-400 font-sans font-medium">
                            PIN Enabled
                          </span>
                        )}
                        {member.hasPassword && (
                          <span className="text-stone-500 dark:text-stone-400 font-sans">
                            Password Enabled
                          </span>
                        )}
                        {member.lastLoginAt && (
                          <span className="font-sans text-stone-400 dark:text-stone-500">
                            Last sign-in:{' '}
                            {new Date(member.lastLoginAt).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                            })}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setPinResetMember(member);
                          setRotatePinValue('');
                          setRotatePinError(null);
                        }}
                        aria-label={`Reset PIN for ${member.fullName}`}
                        className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                      >
                        <HugeiconsIcon icon={RefreshIcon} className="w-3.5 h-3.5" />
                        <span>Reset PIN</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditModal(member)}
                        aria-label={`Edit ${member.fullName}`}
                        className="cursor-pointer inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-stone-100 dark:bg-stone-800 text-stone-800 dark:text-stone-200 hover:bg-stone-200 dark:hover:bg-stone-700 transition-colors"
                      >
                        <HugeiconsIcon icon={Edit01Icon} className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      {!isSelf && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              updateMutation.mutate({
                                userId: member.id,
                                payload: { isActive: !member.isActive },
                              })
                            }
                            className="cursor-pointer px-2.5 py-1.5 rounded-lg text-xs font-medium border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 hover:bg-stone-50 dark:hover:bg-stone-800 transition-colors"
                          >
                            {member.isActive ? 'Disable' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingMember(member)}
                            aria-label={`Remove ${member.fullName}`}
                            className="cursor-pointer p-1.5 rounded-lg text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 dark:hover:bg-rose-900/50 transition-colors"
                          >
                            <HugeiconsIcon icon={Delete01Icon} className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </SlideUp>

      {/* Add / Edit Team Account Modal */}
      {isModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingMember ? 'Edit team account' : 'Add team account'}
            className="fixed inset-0 z-[250] flex items-center justify-center p-4 bg-black/50 dark:bg-black/75 backdrop-blur-xs font-sans"
          >
            <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 shadow-2xl max-w-md w-full p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-stone-100 dark:border-stone-800 pb-3">
                <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                  {editingMember ? `Edit Account: ${editingMember.fullName}` : 'Add Portal Account'}
                </h2>
                <button
                  type="button"
                  onClick={closeModals}
                  aria-label="Close team modal"
                  className="cursor-pointer text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
                >
                  <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" />
                </button>
              </div>

              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                  <HugeiconsIcon icon={Alert01Icon} className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
                <div>
                  <label
                    htmlFor="teamFullName"
                    className="block font-medium text-stone-700 dark:text-stone-300 mb-1"
                  >
                    Full Name
                  </label>
                  <input
                    id="teamFullName"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Ramesh Captain"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="teamRole"
                    className="block font-medium text-stone-700 dark:text-stone-300 mb-1"
                  >
                    Access Role
                  </label>
                  <select
                    id="teamRole"
                    value={role}
                    onChange={(e) => setRole(e.target.value as RestaurantUserRole)}
                    disabled={editingMember?.id === user?.id}
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 outline-none"
                  >
                    {RESTAURANT_USER_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {RESTAURANT_ROLE_METADATA[r].label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-1">
                    {RESTAURANT_ROLE_METADATA[role].description}
                  </p>
                  {RESTAURANT_ROLE_METADATA[role].requiresOrderingModule && !hasOrderingModule && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium mt-1">
                      Note: Signing into Waiter / Kitchen portals requires the Complete Ordering
                      Suite plan module.
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="teamStaffCode"
                      className="block font-medium text-stone-700 dark:text-stone-300 mb-1"
                    >
                      Staff Login Code
                    </label>
                    <input
                      id="teamStaffCode"
                      type="text"
                      value={staffCode}
                      onChange={(e) => setStaffCode(e.target.value)}
                      placeholder="e.g. w-01 or kds-1"
                      className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono text-stone-900 dark:text-stone-100 outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="teamPin"
                      className="block font-medium text-stone-700 dark:text-stone-300 mb-1"
                    >
                      Shift PIN (4–6 digits)
                    </label>
                    <input
                      id="teamPin"
                      type="password"
                      inputMode="numeric"
                      pattern="[0-9]{4,6}"
                      maxLength={6}
                      value={pin}
                      onChange={(e) => setPin(e.target.value)}
                      placeholder={editingMember?.hasPin ? '•••• (leave blank to keep)' : '4829'}
                      className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono text-stone-900 dark:text-stone-100 outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="teamEmail"
                    className="block font-medium text-stone-700 dark:text-stone-300 mb-1"
                  >
                    Work Email (optional for PIN-only tablets)
                  </label>
                  <input
                    id="teamEmail"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="manager@restaurant.in"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="teamPassword"
                    className="block font-medium text-stone-700 dark:text-stone-300 mb-1"
                  >
                    Account Password (optional if PIN set)
                  </label>
                  <input
                    id="teamPassword"
                    type="password"
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={
                      editingMember?.hasPassword
                        ? 'Leave blank to preserve password'
                        : 'Min 8 characters'
                    }
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 text-stone-900 dark:text-stone-100 outline-none"
                  />
                </div>

                <div className="pt-3 flex items-center justify-end gap-2 border-t border-stone-100 dark:border-stone-800">
                  <MotionButton variant="ghost" size="sm" type="button" onClick={closeModals}>
                    Cancel
                  </MotionButton>
                  <MotionButton
                    variant="primary"
                    size="sm"
                    type="submit"
                    disabled={createMutation.isPending || updateMutation.isPending}
                  >
                    {editingMember ? 'Save Account' : 'Create Account'}
                  </MotionButton>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* Delete Confirmation Modal */}
      {deletingMember &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Remove ${deletingMember.fullName}`}
            className="fixed inset-0 z-[260] flex items-center justify-center p-4 bg-black/50 dark:bg-black/75 backdrop-blur-xs font-sans"
          >
            <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 shadow-2xl max-w-sm w-full p-6 space-y-4">
              <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                Remove {deletingMember.fullName}?
              </h3>
              <p className="text-xs text-stone-600 dark:text-stone-400 leading-relaxed">
                This immediately revokes their portal login and refresh sessions.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2">
                <MotionButton variant="ghost" size="sm" type="button" onClick={closeModals}>
                  Cancel
                </MotionButton>
                <MotionButton
                  variant="primary"
                  size="sm"
                  type="button"
                  onClick={() => deleteMutation.mutate(deletingMember.id)}
                  disabled={deleteMutation.isPending}
                  className="bg-rose-600 hover:bg-rose-700 text-white"
                >
                  {deleteMutation.isPending ? 'Removing...' : 'Confirm Remove'}
                </MotionButton>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Quick Shift PIN Reset Modal */}
      {pinResetMember &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Reset Shift PIN for ${pinResetMember.fullName}`}
            className="fixed inset-0 z-[265] flex items-center justify-center p-4 bg-black/50 dark:bg-black/75 backdrop-blur-xs font-sans"
          >
            <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200 dark:border-stone-800 shadow-2xl max-w-sm w-full p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-stone-100 dark:border-stone-800 pb-3">
                <div className="flex items-center gap-2">
                  <HugeiconsIcon icon={LockIcon} className="w-4 h-4 text-stone-500" />
                  <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                    Reset Shift PIN · {pinResetMember.fullName}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={closeModals}
                  aria-label="Close reset PIN modal"
                  className="cursor-pointer text-stone-400 hover:text-stone-700 dark:hover:text-stone-200"
                >
                  <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" />
                </button>
              </div>

              {rotatePinError && (
                <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 p-2.5 rounded-xl border border-rose-200 dark:border-rose-900">
                  {rotatePinError}
                </p>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = rotatePinValue.trim();
                  if (!/^\d{4,6}$/.test(trimmed)) {
                    setRotatePinError('Enter a numeric 4 to 6 digit Shift PIN.');
                    return;
                  }
                  setRotatePinError(null);
                  updateMutation.mutate({
                    userId: pinResetMember.id,
                    payload: { pin: trimmed },
                  });
                }}
                className="space-y-3 text-xs"
              >
                <div>
                  <label
                    htmlFor="rotateShiftPinInput"
                    className="block font-medium text-stone-700 dark:text-stone-300 mb-1"
                  >
                    New 4–6 Digit Shift PIN
                  </label>
                  <input
                    id="rotateShiftPinInput"
                    type="password"
                    inputMode="numeric"
                    required
                    pattern="[0-9]{4,6}"
                    maxLength={6}
                    value={rotatePinValue}
                    onChange={(e) => setRotatePinValue(e.target.value)}
                    placeholder="4829"
                    className="w-full px-3 py-2 rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-800 font-mono text-stone-900 dark:text-stone-100 outline-none"
                  />
                </div>
                <div className="flex items-center justify-end gap-2 pt-2">
                  <MotionButton variant="ghost" size="sm" type="button" onClick={closeModals}>
                    Cancel
                  </MotionButton>
                  <MotionButton
                    variant="primary"
                    size="sm"
                    type="submit"
                    disabled={updateMutation.isPending}
                  >
                    {updateMutation.isPending ? 'Saving...' : 'Save New PIN'}
                  </MotionButton>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
