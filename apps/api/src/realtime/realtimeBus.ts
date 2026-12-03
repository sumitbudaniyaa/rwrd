import { randomUUID } from 'node:crypto';
import type { Server as SocketIOServer } from 'socket.io';
import {
  getDinerTableRoom,
  getRestaurantRoom,
  RESTAURANT_ROOM_PREFIX,
  type ClientToServerEvents,
  type MenuCatalogUpdatedEventPayload,
  type MenuItemAvailabilityChangedEventPayload,
  type OrderDTO,
  type OrderItemKitchenStatus,
  type OrderStatus,
  type RealtimeEventEnvelope,
  type RealtimeTelemetrySnapshot,
  type ServerToClientEvents,
  type TableConfigUpdatedEventPayload,
  type TableSessionUpdatedEventPayload,
  type WaiterCallDTO,
} from '@tiptable/shared';
import { logger } from '../utils/logger.js';

export interface SocketAuthContext {
  audience: 'staff' | 'diner';
  restaurantId: string;
  userId?: string | undefined;
  role?: string | undefined;
  tableId?: string | null | undefined;
  tableNumber?: string | null | undefined;
  qrToken?: string | undefined;
  room: string;
}

export type AppSocketServer = SocketIOServer<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketAuthContext
>;

type EnvelopeEventName = Exclude<keyof ServerToClientEvents, 'realtime:connected'>;

const LATENCY_SAMPLE_WINDOW = 200;

function sanitizeOrderForDiner(order: OrderDTO): OrderDTO {
  return {
    ...order,
    placedByUserId: null,
    payments: order.payments.map((payment) => ({
      ...payment,
      collectedByUserId: null,
    })),
  };
}

function sanitizeWaiterCallForDiner(call: WaiterCallDTO): WaiterCallDTO {
  return {
    ...call,
    acknowledgedByUserId: null,
  };
}

export class RealtimeBus {
  private io: AppSocketServer | null = null;
  private adapter: 'redis' | 'memory' | 'uninitialized' = 'uninitialized';
  private redisAdapterConfigured = false;
  private eventsEmitted = 0;
  private emitErrors = 0;
  private crossTenantJoinRejections = 0;
  private emitLatenciesMs: number[] = [];
  private lastEventAt: string | null = null;

  attachServer(
    io: AppSocketServer,
    options: { adapter: 'redis' | 'memory'; redisAdapterConfigured: boolean },
  ): void {
    this.io = io;
    this.adapter = options.adapter;
    this.redisAdapterConfigured = options.redisAdapterConfigured;
  }

  detachServer(): void {
    this.io = null;
    this.adapter = 'uninitialized';
    this.redisAdapterConfigured = false;
  }

  resetTelemetry(): void {
    this.eventsEmitted = 0;
    this.emitErrors = 0;
    this.crossTenantJoinRejections = 0;
    this.emitLatenciesMs = [];
    this.lastEventAt = null;
  }

  recordCrossTenantRejection(): void {
    this.crossTenantJoinRejections += 1;
  }

  private recordLatency(elapsedMs: number): void {
    this.emitLatenciesMs.push(Number(elapsedMs.toFixed(3)));
    if (this.emitLatenciesMs.length > LATENCY_SAMPLE_WINDOW) {
      this.emitLatenciesMs.shift();
    }
  }

  private emitEnvelope<K extends EnvelopeEventName>(
    rooms: readonly string[],
    event: K,
    restaurantId: string,
    payload: Parameters<ServerToClientEvents[K]>[0] extends RealtimeEventEnvelope<infer P>
      ? P
      : never,
  ): void {
    const server = this.io;
    if (!server || rooms.length === 0) {
      return;
    }

    const started = performance.now();
    const emittedAtMs = Date.now();
    const emittedAt = new Date(emittedAtMs).toISOString();
    const envelope: RealtimeEventEnvelope<typeof payload> = {
      eventId: randomUUID(),
      restaurantId,
      emittedAt,
      emittedAtMs,
      payload,
    };

    try {
      let emitter = server.to(rooms[0]!);
      for (let i = 1; i < rooms.length; i += 1) {
        emitter = emitter.to(rooms[i]!);
      }
      // Safe cast because event + envelope match ServerToClientEvents[K]
      (emitter.emit as (ev: string, data: unknown) => boolean)(event, envelope);
      this.eventsEmitted += 1;
      this.lastEventAt = emittedAt;
      this.recordLatency(performance.now() - started);
    } catch (error) {
      this.emitErrors += 1;
      logger.warn({ error, event, restaurantId }, 'Failed to publish real-time event');
    }
  }

  private findActiveDinerRoomsForRestaurant(restaurantId: string): string[] {
    if (!this.io) return [];
    const prefix = `diner:table:${restaurantId}:`;
    const matched: string[] = [];
    for (const roomName of this.io.sockets.adapter.rooms.keys()) {
      if (roomName.startsWith(prefix)) {
        matched.push(roomName);
      }
    }
    return matched;
  }

  emitOrderCreated(order: OrderDTO): void {
    const staffRoom = getRestaurantRoom(order.restaurantId);
    this.emitEnvelope([staffRoom], 'order:created', order.restaurantId, { order });

    if (order.tableId) {
      const dinerRoom = getDinerTableRoom(order.restaurantId, order.tableId);
      this.emitEnvelope([dinerRoom], 'order:created', order.restaurantId, {
        order: sanitizeOrderForDiner(order),
      });
    }
  }

  emitOrderStatusChanged(order: OrderDTO, previousStatus: OrderStatus): void {
    const staffRoom = getRestaurantRoom(order.restaurantId);
    this.emitEnvelope([staffRoom], 'order:status_changed', order.restaurantId, {
      order,
      previousStatus,
      status: order.status,
    });

    if (order.tableId) {
      const dinerRoom = getDinerTableRoom(order.restaurantId, order.tableId);
      this.emitEnvelope([dinerRoom], 'order:status_changed', order.restaurantId, {
        order: sanitizeOrderForDiner(order),
        previousStatus,
        status: order.status,
      });
    }
  }

  emitOrderItemStatusChanged(
    order: OrderDTO,
    itemId: string,
    kitchenStatus: OrderItemKitchenStatus,
  ): void {
    const staffRoom = getRestaurantRoom(order.restaurantId);
    this.emitEnvelope([staffRoom], 'order:item_status_changed', order.restaurantId, {
      order,
      itemId,
      kitchenStatus,
    });

    if (order.tableId) {
      const dinerRoom = getDinerTableRoom(order.restaurantId, order.tableId);
      this.emitEnvelope([dinerRoom], 'order:item_status_changed', order.restaurantId, {
        order: sanitizeOrderForDiner(order),
        itemId,
        kitchenStatus,
      });
    }
  }

  emitOrderPaymentUpdated(
    order: OrderDTO,
    source: 'counter' | 'razorpay_verify' | 'razorpay_webhook',
  ): void {
    const staffRoom = getRestaurantRoom(order.restaurantId);
    this.emitEnvelope([staffRoom], 'order:payment_updated', order.restaurantId, {
      order,
      paymentStatus: order.paymentStatus,
      source,
    });

    if (order.tableId) {
      const dinerRoom = getDinerTableRoom(order.restaurantId, order.tableId);
      this.emitEnvelope([dinerRoom], 'order:payment_updated', order.restaurantId, {
        order: sanitizeOrderForDiner(order),
        paymentStatus: order.paymentStatus,
        source,
      });
    }
  }

  emitOrderCancelled(order: OrderDTO, previousStatus: OrderStatus, reason: string): void {
    const staffRoom = getRestaurantRoom(order.restaurantId);
    this.emitEnvelope([staffRoom], 'order:cancelled', order.restaurantId, {
      order,
      previousStatus,
      reason,
    });

    if (order.tableId) {
      const dinerRoom = getDinerTableRoom(order.restaurantId, order.tableId);
      this.emitEnvelope([dinerRoom], 'order:cancelled', order.restaurantId, {
        order: sanitizeOrderForDiner(order),
        previousStatus,
        reason,
      });
    }
  }

  emitMenuItemAvailabilityChanged(
    restaurantId: string,
    payload: MenuItemAvailabilityChangedEventPayload,
  ): void {
    const staffRoom = getRestaurantRoom(restaurantId);
    const dinerRooms = this.findActiveDinerRoomsForRestaurant(restaurantId);
    this.emitEnvelope(
      [staffRoom, ...dinerRooms],
      'menu:item_availability_changed',
      restaurantId,
      payload,
    );
  }

  emitMenuCatalogUpdated(restaurantId: string, payload: MenuCatalogUpdatedEventPayload): void {
    const staffRoom = getRestaurantRoom(restaurantId);
    this.emitEnvelope([staffRoom], 'menu:catalog_updated', restaurantId, payload);
  }

  emitTableSessionUpdated(restaurantId: string, payload: TableSessionUpdatedEventPayload): void {
    const staffRoom = getRestaurantRoom(restaurantId);
    const dinerRoom = getDinerTableRoom(restaurantId, payload.tableId);
    this.emitEnvelope([staffRoom, dinerRoom], 'table:session_updated', restaurantId, payload);
  }

  emitTableConfigUpdated(restaurantId: string, payload: TableConfigUpdatedEventPayload): void {
    const staffRoom = getRestaurantRoom(restaurantId);
    this.emitEnvelope([staffRoom], 'table:config_updated', restaurantId, payload);
  }

  emitWaiterCallCreated(restaurantId: string, waiterCall: WaiterCallDTO): void {
    const staffRoom = getRestaurantRoom(restaurantId);
    this.emitEnvelope([staffRoom], 'waiter_call:created', restaurantId, { waiterCall });

    const dinerRoom = getDinerTableRoom(restaurantId, waiterCall.tableId);
    this.emitEnvelope([dinerRoom], 'waiter_call:created', restaurantId, {
      waiterCall: sanitizeWaiterCallForDiner(waiterCall),
    });
  }

  emitWaiterCallUpdated(
    restaurantId: string,
    waiterCall: WaiterCallDTO,
    action: 'acknowledge' | 'resolve' | 'session_closed',
  ): void {
    const staffRoom = getRestaurantRoom(restaurantId);
    this.emitEnvelope([staffRoom], 'waiter_call:updated', restaurantId, {
      waiterCall,
      action,
    });

    const dinerRoom = getDinerTableRoom(restaurantId, waiterCall.tableId);
    this.emitEnvelope([dinerRoom], 'waiter_call:updated', restaurantId, {
      waiterCall: sanitizeWaiterCallForDiner(waiterCall),
      action,
    });
  }

  getTelemetrySnapshot(): RealtimeTelemetrySnapshot {
    const server = this.io;
    let connectedSockets = 0;
    let staffSockets = 0;
    let dinerSockets = 0;
    let activeRestaurantRooms = 0;

    if (server) {
      connectedSockets = server.sockets.sockets.size;
      for (const socket of server.sockets.sockets.values()) {
        if (socket.data.audience === 'staff') staffSockets += 1;
        else if (socket.data.audience === 'diner') dinerSockets += 1;
      }
      for (const roomName of server.sockets.adapter.rooms.keys()) {
        if (roomName.startsWith(RESTAURANT_ROOM_PREFIX)) {
          activeRestaurantRooms += 1;
        }
      }
    }

    const sortedLatencies = [...this.emitLatenciesMs].sort((a, b) => a - b);
    const avgEmitLatencyMs =
      sortedLatencies.length > 0
        ? Number(
            (sortedLatencies.reduce((sum, v) => sum + v, 0) / sortedLatencies.length).toFixed(3),
          )
        : 0;
    const p95Index =
      sortedLatencies.length > 0
        ? Math.min(sortedLatencies.length - 1, Math.floor(sortedLatencies.length * 0.95))
        : 0;
    const p95EmitLatencyMs = sortedLatencies.length > 0 ? (sortedLatencies[p95Index] ?? 0) : 0;

    const status: RealtimeTelemetrySnapshot['status'] = !server
      ? 'offline'
      : this.redisAdapterConfigured && this.adapter !== 'redis'
        ? 'degraded'
        : 'operational';

    return {
      status,
      initialized: Boolean(server),
      adapter: this.adapter,
      redisAdapterConfigured: this.redisAdapterConfigured,
      connectedSockets,
      staffSockets,
      dinerSockets,
      activeRestaurantRooms,
      eventsEmitted: this.eventsEmitted,
      emitErrors: this.emitErrors,
      crossTenantJoinRejections: this.crossTenantJoinRejections,
      avgEmitLatencyMs,
      p95EmitLatencyMs,
      lastEventAt: this.lastEventAt,
    };
  }
}

export const realtimeBus = new RealtimeBus();
