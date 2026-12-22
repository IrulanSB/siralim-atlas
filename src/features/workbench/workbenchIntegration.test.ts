// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, PartySlot } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { createEmptyBuild, createEmptySlot } from '../../lib/build';
import { PartyNav } from './PartyNav';
import { SlotEditor } from './SlotEditor';
import type { SlotTools } from './SlotEditor';
import { ArtifactEditor } from './ArtifactEditor';
import { GemEditor } from './GemEditor';
import { SourcesAside } from './SourcesAside';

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
const FIREBALL = data.spells.find((s) => s.name === 'Fireball')!;
const SPEC = data.specs.find((s) => s.name === 'Royal') ?? data.specs[0];
const ART_TYPE = data.rules.artifactTypes[0]!.id;
const SMOKE_TRAIT = index.traitById.get(SMOKE.traitId)!;
const AEGIS_TRAIT = index.traitById.get(AEGIS.traitId)!;

function emptyTools(): SlotTools {
  const noop = () => {};
  return {
    clipboard: { slot: false, gear: false },
    clipboardLabel: null,
    prevSlot: noop,
    nextSlot: noop,
    copySlot: noop,
    pasteSlot: noop,
    duplicateSlot: noop,
    moveSlot: noop,
    swapSlots: noop,
    clearSlot: noop,
    copyGear: noop,
    pasteGear: noop,
    copyGearToSlot: noop,
    swapGear: noop,
    clearGear: noop,
    applyArtifactToEmpty: noop,
    resetGems: noop,
    duplicateGem: noop,
    resetGem: noop,
    jumpField: noop,
  };
}

function slotWith(creatureId: string | null, fusionId: string | null = null, patch: Partial<PartySlot> = {}): PartySlot {
  return { ...createEmptySlot(3), creatureId, fusionId, ...patch };
}

function inRouter(node: ReturnType<typeof createElement>) {
  return createElement(MemoryRouter, null, node);
}

describe('PartyNav integration', () => {
  it('renders party header, plan-fusions link, fused/unfused cards, trait chips and legality dots', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Nav Test');
    build.party[0] = slotWith(AEGIS.id, SMOKE.id);
    build.party[1] = slotWith(AEGIS.id, null);
    const html = renderToStaticMarkup(inRouter(createElement(PartyNav, {
      variant: 'rail',
      build,
      activeSlot: 0,
      issues: [],
      data,
      index,
      onSelectSlot: () => {},
      onSelectTeam: () => {},
      onOpenFusionBoard: () => {},
      onReorderSlot: () => {},
    })));
    expect(html).toContain('Party');
    expect(html).toContain('2/6');
    expect(html).toContain('Plan fusions');
    expect(html).toContain(`/build/${build.id}/fusion`);
    expect(html).toContain('+ Smoke Devil');
    expect(html).toContain('＋ partner');
    expect(html).toContain(SMOKE_TRAIT.name);
    expect(html).toContain('No partner');
    expect(html).toContain('wb-legaldot');
    expect(html).toContain('draggable="true"');
    expect(html).toContain('wb-rail-grip');
    expect(html).toContain('wb-rail-team');
    expect(html).toContain('Choose specialization');
    expect(html).toContain('wb-trait-chip');
  });

  it('shows the selected specialization name on the team button and renders the horizontal strip variant', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Nav Spec');
    build.specializationId = SPEC.id;
    const html = renderToStaticMarkup(inRouter(createElement(PartyNav, {
      variant: 'strip',
      build,
      activeSlot: 'team',
      issues: [],
      data,
      index,
      onSelectSlot: () => {},
      onSelectTeam: () => {},
      onOpenFusionBoard: () => {},
    })));
    expect(html).toContain(SPEC.name);
    expect(html).toContain('wb-partynav-strip');
    expect(html).toContain('wb-rail-team');
    expect(html).not.toContain('wb-rail-grip');
  });
});

describe('SlotEditor integration', () => {
  it('renders the Obsidian empty-slot diorama with the Step 1 specialization CTA', () => {
    const slot = slotWith(null);
    const html = renderToStaticMarkup(inRouter(createElement(SlotEditor, {
      slot,
      slotIndex: 0,
      slotCount: 6,
      data,
      index,
      issues: [],
      patchSlot: () => {},
      openPicker: () => {},
      openSources: () => {},
      onOpenChecks: () => {},
      onClearFocus: () => {},
      tools: emptyTools(),
      hasSpec: false,
      onChooseSpec: () => {},
      buildId: 'build_test',
    })));
    expect(html).toContain('Step 1 · Choose a specialization');
    expect(html).toContain('wb-empty-step0');
    expect(html).toContain('Choose a creature');
    expect(html).toContain('obs-diorama');
    expect(html).toContain('wb-empty-bignum');
  });

  it('renders the fused slot result with FusionSigil, full trait text, Fusion Board link and no inline fusion picker', () => {
    const slot = slotWith(AEGIS.id, SMOKE.id);
    const html = renderToStaticMarkup(inRouter(createElement(SlotEditor, {
      slot,
      slotIndex: 0,
      slotCount: 6,
      data,
      index,
      issues: [],
      patchSlot: () => {},
      openPicker: () => {},
      openSources: () => {},
      onOpenChecks: () => {},
      onClearFocus: () => {},
      tools: emptyTools(),
      buildId: 'build_test',
    })));
    expect(html).toContain('motion-summon');
    expect(html).toContain('motion-fusion-sigil');
    expect(html).toContain('Edit in Fusion Board');
    expect(html).toContain('Clear fusion');
    expect(html).toContain('/build/build_test/fusion?slot=1');
    expect(html).toContain(SMOKE_TRAIT.text);
    // Status names are split by inline status icons; the surrounding trait text stays complete and unclamped.
    expect(html).toContain('75% more damage and grant this creature');
    expect(html).toContain('status-term');
    expect(html).toContain(AEGIS_TRAIT.name);
    expect(html).toContain('data-wb-anchor="traits"');
    expect(html).toContain('data-wb-anchor="notes"');
    expect(html).not.toContain('Swap roles');
    expect(html).not.toContain('Change fusion');
    expect(html).not.toContain('Choose fusion partner');
    expect(html).not.toContain('wb-nudge');
    expect(html).not.toContain('clamp-2');
  });

  it('shows the next-step fusion nudge with a slot route when no partner is set and keeps Extra traits/Notes open', () => {
    const slot = slotWith(AEGIS.id, null);
    const html = renderToStaticMarkup(inRouter(createElement(SlotEditor, {
      slot,
      slotIndex: 1,
      slotCount: 6,
      data,
      index,
      issues: [],
      patchSlot: () => {},
      openPicker: () => {},
      openSources: () => {},
      onOpenChecks: () => {},
      onClearFocus: () => {},
      tools: emptyTools(),
      buildId: 'build_test',
    })));
    expect(html).toContain('wb-nudge');
    expect(html).toContain('Next: choose a fusion partner');
    expect(html).toContain('/build/build_test/fusion?slot=2');
    expect(html).toContain('Open Fusion Board');
    expect(html).toContain('wb-xtraits');
    expect(html).toContain('Add in Artifact');
    expect(html).toContain('No fusion partner yet');
    expect(html).toContain('wb-notes');
  });
});

describe('ArtifactEditor integration', () => {
  it('renders the summary row, Brimstone cost, ForgeMark, motion hooks, collapsed accordions and Nether shortcuts when enabled', () => {
    const slot = slotWith(AEGIS.id, null, {
      artifact: {
        typeId: ART_TYPE,
        tier: 10,
        extraUpgrade: false,
        statSlots: [null, null, null],
        trickSlots: [null, null],
        spellSlotId: null,
      },
      nether: {
        enabled: true,
        rarity: 0,
        traitIds: [data.traits[0].id, null, null],
        spellIds: [FIREBALL.id, null, null],
        extraGemSlots: 1,
        note: '',
      },
    });
    const html = renderToStaticMarkup(createElement(ArtifactEditor, {
      slot,
      slotIndex: 0,
      data,
      index,
      patch: () => {},
      openPicker: () => {},
      openSources: () => {},
      onRequestMax: () => {},
    }));
    expect(html).toContain('motion-forge-mark');
    expect(html).toContain('motion-forge-sweep');
    expect(html).toContain('motion-tier-pop');
    expect(html).toContain('wb-cost-pill');
    expect(html).toContain('data-icon-kind="resource"');
    expect(html).toContain('T50 + post-50');
    expect(html).toContain('Match rarity to estimate');
    expect(html).toContain('Extra gem slots → 8');
    expect(html).toContain('Artifact slots');
    expect(html).toContain('Nether Stone');
    expect(html).toContain('obs-acc');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('data-acc="artifactSlots"');
    expect(html).toContain('data-wb-anchor="nether"');
    expect(html).not.toContain('motion-unseal');
    expect(html).not.toContain('clamp-2');
  });

  it('hides Nether shortcuts while the Nether blueprint is disabled', () => {
    const slot = slotWith(AEGIS.id);
    slot.artifact = { ...slot.artifact, typeId: ART_TYPE, tier: 10 };
    const html = renderToStaticMarkup(createElement(ArtifactEditor, {
      slot,
      slotIndex: 0,
      data,
      index,
      patch: () => {},
      openPicker: () => {},
      openSources: () => {},
      onRequestMax: () => {},
    }));
    expect(html).not.toContain('Match rarity to estimate');
    expect(html).not.toContain('Extra gem slots → 8');
    expect(html).toContain('Plan a Nether Stone');
  });
});

describe('GemEditor integration', () => {
  it('renders GemFacets, tier pulse, the All gems → T15 action with disabled state, and collapsed property accordions with full text', () => {
    const slot = slotWith(AEGIS.id);
    slot.gems[0] = { spellId: FIREBALL.id, tier: 5, propertyIds: [null, null, null] };
    const html = renderToStaticMarkup(createElement(GemEditor, {
      slot,
      slotIndex: 0,
      data,
      index,
      patch: () => {},
      openPicker: () => {},
      openSources: () => {},
      onMaxGems: () => {},
      maxPulseKey: null,
    }));
    expect((html.match(/class="motion-glyph motion-gem"/g) ?? []).length).toBe(3);
    expect(html).toContain('motion-tier-pop');
    expect(html).toContain('All gems → T15');
    expect(html).toMatch(/wb-gem-maxall[^>]*>/);
    expect(html).not.toMatch(/wb-gem-maxall[^>]*disabled/);
    expect(html).toContain('data-icon-kind="class"');
    expect(html).toContain('Properties');
    expect(html).toContain('obs-acc');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('clamp-2');

    slot.gems[0] = { ...slot.gems[0], tier: 15 };
    const htmlMax = renderToStaticMarkup(createElement(GemEditor, {
      slot,
      slotIndex: 0,
      data,
      index,
      patch: () => {},
      openPicker: () => {},
      openSources: () => {},
      onMaxGems: () => {},
    }));
    expect(htmlMax).toMatch(/wb-gem-maxall[^>]*disabled/);
  });
});

describe('SourcesAside advisor tab', () => {
  it('renders Sources · Checks · Advisor tabs and the advisor view', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Aside Test');
    build.specializationId = SPEC.id;
    build.party[0] = slotWith(AEGIS.id, null);
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(SourcesAside, {
      asideRef: { current: null },
      build,
      data,
      index,
      activeSlot: 0,
      tab: 'advisor',
      onTabChange: () => {},
      sourceFocus: null,
      onClearFocus: () => {},
      issues: [],
      onGoToIssue: () => {},
      advisorCount: 4,
      advisorView: createElement('div', { className: 'advisor-stub' }, 'ADVISOR_VIEW'),
    })));
    expect(html).toContain('id="wb-tab-sources"');
    expect(html).toContain('id="wb-tab-checks"');
    expect(html).toContain('id="wb-tab-advisor"');
    expect(html).toContain('wb-tabs has-sources');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('ADVISOR_VIEW');
    expect(html).toContain('wb-advisor');
    expect(html).toContain('Advisor');
    expect(html).toContain('>4<');
  });
});
