import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowRight01Icon, Key01Icon, LockKeyIcon, Mail01Icon } from '@hugeicons/core-free-icons';
import { ShiftPinLoginSchema } from '@tiptable/shared';
import { FadeIn, GlupLogo, useToast } from '@tiptable/ui';
import { unlockKdsAudio } from '../lib/sound.js';
import { useAuth } from '../context/AuthContext.js';
import { ApiError } from '../services/api.js';

export const LoginScreen: React.FC = () => {
  const { isAuthenticated, tempToken, loginByPin, login, verifyMfa, cancelMfa } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();

  const [mode, setMode] = useState<'pin' | 'email'>('pin');
  const [restaurantSlug, setRestaurantSlug] = useState<string>(() => {
    try {
      return localStorage.getItem('tiptable_kitchen_slug') || '';
    } catch {
      return '';
    }
  });
  const [identifier, setIdentifier] = useState('');
  const [pin, setPin] = useState('');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const parsed = ShiftPinLoginSchema.safeParse({ restaurantSlug, identifier, pin });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message || 'Enter restaurant slug, staff code, and PIN');
      return;
    }

    unlockKdsAudio();
    setIsSubmitting(true);
    try {
      await loginByPin(parsed.data);
      toast.success('Kitchen Shift Started', 'Live KOT display connected');
      navigate('/', { replace: true });
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.problem.detail
          : err instanceof Error
            ? err.message
            : 'Invalid shift credentials';
      setErrorMsg(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    unlockKdsAudio();
    setIsSubmitting(true);
    try {
      const res = await login(email.trim(), password);
      if (!res.mfaRequired) {
        toast.success('Signed In', 'Welcome to Kitchen Display');
        navigate('/', { replace: true });
      }
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.problem.detail
          : err instanceof Error
            ? err.message
            : 'Invalid email or password';
      setErrorMsg(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setIsSubmitting(true);
    try {
      await verifyMfa(mfaCode.trim(), false);
      navigate('/', { replace: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid verification code');
    } finally {
      setIsSubmitting(false);
    }
  };

  const appendPinDigit = (digit: string) => {
    if (pin.length < 6) {
      setPin((prev) => `${prev}${digit}`);
    }
  };

  if (tempToken) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 p-4 text-slate-100">
        <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
          <div className="text-center space-y-1">
            <div className="flex justify-center">
              <GlupLogo size="md" className="text-white" />
            </div>
            <h1 className="text-lg font-semibold text-white pt-2">Two-Factor Verification</h1>
            <p className="text-xs text-slate-400">Enter your 6-digit authenticator code</p>
          </div>
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}
          <form onSubmit={(e) => void handleMfaSubmit(e)} className="space-y-4">
            <input
              type="text"
              inputMode="numeric"
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              placeholder="123456"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 bg-slate-950 text-white text-center text-lg tracking-widest font-mono"
              required
            />
            <div className="flex gap-2">
              <button
                type="button"
                onClick={cancelMfa}
                className="flex-1 py-2.5 rounded-xl border border-slate-700 text-xs font-semibold text-slate-300"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="flex-1 py-2.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold"
              >
                {isSubmitting ? 'Verifying...' : 'Verify'}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 p-4 text-slate-100">
      <FadeIn className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-2xl p-6 space-y-5">
        <div className="text-center space-y-1">
          <div className="flex justify-center">
            <GlupLogo size="md" className="text-white" />
          </div>
          <h1 className="text-xl font-bold text-white pt-2">Kitchen Display System</h1>
          <p className="text-xs text-slate-400">
            Live KOT preparation lanes, item completion & quick 86 controls
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-950 border border-slate-800">
          <button
            type="button"
            onClick={() => {
              setMode('pin');
              setErrorMsg(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
              mode === 'pin' ? 'bg-amber-400 text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            <HugeiconsIcon icon={Key01Icon} size={14} strokeWidth={1.5} />
            Shift PIN
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('email');
              setErrorMsg(null);
            }}
            className={`inline-flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
              mode === 'email' ? 'bg-amber-400 text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            <HugeiconsIcon icon={Mail01Icon} size={14} strokeWidth={1.5} />
            Email Login
          </button>
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/40 text-xs text-rose-200"
          >
            {errorMsg}
          </div>
        )}

        {mode === 'pin' ? (
          <form onSubmit={(e) => void handlePinSubmit(e)} className="space-y-3.5">
            <div className="space-y-1">
              <label htmlFor="kds-slug" className="text-xs font-medium text-slate-300">
                Restaurant Code (Slug)
              </label>
              <input
                id="kds-slug"
                type="text"
                value={restaurantSlug}
                onChange={(e) => setRestaurantSlug(e.target.value.toLowerCase())}
                placeholder="bombay-canteen"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 bg-slate-950 text-white text-sm"
                required
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="kds-identifier" className="text-xs font-medium text-slate-300">
                Staff Code or Email
              </label>
              <input
                id="kds-identifier"
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="chef-kabir"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 bg-slate-950 text-white text-sm"
                required
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="kds-pin" className="text-xs font-medium text-slate-300">
                Shift PIN (4–6 digits)
              </label>
              <input
                id="kds-pin"
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 bg-slate-950 text-white text-sm tracking-widest font-mono"
                required
              />
            </div>

            <div className="grid grid-cols-3 gap-1.5 pt-1">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
                <button
                  key={digit}
                  type="button"
                  onClick={() => appendPinDigit(digit)}
                  className="py-2 rounded-lg border border-slate-800 bg-slate-950 text-sm font-bold text-slate-100 hover:bg-slate-800"
                >
                  {digit}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setPin('')}
                className="py-2 rounded-lg border border-slate-800 bg-slate-950 text-xs font-semibold text-slate-400 hover:text-white"
              >
                Clear
              </button>
              <button
                type="button"
                onClick={() => appendPinDigit('0')}
                className="py-2 rounded-lg border border-slate-800 bg-slate-950 text-sm font-bold text-slate-100 hover:bg-slate-800"
              >
                0
              </button>
              <button
                type="button"
                onClick={() => setPin((prev) => prev.slice(0, -1))}
                className="py-2 rounded-lg border border-slate-800 bg-slate-950 text-xs font-semibold text-slate-400 hover:text-white"
              >
                Del
              </button>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-amber-400 text-slate-950 text-sm font-extrabold hover:bg-amber-300 disabled:opacity-50 transition-colors"
            >
              <span>{isSubmitting ? 'Opening KDS...' : 'Start Kitchen Shift'}</span>
              <HugeiconsIcon icon={ArrowRight01Icon} size={18} strokeWidth={1.75} />
            </button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3.5">
            <div className="space-y-1">
              <label htmlFor="kds-email" className="text-xs font-medium text-slate-300">
                Work Email
              </label>
              <input
                id="kds-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="chef@restaurant.in"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 bg-slate-950 text-white text-sm"
                required
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="kds-password" className="text-xs font-medium text-slate-300">
                Password
              </label>
              <div className="relative">
                <input
                  id="kds-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-700 bg-slate-950 text-white text-sm"
                  required
                />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500">
                  <HugeiconsIcon icon={LockKeyIcon} size={16} strokeWidth={1.5} />
                </span>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-amber-400 text-slate-950 text-sm font-extrabold hover:bg-amber-300 disabled:opacity-50 transition-colors"
            >
              <span>{isSubmitting ? 'Signing In...' : 'Sign In with Email'}</span>
              <HugeiconsIcon icon={ArrowRight01Icon} size={18} strokeWidth={1.75} />
            </button>
          </form>
        )}
      </FadeIn>
    </div>
  );
};
