import type { Build } from './types';

/** Maximum number of undo snapshots kept per build. */
export const BUILD_HISTORY_LIMIT = 50;
/** Consecutive edits to the same field within this window collapse into one undo step. */
export const BUILD_HISTORY_COALESCE_MS = 500;

export interface BuildHistoryCoalesce {
  key: string;
  at: number;
}

export interface BuildHistoryState {
  /** Snapshots before the current build, oldest first. */
  past: Build[];
  /** Snapshots after an undo, next redo first. */
  future: Build[];
  /** Coalescing marker for the most recent edit. */
  last?: BuildHistoryCoalesce;
}

export interface RecordBuildEditOptions {
  now: number;
  /** Override the automatic changed-field key to deliberately group related edits. */
  coalesceKey?: string;
  limit?: number;
  coalesceWindowMs?: number;
}

export interface UndoBuildHistoryResult {
  history: BuildHistoryState;
  /** Snapshot to restore, or null when there is nothing to undo/redo. */
  build: Build | null;
}

export function emptyBuildHistory(): BuildHistoryState {
  return { past: [], future: [] };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Fields that change on every edit and must not influence history grouping. */
const VOLATILE_TOP_LEVEL_FIELDS = new Set(['updatedAt']);

function collectChangedFields(
  a: unknown,
  b: unknown,
  path: string,
  out: string[],
  limit: number,
): void {
  if (out.length >= limit) return;
  if (a === b) return;
  if (Array.isArray(a) && Array.isArray(b)) {
    const length = Math.max(a.length, b.length);
    for (let i = 0; i < length && out.length < limit; i += 1) {
      collectChangedFields(a[i], b[i], `${path}[${i}]`, out, limit);
    }
    return;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    for (const key of Object.keys(a)) {
      if (out.length >= limit) break;
      if (!path && VOLATILE_TOP_LEVEL_FIELDS.has(key)) continue;
      collectChangedFields(a[key], b[key], path ? `${path}.${key}` : key, out, limit);
    }
    for (const key of Object.keys(b)) {
      if (out.length >= limit) break;
      if (key in a) continue;
      if (!path && VOLATILE_TOP_LEVEL_FIELDS.has(key)) continue;
      collectChangedFields(undefined, b[key], path ? `${path}.${key}` : key, out, limit);
    }
    return;
  }
  out.push(path || 'build');
}

function hasContentDiff(a: unknown, b: unknown, topLevel: boolean): boolean {
  if (a === b) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    const length = Math.max(a.length, b.length);
    for (let i = 0; i < length; i += 1) {
      if (hasContentDiff(a[i], b[i], false)) return true;
    }
    return false;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    for (const key of Object.keys(a)) {
      if (topLevel && VOLATILE_TOP_LEVEL_FIELDS.has(key)) continue;
      if (hasContentDiff(a[key], b[key], false)) return true;
    }
    for (const key of Object.keys(b)) {
      if (key in a) continue;
      if (topLevel && VOLATILE_TOP_LEVEL_FIELDS.has(key)) continue;
      if (hasContentDiff(undefined, b[key], false)) return true;
    }
    return false;
  }
  return true;
}

/** Leaf paths that differ between two builds, ignoring `updatedAt`. Stable enough for coalescing. */
export function changedBuildFields(prev: Build, next: Build): string[] {
  const out: string[] = [];
  collectChangedFields(prev, next, '', out, 12);
  return out;
}

export function sameBuildContent(a: Build, b: Build): boolean {
  return !hasContentDiff(a, b, true);
}

/**
 * Record a prev -> next edit against a build's history.
 * Continuous edits to the same field (typing, dragging a slider) within the coalesce window
 * keep the original snapshot instead of flooding the undo stack.
 */
export function recordBuildEdit(
  history: BuildHistoryState | undefined,
  prev: Build,
  next: Build,
  options: RecordBuildEditOptions,
): BuildHistoryState {
  const base = history ?? emptyBuildHistory();
  const changes = changedBuildFields(prev, next);
  if (changes.length === 0) return base;

  const key = options.coalesceKey ?? changes.join('|');
  const limit = Math.max(1, options.limit ?? BUILD_HISTORY_LIMIT);
  const windowMs = options.coalesceWindowMs ?? BUILD_HISTORY_COALESCE_MS;
  const last = base.last;
  const coalesce = !!last && last.key === key
    && options.now - last.at <= windowMs
    && base.past.length > 0;

  if (coalesce) {
    const previousSnapshot = base.past[base.past.length - 1];
    if (sameBuildContent(previousSnapshot, next)) {
      // The coalesced edit run returned to its starting content: drop the no-op step.
      return { past: base.past.slice(0, -1), future: [], last: undefined };
    }
    return { past: base.past, future: [], last: { key, at: options.now } };
  }

  const past = [...base.past, prev];
  if (past.length > limit) past.splice(0, past.length - limit);
  return { past, future: [], last: { key, at: options.now } };
}

export function canUndoBuildHistory(history: BuildHistoryState | undefined): boolean {
  return !!history && history.past.length > 0;
}

export function canRedoBuildHistory(history: BuildHistoryState | undefined): boolean {
  return !!history && history.future.length > 0;
}

export function undoBuildHistory(
  history: BuildHistoryState | undefined,
  current: Build,
  limit = BUILD_HISTORY_LIMIT,
): UndoBuildHistoryResult {
  const base = history ?? emptyBuildHistory();
  if (base.past.length === 0) return { history: base, build: null };
  const previous = base.past[base.past.length - 1];
  const future = [current, ...base.future].slice(0, limit);
  return {
    history: { past: base.past.slice(0, -1), future, last: undefined },
    build: previous,
  };
}

export function redoBuildHistory(
  history: BuildHistoryState | undefined,
  current: Build,
  limit = BUILD_HISTORY_LIMIT,
): UndoBuildHistoryResult {
  const base = history ?? emptyBuildHistory();
  if (base.future.length === 0) return { history: base, build: null };
  const next = base.future[0];
  const past = [...base.past, current];
  if (past.length > limit) past.splice(0, past.length - limit);
  return {
    history: { past, future: base.future.slice(1), last: undefined },
    build: next,
  };
}
