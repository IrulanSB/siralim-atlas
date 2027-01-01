import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GLOSSARY_ENTRIES } from '../data/glossary';
import { createEmptyBuild, createEmptySlot } from './build';
import { contextMenuEdgeIndex, contextMenuEnabledIndexes, contextMenuNextIndex, menuItem, menuSeparator, menuSubmenu, spatialNeighbor } from './contextMenu';
import type { BoxRect, ContextMenuEntry } from './contextMenu';
import {
  GLOBAL_SHORTCUT_DEFS, detectModKey, formatShortcut, hasOpenMenu, isContextMenuKey, isEscapeKeyEvent,
  isTypingDescriptor, matchGlobalHotkey,
} from './hotkeys';
import type { HotkeyContext, HotkeyEventLike } from './hotkeys';
import { collectKeywordDocs, groupKeywordResults, keywordHighlightRanges, searchKeywords } from './keywordSearch';
import { keywordInsertTypes, keywordInsertValue, keywordResultsForInsert, keywordStatusKind } from './keywordSearchUi';
import { SLOT_FILL_ORDER, firstUnfilledInSlot, nextFillTarget, nextStepCueFromParty, nextUnfilledInSlot, slotFilled, supportsUseNext } from './pickerFlow';
import { findEnabledRow, isPickerNavKey, pickerNavTarget } from './pickerKeys';
import {
  PICKER_ALL, PICKER_RELEVANCE_SORT, PICKER_RECOMMENDED, PICKER_RECENT, applyPickerQuickFilters, comparePickerNameAsc,
  comparePickerNameDesc, countActivePickerFilters, countSelectedFacetOptions, pickerFacetCounts, pickerFacetMatches,
  pickerItemMatches, pickerItemSearchScore, pickerSortComparator, rankPickerItem, rankPickerItems, sortPickerItems,
} from './pickerUtils';
import type { PickerFacetGroup, PickerQuickFilter, PickerRowItem, PickerSelectFilter, PickerSortOption } from './pickerUtils';
import { highlightTerms, highlightText, matchAllTerms, rankSearch, scoreFieldMatch, tokenizeQuery } from './searchText';
import { spellFacts } from './sim/effectTaxonomy';
import {
  SPELL_COVERAGE_OPTIONS, SPELL_FACET_GROUPS, SPELL_ROLE_OPTIONS, SPELL_SORT_OPTIONS, compareSpellFacts, filterSpells,
  rankSpellRecommendations, sortSpells, spellCoverageBadge, spellFacetCounts, spellMatchesFacetSelection,
  spellMatchesQuery, spellRoleBadges,
} from './spellFilters';
import type { SpellFacetSelection, SpellSortId } from './spellFilters';
import type { PartySlot, Spell } from './types';
import { testEnv } from './advisor/testFixtures';

const { data } = testEnv();
const html = (node: React.ReactNode): string => renderToStaticMarkup(React.createElement('div', null, node));
function item(id: string, title: string, extra: Partial<PickerRowItem> = {}): PickerRowItem {
  return { id, title, ...extra };
}

describe('picker facets, sorting and quick filters', () => {
  const items = [
    item('a', 'Alpha', { group: 'Life', sortValue: 2 }),
    item('b', 'Beta', { group: 'Death', sortValue: 8 }),
    item('c', 'Gamma', { group: 'Life', sortValue: 5 }),
    item('d', 'Delta', { group: 'Nature' }),
  ];
  const facets: PickerFacetGroup[] = [
    {
      id: 'role', label: 'Role',
      options: [
        { id: 'damage', label: 'Damage', match: (it) => it.id === 'a' || it.id === 'b' },
        { id: 'heal', label: 'Heal', match: (it) => it.id === 'c' },
      ],
    },
    {
      id: 'coverage', label: 'Coverage',
      options: [
        { id: 'exact', label: 'Exact', match: (it) => it.id === 'a' || it.id === 'c', count: 99 },
        { id: 'approx', label: 'Approx', match: (it) => it.id === 'b' },
      ],
    },
  ];

  it('matches facets OR-within/AND-across groups and counts options', () => {
    expect(items.filter((it) => pickerFacetMatches(it, facets, { role: ['damage', 'heal'] })).map((it) => it.id)).toEqual(['a', 'b', 'c']);
    expect(items.filter((it) => pickerFacetMatches(it, facets, { role: ['damage'], coverage: ['exact'] })).map((it) => it.id)).toEqual(['a']);
    expect(items.filter((it) => pickerFacetMatches(it, facets, { role: [], coverage: ['nope'] }))).toHaveLength(4);
    expect(pickerFacetCounts(items, facets)).toEqual({ role: { damage: 2, heal: 1 }, coverage: { exact: 99, approx: 1 } });
    expect(countSelectedFacetOptions(facets)).toBe(0);
    expect(countSelectedFacetOptions(facets.map((g, i) => (i === 0 ? { ...g, selected: ['damage'] } : g)))).toBe(1);
  });

  it('sorts names, numeric metrics, recommended order/scores and custom comparators', () => {
    const named = [item('z', 'Zeta'), item('a', 'alpha'), item('b', 'Beta', { sortText: 'Aardvark' })];
    expect(sortPickerItems(named, undefined).map((it) => it.id)).toEqual(['b', 'a', 'z']);
    expect(comparePickerNameAsc(named[0], named[1])).toBeGreaterThan(0);
    expect(comparePickerNameDesc(named[0], named[1])).toBeLessThan(0);
    expect(sortPickerItems(named, 'name-desc').map((it) => it.id)).toEqual(['z', 'a', 'b']);
    const metricItems = [item('a', 'A', { sortValue: 1 }), item('b', 'B', { sortValue: 5 }), item('c', 'C'), item('d', 'D', { sortValue: 3 })];
    expect(sortPickerItems(metricItems, 'damage-desc').map((it) => it.id)).toEqual(['b', 'd', 'a', 'c']);
    expect(sortPickerItems(metricItems, 'charges-asc').map((it) => it.id)).toEqual(['a', 'd', 'b', 'c']);
    const simple = [item('a', 'Alpha'), item('b', 'Beta'), item('c', 'Gamma')];
    expect(sortPickerItems(simple, 'recommended', undefined, { recommendedOrder: ['c', 'a', 'b'] }).map((it) => it.id)).toEqual(['c', 'a', 'b']);
    expect(sortPickerItems(simple, 'recommended', undefined, { recommendedScores: { b: 10, c: 4, a: 7 } }).map((it) => it.id)).toEqual(['b', 'a', 'c']);
    const sortOptions: PickerSortOption[] = [{ id: 'damage-desc', label: 'Damage', compare: (a, b) => b.id.localeCompare(a.id) }];
    expect(sortPickerItems(simple, 'damage-desc', sortOptions).map((it) => it.id)).toEqual(['c', 'b', 'a']);
    expect(pickerSortComparator('name-asc', sortOptions)(simple[0], simple[1])).toBeLessThan(0);
  });

  it('applies quick chips/query/views with AND semantics and counts active filters', () => {
    const quickItems = [
      item('a', 'Alpha damage', { description: 'fire spell' }),
      item('b', 'Beta', { description: 'fire support' }),
      item('c', 'Gamma damage', { description: 'ice spell' }),
    ];
    const quickFilters: PickerQuickFilter[] = [
      { id: 'fire', label: 'Fire', match: (it) => (it.description ?? '').includes('fire') },
      { id: 'damage', label: 'Damage', match: (it) => it.title.includes('damage') },
    ];
    expect(applyPickerQuickFilters({ items: quickItems, quick: ['fire', 'damage'], quickFilters }).map((it) => it.id)).toEqual(['a']);
    expect(applyPickerQuickFilters({ items: quickItems, quick: [], quickFilters, query: 'ice' }).map((it) => it.id)).toEqual(['c']);
    expect(applyPickerQuickFilters({ items: quickItems, quick: [PICKER_RECENT], quickFilters, recents: ['c', 'a'] }).map((it) => it.id)).toEqual(['c', 'a']);
    expect(applyPickerQuickFilters({
      items: quickItems, quick: [PICKER_RECOMMENDED], quickFilters, recommendedIds: new Set(['b', 'c']), recommendedOrder: new Map([['c', 0], ['b', 1]]),
    }).map((it) => it.id)).toEqual(['c', 'b']);
    expect(applyPickerQuickFilters({ items: quickItems, quick: [PICKER_RECOMMENDED, 'damage'], quickFilters, recommendedIds: new Set(['b', 'c']) }).map((it) => it.id))
      .toEqual(['c']);
    const selectFilters: PickerSelectFilter[] = [{
      id: 'klass', label: 'Class',
      options: [{ value: PICKER_ALL, label: 'All', match: () => true }, { value: 'Life', label: 'Life', match: (it) => it.group === 'Life' }],
    }];
    const base = {
      query: 'fire', group: 'Life', quick: ['damage'], selectFilters, selectValues: { klass: 'Life' }, selectDefaults: { klass: PICKER_ALL },
      facets: [{ id: 'role', label: 'Role', options: [{ id: 'd', label: 'D', match: () => true }] }], facetSelection: { role: ['d'] }, showHidden: false,
    };
    expect(countActivePickerFilters(base)).toBe(5);
    expect(countActivePickerFilters({ ...base, query: '', group: PICKER_ALL, selectValues: { klass: PICKER_ALL }, facetSelection: {} })).toBe(1);
    expect(countActivePickerFilters({ ...base, showHidden: true })).toBe(6);
  });
});

describe('unified picker search', () => {
  const burningTrait = item('pyre', 'Ember Whelp', {
    subtitle: 'Chaos · Dragon', description: 'Innate: Cinder Scales — Deals bonus damage to Burning enemies.',
    descriptionTitle: 'Cinder Scales', descriptionText: 'Deals bonus damage to Burning enemies.',
    searchText: 'Cinder Scales Curio of Burning wbtheme:burning', badges: [{ label: '2.0', tone: 'gold' }],
  });
  const other = item('rock', 'Stone Golem', {
    subtitle: 'Nature · Golem', description: 'Innate: Stone Skin — Reduces incoming damage.',
    descriptionText: 'Reduces incoming damage.', searchText: 'Stone Skin Granite',
  });

  it('matches full text/source keywords with AND semantics and scores title matches above secondary text', () => {
    expect(pickerItemMatches(burningTrait, ['burning'])).toBe(true);
    expect(pickerItemMatches(burningTrait, ['burning', 'scales'])).toBe(true);
    expect(pickerItemMatches(burningTrait, ['burning', 'granite'])).toBe(false);
    expect(pickerItemMatches(other, ['burning'])).toBe(false);
    expect(pickerItemMatches(burningTrait, ['dragon'])).toBe(true);
    expect(pickerItemMatches(burningTrait, ['wbtheme'])).toBe(true);
    const withWhy: PickerRowItem = { ...burningTrait, why: 'Great for burning teams' };
    expect(pickerItemMatches(withWhy, ['great'])).toBe(true);
    expect(pickerItemMatches(burningTrait, ['2.0'])).toBe(true);
    const exact = item('exact', 'Burn');
    const prefix = item('prefix', 'Burning');
    const words = item('words', 'World Burn');
    const tokenPrefix = item('token', 'World Burning');
    const secondary = item('secondary', 'Fireball', { descriptionText: 'Deals burning damage.' });
    const scores = [exact, prefix, words, tokenPrefix, secondary].map((it) => pickerItemSearchScore(it, 'burn'));
    expect(scores.every((s) => s > 0)).toBe(true);
    expect(scores[0]).toBeGreaterThan(scores[1]);
    expect(scores[1]).toBeGreaterThan(scores[2]);
    expect(scores[2]).toBeGreaterThan(scores[3]);
    expect(scores[3]).toBeGreaterThan(scores[4]);
    expect(pickerItemSearchScore(other, 'burning')).toBe(-1);
    expect(rankPickerItem(exact, ['burn'])).toBe(0);
    expect(rankPickerItem(prefix, ['burn'])).toBe(1);
    expect(rankPickerItem(secondary, ['burn'])).toBe(5);
    expect(rankPickerItem(other, ['burn'])).toBe(-1);
  });

});

describe('picker navigation and fill helpers', () => {
  it('moves across picker rows, skipping disabled rows and honoring Home/End/Paging', () => {
    expect(pickerNavTarget('ArrowDown', 0, 5)).toBe(1);
    expect(pickerNavTarget('ArrowUp', 2, 5)).toBe(1);
    expect(pickerNavTarget('ArrowDown', 4, 5)).toBe(4);
    expect(pickerNavTarget('ArrowUp', 0, 5)).toBe(0);
    expect(pickerNavTarget('ArrowDown', 0, 0)).toBeNull();
    expect(pickerNavTarget('x', 0, 5)).toBeNull();
    expect(pickerNavTarget('ArrowDown', 4, 5, { keepOnEdge: false })).toBeNull();
    const disabled = (i: number) => i === 0 || i === 4;
    expect(pickerNavTarget('Home', 3, 5, { isDisabled: disabled })).toBe(1);
    expect(pickerNavTarget('End', 1, 5, { isDisabled: disabled })).toBe(3);
    expect(pickerNavTarget('Home', 3, 3, { isDisabled: () => true })).toBeNull();
    const middle = (i: number) => i === 2 || i === 3;
    expect(pickerNavTarget('ArrowDown', 1, 6, { isDisabled: middle })).toBe(4);
    expect(pickerNavTarget('ArrowUp', 4, 6, { isDisabled: middle })).toBe(1);
    expect(pickerNavTarget('PageDown', 0, 30, { page: 10 })).toBe(10);
    expect(pickerNavTarget('PageUp', 25, 30, { page: 10 })).toBe(15);
    expect(pickerNavTarget('PageDown', 25, 30, { page: 10 })).toBe(29);
    expect(pickerNavTarget('PageUp', 3, 30, { page: 10 })).toBe(0);
    expect(pickerNavTarget('PageDown', 0, 30, { page: 10, isDisabled: (i) => i === 10 })).toBe(11);
    expect(findEnabledRow(3, 1, 5, (i) => i === 3)).toBe(4);
    expect(findEnabledRow(1, -1, 5, (i) => i === 1)).toBe(0);
    expect(findEnabledRow(2, 1, 5, (i) => i === 3)).toBe(2);
    expect(findEnabledRow(5, 1, 5)).toBe(-1);
    for (const k of ['ArrowDown', 'ArrowUp', 'Home', 'End', 'PageDown', 'PageUp']) expect(isPickerNavKey(k)).toBe(true);
    expect(isPickerNavKey('Enter')).toBe(false);
  });

  it('orders fill steps creature ? fusion ? artifact trait and walks Use & next across slots', () => {
    const makeSlot = (creatureId: string | null, fusionId: string | null, artifactTraitId: string | null): PartySlot =>
      ({ ...createEmptySlot(3), creatureId, fusionId, artifactTraitId });
    expect(SLOT_FILL_ORDER).toEqual(['creature', 'fusion', 'artifactTrait']);
    expect(firstUnfilledInSlot(makeSlot(null, null, null))).toBe('creature');
    expect(firstUnfilledInSlot(makeSlot('c1', null, null))).toBe('fusion');
    expect(firstUnfilledInSlot(makeSlot('c1', 'c1', null))).toBe('fusion');
    expect(firstUnfilledInSlot(makeSlot('c1', 'c2', null))).toBe('artifactTrait');
    expect(firstUnfilledInSlot(makeSlot('c1', 'c2', 't1'))).toBeNull();
    expect(slotFilled(makeSlot('c1', 'c2', 't1'))).toBe(true);
    expect(slotFilled(makeSlot('c1', 'c1', 't1'))).toBe(false);
    expect(slotFilled(undefined)).toBe(false);
    expect(nextUnfilledInSlot([makeSlot('c1', 'c2', null)], 0)).toEqual({ slotIndex: 0, kind: 'artifactTrait' });
    expect(nextUnfilledInSlot([], 0)).toBeNull();
    expect(nextFillTarget([makeSlot('c1', null, null)], { slotIndex: 0, kind: 'creature' })).toEqual({ slotIndex: 0, kind: 'fusion' });
    expect(nextFillTarget([makeSlot('c1', 'c2', null)], { slotIndex: 0, kind: 'fusion' })).toEqual({ slotIndex: 0, kind: 'artifactTrait' });
    expect(nextFillTarget([makeSlot('c1', 'c2', 't1')], { slotIndex: 0, kind: 'artifactTrait' })).toBeNull();
    const full = makeSlot('c1', 'c2', 't1');
    const empty = makeSlot(null, null, null);
    expect(nextFillTarget([full, empty], { slotIndex: 0, kind: 'creature' })).toEqual({ slotIndex: 1, kind: 'creature' });
    expect(nextFillTarget([full, empty, full], { slotIndex: 0, kind: 'artifactTrait' })).toEqual({ slotIndex: 1, kind: 'creature' });
    const creatureOnly = makeSlot('c3', null, null);
    expect(nextFillTarget([full, creatureOnly, full], { slotIndex: 0, kind: 'artifactTrait' })).toEqual({ slotIndex: 1, kind: 'fusion' });
    const half = makeSlot('c3', 'c4', null);
    expect(nextFillTarget([full, half, full], { slotIndex: 1, kind: 'fusion' })).toEqual({ slotIndex: 1, kind: 'artifactTrait' });
    expect(nextFillTarget([empty, makeSlot('c3', 'c4', 't3'), full], { slotIndex: 1, kind: 'artifactTrait' })).toEqual({ slotIndex: 0, kind: 'creature' });
    expect(nextFillTarget([makeSlot('c1', null, 't1'), full], { slotIndex: 0, kind: 'artifactTrait' })).toBeNull();
    expect(nextFillTarget([makeSlot('c1', 'c1', 't1'), full], { slotIndex: 0, kind: 'creature' })).toEqual({ slotIndex: 0, kind: 'fusion' });
    expect(nextFillTarget([], null)).toBeNull();
    const party = [full, makeSlot('c3', 'c4', null), empty];
    expect(nextFillTarget(party, null)).toEqual({ slotIndex: 1, kind: 'artifactTrait' });
    expect(nextStepCueFromParty(party)).toEqual({ slotIndex: 1, kind: 'artifact' });
    expect(nextStepCueFromParty([full, full])).toBeNull();
    expect(nextStepCueFromParty([empty, creatureOnly])).toEqual({ slotIndex: 0, kind: 'creature' });
    expect(nextStepCueFromParty([full, creatureOnly])).toEqual({ slotIndex: 1, kind: 'fused' });
    expect(nextStepCueFromParty(createEmptyBuild('snap', 'Cue').party)).toEqual({ slotIndex: 0, kind: 'creature' });
    for (const kind of ['creature', 'fusion', 'artifactTrait']) expect(supportsUseNext(kind)).toBe(true);
    for (const kind of ['stat', 'artifactSpell', 'gemProp']) expect(supportsUseNext(kind)).toBe(false);
  });
});

describe('hotkeys, typing targets, context menu and spatial grid', () => {
  const ev = (patch: Partial<HotkeyEventLike>): HotkeyEventLike => ({ key: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...patch });
  const ctx = (patch: Partial<HotkeyContext> = {}): HotkeyContext => ({ typing: false, modalOpen: false, pickerOpen: false, ...patch });

  it('matches global hotkeys by context and detects typing targets', () => {
    expect(matchGlobalHotkey(ev({ key: 'k', ctrlKey: true }), ctx())).toBe('palette');
    expect(matchGlobalHotkey(ev({ key: 'K', metaKey: true }), ctx())).toBe('palette');
    expect(matchGlobalHotkey(ev({ key: ',', ctrlKey: true }), ctx())).toBe('settings');
    expect(matchGlobalHotkey(ev({ key: ',', metaKey: true }), ctx())).toBe('settings');
    expect(matchGlobalHotkey(ev({ key: 'r', altKey: true }), ctx())).toBe('riddle');
    expect(matchGlobalHotkey(ev({ key: 'R', altKey: true }), ctx())).toBe('riddle');
    expect(matchGlobalHotkey(ev({ key: '?', shiftKey: true }), ctx())).toBe('shortcuts');
    for (const c of [
      ctx({ typing: true }), ctx({ modalOpen: true }), ctx({ pickerOpen: true }), ctx({ menuOpen: true }), ctx({ paletteOpen: true }),
    ]) {
      expect(matchGlobalHotkey(ev({ key: 'r', altKey: true }), c)).toBeNull();
      expect(matchGlobalHotkey(ev({ key: '?', shiftKey: true }), c)).toBeNull();
    }
    expect(matchGlobalHotkey(ev({ key: 'k', ctrlKey: true }), ctx({ typing: true }))).toBe('palette');
    expect(matchGlobalHotkey(ev({ key: 'k', ctrlKey: true }), ctx({ pickerOpen: true }))).toBe('palette');
    expect(matchGlobalHotkey(ev({ key: 'k', ctrlKey: true }), ctx({ menuOpen: true }))).toBe('palette');
    expect(matchGlobalHotkey(ev({ key: ',', ctrlKey: true }), ctx({ typing: true, pickerOpen: true }))).toBe('settings');
    expect(matchGlobalHotkey(ev({ key: 'k', ctrlKey: true }), ctx({ modalOpen: true }))).toBeNull();
    // Palette-only state: Ctrl/⌘+K still toggles it and Ctrl/⌘+, still navigates, single keys stay blocked.
    expect(matchGlobalHotkey(ev({ key: 'k', ctrlKey: true }), ctx({ modalOpen: true, paletteOpen: true }))).toBe('palette');
    expect(matchGlobalHotkey(ev({ key: ',', metaKey: true }), ctx({ modalOpen: true, paletteOpen: true }))).toBe('settings');
    // macOS Option+R delivers key "®" with code KeyR.
    expect(matchGlobalHotkey(ev({ key: '®', code: 'KeyR', altKey: true }), ctx())).toBe('riddle');
    // AltGr (Ctrl+Alt) and modifier-shifted combos never trigger shortcuts.
    for (const bad of [
      ev({ key: 'x', ctrlKey: true }), ev({ key: 'k', ctrlKey: true, altKey: true }), ev({ key: 'r', altKey: true, shiftKey: true }),
      ev({ key: 'r', altKey: true, ctrlKey: true }), ev({ key: '®', code: 'KeyR', altKey: true, ctrlKey: true }),
      ev({ key: 'r' }), ev({ key: '?', ctrlKey: true }), ev({ key: 'k', ctrlKey: true, isComposing: true }),
      ev({ key: 'k', ctrlKey: true, shiftKey: true }), ev({ key: 'k', ctrlKey: true, repeat: true }),
      ev({ key: 'k', ctrlKey: true, defaultPrevented: true }), ev({ key: '?', shiftKey: true, altKey: true }),
    ]) {
      expect(matchGlobalHotkey(bad, ctx())).toBeNull();
    }
    // Registry: every global def has keys, and platform labels stay consistent.
    expect(GLOBAL_SHORTCUT_DEFS.map((d) => d.id)).toEqual(['palette', 'settings', 'riddle', 'shortcuts']);
    expect(GLOBAL_SHORTCUT_DEFS.every((d) => d.keys.length > 0 && d.description.trim().length > 0)).toBe(true);
    expect(detectModKey('MacIntel', 'Mozilla/5.0')).toBe('⌘');
    expect(detectModKey('Win32', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('Ctrl');
    expect(formatShortcut(['Mod', ','], '⌘')).toEqual(['⌘', ',']);
    // Shared event guards: Esc ignores composition/repeat/defaultPrevented; context menu key is Shift+F10 / ContextMenu only.
    expect(isEscapeKeyEvent({ key: 'Escape' })).toBe(true);
    expect(isEscapeKeyEvent({ key: 'Escape', defaultPrevented: true })).toBe(false);
    expect(isEscapeKeyEvent({ key: 'Escape', repeat: true })).toBe(false);
    expect(isEscapeKeyEvent({ key: 'Escape', isComposing: true })).toBe(false);
    expect(isEscapeKeyEvent({ key: 'Escape', nativeEvent: { isComposing: true } })).toBe(false);
    expect(isEscapeKeyEvent({ key: 'Enter' })).toBe(false);
    for (const good of [
      { key: 'F10', shiftKey: true }, { key: 'ContextMenu' }, { key: 'ContextMenu', code: 'ContextMenu' },
    ]) expect(isContextMenuKey(good), JSON.stringify(good)).toBe(true);
    for (const bad of [
      { key: 'F10' }, { key: 'F10', shiftKey: true, ctrlKey: true }, { key: 'F10', shiftKey: true, altKey: true },
      { key: 'ContextMenu', metaKey: true }, { key: 'F10', shiftKey: true, repeat: true }, { key: 'F10', shiftKey: true, isComposing: true },
    ]) expect(isContextMenuKey(bad), JSON.stringify(bad)).toBe(false);
    for (const typing of [
      { tagName: 'INPUT' }, { tagName: 'input', type: 'search' }, { tagName: 'INPUT', type: 'number' },
      { tagName: 'TEXTAREA' }, { tagName: 'SELECT' }, { tagName: 'DIV', isContentEditable: true },
      { tagName: 'DIV', contentEditable: 'true' }, { tagName: 'DIV', contentEditable: '' },
    ]) {
      expect(isTypingDescriptor(typing)).toBe(true);
    }
    for (const notTyping of [
      { tagName: 'BUTTON' }, { tagName: 'DIV', contentEditable: 'false' }, { tagName: 'INPUT', type: 'checkbox' },
      { tagName: 'INPUT', type: 'button' }, null,
    ]) {
      expect(isTypingDescriptor(notTyping)).toBe(false);
    }
  });

  it('ignores hidden or closed-details role=menu elements when probing open menus', () => {
    const menuEl = (opts: { rects?: number; closedDetails?: boolean; closing?: boolean; visible?: boolean }) => ({
      closest(selector: string) {
        if (selector === '.is-closing') return opts.closing ? {} : null;
        if (selector === 'details:not([open])') return opts.closedDetails ? {} : null;
        return null;
      },
      getClientRects: () => ({ length: opts.rects ?? 0 }),
      checkVisibility: () => opts.visible ?? true,
    });
    const docOf = (els: unknown[]) => ({ querySelectorAll: () => els }) as unknown as Document;
    expect(hasOpenMenu(docOf([]))).toBe(false);
    // Closed mobile tabs <details> still lays out its role="menu" box in Chromium; it is not open.
    expect(hasOpenMenu(docOf([menuEl({ rects: 1, closedDetails: true, visible: false })]))).toBe(false);
    expect(hasOpenMenu(docOf([menuEl({ rects: 1, closedDetails: true, visible: true })]))).toBe(false);
    expect(hasOpenMenu(docOf([menuEl({ rects: 1, visible: false })]))).toBe(false);
    expect(hasOpenMenu(docOf([menuEl({ rects: 1, closing: true })]))).toBe(false);
    expect(hasOpenMenu(docOf([menuEl({ rects: 0 })]))).toBe(false);
    // A real open menu is still detected so menu keyboard guards keep working.
    expect(hasOpenMenu(docOf([menuEl({ rects: 1, visible: true })]))).toBe(true);
    const menuContext = ctx({ menuOpen: hasOpenMenu(docOf([menuEl({ rects: 1, closedDetails: true, visible: false })])) });
    expect(matchGlobalHotkey(ev({ key: '?', shiftKey: true }), menuContext)).toBe('shortcuts');
    expect(matchGlobalHotkey(ev({ key: '?', shiftKey: true }), ctx({ menuOpen: true }))).toBeNull();
  });

  it('navigates context menus with wrap, edges and disabled entries, and moves spatially in a box grid', () => {
    const noop = () => {};
    const entries: ContextMenuEntry[] = [
      menuItem('a', 'Alpha', noop), menuSeparator('s1'), menuItem('b', 'Beta', noop, { disabled: true }),
      menuItem('c', 'Gamma', noop), menuSubmenu('sub', 'More', [menuItem('x', 'X', noop)]),
      menuItem('d', 'Delta', noop, { disabled: true }), menuItem('e', 'Epsilon', noop, { danger: true }),
    ];
    expect(contextMenuEnabledIndexes(entries)).toEqual([0, 3, 4, 6]);
    expect(contextMenuNextIndex(entries, -1, 1)).toBe(0);
    expect(contextMenuNextIndex(entries, 0, 1)).toBe(3);
    expect(contextMenuNextIndex(entries, 4, 1)).toBe(6);
    expect(contextMenuNextIndex(entries, 6, 1)).toBe(0);
    expect(contextMenuNextIndex(entries, 0, -1)).toBe(6);
    expect(contextMenuNextIndex(entries, 6, -1)).toBe(4);
    expect(contextMenuNextIndex(entries, 6, 1, { wrap: false })).toBe(6);
    expect(contextMenuNextIndex(entries, 0, -1, { wrap: false })).toBe(0);
    const none: ContextMenuEntry[] = [menuSeparator(), menuItem('x', 'X', noop, { disabled: true })];
    expect(contextMenuNextIndex(none, -1, 1)).toBe(-1);
    expect(contextMenuEdgeIndex(none, 'first')).toBe(-1);
    expect(contextMenuEdgeIndex(entries, 'first')).toBe(0);
    expect(contextMenuEdgeIndex(entries, 'last')).toBe(6);
    expect(contextMenuEdgeIndex([menuSeparator(), menuItem('a', 'A', noop), menuItem('b', 'B', noop, { disabled: true })], 'last')).toBe(1);

    const rect = (x: number, y: number, w = 100, h = 80): BoxRect => ({ x, y, width: w, height: h });
    const boxes = [rect(0, 0), rect(220, 0), rect(0, 120), rect(160, 120), rect(320, 120), rect(0, 240), rect(140, 240), rect(280, 240), rect(420, 240), rect(560, 240)];
    expect(spatialNeighbor(boxes, 2, 'right')).toBe(3);
    expect(spatialNeighbor(boxes, 3, 'left')).toBe(2);
    expect(spatialNeighbor(boxes, 9, 'right')).toBe(5);
    expect(spatialNeighbor(boxes, 5, 'left')).toBe(9);
    expect(spatialNeighbor(boxes, 0, 'right')).toBe(1);
    expect(spatialNeighbor(boxes, 1, 'right')).toBe(0);
    expect(spatialNeighbor(boxes, 0, 'down')).toBe(2);
    expect(spatialNeighbor(boxes, 1, 'down')).toBe(3);
    expect(spatialNeighbor(boxes, 4, 'up')).toBe(1);
    expect(spatialNeighbor(boxes, 8, 'up')).toBe(4);
    expect(spatialNeighbor(boxes, 6, 'down')).toBe(1);
    expect(spatialNeighbor(boxes, 5, 'down')).toBe(0);
    expect(spatialNeighbor(boxes, 9, 'down')).toBe(1);
    expect(spatialNeighbor(boxes, 0, 'up')).toBe(5);
    expect(spatialNeighbor(boxes, 1, 'up')).toBe(7);
    expect(spatialNeighbor([rect(0, 0)], 0, 'right')).toBeNull();
    expect(spatialNeighbor(boxes, -1, 'right')).toBeNull();
    expect(spatialNeighbor(boxes, 99, 'down')).toBeNull();
  });
});

describe('searchText tokenize, scoring, ranking and highlighting', () => {
  it('tokenizes, scores and ranks with exact > prefix > token matches > secondary/keywords', () => {
    expect(tokenizeQuery('  Hell-Knight!! ')).toEqual(['hell', 'knight']);
    expect(tokenizeQuery("Gorgon's Eye")).toEqual(['gorgons', 'eye']);
    expect(tokenizeQuery('burn BURN burn')).toEqual(['burn']);
    for (const blank of ['   ', '---', '']) expect(tokenizeQuery(blank)).toEqual([]);
    const tokens = tokenizeQuery('burn');
    const exact = scoreFieldMatch('Burn', tokens);
    const prefix = scoreFieldMatch('Burning', tokens);
    const allWords = scoreFieldMatch('World Burn', tokens);
    const tokenPrefix = scoreFieldMatch('World Burning', tokens);
    expect([exact, prefix, allWords, tokenPrefix].every((r) => r.matched)).toBe(true);
    expect(exact.score).toBeGreaterThan(prefix.score);
    expect(prefix.score).toBeGreaterThan(allWords.score);
    expect(allWords.score).toBeGreaterThan(tokenPrefix.score);
    expect(scoreFieldMatch('no match here', tokens)).toEqual({ score: 0, matched: false });
    const two = tokenizeQuery('hell knight');
    expect(scoreFieldMatch('Hell Knight', two).score).toBeGreaterThan(scoreFieldMatch('Knight of Hell', two).score);
    expect(scoreFieldMatch('Hell', two).matched).toBe(false);
    expect(scoreFieldMatch('Hellknight', two)).toMatchObject({ matched: true });
    expect(scoreFieldMatch('Hellknight', two).score).toBeGreaterThan(800);

    const exactRank = rankSearch('burn', { primary: ['Burn'], secondary: ['Deals damage'] });
    const prefixRank = rankSearch('burn', { primary: ['Burning'], secondary: ['Deals damage'] });
    const allTerms = rankSearch('burn', { primary: ['World Burn'], secondary: ['Deals damage'] });
    const tokenRank = rankSearch('burn', { primary: ['World Burning'], secondary: ['Deals damage'] });
    const secondaryRank = rankSearch('burn', { primary: ['Fireball'], secondary: ['Deals burning damage'] });
    for (const r of [exactRank, prefixRank, allTerms, tokenRank, secondaryRank]) expect(r.matched).toBe(true);
    expect(exactRank.score).toBeGreaterThan(prefixRank.score);
    expect(prefixRank.score).toBeGreaterThan(allTerms.score);
    expect(allTerms.score).toBeGreaterThan(tokenRank.score);
    expect(tokenRank.score).toBeGreaterThan(secondaryRank.score);
    const allExact = rankSearch('burn world', { primary: ['Burn the World'] });
    const prefixOnly = rankSearch('burn world', { primary: ['Burning World'] });
    expect(allExact.score).toBeGreaterThan(prefixOnly.score);
    expect(rankSearch('hell knight', { primary: ['Hell', 'Knight'] })).toMatchObject({ matched: true });
    expect(rankSearch('burn fire', { primary: ['Fireball'], secondary: ['Deals damage'] })).toEqual({ score: 0, matched: false });
    expect(rankSearch('zzz', { primary: ['Amalgam'], secondary: ['A minion'] })).toEqual({ score: 0, matched: false });
    const primary = rankSearch('relic', { primary: ['Relic'] });
    expect(rankSearch('relic', { primary: ['Amalgam'], secondary: ['A relic from the past'] }).score).toBeLessThan(primary.score);
    expect(rankSearch('relic', { primary: ['Amalgam'], keywords: ['relic', 'relic weapon'] }).score).toBeLessThan(primary.score);
    expect(rankSearch('amalgam', { primary: ['Amalgamation'], secondary: ['Amalgam relic'], keywords: ['amalgam'] }).score)
      .toBeGreaterThan(rankSearch('amalgam', { primary: ['Amalgamation'] }).score);
    expect(rankSearch('', { primary: ['Anything'] })).toEqual({ score: 0, matched: true });
    expect(matchAllTerms('Deals burning damage', 'burn dam')).toBe(true);
    expect(matchAllTerms('Deals burning damage', 'burn dmg')).toBe(false);
    expect(matchAllTerms('Deals burning damage', '')).toBe(true);
    expect(matchAllTerms('', 'burn')).toBe(false);
    expect(matchAllTerms(null, 'burn')).toBe(false);
  });

});

describe('keyword search and overlay inserts', () => {
  const docs = collectKeywordDocs(data);
  const ALLOWED_SOURCES = ['Game', 'Wiki', 'Game + Wiki', 'Unknown'];

  it('builds valid docs, finds docs by exact name and ranks/filters results with highlights', () => {
    const statusCount = GLOSSARY_ENTRIES.filter((entry) => entry.category === 'status').length;
    const expected = {
      trait: data.traits.length, spell: data.spells.length, perk: data.perks.length, status: statusCount,
      term: GLOSSARY_ENTRIES.length - statusCount, property: data.artifactMods.length + data.gemProps.length + data.reference.realmProperties.length,
    };
    const counts: Record<string, number> = {};
    for (const doc of docs) counts[doc.type] = (counts[doc.type] ?? 0) + 1;
    expect(counts).toEqual(expected);
    const seen = new Set<string>();
    for (const doc of docs) {
      const key = `${doc.type}:${doc.id}`;
      expect(seen.has(key), key).toBe(false);
      seen.add(key);
      expect(doc.name.trim() && doc.description.trim() && doc.typeLabel.trim() && doc.subtitle.trim(), doc.id).toBeTruthy();
      expect(ALLOWED_SOURCES).toContain(doc.source);
      expect(doc.codexHref.startsWith('#/codex?entry='), doc.id).toBe(true);
      expect(decodeURIComponent(doc.codexHref.slice('#/codex?entry='.length)), doc.id).toBe(doc.id);
    }
    const sample = docs.filter((doc, i) => doc.type === 'status' || doc.type === 'term' || doc.type === 'property' || i % 25 === 0);
    expect(sample.length).toBeGreaterThan(200);
    for (const doc of sample) {
      const results = searchKeywords(doc.name, data, { limit: 2000 });
      const match = results.find((result) => result.id === doc.id && result.type === doc.type);
      expect(match, `${doc.type}:${doc.id}`).toBeTruthy();
      expect(match!.excerpt.length).toBeGreaterThan(0);
      expect(match!.excerpt.length).toBeLessThanOrEqual(222);
      for (const [text, ranges] of [[match!.name, match!.nameHighlights], [match!.description, match!.descriptionHighlights], [match!.excerpt, match!.excerptHighlights]] as const) {
        let cursor = 0;
        for (const range of ranges) {
          expect(range.start).toBeGreaterThanOrEqual(cursor);
          expect(range.end).toBeGreaterThan(range.start);
          expect(range.end).toBeLessThanOrEqual(text.length);
          cursor = range.end;
        }
      }
    }

    const silenced = searchKeywords('silenced', data, { limit: 500 });
    expect(silenced.length).toBeGreaterThan(20);
    expect(silenced[0]).toMatchObject({
      name: 'Silenced', id: 'term:silenced', type: 'status', source: 'Game',
      description: 'Creatures with Silenced cannot cast spells. Overwrites Scorned.',
    });
    expect(silenced[0]!.excerptHighlights.length).toBeGreaterThan(0);
    expect(silenced.filter((r) => r.type === 'trait')).toHaveLength(data.traits.filter((t) => t.text.includes('Silenced')).length);
    expect(silenced.some((r) => r.id === 'trait:squelch' && r.type === 'trait')).toBe(true);
    expect(silenced.some((r) => r.id === 'spell:spell-lock')).toBe(true);
    expect(silenced.some((r) => r.id === 'artmod:silencedondamage')).toBe(true);
    expect(searchKeywords('fireball', data)[0]).toMatchObject({ type: 'spell', name: 'Fireball', id: 'spell:fireball' });
    expect(searchKeywords('fireball', data, { types: ['spell'] }).every((r) => r.type === 'spell')).toBe(true);
    expect(searchKeywords('   ', data)).toEqual([]);
    expect(searchKeywords('fireball', data, { limit: 2 })).toHaveLength(2);
    const magnetic = searchKeywords('magnetic', data).find((r) => r.id === 'gemprop:magnetic')!;
    expect(magnetic).toMatchObject({ type: 'property', subtype: 'gem', source: 'Game + Wiki' });
    expect(magnetic.description).toContain('15%');
    expect(searchKeywords('spell gem slots', data).find((r) => r.id === 'artmod:spellgemslots')).toMatchObject({
      type: 'property', subtype: 'artifact', description: 'Creature has additional Spell Gem slots.',
    });
    const longResult = silenced.find((r) => r.description.length > 220)!;
    expect(longResult.excerpt.length).toBeLessThan(longResult.description.length);
    expect(longResult.excerpt.startsWith('…') || longResult.excerpt.endsWith('…')).toBe(true);
    const limitedSilenced = searchKeywords('silenced', data, { limit: 50 });
    const grouped = groupKeywordResults(limitedSilenced);
    expect(grouped.map((g) => g.type)).toEqual([...new Set(limitedSilenced.map((r) => r.type))]);
    expect(grouped[0]!.type).toBe('status');
    expect(grouped.flatMap((g) => g.items)).toHaveLength(limitedSilenced.length);
    expect(keywordHighlightRanges('Silenced and silenced again', ['silenced'])).toEqual([{ start: 0, end: 8 }, { start: 13, end: 21 }]);
    expect(keywordHighlightRanges('', ['x'])).toEqual([]);
    expect(keywordHighlightRanges('abc', [])).toEqual([]);
  });

});

describe('spell filters, sorting and recommendations', () => {
  const spells = data.spells as Spell[];
  const byName = (name: string): Spell => {
    const spell = spells.find((s) => s.name === name);
    if (!spell) throw new Error(`Missing spell ${name}`);
    return spell;
  };
  const sampleNames = ['Fireball', 'Blastwave', 'Healing', 'Divine Aegis', 'Holy Armor', 'Heat Beam', 'Mutilate'];
  const sample = (): Spell[] => sampleNames.map(byName);

  it('exposes filter order, matches/combines facets and filters by query/class/selection', () => {
    expect(SPELL_ROLE_OPTIONS.map((o) => o.id)).toEqual([
      'damage', 'aoe', 'heal', 'buff', 'debuff', 'control', 'barrier', 'cleanse', 'dispel',
      'resurrect', 'stats', 'minions', 'timeline', 'extra-action', 'charges', 'arcane', 'kill',
    ]);
    expect(SPELL_FACET_GROUPS.map((g) => g.id)).toEqual(['role', 'targeting', 'coverage', 'source', 'charges', 'other']);
    expect(SPELL_COVERAGE_OPTIONS.map((o) => o.id)).toEqual(['exact', 'approx', 'unmodeled']);
    expect(SPELL_SORT_OPTIONS.map((o) => o.id)).toEqual(['recommended', 'name-asc', 'name-desc', 'damage-desc', 'damage-asc', 'charges-desc', 'charges-asc', 'new-desc', 'new-asc']);
    const fireball = spellFacts(byName('Fireball'));
    expect(spellMatchesFacetSelection(fireball, { role: ['damage', 'heal'] })).toBe(true);
    expect(spellMatchesFacetSelection(fireball, { role: ['damage'], coverage: ['exact'] })).toBe(true);
    expect(spellMatchesFacetSelection(fireball, { role: ['damage'], coverage: ['approx'] })).toBe(false);
    expect(spellMatchesFacetSelection(fireball, { targeting: ['all-enemies'] })).toBe(false);
    expect(spellMatchesFacetSelection(spellFacts(byName('Blastwave')), { targeting: ['all-enemies'], coverage: ['exact'] })).toBe(true);
    expect(spellMatchesFacetSelection(fireball, { role: ['nope'] })).toBe(true);
    const selection: SpellFacetSelection = { role: ['damage'] };
    const counts = spellFacetCounts(sample().slice(0, 4), selection);
    expect(counts.coverage).toEqual({ exact: 2, approx: 0, unmodeled: 0 });
    expect(counts.role).toMatchObject({ damage: 2, heal: 1, barrier: 1 });
    const baseCounts = spellFacetCounts(sample().slice(0, 4), selection, { base: (f) => f.klass === 'Life' });
    expect(baseCounts.role.heal).toBe(1);
    expect(baseCounts.role.damage).toBe(0);
    expect(filterSpells(spells, { query: 'fireball', selection: { role: ['damage'] } }).some((s) => s.name === 'Fireball')).toBe(true);
    expect(filterSpells(spells, { query: 'fireball', selection: { role: ['cleanse'] } }).some((s) => s.name === 'Fireball')).toBe(false);
    const lifeFire = filterSpells(spells, { query: 'fire', klass: 'Life' });
    expect(lifeFire.length).toBeGreaterThan(0);
    expect(lifeFire.every((s) => s.klass === 'Life')).toBe(true);
    expect(spellMatchesQuery(spellFacts(byName('Fireball')), 'burning')).toBe(true);
    expect(spellMatchesQuery(spellFacts(byName('Fireball')), 'definitelynotaspell')).toBe(false);
  });

  it('ranks recommendations excluding unmodeled by default and produces coverage/role badges', () => {
    const fireball = byName('Fireball');
    const divine = byName('Divine Aegis');
    const lycanthropy = byName('Lycanthropy');
    const ranked = rankSpellRecommendations([
      { spell: lycanthropy, score: 999, reason: 'should be excluded' },
      { spell: divine, score: 10, reason: 'approx pick' },
      { spell: fireball, score: 10, reason: 'exact pick' },
    ]);
    expect(ranked.map((r) => r.spell.name)).toEqual(['Fireball', 'Divine Aegis']);
    expect(ranked[0].exact).toBe(true);
    expect(ranked[1]).toMatchObject({ approx: true, reason: 'approx pick' });
    expect(ranked.every((r) => !spellFacts(r.spell).coverage.hasUnmodeled)).toBe(true);
    const limited = rankSpellRecommendations([{ spell: fireball, score: 1 }, { spell: divine, score: 2 }], { limit: 1 });
    expect(limited.map((r) => r.spell.name)).toEqual(['Divine Aegis']);
    const withUnmodeled = rankSpellRecommendations([{ spell: lycanthropy, score: 1 }], { includeUnmodeled: true });
    expect(withUnmodeled[0].spell.name).toBe('Lycanthropy');
    expect(spellCoverageBadge(spellFacts(fireball))).toMatchObject({ label: 'Exact', tone: 'success' });
    expect(spellCoverageBadge(spellFacts(divine))).toMatchObject({ label: 'Approx', tone: 'warning' });
    expect(spellCoverageBadge(spellFacts(lycanthropy))).toMatchObject({ label: 'Unmodeled', tone: 'danger' });
    expect(spellRoleBadges(spellFacts(fireball)).map((r) => r.label)).toEqual(expect.arrayContaining(['Damage', 'Debuff']));
  });
});
