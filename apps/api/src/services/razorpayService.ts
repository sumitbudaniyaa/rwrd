import crypto from 'node:crypto';
import { CURRENCY } from '@tiptable/shared';
import { env } from '../config/env.js';
import { BadGatewayError, ServiceUnavailableError, ValidationError } from '../errors/appError.js';
import { logger } from '../utils/logger.js';

export interface CreateGatewayOrderParams {
  amountPaise: number;
  currency?: string | undefined;
  receipt: string;
  notes?: Record<string, string> | undefined;
}

export interface RazorpayGatewayOrderResult {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
  status: string;
}

const HEX_SHA256_REGEX = /^[0-9a-f]{64}$/i;

function timingSafeHexCompare(expectedHex: string, candidateHex: string | undefined): boolean {
  if (!candidateHex) {
    return false;
  }
  const normalizedCandidate = candidateHex.trim().toLowerCase();
  if (!HEX_SHA256_REGEX.test(normalizedCandidate)) {
    return false;
  }
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'utf8');
  const candidateBuf = Buffer.from(normalizedCandidate, 'utf8');
  if (expectedBuf.length !== candidateBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, candidateBuf);
}

export class RazorpayService {
  isCheckoutConfigured(): boolean {
    return Boolean(env.RAZORPAY_KEY_ID?.trim() && env.RAZORPAY_KEY_SECRET?.trim());
  }

  isWebhookConfigured(): boolean {
    return Boolean(env.RAZORPAY_WEBHOOK_SECRET?.trim());
  }

  getPublicKeyId(): string {
    const keyId = env.RAZORPAY_KEY_ID?.trim();
    const keySecret = env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret) {
      throw new ServiceUnavailableError(
        'Online Razorpay checkout is not configured for this environment.',
        'PAYMENT_GATEWAY_NOT_CONFIGURED',
      );
    }
    return keyId;
  }

  private getRequiredCredentials(): { keyId: string; keySecret: string; apiBaseUrl: string } {
    const keyId = env.RAZORPAY_KEY_ID?.trim();
    const keySecret = env.RAZORPAY_KEY_SECRET?.trim();
    if (!keyId || !keySecret) {
      throw new ServiceUnavailableError(
        'Online Razorpay checkout is not configured for this environment.',
        'PAYMENT_GATEWAY_NOT_CONFIGURED',
      );
    }
    return {
      keyId,
      keySecret,
      apiBaseUrl: env.RAZORPAY_API_BASE_URL.replace(/\/+$/, ''),
    };
  }

  /**
   * Creates an authoritative integer-paise payment order on Razorpay Orders API.
   * Strictly isolated from non-custodial 0%-cut P2P waitstaff UPI tip intents.
   */
  async createOrder(params: CreateGatewayOrderParams): Promise<RazorpayGatewayOrderResult> {
    if (!Number.isInteger(params.amountPaise) || params.amountPaise <= 0) {
      throw new ValidationError('Online payment order amount must be a positive integer in paise');
    }

    const { keyId, keySecret, apiBaseUrl } = this.getRequiredCredentials();
    const currency = params.currency ?? CURRENCY;
    const authToken = Buffer.from(`${keyId}:${keySecret}`, 'utf8').toString('base64');

    let response: Response;
    try {
      response = await fetch(`${apiBaseUrl}/orders`, {
        method: 'POST',
        headers: {
          Authorization: `Basic ${authToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          amount: params.amountPaise,
          currency,
          receipt: params.receipt.slice(0, 40),
          notes: params.notes ?? {},
        }),
      });
    } catch (err) {
      logger.error({ err, receipt: params.receipt }, 'Network failure calling Razorpay Orders API');
      throw new BadGatewayError(
        'Unable to reach online payment gateway. Please retry or pay at counter.',
      );
    }

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      logger.warn(
        { status: response.status, receipt: params.receipt, body: errorText.slice(0, 300) },
        'Razorpay Orders API rejected order creation',
      );
      throw new BadGatewayError('Online payment gateway rejected checkout creation.');
    }

    const data = (await response.json()) as Partial<RazorpayGatewayOrderResult>;
    if (!data.id || typeof data.id !== 'string') {
      throw new BadGatewayError('Invalid response received from online payment gateway');
    }

    return {
      id: data.id,
      amount: typeof data.amount === 'number' ? data.amount : params.amountPaise,
      currency: typeof data.currency === 'string' ? data.currency : currency,
      receipt: typeof data.receipt === 'string' ? data.receipt : params.receipt,
      status: typeof data.status === 'string' ? data.status : 'created',
    };
  }

  /**
   * Timing-safe HMAC-SHA256 verification for Razorpay Checkout client callback:
   * HMAC_SHA256(`${razorpay_order_id}|${razorpay_payment_id}`, RAZORPAY_KEY_SECRET) === razorpay_signature.
   */
  verifyCheckoutSignature(params: {
    razorpayOrderId: string;
    razorpayPaymentId: string;
    razorpaySignature: string;
  }): boolean {
    const { keySecret } = this.getRequiredCredentials();
    const expectedHex = crypto
      .createHmac('sha256', keySecret)
      .update(`${params.razorpayOrderId}|${params.razorpayPaymentId}`)
      .digest('hex');

    return timingSafeHexCompare(expectedHex, params.razorpaySignature);
  }

  /**
   * Timing-safe HMAC-SHA256 verification for server-to-server Razorpay webhooks over exact raw body bytes.
   */
  verifyWebhookSignature(rawBody: Buffer | string, signatureHeader: string | undefined): boolean {
    const webhookSecret = env.RAZORPAY_WEBHOOK_SECRET?.trim();
    if (!webhookSecret) {
      throw new ServiceUnavailableError(
        'Razorpay webhook secret is not configured for this environment.',
        'PAYMENT_GATEWAY_NOT_CONFIGURED',
      );
    }

    const expectedHex = crypto.createHmac('sha256', webhookSecret).update(rawBody).digest('hex');

    return timingSafeHexCompare(expectedHex, signatureHeader);
  }
}

export const razorpayService = new RazorpayService();
