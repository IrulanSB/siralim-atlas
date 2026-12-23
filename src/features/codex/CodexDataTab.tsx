/* Data tab inside the Codex: segmented Overview | Data explorer view hosting the trust
   dashboard (DataOverview) and the read-only Data explorer. Explorer is the default view
   for /data and /codex?tab=data; Overview is one click away. */
import { Database, Info, LayoutDashboard } from 'lucide-react';
import type { AppData } from '../../lib/types';
import { SegmentedTabs } from '../../components/obsidian';
import { formatNumber } from '../../lib/format';
import type { DataView } from './codexUrl';
import { DataOverview, buildTrustSummary } from '../data/DataOverview';
import { DataExplorer } from '../data/DataExplorer';
import '../data/data.css';

interface CodexDataTabProps {
  data: AppData;
  dataView: DataView;
  onDataViewChange: (view: DataView) => void;
}

export function CodexDataTab({ data, dataView, onDataViewChange }: CodexDataTabProps) {
  const { meta } = data;
  const trust = buildTrustSummary(data);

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
              count: formatNumber(trust.totalRecords),
            },
          ]}
          value={dataView}
          onChange={(id) => onDataViewChange(id === 'explorer' ? 'explorer' : 'overview')}
          ariaLabel="Data views"
          size="sm"
          idPrefix="codex-data-view"
        />
        <details className="data-about codex-data-about">
          <summary className="data-about-btn" title="About this data">
            <Info size={13} aria-hidden="true" /> About
          </summary>
          <p>
            Every record lists a Game, Wiki, Game + Wiki or Unknown source. This view shows the snapshot,
            source coverage, game-file text matches and open gaps.
          </p>
        </details>
        <span className="data-toolbar-meta">Snapshot {meta.snapshot} &middot; build {meta.steamBuildId || '—'}</span>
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
