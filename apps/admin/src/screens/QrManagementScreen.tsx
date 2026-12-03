import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  QrCodeIcon,
  Download01Icon,
  PrinterIcon,
  RefreshIcon,
  Add01Icon,
  Alert01Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Delete02Icon,
  Copy01Icon,
  ArrowUpRight01Icon,
  Clock01Icon,
  UserGroupIcon,
} from '@hugeicons/core-free-icons';
import {
  WAITER_CALL_REASON_METADATA,
  type BulkGenerateTablesInput,
  type TableFloorStatus,
  type TableWithSessionDTO,
  type UpdateTableConfigInput,
} from '@tiptable/shared';
import { Badge, GlupLogo, SlideUp, useToast } from '@tiptable/ui';
import { MotionButton } from '../components/motion/button.js';
import { useAuth } from '../context/AuthContext.js';
import { resolveAdminModules } from '../lib/modules.js';
import { api, ApiError, type QrTokenItem } from '../services/api.js';

interface PlacardModalData {
  item: QrTokenItem;
  restaurantName: string;
}

export const QrManagementScreen: React.FC = () => {
  const { user, restaurant } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const restaurantId = user?.restaurantId || restaurant?.id || '';

  const [rotatingToken, setRotatingToken] = useState<QrTokenItem | null>(null);
  const [deletingTable, setDeletingTable] = useState<QrTokenItem | null>(null);
  const [copiedTokenId, setCopiedTokenId] = useState<string | null>(null);
  const [isAddTableOpen, setIsAddTableOpen] = useState(false);
  const [tableNumber, setTableNumber] = useState('');
  const [sectionName, setSectionName] = useState('');
  const [tableSeats, setTableSeats] = useState('2');
  const [isBulkOpen, setIsBulkOpen] = useState(false);
  const [bulkCount, setBulkCount] = useState('5');
  const [bulkPrefix, setBulkPrefix] = useState('Table');
  const [bulkSection, setBulkSection] = useState('');
  const [bulkSeats, setBulkSeats] = useState('4');
  const [selectedFloorTable, setSelectedFloorTable] = useState<TableWithSessionDTO | null>(null);
  const [seatPartySize, setSeatPartySize] = useState('');
  const [editSeatsValue, setEditSeatsValue] = useState('2');
  const [resName, setResName] = useState('');
  const [resPartySize, setResPartySize] = useState('');
  const [resTime, setResTime] = useState('');
  const [resNote, setResNote] = useState('');
  const [placardData, setPlacardData] = useState<PlacardModalData | null>(null);

  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const { orderingAllowed: orderingActive } = resolveAdminModules({
    restaurantModules: restaurant?.enabledModules,
    userModules: user?.enabledModules,
  });

  const { data, isLoading } = useQuery({
    queryKey: ['admin-qr', restaurantId],
    queryFn: () => (restaurantId ? api.getQrList(restaurantId) : Promise.reject()),
    enabled: Boolean(restaurantId),
  });

  const { data: floorData } = useQuery({
    queryKey: ['admin-table-floor', restaurantId],
    queryFn: () => (restaurantId ? api.getFloorState(restaurantId) : Promise.reject()),
    enabled: Boolean(restaurantId) && orderingActive,
    refetchInterval: 10000,
  });

  const tokens = data?.tokens || [];
  const rootToken = tokens.find((t) => !t.tableId) || tokens[0] || null;
  const tableTokens = tokens.filter((t) => Boolean(t.tableId));

  const rotateMutation = useMutation({
    mutationFn: (targetTableId: string | null) => api.rotateQrToken(restaurantId, targetTableId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-qr', restaurantId] });
      setRotatingToken(null);
      setSuccessMessage('QR token rotated successfully. Previous QR codes are now deactivated.');
      setTimeout(() => setSuccessMessage(null), 4000);
      toast.success('QR Code Rotated', 'Previous QR codes are now deactivated.');
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError
          ? err.problem.detail || err.problem.title
          : 'Failed to rotate QR token.';
      setFormError(msg);
      toast.error('Rotation Failed', msg);
    },
  });

  const createTableMutation = useMutation({
    mutationFn: (newTable: { tableNumber: string; sectionName?: string; seats?: number }) =>
      api.createTable(restaurantId, newTable),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-qr', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['admin-table-floor', restaurantId] });
      setIsAddTableOpen(false);
      setTableNumber('');
      setSectionName('');
      setTableSeats('2');
      setSuccessMessage('New dining table created with provisioned QR code.');
      setTimeout(() => setSuccessMessage(null), 4000);
      toast.success('Dining Table Created', 'Table provisioned with new QR code.');
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError
          ? err.problem.detail || err.problem.title
          : 'Failed to create dining table.';
      setFormError(msg);
      toast.error('Creation Failed', msg);
    },
  });

  const bulkCreateMutation = useMutation({
    mutationFn: (payload: BulkGenerateTablesInput) => api.bulkCreateTables(restaurantId, payload),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-qr', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['admin-table-floor', restaurantId] });
      setIsBulkOpen(false);
      toast.success('Tables Provisioned', `Generated ${res.created.length} tables with QR tokens.`);
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError ? err.problem.detail || err.problem.title : 'Bulk creation failed.';
      setFormError(msg);
      toast.error('Bulk Generation Failed', msg);
    },
  });

  const updateTableConfigMutation = useMutation({
    mutationFn: (vars: { tableId: string; payload: UpdateTableConfigInput }) =>
      api.updateTableConfig(restaurantId, vars.tableId, vars.payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-table-floor', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['admin-qr', restaurantId] });
      setSelectedFloorTable(null);
      toast.success('Table Updated', 'Floor settings saved.');
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError ? err.problem.detail || err.problem.title : 'Table update failed.';
      toast.error('Update Failed', msg);
    },
  });

  const seatMutation = useMutation({
    mutationFn: (vars: { tableId: string; partySize?: number }) =>
      api.seatTableSession(restaurantId, vars.tableId, vars.partySize),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-table-floor', restaurantId] });
      setSelectedFloorTable(null);
      toast.success('Table Seated', 'Active dining session started.');
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError ? err.problem.detail || err.problem.title : 'Failed to seat table.';
      toast.error('Seating Failed', msg);
    },
  });

  const requestBillMutation = useMutation({
    mutationFn: (tableId: string) => api.requestTableBill(restaurantId, tableId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-table-floor', restaurantId] });
      setSelectedFloorTable(null);
      toast.info('Billing Requested', 'Table flagged for bill settlement.');
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError ? err.problem.detail || err.problem.title : 'Request bill failed.';
      toast.error('Action Failed', msg);
    },
  });

  const freeMutation = useMutation({
    mutationFn: (tableId: string) => api.freeTableSession(restaurantId, tableId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-table-floor', restaurantId] });
      setSelectedFloorTable(null);
      toast.success('Table Freed', 'Session closed and table marked vacant.');
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError ? err.problem.detail || err.problem.title : 'Failed to free table.';
      toast.error('Action Failed', msg);
    },
  });

  const respondCallMutation = useMutation({
    mutationFn: (vars: { callId: string; action: 'acknowledge' | 'resolve' }) =>
      api.respondWaiterCall(restaurantId, vars.callId, vars.action),
    onSuccess: (_, vars) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-table-floor', restaurantId] });
      toast.success(
        vars.action === 'acknowledge' ? 'Call Acknowledged' : 'Call Resolved',
        'Waiter queue updated.',
      );
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError ? err.problem.detail || err.problem.title : 'Update failed.';
      toast.error('Queue Action Failed', msg);
    },
  });

  const deleteTableMutation = useMutation({
    mutationFn: (tableId: string) => api.deleteTable(restaurantId, tableId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-qr', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['admin-table-floor', restaurantId] });
      setDeletingTable(null);
      setSuccessMessage('Dining table deleted and its QR codes deactivated.');
      setTimeout(() => setSuccessMessage(null), 4000);
      toast.success('Table Deleted', 'Dining table and its QR codes have been deactivated.');
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError
          ? err.problem.detail || err.problem.title
          : 'Failed to delete dining table.';
      setFormError(msg);
      toast.error('Deletion Failed', msg);
    },
  });

  const handleCopyLink = async (tokenId: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedTokenId(tokenId);
      toast.info('Link Copied', 'QR code link copied to clipboard.');
      setTimeout(() => {
        setCopiedTokenId((prev) => (prev === tokenId ? null : prev));
      }, 2000);
    } catch {
      setFormError('Failed to copy link to clipboard.');
      toast.error('Copy Failed', 'Failed to copy link to clipboard.');
    }
  };

  const handleDownloadPng = async (url: string, filename: string) => {
    try {
      const dataUrl = await QRCode.toDataURL(url, {
        width: 1024,
        margin: 2,
        color: {
          dark: '#000000',
          light: '#ffffff',
        },
      });
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `${filename}.png`;
      link.click();
      toast.success('QR Downloaded', `Saved ${filename}.png`);
    } catch {
      setFormError('Failed to export QR PNG.');
      toast.error('Export Failed', 'Failed to export QR PNG.');
    }
  };

  const handleDownloadSvg = async (url: string, filename: string) => {
    try {
      const svgString = await QRCode.toString(url, {
        type: 'svg',
        margin: 2,
        color: {
          dark: '#000000',
          light: '#ffffff',
        },
      });
      const blob = new Blob([svgString], { type: 'image/svg+xml' });
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = `${filename}.svg`;
      link.click();
      URL.revokeObjectURL(blobUrl);
      toast.success('Placard Downloaded', `Saved vector ${filename}.svg`);
    } catch {
      setFormError('Failed to export QR SVG.');
      toast.error('Export Failed', 'Failed to export QR SVG.');
    }
  };

  const openFloorTableModal = (tbl: TableWithSessionDTO) => {
    setSelectedFloorTable(tbl);
    setSeatPartySize(
      tbl.activeSession?.partySize
        ? String(tbl.activeSession.partySize)
        : tbl.reservationPartySize
          ? String(tbl.reservationPartySize)
          : '',
    );
    setEditSeatsValue(String(tbl.seats));
    setResName(tbl.reservationName ?? '');
    setResPartySize(tbl.reservationPartySize ? String(tbl.reservationPartySize) : '');
    setResTime(tbl.reservationTime ?? '');
    setResNote(tbl.reservationNote ?? '');
  };

  const formatElapsed = (iso: string) => {
    const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
    return mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
  };

  const floorStatusBadge: Record<TableFloorStatus, string> = {
    vacant:
      'bg-stone-50 dark:bg-stone-800/70 border-stone-200 dark:border-stone-700 text-stone-700 dark:text-stone-200',
    occupied:
      'bg-stone-900 dark:bg-stone-100 border-stone-900 dark:border-stone-100 text-white dark:text-stone-900',
    billing:
      'bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200',
    reserved:
      'bg-sky-50 dark:bg-sky-950/40 border-sky-300 dark:border-sky-800 text-sky-900 dark:text-sky-200',
  };

  const handleCreateTableSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!tableNumber.trim()) {
      setFormError('Table number is required.');
      return;
    }
    const payload: { tableNumber: string; sectionName?: string; seats?: number } = {
      tableNumber: tableNumber.trim(),
    };
    if (sectionName.trim()) {
      payload.sectionName = sectionName.trim();
    }
    const parsedSeats = Number(tableSeats);
    if (orderingActive || (Number.isInteger(parsedSeats) && parsedSeats !== 2 && parsedSeats > 0)) {
      payload.seats = Number.isInteger(parsedSeats) && parsedSeats > 0 ? parsedSeats : 2;
    }
    createTableMutation.mutate(payload);
  };

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* Header */}
      <SlideUp>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
          <div>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif tracking-tight text-stone-900 dark:text-stone-100 font-normal leading-[1.08] text-left">
              table & QR management
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm text-stone-500 dark:text-stone-400 font-sans tracking-tight">
              Generate, download, and print table placards. Rotate tokens when cards need
              revocation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {orderingActive && (
              <MotionButton
                variant="secondary"
                size="sm"
                onClick={() => {
                  setFormError(null);
                  setIsBulkOpen(true);
                }}
                className="px-3.5 py-2"
              >
                <HugeiconsIcon icon={UserGroupIcon} className="w-4 h-4" strokeWidth={1.5} />
                <span>Bulk Generate</span>
              </MotionButton>
            )}
            <MotionButton
              variant="primary"
              size="sm"
              onClick={() => {
                setFormError(null);
                setIsAddTableOpen(true);
              }}
              className="px-4 py-2"
            >
              <HugeiconsIcon icon={Add01Icon} className="w-4 h-4" strokeWidth={1.5} />
              <span>Add Dining Table</span>
            </MotionButton>
          </div>
        </div>
      </SlideUp>

      {/* Notifications */}
      {formError && (
        <SlideUp>
          <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200/80 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5 shadow-2xs">
            <HugeiconsIcon
              icon={Alert01Icon}
              className="w-4 h-4 text-rose-600 dark:text-rose-400 flex-shrink-0 mt-0.5"
              strokeWidth={1.5}
            />
            <div className="leading-relaxed font-medium">{formError}</div>
          </div>
        </SlideUp>
      )}

      {successMessage && (
        <SlideUp>
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-900 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2.5 shadow-2xs">
            <HugeiconsIcon
              icon={CheckmarkCircle02Icon}
              className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0 mt-0.5"
              strokeWidth={1.5}
            />
            <div className="leading-relaxed font-medium">{successMessage}</div>
          </div>
        </SlideUp>
      )}

      {isLoading ? (
        <div className="py-16 flex flex-col items-center justify-center text-stone-400 dark:text-stone-500">
          <div className="w-6 h-6 border-2 border-stone-900 dark:border-stone-200 border-t-transparent rounded-full animate-spin mb-2" />
          <p className="text-xs">Loading QR tokens and table placards...</p>
        </div>
      ) : (
        <div className="space-y-6">
          {/* Live Floor Occupancy & Diner Waiter-Call Queue (Ordering Module) */}
          {orderingActive && floorData && (
            <SlideUp delay={30}>
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* Seat Occupancy Grid */}
                <div className="lg:col-span-2 p-5 rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 shadow-2xs space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                        Live Floor Occupancy
                      </h3>
                      <p className="text-[11px] text-stone-500 dark:text-stone-400">
                        Click a table to seat guests, mark bill requested, reserve, or free.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-500 dark:text-stone-400">
                      <span>Vacant: {floorData.summary.vacantCount}</span>
                      <span>·</span>
                      <span>Occupied: {floorData.summary.occupiedCount}</span>
                      <span>·</span>
                      <span>Billing: {floorData.summary.billingCount}</span>
                      <span>·</span>
                      <span>Reserved: {floorData.summary.reservedCount}</span>
                    </div>
                  </div>

                  {floorData.tables.length === 0 ? (
                    <p className="text-xs text-stone-400 py-6 text-center">
                      No active tables on floor yet.
                    </p>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-5 gap-2.5">
                      {floorData.tables.map((tbl) => (
                        <button
                          key={tbl.id}
                          type="button"
                          onClick={() => openFloorTableModal(tbl)}
                          className={`relative p-3 rounded-xl border text-left transition-all cursor-pointer ${floorStatusBadge[tbl.effectiveStatus]}`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-semibold truncate">
                              {tbl.tableNumber}
                            </span>
                            {tbl.pendingCallsCount > 0 && (
                              <span
                                aria-label={`${tbl.pendingCallsCount} active call`}
                                className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0"
                              />
                            )}
                          </div>
                          <div className="text-[10px] opacity-80 mt-0.5 truncate">
                            {tbl.seats} seats ·{' '}
                            {tbl.activeSession
                              ? `${formatElapsed(tbl.activeSession.openedAt)}${tbl.activeSession.partySize ? ` (${tbl.activeSession.partySize}p)` : ''}`
                              : tbl.effectiveStatus === 'reserved'
                                ? tbl.reservationName || 'Reserved'
                                : 'Free'}
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Diner Waiter-Call Queue */}
                <div className="p-5 rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 shadow-2xs space-y-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100">
                      Diner Service Queue
                    </h3>
                    <Badge
                      variant={floorData.summary.pendingCallsCount > 0 ? 'warning' : 'neutral'}
                    >
                      {floorData.waiterCalls.length} active
                    </Badge>
                  </div>

                  {floorData.waiterCalls.length === 0 ? (
                    <p className="text-xs text-stone-400 dark:text-stone-500 py-8 text-center">
                      No open waiter requests.
                    </p>
                  ) : (
                    <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                      {floorData.waiterCalls.map((call) => (
                        <div
                          key={call.id}
                          className="p-3 rounded-xl border border-stone-200/80 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-800/50 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <p className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                                {call.tableNumber} ·{' '}
                                {WAITER_CALL_REASON_METADATA[call.reason].shortLabel}
                              </p>
                              <p className="text-[11px] text-stone-500 dark:text-stone-400 flex items-center gap-1 mt-0.5">
                                <HugeiconsIcon icon={Clock01Icon} className="w-3 h-3" />
                                {formatElapsed(call.createdAt)} ago · {call.status}
                              </p>
                            </div>
                          </div>
                          {call.note && (
                            <p className="text-[11px] text-stone-600 dark:text-stone-300 italic">
                              &ldquo;{call.note}&rdquo;
                            </p>
                          )}
                          <div className="flex items-center gap-1.5">
                            {call.status === 'pending' && (
                              <MotionButton
                                variant="secondary"
                                size="sm"
                                isLoading={respondCallMutation.isPending}
                                onClick={() =>
                                  respondCallMutation.mutate({
                                    callId: call.id,
                                    action: 'acknowledge',
                                  })
                                }
                              >
                                Acknowledge
                              </MotionButton>
                            )}
                            <MotionButton
                              variant="primary"
                              size="sm"
                              isLoading={respondCallMutation.isPending}
                              onClick={() =>
                                respondCallMutation.mutate({
                                  callId: call.id,
                                  action: 'resolve',
                                })
                              }
                            >
                              Resolve
                            </MotionButton>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </SlideUp>
          )}

          {/* Main Restaurant QR Card */}
          {rootToken && (
            <SlideUp delay={50}>
              <div className="p-4 sm:p-6 rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs shadow-2xs hover:shadow-xs transition-all duration-200">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-5 sm:gap-6 min-w-0">
                  <div className="flex flex-col sm:flex-row sm:items-center gap-4 sm:gap-5 min-w-0 flex-1">
                    <div className="p-1.5 bg-white rounded-2xl border border-stone-200/70 shrink-0 self-center sm:self-auto shadow-2xs">
                      <QrCanvas codeUrl={rootToken.customerUrl} size={120} />
                    </div>
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                          general restaurant QR
                        </h3>
                        <Badge variant="neutral">Universal / Standing</Badge>
                      </div>
                      <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md leading-relaxed">
                        Universal placard for entrance, counter, or bars where table numbers are not
                        assigned.
                      </p>
                      <div className="pt-2 flex flex-wrap items-center gap-2 max-w-xl min-w-0">
                        <div className="px-2.5 py-1.5 bg-stone-50 dark:bg-stone-800/80 border border-stone-200/80 dark:border-stone-700 rounded-lg font-mono text-[11px] text-stone-600 dark:text-stone-300 break-all select-all w-full sm:w-auto sm:flex-1 sm:min-w-[200px] min-w-0">
                          {rootToken.customerUrl}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopyLink(rootToken.id, rootToken.customerUrl)}
                          className="px-2.5 py-1.5 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                          title="Copy URL"
                        >
                          <HugeiconsIcon
                            icon={
                              copiedTokenId === rootToken.id ? CheckmarkCircle02Icon : Copy01Icon
                            }
                            className={`w-3.5 h-3.5 ${copiedTokenId === rootToken.id ? 'text-emerald-600 dark:text-emerald-400' : ''}`}
                            strokeWidth={1.5}
                          />
                          <span>{copiedTokenId === rootToken.id ? 'Copied!' : 'Copy'}</span>
                        </button>
                        <a
                          href={rootToken.customerUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="px-2.5 py-1.5 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer shadow-2xs"
                          title="Open customer app in new tab"
                        >
                          <HugeiconsIcon
                            icon={ArrowUpRight01Icon}
                            className="w-3.5 h-3.5"
                            strokeWidth={1.5}
                          />
                          <span>Open</span>
                        </a>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 md:self-center">
                    <MotionButton
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        handleDownloadPng(
                          rootToken.customerUrl,
                          `${data?.restaurant.slug || 'restaurant'}-general-qr`,
                        )
                      }
                      title="Download PNG for raster graphics"
                    >
                      <HugeiconsIcon
                        icon={Download01Icon}
                        className="w-3.5 h-3.5"
                        strokeWidth={1.5}
                      />
                      <span>PNG</span>
                    </MotionButton>

                    <MotionButton
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        handleDownloadSvg(
                          rootToken.customerUrl,
                          `${data?.restaurant.slug || 'restaurant'}-general-qr`,
                        )
                      }
                      title="Download scalable SVG vector"
                    >
                      <HugeiconsIcon
                        icon={Download01Icon}
                        className="w-3.5 h-3.5"
                        strokeWidth={1.5}
                      />
                      <span>SVG</span>
                    </MotionButton>

                    <MotionButton
                      variant="primary"
                      size="sm"
                      onClick={() =>
                        setPlacardData({
                          item: rootToken,
                          restaurantName: data?.restaurant.name || 'Restaurant',
                        })
                      }
                      className="px-3.5 py-1.5"
                    >
                      <HugeiconsIcon icon={PrinterIcon} className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>Print Placard</span>
                    </MotionButton>

                    <MotionButton
                      variant="ghost"
                      size="sm"
                      onClick={() => setRotatingToken(rootToken)}
                      title="Rotate QR token"
                      className="text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-100"
                    >
                      <HugeiconsIcon icon={RefreshIcon} className="w-3.5 h-3.5" strokeWidth={1.5} />
                      <span>Rotate</span>
                    </MotionButton>
                  </div>
                </div>
              </div>
            </SlideUp>
          )}

          {/* Table-Specific QR Cards Grid */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <div>
                <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                  table placards
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400">
                  Individual table QR codes encoding dedicated table identifiers.
                </p>
              </div>
              <span className="text-xs text-stone-500 dark:text-stone-400">
                Total Tables:{' '}
                <strong className="text-stone-800 dark:text-stone-200">{tableTokens.length}</strong>
              </span>
            </div>

            {tableTokens.length === 0 ? (
              <div className="py-16 border border-dashed border-stone-200/80 dark:border-stone-800 rounded-2xl text-center bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs p-6 space-y-3 shadow-2xs">
                <div className="w-12 h-12 rounded-2xl bg-stone-100 dark:bg-stone-800 border border-stone-200/60 dark:border-stone-700 text-stone-400 dark:text-stone-500 mx-auto flex items-center justify-center shadow-2xs">
                  <HugeiconsIcon icon={QrCodeIcon} className="w-6 h-6" strokeWidth={1.5} />
                </div>
                <div>
                  <h4 className="text-sm font-semibold text-stone-800 dark:text-stone-200">
                    no dining tables yet
                  </h4>
                  <p className="text-xs text-stone-400 dark:text-stone-500 mt-1 max-w-sm mx-auto">
                    Add tables to print table-numbered placards for individual diner seats.
                  </p>
                </div>
                <MotionButton
                  variant="primary"
                  size="sm"
                  onClick={() => setIsAddTableOpen(true)}
                  className="mt-3 px-4 py-2"
                >
                  <HugeiconsIcon icon={Add01Icon} className="w-4 h-4" strokeWidth={1.5} />
                  <span>Add First Table</span>
                </MotionButton>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {tableTokens.map((item) => (
                  <div
                    key={item.id}
                    className="p-5 rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs shadow-2xs hover:shadow-xs hover:border-stone-300/80 dark:hover:border-stone-700 transition-all duration-200 flex flex-col justify-between"
                  >
                    <div className="space-y-4">
                      <div className="flex items-start justify-between">
                        <div>
                          <div className="text-sm font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                            {item.tableNumber || 'Table'}
                          </div>
                          {item.sectionName && (
                            <Badge variant="neutral" className="mt-1 text-[10px]">
                              {item.sectionName}
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setRotatingToken(item)}
                            className="p-1.5 text-stone-400 dark:text-stone-500 hover:text-stone-700 dark:hover:text-stone-200 hover:bg-stone-100 dark:hover:bg-stone-800 rounded-lg transition-colors cursor-pointer"
                            title="Rotate token"
                          >
                            <HugeiconsIcon
                              icon={RefreshIcon}
                              className="w-4 h-4"
                              strokeWidth={1.5}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingTable(item)}
                            className="p-1.5 text-stone-400 dark:text-stone-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors cursor-pointer"
                            title="Delete table"
                          >
                            <HugeiconsIcon
                              icon={Delete02Icon}
                              className="w-4 h-4"
                              strokeWidth={1.5}
                            />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-center py-3 bg-stone-50/70 dark:bg-stone-800/70 rounded-xl border border-stone-100 dark:border-stone-800">
                        <div className="p-2 bg-white rounded-xl shadow-2xs">
                          <QrCanvas codeUrl={item.customerUrl} size={140} />
                        </div>
                      </div>

                      <div className="space-y-2">
                        <div className="p-2 bg-stone-50 dark:bg-stone-800/80 border border-stone-200/70 dark:border-stone-700 rounded-lg font-mono text-[10px] text-stone-600 dark:text-stone-300 break-all select-all text-center">
                          {item.customerUrl}
                        </div>
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleCopyLink(item.id, item.customerUrl)}
                            className="px-2 py-1 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white rounded-lg text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
                            title="Copy URL"
                          >
                            <HugeiconsIcon
                              icon={copiedTokenId === item.id ? CheckmarkCircle02Icon : Copy01Icon}
                              className={`w-3 h-3 ${copiedTokenId === item.id ? 'text-emerald-600 dark:text-emerald-400' : ''}`}
                              strokeWidth={1.5}
                            />
                            <span>{copiedTokenId === item.id ? 'Copied!' : 'Copy Link'}</span>
                          </button>
                          <a
                            href={item.customerUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="px-2 py-1 bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 hover:border-stone-300 dark:hover:border-stone-600 text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white rounded-lg text-[11px] font-medium flex items-center gap-1 transition-colors cursor-pointer shadow-2xs"
                            title="Open customer app in new tab"
                          >
                            <HugeiconsIcon
                              icon={ArrowUpRight01Icon}
                              className="w-3 h-3"
                              strokeWidth={1.5}
                            />
                            <span>Open Link</span>
                          </a>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5 pt-4 border-t border-stone-100 dark:border-stone-800 mt-4">
                      <MotionButton
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          handleDownloadPng(
                            item.customerUrl,
                            `${data?.restaurant.slug || 'rest'}-${item.tableNumber || 'table'}-qr`,
                          )
                        }
                        className="px-1 min-w-0 whitespace-nowrap text-[11px] flex items-center justify-center gap-1"
                        title="Download PNG"
                      >
                        <HugeiconsIcon
                          icon={Download01Icon}
                          className="w-3.5 h-3.5 shrink-0"
                          strokeWidth={1.5}
                        />
                        <span>PNG</span>
                      </MotionButton>
                      <MotionButton
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          handleDownloadSvg(
                            item.customerUrl,
                            `${data?.restaurant.slug || 'rest'}-${item.tableNumber || 'table'}-qr`,
                          )
                        }
                        className="px-1 min-w-0 whitespace-nowrap text-[11px] flex items-center justify-center gap-1"
                        title="Download SVG"
                      >
                        <HugeiconsIcon
                          icon={Download01Icon}
                          className="w-3.5 h-3.5 shrink-0"
                          strokeWidth={1.5}
                        />
                        <span>SVG</span>
                      </MotionButton>
                      <MotionButton
                        variant="primary"
                        size="sm"
                        onClick={() =>
                          setPlacardData({
                            item,
                            restaurantName: data?.restaurant.name || 'Restaurant',
                          })
                        }
                        className="px-1 min-w-0 whitespace-nowrap text-[11px] flex items-center justify-center gap-1"
                      >
                        <HugeiconsIcon
                          icon={PrinterIcon}
                          className="w-3.5 h-3.5 shrink-0"
                          strokeWidth={1.5}
                        />
                        <span>Placard</span>
                      </MotionButton>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Add Dining Table Modal */}
      {isAddTableOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/50 dark:bg-black/75 backdrop-blur-sm animate-fade-in">
            <div className="w-full max-w-sm bg-white/95 dark:bg-stone-900 backdrop-blur-md rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xl p-6 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-stone-100 dark:border-stone-800">
                <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                  add dining table
                </h3>
                <button
                  type="button"
                  onClick={() => setIsAddTableOpen(false)}
                  className="text-stone-400 dark:text-stone-500 hover:text-stone-600 dark:hover:text-stone-200 text-lg leading-none p-1 cursor-pointer"
                >
                  ×
                </button>
              </div>

              <form onSubmit={handleCreateTableSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Table Number / Identifier <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={tableNumber}
                    onChange={(e) => setTableNumber(e.target.value)}
                    placeholder="e.g. Table 1, T-12, Booth 3"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 outline-none focus:outline-none focus-visible:outline-none focus:ring-0 focus-visible:ring-0 focus:border-stone-400 dark:focus:border-stone-500 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.04)] transition-all duration-150"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Section / Area (Optional)
                  </label>
                  <input
                    type="text"
                    value={sectionName}
                    onChange={(e) => setSectionName(e.target.value)}
                    placeholder="e.g. Ground Floor, Terrace, Bar"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 outline-none focus:outline-none focus-visible:outline-none focus:ring-0 focus-visible:ring-0 focus:border-stone-400 dark:focus:border-stone-500 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.04)] transition-all duration-150"
                  />
                </div>

                {orderingActive && (
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Seating Capacity (Seats)
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="30"
                      value={tableSeats}
                      onChange={(e) => setTableSeats(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100"
                    />
                  </div>
                )}

                <div className="pt-2 flex items-center justify-end gap-2 border-t border-stone-100 dark:border-stone-800">
                  <MotionButton variant="ghost" size="sm" onClick={() => setIsAddTableOpen(false)}>
                    Cancel
                  </MotionButton>
                  <MotionButton
                    type="submit"
                    variant="primary"
                    size="sm"
                    isLoading={createTableMutation.isPending}
                    className="px-4 py-2"
                  >
                    Create Table
                  </MotionButton>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* Rotate Confirmation Modal */}
      {rotatingToken &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/50 dark:bg-black/75 backdrop-blur-sm animate-fade-in">
            <div className="w-full max-w-sm bg-white/95 dark:bg-stone-900 backdrop-blur-md rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xl p-6 space-y-4">
              <div className="w-10 h-10 rounded-full bg-amber-50 dark:bg-amber-950/40 border border-amber-200/60 dark:border-amber-900/70 text-amber-600 dark:text-amber-400 flex items-center justify-center shadow-2xs">
                <HugeiconsIcon icon={Alert01Icon} className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <div>
                <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                  rotate{' '}
                  {rotatingToken.tableNumber ? `${rotatingToken.tableNumber} QR` : 'restaurant QR'}?
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 leading-relaxed">
                  Rotating this token will <strong>immediately invalidate</strong> all previously
                  printed QR placards for this table. Diners scanning existing prints will receive
                  an invalid token error.
                </p>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <MotionButton variant="ghost" size="sm" onClick={() => setRotatingToken(null)}>
                  Cancel
                </MotionButton>
                <MotionButton
                  variant="danger"
                  size="sm"
                  aria-label="Confirm token rotation"
                  isLoading={rotateMutation.isPending}
                  onClick={() => rotateMutation.mutate(rotatingToken.tableId)}
                >
                  Rotate Token
                </MotionButton>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Delete Table Confirmation Modal */}
      {deletingTable &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/50 dark:bg-black/75 backdrop-blur-sm animate-fade-in">
            <div className="w-full max-w-sm bg-white/95 dark:bg-stone-900 backdrop-blur-md rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xl p-6 space-y-4">
              <div className="w-10 h-10 rounded-full bg-red-50 dark:bg-rose-950/40 border border-red-200/60 dark:border-rose-900 text-red-600 dark:text-rose-400 flex items-center justify-center shadow-2xs">
                <HugeiconsIcon icon={Delete02Icon} className="w-5 h-5" strokeWidth={1.5} />
              </div>
              <div>
                <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                  delete {deletingTable.tableNumber || 'dining table'}?
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 leading-relaxed">
                  Are you sure you want to delete this table? All associated QR tokens will be
                  <strong> deactivated immediately</strong>. Diners scanning existing placards will
                  be unable to open this table.
                </p>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <MotionButton variant="ghost" size="sm" onClick={() => setDeletingTable(null)}>
                  Cancel
                </MotionButton>
                <MotionButton
                  variant="danger"
                  size="sm"
                  aria-label="Confirm dining table deletion"
                  isLoading={deleteTableMutation.isPending}
                  onClick={() => {
                    if (deletingTable.tableId) {
                      deleteTableMutation.mutate(deletingTable.tableId);
                    }
                  }}
                >
                  Delete Table
                </MotionButton>
              </div>
            </div>
          </div>,
          document.body,
        )}

      {/* Printable Placard Modal / Print Preview */}
      {placardData && <PlacardModal data={placardData} onClose={() => setPlacardData(null)} />}

      {/* Bulk Generate Tables Modal */}
      {isBulkOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/50 dark:bg-black/75 backdrop-blur-sm">
            <div className="w-full max-w-sm bg-white/95 dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xl p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-stone-100 dark:border-stone-800 pb-3">
                <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                  Bulk Generate Tables
                </h3>
                <button
                  type="button"
                  onClick={() => setIsBulkOpen(false)}
                  className="text-stone-400 hover:text-stone-700 cursor-pointer"
                >
                  ×
                </button>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  bulkCreateMutation.mutate({
                    count: Math.max(1, Math.min(100, Number(bulkCount || 1))),
                    prefix: bulkPrefix.trim() || 'Table',
                    seats: Math.max(1, Math.min(30, Number(bulkSeats || 2))),
                    ...(bulkSection.trim() ? { sectionName: bulkSection.trim() } : {}),
                  });
                }}
                className="space-y-3"
              >
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Table Count
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="100"
                      required
                      value={bulkCount}
                      onChange={(e) => setBulkCount(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Seats Each
                    </label>
                    <input
                      type="number"
                      min="1"
                      max="30"
                      required
                      value={bulkSeats}
                      onChange={(e) => setBulkSeats(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Name Prefix
                  </label>
                  <input
                    type="text"
                    required
                    value={bulkPrefix}
                    onChange={(e) => setBulkPrefix(e.target.value)}
                    placeholder="Table"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Section (Optional)
                  </label>
                  <input
                    type="text"
                    value={bulkSection}
                    onChange={(e) => setBulkSection(e.target.value)}
                    placeholder="Main Hall"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                  />
                </div>
                <div className="pt-2 flex items-center justify-end gap-2 border-t border-stone-100 dark:border-stone-800">
                  <MotionButton variant="ghost" size="sm" onClick={() => setIsBulkOpen(false)}>
                    Cancel
                  </MotionButton>
                  <MotionButton
                    type="submit"
                    variant="primary"
                    size="sm"
                    isLoading={bulkCreateMutation.isPending}
                  >
                    Generate Tables
                  </MotionButton>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* Live Floor Table Service Modal */}
      {selectedFloorTable &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/50 dark:bg-black/75 backdrop-blur-sm">
            <div className="w-full max-w-md bg-white/95 dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xl p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-stone-100 dark:border-stone-800 pb-3">
                <div>
                  <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                    {selectedFloorTable.tableNumber}
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400">
                    Status:{' '}
                    <strong className="capitalize">{selectedFloorTable.effectiveStatus}</strong> ·{' '}
                    {selectedFloorTable.seats} seats
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedFloorTable(null)}
                  className="text-stone-400 hover:text-stone-700 cursor-pointer"
                >
                  ×
                </button>
              </div>

              {selectedFloorTable.activeSession ? (
                <div className="space-y-3">
                  <div className="rounded-xl bg-stone-50 dark:bg-stone-800/60 border border-stone-200 dark:border-stone-800 p-3 text-xs space-y-1">
                    <p>
                      Active session opened via{' '}
                      <strong className="uppercase">
                        {selectedFloorTable.activeSession.openedBy}
                      </strong>{' '}
                      ({formatElapsed(selectedFloorTable.activeSession.openedAt)} ago)
                    </p>
                    {selectedFloorTable.activeSession.partySize && (
                      <p>Party size: {selectedFloorTable.activeSession.partySize} guests</p>
                    )}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {selectedFloorTable.activeSession.status === 'open' && (
                      <MotionButton
                        variant="secondary"
                        size="sm"
                        isLoading={requestBillMutation.isPending}
                        onClick={() => requestBillMutation.mutate(selectedFloorTable.id)}
                      >
                        Mark Billing
                      </MotionButton>
                    )}
                    <MotionButton
                      variant="primary"
                      size="sm"
                      isLoading={freeMutation.isPending}
                      onClick={() => freeMutation.mutate(selectedFloorTable.id)}
                    >
                      Free Table
                    </MotionButton>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                        Party Size (Optional)
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="30"
                        value={seatPartySize}
                        onChange={(e) => setSeatPartySize(e.target.value)}
                        placeholder={String(selectedFloorTable.seats)}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                      />
                    </div>
                    <MotionButton
                      variant="primary"
                      size="sm"
                      isLoading={seatMutation.isPending}
                      onClick={() =>
                        seatMutation.mutate({
                          tableId: selectedFloorTable.id,
                          ...(seatPartySize.trim() ? { partySize: Number(seatPartySize) } : {}),
                        })
                      }
                    >
                      Seat Party
                    </MotionButton>
                  </div>

                  <div className="pt-3 border-t border-stone-100 dark:border-stone-800 space-y-2.5">
                    <p className="text-xs font-semibold text-stone-800 dark:text-stone-200">
                      Reservation &amp; Capacity
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        placeholder="Guest name"
                        value={resName}
                        onChange={(e) => setResName(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                      />
                      <input
                        type="text"
                        placeholder="Time (e.g. 20:00)"
                        value={resTime}
                        onChange={(e) => setResTime(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                      />
                      <input
                        type="number"
                        min="1"
                        max="30"
                        placeholder="Party size"
                        value={resPartySize}
                        onChange={(e) => setResPartySize(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                      />
                      <input
                        type="number"
                        min="1"
                        max="30"
                        placeholder="Table seats"
                        value={editSeatsValue}
                        onChange={(e) => setEditSeatsValue(e.target.value)}
                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                      />
                    </div>
                    <input
                      type="text"
                      placeholder="Reservation note"
                      value={resNote}
                      onChange={(e) => setResNote(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs"
                    />
                    <div className="flex flex-wrap gap-2">
                      <MotionButton
                        variant="secondary"
                        size="sm"
                        isLoading={updateTableConfigMutation.isPending}
                        onClick={() =>
                          updateTableConfigMutation.mutate({
                            tableId: selectedFloorTable.id,
                            payload: {
                              seats: Math.max(
                                1,
                                Number(editSeatsValue || selectedFloorTable.seats),
                              ),
                              isReserved: true,
                              reservationName: resName.trim() || null,
                              reservationTime: resTime.trim() || null,
                              reservationPartySize: resPartySize.trim()
                                ? Number(resPartySize)
                                : null,
                              reservationNote: resNote.trim() || null,
                            },
                          })
                        }
                      >
                        Hold Reservation
                      </MotionButton>
                      {selectedFloorTable.isReserved && (
                        <MotionButton
                          variant="ghost"
                          size="sm"
                          isLoading={updateTableConfigMutation.isPending}
                          onClick={() =>
                            updateTableConfigMutation.mutate({
                              tableId: selectedFloorTable.id,
                              payload: { isReserved: false },
                            })
                          }
                        >
                          Clear Hold
                        </MotionButton>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};

// Canvas QR code generator component
export const QrCanvas: React.FC<{ codeUrl: string; size?: number }> = ({ codeUrl, size = 120 }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (canvasRef.current) {
      void QRCode.toCanvas(canvasRef.current, codeUrl, {
        width: size,
        margin: 1,
        color: {
          dark: '#1c1917', // stone-900
          light: '#ffffff',
        },
      });
    }
  }, [codeUrl, size]);

  return <canvas ref={canvasRef} className="rounded-xl shadow-2xs" />;
};

// Printable Placard Dialog with window.print() support
const PlacardModal: React.FC<{ data: PlacardModalData; onClose: () => void }> = ({
  data,
  onClose,
}) => {
  const handlePrint = () => {
    window.print();
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/60 dark:bg-black/75 backdrop-blur-sm animate-fade-in">
      <div className="w-full max-w-md bg-white/95 dark:bg-stone-900 backdrop-blur-md rounded-3xl border border-stone-200/80 dark:border-stone-800 shadow-2xl p-4 sm:p-6 space-y-5 sm:space-y-6">
        <div className="flex items-center justify-between border-b border-stone-100 dark:border-stone-800 pb-3">
          <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
            print table placard
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close placard modal"
            className="text-stone-400 dark:text-stone-500 hover:text-stone-600 dark:hover:text-stone-200 p-1 cursor-pointer"
          >
            <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Placard Card Preview */}
        <div
          id="printable-placard"
          className="p-5 sm:p-8 border-2 border-stone-900 rounded-3xl bg-white text-center space-y-4 shadow-sm max-w-full overflow-hidden"
        >
          <div>
            <h4 className="text-xl font-serif font-normal text-stone-900">{data.restaurantName}</h4>
            {data.item.tableNumber ? (
              <div className="mt-1 inline-block px-3 py-1 bg-stone-100 text-stone-800 text-xs font-semibold rounded-full border border-stone-200 uppercase tracking-wider">
                {data.item.tableNumber}
              </div>
            ) : (
              <div className="mt-1 inline-block px-3 py-1 bg-stone-100 text-stone-800 text-xs font-semibold rounded-full border border-stone-200 uppercase tracking-wider">
                Tip & Review
              </div>
            )}
          </div>

          <div className="flex justify-center py-2">
            <QrCanvas codeUrl={data.item.customerUrl} size={180} />
          </div>

          <div className="space-y-1 text-xs text-stone-600">
            <p className="font-semibold text-stone-800">Scan to tip your waiter directly via UPI</p>
            <p className="text-[11px] text-stone-500">
              अपने वेटर को सीधे UPI द्वारा टिप देने के लिए स्कैन करें
            </p>
            <p className="text-[10px] text-stone-400 pt-2 border-t border-stone-100">
              Powered by{' '}
              <GlupLogo size="sm" tone="dark" className="text-xs text-stone-700 ml-0.5" />
            </p>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <MotionButton variant="ghost" size="sm" onClick={onClose}>
            Close
          </MotionButton>
          <MotionButton variant="primary" size="sm" onClick={handlePrint} className="px-4 py-2">
            <HugeiconsIcon icon={PrinterIcon} className="w-4 h-4" strokeWidth={1.5} />
            <span>Print / Save PDF</span>
          </MotionButton>
        </div>
      </div>
    </div>,
    document.body,
  );
};
