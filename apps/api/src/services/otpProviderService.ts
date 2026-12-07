import { env } from '../config/env.js';
import { BadRequestError } from '../errors/appError.js';
import { logger } from '../utils/logger.js';

export interface SendDinerOtpPayload {
  phoneE164: string;
  phoneMasked: string;
  otp: string;
  restaurantName: string;
  expiresInSeconds: number;
}

export interface SendDinerOtpResult {
  deliveryChannel: 'dev_console' | 'webhook' | 'disabled';
  devOtpHint?: string;
}

export class OtpProviderService {
  /**
   * Sends a 6-digit loyalty verification OTP through the configured SMS adapter.
   * Never logs or exposes plaintext OTP codes in production environments.
   */
  async sendOtp(payload: SendDinerOtpPayload): Promise<SendDinerOtpResult> {
    if (env.SMS_PROVIDER === 'disabled') {
      throw new BadRequestError(
        'Phone OTP delivery is currently disabled by server configuration',
        'OTP_DELIVERY_DISABLED',
      );
    }

    if (env.SMS_PROVIDER === 'webhook') {
      if (!env.SMS_WEBHOOK_URL) {
        throw new BadRequestError(
          'SMS_WEBHOOK_URL must be configured when SMS_PROVIDER=webhook',
          'OTP_DELIVERY_MISCONFIGURED',
        );
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (env.SMS_WEBHOOK_AUTH_TOKEN) {
        headers.Authorization = `Bearer ${env.SMS_WEBHOOK_AUTH_TOKEN}`;
      }

      const response = await fetch(env.SMS_WEBHOOK_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          phone: payload.phoneE164,
          otp: payload.otp,
          restaurantName: payload.restaurantName,
          expiresInSeconds: payload.expiresInSeconds,
          message: `Your ${payload.restaurantName} loyalty verification code is ${payload.otp}. Valid for ${Math.round(payload.expiresInSeconds / 60)} min.`,
        }),
        signal: AbortSignal.timeout(5000),
      });

      if (!response.ok) {
        logger.error(
          {
            status: response.status,
            phoneMasked: payload.phoneMasked,
            restaurantName: payload.restaurantName,
          },
          'SMS webhook provider rejected OTP delivery',
        );
        throw new BadRequestError(
          'Failed to dispatch SMS verification code. Please try again shortly.',
          'OTP_DELIVERY_FAILED',
        );
      }

      return { deliveryChannel: 'webhook' };
    }

    // dev_console adapter: mask phone in logs; expose OTP hint only in local non-test development
    logger.info(
      {
        phoneMasked: payload.phoneMasked,
        restaurantName: payload.restaurantName,
        ...(env.NODE_ENV === 'development' ? { otp: payload.otp } : {}),
      },
      'Dispatched diner loyalty OTP via dev_console adapter',
    );

    return {
      deliveryChannel: 'dev_console',
      ...(env.NODE_ENV === 'development' ? { devOtpHint: payload.otp } : {}),
    };
  }
}

export const otpProviderService = new OtpProviderService();
