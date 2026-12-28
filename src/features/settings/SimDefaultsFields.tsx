import type { BaselineOptions, GearMode, SimOptions } from '../../lib/sim/types';
import { describeInstability, instabilityOptions } from '../../lib/sim/instability';
import { InfoTip, NumberSettingField } from './SettingsControls';

const BASELINE_TOGGLES: readonly { key: keyof BaselineOptions; label: string; hint: string }[] = [
  {
    key: 'personality',
    label: 'Optimal personality (default on)',
    hint: 'Assumes personality changed: +40% class primary stat, 20% lowest other stat instead of 30% all stats.',
  },
  {
    key: 'knowledge',
    label: 'Codex knowledge rank C (off by default)',
    hint: 'Assumes rank-C Codex knowledge (+15% damage dealt, -15% damage taken); off by default.',
  },
  {
    key: 'guildBonuses',
    label: 'Guild bonuses (late-game; off)',
    hint: 'Assumes rank-50 Guild bonuses; late-game, off by default.',
  },
  {
    key: 'mastery',
    label: 'Mastery (late-game; off)',
    hint: 'Assumes maxed 50 Mastery for all races; late-game, off by default.',
  },
];

export const BENCHMARK_GEAR_HELP = 'Benchmark gear: T50 artifact with max stat/trick slots and tier-15 Spell Gems; no Relics, cards, Guilds or Nether.';
export const MAX_GEAR_HELP = 'Max gear: Benchmark plus the post-50 extra upgrade (Nether slot), rank-100 Relics and card/Guild optimisation in Optimize.';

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

  const scenarioValue = options.scenario === 'library'
    ? (options.scenarioId ? 'library' : 'auto')
    : options.scenario === 'custom'
      ? 'custom'
      : 'legacy';
  const setScenario = (value: string) => {
    if (value === 'auto') set({ scenario: 'library', scenarioId: null });
    else if (value === 'library') set({ scenario: 'library' });
    else if (value === 'custom') set({ scenario: 'custom' });
  };

  return (
    <div className="settings-sim-fields">
      <div className="settings-grid settings-grid-2">
        <NumberSettingField
          label="Ally level"
          value={options.level}
          min={1}
          max={100000}
          info="Party creature level (1–100000), default 100; Gate allies are Lv 100 and enemies match unless the scenario sets their level."
          onCommit={(v) => set({ level: v ?? 1 })}
        />
        <NumberSettingField
          label="Turn horizon"
          value={options.horizon}
          min={1}
          max={20}
          info="Turns to simulate (1–20); default 20."
          onCommit={(v) => set({ horizon: v ?? 1 })}
        />
        <label className="settings-field">
          <span className="settings-field-label">
            Gear assumed
            <InfoTip label="Gear assumed">{options.gearMode === 'max' ? MAX_GEAR_HELP : BENCHMARK_GEAR_HELP}</InfoTip>
          </span>
          <select
            className="select settings-select"
            value={options.gearMode}
            onChange={(e) => set({ gearMode: e.target.value as GearMode })}
            aria-label="Gear assumed"
          >
            <option value="benchmark">Benchmark — T50 artifacts + max gems (no relics/cards/guilds/Nether)</option>
            <option value="max">Max — adds relics, Nether slot and card/Guild optimisation</option>
          </select>
        </label>
        <label className="settings-field">
          <span className="settings-field-label">
            Default scenario
            <InfoTip label="Default scenario">Starting scenario for Numbers, Optimize and Compare; Auto picks the nearest data-backed realm encounter at the run depth.</InfoTip>
          </span>
          <select
            className="select settings-select"
            value={scenarioValue}
            onChange={(e) => setScenario(e.target.value)}
            aria-label="Default scenario"
          >
            <option value="auto">Auto — real realm encounter at your depth (recommended)</option>
            {options.scenario === 'library' && options.scenarioId ? (
              <option value="library">Saved library scenario (current)</option>
            ) : (
              <option value="library" disabled>Saved library scenario (pick one from Scenario)</option>
            )}
            <option value="custom">Saved custom encounter (current)</option>
            {scenarioValue === 'legacy' ? (
              <option value="legacy" disabled>Legacy dummy/synthetic default — pick a real scenario</option>
            ) : null}
          </select>
        </label>
        <NumberSettingField
          label="Realm depth"
          value={options.realmDepth}
          min={1}
          max={99999}
          info="Realm Depth metadata (1–99999), not enemy level; runs start at the party's highest creature unlock depth."
          onCommit={(v) => set({ realmDepth: v ?? 1 })}
        />
        <label className="settings-field">
          <span className="settings-field-label">
            Realm Instability (0–5)
            <InfoTip label="Realm Instability">Game's Realm Instability (some call it insanity): 0 = off; 1–5 gives eligible non-boss enemies approx 15% fusion chance per level (cap 75%) and counts 2 Realm Properties per level without simulating them; no flat stat/level multiplier.</InfoTip>
          </span>
          <select
            className="select settings-select"
            value={options.instability ?? 0}
            onChange={(e) => set({ instability: Number(e.target.value) })}
            aria-label="Realm Instability 0 to 5"
          >
            {instabilityOptions().map((opt) => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
          </select>
          <span className="settings-hint">{describeInstability(options.instability ?? 0)}</span>
        </label>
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
          <InfoTip label="Baselines">Baseline bonuses assumed in derived stats; Guild and Mastery are late-game (off by default).</InfoTip>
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
        <p className="settings-hint">
          {options.scenario === 'library' && !options.scenarioId
            ? 'Auto default scenario: each run selects the nearest real data-backed realm encounter to its depth (party unlock depth when available).'
            : 'Library and custom scenarios keep their saved scenario id or encounter from the page.'}
        </p>
      ) : null}
    </div>
  );
}
