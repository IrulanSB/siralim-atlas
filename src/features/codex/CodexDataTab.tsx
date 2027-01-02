/* Data section folded into the Codex: the public Data explorer only.
   Master-detail: left list of explorer categories, right record search/table/detail.
   Legacy overview views and sections alias to the explorer's All indexed records. */
import { useMemo } from 'react';
import { Database } from 'lucide-react';
import type { AppData } from '../../lib/types';
import { formatNumber } from '../../lib/format';
import { DataExplorer, type DataExplorerProps } from '../data/DataExplorer';
import { EXPLORER_CATEGORIES, explorerReferenceCounts } from '../data/explorer';
import {
  explorerCategoryForSection, explorerSectionForCategory, type DataSectionId,
} from '../data/dataSections';
import '../data/data.css';
import '../data/dataMasterDetail.css';

interface CodexDataTabProps {
  data: AppData;
  dataSection: DataSectionId;
  onDataSectionChange: (section: DataSectionId) => void;
}

export function buildExplorerNavCounts(data: AppData): { all: number; byCategory: Record<string, number> } {
  const byCategory: Record<string, number> = {
    creatures: data.creatures.length,
    traits: data.traits.length,
    materials: data.materials.length,
    spells: data.spells.length,
    specs: data.specs.length,
    perks: data.perks.length,
    relics: data.relics.length,
    cards: data.cards.length,
    artifactMods: data.artifactMods.length,
    gemProps: data.gemProps.length,
    scenarios: data.scenarios.scenarios.length,
    reference: explorerReferenceCounts(data).total,
  };
  const all = Object.entries(byCategory)
    .filter(([key]) => key !== 'reference')
    .reduce((sum, [, count]) => sum + count, 0);
  return { all, byCategory };
}

export function CodexDataTab({
  data, dataSection, onDataSectionChange,
}: CodexDataTabProps) {
  const trust = useMemo(() => buildExplorerNavCounts(data), [data]);
  const explorerCategory = explorerCategoryForSection(dataSection) ?? 'all';
  const activeSectionLabel = explorerCategory === 'all'
    ? 'All indexed records'
    : EXPLORER_CATEGORIES.find((category) => category.id === explorerCategory)?.label ?? 'Data explorer';

  return (
    <div className="data-page codex-data">
      <div className="data-md">
        <nav className="data-md-nav" aria-label="Data sections">
          <div className="data-md-group">
            <span className="data-md-group-title">Data explorer</span>
            <ul className="data-md-list">
              <li>
                <button
                  type="button"
                  className={`data-md-item${explorerCategory === 'all' ? ' is-active' : ''}`}
                  aria-current={explorerCategory === 'all' ? 'page' : undefined}
                  onClick={() => onDataSectionChange(explorerSectionForCategory('all'))}
                >
                  <span className="data-md-item-icon" aria-hidden="true"><Database size={13} /></span>
                  <span className="data-md-item-text">
                    <span className="data-md-item-label">All indexed records</span>
                    <span className="data-md-item-kicker">Catalog + scenarios</span>
                  </span>
                  <span className="data-md-item-count">{formatNumber(trust.all)}</span>
                </button>
              </li>
              {EXPLORER_CATEGORIES.map((category) => {
                const active = explorerCategory === category.id;
                return (
                  <li key={category.id}>
                    <button
                      type="button"
                      className={`data-md-item${active ? ' is-active' : ''}${category.id === 'reference' ? ' is-reference' : ''}`}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => onDataSectionChange(explorerSectionForCategory(category.id))}
                    >
                      <span className="data-md-item-icon" aria-hidden="true"><Database size={13} /></span>
                      <span className="data-md-item-text">
                        <span className="data-md-item-label">{category.label}</span>
                        <span className="data-md-item-kicker">{category.indexed ? 'Indexed records' : 'Outside indexed total'}</span>
                      </span>
                      <span className="data-md-item-count">{formatNumber(trust.byCategory[category.id] ?? 0)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        </nav>

        <div className="data-md-content">
          <div className="data-toolbar codex-data-toolbar">
            <span className="data-md-current" aria-live="polite">Data explorer · {activeSectionLabel}</span>
          </div>

          <div
            key={dataSection}
            className="data-tab-panel"
            id="codex-data-view-panel"
            role="region"
            aria-label={activeSectionLabel}
          >
            <DataExplorer
              data={data}
              category={explorerCategory}
              onCategoryChange={(category) => onDataSectionChange(explorerSectionForCategory(category))}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export type { DataExplorerProps };
