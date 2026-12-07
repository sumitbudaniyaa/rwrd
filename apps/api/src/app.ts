import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import hpp from 'hpp';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { logger } from './utils/logger.js';
import { requestIdMiddleware } from './middleware/requestId.js';
import { errorHandler } from './middleware/errorHandler.js';
import { globalRateLimiter, authRateLimiter } from './middleware/rateLimiter.js';
import { setCsrfCookie, verifyCsrf } from './middleware/csrf.js';
import { healthRouter } from './routes/health.js';
import { publicRouter } from './routes/public.js';
import { webhooksRouter } from './routes/webhooks.js';
import { authAdminRouter } from './routes/authAdmin.js';
import { adminStaffRouter } from './routes/adminStaff.js';
import { adminUsersRouter } from './routes/adminUsers.js';
import { adminBranchesRouter } from './routes/adminBranches.js';
import { adminRestaurantRouter } from './routes/adminRestaurant.js';
import { adminQrRouter } from './routes/adminQr.js';
import { adminAnalyticsRouter } from './routes/adminAnalytics.js';
import { adminAuditRouter } from './routes/adminAudit.js';
import { adminSupportRouter } from './routes/adminSupport.js';
import { adminMenuRouter } from './routes/adminMenu.js';
import { adminInventoryRouter } from './routes/adminInventory.js';
import { adminMediaRouter } from './routes/adminMedia.js';
import { adminTablesRouter } from './routes/adminTables.js';
import { adminOrdersRouter } from './routes/adminOrders.js';
import { adminLoyaltyRouter } from './routes/adminLoyalty.js';
import { authPortalRouter } from './routes/authPortal.js';
import { portalRestaurantsRouter } from './routes/portalRestaurants.js';
import { portalImpersonationRouter } from './routes/portalImpersonation.js';
import { portalMetricsRouter } from './routes/portalMetrics.js';
import { portalBillingRouter } from './routes/portalBilling.js';
import { portalLeadsRouter } from './routes/portalLeads.js';
import { portalHealthRouter } from './routes/portalHealth.js';
import { portalAuditRouter } from './routes/portalAudit.js';
import { portalSupportRouter } from './routes/portalSupport.js';
import { requireAuth, requireActiveSubscription } from './middleware/rbac.js';
import { NotFoundError } from './errors/appError.js';

export function createApp(): Express {
  const app = express();

  // Trust reverse proxy if configured
  app.set('trust proxy', env.TRUST_PROXY);

  // Security Headers & Content Security Policy (CSP)
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
          connectSrc: ["'self'", ...env.CORS_ALLOWED_ORIGINS],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
      crossOriginOpenerPolicy: { policy: 'same-origin' },
      crossOriginResourcePolicy: { policy: 'same-site' },
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      hsts: {
        maxAge: 31536000,
        includeSubDomains: true,
        preload: true,
      },
      xContentTypeOptions: true,
      dnsPrefetchControl: { allow: false },
      frameguard: { action: 'deny' },
    }),
  );

  // CORS
  app.use(
    cors({
      origin: (origin, callback) => {
        // Only allow requests with no Origin header in non-production environments
        if (!origin) {
          if (env.NODE_ENV !== 'production') {
            return callback(null, true);
          }
          return callback(null, false);
        }
        if (env.CORS_ALLOWED_ORIGINS.includes(origin) || env.NODE_ENV === 'development') {
          return callback(null, true);
        }
        return callback(new Error('Origin not permitted by CORS policy'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'x-request-id', 'x-csrf-token'],
      exposedHeaders: [
        'x-request-id',
        'x-csrf-token',
        'Retry-After',
        'RateLimit-Limit',
        'RateLimit-Remaining',
        'RateLimit-Reset',
      ],
    }),
  );

  // Body Parsing & Parameter Pollution Protection (retain exact raw bytes for HMAC webhook verification)
  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        if (buf.length > 0) {
          (req as express.Request & { rawBody?: Buffer }).rawBody = Buffer.from(buf);
        }
      },
    }),
  );
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));
  app.use(cookieParser());
  app.use(hpp());

  // CSRF Protection & Cookie Provisioning
  app.use(setCsrfCookie);
  app.use(verifyCsrf);

  // Global Rate Limiting
  app.use(globalRateLimiter);

  // Request ID & Logging
  app.use(requestIdMiddleware);
  if (env.NODE_ENV !== 'test') {
    app.use(
      pinoHttp({
        logger,
        genReqId: (req) => req.id,
        customLogLevel: (_req, res, err) => {
          if (res.statusCode >= 500 || err) return 'error';
          if (res.statusCode >= 400) return 'warn';
          return 'info';
        },
      }),
    );
  }

  // Basic root status
  app.get('/', (_req, res) => {
    res.json({
      name: 'glup API',
      version: '0.1.0',
      status: 'operational',
    });
  });

  // Health and Readiness Checks
  app.use(healthRouter);

  // Public Customer Routes
  app.use('/api/v1', publicRouter);

  // Payment Gateway Webhooks (HMAC-SHA256 authenticated)
  app.use('/api/v1', webhooksRouter);

  // Auth Routes with rate limiting
  app.use('/api/v1', authRateLimiter, authAdminRouter);
  app.use('/api/v1', adminBranchesRouter);
  app.use('/api/v1', authRateLimiter, authPortalRouter);

  // Admin Tenant Routes (Gated by active plan requirement)
  app.use('/api/v1/admin/restaurants', requireAuth('admin'), requireActiveSubscription());
  app.use('/api/v1', adminStaffRouter);
  app.use('/api/v1', adminUsersRouter);
  app.use('/api/v1', adminRestaurantRouter);
  app.use('/api/v1', adminQrRouter);
  app.use('/api/v1', adminAnalyticsRouter);
  app.use('/api/v1', adminAuditRouter);
  app.use('/api/v1', adminSupportRouter);
  app.use('/api/v1', adminMediaRouter);
  app.use('/api/v1', adminMenuRouter);
  app.use('/api/v1', adminInventoryRouter);
  app.use('/api/v1', adminTablesRouter);
  app.use('/api/v1', adminOrdersRouter);
  app.use('/api/v1', adminLoyaltyRouter);

  // Portal Management Routes
  app.use('/api/v1', portalRestaurantsRouter);
  app.use('/api/v1', portalImpersonationRouter);
  app.use('/api/v1', portalMetricsRouter);
  app.use('/api/v1', portalBillingRouter);
  app.use('/api/v1', portalLeadsRouter);
  app.use('/api/v1', portalHealthRouter);
  app.use('/api/v1', portalAuditRouter);
  app.use('/api/v1', portalSupportRouter);

  // 404 Handler for undefined routes
  app.use((req, _res, next) => {
    next(new NotFoundError(`Route ${req.method} ${req.originalUrl} not found`));
  });

  // Centralized RFC 7807 Error Handler
  app.use(errorHandler);

  return app;
}
