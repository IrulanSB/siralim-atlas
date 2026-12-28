/**
 * Pure before/after loadout diff helpers for the Upgrade page.
 *
 * `buildUpgradeDiff(current, target, data, index)` produces 7 diff cards (Slot I–VI + Team) with
 * compact current → target fields carrying added / changed / removed / unchanged status across
 * creatures, fusions, traits, artifacts, gems, Nether Stone and team rules.
 */
import type { AppData, Build, DataIndexes, PartySlot, RelicPlan } from '../../lib/types';
import { makeEmptyArtifact, makeEmptyGem, makeEmptyNether } from '../../lib/build';
import { normalizeManualGemSlotBonus } from '../../lib/gems';
import { normalizePersonalityId, personalityName } from '../../lib/personality';
import { normalizePerkOrder } from '../../lib/perkOrder';
import type { UpgradeAction, UpgradeCategory } from '../../lib/progression';
import type { UpgradeSlotFilterId } from './upgradeModel';

export type UpgradeDiffStatus = 'added' | 'changed' | 'removed' | 'unchanged';

export interface UpgradeDiffField {
  key: string;
  label: string;
  from: string | null;
  to: string | null;
  status: UpgradeDiffStatus;
}

export type UpgradeDiffSlotKey = 'slot-1' | 'slot-2' | 'slot-3' | 'slot-4' | 'slot-5' | 'slot-6' | 'team';

export interface UpgradeDiffSlot {
  key: UpgradeDiffSlotKey;
  /** 1..6 for party slots, null for Team. */
  slot: number | null;
  label: string;
  fields: UpgradeDiffField[];
  changed: number;
}

export interface UpgradeDiff {
  slots: UpgradeDiffSlot[];
  changed: number;
  added: number;
  removed: number;
  modified: number;
  unchanged: number;
  slotsChanged: number;
}

export interface UpgradeDiffChange extends UpgradeDiffField {
  slotKey: UpgradeDiffSlotKey;
  slotLabel: string;
  slot: number | null;
}

const ROMAN_SLOTS = ['I', 'II', 'III', 'IV', 'V', 'VI'] as const;

function padList<T>(value: readonly T[] | null | undefined, length: number, fallback: T): T[] {
  const out = Array.isArray(value) ? value.slice(0, length) : [];
  while (out.length < length) out.push(fallback);
  return out;
}

function normalizedSlot(slot: PartySlot | undefined, index: number): PartySlot {
  if (!slot) {
    return {
      id: `slot_${index + 1}`,
      creatureId: null,
      fusionId: null,
      artifact: makeEmptyArtifact(),
      artifactTraitId: null,
      nether: makeEmptyNether(),
      gems: [makeEmptyGem(), makeEmptyGem(), makeEmptyGem()],
      notes: '',
    };
  }
  const art = slot.artifact ?? makeEmptyArtifact();
  const nether = slot.nether ?? makeEmptyNether();
  const manualGemSlots = normalizeManualGemSlotBonus(slot.gemSlotBonus);
  const personality = normalizePersonalityId(slot.personality);
  const out: PartySlot = {
    ...slot,
    creatureId: slot.creatureId ?? null,
    fusionId: slot.fusionId ?? null,
    artifactTraitId: slot.artifactTraitId ?? null,
    ...(manualGemSlots !== undefined ? { gemSlotBonus: manualGemSlots } : { gemSlotBonus: undefined }),
    artifact: {
      typeId: art.typeId ?? null,
      tier: typeof art.tier === 'number' && Number.isFinite(art.tier) ? art.tier : 1,
      extraUpgrade: art.extraUpgrade === true,
      statSlots: padList(art.statSlots, 3, null),
      trickSlots: padList(art.trickSlots, 2, null),
      spellSlotId: art.spellSlotId ?? null,
    },
    nether: {
      enabled: nether.enabled === true,
      rarity: typeof nether.rarity === 'number' && Number.isFinite(nether.rarity) ? nether.rarity : 0,
      traitIds: padList(nether.traitIds, 3, null),
      spellIds: padList(nether.spellIds, 3, null),
      extraGemSlots: typeof nether.extraGemSlots === 'number' && Number.isFinite(nether.extraGemSlots) ? nether.extraGemSlots : 0,
      note: typeof nether.note === 'string' ? nether.note : '',
    },
    gems: Array.isArray(slot.gems) ? slot.gems : [],
  };
  if (personality !== undefined) out.personality = personality;
  else delete out.personality;
  return out;
}

function statusFor(from: string | null, to: string | null): UpgradeDiffStatus {
  if (from === to) return 'unchanged';
  if (from === null) return 'added';
  if (to === null) return 'removed';
  return 'changed';
}

function clean(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text ? text : null;
}

interface FieldOpts {
  core?: boolean;
}

function makeField(
  key: string,
  label: string,
  fromRaw: string | null | undefined,
  toRaw: string | null | undefined,
  opts: FieldOpts = {},
): UpgradeDiffField | null {
  const from = clean(fromRaw);
  const to = clean(toRaw);
  if (!opts.core && from === null && to === null && from === to) return null;
  return { key, label, from, to, status: statusFor(from, to) };
}

function creatureName(index: DataIndexes, id: string | null | undefined): string | null {
  if (!id) return null;
  return index.creatureById.get(id)?.name ?? id;
}

function creatureTraitName(index: DataIndexes, id: string | null | undefined): string | null {
  if (!id) return null;
  const creature = index.creatureById.get(id);
  if (!creature) return null;
  const trait = creature.traitId ? index.traitById.get(creature.traitId) : null;
  return clean(trait?.name ?? creature.traitName ?? creature.traitId);
}

function traitName(index: DataIndexes, id: string | null | undefined): string | null {
  if (!id) return null;
  return index.traitById.get(id)?.name ?? id;
}

function spellName(index: DataIndexes, id: string | null | undefined): string | null {
  if (!id) return null;
  return index.spellById.get(id)?.name ?? id;
}

function artifactModName(index: DataIndexes, id: string | null | undefined): string | null {
  if (!id) return null;
  return index.artModById.get(id)?.name ?? id;
}

function artifactTypeName(index: DataIndexes, id: string | null | undefined): string | null {
  if (!id) return null;
  return index.artifactTypeById.get(id)?.name ?? id;
}

function gemPropName(index: DataIndexes, id: string | null | undefined): string | null {
  if (!id) return null;
  return index.gemPropById.get(id)?.name ?? id;
}

function gemSummary(index: DataIndexes, gem: PartySlot['gems'][number] | undefined): string | null {
  if (!gem) return null;
  const spell = clean(spellName(index, gem.spellId));
  const tier = typeof gem.tier === 'number' && Number.isFinite(gem.tier) ? gem.tier : 1;
  const props = (gem.propertyIds ?? []).map((id) => gemPropName(index, id)).filter((x): x is string => !!x);
  if (!spell && tier <= 1 && props.length === 0) return null;
  const parts: string[] = [];
  if (spell) parts.push(spell);
  if (spell || tier > 1) parts.push(`T${tier}`);
  if (props.length > 0) parts.push(props.join(', '));
  return parts.join(' · ');
}

function netherSummary(slot: PartySlot): string | null {
  const n = slot.nether;
  if (!n.enabled) return null;
  const parts = [`rarity ${n.rarity}`];
  if (n.extraGemSlots > 0) parts.push(`+${n.extraGemSlots} gem slot${n.extraGemSlots === 1 ? '' : 's'}`);
  return `On · ${parts.join(' · ')}`;
}

function buildSlotDiff(
  current: PartySlot | undefined,
  target: PartySlot | undefined,
  slotIndex: number,
  index: DataIndexes,
  data: AppData,
): UpgradeDiffSlot {
  const cur = normalizedSlot(current, slotIndex);
  const tgt = normalizedSlot(target, slotIndex);
  const keyPrefix = `slot-${slotIndex + 1}` as UpgradeDiffSlotKey;
  const fields: UpgradeDiffField[] = [];
  const add = (field: UpgradeDiffField | null) => {
    if (field) fields.push(field);
  };

  add(makeField(`${keyPrefix}:creature`, 'Creature', creatureName(index, cur.creatureId), creatureName(index, tgt.creatureId), { core: true }));
  add(makeField(`${keyPrefix}:personality`, 'Personality', personalityName(data, cur.personality), personalityName(data, tgt.personality)));
  add(makeField(`${keyPrefix}:fusion`, 'Fusion', creatureName(index, cur.fusionId), creatureName(index, tgt.fusionId), { core: true }));
  add(makeField(`${keyPrefix}:innate-trait`, 'Innate trait', creatureTraitName(index, cur.creatureId), creatureTraitName(index, tgt.creatureId)));
  add(makeField(`${keyPrefix}:fused-trait`, 'Fused trait', creatureTraitName(index, cur.fusionId), creatureTraitName(index, tgt.fusionId)));
  add(makeField(`${keyPrefix}:artifact-trait`, 'Artifact trait', traitName(index, cur.artifactTraitId), traitName(index, tgt.artifactTraitId)));

  add(makeField(`${keyPrefix}:artifact-type`, 'Artifact type', artifactTypeName(index, cur.artifact.typeId), artifactTypeName(index, tgt.artifact.typeId), { core: true }));
  add(makeField(`${keyPrefix}:artifact-tier`, 'Artifact tier', `T${cur.artifact.tier}`, `T${tgt.artifact.tier}`, { core: true }));
  add(makeField(`${keyPrefix}:artifact-extra`, 'Extra upgrade', cur.artifact.extraUpgrade ? 'Yes' : null, tgt.artifact.extraUpgrade ? 'Yes' : null));

  for (let si = 0; si < 3; si += 1) {
    add(makeField(
      `${keyPrefix}:artifact-stat-${si + 1}`,
      `Stat slot ${si + 1}`,
      artifactModName(index, cur.artifact.statSlots[si]),
      artifactModName(index, tgt.artifact.statSlots[si]),
    ));
  }
  for (let ti = 0; ti < 2; ti += 1) {
    add(makeField(
      `${keyPrefix}:artifact-trick-${ti + 1}`,
      `Trick slot ${ti + 1}`,
      artifactModName(index, cur.artifact.trickSlots[ti]),
      artifactModName(index, tgt.artifact.trickSlots[ti]),
    ));
  }
  add(makeField(`${keyPrefix}:artifact-spell`, 'Artifact spell slot', spellName(index, cur.artifact.spellSlotId), spellName(index, tgt.artifact.spellSlotId)));

  if (cur.gems.length !== 3 || tgt.gems.length !== 3) {
    add(makeField(`${keyPrefix}:gem-slots`, 'Gem slots', String(cur.gems.length), String(tgt.gems.length), { core: true }));
  }
  const curManual = cur.gemSlotBonus ?? 0;
  const tgtManual = tgt.gemSlotBonus ?? 0;
  if (curManual !== tgtManual) {
    add(makeField(
      `${keyPrefix}:gem-manual-slots`,
      'Manual gem slots',
      curManual > 0 ? String(curManual) : null,
      tgtManual > 0 ? String(tgtManual) : null,
    ));
  }
  const gemCount = Math.max(cur.gems.length, tgt.gems.length);
  for (let gi = 0; gi < gemCount; gi += 1) {
    add(makeField(`${keyPrefix}:gem-${gi + 1}`, `Gem ${gi + 1}`, gemSummary(index, cur.gems[gi]), gemSummary(index, tgt.gems[gi])));
  }

  add(makeField(`${keyPrefix}:nether`, 'Nether stone', netherSummary(cur), netherSummary(tgt)));
  for (let k = 0; k < 3; k += 1) {
    add(makeField(
      `${keyPrefix}:nether-trait-${k + 1}`,
      `Nether trait ${k + 1}`,
      traitName(index, cur.nether.traitIds[k]),
      traitName(index, tgt.nether.traitIds[k]),
    ));
  }
  for (let k = 0; k < 3; k += 1) {
    add(makeField(
      `${keyPrefix}:nether-spell-${k + 1}`,
      `Nether spell ${k + 1}`,
      spellName(index, cur.nether.spellIds[k]),
      spellName(index, tgt.nether.spellIds[k]),
    ));
  }

  return {
    key: keyPrefix,
    slot: slotIndex + 1,
    label: `Slot ${ROMAN_SLOTS[slotIndex]}`,
    fields,
    changed: fields.filter((f) => f.status !== 'unchanged').length,
  };
}

function specName(index: DataIndexes, id: string | null | undefined): string | null {
  if (!id) return null;
  return index.specById.get(id)?.name ?? id;
}

function perkName(index: DataIndexes, id: string): string {
  return index.perkById.get(id)?.name ?? id;
}

function perksSummary(build: Build, index: DataIndexes): string | null {
  const entries = Object.entries(build.perkRanks ?? {})
    .filter(([, rank]) => typeof rank === 'number' && Number.isFinite(rank) && rank > 0)
    .sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return null;
  return entries.map(([id, rank]) => `${perkName(index, id)} ×${Math.round(rank)}`).join(', ');
}

function perkOrderSummary(build: Build, data: AppData, index: DataIndexes): string | null {
  const order = normalizePerkOrder(build, data);
  if (order.length === 0) return null;
  return order.map((id) => perkName(index, id)).join(' → ');
}

function anointmentsSummary(build: Build, index: DataIndexes): string | null {
  const ids = (build.anointments ?? [])
    .filter((id): id is string => typeof id === 'string' && id.length > 0)
    .slice()
    .sort((a, b) => a.localeCompare(b));
  if (ids.length === 0) return null;
  return ids.map((id) => perkName(index, id)).join(', ');
}

function relicMap(build: Build): Map<string, RelicPlan> {
  const map = new Map<string, RelicPlan>();
  for (const plan of build.relics ?? []) {
    if (!plan || !plan.relicId || map.has(plan.relicId)) continue;
    map.set(plan.relicId, plan);
  }
  return map;
}

function relicsSummary(build: Build, index: DataIndexes): string | null {
  const map = relicMap(build);
  if (map.size === 0) return null;
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([relicId, plan]) => {
      const name = index.relicById.get(relicId)?.name ?? relicId;
      const rank = typeof plan.rank === 'number' && Number.isFinite(plan.rank) ? Math.round(plan.rank) : 1;
      const bearer = typeof plan.bearer === 'number' && Number.isFinite(plan.bearer) ? ` · Slot ${plan.bearer + 1}` : '';
      return `${name} R${rank}${bearer}`;
    })
    .join('; ');
}

function cardsSummary(build: Build, index: DataIndexes): string | null {
  const entries = Object.entries(build.cardTargets ?? {})
    .filter(([, tier]) => typeof tier === 'number' && Number.isFinite(tier) && tier > 0)
    .sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return null;
  return entries.map(([id, tier]) => {
    const family = index.cardById.get(id)?.family ?? id;
    return `${family} T${Math.round(tier)}`;
  }).join(', ');
}

function guildsSummary(build: Build, data: AppData): string | null {
  const entries = Object.entries(build.guildTargets ?? {})
    .filter(([, rank]) => typeof rank === 'number' && Number.isFinite(rank) && rank > 0)
    .sort(([a], [b]) => a.localeCompare(b));
  if (entries.length === 0) return null;
  return entries.map(([id, rank]) => {
    const name = data.reference.guilds.find((g) => g.id === id)?.name ?? id;
    return `${name} R${Math.round(rank)}`;
  }).join(', ');
}

function buildTeamDiff(current: Build, target: Build, data: AppData, index: DataIndexes): UpgradeDiffSlot {
  const fields: UpgradeDiffField[] = [];
  const add = (field: UpgradeDiffField | null) => {
    if (field) fields.push(field);
  };

  add(makeField('team:specialization', 'Specialization', specName(index, current.specializationId), specName(index, target.specializationId), { core: true }));
  add(makeField(
    'team:ascension',
    'Royal Ascension',
    current.ascensionAllSpecs === true ? 'On' : null,
    target.ascensionAllSpecs === true ? 'On' : null,
  ));
  add(makeField('team:perks', 'Perks', perksSummary(current, index), perksSummary(target, index)));
  add(makeField('team:perk-order', 'Perk order', perkOrderSummary(current, data, index), perkOrderSummary(target, data, index)));
  add(makeField('team:anointments', 'Anointments', anointmentsSummary(current, index), anointmentsSummary(target, index)));
  add(makeField('team:relics', 'Relics', relicsSummary(current, index), relicsSummary(target, index)));
  add(makeField('team:cards', 'Cards', cardsSummary(current, index), cardsSummary(target, index)));
  add(makeField('team:guilds', 'Guilds', guildsSummary(current, data), guildsSummary(target, data)));

  return {
    key: 'team',
    slot: null,
    label: 'Team',
    fields,
    changed: fields.filter((f) => f.status !== 'unchanged').length,
  };
}

/** Build the full before/after diff between the current build and an upgrade target snapshot. */
export function buildUpgradeDiff(
  current: Build,
  target: Build,
  data: AppData,
  index: DataIndexes,
): UpgradeDiff {
  const slots: UpgradeDiffSlot[] = [];
  for (let i = 0; i < 6; i += 1) {
    slots.push(buildSlotDiff(current.party?.[i], target.party?.[i], i, index, data));
  }
  slots.push(buildTeamDiff(current, target, data, index));

  let added = 0;
  let removed = 0;
  let modified = 0;
  let unchanged = 0;
  for (const slot of slots) {
    for (const field of slot.fields) {
      if (field.status === 'added') added += 1;
      else if (field.status === 'removed') removed += 1;
      else if (field.status === 'changed') modified += 1;
      else unchanged += 1;
    }
  }
  return {
    slots,
    changed: added + removed + modified,
    added,
    removed,
    modified,
    unchanged,
    slotsChanged: slots.filter((s) => s.changed > 0).length,
  };
}

/** Flatten changed diff fields with their slot context (used for applied-summary highlights). */
export function collectUpgradeDiffChanges(diff: UpgradeDiff): UpgradeDiffChange[] {
  const out: UpgradeDiffChange[] = [];
  for (const slot of diff.slots) {
    for (const field of slot.fields) {
      if (field.status === 'unchanged') continue;
      out.push({ ...field, slotKey: slot.key, slotLabel: slot.label, slot: slot.slot });
    }
  }
  return out;
}

/** Filter diff slots/fields by slot filter and optional changes-only toggle. */
export function filterUpgradeDiffSlots(
  slots: readonly UpgradeDiffSlot[],
  filter: UpgradeSlotFilterId,
  changesOnly: boolean,
): UpgradeDiffSlot[] {
  return slots
    .filter((slot) => filter === 'all' || slot.key === filter)
    .map((slot) => {
      const fields = changesOnly ? slot.fields.filter((f) => f.status !== 'unchanged') : slot.fields.slice();
      return { ...slot, fields, changed: fields.filter((f) => f.status !== 'unchanged').length };
    });
}

export type UpgradeDiffView = 'slot' | 'kind' | 'cost';

export interface UpgradeDiffGroupEntry {
  slotKey: UpgradeDiffSlotKey;
  slotLabel: string;
  field: UpgradeDiffField;
}

export interface UpgradeDiffGroup {
  key: string;
  label: string;
  changed: number;
  total: number;
  entries: UpgradeDiffGroupEntry[];
  /** Formatted modeled cost summary (cost view only). */
  costText?: string;
  costKeys?: string[];
}

export type UpgradeDiffKindKey = 'creature' | 'fusion' | 'traits' | 'artifact' | 'gems' | 'nether' | 'team' | 'other';

const DIFF_KIND_ORDER: { key: UpgradeDiffKindKey; label: string }[] = [
  { key: 'creature', label: 'Creatures' },
  { key: 'fusion', label: 'Fusion partners' },
  { key: 'traits', label: 'Traits' },
  { key: 'artifact', label: 'Artifacts' },
  { key: 'gems', label: 'Spell Gems' },
  { key: 'nether', label: 'Nether Stones' },
  { key: 'team', label: 'Team & rules' },
  { key: 'other', label: 'Other fields' },
];

export function diffFieldKind(key: string): UpgradeDiffKindKey {
  if (key.startsWith('team:')) return 'team';
  const colon = key.indexOf(':');
  const suffix = colon >= 0 ? key.slice(colon + 1) : key;
  if (suffix === 'creature' || suffix === 'personality') return 'creature';
  if (suffix === 'fusion') return 'fusion';
  if (suffix === 'innate-trait' || suffix === 'fused-trait') return 'traits';
  if (suffix.startsWith('artifact-')) return 'artifact';
  if (suffix.startsWith('gem-')) return 'gems';
  if (suffix.startsWith('nether')) return 'nether';
  return 'other';
}

/** Group diff rows by change kind across slots (changed/total counts use all visible fields). */
export function groupUpgradeDiffByKind(slots: readonly UpgradeDiffSlot[]): UpgradeDiffGroup[] {
  const buckets = new Map<UpgradeDiffKindKey, UpgradeDiffGroup>();
  for (const slot of slots) {
    for (const field of slot.fields) {
      const kind = diffFieldKind(field.key);
      let group = buckets.get(kind);
      if (!group) {
        group = {
          key: kind,
          label: DIFF_KIND_ORDER.find((k) => k.key === kind)?.label ?? kind,
          changed: 0,
          total: 0,
          entries: [],
        };
        buckets.set(kind, group);
      }
      group.total += 1;
      if (field.status !== 'unchanged') group.changed += 1;
      group.entries.push({ slotKey: slot.key, slotLabel: slot.label, field });
    }
  }
  return DIFF_KIND_ORDER
    .map((def) => buckets.get(def.key))
    .filter((g): g is UpgradeDiffGroup => !!g && g.entries.length > 0);
}

const DIFF_COST_DEFS: { key: string; label: string; numeric: boolean }[] = [
  { key: 'brimstone', label: 'Brimstone', numeric: true },
  { key: 'piety', label: 'Piety', numeric: true },
  { key: 'perkPoints', label: 'Perk points', numeric: true },
  { key: 'cardCopies', label: 'Card copies', numeric: true },
  { key: 'guildRanks', label: 'Guild ranks', numeric: true },
  { key: 'netherRarity', label: 'Nether rarity', numeric: true },
];

const DIFF_COST_ORDER = [...DIFF_COST_DEFS.map((d) => d.key), 'unpriced', 'no-cost', 'other'];
const DIFF_COST_LABELS: Record<string, string> = {
  ...Object.fromEntries(DIFF_COST_DEFS.map((d) => [d.key, d.label])),
  unpriced: 'Unpriced materials',
  'no-cost': 'No modeled cost',
  other: 'Other changes',
};

function actionCostKeys(action: UpgradeAction): string[] {
  const cost = action.cost as unknown as Record<string, unknown>;
  const keys: string[] = [];
  for (const def of DIFF_COST_DEFS) {
    const value = cost[def.key];
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) keys.push(def.key);
  }
  if (keys.length > 0) return keys;
  const unmodeled = (action.cost as unknown as { unmodeled?: unknown }).unmodeled;
  if (Array.isArray(unmodeled) && unmodeled.length > 0) return ['unpriced'];
  return ['no-cost'];
}

/**
 * Group changed diff rows by the modeled cost dimension of the plan actions that produce them.
 * Each group reports the summed cost for the unique actions mapped into it.
 */
export function groupUpgradeDiffByCost(
  slots: readonly UpgradeDiffSlot[],
  actions: readonly UpgradeAction[],
): UpgradeDiffGroup[] {
  const changedByKey = new Map<string, UpgradeDiffGroupEntry>();
  for (const slot of slots) {
    for (const field of slot.fields) {
      if (field.status === 'unchanged') continue;
      if (!changedByKey.has(field.key)) {
        changedByKey.set(field.key, { slotKey: slot.key, slotLabel: slot.label, field });
      }
    }
  }
  const buckets = new Map<string, {
    entries: Map<string, UpgradeDiffGroupEntry>;
    actionIds: Set<string>;
    amounts: Record<string, number>;
  }>();
  const ensure = (key: string) => {
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { entries: new Map(), actionIds: new Set(), amounts: {} };
      buckets.set(key, bucket);
    }
    return bucket;
  };
  const claimed = new Set<string>();
  for (const action of actions) {
    const keys = diffFieldKeysForAction(action).filter((key) => changedByKey.has(key));
    if (keys.length === 0) continue;
    const costKeys = actionCostKeys(action);
    for (const costKey of costKeys) {
      const bucket = ensure(costKey);
      for (const key of keys) {
        const entry = changedByKey.get(key)!;
        bucket.entries.set(key, entry);
        claimed.add(key);
      }
      if (!bucket.actionIds.has(action.id)) {
        bucket.actionIds.add(action.id);
        if (DIFF_COST_DEFS.some((d) => d.key === costKey)) {
          const value = (action.cost as unknown as Record<string, unknown>)[costKey];
          if (typeof value === 'number' && Number.isFinite(value)) {
            bucket.amounts[costKey] = (bucket.amounts[costKey] ?? 0) + value;
          }
        }
      }
    }
  }
  for (const [key, entry] of changedByKey) {
    if (claimed.has(key)) continue;
    ensure('other').entries.set(key, entry);
  }
  const groups: UpgradeDiffGroup[] = [];
  for (const key of DIFF_COST_ORDER) {
    const bucket = buckets.get(key);
    if (!bucket || bucket.entries.size === 0) continue;
    const entries = [...bucket.entries.values()];
    const costKeys: string[] = [];
    const parts: string[] = [];
    for (const def of DIFF_COST_DEFS) {
      const amount = bucket.amounts[def.key];
      if (amount && amount > 0) {
        costKeys.push(def.key);
        parts.push(`${Math.round(amount).toLocaleString('en-US')} ${def.label.toLowerCase()}`);
      }
    }
    groups.push({
      key,
      label: DIFF_COST_LABELS[key] ?? key,
      changed: entries.length,
      total: entries.length,
      entries,
      costText: parts.join(' · ') || (key === 'unpriced' ? 'Cost not modeled' : undefined),
      costKeys,
    });
  }
  return groups;
}

function teamFieldKeyForCategory(category: UpgradeCategory): string | null {
  switch (category) {
    case 'specialization': return 'team:specialization';
    case 'ascension': return 'team:ascension';
    case 'perk': return 'team:perks';
    case 'perk-order': return 'team:perk-order';
    case 'anointment': return 'team:anointments';
    case 'relic': return 'team:relics';
    case 'card': return 'team:cards';
    case 'guild': return 'team:guilds';
    default: return null;
  }
}

/**
 * Diff field keys impacted by one action. Used to highlight affected diff rows for the currently
 * selected actions. Deterministic mapping from category/slotIndex/action id.
 */
export function diffFieldKeysForAction(action: Pick<UpgradeAction, 'id' | 'category' | 'slotIndex'>): string[] {
  const out: string[] = [];
  if (typeof action.slotIndex !== 'number') {
    const key = teamFieldKeyForCategory(action.category);
    return key ? [key] : out;
  }
  const prefix = `slot-${action.slotIndex + 1}`;
  const push = (suffix: string) => out.push(`${prefix}:${suffix}`);
  switch (action.category) {
    case 'creature':
      push('creature');
      push('innate-trait');
      break;
    case 'personality':
      push('personality');
      break;
    case 'fusion':
      push('fusion');
      push('fused-trait');
      break;
    case 'artifact-type':
      push('artifact-type');
      break;
    case 'artifact-tier':
      push('artifact-tier');
      break;
    case 'artifact-extra':
      push('artifact-extra');
      break;
    case 'artifact-stat': {
      const m = /artifact-stat-(\d+)/.exec(action.id);
      push(`artifact-stat-${m ? Number(m[1]) + 1 : 1}`);
      break;
    }
    case 'artifact-trick': {
      const m = /artifact-trick-(\d+)/.exec(action.id);
      push(`artifact-trick-${m ? Number(m[1]) + 1 : 1}`);
      break;
    }
    case 'artifact-trait':
      push('artifact-trait');
      break;
    case 'artifact-spell':
      push('artifact-spell');
      break;
    case 'gem-spell':
    case 'gem-tier':
    case 'gem-property': {
      const m = /-gem-(\d+)-/.exec(action.id);
      push(`gem-${m ? Number(m[1]) + 1 : 1}`);
      break;
    }
    case 'gem-slots':
      push('gem-slots');
      break;
    case 'nether': {
      const trait = /nether-trait-(\d+)/.exec(action.id);
      sectionCheck(action.id, trait, 'nether-trait', push);
      const spell = /nether-spell-(\d+)/.exec(action.id);
      sectionCheck(action.id, spell, 'nether-spell', push);
      if (!trait && !spell) push('nether');
      break;
    }
    default:
      break;
  }
  return out;
}

function sectionCheck(id: string, match: RegExpExecArray | null, prefix: string, push: (suffix: string) => void): void {
  if (match) push(`${prefix}-${Number(match[1]) + 1}`);
  void id;
}
