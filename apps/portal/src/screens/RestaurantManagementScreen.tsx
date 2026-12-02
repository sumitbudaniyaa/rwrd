import React, { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Store01Icon,
  Search01Icon,
  Add01Icon,
  AlertCircleIcon,
  CheckmarkCircle02Icon,
  Cancel01Icon,
  UserCheck01Icon,
  Delete02Icon,
  Coins01Icon,
  StarIcon,
  Invoice01Icon,
} from '@hugeicons/core-free-icons';
import { SlideUp, FadeIn, MotionButton, useToast } from '@tiptable/ui';
import {
  PLAN_MODULE_KEYS,
  MODULE_METADATA,
  SUPPORTED_PLAN_DURATIONS,
  calculateCustomPlanPricing,
  type PlanModuleKey,
  type PlanDurationMonths,
} from '@tiptable/shared';
import { Badge, type BadgeVariant } from '../components/Badge.js';
import { useAuth } from '../context/AuthContext.js';
import { portalEnv } from '../config/env.js';
import {
  api,
  type PortalRestaurantItem,
  type OnboardRestaurantInput,
  type RestaurantSubscriptionDetails,
} from '../services/api.js';

type StatusFilter = 'all' | 'active' | 'grace_period' | 'past_due' | 'unpaid' | 'suspended';

interface StatusMeta {
  variant: BadgeVariant;
  label: string;
  detail?: string | undefined;
}

function resolveRestaurantStatusMeta(rest: {
  isSuspended?: boolean | undefined;
  isActive?: boolean | undefined;
  suspensionReason?: string | null | undefined;
  subscriptionStatus?: string | null | undefined;
  lifecycleStage?: string | undefined;
  inGracePeriod?: boolean | undefined;
  gracePeriodEndsAt?: string | null | undefined;
  currentPeriodEnd?: string | null | undefined;
  planName?: string | null | undefined;
  planPriceInr?: number | null | undefined;
}): StatusMeta {
  if (rest.isSuspended) {
    return {
      variant: 'danger',
      label: 'Suspended',
      detail: rest.suspensionReason || undefined,
    };
  }
  if (
    rest.subscriptionStatus === 'unpaid' ||
    rest.lifecycleStage === 'unpaid' ||
    rest.isActive === false
  ) {
    return {
      variant: 'warning',
      label: 'Unpaid',
      detail: 'Pending Payment',
    };
  }
  if (rest.subscriptionStatus === 'cancelled' || rest.lifecycleStage === 'cancelled') {
    return {
      variant: 'danger',
      label: 'Cancelled',
      detail: rest.planName || undefined,
    };
  }
  if (rest.subscriptionStatus === 'past_due' || rest.lifecycleStage === 'past_due') {
    const endedLabel = rest.currentPeriodEnd
      ? `Ended ${new Date(rest.currentPeriodEnd).toLocaleDateString()}`
      : 'Expired';
    return {
      variant: 'danger',
      label: 'Past Due',
      detail: rest.planName ? `${rest.planName} • ${endedLabel}` : endedLabel,
    };
  }
  if (rest.inGracePeriod || rest.lifecycleStage === 'grace_period') {
    const graceLabel = rest.gracePeriodEndsAt
      ? `Grace ends ${new Date(rest.gracePeriodEndsAt).toLocaleDateString()}`
      : 'Within 48h grace';
    return {
      variant: 'warning',
      label: 'Grace Period',
      detail: rest.planName ? `${rest.planName} • ${graceLabel}` : graceLabel,
    };
  }
  if (rest.subscriptionStatus === 'trial' || rest.lifecycleStage === 'trial') {
    return {
      variant: 'accent',
      label: 'Trial',
      detail: rest.planName || undefined,
    };
  }
  const activeDetail =
    rest.planName && rest.planPriceInr != null
      ? `${rest.planName} • ₹${rest.planPriceInr}`
      : rest.planName || undefined;
  return {
    variant: 'success',
    label: 'Active',
    detail: activeDetail,
  };
}

function resolveSubscriptionCardBadge(sub: RestaurantSubscriptionDetails | null): {
  variant: BadgeVariant;
  label: string;
} {
  if (!sub || sub.status === 'unpaid' || sub.lifecycleStage === 'unpaid') {
    return { variant: 'warning', label: 'Unpaid' };
  }
  if (sub.inGracePeriod || sub.lifecycleStage === 'grace_period') {
    return { variant: 'warning', label: 'Grace Period' };
  }
  switch (sub.status) {
    case 'active':
      return { variant: 'success', label: 'Active' };
    case 'trial':
      return { variant: 'accent', label: 'Trial' };
    case 'past_due':
      return { variant: 'danger', label: 'Past Due' };
    case 'cancelled':
      return { variant: 'danger', label: 'Cancelled' };
    default:
      return { variant: 'neutral', label: sub.status };
  }
}

const establishmentTypes = [
  { id: 'casual_dining', label: 'Casual Dining' },
  { id: 'fine_dining', label: 'Fine Dining' },
  { id: 'cafe', label: 'Cafe' },
  { id: 'bar_pub', label: 'Bar / Pub' },
  { id: 'quick_service', label: 'Quick Service' },
] as const;

export const RestaurantManagementScreen: React.FC = () => {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [planFilter, setPlanFilter] = useState<string>('all');
  const [isOnboardModalOpen, setIsOnboardModalOpen] = useState(false);
  const [suspendTarget, setSuspendTarget] = useState<PortalRestaurantItem | null>(null);
  const [suspensionReason, setSuspensionReason] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<PortalRestaurantItem | null>(null);
  const [impersonateTarget, setImpersonateTarget] = useState<PortalRestaurantItem | null>(null);
  const [impersonateReason, setImpersonateReason] = useState('');
  const [activeImpersonationRequestId, setActiveImpersonationRequestId] = useState<string | null>(
    null,
  );
  const [approvedImpersonationToken, setApprovedImpersonationToken] = useState<string | null>(null);
  const [impersonationStatus, setImpersonationStatus] = useState<
    'idle' | 'pending' | 'approved' | 'declined' | 'expired'
  >('idle');
  const [activeAdminSession, setActiveAdminSession] = useState<{
    restaurantName: string;
    token: string;
    requestId: string;
  } | null>(null);
  const impersonationIframeRef = useRef<HTMLIFrameElement | null>(null);
  const adminAppOrigin = React.useMemo(() => new URL(portalEnv.VITE_ADMIN_APP_URL).origin, []);
  const [selectedRestaurantId, setSelectedRestaurantId] = useState<string | null>(null);
  const [onboardError, setOnboardError] = useState<string | null>(null);

  // Per-Tenant Module Entitlement Modal State
  const [entitlementTarget, setEntitlementTarget] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [entitlementModules, setEntitlementModules] = useState<PlanModuleKey[]>([
    'tipping',
    'reviews',
  ]);
  const [entitlementDuration, setEntitlementDuration] = useState<PlanDurationMonths>(1);
  const [entitlementCustomPrice, setEntitlementCustomPrice] = useState<string>('');
  const [entitlementReason, setEntitlementReason] = useState<string>('');

  // Form State for Onboarding (Aligned with Admin self-onboarding fields)
  const [formType, setFormType] = useState<
    'casual_dining' | 'fine_dining' | 'cafe' | 'bar_pub' | 'quick_service'
  >('casual_dining');
  const [formName, setFormName] = useState('');
  const [formSlug, setFormSlug] = useState('');
  const [formCity, setFormCity] = useState('');
  const [formState, setFormState] = useState('');
  const [formCountry, setFormCountry] = useState('India');
  const [formReviewUrl, setFormReviewUrl] = useState('');
  const [formOwnerName, setFormOwnerName] = useState('');
  const [formOwnerEmail, setFormOwnerEmail] = useState('');
  const [formOwnerPassword, setFormOwnerPassword] = useState('');
  const [formOwnerConfirmPassword, setFormOwnerConfirmPassword] = useState('');

  // Fetch billing plans for plan-wise filtering
  const { data: plansData } = useQuery({
    queryKey: ['portal-plans'],
    queryFn: () => api.getBillingPlans(),
  });

  const {
    data: restaurantsData,
    isLoading,
    isError,
    refetch,
  } = useQuery({
    queryKey: ['portal-restaurants', search, statusFilter, planFilter],
    queryFn: () => {
      const params: { search?: string; status?: string; planId?: string } = {};
      if (search) params.search = search;
      if (statusFilter !== 'all') params.status = statusFilter;
      if (planFilter !== 'all') params.planId = planFilter;
      return api.getRestaurants(params);
    },
  });

  const {
    data: detailsData,
    isLoading: isDetailsLoading,
    isError: isDetailsError,
    refetch: refetchDetails,
  } = useQuery({
    queryKey: ['portal-restaurant-details', selectedRestaurantId],
    queryFn: () => (selectedRestaurantId ? api.getRestaurantDetails(selectedRestaurantId) : null),
    enabled: Boolean(selectedRestaurantId),
  });

  // Onboarding Mutation
  const onboardMutation = useMutation({
    mutationFn: (data: OnboardRestaurantInput) => api.onboardRestaurant(data),
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['portal-restaurants'] });
      setIsOnboardModalOpen(false);
      resetForm();
      toast.success('Restaurant Onboarded', `${data.restaurant.name} has been provisioned.`);
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to onboard restaurant.';
      setOnboardError(msg);
      toast.error('Onboarding Failed', msg);
    },
  });

  // Status Mutation (Suspend / Reactivate)
  const statusMutation = useMutation({
    mutationFn: ({
      id,
      action,
      reason,
    }: {
      id: string;
      action: 'suspend' | 'reactivate';
      reason?: string;
    }) => api.updateRestaurantStatus(id, action, reason),
    onSuccess: (_, vars) => {
      queryClient.invalidateQueries({ queryKey: ['portal-restaurants'] });
      const targetName = suspendTarget?.name || 'Restaurant';
      setSuspendTarget(null);
      setSuspensionReason('');
      if (vars.action === 'suspend') {
        toast.warning('Restaurant Suspended', `${targetName} has been suspended.`);
      } else {
        toast.success('Restaurant Reactivated', `${targetName} is now active.`);
      }
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to update restaurant status.';
      toast.error('Status Update Failed', msg);
    },
  });

  // Delete Mutation
  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.deleteRestaurant(id),
    onSuccess: () => {
      const targetName = deleteTarget?.name || 'Restaurant';
      queryClient.invalidateQueries({ queryKey: ['portal-restaurants'] });
      setDeleteTarget(null);
      toast.success(
        'Restaurant Deleted',
        `${targetName} and all associated data have been permanently removed.`,
      );
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to delete restaurant.';
      toast.error('Deletion Failed', msg);
    },
  });

  const { data: modulesCatalogData } = useQuery({
    queryKey: ['portal-billing-modules'],
    queryFn: () => api.getBillingModules(),
    enabled: Boolean(entitlementTarget),
  });

  const updateEntitlementsMutation = useMutation({
    mutationFn: (vars: {
      restaurantId: string;
      enabledModules: PlanModuleKey[];
      durationMonths: PlanDurationMonths;
      customPriceInr?: number;
      reason?: string;
    }) => {
      const payload: {
        enabledModules: PlanModuleKey[];
        durationMonths: PlanDurationMonths;
        customPriceInr?: number;
        reason?: string;
      } = {
        enabledModules: vars.enabledModules,
        durationMonths: vars.durationMonths,
      };
      if (vars.customPriceInr !== undefined) payload.customPriceInr = vars.customPriceInr;
      if (vars.reason) payload.reason = vars.reason;
      return api.updateTenantEntitlements(vars.restaurantId, payload);
    },
    onSuccess: (res) => {
      queryClient.invalidateQueries({ queryKey: ['portal-restaurants'] });
      queryClient.invalidateQueries({ queryKey: ['portal-restaurant-details'] });
      queryClient.invalidateQueries({ queryKey: ['portal-subscriptions'] });
      setEntitlementTarget(null);
      setEntitlementCustomPrice('');
      setEntitlementReason('');
      toast.success('Entitlements Updated', res.message);
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to update restaurant modules.';
      toast.error('Entitlement Update Failed', msg);
    },
  });

  const resetImpersonationState = () => {
    setImpersonateTarget(null);
    setImpersonateReason('');
    setActiveImpersonationRequestId(null);
    setApprovedImpersonationToken(null);
    setImpersonationStatus('idle');
  };

  const handleOpenImpersonate = (target: PortalRestaurantItem) => {
    resetImpersonationState();
    setImpersonateTarget(target);
  };

  // Impersonation Request Mutation
  const createImpersonationRequestMutation = useMutation({
    mutationFn: (vars: { id: string; reason?: string }) =>
      api.createImpersonationRequest(vars.id, vars.reason),
    onSuccess: (res) => {
      setActiveImpersonationRequestId(res.requestId);
      setImpersonationStatus('pending');
      toast.info(
        'Request Sent',
        `Access request dispatched to ${res.restaurantName}. Waiting for administrator consent...`,
      );
    },
    onError: (err) => {
      const msg = err instanceof Error ? err.message : 'Failed to send impersonation request.';
      toast.error('Request Failed', msg);
    },
  });

  // Query to poll impersonation request status
  const { data: impersonationRequestData } = useQuery({
    queryKey: ['portal-impersonation-request', activeImpersonationRequestId],
    queryFn: () => {
      if (!activeImpersonationRequestId) return null;
      return api.getImpersonationRequestStatus(activeImpersonationRequestId);
    },
    enabled: Boolean(activeImpersonationRequestId && impersonationStatus === 'pending'),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (status === 'approved' || status === 'declined' || status === 'expired') {
        return false;
      }
      return 2000;
    },
  });

  // Synchronize polled status into component state
  React.useEffect(() => {
    if (impersonationRequestData) {
      if (impersonationRequestData.status === 'approved') {
        setImpersonationStatus('approved');
        if (impersonationRequestData.impersonationToken) {
          setApprovedImpersonationToken(impersonationRequestData.impersonationToken);
          toast.success(
            'Access Approved',
            'Restaurant administrator approved your support session request.',
          );
        }
      } else if (impersonationRequestData.status === 'declined') {
        setImpersonationStatus('declined');
        toast.error(
          'Request Declined',
          'Restaurant administrator declined the support access request.',
        );
      } else if (impersonationRequestData.status === 'expired') {
        setImpersonationStatus('expired');
        toast.error('Request Expired', 'The support access request expired without response.');
      } else if (impersonationRequestData.status === 'revoked') {
        setImpersonationStatus('idle');
        setActiveAdminSession(null);
        toast.info(
          'Support Access Ended',
          'The restaurant administrator has terminated active support access.',
        );
      }
    }
  }, [impersonationRequestData, toast]);

  const handleImpersonateConfirm = () => {
    if (!impersonateTarget) return;
    const payload: { id: string; reason?: string } = {
      id: impersonateTarget.id,
    };
    if (impersonateReason.trim()) {
      payload.reason = impersonateReason.trim();
    }
    createImpersonationRequestMutation.mutate(payload);
  };

  const handleLaunchSession = () => {
    if (!approvedImpersonationToken || !impersonateTarget || !activeImpersonationRequestId) return;
    setActiveAdminSession({
      restaurantName: impersonateTarget.name,
      token: approvedImpersonationToken,
      requestId: activeImpersonationRequestId,
    });
    resetImpersonationState();
  };

  // Poll session status while activeAdminSession is open to detect revocation by restaurant
  const { data: activeSessionStatusData } = useQuery({
    queryKey: ['portal-active-session-status', activeAdminSession?.requestId],
    queryFn: () =>
      activeAdminSession?.requestId
        ? api.getImpersonationRequestStatus(activeAdminSession.requestId)
        : null,
    enabled: Boolean(activeAdminSession?.requestId),
    refetchInterval: 2000,
  });

  React.useEffect(() => {
    if (activeSessionStatusData && activeAdminSession) {
      if (
        activeSessionStatusData.status === 'revoked' ||
        activeSessionStatusData.status === 'expired'
      ) {
        setActiveAdminSession(null);
        toast.info('Support Access Ended', 'The support session has been terminated.');
      }
    }
  }, [activeSessionStatusData, activeAdminSession, toast]);

  const dispatchImpersonationToken = React.useCallback(() => {
    if (!activeAdminSession?.token) return;
    impersonationIframeRef.current?.contentWindow?.postMessage(
      { type: 'TIPTABLE_IMPERSONATION_TOKEN', token: activeAdminSession.token },
      adminAppOrigin,
    );
  }, [activeAdminSession?.token, adminAppOrigin]);

  // Handle verified iframe postMessage events (token handoff & session exit)
  React.useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== adminAppOrigin) {
        return;
      }
      if (event.data?.type === 'TIPTABLE_IMPERSONATION_READY') {
        dispatchImpersonationToken();
        return;
      }
      if (event.data?.type === 'TIPTABLE_IMPERSONATION_EXIT') {
        setActiveAdminSession(null);
        toast.info('Support Access Ended', 'Delegated session exited.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [adminAppOrigin, dispatchImpersonationToken, toast]);

  const handleExitSession = async () => {
    if (activeAdminSession?.requestId) {
      try {
        await api.endImpersonationRequest(activeAdminSession.requestId);
      } catch {
        // Continue closing session locally even if backend call fails
      }
    }
    setActiveAdminSession(null);
    toast.info('Support Access Ended', 'Delegated session exited.');
  };

  const resetForm = () => {
    setFormType('casual_dining');
    setFormName('');
    setFormSlug('');
    setFormCity('');
    setFormState('');
    setFormCountry('India');
    setFormReviewUrl('');
    setFormOwnerName('');
    setFormOwnerEmail('');
    setFormOwnerPassword('');
    setFormOwnerConfirmPassword('');
    setOnboardError(null);
  };

  const handleNameChange = (val: string) => {
    setFormName(val);
    if (!formSlug) {
      const autoSlug = val
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      setFormSlug(autoSlug);
    }
  };

  const handleOnboardSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setOnboardError(null);

    if (formOwnerPassword.length < 8) {
      setOnboardError('Password must be at least 8 characters long.');
      return;
    }

    if (formOwnerPassword !== formOwnerConfirmPassword) {
      setOnboardError('Passwords do not match.');
      return;
    }

    const payload: OnboardRestaurantInput = {
      name: formName.trim(),
      establishmentType: formType,
      city: formCity.trim() || undefined,
      state: formState.trim() || undefined,
      country: formCountry.trim() || undefined,
      slug: formSlug.trim() || undefined,
      googleReviewUrl: formReviewUrl.trim() || undefined,
      ownerFullName: formOwnerName.trim(),
      ownerEmail: formOwnerEmail.trim(),
      ownerPassword: formOwnerPassword,
    };

    onboardMutation.mutate(payload);
  };

  const handleSuspendConfirm = () => {
    if (!suspendTarget) return;
    const payload: { id: string; action: 'suspend'; reason?: string } = {
      id: suspendTarget.id,
      action: 'suspend',
    };
    if (suspensionReason.trim()) {
      payload.reason = suspensionReason.trim();
    }
    statusMutation.mutate(payload);
  };

  const handleReactivate = (target: PortalRestaurantItem) => {
    statusMutation.mutate({
      id: target.id,
      action: 'reactivate',
    });
  };

  const handleDelete = (target: PortalRestaurantItem) => {
    setDeleteTarget(target);
  };

  const handleDeleteConfirm = () => {
    if (!deleteTarget) return;
    deleteMutation.mutate(deleteTarget.id);
  };

  const isSuperAdmin = user?.role === 'super_admin';

  return (
    <div className="space-y-6 max-w-7xl font-sans">
      {/* Header */}
      <SlideUp>
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 bg-white dark:bg-stone-900 p-5 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xs transition-colors duration-200">
          <div>
            <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
              Restaurant Tenants
            </h1>
            <p className="mt-0.5 text-xs text-stone-500 dark:text-stone-400">
              Manage dining establishments, configure onboarding, and monitor account health.
            </p>
          </div>

          {isSuperAdmin && (
            <div className="flex items-center gap-2">
              <MotionButton
                variant="primary"
                size="sm"
                onClick={() => {
                  resetForm();
                  setIsOnboardModalOpen(true);
                }}
                className="flex items-center gap-1.5 bg-stone-900 hover:bg-black text-white dark:bg-white dark:hover:bg-stone-100 dark:text-stone-900 px-3 py-1.5 text-xs font-medium rounded-lg shadow-2xs transition-all"
                aria-label="Onboard New Restaurant"
              >
                <HugeiconsIcon
                  icon={Add01Icon}
                  className="w-3.5 h-3.5 text-white dark:text-stone-900"
                />
                <span>Onboard Restaurant</span>
              </MotionButton>
            </div>
          )}
        </div>
      </SlideUp>

      {/* Search & Status Filters */}
      <SlideUp delay={50}>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-white dark:bg-stone-900 p-2.5 rounded-xl border border-stone-200/80 dark:border-stone-800 shadow-2xs transition-colors duration-200">
          <div className="relative flex-1 max-w-md">
            <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-stone-400 dark:text-stone-500">
              <HugeiconsIcon icon={Search01Icon} className="w-3.5 h-3.5" />
            </div>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by restaurant name or slug..."
              className="w-full pl-8 pr-3 py-1 text-xs rounded-xl border border-stone-200/90 hover:border-stone-300 dark:border-stone-700 dark:hover:border-stone-600 bg-stone-50/70 dark:bg-stone-800/60 focus:bg-white dark:focus:bg-stone-800 focus:border-stone-400 dark:focus:border-stone-500 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.04)] outline-none transition-all duration-200 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 h-8"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'active', label: 'Active' },
                  { id: 'grace_period', label: 'Grace Period' },
                  { id: 'past_due', label: 'Past Due' },
                  { id: 'unpaid', label: 'Unpaid' },
                  { id: 'suspended', label: 'Suspended' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${
                    statusFilter === tab.id
                      ? 'bg-stone-900 dark:bg-white text-white dark:text-stone-900 shadow-2xs'
                      : 'text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <select
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              className="px-2.5 py-1 text-xs rounded-md bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-300 font-medium focus:outline-none cursor-pointer h-7"
              aria-label="Filter by subscription plan tier"
            >
              <option value="all">All Plans</option>
              <option value="unpaid">Unpaid / Pending Plan</option>
              {plansData?.plans.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (₹{p.priceInr})
                </option>
              ))}
            </select>
          </div>
        </div>
      </SlideUp>

      {/* Loading & Error States */}
      {isLoading && (
        <div className="p-8 text-center text-stone-400 dark:text-stone-500 text-xs bg-white dark:bg-stone-900 rounded-xl border border-stone-200/70 dark:border-stone-800">
          Loading restaurants directory...
        </div>
      )}

      {isError && (
        <div className="p-6 text-center bg-white dark:bg-stone-900 border border-red-200 dark:border-red-900 rounded-xl">
          <p className="text-xs font-medium text-red-700 dark:text-red-400">
            Failed to load restaurants.
          </p>
          <MotionButton
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            className="mt-3 text-xs text-stone-700 dark:text-stone-300 bg-white dark:bg-stone-900 border-stone-200 dark:border-stone-700"
          >
            Retry
          </MotionButton>
        </div>
      )}

      {/* Table */}
      {restaurantsData && (
        <SlideUp delay={100}>
          <div className="bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 rounded-xl overflow-hidden shadow-2xs transition-colors duration-200">
            {restaurantsData.restaurants.length === 0 ? (
              <div className="p-10 text-center text-xs text-stone-400 dark:text-stone-500">
                No restaurant establishments found matching your filter criteria.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-stone-50/80 dark:bg-stone-800/80 text-stone-500 dark:text-stone-400 border-b border-stone-200 dark:border-stone-800 text-[11px] uppercase tracking-wider font-semibold">
                    <tr>
                      <th className="py-2.5 px-4">Establishment</th>
                      <th className="py-2.5 px-4">Slug / Identifier</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4">Created At</th>
                      <th className="py-2.5 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-stone-100 dark:divide-stone-800">
                    {restaurantsData.restaurants.map((rest) => (
                      <tr
                        key={rest.id}
                        tabIndex={0}
                        onClick={() => setSelectedRestaurantId(rest.id)}
                        onKeyDown={(e) => {
                          if (
                            e.target === e.currentTarget &&
                            (e.key === 'Enter' || e.key === ' ')
                          ) {
                            e.preventDefault();
                            setSelectedRestaurantId(rest.id);
                          }
                        }}
                        className="hover:bg-stone-50/80 dark:hover:bg-stone-800/60 transition-colors cursor-pointer group focus:outline-none focus-visible:bg-stone-50/80 dark:focus-visible:bg-stone-800/60"
                        title="Click to view full restaurant details"
                      >
                        <td className="py-3 px-4 font-medium text-stone-900 dark:text-stone-100">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-lg bg-stone-100 dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700 flex items-center justify-center text-stone-700 dark:text-stone-300 shrink-0 group-hover:border-stone-400 dark:group-hover:border-stone-500 transition-colors">
                              <HugeiconsIcon icon={Store01Icon} className="w-3.5 h-3.5" />
                            </div>
                            <div>
                              <span className="block font-semibold text-stone-900 dark:text-stone-100 group-hover:text-emerald-700 dark:group-hover:text-emerald-400 transition-colors">
                                {rest.name}
                              </span>
                              <span className="text-[10px] text-stone-400 dark:text-stone-500 block truncate max-w-xs font-mono">
                                {rest.googleReviewUrl}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-4 font-mono text-stone-600 dark:text-stone-300">
                          <span className="px-2 py-0.5 rounded-md bg-stone-50 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-[11px]">
                            {rest.slug}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          {(() => {
                            const statusMeta = resolveRestaurantStatusMeta(rest);
                            return (
                              <div className="flex flex-col gap-0.5">
                                <Badge variant={statusMeta.variant}>{statusMeta.label}</Badge>
                                {statusMeta.detail && (
                                  <span
                                    className={`text-[10px] truncate max-w-xs ${
                                      statusMeta.label === 'Unpaid' ||
                                      statusMeta.label === 'Grace Period'
                                        ? 'text-amber-600 dark:text-amber-400 font-medium'
                                        : statusMeta.label === 'Past Due'
                                          ? 'text-rose-600 dark:text-rose-400 font-medium'
                                          : 'text-stone-400 dark:text-stone-500 font-mono'
                                    }`}
                                  >
                                    {statusMeta.detail}
                                  </span>
                                )}
                              </div>
                            );
                          })()}
                        </td>
                        <td className="py-3 px-4 text-stone-500 dark:text-stone-400 font-mono text-[11px]">
                          {new Date(rest.createdAt).toISOString().slice(0, 10)}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            {/* Impersonate button */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenImpersonate(rest);
                              }}
                              className="px-2 py-1 rounded-md text-[11px] font-medium bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 transition-colors flex items-center gap-1 cursor-pointer"
                              title="Support Impersonation"
                            >
                              <HugeiconsIcon icon={UserCheck01Icon} className="w-3 h-3" />
                              <span>Impersonate</span>
                            </button>

                            {isSuperAdmin && (
                              <>
                                {rest.isSuspended ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleReactivate(rest);
                                    }}
                                    className="cursor-pointer px-2 py-1 rounded-md text-[11px] font-medium bg-emerald-500/10 hover:bg-emerald-500/20 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-500/20 dark:border-emerald-800 transition-colors"
                                  >
                                    Reactivate
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSuspendTarget(rest);
                                    }}
                                    className="cursor-pointer px-2 py-1 rounded-md text-[11px] font-medium bg-amber-500/10 hover:bg-amber-500/20 dark:bg-amber-950/40 dark:hover:bg-amber-900/60 text-amber-800 dark:text-amber-300 border border-amber-500/20 dark:border-amber-800 transition-colors"
                                  >
                                    Suspend
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    handleDelete(rest);
                                  }}
                                  className="cursor-pointer px-2 py-1 rounded-md text-[11px] font-medium bg-rose-500/10 hover:bg-rose-500/20 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 text-rose-800 dark:text-rose-300 border border-rose-500/20 dark:border-rose-800 transition-colors"
                                >
                                  Delete
                                </button>
                              </>
                            )}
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
      )}

      {/* Onboard Restaurant Modal */}
      {isOnboardModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/40 dark:bg-black/70 backdrop-blur-xs animate-fade-in font-sans">
            <FadeIn>
              <div className="bg-white dark:bg-stone-900 rounded-xl max-w-lg w-full border border-stone-200/90 dark:border-stone-800 shadow-xl overflow-hidden transition-colors duration-200">
                <div className="p-4 border-b border-stone-200/70 dark:border-stone-800 flex items-center justify-between">
                  <div>
                    <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                      Onboard New Restaurant
                    </h2>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                      Provisions establishment, root table QR, and initial owner user.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsOnboardModalOpen(false)}
                    className="cursor-pointer p-1 rounded-lg text-stone-400 dark:text-stone-500 hover:text-stone-700 dark:hover:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                    aria-label="Close modal"
                  >
                    <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" />
                  </button>
                </div>

                <form
                  onSubmit={handleOnboardSubmit}
                  className="p-5 space-y-4 max-h-[75vh] overflow-y-auto"
                >
                  {onboardError && (
                    <div className="p-2.5 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-lg text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                      <HugeiconsIcon
                        icon={AlertCircleIcon}
                        className="w-4 h-4 text-red-500 shrink-0 mt-0.5"
                      />
                      <span>{onboardError}</span>
                    </div>
                  )}

                  <div className="space-y-3">
                    {/* 1. Establishment Type */}
                    <div>
                      <label className="block text-[11px] font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                        Establishment Type *
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                        {establishmentTypes.map((type) => (
                          <button
                            key={type.id}
                            type="button"
                            onClick={() => setFormType(type.id)}
                            className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border text-left transition-colors cursor-pointer ${
                              formType === type.id
                                ? 'bg-stone-900 text-white dark:bg-white dark:text-stone-900 border-transparent shadow-xs'
                                : 'bg-stone-50 dark:bg-stone-800/60 text-stone-700 dark:text-stone-300 border-stone-200 dark:border-stone-700 hover:border-stone-300'
                            }`}
                          >
                            {type.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 2. Restaurant Profile */}
                    <div className="pt-2 border-t border-stone-100 dark:border-stone-800 space-y-2.5">
                      <h3 className="text-[10px] font-bold text-stone-400 dark:text-stone-500 uppercase tracking-wider">
                        Restaurant Profile
                      </h3>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-stone-700 dark:text-stone-300 mb-1">
                            Restaurant Legal Name *
                          </label>
                          <input
                            type="text"
                            required
                            value={formName}
                            onChange={(e) => handleNameChange(e.target.value)}
                            placeholder="e.g. The Bombay Canteen"
                            className="w-full px-3 py-1.5 text-xs rounded-xl border border-stone-200/90 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 bg-stone-50/70 dark:bg-stone-800/60 focus:bg-white dark:focus:bg-stone-800 focus:border-stone-400 dark:focus:border-stone-500 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.04)] dark:focus:shadow-[0_0_0_3px_rgba(255,255,255,0.04)] outline-none transition-all duration-200 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 h-8.5"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-stone-700 dark:text-stone-300 mb-1">
                            URL Slug
                          </label>
                          <input
                            type="text"
                            value={formSlug}
                            onChange={(e) =>
                              setFormSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))
                            }
                            placeholder="Auto-derived if blank"
                            className="w-full px-3 py-1.5 text-xs font-mono rounded-xl border border-stone-200/90 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 bg-stone-50/70 dark:bg-stone-800/60 focus:bg-white dark:focus:bg-stone-800 focus:border-stone-400 dark:focus:border-stone-500 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.04)] dark:focus:shadow-[0_0_0_3px_rgba(255,255,255,0.04)] outline-none transition-all duration-200 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 h-8.5"
                          />
                        </div>
                      </div>

                      {/* City, State, Country Grid */}
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[11px] font-medium text-stone-700 dark:text-stone-300 mb-1">
                            City
                          </label>
                          <input
                            type="text"
                            value={formCity}
                            onChange={(e) => setFormCity(e.target.value)}
                            placeholder="e.g. Mumbai"
                            className="w-full px-3 py-1.5 text-xs rounded-xl border border-stone-200/90 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 bg-stone-50/70 dark:bg-stone-800/60 focus:bg-white dark:focus:bg-stone-800 focus:border-stone-400 dark:focus:border-stone-500 outline-none transition-all duration-200 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 h-8.5"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-stone-700 dark:text-stone-300 mb-1">
                            State
                          </label>
                          <input
                            type="text"
                            value={formState}
                            onChange={(e) => setFormState(e.target.value)}
                            placeholder="e.g. Maharashtra"
                            className="w-full px-3 py-1.5 text-xs rounded-xl border border-stone-200/90 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 bg-stone-50/70 dark:bg-stone-800/60 focus:bg-white dark:focus:bg-stone-800 focus:border-stone-400 dark:focus:border-stone-500 outline-none transition-all duration-200 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 h-8.5"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-stone-700 dark:text-stone-300 mb-1">
                            Country
                          </label>
                          <input
                            type="text"
                            value={formCountry}
                            onChange={(e) => setFormCountry(e.target.value)}
                            placeholder="e.g. India"
                            className="w-full px-3 py-1.5 text-xs rounded-xl border border-stone-200/90 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 bg-stone-50/70 dark:bg-stone-800/60 focus:bg-white dark:focus:bg-stone-800 focus:border-stone-400 dark:focus:border-stone-500 outline-none transition-all duration-200 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 h-8.5"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-stone-700 dark:text-stone-300 mb-1">
                          Google Review Write URL (Optional)
                        </label>
                        <input
                          type="url"
                          value={formReviewUrl}
                          onChange={(e) => setFormReviewUrl(e.target.value)}
                          placeholder="https://maps.app.goo.gl/... (optional)"
                          className="w-full px-3 py-1.5 text-xs rounded-xl border border-stone-200/90 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 bg-stone-50/70 dark:bg-stone-800/60 focus:bg-white dark:focus:bg-stone-800 focus:border-stone-400 dark:focus:border-stone-500 outline-none transition-all duration-200 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 h-8.5"
                        />
                      </div>
                    </div>

                    {/* 3. Initial Admin Credentials */}
                    <div className="space-y-2.5 pt-3 border-t border-stone-100 dark:border-stone-800">
                      <h3 className="text-[10px] font-bold text-stone-400 dark:text-stone-500 uppercase tracking-wider">
                        Initial Owner Account
                      </h3>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-stone-700 dark:text-stone-300 mb-1">
                            Owner Full Name *
                          </label>
                          <input
                            type="text"
                            required
                            value={formOwnerName}
                            onChange={(e) => setFormOwnerName(e.target.value)}
                            placeholder="e.g. Sameer Seth"
                            className="w-full px-3 py-1.5 text-xs rounded-xl border border-stone-200/90 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 bg-stone-50/70 dark:bg-stone-800/60 focus:bg-white dark:focus:bg-stone-800 focus:border-stone-400 dark:focus:border-stone-500 outline-none transition-all duration-200 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 h-8.5"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-stone-700 dark:text-stone-300 mb-1">
                            Owner Email *
                          </label>
                          <input
                            type="email"
                            required
                            value={formOwnerEmail}
                            onChange={(e) => setFormOwnerEmail(e.target.value)}
                            placeholder="owner@establishment.com"
                            className="w-full px-3 py-1.5 text-xs rounded-xl border border-stone-200/90 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 bg-stone-50/70 dark:bg-stone-800/60 focus:bg-white dark:focus:bg-stone-800 focus:border-stone-400 dark:focus:border-stone-500 outline-none transition-all duration-200 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 h-8.5"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] font-medium text-stone-700 dark:text-stone-300 mb-1">
                            Password *
                          </label>
                          <input
                            type="password"
                            required
                            minLength={8}
                            value={formOwnerPassword}
                            onChange={(e) => setFormOwnerPassword(e.target.value)}
                            placeholder="At least 8 chars"
                            className="w-full px-3 py-1.5 text-xs rounded-xl border border-stone-200/90 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 bg-stone-50/70 dark:bg-stone-800/60 focus:bg-white dark:focus:bg-stone-800 focus:border-stone-400 dark:focus:border-stone-500 outline-none transition-all duration-200 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 h-8.5"
                          />
                        </div>

                        <div>
                          <label className="block text-[11px] font-medium text-stone-700 dark:text-stone-300 mb-1">
                            Confirm Password *
                          </label>
                          <input
                            type="password"
                            required
                            minLength={8}
                            value={formOwnerConfirmPassword}
                            onChange={(e) => setFormOwnerConfirmPassword(e.target.value)}
                            placeholder="Re-enter password"
                            className="w-full px-3 py-1.5 text-xs rounded-xl border border-stone-200/90 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 bg-stone-50/70 dark:bg-stone-800/60 focus:bg-white dark:focus:bg-stone-800 focus:border-stone-400 dark:focus:border-stone-500 outline-none transition-all duration-200 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 h-8.5"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="pt-3 flex items-center justify-end gap-2 border-t border-stone-100 dark:border-stone-800">
                    <MotionButton
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setIsOnboardModalOpen(false)}
                      className="px-3 py-1.5 text-xs text-stone-700 dark:text-stone-300 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-700/80 transition-colors"
                    >
                      Cancel
                    </MotionButton>
                    <MotionButton
                      type="submit"
                      variant="primary"
                      size="sm"
                      disabled={onboardMutation.isPending}
                      className="bg-stone-900 hover:bg-black text-white dark:bg-white dark:hover:bg-stone-100 dark:text-stone-900 px-3.5 py-1.5 text-xs font-medium rounded-lg shadow-2xs transition-all"
                    >
                      {onboardMutation.isPending ? 'Provisioning...' : 'Provision Restaurant'}
                    </MotionButton>
                  </div>
                </form>
              </div>
            </FadeIn>
          </div>,
          document.body,
        )}

      {/* Suspend Confirmation Modal */}
      {suspendTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/40 dark:bg-black/70 backdrop-blur-xs animate-fade-in font-sans">
            <FadeIn>
              <div className="bg-white dark:bg-stone-900 rounded-xl max-w-md w-full border border-stone-200/90 dark:border-stone-800 shadow-xl overflow-hidden p-5 space-y-3.5 transition-colors duration-200">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-amber-500/10 dark:bg-amber-950/40 border border-amber-500/20 dark:border-amber-900 flex items-center justify-center text-amber-700 dark:text-amber-400 shrink-0">
                    <HugeiconsIcon icon={AlertCircleIcon} className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                      Suspend &quot;{suspendTarget.name}&quot;
                    </h3>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                      Suspension will immediately disable customer QR placards.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Reason for Suspension (Optional)
                  </label>
                  <textarea
                    rows={2}
                    value={suspensionReason}
                    onChange={(e) => setSuspensionReason(e.target.value)}
                    placeholder="e.g. Overdue payment on flat monthly plan, temporary operational shutdown..."
                    className="w-full px-3 py-1.5 text-xs rounded-xl border border-stone-200/90 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 bg-stone-50/70 dark:bg-stone-800/60 focus:bg-white dark:focus:bg-stone-800 focus:border-stone-400 dark:focus:border-stone-500 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.04)] outline-none transition-all duration-200 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 resize-none"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                  <MotionButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setSuspendTarget(null)}
                    className="px-3 py-1.5 text-xs text-stone-700 dark:text-stone-300 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-700/80 transition-colors"
                  >
                    Cancel
                  </MotionButton>
                  <MotionButton
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={handleSuspendConfirm}
                    disabled={statusMutation.isPending}
                    className="bg-amber-600 hover:bg-amber-700 text-white px-3.5 py-1.5 text-xs font-medium rounded-lg shadow-2xs transition-all"
                  >
                    {statusMutation.isPending ? 'Suspending...' : 'Confirm Suspension'}
                  </MotionButton>
                </div>
              </div>
            </FadeIn>
          </div>,
          document.body,
        )}

      {/* Delete Restaurant Confirmation Modal */}
      {deleteTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-restaurant-dialog-title"
            className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/40 dark:bg-black/70 backdrop-blur-xs animate-fade-in font-sans"
          >
            <FadeIn>
              <div className="bg-white dark:bg-stone-900 rounded-xl max-w-md w-full border border-stone-200/90 dark:border-stone-800 shadow-xl overflow-hidden p-5 space-y-3.5 transition-colors duration-200">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-rose-500/10 dark:bg-rose-950/40 border border-rose-500/20 dark:border-rose-900 flex items-center justify-center text-rose-700 dark:text-rose-400 shrink-0">
                    <HugeiconsIcon icon={Delete02Icon} className="w-4 h-4" />
                  </div>
                  <div>
                    <h3
                      id="delete-restaurant-dialog-title"
                      className="text-sm font-semibold text-stone-900 dark:text-stone-100"
                    >
                      Delete &quot;{deleteTarget.name}&quot;?
                    </h3>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                      This will permanently delete this restaurant and all associated data.
                    </p>
                  </div>
                </div>

                <div className="p-2.5 bg-rose-500/10 dark:bg-rose-950/40 border border-rose-500/20 dark:border-rose-900 rounded-lg text-xs text-rose-800 dark:text-rose-300 space-y-1">
                  <p className="font-semibold flex items-center gap-1.5 text-[11px]">
                    <HugeiconsIcon
                      icon={AlertCircleIcon}
                      className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0"
                    />
                    <span>Destructive Action Warning</span>
                  </p>
                  <p className="text-[10px] leading-relaxed text-rose-700 dark:text-rose-400">
                    Deleting this restaurant will permanently purge all staff, dining tables, QR
                    codes, and subscriptions, and immediately log out any active admin sessions.
                  </p>
                </div>

                <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                  <MotionButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setDeleteTarget(null)}
                    className="px-3 py-1.5 text-xs text-stone-700 dark:text-stone-300 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-700/80 transition-colors"
                  >
                    Cancel
                  </MotionButton>
                  <MotionButton
                    type="button"
                    variant="primary"
                    size="sm"
                    onClick={handleDeleteConfirm}
                    disabled={deleteMutation.isPending}
                    className="bg-rose-600 hover:bg-rose-700 text-white px-3.5 py-1.5 text-xs font-medium rounded-lg shadow-2xs transition-all"
                  >
                    {deleteMutation.isPending ? 'Deleting...' : 'Delete Restaurant'}
                  </MotionButton>
                </div>
              </div>
            </FadeIn>
          </div>,
          document.body,
        )}

      {/* Support Impersonation Modal */}
      {impersonateTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/40 dark:bg-black/70 backdrop-blur-xs animate-fade-in font-sans">
            <FadeIn>
              <div className="bg-white dark:bg-stone-900 rounded-xl max-w-md w-full border border-stone-200/90 dark:border-stone-800 shadow-xl overflow-hidden p-5 space-y-3.5 transition-colors duration-200">
                <div>
                  <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                    {impersonationStatus === 'pending'
                      ? 'Waiting for Restaurant Approval'
                      : impersonationStatus === 'approved'
                        ? 'Support Access Approved'
                        : impersonationStatus === 'declined'
                          ? 'Support Access Declined'
                          : impersonationStatus === 'expired'
                            ? 'Support Request Expired'
                            : `Request Support Access: "${impersonateTarget.name}"`}
                  </h3>
                  <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-0.5">
                    {impersonationStatus === 'pending'
                      ? 'Consent prompt sent to restaurant administrator.'
                      : impersonationStatus === 'approved'
                        ? 'Consent verified. Ready to launch delegated session.'
                        : impersonationStatus === 'declined'
                          ? 'The restaurant declined this impersonation session.'
                          : impersonationStatus === 'expired'
                            ? 'The 5-minute approval window has expired.'
                            : 'Requires approval from the restaurant administrator.'}
                  </p>
                </div>

                {/* State: IDLE */}
                {impersonationStatus === 'idle' && (
                  <>
                    <div className="p-2.5 bg-amber-500/10 dark:bg-amber-950/40 border border-amber-500/20 dark:border-amber-900 rounded-lg text-xs text-amber-800 dark:text-amber-300 space-y-1">
                      <p className="font-semibold text-[11px]">
                        <span>Restaurant Consent Protocol</span>
                      </p>
                      <p className="text-[10px] leading-relaxed text-amber-700 dark:text-amber-400">
                        When you send this request, a real-time prompt will appear on the
                        restaurant&apos;s active admin console. Access is granted only after an
                        administrator approves.
                      </p>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-stone-700 dark:text-stone-300 mb-1">
                        Support Ticket Reference / Reason (Optional)
                      </label>
                      <input
                        type="text"
                        value={impersonateReason}
                        onChange={(e) => setImpersonateReason(e.target.value)}
                        placeholder="e.g. Ticket #4021 - Staff onboarding assistance"
                        className="w-full px-3 py-1.5 text-xs rounded-xl border border-stone-200/90 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 bg-stone-50/70 dark:bg-stone-800/60 focus:bg-white dark:focus:bg-stone-800 focus:border-stone-400 dark:focus:border-stone-500 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.04)] dark:focus:shadow-[0_0_0_3px_rgba(255,255,255,0.04)] outline-none transition-all duration-200 h-8.5 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500"
                      />
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                      <MotionButton
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={resetImpersonationState}
                        className="px-3 py-1.5 text-xs text-stone-700 dark:text-stone-300 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-700/80 transition-colors"
                      >
                        Cancel
                      </MotionButton>
                      <MotionButton
                        type="button"
                        variant="primary"
                        size="sm"
                        onClick={handleImpersonateConfirm}
                        disabled={createImpersonationRequestMutation.isPending}
                        className="bg-stone-900 hover:bg-black text-white dark:bg-white dark:hover:bg-stone-100 dark:text-stone-900 px-3.5 py-1.5 text-xs font-medium rounded-lg shadow-2xs transition-all"
                      >
                        {createImpersonationRequestMutation.isPending
                          ? 'Sending Request...'
                          : 'Send Request to Restaurant'}
                      </MotionButton>
                    </div>
                  </>
                )}

                {/* State: PENDING */}
                {impersonationStatus === 'pending' && (
                  <div className="space-y-4 py-2">
                    <div className="p-4 rounded-xl bg-stone-50 dark:bg-stone-800/50 border border-stone-200 dark:border-stone-700 flex flex-col items-center justify-center text-center space-y-3">
                      <div className="w-10 h-10 rounded-full border-2 border-stone-300 border-t-stone-900 dark:border-stone-600 dark:border-t-stone-100 animate-spin" />
                      <div>
                        <p className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                          Waiting for Restaurant Approval...
                        </p>
                        <p className="text-[11px] text-stone-500 dark:text-stone-400 mt-1 max-w-xs">
                          A consent popup is currently displayed on the restaurant admin console for
                          &quot;{impersonateTarget.name}&quot;.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                      <MotionButton
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={resetImpersonationState}
                        className="px-3 py-1.5 text-xs text-stone-700 dark:text-stone-300 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-700/80 transition-colors"
                      >
                        Cancel Request
                      </MotionButton>
                    </div>
                  </div>
                )}

                {/* State: APPROVED */}
                {impersonationStatus === 'approved' && (
                  <div className="space-y-4 py-2">
                    <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 flex items-start gap-3">
                      <HugeiconsIcon
                        icon={CheckmarkCircle02Icon}
                        className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5"
                      />
                      <div className="text-xs text-emerald-900 dark:text-emerald-200">
                        <p className="font-semibold">Access Granted by Restaurant</p>
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-0.5">
                          The restaurant administrator approved your support session. Your temporary
                          session token has been generated.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-stone-100 dark:border-stone-800">
                      <MotionButton
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={resetImpersonationState}
                        className="px-3 py-1.5 text-xs text-stone-700 dark:text-stone-300 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-700/80 transition-colors"
                      >
                        Close
                      </MotionButton>
                      <MotionButton
                        type="button"
                        variant="primary"
                        size="sm"
                        onClick={handleLaunchSession}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-1.5 text-xs font-semibold rounded-lg shadow-xs transition-colors flex items-center gap-1.5"
                      >
                        <span>Launch Admin Session</span>
                      </MotionButton>
                    </div>
                  </div>
                )}

                {/* State: DECLINED */}
                {impersonationStatus === 'declined' && (
                  <div className="space-y-4 py-2">
                    <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-start gap-3">
                      <HugeiconsIcon
                        icon={Cancel01Icon}
                        className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5"
                      />
                      <div className="text-xs text-red-900 dark:text-red-200">
                        <p className="font-semibold">Request Declined</p>
                        <p className="text-[11px] text-red-700 dark:text-red-400 mt-0.5">
                          The restaurant administrator declined this support access request.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end pt-2 border-t border-stone-100 dark:border-stone-800">
                      <MotionButton
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={resetImpersonationState}
                        className="px-3 py-1.5 text-xs text-stone-700 dark:text-stone-300 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-700/80 transition-colors"
                      >
                        Dismiss
                      </MotionButton>
                    </div>
                  </div>
                )}

                {/* State: EXPIRED */}
                {impersonationStatus === 'expired' && (
                  <div className="space-y-4 py-2">
                    <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 flex items-start gap-3">
                      <HugeiconsIcon
                        icon={AlertCircleIcon}
                        className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5"
                      />
                      <div className="text-xs text-amber-900 dark:text-amber-200">
                        <p className="font-semibold">Request Timed Out</p>
                        <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-0.5">
                          The support access request expired after 5 minutes without a response.
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-end pt-2 border-t border-stone-100 dark:border-stone-800">
                      <MotionButton
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={resetImpersonationState}
                        className="px-3 py-1.5 text-xs text-stone-700 dark:text-stone-300 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-700/80 transition-colors"
                      >
                        Dismiss
                      </MotionButton>
                    </div>
                  </div>
                )}
              </div>
            </FadeIn>
          </div>,
          document.body,
        )}

      {/* Restaurant Details Slide-Over Drawer */}
      {selectedRestaurantId &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[190] flex cursor-pointer justify-end bg-stone-900/40 dark:bg-black/70 backdrop-blur-xs animate-fade-in font-sans"
            onClick={() => setSelectedRestaurantId(null)}
          >
            <div
              className="w-full max-w-2xl cursor-default bg-white dark:bg-stone-900 h-full shadow-2xl border-l border-stone-200 dark:border-stone-800 flex flex-col overflow-hidden animate-slide-left"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Drawer Header */}
              <div className="p-4 sm:p-5 border-b border-stone-200/80 dark:border-stone-800 flex items-center justify-between bg-stone-50/50 dark:bg-stone-900/50">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-stone-900 dark:bg-stone-100 text-white dark:text-stone-900 flex items-center justify-center font-bold text-sm shadow-xs shrink-0">
                    {detailsData?.restaurant.name
                      ? detailsData.restaurant.name.charAt(0).toUpperCase()
                      : 'R'}
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-bold text-stone-900 dark:text-stone-100 leading-tight">
                        {detailsData?.restaurant.name || 'Restaurant Details'}
                      </h2>
                      {detailsData?.restaurant &&
                        (() => {
                          const headerStatus = resolveRestaurantStatusMeta({
                            ...detailsData.restaurant,
                            subscriptionStatus:
                              detailsData.restaurant.subscriptionStatus ??
                              detailsData.subscription?.status,
                            lifecycleStage:
                              detailsData.restaurant.lifecycleStage ??
                              detailsData.subscription?.lifecycleStage,
                            inGracePeriod:
                              detailsData.restaurant.inGracePeriod ??
                              detailsData.subscription?.inGracePeriod,
                            gracePeriodEndsAt:
                              detailsData.restaurant.gracePeriodEndsAt ??
                              detailsData.subscription?.gracePeriodEndsAt,
                            currentPeriodEnd:
                              detailsData.restaurant.currentPeriodEnd ??
                              detailsData.subscription?.currentPeriodEnd,
                          });
                          return <Badge variant={headerStatus.variant}>{headerStatus.label}</Badge>;
                        })()}
                    </div>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span className="font-mono text-xs text-stone-500 dark:text-stone-400">
                        {detailsData?.restaurant.slug}
                      </span>
                      <span className="text-stone-300 dark:text-stone-700">•</span>
                      <span className="text-xs text-stone-400 dark:text-stone-500">
                        ID: {selectedRestaurantId.slice(0, 8)}...
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {detailsData?.restaurant && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = detailsData.restaurant;
                        setSelectedRestaurantId(null);
                        handleOpenImpersonate(target);
                      }}
                      className="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-800 dark:text-stone-200 transition-colors flex items-center gap-1.5 cursor-pointer shadow-2xs"
                      title="Impersonate Restaurant"
                    >
                      <HugeiconsIcon icon={UserCheck01Icon} className="w-3.5 h-3.5" />
                      <span>Impersonate</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedRestaurantId(null)}
                    className="cursor-pointer p-1.5 rounded-lg text-stone-400 dark:text-stone-500 hover:text-stone-700 dark:hover:text-stone-300 hover:bg-stone-100 dark:hover:bg-stone-800 transition-colors"
                    aria-label="Close drawer"
                  >
                    <HugeiconsIcon icon={Cancel01Icon} className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Drawer Body */}
              <div className="flex-1 overflow-y-auto p-5 space-y-6">
                {isDetailsLoading && (
                  <div className="space-y-4 animate-pulse">
                    <div className="h-24 bg-stone-100 dark:bg-stone-800 rounded-xl" />
                    <div className="h-32 bg-stone-100 dark:bg-stone-800 rounded-xl" />
                    <div className="h-28 bg-stone-100 dark:bg-stone-800 rounded-xl" />
                  </div>
                )}

                {isDetailsError && (
                  <div className="p-4 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl text-xs text-red-700 dark:text-red-300 flex items-start gap-3">
                    <HugeiconsIcon
                      icon={AlertCircleIcon}
                      className="w-5 h-5 text-red-500 shrink-0"
                    />
                    <div className="space-y-1">
                      <p className="font-semibold">Failed to load restaurant details</p>
                      <p>There was an error communicating with the glup API server.</p>
                      <button
                        type="button"
                        onClick={() => refetchDetails()}
                        className="cursor-pointer mt-2 px-3 py-1 bg-red-100 hover:bg-red-200 dark:bg-red-900 text-red-800 dark:text-red-200 rounded-md font-medium"
                      >
                        Retry
                      </button>
                    </div>
                  </div>
                )}

                {detailsData && (
                  <>
                    {/* Suspended Alert */}
                    {detailsData.restaurant.isSuspended && (
                      <div className="p-3 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 rounded-xl flex items-start gap-2.5 text-xs text-red-800 dark:text-red-200">
                        <HugeiconsIcon
                          icon={AlertCircleIcon}
                          className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5"
                        />
                        <div>
                          <span className="font-semibold block">
                            Account Administratively Suspended
                          </span>
                          <span className="text-[11px] text-red-700 dark:text-red-300">
                            {detailsData.restaurant.suspensionReason ||
                              'No reason recorded for this suspension.'}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Section 1: Live Operational Telemetry */}
                    <div>
                      <h3 className="text-xs font-bold text-stone-400 dark:text-stone-500 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                        <HugeiconsIcon icon={Coins01Icon} className="w-3.5 h-3.5" />
                        <span>Operational & Telemetry Metrics</span>
                      </h3>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200/70 dark:border-stone-800">
                          <span className="text-[11px] text-stone-500 dark:text-stone-400 block font-medium">
                            Active Staff
                          </span>
                          <span className="text-xl font-bold text-stone-900 dark:text-stone-100 mt-1 block">
                            {detailsData.stats.staffCount}
                          </span>
                        </div>
                        <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200/70 dark:border-stone-800">
                          <span className="text-[11px] text-stone-500 dark:text-stone-400 block font-medium">
                            Dining Tables
                          </span>
                          <span className="text-xl font-bold text-stone-900 dark:text-stone-100 mt-1 block">
                            {detailsData.stats.tablesCount}
                          </span>
                        </div>
                        <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200/70 dark:border-stone-800">
                          <span className="text-[11px] text-stone-500 dark:text-stone-400 block font-medium">
                            Active QR Codes
                          </span>
                          <span className="text-xl font-bold text-stone-900 dark:text-stone-100 mt-1 block">
                            {detailsData.stats.qrTokensCount}
                          </span>
                        </div>
                        <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200/70 dark:border-stone-800">
                          <span className="text-[11px] text-stone-500 dark:text-stone-400 block font-medium">
                            Tips Initiated
                          </span>
                          <span className="text-xl font-bold text-stone-900 dark:text-stone-100 mt-1 block">
                            {detailsData.stats.tipsCount}
                          </span>
                          <span className="text-[10px] text-stone-400 dark:text-stone-500 font-mono">
                            Vol: ₹{detailsData.stats.totalTipsAmountInr.toLocaleString('en-IN')}
                          </span>
                        </div>
                        <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200/70 dark:border-stone-800">
                          <span className="text-[11px] text-stone-500 dark:text-stone-400 block font-medium">
                            Review Taps
                          </span>
                          <span className="text-xl font-bold text-stone-900 dark:text-stone-100 mt-1 block">
                            {detailsData.stats.reviewClicksCount}
                          </span>
                        </div>
                        <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200/70 dark:border-stone-800">
                          <span className="text-[11px] text-stone-500 dark:text-stone-400 block font-medium">
                            Invoices Billed
                          </span>
                          <span className="text-xl font-bold text-stone-900 dark:text-stone-100 mt-1 block">
                            {detailsData.stats.invoicesCount}
                          </span>
                          <span className="text-[10px] text-stone-400 dark:text-stone-500 font-mono">
                            Total: ₹{detailsData.stats.totalBilledInr.toLocaleString('en-IN')}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Section 2: Account Owner & Admin */}
                    <div>
                      <h3 className="text-xs font-bold text-stone-400 dark:text-stone-500 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                        <HugeiconsIcon icon={UserCheck01Icon} className="w-3.5 h-3.5" />
                        <span>Primary Account Owner</span>
                      </h3>
                      {detailsData.owner ? (
                        <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200/70 dark:border-stone-800 space-y-2.5">
                          <div className="flex items-center justify-between">
                            <div>
                              <span className="font-semibold text-stone-900 dark:text-stone-100 text-sm block">
                                {detailsData.owner.fullName}
                              </span>
                              <span className="text-xs text-stone-500 dark:text-stone-400 font-mono">
                                {detailsData.owner.email ?? '—'}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <Badge variant="neutral">{detailsData.owner.role}</Badge>
                            </div>
                          </div>
                          <div className="text-[11px] text-stone-400 dark:text-stone-500 pt-2 border-t border-stone-200/50 dark:border-stone-700/50 flex justify-between">
                            <span>User ID: {detailsData.owner.id}</span>
                            <span>
                              Joined: {new Date(detailsData.owner.createdAt).toLocaleDateString()}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="p-3 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200/70 dark:border-stone-800 text-xs text-stone-500">
                          No individual administrator account linked to this restaurant.
                        </div>
                      )}
                    </div>

                    {/* Section 3: Billing & Subscription */}
                    <div>
                      <div className="flex items-center justify-between mb-2.5">
                        <h3 className="text-xs font-bold text-stone-400 dark:text-stone-500 uppercase tracking-wider flex items-center gap-1.5">
                          <HugeiconsIcon icon={Invoice01Icon} className="w-3.5 h-3.5" />
                          <span>Subscription & Billing</span>
                        </h3>
                        {isSuperAdmin && (
                          <button
                            type="button"
                            onClick={() => {
                              const currentMods =
                                detailsData.subscription?.enabledModules &&
                                detailsData.subscription.enabledModules.length > 0
                                  ? detailsData.subscription.enabledModules
                                  : detailsData.restaurant.enabledModules &&
                                      detailsData.restaurant.enabledModules.length > 0
                                    ? detailsData.restaurant.enabledModules
                                    : (['tipping', 'reviews'] as PlanModuleKey[]);
                              setEntitlementModules(currentMods);
                              const dur = detailsData.subscription?.durationMonths;
                              setEntitlementDuration(
                                dur === 3 || dur === 6 || dur === 12 ? dur : 1,
                              );
                              setEntitlementCustomPrice('');
                              setEntitlementReason('');
                              setEntitlementTarget({
                                id: detailsData.restaurant.id,
                                name: detailsData.restaurant.name,
                              });
                            }}
                            className="cursor-pointer px-2.5 py-1 rounded-lg text-[11px] font-medium bg-stone-900 dark:bg-white text-white dark:text-stone-900 hover:bg-black dark:hover:bg-stone-200 transition-colors"
                          >
                            Customize Plan Modules
                          </button>
                        )}
                      </div>
                      <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200/70 dark:border-stone-800 space-y-3">
                        <div className="flex items-center justify-between">
                          <div>
                            <span className="font-semibold text-stone-900 dark:text-stone-100 text-sm block">
                              {detailsData.subscription?.planName || 'Unassigned / Custom'}
                            </span>
                            <span className="text-xs text-stone-500 dark:text-stone-400 font-mono">
                              Code: {detailsData.subscription?.planCode || 'custom'} • ₹
                              {detailsData.subscription?.priceInr ?? 0}
                            </span>
                          </div>
                          {(() => {
                            const subBadge = resolveSubscriptionCardBadge(detailsData.subscription);
                            return <Badge variant={subBadge.variant}>{subBadge.label}</Badge>;
                          })()}
                        </div>

                        {((detailsData.subscription?.enabledModules?.length ?? 0) > 0 ||
                          (detailsData.restaurant.enabledModules?.length ?? 0) > 0) && (
                          <div className="pt-2 border-t border-stone-200/50 dark:border-stone-700/50">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-400 dark:text-stone-500 block mb-1.5">
                              Enabled Modules
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {(
                                detailsData.subscription?.enabledModules ??
                                detailsData.restaurant.enabledModules ??
                                []
                              ).map((mod) => (
                                <span
                                  key={mod}
                                  className="px-2 py-0.5 rounded-full bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-700 text-[11px] font-medium text-stone-700 dark:text-stone-200"
                                >
                                  {MODULE_METADATA[mod]?.label ?? mod}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}

                        {detailsData.subscription && (
                          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-stone-200/50 dark:border-stone-700/50 text-[11px]">
                            <div>
                              <span className="text-stone-400 dark:text-stone-500 block">
                                Period Start
                              </span>
                              <span className="font-mono text-stone-700 dark:text-stone-300">
                                {new Date(
                                  detailsData.subscription.currentPeriodStart,
                                ).toLocaleDateString()}
                              </span>
                            </div>
                            <div>
                              <span className="text-stone-400 dark:text-stone-500 block">
                                Renewal / End
                              </span>
                              <span className="font-mono text-stone-700 dark:text-stone-300">
                                {new Date(
                                  detailsData.subscription.currentPeriodEnd,
                                ).toLocaleDateString()}
                              </span>
                            </div>
                            {detailsData.subscription.inGracePeriod &&
                              detailsData.subscription.gracePeriodEndsAt && (
                                <div className="col-span-2 pt-1 text-amber-600 dark:text-amber-400 font-medium">
                                  Grace window ends{' '}
                                  {new Date(
                                    detailsData.subscription.gracePeriodEndsAt,
                                  ).toLocaleString()}
                                </div>
                              )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Section 4: Guest Experience & App Config */}
                    <div>
                      <h3 className="text-xs font-bold text-stone-400 dark:text-stone-500 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                        <HugeiconsIcon icon={StarIcon} className="w-3.5 h-3.5" />
                        <span>Guest Experience Configuration</span>
                      </h3>
                      <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200/70 dark:border-stone-800 space-y-3">
                        <div className="grid grid-cols-2 gap-3">
                          <div className="flex items-center justify-between p-2 rounded-lg bg-white dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700">
                            <span className="text-xs font-medium text-stone-700 dark:text-stone-300">
                              Waitstaff Tipping
                            </span>
                            <Badge
                              variant={
                                detailsData.restaurant.tippingEnabled ? 'success' : 'neutral'
                              }
                            >
                              {detailsData.restaurant.tippingEnabled ? 'Enabled' : 'Disabled'}
                            </Badge>
                          </div>
                          <div className="flex items-center justify-between p-2 rounded-lg bg-white dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700">
                            <span className="text-xs font-medium text-stone-700 dark:text-stone-300">
                              Google Reviews
                            </span>
                            <Badge
                              variant={
                                detailsData.restaurant.reviewsEnabled ? 'success' : 'neutral'
                              }
                            >
                              {detailsData.restaurant.reviewsEnabled ? 'Enabled' : 'Disabled'}
                            </Badge>
                          </div>
                        </div>

                        <div>
                          <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400 block mb-1">
                            Google Review Destination URL
                          </span>
                          {detailsData.restaurant.googleReviewUrl ? (
                            <a
                              href={detailsData.restaurant.googleReviewUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="cursor-pointer text-xs font-mono text-emerald-600 dark:text-emerald-400 underline truncate block hover:opacity-80"
                            >
                              {detailsData.restaurant.googleReviewUrl}
                            </a>
                          ) : (
                            <span className="text-xs text-stone-400 italic">
                              Not configured yet
                            </span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-3 pt-2 border-t border-stone-200/50 dark:border-stone-700/50">
                          <div>
                            <span className="text-[11px] text-stone-400 dark:text-stone-500 block">
                              Tip Range Limits
                            </span>
                            <span className="font-mono text-xs text-stone-800 dark:text-stone-200">
                              ₹{detailsData.restaurant.minTipInr} - ₹
                              {detailsData.restaurant.maxTipInr}
                            </span>
                          </div>
                          <div>
                            <span className="text-[11px] text-stone-400 dark:text-stone-500 block">
                              Tip Presets
                            </span>
                            <span className="font-mono text-xs text-stone-800 dark:text-stone-200">
                              {detailsData.restaurant.tipPresets?.map((p) => `₹${p}`).join(', ') ||
                                '₹20, ₹50, ₹100, ₹200'}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    {/* Section 5: Establishment Profile */}
                    <div>
                      <h3 className="text-xs font-bold text-stone-400 dark:text-stone-500 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                        <HugeiconsIcon icon={Store01Icon} className="w-3.5 h-3.5" />
                        <span>Establishment Profile & Coordinates</span>
                      </h3>
                      <div className="p-3.5 rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200/70 dark:border-stone-800 space-y-2 text-xs">
                        <div className="grid grid-cols-2 gap-2 text-[11px]">
                          <div>
                            <span className="text-stone-400 dark:text-stone-500 block">
                              Full Legal Name
                            </span>
                            <span className="font-medium text-stone-900 dark:text-stone-100">
                              {detailsData.restaurant.name}
                            </span>
                          </div>
                          <div>
                            <span className="text-stone-400 dark:text-stone-500 block">
                              URL Slug
                            </span>
                            <span className="font-mono text-stone-900 dark:text-stone-100">
                              {detailsData.restaurant.slug}
                            </span>
                          </div>
                          <div>
                            <span className="text-stone-400 dark:text-stone-500 block">
                              Onboarded At
                            </span>
                            <span className="font-mono text-stone-700 dark:text-stone-300">
                              {new Date(detailsData.restaurant.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <div>
                            <span className="text-stone-400 dark:text-stone-500 block">
                              Last Updated
                            </span>
                            <span className="font-mono text-stone-700 dark:text-stone-300">
                              {new Date(detailsData.restaurant.updatedAt).toLocaleString()}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>

              {/* Drawer Footer Actions */}
              <div className="p-4 border-t border-stone-200/80 dark:border-stone-800 flex items-center justify-between bg-stone-50/50 dark:bg-stone-900/50">
                <div className="flex items-center gap-2">
                  {isSuperAdmin && detailsData?.restaurant && (
                    <>
                      {detailsData.restaurant.isSuspended ? (
                        <button
                          type="button"
                          onClick={() => {
                            const target = detailsData.restaurant;
                            setSelectedRestaurantId(null);
                            handleReactivate(target);
                          }}
                          className="cursor-pointer px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-800 dark:text-emerald-300 border border-emerald-500/20 transition-colors"
                        >
                          Reactivate
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            const target = detailsData.restaurant;
                            setSelectedRestaurantId(null);
                            setSuspendTarget(target);
                          }}
                          className="cursor-pointer px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-500/10 hover:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-500/20 transition-colors"
                        >
                          Suspend
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          const target = detailsData.restaurant;
                          setSelectedRestaurantId(null);
                          handleDelete(target);
                        }}
                        className="cursor-pointer px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-500/10 hover:bg-rose-500/20 text-rose-800 dark:text-rose-300 border border-rose-500/20 transition-colors"
                      >
                        Delete
                      </button>
                    </>
                  )}
                </div>
                <MotionButton
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSelectedRestaurantId(null)}
                  className="px-3.5 py-1.5 text-xs text-stone-700 dark:text-stone-300 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 rounded-lg hover:bg-stone-50 dark:hover:bg-stone-700/80 transition-colors"
                >
                  Close
                </MotionButton>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Embedded In-App Delegated Admin Session Dialog */}
      {activeAdminSession &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Support session: ${activeAdminSession.restaurantName}`}
            className="fixed inset-0 z-[250] flex items-center justify-center p-3 sm:p-6 bg-stone-900/60 backdrop-blur-sm animate-fade-in font-sans"
          >
            <div className="w-full h-full max-w-7xl bg-white dark:bg-stone-900 rounded-2xl shadow-2xl border border-stone-200 dark:border-stone-800 flex flex-col overflow-hidden">
              {/* Header */}
              <div className="px-5 py-3.5 border-b border-stone-200 dark:border-stone-800 bg-stone-50/80 dark:bg-stone-900/80 backdrop-blur-xs flex items-center justify-between shrink-0">
                <div className="flex items-center gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                        support session: {activeAdminSession.restaurantName}
                      </h2>
                      <Badge variant="warning">Live Delegated Session</Badge>
                    </div>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400">
                      All actions performed within this session are immutably audited.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <MotionButton
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleExitSession}
                    className="px-3 py-1.5 text-xs text-rose-700 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 hover:bg-rose-100 dark:hover:bg-rose-900/60 rounded-lg transition-colors cursor-pointer"
                  >
                    Exit Session
                  </MotionButton>
                </div>
              </div>

              {/* Iframe Body */}
              <div className="flex-1 w-full bg-stone-100 dark:bg-stone-950 relative overflow-hidden">
                <iframe
                  ref={impersonationIframeRef}
                  title={`Admin Console - ${activeAdminSession.restaurantName}`}
                  src={`${portalEnv.VITE_ADMIN_APP_URL}/admin?impersonate_session=1`}
                  onLoad={dispatchImpersonationToken}
                  className="w-full h-full border-0"
                  allow="clipboard-write"
                />
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Customize Restaurant Plan Modules Modal */}
      {entitlementTarget &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Customize modules for ${entitlementTarget.name}`}
            className="fixed inset-0 z-[260] flex items-center justify-center p-4 bg-black/50 dark:bg-black/75 backdrop-blur-xs animate-fade-in font-sans"
          >
            <FadeIn>
              <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/90 dark:border-stone-800 shadow-xl max-w-md w-full p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-stone-100 dark:border-stone-800 pb-3">
                  <div>
                    <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                      Customize Plan Modules
                    </h3>
                    <p className="text-[11px] text-stone-500 dark:text-stone-400">
                      {entitlementTarget.name}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEntitlementTarget(null)}
                    className="cursor-pointer text-stone-400 hover:text-stone-600 dark:hover:text-stone-300"
                  >
                    <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" strokeWidth={1.5} />
                  </button>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsedOverride = entitlementCustomPrice.trim()
                      ? Number(entitlementCustomPrice.trim())
                      : undefined;
                    updateEntitlementsMutation.mutate({
                      restaurantId: entitlementTarget.id,
                      enabledModules: entitlementModules,
                      durationMonths: entitlementDuration,
                      ...(parsedOverride && parsedOverride > 0
                        ? { customPriceInr: parsedOverride }
                        : {}),
                      ...(entitlementReason.trim() ? { reason: entitlementReason.trim() } : {}),
                    });
                  }}
                  className="space-y-3.5 text-xs"
                >
                  <div>
                    <span className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1.5">
                      Contracted Capabilities (pick at least one)
                    </span>
                    <div className="space-y-2">
                      {PLAN_MODULE_KEYS.map((modKey) => {
                        const checked = entitlementModules.includes(modKey);
                        const isLast = checked && entitlementModules.length === 1;
                        const catalogRate = modulesCatalogData?.modules.find(
                          (m) => m.key === modKey,
                        )?.monthlyPriceInr;
                        return (
                          <label
                            key={modKey}
                            className="flex items-start justify-between gap-2 p-3 rounded-xl bg-stone-50 dark:bg-stone-800/70 border border-stone-200 dark:border-stone-700 cursor-pointer"
                          >
                            <div className="flex items-start gap-2.5">
                              <input
                                type="checkbox"
                                checked={checked}
                                disabled={isLast}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setEntitlementModules((prev) => [...prev, modKey]);
                                  } else if (entitlementModules.length > 1) {
                                    setEntitlementModules((prev) =>
                                      prev.filter((k) => k !== modKey),
                                    );
                                  }
                                }}
                                className="mt-0.5 rounded border-stone-300 dark:border-stone-600 cursor-pointer"
                              />
                              <div>
                                <span className="block font-semibold text-stone-900 dark:text-stone-100">
                                  {MODULE_METADATA[modKey].label}
                                </span>
                                <span className="block text-[11px] text-stone-500 dark:text-stone-400">
                                  {MODULE_METADATA[modKey].summary}
                                </span>
                              </div>
                            </div>
                            {catalogRate !== undefined && (
                              <span className="font-mono font-semibold text-stone-700 dark:text-stone-300 shrink-0">
                                ₹{catalogRate}/mo
                              </span>
                            )}
                          </label>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="entitlementDuration"
                        className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
                      >
                        Billing Term
                      </label>
                      <select
                        id="entitlementDuration"
                        value={entitlementDuration}
                        onChange={(e) =>
                          setEntitlementDuration(Number(e.target.value) as PlanDurationMonths)
                        }
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 outline-none"
                      >
                        {SUPPORTED_PLAN_DURATIONS.map((d) => (
                          <option key={d} value={d}>
                            {d} {d === 1 ? 'Month' : 'Months'}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="entitlementOverridePrice"
                        className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
                      >
                        Custom Price (₹ optional)
                      </label>
                      <input
                        id="entitlementOverridePrice"
                        type="number"
                        min={1}
                        placeholder="Auto from catalog"
                        value={entitlementCustomPrice}
                        onChange={(e) => setEntitlementCustomPrice(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs font-mono text-stone-900 dark:text-stone-100 outline-none"
                      />
                    </div>
                  </div>

                  {modulesCatalogData?.modules && modulesCatalogData.modules.length > 0 && (
                    <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-900/50 flex items-center justify-between text-[11px]">
                      <span className="text-emerald-800 dark:text-emerald-300 font-medium">
                        Catalog Calculated Total ({entitlementDuration}m)
                      </span>
                      <span className="font-mono font-bold text-emerald-900 dark:text-emerald-200">
                        ₹
                        {
                          calculateCustomPlanPricing({
                            selectedModules: entitlementModules,
                            moduleRates: modulesCatalogData.modules,
                            durationMonths: entitlementDuration,
                            discountPercent:
                              modulesCatalogData.durationDiscounts.find(
                                (d) => d.durationMonths === entitlementDuration,
                              )?.discountPercent ?? 0,
                          }).totalPriceInr
                        }
                      </span>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="entitlementReason"
                      className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1"
                    >
                      Audit Reason (optional)
                    </label>
                    <input
                      id="entitlementReason"
                      type="text"
                      placeholder="e.g. Custom enterprise agreement for Ordering + Tipping"
                      value={entitlementReason}
                      onChange={(e) => setEntitlementReason(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 outline-none"
                    />
                  </div>

                  <div className="pt-3 flex items-center justify-end gap-2 border-t border-stone-100 dark:border-stone-800">
                    <MotionButton
                      variant="ghost"
                      size="sm"
                      type="button"
                      onClick={() => setEntitlementTarget(null)}
                    >
                      Cancel
                    </MotionButton>
                    <MotionButton
                      variant="primary"
                      size="sm"
                      type="submit"
                      disabled={updateEntitlementsMutation.isPending}
                    >
                      {updateEntitlementsMutation.isPending
                        ? 'Saving...'
                        : 'Save Tenant Entitlements'}
                    </MotionButton>
                  </div>
                </form>
              </div>
            </FadeIn>
          </div>,
          document.body,
        )}
    </div>
  );
};
