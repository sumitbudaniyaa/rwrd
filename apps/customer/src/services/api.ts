import { clientEnv } from '../config/env.js';
import type {
  CategoryDTO,
  CreateRazorpayOrderResponse,
  CreateTipIntentInput,
  CreateWaiterCallPublicInput,
  DietaryType,
  JoinTableSessionPublicInput,
  MenuItemDTO,
  OrderDTO,
  PlaceOrderResponse,
  PlacePublicOrderInput,
  ProblemDetails,
  PublicLoyaltyOverviewDTO,
  RequestDinerOtpInput,
  RequestDinerOtpResponseDTO,
  ResolveTokenResponse,
  ReviewTapRequest,
  StaffPublic,
  TableSessionDTO,
  TipIntentResponse,
  ToggleDinerFavoriteInput,
  VerifyDinerOtpInput,
  VerifyDinerOtpResponseDTO,
  VerifyRazorpayPaymentInput,
  VerifyRazorpayPaymentResponse,
  WaiterCallDTO,
} from '@tiptable/shared';

export interface PublicMenuCatalogResponse {
  categories: CategoryDTO[];
  items: MenuItemDTO[];
}

export interface JoinTableSessionResponse {
  session: TableSessionDTO;
  created: boolean;
  tableNumber: string;
}

export interface WaiterCallResponse {
  call: WaiterCallDTO;
  deduplicated: boolean;
}

export interface WaiterCallStatusResponse {
  tableId: string;
  tableNumber: string;
  calls: WaiterCallDTO[];
  activeSession: TableSessionDTO | null;
}

export interface PublicSessionOrdersResponse {
  tableId: string;
  tableNumber: string;
  sessionId: string | null;
  orders: OrderDTO[];
}

export function resolveMediaUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  if (rawUrl.startsWith('/api/')) {
    return `${clientEnv.VITE_API_BASE_URL}${rawUrl}`;
  }
  return rawUrl;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly problem: ProblemDetails,
  ) {
    super(problem.detail || problem.title);
    this.name = 'ApiError';
  }
}

async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const url = `${clientEnv.VITE_API_BASE_URL}${endpoint}`;
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };

  const response = await fetch(url, { ...options, headers });

  if (!response.ok) {
    let problem: ProblemDetails;
    try {
      problem = (await response.json()) as ProblemDetails;
    } catch {
      problem = {
        type: 'https://glup.in/errors/unknown',
        title: response.statusText,
        status: response.status,
        detail: 'An unexpected network error occurred.',
        instance: endpoint,
        code: 'NETWORK_ERROR',
        requestId: 'unknown',
      };
    }
    throw new ApiError(response.status, problem);
  }

  if (response.status === 204) {
    return null as T;
  }

  return (await response.json()) as T;
}

export const api = {
  /**
   * Resolves table QR token to retrieve restaurant branding and table data.
   */
  resolveToken: (token: string): Promise<ResolveTokenResponse> => {
    return request<ResolveTokenResponse>(
      `/api/v1/public/restaurants/token/${encodeURIComponent(token)}`,
    );
  },

  /**
   * Retrieves active waitstaff for diner selection.
   */
  getStaff: (restaurantId: string, token?: string): Promise<{ staff: StaffPublic[] }> => {
    const query = token ? `?token=${encodeURIComponent(token)}` : '';
    return request<{ staff: StaffPublic[] }>(
      `/api/v1/public/restaurants/${encodeURIComponent(restaurantId)}/staff${query}`,
    );
  },

  /**
   * Generates tip intent and standardized UPI deep link.
   */
  createTipIntent: (input: CreateTipIntentInput): Promise<TipIntentResponse> => {
    return request<TipIntentResponse>('/api/v1/public/tips/intent', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  /**
   * Tracks customer tap on Google Review link.
   */
  trackReviewTap: (restaurantId: string, input: ReviewTapRequest): Promise<void> => {
    return request<void>(
      `/api/v1/public/restaurants/${encodeURIComponent(restaurantId)}/review-tap`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
  },

  /**
   * Retrieves active menu categories, dishes, and modifier groups for ordering-enabled venues.
   */
  getMenu: (
    restaurantId: string,
    filters?: { categoryId?: string; dietaryType?: DietaryType; search?: string },
  ): Promise<PublicMenuCatalogResponse> => {
    const params = new URLSearchParams();
    if (filters?.categoryId) params.set('categoryId', filters.categoryId);
    if (filters?.dietaryType) params.set('dietaryType', filters.dietaryType);
    if (filters?.search) params.set('search', filters.search);
    const qs = params.toString();
    return request<PublicMenuCatalogResponse>(
      `/api/v1/public/restaurants/${encodeURIComponent(restaurantId)}/menu${qs ? `?${qs}` : ''}`,
    );
  },

  /**
   * Idempotently opens or joins an active dining table session from QR context.
   */
  joinTableSession: (input: JoinTableSessionPublicInput): Promise<JoinTableSessionResponse> => {
    return request<JoinTableSessionResponse>('/api/v1/public/table-sessions/join', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  /**
   * Submits or deduplicates a diner waiter-call request.
   */
  createWaiterCall: (input: CreateWaiterCallPublicInput): Promise<WaiterCallResponse> => {
    return request<WaiterCallResponse>('/api/v1/public/waiter-calls', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  /**
   * Retrieves live waiter-call status and active dining session summary for this table token.
   */
  getWaiterCallStatus: (token: string): Promise<WaiterCallStatusResponse> => {
    return request<WaiterCallStatusResponse>(
      `/api/v1/public/waiter-calls/status?token=${encodeURIComponent(token)}`,
    );
  },

  /**
   * Submits an idempotent dine-in customer order (totals calculated strictly on server).
   */
  placeOrder: (
    input: PlacePublicOrderInput,
    dinerToken?: string | null,
  ): Promise<PlaceOrderResponse> => {
    return request<PlaceOrderResponse>('/api/v1/public/orders', {
      method: 'POST',
      ...(dinerToken ? { headers: { Authorization: `Bearer ${dinerToken}` } } : {}),
      body: JSON.stringify(input),
    });
  },

  /**
   * Lists orders placed under the active dining session for this table token.
   */
  getSessionOrders: (token: string): Promise<PublicSessionOrdersResponse> => {
    return request<PublicSessionOrdersResponse>(
      `/api/v1/public/orders/session?token=${encodeURIComponent(token)}`,
    );
  },

  /**
   * Retrieves live kitchen and payment details for a single table order.
   */
  getOrder: (token: string, orderId: string): Promise<{ order: OrderDTO }> => {
    return request<{ order: OrderDTO }>(
      `/api/v1/public/orders/${encodeURIComponent(orderId)}?token=${encodeURIComponent(token)}`,
    );
  },

  /**
   * Initiates (or reuses) a Razorpay payment order for an unpaid table food order.
   */
  createRazorpayOrder: (
    orderId: string,
    token: string,
    splitOptions?: { amountPaise?: number; splitLabel?: string },
  ): Promise<CreateRazorpayOrderResponse> => {
    return request<CreateRazorpayOrderResponse>(
      `/api/v1/public/orders/${encodeURIComponent(orderId)}/payments/razorpay/create`,
      {
        method: 'POST',
        body: JSON.stringify({
          token,
          ...(splitOptions?.amountPaise ? { amountPaise: splitOptions.amountPaise } : {}),
          ...(splitOptions?.splitLabel ? { splitLabel: splitOptions.splitLabel } : {}),
        }),
      },
    );
  },

  /**
   * Verifies Razorpay Checkout signature via server-side HMAC-SHA256.
   */
  verifyRazorpayPayment: (
    orderId: string,
    input: VerifyRazorpayPaymentInput,
  ): Promise<VerifyRazorpayPaymentResponse> => {
    return request<VerifyRazorpayPaymentResponse>(
      `/api/v1/public/orders/${encodeURIComponent(orderId)}/payments/razorpay/verify`,
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
  },

  /**
   * Retrieves loyalty program configuration, active perks, and verified diner profile.
   */
  getLoyaltyOverview: (
    token: string,
    dinerToken?: string | null,
  ): Promise<PublicLoyaltyOverviewDTO> => {
    return request<PublicLoyaltyOverviewDTO>(
      `/api/v1/public/loyalty/overview?token=${encodeURIComponent(token)}`,
      {
        ...(dinerToken ? { headers: { Authorization: `Bearer ${dinerToken}` } } : {}),
      },
    );
  },

  /**
   * Requests a DPDP Act 2023 consented phone verification OTP challenge.
   */
  requestLoyaltyOtp: (input: RequestDinerOtpInput): Promise<RequestDinerOtpResponseDTO> => {
    return request<RequestDinerOtpResponseDTO>('/api/v1/public/loyalty/otp/request', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  /**
   * Verifies a 6-digit OTP and returns a scoped diner loyalty session token.
   */
  verifyLoyaltyOtp: (input: VerifyDinerOtpInput): Promise<VerifyDinerOtpResponseDTO> => {
    return request<VerifyDinerOtpResponseDTO>('/api/v1/public/loyalty/otp/verify', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  /**
   * Toggles a menu item favorite on an authenticated diner profile.
   */
  toggleLoyaltyFavorite: (
    input: ToggleDinerFavoriteInput,
    dinerToken: string,
  ): Promise<{ isFavorite: boolean; favoriteMenuItemIds: string[] }> => {
    return request<{ isFavorite: boolean; favoriteMenuItemIds: string[] }>(
      '/api/v1/public/loyalty/favorites/toggle',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${dinerToken}` },
        body: JSON.stringify(input),
      },
    );
  },

  /**
   * Executes DPDP Act 2023 self-service erasure of diner loyalty PII & favorites.
   */
  eraseLoyaltyProfile: (token: string, dinerToken: string): Promise<{ deleted: true }> => {
    return request<{ deleted: true }>(
      `/api/v1/public/loyalty/me?token=${encodeURIComponent(token)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${dinerToken}` },
      },
    );
  },
};
