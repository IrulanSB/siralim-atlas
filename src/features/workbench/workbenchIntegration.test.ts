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
    swapFusionRoles: noop,
    jumpField: noop,
  };
}

function slotWith(creatureId: string | null, fusionId: string | null = null, patch: Partial<PartySlot> = {}): PartySlot {
  return { ...createEmptySlot(3), creatureId, fusionId, ...patch };
}

describe('PartyNav integration', () => {
  it('shows fusion plan button/count, fusion partner chips and the choose-specialization CTA', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Nav Test');
    build.party[0] = slotWith(AEGIS.id, SMOKE.id);
    build.party[1] = slotWith(AEGIS.id, null);
    const html = renderToStaticMarkup(createElement(PartyNav, {
      variant: 'rail',
      build,
      activeSlot: 0,
      issues: [],
      data,
      index,
      onSelectSlot: () => {},
      onSelectTeam: () => {},
      onOpenFusionBoard: () => {},
    }));
    expect(html).toContain('Fusions 1/6 · Plan');
    expect(html).toContain('Fused: Smoke Devil');
    expect(html).toContain('No partner');
    expect(html).toContain('wb-fusionchip');
    expect(html).toContain('Choose specialization');
    expect(html).toContain('Fusions 1/6');
  });

  it('shows the selected specialization name on the team button', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Nav Spec');
    build.specializationId = SPEC.id;
    const html = renderToStaticMarkup(createElement(PartyNav, {
      variant: 'strip',
      build,
      activeSlot: 'team',
      issues: [],
      data,
      index,
      onSelectSlot: () => {},
      onSelectTeam: () => {},
      onOpenFusionBoard: () => {},
    }));
    expect(html).toContain(SPEC.name);
    expect(html).toContain('wb-party-fusionbtn');
  });
});

describe('SlotEditor integration', () => {
  it('renders the Step 1 specialization CTA in the empty slot card when no spec is chosen', () => {
    const slot = slotWith(null);
    const html = renderToStaticMarkup(createElement(SlotEditor, {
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
    }));
    expect(html).toContain('Step 1 · Choose a specialization');
    expect(html).toContain('wb-empty-step0');
    expect(html).toContain('Choose a creature');
  });

  it('renders motion-summon, FusionSigil, Swap roles and Open fusion board on a fused slot', () => {
    const slot = slotWith(AEGIS.id, SMOKE.id);
    const html = renderToStaticMarkup(createElement(SlotEditor, {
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
      onOpenFusionBoard: () => {},
    }));
    expect(html).toContain('motion-summon');
    expect(html).toContain('motion-fusion-sigil');
    expect(html).toContain('Swap roles');
    expect(html).toContain('Open fusion board');
    expect(html).not.toContain('Step 1 · Choose a specialization');
  });
});

describe('ArtifactEditor integration', () => {
  it('renders ForgeMark, motion hooks, combined T50 preset and Nether shortcuts only when enabled', () => {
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
    expect(html).toContain('T50 + post-50');
    expect(html).toContain('Match rarity to estimate');
    expect(html).toContain('Extra gem slots → 8');
    expect(html).not.toContain('motion-unseal');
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
  it('renders GemFacets, tier pulse and the All gems → T15 action with disabled state', () => {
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
