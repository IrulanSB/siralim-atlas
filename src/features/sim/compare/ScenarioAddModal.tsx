import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Lock, Plus, Search } from 'lucide-react';
import { Modal } from '../../../components/ui';
import type { AppData, DataIndexes, ScenarioDef } from '../../../lib/types';
import type { SimOptions } from '../../../lib/sim/types';
import {
  findCompareScenarioDef,
  getCompareScenarioLibrary,
  pickKeyOf,
  scenarioDefBlockedReason,
  scenarioDefIsSimulatable,
  typeLabelForScenarioDef,
  type CompareScenarioPickSpec,
  type CurrentScenarioClassification,
} from '../../../lib/sim/compareScenarios';
import { describeScenario, resolveSimScenario } from '../../../lib/sim/scenarios';
import {
  applyInstabilityOverride, describeInstability, instabilityOptions,
} from '../../../lib/sim/instability';
import { GameIcon } from '../../../components/GameIcon';

const SCENARIO_CATEGORIES: { id: 'all' | ScenarioDef['category']; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'realm', label: 'Realm' },
  { id: 'gate', label: 'Gate of the Gods' },
  { id: 'master', label: 'Masters' },
  { id: 'story', label: 'Story' },
  { id: 'nether', label: 'Nether' },
  { id: 'falsegod', label: 'False Gods' },
];

export function ScenarioAddModal({
  open, mode, replaceIndex, replaceLabel, data, index, baseOptions, currentClass, blockedReasonFor, onApply, onClose,
  onCustomize, onBaseOptionsChange,
}: {
  open: boolean;
  mode: 'add' | 'replace';
  replaceIndex: number | null;
  replaceLabel: string | null;
  data: AppData;
  index: DataIndexes;
  baseOptions: SimOptions;
  currentClass: CurrentScenarioClassification;
  blockedReasonFor: (spec: CompareScenarioPickSpec, excludeIndex: number | null) => string | null;
  onApply: (spec: CompareScenarioPickSpec) => void;
  onClose: () => void;
  /** Opens the shared scenario picker / custom encounter builder (Current settings scenario). */
  onCustomize?: () => void;
  /** Update shared base options (e.g. Realm Instability 0–5) without leaving the modal. */
  onBaseOptionsChange?: (next: SimOptions) => void;
}) {
  const [category, setCategory] = useState<'all' | ScenarioDef['category']>('all');
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<CompareScenarioPickSpec | null>(null);
  const [limit, setLimit] = useState(30);
  const defs = useMemo(() => getCompareScenarioLibrary(data), [data]);

  useEffect(() => {
    if (!open) return;
    setCategory('all');
    setQuery('');
    setSelected(null);
    setLimit(30);
  }, [open, mode, replaceIndex]);

  if (!open) return null;
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = defs
    .filter((def) => {
      if (category !== 'all' && def.category !== category) return false;
      if (terms.length === 0) return true;
      const hay = `${def.name} ${def.realm ?? ''} ${def.group ?? ''} ${def.masterName ?? ''} ${def.traitName ?? ''} ${def.race ?? ''} ${def.description} ${(def.tags ?? []).join(' ')} ${def.id}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    })
    .slice()
    .sort((a, b) => {
      const ra = a.realmDepth ?? Number.MAX_SAFE_INTEGER;
      const rb = b.realmDepth ?? Number.MAX_SAFE_INTEGER;
      if (ra !== rb) return ra - rb;
      return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
    });

  const currentResolved = currentClass.resolved ?? resolveSimScenario(baseOptions, data, index);
  const builtins: { spec: CompareScenarioPickSpec; name: string; badge: string; desc: string }[] = [
    { spec: { kind: 'dummy' }, name: 'Training Dummy', badge: 'Dummy', desc: 'No enemy turns; measures raw damage, kill speed, consistency and party Speed.' },
    { spec: { kind: 'enemy-attack' }, name: 'Enemy attack benchmark', badge: 'Enemy attack', desc: 'Deterministic real-creature enemies that act and attack/cast.' },
    {
      spec: { kind: 'current' },
      name: `Current settings scenario — ${describeScenario(currentResolved).label}`,
      badge: 'Current',
      desc: currentClass.reason,
    },
  ];

  const selectedDef = selected?.kind === 'library' ? findCompareScenarioDef(data, index, selected.id) : null;
  const selectedBuiltin = selected ? builtins.find((b) => pickKeyOf(b.spec) === pickKeyOf(selected!)) : null;
  const selectedReason = selected ? blockedReasonFor(selected, mode === 'replace' ? replaceIndex : null) : null;
  const selectedLabel = selectedDef?.name ?? selectedBuiltin?.name ?? '';

  const choose = (spec: CompareScenarioPickSpec) => {
    setSelected(spec);
  };

  const modal = (
    <Modal
      open
      onClose={onClose}
      title={mode === 'replace' ? `Change scenario${replaceLabel ? ` — ${replaceLabel}` : ''}` : 'Add benchmark scenario'}
      subtitle="Choose a simulatable scenario. Profile-only entries cannot be simulated and legacy synthetic presets are not offered."
      size="lg"
      className="compare-scenario-modal"
      bodyClassName="compare-scenario-modal-body"
      footer={(
        <div className="compare-picker-foot">
          <span className="compare-picker-foot-note">
            {selectedLabel ? `Selected: ${selectedLabel}` : 'Select a scenario to continue'}
            {selectedReason ? ` · ${selectedReason}` : ''}
          </span>
          <div className="compare-scenario-modal-foot-actions">
            <button type="button" className="btn btn-sm" onClick={onClose}>Cancel</button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={!selected || !!selectedReason}
              onClick={() => { if (selected && !selectedReason) { onApply(selected); onClose(); } }}
            >
              {mode === 'replace' ? 'Replace scenario' : 'Add scenario'}
            </button>
          </div>
        </div>
      )}
    >
      <div className="compare-scenario-modal-inner">
        {(onCustomize || onBaseOptionsChange) && (
          <div className="compare-custom-scenario-row">
            <p>
              Real game content: {defs.length} library scenarios plus presets or a custom encounter / boss.
              {onBaseOptionsChange ? ' Shared run context: Instability fuses enemies (approx); Realm Property effects are not simulated.' : ''}
            </p>
            <div className="compare-custom-scenario-actions">
              {onBaseOptionsChange && (
                <label className="compare-run-field">
                  <span>
                    Instability (0–5)
                    <span className="sr-only"> — {describeInstability(baseOptions.instability ?? 0)}</span>
                  </span>
                  <select
                    className="select select-sm"
                    value={baseOptions.instability ?? 0}
                    onChange={(e) => onBaseOptionsChange(applyInstabilityOverride(baseOptions, Number(e.target.value)))}
                    aria-label="Realm Instability 0 to 5"
                  >
                    {instabilityOptions().map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {onCustomize && (
                <button type="button" className="btn btn-sm btn-gold" onClick={onCustomize}>
                  <Plus size={12} aria-hidden="true" /> Customize scenario / boss
                </button>
              )}
            </div>
          </div>
        )}
        <div className="compare-scenario-builtins" role="group" aria-label="Built-in benchmark scenarios">
          {builtins.map((b) => {
            const reason = blockedReasonFor(b.spec, mode === 'replace' ? replaceIndex : null);
            const active = selected != null && pickKeyOf(selected) === pickKeyOf(b.spec);
            return (
              <button
                key={pickKeyOf(b.spec)}
                type="button"
                className={`compare-scenario-builtin${active ? ' is-selected' : ''}${reason ? ' is-disabled' : ''}`}
                aria-pressed={active}
                disabled={!!reason}
                onClick={() => choose(b.spec)}
              >
                <span className="compare-scenario-builtin-head">
                  <strong>{b.name}</strong>
                  <span className="compare-badge is-type">{b.badge}</span>
                </span>
                <span className="compare-scenario-builtin-desc">{reason ?? b.desc}</span>
              </button>
            );
          })}
        </div>

        <div className="compare-picker-controls compare-scenario-modal-controls">
          <div className="compare-lib-filters">
            <div className="search-field">
              <Search size={13} aria-hidden="true" />
              <input
                type="search"
                placeholder="Search scenario library by name, realm, god, race…"
                value={query}
                onChange={(e) => { setQuery(e.target.value); setLimit(30); }}
                aria-label="Search benchmark scenarios"
              />
            </div>
          </div>
          <div className="chip-row compare-scenario-cat-row" role="tablist" aria-label="Scenario categories">
            {SCENARIO_CATEGORIES.map((cat) => {
              const count = cat.id === 'all' ? defs.length : defs.filter((d) => d.category === cat.id).length;
              if (count === 0) return null;
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={category === cat.id}
                  className={`chip${category === cat.id ? ' is-active' : ''}`}
                  onClick={() => { setCategory(cat.id); setLimit(30); }}
                >
                  {cat.label} <span className="chip-count">{count}</span>
                </button>
              );
            })}
          </div>
          <div className="compare-picker-count">
            {filtered.length} scenario{filtered.length === 1 ? '' : 's'}
            {defs.length === 0 ? ' · scenario library data is not available in this snapshot' : ''}
          </div>
        </div>

        <div className="compare-scenario-lib-list">
          {filtered.length === 0 ? (
            <p className="compare-picker-empty">No scenarios match that search or category.</p>
          ) : filtered.slice(0, limit).map((def) => {
            const spec: CompareScenarioPickSpec = { kind: 'library', id: def.id };
            const blocked = scenarioDefBlockedReason(def);
            const dupReason = blockedReasonFor(spec, mode === 'replace' ? replaceIndex : null);
            const reason = blocked ?? dupReason;
            const active = selected != null && pickKeyOf(selected) === pickKeyOf(spec);
            const simulatable = scenarioDefIsSimulatable(def);
            const bits: string[] = [typeLabelForScenarioDef(def)];
            if (def.category === 'gate') bits.push(`D${def.difficulty ?? 1} · Enemy Lv ${def.enemyLevel ?? '—'}`);
            if (def.realmDepth != null) bits.push(`RD ${def.realmDepth}`);
            if (def.statsPolicy) bits.push(`${def.statsPolicy} stats`);
            if (def.confidence) bits.push(def.confidence);
            return (
              <button
                key={def.id}
                type="button"
                className={`compare-scenario-lib-row${active ? ' is-selected' : ''}${reason ? ' is-disabled' : ''}`}
                aria-pressed={active}
                disabled={!!reason}
                onClick={() => choose(spec)}
              >
                <span className="compare-scenario-lib-icon" aria-hidden="true">
                  <GameIcon kind="emblem" id={def.realm ?? def.category} size={20} label={def.name} />
                </span>
                <span className="compare-scenario-lib-main">
                  <strong>{def.name}</strong>
                  <span className="compare-scenario-lib-meta">{bits.join(' · ')}</span>
                  <span className="sr-only"> — {reason ?? def.description}</span>
                </span>
                <span className="compare-scenario-lib-state">
                  {reason ? <><Lock size={11} aria-hidden="true" /> {reason}</> : active ? 'Selected' : simulatable ? 'Select' : ''}
                </span>
              </button>
            );
          })}
          {filtered.length > limit && (
            <div className="compare-load-more-wrap">
              <button type="button" className="btn btn-sm compare-load-more" onClick={() => setLimit((n) => n + 40)}>
                <Plus size={13} aria-hidden="true" /> Show more ({filtered.length - limit} remaining)
              </button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}
