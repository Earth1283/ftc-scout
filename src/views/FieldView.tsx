import React from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowsClockwise,
  Binoculars,
  Check,
  MagnifyingGlass,
  Warning,
} from '@phosphor-icons/react';
import {
  effectiveTotalOpr,
  type FieldBenchmarks,
  type UpcomingTeamRelations,
} from '../core/analytics';
import { TeamHoverTooltip } from '../components/TeamHoverTooltip';
import { capitalizeLabel, formatVendorLabel } from '../utils/formatters';
import type {
  CanonicalTeam,
  PitNote,
  ScoutingStatsMode,
  ScoutSnapshot,
  VendorId,
} from '../core/types';

interface FieldViewProps {
  snapshot: ScoutSnapshot;
  benchmarks: FieldBenchmarks;
  statsMode: ScoutingStatsMode;
  onChangeStatsMode: (mode: ScoutingStatsMode) => void;
  playedMatchCount: number;
  pitDbOnline?: boolean;
  pitDbJournalMode?: string;
  pitSyncing?: boolean;
  pitLastSyncedAt?: string | null;
  scoutName?: string;
  onChangeScoutName?: (name: string) => void;
  onSyncPitNotes?: () => void;
  upcomingRelations: UpcomingTeamRelations;
  onSelectTeam: (teamNumber: number) => void;
  onSavePitNotes: (teamNumber: number, pitNotes: PitNote) => void;
}

type SortKey =
  | 'rank'
  | 'teamNumber'
  | 'avgRp'
  | 'totalOpr'
  | 'matchOpr'
  | 'ccwm'
  | 'autoOpr'
  | 'teleopOpr'
  | 'endgameOpr'
  | 'priorCount';

export const FieldView: React.FC<FieldViewProps> = ({
  snapshot,
  benchmarks,
  statsMode,
  onChangeStatsMode,
  playedMatchCount,
  pitDbOnline = false,
  pitDbJournalMode = 'wal',
  pitSyncing = false,
  pitLastSyncedAt = null,
  scoutName = '',
  onChangeScoutName,
  onSyncPitNotes,
  upcomingRelations,
  onSelectTeam,
  onSavePitNotes,
}) => {
  const [subTab, setSubTab] = React.useState<'all' | 'pit'>('all');
  const [search, setSearch] = React.useState('');
  const [sortKey, setSortKey] = React.useState<SortKey>('totalOpr');
  const [sortDir, setSortDir] = React.useState<'asc' | 'desc'>('desc');
  const [page, setPage] = React.useState(1);
  const [showAllRows, setShowAllRows] = React.useState(false);
  const [inlineDrafts, setInlineDrafts] = React.useState<Record<number, string>>({});
  const [savedTeam, setSavedTeam] = React.useState<number | null>(null);

  React.useEffect(() => {
    setPage(1);
  }, [search, sortKey, sortDir, snapshot.id]);

  const ourTeam = snapshot.teams.find(
    (t) => t.teamNumber === snapshot.ourTeamNumber,
  );

  const maxOprInField = React.useMemo(
    () => Math.max(40, ...snapshot.teams.map((t) => effectiveTotalOpr(t))),
    [snapshot.teams],
  );

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'rank' || key === 'teamNumber' ? 'asc' : 'desc');
    }
  };

  const pitList = React.useMemo(() => {
    return snapshot.teams
      .filter((t) => {
        const a = benchmarks.byTeam[t.teamNumber];
        return a && (a.pitPriority === 'high' || a.pitPriority === 'medium');
      })
      .sort((a, b) => {
        const pa = benchmarks.byTeam[a.teamNumber]?.pitPriority === 'high' ? 0 : 1;
        const pb = benchmarks.byTeam[b.teamNumber]?.pitPriority === 'high' ? 0 : 1;
        if (pa !== pb) return pa - pb;
        return a.teamNumber - b.teamNumber;
      });
  }, [snapshot.teams, benchmarks]);

  const filteredTeams = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = snapshot.teams.filter((t) => {
      if (!q) return true;
      return (
        String(t.teamNumber).includes(q) ||
        t.name.toLowerCase().includes(q) ||
        t.location.toLowerCase().includes(q)
      );
    });

    const getVal = (t: CanonicalTeam): number => {
      switch (sortKey) {
        case 'rank':
          return t.stats.eventRank ?? 9999;
        case 'teamNumber':
          return t.teamNumber;
        case 'avgRp':
          return (
            t.rpSummary?.officialRankingScore ??
            t.rpSummary?.avgRp ??
            -1
          );
        case 'totalOpr':
          return effectiveTotalOpr(t);
        case 'matchOpr':
          return t.matchAggregates?.opr ?? -999;
        case 'ccwm':
          return t.matchAggregates?.ccwm ?? -999;
        case 'autoOpr':
          return t.stats.autoOpr ?? -1;
        case 'teleopOpr':
          return t.stats.teleopOpr ?? -1;
        case 'endgameOpr':
          return t.stats.endgameOpr ?? -1;
        case 'priorCount':
          return t.priorEvents.length;
      }
    };

    return [...list].sort((a, b) => {
      const diff = getVal(a) - getVal(b);
      return sortDir === 'asc' ? diff : -diff;
    });
  }, [snapshot.teams, search, sortKey, sortDir]);

  const SortIcon: React.FC<{ col: SortKey }> = ({ col }) => {
    if (sortKey !== col) return null;
    return sortDir === 'asc' ? (
      <ArrowUp size={11} weight="bold" className="inline ml-0.5 text-[var(--accent-orange)]" />
    ) : (
      <ArrowDown size={11} weight="bold" className="inline ml-0.5 text-[var(--accent-orange)]" />
    );
  };

  return (
    <div className="space-y-5">
      {/* Telemetry Benchmark Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="surface-card-strong p-4 border-l-2 border-l-[var(--accent-orange)]">
          <div className="text-xs font-mono-num text-[var(--accent-orange)] font-semibold">
            Our Team #{snapshot.ourTeamNumber}
          </div>
          <div className="font-display font-extrabold text-3xl mt-1 font-mono-num">
            {ourTeam ? effectiveTotalOpr(ourTeam).toFixed(1) : '—'}
            <span className="text-xs font-normal text-[var(--text-muted)] ml-1.5">
              OPR
            </span>
          </div>
          <div className="text-xs font-mono-num text-[var(--text-secondary)] mt-0.5">
            {ourTeam?.stats.eventRank ? `Event Rank #${ourTeam.stats.eventRank}` : 'Pre-event baseline'}
          </div>
        </div>

        <div className="surface-card p-4">
          <div className="text-xs text-[var(--text-muted)]">Auto vs Median</div>
          <div className="font-display font-bold text-xl mt-1 font-mono-num">
            {ourTeam?.stats.autoOpr?.toFixed(1) ?? '—'}
            <span className="text-[11px] font-normal text-[var(--text-muted)] ml-1.5">
              / {benchmarks.medianAutoOpr.toFixed(1)}
            </span>
          </div>
          <div className="text-xs font-mono-num text-[var(--text-secondary)] mt-0.5">
            {ourTeam
              ? `${benchmarks.byTeam[ourTeam.teamNumber]?.autoPercentile ?? 0}th percentile`
              : '—'}
          </div>
        </div>

        <div className="surface-card p-4">
          <div className="text-xs text-[var(--text-muted)]">TeleOp vs Median</div>
          <div className="font-display font-bold text-xl mt-1 font-mono-num">
            {ourTeam?.stats.teleopOpr?.toFixed(1) ?? '—'}
            <span className="text-[11px] font-normal text-[var(--text-muted)] ml-1.5">
              / {benchmarks.medianTeleopOpr.toFixed(1)}
            </span>
          </div>
          <div className="text-xs font-mono-num text-[var(--text-secondary)] mt-0.5">
            {ourTeam
              ? `${benchmarks.byTeam[ourTeam.teamNumber]?.teleopPercentile ?? 0}th percentile`
              : '—'}
          </div>
        </div>

        <div className="surface-card p-4">
          <div className="text-xs text-[var(--text-muted)]">Endgame vs Median</div>
          <div className="font-display font-bold text-xl mt-1 font-mono-num">
            {ourTeam?.stats.endgameOpr?.toFixed(1) ?? '—'}
            <span className="text-[11px] font-normal text-[var(--text-muted)] ml-1.5">
              / {benchmarks.medianEndgameOpr.toFixed(1)}
            </span>
          </div>
          <div className="text-xs font-mono-num text-[var(--text-secondary)] mt-0.5">
            {ourTeam
              ? `${benchmarks.byTeam[ourTeam.teamNumber]?.endgamePercentile ?? 0}th percentile`
              : '—'}
          </div>
        </div>

        <div className="surface-card p-4 col-span-2 lg:col-span-1">
          <div className="text-xs text-[var(--text-muted)]">Top-4 Seed Cutoff</div>
          <div className="font-display font-bold text-2xl mt-1 font-mono-num">
            {benchmarks.top4CutoffOpr.toFixed(1)}
            <span className="text-xs font-normal text-[var(--text-muted)] ml-1">
              OPR
            </span>
          </div>
          <div className="text-xs font-mono-num text-[var(--warn-ink)] mt-0.5">
            {pitList.filter((t) => benchmarks.byTeam[t.teamNumber]?.pitPriority === 'high').length}{' '}
            high-priority pit targets
          </div>
        </div>
      </section>

      {/* Sub-tabs + Stats Source + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-[6px] p-1 gap-1">
            <button
              type="button"
              onClick={() => setSubTab('all')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-[4px] transition-colors ${
                subTab === 'all'
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
              }`}
            >
              Full Field ({snapshot.teams.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('pit')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-[4px] inline-flex items-center gap-1.5 transition-colors ${
                subTab === 'pit'
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
              }`}
            >
              <Binoculars size={14} weight="bold" />
              Pit Hit-List ({pitList.length})
            </button>
          </div>

          {playedMatchCount > 0 && (
            <div className="inline-flex border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-[6px] p-1 gap-1">
              <button
                type="button"
                onClick={() => onChangeStatsMode('blended')}
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-[4px] transition-colors ${
                  statsMode === 'blended'
                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                    : 'text-[var(--text-secondary)] border border-transparent hover:text-[var(--text-primary)]'
                }`}
              >
                Blended
              </button>
              <button
                type="button"
                onClick={() => onChangeStatsMode('matches')}
                className={`px-2.5 py-1.5 text-xs font-semibold rounded-[4px] transition-colors ${
                  statsMode === 'matches'
                    ? 'bg-[var(--accent-orange-soft)] text-[var(--accent-orange)] border border-[var(--accent-orange-border)]'
                    : 'text-[var(--text-secondary)] border border-transparent hover:text-[var(--text-primary)]'
                }`}
              >
                Event Matches Only
              </button>
            </div>
          )}

          {snapshot.eventMeta.liveAuthority === 'first' ? (
            <span className="px-2.5 py-1 text-[11px] font-mono-num bg-[var(--ok-fill)] text-[var(--ok-ink)] border border-[var(--ok-border)] rounded-[4px]">
              Live · FIRST Official
            </span>
          ) : (
            snapshot.eventMeta.ongoing && (
              <span className="px-2.5 py-1 text-[11px] font-mono-num bg-[var(--warn-fill)] text-[var(--warn-ink)] border border-[var(--warn-border)] rounded-[4px]">
                Live · Enable FIRST API
              </span>
            )
          )}
        </div>

        {subTab === 'all' && (
          <div className="relative w-full sm:w-72">
            <MagnifyingGlass
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter team #, name, or city..."
              className="input-field w-full h-9 pl-8 pr-3 text-xs"
            />
          </div>
        )}
      </div>

      {/* Full Field Table */}
      {subTab === 'all' ? (
        <div className="surface-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] text-[11px] font-sans font-medium text-[var(--text-muted)]">
                  <th
                    onClick={() => toggleSort('rank')}
                    className="py-3 px-3.5 text-left font-medium cursor-pointer select-none hover:text-[var(--text-primary)]"
                  >
                    Rk <SortIcon col="rank" />
                  </th>
                  <th
                    onClick={() => toggleSort('teamNumber')}
                    className="py-3 px-3.5 text-left font-medium cursor-pointer select-none hover:text-[var(--text-primary)]"
                  >
                    Team <SortIcon col="teamNumber" />
                  </th>
                  <th
                    onClick={() => toggleSort('avgRp')}
                    className="py-3 px-3 text-right font-medium cursor-pointer select-none hover:text-[var(--text-primary)]"
                  >
                    Avg RP <SortIcon col="avgRp" />
                  </th>
                  <th
                    onClick={() => toggleSort('totalOpr')}
                    className="py-3 px-3.5 text-right font-medium cursor-pointer select-none hover:text-[var(--text-primary)]"
                  >
                    Total OPR <SortIcon col="totalOpr" />
                  </th>
                  {playedMatchCount > 0 && (
                    <>
                      <th className="py-3 px-3 text-center font-medium">W-L-T</th>
                      <th
                        onClick={() => toggleSort('matchOpr')}
                        className="py-3 px-3 text-right font-medium cursor-pointer select-none hover:text-[var(--text-primary)]"
                      >
                        Ev OPR <SortIcon col="matchOpr" />
                      </th>
                      <th
                        onClick={() => toggleSort('ccwm')}
                        className="py-3 px-3 text-right font-medium cursor-pointer select-none hover:text-[var(--text-primary)]"
                      >
                        CCWM <SortIcon col="ccwm" />
                      </th>
                    </>
                  )}
                  <th
                    onClick={() => toggleSort('autoOpr')}
                    className="py-3 px-3.5 text-right font-medium cursor-pointer select-none hover:text-[var(--text-primary)]"
                  >
                    Auto <SortIcon col="autoOpr" />
                  </th>
                  <th
                    onClick={() => toggleSort('teleopOpr')}
                    className="py-3 px-3.5 text-right font-medium cursor-pointer select-none hover:text-[var(--text-primary)]"
                  >
                    TeleOp <SortIcon col="teleopOpr" />
                  </th>
                  <th
                    onClick={() => toggleSort('endgameOpr')}
                    className="py-3 px-3.5 text-right font-medium cursor-pointer select-none hover:text-[var(--text-primary)]"
                  >
                    Endgame <SortIcon col="endgameOpr" />
                  </th>
                  <th
                    onClick={() => toggleSort('priorCount')}
                    className="py-3 px-3.5 text-center font-medium cursor-pointer select-none hover:text-[var(--text-primary)]"
                  >
                    Prior <SortIcon col="priorCount" />
                  </th>
                  <th className="py-3 px-3.5 text-left font-medium">Sources & Flags</th>
                </tr>
              </thead>
              <tbody>
                {(showAllRows
                  ? filteredTeams
                  : filteredTeams.slice((page - 1) * 100, page * 100)
                ).map((team) => {
                  const isUs = team.teamNumber === snapshot.ourTeamNumber;
                  const tot = effectiveTotalOpr(team);
                  const barW = Math.min(100, Math.round((tot / maxOprInField) * 100));
                  const a = benchmarks.byTeam[team.teamNumber];
                  const vendors = Object.keys(team.provenance) as VendorId[];

                  return (
                    <tr
                      key={team.teamNumber}
                      onClick={() => onSelectTeam(team.teamNumber)}
                      className={`border-b border-[var(--border-hairline)] last:border-b-0 cursor-pointer transition-colors ${
                        isUs
                          ? 'bg-[var(--accent-orange-soft)] hover:bg-[var(--accent-orange-soft)]'
                          : 'hover:bg-[var(--bg-hover)]/70'
                      }`}
                    >
                      <td className="py-3 px-3.5 font-mono-num text-[var(--text-muted)]">
                        {team.stats.eventRank ?? '—'}
                      </td>
                      <td className="py-3 px-3.5">
                        <TeamHoverTooltip
                          team={team}
                          teamNumber={team.teamNumber}
                          isOurTeam={isUs}
                          upcomingOpponentMatches={
                            upcomingRelations.opponents[team.teamNumber]
                          }
                          upcomingPartnerMatches={
                            upcomingRelations.partners[team.teamNumber]
                          }
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono-num font-bold text-sm text-[var(--text-primary)]">
                              {team.teamNumber}
                            </span>
                            <span className="font-medium text-[var(--text-primary)] truncate max-w-[180px]">
                              {team.name}
                            </span>
                            {isUs && (
                              <span className="px-1.5 py-0.5 text-[10px] font-sans font-semibold bg-[var(--accent-orange)] text-white rounded-[4px]">
                                Us
                              </span>
                            )}
                            {!isUs &&
                              (upcomingRelations.opponents[team.teamNumber]
                                ?.length ?? 0) > 0 && (
                                <span className="px-1.5 py-0.5 text-[10px] font-sans font-semibold bg-[var(--red-vibrant-fill)] text-[var(--red-vibrant-ink)] border border-[var(--red-vibrant-border)] rounded-[4px]">
                                  Opp
                                </span>
                              )}
                          </div>
                        </TeamHoverTooltip>
                      </td>
                      <td className="py-3 px-3 text-right font-mono-num whitespace-nowrap">
                        {(() => {
                          const rp = team.rpSummary;
                          const val = rp?.officialRankingScore ?? rp?.avgRp ?? null;
                          if (val === null) return <span className="text-[var(--text-muted)]">—</span>;
                          return (
                            <div className="inline-flex flex-col items-end">
                              <span className="text-sm font-bold text-[var(--text-primary)]">
                                {val.toFixed(2)}
                              </span>
                              {rp && rp.totalRp > 0 && (
                                <span className="text-[10px] text-[var(--text-muted)]">
                                  {rp.totalRp} RP{rp.bonusRp > 0 ? ` (+${rp.bonusRp})` : ''}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono-num">
                        <div className="inline-flex flex-col items-end gap-1">
                          <span className="inline-flex items-center gap-1 text-sm font-extrabold text-[var(--text-primary)]">
                            {tot > 0 ? tot.toFixed(1) : '—'}
                            {team.matchAggregates?.recentTrend !== null &&
                              team.matchAggregates?.recentTrend !== undefined &&
                              Math.abs(team.matchAggregates.recentTrend) >= 8 && (
                                <span
                                  aria-label={`Recent match trend: ${team.matchAggregates.recentTrend >= 0 ? '+' : ''}${team.matchAggregates.recentTrend} pts`}
                                  className={`text-[10px] font-semibold ${
                                    team.matchAggregates.recentTrend > 0
                                      ? 'text-[var(--ok-ink)]'
                                      : 'text-[var(--warn-ink)]'
                                  }`}
                                >
                                  {team.matchAggregates.recentTrend > 0 ? '▲' : '▼'}
                                </span>
                              )}
                          </span>
                          {tot > 0 && (
                            <span className="w-16 h-1 bg-[var(--bg-subtle)] rounded-full overflow-hidden block">
                              <span
                                className="h-full bg-[var(--accent-orange)] block"
                                style={{ width: `${barW}%` }}
                              />
                            </span>
                          )}
                        </div>
                      </td>
                      {playedMatchCount > 0 && (
                        <>
                          <td className="py-3 px-3 text-center font-mono-num text-[var(--text-secondary)] whitespace-nowrap">
                            {team.stats.matchesPlayed > 0
                              ? `${team.stats.wins}-${team.stats.losses}-${team.stats.ties}`
                              : '—'}
                          </td>
                          <td className="py-3 px-3 text-right font-mono-num font-semibold text-[var(--text-primary)]">
                            {team.matchAggregates?.opr !== null &&
                            team.matchAggregates?.opr !== undefined
                              ? team.matchAggregates.opr.toFixed(1)
                              : '—'}
                          </td>
                          <td
                            className={`py-3 px-3 text-right font-mono-num font-semibold ${
                              (team.matchAggregates?.ccwm ?? 0) > 0
                                ? 'text-[var(--ok-ink)]'
                                : (team.matchAggregates?.ccwm ?? 0) < 0
                                  ? 'text-[var(--red-ink)]'
                                  : 'text-[var(--text-muted)]'
                            }`}
                          >
                            {team.matchAggregates?.ccwm !== null &&
                            team.matchAggregates?.ccwm !== undefined
                              ? `${team.matchAggregates.ccwm >= 0 ? '+' : ''}${team.matchAggregates.ccwm.toFixed(1)}`
                              : '—'}
                          </td>
                        </>
                      )}
                      <td className="py-3 px-3.5 text-right font-mono-num text-[var(--text-secondary)]">
                        {team.stats.autoOpr !== null ? team.stats.autoOpr.toFixed(1) : '—'}
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono-num text-[var(--text-secondary)]">
                        {team.stats.teleopOpr !== null ? team.stats.teleopOpr.toFixed(1) : '—'}
                      </td>
                      <td className="py-3 px-3.5 text-right font-mono-num text-[var(--text-secondary)]">
                        {team.stats.endgameOpr !== null ? team.stats.endgameOpr.toFixed(1) : '—'}
                      </td>
                      <td className="py-3 px-3.5 text-center font-mono-num text-[var(--text-secondary)]">
                        {team.priorEvents.length}
                      </td>
                      <td className="py-3 px-3.5">
                        <div className="flex flex-wrap items-center gap-1">
                          {vendors.map((v) => (
                            <span
                              key={v}
                              className="px-1.5 py-0.5 text-[10px] font-mono-num bg-[var(--bg-subtle)]/70 text-[var(--text-muted)] border border-transparent rounded-[4px]"
                            >
                              {formatVendorLabel(v)}
                            </span>
                          ))}
                          {a?.pitPriority === 'high' && (
                            <span className="px-1.5 py-0.5 text-[10px] font-mono-num bg-[var(--warn-fill)] text-[var(--warn-ink)] border border-[var(--warn-border)] rounded-[4px]">
                              Scout Pit
                            </span>
                          )}
                          {team.conflicts.length > 0 && (
                            <span
                              aria-label={team.conflicts.map((c) => c.message).join(' ')}
                              className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono-num bg-[var(--red-fill)] text-[var(--red-ink)] border border-[var(--red-border)] rounded-[4px]"
                            >
                              <Warning size={10} weight="bold" />
                              Conflict
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {filteredTeams.length > 100 && (
            <div className="px-4 py-3 bg-[var(--bg-subtle)] border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-xs font-mono-num">
              <span className="text-[var(--text-secondary)]">
                Showing {showAllRows ? 1 : (page - 1) * 100 + 1}–
                {showAllRows
                  ? filteredTeams.length
                  : Math.min(page * 100, filteredTeams.length)}{' '}
                of {filteredTeams.length} teams
              </span>
              <div className="flex items-center gap-2">
                {filteredTeams.length <= 500 && (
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
                      Page {page} / {Math.ceil(filteredTeams.length / 100)}
                    </span>
                    <button
                      type="button"
                      disabled={page >= Math.ceil(filteredTeams.length / 100)}
                      onClick={() =>
                        setPage((p) =>
                          Math.min(Math.ceil(filteredTeams.length / 100), p + 1),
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
      ) : (
        <div className="space-y-3.5">
          {/* Shared SQLite-WAL Pit Sync Status Strip */}
          <div className="surface-card-strong p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <span
                className={`px-2.5 py-1 font-mono-num text-[11px] rounded-[4px] border inline-flex items-center gap-1.5 ${
                  pitDbOnline
                    ? 'bg-[var(--ok-fill)] text-[var(--ok-ink)] border-[var(--ok-border)]'
                    : 'bg-[var(--warn-fill)] text-[var(--warn-ink)] border-[var(--warn-border)]'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${
                    pitDbOnline ? 'bg-[var(--ok-ink)]' : 'bg-[var(--warn-ink)]'
                  }`}
                />
                {pitDbOnline
                  ? `Shared SQLite-${pitDbJournalMode.toUpperCase()} Online`
                  : 'Offline Mode (Local IndexedDB)'}
              </span>
              {pitLastSyncedAt && (
                <span className="text-[11px] font-mono-num text-[var(--text-muted)]">
                  Synced {new Date(pitLastSyncedAt).toLocaleTimeString()}
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={scoutName}
                onChange={(e) => onChangeScoutName?.(e.target.value)}
                placeholder="Your Scout Name (e.g. Alex)"
                className="input-field h-8 px-2.5 text-xs w-48"
              />
              {onSyncPitNotes && (
                <button
                  type="button"
                  disabled={!pitDbOnline || pitSyncing}
                  onClick={onSyncPitNotes}
                  className="btn-ghost h-8 px-3 text-xs inline-flex items-center gap-1.5"
                >
                  <ArrowsClockwise
                    size={13}
                    weight="bold"
                    className={pitSyncing ? 'animate-spin' : ''}
                  />
                  <span>{pitSyncing ? 'Syncing...' : 'Sync Team Notes'}</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {pitList.length === 0 ? (
              <div className="surface-card p-6 text-xs text-[var(--text-muted)] md:col-span-2">
                Every attending team has prior season data and pit notes recorded.
              </div>
            ) : (
              pitList.map((team) => {
                const a = benchmarks.byTeam[team.teamNumber];
                const draftText =
                  inlineDrafts[team.teamNumber] ?? team.pitNotes.text ?? '';
                return (
                  <div
                    key={team.teamNumber}
                    className="surface-card p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onSelectTeam(team.teamNumber)}
                          className="text-left hover:text-[var(--accent-orange)] transition-colors"
                        >
                          <span className="font-mono-num font-extrabold text-xl mr-2">
                            #{team.teamNumber}
                          </span>
                          <span className="font-semibold text-sm">{team.name}</span>
                        </button>
                        <span
                          className={`px-2 py-0.5 text-[10px] font-mono-num rounded-[4px] border ${
                            a?.pitPriority === 'high'
                              ? 'bg-[var(--warn-fill)] text-[var(--warn-ink)] border-[var(--warn-border)]'
                              : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                          }`}
                        >
                          {capitalizeLabel(a?.pitPriority ?? '')} priority
                        </span>
                      </div>

                      <ul className="text-xs text-[var(--text-secondary)] space-y-1">
                        {(a?.pitReasons ?? []).map((r, i) => (
                          <li key={i}>• {r}</li>
                        ))}
                      </ul>

                      {team.pitNotes.author && (
                        <div className="text-[11px] font-mono-num text-[var(--text-muted)]">
                          Last note by {team.pitNotes.author}
                        </div>
                      )}
                    </div>

                    <div className="flex gap-2 pt-1">
                      <input
                        type="text"
                        value={draftText}
                        onChange={(e) =>
                          setInlineDrafts((p) => ({
                            ...p,
                            [team.teamNumber]: e.target.value,
                          }))
                        }
                        placeholder="Quick pit note (drivetrain, auto, climb)..."
                        className="input-field flex-1 h-8 px-2.5 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          onSavePitNotes(team.teamNumber, {
                            ...team.pitNotes,
                            text: draftText,
                            author:
                              scoutName.trim() || team.pitNotes.author || '',
                            updatedAt: new Date().toISOString(),
                          });
                          setSavedTeam(team.teamNumber);
                          setTimeout(() => setSavedTeam(null), 1500);
                        }}
                        className="btn-primary h-8 px-3 text-xs inline-flex items-center gap-1"
                      >
                        {savedTeam === team.teamNumber ? (
                          <>
                            <Check size={13} weight="bold" /> Saved
                          </>
                        ) : (
                          'Save'
                        )}
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
};
