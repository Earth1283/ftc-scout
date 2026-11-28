import { describe, expect, it } from 'vitest';
import {
  computeFieldAnalytics,
  computeMatchProjections,
  computePicklist,
  PICKLIST_PRESETS,
} from '../analytics';
import { reconcileEventData } from '../reconciler';

describe('analytics engine', () => {
  it('flags 0-match rookie teams for high-priority pit scouting and boosts Endgame complementarity partners', () => {
    const snapshot = reconcileEventData({
      season: 2025,
      eventCode: 'USCA-ANALYTIC',
      ourTeamNumber: 18422,
      payloads: [
        {
          vendor: 'ftcscout',
          fetchedAt: '2025-11-29T10:00:00Z',
          teams: [
            // Our team: strong TeleOp (80), weak Endgame (5)
            {
              teamNumber: 18422,
              name: 'Iron Foundry',
              stats: { totalOpr: 115, autoOpr: 30, teleopOpr: 80, endgameOpr: 5 },
              priorEvents: [{ eventCode: 'LM1', eventName: 'Meet 1', source: 'ftcscout' }],
            },
            // Partner A: same total OPR (115) but Endgame specialist (40 Endgame)
            {
              teamNumber: 19901,
              name: 'Endgame Carry',
              stats: { totalOpr: 115, autoOpr: 25, teleopOpr: 50, endgameOpr: 40 },
              priorEvents: [{ eventCode: 'LM1', eventName: 'Meet 1', source: 'ftcscout' }],
            },
            // Partner B: same total OPR (115) but weak Endgame (5) like us
            {
              teamNumber: 20002,
              name: 'Duplicate Profile',
              stats: { totalOpr: 115, autoOpr: 30, teleopOpr: 80, endgameOpr: 5 },
              priorEvents: [{ eventCode: 'LM1', eventName: 'Meet 1', source: 'ftcscout' }],
            },
            // Unscouted rookie
            {
              teamNumber: 25410,
              name: 'Mystery Rookie',
              stats: {},
              priorEvents: [],
            },
          ],
          matches: [
            {
              matchKey: 'QUALIFICATION:1:1',
              tournamentLevel: 'QUALIFICATION',
              matchNumber: 1,
              series: 1,
              played: false,
              red: [18422, 19901],
              blue: [20002, 25410],
            },
          ],
        },
      ],
    });

    const field = computeFieldAnalytics(snapshot.teams, 18422);
    expect(field.byTeam[25410].pitPriority).toBe('high');
    expect(field.byTeam[25410].pitReasons[0]).toContain('0 prior season matches');

    const picklist = computePicklist(
      snapshot.teams,
      18422,
      PICKLIST_PRESETS['pure-complementarity'].weights,
      field,
    );

    expect(picklist[0].team.teamNumber).toBe(19901);
    expect(picklist[0].complementarityScore).toBeGreaterThan(
      picklist[1].complementarityScore,
    );
    expect(picklist[0].fitHighlights).toContain('Covers our Endgame gap');

    const projections = computeMatchProjections(
      snapshot.matches,
      snapshot.teams,
      18422,
    );
    expect(projections[0].ourAlliance).toBe('red');
    expect(projections[0].ourPartner).toBe(19901);
    expect(projections[0].redWinProb).toBeGreaterThan(0.8);
    expect(projections[0].tacticalTags).toContain('Unknown opponent #25410');
  });
});
