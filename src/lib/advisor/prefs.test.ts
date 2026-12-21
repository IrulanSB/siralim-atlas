import { describe, expect, it } from 'vitest';
import {
  ADVISOR_DISMISSED_PREFIX, ADVISOR_PREFS_KEY, adviceScopeCounts, advisorDismissedKey, clearDismissedAdvice, dismissAdviceHash,
  filterAdviceItems, loadAdvisorPrefs, loadDismissedAdvice, pruneDismissedAdvice, saveAdvisorPrefs, saveDismissedAdvice,
  undismissAdviceHash, type AdvisorStorage,
} from './prefs';
import type { AdviceItem } from './types';

function memoryStorage(): AdvisorStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
  };
}

function item(id: string, overrides: Partial<AdviceItem> = {}): AdviceItem {
  return {
    id,
    category: 'improve',
    priority: 'low',
    tier: 3,
    scope: 'team',
    title: id,
    reason: 'reason',
    confidence: 'rules',
    evidence: {},
    actions: [],
    evidenceHash: `hash-${id}`,
    ...overrides,
  };
}

describe('Advisor preferences and dismissals', () => {
  it('uses the locked storage keys and sanitizes prefs', () => {
    expect(ADVISOR_PREFS_KEY).toBe('atlas.advisor.prefs.v1');
    expect(ADVISOR_DISMISSED_PREFIX).toBe('atlas.advisor.dismissed.v1.');
    expect(advisorDismissedKey('build_1')).toBe('atlas.advisor.dismissed.v1.build_1');
    const storage = memoryStorage();
    expect(loadAdvisorPrefs(storage)).toEqual({ modeledOnly: false, hiddenCategories: [], scope: 'all' });
    const saved = saveAdvisorPrefs({
      modeledOnly: true,
      hiddenCategories: ['verify', 'bogus' as never, 'verify'],
      scope: 'slot',
    }, storage);
    expect(saved).toEqual({ modeledOnly: true, hiddenCategories: ['verify'], scope: 'slot' });
    expect(loadAdvisorPrefs(storage)).toEqual(saved);
    storage.setItem(ADVISOR_PREFS_KEY, JSON.stringify({ modeledOnly: 'yes', scope: 'nonsense', hiddenCategories: ['improve'] }));
    expect(loadAdvisorPrefs(storage)).toEqual({ modeledOnly: false, hiddenCategories: ['improve'], scope: 'all' });
    storage.setItem(ADVISOR_PREFS_KEY, '{not json');
    expect(loadAdvisorPrefs(storage).modeledOnly).toBe(false);
  });

  it('dismisses, undismisses, prunes and clears per-build hashes', () => {
    const storage = memoryStorage();
    expect(loadDismissedAdvice('b1', storage)).toEqual([]);
    expect(dismissAdviceHash('b1', 'h1', storage)).toEqual(['h1']);
    expect(dismissAdviceHash('b1', 'h2', storage)).toEqual(['h1', 'h2']);
    expect(dismissAdviceHash('b1', 'h1', storage)).toEqual(['h1', 'h2']);
    expect(loadDismissedAdvice('b1', storage)).toEqual(['h1', 'h2']);
    expect(loadDismissedAdvice('b2', storage)).toEqual([]);
    expect(storage.map.get('atlas.advisor.dismissed.v1.b1')).toBe('["h1","h2"]');
    expect(undismissAdviceHash('b1', 'h1', storage)).toEqual(['h2']);
    expect(undismissAdviceHash('b1', 'missing', storage)).toEqual(['h2']);
    saveDismissedAdvice('b1', ['h2', 'h2', '', 'h3'], storage);
    expect(loadDismissedAdvice('b1', storage)).toEqual(['h2', 'h3']);
    expect(pruneDismissedAdvice('b1', new Set(['h3']), storage)).toEqual(['h3']);
    expect(pruneDismissedAdvice('b1', new Set(['h3', 'h4']), storage)).toEqual(['h3']);
    clearDismissedAdvice('b1', storage);
    expect(loadDismissedAdvice('b1', storage)).toEqual([]);
    expect(storage.map.has('atlas.advisor.dismissed.v1.b1')).toBe(false);
    // Storage failures never throw.
    const broken: AdvisorStorage = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    expect(loadAdvisorPrefs(broken).scope).toBe('all');
    expect(loadDismissedAdvice('b1', broken)).toEqual([]);
    expect(() => dismissAdviceHash('b1', 'h', broken)).not.toThrow();
  });

  it('filters by scope, modeledOnly, hidden categories and dismissals', () => {
    const items: AdviceItem[] = [
      item('fix-slot0', { category: 'fix', priority: 'high', tier: 1, scope: 'slot', slotIndex: 0, confidence: 'rules' }),
      item('improve-heuristic', { category: 'improve', scope: 'team', confidence: 'heuristic' }),
      item('verify-modeled', { category: 'verify', scope: 'slot', slotIndex: 0, confidence: 'modeled' }),
      item('measured-team', { category: 'improve', scope: 'team', confidence: 'measured' }),
      item('dismissed', { category: 'improve', scope: 'team', confidence: 'rules' }),
    ];
    const base = { scope: 'all' as const, activeSlot: 0, modeledOnly: false, hiddenCategories: [] as AdviceItem['category'][], dismissed: new Set(['hash-dismissed']) };
    expect(filterAdviceItems(items, base).map((i) => i.id)).toEqual(['fix-slot0', 'improve-heuristic', 'verify-modeled', 'measured-team']);
    expect(filterAdviceItems(items, { ...base, scope: 'slot' }).map((i) => i.id)).toEqual(['fix-slot0', 'verify-modeled']);
    expect(filterAdviceItems(items, { ...base, scope: 'slot', activeSlot: 1 }).map((i) => i.id)).toEqual([]);
    expect(filterAdviceItems(items, { ...base, scope: 'team' }).map((i) => i.id)).toEqual(['improve-heuristic', 'measured-team']);
    expect(filterAdviceItems(items, { ...base, modeledOnly: true }).map((i) => i.id)).toEqual(['fix-slot0', 'verify-modeled', 'measured-team']);
    expect(filterAdviceItems(items, { ...base, hiddenCategories: ['verify'] }).map((i) => i.id)).not.toContain('verify-modeled');
    expect(adviceScopeCounts(items, 0)).toEqual({ all: 5, slot: 2, team: 3 });
  });
});
