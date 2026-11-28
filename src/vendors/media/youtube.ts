import type { MediaItem, VendorConfig } from '../../core/types';
import {
  classifyHttpResponseError,
  classifyThrownError,
  resolveVendorUrl,
  type VendorDiagnosticResult,
} from '../http';

const YT_SEARCH_URL = 'https://www.googleapis.com/youtube/v3/search';

export function getYoutubeFallbackLink(
  teamNumber: number,
  season: number,
): MediaItem {
  const q = encodeURIComponent(`FTC ${teamNumber} ${season} robot`);
  return {
    id: `yt-search-${teamNumber}-${season}`,
    type: 'link',
    title: `Search YouTube: FTC ${teamNumber} (${season})`,
    url: `https://www.youtube.com/results?search_query=${q}`,
    source: 'youtube',
  };
}

interface YoutubeSearchResponse {
  items?: Array<{
    id?: { videoId?: string };
    snippet?: {
      title?: string;
      thumbnails?: {
        medium?: { url?: string };
        default?: { url?: string };
      };
    };
  }>;
}

export async function testYoutubeConnection(
  config: VendorConfig,
  globalProxyUrl?: string,
): Promise<VendorDiagnosticResult> {
  const t0 = performance.now();
  const key = (config.apiKey ?? '').trim();
  if (!key) {
    return {
      ok: false,
      kind: 'auth',
      latencyMs: 0,
      message: 'Enter a YouTube Data API v3 key to enable automated reveal fetching.',
    };
  }
  const direct = `${YT_SEARCH_URL}?part=snippet&type=video&maxResults=1&q=${encodeURIComponent('FTC robotics')}&key=${encodeURIComponent(key)}`;
  const url = resolveVendorUrl(
    direct,
    null,
    config.proxyMode,
    config.customProxyUrl,
    globalProxyUrl,
  );
  try {
    const res = await fetch(url);
    if (!res.ok) {
      const err = classifyHttpResponseError('youtube', res);
      return {
        ok: false,
        kind: err.kind,
        latencyMs: Math.round(performance.now() - t0),
        message: err.message,
      };
    }
    return {
      ok: true,
      kind: 'connected',
      latencyMs: Math.round(performance.now() - t0),
      message: 'Connected to YouTube Data API v3.',
    };
  } catch (err) {
    const classified = classifyThrownError('youtube', err);
    return {
      ok: false,
      kind: classified.kind,
      latencyMs: Math.round(performance.now() - t0),
      message: classified.message,
    };
  }
}

export async function fetchTeamYoutubeVideos(
  teamNumber: number,
  season: number,
  config: VendorConfig,
  globalProxyUrl?: string,
  signal?: AbortSignal,
): Promise<MediaItem[]> {
  const key = (config.apiKey ?? '').trim();
  if (!key) return [];

  const q = encodeURIComponent(`FTC ${teamNumber} ${season} robot reveal OR match`);
  const direct = `${YT_SEARCH_URL}?part=snippet&type=video&maxResults=2&q=${q}&key=${encodeURIComponent(key)}`;
  const url = resolveVendorUrl(
    direct,
    null,
    config.proxyMode,
    config.customProxyUrl,
    globalProxyUrl,
  );

  let res: Response;
  try {
    res = await fetch(url, { signal });
  } catch (err) {
    throw classifyThrownError('youtube', err);
  }
  if (!res.ok) {
    throw classifyHttpResponseError('youtube', res);
  }

  const json = (await res.json()) as YoutubeSearchResponse;
  const out: MediaItem[] = [];
  for (const item of json.items ?? []) {
    const videoId = item.id?.videoId;
    if (!videoId) continue;
    out.push({
      id: `yt-${videoId}`,
      type: 'video',
      title: item.snippet?.title ?? `FTC ${teamNumber} Video`,
      url: `https://www.youtube.com/watch?v=${videoId}`,
      thumbnailUrl:
        item.snippet?.thumbnails?.medium?.url ??
        item.snippet?.thumbnails?.default?.url,
      source: 'youtube',
    });
  }
  return out;
}
