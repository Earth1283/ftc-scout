import React from 'react';
import {
  ArrowRight,
  ArrowSquareOut,
  ArrowsClockwise,
  CalendarBlank,
  Check,
  ClockCounterClockwise,
  FilmStrip,
  MagnifyingGlass,
  Play,
  Trophy,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import type { TeamCareerHistory, VendorVault } from '../core/types';
import { getCachedValue, setCachedValue } from '../storage/db';
import {
  fetchFtcScoutTeamCareer,
  FTC_SEASON_NAMES,
  searchFtcScoutTeams,
  type FtcScoutTeamHit,
} from '../vendors/data/ftcscout';
import { getYoutubeFallbackLink } from '../vendors/media/youtube';

const CAREER_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const RECENT_LOOKUPS_KEY = 'ftc_scout_recent_lookups_v1';

interface RecentLookupItem {
  number: number;
  name: string;
}

const NOTABLE_EXAMPLES: Array<{ number: number; label: string }> = [
  { number: 11115, label: '#11115 Gluten Free' },
  { number: 18422, label: '#18422' },
  { number: 16405, label: '#16405' },
  { number: 7172, label: '#7172 Technical Difficulties' },
  { number: 14320, label: '#14320' },
];

function loadRecentLookups(): RecentLookupItem[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(RECENT_LOOKUPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as RecentLookupItem[]).slice(0, 8) : [];
  } catch {
    return [];
  }
}

function saveRecentLookup(item: RecentLookupItem): RecentLookupItem[] {
  const next = [
    item,
    ...loadRecentLookups().filter((x) => x.number !== item.number),
  ].slice(0, 8);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(RECENT_LOOKUPS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors
    }
  }
  return next;
}

interface TeamLookupViewProps {
  vault: VendorVault;
  isOnline: boolean;
  isBatchRunning: boolean;
  onSetOurTeam: (teamNumber: number) => void;
  onScoutEvent: (season: number, eventCode: string) => void;
}

export const TeamLookupView: React.FC<TeamLookupViewProps> = ({
  vault,
  isOnline,
  isBatchRunning,
  onSetOurTeam,
  onScoutEvent,
}) => {
  const [query, setQuery] = React.useState('');
  const [suggestions, setSuggestions] = React.useState<FtcScoutTeamHit[]>([]);
  const [showDropdown, setShowDropdown] = React.useState(false);
  const [activeSuggestIdx, setActiveSuggestIdx] = React.useState(-1);

  const [activeTeamNum, setActiveTeamNum] = React.useState<number | null>(null);
  const [career, setCareer] = React.useState<TeamCareerHistory | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [notFound, setNotFound] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [seasonFilter, setSeasonFilter] = React.useState<number | 'all'>('all');
  const [recentLookups, setRecentLookups] = React.useState<RecentLookupItem[]>(() =>
    loadRecentLookups(),
  );

  const inputRef = React.useRef<HTMLInputElement>(null);
  const wrapRef = React.useRef<HTMLDivElement>(null);
  const abortCareerRef = React.useRef<AbortController | null>(null);

  React.useEffect(() => {
    inputRef.current?.focus();
  }, []);

  React.useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  // Debounced live autocomplete suggestions
  React.useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || !isOnline) {
      setSuggestions([]);
      setActiveSuggestIdx(-1);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const hits = await searchFtcScoutTeams(
          trimmed,
          vault.season,
          vault.vendors.ftcscout,
          vault.globalProxyUrl,
          controller.signal,
          8,
        );
        if (!controller.signal.aborted) {
          setSuggestions(hits);
          setActiveSuggestIdx(-1);
        }
      } catch {
        if (!controller.signal.aborted) setSuggestions([]);
      }
    }, 250);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, isOnline, vault.season, vault.vendors.ftcscout, vault.globalProxyUrl]);

  const lookupTeam = React.useCallback(
    async (teamNumber: number, forceRefresh = false) => {
      if (!Number.isInteger(teamNumber) || teamNumber <= 0) return;

      abortCareerRef.current?.abort();
      const controller = new AbortController();
      abortCareerRef.current = controller;

      setActiveTeamNum(teamNumber);
      setQuery(String(teamNumber));
      setShowDropdown(false);
      setSeasonFilter('all');
      setNotFound(false);
      setError(null);

      const cacheKey = `ftcscout:career:${teamNumber}`;
      if (!forceRefresh) {
        const cached = await getCachedValue<TeamCareerHistory>(cacheKey);
        if (cached && !controller.signal.aborted) {
          setCareer(cached);
          setRecentLookups(
            saveRecentLookup({ number: cached.teamNumber, name: cached.name }),
          );
          return;
        }
      }

      if (!isOnline) {
        setCareer(null);
        setError('Offline — no cached career dossier found for this team.');
        return;
      }

      setLoading(true);
      setCareer(null);
      try {
        const result = await fetchFtcScoutTeamCareer(
          teamNumber,
          vault.vendors.ftcscout,
          vault.globalProxyUrl,
          controller.signal,
        );
        if (controller.signal.aborted) return;

        if (!result) {
          setNotFound(true);
          setCareer(null);
        } else {
          setCareer(result);
          await setCachedValue(cacheKey, result, CAREER_CACHE_TTL_MS);
          setRecentLookups(
            saveRecentLookup({ number: result.teamNumber, name: result.name }),
          );
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    },
    [isOnline, vault.vendors.ftcscout, vault.globalProxyUrl],
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (activeSuggestIdx >= 0 && suggestions[activeSuggestIdx]) {
      void lookupTeam(suggestions[activeSuggestIdx].number);
      return;
    }
    const trimmed = query.trim().replace(/^#/, '');
    if (/^\d+$/.test(trimmed)) {
      void lookupTeam(Number(trimmed));
      return;
    }
    if (suggestions.length > 0) {
      void lookupTeam(suggestions[0].number);
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showDropdown || suggestions.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveSuggestIdx((i) => Math.min(suggestions.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveSuggestIdx((i) => Math.max(-1, i - 1));
    } else if (e.key === 'Escape') {
      setShowDropdown(false);
    }
  };

  const renderSearchBar = (hero: boolean) => (
    <div
      ref={wrapRef}
      className={`relative w-full ${hero ? 'max-w-2xl' : 'max-w-3xl'}`}
    >
      <form onSubmit={handleSubmit} className="relative flex items-center">
        <MagnifyingGlass
          size={hero ? 20 : 17}
          weight="bold"
          className="absolute left-4 text-[var(--text-muted)] pointer-events-none"
        />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => {
            if (suggestions.length > 0) setShowDropdown(true);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setShowDropdown(true);
          }}
          onKeyDown={handleInputKeyDown}
          placeholder="Search FTC team # or name (e.g. 11115, 18422, Gluten Free)..."
          className={`input-field w-full ${
            hero
              ? 'h-14 pl-12 pr-32 text-base rounded-[12px] shadow-[0_12px_36px_rgba(0,0,0,0.35)] border-[var(--border-strong)]'
              : 'h-11 pl-11 pr-28 text-sm rounded-[8px]'
          }`}
        />
        {query && (
          <button
            type="button"
            aria-label="Clear team query"
            onClick={() => {
              setQuery('');
              setSuggestions([]);
              setActiveSuggestIdx(-1);
              inputRef.current?.focus();
            }}
            className={`absolute ${
              hero ? 'right-24' : 'right-22'
            } p-1.5 text-[var(--text-muted)] hover:text-[var(--text-primary)]`}
          >
            <X size={15} weight="bold" />
          </button>
        )}
        <button
          type="submit"
          className={`btn-primary absolute right-1.5 ${
            hero ? 'h-11 px-4 text-sm' : 'h-8 px-3 text-xs'
          }`}
        >
          Lookup
        </button>
      </form>

      {/* Autocomplete Suggestions Dropdown */}
      {showDropdown && suggestions.length > 0 && (
        <div className="absolute left-0 right-0 top-full mt-2 z-30 surface-card-strong overflow-hidden divide-y divide-[var(--border-hairline)]">
          {suggestions.map((s, idx) => {
            const loc = [s.city, s.state, s.country].filter(Boolean).join(', ');
            const highlighted = idx === activeSuggestIdx;
            return (
              <button
                key={s.number}
                type="button"
                onClick={() => void lookupTeam(s.number)}
                className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
                  highlighted
                    ? 'bg-[var(--bg-hover)]'
                    : 'hover:bg-[var(--bg-hover)]/70'
                }`}
              >
                <div className="min-w-0 flex items-center gap-3">
                  <span className="font-mono-num font-bold text-sm text-[var(--accent-orange)] shrink-0">
                    #{s.number}
                  </span>
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-[var(--text-primary)] truncate">
                      {s.name}
                    </div>
                    <div className="text-xs text-[var(--text-muted)] truncate">
                      {loc || 'Location unlisted'}
                      {s.rookieYear ? ` · Joined ${s.rookieYear}` : ''}
                    </div>
                  </div>
                </div>
                <ArrowRight size={14} className="text-[var(--text-muted)] shrink-0" />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );

  // State A: Centered Google-style Hero Search
  if (activeTeamNum === null) {
    return (
      <div className="min-h-[68dvh] flex flex-col items-center justify-center px-2 py-8">
        <div className="w-full max-w-2xl flex flex-col items-center text-center space-y-6">
          <div className="space-y-2">
            <h1 className="font-display font-extrabold text-4xl sm:text-5xl tracking-tight">
              Team Lookup
            </h1>
            <p className="text-sm text-[var(--text-secondary)] max-w-md mx-auto">
              Enter any FTC team number to inspect when they joined, every past season OPR, competitions attended, and awards.
            </p>
          </div>

          {renderSearchBar(true)}

          {recentLookups.length > 0 && (
            <div className="w-full space-y-2 pt-2">
              <div className="text-xs font-mono-num text-[var(--text-muted)]">
                Recent lookups
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {recentLookups.map((item) => (
                  <button
                    key={item.number}
                    type="button"
                    onClick={() => void lookupTeam(item.number)}
                    className="btn-ghost h-8 px-3 text-xs inline-flex items-center gap-1.5"
                  >
                    <ClockCounterClockwise size={13} className="text-[var(--text-muted)]" />
                    <span className="font-mono-num font-bold text-[var(--accent-orange)]">
                      #{item.number}
                    </span>
                    <span className="truncate max-w-[140px]">{item.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="w-full space-y-2 pt-1">
            <div className="text-xs font-mono-num text-[var(--text-muted)]">
              Quick examples
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {NOTABLE_EXAMPLES.map((ex) => (
                <button
                  key={ex.number}
                  type="button"
                  onClick={() => void lookupTeam(ex.number)}
                  className="px-2.5 py-1 text-xs font-mono-num rounded-[6px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-hairline)] transition-colors"
                >
                  {ex.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Computed career stats for State B
  const isOurTeam = activeTeamNum === vault.ourTeamNumber;
  const yearsSinceJoined =
    career?.rookieYear !== null && career?.rookieYear !== undefined
      ? Math.max(0, new Date().getFullYear() - career.rookieYear)
      : null;

  const seasonsWithOpr = (career?.seasons ?? []).filter(
    (s) => typeof s.totalOpr === 'number' && s.totalOpr > 0,
  );
  const peakSeason =
    seasonsWithOpr.length > 0
      ? [...seasonsWithOpr].sort((a, b) => (b.totalOpr ?? 0) - (a.totalOpr ?? 0))[0]
      : null;
  const peakOprScale = Math.max(40, peakSeason?.totalOpr ?? 40);

  const totalCompetitions = (career?.seasons ?? []).reduce(
    (sum, s) => sum + s.events.length,
    0,
  );

  const visibleSeasons =
    seasonFilter === 'all'
      ? career?.seasons ?? []
      : (career?.seasons ?? []).filter((s) => s.season === seasonFilter);

  const ytLink = getYoutubeFallbackLink(activeTeamNum, vault.season);

  return (
    <div className="space-y-6">
      {/* Compact Top Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {renderSearchBar(false)}

        <button
          type="button"
          onClick={() => {
            setActiveTeamNum(null);
            setCareer(null);
            setQuery('');
            setNotFound(false);
            setError(null);
          }}
          className="btn-ghost h-11 px-3.5 text-xs shrink-0"
        >
          Reset Search
        </button>
      </div>

      {/* Loading Skeleton */}
      {loading && (
        <div className="space-y-4 animate-pulse">
          <div className="surface-card p-6 space-y-3">
            <div className="h-8 w-64 bg-[var(--bg-subtle)] rounded" />
            <div className="h-4 w-96 bg-[var(--bg-subtle)] rounded" />
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="surface-card p-4 h-24" />
            ))}
          </div>
          <div className="surface-card p-6 h-56" />
        </div>
      )}

      {/* Error / Not Found */}
      {error && (
        <div className="p-4 rounded-[8px] bg-[var(--red-fill)] border border-[var(--red-border)] text-sm text-[var(--red-ink)] flex items-center gap-2.5">
          <WarningCircle size={18} weight="bold" />
          <span>{error}</span>
        </div>
      )}

      {notFound && !loading && (
        <div className="surface-card-strong p-8 text-center space-y-2 max-w-xl mx-auto">
          <h2 className="font-display font-bold text-xl">
            Team #{activeTeamNum} not found
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            FTCScout returned no record for #{activeTeamNum}. Double-check the team number or search by name above.
          </p>
        </div>
      )}

      {/* Full-Page Career Profile */}
      {career && !loading && (
        <div className="space-y-6">
          {/* Team Identity Banner */}
          <section className="surface-card-strong p-5 lg:p-6 flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono-num font-extrabold text-3xl sm:text-4xl leading-none">
                  #{career.teamNumber}
                </span>
                <h1 className="font-display font-extrabold text-2xl sm:text-3xl leading-tight">
                  {career.name}
                </h1>
                {career.rookieYear !== null && (
                  <span className="px-2.5 py-1 text-xs font-mono-num bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--border-strong)] rounded-[4px]">
                    Joined FTC {career.rookieYear}
                    {yearsSinceJoined !== null
                      ? yearsSinceJoined === 0
                        ? ' · Rookie'
                        : ` · ${yearsSinceJoined} yr tenure`
                      : ''}
                  </span>
                )}
              </div>

              <div className="text-sm text-[var(--text-secondary)] flex flex-wrap items-center gap-x-3 gap-y-1">
                <span>{career.location || 'Location unlisted'}</span>
                {career.schoolName && <span>· {career.schoolName}</span>}
                {career.website && (
                  <a
                    href={
                      career.website.startsWith('http')
                        ? career.website
                        : `https://${career.website}`
                    }
                    target="_blank"
                    rel="noreferrer"
                    className="text-[var(--accent-orange)] hover:underline inline-flex items-center gap-1"
                  >
                    Website <ArrowSquareOut size={13} />
                  </a>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <a
                href={ytLink.url}
                target="_blank"
                rel="noreferrer"
                className="btn-ghost h-9 px-3 text-xs inline-flex items-center gap-1.5"
              >
                <FilmStrip size={14} weight="bold" />
                YouTube Reveals
              </a>
              <button
                type="button"
                onClick={() => void lookupTeam(career.teamNumber, true)}
                className="btn-ghost h-9 px-3 text-xs inline-flex items-center gap-1.5"
              >
                <ArrowsClockwise size={14} weight="bold" />
                Refresh
              </button>
              <button
                type="button"
                onClick={() => onSetOurTeam(career.teamNumber)}
                className={`h-9 px-3.5 text-xs rounded-[6px] border inline-flex items-center gap-1.5 ${
                  isOurTeam
                    ? 'bg-[var(--accent-orange-soft)] text-[var(--accent-orange)] border-[var(--accent-orange-border)] font-semibold'
                    : 'btn-primary'
                }`}
              >
                {isOurTeam ? <Check size={14} weight="bold" /> : null}
                <span>{isOurTeam ? 'Our Team' : 'Set as Our Team'}</span>
              </button>
            </div>
          </section>

          {/* 4-Card Career KPI Strip */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="surface-card-strong p-4 border-l-2 border-l-[var(--accent-orange)]">
              <div className="text-xs text-[var(--text-muted)]">Peak Season OPR</div>
              <div className="font-mono-num font-extrabold text-3xl mt-1 text-[var(--accent-orange)]">
                {peakSeason?.totalOpr ? peakSeason.totalOpr.toFixed(1) : '—'}
              </div>
              <div className="text-xs font-mono-num text-[var(--text-secondary)] mt-0.5">
                {peakSeason
                  ? `${peakSeason.season}–${String((peakSeason.season + 1) % 100).padStart(2, '0')}${
                      peakSeason.totalRank ? ` · #${peakSeason.totalRank} global` : ''
                    }`
                  : 'No OPR recorded'}
              </div>
            </div>

            <div className="surface-card p-4">
              <div className="text-xs text-[var(--text-muted)]">Active Seasons</div>
              <div className="font-mono-num font-bold text-2xl mt-1">
                {career.seasons.length}
              </div>
              <div className="text-xs font-mono-num text-[var(--text-secondary)] mt-0.5">
                {career.seasons.length > 0
                  ? `${career.seasons[career.seasons.length - 1].season}–${career.seasons[0].season}`
                  : 'None'}
              </div>
            </div>

            <div className="surface-card p-4">
              <div className="text-xs text-[var(--text-muted)]">Competitions Logged</div>
              <div className="font-mono-num font-bold text-2xl mt-1">
                {totalCompetitions}
              </div>
              <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                Across all seasons
              </div>
            </div>

            <div className="surface-card p-4">
              <div className="text-xs text-[var(--text-muted)]">All-Time Awards</div>
              <div className="font-mono-num font-bold text-2xl mt-1 text-[var(--warn-ink)]">
                {career.totalAwards}
              </div>
              <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                Judged &amp; robot awards
              </div>
            </div>
          </section>

          {career.rookieYear !== null && career.rookieYear < 2019 && (
            <div className="text-xs font-mono-num text-[var(--text-muted)] px-1">
              Note: Team #{career.teamNumber} joined FTC in {career.rookieYear}; FTCScout&apos;s digital match and OPR archive starts in the 2019–20 (Skystone) season.
            </div>
          )}

          {/* Multi-Season OPR Trajectory Chart */}
          {seasonsWithOpr.length > 0 && (
            <section className="surface-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display font-bold text-lg">
                  Season-by-season OPR trajectory
                </h2>
                <div className="flex items-center gap-3 text-[11px] font-mono-num text-[var(--text-secondary)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-[2px] bg-[var(--ok-ink)]" />
                    Auto
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-[2px] bg-[var(--blue-ink)]" />
                    TeleOp
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-[2px] bg-[var(--accent-orange)]" />
                    Endgame
                  </span>
                </div>
              </div>

              <div className="space-y-3">
                {[...seasonsWithOpr]
                  .sort((a, b) => a.season - b.season)
                  .map((s) => {
                    const autoW = ((s.autoOpr ?? 0) / peakOprScale) * 100;
                    const teleW = ((s.teleopOpr ?? 0) / peakOprScale) * 100;
                    const endW = ((s.endgameOpr ?? 0) / peakOprScale) * 100;
                    const gameName = FTC_SEASON_NAMES[s.season] ?? 'FTC';

                    return (
                      <div key={s.season} className="space-y-1">
                        <div className="flex items-center justify-between text-xs font-mono-num">
                          <span>
                            <strong className="text-[var(--text-primary)]">
                              {s.season}–{String((s.season + 1) % 100).padStart(2, '0')}
                            </strong>{' '}
                            <span className="text-[var(--text-muted)] font-sans">
                              · {gameName}
                            </span>
                          </span>
                          <span>
                            <strong className="text-[var(--accent-orange)]">
                              {s.totalOpr?.toFixed(1)}
                            </strong>{' '}
                            <span className="text-[var(--text-muted)]">
                              ({s.autoOpr?.toFixed(0) ?? '—'} / {s.teleopOpr?.toFixed(0) ?? '—'} /{' '}
                              {s.endgameOpr?.toFixed(0) ?? '—'})
                              {s.totalRank ? ` · #${s.totalRank}` : ''}
                            </span>
                          </span>
                        </div>
                        <div className="h-2.5 bg-[var(--bg-subtle)] rounded-[4px] overflow-hidden flex">
                          <div
                            className="h-full bg-[var(--ok-ink)]"
                            style={{ width: `${Math.min(100, autoW)}%` }}
                          />
                          <div
                            className="h-full bg-[var(--blue-ink)]"
                            style={{ width: `${Math.min(100, teleW)}%` }}
                          />
                          <div
                            className="h-full bg-[var(--accent-orange)]"
                            style={{ width: `${Math.min(100, endW)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
              </div>
            </section>
          )}

          {/* Season Filter Pills */}
          {career.seasons.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSeasonFilter('all')}
                className={`h-8 px-3 text-xs font-semibold rounded-[6px] border transition-colors ${
                  seasonFilter === 'all'
                    ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border-[var(--border-strong)]'
                    : 'btn-ghost'
                }`}
              >
                All Seasons ({career.seasons.length})
              </button>
              {career.seasons.map((s) => (
                <button
                  key={s.season}
                  type="button"
                  onClick={() => setSeasonFilter(s.season)}
                  className={`h-8 px-3 text-xs font-mono-num rounded-[6px] border transition-colors ${
                    seasonFilter === s.season
                      ? 'bg-[var(--accent-orange-soft)] text-[var(--accent-orange)] border-[var(--accent-orange-border)] font-semibold'
                      : 'btn-ghost'
                  }`}
                >
                  {s.season} {FTC_SEASON_NAMES[s.season] ?? ''} ({s.events.length})
                </button>
              ))}
            </div>
          )}

          {/* Season Competitions & Awards Breakdown */}
          <div className="space-y-4">
            {visibleSeasons.map((sr) => {
              const gameName = FTC_SEASON_NAMES[sr.season] ?? 'FTC Season';
              return (
                <section key={sr.season} className="surface-card overflow-hidden">
                  <div className="px-5 py-3.5 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono-num font-bold text-sm">
                        {sr.season}–{String((sr.season + 1) % 100).padStart(2, '0')}
                      </span>
                      <span className="font-semibold text-sm text-[var(--text-primary)]">
                        {gameName}
                      </span>
                      <span className="px-2 py-0.5 text-[11px] font-mono-num bg-[var(--bg-surface)] text-[var(--text-secondary)] border border-[var(--border-hairline)] rounded-[4px]">
                        {sr.events.length} competitions
                      </span>
                    </div>

                    <div className="text-xs font-mono-num text-[var(--text-secondary)]">
                      {sr.totalOpr !== null && sr.totalOpr !== undefined ? (
                        <>
                          Season OPR{' '}
                          <strong className="text-[var(--accent-orange)]">
                            {sr.totalOpr.toFixed(1)}
                          </strong>
                          {sr.totalRank ? ` (Global #${sr.totalRank})` : ''}
                        </>
                      ) : (
                        'No season OPR'
                      )}
                    </div>
                  </div>

                  {sr.awards.length > 0 && (
                    <div className="px-5 py-2.5 border-b border-[var(--border-hairline)] flex flex-wrap gap-1.5 bg-[var(--bg-surface)]">
                      {sr.awards.map((aw, idx) => (
                        <span
                          key={`${aw.eventCode}-${aw.type}-${idx}`}
                          className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono-num bg-[var(--warn-fill)] text-[var(--warn-ink)] border border-[var(--warn-border)] rounded-[4px]"
                        >
                          <Trophy size={11} weight="fill" />
                          {aw.type} #{aw.placement} · {aw.eventCode}
                        </span>
                      ))}
                    </div>
                  )}

                  {sr.events.length === 0 ? (
                    <div className="p-5 text-xs text-[var(--text-muted)]">
                      No competitions recorded for {sr.season}.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="border-b border-[var(--border-hairline)] text-[11px] font-sans font-medium text-[var(--text-muted)]">
                            <th className="py-2.5 px-4 text-left font-medium">Competition</th>
                            <th className="py-2.5 px-3 text-left font-medium">Date</th>
                            <th className="py-2.5 px-3 text-right font-medium">Rank</th>
                            <th className="py-2.5 px-3 text-right font-medium">W-L-T</th>
                            <th className="py-2.5 px-3 text-right font-medium">Event OPR</th>
                            <th className="py-2.5 px-4 text-right font-medium">Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sr.events.map((ev) => {
                            const hasRecord =
                              typeof ev.wins === 'number' &&
                              typeof ev.losses === 'number';
                            return (
                              <tr
                                key={ev.eventCode}
                                className="border-b border-[var(--border-hairline)] last:border-b-0 hover:bg-[var(--bg-hover)]/50 transition-colors"
                              >
                                <td className="py-2.5 px-4">
                                  <div className="font-medium text-[var(--text-primary)]">
                                    {ev.eventName}
                                  </div>
                                  <div className="text-[11px] font-mono-num text-[var(--text-muted)] mt-0.5">
                                    {ev.eventCode}
                                    {ev.type ? ` · ${ev.type}` : ''}
                                    {ev.location ? ` · ${ev.location}` : ''}
                                  </div>
                                </td>
                                <td className="py-2.5 px-3 font-mono-num text-[var(--text-secondary)] whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1">
                                    <CalendarBlank size={12} />
                                    {ev.start ? ev.start.slice(0, 10) : '—'}
                                  </span>
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono-num">
                                  {ev.rank ? `#${ev.rank}` : '—'}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono-num text-[var(--text-secondary)]">
                                  {hasRecord
                                    ? `${ev.wins}-${ev.losses}-${ev.ties ?? 0}`
                                    : '—'}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-[var(--accent-orange)]">
                                  {typeof ev.eventOpr === 'number'
                                    ? ev.eventOpr.toFixed(1)
                                    : '—'}
                                </td>
                                <td className="py-2.5 px-4 text-right">
                                  <button
                                    type="button"
                                    disabled={isBatchRunning}
                                    onClick={() => onScoutEvent(sr.season, ev.eventCode)}
                                    className="btn-ghost h-7 px-2.5 text-xs inline-flex items-center gap-1"
                                  >
                                    <Play size={11} weight="fill" className="text-[var(--accent-orange)]" />
                                    Scout Event
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
