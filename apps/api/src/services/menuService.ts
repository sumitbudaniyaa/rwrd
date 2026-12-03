import type {
  CategoryDTO,
  CreateCategoryInput,
  CreateMenuItemInput,
  MenuItemDTO,
  ReorderCategoriesInput,
  UpdateCategoryInput,
  UpdateMenuItemInput,
} from '@tiptable/shared';
import { NotFoundError } from '../errors/appError.js';
import { realtimeBus } from '../realtime/realtimeBus.js';
import { menuRepository, type MenuItemFilterOptions } from '../repositories/menuRepository.js';
import { auditService } from './auditService.js';
import type { AuditActorContext } from './inventoryService.js';

export class MenuService {
  async getCatalog(
    restaurantId: string,
    filters?: MenuItemFilterOptions,
  ): Promise<{ categories: CategoryDTO[]; items: MenuItemDTO[] }> {
    const [cats, items] = await Promise.all([
      menuRepository.findCategoriesByRestaurant(restaurantId),
      menuRepository.findMenuItemsByRestaurant(restaurantId, filters),
    ]);
    return { categories: cats, items };
  }

  async listCategories(restaurantId: string): Promise<CategoryDTO[]> {
    return await menuRepository.findCategoriesByRestaurant(restaurantId);
  }

  async createCategory(
    restaurantId: string,
    input: CreateCategoryInput,
    actor: AuditActorContext,
  ): Promise<CategoryDTO> {
    const created = await menuRepository.createCategory(restaurantId, input);
    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'MENU_CATEGORY_CREATED',
      entityType: 'category',
      entityId: created.id,
      afterState: created as unknown as Record<string, unknown>,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    realtimeBus.emitMenuCatalogUpdated(restaurantId, {
      action: 'category_created',
      entityId: created.id,
      category: created,
    });
    return created;
  }

  async updateCategory(
    restaurantId: string,
    categoryId: string,
    input: UpdateCategoryInput,
    actor: AuditActorContext,
  ): Promise<CategoryDTO> {
    const before = await menuRepository.findCategoryById(restaurantId, categoryId);
    if (!before) {
      throw new NotFoundError('Category not found');
    }

    const updated = await menuRepository.updateCategory(restaurantId, categoryId, input);
    if (!updated) {
      throw new NotFoundError('Category not found');
    }

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'MENU_CATEGORY_UPDATED',
      entityType: 'category',
      entityId: updated.id,
      beforeState: before as unknown as Record<string, unknown>,
      afterState: updated as unknown as Record<string, unknown>,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    realtimeBus.emitMenuCatalogUpdated(restaurantId, {
      action: 'category_updated',
      entityId: updated.id,
      category: updated,
    });
    return updated;
  }

  async reorderCategories(
    restaurantId: string,
    input: ReorderCategoriesInput,
    actor: AuditActorContext,
  ): Promise<CategoryDTO[]> {
    await menuRepository.reorderCategories(restaurantId, input.orderedIds);
    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'MENU_CATEGORIES_REORDERED',
      entityType: 'category',
      entityId: restaurantId,
      afterState: { orderedIds: input.orderedIds },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    realtimeBus.emitMenuCatalogUpdated(restaurantId, {
      action: 'categories_reordered',
      entityId: restaurantId,
    });
    return await menuRepository.findCategoriesByRestaurant(restaurantId);
  }

  async deleteCategory(
    restaurantId: string,
    categoryId: string,
    actor: AuditActorContext,
  ): Promise<void> {
    const deleted = await menuRepository.softDeleteCategory(restaurantId, categoryId);
    if (!deleted) {
      throw new NotFoundError('Category not found');
    }

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'MENU_CATEGORY_DELETED',
      entityType: 'category',
      entityId: deleted.id,
      beforeState: deleted as unknown as Record<string, unknown>,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    realtimeBus.emitMenuCatalogUpdated(restaurantId, {
      action: 'category_deleted',
      entityId: deleted.id,
    });
  }

  async listMenuItems(
    restaurantId: string,
    filters?: MenuItemFilterOptions,
  ): Promise<MenuItemDTO[]> {
    return await menuRepository.findMenuItemsByRestaurant(restaurantId, filters);
  }

  async getMenuItem(restaurantId: string, itemId: string): Promise<MenuItemDTO> {
    const item = await menuRepository.findMenuItemById(restaurantId, itemId);
    if (!item) {
      throw new NotFoundError('Menu item not found');
    }
    return item;
  }

  async createMenuItem(
    restaurantId: string,
    input: CreateMenuItemInput,
    actor: AuditActorContext,
  ): Promise<MenuItemDTO> {
    const created = await menuRepository.createMenuItem(restaurantId, input);
    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'MENU_ITEM_CREATED',
      entityType: 'menu_item',
      entityId: created.id,
      afterState: created as unknown as Record<string, unknown>,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    realtimeBus.emitMenuCatalogUpdated(restaurantId, {
      action: 'item_created',
      entityId: created.id,
      item: created,
    });
    return created;
  }

  async updateMenuItem(
    restaurantId: string,
    itemId: string,
    input: UpdateMenuItemInput,
    actor: AuditActorContext,
  ): Promise<MenuItemDTO> {
    const before = await menuRepository.findMenuItemById(restaurantId, itemId);
    if (!before) {
      throw new NotFoundError('Menu item not found');
    }

    const updated = await menuRepository.updateMenuItem(restaurantId, itemId, input);
    if (!updated) {
      throw new NotFoundError('Menu item not found');
    }

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'MENU_ITEM_UPDATED',
      entityType: 'menu_item',
      entityId: updated.id,
      beforeState: before as unknown as Record<string, unknown>,
      afterState: updated as unknown as Record<string, unknown>,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    if (before.isAvailable !== updated.isAvailable) {
      realtimeBus.emitMenuItemAvailabilityChanged(restaurantId, {
        menuItemId: updated.id,
        itemName: updated.name,
        isAvailable: updated.isAvailable,
        source: 'admin',
      });
    }
    realtimeBus.emitMenuCatalogUpdated(restaurantId, {
      action: 'item_updated',
      entityId: updated.id,
      item: updated,
    });
    return updated;
  }

  async toggleAvailability(
    restaurantId: string,
    itemId: string,
    isAvailable: boolean,
    actor: AuditActorContext,
  ): Promise<MenuItemDTO> {
    const before = await menuRepository.findMenuItemById(restaurantId, itemId);
    if (!before) {
      throw new NotFoundError('Menu item not found');
    }

    const updated = await menuRepository.toggleAvailability(restaurantId, itemId, isAvailable);
    if (!updated) {
      throw new NotFoundError('Menu item not found');
    }

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'MENU_ITEM_AVAILABILITY_TOGGLED',
      entityType: 'menu_item',
      entityId: updated.id,
      beforeState: { isAvailable: before.isAvailable },
      afterState: { isAvailable: updated.isAvailable },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    realtimeBus.emitMenuItemAvailabilityChanged(restaurantId, {
      menuItemId: updated.id,
      itemName: updated.name,
      isAvailable: updated.isAvailable,
      source: 'admin',
    });
    return updated;
  }

  async deleteMenuItem(
    restaurantId: string,
    itemId: string,
    actor: AuditActorContext,
  ): Promise<void> {
    const deleted = await menuRepository.softDeleteMenuItem(restaurantId, itemId);
    if (!deleted) {
      throw new NotFoundError('Menu item not found');
    }

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'MENU_ITEM_DELETED',
      entityType: 'menu_item',
      entityId: deleted.id,
      beforeState: deleted as unknown as Record<string, unknown>,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });
    realtimeBus.emitMenuCatalogUpdated(restaurantId, {
      action: 'item_deleted',
      entityId: deleted.id,
    });
  }
}

export const menuService = new MenuService();
