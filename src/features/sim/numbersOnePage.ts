import { readSearchParam, type NumbersTab } from './replay/urlState';
import { turnAtBeat, type ReplayBeat, type ReplayPlan } from './replay/plan';

/* ==========================================================================
 * One-page Numbers dashboard helpers (pure, SSR/Vitest-friendly).
 *
 * Numbers is one continuous scrolling page with NO section navigation: legacy
 * `?tab=` values and `#numbers-…` anchors only scroll to the matching in-page
 * section once on load. The replay helpers below power the event-kind filters,
 * key-event highlight/seek and jump-to-event controls.
 * ========================================================================== */

export type NumbersSection =
  | 'overview'
  | 'timeline'
  | 'breakdown'
  | 'advisor'
  | 'coverage'
  | 'log'
  | 'optimize'
  | 'upgrade';

export const NUMBERS_SECTIONS: readonly NumbersSection[] = [
  'overview', 'timeline', 'breakdown', 'advisor', 'coverage', 'log', 'optimize', 'upgrade',
];

export interface NumbersSectionTarget {
  id: NumbersSection;
  label: string;
  anchor: string;
  /** Legacy/compatible URL `tab=` value for this section. */
  tab: NumbersTab;
}

/** Section order matches the DOM order of the one-page Numbers sections (anchors kept for legacy links). */
export const NUMBERS_SECTION_TARGETS: readonly NumbersSectionTarget[] = [
  { id: 'overview', label: 'Overview', anchor: 'numbers-overview', tab: 'breakdown' },
  { id: 'timeline', label: 'Timeline', anchor: 'numbers-panel-replay', tab: 'replay' },
  { id: 'breakdown', label: 'Breakdown', anchor: 'numbers-panel-breakdown', tab: 'breakdown' },
  { id: 'advisor', label: 'Advisor', anchor: 'numbers-panel-advisor', tab: 'advisor' },
  { id: 'coverage', label: 'Coverage', anchor: 'numbers-panel-coverage', tab: 'coverage' },
  { id: 'log', label: 'Log', anchor: 'numbers-panel-log', tab: 'log' },
  { id: 'optimize', label: 'Optimize', anchor: 'numbers-panel-optimize', tab: 'optimize' },
  { id: 'upgrade', label: 'Upgrade', anchor: 'numbers-panel-upgrade', tab: 'upgrade' },
];

const SECTION_TAB: Readonly<Record<NumbersSection, NumbersTab>> = {
  overview: 'breakdown',
  timeline: 'replay',
  breakdown: 'breakdown',
  advisor: 'advisor',
  coverage: 'coverage',
  log: 'log',
  optimize: 'optimize',
  upgrade: 'upgrade',
};

export function numbersSectionAnchor(section: NumbersSection): string {
  return NUMBERS_SECTION_TARGETS.find((s) => s.id === section)?.anchor ?? 'numbers-overview';
}

/** Legacy `?tab=` value → one-page section. */
export function numbersSectionForTab(tab: NumbersTab): NumbersSection {
  if (tab === 'replay') return 'timeline';
  return tab;
}

/** One-page section → URL `tab=` value (Overview and Breakdown share the default, omitted). */
export function numbersTabForSection(section: NumbersSection): NumbersTab {
  return SECTION_TAB[section];
}

/** Resolve a `#numbers-…` anchor (legacy jump link / hash) back to a section. */
export function numbersSectionFromAnchor(anchor: string | null | undefined): NumbersSection | null {
  const raw = (anchor ?? '').trim();
  if (!raw) return null;
  const hashIdx = raw.indexOf('#');
  const clean = (hashIdx >= 0 ? raw.slice(hashIdx + 1) : raw).replace(/^#/, '').trim();
  if (!clean) return null;
  if (clean === 'numbers-timeline') return 'timeline';
  return NUMBERS_SECTION_TARGETS.find((s) => s.anchor === clean)?.id ?? null;
}

export interface NumbersSectionRequest {
  section: NumbersSection;
  /** True when the URL explicitly asked for a section (legacy `?tab=` or anchor hash). */
  explicit: boolean;
}

/**
 * Read the requested landing section from a Numbers URL. No `?tab=` means the
 * natural page top (Overview); an explicit `?tab=breakdown` still scrolls to
 * the Breakdown section once on load. Unknown values fall back to Overview
 * without forcing a scroll.
 */
export function readNumbersSectionRequest(search: string, hash?: string | null): NumbersSectionRequest {
  const rawTab = readSearchParam(search, 'tab');
  if (rawTab) {
    const value = rawTab.toLowerCase();
    if (value === 'overview' || value === 'timeline') return { section: value, explicit: true };
    if (value === 'advice') return { section: 'advisor', explicit: true };
    if (value === 'breakdown' || value === 'advisor' || value === 'coverage' || value === 'log' || value === 'optimize' || value === 'upgrade') {
      return { section: numbersSectionForTab(value as NumbersTab), explicit: true };
    }
    if (value === 'replay') return { section: 'timeline', explicit: true };
  }
  const fromHash = numbersSectionFromAnchor(hash);
  if (fromHash) return { section: fromHash, explicit: true };
  return { section: 'overview', explicit: false };
}

/** Scroll offset (document Y) for landing a section just below the workspace nav. */
export function numbersSectionScrollTarget(
  elementDocumentTop: number,
  workspaceTop: number,
  gap = 10,
): number {
  return Math.max(0, elementDocumentTop - Math.max(0, workspaceTop) - Math.max(0, gap));
}

/* --------------------------------------------------------------------------
 * Progressive disclosure + log/replay emphasis
 * -------------------------------------------------------------------------- */

export const LOG_PREVIEW_LIMIT = 12;
export const EVENTS_PREVIEW_LIMIT = 10;
export const ENEMIES_PREVIEW_LIMIT = 12;
export const SOURCES_PREVIEW_LIMIT = 10;

export interface ListPreview<T> {
  items: T[];
  total: number;
  hidden: number;
  canExpand: boolean;
}

export function previewList<T>(items: readonly T[], limit: number, expanded: boolean): ListPreview<T> {
  const total = items.length;
  const safeLimit = Math.max(0, Math.floor(limit));
  if (expanded || total <= safeLimit) {
    return { items: items.slice(), total, hidden: 0, canExpand: total > safeLimit };
  }
  const visible = items.slice(0, safeLimit);
  return { items: visible, total, hidden: total - visible.length, canExpand: true };
}

/** Turn number from a simulated log line (`T12 …`), or null when it has no turn prefix. */
export function logLineTurn(line: string): number | null {
  const m = /^T(\d+)\b/.exec((line ?? '').trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

/** True when a log line belongs to the replay's active turn (log emphasis follows playback). */
export function isLogLineActiveTurn(line: string, activeTurn: number | null | undefined): boolean {
  if (activeTurn == null || !Number.isFinite(activeTurn)) return false;
  const turn = logLineTurn(line);
  return turn != null && turn === activeTurn;
}

/* --------------------------------------------------------------------------
 * Smart event importance + replay filtering, key events and jump-to-event
 * -------------------------------------------------------------------------- */

export type BeatImportance = 'outcome' | 'detail' | 'noise';
export type ReplayImportancePreset = 'important' | 'all';

export const REPLAY_IMPORTANCE_PRESETS: readonly { id: ReplayImportancePreset; label: string }[] = [
  { id: 'important', label: 'Important' },
  { id: 'all', label: 'All events' },
];

export interface ReplayEventFilters {
  /** `important` hides routine noise; `all` shows every beat. */
  preset: ReplayImportancePreset;
  /** Include approximate-modeling events (`beat.approx`). */
  approx: boolean;
  /** Include enemy-phase actions (`beat.enemyPhase`). */
  enemy: boolean;
}

export const DEFAULT_REPLAY_FILTERS: ReplayEventFilters = {
  preset: 'important',
  approx: true,
  enemy: true,
};

export type BeatImportanceInput = Pick<ReplayBeat, 'kind'> & Partial<Pick<ReplayBeat,
  | 'amount' | 'isDamage' | 'isHeal' | 'isBarrier' | 'crit' | 'dodge' | 'causalKind'
  | 'statusId' | 'targetKey' | 'deadAfter' | 'hpAfter' | 'event'
>>;

export interface BeatImportanceContext {
  /** Target max HP when known (status ticks ≥3% max HP count as outcome). */
  targetMaxHp?: number | null;
  /** True when this status application refreshes a status already active on the target. */
  refresh?: boolean;
  /** Override lethal detection (defaults to deadAfter / target HP 0). */
  lethal?: boolean;
  /** Override control-modified detection (defaults to causalKind / event.control). */
  control?: boolean;
}

function beatAmount(beat: BeatImportanceInput): number | null {
  return typeof beat.amount === 'number' && Number.isFinite(beat.amount) ? beat.amount : null;
}

function beatIsLethal(beat: BeatImportanceInput): boolean {
  if (!beat.targetKey) return false;
  if (beat.deadAfter?.includes(beat.targetKey)) return true;
  const hp = beat.hpAfter?.[beat.targetKey];
  return typeof hp === 'number' && Number.isFinite(hp) && hp <= 0;
}

function beatIsControl(beat: BeatImportanceInput): boolean {
  if (beat.causalKind != null) return true;
  const ev = beat.event as { control?: unknown } | undefined;
  return typeof ev?.control === 'string' && ev.control.trim().length > 0;
}

/**
 * Pure importance rule: `outcome` changes the fight (actions, casts, significant
 * heals/barriers, deaths/revives/summons/extra turns/timeline, lethal or ≥3% max-HP
 * ticks, control-modified beats), `detail` is useful context (normal statuses, small
 * ticks, zero-amount casts), `noise` is routine bookkeeping (procs, refreshes,
 * expiries, zero ticks, companion crit/dodge, neutral other).
 */
export function beatImportance(beat: BeatImportanceInput, ctx: BeatImportanceContext = {}): BeatImportance {
  const amount = beatAmount(beat);
  if (ctx.control ?? beatIsControl(beat)) return 'outcome';
  switch (beat.kind) {
    case 'attack':
    case 'cast':
      if (beat.dodge === true) return 'detail';
      return beat.crit === true || (amount != null && amount > 0) ? 'outcome' : 'detail';
    case 'heal':
    case 'barrier':
      return amount != null && amount > 0 ? 'outcome' : 'detail';
    case 'death':
    case 'revive':
    case 'summon':
    case 'extraTurn':
    case 'timeline':
      return 'outcome';
    case 'statusTick': {
      if (amount == null || amount <= 0) return 'noise';
      if (ctx.lethal ?? beatIsLethal(beat)) return 'outcome';
      const maxHp = ctx.targetMaxHp;
      if (typeof maxHp === 'number' && maxHp > 0 && amount >= maxHp * 0.03) return 'outcome';
      return 'detail';
    }
    case 'statusApply':
      return ctx.refresh === true ? 'noise' : 'detail';
    case 'statusExpire':
    case 'proc':
    case 'crit':
    case 'dodge':
      return 'noise';
    case 'other': {
      const impactful = (beat.isDamage === true || beat.isHeal === true) && amount != null && amount > 0;
      return impactful ? 'outcome' : 'noise';
    }
    default:
      return 'noise';
  }
}

export type ReplayMaxHpMap = Readonly<Record<string, number>> | ReadonlyMap<string, number>;

function maxHpFor(map: ReplayMaxHpMap | null | undefined, key: string | null): number | null {
  if (!map || !key) return null;
  if (typeof (map as ReadonlyMap<string, number>).get === 'function') {
    const v = (map as ReadonlyMap<string, number>).get(key);
    return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
  }
  const v = (map as Readonly<Record<string, number>>)[key];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

/**
 * Classify a whole beat list with state tracking: the first status apply on a target
 * is detail, refreshes are noise; lethal / ≥3% max-HP ticks are outcome.
 */
export function computeReplayImportance(
  beats: readonly ReplayBeat[],
  maxHpByKey?: ReplayMaxHpMap | null,
): BeatImportance[] {
  const activeStatuses = new Map<string, Set<string>>();
  const out: BeatImportance[] = [];
  for (const beat of beats) {
    const targetKey = beat.targetKey;
    let refresh = false;
    if (beat.kind === 'statusApply' && beat.statusId && targetKey) {
      let set = activeStatuses.get(targetKey);
      if (!set) { set = new Set(); activeStatuses.set(targetKey, set); }
      refresh = set.has(beat.statusId);
      set.add(beat.statusId);
    } else if (beat.kind === 'statusExpire' && beat.statusId && targetKey) {
      activeStatuses.get(targetKey)?.delete(beat.statusId);
    } else if ((beat.kind === 'death' || beat.kind === 'revive') && targetKey) {
      activeStatuses.delete(targetKey);
    }
    const targetMaxHp = maxHpFor(maxHpByKey, targetKey);
    out.push(beatImportance(beat, {
      ...(targetMaxHp != null ? { targetMaxHp } : {}),
      ...(refresh ? { refresh: true } : {}),
    }));
  }
  return out;
}

export const KEY_REPLAY_KINDS: readonly string[] = [
  'attack', 'cast', 'death', 'revive', 'summon', 'heal', 'barrier', 'extraTurn', 'timeline', 'crit', 'dodge',
];

/** Key events: actions/casts, deaths, revives, summons, heals/barriers, extra turns, timeline moves, crits and dodges. */
export function isKeyReplayBeat(beat: Pick<ReplayBeat, 'kind' | 'crit' | 'dodge'>): boolean {
  return KEY_REPLAY_KINDS.includes(beat.kind) || beat.crit === true || beat.dodge === true;
}

export function beatPassesReplayFilters(
  beat: Pick<ReplayBeat, 'kind' | 'approx' | 'enemyPhase'> & Partial<Pick<ReplayBeat,
    'amount' | 'isDamage' | 'isHeal' | 'isBarrier' | 'crit' | 'dodge' | 'causalKind' | 'statusId'
    | 'targetKey' | 'deadAfter' | 'hpAfter' | 'event'
  >>,
  filters: ReplayEventFilters,
  importance?: BeatImportance,
): boolean {
  const level = importance ?? beatImportance(beat);
  if (filters.preset === 'important' && level === 'noise') return false;
  if (!filters.approx && beat.approx) return false;
  if (!filters.enemy && beat.enemyPhase) return false;
  return true;
}

export interface FilteredReplayBeat {
  /** Original index in `plan.beats` (clicking seeks this beat). */
  index: number;
  beat: ReplayBeat;
  key: boolean;
  importance: BeatImportance;
}

/** Visible replay beats with their original plan indices (preserves seek targets under filters). */
export function filterReplayBeats(
  beats: readonly ReplayBeat[],
  filters: ReplayEventFilters,
  importance?: readonly BeatImportance[],
): FilteredReplayBeat[] {
  const levels = importance ?? computeReplayImportance(beats);
  const out: FilteredReplayBeat[] = [];
  for (let i = 0; i < beats.length; i += 1) {
    const beat = beats[i]!;
    const level = levels[i] ?? beatImportance(beat);
    if (!beatPassesReplayFilters(beat, filters, level)) continue;
    out.push({ index: i, beat, key: isKeyReplayBeat(beat), importance: level });
  }
  return out;
}

export function countHiddenReplayBeats(total: number, visibleCount: number): number {
  return Math.max(0, total - Math.max(0, visibleCount));
}

/** Count noise-level beats still passing approx/enemy filters (the "routine hidden" count). */
export function countHiddenRoutineBeats(
  beats: readonly ReplayBeat[],
  importance: readonly BeatImportance[],
  filters: ReplayEventFilters,
): number {
  if (filters.preset !== 'important') return 0;
  let hidden = 0;
  for (let i = 0; i < beats.length; i += 1) {
    const beat = beats[i]!;
    if ((importance[i] ?? beatImportance(beat)) !== 'noise') continue;
    if (!filters.approx && beat.approx) continue;
    if (!filters.enemy && beat.enemyPhase) continue;
    hidden += 1;
  }
  return hidden;
}

/** Next/previous key event index from a beat index (exclusive of `fromIndex`, clamped, no wrap). */
export function nextKeyReplayBeatIndex(
  beats: readonly Pick<ReplayBeat, 'kind' | 'crit' | 'dodge'>[],
  fromIndex: number,
  delta: -1 | 1,
): number | null {
  if (beats.length === 0) return null;
  let i = Math.max(0, Math.min(beats.length - 1, Math.trunc(fromIndex)));
  while (true) {
    i += delta;
    if (i < 0 || i >= beats.length) return null;
    if (isKeyReplayBeat(beats[i]!)) return i;
  }
}

/** Parse a 1-based "Event #" jump input into a 0-based beat index (null when out of range/invalid). */
export function parseReplayJumpEvent(raw: string, total: number): number | null {
  const text = (raw ?? '').trim();
  if (!text || total <= 0) return null;
  if (!/^\d+$/.test(text)) return null;
  const n = Number(text);
  if (!Number.isFinite(n) || n < 1 || n > total) return null;
  return n - 1;
}

/* --------------------------------------------------------------------------
 * Visible-set playback navigation (keeps playback inside the filtered events)
 * -------------------------------------------------------------------------- */

/** Next/previous visible (filtered) beat index from a beat index (exclusive, clamped, no wrap). */
export function nextVisibleReplayIndex(
  visibleIndices: readonly number[],
  fromIndex: number,
  delta: -1 | 1,
): number | null {
  if (visibleIndices.length === 0) return null;
  if (delta > 0) {
    for (const idx of visibleIndices) if (idx > fromIndex) return idx;
    return null;
  }
  for (let i = visibleIndices.length - 1; i >= 0; i -= 1) {
    const idx = visibleIndices[i]!;
    if (idx < fromIndex) return idx;
  }
  return null;
}

/** First visible index at/after `index` (falls back to the last visible index when none follow). */
export function nearestVisibleReplayIndex(visibleIndices: readonly number[], index: number): number | null {
  if (visibleIndices.length === 0) return null;
  for (const idx of visibleIndices) {
    if (idx >= index) return idx;
  }
  return visibleIndices[visibleIndices.length - 1]!;
}

/** First visible index in a turn (turn chip seek / ↑↓ turn stepping). */
export function visibleTurnStartIndex(
  filtered: readonly { index: number; beat: Pick<ReplayBeat, 'turn'> }[],
  turn: number,
): number | null {
  for (const entry of filtered) if (entry.beat.turn === turn) return entry.index;
  return null;
}

/** Next/previous visible turn start (mirrors replayStepTurnIndex over the visible beats). */
export function replayStepVisibleTurnIndex(
  filtered: readonly { index: number; beat: Pick<ReplayBeat, 'turn'> }[],
  currentIndex: number,
  delta: -1 | 1,
): number {
  if (filtered.length === 0) return Math.max(0, currentIndex);
  let currentTurn: number | null = null;
  for (const entry of filtered) {
    if (entry.index <= currentIndex) currentTurn = entry.beat.turn;
    else break;
  }
  if (currentTurn == null) currentTurn = filtered[0]!.beat.turn;
  const turnStarts: { turn: number; first: number }[] = [];
  for (const entry of filtered) {
    const last = turnStarts[turnStarts.length - 1];
    if (last && last.turn === entry.beat.turn) continue;
    turnStarts.push({ turn: entry.beat.turn, first: entry.index });
  }
  const pos = turnStarts.findIndex((t) => t.turn === currentTurn);
  if (pos < 0) return filtered[0]!.index;
  if (delta < 0) {
    const group = turnStarts[pos]!;
    if (currentIndex > group.first) return group.first;
    const prev = turnStarts[pos - 1];
    return prev ? prev.first : group.first;
  }
  const next = turnStarts[pos + 1];
  return next ? next.first : currentIndex;
}

/** Next/previous visible key-event original index (exclusive, no wrap). */
export function nextVisibleKeyReplayIndex(
  filtered: readonly { index: number; key: boolean }[],
  fromIndex: number,
  delta: -1 | 1,
): number | null {
  const keys = filtered.filter((e) => e.key).map((e) => e.index);
  return nextVisibleReplayIndex(keys, fromIndex, delta);
}

/* --------------------------------------------------------------------------
 * Shared replay navigation (stage controls + embedded ReplayPanel)
 * -------------------------------------------------------------------------- */

function clampBeatIndex(plan: Pick<ReplayPlan, 'beats'>, index: number): number {
  const size = plan.beats.length;
  if (size <= 0) return 0;
  return Math.max(0, Math.min(size - 1, index));
}

/** Step to the previous/next turn group (matches ReplayPanel's ↑/↓ turn stepping). */
export function replayStepTurnIndex(
  plan: Pick<ReplayPlan, 'beats' | 'turns'>,
  index: number,
  delta: -1 | 1,
): number {
  const size = plan.beats.length;
  if (size <= 0) return 0;
  const idx = clampBeatIndex(plan, index);
  const currentTurn = turnAtBeat(plan as ReplayPlan, idx);
  const turnIdx = plan.turns.findIndex((t) => t.turn === currentTurn);
  if (turnIdx < 0) return idx;
  if (delta < 0) {
    const group = plan.turns[turnIdx]!;
    if (idx > group.firstBeatIndex) return group.firstBeatIndex;
    const prevGroup = plan.turns[turnIdx - 1];
    return prevGroup ? prevGroup.firstBeatIndex : group.firstBeatIndex;
  }
  const nextGroup = plan.turns[turnIdx + 1];
  return nextGroup ? nextGroup.firstBeatIndex : idx;
}

/** First beat index for a turn chip (`T3`), or null when the plan has no such turn. */
export function replaySeekTurnIndex(plan: Pick<ReplayPlan, 'turns'>, turn: number): number | null {
  const group = plan.turns.find((t) => t.turn === turn);
  return group ? group.firstBeatIndex : null;
}

/** Clamp a beat index to a replay plan (shared by the stage scrubber). */
export function replayClampBeatIndex(plan: Pick<ReplayPlan, 'beats'>, index: number): number {
  return clampBeatIndex(plan, index);
}
