import { useEffect, useState } from 'react';
import { Lightbulb, RotateCcw } from 'lucide-react';
import { ADVICE_CATEGORY_LABELS, ADVICE_CATEGORY_ORDER, type AdvisorCategory } from '../../lib/advisor/types';
import type { AdvisorPrefs, AdvisorScopeFilter } from '../../lib/advisor/prefs';
import {
  ADVISOR_DISMISSED_PREFIX, ADVISOR_PREFS_KEY, clearAdvisorDismissals, readAdvisorDefaults,
  readAdvisorDismissalStats, resetAdvisorDefaults, toggleAdvisorHiddenCategory, writeAdvisorDefaults,
  type AdvisorDismissalStats,
} from './settingsDefaults';
import { getLocalStorageSafe, pluralize } from './settingsUtils';
import { restoreStorageSnapshot, snapshotLocalKeys } from './settingsDataTools';
import { InfoTip, InlineConfirm, SettingsSectionHeader, type SettingsToastInput } from './SettingsControls';
import { settingsSectionDomId } from './settingsSections';

export interface AdvisorDefaultsSectionProps {
  refreshKey: number;
  onNotify: (toast: SettingsToastInput) => void;
}

export function AdvisorDefaultsSection({ refreshKey, onNotify }: AdvisorDefaultsSectionProps) {
  const [prefs, setPrefs] = useState<AdvisorPrefs>(() => readAdvisorDefaults(getLocalStorageSafe()));
  const [dismissals, setDismissals] = useState<AdvisorDismissalStats>(
    () => readAdvisorDismissalStats(getLocalStorageSafe()),
  );
  const [clearNote, setClearNote] = useState<string | null>(null);

  useEffect(() => {
    setPrefs(readAdvisorDefaults(getLocalStorageSafe()));
    setDismissals(readAdvisorDismissalStats(getLocalStorageSafe()));
    setClearNote(null);
  }, [refreshKey]);

  const commit = (next: Partial<AdvisorPrefs>) => {
    const normalized = writeAdvisorDefaults({ ...prefs, ...next }, getLocalStorageSafe());
    setPrefs(normalized);
  };

  const reset = () => {
    const storage = getLocalStorageSafe();
    const snapshot = snapshotLocalKeys(storage, [ADVISOR_PREFS_KEY]);
    setPrefs(resetAdvisorDefaults(storage));
    onNotify({
      message: 'Advisor defaults restored.',
      undo: () => { restoreStorageSnapshot(getLocalStorageSafe(), null, snapshot); },
    });
  };

  const onToggleCategory = (category: AdvisorCategory, visible: boolean) => {
    const next = toggleAdvisorHiddenCategory(prefs, category, !visible);
    commit(next);
  };

  const onClearDismissals = () => {
    const local = getLocalStorageSafe();
    const snapshot = snapshotLocalKeys(local, [ADVISOR_PREFS_KEY], [ADVISOR_DISMISSED_PREFIX]);
    const removed = clearAdvisorDismissals(local);
    setDismissals(readAdvisorDismissalStats(local));
    const note = `Cleared dismissals on ${removed.length} build${removed.length === 1 ? '' : 's'}.`;
    setClearNote(note);
    onNotify({
      message: note,
      undo: () => { restoreStorageSnapshot(getLocalStorageSafe(), null, snapshot); },
    });
  };

  return (
    <section
      className="settings-section"
      id={settingsSectionDomId('advisor')}
      data-section-id="advisor"
      aria-labelledby="settings-advisor-heading"
    >
      <SettingsSectionHeader
        icon={<Lightbulb size={14} />}
        title="Advisor"
        titleId="settings-advisor-heading"
        helper="Default filters for the Advisor panel."
        tip="These filters start the Advisor panel in the build workspace. Dismissed advice is stored per build and can be cleared below."
        actions={(
          <InlineConfirm
            label={<><RotateCcw size={13} aria-hidden="true" /> Restore defaults</>}
            question="Restore Advisor defaults?"
            confirmLabel="Restore"
            onConfirm={reset}
            tone="ghost"
            ariaLabel="Restore Advisor defaults"
          />
        )}
      />

      <div className="settings-grid settings-grid-2">
        <label className="settings-field">
          <span className="settings-field-label">
            Default scope
            <InfoTip label="Default scope">Initial Advisor scope filter: all advice, this slot or the whole team.</InfoTip>
          </span>
          <select
            className="select settings-select"
            value={prefs.scope}
            onChange={(e) => commit({ scope: e.target.value as AdvisorScopeFilter })}
            aria-label="Advisor default scope"
          >
            <option value="all">All advice</option>
            <option value="slot">This slot</option>
            <option value="team">Team</option>
          </select>
        </label>
        <div className="settings-field settings-field-check">
          <span className="settings-field-label">Confidence</span>
          <label className="settings-check">
            <input
              type="checkbox"
              checked={prefs.modeledOnly}
              onChange={(e) => commit({ modeledOnly: e.target.checked })}
            />
            <span>
              Modeled &amp; rules only
              <InfoTip label="Modeled & rules only">Hide heuristic-confidence advice; keep rules, modeled and measured advice.</InfoTip>
            </span>
          </label>
        </div>
      </div>

      <div className="settings-subblock">
        <div className="settings-sub-label">Visible categories</div>
        <div className="settings-check-grid settings-check-grid-3">
          {ADVICE_CATEGORY_ORDER.map((category) => (
            <label className="settings-check" key={category}>
              <input
                type="checkbox"
                checked={!prefs.hiddenCategories.includes(category)}
                onChange={(e) => onToggleCategory(category, e.target.checked)}
              />
              <span>{ADVICE_CATEGORY_LABELS[category]}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="settings-subblock">
        <div className="settings-sub-label">Dismissed advice</div>
        <div className="settings-row settings-row-danger">
          <div className="settings-row-text">
            <div className="settings-row-title">
              {dismissals.buildCount === 0
                ? 'No dismissed advice stored.'
                : `${pluralize(dismissals.hashCount, 'dismissed item')} across ${pluralize(dismissals.buildCount, 'build')}.`}
            </div>
            <div className="settings-row-sub">Dismissals are stored per build; clearing them restores hidden advice.</div>
          </div>
          <InlineConfirm
            label="Clear dismissals"
            question="Clear all dismissed advice?"
            confirmLabel="Clear"
            onConfirm={onClearDismissals}
            disabled={dismissals.buildCount === 0}
            tone="ghost"
            ariaLabel="Clear dismissed advice"
          />
        </div>
        {clearNote ? <p className="settings-hint" role="status">{clearNote}</p> : null}
      </div>
    </section>
  );
}
