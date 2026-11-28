import type { ProxyMode, VendorConfig, VendorId } from '../core/types';

export type VendorErrorKind =
  | 'cors_or_network'
  | 'auth'
  | 'rate_limit'
  | 'not_found'
  | 'http_error'
  | 'aborted';

export class VendorHttpError extends Error {
  readonly vendor: VendorId;
  readonly kind: VendorErrorKind;
  readonly status?: number;
  readonly retryAfterMs?: number;

  constructor(
    vendor: VendorId,
    kind: VendorErrorKind,
    message: string,
    status?: number,
    retryAfterMs?: number,
  ) {
    super(message);
    this.name = 'VendorHttpError';
    this.vendor = vendor;
    this.kind = kind;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
  }
}

export const BACKEND_PROXY_ENDPOINT = '/api/proxy';
export const BACKEND_PROXY_HEALTH = '/api/proxy/health';

let backendProxyAvailable = false;

export function setBackendProxyAvailable(available: boolean): void {
  backendProxyAvailable = available;
}

export function isBackendProxyAvailable(): boolean {
  return backendProxyAvailable;
}

export async function checkBackendProxyHealth(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    backendProxyAvailable = false;
    return false;
  }
  try {
    const res = await fetch(BACKEND_PROXY_HEALTH, {
      method: 'GET',
      cache: 'no-store',
    });
    if (!res.ok) {
      backendProxyAvailable = false;
      return false;
    }
    const json = (await res.json()) as { ok?: boolean };
    backendProxyAvailable = Boolean(json.ok);
    return backendProxyAvailable;
  } catch {
    backendProxyAvailable = false;
    return false;
  }
}

export function isLocalhostRuntime(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]';
}

function buildProxyUrl(baseProxyUrl: string, directUrl: string): string {
  const cleanBase = baseProxyUrl.trim().replace(/\/+$/, '');
  const sep = cleanBase.includes('?') ? '&' : '?';
  return `${cleanBase}${sep}url=${encodeURIComponent(directUrl)}`;
}

export function resolveVendorUrl(
  directUrl: string,
  localProxyPath: string | null,
  proxyMode: ProxyMode,
  customProxyUrl?: string,
  globalProxyUrl?: string,
): string {
  if (proxyMode === 'backend') {
    return buildProxyUrl(BACKEND_PROXY_ENDPOINT, directUrl);
  }

  if (proxyMode === 'direct') {
    return directUrl;
  }

  const trimmedCustom = (customProxyUrl || globalProxyUrl || '').trim();
  if (proxyMode === 'custom' && trimmedCustom) {
    return buildProxyUrl(trimmedCustom, directUrl);
  }

  // 'auto' mode: prefer verified server backend proxy when available (works on localhost, LAN IP, and domain)
  if (proxyMode === 'auto' && backendProxyAvailable) {
    return buildProxyUrl(BACKEND_PROXY_ENDPOINT, directUrl);
  }

  if (
    proxyMode === 'auto' &&
    localProxyPath &&
    import.meta.env.DEV &&
    isLocalhostRuntime()
  ) {
    return localProxyPath;
  }

  if (proxyMode === 'auto' && trimmedCustom) {
    return buildProxyUrl(trimmedCustom, directUrl);
  }

  return directUrl;
}

export function parseRetryAfterMs(headerVal: string | null): number | undefined {
  if (!headerVal) return undefined;
  const seconds = Number(headerVal);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, 30_000);
  }
  const dateMs = Date.parse(headerVal);
  if (!Number.isNaN(dateMs)) {
    return Math.max(0, Math.min(dateMs - Date.now(), 30_000));
  }
  return undefined;
}

export function classifyHttpResponseError(
  vendor: VendorId,
  res: Response,
  detail = '',
): VendorHttpError {
  const status = res.status;
  if (status === 401 || status === 403) {
    return new VendorHttpError(
      vendor,
      'auth',
      `[${vendor.toUpperCase()}] Authentication failed (${status}). Check your API credentials.${detail ? ` ${detail}` : ''}`,
      status,
    );
  }
  if (status === 404) {
    return new VendorHttpError(
      vendor,
      'not_found',
      `[${vendor.toUpperCase()}] Resource not found (404). Verify event code and season.`,
      status,
    );
  }
  if (status === 429) {
    const retryAfterMs = parseRetryAfterMs(res.headers.get('Retry-After'));
    return new VendorHttpError(
      vendor,
      'rate_limit',
      `[${vendor.toUpperCase()}] Rate limited (429). Backing off automatically.`,
      status,
      retryAfterMs,
    );
  }
  return new VendorHttpError(
    vendor,
    'http_error',
    `[${vendor.toUpperCase()}] HTTP ${status}${detail ? `: ${detail}` : ''}`,
    status,
  );
}

export function classifyThrownError(
  vendor: VendorId,
  err: unknown,
): VendorHttpError {
  if (err instanceof VendorHttpError) return err;
  if (err instanceof DOMException && err.name === 'AbortError') {
    return new VendorHttpError(vendor, 'aborted', 'Request cancelled by user.');
  }
  const msg = err instanceof Error ? err.message : String(err);
  if (
    err instanceof TypeError ||
    /failed to fetch|networkerror|cors|load failed/i.test(msg)
  ) {
    return new VendorHttpError(
      vendor,
      'cors_or_network',
      `[${vendor.toUpperCase()}] Blocked by browser CORS or network offline. Switch Routing to "Server Backend Proxy (/api/proxy)" in Vendor Vault or set a custom CORS Proxy URL.`,
    );
  }
  return new VendorHttpError(vendor, 'http_error', msg);
}

export interface VendorDiagnosticResult {
  ok: boolean;
  kind: 'connected' | VendorErrorKind;
  latencyMs: number;
  message: string;
}

export function getEffectiveProxyTarget(
  config: VendorConfig,
  globalProxyUrl?: string,
): { mode: ProxyMode; proxyUrl?: string } {
  return {
    mode: config.proxyMode,
    proxyUrl: config.customProxyUrl?.trim() || globalProxyUrl?.trim(),
  };
}

export const CLOUDFLARE_WORKER_TEMPLATE = `// Deploy on Cloudflare Workers (Free Tier) for static-hosted CORS access
const ALLOWED_HOSTS = new Set([
  'ftc-api.firstinspires.org',
  'theorangealliance.org',
  'api.openai.com',
  'generativelanguage.googleapis.com',
  'api.ftcscout.org',
  'www.googleapis.com',
  'mc5.leapmotorintl.com',
]);

export default {
  async fetch(request) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders() });
    }
    const target = new URL(request.url).searchParams.get('url');
    if (!target) return new Response('Missing ?url=', { status: 400 });
    const parsed = new URL(target);
    if (!ALLOWED_HOSTS.has(parsed.hostname)) {
      return new Response('Host not allowlisted', { status: 403 });
    }
    const upstream = await fetch(target, {
      method: request.method,
      headers: request.headers,
      body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
    });
    const headers = new Headers(upstream.headers);
    for (const [k, v] of Object.entries(corsHeaders())) headers.set(k, v);
    return new Response(upstream.body, { status: upstream.status, headers });
  },
};

function corsHeaders() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': '*',
  };
}`;
