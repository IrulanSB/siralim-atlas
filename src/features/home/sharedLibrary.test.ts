import { describe, expect, it } from 'vitest';
import type { SharedBuildRecord } from '../../lib/types';
import type { PendingSubmission } from '../../lib/iruApi';
import { sortSharedRecords } from './communityHelpers';
import {
  SHARED_CLASS_NAMES, SHARED_PAGE_SIZE, applySharedViewToParams, buildSharedLibraryEntries,
  clampSharedPage, filterSharedLibraryEntries, pendingPreviewClasses, readSharedViewParams,
  sharedClassOptions, sharedLibraryEntry, sharedPageCount, sharedPageNumbers, sharedPageSlice,
  sharedRecordClasses, sharedRecordCredit,
} from './sharedLibrary';
import { makeTestBuild, makeTestSharedRecord, testData, testIndex } from '../playbook/playbookTestFixtures';

const DEATH = testData.creatures.find((c) => c.klass === 'Death')!;
const LIFE = testData.creatures.find((c) => c.klass === 'Life')!;
const CHAOS = testData.creatures.find((c) => c.klass === 'Chaos')!;

function makeRecord(index: number, overrides: Partial<SharedBuildRecord> = {}): SharedBuildRecord {
  const build = makeTestBuild();
  build.party[0] = { ...build.party[0]!, creatureId: index % 3 === 0 ? DEATH.id : index % 3 === 1 ? LIFE.id : CHAOS.id };
  const stage = (['story', 'post-story', 'gotg', 'guilds'] as const)[index % 4]!;
  return makeTestSharedRecord(build, {
    id: `shared:build-${index}`, slug: `build-${index}`, name: `Build ${String(index).padStart(4, '0')}`,
    buildName: build.name, specName: index % 2 === 0 ? 'Evoker' : 'Cleric', stage, stageLabel: stage,
    rd: 100 + index, author: index % 5 === 0 ? '' : `Author ${index % 7}`,
    credit: index % 5 === 0 ? `Credited ${index % 7}` : `Author ${index % 7}`,
    tags: index % 2 === 0 ? ['endgame', 'boss-killer'] : ['combo'],
    approvedAt: `2026-01-${String((index % 28) + 1).padStart(2, '0')}T00:00:00.000Z`,
    reactions: {
      up: index % 13, down: index % 3, heart: 0, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0,
      total: index % 13 + index % 3, net: index % 13 - index % 3, capturedAt: '2026-12-01T00:00:00.000Z',
    },
    ...overrides,
  });
}

const SYNTHETIC: SharedBuildRecord[] = Array.from({ length: 1240 }, (_, i) => makeRecord(i));

describe('shared library credit, classes and filtering', () => {
  it('exposes author-first credit fallback and derives party classes in canonical order', () => {
    expect(sharedRecordCredit({ author: 'Iru', credit: 'Legacy' })).toEqual({ name: 'Iru', source: 'author' });
    expect(sharedRecordCredit({ author: '  ', credit: 'Legacy' })).toEqual({ name: 'Legacy', source: 'credit' });
    expect(sharedRecordCredit({ author: '', credit: '' })).toEqual({ name: 'Unknown submitter', source: 'unknown' });
    expect(sharedRecordCredit(makeRecord(1, { author: '', credit: 'Credited Name' }))).toEqual({ name: 'Credited Name', source: 'credit' });
    const build = makeTestBuild();
    build.party[0] = { ...build.party[0]!, creatureId: DEATH.id, fusionId: CHAOS.id };
    build.party[1] = { ...build.party[1]!, creatureId: LIFE.id, fusionId: null };
    const rec = makeTestSharedRecord(build);
    expect(sharedRecordClasses(rec, testIndex)).toEqual(['Chaos', 'Death', 'Life']);
    expect(sharedRecordClasses(rec, null)).toEqual([]);
    const pending = { preview: { party: [{ creatureId: LIFE.id, fusionId: CHAOS.id }] } } as unknown as PendingSubmission;
    expect(pendingPreviewClasses(pending, testIndex)).toEqual(['Chaos', 'Life']);
    expect(SHARED_CLASS_NAMES).toEqual(['Chaos', 'Death', 'Life', 'Nature', 'Sorcery']);
  });

  it('precomputes search text and filters 1,240 builds by spec, stage, class and AND query', () => {
    const rec = makeRecord(3, { name: 'Blaze Evoker', specName: 'Evoker', tags: ['endgame', 'boss-killer'], rd: 430 });
    const entry = sharedLibraryEntry(rec, testIndex);
    expect(sharedLibraryEntry(rec, testIndex)).toBe(entry);
    expect(entry.rec).toBe(rec);
    expect(entry.classes).toEqual([DEATH.klass]);
    for (const term of ['blaze evoker', 'evoker', 'endgame', 'boss killer', 'rd 430', DEATH.name.toLowerCase(), DEATH.klass.toLowerCase()]) {
      expect(entry.searchText).toContain(term);
    }
    expect(entry.searchText).not.toContain('cleric');

    const entries = buildSharedLibraryEntries(SYNTHETIC, testIndex);
    expect(entries).toHaveLength(1240);
    const all = { query: '', spec: 'all', stage: 'all', klass: 'all' };
    expect(filterSharedLibraryEntries(entries, all)).toHaveLength(1240);
    const evoker = filterSharedLibraryEntries(entries, { ...all, spec: 'Evoker' });
    expect(evoker).toHaveLength(620);
    expect(evoker.every((e) => e.rec.specName === 'Evoker')).toBe(true);
    expect(filterSharedLibraryEntries(entries, { ...all, spec: 'Evoker', stage: 'guilds' })).toHaveLength(0);
    const guildCleric = filterSharedLibraryEntries(entries, { ...all, spec: 'Cleric', stage: 'guilds' });
    expect(guildCleric).toHaveLength(310);
    const chaos = filterSharedLibraryEntries(entries, { ...all, klass: 'Chaos' });
    expect(chaos).toHaveLength(Math.ceil((1240 - 2) / 3));
    expect(chaos.every((e) => e.classes.includes('Chaos'))).toBe(true);
    const combined = filterSharedLibraryEntries(entries, {
      query: '  GUILDS  author 3 ', spec: 'Cleric', stage: 'guilds', klass: 'Chaos',
    });
    const expectedCombined = entries.filter((e) => (
      e.rec.specName === 'Cleric' && e.rec.stage === 'guilds' && e.classes.includes('Chaos')
      && ['guilds', 'author', '3'].every((token) => e.searchText.includes(token))
    ));
    expect(combined.length).toBeGreaterThan(0);
    expect(combined.length).toBe(expectedCombined.length);
    expect(filterSharedLibraryEntries(entries, { ...all, query: 'evoker zzznope' })).toHaveLength(0);
    expect(filterSharedLibraryEntries(entries, { ...all, query: 'no such shared build' })).toHaveLength(0);
    expect(filterSharedLibraryEntries(entries, { ...all, spec: 'No Such Spec' })).toHaveLength(0);
  });

  it('counts class options across approved entries and pending previews', () => {
    const entries = buildSharedLibraryEntries(SYNTHETIC.slice(0, 9), testIndex);
    const pending = [
      { id: 'p1', title: 'Pending', preview: { party: [{ creatureId: LIFE.id, fusionId: null }] } },
    ] as unknown as PendingSubmission[];
    const options = sharedClassOptions(entries, pending, testIndex);
    expect(options.map((o) => o.name)).toEqual(['Chaos', 'Death', 'Life']);
    expect(options.find((o) => o.name === 'Life')?.count).toBe(4);
    expect(options.find((o) => o.name === 'Death')?.count).toBe(3);
    expect(options.find((o) => o.name === 'Chaos')?.count).toBe(3);
  });
});

describe('shared library sorting, pagination, URL state and bounded page numbers', () => {
  it('filters, sorts and slices large results with bounded pages', () => {
    const entries = buildSharedLibraryEntries(SYNTHETIC, testIndex);
    const filtered = filterSharedLibraryEntries(entries, { query: '', spec: 'Evoker', stage: 'all', klass: 'all' });
    const sorted = sortSharedRecords(filtered.map((e) => e.rec), 'most-upvoted');
    expect(sorted).toHaveLength(620);
    expect(sorted[0]!.reactions!.net).toBeGreaterThanOrEqual(sorted[1]!.reactions!.net);
    const page1 = sharedPageSlice(sorted, 1);
    expect(page1).toMatchObject({ pageCount: Math.ceil(620 / 30), total: 620, from: 1, to: 30 });
    expect(page1.items).toHaveLength(SHARED_PAGE_SIZE);
    const page2 = sharedPageSlice(sorted, 2);
    expect(page2).toMatchObject({ from: 31, to: 60 });
    expect(page2.items[0]).toBe(sorted[30]);
    expect(page2.items[0]).not.toBe(page1.items[0]);
    const last = sharedPageSlice(sorted, 999);
    expect(last.page).toBe(last.pageCount);
    expect(last.to).toBe(620);
    expect(last.items[last.items.length - 1]).toBe(sorted[619]);
    expect(page1.items.length + page2.items.length).toBeLessThan(filtered.length);

    expect(sharedPageCount(0)).toBe(0);
    expect(sharedPageCount(1)).toBe(1);
    expect(sharedPageCount(31)).toBe(2);
    expect(sharedPageCount(1240, 25)).toBe(50);
    expect(clampSharedPage(5, 0)).toBe(1);
    expect(clampSharedPage(5, 40)).toBe(2);
    expect(clampSharedPage(-3, 40)).toBe(1);
    expect(clampSharedPage(Number.NaN, 40)).toBe(1);
    expect(sharedPageSlice([], 3)).toMatchObject({ page: 1, pageCount: 0, total: 0, start: 0, end: 0, from: 0, to: 0, items: [] });
    expect(sharedPageSlice(['a'], 50, 30)).toMatchObject({ page: 1, pageCount: 1, total: 1, from: 1, to: 1, items: ['a'] });
    const custom = sharedPageSlice(Array.from({ length: 12 }, (_, i) => i), 2, 5);
    expect(custom).toMatchObject({ page: 2, pageSize: 5, pageCount: 3, total: 12, start: 5, end: 10, from: 6, to: 10 });
    expect(custom.items).toEqual([5, 6, 7, 8, 9]);

    const parity = filterSharedLibraryEntries(entries, { query: 'author 2', spec: 'Evoker', stage: 'all', klass: 'all' });
    expect(parity.length).toBeGreaterThan(20);
    const paritySorted = sortSharedRecords(parity.map((e) => e.rec), 'name-asc');
    expect(paritySorted.map((r) => r.name)).toEqual(
      parity.map((e) => e.rec.name).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true })),
    );
    expect(sharedPageSlice(paritySorted, 2).items.map((r) => r.name)).toEqual(paritySorted.slice(30, 60).map((r) => r.name));
    expect(sharedPageSlice(paritySorted, 2).pageCount).toBe(Math.ceil(paritySorted.length / 30));
  });

  it('builds compact bounded page-number windows with first/last and ellipses', () => {
    expect(sharedPageNumbers(1, 0)).toEqual([]);
    expect(sharedPageNumbers(1, 1)).toEqual([1]);
    expect(sharedPageNumbers(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(sharedPageNumbers(1, 81)).toEqual([1, 2, 3, 4, 5, 'ellipsis', 81]);
    expect(sharedPageNumbers(4, 81)).toEqual([1, 2, 3, 4, 5, 'ellipsis', 81]);
    expect(sharedPageNumbers(40, 81)).toEqual([1, 'ellipsis', 39, 40, 41, 'ellipsis', 81]);
    expect(sharedPageNumbers(78, 81)).toEqual([1, 'ellipsis', 77, 78, 79, 80, 81]);
    expect(sharedPageNumbers(81, 81)).toEqual([1, 'ellipsis', 77, 78, 79, 80, 81]);
    expect(sharedPageNumbers(999, 81)).toEqual([1, 'ellipsis', 77, 78, 79, 80, 81]);
    for (const [current, pages] of [[1, 81], [40, 81], [81, 81], [3, 20]] as const) {
      const window = sharedPageNumbers(current, pages);
      expect(window.length).toBeLessThanOrEqual(7);
      expect(window[0]).toBe(1);
      expect(window[window.length - 1]).toBe(pages);
      expect(window).toContain(Math.min(Math.max(1, current), pages));
    }
  });

  it('reads and writes shared view URL state without mutating inputs or leaking onto other tabs', () => {
    expect(readSharedViewParams(new URLSearchParams(''))).toEqual({
      query: '', spec: 'all', stage: 'all', klass: 'all', sort: 'default', page: 1,
    });
    expect(readSharedViewParams(new URLSearchParams('q=fire+evoker&spec=Evoker&stage=guilds&class=Death&sort=most-upvoted&page=3'))).toEqual({
      query: 'fire evoker', spec: 'Evoker', stage: 'guilds', klass: 'Death', sort: 'most-upvoted', page: 3,
    });
    const fallback = readSharedViewParams(new URLSearchParams('sort=bogus&page=-2'));
    expect(fallback.sort).toBe('default');
    expect(fallback.page).toBe(1);
    expect(readSharedViewParams(new URLSearchParams('sort=bogus&page=abc')).page).toBe(1);
    expect(readSharedViewParams(null).spec).toBe('all');

    const base = new URLSearchParams('tab=shared&status=all&other=keep');
    const view = { query: 'boss killer', spec: 'Evoker', stage: 'guilds', klass: 'Death', sort: 'name-asc' as const, page: 2 };
    const active = applySharedViewToParams(base, view, true);
    expect(active.get('tab')).toBe('shared');
    expect(active.get('status')).toBe('all');
    expect(active.get('other')).toBe('keep');
    expect(active.get('q')).toBe('boss killer');
    expect(active.get('spec')).toBe('Evoker');
    expect(active.get('stage')).toBe('guilds');
    expect(active.get('class')).toBe('Death');
    expect(active.get('sort')).toBe('name-asc');
    expect(active.get('page')).toBe('2');
    expect(readSharedViewParams(active)).toEqual(view);
    expect(base.toString()).toBe('tab=shared&status=all&other=keep');
    const defaults = applySharedViewToParams(active, { query: ' ', spec: 'all', stage: 'all', klass: 'all', sort: 'default', page: 1 }, true);
    for (const key of ['q', 'spec', 'stage', 'class', 'sort', 'page']) expect(defaults.has(key)).toBe(false);
    expect(defaults.get('tab')).toBe('shared');
    expect(defaults.get('status')).toBe('all');
    expect(applySharedViewToParams(active, view, false).toString()).toBe('tab=shared&status=all&other=keep');
    expect(readSharedViewParams(applySharedViewToParams('tab=shared', view, true))).toEqual(view);
  });
});
