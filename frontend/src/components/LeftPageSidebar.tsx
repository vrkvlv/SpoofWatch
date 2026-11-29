import React from 'react';
import {
  Anchor,
  Broadcast,
  CaretLeft,
  CaretRight,
  CheckCircle,
  Cpu,
  Key,
  Lightning,
  Play,
  Plugs,
  PlugsConnected,
} from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import type {
  ScenarioDefinition,
  SiteStatus,
  SiteTelemetry,
  SiteType,
  SpoofEvent,
  WorkspacePageId,
} from '@/types/spoofwatch';
import { UI_COPY, type UiLang } from '@/data/i18n';
import { cn } from '@/lib/utils';

export type RocProfileId = 'conservative' | 'balanced' | 'sensitive';

interface LeftPageSidebarProps {
  activePage: WorkspacePageId;
  sites: SiteTelemetry[];
  selectedSite: SiteTelemetry | null;
  onSelectSite: (id: string) => void;
  sectorFilter: 'all' | SiteType;
  onChangeSectorFilter: (f: 'all' | SiteType) => void;
  scenarios: ScenarioDefinition[];
  onRunScenario: (id: string) => void;
  rocProfile: RocProfileId;
  onChangeRocProfile: (p: RocProfileId) => void;
  events: SpoofEvent[];
  socSeverityFilter: 'all' | 'critical' | 'warning';
  onChangeSocSeverityFilter: (f: 'all' | 'critical' | 'warning') => void;
  useMock: boolean;
  onToggleMock: () => void;
  apiBaseUrl: string;
  onChangeApiBaseUrl: (url: string) => void;
  onOpenMap: () => void;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  lang: UiLang;
}

const STATUS_DOT: Record<SiteStatus, string> = {
  trusted: 'bg-[#10B981]',
  suspicious: 'bg-[#F59E0B]',
  untrusted: 'bg-[#EF4444] animate-pulse',
};

function getSectorIcon(type: SiteType) {
  switch (type) {
    case 'grid':
      return Lightning;
    case 'telecom':
      return Broadcast;
    case 'port':
      return Anchor;
    case 'sensor':
    default:
      return Cpu;
  }
}

export const LeftPageSidebar: React.FC<LeftPageSidebarProps> = ({
  activePage,
  sites,
  selectedSite,
  onSelectSite,
  sectorFilter,
  onChangeSectorFilter,
  scenarios,
  onRunScenario,
  rocProfile,
  onChangeRocProfile,
  events,
  socSeverityFilter,
  onChangeSocSeverityFilter,
  useMock,
  onToggleMock,
  apiBaseUrl,
  onChangeApiBaseUrl,
  isCollapsed,
  onToggleCollapse,
  lang,
}) => {
  const t = UI_COPY[lang];

  const filteredSites =
    sectorFilter === 'all'
      ? sites
      : sites.filter((s) => s.type === sectorFilter);

  const railLabel =
    activePage === 'telemetry'
      ? t.leftTelemetryTitle
      : activePage === 'osnma'
      ? 'Galileo OSNMA'
      : activePage === 'analytics'
      ? lang === 'en' ? 'FGI Metrics' : 'Метрики FGI'
      : 'SOC & SIEM';

  const hasUntrusted = sites.some((s) => s.status === 'untrusted');
  const hasSuspicious = sites.some((s) => s.status === 'suspicious');

  if (isCollapsed) {
    return (
      <button
        type="button"
        onClick={onToggleCollapse}
        title={lang === "en" ? `Expand: ${railLabel}` : `Розгорнути: ${railLabel}`}
        className="lux-surface group flex h-full w-full flex-col items-center justify-between rounded-2xl px-1.5 py-4 text-[#9E95B3] transition-all duration-200 hover:border-[#C084FC]/50 hover:bg-[#19122A] hover:text-[#F7F5FF] cursor-pointer"
      >
        <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-[#C084FC] transition-all group-hover:border-[#C084FC]/50 group-hover:bg-[#A855F7]/20">
          <CaretRight weight="bold" className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
        </div>

        <div className="flex flex-col items-center gap-3">
          <span className="writing-vertical select-none font-mono text-[10.5px] font-bold uppercase tracking-[0.22em] text-[#9E95B3] transition-colors group-hover:text-[#F7F5FF]">
            {railLabel}
          </span>
        </div>

        <span
          className={cn(
            'h-2.5 w-2.5 rounded-full',
            hasUntrusted
              ? 'bg-[#EF4444] animate-pulse'
              : hasSuspicious
              ? 'bg-[#F59E0B]'
              : 'bg-[#10B981]'
          )}
        />
      </button>
    );
  }

  return (
    <aside className="lux-surface relative flex h-full w-full flex-col overflow-hidden rounded-2xl p-4">
      <button
        type="button"
        onClick={onToggleCollapse}
        title={lang === "en" ? "Collapse panel" : "Згорнути панель"}
        aria-label={lang === "en" ? "Collapse panel" : "Згорнути панель"}
        className="absolute right-3 top-3 z-20 flex h-7 w-7 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-[#9E95B3] transition-colors hover:border-[#C084FC]/50 hover:bg-[#A855F7]/15 hover:text-white cursor-pointer"
      >
        <CaretLeft weight="bold" className="h-3.5 w-3.5" />
      </button>
      <div className="flex-1 overflow-y-auto pr-0.5">
        <AnimatePresence mode="wait">
          {activePage === 'telemetry' && (
            <motion.div
              key="ctx-telemetry"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="space-y-4"
            >
              <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-[#9E95B3]">
                {t.leftTelemetryTitle}
              </h2>

              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'all', label: t.navAll },
                    { id: 'grid', label: t.navGrid },
                    { id: 'telecom', label: t.navTelecom },
                    { id: 'port', label: t.navPort },
                    { id: 'sensor', label: t.navSensor },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onChangeSectorFilter(tab.id)}
                    className={cn(
                      'rounded-lg px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer',
                      sectorFilter === tab.id
                        ? 'bg-[#9333EA] text-white'
                        : 'bg-[#08060E] text-[#9E95B3] hover:text-[#F7F5FF]'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                {filteredSites.map((site) => {
                  const isSelected = site.id === selectedSite?.id;
                  const SectorIcon = getSectorIcon(site.type);
                  return (
                    <button
                      key={site.id}
                      type="button"
                      onClick={() => onSelectSite(site.id)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-left transition-all cursor-pointer',
                        isSelected
                          ? 'bg-[#1B142B] ring-1 ring-inset ring-[#A855F7]/45'
                          : 'bg-[#08060E]/70 hover:bg-[#140F20]'
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={cn(
                            'h-2 w-2 shrink-0 rounded-full',
                            STATUS_DOT[site.status]
                          )}
                        />
                        <SectorIcon
                          weight="duotone"
                          className={cn(
                            'h-4 w-4 shrink-0',
                            isSelected ? 'text-[#C084FC]' : 'text-[#6B6280]'
                          )}
                        />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[#F7F5FF]">
                            {site.name}
                          </div>
                          <div className="truncate text-[10.5px] text-[#6B6280]">
                            {site.operator}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-[#9E95B3]">
                        {site.n95_minutes !== null ? `${site.n95_minutes.toFixed(1)}m` : '—'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}

          {activePage === 'osnma' && (
            <motion.div
              key="ctx-osnma"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="space-y-4"
            >
              <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-[#9E95B3]">
                {t.leftOsnmaTitle}
              </h2>

              <div className="space-y-2">
                {[
                  {
                    step: '01 · E1B I/NAV',
                    detail: '1575.42 MHz · 600 bits / 30s',
                    ok: true,
                  },
                  {
                    step: '02 · HKROOT (8b)',
                    detail: 'ECDSA P-256 · DSM-KROOT',
                    ok: true,
                  },
                  {
                    step: '03 · MACK (32b)',
                    detail: 'TESLA Key + HMAC-SHA-256',
                    ok: selectedSite?.status === 'trusted',
                  },
                  {
                    step: '04 · ADKD#0 / #4',
                    detail: 'Ephemeris + GST-UTC Timing',
                    ok: selectedSite?.status === 'trusted',
                  },
                ].map((item) => (
                  <div key={item.step} className="lux-well rounded-xl p-3 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold text-[#F7F5FF]">
                        {item.step}
                      </span>
                      <span
                        className={cn(
                          'h-2 w-2 rounded-full',
                          item.ok ? 'bg-[#10B981]' : 'bg-[#EF4444]'
                        )}
                      />
                    </div>
                    <p className="text-[11px] text-[#9E95B3]">{item.detail}</p>
                  </div>
                ))}
              </div>

              <div className="lux-well rounded-xl p-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F7F5FF]">
                  <Key weight="duotone" className="h-4 w-4 text-[#C084FC]" />
                  <span>Galileo OSNMA (EU Space)</span>
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-[#9E95B3]">
                  {lang === 'en' ? 'The only open satellite standard with cryptographic authentication of time and ephemeris.' : 'Єдиний відкритий супутниковий стандарт із криптографічним підписом часу та ефемерид.'}
                </p>
              </div>
            </motion.div>
          )}

          {activePage === 'analytics' && (
            <motion.div
              key="ctx-analytics"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="space-y-4"
            >
              <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-[#9E95B3]">
                {t.leftAnalyticsTitle}
              </h2>

              <div className="lux-well rounded-xl p-3 space-y-2">
                <div className="text-[11px] font-semibold text-[#F7F5FF]">
                  {t.operatingPointLabel}
                </div>
                {(
                  [
                    { id: 'conservative', title: lang === 'en' ? 'Conservative' : 'Консервативний', meta: 'cusum_h = 12' },
                    { id: 'balanced', title: lang === 'en' ? 'Standard (PR #18)' : 'Штатний (PR #18)', meta: '0.26 FAR/d' },
                    { id: 'sensitive', title: lang === 'en' ? 'High Gate' : 'Підвищений', meta: lang === 'en' ? '6σ gate' : 'гейт 6σ' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeRocProfile(opt.id)}
                    className={cn(
                      'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left transition-all cursor-pointer',
                      rocProfile === opt.id
                        ? 'bg-[#1B142B] ring-1 ring-[#A855F7]/50'
                        : 'hover:bg-white/[0.03]'
                    )}
                  >
                    <span className="text-xs font-semibold text-[#F7F5FF]">
                      {opt.title}
                    </span>
                    <span className="font-mono text-[10.5px] text-[#C084FC]">
                      {opt.meta}
                    </span>
                  </button>
                ))}
              </div>

              <div className="space-y-2">
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-[#6B6280]">
                  {lang === 'en' ? 'Scenarios (TG_SFMC + models)' : 'Сценарії (TG_SFMC + моделі)'}
                </div>
                {scenarios.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => onRunScenario(sc.id)}
                    className="lux-well group flex w-full items-center justify-between gap-2 rounded-xl p-2.5 text-left transition-all hover:border-[#A855F7]/45 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <div className="font-mono text-xs font-bold text-[#F7F5FF]">
                        {sc.code}
                      </div>
                      <div className="truncate text-[10.5px] text-[#9E95B3]">
                        {sc.durationSec}s · {sc.bands}
                      </div>
                    </div>
                    <Play
                      weight="fill"
                      className="h-3.5 w-3.5 shrink-0 text-[#EF4444] transition-transform group-hover:scale-110"
                    />
                  </button>
                ))}
              </div>
            </motion.div>
          )}

          {activePage === 'soc' && (
            <motion.div
              key="ctx-soc"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              className="space-y-4"
            >
              <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-[#9E95B3]">
                {t.leftSocTitle}
              </h2>

              <div className="lux-well rounded-xl p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-[#F7F5FF]">
                    {lang === 'en' ? 'Data Source' : 'Джерело даних'}
                  </span>
                  <button
                    type="button"
                    onClick={onToggleMock}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-mono text-[10.5px] font-bold cursor-pointer',
                      useMock
                        ? 'bg-white/[0.07] text-[#F7F5FF]'
                        : 'bg-[#9333EA]/25 text-[#C084FC] ring-1 ring-[#A855F7]/50'
                    )}
                  >
                    {useMock ? (
                      <>
                        <Plugs className="h-3.5 w-3.5" />
                        MOCK
                      </>
                    ) : (
                      <>
                        <PlugsConnected weight="fill" className="h-3.5 w-3.5" />
                        LIVE API
                      </>
                    )}
                  </button>
                </div>

                <input
                  type="text"
                  value={apiBaseUrl}
                  onChange={(e) => onChangeApiBaseUrl(e.target.value)}
                  className="w-full rounded-lg border border-[#A855F7]/20 bg-[#120D1E] px-2.5 py-1.5 font-mono text-xs text-[#F7F5FF] focus:border-[#C084FC] focus:outline-none"
                />
              </div>

              <div className="flex gap-1.5">
                {(
                  [
                    { id: 'all', label: `${lang === 'en' ? 'All' : 'Усі'} (${events.length})` },
                    { id: 'critical', label: lang === 'en' ? 'Critical' : 'Критичні' },
                    { id: 'warning', label: lang === 'en' ? 'Suspicious' : 'Підозрілі' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => onChangeSocSeverityFilter(f.id)}
                    className={cn(
                      'flex-1 rounded-lg py-1.5 text-[11px] font-semibold transition-colors cursor-pointer',
                      socSeverityFilter === f.id
                        ? 'bg-[#9333EA] text-white'
                        : 'bg-[#08060E] text-[#9E95B3] hover:text-[#F7F5FF]'
                    )}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="lux-well rounded-xl p-3 space-y-2">
                <div className="text-[11px] font-bold text-[#F7F5FF]">
                  {lang === 'en' ? 'SOC Playbook (MITRE T0857)' : 'Плейбук SOC (MITRE T0857)'}
                </div>
                {[
                  lang === 'en' ? '1. Verify Galileo OSNMA / checks_used' : '1. Перевірити Galileo OSNMA / checks_used',
                  lang === 'en' ? '2. Switch to local OCXO/RTC holdover' : '2. Перейти на локальний OCXO/RTC',
                  lang === 'en' ? '3. Lock autonomous N₉₅ holdover window' : '3. Зафіксувати вікно запасу N₉₅',
                  lang === 'en' ? '4. Cross-check neighboring ISAC nodes' : '4. Звірити сусідні вузли ISAC',
                ].map((step) => (
                  <div
                    key={step}
                    className="flex items-start gap-2 text-[11px] text-[#9E95B3]"
                  >
                    <CheckCircle
                      weight="fill"
                      className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#10B981]"
                    />
                    <span>{step}</span>
                  </div>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </aside>
  );
};
