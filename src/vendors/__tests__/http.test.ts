import { afterEach, describe, expect, it } from 'vitest';
import {
  BACKEND_PROXY_ENDPOINT,
  resolveVendorUrl,
  setBackendProxyAvailable,
} from '../http';

describe('resolveVendorUrl', () => {
  afterEach(() => {
    setBackendProxyAvailable(false);
  });

  it('routes through /api/proxy in backend mode regardless of host', () => {
    const target = 'https://ftc-api.firstinspires.org/v2.0/2025';
    expect(
      resolveVendorUrl(target, '/proxy/first/v2.0/2025', 'backend'),
    ).toBe(`${BACKEND_PROXY_ENDPOINT}?url=${encodeURIComponent(target)}`);
  });

  it('routes through /api/proxy in auto mode when backend proxy is online', () => {
    const target = 'https://api.openai.com/v1/chat/completions';
    setBackendProxyAvailable(true);
    expect(
      resolveVendorUrl(target, '/proxy/openai/v1/chat/completions', 'auto'),
    ).toBe(`${BACKEND_PROXY_ENDPOINT}?url=${encodeURIComponent(target)}`);
  });

  it('respects direct mode and custom proxy mode', () => {
    const target = 'https://theorangealliance.org/api/seasons';
    setBackendProxyAvailable(true);
    expect(resolveVendorUrl(target, '/proxy/toa/seasons', 'direct')).toBe(
      target,
    );
    expect(
      resolveVendorUrl(
        target,
        '/proxy/toa/seasons',
        'custom',
        'https://my-worker.workers.dev',
      ),
    ).toBe(`https://my-worker.workers.dev?url=${encodeURIComponent(target)}`);
  });
});
