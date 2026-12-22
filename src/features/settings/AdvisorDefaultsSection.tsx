import { useEffect, useState } from 'react';
import { Lightbulb, RotateCcw } from 'lucide-react';
import { ADVICE_CATEGORY_LABELS, ADVICE_CATEGORY_ORDER, type AdvisorCategory } from '../../lib/advisor/types';
import type { AdvisorPrefs, AdvisorScopeFilter } from '../../lib/advisor/prefs';
import {
  clearAdvisorDismissals, readAdvisorDefaults, readAdvisorDismissalStats, resetAdvisorDefaults,
  toggleAdvisorHiddenCategory, writeAdvisorDefaults, type AdvisorDismissalStats,
} from './settingsDefaults';
import { getLocalStorageSafe } from './settingsUtils';
import { InlineConfirm, SavedBadge, useSavedPulse } from './SettingsControls';
import { settingsSectionDomId } from './settingsSections';

export function AdvisorDefaultsSection({ refreshKey }: { refreshKey: number }) {
  const [prefs, setPrefs] = useState<AdvisorPrefs>(() => readAdvisorDefaults(getLocalStorageSafe()));
  const [dismissals, setDismissals] = useState<AdvisorDismissalStats>(
    () => readAdvisorDismissalStats(getLocalStorageSafe()),
  );
  const [clearNote, setClearNote] = useState<string | null>(null);
  const { saved, markSaved } = useSavedPulse();

  useEffect(() => {
    setPrefs(readAdvisorDefaults(getLocalStorageSafe()));
    setDismissals(readAdvisorDismissalStats(getLocalStorageSafe()));
  }, [refreshKey]);

  const commit = (next: Partial<AdvisorPrefs>) => {
    const normalized = writeAdvisorDefaults({ ...prefs, ...next }, getLocalStorageSafe());
    setPrefs(normalized);
    markSaved();
  };

  const reset = () => {
    setPrefs(resetAdvisorDefaults(getLocalStorageSafe()));
    markSaved();
  };

  const onToggleCategory = (category: AdvisorCategory, visible: boolean) => {
    const next = toggleAdvisorHiddenCategory(prefs, category, !visible);
    commit(next);
  };

  const onClearDismissals = () => {
    const local = getLocalStorageSafe();
    const removed = clearAdvisorDismissals(local);
    setDismissals(readAdvisorDismissalStats(local));
    setClearNote(`Cleared dismissals on ${removed.length} build${removed.length === 1 ? '' : 's'}.`);
    markSaved();
  };

  return (
    <section
      className="settings-section"
      id={settingsSectionDomId('advisor')}
      data-section-id="advisor"
      aria-labelledby="settings-advisor-heading"
    >
      <div className="settings-section-head">
        <Lightbulb size={13} aria-hidden="true" />
        <h3 id="settings-advisor-heading">Advisor defaults</h3>
        <SavedBadge saved={saved} />
        <button type="button" className="btn btn-sm btn-ghost settings-reset-btn" onClick={reset} title="Reset Advisor filter prefs">
          <RotateCcw size={12} aria-hidden="true" /> Reset
        </button>
      </div>
      <p className="settings-note">Default filters for the build workspace Advisor panel.</p>

      <div className="settings-grid settings-grid-2">
        <label className="settings-field" title="Initial Advisor scope filter.">
          <span>Default scope</span>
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
          <span>Confidence</span>
          <label className="settings-check" title="Hide heuristic-confidence advice; keep rules, modeled and measured.">
            <input
              type="checkbox"
              checked={prefs.modeledOnly}
              onChange={(e) => commit({ modeledOnly: e.target.checked })}
            />
            <span>Modeled &amp; rules only</span>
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
                : `${dismissals.hashCount} dismissed item${dismissals.hashCount === 1 ? '' : 's'} across ${dismissals.buildCount} build${dismissals.buildCount === 1 ? '' : 's'}.`}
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
          />
        </div>
        {clearNote ? <p className="settings-hint" role="status">{clearNote}</p> : null}
      </div>
    </section>
  );
}
