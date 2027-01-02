import { useEffect, useState, type CSSProperties } from 'react';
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

function clampPct(n: number): number {
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(100, n));
}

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
 * Observatory rail — verdict hero, linear bars, compact stat rows
 * -------------------------------------------------------------------------- */

export interface ObservatoryCoverageTiers {
  exactPct: number;
  approxPct: number;
  unmodeledPct: number;
  modeledPct?: number;
}

export interface ObservatoryMetricRange {
  min: number;
  max: number;
  low: number;
  high: number;
  mid?: number;
  format?: (n: number) => string;
}

export interface ObservatoryMetric {
  key: string;
  label: string;
  value: string;
  delta: string;
  tone?: 'gold' | 'success' | 'danger' | 'violet' | 'info';
  tip?: string;
  /** Optional min–max range tick drawn on a single track (e.g. best/worst damage). */
  range?: ObservatoryMetricRange;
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
  /** Whether the run cleared the encounter (drives the verdict chip). */
  cleared?: boolean;
  turnsLabel?: string;
  enemyHpRemainingPct?: number;
  teamHpRemainingPct?: number;
  coveragePct?: number;
  /** Exact/approx/unmodeled coverage split for the stacked coverage bar. */
  coverageTiers?: ObservatoryCoverageTiers | null;
  metrics?: ObservatoryMetric[];
  scenarioLabel?: string | null;
  scenarioDetail?: string | null;
  scenarioTags?: ObservatoryScenarioTag[];
  objectiveLabel?: string | null;
  objectiveTone?: 'pass' | 'fail' | 'na';
  warnings?: string[];
  modeLabel?: string;
  onResetTicks?: () => void;
}

function RangeTrack({ range }: { range: ObservatoryMetricRange }) {
  const min = Number.isFinite(range.min) ? range.min : 0;
  const max = Number.isFinite(range.max) ? range.max : min;
  const span = max - min;
  const pct = (v: number) => (span > 0 ? clampPct(((v - min) / span) * 100) : 0);
  const low = span > 0 ? pct(range.low) : 0;
  const high = span > 0 ? pct(range.high) : 100;
  const mid = range.mid != null ? (span > 0 ? pct(range.mid) : 50) : null;
  const fmt = range.format ?? ((n: number) => formatNumber(Math.round(n)));
  const label = `Range ${fmt(range.low)} to ${fmt(range.high)}${range.mid != null ? `, expected ${fmt(range.mid)}` : ''}`;
  return (
    <span className="numbers-obs-range" role="img" aria-label={label}>
      <span className="numbers-obs-range-track">
        <span
          className="numbers-obs-range-span"
          style={{ left: `${Math.min(low, high)}%`, width: `${Math.max(0, Math.abs(high - low))}%` }}
        />
        {mid != null && <span className="numbers-obs-range-mid" style={{ left: `${mid}%` }} />}
      </span>
    </span>
  );
}

/**
 * Sticky right-side Observatory rail: build identity, verdict hero (turns + cleared
 * chip), linear outcome bars (enemy HP removed with remaining notch, team HP, stacked
 * violet coverage), compact stat rows (with a best/worst range track) and local-only
 * remembered-ticks chip. App-native obsidian tokens, 11px floor, no circular dial.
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
  cleared: clearedProp,
  turnsLabel = '—',
  enemyHpRemainingPct = 0,
  teamHpRemainingPct = 0,
  coveragePct = 0,
  coverageTiers = null,
  metrics = [],
  scenarioLabel,
  scenarioDetail,
  scenarioTags = [],
  objectiveLabel,
  objectiveTone,
  warnings = [],
  modeLabel = 'expected run',
  onResetTicks,
}: NumbersObservatoryRailProps) {
  const classSlug = classLabel ? (CLASS_SLUG[classLabel] ?? 'unknown') : null;
  const cleared = clearedProp ?? (turnsLabel !== 'Not cleared' && turnsLabel !== '—');
  const enemyRemaining = clampPct(enemyHpRemainingPct);
  const enemyRemoved = clampPct(100 - enemyRemaining);
  const teamHp = clampPct(teamHpRemainingPct);
  const modeledPct = clampPct(coverageTiers?.modeledPct ?? coveragePct);
  const cov = coverageTiers
    ? {
        exactPct: clampPct(coverageTiers.exactPct),
        approxPct: clampPct(coverageTiers.approxPct),
        unmodeledPct: clampPct(coverageTiers.unmodeledPct),
      }
    : {
        exactPct: clampPct(coveragePct),
        approxPct: 0,
        unmodeledPct: clampPct(100 - clampPct(coveragePct)),
      };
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
        </div>
        <div className="numbers-obs-head">
          <span className="numbers-panel-meta">{modeLabel}</span>
          <span className="sim-badge is-gold">Simulated</span>
        </div>

        {empty ? (
          <p className="numbers-obs-empty">
            No simulation yet — add creatures in Edit to see the verdict.
          </p>
        ) : (
          <>
            <div className={`numbers-obs-verdict${cleared ? ' is-cleared' : ' is-unclear'}`} data-observatory-verdict>
              {sprite && (
                <CreatureSprite
                  name={sprite.name}
                  sprite={sprite.sprite}
                  klass={sprite.klass ?? undefined}
                  size="md"
                  className="numbers-obs-verdict-art"
                />
              )}
              <div className="numbers-obs-verdict-main">
                <span className="numbers-obs-verdict-turns">{turnsLabel}</span>
                <span className={`numbers-obs-verdict-state${cleared ? ' is-cleared' : ' is-unclear'}`}>
                  {cleared ? 'Cleared' : 'Not cleared'}
                </span>
              </div>
            </div>

            <div className="numbers-obs-bars" aria-label="Outcome bars">
              <div className="numbers-obs-bar-row" data-observatory-bar="enemy">
                <div className="numbers-obs-bar-head">
                  <span>Enemy HP removed</span>
                  <strong>{fmtPct(enemyRemoved)}</strong>
                </div>
                <div
                  className="numbers-obs-bar is-enemy"
                  role="img"
                  aria-label={`Enemy HP removed ${fmtPct(enemyRemoved)}; ${fmtPct(enemyRemaining)} remaining`}
                >
                  <span className="numbers-obs-bar-fill" style={{ width: `${enemyRemoved}%` }} />
                  <span className="numbers-obs-bar-notch" style={{ left: `${enemyRemoved}%` }} aria-hidden="true" />
                </div>
              </div>
              <div className="numbers-obs-bar-row" data-observatory-bar="team">
                <div className="numbers-obs-bar-head">
                  <span>Team HP</span>
                  <strong>{fmtPct(teamHp)}</strong>
                </div>
                <div
                  className="numbers-obs-bar is-team"
                  role="img"
                  aria-label={`Team HP remaining ${fmtPct(teamHp)}`}
                >
                  <span className="numbers-obs-bar-fill" style={{ width: `${teamHp}%` }} />
                </div>
              </div>
              <div className="numbers-obs-bar-row" data-observatory-bar="coverage">
                <div className="numbers-obs-bar-head">
                  <span>
                    Coverage
                    <InfoTip
                      plain
                      content={`Exact ${fmtPct(cov.exactPct)} · Approx ${fmtPct(cov.approxPct)} · Unmodeled ${fmtPct(cov.unmodeledPct)}.`}
                      label="Coverage breakdown"
                      placement="top"
                    >
                      <Info size={11} aria-hidden="true" />
                    </InfoTip>
                  </span>
                  <strong>{fmtPct(modeledPct)}</strong>
                </div>
                <div
                  className="numbers-obs-bar is-coverage"
                  role="img"
                  aria-label={`Coverage ${fmtPct(cov.exactPct)} exact, ${fmtPct(cov.approxPct)} approx, ${fmtPct(cov.unmodeledPct)} unmodeled`}
                >
                  <span className="is-exact" style={{ width: `${cov.exactPct}%` }} />
                  <span className="is-approx" style={{ width: `${cov.approxPct}%` }} />
                  <span className="is-unmodeled" style={{ width: `${cov.unmodeledPct}%` }} />
                </div>
              </div>
            </div>

            {metrics.length > 0 && (
              <div className="numbers-obs-stats" aria-label="Headline metrics">
                {metrics.map((m) => (
                  <div
                    key={m.key}
                    className={`numbers-obs-stat${m.tone ? ` obs-tone-${m.tone}` : ''}`}
                    data-observatory-metric={m.key}
                  >
                    <div className="numbers-obs-stat-main">
                      <span className="obs-tile-label">
                        {m.label}
                        {m.tip && (
                          <InfoTip plain content={m.tip} label={`${m.label} details`} placement="top">
                            <Info size={11} aria-hidden="true" />
                          </InfoTip>
                        )}
                      </span>
                      <span className="obs-tile-value">{m.value}</span>
                    </div>
                    {m.range && <RangeTrack range={m.range} />}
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
              <span className="numbers-obs-remnote">Local only — not in backups or cloud.</span>
            </div>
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
