import { VendorHttpError } from '../vendors/http';

export interface LimiterPolicy {
  maxConcurrent: number;
  minIntervalMs: number;
  maxRetries: number;
  baseBackoffMs: number;
}

export const DEFAULT_VENDOR_POLICIES: Record<string, LimiterPolicy> = {
  ftcscout: { maxConcurrent: 3, minIntervalMs: 220, maxRetries: 3, baseBackoffMs: 500 },
  first: { maxConcurrent: 4, minIntervalMs: 180, maxRetries: 3, baseBackoffMs: 600 },
  toa: { maxConcurrent: 2, minIntervalMs: 320, maxRetries: 3, baseBackoffMs: 800 },
  youtube: { maxConcurrent: 2, minIntervalMs: 300, maxRetries: 2, baseBackoffMs: 1000 },
};

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export class VendorRateLimiter {
  private readonly policy: LimiterPolicy;
  private active = 0;
  private lastStartAt = 0;
  private queue: Array<() => void> = [];

  constructor(policy: LimiterPolicy) {
    this.policy = policy;
  }

  private async acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    while (this.active >= this.policy.maxConcurrent) {
      await new Promise<void>((resolve, reject) => {
        const onAbort = () => {
          this.queue = this.queue.filter((fn) => fn !== wake);
          reject(new DOMException('Aborted', 'AbortError'));
        };
        const wake = () => {
          signal?.removeEventListener('abort', onAbort);
          resolve();
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        this.queue.push(wake);
      });
    }

    this.active += 1;
    const elapsed = Date.now() - this.lastStartAt;
    if (elapsed < this.policy.minIntervalMs) {
      try {
        await sleep(this.policy.minIntervalMs - elapsed, signal);
      } catch (err) {
        this.release();
        throw err;
      }
    }
    this.lastStartAt = Date.now();
  }

  private release(): void {
    this.active = Math.max(0, this.active - 1);
    const next = this.queue.shift();
    if (next) next();
  }

  async schedule<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    let attempt = 0;
    while (true) {
      await this.acquire(signal);
      try {
        const result = await fn();
        this.release();
        return result;
      } catch (err) {
        this.release();
        if (signal?.aborted) throw err;
        if (err instanceof DOMException && err.name === 'AbortError') throw err;

        const isRetryable =
          err instanceof VendorHttpError &&
          (err.kind === 'rate_limit' ||
            (err.kind === 'http_error' && (err.status ?? 0) >= 500));

        if (!isRetryable || attempt >= this.policy.maxRetries) {
          throw err;
        }

        attempt += 1;
        const jitter = Math.floor(Math.random() * 150);
        const backoff =
          err.retryAfterMs ??
          this.policy.baseBackoffMs * 2 ** (attempt - 1) + jitter;
        await sleep(backoff, signal);
      }
    }
  }
}
