import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  CheckmarkCircle02Icon,
  Alert01Icon,
  Add01Icon,
  Cancel01Icon,
  Search01Icon,
  Location01Icon,
  ArrowUpRight01Icon,
  Tick01Icon,
} from '@hugeicons/core-free-icons';
import { Badge, SlideUp, useToast } from '@tiptable/ui';
import {
  MODULE_METADATA,
  type AdminLayout as AdminLayoutStyle,
  type PlanModuleKey,
} from '@tiptable/shared';
import { ModuleLockedCard } from '../components/ModuleLockedCard.js';
import { MotionButton } from '../components/motion/button.js';
import { useAuth } from '../context/AuthContext.js';
import { resolveAdminModules } from '../lib/modules.js';
import {
  api,
  ApiError,
  type UpdateRestaurantSettingsInput,
  type GooglePlaceResult,
} from '../services/api.js';

interface UpdateSettingsVariables {
  payload: UpdateRestaurantSettingsInput;
  toastCopy?: { title: string; description: string } | undefined;
}

export const SettingsScreen: React.FC = () => {
  const { user, restaurant, refreshUser, updateRestaurantLayout } = useAuth();
  const queryClient = useQueryClient();
  const toast = useToast();
  const restaurantId = user?.restaurantId || restaurant?.id || '';

  // Form states
  const [name, setName] = useState('');
  const [googleReviewUrl, setGoogleReviewUrl] = useState('');
  const [tipPresets, setTipPresets] = useState<number[]>([20, 50, 100, 200]);
  const [newPresetValue, setNewPresetValue] = useState('');
  const [minTipInr, setMinTipInr] = useState<number>(10);
  const [maxTipInr, setMaxTipInr] = useState<number>(5000);
  const [tippingEnabled, setTippingEnabled] = useState(true);
  const [reviewsEnabled, setReviewsEnabled] = useState(true);
  const [adminLayout, setAdminLayout] = useState<AdminLayoutStyle>('pill');

  // Field-wise editing toggles
  const [isEditingName, setIsEditingName] = useState(false);
  const [isEditingGoogleReview, setIsEditingGoogleReview] = useState(false);
  const [isEditingTipPresets, setIsEditingTipPresets] = useState(false);
  const [isEditingTipBounds, setIsEditingTipBounds] = useState(false);

  // Google Review Link Generator modal state
  const [isGeneratorOpen, setIsGeneratorOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GooglePlaceResult[]>([]);
  const [isSearchingPlaces, setIsSearchingPlaces] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<GooglePlaceResult | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Clean up any third-party Google Maps script tags or DOM artifacts
  useEffect(() => {
    const existingScript = document.getElementById('google-maps-places-script');
    if (existingScript) {
      existingScript.remove();
    }
  }, []);

  // Field currently performing save mutation
  const [savingField, setSavingField] = useState<string | null>(null);

  const [formError, setFormError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['admin-restaurant-settings', restaurantId],
    queryFn: () => (restaurantId ? api.getRestaurantSettings(restaurantId) : Promise.reject()),
    enabled: Boolean(restaurantId),
  });

  const savedSettings = data?.restaurant;
  const { tippingAllowed, reviewsAllowed } = resolveAdminModules({
    subscriptionModules: data?.subscription?.enabledModules,
    restaurantModules: data?.restaurant?.enabledModules ?? restaurant?.enabledModules,
    userModules: user?.enabledModules,
  });

  // Populate form from API query
  useEffect(() => {
    if (savedSettings) {
      setName(savedSettings.name);
      setGoogleReviewUrl(savedSettings.googleReviewUrl || '');
      setTipPresets(savedSettings.tipPresets || [20, 50, 100, 200]);
      setMinTipInr(savedSettings.minTipInr || 10);
      setMaxTipInr(savedSettings.maxTipInr || 5000);
      if (savedSettings.tippingEnabled !== undefined) {
        setTippingEnabled(savedSettings.tippingEnabled);
      }
      if (savedSettings.reviewsEnabled !== undefined) {
        setReviewsEnabled(savedSettings.reviewsEnabled);
      }
      setAdminLayout(savedSettings.adminLayout === 'sidebar' ? 'sidebar' : 'pill');
    }
  }, [savedSettings]);

  const updateMutation = useMutation({
    mutationFn: ({ payload }: UpdateSettingsVariables) =>
      api.updateRestaurantSettings(restaurantId, payload),
    onSuccess: (res, variables) => {
      void queryClient.invalidateQueries({
        queryKey: ['admin-restaurant-settings', restaurantId],
      });
      void refreshUser?.();
      setSuccessMessage('Restaurant settings updated successfully.');
      toast.success(
        variables.toastCopy?.title ?? 'Settings Saved',
        variables.toastCopy?.description ??
          'Restaurant operational preferences updated successfully.',
      );
      setFormError(null);
      if (res?.restaurant?.name) setName(res.restaurant.name);
      setTimeout(() => setSuccessMessage(null), 4000);
    },
    onError: (err) => {
      const msg =
        err instanceof ApiError
          ? err.problem.detail || err.problem.title
          : 'Failed to update settings. Please check values.';
      setFormError(msg);
      toast.error('Settings Update Failed', msg);
    },
  });

  // Client-side Google review link validation
  const isGoogleUrlValid =
    !googleReviewUrl ||
    googleReviewUrl.includes('google.com') ||
    googleReviewUrl.includes('goo.gl') ||
    googleReviewUrl.includes('g.page');

  const handleAddPreset = (e: React.FormEvent) => {
    e.preventDefault();
    const val = parseInt(newPresetValue.trim(), 10);
    if (isNaN(val) || val <= 0) return;

    if (tipPresets.includes(val)) {
      setFormError('Preset amount already exists.');
      return;
    }

    if (tipPresets.length >= 6) {
      setFormError('Maximum 6 tip preset amounts allowed.');
      return;
    }

    const updated = [...tipPresets, val].sort((a, b) => a - b);
    setTipPresets(updated);
    setNewPresetValue('');
    setFormError(null);
  };

  const handleRemovePreset = (val: number) => {
    if (tipPresets.length <= 1) {
      setFormError('At least one tip preset amount is required.');
      return;
    }
    setTipPresets(tipPresets.filter((p) => p !== val));
  };

  // Dirty state checks per field
  const isNameDirty = Boolean(
    savedSettings && name.trim() !== (savedSettings.name || '') && name.trim().length >= 2,
  );

  const isGoogleDirty = Boolean(
    savedSettings &&
    googleReviewUrl.trim() !== (savedSettings.googleReviewUrl || '') &&
    isGoogleUrlValid &&
    googleReviewUrl.trim().length > 0,
  );

  const isPresetsDirty = Boolean(
    savedSettings &&
    tipPresets.length >= 1 &&
    JSON.stringify([...tipPresets].sort((a, b) => a - b)) !==
      JSON.stringify([...(savedSettings.tipPresets || [20, 50, 100, 200])].sort((a, b) => a - b)),
  );

  const isBoundsDirty = Boolean(
    savedSettings &&
    minTipInr <= maxTipInr &&
    minTipInr > 0 &&
    maxTipInr > 0 &&
    (minTipInr !== (savedSettings.minTipInr || 10) ||
      maxTipInr !== (savedSettings.maxTipInr || 5000)),
  );

  const savedAdminLayout: AdminLayoutStyle =
    savedSettings?.adminLayout === 'sidebar' ? 'sidebar' : 'pill';
  const isLayoutDirty = Boolean(savedSettings && adminLayout !== savedAdminLayout);

  // Field-wise save dispatchers
  const handleSaveName = () => {
    if (!isNameDirty) return;
    setFormError(null);
    setSuccessMessage(null);
    setSavingField('name');
    updateMutation.mutate(
      { payload: { name: name.trim() } },
      {
        onSuccess: () => {
          setIsEditingName(false);
          setSavingField(null);
        },
        onError: () => setSavingField(null),
      },
    );
  };

  const handleSaveGoogleReview = () => {
    if (!isGoogleDirty) return;
    if (!isGoogleUrlValid) {
      setFormError(
        'Google review link must be a valid Google Maps or Google Business review URL (e.g. maps.app.goo.gl or g.page/r/...)',
      );
      return;
    }
    setFormError(null);
    setSuccessMessage(null);
    setSavingField('googleReviewUrl');
    updateMutation.mutate(
      { payload: { googleReviewUrl: googleReviewUrl.trim() } },
      {
        onSuccess: () => {
          setIsEditingGoogleReview(false);
          setSavingField(null);
          setReviewsEnabled(true);
        },
        onError: () => setSavingField(null),
      },
    );
  };

  const handleOpenGenerator = () => {
    setIsGeneratorOpen(true);
    const initialQuery = (name || restaurant?.name || '').trim();
    setSearchQuery(initialQuery);
    setSelectedPlace(null);
    setSearchError(null);
    setSearchResults([]);
    if (googleReviewUrl) {
      const match = googleReviewUrl.match(/placeid=(ChIJ[0-9A-Za-z_-]{20,})/);
      if (match && match[1]) {
        setSelectedPlace({
          placeId: match[1],
          name: name || restaurant?.name || 'Configured Location',
          address: 'Current Google Review Location',
          reviewUrl: googleReviewUrl,
        });
        return;
      }
    }
    if (initialQuery) {
      void executePlacesSearch(initialQuery);
    }
  };

  const executePlacesSearch = async (queryText: string) => {
    const trimmed = queryText.trim();
    if (!trimmed || trimmed.length < 2) {
      setSearchError('Please enter at least 2 characters to search.');
      return;
    }

    // Direct Place ID match (ChIJ...) or Review URL
    const directPlaceIdMatch = trimmed.match(/\b(ChIJ[0-9A-Za-z_-]{20,})\b/);
    if (directPlaceIdMatch && directPlaceIdMatch[1]) {
      const pId = directPlaceIdMatch[1];
      const directPlace: GooglePlaceResult = {
        placeId: pId,
        name: name || restaurant?.name || 'Selected Establishment',
        address: 'Direct Google Place ID',
        reviewUrl: `https://search.google.com/local/writereview?placeid=${encodeURIComponent(pId)}`,
      };
      setSelectedPlace(directPlace);
      setSearchResults([directPlace]);
      setSearchError(null);
      return;
    }

    setIsSearchingPlaces(true);
    setSearchError(null);
    try {
      const res = await api.searchGooglePlaces(restaurantId, trimmed);
      const topResults = res.results.slice(0, 5);
      setSearchResults(topResults);
      if (topResults.length === 0) {
        setSearchError(
          res.message ||
            'No matching places found. Try pasting your Google Maps link (maps.app.goo.gl) or Place ID (ChIJ...) directly.',
        );
        setSelectedPlace(null);
      } else if (topResults[0]) {
        setSelectedPlace(topResults[0]);
      }
    } catch {
      setSearchError(
        'Unable to complete search. You can paste your Google Maps link or Google Place ID directly.',
      );
    } finally {
      setIsSearchingPlaces(false);
    }
  };

  const handleApplyGeneratedReviewUrl = (url: string) => {
    setGoogleReviewUrl(url);
    setIsEditingGoogleReview(false);
    setIsGeneratorOpen(false);
    setSavingField('googleReviewUrl');
    updateMutation.mutate(
      {
        payload: { googleReviewUrl: url },
        toastCopy: {
          title: 'Review Link Saved',
          description: 'Official Google review link generated and saved successfully.',
        },
      },
      {
        onSuccess: () => {
          setSavingField(null);
          setReviewsEnabled(true);
        },
        onError: () => setSavingField(null),
      },
    );
  };

  const handleSavePresets = () => {
    if (!isPresetsDirty) return;
    setFormError(null);
    setSuccessMessage(null);
    setSavingField('tipPresets');
    updateMutation.mutate(
      { payload: { tipPresets } },
      {
        onSuccess: () => {
          setIsEditingTipPresets(false);
          setSavingField(null);
        },
        onError: () => setSavingField(null),
      },
    );
  };

  const handleSaveBounds = () => {
    if (!isBoundsDirty) return;
    if (minTipInr > maxTipInr) {
      setFormError('Minimum tip cannot exceed maximum tip.');
      return;
    }
    setFormError(null);
    setSuccessMessage(null);
    setSavingField('tipBounds');
    updateMutation.mutate(
      { payload: { minTipInr, maxTipInr } },
      {
        onSuccess: () => {
          setIsEditingTipBounds(false);
          setSavingField(null);
        },
        onError: () => setSavingField(null),
      },
    );
  };

  const hasActiveStaff = Boolean(savedSettings?.hasActiveStaff);
  const hasReviewUrl = Boolean(
    savedSettings?.googleReviewUrl && savedSettings.googleReviewUrl.trim().length > 0,
  );

  const effectiveTippingEnabled = Boolean(hasActiveStaff && tippingEnabled);
  const effectiveReviewsEnabled = Boolean(hasReviewUrl && reviewsEnabled);

  const handleToggleTipping = (enabled: boolean) => {
    if (enabled && !hasActiveStaff) {
      toast.error(
        'Staff Required',
        'Cannot enable tipping without active team members. Add staff in Staff Roster first.',
      );
      return;
    }
    setSavingField('tippingEnabled');
    updateMutation.mutate(
      {
        payload: { tippingEnabled: enabled },
        toastCopy: {
          title: enabled ? 'Tipping Enabled' : 'Tipping Disabled',
          description: enabled
            ? 'Guests can now tip staff from QR codes.'
            : 'Waitstaff tipping option hidden from table QR codes.',
        },
      },
      {
        onSettled: () => setSavingField(null),
        onSuccess: () => {
          setTippingEnabled(enabled);
        },
      },
    );
  };

  const handleToggleReviews = (enabled: boolean) => {
    if (enabled && !hasReviewUrl) {
      toast.error(
        'Review Link Required',
        'Cannot enable Google reviews without a valid review URL. Add a review link first.',
      );
      return;
    }
    setSavingField('reviewsEnabled');
    updateMutation.mutate(
      {
        payload: { reviewsEnabled: enabled },
        toastCopy: {
          title: enabled ? 'Google Reviews Enabled' : 'Google Reviews Disabled',
          description: enabled
            ? 'Guests can now tap to review on Google.'
            : 'Google review prompt hidden from table QR codes.',
        },
      },
      {
        onSettled: () => setSavingField(null),
        onSuccess: () => {
          setReviewsEnabled(enabled);
        },
      },
    );
  };

  const handleSaveLayout = () => {
    if (!isLayoutDirty) return;
    setSavingField('adminLayout');
    updateMutation.mutate(
      { payload: { adminLayout } },
      {
        onSuccess: (res) => {
          const persistedLayout: AdminLayoutStyle =
            res?.restaurant?.adminLayout === 'sidebar' ? 'sidebar' : 'pill';
          setAdminLayout(persistedLayout);
          updateRestaurantLayout?.(persistedLayout);
          setSavingField(null);
        },
        onError: () => setSavingField(null),
      },
    );
  };

  if (isLoading) {
    return (
      <div className="py-16 flex flex-col items-center justify-center text-stone-400 dark:text-stone-500">
        <div className="w-6 h-6 border-2 border-stone-900 dark:border-[#FFE862] border-t-transparent dark:border-t-transparent rounded-full animate-spin mb-2" />
        <p className="text-xs">Loading restaurant configuration...</p>
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-6xl mx-auto">
      {/* Header */}
      <SlideUp>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
          <div>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-serif tracking-tight text-stone-900 dark:text-stone-100 font-normal leading-[1.08] text-left">
              restaurant settings
            </h1>
            <p className="mt-1.5 text-xs sm:text-sm text-stone-500 dark:text-stone-400 font-sans tracking-tight">
              Manage your restaurant branding, Google review landing URL, and tipping bounds.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <Badge
              variant="neutral"
              className="text-[11px] font-medium text-stone-600 dark:text-stone-300"
            >
              Role:{' '}
              <strong className="capitalize ml-1 text-stone-900 dark:text-stone-100">
                {user?.role || 'admin'}
              </strong>
            </Badge>
          </div>
        </div>
      </SlideUp>

      {/* Alert Messages */}
      {formError && (
        <SlideUp>
          <div className="p-3.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200/80 dark:border-rose-900/60 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2.5 shadow-2xs">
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
          <div className="p-3.5 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200/80 dark:border-emerald-900/60 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2.5 shadow-2xs">
            <HugeiconsIcon
              icon={CheckmarkCircle02Icon}
              className="w-4 h-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0 mt-0.5"
              strokeWidth={1.5}
            />
            <div className="leading-relaxed font-medium">{successMessage}</div>
          </div>
        </SlideUp>
      )}

      {/* Active Subscription Plan Details */}
      {data?.subscription ? (
        <SlideUp delay={50}>
          <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-stone-900 border border-stone-200/90 dark:border-stone-800 shadow-2xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-stone-100 dark:border-stone-800">
              <div>
                <span className="text-[11px] font-semibold text-stone-500 dark:text-stone-400 uppercase tracking-wider block">
                  Active Subscription Tier
                </span>
                <h3 className="text-lg font-bold text-stone-900 dark:text-stone-100 mt-0.5">
                  {data.subscription.planName}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <Badge
                  variant={
                    data.subscription.status === 'active'
                      ? 'success'
                      : data.subscription.status === 'past_due'
                        ? 'warning'
                        : 'neutral'
                  }
                >
                  {data.subscription.status.toUpperCase()}
                </Badge>
                <span className="text-xs font-mono font-bold text-stone-900 dark:text-stone-100 bg-stone-100 dark:bg-stone-800 px-2.5 py-1 rounded-lg border border-stone-200/70 dark:border-stone-700">
                  ₹{data.subscription.priceInr} INR
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
              <div className="p-3 bg-stone-50/70 dark:bg-stone-950/60 rounded-xl border border-stone-200/60 dark:border-stone-800">
                <span className="text-[10px] font-medium text-stone-500 dark:text-stone-400 block uppercase tracking-wider">
                  Billing Duration
                </span>
                <span className="text-xs font-bold font-mono text-stone-900 dark:text-stone-100 mt-0.5 block">
                  {data.subscription.durationMonths}{' '}
                  {data.subscription.durationMonths === 1 ? 'Month' : 'Months'} (₹
                  {data.subscription.monthlyFeeInr}/mo)
                </span>
              </div>

              <div className="p-3 bg-stone-50/70 dark:bg-stone-950/60 rounded-xl border border-stone-200/60 dark:border-stone-800">
                <span className="text-[10px] font-medium text-stone-500 dark:text-stone-400 block uppercase tracking-wider">
                  Period Expiration
                </span>
                <span className="text-xs font-bold font-mono text-stone-900 dark:text-stone-100 mt-0.5 block">
                  {new Date(data.subscription.currentPeriodEnd).toLocaleDateString('en-IN', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </span>
              </div>
            </div>

            {(() => {
              const modulesList: PlanModuleKey[] =
                data.subscription.enabledModules ?? data.restaurant?.enabledModules ?? [];
              if (modulesList.length === 0) return null;
              return (
                <div className="pt-2 border-t border-stone-100 dark:border-stone-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-stone-500 dark:text-stone-400">
                      Included Plan Modules
                    </span>
                    <Link
                      to="/onboarding/payment"
                      className="text-[11px] font-semibold text-stone-700 dark:text-stone-300 underline hover:text-stone-950 dark:hover:text-white"
                    >
                      Modify Plan
                    </Link>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {modulesList.map((mod) => (
                      <span
                        key={mod}
                        className="px-2.5 py-1 rounded-full bg-stone-100 dark:bg-stone-800 border border-stone-200/80 dark:border-stone-700 text-[11px] font-semibold text-stone-800 dark:text-stone-200"
                      >
                        {MODULE_METADATA[mod]?.label ?? mod}
                      </span>
                    ))}
                  </div>
                  {modulesList.includes('ordering') && (
                    <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                      Complete Ordering Suite active (QR Ordering, Waiter Portal, Kitchen KDS,
                      Inventory, Loyalty & Online Payments).
                    </p>
                  )}
                </div>
              );
            })()}
          </div>
        </SlideUp>
      ) : data ? (
        <SlideUp delay={50}>
          <div className="p-5 rounded-2xl bg-amber-500/10 dark:bg-amber-950/40 border border-amber-500/20 dark:border-amber-800/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-sm font-semibold text-amber-900 dark:text-amber-300">
                No Active Subscription Plan
              </h3>
              <p className="text-xs text-amber-800/80 dark:text-amber-200/80 mt-0.5">
                Activate an establishment subscription to unlock live dining table QR codes and
                waitstaff tipping.
              </p>
            </div>
            <Link
              to="/onboarding/payment"
              className="cursor-pointer px-4 py-2 rounded-xl bg-stone-900 hover:bg-black text-white dark:bg-[#FFE862] dark:hover:bg-amber-300 dark:text-stone-950 text-xs font-semibold shadow-xs shrink-0 text-center"
            >
              Select Plan
            </Link>
          </div>
        </SlideUp>
      ) : null}

      <div className="space-y-6">
        {/* Section 1: Brand & Profile */}
        <SlideUp delay={50}>
          <div className="p-6 rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs shadow-2xs space-y-5 hover:shadow-xs transition-all duration-200">
            <div className="border-b border-stone-100 dark:border-stone-800 pb-3">
              <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                brand & legal entity
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Public legal name displayed on customer receipts and tipping viewports.
              </p>
            </div>

            <div className="space-y-4">
              {/* Field 1: Restaurant Legal Name */}
              <div className="space-y-2">
                {!isEditingName ? (
                  <div className="flex items-center justify-between gap-4 p-4 rounded-xl border border-stone-200/70 dark:border-stone-800 bg-stone-50/40 dark:bg-stone-950/50">
                    <div className="min-w-0">
                      <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400 block uppercase tracking-wider">
                        Restaurant Legal Name <span className="text-rose-500">*</span>
                      </span>
                      <span className="text-sm font-semibold text-stone-900 dark:text-stone-100 mt-0.5 block truncate">
                        {name || savedSettings?.name || '—'}
                      </span>
                    </div>
                    <MotionButton
                      variant="outline"
                      size="sm"
                      onClick={() => setIsEditingName(true)}
                      className="px-3 py-1.5 text-xs shrink-0"
                    >
                      Edit
                    </MotionButton>
                  </div>
                ) : (
                  <div className="space-y-3 p-4 rounded-xl border border-stone-300/80 dark:border-stone-700 bg-white dark:bg-stone-950 shadow-2xs">
                    <div className="space-y-1.5">
                      <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                        Restaurant Legal Name <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        autoFocus
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="e.g. The Bombay Canteen"
                        className="w-full px-3 py-2 rounded-xl text-xs border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 outline-none focus:border-stone-400 dark:focus:border-stone-500 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.04)] dark:focus:shadow-[0_0_0_3px_rgba(255,255,255,0.06)] transition-all duration-150"
                      />
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-stone-100 dark:border-stone-800">
                      <MotionButton
                        variant="ghost"
                        size="sm"
                        disabled={savingField === 'name'}
                        onClick={() => {
                          setName(savedSettings?.name || '');
                          setIsEditingName(false);
                        }}
                        className="px-3 py-1.5 text-xs text-stone-600 dark:text-stone-400"
                      >
                        Cancel
                      </MotionButton>
                      <MotionButton
                        variant="primary"
                        size="sm"
                        disabled={!isNameDirty || savingField === 'name'}
                        isLoading={savingField === 'name'}
                        onClick={handleSaveName}
                        className="px-3.5 py-1.5 text-xs"
                      >
                        Save
                      </MotionButton>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </SlideUp>

        {/* Section 2: Google Review Link */}
        {reviewsAllowed ? (
          <SlideUp delay={100}>
            <div className="p-6 rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs shadow-2xs space-y-4 hover:shadow-xs transition-all duration-200">
              <div className="border-b border-stone-100 dark:border-stone-800 pb-3">
                <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                  google review integration
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                  Diners tap &quot;Review us&quot; to go straight to your official Google review
                  submission screen.
                </p>
              </div>

              <div className="space-y-3">
                {!isEditingGoogleReview ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-stone-200/70 dark:border-stone-800 bg-stone-50/40 dark:bg-stone-950/50">
                    <div className="min-w-0 flex-1">
                      <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400 block uppercase tracking-wider">
                        Google Review URL <span className="text-rose-500">*</span>
                      </span>
                      {googleReviewUrl ? (
                        <a
                          href={googleReviewUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="cursor-pointer text-xs font-mono text-stone-800 dark:text-stone-200 hover:text-stone-950 dark:hover:text-white truncate block mt-0.5 underline underline-offset-2"
                        >
                          {googleReviewUrl}
                        </a>
                      ) : (
                        <span className="text-xs text-stone-400 dark:text-stone-500 block mt-0.5">
                          Not configured
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <MotionButton
                        variant={googleReviewUrl ? 'outline' : 'primary'}
                        size="sm"
                        onClick={handleOpenGenerator}
                        className="px-3 py-1.5 text-xs flex items-center gap-1.5"
                      >
                        <HugeiconsIcon
                          icon={Search01Icon}
                          className="w-3.5 h-3.5"
                          strokeWidth={1.5}
                        />
                        <span>{googleReviewUrl ? 'Find on Google' : 'Generate Review Link'}</span>
                      </MotionButton>
                      <MotionButton
                        variant="outline"
                        size="sm"
                        onClick={() => setIsEditingGoogleReview(true)}
                        className="px-3 py-1.5 text-xs"
                      >
                        Edit
                      </MotionButton>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-3 p-4 rounded-xl border border-stone-300/80 dark:border-stone-700 bg-white dark:bg-stone-950 shadow-2xs">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                          Google Review URL <span className="text-rose-500">*</span>
                        </label>
                        <button
                          type="button"
                          onClick={handleOpenGenerator}
                          className="text-[11px] text-stone-600 dark:text-stone-300 hover:text-stone-900 dark:hover:text-white font-medium underline underline-offset-2 flex items-center gap-1 cursor-pointer"
                        >
                          <HugeiconsIcon
                            icon={Search01Icon}
                            className="w-3 h-3"
                            strokeWidth={1.5}
                          />
                          <span>Find restaurant on Google</span>
                        </button>
                      </div>
                      <input
                        type="url"
                        required
                        autoFocus
                        value={googleReviewUrl}
                        onChange={(e) => setGoogleReviewUrl(e.target.value)}
                        placeholder="https://maps.app.goo.gl/... or https://search.google.com/local/writereview?placeid=..."
                        className={`w-full px-3 py-2 rounded-xl text-xs border font-mono outline-none transition-all duration-150 ${
                          !isGoogleUrlValid
                            ? 'border-rose-400 dark:border-rose-500 bg-rose-50/30 dark:bg-rose-950/30 text-rose-900 dark:text-rose-200 focus:border-rose-500 focus:shadow-[0_0_0_3px_rgba(244,63,94,0.08)]'
                            : 'border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 placeholder:font-sans placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:border-stone-400 dark:focus:border-stone-500 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.04)] dark:focus:shadow-[0_0_0_3px_rgba(255,255,255,0.06)]'
                        }`}
                      />
                      {!isGoogleUrlValid && (
                        <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                          URL must be an official Google Maps / Business link (maps.app.goo.gl,
                          g.page/r/, or google.com).
                        </p>
                      )}
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-stone-100 dark:border-stone-800">
                      <MotionButton
                        variant="ghost"
                        size="sm"
                        disabled={savingField === 'googleReviewUrl'}
                        onClick={() => {
                          setGoogleReviewUrl(savedSettings?.googleReviewUrl || '');
                          setIsEditingGoogleReview(false);
                        }}
                        className="px-3 py-1.5 text-xs text-stone-600 dark:text-stone-400"
                      >
                        Cancel
                      </MotionButton>
                      <MotionButton
                        variant="primary"
                        size="sm"
                        disabled={!isGoogleDirty || savingField === 'googleReviewUrl'}
                        isLoading={savingField === 'googleReviewUrl'}
                        onClick={handleSaveGoogleReview}
                        className="px-3.5 py-1.5 text-xs"
                      >
                        Save
                      </MotionButton>
                    </div>
                  </div>
                )}

                {/* Policy Invariant Banner */}
                <div className="p-3.5 rounded-xl bg-stone-50/80 dark:bg-stone-950/60 border border-stone-200/70 dark:border-stone-800 text-[11px] text-stone-600 dark:text-stone-300 leading-relaxed">
                  <strong>Google Policy Compliance:</strong> Reviews are completely un-gated. The
                  review button redirects straight to Google with no intermediaries or incentives.
                </div>
              </div>
            </div>
          </SlideUp>
        ) : (
          <SlideUp delay={100}>
            <ModuleLockedCard
              moduleKey="reviews"
              compact
              title="Google Review Integration Locked"
              description="Add the Google Reviews Booster module to configure your Google Maps review link and diner review prompt."
            />
          </SlideUp>
        )}

        {/* Section 3: Tip Presets & Bounds */}
        {tippingAllowed ? (
          <SlideUp delay={150}>
            <div className="p-6 rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs shadow-2xs space-y-5 hover:shadow-xs transition-all duration-200">
              <div className="border-b border-stone-100 dark:border-stone-800 pb-3">
                <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                  tip presets & bounds
                </h3>
                <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                  Configure quick-pick chip amounts (1-6 chips) and operational limits in Indian
                  Rupees (INR).
                </p>
              </div>

              {/* Field 4: Quick-Pick Chips */}
              <div className="space-y-3">
                {!isEditingTipPresets ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-stone-200/70 dark:border-stone-800 bg-stone-50/40 dark:bg-stone-950/50">
                    <div>
                      <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400 block uppercase tracking-wider mb-2">
                        Quick-Pick Tip Chips (INR)
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {tipPresets.map((preset) => (
                          <span
                            key={preset}
                            className="inline-flex items-center px-3 py-1.5 rounded-xl bg-stone-100 dark:bg-stone-800 border border-stone-200/70 dark:border-stone-700 text-xs font-semibold text-stone-800 dark:text-stone-200 shadow-2xs"
                          >
                            ₹{preset}
                          </span>
                        ))}
                      </div>
                    </div>
                    <MotionButton
                      variant="outline"
                      size="sm"
                      onClick={() => setIsEditingTipPresets(true)}
                      className="px-3 py-1.5 text-xs shrink-0 self-start sm:self-auto"
                    >
                      Edit
                    </MotionButton>
                  </div>
                ) : (
                  <div className="space-y-3 p-4 rounded-xl border border-stone-300/80 dark:border-stone-700 bg-white dark:bg-stone-950 shadow-2xs">
                    <div>
                      <label className="block text-xs font-medium text-stone-700 dark:text-stone-300 mb-2">
                        Quick-Pick Tip Chips (INR){' '}
                        <span className="text-[11px] text-stone-400 dark:text-stone-500 font-normal">
                          (1–6 chips)
                        </span>
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        {tipPresets.map((preset) => (
                          <div
                            key={preset}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-100 dark:bg-stone-800 border border-stone-200/70 dark:border-stone-700 text-xs font-semibold text-stone-800 dark:text-stone-200 shadow-2xs"
                          >
                            <span>₹{preset}</span>
                            <button
                              type="button"
                              onClick={() => handleRemovePreset(preset)}
                              aria-label={`Remove ₹${preset}`}
                              className="text-stone-400 dark:text-stone-500 hover:text-stone-700 dark:hover:text-stone-200 cursor-pointer"
                            >
                              <HugeiconsIcon
                                icon={Cancel01Icon}
                                className="w-3.5 h-3.5"
                                strokeWidth={1.5}
                              />
                            </button>
                          </div>
                        ))}

                        {tipPresets.length < 6 && (
                          <div className="inline-flex items-center gap-1.5">
                            <input
                              type="number"
                              min="1"
                              max="10000"
                              value={newPresetValue}
                              onChange={(e) => setNewPresetValue(e.target.value)}
                              placeholder="+ Add ₹"
                              className="w-24 px-2.5 py-1.5 text-xs rounded-xl border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 outline-none focus:border-stone-400 dark:focus:border-stone-500 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.04)] dark:focus:shadow-[0_0_0_3px_rgba(255,255,255,0.06)] transition-all duration-150"
                            />
                            <button
                              type="button"
                              onClick={handleAddPreset}
                              className="p-1.5 rounded-xl bg-stone-100 dark:bg-stone-800 hover:bg-stone-200 dark:hover:bg-stone-700 text-stone-700 dark:text-stone-200 transition-colors cursor-pointer"
                              title="Add chip"
                            >
                              <HugeiconsIcon
                                icon={Add01Icon}
                                className="w-3.5 h-3.5"
                                strokeWidth={1.5}
                              />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-stone-100 dark:border-stone-800">
                      <MotionButton
                        variant="ghost"
                        size="sm"
                        disabled={savingField === 'tipPresets'}
                        onClick={() => {
                          setTipPresets(savedSettings?.tipPresets || [20, 50, 100, 200]);
                          setNewPresetValue('');
                          setIsEditingTipPresets(false);
                        }}
                        className="px-3 py-1.5 text-xs text-stone-600 dark:text-stone-400"
                      >
                        Cancel
                      </MotionButton>
                      <MotionButton
                        variant="primary"
                        size="sm"
                        disabled={!isPresetsDirty || savingField === 'tipPresets'}
                        isLoading={savingField === 'tipPresets'}
                        onClick={handleSavePresets}
                        className="px-3.5 py-1.5 text-xs"
                      >
                        Save
                      </MotionButton>
                    </div>
                  </div>
                )}
              </div>

              {/* Field 5: Min and Max Limits */}
              <div className="pt-2">
                {!isEditingTipBounds ? (
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-4 rounded-xl border border-stone-200/70 dark:border-stone-800 bg-stone-50/40 dark:bg-stone-950/50">
                    <div>
                      <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400 block uppercase tracking-wider">
                        Tipping Limits (INR)
                      </span>
                      <span className="text-sm font-semibold text-stone-900 dark:text-stone-100 mt-0.5 block">
                        Min: ₹{minTipInr} · Max: ₹{maxTipInr}
                      </span>
                    </div>
                    <MotionButton
                      variant="outline"
                      size="sm"
                      onClick={() => setIsEditingTipBounds(true)}
                      className="px-3 py-1.5 text-xs shrink-0 self-start sm:self-auto"
                    >
                      Edit
                    </MotionButton>
                  </div>
                ) : (
                  <div className="space-y-3 p-4 rounded-xl border border-stone-300/80 dark:border-stone-700 bg-white dark:bg-stone-950 shadow-2xs">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                          Minimum Tip (INR)
                        </label>
                        <div className="relative">
                          <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-xs text-stone-400 dark:text-stone-500">
                            ₹
                          </span>
                          <input
                            type="number"
                            min="1"
                            max={maxTipInr}
                            required
                            value={minTipInr}
                            onChange={(e) => setMinTipInr(parseInt(e.target.value, 10) || 1)}
                            className="w-full pl-7 pr-3 py-2 rounded-xl text-xs border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 outline-none focus:border-stone-400 dark:focus:border-stone-500 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.04)] dark:focus:shadow-[0_0_0_3px_rgba(255,255,255,0.06)] transition-all duration-150"
                          />
                        </div>
                      </div>

                      <div className="space-y-1">
                        <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                          Maximum Tip (INR)
                        </label>
                        <div className="relative">
                          <span className="absolute inset-y-0 left-0 pl-3 flex items-center text-xs text-stone-400 dark:text-stone-500">
                            ₹
                          </span>
                          <input
                            type="number"
                            min={minTipInr}
                            max="50000"
                            required
                            value={maxTipInr}
                            onChange={(e) => setMaxTipInr(parseInt(e.target.value, 10) || 10000)}
                            className="w-full pl-7 pr-3 py-2 rounded-xl text-xs border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-900 text-stone-900 dark:text-stone-100 outline-none focus:border-stone-400 dark:focus:border-stone-500 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.04)] dark:focus:shadow-[0_0_0_3px_rgba(255,255,255,0.06)] transition-all duration-150"
                          />
                        </div>
                      </div>
                    </div>
                    {minTipInr > maxTipInr && (
                      <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                        Minimum tip cannot exceed maximum tip.
                      </p>
                    )}
                    <div className="flex items-center justify-end gap-2 pt-1 border-t border-stone-100 dark:border-stone-800">
                      <MotionButton
                        variant="ghost"
                        size="sm"
                        disabled={savingField === 'tipBounds'}
                        onClick={() => {
                          setMinTipInr(savedSettings?.minTipInr || 10);
                          setMaxTipInr(savedSettings?.maxTipInr || 5000);
                          setIsEditingTipBounds(false);
                        }}
                        className="px-3 py-1.5 text-xs text-stone-600 dark:text-stone-400"
                      >
                        Cancel
                      </MotionButton>
                      <MotionButton
                        variant="primary"
                        size="sm"
                        disabled={!isBoundsDirty || savingField === 'tipBounds'}
                        isLoading={savingField === 'tipBounds'}
                        onClick={handleSaveBounds}
                        className="px-3.5 py-1.5 text-xs"
                      >
                        Save
                      </MotionButton>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </SlideUp>
        ) : (
          <SlideUp delay={150}>
            <ModuleLockedCard
              moduleKey="tipping"
              compact
              title="Tip Presets & Bounds Locked"
              description="Add Direct UPI Tipping to configure quick-pick tip chips and min/max tipping amounts."
            />
          </SlideUp>
        )}

        {/* Section 5: Guest Experience Controls */}
        <SlideUp delay={250}>
          <div className="p-6 rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs shadow-2xs space-y-4 hover:shadow-xs transition-all duration-200">
            <div className="border-b border-stone-100 dark:border-stone-800 pb-3">
              <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                guest experience controls
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Enable or disable specific capabilities presented to diners when scanning table QR
                codes.
              </p>
            </div>

            <div className="space-y-3 pt-1">
              {(() => {
                const activeModules =
                  data?.subscription?.enabledModules ??
                  data?.restaurant?.enabledModules ??
                  restaurant?.enabledModules ??
                  user?.enabledModules;
                const hasExplicitModules = Array.isArray(activeModules);
                const isTippingEntitled = !hasExplicitModules || activeModules.includes('tipping');
                const isReviewsEntitled = !hasExplicitModules || activeModules.includes('reviews');

                return (
                  <>
                    {/* Tipping Option Toggle */}
                    <div className="flex flex-col p-4 rounded-xl border border-stone-200/70 dark:border-stone-800 bg-stone-50/40 dark:bg-stone-950/50">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                              Waitstaff Tipping Option
                            </span>
                            {isTippingEntitled ? (
                              <Badge variant={effectiveTippingEnabled ? 'success' : 'neutral'}>
                                {effectiveTippingEnabled ? 'ENABLED' : 'DISABLED'}
                              </Badge>
                            ) : (
                              <Badge variant="warning">NOT IN PLAN</Badge>
                            )}
                          </div>
                          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                            Shows tipping card and team roster to diners scanning table QR codes.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-label="Toggle waitstaff tipping option"
                          aria-checked={isTippingEntitled && effectiveTippingEnabled}
                          disabled={
                            !isTippingEntitled ||
                            !hasActiveStaff ||
                            savingField === 'tippingEnabled'
                          }
                          onClick={() => handleToggleTipping(!effectiveTippingEnabled)}
                          className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#FFE862] ${
                            !isTippingEntitled || !hasActiveStaff
                              ? 'bg-stone-200 dark:bg-stone-800 cursor-not-allowed opacity-60'
                              : effectiveTippingEnabled
                                ? 'bg-stone-900 dark:bg-[#FFE862] cursor-pointer'
                                : 'bg-stone-300 dark:bg-stone-700 cursor-pointer'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full shadow-sm ring-0 transition duration-200 ease-in-out ${
                              isTippingEntitled && effectiveTippingEnabled
                                ? 'translate-x-5 bg-white dark:bg-stone-950'
                                : 'translate-x-0 bg-white dark:bg-stone-200'
                            }`}
                          />
                        </button>
                      </div>
                      {!isTippingEntitled ? (
                        <p className="text-xs text-amber-800 dark:text-amber-300 font-medium mt-2 pt-2 border-t border-stone-200/50 dark:border-stone-800 flex items-center gap-1.5">
                          <span>Direct UPI Tipping is not included in your active plan.</span>
                          <Link
                            to="/onboarding/payment"
                            className="underline font-semibold hover:text-amber-950 dark:hover:text-amber-200"
                          >
                            Upgrade plan
                          </Link>
                        </p>
                      ) : (
                        !hasActiveStaff && (
                          <p className="text-xs text-amber-800 dark:text-amber-300 font-medium mt-2 pt-2 border-t border-stone-200/50 dark:border-stone-800 flex items-center gap-1.5">
                            <span>⚠️</span>
                            <span>
                              No active team members. Add at least one server in{' '}
                              <Link
                                to="/staff"
                                className="cursor-pointer underline font-semibold hover:text-amber-950 dark:hover:text-amber-200"
                              >
                                Staff Roster
                              </Link>{' '}
                              to enable tipping.
                            </span>
                          </p>
                        )
                      )}
                    </div>

                    {/* Review Option Toggle */}
                    <div className="flex flex-col p-4 rounded-xl border border-stone-200/70 dark:border-stone-800 bg-stone-50/40 dark:bg-stone-950/50">
                      <div className="flex items-center justify-between gap-4">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-stone-900 dark:text-stone-100">
                              Google Review Option
                            </span>
                            {isReviewsEntitled ? (
                              <Badge variant={effectiveReviewsEnabled ? 'success' : 'neutral'}>
                                {effectiveReviewsEnabled ? 'ENABLED' : 'DISABLED'}
                              </Badge>
                            ) : (
                              <Badge variant="warning">NOT IN PLAN</Badge>
                            )}
                          </div>
                          <p className="text-xs text-stone-500 dark:text-stone-400 mt-1">
                            Shows &quot;Review us&quot; card to diners scanning table QR codes.
                          </p>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-label="Toggle Google review option"
                          aria-checked={isReviewsEntitled && effectiveReviewsEnabled}
                          disabled={
                            !isReviewsEntitled || !hasReviewUrl || savingField === 'reviewsEnabled'
                          }
                          onClick={() => handleToggleReviews(!effectiveReviewsEnabled)}
                          className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none focus:ring-2 focus:ring-[#FFE862] ${
                            !isReviewsEntitled || !hasReviewUrl
                              ? 'bg-stone-200 dark:bg-stone-800 cursor-not-allowed opacity-60'
                              : effectiveReviewsEnabled
                                ? 'bg-stone-900 dark:bg-[#FFE862] cursor-pointer'
                                : 'bg-stone-300 dark:bg-stone-700 cursor-pointer'
                          }`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full shadow-sm ring-0 transition duration-200 ease-in-out ${
                              isReviewsEntitled && effectiveReviewsEnabled
                                ? 'translate-x-5 bg-white dark:bg-stone-950'
                                : 'translate-x-0 bg-white dark:bg-stone-200'
                            }`}
                          />
                        </button>
                      </div>
                      {!isReviewsEntitled ? (
                        <p className="text-xs text-amber-800 dark:text-amber-300 font-medium mt-2 pt-2 border-t border-stone-200/50 dark:border-stone-800 flex items-center gap-1.5">
                          <span>Google Reviews Booster is not included in your active plan.</span>
                          <Link
                            to="/onboarding/payment"
                            className="underline font-semibold hover:text-amber-950 dark:hover:text-amber-200"
                          >
                            Upgrade plan
                          </Link>
                        </p>
                      ) : (
                        !hasReviewUrl && (
                          <p className="text-xs text-amber-800 dark:text-amber-300 font-medium mt-2 pt-2 border-t border-stone-200/50 dark:border-stone-800 flex items-center gap-1.5">
                            <span>⚠️</span>
                            <span>
                              Google review link missing. Configure your review URL in{' '}
                              <button
                                type="button"
                                onClick={() => setIsEditingGoogleReview(true)}
                                className="underline font-semibold hover:text-amber-950 dark:hover:text-amber-200 cursor-pointer"
                              >
                                Brand & Profile
                              </button>{' '}
                              above to enable reviews.
                            </span>
                          </p>
                        )
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </SlideUp>

        {/* Section 6: Navigation Layout Style */}
        <SlideUp delay={300}>
          <div className="p-6 rounded-2xl border border-stone-200/70 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 backdrop-blur-xs shadow-2xs space-y-5 hover:shadow-xs transition-all duration-200">
            <div className="border-b border-stone-100 dark:border-stone-800 pb-3">
              <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                navigation layout
              </h3>
              <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                Choose the navigation style used across your restaurant admin workspace.
              </p>
            </div>

            <div
              role="radiogroup"
              aria-label="Admin navigation layout options"
              className="grid grid-cols-1 sm:grid-cols-2 gap-4"
            >
              {/* Option 1: Menu Pill (Default) */}
              <button
                type="button"
                role="radio"
                aria-checked={adminLayout === 'pill'}
                onClick={() => setAdminLayout('pill')}
                className={`text-left p-4 rounded-2xl border transition-all duration-150 space-y-3.5 cursor-pointer ${
                  adminLayout === 'pill'
                    ? 'bg-[#FAFAF9] dark:bg-stone-800/80 border-stone-900 dark:border-[#FFE862] ring-1 ring-stone-900 dark:ring-[#FFE862] shadow-xs'
                    : 'bg-white dark:bg-stone-950/60 border-stone-200/80 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 hover:bg-stone-50/50 dark:hover:bg-stone-900/60'
                }`}
              >
                {/* Graphical Miniature Wireframe: Top Header + Content + Floating Bottom Pill */}
                <div
                  aria-hidden="true"
                  className="h-32 rounded-xl border border-stone-200/80 dark:border-stone-800 bg-stone-100/90 dark:bg-stone-950 p-2.5 flex flex-col justify-between relative overflow-hidden"
                >
                  {/* Mini top header */}
                  <div className="h-4 rounded-md bg-white dark:bg-stone-900 border border-stone-200/80 dark:border-stone-800 px-2 flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <span className="w-5 h-1.5 rounded-full bg-stone-800 dark:bg-stone-200 inline-block" />
                      <span className="w-3 h-1.5 rounded-sm bg-stone-300 dark:bg-stone-700 inline-block" />
                    </div>
                    <span className="w-2.5 h-2.5 rounded-full bg-stone-300 dark:bg-stone-700 inline-block" />
                  </div>

                  {/* Mini workspace grid */}
                  <div className="grid grid-cols-3 gap-1.5 my-1">
                    <div className="h-6 rounded-md bg-white dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800" />
                    <div className="h-6 rounded-md bg-white dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800" />
                    <div className="h-6 rounded-md bg-white dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800" />
                  </div>

                  {/* Mini bottom floating pill */}
                  <div className="flex items-center justify-center pt-0.5">
                    <div className="w-24 h-5 rounded-full bg-[#FFE862] border border-amber-400/80 shadow-xs px-2.5 flex items-center justify-between">
                      <span className="w-7 h-1.5 rounded-full bg-stone-900 inline-block" />
                      <span className="flex flex-col gap-0.5">
                        <span className="w-2.5 h-0.5 rounded-full bg-stone-900 block" />
                        <span className="w-2.5 h-0.5 rounded-full bg-stone-900 block" />
                      </span>
                    </div>
                  </div>
                </div>

                {/* Label & Selection Indicator */}
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                        Menu Pill
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-stone-100 dark:bg-stone-800 text-stone-700 dark:text-stone-300 border border-stone-200/80 dark:border-stone-700">
                        Default
                      </span>
                    </div>
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 leading-relaxed">
                      Floating bottom pill switcher that keeps full horizontal space for tables and
                      charts.
                    </p>
                  </div>

                  <div
                    className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${
                      adminLayout === 'pill'
                        ? 'bg-stone-900 dark:bg-[#FFE862] border-stone-900 dark:border-[#FFE862] text-white dark:text-stone-950'
                        : 'bg-white dark:bg-stone-900 border-stone-300 dark:border-stone-700'
                    }`}
                  >
                    {adminLayout === 'pill' && (
                      <HugeiconsIcon icon={Tick01Icon} className="w-2.5 h-2.5" />
                    )}
                  </div>
                </div>
              </button>

              {/* Option 2: Sidebar */}
              <button
                type="button"
                role="radio"
                aria-checked={adminLayout === 'sidebar'}
                onClick={() => setAdminLayout('sidebar')}
                className={`text-left p-4 rounded-2xl border transition-all duration-150 space-y-3.5 cursor-pointer ${
                  adminLayout === 'sidebar'
                    ? 'bg-[#FAFAF9] dark:bg-stone-800/80 border-stone-900 dark:border-[#FFE862] ring-1 ring-stone-900 dark:ring-[#FFE862] shadow-xs'
                    : 'bg-white dark:bg-stone-950/60 border-stone-200/80 dark:border-stone-800 hover:border-stone-300 dark:hover:border-stone-700 hover:bg-stone-50/50 dark:hover:bg-stone-900/60'
                }`}
              >
                {/* Graphical Miniature Wireframe: Docked Opened Menu Pill Left + Log Out Below */}
                <div
                  aria-hidden="true"
                  className="h-32 rounded-xl border border-stone-200/80 dark:border-stone-800 bg-stone-100/90 dark:bg-stone-950 p-2.5 flex gap-2 relative overflow-hidden"
                >
                  {/* Mini left dark opened-pill card + clean Log Out at bottom */}
                  <div className="w-16 flex flex-col justify-between gap-1.5 shrink-0">
                    <div className="rounded-xl bg-[#242424] border border-transparent dark:border-stone-800 px-1.5 py-2 flex flex-col items-center justify-center gap-1 shadow-xs">
                      <div className="h-1.5 w-9 rounded-full bg-[#FFE862]" />
                      <div className="h-1.5 w-10 rounded-full bg-stone-500/75" />
                      <div className="h-1.5 w-8 rounded-full bg-stone-500/75" />
                      <div className="h-1.5 w-9 rounded-full bg-stone-500/75" />
                    </div>
                    <div className="h-3 rounded-lg flex items-center justify-center">
                      <div className="h-1 w-6 rounded-full bg-rose-400/90" />
                    </div>
                  </div>

                  {/* Mini content pane */}
                  <div className="flex-1 flex flex-col justify-between gap-1.5 min-w-0">
                    <div className="h-3 w-20 rounded bg-stone-300/80 dark:bg-stone-800" />
                    <div className="grid grid-cols-2 gap-1.5">
                      <div className="h-6 rounded-md bg-white dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800" />
                      <div className="h-6 rounded-md bg-white dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800" />
                    </div>
                    <div className="flex-1 rounded-md bg-white dark:bg-stone-900 border border-stone-200/70 dark:border-stone-800" />
                  </div>
                </div>

                {/* Label & Selection Indicator */}
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                        Sidebar
                      </span>
                    </div>
                    <p className="text-xs text-stone-500 dark:text-stone-400 mt-1 leading-relaxed">
                      Docked opened-menu rail on the left with a matching Log Out pill tucked below.
                    </p>
                  </div>

                  <div
                    className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 mt-0.5 ${
                      adminLayout === 'sidebar'
                        ? 'bg-stone-900 dark:bg-[#FFE862] border-stone-900 dark:border-[#FFE862] text-white dark:text-stone-950'
                        : 'bg-white dark:bg-stone-900 border-stone-300 dark:border-stone-700'
                    }`}
                  >
                    {adminLayout === 'sidebar' && (
                      <HugeiconsIcon icon={Tick01Icon} className="w-2.5 h-2.5" />
                    )}
                  </div>
                </div>
              </button>
            </div>

            <div className="pt-3 border-t border-stone-100 dark:border-stone-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-stone-500 dark:text-stone-400">
                Active layout:{' '}
                <span className="font-semibold text-stone-800 dark:text-stone-200">
                  {savedAdminLayout === 'sidebar' ? 'Sidebar' : 'Menu Pill'}
                </span>
              </p>
              <div className="flex items-center justify-end gap-2">
                {isLayoutDirty && (
                  <MotionButton
                    variant="outline"
                    size="sm"
                    disabled={savingField === 'adminLayout'}
                    onClick={() => setAdminLayout(savedAdminLayout)}
                  >
                    Cancel
                  </MotionButton>
                )}
                <MotionButton
                  variant="primary"
                  size="sm"
                  onClick={handleSaveLayout}
                  disabled={!isLayoutDirty || savingField === 'adminLayout'}
                  isLoading={savingField === 'adminLayout'}
                >
                  Save Layout
                </MotionButton>
              </div>
            </div>
          </div>
        </SlideUp>
      </div>

      {/* Whitespark-Style Google Review Link Generator Modal */}
      {isGeneratorOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-stone-900/60 dark:bg-black/75 backdrop-blur-sm animate-fade-in">
            <div className="w-full max-w-lg bg-white/95 dark:bg-stone-900/95 backdrop-blur-md rounded-3xl border border-stone-200/80 dark:border-stone-800 shadow-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
              {/* Modal Header */}
              <div className="flex items-center justify-between border-b border-stone-100 dark:border-stone-800 pb-3">
                <div>
                  <h3 className="text-base font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                    generate google review link
                  </h3>
                  <p className="text-xs text-stone-500 dark:text-stone-400 mt-0.5">
                    Find your restaurant on Google Maps to generate a direct 5-star review link.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setIsGeneratorOpen(false)}
                  aria-label="Close generator modal"
                  className="text-stone-400 dark:text-stone-500 hover:text-stone-600 dark:hover:text-stone-200 p-1 cursor-pointer"
                >
                  <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" strokeWidth={1.5} />
                </button>
              </div>

              {/* Search Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void executePlacesSearch(searchQuery);
                }}
                className="space-y-2"
              >
                <label className="block text-xs font-medium text-stone-700 dark:text-stone-300">
                  Search Establishment, Paste Maps Link or Place ID
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      ref={searchInputRef}
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="e.g. The Bombay Canteen, maps.app.goo.gl/... or Place ID (ChIJ...)"
                      className="w-full px-3.5 py-2 pl-9 rounded-xl text-xs border border-stone-200 dark:border-stone-700 bg-white dark:bg-stone-950 text-stone-900 dark:text-stone-100 placeholder:text-stone-400 dark:placeholder:text-stone-500 focus:border-stone-400 dark:focus:border-stone-500 focus:shadow-[0_0_0_3px_rgba(0,0,0,0.04)] dark:focus:shadow-[0_0_0_3px_rgba(255,255,255,0.06)] outline-none"
                    />
                    <HugeiconsIcon
                      icon={Search01Icon}
                      className="w-4 h-4 text-stone-400 dark:text-stone-500 absolute left-3 top-2.5"
                      strokeWidth={1.5}
                    />
                  </div>
                  <MotionButton
                    variant="primary"
                    size="sm"
                    type="submit"
                    isLoading={isSearchingPlaces}
                    className="px-4 py-2 text-xs shrink-0"
                  >
                    Search
                  </MotionButton>
                </div>
              </form>

              {/* Instructions when no search has been performed yet */}
              {!selectedPlace && searchResults.length === 0 && !searchError && (
                <div className="p-3.5 rounded-2xl bg-stone-50 dark:bg-stone-950/60 border border-stone-200/80 dark:border-stone-800 space-y-2 text-xs text-stone-600 dark:text-stone-300">
                  <span className="font-semibold text-stone-900 dark:text-stone-100 block text-[11px] uppercase tracking-wider">
                    How to generate your official review link
                  </span>
                  <ul className="space-y-1.5 list-disc list-inside text-stone-600 dark:text-stone-300 text-[11px]">
                    <li>
                      <span className="font-medium text-stone-800 dark:text-stone-100">
                        Type Business Name:
                      </span>{' '}
                      Type your establishment name above to search Google Maps.
                    </li>
                    <li>
                      <span className="font-medium text-stone-800 dark:text-stone-100">
                        Google Maps Share Link:
                      </span>{' '}
                      Paste your{' '}
                      <code className="bg-white dark:bg-stone-900 px-1 py-0.5 rounded border border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-200 font-mono text-[10px]">
                        maps.app.goo.gl
                      </code>{' '}
                      or Maps link.
                    </li>
                    <li>
                      <span className="font-medium text-stone-800 dark:text-stone-100">
                        Google Place ID:
                      </span>{' '}
                      Paste your Place ID directly (starts with{' '}
                      <code className="bg-white dark:bg-stone-900 px-1 py-0.5 rounded border border-stone-200 dark:border-stone-700 text-stone-800 dark:text-stone-200 font-mono text-[10px]">
                        ChIJ...
                      </code>
                      ).
                    </li>
                  </ul>
                </div>
              )}

              {/* Search Error */}
              {searchError && (
                <p className="text-xs text-rose-600 dark:text-rose-300 bg-rose-50/50 dark:bg-rose-950/40 p-2.5 rounded-xl border border-rose-100 dark:border-rose-900/60">
                  {searchError}
                </p>
              )}

              {/* Results List */}
              {searchResults.length > 0 && (
                <div className="space-y-2">
                  <span className="text-[11px] font-medium text-stone-500 dark:text-stone-400 uppercase tracking-wider block">
                    Top Matching Locations ({Math.min(searchResults.length, 5)})
                  </span>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
                    {searchResults.slice(0, 5).map((result) => {
                      const isSelected = selectedPlace?.placeId === result.placeId;
                      return (
                        <button
                          key={result.placeId}
                          type="button"
                          onClick={() => setSelectedPlace(result)}
                          className={`w-full text-left p-3 rounded-xl border transition-all cursor-pointer flex items-start gap-3 ${
                            isSelected
                              ? 'border-stone-900 dark:border-[#FFE862] bg-stone-50 dark:bg-stone-800/80 shadow-2xs ring-1 ring-stone-900 dark:ring-[#FFE862]'
                              : 'border-stone-200/80 dark:border-stone-800 bg-white dark:bg-stone-950/60 hover:bg-stone-50/60 dark:hover:bg-stone-900'
                          }`}
                        >
                          <HugeiconsIcon
                            icon={Location01Icon}
                            className={`w-4 h-4 mt-0.5 shrink-0 ${isSelected ? 'text-stone-900 dark:text-[#FFE862]' : 'text-stone-400 dark:text-stone-500'}`}
                            strokeWidth={1.5}
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-xs font-semibold text-stone-900 dark:text-stone-100 truncate">
                              {result.name}
                            </p>
                            <p className="text-[11px] text-stone-500 dark:text-stone-400 truncate mt-0.5">
                              {result.address}
                            </p>
                            <span className="text-[10px] font-mono text-stone-400 dark:text-stone-500 mt-1 block">
                              Place ID: {result.placeId}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Selected Result Review URL Preview & Actions */}
              {selectedPlace && (
                <div className="p-4 rounded-2xl border border-stone-200 dark:border-stone-800 bg-stone-50/70 dark:bg-stone-950/60 space-y-3">
                  <div className="space-y-1">
                    <span className="text-[11px] font-semibold text-stone-700 dark:text-stone-300 uppercase tracking-wider block">
                      Generated Google Review URL
                    </span>
                    <p className="text-xs font-mono text-stone-900 dark:text-stone-100 break-all bg-white dark:bg-stone-900 p-2.5 rounded-xl border border-stone-200 dark:border-stone-700">
                      {selectedPlace.reviewUrl}
                    </p>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <a
                      href={selectedPlace.reviewUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="cursor-pointer inline-flex items-center gap-1 text-xs text-stone-600 dark:text-stone-300 hover:text-stone-950 dark:hover:text-white font-medium underline underline-offset-2"
                    >
                      <span>Test Review Link</span>
                      <HugeiconsIcon
                        icon={ArrowUpRight01Icon}
                        className="w-3.5 h-3.5"
                        strokeWidth={1.5}
                      />
                    </a>
                    <MotionButton
                      variant="primary"
                      size="sm"
                      isLoading={savingField === 'googleReviewUrl'}
                      onClick={() => handleApplyGeneratedReviewUrl(selectedPlace.reviewUrl)}
                      className="px-4 py-2 text-xs"
                    >
                      Save & Enable Reviews
                    </MotionButton>
                  </div>
                </div>
              )}

              {/* Helper footer */}
              <div className="pt-2 border-t border-stone-100 dark:border-stone-800 flex items-center justify-between text-[11px] text-stone-500 dark:text-stone-400">
                <span>
                  Need manual Place ID?{' '}
                  <a
                    href="https://developers.google.com/maps/documentation/javascript/examples/places-placeid-finder"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="cursor-pointer text-stone-800 dark:text-stone-200 hover:underline inline-flex items-center gap-0.5 font-medium"
                  >
                    Open Google Place ID Finder
                    <HugeiconsIcon
                      icon={ArrowUpRight01Icon}
                      className="w-3 h-3"
                      strokeWidth={1.5}
                    />
                  </a>
                </span>
                <button
                  type="button"
                  onClick={() => setIsGeneratorOpen(false)}
                  className="text-xs text-stone-500 dark:text-stone-400 hover:text-stone-800 dark:hover:text-stone-100 font-medium cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
