/* Data section folded into the Codex (Workstream F).
   Master-detail: left list of overview tables/tools + explorer categories, right detail/table.
   Existing Data tools (trust dashboard, coverage, validation, rules, registry, shared builds,
   snapshot, data explorer) are preserved and every section is addressable via URL state. */
import { useMemo } from 'react';
import {
  AlertTriangle, BookOpen, Database, FileCheck2, Info, Layers, LayoutDashboard, ShieldCheck, Users,
} from 'lucide-react';
import type { AppData } from '../../lib/types';
import { SegmentedTabs } from '../../components/obsidian';
import { formatNumber } from '../../lib/format';
import type { DataView } from './codexUrl';
import { DataOverview } from '../data/DataOverview';
import { DataExplorer, type DataExplorerProps } from '../data/DataExplorer';
import { EXPLORER_CATEGORIES, explorerReferenceCounts } from '../data/explorer';
import {
  DATA_OVERVIEW_SECTIONS,
  explorerCategoryForSection, explorerSectionForCategory, isDataOverviewSectionId,
  type DataSectionId,
} from '../data/dataSections';
import '../data/data.css';
import '../data/dataMasterDetail.css';

interface CodexDataTabProps {
  data: AppData;
  dataView: DataView;
  dataSection: DataSectionId;
  onDataViewChange: (view: DataView) => void;
  onDataSectionChange: (section: DataSectionId) => void;
}

const SECTION_ICONS: Record<string, typeof Database> = {
  overview: LayoutDashboard,
  coverage: Layers,
  sources: Info,
  matches: FileCheck2,
  gaps: AlertTriangle,
  rules: ShieldCheck,
  registry: BookOpen,
  shared: Users,
  snapshot: FileCheck2,
};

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
  data, dataView, dataSection, onDataViewChange, onDataSectionChange,
}: CodexDataTabProps) {
  const trust = useMemo(() => buildExplorerNavCounts(data), [data]);
  const activeOverview = isDataOverviewSectionId(dataSection) ? dataSection : null;
  const explorerCategory = explorerCategoryForSection(dataSection);
  const activeSectionLabel = activeOverview
    ? DATA_OVERVIEW_SECTIONS.find((section) => section.id === activeOverview)?.label ?? 'Trust summary'
    : explorerCategory === 'all'
      ? 'All indexed records'
      : EXPLORER_CATEGORIES.find((category) => category.id === explorerCategory)?.label ?? 'Data explorer';

  const selectOverview = () => onDataViewChange('overview');
  const selectExplorer = () => onDataViewChange('explorer');

  return (
    <div className="data-page codex-data">
      <div className="data-md">
        <nav className="data-md-nav" aria-label="Data sections">
          <div className="data-md-group">
            <span className="data-md-group-title">Overview &amp; tables</span>
            <ul className="data-md-list">
              {DATA_OVERVIEW_SECTIONS.map((section) => {
                const Icon = SECTION_ICONS[section.id] ?? Database;
                const active = activeOverview === section.id;
                return (
                  <li key={section.id}>
                    <button
                      type="button"
                      className={`data-md-item${active ? ' is-active' : ''}`}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => {
                        if (dataView !== 'overview') selectOverview();
                        onDataSectionChange(section.id);
                      }}
                    >
                      <span className="data-md-item-icon" aria-hidden="true"><Icon size={13} /></span>
                      <span className="data-md-item-text">
                        <span className="data-md-item-label">{section.label}</span>
                        <span className="data-md-item-kicker">{section.kicker}</span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <div className="data-md-group">
            <span className="data-md-group-title">Data explorer</span>
            <ul className="data-md-list">
              <li>
                <button
                  type="button"
                  className={`data-md-item${explorerCategory === 'all' ? ' is-active' : ''}`}
                  aria-current={explorerCategory === 'all' ? 'page' : undefined}
                  onClick={() => {
                    if (dataView !== 'explorer') selectExplorer();
                    onDataSectionChange(explorerSectionForCategory('all'));
                  }}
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
                      onClick={() => {
                        if (dataView !== 'explorer') selectExplorer();
                        onDataSectionChange(explorerSectionForCategory(category.id));
                      }}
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
            <SegmentedTabs
              tabs={[
                { id: 'overview', label: 'Overview', icon: <LayoutDashboard size={13} aria-hidden="true" /> },
                {
                  id: 'explorer',
                  label: 'Data explorer',
                  icon: <Database size={13} aria-hidden="true" />,
                  count: formatNumber(trust.all),
                },
              ]}
              value={dataView}
              onChange={(id) => onDataViewChange(id === 'explorer' ? 'explorer' : 'overview')}
              ariaLabel="Data views"
              size="sm"
              idPrefix="codex-data-view"
            />
            <span className="data-md-current" aria-live="polite">{activeSectionLabel}</span>
            <details className="data-about codex-data-about">
              <summary className="data-about-btn">
                <Info size={13} aria-hidden="true" /> About
              </summary>
              <p>
                Every record lists a Game, Wiki, Game + Wiki or Unknown source. This view shows the snapshot,
                source coverage, game-file text matches and open gaps.
              </p>
            </details>
          </div>

          <div
            key={dataSection}
            className="data-tab-panel"
            id="codex-data-view-panel"
            role="region"
            aria-label={activeSectionLabel}
          >
            {activeOverview ? (
              <DataOverview data={data} section={activeOverview === 'overview' ? 'overview' : activeOverview} />
            ) : (
              <DataExplorer
                data={data}
                category={explorerCategory ?? 'all'}
                onCategoryChange={(category) => onDataSectionChange(explorerSectionForCategory(category))}
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export type { DataExplorerProps };
