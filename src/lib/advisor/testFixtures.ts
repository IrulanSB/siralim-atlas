// @ts-ignore -- @types/node is not installed in this project; Vitest runs tests in Node.
import fs from 'node:fs';
import type { AppData, Build, DataIndexes, GemPlan } from '../types';
import { createEmptyBuild, makeEmptyGem } from '../build';
import { buildIndexes } from '../sim/dataCore';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

export interface TestEnv {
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
