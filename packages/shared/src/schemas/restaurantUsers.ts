import { z } from 'zod';

export const RESTAURANT_USER_ROLES = ['admin', 'manager', 'waiter', 'kitchen'] as const;
export const RestaurantUserRoleSchema = z.enum(RESTAURANT_USER_ROLES);
export type RestaurantUserRole = z.infer<typeof RestaurantUserRoleSchema>;

/** Includes legacy 'owner' role string mapped equivalently to 'admin'. */
export type AnyRestaurantUserRole = RestaurantUserRole | 'owner' | string;

export const RESTAURANT_ROLE_METADATA: Record<
  RestaurantUserRole,
  {
    label: string;
    shortLabel: string;
    description: string;
    requiresOrderingModule: boolean;
  }
> = {
  admin: {
    label: 'Owner / Primary Admin',
    shortLabel: 'Admin',
    description:
      'Full access to settings, billing, team accounts, analytics, VPAs, and all floor/kitchen portals.',
    requiresOrderingModule: false,
  },
  manager: {
    label: 'Floor Manager',
    shortLabel: 'Manager',
    description:
      'Manage menus, waitstaff VPAs, QR placards, analytics, and operational orders (no billing/team admin deletes).',
    requiresOrderingModule: false,
  },
  waiter: {
    label: 'Waiter / Server',
    shortLabel: 'Waiter',
    description:
      'Waiter Portal floor map, table-side ordering, service call queue, and counter billing.',
    requiresOrderingModule: true,
  },
  kitchen: {
    label: 'Kitchen / Chef',
    shortLabel: 'Kitchen',
    description: 'Kitchen Display System (KDS) ticket lanes, prep timers, and item 86 controls.',
    requiresOrderingModule: true,
  },
};

export function normalizeRestaurantRole(role?: string | null): RestaurantUserRole {
  if (role === 'owner' || role === 'admin') return 'admin';
  if (role === 'manager') return 'manager';
  if (role === 'waiter') return 'waiter';
  if (role === 'kitchen') return 'kitchen';
  return 'waiter';
}

export function isOwnerAdminRole(role?: string | null): boolean {
  return role === 'admin' || role === 'owner';
}

export function isAdministrativeRole(role?: string | null): boolean {
  return role === 'admin' || role === 'owner' || role === 'manager';
}

export const ShiftPinSchema = z
  .string()
  .trim()
  .regex(/^\d{4,6}$/, 'Shift PIN must be 4 to 6 numeric digits');

export const StaffCodeSchema = z
  .string()
  .trim()
  .min(2, 'Staff login code must be at least 2 characters')
  .max(32, 'Staff login code cannot exceed 32 characters')
  .regex(
    /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/,
    'Staff login code must start with a letter or digit and use only letters, digits, dots, underscores, or hyphens',
  )
  .transform((v) => v.toLowerCase());

export const RestaurantUserPasswordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password cannot exceed 128 characters');

export const CreateRestaurantUserSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name is required').max(100),
    role: RestaurantUserRoleSchema,
    email: z
      .string()
      .trim()
      .email('Invalid email address')
      .max(255)
      .transform((v) => v.toLowerCase())
      .optional(),
    staffCode: StaffCodeSchema.optional(),
    password: RestaurantUserPasswordSchema.optional(),
    pin: ShiftPinSchema.optional(),
  })
  .refine((data) => Boolean(data.email || data.staffCode), {
    message: 'Provide at least an email address or a staff login code',
    path: ['email'],
  })
  .refine((data) => Boolean(data.password || data.pin), {
    message: 'Provide at least a password or a 4-6 digit shift PIN',
    path: ['password'],
  })
  .refine((data) => !(data.password && !data.email), {
    message: 'An email address is required when setting an account password',
    path: ['email'],
  });
export type CreateRestaurantUserInput = z.infer<typeof CreateRestaurantUserSchema>;

export const UpdateRestaurantUserSchema = z
  .object({
    fullName: z.string().trim().min(2).max(100).optional(),
    role: RestaurantUserRoleSchema.optional(),
    email: z
      .string()
      .trim()
      .email('Invalid email address')
      .max(255)
      .transform((v) => v.toLowerCase())
      .nullable()
      .optional(),
    staffCode: StaffCodeSchema.nullable().optional(),
    password: RestaurantUserPasswordSchema.optional(),
    pin: ShiftPinSchema.nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one field must be provided for update',
  });
export type UpdateRestaurantUserInput = z.infer<typeof UpdateRestaurantUserSchema>;

export const ShiftPinLoginSchema = z.object({
  restaurantSlug: z
    .string()
    .trim()
    .min(2, 'Restaurant code/slug is required')
    .max(100)
    .transform((v) => v.toLowerCase()),
  identifier: z
    .string()
    .trim()
    .min(2, 'Staff code or email is required')
    .max(255)
    .transform((v) => v.toLowerCase()),
  pin: ShiftPinSchema,
});
export type ShiftPinLoginInput = z.infer<typeof ShiftPinLoginSchema>;

export interface RestaurantUserDTO {
  id: string;
  restaurantId: string;
  fullName: string;
  email: string | null;
  staffCode: string | null;
  role: RestaurantUserRole;
  isActive: boolean;
  hasPin: boolean;
  hasPassword: boolean;
  totpEnabled: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}
