import { SIM_TRACE_MAX_EVENTS, type RngMode, type SimMetrics, type SimResult, type SimTrace, type SimTraceEvent } from '../../../lib/sim/types';

/* ==========================================================================
 * Battle Replay planning
 * Pure trace -> deterministic scene plan. No DOM and no timers live here so
 * replay timing, turns, HP curves, lanes and RNG selection stay unit-testable.
 * ========================================================================== */

export type ReplayRngMode = RngMode;
export type ReplaySpeed = 0.5 | 1 | 2 | 4;
export const REPLAY_SPEEDS: readonly ReplaySpeed[] = [0.5, 1, 2, 4];
export const REPLAY_SPEED_STORAGE_KEY = 'siralim-atlas.replay.speed.v1';

export function normalizeReplaySpeed(value: unknown): ReplaySpeed {
  const coerced = typeof value === 'string'
    ? (value.trim() === '' ? Number.NaN : Number(value))
    : value;
  return REPLAY_SPEEDS.includes(coerced as ReplaySpeed) ? (coerced as ReplaySpeed) : 1;
}

/** Last chosen replay speed (localStorage, guarded for SSR/tests/private mode). */
export function loadReplaySpeed(): ReplaySpeed {
  try {
    if (typeof localStorage === 'undefined') return 1;
    const raw = localStorage.getItem(REPLAY_SPEED_STORAGE_KEY);
    if (raw == null || raw.trim() === '') return 1;
    return normalizeReplaySpeed(Number(raw));
  } catch {
    return 1;
  }
}

export function saveReplaySpeed(speed: ReplaySpeed): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(REPLAY_SPEED_STORAGE_KEY, String(normalizeReplaySpeed(speed)));
  } catch {
    /* storage unavailable — speed still applies for this session */
  }
}

export type ReplayBeatTone =
  | 'damage' | 'heal' | 'barrier' | 'status' | 'crit' | 'dodge'
  | 'death' | 'revive' | 'summon' | 'turn' | 'neutral';

export interface ReplayCombatant {
  key: string;
  uid: string;
  side: 'ally' | 'enemy';
  slot: number;
  /** Original trace slot (may be null when the trace omitted it). */
  traceSlot: number | null;
  wave: number | null;
  name: string;
  klass: string;
  creatureId: string | null;
  level: number | null;
  maxHp: number;
  startHp: number;
  isBoss: boolean;
  isProxy: boolean;
  isDummy: boolean;
  /** Position within its own side, ordered by wave/slot/uid. */
  laneIndex: number;
}

export interface ReplayBeatStatusEvent {
  laneKey: string;
  statusId: string;
  action: 'apply' | 'expire' | 'tick' | 'clear';
}

export interface ReplayBeat {
  /** 0-based index in `plan.beats` (normally equals seq). */
  index: number;
  seq: number;
  turn: number;
  kind: SimTraceEvent['kind'];
  tone: ReplayBeatTone;
  event: SimTraceEvent;
  actorKey: string | null;
  actorName: string;
  actorSide: 'ally' | 'enemy' | 'system';
  targetKey: string | null;
  targetName: string | null;
  targetSide: 'ally' | 'enemy' | 'system' | null;
  targetKeys: string[];
  action: string | null;
  amount: number | null;
  statusId: string | null;
  source: string | null;
  spellName: string | null;
  isDamage: boolean;
  isHeal: boolean;
  isBarrier: boolean;
  crit: boolean;
  dodge: boolean;
  approx: boolean;
  note: string | null;
  /** Causal control modifier actually applied to this beat (Confusion / Blind), if any. */
  causalKind: 'confused' | 'blind' | null;
  /** True when this beat opens an enemy action phase within its turn (first enemy action after allies). */
  enemyTurnStart: boolean;
  /** True while the active action phase of this turn is the enemy's. */
  enemyPhase: boolean;
  wave: number | null;
  /** Base duration at 1x, already divided by replay speed and clamped. */
  durationMs: number;
  /** Post-event HP snapshot for every lane (key = combatant key). */
  hpAfter: Record<string, number>;
  /** Lane keys dead after this event. */
  deadAfter: string[];
  statusEvents: ReplayBeatStatusEvent[];
  /** Human/accessible narration for this event. */
  label: string;
}

export interface ReplayTurnGroup {
  turn: number;
  beatIndices: number[];
  firstBeatIndex: number;
  lastBeatIndex: number;
  durationMs: number;
}

export type ReplayLaneMarkerKind =
  | 'action' | 'damage' | 'heal' | 'barrier' | 'status' | 'tick' | 'expire'
  | 'death' | 'revive' | 'summon' | 'turn' | 'dodge' | 'crit' | 'proc' | 'other';

export interface ReplayLaneMarker {
  beatIndex: number;
  seq: number;
  turn: number;
  kind: ReplayLaneMarkerKind;
  tone: ReplayBeatTone;
  statusId: string | null;
  amount: number | null;
  approx: boolean;
}

export interface ReplayLaneHpPoint {
  beatIndex: number;
  seq: number;
  turn: number;
  hp: number;
  pct: number;
}

export interface ReplayLane {
  key: string;
  combatant: ReplayCombatant;
  markers: ReplayLaneMarker[];
  hpPoints: ReplayLaneHpPoint[];
  finalHp: number;
  finalPct: number;
  minHpPct: number;
  actions: number;
  damaged: number;
  healed: number;
  statusApplies: number;
  deaths: number;
  revives: number;
}

export interface ReplayStats {
  damageDealt: number;
  damageTaken: number;
  healing: number;
  barrierGranted: number;
  statusApplications: number;
  statusTicks: number;
  triggers: number;
  crits: number;
  dodges: number;
  allyDeaths: number;
  enemyDeaths: number;
  revives: number;
  summons: number;
  extraTurns: number;
  timelineMoves: number;
  approxEvents: number;
}

export interface ReplayPlan {
  rngMode: ReplayRngMode;
  speed: ReplaySpeed;
  hasTrace: boolean;
  traceEvents: number;
  approxCount: number;
  combatants: ReplayCombatant[];
  beats: ReplayBeat[];
  turns: ReplayTurnGroup[];
  lanes: ReplayLane[];
  maxTurn: number;
  /** Lane keys in first-action order for each turn (allies and enemies that acted). */
  turnOrder: Record<number, string[]>;
  stats: ReplayStats;
  truncated: boolean;
  /** Event cap recorded on the source trace (default 1200 for legacy traces). */
  traceLimit: number;
}

/* --------------------------------------------------------------------------
 * Duration model: each beat is ~350–650ms at 1x, divided by the chosen speed.
 * -------------------------------------------------------------------------- */

const BASE_DURATION_MS: Record<SimTraceEvent['kind'], number> = {
  attack: 540,
  cast: 580,
  statusApply: 440,
  statusTick: 460,
  statusExpire: 380,
  heal: 460,
  barrier: 460,
  proc: 380,
  extraTurn: 500,
  timeline: 460,
  death: 600,
  summon: 480,
  revive: 600,
  dodge: 460,
  crit: 380,
  other: 420,
};

export const MIN_REPLAY_BEAT_MS = 350;
export const MAX_REPLAY_BEAT_MS = 650;
export const MIN_REPLAY_STEP_MS = 60;

/** Clamped 1x duration for a trace event kind. */
export function baseDurationForKind(kind: SimTraceEvent['kind']): number {
  const base = BASE_DURATION_MS[kind] ?? 420;
  return Math.max(MIN_REPLAY_BEAT_MS, Math.min(MAX_REPLAY_BEAT_MS, base));
}

/** Deterministic beat duration at a given replay speed. */
export function beatDurationMs(kind: SimTraceEvent['kind'], speed: unknown = 1): number {
  const s = normalizeReplaySpeed(speed);
  return Math.max(MIN_REPLAY_STEP_MS, Math.round(baseDurationForKind(kind) / s));
}

/* --------------------------------------------------------------------------
 * Trace selection + small lookups
 * -------------------------------------------------------------------------- */

export interface ReplayTraceSelection {
  trace: SimTrace | null;
  metrics: SimMetrics | null;
}

/** Pick the trace for an RNG mode from a full SimResult. */
export function replayTraceForMode(
  result: Pick<SimResult, 'expected' | 'best' | 'worst'> | null | undefined,
  mode: ReplayRngMode,
): ReplayTraceSelection {
  if (!result) return { trace: null, metrics: null };
  const metrics = result[mode] ?? result.expected ?? null;
  return { trace: metrics?.trace ?? null, metrics };
}

/** Resolve event seq to the nearest beat index (0 when absent). */
export function findBeatIndexBySeq(plan: Pick<ReplayPlan, 'beats'>, seq: number | null | undefined): number {
  if (!plan.beats.length) return 0;
  if (seq == null || !Number.isFinite(seq)) return 0;
  let exact = -1;
  let previous = 0;
  for (let i = 0; i < plan.beats.length; i += 1) {
    const current = plan.beats[i]!.seq;
    if (current === seq) {
      exact = i;
      break;
    }
    if (current < seq) previous = i;
    else break;
  }
  if (exact >= 0) return exact;
  return previous;
}

export function firstBeatIndexOfTurn(plan: Pick<ReplayPlan, 'turns'>, turn: number): number {
  const group = plan.turns.find((t) => t.turn === turn);
  return group ? group.firstBeatIndex : 0;
}

export function turnAtBeat(plan: Pick<ReplayPlan, 'beats'>, beatIndex: number): number {
  const beat = plan.beats[Math.max(0, Math.min(plan.beats.length - 1, beatIndex))];
  return beat?.turn ?? 1;
}

/* --------------------------------------------------------------------------
 * Beat semantics
 * -------------------------------------------------------------------------- */

const ACTIVE_ORDER_KINDS = new Set<SimTraceEvent['kind']>([
  'attack', 'cast', 'other', 'summon', 'heal', 'barrier', 'statusApply',
  'extraTurn', 'timeline', 'proc',
]);

function isHealLikeAction(kind: SimTraceEvent['kind'], action: string | undefined, amount: number | undefined): boolean {
  if (kind === 'heal') return true;
  if (amount == null || amount <= 0) return false;
  if (kind !== 'statusTick' && kind !== 'other') return false;
  const text = (action ?? '').toLowerCase();
  return text.includes('heal') || text.includes('mend');
}

function beatToneOf(ev: SimTraceEvent, isHeal: boolean): ReplayBeatTone {
  const action = (ev.action ?? '').toLowerCase();
  const amount = ev.amount;
  switch (ev.kind) {
    case 'attack':
      return 'damage';
    case 'cast':
      return amount != null && amount > 0 ? 'damage' : 'turn';
    case 'statusApply':
      return 'status';
    case 'statusTick':
      return isHeal ? 'heal' : amount != null && amount > 0 ? 'damage' : 'status';
    case 'statusExpire':
      return 'neutral';
    case 'heal':
      return 'heal';
    case 'barrier':
      return 'barrier';
    case 'proc':
      return 'neutral';
    case 'extraTurn':
    case 'timeline':
      return 'turn';
    case 'death':
      return 'death';
    case 'summon':
      return 'summon';
    case 'revive':
      return 'revive';
    case 'dodge':
      return 'dodge';
    case 'crit':
      return 'crit';
    case 'other':
      if (action.includes('heal')) return 'heal';
      return 'neutral';
    default:
      return 'neutral';
  }
}

function fmtAmount(n: number): string {
  return Math.round(n).toLocaleString('en-US');
}

/** Detect a causal control annotation note emitted by the engine. */
export function causalKindForNote(note: string | null | undefined): 'confused' | 'blind' | null {
  if (!note) return null;
  if (/^Confused\b/.test(note)) return 'confused';
  if (/^Blinded\b/.test(note)) return 'blind';
  return null;
}

/** Prefer the structured control field; fall back to the note text for older traces. */
export function causalKindForEvent(ev: Pick<SimTraceEvent, 'note' | 'control'> | null | undefined): 'confused' | 'blind' | null {
  if (!ev) return null;
  if (ev.control === 'confused' || ev.control === 'blind') return ev.control;
  return causalKindForNote(ev.note);
}

const PHASE_SWITCH_KINDS = new Set<SimTraceEvent['kind']>([
  'attack', 'cast', 'other', 'summon', 'extraTurn', 'timeline',
]);

function describeBeat(ev: SimTraceEvent, actorName: string, targetName: string | null, tone: ReplayBeatTone, isHeal: boolean): string {
  const actor = actorName || 'System';
  const target = targetName ?? 'target';
  const amount = ev.amount;
  const amt = amount != null ? fmtAmount(amount) : null;
  const statusLabel = ev.statusId ? ev.statusId.replace(/[_-]+/g, ' ') : '';
  const action = (ev.action ?? '').trim();
  switch (ev.kind) {
    case 'attack':
      if (amt != null) return `${actor} attacks ${target} for ${amt}${ev.crit ? ' (critical)' : ''}`;
      return `${actor} attacks ${target}`;
    case 'cast': {
      const spell = ev.spellName || action.replace(/^casts?\s+(at\s+)?/i, '') || 'a spell';
      if (amt != null) return `${actor} casts ${spell} at ${target} for ${amt}${ev.crit ? ' (critical)' : ''}`;
      return `${actor} casts ${spell}`;
    }
    case 'statusApply':
      return `${actor} applies ${statusLabel || 'a status'} to ${target}`;
    case 'statusTick':
      if (isHeal) return `${target} ${action || 'heals'}${amt != null ? ` ${amt}` : ''}${statusLabel ? ` (${statusLabel})` : ''}`;
      if (amt != null) return `${target} takes ${amt} ${statusLabel || 'status'} damage`;
      return `${target}${action ? `: ${action}` : ` ${statusLabel || 'status'} ticks`}`;
    case 'statusExpire':
      return `${statusLabel || 'Status'} ${ev.note === 'expire' ? 'expires' : `removed${ev.note ? ` (${ev.note})` : ''}`} on ${target}`;
    case 'heal':
      return `${actor} heals ${target}${amt != null ? ` for ${amt}` : ''}`;
    case 'barrier': {
      const lower = action.toLowerCase();
      if (lower.includes('absorb')) return `${actor} absorbs ${amt ?? '0'} with Barrier on ${target}`;
      return `${actor} grants Barrier to ${target}${amt != null ? ` (${amt})` : ''}`;
    }
    case 'proc':
      return `${actor} triggers ${ev.source ?? 'a trigger'}${ev.note ? ` (${ev.note})` : ''}`;
    case 'extraTurn':
      return `${actor} gains an extra turn${amt != null ? ` (+${amt})` : ''}`;
    case 'timeline':
      return `${actor} ${action || 'moves on the timeline'}`;
    case 'death':
      return `${target} is defeated${ev.source ? ` (${ev.source})` : ''}`;
    case 'summon':
      return `${actor} summons ${ev.action ? ev.action.replace(/^summons?\s+/i, '') : 'a minion'}${amount != null && amount > 0 ? ` (+${amt})` : ''}`;
    case 'revive':
      return `${target} is resurrected${amt != null ? ` with ${amt} HP` : ''}`;
    case 'dodge':
      return `${target === 'target' ? actor : target} dodges${action ? ` (${action})` : ''}`;
    case 'crit':
      return `Critical hit on ${target}${amt != null ? ` for ${amt}` : ''}`;
    case 'other':
    default:
      if (tone === 'damage' && amt != null) return `${actor} ${action || 'deals damage'} to ${target} for ${amt}`;
      return `${actor}${action ? ` ${action}` : ''}${targetName ? ` on ${target}` : ''}${amt != null ? ` (${amt})` : ''}`;
  }
}

/* --------------------------------------------------------------------------
 * Plan builder
 * -------------------------------------------------------------------------- */

export interface BuildReplayPlanOptions {
  rngMode?: ReplayRngMode;
  speed?: number;
}

interface InternalCombatant extends ReplayCombatant {
  /** internal mutable version is cloned when exposed */
}

function clampHp(value: number, maxHp: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value);
  if (rounded < 0) return 0;
  if (maxHp > 0 && rounded > maxHp) return maxHp;
  return rounded;
}

function hpPct(hp: number, maxHp: number): number {
  if (!(maxHp > 0)) return 0;
  return Math.max(0, Math.min(100, (hp / maxHp) * 100));
}

function canonicalUid(raw: unknown, side: 'ally' | 'enemy', slot: number | null, name: string, index: number): string {
  if (typeof raw === 'string' && raw.trim()) return raw;
  if (slot != null) return `synth:${side}:s${slot}`;
  const slug = (name || 'combatant').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return `synth:${side}:n:${slug}:${index}`;
}

function buildCombatantList(trace: SimTrace): InternalCombatant[] {
  const raw = Array.isArray(trace.combatants) ? trace.combatants : [];
  const list: InternalCombatant[] = [];
  const seen = new Set<string>();
  raw.forEach((c, i) => {
    if (!c || (c.side !== 'ally' && c.side !== 'enemy')) return;
    const side = c.side;
    const slot = typeof c.slot === 'number' && Number.isFinite(c.slot) ? c.slot : null;
    const name = c.name || (side === 'ally' ? 'Ally' : 'Enemy');
    const uid = canonicalUid(c.uid, side, slot, name, i);
    if (seen.has(uid)) return;
    seen.add(uid);
    const maxHp = Math.max(0, Math.round(Number.isFinite(c.maxHp) ? c.maxHp : 0));
    const startHpRaw = Number.isFinite(c.startHp) ? c.startHp : maxHp;
    const startHp = clampHp(startHpRaw, maxHp > 0 ? maxHp : Number.MAX_SAFE_INTEGER);
    list.push({
      key: uid,
      uid,
      side,
      slot: slot ?? 0,
      traceSlot: slot,
      wave: typeof c.wave === 'number' && Number.isFinite(c.wave) ? c.wave : null,
      name,
      klass: c.klass || '',
      creatureId: typeof c.creatureId === 'string' && c.creatureId ? c.creatureId : null,
      level: typeof c.level === 'number' && Number.isFinite(c.level) ? c.level : null,
      maxHp,
      startHp,
      isBoss: c.isBoss === true,
      isProxy: c.isProxy === true,
      isDummy: c.isDummy === true,
      laneIndex: 0,
    });
  });

  // Defensive fallback: a trace without combatant metadata still gets lanes from its events.
  if (list.length === 0 && Array.isArray(trace.events)) {
    const ensure = (
      side: unknown, uid: unknown, slot: unknown, name: unknown, hp: unknown,
    ) => {
      if (side !== 'ally' && side !== 'enemy') return;
      const cleanSlot = typeof slot === 'number' && Number.isFinite(slot) ? slot : null;
      const cleanName = typeof name === 'string' && name ? name : (side === 'ally' ? 'Ally' : 'Enemy');
      const key = typeof uid === 'string' && uid ? uid : cleanSlot != null ? `synth:${side}:s${cleanSlot}` : `synth:${side}:n:${cleanName.toLowerCase()}`;
      const existing = list.find((c) => c.key === key);
      const hpVal = typeof hp === 'number' && Number.isFinite(hp) ? Math.max(0, Math.round(hp)) : 0;
      if (existing) {
        existing.maxHp = Math.max(existing.maxHp, hpVal);
        existing.startHp = Math.max(existing.startHp, hpVal);
        return;
      }
      list.push({
        key,
        uid: key,
        side,
        slot: cleanSlot ?? 0,
        traceSlot: cleanSlot,
        wave: null,
        name: cleanName,
        klass: '',
        creatureId: null,
        level: null,
        maxHp: Math.max(1, hpVal),
        startHp: Math.max(1, hpVal),
        isBoss: false,
        isProxy: false,
        isDummy: false,
        laneIndex: 0,
      });
    };
    for (const ev of trace.events) {
      if (!ev) continue;
      ensure(ev.actorSide, ev.actorUid, ev.actorSlot, ev.actor, ev.actorHp);
      ensure(ev.targetSide, ev.targetUid, ev.targetSlot, ev.target, ev.targetHp);
    }
  }

  const sideRank = (side: 'ally' | 'enemy') => (side === 'ally' ? 0 : 1);
  list.sort((a, b) => (
    sideRank(a.side) - sideRank(b.side)
    || (a.side === 'enemy' && a.wave != null && b.wave != null ? a.wave - b.wave : 0)
    || a.slot - b.slot
    || (a.wave ?? -1) - (b.wave ?? -1)
    || a.uid.localeCompare(b.uid)
  ));
  let allyIdx = 0;
  let enemyIdx = 0;
  for (const c of list) {
    if (c.side === 'ally') c.laneIndex = allyIdx++;
    else c.laneIndex = enemyIdx++;
  }
  return list;
}

function emptyStats(): ReplayStats {
  return {
    damageDealt: 0,
    damageTaken: 0,
    healing: 0,
    barrierGranted: 0,
    statusApplications: 0,
    statusTicks: 0,
    triggers: 0,
    crits: 0,
    dodges: 0,
    allyDeaths: 0,
    enemyDeaths: 0,
    revives: 0,
    summons: 0,
    extraTurns: 0,
    timelineMoves: 0,
    approxEvents: 0,
  };
}

export function buildReplayPlan(trace: SimTrace | null | undefined, opts: BuildReplayPlanOptions = {}): ReplayPlan {
  const rngMode: ReplayRngMode = opts.rngMode === 'best' || opts.rngMode === 'worst' ? opts.rngMode : 'expected';
  const speed = normalizeReplaySpeed(opts.speed ?? 1);
  const events = Array.isArray(trace?.events) ? trace!.events : [];
  const truncated = trace?.truncated === true;
  const traceLimit = typeof trace?.limit === 'number' && Number.isFinite(trace.limit) && trace.limit > 0
    ? Math.floor(trace.limit)
    : SIM_TRACE_MAX_EVENTS;

  if (!trace || events.length === 0) {
    return {
      rngMode,
      speed,
      hasTrace: !!trace,
      traceEvents: events.length,
      approxCount: 0,
      combatants: [],
      beats: [],
      turns: [],
      lanes: [],
      maxTurn: 0,
      turnOrder: {},
      stats: emptyStats(),
      truncated,
      traceLimit,
    };
  }

  const internal = buildCombatantList(trace);
  const combatants: ReplayCombatant[] = internal.map((c) => ({ ...c }));
  const byKey = new Map(combatants.map((c) => [c.key, c]));
  const byUid = byKey;
  const bySideSlot = new Map<string, ReplayCombatant[]>();
  const byName = new Map<string, ReplayCombatant[]>();
  for (const c of combatants) {
    const slotKey = `${c.side}:${c.slot}`;
    const slotList = bySideSlot.get(slotKey);
    if (slotList) slotList.push(c); else bySideSlot.set(slotKey, [c]);
    const nameKey = c.name.trim().toLowerCase();
    const nameList = byName.get(nameKey);
    if (nameList) nameList.push(c); else byName.set(nameKey, [c]);
  }

  const pickCandidate = (list: ReplayCombatant[] | undefined, name: string | null | undefined): ReplayCombatant | null => {
    if (!list || list.length === 0) return null;
    if (list.length === 1) return list[0]!;
    if (name) {
      const wanted = name.trim().toLowerCase();
      const exact = list.filter((c) => c.name.trim().toLowerCase() === wanted);
      if (exact.length === 1) return exact[0]!;
      if (exact.length > 1) return exact[0]!;
    }
    return list[0]!;
  };

  const resolveActor = (ev: SimTraceEvent): ReplayCombatant | null => {
    if (ev.actorUid) {
      const hit = byUid.get(ev.actorUid);
      if (hit) return hit;
    }
    if ((ev.actorSide === 'ally' || ev.actorSide === 'enemy') && typeof ev.actorSlot === 'number') {
      const hit = pickCandidate(bySideSlot.get(`${ev.actorSide}:${ev.actorSlot}`), ev.actor);
      if (hit) return hit;
    }
    if (ev.actorSide === 'ally' || ev.actorSide === 'enemy') {
      const hits = byName.get((ev.actor ?? '').trim().toLowerCase());
      if (hits && hits.length === 1) return hits[0]!;
    }
    return null;
  };

  const resolveTarget = (ev: SimTraceEvent): ReplayCombatant | null => {
    if (ev.targetUid) {
      const hit = byUid.get(ev.targetUid);
      if (hit) return hit;
    }
    if ((ev.targetSide === 'ally' || ev.targetSide === 'enemy') && typeof ev.targetSlot === 'number') {
      const hit = pickCandidate(bySideSlot.get(`${ev.targetSide}:${ev.targetSlot}`), ev.target);
      if (hit) return hit;
    }
    if (ev.targetSide === 'ally' || ev.targetSide === 'enemy') {
      const hits = byName.get((ev.target ?? '').trim().toLowerCase());
      if (hits && hits.length === 1) return hits[0]!;
    }
    if (ev.target && !ev.targetUid && ev.targetSide == null) {
      const hits = byName.get(ev.target.trim().toLowerCase());
      if (hits && hits.length === 1) return hits[0]!;
    }
    return null;
  };

  const hp = new Map<string, number>();
  for (const c of combatants) hp.set(c.key, c.startHp);

  const lanesByKey = new Map<string, ReplayLane>();
  for (const c of combatants) {
    lanesByKey.set(c.key, {
      key: c.key,
      combatant: c,
      markers: [],
      hpPoints: [{
        beatIndex: -1,
        seq: -1,
        turn: 0,
        hp: c.startHp,
        pct: hpPct(c.startHp, c.maxHp),
      }],
      finalHp: c.startHp,
      finalPct: hpPct(c.startHp, c.maxHp),
      minHpPct: hpPct(c.startHp, c.maxHp),
      actions: 0,
      damaged: 0,
      healed: 0,
      statusApplies: 0,
      deaths: 0,
      revives: 0,
    });
  }
  const markerFor = (key: string, beatIndex: number, ev: SimTraceEvent, kind: ReplayLaneMarkerKind, tone: ReplayBeatTone): void => {
    const lane = lanesByKey.get(key);
    if (!lane) return;
    lane.markers.push({
      beatIndex,
      seq: ev.seq,
      turn: ev.turn,
      kind,
      tone,
      statusId: ev.statusId ?? null,
      amount: ev.amount ?? null,
      approx: ev.approx === true,
    });
  };

  const dead = new Set<string>();
  const beats: ReplayBeat[] = [];
  const stats = emptyStats();
  const turnOrder: Record<number, string[]> = {};
  let approxis = 0;
  let critFlagged = 0;
  let critEvents = 0;
  let phaseTurn = -1;
  let lastPhaseActorSide: 'ally' | 'enemy' | null = null;

  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i]!;
    const actor = resolveActor(ev);
    const target = resolveTarget(ev);
    const actorKey = actor?.key ?? null;
    const targetKey = target?.key ?? null;
    const actorName = actor?.name ?? ev.actor ?? 'System';
    const targetName = target?.name ?? ev.target ?? null;
    const amount = typeof ev.amount === 'number' && Number.isFinite(ev.amount) ? Math.round(ev.amount) : null;
    const isHeal = isHealLikeAction(ev.kind, ev.action, amount ?? undefined);
    const otherDamage = ev.kind === 'other' && !isHeal && amount != null && amount > 0 && targetKey != null;
    const isDamage = otherDamage || (
      (ev.kind === 'attack' || ev.kind === 'cast' || ev.kind === 'statusTick')
      && !isHeal && amount != null && amount > 0
    );
    const isBarrier = ev.kind === 'barrier';
    const tone: ReplayBeatTone = ev.kind === 'other'
      ? (otherDamage ? 'damage' : isHeal ? 'heal' : 'neutral')
      : beatToneOf(ev, isHeal);
    const crit = ev.crit === true || ev.kind === 'crit';
    const dodge = ev.dodge === true || ev.kind === 'dodge';
    const approx = ev.approx === true;
    if (approx) approxis += 1;

    // HP transitions.
    const changedLanes = new Set<string>();
    if (actorKey && ev.actorHp != null && Number.isFinite(ev.actorHp)) {
      const next = clampHp(ev.actorHp, actor?.maxHp ?? 0);
      if (hp.get(actorKey) !== next) {
        hp.set(actorKey, next);
        changedLanes.add(actorKey);
      }
    }
    if (targetKey && ev.targetHp != null && Number.isFinite(ev.targetHp)) {
      const next = clampHp(ev.targetHp, target?.maxHp ?? 0);
      if (hp.get(targetKey) !== next) {
        hp.set(targetKey, next);
        changedLanes.add(targetKey);
      }
    }
    if (ev.kind === 'death' && targetKey) {
      if (hp.get(targetKey) !== 0) {
        hp.set(targetKey, 0);
        changedLanes.add(targetKey);
      }
      dead.add(targetKey);
    } else if (ev.kind === 'revive' && targetKey) {
      const maxHp = target?.maxHp ?? 0;
      const restored = amount != null && amount > 0
        ? clampHp(amount, maxHp)
        : ev.targetHp != null && Number.isFinite(ev.targetHp)
          ? clampHp(ev.targetHp, maxHp)
          : Math.max(1, Math.min(maxHp || 1, hp.get(targetKey) ?? 1));
      if (hp.get(targetKey) !== restored) {
        hp.set(targetKey, restored);
        changedLanes.add(targetKey);
      }
      dead.delete(targetKey);
    }

    // Status transitions.
    const statusEvents: ReplayBeatStatusEvent[] = [];
    if (targetKey && ev.kind === 'statusApply' && ev.statusId) {
      statusEvents.push({ laneKey: targetKey, statusId: ev.statusId, action: 'apply' });
    } else if (targetKey && ev.kind === 'statusExpire' && ev.statusId) {
      statusEvents.push({ laneKey: targetKey, statusId: ev.statusId, action: 'expire' });
    } else if (targetKey && ev.kind === 'statusTick' && ev.statusId) {
      statusEvents.push({ laneKey: targetKey, statusId: ev.statusId, action: 'tick' });
    }
    if (targetKey && (ev.kind === 'death' || ev.kind === 'revive')) {
      statusEvents.push({ laneKey: targetKey, statusId: '*', action: 'clear' });
    }

    // Lane markers + aggregates.
    const pushHpPoint = (key: string) => {
      const c = byKey.get(key);
      const lane = lanesByKey.get(key);
      if (!c || !lane) return;
      const cur = hp.get(key) ?? 0;
      lane.hpPoints.push({
        beatIndex: i,
        seq: ev.seq,
        turn: ev.turn,
        hp: cur,
        pct: hpPct(cur, c.maxHp),
      });
    };
    for (const key of changedLanes) pushHpPoint(key);

    const mark = (key: string | null, kind: ReplayLaneMarkerKind, markerTone: ReplayBeatTone = tone) => {
      if (!key) return;
      markerFor(key, i, ev, kind, markerTone);
    };

    switch (ev.kind) {
      case 'attack':
        mark(actorKey, 'action');
        if (lanesByKey.has(actorKey ?? '')) lanesByKey.get(actorKey!)!.actions += 1;
        if (targetKey && amount != null) mark(targetKey, 'damage', 'damage');
        break;
      case 'cast':
        mark(actorKey, 'action');
        if (lanesByKey.has(actorKey ?? '')) lanesByKey.get(actorKey!)!.actions += 1;
        if (targetKey && amount != null) mark(targetKey, 'damage', 'damage');
        break;
      case 'statusApply':
        mark(targetKey, 'status');
        if (targetKey && lanesByKey.has(targetKey)) lanesByKey.get(targetKey)!.statusApplies += 1;
        break;
      case 'statusTick':
        mark(targetKey, 'tick', tone);
        break;
      case 'statusExpire':
        mark(targetKey, 'expire', 'neutral');
        break;
      case 'heal':
        mark(targetKey, 'heal', 'heal');
        break;
      case 'barrier':
        mark(targetKey, 'barrier', 'barrier');
        break;
      case 'proc':
        mark(actorKey, 'proc', 'neutral');
        break;
      case 'extraTurn':
      case 'timeline':
        mark(actorKey, 'turn', 'turn');
        break;
      case 'death':
        mark(targetKey, 'death', 'death');
        break;
      case 'revive':
        mark(targetKey, 'revive', 'revive');
        break;
      case 'summon':
        mark(actorKey, 'summon', 'summon');
        break;
      case 'dodge':
        mark(targetKey ?? actorKey, 'dodge', 'dodge');
        break;
      case 'crit':
        mark(targetKey, 'crit', 'crit');
        break;
      case 'other':
      default:
        mark(targetKey ?? actorKey, 'other', tone);
        if (targetKey == null && actorKey && lanesByKey.has(actorKey)) lanesByKey.get(actorKey)!.actions += 1;
        break;
    }

    // Stats.
    if (isDamage && amount != null) {
      if (ev.targetSide === 'ally' || (target?.side === 'ally' && ev.targetSide !== 'enemy')) stats.damageTaken += amount;
      else if (ev.targetSide === 'enemy' || target?.side === 'enemy') stats.damageDealt += amount;
      else if (actor?.side === 'ally') stats.damageDealt += amount;
      else if (actor?.side === 'enemy') stats.damageTaken += amount;
      if (targetKey && lanesByKey.has(targetKey)) lanesByKey.get(targetKey)!.damaged += amount;
    }
    if (ev.kind === 'heal' || (ev.kind === 'statusTick' && isHeal)) {
      if (amount != null) {
        stats.healing += amount;
        if (targetKey && lanesByKey.has(targetKey)) lanesByKey.get(targetKey)!.healed += amount;
      }
    }
    if (isBarrier && amount != null) {
      const lower = (ev.action ?? '').toLowerCase();
      if (lower.includes('grant')) stats.barrierGranted += amount;
    }
    if (ev.kind === 'statusApply') stats.statusApplications += 1;
    if (ev.kind === 'statusTick') stats.statusTicks += 1;
    if (ev.kind === 'proc') stats.triggers += 1;
    if (ev.kind === 'crit') critEvents += 1;
    else if (crit) critFlagged += 1;
    if (dodge) stats.dodges += 1;
    if (ev.kind === 'death') {
      if (target?.side === 'ally') stats.allyDeaths += 1;
      else if (target?.side === 'enemy') stats.enemyDeaths += 1;
      if (targetKey && lanesByKey.has(targetKey)) lanesByKey.get(targetKey)!.deaths += 1;
    }
    if (ev.kind === 'revive') {
      stats.revives += 1;
      if (targetKey && lanesByKey.has(targetKey)) lanesByKey.get(targetKey)!.revives += 1;
    }
    if (ev.kind === 'summon') stats.summons += 1;
    if (ev.kind === 'extraTurn') stats.extraTurns += 1;
    if (ev.kind === 'timeline') stats.timelineMoves += 1;

    // Turn order (first action per lane inside each turn).
    if (actorKey && ACTIVE_ORDER_KINDS.has(ev.kind)) {
      const order = turnOrder[ev.turn] ?? (turnOrder[ev.turn] = []);
      if (!order.includes(actorKey)) order.push(actorKey);
    }

    const hpAfter: Record<string, number> = {};
    for (const c of combatants) hpAfter[c.key] = hp.get(c.key) ?? 0;
    const deadAfter = combatants.filter((c) => dead.has(c.key)).map((c) => c.key);
    const wave = (target?.side === 'enemy' ? target.wave : null)
      ?? (actor?.side === 'enemy' ? actor.wave : null)
      ?? null;

    const targetSide: ReplayBeat['targetSide'] = target?.side ?? ev.targetSide ?? null;
    const beatTurn = Number.isFinite(ev.turn) && ev.turn > 0 ? Math.floor(ev.turn) : 1;
    if (beatTurn !== phaseTurn) {
      phaseTurn = beatTurn;
      lastPhaseActorSide = null;
    }
    let enemyTurnStart = false;
    if (PHASE_SWITCH_KINDS.has(ev.kind) && (actor?.side === 'ally' || actor?.side === 'enemy')) {
      if (actor.side === 'enemy' && lastPhaseActorSide !== 'enemy') enemyTurnStart = true;
      lastPhaseActorSide = actor.side;
    } else if (!actor && ev.actorSide === 'enemy' && PHASE_SWITCH_KINDS.has(ev.kind)) {
      if (lastPhaseActorSide !== 'enemy') enemyTurnStart = true;
      lastPhaseActorSide = 'enemy';
    }
    const enemyPhase = enemyTurnStart || lastPhaseActorSide === 'enemy';
    const causalKind = causalKindForEvent(ev);
    const baseLabel = describeBeat(ev, actorName, targetName, tone, isHeal);
    const label = causalKind && ev.note ? `${baseLabel} — ${ev.note}` : baseLabel;
    const beat: ReplayBeat = {
      index: i,
      seq: ev.seq,
      turn: beatTurn,
      kind: ev.kind,
      tone,
      event: ev,
      actorKey,
      actorName,
      actorSide: actor?.side ?? ev.actorSide ?? 'system',
      targetKey,
      targetName,
      targetSide,
      targetKeys: targetKey ? [targetKey] : [],
      action: ev.action ?? null,
      amount,
      statusId: ev.statusId ?? null,
      source: ev.source ?? null,
      spellName: ev.spellName ?? null,
      isDamage,
      isHeal,
      isBarrier,
      crit,
      dodge,
      approx,
      note: ev.note ?? null,
      causalKind,
      enemyTurnStart,
      enemyPhase,
      wave,
      durationMs: beatDurationMs(ev.kind, speed),
      hpAfter,
      deadAfter,
      statusEvents,
      label,
    };
    beats.push(beat);
  }

  // Turns (contiguous groups keyed by event turn; events are append ordered).
  const turns: ReplayTurnGroup[] = [];
  for (let i = 0; i < beats.length; i += 1) {
    const beat = beats[i]!;
    const last = turns[turns.length - 1];
    if (last && last.turn === beat.turn) {
      last.beatIndices.push(i);
      last.lastBeatIndex = i;
      last.durationMs += beat.durationMs;
    } else {
      turns.push({
        turn: beat.turn,
        beatIndices: [i],
        firstBeatIndex: i,
        lastBeatIndex: i,
        durationMs: beat.durationMs,
      });
    }
  }

  // Final lane state.
  stats.crits = critEvents > 0 ? critEvents : critFlagged;
  const lanes: ReplayLane[] = combatants.map((c) => {
    const lane = lanesByKey.get(c.key)!;
    lane.finalHp = hp.get(c.key) ?? 0;
    lane.finalPct = hpPct(lane.finalHp, c.maxHp);
    lane.minHpPct = lane.hpPoints.reduce((min, p) => Math.min(min, p.pct), 100);
    return lane;
  });

  return {
    rngMode,
    speed,
    hasTrace: true,
    traceEvents: events.length,
    approxCount: approxis,
    combatants,
    beats,
    turns,
    lanes,
    maxTurn: beats.reduce((m, b) => Math.max(m, b.turn), 0),
    turnOrder,
    stats,
    truncated,
    traceLimit,
  };
}

/* --------------------------------------------------------------------------
 * Derived helpers for stage/UI
 * -------------------------------------------------------------------------- */

/** Return the active status ids per lane after applying beats 0..beatIndex. */
export function statusesAtBeat(plan: Pick<ReplayPlan, 'beats'>, beatIndex: number): Record<string, string[]> {
  const active: Record<string, string[]> = {};
  const end = Math.min(beatIndex, plan.beats.length - 1);
  for (let i = 0; i <= end; i += 1) {
    const beat = plan.beats[i];
    if (!beat) continue;
    for (const se of beat.statusEvents) {
      if (se.action === 'clear') {
        delete active[se.laneKey];
        continue;
      }
      if (se.action === 'apply') {
        const list = active[se.laneKey] ?? (active[se.laneKey] = []);
        if (!list.includes(se.statusId)) list.push(se.statusId);
      } else if (se.action === 'expire') {
        const list = active[se.laneKey];
        if (list) {
          const next = list.filter((id) => id !== se.statusId);
          if (next.length) active[se.laneKey] = next;
          else delete active[se.laneKey];
        }
      }
    }
  }
  return active;
}

export interface ActiveReplayStatus {
  laneKey: string;
  statusId: string;
  count: number;
}

/** Group status apply/expire events for a lane at a beat (for compact badges). */
export function laneStatusesAtBeat(plan: Pick<ReplayPlan, 'beats'>, beatIndex: number): Record<string, string[]> {
  return statusesAtBeat(plan, beatIndex);
}

/** True when a beat should emit a subtle ember accent (big hit / crit). */
export function isBigReplayHit(plan: Pick<ReplayPlan, 'combatants'>, beat: ReplayBeat | null | undefined): boolean {
  if (!beat) return false;
  if (beat.kind === 'crit') return true;
  if (!beat.isDamage || beat.amount == null) return false;
  if (beat.crit) return true;
  const hpPool = plan.combatants
    .filter((c) => c.side === 'enemy')
    .map((c) => c.maxHp)
    .filter((n) => n > 0);
  if (hpPool.length === 0) return beat.amount >= 1000;
  const avg = hpPool.reduce((a, b) => a + b, 0) / hpPool.length;
  return beat.amount >= Math.max(50, avg * 0.12);
}

/** Friendly RNG label for badges/narration (simulated output only). */
export function replayModeLabel(mode: ReplayRngMode): string {
  switch (mode) {
    case 'best': return 'Best case';
    case 'worst': return 'Worst case';
    default: return 'Expected';
  }
}

export function replayModeDescription(mode: ReplayRngMode): string {
  switch (mode) {
    case 'best': return 'Best-case simulated run — random procs forced on.';
    case 'worst': return 'Worst-case simulated run — random procs forced off.';
    default: return 'Expected simulated run — random effects weighted by chance.';
  }
}
