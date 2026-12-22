/* Data tab inside the Codex: segmented Overview | Data explorer view hosting the trust
   dashboard (DataOverview) and the read-only Data explorer. */
import { Database, Info, LayoutDashboard } from 'lucide-react';
import type { AppData } from '../../lib/types';
import { SegmentedTabs } from '../../components/obsidian';
import { formatNumber } from '../../lib/format';
import type { DataView } from './codexUrl';
import { DataOverview } from '../data/DataOverview';
import { DataExplorer } from '../data/DataExplorer';
import '../data/data.css';

interface CodexDataTabProps {
  data: AppData;
  dataView: DataView;
  onDataViewChange: (view: DataView) => void;
}

export function CodexDataTab({ data, dataView, onDataViewChange }: CodexDataTabProps) {
  const { meta } = data;
  const indexedTotal = Object.values((meta.coverage ?? {}) as Record<string, { total?: number }>)
    .reduce((sum, entry) => sum + (Number(entry?.total) || 0), 0);

  return (
    <div className="data-page codex-data">
      <div className="data-toolbar codex-data-toolbar">
        <SegmentedTabs
          tabs={[
            { id: 'overview', label: 'Overview', icon: <LayoutDashboard size={13} aria-hidden="true" /> },
            {
              id: 'explorer',
              label: 'Data explorer',
              icon: <Database size={13} aria-hidden="true" />,
              count: formatNumber(indexedTotal),
            },
          ]}
          value={dataView}
          onChange={(id) => onDataViewChange(id === 'explorer' ? 'explorer' : 'overview')}
          ariaLabel="Data ledger views"
          size="sm"
          idPrefix="codex-data-view"
        />
        <details className="data-about codex-data-about">
          <summary className="data-about-btn" title="About this ledger">
            <Info size={13} aria-hidden="true" /> About
          </summary>
          <p>
            Every record is tied to a Game, Wiki, or Game + Wiki source, or carries an explicit Unknown card.
            This ledger shows the snapshot, acquisition coverage, game-file text matches, and open gaps.
            Unknown stays Unknown.
          </p>
        </details>
        <span className="data-toolbar-meta">Snapshot {meta.snapshot} · build {meta.steamBuildId || '—'}</span>
      </div>

      <div
        key={dataView}
        className="data-tab-panel"
        id={`codex-data-view-panel-${dataView}`}
        role="tabpanel"
        aria-labelledby={`codex-data-view-tab-${dataView}`}
      >
        {dataView === 'overview' ? <DataOverview data={data} /> : <DataExplorer data={data} />}
      </div>
    </div>
  );
}
