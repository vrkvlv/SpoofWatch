import React from 'react';
import { ArrowUpRight } from '@phosphor-icons/react';
import { cn } from '@/lib/utils';
import type { SiteStatus } from '@/types/spoofwatch';

/**
 * Adapted from 21st.dev "Edge Cluster Status Card" (id: 47096)
 * Refined in brushed matte graphite (#16191F, hairline white/8 border).
 */
export interface EdgeClusterStatusCardProps {
  statusLabel: string;
  statusTone?: SiteStatus | 'cyan';
  metaLabel?: string;
  title: string;
  description?: string;
  metricLabel: string;
  metricValue: string;
  active?: boolean;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

const DOT_STYLES: Record<SiteStatus | 'cyan', string> = {
  trusted: 'bg-[#10B981] ring-4 ring-[#10B981]/20',
  suspicious: 'bg-[#F59E0B] ring-4 ring-[#F59E0B]/25',
  untrusted: 'bg-[#EF4444] ring-4 ring-[#EF4444]/30 animate-pulse',
  cyan: 'bg-[#C084FC] ring-4 ring-[#C084FC]/20',
};

const TEXT_STYLES: Record<SiteStatus | 'cyan', string> = {
  trusted: 'text-[#10B981]',
  suspicious: 'text-[#F59E0B]',
  untrusted: 'text-[#EF4444]',
  cyan: 'text-[#C084FC]',
};

export const EdgeClusterStatusCard: React.FC<EdgeClusterStatusCardProps> = ({
  statusLabel,
  statusTone = 'trusted',
  metaLabel,
  title,
  description,
  metricLabel,
  metricValue,
  active = false,
  actionLabel = 'Inspect',
  onAction,
  className,
}) => {
  return (
    <div
      onClick={onAction}
      role={onAction ? 'button' : undefined}
      tabIndex={onAction ? 0 : undefined}
      onKeyDown={(e) => {
        if (onAction && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          onAction();
        }
      }}
      className={cn(
        'graphite-panel group flex flex-col justify-between gap-2.5 rounded-2xl p-3.5 text-[#F3F5F8] transition-all duration-200',
        active
          ? 'ring-1 ring-[#C084FC]/60'
          : 'hover:border-white/15',
        onAction && 'cursor-pointer',
        className
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-2 rounded-full bg-white/[0.04] px-2.5 py-0.5 text-[10.5px] font-semibold tracking-wide ring-1 ring-inset ring-white/[0.08]">
          <span className={cn('h-1.5 w-1.5 rounded-full', DOT_STYLES[statusTone])} />
          <span className={TEXT_STYLES[statusTone]}>{statusLabel}</span>
        </span>
        {metaLabel && (
          <span className="font-mono text-[10.5px] font-medium text-[#9BA3B0]">
            {metaLabel}
          </span>
        )}
      </div>

      <div>
        <h4 className="text-xs font-bold tracking-tight text-[#F3F5F8] line-clamp-1">
          {title}
        </h4>
        {description && (
          <p className="mt-0.5 text-[11px] leading-snug text-[#9BA3B0] line-clamp-1">
            {description}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-white/[0.07] pt-2">
        <div className="flex flex-col">
          <span className="text-[9.5px] uppercase tracking-wider text-[#68707E]">
            {metricLabel}
          </span>
          <span className="font-mono text-xs font-bold tabular-nums text-[#F3F5F8]">
            {metricValue}
          </span>
        </div>

        {onAction && (
          <span className="inline-flex items-center gap-1 rounded-lg bg-white/[0.04] px-2.5 py-1 text-[10.5px] font-semibold text-[#9BA3B0] ring-1 ring-inset ring-white/[0.08] transition-all duration-200 group-hover:text-[#F3F5F8] group-hover:ring-white/20">
            <span>{actionLabel}</span>
            <ArrowUpRight
              weight="bold"
              className="h-3 w-3 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5"
            />
          </span>
        )}
      </div>
    </div>
  );
};
