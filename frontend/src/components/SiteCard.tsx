import React from 'react';
import {
  Anchor,
  Broadcast,
  CheckCircle,
  ClockCountdown,
  Code,
  Cpu,
  Lightning,
  ShieldCheck,
  ShieldSlash,
  Warning,
} from '@phosphor-icons/react';
import type { SiteStatus, SiteTelemetry } from '@/types/spoofwatch';
import { ClockConeChart } from '@/components/ClockConeChart';
import { UI_COPY, type UiLang } from '@/data/i18n';
import { cn } from '@/lib/utils';

interface SiteCardProps {
  site: SiteTelemetry;
  onInspectSiem: () => void;
  lang: UiLang;
}

export const SiteCard: React.FC<SiteCardProps> = ({
  site,
  onInspectSiem,
  lang,
}) => {
  const t = UI_COPY[lang];

  const verdictMap: Record<
    SiteStatus,
    {
      label: string;
      sublabel: string;
      hex: string;
      tintStyle: string;
      borderClass: string;
      textClass: string;
      Icon: React.ElementType;
    }
  > = {
    trusted: {
      label: t.verdictTrust,
      sublabel: t.verdictTrustSub,
      hex: '#10B981',
      tintStyle:
        'linear-gradient(135deg, rgba(16,185,129,0.16) 0%, rgba(16,185,129,0.03) 100%)',
      borderClass: 'border-[#10B981]/35',
      textClass: 'text-[#10B981]',
      Icon: ShieldCheck,
    },
    suspicious: {
      label: t.verdictSuspicious,
      sublabel: t.verdictSuspiciousSub,
      hex: '#F59E0B',
      tintStyle:
        'linear-gradient(135deg, rgba(245,158,11,0.18) 0%, rgba(245,158,11,0.03) 100%)',
      borderClass: 'border-[#F59E0B]/40',
      textClass: 'text-[#F59E0B]',
      Icon: Warning,
    },
    untrusted: {
      label: t.verdictUntrusted,
      sublabel: t.verdictUntrustedSub,
      hex: '#EF4444',
      tintStyle:
        'linear-gradient(135deg, rgba(239,68,68,0.20) 0%, rgba(239,68,68,0.04) 100%)',
      borderClass: 'border-[#EF4444]/50',
      textClass: 'text-[#EF4444]',
      Icon: ShieldSlash,
    },
  };

  const verdictCfg = verdictMap[site.status];
  const VerdictIcon = verdictCfg.Icon;

  const sectorInfo = (() => {
    switch (site.type) {
      case 'grid':
        return { label: t.sectorGrid, Icon: Lightning };
      case 'telecom':
        return { label: t.sectorTelecom, Icon: Broadcast };
      case 'port':
        return { label: t.sectorPort, Icon: Anchor };
      case 'sensor':
      default:
        return { label: t.sectorSensor, Icon: Cpu };
    }
  })();
  const SectorIcon = sectorInfo.Icon;

  const probPct = Math.round(site.attack_probability * 100);
  const probCiPct = Math.round((site.attack_probability_ci ?? 0.02) * 100);

  return (
    <aside className="graphite-panel flex h-full flex-col justify-between gap-3 overflow-y-auto rounded-3xl p-4 sm:p-5">
      <div className="space-y-3.5">
        {/* 1. Header: Sector + Timing Standard + SIEM Button */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.05] px-2.5 py-0.5 font-mono text-[10px] font-bold tracking-wider text-[#F3F5F8] ring-1 ring-inset ring-white/10">
                <SectorIcon weight="bold" className="h-3 w-3 text-[#C084FC]" />
                {sectorInfo.label}
              </span>
              {site.standard && (
                <span className="rounded-lg bg-black/30 px-2 py-0.5 font-mono text-[10px] text-[#9BA3B0] ring-1 ring-inset ring-white/[0.06]">
                  {site.standard}
                </span>
              )}
            </div>
            <h2 className="mt-2 text-lg font-bold leading-snug tracking-tight text-[#F3F5F8]">
              {site.name}
            </h2>
            <p className="mt-0.5 text-xs text-[#9BA3B0]">
              {site.operator ?? 'Infrastructure Operator'} В·{' '}
              <span className="font-mono text-[11px] text-[#68707E]">
                {site.lat.toFixed(4)}В°N, {site.lon.toFixed(4)}В°E
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={onInspectSiem}
            title="Wazuh SIEM JSON"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-1.5 font-mono text-[11px] font-semibold text-[#F3F5F8] transition-colors hover:border-white/20 hover:bg-white/[0.08] cursor-pointer"
          >
            <Code weight="bold" className="h-3.5 w-3.5 text-[#C084FC]" />
            <span>SIEM</span>
          </button>
        </div>

        {/* 2. Hero Verdict Banner */}
        <div
          style={{ background: verdictCfg.tintStyle }}
          className={cn(
            'flex items-center justify-between gap-3 rounded-2xl border p-3.5 transition-all',
            verdictCfg.borderClass
          )}
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-black/30 ring-1 ring-white/10">
              <VerdictIcon
                weight="fill"
                className={cn('h-6 w-6', verdictCfg.textClass)}
              />
            </div>
            <div>
              <div
                className={cn(
                  'font-mono text-xl font-black tracking-tight leading-none sm:text-2xl',
                  verdictCfg.textClass
                )}
              >
                {verdictCfg.label}
              </div>
              <div className="mt-1 text-xs text-[#F3F5F8]/85">
                {verdictCfg.sublabel}
              </div>
            </div>
          </div>

          {site.hardware_holdover_active && (
            <span className="shrink-0 rounded-xl border border-[#10B981]/35 bg-black/45 px-2.5 py-1 text-right font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#10B981]">
              {t.rtcEngaged}
            </span>
          )}
        </div>

        {/* 3. Hero Telemetry Numbers: P(attack) & Holdover N95 */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="graphite-well rounded-2xl p-3.5">
            <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-[#9BA3B0]">
              <span>{t.metricAttackProb}</span>
              <span className="font-mono text-[10px] text-[#68707E]">LLR</span>
            </div>
            <div className="mt-1.5 flex items-baseline gap-1.5 font-mono tabular-nums">
              <span
                className={cn(
                  'text-2xl font-extrabold tracking-tight sm:text-3xl',
                  site.status === 'untrusted'
                    ? 'text-[#EF4444]'
                    : site.status === 'suspicious'
                    ? 'text-[#F59E0B]'
                    : 'text-[#10B981]'
                )}
              >
                {site.attack_probability.toFixed(2)}
              </span>
              <span className="text-[11px] font-medium text-[#68707E]">
                ({probPct}В±{probCiPct}%)
              </span>
            </div>
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${Math.max(4, probPct)}%`,
                  backgroundColor: verdictCfg.hex,
                }}
              />
            </div>
          </div>

          <div className="graphite-well rounded-2xl p-3.5">
            <div className="flex items-center justify-between text-[10.5px] font-semibold uppercase tracking-wider text-[#9BA3B0]">
              <span>{t.metricHoldover}</span>
              <ClockCountdown weight="bold" className="h-3.5 w-3.5 text-[#C084FC]" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-1 font-mono tabular-nums">
              <span className="text-2xl font-extrabold tracking-tight text-[#F3F5F8] sm:text-3xl">
                {site.n95_minutes !== null ? site.n95_minutes.toFixed(1) : '—'}
              </span>
              <span className="text-xs font-bold text-[#C084FC]">
                В± {site.n95_uncertainty_minutes.toFixed(1)}m
              </span>
            </div>
            <div className="mt-2 text-[10.5px] text-[#68707E]">
              {t.metricHoldoverSub(site.clock_cone.tolerance_us.toFixed(1))}
            </div>
          </div>
        </div>

        {/* 4. Detection Reasons (Refined Graphite Pills) */}
        <div>
          <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#9BA3B0]">
            {t.evidenceTitle}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {site.reasons.map((reason) => {
              const isOk = reason.passed === true;
              return (
                <span
                  key={reason.code + reason.label}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1 font-mono text-[11px] font-medium',
                    isOk
                      ? 'border-white/[0.08] bg-white/[0.03] text-[#F3F5F8]'
                      : site.status === 'untrusted'
                      ? 'border-[#EF4444]/35 bg-[#EF4444]/10 text-[#F3F5F8]'
                      : 'border-[#F59E0B]/35 bg-[#F59E0B]/10 text-[#F3F5F8]'
                  )}
                >
                  {isOk ? (
                    <CheckCircle weight="fill" className="h-3.5 w-3.5 text-[#10B981]" />
                  ) : (
                    <Warning
                      weight="fill"
                      className={cn(
                        'h-3.5 w-3.5',
                        site.status === 'untrusted'
                          ? 'text-[#EF4444]'
                          : 'text-[#F59E0B]'
                      )}
                    />
                  )}
                  <span>{reason.label}</span>
                </span>
              );
            })}
          </div>
        </div>

        {/* 5. Operator Recommendation */}
        <div
          className={cn(
            'rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3.5 border-l-[3px]',
            site.status === 'untrusted'
              ? 'border-l-[#EF4444]'
              : site.status === 'suspicious'
              ? 'border-l-[#F59E0B]'
              : 'border-l-[#10B981]'
          )}
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#9BA3B0]">
            {t.recommendationTitle}
          </div>
          <p className="mt-1 text-xs font-semibold leading-relaxed text-[#F3F5F8] sm:text-sm">
            {site.recommendation}
          </p>
        </div>

        {/* 6. Kalman Clock Error Cone */}
        <ClockConeChart
          cone={site.clock_cone}
          n95Minutes={site.n95_minutes}
          n95UncertaintyMinutes={site.n95_uncertainty_minutes}
          status={site.status}
          lang={lang}
        />
      </div>
    </aside>
  );
};
