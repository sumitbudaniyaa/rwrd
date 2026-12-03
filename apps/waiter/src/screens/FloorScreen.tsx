import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import { BellDotIcon, UserGroupIcon } from '@hugeicons/core-free-icons';
import type { TableFloorStatus, TableWithSessionDTO } from '@tiptable/shared';
import { SlideUp, useToast } from '@tiptable/ui';
import { useAuth } from '../context/AuthContext.js';
import { api } from '../services/api.js';
import { TableActionSheet } from '../components/TableActionSheet.js';
import { PosOrderBuilderModal } from '../components/PosOrderBuilderModal.js';
import { BillSettlementDrawer } from '../components/BillSettlementDrawer.js';

const STATUS_BADGE_MAP: Record<
  TableFloorStatus,
  { label: string; cardBorder: string; badgeBg: string }
> = {
  vacant: {
    label: 'Vacant',
    cardBorder: 'border-emerald-200 hover:border-emerald-400',
    badgeBg: 'bg-emerald-50 text-emerald-700',
  },
  occupied: {
    label: 'Occupied',
    cardBorder: 'border-indigo-300 bg-indigo-50/20 hover:border-indigo-500',
    badgeBg: 'bg-indigo-100 text-indigo-800',
  },
  billing: {
    label: 'Billing',
    cardBorder: 'border-amber-300 bg-amber-50/30 hover:border-amber-500',
    badgeBg: 'bg-amber-100 text-amber-800',
  },
  reserved: {
    label: 'Reserved',
    cardBorder: 'border-purple-200 bg-purple-50/20 hover:border-purple-400',
    badgeBg: 'bg-purple-100 text-purple-800',
  },
};

export const FloorScreen: React.FC = () => {
  const { restaurant } = useAuth();
  const restaurantId = restaurant?.id || '';
  const queryClient = useQueryClient();
  const toast = useToast();

  const [statusFilter, setStatusFilter] = useState<'all' | TableFloorStatus>('all');
  const [sectionFilter, setSectionFilter] = useState<string>('all');
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [posTable, setPosTable] = useState<TableWithSessionDTO | null>(null);
  const [settlementTable, setSettlementTable] = useState<TableWithSessionDTO | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const { data: floorData, isLoading } = useQuery({
    queryKey: ['waiter', 'floor', restaurantId],
    queryFn: () => api.getFloorState(restaurantId),
    enabled: Boolean(restaurantId),
  });

  const invalidateFloor = () => {
    void queryClient.invalidateQueries({ queryKey: ['waiter', 'floor', restaurantId] });
    void queryClient.invalidateQueries({ queryKey: ['waiter', 'orders', restaurantId] });
  };

  const seatMutation = useMutation({
    mutationFn: ({ tableId, partySize }: { tableId: string; partySize: number }) =>
      api.seatTable(restaurantId, tableId, partySize),
    onMutate: () => setBusyAction('seat'),
    onSettled: () => setBusyAction(null),
    onSuccess: () => {
      invalidateFloor();
      setSelectedTableId(null);
      toast.success('Table Seated', 'Live dining session opened');
    },
    onError: (err) => {
      toast.error('Seat Failed', err instanceof Error ? err.message : 'Unable to seat table');
    },
  });

  const requestBillMutation = useMutation({
    mutationFn: (tableId: string) => api.requestBill(restaurantId, tableId),
    onMutate: () => setBusyAction('request-bill'),
    onSettled: () => setBusyAction(null),
    onSuccess: () => {
      invalidateFloor();
      setSelectedTableId(null);
      toast.info('Billing Requested', 'Table marked in billing state');
    },
    onError: (err) => {
      toast.error('Request Failed', err instanceof Error ? err.message : 'Unable to mark billing');
    },
  });

  const freeMutation = useMutation({
    mutationFn: (tableId: string) => api.freeTable(restaurantId, tableId),
    onMutate: () => setBusyAction('free'),
    onSettled: () => setBusyAction(null),
    onSuccess: () => {
      invalidateFloor();
      setSelectedTableId(null);
      toast.success('Table Freed', 'Session closed and table marked vacant');
    },
    onError: (err) => {
      toast.error('Free Failed', err instanceof Error ? err.message : 'Unable to free table');
    },
  });

  const tables = useMemo(() => floorData?.tables ?? [], [floorData?.tables]);
  const summary = floorData?.summary;

  const sections = useMemo(() => {
    const names = new Set<string>();
    for (const t of tables) {
      if (t.sectionName) names.add(t.sectionName);
    }
    return Array.from(names);
  }, [tables]);

  const filteredTables = useMemo(() => {
    return tables.filter((tbl) => {
      if (statusFilter !== 'all' && tbl.effectiveStatus !== statusFilter) return false;
      if (sectionFilter !== 'all' && (tbl.sectionName || '') !== sectionFilter) return false;
      return true;
    });
  }, [tables, statusFilter, sectionFilter]);

  const selectedTable = tables.find((t) => t.id === selectedTableId) ?? null;

  return (
    <SlideUp className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold text-stone-900">Live Floor Map</h1>
          <p className="text-xs text-stone-500">
            Tap any table to seat guests, fire POS orders, capture bills, or clear sessions
          </p>
        </div>

        {/* Status Summary Filter Chips */}
        {summary && (
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { key: 'all', label: `All (${summary.totalTables})` },
                { key: 'vacant', label: `Vacant (${summary.vacantCount})` },
                { key: 'occupied', label: `Occupied (${summary.occupiedCount})` },
                { key: 'billing', label: `Billing (${summary.billingCount})` },
                { key: 'reserved', label: `Reserved (${summary.reservedCount})` },
              ] as const
            ).map((chip) => (
              <button
                key={chip.key}
                type="button"
                onClick={() => setStatusFilter(chip.key)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
                  statusFilter === chip.key
                    ? 'bg-stone-900 text-white border-stone-900'
                    : 'bg-white text-stone-700 border-stone-200 hover:bg-stone-50'
                }`}
              >
                {chip.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Section Filter Tabs */}
      {sections.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setSectionFilter('all')}
            className={`px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
              sectionFilter === 'all'
                ? 'bg-indigo-600 text-white'
                : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-100'
            }`}
          >
            All Sections
          </button>
          {sections.map((sec) => (
            <button
              key={sec}
              type="button"
              onClick={() => setSectionFilter(sec)}
              className={`px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                sectionFilter === sec
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-100'
              }`}
            >
              {sec}
            </button>
          ))}
        </div>
      )}

      {isLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <div key={idx} className="h-32 rounded-2xl bg-stone-200/70 animate-pulse" />
          ))}
        </div>
      ) : filteredTables.length === 0 ? (
        <div className="bg-white border border-stone-200 rounded-2xl p-10 text-center text-sm text-stone-500">
          No tables match the selected floor filter.
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3.5">
          {filteredTables.map((table) => {
            const style = STATUS_BADGE_MAP[table.effectiveStatus];
            return (
              <button
                key={table.id}
                type="button"
                onClick={() => setSelectedTableId(table.id)}
                className={`text-left rounded-2xl border bg-white p-4 flex flex-col justify-between min-h-[136px] transition-all ${style.cardBorder}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-base font-bold text-stone-900">Table {table.tableNumber}</p>
                    {table.sectionName && (
                      <p className="text-[11px] text-stone-500">{table.sectionName}</p>
                    )}
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${style.badgeBg}`}
                  >
                    {style.label}
                  </span>
                </div>

                <div className="pt-4 flex items-center justify-between gap-2 text-xs text-stone-600">
                  <span className="inline-flex items-center gap-1">
                    <HugeiconsIcon icon={UserGroupIcon} size={14} strokeWidth={1.5} />
                    {table.activeSession?.partySize
                      ? `${table.activeSession.partySize}/${table.seats}`
                      : `${table.seats} seats`}
                  </span>

                  {table.pendingCallsCount > 0 && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] font-bold">
                      <HugeiconsIcon icon={BellDotIcon} size={11} strokeWidth={1.5} />
                      {table.pendingCallsCount}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      <TableActionSheet
        table={selectedTable}
        busyAction={busyAction}
        onClose={() => setSelectedTableId(null)}
        onSeat={async (tableId, partySize) => {
          await seatMutation.mutateAsync({ tableId, partySize });
        }}
        onRequestBill={async (tableId) => {
          await requestBillMutation.mutateAsync(tableId);
        }}
        onFreeTable={async (tableId) => {
          await freeMutation.mutateAsync(tableId);
        }}
        onOpenPosOrder={(tbl) => {
          setSelectedTableId(null);
          setPosTable(tbl);
        }}
        onOpenSettlement={(tbl) => {
          setSelectedTableId(null);
          setSettlementTable(tbl);
        }}
      />

      <PosOrderBuilderModal
        open={Boolean(posTable)}
        initialTable={posTable}
        tables={tables}
        onClose={() => setPosTable(null)}
      />

      <BillSettlementDrawer
        table={settlementTable}
        onClose={() => setSettlementTable(null)}
        onTableFreed={() => setSettlementTable(null)}
      />
    </SlideUp>
  );
};
