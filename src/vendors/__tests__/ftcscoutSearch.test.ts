import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultVault } from '../../storage/vault';
import {
  fetchFtcScoutAllTeams,
  fetchFtcScoutTeamCareer,
  parseTeamNumberList,
  searchFtcScoutEvents,
  searchFtcScoutTeams,
} from '../data/ftcscout';

describe('FTCScout global search & bulk scan adapter', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('runs teamByNumber + teamsSearch for integer queries, deduplicates, and places exact match first', async () => {
    const cfg = createDefaultVault().vendors.ftcscout;

    globalThis.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        query: string;
        variables: Record<string, unknown>;
      };

      if (body.query.includes('teamByNumber')) {
        return new Response(
          JSON.stringify({
            data: {
              teamByNumber: {
                number: 11115,
                name: 'Gluten Free',
                schoolName: 'Bedford HS',
                rookieYear: 2016,
                location: { city: 'Bedford', state: 'NH', country: 'USA' },
                quickStats: {
                  tot: { value: 170.5, rank: 1 },
                  auto: { value: 42 },
                  dc: { value: 92 },
                  eg: { value: 36.5 },
                },
                events: [
                  {
                    eventCode: 'USNHCMP',
                    event: {
                      code: 'USNHCMP',
                      name: 'New Hampshire Championship',
                      type: 'Championship',
                      start: '2026-02-21',
                      end: '2026-02-21',
                      hasMatches: true,
                      ongoing: false,
                      finished: true,
                      location: {
                        venue: 'Nashua High',
                        city: 'Nashua',
                        state: 'NH',
                        country: 'USA',
                      },
                    },
                  },
                ],
              },
            },
          }),
          { status: 200 },
        );
      }

      return new Response(
        JSON.stringify({
          data: {
            teamsSearch: [
              {
                number: 21115,
                name: 'Other 11115 Substring Team',
                location: { city: 'Austin', state: 'TX', country: 'USA' },
                events: [],
              },
              {
                number: 11115,
                name: 'Gluten Free',
                location: { city: 'Bedford', state: 'NH', country: 'USA' },
                events: [],
              },
            ],
          },
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const results = await searchFtcScoutTeams('11115', 2025, cfg);
    expect(results.map((r) => r.number)).toEqual([11115, 21115]);
    expect(results[0].city).toBe('Bedford');
    expect(results[0].quickStats?.tot).toBe(170.5);
    expect(results[0].events).toHaveLength(1);
    expect(results[0].events[0].venue).toBe('Nashua High');
  });

  it('forwards region & high limit to teamsSearch and parses team number lists', async () => {
    const cfg = createDefaultVault().vendors.ftcscout;
    let capturedVars: Record<string, unknown> = {};

    globalThis.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        variables: Record<string, unknown>;
      };
      capturedVars = body.variables;
      return new Response(JSON.stringify({ data: { teamsSearch: [] } }), {
        status: 200,
      });
    }) as typeof fetch;

    await searchFtcScoutTeams('Bot', 2025, cfg, undefined, undefined, 500, 'USCANO');
    expect(capturedVars.limit).toBe(500);
    expect(capturedVars.region).toBe('USCANO');

    expect(parseTeamNumberList('18422, 11115\n18422 16405; 19901')).toEqual([
      18422, 11115, 16405, 19901,
    ]);
  });

  it('passes hasMatches filter and maps nested event location fields', async () => {
    const cfg = createDefaultVault().vendors.ftcscout;
    let capturedVars: Record<string, unknown> = {};

    globalThis.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        variables: Record<string, unknown>;
      };
      capturedVars = body.variables;
      return new Response(
        JSON.stringify({
          data: {
            eventsSearch: [
              {
                code: 'USCANORQ1',
                name: 'NorCal Qualifier #1',
                type: 'Qualifier',
                start: '2025-11-15',
                end: '2025-11-15',
                hasMatches: true,
                ongoing: false,
                finished: true,
                location: {
                  venue: 'Fremont High',
                  city: 'Sunnyvale',
                  state: 'CA',
                  country: 'USA',
                },
              },
            ],
          },
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const hits = await searchFtcScoutEvents(
      2025,
      'NorCal',
      cfg,
      undefined,
      undefined,
      { hasMatches: true, limit: 15 },
    );

    expect(capturedVars.hasMatches).toBe(true);
    expect(capturedVars.limit).toBe(15);
    expect(hits).toHaveLength(1);
    expect(hits[0].venue).toBe('Fremont High');
    expect(hits[0].city).toBe('Sunnyvale');
    expect(hits[0].hasMatches).toBe(true);
  });

  it('paginates tepRecords across multiple pages (>100 teams) and deduplicates teams', async () => {
    const cfg = createDefaultVault().vendors.ftcscout;
    const totalCount = 125;

    globalThis.fetch = vi.fn(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        variables: { skip: number; take: number };
      };
      const skip = body.variables.skip;
      const take = body.variables.take;
      const countThisPage = Math.min(take, totalCount - skip);
      const data = Array.from({ length: countThisPage }, (_, i) => {
        const idx = skip + i;
        // Team numbers repeat on last 15 records to test deduplication across events
        const teamNumber = 10000 + (idx >= 110 ? idx - 110 : idx);
        return {
          noFilterRank: idx + 1,
          data: {
            teamNumber,
            eventCode: idx >= 110 ? 'EVT2' : 'EVT1',
            team: {
              number: teamNumber,
              name: `Team ${teamNumber}`,
              rookieYear: 2020,
              location: { city: 'San Jose', state: 'CA', country: 'USA' },
              quickStats: {
                tot: { value: 100 + idx, rank: idx + 1 },
                auto: { value: 25 },
                dc: { value: 55 },
                eg: { value: 20 },
              },
            },
            event: {
              code: idx >= 110 ? 'EVT2' : 'EVT1',
              name: 'Mock Event',
              start: '2025-11-15',
            },
          },
        };
      });

      return new Response(
        JSON.stringify({
          data: {
            tepRecords: {
              count: totalCount,
              offset: skip,
              data,
            },
          },
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const progressPages: number[] = [];
    const payload = await fetchFtcScoutAllTeams({
      season: 2025,
      region: 'USCANO',
      maxTeams: null,
      config: cfg,
      onPageProgress: (p) => progressPages.push(p.uniqueTeams),
    });

    expect(progressPages).toHaveLength(3);
    expect(payload.teams).toHaveLength(110);
    expect(payload.eventMeta?.eventCode).toBe('REGION-USCANO');
    // First 15 teams appeared in EVT1 and EVT2 -> 2 priorEvents
    expect(payload.teams[0].priorEvents).toHaveLength(2);
  });

  it('fetches multi-season team career history with rookieYear, aliased seasons, and grouped awards', async () => {
    const cfg = createDefaultVault().vendors.ftcscout;

    globalThis.fetch = vi.fn(async (url, init) => {
      const u = String(url);
      if (u.includes('/rest/v1/teams/11115/events/2024')) {
        return new Response(
          JSON.stringify([
            {
              eventCode: 'USNHCMP',
              stats: {
                rank: 1,
                wins: 6,
                losses: 0,
                ties: 0,
                qualMatchesPlayed: 6,
                opr: { totalPoints: 192.4 },
                avg: { totalPoints: 210.5 },
              },
            },
          ]),
          { status: 200 },
        );
      }
      if (u.includes('/rest/v1/teams/11115/events/2019')) {
        return new Response('Not Found', { status: 404 });
      }

      const body = JSON.parse(String(init?.body ?? '{}')) as { query: string };
      if (body.query.includes('TeamCareerProfile')) {
        return new Response(
          JSON.stringify({
            data: {
              teamByNumber: {
                number: 11115,
                name: 'Gluten Free',
                schoolName: 'Family/Community',
                rookieYear: 2016,
                activeSeasons: [2019, 2024],
                website: null,
                location: { city: 'Hollis', state: 'NH', country: 'USA' },
                awards: [
                  { season: 2024, eventCode: 'USNHCMP', type: 'Inspire', placement: 1 },
                  { season: 2019, eventCode: 'USCMP', type: 'WinningAlliance', placement: 1 },
                ],
              },
            },
          }),
          { status: 200 },
        );
      }

      // Batched aliased query across 2024 and 2019
      expect(body.query).toContain('qs_2024');
      expect(body.query).toContain('ev_2019');
      return new Response(
        JSON.stringify({
          data: {
            teamByNumber: {
              qs_2024: {
                tot: { value: 185.2, rank: 4 },
                auto: { value: 45 },
                dc: { value: 110 },
                eg: { value: 30.2 },
              },
              ev_2024: [
                {
                  eventCode: 'USNHCMP',
                  event: {
                    name: 'NH Championship',
                    type: 'Championship',
                    start: '2025-02-20',
                    location: { city: 'Nashua', state: 'NH', country: 'USA' },
                  },
                },
              ],
              qs_2019: {
                tot: { value: 140.0, rank: 12 },
                auto: { value: 30 },
                dc: { value: 85 },
                eg: { value: 25 },
              },
              ev_2019: [
                {
                  eventCode: 'USCMP',
                  event: {
                    name: 'Worlds',
                    type: 'Championship',
                    start: '2020-04-15',
                    location: { city: 'Detroit', state: 'MI', country: 'USA' },
                  },
                },
              ],
            },
          },
        }),
        { status: 200 },
      );
    }) as typeof fetch;

    const career = await fetchFtcScoutTeamCareer(11115, cfg);
    expect(career).not.toBeNull();
    expect(career?.rookieYear).toBe(2016);
    expect(career?.totalAwards).toBe(2);
    expect(career?.seasons.map((s) => s.season)).toEqual([2024, 2019]);
    expect(career?.seasons[0].totalOpr).toBe(185.2);
    expect(career?.seasons[0].awards[0].type).toBe('Inspire');
    expect(career?.seasons[0].events[0].rank).toBe(1);
    expect(career?.seasons[0].events[0].wins).toBe(6);
    expect(career?.seasons[0].events[0].eventOpr).toBe(192.4);
    expect(career?.seasons[1].events[0].eventCode).toBe('USCMP');
    expect(career?.seasons[1].events[0].rank).toBeNull();
  });

  it('returns null when team career profile does not exist', async () => {
    const cfg = createDefaultVault().vendors.ftcscout;
    globalThis.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ data: { teamByNumber: null } }), {
          status: 200,
        }),
    ) as typeof fetch;

    const career = await fetchFtcScoutTeamCareer(999999, cfg);
    expect(career).toBeNull();
  });
});
