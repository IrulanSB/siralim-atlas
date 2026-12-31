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
 * Replay event-kind filters, key events and jump-to-event
 * -------------------------------------------------------------------------- */

export type ReplayEventCategory = 'action' | 'status' | 'death' | 'proc' | 'heal' | 'summon';

export const REPLAY_EVENT_CATEGORIES: readonly { id: ReplayEventCategory; label: string }[] = [
  { id: 'action', label: 'Actions & casts' },
  { id: 'status', label: 'Statuses' },
  { id: 'death', label: 'Deaths & revives' },
  { id: 'proc', label: 'Triggers' },
  { id: 'heal', label: 'Heal & barrier' },
  { id: 'summon', label: 'Summons & turns' },
];

export interface ReplayEventFilters {
  action: boolean;
  status: boolean;
  death: boolean;
  proc: boolean;
  heal: boolean;
  summon: boolean;
  /** Include approximate-modeling events (`beat.approx`). */
  approx: boolean;
  /** Include enemy-phase actions (`beat.enemyPhase`). */
  enemy: boolean;
  /** Show only key events. */
  keyOnly: boolean;
}

export const DEFAULT_REPLAY_FILTERS: ReplayEventFilters = {
  action: true,
  status: true,
  death: true,
  proc: true,
  heal: true,
  summon: true,
  approx: true,
  enemy: true,
  keyOnly: false,
};

const CATEGORY_KINDS: Readonly<Record<Exclude<ReplayEventCategory, 'proc'>, readonly string[]>> = {
  action: ['attack', 'cast', 'crit'],
  status: ['statusApply', 'statusTick', 'statusExpire'],
  death: ['death', 'revive'],
  heal: ['heal', 'barrier', 'dodge'],
  summon: ['summon', 'extraTurn', 'timeline'],
};

export function replayBeatCategory(beat: Pick<ReplayBeat, 'kind' | 'isHeal' | 'isDamage'>): ReplayEventCategory {
  if (beat.kind === 'proc') return 'proc';
  if (beat.kind === 'other') return beat.isHeal ? 'heal' : beat.isDamage ? 'action' : 'proc';
  for (const [category, kinds] of Object.entries(CATEGORY_KINDS) as [Exclude<ReplayEventCategory, 'proc'>, readonly string[]][]) {
    if (kinds.includes(beat.kind)) return category;
  }
  return 'action';
}

export const KEY_REPLAY_KINDS: readonly string[] = [
  'attack', 'cast', 'death', 'revive', 'summon', 'heal', 'barrier', 'extraTurn', 'timeline', 'crit', 'dodge',
];

/** Key events: actions/casts, deaths, revives, summons, heals/barriers, extra turns, timeline moves, crits and dodges. */
export function isKeyReplayBeat(beat: Pick<ReplayBeat, 'kind' | 'crit' | 'dodge'>): boolean {
  return KEY_REPLAY_KINDS.includes(beat.kind) || beat.crit === true || beat.dodge === true;
}

export function beatPassesReplayFilters(
  beat: Pick<ReplayBeat, 'kind' | 'isHeal' | 'isDamage' | 'approx' | 'enemyPhase' | 'crit' | 'dodge'>,
  filters: ReplayEventFilters,
): boolean {
  const category = replayBeatCategory(beat);
  if (!filters[category]) return false;
  if (!filters.approx && beat.approx) return false;
  if (!filters.enemy && beat.enemyPhase) return false;
  if (filters.keyOnly && !isKeyReplayBeat(beat)) return false;
  return true;
}

export interface FilteredReplayBeat {
  /** Original index in `plan.beats` (clicking seeks this beat). */
  index: number;
  beat: ReplayBeat;
  key: boolean;
}

/** Visible replay beats with their original plan indices (preserves seek targets under filters). */
export function filterReplayBeats(
  beats: readonly ReplayBeat[],
  filters: ReplayEventFilters,
): FilteredReplayBeat[] {
  const out: FilteredReplayBeat[] = [];
  for (let i = 0; i < beats.length; i += 1) {
    const beat = beats[i]!;
    if (!beatPassesReplayFilters(beat, filters)) continue;
    out.push({ index: i, beat, key: isKeyReplayBeat(beat) });
  }
  return out;
}

export function countHiddenReplayBeats(total: number, visibleCount: number): number {
  return Math.max(0, total - Math.max(0, visibleCount));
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
