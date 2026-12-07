import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  ALLOWED_ORDER_STATUS_TRANSITIONS,
  CURRENCY,
  calculateOrderPricing,
  computeLoyaltyRewardDiscountPaise,
  computeOrderLineTotalPaise,
  computeOrderPaymentBalances,
  type CancelOrderInput,
  type DeductedIngredientSnapshot,
  type OrderDTO,
  type OrderItemDTO,
  type OrderItemInput,
  type OrderItemKitchenStatus,
  type OrderPaymentDTO,
  type OrderPaymentMode,
  type OrderPlacedBy,
  type OrderStatus,
  type OrderType,
  type PlaceOrderResponse,
  type RecordCounterPaymentInput,
  type RecordSplitPaymentsInput,
  type SelectedModifierSnapshot,
  type SplitItemAllocation,
} from '@tiptable/shared';
import { db, type Database } from '../db/index.js';
import { withSystemContext, withTenantContext } from '../db/rls.js';
import {
  categories,
  dinerLoyaltyProfiles,
  inventoryItems,
  loyaltyRewards,
  loyaltyTransactions,
  menuItems,
  modifierGroups,
  modifierOptions,
  orderItems,
  orderPayments,
  orders,
  paymentWebhookEvents,
  recipeIngredients,
  tableSessions,
  tables,
  type MenuItem,
  type ModifierGroup,
  type ModifierOption,
  type OrderItemRow,
  type OrderPaymentRow,
  type OrderRow,
} from '../db/schema/index.js';
import {
  BadRequestError,
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../errors/appError.js';
import { loyaltyRepository } from './loyaltyRepository.js';

export interface MenuAvailabilityChange {
  menuItemId: string;
  itemName: string;
  isAvailable: boolean;
}

export interface PlaceOrderTransactionParams {
  restaurantId: string;
  tableId: string | null;
  tableSessionId: string | null;
  idempotencyKey: string;
  requestHash: string;
  orderType: OrderType;
  placedBy: OrderPlacedBy;
  placedByUserId: string | null;
  paymentMode: OrderPaymentMode;
  gstRateBps: number;
  guestName: string | null;
  guestNotes: string | null;
  loyaltyDinerId?: string | null;
  loyaltyRewardId?: string | null;
  items: OrderItemInput[];
  onMenuAvailabilityChanged?: (changes: MenuAvailabilityChange[]) => void;
}

export interface ListOrdersFilter {
  status?: OrderStatus | undefined;
  orderType?: OrderType | undefined;
  tableSessionId?: string | undefined;
  tableId?: string | undefined;
  limit?: number | undefined;
}

function toOrderItemDTO(row: OrderItemRow): OrderItemDTO {
  return {
    id: row.id,
    orderId: row.orderId,
    menuItemId: row.menuItemId ?? null,
    itemName: row.itemName,
    dietaryType: row.dietaryType,
    quantity: row.quantity,
    unitBasePricePaise: row.unitBasePricePaise,
    modifiersTotalPaise: row.modifiersTotalPaise,
    lineTotalPaise: row.lineTotalPaise,
    selectedModifiers: (row.selectedModifiers as SelectedModifierSnapshot[]) ?? [],
    specialInstructions: row.specialInstructions ?? null,
    kitchenStatus: row.kitchenStatus,
    inventoryDeducted: row.inventoryDeducted,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toOrderPaymentDTO(row: OrderPaymentRow): OrderPaymentDTO {
  return {
    id: row.id,
    orderId: row.orderId,
    provider: row.provider,
    status: row.status,
    amountPaise: row.amountPaise,
    currency: row.currency,
    splitLabel: row.splitLabel ?? null,
    splitItems: (row.splitItems as SplitItemAllocation[] | null | undefined) ?? null,
    gatewayOrderId: row.gatewayOrderId ?? null,
    gatewayPaymentId: row.gatewayPaymentId ?? null,
    collectedByUserId: row.collectedByUserId ?? null,
    notes: row.notes ?? null,
    paidAt: row.paidAt ? row.paidAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toOrderDTO(
  row: OrderRow,
  tableNumber: string | null,
  items: OrderItemDTO[],
  payments: OrderPaymentDTO[],
): OrderDTO {
  const { paidPaise, remainingPaise } = computeOrderPaymentBalances(row.totalPaise, payments);
  return {
    id: row.id,
    restaurantId: row.restaurantId,
    tableId: row.tableId ?? null,
    tableNumber,
    tableSessionId: row.tableSessionId ?? null,
    orderNumber: row.orderNumber,
    tokenNumber: row.tokenNumber ?? null,
    idempotencyKey: row.idempotencyKey,
    orderType: row.orderType,
    placedBy: row.placedBy,
    placedByUserId: row.placedByUserId ?? null,
    guestName: row.guestName ?? null,
    guestNotes: row.guestNotes ?? null,
    status: row.status,
    paymentMode: row.paymentMode,
    paymentStatus: row.paymentStatus,
    subtotalPaise: row.subtotalPaise,
    gstRateBps: row.gstRateBps,
    cgstPaise: row.cgstPaise,
    sgstPaise: row.sgstPaise,
    taxPaise: row.taxPaise,
    discountPaise: row.discountPaise,
    totalPaise: row.totalPaise,
    loyaltyDinerId: row.loyaltyDinerId ?? null,
    loyaltyRewardId: row.loyaltyRewardId ?? null,
    loyaltyPointsRedeemed: row.loyaltyPointsRedeemed ?? 0,
    loyaltyPointsEarned: row.loyaltyPointsEarned ?? 0,
    paidPaise,
    remainingPaise,
    takeawayCollectedAt: row.takeawayCollectedAt ? row.takeawayCollectedAt.toISOString() : null,
    confirmedAt: row.confirmedAt ? row.confirmedAt.toISOString() : null,
    preparingAt: row.preparingAt ? row.preparingAt.toISOString() : null,
    readyAt: row.readyAt ? row.readyAt.toISOString() : null,
    servedAt: row.servedAt ? row.servedAt.toISOString() : null,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
    cancelReason: row.cancelReason ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    items,
    payments,
  };
}

interface PreparedOrderLine {
  menuItem: MenuItem;
  quantity: number;
  unitBasePricePaise: number;
  modifiersTotalPaise: number;
  lineTotalPaise: number;
  selectedModifiers: SelectedModifierSnapshot[];
  deductedIngredients: DeductedIngredientSnapshot[];
  trackStockDeducted: boolean;
  specialInstructions: string | null;
}

export class OrderRepository {
  constructor(private readonly database: Database = db) {}

  private runTenant<T>(restaurantId: string, fn: (executor: Database) => Promise<T>): Promise<T> {
    return this.database !== db ? fn(this.database) : withTenantContext(restaurantId, fn);
  }

  private runSystem<T>(reason: string, fn: (executor: Database) => Promise<T>): Promise<T> {
    return this.database !== db ? fn(this.database) : withSystemContext(reason, fn);
  }

  private async acquireAdvisoryLock(
    executor: Database,
    namespace: string,
    key: string,
  ): Promise<void> {
    if (typeof (executor as { execute?: unknown }).execute === 'function') {
      await executor.execute(
        sql`SELECT pg_advisory_xact_lock(hashtext(${namespace}), hashtext(${key}))`,
      );
    }
  }

  private async lockRowsForUpdate(
    executor: Database,
    tableName: 'menu_items' | 'inventory_items' | 'diner_loyalty_profiles' | 'orders',
    restaurantId: string,
    sortedIds: string[],
  ): Promise<void> {
    if (sortedIds.length === 0) {
      return;
    }
    if (typeof (executor as { execute?: unknown }).execute !== 'function') {
      return;
    }

    const tbl = sql.raw(tableName);
    await executor.execute(
      sql`SELECT id FROM ${tbl} WHERE restaurant_id = ${restaurantId}::uuid AND id IN (${sql.join(
        sortedIds.map((id) => sql`${id}::uuid`),
        sql`, `,
      )}) ORDER BY id FOR UPDATE`,
    );
  }

  private async hydrateOrders(
    executor: Database,
    restaurantId: string,
    orderRows: OrderRow[],
  ): Promise<OrderDTO[]> {
    if (orderRows.length === 0) {
      return [];
    }

    const orderIds = orderRows.map((o) => o.id);
    const tableIds = Array.from(
      new Set(orderRows.map((o) => o.tableId).filter((id): id is string => Boolean(id))),
    );

    const [itemRows, paymentRows, tableRows] = await Promise.all([
      executor
        .select()
        .from(orderItems)
        .where(
          and(eq(orderItems.restaurantId, restaurantId), inArray(orderItems.orderId, orderIds)),
        )
        .orderBy(asc(orderItems.createdAt)),
      executor
        .select()
        .from(orderPayments)
        .where(
          and(
            eq(orderPayments.restaurantId, restaurantId),
            inArray(orderPayments.orderId, orderIds),
          ),
        )
        .orderBy(asc(orderPayments.createdAt)),
      tableIds.length > 0
        ? executor
            .select({ id: tables.id, tableNumber: tables.tableNumber })
            .from(tables)
            .where(and(eq(tables.restaurantId, restaurantId), inArray(tables.id, tableIds)))
        : Promise.resolve([]),
    ]);

    const itemsByOrder = new Map<string, OrderItemDTO[]>();
    for (const item of itemRows) {
      const list = itemsByOrder.get(item.orderId) ?? [];
      list.push(toOrderItemDTO(item));
      itemsByOrder.set(item.orderId, list);
    }

    const paymentsByOrder = new Map<string, OrderPaymentDTO[]>();
    for (const payment of paymentRows) {
      const list = paymentsByOrder.get(payment.orderId) ?? [];
      list.push(toOrderPaymentDTO(payment));
      paymentsByOrder.set(payment.orderId, list);
    }

    const tableNameById = new Map(tableRows.map((t) => [t.id, t.tableNumber]));

    return orderRows.map((row) =>
      toOrderDTO(
        row,
        row.tableId ? (tableNameById.get(row.tableId) ?? null) : null,
        itemsByOrder.get(row.id) ?? [],
        paymentsByOrder.get(row.id) ?? [],
      ),
    );
  }

  private async resolveOrOpenSessionForOrder(
    executor: Database,
    params: PlaceOrderTransactionParams,
  ): Promise<{ tableId: string | null; tableSessionId: string | null }> {
    let resolvedTableId = params.tableId;
    let resolvedSessionId = params.tableSessionId;

    if (resolvedSessionId) {
      const [session] = await executor
        .select()
        .from(tableSessions)
        .where(
          and(
            eq(tableSessions.id, resolvedSessionId),
            eq(tableSessions.restaurantId, params.restaurantId),
          ),
        )
        .limit(1);

      if (!session) {
        throw new NotFoundError('Table session not found');
      }
      if (session.status === 'closed') {
        throw new ConflictError('Cannot place order on a closed table session', 'SESSION_CLOSED');
      }
      if (params.placedBy === 'diner' && session.status === 'billing') {
        throw new ConflictError(
          'This table is settling its bill. Please contact your waiter to add more items.',
          'TABLE_BILLING_LOCKED',
        );
      }
      resolvedTableId = resolvedTableId ?? session.tableId;
      return { tableId: resolvedTableId, tableSessionId: session.id };
    }

    if (!resolvedTableId) {
      return { tableId: null, tableSessionId: null };
    }

    const [tableRow] = await executor
      .select()
      .from(tables)
      .where(
        and(
          eq(tables.id, resolvedTableId),
          eq(tables.restaurantId, params.restaurantId),
          eq(tables.isActive, true),
        ),
      )
      .limit(1);

    if (!tableRow) {
      throw new NotFoundError('Dining table not found or inactive');
    }

    const [liveSession] = await executor
      .select()
      .from(tableSessions)
      .where(
        and(
          eq(tableSessions.restaurantId, params.restaurantId),
          eq(tableSessions.tableId, tableRow.id),
          inArray(tableSessions.status, ['open', 'billing']),
        ),
      )
      .limit(1);

    if (liveSession) {
      if (params.placedBy === 'diner' && liveSession.status === 'billing') {
        throw new ConflictError(
          'This table is settling its bill. Please contact your waiter to add more items.',
          'TABLE_BILLING_LOCKED',
        );
      }
      return { tableId: tableRow.id, tableSessionId: liveSession.id };
    }

    if (tableRow.isReserved) {
      await executor
        .update(tables)
        .set({
          isReserved: false,
          reservationName: null,
          reservationPartySize: null,
          reservationTime: null,
          reservationNote: null,
          updatedAt: new Date(),
        })
        .where(and(eq(tables.id, tableRow.id), eq(tables.restaurantId, params.restaurantId)));
    }

    const [createdSession] = await executor
      .insert(tableSessions)
      .values({
        restaurantId: params.restaurantId,
        tableId: tableRow.id,
        status: 'open',
        openedBy: params.placedBy === 'diner' ? 'qr' : 'staff',
        openedByUserId: params.placedByUserId,
      })
      .returning();

    if (!createdSession) {
      throw new Error('Failed to open active dining session for order');
    }

    return { tableId: tableRow.id, tableSessionId: createdSession.id };
  }

  private validateAndBuildModifierSnapshots(
    item: MenuItem,
    lineInput: OrderItemInput,
    itemGroups: ModifierGroup[],
    optionsById: Map<string, ModifierOption>,
  ): SelectedModifierSnapshot[] {
    const groupById = new Map(itemGroups.map((g) => [g.id, g]));
    const selectedByGroup = new Map<string, number>();
    const seenOptions = new Map<string, { option: ModifierOption; quantity: number }>();

    for (const sel of lineInput.selectedModifiers) {
      const opt = optionsById.get(sel.modifierOptionId);
      if (!opt || !groupById.has(opt.modifierGroupId)) {
        throw new ValidationError(
          `Modifier option '${sel.modifierOptionId}' does not belong to '${item.name}'`,
        );
      }
      if (!opt.isAvailable) {
        throw new ConflictError(
          `Modifier '${opt.name}' for '${item.name}' is currently unavailable`,
          'MODIFIER_UNAVAILABLE',
        );
      }
      const nextQty = (seenOptions.get(opt.id)?.quantity ?? 0) + sel.quantity;
      if (nextQty > opt.maxQty) {
        throw new ValidationError(
          `Modifier '${opt.name}' allows at most ${opt.maxQty} unit(s) per item`,
        );
      }
      seenOptions.set(opt.id, { option: opt, quantity: nextQty });
    }

    for (const { option } of seenOptions.values()) {
      selectedByGroup.set(
        option.modifierGroupId,
        (selectedByGroup.get(option.modifierGroupId) ?? 0) + 1,
      );
    }

    for (const group of itemGroups) {
      const count = selectedByGroup.get(group.id) ?? 0;
      const minRequired = group.isRequired ? Math.max(1, group.minSelect) : group.minSelect;
      if (count < minRequired) {
        throw new ValidationError(
          `Please select at least ${minRequired} option(s) for '${group.name}' on '${item.name}'`,
        );
      }
      if (count > group.maxSelect || (group.selectionType === 'single' && count > 1)) {
        throw new ValidationError(
          `'${group.name}' allows at most ${group.selectionType === 'single' ? 1 : group.maxSelect} option(s) on '${item.name}'`,
        );
      }
    }

    const snapshots: SelectedModifierSnapshot[] = [];
    for (const { option, quantity } of seenOptions.values()) {
      const group = groupById.get(option.modifierGroupId)!;
      snapshots.push({
        modifierGroupId: group.id,
        modifierOptionId: option.id,
        groupName: group.name,
        optionName: option.name,
        quantity,
        priceDeltaPaise: option.priceDeltaPaise,
      });
    }
    return snapshots;
  }

  /**
   * Atomically validates idempotency, opens/joins a table session, computes authoritative server pricing,
   * deducts tracked dish stock & ingredient recipes, and writes the order + payment ledger inside RLS.
   */
  async placeOrder(params: PlaceOrderTransactionParams): Promise<PlaceOrderResponse> {
    const availabilityChanges: MenuAvailabilityChange[] = [];
    const outcome = await this.runTenant(params.restaurantId, async (executor) => {
      await this.acquireAdvisoryLock(
        executor,
        `${params.restaurantId}:idem`,
        params.idempotencyKey,
      );

      const [existingOrder] = await executor
        .select()
        .from(orders)
        .where(
          and(
            eq(orders.restaurantId, params.restaurantId),
            eq(orders.idempotencyKey, params.idempotencyKey),
          ),
        )
        .limit(1);

      if (existingOrder) {
        if (existingOrder.requestHash !== params.requestHash) {
          throw new ConflictError(
            'Idempotency key was already used with a different order payload',
            'IDEMPOTENCY_KEY_CONFLICT',
          );
        }
        const [hydrated] = await this.hydrateOrders(executor, params.restaurantId, [existingOrder]);
        return {
          order: hydrated!,
          idempotentReplay: true,
        };
      }

      const { tableId, tableSessionId } = await this.resolveOrOpenSessionForOrder(executor, params);

      const sortedMenuItemIds = Array.from(new Set(params.items.map((i) => i.menuItemId))).sort();
      await this.lockRowsForUpdate(executor, 'menu_items', params.restaurantId, sortedMenuItemIds);

      const menuRows = await executor
        .select()
        .from(menuItems)
        .where(
          and(
            eq(menuItems.restaurantId, params.restaurantId),
            inArray(menuItems.id, sortedMenuItemIds),
            isNull(menuItems.deletedAt),
          ),
        );

      const menuMap = new Map(menuRows.map((m) => [m.id, m]));
      if (menuMap.size !== sortedMenuItemIds.length) {
        const missingId = sortedMenuItemIds.find((id) => !menuMap.has(id));
        throw new NotFoundError(`Menu item '${missingId}' was not found`);
      }

      const categoryIds = Array.from(new Set(menuRows.map((m) => m.categoryId)));
      const categoryRows = await executor
        .select({ id: categories.id, isActive: categories.isActive })
        .from(categories)
        .where(
          and(
            eq(categories.restaurantId, params.restaurantId),
            inArray(categories.id, categoryIds),
            isNull(categories.deletedAt),
          ),
        );
      const activeCategorySet = new Set(categoryRows.filter((c) => c.isActive).map((c) => c.id));

      const demandedMenuQty = new Map<string, number>();
      for (const itemInput of params.items) {
        const menuRow = menuMap.get(itemInput.menuItemId)!;
        if (!activeCategorySet.has(menuRow.categoryId) || !menuRow.isAvailable) {
          throw new ConflictError(
            `'${menuRow.name}' is currently unavailable for ordering`,
            'MENU_ITEM_UNAVAILABLE',
          );
        }
        demandedMenuQty.set(
          menuRow.id,
          (demandedMenuQty.get(menuRow.id) ?? 0) + itemInput.quantity,
        );
      }

      for (const [menuItemId, totalQty] of demandedMenuQty.entries()) {
        const menuRow = menuMap.get(menuItemId)!;
        if (menuRow.trackStock) {
          const available = menuRow.stockQuantity ?? 0;
          if (available < totalQty) {
            throw new ConflictError(
              `Insufficient stock for '${menuRow.name}' (available: ${available}, requested: ${totalQty})`,
              'INSUFFICIENT_STOCK',
            );
          }
        }
      }

      const [groupRows, recipeRows] = await Promise.all([
        executor
          .select()
          .from(modifierGroups)
          .where(
            and(
              eq(modifierGroups.restaurantId, params.restaurantId),
              inArray(modifierGroups.menuItemId, sortedMenuItemIds),
            ),
          )
          .orderBy(asc(modifierGroups.sortOrder)),
        executor
          .select()
          .from(recipeIngredients)
          .where(
            and(
              eq(recipeIngredients.restaurantId, params.restaurantId),
              inArray(recipeIngredients.menuItemId, sortedMenuItemIds),
            ),
          ),
      ]);

      const groupIds = groupRows.map((g) => g.id);
      const optionRows =
        groupIds.length > 0
          ? await executor
              .select()
              .from(modifierOptions)
              .where(
                and(
                  eq(modifierOptions.restaurantId, params.restaurantId),
                  inArray(modifierOptions.modifierGroupId, groupIds),
                ),
              )
          : [];

      const groupsByItem = new Map<string, ModifierGroup[]>();
      for (const grp of groupRows) {
        const list = groupsByItem.get(grp.menuItemId) ?? [];
        list.push(grp);
        groupsByItem.set(grp.menuItemId, list);
      }
      const optionsById = new Map(optionRows.map((opt) => [opt.id, opt]));

      const recipesByItem = new Map<string, typeof recipeRows>();
      const totalIngredientNeed = new Map<string, number>();
      for (const rec of recipeRows) {
        const list = recipesByItem.get(rec.menuItemId) ?? [];
        list.push(rec);
        recipesByItem.set(rec.menuItemId, list);
      }

      const preparedLines: PreparedOrderLine[] = [];
      for (const itemInput of params.items) {
        const menuRow = menuMap.get(itemInput.menuItemId)!;
        const itemGroups = groupsByItem.get(menuRow.id) ?? [];
        const selectedModifiers = this.validateAndBuildModifierSnapshots(
          menuRow,
          itemInput,
          itemGroups,
          optionsById,
        );

        const { modifiersTotalPaise, lineTotalPaise } = computeOrderLineTotalPaise(
          menuRow.basePricePaise,
          selectedModifiers,
          itemInput.quantity,
        );

        const itemRecipes = recipesByItem.get(menuRow.id) ?? [];
        const deductedIngredients: DeductedIngredientSnapshot[] = [];
        for (const rec of itemRecipes) {
          const needed = Number((Number(rec.quantityRequired) * itemInput.quantity).toFixed(3));
          if (needed > 0) {
            deductedIngredients.push({
              inventoryItemId: rec.inventoryItemId,
              quantityDeducted: needed,
            });
            totalIngredientNeed.set(
              rec.inventoryItemId,
              Number(((totalIngredientNeed.get(rec.inventoryItemId) ?? 0) + needed).toFixed(3)),
            );
          }
        }

        preparedLines.push({
          menuItem: menuRow,
          quantity: itemInput.quantity,
          unitBasePricePaise: menuRow.basePricePaise,
          modifiersTotalPaise,
          lineTotalPaise,
          selectedModifiers,
          deductedIngredients,
          trackStockDeducted: menuRow.trackStock,
          specialInstructions: itemInput.specialInstructions ?? null,
        });
      }

      const sortedIngredientIds = Array.from(totalIngredientNeed.keys()).sort();
      if (sortedIngredientIds.length > 0) {
        await this.lockRowsForUpdate(
          executor,
          'inventory_items',
          params.restaurantId,
          sortedIngredientIds,
        );

        const invRows = await executor
          .select()
          .from(inventoryItems)
          .where(
            and(
              eq(inventoryItems.restaurantId, params.restaurantId),
              inArray(inventoryItems.id, sortedIngredientIds),
              isNull(inventoryItems.deletedAt),
            ),
          );

        const invMap = new Map(invRows.map((i) => [i.id, i]));
        for (const invId of sortedIngredientIds) {
          const invRow = invMap.get(invId);
          if (!invRow || !invRow.isActive) {
            throw new ConflictError(
              'A recipe ingredient required for this order is currently inactive or unavailable',
              'INSUFFICIENT_STOCK',
            );
          }
          const requiredQty = totalIngredientNeed.get(invId) ?? 0;
          const currentStock = Number(invRow.currentStock);
          const nextStock = Number((currentStock - requiredQty).toFixed(3));
          if (nextStock < 0) {
            throw new ConflictError(
              `Insufficient ingredient stock for '${invRow.name}' (available: ${currentStock}, needed: ${requiredQty})`,
              'INSUFFICIENT_STOCK',
            );
          }
        }

        for (const invId of sortedIngredientIds) {
          const invRow = invMap.get(invId)!;
          const requiredQty = totalIngredientNeed.get(invId) ?? 0;
          const nextStock = Math.max(
            0,
            Number((Number(invRow.currentStock) - requiredQty).toFixed(3)),
          );
          await executor
            .update(inventoryItems)
            .set({
              currentStock: nextStock.toFixed(3),
              updatedAt: new Date(),
            })
            .where(
              and(
                eq(inventoryItems.id, invId),
                eq(inventoryItems.restaurantId, params.restaurantId),
              ),
            );
        }
      }

      for (const [menuItemId, totalQty] of demandedMenuQty.entries()) {
        const menuRow = menuMap.get(menuItemId)!;
        if (menuRow.trackStock) {
          const nextStock = Math.max(0, (menuRow.stockQuantity ?? 0) - totalQty);
          await executor
            .update(menuItems)
            .set({
              stockQuantity: nextStock,
              isAvailable: nextStock > 0,
              updatedAt: new Date(),
            })
            .where(
              and(eq(menuItems.id, menuItemId), eq(menuItems.restaurantId, params.restaurantId)),
            );
          if (menuRow.isAvailable && nextStock === 0) {
            availabilityChanges.push({
              menuItemId,
              itemName: menuRow.name,
              isAvailable: false,
            });
          }
        }
      }

      let discountPaise = 0;
      let loyaltyDinerId: string | null = null;
      let loyaltyRewardId: string | null = null;
      let loyaltyPointsRedeemed = 0;
      let redeemedDinerProfile: {
        id: string;
        pointsBalance: number;
        lifetimePointsRedeemed: number;
      } | null = null;
      let appliedRewardMeta: { id: string; title: string; pointsCost: number } | null = null;

      if (params.loyaltyDinerId) {
        await this.lockRowsForUpdate(executor, 'diner_loyalty_profiles', params.restaurantId, [
          params.loyaltyDinerId,
        ]);
        const [profile] = await executor
          .select()
          .from(dinerLoyaltyProfiles)
          .where(
            and(
              eq(dinerLoyaltyProfiles.restaurantId, params.restaurantId),
              eq(dinerLoyaltyProfiles.id, params.loyaltyDinerId),
            ),
          )
          .limit(1);

        if (!profile) {
          throw new NotFoundError('Verified diner loyalty profile was not found');
        }

        loyaltyDinerId = profile.id;
        redeemedDinerProfile = profile;

        if (params.loyaltyRewardId) {
          const [reward] = await executor
            .select()
            .from(loyaltyRewards)
            .where(
              and(
                eq(loyaltyRewards.restaurantId, params.restaurantId),
                eq(loyaltyRewards.id, params.loyaltyRewardId),
                eq(loyaltyRewards.isActive, true),
              ),
            )
            .limit(1);

          if (!reward) {
            throw new NotFoundError('Selected loyalty reward is unavailable or inactive');
          }

          if (profile.pointsBalance < reward.pointsCost) {
            throw new ConflictError(
              `Insufficient loyalty points: need ${reward.pointsCost} pts, available ${profile.pointsBalance} pts`,
              'INSUFFICIENT_LOYALTY_POINTS',
            );
          }

          const rawSubtotalPaise = preparedLines.reduce((sum, l) => sum + l.lineTotalPaise, 0);
          if (rawSubtotalPaise < reward.minOrderPaise) {
            throw new BadRequestError(
              `This reward requires a minimum food subtotal of ₹${(reward.minOrderPaise / 100).toFixed(2)}`,
            );
          }

          let freeItemUnitPricePaise: number | null = null;
          if (reward.rewardType === 'free_item') {
            const matchedLine = preparedLines.find(
              (l) => reward.freeMenuItemId && l.menuItem.id === reward.freeMenuItemId,
            );
            if (!matchedLine) {
              throw new BadRequestError(
                'Selected free-item reward dish must be included in your order cart',
              );
            }
            freeItemUnitPricePaise = matchedLine.unitBasePricePaise;
          }

          discountPaise = computeLoyaltyRewardDiscountPaise({
            rewardType: reward.rewardType,
            discountPaise: reward.discountPaise,
            discountPercent: reward.discountPercent,
            maxDiscountPaise: reward.maxDiscountPaise,
            minOrderPaise: reward.minOrderPaise,
            subtotalPaise: rawSubtotalPaise,
            freeItemUnitPricePaise,
          });

          if (discountPaise <= 0) {
            throw new BadRequestError('Selected loyalty reward does not apply to this order');
          }

          loyaltyRewardId = reward.id;
          loyaltyPointsRedeemed = reward.pointsCost;
          appliedRewardMeta = { id: reward.id, title: reward.title, pointsCost: reward.pointsCost };
        }
      }

      const pricing = calculateOrderPricing(
        preparedLines.map((l) => l.lineTotalPaise),
        params.gstRateBps,
        discountPaise,
      );

      await this.acquireAdvisoryLock(executor, `${params.restaurantId}:order_num`, 'seq');
      const existingOrderRows = await executor
        .select({ id: orders.id, orderType: orders.orderType })
        .from(orders)
        .where(eq(orders.restaurantId, params.restaurantId));
      const orderNumber = `ORD-${String(existingOrderRows.length + 1).padStart(4, '0')}`;
      const takeawayCount = existingOrderRows.filter((r) => r.orderType === 'takeaway').length;
      const tokenNumber =
        params.orderType === 'takeaway' ? `TK-${String(takeawayCount + 1).padStart(2, '0')}` : null;

      const initialStatus: OrderStatus = params.placedBy === 'diner' ? 'pending' : 'confirmed';
      const now = new Date();
      const [createdOrder] = await executor
        .insert(orders)
        .values({
          restaurantId: params.restaurantId,
          tableId,
          tableSessionId,
          orderNumber,
          tokenNumber,
          idempotencyKey: params.idempotencyKey,
          requestHash: params.requestHash,
          orderType: params.orderType,
          placedBy: params.placedBy,
          placedByUserId: params.placedByUserId,
          guestName: params.guestName,
          guestNotes: params.guestNotes,
          status: initialStatus,
          confirmedAt: initialStatus === 'confirmed' ? now : null,
          paymentMode: params.paymentMode,
          paymentStatus: params.paymentMode === 'online' ? 'pending_online' : 'unpaid',
          subtotalPaise: pricing.subtotalPaise,
          gstRateBps: pricing.gstRateBps,
          cgstPaise: pricing.cgstPaise,
          sgstPaise: pricing.sgstPaise,
          taxPaise: pricing.taxPaise,
          discountPaise: pricing.discountPaise,
          totalPaise: pricing.totalPaise,
          ...(loyaltyDinerId
            ? {
                loyaltyDinerId,
                loyaltyRewardId,
                loyaltyPointsRedeemed,
              }
            : {}),
        })
        .returning();

      if (!createdOrder) {
        throw new Error('Failed to create order record');
      }

      if (redeemedDinerProfile && appliedRewardMeta && loyaltyPointsRedeemed > 0) {
        const nextBalance = redeemedDinerProfile.pointsBalance - loyaltyPointsRedeemed;
        await executor
          .update(dinerLoyaltyProfiles)
          .set({
            pointsBalance: nextBalance,
            lifetimePointsRedeemed:
              redeemedDinerProfile.lifetimePointsRedeemed + loyaltyPointsRedeemed,
            lastActivityAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(dinerLoyaltyProfiles.restaurantId, params.restaurantId),
              eq(dinerLoyaltyProfiles.id, redeemedDinerProfile.id),
            ),
          );

        await executor.insert(loyaltyTransactions).values({
          restaurantId: params.restaurantId,
          dinerProfileId: redeemedDinerProfile.id,
          orderId: createdOrder.id,
          rewardId: appliedRewardMeta.id,
          entryType: 'redeem_reward',
          pointsDelta: -loyaltyPointsRedeemed,
          balanceAfter: nextBalance,
          description: `Redeemed "${appliedRewardMeta.title}" on order ${orderNumber}`,
        });
      }

      const insertedItems = await executor
        .insert(orderItems)
        .values(
          preparedLines.map((line) => ({
            restaurantId: params.restaurantId,
            orderId: createdOrder.id,
            menuItemId: line.menuItem.id,
            itemName: line.menuItem.name,
            dietaryType: line.menuItem.dietaryType,
            quantity: line.quantity,
            unitBasePricePaise: line.unitBasePricePaise,
            modifiersTotalPaise: line.modifiersTotalPaise,
            lineTotalPaise: line.lineTotalPaise,
            selectedModifiers: line.selectedModifiers,
            deductedIngredients: line.deductedIngredients,
            trackStockDeducted: line.trackStockDeducted,
            specialInstructions: line.specialInstructions,
            kitchenStatus: 'pending' as OrderItemKitchenStatus,
            inventoryDeducted: line.trackStockDeducted || line.deductedIngredients.length > 0,
          })),
        )
        .returning();

      const [insertedPayment] = await executor
        .insert(orderPayments)
        .values({
          restaurantId: params.restaurantId,
          orderId: createdOrder.id,
          provider: params.paymentMode === 'online' ? 'razorpay' : 'counter_cash',
          status: 'pending',
          amountPaise: pricing.totalPaise,
          currency: CURRENCY,
        })
        .returning();

      let tableNumber: string | null = null;
      if (tableId) {
        const [tbl] = await executor
          .select({ tableNumber: tables.tableNumber })
          .from(tables)
          .where(and(eq(tables.id, tableId), eq(tables.restaurantId, params.restaurantId)))
          .limit(1);
        tableNumber = tbl?.tableNumber ?? null;
      }

      return {
        order: toOrderDTO(
          createdOrder,
          tableNumber,
          insertedItems.map(toOrderItemDTO),
          insertedPayment ? [toOrderPaymentDTO(insertedPayment)] : [],
        ),
        idempotentReplay: false,
      };
    });

    if (!outcome.idempotentReplay && availabilityChanges.length > 0) {
      params.onMenuAvailabilityChanged?.(availabilityChanges);
    }

    return outcome;
  }

  async findById(restaurantId: string, orderId: string): Promise<OrderDTO | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [row] = await executor
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
        .limit(1);

      if (!row) {
        return null;
      }
      const [hydrated] = await this.hydrateOrders(executor, restaurantId, [row]);
      return hydrated ?? null;
    });
  }

  async findByRestaurant(restaurantId: string, filters?: ListOrdersFilter): Promise<OrderDTO[]> {
    return await this.runTenant(restaurantId, async (executor) => {
      const conditions = [eq(orders.restaurantId, restaurantId)];
      if (filters?.status) {
        conditions.push(eq(orders.status, filters.status));
      }
      if (filters?.orderType) {
        conditions.push(eq(orders.orderType, filters.orderType));
      }
      if (filters?.tableSessionId) {
        conditions.push(eq(orders.tableSessionId, filters.tableSessionId));
      }
      if (filters?.tableId) {
        conditions.push(eq(orders.tableId, filters.tableId));
      }

      const rows = await executor
        .select()
        .from(orders)
        .where(and(...conditions))
        .orderBy(desc(orders.createdAt))
        .limit(Math.min(200, Math.max(1, filters?.limit ?? 100)));

      return await this.hydrateOrders(executor, restaurantId, rows);
    });
  }

  async findTakeawayQueue(restaurantId: string, limit = 100): Promise<OrderDTO[]> {
    return await this.findByRestaurant(restaurantId, {
      orderType: 'takeaway',
      limit,
    });
  }

  async collectTakeawayOrder(
    restaurantId: string,
    orderId: string,
  ): Promise<{ before: OrderDTO; after: OrderDTO } | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [existing] = await executor
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
        .limit(1);

      if (!existing) {
        return null;
      }
      if (existing.orderType !== 'takeaway') {
        throw new BadRequestError(
          'Only takeaway orders can be marked as collected at the pickup counter',
        );
      }
      if (existing.status === 'cancelled') {
        throw new ConflictError(
          'Cannot mark a cancelled takeaway order as collected',
          'INVALID_ORDER_STATUS_TRANSITION',
        );
      }

      const [before] = await this.hydrateOrders(executor, restaurantId, [existing]);
      if (existing.takeawayCollectedAt && existing.status === 'served') {
        return { before: before!, after: before! };
      }

      const now = new Date();
      const [updated] = await executor
        .update(orders)
        .set({
          status: 'served',
          confirmedAt: existing.confirmedAt ?? now,
          preparingAt: existing.preparingAt ?? now,
          readyAt: existing.readyAt ?? now,
          servedAt: existing.servedAt ?? now,
          takeawayCollectedAt: existing.takeawayCollectedAt ?? now,
          updatedAt: now,
        })
        .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
        .returning();

      if (!updated) {
        return null;
      }

      await executor
        .update(orderItems)
        .set({ kitchenStatus: 'served', updatedAt: now })
        .where(
          and(
            eq(orderItems.restaurantId, restaurantId),
            eq(orderItems.orderId, orderId),
            inArray(orderItems.kitchenStatus, ['pending', 'preparing', 'ready']),
          ),
        );

      const [after] = await this.hydrateOrders(executor, restaurantId, [updated]);
      return { before: before!, after: after! };
    });
  }

  async findBySession(restaurantId: string, tableSessionId: string): Promise<OrderDTO[]> {
    return await this.findByRestaurant(restaurantId, { tableSessionId, limit: 100 });
  }

  /**
   * Transitions an order's operational lifecycle state cleanly, delegating to cancelOrder on cancellation
   * so stock restocking is guaranteed.
   */
  async updateStatus(
    restaurantId: string,
    orderId: string,
    targetStatus: Exclude<OrderStatus, 'pending'>,
    options?: {
      cancelReason?: string | null | undefined;
      onMenuAvailabilityChanged?: (changes: MenuAvailabilityChange[]) => void;
    },
  ): Promise<{ before: OrderDTO; after: OrderDTO } | null> {
    if (targetStatus === 'cancelled') {
      return await this.cancelOrder(
        restaurantId,
        orderId,
        {
          reason: options?.cancelReason?.trim() || 'Cancelled by restaurant staff',
        },
        options?.onMenuAvailabilityChanged
          ? { onMenuAvailabilityChanged: options.onMenuAvailabilityChanged }
          : undefined,
      );
    }

    return await this.runTenant(restaurantId, async (executor) => {
      const [existing] = await executor
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
        .limit(1);

      if (!existing) {
        return null;
      }

      if (!ALLOWED_ORDER_STATUS_TRANSITIONS[existing.status].includes(targetStatus)) {
        throw new ConflictError(
          `Cannot transition order from '${existing.status}' to '${targetStatus}'`,
          'INVALID_ORDER_STATUS_TRANSITION',
        );
      }

      const [before] = await this.hydrateOrders(executor, restaurantId, [existing]);
      const now = new Date();
      const updatePayload: Partial<typeof orders.$inferInsert> = {
        status: targetStatus,
        updatedAt: now,
      };
      if (targetStatus === 'confirmed' && !existing.confirmedAt) updatePayload.confirmedAt = now;
      if (targetStatus === 'preparing' && !existing.preparingAt) updatePayload.preparingAt = now;
      if (targetStatus === 'ready' && !existing.readyAt) updatePayload.readyAt = now;
      if (targetStatus === 'served' && !existing.servedAt) updatePayload.servedAt = now;

      const [updated] = await executor
        .update(orders)
        .set(updatePayload)
        .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
        .returning();

      if (!updated) {
        return null;
      }

      if (targetStatus === 'served' || targetStatus === 'ready' || targetStatus === 'preparing') {
        const targetItemStatuses: Record<
          'preparing' | 'ready' | 'served',
          OrderItemKitchenStatus[]
        > = {
          preparing: ['pending'],
          ready: ['pending', 'preparing'],
          served: ['pending', 'preparing', 'ready'],
        };
        await executor
          .update(orderItems)
          .set({ kitchenStatus: targetStatus, updatedAt: now })
          .where(
            and(
              eq(orderItems.restaurantId, restaurantId),
              eq(orderItems.orderId, orderId),
              inArray(orderItems.kitchenStatus, targetItemStatuses[targetStatus]),
            ),
          );
      }

      const [after] = await this.hydrateOrders(executor, restaurantId, [updated]);
      return { before: before!, after: after! };
    });
  }

  /**
   * Cancels an order and transactionally restocks previously deducted menu item and ingredient quantities once.
   */
  async cancelOrder(
    restaurantId: string,
    orderId: string,
    input: CancelOrderInput,
    options?: {
      onMenuAvailabilityChanged?: (changes: MenuAvailabilityChange[]) => void;
    },
  ): Promise<{ before: OrderDTO; after: OrderDTO } | null> {
    const availabilityChanges: MenuAvailabilityChange[] = [];
    const outcome = await this.runTenant(restaurantId, async (executor) => {
      const [existing] = await executor
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
        .limit(1);

      if (!existing) {
        return null;
      }

      if (existing.status === 'cancelled' || existing.status === 'served') {
        throw new ConflictError(
          `Cannot cancel order in '${existing.status}' status`,
          'INVALID_ORDER_STATUS_TRANSITION',
        );
      }

      const [before] = await this.hydrateOrders(executor, restaurantId, [existing]);
      const itemRows = await executor
        .select()
        .from(orderItems)
        .where(and(eq(orderItems.restaurantId, restaurantId), eq(orderItems.orderId, orderId)));

      const menuRestock = new Map<string, number>();
      const ingredientRestock = new Map<string, number>();

      for (const item of itemRows) {
        if (!item.inventoryDeducted) {
          continue;
        }
        if (item.trackStockDeducted && item.menuItemId) {
          menuRestock.set(item.menuItemId, (menuRestock.get(item.menuItemId) ?? 0) + item.quantity);
        }
        const deductedList = (item.deductedIngredients as DeductedIngredientSnapshot[]) ?? [];
        for (const dec of deductedList) {
          ingredientRestock.set(
            dec.inventoryItemId,
            Number(
              ((ingredientRestock.get(dec.inventoryItemId) ?? 0) + dec.quantityDeducted).toFixed(3),
            ),
          );
        }
      }

      const sortedMenuIds = Array.from(menuRestock.keys()).sort();
      if (sortedMenuIds.length > 0) {
        await this.lockRowsForUpdate(executor, 'menu_items', restaurantId, sortedMenuIds);
        const currentMenuRows = await executor
          .select()
          .from(menuItems)
          .where(
            and(
              eq(menuItems.restaurantId, restaurantId),
              inArray(menuItems.id, sortedMenuIds),
              isNull(menuItems.deletedAt),
            ),
          );
        for (const menuRow of currentMenuRows) {
          if (menuRow.trackStock) {
            const addBack = menuRestock.get(menuRow.id) ?? 0;
            const restoredQty = (menuRow.stockQuantity ?? 0) + addBack;
            await executor
              .update(menuItems)
              .set({
                stockQuantity: restoredQty,
                isAvailable: restoredQty > 0 ? true : menuRow.isAvailable,
                updatedAt: new Date(),
              })
              .where(and(eq(menuItems.id, menuRow.id), eq(menuItems.restaurantId, restaurantId)));
            if (!menuRow.isAvailable && restoredQty > 0) {
              availabilityChanges.push({
                menuItemId: menuRow.id,
                itemName: menuRow.name,
                isAvailable: true,
              });
            }
          }
        }
      }

      const sortedInvIds = Array.from(ingredientRestock.keys()).sort();
      if (sortedInvIds.length > 0) {
        await this.lockRowsForUpdate(executor, 'inventory_items', restaurantId, sortedInvIds);
        const currentInvRows = await executor
          .select()
          .from(inventoryItems)
          .where(
            and(
              eq(inventoryItems.restaurantId, restaurantId),
              inArray(inventoryItems.id, sortedInvIds),
              isNull(inventoryItems.deletedAt),
            ),
          );
        for (const invRow of currentInvRows) {
          const addBack = ingredientRestock.get(invRow.id) ?? 0;
          const restored = Number((Number(invRow.currentStock) + addBack).toFixed(3));
          await executor
            .update(inventoryItems)
            .set({
              currentStock: restored.toFixed(3),
              updatedAt: new Date(),
            })
            .where(
              and(eq(inventoryItems.id, invRow.id), eq(inventoryItems.restaurantId, restaurantId)),
            );
        }
      }

      const now = new Date();
      await executor
        .update(orderItems)
        .set({
          kitchenStatus: 'cancelled',
          inventoryDeducted: false,
          updatedAt: now,
        })
        .where(and(eq(orderItems.restaurantId, restaurantId), eq(orderItems.orderId, orderId)));

      await executor
        .update(orderPayments)
        .set({
          status: 'failed',
          notes: 'Order cancelled before capture',
          updatedAt: now,
        })
        .where(
          and(
            eq(orderPayments.restaurantId, restaurantId),
            eq(orderPayments.orderId, orderId),
            inArray(orderPayments.status, ['pending', 'authorized']),
          ),
        );

      const [updated] = await executor
        .update(orders)
        .set({
          status: 'cancelled',
          cancelledAt: now,
          cancelReason: input.reason,
          updatedAt: now,
        })
        .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
        .returning();

      if (!updated) {
        return null;
      }

      if (
        existing.loyaltyDinerId &&
        ((existing.loyaltyPointsRedeemed ?? 0) > 0 || (existing.loyaltyPointsEarned ?? 0) > 0)
      ) {
        await loyaltyRepository.reverseLoyaltyForOrderTx(executor, {
          restaurantId,
          orderId,
          orderNumber: existing.orderNumber,
          dinerProfileId: existing.loyaltyDinerId,
          rewardId: existing.loyaltyRewardId ?? null,
          pointsRedeemed: existing.loyaltyPointsRedeemed ?? 0,
          pointsEarned: existing.loyaltyPointsEarned ?? 0,
        });
      }

      const [after] = await this.hydrateOrders(executor, restaurantId, [updated]);
      return { before: before!, after: after! };
    });

    if (outcome && availabilityChanges.length > 0) {
      options?.onMenuAvailabilityChanged?.(availabilityChanges);
    }

    return outcome;
  }

  /**
   * Updates an individual line item's KDS status and automatically syncs order status milestones.
   */
  async updateOrderItemStatus(
    restaurantId: string,
    orderId: string,
    itemId: string,
    kitchenStatus: OrderItemKitchenStatus,
  ): Promise<OrderDTO | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [orderRow] = await executor
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
        .limit(1);

      if (!orderRow) {
        return null;
      }
      if (orderRow.status === 'cancelled' || orderRow.status === 'served') {
        throw new ConflictError(
          `Cannot modify items for a '${orderRow.status}' order`,
          'INVALID_ORDER_STATUS_TRANSITION',
        );
      }

      const now = new Date();
      const [updatedItem] = await executor
        .update(orderItems)
        .set({ kitchenStatus, updatedAt: now })
        .where(
          and(
            eq(orderItems.id, itemId),
            eq(orderItems.orderId, orderId),
            eq(orderItems.restaurantId, restaurantId),
          ),
        )
        .returning();

      if (!updatedItem) {
        return null;
      }

      const siblingItems = await executor
        .select({ kitchenStatus: orderItems.kitchenStatus })
        .from(orderItems)
        .where(and(eq(orderItems.orderId, orderId), eq(orderItems.restaurantId, restaurantId)));

      const activeStatuses = siblingItems
        .map((s) => s.kitchenStatus)
        .filter((s) => s !== 'cancelled');

      let nextOrderStatus: OrderStatus | null = null;
      if (activeStatuses.length > 0 && activeStatuses.every((s) => s === 'served')) {
        nextOrderStatus = 'served';
      } else if (
        activeStatuses.length > 0 &&
        activeStatuses.every((s) => s === 'ready' || s === 'served')
      ) {
        nextOrderStatus = 'ready';
      } else if (
        kitchenStatus === 'preparing' &&
        (orderRow.status === 'pending' || orderRow.status === 'confirmed')
      ) {
        nextOrderStatus = 'preparing';
      }

      let finalOrderRow = orderRow;
      if (nextOrderStatus && nextOrderStatus !== orderRow.status) {
        const [updatedOrder] = await executor
          .update(orders)
          .set({
            status: nextOrderStatus,
            ...(nextOrderStatus === 'preparing' && !orderRow.preparingAt
              ? { preparingAt: now }
              : {}),
            ...(nextOrderStatus === 'ready' && !orderRow.readyAt ? { readyAt: now } : {}),
            ...(nextOrderStatus === 'served' && !orderRow.servedAt ? { servedAt: now } : {}),
            updatedAt: now,
          })
          .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
          .returning();
        if (updatedOrder) {
          finalOrderRow = updatedOrder;
        }
      }

      const [hydrated] = await this.hydrateOrders(executor, restaurantId, [finalOrderRow]);
      return hydrated ?? null;
    });
  }

  /**
   * Records staff-collected counter payment (cash/UPI/card) inside tenant transaction.
   */
  async recordCounterPayment(
    restaurantId: string,
    orderId: string,
    collectedByUserId: string,
    input: RecordCounterPaymentInput,
  ): Promise<OrderDTO | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [existing] = await executor
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
        .limit(1);

      if (!existing) {
        return null;
      }

      if (existing.status === 'cancelled') {
        throw new ConflictError('Cannot collect payment for a cancelled order', 'ORDER_CANCELLED');
      }
      if (existing.paymentStatus === 'paid') {
        throw new ConflictError(
          'Payment has already been captured for this order',
          'ORDER_ALREADY_PAID',
        );
      }

      const now = new Date();
      const paymentRows = await executor
        .select()
        .from(orderPayments)
        .where(
          and(eq(orderPayments.restaurantId, restaurantId), eq(orderPayments.orderId, orderId)),
        );

      const { paidPaise, remainingPaise } = computeOrderPaymentBalances(
        existing.totalPaise,
        paymentRows,
      );
      if (paidPaise > 0 && remainingPaise === 0) {
        throw new ConflictError(
          'Payment has already been captured for this order',
          'ORDER_ALREADY_PAID',
        );
      }

      const settleAmountPaise = paidPaise > 0 ? remainingPaise : existing.totalPaise;
      const pendingPayment = paymentRows.find(
        (p) => p.status === 'pending' || p.status === 'authorized',
      );

      if (pendingPayment) {
        await executor
          .update(orderPayments)
          .set({
            provider: input.provider,
            status: 'captured',
            amountPaise: settleAmountPaise,
            collectedByUserId,
            notes: input.notes ?? null,
            paidAt: now,
            updatedAt: now,
          })
          .where(
            and(
              eq(orderPayments.id, pendingPayment.id),
              eq(orderPayments.restaurantId, restaurantId),
            ),
          );
      } else {
        await executor.insert(orderPayments).values({
          restaurantId,
          orderId,
          provider: input.provider,
          status: 'captured',
          amountPaise: settleAmountPaise,
          currency: CURRENCY,
          collectedByUserId,
          notes: input.notes ?? null,
          paidAt: now,
        });
      }

      const [updatedOrder] = await executor
        .update(orders)
        .set({
          paymentMode: 'counter',
          paymentStatus: 'paid',
          updatedAt: now,
        })
        .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
        .returning();

      let orderForHydration = updatedOrder ?? existing;
      if (orderForHydration.loyaltyDinerId) {
        const earned = await loyaltyRepository.awardPointsForPaidOrderTx(executor, {
          restaurantId,
          orderId: orderForHydration.id,
          orderNumber: orderForHydration.orderNumber,
          dinerProfileId: orderForHydration.loyaltyDinerId,
          subtotalPaise: orderForHydration.subtotalPaise,
          discountPaise: orderForHydration.discountPaise,
        });
        if (earned > 0) {
          orderForHydration = { ...orderForHydration, loyaltyPointsEarned: earned };
        }
      }

      const [hydrated] = await this.hydrateOrders(executor, restaurantId, [orderForHydration]);
      return hydrated ?? null;
    });
  }

  /**
   * Records one or more split payment tenders (equal, item-wise, or custom) atomically inside RLS.
   * Marks the order 'paid' and awards diner loyalty points once cumulative captures cover the total.
   */
  async recordSplitPayments(
    restaurantId: string,
    orderId: string,
    collectedByUserId: string,
    input: RecordSplitPaymentsInput,
  ): Promise<OrderDTO | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      await this.lockRowsForUpdate(executor, 'orders', restaurantId, [orderId]);

      const [existing] = await executor
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
        .limit(1);

      if (!existing) {
        return null;
      }
      if (existing.status === 'cancelled') {
        throw new ConflictError(
          'Cannot record split payments for a cancelled order',
          'ORDER_CANCELLED',
        );
      }
      if (existing.paymentStatus === 'paid') {
        throw new ConflictError(
          'Payment has already been captured for this order',
          'ORDER_ALREADY_PAID',
        );
      }

      const paymentRows = await executor
        .select()
        .from(orderPayments)
        .where(
          and(eq(orderPayments.restaurantId, restaurantId), eq(orderPayments.orderId, orderId)),
        );

      const { paidPaise, remainingPaise } = computeOrderPaymentBalances(
        existing.totalPaise,
        paymentRows,
      );
      if (remainingPaise <= 0) {
        throw new ConflictError(
          'Payment has already been captured for this order',
          'ORDER_ALREADY_PAID',
        );
      }

      const incomingTotalPaise = input.payments.reduce((sum, p) => sum + p.amountPaise, 0);
      if (incomingTotalPaise <= 0) {
        throw new ValidationError('Split payment sum must be greater than zero');
      }
      if (incomingTotalPaise > remainingPaise) {
        throw new ConflictError(
          `Split payment total (${incomingTotalPaise} paise) exceeds remaining balance (${remainingPaise} paise)`,
          'PAYMENT_AMOUNT_EXCEEDS_BALANCE',
        );
      }

      const now = new Date();
      const pendingPlaceholder = paymentRows.find(
        (p) => !p.gatewayOrderId && (p.status === 'pending' || p.status === 'authorized'),
      );

      let tendersToInsert = input.payments;
      if (pendingPlaceholder) {
        const [firstTender, ...restTenders] = input.payments;
        if (firstTender) {
          await executor
            .update(orderPayments)
            .set({
              provider: firstTender.provider,
              status: 'captured',
              amountPaise: firstTender.amountPaise,
              splitLabel: firstTender.splitLabel ?? null,
              splitItems: firstTender.splitItems ?? null,
              collectedByUserId,
              notes: firstTender.notes ?? null,
              paidAt: now,
              updatedAt: now,
            })
            .where(
              and(
                eq(orderPayments.id, pendingPlaceholder.id),
                eq(orderPayments.restaurantId, restaurantId),
              ),
            );
          tendersToInsert = restTenders;
        }
      }

      if (tendersToInsert.length > 0) {
        await executor.insert(orderPayments).values(
          tendersToInsert.map((tender) => ({
            restaurantId,
            orderId,
            provider: tender.provider,
            status: 'captured' as const,
            amountPaise: tender.amountPaise,
            currency: CURRENCY,
            splitLabel: tender.splitLabel ?? null,
            splitItems: tender.splitItems ?? null,
            collectedByUserId,
            notes: tender.notes ?? null,
            paidAt: now,
          })),
        );
      }

      const nextPaidPaise = paidPaise + incomingTotalPaise;
      const isFullyPaid = nextPaidPaise >= existing.totalPaise;

      const [updatedOrder] = await executor
        .update(orders)
        .set({
          paymentMode: 'counter',
          paymentStatus: isFullyPaid
            ? 'paid'
            : existing.paymentStatus === 'pending_online'
              ? 'pending_online'
              : 'unpaid',
          updatedAt: now,
        })
        .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
        .returning();

      let orderForHydration = updatedOrder ?? existing;
      if (isFullyPaid && orderForHydration.loyaltyDinerId) {
        const earned = await loyaltyRepository.awardPointsForPaidOrderTx(executor, {
          restaurantId,
          orderId: orderForHydration.id,
          orderNumber: orderForHydration.orderNumber,
          dinerProfileId: orderForHydration.loyaltyDinerId,
          subtotalPaise: orderForHydration.subtotalPaise,
          discountPaise: orderForHydration.discountPaise,
        });
        if (earned > 0) {
          orderForHydration = { ...orderForHydration, loyaltyPointsEarned: earned };
        }
      }

      const [hydrated] = await this.hydrateOrders(executor, restaurantId, [orderForHydration]);
      return hydrated ?? null;
    });
  }

  /**
   * Reuses an active Razorpay order ID or creates and binds a new gateway_order_id inside RLS.
   */
  async prepareRazorpayOrder(
    restaurantId: string,
    orderId: string,
    allocateGatewayOrder: (order: {
      orderNumber: string;
      totalPaise: number;
    }) => Promise<{ gatewayOrderId: string }>,
    options?: {
      amountPaise?: number | undefined;
      splitLabel?: string | null | undefined;
    },
  ): Promise<{
    order: OrderDTO;
    gatewayOrderId: string;
    amountPaise?: number;
    reusedGatewayOrder: boolean;
  } | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [existing] = await executor
        .select()
        .from(orders)
        .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
        .limit(1);

      if (!existing) {
        return null;
      }
      if (existing.status === 'cancelled') {
        throw new ConflictError(
          'Cannot initiate online payment for a cancelled order',
          'ORDER_CANCELLED',
        );
      }
      if (existing.paymentStatus === 'paid') {
        throw new ConflictError('Order has already been paid', 'ORDER_ALREADY_PAID');
      }
      if (existing.totalPaise <= 0) {
        throw new ValidationError('Zero-total orders do not require online payment');
      }

      const existingPayments = await executor
        .select()
        .from(orderPayments)
        .where(
          and(eq(orderPayments.restaurantId, restaurantId), eq(orderPayments.orderId, orderId)),
        );

      const { remainingPaise } = computeOrderPaymentBalances(existing.totalPaise, existingPayments);
      if (remainingPaise <= 0) {
        throw new ConflictError('Order has already been paid', 'ORDER_ALREADY_PAID');
      }

      const chargePaise = options?.amountPaise ?? remainingPaise;
      const requestedSplitLabel = options?.splitLabel ?? null;

      if (chargePaise <= 0) {
        throw new ValidationError('Payment share must be greater than zero');
      }
      if (chargePaise > remainingPaise) {
        throw new ConflictError(
          `Requested amount (${chargePaise} paise) exceeds remaining balance (${remainingPaise} paise)`,
          'PAYMENT_AMOUNT_EXCEEDS_BALANCE',
        );
      }

      const reusable = existingPayments.find(
        (p) =>
          p.provider === 'razorpay' &&
          (p.status === 'pending' || p.status === 'authorized') &&
          Boolean(p.gatewayOrderId) &&
          p.amountPaise === chargePaise &&
          (p.splitLabel ?? null) === requestedSplitLabel,
      );

      let gatewayOrderId: string;
      let reusedGatewayOrder = false;
      const now = new Date();

      if (reusable?.gatewayOrderId) {
        gatewayOrderId = reusable.gatewayOrderId;
        reusedGatewayOrder = true;
      } else {
        const createdGateway = await allocateGatewayOrder({
          orderNumber: existing.orderNumber,
          totalPaise: chargePaise,
        });
        gatewayOrderId = createdGateway.gatewayOrderId;

        const updatablePending =
          existingPayments.find(
            (p) => !p.gatewayOrderId && (p.status === 'pending' || p.status === 'authorized'),
          ) ??
          existingPayments.find(
            (p) =>
              (p.status === 'pending' || p.status === 'authorized') &&
              !p.splitLabel &&
              !requestedSplitLabel,
          );

        if (updatablePending) {
          await executor
            .update(orderPayments)
            .set({
              provider: 'razorpay',
              status: 'pending',
              amountPaise: chargePaise,
              splitLabel: requestedSplitLabel,
              gatewayOrderId,
              gatewayPaymentId: null,
              gatewaySignature: null,
              notes: null,
              updatedAt: now,
            })
            .where(
              and(
                eq(orderPayments.id, updatablePending.id),
                eq(orderPayments.restaurantId, restaurantId),
              ),
            );
        } else {
          await executor.insert(orderPayments).values({
            restaurantId,
            orderId,
            provider: 'razorpay',
            status: 'pending',
            amountPaise: chargePaise,
            currency: CURRENCY,
            splitLabel: requestedSplitLabel,
            gatewayOrderId,
          });
        }
      }

      let finalOrderRow = existing;
      if (existing.paymentMode !== 'online' || existing.paymentStatus !== 'pending_online') {
        const [updatedOrder] = await executor
          .update(orders)
          .set({
            paymentMode: 'online',
            paymentStatus: 'pending_online',
            updatedAt: now,
          })
          .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
          .returning();
        if (updatedOrder) {
          finalOrderRow = updatedOrder;
        }
      }

      const [hydrated] = await this.hydrateOrders(executor, restaurantId, [finalOrderRow]);
      return {
        order: hydrated!,
        gatewayOrderId,
        amountPaise: chargePaise,
        reusedGatewayOrder,
      };
    });
  }

  /**
   * Captures a verified Razorpay Checkout or webhook payment idempotently and promotes pending orders to confirmed.
   */
  async captureRazorpayPayment(
    restaurantId: string,
    params: {
      orderId: string;
      gatewayOrderId: string;
      gatewayPaymentId: string;
      gatewaySignature?: string | null | undefined;
      gatewayEventId?: string | null | undefined;
    },
  ): Promise<{ order: OrderDTO; alreadyCaptured: boolean } | null> {
    return await this.runTenant(restaurantId, async (executor) => {
      const [existing] = await executor
        .select()
        .from(orders)
        .where(and(eq(orders.id, params.orderId), eq(orders.restaurantId, restaurantId)))
        .limit(1);

      if (!existing) {
        return null;
      }

      const paymentRows = await executor
        .select()
        .from(orderPayments)
        .where(
          and(
            eq(orderPayments.restaurantId, restaurantId),
            eq(orderPayments.orderId, params.orderId),
          ),
        );

      const matchingPayment = paymentRows.find(
        (p) => p.provider === 'razorpay' && p.gatewayOrderId === params.gatewayOrderId,
      );

      if (matchingPayment?.status === 'captured') {
        if (
          matchingPayment.gatewayPaymentId &&
          matchingPayment.gatewayPaymentId !== params.gatewayPaymentId
        ) {
          throw new ConflictError(
            'Order was already paid via a different transaction',
            'ORDER_ALREADY_PAID',
          );
        }
        const [hydrated] = await this.hydrateOrders(executor, restaurantId, [existing]);
        return { order: hydrated!, alreadyCaptured: true };
      }

      const capturedRow = paymentRows.find((p) => p.status === 'captured');
      if (existing.paymentStatus === 'paid') {
        if (
          capturedRow?.gatewayPaymentId &&
          capturedRow.gatewayPaymentId !== params.gatewayPaymentId
        ) {
          throw new ConflictError(
            'Order was already paid via a different transaction',
            'ORDER_ALREADY_PAID',
          );
        }
        const [hydrated] = await this.hydrateOrders(executor, restaurantId, [existing]);
        return { order: hydrated!, alreadyCaptured: true };
      }

      if (existing.status === 'cancelled') {
        throw new ConflictError('Cannot capture payment for a cancelled order', 'ORDER_CANCELLED');
      }

      if (!matchingPayment) {
        throw new ConflictError(
          'Razorpay gateway order ID does not match this order',
          'GATEWAY_ORDER_MISMATCH',
        );
      }

      const now = new Date();
      await executor
        .update(orderPayments)
        .set({
          status: 'captured',
          gatewayPaymentId: params.gatewayPaymentId,
          ...(params.gatewaySignature ? { gatewaySignature: params.gatewaySignature } : {}),
          ...(params.gatewayEventId ? { gatewayEventId: params.gatewayEventId } : {}),
          paidAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(orderPayments.id, matchingPayment.id),
            eq(orderPayments.restaurantId, restaurantId),
          ),
        );

      const { paidPaise: priorPaidPaise } = computeOrderPaymentBalances(
        existing.totalPaise,
        paymentRows.filter((p) => p.id !== matchingPayment.id),
      );
      const isFullyPaid = priorPaidPaise + matchingPayment.amountPaise >= existing.totalPaise;

      const [updatedOrder] = await executor
        .update(orders)
        .set({
          paymentMode: 'online',
          paymentStatus: isFullyPaid ? 'paid' : 'pending_online',
          ...(existing.status === 'pending' ? { status: 'confirmed', confirmedAt: now } : {}),
          updatedAt: now,
        })
        .where(and(eq(orders.id, params.orderId), eq(orders.restaurantId, restaurantId)))
        .returning();

      let orderForHydration = updatedOrder ?? existing;
      if (isFullyPaid && orderForHydration.loyaltyDinerId) {
        const earned = await loyaltyRepository.awardPointsForPaidOrderTx(executor, {
          restaurantId,
          orderId: orderForHydration.id,
          orderNumber: orderForHydration.orderNumber,
          dinerProfileId: orderForHydration.loyaltyDinerId,
          subtotalPaise: orderForHydration.subtotalPaise,
          discountPaise: orderForHydration.discountPaise,
        });
        if (earned > 0) {
          orderForHydration = { ...orderForHydration, loyaltyPointsEarned: earned };
        }
      }

      const [hydrated] = await this.hydrateOrders(executor, restaurantId, [orderForHydration]);
      return { order: hydrated!, alreadyCaptured: false };
    });
  }

  /**
   * Resolves a webhook target safely inside system RLS context, verifies uniqueness of eventId,
   * and executes tenant-scoped capture/failure/refund transitions atomically.
   */
  async processRazorpayWebhookEvent(params: {
    eventId: string;
    eventType: 'payment.captured' | 'order.paid' | 'payment.failed' | 'refund.processed';
    gatewayOrderId: string | null;
    gatewayPaymentId: string | null;
    amountPaise: number | null;
    currency: string | null;
    payloadHash: string;
    reason?: string | null | undefined;
  }): Promise<{
    deduplicated: boolean;
    ignored: boolean;
    restaurantId?: string | undefined;
    order?: OrderDTO | undefined;
  }> {
    const lookup = await this.runSystem('razorpay_webhook_lookup', async (executor) => {
      const [existingEvent] = await executor
        .select({ id: paymentWebhookEvents.id })
        .from(paymentWebhookEvents)
        .where(eq(paymentWebhookEvents.eventId, params.eventId))
        .limit(1);

      if (existingEvent) {
        return { alreadyProcessed: true as const, target: null };
      }

      const condition = params.gatewayOrderId
        ? eq(orderPayments.gatewayOrderId, params.gatewayOrderId)
        : params.gatewayPaymentId
          ? eq(orderPayments.gatewayPaymentId, params.gatewayPaymentId)
          : undefined;

      if (!condition) {
        return { alreadyProcessed: false as const, target: null };
      }

      const [paymentRow] = await executor.select().from(orderPayments).where(condition).limit(1);

      if (!paymentRow) {
        return { alreadyProcessed: false as const, target: null };
      }

      const [orderRow] = await executor
        .select()
        .from(orders)
        .where(
          and(eq(orders.id, paymentRow.orderId), eq(orders.restaurantId, paymentRow.restaurantId)),
        )
        .limit(1);

      if (!orderRow) {
        return { alreadyProcessed: false as const, target: null };
      }

      return {
        alreadyProcessed: false as const,
        target: {
          restaurantId: orderRow.restaurantId,
          orderId: orderRow.id,
          paymentId: paymentRow.id,
          gatewayOrderId: paymentRow.gatewayOrderId ?? params.gatewayOrderId,
          expectedAmountPaise: paymentRow.amountPaise,
          totalPaise: orderRow.totalPaise,
          currency: paymentRow.currency,
        },
      };
    });

    if (lookup.alreadyProcessed) {
      return { deduplicated: true, ignored: false };
    }
    if (!lookup.target) {
      return { deduplicated: false, ignored: true };
    }

    const { restaurantId, orderId, paymentId, gatewayOrderId, expectedAmountPaise, currency } =
      lookup.target;

    if (params.currency && params.currency.toUpperCase() !== currency.toUpperCase()) {
      throw new ConflictError(
        `Webhook currency '${params.currency}' does not match order currency '${currency}'`,
        'PAYMENT_AMOUNT_MISMATCH',
      );
    }

    if (
      (params.eventType === 'payment.captured' || params.eventType === 'order.paid') &&
      params.amountPaise !== null &&
      params.amountPaise !== expectedAmountPaise
    ) {
      throw new ConflictError(
        `Webhook amount (${params.amountPaise}) does not match expected payment (${expectedAmountPaise})`,
        'PAYMENT_AMOUNT_MISMATCH',
      );
    }

    return await this.runTenant(restaurantId, async (executor) => {
      const [insertedEvent] = await executor
        .insert(paymentWebhookEvents)
        .values({
          eventId: params.eventId,
          provider: 'razorpay',
          eventType: params.eventType,
          restaurantId,
          orderId,
          gatewayOrderId,
          gatewayPaymentId: params.gatewayPaymentId,
          payloadHash: params.payloadHash,
        })
        .onConflictDoNothing()
        .returning({ id: paymentWebhookEvents.id });

      if (!insertedEvent) {
        return { deduplicated: true, ignored: false };
      }

      const now = new Date();
      if (params.eventType === 'payment.captured' || params.eventType === 'order.paid') {
        if (!gatewayOrderId || !params.gatewayPaymentId) {
          throw new ValidationError('Missing gateway order/payment identifiers in capture webhook');
        }
        const captured = await this.captureRazorpayPayment(restaurantId, {
          orderId,
          gatewayOrderId,
          gatewayPaymentId: params.gatewayPaymentId,
          gatewayEventId: params.eventId,
        });
        return {
          deduplicated: false,
          ignored: false,
          restaurantId,
          order: captured?.order,
        };
      }

      if (params.eventType === 'payment.failed') {
        const [orderRow] = await executor
          .select()
          .from(orders)
          .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
          .limit(1);

        if (orderRow && orderRow.paymentStatus !== 'paid') {
          await executor
            .update(orderPayments)
            .set({
              status: 'failed',
              gatewayPaymentId: params.gatewayPaymentId,
              gatewayEventId: params.eventId,
              notes: params.reason ?? 'Razorpay payment failed',
              updatedAt: now,
            })
            .where(
              and(eq(orderPayments.id, paymentId), eq(orderPayments.restaurantId, restaurantId)),
            );

          await executor
            .update(orders)
            .set({
              paymentMode: 'online',
              paymentStatus: 'failed',
              updatedAt: now,
            })
            .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)));
        }

        const updatedOrder = await this.findById(restaurantId, orderId);
        return {
          deduplicated: false,
          ignored: false,
          restaurantId,
          order: updatedOrder ?? undefined,
        };
      }

      // refund.processed
      await executor
        .update(orderPayments)
        .set({
          status: 'refunded',
          gatewayEventId: params.eventId,
          notes: params.reason ?? 'Refund processed via Razorpay webhook',
          updatedAt: now,
        })
        .where(and(eq(orderPayments.id, paymentId), eq(orderPayments.restaurantId, restaurantId)));

      const [refundedRow] = await executor
        .update(orders)
        .set({
          paymentStatus: 'refunded',
          updatedAt: now,
        })
        .where(and(eq(orders.id, orderId), eq(orders.restaurantId, restaurantId)))
        .returning();

      if (
        refundedRow?.loyaltyDinerId &&
        ((refundedRow.loyaltyPointsRedeemed ?? 0) > 0 || (refundedRow.loyaltyPointsEarned ?? 0) > 0)
      ) {
        await loyaltyRepository.reverseLoyaltyForOrderTx(executor, {
          restaurantId,
          orderId: refundedRow.id,
          orderNumber: refundedRow.orderNumber,
          dinerProfileId: refundedRow.loyaltyDinerId,
          rewardId: refundedRow.loyaltyRewardId ?? null,
          pointsRedeemed: refundedRow.loyaltyPointsRedeemed ?? 0,
          pointsEarned: refundedRow.loyaltyPointsEarned ?? 0,
        });
      }

      const refundedOrder = await this.findById(restaurantId, orderId);
      return {
        deduplicated: false,
        ignored: false,
        restaurantId,
        order: refundedOrder ?? undefined,
      };
    });
  }
}

export const orderRepository = new OrderRepository();
