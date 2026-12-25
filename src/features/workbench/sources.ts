import type {
  AppData, DataIndexes, GemProp, PartySlot, SourceClaim, Spell, Trait,
} from '../../lib/types';
import { evidenceKind } from '../../lib/sourceLabels';
import type { SourceLabel } from '../../lib/sourceLabels';
import type { SourceFocus } from './types';

/** Visible source label (Game / Wiki / Game + Wiki / Unknown) summarized from claims. */
export function claimsSourceLabel(claims: SourceClaim[] | null | undefined): SourceLabel {
  let game = false;
  let wiki = false;
  for (const claim of claims ?? []) {
    const input = claim.evidence && claim.evidence !== 'none' ? claim.evidence : claim.confidence;
    const kind = evidenceKind(input);
    if (kind === 'game') game = true;
    else if (kind === 'wiki') wiki = true;
    else if (kind === 'both') {
      game = true;
      wiki = true;
    }
  }
  if (game && wiki) return 'Game + Wiki';
  if (game) return 'Game';
  if (wiki) return 'Wiki';
  return 'Unknown';
}

/** One collected source group in the Sources tab. */
export interface SourceEntry {
  key: string;
  /** Short label for where this piece sits, e.g. "Innate trait", "Gem 2 · property 1". */
  role: string;
  title: string;
  subtitle?: string;
  claims: SourceClaim[];
}

function joinBits(bits: (string | undefined | false)[]): string | undefined {
  const out = bits.filter((b): b is string => !!b && b.trim().length > 0);
  return out.length ? out.join(' · ') : undefined;
}

function materialNameOf(name: string | null | undefined): string {
  return name && name.trim() ? name : 'not documented';
}

export function traitFocus(
  role: string,
  trait: Trait | null | undefined,
  fallback: { name: string; materialName?: string; creature?: string; claims?: SourceClaim[] },
): SourceFocus {
  const material = trait?.materialName || fallback.materialName || '';
  const creature = trait?.creature || fallback.creature || '';
  return {
    title: trait?.name || fallback.name || 'Trait',
    subtitle: joinBits([role, material ? `material: ${material}` : undefined, creature]),
    claims: trait ? trait.acquisition ?? [] : fallback.claims ?? [],
  };
}

export function spellFocus(role: string, spell: Spell, extra?: string): SourceFocus {
  return {
    title: spell.name,
    subtitle: joinBits([role, `${spell.klass || 'Unknown class'} · ${spell.charges ?? '?'} charges`, extra]),
    claims: spell.acquisition ?? [],
  };
}

export function propFocus(role: string, prop: GemProp): SourceFocus {
  return {
    title: prop.name,
    subtitle: joinBits([role, `material: ${materialNameOf(prop.materialName)}`, prop.god || undefined]),
    claims: prop.acquisition ?? [],
  };
}

/**
 * Collects the source claims of every selected piece in one slot, in editor order:
 * creature → traits → artifact slots → Nether Stone → Spell Gems.
 * The Sources tab renders these as compact collapsible groups.
 */
export function buildSlotSourceEntries(slot: PartySlot, data: AppData, index: DataIndexes): SourceEntry[] {
  const out: SourceEntry[] = [];

  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) : undefined;
  if (creature) {
    const familyLine = creature.family === creature.race ? creature.family : `${creature.family} · ${creature.race}`;
    out.push({
      key: 'creature',
      role: 'Creature',
      title: creature.name,
      subtitle: joinBits([creature.klass || undefined, familyLine]),
      claims: creature.acquisition ?? [],
    });
    const trait = index.traitById.get(creature.traitId);
    out.push({
      key: 'trait-innate',
      role: 'Innate trait',
      title: trait?.name || creature.traitName || 'Innate trait',
      subtitle: trait ? `Material: ${materialNameOf(trait.materialName)}` : undefined,
      claims: trait?.acquisition ?? [],
    });
  }

  const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) : undefined;
  if (fusion) {
    const familyLine = fusion.family === fusion.race ? fusion.family : `${fusion.family} · ${fusion.race}`;
    out.push({
      key: 'fusion',
      role: 'Fusion partner',
      title: fusion.name,
      subtitle: joinBits([fusion.klass || undefined, familyLine]),
      claims: fusion.acquisition ?? [],
    });
    const trait = index.traitById.get(fusion.traitId);
    out.push({
      key: 'trait-fused',
      role: 'Fused trait',
      title: trait?.name || fusion.traitName || 'Fused trait',
      subtitle: trait ? `Material: ${materialNameOf(trait.materialName)}` : undefined,
      claims: trait?.acquisition ?? [],
    });
  }

  // Artifact fields follow the canonical order: Stat Slots 1..n -> Trick Slots -> Trait Slot -> Spell Slot -> Nether.
  const statLabels = data.rules.artifactSlots.filter((r) => r.type === 'stat').map((r) => r.label);
  slot.artifact.statSlots.forEach((modId, i) => {
    if (!modId) return;
    const mod = index.artModById.get(modId);
    out.push({
      key: `stat-${i}`,
      role: statLabels[i] ?? `Stat Slot ${i + 1}`,
      title: mod?.name ?? 'Unknown material',
      subtitle: mod
        ? joinBits([mod.materialName, mod.stats.length ? mod.stats.join(' / ') : undefined])
        : 'Not in this data snapshot',
      claims: mod?.acquisition ?? [],
    });
  });

  const trickLabels = data.rules.artifactSlots.filter((r) => r.type === 'trick').map((r) => r.label);
  slot.artifact.trickSlots.forEach((modId, i) => {
    if (!modId) return;
    const mod = index.artModById.get(modId);
    out.push({
      key: `trick-${i}`,
      role: trickLabels[i] ?? `Trick Slot ${i + 1}`,
      title: mod?.name ?? 'Unknown material',
      subtitle: mod ? `Material: ${materialNameOf(mod.materialName)}` : 'Not in this data snapshot',
      claims: mod?.acquisition ?? [],
    });
  });

  if (slot.artifactTraitId) {
    const trait = index.traitById.get(slot.artifactTraitId);
    out.push({
      key: 'artifact-trait',
      role: 'Artifact Trait Slot',
      title: trait?.name ?? 'Unknown trait',
      subtitle: trait ? `Material: ${materialNameOf(trait.materialName)}` : 'Not in this data snapshot',
      claims: trait?.acquisition ?? [],
    });
  }

  if (slot.artifact.spellSlotId) {
    const spell = index.spellById.get(slot.artifact.spellSlotId);
    out.push({
      key: 'artifact-spell',
      role: 'Artifact Spell Slot',
      title: spell?.name ?? 'Unknown spell',
      subtitle: spell ? `${spell.klass || 'Unknown class'} · ${spell.charges ?? '?'} charges` : 'Not in this data snapshot',
      claims: spell?.acquisition ?? [],
    });
  }

  if (slot.nether.enabled) {
    slot.nether.traitIds.forEach((traitId, i) => {
      if (!traitId) return;
      const trait = index.traitById.get(traitId);
      out.push({
        key: `nether-trait-${i}`,
        role: `Nether Stone · trait ${i + 1}`,
        title: trait?.name ?? 'Unknown trait',
        subtitle: trait ? `Material: ${materialNameOf(trait.materialName)} · random roll` : 'Not in this data snapshot',
        claims: trait?.acquisition ?? [],
      });
    });
    slot.nether.spellIds.forEach((spellId, i) => {
      if (!spellId) return;
      const spell = index.spellById.get(spellId);
      out.push({
        key: `nether-spell-${i}`,
        role: `Nether Stone · spell ${i + 1}`,
        title: spell?.name ?? 'Unknown spell',
        subtitle: spell ? `${spell.klass || 'Unknown class'} · ${spell.charges ?? '?'} charges · random trigger` : 'Not in this data snapshot',
        claims: spell?.acquisition ?? [],
      });
    });
  }

  slot.gems.forEach((gem, gi) => {
    if (gem.spellId) {
      const spell = index.spellById.get(gem.spellId);
      out.push({
        key: `gem-${gi}-spell`,
        role: `Gem ${gi + 1} · spell`,
        title: spell?.name ?? 'Unknown spell',
        subtitle: spell ? `${spell.klass || 'Unknown class'} · ${spell.charges ?? '?'} charges` : 'Not in this data snapshot',
        claims: spell?.acquisition ?? [],
      });
    }
    gem.propertyIds.forEach((propId, pi) => {
      if (!propId) return;
      const prop = index.gemPropById.get(propId);
      out.push({
        key: `gem-${gi}-prop-${pi}`,
        role: `Gem ${gi + 1} · property ${pi + 1}`,
        title: prop?.name ?? 'Unknown property',
        subtitle: prop ? `Material: ${materialNameOf(prop.materialName)}${prop.god ? ` · ${prop.god}` : ''}` : 'Not in this data snapshot',
        claims: prop?.acquisition ?? [],
      });
    });
  });

  return out;
}
