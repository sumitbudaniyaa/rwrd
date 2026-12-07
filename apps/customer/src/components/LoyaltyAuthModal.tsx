import React, { useEffect, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Award01Icon,
  Cancel01Icon,
  CheckmarkCircle02Icon,
  Delete02Icon,
  GiftIcon,
  LockPasswordIcon,
  Logout01Icon,
  Shield01Icon,
  SmartPhone01Icon,
  SparklesIcon,
} from '@hugeicons/core-free-icons';
import {
  DPDP_LOYALTY_CONSENT_VERSION,
  formatPaiseInr,
  type LoyaltyRewardDTO,
} from '@tiptable/shared';
import { useToast } from '@tiptable/ui';
import { useDinerLoyalty } from '../context/DinerLoyaltyContext.js';
import { useRestaurant } from '../context/RestaurantContext.js';
import { ApiError, api } from '../services/api.js';

function formatRewardBadge(reward: LoyaltyRewardDTO): string {
  if (reward.rewardType === 'fixed_discount' && reward.discountPaise) {
    return `${formatPaiseInr(reward.discountPaise)} off`;
  }
  if (reward.rewardType === 'percent_discount' && reward.discountPercent) {
    const cap =
      reward.maxDiscountPaise && reward.maxDiscountPaise > 0
        ? ` (max ${formatPaiseInr(reward.maxDiscountPaise)})`
        : '';
    return `${reward.discountPercent}% off${cap}`;
  }
  if (reward.rewardType === 'free_item') {
    return `Free ${reward.freeMenuItemName ?? 'dish'}`;
  }
  return `${reward.pointsCost} pts`;
}

export const LoyaltyAuthModal: React.FC = () => {
  const { restaurant, token } = useRestaurant();
  const {
    isModalOpen,
    closeModal,
    program,
    rewards,
    profile,
    favoriteMenuItemIds,
    setVerifiedSession,
    signOutDiner,
    eraseDinerProfile,
  } = useDinerLoyalty();
  const toast = useToast();

  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [challengeId, setChallengeId] = useState('');
  const [phoneMasked, setPhoneMasked] = useState('');
  const [devOtpHint, setDevOtpHint] = useState<string | null>(null);
  const [otp, setOtp] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmErase, setConfirmErase] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (isModalOpen) {
      setErrorMessage(null);
      setConfirmErase(false);
    }
  }, [isModalOpen]);

  if (!isModalOpen || !restaurant || !program?.isEnabled) {
    return null;
  }

  const resetAuthForm = () => {
    setStep('phone');
    setChallengeId('');
    setOtp('');
    setDevOtpHint(null);
    setErrorMessage(null);
  };

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || submitting) return;

    if (!consentAccepted) {
      setErrorMessage('Please accept the DPDP Act 2023 consent notice before verifying.');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await api.requestLoyaltyOtp({
        token,
        phone,
        displayName: displayName.trim() ? displayName.trim() : null,
        consentAccepted: true,
        consentVersion: program.consentNoticeVersion || DPDP_LOYALTY_CONSENT_VERSION,
      });

      setChallengeId(res.challengeId);
      setPhoneMasked(res.phoneMasked);
      setDevOtpHint(res.devOtpHint ?? null);
      setStep('otp');
      toast.success('OTP sent', `Enter the 6-digit code sent to ${res.phoneMasked}`);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.problem.detail || err.message
          : err instanceof Error
            ? err.message
            : 'Unable to send verification code right now.';
      setErrorMessage(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !challengeId || submitting) return;

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await api.verifyLoyaltyOtp({
        token,
        challengeId,
        otp: otp.trim(),
        displayName: displayName.trim() ? displayName.trim() : null,
        ...(favoriteMenuItemIds.length > 0 ? { syncFavoriteMenuItemIds: favoriteMenuItemIds } : {}),
      });

      setVerifiedSession(res.dinerToken, res.profile);
      resetAuthForm();
      toast.success(
        res.isNewEnrollment ? 'Loyalty rewards unlocked' : 'Welcome back',
        `Balance: ${res.profile.pointsBalance.toLocaleString('en-IN')} pts`,
      );
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.problem.detail || err.message
          : 'Verification failed. Check the 6-digit OTP and try again.';
      setErrorMessage(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleErase = async () => {
    if (submitting) return;
    setSubmitting(true);
    setErrorMessage(null);
    try {
      await eraseDinerProfile();
      setConsentAccepted(false);
      setOtp('');
      setChallengeId('');
      setStep('phone');
      setConfirmErase(false);
      closeModal();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Unable to erase loyalty profile');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-stone-900/45 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="loyalty-modal-title"
    >
      <div className="w-full max-w-[420px] max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-3xl bg-[#FAFAF9] border border-stone-200 shadow-xl overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 bg-white border-b border-stone-200/70 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#FFE862]/35 border border-[#FFE862] flex items-center justify-center text-stone-900 shrink-0">
              <HugeiconsIcon icon={Award01Icon} className="w-5 h-5" strokeWidth={1.5} />
            </div>
            <div className="min-w-0">
              <h2
                id="loyalty-modal-title"
                className="font-serif text-lg font-medium text-stone-900 leading-tight truncate"
              >
                {restaurant.name} Perks
              </h2>
              <p className="text-[11px] text-stone-500">
                Earn {program.pointsPer100Inr} pts per ₹100 • Opt-in only
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeModal}
            aria-label="Close loyalty drawer"
            className="w-8 h-8 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center cursor-pointer"
          >
            <HugeiconsIcon icon={Cancel01Icon} className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {profile ? (
            <>
              {/* Verified Diner Wallet */}
              <div className="rounded-2xl bg-stone-900 text-white p-4 space-y-3 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[11px] uppercase tracking-wider text-stone-300 font-medium">
                      Verified Loyalty Wallet
                    </p>
                    <p className="text-2xl font-semibold tracking-tight mt-0.5 text-[#FFE862]">
                      {profile.pointsBalance.toLocaleString('en-IN')} pts
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/10 text-[11px] text-stone-100">
                    <HugeiconsIcon
                      icon={CheckmarkCircle02Icon}
                      className="w-3.5 h-3.5 text-[#FFE862]"
                      strokeWidth={1.5}
                    />
                    {profile.phoneMasked}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/10 text-[11px]">
                  <div>
                    <p className="text-stone-400">Earned</p>
                    <p className="font-semibold text-white">
                      {profile.lifetimePointsEarned.toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div>
                    <p className="text-stone-400">Redeemed</p>
                    <p className="font-semibold text-white">
                      {profile.lifetimePointsRedeemed.toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div>
                    <p className="text-stone-400">Visits</p>
                    <p className="font-semibold text-white">{profile.visitCount}</p>
                  </div>
                </div>
              </div>

              {/* Redeemable Perks */}
              <div className="space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-600">
                  Redeemable Perks at Checkout
                </p>
                {rewards.length === 0 ? (
                  <p className="text-xs text-stone-500 rounded-2xl bg-white border border-stone-200/80 p-3.5">
                    Keep ordering to unlock upcoming rewards from {restaurant.name}.
                  </p>
                ) : (
                  <div className="space-y-2">
                    {rewards.map((reward) => {
                      const unlocked = profile.pointsBalance >= reward.pointsCost;
                      return (
                        <div
                          key={reward.id}
                          className="rounded-2xl bg-white border border-stone-200/80 p-3 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-stone-900 truncate">
                              {reward.title}
                            </p>
                            <p className="text-[11px] text-stone-500 mt-0.5">
                              {formatRewardBadge(reward)}
                              {reward.minOrderPaise > 0
                                ? ` • Min ${formatPaiseInr(reward.minOrderPaise)}`
                                : ''}
                            </p>
                          </div>
                          <span
                            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 ${
                              unlocked
                                ? 'bg-[#FFE862]/40 text-stone-900'
                                : 'bg-stone-100 text-stone-500'
                            }`}
                          >
                            {unlocked
                              ? `Use (${reward.pointsCost} pts)`
                              : `Need ${reward.pointsCost - profile.pointsBalance} more`}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Recent Activity */}
              {profile.recentTransactions.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-600">
                    Recent Points Activity
                  </p>
                  <div className="rounded-2xl bg-white border border-stone-200/80 divide-y divide-stone-100">
                    {profile.recentTransactions.slice(0, 6).map((tx) => (
                      <div
                        key={tx.id}
                        className="p-3 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <p className="text-stone-800 truncate">{tx.description}</p>
                          <p className="text-[10px] text-stone-400">
                            {new Date(tx.createdAt).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                            })}
                          </p>
                        </div>
                        <span
                          className={`font-semibold shrink-0 ${
                            tx.pointsDelta >= 0 ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {tx.pointsDelta >= 0 ? `+${tx.pointsDelta}` : tx.pointsDelta} pts
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Privacy & DPDP Controls */}
              <div className="rounded-2xl bg-white border border-stone-200/80 p-3.5 space-y-3">
                <div className="flex items-start gap-2 text-[11px] text-stone-500">
                  <HugeiconsIcon
                    icon={Shield01Icon}
                    className="w-4 h-4 text-stone-600 shrink-0 mt-0.5"
                    strokeWidth={1.5}
                  />
                  <span>
                    DPDP Act 2023 consent recorded ({profile.dpdpConsentVersion}) strictly for{' '}
                    {restaurant.name}. Zero cross-restaurant tracking.
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      signOutDiner();
                      closeModal();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-stone-200 text-xs font-medium text-stone-700 hover:bg-stone-50 cursor-pointer"
                  >
                    <HugeiconsIcon icon={Logout01Icon} className="w-3.5 h-3.5" strokeWidth={1.5} />
                    <span>Sign Out</span>
                  </button>

                  {!confirmErase ? (
                    <button
                      type="button"
                      onClick={() => setConfirmErase(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-rose-200 text-xs font-medium text-rose-700 hover:bg-rose-50 cursor-pointer"
                    >
                      <HugeiconsIcon
                        icon={Delete02Icon}
                        className="w-3.5 h-3.5"
                        strokeWidth={1.5}
                      />
                      <span>Erase My Data</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleErase}
                      disabled={submitting}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 cursor-pointer"
                    >
                      {submitting ? 'Erasing...' : 'Confirm Permanent Erase'}
                    </button>
                  )}
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Program Promo + Rewards Preview */}
              <div className="rounded-2xl bg-white border border-stone-200/80 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-stone-900">
                  <HugeiconsIcon
                    icon={SparklesIcon}
                    className="w-4 h-4 text-amber-600"
                    strokeWidth={1.5}
                  />
                  <p className="text-xs font-semibold">
                    {program.welcomeBonusPoints > 0
                      ? `Get +${program.welcomeBonusPoints} welcome points on first opt-in`
                      : `Earn ${program.pointsPer100Inr} points per ₹100 spent`}
                  </p>
                </div>
                {rewards.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {rewards.slice(0, 4).map((r) => (
                      <span
                        key={r.id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FAFAF9] border border-stone-200 text-[11px] text-stone-700"
                      >
                        <HugeiconsIcon
                          icon={GiftIcon}
                          className="w-3 h-3 text-stone-600"
                          strokeWidth={1.5}
                        />
                        {r.title} ({r.pointsCost} pts)
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {step === 'phone' ? (
                <form onSubmit={handleRequestOtp} className="space-y-3">
                  <div>
                    <label
                      htmlFor="loyalty-phone-input"
                      className="block text-[11px] font-semibold text-stone-700 mb-1"
                    >
                      Mobile Number (for OTP)
                    </label>
                    <div className="relative">
                      <HugeiconsIcon
                        icon={SmartPhone01Icon}
                        className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2"
                        strokeWidth={1.5}
                      />
                      <input
                        id="loyalty-phone-input"
                        type="tel"
                        required
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="9876543210 or +919876543210"
                        className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-stone-200 text-xs text-stone-900 placeholder:text-stone-400 focus:border-stone-900"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="loyalty-name-input"
                      className="block text-[11px] font-semibold text-stone-700 mb-1"
                    >
                      Your First Name (optional)
                    </label>
                    <input
                      id="loyalty-name-input"
                      type="text"
                      maxLength={100}
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. Meera"
                      className="w-full px-3 py-2.5 rounded-xl bg-white border border-stone-200 text-xs text-stone-900 placeholder:text-stone-400 focus:border-stone-900"
                    />
                  </div>

                  <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-white border border-stone-200/90 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={consentAccepted}
                      onChange={(e) => setConsentAccepted(e.target.checked)}
                      className="mt-0.5 rounded border-stone-300 text-stone-900 focus:ring-stone-900"
                    />
                    <span className="text-[11px] leading-relaxed text-stone-600">
                      <strong className="text-stone-900">DPDP Act 2023 Consent:</strong> I opt in
                      for {restaurant.name} to store my encrypted phone number strictly for loyalty
                      points, perks, and saved favorites at this venue. I can erase it anytime.
                    </span>
                  </label>

                  {errorMessage && (
                    <p role="alert" className="text-xs text-rose-600 font-medium">
                      {errorMessage}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer transition-all"
                  >
                    {submitting ? 'Sending OTP...' : 'Send 6-Digit Verification OTP'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleVerifyOtp} className="space-y-3">
                  <div className="rounded-2xl bg-white border border-stone-200 p-3.5 text-xs text-stone-600">
                    Enter the 6-digit OTP sent to{' '}
                    <strong className="text-stone-900">{phoneMasked}</strong>.
                    {devOtpHint && (
                      <p className="mt-1.5 text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded-lg">
                        Dev OTP preview: <strong>{devOtpHint}</strong>
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="loyalty-otp-input"
                      className="block text-[11px] font-semibold text-stone-700 mb-1"
                    >
                      6-Digit Verification Code
                    </label>
                    <div className="relative">
                      <HugeiconsIcon
                        icon={LockPasswordIcon}
                        className="w-4 h-4 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2"
                        strokeWidth={1.5}
                      />
                      <input
                        id="loyalty-otp-input"
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={otp}
                        onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                        placeholder="000000"
                        className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-white border border-stone-200 text-sm tracking-[0.35em] font-mono text-stone-900 focus:border-stone-900"
                      />
                    </div>
                  </div>

                  {errorMessage && (
                    <p role="alert" className="text-xs text-rose-600 font-medium">
                      {errorMessage}
                    </p>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={resetAuthForm}
                      className="px-3.5 py-3 rounded-xl border border-stone-200 bg-white text-xs font-medium text-stone-700 cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={submitting || otp.length !== 6}
                      className="flex-1 py-3 rounded-xl bg-stone-900 hover:bg-stone-800 disabled:opacity-60 text-white text-xs font-semibold cursor-pointer transition-all"
                    >
                      {submitting ? 'Verifying...' : 'Verify & Unlock Perks'}
                    </button>
                  </div>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
