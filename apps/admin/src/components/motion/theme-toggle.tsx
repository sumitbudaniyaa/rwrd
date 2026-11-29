// beui.dev/components/motion/theme-toggle

import { HugeiconsIcon } from '@hugeicons/react';
import { Moon02Icon, Sun01Icon } from '@hugeicons/core-free-icons';
import { AnimatePresence, motion, useReducedMotion, type Variants } from 'framer-motion';
import { type ComponentPropsWithoutRef, useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { useTheme } from '../../context/ThemeContext.js';
import { EASE_OUT, EASE_OUT_CSS, SPRING_SWAP } from './ease.js';
import { cn } from './utils.js';

export type ThemeVariant = 'rectangle' | 'circle' | 'circle-blur' | 'blinds';

export type RectStart =
  'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'center' | 'bottom-up';

export const themeToggleMessages = {
  switchToLight: 'Switch to light mode',
  switchToDark: 'Switch to dark mode',
};

export type ThemeToggleMessages = typeof themeToggleMessages;

export interface ThemeToggleProps extends Omit<
  ComponentPropsWithoutRef<'button'>,
  'children' | 'onClick'
> {
  /** Animation variant. Default: "circle-blur". */
  variant?: ThemeVariant | undefined;
  /** Origin direction for the reveal. Default: "top-right". */
  start?: RectStart | undefined;
  /** Classes merged onto the sun and moon icons. */
  iconClassName?: string | undefined;
  /** Override any built-in label string. */
  labels?: Partial<ThemeToggleMessages> | undefined;
}

const VT_STYLE_ID = 'beui-theme-toggle-vt';
const CIRCLE_EASE_CSS = 'cubic-bezier(0.4, 0, 0.2, 1)';
const SWAP_BLUR = 'blur(2px)';
const BLUR_EXIT_TRANSITION = { duration: 0.16, ease: EASE_OUT } as const;

const VT_CSS = `
html[data-beui-vt] *,
html[data-beui-vt] *::before,
html[data-beui-vt] *::after {
  transition: none !important;
}
html[data-beui-vt="rect"]::view-transition-old(root) {
  animation: none;
  mix-blend-mode: normal;
  z-index: 1;
}
html[data-beui-vt="rect"]::view-transition-new(root) {
  mix-blend-mode: normal;
  z-index: 9999;
  animation: beui-rect-reveal 400ms ease-out;
}
html[data-beui-vt="circle"]::view-transition-old(root),
html[data-beui-vt="circle-blur"]::view-transition-old(root) {
  animation: none;
  mix-blend-mode: normal;
  z-index: 1;
}
html[data-beui-vt="circle"]::view-transition-new(root) {
  mix-blend-mode: normal;
  z-index: 9999;
  animation: beui-circle-reveal 700ms ${CIRCLE_EASE_CSS};
}
html[data-beui-vt="circle-blur"]::view-transition-new(root) {
  mix-blend-mode: normal;
  z-index: 9999;
  animation: beui-circle-blur-reveal 700ms ${CIRCLE_EASE_CSS};
}
@property --beui-vt-slat {
  syntax: "<length>";
  inherits: false;
  initial-value: 72px;
}
html[data-beui-vt="blinds"]::view-transition-old(root) {
  animation: none;
  mix-blend-mode: normal;
  z-index: 1;
}
html[data-beui-vt="blinds"]::view-transition-new(root) {
  mix-blend-mode: normal;
  z-index: 9999;
  mask-image: linear-gradient(
    90deg,
    #000 0 var(--beui-vt-slat),
    transparent calc(var(--beui-vt-slat) + 20px)
  );
  mask-size: 72px 100%;
  mask-repeat: repeat;
  animation: beui-blinds-reveal 700ms ${EASE_OUT_CSS};
}
@keyframes beui-rect-reveal {
  from { clip-path: var(--beui-vt-from, inset(100% 0 0 0)); }
  to   { clip-path: inset(0 0 0 0); }
}
@keyframes beui-circle-reveal {
  from { clip-path: circle(0% at var(--beui-vt-origin, 50% 100%)); }
  to   { clip-path: circle(150% at var(--beui-vt-origin, 50% 100%)); }
}
@keyframes beui-circle-blur-reveal {
  from { clip-path: circle(0% at var(--beui-vt-origin, 50% 100%)); filter: blur(8px); }
  to   { clip-path: circle(150% at var(--beui-vt-origin, 50% 100%)); filter: blur(0px); }
}
@keyframes beui-blinds-reveal {
  from { --beui-vt-slat: -20px; }
  to   { --beui-vt-slat: 72px; }
}
`;

const RECT_FROM: Record<RectStart, string> = {
  'top-left': 'inset(0 100% 100% 0)',
  'top-right': 'inset(0 0 100% 100%)',
  'bottom-left': 'inset(100% 100% 0 0)',
  'bottom-right': 'inset(100% 0 0 100%)',
  center: 'inset(50% 50% 50% 50%)',
  'bottom-up': 'inset(100% 0 0 0)',
};

const CIRCLE_ORIGIN: Record<RectStart, string> = {
  'top-left': '0% 0%',
  'top-right': '100% 0%',
  'bottom-left': '0% 100%',
  'bottom-right': '100% 100%',
  center: '50% 50%',
  'bottom-up': '50% 100%',
};

const ICON_VARIANTS: Variants = {
  initial: { opacity: 0, scale: 0.25, filter: SWAP_BLUR },
  animate: {
    opacity: 1,
    scale: 1,
    filter: 'blur(0px)',
    transition: SPRING_SWAP,
  },
  exit: {
    opacity: 0,
    scale: 0.25,
    filter: SWAP_BLUR,
    transition: BLUR_EXIT_TRANSITION,
  },
};

/**
 * Coordinates the beUI View Transitions theme toggle animation (`circle-blur`
 * default) with safe immediate DOM fallback when unsupported or reduced-motion.
 */
export function useThemeToggle({
  variant = 'circle-blur',
  start = 'top-right',
}: {
  variant?: ThemeVariant | undefined;
  start?: RectStart | undefined;
} = {}) {
  const { theme, setTheme } = useTheme();
  const reduce = useReducedMotion() ?? false;
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const existing = document.getElementById(VT_STYLE_ID);
    if (existing) {
      if (existing.textContent !== VT_CSS) {
        existing.textContent = VT_CSS;
      }
      return;
    }
    const el = document.createElement('style');
    el.id = VT_STYLE_ID;
    el.textContent = VT_CSS;
    document.head.appendChild(el);
  }, []);

  const isDark = theme === 'dark';

  const toggle = (originEl?: HTMLElement | null) => {
    const next = isDark ? 'light' : 'dark';

    if (
      reduce ||
      typeof document === 'undefined' ||
      !('startViewTransition' in document) ||
      typeof (document as Document & { startViewTransition?: unknown }).startViewTransition !==
        'function'
    ) {
      setTheme(next);
      return;
    }

    const root = document.documentElement;
    if (variant === 'rectangle') {
      root.style.setProperty('--beui-vt-from', RECT_FROM[start]);
      root.dataset.beuiVt = 'rect';
    } else if (variant === 'blinds') {
      root.dataset.beuiVt = 'blinds';
    } else {
      const rect = originEl?.getBoundingClientRect();
      const origin =
        rect && rect.width > 0 && rect.height > 0
          ? `${Math.round(rect.left + rect.width / 2)}px ${Math.round(rect.top + rect.height / 2)}px`
          : CIRCLE_ORIGIN[start];
      root.style.setProperty('--beui-vt-origin', origin);
      root.dataset.beuiVt = variant;
    }

    try {
      const vt = (
        document as Document & {
          startViewTransition(cb: () => void): { finished: Promise<void> };
        }
      ).startViewTransition(() => {
        flushSync(() => {
          setTheme(next);
        });
      });

      void vt.finished
        .catch(() => {
          // Ignore skipped/aborted View Transitions cleanly
        })
        .finally(() => {
          delete root.dataset.beuiVt;
        });
    } catch {
      delete root.dataset.beuiVt;
      setTheme(next);
    }
  };

  return { isDark, mounted, toggle };
}

/**
 * Minimal, borderless header theme toggle using the beUI Motion `circle-blur` reveal
 * and blurred spring icon swap between Sun and Moon.
 */
export function ThemeToggle({
  variant = 'circle-blur',
  start = 'top-right',
  className,
  iconClassName,
  labels,
  ...rest
}: ThemeToggleProps) {
  const reduce = useReducedMotion() ?? false;
  const { isDark, mounted, toggle } = useThemeToggle({ variant, start });

  const label = isDark
    ? (labels?.switchToLight ?? themeToggleMessages.switchToLight)
    : (labels?.switchToDark ?? themeToggleMessages.switchToDark);

  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(event) => toggle(event.currentTarget)}
      className={cn(
        'w-8 h-8 rounded-lg flex items-center justify-center bg-transparent transition-[background-color,color,transform] duration-150 active:scale-[0.92] cursor-pointer select-none shrink-0',
        'text-stone-500 hover:text-stone-950 hover:bg-stone-100/80',
        'dark:text-stone-400 dark:hover:text-stone-100 dark:hover:bg-stone-800/70',
        className,
      )}
      {...rest}
    >
      {mounted ? (
        <span
          className={cn(
            'relative inline-grid h-4 w-4 shrink-0 place-items-center overflow-hidden pointer-events-none',
            iconClassName,
          )}
        >
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={isDark ? 'dark' : 'light'}
              aria-hidden="true"
              variants={ICON_VARIANTS}
              initial={reduce ? false : 'initial'}
              animate={reduce ? { opacity: 1, filter: 'blur(0px)', scale: 1 } : 'animate'}
              exit={reduce ? { opacity: 0, transition: { duration: 0 } } : 'exit'}
              className="col-start-1 row-start-1 inline-flex items-center justify-center will-change-[opacity,filter,transform]"
            >
              <HugeiconsIcon
                icon={isDark ? Sun01Icon : Moon02Icon}
                className="w-4 h-4 pointer-events-none"
                strokeWidth={1.6}
              />
            </motion.span>
          </AnimatePresence>
        </span>
      ) : (
        <span className={cn('h-4 w-4', iconClassName)} aria-hidden="true" />
      )}
    </button>
  );
}
