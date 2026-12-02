import type {
  AdjustInventoryStockInput,
  CreateInventoryItemInput,
  InventoryItemDTO,
  UpdateInventoryItemInput,
} from '@tiptable/shared';
import { NotFoundError } from '../errors/appError.js';
import { inventoryRepository } from '../repositories/inventoryRepository.js';
import { auditService } from './auditService.js';

export interface AuditActorContext {
  actorId: string;
  ipAddress?: string | undefined;
  userAgent?: string | undefined;
}

export class InventoryService {
  async listInventory(restaurantId: string): Promise<InventoryItemDTO[]> {
    return await inventoryRepository.findAllByRestaurant(restaurantId);
  }

  async createInventoryItem(
    restaurantId: string,
    input: CreateInventoryItemInput,
    actor: AuditActorContext,
  ): Promise<InventoryItemDTO> {
    const created = await inventoryRepository.create(restaurantId, input);
    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'INVENTORY_ITEM_CREATED',
      entityType: 'inventory_item',
      entityId: created.id,
      afterState: created as unknown as Record<string, unknown>,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    return created;
  }

  async updateInventoryItem(
    restaurantId: string,
    inventoryId: string,
    input: UpdateInventoryItemInput,
    actor: AuditActorContext,
  ): Promise<InventoryItemDTO> {
    const before = await inventoryRepository.findById(restaurantId, inventoryId);
    if (!before) {
      throw new NotFoundError('Inventory item not found');
    }

    const updated = await inventoryRepository.update(restaurantId, inventoryId, input);
    if (!updated) {
      throw new NotFoundError('Inventory item not found');
    }

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'INVENTORY_ITEM_UPDATED',
      entityType: 'inventory_item',
      entityId: updated.id,
      beforeState: before as unknown as Record<string, unknown>,
      afterState: updated as unknown as Record<string, unknown>,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    return updated;
  }

  async adjustInventoryStock(
    restaurantId: string,
    inventoryId: string,
    input: AdjustInventoryStockInput,
    actor: AuditActorContext,
  ): Promise<InventoryItemDTO> {
    const result = await inventoryRepository.adjustStock(restaurantId, inventoryId, input.delta);
    if (!result) {
      throw new NotFoundError('Inventory item not found');
    }

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'INVENTORY_STOCK_ADJUSTED',
      entityType: 'inventory_item',
      entityId: result.after.id,
      beforeState: {
        currentStock: result.before.currentStock,
        reason: input.reason,
        note: input.note ?? null,
      },
      afterState: {
        currentStock: result.after.currentStock,
        delta: input.delta,
        reason: input.reason,
        note: input.note ?? null,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    return result.after;
  }

  async deleteInventoryItem(
    restaurantId: string,
    inventoryId: string,
    actor: AuditActorContext,
  ): Promise<void> {
    const deleted = await inventoryRepository.softDelete(restaurantId, inventoryId);
    if (!deleted) {
      throw new NotFoundError('Inventory item not found');
    }

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'INVENTORY_ITEM_DELETED',
      entityType: 'inventory_item',
      entityId: deleted.id,
      beforeState: deleted as unknown as Record<string, unknown>,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
  }
}

export const inventoryService = new InventoryService();
