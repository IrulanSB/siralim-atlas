import { useEffect, useState } from 'react';
import { FlaskConical, RotateCcw } from 'lucide-react';
import {
  readReplayDefaults, readSimDefaults, resetReplayDefaults, resetSimDefaults, writeReplayDefaults,
  writeSimDefaults,
} from './settingsDefaults';
import { getLocalStorageSafe } from './settingsUtils';
import { REPLAY_SPEEDS, type ReplaySpeed } from '../sim/replay/plan';
import { SimDefaultsFields } from './SimDefaultsFields';
import { SavedBadge, useSavedPulse } from './SettingsControls';
import { settingsSectionDomId } from './settingsSections';

export function SimDefaultsSection({ refreshKey }: { refreshKey: number }) {
  const [options, setOptions] = useState(() => readSimDefaults(getLocalStorageSafe()));
  const [speed, setSpeed] = useState<ReplaySpeed>(() => readReplayDefaults(getLocalStorageSafe()));
  const { saved, markSaved } = useSavedPulse();

  useEffect(() => {
    setOptions(readSimDefaults(getLocalStorageSafe()));
    setSpeed(readReplayDefaults(getLocalStorageSafe()));
  }, [refreshKey]);

  const commitOptions = (next: typeof options) => {
    const normalized = writeSimDefaults(next, getLocalStorageSafe());
    setOptions(normalized);
    markSaved();
  };

  const commitSpeed = (next: ReplaySpeed) => {
    const normalized = writeReplayDefaults(next, getLocalStorageSafe());
    setSpeed(normalized);
    markSaved();
  };

  const reset = () => {
    const storage = getLocalStorageSafe();
    setOptions(resetSimDefaults(storage));
    setSpeed(resetReplayDefaults(storage));
    markSaved();
  };

  return (
    <section
      className="settings-section"
      id={settingsSectionDomId('sim')}
      data-section-id="sim"
      aria-labelledby="settings-sim-heading"
    >
      <div className="settings-section-head">
        <FlaskConical size={13} aria-hidden="true" />
        <h3 id="settings-sim-heading">Sim &amp; replay defaults</h3>
        <SavedBadge saved={saved} />
        <button type="button" className="btn btn-sm btn-ghost settings-reset-btn" onClick={reset} title="Reset Sim and replay defaults">
          <RotateCcw size={12} aria-hidden="true" /> Reset
        </button>
      </div>
      <p className="settings-note">
        Global defaults for Numbers, Optimize and Compare base settings. Pages keep one-off overrides for the current run.
      </p>
      <SimDefaultsFields options={options} onChange={commitOptions} />
      <div className="settings-field settings-replay-speed">
        <span>Replay speed</span>
        <div className="chip-row" role="group" aria-label="Replay speed default">
          {REPLAY_SPEEDS.map((value) => (
            <button
              key={value}
              type="button"
              className={`btn btn-sm${speed === value ? ' btn-gold' : ''}`}
              aria-pressed={speed === value}
              onClick={() => commitSpeed(value)}
            >
              {value}×
            </button>
          ))}
        </div>
      </div>
      <p className="settings-hint">Stored in atlas.sim.options.v2 and siralim-atlas.replay.speed.v1.</p>
    </section>
  );
}
