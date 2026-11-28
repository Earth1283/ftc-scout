import { describe, expect, it } from 'vitest';
import {
  formatRobotStatusValue,
  getTeamMatchLeaveParkSummary,
  hasAnyScoreBreakdown,
  hasFtcScoutDetail,
} from '../matchDetail';
import type { CanonicalMatch, MatchScoutingObservation } from '../types';

function baseMatch(overrides: Partial<CanonicalMatch> = {}): CanonicalMatch {
  return {
    matchKey: 'QUALIFICATION:1:1',
    label: 'Q-1',
    tournamentLevel: 'QUALIFICATION',
    matchNumber: 1,
    series: 1,
    played: true,
    red: [11115, 18422],
    blue: [16405, 19901],
    scores: {
      redTotal: 150,
      blueTotal: 140,
    },
    sources: ['ftcscout'],
    conflicts: [],
    ...overrides,
  };
}

describe('matchDetail helpers', () => {
  it('formats boolean, numeric, and camelCase robot status values cleanly', () => {
    expect(formatRobotStatusValue(undefined)).toBeNull();
    expect(formatRobotStatusValue(true)).toBe('Yes');
    expect(formatRobotStatusValue(false)).toBe('No');
    expect(formatRobotStatusValue(5)).toBe('5 pts');
    expect(formatRobotStatusValue('ObservationZone')).toBe('Observation Zone');
    expect(formatRobotStatusValue('Ascent1')).toBe('Ascent 1');
    expect(formatRobotStatusValue('None')).toBe('None');
  });

  it('detects FTCScout detail and phase/observation availability accurately', () => {
    const totalsOnly = baseMatch();
    expect(hasFtcScoutDetail(totalsOnly)).toBe(false);
    expect(hasAnyScoreBreakdown(totalsOnly)).toBe(false);

    const withAuto = baseMatch({
      scores: { redTotal: 150, blueTotal: 140, redAuto: 35, blueAuto: 30 },
    });
    expect(hasFtcScoutDetail(withAuto)).toBe(false);
    expect(hasAnyScoreBreakdown(withAuto)).toBe(true);

    const obs: MatchScoutingObservation = {
      matchKey: 'QUALIFICATION:1:1',
      redHiveTips: 4,
      blueHiveTips: 2,
      redOwnedFlowers: 1,
      blueOwnedFlowers: 1,
      redBottomNectarBonus: 0,
      blueBottomNectarBonus: 0,
      redCellRemaining: 0,
      blueCellRemaining: 0,
      redGardenElements: 2,
      blueGardenElements: 1,
      redSwarmRp: false,
      blueSwarmRp: false,
      redPollinator1Rp: true,
      bluePollinator1Rp: false,
      redPollinator2Rp: false,
      bluePollinator2Rp: false,
      teamEntries: {},
      matchNotes: '',
      updatedAt: '2026-11-28T10:00:00Z',
    };
    expect(hasAnyScoreBreakdown(totalsOnly, obs)).toBe(true);

    const withDetail = baseMatch({
      scores: {
        redTotal: 150,
        blueTotal: 140,
        redDetail: { autoLeavePoints: 6, categories: [] },
      },
    });
    expect(hasFtcScoutDetail(withDetail)).toBe(true);
    expect(hasAnyScoreBreakdown(withDetail)).toBe(true);
  });

  it('extracts per-robot leave and park summaries matching station index', () => {
    const m = baseMatch({
      scores: {
        redTotal: 150,
        blueTotal: 140,
        redDetail: {
          autoLeave1: 3,
          autoLeave2: 0,
          dcPark1: 10,
          dcPark2: 5,
          categories: [],
        },
        blueDetail: {
          autoLeave1: true,
          autoPark1: 5,
          dcPark1: 'Ascent1',
          categories: [],
        },
      },
    });

    expect(getTeamMatchLeaveParkSummary(m, 11115)).toBe('L:3 pts · P:10 pts');
    expect(getTeamMatchLeaveParkSummary(m, 18422)).toBe('L:0 pts · P:5 pts');
    expect(getTeamMatchLeaveParkSummary(m, 16405)).toBe(
      'L:Yes · AP:5 pts · P:Ascent 1',
    );
    expect(getTeamMatchLeaveParkSummary(m, 99999)).toBeNull();
  });
});
