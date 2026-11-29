import React from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';
import { springPhysics } from './ease.js';
import { cn } from '../../lib/utils.js';

export type ButtonState = 'idle' | 'loading' | 'success' | 'error';

export interface MotionButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  isLoading?: boolean;
  children?: React.ReactNode;
}

export const MotionButton = React.forwardRef<HTMLButtonElement, MotionButtonProps>(
  (
    {
      children,
      className = '',
      variant = 'primary',
      size = 'md',
      disabled,
      isLoading,
      type = 'button',
      ...props
    },
    ref,
  ) => {
    const baseClasses =
      'inline-flex items-center justify-center font-medium rounded-xl transition-colors duration-150 outline-none focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 active:outline-none disabled:opacity-50 disabled:pointer-events-none select-none cursor-pointer';

    const sizeClasses = {
      sm: 'text-xs px-3 py-1.5 h-8 gap-1.5',
      md: 'text-xs sm:text-sm px-4 py-2.5 h-10 gap-2 min-h-[40px]',
      lg: 'text-sm sm:text-base px-5 py-3 h-12 gap-2.5 min-h-[48px]',
    }[size];

    const variantClasses = {
      primary:
        'bg-[#FFE862] text-stone-950 font-semibold hover:bg-[#F5DE53] active:bg-[#ebd347] shadow-xs',
      secondary:
        'bg-stone-100 dark:bg-stone-800 text-stone-800 dark:text-stone-100 hover:bg-stone-200/80 dark:hover:bg-stone-700',
      outline:
        'bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-100 border border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800 hover:border-stone-300 dark:hover:border-stone-600 shadow-sm',
      ghost:
        'bg-transparent text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-900 dark:hover:text-stone-100',
      danger:
        'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/80 hover:bg-rose-100 dark:hover:bg-rose-900/50',
    }[variant];

    return (
      <motion.button
        ref={ref}
        type={type}
        disabled={disabled || isLoading}
        whileTap={{ scale: disabled || isLoading ? 1 : 0.98 }}
        transition={springPhysics}
        className={cn(baseClasses, sizeClasses, variantClasses, className)}
        {...props}
      >
        {isLoading ? (
          <span className="inline-block w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin mr-2" />
        ) : null}
        {children}
      </motion.button>
    );
  },
);

MotionButton.displayName = 'MotionButton';

export interface StatefulButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  state?: ButtonState;
  loadingText?: string;
  successText?: string;
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
  children?: React.ReactNode;
}

export const StatefulButton = React.forwardRef<HTMLButtonElement, StatefulButtonProps>(
  (
    {
      children,
      className = '',
      state = 'idle',
      loadingText = 'Signing in...',
      successText = 'Success',
      variant = 'primary',
      size = 'sm',
      disabled,
      type = 'button',
      ...props
    },
    ref,
  ) => {
    const isLoading = state === 'loading';
    const isSuccess = state === 'success';

    const baseClasses =
      'inline-flex items-center justify-center font-medium rounded-xl transition-all duration-150 outline-none focus:outline-none focus:ring-0 focus-visible:outline-none focus-visible:ring-0 active:outline-none disabled:opacity-50 disabled:pointer-events-none select-none cursor-pointer';

    const sizeClasses = {
      sm: 'text-xs px-3.5 py-2.5 h-9 gap-1.5',
      md: 'text-xs sm:text-sm px-4 py-2.5 h-10 gap-2 min-h-[40px]',
      lg: 'text-sm sm:text-base px-5 py-3 h-12 gap-2.5 min-h-[48px]',
    }[size];

    const variantClasses = {
      primary:
        'bg-[#FFE862] text-stone-950 font-semibold hover:bg-[#F5DE53] active:bg-[#ebd347] shadow-xs',
      secondary:
        'bg-stone-100 dark:bg-stone-800 text-stone-800 dark:text-stone-100 hover:bg-stone-200/80 dark:hover:bg-stone-700',
      outline:
        'bg-white dark:bg-stone-900 text-stone-800 dark:text-stone-100 border border-stone-200 dark:border-stone-700 hover:bg-stone-50 dark:hover:bg-stone-800 hover:border-stone-300 dark:hover:border-stone-600 shadow-sm',
      ghost:
        'bg-transparent text-stone-600 dark:text-stone-400 hover:bg-stone-100 dark:hover:bg-stone-800 hover:text-stone-900 dark:hover:text-stone-100',
      danger:
        'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/80 hover:bg-rose-100 dark:hover:bg-rose-900/50',
    }[variant];

    return (
      <motion.button
        ref={ref}
        type={type}
        disabled={disabled || isLoading || isSuccess}
        whileTap={{ scale: disabled || isLoading || isSuccess ? 1 : 0.98 }}
        transition={springPhysics}
        className={cn(baseClasses, sizeClasses, variantClasses, className)}
        {...props}
      >
        {isLoading && (
          <span className="inline-block w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin mr-1.5" />
        )}
        {isSuccess && (
          <svg
            className="w-3.5 h-3.5 mr-1.5 text-emerald-400"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
          >
            <polyline points="20 6 9 17 4 12" />
          </svg>
        )}
        {isLoading ? loadingText : isSuccess ? successText : children}
      </motion.button>
    );
  },
);

StatefulButton.displayName = 'StatefulButton';
