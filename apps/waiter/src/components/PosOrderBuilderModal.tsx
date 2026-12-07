import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Add01Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Delete02Icon,
  MinusSignIcon,
  Search01Icon,
  ShoppingBag01Icon,
} from '@hugeicons/core-free-icons';
import {
  calculateOrderPricing,
  computeOrderLineTotalPaise,
  DIETARY_TYPE_METADATA,
  formatPaiseInr,
  type DietaryType,
  type MenuItemDTO,
  type OrderType,
  type TableWithSessionDTO,
} from '@tiptable/shared';
import { useToast } from '@tiptable/ui';
import { useAuth } from '../context/AuthContext.js';
import { api, resolveMediaUrl } from '../services/api.js';

interface PosOrderBuilderModalProps {
  open: boolean;
  initialTable: TableWithSessionDTO | null;
  tables: TableWithSessionDTO[];
  onClose: () => void;
  onOrderPlaced?: (orderNumber: string) => void;
}

interface DraftModifier {
  modifierGroupId: string;
  modifierOptionId: string;
  groupName: string;
  optionName: string;
  priceDeltaPaise: number;
  quantity: number;
}

interface DraftCartLine {
  lineKey: string;
  menuItem: MenuItemDTO;
  quantity: number;
  selectedModifiers: DraftModifier[];
  specialInstructions: string;
}

const DEFAULT_GST_BPS = 500;

function generateIdempotencyKey(): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `pos_${rand}`;
}

export const PosOrderBuilderModal: React.FC<PosOrderBuilderModalProps> = ({
  open,
  initialTable,
  tables,
  onClose,
  onOrderPlaced,
}) => {
  const { restaurant } = useAuth();
  const restaurantId = restaurant?.id || '';
  const queryClient = useQueryClient();
  const toast = useToast();

  const [orderType, setOrderType] = useState<OrderType>('dine_in');
  const [selectedTableId, setSelectedTableId] = useState<string>(initialTable?.id || '');
  const [guestName, setGuestName] = useState('');
  const [guestNotes, setGuestNotes] = useState('');
  const [search, setSearch] = useState('');
  const [activeCategoryId, setActiveCategoryId] = useState<string>('all');
  const [dietaryFilter, setDietaryFilter] = useState<'all' | DietaryType>('all');
  const [lines, setLines] = useState<DraftCartLine[]>([]);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(generateIdempotencyKey);

  // Active item customization state
  const [customizingItem, setCustomizingItem] = useState<MenuItemDTO | null>(null);
  const [selectedOptionIds, setSelectedOptionIds] = useState<Record<string, string[]>>({});
  const [itemNote, setItemNote] = useState('');

  React.useEffect(() => {
    if (open) {
      if (initialTable) {
        setOrderType('dine_in');
        setSelectedTableId(initialTable.id);
      } else if (!selectedTableId && tables[0]) {
        setSelectedTableId(tables[0].id);
      }
    }
  }, [open, initialTable, tables, selectedTableId]);

  const { data: menuData, isLoading: isMenuLoading } = useQuery({
    queryKey: ['waiter', 'menu', restaurantId],
    queryFn: () => api.getPosMenu(restaurantId),
    enabled: open && Boolean(restaurantId),
    staleTime: 20_000,
  });

  const placeOrderMutation = useMutation({
    mutationFn: () =>
      api.placeOrder(restaurantId, {
        tableId: orderType === 'dine_in' ? selectedTableId : null,
        tableSessionId:
          orderType === 'dine_in'
            ? (tables.find((t) => t.id === selectedTableId)?.activeSession?.id ?? null)
            : null,
        idempotencyKey,
        orderType,
        paymentMode: 'counter',
        guestName: guestName.trim() || undefined,
        guestNotes: guestNotes.trim() || undefined,
        items: lines.map((line) => ({
          menuItemId: line.menuItem.id,
          quantity: line.quantity,
          selectedModifiers: line.selectedModifiers.map((mod) => ({
            modifierOptionId: mod.modifierOptionId,
            quantity: mod.quantity,
          })),
          specialInstructions: line.specialInstructions.trim() || undefined,
        })),
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'orders', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['waiter', 'floor', restaurantId] });
      toast.success(
        'Order Sent to Kitchen',
        res.order.tokenNumber
          ? `Token ${res.order.tokenNumber} · ${res.order.orderNumber} (${formatPaiseInr(res.order.totalPaise)})`
          : `${res.order.orderNumber} (${formatPaiseInr(res.order.totalPaise)})`,
      );
      setLines([]);
      setGuestName('');
      setGuestNotes('');
      setIdempotencyKey(generateIdempotencyKey());
      onOrderPlaced?.(res.order.orderNumber);
      onClose();
    },
    onError: (err) => {
      toast.error(
        'Could Not Place Order',
        err instanceof Error ? err.message : 'Please check table and menu availability.',
      );
    },
  });

  const filteredItems = useMemo(() => {
    const allItems = menuData?.items ?? [];
    const term = search.trim().toLowerCase();
    return allItems.filter((item) => {
      if (activeCategoryId !== 'all' && item.categoryId !== activeCategoryId) return false;
      if (dietaryFilter !== 'all' && item.dietaryType !== dietaryFilter) return false;
      if (
        term &&
        !item.name.toLowerCase().includes(term) &&
        !(item.description || '').toLowerCase().includes(term)
      ) {
        return false;
      }
      return true;
    });
  }, [menuData?.items, activeCategoryId, dietaryFilter, search]);

  const pricing = useMemo(() => {
    const lineTotals = lines.map(
      (line) =>
        computeOrderLineTotalPaise(
          line.menuItem.basePricePaise,
          line.selectedModifiers,
          line.quantity,
        ).lineTotalPaise,
    );
    return calculateOrderPricing(lineTotals, DEFAULT_GST_BPS, 0);
  }, [lines]);

  if (!open) return null;

  const rotateKeyAndSetLines = (updater: (prev: DraftCartLine[]) => DraftCartLine[]) => {
    setIdempotencyKey(generateIdempotencyKey());
    setLines(updater);
  };

  const handleTapItem = (item: MenuItemDTO) => {
    if (!item.isAvailable) return;
    if (item.modifierGroups.length > 0) {
      const defaults: Record<string, string[]> = {};
      for (const grp of item.modifierGroups) {
        const defaultOpts = grp.options
          .filter((o) => o.isDefault && o.isAvailable)
          .map((o) => o.id);
        if (defaultOpts.length > 0) {
          defaults[grp.id] = defaultOpts;
        } else if (grp.isRequired && grp.selectionType === 'single') {
          const firstAvail = grp.options.find((o) => o.isAvailable);
          if (firstAvail) defaults[grp.id] = [firstAvail.id];
        }
      }
      setSelectedOptionIds(defaults);
      setItemNote('');
      setCustomizingItem(item);
      return;
    }

    rotateKeyAndSetLines((prev) => {
      const idx = prev.findIndex(
        (l) =>
          l.menuItem.id === item.id && l.selectedModifiers.length === 0 && !l.specialInstructions,
      );
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx]!, quantity: next[idx]!.quantity + 1 };
        return next;
      }
      return [
        ...prev,
        {
          lineKey: `${item.id}:${Date.now()}`,
          menuItem: item,
          quantity: 1,
          selectedModifiers: [],
          specialInstructions: '',
        },
      ];
    });
  };

  const handleConfirmCustomizedItem = () => {
    if (!customizingItem) return;
    const mods: DraftModifier[] = [];
    for (const grp of customizingItem.modifierGroups) {
      const chosenIds = selectedOptionIds[grp.id] ?? [];
      if (grp.isRequired && chosenIds.length < Math.max(1, grp.minSelect)) {
        toast.warning('Required Choice', `Select an option for ${grp.name}`);
        return;
      }
      for (const optId of chosenIds) {
        const opt = grp.options.find((o) => o.id === optId);
        if (opt) {
          mods.push({
            modifierGroupId: grp.id,
            modifierOptionId: opt.id,
            groupName: grp.name,
            optionName: opt.name,
            priceDeltaPaise: opt.priceDeltaPaise,
            quantity: 1,
          });
        }
      }
    }

    const lineSig = mods
      .map((m) => m.modifierOptionId)
      .sort()
      .join(',');
    const noteClean = itemNote.trim();

    rotateKeyAndSetLines((prev) => [
      ...prev,
      {
        lineKey: `${customizingItem.id}:${lineSig}:${Date.now()}`,
        menuItem: customizingItem,
        quantity: 1,
        selectedModifiers: mods,
        specialInstructions: noteClean,
      },
    ]);
    setCustomizingItem(null);
  };

  const toggleModifierOption = (
    groupId: string,
    optionId: string,
    selectionType: 'single' | 'multiple',
    maxSelect: number,
  ) => {
    setSelectedOptionIds((prev) => {
      const current = prev[groupId] ?? [];
      if (selectionType === 'single') {
        return { ...prev, [groupId]: [optionId] };
      }
      if (current.includes(optionId)) {
        return { ...prev, [groupId]: current.filter((id) => id !== optionId) };
      }
      if (maxSelect > 0 && current.length >= maxSelect) {
        return prev;
      }
      return { ...prev, [groupId]: [...current, optionId] };
    });
  };

  const canSubmit =
    lines.length > 0 &&
    !placeOrderMutation.isPending &&
    (orderType === 'takeaway' || Boolean(selectedTableId));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/40 p-2 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Table-side POS Order Builder"
    >
      <div className="w-full max-w-6xl h-[92vh] bg-white rounded-2xl border border-stone-200 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-stone-200 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <HugeiconsIcon icon={ShoppingBag01Icon} size={20} strokeWidth={1.5} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-stone-900">Waiter POS Order Builder</h2>
              <p className="text-xs text-stone-500">
                Build a dine-in or takeaway KOT directly to the kitchen display
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close POS builder"
            className="p-2 rounded-lg text-stone-500 hover:bg-stone-100"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.5} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 flex flex-col lg:flex-row min-h-0">
          {/* Left: Menu Browser */}
          <div className="flex-1 flex flex-col min-h-0 border-b lg:border-b-0 lg:border-r border-stone-200">
            <div className="p-4 border-b border-stone-200 space-y-3 bg-stone-50/70">
              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400">
                    <HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={1.5} />
                  </span>
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search dishes..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-stone-200 bg-white text-sm"
                  />
                </div>
                <select
                  aria-label="Filter by dietary preference"
                  value={dietaryFilter}
                  onChange={(e) => setDietaryFilter(e.target.value as 'all' | DietaryType)}
                  className="px-3 py-2 rounded-xl border border-stone-200 bg-white text-xs font-medium text-stone-700"
                >
                  <option value="all">All Dietary</option>
                  <option value="veg">Veg</option>
                  <option value="non_veg">Non-Veg</option>
                  <option value="egg">Egg</option>
                  <option value="vegan">Vegan</option>
                </select>
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <button
                  type="button"
                  onClick={() => setActiveCategoryId('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                    activeCategoryId === 'all'
                      ? 'bg-stone-900 text-white'
                      : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-100'
                  }`}
                >
                  All Items
                </button>
                {(menuData?.categories ?? []).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveCategoryId(cat.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors ${
                      activeCategoryId === cat.id
                        ? 'bg-stone-900 text-white'
                        : 'bg-white border border-stone-200 text-stone-700 hover:bg-stone-100'
                    }`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {isMenuLoading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                  {[1, 2, 3, 4, 5, 6].map((n) => (
                    <div key={n} className="h-24 rounded-xl bg-stone-100 animate-pulse" />
                  ))}
                </div>
              ) : filteredItems.length === 0 ? (
                <p className="text-sm text-stone-500 text-center py-12">
                  No menu items match the selected filter.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                  {filteredItems.map((item) => {
                    const imgSrc = resolveMediaUrl(item.imageUrl);
                    const dietMeta = DIETARY_TYPE_METADATA[item.dietaryType];
                    return (
                      <button
                        key={item.id}
                        type="button"
                        disabled={!item.isAvailable}
                        onClick={() => handleTapItem(item)}
                        className={`text-left rounded-xl border p-3 flex gap-3 transition-colors ${
                          item.isAvailable
                            ? 'border-stone-200 bg-white hover:border-indigo-400 hover:bg-indigo-50/20'
                            : 'border-stone-200 bg-stone-100 opacity-60'
                        }`}
                      >
                        {imgSrc && (
                          <img
                            src={imgSrc}
                            alt={item.name}
                            className="w-14 h-14 rounded-lg object-cover shrink-0 border border-stone-100"
                          />
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium text-stone-500">
                              {dietMeta?.label || item.dietaryType}
                            </span>
                            {!item.isAvailable && (
                              <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-rose-100 text-rose-700">
                                86&apos;d
                              </span>
                            )}
                          </div>
                          <p className="text-sm font-semibold text-stone-900 truncate mt-0.5">
                            {item.name}
                          </p>
                          <div className="flex items-center justify-between mt-1">
                            <span className="text-xs font-semibold text-stone-800">
                              {formatPaiseInr(item.basePricePaise)}
                            </span>
                            {item.modifierGroups.length > 0 && (
                              <span className="text-[11px] text-indigo-600 font-medium">
                                Options
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right: Ticket & Table Target */}
          <div className="w-full lg:w-96 flex flex-col bg-stone-50/60 min-h-0">
            <div className="p-4 border-b border-stone-200 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setOrderType('dine_in')}
                  className={`py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    orderType === 'dine_in'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-stone-700 border-stone-200'
                  }`}
                >
                  Dine-In Table
                </button>
                <button
                  type="button"
                  onClick={() => setOrderType('takeaway')}
                  className={`py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    orderType === 'takeaway'
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-white text-stone-700 border-stone-200'
                  }`}
                >
                  Takeaway
                </button>
              </div>

              {orderType === 'dine_in' && (
                <select
                  aria-label="Target dining table"
                  value={selectedTableId}
                  onChange={(e) => setSelectedTableId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 bg-white text-xs font-medium text-stone-800"
                >
                  <option value="">Select Table...</option>
                  {tables.map((t) => (
                    <option key={t.id} value={t.id}>
                      Table {t.tableNumber} ({t.effectiveStatus})
                    </option>
                  ))}
                </select>
              )}

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="Guest name (opt)"
                  className="px-3 py-1.5 rounded-lg border border-stone-200 bg-white text-xs"
                />
                <input
                  type="text"
                  value={guestNotes}
                  onChange={(e) => setGuestNotes(e.target.value)}
                  placeholder="Kitchen note (opt)"
                  className="px-3 py-1.5 rounded-lg border border-stone-200 bg-white text-xs"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {lines.length === 0 ? (
                <p className="text-xs text-stone-500 text-center py-8">
                  Tap dishes on the left to add them to this KOT ticket.
                </p>
              ) : (
                lines.map((line) => {
                  const linePricing = computeOrderLineTotalPaise(
                    line.menuItem.basePricePaise,
                    line.selectedModifiers,
                    line.quantity,
                  );
                  return (
                    <div
                      key={line.lineKey}
                      className="rounded-xl bg-white border border-stone-200 p-3 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-stone-900 truncate">
                            {line.menuItem.name}
                          </p>
                          {line.selectedModifiers.length > 0 && (
                            <p className="text-[11px] text-stone-500 mt-0.5">
                              {line.selectedModifiers.map((m) => m.optionName).join(', ')}
                            </p>
                          )}
                          {line.specialInstructions && (
                            <p className="text-[11px] text-amber-700 mt-0.5">
                              Note: {line.specialInstructions}
                            </p>
                          )}
                        </div>
                        <span className="text-xs font-semibold text-stone-800 whitespace-nowrap">
                          {formatPaiseInr(linePricing.lineTotalPaise)}
                        </span>
                      </div>

                      <div className="flex items-center justify-between">
                        <div className="inline-flex items-center border border-stone-200 rounded-lg">
                          <button
                            type="button"
                            aria-label={`Decrease quantity of ${line.menuItem.name}`}
                            onClick={() =>
                              rotateKeyAndSetLines((prev) =>
                                line.quantity <= 1
                                  ? prev.filter((l) => l.lineKey !== line.lineKey)
                                  : prev.map((l) =>
                                      l.lineKey === line.lineKey
                                        ? { ...l, quantity: l.quantity - 1 }
                                        : l,
                                    ),
                              )
                            }
                            className="p-1.5 text-stone-600 hover:bg-stone-100"
                          >
                            <HugeiconsIcon icon={MinusSignIcon} size={13} strokeWidth={1.5} />
                          </button>
                          <span className="px-2.5 text-xs font-semibold text-stone-900">
                            {line.quantity}
                          </span>
                          <button
                            type="button"
                            aria-label={`Increase quantity of ${line.menuItem.name}`}
                            onClick={() =>
                              rotateKeyAndSetLines((prev) =>
                                prev.map((l) =>
                                  l.lineKey === line.lineKey
                                    ? { ...l, quantity: l.quantity + 1 }
                                    : l,
                                ),
                              )
                            }
                            className="p-1.5 text-stone-600 hover:bg-stone-100"
                          >
                            <HugeiconsIcon icon={Add01Icon} size={13} strokeWidth={1.5} />
                          </button>
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${line.menuItem.name}`}
                          onClick={() =>
                            rotateKeyAndSetLines((prev) =>
                              prev.filter((l) => l.lineKey !== line.lineKey),
                            )
                          }
                          className="p-1.5 text-stone-400 hover:text-rose-600"
                        >
                          <HugeiconsIcon icon={Delete02Icon} size={15} strokeWidth={1.5} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            <div className="p-4 border-t border-stone-200 bg-white space-y-3">
              <div className="space-y-1 text-xs">
                <div className="flex justify-between text-stone-600">
                  <span>Subtotal</span>
                  <span>{formatPaiseInr(pricing.subtotalPaise)}</span>
                </div>
                <div className="flex justify-between text-stone-600">
                  <span>Est. GST (5%)</span>
                  <span>{formatPaiseInr(pricing.taxPaise)}</span>
                </div>
                <div className="flex justify-between text-sm font-semibold text-stone-900 pt-1 border-t border-stone-100">
                  <span>Estimated Total</span>
                  <span>{formatPaiseInr(pricing.totalPaise)}</span>
                </div>
              </div>

              <button
                type="button"
                disabled={!canSubmit}
                onClick={() => placeOrderMutation.mutate()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-stone-900 text-white text-sm font-semibold hover:bg-stone-800 disabled:opacity-40 transition-colors"
              >
                <HugeiconsIcon icon={CheckmarkCircle02Icon} size={18} strokeWidth={1.5} />
                {placeOrderMutation.isPending ? 'Sending KOT...' : 'Place Order to Kitchen'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Inline Modifier Selector Overlay */}
      {customizingItem && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-stone-950/50 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-stone-200 p-5 space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-stone-900">{customizingItem.name}</h3>
                <p className="text-xs text-stone-500">
                  Base {formatPaiseInr(customizingItem.basePricePaise)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCustomizingItem(null)}
                className="p-1.5 rounded-lg text-stone-500 hover:bg-stone-100"
              >
                <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.5} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-4">
              {customizingItem.modifierGroups.map((grp) => {
                const chosen = selectedOptionIds[grp.id] ?? [];
                return (
                  <div key={grp.id} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold text-stone-900">{grp.name}</p>
                      <span className="text-[11px] text-stone-500">
                        {grp.isRequired ? 'Required' : 'Optional'} ·{' '}
                        {grp.selectionType === 'single' ? 'Choose 1' : `Up to ${grp.maxSelect}`}
                      </span>
                    </div>
                    <div className="space-y-1.5">
                      {grp.options.map((opt) => {
                        const checked = chosen.includes(opt.id);
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={!opt.isAvailable}
                            onClick={() =>
                              toggleModifierOption(grp.id, opt.id, grp.selectionType, grp.maxSelect)
                            }
                            className={`w-full px-3 py-2 rounded-xl border text-xs flex items-center justify-between transition-colors ${
                              checked
                                ? 'border-indigo-600 bg-indigo-50/50 text-indigo-900 font-semibold'
                                : 'border-stone-200 bg-white text-stone-700 hover:bg-stone-50'
                            } ${!opt.isAvailable ? 'opacity-40' : ''}`}
                          >
                            <span>{opt.name}</span>
                            <span>
                              {opt.priceDeltaPaise > 0
                                ? `+${formatPaiseInr(opt.priceDeltaPaise)}`
                                : 'Included'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-stone-700">Special Kitchen Note</label>
                <input
                  type="text"
                  value={itemNote}
                  onChange={(e) => setItemNote(e.target.value)}
                  placeholder="Extra spicy, less oil..."
                  className="w-full px-3 py-2 rounded-xl border border-stone-200 text-xs"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleConfirmCustomizedItem}
              className="w-full py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 transition-colors"
            >
              Add to KOT Ticket
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
