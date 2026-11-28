import type {
  AllianceMatchDetail,
  MatchDetailCategory,
  PriorEventSummary,
  TeamAwardSummary,
  TeamCareerHistory,
  TeamSeasonRecord,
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

const FTCSCOUT_GQL = 'https://api.ftcscout.org/graphql';
const FTCSCOUT_REST = 'https://api.ftcscout.org/rest/v1';

export interface FtcScoutLocation {
  venue?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
}

export interface FtcScoutEventHit {
  code: string;
  name: string;
  type?: string;
  venue?: string;
  city?: string;
  state?: string;
  country?: string;
  start?: string;
  end?: string;
  hasMatches?: boolean;
  ongoing?: boolean;
  finished?: boolean;
}

export interface FtcScoutTeamHit {
  number: number;
  name: string;
  schoolName?: string;
  rookieYear?: number;
  city?: string;
  state?: string;
  country?: string;
  quickStats?: {
    tot?: number;
    totRank?: number;
    auto?: number;
    dc?: number;
    eg?: number;
  };
  events: FtcScoutEventHit[];
}

function mapLocation(loc?: FtcScoutLocation | null): {
  venue?: string;
  city?: string;
  state?: string;
  country?: string;
} {
  if (!loc) return {};
  return {
    venue: loc.venue ?? undefined,
    city: loc.city ?? undefined,
    state: loc.state ?? undefined,
    country: loc.country ?? undefined,
  };
}

function formatLocation(loc?: FtcScoutLocation | null): string {
  if (!loc) return '';
  return [loc.city, loc.state, loc.country].filter(Boolean).join(', ');
}

async function gqlQuery<T>(
  query: string,
  variables: Record<string, unknown>,
  config: VendorConfig,
  globalProxyUrl?: string,
  signal?: AbortSignal,
): Promise<T> {
  const url = resolveVendorUrl(
    FTCSCOUT_GQL,
    null,
    config.proxyMode,
    config.customProxyUrl,
    globalProxyUrl,
  );
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, variables }),
      cache: 'no-store',
      signal,
    });
  } catch (err) {
    throw classifyThrownError('ftcscout', err);
  }
  if (!res.ok) {
    throw classifyHttpResponseError('ftcscout', res);
  }
  const json = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (json.errors && json.errors.length > 0 && !json.data) {
    throw new Error(json.errors.map((e) => e.message).join('; '));
  }
  if (!json.data) {
    throw new Error('Empty response from FTCScout GraphQL');
  }
  return json.data;
}

async function restGet<T>(
  path: string,
  config: VendorConfig,
  globalProxyUrl?: string,
  signal?: AbortSignal,
): Promise<T | null> {
  const url = resolveVendorUrl(
    `${FTCSCOUT_REST}${path}`,
    null,
    config.proxyMode,
    config.customProxyUrl,
    globalProxyUrl,
  );
  try {
    const res = await fetch(url, { cache: 'no-store', signal });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function testFtcScoutConnection(
  config: VendorConfig,
  globalProxyUrl?: string,
): Promise<VendorDiagnosticResult> {
  const t0 = performance.now();
  try {
    await gqlQuery<{ eventsSearch: Array<{ code: string }> }>(
      `query Ping { eventsSearch(season: 2024, limit: 1) { code } }`,
      {},
      config,
      globalProxyUrl,
    );
    return {
      ok: true,
      kind: 'connected',
      latencyMs: Math.round(performance.now() - t0),
      message: 'Connected to FTCScout GraphQL API (zero-key public access).',
    };
  } catch (err) {
    const classified = classifyThrownError('ftcscout', err);
    return {
      ok: false,
      kind: classified.kind,
      latencyMs: Math.round(performance.now() - t0),
      message: classified.message,
    };
  }
}

interface RawGqlEventSearchNode {
  code: string;
  name: string;
  type?: string;
  start?: string;
  end?: string;
  hasMatches?: boolean;
  ongoing?: boolean;
  finished?: boolean;
  location?: FtcScoutLocation | null;
}

function mapEventSearchNode(ev: RawGqlEventSearchNode): FtcScoutEventHit {
  const loc = mapLocation(ev.location);
  return {
    code: ev.code,
    name: ev.name,
    type: ev.type,
    start: ev.start,
    end: ev.end,
    hasMatches: ev.hasMatches,
    ongoing: ev.ongoing,
    finished: ev.finished,
    ...loc,
  };
}

export const FTC_REGION_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'All', label: 'All Regions (Global)' },
  { value: 'UnitedStates', label: 'United States (All)' },
  { value: 'International', label: 'International (All)' },
  { value: 'USCA', label: 'California (All)' },
  { value: 'USCANO', label: 'California — Northern' },
  { value: 'USCALA', label: 'California — Los Angeles' },
  { value: 'USCASD', label: 'California — San Diego' },
  { value: 'USTX', label: 'Texas (All)' },
  { value: 'USNY', label: 'New York (All)' },
  { value: 'USWA', label: 'Washington' },
  { value: 'USMA', label: 'Massachusetts' },
  { value: 'USMI', label: 'Michigan' },
  { value: 'USFL', label: 'Florida' },
  { value: 'USNJ', label: 'New Jersey' },
  { value: 'USPA', label: 'Pennsylvania' },
  { value: 'USOH', label: 'Ohio' },
  { value: 'USIL', label: 'Illinois' },
  { value: 'USGA', label: 'Georgia' },
  { value: 'USVA', label: 'Virginia' },
  { value: 'USNC', label: 'North Carolina' },
  { value: 'USCO', label: 'Colorado' },
  { value: 'USOR', label: 'Oregon' },
  { value: 'USMD', label: 'Maryland' },
  { value: 'USMN', label: 'Minnesota' },
  { value: 'USWI', label: 'Wisconsin' },
  { value: 'USIN', label: 'Indiana' },
  { value: 'USAZ', label: 'Arizona' },
  { value: 'CAON', label: 'Canada — Ontario' },
  { value: 'CAAB', label: 'Canada — Alberta' },
  { value: 'CABC', label: 'Canada — BC' },
  { value: 'GB', label: 'United Kingdom' },
  { value: 'CN', label: 'China' },
  { value: 'AU', label: 'Australia' },
  { value: 'IL', label: 'Israel' },
  { value: 'NL', label: 'Netherlands' },
  { value: 'RO', label: 'Romania' },
  { value: 'KR', label: 'South Korea' },
  { value: 'JP', label: 'Japan' },
  { value: 'MX', label: 'Mexico' },
  { value: 'BR', label: 'Brazil' },
  { value: 'IN', label: 'India' },
];

export function parseTeamNumberList(rawText: string): number[] {
  const seen = new Set<number>();
  const matches = rawText.match(/\d+/g) ?? [];
  for (const m of matches) {
    const num = Number(m);
    if (Number.isInteger(num) && num > 0 && num < 1000000) {
      seen.add(num);
    }
  }
  return Array.from(seen);
}

export async function searchFtcScoutEvents(
  season: number,
  searchText: string,
  config: VendorConfig,
  globalProxyUrl?: string,
  signal?: AbortSignal,
  options?: { hasMatches?: boolean; limit?: number | null; region?: string },
): Promise<FtcScoutEventHit[]> {
  const limit = options?.limit === undefined ? 100 : options.limit;
  const regionVar =
    options?.region && options.region !== 'All' ? options.region : undefined;
  const data = await gqlQuery<{ eventsSearch: RawGqlEventSearchNode[] }>(
    `query SearchEvents($season: Int!, $searchText: String, $hasMatches: Boolean, $limit: Int, $region: RegionOption) {
      eventsSearch(season: $season, searchText: $searchText, hasMatches: $hasMatches, limit: $limit, region: $region) {
        code
        name
        type
        start
        end
        hasMatches
        ongoing
        finished
        location {
          venue
          city
          state
          country
        }
      }
    }`,
    {
      season,
      searchText: searchText.trim() || null,
      hasMatches: options?.hasMatches,
      limit: limit && limit > 0 ? limit : null,
      region: regionVar,
    },
    config,
    globalProxyUrl,
    signal,
  );
  return (data.eventsSearch ?? []).map(mapEventSearchNode);
}

interface RawGqlTeamSearchNode {
  number: number;
  name: string;
  schoolName?: string;
  rookieYear?: number;
  location?: FtcScoutLocation | null;
  quickStats?: {
    tot?: { value: number; rank: number };
    auto?: { value: number };
    dc?: { value: number };
    eg?: { value: number };
  } | null;
  events?: Array<{
    eventCode: string;
    event?: RawGqlEventSearchNode | null;
  }>;
}

function mapTeamSearchNode(node: RawGqlTeamSearchNode): FtcScoutTeamHit {
  const loc = mapLocation(node.location);
  const events: FtcScoutEventHit[] = [];
  for (const tep of node.events ?? []) {
    if (tep.event) {
      events.push(mapEventSearchNode(tep.event));
    } else if (tep.eventCode) {
      events.push({ code: tep.eventCode, name: tep.eventCode });
    }
  }
  events.sort((a, b) => (b.start ?? '').localeCompare(a.start ?? ''));

  return {
    number: node.number,
    name: node.name,
    schoolName: node.schoolName || undefined,
    rookieYear: node.rookieYear,
    city: loc.city,
    state: loc.state,
    country: loc.country,
    quickStats: node.quickStats
      ? {
          tot: node.quickStats.tot?.value,
          totRank: node.quickStats.tot?.rank,
          auto: node.quickStats.auto?.value,
          dc: node.quickStats.dc?.value,
          eg: node.quickStats.eg?.value,
        }
      : undefined,
    events,
  };
}

const TEAM_SEARCH_FIELDS = `
  number
  name
  schoolName
  rookieYear
  location {
    city
    state
    country
  }
  quickStats(season: $season) {
    tot { value rank }
    auto { value }
    dc { value }
    eg { value }
  }
  events(season: $season) {
    eventCode
    event {
      code
      name
      type
      start
      end
      hasMatches
      ongoing
      finished
      location {
        venue
        city
        state
        country
      }
    }
  }
`;

export async function searchFtcScoutTeams(
  searchText: string,
  season: number,
  config: VendorConfig,
  globalProxyUrl?: string,
  signal?: AbortSignal,
  limit: number | null = 100,
  region?: string,
): Promise<FtcScoutTeamHit[]> {
  const trimmed = searchText.trim();
  const isPureInt = /^\d+$/.test(trimmed);
  const exactNum = isPureInt ? Number(trimmed) : null;
  const regionVar = region && region !== 'All' ? region : undefined;

  const searchPromise = gqlQuery<{ teamsSearch: RawGqlTeamSearchNode[] }>(
    `query SearchTeams($searchText: String, $season: Int!, $limit: Int, $region: RegionOption) {
      teamsSearch(searchText: $searchText, limit: $limit, region: $region) {
        ${TEAM_SEARCH_FIELDS}
      }
    }`,
    {
      searchText: trimmed || null,
      season,
      limit: limit && limit > 0 ? limit : null,
      region: regionVar,
    },
    config,
    globalProxyUrl,
    signal,
  );

  const exactPromise =
    exactNum !== null && exactNum > 0
      ? gqlQuery<{ teamByNumber: RawGqlTeamSearchNode | null }>(
          `query ExactTeam($number: Int!, $season: Int!) {
            teamByNumber(number: $number) {
              ${TEAM_SEARCH_FIELDS}
            }
          }`,
          { number: exactNum, season },
          config,
          globalProxyUrl,
          signal,
        ).catch(() => ({ teamByNumber: null }))
      : Promise.resolve({ teamByNumber: null });

  const [searchData, exactData] = await Promise.all([searchPromise, exactPromise]);

  const seen = new Set<number>();
  const out: FtcScoutTeamHit[] = [];

  if (exactData.teamByNumber) {
    seen.add(exactData.teamByNumber.number);
    out.push(mapTeamSearchNode(exactData.teamByNumber));
  }

  for (const node of searchData.teamsSearch ?? []) {
    if (seen.has(node.number)) continue;
    seen.add(node.number);
    out.push(mapTeamSearchNode(node));
  }

  return out;
}

interface TepRecordPageResp {
  tepRecords: {
    count: number;
    offset: number;
    data: Array<{
      noFilterRank?: number;
      data: {
        teamNumber: number;
        eventCode: string;
        team?: {
          number: number;
          name?: string;
          rookieYear?: number;
          location?: FtcScoutLocation | null;
          quickStats?: {
            tot?: { value: number; rank: number };
            auto?: { value: number };
            dc?: { value: number };
            eg?: { value: number };
          } | null;
        } | null;
        event?: {
          code: string;
          name: string;
          start?: string;
        } | null;
      };
    }>;
  };
}

export interface FetchAllTeamsParams {
  season: number;
  region?: string;
  maxTeams?: number | null;
  config: VendorConfig;
  globalProxyUrl?: string;
  signal?: AbortSignal;
  onPageProgress?: (progress: {
    fetchedRecords: number;
    totalRecords: number;
    uniqueTeams: number;
  }) => void;
}

export async function fetchFtcScoutAllTeams(
  params: FetchAllTeamsParams,
): Promise<VendorEventPayload> {
  const {
    season,
    region = 'All',
    maxTeams = null,
    config,
    globalProxyUrl,
    signal,
    onPageProgress,
  } = params;

  const regionVar = region && region !== 'All' ? region : 'All';
  const pageSize = 50;
  let skip = 0;
  let totalRecords = 0;

  const teamMap = new Map<number, VendorTeamInput>();

  while (true) {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const resp = await gqlQuery<TepRecordPageResp>(
      `query AllTeamsPage($season: Int!, $region: RegionOption, $skip: Int!, $take: Int!) {
        tepRecords(season: $season, region: $region, skip: $skip, take: $take) {
          count
          offset
          data {
            noFilterRank
            data {
              teamNumber
              eventCode
              team {
                number
                name
                rookieYear
                location {
                  city
                  state
                  country
                }
                quickStats(season: $season) {
                  tot { value rank }
                  auto { value }
                  dc { value }
                  eg { value }
                }
              }
              event {
                code
                name
                start
              }
            }
          }
        }
      }`,
      { season, region: regionVar, skip, take: pageSize },
      config,
      globalProxyUrl,
      signal,
    );

    const page = resp.tepRecords;
    totalRecords = page.count;
    const rows = page.data ?? [];

    for (const row of rows) {
      const rec = row.data;
      const tNum = rec.teamNumber;
      if (!tNum || tNum <= 0) continue;

      let existing = teamMap.get(tNum);
      if (!existing) {
        if (maxTeams !== null && teamMap.size >= maxTeams) {
          continue;
        }
        const t = rec.team;
        const qs = t?.quickStats;
        existing = {
          teamNumber: tNum,
          name: t?.name,
          location: formatLocation(t?.location),
          rookieYear: t?.rookieYear,
          stats: {
            totalOpr: qs?.tot?.value ?? undefined,
            autoOpr: qs?.auto?.value ?? undefined,
            teleopOpr: qs?.dc?.value ?? undefined,
            endgameOpr: qs?.eg?.value ?? undefined,
            eventRank: qs?.tot?.rank ?? row.noFilterRank ?? undefined,
          },
          priorEvents: [],
        };
        teamMap.set(tNum, existing);
      }

      if (rec.event || rec.eventCode) {
        existing.priorEvents = existing.priorEvents ?? [];
        existing.priorEvents.push({
          eventCode: rec.event?.code ?? rec.eventCode,
          eventName: rec.event?.name ?? rec.eventCode,
          date: rec.event?.start,
          source: 'ftcscout',
        });
      }
    }

    skip += rows.length;
    onPageProgress?.({
      fetchedRecords: Math.min(skip, totalRecords),
      totalRecords,
      uniqueTeams: teamMap.size,
    });

    if (rows.length === 0 || skip >= totalRecords) break;
    if (maxTeams !== null && teamMap.size >= maxTeams) break;
  }

  // Fallback for upcoming/unplayed seasons where tepRecords has 0 match participations
  if (teamMap.size === 0) {
    const fallbackTeams = await searchFtcScoutTeams(
      '',
      season,
      config,
      globalProxyUrl,
      signal,
      maxTeams ?? 5000,
      regionVar,
    );
    for (const ft of fallbackTeams) {
      teamMap.set(ft.number, {
        teamNumber: ft.number,
        name: ft.name,
        location: [ft.city, ft.state, ft.country].filter(Boolean).join(', '),
        rookieYear: ft.rookieYear,
        stats: ft.quickStats
          ? {
              totalOpr: ft.quickStats.tot,
              autoOpr: ft.quickStats.auto,
              teleopOpr: ft.quickStats.dc,
              endgameOpr: ft.quickStats.eg,
              eventRank: ft.quickStats.totRank,
            }
          : undefined,
        priorEvents: ft.events.map((ev) => ({
          eventCode: ev.code,
          eventName: ev.name,
          date: ev.start,
          source: 'ftcscout' as const,
        })),
      });
    }
  }

  const eventCode =
    regionVar === 'All' ? 'GLOBAL-ALL' : `REGION-${regionVar.toUpperCase()}`;
  const eventName =
    regionVar === 'All'
      ? `Global All Teams (${season})`
      : `Region ${regionVar} — All Teams (${season})`;

  return {
    vendor: 'ftcscout',
    fetchedAt: new Date().toISOString(),
    eventMeta: {
      season,
      eventCode,
      name: eventName,
    },
    teams: Array.from(teamMap.values()),
    matches: [],
  };
}

interface GqlEventResponse {
  eventByCode: {
    code: string;
    name: string;
    location?: FtcScoutLocation | null;
    start?: string;
    end?: string;
    ongoing?: boolean;
    finished?: boolean;
    teams?: Array<{
      teamNumber: number;
      team?: {
        number: number;
        name?: string;
        location?: FtcScoutLocation | null;
        rookieYear?: number;
        quickStats?: {
          tot?: { value: number; rank: number };
          auto?: { value: number; rank: number };
          dc?: { value: number; rank: number };
          eg?: { value: number; rank: number };
        };
      };
    }>;
    matches?: Array<{
      id: number;
      matchNum: number;
      series?: number;
      tournamentLevel: string;
      hasBeenPlayed: boolean;
      scheduledStartTime?: string;
      teams: Array<{
        teamNumber: number;
        alliance: string;
        station?: string;
      }>;
    }>;
  } | null;
}

interface RestMatchItem {
  id?: number;
  matchNum?: number;
  series?: number;
  tournamentLevel: string;
  hasBeenPlayed: boolean;
  scheduledStartTime?: string;
  scores?: {
    red?: Record<string, unknown>;
    blue?: Record<string, unknown>;
  };
  teams: Array<{
    teamNumber: number;
    alliance: string;
    station?: string;
  }>;
}

function stationRank(station?: string): number {
  const s = (station ?? '').toLowerCase();
  if (s === 'one' || s === '1') return 1;
  if (s === 'two' || s === '2') return 2;
  if (s === 'three' || s === '3') return 3;
  return 99;
}

function asNum(
  raw: Record<string, unknown>,
  key: string,
): number | undefined {
  const v = raw[key];
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

function asBool(
  raw: Record<string, unknown>,
  key: string,
): boolean | undefined {
  const v = raw[key];
  return typeof v === 'boolean' ? v : undefined;
}

function asStatus(
  raw: Record<string, unknown>,
  key: string,
): boolean | number | string | undefined {
  const v = raw[key];
  if (typeof v === 'boolean' || typeof v === 'string') return v;
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  return undefined;
}

/**
 * Extracts normalized granular alliance breakdown metrics (Leave, Park, season elements,
 * fouls, NP score, and official bonus RP flags) from an FTCScout REST match score object.
 */
export function extractFtcScoutAllianceDetail(
  raw: Record<string, unknown> | undefined,
  season: number,
): AllianceMatchDetail | undefined {
  if (!raw || typeof raw !== 'object') return undefined;

  const detectedSeason = asNum(raw, 'season') ?? season;
  const categories: MatchDetailCategory[] = [];

  const is2026 =
    detectedSeason === 2026 ||
    'autoHivePoints' in raw ||
    'dcFlowerPoints' in raw ||
    'swarmRp' in raw;
  const is2025 =
    !is2026 &&
    (detectedSeason === 2025 ||
      'autoArtifactPoints' in raw ||
      'dcBasePoints' in raw ||
      'movementRp' in raw);
  const is2024 =
    !is2026 &&
    !is2025 &&
    (detectedSeason === 2024 ||
      'autoSamplePoints' in raw ||
      'autoSpecimenPoints' in raw);

  const minorsCommitted = asNum(raw, 'minorsCommitted');
  const majorsCommitted = asNum(raw, 'majorsCommitted');
  const minorsByOpp = asNum(raw, 'minorsByOpp');
  const majorsByOpp = asNum(raw, 'majorsByOpp');
  const penaltyPointsCommitted = asNum(raw, 'penaltyPointsCommitted');
  const penaltyPointsByOpp = asNum(raw, 'penaltyPointsByOpp');
  const totalPointsNp = asNum(raw, 'totalPointsNp');

  let autoLeavePoints = asNum(raw, 'autoLeavePoints');
  let autoLeave1 = asStatus(raw, 'autoLeave1');
  let autoLeave2 = asStatus(raw, 'autoLeave2');
  let autoParkPoints = asNum(raw, 'autoParkPoints');
  let autoPark1 = asStatus(raw, 'autoPark1');
  let autoPark2 = asStatus(raw, 'autoPark2');
  let dcParkPoints = asNum(raw, 'dcParkPoints');
  let dcPark1 = asStatus(raw, 'dcPark1');
  let dcPark2 = asStatus(raw, 'dcPark2');
  let bonusRp: AllianceMatchDetail['bonusRp'];
  let hiveTips: number | undefined;
  let autoHiveTips: number | undefined;
  let dcHiveTips: number | undefined;
  let autoHivePoints: number | undefined;
  let dcHivePoints: number | undefined;
  let dcFlowerPoints: number | undefined;
  let dcGardenPoints: number | undefined;

  if (is2026) {
    autoPark1 = asStatus(raw, 'autoParkPoints1') ?? autoPark1;
    autoPark2 = asStatus(raw, 'autoParkPoints2') ?? autoPark2;
    dcPark1 = asStatus(raw, 'dcParkPoints1') ?? dcPark1;
    dcPark2 = asStatus(raw, 'dcParkPoints2') ?? dcPark2;

    autoHiveTips = asNum(raw, 'autoHiveTips');
    dcHiveTips = asNum(raw, 'dcHiveTips');
    const explicitTips = asNum(raw, 'tips');
    if (explicitTips !== undefined) {
      hiveTips = explicitTips;
    } else if (autoHiveTips !== undefined || dcHiveTips !== undefined) {
      hiveTips = (autoHiveTips ?? 0) + (dcHiveTips ?? 0);
    }

    autoHivePoints = asNum(raw, 'autoHivePoints');
    dcHivePoints = asNum(raw, 'dcHivePoints');
    dcFlowerPoints = asNum(raw, 'dcFlowerPoints');
    dcGardenPoints = asNum(raw, 'dcGardenPoints');

    const swarm = asBool(raw, 'swarmRp');
    const pollinator1 = asBool(raw, 'pollinator1Rp');
    const pollinator2 = asBool(raw, 'pollinator2Rp');
    if (swarm !== undefined || pollinator1 !== undefined || pollinator2 !== undefined) {
      bonusRp = { swarm, pollinator1, pollinator2 };
    }

    if (autoLeavePoints !== undefined) {
      categories.push({ phase: 'auto', label: 'Auto Leave', points: autoLeavePoints });
    }
    if (autoParkPoints !== undefined) {
      categories.push({ phase: 'auto', label: 'Auto Park', points: autoParkPoints });
    }
    if (autoHivePoints !== undefined) {
      categories.push({
        phase: 'auto',
        label: 'Auto Hive',
        points: autoHivePoints,
        detail: autoHiveTips !== undefined ? `${autoHiveTips} tips` : undefined,
      });
    }
    if (dcHivePoints !== undefined) {
      categories.push({
        phase: 'teleop',
        label: 'TeleOp Hive',
        points: dcHivePoints,
        detail: dcHiveTips !== undefined ? `${dcHiveTips} tips` : undefined,
      });
    }
    if (dcFlowerPoints !== undefined) {
      categories.push({ phase: 'teleop', label: 'Owned Flowers', points: dcFlowerPoints });
    }
    if (dcGardenPoints !== undefined) {
      const gardenEls = asNum(raw, 'dcGardenPollenNectar');
      categories.push({
        phase: 'teleop',
        label: 'Garden',
        points: dcGardenPoints,
        detail: gardenEls !== undefined ? `${gardenEls} elements` : undefined,
      });
    }
    if (dcParkPoints !== undefined) {
      categories.push({ phase: 'endgame', label: 'Endgame Park', points: dcParkPoints });
    }
  } else if (is2025) {
    dcParkPoints = asNum(raw, 'dcBasePoints') ?? dcParkPoints;
    dcPark1 = asStatus(raw, 'dcBase1') ?? dcPark1;
    dcPark2 = asStatus(raw, 'dcBase2') ?? dcPark2;

    const movement = asBool(raw, 'movementRp');
    const goal = asBool(raw, 'goalRp');
    const pattern = asBool(raw, 'patternRp');
    if (movement !== undefined || goal !== undefined || pattern !== undefined) {
      bonusRp = { movement, goal, pattern };
    }

    if (autoLeavePoints !== undefined) {
      categories.push({ phase: 'auto', label: 'Auto Leave', points: autoLeavePoints });
    }
    const autoArt = asNum(raw, 'autoArtifactPoints');
    if (autoArt !== undefined) {
      const cl = asNum(raw, 'autoArtifactClassifiedPoints');
      const ov = asNum(raw, 'autoArtifactOverflowPoints');
      const parts: string[] = [];
      if (cl !== undefined) parts.push(`Class ${cl}`);
      if (ov !== undefined && ov > 0) parts.push(`Over ${ov}`);
      categories.push({
        phase: 'auto',
        label: 'Auto Artifacts',
        points: autoArt,
        detail: parts.length > 0 ? parts.join(' · ') : undefined,
      });
    }
    const autoPat = asNum(raw, 'autoPatternPoints');
    if (autoPat !== undefined) {
      categories.push({ phase: 'auto', label: 'Auto Pattern', points: autoPat });
    }
    const dcArt = asNum(raw, 'dcArtifactPoints');
    if (dcArt !== undefined) {
      const cl = asNum(raw, 'dcArtifactClassifiedPoints');
      const ov = asNum(raw, 'dcArtifactOverflowPoints');
      const parts: string[] = [];
      if (cl !== undefined) parts.push(`Class ${cl}`);
      if (ov !== undefined && ov > 0) parts.push(`Over ${ov}`);
      categories.push({
        phase: 'teleop',
        label: 'TeleOp Artifacts',
        points: dcArt,
        detail: parts.length > 0 ? parts.join(' · ') : undefined,
      });
    }
    const dcPat = asNum(raw, 'dcPatternPoints');
    if (dcPat !== undefined) {
      categories.push({ phase: 'teleop', label: 'TeleOp Pattern', points: dcPat });
    }
    const dcDepot = asNum(raw, 'dcDepotPoints');
    if (dcDepot !== undefined) {
      categories.push({ phase: 'teleop', label: 'Depot', points: dcDepot });
    }
    if (dcParkPoints !== undefined) {
      const bonus = asNum(raw, 'dcBaseBonus');
      categories.push({
        phase: 'endgame',
        label: 'Endgame Base / Park',
        points: dcParkPoints,
        detail: bonus !== undefined && bonus > 0 ? `Includes +${bonus} bonus` : undefined,
      });
    }
  } else if (is2024) {
    if (autoParkPoints !== undefined) {
      categories.push({ phase: 'auto', label: 'Auto Park', points: autoParkPoints });
    }
    const autoSamp = asNum(raw, 'autoSamplePoints');
    if (autoSamp !== undefined) {
      const net = asNum(raw, 'autoSampleNet') ?? 0;
      const low = asNum(raw, 'autoSampleLow') ?? 0;
      const high = asNum(raw, 'autoSampleHigh') ?? 0;
      categories.push({
        phase: 'auto',
        label: 'Auto Samples',
        points: autoSamp,
        detail: `Net ${net} · Low ${low} · High ${high}`,
      });
    }
    const autoSpec = asNum(raw, 'autoSpecimenPoints');
    if (autoSpec !== undefined) {
      const low = asNum(raw, 'autoSpecimenLow') ?? 0;
      const high = asNum(raw, 'autoSpecimenHigh') ?? 0;
      categories.push({
        phase: 'auto',
        label: 'Auto Specimens',
        points: autoSpec,
        detail: `Low ${low} · High ${high}`,
      });
    }
    const dcSamp = asNum(raw, 'dcSamplePoints');
    if (dcSamp !== undefined) {
      const net = asNum(raw, 'dcSampleNet') ?? 0;
      const low = asNum(raw, 'dcSampleLow') ?? 0;
      const high = asNum(raw, 'dcSampleHigh') ?? 0;
      categories.push({
        phase: 'teleop',
        label: 'TeleOp Samples',
        points: dcSamp,
        detail: `Net ${net} · Low ${low} · High ${high}`,
      });
    }
    const dcSpec = asNum(raw, 'dcSpecimenPoints');
    if (dcSpec !== undefined) {
      const low = asNum(raw, 'dcSpecimenLow') ?? 0;
      const high = asNum(raw, 'dcSpecimenHigh') ?? 0;
      categories.push({
        phase: 'teleop',
        label: 'TeleOp Specimens',
        points: dcSpec,
        detail: `Low ${low} · High ${high}`,
      });
    }
    if (dcParkPoints !== undefined) {
      categories.push({
        phase: 'endgame',
        label: 'Endgame Park / Ascent',
        points: dcParkPoints,
      });
    }
  } else {
    autoLeavePoints = autoLeavePoints ?? asNum(raw, 'autoNavPoints');
    if (autoLeavePoints !== undefined) {
      categories.push({ phase: 'auto', label: 'Auto Nav / Leave', points: autoLeavePoints });
    }
    if (autoParkPoints !== undefined) {
      categories.push({ phase: 'auto', label: 'Auto Park', points: autoParkPoints });
    }
    const genericEndPark =
      dcParkPoints ?? asNum(raw, 'egParkPoints') ?? asNum(raw, 'egPoints');
    if (genericEndPark !== undefined) {
      dcParkPoints = genericEndPark;
      categories.push({ phase: 'endgame', label: 'Endgame / Park', points: genericEndPark });
    }
  }

  if (
    penaltyPointsCommitted !== undefined ||
    minorsCommitted !== undefined ||
    majorsCommitted !== undefined
  ) {
    const parts: string[] = [];
    if (minorsCommitted !== undefined) parts.push(`${minorsCommitted} min`);
    if (majorsCommitted !== undefined) parts.push(`${majorsCommitted} maj`);
    categories.push({
      phase: 'penalty',
      label: 'Penalties Committed',
      points: penaltyPointsCommitted,
      detail: parts.length > 0 ? parts.join(' · ') : undefined,
    });
  }

  const hasAny =
    categories.length > 0 ||
    autoLeavePoints !== undefined ||
    autoParkPoints !== undefined ||
    dcParkPoints !== undefined ||
    bonusRp !== undefined ||
    totalPointsNp !== undefined;
  if (!hasAny) return undefined;

  return {
    season: detectedSeason,
    autoLeavePoints,
    autoLeave1,
    autoLeave2,
    autoParkPoints,
    autoPark1,
    autoPark2,
    dcParkPoints,
    dcPark1,
    dcPark2,
    minorsCommitted,
    majorsCommitted,
    minorsByOpp,
    majorsByOpp,
    penaltyPointsCommitted,
    penaltyPointsByOpp,
    totalPointsNp,
    bonusRp,
    hiveTips,
    autoHiveTips,
    dcHiveTips,
    autoHivePoints,
    dcHivePoints,
    dcFlowerPoints,
    dcGardenPoints,
    categories,
  };
}

interface RestEventTeamItem {
  teamNumber: number;
  stats?: {
    rank?: number;
    wins?: number;
    losses?: number;
    ties?: number;
    opr?: {
      totalPoints?: number;
      totalPointsNp?: number;
      autoPoints?: number;
      dcPoints?: number;
      egPoints?: number;
    };
    avg?: {
      totalPoints?: number;
    };
  };
}

function mapTournamentLevel(raw: string): TournamentLevel {
  const upper = raw.toUpperCase();
  if (upper.includes('QUAL')) return 'QUALIFICATION';
  if (upper.includes('SEMI')) return 'SEMIFINAL';
  if (upper.includes('FINAL')) return 'FINAL';
  return 'OTHER';
}

function makeMatchKey(
  level: TournamentLevel,
  series: number | undefined,
  matchNum: number,
): string {
  const normSeries =
    level === 'QUALIFICATION' ? 1 : Math.max(1, Number(series) || 1);
  return `${level}:${normSeries}:${matchNum}`;
}

export async function fetchFtcScoutEventBundle(
  season: number,
  eventCode: string,
  config: VendorConfig,
  globalProxyUrl?: string,
  signal?: AbortSignal,
): Promise<VendorEventPayload> {
  const code = eventCode.trim().toUpperCase();
  const [gqlData, restMatches, restTeams] = await Promise.all([
    gqlQuery<GqlEventResponse>(
      `query EventBundle($season: Int!, $code: String!) {
        eventByCode(season: $season, code: $code) {
          code
          name
          location {
            venue
            city
            state
            country
          }
          start
          end
          ongoing
          finished
          teams {
            teamNumber
            team {
              number
              name
              location {
                city
                state
                country
              }
              rookieYear
              quickStats(season: $season) {
                tot { value rank }
                auto { value rank }
                dc { value rank }
                eg { value rank }
              }
            }
          }
          matches {
            id
            matchNum
            series
            tournamentLevel
            hasBeenPlayed
            scheduledStartTime
            teams {
              teamNumber
              alliance
              station
            }
          }
        }
      }`,
      { season, code },
      config,
      globalProxyUrl,
      signal,
    ),
    restGet<RestMatchItem[]>(
      `/events/${season}/${encodeURIComponent(code)}/matches`,
      config,
      globalProxyUrl,
      signal,
    ),
    restGet<RestEventTeamItem[]>(
      `/events/${season}/${encodeURIComponent(code)}/teams`,
      config,
      globalProxyUrl,
      signal,
    ),
  ]);

  const ev = gqlData.eventByCode;
  if (!ev) {
    throw new Error(`[FTCSCOUT] Event ${code} not found for season ${season}.`);
  }

  const restTeamMap = new Map<number, RestEventTeamItem>();
  for (const rt of restTeams ?? []) {
    restTeamMap.set(rt.teamNumber, rt);
  }

  const teams: VendorTeamInput[] = (ev.teams ?? []).map((entry) => {
    const t = entry.team;
    const rt = restTeamMap.get(entry.teamNumber);
    const qs = t?.quickStats;
    const eventOpr = rt?.stats?.opr;

    return {
      teamNumber: entry.teamNumber,
      name: t?.name,
      location: formatLocation(t?.location),
      rookieYear: t?.rookieYear,
      stats: {
        totalOpr: qs?.tot?.value ?? eventOpr?.totalPoints ?? undefined,
        autoOpr: qs?.auto?.value ?? eventOpr?.autoPoints ?? undefined,
        teleopOpr: qs?.dc?.value ?? eventOpr?.dcPoints ?? undefined,
        endgameOpr: qs?.eg?.value ?? eventOpr?.egPoints ?? undefined,
        npOpr: eventOpr?.totalPointsNp ?? undefined,
        avgScore: rt?.stats?.avg?.totalPoints ?? undefined,
        eventRank: rt?.stats?.rank ?? undefined,
        wins: rt?.stats?.wins ?? undefined,
        losses: rt?.stats?.losses ?? undefined,
        ties: rt?.stats?.ties ?? undefined,
      },
    };
  });

  const restMatchById = new Map<number, RestMatchItem>();
  const restMatchByKey = new Map<string, RestMatchItem>();
  for (const rm of restMatches ?? []) {
    if (typeof rm.id === 'number') {
      restMatchById.set(rm.id, rm);
    }
    if (typeof rm.matchNum === 'number') {
      const lvl = mapTournamentLevel(rm.tournamentLevel);
      restMatchByKey.set(makeMatchKey(lvl, rm.series ?? 1, rm.matchNum), rm);
    }
  }

  const splitTeleopEndgame = (
    raw: Record<string, unknown> | undefined,
  ): { teleop?: number; endgame?: number } => {
    if (!raw) return {};
    const dcPoints = asNum(raw, 'dcPoints');
    const explicitEg = asNum(raw, 'egPoints') ?? asNum(raw, 'endgamePoints');
    if (explicitEg !== undefined) {
      return { teleop: dcPoints, endgame: explicitEg };
    }
    const parkOrBase = asNum(raw, 'dcParkPoints') ?? asNum(raw, 'dcBasePoints');
    if (parkOrBase !== undefined) {
      return {
        teleop:
          dcPoints !== undefined ? Math.max(0, dcPoints - parkOrBase) : undefined,
        endgame: parkOrBase,
      };
    }
    return { teleop: dcPoints };
  };

  const matches: VendorMatchInput[] = (ev.matches ?? []).map((m) => {
    const level = mapTournamentLevel(m.tournamentLevel);
    const series = level === 'QUALIFICATION' ? 1 : Math.max(1, m.series ?? 1);
    const key = makeMatchKey(level, series, m.matchNum);
    const rm = restMatchById.get(m.id) ?? restMatchByKey.get(key);
    const red = [...m.teams]
      .filter((t) => t.alliance.toUpperCase() === 'RED')
      .sort((a, b) => stationRank(a.station) - stationRank(b.station))
      .map((t) => t.teamNumber);
    const blue = [...m.teams]
      .filter((t) => t.alliance.toUpperCase() === 'BLUE')
      .sort((a, b) => stationRank(a.station) - stationRank(b.station))
      .map((t) => t.teamNumber);

    const redS = rm?.scores?.red;
    const blueS = rm?.scores?.blue;
    const redTotal = redS ? asNum(redS, 'totalPoints') : undefined;
    const blueTotal = blueS ? asNum(blueS, 'totalPoints') : undefined;
    const redPhase = splitTeleopEndgame(redS);
    const bluePhase = splitTeleopEndgame(blueS);
    const redDetail = extractFtcScoutAllianceDetail(redS, season);
    const blueDetail = extractFtcScoutAllianceDetail(blueS, season);

    return {
      matchKey: key,
      tournamentLevel: level,
      matchNumber: m.matchNum,
      series,
      scheduledTime: m.scheduledStartTime,
      played: m.hasBeenPlayed || Boolean(rm?.hasBeenPlayed),
      red,
      blue,
      scores:
        redS &&
        blueS &&
        redTotal !== undefined &&
        blueTotal !== undefined
          ? {
              redTotal,
              blueTotal,
              redAuto: asNum(redS, 'autoPoints'),
              blueAuto: asNum(blueS, 'autoPoints'),
              redTeleop: redPhase.teleop,
              blueTeleop: bluePhase.teleop,
              redEndgame: redPhase.endgame,
              blueEndgame: bluePhase.endgame,
              redFoul: asNum(redS, 'penaltyPointsCommitted'),
              blueFoul: asNum(blueS, 'penaltyPointsCommitted'),
              ...(redDetail ? { redDetail } : {}),
              ...(blueDetail ? { blueDetail } : {}),
            }
          : undefined,
    };
  });

  const evLoc = mapLocation(ev.location);

  return {
    vendor: 'ftcscout',
    fetchedAt: new Date().toISOString(),
    eventMeta: {
      season,
      eventCode: ev.code,
      name: ev.name,
      city: evLoc.city,
      state: evLoc.state,
      country: evLoc.country,
      startDate: ev.start,
      endDate: ev.end,
      ongoing: ev.ongoing,
      finished: ev.finished,
    },
    teams,
    matches,
  };
}

interface RestTeamEventEntry {
  eventCode: string;
  event?: {
    name?: string;
    start?: string;
  };
  stats?: {
    rank?: number;
    wins?: number;
    losses?: number;
    ties?: number;
    qualMatchesPlayed?: number;
    opr?: {
      totalPoints?: number;
      autoPoints?: number;
      dcPoints?: number;
      egPoints?: number;
    };
    avg?: {
      totalPoints?: number;
    };
  };
}

interface GqlTeamHistoryResponse {
  teamByNumber: {
    number: number;
    name?: string;
    location?: FtcScoutLocation | null;
    rookieYear?: number;
    quickStats?: {
      tot?: { value: number };
      auto?: { value: number };
      dc?: { value: number };
      eg?: { value: number };
    };
    events?: Array<{
      eventCode: string;
      event?: {
        name?: string;
        start?: string;
      };
    }>;
  } | null;
}

export async function fetchFtcScoutTeamHistory(
  season: number,
  teamNumber: number,
  currentEventCode: string,
  config: VendorConfig,
  globalProxyUrl?: string,
  signal?: AbortSignal,
): Promise<VendorTeamInput | null> {
  const [restEvents, gqlTeam] = await Promise.all([
    restGet<RestTeamEventEntry[]>(
      `/teams/${teamNumber}/events/${season}`,
      config,
      globalProxyUrl,
      signal,
    ),
    gqlQuery<GqlTeamHistoryResponse>(
      `query TeamHistory($number: Int!, $season: Int!) {
        teamByNumber(number: $number) {
          number
          name
          location {
            city
            state
            country
          }
          rookieYear
          quickStats(season: $season) {
            tot { value }
            auto { value }
            dc { value }
            eg { value }
          }
          events(season: $season) {
            eventCode
            event {
              name
              start
            }
          }
        }
      }`,
      { number: teamNumber, season },
      config,
      globalProxyUrl,
      signal,
    ).catch(() => null),
  ]);

  const upperCurrent = currentEventCode.trim().toUpperCase();
  const priorEvents: PriorEventSummary[] = [];

  if (restEvents && Array.isArray(restEvents)) {
    for (const ev of restEvents) {
      if (ev.eventCode.toUpperCase() === upperCurrent) continue;
      priorEvents.push({
        eventCode: ev.eventCode,
        eventName: ev.event?.name ?? ev.eventCode,
        date: ev.event?.start,
        rank: ev.stats?.rank ?? null,
        totalOpr: ev.stats?.opr?.totalPoints ?? null,
        autoOpr: ev.stats?.opr?.autoPoints ?? null,
        teleopOpr: ev.stats?.opr?.dcPoints ?? null,
        endgameOpr: ev.stats?.opr?.egPoints ?? null,
        source: 'ftcscout',
      });
    }
  } else if (gqlTeam?.teamByNumber?.events) {
    for (const ev of gqlTeam.teamByNumber.events) {
      if (ev.eventCode.toUpperCase() === upperCurrent) continue;
      priorEvents.push({
        eventCode: ev.eventCode,
        eventName: ev.event?.name ?? ev.eventCode,
        date: ev.event?.start,
        source: 'ftcscout',
      });
    }
  }

  const t = gqlTeam?.teamByNumber;
  if (!t && priorEvents.length === 0) return null;
  const loc = formatLocation(t?.location);

  return {
    teamNumber,
    name: t?.name,
    location: loc || undefined,
    rookieYear: t?.rookieYear,
    stats: t?.quickStats
      ? {
          totalOpr: t.quickStats.tot?.value,
          autoOpr: t.quickStats.auto?.value,
          teleopOpr: t.quickStats.dc?.value,
          endgameOpr: t.quickStats.eg?.value,
        }
      : undefined,
    priorEvents,
  };
}

export const FTC_SEASON_NAMES: Record<number, string> = {
  2019: 'SKYSTONE',
  2020: 'ULTIMATE GOAL',
  2021: 'FREIGHT FRENZY',
  2022: 'POWERPLAY',
  2023: 'CENTERSTAGE',
  2024: 'INTO THE DEEP',
  2025: 'DECODE',
  2026: 'BIOBUZZ',
};

interface GqlCareerProfileResp {
  teamByNumber: {
    number: number;
    name: string;
    schoolName?: string;
    rookieYear?: number;
    activeSeasons?: number[];
    website?: string | null;
    location?: FtcScoutLocation | null;
    awards?: Array<{
      season: number;
      eventCode: string;
      type: string;
      placement: number;
    }>;
  } | null;
}

interface CareerQuickStatsSlice {
  tot?: { value: number; rank: number };
  auto?: { value: number };
  dc?: { value: number };
  eg?: { value: number };
}

interface CareerEventSlice {
  eventCode: string;
  event?: {
    name?: string;
    type?: string;
    start?: string;
    location?: FtcScoutLocation | null;
  } | null;
}

export async function fetchFtcScoutTeamCareer(
  teamNumber: number,
  config: VendorConfig,
  globalProxyUrl?: string,
  signal?: AbortSignal,
): Promise<TeamCareerHistory | null> {
  const profileResp = await gqlQuery<GqlCareerProfileResp>(
    `query TeamCareerProfile($number: Int!) {
      teamByNumber(number: $number) {
        number
        name
        schoolName
        rookieYear
        activeSeasons
        website
        location {
          city
          state
          country
        }
        awards {
          season
          eventCode
          type
          placement
        }
      }
    }`,
    { number: teamNumber },
    config,
    globalProxyUrl,
    signal,
  );

  const profile = profileResp.teamByNumber;
  if (!profile) return null;

  const activeSeasons = Array.from(new Set(profile.activeSeasons ?? []))
    .filter((s) => Number.isInteger(s) && s >= 2000)
    .sort((a, b) => b - a);

  const allAwards: TeamAwardSummary[] = (profile.awards ?? []).map((a) => ({
    season: a.season,
    eventCode: a.eventCode,
    type: a.type,
    placement: a.placement,
  }));

  const awardsBySeason = new Map<number, TeamAwardSummary[]>();
  for (const aw of allAwards) {
    const list = awardsBySeason.get(aw.season) ?? [];
    list.push(aw);
    awardsBySeason.set(aw.season, list);
  }

  let seasonDetails: Record<string, unknown> = {};
  const restStatsBySeason = new Map<number, Map<string, RestTeamEventEntry>>();

  if (activeSeasons.length > 0) {
    const seasonSelections = activeSeasons
      .map(
        (yr) => `
          qs_${yr}: quickStats(season: ${yr}) {
            tot { value rank }
            auto { value }
            dc { value }
            eg { value }
          }
          ev_${yr}: events(season: ${yr}) {
            eventCode
            event {
              name
              type
              start
              location {
                city
                state
                country
              }
            }
          }`,
      )
      .join('\n');

    const [detailsResp, restPerSeason] = await Promise.all([
      gqlQuery<{
        teamByNumber: Record<string, unknown> | null;
      }>(
        `query TeamCareerSeasons($number: Int!) {
          teamByNumber(number: $number) {
            ${seasonSelections}
          }
        }`,
        { number: teamNumber },
        config,
        globalProxyUrl,
        signal,
      ).catch(() => ({ teamByNumber: null })),
      Promise.all(
        activeSeasons.map(async (yr) => {
          const rows = await restGet<RestTeamEventEntry[]>(
            `/teams/${teamNumber}/events/${yr}`,
            config,
            globalProxyUrl,
            signal,
          ).catch(() => null);
          return [yr, rows] as const;
        }),
      ),
    ]);

    seasonDetails = detailsResp.teamByNumber ?? {};
    for (const [yr, rows] of restPerSeason) {
      if (!rows || !Array.isArray(rows)) continue;
      const evMap = new Map<string, RestTeamEventEntry>();
      for (const r of rows) {
        if (r.eventCode) evMap.set(r.eventCode.toUpperCase(), r);
      }
      restStatsBySeason.set(yr, evMap);
    }
  }

  const allSeasonNums = Array.from(
    new Set([...activeSeasons, ...awardsBySeason.keys()]),
  ).sort((a, b) => b - a);

  const seasons: TeamSeasonRecord[] = allSeasonNums.map((yr) => {
    const qs = seasonDetails[`qs_${yr}`] as CareerQuickStatsSlice | null | undefined;
    const rawEvents =
      (seasonDetails[`ev_${yr}`] as CareerEventSlice[] | null | undefined) ?? [];
    const restMap = restStatsBySeason.get(yr);

    const events = rawEvents
      .map((re) => {
        const restEv = restMap?.get(re.eventCode.toUpperCase());
        return {
          eventCode: re.eventCode,
          eventName: re.event?.name ?? restEv?.event?.name ?? re.eventCode,
          type: re.event?.type,
          start: re.event?.start ?? restEv?.event?.start,
          location: formatLocation(re.event?.location) || undefined,
          rank: restEv?.stats?.rank ?? null,
          wins: restEv?.stats?.wins ?? null,
          losses: restEv?.stats?.losses ?? null,
          ties: restEv?.stats?.ties ?? null,
          matchesPlayed: restEv?.stats?.qualMatchesPlayed ?? null,
          eventOpr: restEv?.stats?.opr?.totalPoints ?? null,
          avgScore: restEv?.stats?.avg?.totalPoints ?? null,
        };
      })
      .sort((a, b) => (b.start ?? '').localeCompare(a.start ?? ''));

    return {
      season: yr,
      totalOpr: qs?.tot?.value ?? null,
      totalRank: qs?.tot?.rank ?? null,
      autoOpr: qs?.auto?.value ?? null,
      teleopOpr: qs?.dc?.value ?? null,
      endgameOpr: qs?.eg?.value ?? null,
      events,
      awards: awardsBySeason.get(yr) ?? [],
    };
  });

  return {
    teamNumber: profile.number,
    name: profile.name,
    schoolName: profile.schoolName || undefined,
    location: formatLocation(profile.location) || undefined,
    website: profile.website ?? undefined,
    rookieYear: profile.rookieYear ?? null,
    activeSeasons,
    seasons,
    totalAwards: allAwards.length,
    fetchedAt: new Date().toISOString(),
  };
}
