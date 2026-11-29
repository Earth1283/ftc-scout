import React from 'react';
import { Check, Info, NotePencil, X } from '@phosphor-icons/react';
import { formatRobotStatusValue } from '../core/matchDetail';
import { formatAllianceLabel } from '../utils/formatters';
import type {
  AllianceMatchDetail,
  CanonicalMatch,
  MatchDetailCategory,
  MatchScoutingObservation,
} from '../core/types';

interface MatchDetailBreakdownProps {
  match: CanonicalMatch;
  observation?: MatchScoutingObservation;
  onSelectTeam?: (teamNumber: number) => void;
  showPhaseTotals?: boolean;
  compact?: boolean;
}

function formatRobotSummary(
  detail: AllianceMatchDetail | undefined,
  idx: 0 | 1,
): string | null {
  if (!detail) return null;
  const leaveVal = idx === 0 ? detail.autoLeave1 : detail.autoLeave2;
  const autoParkVal = idx === 0 ? detail.autoPark1 : detail.autoPark2;
  const dcParkVal = idx === 0 ? detail.dcPark1 : detail.dcPark2;

  const parts: string[] = [];
  const leaveFmt = formatRobotStatusValue(leaveVal);
  if (leaveFmt !== null) parts.push(`L: ${leaveFmt}`);
  const apFmt = formatRobotStatusValue(autoParkVal);
  if (apFmt !== null) parts.push(`AP: ${apFmt}`);
  const dpFmt = formatRobotStatusValue(dcParkVal);
  if (dpFmt !== null) parts.push(`P: ${dpFmt}`);
  return parts.length > 0 ? parts.join(' · ') : null;
}

function getBonusRpChips(
  bonus: AllianceMatchDetail['bonusRp'],
): Array<{ label: string; earned: boolean }> {
  if (!bonus) return [];
  const chips: Array<{ label: string; earned: boolean }> = [];
  if (bonus.swarm !== undefined) {
    chips.push({ label: 'Swarm RP', earned: bonus.swarm });
  }
  if (bonus.pollinator1 !== undefined) {
    chips.push({ label: 'Poll 1 RP', earned: bonus.pollinator1 });
  }
  if (bonus.pollinator2 !== undefined) {
    chips.push({ label: 'Poll 2 RP', earned: bonus.pollinator2 });
  }
  if (bonus.movement !== undefined) {
    chips.push({ label: 'Move RP', earned: bonus.movement });
  }
  if (bonus.goal !== undefined) {
    chips.push({ label: 'Goal RP', earned: bonus.goal });
  }
  if (bonus.pattern !== undefined) {
    chips.push({ label: 'Pattern RP', earned: bonus.pattern });
  }
  return chips;
}

export const MatchDetailBreakdown: React.FC<MatchDetailBreakdownProps> = ({
  match,
  observation,
  onSelectTeam,
  showPhaseTotals = false,
  compact = false,
}) => {
  const s = match.scores;
  const redDetail = s?.redDetail;
  const blueDetail = s?.blueDetail;
  const hasDetail = Boolean(redDetail || blueDetail);
  const hasPhaseTotals = Boolean(
    showPhaseTotals &&
      s &&
      (s.redAuto !== undefined ||
        s.blueAuto !== undefined ||
        s.redTeleop !== undefined ||
        s.blueTeleop !== undefined ||
        s.redEndgame !== undefined ||
        s.blueEndgame !== undefined ||
        s.redFoul !== undefined ||
        s.blueFoul !== undefined),
  );

  if (!hasDetail && !hasPhaseTotals && !observation) {
    if (!showPhaseTotals) return null;
    return (
      <div className="p-3 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[6px] text-xs text-[var(--text-muted)]">
        Detailed breakdown not yet published by FTCScout for this match.
      </div>
    );
  }

  const mergedLabels: Array<{
    key: string;
    label: string;
    phase: MatchDetailCategory['phase'];
    red?: MatchDetailCategory;
    blue?: MatchDetailCategory;
  }> = [];
  const seen = new Map<string, number>();

  for (const cat of redDetail?.categories ?? []) {
    const k = `${cat.phase}:${cat.label}`;
    const idx = mergedLabels.length;
    seen.set(k, idx);
    mergedLabels.push({ key: k, label: cat.label, phase: cat.phase, red: cat });
  }
  for (const cat of blueDetail?.categories ?? []) {
    const k = `${cat.phase}:${cat.label}`;
    const existingIdx = seen.get(k);
    if (existingIdx !== undefined) {
      mergedLabels[existingIdx].blue = cat;
    } else {
      seen.set(k, mergedLabels.length);
      mergedLabels.push({ key: k, label: cat.label, phase: cat.phase, blue: cat });
    }
  }

  const rawRobotBadges: Array<{
    side: 'red' | 'blue';
    teamNum: number | undefined;
    station: 1 | 2;
    summary: string | null;
  }> = [
    { side: 'red', teamNum: match.red[0], station: 1, summary: formatRobotSummary(redDetail, 0) },
    { side: 'red', teamNum: match.red[1], station: 2, summary: formatRobotSummary(redDetail, 1) },
    { side: 'blue', teamNum: match.blue[0], station: 1, summary: formatRobotSummary(blueDetail, 0) },
    { side: 'blue', teamNum: match.blue[1], station: 2, summary: formatRobotSummary(blueDetail, 1) },
  ];
  const robotBadges = rawRobotBadges.filter((r) => r.summary !== null);

  const redRpChips = getBonusRpChips(redDetail?.bonusRp);
  const blueRpChips = getBonusRpChips(blueDetail?.bonusRp);

  const phaseCards = hasPhaseTotals && s
    ? [
        { label: 'Auto', red: s.redAuto, blue: s.blueAuto },
        { label: 'TeleOp', red: s.redTeleop, blue: s.blueTeleop },
        { label: 'Endgame', red: s.redEndgame, blue: s.blueEndgame },
        { label: 'Fouls Comm.', red: s.redFoul, blue: s.blueFoul },
      ]
    : [];

  return (
    <div className="p-3 bg-[var(--bg-surface)] border border-[var(--border-hairline)] rounded-[6px] space-y-2.5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5 text-xs font-sans text-[var(--accent-orange)] font-semibold">
          <Info size={13} weight="bold" />
          <span>{hasDetail ? 'FTCScout Detailed Breakdown' : 'Match Phase Breakdown'}</span>
        </div>
        {(redDetail?.totalPointsNp !== undefined ||
          blueDetail?.totalPointsNp !== undefined) && (
          <div className="text-[11px] font-mono-num text-[var(--text-secondary)]">
            NP Score:{' '}
            <strong className="text-[var(--red-ink)]">
              {redDetail?.totalPointsNp ?? '—'}
            </strong>{' '}
            –{' '}
            <strong className="text-[var(--blue-ink)]">
              {blueDetail?.totalPointsNp ?? '—'}
            </strong>
          </div>
        )}
      </div>

      {/* Phase Split Summary Strip (shown in modal & drawer) */}
      {phaseCards.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 font-mono-num text-[11px]">
          {phaseCards.map((pc) => (
            <div
              key={pc.label}
              className="px-2.5 py-1.5 rounded-[4px] bg-[var(--bg-subtle)] border border-[var(--border-hairline)]"
            >
              <div className="text-[10px] text-[var(--text-muted)]">{pc.label}</div>
              <div className="font-bold mt-0.5">
                <span className="text-[var(--red-ink)]">
                  {pc.red !== undefined ? pc.red : '—'}
                </span>
                <span className="text-[var(--text-muted)] mx-1">/</span>
                <span className="text-[var(--blue-ink)]">
                  {pc.blue !== undefined ? pc.blue : '—'}
                </span>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Robot-by-Robot Leave & Park Strip */}
      {robotBadges.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-1.5 font-mono-num text-[11px]">
          {robotBadges.map((rb) => {
            const label = rb.teamNum
              ? `#${rb.teamNum}`
              : `${formatAllianceLabel(rb.side)} R${rb.station}`;
            const labelClass = `font-bold shrink-0 ${
              rb.side === 'red' ? 'text-[var(--red-ink)]' : 'text-[var(--blue-ink)]'
            }`;
            return (
              <div
                key={`${rb.side}-${rb.station}`}
                className={`px-2 py-1.5 rounded-[4px] border flex items-center justify-between gap-2 ${
                  rb.side === 'red'
                    ? 'bg-[var(--red-fill)] border-[var(--red-border)]'
                    : 'bg-[var(--blue-fill)] border-[var(--blue-border)]'
                }`}
              >
                {rb.teamNum && onSelectTeam ? (
                  <button
                    type="button"
                    onClick={() => onSelectTeam(rb.teamNum!)}
                    className={`${labelClass} hover:underline`}
                  >
                    {label}
                  </button>
                ) : (
                  <span className={labelClass}>{label}</span>
                )}
                <span className="text-[var(--text-primary)] truncate">
                  {rb.summary}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {/* Official Bonus RP Flags */}
      {(redRpChips.length > 0 || blueRpChips.length > 0) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[10px] font-mono-num">
          {redRpChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[var(--red-ink)] font-semibold mr-1">Red RP:</span>
              {redRpChips.map((c) => (
                <span
                  key={`red-${c.label}`}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] border ${
                    c.earned
                      ? 'bg-[var(--ok-fill)] text-[var(--ok-ink)] border-[var(--ok-border)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-hairline)]'
                  }`}
                >
                  {c.earned ? <Check size={10} weight="bold" /> : <X size={10} weight="bold" />}
                  {c.label}
                </span>
              ))}
            </div>
          )}
          {blueRpChips.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[var(--blue-ink)] font-semibold mr-1">Blue RP:</span>
              {blueRpChips.map((c) => (
                <span
                  key={`blue-${c.label}`}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[4px] border ${
                    c.earned
                      ? 'bg-[var(--ok-fill)] text-[var(--ok-ink)] border-[var(--ok-border)]'
                      : 'bg-[var(--bg-subtle)] text-[var(--text-muted)] border-[var(--border-hairline)]'
                  }`}
                >
                  {c.earned ? <Check size={10} weight="bold" /> : <X size={10} weight="bold" />}
                  {c.label}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Detailed Category Comparison Table */}
      {!compact && mergedLabels.length > 0 && (
        <div className="overflow-x-auto border border-[var(--border-hairline)] rounded-[6px]">
          <table className="w-full text-[11px] font-mono-num border-collapse">
            <thead>
              <tr className="bg-[var(--bg-subtle)] text-[var(--text-muted)] border-b border-[var(--border-hairline)] font-sans font-medium">
                <th className="py-1.5 px-2.5 text-left font-medium">Category</th>
                <th className="py-1.5 px-2.5 text-right font-medium text-[var(--red-ink)]">Red</th>
                <th className="py-1.5 px-2.5 text-right font-medium text-[var(--blue-ink)]">Blue</th>
              </tr>
            </thead>
            <tbody>
              {mergedLabels.map((row) => (
                <tr
                  key={row.key}
                  className="border-b border-[var(--border-hairline)] last:border-b-0"
                >
                  <td className="py-1.5 px-2.5 font-sans font-medium text-[var(--text-primary)]">
                    {row.label}
                  </td>
                  <td className="py-1.5 px-2.5 text-right text-[var(--red-ink)]">
                    {row.red?.points !== undefined ? (
                      <strong>{row.red.points}</strong>
                    ) : (
                      '—'
                    )}
                    {row.red?.detail && (
                      <span className="block text-[10px] text-[var(--text-muted)] font-sans">
                        {row.red.detail}
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 px-2.5 text-right text-[var(--blue-ink)]">
                    {row.blue?.points !== undefined ? (
                      <strong>{row.blue.points}</strong>
                    ) : (
                      '—'
                    )}
                    {row.blue?.detail && (
                      <span className="block text-[10px] text-[var(--text-muted)] font-sans">
                        {row.blue.detail}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Manual BIOBUZZ Observation Strip */}
      {observation && (
        <div className="p-2.5 bg-[var(--bg-subtle)] border border-[var(--accent-orange-border)]/60 rounded-[4px] space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono-num">
            <span className="inline-flex items-center gap-1 font-sans text-[var(--accent-orange)] font-semibold">
              <NotePencil size={11} weight="bold" />
              Scouted BioBuzz Log
            </span>
            <span className="text-[var(--text-secondary)]">
              Hive Tips: <strong className="text-[var(--red-ink)]">{observation.redHiveTips}</strong> /{' '}
              <strong className="text-[var(--blue-ink)]">{observation.blueHiveTips}</strong> ·
              Flowers {observation.redOwnedFlowers}/{observation.blueOwnedFlowers} ·
              Garden {observation.redGardenElements}/{observation.blueGardenElements}
            </span>
          </div>
          {observation.matchNotes && (
            <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
              {observation.matchNotes}
            </p>
          )}
        </div>
      )}
    </div>
  );
};
