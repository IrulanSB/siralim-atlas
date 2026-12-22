// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, PartySlot } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { createEmptyBuild, createEmptySlot } from '../../lib/build';
import { createFusionDraft, fusionPreview } from '../../lib/fusionPlan';
import { FusionCandidatePreview } from './FusionCandidatePreview';
import { SpecChooser } from './SpecChooser';
import { MaximizeMenu } from './MaximizeMenu';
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

describe('SpecChooser (SSR markup)', () => {
  it('renders nothing while closed', () => {
    const html = renderToStaticMarkup(createElement(SpecChooser, {
      open: false, build: richBuild(), data, onChoose: () => {}, onSkip: () => {},
    }));
    expect(html).toBe('');
  });

  it('renders a compact list + detail two-pane chooser with all 43 specs, filters, counts and preview', () => {
    const build = richBuild();
    const html = renderToStaticMarkup(createElement(SpecChooser, {
      open: true, build, data, onChoose: () => {}, onSkip: () => {},
    }));
    expect(html).toContain('role="dialog"');
    expect(html).toContain('Choose specialization');
    expect(html).toContain('Sets your team rules, perks and advisor.');
    expect(html).toContain('Skip for now');
    expect(html).toContain('All');
    expect(html).toContain('Starter');
    expect(html).toContain('Advanced');
    expect(html).toContain('Challenge');
    expect(html).toContain('43 specializations');
    expect(html).toContain('fsc-body');
    expect(html).toContain('fsc-main');
    expect(html).toContain('fsc-detail');
    expect((html.match(/<li class="fsc-row-item">/g) ?? []).length).toBe(data.specs.length);
    expect(html).toContain('data-icon-kind="spec"');
    expect(html).not.toContain('fsc-grid');
    // Current spec (Cleric) is pre-selected and offered as the primary Choose action.
    expect(html).toContain('Choose Cleric');
    expect(html).toContain('Current');
    expect(html).toContain('Key mechanics');
    expect(html).toContain('View all 16 perks');
    expect(html).toContain('aria-expanded="false"');
    // First rendered row is starter-eligible and alphabetically first.
    const expectedFirst = filterSpecs(data.specs, '', 'all')[0];
    const firstRowIdx = html.indexOf('<li class="fsc-row-item">');
    const firstNameIdx = html.indexOf(expectedFirst.name, firstRowIdx);
    expect(firstNameIdx).toBeGreaterThan(firstRowIdx);
  });

  it('starts with no selection and a select prompt when the build has no spec', () => {
    const build = richBuild();
    build.specializationId = null;
    const html = renderToStaticMarkup(createElement(SpecChooser, {
      open: true, build, data, onChoose: () => {}, onSkip: () => {},
    }));
    expect(html).toContain('Choose specialization');
    expect(html).toContain('Select a specialization');
    expect(html).toContain('Skip for now');
    expect(html).not.toContain('fsc-choose-inline');
    expect(html).not.toContain('Current</span>');
  });
});

describe('MaximizeMenu (SSR markup)', () => {
  it('renders a closed trigger with menu semantics and an available count', () => {
    const html = renderToStaticMarkup(createElement(MaximizeMenu, {
      build: richBuild(), data, onRun: () => {},
    }));
    expect(html).toContain('class="mxm"');
    expect(html).toContain('mxm-trigger');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('role="menu"');
    expect(html).toContain('>Maximize<');
    expect(html).toContain('mxm-trigger-count');
    expect(html).not.toContain('mxm-trigger is-empty');
  });

  it('supports the disabled prop', () => {
    const html = renderToStaticMarkup(createElement(MaximizeMenu, {
      build: richBuild(), data, onRun: () => {}, disabled: true,
    }));
    expect(html).toMatch(/class="btn btn-sm mxm-trigger[^"]*"[^>]*disabled/);
    expect(html).toContain('Maximize is unavailable right now');
  });
});
