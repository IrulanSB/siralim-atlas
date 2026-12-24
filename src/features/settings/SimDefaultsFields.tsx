import type { BaselineOptions, GearMode, SimOptions } from '../../lib/sim/types';
import { describeInstability, instabilityOptions } from '../../lib/sim/instability';
import { InfoTip, NumberSettingField } from './SettingsControls';

const BASELINE_TOGGLES: readonly { key: keyof BaselineOptions; label: string; hint: string }[] = [
  {
    key: 'personality',
    label: 'Optimal personality (default on)',
    hint: 'Assumes the creature personality has been changed: +40% class primary stat and 20% lowest other stat instead of 30% all stats.',
  },
  {
    key: 'knowledge',
    label: 'Codex knowledge rank C (off by default)',
    hint: 'Assumes rank-C Codex knowledge against every enemy (+15% damage dealt, -15% damage taken). Off by default because knowledge is farmed per species.',
  },
  {
    key: 'guildBonuses',
    label: 'Guild bonuses (late-game; off)',
    hint: 'Assumes rank-50 Guild bonuses. Guilds are a late-game system, so this is off by default.',
  },
  {
    key: 'mastery',
    label: 'Mastery (late-game; off)',
    hint: 'Assumes maxed 50 Mastery for all races. Mastery is a late-game system, so this is off by default.',
  },
];

export const BENCHMARK_GEAR_HELP = 'Benchmark gear assumes: an artifact at max normal tier 50 with all 3 stat slots and both trick slots filled with max materials, Spell Gem slots filled at tier 15, no Relics, no cards, no Guilds and no Nether Stone (Nether slot off). Optimizer fills and scores candidates to this assumption; Numbers/Compare simulate the build\'s actual equipped gear. Max gear adds the post-50 extra upgrade + Nether slot, rank-100 Relics and allows card/Guild optimisation.';
export const MAX_GEAR_HELP = 'Max gear assumes everything in Benchmark plus the post-tier-50 extra upgrade (Nether Stone slot), rank-100 Relics and card/Guild optimisation in Optimize. Numbers/Compare simulate the build\'s actual equipped gear.';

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
          info="Your party's creature level (1–100000). Ally stats = level × base stat × personality. Gate of the Gods fixes allies at Lv 100; scenarios with their own enemy level keep it, otherwise enemies match this level. Default 100 is the Gate ally level and a clean mid/late benchmark."
          onCommit={(v) => set({ level: v ?? 1 })}
        />
        <NumberSettingField
          label="Turn horizon"
          value={options.horizon}
          min={1}
          max={20}
          info="How many turns to simulate (1–20). Default 20 gives DoT, attrition and ramp strategies room to resolve."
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
            <InfoTip label="Default scenario">Starting scenario for Numbers, Optimize and Compare. Auto picks the nearest real data-backed realm encounter at the run depth; a party's highest creature unlock depth is used automatically.</InfoTip>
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
          info="Realm Depth metadata (1–99999); never converted into enemy level. Runs start at least at the party's highest creature unlock depth; any depth you have reached (or want to test) can be entered."
          onCommit={(v) => set({ realmDepth: v ?? 1 })}
        />
        <label className="settings-field">
          <span className="settings-field-label">
            Realm Instability (0–5)
            <InfoTip label="Realm Instability">The game's real name is Realm Instability (0 = off, 1–5 after the RD 33 story boss; some players call it insanity). Eligible non-boss enemies get a labeled approx 15% fusion chance per level (capped 75%); 2 extra Realm Properties per level are counted but not simulated; no flat stat/level multiplier is applied.</InfoTip>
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
          <InfoTip label="Baselines">Baseline bonuses assumed in derived stats. Personality is assumed changed; Guild and Mastery are late-game systems (off); Codex knowledge rank C is off unless you farmed it.</InfoTip>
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
