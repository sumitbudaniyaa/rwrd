import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  ORDER_BOUNDS,
  calculateOrderPricing,
  computeOrderLineTotalPaise,
  type DietaryType,
  type OrderItemInput,
  type OrderPricingBreakdown,
} from '@tiptable/shared';

export interface CartModifierSelection {
  modifierGroupId: string;
  modifierOptionId: string;
  groupName: string;
  optionName: string;
  priceDeltaPaise: number;
  quantity: number;
}

export interface CartLineItem {
  lineKey: string;
  menuItemId: string;
  name: string;
  dietaryType: DietaryType;
  imageUrl: string | null;
  unitBasePricePaise: number;
  quantity: number;
  selectedModifiers: CartModifierSelection[];
  specialInstructions: string | null;
}

interface PersistedCartState {
  items: CartLineItem[];
  idempotencyKey: string;
}

interface CartContextValue {
  items: CartLineItem[];
  totalCount: number;
  pricingPreview: OrderPricingBreakdown;
  idempotencyKey: string;
  addItem: (item: Omit<CartLineItem, 'lineKey'>) => void;
  updateLineQuantity: (lineKey: string, delta: number) => void;
  removeLine: (lineKey: string) => void;
  clearCart: () => void;
  getMenuItemQuantity: (menuItemId: string) => number;
  toOrderItemsInput: () => OrderItemInput[];
}

const CartContext = createContext<CartContextValue | null>(null);

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `glup-ord-${crypto.randomUUID()}`;
  }
  return `glup-ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function buildLineKey(
  menuItemId: string,
  modifiers: readonly CartModifierSelection[],
  specialInstructions: string | null,
): string {
  const modPart = [...modifiers]
    .sort((a, b) => a.modifierOptionId.localeCompare(b.modifierOptionId))
    .map((m) => `${m.modifierOptionId}:${m.quantity}`)
    .join('|');
  const notePart = (specialInstructions ?? '').trim().toLowerCase();
  return `${menuItemId}::${modPart}::${notePart}`;
}

function getStorageKey(token: string): string {
  return `glup_cart_${token || 'default'}`;
}

function readPersistedCart(token: string): PersistedCartState {
  if (!token || typeof sessionStorage === 'undefined') {
    return { items: [], idempotencyKey: generateIdempotencyKey() };
  }
  try {
    const raw = sessionStorage.getItem(getStorageKey(token));
    if (!raw) {
      return { items: [], idempotencyKey: generateIdempotencyKey() };
    }
    const parsed = JSON.parse(raw) as Partial<PersistedCartState>;
    const validItems = Array.isArray(parsed.items) ? parsed.items : [];
    const validKey =
      typeof parsed.idempotencyKey === 'string' && parsed.idempotencyKey.length >= 8
        ? parsed.idempotencyKey
        : generateIdempotencyKey();
    return { items: validItems, idempotencyKey: validKey };
  } catch {
    return { items: [], idempotencyKey: generateIdempotencyKey() };
  }
}

export const CartProvider: React.FC<{ token: string; children: React.ReactNode }> = ({
  token,
  children,
}) => {
  const [state, setState] = useState<PersistedCartState>(() => readPersistedCart(token));

  useEffect(() => {
    setState(readPersistedCart(token));
  }, [token]);

  useEffect(() => {
    if (!token || typeof sessionStorage === 'undefined') {
      return;
    }
    try {
      sessionStorage.setItem(getStorageKey(token), JSON.stringify(state));
    } catch {
      // Ignore quota / privacy mode storage issues cleanly
    }
  }, [token, state]);

  const addItem = useCallback((input: Omit<CartLineItem, 'lineKey'>) => {
    const lineKey = buildLineKey(
      input.menuItemId,
      input.selectedModifiers,
      input.specialInstructions,
    );

    setState((prev) => {
      const idx = prev.items.findIndex((i) => i.lineKey === lineKey);
      let nextItems: CartLineItem[];
      if (idx >= 0) {
        nextItems = prev.items.map((existing, i) =>
          i === idx
            ? {
                ...existing,
                quantity: Math.min(
                  ORDER_BOUNDS.MAX_ITEM_QUANTITY,
                  existing.quantity + input.quantity,
                ),
              }
            : existing,
        );
      } else {
        nextItems = [...prev.items, { ...input, lineKey }];
      }
      return {
        items: nextItems,
        idempotencyKey: generateIdempotencyKey(),
      };
    });
  }, []);

  const updateLineQuantity = useCallback((lineKey: string, delta: number) => {
    setState((prev) => {
      const nextItems = prev.items
        .map((item) => {
          if (item.lineKey !== lineKey) return item;
          const nextQty = item.quantity + delta;
          if (nextQty <= 0) return null;
          return {
            ...item,
            quantity: Math.min(ORDER_BOUNDS.MAX_ITEM_QUANTITY, nextQty),
          };
        })
        .filter((item): item is CartLineItem => item !== null);

      return {
        items: nextItems,
        idempotencyKey: generateIdempotencyKey(),
      };
    });
  }, []);

  const removeLine = useCallback((lineKey: string) => {
    setState((prev) => ({
      items: prev.items.filter((i) => i.lineKey !== lineKey),
      idempotencyKey: generateIdempotencyKey(),
    }));
  }, []);

  const clearCart = useCallback(() => {
    setState({
      items: [],
      idempotencyKey: generateIdempotencyKey(),
    });
  }, []);

  const getMenuItemQuantity = useCallback(
    (menuItemId: string) =>
      state.items
        .filter((item) => item.menuItemId === menuItemId)
        .reduce((sum, item) => sum + item.quantity, 0),
    [state.items],
  );

  const toOrderItemsInput = useCallback(
    (): OrderItemInput[] =>
      state.items.map((line) => ({
        menuItemId: line.menuItemId,
        quantity: line.quantity,
        selectedModifiers: line.selectedModifiers.map((m) => ({
          modifierOptionId: m.modifierOptionId,
          quantity: m.quantity,
        })),
        ...(line.specialInstructions ? { specialInstructions: line.specialInstructions } : {}),
      })),
    [state.items],
  );

  const pricingPreview = useMemo(() => {
    const lineTotals = state.items.map(
      (line) =>
        computeOrderLineTotalPaise(
          line.unitBasePricePaise,
          line.selectedModifiers.map((m) => ({
            priceDeltaPaise: m.priceDeltaPaise,
            quantity: m.quantity,
          })),
          line.quantity,
        ).lineTotalPaise,
    );
    return calculateOrderPricing(lineTotals, ORDER_BOUNDS.DEFAULT_GST_BPS, 0);
  }, [state.items]);

  const totalCount = useMemo(
    () => state.items.reduce((sum, item) => sum + item.quantity, 0),
    [state.items],
  );

  const value: CartContextValue = {
    items: state.items,
    totalCount,
    pricingPreview,
    idempotencyKey: state.idempotencyKey,
    addItem,
    updateLineQuantity,
    removeLine,
    clearCart,
    getMenuItemQuantity,
    toOrderItemsInput,
  };

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
};

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return ctx;
}
