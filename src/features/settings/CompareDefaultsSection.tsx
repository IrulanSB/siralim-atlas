import { useEffect, useState } from 'react';
import { GitCompare, RotateCcw } from 'lucide-react';
import {
  applyCompareDefaultsToSession, captureCompareSessionDefaults, clearCompareSavedPicksAndSets,
  copySimDefaultsToCompareBase, readCompareDefaultPicks, readCompareDefaultSet, readCompareDefaults,
  readCompareSessionSummary, resetCompareDefaults, writeCompareDefaults,
  type CompareDefaults, type CompareSessionSummary,
} from './settingsDefaults';
import type { CompareScenarioPlan } from '../../lib/sim/compareScenarios';
import { getLocalStorageSafe, getSessionStorageSafe } from './settingsUtils';
import { SimDefaultsFields } from './SimDefaultsFields';
import { InlineConfirm, SavedBadge, useSavedPulse } from './SettingsControls';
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

export function CompareDefaultsSection({ refreshKey }: { refreshKey: number }) {
  const [state, setState] = useState<CompareState>(loadCompareState);
  const [note, setNote] = useState<string | null>(null);
  const { saved, markSaved } = useSavedPulse();
  const { defaults, picks, scenarioSet, session } = state;

  useEffect(() => {
    setState(loadCompareState());
  }, [refreshKey]);

  const commitDefaults = (patch: Partial<CompareDefaults>) => {
    const next = writeCompareDefaults(patch, getLocalStorageSafe());
    setState((prev) => ({ ...prev, defaults: next }));
    markSaved();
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
    markSaved();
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
    markSaved();
  };

  const onClearSaved = () => {
    const local = getLocalStorageSafe();
    const sessionStore = getSessionStorageSafe();
    const removed = clearCompareSavedPicksAndSets(local, sessionStore);
    setState({
      defaults: readCompareDefaults(local),
      picks: readCompareDefaultPicks(local),
      scenarioSet: readCompareDefaultSet(local),
      session: readCompareSessionSummary(sessionStore),
    });
    setNote(`Cleared ${removed.length} saved Compare entr${removed.length === 1 ? 'y' : 'ies'}.`);
    markSaved();
  };

  const onBaseMode = (mode: 'sim' | 'custom') => {
    if (mode === 'custom' && !defaults.baseSettings) {
      const next = copySimDefaultsToCompareBase(getLocalStorageSafe());
      setState((prev) => ({ ...prev, defaults: next }));
      markSaved();
      return;
    }
    commitDefaults({ baseMode: mode });
  };

  const onCustomBaseChange = (nextOptions: CompareDefaults['baseSettings']) => {
    if (!nextOptions) return;
    const next = writeCompareDefaults({ ...defaults, baseMode: 'custom', baseSettings: nextOptions }, getLocalStorageSafe());
    setState((prev) => ({ ...prev, defaults: next }));
    markSaved();
  };

  const onReset = () => {
    const next = resetCompareDefaults(getLocalStorageSafe());
    setState({
      defaults: next,
      picks: [],
      scenarioSet: null,
      session: readCompareSessionSummary(getSessionStorageSafe()),
    });
    setNote('Compare defaults reset.');
    markSaved();
  };

  return (
    <section
      className="settings-section"
      id={settingsSectionDomId('compare')}
      data-section-id="compare"
      aria-labelledby="settings-compare-heading"
    >
      <div className="settings-section-head">
        <GitCompare size={13} aria-hidden="true" />
        <h3 id="settings-compare-heading">Compare defaults</h3>
        <SavedBadge saved={saved} />
        <button type="button" className="btn btn-sm btn-ghost settings-reset-btn" onClick={onReset} title="Reset Compare defaults (clears saved picks/set too)">
          <RotateCcw size={12} aria-hidden="true" /> Reset
        </button>
      </div>
      <p className="settings-note">
        Default scenario set and base simulator settings for Compare, plus saved picks for the global Compare scope.
      </p>

      <div className="settings-subblock">
        <div className="settings-sub-label">Scenario set default</div>
        <div className="settings-grid settings-grid-2">
          <label className="settings-field" title="Auto-pick derives benchmarks from the selected builds; Saved custom set uses the stored default set.">
            <span>Scenario mode</span>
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
            <span>Saved set</span>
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
            title="Write saved picks/set into the current session so Compare uses them on its next visit"
          >
            Apply to session
          </button>
          <InlineConfirm
            label="Clear saved picks & set"
            question="Clear saved Compare picks/set?"
            confirmLabel="Clear"
            onConfirm={onClearSaved}
            disabled={!hasSavedPicks && !scenarioSet}
            tone="ghost"
          />
        </div>
        <p className="settings-hint">
          Saved picks: {picks.length} · Apply writes the existing sessionStorage picks/scenario keys Compare already reads.
        </p>
      </div>

      <div className="settings-subblock">
        <div className="settings-sub-label">Base settings</div>
        <label className="settings-field" title="Use Sim defaults or store a Compare-specific base snapshot.">
          <span>Compare base</span>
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
            <p className="settings-hint">
              Custom base is stored in atlas.compare.defaults.v1. Compare loads this custom base as its
              base settings on load; Sim defaults remain the fallback when no custom base is saved.
            </p>
          </>
        ) : (
          <p className="settings-hint">
            Compare reads Sim defaults (atlas.sim.options.v2) as its base settings on load.
          </p>
        )}
      </div>

      {note ? <p className="settings-hint settings-action-note" role="status">{note}</p> : null}
    </section>
  );
}
