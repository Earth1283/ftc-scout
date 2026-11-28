import {
  effectiveTotalOpr,
  type FieldBenchmarks,
  type MatchProjection,
  type PicklistEntry,
} from '../../core/analytics';
import { computeEventMatchAggregates } from '../../core/matchOpr';
import type {
  CanonicalTeam,
  QaMessage,
  ScoutSnapshot,
  VendorVault,
} from '../../core/types';
import { DEFAULT_LLM_MODELS, generateLlmText } from './providers';

export function extractMentionedTeams(
  text: string,
  validTeams: Set<number>,
): number[] {
  const found: number[] = [];
  const seen = new Set<number>();
  const matches = text.matchAll(/#?(\d{3,6})\b/g);
  for (const m of matches) {
    const num = Number(m[1]);
    if (validTeams.has(num) && !seen.has(num)) {
      seen.add(num);
      found.push(num);
    }
  }
  return found;
}

export function isLlmReadyForQa(vault: VendorVault): boolean {
  const active = vault.activeLlmVendor;
  const cfg = vault.vendors[active];
  if (!cfg?.enabled) return false;
  if (cfg.apiKey?.trim()) return true;
  if (
    active === 'openai' &&
    Boolean(
      cfg.baseUrl?.includes('localhost') || cfg.baseUrl?.includes('127.0.0.1'),
    )
  ) {
    return true;
  }
  return false;
}

function fmtNum(val: number | null | undefined): string {
  return typeof val === 'number' && Number.isFinite(val) ? val.toFixed(1) : '—';
}

function formatTeamCompact(t: CanonicalTeam, benchmarks: FieldBenchmarks): string {
  const a = benchmarks.byTeam[t.teamNumber];
  const tot = effectiveTotalOpr(t);
  const pit = t.pitNotes.text ? ` | Pit: ${t.pitNotes.text}` : '';
  const tags =
    t.pitNotes.tags.length > 0 ? ` | Tags: ${t.pitNotes.tags.join(', ')}` : '';
  const conflicts =
    t.conflicts.length > 0
      ? ` | Conflicts: ${t.conflicts.map((c) => c.message).join('; ')}`
      : '';
  const evAgg =
    t.matchAggregates && t.matchAggregates.matchesPlayed > 0
      ? ` | EvOPR ${fmtNum(t.matchAggregates.opr)}, DPR ${fmtNum(t.matchAggregates.dpr)}, CCWM ${fmtNum(t.matchAggregates.ccwm)}`
      : '';
  return `#${t.teamNumber} ${t.name} (Rk ${t.stats.eventRank ?? '—'}): Tot ${tot.toFixed(1)}, Auto ${fmtNum(t.stats.autoOpr)}, Tele ${fmtNum(t.stats.teleopOpr)}, End ${fmtNum(t.stats.endgameOpr)}, Matches ${t.stats.matchesPlayed}, PriorEv ${t.priorEvents.length}, Consistency ${a?.consistencyScore ?? '—'}${evAgg}${tags}${pit}${conflicts}`;
}

export function getWeakestPhaseForTeam(
  teamNumber: number,
  benchmarks: FieldBenchmarks,
): { phase: 'Auto' | 'TeleOp' | 'Endgame'; percentile: number } | null {
  const a = benchmarks.byTeam[teamNumber];
  if (!a) return null;
  const phases: Array<{ phase: 'Auto' | 'TeleOp' | 'Endgame'; percentile: number }> = [
    { phase: 'Auto', percentile: a.autoPercentile },
    { phase: 'TeleOp', percentile: a.teleopPercentile },
    { phase: 'Endgame', percentile: a.endgamePercentile },
  ];
  phases.sort((x, y) => x.percentile - y.percentile);
  return phases[0];
}

export function buildDataQaContext(
  question: string,
  snapshot: ScoutSnapshot,
  benchmarks: FieldBenchmarks,
  projections: MatchProjection[],
  picklist: PicklistEntry[],
): string {
  const validSet = new Set(snapshot.teams.map((t) => t.teamNumber));
  const teamMap = new Map(snapshot.teams.map((t) => [t.teamNumber, t]));
  const mentioned = extractMentionedTeams(question, validSet);

  const lines: string[] = [];
  lines.push(
    `EVENT: ${snapshot.eventMeta.name} (${snapshot.season} ${snapshot.eventCode}) | ${snapshot.teams.length} teams | ${snapshot.matches.length} matches`,
  );
  lines.push(
    `FIELD MEDIANS: Total ${benchmarks.medianTotalOpr.toFixed(1)}, Auto ${benchmarks.medianAutoOpr.toFixed(1)}, TeleOp ${benchmarks.medianTeleopOpr.toFixed(1)}, Endgame ${benchmarks.medianEndgameOpr.toFixed(1)}, Top-4 Cutoff ${benchmarks.top4CutoffOpr.toFixed(1)}`,
  );

  const { summary: matchSummary } = computeEventMatchAggregates(snapshot.matches);
  if (matchSummary.totalMatches > 0) {
    lines.push(
      `EVENT MATCH AGGREGATES: ${matchSummary.playedMatches}/${matchSummary.totalMatches} played (${matchSummary.qualCount} qual, ${matchSummary.playoffCount} playoff) | Avg Winning ${fmtNum(matchSummary.avgWinningScore)} | Red ${matchSummary.redWins}W vs Blue ${matchSummary.blueWins}W${matchSummary.highScoreMatch ? ` | High Score ${matchSummary.highScoreMatch.score} pts (${matchSummary.highScoreMatch.label}: ${matchSummary.highScoreMatch.teams.map((n) => `#${n}`).join(' + ')})` : ''}`,
    );
  }

  const ourTeam = teamMap.get(snapshot.ourTeamNumber);
  if (ourTeam) {
    const weakest = getWeakestPhaseForTeam(ourTeam.teamNumber, benchmarks);
    lines.push(
      `OUR TEAM: ${formatTeamCompact(ourTeam, benchmarks)}${weakest ? ` | Weakest phase: ${weakest.phase} (${weakest.percentile}th pct)` : ''}`,
    );
  }

  if (mentioned.length > 0) {
    lines.push('\nMENTIONED TEAM DOSSIERS:');
    for (const num of mentioned) {
      const t = teamMap.get(num);
      if (!t) continue;
      lines.push(`- ${formatTeamCompact(t, benchmarks)}`);
      if (t.priorEvents.length > 0) {
        lines.push(
          `  Prior Events: ${t.priorEvents
            .slice(0, 4)
            .map(
              (ev) =>
                `${ev.eventCode} (Rk ${ev.rank ?? '?'}, Tot ${fmtNum(ev.totalOpr)})`,
            )
            .join('; ')}`,
        );
      }
      const provList = Object.entries(t.provenance)
        .map(
          ([v, s]) =>
            `${v.toUpperCase()}: Tot ${fmtNum(s?.stats.totalOpr)} / Rk ${s?.stats.eventRank ?? '?'}`,
        )
        .join(' | ');
      if (provList) lines.push(`  Vendor Provenance: ${provList}`);
    }
  }

  // Also include explicitly mentioned match labels (e.g. Q-13, Q13)
  const matchMentions = Array.from(
    question.matchAll(/\b(Q|SF|F)-?(\d+)\b/gi),
  );
  if (matchMentions.length > 0) {
    lines.push('\nMENTIONED MATCHES:');
    for (const mm of matchMentions) {
      const targetLabel = `${mm[1].toUpperCase()}-${mm[2]}`;
      const proj = projections.find(
        (p) => p.match.label.toUpperCase() === targetLabel,
      );
      if (!proj) continue;
      const detailParts: string[] = [];
      const rd = proj.match.scores?.redDetail;
      const bd = proj.match.scores?.blueDetail;
      if (rd || bd) {
        const fmtAlliance = (d: typeof rd) => {
          if (!d) return 'n/a';
          const bits: string[] = [];
          if (d.autoLeavePoints !== undefined) bits.push(`Leave ${d.autoLeavePoints}`);
          if (d.autoParkPoints !== undefined) bits.push(`AutoPark ${d.autoParkPoints}`);
          if (d.dcParkPoints !== undefined) bits.push(`Park/Base ${d.dcParkPoints}`);
          if (d.totalPointsNp !== undefined) bits.push(`NP ${d.totalPointsNp}`);
          return bits.join(', ') || 'detailed';
        };
        detailParts.push(` | FTCScout Red(${fmtAlliance(rd)}) Blue(${fmtAlliance(bd)})`);
      }
      lines.push(
        `- ${proj.match.label} (${proj.match.played ? 'Played' : 'Upcoming'}): Red [${proj.match.red.map((n) => `#${n}`).join(', ')}] Proj ${proj.redProjected.total} vs Blue [${proj.match.blue.map((n) => `#${n}`).join(', ')}] Proj ${proj.blueProjected.total}${proj.tacticalTags.length ? ` | Tags: ${proj.tacticalTags.join(', ')}` : ''}${detailParts.join('')}`,
      );
    }
  }

  const top12 = [...snapshot.teams]
    .sort((a, b) => effectiveTotalOpr(b) - effectiveTotalOpr(a))
    .slice(0, 12);
  lines.push('\nTOP 12 FIELD LEADERS (BY OPR):');
  for (const t of top12) {
    lines.push(`- ${formatTeamCompact(t, benchmarks)}`);
  }

  const topPick = picklist
    .filter((e) => e.team.picklistStatus !== 'dnp' && e.team.picklistStatus !== 'picked')
    .slice(0, 8);
  if (topPick.length > 0) {
    lines.push('\nTOP 8 COMPLEMENTARITY PICKLIST CANDIDATES:');
    for (const e of topPick) {
      lines.push(
        `- #${e.team.teamNumber} ${e.team.name}: Composite ${e.compositeScore}, CompFit ${e.complementarityScore}, Tot ${effectiveTotalOpr(e.team).toFixed(1)}, Auto ${fmtNum(e.team.stats.autoOpr)}, Tele ${fmtNum(e.team.stats.teleopOpr)}, End ${fmtNum(e.team.stats.endgameOpr)} (${e.fitHighlights.join(', ') || 'General'})`,
      );
    }
  }

  const ourMatches = projections.filter((p) => p.ourAlliance !== null);
  if (ourMatches.length > 0) {
    lines.push(`\nOUR TEAM (#${snapshot.ourTeamNumber}) MATCHES:`);
    for (const p of ourMatches) {
      const ourProb =
        p.ourAlliance === 'red' ? p.redWinProb : 1 - p.redWinProb;
      const scoreText =
        p.match.played && p.match.scores
          ? `Final ${p.match.scores.redTotal}-${p.match.scores.blueTotal}`
          : `Proj ${p.redProjected.total}-${p.blueProjected.total} (${Math.round(ourProb * 100)}% win)`;
      lines.push(
        `- ${p.match.label} (${p.match.played ? 'Played' : 'Upcoming'}, ${p.ourAlliance?.toUpperCase()}): Partner #${p.ourPartner ?? '?'} vs [${p.opponents.map((n) => `#${n}`).join(', ')}] | ${scoreText}${p.tacticalTags.length ? ` | ${p.tacticalTags.join(', ')}` : ''}`,
      );
    }
  }

  const pitTargets = snapshot.teams.filter(
    (t) => benchmarks.byTeam[t.teamNumber]?.pitPriority === 'high',
  );
  if (pitTargets.length > 0) {
    lines.push('\nHIGH-PRIORITY PIT SCOUTING TARGETS:');
    for (const t of pitTargets.slice(0, 12)) {
      lines.push(
        `- #${t.teamNumber} ${t.name}: ${benchmarks.byTeam[t.teamNumber].pitReasons.join('; ')}`,
      );
    }
  }

  const conflictTeams = snapshot.teams.filter((t) => t.conflicts.length > 0);
  const conflictMatches = snapshot.matches.filter((m) => m.conflicts.length > 0);
  if (conflictTeams.length > 0 || conflictMatches.length > 0) {
    lines.push('\nCROSS-VENDOR CONFLICTS:');
    for (const t of conflictTeams.slice(0, 8)) {
      lines.push(
        `- Team #${t.teamNumber}: ${t.conflicts.map((c) => c.message).join(' ')}`,
      );
    }
    for (const m of conflictMatches.slice(0, 8)) {
      lines.push(
        `- Match ${m.label}: ${m.conflicts.map((c) => c.message).join(' ')}`,
      );
    }
  }

  return lines.join('\n');
}

export function answerLocallyFromSnapshot(
  question: string,
  snapshot: ScoutSnapshot,
  benchmarks: FieldBenchmarks,
  projections: MatchProjection[],
  picklist: PicklistEntry[],
): { content: string; referencedTeams: number[] } {
  const q = question.toLowerCase();
  const validSet = new Set(snapshot.teams.map((t) => t.teamNumber));
  const teamMap = new Map(snapshot.teams.map((t) => [t.teamNumber, t]));
  const mentioned = extractMentionedTeams(question, validSet);

  let content = '';

  if (mentioned.length >= 2 && /compar|vs|versus|better|between|head/i.test(q)) {
    const picked = mentioned.slice(0, 3).map((n) => teamMap.get(n)!);
    const lines = ['Head-to-head comparison from loaded snapshot:', ''];
    for (const t of picked) {
      lines.push(`• ${formatTeamCompact(t, benchmarks)}`);
    }
    const leader = [...picked].sort(
      (a, b) => effectiveTotalOpr(b) - effectiveTotalOpr(a),
    )[0];
    lines.push(
      '',
      `Overall OPR edge: #${leader.teamNumber} (${leader.name}) leads this group at ${effectiveTotalOpr(leader).toFixed(1)} Total OPR.`,
    );
    content = lines.join('\n');
  } else if (mentioned.length >= 1) {
    const lines = ['Dossier summary for mentioned teams:', ''];
    for (const num of mentioned.slice(0, 4)) {
      const t = teamMap.get(num)!;
      const a = benchmarks.byTeam[num];
      lines.push(
        `• #${t.teamNumber} ${t.name} — Total OPR ${effectiveTotalOpr(t).toFixed(1)} (${a?.totalPercentile ?? 0}th pct), Auto ${fmtNum(t.stats.autoOpr)}, TeleOp ${fmtNum(t.stats.teleopOpr)}, Endgame ${fmtNum(t.stats.endgameOpr)}.`,
      );
      if (t.pitNotes.text) lines.push(`  Pit notes: ${t.pitNotes.text}`);
      if (t.priorEvents.length > 0) {
        lines.push(
          `  Prior events (${t.priorEvents.length}): ${t.priorEvents
            .slice(0, 3)
            .map((e) => `${e.eventCode} (Tot ${fmtNum(e.totalOpr)})`)
            .join(', ')}`,
        );
      }
      if (t.conflicts.length > 0) {
        lines.push(
          `  Conflict warning: ${t.conflicts.map((c) => c.message).join(' ')}`,
        );
      }
    }
    content = lines.join('\n');
  } else if (/conflict|discrep|mismatch|diverge|vendor/i.test(q)) {
    const cTeams = snapshot.teams.filter((t) => t.conflicts.length > 0);
    const cMatches = snapshot.matches.filter((m) => m.conflicts.length > 0);
    if (cTeams.length === 0 && cMatches.length === 0) {
      content =
        'No cross-vendor stat or score conflicts were detected in this competition snapshot.';
    } else {
      const lines = [
        `Found ${cTeams.length} team OPR divergence(s) and ${cMatches.length} match score conflict(s):`,
        '',
      ];
      for (const t of cTeams) {
        lines.push(
          `• #${t.teamNumber} (${t.name}): ${t.conflicts.map((c) => c.message).join(' ')}`,
        );
      }
      for (const m of cMatches) {
        lines.push(
          `• ${m.label}: ${m.conflicts.map((c) => c.message).join(' ')}`,
        );
      }
      content = lines.join('\n');
    }
  } else if (/pit|rookie|unscouted|mystery|zero|0 match/i.test(q)) {
    const high = snapshot.teams.filter(
      (t) => benchmarks.byTeam[t.teamNumber]?.pitPriority === 'high',
    );
    const med = snapshot.teams.filter(
      (t) => benchmarks.byTeam[t.teamNumber]?.pitPriority === 'medium',
    );
    const lines = [
      `Pit Scouting Hit-List (${high.length} high priority, ${med.length} medium priority):`,
      '',
    ];
    for (const t of [...high, ...med].slice(0, 8)) {
      const a = benchmarks.byTeam[t.teamNumber];
      lines.push(
        `• #${t.teamNumber} (${t.name}) [${a.pitPriority.toUpperCase()}]: ${a.pitReasons.join('; ')}`,
      );
    }
    content = lines.join('\n');
  } else if (
    /high score|highest score|average score|match stats|ccwm|dpr|red vs blue|match aggregate/i.test(
      q,
    )
  ) {
    const { summary } = computeEventMatchAggregates(snapshot.matches);
    const byCcwm = [...snapshot.teams]
      .filter((t) => t.matchAggregates && t.matchAggregates.matchesPlayed > 0)
      .sort(
        (a, b) =>
          (b.matchAggregates?.ccwm ?? -999) - (a.matchAggregates?.ccwm ?? -999),
      )
      .slice(0, 5);

    const lines = [
      `Competition match aggregates (${summary.playedMatches}/${summary.totalMatches} played):`,
      `• Avg Winning Score: ${fmtNum(summary.avgWinningScore)} · Avg Combined: ${fmtNum(summary.avgCombinedScore)} · Red ${summary.redWins}W / Blue ${summary.blueWins}W`,
      ...(summary.highScoreMatch
        ? [
            `• High Score: ${summary.highScoreMatch.score} pts by ${summary.highScoreMatch.alliance.toUpperCase()} (${summary.highScoreMatch.teams.map((n) => `#${n}`).join(' + ')}) in ${summary.highScoreMatch.label}`,
          ]
        : []),
      '',
      'Top Event Match CCWM / OPR leaders:',
      ...byCcwm.map(
        (t, idx) =>
          `${idx + 1}. #${t.teamNumber} ${t.name} — Event OPR ${fmtNum(t.matchAggregates?.opr)}, DPR ${fmtNum(t.matchAggregates?.dpr)}, CCWM ${fmtNum(t.matchAggregates?.ccwm)} (${t.matchAggregates?.wins}-${t.matchAggregates?.losses}-${t.matchAggregates?.ties})`,
      ),
    ];
    content = lines.join('\n');
  } else if (/match|schedule|toughest|upset|upcoming|next|opponent|risk/i.test(q)) {
    const ourMatches = projections.filter((p) => p.ourAlliance !== null);
    const upcomingOurs = ourMatches.filter((p) => !p.match.played);
    const pool =
      upcomingOurs.length > 0
        ? upcomingOurs
        : ourMatches.length > 0
          ? ourMatches
          : projections.slice(0, 6);
    const sortedByRisk = [...pool].sort((a, b) => {
      const pa = a.ourAlliance === 'red' ? a.redWinProb : 1 - a.redWinProb;
      const pb = b.ourAlliance === 'red' ? b.redWinProb : 1 - b.redWinProb;
      return pa - pb;
    });
    const lines = [
      `Match outlook for #${snapshot.ourTeamNumber} (${upcomingOurs.length} upcoming, ${ourMatches.length} total scheduled):`,
      '',
    ];
    for (const p of sortedByRisk.slice(0, 6)) {
      const prob =
        p.ourAlliance === 'red'
          ? p.redWinProb
          : p.ourAlliance === 'blue'
            ? 1 - p.redWinProb
            : p.redWinProb;
      lines.push(
        `• ${p.match.label} (${p.match.played ? 'Played' : 'Upcoming'}): Partner #${p.ourPartner ?? '?'} vs [${p.opponents.map((n) => `#${n}`).join(', ')}] — Win prob ${Math.round(prob * 100)}% (Proj ${p.redProjected.total.toFixed(0)}–${p.blueProjected.total.toFixed(0)})${p.tacticalTags.length ? ` · ${p.tacticalTags.join(', ')}` : ''}`,
      );
    }
    content = lines.join('\n');
  } else if (
    /partner|pick|alliance|complement|endgame|auto|teleop|carry|draft/i.test(q)
  ) {
    const weakest = getWeakestPhaseForTeam(snapshot.ourTeamNumber, benchmarks);
    let candidates = picklist.filter(
      (e) => e.team.picklistStatus !== 'dnp' && e.team.picklistStatus !== 'picked',
    );
    if (/endgame/i.test(q)) {
      candidates = [...candidates].sort(
        (a, b) => (b.team.stats.endgameOpr ?? 0) - (a.team.stats.endgameOpr ?? 0),
      );
    } else if (/auto\b/i.test(q)) {
      candidates = [...candidates].sort(
        (a, b) => (b.team.stats.autoOpr ?? 0) - (a.team.stats.autoOpr ?? 0),
      );
    }
    const lines = [
      `Top alliance recommendations for #${snapshot.ourTeamNumber}${weakest ? ` (your weakest phase vs field is ${weakest.phase} at the ${weakest.percentile}th percentile)` : ''}:`,
      '',
    ];
    for (const e of candidates.slice(0, 5)) {
      lines.push(
        `• #${e.team.teamNumber} ${e.team.name} — Fit ${e.compositeScore} (Comp ${e.complementarityScore}), Tot ${effectiveTotalOpr(e.team).toFixed(1)}, Auto ${fmtNum(e.team.stats.autoOpr)}, Tele ${fmtNum(e.team.stats.teleopOpr)}, End ${fmtNum(e.team.stats.endgameOpr)}${e.fitHighlights.length ? ` · ${e.fitHighlights.join(', ')}` : ''}`,
      );
    }
    content = lines.join('\n');
  } else {
    const leaders = [...snapshot.teams]
      .sort((a, b) => effectiveTotalOpr(b) - effectiveTotalOpr(a))
      .slice(0, 5);
    const lines = [
      `Snapshot summary for ${snapshot.eventMeta.name} (${snapshot.teams.length} teams, ${snapshot.matches.length} matches):`,
      `• Field medians: Total ${benchmarks.medianTotalOpr.toFixed(1)}, Auto ${benchmarks.medianAutoOpr.toFixed(1)}, TeleOp ${benchmarks.medianTeleopOpr.toFixed(1)}, Endgame ${benchmarks.medianEndgameOpr.toFixed(1)}.`,
      `• Top-4 OPR cutoff: ${benchmarks.top4CutoffOpr.toFixed(1)}.`,
      '',
      'Current OPR leaders:',
      ...leaders.map(
        (t, idx) =>
          `${idx + 1}. #${t.teamNumber} ${t.name} — ${effectiveTotalOpr(t).toFixed(1)} OPR (Auto ${fmtNum(t.stats.autoOpr)} / Tele ${fmtNum(t.stats.teleopOpr)} / End ${fmtNum(t.stats.endgameOpr)})`,
      ),
    ];
    content = lines.join('\n');
  }

  return {
    content,
    referencedTeams: extractMentionedTeams(content, validSet),
  };
}

export async function askAboutSnapshot(params: {
  question: string;
  history: QaMessage[];
  snapshot: ScoutSnapshot;
  benchmarks: FieldBenchmarks;
  projections: MatchProjection[];
  picklist: PicklistEntry[];
  vault: VendorVault;
  forceLocal?: boolean;
  signal?: AbortSignal;
}): Promise<QaMessage> {
  const {
    question,
    history,
    snapshot,
    benchmarks,
    projections,
    picklist,
    vault,
    forceLocal = false,
    signal,
  } = params;

  const validSet = new Set(snapshot.teams.map((t) => t.teamNumber));
  const useLlm = !forceLocal && isLlmReadyForQa(vault);

  if (!useLlm) {
    const local = answerLocallyFromSnapshot(
      question,
      snapshot,
      benchmarks,
      projections,
      picklist,
    );
    return {
      id: `qa-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      role: 'assistant',
      content: local.content,
      engine: 'local',
      referencedTeams: local.referencedTeams,
      createdAt: new Date().toISOString(),
    };
  }

  const vendor = vault.activeLlmVendor;
  const cfg = vault.vendors[vendor];
  const model = cfg.model ?? DEFAULT_LLM_MODELS[vendor];
  const contextBlock = buildDataQaContext(
    question,
    snapshot,
    benchmarks,
    projections,
    picklist,
  );

  const recentTurns = history
    .slice(-6)
    .map((m) => `${m.role === 'user' ? 'User' : 'Analyst'}: ${m.content}`)
    .join('\n\n');

  const systemPrompt =
    'You are an FTC scouting data analyst answering questions strictly from the provided tournament telemetry snapshot. Always cite team numbers with a leading # (e.g. #19901) so the UI links them. Never invent numbers, matches, or pit notes not present in the context. Keep answers crisp, structured, and tactical.';

  const userPrompt = `TOURNAMENT DATA CONTEXT:
${contextBlock}

${recentTurns ? `RECENT CONVERSATION:\n${recentTurns}\n\n` : ''}QUESTION:
${question}`;

  const text = await generateLlmText(
    vendor,
    cfg,
    systemPrompt,
    userPrompt,
    vault.globalProxyUrl,
    signal,
  );

  return {
    id: `qa-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    role: 'assistant',
    content: text,
    engine: 'llm',
    vendor,
    model,
    referencedTeams: extractMentionedTeams(text, validSet),
    createdAt: new Date().toISOString(),
  };
}
