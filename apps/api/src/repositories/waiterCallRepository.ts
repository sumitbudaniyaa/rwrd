import { and, desc, eq, inArray } from 'drizzle-orm';
import type { WaiterCallDTO, WaiterCallReason } from '@tiptable/shared';
import { db, type Database } from '../db/index.js';
import { withTenantContext } from '../db/rls.js';
import { tableSessions, tables, waiterCalls } from '../db/schema/index.js';

const ACTIVE_CALL_STATUSES: Array<'pending' | 'acknowledged'> = ['pending', 'acknowledged'];
const LIVE_SESSION_STATUSES: Array<'open' | 'billing'> = ['open', 'billing'];

export class WaiterCallRepository {
  constructor(private readonly database: Database = db) {}

  private runTenant<T>(restaurantId: string, fn: (executor: Database) => Promise<T>): Promise<T> {
    return this.database !== db ? fn(this.database) : withTenantContext(restaurantId, fn);
  }

  async findByRestaurant(
    restaurantId: string,
    opts?: { activeOnly?: boolean | undefined },
  ): Promise<WaiterCallDTO[]> {
    const conditions = [eq(waiterCalls.restaurantId, restaurantId)];
    if (opts?.activeOnly) {
      conditions.push(inArray(waiterCalls.status, ACTIVE_CALL_STATUSES));
    }

    const rows = await this.runTenant(restaurantId, (executor) =>
      executor
        .select({
          call: waiterCalls,
          tableNumber: tables.tableNumber,
          sectionName: tables.sectionName,
        })
        .from(waiterCalls)
        .innerJoin(tables, eq(waiterCalls.tableId, tables.id))
        .where(and(...conditions))
        .orderBy(desc(waiterCalls.createdAt))
        .limit(100),
    );

    return rows.map(({ call, tableNumber, sectionName }) => ({
      id: call.id,
      restaurantId: call.restaurantId,
      tableId: call.tableId,
      tableNumber,
      sectionName: sectionName ?? null,
      tableSessionId: call.tableSessionId ?? null,
      reason: call.reason,
      note: call.note ?? null,
      status: call.status,
      acknowledgedByUserId: call.acknowledgedByUserId ?? null,
      acknowledgedAt: call.acknowledgedAt ? call.acknowledgedAt.toISOString() : null,
      resolvedAt: call.resolvedAt ? call.resolvedAt.toISOString() : null,
      createdAt: call.createdAt.toISOString(),
      updatedAt: call.updatedAt.toISOString(),
    }));
  }

  async findActiveByTable(restaurantId: string, tableId: string): Promise<WaiterCallDTO[]> {
    const rows = await this.runTenant(restaurantId, (executor) =>
      executor
        .select({
          call: waiterCalls,
          tableNumber: tables.tableNumber,
          sectionName: tables.sectionName,
        })
        .from(waiterCalls)
        .innerJoin(tables, eq(waiterCalls.tableId, tables.id))
        .where(
          and(
            eq(waiterCalls.restaurantId, restaurantId),
            eq(waiterCalls.tableId, tableId),
            inArray(waiterCalls.status, ACTIVE_CALL_STATUSES),
          ),
        )
        .orderBy(desc(waiterCalls.createdAt)),
    );

    return rows.map(({ call, tableNumber, sectionName }) => ({
      id: call.id,
      restaurantId: call.restaurantId,
      tableId: call.tableId,
      tableNumber,
      sectionName: sectionName ?? null,
      tableSessionId: call.tableSessionId ?? null,
      reason: call.reason,
      note: call.note ?? null,
      status: call.status,
      acknowledgedByUserId: call.acknowledgedByUserId ?? null,
      acknowledgedAt: call.acknowledgedAt ? call.acknowledgedAt.toISOString() : null,
      resolvedAt: call.resolvedAt ? call.resolvedAt.toISOString() : null,
      createdAt: call.createdAt.toISOString(),
      updatedAt: call.updatedAt.toISOString(),
    }));
  }

  /**
   * Creates (or returns an active pending deduplicated) waiter call for a table.
   * Opens a 'qr' live session if none is active, and marks the session 'billing' when reason is 'bill'.
   */
  async createPublicCall(
    restaurantId: string,
    opts: {
      tableId: string;
      reason: WaiterCallReason;
      note?: string | undefined;
    },
  ): Promise<{ call: WaiterCallDTO; deduplicated: boolean }> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [tableRow] = await executor
        .select()
        .from(tables)
        .where(
          and(
            eq(tables.id, opts.tableId),
            eq(tables.restaurantId, restaurantId),
            eq(tables.isActive, true),
          ),
        )
        .limit(1);

      if (!tableRow) {
        throw new Error('Table not found');
      }

      // Ensure active table session exists
      let [liveSession] = await executor
        .select()
        .from(tableSessions)
        .where(
          and(
            eq(tableSessions.restaurantId, restaurantId),
            eq(tableSessions.tableId, opts.tableId),
            inArray(tableSessions.status, LIVE_SESSION_STATUSES),
          ),
        )
        .limit(1);

      if (!liveSession) {
        const [opened] = await executor
          .insert(tableSessions)
          .values({
            restaurantId,
            tableId: opts.tableId,
            status: opts.reason === 'bill' ? 'billing' : 'open',
            openedBy: 'qr',
            billingRequestedAt: opts.reason === 'bill' ? new Date() : null,
          })
          .returning();
        liveSession = opened;

        if (tableRow.isReserved) {
          await executor
            .update(tables)
            .set({
              isReserved: false,
              reservationName: null,
              reservationPartySize: null,
              reservationTime: null,
              reservationNote: null,
              updatedAt: new Date(),
            })
            .where(and(eq(tables.id, opts.tableId), eq(tables.restaurantId, restaurantId)));
        }
      } else if (opts.reason === 'bill' && liveSession.status === 'open') {
        const now = new Date();
        const [updatedSession] = await executor
          .update(tableSessions)
          .set({
            status: 'billing',
            billingRequestedAt: now,
            updatedAt: now,
          })
          .where(
            and(eq(tableSessions.id, liveSession.id), eq(tableSessions.restaurantId, restaurantId)),
          )
          .returning();
        liveSession = updatedSession ?? liveSession;
      }

      // Deduplicate active pending call for same table + reason so rapid taps don't flood staff queue
      const [existingPending] = await executor
        .select()
        .from(waiterCalls)
        .where(
          and(
            eq(waiterCalls.restaurantId, restaurantId),
            eq(waiterCalls.tableId, opts.tableId),
            eq(waiterCalls.reason, opts.reason),
            eq(waiterCalls.status, 'pending'),
          ),
        )
        .limit(1);

      if (existingPending) {
        const [refreshed] = await executor
          .update(waiterCalls)
          .set({
            note: opts.note ?? existingPending.note,
            updatedAt: new Date(),
          })
          .where(
            and(eq(waiterCalls.id, existingPending.id), eq(waiterCalls.restaurantId, restaurantId)),
          )
          .returning();

        const target = refreshed ?? existingPending;
        return {
          deduplicated: true,
          call: {
            id: target.id,
            restaurantId: target.restaurantId,
            tableId: target.tableId,
            tableNumber: tableRow.tableNumber,
            sectionName: tableRow.sectionName ?? null,
            tableSessionId: target.tableSessionId ?? null,
            reason: target.reason,
            note: target.note ?? null,
            status: target.status,
            acknowledgedByUserId: target.acknowledgedByUserId ?? null,
            acknowledgedAt: target.acknowledgedAt ? target.acknowledgedAt.toISOString() : null,
            resolvedAt: target.resolvedAt ? target.resolvedAt.toISOString() : null,
            createdAt: target.createdAt.toISOString(),
            updatedAt: target.updatedAt.toISOString(),
          },
        };
      }

      const [created] = await executor
        .insert(waiterCalls)
        .values({
          restaurantId,
          tableId: opts.tableId,
          tableSessionId: liveSession?.id ?? null,
          reason: opts.reason,
          note: opts.note ?? null,
          status: 'pending',
        })
        .returning();

      if (!created) {
        throw new Error('Failed to record waiter call');
      }

      return {
        deduplicated: false,
        call: {
          id: created.id,
          restaurantId: created.restaurantId,
          tableId: created.tableId,
          tableNumber: tableRow.tableNumber,
          sectionName: tableRow.sectionName ?? null,
          tableSessionId: created.tableSessionId ?? null,
          reason: created.reason,
          note: created.note ?? null,
          status: created.status,
          acknowledgedByUserId: null,
          acknowledgedAt: null,
          resolvedAt: null,
          createdAt: created.createdAt.toISOString(),
          updatedAt: created.updatedAt.toISOString(),
        },
      };
    });
  }

  async respond(
    restaurantId: string,
    callId: string,
    action: 'acknowledge' | 'resolve',
    actorUserId: string,
  ): Promise<WaiterCallDTO | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [row] = await executor
        .select({
          call: waiterCalls,
          tableNumber: tables.tableNumber,
          sectionName: tables.sectionName,
        })
        .from(waiterCalls)
        .innerJoin(tables, eq(waiterCalls.tableId, tables.id))
        .where(and(eq(waiterCalls.id, callId), eq(waiterCalls.restaurantId, restaurantId)))
        .limit(1);

      if (!row) {
        return null;
      }

      const now = new Date();
      const nextStatus = action === 'acknowledge' ? 'acknowledged' : 'resolved';
      const [updated] = await executor
        .update(waiterCalls)
        .set({
          status: nextStatus,
          acknowledgedByUserId: row.call.acknowledgedByUserId ?? actorUserId,
          acknowledgedAt: row.call.acknowledgedAt ?? now,
          resolvedAt: action === 'resolve' ? now : row.call.resolvedAt,
          updatedAt: now,
        })
        .where(and(eq(waiterCalls.id, callId), eq(waiterCalls.restaurantId, restaurantId)))
        .returning();

      const target = updated ?? row.call;
      return {
        id: target.id,
        restaurantId: target.restaurantId,
        tableId: target.tableId,
        tableNumber: row.tableNumber,
        sectionName: row.sectionName ?? null,
        tableSessionId: target.tableSessionId ?? null,
        reason: target.reason,
        note: target.note ?? null,
        status: target.status,
        acknowledgedByUserId: target.acknowledgedByUserId ?? null,
        acknowledgedAt: target.acknowledgedAt ? target.acknowledgedAt.toISOString() : null,
        resolvedAt: target.resolvedAt ? target.resolvedAt.toISOString() : null,
        createdAt: target.createdAt.toISOString(),
        updatedAt: target.updatedAt.toISOString(),
      };
    });
  }
}

export const waiterCallRepository = new WaiterCallRepository();
