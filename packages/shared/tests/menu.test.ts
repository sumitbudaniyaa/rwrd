import { describe, it, expect } from 'vitest';
import {
  rupeesToPaise,
  paiseToRupees,
  formatPaiseInr,
  isSafeMenuMediaUrl,
  CreateCategorySchema,
  CreateMenuItemSchema,
  ModifierGroupInputSchema,
  CreateInventoryItemSchema,
  AdjustInventoryStockSchema,
} from '../src/schemas/menu.js';

describe('Menu, Modifiers & Inventory Shared Schemas (M8-T04)', () => {
  it('converts rupees <-> paise and formats INR cleanly', () => {
    expect(rupeesToPaise(199.5)).toBe(19950);
    expect(rupeesToPaise(250)).toBe(25000);
    expect(paiseToRupees(19950)).toBe(199.5);
    expect(formatPaiseInr(19900)).toBe('₹199');
    expect(formatPaiseInr(19950)).toBe('₹199.50');
  });

  it('validates safe media URLs including canonical API media paths and rejects unsafe protocols', () => {
    expect(
      isSafeMenuMediaUrl(
        '/api/v1/public/media/11111111-1111-1111-1111-111111111111/butter-chicken.webp',
      ),
    ).toBe(true);
    expect(isSafeMenuMediaUrl('https://cdn.glup.in/menu/paneer.webp')).toBe(true);
    expect(isSafeMenuMediaUrl('data:image/svg+xml;base64,PHN2Zz4=')).toBe(false);
    expect(isSafeMenuMediaUrl('javascript:alert(1)')).toBe(false);
  });

  it('enforces modifier group min/max constraints and prevents negative total item pricing', () => {
    const validGroup = ModifierGroupInputSchema.safeParse({
      name: 'Portion Size',
      selectionType: 'single',
      isRequired: true,
      minSelect: 1,
      maxSelect: 1,
      options: [
        { name: 'Half', priceDeltaPaise: 0 },
        { name: 'Full', priceDeltaPaise: 12000 },
      ],
    });
    expect(validGroup.success).toBe(true);

    const invalidSingle = ModifierGroupInputSchema.safeParse({
      name: 'Invalid Single',
      selectionType: 'single',
      isRequired: true,
      minSelect: 1,
      maxSelect: 2,
      options: [{ name: 'Half', priceDeltaPaise: 0 }],
    });
    expect(invalidSingle.success).toBe(false);

    const negativePriceResult = CreateMenuItemSchema.safeParse({
      categoryId: '11111111-1111-1111-1111-111111111111',
      name: 'Dal Tadka',
      basePricePaise: 10000,
      modifierGroups: [
        {
          name: 'Size',
          selectionType: 'single',
          isRequired: true,
          minSelect: 1,
          maxSelect: 1,
          options: [{ name: 'Mini', priceDeltaPaise: -15000 }],
        },
      ],
    });
    expect(negativePriceResult.success).toBe(false);
  });

  it('rejects duplicate recipe ingredients and validates inventory stock adjustments', () => {
    const duplicateRecipe = CreateMenuItemSchema.safeParse({
      categoryId: '11111111-1111-1111-1111-111111111111',
      name: 'Butter Naan',
      basePricePaise: 6500,
      recipeIngredients: [
        { inventoryItemId: '22222222-2222-2222-2222-222222222222', quantityRequired: 100 },
        { inventoryItemId: '22222222-2222-2222-2222-222222222222', quantityRequired: 50 },
      ],
    });
    expect(duplicateRecipe.success).toBe(false);

    expect(CreateCategorySchema.safeParse({ name: 'Breads' }).success).toBe(true);
    expect(
      CreateInventoryItemSchema.safeParse({
        name: 'Paneer Block',
        unit: 'kg',
        currentStock: 12.5,
        lowStockThreshold: 2,
        costPerUnitPaise: 32000,
      }).success,
    ).toBe(true);
    expect(AdjustInventoryStockSchema.safeParse({ delta: 0, reason: 'restock' }).success).toBe(
      false,
    );
    expect(
      AdjustInventoryStockSchema.safeParse({
        delta: 5.5,
        reason: 'restock',
        note: 'Morning delivery',
      }).success,
    ).toBe(true);
  });
});
