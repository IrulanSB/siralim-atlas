import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { Plus, Trash2, X } from 'lucide-react';
import { useAppData } from '../../lib/data';
import {
  MAX_ENCOUNTER_ENEMIES_PER_WAVE,
  MAX_ENCOUNTER_WAVES,
  MAX_ENEMY_GEMS,
  MAX_ENEMY_TRAITS,
  MAX_GEM_PROPERTIES,
} from '../../lib/sim/settings';
import type { ScenarioEnemySpec, SimEncounter, SimEnemyGem } from '../../lib/sim/types';
import { ClassDot } from '../../components/ui';
import { InfoTip } from '../../components/InfoTip';
import { spellFacts, type SpellFacts } from '../../lib/sim/effectTaxonomy';
import {
  SPELL_CHARGES_OPTIONS, SPELL_COVERAGE_OPTIONS, SPELL_ROLE_OPTIONS, SPELL_SORT_OPTIONS,
  compareSpellFacts, normalizeSpellSortId, spellMatchesFacetSelection,
  type SpellFacetSelection, type SpellSortId,
} from '../../lib/spellFilters';

/* ---------------------------------------------------------------------------
 * Shared draft-friendly number input
 * Keeps the raw text while focused so typing is never fought by clamping, while
 * committing normalized values to the parent on each valid change and on blur.
 * ------------------------------------------------------------------------- */
export interface DraftNumberInputProps {
  value: number | null;
  onChange: (value: number | null) => void;
  min: number;
  max: number;
  allowBlank?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  id?: string;
  disabled?: boolean;
}

export function DraftNumberInput({
  value, onChange, min, max, allowBlank = false, placeholder, ariaLabel, className = '', id, disabled = false,
}: DraftNumberInputProps) {
  const [focused, setFocused] = useState(false);
  const [text, setText] = useState(value == null ? '' : String(value));
  const clamp = (n: number) => Math.max(min, Math.min(max, Math.round(n)));
  const shown = focused ? text : (value == null ? '' : String(value));

  const handleFocus = () => {
    setFocused(true);
    setText(value == null ? '' : String(value));
  };
  const handleChange = (raw: string) => {
    setText(raw);
    const trimmed = raw.trim();
    if (trimmed === '') {
      if (allowBlank && value != null) onChange(null);
      return;
    }
    const n = Number(trimmed);
    if (!Number.isFinite(n)) return;
    const next = clamp(n);
    if (next !== value) onChange(next);
  };
  const handleBlur = () => {
    setFocused(false);
    const trimmed = text.trim();
    if (trimmed === '') {
      if (allowBlank) {
        if (value != null) onChange(null);
      } else if (value == null) {
        onChange(clamp(min));
      }
      return;
    }
    const n = Number(trimmed);
    const next = clamp(Number.isFinite(n) ? n : (value ?? min));
    if (next !== value) onChange(next);
  };

  return (
    <input
      id={id}
      className={className}
      type="number"
      inputMode="numeric"
      min={min}
      max={max}
      value={shown}
      placeholder={placeholder}
      aria-label={ariaLabel}
      disabled={disabled}
      onFocus={handleFocus}
      onChange={(e) => handleChange(e.target.value)}
      onBlur={handleBlur}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.repeat) (e.target as HTMLInputElement).blur();
      }}
    />
  );
}

/* ---------------------------------------------------------------------------
 * Encounter builder model helpers
 * ------------------------------------------------------------------------- */
export function emptyEncounter(): SimEncounter {
  return { waves: [[{ creatureId: null }]] };
}

export function cloneEncounterForBuilder(input: SimEncounter | null | undefined): SimEncounter {
  const fallback = emptyEncounter();
  if (!input || !Array.isArray(input.waves)) return fallback;
  const waves: ScenarioEnemySpec[][] = [];
  for (const rawWave of input.waves.slice(0, MAX_ENCOUNTER_WAVES)) {
    if (!Array.isArray(rawWave)) continue;
    const enemies: ScenarioEnemySpec[] = [];
    for (const rawEnemy of rawWave.slice(0, MAX_ENCOUNTER_ENEMIES_PER_WAVE)) {
      if (!rawEnemy || typeof rawEnemy !== 'object') continue;
      const enemy: ScenarioEnemySpec = { ...rawEnemy };
      if (rawEnemy.traitIds) enemy.traitIds = [...rawEnemy.traitIds];
      if (rawEnemy.gems) {
        enemy.gems = rawEnemy.gems.map((g) => ({
          spellId: g.spellId,
          tier: g.tier,
          ...(g.propertyIds ? { propertyIds: [...g.propertyIds] } : {}),
        }));
      }
      enemies.push(enemy);
    }
    if (enemies.length > 0) waves.push(enemies);
  }
  if (waves.length === 0) return fallback;
  const out: SimEncounter = { waves };
  if (typeof input.label === 'string' && input.label.trim()) out.label = input.label.slice(0, 120);
  return out;
}

export function countEncounterValid(encounter: SimEncounter | null | undefined): {
  waves: number; enemies: number; validWaves: number; validEnemies: number;
} {
  const waves = Array.isArray(encounter?.waves) ? encounter!.waves : [];
  let enemies = 0;
  let validEnemies = 0;
  let validWaves = 0;
  for (const wave of waves) {
    if (!Array.isArray(wave)) continue;
    let waveValid = 0;
    for (const enemy of wave) {
      enemies += 1;
      if (enemy && typeof enemy.creatureId === 'string' && enemy.creatureId.trim()) {
        validEnemies += 1;
        waveValid += 1;
      }
    }
    if (waveValid > 0) validWaves += 1;
  }
  return { waves: waves.length, enemies, validWaves, validEnemies };
}

/* ---------------------------------------------------------------------------
 * Compact searchable combobox (no nested modal; Escape closes the list only)
 * ------------------------------------------------------------------------- */
interface SearchOption {
  id: string;
  label: string;
  sub?: string;
  meta?: string;
  klass?: string;
  search?: string;
  /** Spell taxonomy facts for the spell chooser. */
  facts?: SpellFacts;
}

interface SearchSelectProps {
  options: SearchOption[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
  ariaLabel: string;
  allowClear?: boolean;
  clearLabel?: string;
  maxRender?: number;
  className?: string;
  disabled?: boolean;
}

function SearchSelect({
  options, value, onChange, placeholder, ariaLabel, allowClear = false, clearLabel = 'Clear selection',
  maxRender = 50, className = '', disabled = false,
}: SearchSelectProps) {
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const selected = value ? options.find((o) => o.id === value) : undefined;
  const selectedLabel = selected?.label ?? '';
  const [text, setText] = useState(selectedLabel);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);

  useEffect(() => {
    if (!open) setText(selectedLabel);
  }, [selectedLabel, open]);

  const query = text.trim().toLowerCase();
  const untouchedSelection = !!selected && text === selected.label;
  const filtering = query.length > 0 && !untouchedSelection;
  const filtered = useMemo(() => {
    if (!filtering) return options;
    const terms = query.split(/\s+/).filter(Boolean);
    return options.filter((o) => {
      const hay = `${o.label} ${o.sub ?? ''} ${o.meta ?? ''} ${o.search ?? ''}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [options, query, filtering]);

  const visible = filtered.slice(0, maxRender);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${Math.min(cursor, Math.max(0, visible.length - 1))}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [cursor, open, visible.length]);

  const close = () => {
    setOpen(false);
    setText(selectedLabel);
  };
  const choose = (opt: SearchOption) => {
    onChange(opt.id);
    setOpen(false);
    setText(value ? opt.label : '');
    inputRef.current?.blur();
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setCursor((c) => Math.min(Math.max(0, filtered.length - 1), c + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => Math.max(0, c - 1));
    } else if (e.key === 'Enter') {
      if (e.repeat) return;
      if (open && filtered.length > 0) {
        e.preventDefault();
        choose(filtered[Math.min(cursor, filtered.length - 1)]);
      }
    } else if (e.key === 'Escape') {
      if (open && !e.repeat) {
        e.preventDefault();
        e.stopPropagation();
        close();
        inputRef.current?.blur();
      }
    }
  };

  return (
    <div className={`enb-combo${open ? ' is-open' : ''} ${className}`}>
      <input
        ref={inputRef}
        className="input enb-combo-input"
        type="text"
        value={text}
        placeholder={placeholder}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        onFocus={(e) => { setOpen(true); setCursor(0); e.currentTarget.select(); }}
        onChange={(e) => { setText(e.target.value); setOpen(true); setCursor(0); }}
        onBlur={close}
        onKeyDown={onKeyDown}
      />
      {allowClear && value !== '' && !disabled && (
        <button
          type="button"
          className="enb-combo-clear"
          aria-label={clearLabel}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => { onChange(''); setText(''); setOpen(false); inputRef.current?.blur(); }}
        >
          <X size={12} aria-hidden="true" />
        </button>
      )}
      {open && !disabled && (
        <div ref={listRef} className="enb-combo-list" role="listbox" id={listId} aria-label={ariaLabel}>
          {visible.length === 0 && <div className="enb-combo-empty">No matches. Try a shorter or different search.</div>}
          {visible.map((o, i) => (
            <button
              type="button"
              key={o.id}
              role="option"
              aria-selected={o.id === value}
              data-idx={i}
              className={`enb-combo-option${i === cursor ? ' is-cursor' : ''}${o.id === value ? ' is-selected' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setCursor(i)}
              onClick={() => choose(o)}
            >
              {o.klass && <ClassDot klass={o.klass} />}
              <span className="enb-combo-opt-main">
                <span className="enb-combo-opt-label">{o.label}</span>
                {o.sub && <span className="enb-combo-opt-sub">{o.sub}</span>}
              </span>
              {o.meta && <span className="enb-combo-opt-meta">{o.meta}</span>}
            </button>
          ))}
          {filtered.length > maxRender && (
            <div className="enb-combo-more">Showing {maxRender} of {filtered.length} — keep typing to narrow.</div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * Spell searchable combobox with taxonomy filters + sort
 * ------------------------------------------------------------------------- */
const SPELL_CLASS_CHOICES = ['Chaos', 'Death', 'Life', 'Nature', 'Sorcery'] as const;
// Full bidirectional spell sort list (name/damage/charges/new in both directions + recommended).
const ENB_SPELL_SORT_OPTIONS = SPELL_SORT_OPTIONS;

function SpellSearchSelect({
  options, value, onChange, placeholder, ariaLabel, maxRender = 60, disabled = false,
}: {
  options: SearchOption[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string;
  ariaLabel: string;
  maxRender?: number;
  disabled?: boolean;
}) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const selected = value ? options.find((o) => o.id === value) : undefined;
  const selectedLabel = selected?.label ?? '';
  const [text, setText] = useState(selectedLabel);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [klassFilter, setKlassFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [coverageFilter, setCoverageFilter] = useState('');
  const [chargesFilter, setChargesFilter] = useState('');
  const [sort, setSort] = useState<SpellSortId>(() => normalizeSpellSortId('name-asc'));

  useEffect(() => {
    if (!open) setText(selectedLabel);
  }, [selectedLabel, open]);

  const query = text.trim().toLowerCase();
  const untouchedSelection = !!selected && text === selected.label;
  const filtering = query.length > 0 && !untouchedSelection;

  const selection = useMemo<SpellFacetSelection>(() => {
    const next: SpellFacetSelection = {};
    if (roleFilter) next.role = [roleFilter];
    if (coverageFilter) next.coverage = [coverageFilter];
    if (chargesFilter) next.charges = [chargesFilter];
    return next;
  }, [roleFilter, coverageFilter, chargesFilter]);
  const filtersActive = !!klassFilter || !!roleFilter || !!coverageFilter || !!chargesFilter;

  const filtered = useMemo(() => {
    const terms = filtering ? query.split(/\s+/).filter(Boolean) : [];
    const list = options.filter((o) => {
      const facts = o.facts;
      if (klassFilter && (facts?.klass ?? o.klass ?? '') !== klassFilter) return false;
      if (filtersActive && facts && !spellMatchesFacetSelection(facts, selection)) return false;
      if (terms.length > 0) {
        const hay = `${o.label} ${o.sub ?? ''} ${o.meta ?? ''} ${o.search ?? ''} ${facts?.searchText ?? ''}`.toLowerCase();
        if (!terms.every((t) => hay.includes(t))) return false;
      }
      return true;
    });
    if (sort !== 'name-asc') {
      return [...list].sort((a, b) => {
        if (a.facts && b.facts) return compareSpellFacts(a.facts, b.facts, sort) || a.label.localeCompare(b.label);
        return a.label.localeCompare(b.label);
      });
    }
    return list;
  }, [options, klassFilter, roleFilter, coverageFilter, chargesFilter, filtering, query, sort, filtersActive, selection]);

  const visible = filtered.slice(0, maxRender);

  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>(`[data-idx="${Math.min(cursor, Math.max(0, visible.length - 1))}"]`);
    el?.scrollIntoView({ block: 'nearest' });
  }, [cursor, open, visible.length]);

  const close = () => {
    setOpen(false);
    setText(selectedLabel);
  };
  const choose = (opt: SearchOption) => {
    onChange(opt.id);
    setOpen(false);
    setText(opt.label);
    inputRef.current?.blur();
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLInputElement>) => {
    if (e.defaultPrevented || e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setCursor((c) => Math.min(Math.max(0, filtered.length - 1), c + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor((c) => Math.max(0, c - 1));
    } else if (e.key === 'Enter') {
      if (e.repeat) return;
      if (open && filtered.length > 0) {
        e.preventDefault();
        choose(filtered[Math.min(cursor, filtered.length - 1)]);
      }
    } else if (e.key === 'Escape') {
      if (open && !e.repeat) {
        e.preventDefault();
        e.stopPropagation();
        close();
        inputRef.current?.blur();
      }
    }
  };

  const resetSpellFilters = () => {
    setKlassFilter('');
    setRoleFilter('');
    setCoverageFilter('');
    setChargesFilter('');
    setSort('name-asc');
    setCursor(0);
  };

  return (
    <div
      ref={rootRef}
      className={`enb-combo enb-spell-combo${open ? ' is-open' : ''}`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) close();
      }}
    >
      <input
        ref={inputRef}
        className="input enb-combo-input"
        type="text"
        value={text}
        placeholder={placeholder}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        onFocus={(e) => { setOpen(true); setCursor(0); e.currentTarget.select(); }}
        onChange={(e) => { setText(e.target.value); setOpen(true); setCursor(0); }}
        onKeyDown={onKeyDown}
      />
      {open && !disabled && (
        <div ref={listRef} className="enb-combo-list enb-spell-list" id={listId} aria-label={ariaLabel}>
          <div className="enb-spell-filterbar" role="group" aria-label="Spell filters">
            <select
              className="select select-sm"
              value={klassFilter}
              aria-label="Filter spells by class"
              onChange={(e) => { setKlassFilter(e.target.value); setCursor(0); }}
            >
              <option value="">All classes</option>
              {SPELL_CLASS_CHOICES.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
            <select
              className="select select-sm"
              value={roleFilter}
              aria-label="Filter spells by effect or role"
              onChange={(e) => { setRoleFilter(e.target.value); setCursor(0); }}
            >
              <option value="">All effects</option>
              {SPELL_ROLE_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
            <select
              className="select select-sm"
              value={coverageFilter}
              aria-label="Filter spells by coverage"
              onChange={(e) => { setCoverageFilter(e.target.value); setCursor(0); }}
            >
              <option value="">All coverage</option>
              {SPELL_COVERAGE_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
            <select
              className="select select-sm"
              value={chargesFilter}
              aria-label="Filter spells by charges"
              onChange={(e) => { setChargesFilter(e.target.value); setCursor(0); }}
            >
              <option value="">All charges</option>
              {SPELL_CHARGES_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
            <select
              className="select select-sm"
              value={sort}
              aria-label="Sort spells"
              onChange={(e) => { setSort(normalizeSpellSortId(e.target.value)); setCursor(0); }}
            >
              {ENB_SPELL_SORT_OPTIONS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
            {filtersActive && (
              <button type="button" className="link-btn enb-spell-reset" onClick={resetSpellFilters}>
                Reset filters
              </button>
            )}
          </div>
          {visible.length === 0 && <div className="enb-combo-empty">No spells match those filters.</div>}
          {visible.map((o, i) => (
            <button
              type="button"
              key={o.id}
              role="option"
              aria-selected={o.id === value}
              data-idx={i}
              className={`enb-combo-option${i === cursor ? ' is-cursor' : ''}${o.id === value ? ' is-selected' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setCursor(i)}
              onClick={() => choose(o)}
            >
              {o.klass && <ClassDot klass={o.klass} />}
              <span className="enb-combo-opt-main">
                <span className="enb-combo-opt-label">{o.label}</span>
                {o.sub && <span className="enb-combo-opt-sub">{o.sub}</span>}
              </span>
              {o.meta && <span className="enb-combo-opt-meta">{o.meta}</span>}
            </button>
          ))}
          {filtered.length > maxRender && (
            <div className="enb-combo-more">Showing {maxRender} of {filtered.length} — keep typing or filter to narrow.</div>
          )}
          {filtered.length > 0 && filtered.length <= maxRender && (
            <div className="enb-combo-more">{filtered.length} spell{filtered.length === 1 ? '' : 's'}</div>
          )}
        </div>
      )}
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * Enemy editor
 * ------------------------------------------------------------------------- */
const GEM_TIERS = Array.from({ length: 15 }, (_, i) => i + 1);

/** Mirrors the simulator's isBoss multipliers (see deriveEnemyWaves / legacy-boss benchmark). */
export const BOSS_MULTIPLIER_NOTE = 'Modeled boss multipliers (assumption): 25x HP, 1.25x Atk/Int, 1.15x Def, 0.9x Spd';

interface EnemyEditorProps {
  enemy: ScenarioEnemySpec;
  index: number;
  canRemove: boolean;
  creatureOptions: SearchOption[];
  traitOptions: SearchOption[];
  spellOptions: SearchOption[];
  propOptions: SearchOption[];
  onChange: (next: ScenarioEnemySpec) => void;
  onRemove: () => void;
}

function EnemyEditor({
  enemy, index, canRemove, creatureOptions, traitOptions, spellOptions, propOptions, onChange, onRemove,
}: EnemyEditorProps) {
  const bossHintId = useId();
  const patch = (next: Partial<ScenarioEnemySpec>) => onChange({ ...enemy, ...next });
  const traits = enemy.traitIds ?? [];
  const gems = enemy.gems ?? [];
  const traitChoices = useMemo(
    () => traitOptions.filter((o) => !traits.includes(o.id)),
    [traitOptions, traits],
  );

  const setGems = (next: SimEnemyGem[]) => patch({ gems: next.length > 0 ? next : undefined });
  const addGem = () => {
    if (gems.length >= MAX_ENEMY_GEMS) return;
    setGems([...gems, { spellId: '', tier: 10 }]);
  };
  const updateGem = (gi: number, gemPatch: Partial<SimEnemyGem>) => {
    setGems(gems.map((g, i) => (i === gi ? { ...g, ...gemPatch } : g)));
  };
  const removeGem = (gi: number) => setGems(gems.filter((_, i) => i !== gi));
  const addGemProp = (gi: number, pid: string) => {
    const gem = gems[gi];
    if (!gem) return;
    const current = gem.propertyIds ?? [];
    if (current.length >= MAX_GEM_PROPERTIES || current.includes(pid)) return;
    updateGem(gi, { propertyIds: [...current, pid] });
  };
  const removeGemProp = (gi: number, pid: string) => {
    const gem = gems[gi];
    if (!gem) return;
    const rest = (gem.propertyIds ?? []).filter((x) => x !== pid);
    updateGem(gi, { propertyIds: rest.length > 0 ? rest : undefined });
  };
  const addTrait = (tid: string) => {
    if (!tid || traits.length >= MAX_ENEMY_TRAITS || traits.includes(tid)) return;
    patch({ traitIds: [...traits, tid] });
  };
  const removeTrait = (tid: string) => {
    const rest = traits.filter((x) => x !== tid);
    patch({ traitIds: rest.length > 0 ? rest : undefined });
  };

  return (
    <div className={`enb-enemy${enemy.isBoss === true ? ' is-boss' : ''}`}>
      <div className="enb-enemy-head">
        <span className="enb-enemy-num">Enemy {index + 1}</span>
        <input
          className="input enb-label-input"
          type="text"
          value={enemy.label ?? ''}
          placeholder="Label (optional)"
          maxLength={120}
          aria-label={`Enemy ${index + 1} label (optional)`}
          onChange={(e) => {
            const raw = e.target.value;
            patch({ label: raw.trim() ? raw : undefined });
          }}
        />
        <label className="sim-check enb-boss">
          <input
            type="checkbox"
            checked={enemy.isBoss === true}
            aria-describedby={bossHintId}
            onChange={(e) => patch({ isBoss: e.target.checked })}
          />
          Boss
        </label>
        <button
          type="button"
          className="icon-btn enb-icon-btn"
          aria-label={canRemove
            ? `Remove enemy ${index + 1}`
            : `Remove enemy ${index + 1} — each wave needs at least one enemy slot; remove the wave instead`}
          disabled={!canRemove}
          onClick={onRemove}
        >
          <Trash2 size={14} aria-hidden="true" />
        </button>
        <span className="enb-boss-hint" id={bossHintId}>{BOSS_MULTIPLIER_NOTE}</span>
      </div>

      <div className="enb-enemy-grid">
        <label className="enb-field">
          <span className="enb-field-label">Creature</span>
          <SearchSelect
            options={creatureOptions}
            value={enemy.creatureId ?? ''}
            onChange={(id) => patch({ creatureId: id || null })}
            placeholder="Search statted creatures…"
            ariaLabel={`Enemy ${index + 1} creature`}
            allowClear
            clearLabel={`Clear enemy ${index + 1} creature`}
          />
        </label>
        <label className="enb-field">
          <span className="enb-field-label">Fusion partner (optional)</span>
          <SearchSelect
            options={creatureOptions}
            value={enemy.fusionId ?? ''}
            onChange={(id) => patch({ fusionId: id || null })}
            placeholder="Search creature…"
            ariaLabel={`Enemy ${index + 1} fusion partner (optional)`}
            allowClear
            clearLabel={`Clear enemy ${index + 1} fusion partner`}
          />
        </label>
        <label className="enb-field enb-field-level">
          <span className="enb-field-label">
            Level override
            <InfoTip
              content="Optional level override (1–100000). Blank uses the simulator's enemy level."
              label="About level override"
              placement="bottom"
            />
          </span>
          <DraftNumberInput
            className="input enb-num"
            value={enemy.level ?? null}
            min={1}
            max={100000}
            allowBlank
            placeholder="auto"
            ariaLabel={`Enemy ${index + 1} level override`}
            onChange={(v) => patch({ level: v })}
          />
        </label>
        <label className="enb-field enb-field-level">
          <span className="enb-field-label">
            Artifact tier override
            <InfoTip
              content="Optional enemy artifact tier (1-50). Blank uses the modeled default."
              label="About enemy artifact tier override"
              placement="bottom"
            />
          </span>
          <DraftNumberInput
            className="input enb-num"
            value={enemy.artifactTier ?? null}
            min={1}
            max={50}
            allowBlank
            placeholder="auto"
            ariaLabel={`Enemy ${index + 1} artifact tier override`}
            onChange={(v) => patch({ artifactTier: v })}
          />
        </label>
      </div>

      <div className="enb-sub">
        <div className="enb-sub-head">
          <span className="enb-sub-label">Extra traits <em>{traits.length}/{MAX_ENEMY_TRAITS}</em></span>
        </div>
        {traits.length > 0 && (
          <div className="enb-chips">
            {traits.map((tid) => (
              <span className="enb-chip" key={tid}>
                {traitOptions.find((o) => o.id === tid)?.label ?? tid}
                <button
                  type="button"
                  className="enb-chip-x"
                  aria-label={`Remove trait ${traitOptions.find((o) => o.id === tid)?.label ?? tid} from enemy ${index + 1}`}
                  onClick={() => removeTrait(tid)}
                >
                  <X size={11} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div>
        )}
        {traits.length < MAX_ENEMY_TRAITS && (
          <SearchSelect
            options={traitChoices}
            value=""
            onChange={addTrait}
            placeholder="Add trait — search by name, class or family…"
            ariaLabel={`Add trait to enemy ${index + 1}`}
            maxRender={40}
          />
        )}
      </div>

      <div className="enb-sub">
        <div className="enb-sub-head">
          <span className="enb-sub-label">Spell gems <em>{gems.length}/{MAX_ENEMY_GEMS}</em></span>
          {gems.length < MAX_ENEMY_GEMS && (
            <button type="button" className="btn btn-sm enb-add-gem" onClick={addGem}>
              <Plus size={12} aria-hidden="true" /> Add gem
            </button>
          )}
        </div>
        {gems.length === 0 && <p className="enb-note">No explicit Spell Gems; the enemy uses the modeled default loadout.</p>}
        {gems.map((gem, gi) => {
          const propIds = gem.propertyIds ?? [];
          const propChoices = propOptions.filter((p) => !propIds.includes(p.id));
          return (
            <div className="enb-gem" key={gi}>
              <div className="enb-gem-top">
                <SpellSearchSelect
                  options={spellOptions}
                  value={gem.spellId}
                  onChange={(id) => updateGem(gi, { spellId: id })}
                  placeholder="Search spell…"
                  ariaLabel={`Enemy ${index + 1} gem ${gi + 1} spell`}
                />
                <select
                  className="select select-sm enb-tier-select"
                  value={Math.max(1, Math.min(15, gem.tier || 10))}
                  aria-label={`Enemy ${index + 1} gem ${gi + 1} tier (1–15)`}
                  onChange={(e) => updateGem(gi, { tier: Math.max(1, Math.min(15, Number(e.target.value) || 1)) })}
                >
                  {GEM_TIERS.map((t) => <option key={t} value={t}>T{t}</option>)}
                </select>
                <button
                  type="button"
                  className="icon-btn enb-icon-btn"
                  aria-label={`Remove spell gem ${gi + 1} from enemy ${index + 1}`}
                  onClick={() => removeGem(gi)}
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
              <div className="enb-gem-props">
                {propIds.map((pid) => (
                  <span className="enb-chip" key={pid}>
                    {propOptions.find((p) => p.id === pid)?.label ?? pid}
                    <button
                      type="button"
                      className="enb-chip-x"
                      aria-label={`Remove property ${propOptions.find((p) => p.id === pid)?.label ?? pid} from gem ${gi + 1}`}
                      onClick={() => removeGemProp(gi, pid)}
                    >
                      <X size={11} aria-hidden="true" />
                    </button>
                  </span>
                ))}
                {propIds.length < MAX_GEM_PROPERTIES && (
                  <select
                    className="select select-sm enb-prop-select"
                    value=""
                    aria-label={`Add property to enemy ${index + 1} gem ${gi + 1} (optional)`}
                    onChange={(e) => { if (e.target.value) addGemProp(gi, e.target.value); }}
                  >
                    <option value="">Add property (optional)…</option>
                    {propChoices.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * Encounter builder
 * ------------------------------------------------------------------------- */
export interface EncounterBuilderProps {
  value: SimEncounter;
  onChange: (next: SimEncounter) => void;
}

export function EncounterBuilder({ value, onChange }: EncounterBuilderProps) {
  const { data } = useAppData();

  const creatureOptions = useMemo<SearchOption[]>(() => data.creatures
    .filter((c) => !!c.baseStats)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => ({
      id: c.id,
      label: c.name,
      sub: [c.klass, c.race].filter(Boolean).join(' · '),
      klass: c.klass || undefined,
      search: `${c.family} ${c.race} ${c.klass}`,
    })), [data.creatures]);

  const traitOptions = useMemo<SearchOption[]>(() => data.traits
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((t) => ({
      id: t.id,
      label: t.name,
      sub: [t.class, t.family].filter(Boolean).join(' · '),
      search: `${t.class ?? ''} ${t.family ?? ''}`,
    })), [data.traits]);

  const spellOptions = useMemo<SearchOption[]>(() => data.spells
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((s) => {
      const facts = spellFacts(s);
      const coverage = facts.coverage.tier === 'exact' ? 'Exact' : facts.coverage.hasUnmodeled ? 'Unmodeled' : 'Approx';
      return {
        id: s.id,
        label: s.name,
        sub: s.klass || undefined,
        meta: `${s.charges ?? '?'}c · ${coverage}`,
        klass: s.klass || undefined,
        search: `${s.klass} ${s.text} ${facts.searchText}`,
        facts,
      };
    }), [data.spells]);

  const propOptions = useMemo<SearchOption[]>(() => data.gemProps
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((p) => ({
      id: p.id,
      label: p.name,
      sub: p.god || p.materialName || undefined,
    })), [data.gemProps]);

  const waves: ScenarioEnemySpec[][] = value.waves.length > 0 ? value.waves : [[{ creatureId: null }]];
  const counts = countEncounterValid({ ...value, waves });

  const setLabel = (raw: string) => {
    const next: SimEncounter = { ...value, waves };
    if (raw.trim()) next.label = raw;
    else delete next.label;
    onChange(next);
  };
  const addWave = () => {
    if (waves.length >= MAX_ENCOUNTER_WAVES) return;
    onChange({ ...value, waves: [...waves, [{ creatureId: null }]] });
  };
  const removeWave = (wi: number) => {
    if (waves.length <= 1) return;
    onChange({ ...value, waves: waves.filter((_, i) => i !== wi) });
  };
  const addEnemy = (wi: number) => {
    if ((waves[wi]?.length ?? 0) >= MAX_ENCOUNTER_ENEMIES_PER_WAVE) return;
    onChange({ ...value, waves: waves.map((w, i) => (i === wi ? [...w, { creatureId: null }] : w)) });
  };
  const removeEnemy = (wi: number, ei: number) => {
    if ((waves[wi]?.length ?? 0) <= 1) return;
    onChange({ ...value, waves: waves.map((w, i) => (i === wi ? w.filter((_, j) => j !== ei) : w)) });
  };
  const updateEnemy = (wi: number, ei: number, nextEnemy: ScenarioEnemySpec) => {
    onChange({
      ...value,
      waves: waves.map((w, i) => (i === wi ? w.map((e, j) => (j === ei ? nextEnemy : e)) : w)),
    });
  };

  return (
    <div className="enb">
      <div className="enb-head">
        <label className="enb-label-field">
          <span className="enb-field-label">Encounter label (optional)</span>
          <input
            className="input"
            type="text"
            value={value.label ?? ''}
            placeholder="Custom encounter"
            maxLength={120}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <p className="enb-note">
          Build up to {MAX_ENCOUNTER_WAVES} waves of {MAX_ENCOUNTER_ENEMIES_PER_WAVE} enemies. Only statted creatures are listed; empty slots are ignored on Apply.
        </p>
      </div>

      <div className="enb-waves">
        {waves.map((wave, wi) => (
          <section className="enb-wave" key={wi} aria-label={`Wave ${wi + 1}`}>
            <div className="enb-wave-head">
              <div className="enb-wave-title">
                <strong>Wave {wi + 1}</strong>
                <span className="enb-wave-count">{wave.length}/{MAX_ENCOUNTER_ENEMIES_PER_WAVE} enemies</span>
              </div>
              <div className="enb-wave-actions">
                <button
                  type="button"
                  className="btn btn-sm"
                  disabled={wave.length >= MAX_ENCOUNTER_ENEMIES_PER_WAVE}
                  onClick={() => addEnemy(wi)}
                >
                  <Plus size={13} aria-hidden="true" /> Add enemy
                </button>
                <button
                  type="button"
                  className="btn btn-sm btn-ghost enb-remove-wave"
                  disabled={waves.length <= 1}
                  aria-label={waves.length <= 1
                    ? `Remove wave ${wi + 1} — an encounter needs at least one wave`
                    : `Remove wave ${wi + 1}`}
                  onClick={() => removeWave(wi)}
                >
                  <Trash2 size={13} aria-hidden="true" /> Remove wave
                </button>
              </div>
            </div>
            <div className="enb-enemies">
              {wave.map((enemy, ei) => (
                <EnemyEditor
                  key={ei}
                  enemy={enemy}
                  index={ei}
                  canRemove={wave.length > 1}
                  creatureOptions={creatureOptions}
                  traitOptions={traitOptions}
                  spellOptions={spellOptions}
                  propOptions={propOptions}
                  onChange={(next) => updateEnemy(wi, ei, next)}
                  onRemove={() => removeEnemy(wi, ei)}
                />
              ))}
            </div>
          </section>
        ))}
      </div>

      <div className="enb-foot">
        <button
          type="button"
          className="btn btn-sm"
          disabled={waves.length >= MAX_ENCOUNTER_WAVES}
          onClick={addWave}
        >
          <Plus size={13} aria-hidden="true" /> Add wave ({waves.length}/{MAX_ENCOUNTER_WAVES})
        </button>
        <span className={`enb-summary${counts.validEnemies === 0 ? ' is-warn' : ''}`}>
          {counts.validWaves} usable wave{counts.validWaves === 1 ? '' : 's'} · {counts.validEnemies} valid enem{counts.validEnemies === 1 ? 'y' : 'ies'}
          {counts.validEnemies === 0 ? ' — add at least one creature to apply' : ''}
        </span>
      </div>
    </div>
  );
}
