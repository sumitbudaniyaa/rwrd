import { describe, expect, it } from 'vitest';
import {
  AuthRefreshRequestSchema,
  getDinerTableRoom,
  getRestaurantRoom,
  parseDinerTableRoom,
  parseRestaurantRoom,
  RoomJoinRequestSchema,
  TelemetryPingRequestSchema,
} from '../src/index.js';

describe('Realtime Shared Contracts & Room Helpers', () => {
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const tableId = '33333333-3333-3333-3333-333333333333';

  it('formats and parses tenant restaurant room identifiers strictly', () => {
    const room = getRestaurantRoom(restaurantId);
    expect(room).toBe(`restaurant:${restaurantId}`);
    expect(parseRestaurantRoom(room)).toBe(restaurantId);
    expect(parseRestaurantRoom('restaurant:not-a-uuid')).toBeNull();
    expect(parseRestaurantRoom(`diner:table:${restaurantId}:${tableId}`)).toBeNull();
  });

  it('formats and parses isolated diner table rooms strictly', () => {
    const room = getDinerTableRoom(restaurantId, tableId);
    expect(room).toBe(`diner:table:${restaurantId}:${tableId}`);
    expect(parseDinerTableRoom(room)).toEqual({ restaurantId, tableId });
    expect(parseDinerTableRoom(`diner:table:${restaurantId}:invalid`)).toBeNull();
    expect(parseDinerTableRoom(`restaurant:${restaurantId}`)).toBeNull();
  });

  it('validates client-to-server Socket.IO request schemas', () => {
    expect(RoomJoinRequestSchema.safeParse({ room: `restaurant:${restaurantId}` }).success).toBe(
      true,
    );
    expect(RoomJoinRequestSchema.safeParse({ room: '' }).success).toBe(false);

    expect(TelemetryPingRequestSchema.safeParse({ clientSentAtMs: 12345 }).success).toBe(true);
    expect(TelemetryPingRequestSchema.safeParse({ clientSentAtMs: -5 }).success).toBe(false);

    expect(AuthRefreshRequestSchema.safeParse({ token: 'jwt.header.payload.sig' }).success).toBe(
      true,
    );
    expect(AuthRefreshRequestSchema.safeParse({ token: 'short' }).success).toBe(false);
  });
});
