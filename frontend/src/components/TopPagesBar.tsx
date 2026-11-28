import React, { useMemo } from 'react';
import {
  ChartLineUp,
  Cpu,
  ShieldCheck,
  SquaresFour,
  TerminalWindow,
} from '@phosphor-icons/react';
import type { ScenarioDefinition, WorkspacePageId } from '@/types/spoofwatch';
import { UI_COPY, type UiLang } from '@/data/i18n';
import GooeyNav, { type GooeyNavItem } from '@/components/ui/GooeyNav';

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

const PAGE_ORDER: WorkspacePageId[] = [
  'general',
  'telemetry',
  'osnma',
  'analytics',
  'soc',
];

export const TopPagesBar: React.FC<TopPagesBarProps> = ({
  activePage,
  onSelectPage,
  isAttackActive,
  alertCount,
  lang,
}) => {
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

  return (
    <header className="relative z-[1200] flex shrink-0 items-center justify-center py-1">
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
    </header>
  );
};
