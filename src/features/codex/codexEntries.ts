/* Pure entry lookup + route helpers shared by the Codex detail rail and coverage tests.
   Every entity type in the committed data must resolve here, and every route must
   round-trip through parseCodexUrl so deep links open the same entry. */
import type { AppData, DataIndexes } from '../../lib/types';
import { resolveGlossaryEntry } from '../../data/glossary';
import { referenceEntryById } from '../../lib/referenceEntries';
import { formulaByDetailId, formulaGroupFor } from '../../lib/formulaCodex';
import { codexTabForDetailTab, type DetailRef, type DetailTab } from './codexUtils';

export interface CodexEntrySummary {
  tab: DetailTab;
  id: string;
  title: string;
  subtitle: string;
}

export function resolveCodexEntrySummary(
  ref: DetailRef | null | undefined,
  data: AppData,
  index: DataIndexes,
): CodexEntrySummary | null {
  if (!ref) return null;
  const base = { tab: ref.tab, id: ref.id };
  switch (ref.tab) {
    case 'creatures': {
      const item = index.creatureById.get(ref.id);
      return item ? { ...base, title: item.name, subtitle: 'Creature' } : null;
    }
    case 'traits': {
      const item = index.traitById.get(ref.id);
      return item ? { ...base, title: item.name, subtitle: 'Trait' } : null;
    }
    case 'spells': {
      const item = index.spellById.get(ref.id);
      return item ? { ...base, title: item.name, subtitle: 'Spell' } : null;
    }
    case 'artifacts': {
      const item = index.artModById.get(ref.id);
      return item ? { ...base, title: item.name, subtitle: 'Artifact property' } : null;
    }
    case 'gems': {
      const item = index.gemPropById.get(ref.id);
      return item ? { ...base, title: item.name, subtitle: 'Gem property' } : null;
    }
    case 'relics': {
      const item = index.relicById.get(ref.id);
      return item ? { ...base, title: item.name, subtitle: 'Relic' } : null;
    }
    case 'specs': {
      const item = index.specById.get(ref.id);
      return item ? { ...base, title: item.name, subtitle: 'Specialization' } : null;
    }
    case 'perks': {
      const item = index.perkById.get(ref.id);
      return item ? { ...base, title: item.name, subtitle: `Perk · ${item.specName}` } : null;
    }
    case 'cards': {
      const item = index.cardById.get(ref.id);
      return item ? { ...base, title: item.family, subtitle: 'Card set' } : null;
    }
    case 'ingredients': {
      const item = index.materialById.get(ref.id);
      return item ? { ...base, title: item.name, subtitle: 'Trait material' } : null;
    }
    case 'scenarios': {
      const item = index.scenarioById.get(ref.id);
      return item ? { ...base, title: item.name, subtitle: 'Scenario' } : null;
    }
    case 'terms': {
      const entry = resolveGlossaryEntry(ref.id);
      return entry ? { ...base, title: entry.title, subtitle: `Glossary · ${entry.kind}` } : null;
    }
    case 'reference': {
      const entry = referenceEntryById(data.reference, ref.id);
      return entry ? { ...base, title: entry.name, subtitle: entry.sectionLabel } : null;
    }
    case 'formulas': {
      const entry = formulaByDetailId(ref.id);
      const group = entry ? formulaGroupFor(entry.id) : null;
      return entry ? { ...base, title: entry.title, subtitle: `Formula · ${group?.title ?? 'Formulas'}` } : null;
    }
    default:
      return null;
  }
}

/** Shareable in-app route for an entry (hosting Codex tab + explicit entryTab/entry). */
export function codexEntryRoute(ref: DetailRef): string {
  const params = new URLSearchParams();
  params.set('tab', codexTabForDetailTab(ref.tab));
  params.set('entryTab', ref.tab);
  params.set('entry', ref.id);
  return `/codex?${params.toString()}`;
}

export function codexEntryHash(ref: DetailRef): string {
  return `#${codexEntryRoute(ref)}`;
}
