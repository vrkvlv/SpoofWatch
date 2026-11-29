import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  ArrowCounterClockwise,
  ChartLineUp,
  Cpu,
  Play,
  ShieldCheck,
  TerminalWindow,
  WifiSlash,
} from '@phosphor-icons/react';
import type {
  AttackZone,
  ScenarioDefinition,
  SiteStatus,
  SiteTelemetry,
  SiteType,
  SpoofEvent,
  WorkspacePageId,
} from '@/types/spoofwatch';
import { UI_COPY, type UiLang } from '@/data/i18n';
import { REAL_TG_SFMC_RESULTS } from '@/data/realResults';
import DecryptedText from '@/components/ui/DecryptedText';
import { cn } from '@/lib/utils';

interface ThreatMapProps {
  activePage: WorkspacePageId;
  events: SpoofEvent[];
  useMock: boolean;
  sites: SiteTelemetry[];
  selectedSiteId: string;
  onSelectSite: (siteId: string) => void;
  attackZone: AttackZone | null;
  isActiveView: boolean;
  onBackToWorkspace: () => void;
  scenarios: ScenarioDefinition[];
  selectedScenarioId: string;
  onSelectScenario: (id: string) => void;
  onRunScenario: (id: string) => void;
  onReset: () => void;
  isRunningScenario: boolean;
  isAttackActive: boolean;
  lang: UiLang;
}

const STATUS_HEX: Record<SiteStatus, string> = {
  trusted: '#10B981',
  suspicious: '#F59E0B',
  untrusted: '#EF4444',
};

function getSectorGlyphSvg(type: SiteTelemetry['type']): string {
  switch (type) {
    case 'grid':
      return `<path d="M13 2L4.5 13.5H11L10 22L19.5 10.5H13L13 2Z" fill="currentColor"/>`;
    case 'telecom':
      return `<path d="M12 10a2 2 0 100 4 2 2 0 000-4zm-4.95-2.95a7 7 0 000 9.9l1.41-1.41a5 5 0 010-7.08L7.05 7.05zm9.9 0l-1.41 1.41a5 5 0 010 7.08l1.41 1.41a7 7 0 000-9.9zM11 15h2v7h-2v-7z" fill="currentColor"/>`;
    case 'port':
      return `<path d="M12 2a3 3 0 00-1 5.83V11H8v2h3v6.92A8.001 8.001 0 014.07 14H2a10 10 0 0020 0h-2.07A8.001 8.001 0 0113 19.92V13h3v-2h-3V7.83A3 3 0 0012 2zm0 2a1 1 0 110 2 1 1 0 010-2z" fill="currentColor"/>`;
    case 'sensor':
    default:
      return `<circle cx="12" cy="12" r="3.5" fill="currentColor"/><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 2"/>`;
  }
}

function createSiteMarkerIcon(site: SiteTelemetry, isSelected: boolean): L.DivIcon {
  const hex = STATUS_HEX[site.status];
  const pulseClass =
    site.status === 'untrusted'
      ? 'marker-pulse-red'
      : site.status === 'suspicious'
      ? 'marker-pulse-amber'
      : '';

  const size = isSelected ? 42 : 34;
  const ringStyle = isSelected
    ? `box-shadow: 0 0 0 3px #C084FC, 0 8px 26px ${hex}88;`
    : `box-shadow: 0 6px 16px rgba(0,0,0,0.7), 0 0 12px ${hex}44;`;

  const liveBadge = site.is_live_sensor
    ? `<span style="position:absolute;top:-6px;right:-8px;background:#C084FC;color:#06050A;font-size:8px;font-weight:800;padding:1px 4px;border-radius:4px;letter-spacing:0.04em;">LIVE</span>`
    : '';

  const html = `
    <div style="position:relative;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;">
      ${
        pulseClass
          ? `<span class="${pulseClass}" style="position:absolute;inset:-5px;border-radius:9999px;background:${hex}40;border:1.5px solid ${hex};pointer-events:none;"></span>`
          : ''
      }
      <div style="position:relative;width:${size}px;height:${size}px;border-radius:9999px;background:#120D1E;border:2px solid ${hex};${ringStyle}display:flex;align-items:center;justify-content:center;color:${hex};transition:all 0.2s ease;">
        <svg viewBox="0 0 24 24" width="${isSelected ? 18 : 15}" height="${
    isSelected ? 18 : 15
  }">${getSectorGlyphSvg(site.type)}</svg>
        ${liveBadge}
      </div>
    </div>
  `;

  return L.divIcon({
    html,
    className: 'spoofwatch-custom-marker',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

const UKRAINE_OUTLINE_LATLNGS: L.LatLngExpression[] = [
  [51.5, 23.9],
  [51.9, 25.8],
  [51.5, 28.2],
  [52.2, 31.8],
  [52.3, 33.8],
  [50.4, 36.2],
  [49.8, 38.2],
  [48.2, 39.9],
  [47.1, 38.2],
  [46.1, 35.0],
  [44.4, 33.8],
  [45.3, 32.5],
  [46.2, 31.2],
  [45.3, 29.6],
  [45.4, 28.2],
  [47.9, 28.0],
  [48.3, 26.6],
  [47.9, 24.5],
  [48.4, 22.2],
  [49.5, 22.7],
  [50.5, 23.9],
  [51.5, 23.9],
];

export const ThreatMap: React.FC<ThreatMapProps> = ({
  activePage,
  events,
  useMock,
  sites,
  selectedSiteId,
  onSelectSite,
  attackZone,
  isActiveView,
  scenarios,
  onRunScenario,
  onReset,
  isRunningScenario,
  lang,
}) => {
  const [sectorFilter, setSectorFilter] = useState<'all' | SiteType>('all');
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const zoneLayerRef = useRef<L.LayerGroup | null>(null);
  const [tilesOffline, setTilesOffline] = useState(false);

  const t = UI_COPY[lang];
  const selectedSite = sites.find((s) => s.id === selectedSiteId) ?? sites[0];

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [48.8, 31.4],
      zoom: 6,
      minZoom: 5,
      maxZoom: 15,
      zoomControl: false,
    });

    L.control.zoom({ position: 'bottomright' }).addTo(map);

    const fallbackGroup = L.layerGroup().addTo(map);
    for (let lat = 44; lat <= 53; lat += 2) {
      L.polyline(
        [
          [lat, 21],
          [lat, 41],
        ],
        { color: '#2E1F47', weight: 1, opacity: 0.38, dashArray: '4 6', interactive: false }
      ).addTo(fallbackGroup);
    }
    for (let lon = 22; lon <= 40; lon += 3) {
      L.polyline(
        [
          [44, lon],
          [53, lon],
        ],
        { color: '#2E1F47', weight: 1, opacity: 0.38, dashArray: '4 6', interactive: false }
      ).addTo(fallbackGroup);
    }
    L.polygon(UKRAINE_OUTLINE_LATLNGS, {
      color: '#A855F7',
      weight: 1.1,
      opacity: 0.25,
      fillColor: '#120D1E',
      fillOpacity: 0.25,
      interactive: false,
    }).addTo(fallbackGroup);

    let tileErrors = 0;
    const tileLayer = L.tileLayer(
      'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
      {
        attribution: '&copy; OpenStreetMap · SpoofWatch Galileo OSNMA',
        className: 'spoofwatch-osm-tiles',
        maxZoom: 18,
      }
    );

    tileLayer.on('tileerror', () => {
      tileErrors += 1;
      if (tileErrors >= 3) setTilesOffline(true);
    });
    tileLayer.on('tileload', () => {
      setTilesOffline(false);
    });
    tileLayer.addTo(map);

    zoneLayerRef.current = L.layerGroup().addTo(map);
    markersLayerRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    const resizeObserver = new ResizeObserver(() => {
      map.invalidateSize();
    });
    resizeObserver.observe(mapContainerRef.current);

    return () => {
      resizeObserver.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!isActiveView || !mapRef.current) return;
    const timer = window.setTimeout(() => {
      mapRef.current?.invalidateSize();
    }, 120);
    return () => window.clearTimeout(timer);
  }, [isActiveView]);

  useEffect(() => {
    const group = markersLayerRef.current;
    if (!group) return;
    group.clearLayers();

    sites.forEach((site) => {
      const isSelected = site.id === selectedSiteId;
      const marker = L.marker([site.lat, site.lon], {
        icon: createSiteMarkerIcon(site, isSelected),
        zIndexOffset:
          isSelected
            ? 900
            : site.status === 'untrusted'
            ? 600
            : site.status === 'suspicious'
            ? 400
            : 100,
      });

      const statusText =
        site.status === 'untrusted'
          ? t.verdictUntrusted
          : site.status === 'suspicious'
          ? t.verdictSuspicious
          : t.verdictTrust;

      marker.bindTooltip(
        `<div style="min-width:170px;">
          <div style="font-weight:700;font-size:12px;color:#F7F5FF;">${site.name}</div>
          <div style="font-size:10.5px;color:#9E95B3;margin-top:2px;">${
            site.operator ?? site.type.toUpperCase()
          }</div>
          <div style="display:flex;justify-content:space-between;gap:10px;margin-top:6px;font-family:monospace;font-size:11px;">
            <span style="color:${STATUS_HEX[site.status]};font-weight:700;">${statusText}</span>
            <span style="color:#F7F5FF;">N₉₅=${site.n95_minutes !== null ? `${site.n95_minutes.toFixed(1)}m` : '—'}</span>
          </div>
        </div>`,
        {
          direction: 'top',
          offset: [0, -18],
          className: 'spoofwatch-tooltip',
        }
      );

      marker.on('click', () => onSelectSite(site.id));
      marker.addTo(group);
    });
  }, [sites, selectedSiteId, onSelectSite, t]);

  useEffect(() => {
    const group = zoneLayerRef.current;
    const map = mapRef.current;
    if (!group || !map) return;
    group.clearLayers();

    if (!attackZone) return;

    const hex = attackZone.severity === 'untrusted' ? '#EF4444' : '#F59E0B';

    L.circle(attackZone.center, {
      radius: attackZone.radiusMeters * 1.3,
      color: hex,
      weight: 1,
      opacity: 0.42,
      dashArray: '6 6',
      fillColor: hex,
      fillOpacity: 0.05,
      interactive: false,
    }).addTo(group);

    L.circle(attackZone.center, {
      radius: attackZone.radiusMeters,
      color: hex,
      weight: 2.2,
      opacity: 0.88,
      fillColor: hex,
      fillOpacity: 0.16,
      interactive: false,
    }).addTo(group);

    const zoomTarget = attackZone.radiusMeters > 50000 ? 7 : 11;
    map.flyTo(attackZone.center, zoomTarget, { duration: 1.05 });
  }, [attackZone]);

  const focusPreset = (coords: [number, number], zoom: number) => {
    mapRef.current?.flyTo(coords, zoom, { duration: 0.85 });
  };

  const focusSelected = () => {
    if (selectedSite && mapRef.current) {
      mapRef.current.flyTo([selectedSite.lat, selectedSite.lon], 12, {
        duration: 0.8,
      });
    }
  };

  const pageTitleMap: Record<WorkspacePageId, string> = {
    general: 'General',
    telemetry: t.pageTelemetry,
    osnma: t.pageOsnma,
    analytics: t.pageAnalytics,
    soc: t.pageSoc,
  };

  const filteredSites =
    sectorFilter === 'all'
      ? sites
      : sites.filter((s) => s.type === sectorFilter);

  const focusSiteOnMap = (site: SiteTelemetry) => {
    onSelectSite(site.id);
    focusPreset([site.lat, site.lon], 11);
  };

  return (
    <div className="relative h-full w-full overflow-hidden rounded-2xl border border-[#A855F7]/18 bg-[#06050A]">
      <div
        ref={mapContainerRef}
        className="spoofwatch-map-container h-full w-full"
      />

      {/* Top-Right Active Page Title (DecryptedText) */}
      <div className="pointer-events-none absolute right-5 top-4 z-[800] flex flex-col items-end gap-2">
        <div className="pointer-events-auto rounded-2xl border border-white/15 bg-[#06050A]/80 px-5 py-2 text-lg font-extrabold tracking-tight text-[#F7F5FF] backdrop-blur-md sm:text-xl">
          <DecryptedText
            key={`${activePage}-${isActiveView ? 'map' : 'bg'}`}
            text={pageTitleMap[activePage]}
            animateOn="inViewHover"
            effect="scramble"
            sequential
            revealDirection="start"
            speed={60}
            maxIterations={10}
            hoverRadius={100}
            scrambleColor="#2bb673"
            loop={false}
            loopDelay={2000}
            useOriginalCharsOnly={false}
            characters="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz!@#$%^&*()_+"
            className="revealed"
            encryptedClassName="encrypted"
            clickMode="once"
          />
        </div>
        {tilesOffline && (
          <div className="lux-panel-glass inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] text-[#F59E0B]">
            <WifiSlash className="h-3.5 w-3.5" />
            <span>Offline Vector Grid</span>
          </div>
        )}
      </div>

      {/* Top-Left Compact Context Panel (hidden on General) */}
      {activePage !== 'general' && (
        <aside className="absolute left-4 top-4 z-[800] flex max-h-[380px] w-[278px] flex-col overflow-hidden rounded-2xl border border-[#A855F7]/25 bg-[#090711]/90 p-3 shadow-2xl backdrop-blur-xl">
          {/* TELEMETRY: Compact Node Inspector */}
          {activePage === 'telemetry' && (
            <>
              <div className="flex items-center justify-between gap-2 pb-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#C084FC]">
                  <Cpu weight="duotone" className="h-3.5 w-3.5" />
                  <span>{lang === 'en' ? 'Telemetry · Nodes' : 'Телеметрія · Вузли'}</span>
                </div>
                <span className="font-mono text-[10px] text-[#9E95B3]">
                  {filteredSites.length}/{sites.length}
                </span>
              </div>

              <div className="mb-2 flex flex-wrap gap-1">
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
                    onClick={() => setSectorFilter(tab.id)}
                    className={cn(
                      'rounded-md px-2 py-0.5 text-[10.5px] font-semibold transition-colors cursor-pointer',
                      sectorFilter === tab.id
                        ? 'bg-white text-black'
                        : 'bg-white/[0.06] text-[#9E95B3] hover:text-white'
                    )}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex-1 space-y-1 overflow-y-auto pr-0.5">
                {filteredSites.map((site) => {
                  const isSel = site.id === selectedSiteId;
                  return (
                    <button
                      key={site.id}
                      type="button"
                      onClick={() => focusSiteOnMap(site)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors cursor-pointer',
                        isSel
                          ? 'border-[#C084FC]/60 bg-[#A855F7]/15'
                          : 'border-white/[0.06] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]'
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: STATUS_HEX[site.status] }}
                        />
                        <div className="min-w-0">
                          <div className="truncate text-xs font-semibold text-[#F7F5FF]">
                            {site.name}
                          </div>
                          <div className="truncate text-[10px] text-[#9E95B3]">
                            {site.operator}
                          </div>
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-[10.5px] text-[#C084FC]">
                        {site.n95_minutes !== null
                          ? `${site.n95_minutes.toFixed(1)}m`
                          : '—'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {/* GALILEO OSNMA: Compact Constellation / OSNMA Status per Node */}
          {activePage === 'osnma' && (
            <>
              <div className="flex items-center justify-between gap-2 pb-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#C084FC]">
                  <ShieldCheck weight="duotone" className="h-3.5 w-3.5" />
                  <span>Galileo OSNMA · ISAC</span>
                </div>
                <span className="font-mono text-[10px] text-[#9E95B3]">
                  E1B
                </span>
              </div>

              <div className="flex-1 space-y-1 overflow-y-auto pr-0.5">
                {sites.map((site) => {
                  const isSel = site.id === selectedSiteId;
                  return (
                    <button
                      key={site.id}
                      type="button"
                      onClick={() => focusSiteOnMap(site)}
                      className={cn(
                        'flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-2 text-left transition-colors cursor-pointer',
                        isSel
                          ? 'border-[#C084FC]/60 bg-[#A855F7]/15'
                          : 'border-white/[0.06] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]'
                      )}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-[#F7F5FF]">
                          {site.name}
                        </div>
                        <div className="font-mono text-[10px] text-[#9E95B3]">
                          P={site.attack_probability.toFixed(2)}
                        </div>
                      </div>
                      <span
                        className={cn(
                          'shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold',
                          site.osnma_authenticated === undefined
                            ? 'bg-white/[0.06] text-[#9E95B3]'
                            : site.osnma_authenticated
                            ? 'bg-[#10B981]/15 text-[#10B981]'
                            : 'bg-[#EF4444]/15 text-[#EF4444]'
                        )}
                      >
                        {site.osnma_authenticated === undefined
                          ? 'NO DATA'
                          : site.osnma_authenticated
                          ? (lang === 'en' ? 'OK (test)' : 'OK (тест)')
                          : 'FAIL ✗'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {/* METRICS / ANALYTICS: Compact Real TG_SFMC Summary + Scenario Controls */}
          {activePage === 'analytics' && (
            <>
              <div className="flex items-center justify-between gap-2 pb-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#C084FC]">
                  <ChartLineUp weight="duotone" className="h-3.5 w-3.5" />
                  <span>{lang === 'en' ? 'Metrics · TG_SFMC' : 'Метрики · TG_SFMC'}</span>
                </div>
                <span className="font-mono text-[10px] text-[#10B981]">
                  {REAL_TG_SFMC_RESULTS.totalSec} s
                </span>
              </div>

              <div className="mb-2.5 grid grid-cols-2 gap-1.5 font-mono text-[10.5px]">
                <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5">
                  <div className="text-[9.5px] text-[#9E95B3]">{lang === "en" ? "FGI Verdict" : "Вердикт FGI"}</div>
                  <div className="font-bold text-[#F59E0B]">
                    {REAL_TG_SFMC_RESULTS.attackSuspectSec}{lang === 'en' ? ' s suspect' : ' с suspect'}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5">
                  <div className="text-[9.5px] text-[#9E95B3]">{lang === "en" ? "Position" : "Позиція"}</div>
                  <div className="font-bold text-[#F7F5FF]">
                    {REAL_TG_SFMC_RESULTS.posJumpAttackMedianM} {lang === 'en' ? 'm' : 'м'} (0/95 FAR)
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                {scenarios.map((sc) => (
                  <button
                    key={sc.id}
                    type="button"
                    disabled={isRunningScenario}
                    onClick={() => onRunScenario(sc.id)}
                    className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/12 bg-white/[0.03] px-2.5 py-2 text-left text-xs font-semibold text-[#F7F5FF] transition-colors hover:border-white/45 hover:bg-white/[0.08] disabled:opacity-50 cursor-pointer"
                  >
                    <span className="truncate">{sc.shortLabel}</span>
                    <Play weight="fill" className="h-3 w-3 shrink-0 text-[#C084FC]" />
                  </button>
                ))}
                <button
                  type="button"
                  onClick={onReset}
                  className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-transparent px-2.5 py-1.5 text-[11px] font-semibold text-[#9E95B3] transition-colors hover:border-white/35 hover:text-white cursor-pointer"
                >
                  <ArrowCounterClockwise className="h-3.5 w-3.5" />
                  <span>{lang === 'en' ? 'Reset' : 'Скинути'}</span>
                </button>
              </div>
            </>
          )}

          {/* SOC & WAZUH SIEM: Compact Live Event Feed */}
          {activePage === 'soc' && (
            <>
              <div className="flex items-center justify-between gap-2 pb-2">
                <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.08em] text-[#C084FC]">
                  <TerminalWindow weight="duotone" className="h-3.5 w-3.5" />
                  <span>SOC · Wazuh SIEM</span>
                </div>
                <span
                  className={cn(
                    'rounded px-1.5 py-0.5 font-mono text-[9.5px] font-bold',
                    useMock
                      ? 'bg-white/10 text-[#9E95B3]'
                      : 'bg-[#10B981]/15 text-[#10B981]'
                  )}
                >
                  {useMock ? 'DEMO' : 'LIVE API'}
                </span>
              </div>

              <div className="flex-1 space-y-1.5 overflow-y-auto pr-0.5">
                {events.slice(0, 8).map((evt) => {
                  const targetSite = sites.find((s) => s.id === evt.site_id);
                  const dotColor =
                    evt.status === 'untrusted'
                      ? '#EF4444'
                      : evt.status === 'suspicious'
                      ? '#F59E0B'
                      : '#10B981';
                  return (
                    <button
                      key={evt.id}
                      type="button"
                      onClick={() => targetSite && focusSiteOnMap(targetSite)}
                      className="w-full rounded-xl border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 text-left transition-colors hover:border-white/25 hover:bg-white/[0.05] cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: dotColor }}
                          />
                          <span className="truncate text-[11px] font-semibold text-[#F7F5FF]">
                            {evt.site_name ?? evt.site_id}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[10px] text-[#C084FC]">
                          P={evt.attack_probability.toFixed(2)}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-[#9E95B3]">
                        {evt.summary}
                      </p>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </aside>
      )}
    </div>
  );
};
