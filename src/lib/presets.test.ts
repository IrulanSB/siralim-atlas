// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createPresetLibrary, SPEC_PROFILES } from './presets';
import { validateBuild, summarizeIssues, traitRefsForSlot } from './build';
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
        if (preset.specName === 'Antiquarian') expect(b.relics.length, `${preset.name} relics`).toBeGreaterThanOrEqual(2);
        else expect(b.relics, `${preset.name} relics`).toEqual([]);
        expect(filled.length, `${preset.name} party size`).toBeGreaterThanOrEqual(3);
        expect(b.party.every((s) => s.artifact.tier <= 15), `${preset.name} tier`).toBe(true);
        expect(preset.specName === 'Antiquarian' ? preset.notes : b.notes, `${preset.name} notes`).toMatch(
          preset.specName === 'Antiquarian' ? /Early-Reliquary (opening|upgrade)/ : /Fresh-save|Campaign upgrade/,
        );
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
          const expected = preset.specName === 'Royal' ? (preset.name.endsWith('Ascended Zenith') ? 20 : 15) : 5;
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

  it('every preset carries a Realm Depth plan (switch-at, push-to, requirements, next upgrade)', () => {
    for (const preset of library) {
      const d = preset.depth;
      expect(d.rangeLabel, preset.name).toMatch(/^RD \d+/);
      expect(d.requirements.length, preset.name).toBeGreaterThanOrEqual(3);
      expect(preset.build.notes.startsWith(`Depth ${d.rangeLabel}:`), `${preset.name} notes start with depth`).toBe(true);
      if (d.kind === 'story') {
        if (preset.specName === 'Antiquarian') { expect(d.switchAt, preset.name).toBe(65); expect(d.pushTo, preset.name).toBe(90); expect(d.rangeLabel).toBe('RD 65–90'); }
        else { expect(d.switchAt, preset.name).toBe(1); expect(d.pushTo, preset.name).toBe(25); expect(d.rangeLabel).toBe('RD 1–25'); }
      }
      if (d.kind === 'campaign') {
        if (preset.specName === 'Antiquarian') { expect(d.switchAt, preset.name).toBe(90); expect(d.pushTo, preset.name).toBe(239); expect(d.rangeLabel).toBe('RD 90–239'); }
        else { expect(d.switchAt, preset.name).toBe(25); expect(d.pushTo, preset.name).toBe(64); expect(d.rangeLabel).toBe('RD 25–64'); }
      }
      if (d.kind === 'poststory') {
        if (preset.specName === 'Antiquarian') {
          expect(d.switchAt, preset.name).toBe(240);
          expect(d.pushTo, preset.name).toBe(414);
          expect(d.rangeLabel).toBe('RD 240–414');
        } else {
          expect(d.switchAt, preset.name).toBeGreaterThanOrEqual(65);
          expect(d.switchAt, preset.name).toBeLessThanOrEqual(90);
          expect(d.pushTo, preset.name).toBe(239);
          expect(d.rangeLabel, preset.name).toBe(`RD ${d.switchAt}–239`);
        }
      }
      if (d.kind === 'noguild') { expect(d.switchAt, preset.name).toBe(240); expect(d.pushTo, preset.name).toBe(414); expect(d.rangeLabel).toBe('RD 240–414'); }
      if (['endgame', 'boss', 'zenith'].includes(d.kind)) {
        expect(d.switchAt, preset.name).toBe(415);
        expect(d.pushTo, preset.name).toBeNull();
        expect(d.rangeLabel, preset.name).toMatch(/^RD 415\+/);
      }
      if (d.kind === 'avatar') {
        expect(d.pushTo, preset.name).toBeNull();
        if (preset.specName === 'Fanatic') {
          expect(d.switchAt, preset.name).toBe(240);
          expect(d.rangeLabel, preset.name).toBe('RD 240+');
        } else {
          expect(d.switchAt, preset.name).toBe(415);
          expect(d.rangeLabel, preset.name).toMatch(/^RD 415\+/);
        }
      }
      // Endgame presets always carry a Guild target; post-story presets never do.
      if (preset.stage === 'midgame') expect(preset.build.guildTargets, preset.name).toEqual({});
      if (['endgame', 'avatar', 'boss', 'zenith'].includes(d.kind) && !preset.tags.includes('no anointments')) {
        expect(Object.keys(preset.build.guildTargets).length, preset.name).toBeGreaterThan(0);
      }
      if (d.kind === 'story' || d.kind === 'campaign') expect(d.nextPresetId, preset.name).toBeTruthy();
      if (d.nextPresetId) {
        const next = library.find((p) => p.id === d.nextPresetId);
        expect(next, preset.name).toBeTruthy();
        expect(next!.specName, preset.name).toBe(preset.specName);
        expect(d.nextAt, preset.name).toBe(next!.depth.switchAt);
        expect(preset.build.notes, preset.name).toContain(`Next upgrade: ${next!.name}`);
      }
    }
    // Post-story picks a core that is available by its switch depth (Phase Warrior core pushes the switch to RD 90).
    const engineerPost = library.find((p) => p.specName === 'Engineer' && p.depth.kind === 'poststory');
    expect(engineerPost?.name).toContain('Phase Warrior Vanguard');
    expect(engineerPost?.depth.switchAt).toBe(90);
    const clericPost = library.find((p) => p.specName === 'Cleric' && p.depth.kind === 'poststory');
    expect(clericPost?.depth.switchAt).toBe(75); // Life Wall needs Cosmos Vulpes (RD 75)
  });

  it('each specialization has a complete 10-step progression path linked in order', () => {
    for (const spec of data.specs) {
      const list = library.filter((p) => p.specName === spec.name).sort((a, b) => a.pathOrder - b.pathOrder);
      expect(list.map((p) => p.pathOrder), spec.name).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(list[0].depth.kind, spec.name).toBe('story');
      expect(list[1].depth.kind, spec.name).toBe('campaign');
      expect(list[2].depth.kind, spec.name).toBe('poststory');
      expect(list[3].depth.kind, spec.name).toBe('noguild');
      expect(list[4].depth.kind, spec.name).toBe('endgame');
      // Deprived cannot field Avatars, so its path-order 9 slot is a non-Avatar endgame variant.
      expect(list[8].depth.kind, spec.name).toBe(spec.name === 'Deprived' ? 'endgame' : 'avatar');
      expect(list[9].depth.kind, spec.name).toBe('zenith');
      expect(list[0].depth.nextPresetId, spec.name).toBe(list[1].id);
      expect(list[1].depth.nextPresetId, spec.name).toBe(list[2].id);
      expect(list[2].depth.nextPresetId, spec.name).toBe(list[3].id);
      expect(list[3].depth.nextPresetId, spec.name).toBe(list[4].id);
      expect(list[4].depth.nextPresetId, spec.name).toBe(list[9].id);
      expect(list[8].depth.nextPresetId, spec.name).toBe(list[9].id);
      expect(list[9].depth.nextPresetId, spec.name).toBeUndefined();
    }
  });

  it('keeps specialization-exclusive, Guild and Avatar creatures out of stages where they are unavailable', () => {
    const exclusive: Record<string, string> = { Animatus: 'Animator', Herbling: 'Grovetender', 'Benthic Guardian': 'Mermaid' };
    const latePostStory = ['Imp Bishop', 'Shallan', 'Venedon', '4080', 'Genaros', 'The Lost', 'Kalasag', 'Mumu', 'Holiday Spirit'];
    const lateNoGuild = [...latePostStory];
    const namesOf = (p: (typeof library)[number]) => p.build.party.flatMap((s) => [s.creatureId, s.fusionId])
      .map((id) => (id ? index.creatureById.get(id)?.name ?? '' : ''));
    for (const preset of library) {
      const names = namesOf(preset);
      for (const [creature, owner] of Object.entries(exclusive)) {
        if (names.includes(creature)) expect(preset.specName, `${preset.name} uses ${creature}`).toBe(owner);
      }
      if (preset.stage !== 'endgame') expect(names, `${preset.name} is pre-endgame`).not.toContain('Holiday Spirit');
      if (preset.depth.kind === 'poststory') {
        for (const late of latePostStory) expect(names, `${preset.name} post-story core`).not.toContain(late);
      }
      if (preset.depth.kind === 'noguild') {
        for (const late of lateNoGuild) expect(names, `${preset.name} no-guild core`).not.toContain(late);
      }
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

  it('fields community cores with the Anointments and mandatory gear they cannot run without', () => {
    const coreNames = [
      'Life Wall', 'Ashen Pyre', 'Phase Warrior Vanguard', 'Chain Lightning Battery', 'Occultist Triad',
      'Holiday Spirit Loop', 'Brownie One-Punch', 'Guardian Defense Loop', 'Animatus Provoke Stack',
      'Herbling Evolution Loop', 'Avatar Ascendant', 'Permanent Invisibility',
    ];
    const coreOf = (p: (typeof library)[number]) => coreNames.find((n) => p.build.notes.includes(`Core: ${n}`)) ?? null;
    const preGuildForbidden = new Set([
      'Chain Lightning Battery', 'Occultist Triad', 'Holiday Spirit Loop', 'Guardian Defense Loop',
      'Herbling Evolution Loop', 'Avatar Ascendant', 'Permanent Invisibility',
    ]);
    const required: Record<string, string[]> = {
      'Phase Warrior Vanguard': ['We Are Pack'],
      'Chain Lightning Battery': ['We Are Pack'],
      'Holiday Spirit Loop': ['We Are Pack'],
      'Brownie One-Punch': ['We Are Pack'],
      'Permanent Invisibility': ['Nightstalker'],
      'Guardian Defense Loop': ['Anger Management'],
      'Herbling Evolution Loop': ['Summon Belphegor', 'Anger Management'],
    };
    const perkIdByName = new Map(data.perks.map((p) => [p.name, p.id]));
    const owns = (preset: (typeof library)[number], name: string) => {
      const pid = perkIdByName.get(name);
      return !!pid && (preset.build.anointments.includes(pid) || (preset.build.perkRanks[pid] ?? 0) > 0);
    };
    for (const preset of library) {
      const core = coreOf(preset);
      const preGuild = ['story', 'campaign', 'poststory', 'noguild'].includes(preset.depth.kind);
      if (preGuild && core) expect(preGuildForbidden.has(core), `${preset.name} uses ${core} before Guilds`).toBe(false);
      if (!core || preset.stage !== 'endgame' || preset.tags.includes('no anointments')) continue;
      for (const name of required[core] ?? []) expect(owns(preset, name), `${preset.name} (${core}) missing ${name}`).toBe(true);
    }
    // Chain Lightning: Styx Banshee holds Chain Lightning in the Artifact Spell Slot and Summon Animated Gem as a gem.
    for (const preset of library.filter((p) => /Chain Lightning Battery/.test(p.name) && p.stage === 'endgame')) {
      const styx = preset.build.party.find((s) => s.creatureId && index.creatureById.get(s.creatureId)?.name === 'Styx Banshee');
      expect(styx?.artifact.spellSlotId, preset.name).toBe('spell:chain-lightning');
      expect(styx?.gems.map((g) => g.spellId), preset.name).toContain('spell:summon-animated-gem');
    }
    // Occultist Triad: the Occultists and Arcus Vulpes share the same damaging gems.
    for (const preset of library.filter((p) => /Occultist Triad/.test(p.name) && p.stage === 'endgame')) {
      const shared = preset.build.party
        .filter((s) => ['Zealot Occultist', 'Occultist Spellbinder', 'Raptor Occultist', 'Arcus Vulpes'].includes(index.creatureById.get(s.creatureId ?? '')?.name ?? ''))
        .map((s) => s.gems.slice(0, 3).map((g) => g.spellId).join(','));
      expect(shared, preset.name).toHaveLength(4);
      expect(new Set(shared.map((x) => x.replace(/^spell:/, ''))).size, `${preset.name} shared damaging gems`).toBe(1);
    }
  });

  it('never repeats a non-stacking trait across slots through picks, and keeps Royal pre-Guild presets perk-free', () => {
    const bad: string[] = [];
    for (const preset of library) {
      const uses = new Map<string, { slot: number; picked: boolean }[]>();
      preset.build.party.forEach((slot, si) => {
        if (!slot.creatureId) return;
        for (const ref of traitRefsForSlot(slot, index)) {
          const picked = ref.source === 'Artifact Trait' || ref.source === 'Nether Stone';
          const list = uses.get(ref.traitId) ?? [];
          list.push({ slot: si, picked });
          uses.set(ref.traitId, list);
        }
      });
      for (const [tid, list] of uses) {
        const trait = index.traitById.get(tid);
        if (!trait?.doesNotStack) continue;
        if (list.some((u) => u.picked) && list.length > 1) bad.push(`${preset.name}: ${trait.name} ×${list.length}`);
      }
    }
    expect(bad.slice(0, 12)).toEqual([]);
    expect(bad).toHaveLength(0);

    for (const preset of library.filter((p) => p.specName === 'Royal' && (p.stage === 'leveling' || ['poststory', 'noguild'].includes(p.depth.kind)))) {
      expect(Object.keys(preset.build.perkRanks), preset.name).toEqual([]);
      expect(preset.build.anointments, preset.name).toEqual([]);
    }
    // Royal's non-Zenith endgame presets cannot rely on Highborn (the Ascension perk).
    for (const preset of library.filter((p) => p.specName === 'Royal' && p.stage === 'endgame' && !p.name.endsWith('Ascended Zenith') && !p.tags.includes('no anointments'))) {
      expect(preset.build.perkRanks, preset.name).not.toHaveProperty('perk:royal:highborn');
      expect(preset.build.anointments.length, preset.name).toBe(15);
    }
  });

  it('fields three Avatars only with Army of Gods (Fanatic buys it as a rank-2 perk)', () => {
    let triple = 0;
    for (const preset of library) {
      const avatars = preset.build.party.filter((s) => s.creatureId && index.creatureById.get(s.creatureId)?.race === 'Avatar').length;
      if (avatars >= 3) triple += 1;
      if (avatars < 2) continue;
      const army = preset.build.anointments.includes('perk:fanatic:army-of-gods')
        || (preset.specName === 'Fanatic' && (preset.build.perkRanks['perk:fanatic:army-of-gods'] ?? 0) >= 2);
      expect(army, `${preset.name} fields ${avatars} Avatars without Army of Gods`).toBe(true);
    }
    expect(triple).toBeGreaterThan(40);
  });

  it('keeps leveling rosters to starter and early-realm creatures', () => {
    const late = [
      'Centaur Duelist', 'Smoke Devil', 'Cosmos Vulpes', 'Nix Shadowjumper', 'Apis Protector', 'Diamond Luckmantria',
      'Nephilim Cleric', 'Pit Guard', 'Unicorn Holycaster', 'Whiskull', 'Troll Alemaster', 'Aegis Angel',
      'Diamond Paragon', 'Magma Golem', 'Brownie Captain', 'One-Punch Snowman', 'Pontiff of Luck', 'Soulwarper',
    ];
    for (const preset of library.filter((p) => p.stage === 'leveling' && p.specName !== 'Antiquarian')) {
      const ownStarters = new Set(SPEC_PROFILES[preset.specName]?.starters ?? []);
      for (const slot of preset.build.party) {
        const name = index.creatureById.get(slot.creatureId ?? '')?.name;
        if (!name || ownStarters.has(name)) continue;
        expect(late, `${preset.name} fields ${name}`).not.toContain(name);
      }
    }
  });
});
