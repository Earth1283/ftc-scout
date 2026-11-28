import { describe, expect, it } from 'vitest';
import { dedupeCanonicalMatches, reconcileEventData } from '../reconciler';
import type { CanonicalMatch, VendorEventPayload } from '../types';

describe('reconcileEventData', () => {
  it('enforces FIRST > FTCScout > TOA precedence for match scores and flags conflicts', () => {
    const payloads: VendorEventPayload[] = [
      {
        vendor: 'ftcscout',
        fetchedAt: '2025-11-29T10:00:00Z',
        eventMeta: { name: 'NorCal Qualifier' },
        teams: [
          {
            teamNumber: 18422,
            name: 'Iron Foundry',
            stats: { totalOpr: 118, autoOpr: 28, teleopOpr: 78, endgameOpr: 12 },
          },
          {
            teamNumber: 15151,
            name: 'Gearhounds',
            stats: { totalOpr: 122, autoOpr: 30, teleopOpr: 66, endgameOpr: 26 },
          },
        ],
        matches: [
          {
            matchKey: 'QUALIFICATION:1:1',
            tournamentLevel: 'QUALIFICATION',
            matchNumber: 1,
            series: 1,
            played: true,
            red: [18422, 15151],
            blue: [11115, 16890],
            scores: { redTotal: 150, blueTotal: 140, redAuto: 40, blueAuto: 35 },
          },
        ],
      },
      {
        vendor: 'first',
        fetchedAt: '2025-11-29T10:01:00Z',
        teams: [{ teamNumber: 18422, stats: { eventRank: 4 } }],
        matches: [
          {
            matchKey: 'QUALIFICATION:1:1',
            tournamentLevel: 'QUALIFICATION',
            matchNumber: 1,
            series: 1,
            played: true,
            red: [18422, 15151],
            blue: [11115, 16890],
            scores: { redTotal: 160, blueTotal: 140 },
          },
        ],
      },
      {
        vendor: 'toa',
        fetchedAt: '2025-11-29T10:02:00Z',
        teams: [
          {
            teamNumber: 15151,
            stats: { totalOpr: 90 }, // >15% & >10pt divergence vs FTCScout 122
          },
          {
            teamNumber: 99999, // only present in TOA — union roster keeps it
            name: 'TOA Only Team',
          },
        ],
        matches: [],
      },
    ];

    const snap = reconcileEventData({
      season: 2025,
      eventCode: 'usca-test',
      ourTeamNumber: 18422,
      payloads,
    });

    expect(snap.eventCode).toBe('USCA-TEST');
    // Union roster includes 18422, 15151, 11115, 16890, 99999
    expect(snap.teams.map((t) => t.teamNumber)).toEqual([
      11115, 15151, 16890, 18422, 99999,
    ]);

    // FIRST score wins (160) while keeping FTCScout auto breakdown (40)
    const m1 = snap.matches[0];
    expect(m1.scores?.redTotal).toBe(160);
    expect(m1.scores?.redAuto).toBe(40);
    expect(m1.conflicts).toHaveLength(1);

    // FTCScout OPR wins (122) and flags divergence against TOA (90)
    const t15151 = snap.teams.find((t) => t.teamNumber === 15151)!;
    expect(t15151.stats.totalOpr).toBe(122);
    expect(t15151.conflicts).toHaveLength(1);
    expect(t15151.conflicts[0].values).toEqual({ ftcscout: 122, toa: 90 });
  });

  it('preserves existing pitNotes, picklistStatus, and aiBriefs during live refreshes', () => {
    const initial = reconcileEventData({
      season: 2025,
      eventCode: 'USCA-DEMO',
      ourTeamNumber: 18422,
      payloads: [
        {
          vendor: 'ftcscout',
          fetchedAt: '2025-11-29T09:00:00Z',
          teams: [{ teamNumber: 19901, name: 'Vector Works' }],
          matches: [],
        },
      ],
    });

    initial.teams[1].pitNotes = {
      text: 'Fast level-3 climb',
      drivetrain: 'mecanum',
      autoCapable: true,
      endgameCapable: true,
      tags: ['Endgame Carry'],
      updatedAt: '2025-11-29T09:30:00Z',
    };
    initial.teams[1].picklistStatus = 'shortlisted';
    initial.teams[1].picklistManualBoost = 2;
    initial.aiBriefs['picklist:main'] = {
      id: 'picklist:main',
      kind: 'picklist',
      targetKey: 'main',
      vendor: 'anthropic',
      model: 'claude-3-5-haiku-latest',
      content: 'Pick #19901',
      createdAt: '2025-11-29T09:35:00Z',
    };

    const refreshed = reconcileEventData({
      season: 2025,
      eventCode: 'USCA-DEMO',
      ourTeamNumber: 18422,
      existingSnapshot: initial,
      payloads: [
        {
          vendor: 'first',
          fetchedAt: '2025-11-29T11:00:00Z',
          teams: [{ teamNumber: 19901, stats: { eventRank: 2 } }],
          matches: [],
        },
      ],
    });

    const t19901 = refreshed.teams.find((t) => t.teamNumber === 19901)!;
    expect(t19901.pitNotes.text).toBe('Fast level-3 climb');
    expect(t19901.picklistStatus).toBe('shortlisted');
    expect(t19901.picklistManualBoost).toBe(2);
    expect(t19901.stats.eventRank).toBe(2);
    expect(refreshed.aiBriefs['picklist:main']?.content).toBe('Pick #19901');
  });

  it('merges QUALIFICATION matches with series=0 (Q-n) and series=1 (Quals n) into a single Q-n match', () => {
    const snap = reconcileEventData({
      season: 2025,
      eventCode: 'USCA-DEDUPE',
      ourTeamNumber: 18422,
      payloads: [
        {
          vendor: 'ftcscout',
          fetchedAt: '2025-11-29T10:00:00Z',
          teams: [],
          matches: [
            {
              matchKey: 'QUALIFICATION:0:3',
              tournamentLevel: 'QUALIFICATION',
              matchNumber: 3,
              series: 0,
              played: true,
              red: [18422, 11115],
              blue: [16405, 19901],
              scores: { redTotal: 180, blueTotal: 170 },
            },
          ],
        },
        {
          vendor: 'toa',
          fetchedAt: '2025-11-29T10:01:00Z',
          teams: [],
          matches: [
            {
              matchKey: 'QUALIFICATION:1:3',
              label: 'Quals 3',
              tournamentLevel: 'QUALIFICATION',
              matchNumber: 3,
              series: 1,
              played: true,
              red: [18422, 11115],
              blue: [16405, 19901],
              scores: { redTotal: 180, blueTotal: 170, redAuto: 45, blueAuto: 40 },
            },
          ],
        },
      ],
    });

    expect(snap.matches).toHaveLength(1);
    expect(snap.matches[0].matchKey).toBe('QUALIFICATION:1:3');
    expect(snap.matches[0].label).toBe('Q-3');
    expect(snap.matches[0].series).toBe(1);
    expect(snap.matches[0].scores?.redAuto).toBe(45);
    expect(snap.matches[0].sources).toEqual(['ftcscout', 'toa']);

    // Also verify cached snapshot deduplication collapses legacy duplicates
    const legacyDupes: CanonicalMatch[] = [
      {
        matchKey: 'QUALIFICATION:0:4',
        label: 'Q-4',
        tournamentLevel: 'QUALIFICATION',
        matchNumber: 4,
        series: 0,
        played: true,
        red: [18422, 14320],
        blue: [12808, 15151],
        scores: { redTotal: 140, blueTotal: 130 },
        sources: ['ftcscout'],
        conflicts: [],
      },
      {
        matchKey: 'QUALIFICATION:1:4',
        label: 'Quals 4',
        tournamentLevel: 'QUALIFICATION',
        matchNumber: 4,
        series: 1,
        played: true,
        red: [18422, 14320],
        blue: [12808, 15151],
        scores: { redTotal: 140, blueTotal: 130, redAuto: 32, blueAuto: 28 },
        sources: ['toa'],
        conflicts: [],
      },
    ];
    const collapsed = dedupeCanonicalMatches(legacyDupes);
    expect(collapsed).toHaveLength(1);
    expect(collapsed[0].label).toBe('Q-4');
    expect(collapsed[0].scores?.redAuto).toBe(32);
    expect(collapsed[0].sources).toEqual(['ftcscout', 'toa']);
  });

  it('prefers official FIRST event standings, scores, and lineups on live events', () => {
    const liveSnap = reconcileEventData({
      season: 2025,
      eventCode: 'USCA-LIVE',
      ourTeamNumber: 18422,
      payloads: [
        {
          vendor: 'ftcscout',
          fetchedAt: '2025-11-29T11:00:00Z',
          eventMeta: {
            name: 'Unofficial Event Title',
            ongoing: true,
          },
          teams: [
            {
              teamNumber: 18422,
              name: 'Iron Foundry',
              stats: { eventRank: 9, wins: 2, losses: 1, ties: 0, totalOpr: 120 },
            },
          ],
          matches: [
            {
              matchKey: 'QUALIFICATION:1:1',
              tournamentLevel: 'QUALIFICATION',
              matchNumber: 1,
              series: 1,
              played: true,
              red: [18422, 11115],
              blue: [16405, 19901],
              scores: { redTotal: 150, blueTotal: 140 },
            },
            {
              matchKey: 'QUALIFICATION:1:2',
              tournamentLevel: 'QUALIFICATION',
              matchNumber: 2,
              series: 1,
              played: false,
              red: [18422, 19901],
              blue: [11115, 16405],
            },
          ],
        },
        {
          vendor: 'first',
          fetchedAt: '2025-11-29T11:01:00Z',
          eventMeta: {
            name: 'Official NorCal Regional Championship',
            ongoing: true,
          },
          teams: [
            {
              teamNumber: 18422,
              stats: { eventRank: 2, wins: 5, losses: 0, ties: 0, matchesPlayed: 5 },
            },
          ],
          matches: [
            {
              matchKey: 'QUALIFICATION:1:1',
              tournamentLevel: 'QUALIFICATION',
              matchNumber: 1,
              series: 1,
              played: true,
              red: [18422, 14320],
              blue: [16405, 19901],
              scores: { redTotal: 165, blueTotal: 140 },
            },
          ],
        },
      ],
    });

    expect(liveSnap.eventMeta.ongoing).toBe(true);
    expect(liveSnap.eventMeta.liveAuthority).toBe('first');
    expect(liveSnap.eventMeta.name).toBe('Official NorCal Regional Championship');

    const t18422 = liveSnap.teams.find((t) => t.teamNumber === 18422)!;
    expect(t18422.stats.eventRank).toBe(2);
    expect(t18422.stats.wins).toBe(5);
    expect(t18422.stats.losses).toBe(0);
    expect(t18422.stats.matchesPlayed).toBe(5);
    expect(t18422.stats.winRate).toBe(1);

    const q1 = liveSnap.matches.find((m) => m.label === 'Q-1')!;
    expect(q1.red).toEqual([18422, 14320]);
    expect(q1.scores?.redTotal).toBe(165);

    // Without FIRST payload, a live event falls back cleanly to blended authority
    const noFirstLive = reconcileEventData({
      season: 2025,
      eventCode: 'USCA-NOFIRST',
      ourTeamNumber: 18422,
      payloads: [
        {
          vendor: 'ftcscout',
          fetchedAt: '2025-11-29T11:00:00Z',
          eventMeta: { ongoing: true },
          teams: [{ teamNumber: 18422, stats: { eventRank: 4 } }],
          matches: [],
        },
      ],
    });
    expect(noFirstLive.eventMeta.ongoing).toBe(true);
    expect(noFirstLive.eventMeta.liveAuthority).toBe('blended');
  });

  it('preserves FTCScout detailed leave/park breakdown when FIRST official totals take precedence', () => {
    const snap = reconcileEventData({
      season: 2025,
      eventCode: 'USCA-DETAIL',
      ourTeamNumber: 18422,
      payloads: [
        {
          vendor: 'first',
          fetchedAt: '2025-11-29T11:01:00Z',
          teams: [],
          matches: [
            {
              matchKey: 'QUALIFICATION:1:1',
              tournamentLevel: 'QUALIFICATION',
              matchNumber: 1,
              series: 1,
              played: true,
              red: [18422, 11115],
              blue: [16405, 19901],
              scores: { redTotal: 150, blueTotal: 140, redAuto: 35, blueAuto: 30 },
            },
          ],
        },
        {
          vendor: 'ftcscout',
          fetchedAt: '2025-11-29T11:02:00Z',
          teams: [],
          matches: [
            {
              matchKey: 'QUALIFICATION:1:1',
              tournamentLevel: 'QUALIFICATION',
              matchNumber: 1,
              series: 1,
              played: true,
              red: [18422, 11115],
              blue: [16405, 19901],
              scores: {
                redTotal: 150,
                blueTotal: 140,
                redDetail: {
                  season: 2025,
                  autoLeavePoints: 6,
                  autoLeave1: 3,
                  autoLeave2: 3,
                  dcParkPoints: 15,
                  dcPark1: 5,
                  dcPark2: 10,
                  categories: [{ phase: 'auto', label: 'Auto Leave', points: 6 }],
                },
              },
            },
          ],
        },
      ],
    });

    const m = snap.matches[0];
    expect(m.scores?.redTotal).toBe(150);
    expect(m.scores?.redDetail?.autoLeavePoints).toBe(6);
    expect(m.scores?.redDetail?.dcParkPoints).toBe(15);
  });
});
