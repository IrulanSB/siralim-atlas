import type {
  AppData, Build, DataIndexes, Guild, PartySlot, Perk, SourceClaim, SourceRegistryEntry, ValidationIssue,
} from '../../lib/types';
import {
  activePerkPoints,
  anointmentCap,
  artifactCost,
  artifactTierRules,
  effectiveBaseStats,
  effectiveCreatureClass,
  fusedTraitId,
  gemSlotCount,
  isRoyalPerkActive,
  primaryTraitId,
  relicCostTotal,
  specPerks,
  summarizeIssues,
  traitRefsForSlot,
} from '../../lib/build';
import { EVIDENCE_KINDS, formatDateTime, titleCase } from '../../lib/format';
import { selectedPerksInOrder } from '../../lib/perkOrder';
import { personalityEffectText, personalityRuleOf } from '../../lib/personality';
import { neutralizeWording, safeSourceUrl, sourceLabel } from '../../lib/sourceLabels';
import {
  defaultPlaybookConfig,
  normalizePlaybookConfig,
  type PlaybookAssumptionDepth,
  type PlaybookConfig,
  type PlaybookPreset,
  type PlaybookProgress,
  type PlaybookSectionId,
  type PlaybookSourcesMode,
} from '../../lib/playbookStore';
import { buildAcquisitionGuide, type BuildGuide } from '../../lib/guide';
import { cardNoteKey, getItemNote, guildNoteKey, relicNoteKey, slotNoteKey } from '../../lib/itemNotes';
import { MACRO_MAX_LINES, renderMacroLine } from '../../lib/macros';
import { MACRO_LABELS } from '../../data/macroReference';
import type { SimOptions, SimResult } from '../../lib/sim/types';
import { describeScenario, resolveSimScenario } from '../../lib/sim/scenarios';
import { resolveInstabilityMetadata } from '../../lib/sim/instability';
import { describeDifficultySetting } from '../../lib/sim/difficulty';
import { normalizeObjectiveMode, objectiveLabel } from '../../lib/sim/objectives';
import { ASSUMPTION_CONFIDENCE_LABELS, buildPlaybookAssumptions } from '../playbook/playbookAssumptions';
import {
  buildGuideKeyIndex,
  formatSharedAttribution,
  keyPilotNotes,
  resolveSharedOrigin,
  semanticShopKey,
  sharedPilotNotes,
  splitBuildNotes,
} from '../playbook/playbookModel';

/** Wiki reference for Guild structure (no per-record source claims exist in the data). */
export const GUILD_WIKI_URL = 'https://siralimultimate.wiki.gg/wiki/Guilds';
export const GUILD_WIKI_LABEL = 'Siralim Ultimate Wiki — Guilds';

const SNAPSHOT_UNKNOWN = 'No source recorded for this item in the 2.0 snapshot.';

// ---------------------------------------------------------------------------
// Source grouping (shared by the Markdown export and the plan sheet page)
// ---------------------------------------------------------------------------

export interface SourceItem {
  key: string;
  title: string;
  claims: SourceClaim[];
}

export interface PartySourceGroup {
  slotIndex: number;
  slotLabel: string;
  heading: string;
  items: SourceItem[];
}

export interface BuildSourceGroups {
  party: PartySourceGroup[];
  team: SourceItem[];
}

export function roman(n: number): string {
  const value = Math.round(Number.isFinite(n) ? n : 0);
  if (value <= 0) return '0';
  const map: [number, string][] = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  let remaining = value;
  let out = '';
  for (const [v, sym] of map) {
    while (remaining >= v) { out += sym; remaining -= v; }
  }
  return out;
}

/** True when a party slot has no creature, gear, blueprint, gems, or notes worth printing. */
export function slotIsEmpty(slot: PartySlot): boolean {
  const art = slot.artifact;
  const hasArtifact = !!art.typeId || art.tier !== 1 || art.extraUpgrade || art.spellSlotId != null
    || art.statSlots.some(Boolean) || art.trickSlots.some(Boolean) || slot.artifactTraitId != null;
  const nether = slot.nether;
  const hasNether = nether.enabled || nether.rarity !== 0 || nether.traitIds.some(Boolean) || nether.spellIds.some(Boolean)
    || nether.extraGemSlots !== 0 || !!nether.note.trim();
  const hasGems = slot.gems.some((g) => g.spellId != null || g.tier !== 1 || g.propertyIds.some(Boolean));
  return !slot.creatureId && !slot.fusionId && !hasArtifact && !hasNether && !hasGems && !slot.notes.trim();
}

export function dedupeClaims(claims: SourceClaim[] | null | undefined): SourceClaim[] {
  const seen = new Set<string>();
  const out: SourceClaim[] = [];
  for (const c of claims ?? []) {
    const key = JSON.stringify([
      c.kind, c.label, c.detail ?? '', c.evidence ?? '', c.confidence,
      c.evidenceUrl ?? '', c.location ?? '', c.cost ?? '', c.prerequisites ?? '',
    ]);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

/** Wiki attribution claim for Guild targets (the data has no `acquisition` array for Guilds). */
export function guildWikiClaim(guild: Guild, data: AppData): SourceClaim {
  return {
    kind: 'guild',
    label: GUILD_WIKI_LABEL,
    detail: `${guild.name}: ${guild.bonuses.join(', ')}. Currency: ${guild.currency}. ${data.reference.guildNotes}`,
    evidence: 'wiki',
    confidence: 'community',
    evidenceUrl: GUILD_WIKI_URL,
    location: `Receptionist: ${guild.receptionist}`,
    prerequisites: guild.unlock,
  };
}

function gemLocation(gems: number[]): string {
  return gems.length > 1 ? `Gems ${gems.join(' & ')}` : `Gem ${gems[0]}`;
}

function collectSlotSourceItems(slot: PartySlot, index: DataIndexes): SourceItem[] {
  const items: SourceItem[] = [];
  const push = (key: string, title: string, claims: SourceClaim[]) => {
    items.push({ key, title, claims: dedupeClaims(claims) });
  };

  if (slot.creatureId) {
    const creature = index.creatureById.get(slot.creatureId);
    if (creature) push(`creature:${creature.id}`, `Creature — ${creature.name}`, creature.acquisition);
    else push(`creature-missing:${slot.creatureId}`, 'Creature — unknown entry', []);
  }

  if (slot.fusionId) {
    const partner = index.creatureById.get(slot.fusionId);
    if (partner) push(`fusion:${partner.id}`, `Fusion partner — ${partner.name}`, partner.acquisition);
    else push(`fusion-missing:${slot.fusionId}`, 'Fusion partner — unknown entry', []);
  }

  const traitRefs = [...traitRefsForSlot(slot, index)];
  if (!slot.nether.enabled) {
    for (const tid of slot.nether.traitIds) {
      if (tid && !traitRefs.some((r) => r.traitId === tid && r.source === 'Nether Stone')) {
        traitRefs.push({ traitId: tid, source: 'Nether Stone' });
      }
    }
  }
  const seenTraits = new Set<string>();
  for (const ref of traitRefs) {
    const dedupeKey = `${ref.source}:${ref.traitId}`;
    if (seenTraits.has(dedupeKey)) continue;
    seenTraits.add(dedupeKey);
    const trait = index.traitById.get(ref.traitId);
    if (trait) push(`trait:${ref.source}:${trait.id}`, `Trait (${ref.source}) — ${trait.name}`, trait.acquisition);
    else push(`trait-missing:${ref.source}:${ref.traitId}`, `Trait (${ref.source}) — unknown entry`, []);
  }

  const seenMods = new Set<string>();
  for (const modId of [...slot.artifact.statSlots, ...slot.artifact.trickSlots]) {
    if (!modId || seenMods.has(modId)) continue;
    seenMods.add(modId);
    const mod = index.artModById.get(modId);
    if (mod) {
      const label = mod.materialName && mod.materialName !== mod.name
        ? `${mod.materialName} (${mod.name})`
        : (mod.materialName || mod.name);
      push(`artmod:${mod.id}`, `Artifact material — ${label}`, mod.acquisition);
    } else {
      push(`artmod-missing:${modId}`, 'Artifact material — unknown entry', []);
    }
  }

  if (slot.artifact.spellSlotId) {
    const spell = index.spellById.get(slot.artifact.spellSlotId);
    if (spell) push(`artifact-spell:${spell.id}`, `Artifact Spell Slot — ${spell.name}`, spell.acquisition);
    else push(`artifact-spell-missing:${slot.artifact.spellSlotId}`, 'Artifact Spell Slot — unknown entry', []);
  }

  const seenNetherSpells = new Set<string>();
  for (const spellId of slot.nether.spellIds) {
    if (!spellId || seenNetherSpells.has(spellId)) continue;
    seenNetherSpells.add(spellId);
    const spell = index.spellById.get(spellId);
    if (spell) push(`nether-spell:${spell.id}`, `Nether Stone spell — ${spell.name}`, spell.acquisition);
    else push(`nether-spell-missing:${spellId}`, 'Nether Stone spell — unknown entry', []);
  }

  const spellGems = new Map<string, number[]>();
  const propGems = new Map<string, number[]>();
  slot.gems.forEach((gem, gi) => {
    const gemNo = gi + 1;
    if (gem.spellId) {
      const list = spellGems.get(gem.spellId) ?? [];
      list.push(gemNo);
      spellGems.set(gem.spellId, list);
    }
    for (const propId of gem.propertyIds) {
      if (!propId) continue;
      const list = propGems.get(propId) ?? [];
      if (!list.includes(gemNo)) list.push(gemNo);
      propGems.set(propId, list);
    }
  });
  for (const [spellId, gems] of spellGems) {
    const spell = index.spellById.get(spellId);
    const where = gemLocation(gems);
    if (spell) push(`gem-spell:${spell.id}`, `Spell Gem spell — ${spell.name} (${where})`, spell.acquisition);
    else push(`gem-spell-missing:${spellId}`, `Spell Gem spell — unknown entry (${where})`, []);
  }
  for (const [propId, gems] of propGems) {
    const prop = index.gemPropById.get(propId);
    const where = gemLocation(gems);
    if (prop) {
      const material = prop.materialName ? ` (${prop.materialName})` : '';
      push(`gem-prop:${prop.id}`, `Spell Gem property — ${prop.name}${material} (${where})`, prop.acquisition);
    } else {
      push(`gem-prop-missing:${propId}`, `Spell Gem property — unknown entry (${where})`, []);
    }
  }

  return items;
}

function collectTeamSourceItems(build: Build, data: AppData, index: DataIndexes): SourceItem[] {
  const items: SourceItem[] = [];
  const push = (key: string, title: string, claims: SourceClaim[]) => {
    items.push({ key, title, claims: dedupeClaims(claims) });
  };

  if (build.specializationId) {
    const spec = index.specById.get(build.specializationId);
    if (spec) push(`spec:${spec.id}`, `Specialization — ${spec.name}`, spec.unlock ?? []);
    else push(`spec-missing:${build.specializationId}`, 'Specialization — unknown entry', []);
  }

  const { ranks } = activePerkPoints(build, data);
  for (const p of specPerks(build, data)) {
    const r = ranks[p.id] ?? 0;
    if (r <= 0) continue;
    push(`perk:${p.id}`, `Perk — ${p.name} (rank ${r}/${p.ranks})`, p.acquisition);
  }

  const seenAnoint = new Set<string>();
  for (const pid of build.anointments) {
    if (seenAnoint.has(pid)) continue;
    seenAnoint.add(pid);
    const p: Perk | undefined = index.perkById.get(pid);
    if (p) push(`anointment:${p.id}`, `Anointment — ${p.name} (${p.specName})`, p.acquisition);
    else push(`anointment-missing:${pid}`, 'Anointment — unknown entry', []);
  }

  for (const rp of build.relics) {
    if (!rp.relicId) continue;
    const relic = index.relicById.get(rp.relicId);
    if (relic) push(`relic:${relic.id}`, `Relic — ${relic.name}`, relic.acquisition);
    else push(`relic-missing:${rp.relicId}`, 'Relic — unknown entry', []);
  }

  for (const [cid, tier] of Object.entries(build.cardTargets)) {
    if (!tier) continue;
    const set = index.cardById.get(cid);
    if (set) push(`cardset:${set.id}`, `Card set — ${set.family} (target Tier ${roman(tier)})`, set.acquisition);
    else push(`cardset-missing:${cid}`, `Card set — unknown entry (target Tier ${roman(tier)})`, []);
  }

  for (const [gid, rank] of Object.entries(build.guildTargets)) {
    if (!rank) continue;
    const guild = data.reference.guilds.find((g) => g.id === gid);
    if (guild) push(`guild:${guild.id}`, `Guild — ${guild.name} (target rank ${rank})`, [guildWikiClaim(guild, data)]);
    else push(`guild-missing:${gid}`, `Guild — unknown entry (target rank ${rank})`, []);
  }

  return items;
}

/** Build the per-item source grouping used by both the plan sheet and the Markdown export. */
export function collectSourceItems(build: Build, data: AppData, index: DataIndexes): BuildSourceGroups {
  const party: PartySourceGroup[] = [];
  build.party.forEach((slot, i) => {
    if (slotIsEmpty(slot)) return;
    const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
    const name = creature?.name ?? (slot.creatureId ? 'Unknown creature' : 'No creature chosen');
    party.push({
      slotIndex: i,
      slotLabel: `Slot ${i + 1}`,
      heading: `Slot ${i + 1} — ${name}`,
      items: collectSlotSourceItems(slot, index),
    });
  });
  return { party, team: collectTeamSourceItems(build, data, index) };
}

// ---------------------------------------------------------------------------
// Markdown formatting helpers
// ---------------------------------------------------------------------------

function oneLine(value: unknown): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function esc(value: unknown): string {
  return oneLine(value).replace(/([\\`*\[\]|<>])/g, '\\$1');
}

/** Markdown escape that preserves line breaks and paragraph spacing for commentary blocks. */
function escBlock(value: unknown): string {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .trim()
    .split('\n')
    .map((line) => line.replace(/([\\`*\[\]|<>])/g, '\\$1'))
    .join('\n');
}

function mdCell(value: unknown): string {
  return oneLine(value).replace(/\|/g, '\\|');
}

function num(n: number): string {
  return Number.isFinite(n) ? n.toLocaleString('en-US') : '—';
}

function evidenceRegistry(data: AppData): SourceRegistryEntry[] {
  return data.meta.sourceRegistry ?? data.rules.sourceRegistry ?? data.rules.meta.sources ?? [];
}

function claimSourceLabel(claim: SourceClaim): string {
  const input = claim.evidence && claim.evidence !== 'none' ? claim.evidence : claim.confidence;
  return sourceLabel(input);
}

function claimEvidenceName(claim: SourceClaim, entry: SourceRegistryEntry | undefined): string {
  if (!claim.evidence || claim.evidence === 'none') return '';
  return entry ? neutralizeWording(oneLine(entry.label)) : sourceLabel(claim.evidence);
}

/** Render one source claim as a Markdown bullet. */
export function claimToMarkdown(claim: SourceClaim, data: AppData): string {
  const kind = neutralizeWording(EVIDENCE_KINDS[claim.kind] ?? titleCase(claim.kind || 'unknown'));
  const confidence = claimSourceLabel(claim);
  const parts: string[] = [];
  const detail = neutralizeWording(oneLine(claim.detail));
  if (detail) parts.push(detail);
  if (claim.location) parts.push(`Where: ${neutralizeWording(oneLine(claim.location))}`);
  if (claim.cost) parts.push(`Cost: ${neutralizeWording(oneLine(claim.cost))}`);
  if (claim.prerequisites) parts.push(`Requires: ${neutralizeWording(oneLine(claim.prerequisites))}`);
  const entry = claim.evidence ? evidenceRegistry(data).find((s) => s.id === claim.evidence) : undefined;
  const evidenceName = claimEvidenceName(claim, entry);
  if (evidenceName) parts.push(`Evidence: ${evidenceName}`);
  const link = safeSourceUrl(claim.evidenceUrl) ?? safeSourceUrl(entry?.url);
  if (link) parts.push(`Link: ${link}`);
  const label = esc(neutralizeWording(claim.label) || 'Untitled claim');
  return `- **${label}** (${kind}, ${confidence})${parts.length ? ` — ${parts.join(' · ')}` : ''}`;
}

function sourceIndexLine(claim: SourceClaim, data: AppData, citation: number): string {
  const kind = neutralizeWording(EVIDENCE_KINDS[claim.kind] ?? titleCase(claim.kind || 'unknown'));
  const confidence = claimSourceLabel(claim);
  const entry = claim.evidence ? evidenceRegistry(data).find((s) => s.id === claim.evidence) : undefined;
  const evidenceName = claimEvidenceName(claim, entry);
  const detail = neutralizeWording(oneLine(claim.detail));
  const parts = [
    detail,
    claim.location ? `Where: ${neutralizeWording(oneLine(claim.location))}` : '',
    claim.cost ? `Cost: ${neutralizeWording(oneLine(claim.cost))}` : '',
    claim.prerequisites ? `Requires: ${neutralizeWording(oneLine(claim.prerequisites))}` : '',
    evidenceName ? `Evidence: ${evidenceName}` : '',
  ].filter(Boolean);
  const label = esc(neutralizeWording(claim.label) || 'Untitled claim');
  return `  - [${citation}] **${label}** (${kind}, ${confidence})${parts.length ? ` — ${parts.join(' · ')}` : ''}`;
}

function traitEffectLine(traitId: string | null, index: DataIndexes): string {
  if (!traitId) return 'none';
  const trait = index.traitById.get(traitId);
  if (!trait) return 'unknown trait entry';
  return `${trait.name} — ${oneLine(trait.text)}`;
}

function effectiveStatsMarkdown(slot: PartySlot, index: DataIndexes): string | null {
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const partner = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const eff = effectiveBaseStats(slot, index);
  if (!eff) return null;
  const primary = creature?.baseStats ?? null;
  const partnerStats = partner?.baseStats ?? null;
  const fused = !!(primary && partnerStats);
  const stats: (keyof typeof eff)[] = ['health', 'attack', 'intelligence', 'defense', 'speed', 'total'];
  const labels: Record<string, string> = { health: 'health', attack: 'attack', intelligence: 'intelligence', defense: 'defense', speed: 'speed', total: 'total' };
  if (fused && primary) {
    const parts = stats.map((key) => `${labels[key]} ${num(primary[key])} → ${num(eff[key])}`);
    return `fused base stats: ${parts.join(' · ')}`;
  }
  return `base stats: ${stats.map((key) => `${num(eff[key])} ${labels[key]}`).join(' · ')}`;
}

function compactSlotMarkdownLines(slot: PartySlot, slotIndex: number, data: AppData, index: DataIndexes, build?: Build): string[] {
  const out: string[] = [];
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const partner = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const heading = creature?.name ?? (slot.creatureId ? 'Unknown creature' : 'No creature chosen');
  out.push(`### Slot ${slotIndex + 1} — ${esc(heading)}${partner ? ` + ${esc(partner.name)}` : ''}`);
  if (creature) {
    const klass = effectiveCreatureClass(slot, index) || creature.klass || 'Unknown class';
    const tags = [klass, creature.race ? `${creature.race} race` : null, creature.family ? `${creature.family} family` : null].filter(Boolean);
    out.push(`- **Class / tags:** ${tags.join(' · ')}`);
  } else if (slot.creatureId) {
    out.push(`- **Creature:** unknown entry (id \`${slot.creatureId}\` not in snapshot ${data.meta.snapshot}).`);
  }
  const stats = effectiveStatsMarkdown(slot, index);
  if (stats) out.push(`- **Stats:** ${esc(stats)}`);
  const compactPersonality = personalityRuleOf(data, slot.personality);
  if (compactPersonality) {
    out.push(`- **Personality:** ${esc(compactPersonality.name)} (${esc(personalityEffectText(compactPersonality))})`);
  }
  const traitBits: string[] = [];
  const innateId = primaryTraitId(slot, index);
  const innate = innateId ? index.traitById.get(innateId) : null;
  if (innate) traitBits.push(`innate ${innate.name}`);
  const fusedId = fusedTraitId(slot, index);
  const fused = fusedId ? index.traitById.get(fusedId) : null;
  if (fused) traitBits.push(`fused ${fused.name}`);
  const tierRules = artifactTierRules(data);
  if (slot.artifactTraitId) {
    const t = index.traitById.get(slot.artifactTraitId);
    traitBits.push(`artifact ${t?.name ?? 'unknown trait'}${slot.artifact.tier < tierRules.artifactTraitTier ? ` (needs tier ${tierRules.artifactTraitTier})` : ''}`);
  }
  for (const tid of slot.nether.traitIds) {
    if (!tid) continue;
    traitBits.push(`nether ${index.traitById.get(tid)?.name ?? 'unknown trait'}`);
  }
  if (traitBits.length) out.push(`- **Traits:** ${esc(traitBits.join(' · '))}`);
  const art = slot.artifact;
  const hasArt = !!art.typeId || art.tier !== 1 || art.extraUpgrade || art.spellSlotId != null
    || art.statSlots.some(Boolean) || art.trickSlots.some(Boolean) || slot.artifactTraitId != null;
  if (hasArt) {
    const artType = art.typeId ? index.artifactTypeById.get(art.typeId) ?? null : null;
    const bits: string[] = [`${artType?.name ?? 'Artifact'} T${art.tier}/${tierRules.maxTier}${art.extraUpgrade ? ' + extra' : ''}`];
    art.statSlots.forEach((modId, si) => {
      if (!modId) return;
      const mod = index.artModById.get(modId);
      bits.push(`Stat ${roman(si + 1)}: ${mod?.name ?? 'unknown material'}`);
    });
    art.trickSlots.forEach((modId, si) => {
      if (!modId) return;
      const mod = index.artModById.get(modId);
      bits.push(`Trick ${roman(si + 1)}: ${mod?.name ?? 'unknown material'}`);
    });
    if (art.spellSlotId) {
      const spell = index.spellById.get(art.spellSlotId);
      bits.push(`Spell: ${spell?.name ?? 'unknown spell'}${art.tier < tierRules.artifactSpellTier ? ` (needs tier ${tierRules.artifactSpellTier})` : ''}`);
    }
    out.push(`- **Artifact:** ${esc(bits.join(' · '))}`);
  }
  const nether = slot.nether;
  const netherTraits = nether.traitIds.filter((x): x is string => !!x);
  const netherSpells = nether.spellIds.filter((x): x is string => !!x);
  const hasNether = nether.enabled || netherTraits.length > 0 || netherSpells.length > 0 || nether.extraGemSlots > 0 || !!nether.note.trim();
  if (hasNether) {
    const bits: string[] = [nether.enabled ? 'Nether Slot enabled' : 'Nether Slot off'];
    if (netherTraits.length) bits.push(`traits: ${netherTraits.map((id) => index.traitById.get(id)?.name ?? 'unknown').join(', ')}`);
    if (netherSpells.length) bits.push(`spells: ${netherSpells.map((id) => index.spellById.get(id)?.name ?? 'unknown').join(', ')}`);
    if (nether.extraGemSlots > 0) bits.push(`+${nether.extraGemSlots} gem slot${nether.extraGemSlots === 1 ? '' : 's'}`);
    if (nether.note.trim()) bits.push(oneLine(nether.note));
    out.push(`- **Nether Stone:** ${esc(bits.join(' · '))}`);
  }
  const gemLines = slot.gems
    .map((gem, gi) => {
      const spell = gem.spellId ? index.spellById.get(gem.spellId) ?? null : null;
      const props = gem.propertyIds.filter((x): x is string => !!x).map((pid) => index.gemPropById.get(pid)?.name ?? 'Unknown property');
      if (!gem.spellId && gem.tier === 1 && props.length === 0) return null;
      return `Gem ${gi + 1}: ${gem.spellId ? (spell?.name ?? 'Unknown spell') : 'empty spell'} (Tier ${gem.tier}${props.length ? ` · ${props.join(', ')}` : ''})`;
    })
    .filter((x): x is string => !!x);
  if (gemLines.length) out.push(`- **Spell Gems:** ${esc(gemLines.join('; '))}`);
  if (build) {
    const artifactNote = getItemNote(build, slotNoteKey('artifact', slotIndex));
    const gemsNote = getItemNote(build, slotNoteKey('gems', slotIndex));
    if (artifactNote.trim()) out.push(`- **Artifact note:** ${oneLine(artifactNote)}`);
    if (gemsNote.trim()) out.push(`- **Spell Gems note:** ${oneLine(gemsNote)}`);
  }
  const compactSlotNote = (build ? getItemNote(build, slotNoteKey('slot', slotIndex)) : '') || slot.notes;
  if (compactSlotNote.trim()) out.push(`- **Slot commentary:** ${oneLine(compactSlotNote)}`);
  out.push('');
  return out;
}

function slotMarkdownLines(slot: PartySlot, slotIndex: number, data: AppData, index: DataIndexes, build: Build, mode: 'compact' | 'full' = 'full'): string[] {
  if (mode === 'compact') return compactSlotMarkdownLines(slot, slotIndex, data, index, build);
  const out: string[] = [];
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const heading = creature?.name ?? (slot.creatureId ? 'Unknown creature' : 'No creature chosen');
  out.push(`### Slot ${slotIndex + 1} — ${esc(heading)}`, '');

  const secondaryPartner = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  if (creature) {
    const klass = effectiveCreatureClass(slot, index) || 'Unknown class';
    const classFromFusion = secondaryPartner && secondaryPartner.klass && secondaryPartner.klass !== creature.klass
      ? `class from fusion with ${secondaryPartner.name}` : null;
    const tags = [
      classFromFusion ? `${klass} (${classFromFusion})` : klass,
      creature.race ? `${creature.race} race` : null,
      creature.family ? `${creature.family} family` : null,
      creature.isNew2_0 ? 'New in 2.0' : null,
    ].filter(Boolean);
    out.push(`- **Creature:** ${esc(creature.name)} — ${tags.join(' · ')}`);
    const stats = effectiveStatsMarkdown(slot, index);
    if (stats) out.push(`- **Effective stats:** ${esc(stats)}`);
    else out.push('- **Effective stats:** not documented in this snapshot.');
  } else if (slot.creatureId) {
    out.push(`- **Creature:** unknown entry (id \`${slot.creatureId}\` is not in snapshot ${data.meta.snapshot}).`);
  } else {
    out.push('- **Creature:** no creature chosen.');
  }

  const exportPersonality = personalityRuleOf(data, slot.personality);
  if (exportPersonality) {
    out.push(`- **Personality:** ${esc(exportPersonality.name)} — ${esc(personalityEffectText(exportPersonality))} (Game Codex; overrides the sim Personality baseline for this slot).`);
  }

  const partner = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  if (partner) {
    const fusedTrait = fusedTraitId(slot, index);
    const fused = fusedTrait ? index.traitById.get(fusedTrait) ?? null : null;
    const partnerTags = [partner.klass, partner.race ? `${partner.race} race` : null, partner.family ? `${partner.family} family` : null].filter(Boolean).join(' · ');
    out.push(`- **Fusion partner:** ${esc(partner.name)} (${partnerTags || 'unknown'}) — fused trait: ${fused ? `${esc(fused.name)} — ${oneLine(fused.text)}` : (partner.traitName ? esc(partner.traitName) : 'unknown trait')}`);
  } else if (slot.fusionId) {
    out.push(`- **Fusion partner:** unknown entry (id \`${slot.fusionId}\` is not in this snapshot).`);
  } else {
    out.push('- **Fusion partner:** none planned.');
  }

  const tierRules = artifactTierRules(data);
  const innateId = primaryTraitId(slot, index);
  out.push(`- **Innate trait:** ${innateId ? traitEffectLine(innateId, index) : 'none'}`);
  if (slot.artifactTraitId) {
    const lock = slot.artifact.tier < tierRules.artifactTraitTier ? ` _(Trait Slot unlocks at Artifact tier ${tierRules.artifactTraitTier})_` : '';
    out.push(`- **Artifact trait:** ${traitEffectLine(slot.artifactTraitId, index)}${lock}`);
  } else {
    out.push('- **Artifact trait:** none planned.');
  }
  const netherTraitIds = slot.nether.traitIds.filter((x): x is string => !!x);
  const netherSpellIds = slot.nether.spellIds.filter((x): x is string => !!x);
  if (netherTraitIds.length > 0) {
    const names = netherTraitIds.map((id) => {
      const t = index.traitById.get(id);
      return t ? `${esc(t.name)} — ${oneLine(t.text)}` : 'unknown trait';
    });
    out.push(`- **Nether Stone traits:** ${names.join('; ')}${slot.nether.enabled ? '' : ' _(Nether blueprint is turned off)_'}`);
  } else {
    out.push(`- **Nether Stone traits:** ${slot.nether.enabled ? 'none planned' : 'none'}`);
  }

  const art = slot.artifact;
  const artType = art.typeId ? index.artifactTypeById.get(art.typeId) ?? null : null;
  const artTrait = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
  const artSpell = art.spellSlotId ? index.spellById.get(art.spellSlotId) ?? null : null;
  const hasArtifact = !!art.typeId || art.tier !== 1 || art.extraUpgrade || art.spellSlotId != null
    || art.statSlots.some(Boolean) || art.trickSlots.some(Boolean) || slot.artifactTraitId != null;
  const cost = artifactCost(art.tier, art.extraUpgrade, data);
  out.push('', '**Artifact**', '');
  if (!hasArtifact) {
    out.push('- No Artifact planned.');
  } else {
    if (artType) {
      out.push(`- **Type:** ${esc(artType.name)} — base stat ${oneLine(artType.stat)}; trigger: ${oneLine(artType.trigger)} (${artType.proc}% chance to cast the Spell Slot spell)${art.extraUpgrade ? '; extra upgrade owned' : ''}`);
    } else {
      out.push(`- **Type:** ${art.typeId ? 'unknown Artifact type entry' : 'no type chosen'}`);
    }
    out.push(`- **Tier:** ${art.tier} / ${tierRules.maxTier}${art.extraUpgrade ? ' + extra upgrade (Nether Slot)' : ''}`);
    out.push(`- **Cost:** ${num(cost.total)} Brimstone total (${num(cost.tierCost)} craft + tier upgrades${cost.extraUpgrade ? ` + ${num(cost.extraUpgrade)} extra upgrade` : ''})`);
    if (art.extraUpgrade && art.tier < tierRules.netherTier) out.push(`- **Note:** the extra upgrade requires Artifact tier ${tierRules.netherTier}.`);
    art.statSlots.forEach((modId, si) => {
      const label = `Stat Slot ${roman(si + 1)}`;
      if (!modId) { out.push(`- **${label}:** empty`); return; }
      const mod = index.artModById.get(modId);
      const unlockTier = tierRules.statSlotTiers[si] ?? tierRules.statSlotTiers[tierRules.statSlotTiers.length - 1] ?? 3;
      const locked = art.tier < unlockTier ? ` _(locked until tier ${unlockTier})_` : '';
      const modText = mod ? oneLine(mod.text) : '';
      out.push(`- **${label}:** ${mod ? `${esc(mod.name)} — material ${esc(mod.materialName)}${modText ? ` · ${modText}` : ''}` : 'unknown material entry'}${locked}`);
    });
    art.trickSlots.forEach((modId, si) => {
      const label = `Trick Slot ${roman(si + 1)}`;
      if (!modId) { out.push(`- **${label}:** empty`); return; }
      const mod = index.artModById.get(modId);
      const unlockTier = tierRules.trickSlotTiers[si] ?? tierRules.trickSlotTiers[tierRules.trickSlotTiers.length - 1] ?? 5;
      const locked = art.tier < unlockTier ? ` _(locked until tier ${unlockTier})_` : '';
      const modText = mod ? oneLine(mod.text) : '';
      out.push(`- **${label}:** ${mod ? `${esc(mod.name)} — material ${esc(mod.materialName)}${modText ? ` · ${modText}` : ''}` : 'unknown material entry'}${locked}`);
    });
    if (slot.artifactTraitId) {
      const locked = art.tier < tierRules.artifactTraitTier ? ` _(locked until tier ${tierRules.artifactTraitTier})_` : '';
      out.push(`- **Trait Slot:** ${artTrait ? esc(artTrait.name) : 'unknown trait entry'}${locked}`);
    } else {
      out.push('- **Trait Slot:** empty');
    }
    if (art.spellSlotId) {
      const locked = art.tier < tierRules.artifactSpellTier ? ` _(locked until tier ${tierRules.artifactSpellTier})_` : '';
      out.push(`- **Spell Slot:** ${artSpell ? `${esc(artSpell.name)} (${artSpell.klass || 'Unknown class'} spell${artSpell.charges != null ? `, ${artSpell.charges} charges` : ''}) — ${oneLine(artSpell.text)}` : 'unknown spell entry'}${locked}`);
    } else {
      out.push('- **Spell Slot:** empty');
    }
  }
  const artifactNoteMd = getItemNote(build, slotNoteKey('artifact', slotIndex));
  if (artifactNoteMd.trim()) out.push(`- **Artifact note:** ${oneLine(artifactNoteMd)}`);

  const nether = slot.nether;
  const hasNether = nether.enabled || netherTraitIds.length > 0 || netherSpellIds.length > 0 || nether.extraGemSlots > 0 || !!nether.note.trim();
  if (hasNether) {
    out.push('', `**Nether Stone blueprint** (${nether.enabled ? 'Nether Slot enabled' : 'turn off — slot not enabled'})`, '');
    out.push(`- **Rarity budget:** ${num(nether.rarity)}`);
    out.push(`- **Traits (${netherTraitIds.length}/${data.rules.netherStoneRules.maxTraits}):** ${netherTraitIds.length ? netherTraitIds.map((id) => { const t = index.traitById.get(id); return t ? esc(t.name) : 'unknown trait'; }).join(', ') : 'none'}`);
    out.push(`- **Spells (${netherSpellIds.length}/${data.rules.netherStoneRules.maxSpells}):** ${netherSpellIds.length ? netherSpellIds.map((id) => { const s = index.spellById.get(id); return s ? esc(s.name) : 'unknown spell'; }).join(', ') : 'none'}`);
    out.push(`- **Extra Spell Gem slots:** ${nether.extraGemSlots}`);
    const netherNoteMd = getItemNote(build, slotNoteKey('nether', slotIndex)) || nether.note;
    if (netherNoteMd.trim()) out.push(`- **Note:** ${oneLine(netherNoteMd)}`);
  }

  const hasGemContent = slot.gems.some((g) => g.spellId != null || g.tier !== 1 || g.propertyIds.some(Boolean));
  const gemSlots = gemSlotCount(slot, data, index, build, slotIndex);
  out.push('', `**Spell Gems** (${gemSlots} slot${gemSlots === 1 ? '' : 's'} available)`, '');
  if (!hasGemContent) {
    out.push('- No Spell Gems planned.');
  } else {
    out.push('| # | Spell | Class | Charges | Tier | Properties |', '|---|---|---|---|---|---|');
    slot.gems.forEach((gem, gi) => {
      const spell = gem.spellId ? index.spellById.get(gem.spellId) ?? null : null;
      const spellName = gem.spellId ? (spell ? spell.name : 'Unknown spell') : '—';
      const klass = spell?.klass || '—';
      const charges = spell && spell.charges != null ? String(spell.charges) : '—';
      const props = gem.propertyIds
        .filter((x): x is string => !!x)
        .map((pid) => index.gemPropById.get(pid)?.name ?? 'Unknown property');
      out.push(`| ${gi + 1} | ${mdCell(spellName)} | ${mdCell(klass)} | ${mdCell(charges)} | ${gem.tier} | ${props.length ? mdCell(props.join(', ')) : '—'} |`);
    });
  }

  const gemsNoteMd = getItemNote(build, slotNoteKey('gems', slotIndex));
  if (gemsNoteMd.trim()) out.push('', `**Spell Gems note:** ${oneLine(gemsNoteMd)}`);
  const slotNoteMd = getItemNote(build, slotNoteKey('slot', slotIndex)) || slot.notes;
  if (slotNoteMd.trim()) {
    out.push('', `**Slot commentary:** ${oneLine(slotNoteMd)}`);
  }
  out.push('');
  return out;
}

// ---------------------------------------------------------------------------
// Markdown plan sheet
// ---------------------------------------------------------------------------

export interface BuildMarkdownOptions {
  /** Current Playbook output config (may be partial; normalized against the Full default). */
  config?: Partial<PlaybookConfig>;
  /** Default true when a config/sections selection is supplied; false exports the full reference. */
  matchSelection?: boolean;
  guide?: BuildGuide | null;
  simResult?: SimResult | null;
  simOptions?: SimOptions | null;
  progress?: PlaybookProgress | null;
  snapshotMeta?: {
    capturedAt?: string;
    buildUpdatedAt?: string;
    preset?: PlaybookPreset;
    assumptions?: PlaybookAssumptionDepth;
    pageSize?: string;
    margins?: string;
    colorMode?: string;
  } | null;
  /** Direct overrides convenient for tests/callers. */
  sections?: PlaybookSectionId[];
  preset?: PlaybookPreset;
  assumptions?: PlaybookAssumptionDepth;
  sourcesMode?: PlaybookSourcesMode;
  slotsDetail?: 'compact' | 'full';
  coverage?: 'brief' | 'full';
  turnLog?: boolean;
  printTicks?: boolean;
}

interface ResolvedMarkdownConfig {
  config: PlaybookConfig;
  legacyFull: boolean;
}

function resolveMarkdownConfig(options: BuildMarkdownOptions | undefined): ResolvedMarkdownConfig {
  const base = defaultPlaybookConfig();
  if (!options) return { config: { ...base, sections: ['summary', 'overview', 'slots', 'team', 'route', 'shopping', 'sources', 'commentary', 'notes', 'pilot', 'numbers'] }, legacyFull: true };
  if (options.matchSelection === false) {
    const full: PlaybookConfig = {
      ...base,
      preset: 'full',
      sections: ['summary', 'overview', 'slots', 'team', 'route', 'shopping', 'sources', 'commentary', 'notes', 'pilot', 'numbers'],
      assumptions: 'full',
      detail: { ...base.detail, slots: 'full', coverage: 'full', sources: 'full', turnLog: true, printTicks: options.printTicks ?? false },
    };
    return { config: full, legacyFull: true };
  }
  if (options.config) {
    let config = normalizePlaybookConfig(options.config, base);
    if (options.sections) config = { ...config, sections: [...options.sections] };
    if (options.preset) config = { ...config, preset: options.preset };
    if (options.assumptions) config = { ...config, assumptions: options.assumptions };
    if (options.sourcesMode) config = { ...config, detail: { ...config.detail, sources: options.sourcesMode } };
    if (options.slotsDetail) config = { ...config, detail: { ...config.detail, slots: options.slotsDetail } };
    if (options.coverage) config = { ...config, detail: { ...config.detail, coverage: options.coverage } };
    if (options.turnLog != null) config = { ...config, detail: { ...config.detail, turnLog: options.turnLog } };
    if (options.printTicks != null) config = { ...config, detail: { ...config.detail, printTicks: options.printTicks } };
    return { config, legacyFull: false };
  }
  if (options.sections || options.preset || options.assumptions || options.sourcesMode || options.slotsDetail || options.coverage || options.turnLog != null || options.printTicks != null) {
    const preset = options.preset ?? base.preset;
    const normalized = normalizePlaybookConfig({
      ...base,
      preset,
      ...(options.sections ? { sections: options.sections } : {}),
      ...(options.assumptions ? { assumptions: options.assumptions } : {}),
      detail: {
        ...base.detail,
        ...(preset === 'compact' ? { slots: 'compact', coverage: 'brief', sources: 'index', turnLog: false } : {}),
        ...(options.sourcesMode ? { sources: options.sourcesMode } : {}),
        ...(options.slotsDetail ? { slots: options.slotsDetail } : {}),
        ...(options.coverage ? { coverage: options.coverage } : {}),
        ...(options.turnLog != null ? { turnLog: options.turnLog } : {}),
        ...(options.printTicks != null ? { printTicks: options.printTicks } : {}),
      },
    }, base);
    return { config: normalized, legacyFull: false };
  }
  return { config: base, legacyFull: false };
}

function checkedMark(key: string, checked: Set<string>, printTicks: boolean): string {
  return printTicks && checked.has(key) ? '[x]' : '[ ]';
}

export function buildToMarkdown(
  build: Build,
  data: AppData,
  index: DataIndexes,
  issues: ValidationIssue[],
  options?: BuildMarkdownOptions,
): string {
  const lines: string[] = [];
  const { config, legacyFull } = resolveMarkdownConfig(options);
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const sum = summarizeIssues(issues);
  const generated = formatDateTime(options?.snapshotMeta?.capturedAt || new Date().toISOString());
  const ruleset = oneLine(data.meta.ruleset || 'Siralim Ultimate 2.0');
  const selected = new Set<PlaybookSectionId>(config.sections);
  const has = (id: PlaybookSectionId) => selected.has(id);
  const guide = options?.guide ?? buildAcquisitionGuide(build, data, index);
  const keyIndex = buildGuideKeyIndex(guide);
  const checkedSteps = new Set(options?.progress?.steps ?? []);
  const checkedShop = new Set(options?.progress?.shop ?? []);
  const printTicks = !!config.detail.printTicks;

  lines.push(`# ${esc(build.name || 'Untitled build')}`, '');
  lines.push(`- **Ruleset:** ${ruleset} (2.0 only)`);
  lines.push(`- **Data snapshot:** ${oneLine(data.meta.snapshot)} · game build ${oneLine(data.meta.steamBuildId || 'unknown')}`);
  lines.push(`- **Specialization:** ${spec ? `${esc(spec.name)} (${esc(spec.abbreviation)})${spec.isChallenge ? ' · Challenge' : ''}${spec.isNew2_0 ? ' · New in 2.0' : ''}` : (build.specializationId ? 'unknown entry' : 'none chosen')}`);
  lines.push(`- **Updated:** ${oneLine(formatDateTime(build.updatedAt))}`);
  if (options?.snapshotMeta?.capturedAt) {
    lines.push(`- **Snapshot captured:** ${oneLine(formatDateTime(options.snapshotMeta.capturedAt))} · source build updated ${oneLine(formatDateTime(options.snapshotMeta.buildUpdatedAt || build.updatedAt))}`);
    lines.push(`- **Playbook preset:** ${options.snapshotMeta.preset ?? config.preset} · ${options.snapshotMeta.pageSize ?? config.pageSize} · ${options.snapshotMeta.margins ?? config.margins} margins · ${options.snapshotMeta.colorMode ?? config.colorMode} · assumptions ${options.snapshotMeta.assumptions ?? config.assumptions}`);
  }
  lines.push(`- **Generated:** ${generated}`);
  lines.push(`- **Legality:** ${sum.error} error${sum.error === 1 ? '' : 's'} · ${sum.warning} warning${sum.warning === 1 ? '' : 's'}${sum.info ? ` · ${sum.info} info` : ''}`);
  lines.push('', '> Legality is checked against the 2.0 snapshot rules and data. Combat numbers come from the deterministic Siralim Atlas simulator; modeled coverage and assumptions are noted in the Simulator summary.', '');

  const shared = resolveSharedOrigin(build, data, guide.origin);
  const pilotNotes = sharedPilotNotes(guide.origin);
  const notesSplit = splitBuildNotes(build.notes);

  const writeLegality = () => {
    if (issues.length === 0) {
      lines.push('No legality issues.', '');
      return;
    }
    for (const issue of issues) {
      const label = issue.severity === 'error' ? 'Error' : issue.severity === 'warning' ? 'Warning' : 'Info';
      lines.push(`- **${label}:** ${oneLine(issue.message)}`);
    }
    lines.push('');
  };

  const writeOriginPilotNotes = () => {
    if (!shared.isShared) return;
    lines.push(`**Where this build comes from:** ${esc(formatSharedAttribution(guide.origin))}${shared.isEdited ? ` — **${esc(shared.badgeLabel ?? 'locally edited')}**` : ''}.`);
    if (shared.isEdited && shared.record) {
      lines.push(`- Original approved shared build: ${esc(shared.record.name)}${shared.record.slug ? ` (#/?shared=${encodeURIComponent(shared.record.slug)})` : ''}`);
    }
    const linkBits: string[] = [];
    if (guide.origin.sourceUrl) linkBits.push(`[Source](${guide.origin.sourceUrl})`);
    if (guide.origin.plannerUrl) linkBits.push(`[Planner link](${guide.origin.plannerUrl})`);
    if (linkBits.length) lines.push(`- Provenance links: ${linkBits.join(' · ')}`);
    const summaryNotes = has('commentary') ? keyPilotNotes(pilotNotes, 3) : pilotNotes;
    for (const note of summaryNotes) {
      lines.push(`- **${esc(note.label)}:** ${esc(note.text)}`);
    }
    lines.push('');
  };

  const writeMacrosMarkdown = () => {
    const macros = build.macros ?? [];
    if (macros.length === 0) return;
    lines.push('### Macros', '');
    lines.push('_Planning reference — recreate these lines in the in-game Macro Editor. Atlas does not run macros._', '');
    for (const macro of macros) {
      lines.push(`#### ${oneLine(macro.name) || MACRO_LABELS.title.text} (${macro.lines.length} / ${MACRO_MAX_LINES} lines)`, '');
      if (macro.lines.length === 0) {
        lines.push(`- ${oneLine(MACRO_LABELS.emptyMacro.text)}`, '');
        continue;
      }
      macro.lines.forEach((line, idx) => {
        const rendered = renderMacroLine(line, { data, index });
        const missing = rendered.complete ? '' : ` _(needs ${rendered.missing.join(', ')})_`;
        lines.push(`${idx + 1}. ${rendered.text}${missing}`);
      });
      lines.push('');
    }
  };

  const writeOverview = () => {
    lines.push('## Party & team at a glance', '');
    const filled = build.party.map((slot, i) => ({ slot, i })).filter(({ slot }) => !slotIsEmpty(slot));
    const empty = build.party.map((slot, i) => ({ slot, i })).filter(({ slot }) => slotIsEmpty(slot));
    if (filled.length === 0) {
      lines.push('No creatures or gear planned in the six party slots yet.', '');
    } else {
      lines.push('| Slot | Creature + fusion | Artifact | Trait / Nether | Relic |', '|---|---|---|---|---|');
      for (const { slot, i } of filled) {
        const c = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
        const f = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
        const artTrait = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) : null;
        const netherTraits = slot.nether.enabled
          ? slot.nether.traitIds.filter(Boolean).map((tid) => index.traitById.get(tid!)?.name ?? '').filter(Boolean)
          : [];
        const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) : null;
        const artText = artType || slot.artifact.tier > 1
          ? `${artType?.name ?? 'Artifact'} T${slot.artifact.tier}${slot.artifact.extraUpgrade ? '+' : ''}`
          : '—';
        const traitText = [artTrait?.name, netherTraits.length ? `Nether: ${netherTraits.join(', ')}` : ''].filter(Boolean).join(' · ');
        const rp = build.relics.find((r) => r.bearer === i && r.relicId);
        const relic = rp?.relicId ? index.relicById.get(rp.relicId) : null;
        lines.push(`| ${i + 1} | ${mdCell(c ? `${c.name}${f ? ` + ${f.name}` : ''}` : 'empty')} | ${mdCell(artText)} | ${mdCell(traitText || '—')} | ${mdCell(relic?.name ?? '—')} |`);
      }
      lines.push('');
      if (empty.length > 0) lines.push(`_Empty slots (${empty.length} of 6): ${empty.map(({ i }) => `Slot ${i + 1}`).join(', ')}._`, '');
    }
    const { spent } = activePerkPoints(build, data);
    const perkNames = selectedPerksInOrder(build, data).map(({ perk, rank, orderIndex }) => `#${orderIndex + 1} ${perk.name} ${rank}/${perk.ranks}`);
    const anointNames = build.anointments.map((pid) => index.perkById.get(pid)?.name ?? pid);
    const relicNames = build.relics.filter((rp) => rp.relicId).map((rp) => `${index.relicById.get(rp.relicId!)?.name ?? '?'} (rank ${rp.rank})`);
    const cardsText = Object.entries(build.cardTargets).filter(([, tier]) => tier > 0).map(([cid, tier]) => `${index.cardById.get(cid)?.family ?? cid} T${tier}`).join(', ');
    const guildsText = Object.entries(build.guildTargets).filter(([, rank]) => rank > 0).map(([gid, rank]) => `${data.reference.guilds.find((g) => g.id === gid)?.name ?? gid} rank ${rank}`).join(', ');
    lines.push(`- **Specialization:** ${spec ? esc(spec.name) : 'Any specialization'}`);
    lines.push(`- **Perks:** ${perkNames.length ? `${perkNames.length} chosen · ${num(spent)} pts · ${esc(perkNames.join(', '))}` : 'none'}`);
    lines.push(`- **Anointments:** ${anointNames.length ? esc(anointNames.join(', ')) : 'none'}`);
    lines.push(`- **Relics:** ${relicNames.length ? esc(relicNames.join(', ')) : 'none'}`);
    lines.push(`- **Card targets:** ${cardsText ? esc(cardsText) : 'none'}`);
    lines.push(`- **Guild targets:** ${guildsText ? esc(guildsText) : 'none'}`, '');
  };

  // Summary + overview are merged into one canonical section at the earliest selected position.
  let summaryOverviewWritten = false;
  const summaryIdx = config.sections.indexOf('summary');
  const overviewIdx = config.sections.indexOf('overview');
  const mergedIdx = [summaryIdx, overviewIdx].filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? -1;

  const writeSummaryAndOverview = () => {
    if (summaryOverviewWritten) return;
    summaryOverviewWritten = true;
    const summaryOn = has('summary');
    const overviewOn = has('overview');
    if (!summaryOn && !overviewOn) return;
    lines.push('## Summary & piloting', '');
    if (summaryOn) {
      lines.push('### Legality', '');
      writeLegality();
      lines.push('### Summary & pilot notes', '');
      writeOriginPilotNotes();
      if (!shared.isShared) {
        lines.push('Custom build, using gameplay data from the installed 2.0 game files and the Siralim Wiki.', '');
      }
    }
    if (overviewOn) writeOverview();
  };

  for (let i = 0; i < config.sections.length; i += 1) {
    const sid = config.sections[i];
    if ((sid === 'summary' || sid === 'overview')) {
      if (i === mergedIdx) writeSummaryAndOverview();
      continue;
    }
    if (!has(sid)) continue;

    if (sid === 'slots') {
      lines.push('## Party slots', '');
      const filledSlots = build.party.map((slot, i) => ({ slot, i })).filter(({ slot }) => !slotIsEmpty(slot));
      const emptySlots = build.party.map((slot, i) => ({ slot, i })).filter(({ slot }) => slotIsEmpty(slot)).map(({ i }) => i + 1);
      if (filledSlots.length === 0) lines.push('No creatures or gear planned in any of the 6 party slots yet.', '');
      for (const { slot, i } of filledSlots) {
        lines.push(...slotMarkdownLines(slot, i, data, index, build, config.detail.slots));
      }
      if (filledSlots.length > 0 && emptySlots.length > 0) {
        lines.push(`_Empty slots (${emptySlots.length} of 6): ${emptySlots.map((n) => `Slot ${n}`).join(', ')}._`, '');
      }
    }

    if (sid === 'team') {
      lines.push('## Team & rules', '');
      if (config.detail.slots === 'compact' && config.preset === 'compact') {
        lines.push('### Specialization', '');
        lines.push(spec ? `- **Chosen:** ${esc(spec.name)} (${esc(spec.abbreviation)})${spec.isChallenge ? ' · Challenge' : ''}` : build.specializationId ? '- **Chosen:** unknown specialization entry.' : '- **Chosen:** none chosen yet.', '');
        const { spent } = activePerkPoints(build, data);
        const selectedPerks = selectedPerksInOrder(build, data);
        if (selectedPerks.length) {
          lines.push(`### Perks (${num(spent)} points)`, '');
          for (const { perk: p, rank: r, orderIndex } of selectedPerks) {
            lines.push(`- **#${orderIndex + 1} ${esc(p.name)}** — ${r} / ${p.ranks} ranks · ${num(r * p.costPerRank)} pts`);
          }
          lines.push('');
        }
        if (build.anointments.length) {
          const cap = anointmentCap(build, data);
          lines.push(`### Anointments (${build.anointments.length} / ${cap})`, '');
          for (const pid of build.anointments) {
            const perk = index.perkById.get(pid);
            lines.push(`- **${perk ? esc(perk.name) : 'Unknown perk'}**${perk ? ` (${esc(perk.specName)})` : ''}`);
          }
          lines.push('');
        }
        if (build.relics.some((r) => r.relicId)) {
          lines.push('### Relics', '');
          for (const rp of build.relics) {
            if (!rp.relicId) continue;
            const relic = index.relicById.get(rp.relicId);
            lines.push(`- **${relic ? esc(relic.name) : 'Unknown relic'}** — rank ${rp.rank}${rp.bearer != null ? ` · Slot ${rp.bearer + 1}` : ''}${getItemNote(build, relicNoteKey(rp.relicId)).trim() ? ` · Note: ${oneLine(getItemNote(build, relicNoteKey(rp.relicId)))}` : ''}`);
          }
          lines.push('');
        }
        const cards = Object.entries(build.cardTargets).filter(([, t]) => t > 0);
        if (cards.length) {
          lines.push('### Card targets', '');
          for (const [cid, tier] of cards) {
            const note = getItemNote(build, cardNoteKey(cid));
            lines.push(`- ${esc(index.cardById.get(cid)?.family ?? cid)} — Tier ${roman(tier)}${note.trim() ? ` · Note: ${oneLine(note)}` : ''}`);
          }
          lines.push('');
        }
        const guilds = Object.entries(build.guildTargets).filter(([, r]) => r > 0);
        if (guilds.length) {
          lines.push('### Guild targets', '');
          for (const [gid, rank] of guilds) {
            const note = getItemNote(build, guildNoteKey(gid));
            lines.push(`- ${esc(data.reference.guilds.find((g) => g.id === gid)?.name ?? gid)} — rank ${rank}${note.trim() ? ` · Note: ${oneLine(note)}` : ''}`);
          }
          lines.push('');
        }
        writeMacrosMarkdown();
      } else {
        lines.push('### Specialization', '');
        if (spec) {
          const group = spec.isNew2_0 ? 'New in 2.0' : spec.isChallenge ? 'Challenge' : spec.starterAllowed ? 'Starter-eligible' : 'Advanced';
          lines.push(`- **Chosen:** ${esc(spec.name)} (${esc(spec.abbreviation)}) — ${group}`);
          lines.push(`- **Description:** ${oneLine(spec.description)}`);
          if (spec.unlockText) lines.push(`- **Unlock:** ${oneLine(spec.unlockText)}`);
        } else if (build.specializationId) {
          lines.push('- **Chosen:** unknown specialization entry (not in this data snapshot).');
        } else {
          lines.push('- **Chosen:** none chosen yet.');
        }
        lines.push('');

        const perks = specPerks(build, data);
        const { spent } = activePerkPoints(build, data);
        const selectedPerks = selectedPerksInOrder(build, data);
        lines.push(`### Perks — ${spec ? esc(spec.name) : 'no specialization'}`, '');
        lines.push(`- **Perk points spent:** ${num(spent)}${spec ? ` across ${perks.length} available ${spec.name} perks` : ''}`);
        lines.push(`- **Rule note:** ${oneLine(data.rules.teamRules.perkPointRule)}`, '');
        if (selectedPerks.length === 0) {
          lines.push(spec ? `No ${spec.name} perks selected.` : 'No specialization chosen, so no perks are active.', '');
        } else {
          lines.push('| # | Perk | Ranks | Cost | Effect |', '|---|---|---|---|---|');
          for (const { perk: p, rank: r, orderIndex } of selectedPerks) {
            const flags = [p.ascension ? 'Ascension' : null, p.anointmentEligible ? 'Anointment eligible' : null].filter(Boolean).join('; ');
            lines.push(`| ${orderIndex + 1} | ${mdCell(p.name)}${flags ? ` _(${mdCell(flags)})_` : ''} | ${r} / ${p.ranks} | ${num(p.costPerRank)} × ${r} = ${num(r * p.costPerRank)} | ${mdCell(p.text)} |`);
          }
          lines.push('');
        }

        const cap = anointmentCap(build, data);
        const ar = data.rules.anointmentRules;
        const capParts = [`base ${ar.baseCap}`];
        if (isRoyalPerkActive(build, data, 'Highborn')) capParts.push(`Highborn +${build.ascensionAllSpecs ? ar.royal.highbornAscensionExtra : ar.royal.highbornExtra}`);
        if (isRoyalPerkActive(build, data, 'Master of All')) capParts.push(`Master of All +${ar.royal.masterOfAllExtra}`);
        lines.push(`### Anointments (${build.anointments.length} / cap ${cap})`, '');
        lines.push(`Cap: ${capParts.join(' + ')} = ${cap}.${spec?.name === 'Royal' && build.ascensionAllSpecs ? ' Royal Highborn ascension mode is on: all other non-challenge specializations are treated as ascended.' : ''}`, '');
        if (build.anointments.length > cap) lines.push(`> **Legality:** ${build.anointments.length} Anointments are equipped, but the cap for this setup is ${cap}.`, '');
        const seenAnoint = new Set<string>();
        const anointRows: { perk: Perk | null; flag?: string }[] = [];
        for (const pid of build.anointments) {
          const perk = index.perkById.get(pid) ?? null;
          let flag: string | undefined;
          if (!perk) flag = 'Unknown perk entry';
          else if (!perk.anointmentEligible) flag = perk.anointmentExcludedBy2_0 ? 'Not eligible — excluded in 2.0' : 'Not eligible as an Anointment';
          else if (seenAnoint.has(pid)) flag = 'Duplicate selection';
          if (perk) seenAnoint.add(pid);
          anointRows.push({ perk, flag });
        }
        if (anointRows.length === 0) {
          lines.push('No Anointments equipped.', '');
        } else {
          lines.push('| Anointment | Home specialization | Effect |', '|---|---|---|');
          for (const { perk, flag } of anointRows) {
            const name = perk ? mdCell(perk.name) : 'Unknown perk';
            lines.push(`| ${name}${flag ? ` — **${flag}**` : ''} | ${perk ? mdCell(perk.specName) : '—'} | ${perk ? mdCell(perk.text) : '—'} |`);
          }
          lines.push('');
        }
        lines.push(`- **Where Anointments come from:** ${oneLine(ar.sources)}`);
        lines.push(`- **Rule note:** ${oneLine(ar.sourceKind)}`, '');

        const relicRules = data.rules.relicRules;
        const relicTotal = build.relics.reduce((acc, rp) => acc + (rp.relicId ? relicCostTotal(rp.rank, data).total : 0), 0);
        lines.push(`### Relics (${build.relics.length} planned · ${num(relicTotal)} Piety total)`, '');
        lines.push(`Unlock cost ${num(relicRules.unlockCostPiety)} Piety; upgrades follow ${oneLine(relicRules.upgradeCostFormula)}. ${oneLine(relicRules.attunement)}`, '');
        if (build.relics.length === 0) {
          lines.push('No Relics planned.', '');
        } else {
          for (const rp of build.relics) {
            const relic = rp.relicId ? index.relicById.get(rp.relicId) ?? null : null;
            if (!relic) {
              lines.push(`#### ${rp.relicId ? 'Unknown Relic' : 'Relic not chosen'} (rank ${rp.rank})`, '', '- The selected Relic is not in this data snapshot.', '');
              continue;
            }
            const relicCost = relicCostTotal(rp.rank, data);
            let bearer: string;
            if (rp.bearer == null) bearer = 'Unattuned';
            else if (rp.bearer < 0 || rp.bearer > 5) bearer = `invalid bearer index ${rp.bearer}`;
            else {
              const bearerSlot = build.party[rp.bearer];
              const bearerCreature = bearerSlot?.creatureId ? index.creatureById.get(bearerSlot.creatureId) ?? null : null;
              bearer = `Slot ${rp.bearer + 1} — ${bearerCreature ? bearerCreature.name : 'Empty'}`;
            }
            lines.push(`#### ${esc(relic.name)} — rank ${rp.rank}`, '');
            lines.push(`- **Title:** ${oneLine(relic.title)} · **God:** ${oneLine(relic.god)} · **Stat bonus:** ${oneLine(relic.statBonus)} (+${relicRules.statBonusPerRankPct}% per rank)`);
            lines.push(`- **Bearer:** ${oneLine(bearer)}`);
            lines.push(`- **Piety cost:** Awaken ${num(relicCost.unlock)} + upgrades ${num(relicCost.upgrades)} = ${num(relicCost.total)} Piety`);
            const rankRows = [...relic.ranks].sort((a, b) => a.rank - b.rank);
            const unlocked = rankRows.filter((rr) => rr.rank <= rp.rank);
            const locked = rankRows.filter((rr) => rr.rank > rp.rank);
            if (unlocked.length === 0) lines.push(`- **Unlocked rank effects:** none yet — the first unlocks at rank ${rankRows[0]?.rank ?? 10}.`);
            else {
              lines.push('- **Unlocked rank effects:**');
              for (const rr of unlocked) lines.push(`  - Rank ${rr.rank}: ${oneLine(rr.text)}`);
            }
            if (locked.length > 0) lines.push(`- **Later rank effects:** ${locked.length} locked (ranks ${locked[0].rank}–${locked[locked.length - 1].rank}).`);
            const relicNote = getItemNote(build, relicNoteKey(relic.id));
            if (relicNote.trim()) lines.push(`- **Relic note:** ${oneLine(relicNote)}`);
            lines.push('');
          }
        }

        const cardEntries = Object.entries(build.cardTargets).filter(([, tier]) => tier > 0);
        lines.push(`### Card targets${cardEntries.length ? ` (${cardEntries.length})` : ''}`, '');
        if (cardEntries.length === 0) {
          lines.push('No card set targets.', '');
        } else {
          lines.push("Card drops come from battles against that family's creatures; higher creature Knowledge improves drop odds. Card set bonuses are account-wide and can be toggled in the Cards menu.", '');
          for (const [cid, tier] of cardEntries) {
            const set = index.cardById.get(cid);
            if (!set) {
              lines.push(`#### Unknown card set (target Tier ${roman(tier)})`, '', '- This card set is not in the current data snapshot.', '');
              continue;
            }
            lines.push(`#### ${esc(set.family)} cards — target Tier ${roman(tier)}`, '');
            const tiers = [...set.tiers].sort((a, b) => a.tier - b.tier);
            for (const t of tiers) {
              const mark = t.tier < tier ? 'reached' : t.tier === tier ? 'target' : 'not reached';
              lines.push(`- **Tier ${roman(t.tier)} — ${t.required > 0 ? `${t.required} cards` : 'card count unlisted'}** (${mark}): ${oneLine(t.text)}`);
            }
            const cardNote = getItemNote(build, cardNoteKey(cid));
            if (cardNote.trim()) lines.push(`- **Card note:** ${oneLine(cardNote)}`);
            lines.push('');
          }
        }

        const guildEntries = Object.entries(build.guildTargets).filter(([, rank]) => rank > 0);
        lines.push('### Guild targets', '');
        if (guildEntries.length === 0) {
          lines.push('No Guild targets set.', '');
        } else {
          lines.push('| Guild | Target rank | Currency | Bonuses |', '|---|---|---|---|');
          for (const [gid, rank] of guildEntries) {
            const guild = data.reference.guilds.find((g) => g.id === gid);
            if (!guild) { lines.push(`| Unknown guild (${mdCell(gid)}) | ${rank} | — | — |`); continue; }
            lines.push(`| ${mdCell(guild.name)} | ${rank} / 50 | ${mdCell(guild.currency)} | ${mdCell(guild.bonuses.join(', '))} |`);
          }
          lines.push('');
          for (const [gid, rank] of guildEntries) {
            const guild = data.reference.guilds.find((g) => g.id === gid);
            if (!guild) continue;
            const guildNote = getItemNote(build, guildNoteKey(gid));
            lines.push(`- **${esc(guild.name)} (target rank ${rank}):** receptionist ${oneLine(guild.receptionist)} · unlock: ${oneLine(guild.unlock)}${guildNote.trim() ? ` · note: ${oneLine(guildNote)}` : ''}`);
          }
          lines.push('');
          lines.push(`_${oneLine(data.reference.guildNotes)}_`, '');
          lines.push(`Guild reference: ${GUILD_WIKI_LABEL} — ${GUILD_WIKI_URL}`, '');
        }
      }
      writeMacrosMarkdown();
    }

    if (sid === 'route') {
      lines.push('## Acquisition route', '');
      lines.push('Follow in order; check steps off on screen. Printed boxes are blank unless "Print current ticks" is enabled.', '');
      if (guide.phases.length === 0) {
        lines.push('_No acquisition route steps for this build yet._', '');
      } else {
        for (const phase of guide.phases) {
          lines.push(`### ${esc(phase.meta.title)} (${oneLine(phase.meta.band)})`, '');
          if (phase.meta.summary) lines.push(oneLine(phase.meta.summary), '');
          for (const step of phase.steps) {
            const ref = keyIndex.steps.find((s) => s.phaseId === phase.meta.id && s.step === step);
            const key = ref?.key ?? `step:${phase.meta.id}:${step.kind}:${step.id}`;
            const meta = [step.where, step.cost, step.gate].filter(Boolean).join(' · ');
            const mark = checkedMark(key, checkedSteps, printTicks);
            lines.push(`- ${mark} **${esc(step.title)}**${meta ? ` — ${esc(meta)}` : ''} <!-- step:${key} -->`);
          }
          lines.push('');
        }
      }
    }

    if (sid === 'shopping') {
      lines.push('## Shopping list', '');
      lines.push('Aggregated quantities, costs and places to buy everything the selected pieces require.', '');
      if (guide.shopping.length === 0) {
        lines.push('_No shopping items for this build yet._', '');
      } else {
        for (const group of guide.shopping) {
          lines.push(`### ${esc(group.category)}`, '');
          for (const item of group.items) {
            const key = semanticShopKey(group.category, item.id);
            const mark = checkedMark(key, checkedShop, printTicks);
            const meta = [item.where, item.cost].filter(Boolean).join(' · ');
            const note = config.preset === 'full' || config.detail.slots === 'full' ? (item.note ? ` — ${oneLine(item.note)}` : '') : '';
            lines.push(`- ${mark} **${esc(item.name)}** ${esc(item.qty)}${meta ? ` — ${esc(meta)}` : ''}${note} <!-- shop:${key} -->`);
          }
          lines.push('');
        }
      }
    }

    if (sid === 'sources' && config.detail.sources !== 'off') {
      const sources = collectSourceItems(build, data, index);
      const allItems = [...sources.party.flatMap((g) => g.items), ...sources.team];
      const modes = config.detail.sources;
      const unknownItems = allItems.filter((it) => it.claims.length === 0).length;
      lines.push('## Sources', '');
      if (modes === 'index') {
        const citationMap = new Map<string, number>();
        let next = 1;
        for (const item of allItems) {
          for (const claim of item.claims) {
            const ck = claimToMarkdown(claim, data);
            if (!citationMap.has(ck)) { citationMap.set(ck, next); next += 1; }
          }
        }
        lines.push(`Citation index: ${next - 1} unique citation${next - 1 === 1 ? '' : 's'} · ${unknownItems} of ${allItems.length} item${allItems.length === 1 ? '' : 's'} with unknown source.`, '');
        if (sources.party.length === 0) lines.push('_No party items planned yet._', '');
        for (const group of sources.party) {
          lines.push(`**Party — ${esc(group.heading)}**`, '');
          for (const item of group.items) {
            lines.push(`- **${esc(item.title)}**`);
            const claims = dedupeClaims(item.claims);
            if (claims.length === 0) {
              lines.push(`  - **Unknown** — ${SNAPSHOT_UNKNOWN}`);
            } else {
              for (const c of claims) {
                const ck = claimToMarkdown(c, data);
                const n = citationMap.get(ck) ?? 0;
                lines.push(sourceIndexLine(c, data, n));
              }
            }
          }
          lines.push('');
        }
        if (sources.team.length === 0) lines.push('_No team or rules items selected yet._', '');
        else {
          lines.push('**Team & rules**', '');
          for (const item of sources.team) {
            lines.push(`- **${esc(item.title)}**`);
            const claims = dedupeClaims(item.claims);
            if (claims.length === 0) {
              lines.push(`  - **Unknown** — ${SNAPSHOT_UNKNOWN}`);
            } else {
              for (const c of claims) {
                const ck = claimToMarkdown(c, data);
                const n = citationMap.get(ck) ?? 0;
                lines.push(sourceIndexLine(c, data, n));
              }
            }
          }
          lines.push('');
        }
      } else {
        lines.push(`Every selected piece and the claims recorded for it in the 2.0 snapshot. ${unknownItems} of ${allItems.length} item${allItems.length === 1 ? '' : 's'} have no recorded source.`, '');
        const writeItems = (items: SourceItem[]) => {
          for (const item of items) {
            lines.push(`### ${esc(item.title)}`, '');
            const claims = dedupeClaims(item.claims);
            if (claims.length === 0) lines.push(`- **Unknown** — ${SNAPSHOT_UNKNOWN}`);
            else for (const c of claims) lines.push(claimToMarkdown(c, data));
            lines.push('');
          }
        };
        if (sources.party.length === 0) lines.push('_No party items planned yet._', '');
        for (const group of sources.party) {
          lines.push(`**Party — ${esc(group.heading)}**`, '');
          writeItems(group.items);
        }
        if (sources.team.length === 0) lines.push('_No team or rules items selected yet._', '');
        else {
          lines.push('**Team & rules**', '');
          writeItems(sources.team);
        }
      }
    }

    if (sid === 'commentary') {
      if (pilotNotes.length > 0) {
        lines.push('## Author commentary & macros', '');
        for (const note of pilotNotes) {
          lines.push(`### ${esc(note.label)}`, '');
          lines.push(escBlock(note.text), '');
        }
      }
    }

    if (sid === 'notes') {
      lines.push('## Build notes & optimizer record', '');
      if (notesSplit.localLines.length === 0 && notesSplit.optimizerLines.length === 0) {
        lines.push('_No local build notes or optimizer record saved for this build._', '');
      }
      if (notesSplit.localLines.length > 0) {
        lines.push('### Local build notes', '');
        for (const para of notesSplit.localLines) lines.push(para, '');
      }
      if (notesSplit.optimizerLines.length > 0) {
        lines.push('### Optimizer record', '');
        for (const line of notesSplit.optimizerLines) lines.push(`- ${esc(line)}`);
        lines.push('');
      }
    }

    if (sid === 'pilot') {
      lines.push('## Pilot notes', '');
      if (sharedPilotNotes(guide.origin).length > 0) {
        lines.push('### Shared piloting notes', '');
        for (const note of sharedPilotNotes(guide.origin)) lines.push(`- **${esc(note.label)}:** ${esc(note.text)}`);
        lines.push('');
      }
      if (notesSplit.localLines.length > 0) {
        lines.push('### Custom pilot notes (build notes)', '');
        for (const para of notesSplit.localLines) lines.push(para, '');
      } else {
        lines.push('_No custom pilot notes saved in the build notes field._', '');
      }
    }

    if (sid === 'numbers') {
      const simResult = options?.simResult ?? null;
      if (!simResult) {
        lines.push('## Simulator summary', '');
        lines.push('_No simulator result was available when this export was generated._', '');
      } else {
        const simOptions = options?.simOptions ?? simResult.options;
        const resolved = resolveSimScenario(simOptions, data, index);
        const e = simResult.expected;
        const summary = describeScenario(resolved);
        const isClear = e.waves != null || e.clearTurns != null;
        const effectiveResolved = isClear || resolved.objective !== 'clear' ? resolved : { ...resolved, kind: 'fallback-dummy' as const, objective: 'dummy' as const };
        const summaryText = describeScenario(effectiveResolved);
        const wavesTotal = isClear ? (e.waves ?? 1) : 0;
        const wavesCleared = isClear ? (e.wavesCleared ?? (e.clearTurns != null ? wavesTotal : 0)) : 0;
        const clearTurns = e.clearTurns ?? e.ttkTurns;
        const baselineNames = [
          simOptions.baseline?.guildBonuses ? 'Guild bonuses' : null,
          simOptions.baseline?.mastery ? 'Max Mastery' : null,
          simOptions.baseline?.knowledge ? 'Knowledge rank C' : null,
          simOptions.baseline?.personality ? 'Optimal Personality' : null,
        ].filter(Boolean).join(', ') || 'Neutral baselines';
        const objectiveMode = normalizeObjectiveMode(effectiveResolved.objectiveMode ?? simOptions.objective);
        const objectiveText = effectiveResolved.objective === 'dummy'
          ? 'training dummy (no enemy turns)'
          : objectiveLabel(objectiveMode, effectiveResolved.survivalTurns ?? simOptions.survivalTurns);
        const instabilityMeta = resolveInstabilityMetadata(simOptions.instability ?? 0);
        const difficultyText = describeDifficultySetting(simOptions.difficulty ?? 0);
        const gearText = simOptions.gearMode === 'max'
          ? 'max gear'
          : 'benchmark gear (T50 normal Artifact with all stat/trick slots, max Spell Gems, no Relics/cards/Guilds/Nether)';
        const strip = [
          `Scenario: ${summaryText.label} (${effectiveResolved.kind})`,
          `Objective: ${objectiveText}${isClear ? ` (clear all ${wavesTotal} wave${wavesTotal === 1 ? '' : 's'})` : ''}`,
          `Horizon: ${simOptions.horizon} turns`,
          `Gear: ${gearText}`,
          `Baselines: ${baselineNames}`,
          `Ally Lv ${effectiveResolved.allyLevel} vs Enemy Lv ${effectiveResolved.enemyLevel}`,
          `RD ${effectiveResolved.realmDepth}`,
          `Difficulty: ${difficultyText}`,
          `Realm Instability: ${instabilityMeta.level === 0 ? '0 / 5 (Off)' : `${instabilityMeta.level} / 5`}`,
          `Captured: ${generated}`,
        ];
        lines.push('## Simulator summary', '');
        lines.push(`- ${strip.map((x) => `**${x.split(':')[0]}:** ${x.slice(x.indexOf(':') + 1).trim()}`).join(' · ')}`, '');
        if (instabilityMeta.level > 0) {
          lines.push(`- **Instability modeling:** ${esc(instabilityMeta.summary)}`, '');
        }
        if (isClear) {
          lines.push(`- **Damage to clear:** ${num(e.totalDamage)} (bounds ${num(simResult.worst.totalDamage)} – ${num(simResult.best.totalDamage)} · target HP ${num(e.targetHp)} / total ${num(e.encounterHp ?? e.targetHp)})`);
          lines.push(`- **Turns to clear:** ${clearTurns != null ? `${clearTurns} turn${clearTurns === 1 ? '' : 's'}` : 'Not cleared in horizon'} (${wavesCleared}/${wavesTotal} wave${wavesTotal === 1 ? '' : 's'} cleared · ${num(e.enemyHpRemainingPct)}% enemy HP left)`);
        } else {
          lines.push(`- **Expected damage:** ${num(e.totalDamage)} (bounds ${num(simResult.worst.totalDamage)} – ${num(simResult.best.totalDamage)})`);
          lines.push(`- **Time to kill:** ${e.ttkTurns != null ? `${e.ttkTurns} turn${e.ttkTurns === 1 ? '' : 's'}` : 'Not in horizon'} · target HP ${num(e.targetHp)}`);
        }
        lines.push(`- **Team HP left:** ${e.teamHpRemainingPct}% · took ${num(e.damageTaken)} · ${e.deaths} death${e.deaths === 1 ? '' : 's'}`);
        lines.push(`- **Consistency:** ${Math.round((simResult.worst.totalDamage / Math.max(1, e.totalDamage)) * 100)}% floor vs expected`);
        lines.push(`- **Modeled coverage:** ${simResult.coverage?.pct ?? 0}% (${simResult.coverage?.modeled ?? 0}/${simResult.coverage?.total ?? 0} effects)`, '');
        const breakdown = Array.isArray(e.breakdown) ? e.breakdown.slice(0, 8) : [];
        if (breakdown.length) {
          lines.push('### Damage by source', '');
          for (const b of breakdown) lines.push(`- **${esc(b.source)}** — ${num(b.amount)} · ${b.pct}%`);
          lines.push('');
        }
        if (Array.isArray(e.perTurn) && e.perTurn.length) {
          lines.push('### Per-turn results', '');
          lines.push(`| Turn |${wavesTotal > 1 ? ' Wave |' : ''} Damage | Damage taken | Enemy HP | Team HP |`, `|---|${wavesTotal > 1 ? '---|' : ''}---|---|---|---|`);
          e.perTurn.forEach((pt, idx) => {
            const wave = wavesTotal > 1 ? ` W${idx + 1} |` : '';
            lines.push(`| ${pt.turn} |${wave} ${num(pt.damage)} | ${num(pt.damageTaken)} | ${pt.enemyHpRemainingPct}% | ${pt.teamHpRemainingPct}% |`);
          });
          lines.push('');
        }
        const assumptions = buildPlaybookAssumptions(simResult);
        const coverageMode = config.detail.coverage;
        const writeCoverage = () => {
          const ignored = simResult.coverage?.ignored ?? [];
          lines.push(coverageMode === 'brief' ? '### Coverage' : '### Coverage & unmodeled', '');
          if (coverageMode === 'brief') {
            lines.push(`- **Player effects:** ${simResult.coverage?.modeled ?? 0}/${simResult.coverage?.total ?? 0} modeled (${simResult.coverage?.pct ?? 0}%)${ignored.length ? ` · unmodeled: ${esc(ignored.slice(0, 6).join(', '))}${ignored.length > 6 ? ` (+${ignored.length - 6} more)` : ''}` : ''}`);
            const enemyCov = simResult.enemyCoverage;
            if (enemyCov && (enemyCov.total > 0 || enemyCov.ignored.length > 0)) {
              lines.push(`- **Enemy effects:** ${enemyCov.pct}% modeled (${enemyCov.modeled}/${enemyCov.total})${enemyCov.ignored.length ? ` · unmodeled: ${esc(enemyCov.ignored.slice(0, 4).join(', '))}${enemyCov.ignored.length > 4 ? ` (+${enemyCov.ignored.length - 4} more)` : ''}` : ''}`);
            }
            if (resolved.warnings.length || assumptions.warnings.length) {
              lines.push(`- **Scenario warnings:** ${esc([...new Set([...resolved.warnings, ...assumptions.warnings])].slice(0, 3).join(' · '))}`);
            }
          } else {
            lines.push(`- **Player effects:** ${simResult.coverage?.modeled ?? 0}/${simResult.coverage?.total ?? 0} modeled (${simResult.coverage?.pct ?? 0}%)${ignored.length ? ` · unmodeled: ${esc(ignored.join(', '))}` : ''}`);
            const enemyCov = simResult.enemyCoverage;
            if (enemyCov) {
              lines.push(`- **Enemy effects:** ${enemyCov.pct}% modeled (${enemyCov.modeled}/${enemyCov.total})${enemyCov.ignored.length ? ` · unmodeled: ${esc(enemyCov.ignored.join(', '))}` : ''}`);
            }
            const warnings = [...new Set([...resolved.warnings, ...assumptions.warnings])];
            if (warnings.length) for (const w of warnings) lines.push(`- **Scenario warning:** ${esc(w)}`);
            const unmodeled = [...new Set([...resolved.unmodeled, ...assumptions.unmodeled])];
            if (unmodeled.length) for (const u of unmodeled) lines.push(`- **Scenario unmodeled:** ${esc(u)}`);
          }
          lines.push('');
        };
        writeCoverage();
        if (config.assumptions === 'summary') {
          lines.push('### Modeled formulas & assumptions (summary)', '');
          for (const line of assumptions.summary) lines.push(`- ${esc(line)}`);
          lines.push('');
        } else if (config.assumptions === 'full') {
          lines.push('### Modeled formulas & assumptions (full appendix)', '');
          for (const category of assumptions.full) {
            lines.push(`#### ${esc(category.label)}`, '');
            for (const entry of category.entries) {
              const conf = ASSUMPTION_CONFIDENCE_LABELS[entry.confidence] ?? neutralizeWording(titleCase(entry.confidence));
              lines.push(`- **${esc(entry.headline || entry.text)}**${entry.headline && entry.headline !== entry.text ? ` — ${esc(entry.text)}` : ''} _(${esc(conf)}; ${esc(entry.source)})_`);
            }
            lines.push('');
          }
          if (assumptions.extras.length) {
            lines.push('#### Additional simulation notes', '');
            for (const line of assumptions.extras) lines.push(`- ${esc(line)}`);
            lines.push('');
          }
        }
        if (config.detail.turnLog && Array.isArray(e.log) && e.log.length > 0) {
          lines.push('### Full turn log', '');
          for (const line of e.log) lines.push(`- ${esc(line)}`);
          lines.push('');
        }
      }
    }
  }

  if (legacyFull && !summaryOverviewWritten) {
    writeSummaryAndOverview();
  }

  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd()}\n`;
}

// ---------------------------------------------------------------------------
// Browser downloads
// ---------------------------------------------------------------------------

export function downloadText(filename: string, text: string, mime = 'text/plain'): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function buildSlug(build: Pick<Build, 'name'>): string {
  return build.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'siralim-build';
}

export interface DownloadJsonOptions {
  /** Include the current Playbook config + snapshot metadata in a `.playbook.json` envelope. */
  includeConfig?: boolean;
  config?: PlaybookConfig;
  snapshotMeta?: unknown;
}

export interface PlaybookJsonExport {
  format: 'siralim-atlas-playbook-json';
  version: 1;
  exportedAt: string;
  snapshot: unknown;
  playbookConfig: PlaybookConfig;
  build: Build;
}

export function buildPlaybookJsonPayload(
  build: Build,
  config: PlaybookConfig,
  snapshotMeta?: unknown,
  exportedAt = new Date().toISOString(),
): PlaybookJsonExport {
  return {
    format: 'siralim-atlas-playbook-json',
    version: 1,
    exportedAt,
    snapshot: snapshotMeta ?? null,
    playbookConfig: config,
    build,
  };
}

/** Download the build as `.atlas.json`, or a Playbook JSON envelope with optional config. */
export function downloadBuildJson(build: Build, options?: DownloadJsonOptions): void {
  const slug = buildSlug(build);
  if (options?.includeConfig && options.config) {
    const payload = buildPlaybookJsonPayload(build, options.config, options.snapshotMeta);
    downloadText(`${slug}.playbook.json`, JSON.stringify(payload, null, 2), 'application/json');
    return;
  }
  downloadText(`${slug}.atlas.json`, JSON.stringify(build, null, 2), 'application/json');
}

/** Download the Playbook Markdown export. */
export function downloadPlaybookMarkdown(build: Pick<Build, 'name'>, markdown: string): void {
  downloadText(`${buildSlug(build)}.playbook.md`, markdown, 'text/markdown;charset=utf-8');
}

/** Download a self-contained standalone Playbook HTML document. */
export function downloadPlaybookHtml(build: Pick<Build, 'name'>, html: string): void {
  downloadText(`${buildSlug(build)}.playbook.html`, html, 'text/html;charset=utf-8');
}
