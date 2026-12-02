import { and, desc, eq, inArray } from 'drizzle-orm';
import type { SessionOpenedBy, TableSessionDTO } from '@tiptable/shared';
import { db, type Database } from '../db/index.js';
import { withTenantContext } from '../db/rls.js';
import { tableSessions, tables, waiterCalls, type TableSession } from '../db/schema/index.js';
import { ConflictError } from '../errors/appError.js';

const LIVE_STATUSES: Array<'open' | 'billing'> = ['open', 'billing'];

export function toTableSessionDTO(row: TableSession): TableSessionDTO {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    tableId: row.tableId,
    status: row.status,
    partySize: row.partySize ?? null,
    openedBy: row.openedBy,
    openedAt: row.openedAt.toISOString(),
    billingRequestedAt: row.billingRequestedAt ? row.billingRequestedAt.toISOString() : null,
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
  };
}

export class TableSessionRepository {
  constructor(private readonly database: Database = db) {}

  private runTenant<T>(restaurantId: string, fn: (executor: Database) => Promise<T>): Promise<T> {
    return this.database !== db ? fn(this.database) : withTenantContext(restaurantId, fn);
  }

  async findLiveByRestaurant(restaurantId: string): Promise<TableSessionDTO[]> {
    const rows = await this.runTenant(restaurantId, (executor) =>
      executor
        .select()
        .from(tableSessions)
        .where(
          and(
            eq(tableSessions.restaurantId, restaurantId),
            inArray(tableSessions.status, LIVE_STATUSES),
          ),
        )
        .orderBy(desc(tableSessions.openedAt)),
    );
    return rows.map(toTableSessionDTO);
  }

  async findLiveByTable(restaurantId: string, tableId: string): Promise<TableSessionDTO | null> {
    const [row] = await this.runTenant(restaurantId, (executor) =>
      executor
        .select()
        .from(tableSessions)
        .where(
          and(
            eq(tableSessions.restaurantId, restaurantId),
            eq(tableSessions.tableId, tableId),
            inArray(tableSessions.status, LIVE_STATUSES),
          ),
        )
        .limit(1),
    );
    return row ? toTableSessionDTO(row) : null;
  }

  /**
   * Idempotently retrieves the active live session for a table or seats a new party.
   * Clears any active table reservation hold when seated.
   */
  async ensureLiveSession(
    restaurantId: string,
    tableId: string,
    opts: {
      openedBy: SessionOpenedBy;
      partySize?: number | undefined;
      actorUserId?: string | null | undefined;
    },
  ): Promise<{ session: TableSessionDTO; created: boolean }> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [existing] = await executor
        .select()
        .from(tableSessions)
        .where(
          and(
            eq(tableSessions.restaurantId, restaurantId),
            eq(tableSessions.tableId, tableId),
            inArray(tableSessions.status, LIVE_STATUSES),
          ),
        )
        .limit(1);

      if (existing) {
        if (opts.partySize && !existing.partySize) {
          const [updated] = await executor
            .update(tableSessions)
            .set({ partySize: opts.partySize, updatedAt: new Date() })
            .where(
              and(eq(tableSessions.id, existing.id), eq(tableSessions.restaurantId, restaurantId)),
            )
            .returning();
          return {
            session: toTableSessionDTO(updated ?? existing),
            created: false,
          };
        }
        return { session: toTableSessionDTO(existing), created: false };
      }

      const [created] = await executor
        .insert(tableSessions)
        .values({
          restaurantId,
          tableId,
          status: 'open',
          openedBy: opts.openedBy,
          partySize: opts.partySize ?? null,
          openedByUserId: opts.actorUserId ?? null,
        })
        .returning();

      if (!created) {
        throw new Error('Failed to open dining table session');
      }

      // Clear any reservation hold once seated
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
        .where(and(eq(tables.id, tableId), eq(tables.restaurantId, restaurantId)));

      return { session: toTableSessionDTO(created), created: true };
    });
  }

  /**
   * Transitions an active 'open' session into 'billing' state.
   */
  async requestBill(restaurantId: string, tableId: string): Promise<TableSessionDTO> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [existing] = await executor
        .select()
        .from(tableSessions)
        .where(
          and(
            eq(tableSessions.restaurantId, restaurantId),
            eq(tableSessions.tableId, tableId),
            inArray(tableSessions.status, LIVE_STATUSES),
          ),
        )
        .limit(1);

      if (!existing) {
        throw new ConflictError(
          'Seat this table before marking it as bill requested.',
          'NO_ACTIVE_SESSION',
        );
      }

      if (existing.status === 'billing') {
        return toTableSessionDTO(existing);
      }

      const now = new Date();
      const [updated] = await executor
        .update(tableSessions)
        .set({
          status: 'billing',
          billingRequestedAt: now,
          updatedAt: now,
        })
        .where(and(eq(tableSessions.id, existing.id), eq(tableSessions.restaurantId, restaurantId)))
        .returning();

      return toTableSessionDTO(updated ?? existing);
    });
  }

  /**
   * Closes the live session(s) on a dining table, resolves open waiter calls, and frees the table.
   */
  async closeSession(
    restaurantId: string,
    tableId: string,
    actorUserId?: string | null,
  ): Promise<TableSessionDTO | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [existing] = await executor
        .select()
        .from(tableSessions)
        .where(
          and(
            eq(tableSessions.restaurantId, restaurantId),
            eq(tableSessions.tableId, tableId),
            inArray(tableSessions.status, LIVE_STATUSES),
          ),
        )
        .limit(1);

      const now = new Date();

      // Resolve any lingering pending/acknowledged calls on this table cleanly
      await executor
        .update(waiterCalls)
        .set({
          status: 'resolved',
          resolvedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(waiterCalls.restaurantId, restaurantId),
            eq(waiterCalls.tableId, tableId),
            inArray(waiterCalls.status, ['pending', 'acknowledged']),
          ),
        );

      // Ensure table is marked unreserved when freed
      await executor
        .update(tables)
        .set({
          isReserved: false,
          reservationName: null,
          reservationPartySize: null,
          reservationTime: null,
          reservationNote: null,
          updatedAt: now,
        })
        .where(and(eq(tables.id, tableId), eq(tables.restaurantId, restaurantId)));

      if (!existing) {
        return null;
      }

      const [closed] = await executor
        .update(tableSessions)
        .set({
          status: 'closed',
          closedAt: now,
          closedByUserId: actorUserId ?? null,
          updatedAt: now,
        })
        .where(and(eq(tableSessions.id, existing.id), eq(tableSessions.restaurantId, restaurantId)))
        .returning();

      return toTableSessionDTO(closed ?? existing);
    });
  }
}

export const tableSessionRepository = new TableSessionRepository();
