import React from 'react';
import {
  ArrowsClockwise,
  ArrowSquareOut,
  CalendarBlank,
  CaretDown,
  CaretRight,
  Check,
  ClockCounterClockwise,
  Database,
  FilmStrip,
  FloppyDisk,
  Trophy,
  Warning,
  X,
} from '@phosphor-icons/react';
import type {
  CanonicalMatch,
  CanonicalTeam,
  MatchScoutingObservation,
  PitNote,
  PitNoteRevision,
  TeamCareerHistory,
  TeamMatchScoutingEntry,
  VendorId,
  VendorVault,
} from '../core/types';
import { getCachedValue, setCachedValue } from '../storage/db';
import { fetchPitNoteRevisions } from '../storage/pitNotesSync';
import {
  fetchFtcScoutTeamCareer,
  FTC_SEASON_NAMES,
} from '../vendors/data/ftcscout';
import { getYoutubeFallbackLink } from '../vendors/media/youtube';
import { getTeamMatchLeaveParkSummary } from '../core/matchDetail';
import { MatchDetailBreakdown } from './MatchDetailBreakdown';

const CAREER_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

interface TeamDetailDrawerProps {
  team: CanonicalTeam | null;
  ourTeam: CanonicalTeam | undefined;
  matches?: CanonicalMatch[];
  matchObservations?: Record<string, MatchScoutingObservation>;
  season: number;
  eventCode?: string;
  pitDbOnline?: boolean;
  scoutName?: string;
  onChangeScoutName?: (name: string) => void;
  vault: VendorVault;
  isOnline: boolean;
  canEditPitNotes?: boolean;
  onClose: () => void;
  onSelectMatch?: (matchKey: string) => void;
  onSavePitNotes: (teamNumber: number, pitNotes: PitNote) => void;
}

export const TeamDetailDrawer: React.FC<TeamDetailDrawerProps> = ({
  team,
  ourTeam,
  matches = [],
  matchObservations = {},
  season,
  eventCode,
  pitDbOnline = false,
  scoutName = '',
  onChangeScoutName,
  vault,
  isOnline,
  canEditPitNotes = true,
  onClose,
  onSelectMatch,
  onSavePitNotes,
}) => {
  const [draft, setDraft] = React.useState<PitNote | null>(null);
  const [expandedMatchKey, setExpandedMatchKey] = React.useState<string | null>(null);
  const [tagInput, setTagInput] = React.useState('');
  const [savedFlag, setSavedFlag] = React.useState(false);
  const [revisions, setRevisions] = React.useState<PitNoteRevision[]>([]);
  const [revisionsLoading, setRevisionsLoading] = React.useState(false);

  const [career, setCareer] = React.useState<TeamCareerHistory | null>(null);
  const [careerLoading, setCareerLoading] = React.useState(false);
  const [careerError, setCareerError] = React.useState<string | null>(null);
  const [expandedSeasons, setExpandedSeasons] = React.useState<
    Record<number, boolean>
  >({});

  React.useEffect(() => {
    if (team) {
      setDraft({ ...team.pitNotes });
      setTagInput(team.pitNotes.tags.join(', '));
      setSavedFlag(false);
      setExpandedSeasons({ [season]: true });
      setExpandedMatchKey(null);
    } else {
      setDraft(null);
      setCareer(null);
      setCareerError(null);
    }
  }, [team, season]);

  const loadCareer = React.useCallback(
    async (teamNumber: number, forceRefresh: boolean, signal?: AbortSignal) => {
      const cacheKey = `ftcscout:career:${teamNumber}`;
      setCareerError(null);

      if (!forceRefresh) {
        const cached = await getCachedValue<TeamCareerHistory>(cacheKey);
        if (cached && !signal?.aborted) {
          setCareer(cached);
          if (cached.seasons.length > 0) {
            setExpandedSeasons((prev) => ({
              ...prev,
              [cached.seasons[0].season]: true,
            }));
          }
          return;
        }
      }

      if (!isOnline) {
        if (!signal?.aborted) setCareer(null);
        return;
      }

      setCareerLoading(true);
      try {
        const fetched = await fetchFtcScoutTeamCareer(
          teamNumber,
          vault.vendors.ftcscout,
          vault.globalProxyUrl,
          signal,
        );
        if (signal?.aborted) return;
        setCareer(fetched);
        if (fetched) {
          await setCachedValue(cacheKey, fetched, CAREER_CACHE_TTL_MS);
          if (fetched.seasons.length > 0) {
            setExpandedSeasons((prev) => ({
              ...prev,
              [fetched.seasons[0].season]: true,
            }));
          }
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setCareerError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!signal?.aborted) setCareerLoading(false);
      }
    },
    [isOnline, vault.vendors.ftcscout, vault.globalProxyUrl],
  );

  React.useEffect(() => {
    if (!team) return;
    setCareer(null);
    const controller = new AbortController();
    void loadCareer(team.teamNumber, false, controller.signal);
    return () => controller.abort();
  }, [team?.teamNumber, loadCareer]);

  const loadRevisions = React.useCallback(
    async (teamNumber: number, signal?: AbortSignal) => {
      if (!pitDbOnline || !eventCode) {
        setRevisions([]);
        return;
      }
      setRevisionsLoading(true);
      try {
        const list = await fetchPitNoteRevisions(
          season,
          eventCode,
          teamNumber,
          signal,
        );
        if (!signal?.aborted) setRevisions(list);
      } catch {
        if (!signal?.aborted) setRevisions([]);
      } finally {
        if (!signal?.aborted) setRevisionsLoading(false);
      }
    },
    [pitDbOnline, eventCode, season],
  );

  React.useEffect(() => {
    if (!team) {
      setRevisions([]);
      return;
    }
    const controller = new AbortController();
    void loadRevisions(team.teamNumber, controller.signal);
    return () => controller.abort();
  }, [team?.teamNumber, loadRevisions]);

  if (!team || !draft) return null;

  const isUs = ourTeam?.teamNumber === team.teamNumber;
  const fallbackYt = getYoutubeFallbackLink(team.teamNumber, season);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const tags = tagInput
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const nextNote: PitNote = {
      ...draft,
      tags,
      author: draft.author?.trim() || scoutName.trim() || '',
      updatedAt: new Date().toISOString(),
    };
    onSavePitNotes(team.teamNumber, nextNote);
    setDraft(nextNote);
    setSavedFlag(true);
    setTimeout(() => setSavedFlag(false), 1800);
    if (pitDbOnline && eventCode) {
      setTimeout(() => void loadRevisions(team.teamNumber), 350);
    }
  };

  const phaseRows: Array<{
    label: string;
    theirs: number | null;
    ours: number | null;
  }> = [
    { label: 'Total OPR', theirs: team.stats.totalOpr, ours: ourTeam?.stats.totalOpr ?? null },
    { label: 'Auto OPR', theirs: team.stats.autoOpr, ours: ourTeam?.stats.autoOpr ?? null },
    { label: 'TeleOp OPR', theirs: team.stats.teleopOpr, ours: ourTeam?.stats.teleopOpr ?? null },
    { label: 'Endgame OPR', theirs: team.stats.endgameOpr, ours: ourTeam?.stats.endgameOpr ?? null },
  ];

  const maxBar = Math.max(
    40,
    ...phaseRows.flatMap((r) => [r.theirs ?? 0, r.ours ?? 0]),
  );

  const effectiveRookieYear = career?.rookieYear ?? team.rookieYear;
  const yearsSinceJoined =
    effectiveRookieYear !== null
      ? Math.max(0, new Date().getFullYear() - effectiveRookieYear)
      : null;
  const peakCareerOpr = Math.max(
    40,
    ...(career?.seasons.map((s) => s.totalOpr ?? 0) ?? [0]),
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-sm">
      <div className="flex-1" onClick={onClose} aria-hidden="true" />
      <aside className="w-full max-w-2xl bg-[var(--bg-canvas)] border-l border-[var(--border-strong)] h-full overflow-y-auto drawer-enter flex flex-col">
        {/* Sticky Drawer Header */}
        <div className="sticky top-0 z-10 bg-[var(--bg-surface)]/95 backdrop-blur-md border-b border-[var(--border-hairline)] px-5 py-4 flex items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-num font-extrabold text-2xl leading-none">
                #{team.teamNumber}
              </span>
              {isUs && (
                <span className="px-2 py-0.5 text-[11px] font-mono-num bg-[var(--accent-orange-soft)] text-[var(--accent-orange)] border border-[var(--accent-orange-border)] rounded-[4px]">
                  Our Team
                </span>
              )}
              {effectiveRookieYear !== null && (
                <span className="px-2 py-0.5 text-[11px] font-mono-num bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--border-hairline)] rounded-[4px]">
                  Joined {effectiveRookieYear}
                </span>
              )}
              {team.stats.eventRank !== null && (
                <span className="px-2 py-0.5 text-[11px] font-mono-num bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-hairline)] rounded-[4px]">
                  Rank #{team.stats.eventRank}
                </span>
              )}
            </div>
            <h2 className="text-base font-semibold text-[var(--text-primary)] mt-1.5">
              {career?.name || team.name}
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              {career?.location || team.location || 'Location unavailable'}
              {career?.schoolName ? ` · ${career.schoolName}` : ''}
              {team.stats.matchesPlayed > 0
                ? ` · ${team.stats.wins}-${team.stats.losses}-${team.stats.ties}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close team dossier"
            className="btn-ghost p-2"
          >
            <X size={16} weight="bold" />
          </button>
        </div>

        <div className="p-5 space-y-5">
          {/* Multi-Season Career History */}
          <section className="surface-card-strong p-4 space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <ClockCounterClockwise size={15} weight="bold" className="text-[var(--accent-orange)]" />
                FTC Career & Season History
              </h3>
              <button
                type="button"
                disabled={careerLoading || !isOnline}
                onClick={() => void loadCareer(team.teamNumber, true)}
                className="btn-ghost h-7 px-2.5 text-xs inline-flex items-center gap-1"
              >
                <ArrowsClockwise
                  size={12}
                  weight="bold"
                  className={careerLoading ? 'animate-spin' : ''}
                />
                <span>{careerLoading ? 'Loading...' : 'Refresh'}</span>
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2.5 p-3 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[6px] font-mono-num">
              <div>
                <div className="text-[10px] text-[var(--text-muted)]">
                  Joined FTC
                </div>
                <div className="text-base font-bold mt-0.5">
                  {effectiveRookieYear ?? 'Unknown'}
                </div>
                {yearsSinceJoined !== null && (
                  <div className="text-[11px] text-[var(--text-muted)]">
                    {yearsSinceJoined === 0
                      ? 'Rookie Year'
                      : `${yearsSinceJoined} yr tenure`}
                  </div>
                )}
              </div>
              <div>
                <div className="text-[10px] text-[var(--text-muted)]">
                  Active Seasons
                </div>
                <div className="text-base font-bold mt-0.5">
                  {career ? career.seasons.length : '—'}
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  {career && career.seasons.length > 0
                    ? `${career.seasons[career.seasons.length - 1].season}–${career.seasons[0].season}`
                    : 'FTCScout archive'}
                </div>
              </div>
              <div>
                <div className="text-[10px] text-[var(--text-muted)]">
                  Total Awards
                </div>
                <div className="text-base font-bold text-[var(--accent-orange)] mt-0.5">
                  {career ? career.totalAwards : '—'}
                </div>
                <div className="text-[11px] text-[var(--text-muted)]">
                  Across seasons
                </div>
              </div>
            </div>

            {effectiveRookieYear !== null && effectiveRookieYear < 2019 && (
              <div className="text-xs font-mono-num text-[var(--text-muted)]">
                Joined in {effectiveRookieYear} — FTCScout digital match/OPR archive begins in 2019 (SKYSTONE).
              </div>
            )}

            {careerError && (
              <div className="p-2.5 bg-[var(--red-fill)] border border-[var(--red-border)] rounded-[6px] text-xs text-[var(--red-ink)]">
                {careerError}
              </div>
            )}

            {careerLoading && !career && (
              <div className="text-xs font-mono-num text-[var(--text-muted)] py-2">
                Querying multi-season history from FTCScout...
              </div>
            )}

            {!careerLoading && !career && !careerError && (
              <div className="text-xs text-[var(--text-muted)]">
                {isOnline
                  ? 'No multi-season FTCScout profile found for this team number.'
                  : 'Offline — connect to fetch full multi-season career history.'}
              </div>
            )}

            {career && career.seasons.length > 0 && (
              <div className="space-y-2">
                {career.seasons.map((sr) => {
                  const isExp = Boolean(expandedSeasons[sr.season]);
                  const gameName = FTC_SEASON_NAMES[sr.season] ?? 'FTC SEASON';
                  const tot = sr.totalOpr ?? 0;
                  const autoW = Math.min(100, ((sr.autoOpr ?? 0) / peakCareerOpr) * 100);
                  const teleW = Math.min(100, ((sr.teleopOpr ?? 0) / peakCareerOpr) * 100);
                  const endW = Math.min(100, ((sr.endgameOpr ?? 0) / peakCareerOpr) * 100);

                  return (
                    <div
                      key={sr.season}
                      className="border border-[var(--border-hairline)] rounded-[6px] bg-[var(--bg-surface)] overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSeasons((p) => ({
                            ...p,
                            [sr.season]: !p[sr.season],
                          }))
                        }
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[var(--bg-hover)]/60 space-y-2 transition-colors"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {isExp ? <CaretDown size={13} /> : <CaretRight size={13} />}
                            <span className="font-mono-num font-bold text-xs">
                              {sr.season}–{String((sr.season + 1) % 100).padStart(2, '0')}
                            </span>
                            <span className="text-xs font-semibold text-[var(--text-secondary)]">
                              {gameName}
                            </span>
                            <span className="px-1.5 py-0.5 text-[10px] font-mono-num bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-hairline)] rounded-[4px]">
                              {sr.events.length} ev
                            </span>
                            {sr.awards.length > 0 && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-mono-num bg-[var(--warn-fill)] text-[var(--warn-ink)] border border-[var(--warn-border)] rounded-[4px]">
                                <Trophy size={10} weight="fill" />
                                {sr.awards.length}
                              </span>
                            )}
                          </div>

                          <div className="font-mono-num text-xs">
                            {sr.totalOpr !== null && sr.totalOpr !== undefined ? (
                              <>
                                <strong className="text-[var(--accent-orange)]">
                                  {sr.totalOpr.toFixed(1)} OPR
                                </strong>
                                {sr.totalRank ? (
                                  <span className="text-[var(--text-muted)] ml-1.5">
                                    (#{sr.totalRank} global)
                                  </span>
                                ) : null}
                              </>
                            ) : (
                              <span className="text-[var(--text-muted)]">No OPR</span>
                            )}
                          </div>
                        </div>

                        {tot > 0 && (
                          <div className="space-y-1">
                            <div className="h-1.5 bg-[var(--bg-subtle)] rounded-full overflow-hidden flex">
                              <div
                                className="h-full bg-[var(--ok-ink)]"
                                style={{ width: `${autoW}%` }}
                                aria-label={`Auto ${sr.autoOpr?.toFixed(1) ?? 0}`}
                              />
                              <div
                                className="h-full bg-[var(--blue-ink)]"
                                style={{ width: `${teleW}%` }}
                                aria-label={`TeleOp ${sr.teleopOpr?.toFixed(1) ?? 0}`}
                              />
                              <div
                                className="h-full bg-[var(--accent-orange)]"
                                style={{ width: `${endW}%` }}
                                aria-label={`Endgame ${sr.endgameOpr?.toFixed(1) ?? 0}`}
                              />
                            </div>
                            <div className="text-[11px] font-mono-num text-[var(--text-muted)] flex gap-3">
                              <span>Auto {sr.autoOpr?.toFixed(1) ?? '—'}</span>
                              <span>Tele {sr.teleopOpr?.toFixed(1) ?? '—'}</span>
                              <span>End {sr.endgameOpr?.toFixed(1) ?? '—'}</span>
                            </div>
                          </div>
                        )}
                      </button>

                      {isExp && (
                        <div className="px-3.5 pb-3 pt-2 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)]/50 space-y-2.5">
                          {sr.awards.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                              {sr.awards.map((aw, idx) => (
                                <span
                                  key={`${aw.eventCode}-${aw.type}-${idx}`}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono-num bg-[var(--warn-fill)] text-[var(--warn-ink)] border border-[var(--warn-border)] rounded-[4px]"
                                >
                                  <Trophy size={10} weight="fill" />
                                  {aw.type} #{aw.placement} ({aw.eventCode})
                                </span>
                              ))}
                            </div>
                          )}

                          {sr.events.length === 0 ? (
                            <div className="text-xs text-[var(--text-muted)]">
                              No event records logged for {sr.season}.
                            </div>
                          ) : (
                            <div className="space-y-1">
                              {sr.events.map((ev) => (
                                <div
                                  key={ev.eventCode}
                                  className="flex items-center justify-between gap-2 text-xs py-1.5 border-b border-[var(--border-hairline)] last:border-b-0"
                                >
                                  <div className="min-w-0">
                                    <div className="font-medium truncate">
                                      {ev.eventName}
                                    </div>
                                    <div className="text-[11px] font-mono-num text-[var(--text-muted)]">
                                      {ev.eventCode}
                                      {ev.location ? ` · ${ev.location}` : ''}
                                    </div>
                                  </div>
                                  <div className="text-[11px] font-mono-num text-[var(--text-muted)] shrink-0 flex items-center gap-1">
                                    <CalendarBlank size={11} />
                                    {ev.start ? ev.start.slice(0, 10) : '—'}
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {team.conflicts.length > 0 && (
            <div className="p-3.5 bg-[var(--warn-fill)] border border-[var(--warn-border)] rounded-[6px] space-y-1.5">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--warn-ink)]">
                <Warning size={15} weight="bold" />
                Cross-Vendor Stat Divergence
              </div>
              {team.conflicts.map((c) => (
                <div key={c.id} className="text-xs text-[var(--warn-ink)]">
                  {c.message}{' '}
                  <span className="font-mono-num">
                    ({Object.entries(c.values)
                      .map(([k, v]) => `${k.toUpperCase()}: ${v}`)
                      .join(' · ')})
                  </span>
                </div>
              ))}
            </div>
          )}

          {/* Head-to-Head vs Our Team */}
          <section className="surface-card p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                Phase Breakdown {!isUs && ourTeam ? `vs Our Team (#${ourTeam.teamNumber})` : ''}
              </h3>
              <span className="text-xs font-mono-num text-[var(--text-muted)]">
                Avg Penalty: {team.stats.avgPenaltiesCommitted ?? '—'} pts
              </span>
            </div>

            <div className="space-y-3">
              {phaseRows.map((row) => {
                const wTheirs =
                  row.theirs !== null
                    ? Math.min(100, Math.max(4, (row.theirs / maxBar) * 100))
                    : 0;
                const wOurs =
                  row.ours !== null
                    ? Math.min(100, Math.max(4, (row.ours / maxBar) * 100))
                    : 0;
                return (
                  <div key={row.label} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-[var(--text-secondary)]">
                        {row.label}
                      </span>
                      <span className="font-mono-num">
                        <strong className="text-[var(--text-primary)]">
                          {row.theirs !== null ? row.theirs.toFixed(1) : '—'}
                        </strong>
                        {!isUs && ourTeam && (
                          <span className="text-[var(--text-muted)]">
                            {' '}
                            / us {row.ours !== null ? row.ours.toFixed(1) : '—'}
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="h-2 bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[var(--blue-ink)]"
                        style={{ width: `${wTheirs}%` }}
                      />
                    </div>
                    {!isUs && ourTeam && row.ours !== null && (
                      <div className="h-1.5 bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[var(--accent-orange)]"
                          style={{ width: `${wOurs}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          {/* Event Match Aggregates, RP Tracking + Competition Match Log */}
          {(() => {
            const agg = team.matchAggregates;
            const rp = team.rpSummary;
            const teamMatches = matches.filter(
              (m) => m.red.includes(team.teamNumber) || m.blue.includes(team.teamNumber),
            );
            const teamObsEntries: Array<{
              label: string;
              entry: TeamMatchScoutingEntry;
            }> = [];
            for (const m of teamMatches) {
              const entry = matchObservations[m.matchKey]?.teamEntries?.[team.teamNumber];
              if (entry) teamObsEntries.push({ label: m.label, entry });
            }

            if (
              (!agg || agg.matchesPlayed === 0) &&
              teamMatches.length === 0 &&
              !rp
            ) {
              return null;
            }
            const avgRpVal = rp?.officialRankingScore ?? rp?.avgRp ?? null;
            const brownoutCount = teamObsEntries.filter(
              (x) => x.entry.disabledOrBrownout,
            ).length;
            const hasLeaveParkDetail = teamMatches.some(
              (m) => Boolean(m.scores?.redDetail || m.scores?.blueDetail),
            );

            return (
              <section className="surface-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                    Competition Match Aggregates, RP &amp; Log
                  </h3>
                  <span className="text-xs font-mono-num text-[var(--text-muted)]">
                    {teamMatches.length} scheduled
                  </span>
                </div>

                {rp && (rp.qualMatchesPlayed > 0 || rp.scoutedQualCount > 0 || rp.officialRankingScore !== null) && (
                  <div className="p-2.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[6px] space-y-1.5 font-mono-num text-xs">
                    <div className="flex items-center justify-between text-[10px] uppercase text-[var(--text-muted)]">
                      <span>BIOBUZZ Ranking Points (RP)</span>
                      <span>
                        Total {rp.totalRp} RP · Avg {avgRpVal !== null ? avgRpVal.toFixed(2) : '—'}
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      <div>
                        <div className="text-[10px] text-[var(--text-muted)]">W/T RP</div>
                        <div className="font-bold">{rp.matchResultRp}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[var(--text-muted)]">Swarm</div>
                        <div className="font-bold text-[var(--ok-ink)]">{rp.swarmRp}</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[var(--text-muted)]">Poll 1 / 2</div>
                        <div className="font-bold text-[var(--accent-orange)]">
                          {rp.pollinator1Rp} / {rp.pollinator2Rp}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-[var(--text-muted)]">Avg Tips</div>
                        <div className="font-bold">
                          {rp.avgHiveTips !== null ? rp.avgHiveTips.toFixed(1) : '—'}
                        </div>
                      </div>
                    </div>
                    {brownoutCount > 0 && (
                      <div className="text-[11px] text-[var(--red-ink)]">
                        Disabled/brownout reported in {brownoutCount} scouted match(es)
                      </div>
                    )}
                  </div>
                )}

                {agg && agg.matchesPlayed > 0 && (
                  <div className="grid grid-cols-4 gap-2 p-2.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[6px] font-mono-num text-xs">
                    <div>
                      <div className="text-[10px] text-[var(--text-muted)]">Ev OPR</div>
                      <div className="font-bold text-[var(--accent-orange)]">
                        {agg.opr?.toFixed(1) ?? '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-muted)]">DPR</div>
                      <div className="font-bold">{agg.dpr?.toFixed(1) ?? '—'}</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-muted)]">CCWM</div>
                      <div
                        className={`font-bold ${
                          (agg.ccwm ?? 0) >= 0 ? 'text-[var(--ok-ink)]' : 'text-[var(--red-ink)]'
                        }`}
                      >
                        {agg.ccwm !== null
                          ? `${agg.ccwm >= 0 ? '+' : ''}${agg.ccwm.toFixed(1)}`
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--text-muted)]">High / Avg</div>
                      <div className="font-bold">
                        {agg.maxScore ?? '—'} / {agg.avgScore?.toFixed(0) ?? '—'}
                      </div>
                    </div>
                  </div>
                )}

                {teamMatches.length > 0 && (
                  <div className="overflow-x-auto border border-[var(--border-hairline)] rounded-[6px]">
                    <table className="w-full text-[11px] font-mono-num border-collapse">
                      <thead>
                        <tr className="bg-[var(--bg-subtle)] text-[var(--text-muted)] border-b border-[var(--border-hairline)]">
                          <th className="py-1.5 px-2.5 text-left">Match</th>
                          <th className="py-1.5 px-2.5 text-left">Side / Partner</th>
                          <th className="py-1.5 px-2.5 text-left">Opponents</th>
                          {hasLeaveParkDetail && (
                            <th className="py-1.5 px-2.5 text-left">Leave / Park</th>
                          )}
                          <th className="py-1.5 px-2.5 text-right">RP</th>
                          <th className="py-1.5 px-2.5 text-right">Score</th>
                        </tr>
                      </thead>
                      <tbody>
                        {teamMatches.map((m) => {
                          const onRed = m.red.includes(team.teamNumber);
                          const partner = (onRed ? m.red : m.blue).find(
                            (n) => n !== team.teamNumber,
                          );
                          const opps = onRed ? m.blue : m.red;
                          const ourScore = onRed
                            ? m.scores?.redTotal
                            : m.scores?.blueTotal;
                          const oppScore = onRed
                            ? m.scores?.blueTotal
                            : m.scores?.redTotal;
                          const resultBadge =
                            m.played && ourScore !== undefined && oppScore !== undefined
                              ? ourScore > oppScore
                                ? 'W'
                                : ourScore < oppScore
                                  ? 'L'
                                  : 'T'
                              : null;
                          const obs = matchObservations[m.matchKey];
                          let matchRp: number | null = null;
                          if (m.tournamentLevel === 'QUALIFICATION' && (m.played || obs)) {
                            const resRp =
                              resultBadge === 'W' ? 2 : resultBadge === 'T' ? 1 : 0;
                            const tips = obs
                              ? onRed
                                ? obs.redHiveTips
                                : obs.blueHiveTips
                              : 0;
                            const bonus = obs
                              ? (onRed
                                  ? (obs.redSwarmRp ? 1 : 0) +
                                    (obs.redPollinator1Rp || tips >= 4 ? 1 : 0) +
                                    (obs.redPollinator2Rp || tips >= 7 ? 1 : 0)
                                  : (obs.blueSwarmRp ? 1 : 0) +
                                    (obs.bluePollinator1Rp || tips >= 4 ? 1 : 0) +
                                    (obs.bluePollinator2Rp || tips >= 7 ? 1 : 0))
                              : 0;
                            matchRp = resRp + bonus;
                          }

                          const leaveParkSummary = getTeamMatchLeaveParkSummary(
                            m,
                            team.teamNumber,
                          );
                          const isMatchExp = expandedMatchKey === m.matchKey;

                          return (
                            <React.Fragment key={m.matchKey}>
                              <tr className="border-b border-[var(--border-hairline)] last:border-b-0">
                                <td className="py-1.5 px-2.5 font-bold whitespace-nowrap">
                                  {m.played && m.scores ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedMatchKey((prev) =>
                                          prev === m.matchKey ? null : m.matchKey,
                                        )
                                      }
                                      aria-label={`Toggle breakdown for ${m.label}`}
                                      className="inline-flex items-center gap-1 hover:text-[var(--accent-orange)]"
                                    >
                                      {isMatchExp ? (
                                        <CaretDown size={10} weight="bold" />
                                      ) : (
                                        <CaretRight size={10} weight="bold" />
                                      )}
                                      <span>{m.label}</span>
                                    </button>
                                  ) : (
                                    m.label
                                  )}
                                </td>
                                <td className="py-1.5 px-2.5">
                                  <span
                                    className={
                                      onRed ? 'text-[var(--red-ink)]' : 'text-[var(--blue-ink)]'
                                    }
                                  >
                                    {onRed ? 'RED' : 'BLU'}
                                  </span>
                                  {partner ? ` + #${partner}` : ''}
                                </td>
                                <td className="py-1.5 px-2.5 text-[var(--text-secondary)]">
                                  {opps.map((n) => `#${n}`).join(', ')}
                                </td>
                                {hasLeaveParkDetail && (
                                  <td className="py-1.5 px-2.5 text-[var(--text-secondary)] whitespace-nowrap">
                                    {leaveParkSummary ?? '—'}
                                  </td>
                                )}
                                <td className="py-1.5 px-2.5 text-right text-[var(--accent-orange)] font-semibold">
                                  {matchRp !== null ? matchRp : '—'}
                                </td>
                                <td className="py-1.5 px-2.5 text-right whitespace-nowrap">
                                  {m.played && m.scores ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        onSelectMatch
                                          ? onSelectMatch(m.matchKey)
                                          : setExpandedMatchKey((prev) =>
                                              prev === m.matchKey ? null : m.matchKey,
                                            )
                                      }
                                      aria-label={`Open full score details for ${m.label}`}
                                      className="px-1.5 py-0.5 rounded-[4px] hover:bg-[var(--bg-hover)] hover:text-[var(--accent-orange)] transition-colors"
                                    >
                                      <span
                                        className={`mr-1.5 font-bold ${
                                          resultBadge === 'W'
                                            ? 'text-[var(--ok-ink)]'
                                            : resultBadge === 'L'
                                              ? 'text-[var(--red-ink)]'
                                              : 'text-[var(--warn-ink)]'
                                        }`}
                                      >
                                        {resultBadge}
                                      </span>
                                      {ourScore}-{oppScore}
                                    </button>
                                  ) : (
                                    <span className="text-[var(--text-muted)]">Upcoming</span>
                                  )}
                                </td>
                              </tr>
                              {isMatchExp && m.played && m.scores && (
                                <tr className="bg-[var(--bg-subtle)]/50 border-b border-[var(--border-hairline)]">
                                  <td
                                    colSpan={hasLeaveParkDetail ? 6 : 5}
                                    className="p-2.5"
                                  >
                                    <MatchDetailBreakdown
                                      match={m}
                                      observation={matchObservations[m.matchKey]}
                                      showPhaseTotals
                                    />
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            );
          })()}

          {/* Editable Pit Scouting Notes */}
          <section className="surface-card p-4 space-y-3">
            <form onSubmit={handleSave} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="text-xs font-semibold text-[var(--text-primary)]">
                    Pit Scouting Log
                  </h3>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[10px] font-mono-num rounded-[4px] border ${
                      pitDbOnline
                        ? 'bg-[var(--ok-fill)] text-[var(--ok-ink)] border-[var(--ok-border)]'
                        : 'bg-[var(--warn-fill)] text-[var(--warn-ink)] border-[var(--warn-border)]'
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        pitDbOnline ? 'bg-[var(--ok-ink)]' : 'bg-[var(--warn-ink)]'
                      }`}
                    />
                    {pitDbOnline ? 'Shared SQLite-WAL' : 'Offline Local Cache'}
                  </span>
                </div>
                {savedFlag && (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[var(--ok-ink)]">
                    <Check size={14} weight="bold" /> Saved
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="block text-xs">
                  <span className="text-[var(--text-secondary)] block mb-1">
                    Your Scout Name (Shared Attribution)
                  </span>
                  <input
                    type="text"
                    value={scoutName}
                    onChange={(e) => onChangeScoutName?.(e.target.value)}
                    placeholder="e.g. Alex, Drive Lead"
                    className="input-field w-full h-8 px-2.5 text-xs"
                  />
                </label>
                <div className="text-[11px] font-mono-num text-[var(--text-muted)] flex flex-col justify-end pb-1">
                  {team.pitNotes.updatedAt ? (
                    <>
                      <span>
                        Last note{team.pitNotes.author ? ` by ${team.pitNotes.author}` : ''}
                      </span>
                      <span>
                        {new Date(team.pitNotes.updatedAt).toLocaleString()}
                      </span>
                    </>
                  ) : (
                    <span>No observation logged yet</span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <label className="block text-xs">
                  <span className="text-[var(--text-secondary)] block mb-1">
                    Drivetrain
                  </span>
                  <select
                    value={draft.drivetrain}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        drivetrain: e.target.value as PitNote['drivetrain'],
                      })
                    }
                    className="input-field w-full h-8 px-2 text-xs"
                  >
                    <option value="unknown">Unknown</option>
                    <option value="mecanum">Mecanum</option>
                    <option value="swerve">Swerve</option>
                    <option value="tank">Tank / Diff</option>
                    <option value="other">Other</option>
                  </select>
                </label>

                <label className="flex items-center gap-2 text-xs pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.autoCapable}
                    onChange={(e) =>
                      setDraft({ ...draft, autoCapable: e.target.checked })
                    }
                    className="accent-[var(--accent-orange)]"
                  />
                  <span>Reliable Auto</span>
                </label>

                <label className="flex items-center gap-2 text-xs pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.endgameCapable}
                    onChange={(e) =>
                      setDraft({ ...draft, endgameCapable: e.target.checked })
                    }
                    className="accent-[var(--accent-orange)]"
                  />
                  <span>High-Tier Endgame</span>
                </label>
              </div>

              <label className="block text-xs">
                <span className="text-[var(--text-secondary)] block mb-1">
                  Capability Tags (comma-separated)
                </span>
                <input
                  type="text"
                  value={tagInput}
                  onChange={(e) => setTagInput(e.target.value)}
                  placeholder="Level-3 Ascent, 4-Spec Auto, Clean Driver"
                  className="input-field w-full h-8 px-2.5 text-xs"
                />
              </label>

              <label className="block text-xs">
                <span className="text-[var(--text-secondary)] block mb-1">
                  Driver & Pit Notes
                </span>
                <textarea
                  rows={3}
                  value={draft.text}
                  onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                  placeholder="Cycle speed, intake reliability, auto lane preference, brownout observations..."
                  className="input-field w-full p-2.5 text-xs"
                />
              </label>

              <div className="flex items-center justify-between gap-2">
                {!canEditPitNotes && (
                  <span className="text-xs text-[var(--text-muted)]">
                    Preview mode — scout this team&apos;s event to persist pit notes.
                  </span>
                )}
                <button
                  type="submit"
                  disabled={!canEditPitNotes}
                  className="btn-primary h-8 px-3 text-xs inline-flex items-center gap-1.5 ml-auto"
                >
                  <FloppyDisk size={14} weight="bold" />
                  Save Pit Notes
                </button>
              </div>
            </form>

            {pitDbOnline && (revisionsLoading || revisions.length > 0) && (
              <div className="pt-3 border-t border-[var(--border-hairline)] space-y-2">
                <div className="text-[11px] font-mono-num uppercase text-[var(--text-muted)]">
                  Teammate Observation History ({revisions.length})
                </div>
                {revisionsLoading && revisions.length === 0 ? (
                  <div className="text-xs text-[var(--text-muted)]">
                    Loading teammate log...
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                    {revisions.map((rev) => (
                      <div
                        key={rev.id}
                        className="p-2 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[6px] text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between text-[11px] font-mono-num">
                          <span className="font-semibold text-[var(--accent-orange)]">
                            {rev.author || 'Anonymous scout'}
                          </span>
                          <span className="text-[var(--text-muted)]">
                            {new Date(rev.updatedAt).toLocaleString()}
                          </span>
                        </div>
                        {rev.text && (
                          <div className="text-[var(--text-primary)]">{rev.text}</div>
                        )}
                        <div className="text-[10px] font-mono-num text-[var(--text-muted)] flex flex-wrap gap-2">
                          <span>Drive: {rev.drivetrain}</span>
                          {rev.autoCapable && <span>· Auto OK</span>}
                          {rev.endgameCapable && <span>· Endgame OK</span>}
                          {rev.tags.length > 0 && <span>· {rev.tags.join(', ')}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Media & Reveals */}
          <section className="surface-card p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <FilmStrip size={14} weight="bold" />
                Robot Media & Reveals
              </h3>
              <a
                href={fallbackYt.url}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-medium text-[var(--accent-orange)] hover:underline inline-flex items-center gap-1"
              >
                YouTube Search <ArrowSquareOut size={13} />
              </a>
            </div>
            {team.media.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No indexed media from TOA or YouTube API yet. Use the direct search link above.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {team.media.map((m) => (
                  <a
                    key={m.id}
                    href={m.url}
                    target="_blank"
                    rel="noreferrer"
                    className="p-2.5 border border-[var(--border-hairline)] rounded-[6px] hover:border-[var(--border-strong)] hover:bg-[var(--bg-hover)] flex items-center justify-between gap-2 bg-[var(--bg-subtle)] transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium truncate">{m.title}</div>
                      <div className="text-[11px] font-mono-num uppercase text-[var(--text-muted)]">
                        {m.source} · {m.type}
                      </div>
                    </div>
                    <ArrowSquareOut size={14} className="shrink-0 text-[var(--text-muted)]" />
                  </a>
                ))}
              </div>
            )}
          </section>

          {/* Multi-Vendor Provenance Inspector */}
          <section className="surface-card p-4 space-y-2.5">
            <h3 className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
              <Database size={14} weight="bold" />
              Multi-Vendor Provenance Inspector
            </h3>
            <div className="space-y-2">
              {(Object.keys(team.provenance) as VendorId[]).map((v) => {
                const slice = team.provenance[v];
                if (!slice) return null;
                return (
                  <div
                    key={v}
                    className="p-2.5 border border-[var(--border-hairline)] bg-[var(--bg-subtle)] rounded-[6px] text-xs flex flex-wrap items-center justify-between gap-2"
                  >
                    <div>
                      <span className="px-2 py-0.5 font-mono-num uppercase text-[10px] font-semibold bg-[var(--bg-hover)] border border-[var(--border-strong)] rounded-[4px] mr-2">
                        {v}
                      </span>
                      <span className="text-[var(--text-muted)] font-mono-num text-[11px]">
                        {new Date(slice.fetchedAt).toLocaleTimeString()}
                      </span>
                    </div>
                    <div className="font-mono-num text-[11px] text-[var(--text-secondary)]">
                      Tot: {slice.stats.totalOpr?.toFixed(1) ?? '—'} · Auto:{' '}
                      {slice.stats.autoOpr?.toFixed(1) ?? '—'} · Tele:{' '}
                      {slice.stats.teleopOpr?.toFixed(1) ?? '—'} · End:{' '}
                      {slice.stats.endgameOpr?.toFixed(1) ?? '—'}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </aside>
    </div>
  );
};
