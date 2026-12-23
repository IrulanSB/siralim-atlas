// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, PartySlot } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { createEmptyBuild, createEmptySlot, validateBuild } from '../../lib/build';
import { recordBuildEdit, redoBuildHistory, undoBuildHistory } from '../../lib/buildHistory';
import {
  applySetupDraft, applySignatureCreature, clearDraftPerks, createSetupDraft, draftPerkRank, fillDraftPerks,
  lowerDraftAnointmentsToCap, setDraftPerkRank, setupAnointmentCap, setupDraftChanged, setupPerkPoints,
  signatureCreatureForSpec, signatureCreatureNotice, switchDraftSpec, toggleDraftAnointment,
} from './setupHelpers';
import { specPerksFor } from './specChooserHelpers';

function readShard<T>(name: string): T {
  const url = new URL(`../../../public/data/${name}.json`, import.meta.url);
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
const index = buildIndexes(data);

const monk = data.specs.find((s) => s.name === 'Monk')!;
const royal = data.specs.find((s) => s.name === 'Royal')!;
const hellKnight = data.specs.find((s) => s.name === 'Hell Knight')!;
const monkPerks = specPerksFor(monk, data.perks);
const hkPerks = specPerksFor(hellKnight, data.perks);
const royalPerks = specPerksFor(royal, data.perks);
const hkAscension = hkPerks.find((p) => p.ascension);

describe('setupHelpers draft rules', () => {
  it('creates an unchanged draft from a saved build', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Setup');
    build.specializationId = monk.id;
    build.perkRanks = { [monkPerks[0].id]: 2 };
    build.anointments = [];
    const draft = createSetupDraft(build);
    expect(setupDraftChanged(build, draft)).toBe(false);
    expect(draft.specId).toBe(monk.id);
    const changed = setDraftPerkRank(draft, monkPerks[0], 3);
    expect(setupDraftChanged(build, changed)).toBe(true);
  });

  it('keeps existing saved ranks when switching specs and starts new specs at 0 ranks', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Switch');
    build.specializationId = royal.id;
    const royalFirst = royalPerks[0];
    build.perkRanks = { [royalFirst.id]: 2 };
    const draft = createSetupDraft(build);
    const switched = switchDraftSpec(draft, monk.id);
    expect(switched.specId).toBe(monk.id);
    for (const perk of monkPerks) expect(draftPerkRank(switched, perk)).toBe(0);
    // Saved Royal ranks remain in the draft and in the applied build.
    expect(switched.perkRanks[royalFirst.id]).toBe(2);
    const applied = applySetupDraft(build, switched, data, index);
    expect(applied.specializationId).toBe(monk.id);
    expect(applied.perkRanks[royalFirst.id]).toBe(2);
    expect(setupPerkPoints(build, switched, data)).toBe(0);
  });

  it('keeps the selected rank for a freshly chosen spec in applySetupDraft', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Fresh');
    let fresh = createSetupDraft(build);
    fresh = switchDraftSpec(fresh, hellKnight.id);
    const firstHk = hkPerks[0];
    fresh = setDraftPerkRank(fresh, firstHk, 1);
    const applied = applySetupDraft(build, fresh, data, index);
    expect(applied.specializationId).toBe(hellKnight.id);
    expect(applied.perkRanks[firstHk.id]).toBe(1);
  });

  it('clamps ranks and applies Max normal / Max all / Clear', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Perks');
    build.specializationId = hellKnight.id;
    let draft = createSetupDraft(build);
    const first = hkPerks[0];
    const over = setDraftPerkRank(draft, first, 999);
    expect(draftPerkRank(over, first)).toBe(first.ranks);

    draft = fillDraftPerks(draft, data, 'max-normal');
    for (const perk of hkPerks) {
      if (perk.ascension) expect(draftPerkRank(draft, perk)).toBe(0);
      else expect(draftPerkRank(draft, perk)).toBe(perk.ranks);
    }
    if (hkAscension) {
      draft = fillDraftPerks(draft, data, 'max-all');
      expect(draftPerkRank(draft, hkAscension)).toBe(hkAscension.ranks);
    }
    const asc = { ...draft, ascensionAllSpecs: true };
    const cleared = clearDraftPerks(asc, data);
    for (const perk of hkPerks) expect(draftPerkRank(cleared, perk)).toBe(0);

    const maxAll = fillDraftPerks(createSetupDraft(build), data, 'max-all');
    for (const perk of hkPerks) expect(draftPerkRank(maxAll, perk)).toBe(perk.ranks);
    // Points equal rank * cost for the selected spec.
    const pts = setupPerkPoints(build, maxAll, data);
    const expected = hkPerks.reduce((sum, p) => sum + p.ranks * p.costPerRank, 0);
    expect(pts).toBe(expected);
  });

  it('toggles anointments up to the cap and can lower them to a new cap', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Anoint');
    build.specializationId = monk.id;
    const draft = createSetupDraft(build);
    const cap = setupAnointmentCap(build, draft, data);
    expect(cap).toBeGreaterThan(0);
    const eligible = data.perks.filter((p) => p.anointmentEligible).slice(0, cap + 2);
    let next = draft;
    for (const perk of eligible) next = toggleDraftAnointment(next, perk.id, cap);
    expect(next.anointments.length).toBe(cap);
    // Removing works, then adding again swaps in the next pick.
    next = toggleDraftAnointment(next, eligible[0].id, cap);
    expect(next.anointments.length).toBe(cap - 1);
    next = toggleDraftAnointment(next, eligible[cap + 1].id, cap);
    expect(next.anointments.length).toBe(cap);
    const lowered = lowerDraftAnointmentsToCap(next, Math.max(0, cap - 1));
    expect(lowered.anointments.length).toBe(cap - 1);
  });

  it('Royal/over-cap anointing guard: switching lowers the cap and apply trims valid picks', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Royal');
    build.specializationId = royal.id;
    const highborn = royalPerks.find((p) => p.name === 'Highborn');
    const master = royalPerks.find((p) => p.name === 'Master of All');
    expect(highborn).toBeTruthy();
    expect(master).toBeTruthy();
    build.perkRanks = { [highborn!.id]: 1, [master!.id]: (master!.ranks >= 1 ? 1 : 0) };
    const draft = createSetupDraft(build);
    const royalCap = setupAnointmentCap(build, draft, data);
    expect(royalCap).toBeGreaterThan(data.rules.anointmentRules.baseCap);
    const eligible = data.perks.filter((p) => p.anointmentEligible).slice(0, royalCap);
    draft.anointments = eligible.map((p) => p.id);
    const switched = switchDraftSpec(draft, monk.id);
    const monkCap = setupAnointmentCap(build, switched, data);
    expect(monkCap).toBe(data.rules.anointmentRules.baseCap);
    expect(draft.anointments.length).toBeGreaterThan(monkCap);
    const applied = applySetupDraft(build, switched, data, index);
    expect(applied.anointments.length).toBe(monkCap);
    // Apply also drops ineligible / unknown anointments and clamps active-spec ranks.
    const dirty = {
      ...switched,
      perkRanks: { ...switched.perkRanks, [monkPerks[0].id]: 999 },
      anointments: [data.perks.find((p) => !p.anointmentEligible)!.id, 'perk:unknown:test', ...eligible.slice(0, 1).map((p) => p.id)],
    };
    const cleaned = applySetupDraft(build, dirty, data, index);
    expect(cleaned.perkRanks[monkPerks[0].id]).toBe(monkPerks[0].ranks);
    expect(cleaned.anointments).toEqual([eligible[0].id]);
  });

  it('anointment cap respects Include Ascension (ascensionAllSpecs) for Royal Highborn', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Asc');
    build.specializationId = royal.id;
    const highborn = royalPerks.find((p) => p.name === 'Highborn')!;
    build.perkRanks = { [highborn.id]: 1 };
    const base = createSetupDraft(build);
    const offCap = setupAnointmentCap(build, base, data);
    const onCap = setupAnointmentCap(build, { ...base, ascensionAllSpecs: true }, data);
    expect(onCap).toBeGreaterThanOrEqual(offCap);
    expect(onCap).toBe(data.rules.anointmentRules.baseCap + data.rules.anointmentRules.royal.highbornAscensionExtra);
  });
});

describe('signature (guaranteed) specialization creatures', () => {
  const animator = data.specs.find((s) => s.id === 'spec:animator')!;
  const grovetender = data.specs.find((s) => s.id === 'spec:grovetender')!;
  const mermaid = data.specs.find((s) => s.id === 'spec:mermaid')!;
  const engineer = data.specs.find((s) => s.id === 'spec:engineer')!;
  const animatus = data.creatures.find((c) => c.id === 'creature:animatus')!;
  const herbling = data.creatures.find((c) => c.id === 'creature:herbling')!;
  const benthic = data.creatures.find((c) => c.id === 'creature:benthic-guardian')!;
  const aegis = data.creatures.find((c) => c.name === 'Aegis Angel')!;
  const smoke = data.creatures.find((c) => c.name === 'Smoke Devil')!;
  const roster = data.creatures
    .filter((c) => ![animatus.id, herbling.id, benthic.id].includes(c.id))
    .slice(0, 6)
    .map((c) => c.id);

  function slotWith(creatureId: string | null, fusionId: string | null = null): PartySlot {
    return { ...createEmptySlot(3), creatureId, fusionId };
  }

  it('maps the three guaranteed party creatures and excludes Engineer', () => {
    expect(signatureCreatureForSpec(animator.id, data)).toEqual({
      specId: animator.id, specName: 'Animator', creatureId: animatus.id, creatureName: 'Animatus',
    });
    expect(signatureCreatureForSpec(grovetender.id, data)).toEqual({
      specId: grovetender.id, specName: 'Grovetender', creatureId: herbling.id, creatureName: 'Herbling',
    });
    expect(signatureCreatureForSpec(mermaid.id, data)).toEqual({
      specId: mermaid.id, specName: 'Mermaid', creatureId: benthic.id, creatureName: 'Benthic Guardian',
    });
    expect(signatureCreatureForSpec(engineer.id, data)).toBeNull();
    expect(signatureCreatureForSpec('spec:antiquarian', data)).toBeNull();
    expect(signatureCreatureForSpec(null, data)).toBeNull();
  });

  it('fresh build: switching to Animator inserts Animatus in Slot 01 and touches nothing else', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Fresh Signature');
    build.party[0].notes = 'keep these notes';
    build.party[0].gems[0].tier = 5;
    const before = build.party[0];
    const draft = switchDraftSpec(createSetupDraft(build), animator.id);
    const outcome = applySignatureCreature(build, draft, data);
    expect(outcome.status).toBe('inserted');
    expect(outcome.changed).toBe(true);
    expect(outcome.slotIndex).toBe(0);
    expect(outcome.party[0].creatureId).toBe(animatus.id);
    expect(outcome.party[0].fusionId).toBeNull();
    expect(outcome.party[0].artifact).toBe(before.artifact);
    expect(outcome.party[0].nether).toBe(before.nether);
    expect(outcome.party[0].gems).toBe(before.gems);
    expect(outcome.party[0].notes).toBe('keep these notes');
    expect(outcome.party.slice(1).every((s) => s.creatureId === null)).toBe(true);
    // Pure helper leaves the original build untouched.
    expect(build.party[0].creatureId).toBeNull();
    expect(signatureCreatureNotice(outcome)).toBe('Animator saved — Animatus added to Slot 01.');
  });

  it('existing build fills the first empty slot (Slot 03), preserving other slots', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Slot 3');
    build.specializationId = monk.id;
    build.party[0] = slotWith(aegis.id);
    build.party[1] = slotWith(smoke.id);
    build.party[3].notes = 'slot 4 notes';
    const outcome = applySignatureCreature(build, { specId: animator.id }, data);
    expect(outcome.status).toBe('inserted');
    expect(outcome.slotIndex).toBe(2);
    expect(outcome.party.map((s) => s.creatureId)).toEqual([aegis.id, smoke.id, animatus.id, null, null, null]);
    expect(outcome.party[2].fusionId).toBeNull();
    expect(outcome.party[0]).toBe(build.party[0]);
    expect(outcome.party[3].notes).toBe('slot 4 notes');
    expect(signatureCreatureNotice(outcome)).toBe('Animator saved — Animatus added to Slot 03.');
  });

  it('does not duplicate when Animatus is already in the party as primary or fusion partner', () => {
    const primary = createEmptyBuild(data.meta.snapshot, 'Primary Present');
    primary.specializationId = monk.id;
    primary.party[2] = slotWith(animatus.id);
    const primaryOutcome = applySignatureCreature(primary, { specId: animator.id }, data);
    expect(primaryOutcome.status).toBe('already-in-party');
    expect(primaryOutcome.changed).toBe(false);
    expect(primaryOutcome.party).toBe(primary.party);
    expect(primaryOutcome.party.filter((s) => s.creatureId === animatus.id || s.fusionId === animatus.id)).toHaveLength(1);
    expect(signatureCreatureNotice(primaryOutcome)).toBe('Animator saved — Animatus is already in the party.');

    const fused = createEmptyBuild(data.meta.snapshot, 'Fusion Present');
    fused.specializationId = monk.id;
    fused.party[0] = slotWith(aegis.id, animatus.id);
    const fusedOutcome = applySignatureCreature(fused, { specId: animator.id }, data);
    expect(fusedOutcome.status).toBe('already-in-party');
    expect(fusedOutcome.changed).toBe(false);
    expect(fusedOutcome.party).toBe(fused.party);
    expect(fusedOutcome.party.filter((s) => s.creatureId === animatus.id || s.fusionId === animatus.id)).toHaveLength(1);
    // Fusion partner counts as present for validation too.
    const saved: Build = { ...fused, specializationId: animator.id };
    expect(validateBuild(saved, data, index).some((i) => i.id === 'team-signature-missing')).toBe(false);
  });

  it('party full: no replacement and Checks warns about the missing signature creature', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Full Party');
    build.specializationId = monk.id;
    build.party = build.party.map((slot, i) => ({ ...slot, creatureId: roster[i] }));
    const outcome = applySignatureCreature(build, { specId: animator.id }, data);
    expect(outcome.status).toBe('party-full');
    expect(outcome.changed).toBe(false);
    expect(outcome.party).toBe(build.party);
    expect(outcome.party.map((s) => s.creatureId)).toEqual(roster);
    expect(outcome.party.some((s) => s.creatureId === animatus.id)).toBe(false);
    expect(signatureCreatureNotice(outcome)).toBe('Party full — Animatus belongs in an Animator party.');
    const saved: Build = { ...build, specializationId: animator.id };
    const issues = validateBuild(saved, data, index);
    const warning = issues.find((i) => i.id === 'team-signature-party-full');
    expect(warning).toMatchObject({
      severity: 'warning',
      scope: 'team',
      field: 'party',
      message: 'Animator runs with Animatus — party is full.',
    });
    expect(issues.filter((i) => i.id === 'team-signature-missing')).toHaveLength(0);
  });

  it('Checks warns (not errors) whenever a signature spec is missing its creature', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Missing Signature');
    build.specializationId = animator.id;
    build.party[0] = slotWith(aegis.id);
    const issues = validateBuild(build, data, index);
    const warning = issues.find((i) => i.id === 'team-signature-missing');
    expect(warning).toMatchObject({
      severity: 'warning',
      scope: 'team',
      field: 'party',
      message: 'Animator runs with Animatus — add Animatus to the party.',
    });
    expect(issues.some((i) => i.severity === 'error' && i.id.includes('signature'))).toBe(false);
    // No warning once Animatus is present.
    const present: Build = { ...build, party: build.party.map((s, i) => (i === 0 ? slotWith(animatus.id) : s)) };
    expect(validateBuild(present, data, index).some((i) => i.id === 'team-signature-missing')).toBe(false);
  });

  it('switching away leaves the creature; switching to another signature spec adds only the new one', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Switch Away');
    build.specializationId = animator.id;
    build.party[0] = slotWith(animatus.id);
    const away = applySignatureCreature(build, { specId: monk.id }, data);
    expect(away.status).toBe('not-applicable');
    expect(away.changed).toBe(false);
    expect(away.party).toBe(build.party);
    expect(away.party[0].creatureId).toBe(animatus.id);
    expect(signatureCreatureNotice(away)).toBeNull();

    const swapped = applySignatureCreature(build, { specId: grovetender.id }, data);
    expect(swapped.status).toBe('inserted');
    expect(swapped.slotIndex).toBe(1);
    expect(swapped.party[0].creatureId).toBe(animatus.id);
    expect(swapped.party[1].creatureId).toBe(herbling.id);
  });

  it('saving the same spec again never re-adds a removed signature creature', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Same Spec');
    build.specializationId = animator.id; // player removed Animatus in the meantime
    const draft = switchDraftSpec(createSetupDraft(build), animator.id);
    const outcome = applySignatureCreature(build, draft, data);
    expect(outcome.status).toBe('unchanged-spec');
    expect(outcome.changed).toBe(false);
    expect(outcome.party).toBe(build.party);
    expect(outcome.party[0].creatureId).toBeNull();
    expect(signatureCreatureNotice(outcome)).toBeNull();
  });

  it('all three signature specs insert their creature on a fresh build', () => {
    for (const [spec, creature] of [[animator, animatus], [grovetender, herbling], [mermaid, benthic]] as const) {
      const build = createEmptyBuild(data.meta.snapshot, `Fresh ${spec.name}`);
      const outcome = applySignatureCreature(build, { specId: spec.id }, data);
      expect(outcome.status).toBe('inserted');
      expect(outcome.party[0].creatureId).toBe(creature.id);
      expect(signatureCreatureNotice(outcome)).toBe(`${spec.name} saved — ${creature.name} added to Slot 01.`);
    }
  });

  it('spec save + auto-insert undo and redo together as one history step', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Undo Together');
    const draft = switchDraftSpec(createSetupDraft(build), animator.id);
    const signature = applySignatureCreature(build, draft, data);
    expect(signature.changed).toBe(true);
    const base = applySetupDraft(build, draft, data, index);
    const next: Build = { ...base, party: signature.party };
    expect(next.specializationId).toBe(animator.id);
    expect(next.party[0].creatureId).toBe(animatus.id);

    const history = recordBuildEdit(undefined, build, next, { now: 1000, coalesceKey: 'wb-setup-1' });
    expect(history.past).toHaveLength(1);
    const undone = undoBuildHistory(history, next);
    expect(undone.build?.specializationId).toBeNull();
    expect(undone.build?.party[0].creatureId).toBeNull();
    const redone = redoBuildHistory(undone.history, undone.build!);
    expect(redone.build?.specializationId).toBe(animator.id);
    expect(redone.build?.party[0].creatureId).toBe(animatus.id);
  });
});
