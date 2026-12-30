import { useMemo } from 'react';
import type { AppData, DataIndexes, PickerItem, SourceClaim } from '../../lib/types';
import { hasGameIcon } from '../../lib/gameIcons';
import {
  creatureThemeIds,
  creatureThemeTokens,
  gemPropFamily,
  gemPropFamilyRank,
  type PickerRowItem,
} from '../../lib/pickerUtils';
import { spellPickerItem } from './spellPicker';
import { buildCreatureSearchIndex } from '../../lib/pickerUtils';
import type { CreatureSearchIndex } from '../../lib/pickerUtils';
import { gemPropertyDescription } from '../../data/propertyDescriptions';

/** Searchable text built from an item's source claims: kinds, labels, locations and costs. */
function claimSearch(claims: SourceClaim[] | undefined): string {
  if (!claims?.length) return '';
  return claims.map((c) => `${c.kind} ${c.label} ${c.location ?? ''} ${c.cost ?? ''}`).join(' ');
}

function isUnknownMaterial(name: string | null | undefined): boolean {
  return !name || /not documented/i.test(name);
}

export interface PickerItemSets {
  creatures: PickerItem[];
  traits: PickerItem[];
  spells: PickerItem[];
  statMods: PickerItem[];
  trickMods: PickerItem[];
  gemProps: PickerItem[];
}

/**
 * Pure builder for every shared Picker item array. Exported for tests; components use
 * `usePickerItemSets` so the mapping happens once per data snapshot.
 */
export function buildPickerItemSets(data: AppData, index: DataIndexes): PickerItemSets {
  const creatures: PickerRowItem[] = data.creatures.map((c) => {
    const trait = index.traitById.get(c.traitId);
    const familyLine = c.family === c.race ? c.family : `${c.family} · ${c.race}`;
    const badges: NonNullable<PickerItem['badges']> = [];
    if (c.isNew2_0) badges.push({ label: '2.0', tone: 'gold' });
    if (!c.hasStats || !c.baseStats) badges.push({ label: 'No stats', tone: 'neutral' });
    // Theme tokens power the picker's archetype dropdown without re-scanning trait text.
    const themes = creatureThemeIds(`${c.traitName ?? ''} ${trait?.text ?? ''}`, c);
    const traitText = trait?.text ?? '';
    return {
      id: c.id,
      title: c.name,
      subtitle: `${c.klass || 'Unknown class'} · ${familyLine}`,
      description: `Innate: ${c.traitName}${trait ? ` — ${trait.text}` : ''}`,
      descriptionTitle: c.traitName || undefined,
      descriptionText: traitText || undefined,
      sprite: c.sprite ?? null,
      badges: badges.length ? badges : undefined,
      accent: c.klass || undefined,
      group: c.klass || 'Other',
      claims: c.acquisition,
      searchText: [
        c.traitName,
        traitText,
        trait?.materialName ?? c.materialName,
        c.family,
        c.race,
        c.klass,
        c.isNew2_0 ? '2.0 new' : '',
        claimSearch(c.acquisition),
        creatureThemeTokens(themes),
      ].filter(Boolean).join(' '),
    };
  });

  const traits: PickerRowItem[] = data.traits.map((t) => ({
    id: t.id,
    title: t.name,
    subtitle: `${t.creature || 'Unknown creature'} · material: ${t.materialName || 'not documented'}`,
    description: t.text,
    descriptionText: t.text,
    icon: hasGameIcon('material', t.materialName) ? { kind: 'material', id: t.materialName } : undefined,
    badges: t.doesNotStack ? [{ label: 'No-stack', tone: 'warning' }] : undefined,
    accent: t.class || undefined,
    group: t.class || 'Other',
    claims: t.acquisition,
    searchText: `${t.name} ${t.text} ${t.creature} ${t.materialName} ${t.family} ${t.class} ${claimSearch(t.acquisition)}`,
  }));

  const spells: PickerRowItem[] = data.spells.map((s) => spellPickerItem(s));

  const statMods: PickerRowItem[] = [];
  const trickMods: PickerRowItem[] = [];
  for (const m of data.artifactMods) {
    if (m.category === 'stat') {
      statMods.push({
        id: m.id,
        title: m.name,
        subtitle: `Stat Amber · ${m.stats.join(' / ')}`,
        description: m.text,
        descriptionText: m.text,
        icon: m.stats[0] && hasGameIcon('stat', m.stats[0]) ? { kind: 'stat', id: m.stats[0] } : undefined,
        group: 'Stat materials',
        claims: m.acquisition,
        searchText: `${m.name} ${m.text} ${m.key} ${m.materialName} ${m.stats.join(' ')} ${m.slotType} ${claimSearch(m.acquisition)}`,
      });
    } else if (m.category === 'trick') {
      trickMods.push({
        id: m.id,
        title: m.name,
        subtitle: m.materialName || 'Material not documented',
        description: m.text,
        descriptionText: m.text,
        icon: hasGameIcon('material', m.materialName) ? { kind: 'material', id: m.materialName } : undefined,
        badges: m.key === 'SPELLGEMSLOTS' ? [{ label: '+1 gem slot', tone: 'gold' }] : undefined,
        group: 'Trick materials',
        claims: m.acquisition,
        searchText: `${m.name} ${m.text} ${m.key} ${m.materialName} ${m.slotType} ${claimSearch(m.acquisition)}`,
      });
    }
  }

  // Gem properties: grouped into families so the 28 rows stay scannable and the
  // jewel/god + effect text travel with every row (names alone are ambiguous).
  const gemProps: PickerRowItem[] = [...data.gemProps]
    .map((p) => ({ prop: p, family: gemPropFamily(p) }))
    .sort((a, b) => gemPropFamilyRank(a.family) - gemPropFamilyRank(b.family)
      || a.prop.name.localeCompare(b.prop.name)
      || a.prop.id.localeCompare(b.prop.id))
    .map(({ prop: p, family }) => {
      const jewel = isUnknownMaterial(p.materialName) ? 'Jewel not documented' : p.materialName;
      const god = p.god ? `God: ${p.god}` : 'God not documented';
      /* Full game description (verbatim from codex.json) instead of the bare keyword roll line. */
      const effectText = gemPropertyDescription(p).text;
      return {
        id: p.id,
        title: p.name,
        subtitle: `Jewel: ${jewel} · ${god}`,
        description: effectText,
        descriptionText: effectText,
        icon: hasGameIcon('material', p.materialName) ? { kind: 'material', id: p.materialName } : undefined,
        badges: isUnknownMaterial(p.materialName) ? [{ label: 'Unknown jewel', tone: 'neutral' }] : undefined,
        group: family,
        claims: p.acquisition,
        searchText: `${p.name} ${effectText} ${p.text} ${p.materialName} ${p.god} ${p.key} ${family} ${claimSearch(p.acquisition)}`,
      };
    });

  return { creatures, traits, spells, statMods, trickMods, gemProps };
}

const EMPTY_PICKER_ITEM_SETS: PickerItemSets = {
  creatures: [],
  traits: [],
  spells: [],
  statMods: [],
  trickMods: [],
  gemProps: [],
};

const pickerSetsCache = new WeakMap<AppData, { index: DataIndexes; value: PickerItemSets }>();

/** Cached PickerItem sets per data snapshot (module-level so picker open/close stays cheap). */
export function getPickerItemSets(data: AppData, index: DataIndexes): PickerItemSets {
  const hit = pickerSetsCache.get(data);
  if (hit && hit.index === index) return hit.value;
  const value = buildPickerItemSets(data, index);
  pickerSetsCache.set(data, { index, value });
  return value;
}

/**
 * Memoized PickerItem arrays for every shared Picker on the workbench.
 * Built once per data snapshot, and only when a picker is actually open (`enabled`),
 * so the initial Sheet render does not map thousands of picker rows.
 */
export function usePickerItemSets(data: AppData, index: DataIndexes, enabled = true): PickerItemSets {
  return useMemo<PickerItemSets>(
    () => (enabled ? getPickerItemSets(data, index) : EMPTY_PICKER_ITEM_SETS),
    [data, index, enabled],
  );
}

// The creature search index is heavy to normalize (1,362 rows): build once per data snapshot
// and reuse across picker open/close and slot switches (module-level WeakMap cache).
const creatureIndexCache = new WeakMap<AppData, { index: DataIndexes; value: CreatureSearchIndex }>();
const EMPTY_CREATURE_SEARCH_INDEX: CreatureSearchIndex = {
  entries: [],
  byId: new Map(),
  classes: [],
  families: [],
  races: [],
  sources: [],
};

export function getCreatureSearchIndex(data: AppData, index: DataIndexes): CreatureSearchIndex {
  const hit = creatureIndexCache.get(data);
  if (hit && hit.index === index) return hit.value;
  const value = buildCreatureSearchIndex(data, index);
  creatureIndexCache.set(data, { index, value });
  return value;
}

/** Memoized creature search index for the docked creature/fusion picker (lazy when closed). */
export function useCreatureSearchIndex(data: AppData, index: DataIndexes, enabled = true): CreatureSearchIndex {
  return useMemo<CreatureSearchIndex>(
    () => (enabled ? getCreatureSearchIndex(data, index) : EMPTY_CREATURE_SEARCH_INDEX),
    [data, index, enabled],
  );
}
