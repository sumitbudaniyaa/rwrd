import React from 'react';
import { Link } from 'react-router-dom';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowRight01Icon, LockIcon } from '@hugeicons/core-free-icons';
import { MODULE_METADATA, type PlanModuleKey } from '@tiptable/shared';
import { Badge, SlideUp } from '@tiptable/ui';

interface ModuleLockedCardProps {
  moduleKey: PlanModuleKey;
  title?: string;
  description?: string;
  compact?: boolean;
  upgradePath?: string;
}

export const ModuleLockedCard: React.FC<ModuleLockedCardProps> = ({
  moduleKey,
  title,
  description,
  compact = false,
  upgradePath = '/onboarding/payment',
}) => {
  const meta = MODULE_METADATA[moduleKey];
  const heading = title ?? `${meta.label} Required`;
  const summary =
    description ??
    `${meta.summary} Upgrade or customize your glup plan to unlock these controls for your restaurant.`;

  if (compact) {
    return (
      <div className="p-5 rounded-2xl border border-stone-200/80 dark:border-stone-800 bg-white/90 dark:bg-stone-900/90 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-stone-100 dark:bg-stone-800 flex items-center justify-center text-stone-500 dark:text-stone-300 shrink-0 mt-0.5">
            <HugeiconsIcon icon={LockIcon} className="w-4 h-4" strokeWidth={1.6} />
          </div>
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-stone-900 dark:text-stone-100 tracking-tight">
                {heading}
              </h3>
              <Badge variant="warning">MODULE LOCKED</Badge>
            </div>
            <p className="text-xs text-stone-500 dark:text-stone-400 leading-relaxed max-w-2xl">
              {summary}
            </p>
          </div>
        </div>
        <Link
          to={upgradePath}
          className="cursor-pointer inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 hover:bg-black text-white dark:bg-[#FFE862] dark:hover:bg-[#F5DE53] dark:text-stone-950 text-xs font-semibold transition-colors shrink-0 self-start sm:self-center"
        >
          <span>Upgrade Plan</span>
          <HugeiconsIcon icon={ArrowRight01Icon} className="w-3.5 h-3.5" strokeWidth={1.6} />
        </Link>
      </div>
    );
  }

  return (
    <SlideUp className="bg-white/95 dark:bg-stone-900/95 rounded-2xl border border-stone-200/80 dark:border-stone-800 p-8 text-center space-y-4 shadow-xs max-w-2xl mx-auto">
      <div className="w-11 h-11 rounded-2xl bg-stone-100 dark:bg-stone-800 flex items-center justify-center mx-auto text-stone-500 dark:text-stone-300">
        <HugeiconsIcon icon={LockIcon} className="w-5 h-5" strokeWidth={1.5} />
      </div>
      <div className="space-y-1.5">
        <div className="flex justify-center">
          <Badge variant="warning">MODULE LOCKED</Badge>
        </div>
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">{heading}</h2>
        <p className="text-xs text-stone-500 dark:text-stone-400 max-w-md mx-auto leading-relaxed">
          {summary}
        </p>
      </div>
      {meta.includedCapabilities.length > 0 && (
        <div className="flex flex-wrap justify-center gap-1.5 pt-1">
          {meta.includedCapabilities.slice(0, 3).map((cap) => (
            <span
              key={cap}
              className="px-2.5 py-1 rounded-full bg-stone-100 dark:bg-stone-800 border border-stone-200/70 dark:border-stone-700 text-[11px] font-medium text-stone-600 dark:text-stone-300"
            >
              {cap}
            </span>
          ))}
        </div>
      )}
      <div className="pt-2">
        <Link
          to={upgradePath}
          className="cursor-pointer inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-stone-900 hover:bg-black text-white dark:bg-[#FFE862] dark:hover:bg-[#F5DE53] dark:text-stone-950 text-xs font-semibold transition-colors"
        >
          <span>Upgrade Plan in Billing</span>
          <HugeiconsIcon icon={ArrowRight01Icon} className="w-3.5 h-3.5" strokeWidth={1.6} />
        </Link>
      </div>
    </SlideUp>
  );
};
