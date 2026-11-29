import React from 'react';
import {
  ArrowsClockwise,
  FloppyDisk,
  Minus,
  Plus,
  Trash,
  Trophy,
  X,
} from '@phosphor-icons/react';
import type {
  CanonicalMatch,
  CanonicalTeam,
  MatchScoutingObservation,
  TeamMatchScoutingEntry,
} from '../core/types';
import { formatAllianceLabel } from '../utils/formatters';

function emptyRobotEntry(
  teamNumber: number,
  alliance: 'red' | 'blue',
): TeamMatchScoutingEntry {
  return {
    teamNumber,
    alliance,
    autoLeave: false,
    autoHiveTips: 0,
    autoPark: false,
    teleopHiveTips: 0,
    flowerPollenScored: 0,
    flowerNectarPlaced: 0,
    gardenElements: 0,
    endgamePark: false,
    intakeSpeed: 'avg',
    launcherAccuracy: 'med',
    defenseRating: 0,
    minorFouls: 0,
    majorFouls: 0,
    disabledOrBrownout: false,
    notes: '',
  };
}

export function createDefaultMatchObservation(
  match: CanonicalMatch,
  author = '',
): MatchScoutingObservation {
  const teamEntries: Record<number, TeamMatchScoutingEntry> = {};
  for (const num of match.red) {
    if (num > 0) teamEntries[num] = emptyRobotEntry(num, 'red');
  }
  for (const num of match.blue) {
    if (num > 0) teamEntries[num] = emptyRobotEntry(num, 'blue');
  }

  return {
    matchKey: match.matchKey,
    redHiveTips: 0,
    blueHiveTips: 0,
    redOwnedFlowers: 0,
    blueOwnedFlowers: 0,
    redBottomNectarBonus: 0,
    blueBottomNectarBonus: 0,
    redCellRemaining: 0,
    blueCellRemaining: 0,
    redGardenElements: 0,
    blueGardenElements: 0,
    redSwarmRp: false,
    blueSwarmRp: false,
    redPollinator1Rp: false,
    bluePollinator1Rp: false,
    redPollinator2Rp: false,
    bluePollinator2Rp: false,
    teamEntries,
    matchNotes: '',
    author,
    updatedAt: new Date().toISOString(),
  };
}

export function estimateBiobuzzScore(
  obs: MatchScoutingObservation,
  side: 'red' | 'blue',
): number {
  const tips = side === 'red' ? obs.redHiveTips : obs.blueHiveTips;
  const bottomNectar =
    side === 'red' ? obs.redBottomNectarBonus : obs.blueBottomNectarBonus;
  const cellRem =
    side === 'red' ? obs.redCellRemaining : obs.blueCellRemaining;
  const garden =
    side === 'red' ? obs.redGardenElements : obs.blueGardenElements;

  let robotBonus = 0;
  let robotFlowerElements = 0;
  for (const entry of Object.values(obs.teamEntries)) {
    if (entry.alliance !== side) continue;
    if (entry.autoLeave) robotBonus += 3;
    if (entry.autoPark) robotBonus += 5;
    if (entry.endgamePark) robotBonus += 5;
    robotFlowerElements += entry.flowerPollenScored + entry.flowerNectarPlaced;
  }

  return (
    tips * 20 +
    bottomNectar * 5 +
    cellRem * 2 +
    garden * 1 +
    robotFlowerElements * 2 +
    robotBonus
  );
}

interface MatchScoutingModalProps {
  match: CanonicalMatch | null;
  existing?: MatchScoutingObservation;
  initialTab?: 'alliance' | number;
  teamMap: Map<number, CanonicalTeam>;
  ourTeamNumber: number;
  pitDbOnline?: boolean;
  scoutName?: string;
  onChangeScoutName?: (name: string) => void;
  onSave: (matchKey: string, observation: MatchScoutingObservation) => void;
  onDelete: (matchKey: string) => void;
  onClose: () => void;
}

const Stepper: React.FC<{
  label: string;
  hint?: string;
  value: number;
  onChange: (next: number) => void;
}> = ({ label, hint, value, onChange }) => (
  <div className="flex items-center justify-between gap-2 py-1">
    <div className="min-w-0">
      <div className="text-xs font-medium text-[var(--text-primary)]">{label}</div>
      {hint && (
        <div className="text-[10px] font-mono-num text-[var(--text-muted)]">
          {hint}
        </div>
      )}
    </div>
    <div className="inline-flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        onClick={() => onChange(Math.max(0, value - 1))}
        aria-label={`Decrease ${label}`}
        className="btn-ghost w-7 h-7 flex items-center justify-center p-0"
      >
        <Minus size={12} weight="bold" />
      </button>
      <span className="w-7 text-center font-mono-num font-extrabold text-base">
        {value}
      </span>
      <button
        type="button"
        onClick={() => onChange(value + 1)}
        aria-label={`Increase ${label}`}
        className="btn-ghost w-7 h-7 flex items-center justify-center p-0"
      >
        <Plus size={12} weight="bold" />
      </button>
    </div>
  </div>
);

export const MatchScoutingModal: React.FC<MatchScoutingModalProps> = ({
  match,
  existing,
  initialTab = 'alliance',
  teamMap,
  ourTeamNumber,
  pitDbOnline = false,
  scoutName = '',
  onChangeScoutName,
  onSave,
  onDelete,
  onClose,
}) => {
  const [draft, setDraft] = React.useState<MatchScoutingObservation | null>(null);
  const [tab, setTab] = React.useState<'alliance' | number>(initialTab);

  React.useEffect(() => {
    if (!match) {
      setDraft(null);
      return;
    }
    const base = createDefaultMatchObservation(match, scoutName);
    if (existing) {
      const mergedEntries: Record<number, TeamMatchScoutingEntry> = {
        ...base.teamEntries,
      };
      for (const [k, v] of Object.entries(existing.teamEntries ?? {})) {
        const num = Number(k);
        if (mergedEntries[num]) {
          mergedEntries[num] = { ...mergedEntries[num], ...v };
        }
      }
      setDraft({ ...base, ...existing, teamEntries: mergedEntries });
    } else {
      setDraft(base);
    }
    setTab(initialTab);
  }, [match, existing, initialTab, scoutName]);

  React.useEffect(() => {
    if (!match) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [match, onClose]);

  if (!match || !draft) return null;

  const updateAllianceTips = (side: 'red' | 'blue', nextTips: number) => {
    const val = Math.max(0, nextTips);
    setDraft((prev) => {
      if (!prev) return prev;
      if (side === 'red') {
        return {
          ...prev,
          redHiveTips: val,
          redPollinator1Rp: prev.redPollinator1Rp || val >= 4,
          redPollinator2Rp: prev.redPollinator2Rp || val >= 7,
        };
      }
      return {
        ...prev,
        blueHiveTips: val,
        bluePollinator1Rp: prev.bluePollinator1Rp || val >= 4,
        bluePollinator2Rp: prev.bluePollinator2Rp || val >= 7,
      };
    });
  };

  const syncTipsFromRobots = () => {
    let redTips = 0;
    let blueTips = 0;
    for (const e of Object.values(draft.teamEntries)) {
      const tot = e.autoHiveTips + e.teleopHiveTips;
      if (e.alliance === 'red') redTips += tot;
      else blueTips += tot;
    }
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            redHiveTips: Math.max(prev.redHiveTips, redTips),
            blueHiveTips: Math.max(prev.blueHiveTips, blueTips),
            redPollinator1Rp:
              prev.redPollinator1Rp || Math.max(prev.redHiveTips, redTips) >= 4,
            redPollinator2Rp:
              prev.redPollinator2Rp || Math.max(prev.redHiveTips, redTips) >= 7,
            bluePollinator1Rp:
              prev.bluePollinator1Rp || Math.max(prev.blueHiveTips, blueTips) >= 4,
            bluePollinator2Rp:
              prev.bluePollinator2Rp || Math.max(prev.blueHiveTips, blueTips) >= 7,
          }
        : prev,
    );
  };

  const updateRobotEntry = (
    teamNumber: number,
    patch: Partial<TeamMatchScoutingEntry>,
  ) => {
    setDraft((prev) => {
      if (!prev || !prev.teamEntries[teamNumber]) return prev;
      return {
        ...prev,
        teamEntries: {
          ...prev.teamEntries,
          [teamNumber]: { ...prev.teamEntries[teamNumber], ...patch },
        },
      };
    });
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(match.matchKey, {
      ...draft,
      author: scoutName.trim() || draft.author || '',
      updatedAt: new Date().toISOString(),
    });
    onClose();
  };

  const redEst = estimateBiobuzzScore(draft, 'red');
  const blueEst = estimateBiobuzzScore(draft, 'blue');
  const activeRobot = typeof tab === 'number' ? draft.teamEntries[tab] : undefined;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="match-scouting-modal-title"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={handleSave}
        className="surface-card-strong max-w-3xl w-full max-h-[90dvh] flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-[var(--bg-surface)] border-b border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2
                id="match-scouting-modal-title"
                className="font-display font-extrabold text-lg"
              >
                {match.label} · BioBuzz Granular Scouting
              </h2>
              <span
                className={`px-2 py-0.5 text-[10px] font-mono-num rounded-[4px] border ${
                  pitDbOnline
                    ? 'bg-[var(--ok-fill)] text-[var(--ok-ink)] border-[var(--ok-border)]'
                    : 'bg-[var(--warn-fill)] text-[var(--warn-ink)] border-[var(--warn-border)]'
                }`}
              >
                {pitDbOnline ? 'Shared SQLite-WAL' : 'Local Cache'}
              </span>
            </div>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
              Track Hive Tips (20 pts), Flowers, Gardens, Ranking Points (RP), and per-robot cycle reliability.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <input
              type="text"
              value={scoutName}
              onChange={(e) => onChangeScoutName?.(e.target.value)}
              placeholder="Scout Name"
              className="input-field h-8 px-2.5 text-xs w-36"
            />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="btn-ghost p-1.5"
            >
              <X size={15} weight="bold" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 py-2.5 bg-[var(--bg-subtle)] border-b border-[var(--border-hairline)] flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('alliance')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-[4px] border transition-colors ${
              tab === 'alliance'
                ? 'bg-[var(--bg-hover)] text-[var(--text-primary)] border-[var(--border-strong)]'
                : 'text-[var(--text-secondary)] border-transparent hover:text-[var(--text-primary)]'
            }`}
          >
            Alliance &amp; RP Scoring
          </button>

          {match.red.map((num) => (
            <button
              key={`r-${num}`}
              type="button"
              onClick={() => setTab(num)}
              className={`px-2.5 py-1.5 text-xs font-mono-num font-semibold rounded-[4px] border transition-colors ${
                tab === num
                  ? 'bg-[var(--red-vibrant-fill)] text-[var(--red-vibrant-ink)] border-[var(--red-vibrant-border)]'
                  : 'bg-[var(--red-fill)]/70 text-[var(--red-ink)] border-[var(--red-border)]/60 hover:brightness-110'
              }`}
            >
              Red #{num}{num === ourTeamNumber ? ' · Us' : ''}
            </button>
          ))}

          {match.blue.map((num) => (
            <button
              key={`b-${num}`}
              type="button"
              onClick={() => setTab(num)}
              className={`px-2.5 py-1.5 text-xs font-mono-num font-semibold rounded-[4px] border transition-colors ${
                tab === num
                  ? 'bg-[var(--blue-vibrant-fill)] text-[var(--blue-vibrant-ink)] border-[var(--blue-vibrant-border)]'
                  : 'bg-[var(--blue-fill)]/70 text-[var(--blue-ink)] border-[var(--blue-border)]/60 hover:brightness-110'
              }`}
            >
              Blue #{num}{num === ourTeamNumber ? ' · Us' : ''}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {tab === 'alliance' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="font-mono-num text-[var(--text-secondary)]">
                  Estimated BioBuzz Score:{' '}
                  <strong className="text-[var(--red-ink)]">Red {redEst}</strong> vs{' '}
                  <strong className="text-[var(--blue-ink)]">Blue {blueEst}</strong>
                </div>
                <button
                  type="button"
                  onClick={syncTipsFromRobots}
                  className="btn-ghost h-7 px-2.5 text-[11px] inline-flex items-center gap-1"
                >
                  <ArrowsClockwise size={12} weight="bold" />
                  Sync Hive Tips from Robots
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Red Alliance Panel */}
                <div className="p-4 bg-[var(--red-fill)] border border-[var(--red-border)] rounded-[8px] space-y-2.5">
                  <div className="flex items-center justify-between border-b border-[var(--red-border)] pb-2">
                    <span className="font-sans font-semibold text-xs text-[var(--red-ink)]">
                      Red Alliance ({match.red.map((n) => `#${n}`).join(' + ')})
                    </span>
                    <span className="font-mono-num text-sm font-extrabold text-[var(--red-ink)]">
                      ~{redEst} pts
                    </span>
                  </div>

                  <Stepper
                    label="Hive Tips"
                    hint="20 pts each · Pollinator RP at 4 & 7"
                    value={draft.redHiveTips}
                    onChange={(v) => updateAllianceTips('red', v)}
                  />
                  <Stepper
                    label="Owned Flowers"
                    hint="Final 60s top Nectar control"
                    value={draft.redOwnedFlowers}
                    onChange={(v) => setDraft({ ...draft, redOwnedFlowers: v })}
                  />
                  <Stepper
                    label="Bottom Nectar Bonuses"
                    hint="5 pts each"
                    value={draft.redBottomNectarBonus}
                    onChange={(v) =>
                      setDraft({ ...draft, redBottomNectarBonus: v })
                    }
                  />
                  <Stepper
                    label="Cell Remaining Elements"
                    hint="2 pts each at match end"
                    value={draft.redCellRemaining}
                    onChange={(v) => setDraft({ ...draft, redCellRemaining: v })}
                  />
                  <Stepper
                    label="Garden Elements"
                    hint="1 pt each"
                    value={draft.redGardenElements}
                    onChange={(v) =>
                      setDraft({ ...draft, redGardenElements: v })
                    }
                  />

                  <div className="pt-2 border-t border-[var(--red-border)] space-y-1.5">
                    <div className="text-xs font-sans font-semibold text-[var(--red-ink)] flex items-center gap-1">
                      <Trophy size={12} weight="fill" />
                      Red Ranking Points (Bonus RP)
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.redSwarmRp}
                          onChange={(e) =>
                            setDraft({ ...draft, redSwarmRp: e.target.checked })
                          }
                          className="accent-[var(--accent-orange)]"
                        />
                        Swarm RP
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.redPollinator1Rp}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              redPollinator1Rp: e.target.checked,
                            })
                          }
                          className="accent-[var(--accent-orange)]"
                        />
                        Pollinator 1
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.redPollinator2Rp}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              redPollinator2Rp: e.target.checked,
                            })
                          }
                          className="accent-[var(--accent-orange)]"
                        />
                        Pollinator 2
                      </label>
                    </div>
                  </div>
                </div>

                {/* Blue Alliance Panel */}
                <div className="p-4 bg-[var(--blue-fill)] border border-[var(--blue-border)] rounded-[8px] space-y-2.5">
                  <div className="flex items-center justify-between border-b border-[var(--blue-border)] pb-2">
                    <span className="font-sans font-semibold text-xs text-[var(--blue-ink)]">
                      Blue Alliance ({match.blue.map((n) => `#${n}`).join(' + ')})
                    </span>
                    <span className="font-mono-num text-sm font-extrabold text-[var(--blue-ink)]">
                      ~{blueEst} pts
                    </span>
                  </div>

                  <Stepper
                    label="Hive Tips"
                    hint="20 pts each · Pollinator RP at 4 & 7"
                    value={draft.blueHiveTips}
                    onChange={(v) => updateAllianceTips('blue', v)}
                  />
                  <Stepper
                    label="Owned Flowers"
                    hint="Final 60s top Nectar control"
                    value={draft.blueOwnedFlowers}
                    onChange={(v) => setDraft({ ...draft, blueOwnedFlowers: v })}
                  />
                  <Stepper
                    label="Bottom Nectar Bonuses"
                    hint="5 pts each"
                    value={draft.blueBottomNectarBonus}
                    onChange={(v) =>
                      setDraft({ ...draft, blueBottomNectarBonus: v })
                    }
                  />
                  <Stepper
                    label="Cell Remaining Elements"
                    hint="2 pts each at match end"
                    value={draft.blueCellRemaining}
                    onChange={(v) =>
                      setDraft({ ...draft, blueCellRemaining: v })
                    }
                  />
                  <Stepper
                    label="Garden Elements"
                    hint="1 pt each"
                    value={draft.blueGardenElements}
                    onChange={(v) =>
                      setDraft({ ...draft, blueGardenElements: v })
                    }
                  />

                  <div className="pt-2 border-t border-[var(--blue-border)] space-y-1.5">
                    <div className="text-xs font-sans font-semibold text-[var(--blue-ink)] flex items-center gap-1">
                      <Trophy size={12} weight="fill" />
                      Blue Ranking Points (Bonus RP)
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.blueSwarmRp}
                          onChange={(e) =>
                            setDraft({ ...draft, blueSwarmRp: e.target.checked })
                          }
                          className="accent-[var(--accent-orange)]"
                        />
                        Swarm RP
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.bluePollinator1Rp}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              bluePollinator1Rp: e.target.checked,
                            })
                          }
                          className="accent-[var(--accent-orange)]"
                        />
                        Pollinator 1
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draft.bluePollinator2Rp}
                          onChange={(e) =>
                            setDraft({
                              ...draft,
                              bluePollinator2Rp: e.target.checked,
                            })
                          }
                          className="accent-[var(--accent-orange)]"
                        />
                        Pollinator 2
                      </label>
                    </div>
                  </div>
                </div>
              </div>

              <label className="block text-xs">
                <span className="text-[var(--text-secondary)] block mb-1">
                  General Match Observations
                </span>
                <textarea
                  rows={2}
                  value={draft.matchNotes}
                  onChange={(e) =>
                    setDraft({ ...draft, matchNotes: e.target.value })
                  }
                  placeholder="Match pace, flower contested battles, referee calls, replays..."
                  className="input-field w-full p-2.5 text-xs"
                />
              </label>
            </>
          ) : (
            activeRobot && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--border-hairline)]">
                  <div>
                    <span
                      className={`px-2 py-0.5 text-[11px] font-mono-num rounded-[4px] border mr-2 ${
                        activeRobot.alliance === 'red'
                          ? 'bg-[var(--red-fill)] text-[var(--red-ink)] border-[var(--red-border)]'
                          : 'bg-[var(--blue-fill)] text-[var(--blue-ink)] border-[var(--blue-border)]'
                      }`}
                    >
                      {formatAllianceLabel(activeRobot.alliance)}
                    </span>
                    <span className="font-mono-num font-bold text-base">
                      #{activeRobot.teamNumber}
                    </span>
                    <span className="text-sm text-[var(--text-secondary)] ml-2">
                      {teamMap.get(activeRobot.teamNumber)?.name ?? 'Unknown'}
                    </span>
                  </div>

                  <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--red-ink)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={activeRobot.disabledOrBrownout}
                      onChange={(e) =>
                        updateRobotEntry(activeRobot.teamNumber, {
                          disabledOrBrownout: e.target.checked,
                        })
                      }
                      className="accent-[var(--red-ink)]"
                    />
                    Disabled / Brownout
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-3.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[8px] space-y-2.5">
                    <div className="text-xs font-sans font-semibold text-[var(--text-secondary)]">
                      Autonomous (30s)
                    </div>
                    <div className="flex flex-wrap gap-4 text-xs">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={activeRobot.autoLeave}
                          onChange={(e) =>
                            updateRobotEntry(activeRobot.teamNumber, {
                              autoLeave: e.target.checked,
                            })
                          }
                          className="accent-[var(--accent-orange)]"
                        />
                        Auto Leave (+3)
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={activeRobot.autoPark}
                          onChange={(e) =>
                            updateRobotEntry(activeRobot.teamNumber, {
                              autoPark: e.target.checked,
                            })
                          }
                          className="accent-[var(--accent-orange)]"
                        />
                        Auto Park (+5)
                      </label>
                    </div>
                    <Stepper
                      label="Auto Hive Tips"
                      hint="20 pts each"
                      value={activeRobot.autoHiveTips}
                      onChange={(v) =>
                        updateRobotEntry(activeRobot.teamNumber, {
                          autoHiveTips: v,
                        })
                      }
                    />
                    <div className="pt-2 border-t border-[var(--border-hairline)] space-y-2">
                      <div className="text-xs font-sans font-semibold text-[var(--text-secondary)]">
                        TeleOp &amp; Final 60s
                      </div>
                      <Stepper
                        label="TeleOp Hive Tips"
                        hint="20 pts each"
                        value={activeRobot.teleopHiveTips}
                        onChange={(v) =>
                          updateRobotEntry(activeRobot.teamNumber, {
                            teleopHiveTips: v,
                          })
                        }
                      />
                      <Stepper
                        label="Flower Pollen Scored"
                        value={activeRobot.flowerPollenScored}
                        onChange={(v) =>
                          updateRobotEntry(activeRobot.teamNumber, {
                            flowerPollenScored: v,
                          })
                        }
                      />
                      <Stepper
                        label="Flower Nectar Placed"
                        value={activeRobot.flowerNectarPlaced}
                        onChange={(v) =>
                          updateRobotEntry(activeRobot.teamNumber, {
                            flowerNectarPlaced: v,
                          })
                        }
                      />
                      <Stepper
                        label="Garden Elements"
                        value={activeRobot.gardenElements}
                        onChange={(v) =>
                          updateRobotEntry(activeRobot.teamNumber, {
                            gardenElements: v,
                          })
                        }
                      />
                      <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={activeRobot.endgamePark}
                          onChange={(e) =>
                            updateRobotEntry(activeRobot.teamNumber, {
                              endgamePark: e.target.checked,
                            })
                          }
                          className="accent-[var(--accent-orange)]"
                        />
                        Endgame Loading Zone Park (+5)
                      </label>
                    </div>
                  </div>

                  <div className="p-3.5 bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[8px] space-y-3">
                    <div className="text-xs font-sans font-semibold text-[var(--text-secondary)]">
                      Robot Performance &amp; Discipline
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <label className="block">
                        <span className="text-[var(--text-secondary)] block mb-1">
                          Intake Speed
                        </span>
                        <select
                          value={activeRobot.intakeSpeed}
                          onChange={(e) =>
                            updateRobotEntry(activeRobot.teamNumber, {
                              intakeSpeed: e.target
                                .value as TeamMatchScoutingEntry['intakeSpeed'],
                            })
                          }
                          className="input-field w-full h-8 px-2 text-xs"
                        >
                          <option value="fast">Fast (Touch-it-own-it)</option>
                          <option value="avg">Average</option>
                          <option value="slow">Slow / Fumbles</option>
                        </select>
                      </label>

                      <label className="block">
                        <span className="text-[var(--text-secondary)] block mb-1">
                          Launcher Accuracy
                        </span>
                        <select
                          value={activeRobot.launcherAccuracy}
                          onChange={(e) =>
                            updateRobotEntry(activeRobot.teamNumber, {
                              launcherAccuracy: e.target
                                .value as TeamMatchScoutingEntry['launcherAccuracy'],
                            })
                          }
                          className="input-field w-full h-8 px-2 text-xs"
                        >
                          <option value="high">High (80%+)</option>
                          <option value="med">Medium (50–79%)</option>
                          <option value="low">Low (&lt;50%)</option>
                          <option value="none">No Launcher</option>
                        </select>
                      </label>
                    </div>

                    <label className="block text-xs">
                      <span className="text-[var(--text-secondary)] block mb-1">
                        Defense / Traffic Disruption (0–3)
                      </span>
                      <select
                        value={activeRobot.defenseRating}
                        onChange={(e) =>
                          updateRobotEntry(activeRobot.teamNumber, {
                            defenseRating: Number(
                              e.target.value,
                            ) as TeamMatchScoutingEntry['defenseRating'],
                          })
                        }
                        className="input-field w-full h-8 px-2 text-xs"
                      >
                        <option value={0}>0 · None / Pure Cycle</option>
                        <option value={1}>1 · Light Blocking</option>
                        <option value={2}>2 · Active Flower/Zone Denial</option>
                        <option value={3}>3 · Heavy Lock-Down Defense</option>
                      </select>
                    </label>

                    <Stepper
                      label="Minor Fouls Committed"
                      value={activeRobot.minorFouls}
                      onChange={(v) =>
                        updateRobotEntry(activeRobot.teamNumber, {
                          minorFouls: v,
                        })
                      }
                    />
                    <Stepper
                      label="Major Fouls / Cards"
                      value={activeRobot.majorFouls}
                      onChange={(v) =>
                        updateRobotEntry(activeRobot.teamNumber, {
                          majorFouls: v,
                        })
                      }
                    />

                    <label className="block text-xs pt-1">
                      <span className="text-[var(--text-secondary)] block mb-1">
                        Robot Match Notes
                      </span>
                      <textarea
                        rows={2}
                        value={activeRobot.notes}
                        onChange={(e) =>
                          updateRobotEntry(activeRobot.teamNumber, {
                            notes: e.target.value,
                          })
                        }
                        placeholder="Shooting spot, possession >4 risk, AprilTag lock speed..."
                        className="input-field w-full p-2 text-xs"
                      />
                    </label>
                  </div>
                </div>
              </div>
            )
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[var(--bg-surface)] border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2">
          <div>
            {existing && (
              <button
                type="button"
                onClick={() => {
                  onDelete(match.matchKey);
                  onClose();
                }}
                className="btn-ghost h-8 px-3 text-xs text-[var(--red-ink)] inline-flex items-center gap-1.5"
              >
                <Trash size={13} weight="bold" />
                Clear Saved Observation
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="btn-ghost h-8 px-3.5 text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn-primary h-8 px-4 text-xs inline-flex items-center gap-1.5"
            >
              <FloppyDisk size={14} weight="bold" />
              Save Match Data
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
