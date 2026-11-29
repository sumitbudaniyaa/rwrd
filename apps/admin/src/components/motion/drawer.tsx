// beui.dev/components/motion/drawer

import {
  AnimatePresence,
  motion,
  type PanInfo,
  useDragControls,
  useIsPresent,
  useReducedMotion,
} from 'framer-motion';
import { type PointerEvent, type ReactNode, useRef } from 'react';
import { createPortal } from 'react-dom';
import { EASE_DRAWER, EASE_OUT } from './ease.js';
import { useFocusTrap } from './use-focus-trap.js';
import { useScrollLock } from './scroll-lock.js';
import { cn } from './utils.js';

const SLIDE_IN = { duration: 0.45, ease: EASE_DRAWER } as const;
const SLIDE_OUT = { duration: 0.3, ease: EASE_DRAWER } as const;
const FLING = 500;
const DISMISS_SHARE = 0.35;
const NO_DRAG =
  "input, textarea, select, [contenteditable='true'], [role='slider'], [data-drawer-no-drag]";

export const drawerMessages = {
  close: 'Close',
};

export type DrawerMessages = typeof drawerMessages;

interface PresenceGateProps {
  children: (gate: {
    'aria-hidden': boolean;
    style: { pointerEvents: 'auto' | 'none' };
    inert?: '' | undefined;
  }) => ReactNode;
}

/**
 * Releases interaction and drops exiting layers from focus/tab order on the
 * exact commit `AnimatePresence` begins exiting. Uses boolean attribute presence
 * only when exiting so React 18 never emits `inert="false"`.
 */
function PresenceGate({ children }: PresenceGateProps) {
  const isPresent = useIsPresent();
  return (
    <>
      {children({
        'aria-hidden': !isPresent,
        style: { pointerEvents: isPresent ? 'auto' : 'none' },
        ...(!isPresent ? { inert: '' } : {}),
      })}
    </>
  );
}

export interface DrawerProps {
  /** Whether the drawer is shown. */
  open: boolean;
  /** Called with false when the backdrop, Escape or a swipe closes the drawer. */
  onOpenChange: (open: boolean) => void;
  /** Edge of the viewport the panel slides in from. Default: "right" */
  side?: 'left' | 'right' | undefined;
  children: ReactNode;
  /** Class for the panel surface. */
  className?: string | undefined;
  /** Class for the backdrop. */
  backdropClassName?: string | undefined;
  /** Accessible name for the dialog panel. */
  ariaLabel?: string | undefined;
  /**
   * Close when the backdrop is clicked, Escape is pressed, or the panel is
   * swiped toward its edge. Default true.
   */
  dismissable?: boolean | undefined;
  /** Override any built-in string. */
  labels?: Partial<DrawerMessages> | undefined;
}

/**
 * Animated side drawer panel (`beui.dev/components/motion/drawer`) with iOS
 * deceleration curve, touch swipe-to-dismiss, focus trap, scroll lock, and
 * reduced-motion fallback.
 */
export function Drawer({
  open,
  onOpenChange,
  side = 'right',
  children,
  className,
  backdropClassName,
  ariaLabel,
  dismissable = true,
  labels,
}: DrawerProps) {
  const reduce = useReducedMotion();
  const panelRef = useRef<HTMLDivElement>(null);
  const dragControls = useDragControls();
  const closeLabel = labels?.close ?? drawerMessages.close;

  useFocusTrap(open, panelRef, {
    ...(dismissable ? { onEscape: () => onOpenChange(false) } : {}),
  });

  useScrollLock(open);

  const offscreen = side === 'right' ? '100%' : '-100%';
  const toward = side === 'right' ? 1 : -1;

  const startSwipe = (event: PointerEvent<HTMLDivElement>) => {
    if (!dismissable || event.pointerType === 'mouse') return;
    if ((event.target as Element).closest(NO_DRAG)) return;
    dragControls.start(event);
  };

  const endSwipe = (_: unknown, info: PanInfo) => {
    if (!dismissable) return;
    const distance = info.offset.x * toward;
    const speed = info.velocity.x * toward;
    const width = panelRef.current?.offsetWidth ?? 320;
    if (speed > FLING || distance > width * DISMISS_SHARE) onOpenChange(false);
  };

  const content = (
    <AnimatePresence>
      {open ? (
        <PresenceGate key="backdrop">
          {(gate) => (
            <motion.button
              type="button"
              aria-label={closeLabel}
              tabIndex={-1}
              onClick={() => dismissable && onOpenChange(false)}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.2, ease: EASE_OUT } }}
              transition={{ duration: 0.25, ease: EASE_OUT }}
              aria-hidden={gate['aria-hidden']}
              style={gate.style}
              {...(gate.inert !== undefined ? { inert: gate.inert } : {})}
              className={cn(
                'fixed inset-0 z-50 h-full w-full bg-stone-900/45 dark:bg-black/65 backdrop-blur-xs',
                dismissable ? 'cursor-pointer' : 'cursor-default',
                backdropClassName,
              )}
            />
          )}
        </PresenceGate>
      ) : null}
      {open ? (
        <PresenceGate key="panel">
          {(gate) => (
            <motion.div
              ref={panelRef}
              tabIndex={-1}
              role="dialog"
              aria-modal="true"
              aria-label={ariaLabel}
              initial={reduce ? { opacity: 0 } : { x: offscreen }}
              animate={reduce ? { opacity: 1 } : { x: 0 }}
              exit={
                reduce
                  ? { opacity: 0, transition: { duration: 0.15, ease: EASE_OUT } }
                  : { x: offscreen, transition: SLIDE_OUT }
              }
              transition={reduce ? { duration: 0.2, ease: EASE_OUT } : SLIDE_IN}
              drag="x"
              dragControls={dragControls}
              dragListener={false}
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={side === 'right' ? { left: 0.04, right: 1 } : { left: 1, right: 0.04 }}
              dragMomentum={false}
              onPointerDown={startSwipe}
              onDragEnd={endSwipe}
              aria-hidden={gate['aria-hidden']}
              style={gate.style}
              {...(gate.inert !== undefined ? { inert: gate.inert } : {})}
              className={cn(
                'fixed inset-y-0 z-50 flex w-80 max-w-[85vw] touch-pan-y flex-col bg-stone-50 dark:bg-stone-950 text-stone-900 dark:text-stone-100 shadow-[0_8px_24px_-8px_rgb(0_0_0/0.16)] outline-none',
                side === 'right'
                  ? 'right-0 rounded-l-2xl border-l border-stone-200 dark:border-stone-800'
                  : 'left-0 rounded-r-2xl border-r border-stone-200 dark:border-stone-800',
                className,
              )}
            >
              {children}
            </motion.div>
          )}
        </PresenceGate>
      ) : null}
    </AnimatePresence>
  );

  if (typeof document === 'undefined') return content;
  return createPortal(content, document.body);
}
