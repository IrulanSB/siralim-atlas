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
import { FusionBoard } from './FusionBoard';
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
  const b = createEmptyBuild(data.meta.snapshot, 'Fusion Board Test');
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
    // Trait block with doesNotStack badge; text is shown in full (no <details> hiding/clamp).
    expect(html).toContain('Does not stack');
    expect(html).toContain('Fused trait');
    expect(html).not.toContain('<details');
    expect(html).not.toContain('Full trait text');
    const smokeTrait = index.traitById.get(SMOKE.traitId)!;
    expect(html).toContain(smokeTrait.name);
    expect(html).toContain(smokeTrait.text.split(' ').slice(0, 4).join(' '));
    expect(html).toContain('Averaged base stats');
    expect(html).toContain('Averaged with the fusion partner, rounded down (floor).');
    expect(html).toContain('Total');
    // Gem off-class warning + no-stack trait conflict.
    expect(html).toContain(`Spell Gem off-class: ${HEALING.name}`);
    expect(html).toContain(`No-stack conflict: ${DIAMOND_TRAIT_NAME}`);
    // Usage chips.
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

describe('FusionBoard (SSR markup)', () => {
  const boardProps = (build: Build, extra: Record<string, unknown> = {}) => ({
    build,
    data,
    index,
    focusedSlot: 0,
    onFocusSlot: () => {},
    onAssignPartner: () => {},
    onClearPartner: () => {},
    onSwapPartners: () => {},
    onUndo: () => {},
    ...extra,
  });

  it('renders the three zones, six slot cards, search/filters, shelf and preview', () => {
    const build = richBuild();
    const html = renderToStaticMarkup(createElement(FusionBoard, boardProps(build, {
      undoAvailable: true,
      onToast: () => {},
    })));

    // Three zones.
    expect(html).toContain('class="fz-board"');
    expect(html).toContain('class="fz-rail"');
    expect(html).toContain('class="fz-browser"');
    expect(html).toContain('class="fz-preview"');

    // Six slot cards with runes and full names.
    expect((html.match(/class="fz-slot[ "]/g) ?? []).length).toBe(6);
    for (let i = 1; i <= 6; i += 1) expect(html).toContain(`>0${i}<`);
    expect(html).toContain(AEGIS.name);
    expect(html).toContain(SMOKE.name);
    expect(html).toContain('Smoking Kills');
    expect(html).toContain('Empty slot');
    expect(html).toContain('is-active');

    // Browser: search, filters, sort, result count, shelf and candidate rows.
    expect(html).toContain('Search traits, creatures, classes…');
    expect(html).toContain('Filter by class');
    expect(html).toContain('Filter by family');
    expect(html).toContain('Filter by theme');
    expect(html).toContain('Sort creatures');
    expect(html).toContain('Relevance');
    expect(html).toContain('Name A–Z');
    expect(html).toContain('Total stats');
    expect(html).toContain('Realm depth');
    expect(html).toContain('1,362');
    expect(html).toContain('Recommended for Slot 01');
    expect(html).toContain('Innate');
    expect(html).toContain('Same as primary');
    expect(html).toContain('Fuse');
    expect(html).toContain('fz-cand-list');

    // Preview: header, fused trait gold card, source label, stats, shift warning, footer.
    expect(html).toContain('Fusion Preview');
    expect(html).toContain('Slot 01');
    expect(html).toContain('Effective class');
    expect(html).toContain('Fused Trait');
    expect(html).toContain('Smoking Kills');
    expect(html).toContain('Game + Wiki');
    expect(html).toContain('Material');
    expect(html).toContain('Does not stack');
    expect(html).toContain('Effective class shifts from Life to Chaos');
    expect(html).toContain('Fused base stats');
    expect(html).toContain('Health');
    expect(html).toContain('Total');
    expect(html).toContain('Saved automatically');
    expect(html).toContain('Undo available');
    expect(html).toContain('Clear fusion');
    expect(html).toContain('Replay merge animation');
  });

  it('surfaces an orphan partner on the focused slot without crashing', () => {
    const raw = richBuild();
    raw.party[1].fusionId = SMOKE.id; // raw orphan partner, no primary
    const html = renderToStaticMarkup(createElement(FusionBoard, boardProps(raw, { focusedSlot: 1 })));
    expect(html).toContain('Slot 02 is empty.');
    expect(html).toContain('Missing primary creature');
    expect(html).toContain('fz-slot-conflict');
    expect(html).toContain('Clear fusion');
  });
});

describe('SpecChooser (SSR markup)', () => {
  it('renders nothing while closed', () => {
    const html = renderToStaticMarkup(createElement(SpecChooser, {
      open: false, build: richBuild(), data, onChoose: () => {}, onSkip: () => {},
    }));
    expect(html).toBe('');
  });

  it('renders all 43 specs, filters with live counts, current selection and detail preview', () => {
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
    expect((html.match(/<li class="fsc-card/g) ?? []).length).toBe(data.specs.length);
    expect(html).toContain('data-icon-kind="spec"');
    // Current spec (Cleric) is pre-selected and offered as the primary Choose action.
    expect(html).toContain('Choose Cleric');
    expect(html).toContain('Cleric selected · current');
    expect(html).toContain('Current');
    expect(html).toContain('Key mechanics');
    expect(html).toContain('View all 16 perks');
    expect(html).toContain('aria-expanded="false"');
    // First rendered card is starter-eligible and alphabetically first.
    const expectedFirst = filterSpecs(data.specs, '', 'all')[0];
    const firstCardIdx = html.indexOf('<li class="fsc-card');
    const firstNameIdx = html.indexOf(expectedFirst.name, firstCardIdx);
    expect(firstNameIdx).toBeGreaterThan(firstCardIdx);
  });

  it('starts with no selection and a disabled Choose button when the build has no spec', () => {
    const build = richBuild();
    build.specializationId = null;
    const html = renderToStaticMarkup(createElement(SpecChooser, {
      open: true, build, data, onChoose: () => {}, onSkip: () => {},
    }));
    expect(html).toContain('Choose specialization');
    expect(html).toContain('Select a specialization to continue.');
    expect(html).toContain('Select a specialization');
    expect(html).toMatch(/class="fsc-btn fsc-btn-gold fsc-choose-btn"[^>]*disabled/);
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
