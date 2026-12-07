import crypto from 'node:crypto';
import {
  CURRENCY,
  MODULE_METADATA,
  type CancelOrderInput,
  type CategoryDTO,
  type CreateRazorpayOrderInput,
  type CreateRazorpayOrderResponse,
  type MenuItemDTO,
  type OrderDTO,
  type OrderItemKitchenStatus,
  type PlaceOrderResponse,
  type PlacePublicOrderInput,
  type PlaceStaffOrderInput,
  type RecordCounterPaymentInput,
  type RecordSplitPaymentsInput,
  type UpdateOrderStatusInput,
  type VerifyRazorpayPaymentInput,
  type VerifyRazorpayPaymentResponse,
} from '@tiptable/shared';
import { env } from '../config/env.js';
import {
  BadRequestError,
  ForbiddenError,
  ModuleNotIncludedError,
  NotFoundError,
} from '../errors/appError.js';
import { menuRepository, type MenuItemFilterOptions } from '../repositories/menuRepository.js';
import { realtimeBus } from '../realtime/realtimeBus.js';
import { orderRepository, type ListOrdersFilter } from '../repositories/orderRepository.js';
import { qrTokenRepository } from '../repositories/qrTokenRepository.js';
import { restaurantRepository } from '../repositories/restaurantRepository.js';
import { tableSessionRepository } from '../repositories/tableSessionRepository.js';
import { SYSTEM_ACTOR_ID } from './accountLifecycleService.js';
import { auditService } from './auditService.js';
import type { AuditActorContext } from './inventoryService.js';
import { loyaltyService } from './loyaltyService.js';
import { razorpayService } from './razorpayService.js';

function computePayloadHash(payload: {
  tableId: string | null;
  tableSessionId: string | null;
  orderType: string;
  paymentMode: string;
  guestName: string | null;
  guestNotes: string | null;
  loyaltyDinerId?: string | null;
  loyaltyRewardId?: string | null;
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
    ...(payload.loyaltyDinerId ? { loyaltyDinerId: payload.loyaltyDinerId } : {}),
    ...(payload.loyaltyRewardId ? { loyaltyRewardId: payload.loyaltyRewardId } : {}),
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
  async placePublicOrder(
    input: PlacePublicOrderInput,
    dinerToken?: string | null,
  ): Promise<PlaceOrderResponse> {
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

    const loyaltyProfile =
      input.loyaltyRewardId || dinerToken
        ? await loyaltyService.resolveOptionalDinerForRestaurant(
            resolved.restaurant.id,
            dinerToken ?? null,
            true,
          )
        : null;

    if (input.loyaltyRewardId && !loyaltyProfile) {
      throw new BadRequestError('Verify your loyalty phone OTP before redeeming a reward');
    }

    const requestHash = computePayloadHash({
      tableId: resolved.table.id,
      tableSessionId: null,
      orderType: input.orderType,
      paymentMode: input.paymentMode,
      guestName: input.guestName ?? null,
      guestNotes: input.guestNotes ?? null,
      loyaltyDinerId: loyaltyProfile?.id ?? null,
      loyaltyRewardId: input.loyaltyRewardId ?? null,
      items: input.items,
    });

    const availabilityChanges: Array<{
      menuItemId: string;
      itemName: string;
      isAvailable: boolean;
    }> = [];

    const result = await orderRepository.placeOrder({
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
      ...(loyaltyProfile
        ? {
            loyaltyDinerId: loyaltyProfile.id,
            loyaltyRewardId: input.loyaltyRewardId ?? null,
          }
        : {}),
      items: input.items,
      onMenuAvailabilityChanged: (changes) => {
        availabilityChanges.push(...changes);
      },
    });

    if (!result.idempotentReplay) {
      realtimeBus.emitOrderCreated(result.order);
      for (const change of availabilityChanges) {
        realtimeBus.emitMenuItemAvailabilityChanged(resolved.restaurant.id, {
          ...change,
          source: 'auto_stock_86',
        });
      }
    }

    return result;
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

    const availabilityChanges: Array<{
      menuItemId: string;
      itemName: string;
      isAvailable: boolean;
    }> = [];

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
      onMenuAvailabilityChanged: (changes) => {
        availabilityChanges.push(...changes);
      },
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

      realtimeBus.emitOrderCreated(result.order);
      for (const change of availabilityChanges) {
        realtimeBus.emitMenuItemAvailabilityChanged(restaurantId, {
          ...change,
          source: 'auto_stock_86',
        });
      }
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

    const availabilityChanges: Array<{
      menuItemId: string;
      itemName: string;
      isAvailable: boolean;
    }> = [];

    const result = await orderRepository.updateStatus(restaurantId, orderId, input.status, {
      cancelReason: input.cancelReason,
      onMenuAvailabilityChanged: (changes) => {
        availabilityChanges.push(...changes);
      },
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

    if (result.after.status === 'cancelled') {
      realtimeBus.emitOrderCancelled(
        result.after,
        result.before.status,
        result.after.cancelReason ?? input.cancelReason ?? 'Cancelled by restaurant staff',
      );
      for (const change of availabilityChanges) {
        realtimeBus.emitMenuItemAvailabilityChanged(restaurantId, {
          ...change,
          source: 'auto_stock_86',
        });
      }
    } else {
      realtimeBus.emitOrderStatusChanged(result.after, result.before.status);
    }

    return result.after;
  }

  async cancelOrder(
    restaurantId: string,
    orderId: string,
    input: CancelOrderInput,
    actor: AuditActorContext,
  ): Promise<OrderDTO> {
    const availabilityChanges: Array<{
      menuItemId: string;
      itemName: string;
      isAvailable: boolean;
    }> = [];

    const result = await orderRepository.cancelOrder(restaurantId, orderId, input, {
      onMenuAvailabilityChanged: (changes) => {
        availabilityChanges.push(...changes);
      },
    });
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

    realtimeBus.emitOrderCancelled(result.after, result.before.status, input.reason);
    for (const change of availabilityChanges) {
      realtimeBus.emitMenuItemAvailabilityChanged(restaurantId, {
        ...change,
        source: 'auto_stock_86',
      });
    }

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

    realtimeBus.emitOrderItemStatusChanged(updated, itemId, kitchenStatus);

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

    realtimeBus.emitOrderPaymentUpdated(updated, 'counter');

    return updated;
  }

  async getTakeawayQueue(restaurantId: string): Promise<OrderDTO[]> {
    return await orderRepository.findTakeawayQueue(restaurantId);
  }

  async collectTakeawayOrder(
    restaurantId: string,
    orderId: string,
    actor: AuditActorContext,
  ): Promise<OrderDTO> {
    const result = await orderRepository.collectTakeawayOrder(restaurantId, orderId);
    if (!result) {
      throw new NotFoundError('Order not found');
    }

    if (result.before.status !== result.after.status || !result.before.takeawayCollectedAt) {
      await auditService.record({
        restaurantId,
        actorId: actor.actorId,
        actorType: 'restaurant_user',
        action: 'TAKEAWAY_ORDER_COLLECTED',
        entityType: 'order',
        entityId: result.after.id,
        beforeState: {
          status: result.before.status,
          takeawayCollectedAt: result.before.takeawayCollectedAt ?? null,
        },
        afterState: {
          status: result.after.status,
          tokenNumber: result.after.tokenNumber ?? null,
          takeawayCollectedAt: result.after.takeawayCollectedAt ?? null,
        },
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });

      realtimeBus.emitOrderStatusChanged(result.after, result.before.status);
    }

    return result.after;
  }

  async recordSplitPayments(
    restaurantId: string,
    orderId: string,
    input: RecordSplitPaymentsInput,
    actor: AuditActorContext,
  ): Promise<OrderDTO> {
    const updated = await orderRepository.recordSplitPayments(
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
      action: 'ORDER_SPLIT_PAYMENTS_CAPTURED',
      entityType: 'order',
      entityId: updated.id,
      afterState: {
        mode: input.mode,
        sharesCount: input.payments.length,
        paidPaise: updated.paidPaise ?? updated.totalPaise,
        remainingPaise: updated.remainingPaise ?? 0,
        paymentStatus: updated.paymentStatus,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });

    realtimeBus.emitOrderPaymentUpdated(updated, 'counter');

    return updated;
  }

  /**
   * Creates or reuses an online Razorpay order for a diner's unpaid table order.
   */
  async createPublicRazorpayOrder(
    orderId: string,
    input: CreateRazorpayOrderInput,
  ): Promise<CreateRazorpayOrderResponse> {
    const resolved = await qrTokenRepository.findByToken(input.token);
    if (!resolved) {
      throw new NotFoundError('QR code is invalid or disabled', 'TOKEN_NOT_FOUND');
    }
    if (!resolved.enabledModules.includes('ordering')) {
      throw new ModuleNotIncludedError(MODULE_METADATA.ordering.label);
    }
    if (!resolved.table || !resolved.table.isActive) {
      throw new BadRequestError('A valid active dining table QR token is required');
    }

    const keyId = razorpayService.getPublicKeyId();
    const existing = await orderRepository.findById(resolved.restaurant.id, orderId);
    if (!existing || existing.tableId !== resolved.table.id) {
      throw new NotFoundError('Order not found for this dining table');
    }

    const prepared = await orderRepository.prepareRazorpayOrder(
      resolved.restaurant.id,
      orderId,
      async ({ orderNumber, totalPaise }) => {
        const created = await razorpayService.createOrder({
          amountPaise: totalPaise,
          currency: CURRENCY,
          receipt: orderNumber,
          notes: {
            restaurantId: resolved.restaurant.id,
            orderId,
            orderNumber,
            ...(input.splitLabel ? { splitLabel: input.splitLabel } : {}),
          },
        });
        return { gatewayOrderId: created.id };
      },
      {
        amountPaise: input.amountPaise,
        splitLabel: input.splitLabel ?? null,
      },
    );

    if (!prepared) {
      throw new NotFoundError('Order not found');
    }

    const chargedAmountPaise =
      prepared.amountPaise ?? input.amountPaise ?? prepared.order.totalPaise;

    if (!prepared.reusedGatewayOrder) {
      await auditService.record({
        restaurantId: resolved.restaurant.id,
        actorId: SYSTEM_ACTOR_ID,
        actorType: 'system',
        action: 'ORDER_RAZORPAY_CREATED',
        entityType: 'order',
        entityId: prepared.order.id,
        afterState: {
          gatewayOrderId: prepared.gatewayOrderId,
          amountPaise: chargedAmountPaise,
          ...(input.splitLabel ? { splitLabel: input.splitLabel } : {}),
        },
      });
    }

    return {
      keyId,
      gatewayOrderId: prepared.gatewayOrderId,
      amountPaise: chargedAmountPaise,
      currency: CURRENCY,
      orderId: prepared.order.id,
      orderNumber: prepared.order.orderNumber,
      restaurantName: resolved.restaurant.name,
    };
  }

  /**
   * Timing-safe verifies the Razorpay Checkout callback signature and marks the order paid.
   */
  async verifyPublicRazorpayPayment(
    orderId: string,
    input: VerifyRazorpayPaymentInput,
  ): Promise<VerifyRazorpayPaymentResponse> {
    const resolved = await qrTokenRepository.findByToken(input.token);
    if (!resolved) {
      throw new NotFoundError('QR code is invalid or disabled', 'TOKEN_NOT_FOUND');
    }
    if (!resolved.enabledModules.includes('ordering')) {
      throw new ModuleNotIncludedError(MODULE_METADATA.ordering.label);
    }
    if (!resolved.table || !resolved.table.isActive) {
      throw new BadRequestError('A valid active dining table QR token is required');
    }

    const existing = await orderRepository.findById(resolved.restaurant.id, orderId);
    if (!existing || existing.tableId !== resolved.table.id) {
      throw new NotFoundError('Order not found for this dining table');
    }

    const signatureValid = razorpayService.verifyCheckoutSignature({
      razorpayOrderId: input.razorpayOrderId,
      razorpayPaymentId: input.razorpayPaymentId,
      razorpaySignature: input.razorpaySignature,
    });
    if (!signatureValid) {
      throw new ForbiddenError(
        'Razorpay payment signature verification failed',
        'INVALID_PAYMENT_SIGNATURE',
      );
    }

    const captured = await orderRepository.captureRazorpayPayment(resolved.restaurant.id, {
      orderId,
      gatewayOrderId: input.razorpayOrderId,
      gatewayPaymentId: input.razorpayPaymentId,
      gatewaySignature: input.razorpaySignature,
    });

    if (!captured) {
      throw new NotFoundError('Order not found');
    }

    if (!captured.alreadyCaptured) {
      await auditService.record({
        restaurantId: resolved.restaurant.id,
        actorId: SYSTEM_ACTOR_ID,
        actorType: 'system',
        action: 'ORDER_RAZORPAY_VERIFIED',
        entityType: 'order',
        entityId: captured.order.id,
        afterState: {
          gatewayOrderId: input.razorpayOrderId,
          gatewayPaymentId: input.razorpayPaymentId,
          amountPaise: captured.order.totalPaise,
          paymentStatus: captured.order.paymentStatus,
        },
      });
      realtimeBus.emitOrderPaymentUpdated(captured.order, 'razorpay_verify');
    }

    return captured;
  }

  /**
   * Verifies raw-body HMAC-SHA256 webhook signature and atomically processes payment/refund events.
   */
  async handleRazorpayWebhook(params: {
    rawBody: Buffer;
    signatureHeader: string | undefined;
    eventIdHeader: string | undefined;
  }): Promise<{
    received: true;
    status: 'processed' | 'duplicate' | 'ignored';
    eventType: string;
  }> {
    const signatureValid = razorpayService.verifyWebhookSignature(
      params.rawBody,
      params.signatureHeader,
    );
    if (!signatureValid) {
      throw new ForbiddenError('Invalid Razorpay webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
    }

    let parsed: {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id?: string;
            order_id?: string;
            amount?: number;
            currency?: string;
            error_description?: string | null;
          };
        };
        order?: {
          entity?: {
            id?: string;
            amount_paid?: number;
            amount?: number;
            currency?: string;
          };
        };
        refund?: {
          entity?: {
            id?: string;
            payment_id?: string;
            amount?: number;
            currency?: string;
          };
        };
      };
    };

    try {
      parsed = JSON.parse(params.rawBody.toString('utf8')) as typeof parsed;
    } catch {
      throw new BadRequestError('Malformed Razorpay webhook JSON payload');
    }

    const eventType = typeof parsed.event === 'string' ? parsed.event.trim() : '';
    if (!eventType) {
      throw new BadRequestError('Webhook payload is missing event type');
    }

    if (
      eventType !== 'payment.captured' &&
      eventType !== 'order.paid' &&
      eventType !== 'payment.failed' &&
      eventType !== 'refund.processed'
    ) {
      return {
        received: true,
        status: 'ignored',
        eventType,
      };
    }

    const paymentEntity = parsed.payload?.payment?.entity;
    const orderEntity = parsed.payload?.order?.entity;
    const refundEntity = parsed.payload?.refund?.entity;

    const gatewayOrderId = paymentEntity?.order_id ?? orderEntity?.id ?? null;
    const gatewayPaymentId = paymentEntity?.id ?? refundEntity?.payment_id ?? null;
    const amountPaise =
      typeof paymentEntity?.amount === 'number'
        ? paymentEntity.amount
        : typeof orderEntity?.amount_paid === 'number'
          ? orderEntity.amount_paid
          : typeof refundEntity?.amount === 'number'
            ? refundEntity.amount
            : null;
    const currency =
      paymentEntity?.currency ?? orderEntity?.currency ?? refundEntity?.currency ?? null;

    const payloadHash = crypto.createHash('sha256').update(params.rawBody).digest('hex');
    const eventId =
      params.eventIdHeader && params.eventIdHeader.trim() !== ''
        ? params.eventIdHeader.trim()
        : `${eventType}:${gatewayPaymentId ?? gatewayOrderId ?? 'evt'}:${payloadHash.slice(0, 16)}`;

    const outcome = await orderRepository.processRazorpayWebhookEvent({
      eventId,
      eventType,
      gatewayOrderId,
      gatewayPaymentId,
      amountPaise,
      currency,
      payloadHash,
      reason: paymentEntity?.error_description ?? null,
    });

    if (outcome.deduplicated) {
      return { received: true, status: 'duplicate', eventType };
    }
    if (outcome.ignored || !outcome.restaurantId || !outcome.order) {
      return { received: true, status: 'ignored', eventType };
    }

    await auditService.record({
      restaurantId: outcome.restaurantId,
      actorId: SYSTEM_ACTOR_ID,
      actorType: 'system',
      action: 'ORDER_RAZORPAY_WEBHOOK_PROCESSED',
      entityType: 'order',
      entityId: outcome.order.id,
      afterState: {
        eventId,
        eventType,
        gatewayOrderId,
        gatewayPaymentId,
        paymentStatus: outcome.order.paymentStatus,
      },
    });

    realtimeBus.emitOrderPaymentUpdated(outcome.order, 'razorpay_webhook');

    return { received: true, status: 'processed', eventType };
  }
}

export const orderService = new OrderService();
