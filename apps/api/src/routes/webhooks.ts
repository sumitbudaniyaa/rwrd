import { Router, type NextFunction, type Request, type Response } from 'express';
import { BadRequestError } from '../errors/appError.js';
import { orderService } from '../services/orderService.js';

export const webhooksRouter = Router();

/**
 * POST /api/v1/webhooks/razorpay
 * Authenticates server-to-server Razorpay webhooks via timing-safe HMAC-SHA256 verification
 * over exact raw HTTP body bytes, with idempotent event deduplication inside PostgreSQL RLS.
 */
webhooksRouter.post(
  '/webhooks/razorpay',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const requestWithRaw = req as Request & { rawBody?: Buffer };
      const rawBody = requestWithRaw.rawBody;
      if (!rawBody || rawBody.length === 0) {
        throw new BadRequestError('Webhook request body is empty');
      }

      const result = await orderService.handleRazorpayWebhook({
        rawBody,
        signatureHeader: req.header('x-razorpay-signature'),
        eventIdHeader: req.header('x-razorpay-event-id'),
      });

      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);
