import React, { useMemo } from 'react';
import {
  ChartLineUp,
  Cpu,
  GlobeSimple,
  ShieldCheck,
  TerminalWindow,
} from '@phosphor-icons/react';
import type { ScenarioDefinition, WorkspacePageId } from '@/types/spoofwatch';
import { UI_COPY, type UiLang } from '@/data/i18n';
import GooeyNav, { type GooeyNavItem } from '@/components/ui/GooeyNav';
import { ScenarioActionDropdown } from '@/components/ui/scenario-action-dropdown';

interface TopPagesBarProps {
  activePage: WorkspacePageId;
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

const PAGE_ORDER: WorkspacePageId[] = ['telemetry', 'osnma', 'analytics', 'soc'];

export const TopPagesBar: React.FC<TopPagesBarProps> = ({
  activePage,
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
  const t = UI_COPY[lang];

  const activeIndex = Math.max(0, PAGE_ORDER.indexOf(activePage));

  const navItems: GooeyNavItem[] = useMemo(
    () => [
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

  return (
    <header className="relative z-[1200] flex shrink-0 flex-wrap items-center justify-between gap-3 py-0.5">
      {/* Liquid WebGL2 GooeyNav for Page Switching ("СТОРІНКИ") */}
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

      {/* Right Action Cluster: Language + FGI Scenario Runner */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleLang}
          title="Switch language (UA / EN)"
          className="inline-flex items-center gap-1.5 rounded-full border border-[#A855F7]/25 bg-[#120D1E] px-3 py-2 font-mono text-[11px] font-semibold text-[#9E95B3] transition-colors hover:border-[#C084FC]/50 hover:text-[#F7F5FF] cursor-pointer"
        >
          <GlobeSimple className="h-3.5 w-3.5 text-[#C084FC]" />
          <span>{lang.toUpperCase()}</span>
        </button>

        <ScenarioActionDropdown
          scenarios={scenarios}
          selectedScenarioId={selectedScenarioId}
          onSelectScenario={onSelectScenario}
          onRunScenario={onRunScenario}
          onReset={onReset}
          isRunning={isRunningScenario}
          isAttackActive={isAttackActive}
          lang={lang}
        />
      </div>
    </header>
  );
};
