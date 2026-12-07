import { z } from 'zod';
import { DEFAULT_TIP_PRESETS, TIP_BOUNDS } from '../constants/limits.js';
import type { PlanModuleKey } from './billing.js';
import { isValidGoogleReviewUrl, type AdminLayout } from './restaurant.js';

export const GROUP_BRANCH_ROLES = ['admin', 'owner', 'manager'] as const;
export const GroupBranchRoleSchema = z.enum(GROUP_BRANCH_ROLES);
export type GroupBranchRole = z.infer<typeof GroupBranchRoleSchema>;

export const SLUG_REGEX = /^[a-z0-9-]+$/;

export function isGroupSwitchEligibleRole(role: string): boolean {
  const normalized = role.trim().toLowerCase();
  return normalized === 'admin' || normalized === 'owner' || normalized === 'manager';
}

export function normalizeGroupSlug(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return base || 'hospitality-group';
}

export interface BranchGroupDTO {
  id: string;
  name: string;
  slug: string;
}

export interface BranchOutletSummaryDTO {
  restaurantId: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  adminLayout: AdminLayout | string;
  isActive: boolean;
  isSuspended: boolean;
  subscriptionStatus: string;
  hasActivePlan: boolean;
  enabledModules: PlanModuleKey[];
  role: GroupBranchRole;
  isPrimaryHome: boolean;
  isCurrent: boolean;
}

export interface ListBranchesResponseDTO {
  group: BranchGroupDTO | null;
  currentRestaurantId: string;
  branches: BranchOutletSummaryDTO[];
}

export const SwitchBranchInputSchema = z.object({
  targetRestaurantId: z.string().guid('Target outlet restaurant ID must be a valid UUID'),
});
export type SwitchBranchInput = z.infer<typeof SwitchBranchInputSchema>;

export const CreateBranchOutletSchema = z
  .object({
    name: z.string().trim().min(2, 'Outlet name must be at least 2 characters').max(255),
    groupName: z
      .string()
      .trim()
      .min(2, 'Group name must be at least 2 characters')
      .max(120)
      .optional(),
    googleReviewUrl: z
      .string()
      .trim()
      .url('Google review link must be a valid URL')
      .refine(isValidGoogleReviewUrl, 'Must be a valid HTTPS Google Maps / Google Review write URL')
      .optional()
      .or(z.literal('')),
    tipPresets: z
      .array(z.number().int().positive())
      .min(1)
      .max(6)
      .default([...DEFAULT_TIP_PRESETS]),
    minTipInr: z.number().int().min(TIP_BOUNDS.MIN_INR).default(TIP_BOUNDS.MIN_INR),
    maxTipInr: z.number().int().max(TIP_BOUNDS.MAX_INR).default(TIP_BOUNDS.MAX_INR),
  })
  .refine((val) => val.minTipInr < val.maxTipInr, {
    message: 'Minimum tip must be strictly less than maximum tip',
    path: ['minTipInr'],
  });
export type CreateBranchOutletInput = z.infer<typeof CreateBranchOutletSchema>;

export const GrantBranchMembershipSchema = z.object({
  userId: z.string().guid('User ID must be a valid UUID'),
  role: GroupBranchRoleSchema.default('manager'),
});
export type GrantBranchMembershipInput = z.infer<typeof GrantBranchMembershipSchema>;

export const PortalLinkRestaurantGroupSchema = z
  .object({
    groupId: z.string().guid('Group ID must be a valid UUID').optional(),
    groupName: z
      .string()
      .trim()
      .min(2, 'Group name must be at least 2 characters')
      .max(120)
      .optional(),
    memberRole: GroupBranchRoleSchema.default('owner'),
  })
  .refine((val) => Boolean(val.groupId || val.groupName), {
    message: 'Either an existing groupId or a new groupName is required',
  });
export type PortalLinkRestaurantGroupInput = z.infer<typeof PortalLinkRestaurantGroupSchema>;

export interface SwitchBranchResponseDTO {
  accessToken: string;
  expiresInSeconds: number;
  switchedFromRestaurantId: string;
  switchedToRestaurantId: string;
  user: {
    id: string;
    email: string | null;
    staffCode?: string | null;
    fullName: string;
    role: string;
    restaurantId: string;
    totpEnabled?: boolean;
    hasActivePlan: boolean;
    enabledModules: PlanModuleKey[];
    subscriptionStatus: string;
    inGracePeriod: boolean;
    currentPeriodEnd: string | null;
    gracePeriodEndsAt: string | null;
    lastPlanId: string | null;
  };
  restaurant: {
    id: string;
    name: string;
    slug: string;
    logoUrl: string | null;
    googleReviewUrl: string;
    tippingEnabled: boolean;
    reviewsEnabled: boolean;
    enabledModules: PlanModuleKey[];
    adminLayout: string;
    hasActiveStaff: boolean;
  };
}
