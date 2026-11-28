import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { handleProxyRequest, isAllowedUpstreamUrl } from '../proxyHandler.mjs';

function createMockRes() {
  const headers: Record<string, string> = {};
  let bodyText = '';
  const res = {
    statusCode: 200,
    setHeader(k: string, v: string) {
      headers[k.toLowerCase()] = String(v);
    },
    end(chunk?: Buffer | string) {
      if (chunk !== undefined) {
        bodyText += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
      }
    },
    get headers() {
      return headers;
    },
    get body() {
      return bodyText;
    },
  };
  return res;
}

describe('server backend proxyHandler', () => {
  it('returns 200 ok on /api/proxy/health', async () => {
    const req = Object.assign(new EventEmitter(), {
      url: '/api/proxy/health',
      method: 'GET',
      headers: {},
    });
    const res = createMockRes();
    await handleProxyRequest(req, res);

    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({ ok: true, mode: 'server-backend' });
  });

  it('relays allowed upstream API requests with auth headers and CORS', async () => {
    let forwardedHeaders: Headers | undefined;
    const mockFetch = vi.fn(async (_url: string, init?: RequestInit) => {
      forwardedHeaders = init?.headers as Headers;
      return new Response(JSON.stringify({ season: 2025 }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    });

    const req = Object.assign(new EventEmitter(), {
      url: `/api/proxy?url=${encodeURIComponent('https://ftc-api.firstinspires.org/v2.0/2025')}`,
      method: 'GET',
      headers: {
        authorization: 'Basic dXNlcjpwYXNz',
        host: 'localhost:9005',
        cookie: 'session=bad',
      },
    });
    const res = createMockRes();
    await handleProxyRequest(req, res, mockFetch as unknown as typeof fetch);

    expect(res.statusCode).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe('*');
    expect(JSON.parse(res.body)).toEqual({ season: 2025 });
    expect(forwardedHeaders?.get('authorization')).toBe('Basic dXNlcjpwYXNz');
    expect(forwardedHeaders?.has('cookie')).toBe(false);
    expect(forwardedHeaders?.has('host')).toBe(false);
  });

  it('blocks SSRF private/loopback/metadata/non-http URLs with 403', async () => {
    expect(isAllowedUpstreamUrl('http://169.254.169.254/latest/meta-data/').ok).toBe(false);
    expect(isAllowedUpstreamUrl('https://10.0.0.5/secret').ok).toBe(false);
    expect(isAllowedUpstreamUrl('file:///etc/passwd').ok).toBe(false);

    const req = Object.assign(new EventEmitter(), {
      url: `/api/proxy?url=${encodeURIComponent('http://169.254.169.254/latest/meta-data/')}`,
      method: 'GET',
      headers: {},
    });
    const res = createMockRes();
    await handleProxyRequest(req, res);

    expect(res.statusCode).toBe(403);
  });
});
