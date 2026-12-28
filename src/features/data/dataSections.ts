/* Canonical sections for the Data section folded into the Codex.
   Every overview table and every explorer category is addressable via `dataSection`,
   so the Data page works as a master-detail list and old `/data` bookmarks redirect. */
import { EXPLORER_CATEGORIES, type ExplorerCategoryId, type ExplorerFilterCategory } from './explorer';

export const DATA_OVERVIEW_SECTIONS = [
  { id: 'overview', label: 'Trust summary', kicker: 'Overview', meta: '6 tiles' },
  { id: 'coverage', label: 'Coverage by record type', kicker: 'Overview', meta: 'Source split' },
  { id: 'sources', label: 'How sources are counted', kicker: 'Overview', meta: 'Game / Wiki / Unknown' },
  { id: 'matches', label: 'Game-file text matches', kicker: 'Validation', meta: 'Text match checks' },
  { id: 'gaps', label: 'Open gaps', kicker: 'Validation', meta: 'Tracked gaps' },
  { id: 'rules', label: 'System rules & footnotes', kicker: 'Rules', meta: 'Ruleset 2.0' },
  { id: 'registry', label: 'Where the data comes from', kicker: 'Provenance', meta: 'Source registry' },
  { id: 'shared', label: 'Shared builds', kicker: 'Provenance', meta: 'Approved only' },
  { id: 'snapshot', label: 'Snapshot details', kicker: 'Provenance', meta: 'Notes & tables' },
] as const;

export type DataOverviewSectionId = (typeof DATA_OVERVIEW_SECTIONS)[number]['id'];
export type DataExplorerSectionId = `explorer:${ExplorerFilterCategory}`;
export type DataSectionId = DataOverviewSectionId | DataExplorerSectionId;
export type DataViewId = 'overview' | 'explorer';

const OVERVIEW_IDS = new Set<string>(DATA_OVERVIEW_SECTIONS.map((section) => section.id));
const EXPLORER_IDS = new Set<string>(['all', ...EXPLORER_CATEGORIES.map((category) => category.id)]);

export function isDataOverviewSectionId(value: string | null | undefined): value is DataOverviewSectionId {
  return value != null && OVERVIEW_IDS.has(value);
}

export function explorerSectionForCategory(category: ExplorerFilterCategory): DataExplorerSectionId {
  return `explorer:${category}`;
}

export function isDataSectionId(value: string | null | undefined): value is DataSectionId {
  if (!value) return false;
  if (OVERVIEW_IDS.has(value)) return true;
  if (value.startsWith('explorer:')) return EXPLORER_IDS.has(value.slice('explorer:'.length));
  return false;
}

export function defaultDataSection(dataView: DataViewId): DataSectionId {
  return dataView === 'overview' ? 'overview' : explorerSectionForCategory('all');
}

export function dataSectionToView(section: DataSectionId): DataViewId {
  return section.startsWith('explorer:') ? 'explorer' : 'overview';
}

export function explorerCategoryForSection(section: DataSectionId): ExplorerCategoryId | 'all' | null {
  if (!section.startsWith('explorer:')) return null;
  const id = section.slice('explorer:'.length) as ExplorerFilterCategory;
  return EXPLORER_IDS.has(id) ? id : null;
}

/**
 * Resolve a stored `dataSection` with the `dataView` fallback. Existing bookmarks that
 * only carry `dataView=overview` or `dataView=explorer` (or no view at all) keep their
 * former landing section.
 */
export function parseDataSection(rawSection: string | null | undefined, rawView: string | null | undefined): {
  dataView: DataViewId;
  dataSection: DataSectionId;
} {
  if (isDataSectionId(rawSection)) {
    return { dataView: dataSectionToView(rawSection), dataSection: rawSection };
  }
  const dataView: DataViewId = rawView === 'overview' ? 'overview' : 'explorer';
  return { dataView, dataSection: defaultDataSection(dataView) };
}

/** Legacy `/data` (and `/data?dataView=overview`) redirect keeps query params and opens Codex Data. */
export function dataRedirectTarget(search: string): string {
  const params = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  params.set('tab', 'data');
  const query = params.toString();
  return query ? `/codex?${query}` : '/codex?tab=data';
}
