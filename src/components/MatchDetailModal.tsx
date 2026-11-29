import React from 'react';
import { Trophy, Warning, X } from '@phosphor-icons/react';
import type {
  CanonicalMatch,
  CanonicalTeam,
  MatchScoutingObservation,
} from '../core/types';
import { formatVendorLabel } from '../utils/formatters';
import { MatchDetailBreakdown } from './MatchDetailBreakdown';

interface MatchDetailModalProps {
  match: CanonicalMatch | null;
  observation?: MatchScoutingObservation;
  teams?: CanonicalTeam[];
  onSelectTeam?: (teamNumber: number) => void;
  onClose: () => void;
}

export const MatchDetailModal: React.FC<MatchDetailModalProps> = ({
  match,
  observation,
  teams = [],
  onSelectTeam,
  onClose,
}) => {
  React.useEffect(() => {
    if (!match) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [match, onClose]);

  const teamMap = React.useMemo(
    () => new Map(teams.map((t) => [t.teamNumber, t])),
    [teams],
  );

  if (!match) return null;

  const s = match.scores;
  const redWon = Boolean(match.played && s && s.redTotal > s.blueTotal);
  const blueWon = Boolean(match.played && s && s.blueTotal > s.redTotal);

  const handleTeamClick = (teamNum: number) => {
    if (!onSelectTeam) return;
    onClose();
    onSelectTeam(teamNum);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Detailed match score breakdown for ${match.label}`}
      className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="surface-card-strong w-full max-w-3xl max-h-[88dvh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-display font-extrabold text-xl font-mono-num">
              {match.label}
            </span>
            <span
              className={`px-2 py-0.5 text-[10px] font-mono-num rounded-[4px] border ${
                match.played
                  ? 'bg-[var(--ok-fill)] text-[var(--ok-ink)] border-[var(--ok-border)]'
                  : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              {match.played ? 'Played' : 'Upcoming'}
            </span>
            {match.scheduledTime && (
              <span className="text-xs font-mono-num text-[var(--text-muted)]">
                {new Date(match.scheduledTime).toLocaleString([], {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            )}
            {match.sources.map((src) => (
              <span
                key={src}
                className="px-1.5 py-0.5 text-[10px] font-mono-num bg-[var(--bg-surface)]/70 text-[var(--text-muted)] border border-transparent rounded-[4px]"
              >
                {formatVendorLabel(src)}
              </span>
            ))}
            {match.conflicts.length > 0 && (
              <span
                aria-label={match.conflicts.map((c) => c.message).join(' ')}
                className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono-num bg-[var(--warn-fill)] text-[var(--warn-ink)] border border-[var(--warn-border)] rounded-[4px]"
              >
                <Warning size={11} weight="bold" />
                Score Conflict
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close match details"
            className="btn-ghost h-8 w-8 inline-flex items-center justify-center"
          >
            <X size={15} weight="bold" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Alliance Scoreboard */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div
              className={`p-3.5 rounded-[6px] border space-y-2 ${
                redWon
                  ? 'bg-[var(--red-vibrant-fill)] border-[var(--red-vibrant-border)]'
                  : 'bg-[var(--red-fill)] border-[var(--red-border)]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-sans font-semibold text-[var(--red-ink)] inline-flex items-center gap-1.5">
                  Red Alliance
                  {redWon && <Trophy size={13} weight="fill" />}
                </span>
                <span
                  className={`font-display font-mono-num text-[var(--red-ink)] ${
                    match.played && s
                      ? redWon
                        ? 'text-3xl font-extrabold'
                        : 'text-2xl font-bold opacity-75'
                      : 'text-2xl font-bold'
                  }`}
                >
                  {match.played && s ? s.redTotal : '—'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {match.red.map((num, idx) => (
                  <button
                    key={num}
                    type="button"
                    disabled={!onSelectTeam}
                    onClick={() => handleTeamClick(num)}
                    className="px-2 py-1 rounded-[4px] bg-[var(--bg-surface)] border border-[var(--red-border)] hover:border-[var(--accent-orange)] text-left transition-colors disabled:cursor-default"
                  >
                    <div className="font-mono-num font-bold text-xs text-[var(--text-primary)]">
                      #{num}{' '}
                      <span className="text-[10px] font-normal text-[var(--text-muted)]">
                        R{idx + 1}
                      </span>
                    </div>
                    <div className="text-[10px] text-[var(--text-secondary)] truncate max-w-[140px]">
                      {teamMap.get(num)?.name ?? 'Unknown Team'}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div
              className={`p-3.5 rounded-[6px] border space-y-2 ${
                blueWon
                  ? 'bg-[var(--blue-vibrant-fill)] border-[var(--blue-vibrant-border)]'
                  : 'bg-[var(--blue-fill)] border-[var(--blue-border)]'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-sans font-semibold text-[var(--blue-ink)] inline-flex items-center gap-1.5">
                  Blue Alliance
                  {blueWon && <Trophy size={13} weight="fill" />}
                </span>
                <span
                  className={`font-display font-mono-num text-[var(--blue-ink)] ${
                    match.played && s
                      ? blueWon
                        ? 'text-3xl font-extrabold'
                        : 'text-2xl font-bold opacity-75'
                      : 'text-2xl font-bold'
                  }`}
                >
                  {match.played && s ? s.blueTotal : '—'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {match.blue.map((num, idx) => (
                  <button
                    key={num}
                    type="button"
                    disabled={!onSelectTeam}
                    onClick={() => handleTeamClick(num)}
                    className="px-2 py-1 rounded-[4px] bg-[var(--bg-surface)] border border-[var(--blue-border)] hover:border-[var(--accent-orange)] text-left transition-colors disabled:cursor-default"
                  >
                    <div className="font-mono-num font-bold text-xs text-[var(--text-primary)]">
                      #{num}{' '}
                      <span className="text-[10px] font-normal text-[var(--text-muted)]">
                        R{idx + 1}
                      </span>
                    </div>
                    <div className="text-[10px] text-[var(--text-secondary)] truncate max-w-[140px]">
                      {teamMap.get(num)?.name ?? 'Unknown Team'}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <MatchDetailBreakdown
            match={match}
            observation={observation}
            onSelectTeam={onSelectTeam ? handleTeamClick : undefined}
            showPhaseTotals
          />
        </div>
      </div>
    </div>
  );
};
