import type { CanonicalMatch, MatchScoutingObservation } from './types';

/**
 * Formats robot-level FTCScout status values (leave booleans, point numbers, or enum strings).
 */
export function formatRobotStatusValue(
  val: boolean | number | string | undefined,
): string | null {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'number') return `${val} pts`;
  const trimmed = String(val).trim();
  if (!trimmed || trimmed === 'None') return 'None';
  // Insert spaces into CamelCase tokens like ObservationZone -> Observation Zone
  return trimmed.replace(/([a-z])([A-Z0-9])/g, '$1 $2');
}

/**
 * Returns true if FTCScout alliance-level score details exist on either side of the match.
 */
export function hasFtcScoutDetail(match: CanonicalMatch): boolean {
  return Boolean(match.scores?.redDetail || match.scores?.blueDetail);
}

/**
 * Returns true if the match has any detailed breakdown (FTCScout breakdown, phase totals, or manual observation).
 */
export function hasAnyScoreBreakdown(
  match: CanonicalMatch,
  observation?: MatchScoutingObservation,
): boolean {
  if (observation) return true;
  const s = match.scores;
  if (!s) return false;
  if (s.redDetail || s.blueDetail) return true;
  return (
    s.redAuto !== undefined ||
    s.blueAuto !== undefined ||
    s.redTeleop !== undefined ||
    s.blueTeleop !== undefined ||
    s.redEndgame !== undefined ||
    s.blueEndgame !== undefined ||
    s.redFoul !== undefined ||
    s.blueFoul !== undefined
  );
}

/**
 * Summarizes a specific team's Leave and Park/Base status for a match based on its station index (0 or 1).
 */
export function getTeamMatchLeaveParkSummary(
  match: CanonicalMatch,
  teamNumber: number,
): string | null {
  const onRed = match.red.includes(teamNumber);
  const onBlue = !onRed && match.blue.includes(teamNumber);
  if (!onRed && !onBlue) return null;

  const sideRoster = onRed ? match.red : match.blue;
  const stationIdx = sideRoster.indexOf(teamNumber);
  const sideDetail = onRed ? match.scores?.redDetail : match.scores?.blueDetail;
  if (!sideDetail || (stationIdx !== 0 && stationIdx !== 1)) return null;

  const parts: string[] = [];
  const lVal = formatRobotStatusValue(
    stationIdx === 0 ? sideDetail.autoLeave1 : sideDetail.autoLeave2,
  );
  const apVal = formatRobotStatusValue(
    stationIdx === 0 ? sideDetail.autoPark1 : sideDetail.autoPark2,
  );
  const pVal = formatRobotStatusValue(
    stationIdx === 0 ? sideDetail.dcPark1 : sideDetail.dcPark2,
  );

  if (lVal !== null) parts.push(`L:${lVal}`);
  if (apVal !== null) parts.push(`AP:${apVal}`);
  if (pVal !== null) parts.push(`P:${pVal}`);
  return parts.length > 0 ? parts.join(' · ') : null;
}
