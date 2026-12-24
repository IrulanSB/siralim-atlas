import { useEffect, useState } from 'react';
import { FlaskConical, RotateCcw } from 'lucide-react';
import {
  LEGACY_SIM_OPTIONS_KEY, LEGACY_SIM_OPTIONS_V2_KEY, OPTIMIZE_CONFIG_GLOBAL_KEY, REPLAY_SPEED_STORAGE_KEY, SIM_OPTIONS_KEY,
  readReplayDefaults, readSimDefaults, resetReplayDefaults, resetSimDefaults, writeReplayDefaults,
  writeSimDefaults,
} from './settingsDefaults';
import { getLocalStorageSafe } from './settingsUtils';
import { snapshotLocalKeys, restoreStorageSnapshot } from './settingsDataTools';
import { REPLAY_SPEEDS, type ReplaySpeed } from '../sim/replay/plan';
import { SimDefaultsFields } from './SimDefaultsFields';
import {
  InfoTip, InlineConfirm, SettingsSectionHeader, type SettingsToastInput,
} from './SettingsControls';
import { settingsSectionDomId } from './settingsSections';

const SIM_RESET_KEYS = [SIM_OPTIONS_KEY, LEGACY_SIM_OPTIONS_V2_KEY, LEGACY_SIM_OPTIONS_KEY, REPLAY_SPEED_STORAGE_KEY, OPTIMIZE_CONFIG_GLOBAL_KEY];

export interface SimDefaultsSectionProps {
  refreshKey: number;
  onNotify: (toast: SettingsToastInput) => void;
}

export function SimDefaultsSection({ refreshKey, onNotify }: SimDefaultsSectionProps) {
  const [options, setOptions] = useState(() => readSimDefaults(getLocalStorageSafe()));
  const [speed, setSpeed] = useState<ReplaySpeed>(() => readReplayDefaults(getLocalStorageSafe()));

  useEffect(() => {
    setOptions(readSimDefaults(getLocalStorageSafe()));
    setSpeed(readReplayDefaults(getLocalStorageSafe()));
  }, [refreshKey]);

  const commitOptions = (next: typeof options) => {
    const normalized = writeSimDefaults(next, getLocalStorageSafe());
    setOptions(normalized);
  };

  const commitSpeed = (next: ReplaySpeed) => {
    const normalized = writeReplayDefaults(next, getLocalStorageSafe());
    setSpeed(normalized);
  };

  const reset = () => {
    const storage = getLocalStorageSafe();
    const snapshot = snapshotLocalKeys(storage, SIM_RESET_KEYS);
    setOptions(resetSimDefaults(storage));
    setSpeed(resetReplayDefaults(storage));
    onNotify({
      message: 'Sim & replay restored to defaults.',
      undo: () => { restoreStorageSnapshot(getLocalStorageSafe(), null, snapshot); },
    });
  };

  return (
    <section
      className="settings-section"
      id={settingsSectionDomId('sim')}
      data-section-id="sim"
      aria-labelledby="settings-sim-heading"
    >
      <SettingsSectionHeader
        icon={<FlaskConical size={14} />}
        title="Sim & replay"
        titleId="settings-sim-heading"
        helper="Defaults for Numbers, Optimize and Compare."
        tip="Pages keep one-off overrides for the current run. Changes save on this device."
        actions={(
          <InlineConfirm
            label={<><RotateCcw size={13} aria-hidden="true" /> Restore defaults</>}
            question="Restore Sim & replay defaults?"
            confirmLabel="Restore"
            onConfirm={reset}
            tone="ghost"
            ariaLabel="Restore Sim and replay defaults"
          />
        )}
      />
      <SimDefaultsFields options={options} onChange={commitOptions} />
      <div className="settings-field settings-replay-speed">
        <span className="settings-field-label">
          Replay speed
          <InfoTip label="Replay speed">Playback speed used by Battle Replay. Each page keeps one-off speed overrides during a run.</InfoTip>
        </span>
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
    </section>
  );
}
