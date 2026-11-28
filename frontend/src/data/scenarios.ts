import type {
  AttackZone,
  GalileoSvStatus,
  ScenarioDefinition,
  SiteTelemetry,
  SpoofEvent,
} from '@/types/spoofwatch';
import { REAL_TG_SFMC_RESULTS } from '@/data/realResults';

export const SCENARIOS: ScenarioDefinition[] = [
  {
    id: 'fgi_targeted_1',
    code: REAL_TG_SFMC_RESULTS.scenarioCode,
    name: `FGI ${REAL_TG_SFMC_RESULTS.scenarioCode} · Реальний запис (${REAL_TG_SFMC_RESULTS.fileName})`,
    shortLabel: `FGI ${REAL_TG_SFMC_RESULTS.scenarioCode} · Реальний запис`,
    datasetRef: `FGI-SpoofRepo · ${REAL_TG_SFMC_RESULTS.scenarioCode} (${REAL_TG_SFMC_RESULTS.fileName}, ${REAL_TG_SFMC_RESULTS.totalSec} s)`,
    bands: REAL_TG_SFMC_RESULTS.bands,
    durationSec: REAL_TG_SFMC_RESULTS.totalSec,
    description: `Реальний запис синхронного спуфінгу позиції (не часу): стрибок позиції ${REAL_TG_SFMC_RESULTS.posJumpAttackMedianM} м (макс ${REAL_TG_SFMC_RESULTS.posJumpAttackMaxM} м, поріг ${REAL_TG_SFMC_RESULTS.posJumpThresholdM} м), C/N₀ std ${REAL_TG_SFMC_RESULTS.cn0StdCleanDbHz} → ${REAL_TG_SFMC_RESULTS.cn0StdAttackDbHz} dB-Hz, тривога за ${REAL_TG_SFMC_RESULTS.timeToAlarmSec} с (${REAL_TG_SFMC_RESULTS.attackDistrustSec}/${REAL_TG_SFMC_RESULTS.attackDistrustSec} с). OSNMA у записі відсутній (no data).`,
    targetRegion: 'Kyiv Infrastructure Cluster (Replay)',
    primarySiteId: 'substation-kyiv-01',
    isRealReplay: true,
  },
  {
    id: 'fgi_slow_cusum',
    code: 'TEXBAT_ds3_SIM',
    name: 'TEXBAT ds3 (Модель) · Time Push + CUSUM Holdover',
    shortLabel: 'TEXBAT ds3 · Time Push (модель)',
    datasetRef: 'Модельна симуляція часового зсуву (TEXBAT ds3 у роботі)',
    bands: 'GPS L1 C/A + OCXO Local Clock',
    durationSec: 400,
    description:
      'Симуляція повільного зсуву шкали часу для демонстрації фільтра Калмана, CUSUM та розрахунку запасу автономності N₉₅ (у реальному записі TG_SFMC дрейф годинника не змінювався).',
    targetRegion: 'Kyiv Substation & Telecom (Simulated)',
    primarySiteId: 'substation-kyiv-01',
    isRealReplay: false,
  },
  {
    id: 'fgi_meaconing_south',
    code: 'Meaconing_SIM',
    name: 'FGI Meaconing (Модель) · RF Replay + OSNMA Fail',
    shortLabel: 'Meaconing · Порт Одеса (модель)',
    datasetRef: 'Модельна симуляція двочастотного реплею з перевіркою OSNMA',
    bands: 'GPS L1/L5 + Galileo E1B/E5a',
    durationSec: 470,
    description:
      'Симуляція ретрансляції сигналу із затримкою для демонстрації спрацювання криптоперевірки Galileo OSNMA (ADKD#4) та вирівнювання C/N₀.',
    targetRegion: 'Black Sea Maritime Corridor (Simulated)',
    primarySiteId: 'port-odesa-terminal',
    isRealReplay: false,
  },
];

export function getGalileoConstellation(site: SiteTelemetry): GalileoSvStatus[] {
  // Contract rule: if OSNMA had no data (undefined/null), never fabricate 7 SVs as VALID or FAIL
  if (site.osnma_authenticated === undefined) {
    return [];
  }
  const isUntrusted = site.status === 'untrusted';
  const isSuspicious = site.status === 'suspicious';
  const osnmaOk = site.osnma_authenticated;

  if (isUntrusted) {
    return [
      { prn: 'E02', elevDeg: 64, cn0DbHz: 46.1, hkrootOk: osnmaOk, mackAdkd0Ok: false, mackAdkd4Ok: false },
      { prn: 'E07', elevDeg: 52, cn0DbHz: 46.0, hkrootOk: osnmaOk, mackAdkd0Ok: false, mackAdkd4Ok: false },
      { prn: 'E11', elevDeg: 47, cn0DbHz: 45.9, hkrootOk: false, mackAdkd0Ok: false, mackAdkd4Ok: false },
      { prn: 'E19', elevDeg: 39, cn0DbHz: 46.2, hkrootOk: false, mackAdkd0Ok: false, mackAdkd4Ok: false },
      { prn: 'E24', elevDeg: 71, cn0DbHz: 46.0, hkrootOk: false, mackAdkd0Ok: false, mackAdkd4Ok: false },
      { prn: 'E27', elevDeg: 29, cn0DbHz: 45.8, hkrootOk: false, mackAdkd0Ok: false, mackAdkd4Ok: false },
      { prn: 'E30', elevDeg: 58, cn0DbHz: 46.1, hkrootOk: false, mackAdkd0Ok: false, mackAdkd4Ok: false },
    ];
  }

  if (isSuspicious) {
    return [
      { prn: 'E02', elevDeg: 64, cn0DbHz: 44.8, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: false },
      { prn: 'E07', elevDeg: 52, cn0DbHz: 43.9, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: false },
      { prn: 'E11', elevDeg: 47, cn0DbHz: 44.2, hkrootOk: true, mackAdkd0Ok: false, mackAdkd4Ok: false },
      { prn: 'E19', elevDeg: 39, cn0DbHz: 42.6, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: true },
      { prn: 'E24', elevDeg: 71, cn0DbHz: 45.1, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: false },
      { prn: 'E27', elevDeg: 29, cn0DbHz: 41.5, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: true },
      { prn: 'E30', elevDeg: 58, cn0DbHz: 44.4, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: false },
    ];
  }

  return [
    { prn: 'E02', elevDeg: 64, cn0DbHz: 47.4, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: true },
    { prn: 'E07', elevDeg: 52, cn0DbHz: 44.9, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: true },
    { prn: 'E11', elevDeg: 47, cn0DbHz: 43.2, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: true },
    { prn: 'E19', elevDeg: 39, cn0DbHz: 41.6, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: true },
    { prn: 'E24', elevDeg: 71, cn0DbHz: 48.1, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: true },
    { prn: 'E27', elevDeg: 29, cn0DbHz: 39.4, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: true },
    { prn: 'E30', elevDeg: 58, cn0DbHz: 45.8, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: true },
  ];
}

export interface ScenarioStageOutcome {
  updatedSites: Record<string, Partial<SiteTelemetry>>;
  newEvents: SpoofEvent[];
  attackZone: AttackZone;
}

export function buildScenarioStage1(
  scenarioId: string,
  nowIso: string
): ScenarioStageOutcome {
  if (scenarioId === 'fgi_meaconing_south') {
    return {
      updatedSites: {
        'port-odesa-terminal': {
          status: 'suspicious',
          verdict: 'suspicious',
          attack_probability: 0.64,
          attack_probability_ci: 0.05,
          osnma_authenticated: false,
          checks_used: ['osnma_fail', 'cn0_uniform', 'position_jump', 'cusum_alarm'],
          reasons: [
            { code: 'MEACONING_DELAY', label: 'RF Replay Delay Δt = 1.4 µs (Simulated)', value: 1.4, uncertainty: 0.1, unit: 'us', passed: false },
            { code: 'CN0_UNIFORM', label: 'C/N₀ Spread Dropping', passed: false },
          ],
          n95_minutes: 17.8,
          n95_uncertainty_minutes: 1.9,
          recommendation: '[Simulated] Suspected RF meaconing at Odesa port. Arming local OCXO holdover.',
          updated_at: nowIso,
        },
      },
      newEvents: [
        {
          id: `evt-${Date.now()}-s1`,
          site_id: 'port-odesa-terminal',
          site_name: 'Port of Odesa Terminal Sync',
          operator: 'Black Sea Maritime Authority',
          ts: nowIso,
          severity: 'warning',
          status: 'suspicious',
          summary: '[Simulated] Meaconing RF replay precursor: Δt = 1.4 µs + C/N₀ flattening',
          attack_probability: 0.64,
          n95_minutes: 17.8,
          n95_uncertainty_minutes: 1.9,
          osnma_status: 'DEGRADED',
          siem_forwarded: true,
        },
      ],
      attackZone: {
        id: 'zone-odesa-stage1',
        label: 'Odesa Port RF Anomaly · Monitoring Meaconing (Simulated)',
        center: [46.4895, 30.7406],
        radiusMeters: 18000,
        severity: 'suspicious',
        affectedOperators: 2,
        scenarioName: 'Meaconing (Simulated)',
      },
    };
  }

  if (scenarioId === 'fgi_slow_cusum') {
    return {
      updatedSites: {
        'substation-kyiv-01': {
          status: 'suspicious',
          verdict: 'suspicious',
          attack_probability: 0.68,
          attack_probability_ci: 0.04,
          osnma_authenticated: undefined,
          checks_used: ['cn0_uniform', 'position_jump', 'cusum_alarm'],
          reasons: [
            { code: 'CUSUM_RAMP', label: 'CUSUM Clock Drift Ramp (Simulated)', value: 0.92, uncertainty: 0.08, unit: 'us', passed: false },
            { code: 'OSNMA_NO_DATA', label: 'Galileo OSNMA — no data', passed: undefined },
          ],
          n95_minutes: 12.4,
          n95_uncertainty_minutes: 1.5,
          recommendation: '[Simulated] TEXBAT ds3 time push ramp detected by CUSUM. Preparing OCXO holdover.',
          updated_at: nowIso,
        },
      },
      newEvents: [
        {
          id: `evt-${Date.now()}-s1`,
          site_id: 'substation-kyiv-01',
          site_name: 'Kyiv 330kV Substation #01',
          operator: 'Ukrenergo Central Grid',
          ts: nowIso,
          severity: 'warning',
          status: 'suspicious',
          summary: '[Simulated] TEXBAT ds3 CUSUM clock ramp (Δt = 0.92 µs)',
          attack_probability: 0.68,
          n95_minutes: 12.4,
          n95_uncertainty_minutes: 1.5,
          osnma_status: 'NO_DATA',
          siem_forwarded: true,
        },
      ],
      attackZone: {
        id: 'zone-kyiv-stage1',
        label: 'Kyiv Time-Push Anomaly (Simulated TEXBAT ds3)',
        center: [50.453, 30.495],
        radiusMeters: 16000,
        severity: 'suspicious',
        affectedOperators: 1,
        scenarioName: 'TEXBAT ds3 (Simulated)',
      },
    };
  }

  // Real FGI TG_SFMC Stage 1 (t = 95..105 s): blind seconds (loss of lock -> suspect / no_data)
  return {
    updatedSites: {
      'substation-kyiv-01': {
        status: 'suspicious',
        verdict: 'suspicious',
        attack_probability: REAL_TG_SFMC_RESULTS.noDataPriorP,
        attack_probability_ci: 0.04,
        osnma_authenticated: undefined,
        holdover_measured: false,
        checks_used: [],
        reasons: [
          {
            code: 'NO_DATA',
            label: `No GNSS Fix · Blind Seconds (t = ${REAL_TG_SFMC_RESULTS.attackStartSec}–${REAL_TG_SFMC_RESULTS.firstDistrustSec - 1} s, ${REAL_TG_SFMC_RESULTS.blindSuspectSec} s total)`,
            passed: false,
          },
          {
            code: 'OSNMA_NO_DATA',
            label: `Galileo OSNMA — no data (${REAL_TG_SFMC_RESULTS.fileName})`,
            passed: undefined,
          },
        ],
        n95_minutes: null,
        n95_uncertainty_minutes: 0,
        recommendation: `TG_SFMC (t = ${REAL_TG_SFMC_RESULTS.attackStartSec} s): Receiver lost lock (suspect / no_data). Do not trust GNSS during blind seconds.`,
        updated_at: nowIso,
      },
    },
    newEvents: [
      {
        id: `evt-${Date.now()}-s1`,
        site_id: 'substation-kyiv-01',
        site_name: 'Kyiv 330kV Substation #01',
        operator: 'Ukrenergo Central Grid',
        ts: nowIso,
        severity: 'warning',
        status: 'suspicious',
        summary: `TG_SFMC (${REAL_TG_SFMC_RESULTS.fileName}): t = ${REAL_TG_SFMC_RESULTS.attackStartSec} s loss of lock → verdict SUSPECT (no_data, ${REAL_TG_SFMC_RESULTS.blindSuspectSec} blind s)`,
        attack_probability: REAL_TG_SFMC_RESULTS.noDataPriorP,
        n95_minutes: null,
        osnma_status: 'NO_DATA',
        siem_forwarded: true,
      },
    ],
    attackZone: {
      id: 'zone-kyiv-stage1',
      label: `FGI ${REAL_TG_SFMC_RESULTS.scenarioCode} · Blind Seconds (no_data, t = 95–105 s)`,
      center: [50.453, 30.495],
      radiusMeters: 16000,
      severity: 'suspicious',
      affectedOperators: 1,
      scenarioName: `FGI ${REAL_TG_SFMC_RESULTS.scenarioCode}`,
    },
  };
}

export function buildScenarioStage2(
  scenarioId: string,
  nowIso: string
): ScenarioStageOutcome {
  if (scenarioId === 'fgi_slow_cusum') {
    return {
      updatedSites: {
        'substation-kyiv-01': {
          status: 'untrusted',
          verdict: 'do_not_trust',
          attack_probability: 0.94,
          attack_probability_ci: 0.03,
          osnma_authenticated: undefined,
          hardware_holdover_active: true,
          holdover_measured: true,
          checks_used: ['cn0_uniform', 'position_jump', 'cusum_alarm'],
          reasons: [
            { code: 'CUSUM_ALARM', label: 'CUSUM Clock Drift Alarm (Simulated)', value: 14.8, passed: false },
            { code: 'CLOCK_DELTA', label: 'Δt = 4.1 ± 0.3 µs (Simulated Time Push)', value: 4.1, uncertainty: 0.3, unit: 'us', passed: false },
            { code: 'OSNMA_NO_DATA', label: 'Galileo OSNMA — no data', passed: undefined },
          ],
          n95_minutes: 11.0,
          n95_uncertainty_minutes: 1.5,
          recommendation: '[Simulated] TEXBAT ds3 time push > 1.0 µs. Switched to OCXO holdover (N95 = 11.0 ± 1.5 min).',
          clock_cone: {
            t: [0, 120, 240, 360, 480, 600, 660, 780, 900],
            mean_us: [0.05, 0.16, 0.28, 0.41, 0.55, 0.70, 0.78, 0.95, 1.14],
            p95_us: [0.10, 0.25, 0.41, 0.59, 0.77, 0.93, 1.00, 1.21, 1.44],
            tolerance_us: 1.0,
          },
          updated_at: nowIso,
        },
      },
      newEvents: [
        {
          id: `evt-${Date.now()}-s2`,
          site_id: 'substation-kyiv-01',
          site_name: 'Kyiv 330kV Substation #01',
          operator: 'Ukrenergo Central Grid',
          ts: nowIso,
          severity: 'critical',
          status: 'untrusted',
          summary: '[Simulated] TEXBAT ds3 time push: CUSUM alarm, Δt = 4.1 µs · Holdover N95 = 11.0 min',
          attack_probability: 0.94,
          n95_minutes: 11.0,
          n95_uncertainty_minutes: 1.5,
          osnma_status: 'NO_DATA',
          siem_forwarded: true,
        },
      ],
      attackZone: {
        id: 'zone-kyiv-cusum',
        label: 'Kyiv Grid · TEXBAT ds3 Time Push (Simulated)',
        center: [50.4501, 30.5234],
        radiusMeters: 14000,
        severity: 'untrusted',
        affectedOperators: 1,
        scenarioName: 'TEXBAT ds3 (Simulated)',
      },
    };
  }

  if (scenarioId === 'fgi_meaconing_south') {
    return {
      updatedSites: {
        'port-odesa-terminal': {
          status: 'untrusted',
          verdict: 'do_not_trust',
          attack_probability: 0.95,
          attack_probability_ci: 0.02,
          osnma_authenticated: false,
          hardware_holdover_active: true,
          holdover_measured: true,
          checks_used: ['osnma_fail', 'cn0_uniform', 'position_jump', 'cusum_alarm'],
          reasons: [
            { code: 'OSNMA_FAIL', label: 'Galileo OSNMA ✗ (Simulated Replay)', passed: false },
            { code: 'CLOCK_DELTA', label: 'Δt = 3.4 ± 0.3 µs (Simulated)', value: 3.4, uncertainty: 0.3, unit: 'us', passed: false },
            { code: 'POSITION_JUMP', label: 'Position Jump 48.0 m (Simulated)', value: 48.0, unit: 'm', passed: false },
          ],
          n95_minutes: 14.5,
          n95_uncertainty_minutes: 1.8,
          recommendation: '[Simulated] Meaconing confirmed. Switch Port VTS PTP to local OCXO holdover (N95 = 14.5 min).',
          updated_at: nowIso,
        },
      },
      newEvents: [
        {
          id: `evt-${Date.now()}-s2`,
          site_id: 'port-odesa-terminal',
          site_name: 'Port of Odesa Terminal Sync',
          operator: 'Black Sea Maritime Authority',
          ts: nowIso,
          severity: 'critical',
          status: 'untrusted',
          summary: '[Simulated] Meaconing: OSNMA ✗, Δt = 3.4 µs, pos_jump = 48.0 m · Wazuh SIEM alerted',
          attack_probability: 0.95,
          n95_minutes: 14.5,
          n95_uncertainty_minutes: 1.8,
          osnma_status: 'FAIL',
          siem_forwarded: true,
        },
      ],
      attackZone: {
        id: 'zone-odesa-untrusted',
        label: 'Black Sea Maritime Meaconing Zone (Simulated)',
        center: [46.4895, 30.7406],
        radiusMeters: 24000,
        severity: 'untrusted',
        affectedOperators: 2,
        scenarioName: 'Meaconing (Simulated)',
      },
    };
  }

  // Real FGI TG_SFMC Stage 2 (t = 106..346 s) — 100% faithful to results/before_after.md!
  return {
    updatedSites: {
      'substation-kyiv-01': {
        status: 'untrusted',
        verdict: 'do_not_trust',
        attack_probability: REAL_TG_SFMC_RESULTS.attackComputedP,
        attack_probability_ci: 0.02,
        osnma_authenticated: undefined,
        hardware_holdover_active: true,
        holdover_measured: false,
        checks_used: [...REAL_TG_SFMC_RESULTS.checksUsedInTrack],
        reasons: [
          {
            code: 'POSITION_JUMP',
            label: `Static Position Jump ${REAL_TG_SFMC_RESULTS.posJumpAttackMedianM} m (max ${REAL_TG_SFMC_RESULTS.posJumpAttackMaxM} m · threshold ${REAL_TG_SFMC_RESULTS.posJumpThresholdM} m)`,
            value: REAL_TG_SFMC_RESULTS.posJumpAttackMedianM,
            unit: 'm',
            passed: false,
          },
          {
            code: 'CUSUM_ALARM',
            label: `CUSUM Alarm (verdict: distrust · replay.py)`,
            passed: false,
          },
          {
            code: 'CN0_UNIFORM_OK',
            label: `C/N₀ Spread ${REAL_TG_SFMC_RESULTS.cn0StdCleanDbHz} → ${REAL_TG_SFMC_RESULTS.cn0StdAttackDbHz} dB-Hz (above uniform threshold)`,
            value: REAL_TG_SFMC_RESULTS.cn0StdAttackDbHz,
            unit: 'dB-Hz',
            passed: true,
          },
          {
            code: 'OSNMA_NO_DATA',
            label: `Galileo OSNMA — no data (${REAL_TG_SFMC_RESULTS.fileName})`,
            passed: undefined,
          },
        ],
        n95_minutes: null,
        n95_uncertainty_minutes: 0,
        recommendation: `TG_SFMC (${REAL_TG_SFMC_RESULTS.fileName}): DISTRUST in ${REAL_TG_SFMC_RESULTS.timeToAlarmSec} s (${REAL_TG_SFMC_RESULTS.attackDistrustSec}/${REAL_TG_SFMC_RESULTS.attackDistrustSec} s). Position jumped ${REAL_TG_SFMC_RESULTS.posJumpAttackMedianM} m (max ${REAL_TG_SFMC_RESULTS.posJumpAttackMaxM} m); clock drift unchanged.`,
        updated_at: nowIso,
      },
    },
    newEvents: [
      {
        id: `evt-${Date.now()}-s2a`,
        site_id: 'substation-kyiv-01',
        site_name: 'Kyiv 330kV Substation #01',
        operator: 'Ukrenergo Central Grid',
        ts: nowIso,
        severity: 'critical',
        status: 'untrusted',
        summary: `TG_SFMC (${REAL_TG_SFMC_RESULTS.fileName}): DISTRUST in ${REAL_TG_SFMC_RESULTS.timeToAlarmSec} s · pos_jump ${REAL_TG_SFMC_RESULTS.posJumpAttackMedianM} m (max ${REAL_TG_SFMC_RESULTS.posJumpAttackMaxM} m), cn0_std ${REAL_TG_SFMC_RESULTS.cn0StdAttackDbHz} dB-Hz · OSNMA no data`,
        attack_probability: REAL_TG_SFMC_RESULTS.attackComputedP,
        n95_minutes: null,
        osnma_status: 'NO_DATA',
        siem_forwarded: true,
      },
    ],
    attackZone: {
      id: 'zone-kyiv-untrusted',
      label: `FGI ${REAL_TG_SFMC_RESULTS.scenarioCode} · Real Replay Position Spoofing (${REAL_TG_SFMC_RESULTS.posJumpAttackMedianM} m jump)`,
      center: [50.451, 30.488],
      radiusMeters: 21000,
      severity: 'untrusted',
      affectedOperators: 1,
      scenarioName: `FGI ${REAL_TG_SFMC_RESULTS.scenarioCode} (${REAL_TG_SFMC_RESULTS.fileName})`,
    },
  };
}
