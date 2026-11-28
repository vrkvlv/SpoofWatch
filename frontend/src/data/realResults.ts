/**
 * Single source of truth for real measured replay metrics from `results/before_after.md`.
 * Recording: FGI-SpoofRepo `TG_SFMC` (`TGS_L1_E1.dat`), GPS L1 C/A + Galileo E1, 347 s.
 * Pipeline: gnss-sdr 0.0.22 -> data/pipeline/fgi_to_track.py -> math/replay.py
 */
export const REAL_TG_SFMC_RESULTS = {
  scenarioCode: 'TG_SFMC',
  fileName: 'TGS_L1_E1.dat',
  bands: 'GPS L1 C/A + Galileo E1',
  receiverLat: 60.18226,
  receiverLon: 24.82844,
  totalSec: 347,
  cleanSec: 95,
  blindSuspectSec: 25,
  attackDistrustSec: 227,
  falseAlarmsClean: 0,
  attackStartSec: 95,
  firstDistrustSec: 106,
  timeToAlarmSec: 11,
  posJumpThresholdM: 34,
  posJumpCleanMedianM: 7.9,
  posJumpCleanMaxM: 11.5,
  posJumpAttackMedianM: 67.0,
  posJumpAttackMaxM: 108.5,
  cn0StdCleanDbHz: 5.54,
  cn0StdAttackDbHz: 3.55,
  clockDriftPpm: -1.532,
  osnmaChecked: false,
  isPositionSpoofOnly: true,
  checksUsedInTrack: ['cn0_uniform', 'position_jump', 'cusum_alarm'] as string[],
  // Exact outputs from math/detector.py Detector.step():
  noDataPriorP: 0.01,
  attackComputedP: 0.9838,
} as const;
