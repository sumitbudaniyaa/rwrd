import crypto from 'node:crypto';
import {
  MODULE_METADATA,
  type CancelOrderInput,
  type CategoryDTO,
  type MenuItemDTO,
  type OrderDTO,
  type OrderItemKitchenStatus,
  type PlaceOrderResponse,
  type PlacePublicOrderInput,
  type PlaceStaffOrderInput,
  type RecordCounterPaymentInput,
  type UpdateOrderStatusInput,
} from '@tiptable/shared';
import { env } from '../config/env.js';
import {
  BadRequestError,
  ForbiddenError,
  ModuleNotIncludedError,
  NotFoundError,
} from '../errors/appError.js';
import { menuRepository, type MenuItemFilterOptions } from '../repositories/menuRepository.js';
import { orderRepository, type ListOrdersFilter } from '../repositories/orderRepository.js';
import { qrTokenRepository } from '../repositories/qrTokenRepository.js';
import { restaurantRepository } from '../repositories/restaurantRepository.js';
import { tableSessionRepository } from '../repositories/tableSessionRepository.js';
import { auditService } from './auditService.js';
import type { AuditActorContext } from './inventoryService.js';

function computePayloadHash(payload: {
  tableId: string | null;
  tableSessionId: string | null;
  orderType: string;
  paymentMode: string;
  guestName: string | null;
  guestNotes: string | null;
  items: Array<{
    menuItemId: string;
    quantity: number;
    specialInstructions?: string | null | undefined;
    selectedModifiers: Array<{ modifierOptionId: string; quantity: number }>;
  }>;
}): string {
  const normalized = {
    tableId: payload.tableId,
    tableSessionId: payload.tableSessionId,
    orderType: payload.orderType,
    paymentMode: payload.paymentMode,
    guestName: payload.guestName ?? null,
    guestNotes: payload.guestNotes ?? null,
    items: payload.items.map((item) => ({
      menuItemId: item.menuItemId,
      quantity: item.quantity,
      specialInstructions: item.specialInstructions ?? null,
      selectedModifiers: [...item.selectedModifiers]
        .sort((a, b) => a.modifierOptionId.localeCompare(b.modifierOptionId))
        .map((m) => ({
          modifierOptionId: m.modifierOptionId,
          quantity: m.quantity,
        })),
    })),
  };
  return crypto.createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
}

export class OrderService {
  /**
   * Returns diner-facing menu catalog for an ordering-enabled restaurant, hiding internal recipe & stock cost data.
   */
  async getPublicMenu(
    restaurantId: string,
    filters?: MenuItemFilterOptions & { includeUnavailable?: boolean | undefined },
  ): Promise<{ categories: CategoryDTO[]; items: MenuItemDTO[] }> {
    const restaurant = await restaurantRepository.findActiveById(restaurantId);
    if (!restaurant) {
      throw new NotFoundError('Restaurant not found or inactive', 'RESTAURANT_NOT_FOUND');
    }
    if (!restaurant.enabledModules.includes('ordering')) {
      throw new ModuleNotIncludedError(MODULE_METADATA.ordering.label);
    }

    const [allCategories, allItems] = await Promise.all([
      menuRepository.findCategoriesByRestaurant(restaurantId),
      menuRepository.findMenuItemsByRestaurant(restaurantId, {
        categoryId: filters?.categoryId,
        dietaryType: filters?.dietaryType,
        search: filters?.search,
        availableOnly: filters?.includeUnavailable ? undefined : true,
      }),
    ]);

    const activeCategories = allCategories.filter((c) => c.isActive);
    const activeCatSet = new Set(activeCategories.map((c) => c.id));

    const publicItems: MenuItemDTO[] = allItems
      .filter((item) => activeCatSet.has(item.categoryId))
      .map((item) => ({
        ...item,
        stockQuantity: null,
        lowStockThreshold: 0,
        recipeIngredients: [],
      }));

    return {
      categories: activeCategories,
      items: publicItems,
    };
  }

  /**
   * Resolves a customer QR token, enforces ordering module access, and places or idempotently replays an order.
   */
  async placePublicOrder(input: PlacePublicOrderInput): Promise<PlaceOrderResponse> {
    const resolved = await qrTokenRepository.findByToken(input.token);
    if (!resolved) {
      throw new NotFoundError(
        'QR code is invalid, disabled, or restaurant is not accepting orders',
        'TOKEN_NOT_FOUND',
      );
    }
    if (!resolved.enabledModules.includes('ordering')) {
      throw new ModuleNotIncludedError(MODULE_METADATA.ordering.label);
    }
    if (!resolved.table || !resolved.table.isActive) {
      throw new BadRequestError('A valid active dining table QR token is required to order');
    }

    const requestHash = computePayloadHash({
      tableId: resolved.table.id,
      tableSessionId: null,
      orderType: input.orderType,
      paymentMode: input.paymentMode,
      guestName: input.guestName ?? null,
      guestNotes: input.guestNotes ?? null,
      items: input.items,
    });

    return await orderRepository.placeOrder({
      restaurantId: resolved.restaurant.id,
      tableId: resolved.table.id,
      tableSessionId: null,
      idempotencyKey: input.idempotencyKey,
      requestHash,
      orderType: input.orderType,
      placedBy: 'diner',
      placedByUserId: null,
      paymentMode: input.paymentMode,
      gstRateBps: env.ORDER_DEFAULT_GST_BPS,
      guestName: input.guestName ?? null,
      guestNotes: input.guestNotes ?? null,
      items: input.items,
    });
  }

  /**
   * Returns orders for the active session of the diner's QR table token.
   */
  async getPublicSessionOrders(token: string): Promise<{
    tableId: string;
    tableNumber: string;
    sessionId: string | null;
    orders: OrderDTO[];
  }> {
    const resolved = await qrTokenRepository.findByToken(token);
    if (!resolved) {
      throw new NotFoundError('QR code is invalid or disabled', 'TOKEN_NOT_FOUND');
    }
    if (!resolved.enabledModules.includes('ordering')) {
      throw new ModuleNotIncludedError(MODULE_METADATA.ordering.label);
    }
    if (!resolved.table || !resolved.table.isActive) {
      throw new BadRequestError('A valid active dining table QR token is required');
    }

    const liveSession = await tableSessionRepository.findLiveByTable(
      resolved.restaurant.id,
      resolved.table.id,
    );

    const sessionOrders = liveSession
      ? await orderRepository.findBySession(resolved.restaurant.id, liveSession.id)
      : [];

    return {
      tableId: resolved.table.id,
      tableNumber: resolved.table.tableNumber,
      sessionId: liveSession?.id ?? null,
      orders: sessionOrders,
    };
  }

  /**
   * Returns a single order scoped strictly to the diner's resolved QR token restaurant/table.
   */
  async getPublicOrderById(token: string, orderId: string): Promise<OrderDTO> {
    const resolved = await qrTokenRepository.findByToken(token);
    if (!resolved) {
      throw new NotFoundError('QR code is invalid or disabled', 'TOKEN_NOT_FOUND');
    }
    if (!resolved.enabledModules.includes('ordering')) {
      throw new ModuleNotIncludedError(MODULE_METADATA.ordering.label);
    }
    if (!resolved.table) {
      throw new BadRequestError('A valid table QR token is required');
    }

    const order = await orderRepository.findById(resolved.restaurant.id, orderId);
    if (!order || order.tableId !== resolved.table.id) {
      throw new NotFoundError('Order not found for this dining table');
    }

    return order;
  }

  async listOrders(restaurantId: string, filters?: ListOrdersFilter): Promise<OrderDTO[]> {
    return await orderRepository.findByRestaurant(restaurantId, filters);
  }

  async getOrder(restaurantId: string, orderId: string): Promise<OrderDTO> {
    const order = await orderRepository.findById(restaurantId, orderId);
    if (!order) {
      throw new NotFoundError('Order not found');
    }
    return order;
  }

  async placeStaffOrder(
    restaurantId: string,
    input: PlaceStaffOrderInput,
    actorRole: string,
    actor: AuditActorContext,
  ): Promise<PlaceOrderResponse> {
    const placedBy = actorRole === 'waiter' ? 'waiter' : 'admin';
    const requestHash = computePayloadHash({
      tableId: input.tableId ?? null,
      tableSessionId: input.tableSessionId ?? null,
      orderType: input.orderType,
      paymentMode: input.paymentMode,
      guestName: input.guestName ?? null,
      guestNotes: input.guestNotes ?? null,
      items: input.items,
    });

    const result = await orderRepository.placeOrder({
      restaurantId,
      tableId: input.tableId ?? null,
      tableSessionId: input.tableSessionId ?? null,
      idempotencyKey: input.idempotencyKey,
      requestHash,
      orderType: input.orderType,
      placedBy,
      placedByUserId: actor.actorId,
      paymentMode: input.paymentMode,
      gstRateBps: env.ORDER_DEFAULT_GST_BPS,
      guestName: input.guestName ?? null,
      guestNotes: input.guestNotes ?? null,
      items: input.items,
    });

    if (!result.idempotentReplay) {
      await auditService.record({
        restaurantId,
        actorId: actor.actorId,
        actorType: 'restaurant_user',
        action: 'ORDER_PLACED_BY_STAFF',
        entityType: 'order',
        entityId: result.order.id,
        afterState: {
          orderNumber: result.order.orderNumber,
          totalPaise: result.order.totalPaise,
          tableId: result.order.tableId,
          placedBy,
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
    }

    return result;
  }

  async updateOrderStatus(
    restaurantId: string,
    orderId: string,
    input: UpdateOrderStatusInput,
    actorRole: string,
    actor: AuditActorContext,
  ): Promise<OrderDTO> {
    if (actorRole === 'kitchen' && !['preparing', 'ready'].includes(input.status)) {
      throw new ForbiddenError(
        `Kitchen staff can only transition orders to 'preparing' or 'ready'`,
      );
    }

    const result = await orderRepository.updateStatus(restaurantId, orderId, input.status, {
      cancelReason: input.cancelReason,
    });
    if (!result) {
      throw new NotFoundError('Order not found');
    }

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: input.status === 'cancelled' ? 'ORDER_CANCELLED' : 'ORDER_STATUS_UPDATED',
      entityType: 'order',
      entityId: result.after.id,
      beforeState: { status: result.before.status },
      afterState: {
        status: result.after.status,
        ...(input.cancelReason ? { cancelReason: input.cancelReason } : {}),
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });

    return result.after;
  }

  async cancelOrder(
    restaurantId: string,
    orderId: string,
    input: CancelOrderInput,
    actor: AuditActorContext,
  ): Promise<OrderDTO> {
    const result = await orderRepository.cancelOrder(restaurantId, orderId, input);
    if (!result) {
      throw new NotFoundError('Order not found');
    }

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'ORDER_CANCELLED',
      entityType: 'order',
      entityId: result.after.id,
      beforeState: { status: result.before.status },
      afterState: { status: result.after.status, reason: input.reason },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });

    return result.after;
  }

  async updateOrderItemStatus(
    restaurantId: string,
    orderId: string,
    itemId: string,
    kitchenStatus: OrderItemKitchenStatus,
    actorRole: string,
    actor: AuditActorContext,
  ): Promise<OrderDTO> {
    if (actorRole === 'kitchen' && !['preparing', 'ready'].includes(kitchenStatus)) {
      throw new ForbiddenError(`Kitchen staff can only set item status to 'preparing' or 'ready'`);
    }

    const updated = await orderRepository.updateOrderItemStatus(
      restaurantId,
      orderId,
      itemId,
      kitchenStatus,
    );
    if (!updated) {
      throw new NotFoundError('Order or item not found');
    }

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'ORDER_ITEM_STATUS_UPDATED',
      entityType: 'order',
      entityId: updated.id,
      afterState: { itemId, kitchenStatus, orderStatus: updated.status },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });

    return updated;
  }

  async recordCounterPayment(
    restaurantId: string,
    orderId: string,
    input: RecordCounterPaymentInput,
    actor: AuditActorContext,
  ): Promise<OrderDTO> {
    const updated = await orderRepository.recordCounterPayment(
      restaurantId,
      orderId,
      actor.actorId,
      input,
    );
    if (!updated) {
      throw new NotFoundError('Order not found');
    }

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'ORDER_COUNTER_PAYMENT_CAPTURED',
      entityType: 'order',
      entityId: updated.id,
      afterState: {
        provider: input.provider,
        amountPaise: updated.totalPaise,
        paymentStatus: updated.paymentStatus,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });

    return updated;
  }
}

export const orderService = new OrderService();
