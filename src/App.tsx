import React from 'react';
import {
  computeFieldAnalytics,
  computeMatchProjections,
  computePicklist,
  computeUpcomingTeamRelations,
  PICKLIST_PRESETS,
} from './core/analytics';
import {
  applyScoutingStatsMode,
  computeEventMatchAggregates,
  computeTeamRpTracking,
} from './core/matchOpr';
import { dedupeCanonicalMatches } from './core/reconciler';
import type {
  AiBrief,
  AutoRefreshIntervalMinutes,
  CanonicalTeam,
  MatchScoutingObservation,
  PicklistStatus,
  PicklistWeights,
  PitNote,
  QaMessage,
  ScanScope,
  ScoutingStatsMode,
  ScoutSnapshot,
  VendorEventPayload,
  VendorVault,
} from './core/types';
import {
  runBatchScout,
  type BatchProgressEvent,
} from './engine/orchestrator';
import { listSnapshots, saveSnapshot } from './storage/db';
import {
  importSnapshotBundle,
  serializeSnapshotBundle,
} from './storage/bundle';
import { createDemoSnapshot } from './storage/demoData';
import { loadVendorVault, saveVendorVault } from './storage/vault';
import {
  parseTeamNumberList,
  type FtcScoutTeamHit,
} from './vendors/data/ftcscout';
import { checkBackendProxyHealth } from './vendors/http';
import {
  checkPitNotesServerHealth,
  deleteSharedMatchObservation,
  extractNonEmptyPitNotes,
  fetchSharedMatchObservations,
  fetchSharedPitNotes,
  mergeMatchObservationsIntoSnapshot,
  mergePitNotesIntoSnapshot,
  saveSharedMatchObservation,
  saveSharedPitNote,
  syncSharedMatchObservations,
  syncSharedPitNotes,
} from './storage/pitNotesSync';
import { Layout, type WorkspaceTab } from './components/Layout';
import {
  deriveSnapshotRefreshTarget,
  getAutoRefreshPauseReason,
  isDemoSnapshot,
  normalizeAutoRefreshMinutes,
  useAutoRefresh,
} from './utils/autoRefresh';
import { MatchDetailModal } from './components/MatchDetailModal';
import { TeamDetailDrawer } from './components/TeamDetailDrawer';
import { AskDataView } from './views/AskDataView';
import { ExploreView, type ExploreMode } from './views/ExploreView';
import { FieldView } from './views/FieldView';
import { MatchPrepView } from './views/MatchPrepView';
import { PicklistView } from './views/PicklistView';
import { ReportView } from './views/ReportView';
import { SetupView } from './views/SetupView';

export function App() {
  const [vault, setVault] = React.useState<VendorVault>(() => loadVendorVault());
  const [activeTab, setActiveTab] = React.useState<WorkspaceTab>('setup');
  const [exploreMode, setExploreMode] = React.useState<ExploreMode>('lookup');
  const [statsMode, setStatsMode] = React.useState<ScoutingStatsMode>('blended');
  const [snapshot, setSnapshot] = React.useState<ScoutSnapshot | null>(null);
  const [allSnapshots, setAllSnapshots] = React.useState<ScoutSnapshot[]>([]);
  const [selectedTeamNum, setSelectedTeamNum] = React.useState<number | null>(
    null,
  );
  const [selectedMatchKey, setSelectedMatchKey] = React.useState<string | null>(
    null,
  );
  const [externalTeamPreview, setExternalTeamPreview] =
    React.useState<CanonicalTeam | null>(null);
  const [isOnline, setIsOnline] = React.useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  );
  const [backendProxyOnline, setBackendProxyOnline] = React.useState(false);
  const [pitDbOnline, setPitDbOnline] = React.useState(false);
  const [pitDbJournalMode, setPitDbJournalMode] = React.useState('wal');
  const [pitSyncing, setPitSyncing] = React.useState(false);
  const [pitLastSyncedAt, setPitLastSyncedAt] = React.useState<string | null>(
    null,
  );

  const [runningBatchMode, setRunningBatchMode] =
    React.useState<'full' | 'live-refresh' | null>(null);
  const isBatchRunning = runningBatchMode !== null;
  const [batchProgress, setBatchProgress] =
    React.useState<BatchProgressEvent | null>(null);
  const [batchError, setBatchError] = React.useState<string | null>(null);
  const abortRef = React.useRef<AbortController | null>(null);

  const [customPayload, setCustomPayload] =
    React.useState<VendorEventPayload | null>(null);
  const [customLabel, setCustomLabel] = React.useState('');

  const [picklistWeights, setPicklistWeights] = React.useState<PicklistWeights>(
    () => ({ ...PICKLIST_PRESETS.balanced.weights }),
  );

  // Load saved snapshots from IndexedDB on mount
  React.useEffect(() => {
    listSnapshots().then((list) => {
      setAllSnapshots(list);
      if (list.length > 0) {
        setSnapshot(list[0]);
      }
    });
  }, []);

  // Track browser online/offline state + detect server backend proxy & SQLite-WAL pit DB
  React.useEffect(() => {
    const checkServerServices = () => {
      void checkBackendProxyHealth().then(setBackendProxyOnline);
      void checkPitNotesServerHealth().then((h) => {
        setPitDbOnline(h.ok);
        if (h.journalMode) setPitDbJournalMode(h.journalMode);
      });
    };

    checkServerServices();
    const onOn = () => {
      setIsOnline(true);
      checkServerServices();
    };
    const onOff = () => setIsOnline(false);
    window.addEventListener('online', onOn);
    window.addEventListener('offline', onOff);
    return () => {
      window.removeEventListener('online', onOn);
      window.removeEventListener('offline', onOff);
    };
  }, []);

  // Global Cmd/Ctrl+K shortcut to jump to Global Search in Explore
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setExploreMode('search');
        setActiveTab('explore');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleUpdateVault = (next: VendorVault) => {
    setVault(next);
    saveVendorVault(next);
    if (snapshot && next.ourTeamNumber !== snapshot.ourTeamNumber) {
      const updated: ScoutSnapshot = {
        ...snapshot,
        ourTeamNumber: next.ourTeamNumber,
        updatedAt: new Date().toISOString(),
      };
      setSnapshot(updated);
      saveSnapshot(updated);
    }
  };

  const refreshSnapshotList = async (activeSnap: ScoutSnapshot) => {
    const list = await listSnapshots();
    setAllSnapshots(list);
    setSnapshot(activeSnap);
  };

  const handleLoadDemo = async () => {
    const demo = createDemoSnapshot();
    const nextVault: VendorVault = {
      ...vault,
      ourTeamNumber: demo.ourTeamNumber,
      season: demo.season,
      eventCode: demo.eventCode,
    };
    setVault(nextVault);
    saveVendorVault(nextVault);
    await saveSnapshot(demo);
    await refreshSnapshotList(demo);
    setBatchError(null);
    setActiveTab('field');
  };

  const executeBatch = async (
    mode: 'full' | 'live-refresh',
    overrideTarget?: {
      scope?: ScanScope;
      season?: number;
      eventCode?: string;
      region?: string;
      teamNumbers?: number[];
      maxTeams?: number | null;
      ourTeamNumber?: number;
    },
    options?: {
      bypassCache?: boolean;
      isAuto?: boolean;
    },
  ) => {
    if (options?.isAuto && abortRef.current !== null) return;

    const targetScope = overrideTarget?.scope ?? vault.scanScope;
    const targetSeason = overrideTarget?.season ?? vault.season;
    const targetEventCode = (overrideTarget?.eventCode ?? vault.eventCode).trim();
    const targetRegion = overrideTarget?.region ?? vault.targetRegion;
    const targetTeamNumbers =
      overrideTarget?.teamNumbers ?? parseTeamNumberList(vault.customTeamList);
    const targetMaxTeams =
      overrideTarget?.maxTeams !== undefined
        ? overrideTarget.maxTeams
        : vault.scanTeamLimit;
    const targetTeam = overrideTarget?.ourTeamNumber ?? vault.ourTeamNumber;

    if (targetScope === 'event' && !targetEventCode) return;
    if (targetScope === 'team-list' && targetTeamNumbers.length === 0) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setRunningBatchMode(mode);
    setBatchProgress(null);
    setBatchError(null);

    try {
      const normalizedKeyCode =
        targetScope === 'region'
          ? targetRegion === 'All'
            ? 'GLOBAL-ALL'
            : `REGION-${targetRegion.toUpperCase()}`
          : targetScope === 'team-list'
            ? 'CUSTOM-BATCH'
            : targetEventCode.toUpperCase();

      const existing =
        snapshot &&
        snapshot.season === targetSeason &&
        snapshot.eventCode === normalizedKeyCode
          ? snapshot
          : undefined;

      const res = await runBatchScout({
        season: targetSeason,
        eventCode: targetEventCode,
        ourTeamNumber: targetTeam,
        mode,
        scope: targetScope,
        region: targetRegion,
        teamNumbers: targetTeamNumbers,
        maxTeams: targetMaxTeams,
        vault,
        existingSnapshot: existing,
        customPayload,
        bypassCache: options?.bypassCache ?? mode === 'live-refresh',
        signal: controller.signal,
        onProgress: (ev) => {
          if (abortRef.current === controller) setBatchProgress(ev);
        },
      });

      if (abortRef.current !== controller) return;
      await refreshSnapshotList(res.snapshot);
      if (mode === 'live-refresh' && pitDbOnline && isOnline) {
        void syncSnapshotPitNotes(res.snapshot);
      }
      if (mode === 'full') setActiveTab('field');
    } catch (err) {
      if (
        !options?.isAuto &&
        abortRef.current === controller &&
        !(err instanceof DOMException && err.name === 'AbortError')
      ) {
        setBatchError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setRunningBatchMode(null);
      }
    }
  };

  const persistSnapshotUpdate = React.useCallback(async (next: ScoutSnapshot) => {
    setSnapshot(next);
    await saveSnapshot(next);
    setAllSnapshots((prev) => prev.map((s) => (s.id === next.id ? next : s)));
  }, []);

  const syncSnapshotPitNotes = React.useCallback(
    async (targetSnap: ScoutSnapshot) => {
      if (!pitDbOnline || !isOnline) return;
      setPitSyncing(true);
      try {
        const localNotes = extractNonEmptyPitNotes(targetSnap);
        const [{ notes }, { observations }] = await Promise.all([
          syncSharedPitNotes(
            targetSnap.season,
            targetSnap.eventCode,
            localNotes,
          ),
          syncSharedMatchObservations(
            targetSnap.season,
            targetSnap.eventCode,
            targetSnap.matchObservations ?? {},
          ),
        ]);

        let currentSnap = targetSnap;
        let anyChanged = false;

        const mergedNotes = mergePitNotesIntoSnapshot(currentSnap, notes);
        if (mergedNotes.changed) {
          currentSnap = mergedNotes.snapshot;
          anyChanged = true;
        }
        const mergedObs = mergeMatchObservationsIntoSnapshot(
          currentSnap,
          observations,
        );
        if (mergedObs.changed) {
          currentSnap = mergedObs.snapshot;
          anyChanged = true;
        }

        if (anyChanged) {
          await persistSnapshotUpdate(currentSnap);
        }
        setPitLastSyncedAt(new Date().toISOString());
      } catch {
        // Keep local snapshot usable when server sync fails transiently
      } finally {
        setPitSyncing(false);
      }
    },
    [pitDbOnline, isOnline, persistSnapshotUpdate],
  );

  // Sync shared pit notes & match observations whenever snapshot changes or DB reconnects
  const snapshotRef = React.useRef<ScoutSnapshot | null>(null);
  snapshotRef.current = snapshot;

  const autoRefreshMinutes = normalizeAutoRefreshMinutes(
    vault.autoRefreshMinutes,
  );
  const autoRefreshPauseReason = getAutoRefreshPauseReason({
    snapshot,
    isOnline,
    autoRefreshMinutes,
  });

  const handleAutoRefresh = () => {
    const current = snapshotRef.current;
    if (
      !current ||
      abortRef.current !== null ||
      !isOnline ||
      isDemoSnapshot(current)
    ) {
      return;
    }
    const target = deriveSnapshotRefreshTarget(current);
    void executeBatch('live-refresh', target, {
      // Reuse cached team season history & media on periodic event/region polls to preserve quota
      bypassCache: target.scope === 'team-list',
      isAuto: true,
    });
  };

  const { nextAutoRefreshAt } = useAutoRefresh({
    intervalMinutes: autoRefreshMinutes,
    enabled: autoRefreshPauseReason === null,
    isRunning: isBatchRunning,
    resetKey: snapshot?.id ?? 'none',
    onRefresh: handleAutoRefresh,
  });

  React.useEffect(() => {
    if (!snapshot || !pitDbOnline || !isOnline) return;
    void syncSnapshotPitNotes(snapshot);
  }, [snapshot?.id, pitDbOnline, isOnline, syncSnapshotPitNotes]);

  // Poll teammate pit note & match observation updates every 15s while tab is visible
  React.useEffect(() => {
    if (!pitDbOnline || !isOnline || !snapshot?.id) return;
    const interval = setInterval(async () => {
      if (document.visibilityState !== 'visible') return;
      const current = snapshotRef.current;
      if (!current) return;
      try {
        const [sharedNotes, sharedObs] = await Promise.all([
          fetchSharedPitNotes(current.season, current.eventCode),
          fetchSharedMatchObservations(current.season, current.eventCode),
        ]);

        let nextSnap = current;
        let changed = false;
        const m1 = mergePitNotesIntoSnapshot(nextSnap, sharedNotes);
        if (m1.changed) {
          nextSnap = m1.snapshot;
          changed = true;
        }
        const m2 = mergeMatchObservationsIntoSnapshot(nextSnap, sharedObs);
        if (m2.changed) {
          nextSnap = m2.snapshot;
          changed = true;
        }
        if (changed) {
          await persistSnapshotUpdate(nextSnap);
        }
        setPitLastSyncedAt(new Date().toISOString());
      } catch {
        // Ignore transient poll errors
      }
    }, 15_000);
    return () => clearInterval(interval);
  }, [pitDbOnline, isOnline, snapshot?.id, persistSnapshotUpdate]);

  const handleSavePitNotes = (teamNumber: number, pitNotes: PitNote) => {
    if (!snapshot) return;
    const enrichedNote: PitNote = {
      ...pitNotes,
      author: pitNotes.author?.trim() || vault.scoutName?.trim() || '',
    };
    const next: ScoutSnapshot = {
      ...snapshot,
      updatedAt: new Date().toISOString(),
      teams: snapshot.teams.map((t) =>
        t.teamNumber === teamNumber ? { ...t, pitNotes: enrichedNote } : t,
      ),
    };
    void persistSnapshotUpdate(next);

    if (pitDbOnline && isOnline) {
      void saveSharedPitNote(
        snapshot.season,
        snapshot.eventCode,
        teamNumber,
        enrichedNote,
      )
        .then(() => {
          setPitLastSyncedAt(new Date().toISOString());
        })
        .catch(() => {
          // Will sync later via merge/sync endpoint
        });
    }
  };

  const handleSaveMatchObservation = (
    matchKey: string,
    observation: MatchScoutingObservation,
  ) => {
    if (!snapshot) return;
    const enriched: MatchScoutingObservation = {
      ...observation,
      matchKey,
      author: observation.author?.trim() || vault.scoutName?.trim() || '',
    };
    const next: ScoutSnapshot = {
      ...snapshot,
      updatedAt: new Date().toISOString(),
      matchObservations: {
        ...(snapshot.matchObservations ?? {}),
        [matchKey]: enriched,
      },
    };
    void persistSnapshotUpdate(next);

    if (pitDbOnline && isOnline) {
      void saveSharedMatchObservation(
        snapshot.season,
        snapshot.eventCode,
        matchKey,
        enriched,
      )
        .then(() => setPitLastSyncedAt(new Date().toISOString()))
        .catch(() => {});
    }
  };

  const handleDeleteMatchObservation = (matchKey: string) => {
    if (!snapshot) return;
    const copy = { ...(snapshot.matchObservations ?? {}) };
    delete copy[matchKey];
    const next: ScoutSnapshot = {
      ...snapshot,
      updatedAt: new Date().toISOString(),
      matchObservations: copy,
    };
    void persistSnapshotUpdate(next);

    if (pitDbOnline && isOnline) {
      void deleteSharedMatchObservation(
        snapshot.season,
        snapshot.eventCode,
        matchKey,
      )
        .then(() => setPitLastSyncedAt(new Date().toISOString()))
        .catch(() => {});
    }
  };

  const handleUpdatePicklistStatus = (
    teamNumber: number,
    picklistStatus: PicklistStatus,
    manualBoostDelta = 0,
  ) => {
    if (!snapshot) return;
    const next: ScoutSnapshot = {
      ...snapshot,
      updatedAt: new Date().toISOString(),
      teams: snapshot.teams.map((t) =>
        t.teamNumber === teamNumber
          ? {
              ...t,
              picklistStatus,
              picklistManualBoost: t.picklistManualBoost + manualBoostDelta,
            }
          : t,
      ),
    };
    void persistSnapshotUpdate(next);
  };

  const handleSaveAiBrief = (brief: AiBrief) => {
    if (!snapshot) return;
    const next: ScoutSnapshot = {
      ...snapshot,
      updatedAt: new Date().toISOString(),
      aiBriefs: {
        ...snapshot.aiBriefs,
        [brief.id]: brief,
      },
    };
    void persistSnapshotUpdate(next);
  };

  const handleSaveQaHistory = (qaHistory: QaMessage[]) => {
    if (!snapshot) return;
    const next: ScoutSnapshot = {
      ...snapshot,
      updatedAt: new Date().toISOString(),
      qaHistory,
    };
    void persistSnapshotUpdate(next);
  };

  const handleExportBundle = () => {
    if (!snapshot) return;
    const json = serializeSnapshotBundle(snapshot);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${snapshot.season}-${snapshot.eventCode}.ftcscout.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportBundle = async (file: File) => {
    try {
      const text = await file.text();
      const imported = importSnapshotBundle(text);
      await saveSnapshot(imported);
      const nextVault = {
        ...vault,
        season: imported.season,
        eventCode: imported.eventCode,
        ourTeamNumber: imported.ourTeamNumber || vault.ourTeamNumber,
      };
      setVault(nextVault);
      saveVendorVault(nextVault);
      await refreshSnapshotList(imported);
      setActiveTab('field');
    } catch (err) {
      setBatchError(err instanceof Error ? err.message : String(err));
    }
  };

  const dedupedMatches = React.useMemo(
    () => (snapshot ? dedupeCanonicalMatches(snapshot.matches) : []),
    [snapshot],
  );

  const matchAggregation = React.useMemo(
    () => (snapshot ? computeEventMatchAggregates(dedupedMatches) : null),
    [snapshot, dedupedMatches],
  );

  const upcomingRelations = React.useMemo(
    () =>
      snapshot
        ? computeUpcomingTeamRelations(dedupedMatches, snapshot.ourTeamNumber)
        : { opponents: {}, partners: {} },
    [snapshot, dedupedMatches],
  );

  const effectiveSnapshot = React.useMemo(() => {
    if (!snapshot || !matchAggregation) return null;
    const rpByTeam = computeTeamRpTracking(
      dedupedMatches,
      snapshot.matchObservations,
      snapshot.teams,
    );
    const teamsWithAggs = snapshot.teams.map((t) => ({
      ...t,
      matchAggregates: t.matchAggregates ?? matchAggregation.byTeam[t.teamNumber],
      rpSummary: rpByTeam[t.teamNumber],
    }));
    const effectiveTeams = applyScoutingStatsMode(teamsWithAggs, statsMode);
    return {
      ...snapshot,
      teams: effectiveTeams,
      matches: dedupedMatches,
    };
  }, [snapshot, matchAggregation, statsMode, dedupedMatches]);

  const benchmarks = React.useMemo(
    () =>
      effectiveSnapshot
        ? computeFieldAnalytics(
            effectiveSnapshot.teams,
            effectiveSnapshot.ourTeamNumber,
          )
        : null,
    [effectiveSnapshot],
  );

  const projections = React.useMemo(
    () =>
      effectiveSnapshot
        ? computeMatchProjections(
            effectiveSnapshot.matches,
            effectiveSnapshot.teams,
            effectiveSnapshot.ourTeamNumber,
          )
        : [],
    [effectiveSnapshot],
  );

  const picklistEntries = React.useMemo(
    () =>
      effectiveSnapshot && benchmarks
        ? computePicklist(
            effectiveSnapshot.teams,
            effectiveSnapshot.ourTeamNumber,
            picklistWeights,
            benchmarks,
          )
        : [],
    [effectiveSnapshot, benchmarks, picklistWeights],
  );

  const snapshotSelectedTeam =
    effectiveSnapshot && selectedTeamNum !== null
      ? effectiveSnapshot.teams.find((t) => t.teamNumber === selectedTeamNum) ?? null
      : null;

  const selectedTeam = snapshotSelectedTeam ?? externalTeamPreview;
  const selectedMatch =
    effectiveSnapshot && selectedMatchKey
      ? effectiveSnapshot.matches.find((m) => m.matchKey === selectedMatchKey) ??
        null
      : null;

  const openTeamFromSearch = (hit: FtcScoutTeamHit) => {
    const inSnap = snapshot?.teams.find((t) => t.teamNumber === hit.number);
    if (inSnap) {
      setExternalTeamPreview(null);
      setSelectedTeamNum(inSnap.teamNumber);
      return;
    }
    setSelectedTeamNum(null);
    setExternalTeamPreview({
      teamNumber: hit.number,
      name: hit.name,
      location: [hit.city, hit.state, hit.country].filter(Boolean).join(', '),
      rookieYear: hit.rookieYear ?? null,
      stats: {
        totalOpr: hit.quickStats?.tot ?? null,
        autoOpr: hit.quickStats?.auto ?? null,
        teleopOpr: hit.quickStats?.dc ?? null,
        endgameOpr: hit.quickStats?.eg ?? null,
        npOpr: null,
        avgScore: null,
        stdDev: null,
        winRate: null,
        avgPenaltiesCommitted: null,
        matchesPlayed: 0,
        eventRank: hit.quickStats?.totRank ?? null,
        wins: 0,
        losses: 0,
        ties: 0,
      },
      priorEvents: hit.events.map((ev) => ({
        eventCode: ev.code,
        eventName: ev.name,
        date: ev.start,
        source: 'ftcscout' as const,
      })),
      media: [],
      pitNotes: {
        text: '',
        drivetrain: 'unknown',
        autoCapable: false,
        endgameCapable: false,
        tags: [],
        updatedAt: '',
      },
      picklistStatus: 'available',
      picklistManualBoost: 0,
      provenance: {},
      conflicts: [],
    });
  };

  const ourTeam = effectiveSnapshot?.teams.find(
    (t) => t.teamNumber === effectiveSnapshot.ourTeamNumber,
  );

  const requireSnapshotFallback = (
    <div className="surface-card-strong p-8 text-center space-y-3 max-w-xl mx-auto mt-8">
      <h2 className="font-display font-extrabold text-2xl">
        No competition loaded yet
      </h2>
      <p className="text-xs text-[var(--text-secondary)]">
        Run a Batch Scout from Setup & Vault, import a `.ftcscout.json` offline bundle, or load the 24-team Demo Tournament to inspect all workflows immediately.
      </p>
      <div className="flex justify-center gap-2 pt-1">
        <button
          type="button"
          onClick={() => setActiveTab('setup')}
          className="btn-ghost h-8 px-3 text-xs"
        >
          Go to Setup
        </button>
        <button
          type="button"
          onClick={handleLoadDemo}
          className="btn-primary h-8 px-3.5 text-xs"
        >
          Load Demo Tournament
        </button>
      </div>
    </div>
  );

  const targetLabel =
    vault.scanScope === 'region'
      ? vault.targetRegion === 'All'
        ? 'All Regions'
        : `Region: ${vault.targetRegion}`
      : vault.scanScope === 'team-list'
        ? `List (${parseTeamNumberList(vault.customTeamList).length})`
        : vault.eventCode;

  const canRunBatch =
    vault.scanScope === 'region' ||
    (vault.scanScope === 'event' && Boolean(vault.eventCode.trim())) ||
    (vault.scanScope === 'team-list' &&
      parseTeamNumberList(vault.customTeamList).length > 0);

  return (
    <Layout
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      ourTeamNumber={vault.ourTeamNumber}
      season={vault.season}
      targetLabel={targetLabel}
      canRunBatch={canRunBatch}
      isOnline={isOnline}
      isBatchRunning={isBatchRunning}
      refreshPhase={
        runningBatchMode === 'live-refresh' ? batchProgress?.phase ?? 'discovery' : null
      }
      snapshot={snapshot}
      allSnapshots={allSnapshots}
      onSelectSnapshot={(id) => {
        const found = allSnapshots.find((s) => s.id === id);
        if (found) {
          setSnapshot(found);
          setSelectedMatchKey(null);
          handleUpdateVault({
            ...vault,
            season: found.season,
            eventCode: found.eventCode,
            ourTeamNumber: found.ourTeamNumber || vault.ourTeamNumber,
          });
        }
      }}
      onRunBatch={() => executeBatch('full')}
      onLiveRefresh={() => executeBatch('live-refresh')}
      autoRefreshMinutes={autoRefreshMinutes}
      autoRefreshPauseReason={autoRefreshPauseReason}
      nextAutoRefreshAt={nextAutoRefreshAt}
      onChangeAutoRefreshMinutes={(minutes: AutoRefreshIntervalMinutes) =>
        handleUpdateVault({ ...vault, autoRefreshMinutes: minutes })
      }
      onExportBundle={handleExportBundle}
      onImportBundle={handleImportBundle}
    >
      {activeTab === 'setup' && (
        <SetupView
          vault={vault}
          onUpdateVault={handleUpdateVault}
          onRunBatch={() => executeBatch('full')}
          onCancelBatch={() => abortRef.current?.abort()}
          onLoadDemo={handleLoadDemo}
          onOpenSearch={() => {
            setExploreMode('search');
            setActiveTab('explore');
          }}
          backendProxyOnline={backendProxyOnline}
          isBatchRunning={isBatchRunning}
          batchProgress={batchProgress}
          batchError={batchError}
          customPayload={customPayload}
          onSetCustomPayload={(p, lbl) => {
            setCustomPayload(p);
            setCustomLabel(lbl);
          }}
          customLabel={customLabel}
        />
      )}

      {activeTab === 'explore' && (
        <ExploreView
          mode={exploreMode}
          onChangeMode={setExploreMode}
          vault={vault}
          snapshot={effectiveSnapshot}
          isOnline={isOnline}
          isBatchRunning={isBatchRunning}
          onChangeSeason={(season) => handleUpdateVault({ ...vault, season })}
          onSetOurTeam={(ourTeamNumber) =>
            handleUpdateVault({ ...vault, ourTeamNumber })
          }
          onSelectEventTarget={(season, eventCode, runImmediately) => {
            const nextVault: VendorVault = {
              ...vault,
              scanScope: 'event',
              season,
              eventCode: eventCode.toUpperCase(),
            };
            handleUpdateVault(nextVault);
            setActiveTab('setup');
            if (runImmediately) {
              void executeBatch('full', { scope: 'event', season, eventCode });
            }
          }}
          onBatchScoutTeams={(teamNumbers) => {
            const nextVault: VendorVault = {
              ...vault,
              scanScope: 'team-list',
              customTeamList: teamNumbers.join(', '),
            };
            handleUpdateVault(nextVault);
            setActiveTab('setup');
            void executeBatch('full', { scope: 'team-list', teamNumbers });
          }}
          onOpenTeamDossier={openTeamFromSearch}
        />
      )}

      {activeTab === 'field' &&
        (effectiveSnapshot && benchmarks && matchAggregation ? (
          <FieldView
            snapshot={effectiveSnapshot}
            benchmarks={benchmarks}
            statsMode={statsMode}
            onChangeStatsMode={setStatsMode}
            playedMatchCount={matchAggregation.summary.playedMatches}
            pitDbOnline={pitDbOnline}
            pitDbJournalMode={pitDbJournalMode}
            pitSyncing={pitSyncing}
            pitLastSyncedAt={pitLastSyncedAt}
            scoutName={vault.scoutName ?? ''}
            onChangeScoutName={(scoutName) =>
              handleUpdateVault({ ...vault, scoutName })
            }
            onSyncPitNotes={() => {
              if (snapshot) void syncSnapshotPitNotes(snapshot);
            }}
            upcomingRelations={upcomingRelations}
            onSelectTeam={setSelectedTeamNum}
            onSavePitNotes={handleSavePitNotes}
          />
        ) : (
          requireSnapshotFallback
        ))}

      {activeTab === 'matches' &&
        (effectiveSnapshot && matchAggregation ? (
          <MatchPrepView
            snapshot={effectiveSnapshot}
            projections={projections}
            matchSummary={matchAggregation.summary}
            upcomingRelations={upcomingRelations}
            statsMode={statsMode}
            onChangeStatsMode={setStatsMode}
            pitDbOnline={pitDbOnline}
            scoutName={vault.scoutName ?? ''}
            onChangeScoutName={(scoutName) =>
              handleUpdateVault({ ...vault, scoutName })
            }
            vault={vault}
            onSelectTeam={setSelectedTeamNum}
            onSelectMatch={setSelectedMatchKey}
            onSaveAiBrief={handleSaveAiBrief}
            onSaveMatchObservation={handleSaveMatchObservation}
            onDeleteMatchObservation={handleDeleteMatchObservation}
          />
        ) : (
          requireSnapshotFallback
        ))}

      {activeTab === 'picklist' &&
        (effectiveSnapshot ? (
          <PicklistView
            snapshot={effectiveSnapshot}
            entries={picklistEntries}
            weights={picklistWeights}
            onChangeWeights={setPicklistWeights}
            onUpdateTeamStatus={handleUpdatePicklistStatus}
            onSelectTeam={setSelectedTeamNum}
            upcomingRelations={upcomingRelations}
            vault={vault}
            onSaveAiBrief={handleSaveAiBrief}
          />
        ) : (
          requireSnapshotFallback
        ))}

      {activeTab === 'report' &&
        (effectiveSnapshot && benchmarks && matchAggregation ? (
          <ReportView
            snapshot={effectiveSnapshot}
            benchmarks={benchmarks}
            projections={projections}
            picklist={picklistEntries}
            matchSummary={matchAggregation.summary}
            statsMode={statsMode}
            onChangeStatsMode={setStatsMode}
            upcomingRelations={upcomingRelations}
            vault={vault}
            onSelectTeam={setSelectedTeamNum}
            onSelectMatch={setSelectedMatchKey}
            onSaveAiBrief={handleSaveAiBrief}
          />
        ) : (
          requireSnapshotFallback
        ))}

      {activeTab === 'ask' &&
        (effectiveSnapshot && benchmarks ? (
          <AskDataView
            snapshot={effectiveSnapshot}
            benchmarks={benchmarks}
            projections={projections}
            picklist={picklistEntries}
            vault={vault}
            onSelectTeam={(num) => {
              setExternalTeamPreview(null);
              setSelectedTeamNum(num);
            }}
            onSelectMatch={setSelectedMatchKey}
            onSaveQaHistory={handleSaveQaHistory}
            onOpenSetup={() => setActiveTab('setup')}
          />
        ) : (
          requireSnapshotFallback
        ))}

      <TeamDetailDrawer
        team={selectedTeam}
        ourTeam={ourTeam}
        matches={effectiveSnapshot?.matches}
        matchObservations={effectiveSnapshot?.matchObservations}
        season={effectiveSnapshot?.season ?? vault.season}
        eventCode={effectiveSnapshot?.eventCode}
        pitDbOnline={pitDbOnline}
        scoutName={vault.scoutName ?? ''}
        onChangeScoutName={(scoutName) =>
          handleUpdateVault({ ...vault, scoutName })
        }
        vault={vault}
        isOnline={isOnline}
        canEditPitNotes={Boolean(snapshotSelectedTeam)}
        onClose={() => {
          setSelectedTeamNum(null);
          setExternalTeamPreview(null);
        }}
        onSelectMatch={setSelectedMatchKey}
        onSavePitNotes={handleSavePitNotes}
      />

      <MatchDetailModal
        match={selectedMatch}
        observation={
          selectedMatch
            ? effectiveSnapshot?.matchObservations?.[selectedMatch.matchKey]
            : undefined
        }
        teams={effectiveSnapshot?.teams}
        onSelectTeam={(num) => {
          setSelectedMatchKey(null);
          setExternalTeamPreview(null);
          setSelectedTeamNum(num);
        }}
        onClose={() => setSelectedMatchKey(null)}
      />
    </Layout>
  );
}

export default App;
