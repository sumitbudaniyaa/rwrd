import type {
  CategoryDTO,
  MenuItemDTO,
  OrderDTO,
  OrderItemKitchenStatus,
  OrderStatus,
  PlanModuleKey,
  ProblemDetails,
  ShiftPinLoginInput,
} from '@tiptable/shared';
import { kitchenEnv } from '../config/env.js';

export class ApiError extends Error {
  constructor(
    public readonly problem: ProblemDetails,
    public readonly status: number,
  ) {
    super(problem.detail || problem.title || `API error (${status})`);
    this.name = 'ApiError';
  }
}

export interface KitchenUser {
  id: string;
  email: string | null;
  staffCode?: string | null;
  fullName: string;
  role: string;
  restaurantId?: string;
  totpEnabled?: boolean;
  hasActivePlan?: boolean;
  enabledModules?: PlanModuleKey[];
}

export interface KitchenRestaurant {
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
  user: KitchenUser;
}

export interface MfaChallengeResponse {
  accessToken: string;
  expiresInSeconds: number;
  user: KitchenUser;
}

export interface RefreshResponse {
  accessToken: string;
  expiresInSeconds: number;
}

export interface MeResponse {
  user: KitchenUser;
  restaurant: KitchenRestaurant;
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

async function request<T>(
  endpoint: string,
  options: RequestInit = {},
  isRetry = false,
): Promise<T> {
  const url = `${kitchenEnv.VITE_API_BASE_URL}/api/v1${endpoint}`;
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

  getOrders(restaurantId: string, limit = 150): Promise<{ orders: OrderDTO[] }> {
    return request<{ orders: OrderDTO[] }>(
      `/admin/restaurants/${restaurantId}/orders?limit=${limit}`,
    );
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

  getKdsMenu(
    restaurantId: string,
    search?: string,
  ): Promise<{ categories: CategoryDTO[]; items: MenuItemDTO[] }> {
    const qs = search?.trim() ? `?search=${encodeURIComponent(search.trim())}` : '';
    return request<{ categories: CategoryDTO[]; items: MenuItemDTO[] }>(
      `/admin/restaurants/${restaurantId}/kds/menu${qs}`,
    );
  },

  toggleMenuAvailability(
    restaurantId: string,
    itemId: string,
    isAvailable: boolean,
  ): Promise<{ item: MenuItemDTO }> {
    return request<{ item: MenuItemDTO }>(
      `/admin/restaurants/${restaurantId}/kds/menu/${itemId}/availability`,
      {
        method: 'PATCH',
        body: JSON.stringify({ isAvailable }),
      },
    );
  },
};
