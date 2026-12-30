import type { AppData, DataIndexes, PartySlot } from '../../lib/types';
import { formatNumber } from '../../lib/format';
import { personalityEffectText, personalityRuleOf } from '../../lib/personality';
import { buildSlotSourceEntries, scopeSourceEntries, type SourceEntry } from './sources';
import type { TraitSlotKind } from './types';

/** Scoped rows rendered inside a roster PeekCard (full slot or one trait/gear kind). */
export interface PeekStatRow {
  key: 'health' | 'attack' | 'intelligence' | 'defense' | 'speed' | 'total';
  label: string;
  value: number;
}

export interface PeekStatsSection {
  type: 'stats';
  stats: PeekStatRow[];
}

export interface PeekPersonalitySection {
  type: 'personality';
  kicker: string;
  name: string;
  effect: string | null;
}

export interface PeekTraitSection {
  type: 'trait';
  kicker: string;
  name: string;
  doesNotStack: boolean;
  text: string;
}

export interface PeekArtifactSection {
  type: 'artifact';
  kicker: string | null;
  name: string | null;
  statMods: string[];
  trickMods: string[];
  trait: { name: string; doesNotStack: boolean; text: string } | null;
  spell: string | null;
}

export interface PeekNetherSection {
  type: 'nether';
  kicker: string;
  name: string;
  lines: string[];
  note: string | null;
}

export interface PeekGemsSection {
  type: 'gems';
  kicker: string;
  lines: { spell: string; tier: number; props: string }[];
}

export interface PeekNotesSection {
  type: 'notes';
  kicker: string;
  text: string;
}

export type PeekSection =
  | PeekStatsSection
  | PeekPersonalitySection
  | PeekTraitSection
  | PeekArtifactSection
  | PeekNetherSection
  | PeekGemsSection
  | PeekNotesSection;

export interface PeekCardModel {
  kind: TraitSlotKind | null;
  kicker: string;
  name: string;
  meta?: string;
  sections: PeekSection[];
  /** Scoped source groups for exactly what this card describes. */
  sources: SourceEntry[];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function statRows(stats: { health: number; attack: number; intelligence: number; defense: number; speed: number; total: number } | null | undefined): PeekStatRow[] | null {
  if (!stats) return null;
  return [
    { key: 'health', label: 'HP', value: stats.health },
    { key: 'attack', label: 'ATK', value: stats.attack },
    { key: 'intelligence', label: 'INT', value: stats.intelligence },
    { key: 'defense', label: 'DEF', value: stats.defense },
    { key: 'speed', label: 'SPD', value: stats.speed },
    { key: 'total', label: 'Total', value: stats.total },
  ];
}

function creatureMeta(creature: {
  klass: string;
  family: string;
  race: string;
  realmDepth?: number | null;
} | null): string | undefined {
  if (!creature) return undefined;
  const parts = [creature.klass, creature.family];
  if (creature.race !== creature.family) parts.push(creature.race);
  if (creature.realmDepth != null) parts.push(`RD ${creature.realmDepth}`);
  return parts.join(' · ');
}

const MISSING_TRAIT_TEXT = 'Trait text is not documented in this snapshot.';

/**
 * Build the roster PeekCard display model for the hovered target.
 * Each surface is scoped to what was hovered: the creature block shows the full slot
 * summary; trait tiles show only that creature's/property's info.
 */
export function buildPeekCardModel(
  slot: PartySlot,
  slotIndex: number,
  kind: TraitSlotKind | null,
  data: AppData,
  index: DataIndexes,
): PeekCardModel {
  const number = pad2(slotIndex + 1);
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const hasFusion = !!creature && !!fusion && fusion.id !== creature.id;
  const innate = creature ? index.traitById.get(creature.traitId) ?? null : null;
  const fused = hasFusion && fusion ? index.traitById.get(fusion.traitId) ?? null : null;
  const artTrait = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
  const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) ?? null : null;
  const statMods = slot.artifact.statSlots
    .map((id, i) => (id ? `Stat ${i + 1}: ${index.artModById.get(id)?.name ?? id}` : null))
    .filter(Boolean) as string[];
  const trickMods = slot.artifact.trickSlots
    .map((id, i) => (id ? `Trick ${i + 1}: ${index.artModById.get(id)?.name ?? id}` : null))
    .filter(Boolean) as string[];
  const artSpell = slot.artifact.spellSlotId ? index.spellById.get(slot.artifact.spellSlotId) ?? null : null;
  const allSources = buildSlotSourceEntries(slot, data, index);
  const gemLines = slot.gems.map((g) => {
    const spell = g.spellId ? index.spellById.get(g.spellId) ?? null : null;
    const props = g.propertyIds.filter(Boolean).map((pid) => index.gemPropById.get(pid!)?.name ?? pid).join(', ');
    return { spell: spell?.name ?? null, tier: g.tier, props };
  }).filter((g): g is { spell: string; tier: number; props: string } => !!g.spell);
  const netherTraitNames = slot.nether.traitIds.filter(Boolean).map((id) => index.traitById.get(id!)?.name ?? 'Unknown trait');
  const netherSpellNames = slot.nether.spellIds.filter(Boolean).map((id) => index.spellById.get(id!)?.name ?? 'Unknown spell');
  const netherNote = slot.nether.note?.trim() ?? '';
  const showNether = slot.nether.enabled || netherTraitNames.length > 0 || netherSpellNames.length > 0 || !!netherNote;
  const artConfigured = !!(artType || artTrait || statMods.length > 0 || trickMods.length > 0 || artSpell);
  const personalityRule = personalityRuleOf(data, slot.personality);
  const personalitySection = (): PeekPersonalitySection => ({
    type: 'personality',
    kicker: 'Personality',
    name: personalityRule ? personalityRule.name : 'Unset',
    effect: personalityRule ? personalityEffectText(personalityRule) : null,
  });
  const artifactSection = (kicker: string | null, name: string | null): PeekArtifactSection => ({
    type: 'artifact',
    kicker,
    name,
    statMods,
    trickMods,
    trait: artTrait ? {
      name: artTrait.name,
      doesNotStack: !!artTrait.doesNotStack,
      text: artTrait.text || MISSING_TRAIT_TEXT,
    } : null,
    spell: artSpell?.name ?? null,
  });

  if (kind === 'innate') {
    if (!creature) {
      return {
        kind,
        kicker: `Slot ${number}`,
        name: slot.creatureId ? 'Unknown creature' : 'No creature',
        meta: slot.creatureId ? 'Not in this data snapshot' : undefined,
        sections: [],
        sources: slot.creatureId ? scopeSourceEntries(allSources, 'innate') : [],
      };
    }
    const stats = statRows(creature.baseStats);
    return {
      kind,
      kicker: `Slot ${number}`,
      name: creature.name,
      meta: creatureMeta(creature),
      sections: [
        ...(stats ? [{ type: 'stats' as const, stats }] : []),
        personalitySection(),
        {
          type: 'trait',
          kicker: 'Innate trait',
          name: innate?.name ?? creature.traitName ?? 'Innate trait',
          doesNotStack: !!innate?.doesNotStack,
          text: innate?.text || MISSING_TRAIT_TEXT,
        },
      ],
      sources: scopeSourceEntries(allSources, 'innate'),
    };
  }

  if (kind === 'fused') {
    if (!hasFusion || !fusion) {
      return {
        kind,
        kicker: 'Fused creature',
        name: 'No fusion partner',
        sections: [],
        sources: slot.fusionId && !fusion ? scopeSourceEntries(allSources, 'fused') : [],
      };
    }
    const stats = statRows(fusion.baseStats);
    return {
      kind,
      kicker: 'Fused creature',
      name: fusion.name,
      meta: creatureMeta(fusion),
      sections: [
        ...(stats ? [{ type: 'stats' as const, stats }] : []),
        {
          type: 'trait',
          kicker: 'Fused trait',
          name: fused?.name ?? fusion.traitName ?? 'Fused trait',
          doesNotStack: !!fused?.doesNotStack,
          text: fused?.text || MISSING_TRAIT_TEXT,
        },
      ],
      sources: scopeSourceEntries(allSources, 'fused'),
    };
  }

  if (kind === 'artifact') {
    if (!artConfigured) {
      return {
        kind,
        kicker: `Artifact · Slot ${number}`,
        name: 'No Artifact planned',
        sections: [],
        sources: scopeSourceEntries(allSources, 'artifact'),
      };
    }
    return {
      kind,
      kicker: `Artifact · Slot ${number}`,
      name: artType
        ? `${artType.name} · Tier ${slot.artifact.tier}${slot.artifact.extraUpgrade ? ' + post-50' : ''}`
        : 'Artifact',
      meta: creature?.name,
      sections: [artifactSection(null, null)],
      sources: scopeSourceEntries(allSources, 'artifact'),
    };
  }

  // Full slot card (creature block hover).
  const name = creature?.name ?? (slot.creatureId ? 'Unknown creature' : 'Empty slot');
  const sections: PeekSection[] = [];
  if (creature) {
    const stats = statRows(creature.baseStats);
    if (stats) sections.push({ type: 'stats', stats });
    sections.push(personalitySection());
    sections.push({
      type: 'trait',
      kicker: 'Innate trait',
      name: innate?.name ?? creature.traitName ?? 'Innate trait',
      doesNotStack: !!innate?.doesNotStack,
      text: innate?.text || MISSING_TRAIT_TEXT,
    });
  }
  if (hasFusion && fusion) {
    sections.push({
      type: 'trait',
      kicker: `Fused trait · via ${fusion.name}`,
      name: fused?.name ?? fusion.traitName ?? 'Fused trait',
      doesNotStack: !!fused?.doesNotStack,
      text: fused?.text || MISSING_TRAIT_TEXT,
    });
  }
  if (artConfigured) {
    const artName = artType
      ? `${artType.name} · Tier ${slot.artifact.tier}${slot.artifact.extraUpgrade ? ' + post-50' : ''}`
      : 'Artifact';
    sections.push(artifactSection('Artifact', artName));
  }
  if (showNether) {
    const lines: string[] = [];
    if (netherTraitNames.length > 0 || netherSpellNames.length > 0) {
      const parts: string[] = [];
      if (netherTraitNames.length > 0) parts.push(`Traits: ${netherTraitNames.join(', ')}`);
      if (netherSpellNames.length > 0) parts.push(`Spells: ${netherSpellNames.join(', ')}`);
      lines.push(parts.join(' · '));
    }
    sections.push({
      type: 'nether',
      kicker: 'Nether stone',
      name: slot.nether.enabled
        ? `On · rarity ${formatNumber(slot.nether.rarity)} · +${slot.nether.extraGemSlots} gem slot${slot.nether.extraGemSlots === 1 ? '' : 's'}`
        : 'Off · planned entries kept',
      lines,
      note: netherNote || null,
    });
  }
  if (gemLines.length > 0) {
    sections.push({ type: 'gems', kicker: 'Spell Gems', lines: gemLines });
  }
  if (slot.notes.trim()) {
    sections.push({ type: 'notes', kicker: 'Slot notes', text: slot.notes.trim() });
  }
  return {
    kind: null,
    kicker: `Slot ${number}`,
    name,
    meta: creatureMeta(creature),
    sections,
    sources: allSources,
  };
}
