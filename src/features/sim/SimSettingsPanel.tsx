import { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAppData } from '../../lib/data';
import { describeScenario, resolveSimScenario } from '../../lib/sim/scenarios';
import type { SimOptions } from '../../lib/sim/types';
import { DraftNumberInput } from './EncounterBuilder';
import {
  ScenarioNotices,
  ScenarioSummaryButton,
  scenarioGateTag,
  scenarioLevelLine,
  scenarioNoticeLines,
  scenarioRdTag,
} from './ScenarioPicker';
import './sim.css';

interface Props {
  options: SimOptions;
  onChange: (next: SimOptions) => void;
  compact?: boolean;
  /** Set false when the host page renders its own scenario target card (e.g. Optimize run bar). */
  showScenario?: boolean;
  /** Set false when the host page already shows the resolved scenario strip/notices (Numbers). */
  showScenarioResolved?: boolean;
}

function fmt(n: number): string {
  return n.toLocaleString('en-US');
}

export function SimSettingsPanel({ options, onChange, compact = false, showScenario = true, showScenarioResolved = true }: Props) {
  const { data, index } = useAppData();
  const set = (patch: Partial<SimOptions>) => onChange({ ...options, ...patch });
  const setBaseline = (patch: Partial<SimOptions['baseline']>) => onChange({ ...options, baseline: { ...options.baseline, ...patch } });
  const setDummy = (patch: Partial<SimOptions['dummy']>) => onChange({ ...options, dummy: { ...options.dummy, ...patch } });

  const resolved = useMemo(() => resolveSimScenario(options, data, index), [options, data, index]);
  const summary = useMemo(() => describeScenario(resolved), [resolved]);
  const autoResolved = useMemo(
    () => resolveSimScenario({ ...options, enemyLevel: null }, data, index),
    [options, data, index],
  );

  const levelLine = scenarioLevelLine(resolved, options);
  const gateTag = scenarioGateTag(resolved);
  const rdTag = scenarioRdTag(resolved, options);
  const notices = scenarioNoticeLines(resolved, options);
  const isDummyLike = resolved.kind === 'dummy' || resolved.kind === 'fallback-dummy';
  const isLibrary = resolved.kind === 'library';
  const def = resolved.scenarioDef;
  const allyFixed = isLibrary && !!def && (def.allyLevel != null || def.category === 'gate');
  const enemyFixed = isLibrary && !!def && (def.category === 'gate' || def.enemyLevel != null);
  const enemyDisabled = isDummyLike;
  const enemyOverrideActive = options.enemyLevel != null && !isDummyLike;
  const enemyAuto = autoResolved.enemyLevel;
  const enemyAutoLabel = enemyDisabled
    ? 'not used'
    : enemyFixed
      ? `${gateTag ? `${gateTag} · ` : 'scenario '}Lv ${fmt(enemyAuto)}`
      : 'same as Level';

  const dummyOverrideBits: string[] = [];
  if (options.dummy.hp != null) dummyOverrideBits.push(`HP ${fmt(options.dummy.hp)}`);
  if (options.dummy.defense != null) dummyOverrideBits.push(`DEF ${fmt(options.dummy.defense)}`);

  const enemyHelper = enemyDisabled
    ? 'The training dummy has no enemy turns, so enemy level is not used.'
    : enemyOverrideActive
      ? `Explicit override active at enemy Lv ${fmt(resolved.enemyLevel)}${enemyFixed ? ` (scenario default is Lv ${fmt(enemyAuto)}${gateTag ? ` for ${gateTag}` : ''}).` : '.'} Leave blank to restore the default.`
      : enemyFixed
        ? `Using scenario-fixed enemy Lv ${fmt(resolved.enemyLevel)}${gateTag ? ` (${gateTag}; allies are fixed at Lv ${fmt(resolved.allyLevel)})` : ''}. Enter a number to override.`
        : `Enemy level follows the scenario Level (Lv ${fmt(resolved.enemyLevel)}). Enter a number to override.`;
  const rdHelper = rdTag?.title
    ?? 'Realm Depth is metadata only: it never scales enemy level or blocks a scenario.';

  return (
    <div
      className={`sim-settings${compact ? ' is-compact' : ''}`}
      title="Simulator settings apply to Numbers, Optimize and Compare."
    >
      {showScenario && (
        <div className="sim-scenario-field">
          <ScenarioSummaryButton options={options} onChange={onChange} variant="field" compact={compact} />
        </div>
      )}

      {compact && notices.length > 0 && (
        <div className="sim-scenario-warnline" title={notices.join(' · ')}>
          <AlertTriangle size={11} aria-hidden="true" />
          <span>{notices[0]}{notices.length > 1 ? ` (+${notices.length - 1} more)` : ''}</span>
        </div>
      )}

      {!compact && showScenario && showScenarioResolved && (
        <div className={`sim-scenario-resolved${resolved.kind === 'fallback-dummy' ? ' is-warn' : ''}`} aria-live="polite">
          <div className="sim-scenario-resolved-head">
            <span className="sim-scenario-resolved-label"><strong>Resolved:</strong> {summary.label}</span>
            <span className="sim-scenario-levels">{levelLine}</span>
            {rdTag && (
              <span className={`sim-field-tag${rdTag.warn ? ' is-warn' : ''}`} title={rdTag.title}>{rdTag.text}</span>
            )}
          </div>
          <ScenarioNotices resolved={resolved} options={options} />
        </div>
      )}

      <label className="sim-field">
        <span>
          Level
          {!compact && allyFixed && (
            <em className="sim-field-tag" title={`This library scenario fixes the ally level at ${fmt(resolved.allyLevel)}.`}>
              fixed Lv {fmt(resolved.allyLevel)}
            </em>
          )}
        </span>
        <DraftNumberInput
          className="input sim-num"
          value={options.level}
          min={1}
          max={100000}
          onChange={(v) => set({ level: v ?? 1 })}
          ariaLabel="Level"
          title="Ally level (1–100000). Library scenarios with a fixed ally level (e.g. Gate of the Gods = Lv 100) ignore this."
        />
      </label>

      <label
        className={`sim-field${enemyDisabled ? ' is-disabled' : ''}`}
        title={enemyHelper}
      >
        <span>
          Enemy level
          {!compact && <em className="sim-field-note">blank = {enemyAutoLabel}</em>}
        </span>
        <DraftNumberInput
          className="input sim-num"
          value={options.enemyLevel}
          min={1}
          max={100000}
          allowBlank
          disabled={enemyDisabled}
          placeholder={enemyDisabled ? 'n/a' : 'auto'}
          onChange={(v) => set({ enemyLevel: v })}
          ariaLabel="Enemy level override"
          title={enemyHelper}
        />
      </label>

      <label className="sim-field" title={rdHelper}>
        <span>
          Realm Depth
          {!compact && rdTag && (
            <em className={`sim-field-tag${rdTag.warn ? ' is-warn' : ''}`} title={rdTag.title}>{rdTag.text}</em>
          )}
        </span>
        <DraftNumberInput
          className="input sim-num"
          value={options.realmDepth}
          min={1}
          max={99999}
          onChange={(v) => set({ realmDepth: v ?? 1 })}
          ariaLabel="Realm Depth"
          title={rdHelper}
        />
      </label>

      <label className="sim-field">
        <span>Turns</span>
        <DraftNumberInput
          className="input sim-num"
          value={options.horizon}
          min={1}
          max={20}
          onChange={(v) => set({ horizon: v ?? 1 })}
          ariaLabel="Turns"
          title="Turn horizon (1–20)."
        />
      </label>

      <label className="sim-field sim-field-gear">
        <span>Gear assumed</span>
        <select
          className="select select-sm"
          value={options.gearMode}
          onChange={(e) => set({ gearMode: e.target.value as SimOptions['gearMode'] })}
          aria-label="Gear assumed"
        >
          <option value="benchmark">Benchmark gear (tier 25 / gem 10 / relic 25)</option>
          <option value="max">Max gear (tier 50+ / gem 15 / relic 100)</option>
        </select>
      </label>

      {!compact && isDummyLike && (
        <>
          <label className="sim-field">
            <span>Dummy HP <em className="sim-field-note">blank = benchmark</em></span>
            <DraftNumberInput
              className="input sim-num"
              value={options.dummy.hp}
              min={1}
              max={1000000000}
              allowBlank
              placeholder="auto"
              onChange={(v) => setDummy({ hp: v })}
              ariaLabel="Dummy HP"
              title={resolved.kind === 'fallback-dummy'
                ? 'Dummy Health override; applies to the fallback training dummy. Blank uses the benchmark value.'
                : 'Dummy Health override; blank uses the benchmark value.'}
            />
          </label>
          <label className="sim-field">
            <span>Dummy Defense <em className="sim-field-note">blank = benchmark</em></span>
            <DraftNumberInput
              className="input sim-num"
              value={options.dummy.defense}
              min={0}
              max={1000000000}
              allowBlank
              placeholder="auto"
              onChange={(v) => setDummy({ defense: v })}
              ariaLabel="Dummy Defense"
              title={resolved.kind === 'fallback-dummy'
                ? 'Dummy Defense override; applies to the fallback training dummy. Blank uses the benchmark value.'
                : 'Dummy Defense override; blank uses the benchmark value.'}
            />
          </label>
        </>
      )}

      {!compact && (
        <div className="sim-settings-hints">
          <p className="sim-settings-hint"><strong>Enemy level:</strong> {enemyHelper}</p>
          <p className="sim-settings-hint"><strong>Realm Depth:</strong> {rdHelper}</p>
        </div>
      )}

      {compact && isDummyLike && dummyOverrideBits.length > 0 && (
        <div
          className="sim-dummy-chip"
          role="note"
          title="Dummy overrides are active in every simulator tab. Edit them in Numbers or clear them here."
        >
          <span className="sim-dummy-chip-text">
            Dummy {dummyOverrideBits.join(' · ')} <span className="sim-dummy-chip-hint">(edit in Numbers)</span>
          </span>
          <button
            type="button"
            className="link-btn sim-dummy-chip-clear"
            title="Reset dummy HP and Defense to benchmark values"
            onClick={() => setDummy({ hp: null, defense: null })}
          >
            Clear
          </button>
        </div>
      )}

      <div className="sim-baselines" role="group" aria-label="Baseline toggles">
        <span className="sim-baselines-label">Baselines (off = neutral)</span>
        <label className="sim-check"><input type="checkbox" checked={options.baseline.guildBonuses} onChange={(e) => setBaseline({ guildBonuses: e.target.checked })} /> Guild bonuses</label>
        <label className="sim-check" title="Assumes maxed 50 Mastery for all races when on"><input type="checkbox" checked={options.baseline.mastery} onChange={(e) => setBaseline({ mastery: e.target.checked })} /> Mastery (max 50)</label>
        <label className="sim-check" title="Knowledge rank C: +15% damage dealt and -15% damage taken (approximation)"><input type="checkbox" checked={options.baseline.knowledge} onChange={(e) => setBaseline({ knowledge: e.target.checked })} /> Knowledge rank C</label>
        <label className="sim-check" title="Optimal personality: +40% class primary stat, 20% lowest other stat instead of 30% all"><input type="checkbox" checked={options.baseline.personality} onChange={(e) => setBaseline({ personality: e.target.checked })} /> Optimal personality</label>
      </div>

      <div className="sim-settings-scope">Applies to Numbers · Optimize · Compare</div>
    </div>
  );
}
