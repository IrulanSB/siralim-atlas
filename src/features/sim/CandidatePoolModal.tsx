import { useEffect, useId, useMemo, useState } from 'react';
import { Check, Search, X } from 'lucide-react';
import { useAppData } from '../../lib/data';
import {
  BUILTIN_POOLS,
  creatureUnlockRd,
  resolveCandidatePool,
  themeForMode,
  type CandidateMode,
  type PoolDef,
  type ThemeId,
} from '../../lib/sim/candidatePools';
import type { Build, DataIndexes, Trait } from '../../lib/types';
import { Modal } from '../../components/ui';
import './optimize.css';

export interface OptimizerConstraints {
  requiredCreatures: string[];
  bannedCreatures: string[];
  requiredTraits: string[];
  bannedTraits: string[];
}

export interface CandidatePoolModalProps extends OptimizerConstraints {
  open: boolean;
  build: Build;
  mode: CandidateMode;
  customPoolIds: string[];
  /** Hard max Realm Depth filter currently active (null = no hard filter). */
  hardMaxRd: number | null;
  onChangeMode: (mode: CandidateMode) => void;
  onChangeCustomPoolIds: (ids: string[]) => void;
  onChangeConstraints: (next: OptimizerConstraints) => void;
  onClose: () => void;
}

const THEME_SHORT: Record<ThemeId, string> = {
  burning: 'Burning + Efreet',
  poison: 'Poison',
  bleed: 'Bleed',
  frozen: 'Frozen',
  debuffs: 'Debuffs',
  dodge: 'Dodge',
  barrier: 'Barrier',
  minions: 'Minions',
};

const GROUP_DEFS: { group: Exclude<PoolDef['group'], 'custom'>; title: string }[] = [
  { group: 'general', title: 'General' },
  { group: 'archetypes', title: 'Archetypes' },
  { group: 'classes', title: 'Classes' },
  { group: 'families', title: 'Families' },
  { group: 'origins', title: 'Origins' },
];

const CONSTRAINT_GROUPS: { field: keyof OptimizerConstraints; title: string; kind: 'creature' | 'trait' }[] = [
  { field: 'requiredCreatures', title: 'Required creatures', kind: 'creature' },
  { field: 'bannedCreatures', title: 'Banned creatures', kind: 'creature' },
  { field: 'requiredTraits', title: 'Required traits', kind: 'trait' },
  { field: 'bannedTraits', title: 'Banned traits', kind: 'trait' },
];

function normKey(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizePoolMode(mode: CandidateMode): CandidateMode {
  return mode === 'efreet-burning' ? 'theme:burning' : mode;
}

function displayPoolLabel(def: PoolDef): string {
  if (def.group === 'archetypes') {
    const theme = themeForMode(def.id);
    if (theme) return THEME_SHORT[theme];
  }
  return def.label;
}

/** Unique statted creature ids already used by the build as primaries or fusion partners. */
export function buildCreaturePoolIds(build: Build, index: DataIndexes): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const slot of build.party || []) {
    for (const id of [slot.creatureId, slot.fusionId]) {
      if (!id || seen.has(id)) continue;
      const c = index.creatureById.get(id);
      if (!c || !c.baseStats) continue;
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

export function CandidatePoolModal(props: CandidatePoolModalProps) {
  if (!props.open) return null;
  return <CandidatePoolModalInner {...props} />;
}

function CandidatePoolModalInner({
  build,
  mode: rawMode,
  customPoolIds,
  requiredCreatures,
  bannedCreatures,
  requiredTraits,
  bannedTraits,
  hardMaxRd,
  onChangeMode,
  onChangeCustomPoolIds,
  onChangeConstraints,
  onClose,
}: CandidatePoolModalProps) {
  const { data, index } = useAppData();
  const mode = normalizePoolMode(rawMode);
  const [tab, setTab] = useState<'pool' | 'constraints'>('pool');
  const [poolQuery, setPoolQuery] = useState('');
  const [customQuery, setCustomQuery] = useState('');
  const [customLimit, setCustomLimit] = useState(60);
  const [constraintQuery, setConstraintQuery] = useState('');
  const [constraintKind, setConstraintKind] = useState<'all' | 'creature' | 'trait'>('all');
  const [creatureLimit, setCreatureLimit] = useState(40);
  const [traitLimit, setTraitLimit] = useState(40);
  const baseId = useId();

  useEffect(() => { setCustomLimit(60); }, [customQuery]);
  useEffect(() => { setCreatureLimit(40); setTraitLimit(40); }, [constraintQuery, constraintKind]);

  const traitByName = useMemo(() => {
    const m = new Map<string, Trait>();
    for (const t of data.traits) m.set(normKey(t.name), t);
    return m;
  }, [data.traits]);

  const bannedCreatureIds = useMemo(() => {
    const ids = new Set<string>();
    for (const n of bannedCreatures) {
      const c = index.creatureByName.get(normKey(n));
      if (c) ids.add(c.id);
    }
    return ids;
  }, [bannedCreatures, index]);

  /* ---------------------------------------------------------------------- */
  /* Pool counts (live: apply hard RD + banned filters)                      */
  /* Built-in pools only depend on data/index/build/RD/banned, so custom     */
  /* checklists and required-list edits never rescan all built-in pools.     */
  /* ---------------------------------------------------------------------- */
  const builtinPoolCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const base = { data, index, build, hardMaxRd, bannedCreatureIds };
    for (const def of BUILTIN_POOLS) {
      counts.set(def.id, resolveCandidatePool({ ...base, mode: def.id }).eligibleCount);
    }
    return counts;
  }, [data, index, build, hardMaxRd, bannedCreatureIds]);

  const customEligible = useMemo(() => resolveCandidatePool({
    data,
    index,
    build,
    mode: 'custom',
    customIds: customPoolIds,
    hardMaxRd,
    bannedCreatureIds,
  }).eligibleCount, [data, index, build, customPoolIds, hardMaxRd, bannedCreatureIds]);

  const totalStatted = useMemo(
    () => data.creatures.reduce((n, c) => n + (c.baseStats ? 1 : 0), 0),
    [data.creatures],
  );

  const activeEligible = mode === 'custom' ? customEligible : (builtinPoolCounts.get(mode) ?? 0);
  const activeLabel = mode === 'custom' ? 'Custom pool' : (BUILTIN_POOLS.find((p) => p.id === mode)?.label ?? String(mode));
  const activeIsTheme = themeForMode(mode) != null;

  /* ---------------------------------------------------------------------- */
  /* Pool tab                                                                */
  /* ---------------------------------------------------------------------- */
  const poolQueryNorm = poolQuery.trim().toLowerCase();
  const groups = useMemo(() => {
    const terms = poolQueryNorm ? poolQueryNorm.split(/\s+/).filter(Boolean) : [];
    const matches = (def: PoolDef, label: string): boolean => {
      if (terms.length === 0) return true;
      const hay = `${label} ${def.label} ${def.description} ${(def.tags ?? []).join(' ')} ${def.id} ${def.group}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    };
    return GROUP_DEFS.map(({ group, title }) => {
      const defs = BUILTIN_POOLS.filter((p) => p.group === group);
      const filtered = defs.filter((def) => matches(def, displayPoolLabel(def)));
      return { group, title, total: defs.length, defs: filtered };
    }).filter((g) => g.defs.length > 0);
  }, [poolQueryNorm]);

  const customMatches = useMemo(() => {
    if (!poolQueryNorm) return true;
    const hay = `custom pool pick any creatures checklist ${customPoolIds.length}`.toLowerCase();
    return poolQueryNorm.split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
  }, [poolQueryNorm, customPoolIds.length]);

  const selectMode = (next: CandidateMode) => {
    if (next === 'custom' && customPoolIds.length === 0) {
      const ids = buildCreaturePoolIds(build, index);
      if (ids.length > 0) onChangeCustomPoolIds(ids);
    }
    onChangeMode(next);
  };

  const stattedCreatures = useMemo(
    () => data.creatures.filter((c) => !!c.baseStats).slice().sort((a, b) => a.name.localeCompare(b.name)),
    [data.creatures],
  );

  const customCreatures = useMemo(() => {
    const terms = customQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (terms.length === 0) return stattedCreatures;
    return stattedCreatures.filter((c) => {
      const hay = `${c.name} ${c.family} ${c.klass} ${c.traitName}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [stattedCreatures, customQuery]);

  const toggleCustomId = (id: string, checked: boolean) => {
    if (checked) {
      if (!customPoolIds.includes(id)) onChangeCustomPoolIds([...customPoolIds, id]);
    } else {
      onChangeCustomPoolIds(customPoolIds.filter((x) => x !== id));
    }
  };

  const removeCustomId = (id: string) => onChangeCustomPoolIds(customPoolIds.filter((x) => x !== id));

  /* ---------------------------------------------------------------------- */
  /* Constraints tab                                                         */
  /* ---------------------------------------------------------------------- */
  const constraintTotal = requiredCreatures.length + bannedCreatures.length + requiredTraits.length + bannedTraits.length;

  const constraintsFor = (field: keyof OptimizerConstraints): string[] => {
    switch (field) {
      case 'requiredCreatures': return requiredCreatures;
      case 'bannedCreatures': return bannedCreatures;
      case 'requiredTraits': return requiredTraits;
      case 'bannedTraits': return bannedTraits;
    }
  };

  const setConstraintField = (field: keyof OptimizerConstraints, list: string[]) => {
    onChangeConstraints({
      requiredCreatures: field === 'requiredCreatures' ? list : requiredCreatures,
      bannedCreatures: field === 'bannedCreatures' ? list : bannedCreatures,
      requiredTraits: field === 'requiredTraits' ? list : requiredTraits,
      bannedTraits: field === 'bannedTraits' ? list : bannedTraits,
    });
  };

  const removeConstraint = (field: keyof OptimizerConstraints, name: string) => {
    const key = normKey(name);
    setConstraintField(field, constraintsFor(field).filter((x) => normKey(x) !== key));
  };

  const toggleCreature = (name: string, target: 'required' | 'banned') => {
    const key = normKey(name);
    const isReq = requiredCreatures.some((x) => normKey(x) === key);
    const isBan = bannedCreatures.some((x) => normKey(x) === key);
    if (target === 'required') {
      if (isReq) {
        setConstraintField('requiredCreatures', requiredCreatures.filter((x) => normKey(x) !== key));
      } else {
        onChangeConstraints({
          requiredCreatures: [...requiredCreatures.filter((x) => normKey(x) !== key), name],
          bannedCreatures: bannedCreatures.filter((x) => normKey(x) !== key),
          requiredTraits,
          bannedTraits,
        });
      }
    } else if (isBan) {
      setConstraintField('bannedCreatures', bannedCreatures.filter((x) => normKey(x) !== key));
    } else {
      onChangeConstraints({
        requiredCreatures: requiredCreatures.filter((x) => normKey(x) !== key),
        bannedCreatures: [...bannedCreatures.filter((x) => normKey(x) !== key), name],
        requiredTraits,
        bannedTraits,
      });
    }
  };

  const toggleTrait = (name: string, target: 'required' | 'banned') => {
    const key = normKey(name);
    const isReq = requiredTraits.some((x) => normKey(x) === key);
    const isBan = bannedTraits.some((x) => normKey(x) === key);
    if (target === 'required') {
      if (isReq) {
        setConstraintField('requiredTraits', requiredTraits.filter((x) => normKey(x) !== key));
      } else {
        onChangeConstraints({
          requiredCreatures,
          bannedCreatures,
          requiredTraits: [...requiredTraits.filter((x) => normKey(x) !== key), name],
          bannedTraits: bannedTraits.filter((x) => normKey(x) !== key),
        });
      }
    } else if (isBan) {
      setConstraintField('bannedTraits', bannedTraits.filter((x) => normKey(x) !== key));
    } else {
      onChangeConstraints({
        requiredCreatures,
        bannedCreatures,
        requiredTraits: requiredTraits.filter((x) => normKey(x) !== key),
        bannedTraits: [...bannedTraits.filter((x) => normKey(x) !== key), name],
      });
    }
  };

  const constraintQueryNorm = constraintQuery.trim().toLowerCase();
  const creatureMatches = useMemo(() => {
    if (constraintKind === 'trait') return [];
    const terms = constraintQueryNorm ? constraintQueryNorm.split(/\s+/).filter(Boolean) : [];
    if (terms.length === 0) return stattedCreatures;
    return stattedCreatures.filter((c) => {
      const hay = `${c.name} ${c.family} ${c.klass} ${c.traitName}`.toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [stattedCreatures, constraintQueryNorm, constraintKind]);

  const sortedTraits = useMemo(() => [...data.traits].sort((a, b) => a.name.localeCompare(b.name)), [data.traits]);
  const traitMatches = useMemo(() => {
    if (constraintKind === 'creature') return [];
    const terms = constraintQueryNorm ? constraintQueryNorm.split(/\s+/).filter(Boolean) : [];
    if (terms.length === 0) return sortedTraits;
    return sortedTraits.filter((t) => {
      const hay = `${t.name} ${t.creature} ${t.class} ${t.family} ${t.text}`.toLowerCase();
      return terms.every((term) => hay.includes(term));
    });
  }, [sortedTraits, constraintQueryNorm, constraintKind]);

  const tabId = (name: 'pool' | 'constraints') => `${baseId}-tab-${name}`;
  const panelId = `${baseId}-panel`;

  const footer = (
    <div className="cnp-foot">
      <div className="cnp-foot-preview">
        <span className="cnp-foot-title">
          {activeLabel} · {activeEligible.toLocaleString('en-US')} eligible
          {mode === 'custom' ? ` · ${customPoolIds.length} selected` : ''}
        </span>
        <span className="cnp-foot-sub">
          {constraintTotal > 0 ? `${constraintTotal} required/banned item${constraintTotal === 1 ? '' : 's'}` : 'No required/banned items'}
          {' · '}
          {hardMaxRd != null ? `Hard RD ≤ ${hardMaxRd}` : 'No hard RD filter'}
        </span>
      </div>
      <div className="cnp-foot-actions">
        <button type="button" className="btn btn-sm btn-primary" onClick={onClose}>Done</button>
      </div>
    </div>
  );

  return (
    <Modal
      open
      onClose={onClose}
      title="Creature pool & constraints"
      subtitle="Choose which creatures the optimizer may use, and optionally require or ban specific creatures or traits. Changes apply immediately."
      size="xl"
      className="cnp-modal"
      bodyClassName="cnp-body"
      footer={footer}
    >
      <div className="scn-tabs cnp-tabs" role="tablist" aria-label="Creature pool and constraints">
        <button
          type="button"
          role="tab"
          id={tabId('pool')}
          aria-selected={tab === 'pool'}
          aria-controls={panelId}
          className={`scn-tab${tab === 'pool' ? ' is-active' : ''}`}
          onClick={() => setTab('pool')}
        >
          Creature pool <span className="scn-tab-count">{activeEligible.toLocaleString('en-US')} eligible</span>
        </button>
        <button
          type="button"
          role="tab"
          id={tabId('constraints')}
          aria-selected={tab === 'constraints'}
          aria-controls={panelId}
          className={`scn-tab${tab === 'constraints' ? ' is-active' : ''}`}
          onClick={() => setTab('constraints')}
        >
          Required &amp; banned
          {constraintTotal > 0 && <span className="scn-tab-count cnp-tab-badge">{constraintTotal}</span>}
        </button>
      </div>

      <div className="cnp-panel" id={panelId} role="tabpanel" aria-labelledby={tabId(tab)}>
        {tab === 'pool' && (
          <>
            <div className="cnp-active" aria-live="polite">
              <span className="cnp-active-main">
                <Check size={13} aria-hidden="true" /> Active: <strong>{activeLabel}</strong> · {activeEligible.toLocaleString('en-US')} eligible
              </span>
              <span className="cnp-active-filters">
                {hardMaxRd != null && <span className="sim-pill">Hard RD ≤ {hardMaxRd}</span>}
                {bannedCreatures.length > 0 && <span className="sim-pill is-bad">{bannedCreatures.length} banned creature{bannedCreatures.length === 1 ? '' : 's'}</span>}
                {requiredCreatures.length > 0 && <span className="sim-pill is-good">{requiredCreatures.length} required creature{requiredCreatures.length === 1 ? '' : 's'}</span>}
              </span>
            </div>
            <p className="cnp-note">
              {activeIsTheme
                ? 'Theme pool: trait selection is scoped to this theme — Artifact Trait and Nether traits come from theme-matching traits and traits owned by pool creatures (required traits are always allowed).'
                : 'Trait pool stays global: Artifact Trait and Nether traits are not limited to this creature pool.'}
              {' '}Counts reflect the hard RD filter and banned creatures; required creatures outside the pool are added by the optimizer.
            </p>
            <div className="search-field cnp-search">
              <Search size={15} aria-hidden="true" />
              <input
                type="search"
                value={poolQuery}
                onChange={(e) => setPoolQuery(e.target.value)}
                placeholder="Search pools — name, family, class or tag…"
                aria-label="Search creature pools"
                autoComplete="off"
                spellCheck={false}
              />
              {poolQuery && (
                <button type="button" className="search-clear" onClick={() => setPoolQuery('')} aria-label="Clear pool search">
                  <X size={13} aria-hidden="true" />
                </button>
              )}
            </div>

            <div className="cnp-groups">
              {groups.map(({ group, title, total, defs }) => (
                <section className="cnp-group" key={group} aria-label={title}>
                  <h3 className="cnp-group-title">
                    {title}
                    {group === 'families' ? ` (${total})` : ''}
                    <span className="cnp-group-count">
                      {defs.length === total ? `${total} pool${total === 1 ? '' : 's'}` : `${defs.length} of ${total}`}
                    </span>
                  </h3>
                  <div className="cnp-rows">
                    {defs.map((def) => {
                      const count = builtinPoolCounts.get(def.id) ?? 0;
                      const selected = mode === def.id;
                      const isTheme = def.group === 'archetypes';
                      const scopeTag = isTheme
                        ? 'Theme trait pool'
                        : (group === 'classes' || group === 'families' ? 'Global trait pool' : null);
                      return (
                        <button
                          type="button"
                          key={def.id}
                          className={`cnp-row${selected ? ' is-selected' : ''}${count === 0 ? ' is-empty' : ''}`}
                          aria-pressed={selected}
                          onClick={() => selectMode(def.id)}
                        >
                          <span className="cnp-radio" aria-hidden="true">{selected && <Check size={12} />}</span>
                          <span className="cnp-row-main">
                            <span className="cnp-row-head">
                              <span className="cnp-row-label">{displayPoolLabel(def)}</span>
                              {scopeTag && <span className="cnp-tag">{scopeTag}</span>}
                              {selected && <span className="cnp-selected-tag">Selected</span>}
                            </span>
                            <span className="cnp-row-desc">{def.description}</span>
                          </span>
                          <span className={`cnp-count${count === 0 ? ' is-zero' : ''}`} title={`${count.toLocaleString('en-US')} eligible creatures`}>
                            {count.toLocaleString('en-US')}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))}

              {groups.length === 0 && !customMatches && (
                <div className="cnp-empty">No pools match “{poolQuery}”. Try a family name, class or theme.</div>
              )}

              {customMatches && (
                <section className="cnp-group" aria-label="Custom pool">
                  <h3 className="cnp-group-title">
                    Custom pool
                    <span className="cnp-group-count">{customPoolIds.length} selected</span>
                  </h3>
                  <button
                    type="button"
                    className={`cnp-row${mode === 'custom' ? ' is-selected' : ''}${customEligible === 0 ? ' is-empty' : ''}`}
                    aria-pressed={mode === 'custom'}
                    onClick={() => selectMode('custom')}
                  >
                    <span className="cnp-radio" aria-hidden="true">{mode === 'custom' && <Check size={12} />}</span>
                    <span className="cnp-row-main">
                      <span className="cnp-row-head">
                        <span className="cnp-row-label">Custom pool</span>
                        <span className="cnp-tag">Global trait pool</span>
                        {mode === 'custom' && <span className="cnp-selected-tag">Selected</span>}
                      </span>
                      <span className="cnp-row-desc">
                        Pick any creatures with base stats from the checklist. Starts from your current build when empty; required creatures are added even if outside the pool.
                      </span>
                    </span>
                    <span className={`cnp-count${customEligible === 0 ? ' is-zero' : ''}`} title={`${customEligible.toLocaleString('en-US')} eligible creatures`}>
                      {customEligible.toLocaleString('en-US')}
                    </span>
                  </button>

                  {mode === 'custom' && (
                    <div className="cnp-custom">
                      <div className="cnp-custom-head">
                        <span className="cnp-custom-count">
                          <strong>{customPoolIds.length}</strong> selected · <strong>{customEligible}</strong> eligible after filters
                        </span>
                        <div className="cnp-custom-actions">
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => onChangeCustomPoolIds(buildCreaturePoolIds(build, index))}
                            title="Replace the custom selection with the creatures in the current build"
                          >
                            Use current build
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => onChangeCustomPoolIds([])}
                            disabled={customPoolIds.length === 0}
                          >
                            Clear
                          </button>
                        </div>
                      </div>

                      {customPoolIds.length > 0 && (
                        <div className="cnp-chips cnp-custom-chips" aria-label="Selected custom pool creatures">
                          {customPoolIds.map((id) => {
                            const c = index.creatureById.get(id);
                            const name = c?.name ?? id;
                            return (
                              <span className="cnp-chip" key={id}>
                                <span className="cnp-chip-text">{name}</span>
                                <button
                                  type="button"
                                  className="cnp-chip-x"
                                  aria-label={`Remove ${name} from custom pool`}
                                  onClick={() => removeCustomId(id)}
                                >
                                  <X size={11} aria-hidden="true" />
                                </button>
                              </span>
                            );
                          })}
                        </div>
                      )}

                      <div className="search-field cnp-search">
                        <Search size={15} aria-hidden="true" />
                        <input
                          type="search"
                          value={customQuery}
                          onChange={(e) => setCustomQuery(e.target.value)}
                          placeholder={`Search ${totalStatted.toLocaleString('en-US')} statted creatures by name, family or class…`}
                          aria-label="Search creatures for custom pool"
                          autoComplete="off"
                          spellCheck={false}
                        />
                        {customQuery && (
                          <button type="button" className="search-clear" onClick={() => setCustomQuery('')} aria-label="Clear custom creature search">
                            <X size={13} aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      <div className="cnp-checklist">
                        {customCreatures.length === 0 && (
                          <p className="cnp-empty-inline">No statted creatures match “{customQuery}”.</p>
                        )}
                        {customCreatures.slice(0, customLimit).map((c) => {
                          const checked = customPoolIds.includes(c.id);
                          const banned = bannedCreatureIds.has(c.id);
                          const rd = creatureUnlockRd(c);
                          const excludedByRd = hardMaxRd != null && rd > hardMaxRd;
                          return (
                            <label className={`cnp-check-row${checked ? ' is-checked' : ''}`} key={c.id}>
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => toggleCustomId(c.id, e.target.checked)}
                              />
                              <span className="cnp-check-main">
                                <strong>{c.name}</strong>
                                <em>
                                  {c.family} · {c.klass}
                                  {banned ? ' · banned' : ''}
                                  {excludedByRd ? ` · unlocks at RD ${rd}` : ''}
                                </em>
                              </span>
                            </label>
                          );
                        })}
                        {customCreatures.length > customLimit && (
                          <button type="button" className="btn btn-sm cnp-more" onClick={() => setCustomLimit((n) => n + 80)}>
                            Show more creatures ({customCreatures.length - customLimit} remaining)
                          </button>
                        )}
                      </div>
                      <p className="cnp-note">
                        Duplicates are allowed in the optimizer: the same creature can fill multiple slots and appear as a fusion partner, but a creature cannot fuse with itself.
                      </p>
                    </div>
                  )}
                </section>
              )}
            </div>
          </>
        )}

        {tab === 'constraints' && (
          <>
            <p className="cnp-note">
              Required creatures are placed in the party even when outside the pool; banned creatures are excluded from the pool and fusion partners.
              Required traits are placed in Artifact Trait or Nether slots when those moves are enabled; banned traits are excluded from trait selection.
              An item can be required or banned — choosing one removes it from the other.
            </p>

            <div className="cnp-active-groups">
              {CONSTRAINT_GROUPS.map(({ field, title, kind }) => {
                const list = constraintsFor(field);
                if (list.length === 0) return null;
                return (
                  <div className="cnp-chip-group" key={field}>
                    <span className="cnp-chip-title">{title} <em>{list.length}</em></span>
                    <div className="cnp-chips">
                      {list.map((name) => {
                        const known = kind === 'creature'
                          ? index.creatureByName.has(normKey(name))
                          : traitByName.has(normKey(name));
                        const tone = field.startsWith('banned') ? ' is-ban' : ' is-req';
                        return (
                          <span
                            className={`cnp-chip${tone}${known ? '' : ' is-unknown'}`}
                            key={name}
                            title={known ? name : `“${name}” is not in the current data snapshot`}
                          >
                            <span className="cnp-chip-text">{name}{!known && <em> (not in data)</em>}</span>
                            <button
                              type="button"
                              className="cnp-chip-x"
                              aria-label={`Remove ${name} from ${title.toLowerCase()}`}
                              onClick={() => removeConstraint(field, name)}
                            >
                              <X size={11} aria-hidden="true" />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
              {constraintTotal === 0 && (
                <p className="cnp-empty-inline">No required or banned items yet — search below and click Require or Ban on any creature or trait.</p>
              )}
            </div>

            <div className="cnp-search-row">
              <div className="search-field cnp-search">
                <Search size={15} aria-hidden="true" />
                <input
                  type="search"
                  value={constraintQuery}
                  onChange={(e) => setConstraintQuery(e.target.value)}
                  placeholder="Search creatures or traits by name, family, class or text…"
                  aria-label="Search creatures or traits"
                  autoComplete="off"
                  spellCheck={false}
                />
                {constraintQuery && (
                  <button type="button" className="search-clear" onClick={() => setConstraintQuery('')} aria-label="Clear constraint search">
                    <X size={13} aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="chip-row cnp-kind-row" role="group" aria-label="Filter constraint search">
                {(['all', 'creature', 'trait'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    className={`chip${constraintKind === k ? ' is-active' : ''}`}
                    aria-pressed={constraintKind === k}
                    onClick={() => setConstraintKind(k)}
                  >
                    {k === 'all' ? 'All' : k === 'creature' ? 'Creatures' : 'Traits'}
                  </button>
                ))}
              </div>
            </div>

            {constraintKind !== 'trait' && (
              <section className="cnp-cresults" aria-label="Creature constraints">
                <h3 className="cnp-group-title">
                  Creatures
                  <span className="cnp-group-count">{creatureMatches.length} match{creatureMatches.length === 1 ? '' : 'es'}</span>
                </h3>
                {creatureMatches.slice(0, creatureLimit).map((c) => {
                  const key = normKey(c.name);
                  const isReq = requiredCreatures.some((x) => normKey(x) === key);
                  const isBan = bannedCreatures.some((x) => normKey(x) === key);
                  return (
                    <div className={`cnp-cresult${isReq ? ' is-req' : isBan ? ' is-ban' : ''}`} key={c.id}>
                      <div className="cnp-cresult-main">
                        <strong>{c.name}</strong>
                        <span>{c.family} · {c.klass}{c.traitName ? ` · ${c.traitName}` : ''}</span>
                      </div>
                      <div className="cnp-cresult-actions">
                        <button
                          type="button"
                          className={`btn btn-sm cnp-toggle is-req${isReq ? ' is-on' : ''}`}
                          aria-pressed={isReq}
                          aria-label={`Require ${c.name}`}
                          onClick={() => toggleCreature(c.name, 'required')}
                        >
                          Require
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm cnp-toggle is-ban${isBan ? ' is-on' : ''}`}
                          aria-pressed={isBan}
                          aria-label={`Ban ${c.name}`}
                          onClick={() => toggleCreature(c.name, 'banned')}
                        >
                          Ban
                        </button>
                      </div>
                    </div>
                  );
                })}
                {creatureMatches.length === 0 && (
                  <p className="cnp-empty-inline">No creatures match “{constraintQuery}”.</p>
                )}
                {creatureMatches.length > creatureLimit && (
                  <button type="button" className="btn btn-sm cnp-more" onClick={() => setCreatureLimit((n) => n + 60)}>
                    Show more creatures ({creatureMatches.length - creatureLimit} remaining)
                  </button>
                )}
              </section>
            )}

            {constraintKind !== 'creature' && (
              <section className="cnp-cresults" aria-label="Trait constraints">
                <h3 className="cnp-group-title">
                  Traits
                  <span className="cnp-group-count">{traitMatches.length} match{traitMatches.length === 1 ? '' : 'es'}</span>
                </h3>
                {traitMatches.slice(0, traitLimit).map((t) => {
                  const key = normKey(t.name);
                  const isReq = requiredTraits.some((x) => normKey(x) === key);
                  const isBan = bannedTraits.some((x) => normKey(x) === key);
                  return (
                    <div className={`cnp-cresult${isReq ? ' is-req' : isBan ? ' is-ban' : ''}`} key={t.id}>
                      <div className="cnp-cresult-main">
                        <strong>{t.name}</strong>
                        <span>{t.creature || 'Unknown owner'}{t.class ? ` · ${t.class}` : ''}{t.family ? ` · ${t.family}` : ''}</span>
                      </div>
                      <div className="cnp-cresult-actions">
                        <button
                          type="button"
                          className={`btn btn-sm cnp-toggle is-req${isReq ? ' is-on' : ''}`}
                          aria-pressed={isReq}
                          aria-label={`Require ${t.name}`}
                          onClick={() => toggleTrait(t.name, 'required')}
                        >
                          Require
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm cnp-toggle is-ban${isBan ? ' is-on' : ''}`}
                          aria-pressed={isBan}
                          aria-label={`Ban ${t.name}`}
                          onClick={() => toggleTrait(t.name, 'banned')}
                        >
                          Ban
                        </button>
                      </div>
                    </div>
                  );
                })}
                {traitMatches.length === 0 && (
                  <p className="cnp-empty-inline">No traits match “{constraintQuery}”.</p>
                )}
                {traitMatches.length > traitLimit && (
                  <button type="button" className="btn btn-sm cnp-more" onClick={() => setTraitLimit((n) => n + 60)}>
                    Show more traits ({traitMatches.length - traitLimit} remaining)
                  </button>
                )}
              </section>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}
