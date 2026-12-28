// @ts-ignore -- @types/node is not installed in this project; Vitest runs tests in Node.
import fs from 'node:fs';
import type { AppData, Build, DataIndexes, GemPlan } from '../types';
import { createEmptyBuild, makeEmptyGem, specPerks } from '../build';
import { buildIndexes } from '../sim/dataCore';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

interface TestEnv {
  data: AppData;
  index: DataIndexes;
}

let cachedEnv: TestEnv | null = null;

export function testEnv(): TestEnv {
  if (cachedEnv) return cachedEnv;
  const data: AppData = {
    meta: readShard<AppData['meta']>('meta'),
    creatures: readShard<AppData['creatures']>('creatures'),
    traits: readShard<AppData['traits']>('traits'),
    materials: readShard<AppData['materials']>('materials'),
    spells: readShard<AppData['spells']>('spells'),
    specs: readShard<AppData['specs']>('specs'),
    perks: readShard<AppData['perks']>('perks'),
    relics: readShard<AppData['relics']>('relics'),
    cards: readShard<AppData['cards']>('cards'),
    artifactMods: readShard<AppData['artifactMods']>('artifactMods'),
    gemProps: readShard<AppData['gemProps']>('gemProps'),
    reference: readShard<AppData['reference']>('reference'),
    rules: readShard<AppData['rules']>('rules'),
    sharedBuilds: readShard<AppData['sharedBuilds']>('sharedBuilds'),
    scenarios: readShard<AppData['scenarios']>('scenarios'),
  };
  cachedEnv = { data, index: buildIndexes(data) };
  return cachedEnv;
}

export function newBuild(name = 'Advisor test'): Build {
  return createEmptyBuild(testEnv().data.meta.snapshot, name);
}

export function gem(overrides: Partial<GemPlan> = {}): GemPlan {
  return { ...makeEmptyGem(), ...overrides };
}

export function spellId(name: string): string {
  const { data } = testEnv();
  const spell = data.spells.find((s) => s.name === name);
  if (!spell) throw new Error(`Missing spell ${name}`);
  return spell.id;
}

export function traitId(nameOrId: string): string {
  const { data } = testEnv();
  const trait = data.traits.find((t) => t.id === nameOrId || t.name === nameOrId);
  if (!trait) throw new Error(`Missing trait ${nameOrId}`);
  return trait.id;
}

export function perkId(nameOrId: string): string {
  const { data } = testEnv();
  const perk = data.perks.find((p) => p.id === nameOrId || p.name === nameOrId);
  if (!perk) throw new Error(`Missing perk ${nameOrId}`);
  return perk.id;
}

export function relicId(nameOrId: string): string {
  const { data } = testEnv();
  const relic = data.relics.find((r) => r.id === nameOrId || r.name === nameOrId);
  if (!relic) throw new Error(`Missing relic ${nameOrId}`);
  return relic.id;
}

export function creatureId(nameOrId: string): string {
  const { data } = testEnv();
  const c = data.creatures.find((x) => x.id === nameOrId || x.name === nameOrId);
  if (!c) throw new Error(`Missing creature ${nameOrId}`);
  return c.id;
}

interface MemoryStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
}

export function memoryStorage(): MemoryStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => { map.set(k, v); },
    removeItem: (k) => { map.delete(k); },
    key: (i) => [...map.keys()][i] ?? null,
    get length() { return map.size; },
  };
}

/** A complete, representative Hell Knight build used across acquisition, codec and submission suites. */
export function demoHkBuild(): Build {
  const { data } = testEnv();
  const build = createEmptyBuild(data.meta.snapshot, 'Demo Hell Knight');
  build.id = 'demo_hk_end_test';
  build.specializationId = 'spec:hell-knight';
  build.party[0].creatureId = 'creature:asura-bonebreaker';
  build.party[0].fusionId = 'creature:asura-heartripper';
  build.party[0].artifact = {
    typeId: 'sword',
    tier: 50,
    extraUpgrade: true,
    statSlots: ['artmod:attack', 'artmod:attack', 'artmod:attack'],
    trickSlots: ['artmod:attackdamage', 'artmod:criticalchance'],
    spellSlotId: 'spell:flame-lash',
  };
  build.party[0].artifactTraitId = 'trait:sword-dance';
  build.party[0].nether = {
    enabled: true,
    rarity: 375,
    traitIds: ['trait:frenzy', 'trait:twin-souls', null],
    spellIds: ['spell:flame-lash', null, null],
    extraGemSlots: 1,
    note: '',
  };
  build.party[0].gems = [
    { spellId: 'spell:flame-lash', tier: 15, propertyIds: ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:caststwice'] },
    { spellId: 'spell:kindle', tier: 15, propertyIds: ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:caststwice'] },
    { spellId: 'spell:bladestorm', tier: 15, propertyIds: ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:caststwice'] },
    { spellId: 'spell:firestorm', tier: 15, propertyIds: ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:caststwice'] },
  ];
  build.party[1].creatureId = 'creature:asura-gutslasher';
  build.party[1].fusionId = 'creature:asura-blooddrinker';
  build.party[1].artifact = {
    typeId: 'sword',
    tier: 50,
    extraUpgrade: true,
    statSlots: ['artmod:attack', 'artmod:attack', 'artmod:attack'],
    trickSlots: ['artmod:attackdamage', 'artmod:criticalchance'],
    spellSlotId: 'spell:devastation',
  };
  build.party[1].artifactTraitId = 'trait:eradication';
  build.party[1].gems = [
    { spellId: 'spell:flame-lash', tier: 15, propertyIds: ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:caststwice'] },
    { spellId: 'spell:devastation', tier: 15, propertyIds: ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:caststwice'] },
    { spellId: 'spell:napalm', tier: 15, propertyIds: ['gemprop:increaseddamage', 'gemprop:defensepenetration', 'gemprop:caststwice'] },
  ];
  const perks = specPerks(build, data).filter((p) => !p.ascension).slice(0, 2);
  build.perkRanks = Object.fromEntries(perks.map((p, i) => [p.id, i + 1]));
  build.perkOrder = perks.map((p) => p.id);
  build.anointments = ['perk:gladiator:frenzy'];
  build.relics = [{ id: 'relic-slot-1', relicId: 'relic:vitreous', bearer: 0, rank: 100 }];
  build.cardTargets = { 'cardset:asura': 3 };
  build.guildTargets = { chaos: 50 };
  return build;
}

export const FIXTURE = {
  aegisAngel: 'creature:aegis-angel',
  diamondParagon: 'creature:diamond-paragon',
  abominationBrute: 'creature:abomination-brute',
  asuraBlooddrinker: 'creature:asura-blooddrinker',
  fireball: 'spell:fireball',
  healing: 'spell:healing',
  blastwave: 'spell:blastwave',
  divineAegis: 'spell:divine-aegis',
  lycanthropy: 'spell:lycanthropy',
  resurrection: 'spell:resurrection',
  earthenEmbrace: 'spell:earthen-embrace',
  swapLife: 'gemprop:swaplife',
  healthMod: 'artmod:health',
  critChanceMod: 'artmod:criticalchance',
};
