import type {
  MediaItem,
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

const TOA_DIRECT_BASE = 'https://theorangealliance.org/api';
const TOA_LOCAL_PROXY = '/proxy/toa';

export function toToaSeasonKey(season: number): string {
  const startTwo = String(season).slice(-2);
  const endTwo = String(season + 1).slice(-2);
  return `${startTwo}${endTwo}`;
}

async function toaGet<T>(
  path: string,
  config: VendorConfig,
  globalProxyUrl?: string,
  signal?: AbortSignal,
): Promise<T> {
  const key = (config.apiKey ?? '').trim();
  if (!key) {
    throw new Error('[TOA] X-TOA-Key is required.');
  }
  const url = resolveVendorUrl(
    `${TOA_DIRECT_BASE}${path}`,
    `${TOA_LOCAL_PROXY}${path}`,
    config.proxyMode,
    config.customProxyUrl,
    globalProxyUrl,
  );
  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        'Content-Type': 'application/json',
        'X-TOA-Key': key,
        'X-Application-Origin': 'ftc-scout',
        Accept: 'application/json',
      },
      cache: 'no-store',
      signal,
    });
  } catch (err) {
    throw classifyThrownError('toa', err);
  }
  if (!res.ok) {
    let detail = '';
    try {
      const errBody = (await res.json()) as {
        _message?: string;
        message?: string;
      };
      detail = errBody._message || errBody.message || '';
    } catch {
      // Ignore non-JSON error body
    }
    throw classifyHttpResponseError('toa', res, detail);
  }
  return (await res.json()) as T;
}

export async function testToaConnection(
  config: VendorConfig,
  globalProxyUrl?: string,
): Promise<VendorDiagnosticResult> {
  const t0 = performance.now();
  try {
    const seasons = await toaGet<unknown[]>('/seasons', config, globalProxyUrl);
    return {
      ok: true,
      kind: 'connected',
      latencyMs: Math.round(performance.now() - t0),
      message: `Connected to The Orange Alliance API (${Array.isArray(seasons) ? seasons.length : 0} seasons).`,
    };
  } catch (err) {
    const classified = classifyThrownError('toa', err);
    return {
      ok: false,
      kind: classified.kind,
      latencyMs: Math.round(performance.now() - t0),
      message: classified.message,
    };
  }
}

interface ToaEventItem {
  event_key: string;
  first_event_code?: string;
  event_name: string;
  city?: string;
  state_prov?: string;
  country?: string;
  start_date?: string;
  end_date?: string;
}

interface ToaEventParticipant {
  team_number: number;
  team?: {
    team_name_short?: string;
    city?: string;
    state_prov?: string;
    country?: string;
    rookie_year?: number;
  };
}

interface ToaRankingItem {
  team_key: string;
  rank: number;
  wins: number;
  losses: number;
  ties: number;
  opr?: number;
  np_opr?: number;
  played?: number;
}

interface ToaMatchItem {
  match_key: string;
  match_name: string;
  tournament_level: number;
  scheduled_time?: string;
  red_score?: number;
  blue_score?: number;
  red_auto_score?: number;
  blue_auto_score?: number;
  red_tele_score?: number;
  blue_tele_score?: number;
  red_end_score?: number;
  blue_end_score?: number;
  red_penalty?: number;
  blue_penalty?: number;
  participants?: Array<{
    team_key: string;
    station: number;
  }>;
}

interface ToaMediaItem {
  media_key: string;
  media_title?: string;
  media_link: string;
  media_type?: number;
}

function mapToaTournamentLevel(level: number): TournamentLevel {
  if (level === 1) return 'QUALIFICATION';
  if (level >= 20 && level < 40) return 'SEMIFINAL';
  if (level >= 40) return 'FINAL';
  return 'OTHER';
}

export async function fetchToaEventBundle(
  season: number,
  eventCode: string,
  config: VendorConfig,
  globalProxyUrl?: string,
  signal?: AbortSignal,
): Promise<VendorEventPayload> {
  const seasonKey = toToaSeasonKey(season);
  const upperCode = eventCode.trim().toUpperCase();

  let eventMetaObj: ToaEventItem | undefined;
  let toaEventKey = upperCode;

  if (!upperCode.includes('-')) {
    const events = await toaGet<ToaEventItem[]>(
      `/event/?season_key=${seasonKey}`,
      config,
      globalProxyUrl,
      signal,
    );
    eventMetaObj = events.find(
      (e) =>
        e.first_event_code?.toUpperCase() === upperCode ||
        e.event_key.toUpperCase() === upperCode ||
        e.event_key.toUpperCase().endsWith(`-${upperCode}`),
    );
    if (!eventMetaObj) {
      throw new Error(
        `[TOA] Could not map FIRST event code ${upperCode} to a TOA event key for season ${seasonKey}.`,
      );
    }
    toaEventKey = eventMetaObj.event_key;
  } else {
    const list = await toaGet<ToaEventItem[]>(
      `/event/${encodeURIComponent(upperCode)}`,
      config,
      globalProxyUrl,
      signal,
    ).catch(() => []);
    eventMetaObj = list[0];
  }

  const [participants, rankings, rawMatches] = await Promise.all([
    toaGet<ToaEventParticipant[]>(
      `/event/${encodeURIComponent(toaEventKey)}/teams`,
      config,
      globalProxyUrl,
      signal,
    ),
    toaGet<ToaRankingItem[]>(
      `/event/${encodeURIComponent(toaEventKey)}/rankings`,
      config,
      globalProxyUrl,
      signal,
    ).catch(() => []),
    toaGet<ToaMatchItem[]>(
      `/event/${encodeURIComponent(toaEventKey)}/matches`,
      config,
      globalProxyUrl,
      signal,
    ).catch(() => []),
  ]);

  const rankMap = new Map<number, ToaRankingItem>();
  for (const r of rankings) {
    const num = Number(r.team_key);
    if (Number.isFinite(num)) rankMap.set(num, r);
  }

  const teams: VendorTeamInput[] = participants.map((p) => {
    const r = rankMap.get(p.team_number);
    return {
      teamNumber: p.team_number,
      name: p.team?.team_name_short,
      location: [p.team?.city, p.team?.state_prov, p.team?.country]
        .filter(Boolean)
        .join(', '),
      rookieYear: p.team?.rookie_year,
      stats: r
        ? {
            totalOpr: typeof r.opr === 'number' ? r.opr : undefined,
            npOpr: typeof r.np_opr === 'number' ? r.np_opr : undefined,
            eventRank: r.rank,
            wins: r.wins,
            losses: r.losses,
            ties: r.ties,
            matchesPlayed: r.played,
          }
        : undefined,
    };
  });

  const matches: VendorMatchInput[] = rawMatches.map((m, idx) => {
    const level = mapToaTournamentLevel(m.tournament_level);
    const nums = Array.from(m.match_name.matchAll(/\d+/g)).map((x) =>
      Number(x[0]),
    );
    const series =
      level === 'QUALIFICATION'
        ? 1
        : nums.length >= 2
          ? Math.max(1, nums[0])
          : 1;
    const matchNumber =
      level === 'QUALIFICATION'
        ? (nums[0] ?? idx + 1)
        : nums.length >= 2
          ? nums[1]
          : (nums[0] ?? idx + 1);
    const red = (m.participants ?? [])
      .filter((pt) => pt.station >= 11 && pt.station <= 19)
      .map((pt) => Number(pt.team_key))
      .filter(Number.isFinite);
    const blue = (m.participants ?? [])
      .filter((pt) => pt.station >= 21 && pt.station <= 29)
      .map((pt) => Number(pt.team_key))
      .filter(Number.isFinite);
    const played =
      typeof m.red_score === 'number' &&
      typeof m.blue_score === 'number' &&
      m.red_score >= 0 &&
      m.blue_score >= 0;

    return {
      matchKey: `${level}:${series}:${matchNumber}`,
      label: level === 'QUALIFICATION' ? `Q-${matchNumber}` : m.match_name,
      tournamentLevel: level,
      matchNumber,
      series,
      scheduledTime: m.scheduled_time,
      played,
      red,
      blue,
      scores: played
        ? {
            redTotal: m.red_score!,
            blueTotal: m.blue_score!,
            redAuto: m.red_auto_score,
            blueAuto: m.blue_auto_score,
            redTeleop: m.red_tele_score,
            blueTeleop: m.blue_tele_score,
            redEndgame: m.red_end_score,
            blueEndgame: m.blue_end_score,
            redFoul: m.red_penalty,
            blueFoul: m.blue_penalty,
          }
        : undefined,
    };
  });

  return {
    vendor: 'toa',
    fetchedAt: new Date().toISOString(),
    eventMeta: eventMetaObj
      ? {
          season,
          eventCode: upperCode,
          name: eventMetaObj.event_name,
          city: eventMetaObj.city,
          state: eventMetaObj.state_prov,
          country: eventMetaObj.country,
          startDate: eventMetaObj.start_date,
          endDate: eventMetaObj.end_date,
        }
      : undefined,
    teams,
    matches,
  };
}

export async function fetchToaTeamMedia(
  season: number,
  teamNumber: number,
  config: VendorConfig,
  globalProxyUrl?: string,
  signal?: AbortSignal,
): Promise<MediaItem[]> {
  const seasonKey = toToaSeasonKey(season);
  const items = await toaGet<ToaMediaItem[]>(
    `/team/${teamNumber}/media/${seasonKey}`,
    config,
    globalProxyUrl,
    signal,
  ).catch(() => []);

  return items
    .filter((i) => Boolean(i.media_link))
    .map((i) => ({
      id: `toa-${i.media_key}`,
      type: i.media_type === 0 || /imgur|jpg|jpeg|png|webp/i.test(i.media_link)
        ? 'image'
        : 'video',
      title: i.media_title?.trim() || `Team ${teamNumber} Media`,
      url: i.media_link,
      source: 'toa' as const,
    }));
}
