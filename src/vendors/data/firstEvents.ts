import type {
  TournamentLevel,
  VendorConfig,
  VendorEventPayload,
  VendorMatchInput,
  VendorTeamInput,
} from '../../core/types';
import {
  classifyHttpResponseError,
  classifyThrownError,
  resolveVendorUrl,
  type VendorDiagnosticResult,
} from '../http';

const FIRST_DIRECT_BASE = 'https://ftc-api.firstinspires.org/v2.0';
const FIRST_LOCAL_PROXY = '/proxy/first/v2.0';

function buildBasicAuthHeader(config: VendorConfig): string {
  const user = (config.username ?? '').trim();
  const key = (config.apiKey ?? '').trim();
  if (!user || !key) {
    throw new Error('[FIRST] Both API Username and Authorization Key are required.');
  }
  return `Basic ${btoa(`${user}:${key}`)}`;
}

async function firstGet<T>(
  path: string,
  config: VendorConfig,
  globalProxyUrl?: string,
  signal?: AbortSignal,
): Promise<T> {
  const directUrl = `${FIRST_DIRECT_BASE}${path}`;
  const localUrl = `${FIRST_LOCAL_PROXY}${path}`;
  const url = resolveVendorUrl(
    directUrl,
    localUrl,
    config.proxyMode,
    config.customProxyUrl,
    globalProxyUrl,
  );
  const authHeader = buildBasicAuthHeader(config);

  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        Authorization: authHeader,
        Accept: 'application/json',
      },
      cache: 'no-store',
      signal,
    });
  } catch (err) {
    throw classifyThrownError('first', err);
  }
  if (!res.ok) {
    throw classifyHttpResponseError('first', res);
  }
  return (await res.json()) as T;
}

export async function testFirstConnection(
  season: number,
  config: VendorConfig,
  globalProxyUrl?: string,
): Promise<VendorDiagnosticResult> {
  const t0 = performance.now();
  try {
    await firstGet<unknown>(`/${season}`, config, globalProxyUrl);
    return {
      ok: true,
      kind: 'connected',
      latencyMs: Math.round(performance.now() - t0),
      message: `Connected to FIRST FTC Events API v2.0 (Season ${season}).`,
    };
  } catch (err) {
    const classified = classifyThrownError('first', err);
    return {
      ok: false,
      kind: classified.kind,
      latencyMs: Math.round(performance.now() - t0),
      message: classified.message,
    };
  }
}

interface FirstEventsResp {
  events?: Array<{
    code: string;
    name: string;
    city?: string;
    stateprov?: string;
    country?: string;
    dateStart?: string;
    dateEnd?: string;
  }>;
}

interface FirstTeamsResp {
  pageCurrent?: number;
  pageTotal?: number;
  teamCountTotal?: number;
  teams?: Array<{
    teamNumber: number;
    nameShort?: string;
    nameFull?: string;
    city?: string;
    stateProv?: string;
    country?: string;
    rookieYear?: number;
  }>;
}

export async function fetchAllFirstTeamsPages(
  season: number,
  encodedEventCode: string,
  config: VendorConfig,
  globalProxyUrl?: string,
  signal?: AbortSignal,
): Promise<NonNullable<FirstTeamsResp['teams']>> {
  const firstPage = await firstGet<FirstTeamsResp>(
    `/${season}/teams?eventCode=${encodedEventCode}&page=1`,
    config,
    globalProxyUrl,
    signal,
  );
  const all = [...(firstPage.teams ?? [])];
  const totalPages = firstPage.pageTotal ?? 1;
  for (let page = 2; page <= totalPages; page++) {
    const nextPage = await firstGet<FirstTeamsResp>(
      `/${season}/teams?eventCode=${encodedEventCode}&page=${page}`,
      config,
      globalProxyUrl,
      signal,
    );
    all.push(...(nextPage.teams ?? []));
  }
  return all;
}

interface FirstScheduleResp {
  schedule?: Array<{
    matchNumber: number;
    series?: number;
    tournamentLevel: string;
    startTime?: string;
    teams?: Array<{
      teamNumber: number;
      station: string;
    }>;
  }>;
}

interface FirstMatchesResp {
  matches?: Array<{
    matchNumber: number;
    series?: number;
    tournamentLevel: string;
    actualStartTime?: string;
    scoreRedFinal?: number;
    scoreBlueFinal?: number;
    scoreRedAuto?: number;
    scoreBlueAuto?: number;
    scoreRedFoul?: number;
    scoreBlueFoul?: number;
    teams?: Array<{
      teamNumber: number;
      station: string;
    }>;
  }>;
}

interface FirstRankingsResp {
  rankings?: Array<{
    rank: number;
    teamNumber: number;
    sortOrder1?: number;
    wins: number;
    losses: number;
    ties: number;
    matchesPlayed: number;
  }>;
}

function mapFirstLevel(raw: string): TournamentLevel {
  const u = raw.toUpperCase();
  if (u.includes('QUAL')) return 'QUALIFICATION';
  if (u.includes('SEMI')) return 'SEMIFINAL';
  if (u.includes('FINAL')) return 'FINAL';
  return 'OTHER';
}

export async function fetchFirstEventBundle(
  season: number,
  eventCode: string,
  config: VendorConfig,
  globalProxyUrl?: string,
  signal?: AbortSignal,
): Promise<VendorEventPayload> {
  const code = encodeURIComponent(eventCode.trim().toUpperCase());

  const [
    eventsData,
    allFirstTeams,
    qualSched,
    playoffSched,
    matchesData,
    rankingsData,
  ] = await Promise.all([
    firstGet<FirstEventsResp>(
      `/${season}/events?eventCode=${code}`,
      config,
      globalProxyUrl,
      signal,
    ).catch(() => ({ events: [] })),
    fetchAllFirstTeamsPages(season, code, config, globalProxyUrl, signal),
    firstGet<FirstScheduleResp>(
      `/${season}/schedule/${code}/qual/hybrid`,
      config,
      globalProxyUrl,
      signal,
    ).catch(() => ({ schedule: [] })),
    firstGet<FirstScheduleResp>(
      `/${season}/schedule/${code}/playoff/hybrid`,
      config,
      globalProxyUrl,
      signal,
    ).catch(() => ({ schedule: [] })),
    firstGet<FirstMatchesResp>(
      `/${season}/matches/${code}`,
      config,
      globalProxyUrl,
      signal,
    ).catch(() => ({ matches: [] })),
    firstGet<FirstRankingsResp>(
      `/${season}/rankings/${code}`,
      config,
      globalProxyUrl,
      signal,
    ).catch(() => ({ rankings: [] })),
  ]);

  const ev = eventsData.events?.[0];
  const rankMap = new Map<
    number,
    NonNullable<FirstRankingsResp['rankings']>[number]
  >();
  for (const r of rankingsData.rankings ?? []) {
    rankMap.set(r.teamNumber, r);
  }

  const teamsByNum = new Map<number, VendorTeamInput>();
  for (const t of allFirstTeams) {
    const rank = rankMap.get(t.teamNumber);
    teamsByNum.set(t.teamNumber, {
      teamNumber: t.teamNumber,
      name: t.nameShort || t.nameFull,
      location: [t.city, t.stateProv, t.country].filter(Boolean).join(', '),
      rookieYear: t.rookieYear,
      stats: rank
        ? {
            eventRank: rank.rank,
            officialRankingScore:
              typeof rank.sortOrder1 === 'number' ? rank.sortOrder1 : undefined,
            wins: rank.wins,
            losses: rank.losses,
            ties: rank.ties,
            matchesPlayed: rank.matchesPlayed,
          }
        : undefined,
    });
  }
  for (const r of rankingsData.rankings ?? []) {
    if (!teamsByNum.has(r.teamNumber)) {
      teamsByNum.set(r.teamNumber, {
        teamNumber: r.teamNumber,
        stats: {
          eventRank: r.rank,
          officialRankingScore:
            typeof r.sortOrder1 === 'number' ? r.sortOrder1 : undefined,
          wins: r.wins,
          losses: r.losses,
          ties: r.ties,
          matchesPlayed: r.matchesPlayed,
        },
      });
    }
  }
  const teams = Array.from(teamsByNum.values());

  const matchMap = new Map<string, VendorMatchInput>();

  for (const s of [...(qualSched.schedule ?? []), ...(playoffSched.schedule ?? [])]) {
    const level = mapFirstLevel(s.tournamentLevel);
    const series = level === 'QUALIFICATION' ? 1 : Math.max(1, s.series ?? 1);
    const key = `${level}:${series}:${s.matchNumber}`;
    const red = (s.teams ?? [])
      .filter((t) => t.station.toUpperCase().startsWith('RED'))
      .map((t) => t.teamNumber);
    const blue = (s.teams ?? [])
      .filter((t) => t.station.toUpperCase().startsWith('BLUE'))
      .map((t) => t.teamNumber);
    matchMap.set(key, {
      matchKey: key,
      tournamentLevel: level,
      matchNumber: s.matchNumber,
      series,
      scheduledTime: s.startTime,
      played: false,
      red,
      blue,
    });
  }

  for (const m of matchesData.matches ?? []) {
    const level = mapFirstLevel(m.tournamentLevel);
    const series = level === 'QUALIFICATION' ? 1 : Math.max(1, m.series ?? 1);
    const key = `${level}:${series}:${m.matchNumber}`;
    const red = (m.teams ?? [])
      .filter((t) => t.station.toUpperCase().startsWith('RED'))
      .map((t) => t.teamNumber);
    const blue = (m.teams ?? [])
      .filter((t) => t.station.toUpperCase().startsWith('BLUE'))
      .map((t) => t.teamNumber);
    const played =
      typeof m.scoreRedFinal === 'number' && typeof m.scoreBlueFinal === 'number';
    const prev = matchMap.get(key);
    matchMap.set(key, {
      matchKey: key,
      tournamentLevel: level,
      matchNumber: m.matchNumber,
      series,
      scheduledTime: m.actualStartTime ?? prev?.scheduledTime,
      played,
      red: red.length > 0 ? red : (prev?.red ?? []),
      blue: blue.length > 0 ? blue : (prev?.blue ?? []),
      scores: played
        ? {
            redTotal: m.scoreRedFinal!,
            blueTotal: m.scoreBlueFinal!,
            redAuto: m.scoreRedAuto,
            blueAuto: m.scoreBlueAuto,
            redFoul: m.scoreBlueFoul, // foul points awarded to red come from blue fouls
            blueFoul: m.scoreRedFoul,
          }
        : undefined,
    });
  }

  const firstMatches = Array.from(matchMap.values());
  const hasPlayed = firstMatches.some((m) => m.played);
  const hasUpcoming = firstMatches.some((m) => !m.played);
  const nowMs = Date.now();
  const startMs = ev?.dateStart ? Date.parse(ev.dateStart) : NaN;
  const endMs = ev?.dateEnd ? Date.parse(ev.dateEnd) : startMs;
  const withinWindow =
    Number.isFinite(startMs) &&
    nowMs >= startMs - 12 * 3600_000 &&
    nowMs <= (Number.isFinite(endMs) ? endMs : startMs) + 36 * 3600_000;

  return {
    vendor: 'first',
    fetchedAt: new Date().toISOString(),
    eventMeta: ev
      ? {
          season,
          eventCode: ev.code,
          name: ev.name,
          city: ev.city,
          state: ev.stateprov,
          country: ev.country,
          startDate: ev.dateStart,
          endDate: ev.dateEnd,
          ongoing: (hasPlayed && hasUpcoming) || withinWindow,
        }
      : undefined,
    teams,
    matches: firstMatches,
  };
}
