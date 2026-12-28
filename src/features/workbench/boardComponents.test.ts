// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, PartySlot } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { createEmptyBuild, createEmptySlot } from '../../lib/build';
import { createFusionDraft, fusionPreview } from '../../lib/fusionPlan';
import { FusionCandidatePreview } from './FusionCandidatePreview';
import { SetupWorkspace } from './SetupWorkspace';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { filterSpecs } from './specChooserHelpers';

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

const AEGIS = data.creatures.find((c) => c.name === 'Aegis Angel')!;
const SMOKE = data.creatures.find((c) => c.name === 'Smoke Devil')!;
const DIAMOND = data.creatures.find((c) => c.name === 'Diamond Paragon')!;
const HEALING = data.spells.find((s) => s.name === 'Healing')!;
const CHAOS_SPELL = data.spells.find((s) => s.name === 'Chaos Bolt') ?? data.spells.find((s) => s.klass === 'Chaos')!;
const ARBITER = data.relics.find((r) => r.name === 'Arbiter')!;
const DIAMOND_TRAIT = DIAMOND.traitId;
const DIAMOND_TRAIT_NAME = index.traitById.get(DIAMOND_TRAIT)!.name;

function richBuild(): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Board Test');
  b.specializationId = 'spec:cleric';
  const slot = b.party[0];
  slot.creatureId = AEGIS.id;
  slot.fusionId = SMOKE.id;
  slot.gems[0] = { spellId: CHAOS_SPELL.id, tier: 5, propertyIds: [null, null, null] };
  slot.artifact = { ...slot.artifact, typeId: data.rules.artifactTypes[0]?.id ?? null, tier: 10 };
  slot.notes = 'keep these notes';
  b.relics = [{ id: 'relic_plan_0', relicId: ARBITER.id, bearer: 0, rank: 10 }];
  return b;
}

describe('FusionCandidatePreview (SSR)', () => {
  function previewFor(primaryId: string, partnerId: string | null) {
    const slot: PartySlot = { ...createEmptySlot(3), creatureId: primaryId, fusionId: partnerId };
    slot.gems[0] = { spellId: HEALING.id, tier: 5, propertyIds: [null, null, null] };
    slot.artifactTraitId = DIAMOND_TRAIT;
    const build = richBuild();
    build.party[0] = { ...slot };
    return fusionPreview(primaryId, partnerId, slot, index, data, {
      draft: createFusionDraft(build, data),
      build,
      slotIndex: 0,
    });
  }

  it('renders names, class delta, full trait text, stats, warnings and usage', () => {
    const preview = previewFor(DIAMOND.id, SMOKE.id);
    expect(preview.classChanged).toBe(true);
    const html = renderToStaticMarkup(createElement(FusionCandidatePreview, { preview, index, compact: true }));
    expect(html).toContain('aria-label="Fusion candidate preview"');
    expect(html).toContain('is-compact');
    expect(html).toContain(DIAMOND.name);
    expect(html).toContain(SMOKE.name);
    expect(html).toContain('Effective class');
    expect(html).toContain('Chaos');
    expect(html).toContain('Does not stack');
    expect(html).toContain('Fused trait');
    expect(html).not.toContain('<details');
    const smokeTrait = index.traitById.get(SMOKE.traitId)!;
    expect(html).toContain(smokeTrait.name);
    expect(html).toContain(smokeTrait.text.split(' ').slice(0, 4).join(' '));
    expect(html).toContain('Averaged base stats');
    expect(html).toContain('Averaged with the fusion partner, rounded down (floor).');
    expect(html).toContain('Total');
    expect(html).toContain(`Spell Gem off-class: ${HEALING.name}`);
    expect(html).toContain(`No-stack conflict: ${DIAMOND_TRAIT_NAME}`);
    expect(html).toContain('Copy usage');
    expect(html).toContain('in current build');
    expect(html).toContain('in roster');
  });

  it('honors primaryName/partnerName overrides and renders without optional indexes', () => {
    const preview = previewFor(DIAMOND.id, SMOKE.id);
    const html = renderToStaticMarkup(createElement(FusionCandidatePreview, {
      preview,
      primaryName: 'Custom Primary',
      partnerName: 'Custom Partner',
    }));
    expect(html).toContain('Custom Primary');
    expect(html).toContain('Custom Partner');
    expect(html).not.toContain('is-compact');
  });

  it('handles empty primary and partner-without-primary previews', () => {
    const empty = renderToStaticMarkup(createElement(FusionCandidatePreview, {
      preview: fusionPreview(null, null, createEmptySlot(3), index, data),
    }));
    expect(empty).toContain('Choose a primary creature');
    expect(empty).toContain('No primary');
    const orphanPreview = fusionPreview(null, SMOKE.id, createEmptySlot(3), index, data);
    const orphan = renderToStaticMarkup(createElement(FusionCandidatePreview, { preview: orphanPreview, index }));
    expect(orphan).toContain('Missing primary creature');
  });
});

describe('SetupWorkspace (SSR markup)', () => {
  it('renders the in-page 3-column workspace: 43-spec list, detail and inline perk editor', () => {
    const build = richBuild();
    const html = renderToStaticMarkup(createElement(SetupWorkspace, {
      build, data, index, onConfirm: () => {}, onSaveExit: () => {}, onSkip: () => {},
    }));
    expect(html).toContain('class="setup"');
    expect(html).not.toContain('role="dialog"');
    expect(html).toContain('setup-body');
    expect(html).toContain('setup-left');
    expect(html).toContain('setup-detail');
    expect(html).toContain('setup-perks');
    expect(html).toContain('Save &amp; add creatures');
    expect(html).toContain('Discard changes');
    expect(html).not.toContain('Skip for now');
    expect(html).not.toContain('setup-back');
    expect(html).not.toContain('setup-close');
    expect(html).toContain('All');
    expect(html).toContain('Starter');
    expect(html).toContain('Advanced');
    expect(html).toContain('Challenge');
    expect(html).toContain('43 of 43 specializations');
    expect((html.match(/data-spec-id="/g) ?? []).length).toBe(data.specs.length);
    expect(html).toContain('data-icon-kind="spec"');
    expect(data.specs.length).toBe(43);
    // Current spec is pre-selected, detail shows real tags/description, and CTA is disabled while unchanged.
    expect(html).toContain('Cleric');
    expect(html).toContain('Current');
    expect(html).toContain('Healing');
    expect(html).toContain('Support');
    expect(html).toContain('Key mechanics');
    expect(html).toContain('Spec &amp; Perks');
    expect(html).toMatch(/class="btn btn-primary btn-sm setup-cta"[^>]*disabled/);
    // Inline perk editor controls (Recommended picks removed).
    expect(html).not.toContain('Recommended picks');
    expect(html).toContain('Max normal');
    expect(html).toContain('Clear');
    expect(html).toContain('Include Ascension');
    expect(html).toContain('+ Anoint');
    expect(html).toContain('setup-rank-input');
    expect((html.match(/data-perk-id="/g) ?? []).length).toBeGreaterThan(5);
    expect(html).toContain('setup-pips');
  });

  it('starts with no selected spec and a select prompt when the build has no spec', () => {
    const build = richBuild();
    build.specializationId = null;
    const html = renderToStaticMarkup(createElement(SetupWorkspace, {
      build, data, index, firstRun: true, onConfirm: () => {}, onSaveExit: () => {}, onSkip: () => {},
    }));
    expect(html).toContain('Select a specialization');
    expect(html).toContain('Skip for now');
    expect(html).not.toContain('Discard changes');
    expect(html).toContain('Save &amp; add creatures');
    expect(html).not.toContain('Choose &amp; add creatures');
    expect(html).not.toContain('data-perk-id=');
    expect(html).toMatch(/class="btn btn-primary btn-sm setup-cta"[^>]*disabled/);
    expect(html).not.toContain('Current</span>');
    // First rendered row is starter-eligible and alphabetically first.
    const expectedFirst = filterSpecs(data.specs, '', 'all')[0];
    const firstRowIdx = html.indexOf('data-spec-id="');
    const firstNameIdx = html.indexOf(expectedFirst.name, firstRowIdx);
    expect(firstNameIdx).toBeGreaterThan(firstRowIdx);
  });

  it('keeps existing saved ranks and starts new specs at 0 ranks in the draft helpers', async () => {
    const { createSetupDraft, switchDraftSpec, draftPerkRank, applySetupDraft } = await import('./setupHelpers');
    const build = richBuild();
    const royal = data.specs.find((sp) => sp.name === 'Royal')!;
    build.specializationId = royal.id;
    build.perkRanks = { [data.perks.find((p) => p.specName === 'Royal')!.id]: 3 };
    const draft = createSetupDraft(build);
    const next = switchDraftSpec(draft, 'spec:monk');
    const monkPerks = data.perks.filter((p) => p.specId === 'spec:monk');
    expect(monkPerks.length).toBeGreaterThan(0);
    for (const perk of monkPerks) expect(draftPerkRank(next, perk)).toBe(0);
    const applied = applySetupDraft(build, next, data, index);
    expect(applied.specializationId).toBe('spec:monk');
    // Prior spec ranks are retained untouched.
    expect(applied.perkRanks[Object.keys(build.perkRanks)[0]]).toBe(3);
  });
});

describe('BuildWorkspaceNav (SSR markup)', () => {
  const activeTabLabels = (html: string) => [...html.matchAll(
    /<a[^>]*class="build-nav-tab is-active"[^>]*>[\s\S]*?<span>([^<]+)<\/span><\/a>/g,
  )].map((match) => match[1]);
  const activeMobileLabels = (html: string) => [...html.matchAll(
    /<a[^>]*class="build-nav-mobile-item is-active"[^>]*>[\s\S]*?<span>([^<]+)<\/span><\/a>/g,
  )].map((match) => match[1]);
  const renderNav = (build: ReturnType<typeof richBuild>, entry?: string) => renderToStaticMarkup(createElement(
    MemoryRouter,
    entry ? { initialEntries: [entry] } : null,
    createElement(BuildWorkspaceNav, { build }),
  ));

  it('renders 6 tabs (Sheet, Numbers, Optimize, Upgrade, Playbook and Acquisition; no Team tab; Submit lives in the workbench menu) with a mobile dropdown', () => {
    const build = richBuild();
    const html = renderNav(build, `/build/${build.id}`);
    expect((html.match(/class="build-nav-tab(?: is-active)?"/g) ?? []).length).toBe(6);
    expect((html.match(/class="build-nav-mobile-item(?: is-active)?"/g) ?? []).length).toBe(6);
    expect(html).toContain('Sheet');
    expect(html).not.toContain('>Team<');
    expect(html).not.toContain('mode=team');
    expect(html).toContain('Numbers');
    expect(html).toContain('Optimize');
    expect(html).toContain('Upgrade');
    expect(html).toContain('Playbook');
    expect(html).toContain('Acquisition');
    expect(html).not.toContain('>Edit<');
    expect(html).not.toContain('Submit');
    expect(html).not.toContain(`/build/${build.id}/submit`);
    expect(html).not.toContain('Compare');
    expect(html).not.toContain(`/build/${build.id}/compare`);
    expect(html).toContain(`href="/build/${build.id}"`);
    expect(html).not.toContain('mode=team');
    expect(html).toContain(`href="/build/${build.id}/numbers"`);
    expect(html).toContain(`href="/build/${build.id}/optimize"`);
    expect(html).toContain(`href="/build/${build.id}/upgrade"`);
    expect(html).toContain(`href="/build/${build.id}/playbook"`);
    expect(html).toContain(`href="/build/${build.id}/acquisition"`);
    expect(html).toContain('build-nav-mobile');
    expect(html).toContain('build-nav-mobile-menu');
    expect(html).not.toContain('Integrated picker');
  });

  it('activates Sheet on /build/:id (including query params and legacy mode=team)', () => {
    const build = richBuild();
    const sheetHtml = renderNav(build, `/build/${build.id}`);
    expect(activeTabLabels(sheetHtml)).toEqual(['Sheet']);
    expect(activeMobileLabels(sheetHtml)).toEqual(['Sheet']);
    expect(sheetHtml).toContain('aria-current="page"');
    expect(sheetHtml).toContain('Workspace tabs — Sheet');

    const slotHtml = renderNav(build, `/build/${build.id}?slot=3`);
    expect(activeTabLabels(slotHtml)).toEqual(['Sheet']);

    const teamHtml = renderNav(build, `/build/${build.id}?mode=team`);
    expect(activeTabLabels(teamHtml)).toEqual(['Sheet']);
    expect(activeMobileLabels(teamHtml)).toEqual(['Sheet']);
    expect(teamHtml).toContain('aria-current="page"');
    expect(teamHtml).toContain('Workspace tabs — Sheet');
    expect((teamHtml.match(/aria-current="page"/g) ?? []).length).toBe(2); // desktop rail + mobile menu row
  });

  it('highlights subroute tabs (including Acquisition), leaves no workspace tab active on Compare/Submit, and keeps 6 tabs on every route', () => {
    const build = richBuild();
    const numbersHtml = renderNav(build, `/build/${build.id}/numbers`);
    expect((numbersHtml.match(/class="build-nav-tab(?: is-active)?"/g) ?? []).length).toBe(6);
    expect(activeTabLabels(numbersHtml)).toEqual(['Numbers']);
    expect(activeMobileLabels(numbersHtml)).toEqual(['Numbers']);
    expect(numbersHtml).toContain('Workspace tabs — Numbers');

    const acqHtml = renderNav(build, `/build/${build.id}/acquisition`);
    expect((acqHtml.match(/class="build-nav-tab(?: is-active)?"/g) ?? []).length).toBe(6);
    expect((acqHtml.match(/class="build-nav-mobile-item(?: is-active)?"/g) ?? []).length).toBe(6);
    expect(activeTabLabels(acqHtml)).toEqual(['Acquisition']);
    expect(activeMobileLabels(acqHtml)).toEqual(['Acquisition']);
    expect(acqHtml).toContain('Workspace tabs — Acquisition');
    expect(acqHtml).toContain('aria-current="page"');

    const compareHtml = renderNav(build, `/build/${build.id}/compare`);
    expect((compareHtml.match(/class="build-nav-tab(?: is-active)?"/g) ?? []).length).toBe(6);
    expect((compareHtml.match(/class="build-nav-tab is-active"/g) ?? []).length).toBe(0);
    expect((compareHtml.match(/class="build-nav-mobile-item(?: is-active)?"/g) ?? []).length).toBe(6);
    expect((compareHtml.match(/class="build-nav-mobile-item is-active"/g) ?? []).length).toBe(0);
    expect(compareHtml).toContain('Workspace tabs — Tabs');

    const submitHtml = renderNav(build, `/build/${build.id}/submit`);
    expect(activeTabLabels(submitHtml)).toEqual([]);
    expect(activeMobileLabels(submitHtml)).toEqual([]);
    expect(submitHtml).toContain('Workspace tabs — Tabs');
  });
});



