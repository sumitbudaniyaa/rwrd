import { portalEnv } from '../config/env.js';
import type {
  PlanModuleKey,
  PlanDurationMonths,
  ModuleCatalogItem,
  DurationDiscountTier,
} from '@tiptable/shared';
import type { ProblemDetails } from '@tiptable/shared';

function getClientTimeZone(): string | undefined {
  if (typeof Intl === 'undefined') return undefined;
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export class ApiError extends Error {
  constructor(
    public readonly problem: ProblemDetails,
    public readonly status: number,
  ) {
    super(problem.detail || problem.title || `API error (${status})`);
    this.name = 'ApiError';
  }
}

export type PlatformRole = 'super_admin' | 'support' | 'finance';

export interface PlatformUser {
  id: string;
  email: string;
  fullName: string;
  role: PlatformRole;
  isActive?: boolean;
}

export interface PortalLoginResponse {
  accessToken: string;
  expiresInSeconds: number;
  user: PlatformUser;
}

export interface RefreshResponse {
  accessToken: string;
  expiresInSeconds: number;
}

export interface MeResponse {
  user: PlatformUser;
}

export type SubscriptionLifecycleStage =
  'unpaid' | 'trial' | 'active' | 'grace_period' | 'past_due' | 'cancelled' | 'suspended';

export interface PortalRestaurantItem {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  googleReviewUrl: string;
  tipPresets: number[];
  minTipInr: number;
  maxTipInr: number;
  tippingEnabled?: boolean;
  reviewsEnabled?: boolean;
  isActive: boolean;
  isSuspended: boolean;
  suspensionReason: string | null;
  createdAt: string;
  updatedAt: string;
  subscriptionId?: string | null;
  subscriptionStatus?: 'unpaid' | 'trial' | 'active' | 'past_due' | 'cancelled' | null;
  lifecycleStage?: SubscriptionLifecycleStage;
  inGracePeriod?: boolean;
  gracePeriodEndsAt?: string | null;
  currentPeriodEnd?: string | null;
  planId?: string | null;
  planName?: string | null;
  planCode?: string | null;
  planPriceInr?: number | null;
  planDurationMonths?: number | null;
  enabledModules?: PlanModuleKey[];
}

export interface PortalRestaurantsResponse {
  restaurants: PortalRestaurantItem[];
  pagination: {
    limit: number;
    offset: number;
    count: number;
  };
}

export interface RestaurantOwnerDetails {
  id: string;
  fullName: string;
  email: string | null;
  role: string;
  totpEnabled: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface RestaurantSubscriptionDetails {
  id: string;
  status: 'unpaid' | 'trial' | 'active' | 'past_due' | 'cancelled';
  lifecycleStage?: SubscriptionLifecycleStage;
  inGracePeriod?: boolean;
  gracePeriodEndsAt?: string | null;
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEndsAt: string | null;
  planId: string | null;
  planName: string | null;
  planCode: string | null;
  priceInr: number | null;
  monthlyFeeInr: number | null;
  durationMonths?: number | null;
  enabledModules?: PlanModuleKey[];
}

export interface RestaurantDetailsStats {
  staffCount: number;
  tablesCount: number;
  qrTokensCount: number;
  rootQrToken: string | null;
  tipsCount: number;
  totalTipsAmountInr: number;
  reviewClicksCount: number;
  invoicesCount: number;
  totalBilledInr: number;
}

export interface RestaurantDetailsResponse {
  restaurant: PortalRestaurantItem;
  owner: RestaurantOwnerDetails | null;
  subscription: RestaurantSubscriptionDetails | null;
  stats: RestaurantDetailsStats;
}

export interface OnboardRestaurantInput {
  name: string;
  establishmentType?:
    'casual_dining' | 'fine_dining' | 'cafe' | 'bar_pub' | 'quick_service' | undefined;
  city?: string | undefined;
  state?: string | undefined;
  country?: string | undefined;
  slug?: string | undefined;
  googleReviewUrl?: string | undefined;
  ownerFullName: string;
  ownerEmail: string;
  ownerPassword: string;
  tipPresets?: number[] | undefined;
  minTipInr?: number | undefined;
  maxTipInr?: number | undefined;
}

let inMemoryToken: string | null = null;

let csrfTokenMemory: string | null = null;

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(/(?:^|;\s*)tiptable_csrf=([^;]+)/);
  return match && match[1] ? decodeURIComponent(match[1]) : null;
}

function getCsrfHeaders(): Record<string, string> {
  const token = csrfTokenMemory || readCsrfCookie();
  return token ? { 'x-csrf-token': token } : {};
}

function captureCsrfHeader(response: Response): void {
  const headerToken = response.headers.get('x-csrf-token');
  if (headerToken) {
    csrfTokenMemory = headerToken;
  }
}

export function setAccessToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryToken;
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  isRetry = false,
): Promise<T> {
  const url = `${portalEnv.VITE_API_BASE_URL}/api/v1${endpoint}`;
  const headers = new Headers(options.headers || {});

  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  const csrfToken = csrfTokenMemory || readCsrfCookie();
  if (csrfToken) {
    headers.set('x-csrf-token', csrfToken);
  }

  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }

  const response = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });
  captureCsrfHeader(response);

  // Handle 401 Unauthorized by attempting a single silent refresh
  if (
    response.status === 401 &&
    !isRetry &&
    !endpoint.includes('/portal/auth/login') &&
    !endpoint.includes('/portal/auth/refresh')
  ) {
    try {
      const refreshRes = await fetch(`${portalEnv.VITE_API_BASE_URL}/api/v1/portal/auth/refresh`, {
        method: 'POST',
        headers: { ...getCsrfHeaders() },
        credentials: 'include',
      });
      captureCsrfHeader(refreshRes);

      if (refreshRes.ok) {
        const refreshData = (await refreshRes.json()) as RefreshResponse;
        setAccessToken(refreshData.accessToken);
        return request<T>(endpoint, options, true);
      }
    } catch {
      // Refresh failed, proceed to handle initial 401
    }
  }

  if (!response.ok) {
    let problem: ProblemDetails;
    try {
      problem = (await response.json()) as ProblemDetails;
    } catch {
      problem = {
        type: 'https://glup.in/errors/unknown',
        title: response.statusText || 'Error',
        status: response.status,
        detail: `HTTP request failed with status ${response.status}`,
        code: 'HTTP_ERROR',
        requestId: response.headers.get('x-request-id') || 'unknown',
      };
    }
    throw new ApiError(problem, response.status);
  }

  return response.json() as Promise<T>;
}

export interface ImpersonateResponse {
  impersonationToken: string;
  expiresInSeconds: number;
  restaurant: {
    id: string;
    name: string;
    slug: string;
    isSuspended: boolean;
  };
  impersonator: {
    id: string;
    email: string;
    role: string;
  };
}

export interface CreateImpersonationRequestResponse {
  requestId: string;
  status: 'pending';
  restaurantName: string;
  expiresAt: string;
  reason: string;
}

export interface ImpersonationRequestStatusResponse {
  id: string;
  status: 'pending' | 'approved' | 'declined' | 'expired' | 'revoked';
  reason: string;
  impersonationToken: string | null;
  expiresAt: string;
  respondedAt: string | null;
}

export interface GlobalMetricsSummary {
  activeRestaurants: number;
  suspendedRestaurants: number;
  totalRestaurants: number;
  newRestaurants30d: number;
  churnedRestaurants: number;
  churnRatePercent: number;
  scansToday: number;
  scansAllTime: number;
  tipsInitiatedTodayCount: number;
  tipsInitiatedTodayVolumeInr: number;
  tipsInitiatedAllTimeCount: number;
  tipsInitiatedAllTimeVolumeInr: number;
  reviewTapsToday: number;
  reviewTapsAllTime: number;
  estimatedMrrInr: number;
  inboundLeadsCount: number;
  pendingLeadsCount: number;
}

export interface DailyPlatformMetric {
  date: string;
  scans: number;
  tipsInitiatedCount: number;
  tipsInitiatedVolumeInr: number;
  reviewTaps: number;
}

export interface PlatformMetricsResponse {
  summary: GlobalMetricsSummary;
  timeline30d: DailyPlatformMetric[];
}

export interface BillingPlanItem {
  id: string;
  code: string;
  name: string;
  monthlyFeeInr: number;
  priceInr?: number;
  durationMonths?: number;
  enabledModules?: PlanModuleKey[];
  isCustom?: boolean;
  isActive: boolean;
  maxStaff?: number;
  maxTables?: number;
}

export interface UpdateBillingPlanInput {
  name?: string;
  priceInr?: number;
  monthlyFeeInr?: number;
  enabledModules?: PlanModuleKey[];
  isActive?: boolean;
}

export interface CreateBillingPlanInput {
  name: string;
  code: string;
  durationMonths: PlanDurationMonths;
  priceInr: number;
  monthlyFeeInr?: number;
  enabledModules: PlanModuleKey[];
  isActive?: boolean;
}

export interface BillingModulesResponse {
  modules: ModuleCatalogItem[];
  durationDiscounts: Array<DurationDiscountTier & { isActive?: boolean }>;
}

export interface UpdateTenantEntitlementsInput {
  enabledModules: PlanModuleKey[];
  customPriceInr?: number;
  customMonthlyFeeInr?: number;
  durationMonths?: PlanDurationMonths;
  reason?: string;
}

export interface SubscriptionItem {
  id: string;
  restaurantId: string;
  restaurantName: string;
  restaurantSlug: string;
  isRestaurantActive?: boolean;
  isRestaurantSuspended: boolean;
  planId?: string | null;
  planName?: string | null;
  planCode?: string | null;
  enabledModules?: PlanModuleKey[];
  monthlyFeeInr?: number | null;
  priceInr?: number | null;
  durationMonths?: number | null;
  status: 'trial' | 'active' | 'past_due' | 'cancelled' | 'unpaid';
  lifecycleStage?: SubscriptionLifecycleStage;
  inGracePeriod?: boolean;
  gracePeriodEndsAt?: string | null;
  trialEndsAt?: string | null;
  currentPeriodStart?: string | null;
  currentPeriodEnd?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PortalAuditLogItem {
  id: string;
  action: string;
  actorId: string;
  actorType: 'platform_user';
  actorName: string | null;
  actorEmail: string | null;
  actorRole: string | null;
  entityType: string;
  entityId: string;
  restaurantId: string | null;
  restaurantName: string | null;
  restaurantSlug: string | null;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface PortalAuditResponse {
  logs: PortalAuditLogItem[];
  pagination: {
    limit: number;
    offset: number;
    count: number;
  };
}

export interface PortalSupportTicketItem {
  id: string;
  restaurantId: string;
  restaurantName: string;
  restaurantSlug: string;
  createdById?: string | null;
  ticketNumber: string;
  category: 'complaint' | 'request' | 'technical' | 'billing' | 'other';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  status: 'open' | 'in_progress' | 'resolved' | 'closed';
  subject: string;
  description: string;
  assignedStaffId?: string | null;
  assignedStaffEmail?: string | null;
  resolutionNote?: string | null;
  resolvedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PortalSupportTicketsResponse {
  data: PortalSupportTicketItem[];
  total: number;
  kpis: {
    open: number;
    inProgress: number;
    resolved: number;
    urgent: number;
  };
  limit: number;
  offset: number;
}

export interface UpdatePortalSupportTicketInput {
  status?: 'open' | 'in_progress' | 'resolved' | 'closed';
  priority?: 'low' | 'medium' | 'high' | 'urgent';
  resolutionNote?: string | null;
  assignedStaffId?: string | null;
}

export interface InvoiceItem {
  id: string;
  invoiceNumber: string;
  restaurantId: string;
  restaurantName: string;
  subscriptionId: string;
  amountInr: number;
  status: 'unpaid' | 'paid' | 'void';
  dueDate: string;
  paidAt: string | null;
  createdAt: string;
}

export interface InvoicesResponse {
  invoices: InvoiceItem[];
  pagination: {
    limit: number;
    offset: number;
    count: number;
  };
}

export interface CreateInvoiceInput {
  restaurantId: string;
  amountInr: number;
  dueDate: string;
  notes?: string;
}

export interface AutoSuspendSweepResult {
  evaluatedInvoicesCount: number;
  newlySuspendedCount: number;
  suspendedEstablishments: Array<{
    restaurantId: string;
    restaurantName: string;
    invoiceNumber: string;
  }>;
}

export type LeadStatus = 'new' | 'contacted' | 'demo_scheduled' | 'won' | 'lost';

export interface LeadItem {
  id: string;
  contactName: string;
  email: string;
  phone: string;
  restaurantName: string;
  city: string;
  notes: string | null;
  status: LeadStatus;
  captchaVerified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface LeadsResponse {
  leads: LeadItem[];
  pagination: {
    limit: number;
    offset: number;
    count: number;
  };
}

export interface UpdateLeadStatusInput {
  status: LeadStatus;
  notes?: string;
}

export interface SystemHealthResponse {
  status: 'healthy' | 'degraded';
  timestamp: string;
  environment: string;
  components: {
    api: {
      status: string;
      uptimeSeconds: number;
      memoryUsageMb: number;
      heapUsedMb: number;
      version: string;
      nodeVersion: string;
    };
    database: {
      status: string;
      engine: string;
      latencyMs: number;
    };
    redis: {
      status: string;
      engine: string;
      latencyMs: number;
    };
    workers: {
      status: string;
      queue: string;
      activeJobs: number;
      completedJobs: number;
      failedJobs: number;
    };
  };
}

export interface FeatureFlagItem {
  id: string;
  restaurantId: string;
  restaurantName: string;
  restaurantSlug: string;
  key: string;
  enabled: boolean;
  configJson: Record<string, unknown> | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertFeatureFlagInput {
  restaurantId: string;
  key: string;
  enabled: boolean;
  configJson?: Record<string, unknown>;
}

export const api = {
  login(email: string, password: string): Promise<PortalLoginResponse> {
    return request<PortalLoginResponse>('/portal/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  refresh(): Promise<RefreshResponse> {
    return request<RefreshResponse>('/portal/auth/refresh', {
      method: 'POST',
    });
  },

  getMe(): Promise<MeResponse> {
    return request<MeResponse>('/portal/auth/me', {
      method: 'GET',
    });
  },

  logout(): Promise<{ message: string }> {
    return request<{ message: string }>('/portal/auth/logout', {
      method: 'POST',
    });
  },

  getRestaurants(params?: {
    search?: string;
    status?: string;
    planId?: string;
    limit?: number;
    offset?: number;
  }): Promise<PortalRestaurantsResponse> {
    const searchParams = new URLSearchParams();
    if (params?.search) searchParams.set('search', params.search);
    if (params?.status) searchParams.set('status', params.status);
    if (params?.planId) searchParams.set('planId', params.planId);
    if (params?.limit !== undefined) searchParams.set('limit', String(params.limit));
    if (params?.offset !== undefined) searchParams.set('offset', String(params.offset));
    const qs = searchParams.toString();
    return request<PortalRestaurantsResponse>(`/portal/restaurants${qs ? `?${qs}` : ''}`, {
      method: 'GET',
    });
  },

  getRestaurantDetails(id: string): Promise<RestaurantDetailsResponse> {
    return request<RestaurantDetailsResponse>(`/portal/restaurants/${id}`, {
      method: 'GET',
    });
  },

  onboardRestaurant(data: OnboardRestaurantInput): Promise<{
    restaurant: PortalRestaurantItem;
    owner: { id: string; email: string; fullName: string; role: string };
    rootQrToken: string;
  }> {
    return request<{
      restaurant: PortalRestaurantItem;
      owner: { id: string; email: string; fullName: string; role: string };
      rootQrToken: string;
    }>('/portal/restaurants', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateRestaurantStatus(
    id: string,
    action: 'suspend' | 'reactivate',
    reason?: string,
  ): Promise<{ restaurant: PortalRestaurantItem }> {
    return request<{ restaurant: PortalRestaurantItem }>(`/portal/restaurants/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ action, reason }),
    });
  },

  deleteRestaurant(id: string): Promise<{ message: string }> {
    return request<{ message: string }>(`/portal/restaurants/${id}`, {
      method: 'DELETE',
    });
  },

  impersonateRestaurant(
    id: string,
    requestId: string,
    reason?: string,
  ): Promise<ImpersonateResponse> {
    const payload: { requestId: string; reason?: string } = { requestId };
    if (reason) payload.reason = reason;
    return request<ImpersonateResponse>(`/portal/restaurants/${id}/impersonate`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  createImpersonationRequest(
    restaurantId: string,
    reason?: string,
  ): Promise<CreateImpersonationRequestResponse> {
    const payload: { reason?: string } = {};
    if (reason) payload.reason = reason;
    return request<CreateImpersonationRequestResponse>(
      `/portal/restaurants/${restaurantId}/impersonation-request`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  getImpersonationRequestStatus(requestId: string): Promise<ImpersonationRequestStatusResponse> {
    return request<ImpersonationRequestStatusResponse>(
      `/portal/impersonation-requests/${requestId}`,
      { method: 'GET' },
    );
  },

  endImpersonationRequest(requestId: string): Promise<{ message: string; status: string }> {
    return request<{ message: string; status: string }>(
      `/portal/impersonation-requests/${requestId}/end`,
      { method: 'POST' },
    );
  },

  getGlobalMetrics(tz?: string): Promise<PlatformMetricsResponse> {
    const resolvedTz = tz ?? getClientTimeZone();
    const qs = resolvedTz ? `?tz=${encodeURIComponent(resolvedTz)}` : '';
    return request<PlatformMetricsResponse>(`/portal/metrics${qs}`, {
      method: 'GET',
    });
  },

  getBillingPlans(params?: { all?: boolean }): Promise<{ plans: BillingPlanItem[] }> {
    const qs = params?.all ? '?all=true' : '';
    return request<{ plans: BillingPlanItem[] }>(`/portal/billing/plans${qs}`, {
      method: 'GET',
    });
  },

  getBillingModules(): Promise<BillingModulesResponse> {
    return request<BillingModulesResponse>('/portal/billing/modules', {
      method: 'GET',
    });
  },

  updateBillingModule(
    key: PlanModuleKey,
    payload: {
      name?: string;
      description?: string;
      monthlyPriceInr?: number;
      isActive?: boolean;
    },
  ): Promise<{ module: ModuleCatalogItem }> {
    return request<{ module: ModuleCatalogItem }>(`/portal/billing/modules/${key}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  updateDurationDiscount(
    durationMonths: PlanDurationMonths,
    payload: { label?: string; discountPercent?: number; isActive?: boolean },
  ): Promise<{ discount: DurationDiscountTier & { isActive: boolean } }> {
    return request<{ discount: DurationDiscountTier & { isActive: boolean } }>(
      `/portal/billing/discounts/${durationMonths}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  },

  createBillingPlan(payload: CreateBillingPlanInput): Promise<{ plan: BillingPlanItem }> {
    return request<{ plan: BillingPlanItem }>('/portal/billing/plans', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateTenantEntitlements(
    restaurantId: string,
    payload: UpdateTenantEntitlementsInput,
  ): Promise<{
    message: string;
    subscriptionId: string;
    enabledModules: PlanModuleKey[];
    customPlanName: string;
    priceInr: number;
    monthlyFeeInr: number;
    durationMonths: number;
  }> {
    return request<{
      message: string;
      subscriptionId: string;
      enabledModules: PlanModuleKey[];
      customPlanName: string;
      priceInr: number;
      monthlyFeeInr: number;
      durationMonths: number;
    }>(`/portal/restaurants/${restaurantId}/entitlements`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },

  updateBillingPlan(
    planId: string,
    payload: UpdateBillingPlanInput,
  ): Promise<{ plan: BillingPlanItem }> {
    return request<{ plan: BillingPlanItem }>(`/portal/billing/plans/${planId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteBillingPlan(
    planId: string,
  ): Promise<{ message: string; planId: string; action: 'deleted' | 'deactivated' }> {
    return request<{ message: string; planId: string; action: 'deleted' | 'deactivated' }>(
      `/portal/billing/plans/${planId}`,
      {
        method: 'DELETE',
      },
    );
  },

  getSubscriptions(params?: {
    status?: string;
    planId?: string;
    search?: string;
  }): Promise<{ subscriptions: SubscriptionItem[] }> {
    const searchParams = new URLSearchParams();
    if (params?.status) searchParams.set('status', params.status);
    if (params?.planId) searchParams.set('planId', params.planId);
    if (params?.search) searchParams.set('search', params.search);
    const qs = searchParams.toString();
    return request<{ subscriptions: SubscriptionItem[] }>(
      `/portal/billing/subscriptions${qs ? `?${qs}` : ''}`,
      {
        method: 'GET',
      },
    );
  },

  getInvoices(params?: {
    status?: string;
    restaurantId?: string;
    limit?: number;
    offset?: number;
  }): Promise<InvoicesResponse> {
    const searchParams = new URLSearchParams();
    if (params?.status) searchParams.set('status', params.status);
    if (params?.restaurantId) searchParams.set('restaurantId', params.restaurantId);
    if (params?.limit !== undefined) searchParams.set('limit', String(params.limit));
    if (params?.offset !== undefined) searchParams.set('offset', String(params.offset));
    const qs = searchParams.toString();
    return request<InvoicesResponse>(`/portal/billing/invoices${qs ? `?${qs}` : ''}`, {
      method: 'GET',
    });
  },

  createInvoice(data: CreateInvoiceInput): Promise<{ invoice: InvoiceItem }> {
    return request<{ invoice: InvoiceItem }>('/portal/billing/invoices', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateInvoiceStatus(id: string, action: 'mark_paid' | 'void'): Promise<{ invoice: InvoiceItem }> {
    return request<{ invoice: InvoiceItem }>(`/portal/billing/invoices/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ action }),
    });
  },

  runAutoSuspendCheck(): Promise<AutoSuspendSweepResult> {
    return request<AutoSuspendSweepResult>('/portal/billing/auto-suspend-check', {
      method: 'POST',
    });
  },

  getLeads(params?: {
    status?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }): Promise<LeadsResponse> {
    const searchParams = new URLSearchParams();
    if (params?.status) searchParams.set('status', params.status);
    if (params?.search) searchParams.set('search', params.search);
    if (params?.limit !== undefined) searchParams.set('limit', String(params.limit));
    if (params?.offset !== undefined) searchParams.set('offset', String(params.offset));
    const qs = searchParams.toString();
    return request<LeadsResponse>(`/portal/leads${qs ? `?${qs}` : ''}`, {
      method: 'GET',
    });
  },

  getLead(id: string): Promise<{ lead: LeadItem }> {
    return request<{ lead: LeadItem }>(`/portal/leads/${id}`, {
      method: 'GET',
    });
  },

  updateLeadStatus(id: string, data: UpdateLeadStatusInput): Promise<{ lead: LeadItem }> {
    return request<{ lead: LeadItem }>(`/portal/leads/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  getSystemHealth(): Promise<SystemHealthResponse> {
    return request<SystemHealthResponse>('/portal/system/health', {
      method: 'GET',
    });
  },

  getFeatureFlags(params?: {
    restaurantId?: string;
    key?: string;
  }): Promise<{ flags: FeatureFlagItem[] }> {
    const searchParams = new URLSearchParams();
    if (params?.restaurantId) searchParams.set('restaurantId', params.restaurantId);
    if (params?.key) searchParams.set('key', params.key);
    const qs = searchParams.toString();
    return request<{ flags: FeatureFlagItem[] }>(
      `/portal/system/feature-flags${qs ? `?${qs}` : ''}`,
      {
        method: 'GET',
      },
    );
  },

  upsertFeatureFlag(data: UpsertFeatureFlagInput): Promise<{ flag: FeatureFlagItem }> {
    return request<{ flag: FeatureFlagItem }>('/portal/system/feature-flags', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateFeatureFlag(
    id: string,
    data: { enabled?: boolean; configJson?: Record<string, unknown> },
  ): Promise<{ flag: FeatureFlagItem }> {
    return request<{ flag: FeatureFlagItem }>(`/portal/system/feature-flags/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },

  deleteFeatureFlag(id: string): Promise<{ message: string }> {
    return request<{ message: string }>(`/portal/system/feature-flags/${id}`, {
      method: 'DELETE',
    });
  },

  getPortalAuditLogs(params?: {
    action?: string;
    entityType?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }): Promise<PortalAuditResponse> {
    const searchParams = new URLSearchParams();
    if (params?.action) searchParams.set('action', params.action);
    if (params?.entityType) searchParams.set('entityType', params.entityType);
    if (params?.search) searchParams.set('search', params.search);
    if (params?.limit !== undefined) searchParams.set('limit', String(params.limit));
    if (params?.offset !== undefined) searchParams.set('offset', String(params.offset));
    const qs = searchParams.toString();
    return request<PortalAuditResponse>(`/portal/audit${qs ? `?${qs}` : ''}`, {
      method: 'GET',
    });
  },

  getSupportTickets(params?: {
    status?: string;
    category?: string;
    priority?: string;
    restaurantId?: string;
    search?: string;
    limit?: number;
    offset?: number;
  }): Promise<PortalSupportTicketsResponse> {
    const searchParams = new URLSearchParams();
    if (params?.status) searchParams.set('status', params.status);
    if (params?.category) searchParams.set('category', params.category);
    if (params?.priority) searchParams.set('priority', params.priority);
    if (params?.restaurantId) searchParams.set('restaurantId', params.restaurantId);
    if (params?.search) searchParams.set('search', params.search);
    if (params?.limit !== undefined) searchParams.set('limit', String(params.limit));
    if (params?.offset !== undefined) searchParams.set('offset', String(params.offset));
    const qs = searchParams.toString();
    return request<PortalSupportTicketsResponse>(`/portal/support/tickets${qs ? `?${qs}` : ''}`, {
      method: 'GET',
    });
  },

  getSupportTicketDetails(ticketId: string): Promise<{ ticket: PortalSupportTicketItem }> {
    return request<{ ticket: PortalSupportTicketItem }>(`/portal/support/tickets/${ticketId}`, {
      method: 'GET',
    });
  },

  updateSupportTicket(
    ticketId: string,
    data: UpdatePortalSupportTicketInput,
  ): Promise<{ ticket: PortalSupportTicketItem }> {
    return request<{ ticket: PortalSupportTicketItem }>(`/portal/support/tickets/${ticketId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },
};
