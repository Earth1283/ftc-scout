import { URL } from 'node:url';

const EXPLICIT_ALLOWLIST = new Set([
  'api.ftcscout.org',
  'ftc-api.firstinspires.org',
  'theorangealliance.org',
  'www.googleapis.com',
  'api.anthropic.com',
  'api.openai.com',
  'openrouter.ai',
  'generativelanguage.googleapis.com',
  'api.groq.com',
  'api.together.xyz',
  'api.mistral.ai',
  'api.deepseek.com',
]);

const LOCAL_LLM_HOSTS = new Set(['localhost', '127.0.0.1']);
const LOCAL_LLM_PORTS = new Set(['11434', '1234', '8000', '8080']);

const STRIP_REQ_HEADERS = new Set([
  'host',
  'origin',
  'referer',
  'connection',
  'keep-alive',
  'transfer-encoding',
  'content-length',
  'accept-encoding',
  'cookie',
]);

const STRIP_RES_HEADERS = new Set([
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'connection',
  'set-cookie',
  'cache-control',
  'etag',
  'last-modified',
]);

function isPrivateOrBlockedHost(hostname) {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower === '[::1]' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localhost')
  ) {
    return true;
  }

  // IPv6 private/link-local
  const cleanV6 = lower.replace(/^\[|\]$/g, '');
  if (
    cleanV6 === '::1' ||
    cleanV6.startsWith('fe80:') ||
    cleanV6.startsWith('fc') ||
    cleanV6.startsWith('fd')
  ) {
    return true;
  }

  // IPv4 literal check
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(lower);
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])];
    if (a === 10) return true;
    if (a === 127) return true;
    if (a === 0) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }

  return false;
}

export function isAllowedUpstreamUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { ok: false, reason: 'Invalid upstream URL.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, reason: `Blocked protocol: ${parsed.protocol}` };
  }

  const host = parsed.hostname.toLowerCase();
  if (EXPLICIT_ALLOWLIST.has(host)) {
    return { ok: true, url: parsed };
  }

  // Allow local Ollama / LM Studio ports explicitly
  if (LOCAL_LLM_HOSTS.has(host) && LOCAL_LLM_PORTS.has(parsed.port)) {
    return { ok: true, url: parsed };
  }

  if (parsed.protocol !== 'https:') {
    return {
      ok: false,
      reason: 'Only HTTPS is allowed for non-local custom endpoints.',
    };
  }

  if (isPrivateOrBlockedHost(host)) {
    return {
      ok: false,
      reason: `Blocked private or loopback upstream host: ${host}`,
    };
  }

  return { ok: true, url: parsed };
}

function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader(
    'Access-Control-Allow-Methods',
    'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  );
  res.setHeader('Access-Control-Allow-Headers', '*');
}

function sendJson(res, status, payload) {
  setCorsHeaders(res);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readRequestBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (Buffer.isBuffer(req.body)) return req.body;
    if (typeof req.body === 'string') return Buffer.from(req.body);
    return Buffer.from(JSON.stringify(req.body));
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

export async function handleProxyRequest(req, res, fetchImpl = globalThis.fetch) {
  const reqUrl = new URL(req.url || '/', 'http://localhost');
  const pathname = reqUrl.pathname;

  if (pathname === '/api/proxy/health') {
    return sendJson(res, 200, { ok: true, mode: 'server-backend' });
  }

  if (req.method === 'OPTIONS') {
    setCorsHeaders(res);
    res.statusCode = 204;
    res.end();
    return;
  }

  const targetRaw = reqUrl.searchParams.get('url');
  if (!targetRaw) {
    return sendJson(res, 400, { error: 'Missing ?url= query parameter.' });
  }

  const check = isAllowedUpstreamUrl(targetRaw);
  if (!check.ok || !check.url) {
    return sendJson(res, 403, { error: check.reason || 'Upstream URL blocked.' });
  }

  const method = (req.method || 'GET').toUpperCase();
  const forwardHeaders = new Headers();
  for (const [key, val] of Object.entries(req.headers || {})) {
    if (val === undefined) continue;
    const lower = key.toLowerCase();
    if (STRIP_REQ_HEADERS.has(lower) || lower.startsWith('sec-')) continue;
    forwardHeaders.set(key, Array.isArray(val) ? val.join(', ') : String(val));
  }

  let body;
  if (method !== 'GET' && method !== 'HEAD') {
    const buf = await readRequestBody(req);
    if (buf && buf.length > 0) body = buf;
  }

  let upstream;
  try {
    upstream = await fetchImpl(check.url.toString(), {
      method,
      headers: forwardHeaders,
      body,
      cache: 'no-store',
    });
  } catch (err) {
    return sendJson(res, 502, {
      error: `Upstream request failed: ${err instanceof Error ? err.message : String(err)}`,
    });
  }

  setCorsHeaders(res);
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.statusCode = upstream.status;
  upstream.headers.forEach((value, key) => {
    if (STRIP_RES_HEADERS.has(key.toLowerCase())) return;
    res.setHeader(key, value);
  });

  const arrayBuf = await upstream.arrayBuffer();
  res.end(Buffer.from(arrayBuf));
}
