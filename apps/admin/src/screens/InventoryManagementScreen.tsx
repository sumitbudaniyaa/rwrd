import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Add01Icon,
  Alert01Icon,
  Delete01Icon,
  Edit01Icon,
  LockIcon,
  PackageAdd01Icon,
  Search01Icon,
} from '@hugeicons/core-free-icons';
import {
  INVENTORY_ADJUSTMENT_REASONS,
  INVENTORY_UNITS,
  formatPaiseInr,
  paiseToRupees,
  rupeesToPaise,
  type AdjustInventoryStockInput,
  type CreateInventoryItemInput,
  type InventoryAdjustmentReason,
  type InventoryItemDTO,
  type InventoryUnit,
  type UpdateInventoryItemInput,
} from '@tiptable/shared';
import { Badge, SlideUp, useToast } from '@tiptable/ui';
import { MotionButton } from '../components/motion/button.js';
import { useAuth } from '../context/AuthContext.js';
import { ApiError, api } from '../services/api.js';

type StockFilter = 'all' | 'low' | 'out' | 'inactive';

export const InventoryManagementScreen: React.FC = () => {
  const { user, restaurant } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const restaurantId = user?.restaurantId || restaurant?.id || '';

  const activeModules = restaurant?.enabledModules ?? user?.enabledModules;
  const hasExplicitModules = Array.isArray(activeModules);
  const orderingAllowed = !hasExplicitModules || activeModules.includes('ordering');

  const [searchQuery, setSearchQuery] = useState('');
  const [stockFilter, setStockFilter] = useState<StockFilter>('all');

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItemDTO | null>(null);
  const [adjustingItem, setAdjustingItem] = useState<InventoryItemDTO | null>(null);
  const [deletingItem, setDeletingItem] = useState<InventoryItemDTO | null>(null);

  // Add / Edit form states
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [unit, setUnit] = useState<InventoryUnit>('kg');
  const [currentStock, setCurrentStock] = useState('0');
  const [lowStockThreshold, setLowStockThreshold] = useState('5');
  const [costPerUnitRupees, setCostPerUnitRupees] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  // Stock adjustment states
  const [adjustDirection, setAdjustDirection] = useState<'add' | 'subtract'>('add');
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustReason, setAdjustReason] = useState<InventoryAdjustmentReason>('restock');
  const [adjustNote, setAdjustNote] = useState('');
  const [adjustError, setAdjustError] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['admin-inventory', restaurantId],
    queryFn: () => (restaurantId ? api.getInventory(restaurantId) : Promise.reject()),
    enabled: Boolean(restaurantId) && orderingAllowed,
  });

  const items = data?.items ?? [];
  const summary = data?.summary ?? {
    totalItems: items.length,
    lowStockCount: items.filter((i) => i.isLowStock).length,
    outOfStockCount: items.filter((i) => i.isActive && i.currentStock <= 0).length,
  };

  const filteredItems = items.filter((item) => {
    const q = searchQuery.toLowerCase().trim();
    if (
      q &&
      !item.name.toLowerCase().includes(q) &&
      !(item.sku && item.sku.toLowerCase().includes(q))
    ) {
      return false;
    }
    if (stockFilter === 'low') return item.isLowStock;
    if (stockFilter === 'out') return item.isActive && item.currentStock <= 0;
    if (stockFilter === 'inactive') return !item.isActive;
    return true;
  });

  const closeItemModal = () => {
    setIsAddModalOpen(false);
    setEditingItem(null);
    setFormError(null);
  };

  const openAddModal = () => {
    setName('');
    setSku('');
    setUnit('kg');
    setCurrentStock('0');
    setLowStockThreshold('5');
    setCostPerUnitRupees('');
    setIsActive(true);
    setFormError(null);
    setEditingItem(null);
    setIsAddModalOpen(true);
  };

  const openEditModal = (item: InventoryItemDTO) => {
    setName(item.name);
    setSku(item.sku ?? '');
    setUnit(item.unit);
    setCurrentStock(String(item.currentStock));
    setLowStockThreshold(String(item.lowStockThreshold));
    setCostPerUnitRupees(
      item.costPerUnitPaise !== null ? String(paiseToRupees(item.costPerUnitPaise)) : '',
    );
    setIsActive(item.isActive);
    setFormError(null);
    setIsAddModalOpen(false);
    setEditingItem(item);
  };

  const openAdjustModal = (item: InventoryItemDTO) => {
    setAdjustDirection('add');
    setAdjustQty('');
    setAdjustReason('restock');
    setAdjustNote('');
    setAdjustError(null);
    setAdjustingItem(item);
  };

  const createMutation = useMutation({
    mutationFn: (payload: CreateInventoryItemInput) =>
      api.createInventoryItem(restaurantId, payload),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-inventory', restaurantId] });
      toast.success('Ingredient Added', `${res.item.name} added to inventory.`);
      closeItemModal();
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError ? err.problem.detail || err.problem.title : 'Failed to save item.';
      setFormError(msg);
      toast.error('Create Failed', msg);
    },
  });

  const updateMutation = useMutation({
    mutationFn: (vars: { inventoryId: string; payload: UpdateInventoryItemInput }) =>
      api.updateInventoryItem(restaurantId, vars.inventoryId, vars.payload),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-inventory', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['admin-menu-catalog', restaurantId] });
      toast.success('Ingredient Updated', `${res.item.name} settings saved.`);
      closeItemModal();
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError
          ? err.problem.detail || err.problem.title
          : 'Failed to update item.';
      setFormError(msg);
      toast.error('Update Failed', msg);
    },
  });

  const adjustMutation = useMutation({
    mutationFn: (vars: { inventoryId: string; payload: AdjustInventoryStockInput }) =>
      api.adjustInventoryStock(restaurantId, vars.inventoryId, vars.payload),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['admin-inventory', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['admin-menu-catalog', restaurantId] });
      toast.success(
        'Stock Adjusted',
        `${res.item.name}: now ${res.item.currentStock} ${res.item.unit}.`,
      );
      setAdjustingItem(null);
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError ? err.problem.detail || err.problem.title : 'Adjustment failed.';
      setAdjustError(msg);
      toast.error('Adjustment Failed', msg);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (inventoryId: string) => api.deleteInventoryItem(restaurantId, inventoryId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin-inventory', restaurantId] });
      void queryClient.invalidateQueries({ queryKey: ['admin-menu-catalog', restaurantId] });
      toast.success('Ingredient Removed', 'Inventory item archived and unlinked from recipes.');
      setDeletingItem(null);
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError ? err.problem.detail || err.problem.title : 'Delete failed.';
      toast.error('Delete Failed', msg);
    },
  });

  const handleItemSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!name.trim()) {
      setFormError('Ingredient name is required.');
      return;
    }

    const stockNum = Number(currentStock);
    const thresholdNum = Number(lowStockThreshold);
    if (!Number.isFinite(stockNum) || stockNum < 0) {
      setFormError('Current stock must be 0 or greater.');
      return;
    }
    if (!Number.isFinite(thresholdNum) || thresholdNum < 0) {
      setFormError('Low stock threshold must be 0 or greater.');
      return;
    }

    const costTrimmed = costPerUnitRupees.trim();
    let costPerUnitPaise: number | null = null;
    if (costTrimmed !== '') {
      const costNum = Number(costTrimmed);
      if (!Number.isFinite(costNum) || costNum < 0) {
        setFormError('Cost per unit must be a non-negative INR value.');
        return;
      }
      costPerUnitPaise = rupeesToPaise(costNum);
    }

    const payload: CreateInventoryItemInput = {
      name: name.trim(),
      sku: sku.trim() ? sku.trim() : null,
      unit,
      currentStock: stockNum,
      lowStockThreshold: thresholdNum,
      costPerUnitPaise,
      isActive,
    };

    if (editingItem) {
      updateMutation.mutate({ inventoryId: editingItem.id, payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const handleAdjustSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingItem) return;
    setAdjustError(null);

    const qty = Number(adjustQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setAdjustError('Enter a positive quantity.');
      return;
    }

    const delta = adjustDirection === 'add' ? qty : -qty;
    adjustMutation.mutate({
      inventoryId: adjustingItem.id,
      payload: {
        delta,
        reason: adjustReason,
        ...(adjustNote.trim() ? { note: adjustNote.trim() } : {}),
      },
    });
  };

  if (!orderingAllowed) {
    return (
      <SlideUp className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 p-8 text-center space-y-3 shadow-xs">
        <div className="w-11 h-11 rounded-2xl bg-stone-100 dark:bg-stone-800 flex items-center justify-center mx-auto text-stone-500 dark:text-stone-300">
          <HugeiconsIcon icon={LockIcon} className="w-5 h-5" strokeWidth={1.5} />
        </div>
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
          Complete Ordering Suite Required
        </h2>
        <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto leading-relaxed">
          Ingredient Inventory &amp; Recipe tracking is part of the Complete Ordering Suite module.
          Enable the Ordering module in Settings or plan renewal to unlock stock management.
        </p>
      </SlideUp>
    );
  }

  return (
    <div className="space-y-6">
      <SlideUp className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
            Inventory &amp; Stock Ledger
          </h1>
          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
            Track raw ingredients, unit costs, low-stock thresholds, and recipe deductions across
            dishes.
          </p>
        </div>

        <MotionButton variant="primary" size="sm" onClick={openAddModal}>
          <HugeiconsIcon icon={Add01Icon} className="w-4 h-4" strokeWidth={1.75} />
          <span>Add Ingredient</span>
        </MotionButton>
      </SlideUp>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400 uppercase tracking-wider">
            Tracked Ingredients
          </p>
          <p className="text-2xl font-semibold text-stone-900 dark:text-stone-100 mt-1 tabular-nums">
            {summary.totalItems}
          </p>
        </div>
        <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400 uppercase tracking-wider">
            Low Stock Alerts
          </p>
          <p className="text-2xl font-semibold text-amber-600 dark:text-amber-400 mt-1 tabular-nums">
            {summary.lowStockCount}
          </p>
        </div>
        <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 p-4 shadow-2xs">
          <p className="text-[11px] font-medium text-stone-500 dark:text-stone-400 uppercase tracking-wider">
            Out of Stock
          </p>
          <p className="text-2xl font-semibold text-rose-600 dark:text-rose-400 mt-1 tabular-nums">
            {summary.outOfStockCount}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'low', label: 'Low Stock' },
              { id: 'out', label: 'Out of Stock' },
              { id: 'inactive', label: 'Inactive' },
            ] as const
          ).map((tab) => {
            const active = stockFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStockFilter(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200 dark:bg-stone-800 dark:text-stone-300 dark:hover:bg-stone-700'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <HugeiconsIcon
            icon={Search01Icon}
            className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            strokeWidth={1.5}
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search ingredient or SKU..."
            className="w-full pl-9 pr-3 py-2 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-stone-800 text-xs text-stone-900 dark:text-stone-100 placeholder:text-stone-400 focus:outline-none focus:border-stone-400 dark:focus:border-stone-600"
          />
        </div>
      </div>

      {/* Ledger Table */}
      <div className="bg-white dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-xs overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-xs text-stone-400 dark:text-stone-500">
            Loading inventory ledger...
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <div className="w-10 h-10 rounded-full bg-stone-100 dark:bg-stone-800 flex items-center justify-center mx-auto text-stone-500 dark:text-stone-400">
              <HugeiconsIcon icon={PackageAdd01Icon} className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <p className="text-sm font-medium text-stone-900 dark:text-stone-100">
              {items.length === 0 ? 'No inventory ingredients yet' : 'No matching ingredients'}
            </p>
            <p className="text-xs text-stone-500 dark:text-stone-400">
              {items.length === 0
                ? 'Add kitchen ingredients to track low-stock thresholds and link recipes to dishes.'
                : 'Try adjusting your search or stock status filter.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-stone-100 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-800/40 text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider">
                  <th className="py-3 px-4">Ingredient</th>
                  <th className="py-3 px-4">Stock Level</th>
                  <th className="py-3 px-4">Alert At</th>
                  <th className="py-3 px-4">Cost / Unit</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100 dark:divide-stone-800 text-xs">
                {filteredItems.map((item) => {
                  const isOut = item.isActive && item.currentStock <= 0;
                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-stone-50/60 dark:hover:bg-stone-800/30 transition-colors"
                    >
                      <td className="py-3 px-4">
                        <div className="font-medium text-stone-900 dark:text-stone-100">
                          {item.name}
                        </div>
                        {item.sku && (
                          <div className="text-[11px] font-mono text-stone-400 dark:text-stone-500">
                            {item.sku}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-stone-800 dark:text-stone-200 font-medium">
                        {item.currentStock} {item.unit}
                      </td>
                      <td className="py-3 px-4 font-mono tabular-nums text-stone-500 dark:text-stone-400">
                        {item.lowStockThreshold} {item.unit}
                      </td>
                      <td className="py-3 px-4 text-stone-600 dark:text-stone-300 tabular-nums">
                        {item.costPerUnitPaise !== null
                          ? `${formatPaiseInr(item.costPerUnitPaise)}/${item.unit}`
                          : '—'}
                      </td>
                      <td className="py-3 px-4">
                        {!item.isActive ? (
                          <Badge variant="neutral">Inactive</Badge>
                        ) : isOut ? (
                          <Badge variant="danger">Out of Stock</Badge>
                        ) : item.isLowStock ? (
                          <Badge variant="warning">Low Stock</Badge>
                        ) : (
                          <Badge variant="success">Healthy</Badge>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <MotionButton
                            variant="secondary"
                            size="sm"
                            onClick={() => openAdjustModal(item)}
                          >
                            Adjust
                          </MotionButton>
                          <button
                            type="button"
                            onClick={() => openEditModal(item)}
                            aria-label={`Edit ${item.name}`}
                            className="p-1.5 rounded-lg text-stone-500 hover:text-stone-900 hover:bg-stone-100 dark:text-stone-400 dark:hover:text-stone-100 dark:hover:bg-stone-800 transition-colors cursor-pointer"
                          >
                            <HugeiconsIcon
                              icon={Edit01Icon}
                              className="w-4 h-4"
                              strokeWidth={1.5}
                            />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeletingItem(item)}
                            aria-label={`Delete ${item.name}`}
                            className="p-1.5 rounded-lg text-stone-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors cursor-pointer"
                          >
                            <HugeiconsIcon
                              icon={Delete01Icon}
                              className="w-4 h-4"
                              strokeWidth={1.5}
                            />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Ingredient Modal */}
      {(isAddModalOpen || editingItem) &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/50 dark:bg-black/75 backdrop-blur-sm">
            <div className="w-full max-w-md bg-white/95 dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xl p-6 space-y-4">
              <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                {editingItem ? `Edit ${editingItem.name}` : 'Add Ingredient'}
              </h3>

              {formError && (
                <div className="flex items-start gap-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                  <HugeiconsIcon icon={Alert01Icon} className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{formError}</span>
                </div>
              )}

              <form onSubmit={handleItemSubmit} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Ingredient Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Malai Paneer"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      SKU (optional)
                    </label>
                    <input
                      type="text"
                      value={sku}
                      onChange={(e) => setSku(e.target.value)}
                      placeholder="ING-001"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs font-mono text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Unit *
                    </label>
                    <select
                      value={unit}
                      onChange={(e) => setUnit(e.target.value as InventoryUnit)}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                    >
                      {INVENTORY_UNITS.map((u) => (
                        <option key={u} value={u}>
                          {u}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Current Stock
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      required
                      value={currentStock}
                      onChange={(e) => setCurrentStock(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Low Alert At
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min="0"
                      required
                      value={lowStockThreshold}
                      onChange={(e) => setLowStockThreshold(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Cost / {unit} (₹)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={costPerUnitRupees}
                      onChange={(e) => setCostPerUnitRupees(e.target.value)}
                      placeholder="320"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-stone-700 dark:text-stone-300 pt-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="rounded border-stone-300"
                  />
                  <span>Active ingredient for recipe tracking</span>
                </label>

                <div className="pt-3 flex items-center justify-end gap-2 border-t border-stone-100 dark:border-stone-800">
                  <MotionButton variant="ghost" size="sm" onClick={closeItemModal}>
                    Cancel
                  </MotionButton>
                  <MotionButton
                    type="submit"
                    variant="primary"
                    size="sm"
                    isLoading={createMutation.isPending || updateMutation.isPending}
                  >
                    {editingItem ? 'Save Changes' : 'Add Ingredient'}
                  </MotionButton>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* Adjust Stock Modal */}
      {adjustingItem &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/50 dark:bg-black/75 backdrop-blur-sm">
            <div className="w-full max-w-md bg-white/95 dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xl p-6 space-y-4">
              <div>
                <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                  Adjust Stock · {adjustingItem.name}
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                  Current stock:{' '}
                  <strong className="font-mono text-stone-800 dark:text-stone-200">
                    {adjustingItem.currentStock} {adjustingItem.unit}
                  </strong>
                </p>
              </div>

              {adjustError && (
                <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                  {adjustError}
                </div>
              )}

              <form onSubmit={handleAdjustSubmit} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAdjustDirection('add');
                      setAdjustReason('restock');
                    }}
                    className={`py-2 px-3 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                      adjustDirection === 'add'
                        ? 'bg-emerald-50 border-emerald-300 text-emerald-800 dark:bg-emerald-950/40 dark:border-emerald-800 dark:text-emerald-300'
                        : 'border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300'
                    }`}
                  >
                    + Add Stock
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAdjustDirection('subtract');
                      setAdjustReason('waste');
                    }}
                    className={`py-2 px-3 rounded-xl border text-xs font-medium transition-colors cursor-pointer ${
                      adjustDirection === 'subtract'
                        ? 'bg-rose-50 border-rose-300 text-rose-800 dark:bg-rose-950/40 dark:border-rose-800 dark:text-rose-300'
                        : 'border-stone-200 dark:border-stone-700 text-stone-600 dark:text-stone-300'
                    }`}
                  >
                    - Deduct Stock
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Quantity ({adjustingItem.unit}) *
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      min="0.001"
                      required
                      value={adjustQty}
                      onChange={(e) => setAdjustQty(e.target.value)}
                      placeholder="5"
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                      Reason
                    </label>
                    <select
                      value={adjustReason}
                      onChange={(e) => setAdjustReason(e.target.value as InventoryAdjustmentReason)}
                      className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                    >
                      {INVENTORY_ADJUSTMENT_REASONS.map((r) => (
                        <option key={r} value={r}>
                          {r.charAt(0).toUpperCase() + r.slice(1)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-1">
                    Note (optional)
                  </label>
                  <input
                    type="text"
                    value={adjustNote}
                    onChange={(e) => setAdjustNote(e.target.value)}
                    placeholder="e.g. Morning supplier invoice #118"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-stone-800 border border-stone-200 dark:border-stone-700 text-xs text-stone-900 dark:text-stone-100 focus:outline-none focus:border-stone-400"
                  />
                </div>

                <div className="pt-3 flex items-center justify-end gap-2 border-t border-stone-100 dark:border-stone-800">
                  <MotionButton variant="ghost" size="sm" onClick={() => setAdjustingItem(null)}>
                    Cancel
                  </MotionButton>
                  <MotionButton
                    type="submit"
                    variant="primary"
                    size="sm"
                    isLoading={adjustMutation.isPending}
                  >
                    Apply Adjustment
                  </MotionButton>
                </div>
              </form>
            </div>
          </div>,
          document.body,
        )}

      {/* Delete Confirmation Modal */}
      {deletingItem &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/50 dark:bg-black/75 backdrop-blur-sm">
            <div className="w-full max-w-sm bg-white/95 dark:bg-stone-900 rounded-2xl border border-stone-200/80 dark:border-stone-800 shadow-2xl p-6 space-y-4">
              <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                Remove {deletingItem.name}?
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed">
                This soft-deletes the ingredient from inventory and removes it from linked dish
                recipes.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2">
                <MotionButton variant="ghost" size="sm" onClick={() => setDeletingItem(null)}>
                  Cancel
                </MotionButton>
                <MotionButton
                  variant="danger"
                  size="sm"
                  isLoading={deleteMutation.isPending}
                  onClick={() => deleteMutation.mutate(deletingItem.id)}
                >
                  Remove Ingredient
                </MotionButton>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
