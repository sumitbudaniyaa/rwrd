import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type {
  CreateInventoryItemInput,
  InventoryItemDTO,
  UpdateInventoryItemInput,
} from '@tiptable/shared';
import { db, type Database } from '../db/index.js';
import { withTenantContext } from '../db/rls.js';
import { inventoryItems, recipeIngredients, type InventoryItem } from '../db/schema/index.js';
import { ValidationError } from '../errors/appError.js';

function formatNumeric(value: number): string {
  return value.toFixed(3);
}

export function toInventoryItemDTO(row: InventoryItem): InventoryItemDTO {
  const currentStock = Number(row.currentStock);
  const lowStockThreshold = Number(row.lowStockThreshold);
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    name: row.name,
    sku: row.sku ?? null,
    unit: row.unit,
    currentStock,
    lowStockThreshold,
    costPerUnitPaise: row.costPerUnitPaise ?? null,
    isActive: row.isActive,
    isLowStock: row.isActive && currentStock <= lowStockThreshold,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export class InventoryRepository {
  constructor(private readonly database: Database = db) {}

  private runTenant<T>(restaurantId: string, fn: (executor: Database) => Promise<T>): Promise<T> {
    return this.database !== db ? fn(this.database) : withTenantContext(restaurantId, fn);
  }

  /**
   * Lists all non-deleted inventory items for a restaurant, ordered alphabetically.
   */
  async findAllByRestaurant(restaurantId: string): Promise<InventoryItemDTO[]> {
    const rows = await this.runTenant(restaurantId, (executor) =>
      executor
        .select()
        .from(inventoryItems)
        .where(and(eq(inventoryItems.restaurantId, restaurantId), isNull(inventoryItems.deletedAt)))
        .orderBy(asc(inventoryItems.name)),
    );
    return rows.map(toInventoryItemDTO);
  }

  /**
   * Finds a non-deleted inventory item strictly scoped by restaurant_id.
   */
  async findById(restaurantId: string, inventoryId: string): Promise<InventoryItemDTO | null> {
    const [row] = await this.runTenant(restaurantId, (executor) =>
      executor
        .select()
        .from(inventoryItems)
        .where(
          and(
            eq(inventoryItems.id, inventoryId),
            eq(inventoryItems.restaurantId, restaurantId),
            isNull(inventoryItems.deletedAt),
          ),
        )
        .limit(1),
    );
    return row ? toInventoryItemDTO(row) : null;
  }

  /**
   * Verifies that all requested inventory item IDs exist within the restaurant tenant.
   */
  async findExistingIds(restaurantId: string, ids: string[]): Promise<Set<string>> {
    if (ids.length === 0) {
      return new Set<string>();
    }
    const rows = await this.runTenant(restaurantId, (executor) =>
      executor
        .select({ id: inventoryItems.id })
        .from(inventoryItems)
        .where(
          and(
            eq(inventoryItems.restaurantId, restaurantId),
            inArray(inventoryItems.id, ids),
            isNull(inventoryItems.deletedAt),
          ),
        ),
    );
    return new Set(rows.map((r) => r.id));
  }

  /**
   * Creates a new ingredient inventory record inside the tenant context.
   */
  async create(restaurantId: string, input: CreateInventoryItemInput): Promise<InventoryItemDTO> {
    const [created] = await this.runTenant(restaurantId, (executor) =>
      executor
        .insert(inventoryItems)
        .values({
          restaurantId,
          name: input.name,
          sku: input.sku ?? null,
          unit: input.unit,
          currentStock: formatNumeric(input.currentStock),
          lowStockThreshold: formatNumeric(input.lowStockThreshold),
          costPerUnitPaise: input.costPerUnitPaise ?? null,
          isActive: input.isActive,
        })
        .returning(),
    );

    if (!created) {
      throw new Error('Failed to create inventory item');
    }
    return toInventoryItemDTO(created);
  }

  /**
   * Updates an inventory item strictly scoped to the restaurant tenant.
   */
  async update(
    restaurantId: string,
    inventoryId: string,
    input: UpdateInventoryItemInput,
  ): Promise<InventoryItemDTO | null> {
    const updatePayload: Partial<typeof inventoryItems.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (input.name !== undefined) updatePayload.name = input.name;
    if (input.sku !== undefined) updatePayload.sku = input.sku ?? null;
    if (input.unit !== undefined) updatePayload.unit = input.unit;
    if (input.currentStock !== undefined)
      updatePayload.currentStock = formatNumeric(input.currentStock);
    if (input.lowStockThreshold !== undefined) {
      updatePayload.lowStockThreshold = formatNumeric(input.lowStockThreshold);
    }
    if (input.costPerUnitPaise !== undefined) {
      updatePayload.costPerUnitPaise = input.costPerUnitPaise ?? null;
    }
    if (input.isActive !== undefined) updatePayload.isActive = input.isActive;

    const [updated] = await this.runTenant(restaurantId, (executor) =>
      executor
        .update(inventoryItems)
        .set(updatePayload)
        .where(
          and(
            eq(inventoryItems.id, inventoryId),
            eq(inventoryItems.restaurantId, restaurantId),
            isNull(inventoryItems.deletedAt),
          ),
        )
        .returning(),
    );

    return updated ? toInventoryItemDTO(updated) : null;
  }

  /**
   * Atomically applies a positive or negative stock delta inside a tenant transaction,
   * rejecting updates that would result in negative stock.
   */
  async adjustStock(
    restaurantId: string,
    inventoryId: string,
    delta: number,
  ): Promise<{ before: InventoryItemDTO; after: InventoryItemDTO } | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [existing] = await executor
        .select()
        .from(inventoryItems)
        .where(
          and(
            eq(inventoryItems.id, inventoryId),
            eq(inventoryItems.restaurantId, restaurantId),
            isNull(inventoryItems.deletedAt),
          ),
        )
        .limit(1);

      if (!existing) {
        return null;
      }

      const current = Number(existing.currentStock);
      const next = Number((current + delta).toFixed(3));
      if (next < 0) {
        throw new ValidationError(
          `Adjustment would reduce stock for '${existing.name}' below zero (current: ${current}, delta: ${delta})`,
        );
      }

      const [updated] = await executor
        .update(inventoryItems)
        .set({
          currentStock: formatNumeric(next),
          updatedAt: new Date(),
        })
        .where(
          and(eq(inventoryItems.id, inventoryId), eq(inventoryItems.restaurantId, restaurantId)),
        )
        .returning();

      if (!updated) {
        throw new Error('Failed to apply inventory stock adjustment');
      }

      return {
        before: toInventoryItemDTO(existing),
        after: toInventoryItemDTO(updated),
      };
    });
  }

  /**
   * Soft-deletes an inventory item and removes associated recipe ingredient links within a tenant transaction.
   */
  async softDelete(restaurantId: string, inventoryId: string): Promise<InventoryItemDTO | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      await executor
        .delete(recipeIngredients)
        .where(
          and(
            eq(recipeIngredients.inventoryItemId, inventoryId),
            eq(recipeIngredients.restaurantId, restaurantId),
          ),
        );

      const [deleted] = await executor
        .update(inventoryItems)
        .set({
          deletedAt: new Date(),
          isActive: false,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(inventoryItems.id, inventoryId),
            eq(inventoryItems.restaurantId, restaurantId),
            isNull(inventoryItems.deletedAt),
          ),
        )
        .returning();

      return deleted ? toInventoryItemDTO(deleted) : null;
    });
  }
}

export const inventoryRepository = new InventoryRepository();
