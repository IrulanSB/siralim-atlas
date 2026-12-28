// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData } from '../lib/types';
import {
  PLANNER_ANOINTMENTS,
  PLANNER_MAPPING,
  PLANNER_MAPPING_SOURCE,
  PLANNER_SPEC_ABBREVIATIONS,
  PLANNER_TRAIT_UID_ALIASES,
  PLANNER_UNRESOLVED_ANOINTMENTS,
} from './plannerMapping';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const specs = readShard<AppData['specs']>('specs');
const perks = readShard<AppData['perks']>('perks');
const traits = readShard<AppData['traits']>('traits');

describe('curated Siralim Planner mapping data', () => {
  it('records provenance, attribution and GPL-3.0 license notes', () => {
    expect(PLANNER_MAPPING.schemaVersion).toBe(1);
    expect(PLANNER_MAPPING_SOURCE).toMatchObject({
      name: 'Siralim Planner',
      repo: 'https://github.com/berated-bert/siralim-planner',
      branch: 'version2',
      commit: 'f6fe5ca9537785805a44ef30e3b9fd77fcde1536',
      license: 'GPL-3.0',
    });
    expect(PLANNER_MAPPING_SOURCE.note).toMatch(/No Planner source code is copied/i);
    expect(PLANNER_MAPPING_SOURCE.note).toMatch(/attribution/i);
    expect(PLANNER_MAPPING_SOURCE.note).toMatch(/docs\/PLANNER_IMPORT\.md/);
    const doc = fs.readFileSync(new URL('../../docs/PLANNER_IMPORT.md', import.meta.url), 'utf8');
    expect(doc).toContain('GPL-3.0');
    expect(doc).toContain('berated-bert/siralim-planner');
    expect(doc).toMatch(/no Planner source code/i);
  });

  it('maps all 43 specializations by name and keeps all 604 anointment IDs (603 mapped + Purge unresolved)', () => {
    expect(Object.keys(PLANNER_SPEC_ABBREVIATIONS)).toHaveLength(43);
    expect(new Set(Object.values(PLANNER_SPEC_ABBREVIATIONS)).size).toBe(43);
    expect(Object.values(PLANNER_SPEC_ABBREVIATIONS).sort()).toEqual(specs.map((spec) => spec.id).sort());
    expect(PLANNER_SPEC_ABBREVIATIONS).toMatchObject({
      AQ: 'spec:antiquarian',
      MD: 'spec:mermaid',
      MM: 'spec:mesmerist',
      GR: 'spec:grovetender',
      DE: 'spec:defiler',
    });

    expect(Object.keys(PLANNER_ANOINTMENTS)).toHaveLength(603);
    expect(Object.keys(PLANNER_UNRESOLVED_ANOINTMENTS)).toEqual(['SMK']);
    expect(Object.keys(PLANNER_ANOINTMENTS).length + Object.keys(PLANNER_UNRESOLVED_ANOINTMENTS).length).toBe(604);
    expect(PLANNER_UNRESOLVED_ANOINTMENTS.SMK).toMatchObject({ name: 'Purge', specName: 'Siegemaster' });
    expect(PLANNER_ANOINTMENTS).toMatchObject({
      HKA: 'perk:hell-knight:blazing-soul',
      REH: 'perk:reaver:red-eye-fight',
      PAN: 'perk:paladin:divine-wrath',
      DRN: 'perk:druid:sovereignty',
      ANO: 'perk:animator:thrive-on-death',
      BRL: 'perk:brewmaster:on-the-house',
    });
    expect(PLANNER_ANOINTMENTS.SMK).toBeUndefined();

    const perksById = new Map(perks.map((perk) => [perk.id, perk]));
    const expectedSpecById = new Map(specs.map((spec) => [spec.id, spec]));
    for (const [uid, perkId] of Object.entries(PLANNER_ANOINTMENTS)) {
      expect(uid, uid).toMatch(/^[A-Z]{3}$/);
      expect(PLANNER_SPEC_ABBREVIATIONS[uid.slice(0, 2)], uid).toBeTruthy();
      const perk = perksById.get(perkId);
      expect(perk, `${uid} → ${perkId}`).toBeTruthy();
      const spec = expectedSpecById.get(PLANNER_SPEC_ABBREVIATIONS[uid.slice(0, 2)]!);
      expect(perk!.specId, `${uid} spec`).toBe(spec?.id);
      expect(perk!.specName).toBe(spec?.name);
    }
  });

  it('documents the two trait-UID spelling aliases against real Atlas traits', () => {
    expect(PLANNER_TRAIT_UID_ALIASES).toHaveLength(2);
    const byAtlas = new Map(PLANNER_TRAIT_UID_ALIASES.map((alias) => [alias.atlasId, alias]));
    expect(byAtlas.get('trait:don-t-touch-my-garbage')).toMatchObject({
      plannerCreature: 'Phenominal Possum',
      plannerTrait: "Don't Touch My Garbage",
    });
    expect(byAtlas.get('trait:scoundrel-s-strike')).toMatchObject({
      plannerCreature: 'Mireling Dart Frog',
      plannerTrait: 'Scoundrel Strike',
    });
    for (const alias of PLANNER_TRAIT_UID_ALIASES) {
      expect(traits.some((trait) => trait.id === alias.atlasId), alias.atlasId).toBe(true);
    }
  });
});
