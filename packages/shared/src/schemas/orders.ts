import { z } from 'zod';
import { ORDER_BOUNDS } from '../constants/limits.js';
import type { DietaryType } from './menu.js';

export const ORDER_STATUSES = [
  'pending',
  'confirmed',
  'preparing',
  'ready',
  'served',
  'cancelled',
] as const;
export const OrderStatusSchema = z.enum(ORDER_STATUSES);
export type OrderStatus = z.infer<typeof OrderStatusSchema>;

export const ORDER_ITEM_KITCHEN_STATUSES = [
  'pending',
  'preparing',
  'ready',
  'served',
  'cancelled',
] as const;
export const OrderItemKitchenStatusSchema = z.enum(ORDER_ITEM_KITCHEN_STATUSES);
export type OrderItemKitchenStatus = z.infer<typeof OrderItemKitchenStatusSchema>;

export const ORDER_PAYMENT_MODES = ['online', 'counter'] as const;
export const OrderPaymentModeSchema = z.enum(ORDER_PAYMENT_MODES);
export type OrderPaymentMode = z.infer<typeof OrderPaymentModeSchema>;

export const ORDER_PAYMENT_STATUSES = [
  'unpaid',
  'pending_online',
  'paid',
  'failed',
  'refunded',
] as const;
export const OrderPaymentStatusSchema = z.enum(ORDER_PAYMENT_STATUSES);
export type OrderPaymentStatus = z.infer<typeof OrderPaymentStatusSchema>;

export const ORDER_PAYMENT_PROVIDERS = [
  'counter_cash',
  'counter_upi',
  'counter_card',
  'razorpay',
] as const;
export const OrderPaymentProviderSchema = z.enum(ORDER_PAYMENT_PROVIDERS);
export type OrderPaymentProvider = z.infer<typeof OrderPaymentProviderSchema>;

export const ORDER_PAYMENT_RECORD_STATUSES = [
  'pending',
  'authorized',
  'captured',
  'failed',
  'refunded',
] as const;
export const OrderPaymentRecordStatusSchema = z.enum(ORDER_PAYMENT_RECORD_STATUSES);
export type OrderPaymentRecordStatus = z.infer<typeof OrderPaymentRecordStatusSchema>;

export const ORDER_TYPES = ['dine_in', 'takeaway'] as const;
export const OrderTypeSchema = z.enum(ORDER_TYPES);
export type OrderType = z.infer<typeof OrderTypeSchema>;

export const ORDER_PLACED_BY = ['diner', 'waiter', 'admin'] as const;
export const OrderPlacedBySchema = z.enum(ORDER_PLACED_BY);
export type OrderPlacedBy = z.infer<typeof OrderPlacedBySchema>;

export const ALLOWED_ORDER_STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['confirmed', 'preparing', 'cancelled'],
  confirmed: ['preparing', 'ready', 'cancelled'],
  preparing: ['ready', 'served', 'cancelled'],
  ready: ['served', 'cancelled'],
  served: [],
  cancelled: [],
};

export interface SelectedModifierSnapshot {
  modifierGroupId: string;
  modifierOptionId: string;
  groupName: string;
  optionName: string;
  quantity: number;
  priceDeltaPaise: number;
}

export interface DeductedIngredientSnapshot {
  inventoryItemId: string;
  quantityDeducted: number;
}

export interface SplitItemAllocation {
  orderItemId: string;
  itemName: string;
  quantity: number;
  amountPaise: number;
}

export interface OrderPricingBreakdown {
  subtotalPaise: number;
  gstRateBps: number;
  cgstPaise: number;
  sgstPaise: number;
  taxPaise: number;
  discountPaise: number;
  totalPaise: number;
}

/**
 * Computes unit modifier total and line total strictly in integer paise.
 */
export function computeOrderLineTotalPaise(
  unitBasePricePaise: number,
  selectedModifiers: ReadonlyArray<{ priceDeltaPaise: number; quantity: number }>,
  quantity: number,
): { modifiersTotalPaise: number; lineTotalPaise: number } {
  const safeBase = Math.max(0, Math.round(unitBasePricePaise));
  const safeQty = Math.max(1, Math.round(quantity));
  const modifiersTotalPaise = selectedModifiers.reduce(
    (sum, mod) => sum + Math.round(mod.priceDeltaPaise) * Math.max(1, Math.round(mod.quantity)),
    0,
  );
  return {
    modifiersTotalPaise,
    lineTotalPaise: Math.max(0, (safeBase + modifiersTotalPaise) * safeQty),
  };
}

/**
 * Computes deterministic tax-exclusive GST (split evenly into CGST + SGST) and grand total in integer paise.
 */
export function calculateOrderPricing(
  lineTotalsPaise: readonly number[],
  gstRateBps: number,
  discountPaise = 0,
): OrderPricingBreakdown {
  const subtotalPaise = lineTotalsPaise.reduce((sum, val) => sum + Math.max(0, Math.round(val)), 0);
  const safeBps = Math.max(0, Math.min(5000, Math.round(gstRateBps)));
  const taxPaise = Math.round((subtotalPaise * safeBps) / 10000);
  const cgstPaise = Math.floor(taxPaise / 2);
  const sgstPaise = taxPaise - cgstPaise;
  const clampedDiscountPaise = Math.min(
    Math.max(0, Math.round(discountPaise)),
    subtotalPaise + taxPaise,
  );
  const totalPaise = Math.max(0, subtotalPaise + taxPaise - clampedDiscountPaise);

  return {
    subtotalPaise,
    gstRateBps: safeBps,
    cgstPaise,
    sgstPaise,
    taxPaise,
    discountPaise: clampedDiscountPaise,
    totalPaise,
  };
}

/**
 * Splits `totalPaise` evenly across `splitCount` guests, allocating remainder paise cleanly
 * so the sum of returned shares always equals `totalPaise`.
 */
export function computeEqualSplitShares(totalPaise: number, splitCount: number): number[] {
  const safeTotal = Math.max(0, Math.round(totalPaise));
  const safeCount = Math.max(1, Math.min(20, Math.round(splitCount)));
  const base = Math.floor(safeTotal / safeCount);
  const remainder = safeTotal % safeCount;
  return Array.from({ length: safeCount }, (_, idx) => (idx < remainder ? base + 1 : base));
}

/**
 * Computes captured paise and outstanding balance from captured payment rows.
 */
export function computeOrderPaymentBalances(
  totalPaise: number,
  payments: ReadonlyArray<{ status: string; amountPaise: number }>,
): { paidPaise: number; remainingPaise: number } {
  const safeTotal = Math.max(0, Math.round(totalPaise));
  const paidPaise = payments.reduce(
    (sum, p) => (p.status === 'captured' ? sum + Math.max(0, Math.round(p.amountPaise)) : sum),
    0,
  );
  return {
    paidPaise,
    remainingPaise: Math.max(0, safeTotal - paidPaise),
  };
}

/**
 * Computes an item-wise split share (including proportional GST/discount) capped cleanly at `remainingPaise`.
 */
export function computeItemSplitAmountPaise(params: {
  orderSubtotalPaise: number;
  orderTotalPaise: number;
  alreadyPaidPaise: number;
  selectedItems: ReadonlyArray<{
    lineTotalPaise: number;
    itemQuantity: number;
    splitQuantity: number;
  }>;
}): number {
  const remainingPaise = Math.max(
    0,
    Math.round(params.orderTotalPaise) - Math.max(0, Math.round(params.alreadyPaidPaise)),
  );
  if (remainingPaise === 0 || params.orderSubtotalPaise <= 0) {
    return 0;
  }

  const selectedSubtotal = params.selectedItems.reduce((sum, item) => {
    const qty = Math.max(1, Math.round(item.itemQuantity));
    const chosen = Math.max(0, Math.min(qty, Math.round(item.splitQuantity)));
    if (chosen === 0) return sum;
    return sum + Math.round((item.lineTotalPaise * chosen) / qty);
  }, 0);

  if (selectedSubtotal <= 0) {
    return 0;
  }

  const proportional = Math.round(
    (selectedSubtotal * Math.max(0, Math.round(params.orderTotalPaise))) /
      Math.max(1, Math.round(params.orderSubtotalPaise)),
  );
  return Math.min(remainingPaise, Math.max(1, proportional));
}

const IDEMPOTENCY_KEY_REGEX = /^[a-zA-Z0-9._:-]+$/;

export const OrderSelectedModifierInputSchema = z.object({
  modifierOptionId: z.string().guid('Modifier option ID must be a valid UUID'),
  quantity: z.number().int().min(1).max(20).default(1),
});
export type OrderSelectedModifierInput = z.infer<typeof OrderSelectedModifierInputSchema>;

export const OrderItemInputSchema = z.object({
  menuItemId: z.string().guid('Menu item ID must be a valid UUID'),
  quantity: z
    .number()
    .int()
    .min(1, 'Quantity must be at least 1')
    .max(ORDER_BOUNDS.MAX_ITEM_QUANTITY),
  selectedModifiers: z.array(OrderSelectedModifierInputSchema).max(30).default([]),
  specialInstructions: z.string().trim().max(300).nullable().optional(),
});
export type OrderItemInput = z.infer<typeof OrderItemInputSchema>;

export const PlacePublicOrderSchema = z.object({
  token: z.string().trim().min(1, 'QR token is required').max(128),
  idempotencyKey: z
    .string()
    .trim()
    .min(8, 'Idempotency key must be at least 8 characters')
    .max(128)
    .regex(
      IDEMPOTENCY_KEY_REGEX,
      'Idempotency key may only contain alphanumeric characters, dot, underscore, colon, or hyphen',
    ),
  orderType: z.enum(['dine_in']).default('dine_in'),
  paymentMode: OrderPaymentModeSchema.default('counter'),
  guestName: z.string().trim().min(1).max(100).nullable().optional(),
  guestNotes: z.string().trim().max(500).nullable().optional(),
  loyaltyRewardId: z.string().guid('Loyalty reward ID must be a valid UUID').nullable().optional(),
  items: z
    .array(OrderItemInputSchema)
    .min(1, 'Order must contain at least one item')
    .max(ORDER_BOUNDS.MAX_ITEMS_PER_ORDER),
});
export type PlacePublicOrderInput = z.infer<typeof PlacePublicOrderSchema>;

export const PlaceStaffOrderSchema = z
  .object({
    tableId: z.string().guid('Table ID must be a valid UUID').nullable().optional(),
    tableSessionId: z.string().guid('Table session ID must be a valid UUID').nullable().optional(),
    idempotencyKey: z
      .string()
      .trim()
      .min(8, 'Idempotency key must be at least 8 characters')
      .max(128)
      .regex(
        IDEMPOTENCY_KEY_REGEX,
        'Idempotency key may only contain alphanumeric characters, dot, underscore, colon, or hyphen',
      ),
    orderType: OrderTypeSchema.default('dine_in'),
    paymentMode: OrderPaymentModeSchema.default('counter'),
    guestName: z.string().trim().min(1).max(100).nullable().optional(),
    guestNotes: z.string().trim().max(500).nullable().optional(),
    items: z
      .array(OrderItemInputSchema)
      .min(1, 'Order must contain at least one item')
      .max(ORDER_BOUNDS.MAX_ITEMS_PER_ORDER),
  })
  .refine(
    (val) => val.orderType !== 'dine_in' || Boolean(val.tableId || val.tableSessionId),
    'Dine-in orders require a tableId or active tableSessionId',
  );
export type PlaceStaffOrderInput = z.infer<typeof PlaceStaffOrderSchema>;

export const UpdateOrderStatusSchema = z.object({
  status: z.enum(['confirmed', 'preparing', 'ready', 'served', 'cancelled']),
  cancelReason: z.string().trim().min(2).max(250).nullable().optional(),
});
export type UpdateOrderStatusInput = z.infer<typeof UpdateOrderStatusSchema>;

export const CancelOrderSchema = z.object({
  reason: z.string().trim().min(2, 'Cancellation reason is required').max(250),
});
export type CancelOrderInput = z.infer<typeof CancelOrderSchema>;

export const UpdateOrderItemStatusSchema = z.object({
  kitchenStatus: OrderItemKitchenStatusSchema,
});
export type UpdateOrderItemStatusInput = z.infer<typeof UpdateOrderItemStatusSchema>;

export const RecordCounterPaymentSchema = z.object({
  provider: z.enum(['counter_cash', 'counter_upi', 'counter_card']).default('counter_cash'),
  notes: z.string().trim().max(250).nullable().optional(),
});
export type RecordCounterPaymentInput = z.infer<typeof RecordCounterPaymentSchema>;

export const SplitItemAllocationSchema = z.object({
  orderItemId: z.string().guid('Order item ID must be a valid UUID'),
  itemName: z.string().trim().min(1).max(120),
  quantity: z.number().int().min(1).max(100),
  amountPaise: z.number().int().min(0).max(100000000),
});

export const SplitPaymentTenderSchema = z.object({
  provider: z.enum(['counter_cash', 'counter_upi', 'counter_card']).default('counter_cash'),
  amountPaise: z
    .number()
    .int()
    .positive('Split share amount must be greater than zero')
    .max(100000000),
  splitLabel: z.string().trim().min(1).max(80).nullable().optional(),
  splitItems: z.array(SplitItemAllocationSchema).max(50).optional(),
  notes: z.string().trim().max(250).nullable().optional(),
});
export type SplitPaymentTenderInput = z.infer<typeof SplitPaymentTenderSchema>;

export const RecordSplitPaymentsSchema = z.object({
  mode: z.enum(['equal', 'items', 'custom']).default('custom'),
  payments: z
    .array(SplitPaymentTenderSchema)
    .min(1, 'At least one payment split share is required')
    .max(20),
});
export type RecordSplitPaymentsInput = z.infer<typeof RecordSplitPaymentsSchema>;

export const CreateRazorpayOrderSchema = z.object({
  token: z.string().trim().min(1, 'QR token is required').max(128),
  amountPaise: z.number().int().min(100).max(100000000).optional(),
  splitLabel: z.string().trim().min(1).max(80).nullable().optional(),
});
export type CreateRazorpayOrderInput = z.infer<typeof CreateRazorpayOrderSchema>;

export const VerifyRazorpayPaymentSchema = z.object({
  token: z.string().trim().min(1, 'QR token is required').max(128),
  razorpayOrderId: z.string().trim().min(4, 'Razorpay order ID is required').max(128),
  razorpayPaymentId: z.string().trim().min(4, 'Razorpay payment ID is required').max(128),
  razorpaySignature: z.string().trim().min(16, 'Razorpay signature is required').max(256),
});
export type VerifyRazorpayPaymentInput = z.infer<typeof VerifyRazorpayPaymentSchema>;

export interface OrderItemDTO {
  id: string;
  orderId: string;
  menuItemId: string | null;
  itemName: string;
  dietaryType: DietaryType | string;
  quantity: number;
  unitBasePricePaise: number;
  modifiersTotalPaise: number;
  lineTotalPaise: number;
  selectedModifiers: SelectedModifierSnapshot[];
  specialInstructions: string | null;
  kitchenStatus: OrderItemKitchenStatus;
  inventoryDeducted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrderPaymentDTO {
  id: string;
  orderId: string;
  provider: OrderPaymentProvider;
  status: OrderPaymentRecordStatus;
  amountPaise: number;
  currency: string;
  gatewayOrderId: string | null;
  gatewayPaymentId: string | null;
  collectedByUserId: string | null;
  splitLabel?: string | null;
  splitItems?: SplitItemAllocation[] | null;
  notes: string | null;
  paidAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface OrderDTO {
  id: string;
  restaurantId: string;
  tableId: string | null;
  tableNumber: string | null;
  tableSessionId: string | null;
  orderNumber: string;
  tokenNumber?: string | null;
  idempotencyKey: string;
  orderType: OrderType;
  placedBy: OrderPlacedBy;
  placedByUserId: string | null;
  guestName: string | null;
  guestNotes: string | null;
  status: OrderStatus;
  paymentMode: OrderPaymentMode;
  paymentStatus: OrderPaymentStatus;
  subtotalPaise: number;
  gstRateBps: number;
  cgstPaise: number;
  sgstPaise: number;
  taxPaise: number;
  discountPaise: number;
  totalPaise: number;
  paidPaise?: number;
  remainingPaise?: number;
  loyaltyDinerId?: string | null;
  loyaltyRewardId?: string | null;
  loyaltyPointsRedeemed?: number;
  loyaltyPointsEarned?: number;
  takeawayCollectedAt?: string | null;
  confirmedAt: string | null;
  preparingAt: string | null;
  readyAt: string | null;
  servedAt: string | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  updatedAt: string;
  items: OrderItemDTO[];
  payments: OrderPaymentDTO[];
}

export interface PlaceOrderResponse {
  order: OrderDTO;
  idempotentReplay: boolean;
}

export interface CreateRazorpayOrderResponse {
  keyId: string;
  gatewayOrderId: string;
  amountPaise: number;
  currency: string;
  orderId: string;
  orderNumber: string;
  restaurantName: string;
}

export interface VerifyRazorpayPaymentResponse {
  order: OrderDTO;
  alreadyCaptured: boolean;
}
