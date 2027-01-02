import { useEffect, useDeferredValue, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  BookOpen, Database, Dna, ExternalLink, FlaskConical, Gem, Hammer, Layers, Map as MapIcon, Search, Shield,
  Sparkles, Star, Wand2, X,
} from 'lucide-react';
import type { AppData } from '../../lib/types';
import { CreatureSprite } from '../../components/ui';
import { SourceBadge } from '../../components/SourceCard';
import { GameIcon } from '../../components/GameIcon';
import { Chip, EmptyDiorama, TraitBlock } from '../../components/obsidian';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuDelegation,
} from '../../components/ContextMenu';
import { formatNumber } from '../../lib/format';
import { highlightText } from '../../lib/searchText';
import { renderStatusText } from '../../lib/statusText';
import { copyTextToClipboard } from '../../lib/submissions';
import {
  EXPLORER_CATEGORY_LABELS, EXPLORER_SORT_OPTIONS, buildExplorerRecords, explorerCategoryCounts,
  explorerReferenceCounts, explorerSourceCounts, explorerSourceFilterLabel,
  filterExplorerRecords, normalizeExplorerSort, parseExplorerSort, toggleExplorerSort,
  type ExplorerCategoryId, type ExplorerFilterCategory, type ExplorerRecord, type ExplorerSortColumn,
  type ExplorerSortId, type ExplorerSourceFilter,
} from './explorer';

const PAGE_SIZE = 50;

const CATEGORY_ICONS: Record<ExplorerCategoryId, typeof Database> = {
  creatures: Star,
  traits: Dna,
  materials: FlaskConical,
  spells: Wand2,
  specs: Shield,
  perks: Sparkles,
  relics: Gem,
  cards: Layers,
  artifactMods: Hammer,
  gemProps: Sparkles,
  scenarios: MapIcon,
  reference: BookOpen,
};

const SOURCE_FILTERS: ReadonlyArray<{ id: ExplorerSourceFilter; label: string }> = [
  { id: 'all', label: 'All sources' },
  { id: 'game', label: 'Game' },
  { id: 'wiki', label: 'Wiki' },
  { id: 'both', label: 'Game + Wiki' },
];

function SourceCell({ record, small = false }: { record: ExplorerRecord; small?: boolean }) {
  if (record.sourceTone === 'unknown') {
    return <span className="data-ex-source-none">Not documented</span>;
  }
  return <SourceBadge source={record.source} small={small} />;
}

function RecordGlyph({ record }: { record: ExplorerRecord }) {
  if (record.category === 'creatures') {
    return (
      <span className="data-ex-glyph data-ex-glyph-sprite">
        <CreatureSprite name={record.name} sprite={record.sprite} klass={record.klass} size="xs" />
      </span>
    );
  }
  if (record.icon) {
    return (
      <span className="data-ex-glyph">
        <GameIcon kind={record.icon.kind} id={record.icon.id} size={22} label={record.name} />
      </span>
    );
  }
  const Glyph = CATEGORY_ICONS[record.category] ?? Database;
  return (
    <span className="data-ex-glyph data-ex-glyph-fallback" aria-hidden="true">
      <Glyph size={15} />
    </span>
  );
}

/** In-place record detail rendered in the Data explorer's right rail (never a modal overlay). */
function RecordDetailPanel({
  record, query, onClose,
}: {
  record: ExplorerRecord;
  query: string;
  onClose: () => void;
}) {
  return (
    <div className="data-record-panel" data-record-key={record.key}>
      <header className="data-drawer-head data-record-head">
        <div className="data-drawer-top">
          <span className="obs-kicker">{record.categoryLabel}{record.scenario ? ` · ${record.scenario.categoryLabel}` : ''}</span>
          <button
            type="button"
            className="data-drawer-close"
            onClick={onClose}
            aria-label="Clear selected record"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className="data-drawer-title-row">
          <RecordGlyph record={record} />
          <div className="data-drawer-title-text">
            <h2 id="data-record-title">{highlightText(record.name, query)}</h2>
            <p className="data-drawer-sub">{highlightText(record.subtitle, query)}</p>
          </div>
        </div>
        <div className="data-drawer-badges">
          <SourceCell record={record} />
          {record.badges.map((badge) => (
            <span className="data-ex-badge" key={badge}>{badge}</span>
          ))}
        </div>
      </header>

      <div className="data-drawer-body data-record-body">
        {record.text && (
          <TraitBlock
            kicker={record.category === 'traits' ? 'Trait text' : record.category === 'scenarios' ? 'Scenario description' : record.category === 'gemProps' ? 'Effect' : 'Rules text'}
            name={record.name}
            text={record.category === 'traits' || record.category === 'spells' || record.category === 'perks' || record.category === 'specs' || record.category === 'artifactMods' || record.category === 'gemProps' || record.category === 'reference'
              ? renderStatusText(record.text, { iconSize: 16 })
              : record.text}
            klass={record.klass}
          >
            {record.sourceTone !== 'unknown' && <SourceBadge source={record.source} small />}
          </TraitBlock>
        )}

        {record.details.length > 0 && (
          <section className="data-drawer-section" aria-label="Record fields">
            <h3 className="data-drawer-section-title">Fields</h3>
            <dl className="data-detail-grid">
              {record.details.map((field) => (
                <div className="data-detail-row" key={field.label}>
                  <dt>{field.label}</dt>
                  <dd>{field.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        {record.claims.length > 0 && (
          <section className="data-drawer-section" aria-label="Sources and acquisition">
            <h3 className="data-drawer-section-title">Sources &amp; acquisition</h3>
            <ul className="data-claim-list">
              {record.claims.map((claim, index) => (
                <li className="data-claim-item" key={`${claim.label}-${index}`}>
                  <div className="data-claim-head">
                    <strong>{claim.label}</strong>
                    <SourceBadge source={claim.source} small />
                  </div>
                  {claim.detail && <p className="data-claim-detail">{claim.detail}</p>}
                  {claim.meta && <p className="data-claim-meta">{claim.meta}</p>}
                  {claim.url && (
                    <a href={claim.url} target="_blank" rel="noopener noreferrer" className="data-claim-link">
                      {claim.url.replace(/^https?:\/\//, '').split('/')[0]}
                      <ExternalLink size={11} aria-hidden="true" />
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="data-drawer-actions">
          {record.codexHref && (
            <Link to={record.codexHref} className="btn btn-sm btn-gold">
              <BookOpen size={13} aria-hidden="true" /> Open in Codex
            </Link>
          )}
          <span className="data-drawer-shard">Record id · <code>{record.refId}</code></span>
        </div>
      </div>
    </div>
  );
}

export interface DataExplorerProps {
  data: AppData;
  /** Controlled explorer category (from the Codex Data left list); falls back to local state. */
  category?: ExplorerFilterCategory;
  onCategoryChange?: (category: ExplorerFilterCategory) => void;
}

export function DataExplorer({ data, category: categoryProp, onCategoryChange }: DataExplorerProps) {
  const navigate = useNavigate();
  const [localCategory, setLocalCategory] = useState<ExplorerFilterCategory>('all');
  const category = categoryProp ?? localCategory;
  const setCategory = onCategoryChange ?? setLocalCategory;
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<ExplorerSourceFilter>('all');
  const [sort, setSort] = useState<ExplorerSortId>('default');
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const railRef = useRef<HTMLElement>(null);
  const deferredQuery = useDeferredValue(query);

  const records = useMemo(() => buildExplorerRecords(data), [data]);
  const recordByKey = useMemo(() => new Map(records.map((record) => [record.key, record])), [records]);
  const counts = useMemo(() => explorerCategoryCounts(records), [records]);
  const refCounts = useMemo(() => explorerReferenceCounts(data), [data]);
  const sourceCounts = useMemo(() => explorerSourceCounts(records, category), [records, category]);
  const filtered = useMemo(
    () => filterExplorerRecords(records, { category, query: deferredQuery, source, sort }),
    [records, category, deferredQuery, source, sort],
  );
  const selected = useMemo(
    () => (selectedKey ? records.find((record) => record.key === selectedKey) ?? null : null),
    [records, selectedKey],
  );

  const explorerMenu = useContextMenu();
  const explorerMenuHandlers = useContextMenuDelegation(explorerMenu, (target) => {
    if (target.closest('a, input, textarea, select, option, [contenteditable=""], [contenteditable="true"]')) return null;
    const holder = target.closest<HTMLElement>('[data-record-key]');
    const key = holder?.getAttribute('data-record-key');
    const record = key ? recordByKey.get(key) : null;
    if (!record || !holder) return null;
    const link = record.codexHref
      ? (typeof window !== 'undefined' ? `${window.location.origin}${window.location.pathname}#${record.codexHref}` : `#${record.codexHref}`)
      : null;
    return {
      label: record.name,
      anchor: holder,
      items: [
        menuItem('open-details', 'Open details', () => setSelectedKey(record.key)),
        ...(record.codexHref ? [menuItem('open-codex', 'Open in Codex', () => navigate(record.codexHref!))] : []),
        menuSeparator('copy'),
        menuItem('copy-name', 'Copy name', () => { void copyTextToClipboard(record.name); }),
        ...(link ? [menuItem('copy-link', 'Copy link', () => { void copyTextToClipboard(link); })] : []),
      ],
    };
  });

  useEffect(() => {
    setVisible(PAGE_SIZE);
  }, [category, deferredQuery, source, sort]);

  useEffect(() => {
    setSelectedKey(null);
  }, [category]);

  /* Mobile: the record rail stacks below the results; bring a newly picked record into view. */
  useEffect(() => {
    if (!selectedKey || typeof window === 'undefined') return undefined;
    if (!window.matchMedia('(max-width: 1023px)').matches) return undefined;
    const frame = window.requestAnimationFrame(() => {
      railRef.current?.scrollIntoView({ block: 'start' });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedKey]);

  const shown = filtered.slice(0, visible);
  const start = filtered.length === 0 ? 0 : 1;
  const end = shown.length;
  const catalogCount = counts.indexed - counts.byCategory.scenarios;
  const activeSort = parseExplorerSort(sort);
  const sortHeader = (label: string, column: ExplorerSortColumn, ariaName: string) => {
    const active = activeSort.key === column;
    const dir = active ? activeSort.dir : null;
    const next = active && dir === 'asc' ? 'descending' : 'ascending';
    return (
      <th
        scope="col"
        aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      >
        <button
          type="button"
          className={`data-ex-sort-btn${active ? ' is-active' : ''}`}
          onClick={() => setSort(toggleExplorerSort(sort, column))}
          aria-label={`Sort by ${ariaName} (${next})`}
        >
          <span>{label}</span>
          <span className="data-ex-sort-arrow" aria-hidden="true">{active ? (dir === 'asc' ? '↑' : '↓') : '↕'}</span>
        </button>
      </th>
    );
  };

  const selectedCategoryLabel = category === 'all'
    ? 'All indexed records'
    : category === 'reference'
      ? 'Reference tables'
      : EXPLORER_CATEGORY_LABELS[category];

  return (
    <div className="data-explorer" {...explorerMenuHandlers}>
      {explorerMenu.menu}
      <div className="data-explorer-md">
        <div className="data-explorer-browse">
          <header className="data-explorer-head">
            <div className="data-explorer-head-main">
              <span className="obs-kicker">Data explorer</span>
              <p className="data-explorer-note">
                <strong>{formatNumber(counts.indexed)}</strong> indexed records = {formatNumber(catalogCount)} catalog records + {formatNumber(counts.byCategory.scenarios)} scenarios.
              </p>
            </div>
            <p className="data-explorer-refnote">
              Reference <strong>{formatNumber(refCounts.total)}</strong> = Codex <strong>{formatNumber(refCounts.codex)}</strong> + <strong>{formatNumber(refCounts.realms)}</strong> realms
              <span className="sr-only"> — reference tables sit outside the indexed record count.</span>
            </p>
          </header>

          <p className="data-explorer-scope">
            {category === 'all' ? (
              <>
                Reference tables sit outside the indexed record count; Shared builds are not in the explorer.
              </>
            ) : category === 'reference' ? (
              <>
                <strong>{formatNumber(counts.byCategory.reference)}</strong> reference rows from <code>reference.json</code> ({formatNumber(refCounts.codex)} Codex rows + {formatNumber(refCounts.realms)} realms); outside the {formatNumber(counts.indexed)} indexed records.
              </>
            ) : (
              <>
                <strong>{formatNumber(counts.byCategory[category])}</strong> {EXPLORER_CATEGORY_LABELS[category].toLowerCase()} records from this shard, part of the {formatNumber(counts.indexed)} indexed records.
              </>
            )}
          </p>

          <div className="data-explorer-toolbar">
            <label className="obs-field-wrap data-explorer-search" htmlFor="data-explorer-search">
              <Search size={14} aria-hidden="true" />
              <input
                id="data-explorer-search"
                type="text"
                inputMode="search"
                autoComplete="off"
                spellCheck={false}
                placeholder={`Search ${selectedCategoryLabel.toLowerCase()}…`}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search records"
              />
              {query && (
                <button
                  type="button"
                  className="data-explorer-clear"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </label>
            <label className="data-explorer-sort" htmlFor="data-explorer-sort">
              <span className="sr-only">Sort records</span>
              <select
                id="data-explorer-sort"
                className="obs-field obs-field-sm"
                value={sort}
                onChange={(e) => setSort(normalizeExplorerSort(e.target.value))}
              >
                {EXPLORER_SORT_OPTIONS.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
              </select>
            </label>
          </div>

          <div className="data-explorer-filters">
            <div className="data-source-chips" role="group" aria-label="Filter by source">
              {SOURCE_FILTERS.map((option) => {
                const active = source === option.id;
                return (
                  <Chip
                    key={option.id}
                    as="button"
                    active={active}
                    className={`data-src-chip is-${option.id}`}
                    aria-pressed={active}
                    onClick={() => setSource(option.id)}
                  >
                    {option.id !== 'all' && <span className={`data-src-dot is-${option.id}`} aria-hidden="true" />}
                    {option.label}
                    <span className="data-src-count">{formatNumber(sourceCounts[option.id])}</span>
                  </Chip>
                );
              })}
            </div>
            <p className="data-explorer-summary" role="status" aria-live="polite">
              {filtered.length === 0
                ? `No matches in ${selectedCategoryLabel.toLowerCase()}`
                : `Showing ${formatNumber(start)}–${formatNumber(end)} of ${formatNumber(filtered.length)} ${selectedCategoryLabel.toLowerCase()}`}
              {deferredQuery.trim() ? ` for “${deferredQuery.trim()}”` : ''}
              {source !== 'all' ? ` · ${explorerSourceFilterLabel(source)}` : ''}
            </p>
          </div>

          {shown.length === 0 ? (
            <EmptyDiorama
              compact
              icon={<Search size={22} aria-hidden="true" />}
              title="No matching records"
              line="Try a shorter name, a different source filter, or another category."
              embers={false}
              actions={(
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => { setQuery(''); setSource('all'); }}
                >
                  Reset search &amp; source
                </button>
              )}
            />
          ) : (
            <div className="data-table-scroll data-explorer-results">
              <table className="data-explorer-table">
                <caption className="sr-only">{selectedCategoryLabel} explorer results</caption>
                <thead>
                  <tr>
                    {sortHeader('Name', 'name', 'name')}
                    {sortHeader('Category', 'category', 'category')}
                    {sortHeader('Details', 'realm', 'realm depth')}
                    {sortHeader('Source', 'source', 'source')}
                  </tr>
                </thead>
                <tbody>
                  {shown.map((record) => {
                    const active = selectedKey === record.key;
                    return (
                      <tr
                        key={record.key}
                        className={`data-explorer-row${active ? ' is-selected' : ''}`}
                        data-category={record.category}
                        data-record-key={record.key}
                        aria-selected={active}
                        onClick={() => setSelectedKey(record.key)}
                      >
                        <td className="data-ex-name-cell">
                          <button
                            type="button"
                            className="data-ex-name-btn"
                            onClick={(e) => { e.stopPropagation(); setSelectedKey(record.key); }}
                            aria-label={`Open details for ${record.name}`}
                            aria-pressed={active}
                          >
                            <RecordGlyph record={record} />
                            <span className="data-ex-name-text">
                              <span className="data-ex-name">{highlightText(record.name, deferredQuery)}</span>
                              <span className="data-ex-sub">{highlightText(record.subtitle, deferredQuery)}</span>
                            </span>
                          </button>
                        </td>
                        <td className="data-ex-cat-cell">
                          <span className="data-ex-cat">{record.categoryLabel}</span>
                        </td>
                        <td className="data-ex-meta-cell">
                          <span className="data-ex-badges">
                            {record.badges.slice(0, 2).map((badge) => (
                              <span className="data-ex-badge" key={badge}>{badge}</span>
                            ))}
                            {record.badges.length > 2 && <span className="data-ex-badge is-more">+{record.badges.length - 2}</span>}
                          </span>
                        </td>
                        <td className="data-ex-source-cell">
                          <SourceCell record={record} small />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {filtered.length > shown.length && (
            <div className="data-explorer-more">
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setVisible((v) => v + PAGE_SIZE)}
              >
                Show {Math.min(PAGE_SIZE, filtered.length - shown.length)} more
                <span className="data-more-remaining">({formatNumber(filtered.length - shown.length)} remaining)</span>
              </button>
            </div>
          )}
        </div>

        <aside ref={railRef} className="data-explorer-rail" aria-label="Selected record details">
          {selected ? (
            <RecordDetailPanel
              record={selected}
              query={deferredQuery}
              onClose={() => setSelectedKey(null)}
            />
          ) : (
            <div className="data-rail-placeholder">
              <span className="data-rail-placeholder-icon" aria-hidden="true"><Database size={18} /></span>
              <h3>Select a record</h3>
              <p>Choose a row in the table to read its full fields and source claims here. Records with a Codex entry link straight to it.</p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
