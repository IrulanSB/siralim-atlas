import type { SimOptions } from '../../lib/sim/types';
import './sim.css';

interface Props {
  options: SimOptions;
  onChange: (next: SimOptions) => void;
  compact?: boolean;
}

export function SimSettingsPanel({ options, onChange, compact = false }: Props) {
  const set = (patch: Partial<SimOptions>) => onChange({ ...options, ...patch });
  const setBaseline = (patch: Partial<SimOptions['baseline']>) => onChange({ ...options, baseline: { ...options.baseline, ...patch } });
  const setDummy = (patch: Partial<SimOptions['dummy']>) => onChange({ ...options, dummy: { ...options.dummy, ...patch } });
  return (
    <div className={`sim-settings${compact ? ' is-compact' : ''}`}>
      <label className="sim-field">
        <span>Scenario</span>
        <select className="select select-sm" value={options.scenario} onChange={(e) => set({ scenario: e.target.value as SimOptions['scenario'] })}>
          <option value="dummy">Training dummy (no enemy turns)</option>
          <option value="realm">Realm pack (6 benchmark enemies)</option>
          <option value="boss">Benchmark boss (1 tough enemy)</option>
        </select>
      </label>
      <label className="sim-field">
        <span>Level</span>
        <input className="input sim-num" type="number" min={1} max={100000} value={options.level}
          onChange={(e) => set({ level: Math.max(1, Math.min(100000, Math.round(Number(e.target.value) || 1))) })} />
      </label>
      <label className="sim-field">
        <span>Turns</span>
        <input className="input sim-num" type="number" min={1} max={20} value={options.horizon}
          onChange={(e) => set({ horizon: Math.max(1, Math.min(20, Math.round(Number(e.target.value) || 5))) })} />
      </label>
      <label className="sim-field">
        <span>Gear assumed</span>
        <select className="select select-sm" value={options.gearMode} onChange={(e) => set({ gearMode: e.target.value as SimOptions['gearMode'] })}>
          <option value="benchmark">Benchmark gear (tier 25 / gem 10 / relic 25)</option>
          <option value="max">Max gear (tier 50+ / gem 15 / relic 100)</option>
        </select>
      </label>
      {options.scenario === 'dummy' && !compact && (
        <>
          <label className="sim-field">
            <span>Dummy HP (blank = benchmark)</span>
            <input className="input sim-num" type="number" min={1} value={options.dummy.hp ?? ''} placeholder="auto"
              onChange={(e) => setDummy({ hp: e.target.value.trim() === '' ? null : Math.max(1, Math.round(Number(e.target.value) || 1)) })} />
          </label>
          <label className="sim-field">
            <span>Dummy Defense (blank = benchmark)</span>
            <input className="input sim-num" type="number" min={0} value={options.dummy.defense ?? ''} placeholder="auto"
              onChange={(e) => setDummy({ defense: e.target.value.trim() === '' ? null : Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
          </label>
        </>
      )}
      <div className="sim-baselines" role="group" aria-label="Baseline toggles">
        <span className="sim-baselines-label">Baselines (off = neutral)</span>
        <label className="sim-check"><input type="checkbox" checked={options.baseline.guildBonuses} onChange={(e) => setBaseline({ guildBonuses: e.target.checked })} /> Guild bonuses</label>
        <label className="sim-check" title="Assumes maxed 50 Mastery for all races when on"><input type="checkbox" checked={options.baseline.mastery} onChange={(e) => setBaseline({ mastery: e.target.checked })} /> Mastery (max 50)</label>
        <label className="sim-check" title="Knowledge rank C: +15% damage dealt and -15% damage taken (approximation)"><input type="checkbox" checked={options.baseline.knowledge} onChange={(e) => setBaseline({ knowledge: e.target.checked })} /> Knowledge rank C</label>
        <label className="sim-check" title="Optimal personality: +40% class primary stat, 20% lowest other stat instead of 30% all"><input type="checkbox" checked={options.baseline.personality} onChange={(e) => setBaseline({ personality: e.target.checked })} /> Optimal personality</label>
      </div>
    </div>
  );
}
