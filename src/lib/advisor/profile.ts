/**
 * Static, pure, lightweight Team Profile for the Advisor.
 *
 * Never runs the simulator (`evaluateBuild` / `deriveParty` / optimizer). It
 * only uses analyzer models, role facts, curated data, and build helpers so it
 * can run on every Workbench keystroke cheaply. Results are memoized by a
 * content fingerprint of the build + data snapshot.
 */
import type { AppData, Build, DataIndexes, PartySlot } from '../types';
import {
  activePerkPoints, anointmentCap, effectiveBaseStats, effectiveCreatureClass, fusedTraitId, primaryTraitId,
  propSlotsForTier, specPerks, validateBuild,
} from '../build';
import { gemSwappedClass } from '../pickerUtils';
import { gemClassPermission } from '../gems';
import { positionalPerkConflicts } from '../positional';
import { analyzeGenericText, analyzePerk, analyzeRelic, analyzeSpell, analyzeTrait, analyzeArtifactMod, analyzeGemProp, modelAssumptionIds } from '../sim/effects';
import type { CoverageTier } from '../sim/ir';
import { ARCHETYPE_IDS, type ArchetypeId } from '../sim/optimizerArchetypes';
import {
  ROLE_GROUPS, ROLE_IDS, addCoverageCounts, coverageTierOf, finalizeCoverage, roleTagsForArtifactMod, roleTagsForCardTier,
  roleTagsForGemProp, roleTagsForPerk, roleTagsForRelic, roleTagsForSpell, roleTagsForTrait, zeroCoverage,
  type EffectRoleFacts, type RoleGroupCoverage, type RoleGroupId, type RoleEvidenceSource, type RoleId,
} from './roles';
import type {
  CoverageCounts, EffectDependency, PickFact, PickKind, SlotGemProfile, SlotProfile, TeamDependencyFact, TeamProfile,
} from './types';

type RoleEvidenceMap = Partial<Record<RoleId, RoleEvidenceSource[]>>;

interface AnyModel {
  name?: string;
  ir?: import('../sim/ir').EffectIR;
  coverage?: {
    exact?: number;
    approx?: number;
    unmodeled?: number;
    totalClauses?: number;
    tier?: CoverageTier;
    tags?: string[];
    assumptionIds?: string[];
    unmodeledReasons?: string[];
  };
  tags?: string[];
  rules?: string[];
  unmodeledParts?: string[];
  ignored?: string;
  modeled?: boolean;
  assumptionIds?: string[];
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v)).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`;
}

function hashString(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Content fingerprint of the build fields that affect the Advisor profile. */
export function buildFingerprint(build: Build, data: Pick<AppData, 'meta'>): string {
  const content = {
    v: `${data.meta?.snapshot ?? ''}|${data.meta?.version ?? ''}|${build.dataVersion ?? ''}`,
    id: build.id,
    spec: build.specializationId,
    ascensionAllSpecs: !!build.ascensionAllSpecs,
    party: build.party.map((slot) => ({
      id: slot.id,
      creatureId: slot.creatureId,
      fusionId: slot.fusionId,
      artifact: slot.artifact,
      artifactTraitId: slot.artifactTraitId,
      personality: slot.personality ?? null,
      nether: slot.nether,
      gems: slot.gems,
    })),
    perkRanks: build.perkRanks ?? {},
    perkOrder: build.perkOrder ?? null,
    anointments: build.anointments ?? [],
    relics: build.relics ?? [],
    cardTargets: build.cardTargets ?? {},
    guildTargets: build.guildTargets ?? {},
  };
  return hashString(stableStringify(content));
}

function cloneEvidence(map: RoleEvidenceMap, role: RoleId, sources: readonly RoleEvidenceSource[]): void {
  const list = map[role] ?? (map[role] = []);
  for (const s of sources) if (!list.includes(s)) list.push(s);
}

function mergeRoleFacts(target: RoleEvidenceMap, facts: EffectRoleFacts): void {
  for (const role of facts.roleList) {
    cloneEvidence(target, role, facts.roles[role] ?? []);
  }
}

function addDependency(list: EffectDependency[], seen: Set<string>, dep: EffectDependency): void {
  const key = [dep.kind, (dep.value ?? '').toLowerCase(), dep.qualifier ?? '', dep.requiresAll ? 'all' : '', dep.minCount ?? ''].join('|');
  if (seen.has(key)) return;
  seen.add(key);
  list.push(dep);
}

interface PickInput {
  id: string;
  kind: PickKind;
  name: string;
  source: string;
  slotIndex?: number;
  bearer?: number | null;
  model: AnyModel;
  facts: EffectRoleFacts;
  inert?: boolean;
  inertReason?: string;
}

function unmodeledReasonsOf(model: AnyModel, facts: EffectRoleFacts): string[] {
  const out: string[] = [];
  const push = (s: unknown) => {
    if (typeof s !== 'string') return;
    const clean = s.replace(/\s+/g, ' ').trim();
    if (clean && !out.includes(clean)) out.push(clean);
  };
  for (const r of model.coverage?.unmodeledReasons ?? []) push(r);
  for (const r of model.unmodeledParts ?? []) push(r);
  if (out.length === 0 && model.ignored) push(model.ignored);
  if (out.length === 0 && facts.utilityReasons.length > 0) for (const r of facts.utilityReasons) push(r);
  if (out.length === 0 && facts.coverage.unmodeled > 0) push('Unmodeled clause(s) ignored by the simulator.');
  return out;
}

function makePick(input: PickInput): PickFact {
  const { model, facts } = input;
  const coverage = facts.coverage;
  const tier: CoverageTier = input.inert ? 'unmodeled' : (coverageTierOf(coverage) === 'unmodeled' && coverage.total === 0 && model.modeled ? 'approx' : coverageTierOf(coverage));
  let assumptionIds: string[] = [];
  try {
    assumptionIds = modelAssumptionIds(model as unknown as Parameters<typeof modelAssumptionIds>[0]);
  } catch {
    assumptionIds = [];
  }
  const reasons = unmodeledReasonsOf(model, facts);
  if (input.inertReason && !reasons.includes(input.inertReason)) reasons.unshift(input.inertReason);
  const rules = Array.isArray(model.rules) ? model.rules.filter((r) => typeof r === 'string' && r.trim()).slice(0, 6) : [];
  const pick: PickFact = {
    id: input.id,
    kind: input.kind,
    name: input.name,
    ...(input.slotIndex != null ? { slotIndex: input.slotIndex } : {}),
    ...(input.bearer != null ? { bearer: input.bearer } : {}),
    source: input.source,
    coverageTier: tier,
    coverage,
    assumptionIds,
    reasons,
    rules,
    roles: facts.roleList,
    ...(facts.roleList.length ? { roleEvidence: facts.roles } : {}),
    ...(facts.dependencies.length ? { dependencies: facts.dependencies } : {}),
    ...(facts.archetypes.length ? { archetypes: facts.archetypes } : {}),
    ...(facts.utility || input.inert ? { utility: facts.utility } : {}),
    ...(input.inert ? { inert: true, inertReason: input.inertReason ?? 'Inert pick' } : {}),
  };
  return pick;
}

function classifyPicks(picks: PickFact[]): { unmodeled: PickFact[]; inert: PickFact[]; approx: PickFact[] } {
  const unmodeled: PickFact[] = [];
  const inert: PickFact[] = [];
  const approx: PickFact[] = [];
  for (const p of picks) {
    if (p.inert) { inert.push(p); continue; }
    const hasUnmodeled = p.coverage.unmodeled > 0 || p.coverageTier === 'unmodeled';
    if (hasUnmodeled) { unmodeled.push(p); continue; }
    if (p.coverage.approx > 0 || p.coverageTier === 'approx') approx.push(p);
  }
  return { unmodeled, inert, approx };
}

function rolesForPicks(picks: PickFact[], evid: RoleEvidenceMap): RoleId[] {
  for (const p of picks) {
    if (p.inert || p.coverageTier === 'unmodeled') continue;
    for (const r of p.roles) cloneEvidence(evid, r, p.roleEvidence?.[r] ?? ['data-tag']);
  }
  return ROLE_IDS.filter((r) => evid[r] != null);
}

function coverageForPicks(picks: PickFact[]): CoverageCounts {
  const sum = { exact: 0, approx: 0, unmodeled: 0 };
  for (const p of picks) {
    if (p.inert) continue;
    addCoverageCounts(sum, p.coverage);
  }
  return finalizeCoverage(sum);
}

function dependenciesForPicks(picks: PickFact[], slotIndex?: number): EffectDependency[] {
  const out: EffectDependency[] = [];
  const seen = new Set<string>();
  for (const p of picks) {
    for (const dep of p.dependencies ?? []) addDependency(out, seen, dep);
  }
  void slotIndex;
  return out;
}

function spellClassSummary(picks: PickFact[]): { klass: string; count: number; spells: string[] }[] {
  const map = new Map<string, { klass: string; count: number; spells: string[] }>();
  for (const p of picks) {
    if (p.kind !== 'spell' || p.inert) continue;
    const parts = p.name ? [p.name] : [];
    // Spells are recorded with their class in source metadata by the caller via `spellClass`.
    void parts;
  }
  return [...map.values()];
}

/** Recompute the class summary from slot gems + artifact spell (also used for team rollup). */
function collectSpellClasses(entries: { klass: string; name: string }[]): { klass: string; count: number; spells: string[] }[] {
  const map = new Map<string, { klass: string; count: number; spells: string[] }>();
  for (const e of entries) {
    if (!e.klass) continue;
    const cur = map.get(e.klass) ?? { klass: e.klass, count: 0, spells: [] };
    cur.count += 1;
    if (e.name && !cur.spells.includes(e.name)) cur.spells.push(e.name);
    map.set(e.klass, cur);
  }
  return [...map.values()].sort((a, b) => b.count - a.count || a.klass.localeCompare(b.klass));
}

function emptySlotProfile(slotIndex: number): SlotProfile {
  return {
    slotIndex,
    hasCreature: false,
    creatureId: null,
    creatureName: null,
    primaryClass: null,
    fusionId: null,
    fusionName: null,
    fusionClass: null,
    effectiveClass: null,
    race: null,
    family: null,
    baseStats: null,
    primaryDamageStat: null,
    roles: [],
    roleEvidence: {},
    dependencies: [],
    archetypes: [],
    coverage: zeroCoverage(),
    picks: [],
    unmodeledPicks: [],
    inertPicks: [],
    approxPicks: [],
    spellClasses: [],
    gems: [],
    artifact: {
      typeId: null, typeName: null, tier: 1, extraUpgrade: false, traitId: null, traitName: null, spellId: null, spellName: null,
    },
    nether: { enabled: false, traitIds: [], spellIds: [], extraGemSlots: 0, rarity: 0 },
    traitIds: [],
    artifactPlanned: false,
  };
}

/**
 * Build the static team profile. Memoized by content fingerprint; pure and
 * simulation-free. Partial and empty builds are respected (no false role gaps
 * are created here — rules decide how noisy to be).
 */
export function buildTeamProfile(build: Build, data: AppData, index: DataIndexes): TeamProfile {
  const fingerprint = buildFingerprint(build, data);
  const cached = profileCache.get(fingerprint);
  if (cached) {
    profileCache.delete(fingerprint);
    profileCache.set(fingerprint, cached);
    return cached;
  }
  const profile = computeTeamProfile(build, data, index, fingerprint);
  profileCache.set(fingerprint, profile);
  while (profileCache.size > 24) {
    const first = profileCache.keys().next().value as string | undefined;
    if (first == null) break;
    profileCache.delete(first);
  }
  return profile;
}

const profileCache = new Map<string, TeamProfile>();

function computeTeamProfile(build: Build, data: AppData, index: DataIndexes, fingerprint: string): TeamProfile {
  const partySize = Math.max(1, data.rules?.teamRules?.partySize || 6);
  const slotPicks: PickFact[][] = build.party.map(() => []);
  const slotFacts: EffectRoleFacts[][] = build.party.map(() => []);
  const slotSpells: { klass: string; name: string }[][] = build.party.map(() => []);
  const teamPicks: PickFact[] = [];
  const teamFacts: EffectRoleFacts[] = [];
  const teamSpells: { klass: string; name: string }[] = [];

  // ---- Per-slot picks -----------------------------------------------------
  const slotList = build.party.map((slot, i) => ({ slot, i }));
  for (const { slot, i } of slotList) {
    if (!slot.creatureId) continue;
    const primary = index.creatureById.get(slot.creatureId) ?? null;
    const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
    const picks = slotPicks[i]!;
    const factsList = slotFacts[i]!;
    const addPick = (pick: PickFact, facts: EffectRoleFacts) => {
      picks.push(pick);
      factsList.push(facts);
    };

    // Innate + fused + artifact + nether traits.
    const traitRefs: { traitId: string; source: string; kind: 'innate' | 'fused' | 'artifact' | 'nether'; idx?: number }[] = [];
    const innateId = primaryTraitId(slot, index);
    if (innateId) traitRefs.push({ traitId: innateId, source: 'Innate', kind: 'innate' });
    const fusedId = fusedTraitId(slot, index);
    if (fusedId) traitRefs.push({ traitId: fusedId, source: 'Fused', kind: 'fused' });
    if (slot.artifactTraitId) traitRefs.push({ traitId: slot.artifactTraitId, source: 'Artifact Trait', kind: 'artifact' });
    if (slot.nether?.enabled) {
      (slot.nether.traitIds ?? []).forEach((tid, idx) => {
        if (tid) traitRefs.push({ traitId: tid, source: `Nether target ${idx + 1}`, kind: 'nether', idx });
      });
    }
    for (const ref of traitRefs) {
      const trait = index.traitById.get(ref.traitId);
      if (!trait) continue;
      const model = analyzeTrait(trait) as unknown as AnyModel;
      const facts = roleTagsForTrait(trait);
      const id = ref.kind === 'innate' ? `slot:${i}:innate:${trait.id}`
        : ref.kind === 'fused' ? `slot:${i}:fused:${trait.id}`
          : ref.kind === 'artifact' ? `slot:${i}:artifactTrait:${trait.id}`
            : `slot:${i}:netherTrait:${ref.idx ?? 0}:${trait.id}`;
      addPick(makePick({ id, kind: 'trait', name: trait.name, source: ref.source, slotIndex: i, model, facts }), facts);
    }

    // Artifact mods + spell slot.
    const art = slot.artifact;
    (art.statSlots ?? []).forEach((modId, si) => {
      if (!modId) return;
      const mod = index.artModById.get(modId);
      if (!mod) return;
      const model = analyzeArtifactMod(mod) as unknown as AnyModel;
      const facts = roleTagsForArtifactMod(mod);
      addPick(makePick({
        id: `slot:${i}:artifactStat:${si}:${mod.id}`,
        kind: 'artifact-mod', name: mod.name, source: `Artifact stat slot ${si + 1}`, slotIndex: i, model, facts,
      }), facts);
    });
    (art.trickSlots ?? []).forEach((modId, ti) => {
      if (!modId) return;
      const mod = index.artModById.get(modId);
      if (!mod) return;
      const model = analyzeArtifactMod(mod) as unknown as AnyModel;
      const facts = roleTagsForArtifactMod(mod);
      addPick(makePick({
        id: `slot:${i}:artifactTrick:${ti}:${mod.id}`,
        kind: 'artifact-mod', name: mod.name, source: `Artifact trick slot ${ti + 1}`, slotIndex: i, model, facts,
      }), facts);
    });
    if (art.spellSlotId) {
      const spell = index.spellById.get(art.spellSlotId);
      if (spell) {
        const model = analyzeSpell(spell) as unknown as AnyModel;
        const facts = roleTagsForSpell(spell);
        if (art.typeId) {
          addPick(makePick({
            id: `slot:${i}:artifactSpell:${spell.id}`,
            kind: 'artifact-spell', name: spell.name, source: 'Artifact Spell Slot', slotIndex: i, model, facts,
          }), facts);
          slotSpells[i]!.push({ klass: spell.klass, name: spell.name });
          teamSpells.push({ klass: spell.klass, name: spell.name });
        } else {
          const inertReason = 'Artifact Spell Slot has no Artifact type trigger selected.';
          const inertPick = makePick({
            id: `slot:${i}:artifactSpell:${spell.id}`,
            kind: 'artifact-spell', name: spell.name, source: 'Artifact Spell Slot', slotIndex: i, model, facts,
            inert: true, inertReason,
          });
          addPick(inertPick, facts);
        }
      }
    }

    // Nether spell targets are inert (rolled randomly; not castable/simulated).
    if (slot.nether?.enabled) {
      (slot.nether.spellIds ?? []).forEach((sid, idx) => {
        if (!sid) return;
        const spell = index.spellById.get(sid);
        if (!spell) return;
        const emptyFacts: EffectRoleFacts = {
          roles: {} as Record<RoleId, RoleEvidenceSource[]>, roleList: [], evidence: [], dependencies: [], archetypes: [],
          utility: false, utilityReasons: [], scaling: [], coverage: zeroCoverage(), tags: [],
        };
        const inertReason = 'Nether spell targets are rolled randomly and not simulated as castable.';
        const pick = makePick({
          id: `slot:${i}:netherSpell:${idx}:${spell.id}`,
          kind: 'nether-spell', name: spell.name, source: `Nether spell target ${idx + 1}`, slotIndex: i,
          model: analyzeSpell(spell) as unknown as AnyModel, facts: emptyFacts, inert: true, inertReason,
        });
        pick.coverageTier = 'unmodeled';
        pick.coverage = zeroCoverage();
        pick.roles = [];
        pick.roleEvidence = undefined;
        addPick(pick, emptyFacts);
      });
    }

    // Spell gems.
    const seenSpellIds = new Set<string>();
    (slot.gems ?? []).forEach((gem, gi) => {
      if (gem.spellId) {
        const spell = index.spellById.get(gem.spellId);
        if (spell) {
          const model = analyzeSpell(spell) as unknown as AnyModel;
          const facts = roleTagsForSpell(spell);
          const isDuplicate = seenSpellIds.has(spell.id);
          seenSpellIds.add(spell.id);
          const pick = makePick({
            id: `slot:${i}:gem:${gi}:spell:${spell.id}`,
            kind: 'spell', name: spell.name, source: `Gem ${gi + 1} spell`, slotIndex: i, model, facts,
          });
          addPick(pick, facts);
          slotSpells[i]!.push({ klass: spell.klass, name: spell.name });
          teamSpells.push({ klass: spell.klass, name: spell.name });
          void isDuplicate;
        }
      }
      (gem.propertyIds ?? []).forEach((pid, pi) => {
        if (!pid) return;
        const prop = index.gemPropById.get(pid);
        if (!prop) return;
        const model = analyzeGemProp(prop) as unknown as AnyModel;
        const facts = roleTagsForGemProp(prop);
        addPick(makePick({
          id: `slot:${i}:gem:${gi}:prop:${pi}:${prop.id}`,
          kind: 'gem-prop', name: prop.name, source: `Gem ${gi + 1} property ${pi + 1}`, slotIndex: i, model, facts,
        }), facts);
      });
    });
  }

  // ---- Team picks: perks, anointments, relics, cards -----------------------
  const activeRanks = activePerkPoints(build, data).ranks;
  const positionalConflicts = new Map(positionalPerkConflicts(build, data).map((c) => [c.perkId, c]));
  for (const perk of specPerks(build, data)) {
    const rank = activeRanks[perk.id] ?? 0;
    if (rank <= 0) continue;
    const model = analyzePerk(perk, rank) as unknown as AnyModel;
    const facts = roleTagsForPerk(perk, rank);
    const conflict = positionalConflicts.get(perk.id);
    const inertReason = conflict
      ? `${perk.name} targets Slot ${conflict.targetPartySlot}, but Animatus is in Slot ${conflict.animatusSlotIndex + 1}; this positional perk is disabled.`
      : undefined;
    const pick = makePick({
      id: `team:perk:${perk.id}`, kind: 'perk', name: perk.name, source: `Perk: ${perk.name} (rank ${rank})`, model, facts,
      ...(inertReason ? { inert: true, inertReason } : {}),
    });
    teamPicks.push(pick);
    teamFacts.push(facts);
  }
  const seenAnointments = new Set<string>();
  for (const pid of build.anointments ?? []) {
    if (seenAnointments.has(pid)) continue;
    const perk = index.perkById.get(pid);
    if (!perk) continue;
    seenAnointments.add(pid);
    const model = analyzePerk(perk, 1) as unknown as AnyModel;
    const facts = roleTagsForPerk(perk, 1);
    const conflict = positionalConflicts.get(perk.id);
    const inertReason = conflict
      ? `${perk.name} targets Slot ${conflict.targetPartySlot}, but Animatus is in Slot ${conflict.animatusSlotIndex + 1}; this positional Anointment is disabled.`
      : undefined;
    const pick = makePick({
      id: `team:anointment:${perk.id}`, kind: 'anointment', name: perk.name, source: `${perk.name} (Anointment)`, model, facts,
      ...(inertReason ? { inert: true, inertReason } : {}),
    });
    teamPicks.push(pick);
    teamFacts.push(facts);
  }
  for (const plan of build.relics ?? []) {
    if (!plan.relicId) continue;
    const relic = index.relicById.get(plan.relicId);
    if (!relic) continue;
    const rank = Math.max(1, Math.min(100, Math.round(plan.rank || 1)));
    const model = analyzeRelic(relic, rank) as unknown as AnyModel;
    const facts = roleTagsForRelic(relic, rank);
    const bearer = plan.bearer != null && plan.bearer >= 0 && plan.bearer < build.party.length ? plan.bearer : null;
    const source = `Relic: ${relic.name} (rank ${rank}${bearer != null ? `, Slot ${bearer + 1}` : ''})`;
    const pick = makePick({
      id: `team:relic:${plan.id}:${relic.id}`, kind: 'relic', name: relic.name, source, ...(bearer != null ? { bearer } : {}),
      ...(bearer != null ? { slotIndex: bearer } : {}), model, facts,
    });
    if (bearer != null && build.party[bearer]?.creatureId) {
      slotPicks[bearer]!.push(pick);
      slotFacts[bearer]!.push(facts);
    } else {
      teamPicks.push(pick);
      teamFacts.push(facts);
    }
  }
  for (const [cardId, tierRaw] of Object.entries(build.cardTargets ?? {})) {
    const tier = Math.max(0, Math.min(3, Math.round(Number(tierRaw) || 0)));
    if (!tier) continue;
    const card = index.cardById.get(cardId);
    if (!card) continue;
    for (const t of card.tiers.filter((x) => x.tier <= tier)) {
      const model = analyzeGenericText(`${card.family} Tier ${t.tier}`, t.text) as unknown as AnyModel;
      const facts = roleTagsForCardTier(card, t.tier);
      const pick = makePick({
        id: `team:card:${card.id}:t${t.tier}`, kind: 'card', name: `${card.family} T${t.tier}`,
        source: `Cards: ${card.family} T${t.tier}`, model, facts,
      });
      teamPicks.push(pick);
      teamFacts.push(facts);
    }
  }

  // ---- Assemble slots -----------------------------------------------------
  const emptySlots: SlotProfile[] = [];
  const slots: SlotProfile[] = [];
  const filledSlotIndexes: number[] = [];
  const emptySlotIndexes: number[] = [];

  for (const { slot, i } of slotList) {
    if (!slot.creatureId) {
      emptySlotIndexes.push(i);
      const empty = emptySlotProfile(i);
      emptySlots.push(empty);
      slots.push(empty);
      continue;
    }
    filledSlotIndexes.push(i);
    const primary = index.creatureById.get(slot.creatureId) ?? null;
    const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
    const baseStats = effectiveBaseStats(slot, index);
    const effectiveClass = effectiveCreatureClass(slot, index);
    const picks = slotPicks[i]!;
    const roleEvidence: RoleEvidenceMap = {};
    const roles = rolesForPicks(picks, roleEvidence);
    const deps = dependenciesForPicks(picks, i);
    const classified = classifyPicks(picks);
    const coverage = coverageForPicks(picks);
    const archetypesSet = new Set<ArchetypeId>();
    for (const p of picks) {
      if (p.inert || p.coverageTier === 'unmodeled') continue;
      for (const a of p.archetypes ?? []) archetypesSet.add(a);
    }
    if (baseStats) {
      // Role hints also feed archetype hints for roles (e.g. healing spell in gems).
      for (const r of roles) {
        if (r === 'heal' || r === 'leech' || r === 'mending') archetypesSet.add('healing');
        else if (r === 'barrier') archetypesSet.add('barrier');
        else if (r === 'minions') archetypesSet.add('minions');
        else if (r === 'control' || r === 'hard-control') archetypesSet.add('control');
        else if (r === 'crit') archetypesSet.add('crit');
        else if (r === 'dodge') archetypesSet.add('dodge');
        else if (r === 'reflect') archetypesSet.add('reflect');
        else if (r === 'stat-steal') archetypesSet.add('stat-steal');
        else if (r === 'extra-attack' || r === 'extra-cast' || r === 'extra-turn') archetypesSet.add('extra-actions');
        else if (r === 'timeline') archetypesSet.add('timeline');
        else if (r === 'resurrect') archetypesSet.add('resurrect');
        else if (r === 'buff' || r === 'support' || r === 'cleanse' || r === 'copy-buff') archetypesSet.add('support');
      }
    }
    const archetypes = ARCHETYPE_IDS.filter((a) => archetypesSet.has(a));

    // Gems view.
    const seenSpells = new Set<string>();
    const gems: SlotGemProfile[] = (slot.gems ?? []).map((gem, gi) => {
      const spell = gem.spellId ? index.spellById.get(gem.spellId) ?? null : null;
      const props = (gem.propertyIds ?? []).filter((pid): pid is string => !!pid);
      const propNames = props.map((pid) => index.gemPropById.get(pid)?.name ?? pid);
      const swapped = gemSwappedClass(gem, index.gemPropById);
      const gemClass = swapped ?? spell?.klass ?? null;
      const perm = gemClassPermission(build, i, spell, data, index, gem);
      const offClass = !!(perm.creatureClass && perm.gemClass && !perm.allowed);
      const duplicate = !!spell && seenSpells.has(spell.id);
      if (spell) seenSpells.add(spell.id);
      const gemPicks = picks.filter((p) => p.id.startsWith(`slot:${i}:gem:${gi}:`));
      const gemRoles = new Set<RoleId>();
      for (const p of gemPicks) for (const r of p.roles) gemRoles.add(r);
      const cov = coverageForPicks(gemPicks);
      const tier = gemPicks.length > 0 ? coverageTierOf(cov) : null;
      return {
        gemIndex: gi,
        spellId: gem.spellId,
        spellName: spell?.name ?? null,
        spellClass: spell?.klass ?? null,
        swappedClass: swapped,
        effectiveClass: gemClass,
        tier: gem.tier,
        propIds: props,
        propNames,
        coverageTier: tier,
        roles: ROLE_IDS.filter((r) => gemRoles.has(r)),
        offClass,
        duplicate,
      };
    });

    const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) ?? null : null;
    const artTrait = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
    const artSpell = slot.artifact.spellSlotId ? index.spellById.get(slot.artifact.spellSlotId) ?? null : null;
    const artifactContent = !!slot.artifact.typeId || slot.artifact.tier > 1 || slot.artifact.extraUpgrade
      || slot.artifact.spellSlotId != null || (slot.artifact.statSlots ?? []).some(Boolean)
      || (slot.artifact.trickSlots ?? []).some(Boolean) || slot.artifactTraitId != null;
    const netherTraits = slot.nether?.enabled ? (slot.nether.traitIds ?? []).filter((x): x is string => !!x) : [];
    const netherSpells = slot.nether?.enabled ? (slot.nether.spellIds ?? []).filter((x): x is string => !!x) : [];
    const traitIds = [primaryTraitId(slot, index), fusedTraitId(slot, index), slot.artifactTraitId, ...netherTraits]
      .filter((x): x is string => !!x);

    const slotProfile: SlotProfile = {
      slotIndex: i,
      hasCreature: true,
      creatureId: slot.creatureId,
      creatureName: primary?.name ?? slot.creatureId,
      primaryClass: primary?.klass ?? null,
      fusionId: slot.fusionId,
      fusionName: fusion?.name ?? null,
      fusionClass: fusion?.klass ?? null,
      effectiveClass,
      race: primary?.race ?? null,
      family: primary?.family ?? null,
      baseStats,
      primaryDamageStat: baseStats
        ? baseStats.attack > baseStats.intelligence ? 'attack' : baseStats.intelligence > baseStats.attack ? 'intelligence' : null
        : null,
      roles,
      roleEvidence,
      dependencies: deps,
      archetypes,
      coverage,
      picks,
      unmodeledPicks: classified.unmodeled,
      inertPicks: classified.inert,
      approxPicks: classified.approx,
      spellClasses: collectSpellClasses(slotSpells[i]!),
      gems,
      artifact: {
        typeId: slot.artifact.typeId,
        typeName: artType?.name ?? (slot.artifact.typeId || null),
        tier: slot.artifact.tier,
        extraUpgrade: !!slot.artifact.extraUpgrade,
        traitId: slot.artifactTraitId,
        traitName: artTrait?.name ?? null,
        spellId: slot.artifact.spellSlotId,
        spellName: artSpell?.name ?? null,
      },
      nether: {
        enabled: !!slot.nether?.enabled,
        traitIds: netherTraits,
        spellIds: netherSpells,
        extraGemSlots: slot.nether?.extraGemSlots ?? 0,
        rarity: slot.nether?.rarity ?? 0,
      },
      traitIds,
      artifactPlanned: artifactContent,
    };
    slots.push(slotProfile);
  }
  // Append empty slots up to party size so partial builds still report missing slots.
  for (let i = slots.length; i < partySize; i += 1) {
    emptySlotIndexes.push(i);
    slots.push(emptySlotProfile(i));
  }

  // ---- Team aggregates ----------------------------------------------------
  const allPicks: PickFact[] = [...teamPicks, ...slots.flatMap((s) => s.picks)];
  const teamRoleEvidence: RoleEvidenceMap = {};
  for (const p of allPicks) {
    if (p.inert || p.coverageTier === 'unmodeled') continue;
    for (const r of p.roles) cloneEvidence(teamRoleEvidence, r, p.roleEvidence?.[r] ?? ['data-tag']);
  }
  const teamRoles = ROLE_IDS.filter((r) => teamRoleEvidence[r] != null);

  const roleSlotIndexes: Partial<Record<RoleId, number[]>> = {};
  const roleSlotCounts = {} as Record<RoleId, number>;
  for (const role of ROLE_IDS) roleSlotCounts[role] = 0;
  for (const s of slots) {
    if (!s.hasCreature) continue;
    for (const r of s.roles) {
      const list = roleSlotIndexes[r] ?? (roleSlotIndexes[r] = []);
      if (!list.includes(s.slotIndex)) list.push(s.slotIndex);
    }
  }
  for (const role of ROLE_IDS) roleSlotCounts[role] = roleSlotIndexes[role]?.length ?? 0;

  const roleGroups = {} as Record<RoleGroupId, RoleGroupCoverage>;
  for (const group of ROLE_GROUPS) {
    const roles = group.roles.filter((r) => teamRoles.includes(r));
    const slotSet = new Set<number>();
    for (const r of roles) for (const idx of roleSlotIndexes[r] ?? []) slotSet.add(idx);
    roleGroups[group.id] = {
      id: group.id,
      label: group.label,
      present: roles.length > 0,
      slots: [...slotSet].sort((a, b) => a - b),
      roles: [...roles],
    };
  }

  const classifiedAll = classifyPicks(allPicks);
  const coverage = coverageForPicks(allPicks);

  const dependencies: TeamDependencyFact[] = [];
  for (const p of allPicks) {
    for (const dep of p.dependencies ?? []) {
      dependencies.push({
        ...dep,
        ...(p.slotIndex != null ? { slotIndex: p.slotIndex } : {}),
        source: p.source,
        name: p.name,
        pickId: p.id,
      });
    }
  }

  // Archetype counts by slot (and team picks add to the hint pool with no slot).
  const archetypeCounts = {} as Record<ArchetypeId, number>;
  const archetypeSlots: Partial<Record<ArchetypeId, number[]>> = {};
  for (const a of ARCHETYPE_IDS) { archetypeCounts[a] = 0; archetypeSlots[a] = []; }
  for (const s of slots) {
    if (!s.hasCreature) continue;
    for (const a of s.archetypes) {
      archetypeCounts[a] = (archetypeCounts[a] ?? 0) + 1;
      archetypeSlots[a]!.push(s.slotIndex);
    }
  }
  for (const facts of teamFacts) {
    for (const a of facts.archetypes) archetypeCounts[a] = (archetypeCounts[a] ?? 0) + 0;
  }
  const archetypeHints = ARCHETYPE_IDS
    .filter((a) => (archetypeCounts[a] ?? 0) > 0)
    .sort((a, b) => (archetypeCounts[b] ?? 0) - (archetypeCounts[a] ?? 0) || ARCHETYPE_IDS.indexOf(a) - ARCHETYPE_IDS.indexOf(b));

  // Primary scaling counts.
  const primaryScaling = { attack: 0, intelligence: 0, none: 0 };
  const statSum = { count: 0, health: 0, attack: 0, intelligence: 0, defense: 0, speed: 0, total: 0, offenseMax: 0 };
  for (const s of slots) {
    if (!s.hasCreature) continue;
    if (s.baseStats) {
      const bs = s.baseStats;
      statSum.count += 1;
      statSum.health += bs.health;
      statSum.attack += bs.attack;
      statSum.intelligence += bs.intelligence;
      statSum.defense += bs.defense;
      statSum.speed += bs.speed;
      statSum.total += bs.total;
      statSum.offenseMax += Math.max(bs.attack, bs.intelligence);
    }
    if (s.primaryDamageStat === 'attack') primaryScaling.attack += 1;
    else if (s.primaryDamageStat === 'intelligence') primaryScaling.intelligence += 1;
    else primaryScaling.none += 1;
  }
  const avgDefense = statSum.count > 0 ? Math.round((statSum.defense / statSum.count) * 10) / 10 : 0;
  const avgOffense = statSum.count > 0 ? Math.round((statSum.offenseMax / statSum.count) * 10) / 10 : 0;
  const lowDefense = statSum.count >= 3 && statSum.defense / statSum.count < 0.55 * (statSum.offenseMax / statSum.count);

  // Spec + perks.
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const specPerkList = specPerks(build, data).filter((p) => !p.ascension);
  const unmaxedPerkIds = spec
    ? specPerkList.filter((p) => {
      const raw = build.perkRanks[p.id];
      const n = typeof raw === 'number' && Number.isFinite(raw) ? Math.max(0, Math.min(p.ranks, Math.round(raw))) : 0;
      return n < p.ranks;
    }).map((p) => p.id)
    : [];
  const perkPoints = activePerkPoints(build, data).spent;

  // Anointments.
  const cap = anointmentCap(build, data);
  const anointIds = build.anointments ?? [];
  const anointSeen = new Set<string>();
  const anointIneligible: string[] = [];
  const anointDuplicates: string[] = [];
  const anointUnknown: string[] = [];
  for (const pid of anointIds) {
    if (anointSeen.has(pid)) {
      if (!anointDuplicates.includes(pid)) anointDuplicates.push(pid);
      continue;
    }
    anointSeen.add(pid);
    const perk = index.perkById.get(pid);
    if (!perk) { anointUnknown.push(pid); continue; }
    if (!perk.anointmentEligible) anointIneligible.push(pid);
  }
  let validCount = 0;
  const kept = new Set<string>();
  for (const pid of anointIds) {
    if (kept.has(pid)) continue;
    const perk = index.perkById.get(pid);
    if (!perk || !perk.anointmentEligible) continue;
    kept.add(pid);
    if (validCount < cap) validCount += 1;
  }

  // Relics / cards / guilds summaries.
  const relics = (build.relics ?? [])
    .filter((r) => !!r.relicId && index.relicById.has(r.relicId))
    .map((r) => {
      const relic = index.relicById.get(r.relicId!)!;
      return { planId: r.id, relicId: r.relicId!, name: relic.name, rank: r.rank, bearer: r.bearer };
    });
  const cards = Object.entries(build.cardTargets ?? {})
    .filter(([, tier]) => (Number(tier) || 0) > 0)
    .map(([cardId, tier]) => {
      const card = index.cardById.get(cardId);
      if (!card) return null;
      return { id: card.id, family: card.family, tier: Math.min(card.tiers.length, Math.round(Number(tier))), maxTier: card.tiers.length };
    })
    .filter((x): x is { id: string; family: string; tier: number; maxTier: number } => !!x)
    .sort((a, b) => a.id.localeCompare(b.id));
  const guilds = Object.entries(build.guildTargets ?? {})
    .filter(([, rank]) => (Number(rank) || 0) > 0)
    .map(([gid, rank]) => ({
      id: gid,
      name: data.reference.guilds.find((g) => g.id === gid)?.name ?? gid,
      rank: Math.round(Number(rank)),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const issues = validateBuild(build, data, index);

  const filledSlots = filledSlotIndexes.length;
  const profile: TeamProfile = {
    fingerprint,
    buildId: build.id,
    dataVersion: build.dataVersion,
    empty: filledSlots === 0,
    partial: filledSlots > 0 && filledSlots < partySize,
    partySize,
    filledSlots,
    filledSlotIndexes,
    emptySlotIndexes,
    slots,
    teamRoles,
    roleEvidence: teamRoleEvidence,
    roleSlotCounts,
    roleSlotIndexes,
    roleGroups,
    coverage,
    picks: allPicks,
    unmodeledPicks: classifiedAll.unmodeled,
    inertPicks: classifiedAll.inert,
    approxPicks: classifiedAll.approx,
    dependencies,
    archetypes: { counts: archetypeCounts, slots: archetypeSlots, hints: archetypeHints },
    spellClasses: collectSpellClasses(teamSpells),
    primaryScaling,
    spec: {
      id: spec?.id ?? build.specializationId,
      name: spec?.name ?? null,
      valid: !!spec,
      perkPoints,
      unmaxedPerkIds,
      perksMaxed: !!spec && unmaxedPerkIds.length === 0,
    },
    anointments: {
      ids: [...anointIds],
      cap,
      ineligible: anointIneligible,
      duplicates: anointDuplicates,
      unknown: anointUnknown,
      overCap: anointIds.length > cap,
      validCount,
    },
    relics,
    cards,
    guilds,
    stats: {
      count: statSum.count,
      health: statSum.health,
      attack: statSum.attack,
      intelligence: statSum.intelligence,
      defense: statSum.defense,
      speed: statSum.speed,
      total: statSum.total,
      avgDefense,
      avgOffense,
      lowDefense,
    },
    hasCritEnabler: teamRoles.includes('crit'),
    hasCritPayoff: teamRoles.includes('crit-payoff'),
    issues,
  };
  void emptySlots;
  return profile;
}

/** True when a pick has any unmodeled clause; exported for panel/rules convenience. */
export function pickIsUnmodeled(pick: PickFact): boolean {
  return pick.coverage.unmodeled > 0 || pick.coverageTier === 'unmodeled';
}

export { propSlotsForTier };
