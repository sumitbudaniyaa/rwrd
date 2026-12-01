import React, { useState, useEffect, useCallback, useRef } from 'react';
import { LiquidGlassLogo } from './liquid-glass-logo.js';
import glupLogo from '../assets/glup-logo.svg';

interface LiquidGlassIntroProps {
  onComplete?: () => void;
}

export const LiquidGlassIntro: React.FC<LiquidGlassIntroProps> = ({ onComplete }) => {
  const [isVisible, setIsVisible] = useState(() => import.meta.env.MODE !== 'test');
  const [isFading, setIsFading] = useState(false);
  const dismissedRef = useRef(false);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const handleDismiss = useCallback(() => {
    if (dismissedRef.current) return;
    dismissedRef.current = true;
    setIsFading(true);
    dismissTimerRef.current = setTimeout(() => {
      setIsVisible(false);
      onCompleteRef.current?.();
    }, 600);
  }, []);

  useEffect(() => {
    // Skip intro in test environment to avoid blocking test runners
    if (import.meta.env.MODE === 'test') {
      setIsVisible(false);
      onCompleteRef.current?.();
      return;
    }

    // Check for reduced motion preference
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setIsVisible(false);
      onCompleteRef.current?.();
      return;
    }

    // Logo entrance animation finishes at ~1.8s.
    // Hold the pristine rested logo for 600ms, then initiate cinematic dissolve.
    const autoDismissTimer = setTimeout(() => {
      handleDismiss();
    }, 2400);

    return () => {
      clearTimeout(autoDismissTimer);
      if (dismissTimerRef.current) {
        clearTimeout(dismissTimerRef.current);
      }
    };
  }, [handleDismiss]);

  if (!isVisible) {
    return null;
  }

  return (
    <div
      onClick={handleDismiss}
      className={`fixed inset-0 z-[100] bg-[#FAFAF9] flex flex-col items-center justify-center cursor-pointer select-none transition-opacity duration-700 ease-out customer-page-shell ${
        isFading ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
      role="banner"
      aria-label="Welcome to glup"
    >
      <div className="w-full max-w-[420px] flex items-center justify-center px-4">
        <LiquidGlassLogo
          logo={glupLogo}
          ending="logo"
          theme="light"
          background="#FAFAF9"
          tileColor="#F5F5F4"
          logoColor="original"
          logoScale={0.82}
          logoRelief={0.2}
          className="w-full h-[52dvh] max-h-[420px] min-h-[240px]"
        />
      </div>

      <div className="absolute bottom-[max(1.75rem,calc(env(safe-area-inset-bottom)+1rem))] text-center">
        <p className="text-[11px] font-sans tracking-widest uppercase text-stone-400 opacity-70 hover:opacity-100 transition-opacity">
          Tap anywhere to skip
        </p>
      </div>
    </div>
  );
};
