import { describe, expect, it } from 'vitest';
import { normalizeBuildGems, validateBuild, makeEmptyArtifact, makeEmptyGem, makeEmptyNether, createEmptyBuild } from './build';
import { encodeBuild } from './codec';
import {
  detectImportInput, looksLikeBuildShareInput, looksLikeMacroShareInput, looksLikeSiralimExportInput,
  looksLikeSiralimPlannerInput, plannerImportBuildName,
} from './importDetect';
import { encodeMacroShare } from './macroShare';
import { draftToBuild, parseSiralimExport, siralimExportBuildName } from './siralimExport';
import {
  PLANNER_IMPORT_MISSING_NOTE, importFromSiralimPlanner, md5Hex, parseSiralimPlannerLink, plannerRelicUid,
  plannerTraitUid,
} from './siralimPlannerImport';
import type { AppData } from './types';
import { testEnv } from './advisor/testFixtures';

const { data, index } = testEnv();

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

describe('in-game export detection and parsing', () => {
  it('detects export input with the right build name', () => {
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

  it('parses the supplied sample flat and multi-line and maps it to a Build honestly', () => {
    const draft = parseSiralimExport(SAMPLE, data);
    expect(draft).toMatchObject({
      characterName: 'Iru', specId: 'spec:animator', specName: 'Animator', gameVersion: '2.0.38',
      buildName: "Iru's Animator build", truncated: true, unresolved: [], unknownLines: [],
    });
    expect(draft.warnings.some((w) => /truncated/i.test(w))).toBe(true);
    expect(draft.slots).toHaveLength(1);
    const slot = draft.slots[0]!;
    expect(slot).toMatchObject({
      index: 0, level: 611, creatureId: 'creature:animatus', creatureName: 'Animatus', fusionId: null,
      personalityId: 'personality:clever', personalityName: 'Clever', raceClassRaw: 'Animatus / Death',
      innateTraitId: 'trait:brilliant-creation', innateTraitName: 'Brilliant Creation', hasStats: true,
    });
    expect(slot.artifact).toMatchObject({
      present: true, typeId: 'staff', typeName: 'Staff', traitId: null, spellSlotId: 'spell:death-blossom',
      spellSlotName: 'Death Blossom', netherState: 'empty', netherRaw: [],
      statSlots: ['artmod:intelligence', 'artmod:intelligence', 'artmod:intelligence'],
      trickSlots: ['artmod:spellpotency', 'artmod:arcaneondamage'],
    });
    expect(slot.artifact.statEntries).toHaveLength(4);
    expect(slot.artifact.statEntries.map((e) => e.rollPct)).toEqual([59, 59, 59, 59]);
    expect(slot.artifact.trickEntries.map((e) => e.modId)).toEqual(['artmod:spellpotency', 'artmod:arcaneondamage']);
    expect(slot.gems.map((g) => g.spellId)).toEqual(SAMPLE_GEMS);
    expect(slot.gems.every((g) => g.raw === null)).toBe(true);
    expect(slot.relics).toEqual([{ relicId: 'relic:triumvir', relicName: 'Triumvir', rawName: 'Triumvir', rank: 10, bearer: 0 }]);
    expect(draft.missingFields.join('\n')).toMatch(/Artifact tier/);
    expect(draft.missingFields.join('\n')).toMatch(/Spell Gem tiers/);
    expect(draft.missingFields.join('\n')).toMatch(/Spell Gem properties/);
    expect(draft.notes.some((note) => /Base stats/i.test(note))).toBe(true);
    expect(draft.notes.some((note) => /fusion partners/i.test(note))).toBe(true);
    expect(slot.notes.some((note) => /innate stat/i.test(note))).toBe(true);

    const build = draftToBuild(draft, data, index);
    expect(build).toMatchObject({ name: "Iru's Animator build", specializationId: 'spec:animator' });
    expect(build.party).toHaveLength(6);
    expect(build.party[0]).toMatchObject({ creatureId: 'creature:animatus', fusionId: null, personality: 'personality:clever', artifactTraitId: null, gemSlotBonus: 4 });
    expect(build.party[0].artifact).toEqual({
      typeId: 'staff', tier: 0, extraUpgrade: false,
      statSlots: ['artmod:intelligence', 'artmod:intelligence', 'artmod:intelligence'],
      trickSlots: ['artmod:spellpotency', 'artmod:arcaneondamage'], spellSlotId: 'spell:death-blossom',
    });
    expect(build.party[0].nether.enabled).toBe(false);
    expect(build.party[0].gems).toHaveLength(7);
    expect(build.party[0].gems.every((g) => g.tier === 0 && g.propertyIds.every((p) => p === null))).toBe(true);
    expect(build.relics).toEqual([{ id: 'export_relic_0_triumvir', relicId: 'relic:triumvir', bearer: 0, rank: 10 }]);
    expect(build.party[0].notes).toMatch(/In-game export/);
    expect(build.notes).toMatch(/Imported from Siralim in-game export \(Iru, Animator\)/);
    expect(build.notes).not.toMatch(/Unresolved \(left empty\)/);
    expect(normalizeBuildGems(build, data, index).party[0].gems).toHaveLength(7);
    const issueIds = validateBuild(build, data, index).map((issue) => issue.id);
    for (const id of ['slot-1-artifact-tier', 'slot-1-artifact-spell-locked', 'slot-1-gem-tier-0', 'slot-1-gem-tier-6']) {
      expect(issueIds).toContain(id);
    }
    expect(issueIds).not.toContain('slot-1-gems-overflow');
    expect(issueIds).not.toContain('slot-1-creature-bad');

    const multi = parseSiralimExport(SAMPLE_MULTILINE, data);
    for (const parsed of [draft, multi]) {
      expect(parsed.slots[0]).toMatchObject({
        creatureId: 'creature:animatus', personalityId: 'personality:clever', innateTraitId: 'trait:brilliant-creation',
        artifact: { typeId: 'staff', spellSlotId: 'spell:death-blossom' },
      });
      expect(parsed.slots[0].gems.map((g) => g.spellId)).toEqual(SAMPLE_GEMS);
      expect(parsed.truncated).toBe(true);
    }
    expect(parseSiralimExport(`  ${SAMPLE_MULTILINE.replace(/\n/g, '   ')}  `, data).slots[0]).toMatchObject({
      creatureId: 'creature:animatus', gems: expect.arrayContaining([]),
    });
  });

  it('parses multi-creature dual-stat exports and records unresolved values with suggestions', () => {
    const draft = parseSiralimExport(MULTI_CREATURE, data);
    expect(draft).toMatchObject({ characterName: 'Tester', specId: 'spec:hell-knight', unresolved: [] });
    expect(draft.slots).toHaveLength(2);
    const [first, second] = draft.slots;
    expect(first).toMatchObject({
      creatureId: 'creature:aegis-angel', level: 12, personalityId: 'personality:brave',
      raceClassRaw: 'Aegis Angel / Life', innateTraitId: 'trait:hand-of-light',
    });
    expect(first!.artifact).toMatchObject({
      typeId: 'sword', statSlots: ['artmod:healthattack', 'artmod:attack', 'artmod:speed'],
      trickSlots: ['artmod:attackdamage', 'artmod:criticalchance'], spellSlotId: 'spell:chain-lightning',
    });
    expect(first!.gems.map((g) => g.spellId)).toEqual(['spell:meteor-shower', 'spell:death-blossom', 'spell:chain-lightning']);
    expect(first!.relics[0]).toMatchObject({ relicId: 'relic:fable', rank: 4, bearer: 0 });
    expect(second).toMatchObject({
      creatureId: 'creature:aspect-of-change', personalityId: 'personality:careful', innateTraitId: 'trait:call-of-evolution',
    });
    expect(second!.artifact).toMatchObject({
      typeId: 'helmet', statSlots: ['artmod:defense', 'artmod:health', 'artmod:defense'],
      trickSlots: ['artmod:spellpotency', 'artmod:dodgechance'], spellSlotId: 'spell:awakened-nether-orbs',
    });
    expect(second!.gems.map((g) => g.spellId)).toEqual(['spell:breath-of-life', 'spell:cloud-of-embers']);
    expect(second!.relics[0]).toMatchObject({ relicId: 'relic:salus', rank: 2, bearer: 1 });
    const build = draftToBuild(draft, data, index);
    expect(build).toMatchObject({ specializationId: 'spec:hell-knight' });
    expect(build.party[0]).toMatchObject({ creatureId: 'creature:aegis-angel', artifact: { typeId: 'sword' } });
    expect(build.party[1]).toMatchObject({ creatureId: 'creature:aspect-of-change', artifact: { typeId: 'helmet' } });
    expect(build.party[1].gems).toHaveLength(3);
    expect(build.party[1].gems[2].spellId).toBeNull();
    expect(build.relics.map((r) => [r.relicId, r.bearer])).toEqual([['relic:fable', 0], ['relic:salus', 1]]);

    const flattened = '========== CHARACTER ========== Tester, Hell Knight ========== CREATURES ========== Level 1 Animatus Personality: Clever Animatus / Death Health: 1 Innate Trait: Brilliant Creation desc Artifact: Staff 10% Intelligence 10% Intelligence 10% Intelligence 10% Intelligence 10% Spell Potency 10% Arcane On Damage (Empty Trait Slot) Death Blossom (Empty Nether Slot) Spell Gems: Rapture Relic: Fable (Rank 1) Level 2 Aegis Angel Personality: Brave Aegis Angel / Life Health: 1 Innate Trait: Hand of Light desc Artifact: Shield 10% Defense 10% Defense 10% Defense 10% Defense 10% Spell Potency 10% Damage Reduction (Empty Trait Slot) (Empty Spell Slot) (Empty Nether Slot) Spell Gems: Chain Lightning Relic: Salus (Rank 2)';
    const split = parseSiralimExport(flattened, data);
    expect(split.slots).toHaveLength(2);
    expect(split.unresolved).toEqual([]);
    expect(split.slots[0]).toMatchObject({ creatureId: 'creature:animatus', artifact: { spellSlotId: 'spell:death-blossom' } });
    expect(split.slots[1]).toMatchObject({
      creatureId: 'creature:aegis-angel',
      artifact: { typeId: 'shield', trickSlots: ['artmod:spellpotency', 'artmod:damagereduction'], spellSlotId: null },
    });

    const unknown = parseSiralimExport(UNKNOWN_NAMES, data);
    expect(unknown).toMatchObject({ truncated: false, characterName: 'Nobody', specId: null, specName: null });
    const slot = unknown.slots[0]!;
    expect(slot).toMatchObject({
      creatureId: null, rawCreatureName: 'Zorgblat', personalityId: null, innateTraitId: null,
      artifact: { typeId: null, rawType: 'Wand', statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
      relics: [],
    });
    expect(slot.gems.map((g) => g.spellId)).toEqual(['spell:rapture', null]);
    expect(slot.gems[1].raw).toBe('Xyzzy Blah');
    expect(unknown.unresolved.map((i) => i.kind).sort()).toEqual([
      'unknown-artifact-mod', 'unknown-artifact-type', 'unknown-creature', 'unknown-gem',
      'unknown-personality', 'unknown-relic', 'unknown-spec', 'unknown-trait',
    ]);
    expect(unknown.unresolved.find((i) => i.kind === 'unknown-trait')).toMatchObject({
      raw: 'Brilliant Creatoin', suggestion: 'Brilliant Creation',
    });
    expect(unknown.unresolved.find((i) => i.kind === 'unknown-relic')).toMatchObject({ raw: 'Triumvirr', suggestion: 'Triumvir' });
    expect(unknown.sections).toEqual(['CHARACTER', 'CREATURES', 'PERKS']);
    expect(unknown.unknownLines).toContain('[PERKS] Perk One: 3');
    expect(unknown.notes.some((note) => /Section “PERKS” is not parsed yet/.test(note))).toBe(true);
    const built = draftToBuild(unknown, data, index);
    expect(built.party[0].creatureId).toBeNull();
    expect('personality' in built.party[0]).toBe(false);
    expect(built.party[0].artifact).toMatchObject({ typeId: null, tier: 0 });
    expect(built.party[0].gems[1]).toMatchObject({ spellId: null, tier: 0 });
    expect(built.party[0].notes).toMatch(/Zorgblat/);
    expect(built.notes).toMatch(/Unresolved \(left empty\)/);
    expect(built.notes).toMatch(/\[PERKS\] Perk One: 3/);
  });

  it('handles truncation, unparsed Nether content, artifact traits, extra slots and junk input', () => {
    const header = parseSiralimExport('========== CHARACTER ========== Iru, Animator Achievement Points: 1 / 2 ========== CREATURES ==========', data);
    expect(header).toMatchObject({ truncated: true, characterName: 'Iru', specId: 'spec:animator', slots: [] });
    expect(header.warnings.some((w) => /truncated/i.test(w))).toBe(true);
    const dangling = parseSiralimExport('Level 1 Animatus Personality: Clever Health: 1 Innate Trait: Brilliant Creation Artifact: Staff Spell Gems:', data);
    expect(dangling.truncated).toBe(true);
    expect(dangling.slots[0].creatureId).toBe('creature:animatus');
    expect(dangling.warnings.some((w) => /Spell Gems/.test(w) || /truncated/i.test(w))).toBe(true);

    const netherText = '========== CHARACTER ========== Iru, Animator ========== CREATURES ========== Level 1 Animatus Personality: Clever Animatus / Death Health: 1 Innate Trait: Brilliant Creation desc Artifact: Staff 10% Intelligence 10% Intelligence 10% Intelligence 10% Intelligence 10% Spell Potency 10% Arcane On Damage (Empty Trait Slot) Death Blossom Nether Stone: Unholy Might Spell Gems: Rapture Relic: Triumvir (Rank 1)';
    const nether = parseSiralimExport(netherText, data);
    expect(nether.slots[0].artifact.netherState).toBe('unparsed');
    expect(nether.slots[0].artifact.netherRaw[0]).toMatch(/Nether Stone/);
    expect(nether.unresolved.some((issue) => issue.kind === 'nether-unparsed')).toBe(true);
    expect(nether.unknownLines.some((line) => /Nether Stone/.test(line))).toBe(true);
    expect(nether.missingFields.join('\n')).toMatch(/Nether Stone blueprint/);
    const netherBuild = draftToBuild(nether, data, index);
    expect(netherBuild.party[0].nether.enabled).toBe(false);
    expect(netherBuild.party[0].notes).toMatch(/not parsed/i);

    const traitText = '========== CREATURES ========== Level 3 Animatus Personality: Clever Animatus / Death Health: 1 Innate Trait: Brilliant Creation desc Artifact: Shield 10% Defense 10% Defense 10% Defense 10% Defense 10% Spell Potency 10% Damage Reduction Hand of Light Chain Lightning (Empty Nether Slot) Spell Gems: Rapture';
    const traitDraft = parseSiralimExport(traitText, data);
    expect(traitDraft.characterName).toBeNull();
    expect(traitDraft.missingFields.join('\n')).toMatch(/Character name/);
    expect(traitDraft.slots[0].artifact).toMatchObject({ traitId: 'trait:hand-of-light', spellSlotId: 'spell:chain-lightning' });
    const noArtifact = parseSiralimExport('========== CREATURES ========== Level 2 Animatus Personality: Clever Animatus / Death Health: 1 Innate Trait: Brilliant Creation desc Spell Gems: Rapture', data);
    const built = draftToBuild(noArtifact, data, index);
    expect(built.party[0].artifact).toMatchObject({ typeId: null, tier: 1, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null });
    expect(built.party[0].gems.map((g) => g.spellId)).toEqual(['spell:rapture', null, null]);
    expect(built.party[0].gemSlotBonus).toBeUndefined();

    for (const input of ['', 'hello world', '==========', '========== CHARACTER ==========', 'Spell Gems: Innate Trait:', 'Level x Foo', '===== CREATURES ===== "quotes" \\ slashes \u0000 nulls', null as unknown as string, undefined as unknown as string]) {
      expect(() => parseSiralimExport(input, data)).not.toThrow();
      const parsed = parseSiralimExport(input, data);
      expect(Array.isArray(parsed.slots) && Array.isArray(parsed.unresolved) && Array.isArray(parsed.unknownLines) && Array.isArray(parsed.warnings)).toBe(true);
      expect(() => draftToBuild(parsed, data, index)).not.toThrow();
    }
    const one = 'Level 1 Animatus Personality: Clever Animatus / Death Health: 1 Innate Trait: Brilliant Creation desc Artifact: Staff 10% Intelligence 10% Intelligence 10% Intelligence 10% Intelligence 10% Spell Potency 10% Arcane On Damage (Empty Trait Slot) (Empty Spell Slot) (Empty Nether Slot) Spell Gems: Rapture';
    const seven = parseSiralimExport(`========== CREATURES ========== ${Array.from({ length: 7 }, () => one).join(' ------------------------ ')}`, data);
    expect(seven.slots).toHaveLength(6);
    expect(seven.unresolved.some((issue) => issue.kind === 'extra-slot')).toBe(true);
  });
});

const PLANNER_BASE = 'https://berated-bert.github.io/siralim-planner/';
function encodeTokens(tokens: readonly (string | null)[], width: number): string {
  return tokens.map((token) => (token === null ? '_' : token.padEnd(width, '_').slice(0, width))).join('');
}
function bTokens(tokens: readonly (string | null)[]): string {
  return encodeTokens(Array.from({ length: 18 }, (_, i) => tokens[i] ?? null), 6);
}
function nTokens(tokens: readonly (string | null)[]): string {
  return encodeTokens(Array.from({ length: 18 }, (_, i) => tokens[i] ?? null), 6);
}
function plannerLink(params: { b?: string; s?: string; a?: string; r?: string; n?: string }): string {
  const search = new URLSearchParams();
  for (const key of ['b', 's', 'a', 'r', 'n'] as const) {
    const value = params[key];
    if (value !== undefined) search.set(key, value);
  }
  return `${PLANNER_BASE}?${search.toString()}`;
}
function traitUidById(id: string): string {
  const trait = data.traits.find((item) => item.id === id);
  if (!trait) throw new Error(`missing trait ${id}`);
  return plannerTraitUid(trait.family, trait.creature, trait.name);
}
const CONSTRUCTED_B = `${plannerTraitUid('Abomination', 'Abomination Brute', 'Flesh Rot')}${plannerTraitUid('Abomination', 'Abomination Volatile', 'Quell')}${plannerTraitUid('Avatar', 'Azural', 'Wintermaul')}${'_'.repeat(15)}`;
const CONSTRUCTED_LINK = `${PLANNER_BASE}?b=${CONSTRUCTED_B}&s=DE&a=DEA&r=el______`;

describe('Siralim Planner import helpers and link import', () => {
  it('computes MD5 trait/relic UIDs and parses Planner links', () => {
    expect(md5Hex('')).toBe('d41d8cd98f00b204e9800998ecf8427e');
    expect(md5Hex('abc')).toBe('900150983cd24fb0d6963f7d28e17f72');
    expect(plannerTraitUid('Abomination', 'Abomination Brute', 'Flesh Rot')).toBe('2788f5');
    expect(plannerTraitUid('Abomination', 'Abomination Volatile', 'Quell')).toBe('63ce50');
    expect(plannerTraitUid('Avatar', 'Azural', 'Wintermaul')).toBe('7b8ec7');
    expect(plannerTraitUid('Exotic', 'Phenominal Possum', "Don't Touch My Garbage")).toBe('c24a96');
    expect(plannerTraitUid('Mireling', 'Mireling Dart Frog', 'Scoundrel Strike')).toBe('bf6ae8');
    expect(plannerRelicUid('5740-NG, Impenetrable Plate of 4080')).toBe('el');
    const uids = data.relics.map((relic) => plannerRelicUid((relic as any).title || relic.name));
    expect(uids.every((uid) => uid !== null && /^[a-z]{2}$/.test(uid))).toBe(true);
    expect(new Set(uids).size).toBe(data.relics.length);
    expect(plannerRelicUid('short')).toBeNull();
    const parsed = parseSiralimPlannerLink(CONSTRUCTED_LINK);
    expect(parsed).toMatchObject({ ok: true, params: { b: CONSTRUCTED_B, s: 'DE' } });
    expect(parseSiralimPlannerLink(`?b=${CONSTRUCTED_B}&s=DE`).ok).toBe(true);
    expect(parseSiralimPlannerLink(`b=${CONSTRUCTED_B}`).ok).toBe(true);
    expect(parseSiralimPlannerLink('https://example.com/siralim-planner/?b=abc').ok).toBe(false);
    expect(parseSiralimPlannerLink('https://berated-bert.github.io/other/?b=abc').ok).toBe(false);
    expect(parseSiralimPlannerLink('not a link').ok).toBe(false);
  });

  it('maps links into Defiler drafts with defaults left empty and accepts trailing underscore forms', () => {
    for (const link of [CONSTRUCTED_LINK, plannerLink({ b: CONSTRUCTED_B, s: 'DE', a: 'DEA', r: 'el______' }), `?b=${CONSTRUCTED_B}&s=DE&a=DEA&r=el_____`]) {
      const result = importFromSiralimPlanner(link, data);
      expect(result).toMatchObject({ ok: true, unresolved: [], notes: [PLANNER_IMPORT_MISSING_NOTE] });
      const draft = result.draft!;
      expect(draft).toMatchObject({
        name: 'Siralim Planner import', notes: PLANNER_IMPORT_MISSING_NOTE, specializationId: 'spec:defiler',
        anointments: ['perk:defiler:anemia'], perkRanks: {}, ascensionAllSpecs: false, cardTargets: {}, guildTargets: {},
        relics: [{ id: 'planner_relic_0_5740-ng', relicId: 'relic:5740-ng', bearer: 0, rank: 1 }],
      });
      const slot = draft.party[0]!;
      expect(slot).toMatchObject({
        creatureId: 'creature:abomination-brute', fusionId: 'creature:abomination-volatile',
        artifactTraitId: 'trait:wintermaul', artifact: makeEmptyArtifact(), nether: makeEmptyNether(),
      });
      expect(slot.gems).toEqual([makeEmptyGem(), makeEmptyGem(), makeEmptyGem()]);
      expect(slot.personality).toBeUndefined();
      expect(slot.gemSlotBonus).toBeUndefined();
      for (const other of draft.party.slice(1)) {
        expect(other).toMatchObject({ creatureId: null, fusionId: null, artifactTraitId: null });
        expect(other.nether.enabled).toBe(false);
      }
      expect(result.members[0]).toMatchObject({
        creatureId: 'creature:abomination-brute', creatureName: 'Abomination Brute',
        fusionId: 'creature:abomination-volatile', fusionName: 'Abomination Volatile',
        artifactTraitId: 'trait:wintermaul', artifactTraitName: 'Wintermaul', relicId: 'relic:5740-ng',
        raw: { innateUid: '2788f5' },
      });
      expect(result.preview).toMatchObject({
        specializationId: 'spec:defiler', specializationName: 'Defiler',
        anointmentIds: ['perk:defiler:anemia'], anointmentNames: ['Anemia'],
      });
      expect(result.summary).toEqual({
        memberCount: 1, fusionCount: 1, artifactTraitCount: 1, netherTraitCount: 0, relicCount: 1, anointmentCount: 1, unresolvedCount: 0,
      });
    }
  });

  it('imports the Grovetender research example, n= nether slots and spelling aliases', () => {
    const ownedTraits = data.creatures.slice(0, 17).map((creature) => data.traits.find((trait) => trait.id === creature.traitId)!);
    const tokens: (string | null)[] = ownedTraits.map((trait) => plannerTraitUid(trait.family, trait.creature, trait.name));
    tokens.push(null);
    const nether = Array.from({ length: 18 }, () => null as string | null);
    nether[5] = traitUidById('trait:pilgrimage');
    const result = importFromSiralimPlanner(plannerLink({ b: bTokens(tokens), s: 'GR', a: 'CAKASASBAWRMSMG', n: nTokens(nether) }), data);
    expect(result).toMatchObject({ ok: true, unresolved: [] });
    expect(result.draft!.specializationId).toBe('spec:grovetender');
    expect(result.draft!.anointments).toEqual([
      'perk:cabalist:shimmer', 'perk:astrologer:ascendant', 'perk:shadowbringer:arrogance-is-confidence',
      'perk:windrunner:singleton', 'perk:siegemaster:lucidity',
    ]);
    expect(result.preview!.anointmentNames).toEqual(['Shimmer', 'Ascendant', 'Arrogance Is Confidence', 'Singleton', 'Lucidity']);
    expect(result.summary).toMatchObject({
      memberCount: 6, fusionCount: 6, artifactTraitCount: 5, netherTraitCount: 1, anointmentCount: 5, unresolvedCount: 0,
    });
    expect(result.draft!.party[1].nether).toMatchObject({ enabled: true, traitIds: [null, null, 'trait:pilgrimage'] });
    expect(result.members[1].netherTraitNames).toEqual([null, null, 'Pilgrimage']);

    const laidOut = Array.from({ length: 18 }, () => null as string | null);
    laidOut[0] = traitUidById('trait:pilgrimage');
    laidOut[2 * 3 + 1] = traitUidById('trait:adept-wizarding');
    laidOut[5 * 3 + 2] = traitUidById('trait:quell');
    const netherResult = importFromSiralimPlanner(plannerLink({ b: bTokens([]), n: nTokens(laidOut) }), data);
    expect(netherResult.unresolved).toEqual([]);
    expect(netherResult.draft!.party[0].nether).toMatchObject({ enabled: true, traitIds: ['trait:pilgrimage', null, null] });
    expect(netherResult.draft!.party[2].nether).toMatchObject({ enabled: true, traitIds: [null, 'trait:adept-wizarding', null] });
    expect(netherResult.draft!.party[5].nether).toMatchObject({ enabled: true, traitIds: [null, null, 'trait:quell'] });
    expect(netherResult.draft!.party[1].nether.enabled).toBe(false);
    expect(netherResult.summary.netherTraitCount).toBe(3);

    const aliases = importFromSiralimPlanner(plannerLink({ b: bTokens(['bf6ae8', 'c24a96']) }), data);
    expect(aliases.unresolved).toEqual([]);
    expect(aliases.draft!.party[0]).toMatchObject({ creatureId: 'creature:mireling-dart-frog', fusionId: 'creature:phenominal-possum' });
    expect(aliases.members[0].raw.fusedUid).toBe('c24a96');
  });
});

describe('Siralim Planner import edge cases', () => {
  it('handles trait ownership, unknown UIDs, ambiguity and malformed b= strings', () => {
    const backerUid = traitUidById('trait:adept-wizarding');
    const tokens = Array.from({ length: 18 }, () => null as string | null);
    tokens[0] = backerUid;
    tokens[5] = backerUid;
    const notOwned = importFromSiralimPlanner(plannerLink({ b: bTokens(tokens) }), data);
    expect(notOwned.ok).toBe(true);
    expect(notOwned.unresolved).toMatchObject([{ kind: 'trait-not-owned', field: 'b', member: 0, slot: 'innate trait', raw: backerUid }]);
    expect(notOwned.unresolved[0].message).toContain('not an innate trait of any Atlas creature');
    expect(notOwned.draft!.party[0].creatureId).toBeNull();
    expect(notOwned.draft!.party[1].artifactTraitId).toBe('trait:adept-wizarding');
    expect(notOwned.summary).toMatchObject({ artifactTraitCount: 1, memberCount: 0 });

    const unknown = importFromSiralimPlanner(plannerLink({ b: bTokens(['ffffff']) }), data);
    expect(unknown.ok).toBe(true);
    expect(unknown.unresolved[0]).toMatchObject({ kind: 'unknown-trait', field: 'b', member: 0, slot: 'innate trait', raw: 'ffffff' });
    expect(unknown.members[0].raw.innateUid).toBe('ffffff');

    const duplicateData = {
      ...data,
      creatures: [...data.creatures, { ...data.creatures.find((c) => c.traitId === 'trait:flesh-rot')!, id: 'creature:abomination-brute-copy', name: 'Abomination Brute Copy' }],
    } as unknown as AppData;
    const ambiguous = importFromSiralimPlanner(plannerLink({ b: bTokens(['2788f5', '63ce50']) }), duplicateData);
    expect(ambiguous.unresolved).toMatchObject([{
      kind: 'ambiguous-owner', member: 0, slot: 'innate trait', raw: '2788f5',
      candidates: ['creature:abomination-brute', 'creature:abomination-brute-copy'],
    }]);
    expect(ambiguous.draft!.party[0]).toMatchObject({ creatureId: null, fusionId: 'creature:abomination-volatile' });

    const missing = importFromSiralimPlanner(`${PLANNER_BASE}?s=DE`, data);
    expect(missing).toMatchObject({ ok: false, draft: null });
    expect(missing.error).toContain('missing the b=');
    expect(missing.unresolved[0].kind).toBe('link');
    const truncated = importFromSiralimPlanner(plannerLink({ b: '2788f5', s: 'DE' }), data);
    expect(truncated.ok).toBe(true);
    expect(truncated.draft!.party[0]).toMatchObject({ creatureId: 'creature:abomination-brute', fusionId: null });
    expect(truncated.unresolved.some((i) => i.kind === 'truncated' && i.field === 'b')).toBe(true);
    const malformed = importFromSiralimPlanner(plannerLink({ b: `2788f5ab_${'_'.repeat(16)}`, s: 'DE' }), data);
    expect(malformed.draft!.party[0].creatureId).toBe('creature:abomination-brute');
    expect(malformed.unresolved.some((i) => i.kind === 'malformed' && i.field === 'b')).toBe(true);
    const badShape = importFromSiralimPlanner(plannerLink({ b: `zzzzzz${'_'.repeat(17)}` }), data);
    expect(badShape.unresolved.some((i) => i.kind === 'malformed')).toBe(true);
    expect(badShape.draft!.party[0].creatureId).toBeNull();
    const extraSlots = importFromSiralimPlanner(plannerLink({ b: `${bTokens(['2788f5'])}2788f5` }), data);
    expect(extraSlots.unresolved.some((i) => i.kind === 'extra-slot')).toBe(true);
  });

  it('handles anointments, specs, relics and bare/unsupported links', () => {
    const purge = importFromSiralimPlanner(plannerLink({ b: bTokens([]), s: 'SM', a: 'SMK' }), data);
    expect(purge.unresolved).toHaveLength(1);
    expect(purge.unresolved[0]).toMatchObject({ kind: 'anointment-unresolved', field: 'a', raw: 'SMK' });
    expect(purge.unresolved[0].message).toContain('Purge');
    expect(purge.draft!.anointments).toEqual([]);
    const aliases = importFromSiralimPlanner(plannerLink({ b: bTokens([]), a: 'REHPANDRNANOBRL' }), data);
    expect(aliases.unresolved).toEqual([]);
    expect(aliases.draft!.anointments).toEqual([
      'perk:reaver:red-eye-fight', 'perk:paladin:divine-wrath', 'perk:druid:sovereignty',
      'perk:animator:thrive-on-death', 'perk:brewmaster:on-the-house',
    ]);
    const mixed = importFromSiralimPlanner(plannerLink({ b: bTokens([]), s: 'ZZ', a: 'DEADEA1ZZZ' }), data);
    expect(mixed.unresolved.map((issue) => issue.kind)).toEqual(['unknown-spec', 'malformed', 'duplicate-anointment', 'unknown-anointment']);
    expect(mixed.draft).toMatchObject({ specializationId: null, anointments: ['perk:defiler:anemia'] });
    const badRelics = importFromSiralimPlanner(plannerLink({ b: bTokens([]), r: 'e1zz' }), data);
    expect(badRelics.unresolved.map((issue) => issue.kind)).toEqual(['malformed', 'unknown-relic']);
    expect(badRelics.draft!.relics).toEqual([]);
    expect(importFromSiralimPlanner(plannerLink({ b: bTokens([]), r: 'e' }), data).unresolved.some((i) => i.kind === 'truncated' && i.field === 'r')).toBe(true);
    const partialRelic = importFromSiralimPlanner(plannerLink({ b: bTokens([]), r: '__re__' }), data);
    expect(partialRelic.unresolved).toEqual([]);
    expect(partialRelic.draft!.relics[0]).toMatchObject({ relicId: 'relic:wintermaul', bearer: 2, rank: 1 });
    for (const input of ['', '   ', 'https://example.com/', 'https://berated-bert.github.io/siralim-planner/']) {
      const result = importFromSiralimPlanner(input, data);
      expect(result).toMatchObject({ ok: false, draft: null, members: [] });
      expect(result.error).toBeTruthy();
    }
  });
});

describe('Home import detection precedence', () => {
  const PLANNER_SAMPLE = 'https://berated-bert.github.io/siralim-planner/?b=2788f563ce507b8ec7_______________&s=DE&a=DEA&r=el______';
  const MACRO = {
    id: 'macro_a', name: 'Opening Turn',
    lines: [{ testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '20', actionId: 'attack', actionParam: 'random-enemy' }],
  };
  const MACRO_TEXT = 'Opening Turn\nIf this creature has > 20% Health, attack a random enemy';

  it('classifies planner, macro share, build codes and macro vs guide text (no build JSON)', () => {
    expect(detectImportInput(PLANNER_SAMPLE).kind).toBe('planner');
    expect(detectImportInput(`?b=2788f563ce507b8ec7_______________&s=DE`).kind).toBe('planner');
    expect(detectImportInput('b=2788f563ce507b8ec7_______________').kind).toBe('planner');
    expect(looksLikeSiralimPlannerInput('https://berated-bert.github.io/siralim-planner/?b=broken&s=ZZ')).toBe(true);
    expect(detectImportInput('https://berated-bert.github.io/siralim-planner/?b=broken&s=ZZ').kind).toBe('planner');
    expect(looksLikeSiralimPlannerInput('https://example.com/siralim-planner/?b=abc')).toBe(false);
    expect(looksLikeSiralimPlannerInput('https://example.com/?b=abc')).toBe(false);

    const code = encodeMacroShare(MACRO);
    expect(looksLikeMacroShareInput(code)).toBe(true);
    expect(detectImportInput(code).kind).toBe('macro-share');
    expect(detectImportInput(`https://atlas.example/#/macro/import/${code}`).kind).toBe('macro-share');
    expect(detectImportInput(`https://atlas.example/?code=${code}`).kind).toBe('macro-share');

    const buildCode = encodeBuild(createEmptyBuild('test'));
    expect(buildCode.startsWith('SA1')).toBe(true);
    expect(looksLikeBuildShareInput(buildCode)).toBe(true);
    expect(detectImportInput(buildCode).kind).toBe('build-code');
    expect(detectImportInput(`https://atlas.example/#/import/${buildCode}`).kind).toBe('build-code');
    expect(detectImportInput('{"version":1,"builds":[]}').kind).toBe('unknown');
    expect(detectImportInput('  { "name": "x" }').kind).toBe('unknown');

    expect(detectImportInput(MACRO_TEXT).kind).toBe('macro-text');
    expect(detectImportInput(`# comment\n\n${MACRO_TEXT}`).kind).toBe('macro-text');
    expect(detectImportInput('If this creature has > 20% Health, attack a random enemy').kind).toBe('unknown');
    expect(detectImportInput('If this creature has > 20% Health, attack a random enemy\nIf this creature has < 50% Health, defend').kind).toBe('in-game-text');
    expect(detectImportInput('Macros let you automate combat.\nEach macro can hold many lines.').kind).toBe('in-game-text');
    expect(detectImportInput([
      'Parts of a Macro',
      'For example, one line might read "If this creature has > 20% Health, attack a random enemy".',
      'If any one line returns a positive result, the creature will perform the action.',
    ].join('\n')).kind).toBe('in-game-text');
    expect(detectImportInput('some random single line').kind).toBe('unknown');
    expect(detectImportInput('   ').kind).toBe('empty');
    expect(detectImportInput('').kind).toBe('empty');
    const res = importFromSiralimPlanner(PLANNER_SAMPLE, data);
    expect(res.ok).toBe(true);
    expect(plannerImportBuildName(res.preview)).toBe('Planner import — Defiler');
    expect(plannerImportBuildName(null)).toBe('Planner import — Unknown spec');
    expect(plannerImportBuildName({ specializationName: null })).toBe('Planner import — Unknown spec');
  });

  it('detects Siralim exports after macro text and before generic in-game text', () => {
    const flatSample = '========== CHARACTER ========== Iru, Animator Achievement Points: 514 / 5285 (9%) ========== CREATURES ========== Level 611 Animatus Personality: Clever Artifact: Staff (Empty Trait Slot) Death Blossom (Empty Nether Slot) Spell Gems: Rapture Death Blossom Relic: Triumvir (Rank 10)';
    const labelledOnly = 'Level 3 Animatus\nPersonality: Clever\nInnate Trait: Brilliant Creation\nSpell Gems: Rapture';
    expect(detectImportInput(flatSample).kind).toBe('siralim-export');
    expect(detectImportInput(labelledOnly).kind).toBe('siralim-export');
    expect(detectImportInput('========== CREATURES ========== anything').kind).toBe('siralim-export');
    expect(detectImportInput('========== CHARACTER ==========').kind).toBe('siralim-export');
    expect(detectImportInput('Spell Gems: Rapture\nInnate Trait: Brilliant Creation').kind).toBe('siralim-export');
    expect(detectImportInput('Spell Gems are crafted at Rhea.\nInnate Trait text is shown in the Codex.').kind).toBe('in-game-text');
    expect(detectImportInput('Spell Gems are crafted at Rhea.').kind).toBe('unknown');
    expect(detectImportInput(PLANNER_SAMPLE).kind).toBe('planner');
    expect(detectImportInput(encodeMacroShare(MACRO)).kind).toBe('macro-share');
    expect(detectImportInput('{"version":1,"builds":[]}').kind).toBe('unknown');
    expect(detectImportInput(encodeBuild(createEmptyBuild('test'))).kind).toBe('build-code');
    expect(detectImportInput(`${MACRO_TEXT}\nSpell Gems: Rapture\nInnate Trait: Brilliant Creation`).kind).toBe('macro-text');
  });
});
