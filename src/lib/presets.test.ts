// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createPresetLibrary } from './presets';
import { validateBuild, summarizeIssues } from './build';
import { buildIndexes } from './data';
import type { AppData } from './types';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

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
};
const index = buildIndexes(data);
const library = createPresetLibrary(data, index);

describe('build library presets', () => {
  it('builds exactly 10 presets for each of the 43 specializations', () => {
    expect(data.specs).toHaveLength(43);
    expect(library).toHaveLength(430);
    for (const spec of data.specs) {
      const list = library.filter((p) => p.specName === spec.name);
      expect(list, spec.name).toHaveLength(10);
      expect(list.filter((p) => p.stage === 'leveling').length, `${spec.name} leveling`).toBeGreaterThanOrEqual(1);
      expect(list.filter((p) => p.stage === 'endgame').length, `${spec.name} endgame`).toBeGreaterThanOrEqual(1);
    }
    expect(new Set(library.map((p) => p.id)).size).toBe(library.length);
    expect(new Set(library.map((p) => p.name)).size).toBe(library.length);
  });

  it('every preset resolves to real 2.0 entities and passes validation with zero issues', () => {
    const failures: string[] = [];
    for (const preset of library) {
      const issues = validateBuild(preset.build, data, index);
      const sum = summarizeIssues(issues);
      if (sum.error || sum.warning || sum.info) {
        failures.push(`${preset.name}: ${sum.error}E/${sum.warning}W/${sum.info}I :: ${issues.slice(0, 3).map((i) => i.message).join(' | ')}`);
      }
    }
    expect(failures.slice(0, 12)).toEqual([]);
    expect(failures).toHaveLength(0);
  });

  it('leveling presets stay free of Guild-locked systems and endgame presets are geared', () => {
    for (const preset of library) {
      const b = preset.build;
      const filled = b.party.filter((s) => s.creatureId);
      if (preset.stage === 'leveling') {
        expect(b.anointments, `${preset.name} anointments`).toEqual([]);
        expect(b.relics, `${preset.name} relics`).toEqual([]);
        expect(filled.length, `${preset.name} party size`).toBeGreaterThanOrEqual(3);
        expect(b.party.every((s) => s.artifact.tier <= 15), `${preset.name} tier`).toBe(true);
        expect(b.notes, `${preset.name} notes`).toMatch(/Fresh-save|Campaign upgrade/);
      }
      if (preset.stage === 'endgame') {
        expect(filled.length, `${preset.name} party size`).toBeGreaterThanOrEqual(preset.specName === 'Pariah' ? 3 : 6);
        for (const s of filled) {
          expect(s.artifact.tier, `${preset.name} artifact tier`).toBe(50);
          expect(s.gems.length, `${preset.name} gems`).toBeGreaterThanOrEqual(3);
          expect(s.gems.every((g) => g.spellId && g.tier >= 10), `${preset.name} gems filled`).toBe(true);
        }
        const noAnointments = preset.tags.includes('no anointments');
        if (noAnointments) expect(b.anointments).toEqual([]);
        else {
          const expected = preset.specName === 'Royal' ? (preset.name.endsWith('Ascended Zenith') ? 20 : 18) : 5;
          expect(b.anointments.length, `${preset.name} anointments`).toBe(expected);
        }
      }
    }
  });

  it('respects specialization restrictions (Pariah 3 creatures, Deprived no fusions/relics/Avatars, Royal caps, Antiquarian no starters)', () => {
    for (const preset of library.filter((p) => p.specName === 'Pariah')) {
      expect(preset.build.party.filter((s) => s.creatureId)).toHaveLength(3);
    }
    for (const preset of library.filter((p) => p.specName === 'Deprived')) {
      expect(preset.build.party.every((s) => s.fusionId === null)).toBe(true);
      expect(preset.build.relics).toEqual([]);
      const races = preset.build.party.map((s) => (s.creatureId ? index.creatureById.get(s.creatureId)?.race : ''));
      expect(races).not.toContain('Avatar');
    }
    const royalZenith = library.find((p) => p.specName === 'Royal' && p.name.endsWith('Ascended Zenith'));
    expect(royalZenith?.build.anointments).toHaveLength(20);
    expect(royalZenith?.build.ascensionAllSpecs).toBe(true);
    expect(royalZenith?.build.perkRanks).toHaveProperty('perk:royal:master-of-all', 1);
    expect(royalZenith?.build.perkRanks).toHaveProperty('perk:royal:highborn', 1);
    for (const preset of library.filter((p) => p.specName === 'Antiquarian')) {
      expect(preset.notes).toMatch(/10 Relics/);
    }
    for (const preset of library.filter((p) => p.specName === 'Royal' && p.stage === 'leveling')) {
      expect(Object.keys(preset.build.perkRanks)).toHaveLength(0);
      expect(preset.build.anointments).toHaveLength(0);
    }
  });

  it('ascended presets include the specialization Ascension perk and gods presets carry Army of Gods', () => {
    for (const preset of library.filter((p) => p.name.endsWith('Ascended Zenith'))) {
      const ascPerk = data.perks.find((p) => p.specName === preset.specName && p.ascension);
      expect(ascPerk, preset.specName).toBeTruthy();
      expect(preset.build.perkRanks[ascPerk!.id], `${preset.name} ascension rank`).toBe(1);
    }
    for (const preset of library.filter((p) => p.name.includes('Avatar Ascendant') && p.specName !== 'Fanatic' && !p.tags.includes('no anointments'))) {
      expect(preset.build.anointments.some((id) => id === 'perk:fanatic:army-of-gods'), preset.name).toBe(true);
    }
  });
});
