import { describe, expect, it } from 'vitest';
import { diffSubmissionRevision, type DiffEntry, type DiffSourceInput } from './submissionDiff';
import { makeTestBuild, testData, testIndex } from '../features/playbook/playbookTestFixtures';
import { addMacro } from './macros';
import type { Build } from './types';

function sourceFrom(build: Build) {
  const firstRelic = Array.from(testIndex.relicById.keys())[0];
  const firstSpell = Array.from(testIndex.spellById.keys())[0];
  const firstRelicRec = testIndex.relicById.get(firstRelic)!;
  return {
    build,
    title: 'Cleric Angel Wall',
    credit: 'Alice',
    era: 'story',
    summary: 'A short summary of the build.',
    strategy: 'A longer strategy description for the build.',
    tags: ['tanky'],
    extras: { turnOrder: 'Shield first.', realmDepth: 60 },
    evidence: { kind: 'simulated', score: 75, generatedAt: '2026-12-20T00:00:00.000Z' },
    _firstSpell: firstSpell,
    _relicName: firstRelicRec.name,
  };
}

function labels(diff: ReturnType<typeof diffSubmissionRevision>): string[] {
  return diff.changed.map((entry) => entry.label);
}

function entry(diff: ReturnType<typeof diffSubmissionRevision>, id: string): DiffEntry | undefined {
  return diff.changed.find((item) => item.id === id);
}

describe('submissionDiff', () => {
  const baseBuild = makeTestBuild({ id: 'build_diff', name: 'Cleric Wall', notes: 'Build notes text.' });

  it('returns identical for unchanged live and proposed sources', () => {
    const live = { build: baseBuild, title: 'Cleric Wall', credit: 'Alice', era: 'story', summary: 'S', strategy: 'St', tags: ['tanky'], extras: {}, meta: {} };
    const proposed = JSON.parse(JSON.stringify(live));
    const diff = diffSubmissionRevision(live, proposed, { index: testIndex, data: testData });
    expect(diff.identical).toBe(true);
    expect(diff.totalChanges).toBe(0);
    expect(diff.changed).toEqual([]);
    expect(diff.sections).toEqual([]);
  });

  it('reports title/credit/era/summary/strategy/tags/extras/evidence changes in Submission details', () => {
    const live = sourceFrom(baseBuild);
    const proposed = {
      ...live,
      title: 'Cleric Angel Wall v2',
      credit: 'Alice & Bob',
      era: 'post-story',
      summary: 'Updated summary of the build.',
      strategy: 'Updated strategy description.',
      tags: ['tanky', 'budget'],
      extras: { turnOrder: 'Shield first, then heal.', realmDepth: 90, changelog: 'v2 changes' },
      evidence: { kind: 'simulated', score: 82, generatedAt: '2026-12-22T00:00:00.000Z' },
    };
    const diff = diffSubmissionRevision(live, proposed, { index: testIndex, data: testData });
    expect(diff.identical).toBe(false);
    expect(labels(diff)).toEqual(expect.arrayContaining([
      'Title', 'Credit', 'Era', 'Short summary', 'Strategy & game plan', 'Tags', 'Turn order', 'Realm depth', 'Changelog', 'Simulated evidence',
    ]));
    expect(entry(diff, 'title')).toMatchObject({ from: 'Cleric Angel Wall', to: 'Cleric Angel Wall v2' });
    expect(entry(diff, 'era')).toMatchObject({ from: 'Story', to: 'Post-story' });
    expect(entry(diff, 'tags')).toMatchObject({ from: 'Tanky', to: 'Budget, Tanky' });
    expect(entry(diff, 'extras-realmDepth')).toMatchObject({ from: 'RD 60', to: 'RD 90' });
    expect(entry(diff, 'evidence')?.to).toContain('score 82');
    expect(diff.sections[0]).toMatchObject({ id: 'details', label: 'Submission details' });
  });

  it('diffs creatures, innate/fused/artifact traits, personality and gem slot bonus', () => {
    const aegis = testData.creatures.find((c) => c.name === 'Aegis Angel')!;
    const other = testData.creatures.find((c) => c.name === 'Diamond Paragon') ?? testData.creatures.find((c) => c.id !== aegis.id)!;
    const liveBuild = makeTestBuild({ id: 'build_traits' });
    liveBuild.party[0].creatureId = aegis.id;
    liveBuild.party[0].fusionId = null;
    liveBuild.party[0].artifactTraitId = null;
    const proposedBuild = JSON.parse(JSON.stringify(liveBuild)) as Build;
    proposedBuild.party[0].creatureId = other.id;
    proposedBuild.party[0].fusionId = aegis.id;
    proposedBuild.party[0].artifactTraitId = aegis.traitId;
    proposedBuild.party[0].personality = testData.rules.personalities?.[0]?.id ?? 'bold';
    proposedBuild.party[0].gemSlotBonus = 2;

    const diff = diffSubmissionRevision(
      { build: liveBuild },
      { build: proposedBuild },
      { index: testIndex, data: testData },
    );
    expect(labels(diff)).toEqual(expect.arrayContaining([
      'Slot 1 · Creature', 'Slot 1 · Fusion', 'Slot 1 · Innate trait', 'Slot 1 · Fused trait', 'Slot 1 · Artifact trait',
      'Slot 1 · Personality', 'Slot 1 · Gem slot bonus',
    ]));
    const creature = entry(diff, 'slot-1-creature')!;
    expect(creature.from).toContain(aegis.name);
    expect(creature.to).toContain(other.name);
    expect(entry(diff, 'slot-1-fusion')?.to).toContain(aegis.name);
    expect(entry(diff, 'slot-1-gemSlotBonus')).toMatchObject({ from: 'None', to: '+2 gem slots' });
    expect(entry(diff, 'slot-1-innate')?.from).not.toBe(entry(diff, 'slot-1-innate')?.to);
    expect(entry(diff, 'slot-1-artifact')?.to).toBe(testIndex.traitById.get(aegis.traitId)?.name ?? aegis.traitId);
    expect(diff.sections.find((section) => section.id === 'traits')?.entries.length).toBeGreaterThan(0);
  });

  it('diffs artifact type/stat/trick/spell, netherstone fields, spell gems, relics, cards, guilds, perks and anointments', () => {
    const liveBuild = makeTestBuild({ id: 'build_gear' });
    const proposedBuild = JSON.parse(JSON.stringify(liveBuild)) as Build;
    const slot = proposedBuild.party[0];
    const artType = Array.from(testIndex.artifactTypeById.keys())[0];
    const statMod = Array.from(testIndex.artModById.values()).find((m) => m.category === 'stat') ?? Array.from(testIndex.artModById.values())[0];
    const trickMod = Array.from(testIndex.artModById.values()).find((m) => m.category === 'trick');
    const spell = Array.from(testIndex.spellById.values()).find((s) => !s.legacyApiOnly) ?? Array.from(testIndex.spellById.values())[0];
    slot.artifact.typeId = artType;
    slot.artifact.tier = 25;
    slot.artifact.extraUpgrade = true;
    slot.artifact.statSlots = [statMod.id, null, null];
    if (trickMod) slot.artifact.trickSlots = [trickMod.id, null];
    slot.artifact.spellSlotId = spell.id;
    slot.nether.enabled = true;
    slot.nether.rarity = 4;
    slot.nether.traitIds = [testData.creatures[0].traitId, null, null];
    slot.nether.spellIds = [spell.id, null, null];
    slot.nether.extraGemSlots = 2;
    slot.nether.note = 'Use the extra gem slot on a defensive spell.';
    const gemProp = Array.from(testIndex.gemPropById.values())[0];
    slot.gems[0] = { spellId: spell.id, tier: 5, propertyIds: [gemProp?.id ?? null, null, null] };

    const relicId = Array.from(testIndex.relicById.keys())[0];
    proposedBuild.relics = [{ id: 'relic_1', relicId, bearer: 0, rank: 10 }];
    const cardId = Array.from(testIndex.cardById.keys())[0];
    proposedBuild.cardTargets = { [cardId]: 3 };
    const guildId = testData.reference.guilds[0]?.id;
    if (guildId) proposedBuild.guildTargets = { [guildId]: 12 };
    const perk = testData.perks[0];
    proposedBuild.perkRanks = { [perk.id]: 3 };
    const anoint = testData.perks.find((p) => p.id !== perk.id) ?? perk;
    proposedBuild.anointments = [anoint.id];

    const diff = diffSubmissionRevision(
      { build: liveBuild },
      { build: proposedBuild },
      { index: testIndex, data: testData },
    );
    expect(labels(diff)).toEqual(expect.arrayContaining([
      'Slot 1 · Artifact type', 'Slot 1 · Artifact tier', 'Slot 1 · Artifact stat materials',
      'Slot 1 · Netherstone', 'Slot 1 · Netherstone rarity', 'Slot 1 · Netherstone traits',
      'Slot 1 · Netherstone spells', 'Slot 1 · Netherstone extra gem slots', 'Slot 1 · Netherstone note',
      'Slot 1 · Spell gems', 'Relics', 'Card targets', 'Perk ranks', 'Anointments',
    ]));
    if (trickMod) expect(labels(diff)).toContain('Slot 1 · Artifact trick materials');
    if (guildId) expect(labels(diff)).toContain('Guild targets');
    expect(entry(diff, 'slot-1-type')?.to).toBe(testIndex.artifactTypeById.get(artType)?.name ?? artType);
    expect(entry(diff, 'slot-1-tier')).toMatchObject({ from: 'None', to: 'Tier 25 · extra upgrade' });
    expect(entry(diff, 'slot-1-stat')?.to).toContain(testIndex.artModById.get(statMod.id)?.name ?? statMod.id);
    expect(entry(diff, 'slot-1-spell')?.to).toBe(testIndex.spellById.get(spell.id)?.name ?? spell.id);
    expect(entry(diff, 'slot-1-netherstone')).toMatchObject({ from: 'Off', to: 'Enabled' });
    expect(entry(diff, 'slot-1-netherstone-rarity')).toMatchObject({ from: 'Rarity 0', to: 'Rarity 4' });
    expect(entry(diff, 'slot-1-netherstone-extra')).toMatchObject({ from: 'None', to: '+2 gem slots' });
    expect(entry(diff, 'slot-1-gems')?.to).toContain(`T5`);
    expect(entry(diff, 'relics')?.to).toContain('slot 1');
    expect(entry(diff, 'relics')?.to).toContain('rank 10');
    expect(entry(diff, 'cards')?.to).toContain('Tier 3');
    if (guildId) expect(entry(diff, 'guilds')?.to).toContain('rank 12');
    expect(entry(diff, 'perk-ranks')?.to).toContain('rank 3');
    expect(entry(diff, 'anointments')?.to).toContain(testIndex.perkById.get(anoint.id)?.name ?? anoint.id);
  });

  it('diffs slot notes, item notes, build notes and macros in Notes & macros', () => {
    const liveBuild = makeTestBuild({ id: 'build_notes', notes: 'Original notes.' });
    const proposedBuild = JSON.parse(JSON.stringify(liveBuild)) as Build;
    proposedBuild.party[0].notes = 'Slot one note changed.';
    proposedBuild.itemNotes = { 'artifact:1': 'Use a fire artifact here.' };
    proposedBuild.notes = 'Updated build notes.';
    const { build: withMacro } = addMacro(proposedBuild, { id: 'mac_1', name: 'Opening combo' });
    const diff = diffSubmissionRevision(
      { build: liveBuild },
      { build: withMacro },
      { index: testIndex, data: testData },
    );
    expect(labels(diff)).toEqual(expect.arrayContaining([
      'Slot 1 note', 'Slot 1 · Artifact note', 'Build notes', 'Macros',
    ]));
    expect(entry(diff, 'slot-1-note')).toMatchObject({ from: 'None', to: 'Slot one note changed.' });
    expect(entry(diff, 'item-note-artifact:1')).toMatchObject({ from: 'None', to: 'Use a fire artifact here.' });
    expect(entry(diff, 'build-notes')?.to).toBe('Updated build notes.');
    expect(entry(diff, 'macros')?.to).toContain('Opening combo');
    expect(diff.sections.find((section) => section.id === 'notes')?.entries.length).toBe(4);
  });

  it('treats missing/unknown builds defensively and keeps metadata diffs working', () => {
    const diff = diffSubmissionRevision(
      { title: 'Old', extras: { realmDepth: 30 }, meta: { credit: 'A' } } as DiffSourceInput,
      { title: 'New' },
      { index: testIndex },
    );
    expect(entry(diff, 'title')).toMatchObject({ from: 'Old', to: 'New' });
    expect(entry(diff, 'credit')).toMatchObject({ from: 'A', to: 'None' });
    expect(entry(diff, 'extras-realmDepth')).toMatchObject({ from: 'RD 30', to: 'None' });
  });
});
