import React from 'react';
import {
  Binoculars,
  CaretDown,
  CaretRight,
  Check,
  Copy,
  DownloadSimple,
  FileText,
  Printer,
  Sparkle,
  Trophy,
  Warning,
} from '@phosphor-icons/react';
import {
  effectiveTotalOpr,
  type FieldBenchmarks,
  type MatchProjection,
  type PicklistEntry,
  type UpcomingTeamRelations,
} from '../core/analytics';
import { TeamHoverTooltip } from '../components/TeamHoverTooltip';
import { MatchDetailBreakdown } from '../components/MatchDetailBreakdown';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import {
  buildReportAiBriefPrompt,
  buildScoutingReportData,
  buildTeamScoringRows,
  generateMarkdownReport,
  TEAM_SCORING_COLUMNS,
  TEAM_SCORING_HEADING,
} from '../core/reportGenerator';
import type {
  AiBrief,
  EventMatchSummary,
  ScoutingStatsMode,
  ScoutSnapshot,
  VendorVault,
} from '../core/types';
import { DEFAULT_LLM_MODELS, generateLlmText } from '../vendors/llm/providers';
import {
  capitalizeLabel,
  formatAllianceLabel,
  formatVendorLabel,
} from '../utils/formatters';

interface ReportViewProps {
  snapshot: ScoutSnapshot;
  benchmarks: FieldBenchmarks;
  projections: MatchProjection[];
  picklist: PicklistEntry[];
  matchSummary: EventMatchSummary;
  statsMode: ScoutingStatsMode;
  onChangeStatsMode: (mode: ScoutingStatsMode) => void;
  upcomingRelations: UpcomingTeamRelations;
  vault: VendorVault;
  onSelectTeam: (teamNumber: number) => void;
  onSelectMatch: (matchKey: string) => void;
  onSaveAiBrief: (brief: AiBrief) => void;
}

function fmtOpt(val: number | null | undefined, digits = 1): string {
  return typeof val === 'number' && Number.isFinite(val) ? val.toFixed(digits) : '—';
}

export const ReportView: React.FC<ReportViewProps> = ({
  snapshot,
  benchmarks,
  projections,
  picklist,
  matchSummary,
  statsMode,
  onChangeStatsMode,
  upcomingRelations,
  vault,
  onSelectTeam,
  onSelectMatch,
  onSaveAiBrief,
}) => {
  const [copied, setCopied] = React.useState(false);
  const [includeTeamScoring, setIncludeTeamScoring] = React.useState(false);
  const [aiLoading, setAiLoading] = React.useState(false);
  const [aiError, setAiError] = React.useState<string | null>(null);
  const [expandedMatchKeys, setExpandedMatchKeys] = React.useState<
    Record<string, boolean>
  >({});

  const report = React.useMemo(
    () =>
      buildScoutingReportData({
        snapshot,
        benchmarks,
        projections,
        picklist,
        matchSummary,
        statsMode,
      }),
    [snapshot, benchmarks, projections, picklist, matchSummary, statsMode],
  );
  const teamScoringRows = React.useMemo(
    () => (includeTeamScoring ? buildTeamScoringRows(snapshot.teams) : []),
    [includeTeamScoring, snapshot.teams],
  );

  const aiBrief = snapshot.aiBriefs['report:main'];
  const validTeamSet = React.useMemo(
    () => new Set(snapshot.teams.map((t) => t.teamNumber)),
    [snapshot.teams],
  );

  const handleGenerateAiBrief = async () => {
    setAiError(null);
    setAiLoading(true);
    const activeLlm = vault.activeLlmVendor;
    const cfg = vault.vendors[activeLlm];
    try {
      const { system, user } = buildReportAiBriefPrompt(report);
      const text = await generateLlmText(
        activeLlm,
        cfg,
        system,
        user,
        vault.globalProxyUrl,
      );
      onSaveAiBrief({
        id: 'report:main',
        kind: 'report',
        targetKey: 'main',
        vendor: activeLlm,
        model: llmModel(activeLlm, cfg.model),
        content: text,
        createdAt: new Date().toISOString(),
      });
    } catch (err) {
      setAiError(err instanceof Error ? err.message : String(err));
    } finally {
      setAiLoading(false);
    }
  };

  const handleCopyMarkdown = async () => {
    const md = generateMarkdownReport(report, aiBrief?.content, { includeTeamScoring });
    try {
      await navigator.clipboard.writeText(md);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback if clipboard API unavailable
    }
  };

  const handleDownloadMarkdown = () => {
    const md = generateMarkdownReport(report, aiBrief?.content, { includeTeamScoring });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${snapshot.season}-${snapshot.eventCode}-scouting-report.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const {
    ourTeam,
    ourAnalytics,
    topContenders,
    allianceShortlist,
    ourSchedule,
    pitActionList,
    vendorConflicts,
    keyTakeaways,
  } = report;

  const maxOurPhase = Math.max(
    40,
    ourTeam ? effectiveTotalOpr(ourTeam) : 0,
    benchmarks.top4CutoffOpr,
  );

  return (
    <div className="space-y-5 print-report">
      {/* Top Action Bar (hidden on print) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display font-extrabold text-2xl">
            Comprehensive Scouting Report
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            Print-ready tournament briefing combining cross-vendor telemetry, match-aggregated OPR/CCWM, alliance fit, and schedule risk.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex border border-[var(--border-hairline)] bg-[var(--bg-surface)] rounded-[6px] p-1 gap-1">
            <button
              type="button"
              onClick={() => onChangeStatsMode('blended')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-[4px] ${
                statsMode === 'blended'
                  ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border border-[var(--border-strong)]'
                  : 'text-[var(--text-secondary)] border border-transparent'
              }`}
            >
              Blended
            </button>
            <button
              type="button"
              disabled={matchSummary.playedMatches === 0}
              onClick={() => onChangeStatsMode('matches')}
              className={`px-2.5 py-1 text-xs font-semibold rounded-[4px] disabled:opacity-45 disabled:cursor-not-allowed ${
                statsMode === 'matches'
                  ? 'bg-[var(--accent-orange-soft)] text-[var(--accent-orange)] border border-[var(--accent-orange-border)]'
                  : 'text-[var(--text-secondary)] border border-transparent'
              }`}
            >
              Event Matches
            </button>
          </div>

          <label className="inline-flex h-8 items-center gap-2 px-2 text-xs font-medium text-[var(--text-secondary)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeTeamScoring}
              onChange={(event) => setIncludeTeamScoring(event.target.checked)}
              className="accent-[var(--accent-orange)]"
            />
            Include all team scoring details
          </label>

          <button
            type="button"
            onClick={handleGenerateAiBrief}
            disabled={aiLoading}
            className="btn-ghost h-8 px-3 text-xs inline-flex items-center gap-1.5"
          >
            <Sparkle size={14} weight="fill" className="text-[var(--accent-orange)]" />
            {aiLoading ? 'Drafting...' : aiBrief ? 'Refresh AI Brief' : 'AI Executive Brief'}
          </button>

          <button
            type="button"
            onClick={handleCopyMarkdown}
            className="btn-ghost h-8 px-3 text-xs inline-flex items-center gap-1.5"
          >
            {copied ? (
              <>
                <Check size={14} weight="bold" className="text-[var(--ok-ink)]" />
                Copied
              </>
            ) : (
              <>
                <Copy size={14} weight="bold" />
                Copy MD
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="btn-ghost h-8 px-3 text-xs inline-flex items-center gap-1.5"
          >
            <DownloadSimple size={14} weight="bold" />
            Export .md
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="btn-primary h-8 px-3.5 text-xs inline-flex items-center gap-1.5"
          >
            <Printer size={14} weight="bold" />
            Print / PDF
          </button>
        </div>
      </div>

      {aiError && (
        <div className="no-print p-3 bg-[var(--red-fill)] border border-[var(--red-border)] rounded-[6px] text-xs text-[var(--red-ink)]">
          {aiError}
        </div>
      )}

      {/* 1. Executive Header + Key Takeaways */}
      <section className="surface-card-strong p-5 space-y-4 print-section">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--border-hairline)] pb-4">
          <div>
            <div className="inline-flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-sans font-medium text-[var(--accent-orange)]">
                <FileText size={13} weight="bold" />
                {snapshot.season} · {snapshot.eventCode} ·{' '}
                {statsMode === 'matches' ? 'Event Match OPR Model' : 'Blended Model'}
              </div>
              {snapshot.eventMeta.liveAuthority === 'first' ? (
                <span className="px-2 py-0.5 text-[10px] font-mono-num bg-[var(--ok-fill)] text-[var(--ok-ink)] border border-[var(--ok-border)] rounded-[4px]">
                  Live · FIRST Official
                </span>
              ) : (
                snapshot.eventMeta.ongoing && (
                  <span className="px-2 py-0.5 text-[10px] font-mono-num bg-[var(--warn-fill)] text-[var(--warn-ink)] border border-[var(--warn-border)] rounded-[4px]">
                    Live · Enable FIRST API
                  </span>
                )
              )}
            </div>
            <h2 className="font-display font-extrabold text-2xl mt-1">
              {snapshot.eventMeta.name}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              Focus Team #{snapshot.ourTeamNumber}
              {ourTeam ? ` (${ourTeam.name})` : ''} · {snapshot.teams.length} teams ·{' '}
              {matchSummary.playedMatches}/{matchSummary.totalMatches} matches played
            </p>
          </div>
          <div className="text-right text-[11px] font-mono-num text-[var(--text-muted)]">
            <div>Sources: {snapshot.eventMeta.sources.map((s) => formatVendorLabel(s)).join(', ')}</div>
            <div>Generated {new Date(report.generatedAt).toLocaleString()}</div>
          </div>
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-[var(--text-primary)]">
            Executive Takeaways
          </h3>
          <ul className="space-y-1.5 text-[13px] text-[var(--text-primary)]">
            {keyTakeaways.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2 leading-relaxed">
                <span className="font-mono-num text-[var(--accent-orange)] font-bold">
                  0{idx + 1}
                </span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>

        {aiBrief && (
          <div className="p-3.5 bg-[var(--bg-subtle)] border border-[var(--accent-orange-border)] rounded-[6px] space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono-num text-[var(--accent-orange)]">
              <span>
                AI Executive Briefing · {formatVendorLabel(aiBrief.vendor)} ({aiBrief.model})
              </span>
              <span className="text-[var(--text-muted)]">
                {new Date(aiBrief.createdAt).toLocaleTimeString()}
              </span>
            </div>
            <MarkdownRenderer
              content={aiBrief.content}
              size="xs"
              validTeamSet={validTeamSet}
              onSelectTeam={onSelectTeam}
            />
          </div>
        )}
      </section>

      {/* 2. Our Robot Phase Profile + Competition Match Telemetry */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-6 surface-card p-5 space-y-3.5 print-section">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-base">
              Our Robot Profile #{snapshot.ourTeamNumber}
            </h3>
            {ourTeam && (
              <span className="text-xs font-mono-num text-[var(--text-secondary)]">
                Rk {ourTeam.stats.eventRank ?? '—'} · {ourTeam.stats.wins}-
                {ourTeam.stats.losses}-{ourTeam.stats.ties}
              </span>
            )}
          </div>

          {ourTeam && ourAnalytics ? (
            <>
              <div className="space-y-2.5 text-xs">
                {(
                  [
                    ['Total OPR', effectiveTotalOpr(ourTeam), benchmarks.medianTotalOpr, ourAnalytics.totalPercentile],
                    ['Auto OPR', ourTeam.stats.autoOpr ?? 0, benchmarks.medianAutoOpr, ourAnalytics.autoPercentile],
                    ['TeleOp OPR', ourTeam.stats.teleopOpr ?? 0, benchmarks.medianTeleopOpr, ourAnalytics.teleopPercentile],
                    ['Endgame OPR', ourTeam.stats.endgameOpr ?? 0, benchmarks.medianEndgameOpr, ourAnalytics.endgamePercentile],
                  ] as const
                ).map(([label, val, med, pct]) => {
                  const wUs = Math.min(100, Math.round((val / maxOurPhase) * 100));
                  const wMed = Math.min(100, Math.round((med / maxOurPhase) * 100));
                  return (
                    <div key={label} className="space-y-1">
                      <div className="flex justify-between font-mono-num">
                        <span className="font-sans font-medium text-[var(--text-secondary)]">
                          {label}
                        </span>
                        <span>
                          <strong className="text-[var(--text-primary)]">{val.toFixed(1)}</strong>
                          <span className="text-[var(--text-muted)]">
                            {' '}
                            vs med {med.toFixed(1)} · {pct}th pct
                          </span>
                        </span>
                      </div>
                      <div className="relative h-2 bg-[var(--bg-subtle)] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-[var(--accent-orange)]"
                          style={{ width: `${wUs}%` }}
                        />
                        <div
                          aria-label={`Field Median ${med.toFixed(1)}`}
                          className="absolute top-0 bottom-0 w-0.5 bg-[var(--text-primary)]/70"
                          style={{ left: `${wMed}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              {ourTeam.matchAggregates && ourTeam.matchAggregates.matchesPlayed > 0 && (
                <div className="grid grid-cols-4 gap-2 pt-2 border-t border-[var(--border-hairline)] font-mono-num text-xs">
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">Ev OPR</div>
                    <div className="font-bold">{fmtOpt(ourTeam.matchAggregates.opr)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">DPR</div>
                    <div className="font-bold">{fmtOpt(ourTeam.matchAggregates.dpr)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">CCWM</div>
                    <div className="font-bold text-[var(--ok-ink)]">
                      {fmtOpt(ourTeam.matchAggregates.ccwm)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--text-muted)]">Trend</div>
                    <div className="font-bold">
                      {ourTeam.matchAggregates.recentTrend !== null
                        ? `${ourTeam.matchAggregates.recentTrend >= 0 ? '+' : ''}${ourTeam.matchAggregates.recentTrend.toFixed(1)}`
                        : '—'}
                    </div>
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">
              Team #{snapshot.ourTeamNumber} is not present in this snapshot roster.
            </p>
          )}
        </section>

        <section className="lg:col-span-6 surface-card p-5 space-y-3.5 print-section">
          <div className="flex items-center justify-between">
            <h3 className="font-display font-bold text-base">
              Competition Match Telemetry
            </h3>
            <span className="text-xs font-mono-num text-[var(--text-muted)]">
              {matchSummary.qualCount} Qual · {matchSummary.playoffCount} Playoff
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 font-mono-num text-xs">
            <div className="p-2.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[6px]">
              <div className="text-[10px] text-[var(--text-muted)]">Matches Played</div>
              <div className="text-base font-bold mt-0.5">
                {matchSummary.playedMatches} / {matchSummary.totalMatches}
              </div>
            </div>
            <div className="p-2.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[6px]">
              <div className="text-[10px] text-[var(--text-muted)]">Avg Win Score</div>
              <div className="text-base font-bold mt-0.5">
                {fmtOpt(matchSummary.avgWinningScore)}
              </div>
            </div>
            <div className="p-2.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[6px]">
              <div className="text-[10px] text-[var(--text-muted)]">Red / Blue Wins</div>
              <div className="text-base font-bold mt-0.5">
                <span className="text-[var(--red-ink)]">{matchSummary.redWins}</span>
                {' / '}
                <span className="text-[var(--blue-ink)]">{matchSummary.blueWins}</span>
              </div>
            </div>
            <div className="p-2.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[6px]">
              <div className="text-[10px] text-[var(--text-muted)]">Avg Auto</div>
              <div className="text-base font-bold mt-0.5 text-[var(--ok-ink)]">
                {fmtOpt(matchSummary.avgAutoScore)}
              </div>
            </div>
            <div className="p-2.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[6px]">
              <div className="text-[10px] text-[var(--text-muted)]">Avg TeleOp</div>
              <div className="text-base font-bold mt-0.5 text-[var(--blue-ink)]">
                {fmtOpt(matchSummary.avgTeleopScore)}
              </div>
            </div>
            <div className="p-2.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[6px]">
              <div className="text-[10px] text-[var(--text-muted)]">Avg Endgame</div>
              <div className="text-base font-bold mt-0.5 text-[var(--accent-orange)]">
                {fmtOpt(matchSummary.avgEndgameScore)}
              </div>
            </div>
          </div>

          {matchSummary.highScoreMatch && (
            <div className="p-2.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[6px] text-xs flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold">
                <Trophy size={13} weight="fill" className="text-[var(--accent-orange)]" />
                High Score: {matchSummary.highScoreMatch.score} pts ({matchSummary.highScoreMatch.label})
              </span>
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-mono-num text-[var(--text-secondary)]">
                  {formatAllianceLabel(matchSummary.highScoreMatch.alliance)}:{' '}
                  {matchSummary.highScoreMatch.teams.map((n) => `#${n}`).join(' + ')}
                </span>
                <button
                  type="button"
                  onClick={() => onSelectMatch(matchSummary.highScoreMatch!.matchKey)}
                  className="no-print text-[11px] font-mono-num text-[var(--accent-orange)] hover:underline"
                >
                  View Score Details
                </button>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* 3. Top 10 Field Contenders */}
      <section className="surface-card overflow-hidden print-section">
        <div className="px-5 py-3.5 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] flex items-center justify-between">
          <h3 className="font-display font-bold text-base">
            Top 10 Field Contenders (Season vs Match-Aggregated OPR)
          </h3>
          <span className="text-xs font-mono-num text-[var(--text-muted)]">
            Top-4 Cutoff: {benchmarks.top4CutoffOpr.toFixed(1)} OPR
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[var(--bg-subtle)]/50 border-b border-[var(--border-hairline)] text-[11px] font-sans font-medium text-[var(--text-muted)]">
                <th className="py-2.5 px-3 text-left font-medium">#</th>
                <th className="py-2.5 px-3 text-left font-medium">Team</th>
                <th className="py-2.5 px-3 text-center font-medium">Rk</th>
                <th className="py-2.5 px-3 text-center font-medium">W-L-T</th>
                <th className="py-2.5 px-3 text-right font-medium">Avg RP</th>
                <th className="py-2.5 px-3 text-right font-medium">Eff OPR</th>
                <th className="py-2.5 px-3 text-right font-medium">Ev OPR</th>
                <th className="py-2.5 px-3 text-right font-medium">DPR</th>
                <th className="py-2.5 px-3 text-right font-medium">CCWM</th>
                <th className="py-2.5 px-3 text-right font-medium">A / T / E</th>
                <th className="py-2.5 px-3 text-right font-medium">High</th>
              </tr>
            </thead>
            <tbody>
              {topContenders.map((t, idx) => {
                const m = t.matchAggregates;
                const isUs = t.teamNumber === snapshot.ourTeamNumber;
                return (
                  <tr
                    key={t.teamNumber}
                    onClick={() => onSelectTeam(t.teamNumber)}
                    className={`border-b border-[var(--border-hairline)] last:border-b-0 cursor-pointer ${
                      isUs
                        ? 'bg-[var(--accent-orange-soft)]'
                        : 'hover:bg-[var(--bg-hover)]/60'
                    }`}
                  >
                    <td className="py-2.5 px-3 font-mono-num text-[var(--text-muted)]">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-3">
                      <TeamHoverTooltip
                        team={t}
                        teamNumber={t.teamNumber}
                        isOurTeam={isUs}
                        upcomingOpponentMatches={
                          upcomingRelations.opponents[t.teamNumber]
                        }
                        upcomingPartnerMatches={
                          upcomingRelations.partners[t.teamNumber]
                        }
                      >
                        <span>
                          <span className="font-mono-num font-bold mr-1.5">
                            #{t.teamNumber}
                          </span>
                          <span className="font-medium">{t.name}</span>
                        </span>
                      </TeamHoverTooltip>
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono-num">
                      {t.stats.eventRank ?? '—'}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono-num">
                      {t.stats.wins}-{t.stats.losses}-{t.stats.ties}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num font-semibold">
                      {(t.rpSummary?.officialRankingScore ?? t.rpSummary?.avgRp) !==
                        undefined &&
                      (t.rpSummary?.officialRankingScore ?? t.rpSummary?.avgRp) !==
                        null
                        ? (
                            t.rpSummary!.officialRankingScore ??
                            t.rpSummary!.avgRp!
                          ).toFixed(2)
                        : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-[13px] font-extrabold text-[var(--accent-orange)]">
                      {effectiveTotalOpr(t).toFixed(1)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num">
                      {fmtOpt(m?.opr)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-[var(--text-secondary)]">
                      {fmtOpt(m?.dpr)}
                    </td>
                    <td
                      className={`py-2.5 px-3 text-right font-mono-num font-semibold ${
                        (m?.ccwm ?? 0) > 0
                          ? 'text-[var(--ok-ink)]'
                          : (m?.ccwm ?? 0) < 0
                            ? 'text-[var(--red-ink)]'
                            : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {m?.ccwm !== null && m?.ccwm !== undefined
                        ? `${m.ccwm >= 0 ? '+' : ''}${m.ccwm.toFixed(1)}`
                        : '—'}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-[var(--text-secondary)] whitespace-nowrap">
                      {fmtOpt(t.stats.autoOpr, 0)} / {fmtOpt(t.stats.teleopOpr, 0)} /{' '}
                      {fmtOpt(t.stats.endgameOpr, 0)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num">
                      {m?.maxScore ?? '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. Alliance Selection Shortlist + Our Match Schedule */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <section className="lg:col-span-6 surface-card overflow-hidden print-section">
          <div className="px-5 py-3.5 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)]">
            <h3 className="font-display font-bold text-base">
              Alliance Selection Shortlist (Top 8)
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="bg-[var(--bg-subtle)]/50 border-b border-[var(--border-hairline)] text-[11px] font-sans font-medium text-[var(--text-muted)]">
                  <th className="py-2 px-3 text-left font-medium">Pick</th>
                  <th className="py-2 px-3 text-left font-medium">Team</th>
                  <th className="py-2 px-3 text-right font-medium">Fit</th>
                  <th className="py-2 px-3 text-right font-medium">OPR</th>
                  <th className="py-2 px-3 text-left font-medium">Strategic Fit</th>
                </tr>
              </thead>
              <tbody>
                {allianceShortlist.map((e) => (
                  <tr
                    key={e.team.teamNumber}
                    onClick={() => onSelectTeam(e.team.teamNumber)}
                    className="border-b border-[var(--border-hairline)] last:border-b-0 cursor-pointer hover:bg-[var(--bg-hover)]/60"
                  >
                    <td className="py-2 px-3 font-mono-num font-bold text-[var(--accent-orange)]">
                      #{e.rank}
                    </td>
                    <td className="py-2 px-3">
                      <span className="font-mono-num font-bold mr-1">
                        #{e.team.teamNumber}
                      </span>
                      <span>{e.team.name}</span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono-num font-semibold">
                      {e.compositeScore}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-num">
                      {effectiveTotalOpr(e.team).toFixed(1)}
                    </td>
                    <td className="py-2 px-3 text-[11px] text-[var(--text-secondary)]">
                      {e.fitHighlights.join(', ') || 'Balanced depth'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-6 surface-card overflow-hidden print-section">
          <div className="px-5 py-3.5 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)]">
            <h3 className="font-display font-bold text-base">
              Our Match Schedule &amp; Win Outlook (#{snapshot.ourTeamNumber})
            </h3>
          </div>
          {ourSchedule.length === 0 ? (
            <div className="p-5 text-xs text-[var(--text-muted)]">
              No scheduled matches recorded for Team #{snapshot.ourTeamNumber} yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="bg-[var(--bg-subtle)]/50 border-b border-[var(--border-hairline)] text-[11px] font-sans font-medium text-[var(--text-muted)]">
                    <th className="py-2 px-3 text-left font-medium">Match</th>
                    <th className="py-2 px-3 text-left font-medium">Partner</th>
                    <th className="py-2 px-3 text-left font-medium">Opponents</th>
                    <th className="py-2 px-3 text-right font-medium">Result / Proj</th>
                    <th className="py-2 px-3 text-right font-medium">Win%</th>
                  </tr>
                </thead>
                <tbody>
                  {ourSchedule.map((p) => {
                    const prob =
                      p.ourAlliance === 'red' ? p.redWinProb : 1 - p.redWinProb;
                    const isMatchExp = Boolean(expandedMatchKeys[p.match.matchKey]);
                    const hasScores = Boolean(p.match.played && p.match.scores);
                    return (
                      <React.Fragment key={p.match.matchKey}>
                        <tr className="border-b border-[var(--border-hairline)] last:border-b-0">
                          <td className="py-2 px-3 font-mono-num font-bold">
                            {hasScores ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedMatchKeys((prev) => ({
                                    ...prev,
                                    [p.match.matchKey]: !prev[p.match.matchKey],
                                  }))
                                }
                                aria-label={`Toggle detailed breakdown for ${p.match.label}`}
                                className={`inline-flex items-center gap-1 hover:underline ${
                                  p.ourAlliance === 'red'
                                    ? 'text-[var(--red-ink)]'
                                    : 'text-[var(--blue-ink)]'
                                }`}
                              >
                                <span className="no-print">
                                  {isMatchExp ? (
                                    <CaretDown size={11} weight="bold" />
                                  ) : (
                                    <CaretRight size={11} weight="bold" />
                                  )}
                                </span>
                                <span>{p.match.label}</span>
                              </button>
                            ) : (
                              <span
                                className={
                                  p.ourAlliance === 'red'
                                    ? 'text-[var(--red-ink)]'
                                    : 'text-[var(--blue-ink)]'
                                }
                              >
                                {p.match.label}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 font-mono-num">
                            {p.ourPartner ? (
                              <button
                                type="button"
                                onClick={() => onSelectTeam(p.ourPartner!)}
                                className="hover:text-[var(--accent-orange)] underline decoration-dotted"
                              >
                                #{p.ourPartner}
                              </button>
                            ) : (
                              '—'
                            )}
                          </td>
                          <td className="py-2 px-3 font-mono-num text-[var(--text-secondary)]">
                            {p.opponents.map((n, idx) => (
                              <React.Fragment key={n}>
                                {idx > 0 ? ', ' : ''}
                                <button
                                  type="button"
                                  onClick={() => onSelectTeam(n)}
                                  className="hover:text-[var(--accent-orange)] underline decoration-dotted"
                                >
                                  #{n}
                                </button>
                              </React.Fragment>
                            ))}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num">
                            {hasScores && p.match.scores ? (
                              <button
                                type="button"
                                onClick={() => onSelectMatch(p.match.matchKey)}
                                aria-label={`Open full score details for ${p.match.label}`}
                                className="px-1.5 py-0.5 rounded-[4px] hover:bg-[var(--bg-hover)] hover:text-[var(--accent-orange)] font-semibold transition-colors"
                              >
                                {p.match.scores.redTotal}-{p.match.scores.blueTotal}
                              </button>
                            ) : (
                              `${p.redProjected.total.toFixed(0)}-${p.blueProjected.total.toFixed(0)}`
                            )}
                          </td>
                          <td className="py-2 px-3 text-right font-mono-num font-semibold">
                            {Math.round(prob * 100)}%
                          </td>
                        </tr>
                        {isMatchExp && hasScores && (
                          <tr className="bg-[var(--bg-subtle)]/50 border-b border-[var(--border-hairline)]">
                            <td colSpan={5} className="p-2.5">
                              <MatchDetailBreakdown
                                match={p.match}
                                observation={
                                  snapshot.matchObservations?.[p.match.matchKey]
                                }
                                onSelectTeam={onSelectTeam}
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
      </div>

      {/* 5. Pit Scouting Action List + Cross-Vendor Conflicts */}
      {(pitActionList.length > 0 ||
        vendorConflicts.teamConflicts.length > 0 ||
        vendorConflicts.matchConflicts.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <section className="lg:col-span-6 surface-card p-5 space-y-2.5 print-section">
            <h3 className="font-display font-bold text-base flex items-center gap-1.5">
              <Binoculars size={16} weight="bold" className="text-[var(--accent-orange)]" />
              Pit Scouting Action List ({pitActionList.length})
            </h3>
            {pitActionList.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                All teams have baseline season metrics and pit notes recorded.
              </p>
            ) : (
              <ul className="space-y-1.5 text-xs">
                {pitActionList.slice(0, 10).map(({ team, analytics }) => (
                  <li
                    key={team.teamNumber}
                    className="flex items-start justify-between gap-2 py-1 border-b border-[var(--border-hairline)] last:border-b-0"
                  >
                    <div>
                      <button
                        type="button"
                        onClick={() => onSelectTeam(team.teamNumber)}
                        className="font-mono-num font-bold hover:text-[var(--accent-orange)] mr-1.5"
                      >
                        #{team.teamNumber}
                      </button>
                      <span className="font-medium mr-1.5">{team.name}</span>
                      <span className="text-[var(--text-secondary)]">
                        — {analytics.pitReasons.join('; ')}
                      </span>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 text-[10px] font-mono-num rounded-[4px] border shrink-0 ${
                        analytics.pitPriority === 'high'
                          ? 'bg-[var(--warn-fill)] text-[var(--warn-ink)] border-[var(--warn-border)]'
                          : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
                      }`}
                    >
                      {capitalizeLabel(analytics.pitPriority)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="lg:col-span-6 surface-card p-5 space-y-2.5 print-section">
            <h3 className="font-display font-bold text-base flex items-center gap-1.5">
              <Warning size={16} weight="bold" className="text-[var(--warn-ink)]" />
              Cross-Vendor Conflicts (
              {vendorConflicts.teamConflicts.length +
                vendorConflicts.matchConflicts.length}
              )
            </h3>
            {vendorConflicts.teamConflicts.length === 0 &&
            vendorConflicts.matchConflicts.length === 0 ? (
              <p className="text-xs text-[var(--text-muted)]">
                No vendor stat or match score discrepancies detected.
              </p>
            ) : (
              <ul className="space-y-1.5 text-xs text-[var(--text-secondary)]">
                {vendorConflicts.teamConflicts.map(({ team, conflicts }) => (
                  <li key={team.teamNumber}>
                    <button
                      type="button"
                      onClick={() => onSelectTeam(team.teamNumber)}
                      className="font-mono-num font-bold text-[var(--text-primary)] hover:text-[var(--accent-orange)] mr-1.5"
                    >
                      #{team.teamNumber}
                    </button>
                    {conflicts.map((c) => c.message).join(' ')}
                  </li>
                ))}
                {vendorConflicts.matchConflicts.map(({ match, conflicts }) => (
                  <li key={match.matchKey}>
                    <span className="font-mono-num font-bold text-[var(--text-primary)] mr-1.5">
                      {match.label}
                    </span>
                    {conflicts.map((c) => c.message).join(' ')}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      )}

      {includeTeamScoring && (
        <section className="surface-card" aria-labelledby="report-team-scoring-heading">
          <h3
            id="report-team-scoring-heading"
            className="px-5 py-3.5 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] font-display font-bold text-base print:break-after-avoid"
          >
            {TEAM_SCORING_HEADING}
          </h3>
          {teamScoringRows.length === 0 ? (
            <p className="px-5 py-4 text-xs text-[var(--text-muted)]">
              No teams are available in this snapshot.
            </p>
          ) : (
            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-[var(--bg-subtle)]/50 border-b border-[var(--border-hairline)] text-[11px] font-sans font-medium text-[var(--text-muted)]">
                    <th scope="col" className="py-2.5 px-3 text-left font-medium">Team</th>
                    {TEAM_SCORING_COLUMNS.map((label) => (
                      <th key={label} scope="col" className="py-2.5 px-3 text-right font-medium">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {teamScoringRows.map(({ teamNumber, teamName, scores }) => (
                    <tr key={teamNumber} className="border-b border-[var(--border-hairline)] last:border-b-0 print:break-inside-avoid">
                      <th scope="row" className="py-2.5 px-3 text-left font-medium">
                        <button
                          type="button"
                          onClick={() => onSelectTeam(teamNumber)}
                          className="text-left hover:text-[var(--accent-orange)]"
                        >
                          <span className="font-mono-num font-bold mr-1.5">#{teamNumber}</span>
                          {teamName}
                        </button>
                      </th>
                      {scores.map((score, index) => (
                        <td key={TEAM_SCORING_COLUMNS[index]} className="py-2.5 px-3 text-right font-mono-num whitespace-nowrap">
                          {score}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
};

function llmModel(vendor: VendorVault['activeLlmVendor'], custom?: string): string {
  return custom?.trim() || DEFAULT_LLM_MODELS[vendor];
}
