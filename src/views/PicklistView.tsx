import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  DownloadSimple,
  Sparkle,
} from '@phosphor-icons/react';
import {
  PICKLIST_PRESETS,
  type PicklistEntry,
  type UpcomingTeamRelations,
} from '../core/analytics';
import { TeamHoverTooltip } from '../components/TeamHoverTooltip';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { formatVendorLabel } from '../utils/formatters';
import type {
  AiBrief,
  CanonicalTeam,
  PicklistPreset,
  PicklistStatus,
  PicklistWeights,
  ScoutSnapshot,
  VendorVault,
} from '../core/types';
import {
  buildPicklistCritiquePrompt,
  DEFAULT_LLM_MODELS,
  generateLlmText,
} from '../vendors/llm/providers';

interface PicklistViewProps {
  snapshot: ScoutSnapshot;
  entries: PicklistEntry[];
  weights: PicklistWeights;
  onChangeWeights: (next: PicklistWeights) => void;
  onUpdateTeamStatus: (
    teamNumber: number,
    status: PicklistStatus,
    manualBoostDelta?: number,
  ) => void;
  onSelectTeam: (teamNumber: number) => void;
  upcomingRelations: UpcomingTeamRelations;
  vault: VendorVault;
  onSaveAiBrief: (brief: AiBrief) => void;
}

export const PicklistView: React.FC<PicklistViewProps> = ({
  snapshot,
  entries,
  weights,
  onChangeWeights,
  onUpdateTeamStatus,
  onSelectTeam,
  upcomingRelations,
  vault,
  onSaveAiBrief,
}) => {
  const [hidePickedOrDnp, setHidePickedOrDnp] = React.useState(false);
  const [page, setPage] = React.useState(1);
  const [showAllRows, setShowAllRows] = React.useState(false);
  const [critiqueLoading, setCritiqueLoading] = React.useState(false);
  const [critiqueError, setCritiqueError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setPage(1);
  }, [hidePickedOrDnp, weights, snapshot.id]);

  const ourTeam: CanonicalTeam | undefined = snapshot.teams.find(
    (t) => t.teamNumber === snapshot.ourTeamNumber,
  );
  const validTeamSet = React.useMemo(
    () => new Set(snapshot.teams.map((t) => t.teamNumber)),
    [snapshot.teams],
  );
  const critiqueBrief = snapshot.aiBriefs['picklist:main'];

  const visibleEntries = hidePickedOrDnp
    ? entries.filter(
        (e) => e.team.picklistStatus !== 'picked' && e.team.picklistStatus !== 'dnp',
      )
    : entries;

  const handleExportCsv = () => {
    const header =
      'Rank,TeamNumber,Name,Status,CompositeScore,Complementarity,TotalOPR,AutoOPR,TeleOpOPR,EndgameOPR,FitHighlights\n';
    const rows = entries
      .map(
        (e) =>
          `${e.rank},${e.team.teamNumber},"${e.team.name.replace(/"/g, '""')}",${e.team.picklistStatus},${e.compositeScore},${e.complementarityScore},${e.team.stats.totalOpr ?? ''},${e.team.stats.autoOpr ?? ''},${e.team.stats.teleopOpr ?? ''},${e.team.stats.endgameOpr ?? ''},"${e.fitHighlights.join('; ')}"`,
      )
      .join('\n');
    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${snapshot.eventCode}-picklist.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAiCritique = async () => {
    setCritiqueError(null);
    setCritiqueLoading(true);
    const activeLlm = vault.activeLlmVendor;
    const cfg = vault.vendors[activeLlm];
    try {
      const { system, user } = buildPicklistCritiquePrompt(
        entries,
        ourTeam,
        weights,
      );
      const text = await generateLlmText(
        activeLlm,
        cfg,
        system,
        user,
        vault.globalProxyUrl,
      );
      onSaveAiBrief({
        id: 'picklist:main',
        kind: 'picklist',
        targetKey: 'main',
        vendor: activeLlm,
        model: cfg.model ?? DEFAULT_LLM_MODELS[activeLlm],
        content: text,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      setCritiqueError(err instanceof Error ? err.message : String(err));
    } finally {
      setCritiqueLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <section className="surface-card p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display font-extrabold text-2xl">
              Alliance selection picklist for #{snapshot.ourTeamNumber}
            </h1>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Complementarity boosts partners strongest where your robot trails the event median
              {ourTeam
                ? ` (Our splits: Auto ${ourTeam.stats.autoOpr ?? '?'}, Tele ${ourTeam.stats.teleopOpr ?? '?'}, End ${ourTeam.stats.endgameOpr ?? '?'})`
                : ''}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleExportCsv}
              className="btn-ghost h-8 px-3 text-xs inline-flex items-center gap-1.5"
            >
              <DownloadSimple size={14} weight="bold" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={handleAiCritique}
              disabled={critiqueLoading}
              className="btn-primary h-8 px-3.5 text-xs inline-flex items-center gap-1.5"
            >
              <Sparkle size={14} weight="fill" />
              {critiqueLoading ? 'Analyzing...' : 'AI Picklist Critique'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(Object.keys(PICKLIST_PRESETS) as PicklistPreset[]).map((key) => {
            const p = PICKLIST_PRESETS[key];
            return (
              <button
                key={key}
                type="button"
                onClick={() => onChangeWeights({ ...p.weights })}
                aria-label={`${p.label}: ${p.description}`}
                className="btn-ghost h-8 px-3 text-xs font-medium"
              >
                {p.label}
              </button>
            );
          })}
          <label className="ml-auto flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={hidePickedOrDnp}
              onChange={(e) => setHidePickedOrDnp(e.target.checked)}
              className="accent-[var(--accent-orange)]"
            />
            <span>Hide Picked / DNP</span>
          </label>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-3 border-t border-[var(--border-hairline)]">
          {(
            [
              ['total', 'Total OPR'],
              ['auto', 'Auto'],
              ['teleop', 'TeleOp'],
              ['endgame', 'Endgame'],
              ['consistency', 'Consistency'],
              ['complementarity', 'Complementarity'],
            ] as Array<[keyof PicklistWeights, string]>
          ).map(([key, label]) => (
            <label key={key} className="block text-xs">
              <div className="flex justify-between mb-1.5">
                <span className="font-medium text-[var(--text-secondary)]">
                  {label}
                </span>
                <span className="font-mono-num font-semibold text-[var(--accent-orange)]">
                  {weights[key]}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={60}
                value={weights[key]}
                onChange={(e) =>
                  onChangeWeights({
                    ...weights,
                    [key]: Number(e.target.value),
                  })
                }
                className="w-full accent-[var(--accent-orange)]"
              />
            </label>
          ))}
        </div>

        {critiqueError && (
          <div className="p-3 bg-[var(--red-fill)] border border-[var(--red-border)] rounded-[6px] text-xs text-[var(--red-ink)]">
            {critiqueError}
          </div>
        )}

        {critiqueBrief && (
          <div className="p-4 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[6px] text-xs space-y-1.5">
            <div className="flex justify-between text-[11px] font-mono-num text-[var(--accent-orange)]">
              <span>
                AI Picklist Critique · {formatVendorLabel(critiqueBrief.vendor)} ({critiqueBrief.model})
              </span>
              <span className="text-[var(--text-muted)]">
                {new Date(critiqueBrief.createdAt).toLocaleTimeString()}
              </span>
            </div>
            <MarkdownRenderer
              content={critiqueBrief.content}
              size="xs"
              validTeamSet={validTeamSet}
              onSelectTeam={onSelectTeam}
            />
          </div>
        )}
      </section>

      <div className="surface-card-strong overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] text-[11px] font-sans font-medium text-[var(--text-muted)]">
                <th className="py-3 px-3.5 text-left font-medium">Pick #</th>
                <th className="py-3 px-3.5 text-left font-medium">Candidate Team</th>
                <th className="py-3 px-3.5 text-right font-medium">Fit Score</th>
                <th className="py-3 px-3.5 text-right font-medium">Comp Fit</th>
                <th className="py-3 px-3.5 text-right font-medium">Tot / Auto / Tele / End</th>
                <th className="py-3 px-3.5 text-left font-medium">Why They Fit</th>
                <th className="py-3 px-3.5 text-right font-medium">Draft Controls</th>
              </tr>
            </thead>
            <tbody>
              {(showAllRows
                ? visibleEntries
                : visibleEntries.slice((page - 1) * 100, page * 100)
              ).map((entry) => {
                const { team } = entry;
                const dimmed =
                  team.picklistStatus === 'picked' ||
                  team.picklistStatus === 'dnp';
                const shortlisted = team.picklistStatus === 'shortlisted';

                return (
                  <tr
                    key={team.teamNumber}
                    className={`border-b border-[var(--border-hairline)] last:border-b-0 transition-colors ${
                      dimmed
                        ? 'opacity-45 bg-[var(--bg-subtle)]/40'
                        : shortlisted
                          ? 'border-l-2 border-l-[var(--ok-ink)] bg-[var(--ok-fill)]/20 hover:bg-[var(--ok-fill)]/30'
                          : 'hover:bg-[var(--bg-hover)]/70'
                    }`}
                  >
                    <td
                      className={`py-3 px-3.5 font-mono-num ${
                        entry.rank <= 3
                          ? 'text-[var(--accent-orange)] text-base font-extrabold'
                          : 'text-sm font-bold text-[var(--text-secondary)]'
                      }`}
                    >
                      {entry.rank}
                    </td>
                    <td className="py-3 px-3.5">
                      <TeamHoverTooltip
                        team={team}
                        teamNumber={team.teamNumber}
                        upcomingOpponentMatches={
                          upcomingRelations.opponents[team.teamNumber]
                        }
                        upcomingPartnerMatches={
                          upcomingRelations.partners[team.teamNumber]
                        }
                      >
                        <button
                          type="button"
                          onClick={() => onSelectTeam(team.teamNumber)}
                          className="text-left hover:text-[var(--accent-orange)] transition-colors inline-flex items-center gap-1.5"
                        >
                          <span className="font-mono-num font-bold text-sm">
                            #{team.teamNumber}
                          </span>
                          <span className="font-medium">{team.name}</span>
                          {(upcomingRelations.opponents[team.teamNumber]
                            ?.length ?? 0) > 0 && (
                            <span className="px-1.5 py-0.5 text-[10px] font-sans font-semibold bg-[var(--red-vibrant-fill)] text-[var(--red-vibrant-ink)] border border-[var(--red-vibrant-border)] rounded-[4px]">
                              Opp
                            </span>
                          )}
                        </button>
                      </TeamHoverTooltip>
                      {team.pitNotes.text && (
                        <div className="text-[11px] text-[var(--text-muted)] truncate max-w-[260px] mt-0.5">
                          {team.pitNotes.text}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono-num font-extrabold text-base text-[var(--accent-orange)]">
                      {entry.compositeScore}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono-num text-[var(--text-secondary)]">
                      {entry.complementarityScore}
                    </td>
                    <td className="py-3 px-3.5 text-right font-mono-num whitespace-nowrap">
                      <strong>{team.stats.totalOpr?.toFixed(0) ?? '—'}</strong>
                      <span className="text-[var(--text-muted)]">
                        {' '}
                        ({team.stats.autoOpr?.toFixed(0) ?? '—'} /{' '}
                        {team.stats.teleopOpr?.toFixed(0) ?? '—'} /{' '}
                        {team.stats.endgameOpr?.toFixed(0) ?? '—'})
                      </span>
                    </td>
                    <td className="py-3 px-3.5">
                      <div className="flex flex-wrap gap-1">
                        {entry.fitHighlights.map((h) => (
                          <span
                            key={h}
                            className="px-2 py-0.5 text-[11px] bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-hairline)] rounded-[4px]"
                          >
                            {h}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="py-3 px-3.5">
                      <div className="flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTeamStatus(
                              team.teamNumber,
                              team.picklistStatus,
                              1,
                            )
                          }
                          aria-label="Bump priority up"
                          className="btn-ghost p-1.5"
                        >
                          <ArrowUp size={12} weight="bold" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateTeamStatus(
                              team.teamNumber,
                              team.picklistStatus,
                              -1,
                            )
                          }
                          aria-label="Bump priority down"
                          className="btn-ghost p-1.5"
                        >
                          <ArrowDown size={12} weight="bold" />
                        </button>
                        <select
                          aria-label={`Draft status for team ${team.teamNumber}`}
                          value={team.picklistStatus}
                          onChange={(e) =>
                            onUpdateTeamStatus(
                              team.teamNumber,
                              e.target.value as PicklistStatus,
                            )
                          }
                          className="input-field h-7 px-2 text-xs font-mono-num"
                        >
                          <option value="available">Available</option>
                          <option value="shortlisted">Shortlist</option>
                          <option value="picked">Picked</option>
                          <option value="dnp">DNP</option>
                        </select>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {visibleEntries.length > 100 && (
          <div className="px-4 py-3 bg-[var(--bg-subtle)] border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs font-mono-num">
            <span className="text-[var(--text-secondary)]">
              Showing {showAllRows ? 1 : (page - 1) * 100 + 1}–
              {showAllRows
                ? visibleEntries.length
                : Math.min(page * 100, visibleEntries.length)}{' '}
              of {visibleEntries.length} candidates
            </span>
            <div className="flex items-center gap-2">
              {visibleEntries.length <= 500 && (
                <button
                  type="button"
                  onClick={() => setShowAllRows((s) => !s)}
                  className="btn-ghost h-7 px-2.5 text-xs"
                >
                  {showAllRows ? 'Paginate (100/pg)' : 'Show All'}
                </button>
              )}
              {!showAllRows && (
                <>
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="btn-ghost h-7 px-2.5 text-xs"
                  >
                    Prev
                  </button>
                  <span>
                    Page {page} / {Math.ceil(visibleEntries.length / 100)}
                  </span>
                  <button
                    type="button"
                    disabled={page >= Math.ceil(visibleEntries.length / 100)}
                    onClick={() =>
                      setPage((p) =>
                        Math.min(Math.ceil(visibleEntries.length / 100), p + 1),
                      )
                    }
                    className="btn-ghost h-7 px-2.5 text-xs"
                  >
                    Next
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
