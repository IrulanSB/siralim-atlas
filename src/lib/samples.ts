import type { AppData, ArtifactMod, Build, DataIndexes, GemPlan, PartySlot, Perk, Relic } from './types';
import { createEmptyBuild, createEmptySlot, makeEmptyGem, syncGemSlots } from './build';

function pickCreatureByName(index: DataIndexes, name: string, fallbackClass?: string) {
  return index.creatureByName.get(name.toLowerCase()) ?? (fallbackClass ? index.creatureById.get(index.creatureById.size ? [...index.creatureById.values()].find((c) => c.klass === fallbackClass && c.hasStats)?.id ?? '' : '') : undefined) ?? null;
}
function pickSpellByName(index: DataIndexes, name: string) {
  return index.spellByName.get(name.toLowerCase()) ?? null;
}
function pickTraitByName(index: DataIndexes, name: string) {
  const key = name.toLowerCase();
  return [...index.traitById.values()].find((t) => t.name.toLowerCase() === key) ?? null;
}
function pickPerk(data: AppData, specName: string, name: string): Perk | null {
  return data.perks.find((p) => p.specName === specName && p.name.toLowerCase() === name.toLowerCase()) ?? null;
}
function pickMod(index: DataIndexes, key: string): ArtifactMod | null {
  return [...index.artModById.values()].find((m) => m.key === key) ?? null;
}
function pickRelic(index: DataIndexes, name: string): Relic | null {
  return [...index.relicById.values()].find((r) => r.name.toLowerCase() === name.toLowerCase()) ?? null;
}
function pickProp(index: DataIndexes, key: string) {
  return [...index.gemPropById.values()].find((p) => p.key === key) ?? null;
}
function pickCard(data: AppData, family: string) {
  return data.cards.find((c) => c.family.toLowerCase() === family.toLowerCase()) ?? null;
}

function gem(index: DataIndexes, spellName: string, tier: number, propKeys: string[]): GemPlan {
  const spell = pickSpellByName(index, spellName);
  const props = propKeys.map((k) => pickProp(index, k)?.id ?? null);
  while (props.length < 3) props.push(null);
  return { spellId: spell?.id ?? null, tier, propertyIds: props.slice(0, 3) };
}

export function createSampleBuilds(data: AppData, index: DataIndexes): Build[] {
  const samples: Build[] = [];
  const version = data.meta.snapshot;

  // --- Sample 1: Cleric Bulwark -------------------------------------------------
  {
    const b = createEmptyBuild(version, 'Cleric Bulwark — sample');
    b.isSample = true;
    b.notes = 'A sample loadout to show how the sheet works. It is not a claim of optimal play. Swap anything you like.';
    const cleric = data.specs.find((s) => s.name === 'Cleric');
    b.specializationId = cleric?.id ?? null;
    for (const [name, ranks] of [['Consecrated Ground', 1], ['Greater Healing', 10], ['Guardian Angel', 5], ['Inner Light', 5]] as const) {
      const p = pickPerk(data, 'Cleric', name);
      if (p && p.ranks >= ranks) b.perkRanks[p.id] = ranks;
    }
    // Two anointments from other specs, chosen dynamically from eligible perks.
    const anointCandidates = data.perks.filter((p) => p.anointmentEligible && p.specName !== 'Cleric' && p.ranks === 1 && p.costPerRank <= 100);
    if (anointCandidates[0]) b.anointments.push(anointCandidates[0].id);
    if (anointCandidates[1]) b.anointments.push(anointCandidates[1].id);

    const relic = pickRelic(index, 'Arbiter');
    if (relic) b.relics.push({ id: 'relic_plan_1', relicId: relic.id, bearer: 0, rank: 40 });

    const s1: PartySlot = createEmptySlot();
    s1.creatureId = pickCreatureByName(index, 'Aegis Angel', 'Life')?.id ?? null;
    s1.fusionId = pickCreatureByName(index, 'Diamond Paragon', 'Life')?.id ?? null;
    s1.artifact = {
      typeId: 'shield', tier: 50, extraUpgrade: true,
      statSlots: [pickMod(index, 'DEFENSE')?.id ?? null, pickMod(index, 'HEALTHDEFENSE')?.id ?? null, pickMod(index, 'HEALTH')?.id ?? null],
      trickSlots: [pickMod(index, 'DAMAGEREDUCTION')?.id ?? null, pickMod(index, 'WARDEDONDAMAGE')?.id ?? null],
      spellSlotId: pickSpellByName(index, 'Major Healing')?.id ?? null,
    };
    s1.artifactTraitId = pickTraitByName(index, 'Lord of the Castle')?.id ?? null;
    s1.nether = {
      enabled: true, rarity: 180,
      traitIds: [pickTraitByName(index, 'Bulwark')?.id ?? null, pickTraitByName(index, 'Vigor')?.id ?? null, null],
      spellIds: [pickSpellByName(index, 'Major Healing')?.id ?? null, null, null],
      extraGemSlots: 1,
      note: 'Example target roll: one extra Spell Gem slot and two defensive traits. Actual Nether Stone rolls are random.',
    };
    s1.gems = [
      gem(index, 'Healing', 15, ['INCREASEDHEALING', 'CASTSTWICE', 'SINGULAR']),
      gem(index, 'Minor Healing', 10, ['INCREASEDHEALING', 'DURATION']),
      gem(index, 'Resurrection', 5, ['CASTONHEAL']),
      gem(index, 'Life Orb', 1, []),
    ];
    s1.notes = 'Bearer of Arbiter. The Artifact Spell Slot auto-casts Major Healing after Defend.';
    let next = syncGemSlots(s1, data, index);

    const s2: PartySlot = createEmptySlot();
    s2.creatureId = pickCreatureByName(index, 'Diamond Paragon', 'Life')?.id ?? null;
    s2.fusionId = pickCreatureByName(index, 'Aegis Angel', 'Life')?.id ?? null;
    s2.artifact = {
      typeId: 'helmet', tier: 35, extraUpgrade: false,
      statSlots: [pickMod(index, 'HEALTH')?.id ?? null, pickMod(index, 'HEALTHDEFENSE')?.id ?? null, pickMod(index, 'DEFENSE')?.id ?? null],
      trickSlots: [pickMod(index, 'DAMAGEREDUCTION')?.id ?? null, pickMod(index, 'SPELLGEMSLOTS')?.id ?? null],
      spellSlotId: null,
    };
    s2.artifactTraitId = pickTraitByName(index, 'Rapid Regeneration')?.id ?? null;
    s2.gems = [
      gem(index, 'Healing', 15, ['INCREASEDHEALING', 'SHARED', 'DURATION']),
      gem(index, 'Life Orb', 5, ['MORECHARGES']),
      gem(index, 'Minor Resurrection', 10, ['CASTSTWICE', 'DURATION']),
      gem(index, 'Major Healing', 10, ['INCREASEDHEALING', 'CASTONHEAL']),
    ];
    s2.notes = 'Trick Slot II is a Spell Gem Slots material, giving the fourth gem slot.';
    next = syncGemSlots(s2, data, index);

    const s3: PartySlot = createEmptySlot();
    s3.creatureId = pickCreatureByName(index, 'Diamond Luckmantria', 'Nature')?.id ?? null;
    s3.artifact = { ...s3.artifact, typeId: 'staff', tier: 1 };
    next = syncGemSlots(s3, data, index);

    b.party[0] = s1;
    b.party[1] = s2;
    b.party[2] = s3;

    const card = pickCard(data, 'Angel');
    if (card) b.cardTargets[card.id] = 2;
    const card2 = pickCard(data, 'Unicorn');
    if (card2) b.cardTargets[card2.id] = 1;
    b.guildTargets.life = 10;
    samples.push(b);
  }

  // --- Sample 2: Reaver opening skeleton ---------------------------------------
  {
    const b = createEmptyBuild(version, 'Hell Knight opening — sample');
    b.isSample = true;
    b.notes = 'A light sample for an attack-focused start. It shows an unfused slot, an Artifact without its top upgrade, and an empty Anointment bar.';
    const hk = data.specs.find((s) => s.name === 'Hell Knight');
    b.specializationId = hk?.id ?? null;
    for (const [name, ranks] of [['Blazing Soul', 1], ['Bolster', 1], ['Kindling', 1], ['Pyromania', 5], ['Executioner', 10]] as const) {
      const p = pickPerk(data, 'Hell Knight', name);
      if (p && p.ranks >= ranks) b.perkRanks[p.id] = ranks;
    }
    const s1: PartySlot = createEmptySlot();
    s1.creatureId = pickCreatureByName(index, 'Asura Blooddrinker', 'Chaos')?.id ?? null;
    s1.fusionId = pickCreatureByName(index, 'Smoke Devil', 'Chaos')?.id ?? null;
    s1.artifact = {
      typeId: 'sword', tier: 25, extraUpgrade: false,
      statSlots: [pickMod(index, 'ATTACK')?.id ?? null, pickMod(index, 'ATTACKSPEED')?.id ?? null, null],
      trickSlots: [pickMod(index, 'CRITICALCHANCE')?.id ?? null, null],
      spellSlotId: null,
    };
    s1.gems = [
      gem(index, 'Fireball', 10, ['INCREASEDDAMAGE', 'CASTSTWICE']),
      gem(index, 'Chaos Bolt', 5, ['INCREASEDDAMAGE']),
      makeEmptyGem(),
    ];
    s1.notes = 'Swap in the traits and relic you want; trick slot II opens at tier 25.';
    b.party[0] = syncGemSlots(s1, data, index);
    const s2: PartySlot = createEmptySlot();
    s2.creatureId = pickCreatureByName(index, 'Whiskull', 'Chaos')?.id ?? null;
    s2.artifact = { ...s2.artifact, typeId: 'boots', tier: 5 };
    b.party[1] = syncGemSlots(s2, data, index);
    samples.push(b);
  }

  return samples;
}
