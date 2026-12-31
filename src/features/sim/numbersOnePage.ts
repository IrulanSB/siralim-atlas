import { readSearchParam, type NumbersTab } from './replay/urlState';
import { turnAtBeat, type ReplayPlan } from './replay/plan';

/* ==========================================================================
 * One-page Numbers dashboard helpers (pure, SSR/Vitest-friendly).
 *
 * Numbers is one scrolling page with a sticky scrollspy jump rail. Legacy
 * `?tab=` values still map onto the matching in-page section.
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

export interface NumbersJumpTarget {
  id: NumbersSection;
  label: string;
  anchor: string;
  /** Legacy/compatible URL `tab=` value for this section. */
  tab: NumbersTab;
}

/** Jump-rail order matches the DOM order of the sections. */
export const NUMBERS_JUMP_SECTIONS: readonly NumbersJumpTarget[] = [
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
  return NUMBERS_JUMP_SECTIONS.find((s) => s.id === section)?.anchor ?? 'numbers-overview';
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

/** Resolve a `#numbers-…` anchor (jump link href) back to a section. */
export function numbersSectionFromAnchor(anchor: string | null | undefined): NumbersSection | null {
  const raw = (anchor ?? '').trim();
  if (!raw) return null;
  const hashIdx = raw.indexOf('#');
  const clean = (hashIdx >= 0 ? raw.slice(hashIdx + 1) : raw).replace(/^#/, '').trim();
  if (!clean) return null;
  if (clean === 'numbers-timeline') return 'timeline';
  return NUMBERS_JUMP_SECTIONS.find((s) => s.anchor === clean)?.id ?? null;
}

export interface NumbersSectionRequest {
  section: NumbersSection;
  /** True when the URL explicitly asked for a section (legacy `?tab=` or anchor hash). */
  explicit: boolean;
}

/**
 * Read the requested landing section from a Numbers URL. No `?tab=` means the
 * natural page top (Overview); an explicit `?tab=breakdown` still scrolls to
 * the Breakdown section. Unknown values fall back to Overview without forcing
 * a scroll.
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

/* --------------------------------------------------------------------------
 * Scrollspy
 * -------------------------------------------------------------------------- */

export interface NumbersSectionRect {
  id: NumbersSection;
  top: number;
  bottom: number;
}

/**
 * Pick the active jump-rail section for a scroll position. Sections are in DOM
 * order; the last section whose top has crossed the sticky offset wins, and
 * reaching the document bottom always selects the final section. The final
 * section also activates once its top enters the upper three quarters of the
 * viewport, so a short/trailing final section (or one whose content grows after
 * landing) stays highlighted instead of falling back to the previous section.
 */
export function activeNumbersSection(
  sections: readonly NumbersSectionRect[],
  scrollY: number,
  offset: number,
  docHeight: number,
  viewportHeight: number,
): NumbersSection {
  if (sections.length === 0) return 'overview';
  const last = sections[sections.length - 1]!;
  const maxScroll = Math.max(0, docHeight - viewportHeight);
  if (maxScroll > 0 && scrollY >= maxScroll - 2) return last.id;
  let active = sections[0]!.id;
  for (const s of sections) {
    if (s.top <= scrollY + offset) active = s.id;
    else break;
  }
  if (active !== last.id && viewportHeight > 0 && last.top <= scrollY + viewportHeight * 0.75) {
    return last.id;
  }
  return active;
}

/** Estimate the compact sticky bar height from its current (possibly expanded) height. */
export const STICKY_COMPACT_IDENTITY_H = 22;
export const STICKY_COMPACT_CHROME_H = 7;

export function compactStickyHeight(currentHeight: number, stuck: boolean): number {
  const safe = Math.max(0, currentHeight);
  return stuck ? safe : safe + STICKY_COMPACT_IDENTITY_H + STICKY_COMPACT_CHROME_H;
}

/** Scroll offset (document Y) for landing a section just below the pinned compact Numbers bar. */
export function sectionScrollTarget(
  elementDocumentTop: number,
  workspaceTop: number,
  stickyBarHeight: number,
  stuck: boolean,
  gap = 10,
): number {
  const offset = Math.max(0, workspaceTop) + compactStickyHeight(stickyBarHeight, stuck) + Math.max(0, gap);
  return Math.max(0, elementDocumentTop - offset);
}

/* --------------------------------------------------------------------------
 * Progressive disclosure + log/replay emphasis
 * -------------------------------------------------------------------------- */

export const LOG_PREVIEW_LIMIT = 12;
export const EVENTS_PREVIEW_LIMIT = 8;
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
