import { useMemo } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useAppData } from '../../lib/data';
import { describeScenario, resolveSimScenario } from '../../lib/sim/scenarios';
import type { SimOptions } from '../../lib/sim/types';
import { InfoTip } from '../../components/InfoTip';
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
    ? 'Training dummy has no enemy turns.'
    : enemyOverrideActive
      ? `Override: enemy Lv ${fmt(resolved.enemyLevel)}${enemyFixed ? ` (default Lv ${fmt(enemyAuto)}${gateTag ? ` · ${gateTag}` : ''}).` : '.'} Blank restores default.`
      : enemyFixed
        ? `Scenario-fixed enemy Lv ${fmt(resolved.enemyLevel)}${gateTag ? ` (${gateTag}; Ally Lv ${fmt(resolved.allyLevel)})` : ''}. Enter a number to override.`
        : `Follows Level (Lv ${fmt(resolved.enemyLevel)}). Enter a number to override.`;
  const rdHelper = rdTag?.title
    ?? 'Realm Depth is metadata only — never scales enemy level.';

  return (
    <div className={`sim-settings${compact ? ' is-compact' : ''}`}>
      {showScenario && (
        <div className="sim-scenario-field">
          <ScenarioSummaryButton options={options} onChange={onChange} variant="field" compact={compact} />
        </div>
      )}

      {compact && notices.length > 0 && (
        <div className="sim-scenario-warnline">
          <AlertTriangle size={11} aria-hidden="true" />
          {notices.length > 1 ? (
            <InfoTip
              plain
              placement="bottom"
              label={`Scenario notices: ${notices.join(' · ')}`}
              content={notices.join(' · ')}
            >
              <span>{notices[0]} (+{notices.length - 1} more)</span>
            </InfoTip>
          ) : (
            <span>{notices[0]}</span>
          )}
        </div>
      )}

      {!compact && showScenario && showScenarioResolved && (
        <div className={`sim-scenario-resolved${resolved.kind === 'fallback-dummy' ? ' is-warn' : ''}`} aria-live="polite">
          <div className="sim-scenario-resolved-head">
            <span className="sim-scenario-resolved-label"><strong>Resolved:</strong> {summary.label}</span>
            <span className="sim-scenario-levels">{levelLine}</span>
            {rdTag && (
              <span className={`sim-field-tag${rdTag.warn ? ' is-warn' : ''}`}>{rdTag.text}</span>
            )}
          </div>
          <ScenarioNotices resolved={resolved} options={options} />
        </div>
      )}

      <label className="sim-field">
        <span>
          Ally level
          <InfoTip
            content="Your party's creature level (1–100000): ally stats = level × base stat × personality. Gate of the Gods fixes allies at Lv 100; library scenarios with their own enemy level keep it, otherwise enemies match this level."
            label="About ally level"
            placement="bottom"
          />
          {!compact && allyFixed && (
            <InfoTip
              plain
              placement="bottom"
              label={`Fixed ally level: ${fmt(resolved.allyLevel)}`}
              content={`This library scenario fixes the ally level at ${fmt(resolved.allyLevel)}.`}
              triggerClassName="sim-field-tag"
            >
              fixed Lv {fmt(resolved.allyLevel)}
            </InfoTip>
          )}
        </span>
        <DraftNumberInput
          className="input sim-num"
          value={options.level}
          min={1}
          max={100000}
          onChange={(v) => set({ level: v ?? 1 })}
          ariaLabel="Ally level"
        />
      </label>

      <label className={`sim-field${enemyDisabled ? ' is-disabled' : ''}`}>
        <span>
          Enemy level
          {compact && <InfoTip content={enemyHelper} label="About enemy level" placement="bottom" />}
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
        />
      </label>

      <label className="sim-field">
        <span>
          Realm Depth
          {compact && <InfoTip content={rdHelper} label="About Realm Depth" placement="bottom" />}
          {!compact && rdTag && (
            <em className={`sim-field-tag${rdTag.warn ? ' is-warn' : ''}`}>{rdTag.text}</em>
          )}
        </span>
        <DraftNumberInput
          className="input sim-num"
          value={options.realmDepth}
          min={1}
          max={99999}
          onChange={(v) => set({ realmDepth: v ?? 1 })}
          ariaLabel="Realm Depth"
        />
      </label>

      <label className="sim-field">
        <span>
          Turn horizon
          <InfoTip content="How many turns to simulate (1–20). Default 20 lets DoT, attrition and ramp strategies resolve." label="About turn horizon" placement="bottom" />
        </span>
        <DraftNumberInput
          className="input sim-num"
          value={options.horizon}
          min={1}
          max={20}
          onChange={(v) => set({ horizon: v ?? 1 })}
          ariaLabel="Turn horizon"
        />
      </label>

      <label className="sim-field sim-field-gear">
        <span>
          Gear assumed
          <InfoTip
            content={options.gearMode === 'max'
              ? 'Max gear assumes everything in Benchmark plus the post-tier-50 extra upgrade (Nether Stone slot), rank-100 Relics and card/Guild optimisation in Optimize. Numbers/Compare simulate the build actual equipped gear.'
              : 'Benchmark gear assumes: artifact at max normal tier 50 with all 3 stat slots and both trick slots filled with max materials, Spell Gem slots filled at tier 15, no Relics, no cards, no Guilds and no Nether Stone (Nether slot off). Optimizer fills/scorers to this assumption; Numbers/Compare simulate the build actual equipped gear.'}
            label="About gear assumed"
            placement="bottom"
          />
        </span>
        <select
          className="select select-sm"
          value={options.gearMode}
          onChange={(e) => set({ gearMode: e.target.value as SimOptions['gearMode'] })}
          aria-label="Gear assumed"
        >
          <option value="benchmark">Benchmark (T50 artifacts + max gems; no relics/cards/guilds/Nether)</option>
          <option value="max">Max (+ relics, Nether slot, cards/guilds)</option>
        </select>
      </label>

      {!compact && isDummyLike && (
        <>
          <label className="sim-field">
            <span>
              Dummy HP
              <InfoTip
                content={resolved.kind === 'fallback-dummy'
                  ? 'Dummy Health override; applies to the fallback training dummy. Blank uses the benchmark value.'
                  : 'Dummy Health override; blank uses the benchmark value.'}
                label="About Dummy HP"
                placement="bottom"
              />
              <em className="sim-field-note">blank = benchmark</em>
            </span>
            <DraftNumberInput
              className="input sim-num"
              value={options.dummy.hp}
              min={1}
              max={1000000000}
              allowBlank
              placeholder="auto"
              onChange={(v) => setDummy({ hp: v })}
              ariaLabel="Dummy HP"
            />
          </label>
          <label className="sim-field">
            <span>
              Dummy Defense
              <InfoTip
                content={resolved.kind === 'fallback-dummy'
                  ? 'Dummy Defense override; applies to the fallback training dummy. Blank uses the benchmark value.'
                  : 'Dummy Defense override; blank uses the benchmark value.'}
                label="About Dummy Defense"
                placement="bottom"
              />
              <em className="sim-field-note">blank = benchmark</em>
            </span>
            <DraftNumberInput
              className="input sim-num"
              value={options.dummy.defense}
              min={0}
              max={1000000000}
              allowBlank
              placeholder="auto"
              onChange={(v) => setDummy({ defense: v })}
              ariaLabel="Dummy Defense"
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
        <div className="sim-dummy-chip" role="note">
          <span className="sim-dummy-chip-text">
            Dummy {dummyOverrideBits.join(' · ')} <span className="sim-dummy-chip-hint">(edit in Numbers)</span>
          </span>
          <button
            type="button"
            className="link-btn sim-dummy-chip-clear"
            aria-label="Reset dummy HP and Defense to benchmark values"
            onClick={() => setDummy({ hp: null, defense: null })}
          >
            Clear
          </button>
        </div>
      )}

      <div className="sim-baselines" role="group" aria-label="Baseline toggles">
        <span className="sim-baselines-label">Baselines (off = neutral)</span>
        <label className="sim-check">
          <input type="checkbox" checked={options.baseline.personality} onChange={(e) => setBaseline({ personality: e.target.checked })} />
          <span>
            Optimal personality
            <InfoTip content="Assumes the creature's personality was changed: +40% class primary stat, 20% lowest other stat instead of 30% all stats (on by default)." label="About personality baseline" placement="bottom" />
          </span>
        </label>
        <label className="sim-check">
          <input type="checkbox" checked={options.baseline.knowledge} onChange={(e) => setBaseline({ knowledge: e.target.checked })} />
          <span>
            Codex knowledge rank C
            <InfoTip content="Rank-C Codex knowledge vs all enemies: +15% damage dealt and -15% damage taken. Off by default because it is farmed per species." label="About Knowledge baseline" placement="bottom" />
          </span>
        </label>
        <label className="sim-check">
          <input type="checkbox" checked={options.baseline.guildBonuses} onChange={(e) => setBaseline({ guildBonuses: e.target.checked })} />
          <span>
            Guild bonuses
            <InfoTip content="Assumes rank-50 Guild bonuses. Guilds are a late-game system; off by default." label="About Guild baseline" placement="bottom" />
          </span>
        </label>
        <label className="sim-check">
          <input type="checkbox" checked={options.baseline.mastery} onChange={(e) => setBaseline({ mastery: e.target.checked })} />
          <span>
            Mastery (max 50)
            <InfoTip content="Assumes maxed 50 Mastery for all races. Mastery is a late-game system; off by default." label="About Mastery baseline" placement="bottom" />
          </span>
        </label>
      </div>

      <div className="sim-settings-scope">Applies to Numbers · Optimize · Compare</div>
    </div>
  );
}
