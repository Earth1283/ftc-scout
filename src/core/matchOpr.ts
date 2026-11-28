import type {
  CanonicalMatch,
  CanonicalTeam,
  EventMatchSummary,
  MatchScoutingObservation,
  ScoutingStatsMode,
  TeamMatchAggregates,
  TeamRpSummary,
} from './types';

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}

/**
 * Solves M * x = rhs via Gaussian elimination with partial pivoting.
 */
export function solveLinearSystem(
  matrix: number[][],
  rhs: number[],
): number[] | null {
  const n = rhs.length;
  if (n === 0 || matrix.length !== n) return null;

  const aug = matrix.map((row, i) => [...row, rhs[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(aug[col][col]);
    for (let r = col + 1; r < n; r++) {
      const cand = Math.abs(aug[r][col]);
      if (cand > maxAbs) {
        maxAbs = cand;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-10) return null;

    if (pivotRow !== col) {
      const tmp = aug[col];
      aug[col] = aug[pivotRow];
      aug[pivotRow] = tmp;
    }

    const pivotVal = aug[col][col];
    for (let c = col; c <= n; c++) {
      aug[col][c] /= pivotVal;
    }

    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = aug[r][col];
      if (factor === 0) continue;
      for (let c = col; c <= n; c++) {
        aug[r][c] -= factor * aug[col][c];
      }
    }
  }

  return aug.map((row) => row[n]);
}

/**
 * Solves ridge-regularized least squares (A^T A + lambda * I) x = A^T b
 * where each row has participating team indices with weight 1.
 */
export function solveRidgeOpr(
  rows: Array<{ teams: number[]; value: number }>,
  teamIndex: Map<number, number>,
  lambda = 0.01,
): number[] | null {
  const n = teamIndex.size;
  if (n === 0 || rows.length === 0) return null;

  const ata: number[][] = Array.from({ length: n }, () =>
    new Array<number>(n).fill(0),
  );
  const atb = new Array<number>(n).fill(0);

  for (let i = 0; i < n; i++) {
    ata[i][i] = lambda;
  }

  for (const row of rows) {
    const indices: number[] = [];
    for (const t of row.teams) {
      const idx = teamIndex.get(t);
      if (idx !== undefined) indices.push(idx);
    }
    if (indices.length === 0) continue;

    for (const i of indices) {
      atb[i] += row.value;
      for (const j of indices) {
        ata[i][j] += 1;
      }
    }
  }

  return solveLinearSystem(ata, atb);
}

interface TeamAccumulator {
  scores: number[];
  autos: number[];
  teleops: number[];
  endgames: number[];
  foulsCommitted: number[];
  wins: number;
  losses: number;
  ties: number;
}

/**
 * Computes per-team match-derived OPR/DPR/CCWM/phase metrics and
 * event-wide match telemetry from all competition matches.
 */
export function computeEventMatchAggregates(matches: CanonicalMatch[]): {
  byTeam: Record<number, TeamMatchAggregates>;
  summary: EventMatchSummary;
} {
  let playedMatches = 0;
  let qualCount = 0;
  let playoffCount = 0;
  let redWins = 0;
  let blueWins = 0;
  let ties = 0;

  const winningScores: number[] = [];
  const combinedScores: number[] = [];
  const allianceAutos: number[] = [];
  const allianceTeleops: number[] = [];
  const allianceEndgames: number[] = [];
  const matchPenalties: number[] = [];
  let highScoreMatch: EventMatchSummary['highScoreMatch'] = null;

  const teamAcc = new Map<number, TeamAccumulator>();
  const ensureAcc = (teamNumber: number): TeamAccumulator => {
    let acc = teamAcc.get(teamNumber);
    if (!acc) {
      acc = {
        scores: [],
        autos: [],
        teleops: [],
        endgames: [],
        foulsCommitted: [],
        wins: 0,
        losses: 0,
        ties: 0,
      };
      teamAcc.set(teamNumber, acc);
    }
    return acc;
  };

  const totalRows: Array<{ teams: number[]; value: number }> = [];
  const dprRows: Array<{ teams: number[]; value: number }> = [];
  const npRows: Array<{ teams: number[]; value: number }> = [];
  const autoRows: Array<{ teams: number[]; value: number }> = [];
  const teleopRows: Array<{ teams: number[]; value: number }> = [];
  const endgameRows: Array<{ teams: number[]; value: number }> = [];

  for (const m of matches) {
    if (m.tournamentLevel === 'QUALIFICATION') qualCount += 1;
    else if (
      m.tournamentLevel === 'SEMIFINAL' ||
      m.tournamentLevel === 'FINAL'
    ) {
      playoffCount += 1;
    }

    for (const t of [...m.red, ...m.blue]) {
      if (t > 0) ensureAcc(t);
    }

    if (!m.played || !m.scores) continue;
    playedMatches += 1;

    const s = m.scores;
    combinedScores.push(s.redTotal + s.blueTotal);
    winningScores.push(Math.max(s.redTotal, s.blueTotal));

    if (s.redTotal > s.blueTotal) redWins += 1;
    else if (s.blueTotal > s.redTotal) blueWins += 1;
    else ties += 1;

    if (!highScoreMatch || s.redTotal > highScoreMatch.score) {
      highScoreMatch = {
        matchKey: m.matchKey,
        label: m.label,
        score: s.redTotal,
        alliance: 'red',
        teams: [...m.red],
      };
    }
    if (!highScoreMatch || s.blueTotal > highScoreMatch.score) {
      highScoreMatch = {
        matchKey: m.matchKey,
        label: m.label,
        score: s.blueTotal,
        alliance: 'blue',
        teams: [...m.blue],
      };
    }

    if (typeof s.redFoul === 'number' || typeof s.blueFoul === 'number') {
      matchPenalties.push((s.redFoul ?? 0) + (s.blueFoul ?? 0));
    }

    const validRed = m.red.filter((n) => n > 0);
    const validBlue = m.blue.filter((n) => n > 0);

    if (validRed.length > 0) {
      totalRows.push({ teams: validRed, value: s.redTotal });
      dprRows.push({ teams: validRed, value: s.blueTotal });
      npRows.push({
        teams: validRed,
        value: Math.max(0, s.redTotal - (s.redFoul ?? 0)),
      });
    }
    if (validBlue.length > 0) {
      totalRows.push({ teams: validBlue, value: s.blueTotal });
      dprRows.push({ teams: validBlue, value: s.redTotal });
      npRows.push({
        teams: validBlue,
        value: Math.max(0, s.blueTotal - (s.blueFoul ?? 0)),
      });
    }

    if (typeof s.redAuto === 'number' && Number.isFinite(s.redAuto)) {
      allianceAutos.push(s.redAuto);
      if (validRed.length > 0) autoRows.push({ teams: validRed, value: s.redAuto });
    }
    if (typeof s.blueAuto === 'number' && Number.isFinite(s.blueAuto)) {
      allianceAutos.push(s.blueAuto);
      if (validBlue.length > 0) autoRows.push({ teams: validBlue, value: s.blueAuto });
    }
    if (typeof s.redTeleop === 'number' && Number.isFinite(s.redTeleop)) {
      allianceTeleops.push(s.redTeleop);
      if (validRed.length > 0) teleopRows.push({ teams: validRed, value: s.redTeleop });
    }
    if (typeof s.blueTeleop === 'number' && Number.isFinite(s.blueTeleop)) {
      allianceTeleops.push(s.blueTeleop);
      if (validBlue.length > 0) teleopRows.push({ teams: validBlue, value: s.blueTeleop });
    }
    if (typeof s.redEndgame === 'number' && Number.isFinite(s.redEndgame)) {
      allianceEndgames.push(s.redEndgame);
      if (validRed.length > 0) endgameRows.push({ teams: validRed, value: s.redEndgame });
    }
    if (typeof s.blueEndgame === 'number' && Number.isFinite(s.blueEndgame)) {
      allianceEndgames.push(s.blueEndgame);
      if (validBlue.length > 0) endgameRows.push({ teams: validBlue, value: s.blueEndgame });
    }

    for (const n of validRed) {
      const acc = ensureAcc(n);
      acc.scores.push(s.redTotal);
      if (typeof s.redAuto === 'number') acc.autos.push(s.redAuto);
      if (typeof s.redTeleop === 'number') acc.teleops.push(s.redTeleop);
      if (typeof s.redEndgame === 'number') acc.endgames.push(s.redEndgame);
      if (typeof s.blueFoul === 'number') acc.foulsCommitted.push(s.blueFoul);
      if (s.redTotal > s.blueTotal) acc.wins += 1;
      else if (s.redTotal < s.blueTotal) acc.losses += 1;
      else acc.ties += 1;
    }

    for (const n of validBlue) {
      const acc = ensureAcc(n);
      acc.scores.push(s.blueTotal);
      if (typeof s.blueAuto === 'number') acc.autos.push(s.blueAuto);
      if (typeof s.blueTeleop === 'number') acc.teleops.push(s.blueTeleop);
      if (typeof s.blueEndgame === 'number') acc.endgames.push(s.blueEndgame);
      if (typeof s.redFoul === 'number') acc.foulsCommitted.push(s.redFoul);
      if (s.blueTotal > s.redTotal) acc.wins += 1;
      else if (s.blueTotal < s.redTotal) acc.losses += 1;
      else acc.ties += 1;
    }
  }

  // Only include teams that have at least one played match in the OPR linear system
  const activeTeamNums = Array.from(teamAcc.entries())
    .filter(([, acc]) => acc.scores.length > 0)
    .map(([num]) => num)
    .sort((a, b) => a - b);

  const teamIndex = new Map<number, number>(
    activeTeamNums.map((num, idx) => [num, idx]),
  );

  const oprVec = solveRidgeOpr(totalRows, teamIndex);
  const dprVec = solveRidgeOpr(dprRows, teamIndex);
  const npVec = solveRidgeOpr(npRows, teamIndex);
  const autoVec =
    autoRows.length >= Math.max(2, activeTeamNums.length / 2)
      ? solveRidgeOpr(autoRows, teamIndex)
      : null;
  const teleopVec =
    teleopRows.length >= Math.max(2, activeTeamNums.length / 2)
      ? solveRidgeOpr(teleopRows, teamIndex)
      : null;
  const endgameVec =
    endgameRows.length >= Math.max(2, activeTeamNums.length / 2)
      ? solveRidgeOpr(endgameRows, teamIndex)
      : null;

  const mean = (arr: number[]): number | null =>
    arr.length > 0 ? arr.reduce((a, b) => a + b, 0) / arr.length : null;

  const byTeam: Record<number, TeamMatchAggregates> = {};
  for (const [teamNumber, acc] of teamAcc.entries()) {
    const n = acc.scores.length;
    if (n === 0) {
      byTeam[teamNumber] = {
        matchesPlayed: 0,
        wins: 0,
        losses: 0,
        ties: 0,
        winRate: null,
        opr: null,
        dpr: null,
        ccwm: null,
        autoOpr: null,
        teleopOpr: null,
        endgameOpr: null,
        npOpr: null,
        avgScore: null,
        avgAuto: null,
        avgTeleop: null,
        avgEndgame: null,
        maxScore: null,
        minScore: null,
        stdDev: null,
        avgFoulsCommitted: null,
        recentTrend: null,
      };
      continue;
    }

    const idx = teamIndex.get(teamNumber);
    const opr = idx !== undefined && oprVec ? round1(oprVec[idx]) : null;
    const dpr = idx !== undefined && dprVec ? round1(dprVec[idx]) : null;
    const ccwm =
      opr !== null && dpr !== null ? round1(opr - dpr) : null;
    const avg = mean(acc.scores)!;
    const variance =
      acc.scores.reduce((sum, x) => sum + (x - avg) ** 2, 0) / n;

    let recentTrend: number | null = null;
    if (n >= 4) {
      const recent3 = mean(acc.scores.slice(-3))!;
      const earlier = mean(acc.scores.slice(0, -3))!;
      recentTrend = round1(recent3 - earlier);
    }

    const mAuto = mean(acc.autos);
    const mTele = mean(acc.teleops);
    const mEnd = mean(acc.endgames);
    const mFoul = mean(acc.foulsCommitted);

    byTeam[teamNumber] = {
      matchesPlayed: n,
      wins: acc.wins,
      losses: acc.losses,
      ties: acc.ties,
      winRate: round3((acc.wins + acc.ties * 0.5) / n),
      opr,
      dpr,
      ccwm,
      autoOpr: idx !== undefined && autoVec ? round1(autoVec[idx]) : null,
      teleopOpr: idx !== undefined && teleopVec ? round1(teleopVec[idx]) : null,
      endgameOpr: idx !== undefined && endgameVec ? round1(endgameVec[idx]) : null,
      npOpr: idx !== undefined && npVec ? round1(npVec[idx]) : null,
      avgScore: round1(avg),
      avgAuto: mAuto !== null ? round1(mAuto) : null,
      avgTeleop: mTele !== null ? round1(mTele) : null,
      avgEndgame: mEnd !== null ? round1(mEnd) : null,
      maxScore: Math.max(...acc.scores),
      minScore: Math.min(...acc.scores),
      stdDev: round1(Math.sqrt(variance)),
      avgFoulsCommitted: mFoul !== null ? round1(mFoul) : null,
      recentTrend,
    };
  }

  const avgWin = mean(winningScores);
  const avgComb = mean(combinedScores);
  const avgAuto = mean(allianceAutos);
  const avgTele = mean(allianceTeleops);
  const avgEnd = mean(allianceEndgames);
  const avgPen = mean(matchPenalties);

  return {
    byTeam,
    summary: {
      totalMatches: matches.length,
      playedMatches,
      upcomingMatches: matches.length - playedMatches,
      qualCount,
      playoffCount,
      avgWinningScore: avgWin !== null ? round1(avgWin) : null,
      avgCombinedScore: avgComb !== null ? round1(avgComb) : null,
      avgAutoScore: avgAuto !== null ? round1(avgAuto) : null,
      avgTeleopScore: avgTele !== null ? round1(avgTele) : null,
      avgEndgameScore: avgEnd !== null ? round1(avgEnd) : null,
      avgPenaltyPerMatch: avgPen !== null ? round1(avgPen) : null,
      redWins,
      blueWins,
      ties,
      highScoreMatch,
    },
  };
}

/**
 * Returns teams configured either with blended season+event stats or pure
 * competition match-aggregated OPRs.
 */
export function applyScoutingStatsMode(
  teams: CanonicalTeam[],
  mode: ScoutingStatsMode,
): CanonicalTeam[] {
  if (mode === 'blended') return teams;

  return teams.map((team) => {
    const agg = team.matchAggregates;
    if (!agg || agg.matchesPlayed === 0) {
      return {
        ...team,
        stats: {
          ...team.stats,
          totalOpr: null,
          autoOpr: null,
          teleopOpr: null,
          endgameOpr: null,
          npOpr: null,
          avgScore: null,
          stdDev: null,
          winRate: null,
          avgPenaltiesCommitted: null,
          matchesPlayed: 0,
          wins: 0,
          losses: 0,
          ties: 0,
        },
      };
    }

    return {
      ...team,
      stats: {
        ...team.stats,
        totalOpr: agg.opr,
        autoOpr: agg.autoOpr,
        teleopOpr: agg.teleopOpr,
        endgameOpr: agg.endgameOpr,
        npOpr: agg.npOpr,
        avgScore: agg.avgScore,
        stdDev: agg.stdDev,
        winRate: agg.winRate,
        avgPenaltiesCommitted: agg.avgFoulsCommitted,
        matchesPlayed: agg.matchesPlayed,
        wins: agg.wins,
        losses: agg.losses,
        ties: agg.ties,
      },
    };
  });
}

/**
 * Computes per-team Ranking Points (Match Result + Swarm / Pollinator 1 / Pollinator 2 bonus RPs)
 * and average BIOBUZZ Hive Tips across Qualification matches.
 */
export function computeTeamRpTracking(
  matches: CanonicalMatch[],
  observations?: Record<string, MatchScoutingObservation>,
  teams?: CanonicalTeam[],
): Record<number, TeamRpSummary> {
  interface RpAcc {
    qualMatchesPlayed: number;
    matchResultRp: number;
    swarmRp: number;
    pollinator1Rp: number;
    pollinator2Rp: number;
    hiveTipsSum: number;
    scoutedQualCount: number;
  }

  const accMap = new Map<number, RpAcc>();
  const ensure = (num: number): RpAcc => {
    let a = accMap.get(num);
    if (!a) {
      a = {
        qualMatchesPlayed: 0,
        matchResultRp: 0,
        swarmRp: 0,
        pollinator1Rp: 0,
        pollinator2Rp: 0,
        hiveTipsSum: 0,
        scoutedQualCount: 0,
      };
      accMap.set(num, a);
    }
    return a;
  };

  for (const t of teams ?? []) {
    if (t.teamNumber > 0) ensure(t.teamNumber);
  }

  for (const m of matches) {
    if (m.tournamentLevel !== 'QUALIFICATION') continue;
    const obs = observations?.[m.matchKey];
    const hasScores = m.played && Boolean(m.scores);
    if (!hasScores && !obs) continue;

    for (const side of ['red', 'blue'] as const) {
      const allianceTeams = (side === 'red' ? m.red : m.blue).filter((n) => n > 0);
      if (allianceTeams.length === 0) continue;

      let resultRp = 0;
      if (hasScores && m.scores) {
        const ourScore =
          side === 'red' ? m.scores.redTotal : m.scores.blueTotal;
        const oppScore =
          side === 'red' ? m.scores.blueTotal : m.scores.redTotal;
        if (ourScore > oppScore) resultRp = 2;
        else if (ourScore === oppScore) resultRp = 1;
      }

      const detail =
        side === 'red' ? m.scores?.redDetail : m.scores?.blueDetail;
      const tips = obs
        ? side === 'red'
          ? obs.redHiveTips
          : obs.blueHiveTips
        : detail?.hiveTips;
      const swarm = obs
        ? side === 'red'
          ? obs.redSwarmRp
          : obs.blueSwarmRp
        : Boolean(detail?.bonusRp?.swarm || detail?.bonusRp?.movement);
      const poll1 = obs
        ? (side === 'red' ? obs.redPollinator1Rp : obs.bluePollinator1Rp) ||
          (tips ?? 0) >= 4
        : Boolean(detail?.bonusRp?.pollinator1 || detail?.bonusRp?.goal);
      const poll2 = obs
        ? (side === 'red' ? obs.redPollinator2Rp : obs.bluePollinator2Rp) ||
          (tips ?? 0) >= 7
        : Boolean(detail?.bonusRp?.pollinator2 || detail?.bonusRp?.pattern);

      const hasBonusFromDetail = Boolean(!obs && detail?.bonusRp);
      const hasTipsFromDetail = Boolean(!obs && typeof detail?.hiveTips === 'number');

      for (const teamNum of allianceTeams) {
        const a = ensure(teamNum);
        if (hasScores) {
          a.qualMatchesPlayed += 1;
          a.matchResultRp += resultRp;
        }
        if (obs || hasBonusFromDetail || hasTipsFromDetail) {
          if (obs || hasTipsFromDetail) {
            a.scoutedQualCount += 1;
            a.hiveTipsSum += tips ?? 0;
          }
          if (swarm) a.swarmRp += 1;
          if (poll1) a.pollinator1Rp += 1;
          if (poll2) a.pollinator2Rp += 1;
        }
      }
    }
  }

  const officialMap = new Map<number, number | null>(
    (teams ?? []).map((t) => [
      t.teamNumber,
      t.stats.officialRankingScore ?? null,
    ]),
  );

  const out: Record<number, TeamRpSummary> = {};
  for (const [teamNum, a] of accMap.entries()) {
    const bonusRp = a.swarmRp + a.pollinator1Rp + a.pollinator2Rp;
    const totalRp = a.matchResultRp + bonusRp;
    const denom = Math.max(a.qualMatchesPlayed, a.scoutedQualCount);
    const avgRp =
      denom > 0 ? Math.round((totalRp / denom) * 100) / 100 : null;
    const avgHiveTips =
      a.scoutedQualCount > 0
        ? Math.round((a.hiveTipsSum / a.scoutedQualCount) * 10) / 10
        : null;

    out[teamNum] = {
      qualMatchesPlayed: a.qualMatchesPlayed,
      matchResultRp: a.matchResultRp,
      swarmRp: a.swarmRp,
      pollinator1Rp: a.pollinator1Rp,
      pollinator2Rp: a.pollinator2Rp,
      bonusRp,
      totalRp,
      avgRp,
      officialRankingScore: officialMap.get(teamNum) ?? null,
      avgHiveTips,
      scoutedQualCount: a.scoutedQualCount,
    };
  }

  return out;
}
