import { reconcileEventData } from '../core/reconciler';
import type {
  ScanScope,
  ScoutSnapshot,
  VendorConfig,
  VendorEventPayload,
  VendorId,
  VendorTeamInput,
} from '../core/types';
import {
  getCachedValue,
  saveSnapshot,
  setCachedValue,
} from '../storage/db';
import { fetchFirstEventBundle } from '../vendors/data/firstEvents';
import {
  fetchFtcScoutAllTeams,
  fetchFtcScoutEventBundle,
  fetchFtcScoutTeamHistory,
} from '../vendors/data/ftcscout';
import { fetchToaEventBundle, fetchToaTeamMedia } from '../vendors/data/toa';
import {
  fetchTeamYoutubeVideos,
  getYoutubeFallbackLink,
} from '../vendors/media/youtube';
import {
  DEFAULT_VENDOR_POLICIES,
  VendorRateLimiter,
} from './rateLimiter';
import type { VendorVault } from '../core/types';

export interface BatchProgressEvent {
  phase: 'discovery' | 'history' | 'reconcile' | 'done';
  message: string;
  vendorProgress: Partial<
    Record<
      VendorId,
      {
        status: 'pending' | 'running' | 'done' | 'error';
        completed: number;
        total: number;
        detail?: string;
      }
    >
  >;
  cacheHits: number;
  warnings: string[];
}

export interface VendorAdapters {
  fetchFtcScoutEvent: typeof fetchFtcScoutEventBundle;
  fetchFtcScoutHistory: typeof fetchFtcScoutTeamHistory;
  fetchFtcScoutAllTeams: typeof fetchFtcScoutAllTeams;
  fetchFirstEvent: typeof fetchFirstEventBundle;
  fetchToaEvent: typeof fetchToaEventBundle;
  fetchToaMedia: typeof fetchToaTeamMedia;
  fetchYoutubeVideos: typeof fetchTeamYoutubeVideos;
}

const DEFAULT_ADAPTERS: VendorAdapters = {
  fetchFtcScoutEvent: fetchFtcScoutEventBundle,
  fetchFtcScoutHistory: fetchFtcScoutTeamHistory,
  fetchFtcScoutAllTeams: fetchFtcScoutAllTeams,
  fetchFirstEvent: fetchFirstEventBundle,
  fetchToaEvent: fetchToaEventBundle,
  fetchToaMedia: fetchToaTeamMedia,
  fetchYoutubeVideos: fetchTeamYoutubeVideos,
};

export interface BatchScoutParams {
  season: number;
  eventCode: string;
  ourTeamNumber: number;
  mode: 'full' | 'live-refresh';
  scope?: ScanScope;
  region?: string;
  teamNumbers?: number[];
  maxTeams?: number | null;
  vault: VendorVault;
  existingSnapshot?: ScoutSnapshot;
  customPayload?: VendorEventPayload | null;
  signal?: AbortSignal;
  onProgress?: (event: BatchProgressEvent) => void;
  adapters?: Partial<VendorAdapters>;
  persist?: boolean;
  bypassCache?: boolean;
}

export interface BatchScoutResult {
  snapshot: ScoutSnapshot;
  warnings: string[];
  cacheHits: number;
}

const HISTORY_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const MEDIA_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function getLimiter(
  map: Map<string, VendorRateLimiter>,
  vendor: string,
): VendorRateLimiter {
  let lim = map.get(vendor);
  if (!lim) {
    lim = new VendorRateLimiter(
      DEFAULT_VENDOR_POLICIES[vendor] ?? {
        maxConcurrent: 2,
        minIntervalMs: 250,
        maxRetries: 2,
        baseBackoffMs: 500,
      },
    );
    map.set(vendor, lim);
  }
  return lim;
}

export async function runBatchScout(
  params: BatchScoutParams,
): Promise<BatchScoutResult> {
  const {
    season,
    eventCode,
    ourTeamNumber,
    mode,
    scope = 'event',
    region = 'All',
    teamNumbers = [],
    maxTeams = null,
    vault,
    existingSnapshot,
    customPayload,
    signal,
    onProgress,
    persist = true,
  } = params;
  const bypassCache = params.bypassCache ?? mode === 'live-refresh';

  const adapters: VendorAdapters = { ...DEFAULT_ADAPTERS, ...params.adapters };
  const limiters = new Map<string, VendorRateLimiter>();
  const startedAt = new Date().toISOString();
  const normalizedRegion = region.trim() || 'All';
  const normalizedCode =
    scope === 'region'
      ? normalizedRegion === 'All'
        ? 'GLOBAL-ALL'
        : `REGION-${normalizedRegion.toUpperCase()}`
      : scope === 'team-list'
        ? 'CUSTOM-BATCH'
        : eventCode.trim().toUpperCase();

  const progressState: BatchProgressEvent = {
    phase: 'discovery',
    message:
      scope === 'region'
        ? `Scanning all FTC teams in ${normalizedRegion} (${season})...`
        : scope === 'team-list'
          ? `Preparing custom batch scan (${teamNumbers.length} teams)...`
          : `Discovering roster & schedule for ${normalizedCode} (${season})...`,
    vendorProgress: {},
    cacheHits: 0,
    warnings: [],
  };

  const emit = () => {
    onProgress?.({
      ...progressState,
      vendorProgress: { ...progressState.vendorProgress },
      warnings: [...progressState.warnings],
    });
  };

  const enabledDataVendors: Array<'ftcscout' | 'first' | 'toa'> = [];
  if (scope === 'event') {
    // Prefer official FIRST FTC Events API first for live/single-event authoritative data
    if (vault.vendors.first?.enabled) enabledDataVendors.push('first');
    if (vault.vendors.ftcscout?.enabled) enabledDataVendors.push('ftcscout');
    if (vault.vendors.toa?.enabled) enabledDataVendors.push('toa');
  } else if (scope === 'region') {
    enabledDataVendors.push('ftcscout');
  }

  const vendorsAttempted: VendorId[] = [...enabledDataVendors];
  if (scope === 'team-list' && !vendorsAttempted.includes('ftcscout')) {
    vendorsAttempted.push('ftcscout');
  }
  if (customPayload && vault.vendors.custom?.enabled) {
    vendorsAttempted.push('custom');
  }
  if ((mode === 'full' || bypassCache) && vault.vendors.youtube?.enabled) {
    vendorsAttempted.push('youtube');
  }

  for (const v of vendorsAttempted) {
    progressState.vendorProgress[v] = {
      status: 'running',
      completed: 0,
      total: 1,
    };
  }
  emit();

  // Phase 1: Event discovery / Bulk Region Scan
  const payloads: VendorEventPayload[] = [];
  const vendorsSucceeded = new Set<VendorId>();

  if (customPayload && vault.vendors.custom?.enabled) {
    payloads.push(customPayload);
    vendorsSucceeded.add('custom');
    progressState.vendorProgress.custom = {
      status: 'done',
      completed: 1,
      total: 1,
      detail: `${customPayload.teams.length} teams`,
    };
  }

  if (scope === 'region') {
    try {
      const bulkPayload = await adapters.fetchFtcScoutAllTeams({
        season,
        region: normalizedRegion,
        maxTeams,
        config: vault.vendors.ftcscout,
        globalProxyUrl: vault.globalProxyUrl,
        signal,
        onPageProgress: ({ fetchedRecords, totalRecords, uniqueTeams }) => {
          progressState.vendorProgress.ftcscout = {
            status: 'running',
            completed: fetchedRecords,
            total: Math.max(1, totalRecords),
            detail: `${uniqueTeams} unique teams (${fetchedRecords}/${totalRecords} records)`,
          };
          progressState.message = `Scanned ${uniqueTeams} unique teams (${fetchedRecords}/${totalRecords} records)...`;
          emit();
        },
      });
      payloads.push(bulkPayload);
      vendorsSucceeded.add('ftcscout');
      progressState.vendorProgress.ftcscout = {
        status: 'done',
        completed: bulkPayload.teams.length,
        total: bulkPayload.teams.length,
        detail: `${bulkPayload.teams.length} teams`,
      };
      emit();
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      const msg = err instanceof Error ? err.message : String(err);
      progressState.warnings.push(msg);
      progressState.vendorProgress.ftcscout = {
        status: 'error',
        completed: 0,
        total: 1,
        detail: msg,
      };
      emit();
    }
  } else if (scope === 'event') {
    const discoveryTasks = enabledDataVendors.map(async (v) => {
      const cfg: VendorConfig = vault.vendors[v];
      const limiter = getLimiter(limiters, v);
      try {
        let bundle: VendorEventPayload;
        if (v === 'ftcscout') {
          bundle = await limiter.schedule(
            () =>
              adapters.fetchFtcScoutEvent(
                season,
                normalizedCode,
                cfg,
                vault.globalProxyUrl,
                signal,
              ),
            signal,
          );
        } else if (v === 'first') {
          bundle = await limiter.schedule(
            () =>
              adapters.fetchFirstEvent(
                season,
                normalizedCode,
                cfg,
                vault.globalProxyUrl,
                signal,
              ),
            signal,
          );
        } else {
          bundle = await limiter.schedule(
            () =>
              adapters.fetchToaEvent(
                season,
                normalizedCode,
                cfg,
                vault.globalProxyUrl,
                signal,
              ),
            signal,
          );
        }
        payloads.push(bundle);
        vendorsSucceeded.add(v);
        progressState.vendorProgress[v] = {
          status: 'done',
          completed: 1,
          total: 1,
          detail: `${bundle.teams.length} teams, ${bundle.matches.length} matches`,
        };
        emit();
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        const msg = err instanceof Error ? err.message : String(err);
        progressState.warnings.push(msg);
        progressState.vendorProgress[v] = {
          status: 'error',
          completed: 0,
          total: 1,
          detail: msg,
        };
        emit();
      }
    });

    await Promise.all(discoveryTasks);
  }

  if (scope !== 'team-list' && payloads.length === 0 && !existingSnapshot) {
    throw new Error(
      progressState.warnings.join(' | ') ||
        'All enabled vendors failed during discovery.',
    );
  }

  // Deduplicate roster + ourTeamNumber
  const rosterSet = new Set<number>();
  if (ourTeamNumber > 0) rosterSet.add(ourTeamNumber);
  if (scope === 'team-list') {
    for (const n of teamNumbers) {
      if (n > 0) rosterSet.add(n);
    }
    if (rosterSet.size === 0) {
      throw new Error('Provide at least one valid FTC team number to scan.');
    }
  } else {
    for (const p of payloads) {
      for (const t of p.teams) {
        if (t.teamNumber > 0) rosterSet.add(t.teamNumber);
      }
    }
  }
  const roster = Array.from(rosterSet).sort((a, b) => a - b);

  // Phase 2: Pre-event season history & media fan-out
  // In 'region' mode, bulk tepRecords already populated history + quickStats.
  const shouldFetchFtcHistory =
    (mode === 'full' || bypassCache) &&
    roster.length > 0 &&
    ((scope === 'event' && vault.vendors.ftcscout?.enabled) ||
      scope === 'team-list');

  if ((mode === 'full' || bypassCache) && roster.length > 0) {
    progressState.phase = 'history';
    progressState.message =
      scope === 'region'
        ? `Finishing enrichment for ${roster.length} teams...`
        : `Batch scouting ${roster.length} teams across enabled history & media vendors...`;

    const historyEnrichment: VendorTeamInput[] = [];
    const mediaEnrichment: VendorTeamInput[] = [];

    const tasks: Array<Promise<void>> = [];

    if (shouldFetchFtcHistory) {
      const cfg = vault.vendors.ftcscout;
      const limiter = getLimiter(limiters, 'ftcscout');
      let done = 0;
      progressState.vendorProgress.ftcscout = {
        status: 'running',
        completed: 0,
        total: roster.length,
        detail: `0/${roster.length} teams`,
      };
      emit();

      for (const teamNum of roster) {
        tasks.push(
          (async () => {
            const cacheKey = `ftcscout:hist:${season}:${teamNum}`;
            const cached = bypassCache
              ? null
              : await getCachedValue<VendorTeamInput>(cacheKey);
            if (cached) {
              progressState.cacheHits += 1;
              historyEnrichment.push(cached);
            } else {
              try {
                const res = await limiter.schedule(
                  () =>
                    adapters.fetchFtcScoutHistory(
                      season,
                      teamNum,
                      normalizedCode,
                      cfg,
                      vault.globalProxyUrl,
                      signal,
                    ),
                  signal,
                );
                if (res) {
                  historyEnrichment.push(res);
                  await setCachedValue(cacheKey, res, HISTORY_CACHE_TTL_MS);
                }
              } catch (err) {
                if (err instanceof DOMException && err.name === 'AbortError') {
                  throw err;
                }
                const msg = err instanceof Error ? err.message : String(err);
                if (progressState.warnings.length < 10) {
                  progressState.warnings.push(`FTCScout #${teamNum}: ${msg}`);
                }
              }
            }
            done += 1;
            progressState.vendorProgress.ftcscout = {
              status: done === roster.length ? 'done' : 'running',
              completed: done,
              total: roster.length,
              detail: `${done}/${roster.length} teams`,
            };
            emit();
          })(),
        );
      }
    }

    if (vault.vendors.toa?.enabled && vendorsSucceeded.has('toa')) {
      const cfg = vault.vendors.toa;
      const limiter = getLimiter(limiters, 'toa');
      let done = 0;
      progressState.vendorProgress.toa = {
        status: 'running',
        completed: 0,
        total: roster.length,
        detail: `Media 0/${roster.length}`,
      };
      emit();

      for (const teamNum of roster) {
        tasks.push(
          (async () => {
            const cacheKey = `toa:media:${season}:${teamNum}`;
            let media = bypassCache
              ? null
              : await getCachedValue<NonNullable<VendorTeamInput['media']>>(
                  cacheKey,
                );
            if (media) {
              progressState.cacheHits += 1;
            } else {
              try {
                media = await limiter.schedule(
                  () =>
                    adapters.fetchToaMedia(
                      season,
                      teamNum,
                      cfg,
                      vault.globalProxyUrl,
                      signal,
                    ),
                  signal,
                );
                await setCachedValue(cacheKey, media, MEDIA_CACHE_TTL_MS);
              } catch {
                media = [];
              }
            }
            if (media.length > 0) {
              mediaEnrichment.push({ teamNumber: teamNum, media });
            }
            done += 1;
            progressState.vendorProgress.toa = {
              status: done === roster.length ? 'done' : 'running',
              completed: done,
              total: roster.length,
              detail: `Media ${done}/${roster.length}`,
            };
            emit();
          })(),
        );
      }
    }

    if (vault.vendors.youtube?.enabled && vault.vendors.youtube.apiKey?.trim()) {
      const cfg = vault.vendors.youtube;
      const limiter = getLimiter(limiters, 'youtube');
      const ytRoster = scope === 'region' && roster.length > 50 ? roster.slice(0, 50) : roster;
      if (scope === 'region' && roster.length > 50) {
        progressState.warnings.push(
          `YouTube API enrichment capped to first 50 teams during bulk region scan (${roster.length} total) to preserve API quota.`,
        );
      }
      let done = 0;
      progressState.vendorProgress.youtube = {
        status: 'running',
        completed: 0,
        total: ytRoster.length,
        detail: `0/${ytRoster.length} teams`,
      };
      emit();

      for (const teamNum of ytRoster) {
        tasks.push(
          (async () => {
            const cacheKey = `yt:videos:${season}:${teamNum}`;
            let videos = bypassCache
              ? null
              : await getCachedValue<NonNullable<VendorTeamInput['media']>>(
                  cacheKey,
                );
            if (videos) {
              progressState.cacheHits += 1;
            } else {
              try {
                videos = await limiter.schedule(
                  () =>
                    adapters.fetchYoutubeVideos(
                      teamNum,
                      season,
                      cfg,
                      vault.globalProxyUrl,
                      signal,
                    ),
                  signal,
                );
                await setCachedValue(cacheKey, videos, MEDIA_CACHE_TTL_MS);
              } catch (err) {
                if (err instanceof DOMException && err.name === 'AbortError') {
                  throw err;
                }
                const msg = err instanceof Error ? err.message : String(err);
                if (progressState.warnings.length < 10) {
                  progressState.warnings.push(`YouTube #${teamNum}: ${msg}`);
                }
                videos = [];
              }
            }
            mediaEnrichment.push({
              teamNumber: teamNum,
              media: [
                ...(videos ?? []),
                getYoutubeFallbackLink(teamNum, season),
              ],
            });
            done += 1;
            progressState.vendorProgress.youtube = {
              status: done === ytRoster.length ? 'done' : 'running',
              completed: done,
              total: ytRoster.length,
              detail: `${done}/${ytRoster.length} teams`,
            };
            if (videos && videos.length > 0) vendorsSucceeded.add('youtube');
            emit();
          })(),
        );
      }
    }

    await Promise.all(tasks);

    if (historyEnrichment.length > 0) {
      if (scope === 'team-list') vendorsSucceeded.add('ftcscout');
      payloads.push({
        vendor: 'ftcscout',
        fetchedAt: new Date().toISOString(),
        eventMeta:
          scope === 'team-list'
            ? {
                season,
                eventCode: normalizedCode,
                name: `Custom Team Batch (${historyEnrichment.length} Teams · ${season})`,
              }
            : undefined,
        teams: historyEnrichment,
        matches: [],
      });
    }
    if (mediaEnrichment.length > 0) {
      payloads.push({
        vendor: 'youtube',
        fetchedAt: new Date().toISOString(),
        teams: mediaEnrichment,
        matches: [],
      });
    }
  }

  // Phase 3: Reconcile & persist
  progressState.phase = 'reconcile';
  progressState.message = 'Reconciling canonical team dossiers & analytics...';
  emit();

  const snapshot = reconcileEventData({
    season,
    eventCode: normalizedCode,
    ourTeamNumber,
    payloads,
    existingSnapshot,
  });

  snapshot.runLogs = [
    {
      id: `run-${Date.now()}`,
      mode,
      startedAt,
      finishedAt: new Date().toISOString(),
      vendorsAttempted,
      vendorsSucceeded: Array.from(vendorsSucceeded),
      warnings: progressState.warnings,
      teamsCount: snapshot.teams.length,
      matchesCount: snapshot.matches.length,
      cacheHits: progressState.cacheHits,
    },
    ...snapshot.runLogs,
  ].slice(0, 15);

  if (persist) {
    await saveSnapshot(snapshot);
  }

  progressState.phase = 'done';
  progressState.message = `Scout complete: ${snapshot.teams.length} teams, ${snapshot.matches.length} matches.`;
  emit();

  return {
    snapshot,
    warnings: progressState.warnings,
    cacheHits: progressState.cacheHits,
  };
}
