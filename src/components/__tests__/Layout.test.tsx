import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AutoRefreshIntervalMinutes, ScoutSnapshot } from '../../core/types';
import type { BatchProgressEvent } from '../../engine/orchestrator';
import type { AutoRefreshPauseReason } from '../../utils/autoRefresh';
import { Layout } from '../Layout';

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

function renderLayout(
  overrides: {
    snapshot?: ScoutSnapshot | null;
    isOnline?: boolean;
    isBatchRunning?: boolean;
    refreshPhase?: BatchProgressEvent['phase'] | null;
    autoRefreshMinutes?: AutoRefreshIntervalMinutes;
    autoRefreshPauseReason?: AutoRefreshPauseReason;
    nextAutoRefreshAt?: number | null;
    onLiveRefresh?: () => void;
    onChangeAutoRefreshMinutes?: (minutes: AutoRefreshIntervalMinutes) => void;
  } = {},
) {
  const snapshot =
    overrides.snapshot !== undefined ? overrides.snapshot : makeSnapshot();
  const onLiveRefresh = overrides.onLiveRefresh ?? vi.fn();
  const onChangeAutoRefreshMinutes =
    overrides.onChangeAutoRefreshMinutes ?? vi.fn();

  render(
    <Layout
      activeTab="field"
      onSelectTab={vi.fn()}
      ourTeamNumber={18422}
      season={2025}
      targetLabel="USCA-QUAL"
      canRunBatch={true}
      isOnline={overrides.isOnline ?? true}
      isBatchRunning={overrides.isBatchRunning ?? false}
      refreshPhase={overrides.refreshPhase ?? null}
      snapshot={snapshot}
      allSnapshots={snapshot ? [snapshot] : []}
      onSelectSnapshot={vi.fn()}
      onRunBatch={vi.fn()}
      onLiveRefresh={onLiveRefresh}
      autoRefreshMinutes={overrides.autoRefreshMinutes ?? 4}
      autoRefreshPauseReason={
        overrides.autoRefreshPauseReason !== undefined
          ? overrides.autoRefreshPauseReason
          : null
      }
      nextAutoRefreshAt={
        overrides.nextAutoRefreshAt !== undefined
          ? overrides.nextAutoRefreshAt
          : Date.now() + 240_000
      }
      onChangeAutoRefreshMinutes={onChangeAutoRefreshMinutes}
      onExportBundle={vi.fn()}
      onImportBundle={vi.fn()}
    >
      <div>Body</div>
    </Layout>,
  );

  return { onLiveRefresh, onChangeAutoRefreshMinutes };
}

describe('Layout auto-refresh panel control', () => {
  afterEach(() => {
    cleanup();
  });

  it('triggers manual live refresh and renders the 3-step progress state when refreshing', () => {
    const onLiveRefresh = vi.fn();
    renderLayout({ onLiveRefresh });

    const refreshBtn = screen.getByRole('button', {
      name: /Force refresh live data/i,
    });
    fireEvent.click(refreshBtn);
    expect(onLiveRefresh).toHaveBeenCalledTimes(1);

    cleanup();
    renderLayout({
      isBatchRunning: true,
      refreshPhase: 'history',
    });

    const busyBtn = screen.getByRole('button', {
      name: /Force refresh live data/i,
    });
    expect(busyBtn.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByText('Team data')).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe(
      'Loading team history and media',
    );
  });

  it('shows interval pill, opens popover, displays countdown, and updates interval selection', () => {
    const onChangeAutoRefreshMinutes = vi.fn();
    renderLayout({
      autoRefreshMinutes: 4,
      nextAutoRefreshAt: Date.now() + 185_000,
      onChangeAutoRefreshMinutes,
    });

    const trigger = screen.getByRole('button', {
      name: /Auto-refresh settings \(4m\)/i,
    });
    expect(trigger.textContent).toContain('4m');

    fireEvent.click(trigger);

    expect(screen.getByText('Auto-Refresh')).toBeTruthy();
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.getByText(/Next refresh in 3m 0[45]s/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: '3m' }));
    expect(onChangeAutoRefreshMinutes).toHaveBeenCalledWith(3);

    fireEvent.click(screen.getByRole('button', { name: '5m' }));
    expect(onChangeAutoRefreshMinutes).toHaveBeenCalledWith(5);

    fireEvent.click(screen.getByRole('button', { name: 'Off' }));
    expect(onChangeAutoRefreshMinutes).toHaveBeenCalledWith(0);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByText('Auto-Refresh')).toBeNull();
  });

  it('displays Off trigger and paused states for Demo and Offline', () => {
    renderLayout({
      autoRefreshMinutes: 0,
      autoRefreshPauseReason: 'off',
      nextAutoRefreshAt: null,
    });
    const offTrigger = screen.getByRole('button', {
      name: /Auto-refresh settings \(Off\)/i,
    });
    expect(offTrigger.textContent).toContain('Off');

    cleanup();
    renderLayout({
      autoRefreshMinutes: 4,
      autoRefreshPauseReason: 'demo',
      nextAutoRefreshAt: null,
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Auto-refresh settings \(4m\)/i }),
    );
    expect(screen.getByText('Paused (Demo)')).toBeTruthy();
    expect(screen.getByText('Paused on Demo Tournament')).toBeTruthy();

    cleanup();
    renderLayout({
      isOnline: false,
      autoRefreshMinutes: 4,
      autoRefreshPauseReason: 'offline',
      nextAutoRefreshAt: null,
    });
    fireEvent.click(
      screen.getByRole('button', { name: /Auto-refresh settings \(4m\)/i }),
    );
    expect(screen.getByText('Paused (Offline)')).toBeTruthy();
    expect(screen.getByText('Paused while offline')).toBeTruthy();
  });
});
