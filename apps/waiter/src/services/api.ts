import type {
  CategoryDTO,
  MenuItemDTO,
  OrderDTO,
  OrderStatus,
  OrderType,
  PlaceOrderResponse,
  PlaceStaffOrderInput,
  PlanModuleKey,
  ProblemDetails,
  RecordCounterPaymentInput,
  RecordSplitPaymentsInput,
  ShiftPinLoginInput,
  TableSessionDTO,
  TableWithSessionDTO,
  WaiterCallDTO,
} from '@tiptable/shared';
import { waiterEnv } from '../config/env.js';

export class ApiError extends Error {
  constructor(
    public readonly problem: ProblemDetails,
    public readonly status: number,
  ) {
    super(problem.detail || problem.title || `API error (${status})`);
    this.name = 'ApiError';
  }
}

export interface WaiterUser {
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
  enabledModules?: PlanModuleKey[];
}

export interface WaiterRestaurant {
  id: string;
  name: string;
  slug: string;
  logoUrl?: string | null;
  enabledModules?: PlanModuleKey[];
}

export interface LoginResponse {
  mfaRequired: boolean;
  tempToken?: string;
  accessToken?: string;
  expiresInSeconds?: number;
  user: WaiterUser;
}

export interface MfaChallengeResponse {
  accessToken: string;
  expiresInSeconds: number;
  user: WaiterUser;
}

export interface RefreshResponse {
  accessToken: string;
  expiresInSeconds: number;
}

export interface MeResponse {
  user: WaiterUser;
  restaurant: WaiterRestaurant;
}

export interface FloorStateResponse {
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
}

let inMemoryToken: string | null = null;
let csrfTokenMemory: string | null = null;
let activeRefreshPromise: Promise<RefreshResponse> | null = null;

type UnauthorizedHandler = (problem?: ProblemDetails) => void;
type TokenRefreshedHandler = (token: string) => void;

let unauthorizedHandler: UnauthorizedHandler | null = null;
let tokenRefreshedHandler: TokenRefreshedHandler | null = null;

function readCsrfCookie(): string | null {
  if (typeof document === 'undefined') return null;
  const match = document.cookie.match(/(?:^|;\s*)tiptable_csrf=([^;]+)/);
  return match && match[1] ? decodeURIComponent(match[1]) : null;
}

function captureCsrfHeader(response: Response): void {
  const token = response.headers.get('x-csrf-token');
  if (token) {
    csrfTokenMemory = token;
  }
}

export function setOnUnauthorized(handler: UnauthorizedHandler | null): void {
  unauthorizedHandler = handler;
}

export function setOnTokenRefreshed(handler: TokenRefreshedHandler | null): void {
  tokenRefreshedHandler = handler;
}

export function setAccessToken(token: string | null): void {
  inMemoryToken = token;
}

export function getAccessToken(): string | null {
  return inMemoryToken;
}

export function resolveMediaUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  if (url.startsWith('http://') || url.startsWith('https://')) {
    return url;
  }
  const normalized = url.startsWith('/') ? url : `/${url}`;
  return `${waiterEnv.VITE_API_BASE_URL}${normalized}`;
}

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  isRetry = false,
): Promise<T> {
  const url = `${waiterEnv.VITE_API_BASE_URL}/api/v1${endpoint}`;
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

  if (
    response.status === 401 &&
    !isRetry &&
    !endpoint.includes('/auth/login') &&
    !endpoint.includes('/auth/pin-login') &&
    !endpoint.includes('/auth/refresh')
  ) {
    try {
      const refreshData = await api.refresh();
      if (refreshData.accessToken) {
        setAccessToken(refreshData.accessToken);
        tokenRefreshedHandler?.(refreshData.accessToken);
        return request<T>(endpoint, options, true);
      }
    } catch {
      // Refresh failed; fall through to error handling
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
      !endpoint.includes('/auth/pin-login')
    ) {
      unauthorizedHandler?.(problem);
    }

    throw new ApiError(problem, response.status);
  }

  return response.json() as Promise<T>;
}

export const api = {
  loginByPin(input: ShiftPinLoginInput): Promise<LoginResponse> {
    return request<LoginResponse>('/admin/auth/pin-login', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  login(email: string, password: string): Promise<LoginResponse> {
    return request<LoginResponse>('/admin/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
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
    const refreshTask = request<RefreshResponse>('/admin/auth/refresh', { method: 'POST' }, true)
      .then((res) => {
        if (res.accessToken) {
          tokenRefreshedHandler?.(res.accessToken);
        }
        return res;
      })
      .finally(() => {
        queueMicrotask(() => {
          if (activeRefreshPromise === refreshTask) {
            activeRefreshPromise = null;
          }
        });
      });
    activeRefreshPromise = refreshTask;
    return refreshTask;
  },

  getMe(): Promise<MeResponse> {
    return request<MeResponse>('/admin/auth/me');
  },

  logout(): Promise<void> {
    return request<void>('/admin/auth/logout', { method: 'POST' });
  },

  getFloorState(restaurantId: string): Promise<FloorStateResponse> {
    return request<FloorStateResponse>(`/admin/restaurants/${restaurantId}/tables/floor`);
  },

  seatTable(
    restaurantId: string,
    tableId: string,
    partySize?: number,
  ): Promise<{ session: TableSessionDTO; created: boolean }> {
    return request<{ session: TableSessionDTO; created: boolean }>(
      `/admin/restaurants/${restaurantId}/tables/${tableId}/seat`,
      {
        method: 'POST',
        body: JSON.stringify(partySize ? { partySize } : {}),
      },
    );
  },

  requestBill(restaurantId: string, tableId: string): Promise<{ session: TableSessionDTO }> {
    return request<{ session: TableSessionDTO }>(
      `/admin/restaurants/${restaurantId}/tables/${tableId}/request-bill`,
      { method: 'POST' },
    );
  },

  freeTable(
    restaurantId: string,
    tableId: string,
  ): Promise<{ closedSession: TableSessionDTO | null; freed: boolean }> {
    return request<{ closedSession: TableSessionDTO | null; freed: boolean }>(
      `/admin/restaurants/${restaurantId}/tables/${tableId}/free`,
      { method: 'POST' },
    );
  },

  getWaiterCalls(
    restaurantId: string,
    activeOnly = true,
  ): Promise<{ waiterCalls: WaiterCallDTO[] }> {
    return request<{ waiterCalls: WaiterCallDTO[] }>(
      `/admin/restaurants/${restaurantId}/waiter-calls?activeOnly=${activeOnly ? 'true' : 'false'}`,
    );
  },

  respondWaiterCall(
    restaurantId: string,
    callId: string,
    action: 'acknowledge' | 'resolve',
  ): Promise<{ waiterCall: WaiterCallDTO }> {
    return request<{ waiterCall: WaiterCallDTO }>(
      `/admin/restaurants/${restaurantId}/waiter-calls/${callId}/respond`,
      {
        method: 'POST',
        body: JSON.stringify({ action }),
      },
    );
  },

  getPosMenu(restaurantId: string): Promise<{ categories: CategoryDTO[]; items: MenuItemDTO[] }> {
    return request<{ categories: CategoryDTO[]; items: MenuItemDTO[] }>(
      `/admin/restaurants/${restaurantId}/orders/menu`,
    );
  },

  getOrders(
    restaurantId: string,
    filters?: {
      status?: OrderStatus;
      orderType?: OrderType;
      tableSessionId?: string;
      tableId?: string;
      limit?: number;
    },
  ): Promise<{ orders: OrderDTO[] }> {
    const params = new URLSearchParams();
    if (filters?.status) params.set('status', filters.status);
    if (filters?.orderType) params.set('orderType', filters.orderType);
    if (filters?.tableSessionId) params.set('tableSessionId', filters.tableSessionId);
    if (filters?.tableId) params.set('tableId', filters.tableId);
    if (filters?.limit) params.set('limit', String(filters.limit));
    const qs = params.toString();
    return request<{ orders: OrderDTO[] }>(
      `/admin/restaurants/${restaurantId}/orders${qs ? `?${qs}` : ''}`,
    );
  },

  getTakeawayQueue(restaurantId: string): Promise<{ orders: OrderDTO[] }> {
    return request<{ orders: OrderDTO[] }>(
      `/admin/restaurants/${restaurantId}/orders/takeaway-queue`,
    );
  },

  placeOrder(restaurantId: string, input: PlaceStaffOrderInput): Promise<PlaceOrderResponse> {
    return request<PlaceOrderResponse>(`/admin/restaurants/${restaurantId}/orders`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateOrderStatus(
    restaurantId: string,
    orderId: string,
    status: Exclude<OrderStatus, 'pending'>,
    cancelReason?: string,
  ): Promise<{ order: OrderDTO }> {
    return request<{ order: OrderDTO }>(
      `/admin/restaurants/${restaurantId}/orders/${orderId}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status, ...(cancelReason ? { cancelReason } : {}) }),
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
    input: RecordCounterPaymentInput,
  ): Promise<{ order: OrderDTO }> {
    return request<{ order: OrderDTO }>(
      `/admin/restaurants/${restaurantId}/orders/${orderId}/payments/counter`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
  },

  recordSplitPayments(
    restaurantId: string,
    orderId: string,
    input: RecordSplitPaymentsInput,
  ): Promise<{ order: OrderDTO }> {
    return request<{ order: OrderDTO }>(
      `/admin/restaurants/${restaurantId}/orders/${orderId}/payments/split`,
      {
        method: 'POST',
        body: JSON.stringify(input),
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
};
