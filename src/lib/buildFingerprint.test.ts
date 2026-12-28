import { describe, expect, it } from 'vitest';
import type { Build } from './types';
import { createEmptyBuild } from './build';
import { buildSemanticFingerprint, sameBuildForWorkbench, sameBuildIgnoringDisplay } from './buildFingerprint';

function baseBuild(): Build {
  const b = createEmptyBuild('snap-1', 'Base Build');
  b.id = 'build_test';
  b.party[0]!.creatureId = 'creature:aegis-angel';
  b.party[1]!.creatureId = 'creature:diamond-paragon';
  b.party[0]!.artifactTraitId = 'trait:flesh-rot';
  b.party[0]!.artifact.tier = 5;
  b.specializationId = 'spec:evoker';
  b.perkRanks = { 'perk:evoker:echo': 1 };
  b.anointments = ['perk:evoker:burst'];
  b.relics = [{ id: 'rp1', relicId: 'relic:5740-ng', bearer: 0, rank: 5 }];
  b.cardTargets = { 'cardset:abomination': 2 };
  b.guildTargets = { chaos: 3 };
  b.macros = [{ id: 'm1', name: 'Opening', lines: [] }];
  return b;
}

const clone = (b: Build): Build => JSON.parse(JSON.stringify(b)) as Build;

describe('buildSemanticFingerprint', () => {
  it('ignores display-only fields, free-form notes, item notes, acquisition ticks and timestamps', () => {
    const a = baseBuild();
    const fp = buildSemanticFingerprint(a, { meta: { snapshot: 's', version: '1' } as never });
    const b = clone(a);
    b.name = 'Renamed';
    b.notes = 'New strategy notes';
    b.createdAt = '2099-01-01T00:00:00.000Z';
    b.updatedAt = '2099-01-02T00:00:00.000Z';
    b.itemNotes = { 'slot:1': 'Remember this' };
    b.acquisitionDone = ['trait:flesh-rot'];
    b.party[0]!.notes = 'Slot note only';
    b.party[0]!.nether.note = 'Nether note only';
    expect(buildSemanticFingerprint(b, { meta: { snapshot: 's', version: '1' } as never })).toBe(fp);
  });

  it('changes for personality, macros, gemSlotBonus and every semantic build field', () => {
    const base = baseBuild();
    const fp = () => buildSemanticFingerprint(base);
    const initial = fp();
    const mutations: Array<(b: Build) => void> = [
      (b) => { b.party[0]!.personality = 'personality:lazy'; },
      (b) => { b.macros = [{ id: 'm1', name: 'Changed', lines: [] }]; },
      (b) => { b.party[0]!.gemSlotBonus = 2; },
      (b) => { b.party[0]!.creatureId = 'creature:abomination-brute'; },
      (b) => { b.party[0]!.fusionId = 'creature:abomination-brute'; },
      (b) => { b.party[0]!.artifact.typeId = 'sword'; },
      (b) => { b.party[0]!.artifact.tier = 6; },
      (b) => { b.party[0]!.artifact.extraUpgrade = true; },
      (b) => { b.party[0]!.artifact.statSlots[0] = 'artmod:attackdamage'; },
      (b) => { b.party[0]!.artifact.trickSlots[0] = 'artmod:criticalchance'; },
      (b) => { b.party[0]!.artifact.spellSlotId = 'spell:absolute-corruption'; },
      (b) => { b.party[0]!.artifactTraitId = 'trait:quell'; },
      (b) => { b.party[0]!.nether.enabled = true; },
      (b) => { b.party[0]!.nether.traitIds[0] = 'trait:quell'; },
      (b) => { b.party[0]!.nether.spellIds[0] = 'spell:absolute-corruption'; },
      (b) => { b.party[0]!.nether.extraGemSlots = 1; },
      (b) => { b.party[0]!.gems[0]!.spellId = 'spell:absolute-corruption'; },
      (b) => { b.party[0]!.gems[0]!.tier = 5; },
      (b) => { b.party[0]!.gems[0]!.propertyIds[0] = 'gemprop:cascading'; },
      (b) => { b.specializationId = 'spec:cleric'; },
      (b) => { b.perkRanks = { 'perk:evoker:echo': 2 }; },
      (b) => { b.anointments = []; },
      (b) => { b.ascensionAllSpecs = true; },
      (b) => { b.relics[0]!.rank = 6; },
      (b) => { b.cardTargets = { 'cardset:abomination': 3 }; },
      (b) => { b.guildTargets = { chaos: 4 }; },
    ];
    for (const mutate of mutations) {
      const next = clone(base);
      mutate(next);
      expect(buildSemanticFingerprint(next)).not.toBe(initial);
    }
  });

  it('includes the data snapshot/version in the fingerprint', () => {
    const b = baseBuild();
    const fpA = buildSemanticFingerprint(b, { meta: { snapshot: 's1', version: '1' } as never });
    const fpB = buildSemanticFingerprint(b, { meta: { snapshot: 's2', version: '1' } as never });
    const fpC = buildSemanticFingerprint(b, { meta: { snapshot: 's1', version: '2' } as never });
    expect(fpB).not.toBe(fpA);
    expect(fpC).not.toBe(fpA);
  });
});

describe('sameBuildForWorkbench', () => {
  it('ignores name and timestamps only', () => {
    const a = baseBuild();
    // Store updates preserve every untouched field's reference; mirror that shape.
    const b: Build = {
      ...a,
      name: 'Renamed',
      updatedAt: '2099-01-01T00:00:00.000Z',
      createdAt: '2099-01-01T00:00:00.000Z',
    };
    expect(sameBuildForWorkbench(a, b)).toBe(true);
    expect(sameBuildIgnoringDisplay(a, b)).toBe(true);
  });

  it('detects notes, item notes, acquisition ticks, personality, macros and gemSlotBonus changes', () => {
    const a = baseBuild();
    const patchSlot = (b: Build, idx: number, patch: Partial<Build['party'][number]>): Build => ({
      ...b,
      party: b.party.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    });
    const mutations: Array<(b: Build) => Build> = [
      (b) => ({ ...b, notes: 'changed' }),
      (b) => ({ ...b, itemNotes: { 'slot:1': 'note' } }),
      (b) => ({ ...b, acquisitionDone: ['trait:quell'] }),
      (b) => patchSlot(b, 0, { notes: 'slot note' }),
      (b) => patchSlot(b, 0, { personality: 'personality:lazy' }),
      (b) => ({ ...b, macros: [{ id: 'm1', name: 'Changed', lines: [] }] }),
      (b) => patchSlot(b, 0, { gemSlotBonus: 1 }),
    ];
    for (const mutate of mutations) {
      expect(sameBuildForWorkbench(a, mutate(a))).toBe(false);
    }
  });
});
