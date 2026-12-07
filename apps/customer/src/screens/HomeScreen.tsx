import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  FavouriteIcon,
  StarIcon,
  ArrowRight01Icon,
  RestaurantIcon,
  Notification01Icon,
  ChefHatIcon,
  Award01Icon,
} from '@hugeicons/core-free-icons';
import { useOptionalDinerLoyalty } from '../context/DinerLoyaltyContext.js';
import { useRestaurant } from '../context/RestaurantContext.js';
import { LoadingScreen } from './LoadingScreen.js';
import { ErrorScreen } from './ErrorScreen.js';
import { WaiterCallSheet } from '../components/WaiterCallSheet.js';
import { api } from '../services/api.js';
import { GlupLogo } from '@tiptable/ui';
import heartIcon from '../assets/heart.png';

export const HomeScreen: React.FC = () => {
  const { t } = useTranslation();
  const { restaurant, table, token, isLoading, isError } = useRestaurant();
  const loyalty = useOptionalDinerLoyalty();
  const navigate = useNavigate();
  const [waiterCallOpen, setWaiterCallOpen] = useState(false);

  const activeModules = restaurant?.enabledModules;
  const hasExplicitModules = Array.isArray(activeModules);
  const isTippingEntitled = !hasExplicitModules || activeModules!.includes('tipping');
  const isReviewsEntitled = !hasExplicitModules || activeModules!.includes('reviews');
  const isOrderingEntitled = Boolean(hasExplicitModules && activeModules!.includes('ordering'));

  const sessionOrdersQuery = useQuery({
    queryKey: ['public-session-orders-home', token],
    queryFn: () => api.getSessionOrders(token),
    enabled: Boolean(isOrderingEntitled && token && table),
    staleTime: 15 * 1000,
    retry: false,
  });

  if (isLoading) {
    return <LoadingScreen />;
  }

  if (isError || !restaurant) {
    return <ErrorScreen />;
  }

  const hasReviewUrl = Boolean(
    restaurant.googleReviewUrl && restaurant.googleReviewUrl.trim().length > 0,
  );
  const showOrderOption = isOrderingEntitled;
  const showReviewOption = Boolean(
    isReviewsEntitled && restaurant.reviewsEnabled !== false && hasReviewUrl,
  );
  const showTipOption = Boolean(
    isTippingEntitled && restaurant.tippingEnabled !== false && restaurant.hasActiveStaff !== false,
  );

  const handleReviewClick = () => {
    if (!hasReviewUrl || !restaurant.googleReviewUrl) return;
    // Fire-and-forget telemetry for review click
    api
      .trackReviewTap(restaurant.id, {
        token,
        source: 'home_card',
      })
      .catch((err) => {
        // eslint-disable-next-line no-console
        console.warn('Review tap telemetry failed', err);
      });

    // Directly open Google Review URL in a new window/tab
    window.open(restaurant.googleReviewUrl, '_blank', 'noopener,noreferrer');
  };

  const handleStaffClick = () => {
    navigate(`/t/${token}/staff`);
  };

  // If no contracted capabilities are configured yet
  if (!showOrderOption && !showTipOption && !showReviewOption) {
    return (
      <main className="flex-1 flex flex-col items-center justify-center px-5 sm:px-6 customer-page-shell max-w-[420px] mx-auto w-full text-center">
        {/* Setup In-Progress Illustration & Copy */}
        <section className="py-4 flex flex-col items-center">
          <div className="mb-4 flex items-center justify-center shrink-0">
            <img
              src={heartIcon}
              alt="glup heart"
              className="w-16 h-16 sm:w-24 sm:h-24 object-contain select-none"
              loading="eager"
              decoding="sync"
            />
          </div>

          <h1 className="font-serif text-2xl sm:text-3xl font-normal text-stone-900 tracking-tight leading-snug flex items-center justify-center flex-wrap gap-2">
            <span>{restaurant.name} is setting up</span>
            <GlupLogo size="md" tone="dark" className="align-middle" />
          </h1>

          <p className="mt-2.5 text-sm text-stone-500 font-sans">come back later</p>
        </section>
      </main>
    );
  }

  const sessionOrders = sessionOrdersQuery.data?.orders ?? [];
  const activeOrdersCount = sessionOrders.filter((o) => o.status !== 'cancelled').length;

  return (
    <main className="flex-1 flex flex-col justify-between px-5 sm:px-6 customer-page-shell max-w-[420px] mx-auto w-full gap-1.5">
      {/* Header Section: Restaurant Name (+ Table Occupancy Pill only when Ordering enabled) */}
      <header className="pt-0.5 pb-1 flex flex-col items-center justify-center w-full text-center shrink-0 gap-1">
        <h2 className="text-xs font-semibold tracking-wider uppercase text-stone-700 font-sans truncate max-w-[280px]">
          {restaurant.name}
        </h2>
        {showOrderOption && table && (
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white border border-stone-200/80 text-[11px] font-medium text-stone-600 shadow-2xs">
            <span>Table {table.tableNumber}</span>
            {table.section && (
              <>
                <span>•</span>
                <span>{table.section}</span>
              </>
            )}
            {table.status && (
              <>
                <span>•</span>
                <span className="capitalize text-stone-800">{table.status}</span>
              </>
            )}
          </span>
        )}
      </header>

      {/* Greeting Section: Editorial Serif Greeting */}
      <section className="my-auto py-2 sm:py-5 text-center space-y-2">
        <h1 className="font-serif text-3xl sm:text-5xl font-normal text-stone-900 tracking-tight leading-tight">
          {t('home.greeting')}
        </h1>
        {showOrderOption && activeOrdersCount > 0 && (
          <div>
            <button
              type="button"
              onClick={() => navigate(`/t/${token}/orders`)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#FFE862]/40 border border-stone-900/20 text-xs font-semibold text-stone-900 hover:bg-[#FFE862]/60 transition-colors cursor-pointer"
            >
              <HugeiconsIcon icon={ChefHatIcon} className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>
                Track Active {activeOrdersCount === 1 ? 'Order' : `Orders (${activeOrdersCount})`}
              </span>
            </button>
          </div>
        )}
      </section>

      {/* Action Cards: Dynamic per Restaurant's Custom Modules */}
      <section className="space-y-2.5 sm:space-y-3 pb-1 shrink-0">
        {/* Card O: Order Food & Drinks (when Ordering module active) */}
        {showOrderOption && (
          <button
            type="button"
            onClick={() => navigate(`/t/${token}/menu`)}
            className="w-full text-left p-3.5 sm:p-5 rounded-2xl bg-white border border-stone-200/80 shadow-2xs hover:shadow-xs hover:border-stone-300/90 active:scale-[0.99] transition-all flex items-center justify-between group min-h-[76px] sm:min-h-[96px] focus-visible:ring-2 focus-visible:ring-[#FFE862] focus:outline-none cursor-pointer"
          >
            <div className="flex items-start gap-3.5 sm:gap-4 pr-3">
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-[#FFE862]/30 border border-[#FFE862]/60 text-stone-900 flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform">
                <HugeiconsIcon
                  icon={RestaurantIcon}
                  className="w-5 h-5 sm:w-6 sm:h-6 text-stone-900"
                  strokeWidth={1.5}
                />
              </div>
              <div>
                <h3 className="font-serif text-base sm:text-lg font-medium text-stone-900 leading-snug">
                  {t('home.card_order_title')}
                </h3>
                <p className="mt-0.5 sm:mt-1 text-xs text-stone-500 leading-snug sm:leading-relaxed font-sans">
                  {t('home.card_order_desc')}
                </p>
              </div>
            </div>
            <HugeiconsIcon
              icon={ArrowRight01Icon}
              className="w-5 h-5 text-stone-400 group-hover:text-stone-700 group-hover:translate-x-0.5 transition-all flex-shrink-0"
              strokeWidth={1.5}
            />
          </button>
        )}

        {/* Card A: Make people happy (Waitstaff Tipping) */}
        {showTipOption && (
          <button
            type="button"
            onClick={handleStaffClick}
            className="w-full text-left p-3.5 sm:p-5 rounded-2xl bg-white border border-stone-200/80 shadow-2xs hover:shadow-xs hover:border-stone-300/90 active:scale-[0.99] transition-all flex items-center justify-between group min-h-[76px] sm:min-h-[96px] focus-visible:ring-2 focus-visible:ring-[#FFE862] focus:outline-none cursor-pointer"
          >
            <div className="flex items-start gap-3.5 sm:gap-4 pr-3">
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-[#FFE862]/25 border border-[#FFE862]/50 text-stone-900 flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform">
                <HugeiconsIcon
                  icon={FavouriteIcon}
                  className="w-5 h-5 sm:w-6 sm:h-6 text-stone-900"
                  strokeWidth={1.5}
                />
              </div>
              <div>
                <h3 className="font-serif text-base sm:text-lg font-medium text-stone-900 leading-snug">
                  {t('home.cardA_title')}
                </h3>
                <p className="mt-0.5 sm:mt-1 text-xs text-stone-500 leading-snug sm:leading-relaxed font-sans">
                  {t('home.cardA_desc')}
                </p>
              </div>
            </div>
            <HugeiconsIcon
              icon={ArrowRight01Icon}
              className="w-5 h-5 text-stone-400 group-hover:text-stone-700 group-hover:translate-x-0.5 transition-all flex-shrink-0"
              strokeWidth={1.5}
            />
          </button>
        )}

        {/* Card B: Review us */}
        {showReviewOption && (
          <button
            type="button"
            onClick={handleReviewClick}
            className="w-full text-left p-3.5 sm:p-5 rounded-2xl bg-white border border-stone-200/80 shadow-2xs hover:shadow-xs hover:border-stone-300/90 active:scale-[0.99] transition-all flex items-center justify-between group min-h-[76px] sm:min-h-[96px] focus-visible:ring-2 focus-visible:ring-[#FFE862] focus:outline-none cursor-pointer"
          >
            <div className="flex items-start gap-3.5 sm:gap-4 pr-3">
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-stone-100 border border-stone-200/60 text-stone-800 flex items-center justify-center flex-shrink-0 group-hover:scale-105 transition-transform">
                <HugeiconsIcon
                  icon={StarIcon}
                  className="w-5 h-5 sm:w-6 sm:h-6 text-stone-800"
                  strokeWidth={1.5}
                />
              </div>
              <div>
                <h3 className="font-serif text-base sm:text-lg font-medium text-stone-900 leading-snug">
                  {t('home.cardB_title')}
                </h3>
                <p className="mt-0.5 sm:mt-1 text-xs text-stone-500 leading-snug sm:leading-relaxed font-sans">
                  {t('home.cardB_desc')}
                </p>
              </div>
            </div>
            <HugeiconsIcon
              icon={ArrowRight01Icon}
              className="w-5 h-5 text-stone-400 group-hover:text-stone-700 group-hover:translate-x-0.5 transition-all flex-shrink-0"
              strokeWidth={1.5}
            />
          </button>
        )}

        {/* Quick Table Call Waiter Trigger (only when Ordering + Table exist) */}
        {showOrderOption && table && (
          <button
            type="button"
            onClick={() => setWaiterCallOpen(true)}
            className="w-full py-2.5 px-4 rounded-xl bg-white border border-stone-200/80 hover:border-stone-300 text-xs font-medium text-stone-700 flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <HugeiconsIcon icon={Notification01Icon} className="w-4 h-4" strokeWidth={1.5} />
            <span>{t('home.call_waiter')}</span>
          </button>
        )}

        {/* Opt-in Loyalty Wallet & Perks Trigger (only when Ordering + Loyalty Program enabled) */}
        {showOrderOption && loyalty.program?.isEnabled && (
          <button
            type="button"
            onClick={loyalty.openModal}
            className="w-full py-2.5 px-4 rounded-xl bg-[#FFE862]/25 border border-[#FFE862]/70 hover:bg-[#FFE862]/40 text-xs font-semibold text-stone-900 flex items-center justify-between gap-2 cursor-pointer transition-colors"
          >
            <span className="inline-flex items-center gap-2">
              <HugeiconsIcon
                icon={Award01Icon}
                className="w-4 h-4 text-stone-900"
                strokeWidth={1.5}
              />
              <span>
                {loyalty.profile
                  ? `Loyalty Wallet: ${loyalty.profile.pointsBalance.toLocaleString('en-IN')} pts`
                  : 'Loyalty Perks & Saved Favorites'}
              </span>
            </span>
            <span className="text-[11px] font-medium text-stone-700">
              {loyalty.profile ? 'View' : 'Opt-in OTP'}
            </span>
          </button>
        )}
      </section>

      {/* Footer: Official glup Brand Logo */}
      <footer className="text-center pt-1 sm:pt-2 shrink-0">
        <GlupLogo size="md" tone="dark" className="mx-auto" />
      </footer>

      {showOrderOption && table && (
        <WaiterCallSheet
          isOpen={waiterCallOpen}
          onClose={() => setWaiterCallOpen(false)}
          token={token}
          tableNumber={table.tableNumber}
        />
      )}
    </main>
  );
};
