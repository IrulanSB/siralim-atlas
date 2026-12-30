import type {
  AppData, DataIndexes, PartySlot,
} from '../../lib/types';
import type { SourceEntry } from '../../lib/sourceLabels';
import type { TraitSlotKind } from './types';

export { claimsSourceLabel } from '../../lib/sourceLabels';
export type { SourceEntry } from '../../lib/sourceLabels';

function joinBits(bits: (string | undefined | false)[]): string | undefined {
  const out = bits.filter((b): b is string => !!b && b.trim().length > 0);
  return out.length ? out.join(' · ') : undefined;
}

function materialNameOf(name: string | null | undefined): string {
  return name && name.trim() ? name : 'not documented';
}

/** Filter collected slot source groups down to what a scoped hover card describes. */
export function scopeSourceEntries(entries: SourceEntry[], kind: TraitSlotKind | null): SourceEntry[] {
  if (kind === null) return entries;
  if (kind === 'innate') return entries.filter((e) => e.key === 'creature' || e.key === 'trait-innate');
  if (kind === 'fused') return entries.filter((e) => e.key === 'fusion' || e.key === 'trait-fused');
  return entries.filter((e) => (
    e.key === 'artifact-trait'
    || e.key === 'artifact-spell'
    || e.key.startsWith('stat-')
    || e.key.startsWith('trick-')
  ));
}

/**
 * Collects the source claims of every selected piece in one slot, in editor order:
 * creature → traits → artifact slots → Nether Stone → Spell Gems.
 * Rendered inside scoped hover cards, picker tooltips and the Inspector slot chip.
 */
export function buildSlotSourceEntries(slot: PartySlot, data: AppData, index: DataIndexes): SourceEntry[] {
  const out: SourceEntry[] = [];

  if (slot.creatureId) {
    const creature = index.creatureById.get(slot.creatureId);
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
    } else {
      out.push({
        key: 'creature',
        role: 'Creature',
        title: 'Unknown creature',
        subtitle: 'Not in this data snapshot',
        claims: [],
      });
    }
  }

  if (slot.fusionId) {
    const fusion = index.creatureById.get(slot.fusionId);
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
    } else {
      out.push({
        key: 'fusion',
        role: 'Fusion partner',
        title: 'Unknown fusion partner',
        subtitle: 'Not in this data snapshot',
        claims: [],
      });
    }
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
