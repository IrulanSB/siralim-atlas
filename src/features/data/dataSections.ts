/* Canonical sections for the public Data explorer folded into the Codex.
   Only explorer categories are addressable publicly; legacy overview views and
   overview section ids alias to the explorer's All indexed records landing. */
import { EXPLORER_CATEGORIES, type ExplorerCategoryId, type ExplorerFilterCategory } from './explorer';

/* Legacy overview ids (kept for URL alias detection only; never rendered publicly). */
const LEGACY_OVERVIEW_SECTION_IDS = new Set<string>([
  'overview', 'coverage', 'sources', 'matches', 'gaps', 'rules', 'registry', 'shared', 'snapshot',
]);
export type DataOverviewSectionId =
  | 'overview' | 'coverage' | 'sources' | 'matches' | 'gaps' | 'rules' | 'registry' | 'shared' | 'snapshot';

export type DataExplorerSectionId = `explorer:${ExplorerFilterCategory}`;
export type DataSectionId = DataExplorerSectionId;
export type DataViewId = 'explorer';

const EXPLORER_IDS = new Set<string>(['all', ...EXPLORER_CATEGORIES.map((category) => category.id)]);

export function isLegacyOverviewSectionId(value: string | null | undefined): boolean {
  return value != null && LEGACY_OVERVIEW_SECTION_IDS.has(value);
}

export function explorerSectionForCategory(category: ExplorerFilterCategory): DataExplorerSectionId {
  return `explorer:${category}`;
}

export function isDataSectionId(value: string | null | undefined): value is DataSectionId {
  if (!value || !value.startsWith('explorer:')) return false;
  return EXPLORER_IDS.has(value.slice('explorer:'.length));
}

/** Only the explorer exists publicly; every view lands on All indexed records. */
export function defaultDataSection(_dataView?: DataViewId | string | null): DataSectionId {
  return explorerSectionForCategory('all');
}

export function explorerCategoryForSection(section: DataSectionId): ExplorerCategoryId | 'all' | null {
  if (!section.startsWith('explorer:')) return null;
  const id = section.slice('explorer:'.length) as ExplorerFilterCategory;
  return EXPLORER_IDS.has(id) ? id : null;
}

/**
 * Resolve a stored `dataSection` with the `dataView` fallback. Legacy
 * `dataView=overview` and overview `dataSection` bookmarks alias to explorer:all.
 */
export function parseDataSection(rawSection: string | null | undefined, rawView: string | null | undefined): {
  dataView: DataViewId;
  dataSection: DataSectionId;
} {
  if (isDataSectionId(rawSection)) {
    return { dataView: 'explorer', dataSection: rawSection };
  }
  if (rawView === 'overview' || isLegacyOverviewSectionId(rawSection)) {
    return { dataView: 'explorer', dataSection: explorerSectionForCategory('all') };
  }
  return { dataView: 'explorer', dataSection: explorerSectionForCategory('all') };
}

/** Legacy `/data` (and `/data?dataView=overview`) redirect keeps query params and opens Codex Data explorer. */
export function dataRedirectTarget(search: string): string {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  params.set('tab', 'data');
  const parsed = parseDataSection(params.get('dataSection'), params.get('dataView'));
  params.delete('dataView');
  params.delete('dataSection');
  if (parsed.dataSection !== explorerSectionForCategory('all')) params.set('dataSection', parsed.dataSection);
  const query = params.toString();
  return query ? `/codex?${query}` : '/codex?tab=data';
}
