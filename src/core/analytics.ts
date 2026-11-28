import type {
  CanonicalMatch,
  CanonicalTeam,
  PicklistPreset,
  PicklistWeights,
} from './types';

export interface TeamAnalytics {
  teamNumber: number;
  totalPercentile: number;
  autoPercentile: number;
  teleopPercentile: number;
  endgamePercentile: number;
  consistencyScore: number; // 0..100
  pitPriority: 'high' | 'medium' | 'low';
  pitReasons: string[];
}

export interface FieldBenchmarks {
  teamCount: number;
  medianTotalOpr: number;
  medianAutoOpr: number;
  medianTeleopOpr: number;
  medianEndgameOpr: number;
  top4CutoffOpr: number;
  byTeam: Record<number, TeamAnalytics>;
}

export interface PicklistEntry {
  team: CanonicalTeam;
  analytics: TeamAnalytics;
  compositeScore: number; // 0..100
  complementarityScore: number; // 0..100
  fitHighlights: string[];
  rank: number;
}

export interface MatchProjection {
  match: CanonicalMatch;
  ourAlliance: 'red' | 'blue' | null;
  ourPartner: number | null;
  opponents: number[];
  redProjected: { total: number; auto: number; teleop: number; endgame: number };
  blueProjected: { total: number; auto: number; teleop: number; endgame: number };
  redWinProb: number; // 0..1
  tacticalTags: string[];
}

export const PICKLIST_PRESETS: Record<
  PicklistPreset,
  { label: string; description: string; weights: PicklistWeights }
> = {
  balanced: {
    label: 'Balanced Fit',
    description: 'Equal weight on scoring output, phase balance, and complementarity.',
    weights: {
      total: 30,
      auto: 18,
      teleop: 18,
      endgame: 14,
      consistency: 10,
      complementarity: 25,
    },
  },
  'carry-endgame': {
    label: 'Carry Endgame',
    description: 'Prioritizes reliable Endgame scorers and gap-filling complementarity.',
    weights: {
      total: 20,
      auto: 12,
      teleop: 12,
      endgame: 35,
      consistency: 15,
      complementarity: 25,
    },
  },
  'auto-specialist': {
    label: 'Auto Specialist',
    description: 'Maximizes autonomous points + reliable partner fit.',
    weights: {
      total: 20,
      auto: 40,
      teleop: 15,
      endgame: 10,
      consistency: 10,
      complementarity: 20,
    },
  },
  'pure-complementarity': {
    label: 'Pure Complementarity',
    description: 'Targets partners strongest where our robot trails the event median.',
    weights: {
      total: 15,
      auto: 10,
      teleop: 10,
      endgame: 10,
      consistency: 15,
      complementarity: 50,
    },
  },
};

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

function percentile(value: number | null, sortedAll: number[]): number {
  if (value === null || sortedAll.length === 0) return 0;
  if (sortedAll.length === 1) return 100;
  let below = 0;
  let equal = 0;
  for (const v of sortedAll) {
    if (v < value) below += 1;
    else if (v === value) equal += 1;
  }
  const midRank = below + Math.max(0, equal - 1) * 0.5;
  return Math.round((midRank / (sortedAll.length - 1)) * 100);
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function effectiveTotalOpr(team: CanonicalTeam): number {
  if (team.stats.totalOpr !== null) return team.stats.totalOpr;
  const sum =
    (team.stats.autoOpr ?? 0) +
    (team.stats.teleopOpr ?? 0) +
    (team.stats.endgameOpr ?? 0);
  if (sum > 0) return sum;
  if (team.stats.avgScore !== null) return round1(team.stats.avgScore * 0.5);
  return 0;
}

export function computeFieldAnalytics(
  teams: CanonicalTeam[],
  ourTeamNumber: number,
): FieldBenchmarks {
  const totals = teams
    .map((t) => t.stats.totalOpr)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const autos = teams
    .map((t) => t.stats.autoOpr)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const teleops = teams
    .map((t) => t.stats.teleopOpr)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);
  const endgames = teams
    .map((t) => t.stats.endgameOpr)
    .filter((v): v is number => v !== null)
    .sort((a, b) => a - b);

  const descTotals = [...totals].reverse();
  const top4CutoffOpr =
    descTotals.length >= 4
      ? descTotals[3]
      : descTotals[descTotals.length - 1] ?? 0;

  const byTeam: Record<number, TeamAnalytics> = {};

  for (const team of teams) {
    const totalPct = percentile(team.stats.totalOpr, totals);
    const autoPct = percentile(team.stats.autoOpr, autos);
    const teleopPct = percentile(team.stats.teleopOpr, teleops);
    const endgamePct = percentile(team.stats.endgameOpr, endgames);

    let consistencyScore = 50;
    if (
      team.stats.stdDev !== null &&
      team.stats.avgScore !== null &&
      team.stats.avgScore > 0
    ) {
      const cv = team.stats.stdDev / Math.max(team.stats.avgScore, 1);
      consistencyScore = Math.round(Math.max(0, Math.min(100, (1 / (1 + cv * 1.5)) * 100)));
    } else if (team.stats.matchesPlayed === 0 && team.stats.totalOpr === null) {
      consistencyScore = 0;
    }

    const pitReasons: string[] = [];
    const hasPitNotes = team.pitNotes.text.trim().length > 0;
    const isZeroSeasonData =
      team.stats.matchesPlayed === 0 &&
      team.stats.totalOpr === null &&
      team.priorEvents.length === 0;

    if (team.teamNumber !== ourTeamNumber) {
      if (isZeroSeasonData) {
        pitReasons.push('0 prior season matches — unscouted threat');
      } else if (team.priorEvents.length === 0 && team.stats.matchesPlayed === 0) {
        pitReasons.push('No prior event history on record');
      }
      if (
        team.stats.stdDev !== null &&
        team.stats.avgScore !== null &&
        team.stats.avgScore > 0 &&
        team.stats.stdDev / team.stats.avgScore > 0.25
      ) {
        pitReasons.push('High score variance — verify consistency in pit');
      }
      if (team.media.length === 0 && !hasPitNotes) {
        pitReasons.push('No robot media or pit notes yet');
      }
      if (team.conflicts.length > 0) {
        pitReasons.push('Cross-vendor stat conflict detected');
      }
    }

    let pitPriority: 'high' | 'medium' | 'low' = 'low';
    if (isZeroSeasonData && !hasPitNotes && team.teamNumber !== ourTeamNumber) {
      pitPriority = 'high';
    } else if (pitReasons.length >= 2 || (pitReasons.length === 1 && !hasPitNotes)) {
      pitPriority = 'medium';
    }

    byTeam[team.teamNumber] = {
      teamNumber: team.teamNumber,
      totalPercentile: totalPct,
      autoPercentile: autoPct,
      teleopPercentile: teleopPct,
      endgamePercentile: endgamePct,
      consistencyScore,
      pitPriority,
      pitReasons,
    };
  }

  return {
    teamCount: teams.length,
    medianTotalOpr: round1(median(totals)),
    medianAutoOpr: round1(median(autos)),
    medianTeleopOpr: round1(median(teleops)),
    medianEndgameOpr: round1(median(endgames)),
    top4CutoffOpr: round1(top4CutoffOpr),
    byTeam,
  };
}

export function computePicklist(
  teams: CanonicalTeam[],
  ourTeamNumber: number,
  weights: PicklistWeights,
  benchmarks?: FieldBenchmarks,
): PicklistEntry[] {
  const field = benchmarks ?? computeFieldAnalytics(teams, ourTeamNumber);
  const ourTeam = teams.find((t) => t.teamNumber === ourTeamNumber);
  const ourAnalytics = ourTeam ? field.byTeam[ourTeam.teamNumber] : undefined;

  // Determine how strongly our robot needs help in each phase (convex deficit weighting)
  const autoNeed = ourAnalytics
    ? Math.pow(Math.max(0, (100 - ourAnalytics.autoPercentile) / 100), 1.5) + 0.05
    : 0.33;
  const teleopNeed = ourAnalytics
    ? Math.pow(Math.max(0, (100 - ourAnalytics.teleopPercentile) / 100), 1.5) + 0.05
    : 0.33;
  const endgameNeed = ourAnalytics
    ? Math.pow(Math.max(0, (100 - ourAnalytics.endgamePercentile) / 100), 1.5) + 0.05
    : 0.34;
  const needSum = autoNeed + teleopNeed + endgameNeed;

  const weightSum = Math.max(
    1,
    weights.total +
      weights.auto +
      weights.teleop +
      weights.endgame +
      weights.consistency +
      weights.complementarity,
  );

  const candidates = teams.filter((t) => t.teamNumber !== ourTeamNumber);
  const entries: PicklistEntry[] = candidates.map((team) => {
    const analytics = field.byTeam[team.teamNumber];

    // Complementarity = weighted coverage of our weakest phases + balanced upside
    const complementarityRaw =
      (analytics.autoPercentile * autoNeed +
        analytics.teleopPercentile * teleopNeed +
        analytics.endgamePercentile * endgameNeed) /
      needSum;

    const complementarityScore = Math.round(complementarityRaw);

    const baseScore =
      (analytics.totalPercentile * weights.total +
        analytics.autoPercentile * weights.auto +
        analytics.teleopPercentile * weights.teleop +
        analytics.endgamePercentile * weights.endgame +
        analytics.consistencyScore * weights.consistency +
        complementarityScore * weights.complementarity) /
      weightSum;

    const compositeScore = Math.round(
      Math.max(0, Math.min(120, baseScore + team.picklistManualBoost * 2.5)),
    );

    const fitHighlights: string[] = [];
    if (
      ourAnalytics &&
      ourAnalytics.endgamePercentile < 50 &&
      analytics.endgamePercentile >= 65
    ) {
      fitHighlights.push('Covers our Endgame gap');
    }
    if (
      ourAnalytics &&
      ourAnalytics.autoPercentile < 50 &&
      analytics.autoPercentile >= 65
    ) {
      fitHighlights.push('Covers our Auto gap');
    }
    if (
      ourAnalytics &&
      ourAnalytics.teleopPercentile < 50 &&
      analytics.teleopPercentile >= 65
    ) {
      fitHighlights.push('Boosts TeleOp cycles');
    }
    if (analytics.consistencyScore >= 75) {
      fitHighlights.push('High consistency');
    }
    if (fitHighlights.length === 0 && analytics.totalPercentile >= 70) {
      fitHighlights.push('Top-tier overall scorer');
    }

    return {
      team,
      analytics,
      compositeScore,
      complementarityScore,
      fitHighlights,
      rank: 0,
    };
  });

  // Sort: Available/Shortlisted first, Picked next, DNP last; within group by compositeScore desc
  const statusOrder: Record<CanonicalTeam['picklistStatus'], number> = {
    shortlisted: 0,
    available: 0,
    picked: 1,
    dnp: 2,
  };

  entries.sort((a, b) => {
    const so =
      statusOrder[a.team.picklistStatus] - statusOrder[b.team.picklistStatus];
    if (so !== 0) return so;
    if (b.compositeScore !== a.compositeScore) {
      return b.compositeScore - a.compositeScore;
    }
    return effectiveTotalOpr(b.team) - effectiveTotalOpr(a.team);
  });

  entries.forEach((entry, idx) => {
    entry.rank = idx + 1;
  });

  return entries;
}

function sumAlliancePhase(
  teamNums: number[],
  teamMap: Map<number, CanonicalTeam>,
): { total: number; auto: number; teleop: number; endgame: number } {
  let total = 0;
  let auto = 0;
  let teleop = 0;
  let endgame = 0;
  for (const num of teamNums) {
    const t = teamMap.get(num);
    if (!t) continue;
    total += effectiveTotalOpr(t);
    auto += t.stats.autoOpr ?? 0;
    teleop += t.stats.teleopOpr ?? 0;
    endgame += t.stats.endgameOpr ?? 0;
  }
  return {
    total: round1(total),
    auto: round1(auto),
    teleop: round1(teleop),
    endgame: round1(endgame),
  };
}

export function computeMatchProjections(
  matches: CanonicalMatch[],
  teams: CanonicalTeam[],
  ourTeamNumber: number,
): MatchProjection[] {
  const teamMap = new Map<number, CanonicalTeam>(
    teams.map((t) => [t.teamNumber, t]),
  );

  return matches.map((match) => {
    const onRed = match.red.includes(ourTeamNumber);
    const onBlue = match.blue.includes(ourTeamNumber);
    const ourAlliance: 'red' | 'blue' | null = onRed
      ? 'red'
      : onBlue
        ? 'blue'
        : null;

    const ourAllianceNums =
      ourAlliance === 'red'
        ? match.red
        : ourAlliance === 'blue'
          ? match.blue
          : [];
    const ourPartner =
      ourAllianceNums.find((n) => n !== ourTeamNumber) ?? null;
    const opponents =
      ourAlliance === 'red'
        ? match.blue
        : ourAlliance === 'blue'
          ? match.red
          : [];

    const redProjected = sumAlliancePhase(match.red, teamMap);
    const blueProjected = sumAlliancePhase(match.blue, teamMap);

    const diff = redProjected.total - blueProjected.total;
    const redWinProb = 1 / (1 + Math.exp(-diff / 22));

    const tacticalTags: string[] = [];
    if (ourAlliance) {
      const us = ourAlliance === 'red' ? redProjected : blueProjected;
      const opp = ourAlliance === 'red' ? blueProjected : redProjected;
      const partnerTeam = ourPartner ? teamMap.get(ourPartner) : undefined;

      if (opp.auto - us.auto > 8) {
        tacticalTags.push('Opponents hold Auto edge');
      } else if (us.auto - opp.auto > 8) {
        tacticalTags.push('We lead Auto phase');
      }

      if (opp.endgame - us.endgame > 8) {
        tacticalTags.push('Protect Endgame gap');
      }

      if (partnerTeam && partnerTeam.stats.matchesPlayed === 0 && partnerTeam.stats.totalOpr === null) {
        tacticalTags.push(`Scout partner #${partnerTeam.teamNumber} in pits`);
      }

      const oppUnscouted = opponents.filter((n) => {
        const ot = teamMap.get(n);
        return ot && ot.stats.matchesPlayed === 0 && ot.stats.totalOpr === null;
      });
      if (oppUnscouted.length > 0) {
        tacticalTags.push(
          `Unknown opponent #${oppUnscouted.join(', #')}`,
        );
      }

      const ourWinProb = ourAlliance === 'red' ? redWinProb : 1 - redWinProb;
      if (ourWinProb >= 0.4 && ourWinProb <= 0.6) {
        tacticalTags.push('Swing match — clean fouls decide');
      }
    }

    return {
      match,
      ourAlliance,
      ourPartner,
      opponents,
      redProjected,
      blueProjected,
      redWinProb,
      tacticalTags,
    };
  });
}

export interface UpcomingTeamRelations {
  opponents: Record<number, string[]>;
  partners: Record<number, string[]>;
}

/**
 * Maps every team appearing in upcoming unplayed matches alongside/against
 * our team so UI tooltips can highlight future opponents immediately.
 */
export function computeUpcomingTeamRelations(
  matches: CanonicalMatch[],
  ourTeamNumber: number,
): UpcomingTeamRelations {
  const opponents: Record<number, string[]> = {};
  const partners: Record<number, string[]> = {};

  if (!ourTeamNumber || ourTeamNumber <= 0) {
    return { opponents, partners };
  }

  for (const m of matches) {
    if (m.played) continue;
    const onRed = m.red.includes(ourTeamNumber);
    const onBlue = m.blue.includes(ourTeamNumber);
    if (!onRed && !onBlue) continue;

    const allyTeams = onRed ? m.red : m.blue;
    const oppTeams = onRed ? m.blue : m.red;

    for (const num of allyTeams) {
      if (num === ourTeamNumber || num <= 0) continue;
      if (!partners[num]) partners[num] = [];
      if (!partners[num].includes(m.label)) partners[num].push(m.label);
    }

    for (const num of oppTeams) {
      if (num <= 0) continue;
      if (!opponents[num]) opponents[num] = [];
      if (!opponents[num].includes(m.label)) opponents[num].push(m.label);
    }
  }

  return { opponents, partners };
}
