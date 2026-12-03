import crypto from 'node:crypto';
import type {
  BulkGenerateTablesInput,
  CreateWaiterCallPublicInput,
  JoinTableSessionPublicInput,
  RespondWaiterCallInput,
  SeatTableSessionInput,
  TableFloorStatus,
  TableSessionDTO,
  TableWithSessionDTO,
  UpdateTableConfigInput,
  WaiterCallDTO,
} from '@tiptable/shared';
import { BadRequestError, ModuleNotIncludedError, NotFoundError } from '../errors/appError.js';
import { realtimeBus } from '../realtime/realtimeBus.js';
import { qrTokenRepository } from '../repositories/qrTokenRepository.js';
import { tableRepository } from '../repositories/tableRepository.js';
import { tableSessionRepository } from '../repositories/tableSessionRepository.js';
import { waiterCallRepository } from '../repositories/waiterCallRepository.js';
import { auditService } from './auditService.js';
import type { AuditActorContext } from './inventoryService.js';
import { env } from '../config/env.js';

export interface FloorStateSummary {
  totalTables: number;
  vacantCount: number;
  occupiedCount: number;
  billingCount: number;
  reservedCount: number;
  pendingCallsCount: number;
}

export class TableSessionService {
  computeEffectiveStatus(
    isReserved: boolean,
    liveSession: TableSessionDTO | null,
  ): TableFloorStatus {
    if (liveSession) {
      return liveSession.status === 'billing' ? 'billing' : 'occupied';
    }
    return isReserved ? 'reserved' : 'vacant';
  }

  async getFloorState(restaurantId: string): Promise<{
    tables: TableWithSessionDTO[];
    waiterCalls: WaiterCallDTO[];
    summary: FloorStateSummary;
  }> {
    const [tablesList, liveSessions, qrRows, activeCalls] = await Promise.all([
      tableRepository.findByRestaurant(restaurantId),
      tableSessionRepository.findLiveByRestaurant(restaurantId),
      qrTokenRepository.findByRestaurant(restaurantId),
      waiterCallRepository.findByRestaurant(restaurantId, { activeOnly: true }),
    ]);

    const sessionByTable = new Map<string, TableSessionDTO>(
      liveSessions.map((s) => [s.tableId, s]),
    );
    const tokenByTable = new Map<string, string>();
    for (const qr of qrRows) {
      if (qr.tableId && qr.isActive) {
        tokenByTable.set(qr.tableId, qr.token);
      }
    }
    const callCountByTable = new Map<string, number>();
    for (const call of activeCalls) {
      callCountByTable.set(call.tableId, (callCountByTable.get(call.tableId) ?? 0) + 1);
    }

    let vacantCount = 0;
    let occupiedCount = 0;
    let billingCount = 0;
    let reservedCount = 0;

    const floorTables: TableWithSessionDTO[] = tablesList.map((tbl) => {
      const liveSession = sessionByTable.get(tbl.id) ?? null;
      const effectiveStatus = this.computeEffectiveStatus(tbl.isReserved, liveSession);
      if (effectiveStatus === 'vacant') vacantCount += 1;
      if (effectiveStatus === 'occupied') occupiedCount += 1;
      if (effectiveStatus === 'billing') billingCount += 1;
      if (effectiveStatus === 'reserved') reservedCount += 1;

      const token = tokenByTable.get(tbl.id) ?? null;
      return {
        id: tbl.id,
        restaurantId: tbl.restaurantId,
        tableNumber: tbl.tableNumber,
        sectionName: tbl.sectionName ?? null,
        seats: tbl.seats,
        isActive: tbl.isActive,
        isReserved: tbl.isReserved,
        reservationName: tbl.reservationName ?? null,
        reservationPartySize: tbl.reservationPartySize ?? null,
        reservationTime: tbl.reservationTime ?? null,
        reservationNote: tbl.reservationNote ?? null,
        effectiveStatus,
        activeSession: liveSession,
        pendingCallsCount: callCountByTable.get(tbl.id) ?? 0,
        qrToken: token,
        customerUrl: token ? `${env.CUSTOMER_APP_URL}/r/${token}` : null,
      };
    });

    return {
      tables: floorTables,
      waiterCalls: activeCalls,
      summary: {
        totalTables: floorTables.length,
        vacantCount,
        occupiedCount,
        billingCount,
        reservedCount,
        pendingCallsCount: activeCalls.filter((c) => c.status === 'pending').length,
      },
    };
  }

  async bulkCreateTables(
    restaurantId: string,
    input: BulkGenerateTablesInput,
    actor: AuditActorContext,
  ): Promise<
    Array<{
      table: { id: string; tableNumber: string; sectionName: string | null; seats: number };
      token: {
        id: string;
        token: string;
        customerUrl: string;
        isActive: boolean;
        createdAt: string;
      };
    }>
  > {
    const createdTables = await tableRepository.bulkCreate(restaurantId, input);
    const provisioned = await Promise.all(
      createdTables.map(async (tbl) => {
        const tokenString = crypto.randomUUID();
        const qrRow = await qrTokenRepository.rotate(restaurantId, tbl.id, tokenString);
        return {
          table: {
            id: tbl.id,
            tableNumber: tbl.tableNumber,
            sectionName: tbl.sectionName ?? null,
            seats: tbl.seats,
          },
          token: {
            id: qrRow.id,
            token: qrRow.token,
            customerUrl: `${env.CUSTOMER_APP_URL}/r/${qrRow.token}`,
            isActive: qrRow.isActive,
            createdAt: qrRow.createdAt.toISOString(),
          },
        };
      }),
    );

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'TABLES_BULK_CREATED',
      entityType: 'table',
      entityId: restaurantId,
      afterState: {
        count: provisioned.length,
        prefix: input.prefix,
        seats: input.seats,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });

    return provisioned;
  }

  async updateTableConfig(
    restaurantId: string,
    tableId: string,
    input: UpdateTableConfigInput,
    actor: AuditActorContext,
  ): Promise<TableWithSessionDTO> {
    const before = await tableRepository.findById(restaurantId, tableId);
    if (!before || !before.isActive) {
      throw new NotFoundError('Dining table not found within this restaurant');
    }

    const updated = await tableRepository.updateConfig(restaurantId, tableId, input);
    if (!updated) {
      throw new NotFoundError('Dining table not found within this restaurant');
    }

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'TABLE_UPDATED',
      entityType: 'table',
      entityId: updated.id,
      beforeState: {
        tableNumber: before.tableNumber,
        seats: before.seats,
        isReserved: before.isReserved,
        reservationName: before.reservationName,
      },
      afterState: {
        tableNumber: updated.tableNumber,
        seats: updated.seats,
        isReserved: updated.isReserved,
        reservationName: updated.reservationName,
      },
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });

    const floor = await this.getFloorState(restaurantId);
    const enriched = floor.tables.find((t) => t.id === updated.id);
    if (!enriched) {
      throw new NotFoundError('Updated table not found');
    }
    realtimeBus.emitTableConfigUpdated(restaurantId, { table: enriched });
    return enriched;
  }

  async seatTable(
    restaurantId: string,
    tableId: string,
    input: SeatTableSessionInput,
    actor: AuditActorContext,
  ): Promise<{ session: TableSessionDTO; created: boolean }> {
    const table = await tableRepository.findById(restaurantId, tableId);
    if (!table || !table.isActive) {
      throw new NotFoundError('Dining table not found within this restaurant');
    }

    const result = await tableSessionRepository.ensureLiveSession(restaurantId, tableId, {
      openedBy: 'staff',
      partySize: input.partySize,
      actorUserId: actor.actorId,
    });

    if (result.created) {
      await auditService.record({
        restaurantId,
        actorId: actor.actorId,
        actorType: 'restaurant_user',
        action: 'TABLE_SESSION_OPENED',
        entityType: 'table_session',
        entityId: result.session.id,
        afterState: result.session as unknown as Record<string, unknown>,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
      realtimeBus.emitTableSessionUpdated(restaurantId, {
        action: 'seated',
        tableId,
        session: result.session,
      });
    }

    return result;
  }

  async requestBill(
    restaurantId: string,
    tableId: string,
    actor: AuditActorContext,
  ): Promise<TableSessionDTO> {
    const table = await tableRepository.findById(restaurantId, tableId);
    if (!table || !table.isActive) {
      throw new NotFoundError('Dining table not found within this restaurant');
    }

    const session = await tableSessionRepository.requestBill(restaurantId, tableId);

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: 'TABLE_BILL_REQUESTED',
      entityType: 'table_session',
      entityId: session.id,
      afterState: session as unknown as Record<string, unknown>,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });

    realtimeBus.emitTableSessionUpdated(restaurantId, {
      action: 'bill_requested',
      tableId,
      session,
    });

    return session;
  }

  async freeTable(
    restaurantId: string,
    tableId: string,
    actor: AuditActorContext,
  ): Promise<{ closedSession: TableSessionDTO | null; freed: boolean }> {
    const table = await tableRepository.findById(restaurantId, tableId);
    if (!table || !table.isActive) {
      throw new NotFoundError('Dining table not found within this restaurant');
    }

    const closed = await tableSessionRepository.closeSession(restaurantId, tableId, actor.actorId);

    if (closed) {
      await auditService.record({
        restaurantId,
        actorId: actor.actorId,
        actorType: 'restaurant_user',
        action: 'TABLE_SESSION_CLOSED',
        entityType: 'table_session',
        entityId: closed.id,
        afterState: closed as unknown as Record<string, unknown>,
        ipAddress: actor.ipAddress,
        userAgent: actor.userAgent,
      });
      realtimeBus.emitTableSessionUpdated(restaurantId, {
        action: 'closed',
        tableId,
        session: closed,
      });
    }

    return { closedSession: closed, freed: true };
  }

  async listWaiterCalls(restaurantId: string, activeOnly = true): Promise<WaiterCallDTO[]> {
    return await waiterCallRepository.findByRestaurant(restaurantId, { activeOnly });
  }

  async respondWaiterCall(
    restaurantId: string,
    callId: string,
    input: RespondWaiterCallInput,
    actor: AuditActorContext,
  ): Promise<WaiterCallDTO> {
    const updated = await waiterCallRepository.respond(
      restaurantId,
      callId,
      input.action,
      actor.actorId,
    );
    if (!updated) {
      throw new NotFoundError('Waiter call not found');
    }

    await auditService.record({
      restaurantId,
      actorId: actor.actorId,
      actorType: 'restaurant_user',
      action: input.action === 'acknowledge' ? 'WAITER_CALL_ACKNOWLEDGED' : 'WAITER_CALL_RESOLVED',
      entityType: 'waiter_call',
      entityId: updated.id,
      afterState: updated as unknown as Record<string, unknown>,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    });

    realtimeBus.emitWaiterCallUpdated(restaurantId, updated, input.action);

    return updated;
  }

  private async resolveOrderingTableToken(token: string) {
    const resolved = await qrTokenRepository.findByToken(token);
    if (!resolved) {
      throw new NotFoundError(
        'QR code is invalid, disabled, or restaurant is not accepting visits',
        'TOKEN_NOT_FOUND',
      );
    }
    if (!resolved.enabledModules.includes('ordering')) {
      throw new ModuleNotIncludedError('Complete Ordering Suite');
    }
    if (!resolved.table || !resolved.table.isActive) {
      throw new BadRequestError(
        'A table-specific QR code is required for table seating and service calls',
        'TABLE_REQUIRED',
      );
    }
    return {
      restaurant: resolved.restaurant,
      table: resolved.table,
    };
  }

  async joinPublicTableSession(input: JoinTableSessionPublicInput): Promise<{
    session: TableSessionDTO;
    created: boolean;
    tableNumber: string;
  }> {
    const { restaurant, table } = await this.resolveOrderingTableToken(input.token);
    const result = await tableSessionRepository.ensureLiveSession(restaurant.id, table.id, {
      openedBy: 'qr',
      partySize: input.partySize,
      actorUserId: null,
    });

    if (result.created) {
      realtimeBus.emitTableSessionUpdated(restaurant.id, {
        action: 'joined',
        tableId: table.id,
        session: result.session,
      });
    }

    return {
      session: result.session,
      created: result.created,
      tableNumber: table.tableNumber,
    };
  }

  async createPublicWaiterCall(input: CreateWaiterCallPublicInput): Promise<{
    call: WaiterCallDTO;
    deduplicated: boolean;
  }> {
    const { restaurant, table } = await this.resolveOrderingTableToken(input.token);
    const result = await waiterCallRepository.createPublicCall(restaurant.id, {
      tableId: table.id,
      reason: input.reason,
      note: input.note,
    });

    if (!result.deduplicated) {
      realtimeBus.emitWaiterCallCreated(restaurant.id, result.call);
    }

    return result;
  }

  async getPublicWaiterCallStatus(token: string): Promise<{
    tableId: string;
    tableNumber: string;
    calls: WaiterCallDTO[];
    activeSession: TableSessionDTO | null;
  }> {
    const { restaurant, table } = await this.resolveOrderingTableToken(token);
    const [calls, activeSession] = await Promise.all([
      waiterCallRepository.findActiveByTable(restaurant.id, table.id),
      tableSessionRepository.findLiveByTable(restaurant.id, table.id),
    ]);

    return {
      tableId: table.id,
      tableNumber: table.tableNumber,
      calls,
      activeSession,
    };
  }
}

export const tableSessionService = new TableSessionService();
