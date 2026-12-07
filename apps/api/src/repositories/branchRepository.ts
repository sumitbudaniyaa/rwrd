import { randomBytes } from 'node:crypto';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import {
  isGroupSwitchEligibleRole,
  normalizeEnabledModules,
  normalizeGroupSlug,
  type BranchGroupDTO,
  type BranchOutletSummaryDTO,
  type CreateBranchOutletInput,
  type GroupBranchRole,
  type ListBranchesResponseDTO,
  type PlanModuleKey,
  type PortalLinkRestaurantGroupInput,
} from '@tiptable/shared';
import { withSystemContext, withTenantContext } from '../db/rls.js';
import {
  qrTokens,
  restaurantGroupMemberships,
  restaurantGroups,
  restaurants,
  restaurantUsers,
  subscriptions,
  type Restaurant,
} from '../db/schema/index.js';
import { ForbiddenError, NotFoundError } from '../errors/appError.js';
import { generateSecureToken } from '../utils/authCrypto.js';
import { evaluateSubscriptionLifecycle } from '../utils/subscriptionStatus.js';

export interface ResolvedBranchSwitchTarget {
  user: typeof restaurantUsers.$inferSelect;
  restaurant: Restaurant;
  effectiveRole: GroupBranchRole;
  group: BranchGroupDTO | null;
  subscription: {
    hasActivePlan: boolean;
    enabledModules: PlanModuleKey[];
    subscriptionStatus: string;
    inGracePeriod: boolean;
    currentPeriodEnd: string | null;
    gracePeriodEndsAt: string | null;
    lastPlanId: string | null;
  };
}

function toSafeBranchRole(role: string): GroupBranchRole {
  const normalized = role.trim().toLowerCase();
  if (normalized === 'owner' || normalized === 'admin') {
    return normalized;
  }
  return 'manager';
}

export class BranchRepository {
  private evaluateSubscription(sub: typeof subscriptions.$inferSelect | undefined): {
    hasActivePlan: boolean;
    enabledModules: PlanModuleKey[];
    subscriptionStatus: string;
    inGracePeriod: boolean;
    currentPeriodEnd: string | null;
    gracePeriodEndsAt: string | null;
    lastPlanId: string | null;
  } {
    const evaluated = evaluateSubscriptionLifecycle(sub);
    return {
      hasActivePlan: evaluated.hasActivePlan,
      enabledModules: evaluated.hasActivePlan ? normalizeEnabledModules(sub?.enabledModules) : [],
      subscriptionStatus: evaluated.status,
      inGracePeriod: evaluated.inGracePeriod,
      currentPeriodEnd: evaluated.currentPeriodEnd,
      gracePeriodEndsAt: evaluated.gracePeriodEndsAt,
      lastPlanId: sub && sub.status !== 'unpaid' ? (sub.planId ?? null) : null,
    };
  }

  private async ensureUniqueGroupSlug(
    executor: Parameters<Parameters<typeof withSystemContext>[1]>[0],
    groupName: string,
  ): Promise<string> {
    const baseSlug = normalizeGroupSlug(groupName);
    const [collision] = await executor
      .select({ id: restaurantGroups.id })
      .from(restaurantGroups)
      .where(eq(restaurantGroups.slug, baseSlug))
      .limit(1);
    return collision ? `${baseSlug}-${randomBytes(2).toString('hex')}` : baseSlug;
  }

  private async ensureUniqueRestaurantSlug(
    executor: Parameters<Parameters<typeof withSystemContext>[1]>[0],
    name: string,
  ): Promise<string> {
    const base = normalizeGroupSlug(name);
    const [collision] = await executor
      .select({ id: restaurants.id })
      .from(restaurants)
      .where(eq(restaurants.slug, base))
      .limit(1);
    return collision ? `${base}-${randomBytes(2).toString('hex')}` : base;
  }

  async findAccessibleBranches(
    userId: string,
    currentRestaurantId: string,
  ): Promise<ListBranchesResponseDTO> {
    return await withSystemContext('branch_list_lookup', async (executor) => {
      const [userRecord] = await executor
        .select({
          user: restaurantUsers,
          homeRestaurant: restaurants,
        })
        .from(restaurantUsers)
        .innerJoin(restaurants, eq(restaurantUsers.restaurantId, restaurants.id))
        .where(
          and(
            eq(restaurantUsers.id, userId),
            eq(restaurantUsers.isActive, true),
            isNull(restaurantUsers.deletedAt),
          ),
        )
        .limit(1);

      if (!userRecord || !isGroupSwitchEligibleRole(userRecord.user.role)) {
        throw new ForbiddenError('Outlet switching is restricted to management accounts');
      }

      const memberships = await executor
        .select({
          membership: restaurantGroupMemberships,
          restaurant: restaurants,
        })
        .from(restaurantGroupMemberships)
        .innerJoin(restaurants, eq(restaurantGroupMemberships.restaurantId, restaurants.id))
        .where(
          and(
            eq(restaurantGroupMemberships.userId, userId),
            eq(restaurantGroupMemberships.isActive, true),
          ),
        )
        .orderBy(asc(restaurants.name));

      const candidateMap = new Map<
        string,
        { restaurant: Restaurant; role: GroupBranchRole; isPrimaryHome: boolean }
      >();

      if (userRecord.homeRestaurant.isActive && !userRecord.homeRestaurant.isSuspended) {
        candidateMap.set(userRecord.homeRestaurant.id, {
          restaurant: userRecord.homeRestaurant,
          role: toSafeBranchRole(userRecord.user.role),
          isPrimaryHome: true,
        });
      }

      const homeGroupId = userRecord.homeRestaurant.groupId ?? null;
      for (const row of memberships) {
        if (!row.restaurant.isActive || row.restaurant.isSuspended) {
          continue;
        }
        if (homeGroupId && row.restaurant.groupId && row.restaurant.groupId !== homeGroupId) {
          continue;
        }
        const existing = candidateMap.get(row.restaurant.id);
        candidateMap.set(row.restaurant.id, {
          restaurant: row.restaurant,
          role: toSafeBranchRole(row.membership.role),
          isPrimaryHome:
            existing?.isPrimaryHome ?? row.restaurant.id === userRecord.homeRestaurant.id,
        });
      }

      const restaurantIds = Array.from(candidateMap.keys());
      const subsRows =
        restaurantIds.length > 0
          ? await executor
              .select()
              .from(subscriptions)
              .where(inArray(subscriptions.restaurantId, restaurantIds))
          : [];
      const subByRestId = new Map(subsRows.map((sub) => [sub.restaurantId, sub]));

      const activeGroupId =
        candidateMap.get(currentRestaurantId)?.restaurant.groupId ??
        userRecord.homeRestaurant.groupId ??
        memberships.find((m) => Boolean(m.restaurant.groupId))?.restaurant.groupId ??
        null;

      let groupDto: BranchGroupDTO | null = null;
      if (activeGroupId) {
        const [grp] = await executor
          .select()
          .from(restaurantGroups)
          .where(eq(restaurantGroups.id, activeGroupId))
          .limit(1);
        if (grp) {
          groupDto = { id: grp.id, name: grp.name, slug: grp.slug };
        }
      }

      const branches: BranchOutletSummaryDTO[] = Array.from(candidateMap.values())
        .sort((a, b) => {
          if (a.restaurant.id === currentRestaurantId) return -1;
          if (b.restaurant.id === currentRestaurantId) return 1;
          if (a.isPrimaryHome !== b.isPrimaryHome) return a.isPrimaryHome ? -1 : 1;
          return a.restaurant.name.localeCompare(b.restaurant.name);
        })
        .map(({ restaurant, role, isPrimaryHome }) => {
          const planInfo = this.evaluateSubscription(subByRestId.get(restaurant.id));
          return {
            restaurantId: restaurant.id,
            name: restaurant.name,
            slug: restaurant.slug,
            logoUrl: restaurant.logoUrl,
            adminLayout: restaurant.adminLayout || 'pill',
            isActive: restaurant.isActive,
            isSuspended: restaurant.isSuspended,
            subscriptionStatus: planInfo.subscriptionStatus,
            hasActivePlan: planInfo.hasActivePlan,
            enabledModules: planInfo.enabledModules,
            role,
            isPrimaryHome,
            isCurrent: restaurant.id === currentRestaurantId,
          };
        });

      return {
        group: groupDto,
        currentRestaurantId,
        branches,
      };
    });
  }

  async resolveBranchSwitchTarget(
    userId: string,
    targetRestaurantId: string,
  ): Promise<ResolvedBranchSwitchTarget> {
    return await withSystemContext('branch_switch_verify', async (executor) => {
      const [userRecord] = await executor
        .select({
          user: restaurantUsers,
          homeRestaurant: restaurants,
        })
        .from(restaurantUsers)
        .innerJoin(restaurants, eq(restaurantUsers.restaurantId, restaurants.id))
        .where(
          and(
            eq(restaurantUsers.id, userId),
            eq(restaurantUsers.isActive, true),
            isNull(restaurantUsers.deletedAt),
          ),
        )
        .limit(1);

      if (!userRecord) {
        throw new ForbiddenError('Authenticated restaurant user is inactive or removed');
      }

      // Shift PIN floor/kitchen users without email logins cannot traverse branches.
      if (!userRecord.user.email || !isGroupSwitchEligibleRole(userRecord.user.role)) {
        throw new ForbiddenError(
          'Only management accounts with group permissions may switch outlets',
        );
      }

      const [targetRestaurant] = await executor
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, targetRestaurantId))
        .limit(1);

      if (!targetRestaurant || !targetRestaurant.isActive || targetRestaurant.isSuspended) {
        throw new ForbiddenError('Target restaurant outlet is unavailable or suspended');
      }

      const isHomeTarget = targetRestaurant.id === userRecord.homeRestaurant.id;
      let effectiveRole: GroupBranchRole = toSafeBranchRole(userRecord.user.role);

      if (!isHomeTarget) {
        const [membership] = await executor
          .select()
          .from(restaurantGroupMemberships)
          .where(
            and(
              eq(restaurantGroupMemberships.userId, userId),
              eq(restaurantGroupMemberships.restaurantId, targetRestaurant.id),
              eq(restaurantGroupMemberships.isActive, true),
            ),
          )
          .limit(1);

        if (!membership) {
          throw new ForbiddenError(
            'You do not have active group membership permission for this outlet',
          );
        }
        if (
          !targetRestaurant.groupId ||
          targetRestaurant.groupId !== membership.groupId ||
          (userRecord.homeRestaurant.groupId &&
            userRecord.homeRestaurant.groupId !== membership.groupId)
        ) {
          throw new ForbiddenError('Target outlet does not belong to your active restaurant group');
        }
        if (!isGroupSwitchEligibleRole(membership.role)) {
          throw new ForbiddenError('Outlet membership role cannot access management portal');
        }
        effectiveRole = toSafeBranchRole(membership.role);
      }

      const [sub] = await executor
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.restaurantId, targetRestaurant.id))
        .limit(1);
      const subscription = this.evaluateSubscription(sub);

      let groupDto: BranchGroupDTO | null = null;
      if (targetRestaurant.groupId) {
        const [grp] = await executor
          .select()
          .from(restaurantGroups)
          .where(eq(restaurantGroups.id, targetRestaurant.groupId))
          .limit(1);
        if (grp) {
          groupDto = { id: grp.id, name: grp.name, slug: grp.slug };
        }
      }

      return {
        user: userRecord.user,
        restaurant: targetRestaurant,
        effectiveRole,
        group: groupDto,
        subscription,
      };
    });
  }

  async createSiblingBranchOutlet(params: {
    ownerUserId: string;
    currentRestaurantId: string;
    input: CreateBranchOutletInput;
  }): Promise<{ group: BranchGroupDTO; branch: BranchOutletSummaryDTO }> {
    return await withSystemContext('create_sibling_branch_outlet', async (executor) => {
      const [ownerRecord] = await executor
        .select({
          user: restaurantUsers,
          homeRestaurant: restaurants,
        })
        .from(restaurantUsers)
        .innerJoin(restaurants, eq(restaurantUsers.restaurantId, restaurants.id))
        .where(
          and(
            eq(restaurantUsers.id, params.ownerUserId),
            eq(restaurantUsers.isActive, true),
            isNull(restaurantUsers.deletedAt),
          ),
        )
        .limit(1);

      if (!ownerRecord || !ownerRecord.user.email) {
        throw new ForbiddenError('Only verified restaurant owners may create branch outlets');
      }

      const normalizedRole = ownerRecord.user.role.trim().toLowerCase();
      if (normalizedRole !== 'owner' && normalizedRole !== 'admin') {
        throw new ForbiddenError('Only restaurant owners may add new branch outlets');
      }

      let activeRestaurant = ownerRecord.homeRestaurant;
      if (params.currentRestaurantId !== ownerRecord.homeRestaurant.id) {
        const [membership] = await executor
          .select({ restaurant: restaurants, membership: restaurantGroupMemberships })
          .from(restaurantGroupMemberships)
          .innerJoin(restaurants, eq(restaurantGroupMemberships.restaurantId, restaurants.id))
          .where(
            and(
              eq(restaurantGroupMemberships.userId, params.ownerUserId),
              eq(restaurantGroupMemberships.restaurantId, params.currentRestaurantId),
              eq(restaurantGroupMemberships.isActive, true),
            ),
          )
          .limit(1);

        if (!membership) {
          throw new ForbiddenError('Active outlet membership verification failed');
        }
        const mRole = membership.membership.role.trim().toLowerCase();
        if (mRole !== 'owner' && mRole !== 'admin') {
          throw new ForbiddenError('Only owners can create sibling branches from this outlet');
        }
        activeRestaurant = membership.restaurant;
      }

      let groupRow: typeof restaurantGroups.$inferSelect | undefined;
      if (activeRestaurant.groupId) {
        const [existingGroup] = await executor
          .select()
          .from(restaurantGroups)
          .where(eq(restaurantGroups.id, activeRestaurant.groupId))
          .limit(1);
        groupRow = existingGroup;
      }

      if (!groupRow) {
        const groupName =
          params.input.groupName?.trim() || `${ownerRecord.homeRestaurant.name} Group`;
        const groupSlug = await this.ensureUniqueGroupSlug(executor, groupName);
        const [createdGroup] = await executor
          .insert(restaurantGroups)
          .values({ name: groupName, slug: groupSlug })
          .returning();
        if (!createdGroup) {
          throw new Error('Failed to create restaurant group record');
        }
        groupRow = createdGroup;

        await executor
          .update(restaurants)
          .set({ groupId: groupRow.id, updatedAt: new Date() })
          .where(eq(restaurants.id, activeRestaurant.id));

        await executor
          .insert(restaurantGroupMemberships)
          .values({
            groupId: groupRow.id,
            restaurantId: activeRestaurant.id,
            userId: params.ownerUserId,
            role: toSafeBranchRole(ownerRecord.user.role),
            isActive: true,
          })
          .onConflictDoNothing();
      }

      const branchSlug = await this.ensureUniqueRestaurantSlug(executor, params.input.name);
      const [createdBranch] = await executor
        .insert(restaurants)
        .values({
          groupId: groupRow.id,
          name: params.input.name.trim(),
          slug: branchSlug,
          googleReviewUrl: params.input.googleReviewUrl?.trim() || '',
          tipPresets: params.input.tipPresets,
          minTipInr: params.input.minTipInr,
          maxTipInr: params.input.maxTipInr,
          tippingEnabled: false,
          reviewsEnabled: false,
          adminLayout: 'pill',
          isActive: true,
          isSuspended: false,
        })
        .returning();

      if (!createdBranch) {
        throw new Error('Failed to create sibling branch outlet');
      }

      await executor.insert(qrTokens).values({
        restaurantId: createdBranch.id,
        token: generateSecureToken(16),
        tableId: null,
        isActive: true,
      });

      await executor.insert(restaurantGroupMemberships).values({
        groupId: groupRow.id,
        restaurantId: createdBranch.id,
        userId: params.ownerUserId,
        role: toSafeBranchRole(ownerRecord.user.role),
        isActive: true,
      });

      return {
        group: {
          id: groupRow.id,
          name: groupRow.name,
          slug: groupRow.slug,
        },
        branch: {
          restaurantId: createdBranch.id,
          name: createdBranch.name,
          slug: createdBranch.slug,
          logoUrl: createdBranch.logoUrl,
          adminLayout: createdBranch.adminLayout,
          isActive: createdBranch.isActive,
          isSuspended: createdBranch.isSuspended,
          subscriptionStatus: 'unpaid',
          hasActivePlan: false,
          enabledModules: [],
          role: toSafeBranchRole(ownerRecord.user.role),
          isPrimaryHome: false,
          isCurrent: false,
        },
      };
    });
  }

  async listGroupsForPortal(): Promise<
    Array<{
      id: string;
      name: string;
      slug: string;
      createdAt: string;
      outlets: Array<{
        id: string;
        name: string;
        slug: string;
        isActive: boolean;
        isSuspended: boolean;
      }>;
    }>
  > {
    return await withSystemContext('portal_list_groups', async (executor) => {
      const groups = await executor
        .select()
        .from(restaurantGroups)
        .orderBy(asc(restaurantGroups.name));
      if (groups.length === 0) return [];

      const groupIds = groups.map((g) => g.id);
      const restRows = await executor
        .select({
          id: restaurants.id,
          groupId: restaurants.groupId,
          name: restaurants.name,
          slug: restaurants.slug,
          isActive: restaurants.isActive,
          isSuspended: restaurants.isSuspended,
        })
        .from(restaurants)
        .where(inArray(restaurants.groupId, groupIds))
        .orderBy(asc(restaurants.name));

      const outletsByGroup = new Map<
        string,
        Array<{ id: string; name: string; slug: string; isActive: boolean; isSuspended: boolean }>
      >();
      for (const rest of restRows) {
        if (!rest.groupId) continue;
        const list = outletsByGroup.get(rest.groupId) ?? [];
        list.push({
          id: rest.id,
          name: rest.name,
          slug: rest.slug,
          isActive: rest.isActive,
          isSuspended: rest.isSuspended,
        });
        outletsByGroup.set(rest.groupId, list);
      }

      return groups.map((g) => ({
        id: g.id,
        name: g.name,
        slug: g.slug,
        createdAt: g.createdAt.toISOString(),
        outlets: outletsByGroup.get(g.id) ?? [],
      }));
    });
  }

  async portalLinkRestaurantToGroup(params: {
    restaurantId: string;
    input: PortalLinkRestaurantGroupInput;
  }): Promise<{
    group: BranchGroupDTO;
    restaurantId: string;
    restaurantName: string;
    membershipsSynced: number;
  }> {
    return await withSystemContext('portal_link_restaurant_group', async (executor) => {
      const [targetRest] = await executor
        .select()
        .from(restaurants)
        .where(eq(restaurants.id, params.restaurantId))
        .limit(1);

      if (!targetRest) {
        throw new NotFoundError('Target restaurant not found');
      }

      let groupRow: typeof restaurantGroups.$inferSelect | undefined;
      if (params.input.groupId) {
        const [existing] = await executor
          .select()
          .from(restaurantGroups)
          .where(eq(restaurantGroups.id, params.input.groupId))
          .limit(1);
        if (!existing) {
          throw new NotFoundError('Specified restaurant group was not found');
        }
        groupRow = existing;
      } else if (params.input.groupName) {
        const slug = await this.ensureUniqueGroupSlug(executor, params.input.groupName);
        const [created] = await executor
          .insert(restaurantGroups)
          .values({ name: params.input.groupName.trim(), slug })
          .returning();
        groupRow = created;
      }

      if (!groupRow) {
        throw new Error('Failed to resolve target restaurant group');
      }

      await executor
        .update(restaurants)
        .set({ groupId: groupRow.id, updatedAt: new Date() })
        .where(eq(restaurants.id, targetRest.id));

      // Grant owners/admins across the group active membership access to the linked outlet
      const groupRestaurants = await executor
        .select({ id: restaurants.id })
        .from(restaurants)
        .where(eq(restaurants.groupId, groupRow.id));
      const groupRestIds = groupRestaurants.map((r) => r.id);

      let synced = 0;
      if (groupRestIds.length > 0) {
        const groupOwners = await executor
          .select()
          .from(restaurantUsers)
          .where(
            and(
              inArray(restaurantUsers.restaurantId, groupRestIds),
              eq(restaurantUsers.isActive, true),
              isNull(restaurantUsers.deletedAt),
            ),
          );

        for (const u of groupOwners) {
          if (!u.email) continue;
          const normRole = u.role.trim().toLowerCase();
          if (normRole !== 'owner' && normRole !== 'admin') continue;
          for (const branchId of groupRestIds) {
            await executor
              .insert(restaurantGroupMemberships)
              .values({
                groupId: groupRow.id,
                restaurantId: branchId,
                userId: u.id,
                role: toSafeBranchRole(u.role),
                isActive: true,
              })
              .onConflictDoNothing();
            synced += 1;
          }
        }
      }

      return {
        group: { id: groupRow.id, name: groupRow.name, slug: groupRow.slug },
        restaurantId: targetRest.id,
        restaurantName: targetRest.name,
        membershipsSynced: synced,
      };
    });
  }

  /**
   * Helper for /admin/auth/me when the caller's active JWT targets a sibling branch.
   */
  async verifySwitchedBranchMembership(
    userId: string,
    activeRestaurantId: string,
  ): Promise<{
    role: GroupBranchRole;
    restaurant: Restaurant;
  } | null> {
    return await withTenantContext(activeRestaurantId, async (executor) => {
      const [row] = await executor
        .select({
          membership: restaurantGroupMemberships,
          restaurant: restaurants,
        })
        .from(restaurantGroupMemberships)
        .innerJoin(restaurants, eq(restaurantGroupMemberships.restaurantId, restaurants.id))
        .where(
          and(
            eq(restaurantGroupMemberships.userId, userId),
            eq(restaurantGroupMemberships.restaurantId, activeRestaurantId),
            eq(restaurantGroupMemberships.isActive, true),
          ),
        )
        .limit(1);

      if (!row || !row.restaurant.isActive || row.restaurant.isSuspended) {
        return null;
      }

      if (row.restaurant.groupId !== row.membership.groupId) {
        return null;
      }

      return {
        role: toSafeBranchRole(row.membership.role),
        restaurant: row.restaurant,
      };
    });
  }
}

export const branchRepository = new BranchRepository();
