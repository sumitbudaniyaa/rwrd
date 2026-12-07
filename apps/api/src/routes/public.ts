import { Router, type Request, type Response, type NextFunction } from 'express';
import { z } from 'zod';
import { eq, and } from 'drizzle-orm';
import { db } from '../db/index.js';
import { billingPlans } from '../db/schema/index.js';
import { QrTokenRepository } from '../repositories/qrTokenRepository.js';
import { StaffRepository } from '../repositories/staffRepository.js';
import { RestaurantRepository } from '../repositories/restaurantRepository.js';
import { TipIntentRepository } from '../repositories/tipIntentRepository.js';
import { ReviewTapRepository } from '../repositories/reviewTapRepository.js';
import { PageEventRepository } from '../repositories/pageEventRepository.js';
import { tableSessionRepository } from '../repositories/tableSessionRepository.js';
import { tableSessionService } from '../services/tableSessionService.js';
import { orderService } from '../services/orderService.js';
import { extractBearerToken, loyaltyService } from '../services/loyaltyService.js';
import {
  ForbiddenError,
  ModuleNotIncludedError,
  NotFoundError,
  ValidationError,
} from '../errors/appError.js';
import { entitlementService } from '../services/entitlementService.js';
import { decryptVpa } from '../services/crypto.js';
import { mediaStorageService } from '../services/mediaStorageService.js';
import {
  orderPlacementRateLimiter,
  otpRateLimiter,
  tipIntentRateLimiter,
} from '../middleware/rateLimiter.js';
import { logger } from '../utils/logger.js';
import {
  DietaryTypeSchema,
  MODULE_METADATA,
  type ResolveTokenResponse,
  type StaffPublic,
  type TipIntentResponse,
  CreateRazorpayOrderSchema,
  CreateTipIntentSchema,
  CreateWaiterCallPublicSchema,
  JoinTableSessionPublicSchema,
  PlacePublicOrderSchema,
  RequestDinerOtpSchema,
  ReviewTapRequestSchema,
  ToggleDinerFavoriteSchema,
  VerifyDinerOtpSchema,
  VerifyRazorpayPaymentSchema,
  buildUpiDeepLink,
} from '@tiptable/shared';

export const publicRouter = Router();

const qrTokenRepo = new QrTokenRepository();
const staffRepo = new StaffRepository();
const restaurantRepo = new RestaurantRepository();
const tipIntentRepo = new TipIntentRepository();
const reviewTapRepo = new ReviewTapRepository();
const pageEventRepo = new PageEventRepository();

function parseDeviceOs(userAgent?: string | null): string {
  if (!userAgent) return 'Other';
  if (/iPad|iPhone|iPod/.test(userAgent)) return 'iOS';
  if (/Android/.test(userAgent)) return 'Android';
  if (/Mac OS X|Macintosh/.test(userAgent)) return 'macOS';
  if (/Windows/.test(userAgent)) return 'Windows';
  if (/Linux/.test(userAgent)) return 'Linux';
  return 'Other';
}

/**
 * GET /api/v1/public/avatars/server-fallback.svg
 * Serves an SVG dummy profile avatar fallback for staff members without uploaded photos.
 */
publicRouter.get('/public/avatars/server-fallback.svg', (_req: Request, res: Response) => {
  const svg = `<svg viewBox="0 0 80 80" fill="none" xmlns="http://www.w3.org/2000/svg">
  <rect width="80" height="80" fill="#F5F5F4"/>
  <circle cx="40" cy="36" r="32" fill="#E7E5E4" fill-opacity="0.45"/>
  <path d="M16 74C16 61.8497 25.8497 52 38 52H42C54.1503 52 64 61.8497 64 74V80H16V74Z" fill="#A8A29E"/>
  <path d="M32 52L40 63L48 52H32Z" fill="#FAFAF9"/>
  <path d="M37 54.5L40 56.5L43 54.5L41.5 58.5L43 62.5L40 60.5L37 62.5L38.5 58.5L37 54.5Z" fill="#57534E"/>
  <path d="M35 44H45V53C45 53 42.5 54 40 54C37.5 54 35 53 35 53V44Z" fill="#D6D3D1"/>
  <ellipse cx="40" cy="33" rx="14" ry="16" fill="#78716C"/>
  <path d="M26 31C26 23.268 32.268 17 40 17C47.732 17 54 23.268 54 31C54 32.5 53.5 34 52.8 35.2C50.5 28.5 45.5 25.5 40 25.5C34.5 25.5 29.5 28.5 27.2 35.2C26.5 34 26 32.5 26 31Z" fill="#57534E"/>
</svg>`;
  res.setHeader('Content-Type', 'image/svg+xml');
  res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
  res.status(200).send(svg);
});

/**
 * GET /api/v1/public/media/:restaurantId/:filename
 * Streams EXIF-stripped WebP menu/catalog assets uploaded via admin media endpoint.
 */
publicRouter.get(
  '/public/media/:restaurantId/:filename',
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const restaurantId = req.params.restaurantId as string;
      const filename = req.params.filename as string;
      const object = await mediaStorageService.readMenuImage(restaurantId, filename);
      if (!object) {
        throw new NotFoundError('Media asset not found');
      }

      res.setHeader('Content-Type', object.contentType);
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.status(200).send(object.buffer);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/public/billing/plans
 * Returns active subscription pricing plans for prospective dining establishments and onboarding.
 */
publicRouter.get(
  '/public/billing/plans',
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const plans = await db
        .select({
          id: billingPlans.id,
          name: billingPlans.name,
          code: billingPlans.code,
          priceInr: billingPlans.priceInr,
          durationMonths: billingPlans.durationMonths,
          monthlyFeeInr: billingPlans.monthlyFeeInr,
          enabledModules: billingPlans.enabledModules,
          isCustom: billingPlans.isCustom,
        })
        .from(billingPlans)
        .where(and(eq(billingPlans.isActive, true), eq(billingPlans.isCustom, false)))
        .orderBy(billingPlans.durationMonths);

      res.status(200).json({ plans });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/public/billing/modules
 * Returns active modular pricing catalog and duration discounts for public/custom plan previews.
 */
publicRouter.get(
  '/public/billing/modules',
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const catalog = await entitlementService.getModuleCatalogAndDiscounts();
      res.status(200).json({
        modules: catalog.modules.filter((m) => m.isActive),
        durationDiscounts: catalog.durationDiscounts.filter((d) => d.isActive),
      });
    } catch (error) {
      next(error);
    }
  },
);

const TokenParamSchema = z.object({
  token: z.string().trim().min(1, 'Token is required'),
});

const RestaurantIdParamSchema = z.object({
  id: z.string().uuid('Invalid restaurant ID'),
});

/**
 * GET /api/v1/public/restaurants/token/:token
 * Resolves a public table QR token to retrieve restaurant branding and table data.
 */
publicRouter.get(
  '/public/restaurants/token/:token',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { token } = TokenParamSchema.parse(req.params);

      const resolved = await qrTokenRepo.findByToken(token);
      if (!resolved) {
        throw new NotFoundError(
          'QR code is invalid, disabled, or restaurant is not accepting visits',
          'TOKEN_NOT_FOUND',
        );
      }

      const { restaurant, table, enabledModules } = resolved;

      // Telemetry: Record qr_scan event asynchronously without blocking response failure
      try {
        await pageEventRepo.create(restaurant.id, {
          eventType: 'qr_scan',
          tableId: table?.id ?? null,
          deviceOs: parseDeviceOs(req.get('user-agent')),
        });
      } catch (err) {
        logger.warn({ err, restaurantId: restaurant.id }, 'Failed to record qr_scan page event');
      }

      const hasActiveStaff = await staffRepo.hasActiveStaff(restaurant.id);
      const tippingAllowed = enabledModules.includes('tipping');
      const reviewsAllowed = enabledModules.includes('reviews');
      const orderingAllowed = enabledModules.includes('ordering');

      let resolvedTablePayload: ResolveTokenResponse['table'] = null;
      if (table) {
        if (orderingAllowed && table.isActive) {
          const liveSession = await tableSessionRepository.findLiveByTable(restaurant.id, table.id);
          const effectiveStatus = tableSessionService.computeEffectiveStatus(
            table.isReserved,
            liveSession,
          );
          resolvedTablePayload = {
            id: table.id,
            tableNumber: table.tableNumber,
            section: table.sectionName,
            seats: table.seats,
            status: effectiveStatus,
            activeSession: liveSession
              ? {
                  id: liveSession.id,
                  status: liveSession.status,
                  partySize: liveSession.partySize,
                  openedAt: liveSession.openedAt,
                }
              : null,
          };
        } else {
          resolvedTablePayload = {
            id: table.id,
            tableNumber: table.tableNumber,
            section: table.sectionName,
          };
        }
      }

      const response: ResolveTokenResponse = {
        restaurant: {
          id: restaurant.id,
          name: restaurant.name,
          slug: restaurant.slug,
          logoUrl: restaurant.logoUrl,
          googleReviewUrl: reviewsAllowed ? restaurant.googleReviewUrl : null,
          tipPresets: (restaurant.tipPresets as number[]) || [20, 50, 100, 200],
          minTipInr: restaurant.minTipInr,
          maxTipInr: restaurant.maxTipInr,
          tippingEnabled: tippingAllowed ? restaurant.tippingEnabled : false,
          reviewsEnabled: reviewsAllowed ? restaurant.reviewsEnabled : false,
          enabledModules,
          hasActiveStaff,
        },
        table: resolvedTablePayload,
      };

      res.status(200).json(response);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/public/restaurants/:id/staff
 * Lists active waitstaff for diners to select and tip.
 * Invariant: VPAs and internal identifiers are NEVER exposed in this endpoint.
 */
publicRouter.get(
  '/public/restaurants/:id/staff',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id: restaurantId } = RestaurantIdParamSchema.parse(req.params);
      const tokenQuery = typeof req.query.token === 'string' ? req.query.token.trim() : undefined;

      const restaurant = await restaurantRepo.findActiveById(restaurantId);
      if (!restaurant) {
        throw new NotFoundError('Restaurant not found or inactive', 'RESTAURANT_NOT_FOUND');
      }

      if (!restaurant.enabledModules.includes('tipping')) {
        throw new ModuleNotIncludedError(MODULE_METADATA.tipping.label);
      }

      if (!restaurant.tippingEnabled) {
        throw new ForbiddenError(
          'Waitstaff tipping is currently disabled by this restaurant',
          'TIPPING_DISABLED',
        );
      }

      // Telemetry: Record staff_view event
      let tableId: string | null = null;
      if (tokenQuery) {
        try {
          const resolved = await qrTokenRepo.findByToken(tokenQuery);
          if (resolved && resolved.restaurant.id === restaurantId) {
            tableId = resolved.table?.id ?? null;
          }
        } catch {
          // Ignore invalid token resolution for telemetry table scoping
        }
      }

      try {
        await pageEventRepo.create(restaurantId, {
          eventType: 'staff_view',
          tableId,
          deviceOs: parseDeviceOs(req.get('user-agent')),
        });
      } catch (err) {
        logger.warn({ err, restaurantId }, 'Failed to record staff_view page event');
      }

      const activeStaff = await staffRepo.findActiveByRestaurant(restaurantId);

      // Map strictly to public DTO (VPAs are strictly excluded)
      const staff: StaffPublic[] = activeStaff.map((member) => ({
        id: member.id,
        displayName: member.displayName,
        roleLabel: member.roleLabel,
        photoUrl: member.photoUrl,
      }));

      res.status(200).json({ staff });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/public/tips/intent
 * Validates tip amount, resolves QR token, decrypts waiter VPA on-the-fly,
 * records the tip intent, and generates a formatted UPI deep link.
 * Protected by strict rate limiting.
 */
publicRouter.post(
  '/public/tips/intent',
  tipIntentRateLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { token, staffId, amountInr, deviceOs, deviceBrowser } = CreateTipIntentSchema.parse(
        req.body,
      );

      // 1. Resolve QR token to verify restaurant
      const resolved = await qrTokenRepo.findByToken(token);
      if (!resolved) {
        throw new NotFoundError('QR code is invalid or expired', 'TOKEN_NOT_FOUND');
      }

      const { restaurant, table, enabledModules } = resolved;

      if (!enabledModules.includes('tipping')) {
        throw new ModuleNotIncludedError(MODULE_METADATA.tipping.label);
      }

      if (!restaurant.tippingEnabled) {
        throw new ForbiddenError(
          'Waitstaff tipping is currently disabled by this restaurant',
          'TIPPING_DISABLED',
        );
      }

      // 2. Validate tip amount against restaurant-specific bounds
      if (amountInr < restaurant.minTipInr || amountInr > restaurant.maxTipInr) {
        throw new ValidationError(
          `Tip amount must be between ₹${restaurant.minTipInr} and ₹${restaurant.maxTipInr}`,
          [
            {
              name: 'amountInr',
              reason: `Tip amount must be between ₹${restaurant.minTipInr} and ₹${restaurant.maxTipInr}`,
            },
          ],
        );
      }

      // 3. Retrieve waiter within this tenant
      const staffMember = await staffRepo.findById(restaurant.id, staffId);
      if (!staffMember || !staffMember.isActive) {
        throw new NotFoundError(
          'Waitstaff member not found or is currently inactive',
          'STAFF_NOT_FOUND',
        );
      }

      // 4. Decrypt VPA
      const plainVpa = decryptVpa({
        ciphertext: staffMember.vpaEncrypted,
        iv: staffMember.vpaIv,
        tag: staffMember.vpaTag,
      });

      // 5. Build standardized UPI deep link
      const upiLink = buildUpiDeepLink({
        vpa: plainVpa,
        payeeName: staffMember.displayName,
        amountInr,
        transactionNote: `Tip for ${staffMember.displayName} at ${restaurant.name}`,
      });

      // 6. Record tip intent (status = 'initiated')
      const intent = await tipIntentRepo.create(restaurant.id, {
        staffId: staffMember.id,
        tableId: table?.id ?? null,
        amountInr,
        status: 'initiated',
        deviceOs: deviceOs ?? null,
        deviceBrowser: deviceBrowser ?? null,
      });

      const response: TipIntentResponse = {
        intentId: intent.id,
        upiLink,
        payeeName: staffMember.displayName,
        amountInr,
        restaurantName: restaurant.name,
      };

      res.status(201).json(response);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/public/restaurants/:id/review-tap
 * Records a customer tap on the "Review us on Google" button.
 * Unlocks restaurant analytics without holding or gating user reviews (compliant with Google policy).
 */
publicRouter.post(
  '/public/restaurants/:id/review-tap',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id: restaurantId } = RestaurantIdParamSchema.parse(req.params);
      const { token, source } = ReviewTapRequestSchema.parse(req.body);

      const restaurant = await restaurantRepo.findActiveById(restaurantId);
      if (!restaurant) {
        throw new NotFoundError('Restaurant not found or inactive', 'RESTAURANT_NOT_FOUND');
      }

      if (!restaurant.enabledModules.includes('reviews')) {
        throw new ModuleNotIncludedError(MODULE_METADATA.reviews.label);
      }

      if (!restaurant.reviewsEnabled) {
        throw new ForbiddenError(
          'Google review redirection is currently disabled by this restaurant',
          'REVIEWS_DISABLED',
        );
      }

      // Verify token belongs to this restaurant
      const resolved = await qrTokenRepo.findByToken(token);
      if (!resolved || resolved.restaurant.id !== restaurantId) {
        throw new ForbiddenError(
          'QR token does not match the designated restaurant',
          'TOKEN_MISMATCH',
        );
      }

      await reviewTapRepo.create(restaurantId, {
        tableId: resolved.table?.id ?? null,
        source,
      });

      res.status(204).send();
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/public/table-sessions/join
 * Idempotently opens or joins an active dining session for the table associated with the QR token.
 */
publicRouter.post(
  '/public/table-sessions/join',
  tipIntentRateLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const input = JoinTableSessionPublicSchema.parse(req.body);
      const result = await tableSessionService.joinPublicTableSession(input);
      res.status(result.created ? 201 : 200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/public/waiter-calls
 * Creates or deduplicates a diner waiter-call request for a table QR token.
 */
publicRouter.post(
  '/public/waiter-calls',
  tipIntentRateLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const input = CreateWaiterCallPublicSchema.parse(req.body);
      const result = await tableSessionService.createPublicWaiterCall(input);
      res.status(result.deduplicated ? 200 : 201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/public/waiter-calls/status?token=...
 * Returns active service call status and live session state for the diner's table.
 */
publicRouter.get(
  '/public/waiter-calls/status',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token =
        typeof req.query.token === 'string' && req.query.token.trim() !== ''
          ? req.query.token.trim()
          : '';
      if (!token) {
        throw new ValidationError('QR token query parameter is required');
      }
      const status = await tableSessionService.getPublicWaiterCallStatus(token);
      res.status(200).json(status);
    } catch (error) {
      next(error);
    }
  },
);

const OrderIdParamSchema = z.object({
  orderId: z.string().uuid('Invalid order ID'),
});

/**
 * GET /api/v1/public/restaurants/:id/menu
 * Returns diner-facing menu categories and items for ordering-enabled establishments.
 */
publicRouter.get(
  '/public/restaurants/:id/menu',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id: restaurantId } = RestaurantIdParamSchema.parse(req.params);
      const categoryId =
        typeof req.query.categoryId === 'string' && req.query.categoryId.trim() !== ''
          ? z.string().uuid('Invalid categoryId filter').parse(req.query.categoryId.trim())
          : undefined;
      const dietaryType =
        typeof req.query.dietaryType === 'string' && req.query.dietaryType.trim() !== ''
          ? DietaryTypeSchema.parse(req.query.dietaryType.trim())
          : undefined;
      const search =
        typeof req.query.search === 'string' && req.query.search.trim() !== ''
          ? req.query.search.trim()
          : undefined;
      const includeUnavailable = req.query.includeUnavailable === 'true';

      const catalog = await orderService.getPublicMenu(restaurantId, {
        categoryId,
        dietaryType,
        search,
        includeUnavailable,
      });

      res.status(200).json(catalog);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/public/orders
 * Validates QR token, recalculates prices + GST strictly server-side, deducts stock transactionally,
 * and enforces idempotency-key replay protection.
 */
publicRouter.post(
  '/public/orders',
  orderPlacementRateLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const input = PlacePublicOrderSchema.parse(req.body);
      const dinerToken = extractBearerToken(req.headers.authorization);
      const result = await orderService.placePublicOrder(input, dinerToken);
      res.status(result.idempotentReplay ? 200 : 201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/public/orders/session?token=...
 * Returns orders placed under the active dining session for a scanned table QR token.
 */
publicRouter.get(
  '/public/orders/session',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token =
        typeof req.query.token === 'string' && req.query.token.trim() !== ''
          ? req.query.token.trim()
          : '';
      if (!token) {
        throw new ValidationError('QR token query parameter is required');
      }
      const sessionOrders = await orderService.getPublicSessionOrders(token);
      res.status(200).json(sessionOrders);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/public/orders/:orderId?token=...
 * Returns order detail & live KDS status scoped strictly to the resolved table QR token.
 */
publicRouter.get(
  '/public/orders/:orderId',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { orderId } = OrderIdParamSchema.parse(req.params);
      const token =
        typeof req.query.token === 'string' && req.query.token.trim() !== ''
          ? req.query.token.trim()
          : '';
      if (!token) {
        throw new ValidationError('QR token query parameter is required');
      }
      const order = await orderService.getPublicOrderById(token, orderId);
      res.status(200).json({ order });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/public/orders/:orderId/payments/razorpay/create
 * Initiates (or reuses) a Razorpay payment order for an unpaid table food order.
 * Strictly separated from zero-fee peer-to-peer staff UPI tipping.
 */
publicRouter.post(
  '/public/orders/:orderId/payments/razorpay/create',
  orderPlacementRateLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { orderId } = OrderIdParamSchema.parse(req.params);
      const input = CreateRazorpayOrderSchema.parse(req.body);
      const checkout = await orderService.createPublicRazorpayOrder(orderId, input);
      res.status(200).json(checkout);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/public/orders/:orderId/payments/razorpay/verify
 * Performs timing-safe HMAC-SHA256 verification of the Razorpay Checkout callback
 * and captures the order payment atomically inside PostgreSQL RLS.
 */
publicRouter.post(
  '/public/orders/:orderId/payments/razorpay/verify',
  orderPlacementRateLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { orderId } = OrderIdParamSchema.parse(req.params);
      const input = VerifyRazorpayPaymentSchema.parse(req.body);
      const verification = await orderService.verifyPublicRazorpayPayment(orderId, input);
      res.status(200).json(verification);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/public/loyalty/overview?token=...
 * Returns restaurant loyalty program details, redeemable perks, and optional verified diner profile.
 */
publicRouter.get(
  '/public/loyalty/overview',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token =
        typeof req.query.token === 'string' && req.query.token.trim() !== ''
          ? req.query.token.trim()
          : '';
      if (!token) {
        throw new ValidationError('QR token query parameter is required');
      }
      const dinerToken = extractBearerToken(req.headers.authorization);
      const overview = await loyaltyService.getPublicOverview(token, dinerToken);
      res.status(200).json(overview);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/public/loyalty/otp/request
 * Requests an opt-in 6-digit phone verification OTP after requiring explicit DPDP Act 2023 consent.
 */
publicRouter.post(
  '/public/loyalty/otp/request',
  otpRateLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const input = RequestDinerOtpSchema.parse(req.body);
      const result = await loyaltyService.requestOtp(input, req.ip);
      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/public/loyalty/otp/verify
 * Verifies a 6-digit OTP challenge, creates or updates the restaurant-scoped diner profile,
 * syncs opt-in favorites, and returns a scoped diner JWT.
 */
publicRouter.post(
  '/public/loyalty/otp/verify',
  otpRateLimiter,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const input = VerifyDinerOtpSchema.parse(req.body);
      const result = await loyaltyService.verifyOtp(input);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/public/loyalty/me?token=...
 * Returns the authenticated diner's loyalty balance, favorites, and transaction ledger.
 */
publicRouter.get('/public/loyalty/me', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const token =
      typeof req.query.token === 'string' && req.query.token.trim() !== ''
        ? req.query.token.trim()
        : '';
    if (!token) {
      throw new ValidationError('QR token query parameter is required');
    }
    const dinerToken = extractBearerToken(req.headers.authorization);
    const profile = await loyaltyService.getAuthenticatedDinerProfile(token, dinerToken);
    res.status(200).json({ profile });
  } catch (error) {
    next(error);
  }
});

/**
 * POST /api/v1/public/loyalty/favorites/toggle
 * Toggles a restaurant menu item favorite on the verified diner profile.
 */
publicRouter.post(
  '/public/loyalty/favorites/toggle',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const input = ToggleDinerFavoriteSchema.parse(req.body);
      const dinerToken = extractBearerToken(req.headers.authorization);
      const result = await loyaltyService.toggleDinerFavorite(
        input.token,
        input.menuItemId,
        dinerToken,
      );
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

/**
 * DELETE /api/v1/public/loyalty/me?token=...
 * Executes DPDP Act 2023 self-service erasure of diner PII, favorites, OTP history, and loyalty wallet.
 */
publicRouter.delete(
  '/public/loyalty/me',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token =
        typeof req.query.token === 'string' && req.query.token.trim() !== ''
          ? req.query.token.trim()
          : '';
      if (!token) {
        throw new ValidationError('QR token query parameter is required');
      }
      const dinerToken = extractBearerToken(req.headers.authorization);
      const result = await loyaltyService.eraseAuthenticatedDinerProfile(token, dinerToken);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);
