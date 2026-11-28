import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowCounterClockwise,
  CaretDown,
  Check,
  CircleNotch,
  Play,
  RadioButton,
} from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import type { ScenarioDefinition } from '@/types/spoofwatch';
import { UI_COPY, type UiLang } from '@/data/i18n';
import { cn } from '@/lib/utils';

const menuVariants = {
  hidden: { opacity: 0, scale: 0.97, y: -4 },
  visible: {
    opacity: 1,
    scale: 1,
    y: 0,
    transition: {
      type: 'spring' as const,
      stiffness: 400,
      damping: 24,
      staggerChildren: 0.035,
      delayChildren: 0.01,
    },
  },
  exit: {
    opacity: 0,
    scale: 0.97,
    y: -4,
    transition: { duration: 0.12 },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: -4 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      type: 'spring' as const,
      stiffness: 350,
      damping: 22,
    },
  },
};

interface ScenarioActionDropdownProps {
  scenarios: ScenarioDefinition[];
  selectedScenarioId: string;
  onSelectScenario: (scenarioId: string) => void;
  onRunScenario: (scenarioId: string) => void;
  onReset: () => void;
  isRunning: boolean;
  isAttackActive: boolean;
  lang: UiLang;
}

export const ScenarioActionDropdown: React.FC<ScenarioActionDropdownProps> = ({
  scenarios,
  selectedScenarioId,
  onSelectScenario,
  onRunScenario,
  onReset,
  isRunning,
  isAttackActive,
  lang,
}) => {
  const [open, setOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const t = UI_COPY[lang];

  const selectedScenario =
    scenarios.find((s) => s.id === selectedScenarioId) ?? scenarios[0];

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  return (
    <div ref={containerRef} className="relative flex items-center gap-2">
      <div className="inline-flex items-stretch rounded-xl shadow-[0_8px_24px_rgba(0,0,0,0.55)]">
        <button
          type="button"
          disabled={isRunning}
          onClick={() => onRunScenario(selectedScenario.id)}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          className={cn(
            'group relative inline-flex items-center gap-2 rounded-l-xl px-3.5 py-2 text-xs font-bold tracking-tight transition-all cursor-pointer active:scale-[0.99]',
            isRunning
              ? 'bg-[#1B142B] text-[#C084FC] cursor-wait border border-[#A855F7]/30'
              : 'bg-[#F7F5FF] text-[#06050A] hover:bg-white'
          )}
        >
          {isRunning ? (
            <>
              <CircleNotch weight="bold" className="h-3.5 w-3.5 animate-spin text-[#C084FC]" />
              <span className="whitespace-nowrap">{t.replayingScenario}</span>
            </>
          ) : (
            <>
              <motion.span
                animate={isHovered ? { x: 1.5, scale: 1.08 } : { x: 0, scale: 1 }}
                transition={{ type: 'spring', stiffness: 450, damping: 16 }}
                className="flex items-center justify-center text-[#EF4444]"
              >
                <Play weight="fill" className="h-3.5 w-3.5" />
              </motion.span>
              <span className="whitespace-nowrap">
                {t.runScenarioPrefix} {selectedScenario.shortLabel}
              </span>
            </>
          )}
        </button>

        <div className="w-[1px] bg-[#06050A]/20" />

        <button
          type="button"
          disabled={isRunning}
          aria-label="Choose scenario"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
          className={cn(
            'inline-flex items-center justify-center rounded-r-xl px-2.5 py-2 transition-colors cursor-pointer',
            isRunning
              ? 'bg-[#1B142B] text-[#9E95B3] cursor-wait border-y border-r border-[#A855F7]/30'
              : 'bg-[#EAE4F8] text-[#06050A] hover:bg-white'
          )}
        >
          <motion.div
            animate={{ rotate: open ? 180 : 0 }}
            transition={{ type: 'spring', stiffness: 250, damping: 18 }}
            className="flex items-center justify-center"
          >
            <CaretDown weight="bold" className="h-3.5 w-3.5" />
          </motion.div>
        </button>
      </div>

      <button
        type="button"
        disabled={isRunning}
        onClick={onReset}
        title="Shortcut: R"
        className={cn(
          'inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-all cursor-pointer active:scale-[0.98]',
          isAttackActive
            ? 'border-[#10B981]/50 bg-[#10B981]/15 text-[#10B981] hover:bg-[#10B981]/25'
            : 'border-[#A855F7]/25 bg-[#120D1E] text-[#9E95B3] hover:border-[#C084FC]/50 hover:text-[#F7F5FF]'
        )}
      >
        <ArrowCounterClockwise weight="bold" className="h-3.5 w-3.5" />
        <span className="whitespace-nowrap">{t.resetBtn}</span>
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial="hidden"
            animate="visible"
            exit="exit"
            variants={menuVariants}
            className="lux-panel-glass absolute right-0 top-full z-[1600] mt-2 w-[380px] rounded-2xl p-2"
          >
            <div className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-[#6B6280]">
              {t.chooseScenarioHeader}
            </div>
            <div className="flex flex-col gap-1">
              {scenarios.map((scenario) => {
                const isSelected = scenario.id === selectedScenario.id;
                return (
                  <motion.button
                    key={scenario.id}
                    type="button"
                    variants={itemVariants}
                    onClick={() => {
                      onSelectScenario(scenario.id);
                      setOpen(false);
                      onRunScenario(scenario.id);
                    }}
                    className={cn(
                      'flex w-full items-start gap-2.5 rounded-xl p-2.5 text-left transition-colors cursor-pointer',
                      isSelected
                        ? 'bg-[#1B142B] ring-1 ring-inset ring-[#A855F7]/40'
                        : 'hover:bg-white/[0.04]'
                    )}
                  >
                    <span className="mt-0.5 shrink-0 rounded-md bg-[#08060E] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#C084FC] ring-1 ring-[#A855F7]/25">
                      {scenario.code}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#F7F5FF]">
                          {scenario.shortLabel}
                        </span>
                        {isSelected && (
                          <Check weight="bold" className="h-3.5 w-3.5 text-[#C084FC]" />
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-[#6B6280]">
                        {scenario.bands} · {scenario.durationSec}s
                      </div>
                      <p className="mt-1 text-[11px] leading-snug text-[#9E95B3]">
                        {scenario.description}
                      </p>
                    </div>
                  </motion.button>
                );
              })}
            </div>

            <div className="mt-1.5 border-t border-[#A855F7]/15 pt-1.5">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onReset();
                }}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-xs font-semibold text-[#10B981] hover:bg-[#10B981]/10 cursor-pointer"
              >
                <span className="inline-flex items-center gap-2">
                  <RadioButton weight="fill" className="h-3.5 w-3.5" />
                  {t.resetAllTrusted}
                </span>
                <span className="font-mono text-[10px] text-[#6B6280]">[R]</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
