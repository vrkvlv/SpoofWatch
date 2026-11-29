/**
 * Single source of truth for real measured replay metrics (`results/before_after.md` + PR #18 `math/detector.py`).
 * Recording: FGI-SpoofRepo `TG_SFMC` (`TGS_L1_E1.dat`), GPS L1 C/A + Galileo E1, 347 s.
 * Honest result after PR #18 artifact fix:
 * - 95/95 clean seconds -> `trust` (0 false alarms)
 * - 25 blind seconds -> `suspect` (`no_data`)
 * - 227 attack seconds with fix -> `suspect` (`position_jump`, p = 0.3774);
 *   `distrust` is unreachable from a single check without time push or OSNMA.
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
  attackSuspectSec: 227,
  falseAlarmsClean: 0,
  attackStartSec: 95,
  firstFixAfterGapSec: 106,
  posJumpThresholdM: 34,
  posJumpCleanMedianM: 7.9,
  posJumpCleanMaxM: 11.5,
  posJumpAttackMedianM: 67.0,
  posJumpAttackMaxM: 108.5,
  cn0StdCleanDbHz: 5.54,
  cn0StdAttackDbHz: 3.55,
  clockDriftPpm: -1.532,
  cusumH: 12,
  modelFarPerDay: '0.26 / добу',
  osnmaChecked: false,
  isPositionSpoofOnly: true,
  checksUsedInTrack: ['time_jump', 'cn0_uniform', 'position_jump', 'cusum_alarm'] as string[],
  // Exact outputs from math/detector.py Detector.step() (PR #18):
  noDataPriorP: 0.01,
  attackPositionOnlyP: 0.3774,
} as const;
