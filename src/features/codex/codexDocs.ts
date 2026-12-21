/* Precomputed search documents for every Codex entry (built once per data load). */
import type { AppData, DataIndexes } from '../../lib/types';
import { prepareDoc, type PreparedDoc } from './codexSearch';
import {
  artifactGroupLabel, artifactModGroup, artifactSlotLabel, claimsText, humanizeTag, orderedSlots,
  SLOT_LONG, tagText, traitOwnerInfo,
} from './codexUtils';

export interface CodexDocs {
  creatures: Map<string, PreparedDoc>;
  traits: Map<string, PreparedDoc>;
  spells: Map<string, PreparedDoc>;
  materials: Map<string, PreparedDoc>;
  gems: Map<string, PreparedDoc>;
  relics: Map<string, PreparedDoc>;
  specs: Map<string, PreparedDoc>;
  perks: Map<string, PreparedDoc>;
  cards: Map<string, PreparedDoc>;
}

function tagWords(tags: Record<string, string[]> | null | undefined): string[] {
  if (!tags) return [];
  return Object.values(tags).flat().map(humanizeTag);
}

function normName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function buildCodexDocs(data: AppData, index: DataIndexes): CodexDocs {
  const isCreature = (name: string) => index.creatureByName.has(normName(name));

  const creatures = new Map<string, PreparedDoc>();
  for (const creature of data.creatures) {
    const trait = index.traitById.get(creature.traitId);
    const slots = orderedSlots(trait?.slots).map((slot) => SLOT_LONG[slot] ?? slot);
    creatures.set(creature.id, prepareDoc({
      title: creature.name,
      body: [
        creature.family,
        creature.klass || 'class not documented',
        creature.traitName,
        trait?.text,
        trait ? tagText(trait.tags) : '',
        trait ? tagWords(trait.tags).join(' ') : '',
        slots.join(' '),
        creature.masteryTrait,
        creature.materialName,
      ],
      meta: [claimsText(creature.acquisition), creature.isNew2_0 ? 'new in 2.0' : ''],
    }));
  }

  const traits = new Map<string, PreparedDoc>();
  for (const trait of data.traits) {
    const owner = traitOwnerInfo(trait.creature, isCreature);
    const slots = orderedSlots(trait.slots).map((slot) => SLOT_LONG[slot] ?? slot);
    traits.set(trait.id, prepareDoc({
      title: trait.name,
      body: [
        trait.text,
        owner.label,
        trait.family,
        trait.class || 'any class',
        trait.materialName,
        slots.join(' '),
        tagWords(trait.tags).join(' '),
      ],
      meta: [
        tagText(trait.tags),
        claimsText(trait.acquisition),
        trait.doesNotStack ? 'no-stack' : '',
        trait.slots.includes('artifact') ? 'artifact trait slot' : '',
      ],
    }));
  }

  const spells = new Map<string, PreparedDoc>();
  for (const spell of data.spells) {
    spells.set(spell.id, prepareDoc({
      title: spell.name,
      body: [spell.text, spell.klass, tagWords(spell.tags).join(' ')],
      meta: [
        tagText(spell.tags),
        claimsText(spell.acquisition),
        spell.isNew2_0 ? 'new in 2.0' : '',
        spell.charges != null ? `${spell.charges} charges` : 'charges not documented',
      ],
    }));
  }

  const materials = new Map<string, PreparedDoc>();
  for (const mod of data.artifactMods) {
    const group = artifactModGroup(mod);
    materials.set(mod.id, prepareDoc({
      title: mod.name,
      body: [
        mod.text,
        artifactGroupLabel(group),
        artifactSlotLabel(mod),
        mod.materialName,
        mod.stats.join(' '),
      ],
      meta: [
        claimsText(mod.acquisition),
        group === 'slot' ? `${mod.slotType} slot` : '',
        'artifact property material',
      ],
    }));
  }

  const gems = new Map<string, PreparedDoc>();
  for (const gem of data.gemProps) {
    gems.set(gem.id, prepareDoc({
      title: gem.name,
      body: [gem.text, gem.materialName, gem.god],
      meta: [claimsText(gem.acquisition), 'gem property jewel'],
    }));
  }

  const relics = new Map<string, PreparedDoc>();
  for (const relic of data.relics) {
    relics.set(relic.id, prepareDoc({
      title: relic.name,
      body: [
        relic.title,
        relic.god,
        relic.statBonus,
        relic.ranks.map((rank) => rank.text).join(' '),
      ],
      meta: [claimsText(relic.acquisition), relic.ranks.map((rank) => `rank ${rank.rank}`).join(' '), 'relic'],
    }));
  }

  const specs = new Map<string, PreparedDoc>();
  for (const spec of data.specs) {
    specs.set(spec.id, prepareDoc({
      title: spec.name,
      body: [spec.abbreviation, spec.description, spec.unlockText],
      meta: [
        claimsText(spec.unlock),
        spec.isNew2_0 ? 'new in 2.0' : '',
        spec.isChallenge ? 'challenge' : '',
        spec.starterAllowed ? 'starter-eligible' : 'not starter-eligible',
        'specialization',
      ],
    }));
  }

  const perks = new Map<string, PreparedDoc>();
  for (const perk of data.perks) {
    perks.set(perk.id, prepareDoc({
      title: perk.name,
      body: [perk.text, perk.specName, tagWords(perk.tags).join(' ')],
      meta: [
        tagText(perk.tags),
        claimsText(perk.acquisition),
        perk.ascension ? 'ascension' : '',
        perk.anointmentEligible ? 'anointment eligible' : '',
      ],
    }));
  }

  const cards = new Map<string, PreparedDoc>();
  for (const set of data.cards) {
    cards.set(set.id, prepareDoc({
      title: set.family,
      body: [
        set.tiers.map((tier) => tier.text).join(' '),
        set.tiers.map((tier) => `tier ${tier.tier} ${tier.required} cards`).join(' '),
      ],
      meta: [claimsText(set.acquisition), 'card set'],
    }));
  }

  return { creatures, traits, spells, materials, gems, relics, specs, perks, cards };
}
