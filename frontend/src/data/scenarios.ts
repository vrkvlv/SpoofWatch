import type {
  AttackZone,
  GalileoSvStatus,
  ScenarioDefinition,
  SiteTelemetry,
  SpoofEvent,
} from '@/types/spoofwatch';

export const SCENARIOS: ScenarioDefinition[] = [
  {
    id: 'fgi_targeted_1',
    code: 'TG_DFMC',
    name: 'FGI TG_DFMC · Targeted Synchronous Spoofing (Kyiv Cluster)',
    shortLabel: 'FGI TG_DFMC · Київ',
    datasetRef: 'FGI-SpoofRepo · TG_DFMC (26 MHz I/Q, NSL Stereo)',
    bands: 'GPS L1/L5 + Galileo E1B/E5a',
    durationSec: 370,
    description:
      'Синхронне захоплення контуру стеження без стрибка позиції: ламає MAC-теги Galileo OSNMA (ADKD#0/#4) і зсуває час Δt = 4.1 мкс на підстанції та 5G.',
    targetRegion: 'Kyiv Infrastructure Cluster',
    primarySiteId: 'substation-kyiv-01',
  },
  {
    id: 'fgi_slow_cusum',
    code: 'TG_SFMC',
    name: 'FGI TG_SFMC · Covert Clock Ramp (+8.4 ns/s CUSUM)',
    shortLabel: 'FGI TG_SFMC · CUSUM дрейф',
    datasetRef: 'FGI-SpoofRepo · TG_SFMC (L1 C/A + Galileo E1B)',
    bands: 'GPS L1 C/A + Galileo E1B',
    durationSec: 370,
    description:
      'Повільне зміщення шкали часу +8.4 нс/с для обходу порогових детекторів; перехоплюється інновацією Калмана та критерієм CUSUM до пробою 1.0 мкс.',
    targetRegion: 'Kyiv Substation & Telecom',
    primarySiteId: 'substation-kyiv-01',
  },
  {
    id: 'fgi_meaconing_south',
    code: 'Meaconing_DFMC',
    name: 'FGI Meaconing_DFMC · Delayed RF Replay (Odesa Port)',
    shortLabel: 'FGI Meaconing · Порт Одеса',
    datasetRef: 'FGI-SpoofRepo · Meaconing_DFMC (470s Dual-Band Replay)',
    bands: 'GPS L1/L5 + Galileo E1B/E5a',
    durationSec: 470,
    description:
      'Ретрансляція записаного живого ефіру із затримкою: несе історичні біти OSNMA, але видає себе стрибком Δt = 3.4 мкс і вирівнюванням C/N₀.',
    targetRegion: 'Black Sea Maritime Corridor',
    primarySiteId: 'port-odesa-terminal',
  },
];

export function getGalileoConstellation(site: SiteTelemetry): GalileoSvStatus[] {
  const isUntrusted = site.status === 'untrusted';
  const isSuspicious = site.status === 'suspicious';
  const osnmaOk = site.osnma_authenticated ?? site.status === 'trusted';

  if (isUntrusted) {
    // Under synchronous spoofing / meaconing: C/N0 collapses to suspiciously uniform ~46 dB-Hz & ADKD#0/#4 fail!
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

  // Natural live-sky elevation-dependent C/N0 spread (38–48 dB-Hz) & full TESLA MACK verification
  return [
    { prn: 'E02', elevDeg: 64, cn0DbHz: 47.4, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: true },
    { prn: 'E07', elevDeg: 52, cn0DbHz: 44.9, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: true },
    { prn: 'E11', elevDeg: 47, cn0DbHz: 43.2, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: true },
    { prn: 'E19', elevDeg: 39, cn0DbHz: 41.6, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: true },
    { prn: 'E24', elevDeg: 71, cn0DbHz: 48.1, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: true },
    { prn: 'E27', elevDeg: 29, cn0DbHz: 38.7, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: true },
    { prn: 'E30', elevDeg: 58, cn0DbHz: 45.8, hkrootOk: true, mackAdkd0Ok: true, mackAdkd4Ok: true },
  ];
}

export interface ScenarioStageOutcome {
  updatedSites: Record<string, Partial<SiteTelemetry>>;
  newEvents: SpoofEvent[];
  attackZone: AttackZone | null;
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
          attack_probability_ci: 0.07,
          osnma_authenticated: true,
          hardware_holdover_active: false,
          reasons: [
            { code: 'CUSUM_DRIFT', label: 'CUSUM S = 3.8 (Rising)', value: 3.8, passed: false },
            { code: 'CN0_LOCK', label: 'C/N₀ Variance Drop (1.1 dB)', value: 1.1, passed: false },
            { code: 'CLOCK_DELTA', label: 'Δt = 0.85 ± 0.12 µs', value: 0.85, uncertainty: 0.12, unit: 'us', passed: false },
          ],
          n95_minutes: 17.5,
          n95_uncertainty_minutes: 1.6,
          recommendation: 'Prepare local OCXO holdover clock; verify adjacent Black Sea nodes.',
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
          summary: 'Meaconing_DFMC: CUSUM drift + C/N₀ variance drop on E1B/E5a',
          attack_probability: 0.64,
          n95_minutes: 17.5,
          n95_uncertainty_minutes: 1.6,
          osnma_status: 'DEGRADED',
          siem_forwarded: true,
        },
      ],
      attackZone: {
        id: 'zone-odesa-1',
        label: 'Maritime RF Anomaly · Correlating Operators',
        center: [46.32, 30.45],
        radiusMeters: 68000,
        severity: 'suspicious',
        affectedOperators: 1,
        scenarioName: 'FGI Meaconing_DFMC',
      },
    };
  }

  return {
    updatedSites: {
      'substation-kyiv-01': {
        status: 'suspicious',
        verdict: 'suspicious',
        attack_probability: 0.68,
        attack_probability_ci: 0.06,
        osnma_authenticated: false,
        hardware_holdover_active: false,
        reasons: [
          { code: 'CUSUM_WARN', label: 'CUSUM Drift S = 4.2', value: 4.2, passed: false },
          { code: 'CLOCK_DELTA', label: 'Δt = 0.92 ± 0.14 µs', value: 0.92, uncertainty: 0.14, unit: 'us', passed: false },
          { code: 'OSNMA_PENDING', label: 'ADKD#4 TESLA Tag Mismatch', passed: false },
        ],
        n95_minutes: 12.4,
        n95_uncertainty_minutes: 1.5,
        recommendation: 'CUSUM time drift detected. Arm local RTC holdover and verify TESLA MACK frame.',
        updated_at: nowIso,
      },
      'telecom-kyiv-5g-04': {
        status: 'suspicious',
        verdict: 'suspicious',
        attack_probability: 0.54,
        attack_probability_ci: 0.08,
        osnma_authenticated: false,
        reasons: [
          { code: 'CLOCK_DELTA', label: 'Δt = 0.74 ± 0.15 µs', value: 0.74, uncertainty: 0.15, unit: 'us', passed: false },
          { code: 'CN0_UNIFORM', label: 'Uniform C/N₀ Across 7 SVs', passed: false },
        ],
        n95_minutes: 19.2,
        n95_uncertainty_minutes: 1.9,
        recommendation: 'Correlated drift seen on nearby Ukrenergo node. Prepare PTP holdover.',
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
        summary: 'I/NAV MACK ADKD#4 tag mismatch + CUSUM ramp (Δt = 0.92 µs)',
        attack_probability: 0.68,
        n95_minutes: 12.4,
        n95_uncertainty_minutes: 1.5,
        osnma_status: 'DEGRADED',
        siem_forwarded: true,
      },
    ],
    attackZone: {
      id: 'zone-kyiv-stage1',
      label: 'Kyiv Shared Anomaly · Validating TESLA Key Chain',
      center: [50.453, 30.495],
      radiusMeters: 16000,
      severity: 'suspicious',
      affectedOperators: 2,
      scenarioName: scenarioId === 'fgi_slow_cusum' ? 'FGI TG_SFMC' : 'FGI TG_DFMC',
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
          status: 'suspicious',
          verdict: 'suspicious',
          attack_probability: 0.83,
          attack_probability_ci: 0.05,
          osnma_authenticated: true,
          hardware_holdover_active: true,
          reasons: [
            { code: 'CUSUM_ALARM', label: 'CUSUM Ramp +8.4 ns/s (< 1 µs)', value: 8.4, passed: false },
            { code: 'CLOCK_DELTA', label: 'Δt = 0.96 ± 0.11 µs', value: 0.96, uncertainty: 0.11, unit: 'us', passed: false },
            { code: 'KALMAN_INNOV', label: 'Kalman Innovation 3.6σ', value: 3.6, passed: false },
          ],
          n95_minutes: 11.8,
          n95_uncertainty_minutes: 1.4,
          recommendation: 'Slow clock walk confirmed by CUSUM. Switch to holdover clock now (N95 = 11.8 ± 1.4 min).',
          clock_cone: {
            t: [0, 120, 240, 360, 480, 600, 708, 840, 960],
            mean_us: [0.04, 0.14, 0.25, 0.37, 0.50, 0.64, 0.77, 0.94, 1.11],
            p95_us: [0.08, 0.22, 0.37, 0.53, 0.70, 0.86, 1.00, 1.19, 1.39],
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
          severity: 'high',
          status: 'suspicious',
          summary: 'TG_SFMC: Covert +8.4 ns/s clock walk intercepted before 1.0 µs IEEE C37.118 breach',
          attack_probability: 0.83,
          n95_minutes: 11.8,
          n95_uncertainty_minutes: 1.4,
          osnma_status: 'DEGRADED',
          siem_forwarded: true,
        },
      ],
      attackZone: {
        id: 'zone-kyiv-cusum',
        label: 'Covert Clock Drift Zone · 2 Operators Correlated',
        center: [50.455, 30.508],
        radiusMeters: 18500,
        severity: 'suspicious',
        affectedOperators: 2,
        scenarioName: 'FGI TG_SFMC (CUSUM)',
      },
    };
  }

  if (scenarioId === 'fgi_meaconing_south') {
    return {
      updatedSites: {
        'port-odesa-terminal': {
          status: 'untrusted',
          verdict: 'do_not_trust',
          attack_probability: 0.94,
          attack_probability_ci: 0.03,
          osnma_authenticated: false,
          hardware_holdover_active: true,
          reasons: [
            { code: 'MEACON_DELAY', label: 'Replay Delay Δt = 3.4 ± 0.2 µs', value: 3.4, uncertainty: 0.2, unit: 'us', passed: false },
            { code: 'CN0_UNIFORM', label: 'Uniform C/N₀ (46.0±0.2 dB-Hz)', passed: false },
            { code: 'OSNMA_REPLAY', label: 'Stale TESLA MACK Window ✗', passed: false },
          ],
          n95_minutes: 15.5,
          n95_uncertainty_minutes: 1.6,
          recommendation: 'Switch Port VTS & crane sync to local holdover. Safe margin N95 = 15.5 ± 1.6 min.',
          clock_cone: {
            t: [0, 180, 360, 540, 720, 930, 1080, 1200],
            mean_us: [0.06, 0.23, 0.43, 0.66, 0.91, 1.21, 1.44, 1.64],
            p95_us: [0.12, 0.36, 0.63, 0.92, 1.21, 1.50, 1.74, 1.96],
            tolerance_us: 1.5,
          },
          updated_at: nowIso,
        },
        'port-izmail-danube': {
          status: 'suspicious',
          verdict: 'suspicious',
          attack_probability: 0.61,
          attack_probability_ci: 0.08,
          osnma_authenticated: true,
          reasons: [
            { code: 'CLOCK_DELTA', label: 'Δt = 0.78 ± 0.14 µs', value: 0.78, uncertainty: 0.14, unit: 'us', passed: false },
            { code: 'ISAC_CORR', label: 'ISAC Regional Alert (Odesa)', passed: false },
          ],
          n95_minutes: 21.0,
          n95_uncertainty_minutes: 1.9,
          recommendation: 'Neighboring port under meaconing attack. Pre-arm local holdover reference.',
          updated_at: nowIso,
        },
      },
      newEvents: [
        {
          id: `evt-${Date.now()}-s2a`,
          site_id: 'port-odesa-terminal',
          site_name: 'Port of Odesa Terminal Sync',
          operator: 'Black Sea Maritime Authority',
          ts: nowIso,
          severity: 'critical',
          status: 'untrusted',
          summary: 'Meaconing_DFMC confirmed: Δt = 3.4 µs · Holdover engaged (N95 = 15.5 ± 1.6m)',
          attack_probability: 0.94,
          n95_minutes: 15.5,
          n95_uncertainty_minutes: 1.6,
          osnma_status: 'FAIL',
          siem_forwarded: true,
        },
      ],
      attackZone: {
        id: 'zone-odesa-2',
        label: 'Shared Threat Zone · Black Sea Corridor (2 Operators)',
        center: [46.12, 30.18],
        radiusMeters: 115000,
        severity: 'untrusted',
        affectedOperators: 2,
        scenarioName: 'FGI Meaconing_DFMC',
      },
    };
  }

  return {
    updatedSites: {
      'substation-kyiv-01': {
        status: 'untrusted',
        verdict: 'do_not_trust',
        attack_probability: 0.97,
        attack_probability_ci: 0.02,
        osnma_authenticated: false,
        hardware_holdover_active: true,
        reasons: [
          { code: 'OSNMA_FAIL', label: 'Galileo OSNMA ✗ (HMAC-SHA-256 Fail)', passed: false },
          { code: 'CLOCK_DELTA', label: 'Δt = 4.1 ± 0.3 µs', value: 4.1, uncertainty: 0.3, unit: 'us', passed: false },
          { code: 'CUSUM_BREACH', label: 'CUSUM LLR = +14.8', value: 14.8, passed: false },
          { code: 'CN0_UNIFORM', label: 'Uniform C/N₀ (46.0 dB-Hz · 7 SVs)', passed: false },
        ],
        n95_minutes: 11.0,
        n95_uncertainty_minutes: 1.5,
        recommendation: 'Switch to holdover clock immediately. Safe autonomous margin N95 = 11.0 ± 1.5 min.',
        clock_cone: {
          t: [0, 120, 240, 360, 480, 600, 660, 780, 900],
          mean_us: [0.05, 0.16, 0.28, 0.41, 0.55, 0.70, 0.78, 0.95, 1.14],
          p95_us: [0.10, 0.25, 0.41, 0.59, 0.77, 0.93, 1.00, 1.21, 1.44],
          tolerance_us: 1.0,
        },
        updated_at: nowIso,
      },
      'telecom-kyiv-5g-04': {
        status: 'untrusted',
        verdict: 'do_not_trust',
        attack_probability: 0.93,
        attack_probability_ci: 0.03,
        osnma_authenticated: false,
        hardware_holdover_active: true,
        reasons: [
          { code: 'OSNMA_FAIL', label: 'Galileo OSNMA ADKD#4 ✗', passed: false },
          { code: 'CLOCK_DELTA', label: 'Δt = 3.8 ± 0.3 µs', value: 3.8, uncertainty: 0.3, unit: 'us', passed: false },
          { code: 'ISAC_CLUSTER', label: 'ISAC Correlated w/ Ukrenergo #01', passed: false },
        ],
        n95_minutes: 16.4,
        n95_uncertainty_minutes: 1.7,
        recommendation: 'Switch 5G Grandmaster to OCXO holdover. N95 = 16.4 ± 1.7 min.',
        clock_cone: {
          t: [0, 180, 360, 540, 720, 984, 1140, 1320],
          mean_us: [0.06, 0.23, 0.43, 0.65, 0.89, 1.22, 1.43, 1.68],
          p95_us: [0.12, 0.35, 0.61, 0.89, 1.17, 1.50, 1.73, 2.02],
          tolerance_us: 1.5,
        },
        updated_at: nowIso,
      },
      'sensor-kai-window': {
        status: 'untrusted',
        verdict: 'do_not_trust',
        attack_probability: 0.96,
        attack_probability_ci: 0.02,
        osnma_authenticated: false,
        hardware_holdover_active: true,
        reasons: [
          { code: 'OSNMA_FAIL', label: 'Galileo OSNMA ✗ (Forged I/NAV)', passed: false },
          { code: 'CLOCK_DELTA', label: 'Δt = 4.0 ± 0.2 µs (vs RTC)', value: 4.0, uncertainty: 0.2, unit: 'us', passed: false },
        ],
        n95_minutes: 11.0,
        n95_uncertainty_minutes: 1.2,
        recommendation: 'Substation Arduino switched to backup RTC · Red LED active · Countdown 11:00.',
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
        id: `evt-${Date.now()}-s2a`,
        site_id: 'substation-kyiv-01',
        site_name: 'Kyiv 330kV Substation #01',
        operator: 'Ukrenergo Central Grid',
        ts: nowIso,
        severity: 'critical',
        status: 'untrusted',
        summary: 'TG_DFMC: Galileo OSNMA ✗, Δt = 4.1 µs · Holdover N95 = 11.0 ± 1.5 min · Wazuh SIEM alerted',
        attack_probability: 0.97,
        n95_minutes: 11.0,
        n95_uncertainty_minutes: 1.5,
        osnma_status: 'FAIL',
        siem_forwarded: true,
      },
      {
        id: `evt-${Date.now()}-s2b`,
        site_id: 'telecom-kyiv-5g-04',
        site_name: 'Kyiv Core 5G Node #04',
        operator: 'KyivMetro Telecom',
        ts: nowIso,
        severity: 'critical',
        status: 'untrusted',
        summary: 'ISAC cluster correlation: 5G node OSNMA ADKD#4 ✗, Δt = 3.8 µs · Switched to PTP holdover',
        attack_probability: 0.93,
        n95_minutes: 16.4,
        n95_uncertainty_minutes: 1.7,
        osnma_status: 'FAIL',
        siem_forwarded: true,
      },
      {
        id: `evt-${Date.now()}-s2c`,
        site_id: 'sensor-kai-window',
        site_name: 'KAI DHUB Live Window Sensor',
        operator: 'SpoofWatch Hardware Node',
        ts: nowIso,
        severity: 'high',
        status: 'untrusted',
        summary: 'Physical substation mockup failover → Backup RTC engaged · Red LED + N95 countdown',
        attack_probability: 0.96,
        n95_minutes: 11.0,
        n95_uncertainty_minutes: 1.2,
        osnma_status: 'FAIL',
        siem_forwarded: true,
      },
    ],
    attackZone: {
      id: 'zone-kyiv-untrusted',
      label: 'Shared Threat Zone · Kyiv Grid + 5G + Substation Cluster (3 Nodes)',
      center: [50.451, 30.488],
      radiusMeters: 21000,
      severity: 'untrusted',
      affectedOperators: 3,
      scenarioName: 'FGI TG_DFMC Synchronous Spoofing',
    },
  };
}
