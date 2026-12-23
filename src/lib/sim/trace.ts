import type { SimMetrics } from './types';

/**
 * Structured simulator trace contract.
 *
 * A full (non-lightweight) simulation records a deterministic, append-ordered
 * list of typed events alongside the legacy `log: string[]` lines. Lightweight
 * evaluations (optimizer/Compare/evaluateQuick) do not allocate or capture a
 * trace (`SimMetrics.trace` is `undefined`), keeping their hot path unchanged.
 *
 * Semantics / conventions
 * -----------------------
 * - `seq` starts at 0 and is strictly increasing in append order.
 * - `turn` is 1..horizon; pre-battle setup beats (which occur before turn 1 is
 *   entered) are attributed to turn 1 so every event is inside the horizon.
 * - `actor`/`target` identity comes from `FighterState` references wherever
 *   possible (`actorUid`, `actorSlot`, `actorSide`, `targetUid`, `targetSlot`,
 *   `targetSide`, and names). String-only sources (system messages, unnamed
 *   damage sources) use `actorSide: 'system'` unless noted.
 * - `actorHp`/`targetHp` are the post-event current HP (clamped at 0) whenever
 *   a live `FighterState` reference was available at record time.
 * - `amount` is rounded. Attack/cast/other damage events store the credited
 *   damage; heal events store effective healing; barrier events store barrier
 *   added (grants) or absorbed (barrier mitigation); statusTick events store
 *   actual tick damage/healing; summon events store added stacks.
 * - `attack`: one event per attack hit (including trait/extra attacks). The
 *   event carries `crit: true` on deterministic critical hits. Dodged/avoided
 *   attacks emit a `dodge` event instead of a damage event. Fully negated
 *   actions emit `other` (`negates ...`).
 * - `crit`: emitted immediately after an attack/cast event for deterministic
 *   critical hits (the source event also has `crit: true`).
 * - `dodge`: emitted for deterministic dodge or avoidance rolls.
 * - `cast`: a cast action event (action `casts <spell>`, `spellName`, no
 *   `amount`) is recorded once per actual cast in `castSpell`. Spell damage
 *   hits are recorded as `cast` events carrying `amount` and action
 *   `casts <spell> at` / `casts at` (so replay/Numbers can read both the cast
 *   beat and its damage beats).
 * - `statusApply`: recorded from `recordStatusApplied` for every applied
 *   (including refreshed) status; `statusId` is the canonical status id.
 *   Barrier grants/absorptions use `barrier` events (with `statusId:
 *   'barrier'`) rather than duplicate `statusApply` events.
 * - `statusTick`: damage/heal ticks from Burning, Poisoned, Bleeding, Bomb,
 *   Mania and Mending, including barrier-blocked/prevented 0-amount ticks.
 * - `statusExpire`: any status removal from `removeStatus` (expire, consume,
 *   cleanse, dispel, steal, deplete, remove); `note` carries the reason. The
 *   barrier pool is tracked with `barrier` events instead.
 * - `heal` / `barrier` / `revive` / `death` / `summon` / `extraTurn` /
 *   `timeline`: emitted from the corresponding engine helpers. Prevented
 *   timeline moves are recorded as `timeline` with an explanatory `note`.
 * - `proc`: a trigger binding that passed conditions/chance and executed
 *   (including battle-start / wave-start bindings); `note` includes the
 *   trigger id and outcome when available.
 * - `other`: notable beats without a dedicated kind (defend/provoke, shields,
 *   negates, turn skips, minion trait grants, minion stat effects, etc.).
 *
 * Approximate markers
 * -------------------
 * `approx: true` is populated only where cheaply and honestly determinable:
 * - events produced by an IR clause whose `effectiveClauseTier` is `'approx'`
 *   (propagated through actions into damage/heal/barrier/status/revive/cast/
 *   timeline/summon events, and into status state so later ticks/expiry keep
 *   the marker);
 * - cast events for spell models whose overall IR tier is `'approx'`, and
 *   legacy spell effects derived from such models;
 * - `proc` events for approximate trigger clauses.
 * Events without determinable provenance leave `approx` undefined; no
 * precision is invented for legacy named-trait shortcuts or expected-mode
 * probability weighting.
 *
 * Caps & determinism
 * ------------------
 * At most `SIM_TRACE_MAX_EVENTS` (1200) events are appended by default; when
 * `options.traceLimit` is supplied (e.g. `SIM_TRACE_FULL_MAX_EVENTS` = 6000 for
 * an explicit "Load full log" request) that cap is used instead. Once the cap
 * is hit further events are dropped and `truncated: true` is set while the
 * legacy `log` keeps its own 400-entry / 220-line caps untouched. `trace.limit`
 * records the cap that was applied. For the same build, options, RNG mode and
 * seed key the trace is byte-for-byte stable.
 *
 * Causal control annotations
 * --------------------------
 * Engine behavior that alters targeting is annotated on the resulting damage
 * event where it is actually applied: a Confused attacker redirected to an ally
 * carries `note: 'Confused → redirected to ally'` (+ `' (weighted)'` in Expected
 * mode) and `control: 'confused'`; a Blinded attacker's randomized target
 * carries `note: 'Blinded → random target'` (+ `' (weighted)'`) and
 * `control: 'blind'`. Only real modeled behavior is annotated — Blinded
 * randomizes the target pool in this engine (it does not cause a miss).
 *
 * Getting a trace on demand (optimizer/Compare options)
 * -----------------------------------------------------
 * Lightweight helpers (`evaluateQuick`, any options with `lightweight: true`)
 * never return a trace. To inspect a trace for an optimizer/Compare context,
 * call `evaluateBuild(build, data, index, options, seedKey)` with full options
 * (omit `lightweight` or set it to false). This works for:
 * - dummy benchmark options (`buildDummyBenchmarkOptions(sim)`);
 * - enemy benchmark options (`buildEnemyBenchmarkOptions(sim, definition)`);
 * - library scenario options (`scenario: 'library', scenarioId: ...`);
 * - compare scenario options — `evaluateBuild` resolves the scenario itself.
 * The result exposes `trace` on `expected`, `best` and `worst`.
 */
export type SimEventKind =
  | 'attack' | 'cast' | 'statusApply' | 'statusTick' | 'statusExpire' | 'heal' | 'barrier'
  | 'proc' | 'extraTurn' | 'timeline' | 'death' | 'summon' | 'revive' | 'dodge' | 'crit' | 'other';

export type SimTraceControl = 'confused' | 'blind';

export interface SimTraceEvent {
  /** Strictly increasing append order, starting at 0. */
  seq: number;
  /** 1..horizon (pre-battle setup beats are attributed to turn 1). */
  turn: number;
  kind: SimEventKind;
  /** Fighter uid (ally:... / enemy:...) when the actor is a fighter. */
  actorUid?: string;
  /** Display name (or system/source label for non-fighter actors). */
  actor: string;
  actorSide: 'ally' | 'enemy' | 'system';
  actorSlot?: number | null;
  targetUid?: string;
  target?: string;
  targetSide?: 'ally' | 'enemy' | 'system';
  targetSlot?: number | null;
  /** Attack / spell / trait / status name or action label. */
  action?: string;
  /** Rounded damage / heal / barrier amount (added stacks for summons, count for extra turns). */
  amount?: number;
  /** Canonical status id (e.g. 'burning', 'debuff:...' normalized form). */
  statusId?: string;
  /** Trait/spell/gem source label if known. */
  source?: string;
  spellName?: string;
  crit?: boolean;
  dodge?: boolean;
  /** True when the event source relies on approximate coverage modeling. */
  approx?: boolean;
  /** Causal control modifier actually applied to this event's targeting, when any. */
  control?: SimTraceControl;
  note?: string;
  /** Post-event current HP of actor when known. */
  actorHp?: number;
  /** Post-event current HP of target when known. */
  targetHp?: number;
}

export interface SimTraceCombatant {
  uid: string;
  side: 'ally' | 'enemy';
  slot: number | null;
  wave?: number;
  name: string;
  klass: string;
  creatureId?: string | null;
  level?: number | null;
  maxHp: number;
  startHp: number;
  isBoss?: boolean;
  isProxy?: boolean;
  isDummy?: boolean;
}

export interface SimTrace {
  events: SimTraceEvent[];
  combatants: SimTraceCombatant[];
  /** True when more than the applied event cap were produced (excess dropped). */
  truncated?: boolean;
  /** Event cap applied to this trace (`options.traceLimit`, default 1200). */
  limit?: number;
}

/** Maximum number of structured events retained per simulation by default (legacy log cap unchanged). */
export const SIM_TRACE_MAX_EVENTS = 1200;

/** Cap used when the user explicitly asks for a full replay log ("Load full log"). */
export const SIM_TRACE_FULL_MAX_EVENTS = 6000;

/** Clamp an optional trace cap to a safe positive integer (defaults to SIM_TRACE_MAX_EVENTS). */
export function normalizeTraceLimit(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return SIM_TRACE_MAX_EVENTS;
  return Math.max(1, Math.min(100_000, Math.floor(value)));
}

/** True when a full (non-lightweight) evaluation produced a structured trace. */
export function hasTrace(metrics: Pick<SimMetrics, 'trace'> | null | undefined): boolean {
  return !!metrics?.trace;
}

/** Convenience accessor for trace events (empty array when no trace was captured). */
export function traceEventsOf(metrics: Pick<SimMetrics, 'trace'> | null | undefined): SimTraceEvent[] {
  return metrics?.trace?.events ?? [];
}
