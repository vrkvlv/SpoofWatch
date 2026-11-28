import React, { useState } from 'react';
import {
  BellRinging,
  CaretDown,
  CaretUp,
  CheckCircle,
  ShieldSlash,
  Warning,
} from '@phosphor-icons/react';
import type { SpoofEvent } from '@/types/spoofwatch';
import { UI_COPY, type UiLang } from '@/data/i18n';
import { cn } from '@/lib/utils';

interface EventFeedProps {
  events: SpoofEvent[];
  selectedSiteId: string;
  onSelectSite: (siteId: string) => void;
  lang: UiLang;
}

function formatUtcTime(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toISOString().slice(11, 19);
  } catch {
    return iso.slice(11, 19) || '18:01:02';
  }
}

export const EventFeed: React.FC<EventFeedProps> = ({
  events,
  selectedSiteId,
  onSelectSite,
  lang,
}) => {
  const [expanded, setExpanded] = useState(false);
  const t = UI_COPY[lang];
  const visibleEvents = expanded ? events : events.slice(0, 3);

  return (
    <section className="graphite-panel flex flex-col overflow-hidden rounded-2xl transition-all duration-200">
      <div
        onClick={() => setExpanded((prev) => !prev)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setExpanded((prev) => !prev);
          }
        }}
        className="flex items-center justify-between border-b border-white/[0.07] px-3.5 py-2 cursor-pointer hover:bg-white/[0.02]"
      >
        <div className="flex items-center gap-2">
          <BellRinging weight="duotone" className="h-4 w-4 text-[#C084FC]" />
          <h3 className="text-xs font-bold tracking-tight text-[#F3F5F8]">
            {t.feedTitle}
          </h3>
          <span className="rounded-full bg-white/[0.06] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#9BA3B0]">
            {t.feedNewest} В· {events.length}
          </span>
        </div>

        <div className="flex items-center gap-2 text-[11px] text-[#68707E]">
          <span className="hidden sm:inline">{t.feedHint}</span>
          {expanded ? (
            <CaretDown weight="bold" className="h-3.5 w-3.5 text-[#9BA3B0]" />
          ) : (
            <CaretUp weight="bold" className="h-3.5 w-3.5 text-[#9BA3B0]" />
          )}
        </div>
      </div>

      <div
        className={cn(
          'overflow-y-auto divide-y divide-white/[0.05]',
          expanded ? 'max-h-60' : 'max-h-36'
        )}
      >
        {visibleEvents.map((evt) => {
          const isCritical =
            evt.severity === 'critical' ||
            evt.severity === 'high' ||
            evt.status === 'untrusted';
          const isWarn =
            evt.severity === 'warning' ||
            evt.severity === 'medium' ||
            evt.status === 'suspicious';
          const isSelected = evt.site_id === selectedSiteId;

          return (
            <button
              key={evt.id}
              type="button"
              onClick={() => onSelectSite(evt.site_id)}
              className={cn(
                'flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left transition-colors cursor-pointer',
                isSelected ? 'bg-white/[0.07]' : 'hover:bg-white/[0.03]'
              )}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span className="font-mono text-[11px] tabular-nums text-[#68707E]">
                  {formatUtcTime(evt.ts)}
                </span>

                {isCritical ? (
                  <ShieldSlash
                    weight="fill"
                    className="h-3.5 w-3.5 shrink-0 text-[#EF4444]"
                  />
                ) : isWarn ? (
                  <Warning
                    weight="fill"
                    className="h-3.5 w-3.5 shrink-0 text-[#F59E0B]"
                  />
                ) : (
                  <CheckCircle
                    weight="fill"
                    className="h-3.5 w-3.5 shrink-0 text-[#10B981]"
                  />
                )}

                <span className="shrink-0 text-xs font-semibold text-[#F3F5F8]">
                  {evt.site_name ?? evt.site_id}
                </span>

                <span className="truncate text-xs text-[#9BA3B0]">
                  {evt.summary}
                </span>
              </div>

              <div className="flex shrink-0 items-center gap-2.5 font-mono text-[11px] tabular-nums">
                <span
                  className={cn(
                    'font-bold',
                    isCritical
                      ? 'text-[#EF4444]'
                      : isWarn
                      ? 'text-[#F59E0B]'
                      : 'text-[#10B981]'
                  )}
                >
                  P={evt.attack_probability.toFixed(2)}
                </span>
                <span className="text-[#F3F5F8]">
                  {evt.n95_minutes !== null ? `${evt.n95_minutes.toFixed(1)}m` : '—'}
                </span>
                {evt.siem_forwarded && (
                  <span className="hidden rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[9.5px] font-semibold text-[#C084FC] sm:inline">
                    SIEM вњ“
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
