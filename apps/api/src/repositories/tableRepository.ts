import { eq, and, asc } from 'drizzle-orm';
import type { BulkGenerateTablesInput, UpdateTableConfigInput } from '@tiptable/shared';
import { db, type Database } from '../db/index.js';
import { withTenantContext } from '../db/rls.js';
import { tables, type Table, type NewTable } from '../db/schema/index.js';

export class TableRepository {
  constructor(private readonly database: Database = db) {}

  private runTenant<T>(restaurantId: string, fn: (executor: Database) => Promise<T>): Promise<T> {
    return this.database !== db ? fn(this.database) : withTenantContext(restaurantId, fn);
  }

  async findByRestaurant(restaurantId: string): Promise<Table[]> {
    return await this.runTenant(restaurantId, (executor) =>
      executor
        .select()
        .from(tables)
        .where(and(eq(tables.restaurantId, restaurantId), eq(tables.isActive, true)))
        .orderBy(asc(tables.createdAt), asc(tables.tableNumber)),
    );
  }

  async findById(restaurantId: string, tableId: string): Promise<Table | null> {
    const results = await this.runTenant(restaurantId, (executor) =>
      executor
        .select()
        .from(tables)
        .where(and(eq(tables.id, tableId), eq(tables.restaurantId, restaurantId)))
        .limit(1),
    );

    return results[0] || null;
  }

  async create(restaurantId: string, data: Omit<NewTable, 'restaurantId' | 'id'>): Promise<Table> {
    const [created] = await this.runTenant(restaurantId, (executor) =>
      executor
        .insert(tables)
        .values({
          ...data,
          restaurantId,
        })
        .returning(),
    );

    if (!created) {
      throw new Error('Failed to create table record');
    }
    return created;
  }

  /**
   * Bulk-provisions uniquely named dining tables within the tenant transaction.
   * Reads existing table numbers (including inactive ones to satisfy uq_restaurant_table_number)
   * and skips colliding sequence numbers cleanly.
   */
  async bulkCreate(restaurantId: string, input: BulkGenerateTablesInput): Promise<Table[]> {
    return await this.runTenant(restaurantId, async (executor) => {
      const existing = await executor
        .select({ tableNumber: tables.tableNumber })
        .from(tables)
        .where(eq(tables.restaurantId, restaurantId));

      const takenNames = new Set(existing.map((r) => r.tableNumber.toLowerCase()));
      const rowsToInsert: Array<Omit<NewTable, 'id'>> = [];

      let candidateNum = existing.length + 1;
      while (rowsToInsert.length < input.count) {
        const candidateName = `${input.prefix} ${candidateNum}`;
        candidateNum += 1;
        if (takenNames.has(candidateName.toLowerCase())) {
          continue;
        }
        takenNames.add(candidateName.toLowerCase());
        rowsToInsert.push({
          restaurantId,
          tableNumber: candidateName,
          sectionName: input.sectionName ?? null,
          seats: input.seats,
          isActive: true,
        });
      }

      const created = await executor.insert(tables).values(rowsToInsert).returning();
      return created;
    });
  }

  async updateConfig(
    restaurantId: string,
    tableId: string,
    input: UpdateTableConfigInput,
  ): Promise<Table | null> {
    const updatePayload: Partial<typeof tables.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (input.tableNumber !== undefined) updatePayload.tableNumber = input.tableNumber;
    if (input.sectionName !== undefined) updatePayload.sectionName = input.sectionName;
    if (input.seats !== undefined) updatePayload.seats = input.seats;
    if (input.isReserved !== undefined) {
      updatePayload.isReserved = input.isReserved;
      if (!input.isReserved) {
        updatePayload.reservationName = null;
        updatePayload.reservationPartySize = null;
        updatePayload.reservationTime = null;
        updatePayload.reservationNote = null;
      }
    }
    if (input.isReserved !== false) {
      if (input.reservationName !== undefined) {
        updatePayload.reservationName = input.reservationName;
      }
      if (input.reservationPartySize !== undefined) {
        updatePayload.reservationPartySize = input.reservationPartySize;
      }
      if (input.reservationTime !== undefined) {
        updatePayload.reservationTime = input.reservationTime;
      }
      if (input.reservationNote !== undefined) {
        updatePayload.reservationNote = input.reservationNote;
      }
    }

    const [updated] = await this.runTenant(restaurantId, (executor) =>
      executor
        .update(tables)
        .set(updatePayload)
        .where(
          and(
            eq(tables.id, tableId),
            eq(tables.restaurantId, restaurantId),
            eq(tables.isActive, true),
          ),
        )
        .returning(),
    );

    return updated || null;
  }

  async delete(restaurantId: string, tableId: string): Promise<Table | null> {
    const [deleted] = await this.runTenant(restaurantId, (executor) =>
      executor
        .update(tables)
        .set({
          isActive: false,
          isReserved: false,
          updatedAt: new Date(),
        })
        .where(and(eq(tables.id, tableId), eq(tables.restaurantId, restaurantId)))
        .returning(),
    );

    return deleted || null;
  }
}

export const tableRepository = new TableRepository();
