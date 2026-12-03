import React, { useEffect, useMemo, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Add01Icon, Cancel01Icon, Remove01Icon } from '@hugeicons/core-free-icons';
import {
  ORDER_BOUNDS,
  computeOrderLineTotalPaise,
  formatPaiseInr,
  type MenuItemDTO,
  type ModifierGroupDTO,
} from '@tiptable/shared';
import type { CartLineItem, CartModifierSelection } from '../context/CartContext.js';
import { resolveMediaUrl } from '../services/api.js';

interface ModifierSheetProps {
  item: MenuItemDTO | null;
  onClose: () => void;
  onConfirm: (payload: Omit<CartLineItem, 'lineKey'>) => void;
}

function getInitialSelection(item: MenuItemDTO): Record<string, string[]> {
  const map: Record<string, string[]> = {};
  for (const group of item.modifierGroups) {
    const availableOpts = group.options.filter((o) => o.isAvailable);
    const defaults = availableOpts.filter((o) => o.isDefault).map((o) => o.id);
    if (group.selectionType === 'single') {
      if (defaults.length > 0) {
        map[group.id] = [defaults[0]!];
      } else if ((group.isRequired || group.minSelect >= 1) && availableOpts.length > 0) {
        map[group.id] = [availableOpts[0]!.id];
      } else {
        map[group.id] = [];
      }
    } else {
      map[group.id] = defaults.slice(0, group.maxSelect);
    }
  }
  return map;
}

export const ModifierSheet: React.FC<ModifierSheetProps> = ({ item, onClose, onConfirm }) => {
  const [selectedByGroup, setSelectedByGroup] = useState<Record<string, string[]>>({});
  const [quantity, setQuantity] = useState(1);
  const [specialInstructions, setSpecialInstructions] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  useEffect(() => {
    if (item) {
      setSelectedByGroup(getInitialSelection(item));
      setQuantity(1);
      setSpecialInstructions('');
      setValidationError(null);
    }
  }, [item]);

  useEffect(() => {
    if (!item) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [item, onClose]);

  const selectedModifiers = useMemo<CartModifierSelection[]>(() => {
    if (!item) return [];
    const results: CartModifierSelection[] = [];
    for (const group of item.modifierGroups) {
      const selectedIds = new Set(selectedByGroup[group.id] ?? []);
      for (const opt of group.options) {
        if (selectedIds.has(opt.id) && opt.isAvailable) {
          results.push({
            modifierGroupId: group.id,
            modifierOptionId: opt.id,
            groupName: group.name,
            optionName: opt.name,
            priceDeltaPaise: opt.priceDeltaPaise,
            quantity: 1,
          });
        }
      }
    }
    return results;
  }, [item, selectedByGroup]);

  const totalPaise = useMemo(() => {
    if (!item) return 0;
    return computeOrderLineTotalPaise(item.basePricePaise, selectedModifiers, quantity)
      .lineTotalPaise;
  }, [item, selectedModifiers, quantity]);

  if (!item) {
    return null;
  }

  const toggleOption = (group: ModifierGroupDTO, optionId: string) => {
    setValidationError(null);
    setSelectedByGroup((prev) => {
      const current = prev[group.id] ?? [];
      if (group.selectionType === 'single') {
        const isSelected = current.includes(optionId);
        const minReq = group.isRequired ? Math.max(1, group.minSelect) : group.minSelect;
        if (isSelected && minReq === 0) {
          return { ...prev, [group.id]: [] };
        }
        return { ...prev, [group.id]: [optionId] };
      }

      if (current.includes(optionId)) {
        return { ...prev, [group.id]: current.filter((id) => id !== optionId) };
      }

      if (current.length >= group.maxSelect) {
        setValidationError(`Choose at most ${group.maxSelect} option(s) for ${group.name}.`);
        return prev;
      }

      return { ...prev, [group.id]: [...current, optionId] };
    });
  };

  const handleConfirm = () => {
    for (const group of item.modifierGroups) {
      const chosen = selectedByGroup[group.id] ?? [];
      const minRequired = group.isRequired ? Math.max(1, group.minSelect) : group.minSelect;
      if (chosen.length < minRequired) {
        setValidationError(`Please choose at least ${minRequired} option(s) in "${group.name}".`);
        return;
      }
      if (chosen.length > group.maxSelect) {
        setValidationError(`"${group.name}" allows at most ${group.maxSelect} selection(s).`);
        return;
      }
    }

    onConfirm({
      menuItemId: item.id,
      name: item.name,
      dietaryType: item.dietaryType,
      imageUrl: item.imageUrl,
      unitBasePricePaise: item.basePricePaise,
      quantity,
      selectedModifiers,
      specialInstructions: specialInstructions.trim() ? specialInstructions.trim() : null,
    });
  };

  const resolvedImg = resolveMediaUrl(item.imageUrl);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-stone-900/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modifier-sheet-title"
    >
      <div className="w-full max-w-[420px] max-h-[88dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#FAFAF9] border border-stone-200 shadow-xl overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 bg-white border-b border-stone-200/70 flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0">
            {resolvedImg && (
              <img
                src={resolvedImg}
                alt={item.name}
                className="w-14 h-14 rounded-xl object-cover border border-stone-200/70 shrink-0"
              />
            )}
            <div className="min-w-0">
              <h2
                id="modifier-sheet-title"
                className="font-serif text-lg font-medium text-stone-900 leading-snug"
              >
                {item.name}
              </h2>
              <p className="text-xs text-stone-500 font-sans mt-0.5">
                Base {formatPaiseInr(item.basePricePaise)}
              </p>
              {item.description && (
                <p className="text-xs text-stone-500 mt-1 line-clamp-2">{item.description}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close customization sheet"
            className="w-8 h-8 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center shrink-0 cursor-pointer"
          >
            <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Scrollable Modifier Groups & Instructions */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {item.modifierGroups.map((group) => {
            const minReq = group.isRequired ? Math.max(1, group.minSelect) : group.minSelect;
            const chosenIds = new Set(selectedByGroup[group.id] ?? []);
            return (
              <section
                key={group.id}
                className="rounded-2xl bg-white border border-stone-200/80 p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold text-stone-900">{group.name}</h3>
                    <p className="text-[11px] text-stone-500">
                      {group.selectionType === 'single'
                        ? minReq > 0
                          ? 'Required • Pick 1'
                          : 'Optional • Pick 1'
                        : minReq > 0
                          ? `Select ${minReq} to ${group.maxSelect}`
                          : `Optional • Up to ${group.maxSelect}`}
                    </p>
                  </div>
                  {minReq > 0 && (
                    <span className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-[#FFE862]/40 text-stone-900">
                      Required
                    </span>
                  )}
                </div>

                <div className="space-y-1.5">
                  {group.options.map((option) => {
                    const selected = chosenIds.has(option.id);
                    const disabled = !option.isAvailable;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => toggleOption(group, option.id)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border text-left transition-all ${
                          disabled
                            ? 'bg-stone-50 border-stone-200/60 opacity-50 cursor-not-allowed'
                            : selected
                              ? 'bg-[#FFE862]/20 border-stone-900 cursor-pointer'
                              : 'bg-[#FAFAF9] border-stone-200/80 hover:border-stone-300 cursor-pointer'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-4 h-4 flex items-center justify-center border shrink-0 ${
                              group.selectionType === 'single' ? 'rounded-full' : 'rounded-md'
                            } ${
                              selected
                                ? 'border-stone-900 bg-stone-900'
                                : 'border-stone-400 bg-white'
                            }`}
                          >
                            {selected && <span className="w-1.5 h-1.5 rounded-full bg-[#FFE862]" />}
                          </span>
                          <span className="text-xs font-medium text-stone-900 truncate">
                            {option.name}
                          </span>
                        </div>
                        <span className="text-xs font-medium text-stone-700 shrink-0">
                          {disabled
                            ? 'Unavailable'
                            : option.priceDeltaPaise > 0
                              ? `+${formatPaiseInr(option.priceDeltaPaise)}`
                              : option.priceDeltaPaise < 0
                                ? `-${formatPaiseInr(Math.abs(option.priceDeltaPaise))}`
                                : 'Included'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}

          <div>
            <label
              htmlFor="dish-special-instructions"
              className="block text-[11px] font-medium text-stone-600 mb-1"
            >
              Special cooking instructions (optional)
            </label>
            <input
              id="dish-special-instructions"
              type="text"
              maxLength={300}
              value={specialInstructions}
              onChange={(e) => setSpecialInstructions(e.target.value)}
              placeholder="e.g. Less spicy, no onion/garlic, sauce on side..."
              className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-stone-200 text-xs text-stone-900 placeholder:text-stone-400 focus:border-stone-900"
            />
          </div>

          {validationError && (
            <p role="alert" className="text-xs text-rose-600 font-medium">
              {validationError}
            </p>
          )}
        </div>

        {/* Footer CTA */}
        <div className="p-4 sm:p-5 bg-white border-t border-stone-200/70 flex items-center gap-3 shrink-0">
          <div className="inline-flex items-center rounded-xl border border-stone-200 bg-[#FAFAF9]">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              aria-label="Decrease quantity"
              className="p-2.5 text-stone-700 hover:text-stone-900 cursor-pointer"
            >
              <HugeiconsIcon icon={Remove01Icon} className="w-4 h-4" strokeWidth={1.5} />
            </button>
            <span className="px-2 text-xs font-semibold text-stone-900 min-w-[24px] text-center">
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.min(ORDER_BOUNDS.MAX_ITEM_QUANTITY, q + 1))}
              aria-label="Increase quantity"
              className="p-2.5 text-stone-700 hover:text-stone-900 cursor-pointer"
            >
              <HugeiconsIcon icon={Add01Icon} className="w-4 h-4" strokeWidth={1.5} />
            </button>
          </div>

          <button
            type="button"
            onClick={handleConfirm}
            className="flex-1 py-3 px-4 rounded-xl bg-stone-900 hover:bg-stone-800 active:scale-[0.99] text-white text-xs font-semibold tracking-wide cursor-pointer transition-all"
          >
            Add to Cart • {formatPaiseInr(totalPaise)}
          </button>
        </div>
      </div>
    </div>
  );
};
