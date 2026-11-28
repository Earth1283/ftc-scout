import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultVault } from '../../storage/vault';
import {
  extractFtcScoutAllianceDetail,
  fetchFtcScoutEventBundle,
} from '../data/ftcscout';

describe('FTCScout detailed match score extraction', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('extracts 2025 DECODE autoLeave, dcBase, artifacts, penalties, and official bonus RPs', () => {
    const detail = extractFtcScoutAllianceDetail(
      {
        season: 2025,
        autoLeavePoints: 6,
        autoLeave1: 3,
        autoLeave2: 3,
        autoArtifactPoints: 18,
        autoArtifactClassifiedPoints: 18,
        autoArtifactOverflowPoints: 0,
        autoPatternPoints: 4,
        dcBasePoints: 15,
        dcBase1: 5,
        dcBase2: 10,
        dcBaseBonus: 0,
        dcArtifactPoints: 72,
        dcArtifactClassifiedPoints: 72,
        dcArtifactOverflowPoints: 0,
        dcPatternPoints: 4,
        dcDepotPoints: 0,
        movementRp: true,
        goalRp: false,
        patternRp: true,
        minorsCommitted: 2,
        majorsCommitted: 0,
        penaltyPointsCommitted: 10,
        totalPointsNp: 119,
        totalPoints: 129,
      },
      2025,
    );

    expect(detail).toBeDefined();
    expect(detail?.autoLeavePoints).toBe(6);
    expect(detail?.autoLeave1).toBe(3);
    expect(detail?.autoLeave2).toBe(3);
    expect(detail?.dcParkPoints).toBe(15);
    expect(detail?.dcPark1).toBe(5);
    expect(detail?.dcPark2).toBe(10);
    expect(detail?.bonusRp).toEqual({
      movement: true,
      goal: false,
      pattern: true,
    });
    expect(detail?.totalPointsNp).toBe(119);
    expect(detail?.categories.some((c) => c.label === 'Auto Leave' && c.points === 6)).toBe(true);
    expect(detail?.categories.some((c) => c.label === 'Endgame Base / Park' && c.points === 15)).toBe(true);
  });

  it('extracts 2024 INTO THE DEEP sample/specimen/ascent breakdowns', () => {
    const detail = extractFtcScoutAllianceDetail(
      {
        season: 2024,
        autoPark1: 'ObservationZone',
        autoPark2: 'Ascent1',
        autoParkPoints: 6,
        autoSamplePoints: 24,
        autoSampleNet: 0,
        autoSampleLow: 0,
        autoSampleHigh: 3,
        dcPark1: 'Ascent1',
        dcPark2: 'ObservationZone',
        dcParkPoints: 6,
        totalPointsNp: 136,
      },
      2024,
    );

    expect(detail?.autoParkPoints).toBe(6);
    expect(detail?.autoPark1).toBe('ObservationZone');
    expect(detail?.dcPark1).toBe('Ascent1');
    expect(detail?.dcParkPoints).toBe(6);
    expect(detail?.categories.some((c) => c.label === 'Endgame Park / Ascent' && c.points === 6)).toBe(true);
  });

  it('extracts 2026 BIOBUZZ leave, park, hive tips, flowers, garden, and Swarm/Pollinator RPs', () => {
    const detail = extractFtcScoutAllianceDetail(
      {
        season: 2026,
        autoLeave1: true,
        autoLeave2: false,
        autoLeavePoints: 3,
        autoParkPoints1: 5,
        autoParkPoints2: 0,
        autoParkPoints: 5,
        autoHiveTips: 2,
        autoHivePoints: 40,
        dcHiveTips: 3,
        dcHivePoints: 60,
        dcFlowerPoints: 18,
        dcGardenPollenNectar: 7,
        dcGardenPoints: 7,
        dcParkPoints1: 5,
        dcParkPoints2: 5,
        dcParkPoints: 10,
        tips: 5,
        swarmRp: true,
        pollinator1Rp: true,
        pollinator2Rp: false,
        totalPointsNp: 143,
      },
      2026,
    );

    expect(detail?.autoLeavePoints).toBe(3);
    expect(detail?.autoParkPoints).toBe(5);
    expect(detail?.dcParkPoints).toBe(10);
    expect(detail?.hiveTips).toBe(5);
    expect(detail?.bonusRp).toEqual({
      swarm: true,
      pollinator1: true,
      pollinator2: false,
    });
  });

  it('joins REST matches by id even when matchNum is omitted, preserves robot station order, and splits teleop vs endgame', async () => {
    const cfg = createDefaultVault().vendors.ftcscout;

    globalThis.fetch = vi.fn(async (url) => {
      const target = String(url);
      if (target.includes('/graphql')) {
        return new Response(
          JSON.stringify({
            data: {
              eventByCode: {
                code: 'AECMP',
                name: 'UAE Regional',
                teams: [{ teamNumber: 34238 }, { teamNumber: 34239 }],
                matches: [
                  {
                    id: 1,
                    matchNum: 1,
                    series: 0,
                    tournamentLevel: 'Quals',
                    hasBeenPlayed: true,
                    teams: [
                      { teamNumber: 34239, alliance: 'Red', station: 'Two' },
                      { teamNumber: 34238, alliance: 'Red', station: 'One' },
                      { teamNumber: 28831, alliance: 'Blue', station: 'Two' },
                      { teamNumber: 23400, alliance: 'Blue', station: 'One' },
                    ],
                  },
                ],
              },
            },
          }),
          { status: 200 },
        );
      }
      if (target.includes('/matches')) {
        return new Response(
          JSON.stringify([
            {
              id: 1,
              tournamentLevel: 'Quals',
              series: 0,
              hasBeenPlayed: true,
              scores: {
                red: {
                  season: 2025,
                  autoLeavePoints: 3,
                  autoLeave1: 0,
                  autoLeave2: 3,
                  dcBasePoints: 15,
                  dcBase1: 5,
                  dcBase2: 10,
                  autoPoints: 11,
                  dcPoints: 91,
                  penaltyPointsCommitted: 10,
                  totalPointsNp: 102,
                  totalPoints: 117,
                  movementRp: false,
                  goalRp: false,
                  patternRp: false,
                },
                blue: {
                  season: 2025,
                  autoLeavePoints: 6,
                  autoLeave1: 3,
                  autoLeave2: 3,
                  dcBasePoints: 10,
                  dcBase1: 5,
                  dcBase2: 5,
                  autoPoints: 28,
                  dcPoints: 189,
                  penaltyPointsCommitted: 15,
                  totalPointsNp: 217,
                  totalPoints: 227,
                  movementRp: false,
                  goalRp: true,
                  patternRp: false,
                },
              },
              teams: [],
            },
          ]),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }) as typeof fetch;

    const payload = await fetchFtcScoutEventBundle(2025, 'AECMP', cfg);
    expect(payload.matches).toHaveLength(1);
    const m = payload.matches[0];

    // Station One precedes Station Two
    expect(m.red).toEqual([34238, 34239]);
    expect(m.blue).toEqual([23400, 28831]);

    // Scores joined by REST `id` despite missing `matchNum`
    expect(m.scores?.redTotal).toBe(117);
    expect(m.scores?.redAuto).toBe(11);
    expect(m.scores?.redEndgame).toBe(15);
    expect(m.scores?.redTeleop).toBe(76); // 91 - 15
    expect(m.scores?.redDetail?.autoLeavePoints).toBe(3);
    expect(m.scores?.redDetail?.autoLeave2).toBe(3);
    expect(m.scores?.blueDetail?.bonusRp?.goal).toBe(true);
  });
});
