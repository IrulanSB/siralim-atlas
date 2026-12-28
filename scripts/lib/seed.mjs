import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repository root, resolved from this file (scripts/lib/seed.mjs). */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const BASE = process.env.BASE_URL || 'http://127.0.0.1:4195/';
export const STORE_KEY = 'siralim-atlas.builds.v1';

export function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}

const SHARD_NAMES = ['meta', 'creatures', 'traits', 'spells', 'specs', 'perks', 'relics', 'cards', 'artifactMods', 'gemProps', 'rules', 'reference'];

function loadShards() {
  const shards = {};
  for (const name of SHARD_NAMES) shards[name] = readJson('public/data/' + name + '.json');
  return shards;
}

function indexShards(shards) {
  const byId = (list) => new Map(list.map((x) => [x.id, x]));
  return {
    creatures: byId(shards.creatures),
    traits: byId(shards.traits),
    spells: byId(shards.spells),
    specs: byId(shards.specs),
    perks: byId(shards.perks),
    relics: byId(shards.relics),
    cards: byId(shards.cards),
    artifactMods: byId(shards.artifactMods),
    gemProps: byId(shards.gemProps),
    artifactTypes: new Map(shards.rules.artifactTypes.map((x) => [x.id, x])),
    guilds: new Map(shards.reference.guilds.map((x) => [x.id, x])),
  };
}

function assertKnown(map, id, kind) {
  if (typeof id !== 'string' || !map.has(id)) throw new Error('seed: unknown ' + kind + ' ' + String(id));
  return map.get(id);
}

function padList(value, length, fallback) {
  const out = Array.isArray(value) ? value.slice(0, length) : [];
  while (out.length < length) out.push(fallback);
  return out;
}

function emptyGem() {
  return { spellId: null, tier: 1, propertyIds: [null, null, null] };
}

function emptySlot(index, data, idx) {
  const defaultSlots = shardsDefaultGemSlots(data);
  return {
    id: 'slot_' + (index + 1),
    creatureId: null,
    fusionId: null,
    artifact: { typeId: null, tier: 1, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
    artifactTraitId: null,
    nether: { enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' },
    gems: Array.from({ length: defaultSlots }, emptyGem),
    notes: '',
  };
}

function shardsDefaultGemSlots(data) {
  return data.rules.spellGemRules?.defaultSlots ?? 3;
}

function propSlotsForTier(tier) {
  if (tier >= 15) return 3;
  if (tier >= 10) return 2;
  if (tier >= 5) return 1;
  return 0;
}

function slotFromDef(def, slotIndex, data, idx) {
  if (!def) return emptySlot(slotIndex, data, idx);
  const artDef = def.artifact ?? {};
  const artTier = Number.isInteger(artDef.tier) ? artDef.tier : 1;
  const extraUpgrade = artDef.extraUpgrade === true;

  assertKnown(idx.creatures, def.creatureId, 'creature');
  if (def.fusionId != null) {
    assertKnown(idx.creatures, def.fusionId, 'fusion creature');
    if (def.fusionId === def.creatureId) throw new Error('seed: creature fused with itself in ' + def.creatureId);
  }
  if (artDef.typeId != null) assertKnown(idx.artifactTypes, artDef.typeId, 'artifact type');

  const statTiers = data.rules.artifactSlots.filter((r) => r.type === 'stat').sort((a, b) => a.tier - b.tier).map((r) => r.tier);
  const trickTiers = data.rules.artifactSlots.filter((r) => r.type === 'trick').sort((a, b) => a.tier - b.tier).map((r) => r.tier);
  const statSlots = padList(artDef.statSlots, 3, null);
  const trickSlots = padList(artDef.trickSlots, 2, null);
  statSlots.forEach((modId, i) => {
    if (!modId) return;
    const mod = assertKnown(idx.artifactMods, modId, 'stat material');
    if (mod.category !== 'stat') throw new Error('seed: ' + modId + ' is not a stat material');
    if (statTiers[i] != null && artTier < statTiers[i]) throw new Error('seed: stat slot ' + (i + 1) + ' locked at tier ' + artTier);
  });
  trickSlots.forEach((modId, i) => {
    if (!modId) return;
    const mod = assertKnown(idx.artifactMods, modId, 'trick material');
    if (mod.category !== 'trick') throw new Error('seed: ' + modId + ' is not a trick material');
    if (trickTiers[i] != null && artTier < trickTiers[i]) throw new Error('seed: trick slot ' + (i + 1) + ' locked at tier ' + artTier);
  });
  const artifact = {
    typeId: artDef.typeId ?? null,
    tier: artTier,
    extraUpgrade,
    statSlots,
    trickSlots,
    spellSlotId: artDef.spellSlotId ?? null,
  };
  if (artifact.spellSlotId != null) {
    assertKnown(idx.spells, artifact.spellSlotId, 'artifact spell');
    const spellTier = data.rules.artifactSlots.filter((r) => r.type === 'spell').map((r) => r.tier)[0] ?? 50;
    if (artTier < spellTier) throw new Error('seed: artifact spell slot locked at tier ' + artTier);
  }
  if (def.artifactTraitId != null) {
    assertKnown(idx.traits, def.artifactTraitId, 'artifact trait');
    const traitTier = data.rules.artifactSlots.filter((r) => r.type === 'trait').map((r) => r.tier)[0] ?? 15;
    if (artTier < traitTier) throw new Error('seed: artifact trait slot locked at tier ' + artTier);
  }

  const netherIn = def.nether ?? {};
  const netherEnabled = netherIn.enabled === true;
  const nether = {
    enabled: netherEnabled,
    rarity: Number.isFinite(netherIn.rarity) ? netherIn.rarity : 0,
    traitIds: padList(netherIn.traitIds, 3, null),
    spellIds: padList(netherIn.spellIds, 3, null),
    extraGemSlots: Number.isFinite(netherIn.extraGemSlots) ? netherIn.extraGemSlots : 0,
    note: '',
  };
  for (const tid of nether.traitIds) if (tid) assertKnown(idx.traits, tid, 'nether trait');
  for (const sid of nether.spellIds) if (sid) assertKnown(idx.spells, sid, 'nether spell');
  const netherSlotRule = data.rules.artifactSlots.find((r) => r.type === 'nether');
  if (netherEnabled || nether.traitIds.some(Boolean) || nether.spellIds.some(Boolean) || nether.extraGemSlots > 0) {
    const netherTier = netherSlotRule?.tier ?? 50;
    const needsExtra = netherSlotRule?.requiresExtraUpgrade === true;
    if (artTier < netherTier || (needsExtra && !extraUpgrade)) throw new Error('seed: Nether Slot unavailable at tier ' + artTier);
  }

  const gems = (def.gems ?? []).map((gemDef) => {
    const spell = assertKnown(idx.spells, gemDef.spellId, 'gem spell');
    const tier = Number.isInteger(gemDef.tier) ? gemDef.tier : 1;
    if (tier < 1 || tier > (data.rules.spellGemRules.maxTier ?? 15)) throw new Error('seed: invalid gem tier ' + tier);
    const propertyIds = padList(gemDef.propertyIds, 3, null);
    const props = propertyIds.filter(Boolean);
    if (props.length > propSlotsForTier(tier)) throw new Error('seed: too many properties for tier ' + tier);
    if (new Set(props).size !== props.length) throw new Error('seed: duplicate gem property on ' + spell.id);
    for (const pid of props) assertKnown(idx.gemProps, pid, 'gem property');
    return { spellId: spell.id, tier, propertyIds };
  });

  const defaultSlots = shardsDefaultGemSlots(data);
  const trickGemSlots = trickSlots.reduce((n, modId) => {
    if (!modId) return n;
    return n + (idx.artifactMods.get(modId)?.key === 'SPELLGEMSLOTS' ? 1 : 0);
  }, 0);
  const netherSlots = netherEnabled ? Math.max(0, Math.min(8, nether.extraGemSlots || 0)) : 0;
  const expectedGems = defaultSlots + trickGemSlots + netherSlots;
  if (gems.length !== expectedGems) throw new Error('seed: ' + def.creatureId + ' has ' + gems.length + ' gems; expected ' + expectedGems);

  return {
    id: 'slot_' + (slotIndex + 1),
    creatureId: def.creatureId,
    fusionId: def.fusionId ?? null,
    artifact,
    artifactTraitId: def.artifactTraitId ?? null,
    nether,
    gems,
    notes: '',
  };
}

function makeBuild(def, data, idx) {
  assertKnown(idx.specs, def.specId, 'specialization');
  const partyDefs = Array.isArray(def.party) ? def.party : [];
  const party = Array.from({ length: 6 }, (_, i) => slotFromDef(partyDefs[i] ?? null, i, data, idx));

  const perkRanks = {};
  for (const [pid, rank] of Object.entries(def.perkRanks ?? {})) {
    const perk = assertKnown(idx.perks, pid, 'perk');
    if (!Number.isInteger(rank) || rank < 0 || rank > perk.ranks) throw new Error('seed: invalid rank for ' + pid);
    if (rank > 0) perkRanks[pid] = rank;
  }
  for (const pid of def.perkOrder ?? []) assertKnown(idx.perks, pid, 'perk order');
  for (const pid of def.anointments ?? []) {
    const perk = assertKnown(idx.perks, pid, 'anointment');
    if (!perk.anointmentEligible) throw new Error('seed: perk not eligible as anointment ' + pid);
  }

  const relicIds = new Set();
  const bearers = new Set();
  const relics = (def.relics ?? []).map((r, i) => {
    assertKnown(idx.relics, r.relicId, 'relic');
    if (relicIds.has(r.relicId)) throw new Error('seed: duplicate relic ' + r.relicId);
    relicIds.add(r.relicId);
    if (!Number.isInteger(r.bearer) || r.bearer < 0 || r.bearer > 5) throw new Error('seed: invalid relic bearer');
    if (bearers.has(r.bearer)) throw new Error('seed: bearer has two relics');
    bearers.add(r.bearer);
    const rank = Number.isInteger(r.rank) ? r.rank : 1;
    if (rank < 1 || rank > 100) throw new Error('seed: invalid relic rank');
    return { id: 'demo_relic_' + def.id + '_' + (i + 1), relicId: r.relicId, bearer: r.bearer, rank };
  });

  const cardTargets = {};
  for (const [cid, tier] of Object.entries(def.cardTargets ?? {})) {
    const card = assertKnown(idx.cards, cid, 'card set');
    if (!Number.isInteger(tier) || tier < 1 || tier > card.tiers.length) throw new Error('seed: invalid card tier for ' + cid);
    cardTargets[cid] = tier;
  }
  const guildTargets = {};
  for (const [gid, rank] of Object.entries(def.guildTargets ?? {})) {
    assertKnown(idx.guilds, gid, 'guild');
    if (!Number.isInteger(rank) || rank < 1 || rank > 50) throw new Error('seed: invalid guild rank for ' + gid);
    guildTargets[gid] = rank;
  }

  return {
    id: def.id,
    name: def.name,
    createdAt: def.updatedAt,
    updatedAt: def.updatedAt,
    dataVersion: data.meta.snapshot,
    notes: '',
    specializationId: def.specId,
    party,
    perkRanks,
    perkOrder: [...(def.perkOrder ?? [])],
    anointments: [...(def.anointments ?? [])],
    ascensionAllSpecs: def.ascensionAllSpecs === true,
    relics,
    cardTargets,
    guildTargets,
  };
}

/**
 * Loadout definitions for the four demo seed builds used by engine/scenario/replay tests.
 * Every referenced id is resolved and checked against the public/data shards at build time;
 * no Atlas guide library is involved.
 */
const SEED_LOADOUTS = [{"id":"demo_hk_end","name":"Hell Knight — Infernal Vanguard (Endgame)","updatedAt":"2026-12-20T18:40:00.000Z","specId":"spec:hell-knight","party":[{"creatureId":"creature:asura-bonebreaker","fusionId":"creature:asura-heartripper","artifact":{"typeId":"sword","tier":50,"extraUpgrade":true,"statSlots":["artmod:attack","artmod:attack","artmod:attack"],"trickSlots":["artmod:attackdamage","artmod:criticalchance"],"spellSlotId":"spell:flame-lash"},"artifactTraitId":"trait:sword-dance","nether":{"enabled":true,"rarity":375,"traitIds":["trait:frenzy","trait:twin-souls",null],"spellIds":["spell:flame-lash",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:flame-lash","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:kindle","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:bladestorm","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:firestorm","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]}]},{"creatureId":"creature:asura-gutslasher","fusionId":"creature:asura-blooddrinker","artifact":{"typeId":"sword","tier":50,"extraUpgrade":true,"statSlots":["artmod:attack","artmod:attack","artmod:attack"],"trickSlots":["artmod:attackdamage","artmod:criticalchance"],"spellSlotId":"spell:devastation"},"artifactTraitId":"trait:eradication","nether":{"enabled":true,"rarity":375,"traitIds":["trait:pyre","trait:wretchedness",null],"spellIds":["spell:flame-lash",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:flame-lash","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:devastation","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:napalm","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:kindle","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]}]},{"creatureId":"creature:asura-fleshstomper","fusionId":"creature:asura-strangler","artifact":{"typeId":"sword","tier":50,"extraUpgrade":true,"statSlots":["artmod:attack","artmod:attack","artmod:attack"],"trickSlots":["artmod:attackdamage","artmod:savageondamage"],"spellSlotId":"spell:firestorm"},"artifactTraitId":"trait:armiger-strike","nether":{"enabled":true,"rarity":375,"traitIds":["trait:any-given-sin","trait:pyre",null],"spellIds":["spell:devastation",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:kindle","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:firestorm","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:bladestorm","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:napalm","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]}]},{"creatureId":"creature:skeleton-sniper","fusionId":"creature:thunder-salamander","artifact":{"typeId":"sword","tier":50,"extraUpgrade":true,"statSlots":["artmod:attack","artmod:attack","artmod:speed"],"trickSlots":["artmod:attackdamage","artmod:criticalchance"],"spellSlotId":"spell:napalm"},"artifactTraitId":"trait:goad","nether":{"enabled":true,"rarity":375,"traitIds":["trait:overpowered","trait:pyre",null],"spellIds":["spell:firestorm",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:flame-lash","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:kindle","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:napalm","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:devastation","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]}]},{"creatureId":"creature:skeleton-gunslinger","fusionId":"creature:smoke-devil","artifact":{"typeId":"sword","tier":50,"extraUpgrade":true,"statSlots":["artmod:attack","artmod:attack","artmod:attack"],"trickSlots":["artmod:attackdamage","artmod:criticalchance"],"spellSlotId":"spell:inferno"},"artifactTraitId":"trait:bloodline","nether":{"enabled":true,"rarity":375,"traitIds":["trait:pyre","trait:armiger-strike",null],"spellIds":["spell:kindle",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:devastation","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:bladestorm","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:kindle","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:firestorm","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]}]},{"creatureId":"creature:shadow-reaper","fusionId":"creature:skull-devil","artifact":{"typeId":"sword","tier":50,"extraUpgrade":true,"statSlots":["artmod:attack","artmod:attack","artmod:attack"],"trickSlots":["artmod:attackdamage","artmod:criticalchance"],"spellSlotId":"spell:flame-lash"},"artifactTraitId":"trait:blood-weapon","nether":{"enabled":true,"rarity":375,"traitIds":["trait:twin-souls","trait:pyre",null],"spellIds":["spell:napalm",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:firestorm","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:napalm","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:flame-lash","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]},{"spellId":"spell:bladestorm","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration","gemprop:caststwice"]}]}],"perkRanks":{"perk:hell-knight:enduring-rage":1,"perk:hell-knight:magma-diver":1,"perk:hell-knight:reckless-abandon":1,"perk:hell-knight:death-sentence":30,"perk:hell-knight:executioner":50,"perk:hell-knight:indomitable":1,"perk:hell-knight:dreadnaught":1,"perk:hell-knight:hellion":1},"perkOrder":["perk:hell-knight:enduring-rage","perk:hell-knight:magma-diver","perk:hell-knight:reckless-abandon","perk:hell-knight:death-sentence","perk:hell-knight:executioner","perk:hell-knight:indomitable","perk:hell-knight:dreadnaught","perk:hell-knight:hellion"],"anointments":["perk:hell-knight:enduring-rage","perk:hell-knight:reckless-abandon","perk:hell-knight:magma-diver","perk:gladiator:frenzy","perk:gladiator:war-paint"],"ascensionAllSpecs":false,"relics":[{"relicId":"relic:vitreous","bearer":1,"rank":100},{"relicId":"relic:thousand-needles","bearer":0,"rank":100},{"relicId":"relic:prime-ventus","bearer":4,"rank":100},{"relicId":"relic:ferro","bearer":3,"rank":100},{"relicId":"relic:temptation","bearer":2,"rank":100},{"relicId":"relic:fleshripper","bearer":5,"rank":100}],"cardTargets":{"cardset:asura":3,"cardset:reaper":3,"cardset:skeleton":3,"cardset:devil":3},"guildTargets":{"chaos":50}},{"id":"demo_anim_end","name":"Animator — Corpse Bloom (Endgame)","updatedAt":"2026-12-20T16:15:00.000Z","specId":"spec:animator","party":[{"creatureId":"creature:animatus","fusionId":"creature:reclusive-wight","artifact":{"typeId":"staff","tier":50,"extraUpgrade":true,"statSlots":["artmod:intelligence","artmod:intelligence","artmod:health"],"trickSlots":["artmod:spellpotency","artmod:damagereduction"],"spellSlotId":"spell:corpse-explosion"},"artifactTraitId":"trait:frenzy","nether":{"enabled":true,"rarity":375,"traitIds":["trait:sword-dance","trait:pyre",null],"spellIds":["spell:corpse-explosion",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:corpse-explosion","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:summon-zombie","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:corpse-shield","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:dark-summoning","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]}]},{"creatureId":"creature:dread-wight","fusionId":"creature:dusk-ossein","artifact":{"typeId":"shield","tier":50,"extraUpgrade":true,"statSlots":["artmod:health","artmod:defense","artmod:defense"],"trickSlots":["artmod:damagereduction","artmod:spellpotency"],"spellSlotId":"spell:corpse-shield"},"artifactTraitId":"trait:undeath","nether":{"enabled":true,"rarity":375,"traitIds":["trait:dead-butterflies","trait:pyre",null],"spellIds":["spell:summon-horde",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:summon-unstable-horror","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:vampirism","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:corpse-shield","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:soul-rage","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]}]},{"creatureId":"creature:asclepias-fae","fusionId":"creature:terror-wight","artifact":{"typeId":"shield","tier":50,"extraUpgrade":true,"statSlots":["artmod:health","artmod:defense","artmod:health"],"trickSlots":["artmod:damagereduction","artmod:spellpotency"],"spellSlotId":"spell:corpse-explosion"},"artifactTraitId":"trait:dark-embrace","nether":{"enabled":true,"rarity":375,"traitIds":["trait:thirst-for-blood","trait:pyre",null],"spellIds":["spell:summon-zombie",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:summon-zombie","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:corpse-explosion","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:summon-horde","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:dark-summoning","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]}]},{"creatureId":"creature:blessed-chimera","fusionId":"creature:eldritch-grimoire","artifact":{"typeId":"staff","tier":50,"extraUpgrade":true,"statSlots":["artmod:intelligence","artmod:health","artmod:defense"],"trickSlots":["artmod:spellpotency","artmod:damagereduction"],"spellSlotId":"spell:dark-summoning"},"artifactTraitId":"trait:frenzy","nether":{"enabled":true,"rarity":375,"traitIds":["trait:pyre","trait:armiger-strike",null],"spellIds":["spell:summon-dire-wolf",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:summon-dire-wolf","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:summon-animated-weapon","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:summon-animated-gem","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:improvised-recitation","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]}]},{"creatureId":"creature:gravekeeper","fusionId":"creature:lich-necromancer","artifact":{"typeId":"shield","tier":50,"extraUpgrade":true,"statSlots":["artmod:health","artmod:defense","artmod:intelligence"],"trickSlots":["artmod:damagereduction","artmod:spellpotency"],"spellSlotId":"spell:summon-horde"},"artifactTraitId":"trait:armiger-strike","nether":{"enabled":true,"rarity":375,"traitIds":["trait:pyre","trait:overpowered",null],"spellIds":["spell:summon-unstable-horror",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:summon-unstable-horror","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:summon-horde","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:dark-summoning","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:corpse-explosion","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]}]},{"creatureId":"creature:lich-king","fusionId":"creature:lich-bloodletter","artifact":{"typeId":"staff","tier":50,"extraUpgrade":true,"statSlots":["artmod:intelligence","artmod:intelligence","artmod:health"],"trickSlots":["artmod:spellpotency","artmod:damagereduction"],"spellSlotId":"spell:corpse-explosion"},"artifactTraitId":"trait:blood-weapon","nether":{"enabled":true,"rarity":375,"traitIds":["trait:limitless","trait:pyre",null],"spellIds":["spell:corpse-explosion",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:dark-summoning","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:summon-horde","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:vampirism","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]},{"spellId":"spell:soul-rage","tier":15,"propertyIds":["gemprop:increaseddamage","gemprop:morecharges","gemprop:caststwice"]}]}],"perkRanks":{"perk:animator:thrive-on-death":50,"perk:animator:death-and-decay":1,"perk:animator:dancing-blade":1,"perk:animator:dark-anima":1,"perk:animator:grimkeeper":1,"perk:animator:forbidden-magic":1,"perk:animator:live-to-serve":1},"perkOrder":["perk:animator:thrive-on-death","perk:animator:death-and-decay","perk:animator:dancing-blade","perk:animator:dark-anima","perk:animator:grimkeeper","perk:animator:forbidden-magic","perk:animator:live-to-serve"],"anointments":["perk:toxicologist:carcinogen","perk:toxicologist:side-effects","perk:toxicologist:breath-of-death","perk:toxicologist:neurotoxicity","perk:toxicologist:teratogen"],"ascensionAllSpecs":false,"relics":[{"relicId":"relic:ripplevein","bearer":4,"rank":100},{"relicId":"relic:arbiter","bearer":0,"rank":100},{"relicId":"relic:bloodseeker","bearer":1,"rank":100},{"relicId":"relic:5740-ng","bearer":5,"rank":100},{"relicId":"relic:brambleskin","bearer":2,"rank":100},{"relicId":"relic:fable","bearer":3,"rank":100}],"cardTargets":{"cardset:inquisitor":3,"cardset:phoenix":3,"cardset:lich":3,"cardset:maniac":3},"guildTargets":{"death":50}},{"id":"demo_pyro_end","name":"Pyromancer — Efreet Living Flame (Endgame)","updatedAt":"2026-12-19T21:05:00.000Z","specId":"spec:pyromancer","party":[{"creatureId":"creature:wildfire-efreet","fusionId":"creature:frostfire-efreet","artifact":{"typeId":"staff","tier":50,"extraUpgrade":true,"statSlots":["artmod:intelligence","artmod:intelligence","artmod:intelligence"],"trickSlots":["artmod:spellpotency","artmod:spellpotency"],"spellSlotId":"spell:flame-lash"},"artifactTraitId":"trait:goad","nether":{"enabled":true,"rarity":375,"traitIds":["trait:limitless","trait:pyre",null],"spellIds":["spell:flame-lash",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:flame-lash","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:kindle","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:firestorm","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:bladestorm","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]}]},{"creatureId":"creature:flametongue-efreet","fusionId":"creature:ashbone-efreet","artifact":{"typeId":"staff","tier":50,"extraUpgrade":true,"statSlots":["artmod:intelligence","artmod:intelligence","artmod:intelligence"],"trickSlots":["artmod:spellpotency","artmod:spellpotency"],"spellSlotId":"spell:devastation"},"artifactTraitId":"trait:sword-dance","nether":{"enabled":true,"rarity":375,"traitIds":["trait:overpowered","trait:twin-souls",null],"spellIds":["spell:devastation",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:firestorm","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:devastation","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:napalm","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:flame-lash","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]}]},{"creatureId":"creature:volcanic-efreet","fusionId":"creature:dreadful-efreet","artifact":{"typeId":"staff","tier":50,"extraUpgrade":true,"statSlots":["artmod:intelligence","artmod:intelligence","artmod:intelligence"],"trickSlots":["artmod:spellpotency","artmod:spellpotency"],"spellSlotId":"spell:firestorm"},"artifactTraitId":"trait:frenzy","nether":{"enabled":true,"rarity":375,"traitIds":["trait:pyre","trait:armiger-strike",null],"spellIds":["spell:kindle",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:kindle","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:bladestorm","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:volcano","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:flame-lash","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]}]},{"creatureId":"creature:obsidian-efreet","fusionId":"creature:djinn-pyromancer","artifact":{"typeId":"staff","tier":50,"extraUpgrade":true,"statSlots":["artmod:intelligence","artmod:intelligence","artmod:intelligence"],"trickSlots":["artmod:spellpotency","artmod:spellpotency"],"spellSlotId":"spell:inferno"},"artifactTraitId":"trait:eradication","nether":{"enabled":true,"rarity":375,"traitIds":["trait:appreciation-for-ancestry","trait:pyre",null],"spellIds":["spell:firestorm",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:devastation","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:inferno","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:kindle","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:firestorm","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]}]},{"creatureId":"creature:dreadful-efreet","fusionId":"creature:ashskin-spellmane","artifact":{"typeId":"staff","tier":50,"extraUpgrade":true,"statSlots":["artmod:intelligence","artmod:intelligence","artmod:intelligence"],"trickSlots":["artmod:spellpotency","artmod:spellpotency"],"spellSlotId":"spell:napalm"},"artifactTraitId":"trait:bloodline","nether":{"enabled":true,"rarity":375,"traitIds":["trait:twin-souls","trait:pyre",null],"spellIds":["spell:napalm",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:napalm","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:volcano","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:flamestrike","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:flame-lash","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]}]},{"creatureId":"creature:ashbone-efreet","fusionId":"creature:wildfire-efreet","artifact":{"typeId":"staff","tier":50,"extraUpgrade":true,"statSlots":["artmod:intelligence","artmod:intelligence","artmod:intelligence"],"trickSlots":["artmod:spellpotency","artmod:spellpotency"],"spellSlotId":"spell:flame-lash"},"artifactTraitId":"trait:blood-weapon","nether":{"enabled":true,"rarity":375,"traitIds":["trait:pyre","trait:armiger-strike",null],"spellIds":["spell:kindle",null,null],"extraGemSlots":1},"gems":[{"spellId":"spell:flamestrike","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:firestorm","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:conflagration","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]},{"spellId":"spell:devastation","tier":15,"propertyIds":["gemprop:swapsorcery","gemprop:increaseddamage","gemprop:caststwice"]}]}],"perkRanks":{"perk:pyromancer:firestarter":1,"perk:pyromancer:living-flame":1,"perk:pyromancer:hot-streak":25,"perk:pyromancer:burn-out":20,"perk:pyromancer:immolation":20,"perk:pyromancer:kindle-the-flame":1,"perk:pyromancer:conflagration":20,"perk:pyromancer:pyroblast":10,"perk:pyromancer:roaring-blaze":20,"perk:pyromancer:cauterize":1,"perk:pyromancer:flashover":1,"perk:pyromancer:backdraft":1,"perk:pyromancer:combustion":20,"perk:pyromancer:burn-their-corpses":1,"perk:pyromancer:from-ashes":25,"perk:pyromancer:empowering-flames":1},"perkOrder":["perk:pyromancer:firestarter","perk:pyromancer:living-flame","perk:pyromancer:hot-streak","perk:pyromancer:burn-out","perk:pyromancer:immolation","perk:pyromancer:kindle-the-flame","perk:pyromancer:conflagration","perk:pyromancer:pyroblast","perk:pyromancer:roaring-blaze","perk:pyromancer:cauterize","perk:pyromancer:flashover","perk:pyromancer:backdraft","perk:pyromancer:combustion","perk:pyromancer:burn-their-corpses","perk:pyromancer:from-ashes","perk:pyromancer:empowering-flames"],"anointments":["perk:pyromancer:flashover","perk:pyromancer:backdraft","perk:pyromancer:combustion","perk:pyromancer:burn-their-corpses","perk:hell-knight:enduring-rage"],"ascensionAllSpecs":false,"relics":[{"relicId":"relic:blazefury","bearer":1,"rank":100},{"relicId":"relic:ribcracker","bearer":0,"rank":100},{"relicId":"relic:triumvir","bearer":5,"rank":100},{"relicId":"relic:whisper","bearer":3,"rank":100},{"relicId":"relic:arbiter","bearer":2,"rank":100},{"relicId":"relic:5740-ng","bearer":4,"rank":100}],"cardTargets":{"cardset:efreet":3,"cardset:cerberus":3,"cardset:devil":3,"cardset:automaton":3},"guildTargets":{"sorcery":50}},{"id":"demo_hk_mid","name":"Hell Knight — Infernal Vanguard (Mid)","updatedAt":"2026-12-18T14:20:00.000Z","specId":"spec:hell-knight","party":[{"creatureId":"creature:asura-bonebreaker","fusionId":"creature:skeleton-sniper","artifact":{"typeId":"sword","tier":15,"extraUpgrade":false,"statSlots":["artmod:attack","artmod:attack",null],"trickSlots":["artmod:attackdamage",null],"spellSlotId":null},"artifactTraitId":"trait:bloodline","nether":{"enabled":false,"rarity":0,"traitIds":[null,null,null],"spellIds":[null,null,null],"extraGemSlots":0},"gems":[{"spellId":"spell:bone-spear","tier":10,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration",null]},{"spellId":"spell:gore-claws","tier":10,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration",null]},{"spellId":"spell:murder-of-crows","tier":10,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration",null]}]},{"creatureId":"creature:asura-gutslasher","fusionId":"creature:asura-blooddrinker","artifact":{"typeId":"sword","tier":15,"extraUpgrade":false,"statSlots":["artmod:attack","artmod:attack",null],"trickSlots":["artmod:attackdamage",null],"spellSlotId":null},"artifactTraitId":"trait:blood-weapon","nether":{"enabled":false,"rarity":0,"traitIds":[null,null,null],"spellIds":[null,null,null],"extraGemSlots":0},"gems":[{"spellId":"spell:firestorm","tier":10,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration",null]},{"spellId":"spell:flame-lash","tier":10,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration",null]},{"spellId":"spell:devastation","tier":10,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration",null]}]},{"creatureId":"creature:shadow-reaper","fusionId":"creature:asura-heartripper","artifact":{"typeId":"sword","tier":15,"extraUpgrade":false,"statSlots":["artmod:attack","artmod:attack",null],"trickSlots":["artmod:attackdamage",null],"spellSlotId":null},"artifactTraitId":"trait:armiger-strike","nether":{"enabled":false,"rarity":0,"traitIds":[null,null,null],"spellIds":[null,null,null],"extraGemSlots":0},"gems":[{"spellId":"spell:inferno","tier":10,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration",null]},{"spellId":"spell:volcano","tier":10,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration",null]},{"spellId":"spell:kindle","tier":10,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration",null]}]},{"creatureId":"creature:skeleton-gunslinger","fusionId":"creature:twisted-devil","artifact":{"typeId":"sword","tier":15,"extraUpgrade":false,"statSlots":["artmod:attack","artmod:attack",null],"trickSlots":["artmod:attackdamage",null],"spellSlotId":null},"artifactTraitId":"trait:frenzy","nether":{"enabled":false,"rarity":0,"traitIds":[null,null,null],"spellIds":[null,null,null],"extraGemSlots":0},"gems":[{"spellId":"spell:bladestorm","tier":10,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration",null]},{"spellId":"spell:napalm","tier":10,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration",null]},{"spellId":"spell:firestorm","tier":10,"propertyIds":["gemprop:increaseddamage","gemprop:defensepenetration",null]}]},null,null],"perkRanks":{"perk:hell-knight:enduring-rage":1,"perk:hell-knight:magma-diver":1,"perk:hell-knight:reckless-abandon":1,"perk:hell-knight:executioner":10,"perk:hell-knight:death-sentence":6},"perkOrder":["perk:hell-knight:enduring-rage","perk:hell-knight:magma-diver","perk:hell-knight:reckless-abandon","perk:hell-knight:executioner","perk:hell-knight:death-sentence"],"anointments":[],"ascensionAllSpecs":false,"relics":[],"cardTargets":{},"guildTargets":{}}];

/** Build the seeded demo Saved builds from real public/data shards. */
export function seedBuilds() {
  const data = loadShards();
  const idx = indexShards(data);
  return SEED_LOADOUTS.map((def) => makeBuild(def, data, idx));
}

if (process.argv[1] && process.argv[1].endsWith('seed.mjs')) {
  const b = seedBuilds();
  console.log(b.map((x) => x.id + ' | ' + x.name + ' | party ' + x.party.filter((s) => s.creatureId).length + '/6').join('\n'));
}
