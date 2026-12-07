import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Add01Icon,
  ArrowLeft01Icon,
  Award01Icon,
  Cancel01Icon,
  Clock01Icon,
  FavouriteIcon,
  Notification01Icon,
  Remove01Icon,
  RestaurantIcon,
  Search01Icon,
  ShoppingBag02Icon,
} from '@hugeicons/core-free-icons';
import {
  DIETARY_TYPES,
  DIETARY_TYPE_METADATA,
  formatPaiseInr,
  type DietaryType,
  type MenuItemDTO,
} from '@tiptable/shared';
import { useToast } from '@tiptable/ui';
import { CartCheckoutDrawer } from '../components/CartCheckoutDrawer.js';
import { ModifierSheet } from '../components/ModifierSheet.js';
import { WaiterCallSheet } from '../components/WaiterCallSheet.js';
import { useCart } from '../context/CartContext.js';
import { useOptionalDinerLoyalty } from '../context/DinerLoyaltyContext.js';
import { useRestaurant } from '../context/RestaurantContext.js';
import { api, resolveMediaUrl } from '../services/api.js';
import { ErrorScreen } from './ErrorScreen.js';
import { LoadingScreen } from './LoadingScreen.js';

export const MenuScreen: React.FC = () => {
  const { restaurant, table, token, isLoading, isError } = useRestaurant();
  const {
    totalCount,
    pricingPreview,
    addItem,
    updateLineQuantity,
    getMenuItemQuantity,
    items: cartLines,
  } = useCart();
  const loyalty = useOptionalDinerLoyalty();
  const navigate = useNavigate();
  const toast = useToast();

  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('all');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selectedDietary, setSelectedDietary] = useState<DietaryType | 'all'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [modifierTarget, setModifierTarget] = useState<MenuItemDTO | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [waiterCallOpen, setWaiterCallOpen] = useState(false);

  const activeModules = restaurant?.enabledModules;
  const isOrderingEntitled = Boolean(
    Array.isArray(activeModules) && activeModules.includes('ordering'),
  );

  // Idempotently join/open a live table session once when browsing an ordering menu
  useEffect(() => {
    if (!token || !table || !isOrderingEntitled) {
      return;
    }
    api.joinTableSession({ token }).catch(() => {
      // Non-blocking session touch
    });
  }, [token, table, isOrderingEntitled]);

  const menuQuery = useQuery({
    queryKey: ['public-menu', restaurant?.id],
    queryFn: () => api.getMenu(restaurant!.id),
    enabled: Boolean(restaurant?.id && isOrderingEntitled),
    staleTime: 60 * 1000,
  });

  const categories = useMemo(() => menuQuery.data?.categories ?? [], [menuQuery.data?.categories]);
  const allItems = useMemo(() => menuQuery.data?.items ?? [], [menuQuery.data?.items]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      if (favoritesOnly && !loyalty.isFavorite(item.id)) {
        return false;
      }
      if (selectedCategoryId !== 'all' && item.categoryId !== selectedCategoryId) {
        return false;
      }
      if (selectedDietary !== 'all' && item.dietaryType !== selectedDietary) {
        return false;
      }
      if (q) {
        const hay = `${item.name} ${item.description ?? ''} ${item.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [allItems, favoritesOnly, loyalty, selectedCategoryId, selectedDietary, searchQuery]);

  const groupedSections = useMemo(() => {
    const map = new Map<string, MenuItemDTO[]>();
    for (const item of filteredItems) {
      const list = map.get(item.categoryId) ?? [];
      list.push(item);
      map.set(item.categoryId, list);
    }

    return categories
      .filter((cat) => (map.get(cat.id)?.length ?? 0) > 0)
      .map((cat) => ({
        category: cat,
        items: map.get(cat.id) ?? [],
      }));
  }, [categories, filteredItems]);

  if (isLoading || (isOrderingEntitled && menuQuery.isLoading)) {
    return <LoadingScreen />;
  }

  if (isError || !restaurant) {
    return <ErrorScreen />;
  }

  if (!isOrderingEntitled) {
    return (
      <main className="flex-1 flex flex-col items-center justify-center px-5 customer-page-shell max-w-[420px] mx-auto w-full text-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-stone-100 border border-stone-200 flex items-center justify-center text-stone-700">
          <HugeiconsIcon icon={RestaurantIcon} className="w-7 h-7" strokeWidth={1.5} />
        </div>
        <div>
          <h1 className="font-serif text-2xl text-stone-900">Self-ordering unavailable</h1>
          <p className="mt-1.5 text-xs text-stone-500 max-w-xs">
            Mobile menu ordering is not enabled on {restaurant.name}&apos;s current plan.
          </p>
        </div>
        <button
          type="button"
          onClick={() => navigate(`/t/${token}`)}
          className="px-5 py-2.5 rounded-xl bg-stone-900 text-white text-xs font-semibold cursor-pointer"
        >
          Back to Table Home
        </button>
      </main>
    );
  }

  const handleQuickAdd = (item: MenuItemDTO) => {
    if (item.modifierGroups.length > 0) {
      setModifierTarget(item);
      return;
    }
    addItem({
      menuItemId: item.id,
      name: item.name,
      dietaryType: item.dietaryType,
      imageUrl: item.imageUrl,
      unitBasePricePaise: item.basePricePaise,
      quantity: 1,
      selectedModifiers: [],
      specialInstructions: null,
    });
    toast.success('Added to cart', item.name, 2200);
  };

  const findSimpleLineKey = (menuItemId: string): string | null => {
    const simpleLine = cartLines.find(
      (line) =>
        line.menuItemId === menuItemId &&
        line.selectedModifiers.length === 0 &&
        !line.specialInstructions,
    );
    return simpleLine?.lineKey ?? null;
  };

  return (
    <main className="flex-1 flex flex-col max-w-[420px] mx-auto w-full bg-[#FAFAF9] min-h-[100dvh] pb-24">
      {/* Sticky Top Header & Search/Filters */}
      <header className="sticky top-0 z-30 bg-[#FAFAF9]/95 backdrop-blur-xs border-b border-stone-200/80 px-4 pt-3 pb-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigate(`/t/${token}`)}
            aria-label="Back to table home"
            className="w-9 h-9 rounded-full bg-white border border-stone-200 flex items-center justify-center text-stone-700 hover:bg-stone-50 cursor-pointer shrink-0"
          >
            <HugeiconsIcon icon={ArrowLeft01Icon} className="w-4 h-4" strokeWidth={1.5} />
          </button>

          <div className="min-w-0 text-center flex-1">
            <h1 className="font-serif text-base font-medium text-stone-900 truncate">
              {restaurant.name}
            </h1>
            {table && (
              <p className="text-[11px] text-stone-500 font-sans truncate">
                Table {table.tableNumber}
                {table.section ? ` • ${table.section}` : ''}
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {loyalty.program?.isEnabled && (
              <button
                type="button"
                onClick={loyalty.openModal}
                aria-label="Open loyalty rewards"
                className="inline-flex items-center gap-1 px-2.5 h-9 rounded-full bg-[#FFE862]/40 border border-[#FFE862] text-[11px] font-semibold text-stone-900 hover:bg-[#FFE862]/60 cursor-pointer"
              >
                <HugeiconsIcon icon={Award01Icon} className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>{loyalty.profile ? `${loyalty.profile.pointsBalance} pts` : 'Rewards'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setWaiterCallOpen(true)}
              aria-label="Call waiter"
              className="w-9 h-9 rounded-full bg-white border border-stone-200 flex items-center justify-center text-stone-700 hover:bg-stone-50 cursor-pointer"
            >
              <HugeiconsIcon icon={Notification01Icon} className="w-4 h-4" strokeWidth={1.5} />
            </button>
            <button
              type="button"
              onClick={() => navigate(`/t/${token}/orders`)}
              className="px-2.5 h-9 rounded-full bg-white border border-stone-200 text-[11px] font-semibold text-stone-800 hover:bg-stone-50 cursor-pointer"
            >
              Orders
            </button>
          </div>
        </div>

        {/* Search Field */}
        <div className="relative">
          <HugeiconsIcon
            icon={Search01Icon}
            className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            strokeWidth={1.5}
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search dishes, ingredients, tags..."
            aria-label="Search menu dishes"
            className="w-full pl-9 pr-8 py-2 rounded-xl bg-white border border-stone-200/90 text-xs text-stone-900 placeholder:text-stone-400 focus:border-stone-900"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear dish search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 cursor-pointer"
            >
              <HugeiconsIcon icon={Cancel01Icon} className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          )}
        </div>

        {/* Dietary Filters */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
          <button
            type="button"
            onClick={() => setSelectedDietary('all')}
            className={`px-3 py-1 rounded-full text-[11px] font-medium border whitespace-nowrap cursor-pointer transition-colors ${
              selectedDietary === 'all'
                ? 'bg-stone-900 text-white border-stone-900'
                : 'bg-white text-stone-700 border-stone-200'
            }`}
          >
            All Dietary
          </button>
          {DIETARY_TYPES.map((dt) => {
            const meta = DIETARY_TYPE_METADATA[dt];
            const active = selectedDietary === dt;
            return (
              <button
                key={dt}
                type="button"
                onClick={() => setSelectedDietary(active ? 'all' : dt)}
                className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium border whitespace-nowrap cursor-pointer transition-colors ${
                  active
                    ? 'bg-stone-900 text-white border-stone-900'
                    : 'bg-white text-stone-700 border-stone-200'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${meta.dotColorClass.split(' ')[0]}`} />
                <span>{meta.shortLabel}</span>
              </button>
            );
          })}
        </div>

        {/* Category Pills */}
        {categories.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => {
                setSelectedCategoryId('all');
                setFavoritesOnly(false);
              }}
              className={`px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                selectedCategoryId === 'all' && !favoritesOnly
                  ? 'bg-[#FFE862] text-stone-900'
                  : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70'
              }`}
            >
              All ({allItems.length})
            </button>
            {loyalty.favoriteMenuItemIds.length > 0 && (
              <button
                type="button"
                onClick={() => setFavoritesOnly((prev) => !prev)}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  favoritesOnly
                    ? 'bg-rose-100 text-rose-800 border border-rose-200'
                    : 'bg-stone-100 text-stone-700 hover:bg-stone-200/70'
                }`}
              >
                <HugeiconsIcon
                  icon={FavouriteIcon}
                  className="w-3 h-3 text-rose-500"
                  strokeWidth={1.5}
                />
                <span>Favorites ({loyalty.favoriteMenuItemIds.length})</span>
              </button>
            )}
            {categories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategoryId(cat.id)}
                className={`px-3 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${
                  selectedCategoryId === cat.id
                    ? 'bg-[#FFE862] text-stone-900'
                    : 'bg-stone-100 text-stone-600 hover:bg-stone-200/70'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        )}
      </header>

      {/* Menu Content */}
      <div className="flex-1 px-4 py-4 space-y-6">
        {menuQuery.isError ? (
          <div className="rounded-2xl bg-white border border-stone-200/80 p-5 text-center space-y-3">
            <p className="font-serif text-lg text-stone-900">Unable to load menu</p>
            <p className="text-xs text-stone-500">Check your connection and retry.</p>
            <button
              type="button"
              onClick={() => menuQuery.refetch()}
              className="px-4 py-2 rounded-xl bg-stone-900 text-white text-xs font-semibold cursor-pointer"
            >
              Retry
            </button>
          </div>
        ) : groupedSections.length === 0 ? (
          <div className="rounded-2xl bg-white border border-stone-200/80 p-6 text-center space-y-2">
            <p className="font-serif text-lg text-stone-900">No dishes match your filters</p>
            <p className="text-xs text-stone-500">
              Try clearing your dietary filter or search query.
            </p>
            {(selectedCategoryId !== 'all' ||
              selectedDietary !== 'all' ||
              favoritesOnly ||
              searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedCategoryId('all');
                  setFavoritesOnly(false);
                  setSelectedDietary('all');
                  setSearchQuery('');
                }}
                className="mt-2 px-4 py-2 rounded-xl border border-stone-200 text-xs font-semibold text-stone-800 cursor-pointer"
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          groupedSections.map(({ category, items }) => (
            <section key={category.id} className="space-y-2.5">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="font-serif text-lg font-medium text-stone-900">{category.name}</h2>
                <span className="text-[11px] text-stone-400">{items.length} dishes</span>
              </div>
              {category.description && (
                <p className="text-xs text-stone-500 -mt-1">{category.description}</p>
              )}

              <div className="space-y-2.5">
                {items.map((item) => {
                  const qtyInCart = getMenuItemQuantity(item.id);
                  const simpleLineKey = findSimpleLineKey(item.id);
                  const meta = DIETARY_TYPE_METADATA[item.dietaryType];
                  const imgSrc = resolveMediaUrl(item.imageUrl);
                  const hasModifiers = item.modifierGroups.length > 0;
                  const dishFavorited = loyalty.isFavorite(item.id);

                  return (
                    <article
                      key={item.id}
                      className="rounded-2xl bg-white border border-stone-200/80 p-3.5 shadow-2xs flex items-start justify-between gap-3"
                    >
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            title={meta.label}
                            className={`inline-flex items-center justify-center w-3.5 h-3.5 rounded-[3px] border ${meta.dotColorClass.split(' ')[1]}`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${meta.dotColorClass.split(' ')[0]}`}
                            />
                          </span>
                          {item.isFeatured && (
                            <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-[#FFE862]/40 text-stone-900">
                              Chef&apos;s Pick
                            </span>
                          )}
                          {loyalty.program?.isEnabled && item.loyaltyPoints > 0 && (
                            <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200/70">
                              +{item.loyaltyPoints} pts
                            </span>
                          )}
                          {item.prepTimeMinutes && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] text-stone-500">
                              <HugeiconsIcon
                                icon={Clock01Icon}
                                className="w-3 h-3"
                                strokeWidth={1.5}
                              />
                              {item.prepTimeMinutes}m
                            </span>
                          )}
                        </div>

                        <div className="flex items-start justify-between gap-2">
                          <h3 className="font-serif text-base font-medium text-stone-900 leading-snug">
                            {item.name}
                          </h3>
                          <button
                            type="button"
                            onClick={() => void loyalty.toggleFavorite(item.id)}
                            aria-label={`Toggle favorite for ${item.name}`}
                            aria-pressed={dishFavorited}
                            className={`p-1 rounded-lg transition-colors cursor-pointer shrink-0 ${
                              dishFavorited
                                ? 'text-rose-500 bg-rose-50'
                                : 'text-stone-400 hover:text-rose-500'
                            }`}
                          >
                            <HugeiconsIcon
                              icon={FavouriteIcon}
                              className="w-4 h-4"
                              strokeWidth={dishFavorited ? 2.2 : 1.5}
                            />
                          </button>
                        </div>

                        <p className="text-xs font-semibold text-stone-900">
                          {formatPaiseInr(item.basePricePaise)}
                        </p>

                        {item.description && (
                          <p className="text-[11px] text-stone-500 leading-relaxed line-clamp-2">
                            {item.description}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-col items-end gap-2 shrink-0">
                        {imgSrc && (
                          <img
                            src={imgSrc}
                            alt={item.name}
                            className="w-20 h-20 rounded-xl object-cover border border-stone-200/70"
                            loading="lazy"
                          />
                        )}

                        {!hasModifiers && simpleLineKey && qtyInCart > 0 ? (
                          <div className="inline-flex items-center rounded-xl border border-stone-900 bg-[#FFE862]/30">
                            <button
                              type="button"
                              aria-label={`Decrease quantity of ${item.name}`}
                              onClick={() => updateLineQuantity(simpleLineKey, -1)}
                              className="p-1.5 text-stone-900 cursor-pointer"
                            >
                              <HugeiconsIcon
                                icon={Remove01Icon}
                                className="w-3.5 h-3.5"
                                strokeWidth={1.5}
                              />
                            </button>
                            <span className="px-2 text-xs font-semibold text-stone-900">
                              {qtyInCart}
                            </span>
                            <button
                              type="button"
                              aria-label={`Increase quantity of ${item.name}`}
                              onClick={() => updateLineQuantity(simpleLineKey, 1)}
                              className="p-1.5 text-stone-900 cursor-pointer"
                            >
                              <HugeiconsIcon
                                icon={Add01Icon}
                                className="w-3.5 h-3.5"
                                strokeWidth={1.5}
                              />
                            </button>
                          </div>
                        ) : (
                          <div className="text-right">
                            <button
                              type="button"
                              onClick={() => handleQuickAdd(item)}
                              className="px-3.5 py-1.5 rounded-xl bg-stone-900 hover:bg-stone-800 text-white text-xs font-semibold cursor-pointer transition-all"
                            >
                              {qtyInCart > 0 ? `Add (${qtyInCart})` : '+ Add'}
                            </button>
                            {hasModifiers && (
                              <p className="text-[10px] text-stone-400 mt-0.5">Customizable</p>
                            )}
                          </div>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))
        )}
      </div>

      {/* Floating Bottom Cart CTA */}
      {totalCount > 0 && (
        <div className="fixed bottom-4 left-0 right-0 z-40 px-4 pointer-events-none">
          <div className="max-w-[392px] mx-auto pointer-events-auto">
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              className="w-full py-3.5 px-4 rounded-2xl bg-stone-900 hover:bg-stone-800 active:scale-[0.99] text-white shadow-lg flex items-center justify-between gap-3 cursor-pointer transition-all"
            >
              <div className="flex items-center gap-2.5">
                <span className="w-8 h-8 rounded-xl bg-[#FFE862] text-stone-900 flex items-center justify-center">
                  <HugeiconsIcon icon={ShoppingBag02Icon} className="w-4 h-4" strokeWidth={1.5} />
                </span>
                <div className="text-left">
                  <p className="text-xs font-semibold">
                    {totalCount} {totalCount === 1 ? 'item' : 'items'} in cart
                  </p>
                  <p className="text-[11px] text-stone-300">
                    {formatPaiseInr(pricingPreview.subtotalPaise)} + GST
                  </p>
                </div>
              </div>
              <span className="text-xs font-semibold text-[#FFE862]">View Cart →</span>
            </button>
          </div>
        </div>
      )}

      {/* Sheets & Drawers */}
      <ModifierSheet
        item={modifierTarget}
        onClose={() => setModifierTarget(null)}
        onConfirm={(line) => {
          addItem(line);
          setModifierTarget(null);
          toast.success('Customized dish added', line.name, 2200);
        }}
      />

      <CartCheckoutDrawer
        isOpen={cartOpen}
        onClose={() => setCartOpen(false)}
        token={token}
        restaurantName={restaurant.name}
        tableStatus={table?.status}
        onOrderSuccess={(order) => {
          setCartOpen(false);
          navigate(`/t/${token}/orders?orderId=${encodeURIComponent(order.id)}`);
        }}
      />

      <WaiterCallSheet
        isOpen={waiterCallOpen}
        onClose={() => setWaiterCallOpen(false)}
        token={token}
        tableNumber={table?.tableNumber}
      />
    </main>
  );
};
