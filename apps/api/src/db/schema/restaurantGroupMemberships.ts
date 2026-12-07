import { pgTable, uuid, varchar, boolean, timestamp, index, unique } from 'drizzle-orm/pg-core';
import { restaurantGroups } from './restaurantGroups';
import { restaurants } from './restaurants';
import { restaurantUsers } from './restaurantUsers';

export const restaurantGroupMemberships = pgTable(
  'restaurant_group_memberships',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    groupId: uuid('group_id')
      .notNull()
      .references(() => restaurantGroups.id, { onDelete: 'cascade' }),
    restaurantId: uuid('restaurant_id')
      .notNull()
      .references(() => restaurants.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => restaurantUsers.id, { onDelete: 'cascade' }),
    role: varchar('role', { length: 50 }).default('manager').notNull(), // 'owner' | 'admin' | 'manager'
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique('uq_branch_membership_tenant_user').on(table.restaurantId, table.userId),
    index('idx_branch_membership_user').on(table.userId, table.isActive),
    index('idx_branch_membership_group_rest').on(table.groupId, table.restaurantId),
  ],
);

export type RestaurantGroupMembership = typeof restaurantGroupMemberships.$inferSelect;
export type NewRestaurantGroupMembership = typeof restaurantGroupMemberships.$inferInsert;
