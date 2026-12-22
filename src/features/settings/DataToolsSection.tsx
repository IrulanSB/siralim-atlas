import { useState } from 'react';
import { Database, Wrench } from 'lucide-react';
import {
  DATA_TOOL_GROUPS, clearDataToolGroup, clearSpriteCaches, readDataToolGroupStats, readStorageBreakdown,
  type DataToolGroupDef,
} from './settingsDataTools';
import { formatBytes, getLocalStorageSafe, getSessionStorageSafe, pluralize } from './settingsUtils';
import { InlineConfirm } from './SettingsControls';
import { settingsSectionDomId } from './settingsSections';

export interface DataToolsSectionProps {
  refreshKey: number;
  onDataChanged: () => void;
}

export function DataToolsSection({ refreshKey: _refreshKey, onDataChanged }: DataToolsSectionProps) {
  const [, setRev] = useState(0);
  const [status, setStatus] = useState<string | null>(null);
  const [cacheNote, setCacheNote] = useState<string | null>(null);
  const [cacheBusy, setCacheBusy] = useState(false);

  const local = getLocalStorageSafe();
  const session = getSessionStorageSafe();
  const breakdown = readStorageBreakdown(local);
  const groupStats = DATA_TOOL_GROUPS.map((group) => ({
    group,
    stats: readDataToolGroupStats(group.id, local, session),
  }));

  const bump = () => {
    setRev((n) => n + 1);
    onDataChanged();
  };

  const handleClear = (group: DataToolGroupDef) => {
    const removed = clearDataToolGroup(group.id, getLocalStorageSafe(), getSessionStorageSafe());
    setStatus(
      removed.length === 0
        ? `Nothing to clear in ${group.label}.`
        : `Cleared ${pluralize(removed.length, 'entry', 'entries')} from ${group.label}.`,
    );
    setCacheNote(null);
    bump();
  };

  const handleClearSprites = async () => {
    if (cacheBusy) return;
    setCacheBusy(true);
    try {
      const removed = await clearSpriteCaches();
      if (removed === null) setCacheNote('Cache storage is not available in this browser.');
      else if (removed.length === 0) setCacheNote('No cached sprite images to clear.');
      else setCacheNote(`Cleared ${pluralize(removed.length, 'sprite cache')}.`);
    } catch {
      setCacheNote('Could not clear cached sprites.');
    } finally {
      setCacheBusy(false);
      bump();
    }
  };

  return (
    <section
      className="settings-section"
      id={settingsSectionDomId('tools')}
      data-section-id="tools"
      aria-labelledby="settings-tools-heading"
    >
      <div className="settings-section-head">
        <Wrench size={13} aria-hidden="true" />
        <h3 id="settings-tools-heading">Data tools</h3>
      </div>
      <p className="settings-note">
        Local storage on this device by group. Clearing a group is immediate and cannot be undone (backups do not include session-only picks).
      </p>

      <div className="settings-subblock">
        <div className="settings-sub-label">Storage breakdown · {breakdown.prefCount} preferences</div>
        <table className="settings-breakdown-table" aria-label="Storage breakdown by group">
          <thead>
            <tr>
              <th scope="col">Group</th>
              <th scope="col">Keys</th>
              <th scope="col">Size</th>
            </tr>
          </thead>
          <tbody>
            {breakdown.rows.map((row) => (
              <tr key={row.id} title={row.description} data-breakdown-group={row.id}>
                <td>{row.label}</td>
                <td className="settings-mono">{row.count}</td>
                <td className="settings-mono">{formatBytes(row.bytes)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Total · {pluralize(breakdown.buildCount, 'saved build')}</td>
              <td className="settings-mono">{breakdown.totalKeys}</td>
              <td className="settings-mono">{formatBytes(breakdown.totalBytes)}</td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="settings-subblock">
        <div className="settings-sub-label">Clear data groups</div>
        <div className="settings-tool-list">
          {groupStats.map(({ group, stats }) => (
            <div className="settings-tool-row" key={group.id} data-tool-group={group.id}>
              <div className="settings-row-text">
                <div className="settings-row-title">{group.label}</div>
                <div className="settings-row-sub">
                  {group.description} · {pluralize(stats.count, 'entry', 'entries')} · {formatBytes(stats.bytes)}
                </div>
              </div>
              <InlineConfirm
                label={`Clear${stats.count > 0 ? ` (${stats.count})` : ''}`}
                question="Clear all?"
                confirmLabel="Clear"
                onConfirm={() => handleClear(group)}
                disabled={stats.count === 0}
                ariaLabel={`Clear ${group.label}`}
              />
            </div>
          ))}
          <div className="settings-tool-row" data-tool-group="sprites">
            <div className="settings-row-text">
              <div className="settings-row-title">Cached sprite images</div>
              <div className="settings-row-sub">
                Runtime CacheStorage cache for sprites and icons (app-shell precache is kept).
              </div>
            </div>
            <InlineConfirm
              label="Clear cache"
              question="Clear sprite cache?"
              confirmLabel="Clear cache"
              onConfirm={handleClearSprites}
              busy={cacheBusy}
            />
          </div>
        </div>
      </div>

      {status ? <p className="settings-action-note" role="status">{status}</p> : null}
      {cacheNote ? <p className="settings-action-note" role="status">{cacheNote}</p> : null}
      <p className="settings-hint">
        <Database size={11} aria-hidden="true" /> Full backup export, import and complete reset live in Data backup.
      </p>
    </section>
  );
}
