import { describe, it, expect, vi, beforeEach } from 'vitest';
import request from 'supertest';
import sharp from 'sharp';
import { createApp } from '../src/app.js';
import { authService } from '../src/services/authService.js';
import { auditService } from '../src/services/auditService.js';
import { entitlementService } from '../src/services/entitlementService.js';
import { menuRepository } from '../src/repositories/menuRepository.js';
import { inventoryRepository } from '../src/repositories/inventoryRepository.js';
import { ConflictError, ModuleNotIncludedError, NotFoundError } from '../src/errors/appError.js';
import type { CategoryDTO, InventoryItemDTO, MenuItemDTO } from '@tiptable/shared';

describe('M8-T04 Menu, Modifier Catalog, Inventory & Media Upload APIs', () => {
  const app = createApp();
  const restaurantId = '11111111-1111-1111-1111-111111111111';
  const otherRestaurantId = '22222222-2222-2222-2222-222222222222';
  const adminUserId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const managerUserId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const waiterUserId = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
  const categoryId = '33333333-3333-3333-3333-333333333333';
  const category2Id = '44444444-4444-4444-4444-444444444444';
  const itemId = '55555555-5555-5555-5555-555555555555';
  const inventoryId = '66666666-6666-6666-6666-666666666666';

  const adminToken = authService.generateAccessToken({
    sub: adminUserId,
    role: 'admin',
    realm: 'admin',
    restaurantId,
    hasActivePlan: true,
  });

  const managerToken = authService.generateAccessToken({
    sub: managerUserId,
    role: 'manager',
    realm: 'admin',
    restaurantId,
    hasActivePlan: true,
  });

  const waiterToken = authService.generateAccessToken({
    sub: waiterUserId,
    role: 'waiter',
    realm: 'admin',
    restaurantId,
    hasActivePlan: true,
  });

  const nowIso = '2026-12-02T09:00:00.000Z';

  const sampleCategory: CategoryDTO = {
    id: categoryId,
    restaurantId,
    name: 'Signature Mains',
    description: 'Slow-cooked house favorites',
    imageUrl: null,
    sortOrder: 0,
    isActive: true,
    itemCount: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const sampleInventoryItem: InventoryItemDTO = {
    id: inventoryId,
    restaurantId,
    name: 'Malai Paneer',
    sku: 'ING-PAN-01',
    unit: 'kg',
    currentStock: 8.5,
    lowStockThreshold: 2,
    costPerUnitPaise: 34000,
    isActive: true,
    isLowStock: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const sampleMenuItem: MenuItemDTO = {
    id: itemId,
    restaurantId,
    categoryId,
    name: 'Paneer Makhani',
    description: 'Chargrilled cottage cheese in velvety tomato gravy',
    imageUrl: `/api/v1/public/media/${restaurantId}/00000000-0000-4000-8000-000000000001.webp`,
    basePricePaise: 32000,
    dietaryType: 'veg',
    tags: ['bestseller', 'chef-special'],
    prepTimeMinutes: 18,
    loyaltyPoints: 25,
    trackStock: true,
    stockQuantity: 15,
    lowStockThreshold: 5,
    isAvailable: true,
    isFeatured: true,
    sortOrder: 0,
    modifierGroups: [
      {
        id: '77777777-7777-7777-7777-777777777777',
        menuItemId: itemId,
        name: 'Portion Size',
        selectionType: 'single',
        isRequired: true,
        minSelect: 1,
        maxSelect: 1,
        sortOrder: 0,
        options: [
          {
            id: '88888888-8888-8888-8888-888888888881',
            modifierGroupId: '77777777-7777-7777-7777-777777777777',
            name: 'Half',
            priceDeltaPaise: 0,
            maxQty: 1,
            isDefault: true,
            isAvailable: true,
            sortOrder: 0,
          },
          {
            id: '88888888-8888-8888-8888-888888888882',
            modifierGroupId: '77777777-7777-7777-7777-777777777777',
            name: 'Full',
            priceDeltaPaise: 14000,
            maxQty: 1,
            isDefault: false,
            isAvailable: true,
            sortOrder: 1,
          },
        ],
      },
    ],
    recipeIngredients: [
      {
        id: '99999999-9999-9999-9999-999999999999',
        menuItemId: itemId,
        inventoryItemId: inventoryId,
        inventoryItemName: 'Malai Paneer',
        inventoryUnit: 'kg',
        quantityRequired: 0.25,
        currentStock: 8.5,
      },
    ],
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(entitlementService, 'assertModuleAccess').mockResolvedValue();
    vi.spyOn(auditService, 'record').mockResolvedValue({
      id: 'audit-1',
    } as never);
  });

  describe('Menu & Category Endpoints', () => {
    it('returns full catalog (categories + hydrated items) for admin and manager roles', async () => {
      vi.spyOn(menuRepository, 'findCategoriesByRestaurant').mockResolvedValueOnce([
        sampleCategory,
      ]);
      vi.spyOn(menuRepository, 'findMenuItemsByRestaurant').mockResolvedValueOnce([sampleMenuItem]);

      const res = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/menu`)
        .set('Authorization', `Bearer ${managerToken}`);

      expect(res.status).toBe(200);
      expect(res.body.categories).toHaveLength(1);
      expect(res.body.items).toHaveLength(1);
      expect(res.body.items[0].modifierGroups[0].options).toHaveLength(2);
      expect(res.body.items[0].recipeIngredients[0].inventoryItemName).toBe('Malai Paneer');
    });

    it('creates a category, reorders categories, and blocks deleting a non-empty category with 409', async () => {
      vi.spyOn(menuRepository, 'createCategory').mockResolvedValueOnce(sampleCategory);

      const createRes = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/menu/categories`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Signature Mains', sortOrder: 0, isActive: true });

      expect(createRes.status).toBe(201);
      expect(createRes.body.category.name).toBe('Signature Mains');

      vi.spyOn(menuRepository, 'reorderCategories').mockResolvedValueOnce();
      vi.spyOn(menuRepository, 'findCategoriesByRestaurant').mockResolvedValueOnce([
        { ...sampleCategory, id: category2Id, sortOrder: 0 },
        { ...sampleCategory, sortOrder: 1 },
      ]);

      const reorderRes = await request(app)
        .patch(`/api/v1/admin/restaurants/${restaurantId}/menu/categories/reorder`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ orderedIds: [category2Id, categoryId] });

      expect(reorderRes.status).toBe(200);
      expect(reorderRes.body.categories[0].id).toBe(category2Id);

      vi.spyOn(menuRepository, 'softDeleteCategory').mockRejectedValueOnce(
        new ConflictError('Reassign items first', 'CATEGORY_HAS_ITEMS'),
      );

      const deleteRes = await request(app)
        .delete(`/api/v1/admin/restaurants/${restaurantId}/menu/categories/${categoryId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(deleteRes.status).toBe(409);
      expect(deleteRes.body.code).toBe('CATEGORY_HAS_ITEMS');
    });

    it('creates a menu item with modifier groups and recipe ingredients, then toggles availability', async () => {
      vi.spyOn(menuRepository, 'createMenuItem').mockResolvedValueOnce(sampleMenuItem);

      const createRes = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/menu/items`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          categoryId,
          name: 'Paneer Makhani',
          description: 'Chargrilled cottage cheese in velvety tomato gravy',
          basePricePaise: 32000,
          dietaryType: 'veg',
          tags: ['bestseller', 'chef-special'],
          prepTimeMinutes: 18,
          loyaltyPoints: 25,
          trackStock: true,
          stockQuantity: 15,
          isFeatured: true,
          modifierGroups: [
            {
              name: 'Portion Size',
              selectionType: 'single',
              isRequired: true,
              minSelect: 1,
              maxSelect: 1,
              options: [
                { name: 'Half', priceDeltaPaise: 0, isDefault: true },
                { name: 'Full', priceDeltaPaise: 14000 },
              ],
            },
          ],
          recipeIngredients: [{ inventoryItemId: inventoryId, quantityRequired: 0.25 }],
        });

      expect(createRes.status).toBe(201);
      expect(createRes.body.item.basePricePaise).toBe(32000);
      expect(auditService.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'MENU_ITEM_CREATED',
          restaurantId,
          entityId: itemId,
        }),
      );

      vi.spyOn(menuRepository, 'findMenuItemById').mockResolvedValueOnce(sampleMenuItem);
      vi.spyOn(menuRepository, 'toggleAvailability').mockResolvedValueOnce({
        ...sampleMenuItem,
        isAvailable: false,
      });

      const toggleRes = await request(app)
        .patch(`/api/v1/admin/restaurants/${restaurantId}/menu/items/${itemId}/availability`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ isAvailable: false });

      expect(toggleRes.status).toBe(200);
      expect(toggleRes.body.item.isAvailable).toBe(false);
    });

    it('rejects malformed UUID path parameters with 400 and missing items with 404', async () => {
      const badUuidRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/menu/items/not-a-uuid`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(badUuidRes.status).toBe(400);

      vi.spyOn(menuRepository, 'findMenuItemById').mockResolvedValueOnce(null);
      const missingRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/menu/items/${itemId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(missingRes.status).toBe(404);
    });
  });

  describe('Inventory Endpoints', () => {
    it('lists inventory summary metrics and creates / adjusts stock atomically', async () => {
      const lowItem: InventoryItemDTO = {
        ...sampleInventoryItem,
        id: '66666666-6666-6666-6666-666666666667',
        name: 'Saffron Strands',
        currentStock: 0,
        lowStockThreshold: 1,
        isLowStock: true,
      };
      vi.spyOn(inventoryRepository, 'findAllByRestaurant').mockResolvedValueOnce([
        sampleInventoryItem,
        lowItem,
      ]);

      const listRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/inventory`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(listRes.status).toBe(200);
      expect(listRes.body.summary).toEqual({
        totalItems: 2,
        lowStockCount: 1,
        outOfStockCount: 1,
      });

      vi.spyOn(inventoryRepository, 'create').mockResolvedValueOnce(sampleInventoryItem);
      const createRes = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/inventory`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Malai Paneer',
          sku: 'ING-PAN-01',
          unit: 'kg',
          currentStock: 8.5,
          lowStockThreshold: 2,
          costPerUnitPaise: 34000,
        });
      expect(createRes.status).toBe(201);

      vi.spyOn(inventoryRepository, 'adjustStock').mockResolvedValueOnce({
        before: sampleInventoryItem,
        after: { ...sampleInventoryItem, currentStock: 12 },
      });
      const adjustRes = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/inventory/${inventoryId}/adjust`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ delta: 3.5, reason: 'restock', note: 'Morning vendor delivery' });

      expect(adjustRes.status).toBe(200);
      expect(adjustRes.body.item.currentStock).toBe(12);
    });

    it('rejects negative menu/recipe cross-tenant item linking with 404', async () => {
      vi.spyOn(menuRepository, 'createMenuItem').mockRejectedValueOnce(
        new NotFoundError('Inventory ingredient does not belong to this restaurant'),
      );

      const res = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/menu/items`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          categoryId,
          name: 'Dal Fry',
          basePricePaise: 18000,
          recipeIngredients: [{ inventoryItemId: inventoryId, quantityRequired: 1 }],
        });

      expect(res.status).toBe(404);
    });
  });

  describe('Media Upload Pipeline & Security', () => {
    it('strips EXIF, normalizes valid PNG uploads to WebP, and serves them from public media endpoint', async () => {
      const validPngBuffer = await sharp({
        create: {
          width: 48,
          height: 48,
          channels: 4,
          background: { r: 245, g: 158, b: 11, alpha: 1 },
        },
      })
        .png()
        .toBuffer();

      const uploadRes = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/media/upload`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', validPngBuffer, {
          filename: 'dish.png',
          contentType: 'image/png',
        });

      expect(uploadRes.status).toBe(201);
      expect(uploadRes.body.contentType).toBe('image/webp');
      expect(uploadRes.body.url).toMatch(
        new RegExp(`/api/v1/public/media/${restaurantId}/[0-9a-f-]+\\.webp$`),
      );

      const publicPath = new URL(uploadRes.body.url as string).pathname;
      const readRes = await request(app).get(publicPath);

      expect(readRes.status).toBe(200);
      expect(readRes.headers['content-type']).toContain('image/webp');
      expect(readRes.headers['cross-origin-resource-policy']).toBe('cross-origin');
      expect(Buffer.isBuffer(readRes.body)).toBe(true);
      expect(readRes.body.subarray(0, 4).toString('ascii')).toBe('RIFF');
    });

    it('rejects spoofed SVG payloads even if declared with image/png content-type', async () => {
      const fakeSvg = Buffer.from(
        '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      );

      const res = await request(app)
        .post(`/api/v1/admin/restaurants/${restaurantId}/media/upload`)
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', fakeSvg, {
          filename: 'evil.png',
          contentType: 'image/png',
        });

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('VALIDATION_FAILED');
    });
  });

  describe('Multi-Tenant Isolation, Role RBAC & Module Gating', () => {
    it('blocks cross-tenant access, waiter/kitchen access, and plans missing the ordering module', async () => {
      const crossTenantRes = await request(app)
        .get(`/api/v1/admin/restaurants/${otherRestaurantId}/menu`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(crossTenantRes.status).toBe(403);

      const waiterRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/menu`)
        .set('Authorization', `Bearer ${waiterToken}`);
      expect(waiterRes.status).toBe(403);

      vi.spyOn(entitlementService, 'assertModuleAccess').mockRejectedValueOnce(
        new ModuleNotIncludedError('Complete Ordering Suite'),
      );
      const moduleBlockedRes = await request(app)
        .get(`/api/v1/admin/restaurants/${restaurantId}/inventory`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(moduleBlockedRes.status).toBe(403);
      expect(moduleBlockedRes.body.code).toBe('MODULE_NOT_INCLUDED');
    });
  });
});
