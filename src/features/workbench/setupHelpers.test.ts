// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { createEmptyBuild } from '../../lib/build';
import {
  applySetupDraft, clearDraftPerks, createSetupDraft, draftPerkRank, fillDraftPerks, lowerDraftAnointmentsToCap,
  setDraftPerkRank, setupAnointmentCap, setupDraftChanged, setupPerkPoints, switchDraftSpec,
  toggleDraftAnointment,
} from './setupHelpers';
import { specPerksFor, specPreviewPerks } from './specChooserHelpers';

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

  it('clamps ranks, applies Max normal / Include Ascension / Recommended picks / Clear', () => {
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

    const picks = specPreviewPerks(hellKnight, data.perks, index.perkById);
    const filledPicks = fillDraftPerks(cleared, data, 'recommended', picks);
    for (const perk of picks) expect(draftPerkRank(filledPicks, perk)).toBe(perk.ranks);
    // Points equal rank * cost for the selected spec.
    const pts = setupPerkPoints(build, filledPicks, data);
    const expected = picks.reduce((sum, p) => sum + p.ranks * p.costPerRank, 0);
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
