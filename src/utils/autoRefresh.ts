import React from 'react';
import type {
  AutoRefreshIntervalMinutes,
  ScanScope,
  ScoutSnapshot,
} from '../core/types';

export const AUTO_REFRESH_INTERVAL_OPTIONS = [0, 3, 4, 5] as const;
export const DEFAULT_AUTO_REFRESH_MINUTES: AutoRefreshIntervalMinutes = 4;

export type AutoRefreshPauseReason =
  | 'off'
  | 'no-snapshot'
  | 'offline'
  | 'demo'
  | null;

/**
 * Normalizes an arbitrary value into a supported auto-refresh interval (0, 3, 4, or 5 minutes),
 * falling back to the 4-minute default for missing or invalid values.
 */
export function normalizeAutoRefreshMinutes(
  value: unknown,
): AutoRefreshIntervalMinutes {
  if (value === 0 || value === 3 || value === 4 || value === 5) {
    return value;
  }
  return DEFAULT_AUTO_REFRESH_MINUTES;
}

/**
 * Identifies seeded demo snapshots so auto-refresh pauses rather than polling vendors for `USCA-DEMO`.
 */
export function isDemoSnapshot(snapshot: ScoutSnapshot | null): boolean {
  if (!snapshot) return false;
  return (
    snapshot.eventCode.toUpperCase() === 'USCA-DEMO' ||
    snapshot.runLogs.some((r) => r.id === 'demo-seed')
  );
}

/**
 * Determines whether panel auto-refresh should be paused and why.
 */
export function getAutoRefreshPauseReason(params: {
  snapshot: ScoutSnapshot | null;
  isOnline: boolean;
  autoRefreshMinutes: AutoRefreshIntervalMinutes;
}): AutoRefreshPauseReason {
  if (params.autoRefreshMinutes === 0) return 'off';
  if (!params.snapshot) return 'no-snapshot';
  if (!params.isOnline) return 'offline';
  if (isDemoSnapshot(params.snapshot)) return 'demo';
  return null;
}

/**
 * Derives the live-refresh target parameters directly from the active snapshot's key/metadata.
 */
export function deriveSnapshotRefreshTarget(snapshot: ScoutSnapshot): {
  scope: ScanScope;
  season: number;
  eventCode: string;
  region?: string;
  teamNumbers?: number[];
  ourTeamNumber: number;
} {
  if (snapshot.eventCode === 'GLOBAL-ALL') {
    return {
      scope: 'region',
      season: snapshot.season,
      eventCode: '',
      region: 'All',
      ourTeamNumber: snapshot.ourTeamNumber,
    };
  }
  if (snapshot.eventCode.startsWith('REGION-')) {
    return {
      scope: 'region',
      season: snapshot.season,
      eventCode: '',
      region: snapshot.eventCode.slice('REGION-'.length),
      ourTeamNumber: snapshot.ourTeamNumber,
    };
  }
  if (snapshot.eventCode === 'CUSTOM-BATCH') {
    return {
      scope: 'team-list',
      season: snapshot.season,
      eventCode: '',
      teamNumbers: snapshot.teams.map((t) => t.teamNumber),
      ourTeamNumber: snapshot.ourTeamNumber,
    };
  }
  return {
    scope: 'event',
    season: snapshot.season,
    eventCode: snapshot.eventCode,
    ourTeamNumber: snapshot.ourTeamNumber,
  };
}

/**
 * Formats a remaining duration in milliseconds for the auto-refresh countdown badge.
 */
export function formatCountdown(remainingMs: number): string {
  if (remainingMs <= 0) return 'now';
  const totalSeconds = Math.ceil(remainingMs / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

/**
 * Schedules a periodic refresh on the active tab, deferring hidden-tab ticks until visibility returns
 * and re-arming when a manual or automatic run finishes.
 */
export function useAutoRefresh(params: {
  intervalMinutes: AutoRefreshIntervalMinutes;
  enabled: boolean;
  isRunning: boolean;
  resetKey: string;
  onRefresh: () => void;
}): { nextAutoRefreshAt: number | null } {
  const { intervalMinutes, enabled, isRunning, resetKey, onRefresh } = params;
  const [nextAutoRefreshAt, setNextAutoRefreshAt] = React.useState<number | null>(
    null,
  );
  const onRefreshRef = React.useRef(onRefresh);
  onRefreshRef.current = onRefresh;
  const isRunningRef = React.useRef(isRunning);
  isRunningRef.current = isRunning;
  const nextRefreshAtRef = React.useRef<number | null>(null);

  React.useEffect(() => {
    if (!enabled || intervalMinutes <= 0 || isRunning) {
      nextRefreshAtRef.current = null;
      setNextAutoRefreshAt(null);
      return;
    }

    const intervalMs = intervalMinutes * 60_000;
    const targetAt = Date.now() + intervalMs;
    nextRefreshAtRef.current = targetAt;
    setNextAutoRefreshAt(targetAt);

    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const clearScheduledTimer = () => {
      if (timeoutId !== null) {
        globalThis.clearTimeout(timeoutId);
        timeoutId = null;
      }
    };

    const scheduleTimer = (delayMs: number) => {
      clearScheduledTimer();
      timeoutId = globalThis.setTimeout(() => {
        timeoutId = null;
        if (isRunningRef.current) return;
        if (
          typeof document !== 'undefined' &&
          document.visibilityState !== 'visible'
        ) {
          return;
        }
        onRefreshRef.current();
      }, Math.max(0, delayMs));
    };

    scheduleTimer(intervalMs);

    const onVisibilityChange = () => {
      if (
        typeof document === 'undefined' ||
        document.visibilityState !== 'visible' ||
        isRunningRef.current ||
        nextRefreshAtRef.current === null
      ) {
        return;
      }
      const remaining = nextRefreshAtRef.current - Date.now();
      if (remaining <= 0) {
        clearScheduledTimer();
        onRefreshRef.current();
      } else {
        scheduleTimer(remaining);
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onVisibilityChange);
    }

    return () => {
      clearScheduledTimer();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', onVisibilityChange);
      }
    };
  }, [intervalMinutes, enabled, isRunning, resetKey]);

  return { nextAutoRefreshAt };
}
