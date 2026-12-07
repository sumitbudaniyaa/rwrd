import { Router, type Request, type Response, type NextFunction } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { eq, and } from 'drizzle-orm';
import { authService } from '../services/authService.js';
import { auditService } from '../services/auditService.js';
import { branchRepository } from '../repositories/branchRepository.js';
import { staffRepository } from '../repositories/staffRepository.js';
import { RESTAURANT_OWNER_ROLES, requireAuth, requireRole } from '../middleware/rbac.js';
import { db } from '../db/index.js';
import { withSystemContext, withTenantContext } from '../db/rls.js';
import {
  restaurantUsers,
  restaurants,
  qrTokens,
  billingPlans,
  subscriptions,
  invoices,
} from '../db/schema/index.js';
import {
  UnauthorizedError,
  ConflictError,
  NotFoundError,
  ForbiddenError,
} from '../errors/appError.js';
import { hashPassword, generateSecureToken } from '../utils/authCrypto.js';
import { entitlementService } from '../services/entitlementService.js';
import {
  normalizeEnabledModules,
  OnboardingPayRequestSchema,
  PlanDurationMonthsSchema,
  CustomModulesArraySchema,
  ShiftPinLoginSchema,
} from '@tiptable/shared';

export const authAdminRouter = Router();

const LoginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(128, 'Password must be at most 128 characters'),
});

const RegisterSchema = z.object({
  restaurantName: z
    .string()
    .trim()
    .min(2, 'Restaurant name must be at least 2 characters')
    .max(100),
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(100),
  email: z.string().trim().email('Valid work email is required').toLowerCase(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128, 'Password must be at most 128 characters'),
});

const MfaChallengeSchema = z.object({
  tempToken: z.string().min(1),
  code: z.string().min(1),
  isRecoveryCode: z.boolean().optional().default(false),
});

/**
 * POST /api/v1/admin/auth/login
 */
authAdminRouter.post(
  '/admin/auth/login',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password } = LoginSchema.parse(req.body);
      const metadata = {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      };

      const result = await authService.loginAdmin(email, password, metadata);

      if (result.mfaRequired) {
        res.status(200).json({
          mfaRequired: true,
          tempToken: result.tempToken,
          user: result.user,
        });
        return;
      }

      // Set rotating refresh token in httpOnly, secure, SameSite=Strict cookie
      res.cookie(
        'tiptable_admin_rf',
        result.tokens!.refreshToken,
        authService.getCookieOptions('admin'),
      );

      res.status(200).json({
        mfaRequired: false,
        accessToken: result.tokens!.accessToken,
        expiresInSeconds: result.tokens!.expiresInSeconds,
        user: result.user,
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/auth/pin-login
 * Authenticates floor, kitchen, or manager users using tenant slug + identifier + shift PIN.
 */
authAdminRouter.post(
  '/admin/auth/pin-login',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { restaurantSlug, identifier, pin } = ShiftPinLoginSchema.parse(req.body);
      const metadata = {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      };

      const result = await authService.loginAdminByPin(restaurantSlug, identifier, pin, metadata);

      res.cookie(
        'tiptable_admin_rf',
        result.tokens!.refreshToken,
        authService.getCookieOptions('admin'),
      );

      res.status(200).json({
        mfaRequired: false,
        accessToken: result.tokens!.accessToken,
        expiresInSeconds: result.tokens!.expiresInSeconds,
        user: result.user,
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/auth/register
 * Self-service registration for a restaurant and its single admin account.
 */
authAdminRouter.post(
  '/admin/auth/register',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { restaurantName, fullName, email, password } = RegisterSchema.parse(req.body);

      const passwordHash = await hashPassword(password);

      // Verify uniqueness & create restaurant, root QR token, and single admin user atomically
      await withSystemContext('admin_register_tenant', async (tx) => {
        // Check if email already registered
        const [existingUser] = await tx
          .select({ id: restaurantUsers.id })
          .from(restaurantUsers)
          .where(eq(restaurantUsers.email, email))
          .limit(1);

        if (existingUser) {
          throw new ConflictError('An account with this email address already exists');
        }

        // Generate base slug
        let baseSlug = restaurantName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');
        if (!baseSlug) baseSlug = 'restaurant';

        // Ensure slug uniqueness; append random suffix if collision
        let slug = baseSlug;
        const [existingSlug] = await tx
          .select({ id: restaurants.id })
          .from(restaurants)
          .where(eq(restaurants.slug, slug))
          .limit(1);

        if (existingSlug) {
          slug = `${baseSlug}-${randomBytes(2).toString('hex')}`;
        }

        const [createdRestaurant] = await tx
          .insert(restaurants)
          .values({
            name: restaurantName,
            slug,
            googleReviewUrl: '',
            tipPresets: [20, 50, 100, 200],
            minTipInr: 10,
            maxTipInr: 5000,
            tippingEnabled: false,
            reviewsEnabled: false,
            adminLayout: 'pill',
            isActive: true,
            isSuspended: false,
          })
          .returning();

        if (!createdRestaurant) {
          throw new Error('Failed to create restaurant record');
        }

        // Provision initial root QR token
        const rootQrToken = generateSecureToken(16);
        await tx.insert(qrTokens).values({
          restaurantId: createdRestaurant.id,
          token: rootQrToken,
          tableId: null,
          isActive: true,
        });

        // Register the single restaurant admin
        await tx.insert(restaurantUsers).values({
          restaurantId: createdRestaurant.id,
          email,
          passwordHash,
          fullName,
          role: 'admin',
          isActive: true,
        });
      });

      // Automatically log the newly registered admin in
      const metadata = {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      };

      const result = await authService.loginAdmin(email, password, metadata);

      if (result.tokens) {
        res.cookie(
          'tiptable_admin_rf',
          result.tokens.refreshToken,
          authService.getCookieOptions('admin'),
        );
      }

      res.status(201).json({
        message: 'Restaurant account created successfully',
        accessToken: result.tokens?.accessToken,
        expiresInSeconds: result.tokens?.expiresInSeconds,
        user: result.user,
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/auth/mfa/challenge
 */
authAdminRouter.post(
  '/admin/auth/mfa/challenge',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { tempToken, code, isRecoveryCode } = MfaChallengeSchema.parse(req.body);
      const metadata = {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      };

      const { tokens, user } = await authService.verifyAdminMfa(
        tempToken,
        code,
        isRecoveryCode,
        metadata,
      );

      res.cookie('tiptable_admin_rf', tokens.refreshToken, authService.getCookieOptions('admin'));

      res.status(200).json({
        accessToken: tokens.accessToken,
        expiresInSeconds: tokens.expiresInSeconds,
        user,
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/auth/refresh
 */
authAdminRouter.post(
  '/admin/auth/refresh',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rawRefreshToken = req.cookies?.tiptable_admin_rf;
      if (!rawRefreshToken) {
        throw new UnauthorizedError('Missing refresh token cookie');
      }

      const metadata = {
        ipAddress: req.ip,
        userAgent: req.get('user-agent'),
      };

      const tokens = await authService.rotateRefreshToken(rawRefreshToken, 'admin', metadata);

      res.cookie('tiptable_admin_rf', tokens.refreshToken, authService.getCookieOptions('admin'));

      res.status(200).json({
        accessToken: tokens.accessToken,
        expiresInSeconds: tokens.expiresInSeconds,
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/auth/logout
 */
authAdminRouter.post(
  '/admin/auth/logout',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const rawRefreshToken = req.cookies?.tiptable_admin_rf;
      if (rawRefreshToken) {
        await authService.logout(rawRefreshToken);
      }

      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { maxAge: _unused, ...clearOptions } = authService.getCookieOptions('admin');
      res.clearCookie('tiptable_admin_rf', clearOptions);
      res.status(200).json({ message: 'Logged out successfully' });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/auth/logout-all
 */
authAdminRouter.post(
  '/admin/auth/logout-all',
  requireAuth('admin'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (req.user?.id) {
        await authService.logoutAll(req.user.id);
      }

      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { maxAge: _unused, ...clearOptions } = authService.getCookieOptions('admin');
      res.clearCookie('tiptable_admin_rf', clearOptions);
      res.status(200).json({ message: 'All active sessions terminated successfully' });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * GET /api/v1/admin/auth/me
 */
authAdminRouter.get(
  '/admin/auth/me',
  requireAuth('admin'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      let userProfile: {
        id: string;
        email: string | null;
        staffCode?: string | null;
        fullName: string;
        role: string;
        restaurantId: string;
        totpEnabled: boolean;
      };

      let restaurantData: {
        id: string;
        name: string;
        slug: string;
        logoUrl: string | null;
        googleReviewUrl: string;
        tippingEnabled: boolean;
        reviewsEnabled: boolean;
        enabledModules?: ReturnType<typeof normalizeEnabledModules>;
        adminLayout: string;
        hasActiveStaff: boolean;
      };

      const runInAuthRls = <T>(fn: (executor: typeof db) => Promise<T>): Promise<T> =>
        req.user?.restaurantId
          ? withTenantContext(req.user.restaurantId, fn)
          : withSystemContext('admin_me_lookup', fn);

      const [record] = await runInAuthRls((executor) =>
        executor
          .select({
            user: restaurantUsers,
            restaurant: restaurants,
          })
          .from(restaurantUsers)
          .innerJoin(restaurants, eq(restaurantUsers.restaurantId, restaurants.id))
          .where(eq(restaurantUsers.id, req.user!.id))
          .limit(1),
      );

      if (
        record &&
        record.user.isActive &&
        !record.user.deletedAt &&
        record.restaurant.isActive &&
        !record.restaurant.isSuspended
      ) {
        userProfile = {
          id: record.user.id,
          email: record.user.email,
          staffCode: record.user.staffCode ?? null,
          fullName: record.user.fullName,
          role: record.user.role,
          restaurantId: record.restaurant.id,
          totpEnabled: record.user.totpEnabled,
        };
        const hasActiveStaff = await staffRepository.hasActiveStaff(record.restaurant.id);
        const hasReviewUrl = Boolean(
          record.restaurant.googleReviewUrl && record.restaurant.googleReviewUrl.trim().length > 0,
        );
        restaurantData = {
          id: record.restaurant.id,
          name: record.restaurant.name,
          slug: record.restaurant.slug,
          logoUrl: record.restaurant.logoUrl,
          googleReviewUrl: record.restaurant.googleReviewUrl,
          tippingEnabled: hasActiveStaff ? record.restaurant.tippingEnabled : false,
          reviewsEnabled: hasReviewUrl ? record.restaurant.reviewsEnabled : false,
          adminLayout: record.restaurant.adminLayout || 'pill',
          hasActiveStaff,
        };
      } else if (!req.user?.isImpersonated && req.user?.restaurantId) {
        const [homeUser] = await withSystemContext('admin_me_switched_user_lookup', (executor) =>
          executor
            .select()
            .from(restaurantUsers)
            .where(eq(restaurantUsers.id, req.user!.id))
            .limit(1),
        );

        const switchedBranch =
          homeUser && homeUser.isActive && !homeUser.deletedAt
            ? await branchRepository.verifySwitchedBranchMembership(
                homeUser.id,
                req.user.restaurantId,
              )
            : null;

        if (!homeUser || !switchedBranch) {
          throw new UnauthorizedError('Branch access revoked or restaurant suspended');
        }

        userProfile = {
          id: homeUser.id,
          email: homeUser.email,
          staffCode: homeUser.staffCode ?? null,
          fullName: homeUser.fullName,
          role: switchedBranch.role,
          restaurantId: switchedBranch.restaurant.id,
          totpEnabled: homeUser.totpEnabled,
        };
        const hasActiveStaff = await staffRepository.hasActiveStaff(switchedBranch.restaurant.id);
        const hasReviewUrl = Boolean(
          switchedBranch.restaurant.googleReviewUrl &&
          switchedBranch.restaurant.googleReviewUrl.trim().length > 0,
        );
        restaurantData = {
          id: switchedBranch.restaurant.id,
          name: switchedBranch.restaurant.name,
          slug: switchedBranch.restaurant.slug,
          logoUrl: switchedBranch.restaurant.logoUrl,
          googleReviewUrl: switchedBranch.restaurant.googleReviewUrl,
          tippingEnabled: hasActiveStaff ? switchedBranch.restaurant.tippingEnabled : false,
          reviewsEnabled: hasReviewUrl ? switchedBranch.restaurant.reviewsEnabled : false,
          adminLayout: switchedBranch.restaurant.adminLayout || 'pill',
          hasActiveStaff,
        };
      } else if (req.user?.isImpersonated && req.user.restaurantId) {
        const [targetRest] = await withTenantContext(req.user.restaurantId, (executor) =>
          executor
            .select()
            .from(restaurants)
            .where(eq(restaurants.id, req.user!.restaurantId!))
            .limit(1),
        );

        if (!targetRest || !targetRest.isActive || targetRest.isSuspended) {
          throw new UnauthorizedError('Restaurant account not found or suspended');
        }

        userProfile = {
          id: req.user.id,
          email: req.user.impersonatorEmail || 'support@glup.in',
          staffCode: null,
          fullName: 'Platform Support Staff',
          role: 'admin',
          restaurantId: targetRest.id,
          totpEnabled: false,
        };

        const hasActiveStaff = await staffRepository.hasActiveStaff(targetRest.id);
        const hasReviewUrl = Boolean(
          targetRest.googleReviewUrl && targetRest.googleReviewUrl.trim().length > 0,
        );
        restaurantData = {
          id: targetRest.id,
          name: targetRest.name,
          slug: targetRest.slug,
          logoUrl: targetRest.logoUrl,
          googleReviewUrl: targetRest.googleReviewUrl,
          tippingEnabled: hasActiveStaff ? targetRest.tippingEnabled : false,
          reviewsEnabled: hasReviewUrl ? targetRest.reviewsEnabled : false,
          adminLayout: targetRest.adminLayout || 'pill',
          hasActiveStaff,
        };
      } else {
        throw new UnauthorizedError('Restaurant account not found, inactive, or suspended');
      }

      const planInfo = userProfile.restaurantId
        ? await authService.getRestaurantSubscriptionStatus(userProfile.restaurantId)
        : {
            hasActivePlan: false,
            enabledModules: [],
            subscriptionStatus: 'unpaid',
            inGracePeriod: false,
            currentPeriodEnd: null,
            gracePeriodEndsAt: null,
            lastPlanId: null,
          };

      if (restaurantData) {
        const tippingAllowed = planInfo.enabledModules.includes('tipping');
        const reviewsAllowed = planInfo.enabledModules.includes('reviews');
        restaurantData = {
          ...restaurantData,
          tippingEnabled: tippingAllowed ? Boolean(restaurantData.tippingEnabled) : false,
          reviewsEnabled: reviewsAllowed ? Boolean(restaurantData.reviewsEnabled) : false,
          enabledModules: planInfo.enabledModules,
        };
      }

      res.status(200).json({
        user: {
          ...userProfile,
          hasActivePlan: req.user?.isImpersonated ? true : planInfo.hasActivePlan,
          enabledModules: planInfo.enabledModules,
          subscriptionStatus: req.user?.isImpersonated ? 'active' : planInfo.subscriptionStatus,
          inGracePeriod: req.user?.isImpersonated ? false : planInfo.inGracePeriod,
          currentPeriodEnd: req.user?.isImpersonated ? null : planInfo.currentPeriodEnd,
          gracePeriodEndsAt: req.user?.isImpersonated ? null : planInfo.gracePeriodEndsAt,
          lastPlanId: req.user?.isImpersonated ? null : planInfo.lastPlanId,
        },
        restaurant: restaurantData,
        impersonation: req.user?.isImpersonated
          ? {
              isImpersonated: true,
              impersonatorId: req.user.impersonatorId,
              impersonatorEmail: req.user.impersonatorEmail,
            }
          : undefined,
      });
    } catch (error) {
      next(error);
    }
  },
);

const QuoteCustomPlanSchema = z.object({
  modules: CustomModulesArraySchema,
  durationMonths: PlanDurationMonthsSchema,
});

/**
 * GET /api/v1/admin/billing/modules
 * Returns active module pricing catalog & duration discounts for onboarding/renewal plan builder.
 */
authAdminRouter.get(
  '/admin/billing/modules',
  requireAuth('admin'),
  requireRole(RESTAURANT_OWNER_ROLES),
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

/**
 * POST /api/v1/admin/billing/quote
 * Computes authoritative server-side pricing for a custom combination of modules and duration.
 */
authAdminRouter.post(
  '/admin/billing/quote',
  requireAuth('admin'),
  requireRole(RESTAURANT_OWNER_ROLES),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { modules, durationMonths } = QuoteCustomPlanSchema.parse(req.body);
      const quote = await entitlementService.quoteCustomPlan(modules, durationMonths);
      res.status(200).json({ quote });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * POST /api/v1/admin/billing/onboarding/pay
 * Completes onboarding or renewal via either a preset billing planId OR custom module selection.
 */
authAdminRouter.post(
  '/admin/billing/onboarding/pay',
  requireAuth('admin'),
  requireRole(RESTAURANT_OWNER_ROLES),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsedPayload = OnboardingPayRequestSchema.parse(req.body);
      const restaurantId = req.user!.restaurantId;
      if (!restaurantId) {
        throw new ForbiddenError('Restaurant context is required');
      }

      let resolvedPlanId: string | null = null;
      let resolvedPlanName: string;
      let resolvedPriceInr: number;
      let resolvedMonthlyFeeInr: number;
      let resolvedDurationMonths: number;
      let resolvedModules = normalizeEnabledModules([]);
      let customPlanName: string | null = null;
      let customPriceInr: number | null = null;
      let customMonthlyFeeInr: number | null = null;
      let customDurationMonths: number | null = null;

      if ('planId' in parsedPayload) {
        const [plan] = await db
          .select()
          .from(billingPlans)
          .where(and(eq(billingPlans.id, parsedPayload.planId), eq(billingPlans.isActive, true)))
          .limit(1);

        if (!plan) {
          throw new NotFoundError('Selected billing plan is not found or inactive');
        }

        resolvedPlanId = plan.id;
        resolvedPlanName = plan.name;
        resolvedPriceInr = plan.priceInr;
        resolvedMonthlyFeeInr =
          plan.monthlyFeeInr ?? Math.max(1, Math.round(plan.priceInr / (plan.durationMonths || 1)));
        resolvedDurationMonths = plan.durationMonths;
        resolvedModules = normalizeEnabledModules(plan.enabledModules ?? ['tipping', 'reviews']);
      } else {
        const quote = await entitlementService.quoteCustomPlan(
          parsedPayload.modules,
          parsedPayload.durationMonths,
        );
        resolvedPlanId = null;
        resolvedPlanName = entitlementService.buildCustomPlanName(quote.modules);
        resolvedPriceInr = quote.totalPriceInr;
        resolvedMonthlyFeeInr = quote.effectiveMonthlyInr;
        resolvedDurationMonths = quote.durationMonths;
        resolvedModules = quote.modules;
        customPlanName = resolvedPlanName;
        customPriceInr = quote.totalPriceInr;
        customMonthlyFeeInr = quote.effectiveMonthlyInr;
        customDurationMonths = quote.durationMonths;
      }

      const now = new Date();
      const currentPeriodEnd = new Date(now);
      currentPeriodEnd.setMonth(currentPeriodEnd.getMonth() + resolvedDurationMonths);

      await withTenantContext(restaurantId, async (tx) => {
        const [existingSub] = await tx
          .select({ id: subscriptions.id })
          .from(subscriptions)
          .where(eq(subscriptions.restaurantId, restaurantId))
          .limit(1);

        let subId: string;
        if (existingSub) {
          subId = existingSub.id;
          await tx
            .update(subscriptions)
            .set({
              planId: resolvedPlanId,
              enabledModules: resolvedModules,
              customPlanName,
              customPriceInr,
              customMonthlyFeeInr,
              customDurationMonths,
              status: 'active',
              currentPeriodStart: now,
              currentPeriodEnd,
              updatedAt: now,
            })
            .where(eq(subscriptions.id, existingSub.id));
        } else {
          const [newSub] = await tx
            .insert(subscriptions)
            .values({
              restaurantId,
              planId: resolvedPlanId,
              enabledModules: resolvedModules,
              customPlanName,
              customPriceInr,
              customMonthlyFeeInr,
              customDurationMonths,
              status: 'active',
              currentPeriodStart: now,
              currentPeriodEnd,
            })
            .returning();
          subId = newSub!.id;
        }

        // Activate restaurant tenant and ensure experience toggles respect contracted modules
        const restaurantUpdate: Record<string, unknown> = {
          isActive: true,
          updatedAt: now,
        };
        if (!resolvedModules.includes('tipping')) {
          restaurantUpdate.tippingEnabled = false;
        }
        if (!resolvedModules.includes('reviews')) {
          restaurantUpdate.reviewsEnabled = false;
        }

        await tx.update(restaurants).set(restaurantUpdate).where(eq(restaurants.id, restaurantId));

        const invoiceNumber = `INV-${Date.now().toString().slice(-6)}-${generateSecureToken(4).toUpperCase()}`;
        await tx.insert(invoices).values({
          restaurantId,
          subscriptionId: subId,
          invoiceNumber,
          amountInr: resolvedPriceInr,
          status: 'paid',
          dueDate: now.toISOString().slice(0, 10),
          paidAt: now,
        });

        await auditService.record({
          restaurantId,
          actorId: req.user!.id,
          actorType: 'restaurant_user',
          action: 'SUBSCRIPTION_ACTIVATED',
          entityType: 'subscription',
          entityId: subId,
          afterState: {
            planId: resolvedPlanId,
            planName: resolvedPlanName,
            priceInr: resolvedPriceInr,
            monthlyFeeInr: resolvedMonthlyFeeInr,
            durationMonths: resolvedDurationMonths,
            enabledModules: resolvedModules,
            currentPeriodEnd: currentPeriodEnd.toISOString(),
          },
          ipAddress: req.ip,
          userAgent: req.get('user-agent'),
        });
      });

      await entitlementService.invalidate(restaurantId);

      const newAccessToken = authService.generateAccessToken({
        sub: req.user!.id,
        role: req.user!.role,
        realm: 'admin',
        restaurantId,
        hasActivePlan: true,
      });

      res.status(200).json({
        message: `Plan "${resolvedPlanName}" successfully activated`,
        accessToken: newAccessToken,
        subscription: {
          planId: resolvedPlanId,
          planName: resolvedPlanName,
          priceInr: resolvedPriceInr,
          monthlyFeeInr: resolvedMonthlyFeeInr,
          durationMonths: resolvedDurationMonths,
          enabledModules: resolvedModules,
          status: 'active',
          currentPeriodEnd: currentPeriodEnd.toISOString(),
        },
        hasActivePlan: true,
        enabledModules: resolvedModules,
      });
    } catch (error) {
      next(error);
    }
  },
);
