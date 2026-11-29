import React, { useMemo, useState } from 'react';
import {
  ArrowCounterClockwise,
  ChartLineUp,
  Cpu,
  GlobeSimple,
  Info,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  SquaresFour,
  TerminalWindow,
  X,
} from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import type { ScenarioDefinition, WorkspacePageId } from '@/types/spoofwatch';
import { UI_COPY, type UiLang } from '@/data/i18n';
import GooeyNav, { type GooeyNavItem } from '@/components/ui/GooeyNav';
import { cn } from '@/lib/utils';

interface TopPagesBarProps {
  activePage: WorkspacePageId;
  useMock?: boolean;
  onSelectPage: (page: WorkspacePageId) => void;
  scenarios: ScenarioDefinition[];
  selectedScenarioId: string;
  onSelectScenario: (id: string) => void;
  onRunScenario: (id: string) => void;
  onReset: () => void;
  isRunningScenario: boolean;
  isAttackActive: boolean;
  alertCount: number;
  lang: UiLang;
  onToggleLang: () => void;
}

const PAGE_ORDER: WorkspacePageId[] = [
  'general',
  'telemetry',
  'osnma',
  'analytics',
  'soc',
];

export const TopPagesBar: React.FC<TopPagesBarProps> = ({
  activePage,
  useMock = false,
  onSelectPage,
  scenarios,
  selectedScenarioId,
  onSelectScenario,
  onRunScenario,
  onReset,
  isRunningScenario,
  isAttackActive,
  alertCount,
  lang,
  onToggleLang,
}) => {
  const [simOpen, setSimOpen] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const t = UI_COPY[lang];

  const activeIndex = Math.max(0, PAGE_ORDER.indexOf(activePage));

  const navItems: GooeyNavItem[] = useMemo(
    () => [
      {
        label: 'General',
        icon: <SquaresFour weight="duotone" />,
      },
      {
        label: t.pageTelemetry,
        icon: <Cpu weight="duotone" />,
      },
      {
        label: t.pageOsnma,
        icon: <ShieldCheck weight="duotone" />,
      },
      {
        label: t.pageAnalytics,
        icon: <ChartLineUp weight="duotone" />,
      },
      {
        label:
          isAttackActive && alertCount > 0
            ? `${t.pageSoc} (${alertCount})`
            : t.pageSoc,
        icon: <TerminalWindow weight="duotone" />,
      },
    ],
    [t, isAttackActive, alertCount]
  );

  const cycleScenario = () => {
    const idx = scenarios.findIndex((s) => s.id === selectedScenarioId);
    const next = scenarios[(idx + 1) % scenarios.length];
    if (next) onSelectScenario(next.id);
  };

  const currentScenario =
    scenarios.find((s) => s.id === selectedScenarioId) ?? scenarios[0];

  return (
    <header className="relative z-[1200] flex shrink-0 items-center justify-center py-1">
      {/* Hidden Compact Simulation Trigger (Top-Left, expands ~2cm to the right) */}
      {activePage !== 'general' && (
        <div className="absolute left-0 top-1/2 -translate-y-1/2 flex items-center">
          <div className="flex items-center rounded-full border border-white/15 bg-[#090711]/90 p-1 shadow-lg backdrop-blur-md">
            <button
              type="button"
              onClick={() => { setSimOpen((v) => { if (v) setInfoOpen(false); return !v; }); }}
              title={lang === 'en' ? (simOpen ? 'Hide simulation controls' : 'Open attack simulation') : (simOpen ? 'Сховати панель симуляції' : 'Відкрити симуляцію атаки')}
              className={cn(
                'relative flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer',
                simOpen
                  ? 'bg-white/10 text-white'
                  : 'text-[#C084FC] hover:bg-white/10 hover:text-white'
              )}
            >
              {simOpen ? (
                <X weight="bold" className="h-3.5 w-3.5" />
              ) : (
                <Play weight="fill" className="h-3.5 w-3.5" />
              )}
              {!simOpen && isAttackActive && (
                <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[#EF4444] animate-pulse" />
              )}
            </button>

            <AnimatePresence initial={false}>
              {simOpen && (
                <motion.div
                  initial={{ width: 0, opacity: 0 }}
                  animate={{ width: 'auto', opacity: 1 }}
                  exit={{ width: 0, opacity: 0 }}
                  transition={{ duration: 0.2, ease: 'easeOut' }}
                  className="flex items-center gap-1 overflow-hidden pl-1 pr-1"
                >
                  <button
                    type="button"
                    disabled={isRunningScenario}
                    onClick={() => onRunScenario(selectedScenarioId)}
                    title={lang === 'en' ? `Run: ${currentScenario?.shortLabel ?? selectedScenarioId}` : `Запустити: ${currentScenario?.shortLabel ?? selectedScenarioId}`}
                    className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-2.5 text-[11px] font-bold text-black transition-colors hover:bg-neutral-200 disabled:opacity-50 cursor-pointer"
                  >
                    <Play weight="fill" className="h-3 w-3 text-[#9333EA]" />
                    <span>{currentScenario?.code === 'TG_SFMC' ? 'TG_SFMC' : currentScenario?.code === 'TEXBAT_ds3_SIM' ? 'TEXBAT' : 'Meacon'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={cycleScenario}
                    title={lang === "en" ? "Switch scenario (TG_SFMC / TEXBAT / Meaconing)" : "Змінити сценарій (TG_SFMC / TEXBAT / Meaconing)"}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#9E95B3] transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <SlidersHorizontal weight="bold" className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={onReset}
                    title={lang === "en" ? "Reset attack (R)" : "Скинути атаку (R)"}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#9E95B3] transition-colors hover:bg-white/10 hover:text-white cursor-pointer"
                  >
                    <ArrowCounterClockwise weight="bold" className="h-3.5 w-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setInfoOpen((v) => !v)}
                    title={lang === "en" ? "Simulation & mode info" : "Пояснення симуляції та режимів"}
                    className={cn(
                      'flex h-7 w-7 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer',
                      infoOpen
                        ? 'bg-[#A855F7]/25 text-[#C084FC]'
                        : 'text-[#9E95B3] hover:bg-white/10 hover:text-white'
                    )}
                  >
                    <Info weight="bold" className="h-3.5 w-3.5" />
                  </button>

                  <span
                    title={lang === 'en' ? (useMock ? 'Offline mode (MOCK)' : 'Live server (LIVE API)') : (useMock ? 'Офлайн-режим (MOCK)' : 'Живий сервер (LIVE API)')}
                    className={cn(
                      'ml-0.5 h-2 w-2 shrink-0 rounded-full',
                      useMock ? 'bg-[#9E95B3]' : 'bg-[#10B981]'
                    )}
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <AnimatePresence>
            {simOpen && infoOpen && (
              <motion.div
                initial={{ opacity: 0, y: -6, scale: 0.98 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.98 }}
                transition={{ duration: 0.16 }}
                className="absolute left-0 top-full mt-2 w-[315px] rounded-2xl border border-[#A855F7]/25 bg-[#090711]/95 p-3.5 text-left shadow-2xl backdrop-blur-xl"
              >
                <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/[0.08]">
                  <span className="font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#C084FC]">
                    {lang === 'en' ? 'Attack Test Panel' : 'Панель тестування атак'}
                  </span>
                  <span
                    className={cn(
                      'rounded px-1.5 py-0.5 font-mono text-[10px] font-bold',
                      useMock
                        ? 'bg-white/10 text-[#9E95B3]'
                        : 'bg-[#10B981]/15 text-[#10B981]'
                    )}
                  >
                    {useMock ? 'MOCK' : 'LIVE API'}
                  </span>
                </div>

                <div className="mt-2.5 space-y-2 text-[11.5px] leading-relaxed text-[#9E95B3]">
                  <p>
                    <strong className="text-[#F7F5FF]">{lang === "en" ? "Selected scenario:" : "Обраний сценарій:"}</strong>{' '}
                    {currentScenario?.shortLabel}
                  </p>
                  <p className="text-[11px] text-[#9E95B3]/90">
                    {currentScenario?.description}
                  </p>
                  <div className="rounded-xl border border-white/[0.07] bg-white/[0.03] px-2.5 py-2 text-[10.5px] space-y-1">
                    <div>
                      <strong className="text-[#10B981]">● LIVE API:</strong> {lang === 'en' ? 'sends real' : 'шле реальні'}{' '}
                      <code className="font-mono text-[#F7F5FF]">POST /measurements</code> {lang === 'en' ? 'to FastAPI &' : 'у FastAPI та'}{' '}
                      <code className="font-mono text-[#F7F5FF]">math/detector.py</code>.
                    </div>
                    <div>
                      <strong className="text-[#9E95B3]">● MOCK:</strong> {lang === 'en' ? 'offline browser demo without backend.' : 'офлайн-показ у браузері без сервера.'}
                    </div>
                    <div className="pt-0.5 text-[#6B6280]">
                      {lang === 'en' ? 'Controls: ▶ run · ⇄ cycle scenario · ↺ reset (R).' : 'Кнопки: ▶ запуск · ⇄ вибір сценарію · ↺ скидання (R).'}
                    </div>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      <GooeyNav
        items={navItems}
        activeIndex={activeIndex}
        onChange={(idx) => {
          const targetPage = PAGE_ORDER[idx];
          if (targetPage) onSelectPage(targetPage);
        }}
        theme="dark"
        size="sm"
        frame
        color="#9333EA"
        activeTextColor="#FFFFFF"
        colors={['#A855F7', '#C084FC', '#7E22CE']}
        animationTime={560}
        particleCount={14}
        spread={48}
        gooeyness={0.55}
        wobble={0.5}
      />

      {/* Top-Right Compact EN / UA Language Switcher */}
      <button
        type="button"
        onClick={onToggleLang}
        title={lang === 'en' ? 'Switch to Ukrainian (UA)' : 'Перемкнути на англійську (EN)'}
        className="absolute right-0 top-1/2 -translate-y-1/2 inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#090711]/90 px-3 py-1.5 font-mono text-[11px] font-bold tracking-wide text-[#F7F5FF] shadow-lg backdrop-blur-md transition-colors hover:border-white/45 hover:bg-white/[0.08] cursor-pointer"
      >
        <GlobeSimple weight="duotone" className="h-3.5 w-3.5 text-[#C084FC]" />
        <span>{lang === 'en' ? 'EN' : 'UA'}</span>
      </button>
    </header>
  );
};
