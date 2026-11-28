import { afterEach, describe, expect, it, vi } from 'vitest';
import { createDefaultVault } from '../../storage/vault';
import { fetchFirstEventBundle } from '../data/firstEvents';

describe('FIRST Events API paginated roster', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('merges all pages when /teams returns pageTotal > 1', async () => {
    const cfg = createDefaultVault().vendors.first;
    cfg.enabled = true;
    cfg.username = 'user';
    cfg.apiKey = 'pass';
    cfg.proxyMode = 'direct';

    globalThis.fetch = vi.fn(async (url) => {
      const u = String(url);
      if (u.includes('/teams?') && u.includes('page=1')) {
        return new Response(
          JSON.stringify({
            pageCurrent: 1,
            pageTotal: 2,
            teamCountTotal: 3,
            teams: [
              { teamNumber: 11115, nameShort: 'Gluten Free' },
              { teamNumber: 18422, nameShort: 'Iron Foundry' },
            ],
          }),
          { status: 200 },
        );
      }
      if (u.includes('/teams?') && u.includes('page=2')) {
        return new Response(
          JSON.stringify({
            pageCurrent: 2,
            pageTotal: 2,
            teamCountTotal: 3,
            teams: [{ teamNumber: 19901, nameShort: 'Vector Works' }],
          }),
          { status: 200 },
        );
      }
      if (u.includes('/events?')) {
        return new Response(
          JSON.stringify({ events: [{ code: 'USCMP', name: 'World Champ' }] }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({}), { status: 200 });
    }) as typeof fetch;

    const payload = await fetchFirstEventBundle(2025, 'USCMP', cfg);
    expect(payload.teams.map((t) => t.teamNumber)).toEqual([11115, 18422, 19901]);
  });
});
