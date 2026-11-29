import { computeEventMatchAggregates, computeTeamRpTracking } from './matchOpr';
import { formatVendorLabel } from '../utils/formatters';
import type {
  CanonicalMatch,
  CanonicalTeam,
  ConflictWarning,
  EventMeta,
  MatchScoreBreakdown,
  MediaItem,
  PitNote,
  PriorEventSummary,
  ScoutSnapshot,
  TeamStats,
  TournamentLevel,
  VendorEventPayload,
  VendorId,
  VendorMatchInput,
  VendorTeamSlice,
} from './types';

export function normalizeMatchSeries(
  level: TournamentLevel,
  series?: number,
): number {
  if (level === 'QUALIFICATION') return 1;
  return typeof series === 'number' && Number.isFinite(series) && series >= 1
    ? Math.trunc(series)
    : 1;
}

export function canonicalizeMatchKey(
  level: TournamentLevel,
  series: number | undefined,
  matchNumber: number,
): string {
  return `${level}:${normalizeMatchSeries(level, series)}:${matchNumber}`;
}

export function formatCanonicalMatchLabel(
  level: TournamentLevel,
  series: number,
  matchNumber: number,
  fallbackLabel?: string,
): string {
  if (level === 'QUALIFICATION') return `Q-${matchNumber}`;
  if (fallbackLabel && fallbackLabel.trim().length > 0) {
    return fallbackLabel.trim();
  }
  const levelPrefix =
    level === 'SEMIFINAL' ? 'SF' : level === 'FINAL' ? 'F' : 'M';
  return series > 1
    ? `${levelPrefix}-${series}.${matchNumber}`
    : `${levelPrefix}-${matchNumber}`;
}

const SCORE_PRECEDENCE: VendorId[] = ['first', 'ftcscout', 'toa', 'custom'];
const OPR_PRECEDENCE: VendorId[] = ['ftcscout', 'toa', 'first', 'custom'];
const META_PRECEDENCE: VendorId[] = ['first', 'ftcscout', 'toa', 'custom'];

/**
 * Determines whether an event is currently live based on vendor flags,
 * mixed played/upcoming schedule state, or active competition dates.
 */
export function isEventLive(
  meta: Pick<EventMeta, 'startDate' | 'endDate' | 'ongoing' | 'finished'>,
  matches: CanonicalMatch[],
  nowMs = Date.now(),
): boolean {
  if (meta.finished === true) return false;
  if (meta.ongoing === true) return true;

  const hasPlayed = matches.some((m) => m.played);
  const hasUpcoming = matches.some((m) => !m.played);
  if (hasPlayed && hasUpcoming) return true;

  if (meta.startDate) {
    const startMs = Date.parse(meta.startDate);
    const endMs = meta.endDate ? Date.parse(meta.endDate) : startMs;
    if (Number.isFinite(startMs)) {
      const upperMs = Number.isFinite(endMs) ? endMs : startMs;
      if (nowMs >= startMs - 12 * 3600_000 && nowMs <= upperMs + 36 * 3600_000) {
        return true;
      }
    }
  }

  return false;
}

function emptyStats(): TeamStats {
  return {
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
    eventRank: null,
    wins: 0,
    losses: 0,
    ties: 0,
  };
}

function emptyPitNote(): PitNote {
  return {
    text: '',
    drivetrain: 'unknown',
    autoCapable: false,
    endgameCapable: false,
    tags: [],
    updatedAt: '',
  };
}

function pickFirstNumber(
  slices: Partial<Record<VendorId, VendorTeamSlice>>,
  order: VendorId[],
  field: keyof TeamStats,
): number | null {
  for (const v of order) {
    const val = slices[v]?.stats[field];
    if (typeof val === 'number' && Number.isFinite(val)) {
      return val;
    }
  }
  return null;
}

function pickFirstString(
  slices: Partial<Record<VendorId, VendorTeamSlice>>,
  order: VendorId[],
  field: 'name' | 'location',
): string | null {
  for (const v of order) {
    const val = slices[v]?.[field];
    if (typeof val === 'string' && val.trim().length > 0) {
      return val.trim();
    }
  }
  return null;
}

function computeMatchDerivedStats(
  teamNumber: number,
  matches: CanonicalMatch[],
): {
  avgScore: number | null;
  stdDev: number | null;
  winRate: number | null;
  avgPenaltiesCommitted: number | null;
  matchesPlayed: number;
  wins: number;
  losses: number;
  ties: number;
} {
  const teamScores: number[] = [];
  const foulsCommitted: number[] = [];
  let wins = 0;
  let losses = 0;
  let ties = 0;

  for (const m of matches) {
    if (!m.played || !m.scores) continue;
    const onRed = m.red.includes(teamNumber);
    const onBlue = m.blue.includes(teamNumber);
    if (!onRed && !onBlue) continue;

    const ourScore = onRed ? m.scores.redTotal : m.scores.blueTotal;
    const oppScore = onRed ? m.scores.blueTotal : m.scores.redTotal;
    teamScores.push(ourScore);

    if (onRed && typeof m.scores.blueFoul === 'number') {
      // In FTC, foul points awarded to opponent come from penalties committed by this alliance
      foulsCommitted.push(m.scores.blueFoul);
    } else if (onBlue && typeof m.scores.redFoul === 'number') {
      foulsCommitted.push(m.scores.redFoul);
    }

    if (ourScore > oppScore) wins += 1;
    else if (ourScore < oppScore) losses += 1;
    else ties += 1;
  }

  const matchesPlayed = teamScores.length;
  if (matchesPlayed === 0) {
    return {
      avgScore: null,
      stdDev: null,
      winRate: null,
      avgPenaltiesCommitted: null,
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      ties: 0,
    };
  }

  const avg = teamScores.reduce((a, b) => a + b, 0) / matchesPlayed;
  const variance =
    teamScores.reduce((acc, s) => acc + (s - avg) ** 2, 0) / matchesPlayed;
  const stdDev = Math.sqrt(variance);
  const winRate = (wins + ties * 0.5) / matchesPlayed;
  const avgPenaltiesCommitted =
    foulsCommitted.length > 0
      ? foulsCommitted.reduce((a, b) => a + b, 0) / foulsCommitted.length
      : null;

  return {
    avgScore: round1(avg),
    stdDev: round1(stdDev),
    winRate: Math.round(winRate * 1000) / 1000,
    avgPenaltiesCommitted:
      avgPenaltiesCommitted !== null ? round1(avgPenaltiesCommitted) : null,
    matchesPlayed,
    wins,
    losses,
    ties,
  };
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function normalizeUrl(url: string): string {
  return url.trim().replace(/^http:\/\//i, 'https://').replace(/\/+$/, '');
}

function dedupeMedia(items: MediaItem[]): MediaItem[] {
  const seen = new Set<string>();
  const out: MediaItem[] = [];
  for (const item of items) {
    if (!item.url) continue;
    const key = normalizeUrl(item.url);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

function dedupePriorEvents(events: PriorEventSummary[]): PriorEventSummary[] {
  const map = new Map<string, PriorEventSummary>();
  for (const ev of events) {
    const key = ev.eventCode.toUpperCase();
    const existing = map.get(key);
    if (!existing) {
      map.set(key, ev);
    } else if (ev.source === 'ftcscout' && existing.source !== 'ftcscout') {
      map.set(key, { ...existing, ...ev });
    }
  }
  return Array.from(map.values()).sort((a, b) =>
    (b.date ?? '').localeCompare(a.date ?? ''),
  );
}

function sortCanonicalMatches(list: CanonicalMatch[]): CanonicalMatch[] {
  const levelRank: Record<CanonicalMatch['tournamentLevel'], number> = {
    QUALIFICATION: 1,
    SEMIFINAL: 2,
    FINAL: 3,
    OTHER: 4,
  };

  return list.sort((a, b) => {
    const lr = levelRank[a.tournamentLevel] - levelRank[b.tournamentLevel];
    if (lr !== 0) return lr;
    if (a.series !== b.series) return a.series - b.series;
    return a.matchNumber - b.matchNumber;
  });
}

function mergeScoreBreakdowns(
  primary: MatchScoreBreakdown | undefined,
  secondary: MatchScoreBreakdown | undefined,
): MatchScoreBreakdown | undefined {
  if (!primary && !secondary) return undefined;
  if (!primary) return { ...secondary! };
  if (!secondary) return { ...primary };
  return {
    ...primary,
    redAuto: primary.redAuto ?? secondary.redAuto,
    blueAuto: primary.blueAuto ?? secondary.blueAuto,
    redTeleop: primary.redTeleop ?? secondary.redTeleop,
    blueTeleop: primary.blueTeleop ?? secondary.blueTeleop,
    redEndgame: primary.redEndgame ?? secondary.redEndgame,
    blueEndgame: primary.blueEndgame ?? secondary.blueEndgame,
    redFoul: primary.redFoul ?? secondary.redFoul,
    blueFoul: primary.blueFoul ?? secondary.blueFoul,
    redDetail: primary.redDetail ?? secondary.redDetail,
    blueDetail: primary.blueDetail ?? secondary.blueDetail,
  };
}

/**
 * Collapses duplicate qualification/playoff match entries that can exist in older
 * cached snapshots where one vendor used series=0 (`Q-n`) and another used series=1 (`Quals n`).
 */
export function dedupeCanonicalMatches(
  matches: CanonicalMatch[],
): CanonicalMatch[] {
  const byKey = new Map<string, CanonicalMatch>();

  for (const m of matches) {
    const series = normalizeMatchSeries(m.tournamentLevel, m.series);
    const key = canonicalizeMatchKey(m.tournamentLevel, series, m.matchNumber);
    const label = formatCanonicalMatchLabel(
      m.tournamentLevel,
      series,
      m.matchNumber,
      m.label,
    );
    const normalized: CanonicalMatch = {
      ...m,
      matchKey: key,
      series,
      label,
    };

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, normalized);
      continue;
    }

    const preferIncoming =
      (!existing.scores && Boolean(normalized.scores)) ||
      (!existing.played && normalized.played) ||
      (normalized.sources.includes('first') &&
        !existing.sources.includes('first'));

    const primary = preferIncoming ? normalized : existing;
    const secondary = preferIncoming ? existing : normalized;

    byKey.set(key, {
      ...primary,
      played: existing.played || normalized.played,
      red: primary.red.length > 0 ? primary.red : secondary.red,
      blue: primary.blue.length > 0 ? primary.blue : secondary.blue,
      scheduledTime: primary.scheduledTime ?? secondary.scheduledTime,
      scores: mergeScoreBreakdowns(primary.scores, secondary.scores),
      sources: Array.from(
        new Set([...existing.sources, ...normalized.sources]),
      ),
      conflicts:
        existing.conflicts.length >= normalized.conflicts.length
          ? existing.conflicts
          : normalized.conflicts,
    });
  }

  return sortCanonicalMatches(Array.from(byKey.values()));
}

function reconcileMatches(payloads: VendorEventPayload[]): CanonicalMatch[] {
  const matchMap = new Map<
    string,
    Array<{ vendor: VendorId; input: VendorMatchInput }>
  >();

  for (const payload of payloads) {
    for (const m of payload.matches) {
      const key = canonicalizeMatchKey(
        m.tournamentLevel,
        m.series,
        m.matchNumber,
      );
      const list = matchMap.get(key) ?? [];
      list.push({ vendor: payload.vendor, input: m });
      matchMap.set(key, list);
    }
  }

  const out: CanonicalMatch[] = [];
  for (const [matchKey, entries] of matchMap.entries()) {
    // Sort entries by SCORE_PRECEDENCE
    entries.sort(
      (a, b) =>
        SCORE_PRECEDENCE.indexOf(a.vendor) - SCORE_PRECEDENCE.indexOf(b.vendor),
    );

    const primary = entries[0].input;
    const sources = Array.from(new Set(entries.map((e) => e.vendor)));
    let chosenScores: MatchScoreBreakdown | undefined = undefined;
    let played = false;
    let red = primary.red;
    let blue = primary.blue;
    let scheduledTime = primary.scheduledTime;
    const firstEntry = entries.find((e) => e.vendor === 'first')?.input;

    for (const entry of entries) {
      if (entry.input.red.length > 0 && red.length === 0) red = entry.input.red;
      if (entry.input.blue.length > 0 && blue.length === 0) blue = entry.input.blue;
      if (entry.input.scheduledTime && !scheduledTime) {
        scheduledTime = entry.input.scheduledTime;
      }
      if (entry.input.played) played = true;
      if (!chosenScores && entry.input.scores) {
        chosenScores = { ...entry.input.scores };
      }
    }

    // Prefer official FIRST lineups & schedule timestamps when available
    if (firstEntry) {
      if (firstEntry.red.length > 0) red = firstEntry.red;
      if (firstEntry.blue.length > 0) blue = firstEntry.blue;
      if (firstEntry.scheduledTime) scheduledTime = firstEntry.scheduledTime;
    }

    // Fill missing phase breakdown fields from secondary vendors if primary only had totals
    if (chosenScores) {
      for (const entry of entries) {
        chosenScores = mergeScoreBreakdowns(chosenScores, entry.input.scores);
      }
    }

    const series = normalizeMatchSeries(primary.tournamentLevel, primary.series);
    const label = formatCanonicalMatchLabel(
      primary.tournamentLevel,
      series,
      primary.matchNumber,
      primary.label,
    );

    // Detect score conflicts across vendors
    const conflicts: ConflictWarning[] = [];
    const scoredEntries = entries.filter((e) => e.input.played && e.input.scores);
    if (scoredEntries.length >= 2) {
      const firstScore = scoredEntries[0].input.scores!;
      const redValues: Record<string, number> = {};
      const blueValues: Record<string, number> = {};
      let mismatch = false;
      for (const se of scoredEntries) {
        redValues[se.vendor] = se.input.scores!.redTotal;
        blueValues[se.vendor] = se.input.scores!.blueTotal;
        if (
          se.input.scores!.redTotal !== firstScore.redTotal ||
          se.input.scores!.blueTotal !== firstScore.blueTotal
        ) {
          mismatch = true;
        }
      }
      if (mismatch) {
        conflicts.push({
          id: `match-score-${matchKey}`,
          field: 'matchScores',
          severity: 'warning',
          message: `Score mismatch across vendors for ${label}; using ${formatVendorLabel(scoredEntries[0].vendor)} precedence.`,
          values: Object.fromEntries(
            scoredEntries.map((se) => [
              se.vendor,
              `${se.input.scores!.redTotal}-${se.input.scores!.blueTotal}`,
            ]),
          ),
        });
      }
    }

    out.push({
      matchKey,
      label,
      tournamentLevel: primary.tournamentLevel,
      matchNumber: primary.matchNumber,
      series,
      scheduledTime,
      played,
      red,
      blue,
      scores: chosenScores,
      sources,
      conflicts,
    });
  }

  return sortCanonicalMatches(out);
}

export interface ReconcileInput {
  season: number;
  eventCode: string;
  ourTeamNumber: number;
  payloads: VendorEventPayload[];
  existingSnapshot?: ScoutSnapshot;
}

export function reconcileEventData(input: ReconcileInput): ScoutSnapshot {
  const { season, eventCode, ourTeamNumber, payloads, existingSnapshot } = input;
  const normalizedEventCode = eventCode.trim().toUpperCase();
  const now = new Date().toISOString();

  const matches = reconcileMatches(payloads);
  const matchAggs = computeEventMatchAggregates(matches);

  // Build union of team numbers
  const teamNumbers = new Set<number>();
  if (ourTeamNumber > 0) teamNumbers.add(ourTeamNumber);
  for (const p of payloads) {
    for (const t of p.teams) {
      if (t.teamNumber > 0) teamNumbers.add(t.teamNumber);
    }
  }
  for (const m of matches) {
    for (const n of [...m.red, ...m.blue]) {
      if (n > 0) teamNumbers.add(n);
    }
  }

  const existingTeamsMap = new Map<number, CanonicalTeam>(
    (existingSnapshot?.teams ?? []).map((t) => [t.teamNumber, t]),
  );

  // Merge EventMeta (preferring official FIRST metadata for live events)
  const eventSources: VendorId[] = [];
  let eventName = existingSnapshot?.eventMeta.name ?? normalizedEventCode;
  let city = existingSnapshot?.eventMeta.city;
  let state = existingSnapshot?.eventMeta.state;
  let country = existingSnapshot?.eventMeta.country;
  let startDate = existingSnapshot?.eventMeta.startDate;
  let endDate = existingSnapshot?.eventMeta.endDate;
  let ongoing = existingSnapshot?.eventMeta.ongoing;
  let finished = existingSnapshot?.eventMeta.finished;

  const hasFirstPayload = payloads.some(
    (p) =>
      p.vendor === 'first' &&
      (p.teams.length > 0 || p.matches.length > 0 || Boolean(p.eventMeta)),
  );

  const sortedPayloadsForMeta = [...payloads].sort(
    (a, b) =>
      META_PRECEDENCE.indexOf(a.vendor) - META_PRECEDENCE.indexOf(b.vendor),
  );
  for (const p of sortedPayloadsForMeta) {
    eventSources.push(p.vendor);
    const meta = p.eventMeta;
    if (!meta) continue;
    const isFirst = p.vendor === 'first';
    if (meta.name && (eventName === normalizedEventCode || isFirst)) {
      eventName = meta.name;
    }
    city = isFirst && meta.city ? meta.city : (city ?? meta.city);
    state = isFirst && meta.state ? meta.state : (state ?? meta.state);
    country = isFirst && meta.country ? meta.country : (country ?? meta.country);
    startDate = isFirst && meta.startDate ? meta.startDate : (startDate ?? meta.startDate);
    endDate = isFirst && meta.endDate ? meta.endDate : (endDate ?? meta.endDate);
    if (meta.finished !== undefined && (finished === undefined || isFirst)) {
      finished = meta.finished;
    }
    if (meta.ongoing !== undefined && (ongoing === undefined || isFirst)) {
      ongoing = meta.ongoing;
    }
  }

  const live = isEventLive({ startDate, endDate, ongoing, finished }, matches);
  const liveAuthority: EventMeta['liveAuthority'] =
    live && hasFirstPayload ? 'first' : 'blended';

  const eventMeta: EventMeta = {
    season,
    eventCode: normalizedEventCode,
    name: eventName,
    city,
    state,
    country,
    startDate,
    endDate,
    ongoing: live,
    finished,
    liveAuthority,
    sources: Array.from(new Set(eventSources)),
  };

  // Reconcile each team
  const teams: CanonicalTeam[] = [];
  for (const teamNumber of Array.from(teamNumbers).sort((a, b) => a - b)) {
    const existing = existingTeamsMap.get(teamNumber);
    const provenance: Partial<Record<VendorId, VendorTeamSlice>> = {
      ...(existing?.provenance ?? {}),
    };
    const priorEventsList: PriorEventSummary[] = [
      ...(existing?.priorEvents ?? []),
    ];
    const mediaList: MediaItem[] = [...(existing?.media ?? [])];
    let pitNotes: PitNote = existing?.pitNotes
      ? { ...existing.pitNotes }
      : emptyPitNote();

    for (const p of payloads) {
      const entry = p.teams.find((t) => t.teamNumber === teamNumber);
      if (!entry) continue;

      provenance[p.vendor] = {
        vendor: p.vendor,
        fetchedAt: p.fetchedAt,
        name: entry.name,
        location: entry.location,
        rookieYear: entry.rookieYear,
        stats: entry.stats ?? {},
      };

      if (entry.priorEvents) priorEventsList.push(...entry.priorEvents);
      if (entry.media) mediaList.push(...entry.media);

      if (entry.pitNotes) {
        const incomingText = entry.pitNotes.text?.trim() ?? '';
        const mergedTags = Array.from(
          new Set([...(pitNotes.tags ?? []), ...(entry.pitNotes.tags ?? [])]),
        );
        pitNotes = {
          text: pitNotes.text || incomingText,
          drivetrain:
            pitNotes.drivetrain !== 'unknown'
              ? pitNotes.drivetrain
              : (entry.pitNotes.drivetrain ?? 'unknown'),
          autoCapable: pitNotes.autoCapable || Boolean(entry.pitNotes.autoCapable),
          endgameCapable:
            pitNotes.endgameCapable || Boolean(entry.pitNotes.endgameCapable),
          tags: mergedTags,
          updatedAt: pitNotes.updatedAt || entry.pitNotes.updatedAt || now,
        };
      }
    }

    const name =
      pickFirstString(provenance, META_PRECEDENCE, 'name') ??
      existing?.name ??
      `Team ${teamNumber}`;
    const location =
      pickFirstString(provenance, META_PRECEDENCE, 'location') ??
      existing?.location ??
      '';

    let rookieYear: number | null = existing?.rookieYear ?? null;
    for (const v of META_PRECEDENCE) {
      const ry = provenance[v]?.rookieYear;
      if (typeof ry === 'number' && ry > 1990) {
        rookieYear = ry;
        break;
      }
    }

    const derived = computeMatchDerivedStats(teamNumber, matches);
    const agg = matchAggs.byTeam[teamNumber];
    const base = emptyStats();
    const firstStats =
      liveAuthority === 'first' ? provenance.first?.stats : undefined;
    const hasOfficialFirstRecord =
      firstStats !== undefined &&
      ((firstStats.matchesPlayed ?? 0) > 0 ||
        (firstStats.wins ?? 0) + (firstStats.losses ?? 0) + (firstStats.ties ?? 0) > 0);
    const firstWins = firstStats?.wins ?? 0;
    const firstLosses = firstStats?.losses ?? 0;
    const firstTies = firstStats?.ties ?? 0;
    const firstRecordTotal = firstWins + firstLosses + firstTies;
    const firstMatchesPlayed =
      firstStats?.matchesPlayed ?? (firstRecordTotal > 0 ? firstRecordTotal : 0);
    const firstWinRate =
      hasOfficialFirstRecord && firstMatchesPlayed > 0
        ? Math.round(((firstWins + firstTies * 0.5) / firstMatchesPlayed) * 1000) /
          1000
        : null;

    const stats: TeamStats = {
      totalOpr:
        pickFirstNumber(provenance, OPR_PRECEDENCE, 'totalOpr') ??
        agg?.opr ??
        null,
      autoOpr:
        pickFirstNumber(provenance, OPR_PRECEDENCE, 'autoOpr') ??
        agg?.autoOpr ??
        null,
      teleopOpr:
        pickFirstNumber(provenance, OPR_PRECEDENCE, 'teleopOpr') ??
        agg?.teleopOpr ??
        null,
      endgameOpr:
        pickFirstNumber(provenance, OPR_PRECEDENCE, 'endgameOpr') ??
        agg?.endgameOpr ??
        null,
      npOpr:
        pickFirstNumber(provenance, OPR_PRECEDENCE, 'npOpr') ??
        agg?.npOpr ??
        null,
      avgScore:
        derived.avgScore ??
        pickFirstNumber(provenance, OPR_PRECEDENCE, 'avgScore'),
      stdDev:
        derived.stdDev ?? pickFirstNumber(provenance, OPR_PRECEDENCE, 'stdDev'),
      winRate:
        firstWinRate ??
        derived.winRate ??
        pickFirstNumber(provenance, META_PRECEDENCE, 'winRate'),
      avgPenaltiesCommitted:
        derived.avgPenaltiesCommitted ??
        pickFirstNumber(provenance, OPR_PRECEDENCE, 'avgPenaltiesCommitted'),
      matchesPlayed: hasOfficialFirstRecord
        ? firstMatchesPlayed
        : derived.matchesPlayed > 0
          ? derived.matchesPlayed
          : (pickFirstNumber(provenance, META_PRECEDENCE, 'matchesPlayed') ??
            base.matchesPlayed),
      eventRank:
        firstStats?.eventRank ??
        pickFirstNumber(provenance, META_PRECEDENCE, 'eventRank'),
      officialRankingScore:
        firstStats?.officialRankingScore ??
        pickFirstNumber(provenance, META_PRECEDENCE, 'officialRankingScore'),
      wins: hasOfficialFirstRecord
        ? firstWins
        : derived.matchesPlayed > 0
          ? derived.wins
          : (pickFirstNumber(provenance, META_PRECEDENCE, 'wins') ?? 0),
      losses: hasOfficialFirstRecord
        ? firstLosses
        : derived.matchesPlayed > 0
          ? derived.losses
          : (pickFirstNumber(provenance, META_PRECEDENCE, 'losses') ?? 0),
      ties: hasOfficialFirstRecord
        ? firstTies
        : derived.matchesPlayed > 0
          ? derived.ties
          : (pickFirstNumber(provenance, META_PRECEDENCE, 'ties') ?? 0),
    };

    // Detect OPR conflicts between data vendors
    const conflicts: ConflictWarning[] = [];
    const oprReadings: Array<[VendorId, number]> = [];
    for (const v of OPR_PRECEDENCE) {
      const val = provenance[v]?.stats.totalOpr;
      if (typeof val === 'number' && Number.isFinite(val)) {
        oprReadings.push([v, val]);
      }
    }
    if (oprReadings.length >= 2) {
      const vals = oprReadings.map(([, v]) => v);
      const maxVal = Math.max(...vals);
      const minVal = Math.min(...vals);
      const diff = maxVal - minVal;
      if (diff > 10 && diff / Math.max(Math.abs(maxVal), 1) > 0.15) {
        conflicts.push({
          id: `team-opr-${teamNumber}`,
          field: 'totalOpr',
          severity: 'warning',
          message: `Total OPR diverges by ${round1(diff)} pts across vendors.`,
          values: Object.fromEntries(
            oprReadings.map(([v, val]) => [v, round1(val)]),
          ),
        });
      }
    }

    teams.push({
      teamNumber,
      name,
      location,
      rookieYear,
      stats,
      matchAggregates: agg,
      priorEvents: dedupePriorEvents(priorEventsList),
      media: dedupeMedia(mediaList),
      pitNotes,
      picklistStatus: existing?.picklistStatus ?? 'available',
      picklistManualBoost: existing?.picklistManualBoost ?? 0,
      provenance,
      conflicts,
    });
  }

  const rpByTeam = computeTeamRpTracking(
    matches,
    existingSnapshot?.matchObservations,
    teams,
  );
  for (const t of teams) {
    t.rpSummary = rpByTeam[t.teamNumber];
  }

  return {
    id: `${season}:${normalizedEventCode}`,
    season,
    eventCode: normalizedEventCode,
    ourTeamNumber,
    eventMeta,
    teams,
    matches,
    aiBriefs: existingSnapshot?.aiBriefs ?? {},
    qaHistory: existingSnapshot?.qaHistory ?? [],
    matchObservations: existingSnapshot?.matchObservations ?? {},
    runLogs: existingSnapshot?.runLogs ?? [],
    createdAt: existingSnapshot?.createdAt ?? now,
    updatedAt: now,
  };
}
