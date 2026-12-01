import React from 'react';
import { cn } from './motion.js';

export interface GlupLogoProps extends React.HTMLAttributes<HTMLSpanElement> {
  size?: 'sm' | 'md' | 'lg' | 'xl' | undefined;
  tone?: 'auto' | 'light' | 'dark' | undefined;
}

/**
 * Shared typographic wordmark for glup rendered in Gulfs Display across light and dark interfaces.
 */
export const GlupLogo: React.FC<GlupLogoProps> = ({
  size = 'md',
  tone = 'auto',
  className,
  style,
  ...props
}) => {
  const sizeClasses = {
    sm: 'text-xl',
    md: 'text-2xl',
    lg: 'text-3xl',
    xl: 'text-4xl',
  }[size];

  const toneClasses = {
    auto: 'text-stone-900 dark:text-stone-50',
    light: 'text-white',
    dark: 'text-stone-900',
  }[tone];

  return (
    <span
      role="img"
      aria-label="glup"
      className={cn(
        'font-glup inline-flex items-baseline leading-none select-none',
        sizeClasses,
        toneClasses,
        className,
      )}
      style={{
        fontFamily: "'Gulfs Display', 'GulfsDisplay-Normal', Georgia, serif",
        ...style,
      }}
      {...props}
    >
      glup
    </span>
  );
};
