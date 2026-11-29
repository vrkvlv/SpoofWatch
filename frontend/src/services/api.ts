import type {
  ClockConeData,
  DetectionReason,
  SiteStatus,
  SiteTelemetry,
  SiteType,
  SiteVerdict,
  SpoofEvent,
} from '@/types/spoofwatch';
import { REAL_TG_SFMC_RESULTS } from '@/data/realResults';

const DEFAULT_API_BASE =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000';

/**
 * Frozen backend contract from docs/contracts/verdict.json (GET /sites & GET /events)
 * and backend/app/main.py (`site_record`).
 */
export interface BackendVerdictRecord {
  site_id?: string;
  site?: string;
  site_name?: string;
  sector?: 'energy' | 'telecom' | 'port' | string;
  lat?: number | null;
  lon?: number | null;
  updated_at?: string;
  ts?: string;
  time_error_s?: number | null;
  osnma_ok?: 0 | 1 | null;
  z?: number | null;
  p_attack: number;
  verdict: 'trust' | 'suspect' | 'distrust';
  reasons?: string[];
  holdover_min?: number | null;
  checks_used?: string[];
  osc?: 'tcxo' | 'ocxo' | 'rubidium' | string;
  gap_jump_s?: number | null;
}

const REASON_LABELS: Record<string, string> = {
  osnma_fail: 'Galileo OSNMA ✗ (Signature Fail)',
  time_jump: 'Time Jump Gate (> 6σ Residual)',
  gap_jump: 'Post-Gap Clock Jump',
  cn0_uniform: 'C/N₀ Uniformity Anomaly',
  position_jump: `Static Position Jump (> ${REAL_TG_SFMC_RESULTS.posJumpThresholdM} m)`,
  cusum_alarm: 'CUSUM Clock Drift Alarm',
  no_data: 'No GNSS Fix (Blind Seconds)',
};

const ALL_CHECKS = ['osnma_fail', 'time_jump', 'gap_jump', 'cn0_uniform', 'position_jump', 'cusum_alarm'] as const;

function mapBackendSector(sector?: string): { type: SiteType; standard: string; tolUs: number } {
  if (sector === 'telecom') {
    return { type: 'telecom', standard: 'ITU-T G.8271 (±1.5 µs)', tolUs: 1.5 };
  }
  if (sector === 'port') {
    return { type: 'port', standard: 'Port VTS / ITU-T G.8271 (±1.5 µs)', tolUs: 1.5 };
  }
  return { type: 'grid', standard: 'IEEE C37.118 (±1.0 µs)', tolUs: 1.0 };
}

function mapBackendVerdict(v: BackendVerdictRecord['verdict']): {
  status: SiteStatus;
  verdict: SiteVerdict;
} {
  if (v === 'distrust') return { status: 'untrusted', verdict: 'do_not_trust' };
  if (v === 'suspect') return { status: 'suspicious', verdict: 'suspicious' };
  return { status: 'trusted', verdict: 'trust' };
}

function synthesizeClockCone(n95Min: number, toleranceUs: number): ClockConeData {
  const safeN95 = Math.max(2, n95Min);
  const steps = 8;
  const maxMin = safeN95 * 1.25;
  const t: number[] = [];
  const mean_us: number[] = [];
  const p95_us: number[] = [];

  for (let i = 0; i <= steps; i++) {
    const m = (maxMin * i) / steps;
    const ratio = m / safeN95;
    const p95 = +(0.06 + (toleranceUs - 0.06) * (0.65 * ratio + 0.35 * ratio * ratio)).toFixed(2);
    const mean = +(p95 * 0.76).toFixed(2);
    t.push(Math.round(m * 60));
    mean_us.push(mean);
    p95_us.push(p95);
  }

  return { t, mean_us, p95_us, tolerance_us: toleranceUs };
}

/**
 * Adapts a frozen backend verdict.json object to our UI SiteTelemetry model.
 * Respects contract rule: a check NOT in checks_used is 'no data', never 'passed' or 'failed'.
 */
export function adaptBackendSite(rec: BackendVerdictRecord): SiteTelemetry {
  const siteId = rec.site_id || rec.site || 'unknown-site';
  const updatedAt = rec.updated_at || rec.ts || new Date().toISOString();
  const rawReasons = Array.isArray(rec.reasons) ? rec.reasons : [];
  const rawChecksUsed = Array.isArray(rec.checks_used) ? rec.checks_used : [];

  const { type, standard, tolUs } = mapBackendSector(rec.sector);
  const { status, verdict } = mapBackendVerdict(rec.verdict);
  const firedSet = new Set(rawReasons);
  const usedSet = new Set(rawChecksUsed);

  const reasons: DetectionReason[] = [];

  // 1. Add fired reasons first
  for (const code of rawReasons) {
    reasons.push({
      code: code.toUpperCase(),
      label: REASON_LABELS[code] ?? code,
      passed: false,
    });
  }

  // 2. Add checks that had data and did NOT fire (genuinely passed!)
  for (const chk of ALL_CHECKS) {
    if (usedSet.has(chk) && !firedSet.has(chk)) {
      const passLabel =
        chk === 'osnma_fail'
          ? 'Galileo OSNMA (тест OK)'
          : chk === 'time_jump'
          ? 'Time Residual < 6σ ✓'
          : chk === 'gap_jump'
          ? 'Post-Gap Clock Continuous ✓'
          : chk === 'cn0_uniform'
          ? 'C/N₀ Spread Nominal ✓'
          : chk === 'position_jump'
          ? 'Position Stable ✓'
          : 'CUSUM Clock Nominal ✓';
      reasons.push({
        code: `${chk.toUpperCase()}_OK`,
        label: passLabel,
        passed: true,
      });
    }
  }

  // 3. Add Kalman residual z & time_error if present
  if (rec.time_error_s !== null && rec.time_error_s !== undefined) {
    const us = +(Math.abs(rec.time_error_s) * 1e6).toFixed(2);
    reasons.push({
      code: 'CLOCK_DELTA',
      label: `Δt = ${us} µs`,
      value: us,
      uncertainty: +(Math.max(0.03, us * 0.08)).toFixed(2),
      unit: 'us',
      passed: status === 'trusted',
    });
  }
  if (rec.z !== null && rec.z !== undefined) {
    reasons.push({
      code: 'KALMAN_Z',
      label: `Kalman z = ${rec.z.toFixed(2)}σ`,
      value: rec.z,
      passed: Math.abs(rec.z) < 3.0,
    });
  }
  if (rec.gap_jump_s !== null && rec.gap_jump_s !== undefined) {
    const absS = Math.abs(rec.gap_jump_s);
    const formatted =
      absS >= 1e-3
        ? `${(absS * 1e3).toFixed(2)} ms`
        : `${(absS * 1e6).toFixed(2)} µs`;
    reasons.push({
      code: 'GAP_JUMP_S',
      label: `Post-Gap Clock Jump = ${formatted}`,
      value: +(absS * 1e6).toFixed(2),
      unit: 'us',
      passed: !firedSet.has('gap_jump'),
    });
  }

  // 4. Contract rule: a check NOT in checks_used is 'no data', never 'passed' or 'failed'
  if (!usedSet.has('osnma_fail')) {
    reasons.push({
      code: 'OSNMA_NO_DATA',
      label: 'Galileo OSNMA — no data',
      passed: undefined,
    });
  }

  const holdoverMeasured =
    rec.holdover_min !== null && rec.holdover_min !== undefined;
  const n95: number | null = holdoverMeasured ? rec.holdover_min! : null;
  const n95Unc = n95 !== null ? +(Math.max(0.8, n95 * 0.12)).toFixed(1) : 0;

  const osnmaAuth: boolean | undefined =
    rec.osnma_ok === 1 ? true : rec.osnma_ok === 0 ? false : undefined;

  const recommendation =
    status === 'untrusted'
      ? n95 !== null
        ? `GNSS compromised (${(rec.p_attack * 100).toFixed(0)}%). Switch to holdover clock — N95 = ${n95.toFixed(1)} min.`
        : `GNSS compromised (${(rec.p_attack * 100).toFixed(0)}%). Switch to holdover clock (N95: немає даних — потрібно ≥60 с чистого часу).`
      : status === 'suspicious'
      ? 'Suspicious GNSS telemetry or blind seconds (no_data). Arm local holdover oscillator.'
      : 'GNSS timing verified by SpoofWatch detector. Normal discipline locked.';

  return {
    id: siteId,
    name: rec.site_name && rec.site_name.trim() ? rec.site_name : siteId,
    operator:
      rec.sector === 'telecom'
        ? '5G Telecom Operator'
        : rec.sector === 'port'
        ? 'Maritime Port Authority'
        : 'Power Grid Operator',
    standard,
    type,
    lat: rec.lat ?? 50.4501,
    lon: rec.lon ?? 30.5234,
    status,
    attack_probability: rec.p_attack,
    attack_probability_ci: 0.02,
    verdict,
    osnma_authenticated: osnmaAuth,
    hardware_holdover_active: status === 'untrusted',
    checks_used: rawChecksUsed,
    holdover_measured: holdoverMeasured,
    osc: rec.osc,
    gap_jump_s: rec.gap_jump_s ?? null,
    reasons,
    n95_minutes: n95,
    n95_uncertainty_minutes: n95Unc,
    recommendation,
    clock_cone:
      n95 !== null
        ? synthesizeClockCone(n95, tolUs)
        : { t: [], mean_us: [], p95_us: [], tolerance_us: tolUs },
    updated_at: updatedAt,
  };
}

export function adaptBackendEvent(rec: BackendVerdictRecord, idx: number): SpoofEvent {
  const siteId = rec.site_id || rec.site || 'unknown-site';
  const updatedAt = rec.updated_at || rec.ts || new Date().toISOString();
  const rawReasons = Array.isArray(rec.reasons) ? rec.reasons : [];
  const { status } = mapBackendVerdict(rec.verdict);

  return {
    id: `live-evt-${siteId}-${updatedAt}-${idx}`,
    site_id: siteId,
    site_name: rec.site_name && rec.site_name.trim() ? rec.site_name : siteId,
    ts: updatedAt,
    severity:
      rec.verdict === 'distrust'
        ? 'critical'
        : rec.verdict === 'suspect'
        ? 'warning'
        : 'info',
    status,
    summary:
      rawReasons.length > 0
        ? `Verdict: ${rec.verdict.toUpperCase()} · Reasons: ${rawReasons.join(', ')}`
        : `Verdict: ${rec.verdict.toUpperCase()}`,
    attack_probability: rec.p_attack,
    n95_minutes: rec.holdover_min ?? null,
    osnma_status:
      rec.osnma_ok === 1 ? 'OK' : rec.osnma_ok === 0 ? 'FAIL' : 'NO_DATA',
    siem_forwarded: rec.verdict !== 'trust',
  };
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

export async function checkBackendHealth(
  apiBase = DEFAULT_API_BASE
): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(`${apiBase.replace(/\/$/, '')}/health`, {}, 2000);
    if (!res.ok) return false;
    const data = (await res.json()) as { status?: string };
    return data.status === 'ok';
  } catch {
    return false;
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
  const raw = (await res.json()) as BackendVerdictRecord[];
  return raw.map(adaptBackendSite);
}

export async function fetchLiveEvents(
  apiBase = DEFAULT_API_BASE
): Promise<SpoofEvent[]> {
  const res = await fetchWithTimeout(`${apiBase.replace(/\/$/, '')}/events`);
  if (!res.ok) {
    throw new Error(`GET /events returned HTTP ${res.status}`);
  }
  const raw = (await res.json()) as BackendVerdictRecord[];
  return raw.map(adaptBackendEvent);
}

/**
 * Triggers real backend Detector.step() + Wazuh SIEM UDP alert via POST /measurements
 * (matches backend/app/main.py MeasurementIn schema and docs/contracts/measurement.json).
 */
export async function triggerBackendScenario(
  scenarioId: string,
  apiBase = DEFAULT_API_BASE
): Promise<void> {
  const base = apiBase.replace(/\/$/, '');
  const now = new Date().toISOString();

  const isOdesa = scenarioId === 'fgi_meaconing_south';
  const siteMeta = isOdesa
    ? {
        site_id: 'port-odesa-terminal',
        site_name: 'Port of Odesa Terminal Sync',
        sector: 'port',
        osc: 'ocxo',
        lat: 46.4895,
        lon: 30.7406,
      }
    : {
        site_id: 'substation-kyiv-01',
        site_name: 'Kyiv 330kV Substation #01',
        sector: 'energy',
        osc: 'ocxo',
        lat: 50.4501,
        lon: 30.5234,
      };

  const postMeasurement = async (body: Record<string, unknown>) => {
    const res = await fetchWithTimeout(
      `${base}/measurements`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
      4000
    );
    if (!res.ok) {
      throw new Error(`POST /measurements returned HTTP ${res.status}`);
    }
  };

  // Fresh-server guarantee (PR #18): Detector.start_clock() needs 10 clean fixes to
  // initialize + WARMUP_S = 60 calm seconds for real Kalman N95 holdover calculation.
  const warmupPayload = {
    ...siteMeta,
    gnss_utc: now,
    time_error: 8e-8,
    cn0_std: REAL_TG_SFMC_RESULTS.cn0StdCleanDbHz,
    pos_jump: 3.2,
    osnma_ok: isOdesa ? 1 : null,
    fix: true,
    sats: isOdesa ? 10 : 11,
  };
  for (let i = 0; i < 72; i++) {
    await postMeasurement(warmupPayload);
  }

  const attackPayload =
    scenarioId === 'fgi_meaconing_south'
      ? {
          ...siteMeta,
          gnss_utc: now,
          time_error: 3.4e-6,
          cn0_std: 0.6,
          pos_jump: 48.0,
          osnma_ok: 0,
          fix: true,
          sats: 10,
        }
      : scenarioId === 'fgi_slow_cusum'
      ? {
          // Simulated TEXBAT ds3 time push (CUSUM + uniform C/N0, OSNMA no data)
          ...siteMeta,
          gnss_utc: now,
          time_error: 4.1e-6,
          cn0_std: 0.6,
          pos_jump: 4.2,
          osnma_ok: null,
          fix: true,
          sats: 11,
        }
      : {
          // Real FGI TG_SFMC signature (results/before_after.md + docs/contracts/verdict.json):
          // pos_jump 67.0 m median, cn0_std 3.55 dB-Hz (does NOT fire cn0_uniform), OSNMA null.
          // Detector returns: verdict='distrust', reasons=['position_jump', 'cusum_alarm'].
          ...siteMeta,
          gnss_utc: now,
          time_error: 0.0080374,
          cn0_std: REAL_TG_SFMC_RESULTS.cn0StdAttackDbHz,
          pos_jump: REAL_TG_SFMC_RESULTS.posJumpAttackMedianM,
          osnma_ok: null,
          fix: true,
          sats: 11,
        };

  await postMeasurement(attackPayload);
}

export async function resetBackendScenario(
  apiBase = DEFAULT_API_BASE
): Promise<void> {
  const base = apiBase.replace(/\/$/, '');
  const now = new Date().toISOString();

  // PR #18 hysteresis: exiting distrust requires 60 calm seconds on Detector.step()
  const calmTargets = [
    {
      site_id: 'substation-kyiv-01',
      site_name: 'Kyiv 330kV Substation #01',
      sector: 'energy',
      osc: 'ocxo',
      gnss_utc: now,
      time_error: null,
      cn0_std: REAL_TG_SFMC_RESULTS.cn0StdCleanDbHz,
      pos_jump: REAL_TG_SFMC_RESULTS.posJumpCleanMedianM,
      osnma_ok: null,
      fix: true,
      sats: 11,
      lat: 50.4501,
      lon: 30.5234,
    },
    {
      site_id: 'port-odesa-terminal',
      site_name: 'Port of Odesa Terminal Sync',
      sector: 'port',
      osc: 'ocxo',
      gnss_utc: now,
      time_error: null,
      cn0_std: REAL_TG_SFMC_RESULTS.cn0StdCleanDbHz,
      pos_jump: 3.1,
      osnma_ok: null,
      fix: true,
      sats: 10,
      lat: 46.4895,
      lon: 30.7406,
    },
  ];

  await Promise.all(
    calmTargets.map(async (body) => {
      const json = JSON.stringify(body);
      for (let i = 0; i < 60; i++) {
        await fetchWithTimeout(
          `${base}/measurements`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: json,
          },
          3000
        );
      }
    })
  );
}

/**
 * Exact frozen Wazuh SIEM alert format from docs/contracts/siem_alert.json
 * (matched by backend/siem/local_rules.xml: Rule 100500 / 100501 / 100502)
 */
export function buildWazuhSiemPayload(site: SiteTelemetry) {
  const siemVerdict =
    site.status === 'untrusted'
      ? 'distrust'
      : site.status === 'suspicious'
      ? 'suspect'
      : 'trust';

  const contractReasons = site.reasons
    .filter((r) => r.passed === false)
    .map((r) => {
      const c = r.code.toLowerCase();
      if (c.includes('osnma')) return 'osnma_fail';
      if (c.includes('time_jump')) return 'time_jump';
      if (c.includes('gap_jump')) return 'gap_jump';
      if (c.includes('cn0')) return 'cn0_uniform';
      if (c.includes('pos') || c.includes('jump')) return 'position_jump';
      if (c.includes('cusum') || c.includes('clock') || c.includes('delay')) {
        return 'cusum_alarm';
      }
      return 'no_data';
    });

  // Respect contract rule: only list checks that actually had data
  const checksUsed =
    site.checks_used && site.checks_used.length > 0
      ? site.checks_used
      : site.osnma_authenticated === undefined
      ? ['cn0_uniform', 'position_jump', 'cusum_alarm']
      : ['osnma_fail', 'cn0_uniform', 'position_jump', 'cusum_alarm'];

  const holdoverMin =
    site.status === 'untrusted' && site.holdover_measured !== false
      ? site.n95_minutes
      : null;

  return {
    app: 'spoofwatch',
    site: site.id,
    verdict: siemVerdict,
    p_attack: site.attack_probability,
    reasons: Array.from(new Set(contractReasons)),
    holdover_min: holdoverMin,
    checks_used: checksUsed,
    gap_jump_s: site.gap_jump_s ?? null,
    osc: site.osc ?? 'ocxo',
  };
}
