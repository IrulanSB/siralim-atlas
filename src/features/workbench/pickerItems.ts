import { useMemo } from 'react';
import type { AppData, DataIndexes, PickerItem, SourceClaim } from '../../lib/types';
import { creatureThemeIds, creatureThemeTokens, gemPropFamily, gemPropFamilyRank } from '../../lib/pickerUtils';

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
 * Memoized PickerItem arrays for every shared Picker on the workbench.
 * Built once per data snapshot, so opening a picker never re-maps thousands of rows.
 */
export function usePickerItemSets(data: AppData, index: DataIndexes): PickerItemSets {
  return useMemo<PickerItemSets>(() => {
    const creatures: PickerItem[] = data.creatures.map((c) => {
      const trait = index.traitById.get(c.traitId);
      const familyLine = c.family === c.race ? c.family : `${c.family} · ${c.race}`;
      const badges: NonNullable<PickerItem['badges']> = [];
      if (c.isNew2_0) badges.push({ label: '2.0', tone: 'gold' });
      if (!c.hasStats || !c.baseStats) badges.push({ label: 'No stats', tone: 'neutral' });
      // Theme tokens power the picker's archetype dropdown without re-scanning trait text.
      const themes = creatureThemeIds(`${c.traitName ?? ''} ${trait?.text ?? ''}`, c);
      return {
        id: c.id,
        title: c.name,
        subtitle: `${c.klass || 'Unknown class'} · ${familyLine}`,
        description: `Innate: ${c.traitName}${trait ? ` — ${trait.text}` : ''}`,
        badges: badges.length ? badges : undefined,
        accent: c.klass || undefined,
        group: c.klass || 'Other',
        searchText: `${c.traitName} ${trait?.materialName ?? c.materialName} ${c.family} ${c.race} ${c.isNew2_0 ? '2.0 new' : ''} ${claimSearch(c.acquisition)} ${creatureThemeTokens(themes)}`,
      };
    });

    const traits: PickerItem[] = data.traits.map((t) => ({
      id: t.id,
      title: t.name,
      subtitle: `${t.creature || 'Unknown creature'} · material: ${t.materialName || 'not documented'}`,
      description: t.text,
      badges: t.doesNotStack ? [{ label: 'No-stack', tone: 'warning' }] : undefined,
      accent: t.class || undefined,
      group: t.class || 'Other',
      searchText: `${t.creature} ${t.materialName} ${t.family} ${t.class} ${claimSearch(t.acquisition)}`,
    }));

    const spells: PickerItem[] = data.spells.map((s) => ({
      id: s.id,
      title: s.name,
      subtitle: `${s.klass || 'Unknown class'} · ${s.charges ?? '?'} charges`,
      description: s.text,
      badges: s.isNew2_0 ? [{ label: '2.0', tone: 'gold' }] : undefined,
      accent: s.klass || undefined,
      group: s.klass || 'Other',
      searchText: `${s.klass} ${claimSearch(s.acquisition)} ${s.isNew2_0 ? '2.0 new' : ''}`,
    }));

    const statMods: PickerItem[] = [];
    const trickMods: PickerItem[] = [];
    for (const m of data.artifactMods) {
      if (m.category === 'stat') {
        statMods.push({
          id: m.id,
          title: m.name,
          subtitle: `Stat Amber · ${m.stats.join(' / ')}`,
          description: m.text,
          group: 'Stat materials',
          searchText: `${m.key} ${m.materialName} ${m.stats.join(' ')} ${m.slotType} ${claimSearch(m.acquisition)}`,
        });
      } else if (m.category === 'trick') {
        trickMods.push({
          id: m.id,
          title: m.name,
          subtitle: m.materialName || 'Material not documented',
          description: m.text,
          badges: m.key === 'SPELLGEMSLOTS' ? [{ label: '+1 gem slot', tone: 'gold' }] : undefined,
          group: 'Trick materials',
          searchText: `${m.key} ${m.materialName} ${m.slotType} ${claimSearch(m.acquisition)}`,
        });
      }
    }

    // Gem properties: grouped into families so the 28 rows stay scannable and the
    // jewel/god + effect text travel with every row (names alone are ambiguous).
    const gemProps: PickerItem[] = [...data.gemProps]
      .map((p) => ({ prop: p, family: gemPropFamily(p) }))
      .sort((a, b) => gemPropFamilyRank(a.family) - gemPropFamilyRank(b.family)
        || a.prop.name.localeCompare(b.prop.name)
        || a.prop.id.localeCompare(b.prop.id))
      .map(({ prop: p, family }) => {
        const jewel = isUnknownMaterial(p.materialName) ? 'Jewel not documented' : p.materialName;
        const god = p.god ? `God: ${p.god}` : 'God not documented';
        return {
          id: p.id,
          title: p.name,
          subtitle: `Jewel: ${jewel} · ${god}`,
          description: p.text || p.name,
          badges: isUnknownMaterial(p.materialName) ? [{ label: 'Unknown jewel', tone: 'neutral' }] : undefined,
          group: family,
          searchText: `${p.materialName} ${p.god} ${p.key} ${family} ${claimSearch(p.acquisition)}`,
        };
      });

    return { creatures, traits, spells, statMods, trickMods, gemProps };
  }, [data, index]);
}
