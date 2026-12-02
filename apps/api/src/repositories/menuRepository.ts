import { and, asc, count, eq, inArray, isNull } from 'drizzle-orm';
import type {
  CategoryDTO,
  CreateCategoryInput,
  CreateMenuItemInput,
  DietaryType,
  MenuItemDTO,
  ModifierGroupDTO,
  ModifierGroupInput,
  ModifierOptionDTO,
  RecipeIngredientDTO,
  RecipeIngredientInput,
  UpdateCategoryInput,
  UpdateMenuItemInput,
} from '@tiptable/shared';
import { db, type Database } from '../db/index.js';
import { withTenantContext } from '../db/rls.js';
import {
  categories,
  inventoryItems,
  menuItems,
  modifierGroups,
  modifierOptions,
  recipeIngredients,
  type Category,
  type MenuItem,
  type ModifierGroup,
  type ModifierOption,
} from '../db/schema/index.js';
import { ConflictError, NotFoundError, ValidationError } from '../errors/appError.js';

export interface MenuItemFilterOptions {
  categoryId?: string | undefined;
  dietaryType?: DietaryType | undefined;
  availableOnly?: boolean | undefined;
  search?: string | undefined;
}

function toCategoryDTO(row: Category, itemCount?: number): CategoryDTO {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    name: row.name,
    description: row.description ?? null,
    imageUrl: row.imageUrl ?? null,
    sortOrder: row.sortOrder,
    isActive: row.isActive,
    ...(itemCount !== undefined ? { itemCount } : {}),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toModifierOptionDTO(row: ModifierOption): ModifierOptionDTO {
  return {
    id: row.id,
    modifierGroupId: row.modifierGroupId,
    name: row.name,
    priceDeltaPaise: row.priceDeltaPaise,
    maxQty: row.maxQty,
    isDefault: row.isDefault,
    isAvailable: row.isAvailable,
    sortOrder: row.sortOrder,
  };
}

export class MenuRepository {
  constructor(private readonly database: Database = db) {}

  private runTenant<T>(restaurantId: string, fn: (executor: Database) => Promise<T>): Promise<T> {
    return this.database !== db ? fn(this.database) : withTenantContext(restaurantId, fn);
  }

  /**
   * Lists non-deleted categories for a restaurant ordered by sortOrder/createdAt,
   * including live non-deleted item counts per category.
   */
  async findCategoriesByRestaurant(restaurantId: string): Promise<CategoryDTO[]> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [categoryRows, countRows] = await Promise.all([
        executor
          .select()
          .from(categories)
          .where(and(eq(categories.restaurantId, restaurantId), isNull(categories.deletedAt)))
          .orderBy(asc(categories.sortOrder), asc(categories.createdAt)),
        executor
          .select({
            categoryId: menuItems.categoryId,
            total: count(),
          })
          .from(menuItems)
          .where(and(eq(menuItems.restaurantId, restaurantId), isNull(menuItems.deletedAt)))
          .groupBy(menuItems.categoryId),
      ]);

      const countMap = new Map<string, number>(
        countRows.map((row) => [row.categoryId, Number(row.total)]),
      );

      return categoryRows.map((row) => toCategoryDTO(row, countMap.get(row.id) ?? 0));
    });
  }

  async findCategoryById(restaurantId: string, categoryId: string): Promise<CategoryDTO | null> {
    const [row] = await this.runTenant(restaurantId, (executor) =>
      executor
        .select()
        .from(categories)
        .where(
          and(
            eq(categories.id, categoryId),
            eq(categories.restaurantId, restaurantId),
            isNull(categories.deletedAt),
          ),
        )
        .limit(1),
    );
    return row ? toCategoryDTO(row) : null;
  }

  async createCategory(restaurantId: string, input: CreateCategoryInput): Promise<CategoryDTO> {
    const [created] = await this.runTenant(restaurantId, (executor) =>
      executor
        .insert(categories)
        .values({
          restaurantId,
          name: input.name,
          description: input.description ?? null,
          imageUrl: input.imageUrl ?? null,
          sortOrder: input.sortOrder,
          isActive: input.isActive,
        })
        .returning(),
    );

    if (!created) {
      throw new Error('Failed to create category');
    }
    return toCategoryDTO(created, 0);
  }

  async updateCategory(
    restaurantId: string,
    categoryId: string,
    input: UpdateCategoryInput,
  ): Promise<CategoryDTO | null> {
    const updatePayload: Partial<typeof categories.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (input.name !== undefined) updatePayload.name = input.name;
    if (input.description !== undefined) updatePayload.description = input.description ?? null;
    if (input.imageUrl !== undefined) updatePayload.imageUrl = input.imageUrl ?? null;
    if (input.sortOrder !== undefined) updatePayload.sortOrder = input.sortOrder;
    if (input.isActive !== undefined) updatePayload.isActive = input.isActive;

    const [updated] = await this.runTenant(restaurantId, (executor) =>
      executor
        .update(categories)
        .set(updatePayload)
        .where(
          and(
            eq(categories.id, categoryId),
            eq(categories.restaurantId, restaurantId),
            isNull(categories.deletedAt),
          ),
        )
        .returning(),
    );

    return updated ? toCategoryDTO(updated) : null;
  }

  async reorderCategories(restaurantId: string, orderedIds: string[]): Promise<void> {
    await this.runTenant(restaurantId, async (executor) => {
      const existing = await executor
        .select({ id: categories.id })
        .from(categories)
        .where(and(eq(categories.restaurantId, restaurantId), isNull(categories.deletedAt)));

      const validIds = new Set(existing.map((r) => r.id));
      for (const id of orderedIds) {
        if (!validIds.has(id)) {
          throw new NotFoundError(`Category ${id} not found for this restaurant`);
        }
      }

      await Promise.all(
        orderedIds.map((id, index) =>
          executor
            .update(categories)
            .set({ sortOrder: index, updatedAt: new Date() })
            .where(and(eq(categories.id, id), eq(categories.restaurantId, restaurantId))),
        ),
      );
    });
  }

  async softDeleteCategory(restaurantId: string, categoryId: string): Promise<CategoryDTO | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [existing] = await executor
        .select()
        .from(categories)
        .where(
          and(
            eq(categories.id, categoryId),
            eq(categories.restaurantId, restaurantId),
            isNull(categories.deletedAt),
          ),
        )
        .limit(1);

      if (!existing) {
        return null;
      }

      const [itemCountRow] = await executor
        .select({ total: count() })
        .from(menuItems)
        .where(
          and(
            eq(menuItems.restaurantId, restaurantId),
            eq(menuItems.categoryId, categoryId),
            isNull(menuItems.deletedAt),
          ),
        );

      if (Number(itemCountRow?.total ?? 0) > 0) {
        throw new ConflictError(
          'Reassign or remove all menu items from this category before deleting it.',
          'CATEGORY_HAS_ITEMS',
        );
      }

      const [deleted] = await executor
        .update(categories)
        .set({
          deletedAt: new Date(),
          isActive: false,
          updatedAt: new Date(),
        })
        .where(and(eq(categories.id, categoryId), eq(categories.restaurantId, restaurantId)))
        .returning();

      return deleted ? toCategoryDTO(deleted, 0) : null;
    });
  }

  private async hydrateMenuItems(
    executor: Database,
    restaurantId: string,
    items: MenuItem[],
  ): Promise<MenuItemDTO[]> {
    if (items.length === 0) {
      return [];
    }

    const itemIds = items.map((item) => item.id);
    const [groupRows, recipeRows] = await Promise.all([
      executor
        .select()
        .from(modifierGroups)
        .where(
          and(
            eq(modifierGroups.restaurantId, restaurantId),
            inArray(modifierGroups.menuItemId, itemIds),
          ),
        )
        .orderBy(asc(modifierGroups.sortOrder), asc(modifierGroups.createdAt)),
      executor
        .select({
          id: recipeIngredients.id,
          menuItemId: recipeIngredients.menuItemId,
          inventoryItemId: recipeIngredients.inventoryItemId,
          quantityRequired: recipeIngredients.quantityRequired,
          inventoryItemName: inventoryItems.name,
          inventoryUnit: inventoryItems.unit,
          currentStock: inventoryItems.currentStock,
        })
        .from(recipeIngredients)
        .innerJoin(inventoryItems, eq(recipeIngredients.inventoryItemId, inventoryItems.id))
        .where(
          and(
            eq(recipeIngredients.restaurantId, restaurantId),
            inArray(recipeIngredients.menuItemId, itemIds),
            isNull(inventoryItems.deletedAt),
          ),
        ),
    ]);

    const groupIds = groupRows.map((g) => g.id);
    const optionRows: ModifierOption[] =
      groupIds.length > 0
        ? await executor
            .select()
            .from(modifierOptions)
            .where(
              and(
                eq(modifierOptions.restaurantId, restaurantId),
                inArray(modifierOptions.modifierGroupId, groupIds),
              ),
            )
            .orderBy(asc(modifierOptions.sortOrder), asc(modifierOptions.createdAt))
        : [];

    const optionsByGroup = new Map<string, ModifierOptionDTO[]>();
    for (const opt of optionRows) {
      const list = optionsByGroup.get(opt.modifierGroupId) ?? [];
      list.push(toModifierOptionDTO(opt));
      optionsByGroup.set(opt.modifierGroupId, list);
    }

    const groupsByItem = new Map<string, ModifierGroupDTO[]>();
    for (const grp of groupRows as ModifierGroup[]) {
      const list = groupsByItem.get(grp.menuItemId) ?? [];
      list.push({
        id: grp.id,
        menuItemId: grp.menuItemId,
        name: grp.name,
        selectionType: grp.selectionType,
        isRequired: grp.isRequired,
        minSelect: grp.minSelect,
        maxSelect: grp.maxSelect,
        sortOrder: grp.sortOrder,
        options: optionsByGroup.get(grp.id) ?? [],
      });
      groupsByItem.set(grp.menuItemId, list);
    }

    const recipesByItem = new Map<string, RecipeIngredientDTO[]>();
    for (const rec of recipeRows) {
      const list = recipesByItem.get(rec.menuItemId) ?? [];
      list.push({
        id: rec.id,
        menuItemId: rec.menuItemId,
        inventoryItemId: rec.inventoryItemId,
        inventoryItemName: rec.inventoryItemName,
        inventoryUnit: rec.inventoryUnit,
        quantityRequired: Number(rec.quantityRequired),
        currentStock: Number(rec.currentStock),
      });
      recipesByItem.set(rec.menuItemId, list);
    }

    return items.map((item) => ({
      id: item.id,
      restaurantId: item.restaurantId,
      categoryId: item.categoryId,
      name: item.name,
      description: item.description ?? null,
      imageUrl: item.imageUrl ?? null,
      basePricePaise: item.basePricePaise,
      dietaryType: item.dietaryType,
      tags: item.tags ?? [],
      prepTimeMinutes: item.prepTimeMinutes ?? null,
      loyaltyPoints: item.loyaltyPoints,
      trackStock: item.trackStock,
      stockQuantity: item.stockQuantity ?? null,
      lowStockThreshold: item.lowStockThreshold,
      isAvailable: item.isAvailable,
      isFeatured: item.isFeatured,
      sortOrder: item.sortOrder,
      modifierGroups: groupsByItem.get(item.id) ?? [],
      recipeIngredients: recipesByItem.get(item.id) ?? [],
      createdAt: item.createdAt.toISOString(),
      updatedAt: item.updatedAt.toISOString(),
    }));
  }

  private async insertModifierGroups(
    executor: Database,
    restaurantId: string,
    menuItemId: string,
    groups: ModifierGroupInput[],
  ): Promise<void> {
    for (let gIdx = 0; gIdx < groups.length; gIdx++) {
      const groupInput = groups[gIdx]!;
      const [createdGroup] = await executor
        .insert(modifierGroups)
        .values({
          restaurantId,
          menuItemId,
          name: groupInput.name,
          selectionType: groupInput.selectionType,
          isRequired: groupInput.isRequired,
          minSelect: groupInput.minSelect,
          maxSelect: groupInput.maxSelect,
          sortOrder: groupInput.sortOrder ?? gIdx,
        })
        .returning();

      if (!createdGroup) {
        throw new Error('Failed to create modifier group');
      }

      if (groupInput.options.length > 0) {
        await executor.insert(modifierOptions).values(
          groupInput.options.map((opt, oIdx) => ({
            restaurantId,
            modifierGroupId: createdGroup.id,
            name: opt.name,
            priceDeltaPaise: opt.priceDeltaPaise,
            maxQty: opt.maxQty,
            isDefault: opt.isDefault,
            isAvailable: opt.isAvailable,
            sortOrder: opt.sortOrder ?? oIdx,
          })),
        );
      }
    }
  }

  private async replaceRecipeIngredients(
    executor: Database,
    restaurantId: string,
    menuItemId: string,
    ingredients: RecipeIngredientInput[],
  ): Promise<void> {
    await executor
      .delete(recipeIngredients)
      .where(
        and(
          eq(recipeIngredients.menuItemId, menuItemId),
          eq(recipeIngredients.restaurantId, restaurantId),
        ),
      );

    if (ingredients.length === 0) {
      return;
    }

    const requestedIds = ingredients.map((i) => i.inventoryItemId);
    const validInventory = await executor
      .select({ id: inventoryItems.id })
      .from(inventoryItems)
      .where(
        and(
          eq(inventoryItems.restaurantId, restaurantId),
          inArray(inventoryItems.id, requestedIds),
          isNull(inventoryItems.deletedAt),
        ),
      );
    const validSet = new Set(validInventory.map((r) => r.id));

    for (const ing of ingredients) {
      if (!validSet.has(ing.inventoryItemId)) {
        throw new NotFoundError(
          `Inventory ingredient ${ing.inventoryItemId} does not belong to this restaurant`,
        );
      }
    }

    await executor.insert(recipeIngredients).values(
      ingredients.map((ing) => ({
        restaurantId,
        menuItemId,
        inventoryItemId: ing.inventoryItemId,
        quantityRequired: ing.quantityRequired.toFixed(3),
      })),
    );
  }

  async findMenuItemsByRestaurant(
    restaurantId: string,
    filters?: MenuItemFilterOptions,
  ): Promise<MenuItemDTO[]> {
    return await this.runTenant(restaurantId, async (executor) => {
      const conditions = [eq(menuItems.restaurantId, restaurantId), isNull(menuItems.deletedAt)];
      if (filters?.categoryId) {
        conditions.push(eq(menuItems.categoryId, filters.categoryId));
      }
      if (filters?.dietaryType) {
        conditions.push(eq(menuItems.dietaryType, filters.dietaryType));
      }
      if (filters?.availableOnly) {
        conditions.push(eq(menuItems.isAvailable, true));
      }

      const rows = await executor
        .select()
        .from(menuItems)
        .where(and(...conditions))
        .orderBy(asc(menuItems.sortOrder), asc(menuItems.createdAt));

      const hydrated = await this.hydrateMenuItems(executor, restaurantId, rows);
      const q = filters?.search?.trim().toLowerCase();
      if (!q) {
        return hydrated;
      }
      return hydrated.filter(
        (item) =>
          item.name.toLowerCase().includes(q) ||
          (item.description && item.description.toLowerCase().includes(q)) ||
          item.tags.some((t) => t.toLowerCase().includes(q)),
      );
    });
  }

  async findMenuItemById(restaurantId: string, itemId: string): Promise<MenuItemDTO | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [row] = await executor
        .select()
        .from(menuItems)
        .where(
          and(
            eq(menuItems.id, itemId),
            eq(menuItems.restaurantId, restaurantId),
            isNull(menuItems.deletedAt),
          ),
        )
        .limit(1);

      if (!row) {
        return null;
      }

      const [hydrated] = await this.hydrateMenuItems(executor, restaurantId, [row]);
      return hydrated ?? null;
    });
  }

  async createMenuItem(restaurantId: string, input: CreateMenuItemInput): Promise<MenuItemDTO> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [cat] = await executor
        .select({ id: categories.id })
        .from(categories)
        .where(
          and(
            eq(categories.id, input.categoryId),
            eq(categories.restaurantId, restaurantId),
            isNull(categories.deletedAt),
          ),
        )
        .limit(1);

      if (!cat) {
        throw new NotFoundError('Selected category does not exist in this restaurant');
      }

      const [created] = await executor
        .insert(menuItems)
        .values({
          restaurantId,
          categoryId: input.categoryId,
          name: input.name,
          description: input.description ?? null,
          imageUrl: input.imageUrl ?? null,
          basePricePaise: input.basePricePaise,
          dietaryType: input.dietaryType,
          tags: input.tags,
          prepTimeMinutes: input.prepTimeMinutes ?? null,
          loyaltyPoints: input.loyaltyPoints,
          trackStock: input.trackStock,
          stockQuantity: input.trackStock ? (input.stockQuantity ?? 0) : null,
          lowStockThreshold: input.lowStockThreshold,
          isAvailable: input.isAvailable,
          isFeatured: input.isFeatured,
          sortOrder: input.sortOrder,
        })
        .returning();

      if (!created) {
        throw new Error('Failed to create menu item');
      }

      if (input.modifierGroups.length > 0) {
        await this.insertModifierGroups(executor, restaurantId, created.id, input.modifierGroups);
      }

      if (input.recipeIngredients.length > 0) {
        await this.replaceRecipeIngredients(
          executor,
          restaurantId,
          created.id,
          input.recipeIngredients,
        );
      }

      const [hydrated] = await this.hydrateMenuItems(executor, restaurantId, [created]);
      if (!hydrated) {
        throw new Error('Failed to load created menu item');
      }
      return hydrated;
    });
  }

  async updateMenuItem(
    restaurantId: string,
    itemId: string,
    input: UpdateMenuItemInput,
  ): Promise<MenuItemDTO | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [existing] = await executor
        .select()
        .from(menuItems)
        .where(
          and(
            eq(menuItems.id, itemId),
            eq(menuItems.restaurantId, restaurantId),
            isNull(menuItems.deletedAt),
          ),
        )
        .limit(1);

      if (!existing) {
        return null;
      }

      if (input.categoryId !== undefined && input.categoryId !== existing.categoryId) {
        const [cat] = await executor
          .select({ id: categories.id })
          .from(categories)
          .where(
            and(
              eq(categories.id, input.categoryId),
              eq(categories.restaurantId, restaurantId),
              isNull(categories.deletedAt),
            ),
          )
          .limit(1);
        if (!cat) {
          throw new NotFoundError('Selected category does not exist in this restaurant');
        }
      }

      const effectiveBasePrice = input.basePricePaise ?? existing.basePricePaise;
      if (input.modifierGroups === undefined && input.basePricePaise !== undefined) {
        const existingGroups = await executor
          .select({ id: modifierGroups.id })
          .from(modifierGroups)
          .where(
            and(
              eq(modifierGroups.restaurantId, restaurantId),
              eq(modifierGroups.menuItemId, itemId),
            ),
          );
        if (existingGroups.length > 0) {
          const existingOpts = await executor
            .select({ priceDeltaPaise: modifierOptions.priceDeltaPaise })
            .from(modifierOptions)
            .where(
              and(
                eq(modifierOptions.restaurantId, restaurantId),
                inArray(
                  modifierOptions.modifierGroupId,
                  existingGroups.map((g) => g.id),
                ),
              ),
            );
          for (const opt of existingOpts) {
            if (effectiveBasePrice + opt.priceDeltaPaise < 0) {
              throw new ValidationError(
                'Updated base price would result in negative modifier pricing',
              );
            }
          }
        }
      }

      const nextTrackStock = input.trackStock ?? existing.trackStock;
      const updatePayload: Partial<typeof menuItems.$inferInsert> = {
        updatedAt: new Date(),
      };
      if (input.categoryId !== undefined) updatePayload.categoryId = input.categoryId;
      if (input.name !== undefined) updatePayload.name = input.name;
      if (input.description !== undefined) updatePayload.description = input.description ?? null;
      if (input.imageUrl !== undefined) updatePayload.imageUrl = input.imageUrl ?? null;
      if (input.basePricePaise !== undefined) updatePayload.basePricePaise = input.basePricePaise;
      if (input.dietaryType !== undefined) updatePayload.dietaryType = input.dietaryType;
      if (input.tags !== undefined) updatePayload.tags = input.tags;
      if (input.prepTimeMinutes !== undefined) {
        updatePayload.prepTimeMinutes = input.prepTimeMinutes ?? null;
      }
      if (input.loyaltyPoints !== undefined) updatePayload.loyaltyPoints = input.loyaltyPoints;
      if (input.trackStock !== undefined) {
        updatePayload.trackStock = input.trackStock;
        if (!input.trackStock) {
          updatePayload.stockQuantity = null;
        } else if (input.stockQuantity === undefined && existing.stockQuantity === null) {
          updatePayload.stockQuantity = 0;
        }
      }
      if (input.stockQuantity !== undefined) {
        updatePayload.stockQuantity = nextTrackStock ? (input.stockQuantity ?? 0) : null;
      }
      if (input.lowStockThreshold !== undefined) {
        updatePayload.lowStockThreshold = input.lowStockThreshold;
      }
      if (input.isAvailable !== undefined) updatePayload.isAvailable = input.isAvailable;
      if (input.isFeatured !== undefined) updatePayload.isFeatured = input.isFeatured;
      if (input.sortOrder !== undefined) updatePayload.sortOrder = input.sortOrder;

      const [updated] = await executor
        .update(menuItems)
        .set(updatePayload)
        .where(and(eq(menuItems.id, itemId), eq(menuItems.restaurantId, restaurantId)))
        .returning();

      if (!updated) {
        throw new Error('Failed to update menu item');
      }

      if (input.modifierGroups !== undefined) {
        await executor
          .delete(modifierGroups)
          .where(
            and(
              eq(modifierGroups.menuItemId, itemId),
              eq(modifierGroups.restaurantId, restaurantId),
            ),
          );
        if (input.modifierGroups.length > 0) {
          await this.insertModifierGroups(executor, restaurantId, itemId, input.modifierGroups);
        }
      }

      if (input.recipeIngredients !== undefined) {
        await this.replaceRecipeIngredients(
          executor,
          restaurantId,
          itemId,
          input.recipeIngredients,
        );
      }

      const [hydrated] = await this.hydrateMenuItems(executor, restaurantId, [updated]);
      return hydrated ?? null;
    });
  }

  async toggleAvailability(
    restaurantId: string,
    itemId: string,
    isAvailable: boolean,
  ): Promise<MenuItemDTO | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [updated] = await executor
        .update(menuItems)
        .set({
          isAvailable,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(menuItems.id, itemId),
            eq(menuItems.restaurantId, restaurantId),
            isNull(menuItems.deletedAt),
          ),
        )
        .returning();

      if (!updated) {
        return null;
      }
      const [hydrated] = await this.hydrateMenuItems(executor, restaurantId, [updated]);
      return hydrated ?? null;
    });
  }

  async softDeleteMenuItem(restaurantId: string, itemId: string): Promise<MenuItemDTO | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const existing = await this.findMenuItemById(restaurantId, itemId);
      if (!existing) {
        return null;
      }

      await executor
        .update(menuItems)
        .set({
          deletedAt: new Date(),
          isAvailable: false,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(menuItems.id, itemId),
            eq(menuItems.restaurantId, restaurantId),
            isNull(menuItems.deletedAt),
          ),
        );

      return existing;
    });
  }
}

export const menuRepository = new MenuRepository();
