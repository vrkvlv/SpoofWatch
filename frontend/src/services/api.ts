import type { SiteTelemetry, SpoofEvent } from '@/types/spoofwatch';

const DEFAULT_API_BASE =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

export interface ApiFetchResult<T> {
  data: T;
  fromFallback: boolean;
  error?: string;
}

async function fetchWithTimeout(
  url: string,
  options: RequestInit = {},
  timeoutMs = 2500
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchInitialMockData(): Promise<{
  sites: SiteTelemetry[];
  events: SpoofEvent[];
}> {
  const [sitesRes, eventsRes] = await Promise.all([
    fetch('/mock/sites.json'),
    fetch('/mock/events.json'),
  ]);
  const sites = (await sitesRes.json()) as SiteTelemetry[];
  const events = (await eventsRes.json()) as SpoofEvent[];
  return { sites, events };
}

export async function fetchLiveSites(
  apiBase = DEFAULT_API_BASE
): Promise<SiteTelemetry[]> {
  const res = await fetchWithTimeout(`${apiBase.replace(/\/$/, '')}/sites`);
  if (!res.ok) {
    throw new Error(`GET /sites returned HTTP ${res.status}`);
  }
  return (await res.json()) as SiteTelemetry[];
}

export async function fetchLiveSiteById(
  siteId: string,
  apiBase = DEFAULT_API_BASE
): Promise<SiteTelemetry> {
  const res = await fetchWithTimeout(
    `${apiBase.replace(/\/$/, '')}/sites/${encodeURIComponent(siteId)}`
  );
  if (!res.ok) {
    throw new Error(`GET /sites/${siteId} returned HTTP ${res.status}`);
  }
  return (await res.json()) as SiteTelemetry;
}

export async function fetchLiveEvents(
  limit = 20,
  apiBase = DEFAULT_API_BASE
): Promise<SpoofEvent[]> {
  const res = await fetchWithTimeout(
    `${apiBase.replace(/\/$/, '')}/events?limit=${limit}`
  );
  if (!res.ok) {
    throw new Error(`GET /events returned HTTP ${res.status}`);
  }
  return (await res.json()) as SpoofEvent[];
}

export async function triggerBackendScenario(
  scenarioId: string,
  apiBase = DEFAULT_API_BASE
): Promise<void> {
  const res = await fetchWithTimeout(
    `${apiBase.replace(/\/$/, '')}/scenarios/run`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenario_id: scenarioId }),
    },
    5000
  );
  if (!res.ok) {
    throw new Error(`POST /scenarios/run returned HTTP ${res.status}`);
  }
}

export async function resetBackendScenario(
  apiBase = DEFAULT_API_BASE
): Promise<void> {
  const res = await fetchWithTimeout(
    `${apiBase.replace(/\/$/, '')}/scenarios/reset`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    },
    4000
  );
  if (!res.ok) {
    throw new Error(`POST /scenarios/reset returned HTTP ${res.status}`);
  }
}

export function buildWazuhSiemPayload(site: SiteTelemetry) {
  return {
    timestamp: site.updated_at,
    integration: 'spoofwatch-gnss-sensor',
    mitre_ics: ['T0857', 'T0830'],
    eu_space_enabler: {
      service: 'Galileo OSNMA (E1B)',
      authenticated: site.osnma_authenticated ?? site.status === 'trusted',
    },
    site: {
      id: site.id,
      name: site.name,
      operator: site.operator ?? 'Critical Infrastructure Operator',
      sector: site.type,
      coordinates: { lat: site.lat, lon: site.lon },
    },
    telemetry: {
      status: site.status,
      verdict: site.verdict,
      attack_probability: site.attack_probability,
      attack_probability_ci_95: site.attack_probability_ci ?? 0.02,
      n95_holdover_minutes: site.n95_minutes,
      n95_uncertainty_minutes: site.n95_uncertainty_minutes,
      tolerance_us: site.clock_cone.tolerance_us,
      hardware_holdover_engaged: site.hardware_holdover_active ?? false,
      reasons: site.reasons,
    },
    soc_playbook_action: site.recommendation,
  };
}
