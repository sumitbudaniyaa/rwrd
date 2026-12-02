import { describe, it, expect } from 'vitest';
import {
  BulkGenerateTablesSchema,
  CreateTableRequestSchema,
  CreateWaiterCallPublicSchema,
  JoinTableSessionPublicSchema,
  RespondWaiterCallSchema,
  SeatTableSessionSchema,
  UpdateTableConfigSchema,
  TablePublicSchema,
} from '../src/index.js';

describe('Table Sessions & Waiter Call Shared Schemas (M8-T05)', () => {
  it('validates table configuration, bulk generation, and seating schemas', () => {
    expect(
      CreateTableRequestSchema.parse({ tableNumber: 'T-12', sectionName: 'Patio', seats: 4 }),
    ).toEqual({
      tableNumber: 'T-12',
      sectionName: 'Patio',
      seats: 4,
    });

    expect(BulkGenerateTablesSchema.parse({ count: 10, prefix: 'Table', seats: 4 })).toMatchObject({
      count: 10,
      prefix: 'Table',
      seats: 4,
    });

    expect(BulkGenerateTablesSchema.safeParse({ count: 0, prefix: 'Table' }).success).toBe(false);
    expect(BulkGenerateTablesSchema.safeParse({ count: 150, prefix: 'Table' }).success).toBe(false);

    expect(SeatTableSessionSchema.parse({ partySize: 6 })).toEqual({ partySize: 6 });
    expect(
      UpdateTableConfigSchema.parse({
        isReserved: true,
        reservationName: 'Mehta Party',
        reservationPartySize: 4,
        reservationTime: '20:30',
      }),
    ).toMatchObject({ isReserved: true, reservationName: 'Mehta Party' });
  });

  it('validates diner join session, waiter-call creation, and floor response schemas', () => {
    expect(JoinTableSessionPublicSchema.parse({ token: 'qr_123', partySize: 3 })).toEqual({
      token: 'qr_123',
      partySize: 3,
    });

    expect(
      CreateWaiterCallPublicSchema.parse({
        token: 'qr_123',
        reason: 'bill',
        note: 'Need split check please',
      }),
    ).toMatchObject({ token: 'qr_123', reason: 'bill', note: 'Need split check please' });

    expect(CreateWaiterCallPublicSchema.safeParse({ token: '', reason: 'bill' }).success).toBe(
      false,
    );
    expect(RespondWaiterCallSchema.parse({ action: 'acknowledge' })).toEqual({
      action: 'acknowledge',
    });
    expect(RespondWaiterCallSchema.parse({ action: 'resolve' })).toEqual({ action: 'resolve' });
  });

  it('keeps TablePublicSchema backward-compatible with optional session fields', () => {
    const legacy = TablePublicSchema.safeParse({
      id: '11111111-1111-1111-1111-111111111111',
      tableNumber: 'Table 4',
      section: null,
    });
    expect(legacy.success).toBe(true);

    const enriched = TablePublicSchema.safeParse({
      id: '11111111-1111-1111-1111-111111111111',
      tableNumber: 'Table 4',
      section: 'Terrace',
      seats: 4,
      status: 'occupied',
      activeSession: {
        id: '22222222-2222-2222-2222-222222222222',
        status: 'open',
        partySize: 4,
        openedAt: '2026-12-02T09:00:00.000Z',
      },
    });
    expect(enriched.success).toBe(true);
  });
});
