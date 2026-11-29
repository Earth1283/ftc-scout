import React from 'react';
import { Warning } from '@phosphor-icons/react';
import { effectiveTotalOpr } from '../core/analytics';
import type { CanonicalTeam } from '../core/types';

interface TeamHoverTooltipProps {
  team: CanonicalTeam | undefined;
  teamNumber: number;
  isOurTeam?: boolean;
  upcomingOpponentMatches?: string[];
  upcomingPartnerMatches?: string[];
  children: React.ReactNode;
  className?: string;
}

export const TeamHoverTooltip: React.FC<TeamHoverTooltipProps> = ({
  team,
  teamNumber,
  isOurTeam = false,
  upcomingOpponentMatches = [],
  upcomingPartnerMatches = [],
  children,
  className = 'inline-flex',
}) => {
  const [coords, setCoords] = React.useState<{ x: number; y: number } | null>(
    null,
  );

  const isFutureOpponent = upcomingOpponentMatches.length > 0 && !isOurTeam;
  const isFuturePartner = upcomingPartnerMatches.length > 0 && !isOurTeam;

  const updatePos = (clientX: number, clientY: number) => {
    const pad = 14;
    const width = 276;
    const estHeight = isFutureOpponent || isFuturePartner ? 185 : 145;
    const vx = typeof window !== 'undefined' ? window.innerWidth : 1200;
    const vy = typeof window !== 'undefined' ? window.innerHeight : 800;

    let x = clientX + pad;
    let y = clientY + pad;
    if (x + width > vx - 8) x = Math.max(8, clientX - width - pad);
    if (y + estHeight > vy - 8) y = Math.max(8, clientY - estHeight - pad);
    setCoords({ x, y });
  };

  const effOpr = team ? effectiveTotalOpr(team) : 0;
  const rp = team?.rpSummary;
  const avgRpDisplay = rp?.officialRankingScore ?? rp?.avgRp ?? null;

  return (
    <span
      className={className}
      onMouseEnter={(e) => updatePos(e.clientX, e.clientY)}
      onMouseMove={(e) => updatePos(e.clientX, e.clientY)}
      onMouseLeave={() => setCoords(null)}
    >
      {children}
      {coords && (
        <div
          role="tooltip"
          style={{ left: coords.x, top: coords.y, width: 276 }}
          className={`fixed z-[70] pointer-events-none rounded-[8px] bg-[var(--bg-canvas)]/95 backdrop-blur-md p-3 shadow-2xl border space-y-2 ${
            isFutureOpponent
              ? 'border-[var(--red-vibrant-border)] shadow-[0_0_24px_rgba(239,45,66,0.28)]'
              : isFuturePartner
                ? 'border-[var(--blue-vibrant-border)] shadow-[0_0_20px_rgba(37,132,255,0.2)]'
                : 'border-[var(--border-strong)]'
          }`}
        >
          {isFutureOpponent && (
            <div className="px-2 py-1 rounded-[4px] bg-[var(--red-vibrant-fill)] border border-[var(--red-vibrant-border)] text-[var(--red-vibrant-ink)] text-[11px] font-sans font-semibold flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1">
                <Warning size={11} weight="fill" />
                Upcoming Opponent
              </span>
              <span className="font-mono-num truncate">
                {upcomingOpponentMatches.join(', ')}
              </span>
            </div>
          )}

          {isFuturePartner && (
            <div className="px-2 py-1 rounded-[4px] bg-[var(--blue-vibrant-fill)] border border-[var(--blue-vibrant-border)] text-[var(--blue-vibrant-ink)] text-[11px] font-sans font-semibold flex items-center justify-between gap-2">
              <span>Upcoming Partner</span>
              <span className="font-mono-num truncate">
                {upcomingPartnerMatches.join(', ')}
              </span>
            </div>
          )}

          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="font-mono-num font-bold text-sm text-[var(--text-primary)] leading-tight">
                #{teamNumber}{' '}
                {isOurTeam && (
                  <span className="font-sans text-[11px] font-semibold text-[var(--accent-orange)]">
                    (Our Team)
                  </span>
                )}
              </div>
              <div className="text-xs font-medium text-[var(--text-secondary)] truncate">
                {team?.name ?? 'Unknown Team'}
              </div>
            </div>
            {team?.stats.eventRank !== null && team?.stats.eventRank !== undefined && (
              <span className="px-1.5 py-0.5 text-[10px] font-mono-num bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-[4px] shrink-0">
                Rk #{team.stats.eventRank}
              </span>
            )}
          </div>

          {team && (
            <div className="grid grid-cols-3 gap-1.5 p-2 rounded-[6px] bg-[var(--bg-surface)] border border-[var(--border-hairline)] font-mono-num text-xs">
              <div>
                <div className="text-[10px] font-sans text-[var(--text-muted)]">OPR</div>
                <div className="font-bold text-[var(--accent-orange)]">
                  {effOpr > 0 ? effOpr.toFixed(1) : '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-[var(--text-muted)]">Avg RP</div>
                <div className="font-bold text-[var(--text-primary)]">
                  {avgRpDisplay !== null ? avgRpDisplay.toFixed(2) : '—'}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-sans text-[var(--text-muted)]">W-L-T</div>
                <div className="font-bold text-[var(--text-secondary)]">
                  {team.stats.wins}-{team.stats.losses}-{team.stats.ties}
                </div>
              </div>
            </div>
          )}

          {rp && (rp.bonusRp > 0 || rp.avgHiveTips !== null) && (
            <div className="text-[10px] font-mono-num text-[var(--text-secondary)] flex items-center justify-between">
              <span>
                RP: {rp.totalRp} ({rp.matchResultRp}W + {rp.bonusRp}B)
              </span>
              {rp.avgHiveTips !== null && (
                <span>Avg Tips: {rp.avgHiveTips.toFixed(1)}</span>
              )}
            </div>
          )}

          {team?.pitNotes.tags && team.pitNotes.tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {team.pitNotes.tags.slice(0, 3).map((tag) => (
                <span
                  key={tag}
                  className="px-1.5 py-0.5 text-[10px] bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-hairline)] rounded-[4px]"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </span>
  );
};
