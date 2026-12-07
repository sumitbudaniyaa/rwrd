import { describe, it, expect } from 'vitest';
import {
  calculateOrderPricing,
  computeEqualSplitShares,
  computeItemSplitAmountPaise,
  computeOrderLineTotalPaise,
  computeOrderPaymentBalances,
  PlacePublicOrderSchema,
  PlaceStaffOrderSchema,
  CreateRazorpayOrderSchema,
  RecordSplitPaymentsSchema,
  VerifyRazorpayPaymentSchema,
  ALLOWED_ORDER_STATUS_TRANSITIONS,
} from '../src/index.js';

describe('Order Schemas & Pricing Helpers (M9-T01)', () => {
  it('computes line totals accurately in integer paise without floating-point drift', () => {
    const result = computeOrderLineTotalPaise(
      29900,
      [
        { priceDeltaPaise: 4500, quantity: 2 },
        { priceDeltaPaise: 2500, quantity: 1 },
      ],
      3,
    );

    expect(result.modifiersTotalPaise).toBe(11500);
    expect(result.lineTotalPaise).toBe((29900 + 11500) * 3);
  });

  it('splits GST cleanly into CGST + SGST so cgst + sgst always equals taxPaise', () => {
    // 5% (500 bps) on ₹201 (20100 paise) -> 1005 paise odd tax amount -> 502 CGST + 503 SGST
    const pricing = calculateOrderPricing([20100], 500, 0);
    expect(pricing.subtotalPaise).toBe(20100);
    expect(pricing.taxPaise).toBe(1005);
    expect(pricing.cgstPaise).toBe(502);
    expect(pricing.sgstPaise).toBe(503);
    expect(pricing.cgstPaise + pricing.sgstPaise).toBe(pricing.taxPaise);
    expect(pricing.totalPaise).toBe(21105);
  });

  it('clamps discounts so totals never drop below zero', () => {
    const pricing = calculateOrderPricing([10000], 500, 999999);
    expect(pricing.discountPaise).toBe(10500);
    expect(pricing.totalPaise).toBe(0);
  });

  it('validates public and staff order schemas and rejects malformed idempotency keys', () => {
    const validPublic = PlacePublicOrderSchema.parse({
      token: 'qr-table-1',
      idempotencyKey: 'diner-order-01928374',
      paymentMode: 'counter',
      items: [
        {
          menuItemId: '11111111-1111-4111-8111-111111111111',
          quantity: 2,
          selectedModifiers: [
            { modifierOptionId: '22222222-2222-4222-8222-222222222222', quantity: 1 },
          ],
        },
      ],
    });
    expect(validPublic.orderType).toBe('dine_in');

    const badKey = PlacePublicOrderSchema.safeParse({
      token: 'qr-table-1',
      idempotencyKey: 'short',
      items: [{ menuItemId: '11111111-1111-4111-8111-111111111111', quantity: 1 }],
    });
    expect(badKey.success).toBe(false);

    const dineInMissingTable = PlaceStaffOrderSchema.safeParse({
      orderType: 'dine_in',
      idempotencyKey: 'waiter-key-123456',
      items: [{ menuItemId: '11111111-1111-4111-8111-111111111111', quantity: 1 }],
    });
    expect(dineInMissingTable.success).toBe(false);
  });

  it('defines terminal served and cancelled order states', () => {
    expect(ALLOWED_ORDER_STATUS_TRANSITIONS.served).toEqual([]);
    expect(ALLOWED_ORDER_STATUS_TRANSITIONS.cancelled).toEqual([]);
    expect(ALLOWED_ORDER_STATUS_TRANSITIONS.pending).toContain('confirmed');
  });

  it('validates Razorpay checkout initiation and verification payloads', () => {
    const createParsed = CreateRazorpayOrderSchema.parse({ token: 'qr-table-9' });
    expect(createParsed.token).toBe('qr-table-9');

    const verifyParsed = VerifyRazorpayPaymentSchema.parse({
      token: 'qr-table-9',
      razorpayOrderId: 'order_QzAbc12345',
      razorpayPaymentId: 'pay_QzDef67890',
      razorpaySignature: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });
    expect(verifyParsed.razorpayOrderId).toBe('order_QzAbc12345');

    const badVerify = VerifyRazorpayPaymentSchema.safeParse({
      token: 'qr-table-9',
      razorpayOrderId: 'ok_order',
      razorpayPaymentId: 'ok_pay',
      razorpaySignature: 'short',
    });
    expect(badVerify.success).toBe(false);
  });

  it('computes equal and item-wise bill splits in integer paise with exact total conservation', () => {
    const shares = computeEqualSplitShares(10001, 3);
    expect(shares).toEqual([3334, 3334, 3333]);
    expect(shares.reduce((a, b) => a + b, 0)).toBe(10001);

    const itemShare = computeItemSplitAmountPaise({
      orderSubtotalPaise: 100000,
      orderTotalPaise: 105000,
      alreadyPaidPaise: 0,
      selectedItems: [{ lineTotalPaise: 40000, itemQuantity: 2, splitQuantity: 1 }],
    });
    expect(itemShare).toBe(21000);

    const balances = computeOrderPaymentBalances(105000, [
      { status: 'captured', amountPaise: 21000 },
      { status: 'pending', amountPaise: 84000 },
    ]);
    expect(balances).toEqual({ paidPaise: 21000, remainingPaise: 84000 });

    const parsedSplit = RecordSplitPaymentsSchema.parse({
      mode: 'equal',
      payments: [
        { provider: 'counter_cash', amountPaise: 52500, splitLabel: 'Guest 1' },
        { provider: 'counter_upi', amountPaise: 52500, splitLabel: 'Guest 2' },
      ],
    });
    expect(parsedSplit.payments).toHaveLength(2);
  });
});
