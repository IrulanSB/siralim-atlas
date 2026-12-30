import type { RefObject } from 'react';
import { formatDamage } from '../../lib/sim/evaluate';
import { BUILD_GOALS } from '../../lib/sim/buildContext';
import { effectiveCreatureClass } from '../../lib/build';
import type { Build, DataIndexes } from '../../lib/types';
import { formatNumber } from '../../lib/format';
import { GameIcon } from '../../components/GameIcon';
import { SegmentedTabs, type SegmentedTab } from '../../components/obsidian';

/* --------------------------------------------------------------------------
 * Numbers sticky compact toolbar — key stats + bar (pure, SSR-testable)
 * -------------------------------------------------------------------------- */

export interface NumbersStickyStats {
  damage: string;
  turns: string;
  survivability: string;
  /** Turns-to-clear 1-turn success emphasis (matches the hero tile tone). */
  turnsStrong: boolean;
}

const fmtInt = (n: number) => formatNumber(Math.max(0, Math.round(n)));
const fmtPct = (n: number) => `${formatNumber(Math.round(n * 10) / 10)}%`;
const fmtDmg = (n: number) => formatDamage(Math.max(0, Math.round(n)));

/** Real readouts for the compact toolbar, formatted exactly like the hero tiles' final values. */
export function numbersStickyStats(args: {
  totalDamage: number;
  isClear: boolean;
  clearTurns: number | null | undefined;
  ttkTurns: number | null | undefined;
  teamHpRemainingPct: number;
}): NumbersStickyStats {
  const { totalDamage, isClear, clearTurns, ttkTurns, teamHpRemainingPct } = args;
  const turns = isClear
    ? (clearTurns != null ? `${fmtInt(clearTurns)} turn${Math.round(clearTurns) === 1 ? '' : 's'}` : 'Not cleared')
    : (ttkTurns != null ? `${fmtInt(ttkTurns)} turn${Math.round(ttkTurns) === 1 ? '' : 's'}` : '—');
  return {
    damage: fmtDmg(totalDamage),
    turns,
    survivability: fmtPct(teamHpRemainingPct),
    turnsStrong: isClear && clearTurns === 1,
  };
}

/** Primary party class for the hero identity chip (most common effective class; ties keep slot order). */
export function buildIdentityClass(build: Pick<Build, 'party'>, index: DataIndexes): string | null {
  const counts = new Map<string, number>();
  let leader: string | null = null;
  for (const slot of build.party) {
    if (!slot?.creatureId) continue;
    const klass = effectiveCreatureClass(slot, index);
    if (!klass) continue;
    if (!leader) leader = klass;
    counts.set(klass, (counts.get(klass) ?? 0) + 1);
  }
  if (!leader) return null;
  let best = leader;
  let bestCount = counts.get(leader) ?? 0;
  for (const [klass, count] of counts) {
    if (count > bestCount) { best = klass; bestCount = count; }
  }
  return best;
}

/** Explicit build-context goal label (only when the user picked one; never guessed). */
export function buildIdentityGoal(build: Pick<Build, 'context'>): string | null {
  const goal = build.context?.goal;
  if (!goal) return null;
  return BUILD_GOALS.find((g) => g.id === goal)?.label ?? null;
}

export interface NumbersStickyBarProps {
  tabs: readonly SegmentedTab[];
  value: string;
  onChange: (id: string) => void;
  buildName: string;
  specId?: string | null;
  stats?: NumbersStickyStats | null;
  compact: boolean;
  barRef?: RefObject<HTMLDivElement | null>;
  sentinelRef?: RefObject<HTMLSpanElement | null>;
}

/**
 * Sticky Numbers tab strip: a plain tab row at scroll top that folds into the
 * compact toolbar (build name + key stats + 7 tabs) while pinned under the
 * workspace bar. One SegmentedTabs instance keeps tab ids/ARIA unique.
 */
export function NumbersStickyBar({
  tabs,
  value,
  onChange,
  buildName,
  specId,
  stats,
  compact,
  barRef,
  sentinelRef,
}: NumbersStickyBarProps) {
  return (
    <div
      ref={barRef}
      className={`numbers-tabsbar numbers-tabsbar-v4 numbers-sticky-bar${compact ? ' is-compact' : ''}`}
      data-compact={compact ? 'true' : 'false'}
    >
      <div className="numbers-sticky-id" aria-hidden={!compact}>
        {specId && (
          <span className="numbers-sticky-spec" aria-hidden="true">
            <GameIcon kind="spec" id={specId} size={16} decorative />
          </span>
        )}
        <span className="numbers-sticky-name">{buildName || 'Untitled build'}</span>
        {stats && (
          <span className="numbers-sticky-stats">
            <span><span className="sr-only">Damage to clear: </span>{stats.damage}</span>
            <i aria-hidden="true">·</i>
            <span className={stats.turnsStrong ? 'is-succ' : undefined}><span className="sr-only">Turns to clear: </span>{stats.turns}</span>
            <i aria-hidden="true">·</i>
            <span><span className="sr-only">Survivability: </span>{stats.survivability}</span>
          </span>
        )}
      </div>
      {sentinelRef && <span ref={sentinelRef} className="numbers-sticky-sentinel" aria-hidden="true" />}
      <SegmentedTabs
        tabs={tabs}
        value={value}
        onChange={onChange}
        ariaLabel="Numbers sections"
        idPrefix="numbers-tab"
      />
    </div>
  );
}
