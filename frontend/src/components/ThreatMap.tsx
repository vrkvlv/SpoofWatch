import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  ArrowLeft,
  Broadcast,
  Compass,
  Crosshair,
  GlobeHemisphereEast,
  ShieldWarning,
  Waves,
  WifiSlash,
} from '@phosphor-icons/react';
import type {
  AttackZone,
  ScenarioDefinition,
  SiteStatus,
  SiteTelemetry,
} from '@/types/spoofwatch';
import { UI_COPY, type UiLang } from '@/data/i18n';
import { ScenarioActionDropdown } from '@/components/ui/scenario-action-dropdown';
import { cn } from '@/lib/utils';

interface ThreatMapProps {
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
  sites,
  selectedSiteId,
  onSelectSite,
  attackZone,
  isActiveView,
  onBackToWorkspace,
  scenarios,
  selectedScenarioId,
  onSelectScenario,
  onRunScenario,
  onReset,
  isRunningScenario,
  isAttackActive,
  lang,
}) => {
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
            <span style="color:#F7F5FF;">N₉₅=${site.n95_minutes.toFixed(1)}m</span>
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

  const untrustedCount = sites.filter((s) => s.status === 'untrusted').length;
  const suspiciousCount = sites.filter((s) => s.status === 'suspicious').length;

  return (
    <div className="relative h-full w-full overflow-hidden rounded-2xl border border-[#A855F7]/18 bg-[#06050A]">
      <div
        ref={mapContainerRef}
        className="spoofwatch-map-container h-full w-full"
      />

      <div className="pointer-events-none absolute left-4 right-4 top-4 z-[800] flex flex-wrap items-start justify-between gap-3">
        <div className="pointer-events-auto flex flex-col gap-2">
          <div className="lux-panel-glass inline-flex items-center gap-3 rounded-2xl px-4 py-2.5">
            <Broadcast weight="duotone" className="h-5 w-5 text-[#C084FC]" />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-[#F7F5FF]">
                  {t.sharedPictureTitle}
                </span>
                <span className="rounded bg-[#A855F7]/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[#C084FC]">
                  {sites.length} Nodes
                </span>
              </div>
              <p className="text-[11px] text-[#9E95B3]">{t.sharedPictureSub}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => focusPreset([48.8, 31.4], 6)}
              className="lux-panel-glass inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-[#F7F5FF] hover:border-[#C084FC]/45 cursor-pointer"
            >
              <GlobeHemisphereEast className="h-3.5 w-3.5 text-[#C084FC]" />
              {t.presetUkraine}
            </button>
            <button
              type="button"
              onClick={() => focusPreset([50.451, 30.488], 11)}
              className="lux-panel-glass inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-[#F7F5FF] hover:border-[#C084FC]/45 cursor-pointer"
            >
              <Compass className="h-3.5 w-3.5 text-[#C084FC]" />
              {t.presetKyiv}
            </button>
            <button
              type="button"
              onClick={() => focusPreset([46.05, 30.0], 7)}
              className="lux-panel-glass inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-[#F7F5FF] hover:border-[#C084FC]/45 cursor-pointer"
            >
              <Waves className="h-3.5 w-3.5 text-[#C084FC]" />
              {t.presetBlackSea}
            </button>
            <button
              type="button"
              onClick={focusSelected}
              className="lux-panel-glass inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold text-[#9E95B3] hover:text-[#F7F5FF] cursor-pointer"
            >
              <Crosshair className="h-3.5 w-3.5" />
              {t.presetFocus}
            </button>
          </div>

          {attackZone && (
            <div
              className={cn(
                'lux-panel-glass flex max-w-md items-center gap-3 rounded-2xl px-4 py-2.5',
                attackZone.severity === 'untrusted'
                  ? 'border-[#EF4444]/50'
                  : 'border-[#F59E0B]/50'
              )}
            >
              <ShieldWarning
                weight="fill"
                className={cn(
                  'h-5 w-5 shrink-0',
                  attackZone.severity === 'untrusted'
                    ? 'text-[#EF4444]'
                    : 'text-[#F59E0B]'
                )}
              />
              <div>
                <div className="text-xs font-bold text-[#F7F5FF]">
                  {attackZone.label}
                </div>
                <div className="font-mono text-[10.5px] text-[#9E95B3]">
                  {attackZone.scenarioName} · {attackZone.affectedOperators} operators correlated
                </div>
              </div>
            </div>
          )}

          {tilesOffline && (
            <div className="lux-panel-glass inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] text-[#F59E0B]">
              <WifiSlash className="h-3.5 w-3.5" />
              <span>Offline Vector Grid Active</span>
            </div>
          )}
        </div>

        <div className="pointer-events-auto">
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
      </div>

      {selectedSite && (
        <div className="lux-panel-glass absolute bottom-4 left-4 z-[800] w-80 rounded-2xl p-4">
          <div className="flex items-center justify-between gap-2">
            <span
              className="inline-flex items-center gap-1.5 font-mono text-xs font-extrabold"
              style={{ color: STATUS_HEX[selectedSite.status] }}
            >
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: STATUS_HEX[selectedSite.status] }}
              />
              {selectedSite.status === 'untrusted'
                ? t.verdictUntrusted
                : selectedSite.status === 'suspicious'
                ? t.verdictSuspicious
                : t.verdictTrust}
            </span>
            <span className="font-mono text-xs font-bold text-[#F7F5FF]">
              N₉₅ = {selectedSite.n95_minutes.toFixed(1)} ±{' '}
              {selectedSite.n95_uncertainty_minutes.toFixed(1)}m
            </span>
          </div>

          <div className="mt-1.5 text-sm font-bold text-[#F7F5FF]">
            {selectedSite.name}
          </div>
          <p className="mt-0.5 text-xs text-[#9E95B3] line-clamp-2">
            {selectedSite.recommendation}
          </p>

          <button
            type="button"
            onClick={onBackToWorkspace}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[#9333EA] py-2 text-xs font-bold text-white transition-colors hover:bg-[#A855F7] cursor-pointer"
          >
            <ArrowLeft weight="bold" className="h-3.5 w-3.5" />
            <span>{t.slideBackToPageLabel}</span>
          </button>
        </div>
      )}

      <div className="lux-panel-glass hidden md:flex absolute bottom-4 left-1/2 -translate-x-1/2 z-[800] items-center gap-4 rounded-full px-4 py-1.5 text-xs">
        <span className="inline-flex items-center gap-1.5 font-medium text-[#F7F5FF]">
          <span className="h-2 w-2 rounded-full bg-[#10B981]" />
          {t.legendTrusted} ({sites.length - untrustedCount - suspiciousCount})
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium text-[#F7F5FF]">
          <span className="h-2 w-2 rounded-full bg-[#F59E0B]" />
          {t.legendSuspicious} ({suspiciousCount})
        </span>
        <span className="inline-flex items-center gap-1.5 font-medium text-[#F7F5FF]">
          <span className="h-2 w-2 rounded-full bg-[#EF4444]" />
          {t.legendUntrusted} ({untrustedCount})
        </span>
      </div>
    </div>
  );
};
