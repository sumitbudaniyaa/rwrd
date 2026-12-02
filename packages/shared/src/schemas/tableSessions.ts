import { z } from 'zod';

export const TABLE_FLOOR_STATUSES = ['vacant', 'occupied', 'billing', 'reserved'] as const;
export const TableFloorStatusSchema = z.enum(TABLE_FLOOR_STATUSES);
export type TableFloorStatus = z.infer<typeof TableFloorStatusSchema>;

export const TABLE_SESSION_STATUSES = ['open', 'billing', 'closed'] as const;
export const TableSessionStatusSchema = z.enum(TABLE_SESSION_STATUSES);
export type TableSessionStatus = z.infer<typeof TableSessionStatusSchema>;

export const SESSION_OPENED_BY = ['qr', 'staff'] as const;
export const SessionOpenedBySchema = z.enum(SESSION_OPENED_BY);
export type SessionOpenedBy = z.infer<typeof SessionOpenedBySchema>;

export const WAITER_CALL_REASONS = ['assistance', 'water', 'cutlery', 'bill', 'other'] as const;
export const WaiterCallReasonSchema = z.enum(WAITER_CALL_REASONS);
export type WaiterCallReason = z.infer<typeof WaiterCallReasonSchema>;

export const WAITER_CALL_STATUSES = ['pending', 'acknowledged', 'resolved'] as const;
export const WaiterCallStatusSchema = z.enum(WAITER_CALL_STATUSES);
export type WaiterCallStatus = z.infer<typeof WaiterCallStatusSchema>;

export const WAITER_CALL_REASON_METADATA: Record<
  WaiterCallReason,
  {
    label: string;
    shortLabel: string;
  }
> = {
  assistance: { label: 'Need Assistance', shortLabel: 'Assistance' },
  water: { label: 'Water Refill', shortLabel: 'Water' },
  cutlery: { label: 'Cutlery / Napkins', shortLabel: 'Cutlery' },
  bill: { label: 'Request Bill / Check', shortLabel: 'Bill' },
  other: { label: 'Other Request', shortLabel: 'Other' },
};

export const PublicTableSessionSummarySchema = z.object({
  id: z.string().uuid(),
  status: TableSessionStatusSchema,
  partySize: z.number().int().positive().nullable(),
  openedAt: z.string().datetime(),
});
export type PublicTableSessionSummary = z.infer<typeof PublicTableSessionSummarySchema>;

export const CreateTableRequestSchema = z.object({
  tableNumber: z.string().trim().min(1, 'Table number is required').max(50),
  sectionName: z.string().trim().max(100).optional(),
  seats: z.number().int().min(1).max(30).default(2),
});
export type CreateTableRequest = z.infer<typeof CreateTableRequestSchema>;

export const BulkGenerateTablesSchema = z.object({
  count: z.number().int().min(1, 'Generate at least 1 table').max(100, 'Max 100 tables per batch'),
  prefix: z.string().trim().min(1, 'Prefix is required').max(30).default('Table'),
  sectionName: z.string().trim().max(100).optional(),
  seats: z.number().int().min(1).max(30).default(2),
});
export type BulkGenerateTablesInput = z.infer<typeof BulkGenerateTablesSchema>;

export const UpdateTableConfigSchema = z.object({
  tableNumber: z.string().trim().min(1).max(50).optional(),
  sectionName: z.string().trim().max(100).nullable().optional(),
  seats: z.number().int().min(1).max(30).optional(),
  isReserved: z.boolean().optional(),
  reservationName: z.string().trim().max(120).nullable().optional(),
  reservationPartySize: z.number().int().min(1).max(30).nullable().optional(),
  reservationTime: z.string().trim().max(50).nullable().optional(),
  reservationNote: z.string().trim().max(250).nullable().optional(),
});
export type UpdateTableConfigInput = z.infer<typeof UpdateTableConfigSchema>;

export const SeatTableSessionSchema = z.object({
  partySize: z.number().int().min(1).max(30).optional(),
});
export type SeatTableSessionInput = z.infer<typeof SeatTableSessionSchema>;

export const JoinTableSessionPublicSchema = z.object({
  token: z.string().trim().min(1, 'QR token is required'),
  partySize: z.number().int().min(1).max(30).optional(),
});
export type JoinTableSessionPublicInput = z.infer<typeof JoinTableSessionPublicSchema>;

export const CreateWaiterCallPublicSchema = z.object({
  token: z.string().trim().min(1, 'QR token is required'),
  reason: WaiterCallReasonSchema.default('assistance'),
  note: z.string().trim().max(250).optional(),
});
export type CreateWaiterCallPublicInput = z.infer<typeof CreateWaiterCallPublicSchema>;

export const RespondWaiterCallSchema = z.object({
  action: z.enum(['acknowledge', 'resolve']),
});
export type RespondWaiterCallInput = z.infer<typeof RespondWaiterCallSchema>;

export interface TableSessionDTO {
  id: string;
  restaurantId: string;
  tableId: string;
  status: TableSessionStatus;
  partySize: number | null;
  openedBy: SessionOpenedBy;
  openedAt: string;
  billingRequestedAt: string | null;
  closedAt: string | null;
}

export interface WaiterCallDTO {
  id: string;
  restaurantId: string;
  tableId: string;
  tableNumber: string;
  sectionName: string | null;
  tableSessionId: string | null;
  reason: WaiterCallReason;
  note: string | null;
  status: WaiterCallStatus;
  acknowledgedByUserId: string | null;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface TableWithSessionDTO {
  id: string;
  restaurantId: string;
  tableNumber: string;
  sectionName: string | null;
  seats: number;
  isActive: boolean;
  isReserved: boolean;
  reservationName: string | null;
  reservationPartySize: number | null;
  reservationTime: string | null;
  reservationNote: string | null;
  effectiveStatus: TableFloorStatus;
  activeSession: TableSessionDTO | null;
  pendingCallsCount: number;
  qrToken: string | null;
  customerUrl: string | null;
}
