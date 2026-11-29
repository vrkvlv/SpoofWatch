import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { WarningCircle } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import type {
  AttackZone,
  SiteTelemetry,
  SiteType,
  SpoofEvent,
  WorkspacePageId,
} from '@/types/spoofwatch';
import {
  SCENARIOS,
  buildScenarioStage1,
  buildScenarioStage2,
} from '@/data/scenarios';
import {
  checkBackendHealth,
  fetchInitialMockData,
  fetchLiveEvents,
  fetchLiveSites,
  resetBackendScenario,
  triggerBackendScenario,
} from '@/services/api';
import { type UiLang } from '@/data/i18n';
import {
  LeftPageSidebar,
  type RocProfileId,
} from '@/components/LeftPageSidebar';
import { TopPagesBar } from '@/components/TopPagesBar';
import { CenterWorkspaceStage } from '@/components/CenterWorkspaceStage';
import { MapSlideRail } from '@/components/MapSlideRail';
import { ThreatMap } from '@/components/ThreatMap';
import AeroShards from '@/components/ui/AeroShards';

export function App() {
  const [lang, setLang] = useState<UiLang>('en');
  const [activePage, setActivePage] = useState<WorkspacePageId>('general');
  const [isMapOpen, setIsMapOpen] = useState<boolean>(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false);

  const [sites, setSites] = useState<SiteTelemetry[]>([]);
  const [baselineSites, setBaselineSites] = useState<SiteTelemetry[]>([]);
  const [events, setEvents] = useState<SpoofEvent[]>([]);
  const [baselineEvents, setBaselineEvents] = useState<SpoofEvent[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState<string>('substation-kyiv-01');

  const [sectorFilter, setSectorFilter] = useState<'all' | SiteType>('all');
  const [rocProfile, setRocProfile] = useState<RocProfileId>('balanced');
  const [socSeverityFilter, setSocSeverityFilter] = useState<
    'all' | 'critical' | 'warning'
  >('all');

  const [selectedScenarioId, setSelectedScenarioId] =
    useState<string>('fgi_targeted_1');
  const [isRunningScenario, setIsRunningScenario] = useState<boolean>(false);
  const [attackZone, setAttackZone] = useState<AttackZone | null>(null);

  const [useMock, setUseMock] = useState<boolean>(true);
  const [apiBaseUrl, setApiBaseUrl] = useState<string>(
    import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000'
  );
  const [backendOfflineBanner, setBackendOfflineBanner] = useState<string | null>(
    null
  );

  const timersRef = useRef<number[]>([]);

  const clearReplayTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  // Load baseline site metadata and auto-switch to LIVE API if backend is reachable
  useEffect(() => {
    fetchInitialMockData()
      .then(({ sites: initialSites, events: initialEvents }) => {
        setSites(initialSites);
        setBaselineSites(initialSites);
        setEvents(initialEvents);
        setBaselineEvents(initialEvents);
      })
      .catch((err) => console.error('Failed to load initial baseline JSON:', err));

    checkBackendHealth(apiBaseUrl).then((healthy) => {
      if (healthy) {
        setUseMock(false);
      }
    });

    return () => clearReplayTimers();
  }, []);

  // Poll Live Backend API when LIVE API mode is enabled
  useEffect(() => {
    if (useMock) {
      setBackendOfflineBanner(null);
      return;
    }

    let cancelled = false;
    const pollBackend = async () => {
      try {
        const [liveSites, liveEvents] = await Promise.all([
          fetchLiveSites(apiBaseUrl),
          fetchLiveEvents(apiBaseUrl),
        ]);
        if (cancelled) return;
        if (liveSites.length > 0) {
          setSites((prev) => {
            const byId = new Map(prev.map((s) => [s.id, s]));
            for (const ls of liveSites) {
              byId.set(ls.id, ls);
            }
            return Array.from(byId.values());
          });
        }
        if (liveEvents.length > 0) {
          setEvents(liveEvents);
        }
        setBackendOfflineBanner(null);

        const untrusted = liveSites.filter((s) => s.status === 'untrusted');
        if (untrusted.length > 0) {
          const avgLat =
            untrusted.reduce((acc, s) => acc + s.lat, 0) / untrusted.length;
          const avgLon =
            untrusted.reduce((acc, s) => acc + s.lon, 0) / untrusted.length;
          setAttackZone({
            id: 'live-api-zone',
            label: `Shared Threat Zone · ${untrusted.length} Node(s) Untrusted`,
            center: [avgLat, avgLon],
            radiusMeters: 22000,
            severity: 'untrusted',
            affectedOperators: untrusted.length,
            scenarioName: 'Live FastAPI Telemetry',
          });
        } else {
          setAttackZone(null);
        }
      } catch {
        if (!cancelled) {
          setBackendOfflineBanner(
            `Backend offline (${apiBaseUrl}) — showing mock telemetry`
          );
        }
      }
    };

    pollBackend();
    const intervalId = window.setInterval(pollBackend, 1500);
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [useMock, apiBaseUrl]);

  // Run FGI Scenario
  const handleRunScenario = useCallback(
    async (scenarioId: string) => {
      clearReplayTimers();
      setIsRunningScenario(true);
      setSelectedScenarioId(scenarioId);

      const scenarioDef =
        SCENARIOS.find((s) => s.id === scenarioId) ?? SCENARIOS[0];
      setSelectedSiteId(scenarioDef.primarySiteId);

      if (!useMock) {
        try {
          await triggerBackendScenario(scenarioId, apiBaseUrl);
          const [liveSites, liveEvents] = await Promise.all([
            fetchLiveSites(apiBaseUrl),
            fetchLiveEvents(apiBaseUrl),
          ]);
          if (liveSites.length > 0) {
            setSites((prev) => {
              const byId = new Map(prev.map((s) => [s.id, s]));
              for (const ls of liveSites) {
                byId.set(ls.id, ls);
              }
              return Array.from(byId.values());
            });
          }
          if (liveEvents.length > 0) {
            setEvents(liveEvents);
          }
          setIsRunningScenario(false);
          return;
        } catch {
          setBackendOfflineBanner(
            `POST /measurements unreachable — executing local FGI replay`
          );
        }
      }

      const t1 = window.setTimeout(() => {
        const now1 = new Date().toISOString();
        const stage1 = buildScenarioStage1(scenarioId, now1);
        setSites((prev) =>
          prev.map((site) =>
            stage1.updatedSites[site.id]
              ? { ...site, ...stage1.updatedSites[site.id] }
              : site
          )
        );
        setEvents((prev) => [...stage1.newEvents, ...prev].slice(0, 20));
        setAttackZone(stage1.attackZone);
      }, 600);

      const t2 = window.setTimeout(() => {
        const now2 = new Date().toISOString();
        const stage2 = buildScenarioStage2(scenarioId, now2);
        setSites((prev) =>
          prev.map((site) =>
            stage2.updatedSites[site.id]
              ? { ...site, ...stage2.updatedSites[site.id] }
              : site
          )
        );
        setEvents((prev) => [...stage2.newEvents, ...prev].slice(0, 20));
        setAttackZone(stage2.attackZone);
        setIsRunningScenario(false);
      }, 1500);

      timersRef.current.push(t1, t2);
    },
    [useMock, apiBaseUrl]
  );

  const handleReset = useCallback(async () => {
    clearReplayTimers();
    setIsRunningScenario(false);
    setAttackZone(null);

    if (!useMock) {
      try {
        await resetBackendScenario(apiBaseUrl);
      } catch {
        // Fallback to local baseline reset
      }
    }

    const resetEvent: SpoofEvent = {
      id: `evt-reset-${Date.now()}`,
      site_id: 'substation-kyiv-01',
      site_name: 'All Monitored Sites',
      ts: new Date().toISOString(),
      severity: 'info',
      status: 'trusted',
      summary:
        'Scenario reset: Galileo OSNMA cryptographic tags nominal across all 8 nodes',
      attack_probability: 0.02,
      n95_minutes: null,
      osnma_status: 'OK',
      siem_forwarded: false,
    };

    setSites(baselineSites);
    setEvents([resetEvent, ...baselineEvents].slice(0, 20));
  }, [useMock, apiBaseUrl, baselineSites, baselineEvents]);

  // Keyboard Shortcuts: M toggles Map slide, R resets, 1/2/3 runs FGI scenarios
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === 'm' || e.key === 'M' || e.key === 'ь' || e.key === 'Ь') {
        setIsMapOpen((prev) => !prev);
      } else if (e.key === 'Escape' && isMapOpen) {
        setIsMapOpen(false);
      } else if (e.key === 'r' || e.key === 'R' || e.key === 'к' || e.key === 'К') {
        handleReset();
      } else if (e.key === '1') {
        handleRunScenario('fgi_targeted_1');
      } else if (e.key === '2') {
        handleRunScenario('fgi_slow_cusum');
      } else if (e.key === '3') {
        handleRunScenario('fgi_meaconing_south');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMapOpen, handleReset, handleRunScenario]);

  const selectedSite = useMemo(
    () => sites.find((s) => s.id === selectedSiteId) ?? sites[0] ?? null,
    [sites, selectedSiteId]
  );

  const untrustedCount = useMemo(
    () => sites.filter((s) => s.status === 'untrusted').length,
    [sites]
  );

  const alertCount = useMemo(
    () => sites.filter((s) => s.status !== 'trusted').length,
    [sites]
  );

  const isAttackActive = alertCount > 0;

  const handleOpenMapForSite = useCallback((siteId: string) => {
    setSelectedSiteId(siteId);
    setIsMapOpen(true);
  }, []);

  return (
    <div className="relative h-[100dvh] w-screen overflow-hidden bg-black text-[#F7F5FF]">
      {/* Optional Offline Backend Toast */}
      {backendOfflineBanner && (
        <div className="lux-panel-glass fixed left-1/2 top-4 z-[2200] flex -translate-x-1/2 items-center gap-2.5 rounded-full border-[#F59E0B]/40 px-4 py-1.5 text-xs">
          <WarningCircle weight="fill" className="h-4 w-4 text-[#F59E0B]" />
          <span>{backendOfflineBanner}</span>
          <button
            type="button"
            onClick={() => setUseMock(true)}
            className="rounded-full bg-white/10 px-2.5 py-0.5 font-mono text-[10px] font-bold text-[#38BDF8] cursor-pointer"
          >
            MOCK
          </button>
        </div>
      )}

      {/* Dual-Viewport Horizontal Slicing Track (200vw):
          Left 100vw = 4-Zone Main Page Workspace
          Right 100vw = Full-Screen Interactive Threat Map */}
      <motion.div
        initial={false}
        animate={{
          x: isMapOpen ? '-50%' : '0%',
        }}
        transition={{
          type: 'spring',
          stiffness: 270,
          damping: 32,
          mass: 0.9,
        }}
        className="flex h-full w-[200vw]"
      >
        {/* ===================== SLIDE 1: MAIN PAGE WORKSPACE ===================== */}
        <section
          aria-label="Main workspace"
          className="relative z-10 flex h-full w-screen shrink-0 gap-3 p-3 sm:gap-3.5 sm:p-4"
        >
          {/* Stable Full-Width Column: Top GooeyNav Bar + [Left Sidebar | Main Stage] */}
          <div className="flex min-w-0 flex-1 flex-col gap-3 sm:gap-3.5">
            <TopPagesBar
              activePage={activePage}
              useMock={useMock}
              onSelectPage={setActivePage}
              scenarios={SCENARIOS}
              selectedScenarioId={selectedScenarioId}
              onSelectScenario={setSelectedScenarioId}
              onRunScenario={handleRunScenario}
              onReset={handleReset}
              isRunningScenario={isRunningScenario}
              isAttackActive={isAttackActive}
              alertCount={alertCount}
              lang={lang}
              onToggleLang={() => setLang((prev) => (prev === 'uk' ? 'en' : 'uk'))}
            />

            <div className="flex min-h-0 flex-1 gap-3 sm:gap-3.5">
              {/* Left Context Column — collapsible rail, hidden on General hub page */}
              {activePage !== 'general' && (
                <motion.div
                  initial={false}
                  animate={{ width: isSidebarOpen ? 305 : 52 }}
                  transition={{ type: 'spring', stiffness: 320, damping: 32 }}
                  className="hidden h-full shrink-0 md:block"
                >
                  <LeftPageSidebar
                    activePage={activePage}
                    sites={sites}
                    selectedSite={selectedSite}
                    onSelectSite={setSelectedSiteId}
                    sectorFilter={sectorFilter}
                    onChangeSectorFilter={setSectorFilter}
                    scenarios={SCENARIOS}
                    onRunScenario={handleRunScenario}
                    rocProfile={rocProfile}
                    onChangeRocProfile={setRocProfile}
                    events={events}
                    socSeverityFilter={socSeverityFilter}
                    onChangeSocSeverityFilter={setSocSeverityFilter}
                    useMock={useMock}
                    onToggleMock={() => setUseMock((prev) => !prev)}
                    apiBaseUrl={apiBaseUrl}
                    onChangeApiBaseUrl={setApiBaseUrl}
                    onOpenMap={() => setIsMapOpen(true)}
                    isCollapsed={!isSidebarOpen}
                    onToggleCollapse={() => setIsSidebarOpen((prev) => !prev)}
                    lang={lang}
                  />
                </motion.div>
              )}

              <main className="min-h-0 min-w-0 flex-1">
                <CenterWorkspaceStage
                  activePage={activePage}
                  onSelectPage={setActivePage}
                  sites={sites}
                  selectedSite={selectedSite}
                  onSelectSite={setSelectedSiteId}
                  events={events}
                  socSeverityFilter={socSeverityFilter}
                  rocProfile={rocProfile}
                  onChangeRocProfile={setRocProfile}
                  onOpenMapForSite={handleOpenMapForSite}
                  lang={lang}
                />
              </main>
            </div>
          </div>

          {/* Right Vertical Edge Rail: Slide to Threat Map */}
          <MapSlideRail
            direction="to-map"
            onClick={() => setIsMapOpen(true)}
            isAttackActive={isAttackActive}
            untrustedCount={untrustedCount}
            lang={lang}
          />
        </section>

        {/* ===================== SLIDE 2: FULL-SCREEN INTERACTIVE THREAT MAP ===================== */}
        <section
          aria-label="Interactive threat map"
          className="flex h-full w-screen shrink-0 gap-3 p-3 sm:gap-3.5 sm:p-4"
        >
          {/* Return Vertical Edge Rail: Slide back to Page */}
          <MapSlideRail
            direction="to-page"
            onClick={() => setIsMapOpen(false)}
            isAttackActive={isAttackActive}
            untrustedCount={untrustedCount}
            lang={lang}
          />

          <div className="min-w-0 flex-1">
            <ThreatMap
              activePage={activePage}
              events={events}
              useMock={useMock}
              sites={sites}
              selectedSiteId={selectedSite?.id ?? ''}
              onSelectSite={setSelectedSiteId}
              attackZone={attackZone}
              isActiveView={isMapOpen}
              onBackToWorkspace={() => setIsMapOpen(false)}
              scenarios={SCENARIOS}
              selectedScenarioId={selectedScenarioId}
              onSelectScenario={setSelectedScenarioId}
              onRunScenario={handleRunScenario}
              onReset={handleReset}
              isRunningScenario={isRunningScenario}
              isAttackActive={isAttackActive}
              lang={lang}
            />
          </div>
        </section>
      </motion.div>
    </div>
  );
}

export default App;
