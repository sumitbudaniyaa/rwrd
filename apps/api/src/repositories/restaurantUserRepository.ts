import { and, asc, eq, isNull, or, sql } from 'drizzle-orm';
import { db, type Database } from '../db/index.js';
import { withSystemContext, withTenantContext } from '../db/rls.js';
import {
  restaurantUsers,
  sessions,
  type NewRestaurantUser,
  type RestaurantUser,
} from '../db/schema/index.js';

export class RestaurantUserRepository {
  constructor(private readonly database: Database = db) {}

  private runTenant<T>(restaurantId: string, fn: (executor: Database) => Promise<T>): Promise<T> {
    return this.database !== db ? fn(this.database) : withTenantContext(restaurantId, fn);
  }

  /**
   * Lists non-deleted users for a specific restaurant tenant, optionally filtered by role.
   */
  async findByRestaurant(restaurantId: string, role?: string): Promise<RestaurantUser[]> {
    const conditions = [
      eq(restaurantUsers.restaurantId, restaurantId),
      isNull(restaurantUsers.deletedAt),
    ];
    if (role) {
      conditions.push(eq(restaurantUsers.role, role));
    }

    return await this.runTenant(restaurantId, (executor) =>
      executor
        .select()
        .from(restaurantUsers)
        .where(and(...conditions))
        .orderBy(asc(restaurantUsers.createdAt)),
    );
  }

  /**
   * Retrieves a non-deleted restaurant user strictly scoped to the restaurant tenant.
   */
  async findById(restaurantId: string, userId: string): Promise<RestaurantUser | null> {
    const [row] = await this.runTenant(restaurantId, (executor) =>
      executor
        .select()
        .from(restaurantUsers)
        .where(
          and(
            eq(restaurantUsers.id, userId),
            eq(restaurantUsers.restaurantId, restaurantId),
            isNull(restaurantUsers.deletedAt),
          ),
        )
        .limit(1),
    );
    return row ?? null;
  }

  /**
   * Finds any user row (including soft-deleted for unique email guard) matching global email.
   */
  async findAnyByEmail(email: string): Promise<RestaurantUser | null> {
    const normalized = email.toLowerCase().trim();
    const run = (executor: Database) =>
      executor.select().from(restaurantUsers).where(eq(restaurantUsers.email, normalized)).limit(1);

    const [row] =
      this.database !== db
        ? await run(this.database)
        : await withSystemContext('restaurant_user_email_lookup', run);
    return row ?? null;
  }

  /**
   * Finds a user by restaurant-scoped staff code.
   */
  async findByStaffCode(restaurantId: string, staffCode: string): Promise<RestaurantUser | null> {
    const normalized = staffCode.toLowerCase().trim();
    const [row] = await this.runTenant(restaurantId, (executor) =>
      executor
        .select()
        .from(restaurantUsers)
        .where(
          and(
            eq(restaurantUsers.restaurantId, restaurantId),
            eq(restaurantUsers.staffCode, normalized),
            isNull(restaurantUsers.deletedAt),
          ),
        )
        .limit(1),
    );
    return row ?? null;
  }

  /**
   * Looks up an active, non-deleted tenant user by either email or staffCode for PIN login.
   */
  async findActiveByIdentifier(
    restaurantId: string,
    identifier: string,
  ): Promise<RestaurantUser | null> {
    const normalized = identifier.toLowerCase().trim();
    const [row] = await this.runTenant(restaurantId, (executor) =>
      executor
        .select()
        .from(restaurantUsers)
        .where(
          and(
            eq(restaurantUsers.restaurantId, restaurantId),
            eq(restaurantUsers.isActive, true),
            isNull(restaurantUsers.deletedAt),
            or(eq(restaurantUsers.email, normalized), eq(restaurantUsers.staffCode, normalized)),
          ),
        )
        .limit(1),
    );
    return row ?? null;
  }

  /**
   * Counts active, non-deleted primary admin/owner accounts within a restaurant.
   */
  async countActiveAdmins(restaurantId: string): Promise<number> {
    const [result] = await this.runTenant(restaurantId, (executor) =>
      executor
        .select({ count: sql<number>`count(*)::int` })
        .from(restaurantUsers)
        .where(
          and(
            eq(restaurantUsers.restaurantId, restaurantId),
            eq(restaurantUsers.isActive, true),
            isNull(restaurantUsers.deletedAt),
            or(eq(restaurantUsers.role, 'admin'), eq(restaurantUsers.role, 'owner')),
          ),
        ),
    );
    return result?.count ?? 0;
  }

  /**
   * Creates a new tenant user within RLS context.
   */
  async create(restaurantId: string, data: NewRestaurantUser): Promise<RestaurantUser> {
    const [created] = await this.runTenant(restaurantId, (executor) =>
      executor
        .insert(restaurantUsers)
        .values({
          ...data,
          restaurantId,
        })
        .returning(),
    );
    return created!;
  }

  /**
   * Updates a non-deleted tenant user strictly scoped to restaurantId.
   */
  async update(
    restaurantId: string,
    userId: string,
    patch: Partial<NewRestaurantUser>,
  ): Promise<RestaurantUser | null> {
    const [updated] = await this.runTenant(restaurantId, (executor) =>
      executor
        .update(restaurantUsers)
        .set({
          ...patch,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(restaurantUsers.id, userId),
            eq(restaurantUsers.restaurantId, restaurantId),
            isNull(restaurantUsers.deletedAt),
          ),
        )
        .returning(),
    );
    return updated ?? null;
  }

  /**
   * Soft deletes a tenant user, clears reusable staffCode, and disables login access.
   */
  async softDelete(restaurantId: string, userId: string): Promise<RestaurantUser | null> {
    const now = new Date();
    const [deleted] = await this.runTenant(restaurantId, (executor) =>
      executor
        .update(restaurantUsers)
        .set({
          deletedAt: now,
          isActive: false,
          staffCode: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(restaurantUsers.id, userId),
            eq(restaurantUsers.restaurantId, restaurantId),
            isNull(restaurantUsers.deletedAt),
          ),
        )
        .returning(),
    );
    return deleted ?? null;
  }

  /**
   * Revokes all refresh sessions belonging to the target restaurant user.
   */
  async revokeSessions(restaurantId: string, userId: string): Promise<void> {
    await this.runTenant(restaurantId, (executor) =>
      executor
        .update(sessions)
        .set({ isRevoked: true })
        .where(
          and(
            eq(sessions.restaurantId, restaurantId),
            eq(sessions.userType, 'restaurant_user'),
            eq(sessions.userId, userId),
          ),
        ),
    );
  }
}

export const restaurantUserRepository = new RestaurantUserRepository();
