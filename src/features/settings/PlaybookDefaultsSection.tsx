import { useEffect, useState } from 'react';
import { BookOpen, ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';
import type {
  PlaybookAssumptionDepth, PlaybookColorMode, PlaybookConfig, PlaybookCoverageDetail, PlaybookMargins,
  PlaybookPageSize, PlaybookPreset, PlaybookSectionId, PlaybookSlotDetail, PlaybookSourcesMode,
} from '../../lib/playbookStore';
import {
  PLAYBOOK_CONFIG_GLOBAL_KEY, PLAYBOOK_DEFAULTS_KEY, PLAYBOOK_PRESETS, PLAYBOOK_SECTIONS,
  applyPlaybookDefaultPreset, movePlaybookDefaultSection, orderedPlaybookDefaultSections, readPlaybookDefaults,
  resetPlaybookDefaults, setPlaybookDefaultSection, writePlaybookDefaults,
} from './settingsDefaults';
import { getLocalStorageSafe } from './settingsUtils';
import { restoreStorageSnapshot, snapshotLocalKeys } from './settingsDataTools';
import { InfoTip, InlineConfirm, SettingsSectionHeader, type SettingsToastInput } from './SettingsControls';
import { settingsSectionDomId } from './settingsSections';

export interface PlaybookDefaultsSectionProps {
  refreshKey: number;
  onNotify: (toast: SettingsToastInput) => void;
}

export function PlaybookDefaultsSection({ refreshKey, onNotify }: PlaybookDefaultsSectionProps) {
  const [config, setConfig] = useState<PlaybookConfig>(() => readPlaybookDefaults(getLocalStorageSafe()));

  useEffect(() => {
    setConfig(readPlaybookDefaults(getLocalStorageSafe()));
  }, [refreshKey]);

  const commit = (next: PlaybookConfig) => {
    const normalized = writePlaybookDefaults(next, getLocalStorageSafe());
    setConfig(normalized);
  };

  const reset = () => {
    const storage = getLocalStorageSafe();
    const snapshot = snapshotLocalKeys(storage, [PLAYBOOK_CONFIG_GLOBAL_KEY, PLAYBOOK_DEFAULTS_KEY]);
    setConfig(resetPlaybookDefaults(storage));
    onNotify({
      message: 'Playbook restored to defaults.',
      undo: () => { restoreStorageSnapshot(getLocalStorageSafe(), null, snapshot); },
    });
  };

  const orderedIds = orderedPlaybookDefaultSections(config);
  const setDetail = (patch: Partial<PlaybookConfig['detail']>) => {
    commit({ ...config, detail: { ...config.detail, ...patch } });
  };

  return (
    <section
      className="settings-section"
      id={settingsSectionDomId('playbook')}
      data-section-id="playbook"
      aria-labelledby="settings-playbook-heading"
    >
      <SettingsSectionHeader
        icon={<BookOpen size={14} />}
        title="Playbook"
        titleId="settings-playbook-heading"
        helper="Sheet defaults for builds without an override."
        tip="Per-build Playbook options override these defaults. Two presets cover the common layouts; fine-tune sections and page order below."
        actions={(
          <InlineConfirm
            label={<><RotateCcw size={13} aria-hidden="true" /> Restore defaults</>}
            question="Restore Playbook defaults?"
            confirmLabel="Restore"
            onConfirm={reset}
            tone="ghost"
            ariaLabel="Restore Playbook defaults"
          />
        )}
      />

      <div className="settings-subblock">
        <div className="settings-sub-label">Preset</div>
        <div className="chip-row" role="group" aria-label="Playbook default preset">
          {(['compact', 'full'] as PlaybookPreset[]).map((preset) => (
            <button
              key={preset}
              type="button"
              className={`btn btn-sm${config.preset === preset ? ' btn-gold' : ''}`}
              aria-pressed={config.preset === preset}
              onClick={() => commit(applyPlaybookDefaultPreset(config, preset))}
            >
              {PLAYBOOK_PRESETS[preset].label}
            </button>
          ))}
        </div>
        <p className="settings-hint">{PLAYBOOK_PRESETS[config.preset].hint}</p>
      </div>

      <div className="settings-grid settings-grid-2">
        <label className="settings-field">
          <span className="settings-field-label">Page size</span>
          <select
            className="select settings-select"
            value={config.pageSize}
            onChange={(e) => commit({ ...config, pageSize: e.target.value as PlaybookPageSize })}
            aria-label="Playbook default page size"
          >
            <option value="a4">A4 (210 × 297 mm)</option>
            <option value="letter">US Letter (8.5 × 11 in)</option>
          </select>
        </label>
        <label className="settings-field">
          <span className="settings-field-label">Margins</span>
          <select
            className="select settings-select"
            value={config.margins}
            onChange={(e) => commit({ ...config, margins: e.target.value as PlaybookMargins })}
            aria-label="Playbook default margins"
          >
            <option value="standard">Standard · 12 mm</option>
            <option value="narrow">Narrow · 9 mm</option>
          </select>
        </label>
        <label className="settings-field">
          <span className="settings-field-label">Print style</span>
          <select
            className="select settings-select"
            value={config.colorMode}
            onChange={(e) => commit({ ...config, colorMode: e.target.value as PlaybookColorMode })}
            aria-label="Playbook default print style"
          >
            <option value="color">Colour paper</option>
            <option value="ink">Ink-friendly</option>
          </select>
        </label>
        <label className="settings-field">
          <span className="settings-field-label">
            Assumptions
            <InfoTip label="Assumptions">Appendix depth for stat assumptions printed with the sheet.</InfoTip>
          </span>
          <select
            className="select settings-select"
            value={config.assumptions}
            onChange={(e) => commit({ ...config, assumptions: e.target.value as PlaybookAssumptionDepth })}
            aria-label="Playbook default assumption depth"
          >
            <option value="summary">Summary (5–7 lines)</option>
            <option value="full">Full categorized appendix</option>
            <option value="none">None</option>
          </select>
        </label>
      </div>

      <div className="settings-subblock">
        <div className="settings-sub-label">Detail levels</div>
        <div className="settings-grid settings-grid-2">
          <label className="settings-field">
            <span className="settings-field-label">Slots</span>
            <select
              className="select settings-select"
              value={config.detail.slots}
              onChange={(e) => setDetail({ slots: e.target.value as PlaybookSlotDetail })}
              aria-label="Playbook default slot detail"
            >
              <option value="compact">Compact cards</option>
              <option value="full">Full slot pages</option>
            </select>
          </label>
          <label className="settings-field">
            <span className="settings-field-label">Sources</span>
            <select
              className="select settings-select"
              value={config.detail.sources}
              onChange={(e) => setDetail({ sources: e.target.value as PlaybookSourcesMode })}
              aria-label="Playbook default sources mode"
            >
              <option value="off">Off</option>
              <option value="index">Index (citation numbers)</option>
              <option value="full">Full claim cards</option>
            </select>
          </label>
          <label className="settings-field">
            <span className="settings-field-label">Coverage</span>
            <select
              className="select settings-select"
              value={config.detail.coverage}
              onChange={(e) => setDetail({ coverage: e.target.value as PlaybookCoverageDetail })}
              aria-label="Playbook default coverage detail"
            >
              <option value="brief">Brief</option>
              <option value="full">Full</option>
            </select>
          </label>
        </div>
        <div className="settings-check-grid">
          <label className="settings-check">
            <input type="checkbox" checked={config.detail.turnLog} onChange={(e) => setDetail({ turnLog: e.target.checked })} />
            <span>Turn log appendix</span>
          </label>
          <label className="settings-check">
            <input type="checkbox" checked={config.detail.printTicks} onChange={(e) => setDetail({ printTicks: e.target.checked })} />
            <span>Print current ticks</span>
          </label>
          <label className="settings-check">
            <input type="checkbox" checked={config.hideCompleted} onChange={(e) => commit({ ...config, hideCompleted: e.target.checked })} />
            <span>Hide completed rows</span>
          </label>
          <label className="settings-check">
            <input type="checkbox" checked={config.includeConfigInJson} onChange={(e) => commit({ ...config, includeConfigInJson: e.target.checked })} />
            <span>Include config in JSON export</span>
          </label>
        </div>
      </div>

      <div className="settings-subblock">
        <div className="settings-sub-label">Default sections &amp; order · {config.sections.length} of {PLAYBOOK_SECTIONS.length} on</div>
        <div className="settings-section-list">
          {orderedIds.map((id) => {
            const def = PLAYBOOK_SECTIONS.find((s) => s.id === id);
            if (!def) return null;
            const checked = config.sections.includes(id);
            const orderIndex = config.sections.indexOf(id);
            const inputId = `settings-pb-sec-${id}`;
            return (
              <div className={`settings-section-row${checked ? ' is-on' : ''}`} key={id}>
                <input
                  id={inputId}
                  type="checkbox"
                  checked={checked}
                  aria-label={`Include ${def.label} by default`}
                  onChange={(e) => commit(setPlaybookDefaultSection(config, id as PlaybookSectionId, e.target.checked))}
                />
                <label className="settings-section-row-label" htmlFor={inputId}>
                  {def.label}
                  <InfoTip label={def.label}>{def.hint}</InfoTip>
                </label>
                {checked ? (
                  <span className="settings-order-btns">
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Move ${def.label} up`}
                      disabled={orderIndex <= 0}
                      onClick={() => commit(movePlaybookDefaultSection(config, id as PlaybookSectionId, -1))}
                    >
                      <ChevronUp size={13} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Move ${def.label} down`}
                      disabled={orderIndex < 0 || orderIndex >= config.sections.length - 1}
                      onClick={() => commit(movePlaybookDefaultSection(config, id as PlaybookSectionId, 1))}
                    >
                      <ChevronDown size={13} aria-hidden="true" />
                    </button>
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
