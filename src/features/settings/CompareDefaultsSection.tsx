import { useEffect, useState } from 'react';
import { GitCompare, RotateCcw } from 'lucide-react';
import {
  COMPARE_DEFAULTS_KEY, COMPARE_DEFAULT_PICKS_KEY, COMPARE_DEFAULT_SET_KEY, COMPARE_PICKS_PREFIX, COMPARE_SET_PREFIX,
  applyCompareDefaultsToSession, captureCompareSessionDefaults, clearCompareSavedPicksAndSets,
  copySimDefaultsToCompareBase, readCompareDefaultPicks, readCompareDefaultSet, readCompareDefaults,
  readCompareSessionSummary, resetCompareDefaults, writeCompareDefaults,
  type CompareDefaults, type CompareSessionSummary,
} from './settingsDefaults';
import type { CompareScenarioPlan } from '../../lib/sim/compareScenarios';
import { getLocalStorageSafe, getSessionStorageSafe } from './settingsUtils';
import {
  mergeStorageSnapshots, restoreStorageSnapshot, snapshotLocalKeys, snapshotSessionKeys,
} from './settingsDataTools';
import { SimDefaultsFields } from './SimDefaultsFields';
import {
  InfoTip, InlineConfirm, SettingsSectionHeader, type SettingsToastInput,
} from './SettingsControls';
import { settingsSectionDomId } from './settingsSections';

interface CompareState {
  defaults: CompareDefaults;
  picks: string[];
  scenarioSet: CompareScenarioPlan | null;
  session: CompareSessionSummary;
}

function loadCompareState(): CompareState {
  const local = getLocalStorageSafe();
  const session = getSessionStorageSafe();
  return {
    defaults: readCompareDefaults(local),
    picks: readCompareDefaultPicks(local),
    scenarioSet: readCompareDefaultSet(local),
    session: readCompareSessionSummary(session),
  };
}

export interface CompareDefaultsSectionProps {
  refreshKey: number;
  onNotify: (toast: SettingsToastInput) => void;
}

export function CompareDefaultsSection({ refreshKey, onNotify }: CompareDefaultsSectionProps) {
  const [state, setState] = useState<CompareState>(loadCompareState);
  const [note, setNote] = useState<string | null>(null);
  const { defaults, picks, scenarioSet, session } = state;

  useEffect(() => {
    setState(loadCompareState());
    setNote(null);
  }, [refreshKey]);

  const commitDefaults = (patch: Partial<CompareDefaults>) => {
    const next = writeCompareDefaults(patch, getLocalStorageSafe());
    setState((prev) => ({ ...prev, defaults: next }));
  };

  const hasSavedSet = !!scenarioSet && scenarioSet.picks.length > 0;
  const hasSavedPicks = picks.length > 0;
  const canApply = hasSavedPicks || (defaults.scenarioMode === 'custom' && hasSavedSet);

  const onScenarioMode = (mode: 'auto' | 'custom') => {
    if (mode === 'custom' && !hasSavedSet) return;
    commitDefaults({ scenarioMode: mode });
    setNote(null);
  };

  const onSaveSession = () => {
    const local = getLocalStorageSafe();
    const sessionStore = getSessionStorageSafe();
    const captured = captureCompareSessionDefaults(local, sessionStore);
    if (!captured.saved) {
      setNote('No Compare picks or scenario set in this session yet. Open Compare first, then save.');
      return;
    }
    setState((prev) => ({
      ...prev,
      defaults: captured.defaults,
      picks: captured.picks,
      scenarioSet: captured.scenarioSet,
      session: readCompareSessionSummary(sessionStore),
    }));
    setNote(
      `Saved current session: ${captured.picks.length} pick${captured.picks.length === 1 ? '' : 's'}`
      + `${captured.scenarioSet ? ` + custom set (${captured.scenarioSet.picks.length} scenarios)` : ''}.`,
    );
  };

  const onApplyToSession = () => {
    const local = getLocalStorageSafe();
    const sessionStore = getSessionStorageSafe();
    const applied = applyCompareDefaultsToSession(local, sessionStore);
    setState((prev) => ({ ...prev, session: readCompareSessionSummary(sessionStore) }));
    setNote(
      applied.picks === 0 && !applied.scenarioSet
        ? 'No saved picks or scenario set to apply.'
        : `Applied to the next Compare visit: ${applied.picks} pick${applied.picks === 1 ? '' : 's'}`
          + `${applied.scenarioSet ? ' + saved scenario set' : ''}.`,
    );
  };

  const onClearSaved = () => {
    const local = getLocalStorageSafe();
    const sessionStore = getSessionStorageSafe();
    const snapshot = mergeStorageSnapshots(
      snapshotLocalKeys(local, [COMPARE_DEFAULTS_KEY, COMPARE_DEFAULT_PICKS_KEY, COMPARE_DEFAULT_SET_KEY]),
      snapshotSessionKeys(sessionStore, [], [COMPARE_PICKS_PREFIX, COMPARE_SET_PREFIX]),
    );
    const removed = clearCompareSavedPicksAndSets(local, sessionStore);
    setState({
      defaults: readCompareDefaults(local),
      picks: readCompareDefaultPicks(local),
      scenarioSet: readCompareDefaultSet(local),
      session: readCompareSessionSummary(sessionStore),
    });
    const message = `Cleared ${removed.length} saved Compare entr${removed.length === 1 ? 'y' : 'ies'}.`;
    setNote(message);
    onNotify({
      message,
      undo: () => { restoreStorageSnapshot(getLocalStorageSafe(), getSessionStorageSafe(), snapshot); },
    });
  };

  const onBaseMode = (mode: 'sim' | 'custom') => {
    if (mode === 'custom' && !defaults.baseSettings) {
      const next = copySimDefaultsToCompareBase(getLocalStorageSafe());
      setState((prev) => ({ ...prev, defaults: next }));
      return;
    }
    commitDefaults({ baseMode: mode });
  };

  const onCustomBaseChange = (nextOptions: CompareDefaults['baseSettings']) => {
    if (!nextOptions) return;
    const next = writeCompareDefaults({ ...defaults, baseMode: 'custom', baseSettings: nextOptions }, getLocalStorageSafe());
    setState((prev) => ({ ...prev, defaults: next }));
  };

  const onReset = () => {
    const storage = getLocalStorageSafe();
    const snapshot = snapshotLocalKeys(storage, [COMPARE_DEFAULTS_KEY, COMPARE_DEFAULT_PICKS_KEY, COMPARE_DEFAULT_SET_KEY]);
    const next = resetCompareDefaults(storage);
    setState({
      defaults: next,
      picks: [],
      scenarioSet: null,
      session: readCompareSessionSummary(getSessionStorageSafe()),
    });
    setNote('Compare defaults reset.');
    onNotify({
      message: 'Compare restored to defaults.',
      undo: () => { restoreStorageSnapshot(getLocalStorageSafe(), null, snapshot); },
    });
  };

  return (
    <section
      className="settings-section"
      id={settingsSectionDomId('compare')}
      data-section-id="compare"
      aria-labelledby="settings-compare-heading"
    >
      <SettingsSectionHeader
        icon={<GitCompare size={14} />}
        title="Compare"
        titleId="settings-compare-heading"
        helper="Launch defaults and saved picks for Compare."
        tip="Saved picks and scenario sets apply to the global Compare scope. Apply to session makes them available on your next Compare visit."
        actions={(
          <InlineConfirm
            label={<><RotateCcw size={13} aria-hidden="true" /> Restore defaults</>}
            question="Restore Compare defaults? Saved picks and set are cleared."
            confirmLabel="Restore"
            onConfirm={onReset}
            tone="ghost"
            ariaLabel="Restore Compare defaults"
          />
        )}
      />

      <div className="settings-subblock">
        <div className="settings-sub-label">Scenario set default</div>
        <div className="settings-grid settings-grid-2">
          <label className="settings-field">
            <span className="settings-field-label">
              Scenario mode
              <InfoTip label="Scenario mode">Auto-pick derives benchmarks from the selected builds; Saved custom set uses the stored default set.</InfoTip>
            </span>
            <select
              className="select settings-select"
              value={defaults.scenarioMode}
              onChange={(e) => onScenarioMode(e.target.value === 'custom' ? 'custom' : 'auto')}
              aria-label="Compare default scenario mode"
            >
              <option value="auto">Auto-pick benchmarks</option>
              <option value="custom" disabled={!hasSavedSet}>Saved custom set</option>
            </select>
          </label>
          <div className="settings-field settings-field-readout">
            <span className="settings-field-label">Saved set</span>
            <div className="settings-readout">
              {hasSavedSet
                ? `${scenarioSet.mode === 'custom' ? 'Custom' : 'Auto'} · ${scenarioSet.picks.length} scenario${scenarioSet.picks.length === 1 ? '' : 's'} · Gate D${scenarioSet.gateDifficulty}`
                : 'None saved'}
            </div>
          </div>
        </div>
        <p className="settings-hint">
          Current session: {session.picksCount} pick{session.picksCount === 1 ? '' : 's'}
          {session.hasSet ? ` · ${session.setMode === 'custom' ? 'custom' : 'auto'} set (${session.scenarioCount} scenarios)` : ' · no scenario set'}.
        </p>
        <div className="settings-actions">
          <button type="button" className="btn btn-sm" onClick={onSaveSession}>
            Save current session as default
          </button>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={onApplyToSession}
            disabled={!canApply}
          >
            Apply to session
          </button>
          <InlineConfirm
            label="Clear saved picks & set"
            question="Clear saved Compare picks and set?"
            confirmLabel="Clear"
            onConfirm={onClearSaved}
            disabled={!hasSavedPicks && !scenarioSet}
            tone="ghost"
            ariaLabel="Clear saved Compare picks and set"
          />
        </div>
        <p className="settings-hint">Saved picks: {picks.length}.</p>
      </div>

      <div className="settings-subblock">
        <div className="settings-sub-label">Base settings</div>
        <label className="settings-field">
          <span className="settings-field-label">
            Compare base
            <InfoTip label="Compare base">Use Sim &amp; replay defaults or store a Compare-specific base snapshot.</InfoTip>
          </span>
          <select
            className="select settings-select"
            value={defaults.baseMode}
            onChange={(e) => onBaseMode(e.target.value === 'custom' ? 'custom' : 'sim')}
            aria-label="Compare base settings mode"
          >
            <option value="sim">Use Sim &amp; replay defaults</option>
            <option value="custom">Custom Compare base</option>
          </select>
        </label>
        {defaults.baseMode === 'custom' && defaults.baseSettings ? (
          <>
            <SimDefaultsFields options={defaults.baseSettings} onChange={onCustomBaseChange} />
            <p className="settings-hint">Compare uses this custom base instead of Sim &amp; replay defaults.</p>
          </>
        ) : (
          <p className="settings-hint">Compare uses Sim &amp; replay defaults as its base settings.</p>
        )}
      </div>

      {note ? <p className="settings-hint settings-action-note" role="status">{note}</p> : null}
    </section>
  );
}
