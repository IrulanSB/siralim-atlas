import type {
  AppData, Build, DataIndexes, Guild, PartySlot, Perk, SourceClaim, SourceRegistryEntry, ValidationIssue,
} from '../../lib/types';
import {
  activePerkPoints,
  anointmentCap,
  artifactCost,
  fusedTraitId,
  gemSlotCount,
  isRoyalPerkActive,
  primaryTraitId,
  relicCostTotal,
  specPerks,
  summarizeIssues,
  traitRefsForSlot,
} from '../../lib/build';
import { CONFIDENCE_LABEL, EVIDENCE_KINDS, formatDateTime, titleCase } from '../../lib/format';

/** Community reference for Guild structure (no per-record source claims exist in the data). */
export const GUILD_WIKI_URL = 'https://siralimultimate.wiki.gg/wiki/Guilds';
export const GUILD_WIKI_LABEL = 'Siralim Ultimate Wiki — Guilds (community)';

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

/** Community attribution claim for Guild targets (the data has no `acquisition` array for Guilds). */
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

  // Creature
  if (slot.creatureId) {
    const creature = index.creatureById.get(slot.creatureId);
    if (creature) push(`creature:${creature.id}`, `Creature — ${creature.name}`, creature.acquisition);
    else push(`creature-missing:${slot.creatureId}`, 'Creature — unknown entry', []);
  }

  // Fusion partner
  if (slot.fusionId) {
    const partner = index.creatureById.get(slot.fusionId);
    if (partner) push(`fusion:${partner.id}`, `Fusion partner — ${partner.name}`, partner.acquisition);
    else push(`fusion-missing:${slot.fusionId}`, 'Fusion partner — unknown entry', []);
  }

  // Traits: innate, fused, artifact trait, nether traits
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

  // Artifact materials (stat + trick slots)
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

  // Artifact Spell Slot spell
  if (slot.artifact.spellSlotId) {
    const spell = index.spellById.get(slot.artifact.spellSlotId);
    if (spell) push(`artifact-spell:${spell.id}`, `Artifact Spell Slot — ${spell.name}`, spell.acquisition);
    else push(`artifact-spell-missing:${slot.artifact.spellSlotId}`, 'Artifact Spell Slot — unknown entry', []);
  }

  // Nether Stone blueprint spell references
  const seenNetherSpells = new Set<string>();
  for (const spellId of slot.nether.spellIds) {
    if (!spellId || seenNetherSpells.has(spellId)) continue;
    seenNetherSpells.add(spellId);
    const spell = index.spellById.get(spellId);
    if (spell) push(`nether-spell:${spell.id}`, `Nether Stone spell — ${spell.name}`, spell.acquisition);
    else push(`nether-spell-missing:${spellId}`, 'Nether Stone spell — unknown entry', []);
  }

  // Spell Gem spells + properties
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

  // Specialization
  if (build.specializationId) {
    const spec = index.specById.get(build.specializationId);
    if (spec) push(`spec:${spec.id}`, `Specialization — ${spec.name}`, spec.unlock ?? []);
    else push(`spec-missing:${build.specializationId}`, 'Specialization — unknown entry', []);
  }

  // Purchased perks in the active specialization
  const { ranks } = activePerkPoints(build, data);
  for (const p of specPerks(build, data)) {
    const r = ranks[p.id] ?? 0;
    if (r <= 0) continue;
    push(`perk:${p.id}`, `Perk — ${p.name} (rank ${r}/${p.ranks})`, p.acquisition);
  }

  // Anointments
  const seenAnoint = new Set<string>();
  for (const pid of build.anointments) {
    if (seenAnoint.has(pid)) continue;
    seenAnoint.add(pid);
    const p: Perk | undefined = index.perkById.get(pid);
    if (p) push(`anointment:${p.id}`, `Anointment — ${p.name} (${p.specName})`, p.acquisition);
    else push(`anointment-missing:${pid}`, 'Anointment — unknown entry', []);
  }

  // Relics
  for (const rp of build.relics) {
    if (!rp.relicId) continue;
    const relic = index.relicById.get(rp.relicId);
    if (relic) push(`relic:${relic.id}`, `Relic — ${relic.name}`, relic.acquisition);
    else push(`relic-missing:${rp.relicId}`, 'Relic — unknown entry', []);
  }

  // Card set targets
  for (const [cid, tier] of Object.entries(build.cardTargets)) {
    if (!tier) continue;
    const set = index.cardById.get(cid);
    if (set) push(`cardset:${set.id}`, `Card set — ${set.family} (target Tier ${roman(tier)})`, set.acquisition);
    else push(`cardset-missing:${cid}`, `Card set — unknown entry (target Tier ${roman(tier)})`, []);
  }

  // Guild targets (community wiki attribution; no acquisition array exists)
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

/** Escape characters that would break inline Markdown emphasis/link/bold syntax. */
function esc(value: unknown): string {
  return oneLine(value).replace(/([\\`*\[\]|<>])/g, '\\$1');
}

/** Table cells stay on one line and escape column separators. */
function mdCell(value: unknown): string {
  return oneLine(value).replace(/\|/g, '\\|');
}

function num(n: number): string {
  return Number.isFinite(n) ? n.toLocaleString('en-US') : '—';
}

function evidenceRegistry(data: AppData): SourceRegistryEntry[] {
  return data.meta.sourceRegistry ?? data.rules.sourceRegistry ?? data.rules.meta.sources ?? [];
}

/** Render one source claim as a Markdown bullet. */
export function claimToMarkdown(claim: SourceClaim, data: AppData): string {
  const kind = EVIDENCE_KINDS[claim.kind] ?? titleCase(claim.kind || 'unknown');
  const confidence = CONFIDENCE_LABEL[claim.confidence] ?? claim.confidence ?? 'Unknown';
  const parts: string[] = [];
  const detail = oneLine(claim.detail);
  if (detail) parts.push(detail);
  if (claim.location) parts.push(`Where: ${oneLine(claim.location)}`);
  if (claim.cost) parts.push(`Cost: ${oneLine(claim.cost)}`);
  if (claim.prerequisites) parts.push(`Requires: ${oneLine(claim.prerequisites)}`);
  const entry = claim.evidence ? evidenceRegistry(data).find((s) => s.id === claim.evidence) : undefined;
  if (entry) parts.push(`Evidence: ${oneLine(entry.label)}`);
  else if (claim.evidence && claim.evidence !== 'none') parts.push(`Evidence: ${oneLine(claim.evidence)}`);
  const link = claim.evidenceUrl || entry?.url;
  if (link) parts.push(`Link: ${link}`);
  const label = esc(claim.label || 'Untitled claim');
  return `- **${label}** (${kind}, ${confidence})${parts.length ? ` — ${parts.join(' · ')}` : ''}`;
}

function traitEffectLine(traitId: string | null, index: DataIndexes): string {
  if (!traitId) return 'none';
  const trait = index.traitById.get(traitId);
  if (!trait) return 'unknown trait entry';
  return `${trait.name} — ${oneLine(trait.text)}`;
}

function slotMarkdownLines(slot: PartySlot, slotIndex: number, data: AppData, index: DataIndexes): string[] {
  const out: string[] = [];
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const heading = creature?.name ?? (slot.creatureId ? 'Unknown creature' : 'No creature chosen');
  out.push(`### Slot ${slotIndex + 1} — ${esc(heading)}`, '');

  // Creature
  const secondaryPartner = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  if (creature) {
    const effectiveClass = secondaryPartner?.klass || creature.klass || 'Unknown class';
    const classFromFusion = secondaryPartner && secondaryPartner.klass && secondaryPartner.klass !== creature.klass
      ? `class from fusion with ${secondaryPartner.name}` : null;
    const tags = [
      classFromFusion ? `${effectiveClass} (${classFromFusion})` : effectiveClass,
      creature.race ? `${creature.race} race` : null,
      creature.family ? `${creature.family} family` : null,
      creature.isNew2_0 ? 'New in 2.0' : null,
    ].filter(Boolean);
    out.push(`- **Creature:** ${esc(creature.name)} — ${tags.join(' · ')}`);
    if (creature.hasStats && creature.baseStats) {
      const s = creature.baseStats;
      out.push(`- **Base stats:** ${num(s.health)} health · ${num(s.attack)} attack · ${num(s.intelligence)} intelligence · ${num(s.defense)} defense · ${num(s.speed)} speed · ${num(s.total)} total`);
    } else {
      out.push('- **Base stats:** not documented in this snapshot.');
    }
  } else if (slot.creatureId) {
    out.push(`- **Creature:** unknown entry (id \`${slot.creatureId}\` is not in snapshot ${data.meta.snapshot}).`);
  } else {
    out.push('- **Creature:** no creature chosen.');
  }

  // Fusion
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

  // Traits
  const innateId = primaryTraitId(slot, index);
  out.push(`- **Innate trait:** ${innateId ? traitEffectLine(innateId, index) : 'none'}`);
  if (slot.artifactTraitId) {
    const lock = slot.artifact.tier < 15 ? ' _(Trait Slot unlocks at Artifact tier 15)_' : '';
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

  // Artifact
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
      out.push(`- **Type:** ${esc(artType.name)} — base stat ${oneLine(artType.stat)}; trigger: ${oneLine(artType.trigger)} (${artType.proc}% chance to cast the Spell Slot spell)${art.extraUpgrade ? '; extra post-50 upgrade owned' : ''}`);
    } else {
      out.push(`- **Type:** ${art.typeId ? 'unknown Artifact type entry' : 'no type chosen'}`);
    }
    out.push(`- **Tier:** ${art.tier} / ${data.rules.artifactRules.maxTier}${art.extraUpgrade ? ' + extra upgrade (Nether Slot)' : ''}`);
    out.push(`- **Cost:** ${num(cost.total)} Brimstone total (${num(cost.tierCost)} craft + tier upgrades${cost.extraUpgrade ? ` + ${num(cost.extraUpgrade)} extra upgrade` : ''})`);
    if (art.extraUpgrade && art.tier < 50) out.push('- **Note:** the extra upgrade requires Artifact tier 50.');
    const statTiers = [3, 10, 35];
    art.statSlots.forEach((modId, si) => {
      const label = `Stat Slot ${roman(si + 1)}`;
      if (!modId) { out.push(`- **${label}:** empty`); return; }
      const mod = index.artModById.get(modId);
      const locked = art.tier < statTiers[si] ? ` _(locked until tier ${statTiers[si]})_` : '';
      const modText = mod ? oneLine(mod.text) : '';
      out.push(`- **${label}:** ${mod ? `${esc(mod.name)} — material ${esc(mod.materialName)}${modText ? ` · ${modText}` : ''}` : 'unknown material entry'}${locked}`);
    });
    const trickTiers = [5, 25];
    art.trickSlots.forEach((modId, si) => {
      const label = `Trick Slot ${roman(si + 1)}`;
      if (!modId) { out.push(`- **${label}:** empty`); return; }
      const mod = index.artModById.get(modId);
      const locked = art.tier < trickTiers[si] ? ` _(locked until tier ${trickTiers[si]})_` : '';
      const modText = mod ? oneLine(mod.text) : '';
      out.push(`- **${label}:** ${mod ? `${esc(mod.name)} — material ${esc(mod.materialName)}${modText ? ` · ${modText}` : ''}` : 'unknown material entry'}${locked}`);
    });
    if (slot.artifactTraitId) {
      const locked = art.tier < 15 ? ' _(locked until tier 15)_' : '';
      out.push(`- **Trait Slot:** ${artTrait ? esc(artTrait.name) : 'unknown trait entry'}${locked}`);
    } else {
      out.push('- **Trait Slot:** empty');
    }
    if (art.spellSlotId) {
      const locked = art.tier < 50 ? ' _(locked until tier 50)_' : '';
      out.push(`- **Spell Slot:** ${artSpell ? `${esc(artSpell.name)} (${artSpell.klass || 'Unknown class'} spell${artSpell.charges != null ? `, ${artSpell.charges} charges` : ''}) — ${oneLine(artSpell.text)}` : 'unknown spell entry'}${locked}`);
    } else {
      out.push('- **Spell Slot:** empty');
    }
  }

  // Nether Stone blueprint
  const nether = slot.nether;
  const hasNether = nether.enabled || netherTraitIds.length > 0 || netherSpellIds.length > 0 || nether.extraGemSlots > 0 || !!nether.note.trim();
  if (hasNether) {
    out.push('', `**Nether Stone blueprint** (${nether.enabled ? 'Nether Slot enabled' : 'turn off — slot not enabled'})`, '');
    out.push(`- **Rarity budget:** ${num(nether.rarity)}`);
    out.push(`- **Traits (${netherTraitIds.length}/${data.rules.netherStoneRules.maxTraits}):** ${netherTraitIds.length ? netherTraitIds.map((id) => { const t = index.traitById.get(id); return t ? esc(t.name) : 'unknown trait'; }).join(', ') : 'none'}`);
    out.push(`- **Spells (${netherSpellIds.length}/${data.rules.netherStoneRules.maxSpells}):** ${netherSpellIds.length ? netherSpellIds.map((id) => { const s = index.spellById.get(id); return s ? esc(s.name) : 'unknown spell'; }).join(', ') : 'none'}`);
    out.push(`- **Extra Spell Gem slots:** ${nether.extraGemSlots}`);
    if (nether.note.trim()) out.push(`- **Note:** ${oneLine(nether.note)}`);
  }

  // Spell Gems
  const hasGemContent = slot.gems.some((g) => g.spellId != null || g.tier !== 1 || g.propertyIds.some(Boolean));
  out.push('', `**Spell Gems** (${gemSlotCount(slot, data, index)} slot${gemSlotCount(slot, data, index) === 1 ? '' : 's'} available)`, '');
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

  if (slot.notes.trim()) {
    out.push('', `**Slot notes:** ${oneLine(slot.notes)}`);
  }
  out.push('');
  return out;
}

// ---------------------------------------------------------------------------
// Markdown plan sheet
// ---------------------------------------------------------------------------

export function buildToMarkdown(build: Build, data: AppData, index: DataIndexes, issues: ValidationIssue[]): string {
  const lines: string[] = [];
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const sum = summarizeIssues(issues);
  const generated = formatDateTime(new Date().toISOString());
  const ruleset = oneLine(data.meta.ruleset || 'Siralim Ultimate 2.0');

  lines.push(`# ${esc(build.name || 'Untitled build')}`, '');
  lines.push(`- **Ruleset:** ${ruleset} (2.0 only)`);
  lines.push(`- **Data snapshot:** ${oneLine(data.meta.snapshot)} · game build ${oneLine(data.meta.steamBuildId || 'unknown')}`);
  lines.push(`- **Specialization:** ${spec ? `${esc(spec.name)} (${esc(spec.abbreviation)})${spec.isChallenge ? ' · Challenge' : ''}${spec.isNew2_0 ? ' · New in 2.0' : ''}` : (build.specializationId ? 'unknown entry' : 'none chosen')}`);
  lines.push(`- **Generated:** ${generated}`);
  lines.push(`- **Legality:** ${sum.error} error${sum.error === 1 ? '' : 's'} · ${sum.warning} warning${sum.warning === 1 ? '' : 's'}${sum.info ? ` · ${sum.info} info` : ''}`);
  lines.push('', '> This sheet checks loadout legality and sourcing. It does not calculate damage or prove a build is optimal.', '');

  if (issues.length > 0) {
    lines.push('## Legality checks', '');
    for (const issue of issues) {
      const label = issue.severity === 'error' ? 'Error' : issue.severity === 'warning' ? 'Warning' : 'Info';
      lines.push(`- **${label}:** ${oneLine(issue.message)}`);
    }
    lines.push('');
  }

  // --- Party -----------------------------------------------------------------
  lines.push('## Party', '');
  const filledSlots = build.party.map((slot, i) => ({ slot, i })).filter(({ slot }) => !slotIsEmpty(slot));
  const emptySlots = build.party.map((slot, i) => ({ slot, i })).filter(({ slot }) => slotIsEmpty(slot)).map(({ i }) => i + 1);
  if (filledSlots.length === 0) {
    lines.push('No creatures or gear planned in any of the 6 party slots yet.', '');
  }
  for (const { slot, i } of filledSlots) {
    lines.push(...slotMarkdownLines(slot, i, data, index));
  }
  if (filledSlots.length > 0 && emptySlots.length > 0) {
    lines.push(`_Empty slots (${emptySlots.length} of 6): ${emptySlots.map((n) => `Slot ${n}`).join(', ')}._`, '');
  }

  // --- Team & rules ----------------------------------------------------------
  lines.push('## Team & rules', '');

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

  // Perks
  const perks = specPerks(build, data);
  const { spent, ranks } = activePerkPoints(build, data);
  const selectedPerks = perks.filter((p) => (ranks[p.id] ?? 0) > 0);
  lines.push(`### Perks — ${spec ? esc(spec.name) : 'no specialization'}`, '');
  lines.push(`- **Perk points spent:** ${num(spent)}${spec ? ` across ${perks.length} available ${spec.name} perks` : ''}`);
  lines.push(`- **Rule note:** ${oneLine(data.rules.teamRules.perkPointRule)}`);
  lines.push('');
  if (selectedPerks.length === 0) {
    lines.push(spec ? `No ${spec.name} perks selected.` : 'No specialization chosen, so no perks are active.', '');
  } else {
    lines.push('| Perk | Ranks | Cost | Effect |', '|---|---|---|---|');
    for (const p of selectedPerks) {
      const r = ranks[p.id] ?? 0;
      const flags = [p.ascension ? 'Ascension' : null, p.anointmentEligible ? 'Anointment eligible' : null].filter(Boolean).join('; ');
      lines.push(`| ${mdCell(p.name)}${flags ? ` _(${mdCell(flags)})_` : ''} | ${r} / ${p.ranks} | ${num(p.costPerRank)} × ${r} = ${num(r * p.costPerRank)} | ${mdCell(p.text)} |`);
    }
    lines.push('');
  }

  // Anointments
  const cap = anointmentCap(build, data);
  const ar = data.rules.anointmentRules;
  const capParts = [`base ${ar.baseCap}`];
  if (isRoyalPerkActive(build, data, 'Highborn')) {
    capParts.push(`Highborn +${build.ascensionAllSpecs ? ar.royal.highbornAscensionExtra : ar.royal.highbornExtra}`);
  }
  if (isRoyalPerkActive(build, data, 'Master of All')) capParts.push(`Master of All +${ar.royal.masterOfAllExtra}`);
  lines.push(`### Anointments (${build.anointments.length} / cap ${cap})`, '');
  lines.push(`Cap: ${capParts.join(' + ')} = ${cap}.${spec?.name === 'Royal' && build.ascensionAllSpecs ? ' Royal Highborn ascension mode is on: all other non-challenge specializations are treated as ascended.' : ''}`, '');
  if (build.anointments.length > cap) {
    lines.push(`> **Legality:** ${build.anointments.length} Anointments are equipped, but the cap for this setup is ${cap}.`, '');
  }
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

  // Relics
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
      if (unlocked.length === 0) {
        lines.push(`- **Unlocked rank effects:** none yet — the first unlocks at rank ${rankRows[0]?.rank ?? 10}.`);
      } else {
        lines.push('- **Unlocked rank effects:**');
        for (const rr of unlocked) lines.push(`  - Rank ${rr.rank}: ${oneLine(rr.text)}`);
      }
      if (locked.length > 0) {
        lines.push(`- **Later rank effects:** ${locked.length} locked (ranks ${locked[0].rank}–${locked[locked.length - 1].rank}).`);
      }
      lines.push('');
    }
  }

  // Card targets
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
      lines.push('');
    }
  }

  // Guild targets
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
      lines.push(`- **${esc(guild.name)} (target rank ${rank}):** receptionist ${oneLine(guild.receptionist)} · unlock: ${oneLine(guild.unlock)}`);
    }
    lines.push('');
    lines.push(`_${oneLine(data.reference.guildNotes)}_`, '');
    lines.push(`Guild reference: ${GUILD_WIKI_LABEL} — ${GUILD_WIKI_URL}`, '');
  }

  // Build notes
  if (build.notes.trim()) {
    lines.push('### Build notes', '', build.notes.trim(), '');
  }

  // --- Sources ---------------------------------------------------------------
  lines.push('## Sources', '');
  lines.push('Every selected piece and the claims recorded for it in the 2.0 snapshot. Items with no recorded claim say Unknown rather than guessing.', '');
  const sources = collectSourceItems(build, data, index);
  const writeItems = (items: SourceItem[]) => {
    for (const item of items) {
      lines.push(`### ${esc(item.title)}`, '');
      const claims = dedupeClaims(item.claims);
      if (claims.length === 0) {
        lines.push(`- **Unknown** — ${SNAPSHOT_UNKNOWN}`);
      } else {
        for (const c of claims) lines.push(claimToMarkdown(c, data));
      }
      lines.push('');
    }
  };
  if (sources.party.length === 0) {
    lines.push('_No party items planned yet._', '');
  }
  for (const group of sources.party) {
    lines.push(`**Party — ${group.heading}**`, '');
    writeItems(group.items);
  }
  if (sources.team.length === 0) {
    lines.push('_No team or rules items selected yet._', '');
  } else {
    lines.push('**Team & rules**', '');
    writeItems(sources.team);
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

/** Download the build as a `.atlas.json` file (same filename/format as the home page export). */
export function downloadBuildJson(build: Build): void {
  const slug = build.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'siralim-build';
  downloadText(`${slug}.atlas.json`, JSON.stringify(build, null, 2), 'application/json');
}
