import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon, Search01Icon, UnavailableIcon } from '@hugeicons/core-free-icons';
import { formatPaiseInr, type MenuItemDTO } from '@tiptable/shared';
import { useToast } from '@tiptable/ui';
import { useAuth } from '../context/AuthContext.js';
import { api } from '../services/api.js';

interface QuickStockDrawerProps {
  open: boolean;
  onClose: () => void;
}

export const QuickStockDrawer: React.FC<QuickStockDrawerProps> = ({ open, onClose }) => {
  const { restaurant } = useAuth();
  const restaurantId = restaurant?.id || '';
  const queryClient = useQueryClient();
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'unavailable'>('all');
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['kitchen', 'menu', restaurantId],
    queryFn: () => api.getKdsMenu(restaurantId),
    enabled: Boolean(restaurantId),
    staleTime: 15_000,
  });

  const toggleMutation = useMutation({
    mutationFn: ({ itemId, isAvailable }: { itemId: string; isAvailable: boolean }) =>
      api.toggleMenuAvailability(restaurantId, itemId, isAvailable),
    onMutate: ({ itemId }) => setBusyItemId(itemId),
    onSettled: () => setBusyItemId(null),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['kitchen', 'menu', restaurantId] });
      toast.info(
        res.item.isAvailable ? 'Item Back in Stock' : "Item 86'd (Marked Sold Out)",
        res.item.name,
      );
    },
    onError: (err) => {
      toast.error(
        '86 Update Failed',
        err instanceof Error ? err.message : 'Could not toggle dish availability',
      );
    },
  });

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of data?.categories ?? []) {
      map.set(c.id, c.name);
    }
    return map;
  }, [data?.categories]);

  const filteredItems: MenuItemDTO[] = useMemo(() => {
    const list = data?.items ?? [];
    const term = search.trim().toLowerCase();
    return list.filter((item) => {
      if (filterMode === 'unavailable' && item.isAvailable) return false;
      if (term && !item.name.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [data?.items, search, filterMode]);

  if (!open) return null;

  const outCount = (data?.items ?? []).filter((i) => !i.isAvailable).length;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Quick 86 Stock Controls"
    >
      <div className="w-full max-w-md bg-slate-900 border-l border-slate-800 h-full flex flex-col text-slate-100">
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center">
              <HugeiconsIcon icon={UnavailableIcon} size={20} strokeWidth={1.5} />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">Quick 86 / Stock-Out</h2>
              <p className="text-xs text-slate-400">
                {outCount} item{outCount === 1 ? '' : 's'} currently 86&apos;d across Waiter & Diner
                menus
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Quick 86 Drawer"
            className="p-2 rounded-lg text-slate-400 hover:bg-slate-800 hover:text-white"
          >
            <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={1.5} />
          </button>
        </div>

        <div className="p-4 border-b border-slate-800 space-y-2.5">
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400">
              <HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={1.5} />
            </span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search dishes to 86 or restore..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-700 bg-slate-950 text-sm text-white placeholder:text-slate-500"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setFilterMode('all')}
              className={`py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                filterMode === 'all'
                  ? 'bg-slate-100 text-slate-950 border-slate-100'
                  : 'border-slate-700 text-slate-300 hover:bg-slate-800'
              }`}
            >
              All Dishes ({data?.items.length ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setFilterMode('unavailable')}
              className={`py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                filterMode === 'unavailable'
                  ? 'bg-rose-500 text-white border-rose-500'
                  : 'border-slate-700 text-slate-300 hover:bg-slate-800'
              }`}
            >
              86&apos;d Only ({outCount})
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {isLoading ? (
            <div className="space-y-2.5">
              <div className="h-16 rounded-xl bg-slate-800 animate-pulse" />
              <div className="h-16 rounded-xl bg-slate-800 animate-pulse" />
            </div>
          ) : filteredItems.length === 0 ? (
            <p className="text-center text-sm text-slate-500 py-10">No dishes match this filter.</p>
          ) : (
            filteredItems.map((item) => {
              const isBusy = busyItemId === item.id;
              return (
                <div
                  key={item.id}
                  className={`rounded-xl border p-3.5 flex items-center justify-between gap-3 ${
                    item.isAvailable
                      ? 'border-slate-800 bg-slate-950/70'
                      : 'border-rose-500/40 bg-rose-950/20'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{item.name}</p>
                    <p className="text-xs text-slate-400">
                      {categoryNameById.get(item.categoryId) || 'Menu'} ·{' '}
                      {formatPaiseInr(item.basePricePaise)}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      toggleMutation.mutate({
                        itemId: item.id,
                        isAvailable: !item.isAvailable,
                      })
                    }
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold shrink-0 transition-colors ${
                      item.isAvailable
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-rose-500/25 hover:text-rose-200 hover:border-rose-500/50'
                        : 'bg-rose-600 text-white hover:bg-emerald-600'
                    }`}
                  >
                    {isBusy ? 'Saving...' : item.isAvailable ? 'In Stock (86)' : "86'd · Restore"}
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
