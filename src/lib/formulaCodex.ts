/**
 * Formula ↔ Codex cross-link helpers (Workstream L).
 *
 * Formula entries use `formula:<entry id>` detail ids in the Codex Formulas tab. `How?`
 * affordances on Numbers, GemEditor and the personality selector link to the same entries.
 */
import {
  ALL_FORMULAS, FORMULA_GROUPS, formulaById,
  type FormulaEntry, type FormulaGroup, type FormulaReference,
} from '../data/formulas';
import type { AppData, DataIndexes } from './types';
import { referenceEntryById, referenceIdBuilders } from './referenceEntries';

export const FORMULA_DETAIL_PREFIX = 'formula:';

export function formulaEntryId(entryId: string): string {
  return `${FORMULA_DETAIL_PREFIX}${entryId}`;
}

/** Strip the `formula:` prefix when present. */
export function formulaEntryKey(refId: string): string {
  const raw = String(refId ?? '');
  return raw.startsWith(FORMULA_DETAIL_PREFIX) ? raw.slice(FORMULA_DETAIL_PREFIX.length) : raw;
}

export function formulaByDetailId(refId: string): FormulaEntry | null {
  return formulaById(formulaEntryKey(refId));
}

export function formulaGroupFor(entryId: string): FormulaGroup | null {
  const key = formulaEntryKey(entryId);
  return FORMULA_GROUPS.find((group) => group.entries.some((entry) => entry.id === key)) ?? null;
}

/** Shareable in-app Codex link for a formula entry (`#/codex?tab=formulas&…`). */
export function formulaCodexHref(entryId: string): string {
  const id = formulaEntryId(entryId);
  return `#/codex?tab=formulas&entryTab=formulas&entry=${encodeURIComponent(id)}`;
}

export type FormulaCrossLinkTab = 'creatures' | 'traits' | 'perks' | 'artifacts' | 'reference';

export interface FormulaCrossLink {
  tab: FormulaCrossLinkTab;
  id: string;
}

/**
 * Resolve a formula reference to an existing Codex entry when the referenced record is in
 * the loaded snapshot. Non-linkable references (game text keys, rules, constants,
 * assumptions, source paths) return null.
 */
export function formulaReferenceLink(
  ref: FormulaReference,
  data: Pick<AppData, 'reference'>,
  index: Pick<DataIndexes, 'creatureById' | 'traitById' | 'perkById' | 'artModById'>,
): FormulaCrossLink | null {
  switch (ref.kind) {
    case 'creature':
      return index.creatureById.has(ref.id) ? { tab: 'creatures', id: ref.id } : null;
    case 'trait':
      return index.traitById.has(ref.id) ? { tab: 'traits', id: ref.id } : null;
    case 'perk':
      return index.perkById.has(ref.id) ? { tab: 'perks', id: ref.id } : null;
    case 'mod':
      return index.artModById.has(ref.id) ? { tab: 'artifacts', id: ref.id } : null;
    case 'status': {
      const status = (data.reference.statuses ?? []).find((row) => row.id === ref.id);
      if (!status) return null;
      const id = referenceIdBuilders.status(status.name);
      return referenceEntryById(data.reference, id) ? { tab: 'reference', id } : null;
    }
    default:
      return null;
  }
}

const REFERENCE_KIND_LABELS: Record<FormulaReference['kind'], string> = {
  constant: 'Constant',
  assumption: 'Assumption',
  rule: 'Rule',
  perk: 'Perk',
  trait: 'Trait',
  mod: 'Artifact property',
  creature: 'Creature',
  status: 'Status',
  gameText: 'Game text',
  source: 'Source',
};

export function formulaReferenceKindLabel(kind: FormulaReference['kind']): string {
  return REFERENCE_KIND_LABELS[kind] ?? kind;
}

/** Ordered entry ids for prev/next navigation in the Codex rail. */
export function allFormulaDetailIds(): string[] {
  return ALL_FORMULAS.map((entry) => formulaEntryId(entry.id));
}
