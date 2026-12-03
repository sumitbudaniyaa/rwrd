import type { Server as HttpServer } from 'node:http';
import type { Redis } from 'ioredis';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import {
  AuthRefreshRequestSchema,
  getDinerTableRoom,
  getRestaurantRoom,
  parseDinerTableRoom,
  parseRestaurantRoom,
  RoomJoinRequestSchema,
  TelemetryPingRequestSchema,
  type ClientToServerEvents,
  type RealtimeAckResponse,
  type RealtimeErrorCode,
  type ServerToClientEvents,
} from '@tiptable/shared';
import { createRedisClient } from '../cache/redis.js';
import { env } from '../config/env.js';
import { RESTAURANT_ORDER_VIEW_ROLES } from '../middleware/rbac.js';
import { qrTokenRepository } from '../repositories/qrTokenRepository.js';
import { authService } from '../services/authService.js';
import { entitlementService } from '../services/entitlementService.js';
import { impersonationSessionService } from '../services/impersonationSessionService.js';
import { logger } from '../utils/logger.js';
import { realtimeBus, type AppSocketServer, type SocketAuthContext } from './realtimeBus.js';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface InitSocketServerOptions {
  enableRedisAdapter?: boolean;
  redisPubClient?: Redis;
  redisSubClient?: Redis;
}

export interface SocketServerHandle {
  io: AppSocketServer;
  adapterMode: 'redis' | 'memory';
  close: () => Promise<void>;
}

class SocketHandshakeAuthError extends Error {
  constructor(
    public readonly code: RealtimeErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'SocketHandshakeAuthError';
  }
}

function closeQuietly(client: Redis | null): void {
  if (!client) return;
  try {
    client.disconnect();
  } catch {
    // Ignore cleanup errors during fallback/shutdown
  }
}

function isOriginPermitted(origin: string | undefined): boolean {
  if (!origin) {
    return env.NODE_ENV !== 'production';
  }
  return env.CORS_ALLOWED_ORIGINS.includes(origin) || env.NODE_ENV === 'development';
}

function extractBearerToken(socket: Socket): string | null {
  const authRecord = socket.handshake.auth as Record<string, unknown> | undefined;
  const authToken = authRecord && typeof authRecord.token === 'string' ? authRecord.token : null;
  if (authToken && authToken.trim().length > 0) {
    return authToken.trim().replace(/^Bearer\s+/i, '');
  }

  const header = socket.handshake.headers.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    const trimmed = header.slice(7).trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  return null;
}

function extractQrToken(socket: Socket): string | null {
  const authRecord = socket.handshake.auth as Record<string, unknown> | undefined;
  if (authRecord && typeof authRecord.qrToken === 'string' && authRecord.qrToken.trim() !== '') {
    return authRecord.qrToken.trim();
  }
  const queryToken = socket.handshake.query.qrToken;
  if (typeof queryToken === 'string' && queryToken.trim() !== '') {
    return queryToken.trim();
  }
  return null;
}

async function authenticateStaffJwt(token: string): Promise<SocketAuthContext> {
  let payload;
  try {
    payload = authService.verifyAccessToken(token, 'admin');
  } catch {
    throw new SocketHandshakeAuthError('UNAUTHORIZED', 'Invalid or expired authentication token');
  }

  if (payload.isImpersonated) {
    if (!payload.impersonationRequestId || !UUID_REGEX.test(payload.impersonationRequestId)) {
      throw new SocketHandshakeAuthError('UNAUTHORIZED', 'Invalid impersonation session token');
    }
    const isActive = await impersonationSessionService.verifyActive(payload.impersonationRequestId);
    if (!isActive) {
      throw new SocketHandshakeAuthError(
        'UNAUTHORIZED',
        'Support impersonation session has been revoked or expired',
      );
    }
  }

  if (
    !RESTAURANT_ORDER_VIEW_ROLES.includes(
      payload.role as (typeof RESTAURANT_ORDER_VIEW_ROLES)[number],
    )
  ) {
    throw new SocketHandshakeAuthError(
      'FORBIDDEN_ROLE',
      `Role '${payload.role}' is not permitted to subscribe to real-time ordering events`,
    );
  }

  if (!payload.restaurantId || !UUID_REGEX.test(payload.restaurantId)) {
    throw new SocketHandshakeAuthError(
      'FORBIDDEN_CROSS_TENANT',
      'Authenticated token lacks a valid restaurant tenant binding',
    );
  }

  if (!payload.isImpersonated && payload.hasActivePlan === false) {
    throw new SocketHandshakeAuthError(
      'MODULE_NOT_INCLUDED',
      'An active paid subscription is required for real-time ordering streams',
    );
  }

  const hasOrderingModule = await entitlementService.hasModule(payload.restaurantId, 'ordering');
  if (!hasOrderingModule) {
    throw new SocketHandshakeAuthError(
      'MODULE_NOT_INCLUDED',
      'Real-time ordering stream requires an active Ordering Suite subscription',
    );
  }

  return {
    audience: 'staff',
    restaurantId: payload.restaurantId,
    userId: payload.sub,
    role: payload.role,
    tableId: null,
    tableNumber: null,
    room: getRestaurantRoom(payload.restaurantId),
  };
}

async function authenticateDinerQr(qrToken: string): Promise<SocketAuthContext> {
  const resolved = await qrTokenRepository.findByToken(qrToken);
  if (!resolved) {
    throw new SocketHandshakeAuthError('UNAUTHORIZED', 'QR code is invalid or inactive');
  }
  if (!resolved.enabledModules.includes('ordering')) {
    throw new SocketHandshakeAuthError(
      'MODULE_NOT_INCLUDED',
      'Real-time table updates require an active Ordering Suite plan',
    );
  }
  if (!resolved.table || !resolved.table.isActive) {
    throw new SocketHandshakeAuthError(
      'INVALID_ROOM',
      'A valid active table QR token is required to subscribe to live table updates',
    );
  }

  return {
    audience: 'diner',
    restaurantId: resolved.restaurant.id,
    tableId: resolved.table.id,
    tableNumber: resolved.table.tableNumber,
    qrToken,
    room: getDinerTableRoom(resolved.restaurant.id, resolved.table.id),
  };
}

function authorizeRequestedRoom(
  context: SocketAuthContext,
  requestedRoom: string,
): RealtimeAckResponse {
  const restaurantTarget = parseRestaurantRoom(requestedRoom);
  if (restaurantTarget) {
    if (context.audience !== 'staff' || restaurantTarget !== context.restaurantId) {
      realtimeBus.recordCrossTenantRejection();
      return {
        ok: false,
        code: 'FORBIDDEN_CROSS_TENANT',
        message: 'Cross-tenant restaurant room subscription is strictly prohibited',
      };
    }

    if (requestedRoom !== getRestaurantRoom(context.restaurantId)) {
      return {
        ok: false,
        code: 'INVALID_ROOM',
        message: 'Unsupported restaurant sub-room requested',
      };
    }

    return { ok: true, room: requestedRoom };
  }

  const dinerTarget = parseDinerTableRoom(requestedRoom);
  if (dinerTarget) {
    if (
      context.audience !== 'diner' ||
      dinerTarget.restaurantId !== context.restaurantId ||
      dinerTarget.tableId !== context.tableId
    ) {
      realtimeBus.recordCrossTenantRejection();
      return {
        ok: false,
        code: 'FORBIDDEN_CROSS_TENANT',
        message: 'Cross-table or cross-tenant room subscription is strictly prohibited',
      };
    }

    return { ok: true, room: requestedRoom };
  }

  return {
    ok: false,
    code: 'INVALID_ROOM',
    message: 'Unrecognized room format',
  };
}

export async function initSocketServer(
  httpServer: HttpServer,
  options: InitSocketServerOptions = {},
): Promise<SocketServerHandle> {
  const io: AppSocketServer = new SocketIOServer<
    ClientToServerEvents,
    ServerToClientEvents,
    Record<string, never>,
    SocketAuthContext
  >(httpServer, {
    path: env.SOCKET_IO_PATH,
    pingInterval: env.SOCKET_IO_PING_INTERVAL_MS,
    pingTimeout: env.SOCKET_IO_PING_TIMEOUT_MS,
    cors: {
      origin: (origin, callback) => {
        if (isOriginPermitted(origin)) {
          callback(null, true);
          return;
        }
        callback(new Error('Origin not permitted by Socket.IO CORS policy'));
      },
      credentials: true,
      methods: ['GET', 'POST'],
    },
  });

  const redisEnabled = options.enableRedisAdapter ?? env.SOCKET_IO_REDIS_ENABLED;
  let pubClient: Redis | null = null;
  let subClient: Redis | null = null;
  let ownsRedisClients = false;
  let adapterMode: 'redis' | 'memory' = 'memory';

  if (redisEnabled) {
    try {
      if (options.redisPubClient && options.redisSubClient) {
        pubClient = options.redisPubClient;
        subClient = options.redisSubClient;
      } else {
        pubClient = createRedisClient({ connectTimeout: 2000, maxRetriesPerRequest: 1 });
        subClient = pubClient.duplicate({ lazyConnect: true, connectTimeout: 2000 });
        subClient.on('error', (err) => {
          logger.error({ err }, 'Socket.IO Redis subscriber error');
        });
        ownsRedisClients = true;
      }

      if (pubClient.status === 'wait') {
        await pubClient.connect();
      }
      if (subClient.status === 'wait') {
        await subClient.connect();
      }

      io.adapter(createAdapter(pubClient, subClient));
      adapterMode = 'redis';
    } catch (error) {
      logger.warn(
        { error },
        'Failed to attach Socket.IO Redis adapter; falling back to single-instance memory adapter',
      );
      if (ownsRedisClients) {
        await Promise.allSettled([
          pubClient?.status === 'ready' ? pubClient.quit() : Promise.resolve(),
          subClient?.status === 'ready' ? subClient.quit() : Promise.resolve(),
        ]);
        closeQuietly(pubClient);
        closeQuietly(subClient);
      }
      pubClient = null;
      subClient = null;
      ownsRedisClients = false;
      adapterMode = 'memory';
    }
  }

  realtimeBus.attachServer(io, {
    adapter: adapterMode,
    redisAdapterConfigured: redisEnabled,
  });

  io.use(async (socket, next) => {
    try {
      const bearerToken = extractBearerToken(socket);
      const qrToken = extractQrToken(socket);

      if (bearerToken) {
        socket.data = await authenticateStaffJwt(bearerToken);
        next();
        return;
      }

      if (qrToken) {
        socket.data = await authenticateDinerQr(qrToken);
        next();
        return;
      }

      throw new SocketHandshakeAuthError(
        'UNAUTHORIZED',
        'Authentication JWT or active table QR token is required',
      );
    } catch (error) {
      if (error instanceof SocketHandshakeAuthError) {
        const err = new Error(error.message) as Error & { data?: { code: RealtimeErrorCode } };
        err.data = { code: error.code };
        next(err);
        return;
      }

      const fallback = new Error('Real-time authentication failed') as Error & {
        data?: { code: RealtimeErrorCode };
      };
      fallback.data = { code: 'UNAUTHORIZED' };
      next(fallback);
    }
  });

  io.on('connection', async (socket) => {
    const context = socket.data;
    await socket.join(context.room);

    socket.emit('realtime:connected', {
      socketId: socket.id,
      audience: context.audience,
      restaurantId: context.restaurantId,
      tableId: context.tableId ?? null,
      room: context.room,
      connectedAt: new Date().toISOString(),
    });

    socket.on('room:join', async (rawPayload, ack) => {
      const parsed = RoomJoinRequestSchema.safeParse(rawPayload);
      if (!parsed.success) {
        ack?.({
          ok: false,
          code: 'INVALID_PAYLOAD',
          message: parsed.error.issues[0]?.message || 'Invalid room subscription request',
        });
        return;
      }

      const decision = authorizeRequestedRoom(context, parsed.data.room);
      if (!decision.ok) {
        logger.warn(
          {
            socketId: socket.id,
            audience: context.audience,
            restaurantId: context.restaurantId,
            requestedRoom: parsed.data.room,
            code: decision.code,
          },
          'Rejected unauthorized or cross-tenant Socket.IO room join attempt',
        );
        ack?.(decision);
        return;
      }

      await socket.join(parsed.data.room);
      ack?.({ ok: true, room: parsed.data.room });
    });

    socket.on('telemetry:ping', (rawPayload, ack) => {
      const serverReceivedAtMs = Date.now();
      const parsed = TelemetryPingRequestSchema.safeParse(rawPayload);
      if (!parsed.success) {
        return;
      }

      ack?.({
        ok: true,
        clientSentAtMs: parsed.data.clientSentAtMs,
        serverReceivedAtMs,
        serverEmittedAt: new Date(serverReceivedAtMs).toISOString(),
      });
    });

    socket.on('auth:refresh', async (rawPayload, ack) => {
      if (context.audience !== 'staff') {
        ack?.({
          ok: false,
          code: 'FORBIDDEN_ROLE',
          message: 'Only authenticated staff sockets support token refresh',
        });
        return;
      }

      const parsed = AuthRefreshRequestSchema.safeParse(rawPayload);
      if (!parsed.success) {
        ack?.({
          ok: false,
          code: 'INVALID_PAYLOAD',
          message: parsed.error.issues[0]?.message || 'Invalid refresh token payload',
        });
        return;
      }

      try {
        const nextContext = await authenticateStaffJwt(parsed.data.token);
        if (nextContext.restaurantId !== context.restaurantId) {
          realtimeBus.recordCrossTenantRejection();
          ack?.({
            ok: false,
            code: 'FORBIDDEN_CROSS_TENANT',
            message: 'Refreshed token restaurant tenant does not match active socket session',
          });
          socket.disconnect(true);
          return;
        }

        socket.data.role = nextContext.role;
        socket.data.userId = nextContext.userId;
        ack?.({ ok: true, room: context.room });
      } catch (error) {
        const code =
          error instanceof SocketHandshakeAuthError ? error.code : ('TOKEN_EXPIRED' as const);
        const message =
          error instanceof Error ? error.message : 'Failed to verify refreshed access token';
        ack?.({ ok: false, code, message });
        socket.disconnect(true);
      }
    });
  });

  return {
    io,
    adapterMode,
    close: async () => {
      await new Promise<void>((resolve) => {
        io.close(() => resolve());
      });
      if (ownsRedisClients) {
        await Promise.allSettled([
          pubClient?.status === 'ready' ? pubClient.quit() : Promise.resolve(),
          subClient?.status === 'ready' ? subClient.quit() : Promise.resolve(),
        ]);
        closeQuietly(pubClient);
        closeQuietly(subClient);
      }
      realtimeBus.detachServer();
    },
  };
}
