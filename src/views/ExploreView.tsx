import React from 'react';
import { Binoculars, MagnifyingGlass } from '@phosphor-icons/react';
import type { ScoutSnapshot, VendorVault } from '../core/types';
import type { FtcScoutTeamHit } from '../vendors/data/ftcscout';
import { SearchView } from './SearchView';
import { TeamLookupView } from './TeamLookupView';

export type ExploreMode = 'lookup' | 'search';

interface ExploreViewProps {
  mode: ExploreMode;
  onChangeMode: (mode: ExploreMode) => void;
  vault: VendorVault;
  snapshot: ScoutSnapshot | null;
  isOnline: boolean;
  isBatchRunning: boolean;
  onChangeSeason: (season: number) => void;
  onSetOurTeam: (teamNumber: number) => void;
  onSelectEventTarget: (
    season: number,
    eventCode: string,
    runImmediately: boolean,
  ) => void;
  onBatchScoutTeams: (teamNumbers: number[]) => void;
  onOpenTeamDossier: (teamHit: FtcScoutTeamHit) => void;
}

export const ExploreView: React.FC<ExploreViewProps> = ({
  mode,
  onChangeMode,
  vault,
  snapshot,
  isOnline,
  isBatchRunning,
  onChangeSeason,
  onSetOurTeam,
  onSelectEventTarget,
  onBatchScoutTeams,
  onOpenTeamDossier,
}) => {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-[6px] p-1 gap-1">
          <button
            type="button"
            onClick={() => onChangeMode('lookup')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-[4px] inline-flex items-center gap-1.5 transition-colors ${
              mode === 'lookup'
                ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                : 'text-[var(--text-secondary)] border border-transparent hover:text-[var(--text-primary)]'
            }`}
          >
            <Binoculars size={14} weight="bold" />
            Team Career Lookup
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('search')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-[4px] inline-flex items-center gap-1.5 transition-colors ${
              mode === 'search'
                ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                : 'text-[var(--text-secondary)] border border-transparent hover:text-[var(--text-primary)]'
            }`}
          >
            <MagnifyingGlass size={14} weight="bold" />
            Global Teams &amp; Events
          </button>
        </div>

        <span className="text-[11px] font-mono-num text-[var(--text-muted)]">
          Shortcut: Ctrl/⌘K opens Global Search
        </span>
      </div>

      {mode === 'lookup' ? (
        <TeamLookupView
          vault={vault}
          isOnline={isOnline}
          isBatchRunning={isBatchRunning}
          onSetOurTeam={onSetOurTeam}
          onScoutEvent={(season, code) => onSelectEventTarget(season, code, true)}
        />
      ) : (
        <SearchView
          vault={vault}
          snapshot={snapshot}
          isOnline={isOnline}
          isBatchRunning={isBatchRunning}
          onChangeSeason={onChangeSeason}
          onSetOurTeam={onSetOurTeam}
          onSelectEventTarget={onSelectEventTarget}
          onBatchScoutTeams={onBatchScoutTeams}
          onOpenTeamDossier={onOpenTeamDossier}
        />
      )}
    </div>
  );
};
