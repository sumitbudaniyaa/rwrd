import { z } from 'zod';
import type { CategoryDTO, MenuItemDTO } from './menu.js';
import type {
  OrderDTO,
  OrderItemKitchenStatus,
  OrderPaymentStatus,
  OrderStatus,
} from './orders.js';
import type { TableSessionDTO, TableWithSessionDTO, WaiterCallDTO } from './tableSessions.js';

export const RESTAURANT_ROOM_PREFIX = 'restaurant:' as const;
export const DINER_TABLE_ROOM_PREFIX = 'diner:table:' as const;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function getRestaurantRoom(restaurantId: string): string {
  return `${RESTAURANT_ROOM_PREFIX}${restaurantId}`;
}

export function getDinerTableRoom(restaurantId: string, tableId: string): string {
  return `${DINER_TABLE_ROOM_PREFIX}${restaurantId}:${tableId}`;
}

export function parseRestaurantRoom(room: string): string | null {
  if (!room.startsWith(RESTAURANT_ROOM_PREFIX)) {
    return null;
  }
  const rest = room.slice(RESTAURANT_ROOM_PREFIX.length);
  const colonIdx = rest.indexOf(':');
  const candidate = colonIdx === -1 ? rest : rest.slice(0, colonIdx);
  return UUID_REGEX.test(candidate) ? candidate : null;
}

export function parseDinerTableRoom(
  room: string,
): { restaurantId: string; tableId: string } | null {
  if (!room.startsWith(DINER_TABLE_ROOM_PREFIX)) {
    return null;
  }
  const parts = room.slice(DINER_TABLE_ROOM_PREFIX.length).split(':');
  if (parts.length !== 2) {
    return null;
  }
  const [restaurantId, tableId] = parts;
  if (!restaurantId || !tableId || !UUID_REGEX.test(restaurantId) || !UUID_REGEX.test(tableId)) {
    return null;
  }
  return { restaurantId, tableId };
}

export const REALTIME_ERROR_CODES = [
  'UNAUTHORIZED',
  'FORBIDDEN_CROSS_TENANT',
  'FORBIDDEN_ROLE',
  'MODULE_NOT_INCLUDED',
  'INVALID_ROOM',
  'TOKEN_EXPIRED',
  'INVALID_PAYLOAD',
] as const;
export type RealtimeErrorCode = (typeof REALTIME_ERROR_CODES)[number];

export const RoomJoinRequestSchema = z.object({
  room: z.string().trim().min(3, 'Room identifier is required').max(128),
});
export type RoomJoinRequest = z.infer<typeof RoomJoinRequestSchema>;

export const TelemetryPingRequestSchema = z.object({
  clientSentAtMs: z.number().finite().nonnegative(),
});
export type TelemetryPingRequest = z.infer<typeof TelemetryPingRequestSchema>;

export const AuthRefreshRequestSchema = z.object({
  token: z.string().trim().min(10, 'Access token is required'),
});
export type AuthRefreshRequest = z.infer<typeof AuthRefreshRequestSchema>;

export interface RealtimeAckResponse {
  ok: boolean;
  room?: string;
  code?: RealtimeErrorCode;
  message?: string;
}

export interface TelemetryPongResponse {
  ok: true;
  clientSentAtMs: number;
  serverReceivedAtMs: number;
  serverEmittedAt: string;
}

export interface RealtimeConnectedPayload {
  socketId: string;
  audience: 'staff' | 'diner';
  restaurantId: string;
  tableId: string | null;
  room: string;
  connectedAt: string;
}

export interface RealtimeEventEnvelope<T> {
  eventId: string;
  restaurantId: string;
  emittedAt: string;
  emittedAtMs: number;
  payload: T;
}

export interface OrderCreatedEventPayload {
  order: OrderDTO;
}

export interface OrderStatusChangedEventPayload {
  order: OrderDTO;
  previousStatus: OrderStatus;
  status: OrderStatus;
}

export interface OrderItemStatusChangedEventPayload {
  order: OrderDTO;
  itemId: string;
  kitchenStatus: OrderItemKitchenStatus;
}

export interface OrderPaymentUpdatedEventPayload {
  order: OrderDTO;
  paymentStatus: OrderPaymentStatus;
  source: 'counter' | 'razorpay_verify' | 'razorpay_webhook';
}

export interface OrderCancelledEventPayload {
  order: OrderDTO;
  previousStatus: OrderStatus;
  reason: string;
}

export interface MenuItemAvailabilityChangedEventPayload {
  menuItemId: string;
  itemName: string;
  isAvailable: boolean;
  source: 'admin' | 'auto_stock_86';
}

export interface MenuCatalogUpdatedEventPayload {
  action:
    | 'category_created'
    | 'category_updated'
    | 'category_deleted'
    | 'categories_reordered'
    | 'item_created'
    | 'item_updated'
    | 'item_deleted';
  entityId: string;
  item?: MenuItemDTO;
  category?: CategoryDTO;
}

export interface TableSessionUpdatedEventPayload {
  action: 'seated' | 'bill_requested' | 'closed' | 'joined';
  tableId: string;
  session: TableSessionDTO;
}

export interface TableConfigUpdatedEventPayload {
  table: TableWithSessionDTO;
}

export interface WaiterCallCreatedEventPayload {
  waiterCall: WaiterCallDTO;
}

export interface WaiterCallUpdatedEventPayload {
  waiterCall: WaiterCallDTO;
  action: 'acknowledge' | 'resolve' | 'session_closed';
}

export interface RealtimeTelemetrySnapshot {
  status: 'operational' | 'degraded' | 'offline';
  initialized: boolean;
  adapter: 'redis' | 'memory' | 'uninitialized';
  redisAdapterConfigured: boolean;
  connectedSockets: number;
  staffSockets: number;
  dinerSockets: number;
  activeRestaurantRooms: number;
  eventsEmitted: number;
  emitErrors: number;
  crossTenantJoinRejections: number;
  avgEmitLatencyMs: number;
  p95EmitLatencyMs: number;
  lastEventAt: string | null;
}

export interface ServerToClientEvents {
  'realtime:connected': (payload: RealtimeConnectedPayload) => void;
  'order:created': (event: RealtimeEventEnvelope<OrderCreatedEventPayload>) => void;
  'order:status_changed': (event: RealtimeEventEnvelope<OrderStatusChangedEventPayload>) => void;
  'order:item_status_changed': (
    event: RealtimeEventEnvelope<OrderItemStatusChangedEventPayload>,
  ) => void;
  'order:payment_updated': (event: RealtimeEventEnvelope<OrderPaymentUpdatedEventPayload>) => void;
  'order:cancelled': (event: RealtimeEventEnvelope<OrderCancelledEventPayload>) => void;
  'menu:item_availability_changed': (
    event: RealtimeEventEnvelope<MenuItemAvailabilityChangedEventPayload>,
  ) => void;
  'menu:catalog_updated': (event: RealtimeEventEnvelope<MenuCatalogUpdatedEventPayload>) => void;
  'table:session_updated': (event: RealtimeEventEnvelope<TableSessionUpdatedEventPayload>) => void;
  'table:config_updated': (event: RealtimeEventEnvelope<TableConfigUpdatedEventPayload>) => void;
  'waiter_call:created': (event: RealtimeEventEnvelope<WaiterCallCreatedEventPayload>) => void;
  'waiter_call:updated': (event: RealtimeEventEnvelope<WaiterCallUpdatedEventPayload>) => void;
}

export interface ClientToServerEvents {
  'room:join': (payload: RoomJoinRequest, ack?: (response: RealtimeAckResponse) => void) => void;
  'telemetry:ping': (
    payload: TelemetryPingRequest,
    ack?: (response: TelemetryPongResponse) => void,
  ) => void;
  'auth:refresh': (
    payload: AuthRefreshRequest,
    ack?: (response: RealtimeAckResponse) => void,
  ) => void;
}
