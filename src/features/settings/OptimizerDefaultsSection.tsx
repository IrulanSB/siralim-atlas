import { useEffect, useState } from 'react';
import { RotateCcw, Save, Sparkles, Trash2 } from 'lucide-react';
import { STAGE_META, STAGE_PRESET_IDS, isStagePresetId } from '../../lib/stagePresets';
import { FUSION_POLICIES, OPTIMIZER_MOVES, type FusionPolicy, type OptimizerMove } from '../../lib/sim/types';
import type { GearPolicy, OptimizeConfig, PartnerPoolScope } from '../../lib/sim/optimizerTypes';
import type { OptimizePreset } from '../../lib/optimizeStore';
import {
  OPTIMIZER_GEAR_POLICIES, OPTIMIZER_GOAL_PRESETS, OPTIMIZER_PARTNER_SCOPES, OPTIMIZE_CONFIG_GLOBAL_KEY,
  applyGlobalOptimizePreset, applyOptimizerGoalPreset, deleteGlobalOptimizePreset, hasGlobalOptimizeConfig,
  listGlobalOptimizePresets, readGlobalOptimizeConfig, resetGlobalOptimizeConfig, saveGlobalOptimizePreset,
  writeGlobalOptimizeConfig,
} from './settingsDefaults';
import { getLocalStorageSafe } from './settingsUtils';
import { restoreStorageSnapshot, snapshotLocalKeys } from './settingsDataTools';
import {
  InfoTip, InlineConfirm, NumberSettingField, SettingsSectionHeader, type SettingsToastInput,
} from './SettingsControls';
import { settingsSectionDomId } from './settingsSections';

interface OptimizerState {
  config: OptimizeConfig;
  presets: OptimizePreset[];
  hasStored: boolean;
}

function loadOptimizerState(): OptimizerState {
  const storage = getLocalStorageSafe();
  return {
    config: readGlobalOptimizeConfig(storage),
    presets: listGlobalOptimizePresets(storage),
    hasStored: hasGlobalOptimizeConfig(storage),
  };
}

function savedDateLabel(savedAt: string): string {
  const t = Date.parse(savedAt);
  if (!Number.isFinite(t)) return '';
  try {
    return new Date(t).toISOString().slice(0, 10);
  } catch {
    return '';
  }
}

export interface OptimizerDefaultsSectionProps {
  refreshKey: number;
  onNotify: (toast: SettingsToastInput) => void;
}

export function OptimizerDefaultsSection({ refreshKey, onNotify }: OptimizerDefaultsSectionProps) {
  const [state, setState] = useState<OptimizerState>(loadOptimizerState);
  const [presetName, setPresetName] = useState('');
  const { config, presets, hasStored } = state;

  useEffect(() => {
    setState(loadOptimizerState());
  }, [refreshKey]);

  const commit = (next: OptimizeConfig) => {
    const normalized = writeGlobalOptimizeConfig(next, getLocalStorageSafe());
    setState((prev) => ({ ...prev, config: normalized, hasStored: true }));
  };

  const onGoalPreset = (id: string) => {
    if (OPTIMIZER_GOAL_PRESETS.some((p) => p.id === id)) {
      commit(applyOptimizerGoalPreset(config, id));
    } else {
      commit({ ...config, preset: id });
    }
  };

  const onMoveToggle = (id: OptimizerMove, on: boolean) => {
    commit({ ...config, moves: { ...config.moves, [id]: on } });
  };

  const onSavePreset = () => {
    const clean = presetName.trim();
    if (!clean) return;
    const next = saveGlobalOptimizePreset(clean, getLocalStorageSafe());
    setState((prev) => ({ ...prev, presets: next }));
    setPresetName('');
  };

  const onLoadPreset = (name: string) => {
    const next = applyGlobalOptimizePreset(name, getLocalStorageSafe());
    if (!next) return;
    setState((prev) => ({ ...prev, config: next, hasStored: true }));
  };

  const onDeletePreset = (name: string) => {
    const next = deleteGlobalOptimizePreset(name, getLocalStorageSafe());
    setState((prev) => ({ ...prev, presets: next }));
  };

  const onReset = () => {
    const storage = getLocalStorageSafe();
    const snapshot = snapshotLocalKeys(storage, [OPTIMIZE_CONFIG_GLOBAL_KEY]);
    const defaults = resetGlobalOptimizeConfig(storage);
    setState((prev) => ({ ...prev, config: defaults, hasStored: false }));
    onNotify({
      message: 'Optimize defaults restored. Named presets kept.',
      undo: () => { restoreStorageSnapshot(getLocalStorageSafe(), null, snapshot); },
    });
  };

  const stagePresetValue = config.stageId ?? '';
  const goalPresetKnown = OPTIMIZER_GOAL_PRESETS.some((p) => p.id === config.preset);
  const activePreset = OPTIMIZER_GOAL_PRESETS.find((p) => p.id === config.preset) ?? null;

  return (
    <section
      className="settings-section"
      id={settingsSectionDomId('optimize')}
      data-section-id="optimize"
      aria-labelledby="settings-optimize-heading"
    >
      <SettingsSectionHeader
        icon={<Sparkles size={14} />}
        title="Optimize"
        titleId="settings-optimize-heading"
        helper="Global fallback config for Optimize."
        tip="Per-build configs take precedence. Restoring defaults keeps named presets. Clear Optimizer data in Storage & backup to remove presets, results and configs."
        actions={(
          <InlineConfirm
            label={<><RotateCcw size={13} aria-hidden="true" /> Restore defaults</>}
            question="Restore Optimize defaults? Named presets stay."
            confirmLabel="Restore"
            onConfirm={onReset}
            tone="ghost"
            ariaLabel="Restore Optimize defaults"
          />
        )}
      />
      <div className="settings-inline-state" role="status">
        {hasStored ? 'Custom global config saved.' : 'Using built-in defaults.'}
      </div>

      <div className="settings-grid settings-grid-2">
        <label className="settings-field">
          <span className="settings-field-label">
            Goal preset
            <InfoTip label="Goal preset">Goal weight preset saved in the global config.</InfoTip>
          </span>
          <select
            className="select settings-select"
            value={config.preset}
            onChange={(e) => onGoalPreset(e.target.value)}
            aria-label="Optimizer goal preset"
          >
            {OPTIMIZER_GOAL_PRESETS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            {!goalPresetKnown ? (
              <option value={config.preset}>{config.preset === 'custom' ? 'Custom weights' : config.preset}</option>
            ) : null}
          </select>
          {activePreset ? (
            <span className="settings-hint">
              <strong>{activePreset.label}:</strong> {activePreset.tagline} <em>Gives up: {activePreset.sacrifices}</em>
            </span>
          ) : null}
        </label>
        <label className="settings-field">
          <span className="settings-field-label">
            Artifact, Nether &amp; gems
            <InfoTip label="Artifact, Nether & gems">Artifact, Nether & gem replacement policy used by Optimize.</InfoTip>
          </span>
          <select
            className="select settings-select"
            value={config.gearPolicy}
            onChange={(e) => commit({ ...config, gearPolicy: e.target.value as GearPolicy })}
            aria-label="Optimizer Artifact, Nether & gems policy"
          >
            {OPTIMIZER_GEAR_POLICIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="settings-field">
          <span className="settings-field-label">
            Fusion policy
            <InfoTip label="Fusion policy">How fusions are treated when picking the winner.</InfoTip>
          </span>
          <select
            className="select settings-select"
            value={config.fusionPolicy}
            onChange={(e) => commit({ ...config, fusionPolicy: e.target.value as FusionPolicy })}
            aria-label="Optimizer fusion policy"
          >
            {FUSION_POLICIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="settings-field">
          <span className="settings-field-label">
            Partner pool
            <InfoTip label="Partner pool">Where fusion partners are drawn from.</InfoTip>
          </span>
          <select
            className="select settings-select"
            value={config.partnerPoolScope}
            onChange={(e) => commit({ ...config, partnerPoolScope: e.target.value as PartnerPoolScope })}
            aria-label="Optimizer partner pool scope"
          >
            {OPTIMIZER_PARTNER_SCOPES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="settings-field">
          <span className="settings-field-label">
            Stage caps
            <InfoTip label="Stage caps">Advisory stage planning caps for Artifact, Nether &amp; gems.</InfoTip>
          </span>
          <select
            className="select settings-select"
            value={stagePresetValue}
            onChange={(e) => {
              const value = e.target.value;
              commit({ ...config, stageId: isStagePresetId(value) ? value : null });
            }}
            aria-label="Optimizer stage caps preset"
          >
            <option value="">None (uncapped)</option>
            {STAGE_PRESET_IDS.map((id) => (
              <option key={id} value={id}>{STAGE_META[id].label} · {STAGE_META[id].band}</option>
            ))}
          </select>
        </label>
        <label className="settings-field">
          <span className="settings-field-label">
            Specialization mode
            <InfoTip label="Specialization mode">Lock the current specialization or let the optimizer choose.</InfoTip>
          </span>
          <select
            className="select settings-select"
            value={config.specMode}
            onChange={(e) => commit({ ...config, specMode: e.target.value === 'choose' ? 'choose' : 'lock' })}
            aria-label="Optimizer specialization mode"
          >
            <option value="lock">Lock current specialization</option>
            <option value="choose">Choose specialization</option>
          </select>
        </label>
      </div>

      <div className="settings-subblock">
        <div className="settings-sub-label">Move groups</div>
        <p className="settings-hint">Nothing is selected by default: tick only what Optimize is allowed to change. Unchecked groups stay exactly as they are in your build.</p>
        <div className="settings-check-grid">
          {OPTIMIZER_MOVES.map((move) => (
            <label className="settings-check" key={move.id}>
              <input
                type="checkbox"
                checked={config.moves[move.id] !== false}
                onChange={(e) => onMoveToggle(move.id, e.target.checked)}
              />
              <span>
                {move.label}
                <InfoTip label={move.label}>{move.hint}</InfoTip>
              </span>
            </label>
          ))}
        </div>
      </div>

      <div className="settings-subblock">
        <div className="settings-sub-label">Build cost &amp; depth limits</div>
        <div className="settings-check-grid">
          <label className="settings-check">
            <input
              type="checkbox"
              checked={config.softCost}
              onChange={(e) => commit({ ...config, softCost: e.target.checked })}
            />
            <span>
              Value cheaper-to-build upgrades (soft cost)
              <InfoTip label="Value cheaper-to-build upgrades">Adds a ranking bonus when a build costs less than your current build. Build cost = Brimstone to craft/upgrade its artifacts + relic Piety / 5 + 100 per card copy. A build at one-third of your current cost gets the full bonus; it never blocks any candidate.</InfoTip>
            </span>
          </label>
          <label className="settings-check">
            <input
              type="checkbox"
              checked={config.hardRdEnabled}
              onChange={(e) => commit({ ...config, hardRdEnabled: e.target.checked })}
            />
            <span>
              Only use creatures unlocked by a Realm Depth
              <InfoTip label="Hard Realm Depth filter">Reject candidate creatures whose acquisition/unlock depth is above the cap below (for example, only creatures you can already catch at your progress point).</InfoTip>
            </span>
          </label>
          <label className="settings-check">
            <input
              type="checkbox"
              checked={config.maxCostEnabled}
              onChange={(e) => commit({ ...config, maxCostEnabled: e.target.checked })}
            />
            <span>
              Cap build cost (Brimstone-equivalent)
              <InfoTip label="Cap build cost">Reject any candidate whose estimated build cost is above the cap below. Build cost = Brimstone for artifact tiers/extra upgrade + relic Piety / 5 + 100 per card copy. This is a hard filter, not a score.</InfoTip>
            </span>
          </label>
        </div>
        <div className="settings-grid settings-grid-2">
          <NumberSettingField
            label="Max creature unlock depth (RD)"
            value={config.hardRd}
            min={1}
            max={99999}
            info="Creature unlock/acquisition depth must be at or below this Arbitrary Realm Depth (1–99999) when the filter is enabled; enter any depth you have reached to match your exact progress point."
            onCommit={(v) => commit({ ...config, hardRd: v ?? 1 })}
          />
          <NumberSettingField
            label="Max build cost (Brimstone-equivalent points)"
            value={config.maxCost}
            min={0}
            max={1000000000}
            info="Build-cost cap used when the filter is enabled: artifact Brimstone costs + relic Piety / 5 + 100 per card copy. 0 = free build only."
            onCommit={(v) => commit({ ...config, maxCost: v ?? 0 })}
          />
        </div>
      </div>

      <div className="settings-subblock">
        <div className="settings-sub-label">Named config presets · {presets.length}</div>
        <div className="settings-preset-save">
          <input
            type="text"
            className="input settings-text"
            value={presetName}
            maxLength={80}
            placeholder="Preset name"
            aria-label="Optimizer preset name"
            onChange={(e) => setPresetName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); onSavePreset(); } }}
          />
          <button type="button" className="btn btn-sm" onClick={onSavePreset} disabled={!presetName.trim()}>
            <Save size={13} aria-hidden="true" /> Save global as preset
          </button>
        </div>
        {presets.length === 0 ? (
          <p className="settings-hint">No saved optimizer presets yet.</p>
        ) : (
          <div className="settings-preset-list">
            {presets.map((preset) => (
              <div className="settings-preset-row" key={preset.name}>
                <div className="settings-row-text">
                  <div className="settings-row-title">{preset.name}</div>
                  {savedDateLabel(preset.savedAt) ? (
                    <div className="settings-row-sub">Saved {savedDateLabel(preset.savedAt)}</div>
                  ) : null}
                </div>
                <div className="settings-row-actions">
                  <button
                    type="button"
                    className="btn btn-sm btn-ghost"
                    onClick={() => onLoadPreset(preset.name)}
                  >
                    Load
                  </button>
                  <InlineConfirm
                    label={<><Trash2 size={13} aria-hidden="true" /> Delete</>}
                    question={`Delete “${preset.name}”?`}
                    confirmLabel="Delete"
                    onConfirm={() => onDeletePreset(preset.name)}
                    tone="ghost"
                    ariaLabel={`Delete optimizer preset ${preset.name}`}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
