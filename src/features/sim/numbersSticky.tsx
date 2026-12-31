import type { RefObject } from 'react';
import { Pin } from 'lucide-react';
import { formatDamage } from '../../lib/sim/evaluate';
import { BUILD_GOALS } from '../../lib/sim/buildContext';
import { effectiveCreatureClass } from '../../lib/build';
import type { Build, DataIndexes } from '../../lib/types';
import { formatNumber } from '../../lib/format';
import { GameIcon } from '../../components/GameIcon';
import {
  NUMBERS_JUMP_SECTIONS, type NumbersJumpTarget, type NumbersSection,
} from './numbersOnePage';

/* --------------------------------------------------------------------------
 * Numbers sticky compact jump toolbar — key stats + jump rail (pure, SSR-testable)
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

export interface NumbersJumpRailProps {
  sections?: readonly NumbersJumpTarget[];
  active: NumbersSection;
  onJump?: (section: NumbersSection) => void;
  navRef?: RefObject<HTMLElement | null>;
  className?: string;
}

/**
 * Scrollspy jump rail: real anchor links (`#numbers-…`) with `aria-current="location"`
 * on the active section. One rail instance per surface (no tablist / duplicated tabs).
 */
export function NumbersJumpRail({
  sections = NUMBERS_JUMP_SECTIONS,
  active,
  onJump,
  navRef,
  className = '',
}: NumbersJumpRailProps) {
  return (
    <nav
      ref={navRef}
      className={`numbers-jump-rail${className ? ` ${className}` : ''}`}
      aria-label="Numbers sections"
    >
      <span className="numbers-jump-cap" aria-hidden="true">
        <Pin size={11} aria-hidden="true" /> Jump
      </span>
      <div className="numbers-jump-links">
        {sections.map((section) => {
          const isActive = section.id === active;
          return (
            <a
              key={section.id}
              href={`#${section.anchor}`}
              data-numbers-jump={section.id}
              className={`numbers-jump-link${isActive ? ' is-active' : ''}`}
              aria-current={isActive ? 'location' : undefined}
              onClick={(e) => {
                if (!onJump) return;
                e.preventDefault();
                onJump(section.id);
              }}
            >
              {section.label}
            </a>
          );
        })}
      </div>
    </nav>
  );
}

export interface NumbersStickyBarProps {
  sections?: readonly NumbersJumpTarget[];
  activeSection: NumbersSection;
  onJump: (section: NumbersSection) => void;
  buildName: string;
  specId?: string | null;
  stats?: NumbersStickyStats | null;
  compact: boolean;
  barRef?: RefObject<HTMLDivElement | null>;
  sentinelRef?: RefObject<HTMLSpanElement | null>;
  navRef?: RefObject<HTMLElement | null>;
}

/**
 * Sticky Numbers jump toolbar: the jump rail sits in flow below the hero and
 * pins under the workspace bar, folding in the compact identity row (build name
 * + key stats) while stuck. No tablist — one scrollspy anchor rail.
 */
export function NumbersStickyBar({
  sections = NUMBERS_JUMP_SECTIONS,
  activeSection,
  onJump,
  buildName,
  specId,
  stats,
  compact,
  barRef,
  sentinelRef,
  navRef,
}: NumbersStickyBarProps) {
  return (
    <div
      ref={barRef}
      className={`numbers-sticky-bar numbers-jump-bar${compact ? ' is-compact' : ''}`}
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
      <NumbersJumpRail sections={sections} active={activeSection} onJump={onJump} navRef={navRef} />
    </div>
  );
}
