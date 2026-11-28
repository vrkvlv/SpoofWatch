import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  ChartLineUp,
  Check,
  CheckCircle,
  ClockCountdown,
  Code,
  Copy,
  Cpu,
  Lightning,
  Planet,
  ShieldCheck,
  ShieldSlash,
  Table,
  TerminalWindow,
  Warning,
  X,
} from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  SiteStatus,
  SiteTelemetry,
  SpoofEvent,
  WorkspacePageId,
} from '@/types/spoofwatch';
import { getGalileoConstellation } from '@/data/scenarios';
import { REAL_TG_SFMC_RESULTS } from '@/data/realResults';
import { buildWazuhSiemPayload } from '@/services/api';
import { UI_COPY, type UiLang } from '@/data/i18n';
import { ClockConeChart } from '@/components/ClockConeChart';
import AeroShards from '@/components/ui/AeroShards';
import { AeroShardsFallback } from '@/components/ui/AeroShardsFallback';
import StrokeText from '@/components/ui/StrokeText';
import type { RocProfileId } from '@/components/LeftPageSidebar';
import { cn } from '@/lib/utils';

type DetailDrawerId =
  | null
  | 'cone'
  | 'evidence'
  | 'clock_specs'
  | 'osnma_svs'
  | 'isac_matrix'
  | 'roc_curve'
  | 'confusion_allan'
  | 'siem_json';

interface CenterWorkspaceStageProps {
  activePage: WorkspacePageId;
  onSelectPage: (page: WorkspacePageId) => void;
  sites: SiteTelemetry[];
  selectedSite: SiteTelemetry | null;
  onSelectSite: (id: string) => void;
  events: SpoofEvent[];
  socSeverityFilter: 'all' | 'critical' | 'warning';
  rocProfile: RocProfileId;
  onChangeRocProfile: (p: RocProfileId) => void;
  onOpenMapForSite: (siteId: string) => void;
  lang: UiLang;
}

function formatUtcTime(iso: string): string {
  try {
    return new Date(iso).toISOString().slice(11, 19);
  } catch {
    return '18:01:02';
  }
}

/**
 * Spacious, Progressive-Disclosure Main Stage:
 * Calm obsidian-violet negative space with hero telemetry + interactive module buttons
 * that reveal deep charts, cryptographic evidence, ROC curves, and SIEM JSON on demand.
 */
export const CenterWorkspaceStage: React.FC<CenterWorkspaceStageProps> = ({
  activePage,
  onSelectPage,
  sites,
  selectedSite,
  onSelectSite,
  events,
  socSeverityFilter,
  rocProfile,
  onChangeRocProfile,
  onOpenMapForSite,
  lang,
}) => {
  const [openDrawer, setOpenDrawer] = useState<DetailDrawerId>(null);
  const [copiedSiem, setCopiedSiem] = useState(false);
  const [useWebGpuFallback, setUseWebGpuFallback] = useState<boolean>(
    () => typeof navigator === 'undefined' || !('gpu' in navigator)
  );
  const t = UI_COPY[lang];

  // Close drawer smoothly when switching top pages or pressing Escape
  useEffect(() => {
    setOpenDrawer(null);
  }, [activePage]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenDrawer(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  if (!selectedSite) {
    return (
      <div className="lux-surface flex h-full items-center justify-center rounded-2xl text-sm text-[#9E95B3]">
        Loading SpoofWatch telemetry…
      </div>
    );
  }

  const verdictStyles: Record<
    SiteStatus,
    {
      label: string;
      sub: string;
      hex: string;
      pillBg: string;
      text: string;
      Icon: React.ElementType;
    }
  > = {
    trusted: {
      label: t.verdictTrust,
      sub: t.verdictTrustSub,
      hex: '#10B981',
      pillBg: 'bg-[#10B981]/14 border-[#10B981]/35',
      text: 'text-[#10B981]',
      Icon: ShieldCheck,
    },
    suspicious: {
      label: t.verdictSuspicious,
      sub: t.verdictSuspiciousSub,
      hex: '#F59E0B',
      pillBg: 'bg-[#F59E0B]/14 border-[#F59E0B]/40',
      text: 'text-[#F59E0B]',
      Icon: Warning,
    },
    untrusted: {
      label: t.verdictUntrusted,
      sub: t.verdictUntrustedSub,
      hex: '#EF4444',
      pillBg: 'bg-[#EF4444]/16 border-[#EF4444]/50',
      text: 'text-[#EF4444]',
      Icon: ShieldSlash,
    },
  };

  const v = verdictStyles[selectedSite.status];
  const VerdictIcon = v.Icon;
  const probPct = Math.round(selectedSite.attack_probability * 100);
  const probCiPct = Math.round((selectedSite.attack_probability_ci ?? 0.02) * 100);

  const deltaReason = selectedSite.reasons.find(
    (r) => r.code.includes('CLOCK') || r.code.includes('DELAY')
  );
  const deltaVal = deltaReason?.value !== undefined ? deltaReason.value.toFixed(2) : '0.08';
  const deltaUnc = deltaReason?.uncertainty !== undefined ? deltaReason.uncertainty.toFixed(2) : '0.03';

  const constellation = getGalileoConstellation(selectedSite);
  const authedSvs = constellation.filter((s) => s.hkrootOk && s.mackAdkd0Ok && s.mackAdkd4Ok).length;

  const rocPoints: Record<
    RocProfileId,
    { fpr: number; tpr: number; farPerDay: string; detectSec: string; fn: number; fp: number }
  > = {
    conservative: { fpr: 0.015, tpr: 0.948, farPerDay: '0.08 / day', detectSec: '3.4 ± 0.5 s', fn: 6, fp: 0 },
    balanced: { fpr: 0.045, tpr: 0.986, farPerDay: '0.42 / day', detectSec: '2.4 ± 0.4 s', fn: 2, fp: 1 },
    sensitive: { fpr: 0.11, tpr: 0.997, farPerDay: '1.80 / day', detectSec: '1.6 ± 0.3 s', fn: 0, fp: 4 },
  };
  const activeRoc = rocPoints[rocProfile];

  const filteredEvents = events.filter((evt) => {
    if (socSeverityFilter === 'all') return true;
    if (socSeverityFilter === 'critical') {
      return evt.severity === 'critical' || evt.severity === 'high' || evt.status === 'untrusted';
    }
    return evt.severity === 'warning' || evt.severity === 'medium' || evt.status === 'suspicious';
  });

  const siemJson = JSON.stringify(buildWazuhSiemPayload(selectedSite), null, 2);

  const handleCopySiem = async () => {
    await navigator.clipboard.writeText(siemJson);
    setCopiedSiem(true);
    setTimeout(() => setCopiedSiem(false), 1800);
  };

  return (
    <div
      className={cn(
        'lux-dot-canvas relative flex h-full w-full flex-col overflow-hidden rounded-2xl',
        activePage === 'general' ? 'border-transparent' : 'border border-[#A855F7]/15'
      )}
    >
      {/* Interactive WebGPU AeroShards with automatic Canvas 2D fallback for Firefox / non-WebGPU browsers */}
      {activePage === 'general' && (
        <div className="pointer-events-none absolute inset-0 z-0">
          {useWebGpuFallback ? (
            <AeroShardsFallback shardColor="#896ABD" accentColor="#A855F7" />
          ) : (
            <AeroShards
              shardColor="#896ABD"
              accentColor="#A855F7"
              placement="full"
              material="glass"
              markers="plus"
              count={1300}
              depthOfField={0.75}
              vignette={0.3}
              mouseInteraction
              pulseOnClick
              holdToGather
              lightMode={false}
              shardSize={1}
              spread={1}
              twist={1}
              billow={1}
              speed={1}
              scale={1}
              glow={0.35}
              grain={0.06}
              intro
              mouseStrength={0.6}
              parallax={0.5}
              paused={false}
              onError={() => setUseWebGpuFallback(true)}
            />
          )}
        </div>
      )}

      {/* Main Spacious Canvas */}
      <div className="relative z-10 flex flex-1 flex-col justify-center overflow-y-auto px-6 py-8 sm:px-12">
        <AnimatePresence mode="wait">
          {/* ==================== PAGE 0: GENERAL HUB (No Left Sidebar · 4 Coordination Buttons) ==================== */}
          {activePage === 'general' && (
            <motion.div
              key="stage-general"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.24 }}
              className="mx-auto flex w-full max-w-4xl flex-col items-center text-center space-y-6"
            >
              <div className="w-full">
                <div className="mx-auto w-full max-w-3xl text-[#F7F5FF]">
                  <StrokeText
                    text="Spoof Watch"
                    strokeColor="#A78BFA"
                    strokeStyle="solid"
                    strokeWidth={1.4}
                    dashLength={10}
                    drawDuration={1.6}
                    fillDelay={0.2}
                    stagger={0.05}
                    ease="power2.out"
                    trigger="mount"
                    fillMode="wipe"
                    wipeFrom="left"
                    fontSize={128}
                    fontWeight={800}
                    letterSpacing={-4}
                    marching={false}
                    hoverRedraw
                    shadow={false}
                    fontFamily="inherit"
                    reverse={false}
                  />
                </div>
              </div>

              {/* 4 Coordination Buttons — Wide 2x2 Low-Profile Monochrome Grid */}
              <div className="grid w-full max-w-3xl grid-cols-1 gap-3 sm:grid-cols-2">
                {(
                  [
                    {
                      id: 'telemetry' as const,
                      title: 'Телеметрія',
                      sub: selectedSite.n95_minutes !== null ? `N₉₅ = ${selectedSite.n95_minutes.toFixed(1)}m` : 'N₉₅: немає даних',
                      Icon: Cpu,
                    },
                    {
                      id: 'osnma' as const,
                      title: 'Galileo',
                      sub:
                        selectedSite.osnma_authenticated === undefined
                          ? 'OSNMA: no data'
                          : selectedSite.osnma_authenticated
                          ? `${authedSvs}/${constellation.length} SV OSNMA`
                          : 'OSNMA ✗',
                      Icon: ShieldCheck,
                    },
                    {
                      id: 'analytics' as const,
                      title: 'Метрики',
                      sub: 'FGI 227/227',
                      Icon: ChartLineUp,
                    },
                    {
                      id: 'soc' as const,
                      title: 'SOC',
                      sub: `Wazuh (${events.length})`,
                      Icon: TerminalWindow,
                    },
                  ] as const
                ).map((item) => {
                  const Icon = item.Icon;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectPage(item.id)}
                      className="group flex items-center justify-between gap-4 rounded-xl border border-white/15 bg-[#050507]/85 px-6 py-4 text-left backdrop-blur-md transition-all duration-200 hover:-translate-y-0.5 hover:border-white/60 hover:bg-white/[0.08] cursor-pointer"
                    >
                      <div className="flex items-center gap-4">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-white/[0.07] text-white ring-1 ring-white/15 transition-colors duration-200 group-hover:bg-white group-hover:text-black">
                          <Icon weight="duotone" className="h-5 w-5" />
                        </div>
                        <div>
                          <div className="text-base font-bold tracking-tight text-white">
                            {item.title}
                          </div>
                          <div className="mt-0.5 font-mono text-xs text-neutral-400 transition-colors group-hover:text-neutral-200">
                            {item.sub}
                          </div>
                        </div>
                      </div>
                      <ArrowRight
                        weight="bold"
                        className="h-4 w-4 shrink-0 text-white/35 transition-all duration-200 group-hover:translate-x-1 group-hover:text-white"
                      />
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}

          {/* ==================== PAGE 1: TELEMETRY & N95 (Airy Hero + Interactive Modules) ==================== */}
          {activePage === 'telemetry' && (
            <motion.div
              key="stage-telemetry"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.22 }}
              className="mx-auto w-full max-w-4xl space-y-9"
            >
              {/* 1. Clean Hero Identity & Verdict */}
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span
                    className={cn(
                      'inline-flex items-center gap-2 rounded-full border px-3.5 py-1 font-mono text-xs font-extrabold tracking-wide',
                      v.pillBg,
                      v.text
                    )}
                  >
                    <VerdictIcon weight="fill" className="h-4 w-4" />
                    {v.label}
                  </span>

                  <span className="font-mono text-xs text-[#9E95B3]">
                    {selectedSite.standard ?? 'GNSS Timing Reference'}
                  </span>

                  {selectedSite.hardware_holdover_active && (
                    <span className="rounded-full bg-[#10B981]/15 px-3 py-1 font-mono text-[11px] font-bold text-[#10B981] ring-1 ring-[#10B981]/35">
                      {t.rtcEngaged}
                    </span>
                  )}
                </div>

                <h1 className="text-3xl font-extrabold tracking-tight text-[#F7F5FF] sm:text-4xl">
                  {selectedSite.name}
                </h1>

                <p className="max-w-2xl text-sm leading-relaxed text-[#9E95B3] sm:text-base">
                  {selectedSite.recommendation}
                </p>
              </div>

              {/* 2. Two Calm, High-Contrast Hero Readouts */}
              <div className="grid grid-cols-1 gap-6 border-y border-[#A855F7]/15 py-7 sm:grid-cols-2">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-[0.12em] text-[#9E95B3]">
                    {t.metricAttackProb}
                  </div>
                  <div className="mt-2.5 flex items-baseline gap-3 font-mono tabular-nums">
                    <span className={cn('text-5xl font-black tracking-tight', v.text)}>
                      {selectedSite.attack_probability.toFixed(2)}
                    </span>
                    <span className="text-sm text-[#6B6280]">
                      ({probPct} ± {probCiPct}%)
                    </span>
                  </div>
                  <div className="mt-4 h-1.5 max-w-xs overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className="h-full rounded-full transition-all duration-500"
                      style={{ width: `${Math.max(4, probPct)}%`, backgroundColor: v.hex }}
                    />
                  </div>
                </div>

                <div className="sm:border-l sm:border-[#A855F7]/15 sm:pl-8">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[#9E95B3]">
                      {t.metricHoldover}
                    </span>
                    <span
                      title="Припущений локальний генератор (від нього залежить розрахунок N₉₅: OCXO vs TCXO vs Rubidium)"
                      className="rounded-md border border-[#A855F7]/25 bg-[#A855F7]/10 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase text-[#C084FC]"
                    >
                      OSC: {(selectedSite.osc ?? 'ocxo').toUpperCase()}
                    </span>
                  </div>
                  <div className="mt-2.5 flex items-baseline gap-2 font-mono tabular-nums">
                    {selectedSite.n95_minutes !== null ? (
                      <>
                        <span className="text-5xl font-black tracking-tight text-[#F7F5FF]">
                          {selectedSite.n95_minutes.toFixed(1)}
                        </span>
                        <span className="text-lg font-bold text-[#C084FC]">
                          ± {selectedSite.n95_uncertainty_minutes.toFixed(1)} min
                        </span>
                      </>
                    ) : (
                      <span className="text-3xl font-bold tracking-tight text-[#9E95B3]">
                        Немає даних
                      </span>
                    )}
                  </div>
                  <p className="mt-3 text-xs text-[#6B6280]">
                    {t.metricHoldoverSub(selectedSite.clock_cone.tolerance_us.toFixed(1))}
                  </p>
                </div>
              </div>

              {/* 3. Interactive Progressive-Disclosure Action Buttons */}
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => setOpenDrawer('cone')}
                  className="lux-surface group flex flex-col justify-between gap-4 rounded-2xl p-4 text-left transition-all hover:border-[#C084FC]/50 hover:bg-[#19122A] cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#A855F7]/15 text-[#C084FC]">
                      <ChartLineUp weight="duotone" className="h-5 w-5" />
                    </div>
                    <ArrowRight
                      weight="bold"
                      className="h-4 w-4 text-[#6B6280] transition-transform group-hover:translate-x-1 group-hover:text-[#C084FC]"
                    />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-[#F7F5FF]">
                      Конус похибки N₉₅
                    </div>
                    <div className="mt-1 font-mono text-xs text-[#9E95B3]">
                      Графік Калмана · Ліміт {selectedSite.clock_cone.tolerance_us.toFixed(1)} µs
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setOpenDrawer('evidence')}
                  className="lux-surface group flex flex-col justify-between gap-4 rounded-2xl p-4 text-left transition-all hover:border-[#C084FC]/50 hover:bg-[#19122A] cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#A855F7]/15 text-[#C084FC]">
                      <ShieldCheck weight="duotone" className="h-5 w-5" />
                    </div>
                    <ArrowRight
                      weight="bold"
                      className="h-4 w-4 text-[#6B6280] transition-transform group-hover:translate-x-1 group-hover:text-[#C084FC]"
                    />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-[#F7F5FF]">
                      Докази OSNMA ({selectedSite.reasons.length})
                    </div>
                    <div className="mt-1 truncate font-mono text-xs text-[#9E95B3]">
                      {selectedSite.reasons[0]?.label ?? 'Galileo OSNMA'}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setOpenDrawer('clock_specs')}
                  className="lux-surface group flex flex-col justify-between gap-4 rounded-2xl p-4 text-left transition-all hover:border-[#C084FC]/50 hover:bg-[#19122A] cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#A855F7]/15 text-[#C084FC]">
                      <Lightning weight="duotone" className="h-5 w-5" />
                    </div>
                    <ArrowRight
                      weight="bold"
                      className="h-4 w-4 text-[#6B6280] transition-transform group-hover:translate-x-1 group-hover:text-[#C084FC]"
                    />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-[#F7F5FF]">
                      Годинник Δt &amp; Вузли
                    </div>
                    <div className="mt-1 font-mono text-xs text-[#9E95B3]">
                      Δt = {deltaVal} ± {deltaUnc} µs
                    </div>
                  </div>
                </button>
              </div>
            </motion.div>
          )}

          {/* ==================== PAGE 2: GALILEO OSNMA & ISAC ==================== */}
          {activePage === 'osnma' && (
            <motion.div
              key="stage-osnma"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.22 }}
              className="mx-auto w-full max-w-4xl space-y-9"
            >
              <div className="space-y-3">
                <span className="inline-flex items-center gap-2 rounded-full border border-[#A855F7]/30 bg-[#A855F7]/12 px-3 py-1 font-mono text-xs font-bold text-[#C084FC]">
                  GALILEO E1B · 1575.42 MHz · I/NAV
                </span>
                <h1 className="text-3xl font-extrabold tracking-tight text-[#F7F5FF] sm:text-4xl">
                  {selectedSite.osnma_authenticated === undefined
                    ? 'OSNMA: немає даних у поточному записі (no data)'
                    : selectedSite.osnma_authenticated
                    ? `${authedSvs}/${constellation.length} супутників автентифіковано`
                    : 'Порушено криптопідпис OSNMA'}
                </h1>
                <p className="max-w-2xl text-sm leading-relaxed text-[#9E95B3] sm:text-base">
                  Перевірка відкладених ключів TESLA (MACK) та кореневого підпису ECDSA (HKROOT) для {selectedSite.name} із кореляцією між {sites.length} об’єктами мережі ISAC.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setOpenDrawer('osnma_svs')}
                  className="lux-surface group flex flex-col justify-between gap-6 rounded-2xl p-6 text-left transition-all hover:border-[#C084FC]/50 hover:bg-[#19122A] cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#A855F7]/15 text-[#C084FC]">
                      <Planet weight="duotone" className="h-6 w-6" />
                    </div>
                    <ArrowRight
                      weight="bold"
                      className="h-4 w-4 text-[#6B6280] transition-transform group-hover:translate-x-1 group-hover:text-[#C084FC]"
                    />
                  </div>
                  <div>
                    <div className="text-lg font-bold text-[#F7F5FF]">
                      {selectedSite.osnma_authenticated === undefined
                        ? 'Сузір’я Galileo E1B (OSNMA: немає даних)'
                        : `Сузір’я Galileo E1B (${constellation.length} SV)`}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#9E95B3]">
                      Детальні рівні C/N₀ dB-Hz, кути місця та статус тегів HKROOT, ADKD#0 і ADKD#4 по кожному супутнику.
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setOpenDrawer('isac_matrix')}
                  className="lux-surface group flex flex-col justify-between gap-6 rounded-2xl p-6 text-left transition-all hover:border-[#C084FC]/50 hover:bg-[#19122A] cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#A855F7]/15 text-[#C084FC]">
                      <Table weight="duotone" className="h-6 w-6" />
                    </div>
                    <ArrowRight
                      weight="bold"
                      className="h-4 w-4 text-[#6B6280] transition-transform group-hover:translate-x-1 group-hover:text-[#C084FC]"
                    />
                  </div>
                  <div>
                    <div className="text-lg font-bold text-[#F7F5FF]">
                      Матриця операторів ISAC ({sites.length})
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#9E95B3]">
                      Порівняльна таблиця Укренерго, 5G-вузлів, портів та апаратного сенсора з миттєвим переходом на карту.
                    </p>
                  </div>
                </button>
              </div>
            </motion.div>
          )}

          {/* ==================== PAGE 3: FGI METRICS & ROC ==================== */}
          {activePage === 'analytics' && (
            <motion.div
              key="stage-analytics"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.22 }}
              className="mx-auto w-full max-w-4xl space-y-9"
            >
              <div className="space-y-3">
                <span className="inline-flex items-center gap-2 rounded-full border border-[#A855F7]/30 bg-[#A855F7]/12 px-3 py-1 font-mono text-xs font-bold text-[#C084FC]">
                  REAL FGI-SPOOFREPO · {REAL_TG_SFMC_RESULTS.scenarioCode} ({REAL_TG_SFMC_RESULTS.totalSec} s, {REAL_TG_SFMC_RESULTS.fileName})
                </span>
                <h1 className="text-3xl font-extrabold tracking-tight text-[#F7F5FF] sm:text-4xl">
                  До та Після SpoofWatch
                </h1>
              </div>

              <div className="grid grid-cols-1 gap-6 border-y border-[#A855F7]/15 py-7 sm:grid-cols-2">
                <div>
                  <div className="font-mono text-xs font-semibold uppercase text-[#EF4444]">
                    Без SpoofWatch (звичайний приймач)
                  </div>
                  <div className="mt-2 font-mono text-4xl font-black text-[#EF4444]">
                    Ніколи
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#9E95B3]">
                    Позиція зміщена на <strong className="text-[#F7F5FF]">{REAL_TG_SFMC_RESULTS.posJumpAttackMedianM.toFixed(1)} м</strong> (медіана, до {REAL_TG_SFMC_RESULTS.posJumpAttackMaxM} м), {REAL_TG_SFMC_RESULTS.blindSuspectSec} с сліпої зони без попередження. Дрейф годинника ({REAL_TG_SFMC_RESULTS.clockDriftPpm} ppm) не змінювався — підміна позиції, не часу.
                  </p>
                </div>

                <div className="sm:border-l sm:border-[#A855F7]/15 sm:pl-8">
                  <div className="font-mono text-xs font-semibold uppercase text-[#10B981]">
                    Зі SpoofWatch (реальний прогін replay.py)
                  </div>
                  <div className="mt-2 font-mono text-4xl font-black text-[#10B981]">
                    {REAL_TG_SFMC_RESULTS.timeToAlarmSec} с · {REAL_TG_SFMC_RESULTS.attackDistrustSec}/{REAL_TG_SFMC_RESULTS.attackDistrustSec}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[#9E95B3]">
                    <strong className="text-[#F7F5FF]">{REAL_TG_SFMC_RESULTS.falseAlarmsClean} з {REAL_TG_SFMC_RESULTS.cleanSec} с</strong> хибних тривог на чистій ділянці · {REAL_TG_SFMC_RESULTS.blindSuspectSec} с сліпої зони позначено <code className="text-[#F59E0B]">suspect (no_data)</code> · OSNMA: <code className="text-[#9E95B3]">no data</code>.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => setOpenDrawer('roc_curve')}
                  className="lux-surface group flex items-center justify-between rounded-2xl p-5 text-left transition-all hover:border-[#C084FC]/50 hover:bg-[#19122A] cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#A855F7]/15 text-[#C084FC]">
                      <ChartLineUp weight="duotone" className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-[#F7F5FF]">
                        Модельна ROC-чутливість (симуляція)
                      </div>
                      <div className="font-mono text-xs text-[#9E95B3]">
                        1 запис (347 с) — демо · Модель: FPR {activeRoc.fpr.toFixed(3)} · TPR {(activeRoc.tpr * 100).toFixed(1)}%
                      </div>
                    </div>
                  </div>
                  <ArrowRight
                    weight="bold"
                    className="h-4 w-4 text-[#6B6280] transition-transform group-hover:translate-x-1 group-hover:text-[#C084FC]"
                  />
                </button>

                <button
                  type="button"
                  onClick={() => setOpenDrawer('confusion_allan')}
                  className="lux-surface group flex items-center justify-between rounded-2xl p-5 text-left transition-all hover:border-[#C084FC]/50 hover:bg-[#19122A] cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#A855F7]/15 text-[#C084FC]">
                      <Cpu weight="duotone" className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="text-sm font-bold text-[#F7F5FF]">
                        Статистика TG_SFMC &amp; Параметри Калмана
                      </div>
                      <div className="font-mono text-xs text-[#9E95B3]">
                        pos_jump 67.0 м · C/N₀ std 5.54 → 3.55 dB-Hz
                      </div>
                    </div>
                  </div>
                  <ArrowRight
                    weight="bold"
                    className="h-4 w-4 text-[#6B6280] transition-transform group-hover:translate-x-1 group-hover:text-[#C084FC]"
                  />
                </button>
              </div>
            </motion.div>
          )}

          {/* ==================== PAGE 4: SOC & WAZUH SIEM ==================== */}
          {activePage === 'soc' && (
            <motion.div
              key="stage-soc"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.22 }}
              className="mx-auto w-full max-w-4xl space-y-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="text-2xl font-extrabold tracking-tight text-[#F7F5FF] sm:text-3xl">
                    {t.feedTitle}
                  </h1>
                  <p className="mt-1 font-mono text-xs text-[#9E95B3]">
                    MITRE ICS T0857 / T0830 · {filteredEvents.length} записів
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setOpenDrawer('siem_json')}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#9333EA] px-4 py-2.5 text-xs font-bold text-white shadow-[0_8px_24px_rgba(147,51,234,0.35)] transition-colors hover:bg-[#A855F7] cursor-pointer"
                >
                  <Code weight="bold" className="h-4 w-4" />
                  <span>Відкрити Wazuh SIEM JSON</span>
                </button>
              </div>

              <div className="lux-surface max-h-[430px] divide-y divide-[#A855F7]/10 overflow-y-auto rounded-2xl">
                {filteredEvents.map((evt) => {
                  const crit =
                    evt.severity === 'critical' ||
                    evt.severity === 'high' ||
                    evt.status === 'untrusted';
                  const warn =
                    evt.severity === 'warning' ||
                    evt.severity === 'medium' ||
                    evt.status === 'suspicious';
                  const isSel = evt.site_id === selectedSite.id;

                  return (
                    <button
                      key={evt.id}
                      type="button"
                      onClick={() => onSelectSite(evt.site_id)}
                      className={cn(
                        'flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors cursor-pointer',
                        isSel ? 'bg-[#1B142B]' : 'hover:bg-white/[0.025]'
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={cn(
                            'h-2.5 w-2.5 shrink-0 rounded-full',
                            crit
                              ? 'bg-[#EF4444]'
                              : warn
                              ? 'bg-[#F59E0B]'
                              : 'bg-[#10B981]'
                          )}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-[#F7F5FF]">
                              {evt.site_name ?? evt.site_id}
                            </span>
                            <span className="font-mono text-[11px] text-[#6B6280]">
                              {formatUtcTime(evt.ts)}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-xs text-[#9E95B3]">
                            {evt.summary}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-3 font-mono text-xs tabular-nums">
                        <span
                          className={
                            crit
                              ? 'font-bold text-[#EF4444]'
                              : warn
                              ? 'font-bold text-[#F59E0B]'
                              : 'font-bold text-[#10B981]'
                          }
                        >
                          P={evt.attack_probability.toFixed(2)}
                        </span>
                        <span className="text-[#F7F5FF]">
                          {evt.n95_minutes !== null ? `${evt.n95_minutes.toFixed(1)}m` : '—'}
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* ==================== INTERACTIVE FROSTED DETAIL OVERLAY SHEET ==================== */}
      <AnimatePresence>
        {openDrawer && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setOpenDrawer(null)}
            className="absolute inset-0 z-30 flex items-center justify-center bg-[#06050A]/80 p-4 backdrop-blur-md sm:p-8"
          >
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              className="lux-panel-glass flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-3xl p-5 sm:p-6"
            >
              {/* Overlay Header */}
              <div className="flex items-center justify-between border-b border-[#A855F7]/15 pb-3.5">
                <h3 className="text-base font-bold text-[#F7F5FF]">
                  {openDrawer === 'cone' && t.coneTitle}
                  {openDrawer === 'evidence' && t.evidenceTitle}
                  {openDrawer === 'clock_specs' && 'Параметри годинника та синхронізації'}
                  {openDrawer === 'osnma_svs' && t.osnmaStreamTitle}
                  {openDrawer === 'isac_matrix' && t.isacMatrixTitle}
                  {openDrawer === 'roc_curve' && t.rocTitle}
                  {openDrawer === 'confusion_allan' && 'Статистика TG_SFMC (347 с) та Параметри Калмана'}
                  {openDrawer === 'siem_json' && t.siemPayloadTitle}
                </h3>

                <button
                  type="button"
                  onClick={() => setOpenDrawer(null)}
                  className="rounded-xl p-1.5 text-[#9E95B3] hover:bg-white/[0.08] hover:text-[#F7F5FF] cursor-pointer"
                >
                  <X weight="bold" className="h-4 w-4" />
                </button>
              </div>

              {/* Overlay Body */}
              <div className="mt-4 overflow-y-auto pr-1">
                {openDrawer === 'cone' && (
                  <ClockConeChart
                    cone={selectedSite.clock_cone}
                    n95Minutes={selectedSite.n95_minutes}
                    n95UncertaintyMinutes={selectedSite.n95_uncertainty_minutes}
                    status={selectedSite.status}
                    lang={lang}
                  />
                )}

                {openDrawer === 'evidence' && (
                  <div className="space-y-3">
                    {selectedSite.reasons.map((r) => {
                      const ok = r.passed === true;
                      return (
                        <div
                          key={r.code + r.label}
                          className="lux-well flex items-center justify-between gap-3 rounded-xl p-3.5"
                        >
                          <div className="flex items-center gap-3">
                            {ok ? (
                              <CheckCircle weight="fill" className="h-5 w-5 text-[#10B981]" />
                            ) : (
                              <Warning
                                weight="fill"
                                className={cn(
                                  'h-5 w-5',
                                  selectedSite.status === 'untrusted'
                                    ? 'text-[#EF4444]'
                                    : 'text-[#F59E0B]'
                                )}
                              />
                            )}
                            <div>
                              <div className="font-mono text-sm font-bold text-[#F7F5FF]">
                                {r.label}
                              </div>
                              <div className="font-mono text-[11px] text-[#6B6280]">
                                CODE: {r.code}
                              </div>
                            </div>
                          </div>
                          <span
                            className={cn(
                              'rounded-full px-2.5 py-0.5 font-mono text-[10.5px] font-bold',
                              ok
                                ? 'bg-[#10B981]/15 text-[#10B981]'
                                : 'bg-[#EF4444]/15 text-[#EF4444]'
                            )}
                          >
                            {ok ? 'PASS' : 'ALERT'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {openDrawer === 'clock_specs' && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="lux-well rounded-xl p-4">
                      <div className="text-xs text-[#9E95B3]">Зсув часу Δt</div>
                      <div className="mt-1 font-mono text-2xl font-extrabold text-[#F7F5FF]">
                        {deltaVal} ± {deltaUnc} µs
                      </div>
                    </div>
                    <div className="lux-well rounded-xl p-4">
                      <div className="text-xs text-[#9E95B3]">Допуск сектора</div>
                      <div className="mt-1 font-mono text-2xl font-extrabold text-[#C084FC]">
                        ±{selectedSite.clock_cone.tolerance_us.toFixed(1)} µs
                      </div>
                    </div>
                    <div className="lux-well rounded-xl p-4">
                      <div className="text-xs text-[#9E95B3]">Координати вузла</div>
                      <div className="mt-1 font-mono text-sm font-bold text-[#F7F5FF]">
                        {selectedSite.lat.toFixed(4)}°N, {selectedSite.lon.toFixed(4)}°E
                      </div>
                    </div>
                    <div className="lux-well rounded-xl p-4">
                      <div className="text-xs text-[#9E95B3]">Стандарт</div>
                      <div className="mt-1 font-mono text-sm font-bold text-[#F7F5FF]">
                        {selectedSite.standard}
                      </div>
                    </div>
                  </div>
                )}

                {openDrawer === 'osnma_svs' && (
                  constellation.length === 0 ? (
                    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-[#A855F7]/25 bg-[#090711] px-6 py-10 text-center">
                      <div className="font-mono text-sm font-bold text-[#F7F5FF]">
                        Galileo OSNMA: немає даних (no data)
                      </div>
                      <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#9E95B3]">
                        У поточному записі або на приймачі відсутні біти криптопідпису Galileo OSNMA (<code className="text-[#C084FC]">osnma_ok = null</code>). Згідно з контрактом, відсутня перевірка відображається як <code className="text-[#F7F5FF]">no data</code>, а не «VALID» чи «FAIL».
                      </p>
                    </div>
                  ) : (
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {constellation.map((sv) => {
                      const allOk = sv.hkrootOk && sv.mackAdkd0Ok && sv.mackAdkd4Ok;
                      return (
                        <div key={sv.prn} className="lux-well space-y-2.5 rounded-xl p-3.5">
                          <div className="flex items-center justify-between font-mono">
                            <span className="text-sm font-extrabold text-[#F7F5FF]">
                              Galileo {sv.prn}
                            </span>
                            <span className="text-[11px] text-[#6B6280]">
                              {sv.elevDeg}°
                            </span>
                          </div>
                          <div>
                            <div className="flex justify-between font-mono text-[11px]">
                              <span className="text-[#9E95B3]">C/N₀</span>
                              <span className="text-[#F7F5FF]">{sv.cn0DbHz.toFixed(1)} dB-Hz</span>
                            </div>
                            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${Math.min(100, (sv.cn0DbHz / 52) * 100)}%`,
                                  backgroundColor: allOk ? '#C084FC' : '#EF4444',
                                }}
                              />
                            </div>
                          </div>
                          <div className="flex justify-between border-t border-white/[0.06] pt-2 font-mono text-[10px]">
                            <span className={sv.hkrootOk ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                              HK {sv.hkrootOk ? '✓' : '✗'}
                            </span>
                            <span className={sv.mackAdkd0Ok ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                              #0 {sv.mackAdkd0Ok ? '✓' : '✗'}
                            </span>
                            <span className={sv.mackAdkd4Ok ? 'text-[#10B981]' : 'text-[#EF4444]'}>
                              #4 {sv.mackAdkd4Ok ? '✓' : '✗'}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  )
                )}

                {openDrawer === 'isac_matrix' && (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#A855F7]/15 font-mono text-[10.5px] uppercase text-[#6B6280]">
                          <th className="pb-2.5 pr-4">Вузол</th>
                          <th className="pb-2.5 px-3">OSNMA</th>
                          <th className="pb-2.5 px-3">P(attack)</th>
                          <th className="pb-2.5 px-3">N₉₅</th>
                          <th className="pb-2.5 pl-3 text-right">Дія</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.05]">
                        {sites.map((s) => (
                          <tr key={s.id} className="hover:bg-white/[0.03]">
                            <td className="py-2.5 pr-4">
                              <div className="font-semibold text-[#F7F5FF]">{s.name}</div>
                              <div className="text-[11px] text-[#6B6280]">{s.operator}</div>
                            </td>
                            <td className="px-3 py-2.5 font-mono">
                              {s.osnma_authenticated === undefined ? (
                                <span className="text-[#9E95B3]">NO DATA</span>
                              ) : s.osnma_authenticated ? (
                                <span className="text-[#10B981]">VALID ✓</span>
                              ) : (
                                <span className="text-[#EF4444]">FAIL ✗</span>
                              )}
                            </td>
                            <td className="px-3 py-2.5 font-mono font-bold text-[#F7F5FF]">
                              {s.attack_probability.toFixed(2)}
                            </td>
                            <td className="px-3 py-2.5 font-mono text-[#C084FC]">
                              {s.n95_minutes !== null ? `${s.n95_minutes.toFixed(1)} ± ${s.n95_uncertainty_minutes.toFixed(1)}m` : '—'}
                            </td>
                            <td className="py-2.5 pl-3 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenDrawer(null);
                                  onOpenMapForSite(s.id);
                                }}
                                className="rounded-lg bg-[#9333EA]/20 px-2.5 py-1 text-[11px] font-semibold text-[#C084FC] hover:bg-[#9333EA]/35 cursor-pointer"
                              >
                                На карту →
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {openDrawer === 'roc_curve' && (
                  <div className="space-y-4">
                    <div className="rounded-xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 px-3.5 py-2.5 text-xs leading-relaxed text-[#FDE68A]">
                      <strong>Примітка (модельна ілюстрація):</strong> реальний прогін виконано на 1 записі{' '}
                      <code className="font-mono text-white">TG_SFMC (347 с)</code> — цього достатньо для демонстрації
                      (227/227 <code className="font-mono">distrust</code>, 0/95 хибних тривог), але замало для статистичної ROC-кривої. Графік нижче ілюструє теоретичний баланс порогів моделі.
                    </div>
                    <div className="lux-well rounded-xl p-3">
                      <svg viewBox="0 0 420 220" className="h-auto w-full">
                        {[0, 0.25, 0.5, 0.75, 1].map((g) => {
                          const x = 44 + g * 350;
                          const y = 18 + (1 - g) * 172;
                          return (
                            <g key={g}>
                              <line x1={44} y1={y} x2={394} y2={y} stroke="rgba(192,132,252,0.08)" />
                              <line x1={x} y1={18} x2={x} y2={190} stroke="rgba(192,132,252,0.08)" />
                              <text x={38} y={y + 3.5} textAnchor="end" fill="#6B6280" fontSize="9.5" fontFamily="var(--font-mono)">
                                {g.toFixed(2)}
                              </text>
                            </g>
                          );
                        })}
                        <line x1={44} y1={190} x2={394} y2={18} stroke="rgba(255,255,255,0.14)" strokeDasharray="4 4" />
                        <path d="M 44 190 L 46 42 Q 52 22, 85 20 L 394 18" fill="none" stroke="#10B981" strokeWidth="2.8" />
                        <path d="M 44 190 Q 68 58, 165 34 L 394 18" fill="none" stroke="#6B6280" strokeWidth="1.6" strokeDasharray="5 3" />
                        {(() => {
                          const cx = 44 + activeRoc.fpr * 350;
                          const cy = 18 + (1 - activeRoc.tpr) * 172;
                          return (
                            <g>
                              <circle cx={cx} cy={cy} r="10" fill="#C084FC" fillOpacity="0.25" />
                              <circle cx={cx} cy={cy} r="4.8" fill="#C084FC" stroke="#06050A" strokeWidth="2" />
                              <text x={cx + 12} y={cy + 14} fill="#F7F5FF" fontSize="10.5" fontWeight="700" fontFamily="var(--font-mono)">
                                TPR {(activeRoc.tpr * 100).toFixed(1)}% · FPR {activeRoc.fpr.toFixed(3)}
                              </text>
                            </g>
                          );
                        })()}
                      </svg>
                    </div>
                    <div className="flex gap-2">
                      {(['conservative', 'balanced', 'sensitive'] as const).map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => onChangeRocProfile(id)}
                          className={cn(
                            'flex-1 rounded-xl py-2 font-mono text-xs font-semibold cursor-pointer',
                            rocProfile === id
                              ? 'bg-[#9333EA] text-white'
                              : 'bg-[#08060E] text-[#9E95B3] hover:text-[#F7F5FF]'
                          )}
                        >
                          {id.toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {openDrawer === 'confusion_allan' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-3 font-mono">
                      <div className="lux-well rounded-xl p-3.5">
                        <div className="text-xs text-[#9E95B3]">Атака → distrust</div>
                        <div className="mt-1 text-2xl font-extrabold text-[#10B981]">
                          {REAL_TG_SFMC_RESULTS.attackDistrustSec} / {REAL_TG_SFMC_RESULTS.attackDistrustSec}
                        </div>
                      </div>
                      <div className="lux-well rounded-xl p-3.5">
                        <div className="text-xs text-[#9E95B3]">Хибні тривоги (чисто)</div>
                        <div className="mt-1 text-2xl font-extrabold text-[#10B981]">
                          {REAL_TG_SFMC_RESULTS.falseAlarmsClean} / {REAL_TG_SFMC_RESULTS.cleanSec} с
                        </div>
                      </div>
                      <div className="lux-well rounded-xl p-3.5">
                        <div className="text-xs text-[#9E95B3]">Сліпі секунди → suspect</div>
                        <div className="mt-1 text-2xl font-extrabold text-[#F59E0B]">
                          {REAL_TG_SFMC_RESULTS.blindSuspectSec} с (no_data)
                        </div>
                      </div>
                      <div className="lux-well rounded-xl p-3.5">
                        <div className="text-xs text-[#9E95B3]">Час до тривоги</div>
                        <div className="mt-1 text-2xl font-extrabold text-[#C084FC]">
                          {REAL_TG_SFMC_RESULTS.timeToAlarmSec} с (95 → 106 с)
                        </div>
                      </div>
                    </div>
                    <div className="lux-well rounded-xl p-4">
                      <div className="flex items-center justify-between font-mono text-xs">
                        <span className="font-bold text-[#F7F5FF]">Калібрування replay.py (--calibrate 94)</span>
                        <span className="text-[#C084FC]">σ = 14 ns · поріг 34 м</span>
                      </div>
                      <p className="mt-1.5 text-xs leading-relaxed text-[#9E95B3]">
                        Параметри шуму процесу з реального запису <code className="text-[#F7F5FF]">TGS_L1_E1.dat</code>: <code className="text-[#C084FC]">q₁ = 1.483×10⁻¹⁵</code>, <code className="text-[#C084FC]">q₂ = 8.550×10⁻¹⁹</code>. Вердикт: <code className="text-[#F7F5FF]">distrust</code>, причини: <code className="text-[#F7F5FF]">position_jump</code>, <code className="text-[#F7F5FF]">cusum_alarm</code>.
                      </p>
                    </div>
                  </div>
                )}

                {openDrawer === 'siem_json' && (
                  <div className="space-y-3">
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={handleCopySiem}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#9333EA]/20 px-3 py-1.5 text-xs font-semibold text-[#C084FC] hover:bg-[#9333EA]/35 cursor-pointer"
                      >
                        {copiedSiem ? (
                          <>
                            <Check weight="bold" className="h-3.5 w-3.5 text-[#10B981]" />
                            <span className="text-[#10B981]">Скопійовано</span>
                          </>
                        ) : (
                          <>
                            <Copy weight="bold" className="h-3.5 w-3.5" />
                            <span>Копіювати JSON</span>
                          </>
                        )}
                      </button>
                    </div>
                    <pre className="lux-well max-h-[380px] overflow-auto rounded-2xl p-4 font-mono text-xs leading-relaxed text-[#E9E2FA]">
                      {siemJson}
                    </pre>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
