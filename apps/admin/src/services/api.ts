import { adminEnv } from '../config/env.js';
import type {
  ProblemDetails,
  AdminLayout as AdminLayoutStyle,
  PlanModuleKey,
  PlanDurationMonths,
  ModuleCatalogItem,
  DurationDiscountTier,
  CustomPlanQuoteResult,
  RestaurantUserDTO,
  RestaurantUserRole,
  CreateRestaurantUserInput,
  UpdateRestaurantUserInput,
  CategoryDTO,
  MenuItemDTO,
  DietaryType,
  InventoryItemDTO,
  CreateCategoryInput,
  UpdateCategoryInput,
  CreateMenuItemInput,
  UpdateMenuItemInput,
  CreateInventoryItemInput,
  UpdateInventoryItemInput,
  AdjustInventoryStockInput,
  TableWithSessionDTO,
  TableSessionDTO,
  WaiterCallDTO,
  BulkGenerateTablesInput,
  UpdateTableConfigInput,
  OrderDTO,
  OrderStatus,
  OrderItemKitchenStatus,
  OrderPaymentProvider,
  RecordSplitPaymentsInput,
  BranchOutletSummaryDTO,
  CreateBranchOutletInput,
  ListBranchesResponseDTO,
  SwitchBranchResponseDTO,
  AnalyticsDailyTimelinePoint,
  AnalyticsExportType,
  AnalyticsMetricSummary,
  AnalyticsResponseDTO,
  StaffLeaderboardItem,
  AdminLoyaltyOverviewResponseDTO,
  CreateLoyaltyRewardInput,
  LoyaltyProgramDTO,
  LoyaltyRewardDTO,
  UpdateLoyaltyProgramInput,
  UpdateLoyaltyRewardInput,
} from '@tiptable/shared';

function buildAnalyticsQueryString(params?: {
  startDate?: string;
  endDate?: string;
  tz?: string;
  type?: AnalyticsExportType;
}): string {
  const searchParams = new URLSearchParams();
  if (params?.startDate) searchParams.set('startDate', params.startDate);
  if (params?.endDate) searchParams.set('endDate', params.endDate);
  if (params?.type) searchParams.set('type', params.type);
  let resolvedTz = params?.tz;
  if (!resolvedTz && typeof Intl !== 'undefined') {
    try {
      resolvedTz = Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
    } catch {
      resolvedTz = undefined;
    }
  }
  if (resolvedTz) searchParams.set('tz', resolvedTz);
  const qs = searchParams.toString();
  return qs ? `?${qs}` : '';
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

export interface AdminUser {
  id: string;
  email: string | null;
  staffCode?: string | null;
  fullName: string;
  role: string;
  restaurantId?: string;
  totpEnabled?: boolean;
  hasActivePlan?: boolean;
  subscriptionStatus?: string;
  inGracePeriod?: boolean;
  currentPeriodEnd?: string | null;
  gracePeriodEndsAt?: string | null;
  lastPlanId?: string | null;
  enabledModules?: PlanModuleKey[];
}

export interface BillingPlanItem {
  id: string;
  name: string;
  code: string;
  priceInr: number;
  durationMonths: number;
  monthlyFeeInr: number;
  enabledModules?: PlanModuleKey[];
  isCustom?: boolean;
}

export interface BillingModulesResponse {
  modules: ModuleCatalogItem[];
  durationDiscounts: Array<DurationDiscountTier & { isActive?: boolean }>;
}

export interface PendingImpersonationRequest {
  id: string;
  impersonatorEmail: string;
  reason: string;
  expiresAt: string;
  createdAt: string;
}

export interface ActiveAccessDetails {
  id: string;
  impersonatorEmail: string;
  reason: string;
  approvedAt: string;
}

export interface SupportTicketItem {
  id: string;
  restaurantId: string;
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

export interface SupportTicketsResponse {
  data: SupportTicketItem[];
  total: number;
  limit: number;
  offset: number;
}

export interface CreateSupportTicketInput {
  category: 'complaint' | 'request' | 'technical' | 'billing' | 'other';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  subject: string;
  description: string;
}

export interface PendingImpersonationResponse {
  pendingRequest: PendingImpersonationRequest | null;
  activeAccess?: ActiveAccessDetails | null;
}

export interface AdminRestaurant {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string | null;
  googleReviewUrl?: string | null;
  tippingEnabled?: boolean;
  reviewsEnabled?: boolean;
  adminLayout?: AdminLayoutStyle;
  hasActiveStaff?: boolean;
  enabledModules?: PlanModuleKey[];
}

export interface LoginResponse {
  mfaRequired: boolean;
  tempToken?: string;
  accessToken?: string;
  expiresInSeconds?: number;
  user: AdminUser;
}

export interface RegisterInput {
  restaurantName: string;
  fullName: string;
  email: string;
  password: string;
}

export interface RegisterResponse {
  message: string;
  accessToken?: string;
  expiresInSeconds?: number;
  user: AdminUser;
}

export interface MfaChallengeResponse {
  accessToken: string;
  expiresInSeconds: number;
  user: AdminUser;
}

export interface RefreshResponse {
  accessToken: string;
  expiresInSeconds: number;
}

export interface ImpersonationDetails {
  isImpersonated: boolean;
  impersonatorId?: string;
  impersonatorEmail?: string;
}

export interface MeResponse {
  user: AdminUser;
  restaurant: AdminRestaurant;
  impersonation?: ImpersonationDetails;
}

export interface StaffAdminItem {
  id: string;
  restaurantId: string;
  displayName: string;
  roleLabel: string | null;
  maskedVpa: string;
  photoUrl: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateStaffInput {
  displayName: string;
  roleLabel?: string;
  vpa: string;
  photoUrl?: string;
}

export interface UpdateStaffInput {
  displayName?: string;
  roleLabel?: string;
  vpa?: string;
  photoUrl?: string | null;
  isActive?: boolean;
}

export interface RestaurantSubscriptionInfo {
  id: string;
  status: string;
  planId: string | null;
  planName: string;
  planCode: string | null;
  priceInr: number;
  durationMonths: number;
  monthlyFeeInr: number;
  enabledModules?: PlanModuleKey[];
  currentPeriodStart: string;
  currentPeriodEnd: string;
  trialEndsAt: string | null;
}

export interface RestaurantSettings {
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
  adminLayout?: AdminLayoutStyle;
  hasActiveStaff?: boolean;
  enabledModules?: PlanModuleKey[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface UpdateRestaurantSettingsInput {
  name?: string;
  logoUrl?: string | null;
  googleReviewUrl?: string;
  tipPresets?: number[];
  minTipInr?: number;
  maxTipInr?: number;
  tippingEnabled?: boolean;
  reviewsEnabled?: boolean;
  adminLayout?: AdminLayoutStyle;
}

export interface GooglePlaceResult {
  placeId: string;
  name: string;
  address: string;
  reviewUrl: string;
}

export interface PlacesSearchResponse {
  results: GooglePlaceResult[];
  hasApiKey?: boolean;
  message?: string;
}

export interface QrTokenItem {
  id: string;
  restaurantId: string;
  tableId: string | null;
  tableNumber: string | null;
  sectionName: string | null;
  token: string;
  customerUrl: string;
  isActive: boolean;
  createdAt: string;
}

export interface QrListResponse {
  restaurant: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
  };
  tokens: QrTokenItem[];
}

export type AnalyticsMetrics = AnalyticsMetricSummary;
export type AnalyticsTimelinePoint = AnalyticsDailyTimelinePoint;
export type AnalyticsStaffItem = StaffLeaderboardItem;
export type AnalyticsResponse = AnalyticsResponseDTO;

export interface AuditLogItem {
  id: string;
  restaurantId: string | null;
  actorId: string;
  actorType: 'restaurant_user' | 'platform_user' | 'system';
  actorName: string;
  actorEmail?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface AuditLogsResponse {
  logs: AuditLogItem[];
  pagination: {
    limit: number;
    offset: number;
    count: number;
  };
}

let inMemoryToken: string | null = null;
let activeRefreshPromise: Promise<RefreshResponse> | null = null;

type UnauthorizedHandler = (problem?: ProblemDetails) => void;
let unauthorizedHandler: UnauthorizedHandler | null = null;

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

export function setOnUnauthorized(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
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
  const url = `${adminEnv.VITE_API_BASE_URL}/api/v1${endpoint}`;
  const headers = new Headers(options.headers || {});

  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  // Double-submit CSRF protection for credentials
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
    credentials: 'include', // Includes httpOnly refresh cookies
  });
  captureCsrfHeader(response);

  // Handle 401 Unauthorized by attempting a single silent refresh
  if (
    response.status === 401 &&
    !isRetry &&
    !endpoint.includes('/auth/login') &&
    !endpoint.includes('/auth/register') &&
    !endpoint.includes('/auth/refresh')
  ) {
    try {
      const refreshData = await api.refresh();
      if (refreshData.accessToken) {
        setAccessToken(refreshData.accessToken);
        return request<T>(endpoint, options, true);
      }
    } catch {
      // Refresh failed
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
        detail: 'An unexpected network error occurred.',
        instance: endpoint,
        code: 'NETWORK_ERROR',
        requestId: 'unknown',
      };
    }

    if (
      response.status === 401 &&
      !endpoint.includes('/auth/login') &&
      !endpoint.includes('/auth/register')
    ) {
      unauthorizedHandler?.(problem);
    }

    throw new ApiError(problem, response.status);
  }

  return response.json() as Promise<T>;
}

export const api = {
  login(email: string, password: string): Promise<LoginResponse> {
    return request<LoginResponse>('/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  },

  register(input: RegisterInput): Promise<RegisterResponse> {
    return request<RegisterResponse>('/admin/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  verifyMfa(
    tempToken: string,
    code: string,
    isRecoveryCode = false,
  ): Promise<MfaChallengeResponse> {
    return request<MfaChallengeResponse>('/admin/auth/mfa/challenge', {
      method: 'POST',
      body: JSON.stringify({ tempToken, code, isRecoveryCode }),
    });
  },

  refresh(): Promise<RefreshResponse> {
    if (activeRefreshPromise) {
      return activeRefreshPromise;
    }

    activeRefreshPromise = request<RefreshResponse>('/admin/auth/refresh', {
      method: 'POST',
    })
      .then((res) => {
        setAccessToken(res.accessToken);
        return res;
      })
      .finally(() => {
        activeRefreshPromise = null;
      });

    return activeRefreshPromise;
  },

  logout(): Promise<{ message: string }> {
    return request<{ message: string }>('/admin/auth/logout', {
      method: 'POST',
    });
  },

  logoutAll(): Promise<{ message: string }> {
    return request<{ message: string }>('/admin/auth/logout-all', {
      method: 'POST',
    });
  },

  getMe(): Promise<MeResponse> {
    return request<MeResponse>('/admin/auth/me', {
      method: 'GET',
    });
  },

  getStaffList(restaurantId: string): Promise<{ staff: StaffAdminItem[] }> {
    return request<{ staff: StaffAdminItem[] }>(`/admin/restaurants/${restaurantId}/staff`, {
      method: 'GET',
    });
  },

  createStaff(restaurantId: string, data: CreateStaffInput): Promise<{ staff: StaffAdminItem }> {
    return request<{ staff: StaffAdminItem }>(`/admin/restaurants/${restaurantId}/staff`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  updateStaff(
    restaurantId: string,
    staffId: string,
    data: UpdateStaffInput,
  ): Promise<{ staff: StaffAdminItem }> {
    return request<{ staff: StaffAdminItem }>(
      `/admin/restaurants/${restaurantId}/staff/${staffId}`,
      {
        method: 'PUT',
        body: JSON.stringify(data),
      },
    );
  },

  deleteStaff(restaurantId: string, staffId: string): Promise<{ message: string }> {
    return request<{ message: string }>(`/admin/restaurants/${restaurantId}/staff/${staffId}`, {
      method: 'DELETE',
    });
  },

  toggleStaffActive(restaurantId: string, staffId: string): Promise<{ staff: StaffAdminItem }> {
    return request<{ staff: StaffAdminItem }>(
      `/admin/restaurants/${restaurantId}/staff/${staffId}/toggle-active`,
      {
        method: 'POST',
      },
    );
  },

  getRestaurantSettings(
    restaurantId: string,
  ): Promise<{ restaurant: RestaurantSettings; subscription?: RestaurantSubscriptionInfo | null }> {
    return request<{
      restaurant: RestaurantSettings;
      subscription?: RestaurantSubscriptionInfo | null;
    }>(`/admin/restaurants/${restaurantId}/settings`, {
      method: 'GET',
    });
  },

  updateRestaurantSettings(
    restaurantId: string,
    data: UpdateRestaurantSettingsInput,
  ): Promise<{ restaurant: RestaurantSettings }> {
    return request<{ restaurant: RestaurantSettings }>(
      `/admin/restaurants/${restaurantId}/settings`,
      {
        method: 'PUT',
        body: JSON.stringify(data),
      },
    );
  },

  searchGooglePlaces(restaurantId: string, query: string): Promise<PlacesSearchResponse> {
    return request<PlacesSearchResponse>(`/admin/restaurants/${restaurantId}/places-search`, {
      method: 'POST',
      body: JSON.stringify({ query }),
    });
  },

  getQrList(restaurantId: string): Promise<QrListResponse> {
    return request<QrListResponse>(`/admin/restaurants/${restaurantId}/qr`, {
      method: 'GET',
    });
  },

  rotateQrToken(restaurantId: string, tableId?: string | null): Promise<{ token: QrTokenItem }> {
    return request<{ token: QrTokenItem }>(`/admin/restaurants/${restaurantId}/qr/rotate`, {
      method: 'POST',
      body: JSON.stringify({ tableId: tableId || null }),
    });
  },

  createTable(
    restaurantId: string,
    data: { tableNumber: string; sectionName?: string; seats?: number },
  ): Promise<{
    table: { id: string; tableNumber: string; sectionName: string | null; seats?: number };
    token: QrTokenItem;
  }> {
    return request<{
      table: { id: string; tableNumber: string; sectionName: string | null; seats?: number };
      token: QrTokenItem;
    }>(`/admin/restaurants/${restaurantId}/tables`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },

  getFloorState(restaurantId: string): Promise<{
    tables: TableWithSessionDTO[];
    waiterCalls: WaiterCallDTO[];
    summary: {
      totalTables: number;
      vacantCount: number;
      occupiedCount: number;
      billingCount: number;
      reservedCount: number;
      pendingCallsCount: number;
    };
  }> {
    return request(`/admin/restaurants/${restaurantId}/tables/floor`, {
      method: 'GET',
    });
  },

  bulkCreateTables(
    restaurantId: string,
    payload: BulkGenerateTablesInput,
  ): Promise<{
    created: Array<{
      table: { id: string; tableNumber: string; sectionName: string | null; seats: number };
      token: QrTokenItem;
    }>;
  }> {
    return request(`/admin/restaurants/${restaurantId}/tables/bulk`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateTableConfig(
    restaurantId: string,
    tableId: string,
    payload: UpdateTableConfigInput,
  ): Promise<{ table: TableWithSessionDTO }> {
    return request<{ table: TableWithSessionDTO }>(
      `/admin/restaurants/${restaurantId}/tables/${tableId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  },

  seatTableSession(
    restaurantId: string,
    tableId: string,
    partySize?: number,
  ): Promise<{ session: TableSessionDTO; created: boolean }> {
    return request(`/admin/restaurants/${restaurantId}/tables/${tableId}/seat`, {
      method: 'POST',
      body: JSON.stringify(partySize ? { partySize } : {}),
    });
  },

  requestTableBill(restaurantId: string, tableId: string): Promise<{ session: TableSessionDTO }> {
    return request(`/admin/restaurants/${restaurantId}/tables/${tableId}/request-bill`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  freeTableSession(
    restaurantId: string,
    tableId: string,
  ): Promise<{ closedSession: TableSessionDTO | null; freed: boolean }> {
    return request(`/admin/restaurants/${restaurantId}/tables/${tableId}/free`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  },

  respondWaiterCall(
    restaurantId: string,
    callId: string,
    action: 'acknowledge' | 'resolve',
  ): Promise<{ waiterCall: WaiterCallDTO }> {
    return request(`/admin/restaurants/${restaurantId}/waiter-calls/${callId}/respond`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    });
  },

  deleteTable(
    restaurantId: string,
    tableId: string,
  ): Promise<{ message: string; tableId: string }> {
    return request<{ message: string; tableId: string }>(
      `/admin/restaurants/${restaurantId}/tables/${tableId}`,
      {
        method: 'DELETE',
      },
    );
  },

  getAnalytics(
    restaurantId: string,
    params?: { startDate?: string; endDate?: string; tz?: string },
  ): Promise<AnalyticsResponse> {
    const qs = buildAnalyticsQueryString(params);
    return request<AnalyticsResponse>(`/admin/restaurants/${restaurantId}/analytics${qs}`, {
      method: 'GET',
    });
  },

  async downloadAnalyticsCsv(
    restaurantId: string,
    params?: { startDate?: string; endDate?: string; tz?: string; type?: AnalyticsExportType },
  ): Promise<void> {
    const qs = buildAnalyticsQueryString(params);
    const token = getAccessToken();
    const res = await fetch(
      `${adminEnv.VITE_API_BASE_URL}/api/v1/admin/restaurants/${restaurantId}/analytics/export${qs}`,
      {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...getCsrfHeaders(),
        },
        credentials: 'include',
      },
    );
    captureCsrfHeader(res);
    if (!res.ok) {
      throw new Error(`Failed to download CSV (${res.status})`);
    }
    const blob = await res.blob();
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    const prefix =
      params?.type === 'orders'
        ? 'glup-orders-revenue'
        : params?.type === 'dishes'
          ? 'glup-top-dishes'
          : 'glup-tips-initiated';
    a.download = `${prefix}-${restaurantId}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  },

  getAuditLogs(
    restaurantId: string,
    params?: { limit?: number; offset?: number; entityType?: string },
  ): Promise<AuditLogsResponse> {
    const searchParams = new URLSearchParams();
    if (params?.limit !== undefined) searchParams.set('limit', String(params.limit));
    if (params?.offset !== undefined) searchParams.set('offset', String(params.offset));
    if (params?.entityType) searchParams.set('entityType', params.entityType);
    const qs = searchParams.toString();
    return request<AuditLogsResponse>(
      `/admin/restaurants/${restaurantId}/audit${qs ? `?${qs}` : ''}`,
      { method: 'GET' },
    );
  },

  getBillingPlans(): Promise<{ plans: BillingPlanItem[] }> {
    return request<{ plans: BillingPlanItem[] }>('/public/billing/plans', {
      method: 'GET',
    });
  },

  getBillingModules(): Promise<BillingModulesResponse> {
    return request<BillingModulesResponse>('/admin/billing/modules', {
      method: 'GET',
    });
  },

  quoteCustomPlan(
    modules: PlanModuleKey[],
    durationMonths: PlanDurationMonths,
  ): Promise<{ quote: CustomPlanQuoteResult }> {
    return request<{ quote: CustomPlanQuoteResult }>('/admin/billing/quote', {
      method: 'POST',
      body: JSON.stringify({ modules, durationMonths }),
    });
  },

  completeOnboardingPayment(
    selection: string | { modules: PlanModuleKey[]; durationMonths: PlanDurationMonths },
  ): Promise<{
    message: string;
    accessToken: string;
    subscription: {
      planId: string | null;
      planName: string;
      priceInr: number;
      monthlyFeeInr?: number;
      durationMonths: number;
      enabledModules?: PlanModuleKey[];
      status: string;
      currentPeriodEnd: string;
    };
    hasActivePlan: boolean;
    enabledModules?: PlanModuleKey[];
  }> {
    const payload = typeof selection === 'string' ? { planId: selection } : selection;
    return request('/admin/billing/onboarding/pay', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getPendingImpersonationRequest(restaurantId: string): Promise<PendingImpersonationResponse> {
    return request<PendingImpersonationResponse>(
      `/admin/restaurants/${restaurantId}/impersonation-requests/pending`,
      { method: 'GET' },
    );
  },

  respondToImpersonationRequest(
    restaurantId: string,
    requestId: string,
    action: 'approve' | 'decline' | 'revoke',
  ): Promise<{ message: string; status: 'approved' | 'declined' | 'revoked' }> {
    return request<{ message: string; status: 'approved' | 'declined' | 'revoked' }>(
      `/admin/restaurants/${restaurantId}/impersonation-requests/${requestId}/respond`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      },
    );
  },

  getSupportTickets(
    restaurantId: string,
    params?: { limit?: number; offset?: number },
  ): Promise<SupportTicketsResponse> {
    const searchParams = new URLSearchParams();
    if (params?.limit) searchParams.set('limit', String(params.limit));
    if (params?.offset) searchParams.set('offset', String(params.offset));
    const qs = searchParams.toString();
    return request<SupportTicketsResponse>(
      `/admin/restaurants/${restaurantId}/support/tickets${qs ? `?${qs}` : ''}`,
      { method: 'GET' },
    );
  },

  createSupportTicket(
    restaurantId: string,
    data: CreateSupportTicketInput,
  ): Promise<{ ticket: SupportTicketItem }> {
    return request<{ ticket: SupportTicketItem }>(
      `/admin/restaurants/${restaurantId}/support/tickets`,
      {
        method: 'POST',
        body: JSON.stringify(data),
      },
    );
  },

  getSupportTicketDetails(
    restaurantId: string,
    ticketId: string,
  ): Promise<{ ticket: SupportTicketItem }> {
    return request<{ ticket: SupportTicketItem }>(
      `/admin/restaurants/${restaurantId}/support/tickets/${ticketId}`,
      { method: 'GET' },
    );
  },

  getTeamUsers(
    restaurantId: string,
    role?: RestaurantUserRole,
  ): Promise<{ users: RestaurantUserDTO[] }> {
    const qs = role ? `?role=${encodeURIComponent(role)}` : '';
    return request<{ users: RestaurantUserDTO[] }>(
      `/admin/restaurants/${restaurantId}/users${qs}`,
      { method: 'GET' },
    );
  },

  createTeamUser(
    restaurantId: string,
    payload: CreateRestaurantUserInput,
  ): Promise<{ user: RestaurantUserDTO }> {
    return request<{ user: RestaurantUserDTO }>(`/admin/restaurants/${restaurantId}/users`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateTeamUser(
    restaurantId: string,
    userId: string,
    payload: UpdateRestaurantUserInput,
  ): Promise<{ user: RestaurantUserDTO }> {
    return request<{ user: RestaurantUserDTO }>(
      `/admin/restaurants/${restaurantId}/users/${userId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  },

  deleteTeamUser(
    restaurantId: string,
    userId: string,
  ): Promise<{ message: string; userId: string }> {
    return request<{ message: string; userId: string }>(
      `/admin/restaurants/${restaurantId}/users/${userId}`,
      {
        method: 'DELETE',
      },
    );
  },

  uploadMenuMedia(
    restaurantId: string,
    file: File,
  ): Promise<{ url: string; key: string; contentType: string; sizeBytes: number }> {
    const formData = new FormData();
    formData.append('file', file);
    return request<{ url: string; key: string; contentType: string; sizeBytes: number }>(
      `/admin/restaurants/${restaurantId}/media/upload`,
      {
        method: 'POST',
        body: formData,
      },
    );
  },

  getMenuCatalog(
    restaurantId: string,
    params?: {
      categoryId?: string;
      dietaryType?: DietaryType;
      availableOnly?: boolean;
      search?: string;
    },
  ): Promise<{ categories: CategoryDTO[]; items: MenuItemDTO[] }> {
    const searchParams = new URLSearchParams();
    if (params?.categoryId) searchParams.set('categoryId', params.categoryId);
    if (params?.dietaryType) searchParams.set('dietaryType', params.dietaryType);
    if (params?.availableOnly) searchParams.set('availableOnly', 'true');
    if (params?.search) searchParams.set('search', params.search);
    const qs = searchParams.toString();
    return request<{ categories: CategoryDTO[]; items: MenuItemDTO[] }>(
      `/admin/restaurants/${restaurantId}/menu${qs ? `?${qs}` : ''}`,
      { method: 'GET' },
    );
  },

  createMenuCategory(
    restaurantId: string,
    payload: CreateCategoryInput,
  ): Promise<{ category: CategoryDTO }> {
    return request<{ category: CategoryDTO }>(
      `/admin/restaurants/${restaurantId}/menu/categories`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  updateMenuCategory(
    restaurantId: string,
    categoryId: string,
    payload: UpdateCategoryInput,
  ): Promise<{ category: CategoryDTO }> {
    return request<{ category: CategoryDTO }>(
      `/admin/restaurants/${restaurantId}/menu/categories/${categoryId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  },

  reorderMenuCategories(
    restaurantId: string,
    orderedIds: string[],
  ): Promise<{ categories: CategoryDTO[] }> {
    return request<{ categories: CategoryDTO[] }>(
      `/admin/restaurants/${restaurantId}/menu/categories/reorder`,
      {
        method: 'PATCH',
        body: JSON.stringify({ orderedIds }),
      },
    );
  },

  deleteMenuCategory(restaurantId: string, categoryId: string): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(
      `/admin/restaurants/${restaurantId}/menu/categories/${categoryId}`,
      {
        method: 'DELETE',
      },
    );
  },

  createMenuItem(
    restaurantId: string,
    payload: CreateMenuItemInput,
  ): Promise<{ item: MenuItemDTO }> {
    return request<{ item: MenuItemDTO }>(`/admin/restaurants/${restaurantId}/menu/items`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateMenuItem(
    restaurantId: string,
    itemId: string,
    payload: UpdateMenuItemInput,
  ): Promise<{ item: MenuItemDTO }> {
    return request<{ item: MenuItemDTO }>(
      `/admin/restaurants/${restaurantId}/menu/items/${itemId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  },

  toggleMenuItemAvailability(
    restaurantId: string,
    itemId: string,
    isAvailable: boolean,
  ): Promise<{ item: MenuItemDTO }> {
    return request<{ item: MenuItemDTO }>(
      `/admin/restaurants/${restaurantId}/menu/items/${itemId}/availability`,
      {
        method: 'PATCH',
        body: JSON.stringify({ isAvailable }),
      },
    );
  },

  deleteMenuItem(restaurantId: string, itemId: string): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(
      `/admin/restaurants/${restaurantId}/menu/items/${itemId}`,
      {
        method: 'DELETE',
      },
    );
  },

  getInventory(restaurantId: string): Promise<{
    items: InventoryItemDTO[];
    summary: { totalItems: number; lowStockCount: number; outOfStockCount: number };
  }> {
    return request<{
      items: InventoryItemDTO[];
      summary: { totalItems: number; lowStockCount: number; outOfStockCount: number };
    }>(`/admin/restaurants/${restaurantId}/inventory`, { method: 'GET' });
  },

  createInventoryItem(
    restaurantId: string,
    payload: CreateInventoryItemInput,
  ): Promise<{ item: InventoryItemDTO }> {
    return request<{ item: InventoryItemDTO }>(`/admin/restaurants/${restaurantId}/inventory`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  updateInventoryItem(
    restaurantId: string,
    inventoryId: string,
    payload: UpdateInventoryItemInput,
  ): Promise<{ item: InventoryItemDTO }> {
    return request<{ item: InventoryItemDTO }>(
      `/admin/restaurants/${restaurantId}/inventory/${inventoryId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  },

  adjustInventoryStock(
    restaurantId: string,
    inventoryId: string,
    payload: AdjustInventoryStockInput,
  ): Promise<{ item: InventoryItemDTO }> {
    return request<{ item: InventoryItemDTO }>(
      `/admin/restaurants/${restaurantId}/inventory/${inventoryId}/adjust`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  deleteInventoryItem(restaurantId: string, inventoryId: string): Promise<{ deleted: boolean }> {
    return request<{ deleted: boolean }>(
      `/admin/restaurants/${restaurantId}/inventory/${inventoryId}`,
      {
        method: 'DELETE',
      },
    );
  },

  getOrders(
    restaurantId: string,
    params?: { status?: OrderStatus; limit?: number },
  ): Promise<{ orders: OrderDTO[] }> {
    const searchParams = new URLSearchParams();
    if (params?.status) searchParams.set('status', params.status);
    if (params?.limit !== undefined) searchParams.set('limit', String(params.limit));
    const qs = searchParams.toString();
    return request<{ orders: OrderDTO[] }>(
      `/admin/restaurants/${restaurantId}/orders${qs ? `?${qs}` : ''}`,
      { method: 'GET' },
    );
  },

  getOrder(restaurantId: string, orderId: string): Promise<{ order: OrderDTO }> {
    return request<{ order: OrderDTO }>(`/admin/restaurants/${restaurantId}/orders/${orderId}`, {
      method: 'GET',
    });
  },

  updateOrderStatus(
    restaurantId: string,
    orderId: string,
    status: Exclude<OrderStatus, 'pending' | 'cancelled'>,
  ): Promise<{ order: OrderDTO }> {
    return request<{ order: OrderDTO }>(
      `/admin/restaurants/${restaurantId}/orders/${orderId}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      },
    );
  },

  updateOrderItemStatus(
    restaurantId: string,
    orderId: string,
    itemId: string,
    kitchenStatus: OrderItemKitchenStatus,
  ): Promise<{ order: OrderDTO }> {
    return request<{ order: OrderDTO }>(
      `/admin/restaurants/${restaurantId}/orders/${orderId}/items/${itemId}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ kitchenStatus }),
      },
    );
  },

  cancelOrder(restaurantId: string, orderId: string, reason: string): Promise<{ order: OrderDTO }> {
    return request<{ order: OrderDTO }>(
      `/admin/restaurants/${restaurantId}/orders/${orderId}/cancel`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      },
    );
  },

  recordCounterPayment(
    restaurantId: string,
    orderId: string,
    payload: {
      provider: Extract<OrderPaymentProvider, 'counter_cash' | 'counter_upi' | 'counter_card'>;
      notes?: string;
    },
  ): Promise<{ order: OrderDTO }> {
    return request<{ order: OrderDTO }>(
      `/admin/restaurants/${restaurantId}/orders/${orderId}/payments/counter`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  recordSplitPayments(
    restaurantId: string,
    orderId: string,
    payload: RecordSplitPaymentsInput,
  ): Promise<{ order: OrderDTO }> {
    return request<{ order: OrderDTO }>(
      `/admin/restaurants/${restaurantId}/orders/${orderId}/payments/split`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  collectTakeawayOrder(restaurantId: string, orderId: string): Promise<{ order: OrderDTO }> {
    return request<{ order: OrderDTO }>(
      `/admin/restaurants/${restaurantId}/orders/${orderId}/takeaway/collect`,
      {
        method: 'POST',
      },
    );
  },

  getLoyaltyOverview(restaurantId: string): Promise<AdminLoyaltyOverviewResponseDTO> {
    return request<AdminLoyaltyOverviewResponseDTO>(`/admin/restaurants/${restaurantId}/loyalty`, {
      method: 'GET',
    });
  },

  updateLoyaltyProgram(
    restaurantId: string,
    payload: UpdateLoyaltyProgramInput,
  ): Promise<{ program: LoyaltyProgramDTO }> {
    return request<{ program: LoyaltyProgramDTO }>(
      `/admin/restaurants/${restaurantId}/loyalty/program`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  },

  createLoyaltyReward(
    restaurantId: string,
    payload: CreateLoyaltyRewardInput,
  ): Promise<{ reward: LoyaltyRewardDTO }> {
    return request<{ reward: LoyaltyRewardDTO }>(
      `/admin/restaurants/${restaurantId}/loyalty/rewards`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
    );
  },

  updateLoyaltyReward(
    restaurantId: string,
    rewardId: string,
    payload: UpdateLoyaltyRewardInput,
  ): Promise<{ reward: LoyaltyRewardDTO }> {
    return request<{ reward: LoyaltyRewardDTO }>(
      `/admin/restaurants/${restaurantId}/loyalty/rewards/${rewardId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
    );
  },

  deleteLoyaltyReward(restaurantId: string, rewardId: string): Promise<void> {
    return request<void>(`/admin/restaurants/${restaurantId}/loyalty/rewards/${rewardId}`, {
      method: 'DELETE',
    });
  },

  getBranches(): Promise<ListBranchesResponseDTO> {
    return request<ListBranchesResponseDTO>('/admin/auth/branches', {
      method: 'GET',
    });
  },

  switchBranch(targetRestaurantId: string): Promise<SwitchBranchResponseDTO> {
    return request<SwitchBranchResponseDTO>('/admin/auth/switch-branch', {
      method: 'POST',
      body: JSON.stringify({ targetRestaurantId }),
    });
  },

  createBranchOutlet(payload: CreateBranchOutletInput): Promise<{
    group: { id: string; name: string; slug: string };
    branch: BranchOutletSummaryDTO;
  }> {
    return request<{
      group: { id: string; name: string; slug: string };
      branch: BranchOutletSummaryDTO;
    }>('/admin/branches', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
