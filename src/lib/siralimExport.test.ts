// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, DataIndexes } from './types';
import { draftToBuild, looksLikeSiralimExportInput, parseSiralimExport, siralimExportBuildName } from './siralimExport';
import { buildIndexes } from './sim/dataCore';
import { normalizeBuildGems, validateBuild } from './build';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data = {
  meta: readShard<AppData['meta']>('meta'),
  creatures: readShard<AppData['creatures']>('creatures'),
  traits: readShard<AppData['traits']>('traits'),
  spells: readShard<AppData['spells']>('spells'),
  specs: readShard<AppData['specs']>('specs'),
  perks: readShard<AppData['perks']>('perks'),
  relics: readShard<AppData['relics']>('relics'),
  artifactMods: readShard<AppData['artifactMods']>('artifactMods'),
  gemProps: readShard<AppData['gemProps']>('gemProps'),
  cards: [],
  rules: readShard<AppData['rules']>('rules'),
  sharedBuilds: { meta: {}, builds: [] },
  materials: [],
  scenarios: { meta: {}, scenarios: [] },
  reference: {},
} as unknown as AppData;

const index: DataIndexes = buildIndexes(data);

const SAMPLE = '========== CHARACTER ========== Iru, Animator Achievement Points: 514 / 5285 (9%) Time Played: 46:14:22 Game Version: 2.0.38    ========== CREATURES ========== Level 611 Animatus Personality: Clever  Animatus / Death  Health: 7360 Attack: 4600 Intelligence (9) : 16626 Defense: 3075 Speed: 4600  Innate Trait: Brilliant Creation This creature has 15% more {STAT_attack} and {STAT_intelligence} for each dead creature on your side, and 15% more {STAT_defense} and {STAT_speed} for each living creature on your side.  Artifact: Staff   59% Intelligence  59% Intelligence  59% Intelligence  59% Intelligence  83% Spell Potency  19% Arcane On Damage  (Empty Trait Slot)  Death Blossom  (Empty Nether Slot)  Spell Gems: Rapture Death Blossom Murder of Crows Putrescent Odor Finger of Death Wormrot Euthanasia  Relic: Triumvir (Rank 10) ------------------------';

const SAMPLE_MULTILINE = `========== CHARACTER ==========
Iru, Animator
Achievement Points: 514 / 5285 (9%)
Time Played: 46:14:22
Game Version: 2.0.38

========== CREATURES ==========
Level 611 Animatus
Personality: Clever
Animatus / Death
Health: 7360
Attack: 4600
Intelligence (9) : 16626
Defense: 3075
Speed: 4600
Innate Trait: Brilliant Creation
This creature has 15% more {STAT_attack} and {STAT_intelligence} for each dead creature on your side, and 15% more {STAT_defense} and {STAT_speed} for each living creature on your side.
Artifact: Staff
59% Intelligence
59% Intelligence
59% Intelligence
59% Intelligence
83% Spell Potency
19% Arcane On Damage
(Empty Trait Slot)
Death Blossom
(Empty Nether Slot)
Spell Gems: Rapture Death Blossom Murder of Crows Putrescent Odor Finger of Death Wormrot Euthanasia
Relic: Triumvir (Rank 10)
------------------------`;

const SAMPLE_GEMS = [
  'spell:rapture', 'spell:death-blossom', 'spell:murder-of-crows', 'spell:putrescent-odor',
  'spell:finger-of-death', 'spell:wormrot', 'spell:euthanasia',
];

const MULTI_CREATURE = '========== CHARACTER ========== Tester, Hell Knight Achievement Points: 1 / 2 (50%) Game Version: 2.0.40 ========== CREATURES ========== Level 12 Aegis Angel Personality: Brave  Aegis Angel / Life  Health: 100 Attack: 20 Intelligence (2) : 30 Defense: 40 Speed: 50  Innate Trait: Hand of Light This creature heals allies.  Artifact: Sword  39% Health / Attack  39% Attack  39% Speed  83% Attack Damage  19% Critical Chance  (Empty Trait Slot)  Chain Lightning  (Empty Nether Slot)  Spell Gems: Meteor Shower Death Blossom Chain Lightning  Relic: Fable (Rank 4) ------------------------ Level 8 Aspect of Change Personality: Careful  Aspect / Nature  Health: 1 Attack: 2 Intelligence (0) : 3 Defense: 4 Speed: 5  Innate Trait: Call of Evolution This creature changes.  Artifact: Helmet  10% Health  10% Defense  10% Health  10% Defense  12% Spell Potency  12% Dodge Chance  (Empty Trait Slot)  Awakened Nether Orbs  (Empty Nether Slot)  Spell Gems: Breath of Life Cloud of Embers  Relic: Salus (Rank 2) ------------------------';

const UNKNOWN_NAMES = '========== CHARACTER ========== Nobody, Unknownspec Game Version: 9.9.9 ========== CREATURES ========== Level 5 Zorgblat Personality: Grumpy  Zorgblat / Chaos  Health: 1 Attack: 2 Intelligence (1) : 3 Defense: 4 Speed: 5  Innate Trait: Brilliant Creatoin This creature does things.  Artifact: Wand  50% Foo Bar  (Empty Trait Slot)  (Empty Nether Slot)  Spell Gems: Rapture Xyzzy Blah  Relic: Triumvirr (Rank 3) ========== PERKS ========== Perk One: 3';

describe('looksLikeSiralimExportInput', () => {
  it('detects section headers and creature labels, not unrelated prose', () => {
    expect(looksLikeSiralimExportInput(SAMPLE)).toBe(true);
    expect(looksLikeSiralimExportInput(SAMPLE_MULTILINE)).toBe(true);
    expect(looksLikeSiralimExportInput('Spell Gems: Rapture\nInnate Trait: Brilliant Creation')).toBe(true);
    expect(looksLikeSiralimExportInput('========== CHARACTER ========== Iru')).toBe(true);
    expect(looksLikeSiralimExportInput('Macros let you automate combat.\nEach macro can hold many lines.')).toBe(false);
    expect(looksLikeSiralimExportInput('If this creature has > 20% Health, attack a random enemy')).toBe(false);
    expect(looksLikeSiralimExportInput('https://berated-bert.github.io/siralim-planner/?b=abc')).toBe(false);
    expect(looksLikeSiralimExportInput('')).toBe(false);
    expect(siralimExportBuildName({ characterName: 'Iru', specName: 'Animator' })).toBe("Iru's Animator build");
    expect(siralimExportBuildName({ characterName: 'Iru', specName: null })).toBe("Iru's build");
    expect(siralimExportBuildName({ characterName: '', specName: 'Evoker' })).toBe('Evoker build');
    expect(siralimExportBuildName({})).toBe('In-game export build');
  });
});

describe('parseSiralimExport — supplied sample (flattened and multi-line)', () => {
  it('parses the supplied flattened sample without inventing values', () => {
    const draft = parseSiralimExport(SAMPLE, data);
    expect(draft.characterName).toBe('Iru');
    expect(draft.specId).toBe('spec:animator');
    expect(draft.specName).toBe('Animator');
    expect(draft.gameVersion).toBe('2.0.38');
    expect(draft.buildName).toBe("Iru's Animator build");
    expect(draft.truncated).toBe(true);
    expect(draft.warnings.some((w) => /truncated/i.test(w))).toBe(true);
    expect(draft.unresolved).toEqual([]);
    expect(draft.unknownLines).toEqual([]);
    expect(draft.slots).toHaveLength(1);

    const slot = draft.slots[0]!;
    expect(slot.index).toBe(0);
    expect(slot.level).toBe(611);
    expect(slot.creatureId).toBe('creature:animatus');
    expect(slot.creatureName).toBe('Animatus');
    expect(slot.fusionId).toBeNull();
    expect(slot.personalityId).toBe('personality:clever');
    expect(slot.personalityName).toBe('Clever');
    expect(slot.raceClassRaw).toBe('Animatus / Death');
    expect(slot.innateTraitId).toBe('trait:brilliant-creation');
    expect(slot.innateTraitName).toBe('Brilliant Creation');
    expect(slot.hasStats).toBe(true);

    expect(slot.artifact.present).toBe(true);
    expect(slot.artifact.typeId).toBe('staff');
    expect(slot.artifact.typeName).toBe('Staff');
    expect(slot.artifact.statEntries).toHaveLength(4);
    expect(slot.artifact.statEntries.map((entry) => entry.rollPct)).toEqual([59, 59, 59, 59]);
    expect(slot.artifact.trickEntries.map((entry) => entry.modId)).toEqual(['artmod:spellpotency', 'artmod:arcaneondamage']);
    expect(slot.artifact.statSlots).toEqual(['artmod:intelligence', 'artmod:intelligence', 'artmod:intelligence']);
    expect(slot.artifact.trickSlots).toEqual(['artmod:spellpotency', 'artmod:arcaneondamage']);
    expect(slot.artifact.traitId).toBeNull();
    expect(slot.artifact.spellSlotId).toBe('spell:death-blossom');
    expect(slot.artifact.spellSlotName).toBe('Death Blossom');
    expect(slot.artifact.netherState).toBe('empty');
    expect(slot.artifact.netherRaw).toEqual([]);

    expect(slot.gems.map((gem) => gem.spellId)).toEqual(SAMPLE_GEMS);
    expect(slot.gems.every((gem) => gem.raw === null)).toBe(true);
    expect(slot.relics).toEqual([{
      relicId: 'relic:triumvir', relicName: 'Triumvir', rawName: 'Triumvir', rank: 10, bearer: 0,
    }]);
    expect(draft.relics).toHaveLength(1);

    expect(draft.missingFields.join('\n')).toMatch(/Artifact tier/);
    expect(draft.missingFields.join('\n')).toMatch(/Spell Gem tiers/);
    expect(draft.missingFields.join('\n')).toMatch(/Spell Gem properties/);
    expect(draft.notes.some((note) => /Base stats/i.test(note))).toBe(true);
    expect(draft.notes.some((note) => /percentage rolls/i.test(note))).toBe(true);
    expect(draft.notes.some((note) => /fusion partners/i.test(note))).toBe(true);
    // The first of the 4 identical stat lines is treated as the Staff's innate stat.
    expect(slot.notes.some((note) => /innate stat/i.test(note))).toBe(true);
  });

  it('maps the draft to a Build with unset tiers, manual gem slots and notes preserved', () => {
    const draft = parseSiralimExport(SAMPLE, data);
    const build = draftToBuild(draft, data, index);
    expect(build.name).toBe("Iru's Animator build");
    expect(build.specializationId).toBe('spec:animator');
    expect(build.party).toHaveLength(6);
    const slot = build.party[0]!;
    expect(slot.creatureId).toBe('creature:animatus');
    expect(slot.fusionId).toBeNull();
    expect(slot.personality).toBe('personality:clever');
    expect(slot.artifact).toEqual({
      typeId: 'staff',
      tier: 0,
      extraUpgrade: false,
      statSlots: ['artmod:intelligence', 'artmod:intelligence', 'artmod:intelligence'],
      trickSlots: ['artmod:spellpotency', 'artmod:arcaneondamage'],
      spellSlotId: 'spell:death-blossom',
    });
    expect(slot.artifactTraitId).toBeNull();
    expect(slot.nether.enabled).toBe(false);
    expect(slot.gems).toHaveLength(7);
    expect(slot.gems.map((gem) => gem.spellId)).toEqual(SAMPLE_GEMS);
    expect(slot.gems.every((gem) => gem.tier === 0 && gem.propertyIds.every((p) => p === null))).toBe(true);
    // 7 printed gems vs base capacity 3 → +4 manual slots so no printed gem is dropped.
    expect(slot.gemSlotBonus).toBe(4);
    expect(build.relics).toEqual([{
      id: 'export_relic_0_triumvir', relicId: 'relic:triumvir', bearer: 0, rank: 10,
    }]);
    expect(slot.notes).toMatch(/In-game export/);
    expect(slot.notes).toMatch(/artifact tier/);
    expect(build.notes).toMatch(/Imported from Siralim in-game export \(Iru, Animator\)/);
    expect(build.notes).toMatch(/Spell Gem tiers/);
    expect(build.notes).not.toMatch(/Unresolved \(left empty\)/);
    expect(build.notes).not.toMatch(/Not parsed yet/);

    // Store normalization must keep all printed gems (manual slots cover capacity).
    const normalized = normalizeBuildGems(build, data, index);
    expect(normalized.party[0]!.gems).toHaveLength(7);

    // Unset tiers are honestly flagged by validation (no invented tier/roll values).
    const issueIds = validateBuild(build, data, index).map((issue) => issue.id);
    expect(issueIds).toContain('slot-1-artifact-tier');
    expect(issueIds).toContain('slot-1-artifact-spell-locked');
    expect(issueIds).toContain('slot-1-gem-tier-0');
    expect(issueIds).toContain('slot-1-gem-tier-6');
    expect(issueIds).not.toContain('slot-1-gems-overflow');
    expect(issueIds).not.toContain('slot-1-creature-bad');
  });

  it('parses multi-line formatting and flattened whitespace to the same draft', () => {
    const flat = parseSiralimExport(SAMPLE, data);
    const multi = parseSiralimExport(SAMPLE_MULTILINE, data);
    for (const draft of [flat, multi]) {
      expect(draft.characterName).toBe('Iru');
      expect(draft.specId).toBe('spec:animator');
      expect(draft.slots).toHaveLength(1);
      const slot = draft.slots[0]!;
      expect(slot.creatureId).toBe('creature:animatus');
      expect(slot.personalityId).toBe('personality:clever');
      expect(slot.innateTraitId).toBe('trait:brilliant-creation');
      expect(slot.artifact.typeId).toBe('staff');
      expect(slot.artifact.statSlots).toEqual(['artmod:intelligence', 'artmod:intelligence', 'artmod:intelligence']);
      expect(slot.artifact.trickSlots).toEqual(['artmod:spellpotency', 'artmod:arcaneondamage']);
      expect(slot.artifact.spellSlotId).toBe('spell:death-blossom');
      expect(slot.gems.map((gem) => gem.spellId)).toEqual(SAMPLE_GEMS);
      expect(slot.relics[0]?.relicId).toBe('relic:triumvir');
      expect(draft.truncated).toBe(true);
    }
    // Leading/trailing noise and multiple spaces/newlines never change recognized names.
    const noisy = parseSiralimExport(`  ${SAMPLE_MULTILINE.replace(/\n/g, '   ')}  `, data);
    expect(noisy.slots[0]?.creatureId).toBe('creature:animatus');
    expect(noisy.slots[0]?.gems).toHaveLength(7);
  });
});

describe('parseSiralimExport — multi-creature, multi-word names, dual-stat lines', () => {
  it('reads several creatures, dual-stat artifact mods and per-slot relics', () => {
    const draft = parseSiralimExport(MULTI_CREATURE, data);
    expect(draft.characterName).toBe('Tester');
    expect(draft.specId).toBe('spec:hell-knight');
    expect(draft.unresolved).toEqual([]);
    expect(draft.slots).toHaveLength(2);

    const [first, second] = draft.slots;
    expect(first!.creatureId).toBe('creature:aegis-angel');
    expect(first!.level).toBe(12);
    expect(first!.personalityId).toBe('personality:brave');
    expect(first!.raceClassRaw).toBe('Aegis Angel / Life');
    expect(first!.innateTraitId).toBe('trait:hand-of-light');
    expect(first!.artifact.typeId).toBe('sword');
    // 3 stat lines where the first is a dual-stat roll (not the Sword's innate Attack line) → all 3 socketed.
    expect(first!.artifact.statSlots).toEqual(['artmod:healthattack', 'artmod:attack', 'artmod:speed']);
    expect(first!.artifact.trickSlots).toEqual(['artmod:attackdamage', 'artmod:criticalchance']);
    expect(first!.artifact.spellSlotId).toBe('spell:chain-lightning');
    expect(first!.gems.map((gem) => gem.spellId)).toEqual(['spell:meteor-shower', 'spell:death-blossom', 'spell:chain-lightning']);
    expect(first!.relics[0]).toMatchObject({ relicId: 'relic:fable', rank: 4, bearer: 0 });

    expect(second!.creatureId).toBe('creature:aspect-of-change');
    expect(second!.personalityId).toBe('personality:careful');
    expect(second!.innateTraitId).toBe('trait:call-of-evolution');
    expect(second!.artifact.typeId).toBe('helmet');
    // 4 stat lines: first Health is the Helmet's innate stat, next three fill Stat Slots I–III.
    expect(second!.artifact.statSlots).toEqual(['artmod:defense', 'artmod:health', 'artmod:defense']);
    expect(second!.artifact.trickSlots).toEqual(['artmod:spellpotency', 'artmod:dodgechance']);
    expect(second!.artifact.spellSlotId).toBe('spell:awakened-nether-orbs');
    expect(second!.gems.map((gem) => gem.spellId)).toEqual(['spell:breath-of-life', 'spell:cloud-of-embers']);
    expect(second!.relics[0]).toMatchObject({ relicId: 'relic:salus', rank: 2, bearer: 1 });

    const build = draftToBuild(draft, data, index);
    expect(build.specializationId).toBe('spec:hell-knight');
    expect(build.party[0]!.creatureId).toBe('creature:aegis-angel');
    expect(build.party[1]!.creatureId).toBe('creature:aspect-of-change');
    expect(build.party[0]!.artifact.typeId).toBe('sword');
    expect(build.party[1]!.artifact.typeId).toBe('helmet');
    // 2 printed gems on slot 2 are padded up to the default 3-gem capacity with empty gems.
    expect(build.party[1]!.gems).toHaveLength(3);
    expect(build.party[1]!.gems[2]!.spellId).toBeNull();
    expect(build.relics.map((relic) => relic.relicId)).toEqual(['relic:fable', 'relic:salus']);
    expect(build.relics.map((relic) => relic.bearer)).toEqual([0, 1]);
  });

  it('splits flattened multi-creature text without separator lines', () => {
    const flattened = '========== CHARACTER ========== Tester, Hell Knight ========== CREATURES ========== Level 1 Animatus Personality: Clever Animatus / Death Health: 1 Innate Trait: Brilliant Creation desc Artifact: Staff 10% Intelligence 10% Intelligence 10% Intelligence 10% Intelligence 10% Spell Potency 10% Arcane On Damage (Empty Trait Slot) Death Blossom (Empty Nether Slot) Spell Gems: Rapture Relic: Fable (Rank 1) Level 2 Aegis Angel Personality: Brave Aegis Angel / Life Health: 1 Innate Trait: Hand of Light desc Artifact: Shield 10% Defense 10% Defense 10% Defense 10% Defense 10% Spell Potency 10% Damage Reduction (Empty Trait Slot) (Empty Spell Slot) (Empty Nether Slot) Spell Gems: Chain Lightning Relic: Salus (Rank 2)';
    const draft = parseSiralimExport(flattened, data);
    expect(draft.slots).toHaveLength(2);
    expect(draft.slots[0]!.creatureId).toBe('creature:animatus');
    expect(draft.slots[0]!.artifact.statSlots).toEqual(['artmod:intelligence', 'artmod:intelligence', 'artmod:intelligence']);
    expect(draft.slots[0]!.artifact.spellSlotId).toBe('spell:death-blossom');
    expect(draft.slots[1]!.creatureId).toBe('creature:aegis-angel');
    expect(draft.slots[1]!.artifact.typeId).toBe('shield');
    expect(draft.slots[1]!.artifact.trickSlots).toEqual(['artmod:spellpotency', 'artmod:damagereduction']);
    expect(draft.slots[1]!.artifact.spellSlotId).toBeNull();
    expect(draft.slots[1]!.gems.map((gem) => gem.spellId)).toEqual(['spell:chain-lightning']);
    expect(draft.unresolved).toEqual([]);
  });

  it('records unresolved values as null with safe unique suggestions and keeps unknown sections', () => {
    const draft = parseSiralimExport(UNKNOWN_NAMES, data);
    expect(draft.truncated).toBe(false);
    expect(draft.characterName).toBe('Nobody');
    expect(draft.specId).toBeNull();
    expect(draft.specName).toBeNull();
    expect(draft.slots).toHaveLength(1);

    const slot = draft.slots[0]!;
    expect(slot.creatureId).toBeNull();
    expect(slot.rawCreatureName).toBe('Zorgblat');
    expect(slot.personalityId).toBeNull();
    expect(slot.innateTraitId).toBeNull();
    expect(slot.artifact.typeId).toBeNull();
    expect(slot.artifact.rawType).toBe('Wand');
    expect(slot.artifact.statSlots).toEqual([null, null, null]);
    expect(slot.artifact.trickSlots).toEqual([null, null]);
    expect(slot.artifact.spellSlotId).toBeNull();
    // Rapture resolves; the unknown gem text stays as a placeholder entry and is listed.
    expect(slot.gems.map((gem) => gem.spellId)).toEqual(['spell:rapture', null]);
    expect(slot.gems[1]!.raw).toBe('Xyzzy Blah');
    expect(slot.relics).toEqual([]);

    const kinds = draft.unresolved.map((issue) => issue.kind).sort();
    expect(kinds).toEqual([
      'unknown-artifact-mod', 'unknown-artifact-type', 'unknown-creature', 'unknown-gem',
      'unknown-personality', 'unknown-relic', 'unknown-spec', 'unknown-trait',
    ]);
    const traitIssue = draft.unresolved.find((issue) => issue.kind === 'unknown-trait')!;
    expect(traitIssue.raw).toBe('Brilliant Creatoin');
    expect(traitIssue.suggestion).toBe('Brilliant Creation');
    expect(traitIssue.message).toMatch(/not auto-applied/);
    const relicIssue = draft.unresolved.find((issue) => issue.kind === 'unknown-relic')!;
    expect(relicIssue.raw).toBe('Triumvirr');
    expect(relicIssue.suggestion).toBe('Triumvir');

    expect(draft.sections).toEqual(['CHARACTER', 'CREATURES', 'PERKS']);
    expect(draft.unknownLines).toContain('[PERKS] Perk One: 3');
    expect(draft.notes.some((note) => /Section “PERKS” is not parsed yet/.test(note))).toBe(true);
    expect(draft.missingFields.join('\n')).toMatch(/Specialization/);
    expect(draft.missingFields.join('\n')).toMatch(/Artifact type/);

    const build = draftToBuild(draft, data, index);
    const builtSlot = build.party[0]!;
    expect(builtSlot.creatureId).toBeNull();
    expect('personality' in builtSlot).toBe(false);
    expect(builtSlot.artifact.typeId).toBeNull();
    expect(builtSlot.artifact.tier).toBe(0);
    expect(builtSlot.gems[1]!.spellId).toBeNull();
    expect(builtSlot.gems[1]!.tier).toBe(0);
    expect(builtSlot.notes).toMatch(/unresolved:/);
    expect(builtSlot.notes).toMatch(/Zorgblat/);
    expect(build.notes).toMatch(/Unresolved \(left empty\)/);
    expect(build.notes).toMatch(/\[PERKS\] Perk One: 3/);
  });
});

describe('parseSiralimExport — tolerance, truncation and nether', () => {
  it('flags incomplete pastes as truncated without throwing', () => {
    const partialHeader = parseSiralimExport('========== CHARACTER ========== Iru, Animator Achievement Points: 1 / 2 ========== CREATURES ==========', data);
    expect(partialHeader.truncated).toBe(true);
    expect(partialHeader.characterName).toBe('Iru');
    expect(partialHeader.specId).toBe('spec:animator');
    expect(partialHeader.slots).toEqual([]);
    expect(partialHeader.warnings.some((w) => /truncated/i.test(w))).toBe(true);

    const danglingLabel = parseSiralimExport('Level 1 Animatus Personality: Clever Health: 1 Innate Trait: Brilliant Creation Artifact: Staff Spell Gems:', data);
    expect(danglingLabel.truncated).toBe(true);
    expect(danglingLabel.slots).toHaveLength(1);
    expect(danglingLabel.slots[0]!.creatureId).toBe('creature:animatus');
    expect(danglingLabel.warnings.some((w) => /Spell Gems/.test(w) || /truncated/i.test(w))).toBe(true);
  });

  it('keeps filled Nether Slot content unparsed, disabled and reported honestly', () => {
    const text = '========== CHARACTER ========== Iru, Animator ========== CREATURES ========== Level 1 Animatus Personality: Clever Animatus / Death Health: 1 Innate Trait: Brilliant Creation desc Artifact: Staff 10% Intelligence 10% Intelligence 10% Intelligence 10% Intelligence 10% Spell Potency 10% Arcane On Damage (Empty Trait Slot) Death Blossom Nether Stone: Unholy Might Spell Gems: Rapture Relic: Triumvir (Rank 1)';
    const draft = parseSiralimExport(text, data);
    const slot = draft.slots[0]!;
    expect(slot.artifact.netherState).toBe('unparsed');
    expect(slot.artifact.netherRaw[0]).toMatch(/Nether Stone/);
    expect(draft.unresolved.some((issue) => issue.kind === 'nether-unparsed')).toBe(true);
    expect(draft.unknownLines.some((line) => /Nether Stone/.test(line))).toBe(true);
    expect(draft.missingFields.join('\n')).toMatch(/Nether Stone blueprint/);
    const build = draftToBuild(draft, data, index);
    expect(build.party[0]!.nether.enabled).toBe(false);
    expect(build.party[0]!.notes).toMatch(/not parsed/i);
  });

  it('parses a non-empty artifact trait + spell slot and leaves missing sections empty', () => {
    const text = '========== CREATURES ========== Level 3 Animatus Personality: Clever Animatus / Death Health: 1 Innate Trait: Brilliant Creation desc Artifact: Shield 10% Defense 10% Defense 10% Defense 10% Defense 10% Spell Potency 10% Damage Reduction Hand of Light Chain Lightning (Empty Nether Slot) Spell Gems: Rapture';
    const draft = parseSiralimExport(text, data);
    expect(draft.characterName).toBeNull();
    expect(draft.specId).toBeNull();
    expect(draft.missingFields.join('\n')).toMatch(/Character name/);
    expect(draft.missingFields.join('\n')).toMatch(/Specialization/);
    const slot = draft.slots[0]!;
    expect(slot.artifact.traitId).toBe('trait:hand-of-light');
    expect(slot.artifact.spellSlotId).toBe('spell:chain-lightning');
    // Missing Artifact label entirely → pristine empty artifact (no artifact-tier error invented).
    const noArtifact = parseSiralimExport('========== CREATURES ========== Level 2 Animatus Personality: Clever Animatus / Death Health: 1 Innate Trait: Brilliant Creation desc Spell Gems: Rapture', data);
    const built = draftToBuild(noArtifact, data, index);
    expect(built.party[0]!.artifact).toMatchObject({ typeId: null, tier: 1, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null });
    expect(built.party[0]!.gems.map((gem) => gem.spellId)).toEqual(['spell:rapture', null, null]);
    expect(built.party[0]!.gemSlotBonus).toBeUndefined();
  });

  it('never throws on junk, empty or malformed input', () => {
    for (const input of ['', 'hello world', '==========', '========== CHARACTER ==========', 'Spell Gems: Innate Trait:', 'Level x Foo', '===== CREATURES ===== "quotes" \\ slashes \u0000 nulls', null as unknown as string, undefined as unknown as string]) {
      expect(() => parseSiralimExport(input, data)).not.toThrow();
      const draft = parseSiralimExport(input, data);
      expect(Array.isArray(draft.slots)).toBe(true);
      expect(Array.isArray(draft.unresolved)).toBe(true);
      expect(Array.isArray(draft.unknownLines)).toBe(true);
      expect(Array.isArray(draft.warnings)).toBe(true);
      expect(typeof draft.buildName).toBe('string');
      expect(() => draftToBuild(draft, data, index)).not.toThrow();
    }
  });

  it('drops a 7th+ creature with an honest extra-slot issue', () => {
    const one = 'Level 1 Animatus Personality: Clever Animatus / Death Health: 1 Innate Trait: Brilliant Creation desc Artifact: Staff 10% Intelligence 10% Intelligence 10% Intelligence 10% Intelligence 10% Spell Potency 10% Arcane On Damage (Empty Trait Slot) (Empty Spell Slot) (Empty Nether Slot) Spell Gems: Rapture';
    const draft = parseSiralimExport(`========== CREATURES ========== ${Array.from({ length: 7 }, () => one).join(' ------------------------ ')}`, data);
    expect(draft.slots).toHaveLength(6);
    expect(draft.unresolved.some((issue) => issue.kind === 'extra-slot')).toBe(true);
  });
});
