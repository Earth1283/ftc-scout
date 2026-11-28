import { describe, expect, it } from 'vitest';
import { computeUpcomingTeamRelations } from '../analytics';
import {
  applyScoutingStatsMode,
  computeEventMatchAggregates,
  computeTeamRpTracking,
} from '../matchOpr';
import { reconcileEventData } from '../reconciler';
import type { CanonicalMatch, MatchScoutingObservation } from '../types';

function makeSyntheticMatches(): CanonicalMatch[] {
  // Known team phase strengths:
  // #100: Auto 20, Tele 60, End 20 -> Total 100
  // #200: Auto 10, Tele 30, End 10 -> Total 50
  // #300: Auto 30, Tele 80, End 30 -> Total 140
  // #400: Auto 15, Tele 45, End 15 -> Total 75
  const strengths: Record<number, { a: number; t: number; e: number }> = {
    100: { a: 20, t: 60, e: 20 },
    200: { a: 10, t: 30, e: 10 },
    300: { a: 30, t: 80, e: 30 },
    400: { a: 15, t: 45, e: 15 },
  };

  const pairings: Array<[[number, number], [number, number], number, number]> = [
    [[100, 200], [300, 400], 0, 10], // blue awarded 10 penalty from red
    [[100, 300], [200, 400], 0, 0],
    [[100, 400], [200, 300], 0, 0],
    [[100, 200], [300, 400], 0, 0],
  ];

  const played: CanonicalMatch[] = pairings.map(([red, blue, rFoul, bFoul], idx) => {
    const rA = strengths[red[0]].a + strengths[red[1]].a;
    const rT = strengths[red[0]].t + strengths[red[1]].t;
    const rE = strengths[red[0]].e + strengths[red[1]].e;
    const bA = strengths[blue[0]].a + strengths[blue[1]].a;
    const bT = strengths[blue[0]].t + strengths[blue[1]].t;
    const bE = strengths[blue[0]].e + strengths[blue[1]].e;

    return {
      matchKey: `QUALIFICATION:1:${idx + 1}`,
      label: `Q-${idx + 1}`,
      tournamentLevel: 'QUALIFICATION',
      matchNumber: idx + 1,
      series: 1,
      played: true,
      red,
      blue,
      scores: {
        redTotal: rA + rT + rE + rFoul,
        blueTotal: bA + bT + bE + bFoul,
        redAuto: rA,
        blueAuto: bA,
        redTeleop: rT,
        blueTeleop: bT,
        redEndgame: rE,
        blueEndgame: bE,
        redFoul: rFoul,
        blueFoul: bFoul,
      },
      sources: ['first'],
      conflicts: [],
    };
  });

  // Add an upcoming playoff match
  played.push({
    matchKey: 'FINAL:1:1',
    label: 'F-1',
    tournamentLevel: 'FINAL',
    matchNumber: 1,
    series: 1,
    played: false,
    red: [300, 100],
    blue: [400, 200],
    sources: ['first'],
    conflicts: [],
  });

  return played;
}

describe('computeEventMatchAggregates', () => {
  it('recovers known synthetic team strengths for OPR, Auto, TeleOp, Endgame, NP-OPR, and summary', () => {
    const matches = makeSyntheticMatches();
    const { byTeam, summary } = computeEventMatchAggregates(matches);

    expect(summary.totalMatches).toBe(5);
    expect(summary.playedMatches).toBe(4);
    expect(summary.upcomingMatches).toBe(1);
    expect(summary.qualCount).toBe(4);
    expect(summary.playoffCount).toBe(1);
    expect(summary.highScoreMatch).not.toBeNull();
    expect(summary.highScoreMatch?.label).toBe('Q-2');
    expect(summary.highScoreMatch?.score).toBe(240);
    expect(summary.highScoreMatch?.alliance).toBe('red');
    expect(summary.highScoreMatch?.teams).toEqual([100, 300]);

    // Clean scoring totals (redFoul=0 across matches; blueFoul=10 in Q-1 adds slightly to blue total OPR)
    expect(Math.abs((byTeam[100].autoOpr ?? 0) - 20)).toBeLessThan(0.5);
    expect(Math.abs((byTeam[100].teleopOpr ?? 0) - 60)).toBeLessThan(0.5);
    expect(Math.abs((byTeam[100].endgameOpr ?? 0) - 20)).toBeLessThan(0.5);
    expect(Math.abs((byTeam[100].npOpr ?? 0) - 100)).toBeLessThan(0.5);

    expect(Math.abs((byTeam[300].autoOpr ?? 0) - 30)).toBeLessThan(0.5);
    expect(Math.abs((byTeam[300].teleopOpr ?? 0) - 80)).toBeLessThan(0.5);
    expect(Math.abs((byTeam[300].endgameOpr ?? 0) - 30)).toBeLessThan(0.5);
    expect(Math.abs((byTeam[300].npOpr ?? 0) - 140)).toBeLessThan(0.5);
    expect((byTeam[300].ccwm ?? -999)).toBeGreaterThan(byTeam[200].ccwm ?? 999);
    expect(byTeam[100].recentTrend).not.toBeNull();
  });

  it('handles 0-match events gracefully without NaN or Infinity', () => {
    const { byTeam, summary } = computeEventMatchAggregates([]);
    expect(Object.keys(byTeam)).toHaveLength(0);
    expect(summary.totalMatches).toBe(0);
    expect(summary.playedMatches).toBe(0);
    expect(summary.avgWinningScore).toBeNull();
    expect(summary.highScoreMatch).toBeNull();
  });

  it('overrides team stats in matches mode via applyScoutingStatsMode', () => {
    const snap = reconcileEventData({
      season: 2025,
      eventCode: 'SYNTH',
      ourTeamNumber: 100,
      payloads: [
        {
          vendor: 'ftcscout',
          fetchedAt: new Date().toISOString(),
          teams: [
            { teamNumber: 100, stats: { totalOpr: 12, eventRank: 1 } },
            { teamNumber: 200, stats: { totalOpr: 15, eventRank: 2 } },
            { teamNumber: 300, stats: { totalOpr: 10, eventRank: 3 } },
            { teamNumber: 400, stats: { totalOpr: 8, eventRank: 4 } },
          ],
          matches: makeSyntheticMatches().map((m) => ({
            matchKey: m.matchKey,
            label: m.label,
            tournamentLevel: m.tournamentLevel,
            matchNumber: m.matchNumber,
            series: m.series,
            played: m.played,
            red: m.red,
            blue: m.blue,
            scores: m.scores,
          })),
        },
      ],
    });

    const blended = applyScoutingStatsMode(snap.teams, 'blended');
    expect(blended.find((t) => t.teamNumber === 300)?.stats.totalOpr).toBe(10);

    const matchOnly = applyScoutingStatsMode(snap.teams, 'matches');
    const t300 = matchOnly.find((t) => t.teamNumber === 300);
    expect(t300?.stats.totalOpr).toBeGreaterThan(135);
    expect(t300?.stats.eventRank).toBe(3);
  });

  it('tracks per-team Ranking Points (W/T + Swarm + Pollinator 1/2) and upcoming opponent relations', () => {
    const matches = makeSyntheticMatches();
    const obs: Record<string, MatchScoutingObservation> = {
      'QUALIFICATION:1:1': {
        matchKey: 'QUALIFICATION:1:1',
        redHiveTips: 4, // triggers Pollinator 1 RP automatically
        blueHiveTips: 7, // triggers Pollinator 1 + 2 RP automatically
        redOwnedFlowers: 1,
        blueOwnedFlowers: 2,
        redBottomNectarBonus: 1,
        blueBottomNectarBonus: 1,
        redCellRemaining: 2,
        blueCellRemaining: 1,
        redGardenElements: 4,
        blueGardenElements: 5,
        redSwarmRp: true,
        blueSwarmRp: true,
        redPollinator1Rp: true,
        bluePollinator1Rp: true,
        redPollinator2Rp: false,
        bluePollinator2Rp: true,
        teamEntries: {},
        matchNotes: '',
        updatedAt: '2026-11-28T10:00:00Z',
      },
    };

    const rpMap = computeTeamRpTracking(matches, obs);
    // Team 300 won all 4 synthetic quals (8 W/T RP) + in Q-1 Blue earned Swarm + Poll1 + Poll2 (3 bonus RP) = 11 RP
    expect(rpMap[300].matchResultRp).toBe(8);
    expect(rpMap[300].swarmRp).toBe(1);
    expect(rpMap[300].pollinator1Rp).toBe(1);
    expect(rpMap[300].pollinator2Rp).toBe(1);
    expect(rpMap[300].totalRp).toBe(11);
    expect(rpMap[300].avgRp).toBe(2.75);
    expect(rpMap[300].avgHiveTips).toBe(7);

    // Upcoming F-1 has [300, 100] vs [400, 200] (not played)
    const relFor100 = computeUpcomingTeamRelations(matches, 100);
    expect(relFor100.partners[300]).toEqual(['F-1']);
    expect(relFor100.opponents[400]).toEqual(['F-1']);
    expect(relFor100.opponents[200]).toEqual(['F-1']);
    expect(relFor100.opponents[300]).toBeUndefined();
  });

  it('populates RP tracking automatically from FTCScout official bonusRp and hiveTips when unscouted manually', () => {
    const matches = makeSyntheticMatches();
    matches[0].scores = {
      ...matches[0].scores!,
      blueDetail: {
        season: 2026,
        hiveTips: 8,
        bonusRp: { swarm: true, pollinator1: true, pollinator2: true },
        categories: [],
      },
    };
    const rpMap = computeTeamRpTracking(matches);
    expect(rpMap[300].swarmRp).toBe(1);
    expect(rpMap[300].pollinator1Rp).toBe(1);
    expect(rpMap[300].pollinator2Rp).toBe(1);
    expect(rpMap[300].totalRp).toBe(11);
    expect(rpMap[300].avgHiveTips).toBe(8);
  });
});
