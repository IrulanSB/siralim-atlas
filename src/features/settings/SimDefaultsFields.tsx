import type { BaselineOptions, GearMode, SimOptions, SimScenario } from '../../lib/sim/types';
import { InfoTip, NumberSettingField } from './SettingsControls';

const BASE_SCENARIOS: readonly { id: SimScenario; label: string }[] = [
  { id: 'dummy', label: 'Training dummy' },
  { id: 'realm', label: 'Realm (synthetic)' },
  { id: 'boss', label: 'Boss (synthetic)' },
];

const BASELINE_TOGGLES: readonly { key: keyof BaselineOptions; label: string; hint: string }[] = [
  { key: 'guildBonuses', label: 'Guild bonuses', hint: 'Assume Guild rank bonuses in derived stats.' },
  { key: 'mastery', label: 'Mastery', hint: 'Assume creature mastery bonuses.' },
  { key: 'knowledge', label: 'Knowledge', hint: 'Assume Codex knowledge bonuses.' },
  { key: 'personality', label: 'Personality', hint: 'Assume personality stat bonuses.' },
];

export interface SimDefaultsFieldsProps {
  options: SimOptions;
  onChange: (next: SimOptions) => void;
  idPrefix?: string;
}

/** Controlled editor for SimOptions shared by Sim defaults and Compare custom base settings. */
export function SimDefaultsFields({ options, onChange }: SimDefaultsFieldsProps) {
  const set = (patch: Partial<SimOptions>) => onChange({ ...options, ...patch });
  const setBaseline = (patch: Partial<BaselineOptions>) => onChange({
    ...options,
    baseline: { ...options.baseline, ...patch },
  });
  const setDummy = (patch: Partial<SimOptions['dummy']>) => onChange({
    ...options,
    dummy: { ...options.dummy, ...patch },
  });

  const scenarios = [...BASE_SCENARIOS];
  if (options.scenario === 'library') scenarios.push({ id: 'library', label: 'Scenario library (current)' });
  if (options.scenario === 'custom') scenarios.push({ id: 'custom', label: 'Custom encounter (current)' });

  return (
    <div className="settings-sim-fields">
      <div className="settings-grid settings-grid-2">
        <NumberSettingField
          label="Ally level"
          value={options.level}
          min={1}
          max={100000}
          info="Ally level (1–100000). Library scenarios with a fixed ally level (e.g. Gate of the Gods = Lv 100) ignore this."
          onCommit={(v) => set({ level: v ?? 1 })}
        />
        <NumberSettingField
          label="Turns / horizon"
          value={options.horizon}
          min={1}
          max={20}
          info="Turn horizon (1–20) used by Numbers, Optimize and Compare."
          onCommit={(v) => set({ horizon: v ?? 1 })}
        />
        <label className="settings-field">
          <span className="settings-field-label">
            Gear assumed
            <InfoTip label="Gear assumed">Benchmark gear assumes tier 25 / gem 10 / relic 25; max gear assumes tier 50+ / gem 15 / relic 100.</InfoTip>
          </span>
          <select
            className="select settings-select"
            value={options.gearMode}
            onChange={(e) => set({ gearMode: e.target.value as GearMode })}
            aria-label="Gear assumed"
          >
            <option value="benchmark">Benchmark gear</option>
            <option value="max">Max gear</option>
          </select>
        </label>
        <label className="settings-field">
          <span className="settings-field-label">
            Default scenario
            <InfoTip label="Default scenario">Starting scenario for Numbers, Optimize and Compare.</InfoTip>
          </span>
          <select
            className="select settings-select"
            value={options.scenario}
            onChange={(e) => set({ scenario: e.target.value as SimScenario })}
            aria-label="Default scenario"
          >
            {scenarios.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </label>
        <NumberSettingField
          label="Realm depth"
          value={options.realmDepth}
          min={1}
          max={99999}
          info="Realm Depth metadata (1–99999); never scales enemy level."
          onCommit={(v) => set({ realmDepth: v ?? 1 })}
        />
        {options.scenario === 'dummy' ? (
          <>
            <NumberSettingField
              label="Dummy HP"
              value={options.dummy.hp}
              min={1}
              max={1000000000}
              allowBlank
              placeholder="auto"
              info="Dummy Health override; blank uses the benchmark value."
              onCommit={(hp) => setDummy({ hp })}
            />
            <NumberSettingField
              label="Dummy defense"
              value={options.dummy.defense}
              min={0}
              max={1000000000}
              allowBlank
              placeholder="auto"
              info="Dummy Defense override; blank uses the benchmark value."
              onCommit={(defense) => setDummy({ defense })}
            />
          </>
        ) : null}
      </div>
      <div className="settings-subblock">
        <div className="settings-sub-label">
          Baselines
          <InfoTip label="Baselines">Baseline bonuses assumed in derived stats.</InfoTip>
        </div>
        <div className="settings-check-grid">
          {BASELINE_TOGGLES.map((b) => (
            <label className="settings-check" key={b.key}>
              <input
                type="checkbox"
                checked={options.baseline[b.key] === true}
                onChange={(e) => setBaseline({ [b.key]: e.target.checked })}
              />
              <span>
                {b.label}
                <InfoTip label={b.label}>{b.hint}</InfoTip>
              </span>
            </label>
          ))}
        </div>
      </div>
      {(options.scenario === 'library' || options.scenario === 'custom') ? (
        <p className="settings-hint">Library and custom scenarios keep their saved scenario id or encounter from the page.</p>
      ) : null}
    </div>
  );
}
