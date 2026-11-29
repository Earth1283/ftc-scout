import React from 'react';
import {
  CaretDown,
  CaretRight,
  ListBullets,
  MagnifyingGlass,
  NotePencil,
  PlusCircle,
  Sparkle,
  SquaresFour,
  Trash,
  Trophy,
  Warning,
} from '@phosphor-icons/react';
import type { MatchProjection, UpcomingTeamRelations } from '../core/analytics';
import type {
  AiBrief,
  CanonicalMatch,
  CanonicalTeam,
  EventMatchSummary,
  MatchScoutingObservation,
  ScoutingStatsMode,
  ScoutSnapshot,
  VendorVault,
} from '../core/types';
import {
  buildMatchBriefPrompt,
  DEFAULT_LLM_MODELS,
  generateLlmText,
} from '../vendors/llm/providers';
import {
  createDefaultMatchObservation,
  MatchScoutingModal,
} from '../components/MatchScoutingModal';
import { TeamHoverTooltip } from '../components/TeamHoverTooltip';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { MatchDetailBreakdown } from '../components/MatchDetailBreakdown';
import { formatAllianceLabel, formatVendorLabel } from '../utils/formatters';

interface MatchPrepViewProps {
  snapshot: ScoutSnapshot;
  projections: MatchProjection[];
  matchSummary: EventMatchSummary;
  upcomingRelations: UpcomingTeamRelations;
  statsMode: ScoutingStatsMode;
  onChangeStatsMode: (mode: ScoutingStatsMode) => void;
  pitDbOnline?: boolean;
  scoutName?: string;
  onChangeScoutName?: (name: string) => void;
  vault: VendorVault;
  onSelectTeam: (teamNumber: number) => void;
  onSelectMatch: (matchKey: string) => void;
  onSaveAiBrief: (brief: AiBrief) => void;
  onSaveMatchObservation: (
    matchKey: string,
    observation: MatchScoutingObservation,
  ) => void;
  onDeleteMatchObservation: (matchKey: string) => void;
}

type MatchFilter = 'all' | 'ours' | 'upcoming' | 'played' | 'playoffs';

interface ContextMenuState {
  match: CanonicalMatch;
  proj: MatchProjection;
  x: number;
  y: number;
}

function fmtOpt(v: number | null | undefined, digits = 1): string {
  return typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : '—';
}

export const MatchPrepView: React.FC<MatchPrepViewProps> = ({
  snapshot,
  projections,
  matchSummary,
  upcomingRelations,
  statsMode,
  onChangeStatsMode,
  pitDbOnline = false,
  scoutName = '',
  onChangeScoutName,
  vault,
  onSelectTeam,
  onSelectMatch,
  onSaveAiBrief,
  onSaveMatchObservation,
  onDeleteMatchObservation,
}) => {
  const [filter, setFilter] = React.useState<MatchFilter>('all');
  const [viewMode, setViewMode] = React.useState<'table' | 'cards'>('table');
  const [search, setSearch] = React.useState('');
  const [expandedMatchKeys, setExpandedMatchKeys] = React.useState<
    Record<string, boolean>
  >({});
  const [loadingMatchKey, setLoadingMatchKey] = React.useState<string | null>(
    null,
  );
  const [llmError, setLlmError] = React.useState<string | null>(null);

  const [contextMenu, setContextMenu] = React.useState<ContextMenuState | null>(
    null,
  );
  const [editingModal, setEditingModal] = React.useState<{
    match: CanonicalMatch;
    initialTab: 'alliance' | number;
  } | null>(null);

  const menuRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!contextMenu) return;
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    const onScroll = () => setContextMenu(null);
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [contextMenu]);

  const teamMap = React.useMemo(
    () =>
      new Map<number, CanonicalTeam>(
        snapshot.teams.map((t) => [t.teamNumber, t]),
      ),
    [snapshot.teams],
  );
  const validTeamSet = React.useMemo(
    () => new Set(snapshot.teams.map((t) => t.teamNumber)),
    [snapshot.teams],
  );

  const observations = snapshot.matchObservations ?? {};

  const counts = React.useMemo(
    () => ({
      all: projections.length,
      ours: projections.filter((p) => p.ourAlliance !== null).length,
      upcoming: projections.filter((p) => !p.match.played).length,
      played: projections.filter((p) => p.match.played).length,
      playoffs: projections.filter(
        (p) =>
          p.match.tournamentLevel === 'SEMIFINAL' ||
          p.match.tournamentLevel === 'FINAL',
      ).length,
    }),
    [projections],
  );

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return projections.filter((p) => {
      const m = p.match;
      if (filter === 'ours' && p.ourAlliance === null) return false;
      if (filter === 'upcoming' && m.played) return false;
      if (filter === 'played' && !m.played) return false;
      if (
        filter === 'playoffs' &&
        m.tournamentLevel !== 'SEMIFINAL' &&
        m.tournamentLevel !== 'FINAL'
      ) {
        return false;
      }

      if (!q) return true;
      if (m.label.toLowerCase().includes(q)) return true;
      const allNums = [...m.red, ...m.blue];
      return allNums.some((num) => {
        if (String(num).includes(q)) return true;
        const name = teamMap.get(num)?.name.toLowerCase() ?? '';
        return name.includes(q);
      });
    });
  }, [projections, filter, search, teamMap]);

  const activeLlm = vault.activeLlmVendor;
  const llmCfg = vault.vendors[activeLlm];

  const handleGenerateBrief = async (proj: MatchProjection) => {
    setLlmError(null);
    setLoadingMatchKey(proj.match.matchKey);
    try {
      const { system, user } = buildMatchBriefPrompt(
        proj,
        teamMap,
        snapshot.ourTeamNumber,
      );
      const text = await generateLlmText(
        activeLlm,
        llmCfg,
        system,
        user,
        vault.globalProxyUrl,
      );
      onSaveAiBrief({
        id: `match:${proj.match.matchKey}`,
        kind: 'match',
        targetKey: proj.match.matchKey,
        vendor: activeLlm,
        model: llmCfg.model ?? DEFAULT_LLM_MODELS[activeLlm],
        content: text,
        createdAt: new Date().toISOString(),
      });
      setExpandedMatchKeys((prev) => ({ ...prev, [proj.match.matchKey]: true }));
    } catch (err) {
      setLlmError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingMatchKey(null);
    }
  };

  const openQualifierContextMenu = (
    e: React.MouseEvent,
    proj: MatchProjection,
  ) => {
    if (proj.match.tournamentLevel !== 'QUALIFICATION') return;
    e.preventDefault();
    e.stopPropagation();

    const menuWidth = 265;
    const menuHeight = 365;
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800;

    const x = Math.min(e.clientX, Math.max(8, vw - menuWidth - 10));
    const y = Math.min(e.clientY, Math.max(8, vh - menuHeight - 10));
    setContextMenu({ match: proj.match, proj, x, y });
  };

  const quickIncrementHiveTip = (
    match: CanonicalMatch,
    side: 'red' | 'blue',
  ) => {
    const base =
      observations[match.matchKey] ??
      createDefaultMatchObservation(match, scoutName);
    const nextRed = side === 'red' ? base.redHiveTips + 1 : base.redHiveTips;
    const nextBlue = side === 'blue' ? base.blueHiveTips + 1 : base.blueHiveTips;
    onSaveMatchObservation(match.matchKey, {
      ...base,
      redHiveTips: nextRed,
      blueHiveTips: nextBlue,
      redPollinator1Rp: base.redPollinator1Rp || nextRed >= 4,
      redPollinator2Rp: base.redPollinator2Rp || nextRed >= 7,
      bluePollinator1Rp: base.bluePollinator1Rp || nextBlue >= 4,
      bluePollinator2Rp: base.bluePollinator2Rp || nextBlue >= 7,
      author: scoutName.trim() || base.author || '',
      updatedAt: new Date().toISOString(),
    });
    setContextMenu(null);
  };

  const renderTeamChip = (teamNum: number, alliance: 'red' | 'blue') => {
    const isUs = teamNum === snapshot.ourTeamNumber;
    const t = teamMap.get(teamNum);
    const isOpp =
      !isUs && (upcomingRelations.opponents[teamNum]?.length ?? 0) > 0;
    return (
      <TeamHoverTooltip
        key={teamNum}
        team={t}
        teamNumber={teamNum}
        isOurTeam={isUs}
        upcomingOpponentMatches={upcomingRelations.opponents[teamNum]}
        upcomingPartnerMatches={upcomingRelations.partners[teamNum]}
      >
        <button
          type="button"
          onClick={() => onSelectTeam(teamNum)}
          className={`px-2.5 py-1.5 rounded-[6px] text-left border transition-colors ${
            isUs
              ? 'bg-[var(--accent-orange-soft)] text-[var(--text-primary)] border-[var(--accent-orange)]'
              : alliance === 'red'
                ? 'bg-[var(--bg-surface)] border-[var(--red-border)] hover:bg-[var(--bg-hover)]'
                : 'bg-[var(--bg-surface)] border-[var(--blue-border)] hover:bg-[var(--bg-hover)]'
          }`}
        >
          <div className="font-mono-num font-bold text-xs leading-none flex items-center gap-1.5">
            <span>
              #{teamNum} {isUs ? '(Us)' : ''}
            </span>
            {isOpp && (
              <span
                className="w-1.5 h-1.5 rounded-full bg-[var(--red-vibrant-ink)]"
                aria-label="Upcoming opponent"
              />
            )}
          </div>
          <div className="text-[11px] truncate max-w-[130px] mt-1 text-[var(--text-secondary)]">
            {t?.name ?? 'Unknown'}
          </div>
        </button>
      </TeamHoverTooltip>
    );
  };

  const renderObservationBadge = (match: CanonicalMatch) => {
    const obs = observations[match.matchKey];
    if (!obs) return null;
    const redBonus =
      (obs.redSwarmRp ? 1 : 0) +
      (obs.redPollinator1Rp || obs.redHiveTips >= 4 ? 1 : 0) +
      (obs.redPollinator2Rp || obs.redHiveTips >= 7 ? 1 : 0);
    const blueBonus =
      (obs.blueSwarmRp ? 1 : 0) +
      (obs.bluePollinator1Rp || obs.blueHiveTips >= 4 ? 1 : 0) +
      (obs.bluePollinator2Rp || obs.blueHiveTips >= 7 ? 1 : 0);

    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setEditingModal({ match, initialTab: 'alliance' });
        }}
        aria-label="Edit granular BioBuzz match data"
        className="ml-1.5 px-1.5 py-0.5 text-[10px] font-mono-num bg-[var(--accent-orange-soft)] text-[var(--accent-orange)] border border-[var(--accent-orange-border)] rounded-[4px] hover:brightness-110"
      >
        Tips {obs.redHiveTips}:{obs.blueHiveTips}
        {redBonus > 0 || blueBonus > 0 ? ` · RP +${redBonus}/+${blueBonus}` : ''}
      </button>
    );
  };

  const renderPhaseSplitPanel = (proj: MatchProjection) => {
    const { match } = proj;
    const s = match.scores;
    const hasActualPhases =
      match.played &&
      s &&
      typeof s.redAuto === 'number' &&
      typeof s.blueAuto === 'number' &&
      typeof s.redTeleop === 'number' &&
      typeof s.blueTeleop === 'number' &&
      typeof s.redEndgame === 'number' &&
      typeof s.blueEndgame === 'number';

    const rows: ReadonlyArray<readonly [string, number, number]> = hasActualPhases
      ? [
          ['Auto (Actual)', s!.redAuto!, s!.blueAuto!],
          ['TeleOp (Actual)', s!.redTeleop!, s!.blueTeleop!],
          ['Endgame (Actual)', s!.redEndgame!, s!.blueEndgame!],
        ]
      : [
          ['Auto (Proj)', proj.redProjected.auto, proj.blueProjected.auto],
          ['TeleOp (Proj)', proj.redProjected.teleop, proj.blueProjected.teleop],
          ['Endgame (Proj)', proj.redProjected.endgame, proj.blueProjected.endgame],
        ];

    return (
      <div className="space-y-2.5 text-xs font-mono-num">
        {rows.map(([label, rVal, bVal]) => {
          const tot = Math.max(1, rVal + bVal);
          const rPct = Math.round((rVal / tot) * 100);
          return (
            <div key={label} className="space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--red-ink)] font-semibold">
                  {rVal.toFixed(0)}
                </span>
                <span className="text-[var(--text-muted)] text-[11px]">{label}</span>
                <span className="text-[var(--blue-ink)] font-semibold">
                  {bVal.toFixed(0)}
                </span>
              </div>
              <div className="h-1.5 bg-[var(--blue-border)] rounded-full overflow-hidden flex">
                <div
                  className="h-full bg-[var(--red-ink)]"
                  style={{ width: `${rPct}%` }}
                />
              </div>
            </div>
          );
        })}

        {proj.tacticalTags.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {proj.tacticalTags.map((tag) => (
              <span
                key={tag}
                className="px-2 py-0.5 text-[11px] font-sans bg-[var(--warn-fill)] text-[var(--warn-ink)] border border-[var(--warn-border)] rounded-[4px]"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {/* Header + Stats Source Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display font-extrabold text-2xl">
              Competition Matches &amp; Aggregated Scouting
            </h1>
            {snapshot.eventMeta.liveAuthority === 'first' ? (
              <span className="px-2 py-0.5 text-[11px] font-mono-num bg-[var(--ok-fill)] text-[var(--ok-ink)] border border-[var(--ok-border)] rounded-[4px]">
                Live · FIRST Official
              </span>
            ) : (
              snapshot.eventMeta.ongoing && (
                <span className="px-2 py-0.5 text-[11px] font-mono-num bg-[var(--warn-fill)] text-[var(--warn-ink)] border border-[var(--warn-border)] rounded-[4px]">
                  Live Event · Enable FIRST API for official feed
                </span>
              )
            )}
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            All matches, aggregated OPR/DPR/CCWM &amp; RP tracking. Right-click any Qualifier match to enter granular BioBuzz data (Hive Tips, Flowers, RPs).
          </p>
        </div>

        <div className="inline-flex items-center border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-[6px] p-1 gap-1">
          <button
            type="button"
            onClick={() => onChangeStatsMode('blended')}
            className={`px-2.5 py-1.5 text-xs font-semibold rounded-[4px] transition-colors ${
              statsMode === 'blended'
                ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                : 'text-[var(--text-secondary)] border border-transparent hover:text-[var(--text-primary)]'
            }`}
          >
            Blended Stats
          </button>
          <button
            type="button"
            disabled={matchSummary.playedMatches === 0}
            aria-label={
              matchSummary.playedMatches === 0
                ? 'No played matches scored in this snapshot yet'
                : 'Use OPR/DPR/CCWM solved exclusively from this competition’s played matches'
            }
            onClick={() => onChangeStatsMode('matches')}
            className={`px-2.5 py-1.5 text-xs font-semibold rounded-[4px] transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
              statsMode === 'matches'
                ? 'bg-[var(--accent-orange-soft)] text-[var(--accent-orange)] border border-[var(--accent-orange-border)]'
                : 'text-[var(--text-secondary)] border border-transparent hover:text-[var(--text-primary)]'
            }`}
          >
            Event Matches Only
          </button>
        </div>
      </div>

      {/* Event Match Telemetry Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="surface-card-strong p-3.5 border-l-2 border-l-[var(--accent-orange)]">
          <div className="text-[11px] text-[var(--text-muted)]">Match Progress</div>
          <div className="font-display font-extrabold text-2xl mt-1 font-mono-num">
            {matchSummary.playedMatches}
            <span className="text-xs font-normal text-[var(--text-muted)] ml-1">
              / {matchSummary.totalMatches}
            </span>
          </div>
          <div className="text-[11px] font-mono-num text-[var(--text-secondary)] mt-0.5">
            {matchSummary.qualCount} Qual · {matchSummary.playoffCount} Playoff
          </div>
        </div>

        <div className="surface-card p-3.5">
          <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
            <Trophy size={12} weight="fill" className="text-[var(--accent-orange)]" />
            High Score
          </div>
          <div className="font-display font-bold text-2xl mt-1 font-mono-num">
            {matchSummary.highScoreMatch ? matchSummary.highScoreMatch.score : '—'}
            {matchSummary.highScoreMatch && (
              <button
                type="button"
                onClick={() => onSelectMatch(matchSummary.highScoreMatch!.matchKey)}
                className="text-xs font-normal text-[var(--accent-orange)] hover:underline ml-1.5"
              >
                {matchSummary.highScoreMatch.label} · Details
              </button>
            )}
          </div>
          {matchSummary.highScoreMatch ? (
            <div className="flex flex-wrap items-center gap-1 text-[11px] font-mono-num mt-0.5">
              <span
                className={
                  matchSummary.highScoreMatch.alliance === 'red'
                    ? 'text-[var(--red-ink)]'
                    : 'text-[var(--blue-ink)]'
                }
              >
                {formatAllianceLabel(matchSummary.highScoreMatch.alliance)}
              </span>
              {matchSummary.highScoreMatch.teams.map((num) => (
                <button
                  key={num}
                  type="button"
                  onClick={() => onSelectTeam(num)}
                  className="underline decoration-dotted hover:text-[var(--accent-orange)]"
                >
                  #{num}
                </button>
              ))}
            </div>
          ) : (
            <div className="text-[11px] text-[var(--text-muted)] mt-0.5">No scores yet</div>
          )}
        </div>

        <div className="surface-card p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Avg Winning Score</div>
          <div className="font-display font-bold text-xl mt-1 font-mono-num">
            {fmtOpt(matchSummary.avgWinningScore)}
          </div>
          <div className="text-[11px] font-mono-num text-[var(--text-secondary)] mt-0.5">
            Combined: {fmtOpt(matchSummary.avgCombinedScore)}
          </div>
        </div>

        <div className="surface-card p-3.5">
          <div className="text-[11px] text-[var(--text-muted)]">Avg Alliance Phase</div>
          <div className="font-mono-num font-bold text-sm mt-1.5 flex items-center gap-2">
            <span className="text-[var(--ok-ink)]">A {fmtOpt(matchSummary.avgAutoScore, 0)}</span>
            <span className="text-[var(--text-muted)]">/</span>
            <span className="text-[var(--blue-ink)]">T {fmtOpt(matchSummary.avgTeleopScore, 0)}</span>
            <span className="text-[var(--text-muted)]">/</span>
            <span className="text-[var(--accent-orange)]">E {fmtOpt(matchSummary.avgEndgameScore, 0)}</span>
          </div>
          <div className="text-[11px] font-mono-num text-[var(--text-secondary)] mt-1">
            Avg Penalties/Match: {fmtOpt(matchSummary.avgPenaltyPerMatch)}
          </div>
        </div>

        <div className="surface-card p-3.5 col-span-2 lg:col-span-1">
          <div className="text-[11px] text-[var(--text-muted)]">Alliance Win Split</div>
          <div className="font-display font-bold text-xl mt-1 font-mono-num flex items-center gap-2">
            <span className="text-[var(--red-ink)]">{matchSummary.redWins}R</span>
            <span className="text-[var(--text-muted)] text-sm">·</span>
            <span className="text-[var(--blue-ink)]">{matchSummary.blueWins}B</span>
            <span className="text-[var(--text-muted)] text-xs font-normal">
              ({matchSummary.ties}T)
            </span>
          </div>
          <div className="text-[11px] font-mono-num text-[var(--text-secondary)] mt-1">
            {matchSummary.upcomingMatches} upcoming · {Object.keys(observations).length} scouted
          </div>
        </div>
      </section>

      {/* Filter Pills + Search + Table/Cards Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-[6px] p-1 gap-1">
          {(
            [
              ['all', `All (${counts.all})`],
              ['ours', `Ours (${counts.ours})`],
              ['upcoming', `Upcoming (${counts.upcoming})`],
              ['played', `Played (${counts.played})`],
              ['playoffs', `Playoffs (${counts.playoffs})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(key)}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-[4px] transition-colors ${
                filter === key
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                  : 'text-[var(--text-secondary)] border border-transparent hover:text-[var(--text-primary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <MagnifyingGlass
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter match (Q-5) or team #..."
              className="input-field w-full h-9 pl-8 pr-3 text-xs"
            />
          </div>

          <div className="inline-flex border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-[6px] p-1 gap-1">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              aria-label="Compact Match Schedule Table"
              className={`px-2.5 py-1 text-xs font-semibold rounded-[4px] inline-flex items-center gap-1 ${
                viewMode === 'table'
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                  : 'text-[var(--text-secondary)] border border-transparent'
              }`}
            >
              <ListBullets size={14} weight="bold" />
              Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode('cards')}
              aria-label="Detailed Match Cards"
              className={`px-2.5 py-1 text-xs font-semibold rounded-[4px] inline-flex items-center gap-1 ${
                viewMode === 'cards'
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                  : 'text-[var(--text-secondary)] border border-transparent'
              }`}
            >
              <SquaresFour size={14} weight="bold" />
              Cards
            </button>
          </div>
        </div>
      </div>

      {llmError && (
        <div className="p-3 bg-[var(--red-fill)] border border-[var(--red-border)] rounded-[6px] text-xs text-[var(--red-ink)]">
          {llmError}
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="surface-card p-6 text-xs text-[var(--text-muted)]">
          No matches match your current filter or search query.
        </div>
      ) : viewMode === 'table' ? (
        <div className="surface-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] text-[11px] font-sans font-medium text-[var(--text-muted)]">
                  <th className="py-2.5 px-3 text-left font-medium">Match</th>
                  <th className="py-2.5 px-3 text-left font-medium">Status</th>
                  <th className="py-2.5 px-3 text-left font-medium">Red Alliance</th>
                  <th className="py-2.5 px-3 text-center font-medium">Score / Proj</th>
                  <th className="py-2.5 px-3 text-left font-medium">Blue Alliance</th>
                  <th className="py-2.5 px-3 text-right font-medium">Auto (R-B)</th>
                  <th className="py-2.5 px-3 text-right font-medium">Win%</th>
                  <th className="py-2.5 px-3 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((proj) => {
                  const { match } = proj;
                  const isExp = Boolean(expandedMatchKeys[match.matchKey]);
                  const brief = snapshot.aiBriefs[`match:${match.matchKey}`];
                  const redWon =
                    match.played &&
                    match.scores &&
                    match.scores.redTotal > match.scores.blueTotal;
                  const blueWon =
                    match.played &&
                    match.scores &&
                    match.scores.blueTotal > match.scores.redTotal;
                  const ourProb =
                    proj.ourAlliance === 'red'
                      ? proj.redWinProb
                      : proj.ourAlliance === 'blue'
                        ? 1 - proj.redWinProb
                        : proj.redWinProb;
                  const autoText =
                    match.played &&
                    match.scores &&
                    typeof match.scores.redAuto === 'number' &&
                    typeof match.scores.blueAuto === 'number'
                      ? `${match.scores.redAuto}-${match.scores.blueAuto}`
                      : `${proj.redProjected.auto.toFixed(0)}-${proj.blueProjected.auto.toFixed(0)}`;
                  const isQual = match.tournamentLevel === 'QUALIFICATION';

                  const renderTeamPill = (num: number, side: 'red' | 'blue') => {
                    const isUs = num === snapshot.ourTeamNumber;
                    const isOpp =
                      !isUs &&
                      (upcomingRelations.opponents[num]?.length ?? 0) > 0;
                    return (
                      <TeamHoverTooltip
                        key={num}
                        team={teamMap.get(num)}
                        teamNumber={num}
                        isOurTeam={isUs}
                        upcomingOpponentMatches={upcomingRelations.opponents[num]}
                        upcomingPartnerMatches={upcomingRelations.partners[num]}
                      >
                        <button
                          type="button"
                          onClick={() => onSelectTeam(num)}
                          className={`px-1.5 py-0.5 text-[11px] font-mono-num rounded-[4px] border transition-colors inline-flex items-center gap-1 ${
                            isUs
                              ? 'bg-[var(--accent-orange)] text-white border-[var(--accent-orange)] font-bold'
                              : side === 'red'
                                ? 'bg-[var(--red-fill)] text-[var(--red-ink)] border-[var(--red-border)] hover:brightness-110'
                                : 'bg-[var(--blue-fill)] text-[var(--blue-ink)] border-[var(--blue-border)] hover:brightness-110'
                          }`}
                        >
                          <span>#{num}</span>
                          {isOpp && (
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--red-vibrant-ink)]" />
                          )}
                        </button>
                      </TeamHoverTooltip>
                    );
                  };

                  return (
                    <React.Fragment key={match.matchKey}>
                      <tr
                        onContextMenu={(e) => openQualifierContextMenu(e, proj)}
                        className={`border-b border-[var(--border-hairline)] transition-colors ${
                          proj.ourAlliance
                            ? 'bg-[var(--accent-orange-soft)]/45 hover:bg-[var(--accent-orange-soft)]/80 border-l-2 border-l-[var(--accent-orange)]'
                            : 'hover:bg-[var(--bg-hover)]/60'
                        }`}
                      >
                        <td className="py-2.5 px-3 font-mono-num font-bold whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedMatchKeys((prev) => ({
                                ...prev,
                                [match.matchKey]: !prev[match.matchKey],
                              }))
                            }
                            className="inline-flex items-center gap-1.5 hover:text-[var(--accent-orange)]"
                          >
                            {isExp ? <CaretDown size={12} /> : <CaretRight size={12} />}
                            <span>{match.label}</span>
                          </button>
                          {match.conflicts.length > 0 && (
                            <span
                              aria-label={match.conflicts.map((c) => c.message).join(' ')}
                              className="inline-flex ml-1.5 text-[var(--warn-ink)]"
                            >
                              <Warning size={12} weight="bold" />
                            </span>
                          )}
                          {isQual && renderObservationBadge(match)}
                        </td>
                        <td className="py-2.5 px-3 font-mono-num whitespace-nowrap">
                          <span
                            className={`px-1.5 py-0.5 text-[10px] rounded-[4px] ${
                              match.played
                                ? 'bg-[var(--ok-fill)]/70 text-[var(--ok-ink)]'
                                : 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                            }`}
                          >
                            {match.played ? 'Played' : 'Upcoming'}
                          </span>
                          {match.scheduledTime && (
                            <span className="ml-1.5 text-[11px] text-[var(--text-muted)]">
                              {new Date(match.scheduledTime).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap gap-1.5">
                            {match.red.map((num) => renderTeamPill(num, 'red'))}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-center font-mono-num whitespace-nowrap">
                          {match.played && match.scores ? (
                            <button
                              type="button"
                              onClick={() => onSelectMatch(match.matchKey)}
                              aria-label={`View detailed score breakdown for ${match.label}`}
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-[4px] text-sm font-bold hover:bg-[var(--bg-hover)] border border-transparent hover:border-[var(--border-strong)] transition-colors"
                            >
                              <span
                                className={
                                  redWon
                                    ? 'text-[15px] font-extrabold text-[var(--red-ink)]'
                                    : 'text-xs font-medium text-[var(--text-muted)]'
                                }
                              >
                                {match.scores.redTotal}
                              </span>
                              <span className="text-[var(--text-muted)] text-xs">-</span>
                              <span
                                className={
                                  blueWon
                                    ? 'text-[15px] font-extrabold text-[var(--blue-ink)]'
                                    : 'text-xs font-medium text-[var(--text-muted)]'
                                }
                              >
                                {match.scores.blueTotal}
                              </span>
                              {(match.scores.redDetail || match.scores.blueDetail) && (
                                <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-orange)]" />
                              )}
                            </button>
                          ) : (
                            <div className="text-xs text-[var(--text-secondary)]">
                              Proj{' '}
                              <span className="text-[var(--red-ink)] font-semibold">
                                {proj.redProjected.total.toFixed(0)}
                              </span>
                              –
                              <span className="text-[var(--blue-ink)] font-semibold">
                                {proj.blueProjected.total.toFixed(0)}
                              </span>
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap gap-1.5">
                            {match.blue.map((num) => renderTeamPill(num, 'blue'))}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
                          {autoText}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                          {proj.ourAlliance ? (
                            <span
                              className={`font-bold ${
                                ourProb >= 0.55
                                  ? 'text-[var(--ok-ink)]'
                                  : ourProb <= 0.45
                                    ? 'text-[var(--warn-ink)]'
                                    : 'text-[var(--text-primary)]'
                              }`}
                            >
                              {Math.round(ourProb * 100)}% (Us)
                            </span>
                          ) : (
                            <span className="text-[var(--text-muted)]">
                              {Math.round(proj.redWinProb * 100)}% R
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {isQual && (
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingModal({ match, initialTab: 'alliance' })
                                }
                                aria-label="Edit granular BioBuzz scouting data"
                                className="btn-ghost h-7 px-2 text-[11px] inline-flex items-center gap-1"
                              >
                                <NotePencil size={12} weight="bold" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleGenerateBrief(proj)}
                              disabled={loadingMatchKey === match.matchKey}
                              className="btn-ghost h-7 px-2 text-[11px] inline-flex items-center gap-1"
                            >
                              <Sparkle
                                size={12}
                                weight={brief ? 'fill' : 'bold'}
                                className="text-[var(--accent-orange)]"
                              />
                              {loadingMatchKey === match.matchKey
                                ? '...'
                                : brief
                                  ? 'View'
                                  : 'AI'}
                            </button>
                          </div>
                        </td>
                      </tr>

                      {isExp && (
                        <tr className="bg-[var(--bg-subtle)]/60 border-b border-[var(--border-hairline)]">
                          <td colSpan={8} className="p-4">
                            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
                              <div className="lg:col-span-5 space-y-2">
                                <div className="flex flex-wrap gap-2">
                                  {match.red.map((n) => renderTeamChip(n, 'red'))}
                                </div>
                                <div className="flex flex-wrap gap-2">
                                  {match.blue.map((n) => renderTeamChip(n, 'blue'))}
                                </div>
                              </div>
                              <div className="lg:col-span-7 space-y-3">
                                {renderPhaseSplitPanel(proj)}
                                <MatchDetailBreakdown
                                  match={match}
                                  observation={observations[match.matchKey]}
                                  onSelectTeam={onSelectTeam}
                                />
                                {brief && (
                                  <div className="p-3 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[6px] text-xs space-y-1.5">
                                    <div className="text-[11px] font-mono-num text-[var(--accent-orange)]">
                                      AI Strategy Card · {formatVendorLabel(brief.vendor)} ({brief.model})
                                    </div>
                                    <MarkdownRenderer
                                      content={brief.content}
                                      size="xs"
                                      validTeamSet={validTeamSet}
                                      onSelectTeam={onSelectTeam}
                                    />
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-3.5">
          {filtered.map((proj) => {
            const { match } = proj;
            const brief = snapshot.aiBriefs[`match:${match.matchKey}`];
            const ourProb =
              proj.ourAlliance === 'red'
                ? proj.redWinProb
                : proj.ourAlliance === 'blue'
                  ? 1 - proj.redWinProb
                  : null;
            const isOurRed = proj.ourAlliance === 'red';
            const isOurBlue = proj.ourAlliance === 'blue';
            const isQual = match.tournamentLevel === 'QUALIFICATION';

            return (
              <article
                key={match.matchKey}
                onContextMenu={(e) => openQualifierContextMenu(e, proj)}
                className={`surface-card overflow-hidden ${
                  isOurRed
                    ? 'border-[var(--red-vibrant-border)] border-l-4 border-l-[var(--red-vibrant-ink)] shadow-[0_0_24px_rgba(239,45,66,0.14)]'
                    : isOurBlue
                      ? 'border-[var(--blue-vibrant-border)] border-l-4 border-l-[var(--blue-vibrant-ink)] shadow-[0_0_24px_rgba(37,132,255,0.14)]'
                      : ''
                }`}
              >
                <div
                  className={`px-4 py-3 flex flex-wrap items-center justify-between gap-2 ${
                    isOurRed
                      ? 'bg-[var(--red-vibrant-fill)]/70 border-b border-[var(--red-vibrant-border)]/60'
                      : isOurBlue
                        ? 'bg-[var(--blue-vibrant-fill)]/70 border-b border-[var(--blue-vibrant-border)]/60'
                        : 'bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)]'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display font-extrabold text-lg font-mono-num">
                      {match.label}
                    </span>
                    <span className="px-2 py-0.5 text-[11px] font-mono-num bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-hairline)] rounded-[4px]">
                      {match.played ? 'Played' : 'Upcoming'}
                    </span>
                    {proj.ourAlliance && (
                      <span
                        className={`px-2 py-0.5 text-[11px] font-mono-num font-semibold rounded-[4px] border ${
                          isOurRed
                            ? 'bg-[var(--red-vibrant-fill)] text-[var(--red-vibrant-ink)] border-[var(--red-vibrant-border)]'
                            : 'bg-[var(--blue-vibrant-fill)] text-[var(--blue-vibrant-ink)] border-[var(--blue-vibrant-border)]'
                        }`}
                      >
                        {formatAllianceLabel(proj.ourAlliance)} · {Math.round((ourProb ?? 0.5) * 100)}% win
                      </span>
                    )}
                    {isQual && renderObservationBadge(match)}
                    {match.conflicts.length > 0 && (
                      <span
                        aria-label={match.conflicts.map((c) => c.message).join(' ')}
                        className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono-num bg-[var(--warn-fill)] text-[var(--warn-ink)] border border-[var(--warn-border)] rounded-[4px]"
                      >
                        <Warning size={11} weight="bold" />
                        Score Conflict
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    {match.scheduledTime && (
                      <span className="text-xs font-mono-num text-[var(--text-muted)]">
                        {new Date(match.scheduledTime).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    )}
                    {isQual && (
                      <button
                        type="button"
                        onClick={() =>
                          setEditingModal({ match, initialTab: 'alliance' })
                        }
                        className="btn-ghost h-8 px-2.5 text-xs inline-flex items-center gap-1.5"
                      >
                        <NotePencil size={13} weight="bold" />
                        <span>Scout BioBuzz</span>
                      </button>
                    )}
                    {match.played && match.scores && (
                      <button
                        type="button"
                        onClick={() => onSelectMatch(match.matchKey)}
                        className="btn-ghost h-8 px-2.5 text-xs inline-flex items-center gap-1.5"
                      >
                        <span>Score Details</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleGenerateBrief(proj)}
                      disabled={loadingMatchKey === match.matchKey}
                      className="btn-ghost h-8 px-3 text-xs inline-flex items-center gap-1.5"
                    >
                      <Sparkle size={13} weight="bold" className="text-[var(--accent-orange)]" />
                      <span>
                        {loadingMatchKey === match.matchKey
                          ? 'Generating...'
                          : brief
                            ? 'Regenerate Brief'
                            : 'AI Strategy Brief'}
                      </span>
                    </button>
                  </div>
                </div>

                <div className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
                  <div
                    className={`lg:col-span-4 p-3 rounded-[6px] border space-y-2.5 ${
                      isOurRed
                        ? 'bg-[var(--red-vibrant-fill)] border-[var(--red-vibrant-border)]'
                        : 'bg-[var(--red-fill)] border-[var(--red-border)]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className={`font-mono-num font-semibold ${
                          isOurRed
                            ? 'text-[var(--red-vibrant-ink)]'
                            : 'text-[var(--red-ink)]'
                        }`}
                      >
                        Red Alliance
                      </span>
                      <span
                        className={`font-mono-num font-extrabold text-base ${
                          isOurRed
                            ? 'text-[var(--red-vibrant-ink)]'
                            : 'text-[var(--red-ink)]'
                        }`}
                      >
                        {match.played && match.scores
                          ? `Final ${match.scores.redTotal}`
                          : `Proj ${proj.redProjected.total.toFixed(0)}`}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {match.red.map((n) => renderTeamChip(n, 'red'))}
                    </div>
                  </div>

                  <div className="lg:col-span-4">
                    {renderPhaseSplitPanel(proj)}
                  </div>

                  <div
                    className={`lg:col-span-4 p-3 rounded-[6px] border space-y-2.5 ${
                      isOurBlue
                        ? 'bg-[var(--blue-vibrant-fill)] border-[var(--blue-vibrant-border)]'
                        : 'bg-[var(--blue-fill)] border-[var(--blue-border)]'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span
                        className={`font-mono-num font-semibold ${
                          isOurBlue
                            ? 'text-[var(--blue-vibrant-ink)]'
                            : 'text-[var(--blue-ink)]'
                        }`}
                      >
                        Blue Alliance
                      </span>
                      <span
                        className={`font-mono-num font-extrabold text-base ${
                          isOurBlue
                            ? 'text-[var(--blue-vibrant-ink)]'
                            : 'text-[var(--blue-ink)]'
                        }`}
                      >
                        {match.played && match.scores
                          ? `Final ${match.scores.blueTotal}`
                          : `Proj ${proj.blueProjected.total.toFixed(0)}`}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {match.blue.map((n) => renderTeamChip(n, 'blue'))}
                    </div>
                  </div>
                </div>

                {(match.scores?.redDetail || match.scores?.blueDetail) && (
                  <div className="px-4 py-2.5 bg-[var(--bg-subtle)]/70 border-t border-[var(--border-hairline)] space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num">
                      <div className="flex flex-wrap items-center gap-3 text-[var(--text-secondary)]">
                        {(match.scores.redDetail?.autoLeavePoints !== undefined ||
                          match.scores.blueDetail?.autoLeavePoints !== undefined) && (
                          <span>
                            Leave:{' '}
                            <strong className="text-[var(--red-ink)]">
                              {match.scores.redDetail?.autoLeavePoints ?? '—'}
                            </strong>
                            {' / '}
                            <strong className="text-[var(--blue-ink)]">
                              {match.scores.blueDetail?.autoLeavePoints ?? '—'}
                            </strong>
                          </span>
                        )}
                        {(match.scores.redDetail?.dcParkPoints !== undefined ||
                          match.scores.blueDetail?.dcParkPoints !== undefined) && (
                          <span>
                            Park/Base:{' '}
                            <strong className="text-[var(--red-ink)]">
                              {match.scores.redDetail?.dcParkPoints ?? '—'}
                            </strong>
                            {' / '}
                            <strong className="text-[var(--blue-ink)]">
                              {match.scores.blueDetail?.dcParkPoints ?? '—'}
                            </strong>
                          </span>
                        )}
                        {(match.scores.redDetail?.totalPointsNp !== undefined ||
                          match.scores.blueDetail?.totalPointsNp !== undefined) && (
                          <span>
                            NP:{' '}
                            <strong className="text-[var(--red-ink)]">
                              {match.scores.redDetail?.totalPointsNp ?? '—'}
                            </strong>
                            {' / '}
                            <strong className="text-[var(--blue-ink)]">
                              {match.scores.blueDetail?.totalPointsNp ?? '—'}
                            </strong>
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedMatchKeys((prev) => ({
                            ...prev,
                            [match.matchKey]: !prev[match.matchKey],
                          }))
                        }
                        className="text-[var(--accent-orange)] hover:underline inline-flex items-center gap-1"
                      >
                        {expandedMatchKeys[match.matchKey] ? (
                          <CaretDown size={11} weight="bold" />
                        ) : (
                          <CaretRight size={11} weight="bold" />
                        )}
                        <span>
                          {expandedMatchKeys[match.matchKey]
                            ? 'Hide Details'
                            : 'Detailed Breakdown'}
                        </span>
                      </button>
                    </div>
                    {expandedMatchKeys[match.matchKey] && (
                      <MatchDetailBreakdown
                        match={match}
                        observation={observations[match.matchKey]}
                        onSelectTeam={onSelectTeam}
                      />
                    )}
                  </div>
                )}

                {brief && (
                  <div className="px-4 py-3.5 bg-[var(--bg-subtle)] border-t border-[var(--border-hairline)] text-xs space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] font-mono-num text-[var(--accent-orange)]">
                      <span>
                        AI Strategy Card · {formatVendorLabel(brief.vendor)} ({brief.model})
                      </span>
                      <span className="text-[var(--text-muted)]">
                        Cached offline · {new Date(brief.createdAt).toLocaleTimeString()}
                      </span>
                    </div>
                    <MarkdownRenderer
                      content={brief.content}
                      size="xs"
                      validTeamSet={validTeamSet}
                      onSelectTeam={onSelectTeam}
                    />
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Right-Click Context Menu for Qualifier Matches */}
      {contextMenu && (
        <div
          ref={menuRef}
          role="menu"
          style={{ left: contextMenu.x, top: contextMenu.y, width: 265 }}
          className="fixed z-50 bg-[var(--bg-surface)] border border-[var(--border-strong)] rounded-[8px] shadow-2xl py-1.5 text-xs overflow-hidden"
        >
          <div className="px-3 py-1.5 border-b border-[var(--border-hairline)] flex items-center justify-between">
            <span className="font-mono-num font-bold text-[var(--accent-orange)]">
              {contextMenu.match.label} · BioBuzz
            </span>
            <span className="text-[10px] font-mono-num text-[var(--text-muted)]">
              Qualifier Menu
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setEditingModal({
                match: contextMenu.match,
                initialTab: 'alliance',
              });
              setContextMenu(null);
            }}
            className="w-full px-3 py-2 text-left hover:bg-[var(--bg-hover)] flex items-center gap-2 font-medium"
          >
            <NotePencil size={14} weight="bold" className="text-[var(--accent-orange)]" />
            Log Granular Match Data...
          </button>

          <div className="px-2 py-1 grid grid-cols-2 gap-1.5 border-y border-[var(--border-hairline)] bg-[var(--bg-subtle)]/60">
            <button
              type="button"
              onClick={() => quickIncrementHiveTip(contextMenu.match, 'red')}
              className="px-2 py-1.5 rounded-[4px] bg-[var(--red-fill)] text-[var(--red-ink)] border border-[var(--red-border)] hover:brightness-110 font-mono-num text-[11px] font-semibold inline-flex items-center justify-center gap-1"
            >
              <PlusCircle size={12} weight="bold" />
              Red Tip ({observations[contextMenu.match.matchKey]?.redHiveTips ?? 0})
            </button>
            <button
              type="button"
              onClick={() => quickIncrementHiveTip(contextMenu.match, 'blue')}
              className="px-2 py-1.5 rounded-[4px] bg-[var(--blue-fill)] text-[var(--blue-ink)] border border-[var(--blue-border)] hover:brightness-110 font-mono-num text-[11px] font-semibold inline-flex items-center justify-center gap-1"
            >
              <PlusCircle size={12} weight="bold" />
              Blue Tip ({observations[contextMenu.match.matchKey]?.blueHiveTips ?? 0})
            </button>
          </div>

          <div className="px-3 pt-1.5 pb-0.5 text-[11px] font-sans font-medium text-[var(--text-muted)]">
            Scout Individual Robot
          </div>
          {contextMenu.match.red.map((num) => (
            <button
              key={`cm-r-${num}`}
              type="button"
              onClick={() => {
                setEditingModal({ match: contextMenu.match, initialTab: num });
                setContextMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] flex items-center justify-between"
            >
              <span className="font-mono-num">
                <span className="text-[var(--red-ink)] mr-1.5 font-semibold">Red</span>
                #{num}
              </span>
              <span className="text-[11px] text-[var(--text-muted)] truncate max-w-[130px]">
                {teamMap.get(num)?.name ?? 'Robot'}
              </span>
            </button>
          ))}
          {contextMenu.match.blue.map((num) => (
            <button
              key={`cm-b-${num}`}
              type="button"
              onClick={() => {
                setEditingModal({ match: contextMenu.match, initialTab: num });
                setContextMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] flex items-center justify-between"
            >
              <span className="font-mono-num">
                <span className="text-[var(--blue-ink)] mr-1.5 font-semibold">Blue</span>
                #{num}
              </span>
              <span className="text-[11px] text-[var(--text-muted)] truncate max-w-[130px]">
                {teamMap.get(num)?.name ?? 'Robot'}
              </span>
            </button>
          ))}

          <div className="border-t border-[var(--border-hairline)] mt-1 pt-1">
            {contextMenu.match.played && contextMenu.match.scores && (
              <button
                type="button"
                onClick={() => {
                  onSelectMatch(contextMenu.match.matchKey);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] flex items-center gap-2"
              >
                <Trophy size={13} weight="bold" className="text-[var(--accent-orange)]" />
                View Detailed Score Breakdown
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void handleGenerateBrief(contextMenu.proj);
                setContextMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] flex items-center gap-2"
            >
              <Sparkle size={13} weight="fill" className="text-[var(--accent-orange)]" />
              Generate AI Strategy Brief
            </button>

            {observations[contextMenu.match.matchKey] && (
              <button
                type="button"
                onClick={() => {
                  onDeleteMatchObservation(contextMenu.match.matchKey);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-hover)] text-[var(--red-ink)] flex items-center gap-2"
              >
                <Trash size={13} weight="bold" />
                Clear Saved Observation
              </button>
            )}
          </div>
        </div>
      )}

      {/* Granular BIOBUZZ Scouting Modal */}
      <MatchScoutingModal
        match={editingModal?.match ?? null}
        existing={
          editingModal ? observations[editingModal.match.matchKey] : undefined
        }
        initialTab={editingModal?.initialTab ?? 'alliance'}
        teamMap={teamMap}
        ourTeamNumber={snapshot.ourTeamNumber}
        pitDbOnline={pitDbOnline}
        scoutName={scoutName}
        onChangeScoutName={onChangeScoutName}
        onSave={onSaveMatchObservation}
        onDelete={onDeleteMatchObservation}
        onClose={() => setEditingModal(null)}
      />
    </div>
  );
};
