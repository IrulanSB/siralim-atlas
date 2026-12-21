/**
 * Advisor preferences + per-build dismissals (localStorage, pure helpers).
 *
 * Keys (locked):
 *   atlas.advisor.prefs.v1
 *   atlas.advisor.dismissed.v1.<buildId>
 */
import type { AdviceItem, AdvisorCategory } from './types';

export const ADVISOR_PREFS_KEY = 'atlas.advisor.prefs.v1';
export const ADVISOR_DISMISSED_PREFIX = 'atlas.advisor.dismissed.v1.';
export const ADVISOR_DISMISSED_MAX = 200;

export interface AdvisorStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type AdvisorScopeFilter = 'all' | 'slot' | 'team';

export interface AdvisorPrefs {
  /** Hide heuristic-confidence advice (keep rules/modeled/measured). */
  modeledOnly: boolean;
  /** Categories hidden by the user's category prefs. */
  hiddenCategories: AdvisorCategory[];
  /** Default scope filter. */
  scope: AdvisorScopeFilter;
}

export const DEFAULT_ADVISOR_PREFS: AdvisorPrefs = {
  modeledOnly: false,
  hiddenCategories: [],
  scope: 'all',
};

export function advisorDismissedKey(buildId: string): string {
  return `${ADVISOR_DISMISSED_PREFIX}${buildId || 'unknown'}`;
}

function defaultStorage(): AdvisorStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // storage unavailable
  }
  return null;
}

function sanitizePrefs(raw: unknown): AdvisorPrefs {
  const base: AdvisorPrefs = { ...DEFAULT_ADVISOR_PREFS, hiddenCategories: [] };
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  const validCats: AdvisorCategory[] = ['fix', 'improve', 'verify'];
  const hidden = Array.isArray(obj.hiddenCategories)
    ? obj.hiddenCategories.filter((c): c is AdvisorCategory => typeof c === 'string' && (validCats as string[]).includes(c))
    : [];
  return {
    modeledOnly: obj.modeledOnly === true,
    hiddenCategories: [...new Set(hidden)],
    scope: obj.scope === 'slot' || obj.scope === 'team' ? obj.scope : 'all',
  };
}

export function loadAdvisorPrefs(storage: AdvisorStorage | null = defaultStorage()): AdvisorPrefs {
  if (!storage) return { ...DEFAULT_ADVISOR_PREFS, hiddenCategories: [] };
  try {
    const raw = storage.getItem(ADVISOR_PREFS_KEY);
    if (!raw) return { ...DEFAULT_ADVISOR_PREFS, hiddenCategories: [] };
    return sanitizePrefs(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_ADVISOR_PREFS, hiddenCategories: [] };
  }
}

export function saveAdvisorPrefs(prefs: Partial<AdvisorPrefs>, storage: AdvisorStorage | null = defaultStorage()): AdvisorPrefs {
  const next = sanitizePrefs(prefs);
  if (storage) {
    try {
      storage.setItem(ADVISOR_PREFS_KEY, JSON.stringify(next));
    } catch {
      // ignore storage failures
    }
  }
  return next;
}

export function loadDismissedAdvice(buildId: string, storage: AdvisorStorage | null = defaultStorage()): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(advisorDismissedKey(buildId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const v of parsed) {
      if (typeof v === 'string' && v && !seen.has(v)) {
        seen.add(v);
        out.push(v);
        if (out.length >= ADVISOR_DISMISSED_MAX) break;
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function saveDismissedAdvice(
  buildId: string,
  hashes: readonly string[],
  storage: AdvisorStorage | null = defaultStorage(),
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const h of hashes) {
    if (typeof h === 'string' && h && !seen.has(h)) {
      seen.add(h);
      out.push(h);
      if (out.length >= ADVISOR_DISMISSED_MAX) break;
    }
  }
  if (storage) {
    try {
      if (out.length === 0) storage.removeItem(advisorDismissedKey(buildId));
      else storage.setItem(advisorDismissedKey(buildId), JSON.stringify(out));
    } catch {
      // ignore storage failures
    }
  }
  return out;
}

export function dismissAdviceHash(
  buildId: string,
  evidenceHash: string,
  storage: AdvisorStorage | null = defaultStorage(),
): string[] {
  if (!evidenceHash) return loadDismissedAdvice(buildId, storage);
  const current = loadDismissedAdvice(buildId, storage);
  if (current.includes(evidenceHash)) return current;
  return saveDismissedAdvice(buildId, [...current, evidenceHash], storage);
}

export function undismissAdviceHash(
  buildId: string,
  evidenceHash: string,
  storage: AdvisorStorage | null = defaultStorage(),
): string[] {
  const current = loadDismissedAdvice(buildId, storage);
  if (!current.includes(evidenceHash)) return current;
  return saveDismissedAdvice(buildId, current.filter((h) => h !== evidenceHash), storage);
}

export function clearDismissedAdvice(buildId: string, storage: AdvisorStorage | null = defaultStorage()): void {
  if (!storage) return;
  try { storage.removeItem(advisorDismissedKey(buildId)); } catch { /* ignore */ }
}

/** Drop stored hashes that no longer match any current item (stale build edits). */
export function pruneDismissedAdvice(
  buildId: string,
  activeHashes: ReadonlySet<string>,
  storage: AdvisorStorage | null = defaultStorage(),
): string[] {
  const current = loadDismissedAdvice(buildId, storage);
  const next = current.filter((h) => activeHashes.has(h));
  if (next.length !== current.length) return saveDismissedAdvice(buildId, next, storage);
  return current;
}

export interface AdvisorFilterState {
  scope: AdvisorScopeFilter;
  activeSlot: number | null;
  modeledOnly: boolean;
  hiddenCategories: readonly AdvisorCategory[];
  dismissed: ReadonlySet<string>;
}

/** Apply scope, confidence, category and dismissal filters to advice items. */
export function filterAdviceItems(items: readonly AdviceItem[], state: AdvisorFilterState): AdviceItem[] {
  const hidden = new Set(state.hiddenCategories);
  return items.filter((item) => {
    if (state.dismissed.has(item.evidenceHash)) return false;
    if (hidden.has(item.category)) return false;
    if (state.modeledOnly && item.confidence === 'heuristic') return false;
    if (state.scope === 'team') return item.scope !== 'slot';
    if (state.scope === 'slot') {
      if (state.activeSlot == null) return true;
      return item.scope === 'slot' && item.slotIndex === state.activeSlot;
    }
    return true;
  });
}

/** Counts for scope chips (pre-dismissal visible set semantics handled by caller). */
export function adviceScopeCounts(
  items: readonly AdviceItem[],
  activeSlot: number | null,
): { all: number; slot: number; team: number } {
  let slot = 0;
  let team = 0;
  for (const item of items) {
    if (item.scope === 'slot') {
      if (activeSlot != null && item.slotIndex === activeSlot) slot += 1;
    } else {
      team += 1;
    }
  }
  return { all: items.length, slot, team };
}
