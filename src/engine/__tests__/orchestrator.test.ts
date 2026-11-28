import { describe, expect, it, vi } from 'vitest';
import { runBatchScout } from '../../engine/orchestrator';
import { clearAllStorage } from '../../storage/db';
import { createDefaultVault } from '../../storage/vault';
import { VendorHttpError } from '../../vendors/http';

describe('runBatchScout orchestrator', () => {
  it('handles HTTP 429 retry, CORS failure degradation on one vendor, and caches history across runs', async () => {
    await clearAllStorage();

    const vault = createDefaultVault();
    vault.ourTeamNumber = 18422;
    vault.season = 2025;
    vault.eventCode = 'USCA-MOCK';
    vault.vendors.ftcscout.enabled = true;
    vault.vendors.first.enabled = true;
    vault.vendors.first.username = 'u';
    vault.vendors.first.apiKey = 'k';

    let ftcHistoryCalls = 0;
    let firstAttempts = 0;

    const adapters = {
      fetchFtcScoutEvent: vi.fn(async () => ({
        vendor: 'ftcscout' as const,
        fetchedAt: '2025-11-29T10:00:00Z',
        eventMeta: { name: 'Mock Regional' },
        teams: [
          { teamNumber: 18422, name: 'Iron Foundry', stats: { totalOpr: 110 } },
          { teamNumber: 19901, name: 'Vector Works', stats: { totalOpr: 120 } },
        ],
        matches: [],
      })),
      fetchFtcScoutHistory: vi.fn(async (_season: number, teamNumber: number) => {
        ftcHistoryCalls += 1;
        // Simulate transient 429 on first call for 18422
        if (teamNumber === 18422 && ftcHistoryCalls === 1) {
          throw new VendorHttpError('ftcscout', 'rate_limit', '429', 429, 10);
        }
        return {
          teamNumber,
          priorEvents: [
            { eventCode: 'LM1', eventName: 'League Meet 1', source: 'ftcscout' as const },
          ],
        };
      }),
      fetchFirstEvent: vi.fn(async () => {
        firstAttempts += 1;
        throw new VendorHttpError(
          'first',
          'cors_or_network',
          '[FIRST] Blocked by browser CORS',
        );
      }),
    };

    const progressPhases: string[] = [];
    const res1 = await runBatchScout({
      season: 2025,
      eventCode: 'USCA-MOCK',
      ourTeamNumber: 18422,
      mode: 'full',
      vault,
      adapters,
      onProgress: (ev) => progressPhases.push(ev.phase),
    });

    expect(firstAttempts).toBe(1);
    expect(res1.warnings.some((w) => w.includes('CORS'))).toBe(true);
    expect(res1.snapshot.teams).toHaveLength(2);
    expect(res1.snapshot.teams[0].priorEvents).toHaveLength(1);
    expect(progressPhases).toContain('discovery');
    expect(progressPhases).toContain('history');
    expect(progressPhases).toContain('done');

    const callsAfterRun1 = ftcHistoryCalls;

    // Second run should hit IndexedDB/memory cache for team histories
    const res2 = await runBatchScout({
      season: 2025,
      eventCode: 'USCA-MOCK',
      ourTeamNumber: 18422,
      mode: 'full',
      vault,
      adapters,
    });

    expect(res2.cacheHits).toBe(2);
    expect(ftcHistoryCalls).toBe(callsAfterRun1);

    // Refresh (live-refresh) must disregard IndexedDB/memory cache and fetch fresh upstream data
    const res3 = await runBatchScout({
      season: 2025,
      eventCode: 'USCA-MOCK',
      ourTeamNumber: 18422,
      mode: 'live-refresh',
      vault,
      adapters,
    });

    expect(res3.cacheHits).toBe(0);
    expect(ftcHistoryCalls).toBe(callsAfterRun1 + 2);
  });

  it('supports region bulk scans (>24 teams) and arbitrary custom team-list scans', async () => {
    await clearAllStorage();
    const vault = createDefaultVault();
    vault.ourTeamNumber = 18422;

    const bulkTeams = Array.from({ length: 60 }, (_, i) => ({
      teamNumber: 10001 + i,
      name: `Bulk Bot ${i + 1}`,
      stats: { totalOpr: 90 + i },
    }));

    const regionRes = await runBatchScout({
      season: 2025,
      eventCode: '',
      ourTeamNumber: 18422,
      mode: 'full',
      scope: 'region',
      region: 'USCANO',
      maxTeams: null,
      vault,
      adapters: {
        fetchFtcScoutAllTeams: vi.fn(async () => ({
          vendor: 'ftcscout' as const,
          fetchedAt: '2025-11-29T10:00:00Z',
          eventMeta: { season: 2025, eventCode: 'REGION-USCANO', name: 'Region USCANO' },
          teams: bulkTeams,
          matches: [],
        })),
      },
    });

    // 60 bulk teams + ourTeamNumber 18422 = 61
    expect(regionRes.snapshot.teams.length).toBe(61);
    expect(regionRes.snapshot.eventCode).toBe('REGION-USCANO');

    const listRes = await runBatchScout({
      season: 2025,
      eventCode: '',
      ourTeamNumber: 18422,
      mode: 'full',
      scope: 'team-list',
      teamNumbers: [11115, 16405, 19901],
      vault,
      adapters: {
        fetchFtcScoutHistory: vi.fn(async (_season: number, teamNumber: number) => ({
          teamNumber,
          name: `Team ${teamNumber}`,
          stats: { totalOpr: 125 },
          priorEvents: [],
        })),
      },
    });

    expect(listRes.snapshot.eventCode).toBe('CUSTOM-BATCH');
    expect(listRes.snapshot.teams.map((t) => t.teamNumber)).toEqual([
      11115, 16405, 18422, 19901,
    ]);
  });
});
