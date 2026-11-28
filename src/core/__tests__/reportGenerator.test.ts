import { describe, expect, it } from 'vitest';
import {
  computeFieldAnalytics,
  computeMatchProjections,
  computePicklist,
  PICKLIST_PRESETS,
} from '../analytics';
import { computeEventMatchAggregates } from '../matchOpr';
import {
  buildScoutingReportData,
  generateMarkdownReport,
} from '../reportGenerator';
import { createDemoSnapshot } from '../../storage/demoData';

describe('comprehensive scouting report generator', () => {
  it('builds full tournament report data and markdown export from snapshot', () => {
    const snapshot = createDemoSnapshot();
    const { summary: matchSummary } = computeEventMatchAggregates(snapshot.matches);
    const benchmarks = computeFieldAnalytics(
      snapshot.teams,
      snapshot.ourTeamNumber,
    );
    const projections = computeMatchProjections(
      snapshot.matches,
      snapshot.teams,
      snapshot.ourTeamNumber,
    );
    const picklist = computePicklist(
      snapshot.teams,
      snapshot.ourTeamNumber,
      PICKLIST_PRESETS.balanced.weights,
      benchmarks,
    );

    const report = buildScoutingReportData({
      snapshot,
      benchmarks,
      projections,
      picklist,
      matchSummary,
      statsMode: 'blended',
    });

    expect(report.topContenders).toHaveLength(10);
    expect(report.allianceShortlist).toHaveLength(8);
    expect(report.ourSchedule.length).toBeGreaterThan(0);
    expect(report.keyTakeaways.length).toBeGreaterThanOrEqual(4);
    expect(report.pitActionList.length).toBeGreaterThan(0);
    expect(report.vendorConflicts.teamConflicts.length).toBeGreaterThan(0);
    expect(report.vendorConflicts.matchConflicts.length).toBeGreaterThan(0);

    const md = generateMarkdownReport(report, 'Focus on Endgame partners.');
    expect(md).toContain('# Comprehensive Scouting Report');
    expect(md).toContain('## AI Executive Briefing');
    expect(md).toContain('## Executive Takeaways');
    expect(md).toContain('## Event Match Telemetry');
    expect(md).toContain('## Top 10 Field Contenders');
    expect(md).toContain('## Alliance Selection Shortlist (Top 8)');
    expect(md).toContain('## Our Match Schedule (#18422)');
    expect(md).toContain('## Pit Scouting Action List');
    expect(md).toContain('## Cross-Vendor Conflicts');
    expect(md).toContain('#11115');
    expect(md).toContain('#15151');
    expect(md).not.toContain('## All-Team Scoring Details');

    const detailedMd = generateMarkdownReport(report, 'Focus on Endgame partners.', {
      includeTeamScoring: true,
    });
    const scoringSection = detailedMd.split('## All-Team Scoring Details\n')[1];
    expect(detailedMd).toContain(md);
    expect(Array.from(scoringSection.matchAll(/^\| #(\d+) /gm), ([, number]) => Number(number)))
      .toEqual(snapshot.teams.map((team) => team.teamNumber).sort((a, b) => a - b));
    expect(scoringSection).toContain('| #11115 Gluten Free | 170.0 | 42.0 | 92.0 | 36.0 |');
    expect(scoringSection).toContain('| #25884 Caldera Bots | — | — | — | — | — | — | — | — | — / — |');
  });
});
