import React from 'react';
import {
  ArrowRight,
  ChatCircleText,
  Check,
  Copy,
  Database,
  PaperPlaneRight,
  SlidersHorizontal,
  Sparkle,
  Trash,
  Warning,
} from '@phosphor-icons/react';
import {
  effectiveTotalOpr,
  type FieldBenchmarks,
  type MatchProjection,
  type PicklistEntry,
} from '../core/analytics';
import type { QaMessage, ScoutSnapshot, VendorVault } from '../core/types';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import {
  askAboutSnapshot,
  getWeakestPhaseForTeam,
  isLlmReadyForQa,
} from '../vendors/llm/dataQa';
import { formatVendorLabel } from '../utils/formatters';

interface AskDataViewProps {
  snapshot: ScoutSnapshot;
  benchmarks: FieldBenchmarks;
  projections: MatchProjection[];
  picklist: PicklistEntry[];
  vault: VendorVault;
  onSelectTeam: (teamNumber: number) => void;
  onSelectMatch: (matchKey: string) => void;
  onSaveQaHistory: (messages: QaMessage[]) => void;
  onOpenSetup: () => void;
}

export const AskDataView: React.FC<AskDataViewProps> = ({
  snapshot,
  benchmarks,
  projections,
  picklist,
  vault,
  onSelectTeam,
  onSelectMatch,
  onSaveQaHistory,
  onOpenSetup,
}) => {
  const [input, setInput] = React.useState('');
  const [forceLocal, setForceLocal] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);

  const feedEndRef = React.useRef<HTMLDivElement>(null);
  const history = snapshot.qaHistory ?? [];
  const llmReady = isLlmReadyForQa(vault);
  const validTeamSet = React.useMemo(
    () => new Set(snapshot.teams.map((t) => t.teamNumber)),
    [snapshot.teams],
  );

  React.useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [history.length, loading]);

  const ourTeam = snapshot.teams.find(
    (t) => t.teamNumber === snapshot.ourTeamNumber,
  );
  const weakestPhase = getWeakestPhaseForTeam(
    snapshot.ourTeamNumber,
    benchmarks,
  );

  const topPartners = React.useMemo(
    () =>
      picklist
        .filter(
          (e) =>
            e.team.picklistStatus !== 'dnp' && e.team.picklistStatus !== 'picked',
        )
        .slice(0, 3),
    [picklist],
  );

  const nextMatch = React.useMemo(
    () =>
      projections.find((p) => p.ourAlliance !== null && !p.match.played) ??
      projections.find((p) => p.ourAlliance !== null) ??
      null,
    [projections],
  );

  const pitHighCount = snapshot.teams.filter(
    (t) => benchmarks.byTeam[t.teamNumber]?.pitPriority === 'high',
  ).length;

  const conflictCount =
    snapshot.teams.filter((t) => t.conflicts.length > 0).length +
    snapshot.matches.filter((m) => m.conflicts.length > 0).length;

  const starterPrompts = React.useMemo(() => {
    const partnerA = topPartners[0]?.team.teamNumber;
    const partnerB = topPartners[1]?.team.teamNumber;
    return [
      `Who are the best alliance partners to cover Team #${snapshot.ourTeamNumber}'s weakest phase?`,
      partnerA && partnerB
        ? `Compare #${partnerA} vs #${partnerB} as our first-pick partner.`
        : `Show the top OPR leaders and how #${snapshot.ourTeamNumber} stacks up.`,
      `Which upcoming matches for #${snapshot.ourTeamNumber} carry the highest upset or foul risk?`,
      `Which unscouted or rookie teams must we prioritize in the pits, and are there any vendor conflicts?`,
    ];
  }, [snapshot.ourTeamNumber, topPartners]);

  const submitQuestion = async (rawQuestion: string) => {
    const q = rawQuestion.trim();
    if (!q || loading) return;

    setError(null);
    setInput('');
    const userMsg: QaMessage = {
      id: `qa-u-${Date.now()}`,
      role: 'user',
      content: q,
      engine: 'local',
      referencedTeams: [],
      createdAt: new Date().toISOString(),
    };

    const nextWithUser = [...history, userMsg];
    onSaveQaHistory(nextWithUser);
    setLoading(true);

    try {
      const reply = await askAboutSnapshot({
        question: q,
        history: nextWithUser,
        snapshot,
        benchmarks,
        projections,
        picklist,
        vault,
        forceLocal,
      });
      onSaveQaHistory([...nextWithUser, reply]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      {/* Main Q&A Console */}
      <section className="lg:col-span-8 surface-card-strong flex flex-col min-h-[600px] max-h-[78dvh]">
        {/* Console Header */}
        <div className="px-5 py-3.5 border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[6px] bg-[var(--accent-orange-soft)] border border-[var(--accent-orange-border)] flex items-center justify-center text-[var(--accent-orange)]">
              <ChatCircleText size={18} weight="fill" />
            </div>
            <div>
              <h1 className="font-display font-bold text-lg leading-tight">
                Ask about the data
              </h1>
              <div className="text-xs text-[var(--text-secondary)]">
                Grounded in {snapshot.teams.length} teams & {snapshot.matches.length} matches from {snapshot.eventCode}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`px-2.5 py-1 text-[11px] font-mono-num rounded-[4px] border inline-flex items-center gap-1.5 ${
                llmReady && !forceLocal
                  ? 'bg-[var(--ok-fill)] text-[var(--ok-ink)] border-[var(--ok-border)]'
                  : 'bg-[var(--bg-subtle)] text-[var(--text-secondary)] border-[var(--border-hairline)]'
              }`}
            >
              <Sparkle size={12} weight="fill" />
              {llmReady && !forceLocal
                ? `AI: ${formatVendorLabel(vault.activeLlmVendor)}`
                : 'Instant Local Analyst'}
            </span>

            {llmReady ? (
              <button
                type="button"
                onClick={() => setForceLocal((v) => !v)}
                className="btn-ghost h-7 px-2.5 text-xs"
              >
                {forceLocal ? 'Use Configured AI' : 'Switch to Local'}
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenSetup}
                className="btn-ghost h-7 px-2.5 text-xs inline-flex items-center gap-1"
              >
                <SlidersHorizontal size={13} />
                <span>Add LLM Key</span>
              </button>
            )}

            {history.length > 0 && (
              <button
                type="button"
                onClick={() => onSaveQaHistory([])}
                className="btn-ghost h-7 px-2.5 text-xs inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-[var(--red-ink)]"
              >
                <Trash size={13} />
                <span>Clear</span>
              </button>
            )}
          </div>
        </div>

        {/* Conversation Feed */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {history.length === 0 ? (
            <div className="py-6 space-y-5">
              <div className="max-w-lg space-y-1.5">
                <h2 className="text-base font-semibold text-[var(--text-primary)]">
                  Query rankings, partner fit, match risks, or vendor conflicts
                </h2>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                  Works immediately offline with our deterministic telemetry analyst, or routes through your active LLM key when configured. Click any cited{' '}
                  <span className="font-mono-num text-[var(--accent-orange)]">#team</span>{' '}
                  badge to open its full dossier.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {starterPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void submitQuestion(prompt)}
                    className="p-3.5 text-left rounded-[6px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-colors flex items-start justify-between gap-2 group"
                  >
                    <span className="text-xs text-[var(--text-primary)] leading-relaxed">
                      {prompt}
                    </span>
                    <ArrowRight
                      size={14}
                      className="shrink-0 mt-0.5 text-[var(--text-muted)] group-hover:text-[var(--accent-orange)] transition-colors"
                    />
                  </button>
                ))}
              </div>
            </div>
          ) : (
            history.map((msg) => (
              <div
                key={msg.id}
                className={`flex ${
                  msg.role === 'user' ? 'justify-end' : 'justify-start'
                }`}
              >
                <div
                  className={`max-w-[90%] rounded-[8px] px-4 py-3 text-sm leading-relaxed ${
                    msg.role === 'user'
                      ? 'bg-[var(--accent-orange-soft)] border border-[var(--accent-orange-border)] text-[var(--text-primary)]'
                      : 'bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[var(--text-primary)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-4 mb-1.5">
                    <span className="text-[11px] font-mono-num text-[var(--text-muted)]">
                      {msg.role === 'user'
                        ? `Team #${snapshot.ourTeamNumber}`
                        : msg.engine === 'llm'
                          ? `${msg.vendor ? formatVendorLabel(msg.vendor) : 'AI'} · ${msg.model}`
                          : 'Local Telemetry Analyst'}
                    </span>

                    {msg.role === 'assistant' && (
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(msg.content);
                          setCopiedId(msg.id);
                          setTimeout(() => setCopiedId(null), 1600);
                        }}
                        className="text-[11px] font-mono-num text-[var(--text-muted)] hover:text-[var(--text-primary)] inline-flex items-center gap-1"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check size={12} className="text-[var(--ok-ink)]" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy size={12} />
                            <span>Copy</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>

                  {msg.role === 'assistant' ? (
                    <MarkdownRenderer
                      content={msg.content}
                      size="sm"
                      validTeamSet={validTeamSet}
                      onSelectTeam={onSelectTeam}
                    />
                  ) : (
                    <div className="whitespace-pre-wrap">{msg.content}</div>
                  )}
                </div>
              </div>
            ))
          )}

          {loading && (
            <div className="max-w-[80%] rounded-[8px] px-4 py-3 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-2 animate-pulse">
              <div className="h-3 w-28 bg-[var(--bg-hover)] rounded" />
              <div className="h-3 w-full bg-[var(--bg-hover)] rounded" />
              <div className="h-3 w-4/5 bg-[var(--bg-hover)] rounded" />
            </div>
          )}

          {error && (
            <div className="p-3 rounded-[6px] bg-[var(--red-fill)] border border-[var(--red-border)] text-xs text-[var(--red-ink)] flex items-center gap-2">
              <Warning size={15} weight="bold" />
              <span>{error}</span>
            </div>
          )}

          <div ref={feedEndRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitQuestion(input);
          }}
          className="p-3.5 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] flex items-end gap-2.5 rounded-b-[8px]"
        >
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void submitQuestion(input);
              }
            }}
            placeholder="Ask about a team (#11115), partner fit, upcoming match, or pit targets... (Enter to send)"
            className="input-field flex-1 p-2.5 text-sm resize-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="btn-primary h-10 px-4 text-xs inline-flex items-center gap-1.5 shrink-0"
          >
            <PaperPlaneRight size={15} weight="fill" />
            <span>Ask</span>
          </button>
        </form>
      </section>

      {/* Grounded Context Rail */}
      <aside className="lg:col-span-4 space-y-4">
        <div className="surface-card p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)]">
            <Database size={15} weight="bold" className="text-[var(--accent-orange)]" />
            <span>Grounded Snapshot Context</span>
          </div>
          <div className="space-y-1.5 text-xs">
            <div className="font-semibold text-[var(--text-primary)]">
              {snapshot.eventMeta.name}
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1 font-mono-num">
              <div className="p-2 rounded-[6px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[10px] text-[var(--text-muted)]">Teams</div>
                <div className="text-sm font-bold">{snapshot.teams.length}</div>
              </div>
              <div className="p-2 rounded-[6px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[10px] text-[var(--text-muted)]">Matches</div>
                <div className="text-sm font-bold">{snapshot.matches.length}</div>
              </div>
              <div className="p-2 rounded-[6px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[10px] text-[var(--text-muted)]">Pit High</div>
                <div className="text-sm font-bold text-[var(--warn-ink)]">
                  {pitHighCount}
                </div>
              </div>
              <div className="p-2 rounded-[6px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[10px] text-[var(--text-muted)]">Conflicts</div>
                <div className="text-sm font-bold text-[var(--red-ink)]">
                  {conflictCount}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="surface-card p-4 space-y-2.5">
          <div className="text-xs font-medium text-[var(--text-secondary)]">
            Our Team Baseline (#{snapshot.ourTeamNumber})
          </div>
          {ourTeam ? (
            <div className="space-y-2 text-xs">
              <div className="font-mono-num flex items-baseline justify-between">
                <span className="text-[var(--text-secondary)]">{ourTeam.name}</span>
                <span className="font-bold text-sm text-[var(--accent-orange)]">
                  {effectiveTotalOpr(ourTeam).toFixed(1)} OPR
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5 font-mono-num text-center">
                <div className="p-1.5 rounded-[4px] bg-[var(--bg-subtle)]">
                  <div className="text-[10px] text-[var(--text-muted)]">Auto</div>
                  <div className="font-semibold">
                    {ourTeam.stats.autoOpr?.toFixed(1) ?? '—'}
                  </div>
                </div>
                <div className="p-1.5 rounded-[4px] bg-[var(--bg-subtle)]">
                  <div className="text-[10px] text-[var(--text-muted)]">Tele</div>
                  <div className="font-semibold">
                    {ourTeam.stats.teleopOpr?.toFixed(1) ?? '—'}
                  </div>
                </div>
                <div className="p-1.5 rounded-[4px] bg-[var(--bg-subtle)]">
                  <div className="text-[10px] text-[var(--text-muted)]">End</div>
                  <div className="font-semibold">
                    {ourTeam.stats.endgameOpr?.toFixed(1) ?? '—'}
                  </div>
                </div>
              </div>
              {weakestPhase && (
                <div className="text-[11px] font-mono-num text-[var(--warn-ink)] bg-[var(--warn-fill)] border border-[var(--warn-border)] px-2.5 py-1.5 rounded-[4px]">
                  Primary gap: {weakestPhase.phase} ({weakestPhase.percentile}th pct)
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">
              Team #{snapshot.ourTeamNumber} is not in this snapshot.
            </p>
          )}
        </div>

        {topPartners.length > 0 && (
          <div className="surface-card p-4 space-y-2.5">
            <div className="text-xs font-medium text-[var(--text-secondary)]">
              Top Complementarity Fits
            </div>
            <div className="space-y-1.5">
              {topPartners.map((e) => (
                <button
                  key={e.team.teamNumber}
                  type="button"
                  onClick={() => onSelectTeam(e.team.teamNumber)}
                  className="w-full p-2 rounded-[6px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] flex items-center justify-between text-xs transition-colors"
                >
                  <span className="truncate">
                    <span className="font-mono-num font-bold text-[var(--accent-orange)] mr-1.5">
                      #{e.team.teamNumber}
                    </span>
                    <span>{e.team.name}</span>
                  </span>
                  <span className="font-mono-num text-[11px] text-[var(--text-secondary)] shrink-0 ml-2">
                    Fit {e.compositeScore}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {nextMatch && (
          <div className="surface-card p-4 space-y-2">
            <div className="text-xs font-medium text-[var(--text-secondary)]">
              Next Featured Match
            </div>
            <div className="text-xs flex items-center justify-between font-mono-num">
              <span className="font-bold">{nextMatch.match.label}</span>
              <span className="text-[var(--text-secondary)]">
                Partner #{nextMatch.ourPartner ?? '—'}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  void submitQuestion(
                    `Break down match ${nextMatch.match.label} and how we should coordinate with #${nextMatch.ourPartner ?? ''}.`,
                  )
                }
                className="btn-ghost flex-1 h-8 text-xs"
              >
                Ask about {nextMatch.match.label}
              </button>
              {nextMatch.match.played && nextMatch.match.scores && (
                <button
                  type="button"
                  onClick={() => onSelectMatch(nextMatch.match.matchKey)}
                  className="btn-ghost h-8 px-2.5 text-xs shrink-0"
                >
                  Score Details
                </button>
              )}
            </div>
          </div>
        )}

        {(() => {
          const played = snapshot.matches.filter((m) => m.played && Boolean(m.scores));
          if (played.length === 0) return null;
          const ourSet = new Set(
            played
              .filter(
                (m) =>
                  m.red.includes(snapshot.ourTeamNumber) ||
                  m.blue.includes(snapshot.ourTeamNumber),
              )
              .map((m) => m.matchKey),
          );
          const recentPlayed = [
            ...played.filter((m) => ourSet.has(m.matchKey)).slice(-2),
            ...played.filter((m) => !ourSet.has(m.matchKey)).slice(-2),
          ].slice(0, 4);

          return (
            <div className="surface-card p-4 space-y-2.5">
              <div className="text-xs font-medium text-[var(--text-secondary)]">
                Recent Played Matches
              </div>
              <div className="space-y-1.5">
                {recentPlayed.map((m) => (
                  <button
                    key={m.matchKey}
                    type="button"
                    onClick={() => onSelectMatch(m.matchKey)}
                    className="w-full px-2.5 py-1.5 rounded-[6px] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-hairline)] flex items-center justify-between text-xs font-mono-num transition-colors"
                  >
                    <span className="font-bold text-[var(--text-primary)]">
                      {m.label}
                    </span>
                    <span>
                      <strong className="text-[var(--red-ink)]">
                        {m.scores!.redTotal}
                      </strong>
                      <span className="text-[var(--text-muted)] mx-1">-</span>
                      <strong className="text-[var(--blue-ink)]">
                        {m.scores!.blueTotal}
                      </strong>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          );
        })()}
      </aside>
    </div>
  );
};
