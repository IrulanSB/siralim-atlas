import { useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { CheckCircle2, Info, RotateCcw } from 'lucide-react';
import { formatDamage } from '../../lib/sim/evaluate';
import { BUILD_GOALS } from '../../lib/sim/buildContext';
import { effectiveCreatureClass } from '../../lib/build';
import type { Build, DataIndexes } from '../../lib/types';
import { CLASS_SLUG, classColor, formatNumber } from '../../lib/format';
import { GameIcon } from '../../components/GameIcon';
import { CreatureSprite } from '../../components/ui';
import { InfoTip } from '../../components/InfoTip';
import {
  countRememberedTicks, hasNumbersTicks, loadNumbersTicks, subscribeNumbersTicks,
} from './numbersTicks';

/* --------------------------------------------------------------------------
 * Numbers Observatory rail + remembered-tick chip (pure, SSR-testable)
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

/** Real readouts for compact stats + the Observatory rail, formatted like the hero tiles' final values. */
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

/** Connection status between the build's recorded run context and the numbers shown. */
export function numbersModeLabel(mode: 'expected' | 'best' | 'worst' | string): string {
  return mode === 'best' ? 'best case' : mode === 'worst' ? 'worst case' : 'expected run';
}

export function numbersRememberedLabel(stored: boolean): string {
  return stored ? 'Remembered for this build · saved locally' : 'Local-only ticks · not saved yet';
}

export interface NumbersTickMemoryProps {
  buildId: string;
  onReset?: () => void;
  showReset?: boolean;
  className?: string;
}

/**
 * Subtle "Remembered for this build · saved locally" chip + Reset ticks helper.
 * Reads the local-only per-build ticks store and re-renders on save/reset events.
 */
export function NumbersTickMemory({ buildId, onReset, showReset = true, className = '' }: NumbersTickMemoryProps) {
  const [state, setState] = useState<{ stored: boolean; count: number }>(() => {
    const s = loadNumbersTicks(buildId);
    return { stored: s != null, count: countRememberedTicks(s) };
  });
  useEffect(() => {
    const refresh = () => {
      const s = loadNumbersTicks(buildId);
      setState({ stored: s != null, count: countRememberedTicks(s) });
    };
    refresh();
    return subscribeNumbersTicks(buildId, refresh);
  }, [buildId]);
  return (
    <span className={`numbers-remember-wrap${className ? ` ${className}` : ''}`} data-numbers-remember>
      <span
        className={`sim-pill is-good numbers-remember${state.stored ? ' is-stored' : ''}`}
        data-save-state={state.stored ? 'saved' : 'empty'}
      >
        <CheckCircle2 size={11} aria-hidden="true" /> {numbersRememberedLabel(state.stored)}
        {state.stored && state.count > 0 ? <span className="numbers-remember-count"> · {state.count}</span> : null}
      </span>
      {showReset && onReset && (
        <button
          type="button"
          className="link-btn numbers-reset-ticks"
          data-reset-ticks
          onClick={onReset}
          disabled={!hasNumbersTicks(buildId)}
        >
          <RotateCcw size={11} aria-hidden="true" /> Reset ticks
        </button>
      )}
    </span>
  );
}

/* --------------------------------------------------------------------------
 * Observatory dial + rail
 * -------------------------------------------------------------------------- */

export interface ObservatoryDialProps {
  /** Turns to clear label, e.g. "1 turn". */
  turnsLabel: string;
  /** Enemy HP remaining at the end (0 = removed). */
  enemyHpRemainingPct: number;
  teamHpRemainingPct: number;
  coveragePct: number;
  size?: number;
  children?: ReactNode;
}

function dialArc(cx: number, cy: number, r: number, pct: number): { dash: string; circumference: number } {
  const circumference = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, Number.isFinite(pct) ? pct : 0));
  return { dash: `${(circumference * clamped) / 100} ${circumference}`, circumference };
}

/** Radial Observatory dial: gold enemy-removed ring, green team-HP ring, violet coverage ring. */
export function ObservatoryDial({ enemyHpRemainingPct, teamHpRemainingPct, coveragePct, size = 156, children }: ObservatoryDialProps) {
  const c = 78;
  const rings: { r: number; pct: number; className: string; key: string }[] = [
    { key: 'enemy', r: 70, pct: 100 - Math.max(0, Math.min(100, enemyHpRemainingPct)), className: 'is-enemy' },
    { key: 'team', r: 59, pct: teamHpRemainingPct, className: 'is-team' },
    { key: 'cov', r: 48, pct: coveragePct, className: 'is-coverage' },
  ];
  return (
    <div className="numbers-obs-dial" style={{ width: size, height: size }}>
      <svg className="numbers-obs-dial-svg" viewBox="0 0 156 156" width={size} height={size} aria-hidden="true">
        <circle cx={c} cy={c} r={39} className="numbers-obs-dial-core" />
        {rings.map((ring) => {
          const arc = dialArc(c, c, ring.r, ring.pct);
          return (
            <g key={ring.key} transform={`rotate(-90 ${c} ${c})`}>
              <circle cx={c} cy={c} r={ring.r} className="numbers-obs-dial-track" />
              <circle
                cx={c}
                cy={c}
                r={ring.r}
                className={`numbers-obs-dial-arc ${ring.className}`}
                strokeDasharray={arc.dash}
                strokeDashoffset={0}
                strokeLinecap="butt"
              />
            </g>
          );
        })}
      </svg>
      {children != null && <span className="numbers-obs-dial-center">{children}</span>}
    </div>
  );
}

export interface ObservatoryMetric {
  key: string;
  label: string;
  value: string;
  delta: string;
  tone?: 'gold' | 'success' | 'danger' | 'violet' | 'info';
  tip?: string;
}

export interface ObservatoryScenarioTag {
  label: string;
  tone?: 'good' | 'info' | 'neutral' | 'warn' | 'bad';
}

export interface NumbersObservatoryRailProps {
  buildId: string;
  buildName: string;
  specId?: string | null;
  goalLabel?: string | null;
  classLabel?: string | null;
  levelLabel?: string | null;
  rdLabel?: string | null;
  sprite?: { name: string; sprite: string | null; klass?: string | null } | null;
  /** Empty state: show the identity + a short placeholder instead of a simulated verdict. */
  empty?: boolean;
  turnsLabel?: string;
  enemyHpRemainingPct?: number;
  teamHpRemainingPct?: number;
  coveragePct?: number;
  metrics?: ObservatoryMetric[];
  scenarioLabel?: string | null;
  scenarioDetail?: string | null;
  scenarioTags?: ObservatoryScenarioTag[];
  objectiveLabel?: string | null;
  objectiveTone?: 'pass' | 'fail' | 'na';
  warnings?: string[];
  facts?: { label: string; value: string }[];
  modeLabel?: string;
  onResetTicks?: () => void;
}

/**
 * Sticky right-side Observatory rail (round-3 A): build identity, radial verdict dial,
 * arc/stat gauge tiles, scenario + realm tags, remembered-ticks chip and quick run facts.
 * App-native only: obsidian tokens, .obs-panel/.obs-tile/.sim-badge classes, 11px floor.
 */
export function NumbersObservatoryRail({
  buildId,
  buildName,
  specId,
  goalLabel,
  classLabel,
  levelLabel,
  rdLabel,
  sprite,
  empty = false,
  turnsLabel = '—',
  enemyHpRemainingPct = 0,
  teamHpRemainingPct = 0,
  coveragePct = 0,
  metrics = [],
  scenarioLabel,
  scenarioDetail,
  scenarioTags = [],
  objectiveLabel,
  objectiveTone,
  warnings = [],
  facts = [],
  modeLabel = 'expected run',
  onResetTicks,
}: NumbersObservatoryRailProps) {
  const classSlug = classLabel ? (CLASS_SLUG[classLabel] ?? 'unknown') : null;
  return (
    <aside className="numbers-obs-rail" aria-label="Observatory right panel" data-numbers-rail>
      <section className="obs-panel numbers-obs-panel">
        <div className="numbers-obs-id">
          {specId && (
            <span className="numbers-hero-spec" aria-hidden="true">
              <GameIcon kind="spec" id={specId} size={16} decorative />
            </span>
          )}
          <h1 className="numbers-hero-title">{buildName || 'Untitled build'}</h1>
          {classLabel && (
            <span
              className={`numbers-class-chip class-${classSlug}`}
              style={{ '--chip-color': classColor(classLabel) } as CSSProperties}
            >
              <i aria-hidden="true" />
              {classLabel}
            </span>
          )}
        </div>
        <div className="numbers-obs-subline">
          {goalLabel && <span className="numbers-hero-tag">{goalLabel}</span>}
          {levelLabel && <span className="numbers-hero-tag">{levelLabel}</span>}
          {rdLabel && <span className="numbers-hero-tag">{rdLabel}</span>}
          <span className="sim-badge is-gold">Simulated</span>
        </div>

        <div className="numbers-obs-head">
          <span className="obs-kicker">Observatory</span>
          <span className="numbers-panel-meta">{modeLabel}</span>
        </div>

        {empty ? (
          <p className="numbers-obs-empty">
            No simulation yet — add creatures in Edit to see the verdict, gauges and coverage here.
          </p>
        ) : (
          <>
            <ObservatoryDial
              turnsLabel={turnsLabel}
              enemyHpRemainingPct={enemyHpRemainingPct}
              teamHpRemainingPct={teamHpRemainingPct}
              coveragePct={coveragePct}
            >
              {sprite && (
                <CreatureSprite
                  name={sprite.name}
                  sprite={sprite.sprite}
                  klass={sprite.klass ?? undefined}
                  size="md"
                  className="numbers-obs-dial-art"
                />
              )}
              <b className="numbers-obs-dial-turns">{turnsLabel}</b>
              <em>enemy HP {formatNumber(Math.round(enemyHpRemainingPct * 10) / 10)}% · team HP {formatNumber(Math.round(teamHpRemainingPct * 10) / 10)}%</em>
            </ObservatoryDial>
            <div className="numbers-obs-dial-legend" aria-label="Dial rings">
              <span className="numbers-obs-leg"><i className="is-enemy" aria-hidden="true" /> Enemy HP removed {formatNumber(Math.round((100 - enemyHpRemainingPct) * 10) / 10)}%</span>
              <span className="numbers-obs-leg"><i className="is-team" aria-hidden="true" /> Team HP {formatNumber(Math.round(teamHpRemainingPct * 10) / 10)}%</span>
              <span className="numbers-obs-leg"><i className="is-coverage" aria-hidden="true" /> Coverage {formatNumber(Math.round(coveragePct))}%</span>
            </div>

            {metrics.length > 0 && (
              <div className="numbers-obs-gauges" aria-label="Headline metrics">
                {metrics.map((m) => (
                  <div
                    key={m.key}
                    className={`obs-tile numbers-obs-gauge${m.tone ? ` obs-tone-${m.tone}` : ''}`}
                    data-observatory-metric={m.key}
                  >
                    <span className="obs-tile-label">
                      {m.label}
                      {m.tip && (
                        <InfoTip plain content={m.tip} label={`${m.label} details`} placement="top">
                          <Info size={11} aria-hidden="true" />
                        </InfoTip>
                      )}
                    </span>
                    <span className="obs-tile-value">{m.value}</span>
                    <span className="obs-tile-delta">{m.delta}</span>
                  </div>
                ))}
              </div>
            )}

            {(scenarioLabel || scenarioTags.length > 0) && (
              <div className="numbers-obs-scen">
                {scenarioLabel && <div className="numbers-obs-scen-label">{scenarioLabel}</div>}
                {scenarioTags.length > 0 && (
                  <div className="numbers-obs-scen-tags">
                    {scenarioTags.map((tag, i) => (
                      <span key={`${tag.label}-${i}`} className={`sim-badge is-${tag.tone ?? 'neutral'}`}>{tag.label}</span>
                    ))}
                  </div>
                )}
                {(objectiveLabel || scenarioDetail) && (
                  <div className="numbers-obs-scen-obj">
                    {objectiveLabel && (
                      <span className={`sim-badge is-${objectiveTone === 'pass' ? 'good' : objectiveTone === 'fail' ? 'bad' : 'neutral'}`}>
                        {objectiveLabel}
                      </span>
                    )}
                    {scenarioDetail && <span className="numbers-obs-scen-detail">{scenarioDetail}</span>}
                  </div>
                )}
                {warnings.length > 0 && (
                  <p className="numbers-obs-warn" role="note">
                    {warnings.slice(0, 2).map((w, i) => <span key={i}>{w}</span>)}
                  </p>
                )}
              </div>
            )}

            <div className="numbers-obs-remblock">
              <NumbersTickMemory buildId={buildId} onReset={onResetTicks} />
              <span className="numbers-obs-remnote">Local only — this browser, this build. Excluded from backups and cloud.</span>
            </div>

            {facts.length > 0 && (
              <dl className="numbers-obs-facts" aria-label="Quick facts">
                {facts.map((f) => (
                  <div key={f.label}>
                    <dt>{f.label}</dt>
                    <dd>{f.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </>
        )}

        {empty && (
          <div className="numbers-obs-remblock">
            <NumbersTickMemory buildId={buildId} onReset={onResetTicks} />
          </div>
        )}
      </section>
    </aside>
  );
}
