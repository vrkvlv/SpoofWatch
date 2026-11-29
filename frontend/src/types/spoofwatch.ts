export type WorkspacePageId = 'general' | 'telemetry' | 'osnma' | 'analytics' | 'soc';

export type SiteStatus = 'trusted' | 'suspicious' | 'untrusted';

export type SiteVerdict = 'trust' | 'suspicious' | 'do_not_trust';

export type SiteType = 'grid' | 'telecom' | 'port' | 'sensor';

export interface DetectionReason {
  code: string;
  label: string;
  value?: number;
  uncertainty?: number;
  unit?: string;
  passed?: boolean;
}

export interface ClockConeData {
  t: number[];
  mean_us: number[];
  p95_us: number[];
  tolerance_us: number;
}

export interface SiteTelemetry {
  id: string;
  name: string;
  operator?: string;
  standard?: string;
  type: SiteType;
  lat: number;
  lon: number;
  status: SiteStatus;
  attack_probability: number;
  attack_probability_ci?: number;
  verdict: SiteVerdict;
  osnma_authenticated?: boolean;
  hardware_holdover_active?: boolean;
  is_live_sensor?: boolean;
  checks_used?: string[];
  holdover_measured?: boolean;
  osc?: 'tcxo' | 'ocxo' | 'rubidium' | string;
  gap_jump_s?: number | null;
  reasons: DetectionReason[];
  n95_minutes: number | null;
  n95_uncertainty_minutes: number;
  recommendation: string;
  clock_cone: ClockConeData;
  updated_at: string;
}

export type EventSeverity = 'low' | 'info' | 'medium' | 'warning' | 'high' | 'critical';

export interface SpoofEvent {
  id: string;
  site_id: string;
  site_name?: string;
  operator?: string;
  ts: string;
  severity: EventSeverity;
  status?: SiteStatus;
  summary: string;
  attack_probability: number;
  n95_minutes: number | null;
  n95_uncertainty_minutes?: number;
  osnma_status?: 'OK' | 'FAIL' | 'DEGRADED' | 'NO_DATA';
  siem_forwarded?: boolean;
}

export interface AttackZone {
  id: string;
  label: string;
  center: [number, number];
  radiusMeters: number;
  severity: 'suspicious' | 'untrusted';
  affectedOperators: number;
  scenarioName: string;
}

export interface ScenarioDefinition {
  id: string;
  code: string;
  name: string;
  shortLabel: string;
  datasetRef: string;
  bands: string;
  durationSec: number;
  description: string;
  targetRegion: string;
  primarySiteId: string;
  isRealReplay?: boolean;
}

export interface GalileoSvStatus {
  prn: string;
  elevDeg: number;
  cn0DbHz: number;
  hkrootOk: boolean;
  mackAdkd0Ok: boolean;
  mackAdkd4Ok: boolean;
}
