import { useEffect, useId, useMemo, useState } from 'react';
import { Check, Search, ShieldCheck, Star, X } from 'lucide-react';
import { useAppData } from '../../lib/data';
import {
  ARCHETYPE_BY_ID,
  ARCHETYPE_DEFS,
  ARCHETYPE_IDS,
  BUILTIN_POOLS,
  CLASS_NAMES,
  FAMILY_NAMES,
  ORIGIN_IDS,
  archetypeCreatureIds,
  archetypeReadiness,
  creatureUnlockRd,
  encodeCandidatePoolMode,
  parseCandidatePoolMode,
  resolveCandidatePool,
  themeForMode,
  type ArchetypeId,
  type ArchetypeReadiness,
  type CandidateMode,
  type CandidatePoolSelection,
  type OriginId,
  type PoolDef,
} from '../../lib/sim/candidatePools';
import {
  GEAR_POLICIES,
  LOCK_ROWS,
  type GearPolicy,
  type OptimizerConstraintsExtended,
  type OptimizerLockKey,
  type OptimizerSlotLocks,
} from '../../lib/sim/optimizerTypes';
import type { Build, DataIndexes } from '../../lib/types';
import { Modal } from '../../components/ui';
import { InfoTip } from '../../components/InfoTip';
import {
  useContextMenu, useContextMenuDelegation, menuItem,
} from '../../components/ContextMenu';
import { copyTextToClipboard } from '../../lib/submissions';
import { spellFacts, type SpellFacts } from '../../lib/sim/effectTaxonomy';
import {
  SPELL_ROLE_LABELS,
  compareSpellFacts,
  normalizeSpellSortId,
  spellFacetCountsForFacts,
  spellMatchesFacetSelection,
  type SpellFacetSelection,
  type SpellSortId,
} from '../../lib/spellFilters';
import { SpellFilterBar } from '../../components/SpellFilterBar';
import { gearPolicyNote } from './optimize/optimizeUi';
import './optimize.css';

export type OptimizerConstraints = OptimizerConstraintsExtended;

export interface CandidatePoolModalProps {
  open: boolean;
  build: Build;
  mode: CandidateMode;
  customPoolIds: string[];
  /** Hard max Realm Depth filter currently active (null = no hard filter). */
  hardMaxRd: number | null;
  constraints: OptimizerConstraints;
  locks: OptimizerSlotLocks;
  gearPolicy: GearPolicy;
  onChangeMode: (mode: CandidateMode) => void;
  onChangeCustomPoolIds: (ids: string[]) => void;
  onChangeConstraints: (next: OptimizerConstraints) => void;
  onChangeLocks: (next: OptimizerSlotLocks) => void;
  onChangeGearPolicy: (policy: GearPolicy) => void;
  onClose: () => void;
  initialTab?: 'pool' | 'constraints' | 'locks';
}

const LEGACY_SHORT: Record<string, string> = {
  burning: 'Burning + Efreet',
  poison: 'Poison',
  bleed: 'Bleed',
  frozen: 'Frozen',
  debuffs: 'Debuffs',
};

const GROUP_DEFS: { group: Exclude<PoolDef['group'], 'custom'>; title: string }[] = [
  { group: 'general', title: 'General' },
  { group: 'archetypes', title: 'Archetypes' },
  { group: 'themes', title: 'Status themes' },
  { group: 'classes', title: 'Classes' },
  { group: 'families', title: 'Families' },
  { group: 'origins', title: 'Origins' },
];

type ConstraintField = keyof OptimizerConstraintsExtended;

interface ConstraintGroupDef {
  field: ConstraintField;
  title: string;
  kind: 'creature' | 'trait' | 'spell' | 'artifact' | 'relic' | 'card' | 'guild' | 'perk' | 'archetype';
}

const CONSTRAINT_GROUPS: ConstraintGroupDef[] = [
  { field: 'requiredCreatures', title: 'Required creatures', kind: 'creature' },
  { field: 'bannedCreatures', title: 'Banned creatures', kind: 'creature' },
  { field: 'requiredTraits', title: 'Required traits', kind: 'trait' },
  { field: 'bannedTraits', title: 'Banned traits', kind: 'trait' },
  { field: 'requiredSpells', title: 'Required spells', kind: 'spell' },
  { field: 'bannedSpells', title: 'Banned spells', kind: 'spell' },
  { field: 'requiredArtifactTypes', title: 'Required artifact types', kind: 'artifact' },
  { field: 'bannedArtifactTypes', title: 'Banned artifact types', kind: 'artifact' },
  { field: 'requiredRelics', title: 'Required relics', kind: 'relic' },
  { field: 'bannedRelics', title: 'Banned relics', kind: 'relic' },
  { field: 'requiredCards', title: 'Required cards', kind: 'card' },
  { field: 'bannedCards', title: 'Banned cards', kind: 'card' },
  { field: 'requiredGuilds', title: 'Required guilds', kind: 'guild' },
  { field: 'bannedGuilds', title: 'Banned guilds', kind: 'guild' },
  { field: 'requiredPerks', title: 'Required perks & anointments', kind: 'perk' },
  { field: 'bannedPerks', title: 'Banned perks & anointments', kind: 'perk' },
  { field: 'requiredArchetypes', title: 'Required archetypes', kind: 'archetype' },
  { field: 'bannedArchetypes', title: 'Banned archetypes', kind: 'archetype' },
];

const LIST_FIELDS: ConstraintField[] = CONSTRAINT_GROUPS.map((g) => g.field);

function normKey(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function normalizePoolMode(mode: CandidateMode): CandidateMode {
  return mode === 'efreet-burning' ? 'theme:burning' : mode;
}

function displayPoolLabel(def: PoolDef): string {
  if (def.group === 'themes') {
    const theme = themeForMode(def.id);
    if (theme && LEGACY_SHORT[theme]) return LEGACY_SHORT[theme];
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
  constraints,
  locks,
  gearPolicy,
  hardMaxRd,
  onChangeMode,
  onChangeCustomPoolIds,
  onChangeConstraints,
  onChangeLocks,
  onChangeGearPolicy,
  onClose,
  initialTab = 'pool',
}: CandidatePoolModalProps) {
  const { data, index } = useAppData();
  // v4.2: mode can be a single pool OR an encoded multi-pool selection + class/family/origin filters.
  const selection = useMemo(() => parseCandidatePoolMode(rawMode), [rawMode]);
  const mode = encodeCandidatePoolMode(selection);
  const selectedModes = selection.modes;
  const [tab, setTab] = useState<'pool' | 'constraints' | 'locks'>(initialTab);
  const [poolQuery, setPoolQuery] = useState('');
  const [customQuery, setCustomQuery] = useState('');
  const [customLimit, setCustomLimit] = useState(60);
  const [constraintQuery, setConstraintQuery] = useState('');
  const [constraintKind, setConstraintKind] = useState<'all' | 'creature' | 'trait' | 'spell' | 'artifact' | 'relic' | 'card' | 'guild' | 'perk' | 'archetype'>('all');
  const [spellSelection, setSpellSelection] = useState<SpellFacetSelection>({});
  const [spellSort, setSpellSort] = useState<SpellSortId>(() => normalizeSpellSortId('name-asc'));
  const [resultLimit, setResultLimit] = useState(40);
  const baseId = useId();
  const poolMenu = useContextMenu();

  useEffect(() => { setCustomLimit(60); }, [customQuery]);
  useEffect(() => { setResultLimit(40); }, [constraintQuery, constraintKind, spellSelection, spellSort]);

  const traitByName = useMemo(() => {
    const m = new Map<string, string>();
    for (const t of data.traits) m.set(normKey(t.name), t.id);
    return m;
  }, [data.traits]);

  const bannedCreatureIds = useMemo(() => {
    const ids = new Set<string>();
    for (const n of constraints.bannedCreatures) {
      const c = index.creatureByName.get(normKey(n));
      if (c) ids.add(c.id);
    }
    for (const aid of constraints.bannedArchetypes) {
      if (ARCHETYPE_IDS.includes(aid as ArchetypeId)) {
        for (const cid of archetypeCreatureIds(data, index, aid as ArchetypeId)) ids.add(cid);
      }
    }
    return ids;
  }, [constraints.bannedCreatures, constraints.bannedArchetypes, data, index]);

  const requiredCreatureIds = useMemo(() => {
    const ids: string[] = [];
    for (const n of constraints.requiredCreatures) {
      const c = index.creatureByName.get(normKey(n));
      if (c && !ids.includes(c.id)) ids.push(c.id);
    }
    return ids;
  }, [constraints.requiredCreatures, index]);

  const readinessList = useMemo(() => archetypeReadiness(data, index), [data, index]);
  const readinessById = useMemo(() => {
    const m = new Map<ArchetypeId, ArchetypeReadiness>();
    for (const r of readinessList) m.set(r.id, r);
    return m;
  }, [readinessList]);

  /* ---------------------------------------------------------------------- */
  /* Pool counts (live: apply hard RD + banned filters)                      */
  /* ---------------------------------------------------------------------- */
  const builtinPoolCounts = useMemo(() => {
    const counts = new Map<string, number>();
    const base = { data, index, build, hardMaxRd, bannedCreatureIds, requiredCreatureIds };
    for (const def of BUILTIN_POOLS) {
      counts.set(def.id, resolveCandidatePool({ ...base, mode: def.id }).eligibleCount);
    }
    return counts;
  }, [data, index, build, hardMaxRd, bannedCreatureIds, requiredCreatureIds]);

  const customEligible = useMemo(() => resolveCandidatePool({
    data,
    index,
    build,
    mode: 'custom',
    customIds: customPoolIds,
    hardMaxRd,
    bannedCreatureIds,
    requiredCreatureIds,
  }).eligibleCount, [data, index, build, customPoolIds, hardMaxRd, bannedCreatureIds, requiredCreatureIds]);

  const totalStatted = useMemo(
    () => data.creatures.reduce((n, c) => n + (c.baseStats ? 1 : 0), 0),
    [data.creatures],
  );

  const activePool = useMemo(() => resolveCandidatePool({
    data,
    index,
    build,
    mode,
    customIds: customPoolIds,
    hardMaxRd,
    bannedCreatureIds,
    requiredCreatureIds,
  }), [data, index, build, mode, customPoolIds, hardMaxRd, bannedCreatureIds, requiredCreatureIds]);
  const activeEligible = activePool.eligibleCount;
  const activeDef = selectedModes.length === 1 ? BUILTIN_POOLS.find((p) => p.id === selectedModes[0]) : undefined;
  const activeLabel = activePool.poolLabel || (selectedModes.length === 1 && selectedModes[0] === 'custom' ? 'Custom pool' : selectedModes.join(' + '));
  const activeArchetype = selectedModes.map((m) => (m.startsWith('theme:') ? m.slice('theme:'.length) : null)).find((x): x is ArchetypeId => !!x && (ARCHETYPE_IDS as readonly string[]).includes(x)) ?? null;
  const activeArchetypeReady = activeArchetype ? readinessById.get(activeArchetype) : null;
  const filtersActive = selection.classes.length > 0 || selection.families.length > 0 || selection.origins.length > 0;
  const commitSelection = (patch: Partial<CandidatePoolSelection>) => {
    const next: CandidatePoolSelection = {
      modes: patch.modes ? patch.modes.map((m) => normalizePoolMode(m)) : selectedModes,
      classes: patch.classes ?? selection.classes,
      families: patch.families ?? selection.families,
      origins: patch.origins ?? selection.origins,
    };
    if (next.modes.length === 0) next.modes = ['all'];
    if (next.modes.includes('custom') && customPoolIds.length === 0) {
      const ids = buildCreaturePoolIds(build, index);
      if (ids.length > 0) onChangeCustomPoolIds(ids);
    }
    onChangeMode(encodeCandidatePoolMode(next));
  };
  const toggleMode = (id: CandidateMode) => {
    const normalized = normalizePoolMode(id);
    if (normalized === 'all') {
      commitSelection({ modes: ['all'] });
      return;
    }
    const had = selectedModes.includes(normalized);
    const rest = selectedModes.filter((m) => m !== 'all' && m !== normalized);
    const next = had ? rest : [...rest, normalized];
    commitSelection({ modes: next.length > 0 ? next : ['all'] });
  };
  const toggleClassFilter = (klass: string) => {
    const next = selection.classes.includes(klass)
      ? selection.classes.filter((c) => c !== klass)
      : [...selection.classes, klass];
    commitSelection({ classes: next });
  };
  const toggleOriginFilter = (origin: OriginId) => {
    const next = selection.origins.includes(origin)
      ? selection.origins.filter((o) => o !== origin)
      : [...selection.origins, origin];
    commitSelection({ origins: next });
  };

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

  const selectMode = (next: CandidateMode) => toggleMode(next);

  const poolMenuHandlers = useContextMenuDelegation(poolMenu, (target, container) => {
    const row = target.closest<HTMLElement>('.cnp-row[data-pool-id]');
    if (!row || !container.contains(row)) return null;
    const id = row.dataset.poolId ?? '';
    const label = row.dataset.poolLabel ?? '';
    if (!id || !label) return null;
    return {
      label: `${label} pool`,
      anchor: row,
      items: [
        menuItem('select-pool', `Select ${label}`, () => selectMode(id as CandidateMode)),
        menuItem('copy-pool', 'Copy pool name', () => { void copyTextToClipboard(label); }),
      ],
    };
  });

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
  const constraintTotal = LIST_FIELDS.reduce((n, f) => n + ((constraints[f] as string[] | undefined)?.length ?? 0), 0);

  const setConstraintField = (field: ConstraintField, list: string[]) => {
    onChangeConstraints({ ...constraints, [field]: list });
  };

  const constraintsFor = (field: ConstraintField): string[] => (constraints[field] as string[] | undefined) ?? [];

  const removeConstraint = (field: ConstraintField, name: string) => {
    const key = normKey(name);
    setConstraintField(field, constraintsFor(field).filter((x) => normKey(x) !== key));
  };

  const toggleConstraint = (field: ConstraintField, name: string, target: 'required' | 'banned') => {
    const opposite: ConstraintField = (target === 'required'
      ? field.replace('required', 'banned')
      : field.replace('banned', 'required')) as ConstraintField;
    const key = normKey(name);
    const current = constraintsFor(field);
    const has = current.some((x) => normKey(x) === key);
    if (has) {
      setConstraintField(field, current.filter((x) => normKey(x) !== key));
      return;
    }
    onChangeConstraints({
      ...constraints,
      [field]: [...current, name],
      [opposite]: constraintsFor(opposite).filter((x) => normKey(x) !== key),
    } as OptimizerConstraintsExtended);
  };

  const constraintQueryNorm = constraintQuery.trim().toLowerCase();
  interface ConstraintItem {
    name: string;
    meta: string;
    kind: Exclude<typeof constraintKind, 'all'>;
    hay: string;
    fields: { required: ConstraintField; banned: ConstraintField };
    known: boolean;
    /** Spell taxonomy facts (spell items only). */
    facts?: SpellFacts;
  }
  const allConstraintItems = useMemo((): ConstraintItem[] => {
    const items: ConstraintItem[] = [];
    for (const c of stattedCreatures) {
      items.push({
        name: c.name, meta: `${c.family} · ${c.klass}${c.traitName ? ` · ${c.traitName}` : ''}`, kind: 'creature',
        hay: `${c.name} ${c.family} ${c.klass} ${c.traitName}`.toLowerCase(),
        fields: { required: 'requiredCreatures', banned: 'bannedCreatures' }, known: true,
      });
    }
    const sortedTraits = [...data.traits].sort((a, b) => a.name.localeCompare(b.name));
    for (const t of sortedTraits) {
      items.push({
        name: t.name, meta: `${t.creature || 'Unknown owner'}${t.class ? ` · ${t.class}` : ''}${t.family ? ` · ${t.family}` : ''}`, kind: 'trait',
        hay: `${t.name} ${t.creature} ${t.class} ${t.family} ${t.text}`.toLowerCase(),
        fields: { required: 'requiredTraits', banned: 'bannedTraits' }, known: true,
      });
    }
    for (const s of [...data.spells].sort((a, b) => a.name.localeCompare(b.name))) {
      const facts = spellFacts(s);
      const coverage = facts.coverage.tier === 'exact' ? 'Exact' : facts.coverage.hasUnmodeled ? 'Unmodeled' : 'Approx';
      const roles = facts.roles.slice(0, 3).map((r) => SPELL_ROLE_LABELS[r]).join(', ');
      items.push({
        name: s.name,
        meta: `${s.klass} spell · ${s.charges ?? '—'} charges · ${coverage}${roles ? ` · ${roles}` : ''}`,
        kind: 'spell',
        hay: `${s.name} ${s.klass} ${s.text} ${facts.searchText}`.toLowerCase(),
        fields: { required: 'requiredSpells', banned: 'bannedSpells' }, known: true,
        facts,
      });
    }
    for (const t of data.rules.artifactTypes) {
      items.push({
        name: t.name, meta: `Artifact type · +${t.stat} · ${t.trigger} ${t.proc}%`, kind: 'artifact',
        hay: `${t.name} ${t.id} artifact ${t.stat} ${t.trigger}`.toLowerCase(),
        fields: { required: 'requiredArtifactTypes', banned: 'bannedArtifactTypes' }, known: true,
      });
    }
    for (const r of [...data.relics].sort((a, b) => a.name.localeCompare(b.name))) {
      items.push({
        name: r.name, meta: `Relic · ${r.statBonus || 'utility'} · ${r.god}`, kind: 'relic',
        hay: `${r.name} ${r.statBonus} ${r.god} relic`.toLowerCase(),
        fields: { required: 'requiredRelics', banned: 'bannedRelics' }, known: true,
      });
    }
    for (const c of [...data.cards].sort((a, b) => a.family.localeCompare(b.family))) {
      items.push({
        name: c.family, meta: `Card set · ${c.tiers.length} tiers`, kind: 'card',
        hay: `${c.family} ${c.tiers.map((t) => t.text).join(' ')} cards`.toLowerCase(),
        fields: { required: 'requiredCards', banned: 'bannedCards' }, known: true,
      });
    }
    for (const g of data.reference.guilds) {
      items.push({
        name: g.name, meta: `Guild · ${g.bonuses.join('; ')}`, kind: 'guild',
        hay: `${g.name} ${g.id} ${g.bonuses.join(' ')} guild`.toLowerCase(),
        fields: { required: 'requiredGuilds', banned: 'bannedGuilds' }, known: true,
      });
    }
    for (const p of data.perks.filter((x) => x.anointmentEligible || x.ranks > 0).sort((a, b) => a.name.localeCompare(b.name))) {
      items.push({
        name: p.name, meta: `${p.anointmentEligible ? 'Anointment-eligible' : 'Spec perk'} · ${p.specName || '—'}${p.ranks ? ` · ${p.ranks} ranks` : ''}`, kind: 'perk',
        hay: `${p.name} ${p.specName} ${p.text} perk anointment`.toLowerCase(),
        fields: { required: 'requiredPerks', banned: 'bannedPerks' }, known: true,
      });
    }
    for (const def of ARCHETYPE_DEFS) {
      items.push({
        name: ARCHETYPE_BY_ID[def.id].label, meta: `Archetype · ${def.description}`, kind: 'archetype',
        hay: `${def.id} ${def.label} ${def.description} ${def.tags.join(' ')} archetype`.toLowerCase(),
        fields: { required: 'requiredArchetypes', banned: 'bannedArchetypes' }, known: true,
      });
    }
    return items;
  }, [data, stattedCreatures]);

  const filteredConstraintItems = useMemo(() => {
    const terms = constraintQueryNorm ? constraintQueryNorm.split(/\s+/).filter(Boolean) : [];
    const spellMode = constraintKind === 'spell';
    const filtered = allConstraintItems.filter((item) => {
      if (constraintKind !== 'all' && item.kind !== constraintKind) return false;
      if (terms.length > 0 && !terms.every((t) => `${item.hay} ${item.name} ${item.meta}`.toLowerCase().includes(t))) return false;
      if (spellMode && item.kind === 'spell' && item.facts && !spellMatchesFacetSelection(item.facts, spellSelection)) return false;
      return true;
    });
    if (spellMode && spellSort !== 'name-asc') {
      return [...filtered].sort((a, b) => {
        if (a.kind !== 'spell' || b.kind !== 'spell' || !a.facts || !b.facts) return a.name.localeCompare(b.name);
        return compareSpellFacts(a.facts, b.facts, spellSort) || a.name.localeCompare(b.name);
      });
    }
    return filtered;
  }, [allConstraintItems, constraintQueryNorm, constraintKind, spellSelection, spellSort]);

  const constraintSpellFacetCounts = useMemo(() => {
    const terms = constraintQueryNorm ? constraintQueryNorm.split(/\s+/).filter(Boolean) : [];
    const baseFacts = allConstraintItems
      .filter((item) => item.kind === 'spell' && item.facts)
      .filter((item) => terms.length === 0 || terms.every((t) => `${item.hay} ${item.name} ${item.meta}`.toLowerCase().includes(t)))
      .map((item) => item.facts!);
    return spellFacetCountsForFacts(baseFacts, spellSelection);
  }, [allConstraintItems, constraintQueryNorm, spellSelection]);

  const itemValue = (item: ConstraintItem): string => {
    if (item.kind === 'archetype') {
      const def = ARCHETYPE_DEFS.find((d) => d.label === item.name);
      return def?.id ?? item.name;
    }
    return item.name;
  };

  const displayConstraintValue = (field: ConstraintField, name: string): string => {
    const group = CONSTRAINT_GROUPS.find((g) => g.field === field);
    if (group?.kind === 'archetype' && ARCHETYPE_BY_ID[name as ArchetypeId]) return ARCHETYPE_BY_ID[name as ArchetypeId].label;
    return name;
  };

  const constraintKnown = (group: ConstraintGroupDef, name: string): boolean => {
    const key = normKey(name);
    switch (group.kind) {
      case 'creature': return index.creatureByName.has(key);
      case 'trait': return traitByName.has(key);
      case 'spell': return data.spells.some((s) => normKey(s.name) === key);
      case 'artifact': return data.rules.artifactTypes.some((t) => normKey(t.name) === key);
      case 'relic': return data.relics.some((r) => normKey(r.name) === key);
      case 'card': return data.cards.some((c) => normKey(c.family) === key);
      case 'guild': return data.reference.guilds.some((g) => normKey(g.name) === key);
      case 'perk': return data.perks.some((p) => normKey(p.name) === key);
      case 'archetype': return ARCHETYPE_IDS.includes(name as ArchetypeId);
    }
  };

  const constraintMenuHandlers = useContextMenuDelegation(poolMenu, (target, container) => {
    const row = target.closest<HTMLElement>('.cnp-cresult');
    if (!row || !container.contains(row)) return null;
    const name = row.dataset.constraintName ?? '';
    const kind = row.dataset.constraintKind ?? '';
    if (!name || !kind) return null;
    const item = allConstraintItems.find((entry) => entry.name === name && entry.kind === kind);
    if (!item) return null;
    const value = itemValue(item);
    const isReq = constraintsFor(item.fields.required).some((x) => normKey(x) === normKey(value));
    const isBan = constraintsFor(item.fields.banned).some((x) => normKey(x) === normKey(value));
    return {
      label: item.name,
      anchor: row,
      items: [
        menuItem('require-item', isReq ? `Remove requirement: ${item.name}` : `Require ${item.name}`, () => toggleConstraint(item.fields.required, value, 'required')),
        menuItem('ban-item', isBan ? `Remove ban: ${item.name}` : `Ban ${item.name}`, () => toggleConstraint(item.fields.banned, value, 'banned')),
        menuItem('copy-item', 'Copy name', () => { void copyTextToClipboard(item.name); }),
      ],
    };
  });

  const tabId = (name: 'pool' | 'constraints' | 'locks') => `${baseId}-tab-${name}`;
  const panelId = `${baseId}-panel`;
  const lockHintId = (key: OptimizerLockKey) => `${baseId}-lock-hint-${key}`;
  const constraintsBadge = constraintTotal;
  const lockCount = LOCK_ROWS.reduce((n, row) => n + (locks[row.key] ?? []).filter(Boolean).length, 0);
  const gearPolicyLabel = GEAR_POLICIES.find((p) => p.id === gearPolicy)?.label ?? gearPolicy;

  const footer = (
    <div className="cnp-foot">
      <div className="cnp-foot-preview">
        <span className="cnp-foot-title">
          {activeLabel} · {activeEligible.toLocaleString('en-US')} eligible
          {selectedModes.includes('custom') ? ` · ${customPoolIds.length} selected` : ''}
        </span>
        <span className="cnp-foot-sub">
          {constraintTotal > 0 ? `${constraintTotal} required/banned item${constraintTotal === 1 ? '' : 's'}` : 'No required/banned items'}
          {' · '}
          {lockCount > 0 ? `${lockCount} slot lock${lockCount === 1 ? '' : 's'}` : 'No slot locks'}
          {' · '}
          {gearPolicyLabel}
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
    <>
    <Modal
      open
      onClose={onClose}
      title="Creature pool, locks & rules"
      subtitle="Pool scope, rules and locks."
      size="xl"
      className="cnp-modal"
      bodyClassName="cnp-body"
      footer={footer}
    >
      <div className="scn-tabs cnp-tabs" role="tablist" aria-label="Creature pool, locks and rules">
        <button
          type="button"
          role="tab"
          id={tabId('pool')}
          aria-selected={tab === 'pool'}
          aria-controls={panelId}
          className={`scn-tab${tab === 'pool' ? ' is-active' : ''}`}
          onClick={() => setTab('pool')}
        >
          Pool <span className="scn-tab-count">{activeEligible.toLocaleString('en-US')} eligible</span>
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
          {constraintsBadge > 0 && <span className="scn-tab-count cnp-tab-badge">{constraintsBadge}</span>}
        </button>
        <button
          type="button"
          role="tab"
          id={tabId('locks')}
          aria-selected={tab === 'locks'}
          aria-controls={panelId}
          className={`scn-tab${tab === 'locks' ? ' is-active' : ''}`}
          onClick={() => setTab('locks')}
        >
          Locks &amp; gear
          {lockCount > 0 && <span className="scn-tab-count cnp-tab-badge">{lockCount}</span>}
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
                {constraints.bannedCreatures.length > 0 && <span className="sim-pill is-bad">{constraints.bannedCreatures.length} banned creature{constraints.bannedCreatures.length === 1 ? '' : 's'}</span>}
                {constraints.requiredCreatures.length > 0 && <span className="sim-pill is-good">{constraints.requiredCreatures.length} required creature{constraints.requiredCreatures.length === 1 ? '' : 's'}</span>}
                {activeArchetypeReady && (
                  <InfoTip
                    plain
                    placement="top"
                    triggerClassName="sim-pill"
                    label="Archetype readiness details"
                    content={`${activeArchetypeReady.candidates} matching creatures; clauses exact ${activeArchetypeReady.clauseExact}, approx ${activeArchetypeReady.clauseApprox}, unmodeled ${activeArchetypeReady.clauseUnmodeled}.`}
                  >
                    {activeArchetypeReady.exactCandidates} exact · {activeArchetypeReady.approxCandidates} approx · {activeArchetypeReady.unmodeledCandidates} unmodeled
                  </InfoTip>
                )}
              </span>
            </div>
            <div className="cnp-active-filters" role="group" aria-label="Fine-grained pool filters" style={{ flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
              <span className="cnp-group-title" style={{ margin: 0 }}>Filters</span>
              <span className="chip-row" role="group" aria-label="Filter by class">
                {CLASS_NAMES.map((klass) => (
                  <button
                    key={klass}
                    type="button"
                    className={`chip${selection.classes.includes(klass) ? ' is-active' : ''}`}
                    aria-pressed={selection.classes.includes(klass)}
                    onClick={() => toggleClassFilter(klass)}
                  >
                    {klass}
                  </button>
                ))}
              </span>
              <label className="scn-control" style={{ flex: '0 1 180px' }}>
                <span>Family filter</span>
                <select
                  className="select select-sm"
                  value={selection.families[0] ?? ''}
                  onChange={(e) => commitSelection({ families: e.target.value ? [e.target.value] : [] })}
                  aria-label="Filter pool by family"
                >
                  <option value="">All families</option>
                  {FAMILY_NAMES.map((family) => <option key={family} value={family}>{family}</option>)}
                </select>
              </label>
              <span className="chip-row" role="group" aria-label="Filter by origin">
                {ORIGIN_IDS.map((origin) => (
                  <button
                    key={origin}
                    type="button"
                    className={`chip${selection.origins.includes(origin) ? ' is-active' : ''}`}
                    aria-pressed={selection.origins.includes(origin)}
                    onClick={() => toggleOriginFilter(origin)}
                  >
                    {origin}
                  </button>
                ))}
              </span>
              {filtersActive && (
                <button type="button" className="link-btn" onClick={() => commitSelection({ classes: [], families: [], origins: [] })}>Clear filters</button>
              )}
            </div>

            <section className="cnp-presets" aria-label="Archetype pool presets">
              <h3 className="cnp-group-title">Archetype pools &amp; readiness <span className="cnp-group-count">{ARCHETYPE_IDS.length} tag-driven pools</span></h3>
              <div className="cnp-preset-grid">
                {ARCHETYPE_DEFS.map((def) => {
                  const ready = readinessById.get(def.id);
                  const selected = selectedModes.includes(`theme:${def.id}` as CandidateMode);
                  return (
                    <button
                      key={def.id}
                      type="button"
                      className={`cnp-preset${selected ? ' is-selected' : ''}`}
                      aria-pressed={selected}
                      aria-label={ready
                        ? `${def.shortLabel} archetype pool — ${ready.description}. ${ready.candidates} candidates; clause coverage exact ${ready.clauseExact}, approx ${ready.clauseApprox}, unmodeled ${ready.clauseUnmodeled}.`
                        : `${def.shortLabel} archetype pool — ${def.description}`}
                      onClick={() => selectMode(`theme:${def.id}` as CandidateMode)}
                    >
                      <span className="cnp-preset-name">{def.shortLabel}</span>
                      <span className="cnp-preset-meta">
                        {ready ? `${ready.candidates} cand · E${ready.exactCandidates}/A${ready.approxCandidates}/U${ready.unmodeledCandidates}` : '—'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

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

            <div className="cnp-groups" {...poolMenuHandlers}>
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
                      const selected = selectedModes.includes(def.id);
                      const isArchetype = def.group === 'archetypes';
                      const isTheme = themeForMode(def.id) != null;
                      const ready = def.archetype ? readinessById.get(def.archetype) : null;
                      const scopeTag = isArchetype
                        ? 'Tag-driven trait pool'
                        : (isTheme ? 'Theme trait pool' : (group === 'classes' || group === 'families' ? 'Global trait pool' : null));
                      return (
                        <button
                          type="button"
                          key={def.id}
                          className={`cnp-row${selected ? ' is-selected' : ''}${count === 0 ? ' is-empty' : ''}`}
                          aria-pressed={selected}
                          data-pool-id={def.id}
                          data-pool-label={displayPoolLabel(def)}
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
                            {ready && (
                              <span className="cnp-readiness">
                                {ready.candidates} candidates · {ready.exactCandidates} exact / {ready.approxCandidates} approx / {ready.unmodeledCandidates} unmodeled creatures
                                <span className="sr-only"> Clause coverage across {ready.candidates} matching creatures: exact {ready.clauseExact}, approx {ready.clauseApprox}, unmodeled {ready.clauseUnmodeled} ({ready.readinessPct}% modeled).</span>
                              </span>
                            )}
                          </span>
                          <span className={`cnp-count${count === 0 ? ' is-zero' : ''}`}>
                            {count.toLocaleString('en-US')}
                            <span className="sr-only"> eligible creatures</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              ))}

              {groups.length === 0 && !customMatches && (
                <div className="cnp-empty">No pools match “{poolQuery}”.</div>
              )}

              {customMatches && (
                <section className="cnp-group" aria-label="Custom pool">
                  <h3 className="cnp-group-title">
                    Custom pool
                    <span className="cnp-group-count">{customPoolIds.length} selected</span>
                  </h3>
                  <button
                    type="button"
                    className={`cnp-row${selectedModes.includes('custom') ? ' is-selected' : ''}${customEligible === 0 ? ' is-empty' : ''}`}
                    aria-pressed={selectedModes.includes('custom')}
                    data-pool-id="custom"
                    data-pool-label="Custom pool"
                    onClick={() => selectMode('custom')}
                  >
                    <span className="cnp-radio" aria-hidden="true">{selectedModes.includes('custom') && <Check size={12} />}</span>
                    <span className="cnp-row-main">
                      <span className="cnp-row-head">
                        <span className="cnp-row-label">Custom pool</span>
                        <span className="cnp-tag">Global trait pool</span>
                        {selectedModes.includes('custom') && <span className="cnp-selected-tag">Selected</span>}
                      </span>
                      <span className="cnp-row-desc">
                        Empty starts from current build.
                      </span>
                    </span>
                    <span className={`cnp-count${customEligible === 0 ? ' is-zero' : ''}`}>
                      {customEligible.toLocaleString('en-US')}
                      <span className="sr-only"> eligible creatures</span>
                    </span>
                  </button>

                  {selectedModes.includes('custom') && (
                    <div className="cnp-custom">
                      <div className="cnp-custom-head">
                        <span className="cnp-custom-count">
                          <strong>{customPoolIds.length}</strong> selected · <strong>{customEligible}</strong> eligible after filters
                        </span>
                        <div className="cnp-custom-actions">
                          <button
                            type="button"
                            className="btn btn-sm"
                            aria-label="Replace the custom pool with the creatures in the current build"
                            onClick={() => onChangeCustomPoolIds(buildCreaturePoolIds(build, index))}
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
                        Duplicates allowed; no self-fusion.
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
            <div className="cnp-active-groups">
              {CONSTRAINT_GROUPS.map(({ field, title, kind }) => {
                const list = constraintsFor(field);
                if (list.length === 0) return null;
                const group = { field, title, kind };
                return (
                  <div className="cnp-chip-group" key={field}>
                    <span className="cnp-chip-title">{title} <em>{list.length}</em></span>
                    <div className="cnp-chips">
                      {list.map((name) => {
                        const known = constraintKnown(group, name);
                        const tone = field.startsWith('banned') ? ' is-ban' : ' is-req';
                        const label = displayConstraintValue(field, name);
                        return (
                          <span
                            className={`cnp-chip${tone}${known ? '' : ' is-unknown'}`}
                            key={name}
                          >
                            <span className="cnp-chip-text">{label}{!known && <em> (not in data)</em>}</span>
                            <button
                              type="button"
                              className="cnp-chip-x"
                              aria-label={`Remove ${label} from ${title.toLowerCase()}`}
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
                <p className="cnp-empty-inline">No required or banned items yet.</p>
              )}
            </div>

            <div className="cnp-search-row">
              <div className="search-field cnp-search">
                <Search size={15} aria-hidden="true" />
                <input
                  type="search"
                  value={constraintQuery}
                  onChange={(e) => setConstraintQuery(e.target.value)}
                  placeholder="Search creatures, traits, spells, items or archetypes…"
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
                {([
                  ['all', 'All'], ['creature', 'Creatures'], ['trait', 'Traits'], ['spell', 'Spells'], ['artifact', 'Artifacts'],
                  ['relic', 'Relics'], ['card', 'Cards'], ['guild', 'Guilds'], ['perk', 'Perks'], ['archetype', 'Archetypes'],
                ] as const).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    className={`chip${constraintKind === k ? ' is-active' : ''}`}
                    aria-pressed={constraintKind === k}
                    onClick={() => setConstraintKind(k)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {constraintKind === 'spell' && (
              <div className="cnp-spell-filters">
                <SpellFilterBar
                  className="cnp-spell-filterbar"
                  selection={spellSelection}
                  onSelectionChange={setSpellSelection}
                  counts={constraintSpellFacetCounts}
                  sort={spellSort}
                  onSortChange={(next) => setSpellSort(normalizeSpellSortId(next))}
                  showQuickRoles
                  quickRoleIds={['damage', 'heal', 'buff', 'debuff', 'control', 'barrier', 'cleanse', 'dispel', 'resurrect']}
                  ariaLabel="Filter required and banned spells"
                />
              </div>
            )}

            <section className="cnp-cresults" aria-label="Constraint results" {...constraintMenuHandlers}>
              <h3 className="cnp-group-title">
                Results
                <span className="cnp-group-count">{filteredConstraintItems.length} match{filteredConstraintItems.length === 1 ? '' : 'es'}</span>
              </h3>
              {filteredConstraintItems.slice(0, resultLimit).map((item, idx) => {
                const value = itemValue(item);
                const isReq = constraintsFor(item.fields.required).some((x) => normKey(x) === normKey(value));
                const isBan = constraintsFor(item.fields.banned).some((x) => normKey(x) === normKey(value));
                return (
                  <div
                    className={`cnp-cresult${isReq ? ' is-req' : isBan ? ' is-ban' : ''}`}
                    key={`${item.kind}-${item.name}-${idx}`}
                    data-constraint-name={item.name}
                    data-constraint-kind={item.kind}
                  >
                    <div className="cnp-cresult-main">
                      <strong>{item.name}</strong>
                      <span>{item.meta}</span>
                    </div>
                    <div className="cnp-cresult-actions">
                      <button
                        type="button"
                        className={`btn btn-sm cnp-toggle is-req${isReq ? ' is-on' : ''}`}
                        aria-pressed={isReq}
                        aria-label={`Require ${item.name}`}
                        onClick={() => toggleConstraint(item.fields.required, value, 'required')}
                      >
                        Require
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm cnp-toggle is-ban${isBan ? ' is-on' : ''}`}
                        aria-pressed={isBan}
                        aria-label={`Ban ${item.name}`}
                        onClick={() => toggleConstraint(item.fields.banned, value, 'banned')}
                      >
                        Ban
                      </button>
                    </div>
                  </div>
                );
              })}
              {filteredConstraintItems.length === 0 && (
                <p className="cnp-empty-inline">No items match “{constraintQuery}”.</p>
              )}
              {filteredConstraintItems.length > resultLimit && (
                <button type="button" className="btn btn-sm cnp-more" onClick={() => setResultLimit((n) => n + 60)}>
                  Show more ({filteredConstraintItems.length - resultLimit} remaining)
                </button>
              )}
            </section>
          </>
        )}

        {tab === 'locks' && (
          <>
            <section className="cnp-locks-intro">
              <h3 className="cnp-group-title">Artifact, Nether &amp; gems policy</h3>
              <div className="cnp-policy-grid" role="radiogroup" aria-label="Artifact, Nether & gems policy">
                {GEAR_POLICIES.map((p) => (
                  <label key={p.id} className={`cnp-policy${gearPolicy === p.id ? ' is-selected' : ''}`}>
                    <input
                      type="radio"
                      name="opt-gear-policy"
                      checked={gearPolicy === p.id}
                      onChange={() => onChangeGearPolicy(p.id)}
                    />
                    <span>
                      <strong>{p.label}</strong>
                      <em>{gearPolicyNote(p.id)}</em>
                    </span>
                  </label>
                ))}
              </div>
            </section>

            <p className="cnp-note">
              Position blocks swaps; Keep gear locks loadout.
            </p>

            <div className="cnp-locks-wrap">
              <table className="cnp-locks-table">
                <thead>
                  <tr>
                    <th scope="col">Slot</th>
                    <th scope="col">Creature + fusion</th>
                    {LOCK_ROWS.map((row) => (
                      <th scope="col" key={row.key}>
                        <InfoTip
                          plain
                          placement="top"
                          label={`${row.label} lock: ${row.hint}`}
                          content={row.hint}
                        >
                          {row.label}
                        </InfoTip>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {Array.from({ length: 6 }, (_, i) => {
                    const slot = build.party[i];
                    const p = slot?.creatureId ? index.creatureById.get(slot.creatureId) : null;
                    const f = slot?.fusionId ? index.creatureById.get(slot.fusionId) : null;
                    return (
                      <tr key={i}>
                        <th scope="row" className="num">{i + 1}</th>
                        <td className="cnp-lock-creature">
                          <strong>{p?.name ?? '—'}</strong>
                          <span>{f ? `+ ${f.name}` : 'no fusion'}</span>
                        </td>
                        {LOCK_ROWS.map((row) => {
                          const checked = (locks[row.key] ?? [])[i] === true;
                          return (
                            <td key={row.key} className="cnp-lock-cell">
                              <input
                                type="checkbox"
                                checked={checked}
                                aria-label={`Lock ${row.label} in slot ${i + 1}`}
                                aria-describedby={lockHintId(row.key)}
                                onChange={(e) => {
                                  const next: OptimizerSlotLocks = { ...locks };
                                  const arr = Array.from({ length: 6 }, (_, idx) => (locks[row.key] ?? [])[idx] === true);
                                  arr[i] = e.target.checked;
                                  next[row.key as OptimizerLockKey] = arr;
                                  onChangeLocks(next);
                                }}
                              />
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="sr-only">
              {LOCK_ROWS.map((row) => (
                <span key={row.key} id={lockHintId(row.key)}>{row.label}: {row.hint}</span>
              ))}
            </div>

            <div className="cnp-locks-actions">
              <button type="button" className="btn btn-sm" onClick={() => onChangeLocks({})} disabled={lockCount === 0}>
                <ShieldCheck size={13} aria-hidden="true" /> Clear all slot locks
              </button>
              <span className="sim-muted">
                {lockCount > 0 ? `${lockCount} lock${lockCount === 1 ? '' : 's'} active.` : 'No slot locks.'}
              </span>
            </div>
            <p className="cnp-note">
              <Star size={11} aria-hidden="true" /> Pinned results refer to the results table, not search locks.
            </p>
          </>
        )}
      </div>
    </Modal>
    {poolMenu.menu}
    </>
  );
}
