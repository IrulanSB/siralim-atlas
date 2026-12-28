// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import LZString from 'lz-string';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SHARE_PREFIX, buildShareUrl, decodeBuild, encodeBuild, type DecodeResult } from './codec';
import { createEmptyBuild, makeEmptyArtifact, makeEmptyGem, makeEmptyNether, validateBuild } from './build';
import { buildIndexes } from './data';
import { migrateStoredBuilds } from './buildMigration';
import type { AppData, Build, DataIndexes } from './types';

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
  sharedBuilds: readShard<AppData['sharedBuilds']>('sharedBuilds'),
  scenarios: readShard<AppData['scenarios']>('scenarios'),
};
const index: DataIndexes = buildIndexes(data);

const PROP_INCREASED_HEALING = 'gemprop:increasedhealing';
const PROP_CAST_TWICE = 'gemprop:caststwice';
const PROP_SINGULAR = 'gemprop:singular';

/** A fully populated, legally valid build that touches every plan field. */
function populatedBuild(): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Full Atlas Build — ✓ "quoted" #hash');
  b.notes = 'Notes with unicode ✓ — ünïcode and symbols #/import/?code=SA1.';
  b.specializationId = 'spec:cleric';
  b.perkRanks = {
    'perk:cleric:greater-healing': 10,
    'perk:cleric:consecrated-ground': 1,
    'perk:hell-knight:blazing-soul': 1, // inactive spec: preserved verbatim
  };
  b.perkOrder = ['perk:cleric:consecrated-ground', 'perk:cleric:greater-healing'];
  b.anointments = ['perk:astrologer:ascendant', 'perk:astrologer:cusp'];
  b.ascensionAllSpecs = true;
  b.cardTargets = { 'cardset:angel': 2, 'cardset:unicorn': 3 };
  b.guildTargets = { life: 10, chaos: 0 };
  b.relics = [
    { id: 'relic_plan_a', relicId: 'relic:arbiter', bearer: 0, rank: 40 },
    { id: 'relic_plan_b', relicId: 'relic:amalgam', bearer: 1, rank: 1 },
  ];
  b.party[0] = {
    id: 'slot_full_0',
    creatureId: 'creature:aegis-angel',
    fusionId: 'creature:diamond-paragon',
    artifactTraitId: 'trait:lord-of-the-castle',
    notes: 'Full slot notes',
    artifact: {
      typeId: 'shield',
      tier: 50,
      extraUpgrade: true,
      statSlots: ['artmod:health', 'artmod:defense', 'artmod:healthdefense'],
      trickSlots: ['artmod:spellgemslots', 'artmod:damagereduction'],
      spellSlotId: 'spell:major-healing',
    },
    nether: {
      enabled: true,
      rarity: 180,
      traitIds: ['trait:bulwark', 'trait:vigor', null],
      spellIds: ['spell:minor-healing', null, null],
      extraGemSlots: 2,
      note: 'Nether roll target',
    },
    gems: [
      { spellId: 'spell:healing', tier: 15, propertyIds: [PROP_INCREASED_HEALING, PROP_CAST_TWICE, PROP_SINGULAR] },
      makeEmptyGem(),
      makeEmptyGem(),
      makeEmptyGem(),
      makeEmptyGem(),
      makeEmptyGem(),
    ], // 3 base + 1 trick + 2 Nether
  };
  b.party[1] = {
    id: 'slot_full_1',
    creatureId: 'creature:asura-blooddrinker',
    fusionId: null,
    artifactTraitId: null,
    artifact: {
      typeId: 'sword',
      tier: 25,
      extraUpgrade: false,
      statSlots: [null, 'artmod:attackspeed', null],
      trickSlots: [null, 'artmod:spellgemslots'],
      spellSlotId: null,
    },
    nether: makeEmptyNether(),
    gems: [
      { spellId: 'spell:chaos-bolt', tier: 10, propertyIds: ['gemprop:increaseddamage', PROP_CAST_TWICE, null] },
      makeEmptyGem(),
      makeEmptyGem(),
      { spellId: 'spell:fireball', tier: 5, propertyIds: ['gemprop:increaseddamage', null, null] },
    ],
    notes: 'Fourth gem comes from Trick Slot II (Spell Gem Slots)',
  };
  return b;
}

/** The parts of a build that a share round-trip must preserve (generated ids, isSample, updatedAt excluded). */
function coreOf(b: Build) {
  const { id: _id, updatedAt: _updatedAt, isSample: _isSample, party, ...rest } = b;
  return {
    ...rest,
    party: party.map(({ id: _slotId, ...slot }) => slot),
  };
}

function decodedCore(input: string, withData = true): { decoded: Build; core: ReturnType<typeof coreOf>; error?: string } {
  const res = withData ? decodeBuild(input, data, index) : decodeBuild(input);
  expect(res.error, `unexpected decode error: ${res.error}`).toBeUndefined();
  expect(res.build).toBeTruthy();
  return { decoded: res.build!, core: coreOf(res.build!) };
}

function errorOf(input: string): DecodeResult {
  let res!: DecodeResult;
  expect(() => { res = decodeBuild(input, data, index); }, `input should not throw: ${JSON.stringify(input.slice(0, 60))}`).not.toThrow();
  expect(res.build, `expected no build for ${JSON.stringify(input.slice(0, 60))}`).toBeNull();
  expect(res.error, `expected an error message for ${JSON.stringify(input.slice(0, 60))}`).toBeTruthy();
  return res;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('encodeBuild', () => {
  it('prefixes share codes with SA1 and strips a legacy isSample flag without mutating the build', () => {
    const flagged: Build = { ...populatedBuild(), isSample: true };
    const code = encodeBuild(flagged);
    expect(code.startsWith(SHARE_PREFIX)).toBe(true);
    expect(SHARE_PREFIX).toBe('SA1');
    expect(flagged.isSample).toBe(true); // not mutated

    const payload = LZString.decompressFromEncodedURIComponent(code.slice(SHARE_PREFIX.length));
    expect(payload).toBeTruthy();
    const parsed = JSON.parse(payload!) as Record<string, unknown>;
    expect(parsed.isSample).toBeUndefined();
    expect(parsed.name).toBe(flagged.name);
    expect(parsed.specializationId).toBe(flagged.specializationId);
  });

  it('encodes a populated build as decodable compressed JSON with every core field', () => {
    const original = populatedBuild();
    const code = encodeBuild(original);
    expect(code.startsWith(SHARE_PREFIX)).toBe(true);
    const payload = LZString.decompressFromEncodedURIComponent(code.slice(SHARE_PREFIX.length))!;
    const parsed = JSON.parse(payload) as Build;
    expect(parsed).toEqual(original);
  });
});

describe('decodeBuild round-trips', () => {
  it('fixture check: the fully populated build is legally valid', () => {
    expect(validateBuild(populatedBuild(), data, index)).toEqual([]);
  });

  it('round-trips the fully populated build through encodeBuild/decodeBuild with data + index', () => {
    const original = populatedBuild();
    const res = decodeBuild(encodeBuild(original), data, index);
    expect(res.error).toBeUndefined();
    const decoded = res.build!;
    expect(decoded).toBeTruthy();

    // A decoded build is a fresh copy: new build/slot ids, new updatedAt, no sample flag.
    expect('isSample' in decoded).toBe(false);
    expect(decoded.isSample).toBeUndefined();
    expect(decoded.id).not.toBe(original.id);
    expect(decoded.id.startsWith('build_')).toBe(true);
    expect(decoded.party[0].id).not.toBe('slot_full_0');
    expect(Number.isNaN(Date.parse(decoded.updatedAt))).toBe(false);
    expect(decoded.createdAt).toBe(original.createdAt); // createdAt is carried over

    // Every core field (including createdAt, dataVersion, relic ids, slot notes, Nether, gems) matches.
    expect(coreOf(decoded)).toEqual(coreOf(original));

    // Spot-check fields explicitly, mirroring the task checklist.
    expect(decoded.name).toBe(original.name);
    expect(decoded.dataVersion).toBe(original.dataVersion);
    expect(decoded.notes).toBe(original.notes);
    expect(decoded.specializationId).toBe('spec:cleric');
    expect(decoded.perkRanks).toEqual(original.perkRanks);
    expect(decoded.perkOrder).toEqual(original.perkOrder);
    expect(decoded.anointments).toEqual(original.anointments);
    expect(decoded.ascensionAllSpecs).toBe(true);
    expect(decoded.relics).toEqual(original.relics); // ids preserved from JSON
    expect(decoded.cardTargets).toEqual(original.cardTargets);
    expect(decoded.guildTargets).toEqual(original.guildTargets);
    expect(decoded.party).toHaveLength(6);
    expect(decoded.party[0].artifact).toEqual(original.party[0].artifact);
    expect(decoded.party[0].nether).toEqual(original.party[0].nether);
    expect(decoded.party[0].gems).toEqual(original.party[0].gems);
    expect(decoded.party[0].notes).toBe('Full slot notes');
    expect(decoded.party[1].gems).toEqual(original.party[1].gems);
    expect(decoded.party[2]).toEqual({ ...original.party[2], id: decoded.party[2].id });
    expect(validateBuild(decoded, data, index)).toEqual([]);
  });

  it('round-trips the fully populated build even without data/index (gems come from the payload)', () => {
    const original = populatedBuild();
    const res = decodeBuild(encodeBuild(original));
    expect(res.error).toBeUndefined();
    expect(coreOf(res.build!)).toEqual(coreOf(original));
  });

  it('sanitizes legacy community fields/notes on encode and decode while preserving valid originSharedId', () => {
    const legacyNote = [
      'This older planner link lists more Anointments than the 2.0 base cap of 5; only the first five are kept — swap them in the workbench.',
      'Community build by Westrah (Gamer of Passion - Siralim Ultimate Community Build Directory).',
      'Gate of the Gods · RD 240+ · tested at Realm Depth 245 · 2.0 era · high confidence.',
      'Mandatory: Keep an Occultist in the first slot.',
      'Source: the Siralim Planner link encodes the specialization, creatures + fusions + traits, Nether traits, Anointments and Relics only. Artifact types/tiers/materials, Spell Gems, cards, scrolls and specialization perks are not in the link — fill them in the workbench and read the author\'s guide for those details.',
      'Planner link: https://berated-bert.github.io/siralim-planner/?b=abc&s=EV',
    ].join(' ');
    const original = populatedBuild();
    original.notes = `${legacyNote} My own note kept here.`;
    original.originSharedId = 'shared:gate-evoker';
    const legacyRaw = { ...original, originCommunityId: 'community:never-battle-occultist-evoker', originPresetId: 'old-preset' };

    // Raw JSON decode strips dead legacy fields and generated boilerplate, keeping user notes.
    const fromJson = decodeBuild(JSON.stringify(legacyRaw), data, index).build!;
    expect('originCommunityId' in fromJson).toBe(false);
    expect('originPresetId' in fromJson).toBe(false);
    expect(fromJson.originSharedId).toBe('shared:gate-evoker');
    expect(fromJson.notes).toBe('My own note kept here.');
    expect(fromJson.party[0].creatureId).toBe('creature:aegis-angel');
    expect(fromJson.party[0].fusionId).toBe('creature:diamond-paragon');

    // encodeBuild normalizes too (does not mutate input, never emits legacy fields/boilerplate).
    const code = encodeBuild(legacyRaw as Build);
    expect(original.originSharedId).toBe('shared:gate-evoker');
    expect(original.notes).toContain('Community build by');
    const decoded = decodeBuild(code, data, index).build!;
    expect('originCommunityId' in decoded).toBe(false);
    expect('originPresetId' in decoded).toBe(false);
    expect(decoded.originSharedId).toBe('shared:gate-evoker');
    expect(decoded.notes).toBe('My own note kept here.');
    const payload = JSON.parse(LZString.decompressFromEncodedURIComponent(code.slice(SHARE_PREFIX.length))!);
    expect(payload.originCommunityId).toBeUndefined();
    expect(payload.notes).toBe('My own note kept here.');

    // A manually built old share code (pre-migration payload) decodes cleanly too.
    const oldPayload = { ...populatedBuild(), originCommunityId: 'community:old-copy', notes: `${legacyNote}  User notes.\n\n\nMore user notes.` };
    const oldCode = SHARE_PREFIX + LZString.compressToEncodedURIComponent(JSON.stringify(oldPayload));
    const fromOldCode = decodeBuild(oldCode, data, index);
    expect(fromOldCode.error).toBeUndefined();
    expect('originCommunityId' in fromOldCode.build!).toBe(false);
    expect(fromOldCode.build!.originSharedId).toBeUndefined();
    expect(fromOldCode.build!.notes).toBe('User notes.\n\nMore user notes.');
  });

  it('keeps only valid new originSharedId values and safely ignores malformed legacy fields', () => {
    const raw = {
      ...populatedBuild(),
      originSharedId: '  shared:valid-build  ',
      originCommunityId: 42,
      originPresetId: { bad: true },
      notes: null,
    };
    const res = decodeBuild(JSON.stringify(raw), data, index);
    expect(res.error).toBeUndefined();
    expect(res.build!.originSharedId).toBe('shared:valid-build');
    expect('originCommunityId' in res.build!).toBe(false);
    expect('originPresetId' in res.build!).toBe(false);
    expect(res.build!.notes).toBe('');

    for (const bad of ['', '   ', 'bad id', 'x'.repeat(300), 123, null, {}, []]) {
      const b = decodeBuild(JSON.stringify({ ...populatedBuild(), originSharedId: bad })).build!;
      expect('originSharedId' in b).toBe(false);
      expect(b.originSharedId).toBeUndefined();
    }
  });

  it('round-trips perkOrder as-is and keeps legacy builds without perkOrder free of the field', () => {
    const original = populatedBuild();
    original.perkOrder = [
      'perk:cleric:consecrated-ground',
      'perk:cleric:greater-healing',
      'perk:hell-knight:blazing-soul',
    ];
    const code = encodeBuild(original);
    const payload = JSON.parse(LZString.decompressFromEncodedURIComponent(code.slice(SHARE_PREFIX.length))!) as Record<string, unknown>;
    expect(payload.perkOrder).toEqual(original.perkOrder);

    const decoded = decodeBuild(code, data, index).build!;
    expect(decoded.perkOrder).toEqual(original.perkOrder);
    expect(coreOf(decoded)).toEqual(coreOf(original));

    // Legacy payload: no perkOrder property at all -> decoded build does not gain one.
    const { perkOrder: _dropped, ...legacy } = populatedBuild();
    const legacyDecoded = decodeBuild(JSON.stringify(legacy), data, index).build!;
    expect('perkOrder' in legacyDecoded).toBe(false);
    expect(legacyDecoded.perkOrder).toBeUndefined();
    expect(coreOf(legacyDecoded)).toEqual(coreOf(legacy as Build));
  });

  it('sanitizes perkOrder on decode: keeps strings, trims/dedupes order, drops invalid input', () => {
    const raw = {
      ...populatedBuild(),
      perkOrder: [' perk:a ', 'perk:b', 42, null, {}, '', '   ', 'perk:a', 'perk:c', 'perk:b'],
    };
    const decoded = decodeBuild(JSON.stringify(raw), data, index).build!;
    expect(decoded.perkOrder).toEqual(['perk:a', 'perk:b', 'perk:c']);

    const emptyDecoded = decodeBuild(JSON.stringify({ ...populatedBuild(), perkOrder: [] }), data, index).build!;
    expect(emptyDecoded.perkOrder).toEqual([]);

    for (const bad of ['perk:a', { x: 1 }, 42, null]) {
      const b = decodeBuild(JSON.stringify({ ...populatedBuild(), perkOrder: bad }), data, index).build!;
      expect('perkOrder' in b).toBe(false);
      expect(b.perkOrder).toBeUndefined();
    }
  });

  it('preserves unicode text, empty slots, and all six party slots', () => {
    const original = populatedBuild();
    original.notes = 'Ünïcode ✓ 日本語 🎲';
    original.name = 'Ünïcode ✓ 日本語';
    original.party[5].notes = 'last slot';
    original.party[5].creatureId = 'creature:whiskull';
    const { decoded } = decodedCore(encodeBuild(original));
    expect(decoded.name).toBe('Ünïcode ✓ 日本語');
    expect(decoded.notes).toBe('Ünïcode ✓ 日本語 🎲');
    expect(decoded.party).toHaveLength(6);
    expect(decoded.party[5].creatureId).toBe('creature:whiskull');
    expect(decoded.party[5].notes).toBe('last slot');
  });
});

describe('decodeBuild input formats', () => {
  it('decodes a raw JSON export string (compact and pretty-printed)', () => {
    const original = populatedBuild();
    for (const raw of [JSON.stringify(original), JSON.stringify(original, null, 2), `\n  ${JSON.stringify(original)}\n`]) {
      const { decoded } = decodedCore(raw);
      expect(coreOf(decoded)).toEqual(coreOf(original));
      expect('isSample' in decoded).toBe(false);
    }
  });

  it('decodes a raw JSON export that contains a legacy isSample flag', () => {
    const preset = populatedBuild();
    const raw = JSON.stringify({ ...preset, isSample: true });
    const { decoded } = decodedCore(raw);
    expect('isSample' in decoded).toBe(false);
    expect(decoded.isSample).toBeUndefined();
    expect(decoded.name).toBe(preset.name);
  });

  it('decodes a full https://example.test/#/import/SA1... URL', () => {
    const original = populatedBuild();
    const code = encodeBuild(original);
    expect(code.startsWith('SA1')).toBe(true);
    const url = `https://example.test/#/import/${code}`;
    const { decoded } = decodedCore(url);
    expect(coreOf(decoded)).toEqual(coreOf(original));

    // Percent-encoded code inside the hash also works.
    const encodedUrl = `https://example.test/#/import/${encodeURIComponent(code)}`;
    expect(coreOf(decodedCore(encodedUrl).decoded)).toEqual(coreOf(original));

    // ?code= query parameter form.
    const queryUrl = `https://example.test/app/?code=${encodeURIComponent(code)}#/build/xyz`;
    expect(coreOf(decodedCore(queryUrl).decoded)).toEqual(coreOf(original));
  });

  it('tolerates surrounding whitespace/newlines on codes and URLs', () => {
    const original = populatedBuild();
    const code = encodeBuild(original);
    expect(coreOf(decodedCore(`  ${code}\n`).decoded)).toEqual(coreOf(original));
    const url = `  https://example.test/#/import/${code}  `;
    expect(coreOf(decodedCore(url).decoded)).toEqual(coreOf(original));
  });

  it('buildShareUrl produces a #/import/SA1... link that decodes back to the build', () => {
    vi.stubGlobal('window', { location: { origin: 'https://example.test', pathname: '/' } });
    const original = populatedBuild();
    const url = buildShareUrl(original);
    expect(url).toBe(`https://example.test/#/import/${encodeBuild(original)}`);
    expect(url).toContain('#/import/SA1');
    const { decoded } = decodedCore(url);
    expect(coreOf(decoded)).toEqual(coreOf(original));
  });

  it('trims and caps names and falls back when the name is blank or not a string', () => {
    const nameOf = (name: unknown) => decodedCore(JSON.stringify({ name })).decoded.name;
    expect(nameOf('  My Build  ')).toBe('My Build');
    expect(nameOf('x'.repeat(130))).toBe('x'.repeat(120));
    expect(nameOf('   ')).toBe('Imported build');
    expect(nameOf('')).toBe('Imported build');
    expect(nameOf(42)).toBe('Imported build');
    expect(nameOf(null)).toBe('Imported build');
    expect(decodedCore('{}').decoded.name).toBe('Imported build');
  });

  it('keeps createdAt and dataVersion when present and fills safe defaults when missing', () => {
    const raw = JSON.stringify({ dataVersion: 'snapshot-abc', createdAt: '2025-01-02T03:04:05.000Z' });
    const { decoded } = decodedCore(raw);
    expect(decoded.dataVersion).toBe('snapshot-abc');
    expect(decoded.createdAt).toBe('2025-01-02T03:04:05.000Z');
    expect(Number.isNaN(Date.parse(decoded.updatedAt))).toBe(false);

    const minimal = decodedCore('{}').decoded;
    expect(minimal.dataVersion).toBe('unknown');
    expect(Number.isNaN(Date.parse(minimal.createdAt))).toBe(false);
    expect(Number.isNaN(Date.parse(minimal.updatedAt))).toBe(false);

    const bad = decodedCore(JSON.stringify({ dataVersion: 42, createdAt: 99 })).decoded;
    expect(bad.dataVersion).toBe('unknown');
    expect(Number.isNaN(Date.parse(bad.createdAt))).toBe(false);
  });
});

describe('decodeBuild defaults for missing/partial fields', () => {
  it('fills every default for a minimal {} export (with data + index)', () => {
    const { decoded: b } = decodedCore('{}');
    expect(b.name).toBe('Imported build');
    expect(b.dataVersion).toBe('unknown');
    expect(b.notes).toBe('');
    expect(b.specializationId).toBeNull();
    expect(b.ascensionAllSpecs).toBe(false);
    expect(b.perkRanks).toEqual({});
    expect(b.anointments).toEqual([]);
    expect(b.relics).toEqual([]);
    expect(b.cardTargets).toEqual({});
    expect(b.guildTargets).toEqual({});
    expect(b.party).toHaveLength(6);
    expect(new Set(b.party.map((s) => s.id)).size).toBe(6);
    for (const slot of b.party) {
      expect(slot.creatureId).toBeNull();
      expect(slot.fusionId).toBeNull();
      expect(slot.artifactTraitId).toBeNull();
      expect(slot.notes).toBe('');
      expect(slot.artifact).toEqual(makeEmptyArtifact());
      expect(slot.nether).toEqual(makeEmptyNether());
      expect(slot.gems).toEqual([makeEmptyGem(), makeEmptyGem(), makeEmptyGem()]);
    }
    // The decoded minimal build reports only the empty-party warning and the missing-spec info.
    const issues = validateBuild(b, data, index);
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(issues.map((i) => i.id).sort()).toEqual(['team-empty', 'team-no-spec']);
  });

  it('fills defaults for a minimal {} export without data/index, including three empty gems per slot', () => {
    const res = decodeBuild('{}');
    expect(res.error).toBeUndefined();
    const b = res.build!;
    expect(b.party).toHaveLength(6);
    for (const slot of b.party) {
      expect(slot.artifact).toEqual(makeEmptyArtifact());
      expect(slot.nether).toEqual(makeEmptyNether());
      expect(slot.gems).toEqual([makeEmptyGem(), makeEmptyGem(), makeEmptyGem()]);
    }
  });

  it('sanitizes wrong types and truncates oversized nested arrays', () => {
    const raw = JSON.stringify({
      name: '   ',
      dataVersion: 42,
      notes: 'kept',
      specializationId: 7,
      ascensionAllSpecs: 'true',
      perkRanks: { 'perk:a': 3, 'perk:b': '4', 'perk:c': null },
      anointments: [1, 'perk:x', null, {}, 'perk:y'],
      relics: [
        null,
        'x',
        { relicId: 'relic:arbiter', bearer: 0, rank: 40 },
        { id: 'keep-me', relicId: 5, bearer: '1', rank: '9' },
      ],
      cardTargets: { 'cardset:angel': '2', 'cardset:unicorn': 2 },
      guildTargets: { life: 10, death: 'nope', chaos: null },
      party: [
        null,
        {
          creatureId: 123,
          fusionId: 'creature:diamond-paragon',
          artifactTraitId: 9,
          notes: 5,
          artifact: {
            typeId: 1, tier: '50', extraUpgrade: 'yes',
            statSlots: ['artmod:trait', 2, null, 'overflow'],
            trickSlots: 'nope',
            spellSlotId: 3,
          },
          nether: {
            enabled: 'true', rarity: '180', traitIds: ['trait:bulwark', 4, null, 'overflow'],
            spellIds: ['spell:healing', null, null, 'overflow'], extraGemSlots: '2', note: 5,
          },
          gems: [
            null,
            { spellId: 'spell:healing', tier: 10, propertyIds: [PROP_INCREASED_HEALING, 7, null, 'overflow'] },
            { spellId: 9, tier: '5', propertyIds: 'bad' },
          ],
        },
      ],
    });
    // Note: the slot deliberately keeps valid Fusion/Creature references away from numbers to avoid
    // unintended lookups; every field with a wrong type should fall back to its default.
    const res = decodeBuild(raw, data, index);
    expect(res.error).toBeUndefined();
    const b = res.build!;

    expect(b.name).toBe('Imported build');
    expect(b.dataVersion).toBe('unknown');
    expect(b.notes).toBe('kept');
    expect(b.specializationId).toBeNull();
    expect(b.ascensionAllSpecs).toBe(false);
    expect(b.perkRanks).toEqual({ 'perk:a': 3 });
    expect(b.anointments).toEqual(['perk:x', 'perk:y']);
    expect(b.cardTargets).toEqual({ 'cardset:unicorn': 2 });
    expect(b.guildTargets).toEqual({ life: 10 });

    expect(b.relics).toHaveLength(2);
    expect(b.relics[0]).toMatchObject({ relicId: 'relic:arbiter', bearer: 0, rank: 40 });
    expect(typeof b.relics[0].id).toBe('string');
    expect(b.relics[0].id.length).toBeGreaterThan(0);
    expect(b.relics[1]).toEqual({ id: 'keep-me', relicId: null, bearer: null, rank: 1 });

    expect(b.party).toHaveLength(6);
    expect(b.party[0].creatureId).toBeNull();
    expect(b.party[0].artifact).toEqual(makeEmptyArtifact());
    expect(b.party[0].nether).toEqual(makeEmptyNether());
    expect(b.party[0].gems).toEqual([makeEmptyGem(), makeEmptyGem(), makeEmptyGem()]);

    const slot = b.party[1];
    expect(slot.creatureId).toBeNull();
    expect(slot.fusionId).toBe('creature:diamond-paragon');
    expect(slot.artifactTraitId).toBeNull();
    expect(slot.notes).toBe('');
    expect(slot.artifact).toEqual({
      typeId: null, tier: 1, extraUpgrade: false,
      statSlots: ['artmod:trait', null, null],
      trickSlots: [null, null],
      spellSlotId: null,
    });
    expect(slot.nether).toEqual({
      enabled: false, rarity: 0,
      traitIds: ['trait:bulwark', null, null],
      spellIds: ['spell:healing', null, null],
      extraGemSlots: 0, note: '',
    });
    expect(slot.gems).toEqual([
      { spellId: null, tier: 1, propertyIds: [null, null, null] },
      { spellId: 'spell:healing', tier: 10, propertyIds: [PROP_INCREASED_HEALING, null, null] },
      { spellId: null, tier: 1, propertyIds: [null, null, null] },
    ]);
    // Slots 3..6 are filled with full empty defaults.
    for (const extra of b.party.slice(2)) {
      expect(extra.artifact).toEqual(makeEmptyArtifact());
      expect(extra.nether).toEqual(makeEmptyNether());
      expect(extra.gems).toEqual([makeEmptyGem(), makeEmptyGem(), makeEmptyGem()]);
    }
  });

  it('preserves manual gemSlotBonus, clamps 0..8, ignores invalid values and resizes gems', () => {
    const raw = JSON.stringify({
      party: [
        { gemSlotBonus: 2, gems: [{ spellId: 'spell:healing', tier: 1, propertyIds: [] }] },
        { gemSlotBonus: '3' },
        { gemSlotBonus: 99 },
        { gemSlotBonus: -2 },
        { gemSlotBonus: 0 },
      ],
    });
    const b = decodedCore(raw).decoded;
    expect(b.party[0].gemSlotBonus).toBe(2);
    expect(b.party[0].gems).toHaveLength(5);
    expect('gemSlotBonus' in b.party[1]).toBe(false);
    expect(b.party[1].gems).toHaveLength(3);
    expect(b.party[2].gemSlotBonus).toBe(8);
    expect(b.party[2].gems).toHaveLength(11);
    expect('gemSlotBonus' in b.party[3]).toBe(false);
    expect('gemSlotBonus' in b.party[4]).toBe(false);
    // Share-code round trip keeps the field and its capacity.
    const roundTripped = decodedCore(encodeBuild(b)).decoded;
    expect(roundTripped.party[0].gemSlotBonus).toBe(2);
    expect(roundTripped.party[0].gems).toHaveLength(5);
    expect(roundTripped.party[2].gemSlotBonus).toBe(8);
  });

  it('preserves explicit slot personality on share codes, accepts old codes without it and drops unknown ids', () => {
    const old = decodedCore(JSON.stringify({ party: [{ creatureId: 'creature:aegis-angel' }] })).decoded;
    expect('personality' in old.party[0]).toBe(false);
    expect(decodeBuild(encodeBuild(old), data, index).build!.party[0]).not.toHaveProperty('personality');

    const raw = JSON.stringify({
      party: [
        { creatureId: 'creature:aegis-angel', personality: 'personality:lazy' },
        { creatureId: 'creature:aegis-angel', personality: 'personality:not-real' },
        { creatureId: 'creature:aegis-angel', personality: 7 },
        { creatureId: 'creature:aegis-angel', personality: '' },
      ],
    });
    const b = decodedCore(raw).decoded;
    expect(b.party[0].personality).toBe('personality:lazy');
    expect('personality' in b.party[1]).toBe(false);
    expect('personality' in b.party[2]).toBe(false);
    expect('personality' in b.party[3]).toBe(false);

    const round = decodeBuild(encodeBuild(b), data, index).build!;
    expect(round.party[0].personality).toBe('personality:lazy');
    expect('personality' in round.party[1]).toBe(false);
    // Without data/index the trimmed id round-trips; with data an unknown id is normalized away.
    const noData = decodeBuild(encodeBuild(b)).build!;
    expect(noData.party[0].personality).toBe('personality:lazy');
  });

  it('ignores party entries beyond six and fills party slots missing from a short array', () => {
    const party = Array.from({ length: 9 }, (_, i) => ({ creatureId: i === 0 ? 'creature:aegis-angel' : `creature:slot-${i}`, notes: `slot ${i}` }));
    const b = decodedCore(JSON.stringify({ party })).decoded;
    expect(b.party).toHaveLength(6);
    expect(b.party[0].creatureId).toBe('creature:aegis-angel');
    expect(b.party[5].notes).toBe('slot 5');
    expect(b.party.map((s) => s.notes)).toEqual(['slot 0', 'slot 1', 'slot 2', 'slot 3', 'slot 4', 'slot 5']);
    expect(b.party.every((s) => s.artifact.typeId === null && s.gems.length === 3)).toBe(true);
  });

  it('syncs gem slot counts against artifact trick slots and Nether extras after decode', () => {
    const raw = JSON.stringify({
      party: [
        {
          artifact: { typeId: 'shield', tier: 50, extraUpgrade: true, trickSlots: ['artmod:spellgemslots', null] },
          nether: { enabled: true, extraGemSlots: 2 },
          gems: [{ spellId: 'spell:healing', tier: 15, propertyIds: [PROP_INCREASED_HEALING, PROP_CAST_TWICE, PROP_SINGULAR] }],
        },
        {
          // Trick Slot II opens the fourth gem at tier 25; 8 encoded gems are trimmed to the 4 allowed.
          artifact: { typeId: 'sword', tier: 25, trickSlots: [null, 'artmod:spellgemslots'] },
          gems: Array.from({ length: 8 }, () => ({ spellId: 'spell:healing', tier: 1, propertyIds: [] })),
        },
        {},
      ],
    });
    const b = decodedCore(raw).decoded;

    expect(b.party[0].gems).toHaveLength(6); // 3 default + 1 trick + 2 Nether
    expect(b.party[0].gems[0]).toEqual({
      spellId: 'spell:healing', tier: 15, propertyIds: [PROP_INCREASED_HEALING, PROP_CAST_TWICE, PROP_SINGULAR],
    });
    expect(b.party[0].gems.slice(1)).toEqual(Array.from({ length: 5 }, () => makeEmptyGem()));

    expect(b.party[1].gems).toHaveLength(4); // 3 default + 1 trick, trimmed from 8
    expect(b.party[1].gems.every((g) => g.spellId === 'spell:healing' && g.tier === 1 && g.propertyIds.every((p) => p === null))).toBe(true);

    expect(b.party[2].gems).toEqual([makeEmptyGem(), makeEmptyGem(), makeEmptyGem()]);
    expect(b.party[2].artifact).toEqual(makeEmptyArtifact());
    expect(b.party.slice(3).every((s) => s.gems.length === 3)).toBe(true);

    // With the synced counts, the artifact slots no longer overflow (slot 1's 6 gems fit its 6 slots,
    // slot 2's 4 gems fit its 4 slots).
    const issues = validateBuild(b, data, index);
    expect(issues.filter((i) => i.severity === 'error' && /gems-overflow$/.test(i.id))).toEqual([]);
  });

  it('keeps a valid populated build legal after re-syncing from its decoded form', () => {
    const original = populatedBuild();
    const decoded = decodeBuild(encodeBuild(original), data, index).build!;
    expect(decoded.party[0].gems).toHaveLength(6);
    expect(decoded.party[1].gems).toHaveLength(4);
    expect(validateBuild(decoded, data, index)).toEqual([]);
  });
});

describe('decodeBuild error handling', () => {
  it('rejects empty or whitespace-only input with a helpful message', () => {
    for (const input of ['', '   ', '\n\t']) {
      const res = errorOf(input);
      expect(res.error).toBe('Paste a build code or JSON export first.');
    }
  });

  it('rejects malformed raw JSON exports without throwing', () => {
    for (const input of ['{"name": "x",', '{not json}', '{"a":}', '{ "name": "x" ']) {
      const res = errorOf(input);
      expect(res.error).toBe('The decoded data is not valid JSON.');
    }
  });

  it('rejects truncated share codes without throwing', () => {
    const valid = encodeBuild(populatedBuild());
    // Note: lz-string's trailing characters carry padding bits, so trimming only the last
    // character or two can still decompress to the complete payload. Cutting into real data
    // (as below) is detected as an error without throwing.
    const cuts = [
      3, 4, 10, 25, 50,
      Math.floor(valid.length / 4), Math.floor(valid.length / 2),
      valid.length - 20, valid.length - 5,
    ];
    for (const n of cuts) {
      const cut = valid.slice(0, n);
      expect(cut.length).toBeLessThan(valid.length);
      errorOf(cut);
    }
    // Truncated JSON export
    errorOf(JSON.stringify(populatedBuild()).slice(0, 80));
  });

  it('rejects garbage, wrong URL forms, and non-object JSON without throwing', () => {
    const inputs = [
      'SA1',
      'SA1!!!!',
      'not a code',
      'https://example.test/#/import/',
      'https://example.test/#/import/SA1',
      'https://example.test/#/import/SA1!!!!',
      'https://example.test/?code=',
      '?code=SA1',
      '%%%',
      '[]',
      '[{"name":"x"}]',
      'null',
      'true',
      'false',
      '42',
      'SA1' + 'A'.repeat(40),
    ];
    for (const input of inputs) {
      errorOf(input);
    }
  });

  it('never throws for any prefix of an encoded build', () => {
    const valid = encodeBuild(populatedBuild());
    for (let n = 0; n < valid.length; n += 7) {
      expect(() => decodeBuild(valid.slice(0, n), data, index), `prefix length ${n}`).not.toThrow();
    }
  });

  it('strips retired Atlas guide origin fields (originGuideId/originStageId) on encode, decode and load', () => {
    const base = populatedBuild();
    const legacy = { ...base, originGuideId: 'atlas:fixture-guide', originStageId: 'endgame' };
    const res = decodeBuild(encodeBuild(legacy as Build), data, index);
    expect(res.error).toBeUndefined();
    expect(res.build).toBeTruthy();
    expect('originGuideId' in (res.build as unknown as Record<string, unknown>)).toBe(false);
    expect('originStageId' in (res.build as unknown as Record<string, unknown>)).toBe(false);

    const raw = JSON.parse(JSON.stringify(base)) as Record<string, unknown>;
    delete raw.isSample;
    for (const extra of [
      { originGuideId: 'atlas:fixture-guide', originStageId: 'endgame' },
      { originGuideId: '  bad guide id  ', originStageId: 'story' },
      { originGuideId: 'atlas:fixture-guide' },
      { originStageId: 'mid' },
    ]) {
      const decoded = decodeBuild(JSON.stringify({ ...raw, ...extra }), data, index);
      expect(decoded.error).toBeUndefined();
      expect(decoded.build).toBeTruthy();
      expect('originGuideId' in (decoded.build as unknown as Record<string, unknown>)).toBe(false);
      expect('originStageId' in (decoded.build as unknown as Record<string, unknown>)).toBe(false);
    }

    // Storage migration keeps builds and originSharedId but strips retired guide origins.
    const stored = migrateStoredBuilds([
      { ...base, originSharedId: 'shared:keep', originGuideId: 'atlas:fixture-guide', originStageId: 'early' },
      { ...base, id: 'guide-only', originGuideId: 'atlas:fixture-guide', originStageId: 'story' },
      { ...base, id: 'stage-only', originStageId: 'early' },
    ]);
    expect(stored.map((b) => b.id)).toEqual([base.id, 'guide-only', 'stage-only']);
    expect(stored[0].originSharedId).toBe('shared:keep');
    for (const b of stored) {
      expect('originGuideId' in (b as unknown as Record<string, unknown>)).toBe(false);
      expect('originStageId' in (b as unknown as Record<string, unknown>)).toBe(false);
    }
  });
});
