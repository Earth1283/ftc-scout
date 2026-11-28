import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultVault } from '../../storage/vault';
import { fetchToaEventBundle, testToaConnection } from '../data/toa';

describe('The Orange Alliance (TOA) adapter', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('calls /api/seasons (without /v3) with X-TOA-Key and X-Application-Origin', async () => {
    const cfg = createDefaultVault().vendors.toa;
    cfg.apiKey = 'test-toa-key';
    cfg.proxyMode = 'direct';

    let requestedUrl = '';
    let requestedHeaders: Record<string, string> = {};

    globalThis.fetch = vi.fn(async (url, init) => {
      requestedUrl = String(url);
      requestedHeaders = (init?.headers ?? {}) as Record<string, string>;
      return new Response(JSON.stringify([{ season_key: '2425' }, { season_key: '2526' }]), {
        status: 200,
      });
    }) as typeof fetch;

    const diag = await testToaConnection(cfg);
    expect(diag.ok).toBe(true);
    expect(requestedUrl).toBe('https://theorangealliance.org/api/seasons');
    expect(requestedHeaders['X-TOA-Key']).toBe('test-toa-key');
    expect(requestedHeaders['X-Application-Origin']).toBe('ftc-scout');
  });

  it('resolves FIRST event code via /api/event/?season_key=... and fetches event teams, rankings, matches', async () => {
    const cfg = createDefaultVault().vendors.toa;
    cfg.apiKey = 'test-toa-key';
    cfg.proxyMode = 'direct';

    const calledUrls: string[] = [];

    globalThis.fetch = vi.fn(async (url) => {
      const u = String(url);
      calledUrls.push(u);
      if (u.endsWith('/api/event/?season_key=2425')) {
        return new Response(
          JSON.stringify([
            {
              event_key: '2425-CA-SJM2',
              first_event_code: 'USCANOSBM2',
              event_name: 'NorCal South Bay Meet #2',
            },
          ]),
          { status: 200 },
        );
      }
      if (u.endsWith('/api/event/2425-CA-SJM2/teams')) {
        return new Response(
          JSON.stringify([
            { team_number: 18422, team: { team_name_short: 'Iron Foundry' } },
          ]),
          { status: 200 },
        );
      }
      if (u.endsWith('/api/event/2425-CA-SJM2/rankings')) {
        return new Response(
          JSON.stringify([{ team_key: '18422', rank: 2, wins: 4, losses: 1, ties: 0, opr: 120 }]),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify([]), { status: 200 });
    }) as typeof fetch;

    const payload = await fetchToaEventBundle(2024, 'USCANOSBM2', cfg);
    expect(calledUrls).toContain('https://theorangealliance.org/api/event/?season_key=2425');
    expect(calledUrls).toContain('https://theorangealliance.org/api/event/2425-CA-SJM2/teams');
    expect(payload.teams).toHaveLength(1);
    expect(payload.teams[0].stats?.totalOpr).toBe(120);
  });
});
