import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Add01Icon,
  Alert01Icon,
  ArrowDown01Icon,
  ArrowUp01Icon,
  Cancel01Icon,
  Clock01Icon,
  Delete01Icon,
  Edit01Icon,
  Image01Icon,
  LockIcon,
  Restaurant01Icon,
  Search01Icon,
  Tag01Icon,
  Upload01Icon,
} from '@hugeicons/core-free-icons';
import {
  DIETARY_TYPES,
  DIETARY_TYPE_METADATA,
  formatPaiseInr,
  paiseToRupees,
  rupeesToPaise,
  type CreateMenuItemInput,
  type DietaryType,
  type MenuItemDTO,
  type ModifierSelectionType,
  type UpdateMenuItemInput,
} from '@tiptable/shared';
import { Badge, SlideUp, useToast } from '@tiptable/ui';
import { MotionButton } from '../components/motion/button.js';
import { useAuth } from '../context/AuthContext.js';
import { ApiError, api } from '../services/api.js';

interface DraftModifierOption {
  name: string;
  priceDeltaRupees: string;
  isDefault: boolean;
  isAvailable: boolean;
  maxQty: string;
}

interface DraftModifierGroup {
  name: string;
  selectionType: ModifierSelectionType;
  isRequired: boolean;
  minSelect: string;
  maxSelect: string;
  options: DraftModifierOption[];
}

interface DraftRecipeIngredient {
  inventoryItemId: string;
  quantityRequired: string;
}

type AvailabilityFilter = 'all' | 'available' | 'unavailable' | 'low_stock';

export const MenuManagementScreen: React.FC = () => {
  const { user, restaurant } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const restaurantId = user?.restaurantId || restaurant?.id || '';

  const activeModules = restaurant?.enabledModules ?? user?.enabledModules;
  const hasExplicitModules = Array.isArray(activeModules);
  const orderingAllowed = !hasExplicitModules || activeModules.includes('ordering');

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [dietaryFilter, setDietaryFilter] = useState<'all' | DietaryType>('all');
  const [statusFilter, setStatusFilter] = useState<AvailabilityFilter>('all');

  // Modals
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItemDTO | null>(null);
  const [deletingItem, setDeletingItem] = useState<MenuItemDTO | null>(null);

  // Category modal state
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryDesc, setNewCategoryDesc] = useState('');
  const [categoryError, setCategoryError] = useState<string | null>(null);

  // Item modal form state
  const [dishName, setDishName] = useState('');
  const [dishCategoryId, setDishCategoryId] = useState('');
  const [dishBasePriceRupees, setDishBasePriceRupees] = useState('');
  const [dishDietaryType, setDishDietaryType] = useState<DietaryType>('veg');
  const [dishDescription, setDishDescription] = useState('');
  const [dishImageUrl, setDishImageUrl] = useState('');
  const [dishTagsText, setDishTagsText] = useState('');
  const [dishPrepTime, setDishPrepTime] = useState('');
  const [dishLoyaltyPoints, setDishLoyaltyPoints] = useState('0');
  const [dishTrackStock, setDishTrackStock] = useState(false);
  const [dishStockQty, setDishStockQty] = useState('0');
  const [dishLowThreshold, setDishLowThreshold] = useState('5');
  const [dishIsAvailable, setDishIsAvailable] = useState(true);
  const [dishIsFeatured, setDishIsFeatured] = useState(false);
  const [dishModifierGroups, setDishModifierGroups] = useState<DraftModifierGroup[]>([]);
  const [dishRecipeIngredients, setDishRecipeIngredients] = useState<DraftRecipeIngredient[]>([]);
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [itemFormError, setItemFormError] = useState<string | null>(null);

  const { data: catalogData, isLoading } = useQuery({
    queryKey: ['admin-menu-catalog', restaurantId],
    queryFn: () => (restaurantId ? api.getMenuCatalog(restaurantId) : Promise.reject()),
    enabled: Boolean(restaurantId) && orderingAllowed,
  });

  const { data: inventoryData } = useQuery({
    queryKey: ['admin-inventory', restaurantId],
    queryFn: () => (restaurantId ? api.getInventory(restaurantId) : Promise.reject()),
    enabled: Boolean(restaurantId) && orderingAllowed,
  });

  const categories = catalogData?.categories ?? [];
  const items = catalogData?.items ?? [];
  const inventoryItems = inventoryData?.items ?? [];
  const categoryNameMap = new Map(categories.map((c) => [c.id, c.name]));

  const filteredItems = items.filter((item) => {
    const q = searchQuery.toLowerCase().trim();
    if (
      q &&
      !item.name.toLowerCase().includes(q) &&
      !(item.description && item.description.toLowerCase().includes(q)) &&
      !item.tags.some((t) => t.toLowerCase().includes(q))
    ) {
      return false;
    }
    if (categoryFilter !== 'all' && item.categoryId !== categoryFilter) {
      return false;
    }
    if (dietaryFilter !== 'all' && item.dietaryType !== dietaryFilter) {
      return false;
    }
    const isLow =
      item.trackStock &&
      item.stockQuantity !== null &&
      item.stockQuantity <= item.lowStockThreshold;
    if (statusFilter === 'available' && !item.isAvailable) return false;
    if (statusFilter === 'unavailable' && item.isAvailable) return false;
    if (statusFilter === 'low_stock' && !isLow) return false;
    return true;
  });

  const invalidateCatalog = () => {
    void queryClient.invalidateQueries({ queryKey: ['admin-menu-catalog', restaurantId] });
  };

  // Category mutations
  const createCategoryMutation = useMutation({
    mutationFn: () =>
      api.createMenuCategory(restaurantId, {
        name: newCategoryName.trim(),
        description: newCategoryDesc.trim() || null,
        sortOrder: categories.length,
        isActive: true,
      }),
    onSuccess: (res) => {
      invalidateCatalog();
      setNewCategoryName('');
      setNewCategoryDesc('');
      setCategoryError(null);
      toast.success('Category Added', `${res.category.name} created.`);
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError ? err.problem.detail || err.problem.title : 'Create failed.';
      setCategoryError(msg);
      toast.error('Category Error', msg);
    },
  });

  const reorderCategoryMutation = useMutation({
    mutationFn: (orderedIds: string[]) => api.reorderMenuCategories(restaurantId, orderedIds),
    onSuccess: () => {
      invalidateCatalog();
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError ? err.problem.detail || err.problem.title : 'Reorder failed.';
      setCategoryError(msg);
    },
  });

  const toggleCategoryActiveMutation = useMutation({
    mutationFn: (vars: { categoryId: string; isActive: boolean }) =>
      api.updateMenuCategory(restaurantId, vars.categoryId, { isActive: vars.isActive }),
    onSuccess: () => invalidateCatalog(),
  });

  const deleteCategoryMutation = useMutation({
    mutationFn: (categoryId: string) => api.deleteMenuCategory(restaurantId, categoryId),
    onSuccess: () => {
      invalidateCatalog();
      setCategoryError(null);
      toast.success('Category Deleted', 'Menu category removed.');
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError ? err.problem.detail || err.problem.title : 'Delete failed.';
      setCategoryError(msg);
    },
  });

  // Dish mutations
  const createItemMutation = useMutation({
    mutationFn: (payload: CreateMenuItemInput) => api.createMenuItem(restaurantId, payload),
    onSuccess: (res) => {
      invalidateCatalog();
      toast.success('Dish Added', `${res.item.name} published to menu catalog.`);
      closeItemModal();
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError ? err.problem.detail || err.problem.title : 'Could not save dish.';
      setItemFormError(msg);
      toast.error('Save Failed', msg);
    },
  });

  const updateItemMutation = useMutation({
    mutationFn: (vars: { itemId: string; payload: UpdateMenuItemInput }) =>
      api.updateMenuItem(restaurantId, vars.itemId, vars.payload),
    onSuccess: (res) => {
      invalidateCatalog();
      toast.success('Dish Updated', `${res.item.name} updated.`);
      closeItemModal();
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError ? err.problem.detail || err.problem.title : 'Update failed.';
      setItemFormError(msg);
      toast.error('Update Failed', msg);
    },
  });

  const toggleAvailabilityMutation = useMutation({
    mutationFn: (vars: { itemId: string; isAvailable: boolean }) =>
      api.toggleMenuItemAvailability(restaurantId, vars.itemId, vars.isAvailable),
    onSuccess: (res) => {
      invalidateCatalog();
      toast.success(
        res.item.isAvailable ? 'Dish Marked Available' : 'Dish Marked Sold Out',
        res.item.name,
      );
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError
          ? err.problem.detail || err.problem.title
          : 'Availability toggle failed.';
      toast.error('Update Failed', msg);
    },
  });

  const deleteItemMutation = useMutation({
    mutationFn: (itemId: string) => api.deleteMenuItem(restaurantId, itemId),
    onSuccess: () => {
      invalidateCatalog();
      toast.success('Dish Removed', 'Menu item archived from catalog.');
      setDeletingItem(null);
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError ? err.problem.detail || err.problem.title : 'Delete failed.';
      toast.error('Delete Failed', msg);
    },
  });

  const closeItemModal = () => {
    setIsItemModalOpen(false);
    setEditingItem(null);
    setItemFormError(null);
    setUploadError(null);
  };

  const openAddItemModal = () => {
    setEditingItem(null);
    setDishName('');
    setDishCategoryId(categories[0]?.id ?? '');
    setDishBasePriceRupees('');
    setDishDietaryType('veg');
    setDishDescription('');
    setDishImageUrl('');
    setDishTagsText('');
    setDishPrepTime('');
    setDishLoyaltyPoints('0');
    setDishTrackStock(false);
    setDishStockQty('0');
    setDishLowThreshold('5');
    setDishIsAvailable(true);
    setDishIsFeatured(false);
    setDishModifierGroups([]);
    setDishRecipeIngredients([]);
    setUploadError(null);
    setItemFormError(null);
    setIsItemModalOpen(true);
  };

  const openEditItemModal = (item: MenuItemDTO) => {
    setEditingItem(item);
    setDishName(item.name);
    setDishCategoryId(item.categoryId);
    setDishBasePriceRupees(String(paiseToRupees(item.basePricePaise)));
    setDishDietaryType(item.dietaryType);
    setDishDescription(item.description ?? '');
    setDishImageUrl(item.imageUrl ?? '');
    setDishTagsText(item.tags.join(', '));
    setDishPrepTime(item.prepTimeMinutes !== null ? String(item.prepTimeMinutes) : '');
    setDishLoyaltyPoints(String(item.loyaltyPoints));
    setDishTrackStock(item.trackStock);
    setDishStockQty(item.stockQuantity !== null ? String(item.stockQuantity) : '0');
    setDishLowThreshold(String(item.lowStockThreshold));
    setDishIsAvailable(item.isAvailable);
    setDishIsFeatured(item.isFeatured);
    setDishModifierGroups(
      item.modifierGroups.map((g) => ({
        name: g.name,
        selectionType: g.selectionType,
        isRequired: g.isRequired,
        minSelect: String(g.minSelect),
        maxSelect: String(g.maxSelect),
        options: g.options.map((o) => ({
          name: o.name,
          priceDeltaRupees: String(paiseToRupees(o.priceDeltaPaise)),
          isDefault: o.isDefault,
          isAvailable: o.isAvailable,
          maxQty: String(o.maxQty),
        })),
      })),
    );
    setDishRecipeIngredients(
      item.recipeIngredients.map((r) => ({
        inventoryItemId: r.inventoryItemId,
        quantityRequired: String(r.quantityRequired),
      })),
    );
    setUploadError(null);
    setItemFormError(null);
    setIsItemModalOpen(true);
  };

  const handleImageFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadError(null);
    setIsUploadingImage(true);
    try {
      const res = await api.uploadMenuMedia(restaurantId, file);
      setDishImageUrl(res.url);
      toast.success('Image Uploaded', 'Optimized to WebP cleanly.');
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.problem.detail || err.problem.title : 'Image upload failed.';
      setUploadError(msg);
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleMoveCategory = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= categories.length) return;
    const ordered = categories.map((c) => c.id);
    const currentId = ordered[index]!;
    const swapId = ordered[target]!;
    ordered[index] = swapId;
    ordered[target] = currentId;
    reorderCategoryMutation.mutate(ordered);
  };

  const addPresetSizeGroup = () => {
    setDishModifierGroups((prev) => [
      ...prev,
      {
        name: 'Portion Size',
        selectionType: 'single',
        isRequired: true,
        minSelect: '1',
        maxSelect: '1',
        options: [
          { name: 'Half', priceDeltaRupees: '0', isDefault: true, isAvailable: true, maxQty: '1' },
          {
            name: 'Full',
            priceDeltaRupees: '100',
            isDefault: false,
            isAvailable: true,
            maxQty: '1',
          },
        ],
      },
    ]);
  };

  const addPresetAddonsGroup = () => {
    setDishModifierGroups((prev) => [
      ...prev,
      {
        name: 'Add-ons',
        selectionType: 'multiple',
        isRequired: false,
        minSelect: '0',
        maxSelect: '4',
        options: [
          {
            name: 'Extra Cheese',
            priceDeltaRupees: '45',
            isDefault: false,
            isAvailable: true,
            maxQty: '2',
          },
        ],
      },
    ]);
  };

  const handleItemSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setItemFormError(null);

    if (!dishName.trim()) {
      setItemFormError('Dish name is required.');
      return;
    }
    const resolvedCategoryId = dishCategoryId || categories[0]?.id || '';
    if (!resolvedCategoryId) {
      setItemFormError('Create and select a category first.');
      return;
    }
    const baseRupeesNum = Number(dishBasePriceRupees);
    if (!Number.isFinite(baseRupeesNum) || baseRupeesNum < 0) {
      setItemFormError('Enter a valid non-negative base price in INR.');
      return;
    }
    const basePricePaise = rupeesToPaise(baseRupeesNum);

    const parsedModifierGroups = dishModifierGroups.map((g, gIdx) => {
      const options = g.options
        .filter((o) => o.name.trim() !== '')
        .map((o, oIdx) => ({
          name: o.name.trim(),
          priceDeltaPaise: rupeesToPaise(Number(o.priceDeltaRupees || 0)),
          isDefault: o.isDefault,
          isAvailable: o.isAvailable,
          maxQty: Math.max(1, Number(o.maxQty || 1)),
          sortOrder: oIdx,
        }));

      const minSel = Math.max(0, Number(g.minSelect || 0));
      const maxSel = g.selectionType === 'single' ? 1 : Math.max(minSel, Number(g.maxSelect || 1));

      return {
        name: g.name.trim() || `Options ${gIdx + 1}`,
        selectionType: g.selectionType,
        isRequired: g.isRequired,
        minSelect: g.isRequired ? Math.max(1, minSel) : minSel,
        maxSelect: maxSel,
        sortOrder: gIdx,
        options,
      };
    });

    for (const grp of parsedModifierGroups) {
      if (grp.options.length === 0) {
        setItemFormError(`Modifier group "${grp.name}" needs at least one option.`);
        return;
      }
    }

    const parsedRecipeIngredients = dishRecipeIngredients
      .filter((r) => r.inventoryItemId && Number(r.quantityRequired) > 0)
      .map((r) => ({
        inventoryItemId: r.inventoryItemId,
        quantityRequired: Number(r.quantityRequired),
      }));

    const payload: CreateMenuItemInput = {
      categoryId: resolvedCategoryId,
      name: dishName.trim(),
      description: dishDescription.trim() || null,
      imageUrl: dishImageUrl.trim() || null,
      basePricePaise,
      dietaryType: dishDietaryType,
      tags: dishTagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      prepTimeMinutes: dishPrepTime.trim() !== '' ? Number(dishPrepTime) : null,
      loyaltyPoints: Math.max(0, Number(dishLoyaltyPoints || 0)),
      trackStock: dishTrackStock,
      stockQuantity: dishTrackStock ? Math.max(0, Number(dishStockQty || 0)) : null,
      lowStockThreshold: Math.max(0, Number(dishLowThreshold || 5)),
      isAvailable: dishIsAvailable,
      isFeatured: dishIsFeatured,
      sortOrder: editingItem ? editingItem.sortOrder : items.length,
      modifierGroups: parsedModifierGroups,
      recipeIngredients: parsedRecipeIngredients,
    };

    if (editingItem) {
      updateItemMutation.mutate({ itemId: editingItem.id, payload });
    } else {
      createItemMutation.mutate(payload);
    }
  };

  if (!orderingAllowed) {
    return (
      <SlideUp className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 p-8 text-center space-y-3 shadow-xs">
        <div className="w-11 h-11 rounded-2xl bg-stone-100 dark:bg-stone-800 flex items-center justify-center mx-auto text-stone-500 dark:text-stone-300">
          <HugeiconsIcon icon={LockIcon} className="w-5 h-5" strokeWidth={1.5} />
        </div>
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
          Complete Ordering Suite Required
        </h2>
        <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto leading-relaxed">
          Menu &amp; Modifier Catalog management is included with the Complete Ordering Suite
          module. Add Ordering to your glup plan in Settings to start publishing digital dishes.
        </p>
      </SlideUp>
    );
  }

  return (
    <div className="space-y-6">
      <SlideUp className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
            Menu &amp; Modifiers
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
            Organize categories, dish photography, portion sizes, paid add-ons, and ingredient
            recipes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <MotionButton
            variant="secondary"
            size="sm"
            onClick={() => {
              setCategoryError(null);
              setIsCategoryModalOpen(true);
            }}
          >
            <HugeiconsIcon icon={Tag01Icon} className="w-4 h-4" strokeWidth={1.6} />
            <span>Categories ({categories.length})</span>
          </MotionButton>
          <MotionButton
            variant="primary"
            size="sm"
            disabled={categories.length === 0}
            onClick={openAddItemModal}
          >
            <HugeiconsIcon icon={Add01Icon} className="w-4 h-4" strokeWidth={1.75} />
            <span>Add Dish</span>
          </MotionButton>
        </div>
      </SlideUp>

      {!isLoading && categories.length === 0 && (
        <div className="rounded-2xl border border-dashed border-stone-300 dark:border-stone-700 bg-stone-50/70 dark:bg-stone-900/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-stone-600 dark:text-stone-300">
            Create at least one menu category (like <strong>Starters</strong> or{' '}
            <strong>Beverages</strong>) before adding dishes.
          </div>
          <MotionButton
            variant="secondary"
            size="sm"
            onClick={() => {
              setCategoryError(null);
              setIsCategoryModalOpen(true);
            }}
          >
            Create First Category
          </MotionButton>
        </div>
      )}

      {/* Search & Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <HugeiconsIcon
            icon={Search01Icon}
            className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            strokeWidth={1.5}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search dishes, ingredients, or tags..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-xs text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:border-stone-400 dark:focus:border-stone-600"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-2 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-xs text-stone-800 dark:text-stone-200"
          >
            <option value="all">All categories</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by dietary type"
            value={dietaryFilter}
            onChange={(e) => setDietaryFilter(e.target.value as 'all' | DietaryType)}
            className="px-3 py-2 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-xs text-stone-800 dark:text-stone-200"
          >
            <option value="all">All dietary</option>
            {DIETARY_TYPES.map((type) => (
              <option key={type} value={type}>
                {DIETARY_TYPE_METADATA[type].label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by availability status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as AvailabilityFilter)}
            className="px-3 py-2 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-xs text-stone-800 dark:text-stone-200"
          >
            <option value="all">All status</option>
            <option value="available">Available</option>
            <option value="unavailable">Sold Out / Off</option>
            <option value="low_stock">Low Item Stock</option>
          </select>
        </div>
      </div>

      {/* Dish Catalog Grid */}
      {isLoading ? (
        <div className="p-10 text-center text-xs text-stone-400 dark:text-stone-500 bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800">
          Loading menu catalog...
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="p-10 text-center bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 space-y-2">
          <div className="w-10 h-10 rounded-full bg-stone-100 dark:bg-stone-800 flex items-center justify-center mx-auto text-stone-500 dark:text-stone-400">
            <HugeiconsIcon icon={Restaurant01Icon} className="w-5 h-5" strokeWidth={1.5} />
          </div>
          <p className="text-sm font-medium text-stone-900 dark:text-stone-100">
            {items.length === 0 ? 'No dishes in catalog yet' : 'No matching dishes found'}
          </p>
          <p className="text-xs text-stone-500 dark:text-stone-400">
            {items.length === 0
              ? 'Add dishes with pricing, sizes, and add-ons for QR and waiter ordering.'
              : 'Adjust your search query or filters.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredItems.map((item) => {
            const dietMeta = DIETARY_TYPE_METADATA[item.dietaryType];
            const isLowStock =
              item.trackStock &&
              item.stockQuantity !== null &&
              item.stockQuantity <= item.lowStockThreshold;
            const isOut = item.trackStock && item.stockQuantity !== null && item.stockQuantity <= 0;

            return (
              <div
                key={item.id}
                className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 overflow-hidden shadow-2xs flex flex-col"
              >
                <div className="relative h-32 bg-stone-100 dark:bg-stone-800">
                  {item.imageUrl ? (
                    <img
                      src={item.imageUrl}
                      alt={item.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-lg font-semibold text-stone-400 dark:text-stone-500">
                      {item.name.charAt(0).toUpperCase()}
                    </div>
                  )}

                  <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                    {!item.isAvailable ? (
                      <Badge variant="danger">Unavailable</Badge>
                    ) : isOut ? (
                      <Badge variant="danger">Sold Out</Badge>
                    ) : isLowStock ? (
                      <Badge variant="warning">Low · {item.stockQuantity}</Badge>
                    ) : null}
                    {item.isFeatured && <Badge variant="neutral">Featured</Badge>}
                  </div>
                </div>

                <div className="p-3.5 flex-1 flex flex-col gap-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="inline-flex items-center justify-center w-3.5 h-3.5 rounded-[3px] border border-current shrink-0"
                          title={dietMeta.label}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${dietMeta.dotColorClass.split(' ')[0]}`}
                          />
                        </span>
                        <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100 truncate">
                          {item.name}
                        </h3>
                      </div>
                      <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-0.5">
                        {categoryNameMap.get(item.categoryId) ?? 'Uncategorized'}
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-stone-900 dark:text-stone-100 shrink-0 tabular-nums">
                      {formatPaiseInr(item.basePricePaise)}
                    </span>
                  </div>

                  {item.description && (
                    <p className="text-xs text-stone-500 dark:text-stone-400 line-clamp-2">
                      {item.description}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-stone-500 dark:text-stone-400">
                    {item.prepTimeMinutes !== null && (
                      <span className="inline-flex items-center gap-1 bg-stone-100 dark:bg-stone-800 px-2 py-0.5 rounded-md">
                        <HugeiconsIcon icon={Clock01Icon} className="w-3 h-3" />
                        {item.prepTimeMinutes}m
                      </span>
                    )}
                    {item.modifierGroups.length > 0 && (
                      <span className="bg-stone-100 dark:bg-stone-800 px-2 py-0.5 rounded-md">
                        {item.modifierGroups.length} modifier group
                        {item.modifierGroups.length > 1 ? 's' : ''}
                      </span>
                    )}
                    {item.recipeIngredients.length > 0 && (
                      <span className="bg-stone-100 dark:bg-stone-800 px-2 py-0.5 rounded-md">
                        {item.recipeIngredients.length} recipe link
                        {item.recipeIngredients.length > 1 ? 's' : ''}
                      </span>
                    )}
                  </div>

                  <div className="mt-auto pt-2.5 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between gap-2">
                    <label className="inline-flex items-center gap-2 text-xs text-stone-600 dark:text-stone-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.isAvailable}
                        onChange={(e) =>
                          toggleAvailabilityMutation.mutate({
                            itemId: item.id,
                            isAvailable: e.target.checked,
                          })
                        }
                        aria-label={`Toggle availability for ${item.name}`}
                        className="rounded border-stone-300"
                      />
                      <span>{item.isAvailable ? 'Available' : 'Sold out'}</span>
                    </label>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditItemModal(item)}
                        aria-label={`Edit ${item.name}`}
                        className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 hover:bg-stone-100 dark:text-stone-400 dark:hover:text-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
                      >
                        <HugeiconsIcon icon={Edit01Icon} className="w-4 h-4" strokeWidth={1.5} />
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeletingItem(item)}
                        aria-label={`Delete ${item.name}`}
                        className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                      >
                        <HugeiconsIcon icon={Delete01Icon} className="w-4 h-4" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Category Manager Modal */}
      {isCategoryModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/50 dark:bg-black/75 backdrop-blur-sm">
            <div className="w-full max-w-lg bg-white/95 dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                  Menu Categories
                </h3>
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(false)}
                  aria-label="Close categories dialog"
                  className="p-1 rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
                >
                  <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" />
                </button>
              </div>

              {categoryError && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                  {categoryError}
                </div>
              )}

              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newCategoryName.trim()) {
                    setCategoryError('Category name is required.');
                    return;
                  }
                  createCategoryMutation.mutate();
                }}
              >
                <div className="flex gap-2">
                  <input
                    type="text"
                    placeholder="New category name (e.g. Signature Bowls)"
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                  />
                  <MotionButton
                    type="submit"
                    variant="primary"
                    size="sm"
                    isLoading={createCategoryMutation.isPending}
                  >
                    Add
                  </MotionButton>
                </div>
                <input
                  type="text"
                  placeholder="Optional description"
                  value={newCategoryDesc}
                  onChange={(e) => setNewCategoryDesc(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                />
              </form>

              <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                {categories.length === 0 ? (
                  <p className="text-xs text-stone-400 text-center py-6">
                    No categories added yet.
                  </p>
                ) : (
                  categories.map((cat, idx) => (
                    <div
                      key={cat.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-stone-200 dark:border-stone-800 px-3 py-2 bg-stone-50/70 dark:bg-stone-800/40"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <div className="flex flex-col">
                          <button
                            type="button"
                            disabled={idx === 0 || reorderCategoryMutation.isPending}
                            onClick={() => handleMoveCategory(idx, -1)}
                            aria-label={`Move ${cat.name} up`}
                            className="p-0.5 text-stone-400 hover:text-stone-800 disabled:opacity-30 cursor-pointer"
                          >
                            <HugeiconsIcon icon={ArrowUp01Icon} className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={
                              idx === categories.length - 1 || reorderCategoryMutation.isPending
                            }
                            onClick={() => handleMoveCategory(idx, 1)}
                            aria-label={`Move ${cat.name} down`}
                            className="p-0.5 text-stone-400 hover:text-stone-800 disabled:opacity-30 cursor-pointer"
                          >
                            <HugeiconsIcon icon={ArrowDown01Icon} className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-stone-900 dark:text-stone-100 truncate">
                            {cat.name}
                          </p>
                          <p className="text-[11px] text-stone-400">
                            {cat.itemCount ?? 0} dish{(cat.itemCount ?? 0) === 1 ? '' : 'es'}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <label className="inline-flex items-center gap-1.5 text-[11px] text-stone-500 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={cat.isActive}
                            onChange={(e) =>
                              toggleCategoryActiveMutation.mutate({
                                categoryId: cat.id,
                                isActive: e.target.checked,
                              })
                            }
                            className="rounded border-stone-300"
                          />
                          <span>Active</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => deleteCategoryMutation.mutate(cat.id)}
                          aria-label={`Delete ${cat.name}`}
                          className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                        >
                          <HugeiconsIcon icon={Delete01Icon} className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Create / Edit Dish Modal */}
      {isItemModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/50 dark:bg-black/75 backdrop-blur-sm">
            <div className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-white/95 dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xl overflow-hidden">
              <div className="px-6 py-4 border-b border-stone-100 dark:border-stone-800 flex items-center justify-between">
                <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                  {editingItem ? `Edit ${editingItem.name}` : 'Add New Dish'}
                </h3>
                <button
                  type="button"
                  onClick={closeItemModal}
                  aria-label="Close dish dialog"
                  className="p-1 rounded-lg text-stone-400 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
                >
                  <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleItemSubmit} className="flex-1 overflow-y-auto p-6 space-y-4">
                {itemFormError && (
                  <div className="flex items-start gap-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                    <HugeiconsIcon icon={Alert01Icon} className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{itemFormError}</span>
                  </div>
                )}

                {/* Media Upload & Preview */}
                <div className="flex items-center gap-4">
                  <div className="w-16 h-16 rounded-xl bg-stone-100 dark:bg-stone-800 border border-stone-200 dark:border-stone-700 flex items-center justify-center overflow-hidden shrink-0">
                    {dishImageUrl ? (
                      <img
                        src={dishImageUrl}
                        alt="Dish preview"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <HugeiconsIcon icon={Image01Icon} className="w-6 h-6 text-stone-400" />
                    )}
                  </div>
                  <div className="flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 dark:border-stone-700 text-xs font-medium text-stone-700 dark:text-stone-200 hover:bg-stone-50 dark:hover:bg-stone-800 cursor-pointer">
                        <HugeiconsIcon icon={Upload01Icon} className="w-3.5 h-3.5" />
                        <span>{isUploadingImage ? 'Uploading...' : 'Upload Dish Photo'}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          className="hidden"
                          disabled={isUploadingImage}
                          onChange={handleImageFileSelected}
                        />
                      </label>
                      {dishImageUrl && (
                        <button
                          type="button"
                          onClick={() => setDishImageUrl('')}
                          className="text-xs text-rose-600 hover:underline cursor-pointer"
                        >
                          Remove image
                        </button>
                      )}
                    </div>
                    {uploadError && <p className="text-xs text-rose-600">{uploadError}</p>}
                    <p className="text-[11px] text-stone-400">
                      JPG, PNG, WebP, or GIF up to 5 MB · Automatically stripped of EXIF &amp; saved
                      as WebP.
                    </p>
                  </div>
                </div>

                {/* Core Dish Fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Dish Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={dishName}
                      onChange={(e) => setDishName(e.target.value)}
                      placeholder="e.g. Paneer Makhani"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Category *
                    </label>
                    <select
                      value={dishCategoryId || categories[0]?.id || ''}
                      onChange={(e) => setDishCategoryId(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                    >
                      {categories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Base Price (₹) *
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      required
                      value={dishBasePriceRupees}
                      onChange={(e) => setDishBasePriceRupees(e.target.value)}
                      placeholder="320"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Dietary Type
                    </label>
                    <select
                      value={dishDietaryType}
                      onChange={(e) => setDishDietaryType(e.target.value as DietaryType)}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                    >
                      {DIETARY_TYPES.map((t) => (
                        <option key={t} value={t}>
                          {DIETARY_TYPE_METADATA[t].label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Prep Time (mins)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="240"
                      value={dishPrepTime}
                      onChange={(e) => setDishPrepTime(e.target.value)}
                      placeholder="15"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Loyalty Points
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={dishLoyaltyPoints}
                      onChange={(e) => setDishLoyaltyPoints(e.target.value)}
                      placeholder="10"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Description
                  </label>
                  <textarea
                    rows={2}
                    value={dishDescription}
                    onChange={(e) => setDishDescription(e.target.value)}
                    placeholder="Rich tomato butter sauce finished with kasuri methi..."
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Tags (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={dishTagsText}
                    onChange={(e) => setDishTagsText(e.target.value)}
                    placeholder="bestseller, chef-special, spicy"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                  />
                </div>

                {/* Modifier Groups (Sizes & Paid Add-ons) */}
                <div className="rounded-xl border border-stone-200 dark:border-stone-800 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                        Modifiers (Sizes &amp; Add-ons)
                      </p>
                      <p className="text-[11px] text-stone-500 dark:text-stone-400">
                        Configure single-select portion sizes or multi-select paid extras.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <MotionButton variant="secondary" size="sm" onClick={addPresetSizeGroup}>
                        + Portion Sizes
                      </MotionButton>
                      <MotionButton variant="secondary" size="sm" onClick={addPresetAddonsGroup}>
                        + Add-ons
                      </MotionButton>
                    </div>
                  </div>

                  {dishModifierGroups.map((group, gIdx) => (
                    <div
                      key={gIdx}
                      className="rounded-xl border border-stone-200 dark:border-stone-700 p-3 space-y-2.5 bg-stone-50/70 dark:bg-stone-800/40"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={group.name}
                          onChange={(e) =>
                            setDishModifierGroups((prev) =>
                              prev.map((row, idx) =>
                                idx === gIdx ? { ...row, name: e.target.value } : row,
                              ),
                            )
                          }
                          placeholder="Group Name (e.g. Portion Size)"
                          className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                        />
                        <select
                          value={group.selectionType}
                          onChange={(e) =>
                            setDishModifierGroups((prev) =>
                              prev.map((row, idx) =>
                                idx === gIdx
                                  ? {
                                      ...row,
                                      selectionType: e.target.value as ModifierSelectionType,
                                      maxSelect: e.target.value === 'single' ? '1' : row.maxSelect,
                                    }
                                  : row,
                              ),
                            )
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                        >
                          <option value="single">Single Choice</option>
                          <option value="multiple">Multiple Choice</option>
                        </select>
                        <label className="inline-flex items-center gap-1 text-[11px] text-stone-600 dark:text-stone-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={group.isRequired}
                            onChange={(e) =>
                              setDishModifierGroups((prev) =>
                                prev.map((row, idx) =>
                                  idx === gIdx
                                    ? {
                                        ...row,
                                        isRequired: e.target.checked,
                                        minSelect: e.target.checked ? '1' : '0',
                                      }
                                    : row,
                                ),
                              )
                            }
                          />
                          Required
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setDishModifierGroups((prev) => prev.filter((_, idx) => idx !== gIdx))
                          }
                          className="text-xs text-rose-600 hover:underline cursor-pointer"
                        >
                          Remove Group
                        </button>
                      </div>

                      <div className="space-y-1.5">
                        {group.options.map((opt, oIdx) => (
                          <div key={oIdx} className="flex items-center gap-2">
                            <input
                              type="text"
                              value={opt.name}
                              onChange={(e) =>
                                setDishModifierGroups((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === gIdx
                                      ? {
                                          ...row,
                                          options: row.options.map((o, i) =>
                                            i === oIdx ? { ...o, name: e.target.value } : o,
                                          ),
                                        }
                                      : row,
                                  ),
                                )
                              }
                              placeholder="Option label (e.g. Full / Extra Cheese)"
                              className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                            />
                            <input
                              type="number"
                              step="0.01"
                              value={opt.priceDeltaRupees}
                              onChange={(e) =>
                                setDishModifierGroups((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === gIdx
                                      ? {
                                          ...row,
                                          options: row.options.map((o, i) =>
                                            i === oIdx
                                              ? { ...o, priceDeltaRupees: e.target.value }
                                              : o,
                                          ),
                                        }
                                      : row,
                                  ),
                                )
                              }
                              placeholder="+ ₹"
                              className="w-24 px-2.5 py-1.5 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                setDishModifierGroups((prev) =>
                                  prev.map((row, rIdx) =>
                                    rIdx === gIdx
                                      ? {
                                          ...row,
                                          options: row.options.filter((_, i) => i !== oIdx),
                                        }
                                      : row,
                                  ),
                                )
                              }
                              aria-label="Remove modifier option"
                              className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                            >
                              <HugeiconsIcon icon={Delete01Icon} className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() =>
                            setDishModifierGroups((prev) =>
                              prev.map((row, rIdx) =>
                                rIdx === gIdx
                                  ? {
                                      ...row,
                                      options: [
                                        ...row.options,
                                        {
                                          name: '',
                                          priceDeltaRupees: '0',
                                          isDefault: false,
                                          isAvailable: true,
                                          maxQty: '1',
                                        },
                                      ],
                                    }
                                  : row,
                              ),
                            )
                          }
                          className="text-[11px] font-medium text-stone-600 dark:text-stone-300 hover:text-stone-900 cursor-pointer"
                        >
                          + Add option
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Recipe Ingredients Linker */}
                <div className="rounded-xl border border-stone-200 dark:border-stone-800 p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                        Recipe Ingredients
                      </p>
                      <p className="text-[11px] text-stone-500 dark:text-stone-400">
                        Link raw inventory items deducted automatically per dish serving.
                      </p>
                    </div>
                    <MotionButton
                      variant="secondary"
                      size="sm"
                      disabled={inventoryItems.length === 0}
                      onClick={() => {
                        const firstUnused = inventoryItems.find(
                          (inv) => !dishRecipeIngredients.some((r) => r.inventoryItemId === inv.id),
                        );
                        if (!firstUnused) return;
                        setDishRecipeIngredients((prev) => [
                          ...prev,
                          { inventoryItemId: firstUnused.id, quantityRequired: '0.25' },
                        ]);
                      }}
                    >
                      + Link Ingredient
                    </MotionButton>
                  </div>

                  {dishRecipeIngredients.map((row, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <select
                        value={row.inventoryItemId}
                        onChange={(e) =>
                          setDishRecipeIngredients((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, inventoryItemId: e.target.value } : item,
                            ),
                          )
                        }
                        className="flex-1 px-2.5 py-1.5 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                      >
                        {inventoryItems.map((inv) => (
                          <option key={inv.id} value={inv.id}>
                            {inv.name} ({inv.unit})
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.001"
                        min="0.001"
                        value={row.quantityRequired}
                        onChange={(e) =>
                          setDishRecipeIngredients((prev) =>
                            prev.map((item, i) =>
                              i === idx ? { ...item, quantityRequired: e.target.value } : item,
                            ),
                          )
                        }
                        className="w-28 px-2.5 py-1.5 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setDishRecipeIngredients((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="p-1 text-stone-400 hover:text-rose-600 cursor-pointer"
                      >
                        <HugeiconsIcon icon={Delete01Icon} className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>

                {/* Stock & Visibility Toggles */}
                <div className="rounded-xl border border-stone-200 dark:border-stone-800 p-3.5 space-y-3">
                  <label className="flex items-center justify-between text-xs text-stone-800 dark:text-stone-200 cursor-pointer">
                    <span>
                      <strong>Track direct portion stock</strong> (daily dish cap alongside recipes)
                    </span>
                    <input
                      type="checkbox"
                      checked={dishTrackStock}
                      onChange={(e) => setDishTrackStock(e.target.checked)}
                      className="rounded border-stone-300"
                    />
                  </label>
                  {dishTrackStock && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-stone-500 mb-1">
                          Portion Stock
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={dishStockQty}
                          onChange={(e) => setDishStockQty(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-stone-500 mb-1">
                          Low Stock Alert At
                        </label>
                        <input
                          type="number"
                          min="0"
                          value={dishLowThreshold}
                          onChange={(e) => setDishLowThreshold(e.target.value)}
                          className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-6 pt-1">
                    <label className="inline-flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={dishIsAvailable}
                        onChange={(e) => setDishIsAvailable(e.target.checked)}
                      />
                      <span>Available for ordering</span>
                    </label>
                    <label className="inline-flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={dishIsFeatured}
                        onChange={(e) => setDishIsFeatured(e.target.checked)}
                      />
                      <span>Featured / Chef&apos;s Special</span>
                    </label>
                  </div>
                </div>

                <div className="pt-3 flex items-center justify-end gap-2 border-t border-stone-100 dark:border-stone-800">
                  <MotionButton variant="ghost" size="sm" onClick={closeItemModal}>
                    Cancel
                  </MotionButton>
                  <MotionButton
                    type="submit"
                    variant="primary"
                    size="sm"
                    isLoading={createItemMutation.isPending || updateItemMutation.isPending}
                  >
                    {editingItem ? 'Save Dish Changes' : 'Create Dish'}
                  </MotionButton>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* Delete Confirmation Modal */}
      {deletingItem &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/50 dark:bg-black/75 backdrop-blur-sm">
            <div className="w-full max-w-sm bg-white/95 dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xl p-6 space-y-4">
              <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                Remove {deletingItem.name}?
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
                This hides the dish from diner menus while keeping historical orders intact.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2">
                <MotionButton variant="ghost" size="sm" onClick={() => setDeletingItem(null)}>
                  Cancel
                </MotionButton>
                <MotionButton
                  variant="danger"
                  size="sm"
                  isLoading={deleteItemMutation.isPending}
                  onClick={() => deleteItemMutation.mutate(deletingItem.id)}
                >
                  Remove Dish
                </MotionButton>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
