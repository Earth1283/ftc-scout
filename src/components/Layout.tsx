import React from 'react';
import {
  ArrowsClockwise,
  CaretDown,
  ChartBar,
  ChatCircleText,
  Compass,
  Crosshair,
  Database,
  DownloadSimple,
  FileText,
  ListNumbers,
  Play,
  SlidersHorizontal,
  UploadSimple,
  WifiHigh,
  WifiSlash,
} from '@phosphor-icons/react';
import type { ScoutSnapshot } from '../core/types';
import type { BatchProgressEvent } from '../engine/orchestrator';

export type WorkspaceTab =
  | 'setup'
  | 'explore'
  | 'field'
  | 'matches'
  | 'picklist'
  | 'report'
  | 'ask';

interface LayoutProps {
  activeTab: WorkspaceTab;
  onSelectTab: (tab: WorkspaceTab) => void;
  ourTeamNumber: number;
  season: number;
  targetLabel: string;
  canRunBatch: boolean;
  isOnline: boolean;
  isBatchRunning: boolean;
  refreshPhase: BatchProgressEvent['phase'] | null;
  snapshot: ScoutSnapshot | null;
  allSnapshots: ScoutSnapshot[];
  onSelectSnapshot: (id: string) => void;
  onRunBatch: () => void;
  onLiveRefresh: () => void;
  onExportBundle: () => void;
  onImportBundle: (file: File) => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: WorkspaceTab;
  label: string;
  icon: React.ComponentType<{
    size?: number;
    weight?: 'regular' | 'bold' | 'fill';
    className?: string;
  }>;
}> = [
  { id: 'setup', label: 'Setup', icon: SlidersHorizontal },
  { id: 'explore', label: 'Explore', icon: Compass },
  { id: 'field', label: 'Field', icon: ChartBar },
  { id: 'matches', label: 'Matches', icon: Crosshair },
  { id: 'picklist', label: 'Picklist', icon: ListNumbers },
  { id: 'report', label: 'Report', icon: FileText },
  { id: 'ask', label: 'Ask', icon: ChatCircleText },
];

const UPDATE_STAGE = {
  step: 3,
  label: 'Updating',
  message: 'Updating the competition snapshot',
};
const REFRESH_STAGES = {
  discovery: { step: 1, label: 'Fetching', message: 'Fetching live vendor data' },
  history: { step: 2, label: 'Team data', message: 'Loading team history and media' },
  reconcile: UPDATE_STAGE,
  done: UPDATE_STAGE,
};

export const Layout: React.FC<LayoutProps> = ({
  activeTab,
  onSelectTab,
  ourTeamNumber,
  season,
  targetLabel,
  canRunBatch,
  isOnline,
  isBatchRunning,
  refreshPhase,
  snapshot,
  allSnapshots,
  onSelectSnapshot,
  onRunBatch,
  onLiveRefresh,
  onExportBundle,
  onImportBundle,
  children,
}) => {
  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const popoverRef = React.useRef<HTMLDivElement>(null);
  const [dataMenuOpen, setDataMenuOpen] = React.useState(false);
  const refreshStage = refreshPhase && REFRESH_STAGES[refreshPhase];

  React.useEffect(() => {
    if (!dataMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(e.target as Node)
      ) {
        setDataMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [dataMenuOpen]);

  return (
    <div className="min-h-[100dvh] flex flex-col ambient-backdrop text-[var(--text-primary)] relative">
      <div className="noise-overlay no-print" aria-hidden="true" />

      {/* Sticky 64px Single-Line Top Command Navigation */}
      <header className="no-print sticky top-0 z-30 h-16 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/90 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto px-4 lg:px-6 h-full flex items-center justify-between gap-3">
          {/* Left: Brand + Inline Workspace Tabs */}
          <div className="flex items-center gap-5 min-w-0">
            <button
              type="button"
              onClick={() => onSelectTab('setup')}
              className="flex items-center gap-2.5 shrink-0 text-left"
            >
              <div className="w-8 h-8 rounded-[6px] bg-[var(--bg-subtle)] border border-[var(--accent-orange-border)] flex items-center justify-center font-mono-num font-bold text-xs text-[var(--accent-orange)]">
                F//S
              </div>
              <div className="leading-none">
                <div className="font-display font-extrabold text-base tracking-tight">
                  FTC//SCOUT
                </div>
                <div className="text-[10px] font-mono-num text-[var(--text-muted)] mt-0.5">
                  #{ourTeamNumber || '---'} · {season}
                </div>
              </div>
            </button>

            <nav
              aria-label="Primary workspaces"
              className="hidden lg:flex items-center gap-1"
            >
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onSelectTab(item.id)}
                    className={`relative h-9 px-3 rounded-[6px] text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] border border-transparent'
                    }`}
                  >
                    <Icon
                      size={15}
                      weight={active ? 'fill' : 'regular'}
                      className={active ? 'text-[var(--accent-orange)]' : ''}
                    />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right: Target Pill, Data Menu, Refresh, Batch Scout */}
          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden md:inline-flex items-center px-2.5 h-8 text-xs font-mono-num font-semibold rounded-[6px] bg-[var(--accent-orange-soft)] text-[var(--accent-orange)] border border-[var(--accent-orange-border)] truncate max-w-[165px]">
              {targetLabel || 'No target'}
            </span>

            {/* Snapshots / Offline Bundle Popover */}
            <div className="relative" ref={popoverRef}>
              <button
                type="button"
                onClick={() => setDataMenuOpen((o) => !o)}
                className="btn-ghost h-8 px-2.5 text-xs inline-flex items-center gap-1.5"
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    isOnline ? 'bg-[var(--ok-ink)]' : 'bg-[var(--warn-ink)]'
                  }`}
                />
                <Database size={14} weight="bold" />
                <span className="hidden sm:inline">Data</span>
                <CaretDown size={11} />
              </button>

              {dataMenuOpen && (
                <div className="absolute right-0 top-full mt-2 w-72 surface-card-strong p-3 z-40 space-y-3">
                  <div className="flex items-center justify-between text-xs pb-2 border-b border-[var(--border-hairline)]">
                    <span className="font-semibold">Offline Vault & Bundles</span>
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-mono-num ${
                        isOnline ? 'text-[var(--ok-ink)]' : 'text-[var(--warn-ink)]'
                      }`}
                    >
                      {isOnline ? <WifiHigh size={13} /> : <WifiSlash size={13} />}
                      {isOnline ? 'Online' : 'Offline'}
                    </span>
                  </div>

                  {allSnapshots.length > 0 && (
                    <label className="block text-xs space-y-1">
                      <span className="text-[var(--text-muted)] block">
                        Cached Snapshots ({allSnapshots.length})
                      </span>
                      <select
                        aria-label="Cached competition snapshots"
                        value={snapshot?.id ?? ''}
                        onChange={(e) => {
                          onSelectSnapshot(e.target.value);
                          setDataMenuOpen(false);
                        }}
                        className="input-field w-full h-8 px-2 text-xs font-mono-num"
                      >
                        {allSnapshots.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.season} · {s.eventCode} ({s.teams.length}t)
                          </option>
                        ))}
                      </select>
                    </label>
                  )}

                  {snapshot && (
                    <div className="text-[11px] font-mono-num text-[var(--text-muted)] space-y-0.5">
                      <div className="text-[var(--text-secondary)] truncate font-sans font-medium">
                        {snapshot.eventMeta.name}
                      </div>
                      <div>
                        {snapshot.teams.length} teams · {snapshot.matches.length} matches
                      </div>
                      <div>
                        Updated{' '}
                        {new Date(snapshot.updatedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={!snapshot}
                      onClick={() => {
                        onExportBundle();
                        setDataMenuOpen(false);
                      }}
                      className="btn-ghost h-8 px-2.5 text-xs inline-flex items-center justify-center gap-1.5"
                    >
                      <DownloadSimple size={14} weight="bold" />
                      <span>Export</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        fileInputRef.current?.click();
                        setDataMenuOpen(false);
                      }}
                      className="btn-ghost h-8 px-2.5 text-xs inline-flex items-center justify-center gap-1.5"
                    >
                      <UploadSimple size={14} weight="bold" />
                      <span>Import</span>
                    </button>
                  </div>
                </div>
              )}
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.ftcscout.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportBundle(file);
                  e.currentTarget.value = '';
                }}
              />
            </div>

            <button
              type="button"
              onClick={onLiveRefresh}
              disabled={isBatchRunning || !snapshot || !isOnline}
              aria-label="Force refresh live data from vendors (bypasses cache)"
              aria-busy={Boolean(refreshStage)}
              className="btn-ghost relative h-8 px-2.5 text-xs inline-flex items-center gap-1.5 aria-busy:opacity-100!"
            >
              <ArrowsClockwise
                size={14}
                weight="bold"
                className={refreshStage ? 'motion-safe:animate-spin' : ''}
              />
              <span className="hidden xl:inline-block min-w-14">
                {refreshStage?.label ?? 'Refresh'}
              </span>
              {refreshStage && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-1.5 bottom-0.5 grid grid-cols-3 gap-0.5"
                >
                  {[1, 2, 3].map((step) => (
                    <span
                      key={step}
                      className={`h-0.5 rounded-full ${
                        step <= refreshStage.step
                          ? 'bg-[var(--accent-orange)]'
                          : 'bg-[var(--border-strong)]'
                      }`}
                    />
                  ))}
                </span>
              )}
            </button>
            <span role="status" className="sr-only">
              {refreshStage?.message}
            </span>

            <button
              type="button"
              onClick={onRunBatch}
              disabled={isBatchRunning || !canRunBatch}
              className="btn-primary h-8 px-3.5 text-xs inline-flex items-center gap-1.5"
            >
              <Play size={13} weight="fill" />
              <span>{isBatchRunning ? 'Scouting...' : 'Batch Scout'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile / Tablet Navigation Bar */}
      <nav
        aria-label="Mobile workspaces"
        className="no-print lg:hidden border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 flex items-center gap-1.5 overflow-x-auto"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className={`h-8 px-3 rounded-[6px] text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-colors ${
                active
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              <Icon
                size={14}
                weight={active ? 'fill' : 'regular'}
                className={active ? 'text-[var(--accent-orange)]' : ''}
              />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Content Container */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 lg:px-6 py-6">
        {children}
      </main>
    </div>
  );
};
