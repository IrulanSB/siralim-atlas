import { useEffect, useState } from 'react';
import { RotateCcw, Save, Sparkles, Trash2 } from 'lucide-react';
import { STAGE_META, STAGE_PRESET_IDS, isStagePresetId } from '../../lib/stagePresets';
import { FUSION_POLICIES, OPTIMIZER_MOVES, type FusionPolicy, type OptimizerMove } from '../../lib/sim/types';
import type { GearPolicy, OptimizeConfig, PartnerPoolScope } from '../../lib/sim/optimizerTypes';
import type { OptimizePreset } from '../../lib/optimizeStore';
import {
  OPTIMIZER_GEAR_POLICIES, OPTIMIZER_GOAL_PRESETS, OPTIMIZER_PARTNER_SCOPES, applyGlobalOptimizePreset,
  applyOptimizerGoalPreset, deleteGlobalOptimizePreset, hasGlobalOptimizeConfig, listGlobalOptimizePresets,
  readGlobalOptimizeConfig, resetGlobalOptimizeConfig, saveGlobalOptimizePreset, writeGlobalOptimizeConfig,
} from './settingsDefaults';
import { getLocalStorageSafe } from './settingsUtils';
import { InlineConfirm, NumberSettingField, SavedBadge, useSavedPulse } from './SettingsControls';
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

export function OptimizerDefaultsSection({ refreshKey }: { refreshKey: number }) {
  const [state, setState] = useState<OptimizerState>(loadOptimizerState);
  const [presetName, setPresetName] = useState('');
  const { saved, markSaved } = useSavedPulse();
  const { config, presets, hasStored } = state;

  useEffect(() => {
    setState(loadOptimizerState());
  }, [refreshKey]);

  const commit = (next: OptimizeConfig) => {
    const normalized = writeGlobalOptimizeConfig(next, getLocalStorageSafe());
    setState((prev) => ({ ...prev, config: normalized, hasStored: true }));
    markSaved();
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
    markSaved();
  };

  const onLoadPreset = (name: string) => {
    const next = applyGlobalOptimizePreset(name, getLocalStorageSafe());
    if (!next) return;
    setState((prev) => ({ ...prev, config: next, hasStored: true }));
    markSaved();
  };

  const onDeletePreset = (name: string) => {
    const next = deleteGlobalOptimizePreset(name, getLocalStorageSafe());
    setState((prev) => ({ ...prev, presets: next }));
    markSaved();
  };

  const onReset = () => {
    const defaults = resetGlobalOptimizeConfig(getLocalStorageSafe());
    setState((prev) => ({ ...prev, config: defaults, hasStored: false }));
    markSaved();
  };

  const stagePresetValue = config.stageId ?? '';
  const goalPresetKnown = OPTIMIZER_GOAL_PRESETS.some((p) => p.id === config.preset);

  return (
    <section
      className="settings-section"
      id={settingsSectionDomId('optimizer')}
      data-section-id="optimizer"
      aria-labelledby="settings-optimizer-heading"
    >
      <div className="settings-section-head">
        <Sparkles size={13} aria-hidden="true" />
        <h3 id="settings-optimizer-heading">Optimizer defaults</h3>
        <SavedBadge saved={saved} />
        <button type="button" className="btn btn-sm btn-ghost settings-reset-btn" onClick={onReset} title="Reset global optimizer config (named presets kept)">
          <RotateCcw size={12} aria-hidden="true" /> Reset
        </button>
      </div>
      <p className="settings-note">
        Global fallback config for Optimize. {hasStored ? 'A global config is saved.' : 'Using built-in defaults.'}
        {' '}Per-build configs take precedence; per-build locks and required/banned lists stay on Optimize.
      </p>

      <div className="settings-grid settings-grid-2">
        <label className="settings-field" title="Goal weight preset saved in the global config.">
          <span>Goal preset</span>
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
        </label>
        <label className="settings-field" title="Gear replacement policy.">
          <span>Gear policy</span>
          <select
            className="select settings-select"
            value={config.gearPolicy}
            onChange={(e) => commit({ ...config, gearPolicy: e.target.value as GearPolicy })}
            aria-label="Optimizer gear policy"
          >
            {OPTIMIZER_GEAR_POLICIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="settings-field" title="How fusions are treated when picking the winner.">
          <span>Fusion policy</span>
          <select
            className="select settings-select"
            value={config.fusionPolicy}
            onChange={(e) => commit({ ...config, fusionPolicy: e.target.value as FusionPolicy })}
            aria-label="Optimizer fusion policy"
          >
            {FUSION_POLICIES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="settings-field" title="Where fusion partners are drawn from.">
          <span>Partner pool</span>
          <select
            className="select settings-select"
            value={config.partnerPoolScope}
            onChange={(e) => commit({ ...config, partnerPoolScope: e.target.value as PartnerPoolScope })}
            aria-label="Optimizer partner pool scope"
          >
            {OPTIMIZER_PARTNER_SCOPES.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="settings-field" title="Advisory stage planning caps for gear.">
          <span>Stage caps</span>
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
        <label className="settings-field" title="Lock the current specialization or let the optimizer choose.">
          <span>Specialization mode</span>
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
        <div className="settings-check-grid">
          {OPTIMIZER_MOVES.map((move) => (
            <label className="settings-check" key={move.id} title={move.hint}>
              <input
                type="checkbox"
                checked={config.moves[move.id] !== false}
                onChange={(e) => onMoveToggle(move.id, e.target.checked)}
              />
              <span>{move.label}</span>
            </label>
          ))}
        </div>
      </div>

      <div className="settings-subblock">
        <div className="settings-sub-label">Search bounds</div>
        <div className="settings-check-grid">
          <label className="settings-check" title="Score acquisition cost softly in the objective.">
            <input
              type="checkbox"
              checked={config.softCost}
              onChange={(e) => commit({ ...config, softCost: e.target.checked })}
            />
            <span>Soft acquisition cost</span>
          </label>
          <label className="settings-check" title="Restrict candidates by a hard Realm Depth cap.">
            <input
              type="checkbox"
              checked={config.hardRdEnabled}
              onChange={(e) => commit({ ...config, hardRdEnabled: e.target.checked })}
            />
            <span>Hard Realm Depth filter</span>
          </label>
          <label className="settings-check" title="Restrict candidates by a maximum acquisition cost.">
            <input
              type="checkbox"
              checked={config.maxCostEnabled}
              onChange={(e) => commit({ ...config, maxCostEnabled: e.target.checked })}
            />
            <span>Max acquisition cost filter</span>
          </label>
        </div>
        <div className="settings-grid settings-grid-2">
          <NumberSettingField
            label="Hard Realm Depth cap"
            value={config.hardRd}
            min={1}
            max={600}
            title="Hard RD cap used when the filter is enabled (1–600)."
            onCommit={(v) => commit({ ...config, hardRd: v ?? 1 })}
          />
          <NumberSettingField
            label="Max acquisition cost"
            value={config.maxCost}
            min={0}
            max={1000000000}
            title="Maximum acquisition cost used when the filter is enabled."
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
            <Save size={12} aria-hidden="true" /> Save global as preset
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
                    title="Load this preset as the global optimizer config"
                  >
                    Load
                  </button>
                  <InlineConfirm
                    label={<><Trash2 size={12} aria-hidden="true" /> Delete</>}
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
