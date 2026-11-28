import React from 'react';
import {
  CalendarBlank,
  CaretDown,
  CaretRight,
  Check,
  Crosshair,
  FolderOpen,
  MagnifyingGlass,
  Play,
  UsersThree,
  WarningCircle,
  X,
} from '@phosphor-icons/react';
import type { ScoutSnapshot, VendorVault } from '../core/types';
import {
  FTC_REGION_OPTIONS,
  searchFtcScoutEvents,
  searchFtcScoutTeams,
  type FtcScoutEventHit,
  type FtcScoutTeamHit,
} from '../vendors/data/ftcscout';

interface SearchViewProps {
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

type SearchScope = 'all' | 'teams' | 'events';

const QUICK_HINTS = ['11115', '18422', 'NorCal', 'Championship', 'Texas'];

export const SearchView: React.FC<SearchViewProps> = ({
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
  const [query, setQuery] = React.useState('');
  const [scope, setScope] = React.useState<SearchScope>('all');
  const [regionFilter, setRegionFilter] = React.useState<string>('All');
  const [resultLimit, setResultLimit] = React.useState<number | null>(100);
  const [onlyWithMatches, setOnlyWithMatches] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [teams, setTeams] = React.useState<FtcScoutTeamHit[]>([]);
  const [events, setEvents] = React.useState<FtcScoutEventHit[]>([]);
  const [hasSearched, setHasSearched] = React.useState(false);
  const [expandedTeams, setExpandedTeams] = React.useState<Record<number, boolean>>({});
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const loadedTeamSet = React.useMemo(
    () => new Set((snapshot?.teams ?? []).map((t) => t.teamNumber)),
    [snapshot],
  );

  const runSearch = React.useCallback(
    async (
      qText: string,
      seasonVal: number,
      activeScope: SearchScope,
      hasMatchesOnly: boolean,
      regionVal: string,
      limitVal: number | null,
      signal?: AbortSignal,
    ) => {
      const trimmed = qText.trim();
      if (!trimmed && activeScope === 'teams' && regionVal === 'All') {
        setTeams([]);
        return;
      }

      setLoading(true);
      setError(null);
      try {
        const ftcCfg = vault.vendors.ftcscout;
        const canFetchTeams =
          activeScope !== 'events' && (Boolean(trimmed) || regionVal !== 'All');
        const [teamRes, eventRes] = await Promise.all([
          !canFetchTeams
            ? Promise.resolve([] as FtcScoutTeamHit[])
            : searchFtcScoutTeams(
                trimmed,
                seasonVal,
                ftcCfg,
                vault.globalProxyUrl,
                signal,
                limitVal,
                regionVal,
              ),
          activeScope === 'teams'
            ? Promise.resolve([] as FtcScoutEventHit[])
            : searchFtcScoutEvents(
                seasonVal,
                trimmed,
                ftcCfg,
                vault.globalProxyUrl,
                signal,
                {
                  hasMatches: hasMatchesOnly ? true : undefined,
                  limit: limitVal,
                  region: regionVal,
                },
              ),
        ]);

        if (signal?.aborted) return;
        setTeams(teamRes);
        setEvents(eventRes);
        setHasSearched(true);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [vault.vendors.ftcscout, vault.globalProxyUrl],
  );

  React.useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length === 1) return;
    if (trimmed.length === 0 && regionFilter === 'All' && !hasSearched) {
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      void runSearch(
        trimmed,
        vault.season,
        scope,
        onlyWithMatches,
        regionFilter,
        resultLimit,
        controller.signal,
      );
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [
    query,
    vault.season,
    scope,
    onlyWithMatches,
    regionFilter,
    resultLimit,
    runSearch,
    hasSearched,
  ]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(
      query,
      vault.season,
      scope,
      onlyWithMatches,
      regionFilter,
      resultLimit,
    );
  };

  const renderEventRow = (ev: FtcScoutEventHit, compact = false) => {
    const isTarget = vault.eventCode.toUpperCase() === ev.code.toUpperCase();
    const loc = [ev.venue, ev.city, ev.state, ev.country]
      .filter(Boolean)
      .join(' · ');
    const statusLabel = ev.ongoing
      ? 'Ongoing'
      : ev.finished
        ? 'Finished'
        : ev.hasMatches
          ? 'Has Matches'
          : 'Scheduled';

    return (
      <div
        key={ev.code}
        className={`flex flex-wrap items-center justify-between gap-3 ${
          compact
            ? 'py-2.5 px-3 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[6px]'
            : 'surface-card p-4'
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono-num font-bold text-xs px-2 py-0.5 bg-[var(--bg-hover)] border border-[var(--border-strong)] rounded-[4px]">
              {ev.code}
            </span>
            <span className="font-semibold text-sm truncate">{ev.name}</span>
            {ev.type && (
              <span className="px-2 py-0.5 text-[11px] font-mono-num bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-hairline)] rounded-[4px]">
                {ev.type}
              </span>
            )}
            <span
              className={`px-2 py-0.5 text-[11px] font-mono-num rounded-[4px] border ${
                ev.ongoing
                  ? 'bg-[var(--ok-fill)] text-[var(--ok-ink)] border-[var(--ok-border)]'
                  : ev.hasMatches
                    ? 'bg-[var(--blue-fill)] text-[var(--blue-ink)] border-[var(--blue-border)]'
                    : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-hairline)]'
              }`}
            >
              {statusLabel}
            </span>
          </div>
          <div className="text-xs text-[var(--text-muted)] mt-1 font-mono-num">
            {ev.start ? ev.start.slice(0, 10) : 'TBD'}
            {ev.end && ev.end !== ev.start ? ` → ${ev.end.slice(0, 10)}` : ''}
            {loc ? ` · ${loc}` : ''}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onSelectEventTarget(vault.season, ev.code, false)}
            className={`h-8 px-3 text-xs rounded-[6px] border inline-flex items-center gap-1.5 transition-colors ${
              isTarget
                ? 'bg-[var(--accent-orange-soft)] text-[var(--accent-orange)] border-[var(--accent-orange-border)] font-semibold'
                : 'btn-ghost'
            }`}
          >
            {isTarget ? <Check size={13} weight="bold" /> : <Crosshair size={13} />}
            <span>{isTarget ? 'Target Set' : 'Set Target'}</span>
          </button>
          <button
            type="button"
            disabled={isBatchRunning}
            onClick={() => onSelectEventTarget(vault.season, ev.code, true)}
            className="btn-primary h-8 px-3 text-xs inline-flex items-center gap-1.5"
          >
            <Play size={12} weight="fill" />
            <span>Scout Now</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <section className="surface-card-strong p-5 lg:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="font-display font-extrabold text-2xl sm:text-3xl">
              Search teams & events
            </h1>
            <p className="text-sm text-[var(--text-secondary)] mt-0.5">
              Inspect any team&apos;s multi-season career history, OPR splits, and upcoming competitions, or jump directly into scouting an event.
            </p>
          </div>

          <label className="text-xs flex items-center gap-2">
            <span className="text-[var(--text-muted)] font-mono-num">Season</span>
            <select
              value={vault.season}
              onChange={(e) => onChangeSeason(Number(e.target.value))}
              className="input-field h-8 px-2.5 font-mono-num text-xs"
            >
              <option value={2026}>2026–27</option>
              <option value={2025}>2025–26</option>
              <option value={2024}>2024–25</option>
              <option value={2023}>2023–24</option>
            </select>
          </label>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <MagnifyingGlass
              size={16}
              weight="bold"
              className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
            />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search team # or name (11115, Gluten Free) or event (NorCal, USMACMP)..."
              className="input-field w-full h-11 pl-10 pr-10 text-sm"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('');
                  setTeams([]);
                  setEvents([]);
                  setHasSearched(false);
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                <X size={15} weight="bold" />
              </button>
            )}
          </div>
          <button
            type="submit"
            disabled={loading || !isOnline}
            className="btn-primary h-11 px-5 text-xs inline-flex items-center justify-center gap-1.5 shrink-0"
          >
            <MagnifyingGlass size={14} weight="bold" />
            <span>{loading ? 'Searching...' : 'Search'}</span>
          </button>
        </form>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="inline-flex border border-[var(--border-hairline)] bg-[var(--bg-subtle)] rounded-[6px] p-1 gap-1">
              {(
                [
                  ['all', 'All Results'],
                  ['teams', 'Teams Only'],
                  ['events', 'Events Only'],
                ] as const
              ).map(([val, lbl]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setScope(val)}
                  className={`px-3 py-1 text-xs font-semibold rounded-[4px] ${
                    scope === val
                      ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                      : 'text-[var(--text-secondary)] border border-transparent'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>

            {scope !== 'teams' && (
              <label className="inline-flex items-center gap-1.5 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyWithMatches}
                  onChange={(e) => setOnlyWithMatches(e.target.checked)}
                  className="accent-[var(--accent-orange)]"
                />
                <span>Only with matches</span>
              </label>
            )}

            <select
              aria-label="Region filter"
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value)}
              className="input-field h-8 px-2.5 font-mono-num text-xs"
            >
              {FTC_REGION_OPTIONS.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Max search results"
              value={resultLimit === null ? 'all' : String(resultLimit)}
              onChange={(e) =>
                setResultLimit(
                  e.target.value === 'all' ? null : Number(e.target.value),
                )
              }
              className="input-field h-8 px-2.5 font-mono-num text-xs"
            >
              <option value="50">Limit 50</option>
              <option value="100">Limit 100</option>
              <option value="500">Limit 500</option>
              <option value="all">All Results</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-[var(--text-muted)] font-mono-num text-[11px]">
              Try:
            </span>
            {QUICK_HINTS.map((hint) => (
              <button
                key={hint}
                type="button"
                onClick={() => {
                  setQuery(hint);
                  void runSearch(
                    hint,
                    vault.season,
                    scope,
                    onlyWithMatches,
                    regionFilter,
                    resultLimit,
                  );
                }}
                className="px-2 py-0.5 font-mono-num text-xs bg-[var(--bg-subtle)] hover:bg-[var(--accent-orange-soft)] hover:text-[var(--accent-orange)] border border-[var(--border-hairline)] rounded-[4px] transition-colors"
              >
                {hint}
              </button>
            ))}
          </div>
        </div>

        {!isOnline && (
          <div className="p-3 bg-[var(--warn-fill)] border border-[var(--warn-border)] rounded-[6px] text-xs text-[var(--warn-ink)] flex items-center gap-2">
            <WarningCircle size={16} weight="bold" />
            <span>
              Browser is offline. Registry search requires network access; open Field, Matches, or Picklist for cached snapshots.
            </span>
          </div>
        )}

        {error && (
          <div className="p-3 bg-[var(--red-fill)] border border-[var(--red-border)] rounded-[6px] text-xs text-[var(--red-ink)] flex items-center gap-2">
            <WarningCircle size={16} weight="bold" />
            <span>{error}</span>
          </div>
        )}
      </section>

      {scope !== 'events' &&
        (teams.length > 0 || (hasSearched && (query.trim() || regionFilter !== 'All'))) && (
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <UsersThree size={16} weight="bold" className="text-[var(--accent-orange)]" />
              <h2 className="text-sm font-semibold">
                Teams ({teams.length})
              </h2>
            </div>
            {teams.length > 0 && (
              <button
                type="button"
                disabled={isBatchRunning}
                onClick={() => onBatchScoutTeams(teams.map((t) => t.number))}
                className="btn-primary h-8 px-3 text-xs inline-flex items-center gap-1.5"
              >
                <Play size={12} weight="fill" />
                <span>Batch Scout All {teams.length} Shown Teams</span>
              </button>
            )}
          </div>

          {teams.length === 0 ? (
            <div className="surface-card p-5 text-xs text-[var(--text-muted)]">
              No FTC teams matched &ldquo;{query}&rdquo; on FTCScout.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {teams.map((t) => {
                const isOurTeam = t.number === vault.ourTeamNumber;
                const inSnapshot = loadedTeamSet.has(t.number);
                const isExpanded = Boolean(expandedTeams[t.number]);
                const loc = [t.city, t.state, t.country].filter(Boolean).join(', ');

                return (
                  <div
                    key={t.number}
                    className={`surface-card p-4 space-y-3 ${
                      isOurTeam ? 'border-[var(--accent-orange-border)]' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={() => onOpenTeamDossier(t)}
                          className="text-left group"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono-num font-extrabold text-xl leading-none group-hover:text-[var(--accent-orange)] transition-colors">
                              #{t.number}
                            </span>
                            <span className="font-semibold text-sm truncate group-hover:underline">
                              {t.name}
                            </span>
                            {isOurTeam && (
                              <span className="px-1.5 py-0.5 text-[10px] font-mono-num bg-[var(--accent-orange)] text-white rounded-[4px]">
                                Our Team
                              </span>
                            )}
                          </div>
                        </button>
                        <div className="text-xs text-[var(--text-muted)] mt-1 truncate">
                          {loc || 'Location unlisted'}
                          {t.rookieYear ? ` · Joined ${t.rookieYear}` : ''}
                          {t.schoolName ? ` · ${t.schoolName}` : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onOpenTeamDossier(t)}
                          className="btn-ghost h-8 px-2.5 text-xs inline-flex items-center gap-1"
                          aria-label="View full multi-season career history & dossier"
                        >
                          <FolderOpen size={13} />
                          <span>{inSnapshot ? 'Dossier' : 'History'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onSetOurTeam(t.number)}
                          className={`h-8 px-2.5 text-xs rounded-[6px] border inline-flex items-center gap-1 transition-colors ${
                            isOurTeam
                              ? 'bg-[var(--accent-orange-soft)] text-[var(--accent-orange)] border-[var(--accent-orange-border)] font-semibold'
                              : 'btn-ghost'
                          }`}
                        >
                          {isOurTeam ? <Check size={12} weight="bold" /> : null}
                          <span>{isOurTeam ? 'Our Team' : 'Set Ours'}</span>
                        </button>
                      </div>
                    </div>

                    {t.quickStats?.tot !== undefined ? (
                      <div className="grid grid-cols-4 gap-2 text-center font-mono-num text-xs bg-[var(--bg-subtle)] p-2.5 rounded-[6px] border border-[var(--border-hairline)]">
                        <div>
                          <div className="text-[10px] text-[var(--text-muted)]">
                            Tot OPR
                          </div>
                          <div className="font-bold text-[var(--accent-orange)]">
                            {t.quickStats.tot.toFixed(1)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--text-muted)]">
                            Auto
                          </div>
                          <div className="font-semibold">
                            {t.quickStats.auto?.toFixed(1) ?? '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--text-muted)]">
                            TeleOp
                          </div>
                          <div className="font-semibold">
                            {t.quickStats.dc?.toFixed(1) ?? '—'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--text-muted)]">
                            Endgame
                          </div>
                          <div className="font-semibold">
                            {t.quickStats.eg?.toFixed(1) ?? '—'}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="text-xs font-mono-num text-[var(--text-muted)]">
                        No {vault.season} QuickStats computed yet.
                      </div>
                    )}

                    <div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedTeams((prev) => ({
                            ...prev,
                            [t.number]: !prev[t.number],
                          }))
                        }
                        className="text-xs font-mono-num font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1"
                      >
                        {isExpanded ? <CaretDown size={13} /> : <CaretRight size={13} />}
                        <span>
                          {vault.season} Events ({t.events.length})
                        </span>
                      </button>

                      {isExpanded && (
                        <div className="mt-2 space-y-1.5">
                          {t.events.length === 0 ? (
                            <div className="text-xs text-[var(--text-muted)]">
                              No events registered for {vault.season}.
                            </div>
                          ) : (
                            t.events.map((ev) => renderEventRow(ev, true))
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {scope !== 'teams' && (events.length > 0 || hasSearched) && (
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <CalendarBlank size={16} weight="bold" className="text-[var(--accent-orange)]" />
            <h2 className="text-sm font-semibold">
              Competitions & Events ({events.length})
            </h2>
          </div>

          {events.length === 0 ? (
            <div className="surface-card p-5 text-xs text-[var(--text-muted)]">
              No events matched &ldquo;{query}&rdquo; in season {vault.season}.
            </div>
          ) : (
            <div className="space-y-2.5">{events.map((ev) => renderEventRow(ev))}</div>
          )}
        </section>
      )}
    </div>
  );
};
