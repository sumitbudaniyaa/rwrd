import { z } from 'zod';
import { isSafeMediaUrl } from './restaurant.js';

export const DIETARY_TYPES = ['veg', 'non_veg', 'egg', 'vegan'] as const;
export const DietaryTypeSchema = z.enum(DIETARY_TYPES);
export type DietaryType = z.infer<typeof DietaryTypeSchema>;

export const DIETARY_TYPE_METADATA: Record<
  DietaryType,
  {
    label: string;
    shortLabel: string;
    dotColorClass: string;
  }
> = {
  veg: {
    label: 'Vegetarian',
    shortLabel: 'Veg',
    dotColorClass: 'bg-emerald-600 border-emerald-600 text-emerald-600',
  },
  non_veg: {
    label: 'Non-Vegetarian',
    shortLabel: 'Non-Veg',
    dotColorClass: 'bg-rose-600 border-rose-600 text-rose-600',
  },
  egg: {
    label: 'Contains Egg',
    shortLabel: 'Egg',
    dotColorClass: 'bg-amber-500 border-amber-500 text-amber-600',
  },
  vegan: {
    label: 'Vegan',
    shortLabel: 'Vegan',
    dotColorClass: 'bg-teal-600 border-teal-600 text-teal-600',
  },
};

export const MODIFIER_SELECTION_TYPES = ['single', 'multiple'] as const;
export const ModifierSelectionTypeSchema = z.enum(MODIFIER_SELECTION_TYPES);
export type ModifierSelectionType = z.infer<typeof ModifierSelectionTypeSchema>;

export const INVENTORY_UNITS = ['g', 'kg', 'ml', 'l', 'pcs', 'portion'] as const;
export const InventoryUnitSchema = z.enum(INVENTORY_UNITS);
export type InventoryUnit = z.infer<typeof InventoryUnitSchema>;

export const INVENTORY_ADJUSTMENT_REASONS = ['restock', 'usage', 'waste', 'audit'] as const;
export const InventoryAdjustmentReasonSchema = z.enum(INVENTORY_ADJUSTMENT_REASONS);
export type InventoryAdjustmentReason = z.infer<typeof InventoryAdjustmentReasonSchema>;

/**
 * Converts a rupee value (with optional paise decimals, max 2 decimal places) to integer paise.
 */
export function rupeesToPaise(rupees: number): number {
  if (!Number.isFinite(rupees) || rupees < 0) {
    return 0;
  }
  return Math.round(rupees * 100);
}

/**
 * Converts integer paise back into rupee float (rounded to 2 decimals).
 */
export function paiseToRupees(paise: number): number {
  if (!Number.isFinite(paise)) {
    return 0;
  }
  return Number((paise / 100).toFixed(2));
}

/**
 * Formats an integer paise amount as clean Indian Rupee string (e.g. "₹199" or "₹199.50").
 */
export function formatPaiseInr(paise: number): string {
  const safe = Number.isFinite(paise) ? paise : 0;
  const rupees = safe / 100;
  const formatted = Number.isInteger(rupees)
    ? rupees.toLocaleString('en-IN')
    : rupees.toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
  return `₹${formatted}`;
}

const SAFE_RELATIVE_MEDIA_PATH_REGEX =
  /^\/api\/v1\/public\/media\/[0-9a-f-]{36}\/[a-zA-Z0-9._-]+$/i;

/**
 * Validates that a menu media URL is either a safe external URL / base64 raster image
 * or a canonical restaurant-scoped API media path (`/api/v1/public/media/:restaurantId/:file`).
 */
export function isSafeMenuMediaUrl(rawUrl: string): boolean {
  if (SAFE_RELATIVE_MEDIA_PATH_REGEX.test(rawUrl)) {
    return true;
  }
  return isSafeMediaUrl(rawUrl);
}

export const MenuMediaUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(
    isSafeMenuMediaUrl,
    'Image URL must be http(s), a valid raster data URI, or a /api/v1/public/media asset path',
  );

export const CreateCategorySchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(100),
  description: z.string().trim().max(400).nullable().optional(),
  imageUrl: MenuMediaUrlSchema.nullable().optional(),
  sortOrder: z.number().int().min(0).max(10000).default(0),
  isActive: z.boolean().default(true),
});
export type CreateCategoryInput = z.infer<typeof CreateCategorySchema>;

export const UpdateCategorySchema = CreateCategorySchema.partial();
export type UpdateCategoryInput = z.infer<typeof UpdateCategorySchema>;

export const ReorderCategoriesSchema = z.object({
  orderedIds: z.array(z.string().guid('Category ID must be a valid UUID')).min(1),
});
export type ReorderCategoriesInput = z.infer<typeof ReorderCategoriesSchema>;

export interface CategoryDTO {
  id: string;
  restaurantId: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  sortOrder: number;
  isActive: boolean;
  itemCount?: number;
  createdAt: string;
  updatedAt: string;
}

export const ModifierOptionInputSchema = z.object({
  id: z.string().guid().optional(),
  name: z.string().trim().min(1, 'Option name is required').max(100),
  priceDeltaPaise: z.number().int().min(-10_000_000).max(10_000_000).default(0),
  maxQty: z.number().int().min(1).max(20).default(1),
  isDefault: z.boolean().default(false),
  isAvailable: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(1000).default(0),
});
export type ModifierOptionInput = z.infer<typeof ModifierOptionInputSchema>;

export const ModifierGroupInputSchema = z
  .object({
    id: z.string().guid().optional(),
    name: z.string().trim().min(1, 'Group name is required').max(100),
    selectionType: ModifierSelectionTypeSchema.default('single'),
    isRequired: z.boolean().default(false),
    minSelect: z.number().int().min(0).max(20).default(0),
    maxSelect: z.number().int().min(1).max(20).default(1),
    sortOrder: z.number().int().min(0).max(1000).default(0),
    options: z
      .array(ModifierOptionInputSchema)
      .min(1, 'At least one modifier option is required')
      .max(40),
  })
  .superRefine((group, ctx) => {
    if (group.maxSelect < group.minSelect) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['maxSelect'],
        message: 'maxSelect cannot be less than minSelect',
      });
    }
    if (group.selectionType === 'single' && group.maxSelect > 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['maxSelect'],
        message: 'Single-select modifier group cannot have maxSelect greater than 1',
      });
    }
    if (group.isRequired && group.minSelect < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['minSelect'],
        message: 'Required modifier group must require minSelect >= 1',
      });
    }
  });
export type ModifierGroupInput = z.infer<typeof ModifierGroupInputSchema>;

export const RecipeIngredientInputSchema = z.object({
  inventoryItemId: z.string().guid('Inventory item ID must be a valid UUID'),
  quantityRequired: z.number().positive('Quantity required must be positive').max(1_000_000),
});
export type RecipeIngredientInput = z.infer<typeof RecipeIngredientInputSchema>;

function validateModifierPricesAndRecipes(
  data: {
    basePricePaise?: number | undefined;
    modifierGroups?: ModifierGroupInput[] | undefined;
    recipeIngredients?: RecipeIngredientInput[] | undefined;
  },
  ctx: z.RefinementCtx,
): void {
  if (typeof data.basePricePaise === 'number' && data.modifierGroups) {
    data.modifierGroups.forEach((group, gIdx) => {
      group.options.forEach((opt, oIdx) => {
        if (data.basePricePaise! + opt.priceDeltaPaise < 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['modifierGroups', gIdx, 'options', oIdx, 'priceDeltaPaise'],
            message: 'Modifier price adjustment cannot produce a negative item price',
          });
        }
      });
    });
  }

  if (data.recipeIngredients) {
    const seen = new Set<string>();
    data.recipeIngredients.forEach((ing, idx) => {
      if (seen.has(ing.inventoryItemId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['recipeIngredients', idx, 'inventoryItemId'],
          message: 'Duplicate ingredient in recipe',
        });
      }
      seen.add(ing.inventoryItemId);
    });
  }
}

export const CreateMenuItemSchema = z
  .object({
    categoryId: z.string().guid('Category ID must be a valid UUID'),
    name: z.string().trim().min(1, 'Dish name is required').max(120),
    description: z.string().trim().max(1000).nullable().optional(),
    imageUrl: MenuMediaUrlSchema.nullable().optional(),
    basePricePaise: z.number().int().min(0).max(100_000_000),
    dietaryType: DietaryTypeSchema.default('veg'),
    tags: z.array(z.string().trim().min(1).max(32)).max(12).default([]),
    prepTimeMinutes: z.number().int().min(0).max(240).nullable().optional(),
    loyaltyPoints: z.number().int().min(0).max(100_000).default(0),
    trackStock: z.boolean().default(false),
    stockQuantity: z.number().int().min(0).max(1_000_000).nullable().optional(),
    lowStockThreshold: z.number().int().min(0).max(100_000).default(5),
    isAvailable: z.boolean().default(true),
    isFeatured: z.boolean().default(false),
    sortOrder: z.number().int().min(0).max(10_000).default(0),
    modifierGroups: z.array(ModifierGroupInputSchema).max(20).default([]),
    recipeIngredients: z.array(RecipeIngredientInputSchema).max(50).default([]),
  })
  .superRefine((data, ctx) => {
    validateModifierPricesAndRecipes(data, ctx);
  });
export type CreateMenuItemInput = z.infer<typeof CreateMenuItemSchema>;

export const UpdateMenuItemSchema = z
  .object({
    categoryId: z.string().guid('Category ID must be a valid UUID').optional(),
    name: z.string().trim().min(1).max(120).optional(),
    description: z.string().trim().max(1000).nullable().optional(),
    imageUrl: MenuMediaUrlSchema.nullable().optional(),
    basePricePaise: z.number().int().min(0).max(100_000_000).optional(),
    dietaryType: DietaryTypeSchema.optional(),
    tags: z.array(z.string().trim().min(1).max(32)).max(12).optional(),
    prepTimeMinutes: z.number().int().min(0).max(240).nullable().optional(),
    loyaltyPoints: z.number().int().min(0).max(100_000).optional(),
    trackStock: z.boolean().optional(),
    stockQuantity: z.number().int().min(0).max(1_000_000).nullable().optional(),
    lowStockThreshold: z.number().int().min(0).max(100_000).optional(),
    isAvailable: z.boolean().optional(),
    isFeatured: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
    modifierGroups: z.array(ModifierGroupInputSchema).max(20).optional(),
    recipeIngredients: z.array(RecipeIngredientInputSchema).max(50).optional(),
  })
  .superRefine((data, ctx) => {
    validateModifierPricesAndRecipes(data, ctx);
  });
export type UpdateMenuItemInput = z.infer<typeof UpdateMenuItemSchema>;

export const ToggleMenuItemAvailabilitySchema = z.object({
  isAvailable: z.boolean(),
});
export type ToggleMenuItemAvailabilityInput = z.infer<typeof ToggleMenuItemAvailabilitySchema>;

export interface ModifierOptionDTO {
  id: string;
  modifierGroupId: string;
  name: string;
  priceDeltaPaise: number;
  maxQty: number;
  isDefault: boolean;
  isAvailable: boolean;
  sortOrder: number;
}

export interface ModifierGroupDTO {
  id: string;
  menuItemId: string;
  name: string;
  selectionType: ModifierSelectionType;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
  sortOrder: number;
  options: ModifierOptionDTO[];
}

export interface RecipeIngredientDTO {
  id: string;
  menuItemId: string;
  inventoryItemId: string;
  inventoryItemName: string;
  inventoryUnit: InventoryUnit;
  quantityRequired: number;
  currentStock: number;
}

export interface MenuItemDTO {
  id: string;
  restaurantId: string;
  categoryId: string;
  name: string;
  description: string | null;
  imageUrl: string | null;
  basePricePaise: number;
  dietaryType: DietaryType;
  tags: string[];
  prepTimeMinutes: number | null;
  loyaltyPoints: number;
  trackStock: boolean;
  stockQuantity: number | null;
  lowStockThreshold: number;
  isAvailable: boolean;
  isFeatured: boolean;
  sortOrder: number;
  modifierGroups: ModifierGroupDTO[];
  recipeIngredients: RecipeIngredientDTO[];
  createdAt: string;
  updatedAt: string;
}

export const CreateInventoryItemSchema = z.object({
  name: z.string().trim().min(1, 'Ingredient name is required').max(120),
  sku: z.string().trim().max(64).nullable().optional(),
  unit: InventoryUnitSchema.default('g'),
  currentStock: z.number().min(0, 'Stock cannot be negative').max(10_000_000).default(0),
  lowStockThreshold: z.number().min(0).max(10_000_000).default(5),
  costPerUnitPaise: z.number().int().min(0).max(100_000_000).nullable().optional(),
  isActive: z.boolean().default(true),
});
export type CreateInventoryItemInput = z.infer<typeof CreateInventoryItemSchema>;

export const UpdateInventoryItemSchema = CreateInventoryItemSchema.partial();
export type UpdateInventoryItemInput = z.infer<typeof UpdateInventoryItemSchema>;

export const AdjustInventoryStockSchema = z.object({
  delta: z
    .number()
    .refine((v) => Number.isFinite(v) && v !== 0, 'Adjustment delta must be non-zero'),
  reason: InventoryAdjustmentReasonSchema.default('restock'),
  note: z.string().trim().max(250).optional(),
});
export type AdjustInventoryStockInput = z.infer<typeof AdjustInventoryStockSchema>;

export interface InventoryItemDTO {
  id: string;
  restaurantId: string;
  name: string;
  sku: string | null;
  unit: InventoryUnit;
  currentStock: number;
  lowStockThreshold: number;
  costPerUnitPaise: number | null;
  isActive: boolean;
  isLowStock: boolean;
  createdAt: string;
  updatedAt: string;
}
