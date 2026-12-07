import { and, desc, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import {
  computeOrderEarnedPoints,
  type AdminLoyaltyAnalyticsSummaryDTO,
  type CreateLoyaltyRewardInput,
  type DinerLoyaltyProfileDTO,
  type LoyaltyProgramDTO,
  type LoyaltyRewardDTO,
  type LoyaltyTransactionDTO,
  type UpdateLoyaltyProgramInput,
  type UpdateLoyaltyRewardInput,
} from '@tiptable/shared';
import { db, type Database } from '../db/index.js';
import { withTenantContext } from '../db/rls.js';
import {
  dinerFavorites,
  dinerLoyaltyProfiles,
  dinerOtpChallenges,
  loyaltyPrograms,
  loyaltyRewards,
  loyaltyTransactions,
  menuItems,
  orderItems,
  orders,
  type DinerLoyaltyProfileRow,
  type DinerOtpChallengeRow,
  type LoyaltyProgramRow,
  type LoyaltyRewardRow,
  type LoyaltyTransactionRow,
} from '../db/schema/index.js';
import { ConflictError } from '../errors/appError.js';

function toProgramDTO(row: LoyaltyProgramRow): LoyaltyProgramDTO {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    isEnabled: row.isEnabled,
    pointsPer100Inr: row.pointsPer100Inr,
    welcomeBonusPoints: row.welcomeBonusPoints,
    pointExpiryDays: row.pointExpiryDays ?? null,
    consentNoticeVersion: row.consentNoticeVersion,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toRewardDTO(
  row: LoyaltyRewardRow,
  freeMenuItemName: string | null = null,
): LoyaltyRewardDTO {
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    title: row.title,
    description: row.description ?? null,
    rewardType: row.rewardType,
    pointsCost: row.pointsCost,
    discountPaise: row.discountPaise ?? null,
    discountPercent: row.discountPercent ?? null,
    maxDiscountPaise: row.maxDiscountPaise ?? null,
    freeMenuItemId: row.freeMenuItemId ?? null,
    freeMenuItemName,
    minOrderPaise: row.minOrderPaise,
    isActive: row.isActive,
    sortOrder: row.sortOrder,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toTransactionDTO(row: LoyaltyTransactionRow): LoyaltyTransactionDTO {
  return {
    id: row.id,
    orderId: row.orderId ?? null,
    rewardId: row.rewardId ?? null,
    entryType: row.entryType,
    pointsDelta: row.pointsDelta,
    balanceAfter: row.balanceAfter,
    description: row.description,
    createdAt: row.createdAt.toISOString(),
  };
}

export class LoyaltyRepository {
  constructor(private readonly database: Database = db) {}

  private runTenant<T>(restaurantId: string, fn: (executor: Database) => Promise<T>): Promise<T> {
    return this.database !== db ? fn(this.database) : withTenantContext(restaurantId, fn);
  }

  async getOrCreateProgram(restaurantId: string): Promise<LoyaltyProgramDTO> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [existing] = await executor
        .select()
        .from(loyaltyPrograms)
        .where(eq(loyaltyPrograms.restaurantId, restaurantId))
        .limit(1);

      if (existing) {
        return toProgramDTO(existing);
      }

      const [created] = await executor
        .insert(loyaltyPrograms)
        .values({ restaurantId })
        .onConflictDoNothing()
        .returning();

      if (created) {
        return toProgramDTO(created);
      }

      const [raced] = await executor
        .select()
        .from(loyaltyPrograms)
        .where(eq(loyaltyPrograms.restaurantId, restaurantId))
        .limit(1);

      return toProgramDTO(raced!);
    });
  }

  async updateProgram(
    restaurantId: string,
    actorUserId: string,
    input: UpdateLoyaltyProgramInput,
  ): Promise<LoyaltyProgramDTO> {
    return await this.runTenant(restaurantId, async (executor) => {
      const current = await executor
        .select()
        .from(loyaltyPrograms)
        .where(eq(loyaltyPrograms.restaurantId, restaurantId))
        .limit(1);

      const now = new Date();
      if (!current[0]) {
        const [inserted] = await executor
          .insert(loyaltyPrograms)
          .values({
            restaurantId,
            isEnabled: input.isEnabled,
            pointsPer100Inr: input.pointsPer100Inr,
            welcomeBonusPoints: input.welcomeBonusPoints,
            pointExpiryDays: input.pointExpiryDays ?? null,
            ...(input.consentNoticeVersion
              ? { consentNoticeVersion: input.consentNoticeVersion }
              : {}),
            updatedByUserId: actorUserId,
          })
          .returning();
        return toProgramDTO(inserted!);
      }

      const [updated] = await executor
        .update(loyaltyPrograms)
        .set({
          isEnabled: input.isEnabled,
          pointsPer100Inr: input.pointsPer100Inr,
          welcomeBonusPoints: input.welcomeBonusPoints,
          pointExpiryDays: input.pointExpiryDays ?? null,
          ...(input.consentNoticeVersion
            ? { consentNoticeVersion: input.consentNoticeVersion }
            : {}),
          updatedByUserId: actorUserId,
          updatedAt: now,
        })
        .where(eq(loyaltyPrograms.restaurantId, restaurantId))
        .returning();

      return toProgramDTO(updated!);
    });
  }

  async listRewards(restaurantId: string, activeOnly = false): Promise<LoyaltyRewardDTO[]> {
    return await this.runTenant(restaurantId, async (executor) => {
      const rows = await executor
        .select({
          reward: loyaltyRewards,
          freeMenuItemName: menuItems.name,
        })
        .from(loyaltyRewards)
        .leftJoin(
          menuItems,
          and(
            eq(menuItems.id, loyaltyRewards.freeMenuItemId),
            eq(menuItems.restaurantId, restaurantId),
          ),
        )
        .where(
          activeOnly
            ? and(eq(loyaltyRewards.restaurantId, restaurantId), eq(loyaltyRewards.isActive, true))
            : eq(loyaltyRewards.restaurantId, restaurantId),
        )
        .orderBy(loyaltyRewards.sortOrder, loyaltyRewards.pointsCost);

      return rows.map((r) => toRewardDTO(r.reward, r.freeMenuItemName ?? null));
    });
  }

  async findRewardById(restaurantId: string, rewardId: string): Promise<LoyaltyRewardDTO | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [row] = await executor
        .select({
          reward: loyaltyRewards,
          freeMenuItemName: menuItems.name,
        })
        .from(loyaltyRewards)
        .leftJoin(
          menuItems,
          and(
            eq(menuItems.id, loyaltyRewards.freeMenuItemId),
            eq(menuItems.restaurantId, restaurantId),
          ),
        )
        .where(and(eq(loyaltyRewards.restaurantId, restaurantId), eq(loyaltyRewards.id, rewardId)))
        .limit(1);

      return row ? toRewardDTO(row.reward, row.freeMenuItemName ?? null) : null;
    });
  }

  async createReward(
    restaurantId: string,
    input: CreateLoyaltyRewardInput,
  ): Promise<LoyaltyRewardDTO> {
    return await this.runTenant(restaurantId, async (executor) => {
      let freeMenuItemName: string | null = null;
      if (input.freeMenuItemId) {
        const [item] = await executor
          .select({ id: menuItems.id, name: menuItems.name })
          .from(menuItems)
          .where(
            and(
              eq(menuItems.restaurantId, restaurantId),
              eq(menuItems.id, input.freeMenuItemId),
              isNull(menuItems.deletedAt),
            ),
          )
          .limit(1);
        if (!item) {
          throw new ConflictError(
            'Selected free reward menu item was not found',
            'INVALID_MENU_ITEM',
          );
        }
        freeMenuItemName = item.name;
      }

      const [created] = await executor
        .insert(loyaltyRewards)
        .values({
          restaurantId,
          title: input.title,
          description: input.description ?? null,
          rewardType: input.rewardType,
          pointsCost: input.pointsCost,
          discountPaise: input.discountPaise ?? null,
          discountPercent: input.discountPercent ?? null,
          maxDiscountPaise: input.maxDiscountPaise ?? null,
          freeMenuItemId: input.freeMenuItemId ?? null,
          minOrderPaise: input.minOrderPaise,
          isActive: input.isActive,
          sortOrder: input.sortOrder,
        })
        .returning();

      return toRewardDTO(created!, freeMenuItemName);
    });
  }

  async updateReward(
    restaurantId: string,
    rewardId: string,
    input: UpdateLoyaltyRewardInput,
  ): Promise<LoyaltyRewardDTO | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [existing] = await executor
        .select()
        .from(loyaltyRewards)
        .where(and(eq(loyaltyRewards.restaurantId, restaurantId), eq(loyaltyRewards.id, rewardId)))
        .limit(1);

      if (!existing) {
        return null;
      }

      const nextMenuItemId =
        input.freeMenuItemId !== undefined ? input.freeMenuItemId : existing.freeMenuItemId;
      let freeMenuItemName: string | null = null;
      if (nextMenuItemId) {
        const [item] = await executor
          .select({ id: menuItems.id, name: menuItems.name })
          .from(menuItems)
          .where(
            and(
              eq(menuItems.restaurantId, restaurantId),
              eq(menuItems.id, nextMenuItemId),
              isNull(menuItems.deletedAt),
            ),
          )
          .limit(1);
        if (!item) {
          throw new ConflictError(
            'Selected free reward menu item was not found',
            'INVALID_MENU_ITEM',
          );
        }
        freeMenuItemName = item.name;
      }

      const [updated] = await executor
        .update(loyaltyRewards)
        .set({
          ...(input.title !== undefined ? { title: input.title } : {}),
          ...(input.description !== undefined ? { description: input.description ?? null } : {}),
          ...(input.rewardType !== undefined ? { rewardType: input.rewardType } : {}),
          ...(input.pointsCost !== undefined ? { pointsCost: input.pointsCost } : {}),
          ...(input.discountPaise !== undefined
            ? { discountPaise: input.discountPaise ?? null }
            : {}),
          ...(input.discountPercent !== undefined
            ? { discountPercent: input.discountPercent ?? null }
            : {}),
          ...(input.maxDiscountPaise !== undefined
            ? { maxDiscountPaise: input.maxDiscountPaise ?? null }
            : {}),
          ...(input.freeMenuItemId !== undefined
            ? { freeMenuItemId: input.freeMenuItemId ?? null }
            : {}),
          ...(input.minOrderPaise !== undefined ? { minOrderPaise: input.minOrderPaise } : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
          updatedAt: new Date(),
        })
        .where(and(eq(loyaltyRewards.restaurantId, restaurantId), eq(loyaltyRewards.id, rewardId)))
        .returning();

      return updated ? toRewardDTO(updated, freeMenuItemName) : null;
    });
  }

  async deleteReward(restaurantId: string, rewardId: string): Promise<boolean> {
    return await this.runTenant(restaurantId, async (executor) => {
      const deleted = await executor
        .delete(loyaltyRewards)
        .where(and(eq(loyaltyRewards.restaurantId, restaurantId), eq(loyaltyRewards.id, rewardId)))
        .returning({ id: loyaltyRewards.id });
      return deleted.length > 0;
    });
  }

  async getAdminAnalyticsSummary(restaurantId: string): Promise<AdminLoyaltyAnalyticsSummaryDTO> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [profileAgg] = await executor
        .select({
          enrolledDinersCount: sql<number>`count(*)::int`,
          totalPointsOutstanding: sql<number>`coalesce(sum(${dinerLoyaltyProfiles.pointsBalance}), 0)::int`,
          totalPointsIssued: sql<number>`coalesce(sum(${dinerLoyaltyProfiles.lifetimePointsEarned}), 0)::int`,
          totalPointsRedeemed: sql<number>`coalesce(sum(${dinerLoyaltyProfiles.lifetimePointsRedeemed}), 0)::int`,
        })
        .from(dinerLoyaltyProfiles)
        .where(eq(dinerLoyaltyProfiles.restaurantId, restaurantId));

      const [favAgg] = await executor
        .select({
          totalFavoritesCount: sql<number>`count(*)::int`,
        })
        .from(dinerFavorites)
        .where(eq(dinerFavorites.restaurantId, restaurantId));

      const [redemptionAgg] = await executor
        .select({
          redemptionsCount: sql<number>`count(*)::int`,
        })
        .from(loyaltyTransactions)
        .where(
          and(
            eq(loyaltyTransactions.restaurantId, restaurantId),
            eq(loyaltyTransactions.entryType, 'redeem_reward'),
          ),
        );

      return {
        enrolledDinersCount: Number(profileAgg?.enrolledDinersCount ?? 0),
        totalPointsOutstanding: Number(profileAgg?.totalPointsOutstanding ?? 0),
        totalPointsIssued: Number(profileAgg?.totalPointsIssued ?? 0),
        totalPointsRedeemed: Number(profileAgg?.totalPointsRedeemed ?? 0),
        totalFavoritesCount: Number(favAgg?.totalFavoritesCount ?? 0),
        redemptionsCount: Number(redemptionAgg?.redemptionsCount ?? 0),
      };
    });
  }

  async createOtpChallenge(params: {
    id: string;
    restaurantId: string;
    phoneHash: string;
    phoneCiphertext: string;
    phoneIv: string;
    phoneTag: string;
    phoneMasked: string;
    displayName: string | null;
    otpHash: string;
    consentVersion: string;
    consentRecordedAt: Date;
    consentIpHash: string | null;
    maxAttempts: number;
    expiresAt: Date;
  }): Promise<DinerOtpChallengeRow> {
    return await this.runTenant(params.restaurantId, async (executor) => {
      const [created] = await executor
        .insert(dinerOtpChallenges)
        .values({
          id: params.id,
          restaurantId: params.restaurantId,
          phoneHash: params.phoneHash,
          phoneCiphertext: params.phoneCiphertext,
          phoneIv: params.phoneIv,
          phoneTag: params.phoneTag,
          phoneMasked: params.phoneMasked,
          displayName: params.displayName,
          otpHash: params.otpHash,
          consentVersion: params.consentVersion,
          consentRecordedAt: params.consentRecordedAt,
          consentIpHash: params.consentIpHash,
          maxAttempts: params.maxAttempts,
          expiresAt: params.expiresAt,
        })
        .returning();
      return created!;
    });
  }

  async countRecentOtpChallenges(
    restaurantId: string,
    phoneHash: string,
    since: Date,
  ): Promise<number> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [row] = await executor
        .select({ count: sql<number>`count(*)::int` })
        .from(dinerOtpChallenges)
        .where(
          and(
            eq(dinerOtpChallenges.restaurantId, restaurantId),
            eq(dinerOtpChallenges.phoneHash, phoneHash),
            gt(dinerOtpChallenges.createdAt, since),
          ),
        );
      return Number(row?.count ?? 0);
    });
  }

  async findOtpChallengeById(
    restaurantId: string,
    challengeId: string,
  ): Promise<DinerOtpChallengeRow | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [row] = await executor
        .select()
        .from(dinerOtpChallenges)
        .where(
          and(
            eq(dinerOtpChallenges.restaurantId, restaurantId),
            eq(dinerOtpChallenges.id, challengeId),
          ),
        )
        .limit(1);
      return row ?? null;
    });
  }

  async incrementOtpAttempts(restaurantId: string, challengeId: string): Promise<void> {
    await this.runTenant(restaurantId, async (executor) => {
      await executor
        .update(dinerOtpChallenges)
        .set({ attempts: sql`${dinerOtpChallenges.attempts} + 1` })
        .where(
          and(
            eq(dinerOtpChallenges.restaurantId, restaurantId),
            eq(dinerOtpChallenges.id, challengeId),
          ),
        );
    });
  }

  async verifyChallengeAndUpsertProfile(params: {
    restaurantId: string;
    challenge: DinerOtpChallengeRow;
    displayName: string | null;
    welcomeBonusPoints: number;
    syncFavoriteMenuItemIds?: string[] | undefined;
  }): Promise<{ profile: DinerLoyaltyProfileDTO; isNewEnrollment: boolean }> {
    return await this.runTenant(params.restaurantId, async (executor) => {
      const now = new Date();
      await executor
        .update(dinerOtpChallenges)
        .set({ consumedAt: now })
        .where(
          and(
            eq(dinerOtpChallenges.restaurantId, params.restaurantId),
            eq(dinerOtpChallenges.id, params.challenge.id),
          ),
        );

      const [existingProfile] = await executor
        .select()
        .from(dinerLoyaltyProfiles)
        .where(
          and(
            eq(dinerLoyaltyProfiles.restaurantId, params.restaurantId),
            eq(dinerLoyaltyProfiles.phoneHash, params.challenge.phoneHash),
          ),
        )
        .limit(1);

      let profileRow: DinerLoyaltyProfileRow;
      let isNewEnrollment = false;

      if (!existingProfile) {
        isNewEnrollment = true;
        const welcomePts = Math.max(0, params.welcomeBonusPoints);
        const [inserted] = await executor
          .insert(dinerLoyaltyProfiles)
          .values({
            restaurantId: params.restaurantId,
            phoneHash: params.challenge.phoneHash,
            phoneCiphertext: params.challenge.phoneCiphertext,
            phoneIv: params.challenge.phoneIv,
            phoneTag: params.challenge.phoneTag,
            phoneMasked: params.challenge.phoneMasked,
            displayName: params.displayName ?? params.challenge.displayName ?? null,
            pointsBalance: welcomePts,
            lifetimePointsEarned: welcomePts,
            lifetimePointsRedeemed: 0,
            visitCount: 0,
            dpdpConsentVersion: params.challenge.consentVersion,
            dpdpConsentRecordedAt: params.challenge.consentRecordedAt,
            dpdpConsentIpHash: params.challenge.consentIpHash,
            lastVerifiedAt: now,
            lastActivityAt: now,
          })
          .returning();
        profileRow = inserted!;

        if (welcomePts > 0) {
          await executor.insert(loyaltyTransactions).values({
            restaurantId: params.restaurantId,
            dinerProfileId: profileRow.id,
            entryType: 'welcome_bonus',
            pointsDelta: welcomePts,
            balanceAfter: welcomePts,
            description: 'Welcome loyalty bonus upon DPDP consent & OTP opt-in',
          });
        }
      } else {
        const nextName =
          params.displayName ?? params.challenge.displayName ?? existingProfile.displayName;
        const [updated] = await executor
          .update(dinerLoyaltyProfiles)
          .set({
            displayName: nextName,
            dpdpConsentVersion: params.challenge.consentVersion,
            dpdpConsentRecordedAt: params.challenge.consentRecordedAt,
            dpdpConsentIpHash: params.challenge.consentIpHash,
            lastVerifiedAt: now,
            lastActivityAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(dinerLoyaltyProfiles.restaurantId, params.restaurantId),
              eq(dinerLoyaltyProfiles.id, existingProfile.id),
            ),
          )
          .returning();
        profileRow = updated!;
      }

      if (params.syncFavoriteMenuItemIds && params.syncFavoriteMenuItemIds.length > 0) {
        const validItems = await executor
          .select({ id: menuItems.id })
          .from(menuItems)
          .where(
            and(
              eq(menuItems.restaurantId, params.restaurantId),
              inArray(menuItems.id, params.syncFavoriteMenuItemIds),
              isNull(menuItems.deletedAt),
            ),
          );

        if (validItems.length > 0) {
          await executor
            .insert(dinerFavorites)
            .values(
              validItems.map((item) => ({
                restaurantId: params.restaurantId,
                dinerProfileId: profileRow.id,
                menuItemId: item.id,
              })),
            )
            .onConflictDoNothing();
        }
      }

      const hydrated = await this.hydrateDinerProfile(executor, params.restaurantId, profileRow);
      return { profile: hydrated, isNewEnrollment };
    });
  }

  async getDinerProfileDTO(
    restaurantId: string,
    profileId: string,
  ): Promise<DinerLoyaltyProfileDTO | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [row] = await executor
        .select()
        .from(dinerLoyaltyProfiles)
        .where(
          and(
            eq(dinerLoyaltyProfiles.restaurantId, restaurantId),
            eq(dinerLoyaltyProfiles.id, profileId),
          ),
        )
        .limit(1);

      if (!row) {
        return null;
      }

      return await this.hydrateDinerProfile(executor, restaurantId, row);
    });
  }

  async toggleFavorite(
    restaurantId: string,
    profileId: string,
    menuItemId: string,
  ): Promise<{ isFavorite: boolean; favoriteMenuItemIds: string[] }> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [item] = await executor
        .select({ id: menuItems.id })
        .from(menuItems)
        .where(
          and(
            eq(menuItems.restaurantId, restaurantId),
            eq(menuItems.id, menuItemId),
            isNull(menuItems.deletedAt),
          ),
        )
        .limit(1);

      if (!item) {
        throw new ConflictError(
          'Menu item does not belong to this restaurant',
          'INVALID_MENU_ITEM',
        );
      }

      const [existing] = await executor
        .select({ id: dinerFavorites.id })
        .from(dinerFavorites)
        .where(
          and(
            eq(dinerFavorites.restaurantId, restaurantId),
            eq(dinerFavorites.dinerProfileId, profileId),
            eq(dinerFavorites.menuItemId, menuItemId),
          ),
        )
        .limit(1);

      let isFavorite: boolean;
      if (existing) {
        await executor
          .delete(dinerFavorites)
          .where(
            and(eq(dinerFavorites.restaurantId, restaurantId), eq(dinerFavorites.id, existing.id)),
          );
        isFavorite = false;
      } else {
        await executor.insert(dinerFavorites).values({
          restaurantId,
          dinerProfileId: profileId,
          menuItemId,
        });
        isFavorite = true;
      }

      const favRows = await executor
        .select({ menuItemId: dinerFavorites.menuItemId })
        .from(dinerFavorites)
        .where(
          and(
            eq(dinerFavorites.restaurantId, restaurantId),
            eq(dinerFavorites.dinerProfileId, profileId),
          ),
        );

      return {
        isFavorite,
        favoriteMenuItemIds: favRows.map((r) => r.menuItemId),
      };
    });
  }

  async deleteDinerProfile(restaurantId: string, profileId: string): Promise<boolean> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [profile] = await executor
        .select({ id: dinerLoyaltyProfiles.id, phoneHash: dinerLoyaltyProfiles.phoneHash })
        .from(dinerLoyaltyProfiles)
        .where(
          and(
            eq(dinerLoyaltyProfiles.restaurantId, restaurantId),
            eq(dinerLoyaltyProfiles.id, profileId),
          ),
        )
        .limit(1);

      if (!profile) {
        return false;
      }

      await executor
        .delete(dinerOtpChallenges)
        .where(
          and(
            eq(dinerOtpChallenges.restaurantId, restaurantId),
            eq(dinerOtpChallenges.phoneHash, profile.phoneHash),
          ),
        );

      await executor
        .delete(dinerLoyaltyProfiles)
        .where(
          and(
            eq(dinerLoyaltyProfiles.restaurantId, restaurantId),
            eq(dinerLoyaltyProfiles.id, profile.id),
          ),
        );

      return true;
    });
  }

  /**
   * Awards loyalty points inside an active order settlement transaction.
   * Safe and idempotent via `uq_loyalty_tx_order_entry`.
   */
  async awardPointsForPaidOrderTx(
    executor: Database,
    params: {
      restaurantId: string;
      orderId: string;
      orderNumber: string;
      dinerProfileId: string;
      subtotalPaise: number;
      discountPaise: number;
    },
  ): Promise<number> {
    const [program] = await executor
      .select()
      .from(loyaltyPrograms)
      .where(eq(loyaltyPrograms.restaurantId, params.restaurantId))
      .limit(1);

    if (!program || !program.isEnabled) {
      return 0;
    }

    const [profile] = await executor
      .select()
      .from(dinerLoyaltyProfiles)
      .where(
        and(
          eq(dinerLoyaltyProfiles.restaurantId, params.restaurantId),
          eq(dinerLoyaltyProfiles.id, params.dinerProfileId),
        ),
      )
      .limit(1);

    if (!profile) {
      return 0;
    }

    const items = await executor
      .select({
        quantity: orderItems.quantity,
        itemLoyaltyPoints: menuItems.loyaltyPoints,
      })
      .from(orderItems)
      .leftJoin(
        menuItems,
        and(
          eq(menuItems.id, orderItems.menuItemId),
          eq(menuItems.restaurantId, params.restaurantId),
        ),
      )
      .where(
        and(
          eq(orderItems.restaurantId, params.restaurantId),
          eq(orderItems.orderId, params.orderId),
        ),
      );

    const itemBonusPoints = items.reduce(
      (sum, row) => sum + Math.max(0, row.itemLoyaltyPoints ?? 0) * Math.max(1, row.quantity),
      0,
    );

    const earnedPoints = computeOrderEarnedPoints({
      pointsPer100Inr: program.pointsPer100Inr,
      netFoodTotalPaise: Math.max(0, params.subtotalPaise - params.discountPaise),
      itemBonusPoints,
    });

    if (earnedPoints <= 0) {
      await executor
        .update(dinerLoyaltyProfiles)
        .set({
          visitCount: profile.visitCount + 1,
          lastActivityAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(dinerLoyaltyProfiles.restaurantId, params.restaurantId),
            eq(dinerLoyaltyProfiles.id, profile.id),
          ),
        );
      return 0;
    }

    const nextBalance = profile.pointsBalance + earnedPoints;
    const [insertedTx] = await executor
      .insert(loyaltyTransactions)
      .values({
        restaurantId: params.restaurantId,
        dinerProfileId: profile.id,
        orderId: params.orderId,
        entryType: 'earn_order',
        pointsDelta: earnedPoints,
        balanceAfter: nextBalance,
        description: `Earned ${earnedPoints} pts from settled order ${params.orderNumber}`,
      })
      .onConflictDoNothing()
      .returning({ id: loyaltyTransactions.id });

    if (!insertedTx) {
      return 0;
    }

    const now = new Date();
    await executor
      .update(dinerLoyaltyProfiles)
      .set({
        pointsBalance: nextBalance,
        lifetimePointsEarned: profile.lifetimePointsEarned + earnedPoints,
        visitCount: profile.visitCount + 1,
        lastActivityAt: now,
        updatedAt: now,
      })
      .where(
        and(
          eq(dinerLoyaltyProfiles.restaurantId, params.restaurantId),
          eq(dinerLoyaltyProfiles.id, profile.id),
        ),
      );

    await executor
      .update(orders)
      .set({ loyaltyPointsEarned: earnedPoints, updatedAt: now })
      .where(and(eq(orders.id, params.orderId), eq(orders.restaurantId, params.restaurantId)));

    return earnedPoints;
  }

  /**
   * Reverses redeemed/earned loyalty points atomically when a linked order is cancelled or refunded.
   */
  async reverseLoyaltyForOrderTx(
    executor: Database,
    params: {
      restaurantId: string;
      orderId: string;
      orderNumber: string;
      dinerProfileId: string;
      rewardId: string | null;
      pointsRedeemed: number;
      pointsEarned: number;
    },
  ): Promise<void> {
    const [profile] = await executor
      .select()
      .from(dinerLoyaltyProfiles)
      .where(
        and(
          eq(dinerLoyaltyProfiles.restaurantId, params.restaurantId),
          eq(dinerLoyaltyProfiles.id, params.dinerProfileId),
        ),
      )
      .limit(1);

    if (!profile) {
      return;
    }

    let runningBalance = profile.pointsBalance;
    let totalEarnedAdjusted = profile.lifetimePointsEarned;
    let totalRedeemedAdjusted = profile.lifetimePointsRedeemed;
    let changed = false;

    if (params.pointsRedeemed > 0) {
      const nextBalance = runningBalance + params.pointsRedeemed;
      const [insertedRefund] = await executor
        .insert(loyaltyTransactions)
        .values({
          restaurantId: params.restaurantId,
          dinerProfileId: profile.id,
          orderId: params.orderId,
          rewardId: params.rewardId,
          entryType: 'redemption_refund',
          pointsDelta: params.pointsRedeemed,
          balanceAfter: nextBalance,
          description: `Refunded ${params.pointsRedeemed} redeemed pts after cancellation of ${params.orderNumber}`,
        })
        .onConflictDoNothing()
        .returning({ id: loyaltyTransactions.id });

      if (insertedRefund) {
        runningBalance = nextBalance;
        totalRedeemedAdjusted = Math.max(0, totalRedeemedAdjusted - params.pointsRedeemed);
        changed = true;
      }
    }

    if (params.pointsEarned > 0) {
      const clawback = Math.min(runningBalance, params.pointsEarned);
      const nextBalance = Math.max(0, runningBalance - clawback);
      const [insertedClawback] = await executor
        .insert(loyaltyTransactions)
        .values({
          restaurantId: params.restaurantId,
          dinerProfileId: profile.id,
          orderId: params.orderId,
          entryType: 'refund_clawback',
          pointsDelta: -clawback,
          balanceAfter: nextBalance,
          description: `Reversed ${clawback} pts from cancelled/refunded order ${params.orderNumber}`,
        })
        .onConflictDoNothing()
        .returning({ id: loyaltyTransactions.id });

      if (insertedClawback) {
        runningBalance = nextBalance;
        totalEarnedAdjusted = Math.max(0, totalEarnedAdjusted - params.pointsEarned);
        changed = true;
      }
    }

    if (changed) {
      const now = new Date();
      await executor
        .update(dinerLoyaltyProfiles)
        .set({
          pointsBalance: runningBalance,
          lifetimePointsEarned: totalEarnedAdjusted,
          lifetimePointsRedeemed: totalRedeemedAdjusted,
          lastActivityAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(dinerLoyaltyProfiles.restaurantId, params.restaurantId),
            eq(dinerLoyaltyProfiles.id, profile.id),
          ),
        );
    }
  }

  private async hydrateDinerProfile(
    executor: Database,
    restaurantId: string,
    row: DinerLoyaltyProfileRow,
  ): Promise<DinerLoyaltyProfileDTO> {
    const [favRows, txRows] = await Promise.all([
      executor
        .select({ menuItemId: dinerFavorites.menuItemId })
        .from(dinerFavorites)
        .where(
          and(
            eq(dinerFavorites.restaurantId, restaurantId),
            eq(dinerFavorites.dinerProfileId, row.id),
          ),
        ),
      executor
        .select()
        .from(loyaltyTransactions)
        .where(
          and(
            eq(loyaltyTransactions.restaurantId, restaurantId),
            eq(loyaltyTransactions.dinerProfileId, row.id),
          ),
        )
        .orderBy(desc(loyaltyTransactions.createdAt))
        .limit(25),
    ]);

    return {
      id: row.id,
      restaurantId: row.restaurantId,
      phoneMasked: row.phoneMasked,
      displayName: row.displayName ?? null,
      pointsBalance: row.pointsBalance,
      lifetimePointsEarned: row.lifetimePointsEarned,
      lifetimePointsRedeemed: row.lifetimePointsRedeemed,
      visitCount: row.visitCount,
      dpdpConsentVersion: row.dpdpConsentVersion,
      dpdpConsentRecordedAt: row.dpdpConsentRecordedAt.toISOString(),
      favoriteMenuItemIds: favRows.map((f) => f.menuItemId),
      recentTransactions: txRows.map(toTransactionDTO),
    };
  }
}

export const loyaltyRepository = new LoyaltyRepository();
