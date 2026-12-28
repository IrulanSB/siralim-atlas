/**
 * Keyword search overlay wiring helpers (Workstream L).
 *
 * Pure logic for the in-context keyword overlay: which result types can be inserted into a
 * MacroBuilder parameter and how a result maps to the stored macro parameter value.
 */
import type { MacroParamKindId } from '../data/macroReference';
import type { KeywordResultType, KeywordSearchResult } from './keywordSearch';
import type { AppData } from './types';

/** Keyword result types that can be inserted into a macro parameter kind (null = browse only). */
export function keywordInsertTypes(kind: MacroParamKindId | null | undefined): readonly KeywordResultType[] | null {
  switch (kind) {
    case 'trait': return ['trait'];
    case 'spell': return ['spell'];
    case 'buff':
    case 'debuff': return ['status'];
    default: return null;
  }
}

/** For status results, the glossary kind ('buff' | 'debuff'); null for non-statuses. */
export function keywordStatusKind(result: KeywordSearchResult): 'buff' | 'debuff' | null {
  if (result.type !== 'status') return null;
  const token = result.subtitle.split('·')[0]?.trim().toLowerCase();
  return token === 'buff' || token === 'debuff' ? token : null;
}

/** Filter keyword results to those a macro parameter kind can accept. */
export function keywordResultsForInsert(
  results: readonly KeywordSearchResult[],
  kind: MacroParamKindId | null | undefined,
): KeywordSearchResult[] {
  const types = keywordInsertTypes(kind);
  if (!types) return [];
  if (kind === 'buff' || kind === 'debuff') {
    return results.filter((result) => result.type === 'status' && keywordStatusKind(result) === kind);
  }
  return results.filter((result) => types.includes(result.type));
}

/**
 * Map a keyword result to the macro parameter value for `kind` (trait/spell id, or the
 * reference status id like `debuff:silenced` for buff/debuff params). Returns null when
 * the result is not valid for that parameter kind.
 */
export function keywordInsertValue(
  result: KeywordSearchResult,
  kind: MacroParamKindId | null | undefined,
  data: Pick<AppData, 'reference'>,
): string | null {
  if (kind === 'trait' && result.type === 'trait') return result.id;
  if (kind === 'spell' && result.type === 'spell') return result.id;
  if ((kind === 'buff' || kind === 'debuff') && result.type === 'status') {
    if (keywordStatusKind(result) !== kind) return null;
    const wanted = result.name.trim().toLowerCase();
    const status = (data.reference.statuses ?? []).find((row) => (
      row.kind.toLowerCase() === kind && row.name.trim().toLowerCase() === wanted
    ));
    return status ? status.id : null;
  }
  return null;
}
