import {
  effectiveTotalOpr,
  type FieldBenchmarks,
  type MatchProjection,
  type PicklistEntry,
  type TeamAnalytics,
} from './analytics';
import { capitalizeLabel, formatAllianceLabel } from '../utils/formatters';
import type {
  CanonicalMatch,
  CanonicalTeam,
  ConflictWarning,
  EventMatchSummary,
  ScoutingStatsMode,
  ScoutSnapshot,
} from './types';

export interface ScoutingReportData {
  generatedAt: string;
  statsMode: ScoutingStatsMode;
  snapshot: ScoutSnapshot;
  benchmarks: FieldBenchmarks;
  matchSummary: EventMatchSummary;
  ourTeam: CanonicalTeam | undefined;
  ourAnalytics: TeamAnalytics | undefined;
  ourWeakestPhase: { phase: 'Auto' | 'TeleOp' | 'Endgame'; percentile: number } | null;
  ourStrongestPhase: { phase: 'Auto' | 'TeleOp' | 'Endgame'; percentile: number } | null;
  topContenders: CanonicalTeam[];
  allianceShortlist: PicklistEntry[];
  ourSchedule: MatchProjection[];
  pitActionList: Array<{ team: CanonicalTeam; analytics: TeamAnalytics }>;
  vendorConflicts: {
    teamConflicts: Array<{ team: CanonicalTeam; conflicts: ConflictWarning[] }>;
    matchConflicts: Array<{ match: CanonicalMatch; conflicts: ConflictWarning[] }>;
  };
  keyTakeaways: string[];
}

function fmtNum(val: number | null | undefined, digits = 1): string {
  return typeof val === 'number' && Number.isFinite(val) ? val.toFixed(digits) : '—';
}

export const TEAM_SCORING_HEADING = 'All-Team Scoring Details';

export const TEAM_SCORING_COLUMNS = [
  'Total OPR',
  'Auto OPR',
  'TeleOp OPR',
  'Endgame OPR',
  'Event OPR',
  'DPR',
  'CCWM',
  'Avg RP',
  'Avg / High Alliance Score',
];

export function buildTeamScoringRows(teams: CanonicalTeam[]) {
  return [...teams].sort((a, b) => a.teamNumber - b.teamNumber).map((team) => {
    const { stats, matchAggregates, rpSummary } = team;
    return {
      teamNumber: team.teamNumber,
      teamName: team.name,
      scores: [
        fmtNum(stats.totalOpr),
        fmtNum(stats.autoOpr),
        fmtNum(stats.teleopOpr),
        fmtNum(stats.endgameOpr),
        fmtNum(matchAggregates?.opr),
        fmtNum(matchAggregates?.dpr),
        fmtNum(matchAggregates?.ccwm),
        fmtNum(rpSummary?.officialRankingScore ?? stats.officialRankingScore ?? rpSummary?.avgRp, 2),
        `${fmtNum(matchAggregates?.avgScore ?? stats.avgScore)} / ${fmtNum(matchAggregates?.maxScore, 0)}`,
      ],
    };
  });
}

export function buildScoutingReportData(params: {
  snapshot: ScoutSnapshot;
  benchmarks: FieldBenchmarks;
  projections: MatchProjection[];
  picklist: PicklistEntry[];
  matchSummary: EventMatchSummary;
  statsMode: ScoutingStatsMode;
}): ScoutingReportData {
  const {
    snapshot,
    benchmarks,
    projections,
    picklist,
    matchSummary,
    statsMode,
  } = params;

  const ourTeam = snapshot.teams.find(
    (t) => t.teamNumber === snapshot.ourTeamNumber,
  );
  const ourAnalytics = ourTeam ? benchmarks.byTeam[ourTeam.teamNumber] : undefined;

  let ourWeakestPhase: ScoutingReportData['ourWeakestPhase'] = null;
  let ourStrongestPhase: ScoutingReportData['ourStrongestPhase'] = null;
  if (ourAnalytics) {
    const phases: Array<{ phase: 'Auto' | 'TeleOp' | 'Endgame'; percentile: number }> = [
      { phase: 'Auto', percentile: ourAnalytics.autoPercentile },
      { phase: 'TeleOp', percentile: ourAnalytics.teleopPercentile },
      { phase: 'Endgame', percentile: ourAnalytics.endgamePercentile },
    ];
    phases.sort((a, b) => a.percentile - b.percentile);
    ourWeakestPhase = phases[0];
    ourStrongestPhase = phases[phases.length - 1];
  }

  const topContenders = [...snapshot.teams]
    .sort((a, b) => effectiveTotalOpr(b) - effectiveTotalOpr(a))
    .slice(0, 10);

  const allianceShortlist = picklist
    .filter(
      (e) =>
        e.team.picklistStatus !== 'dnp' && e.team.picklistStatus !== 'picked',
    )
    .slice(0, 8);

  const ourSchedule = projections.filter((p) => p.ourAlliance !== null);

  const pitActionList = snapshot.teams
    .map((team) => ({ team, analytics: benchmarks.byTeam[team.teamNumber] }))
    .filter(
      (item): item is { team: CanonicalTeam; analytics: TeamAnalytics } =>
        Boolean(item.analytics) &&
        (item.analytics.pitPriority === 'high' ||
          item.analytics.pitPriority === 'medium'),
    )
    .sort((a, b) => {
      const pa = a.analytics.pitPriority === 'high' ? 0 : 1;
      const pb = b.analytics.pitPriority === 'high' ? 0 : 1;
      if (pa !== pb) return pa - pb;
      return a.team.teamNumber - b.team.teamNumber;
    });

  const teamConflicts = snapshot.teams
    .filter((t) => t.conflicts.length > 0)
    .map((team) => ({ team, conflicts: team.conflicts }));
  const matchConflicts = snapshot.matches
    .filter((m) => m.conflicts.length > 0)
    .map((match) => ({ match, conflicts: match.conflicts }));

  const keyTakeaways: string[] = [];
  if (ourTeam && ourAnalytics) {
    const gapToTop4 = benchmarks.top4CutoffOpr - effectiveTotalOpr(ourTeam);
    keyTakeaways.push(
      `Team #${ourTeam.teamNumber} sits at ${effectiveTotalOpr(ourTeam).toFixed(1)} Total OPR (${ourAnalytics.totalPercentile}th pct, ${gapToTop4 <= 0 ? `${Math.abs(gapToTop4).toFixed(1)} pts above` : `${gapToTop4.toFixed(1)} pts shy of`} the Top-4 cutoff at ${benchmarks.top4CutoffOpr.toFixed(1)}).`,
    );
  }
  if (ourWeakestPhase && allianceShortlist[0]) {
    const topPick = allianceShortlist[0];
    keyTakeaways.push(
      `Priority draft need: ${ourWeakestPhase.phase} (${ourWeakestPhase.percentile}th pct). #1 complementary fit is #${topPick.team.teamNumber} (${topPick.team.name}) at Fit ${topPick.compositeScore} (${effectiveTotalOpr(topPick.team).toFixed(1)} OPR).`,
    );
  }
  if (matchSummary.playedMatches > 0) {
    const hs = matchSummary.highScoreMatch;
    keyTakeaways.push(
      `${matchSummary.playedMatches}/${matchSummary.totalMatches} matches played — avg winning alliance scores ${fmtNum(matchSummary.avgWinningScore)} pts${hs ? `; tournament high is ${hs.score} pts by ${formatAllianceLabel(hs.alliance)} (${hs.teams.map((n) => `#${n}`).join(' + ')}) in ${hs.label}` : ''}.`,
    );
  } else {
    keyTakeaways.push(
      `Pre-event baseline: ${snapshot.teams.length} teams loaded across ${snapshot.matches.length} scheduled matches; Live Match OPR unlocks as scores post.`,
    );
  }

  const upcomingOurs = ourSchedule.filter((p) => !p.match.played);
  if (upcomingOurs.length > 0) {
    const toughest = [...upcomingOurs].sort((a, b) => {
      const pa = a.ourAlliance === 'red' ? a.redWinProb : 1 - a.redWinProb;
      const pb = b.ourAlliance === 'red' ? b.redWinProb : 1 - b.redWinProb;
      return pa - pb;
    })[0];
    const prob =
      toughest.ourAlliance === 'red'
        ? toughest.redWinProb
        : 1 - toughest.redWinProb;
    keyTakeaways.push(
      `Toughest upcoming match for #${snapshot.ourTeamNumber}: ${toughest.match.label} (${Math.round(prob * 100)}% projected win prob with #${toughest.ourPartner ?? '?'} vs ${toughest.opponents.map((n) => `#${n}`).join(' & ')}).`,
    );
  }

  const highPitCount = pitActionList.filter(
    (p) => p.analytics.pitPriority === 'high',
  ).length;
  if (highPitCount > 0 || teamConflicts.length > 0 || matchConflicts.length > 0) {
    keyTakeaways.push(
      `Action items: ${highPitCount} high-priority unscouted team(s) to visit in pits and ${teamConflicts.length + matchConflicts.length} cross-vendor data conflict(s) flagged.`,
    );
  }

  return {
    generatedAt: new Date().toISOString(),
    statsMode,
    snapshot,
    benchmarks,
    matchSummary,
    ourTeam,
    ourAnalytics,
    ourWeakestPhase,
    ourStrongestPhase,
    topContenders,
    allianceShortlist,
    ourSchedule,
    pitActionList,
    vendorConflicts: { teamConflicts, matchConflicts },
    keyTakeaways,
  };
}

export function generateMarkdownReport(
  report: ScoutingReportData,
  aiExecutiveSummary?: string,
  { includeTeamScoring = false }: { includeTeamScoring?: boolean } = {},
): string {
  const {
    snapshot,
    benchmarks,
    matchSummary,
    ourTeam,
    ourAnalytics,
    topContenders,
    allianceShortlist,
    ourSchedule,
    pitActionList,
    vendorConflicts,
    keyTakeaways,
  } = report;

  const lines: string[] = [];
  lines.push(
    `# Comprehensive Scouting Report — ${snapshot.eventMeta.name} (${snapshot.season} ${snapshot.eventCode})`,
  );
  lines.push(
    `> Focus Team: **#${snapshot.ourTeamNumber}** | Stats Source: **${report.statsMode === 'matches' ? 'Event Matches Aggregated OPR' : 'Blended (Season + Event Matches)'}** | Generated: ${new Date(report.generatedAt).toLocaleString()}`,
  );
  lines.push('');

  if (aiExecutiveSummary) {
    lines.push('## AI Executive Briefing');
    lines.push(aiExecutiveSummary.trim());
    lines.push('');
  }

  lines.push('## Executive Takeaways');
  for (const item of keyTakeaways) {
    lines.push(`- ${item}`);
  }
  lines.push('');

  lines.push('## Event Match Telemetry');
  lines.push(
    `- **Match Progress:** ${matchSummary.playedMatches} / ${matchSummary.totalMatches} played (${matchSummary.qualCount} Qual, ${matchSummary.playoffCount} Playoff)`,
  );
  lines.push(
    `- **Scoring Pace:** Avg Winning ${fmtNum(matchSummary.avgWinningScore)} | Avg Auto ${fmtNum(matchSummary.avgAutoScore)} | Avg TeleOp ${fmtNum(matchSummary.avgTeleopScore)} | Avg Endgame ${fmtNum(matchSummary.avgEndgameScore)} | Avg Penalties/Match ${fmtNum(matchSummary.avgPenaltyPerMatch)}`,
  );
  lines.push(
    `- **Alliance Split:** Red ${matchSummary.redWins}W · Blue ${matchSummary.blueWins}W · ${matchSummary.ties} Ties`,
  );
  if (matchSummary.highScoreMatch) {
    const hs = matchSummary.highScoreMatch;
    lines.push(
      `- **High Score:** ${hs.score} pts by ${formatAllianceLabel(hs.alliance)} (${hs.teams.map((n) => `#${n}`).join(' + ')}) in ${hs.label}`,
    );
  }
  lines.push('');

  if (ourTeam && ourAnalytics) {
    lines.push(`## Our Robot Profile (#${ourTeam.teamNumber} ${ourTeam.name})`);
    lines.push(
      `- **Rank & Record:** Rank ${ourTeam.stats.eventRank ?? '—'} · ${ourTeam.stats.wins}-${ourTeam.stats.losses}-${ourTeam.stats.ties}`,
    );
    lines.push(
      `- **Total OPR:** ${effectiveTotalOpr(ourTeam).toFixed(1)} (${ourAnalytics.totalPercentile}th pct vs median ${benchmarks.medianTotalOpr.toFixed(1)}, Top-4 cutoff ${benchmarks.top4CutoffOpr.toFixed(1)})`,
    );
    lines.push(
      `- **Phase Splits:** Auto ${fmtNum(ourTeam.stats.autoOpr)} (${ourAnalytics.autoPercentile}th) | TeleOp ${fmtNum(ourTeam.stats.teleopOpr)} (${ourAnalytics.teleopPercentile}th) | Endgame ${fmtNum(ourTeam.stats.endgameOpr)} (${ourAnalytics.endgamePercentile}th)`,
    );
    if (ourTeam.matchAggregates && ourTeam.matchAggregates.matchesPlayed > 0) {
      const m = ourTeam.matchAggregates;
      lines.push(
        `- **Live Match Aggregates:** Event OPR ${fmtNum(m.opr)} | DPR ${fmtNum(m.dpr)} | CCWM ${fmtNum(m.ccwm)} | High ${m.maxScore ?? '—'} | Trend ${m.recentTrend !== null ? `${m.recentTrend >= 0 ? '+' : ''}${m.recentTrend}` : '—'}`,
      );
    }
    lines.push('');
  }

  lines.push('## Top 10 Field Contenders');
  lines.push('| # | Team | Rk | W-L-T | Avg RP | Eff OPR | Ev OPR | DPR | CCWM | Auto / Tele / End | High |');
  lines.push('|---:|---|---:|:---:|---:|---:|---:|---:|---:|:---:|---:|');
  topContenders.forEach((t, idx) => {
    const m = t.matchAggregates;
    const avgRp = t.rpSummary?.officialRankingScore ?? t.rpSummary?.avgRp ?? null;
    lines.push(
      `| ${idx + 1} | #${t.teamNumber} ${t.name} | ${t.stats.eventRank ?? '—'} | ${t.stats.wins}-${t.stats.losses}-${t.stats.ties} | ${avgRp !== null ? avgRp.toFixed(2) : '—'} | ${effectiveTotalOpr(t).toFixed(1)} | ${fmtNum(m?.opr)} | ${fmtNum(m?.dpr)} | ${fmtNum(m?.ccwm)} | ${fmtNum(t.stats.autoOpr)} / ${fmtNum(t.stats.teleopOpr)} / ${fmtNum(t.stats.endgameOpr)} | ${m?.maxScore ?? '—'} |`,
    );
  });
  lines.push('');

  lines.push('## Alliance Selection Shortlist (Top 8)');
  lines.push('| Rank | Team | Fit Score | Comp Fit | Tot OPR | Auto / Tele / End | Rationale |');
  lines.push('|---:|---|---:|---:|---:|:---:|---|');
  allianceShortlist.forEach((e) => {
    lines.push(
      `| ${e.rank} | #${e.team.teamNumber} ${e.team.name} | ${e.compositeScore} | ${e.complementarityScore} | ${effectiveTotalOpr(e.team).toFixed(1)} | ${fmtNum(e.team.stats.autoOpr)} / ${fmtNum(e.team.stats.teleopOpr)} / ${fmtNum(e.team.stats.endgameOpr)} | ${e.fitHighlights.join(', ') || 'General depth'} |`,
    );
  });
  lines.push('');

  if (ourSchedule.length > 0) {
    lines.push(`## Our Match Schedule (#${snapshot.ourTeamNumber})`);
    lines.push('| Match | Status | Side | Partner | Opponents | Score / Proj | Win Prob | Notes |');
    lines.push('|---|---|---|---|---|---|---:|---|');
    ourSchedule.forEach((p) => {
      const prob =
        p.ourAlliance === 'red' ? p.redWinProb : 1 - p.redWinProb;
      const scoreText =
        p.match.played && p.match.scores
          ? `Final ${p.match.scores.redTotal}-${p.match.scores.blueTotal}`
          : `Proj ${p.redProjected.total.toFixed(0)}-${p.blueProjected.total.toFixed(0)}`;
      lines.push(
        `| ${p.match.label} | ${p.match.played ? 'Played' : 'Upcoming'} | ${p.ourAlliance ? formatAllianceLabel(p.ourAlliance) : '—'} | #${p.ourPartner ?? '?'} | ${p.opponents.map((n) => `#${n}`).join(', ')} | ${scoreText} | ${Math.round(prob * 100)}% | ${p.tacticalTags.join('; ') || '—'} |`,
      );
    });
    lines.push('');
  }

  if (pitActionList.length > 0) {
    lines.push('## Pit Scouting Action List');
    pitActionList.slice(0, 12).forEach(({ team, analytics }) => {
      lines.push(
        `- **#${team.teamNumber} ${team.name}** [${capitalizeLabel(analytics.pitPriority)}]: ${analytics.pitReasons.join('; ')}`,
      );
    });
    lines.push('');
  }

  if (
    vendorConflicts.teamConflicts.length > 0 ||
    vendorConflicts.matchConflicts.length > 0
  ) {
    lines.push('## Cross-Vendor Conflicts');
    vendorConflicts.teamConflicts.forEach(({ team, conflicts }) => {
      lines.push(
        `- Team #${team.teamNumber} (${team.name}): ${conflicts.map((c) => c.message).join(' ')}`,
      );
    });
    vendorConflicts.matchConflicts.forEach(({ match, conflicts }) => {
      lines.push(
        `- Match ${match.label}: ${conflicts.map((c) => c.message).join(' ')}`,
      );
    });
    lines.push('');
  }

  if (includeTeamScoring) {
    lines.push(`## ${TEAM_SCORING_HEADING}`);
    lines.push('');
    const rows = buildTeamScoringRows(snapshot.teams);
    if (rows.length === 0) {
      lines.push('No teams are available in this snapshot.');
    } else {
      lines.push(`| Team | ${TEAM_SCORING_COLUMNS.join(' | ')} |`);
      lines.push(`|---|${TEAM_SCORING_COLUMNS.map(() => '---:').join('|')}|`);
      for (const { teamNumber, teamName, scores } of rows) {
        const name = teamName.replace(/[\\|]/g, '\\$&').replace(/\s+/g, ' ').trim();
        lines.push(`| #${teamNumber} ${name} | ${scores.join(' | ')} |`);
      }
    }
    lines.push('');
  }

  return lines.join('\n');
}

export function buildReportAiBriefPrompt(report: ScoutingReportData): {
  system: string;
  user: string;
} {
  const md = generateMarkdownReport(report);
  return {
    system:
      'You are an FTC head strategy coach writing a crisp tournament executive briefing for drive team and alliance selection. Cite teams with a leading # (e.g. #19901). Keep under 220 words in 4 sharp bullets.',
    user: `Summarize actionable tournament strategy from this scouting report:\n\n${md.slice(0, 5500)}`,
  };
}
