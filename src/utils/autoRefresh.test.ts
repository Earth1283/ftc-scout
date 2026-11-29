import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AutoRefreshIntervalMinutes, ScoutSnapshot } from '../core/types';
import {
  DEFAULT_AUTO_REFRESH_MINUTES,
  deriveSnapshotRefreshTarget,
  formatCountdown,
  getAutoRefreshPauseReason,
  isDemoSnapshot,
  normalizeAutoRefreshMinutes,
  useAutoRefresh,
} from './autoRefresh';

function makeSnapshot(overrides: Partial<ScoutSnapshot> = {}): ScoutSnapshot {
  return {
    id: '2025:USCA-QUAL',
    season: 2025,
    eventCode: 'USCA-QUAL',
    ourTeamNumber: 18422,
    eventMeta: {
      season: 2025,
      eventCode: 'USCA-QUAL',
      name: 'NorCal Qualifier',
      sources: ['ftcscout'],
    },
    teams: [],
    matches: [],
    aiBriefs: {},
    runLogs: [],
    createdAt: '2025-11-29T09:00:00.000Z',
    updatedAt: '2025-11-29T10:00:00.000Z',
    ...overrides,
  };
}

describe('autoRefresh utilities', () => {
  it('normalizes supported intervals and falls back to 4m default', () => {
    expect(DEFAULT_AUTO_REFRESH_MINUTES).toBe(4);
    expect(normalizeAutoRefreshMinutes(0)).toBe(0);
    expect(normalizeAutoRefreshMinutes(3)).toBe(3);
    expect(normalizeAutoRefreshMinutes(4)).toBe(4);
    expect(normalizeAutoRefreshMinutes(5)).toBe(5);

    expect(normalizeAutoRefreshMinutes(undefined)).toBe(4);
    expect(normalizeAutoRefreshMinutes(null)).toBe(4);
    expect(normalizeAutoRefreshMinutes(2)).toBe(4);
    expect(normalizeAutoRefreshMinutes(10)).toBe(4);
    expect(normalizeAutoRefreshMinutes('4')).toBe(4);
  });

  it('detects demo snapshots by eventCode or demo-seed runLog', () => {
    expect(isDemoSnapshot(null)).toBe(false);
    expect(isDemoSnapshot(makeSnapshot())).toBe(false);
    expect(
      isDemoSnapshot(makeSnapshot({ eventCode: 'USCA-DEMO' })),
    ).toBe(true);
    expect(
      isDemoSnapshot(
        makeSnapshot({
          eventCode: 'CUSTOM-TEST',
          runLogs: [
            {
              id: 'demo-seed',
              mode: 'full',
              startedAt: '2025-11-29T09:00:00.000Z',
              finishedAt: '2025-11-29T09:00:01.000Z',
              vendorsAttempted: ['ftcscout'],
              vendorsSucceeded: ['ftcscout'],
              warnings: [],
              teamsCount: 24,
              matchesCount: 12,
              cacheHits: 0,
            },
          ],
        }),
      ),
    ).toBe(true);
  });

  it('computes pause reasons in precedence order', () => {
    const liveSnap = makeSnapshot();
    const demoSnap = makeSnapshot({ eventCode: 'USCA-DEMO' });

    expect(
      getAutoRefreshPauseReason({
        snapshot: null,
        isOnline: false,
        autoRefreshMinutes: 0,
      }),
    ).toBe('off');

    expect(
      getAutoRefreshPauseReason({
        snapshot: null,
        isOnline: false,
        autoRefreshMinutes: 4,
      }),
    ).toBe('no-snapshot');

    expect(
      getAutoRefreshPauseReason({
        snapshot: demoSnap,
        isOnline: false,
        autoRefreshMinutes: 4,
      }),
    ).toBe('offline');

    expect(
      getAutoRefreshPauseReason({
        snapshot: demoSnap,
        isOnline: true,
        autoRefreshMinutes: 4,
      }),
    ).toBe('demo');

    expect(
      getAutoRefreshPauseReason({
        snapshot: liveSnap,
        isOnline: true,
        autoRefreshMinutes: 3,
      }),
    ).toBeNull();
  });

  it('derives refresh targets for event, region, global, and custom team-list snapshots', () => {
    expect(deriveSnapshotRefreshTarget(makeSnapshot())).toEqual({
      scope: 'event',
      season: 2025,
      eventCode: 'USCA-QUAL',
      ourTeamNumber: 18422,
    });

    expect(
      deriveSnapshotRefreshTarget(
        makeSnapshot({ eventCode: 'REGION-USCANO' }),
      ),
    ).toEqual({
      scope: 'region',
      season: 2025,
      eventCode: '',
      region: 'USCANO',
      ourTeamNumber: 18422,
    });

    expect(
      deriveSnapshotRefreshTarget(
        makeSnapshot({ eventCode: 'GLOBAL-ALL' }),
      ),
    ).toEqual({
      scope: 'region',
      season: 2025,
      eventCode: '',
      region: 'All',
      ourTeamNumber: 18422,
    });

    const teamListSnap = makeSnapshot({
      eventCode: 'CUSTOM-BATCH',
      teams: [
        { teamNumber: 11115 } as ScoutSnapshot['teams'][number],
        { teamNumber: 18422 } as ScoutSnapshot['teams'][number],
      ],
    });
    expect(deriveSnapshotRefreshTarget(teamListSnap)).toEqual({
      scope: 'team-list',
      season: 2025,
      eventCode: '',
      teamNumbers: [11115, 18422],
      ourTeamNumber: 18422,
    });
  });

  it('formats countdown strings', () => {
    expect(formatCountdown(0)).toBe('now');
    expect(formatCountdown(-500)).toBe('now');
    expect(formatCountdown(12_300)).toBe('13s');
    expect(formatCountdown(59_000)).toBe('59s');
    expect(formatCountdown(60_000)).toBe('1m 00s');
    expect(formatCountdown(240_000)).toBe('4m 00s');
    expect(formatCountdown(185_000)).toBe('3m 05s');
  });
});

describe('useAutoRefresh', () => {
  let visibilityState: DocumentVisibilityState = 'visible';

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-28T12:00:00.000Z'));
    visibilityState = 'visible';
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => visibilityState,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('fires onRefresh after the configured interval (4m) and not earlier', () => {
    const onRefresh = vi.fn();
    const { result } = renderHook(() =>
      useAutoRefresh({
        intervalMinutes: 4,
        enabled: true,
        isRunning: false,
        resetKey: '2025:USCA-QUAL',
        onRefresh,
      }),
    );

    expect(result.current.nextAutoRefreshAt).toBe(Date.now() + 240_000);

    act(() => {
      vi.advanceTimersByTime(239_999);
    });
    expect(onRefresh).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('does not fire when interval is 0, disabled, or already running', () => {
    const onRefresh = vi.fn();
    const { rerender, result } = renderHook(
      (props: {
        intervalMinutes: AutoRefreshIntervalMinutes;
        enabled: boolean;
        isRunning: boolean;
      }) =>
        useAutoRefresh({
          ...props,
          resetKey: '2025:USCA-QUAL',
          onRefresh,
        }),
      {
        initialProps: {
          intervalMinutes: 0 as AutoRefreshIntervalMinutes,
          enabled: true,
          isRunning: false,
        },
      },
    );

    expect(result.current.nextAutoRefreshAt).toBeNull();
    act(() => {
      vi.advanceTimersByTime(300_000);
    });
    expect(onRefresh).not.toHaveBeenCalled();

    rerender({ intervalMinutes: 3, enabled: false, isRunning: false });
    expect(result.current.nextAutoRefreshAt).toBeNull();
    act(() => {
      vi.advanceTimersByTime(300_000);
    });
    expect(onRefresh).not.toHaveBeenCalled();

    rerender({ intervalMinutes: 3, enabled: true, isRunning: true });
    expect(result.current.nextAutoRefreshAt).toBeNull();
    act(() => {
      vi.advanceTimersByTime(300_000);
    });
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('resets the full countdown after isRunning transitions from true to false', () => {
    const onRefresh = vi.fn();
    const { rerender, result } = renderHook(
      ({ isRunning }: { isRunning: boolean }) =>
        useAutoRefresh({
          intervalMinutes: 3,
          enabled: true,
          isRunning,
          resetKey: '2025:USCA-QUAL',
          onRefresh,
        }),
      { initialProps: { isRunning: false } },
    );

    act(() => {
      vi.advanceTimersByTime(120_000);
    });
    expect(onRefresh).not.toHaveBeenCalled();

    // Simulate a manual refresh running for 20s
    rerender({ isRunning: true });
    expect(result.current.nextAutoRefreshAt).toBeNull();
    act(() => {
      vi.advanceTimersByTime(20_000);
    });

    // Finish running -> full 3m window starts fresh
    rerender({ isRunning: false });
    expect(result.current.nextAutoRefreshAt).toBe(Date.now() + 180_000);

    act(() => {
      vi.advanceTimersByTime(179_999);
    });
    expect(onRefresh).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('defers refresh while tab is hidden and triggers when visibility returns', () => {
    const onRefresh = vi.fn();
    renderHook(() =>
      useAutoRefresh({
        intervalMinutes: 3,
        enabled: true,
        isRunning: false,
        resetKey: '2025:USCA-QUAL',
        onRefresh,
      }),
    );

    visibilityState = 'hidden';
    act(() => {
      vi.advanceTimersByTime(200_000);
    });
    expect(onRefresh).not.toHaveBeenCalled();

    visibilityState = 'visible';
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });

  it('reschedules cleanly when intervalMinutes or resetKey changes', () => {
    const onRefresh = vi.fn();
    const { rerender } = renderHook(
      (props: { intervalMinutes: AutoRefreshIntervalMinutes; resetKey: string }) =>
        useAutoRefresh({
          intervalMinutes: props.intervalMinutes,
          enabled: true,
          isRunning: false,
          resetKey: props.resetKey,
          onRefresh,
        }),
      { initialProps: { intervalMinutes: 4 as AutoRefreshIntervalMinutes, resetKey: 'snap-1' } },
    );

    act(() => {
      vi.advanceTimersByTime(150_000);
    });
    expect(onRefresh).not.toHaveBeenCalled();

    // Switch to 3m -> old 4m timer cleared, new 3m timer starts
    rerender({ intervalMinutes: 3, resetKey: 'snap-1' });
    act(() => {
      vi.advanceTimersByTime(100_000);
    });
    expect(onRefresh).not.toHaveBeenCalled();

    // Switch snapshot -> resets 3m timer again
    rerender({ intervalMinutes: 3, resetKey: 'snap-2' });
    act(() => {
      vi.advanceTimersByTime(179_999);
    });
    expect(onRefresh).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onRefresh).toHaveBeenCalledTimes(1);
  });
});
