import { z } from 'zod';

const rawAppEnv = import.meta.env.VITE_APP_ENV || 'development';
const isProd = rawAppEnv === 'production';

const AdminEnvSchema = z.object({
  VITE_API_BASE_URL: z.string().url(),
  VITE_PORTAL_APP_URL: z.string().url(),
  VITE_WAITER_APP_URL: z.string().url(),
  VITE_KITCHEN_APP_URL: z.string().url(),
  VITE_SOCKET_IO_PATH: z.string().trim().min(1),
  VITE_KDS_WARN_MINUTES: z.coerce.number().int().min(1).max(180).default(12),
  VITE_KDS_CRITICAL_MINUTES: z.coerce.number().int().min(2).max(240).default(20),
  VITE_APP_ENV: z.enum(['development', 'staging', 'production', 'test']),
});

export const adminEnv = AdminEnvSchema.parse({
  VITE_API_BASE_URL:
    import.meta.env.VITE_API_BASE_URL || (isProd ? undefined : 'http://localhost:4000'),
  VITE_PORTAL_APP_URL:
    import.meta.env.VITE_PORTAL_APP_URL || (isProd ? undefined : 'http://localhost:3002'),
  VITE_WAITER_APP_URL:
    import.meta.env.VITE_WAITER_APP_URL || (isProd ? undefined : 'http://localhost:3004'),
  VITE_KITCHEN_APP_URL:
    import.meta.env.VITE_KITCHEN_APP_URL || (isProd ? undefined : 'http://localhost:3005'),
  VITE_SOCKET_IO_PATH: import.meta.env.VITE_SOCKET_IO_PATH || '/socket.io',
  VITE_KDS_WARN_MINUTES: import.meta.env.VITE_KDS_WARN_MINUTES || 12,
  VITE_KDS_CRITICAL_MINUTES: import.meta.env.VITE_KDS_CRITICAL_MINUTES || 20,
  VITE_APP_ENV: rawAppEnv,
});
