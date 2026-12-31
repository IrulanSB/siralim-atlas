import LZString from 'lz-string';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  BUILDS_JOURNAL_KEY, BUILDS_STATE_MARKER_KEY, CORRUPT_BUILDS_BACKUP_KEY, IRU_AUTH_STORAGE_KEY,
  IRU_BALLOT_STORAGE_PREFIX, IRU_CLOUD_SYNC_STORAGE_KEY,
} from './storageKeys';
import {
  APP_SESSION_ONLY_KEYS, APP_SESSION_ONLY_PREFIXES, APP_STORAGE_KEYS, APP_STORAGE_PREFIXES, APP_VERSION,
  BACKUP_FORMAT, BACKUP_VERSION, BUILDS_STORAGE_KEY, applyBackup, backupFilename, backupToJson, clearLocalKeys,
  estimateAppDataBytes, exportBackup, isAppCacheKey, isAppPrefKey, isAppSessionKey, isAppStorageKey,
  isBackupExcludedKey, isSlimBackupPrefKey, listAppPrefKeys, listBackupPrefKeys, resetLocalData,
  summarizeBackup, validateBackup,
} from './backup';
import type { BackupStorage } from './backup';
import { createEmptyBuild, makeEmptyArtifact, makeEmptyGem, makeEmptyNether, validateBuild } from './build';
import { migrateStoredBuilds } from './buildMigration';
import { SHARE_PREFIX, buildShareUrl, decodeBuild, encodeBuild } from './codec';
import { testEnv, memoryStorage } from './advisor/testFixtures';
import type { Build } from './types';

const { data, index } = testEnv();
const PROP_INCREASED_HEALING = 'gemprop:increasedhealing';
const PROP_CAST_TWICE = 'gemprop:caststwice';
const PROP_SINGULAR = 'gemprop:singular';

function populatedBuild(): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Full Atlas Build — ✓ "quoted" #hash');
  b.notes = 'Notes with unicode ✓ — ünïcode and symbols #/import/?code=SA1.';
  b.specializationId = 'spec:cleric';
  b.perkRanks = { 'perk:cleric:greater-healing': 10, 'perk:cleric:consecrated-ground': 1, 'perk:hell-knight:blazing-soul': 1 };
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
    id: 'slot_full_0', creatureId: 'creature:aegis-angel', fusionId: 'creature:diamond-paragon',
    artifactTraitId: 'trait:lord-of-the-castle', notes: 'Full slot notes',
    artifact: {
      typeId: 'shield', tier: 50, extraUpgrade: true,
      statSlots: ['artmod:health', 'artmod:defense', 'artmod:healthdefense'],
      trickSlots: ['artmod:spellgemslots', 'artmod:damagereduction'], spellSlotId: 'spell:major-healing',
    },
    nether: {
      enabled: true, rarity: 180, traitIds: ['trait:bulwark', 'trait:vigor', null],
      spellIds: ['spell:minor-healing', null, null], extraGemSlots: 2, note: 'Nether roll target',
    },
    gems: [
      { spellId: 'spell:healing', tier: 15, propertyIds: [PROP_INCREASED_HEALING, PROP_CAST_TWICE, PROP_SINGULAR] },
      makeEmptyGem(), makeEmptyGem(), makeEmptyGem(), makeEmptyGem(), makeEmptyGem(),
    ],
  };
  b.party[1] = {
    id: 'slot_full_1', creatureId: 'creature:asura-blooddrinker', fusionId: null, artifactTraitId: null,
    artifact: { typeId: 'sword', tier: 25, extraUpgrade: false, statSlots: [null, 'artmod:attackspeed', null], trickSlots: [null, 'artmod:spellgemslots'], spellSlotId: null },
    nether: makeEmptyNether(),
    gems: [
      { spellId: 'spell:chaos-bolt', tier: 10, propertyIds: ['gemprop:increaseddamage', PROP_CAST_TWICE, null] },
      makeEmptyGem(), makeEmptyGem(),
      { spellId: 'spell:fireball', tier: 5, propertyIds: ['gemprop:increaseddamage', null, null] },
    ],
    notes: 'Fourth gem comes from Trick Slot II (Spell Gem Slots)',
  };
  return b;
}
function coreOf(b: Build) {
  const { id: _id, updatedAt: _updatedAt, isSample: _isSample, party, ...rest } = b;
  return { ...rest, party: party.map(({ id: _slotId, ...slot }) => slot) };
}
function decodedOk(input: string, withData = true): Build {
  const res = withData ? decodeBuild(input, data, index) : decodeBuild(input);
  expect(res.error).toBeUndefined();
  return res.build!;
}

describe('encodeBuild and decodeBuild round-trips', () => {
  it('encodes SA1 share codes, strips isSample and round-trips populated builds with data', () => {
    expect(SHARE_PREFIX).toBe('SA1');
    expect(validateBuild(populatedBuild(), data, index)).toEqual([]);
    const flagged: Build = { ...populatedBuild(), isSample: true };
    const code = encodeBuild(flagged);
    expect(code.startsWith(SHARE_PREFIX)).toBe(true);
    expect(flagged.isSample).toBe(true);
    const payload = JSON.parse(LZString.decompressFromEncodedURIComponent(code.slice(SHARE_PREFIX.length))!);
    expect(payload.isSample).toBeUndefined();
    expect(payload.name).toBe(flagged.name);
    expect(payload).toEqual({ ...flagged, isSample: undefined });

    const original = populatedBuild();
    const decoded = decodedOk(encodeBuild(original), true);
    expect('isSample' in decoded).toBe(false);
    expect(decoded.id).not.toBe(original.id);
    expect(decoded.id.startsWith('build_')).toBe(true);
    expect(decoded.party[0].id).not.toBe('slot_full_0');
    expect(Number.isNaN(Date.parse(decoded.updatedAt))).toBe(false);
    expect(coreOf(decoded)).toEqual(coreOf(original));
    expect(validateBuild(decoded, data, index)).toEqual([]);
    expect(coreOf(decodedOk(encodeBuild(original), false))).toEqual(coreOf(original));

    const unicode = populatedBuild();
    unicode.notes = 'Ünïcode ✓ 日本語 🎲';
    unicode.name = 'Ünïcode ✓ 日本語';
    unicode.party[5].notes = 'last slot';
    unicode.party[5].creatureId = 'creature:whiskull';
    const uDecoded = decodedOk(encodeBuild(unicode));
    expect(uDecoded).toMatchObject({ name: unicode.name, notes: unicode.notes });
    expect(uDecoded.party).toHaveLength(6);
    expect(uDecoded.party[5]).toMatchObject({ creatureId: 'creature:whiskull', notes: 'last slot' });
  });

  it('sanitizes legacy community fields, originSharedId, perkOrder and retired guide origins', () => {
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
    const legacyRaw = { ...original, originCommunityId: 'community:x', originPresetId: 'old-preset' };
    const fromJson = decodedOk(JSON.stringify(legacyRaw));
    expect('originCommunityId' in fromJson).toBe(false);
    expect('originPresetId' in fromJson).toBe(false);
    expect(fromJson.originSharedId).toBe('shared:gate-evoker');
    expect(fromJson.notes).toBe('My own note kept here.');
    expect(original.notes).toContain('Community build by');
    const decoded = decodedOk(encodeBuild(legacyRaw as Build));
    expect(decoded).toMatchObject({ originSharedId: 'shared:gate-evoker', notes: 'My own note kept here.' });
    expect('originCommunityId' in decoded).toBe(false);
    const oldPayload = { ...populatedBuild(), originCommunityId: 'community:old-copy', notes: `${legacyNote}  User notes.\n\n\nMore user notes.` };
    const oldCode = SHARE_PREFIX + LZString.compressToEncodedURIComponent(JSON.stringify(oldPayload));
    const fromOldCode = decodedOk(oldCode);
    expect(fromOldCode.originSharedId).toBeUndefined();
    expect(fromOldCode.notes).toBe('User notes.\n\nMore user notes.');

    const raw = { ...populatedBuild(), originSharedId: '  shared:valid-build  ', originCommunityId: 42, originPresetId: { bad: true }, notes: null };
    const res = decodedOk(JSON.stringify(raw));
    expect(res).toMatchObject({ originSharedId: 'shared:valid-build', notes: '' });
    for (const bad of ['', '   ', 'bad id', 'x'.repeat(300), 123, null, {}, []]) {
      const b = decodedOk(JSON.stringify({ ...populatedBuild(), originSharedId: bad }));
      expect('originSharedId' in b).toBe(false);
    }

    const orderRaw = { ...populatedBuild(), perkOrder: [' perk:a ', 'perk:b', 42, null, {}, '', '   ', 'perk:a', 'perk:c', 'perk:b'] };
    expect(decodedOk(JSON.stringify(orderRaw)).perkOrder).toEqual(['perk:a', 'perk:b', 'perk:c']);
    for (const bad of ['perk:a', { x: 1 }, 42, null]) {
      expect('perkOrder' in decodedOk(JSON.stringify({ ...populatedBuild(), perkOrder: bad }))).toBe(false);
    }
    const { perkOrder: _dropped, ...legacyBody } = populatedBuild();
    expect('perkOrder' in decodedOk(JSON.stringify(legacyBody))).toBe(false);

    const base = populatedBuild();
    const guideLegacy = { ...base, originGuideId: 'atlas:fixture-guide', originStageId: 'endgame' };
    expect('originGuideId' in decodedOk(encodeBuild(guideLegacy as Build))).toBe(false);
    for (const extra of [{ originGuideId: 'atlas:x', originStageId: 'mid' }, { originStageId: 'story' }]) {
      const d = decodedOk(JSON.stringify({ ...base, ...extra }));
      expect('originGuideId' in d || 'originStageId' in d).toBe(false);
    }
    const stored = migrateStoredBuilds([
      { ...base, originSharedId: 'shared:keep', originGuideId: 'atlas:x', originStageId: 'early' },
      { ...base, id: 'stage-only', originStageId: 'early' },
    ]);
    expect(stored[0].originSharedId).toBe('shared:keep');
    for (const b of stored) expect('originGuideId' in b || 'originStageId' in b).toBe(false);
  });
});

describe('decodeBuild input formats, defaults and error handling', () => {
  it('accepts JSON, URL, query and whitespace forms, trims names and defaults dates', () => {
    const original = populatedBuild();
    for (const raw of [JSON.stringify(original), JSON.stringify(original, null, 2), `\n  ${JSON.stringify(original)}\n`]) {
      const decoded = decodedOk(raw);
      expect(coreOf(decoded)).toEqual(coreOf(original));
      expect('isSample' in decoded).toBe(false);
    }
    expect('isSample' in decodedOk(JSON.stringify({ ...original, isSample: true }))).toBe(false);
    const code = encodeBuild(original);
    const url = `https://example.test/#/import/${code}`;
    expect(coreOf(decodedOk(url))).toEqual(coreOf(original));
    expect(coreOf(decodedOk(`https://example.test/#/import/${encodeURIComponent(code)}`))).toEqual(coreOf(original));
    expect(coreOf(decodedOk(`https://example.test/app/?code=${encodeURIComponent(code)}#/build/xyz`))).toEqual(coreOf(original));
    expect(coreOf(decodedOk(`  ${code}\n`))).toEqual(coreOf(original));
    vi.stubGlobal('window', { location: { origin: 'https://example.test', pathname: '/' } });
    const shareUrl = buildShareUrl(original);
    expect(shareUrl).toBe(`https://example.test/#/import/${code}`);
    expect(coreOf(decodedOk(shareUrl))).toEqual(coreOf(original));
    vi.unstubAllGlobals();

    const nameOf = (name: unknown) => decodedOk(JSON.stringify({ name })).name;
    expect(nameOf('  My Build  ')).toBe('My Build');
    expect(nameOf('x'.repeat(130))).toBe('x'.repeat(120));
    for (const blank of ['   ', '', 42, null]) expect(nameOf(blank)).toBe('Imported build');
    const withMeta = decodedOk(JSON.stringify({ dataVersion: 'snapshot-abc', createdAt: '2025-01-02T03:04:05.000Z' }));
    expect(withMeta).toMatchObject({ dataVersion: 'snapshot-abc', createdAt: '2025-01-02T03:04:05.000Z' });
    expect(Number.isNaN(Date.parse(withMeta.updatedAt))).toBe(false);
    expect(decodedOk('{}')).toMatchObject({ dataVersion: 'unknown', name: 'Imported build' });
  });

  it('fills defensive defaults, sanitizes wrong types and preserves slot personality/gemSlotBonus', () => {
    const minimal = decodedOk('{}');
    expect(minimal).toMatchObject({
      specializationId: null, ascensionAllSpecs: false, perkRanks: {}, anointments: [],
      relics: [], cardTargets: {}, guildTargets: {}, notes: '',
    });
    expect(minimal.party).toHaveLength(6);
    for (const slot of minimal.party) {
      expect(slot).toMatchObject({ creatureId: null, fusionId: null, artifactTraitId: null, notes: '' });
      expect(slot.artifact).toEqual(makeEmptyArtifact());
      expect(slot.nether).toEqual(makeEmptyNether());
      expect(slot.gems).toEqual([makeEmptyGem(), makeEmptyGem(), makeEmptyGem()]);
    }
    const issues = validateBuild(minimal, data, index);
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(issues.map((i) => i.id).sort()).toEqual(['team-empty', 'team-no-spec']);
    expect(validateBuild(decodedOk('{}', false), data, index).filter((i) => i.severity === 'error')).toEqual([]);

    const raw = JSON.stringify({
      name: '   ', dataVersion: 42, notes: 'kept', specializationId: 7, ascensionAllSpecs: 'true',
      perkRanks: { 'perk:a': 3, 'perk:b': '4', 'perk:c': null },
      anointments: [1, 'perk:x', null, {}, 'perk:y'],
      relics: [null, 'x', { relicId: 'relic:arbiter', bearer: 0, rank: 40 }, { id: 'keep-me', relicId: 5, bearer: '1', rank: '9' }],
      cardTargets: { 'cardset:angel': '2', 'cardset:unicorn': 2 }, guildTargets: { life: 10, death: 'nope', chaos: null },
      party: [
        null,
        {
          creatureId: 123, fusionId: 'creature:diamond-paragon', artifactTraitId: 9, notes: 5,
          artifact: { typeId: 1, tier: '50', extraUpgrade: 'yes', statSlots: ['artmod:trait', 2, null, 'overflow'], trickSlots: 'nope', spellSlotId: 3 },
          nether: { enabled: 'true', rarity: '180', traitIds: ['trait:bulwark', 4, null, 'overflow'], spellIds: ['spell:healing', null, null, 'overflow'], extraGemSlots: '2', note: 5 },
          gems: [null, { spellId: 'spell:healing', tier: 10, propertyIds: [PROP_INCREASED_HEALING, 7, null, 'overflow'] }, { spellId: 9, tier: '5', propertyIds: 'bad' }],
        },
      ],
    });
    const b = decodedOk(raw);
    expect(b).toMatchObject({
      name: 'Imported build', dataVersion: 'unknown', notes: 'kept', specializationId: null, ascensionAllSpecs: false,
      perkRanks: { 'perk:a': 3 }, anointments: ['perk:x', 'perk:y'], cardTargets: { 'cardset:unicorn': 2 }, guildTargets: { life: 10 },
    });
    expect(b.relics).toHaveLength(2);
    expect(b.relics[0]).toMatchObject({ relicId: 'relic:arbiter', bearer: 0, rank: 40 });
    expect(b.relics[1]).toEqual({ id: 'keep-me', relicId: null, bearer: null, rank: 1 });
    expect(b.party[0]).toMatchObject({ creatureId: null });
    expect(b.party[0].gems).toEqual([makeEmptyGem(), makeEmptyGem(), makeEmptyGem()]);
    expect(b.party[1]).toMatchObject({
      creatureId: null, fusionId: 'creature:diamond-paragon', artifactTraitId: null, notes: '',
      artifact: { typeId: null, tier: 1, extraUpgrade: false, statSlots: ['artmod:trait', null, null], trickSlots: [null, null], spellSlotId: null },
      nether: { enabled: false, rarity: 0, traitIds: ['trait:bulwark', null, null], spellIds: ['spell:healing', null, null], extraGemSlots: 0, note: '' },
      gems: [makeEmptyGem(), { spellId: 'spell:healing', tier: 10, propertyIds: [PROP_INCREASED_HEALING, null, null] }, makeEmptyGem()],
    });
    for (const extra of b.party.slice(2)) expect(extra.gems).toEqual([makeEmptyGem(), makeEmptyGem(), makeEmptyGem()]);

    const bonus = decodedOk(JSON.stringify({
      party: [{ gemSlotBonus: 2, gems: [{ spellId: 'spell:healing', tier: 1, propertyIds: [] }] }, { gemSlotBonus: '3' }, { gemSlotBonus: 99 }, { gemSlotBonus: -2 }, { gemSlotBonus: 0 }],
    }));
    expect(bonus.party[0]).toMatchObject({ gemSlotBonus: 2 });
    expect(bonus.party[0].gems).toHaveLength(5);
    expect('gemSlotBonus' in bonus.party[1]).toBe(false);
    expect(bonus.party[2]).toMatchObject({ gemSlotBonus: 8 });
    expect(bonus.party[2].gems).toHaveLength(11);
    expect('gemSlotBonus' in bonus.party[3]).toBe(false);
    expect('gemSlotBonus' in bonus.party[4]).toBe(false);
    const roundBonus = decodedOk(encodeBuild(bonus));
    expect(roundBonus.party[0]).toMatchObject({ gemSlotBonus: 2 });
    expect(roundBonus.party[0].gems).toHaveLength(5);

    const old = decodedOk(JSON.stringify({ party: [{ creatureId: 'creature:aegis-angel' }] }));
    expect('personality' in old.party[0]).toBe(false);
    const pers = decodedOk(JSON.stringify({
      party: [
        { creatureId: 'creature:aegis-angel', personality: 'personality:lazy' },
        { creatureId: 'creature:aegis-angel', personality: 'personality:not-real' },
        { creatureId: 'creature:aegis-angel', personality: 7 },
      ],
    }));
    expect(pers.party[0].personality).toBe('personality:lazy');
    expect('personality' in pers.party[1]).toBe(false);
    expect('personality' in pers.party[2]).toBe(false);
    const roundPers = decodedOk(encodeBuild(pers));
    expect(roundPers.party[0].personality).toBe('personality:lazy');
    expect('personality' in roundPers.party[1]).toBe(false);
    expect(decodedOk(encodeBuild(pers), false).party[0].personality).toBe('personality:lazy');
  });

  it('caps party to six, syncs gem capacity and validates the populated round-trip', () => {
    const party = Array.from({ length: 9 }, (_, i) => ({ creatureId: i === 0 ? 'creature:aegis-angel' : `creature:slot-${i}`, notes: `slot ${i}` }));
    const capped = decodedOk(JSON.stringify({ party }));
    expect(capped.party).toHaveLength(6);
    expect(capped.party.map((s) => s.notes)).toEqual(['slot 0', 'slot 1', 'slot 2', 'slot 3', 'slot 4', 'slot 5']);
    expect(capped.party.every((s) => s.artifact.typeId === null && s.gems.length === 3)).toBe(true);

    const synced = decodedOk(JSON.stringify({
      party: [
        {
          artifact: { typeId: 'shield', tier: 50, extraUpgrade: true, trickSlots: ['artmod:spellgemslots', null] },
          nether: { enabled: true, extraGemSlots: 2 },
          gems: [{ spellId: 'spell:healing', tier: 15, propertyIds: [PROP_INCREASED_HEALING, PROP_CAST_TWICE, PROP_SINGULAR] }],
        },
        {
          artifact: { typeId: 'sword', tier: 25, trickSlots: [null, 'artmod:spellgemslots'] },
          gems: Array.from({ length: 8 }, () => ({ spellId: 'spell:healing', tier: 1, propertyIds: [] })),
        },
        {},
      ],
    }));
    expect(synced.party[0].gems).toHaveLength(6);
    expect(synced.party[0].gems[0]).toEqual({ spellId: 'spell:healing', tier: 15, propertyIds: [PROP_INCREASED_HEALING, PROP_CAST_TWICE, PROP_SINGULAR] });
    expect(synced.party[0].gems.slice(1)).toEqual(Array.from({ length: 5 }, () => makeEmptyGem()));
    expect(synced.party[1].gems).toHaveLength(4);
    expect(synced.party[2].gems).toEqual([makeEmptyGem(), makeEmptyGem(), makeEmptyGem()]);
    expect(validateBuild(synced, data, index).filter((i) => i.severity === 'error' && /gems-overflow$/.test(i.id))).toEqual([]);
    const original = populatedBuild();
    expect(validateBuild(decodedOk(encodeBuild(original)), data, index)).toEqual([]);
  });

  it('rejects empty, malformed, truncated and garbage inputs without throwing for any prefix', () => {
    const expectError = (input: string): string => {
      let res!: ReturnType<typeof decodeBuild>;
      expect(() => { res = decodeBuild(input, data, index); }).not.toThrow();
      expect(res.build).toBeNull();
      expect(res.error).toBeTruthy();
      return res.error!;
    };
    for (const input of ['', '   ', '\n\t']) expect(expectError(input)).toBe('Paste a build share code or link first.');
    for (const input of ['{"name": "x",', '{not json}', '{"a":}', '{ "name": "x" ']) expect(expectError(input)).toBe('The decoded data is not valid JSON.');
    const valid = encodeBuild(populatedBuild());
    for (const n of [3, 4, 10, 25, 50, Math.floor(valid.length / 4), Math.floor(valid.length / 2), valid.length - 20, valid.length - 5]) {
      expectError(valid.slice(0, n));
    }
    expectError(JSON.stringify(populatedBuild()).slice(0, 80));
    for (const input of ['SA1', 'SA1!!!!', 'not a code', 'https://example.test/#/import/', 'https://example.test/?code=', '?code=SA1', '%%%', '[]', '[{"name":"x"}]', 'null', 'true', 'false', '42', 'SA1' + 'A'.repeat(40)]) {
      expectError(input);
    }
    for (let n = 0; n < valid.length; n += 7) {
      expect(() => decodeBuild(valid.slice(0, n), data, index), `prefix ${n}`).not.toThrow();
    }
  });
  afterEach(() => vi.unstubAllGlobals());
});

describe('backup registry, export/validate/apply and reset', () => {
  function storageWith(initial: Record<string, string> = {}) {
    const base = memoryStorage();
    for (const [k, v] of Object.entries(initial)) base.setItem(k, v);
    return base;
  }
  function makeBuild(id: string, name: string, extra: Partial<Build> = {}): Build {
    return {
      id, name, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z',
      dataVersion: '2026-12-19', notes: '', specializationId: null, party: [], perkRanks: {}, anointments: [],
      ascensionAllSpecs: false, relics: [], cardTargets: {}, guildTargets: {}, ...extra,
    } as Build;
  }
  const SAMPLE_PREFS: Record<string, string> = {
    'siralim-atlas.codex.favorites.v1': JSON.stringify({ creatures: ['creature:1'] }),
    'siralim-atlas.codex.recents.v1': JSON.stringify([{ tab: 'spells', id: 'spell:fireball', at: 1 }]),
    'siralim-atlas.replay.speed.v1': '2',
    'siralim-atlas.command.recents.v1': JSON.stringify(['build_1']),
    'atlas.sim.options.v2': JSON.stringify({ horizon: 10 }),
    'atlas.guides.plan.v1': JSON.stringify({ build_1: { guideId: 'atlas:x', guideRevision: 1, targetStageId: 'mid' } }),
    'atlas.compare.defaults.v1': JSON.stringify({ version: 1, scenarioMode: 'auto', baseMode: 'sim', baseSettings: null }),
    'atlas.compare.default.picks.v1': JSON.stringify(['mine:build_1']),
    'atlas.compare.default.set.v1': JSON.stringify({ v: 1, mode: 'custom', picks: ['dummy'], gateDifficulty: 1 }),
    'atlas.optimize.config.build.build_1.v1': JSON.stringify({ version: 1 }),
    'atlas.playbook.progress.build_1.v1': JSON.stringify({ steps: ['x'] }),
    'atlas.advisor.prefs.v1': JSON.stringify({ dismissed: [] }),
    'atlas.acquisition.ui.build_1.v1': JSON.stringify({ hideDone: true }),
    'siralim.atlas.home.view': 'cards',
    'siralim.atlas.builds.railCollapsed': '1',
    'siralim.atlas.settings.section': 'storage',
    'atlas.upgrade.recents.v1': JSON.stringify(['build_1']),
    'siralim.atlas.picker.recents.creature': JSON.stringify(['creature:1']),
  };

  const EXCLUDED_PREFS: Record<string, string> = {
    'siralim-atlas.builds.v1.corrupt-backup': '[{"broken":',
    'siralim-atlas.submissions.v1': JSON.stringify([{ id: 'sub_1', title: 'Receipt', slugHint: 'receipt', createdAt: '2026-01-01T00:00:00.000Z' }]),
    'siralim-atlas.submit-draft.v1': JSON.stringify({ title: 'draft' }),
    'siralim-atlas.submit-drafts.v2': JSON.stringify({ build_1: { title: 'draft' } }),
    'siralim-atlas.submissions.edits.v1': JSON.stringify({ sub_1: { buildId: 'build_1' } }),
    'siralim-atlas.owner.token.v1': 'owner-admin-secret',
    'atlas.optimize.result.global.v1': JSON.stringify({ snapshot: { result: {} }, pins: [] }),
    'atlas.optimize.result.build.build_1.v1': JSON.stringify({ snapshot: { result: {} }, pins: [] }),
    'atlas.optimize.jobs.v1': JSON.stringify({ version: 1, jobs: [] }),
    'atlas.numbers.ticks.build_1.v1': JSON.stringify({ v: 1, goals: { damage: 5 } }),
    'siralim.atlas.picker.memory.v1.build_1.creature': JSON.stringify({ query: 'angel' }),
    'siralim-atlas.iru.pending.v1': JSON.stringify({ savedAt: 1, data: { pending: [] } }),
    'siralim-atlas.iru.votes.v1:1': JSON.stringify({ savedAt: 1, data: {} }),
    'siralim-atlas.iru.ballots.v1:sub_1': JSON.stringify({ token: 'ballot' }),
    'siralim-atlas.iru.auth.v1': JSON.stringify({ token: 'auth' }),
    'siralim-atlas.iru.cloudSync.v1': JSON.stringify({ enabled: true }),
  };

  it('classifies preference, session and cache keys and clears matching keys safely', () => {
    expect(isAppPrefKey(BUILDS_STORAGE_KEY)).toBe(false);
    for (const key of Object.values(APP_STORAGE_KEYS)) {
      if (key !== BUILDS_STORAGE_KEY) expect(isAppPrefKey(key), key).toBe(true);
    }
    for (const prefix of APP_STORAGE_PREFIXES) expect(isAppPrefKey(`${prefix}abc`)).toBe(true);
    for (const bad of ['some-other-app.setting', 'atlas-not-ours', '']) expect(isAppPrefKey(bad)).toBe(false);
    const localKeys = new Set<string>(Object.values(APP_STORAGE_KEYS));
    const localPrefixes = new Set<string>(APP_STORAGE_PREFIXES);
    for (const key of Object.values(APP_SESSION_ONLY_KEYS)) expect(localKeys.has(key)).toBe(false);
    for (const prefix of APP_SESSION_ONLY_PREFIXES) {
      expect(localPrefixes.has(prefix)).toBe(false);
      expect(APP_SESSION_ONLY_PREFIXES).toContain(prefix);
    }
    for (const prefix of ['atlas.compare.picks.v1.', 'atlas.compare.set.v1.', 'atlas.playbook.snapshot.v1.', 'siralim-atlas.numbers.scenario.v1:', 'siralim.atlas.wb.specSkipped.']) {
      expect(APP_SESSION_ONLY_PREFIXES).toContain(prefix);
    }
    expect(APP_SESSION_ONLY_KEYS.slotClipboard).toBe('siralim.atlas.wb.slotClipboard');
    expect(isAppCacheKey('siralim-atlas.iru.votes.v1:12')).toBe(true);
    expect(isAppCacheKey('atlas.sim.options.v2')).toBe(false);
    expect(isAppPrefKey('siralim-atlas.iru.pending.v1')).toBe(false);
    expect(isAppStorageKey('siralim-atlas.iru.pending.v1')).toBe(true);
    expect(isAppStorageKey(BUILDS_STORAGE_KEY)).toBe(true);
    expect(isAppPrefKey('siralim-atlas.builds.v1.corrupt-backup')).toBe(false);
    expect(isAppStorageKey('siralim-atlas.builds.v1.corrupt-backup')).toBe(true);
    expect(isAppSessionKey('atlas.compare.picks.v1.global')).toBe(true);
    expect(isAppSessionKey('atlas.sim.options.v2')).toBe(false);
    for (const key of Object.keys(EXCLUDED_PREFS)) {
      expect(isBackupExcludedKey(key), key).toBe(true);
      expect(isSlimBackupPrefKey(key), key).toBe(false);
    }
    for (const key of Object.keys(SAMPLE_PREFS)) {
      expect(isBackupExcludedKey(key), key).toBe(false);
      expect(isSlimBackupPrefKey(key), key).toBe(true);
    }

    const storage = storageWith({ ...SAMPLE_PREFS, 'unrelated.key': 'keep' });
    const removed = clearLocalKeys(storage, { keys: ['siralim-atlas.codex.favorites.v1'], prefixes: ['siralim.atlas.picker.recents.'] });
    expect(removed).toEqual(['siralim-atlas.codex.favorites.v1', 'siralim.atlas.picker.recents.creature']);
    expect(storage.getItem('siralim-atlas.codex.recents.v1')).not.toBeNull();
    expect(storage.getItem('unrelated.key')).toBe('keep');
    expect(clearLocalKeys(storageWith({ foo: 'bar' }), {})).toEqual([]);
    const hostile: BackupStorage = { length: 2, key: () => { throw new Error('blocked'); }, getItem: () => null, setItem: () => {}, removeItem: () => {} };
    expect(clearLocalKeys(hostile, { keys: ['atlas.sim.options.v2'] })).toEqual([]);
  });

  it('round-trips backups through export/validate/apply and handles stored/malformed/omitted builds', async () => {
    const builds = [makeBuild('build_1', 'Hell Knight Bruiser', { specializationId: 'spec:hell-knight' }), makeBuild('build_2', 'Burning Team')];
    const storage = storageWith({ ...SAMPLE_PREFS, 'unrelated.key': 'keep-me' });
    const now = new Date(2026, 11, 22, 9, 30, 0);
    const backup = exportBackup(storage, builds, { now });
    expect(backup).toMatchObject({ format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now.toISOString(), appVersion: APP_VERSION });
    expect(backup.prefs).toEqual(SAMPLE_PREFS);
    const validated = validateBackup(backupToJson(backup));
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;
    expect(validated.summary).toMatchObject({ builds: 2, prefCount: Object.keys(SAMPLE_PREFS).length, buildNames: ['Hell Knight Bruiser', 'Burning Team'] });
    expect(validated.summary.prefKeys).toEqual(Object.keys(SAMPLE_PREFS).sort());
    const target = storageWith({
      [BUILDS_STORAGE_KEY]: JSON.stringify([makeBuild('build_old', 'Old build')]),
      'atlas.sim.options.v2': '{"horizon":3}', 'atlas.optimize.presets.v1': '["stale"]', 'unrelated.key': 'keep-me',
    });
    applyBackup(target, validated.backup);
    expect((JSON.parse(target.getItem(BUILDS_STORAGE_KEY)!) as Build[]).map((b) => b.id)).toEqual(['build_1', 'build_2']);
    expect(target.getItem('atlas.sim.options.v2')).toBe(SAMPLE_PREFS['atlas.sim.options.v2']);
    expect(target.getItem('atlas.optimize.presets.v1')).toBeNull();
    expect(target.getItem('unrelated.key')).toBe('keep-me');

    const stored = storageWith({ [BUILDS_STORAGE_KEY]: JSON.stringify([makeBuild('build_stored', 'Stored')]), 'atlas.guides.plan.v1': '{}' });
    expect(exportBackup(stored).builds?.map((b) => b.id)).toEqual(['build_stored']);
    expect(Object.keys(exportBackup(stored).prefs)).toEqual(['atlas.guides.plan.v1']);
    expect(exportBackup(stored, []).builds).toEqual([]);
    expect(exportBackup(storageWith({ [BUILDS_STORAGE_KEY]: '{not json' })).builds).toEqual([]);
    const emptyTarget = storageWith({ [BUILDS_STORAGE_KEY]: JSON.stringify([makeBuild('b1', 'Old')]), 'atlas.sim.options.v2': '{}' });
    applyBackup(emptyTarget, { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: '2026-12-22T00:00:00.000Z', builds: undefined, prefs: { 'siralim.atlas.home.view': 'rows' } });
    expect(emptyTarget.getItem(BUILDS_STORAGE_KEY)).toBe('[]');
    expect(emptyTarget.getItem('atlas.sim.options.v2')).toBeNull();
    expect(emptyTarget.getItem('siralim.atlas.home.view')).toBe('rows');

    // Adapter path (IndexedDB): builds go through persistBuilds instead of the legacy key.
    let persistedIds: string[] | null = null;
    const adapterTarget = storageWith({
      [BUILDS_STORAGE_KEY]: JSON.stringify([makeBuild('stale', 'Stale')]),
      [CORRUPT_BUILDS_BACKUP_KEY]: 'corrupt-old',
      'atlas.sim.options.v2': '{"horizon":3}',
      'unrelated.key': 'keep-me',
    });
    await applyBackup(adapterTarget, validated.backup, {
      persistBuilds: async (restored) => {
        persistedIds = restored.map((b) => b.id);
      },
    });
    expect(persistedIds).toEqual(['build_1', 'build_2']);
    expect(adapterTarget.getItem(BUILDS_STORAGE_KEY)).toBeNull();
    // Corrupt-builds backup is preserved across imports (only Delete everything / explicit Clear removes it).
    expect(adapterTarget.getItem(CORRUPT_BUILDS_BACKUP_KEY)).toBe('corrupt-old');
    expect(adapterTarget.getItem('atlas.sim.options.v2')).toBe(SAMPLE_PREFS['atlas.sim.options.v2']);
    expect(adapterTarget.getItem('unrelated.key')).toBe('keep-me');
  });

  it('rejects invalid backups and preserves/excludes personality and API cache prefs correctly', () => {
    const valid = () => exportBackup(storageWith(SAMPLE_PREFS), [makeBuild('b1', 'One')]);
    expect(validateBackup('')).toEqual({ ok: false, error: 'The backup file is empty.' });
    expect(validateBackup('{oops')).toEqual({ ok: false, error: 'That file is not valid JSON.' });
    expect(validateBackup('[]').ok).toBe(false);
    expect(validateBackup(JSON.stringify({ format: 'something-else', version: 1 }))).toEqual({ ok: false, error: 'That file is not a Siralim Atlas backup.' });
    expect(validateBackup(JSON.stringify(makeBuild('b1', 'One'))).ok).toBe(false);
    expect(validateBackup(JSON.stringify({ ...valid(), version: 0 }))).toEqual({ ok: false, error: 'This backup version is not supported.' });
    expect(validateBackup(JSON.stringify({ ...valid(), version: 2 }))).toEqual({ ok: false, error: 'This backup needs a newer app version (format v2).' });
    expect(validateBackup(JSON.stringify({ ...valid(), exportedAt: 123 })).ok).toBe(false);
    expect(validateBackup(JSON.stringify({ ...valid(), appVersion: 5 })).ok).toBe(false);
    const noPrefs = { ...valid() };
    delete (noPrefs as Record<string, unknown>).prefs;
    expect(validateBackup(JSON.stringify(noPrefs))).toEqual({ ok: false, error: 'The backup is missing its preferences.' });
    expect(validateBackup(JSON.stringify({ ...valid(), prefs: { 'atlas.sim.options.v2': 42 } })).ok).toBe(false);
    const foreign = validateBackup(JSON.stringify({ ...valid(), prefs: { 'other-app.secret-token': 'x' } }));
    expect(foreign.ok).toBe(false);
    if (!foreign.ok) {
      expect(foreign.error).toContain('unsupported preference key');
      expect(foreign.error).not.toContain('other-app.secret-token');
    }
    expect(validateBackup(JSON.stringify({ ...valid(), prefs: { [BUILDS_STORAGE_KEY]: '[]' } })).ok).toBe(false);
    const base = valid();
    for (const builds of ['nope', [null], [{ ...makeBuild('b1', 'One'), party: 'no' }]]) {
      expect(validateBackup(JSON.stringify({ ...base, builds })).ok).toBe(false);
    }
    expect(validateBackup(JSON.stringify({ ...base, builds: [{ ...makeBuild('b1', 'One'), isSample: true }] })).ok).toBe(false);
    const dup = validateBackup(JSON.stringify({ ...base, builds: [makeBuild('b1', 'One'), makeBuild('b1', 'Two')] }));
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error).toContain('more than once');
    const { builds: _omitted, ...withoutBuilds } = base as unknown as Record<string, unknown>;
    const omittedRes = validateBackup(JSON.stringify(withoutBuilds));
    expect(omittedRes.ok).toBe(true);
    if (omittedRes.ok) {
      expect(omittedRes.summary.builds).toBe(0);
      expect(omittedRes.backup.builds).toEqual([]);
    }

    const cache = { 'siralim-atlas.iru.votes.v1:12': '{"savedAt":1,"data":{}}', 'siralim-atlas.iru.pending.v1': '{"savedAt":1,"data":{"pending":[]}}' };
    const cacheStorage = storageWith({ ...SAMPLE_PREFS, ...EXCLUDED_PREFS, ...cache });
    const excludedPrefKeys = Object.keys(EXCLUDED_PREFS).filter((key) => !isAppCacheKey(key) && key !== 'siralim-atlas.builds.v1.corrupt-backup');
    expect(listAppPrefKeys(cacheStorage)).toEqual([...Object.keys(SAMPLE_PREFS), ...excludedPrefKeys].sort());
    expect(listAppPrefKeys(cacheStorage)).not.toContain('siralim-atlas.builds.v1.corrupt-backup');
    expect(listBackupPrefKeys(cacheStorage)).toEqual(Object.keys(SAMPLE_PREFS).sort());
    const backup = exportBackup(cacheStorage, [makeBuild('b1', 'One')]);
    expect(backup.prefs).toEqual(SAMPLE_PREFS);
    for (const key of [...Object.keys(EXCLUDED_PREFS), ...Object.keys(cache)]) {
      expect(backup.prefs[key], key).toBeUndefined();
    }
    expect(estimateAppDataBytes(cacheStorage)).toBeGreaterThanOrEqual(estimateAppDataBytes(storageWith(SAMPLE_PREFS)));
    const legacy = { ...backup, prefs: { ...backup.prefs, ...EXCLUDED_PREFS, ...cache } };
    const legacyValidated = validateBackup(JSON.stringify(legacy));
    expect(legacyValidated.ok).toBe(true);
    if (legacyValidated.ok) {
      expect(legacyValidated.backup.prefs).toEqual(SAMPLE_PREFS);
      expect(legacyValidated.ignoredPrefCount).toBe(new Set([...Object.keys(EXCLUDED_PREFS), ...Object.keys(cache)]).size);
    }
    // Older backups containing excluded keys cannot refill localStorage or import admin tokens.
    const oldBackupTarget = storageWith({ 'unrelated.key': 'keep' });
    applyBackup(oldBackupTarget, legacy);
    expect(oldBackupTarget.getItem('unrelated.key')).toBe('keep');
    for (const key of [...Object.keys(EXCLUDED_PREFS), ...Object.keys(cache)]) {
      expect(oldBackupTarget.getItem(key), key).toBeNull();
    }
    for (const [key, value] of Object.entries(SAMPLE_PREFS)) {
      expect(oldBackupTarget.getItem(key), key).toBe(value);
    }
    // Direct applyBackup also filters excluded keys from hand-built/old backup objects.
    const directTarget = storageWith({});
    applyBackup(directTarget, {
      format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: '2026-12-22T00:00:00.000Z', builds: [],
      prefs: { ...EXCLUDED_PREFS, ...SAMPLE_PREFS },
    });
    for (const key of Object.keys(EXCLUDED_PREFS)) expect(directTarget.getItem(key), key).toBeNull();
    expect(directTarget.getItem('siralim.atlas.home.view')).toBe('cards');
    const cacheTarget = storageWith({ ...cache, 'unrelated.key': 'keep' });
    applyBackup(cacheTarget, { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: '2026-12-22T00:00:00.000Z', builds: [], prefs: { 'siralim.atlas.home.view': 'cards' } });
    expect(cacheTarget.getItem('siralim-atlas.iru.votes.v1:12')).toBeNull();
    expect(cacheTarget.getItem('unrelated.key')).toBe('keep');

    const resetStorage = storageWith({
      ...SAMPLE_PREFS, 'atlas.optimize.presets.v1': '[]', 'atlas.optimize.config.build.b1': '{}',
      'siralim.atlas.wb.slotClipboard': 'x', [BUILDS_STORAGE_KEY]: JSON.stringify([makeBuild('b1', 'One')]),
      [CORRUPT_BUILDS_BACKUP_KEY]: 'corrupt',
      'unrelated.key': 'keep', theme: 'dark', 'atlas-not-ours': 'also keep',
    });
    const removed = resetLocalData(resetStorage);
    expect(removed).toEqual([...removed].sort());
    expect(removed).toEqual(expect.arrayContaining([
      BUILDS_STORAGE_KEY, CORRUPT_BUILDS_BACKUP_KEY, 'atlas.optimize.config.build.b1', 'siralim.atlas.wb.slotClipboard',
    ]));
    expect(resetStorage.getItem(CORRUPT_BUILDS_BACKUP_KEY)).toBeNull();
    expect(resetStorage.getItem('unrelated.key')).toBe('keep');
    expect(resetStorage.getItem('theme')).toBe('dark');
    expect(resetStorage.getItem('atlas-not-ours')).toBe('also keep');
    expect(resetLocalData(storageWith({ foo: 'bar' }))).toEqual([]);

    expect(backupFilename(new Date(2026, 11, 22, 23, 59, 0))).toBe('siralim-atlas-backup-2026-12-22.json');
    const summary = summarizeBackup(exportBackup(storageWith({ 'atlas.sim.options.v2': '{}' }), [makeBuild('b1', 'Alpha')]));
    expect(summary).toMatchObject({ format: BACKUP_FORMAT, version: BACKUP_VERSION, builds: 1, prefCount: 1, buildNames: ['Alpha'] });

    const personalityBuild = makeBuild('b1', 'Personality Backup', {
      party: [{
        id: 'slot_1', creatureId: 'creature:aegis-angel', fusionId: null,
        artifact: { typeId: null, tier: 1, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
        artifactTraitId: null, nether: makeEmptyNether(), gems: [], personality: 'personality:lazy', notes: '',
      }],
    });
    const pBackup = exportBackup(storageWith({ 'atlas.sim.options.v2': '{}' }), [personalityBuild], { now: new Date('2026-12-27T12:00:00.000Z') });
    const pValidated = validateBackup(backupToJson(pBackup));
    expect(pValidated.ok).toBe(true);
    if (pValidated.ok) expect(pValidated.backup.builds![0].party[0].personality).toBe('personality:lazy');
    const badPers = JSON.parse(backupToJson(pBackup));
    badPers.builds[0].party[0].personality = 42;
    const badRes = validateBackup(JSON.stringify(badPers));
    expect(badRes.ok).toBe(false);
    if (!badRes.ok) expect(badRes.error).toMatch(/personality/i);
  });
});

describe('v4.8 backup import safety and protected build state keys', () => {
  function storageWith(initial: Record<string, string> = {}) {
    const base = memoryStorage();
    for (const [k, v] of Object.entries(initial)) base.setItem(k, v);
    return base;
  }
  function makeBuild(id: string, name: string, extra: Partial<Build> = {}): Build {
    return {
      id, name, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-02T00:00:00.000Z',
      dataVersion: '2026-12-19', notes: '', specializationId: null, party: [], perkRanks: {}, anointments: [],
      ascensionAllSpecs: false, relics: [], cardTargets: {}, guildTargets: {}, ...extra,
    } as Build;
  }
  const SAMPLE_PREFS: Record<string, string> = {
    'siralim-atlas.codex.favorites.v1': JSON.stringify({ creatures: ['creature:1'] }),
    'atlas.sim.options.v2': JSON.stringify({ horizon: 10 }),
    'siralim.atlas.home.view': 'cards',
  };

  it('preserves account/auth/cloudSync/ballots/corrupt-backup/journal/marker and writes builds before prefs', async () => {
    const protectedSeed: Record<string, string> = {
      [IRU_AUTH_STORAGE_KEY]: '{"token":"auth"}',
      [IRU_CLOUD_SYNC_STORAGE_KEY]: '{"accountId":"acc"}',
      [`${IRU_BALLOT_STORAGE_PREFIX}sub_1`]: '{"token":"ballot"}',
      [CORRUPT_BUILDS_BACKUP_KEY]: 'corrupt-keep',
      [BUILDS_JOURNAL_KEY]: '{"version":1,"tabs":{}}',
      [BUILDS_STATE_MARKER_KEY]: '{"version":1,"hadBuilds":true,"count":1,"updatedAt":1}',
    };
    const oldBuild = makeBuild('build_old', 'Old');
    const newBuild = makeBuild('build_new', 'New');
    const target = storageWith({
      ...protectedSeed,
      'atlas.sim.options.v2': '{"old":true}',
      'siralim-atlas.iru.votes.v1:12': '{"savedAt":1,"data":{}}',
      [BUILDS_STORAGE_KEY]: JSON.stringify([oldBuild]),
      'unrelated.key': 'keep',
    });
    const backup = {
      format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: '2026-12-29T00:00:00.000Z',
      builds: [newBuild], prefs: { 'siralim.atlas.home.view': 'cards' },
    };
    const seenDuringPersist: Record<string, string | null> = {};
    await applyBackup(target, backup, {
      persistBuilds: async (builds) => {
        expect(builds.map((build) => build.id)).toEqual(['build_new']);
        // Prefs/legacy build key are still the old state while the IDB replace runs.
        seenDuringPersist.oldPref = target.getItem('atlas.sim.options.v2');
        seenDuringPersist.cache = target.getItem('siralim-atlas.iru.votes.v1:12');
        seenDuringPersist.legacyBuilds = target.getItem(BUILDS_STORAGE_KEY);
      },
    });
    expect(seenDuringPersist).toEqual({
      oldPref: '{"old":true}',
      cache: '{"savedAt":1,"data":{}}',
      legacyBuilds: JSON.stringify([oldBuild]),
    });
    for (const [key, value] of Object.entries(protectedSeed)) {
      expect(target.getItem(key), key).toBe(value);
    }
    expect(target.getItem('atlas.sim.options.v2')).toBeNull();
    expect(target.getItem('siralim-atlas.iru.votes.v1:12')).toBeNull();
    expect(target.getItem(BUILDS_STORAGE_KEY)).toBeNull();
    expect(target.getItem('siralim.atlas.home.view')).toBe('cards');
    expect(target.getItem('unrelated.key')).toBe('keep');

    // If the builds write fails, prefs/cache/legacy build key stay completely untouched.
    const failTarget = storageWith({
      ...protectedSeed,
      'atlas.sim.options.v2': '{"old":true}',
      'siralim-atlas.iru.votes.v1:12': '{"savedAt":1,"data":{}}',
      [BUILDS_STORAGE_KEY]: JSON.stringify([oldBuild]),
    });
    await expect(applyBackup(failTarget, backup, {
      persistBuilds: async () => { throw new Error('idb write failed'); },
    })).rejects.toThrow('idb write failed');
    expect(failTarget.getItem('atlas.sim.options.v2')).toBe('{"old":true}');
    expect(failTarget.getItem('siralim-atlas.iru.votes.v1:12')).toBe('{"savedAt":1,"data":{}}');
    expect(failTarget.getItem(BUILDS_STORAGE_KEY)).toBe(JSON.stringify([oldBuild]));
    expect(failTarget.getItem('siralim.atlas.home.view')).toBeNull();
    for (const [key, value] of Object.entries(protectedSeed)) {
      expect(failTarget.getItem(key), key).toBe(value);
    }

    // Old/hand-built backups carrying excluded keys (incl. journal/marker/auth) are filtered.
    const legacyBackup = {
      ...backup,
      prefs: {
        ...backup.prefs,
        [CORRUPT_BUILDS_BACKUP_KEY]: 'evil-corrupt',
        [BUILDS_JOURNAL_KEY]: 'evil-journal',
        [BUILDS_STATE_MARKER_KEY]: 'evil-marker',
        [IRU_AUTH_STORAGE_KEY]: 'evil-auth',
        'siralim-atlas.iru.votes.v1:12': 'evil-cache',
      },
    };
    const validated = validateBackup(JSON.stringify(legacyBackup));
    expect(validated.ok).toBe(true);
    if (validated.ok) {
      expect(validated.ignoredPrefCount).toBe(5);
      expect(validated.backup.prefs).toEqual(backup.prefs);
    }
    const legacyTarget = storageWith({ ...protectedSeed });
    await applyBackup(legacyTarget, legacyBackup);
    for (const [key, value] of Object.entries(protectedSeed)) {
      expect(legacyTarget.getItem(key), key).toBe(value);
    }
    expect(legacyTarget.getItem('siralim.atlas.home.view')).toBe('cards');
    expect((JSON.parse(legacyTarget.getItem(BUILDS_STORAGE_KEY)!) as Build[]).map((b) => b.id))
      .toEqual(['build_new']);
  });

  it('excludes journal/marker from slim backups and preferences while Delete everything clears them', () => {
    for (const key of [BUILDS_JOURNAL_KEY, BUILDS_STATE_MARKER_KEY, CORRUPT_BUILDS_BACKUP_KEY]) {
      expect(isAppPrefKey(key), key).toBe(false);
      expect(isAppStorageKey(key), key).toBe(true);
      expect(isBackupExcludedKey(key), key).toBe(true);
      expect(isSlimBackupPrefKey(key), key).toBe(false);
    }
    const storage = storageWith({
      ...SAMPLE_PREFS,
      [BUILDS_JOURNAL_KEY]: 'journal',
      [BUILDS_STATE_MARKER_KEY]: 'marker',
      [CORRUPT_BUILDS_BACKUP_KEY]: 'corrupt',
      'atlas.sim.options.v2': SAMPLE_PREFS['atlas.sim.options.v2'],
      [BUILDS_STORAGE_KEY]: '[]',
    });
    expect(listBackupPrefKeys(storage)).toEqual(Object.keys(SAMPLE_PREFS).sort());
    const backup = exportBackup(storage, [makeBuild('b1', 'One')]);
    expect(backup.prefs).toEqual(SAMPLE_PREFS);
    expect(listAppPrefKeys(storage)).not.toContain(BUILDS_JOURNAL_KEY);
    expect(listAppPrefKeys(storage)).not.toContain(BUILDS_STATE_MARKER_KEY);
    const removed = resetLocalData(storage);
    expect(removed).toEqual(expect.arrayContaining([
      BUILDS_JOURNAL_KEY, BUILDS_STATE_MARKER_KEY, CORRUPT_BUILDS_BACKUP_KEY, BUILDS_STORAGE_KEY,
    ]));
    expect(storage.getItem(BUILDS_JOURNAL_KEY)).toBeNull();
    expect(storage.getItem(BUILDS_STATE_MARKER_KEY)).toBeNull();
    expect(storage.getItem(CORRUPT_BUILDS_BACKUP_KEY)).toBeNull();
  });
});
