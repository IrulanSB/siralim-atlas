// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, PartySlot, ValidationIssue } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { createEmptyBuild, createEmptySlot, validateBuild } from '../../lib/build';
import { Roster } from './Roster';
import { SlotMore } from './SlotMore';
import type { SlotTools } from './SlotMore';
import { NetherEditor } from './NetherEditor';
import { TeamWorkspace } from './TeamWorkspace';
import type { TeamWorkspaceProps } from './TeamWorkspace';
import { describePicker, buildCreatureUsageContext } from './pickerConfig';
import { buildPickerItemSets } from './pickerItems';
import { buildCreatureSearchIndex } from '../../lib/pickerUtils';
import { DockPicker } from './DockPicker';
import { InspectorPanel } from './InspectorPanel';
import type { InspectorPanelProps } from './InspectorPanel';
import { ArtifactEditor } from './ArtifactEditor';
import { GemEditor } from './GemEditor';
import { SourcesAside, ChecksBody } from './SourcesAside';
import type { UseAdvisorReportResult } from './AdvisorPanel';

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
    removeGem: noop,
  };
}

function slotWith(creatureId: string | null, fusionId: string | null = null, patch: Partial<PartySlot> = {}): PartySlot {
  return { ...createEmptySlot(3), creatureId, fusionId, ...patch };
}

function inRouter(node: ReturnType<typeof createElement>) {
  return createElement(MemoryRouter, null, node);
}

function teamProps(build: Build, overrides: Partial<TeamWorkspaceProps> = {}): TeamWorkspaceProps {
  return {
    build,
    data,
    index,
    issues: [],
    onUpdate: () => {},
    onOpenPicker: () => {},
    openSources: () => {},
    onOpenChecks: () => {},
    patchSlot: () => {},
    tools: emptyTools(),
    activeSlot: 0,
    ...overrides,
  };
}

function stubAdvisorHook(count = 2): UseAdvisorReportResult {
  const counts = {
    total: count, fix: 0, improve: 0, verify: 0,
    byCategory: { fix: 0, improve: 0, verify: 0 },
    byConfidence: { rules: 0, modeled: 0, heuristic: 0, measured: 0 },
  };
  return {
    report: { items: [], counts, fingerprint: 'x' },
    items: [],
    counts,
    totalCount: count,
    dismissed: [],
    dismiss: () => {},
    restore: () => {},
    clearDismissed: () => {},
  } as unknown as UseAdvisorReportResult;
}

function inspectorProps(overrides: Partial<InspectorPanelProps> = {}): InspectorPanelProps {
  const build = createEmptyBuild(data.meta.snapshot, 'Inspector Test');
  build.party[0] = slotWith(AEGIS.id, SMOKE.id);
  return {
    build,
    data,
    index,
    activeSlot: 0,
    activeTrait: 'innate',
    hoverTrait: null,
    tab: 'inspector',
    onTabChange: () => {},
    onOpenPicker: () => {},
    issues: [],
    slotIssues: [],
    onGoToIssue: () => {},
    sourceFocus: null,
    onClearFocus: () => {},
    onOpenSources: () => {},
    advisorCount: 2,
    advisorHook: stubAdvisorHook(2),
    onAdvisorApplyBuild: () => {},
    onGoToSlot: () => {},
    onGoToTeam: () => {},
    onOpenAdvisorPicker: () => {},
    onOpenCoverage: () => {},
    onOpenOptimizer: () => {},
    onOpenNumbers: () => {},
    onUndo: () => {},
    onChooseSpec: () => {},
    hasSpec: true,
    ...overrides,
  };
}

describe('Roster (SSR markup)', () => {
  it('renders 6 rows with INNATE / FUSED / ARTIFACT slots side-by-side, cue and no Fusion Board remnants', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Roster Test');
    // Slot 01 empty (Start here cue), Slot 02 unfused creature (＋ Choose partner), Slot 03 filled fused row.
    build.party[1] = slotWith(AEGIS.id, null);
    build.party[2] = slotWith(AEGIS.id, SMOKE.id, { artifactTraitId: data.traits[0]!.id });
    const html = renderToStaticMarkup(inRouter(createElement(Roster, {
      build,
      data,
      index,
      issues: [],
      activeSlot: 0,
      activeTrait: 'fused',
      flash: null,
      hoverTrait: null,
      onSelectSlot: () => {},
      onHoverTrait: () => {},
      onOpenPicker: () => {},
      onReorderSlot: () => {},
      hasSpec: true,
    })));
    expect(html).toContain('Party roster');
    expect(html).toContain('2/6 creatures');
    expect((html.match(/class="wb-row /g) ?? []).length + (html.match(/class="wb-row is-/g) ?? []).length).toBeGreaterThanOrEqual(1);
    expect((html.match(/data-slot-index="/g) ?? []).length).toBe(6);
    expect((html.match(/data-trait-slot="innate"/g) ?? []).length).toBe(6);
    expect((html.match(/data-trait-slot="fused"/g) ?? []).length).toBe(6);
    expect((html.match(/data-trait-slot="artifact"/g) ?? []).length).toBe(6);
    // Fused row: FUSE tag + via partner + full names (never clamped).
    expect(html).toContain('Aegis Angel');
    expect(html).toContain(SMOKE_TRAIT.name);
    expect(html).toContain('via Smoke Devil');
    expect(html).toContain('FUSE');
    expect(html).toContain('wb-tslot is-fused is-active');
    expect(html).toContain('Not set');
    // First empty row carries the single "Start here" cue; unfused / empty rows show clear pick actions.
    expect((html.match(/Start here · Choose a creature/g) ?? []).length).toBe(1);
    expect(html).toContain('＋ Choose partner');
    expect(html).toContain('Choose a creature');
    // Drag handle + state markers.
    expect(html).toContain('draggable="true"');
    expect(html).toContain('wb-row-grip');
    expect(html).not.toContain('wb-legaldot');
    expect(html).not.toContain('wb-marker is-gems');
    expect(html).not.toContain('wb-row-more-btn');
    expect(html).not.toContain('wb-row-more');
    expect(html).not.toContain('Plan fusions');
    expect(html).not.toContain('Fusion Board');
    expect(html).not.toContain('/fusion');
    expect(html).not.toContain('wb-rail-team');
    expect(html).not.toContain('clamp-2');
  });

  it('shows a fused cue when all slots have creatures and one has no partner', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Cue Test');
    const artTrait = data.traits[0]!.id;
    build.party = build.party.map((s, i) => slotWith(AEGIS.id, i === 3 ? null : SMOKE.id, {
      artifactTraitId: i === 3 ? null : artTrait,
    }));
    const html = renderToStaticMarkup(inRouter(createElement(Roster, {
      build, data, index, issues: [], activeSlot: 1, activeTrait: 'innate',
      flash: null, hoverTrait: null,
      onSelectSlot: () => {}, onHoverTrait: () => {}, onOpenPicker: () => {},
      onReorderSlot: () => {}, hasSpec: true,
    })));
    expect(html).not.toContain('Start here');
    expect(html).toContain('＋ Fusion');
    expect(html).toContain('NEXT');
  });

  it('shows the NEXT cue on the artifact trait slot when only artifact traits are missing', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Artifact Cue');
    const artTrait = data.traits[0]!.id;
    build.party = build.party.map((s, i) => slotWith(AEGIS.id, SMOKE.id, {
      artifactTraitId: i === 2 ? null : artTrait,
    }));
    const html = renderToStaticMarkup(inRouter(createElement(Roster, {
      build, data, index, issues: [], activeSlot: 0, activeTrait: 'innate',
      flash: null, hoverTrait: null,
      onSelectSlot: () => {}, onHoverTrait: () => {}, onOpenPicker: () => {},
      onReorderSlot: () => {}, hasSpec: true,
    })));
    expect(html).not.toContain('Start here');
    expect(html).not.toContain('＋ Fusion');
    expect((html.match(/is-artifact is-empty is-cue/g) ?? []).length).toBe(1);
    expect(html).toContain('NEXT');
  });

  it('marks state markers for Nether and notes but no longer shows a gem marker on roster rows', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Markers');
    build.party[0] = slotWith(AEGIS.id, null, {
      notes: 'remember this',
      nether: { enabled: true, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' },
    });
    build.party[0].gems[0] = { spellId: FIREBALL.id, tier: 5, propertyIds: [null, null, null] };
    const html = renderToStaticMarkup(inRouter(createElement(Roster, {
      build, data, index, issues: [], activeSlot: 0, activeTrait: 'innate',
      flash: null, hoverTrait: null,
      onSelectSlot: () => {}, onHoverTrait: () => {}, onOpenPicker: () => {},
      onReorderSlot: () => {}, hasSpec: true,
    })));
    expect(html).not.toContain('wb-legaldot');
    expect(html).toContain('wb-marker is-nether');
    expect(html).not.toContain('wb-marker is-gems');
    expect(html).not.toContain('Spell Gem slots. Open');
    expect(html).toContain('wb-marker is-notes');
    // No colored legality squares anywhere on roster rows; Nether/Notes markers stay.
    expect(html).not.toContain('wb-row-markers is-');
  });

  it('uses inspect clicks for creature names + square tiles and labelled Innate/Fused/Artifact change buttons', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Click semantics');
    build.party[0] = slotWith(AEGIS.id, SMOKE.id);
    const html = renderToStaticMarkup(inRouter(createElement(Roster, {
      build, data, index, issues: [], activeSlot: 0, activeTrait: 'innate',
      flash: null, hoverTrait: null,
      onSelectSlot: () => {}, onHoverTrait: () => {}, onOpenPicker: () => {},
      onReorderSlot: () => {}, hasSpec: true,
    })));
    // Leftmost creature name click inspects — never says Replace/choose.
    expect(html).toContain('class="wb-row-creature"');
    expect(html).toContain('aria-label="Inspect Slot 01 creature Aegis Angel fused with Smoke Devil"');
    expect(html).not.toContain('Replace creature');
    expect(html).not.toContain('click to pick');
    // Square tiles are inspect buttons; the labelled kicker buttons open the pickers.
    expect(html).toContain('class="wb-tslot-main"');
    expect(html).toContain('aria-label="Inspect Innate trait:');
    expect(html).toContain('aria-label="Inspect Fused trait:');
    expect(html).toContain('aria-label="Inspect Artifact trait:');
    expect((html.match(/class="wb-tslot-change"/g) ?? []).length).toBe(18);
    expect(html).toContain(`aria-label="Change innate trait — ${AEGIS_TRAIT.name}"`);
    expect(html).toContain('aria-label="Change fused trait — ');
    expect(html).toContain('aria-label="Change artifact trait — ');
    expect(html).toContain('<span class="wb-tslot-kicker">Innate</span>');
    expect(html).toContain('<span class="wb-tslot-kicker">Fused</span>');
    expect(html).toContain('<span class="wb-tslot-kicker">Artifact</span>');
    // Touch parity controls for reorder + trait swap exist (CSS shows them on touch/narrow only).
    expect(html).toContain('class="wb-tslot-move"');
    expect(html).toContain('class="wb-row-reorder"');
    expect(html).toContain('aria-label="Move Slot 01 down"');
  });
});

describe('SlotMore + ArtifactEditor + GemEditor + NetherEditor', () => {
  function moreProps(tab: 'artifact' | 'nether' | 'gems' | 'notes' = 'artifact') {
    const build = createEmptyBuild(data.meta.snapshot, 'More Test');
    build.party[0] = slotWith(AEGIS.id, null, {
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
    return {
      slot: build.party[0],
      slotIndex: 0,
      slotCount: 6,
      build,
      data,
      index,
      issues: [],
      patchSlot: () => {},
      openPicker: () => {},
      openSources: () => {},
      onOpenChecks: () => {},
      tools: emptyTools(),
      onRunMax: () => {},
      activeTab: tab,
    };
  }

  it('renders one flattened gear pane with slot menu and copy/paste and no inner tab bar', () => {
    const html = renderToStaticMarkup(createElement(SlotMore, moreProps('artifact')));
    expect(html).toContain('wb-gear-panel');
    expect(html).not.toContain('role="tablist"');
    expect(html).toContain('Artifact');
    expect(html).not.toContain('data-gear-tab=');
    expect(html).toContain('Copy gear');
    expect(html).toContain('Paste gear');
    expect(html).toContain('Slot');
    expect(html).toContain('aria-haspopup="menu"');
    expect(html).toContain('data-gear-panel="artifact"');
    expect(html).toContain('data-acc="artifactSlots"');
    expect(html).toContain('aria-expanded="true"');
    // Nether is no longer nested inside Artifact: no Nether editor controls on the Artifact tab.
    expect(html).not.toContain('Plan a Nether Stone');
    expect(html).not.toContain('Match rarity to estimate');
    expect(html).not.toContain('wb-more-grid');
    expect(html).not.toContain('wb-more-foot');
    expect(html).not.toContain('clamp-2');
  });

  it('renders the Nether tab with the full Nether Stone editor (enabled blueprint)', () => {
    const html = renderToStaticMarkup(createElement(SlotMore, moreProps('nether')));
    expect(html).toContain('data-gear-panel="nether"');
    expect(html).toContain('data-wb-anchor="nether"');
    expect(html).toContain('Nether Stone');
    expect(html).toContain('Plan a Nether Stone');
    expect(html).toContain('Match rarity to estimate');
    expect(html).toContain('Extra gem slots → 8');
    expect(html).toContain('Artifact tier 50 + post-50 upgrade');
    expect(html).toContain('Blueprint note');
    expect(html).not.toContain('Artifact type');
    expect(html).not.toContain('clamp-2');
  });

  it('renders Spell Gems and Notes tabs without Nether nesting', () => {
    const gems = renderToStaticMarkup(createElement(SlotMore, moreProps('gems')));
    expect(gems).toContain('data-gear-panel="gems"');
    expect(gems).toContain('All gems → T15');
    expect(gems).not.toContain('Plan a Nether Stone');
    const notes = renderToStaticMarkup(createElement(SlotMore, moreProps('notes')));
    expect(notes).toContain('data-gear-panel="notes"');
    expect(notes).toContain('wb-notes');
    expect(notes).toContain('Slot notes');
    expect(notes).toContain('No notes');
    expect(notes).not.toContain('>Empty<');
  });

  it('NetherEditor shows the disabled blueprint hint and ArtifactEditor links to the Nether tab', () => {
    const slot = slotWith(AEGIS.id);
    slot.artifact = { ...slot.artifact, typeId: ART_TYPE, tier: 10 };
    const html = renderToStaticMarkup(createElement(ArtifactEditor, {
      slot, slotIndex: 0, data, index, patch: () => {}, openPicker: () => {}, openSources: () => {}, onRequestMax: () => {},
    }));
    expect(html).not.toContain('Match rarity to estimate');
    expect(html).not.toContain('Extra gem slots → 8');
    expect(html).toContain('Open Nether');
    expect(html).toContain('Nothing planned');
    expect(html).not.toContain('No Nether Stone planned');
    expect(html).not.toContain('motion-unseal');
    expect(html).not.toContain('clamp-2');

    const nether = renderToStaticMarkup(createElement(NetherEditor, {
      slot, slotIndex: 0, data, index, patch: () => {}, openPicker: () => {}, openSources: () => {}, onRequestMax: () => {},
    }));
    expect(nether).toContain('Plan a Nether Stone');
    expect(nether).toContain('Nether Slot locked');
    expect(nether).toContain('How Nether Stones work');
  });

  it('GemEditor renders 3 gem cards, the All gems → T15 action and collapsed property accordions with full text', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Gem Editor');
    const slot = slotWith(AEGIS.id);
    slot.gems[0] = { spellId: FIREBALL.id, tier: 5, propertyIds: [null, null, null] };
    build.party[0] = slot;
    const html = renderToStaticMarkup(createElement(GemEditor, {
      build, slot, slotIndex: 0, data, index, patch: () => {}, openPicker: () => {}, openSources: () => {}, onMaxGems: () => {},
    }));
    expect((html.match(/class="motion-glyph motion-gem"/g) ?? []).length).toBe(3);
    expect(html).toContain('All gems → T15');
    expect(html).toMatch(/wb-gem-maxall[^>]*>/);
    expect(html).not.toMatch(/wb-gem-maxall[^>]*disabled/);
    expect(html).toContain('data-icon-kind="class"');
    expect(html).toContain('Properties');
    expect(html).toContain('obs-acc');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('clamp-2');

    slot.gems = slot.gems.map((g) => ({ ...g, tier: 15 }));
    const htmlMax = renderToStaticMarkup(createElement(GemEditor, {
      build, slot, slotIndex: 0, data, index, patch: () => {}, openPicker: () => {}, openSources: () => {}, onMaxGems: () => {},
    }));
    expect(htmlMax).toMatch(/wb-gem-maxall[^>]*disabled/);
  });

  it('GemEditor overflow banner offers Remove extra, labels the overflow gem Remove, and shortens the footnote', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Gem Overflow');
    const slot = slotWith(AEGIS.id);
    slot.gems = Array.from({ length: 6 }, () => ({ spellId: FIREBALL.id, tier: 1, propertyIds: [null, null, null] }));
    build.party[0] = slot;
    const html = renderToStaticMarkup(createElement(GemEditor, {
      build, slot, slotIndex: 0, data, index, patch: () => {}, openPicker: () => {}, openSources: () => {},
      onRemoveGem: () => {}, onRemoveExtraGems: () => {},
    }));
    expect((html.match(/is-over-capacity/g) ?? []).length).toBeGreaterThan(0);
    expect(html).toContain('wb-gem-remove-extra');
    expect(html).toContain('Remove extra');
    expect(html).toContain('wb-gem-remove has-label');
    expect(html).toMatch(/Remove extra Gem \d+ — over capacity/);
    expect(html).toContain('Duplicate and off-class gems are warnings only.');
    expect(html).not.toContain('By default a creature cannot equip duplicate copies');
    expect(html).not.toContain('Warnings, not errors');
  });
});

describe('Roster + TeamWorkspace + picker config (v4 behaviors)', () => {
  it('Roster omits the old More gear expander and points to the categories panel below', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Roster v4');
    build.party[0] = slotWith(AEGIS.id, SMOKE.id);
    const html = renderToStaticMarkup(inRouter(createElement(Roster, {
      build, data, index, issues: [], activeSlot: 0, activeTrait: 'innate',
      flash: null, hoverTrait: null,
      onSelectSlot: () => {}, onHoverTrait: () => {}, onOpenPicker: () => {},
      onReorderSlot: () => {}, hasSpec: true,
    })));
    expect(html).not.toContain('wb-row-more-btn');
    expect(html).not.toContain('Show Artifact, Nether, Spell Gems and Notes');
    expect(html).not.toContain('wb-row-more');
    expect(html).toContain('wb-row-fusion-sprite');
    expect(html).toContain('Click a creature for details below');
    expect(html).not.toContain('Team → Gear');
    expect(html).not.toContain('wb-roster-legend');
    expect(html).not.toContain('Trait slots: Innate');
  });

  it('TeamWorkspace renders grouped visual boxes with no category tab strip or accordions', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Team v4');
    build.specializationId = SPEC.id;
    const perks = data.perks.filter((p) => p.specId === SPEC.id);
    build.perkRanks = { [perks[0].id]: 3 };
    build.anointments = [perks[0].id];
    build.relics = [{ id: 'relic_plan_0', relicId: data.relics[0].id, bearer: 0, rank: 10 }];
    const html = renderToStaticMarkup(inRouter(createElement(TeamWorkspace, teamProps(build, { activeSlot: 0 }))));
    expect(html).toContain('Creature &amp; Spec');
    expect(html).toContain('Loadout');
    expect(html).toContain('Build-wide');
    expect(html).not.toMatch(/role="tab"/);
    expect(html).not.toContain('teamw-tabs');
    expect(html).not.toContain('teamw-panel');
    expect(html).not.toContain('<details');
    for (const box of ['spec', 'slot', 'artifact', 'nether', 'gems', 'relics', 'cards', 'guilds', 'macros', 'notes']) {
      expect(html).toContain(`data-box="${box}"`);
    }
    expect(html).toContain('Macros');
    expect(html).toContain('Spec &amp; Perks');
    expect(html).toContain('Slot note');
    expect(html).toContain('Artifact');
    expect(html).toContain('Netherstone');
    expect(html).toContain('Spell Gems');
    expect(html).toContain('Relics');
    expect(html).toContain('Cards');
    expect(html).toContain('Guilds');
    expect(html).toContain('Build notes');
    expect(html).toContain('pts');
    expect(html).toContain('anointed');
    expect(html).toContain('notefield');
    expect(html).toContain('Artifact note');
    expect(html).toContain('Netherstone note');
    expect(html).toContain('Spell Gems note');
    expect(html).not.toContain('data-team-tab="acquisition"');
    expect(html).not.toMatch(/>Acquisition</);
    expect(html).not.toContain('role="dialog"');
    expect(html).toContain('Copy gear');
    expect(html).toContain('Paste gear');
    expect(html).not.toContain('wb-slot-menu-targets');
  });

  it('describePicker supports team Relic and Card pickers and Nether labels with allowClear', () => {
    const sets = buildPickerItemSets(data, index);
    const build = createEmptyBuild(data.meta.snapshot, 'Pickers v4');
    build.party[0] = slotWith(AEGIS.id, null, {
      nether: { enabled: true, rarity: 0, traitIds: [data.traits[0].id, null, null], spellIds: [FIREBALL.id, null, null], extraGemSlots: 0, note: '' },
    });
    const relicView = describePicker({ kind: 'teamRelic', slotIndex: 0 }, build, data, index, sets)!;
    expect(relicView.items.length).toBe(data.relics.length);
    expect(relicView.allowClear).toBe(true);
    const cardView = describePicker({ kind: 'teamCard', slotIndex: 0 }, build, data, index, sets)!;
    expect(cardView.items.length).toBe(data.cards.length);
    expect(cardView.title).toBe('Add Card');
    const netherView = describePicker({ kind: 'netherTrait', slotIndex: 0, index: 1 }, build, data, index, sets)!;
    const quick = netherView.quickFilters!.find((f) => f.id === 'not-in-other-nether')!;
    expect(quick.label).toBe('Not in other Nether slots');
    // Trait used in Trait 1 of the same slot counts as another Nether slot for Trait 2.
    expect(quick.match(sets.traits[0])).toBe(false);
    expect(netherView.allowClear).toBe(true);
    const traitView = describePicker({ kind: 'artifactTrait', slotIndex: 0 }, build, data, index, sets)!;
    expect(traitView.allowClear).toBe(true);
    // Creature picker views round-trip strictly through the shared config.
    const creatureView = describePicker({ kind: 'creature', slotIndex: 0 }, build, data, index, sets)!;
    expect(creatureView.creatureKind).toBe('creature');
    expect(creatureView.allowClear).toBe(true);
    expect(typeof buildCreatureUsageContext).toBe('function');
    expect(typeof buildCreatureSearchIndex).toBe('function');
  });
});

describe('InspectorPanel (SSR markup)', () => {
  it('renders dock tabs, stats, stacked Innate/Fused/Artifact traits (all readable at once) and fusion pair', () => {
    const html = renderToStaticMarkup(inRouter(createElement(InspectorPanel, inspectorProps({
      activeTrait: 'fused',
      onCollapse: () => {},
    }))));
    expect(html).toContain('wb-dock-tabs');
    expect(html).toContain('wb-tab-inspector');
    expect(html).toContain('wb-tab-advisor');
    expect(html).toContain('wb-tab-checks');
    expect(html).toContain('wb-tab-sources');
    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('Advisor');
    expect(html).toContain('Checks');
    expect(html).toContain('Sources');
    expect(html).toContain('wb-dock-collapse');
    expect(html).toContain('aria-label="Hide inspector panel"');
    expect(html).toContain(AEGIS.name);
    expect(html).toContain('Angel');
    expect(html).toContain('RD 25');
    expect(html).toContain('wb-insp-stats');
    // All three trait blocks are stacked vertically at once (no one-at-a-time trait tabs).
    expect(html).not.toContain('wb-insp-trait-tabs');
    expect(html).not.toMatch(/wb-insp-trait-tab[" ]/);
    expect(html).toContain('data-insp-trait-block="innate"');
    expect(html).toContain('data-insp-trait-block="fused"');
    expect(html).toContain('data-insp-trait-block="artifact"');
    expect(html).toContain(AEGIS_TRAIT.name);
    expect(html).toContain(AEGIS_TRAIT.text.split(' ').slice(3, 8).join(' '));
    expect(html).toContain(SMOKE_TRAIT.name);
    // Full fused trait text renders inline (never clamped).
    expect(html).toContain(SMOKE_TRAIT.text.split(' ').slice(0, 8).join(' '));
    expect(html).toContain('100% more damage to creatures');
    expect(html).toContain('Does not stack');
    expect(html).toContain('Fusion pair');
    expect(html).toContain('Smoke Devil');
    expect(html).toContain('Change partner');
    expect(html).toContain('averaged with Smoke Devil');
    expect(html).not.toContain('clamp-2');
    // Warnings/legality live only in Checks; duplicate nav/edit buttons and Swap-with are gone.
    expect(html).not.toContain('Warnings &amp; legality');
    expect(html).not.toContain('Open Checks');
    expect(html).not.toContain('No issues flagged');
    expect(html).not.toContain('wb-insp-swap');
    expect(html).not.toContain('Swap with');
    expect(html).not.toContain('Artifact &amp; gear');
    expect(html).not.toContain('wb-insp-actions');
    expect(html).not.toContain('Edit artifact');
    expect(html).not.toContain('Edit fusion');
    expect(html).not.toContain('wb-insp-pair-actions');
  });

  it('shows all three trait sections for the slot and previews hovered traits from another slot', () => {
    const innate = renderToStaticMarkup(inRouter(createElement(InspectorPanel, inspectorProps({ activeTrait: 'innate' }))));
    expect(innate).toContain(AEGIS_TRAIT.name);
    expect(innate).toContain('Innate trait');
    expect(innate).toContain(AEGIS_TRAIT.text.split(' ').slice(3, 8).join(' '));
    expect(innate).toContain(SMOKE_TRAIT.name);
    expect(innate).toContain('＋ Choose artifact trait');

    const build = createEmptyBuild(data.meta.snapshot, 'Hover Preview');
    build.party[0] = slotWith(AEGIS.id, null);
    build.party[1] = slotWith(null, null);
    build.party[2] = slotWith(SMOKE.id, null);
    const hovered = renderToStaticMarkup(inRouter(createElement(InspectorPanel, inspectorProps({
      build,
      hoverTrait: { slotIndex: 2, kind: 'innate' },
      activeTrait: 'innate',
    }))));
    expect(hovered).toContain('previewing Slot 03 innate');
    expect(hovered).toContain('data-insp-preview="innate"');
    expect(hovered).toContain(SMOKE_TRAIT.name);
    expect(hovered).toContain(SMOKE_TRAIT.text.split(' ').slice(0, 8).join(' '));
    // The slot's own stacked traits still render alongside the transient preview.
    expect(hovered).toContain(AEGIS_TRAIT.name);
  });

  it('renders the empty-slot inspector CTA and the artifact prompt without duplicate navigation buttons', () => {
    const emptyBuild = createEmptyBuild(data.meta.snapshot, 'Empty Inspector');
    const html = renderToStaticMarkup(inRouter(createElement(InspectorPanel, inspectorProps({
      build: emptyBuild, activeSlot: 0, hasSpec: false,
    }))));
    expect(html).toContain('Empty slot');
    expect(html).toContain('Choose creature');
    expect(html).toContain('Choose specialization');

    const artifact = renderToStaticMarkup(inRouter(createElement(InspectorPanel, inspectorProps({ activeTrait: 'artifact' }))));
    expect(artifact).toContain('Artifact trait not set');
    expect(artifact).toContain('＋ Choose artifact trait');
    expect(artifact).not.toContain('Artifact &amp; gear');
    expect(artifact).not.toContain('Edit artifact');
  });

  it('keeps warnings, counts and quick actions only in the Checks tab (grouped Errors/Warnings/Info)', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Inspector Overflow');
    build.party[0] = slotWith(AEGIS.id, null);
    const issue: ValidationIssue = {
      id: 'slot-1-gems-overflow', severity: 'error', scope: 'slot', slotIndex: 0, field: 'gems',
      message: 'Slot 1: 4 Spell Gems listed, but only 3 slots are available.',
    };
    const warn: ValidationIssue = {
      id: 'slot-1-warning', severity: 'warning', scope: 'slot', slotIndex: 0, field: 'gems',
      message: 'Off-class Spell Gem warning.',
    };
    const info: ValidationIssue = {
      id: 'slot-1-info', severity: 'info', scope: 'slot', slotIndex: 0, field: 'gems',
      message: 'Info note about gems.',
    };
    const layoutHtml = renderToStaticMarkup(inRouter(createElement(InspectorPanel, inspectorProps({
      build,
      activeTrait: 'innate',
      issues: [issue, warn, info],
      slotIssues: [issue, warn, info],
      issueQuickActions: () => [{ id: 'gems-trim', label: 'Trim to 3 gems', primary: true }],
      onIssueQuickAction: () => {},
    }))));
    // Inspector tab renders zero warning surfaces or quick actions.
    expect(layoutHtml).not.toContain('Warnings &amp; legality');
    expect(layoutHtml).not.toContain('wb-insp-issue');
    expect(layoutHtml).not.toContain('Remove extra');
    expect(layoutHtml).not.toContain('Trim to 3 gems');
    expect(layoutHtml).not.toContain('No issues flagged');
    // Checks tab badge keeps its own count.
    expect(layoutHtml).toMatch(/wb-tab-count is-warn">3</);

    const checksHtml = renderToStaticMarkup(inRouter(createElement(InspectorPanel, inspectorProps({
      build,
      tab: 'checks',
      issues: [issue, warn, info],
      slotIssues: [issue, warn, info],
      issueQuickActions: () => [{ id: 'gems-trim', label: 'Trim to 3 gems', primary: true }],
      onIssueQuickAction: () => {},
      issueGoLabel: () => 'Go to Spell Gems',
    }))));
    expect(checksHtml).toContain('wb-issue-groups');
    expect(checksHtml).toContain('wb-issue-group is-error');
    expect(checksHtml).toContain('wb-issue-group is-warning');
    expect(checksHtml).toContain('wb-issue-group is-info');
    expect(checksHtml).toContain('Errors');
    expect(checksHtml).toContain('Warnings');
    expect(checksHtml).toContain('Info');
    expect(checksHtml).toContain('wb-issue-group-count');
    expect(checksHtml).toContain('Trim to 3 gems');
    expect(checksHtml).toContain('Slot 1: 4 Spell Gems listed, but only 3 slots are available.');
  });

  it('renders advisor tab content when selected', () => {
    const html = renderToStaticMarkup(inRouter(createElement(InspectorPanel, inspectorProps({ tab: 'advisor' }))));
    expect(html).toContain('wb-advisor');
    expect(html).toContain('Advisor');
    expect(html).toContain('aria-selected="true"');
  });
});

describe('SourcesAside + ChecksBody', () => {
  it('renders the four dock tabs and the advisor view', () => {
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
    expect(html).toContain('id="wb-tab-inspector"');
    expect(html).toContain('id="wb-tab-sources"');
    expect(html).toContain('id="wb-tab-checks"');
    expect(html).toContain('id="wb-tab-advisor"');
    expect(html).toContain('ADVISOR_VIEW');
    expect(html).toContain('wb-advisor');
    expect(html).toContain('Advisor');
    expect(html).toContain('>4<');
  });

  it('ChecksBody renders issue counts, severity filters and quick actions', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Checks');
    const html = renderToStaticMarkup(inRouter(createElement(ChecksBody, {
      build,
      data,
      index,
      activeSlot: 0,
      issues: [{
        id: 'slot-01-fusion-self', severity: 'error', scope: 'slot', slotIndex: 0, field: 'fusion',
        message: 'Creature cannot be fused with itself.',
      }],
      onGoToIssue: () => {},
      issueQuickActions: () => [{ id: 'fusion-clear', label: 'Clear fusion', primary: true }],
      onIssueQuickAction: () => {},
      issueGoLabel: () => 'Go to fusion picker',
    })));
    expect(html).toContain('Checks');
    expect(html).toContain('Errors');
    expect(html).toContain('1');
    expect(html).toContain('Creature cannot be fused with itself.');
    expect(html).toContain('Clear fusion');
    expect(html).toContain('Go to fusion picker');
    expect(html).not.toContain('Fusion Board');
  });
});

describe('DockPicker (select-to-preview, explicit Use, no pre-roll FX)', () => {
  it('renders Back, a single explicit Use action in the footer and no per-row Use action or summon pre-roll', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Picker parity');
    build.party[0] = slotWith(AEGIS.id, null);
    const sets = buildPickerItemSets(data, index);
    const view = describePicker({ kind: 'creature', slotIndex: 0 }, build, data, index, sets)!;
    const html = renderToStaticMarkup(inRouter(createElement(DockPicker, {
      request: { kind: 'creature', slotIndex: 0 },
      view,
      build,
      data,
      index,
      creatureIndex: buildCreatureSearchIndex(data, index),
      onSelect: () => {},
      onClear: () => {},
      onClose: () => {},
      onUseNext: () => {},
    })));
    expect(html).toContain('dp-back');
    expect(html).toContain('Back');
    expect(html).toContain('dp-use');
    expect(html).toContain('Use &amp; next');
    expect(html).toContain('↑↓ move · Enter use · Alt+Enter use &amp; next · Esc back');
    // No per-row apply chip and no auto-playing FX before the sprite.
    expect(html).not.toContain('dp-row-act');
    expect(html).not.toContain('wb-oneshot-anim');
    expect(html).not.toContain('dp-summon-sigil');
    // Current slot value is marked, rows are listbox options with aria-selected.
    expect(html).toContain('data-current="true"');
    expect(html).toContain('role="option"');
    expect(html).toContain('aria-activedescendant=');
  });

  it('renders spell picker preview hint and explicit Use without row-level apply actions', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Spell parity');
    build.party[0] = slotWith(AEGIS.id, null);
    const sets = buildPickerItemSets(data, index);
    const view = describePicker({ kind: 'artifactSpell', slotIndex: 0 }, build, data, index, sets)!;
    const html = renderToStaticMarkup(inRouter(createElement(DockPicker, {
      request: { kind: 'artifactSpell', slotIndex: 0 },
      view,
      build,
      data,
      index,
      creatureIndex: buildCreatureSearchIndex(data, index),
      onSelect: () => {},
      onClear: () => {},
      onClose: () => {},
    })));
    expect(html).toContain('dp-use');
    expect(html).toContain('dp-back');
    expect(html).toContain('Select a row to preview it here');
    expect(html).toContain('↑↓ move · Enter use · Esc back');
    expect(html).not.toContain('dp-row-act');
    expect(html).not.toContain('wb-oneshot-anim');
  });
});

describe('Inspector trait notes (Q2-B)', () => {
  it('keeps duplicate no-stack warnings in Checks only — Inspector shows trait text without warning surfaces', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'No-stack peer');
    build.party[0] = slotWith(SMOKE.id, null);
    build.party[1] = slotWith(SMOKE.id, null);
    const issues = validateBuild(build, data, index);
    const html = renderToStaticMarkup(inRouter(createElement(InspectorPanel, inspectorProps({
      build,
      activeSlot: 0,
      activeTrait: 'innate',
      tab: 'inspector',
      issues,
      slotIssues: issues.filter((i) => i.scope === 'slot' && i.slotIndex === 0),
    }))));
    expect(html).not.toContain('wb-insp-nostack-note');
    expect(html).not.toContain('Does not stack — also on');
    expect(html).not.toContain('Warnings &amp; legality');
    // Trait metadata ("Does not stack" in the trait kicker) stays.
    expect(html).toContain('Does not stack');
    const checks = renderToStaticMarkup(inRouter(createElement(InspectorPanel, inspectorProps({
      build,
      activeSlot: 0,
      tab: 'checks',
      issues,
    }))));
    expect(checks).toContain('wb-issue-groups');
    expect(checks).toContain('Warnings');
  });
});

describe('Personality UI (Roster + Inspector)', () => {
  it('shows a compact roster badge without native title tooltips and lists personality in the Inspector selector', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Personality UI');
    build.party[0] = slotWith(AEGIS.id, null, { personality: 'personality:lazy' });
    const roster = renderToStaticMarkup(inRouter(createElement(Roster, {
      build,
      data,
      index,
      issues: [],
      activeSlot: 0,
      activeTrait: 'innate',
      flash: null,
      hoverTrait: null,
      onSelectSlot: () => {},
      onHoverTrait: () => {},
      onOpenPicker: () => {},
      onReorderSlot: () => {},
      hasSpec: true,
    })));
    expect(roster).toContain('wb-row-personality');
    expect(roster).toContain('>Lazy<');
    expect(roster).toMatch(/wb-row-personality[^>]*aria-label="Personality: Lazy/);
    expect(roster).not.toMatch(/wb-row-personality[^>]*title=/);

    const inspector = renderToStaticMarkup(inRouter(createElement(InspectorPanel, inspectorProps({
      build,
      patchSlot: () => {},
    }))));
    expect(inspector).toContain('wb-insp-personality');
    expect(inspector).toContain('About personality');
    expect((inspector.match(/<option /g) ?? []).length).toBe(21);
    expect(inspector).toContain('Unset (sim baseline)');
    expect(inspector).toMatch(/<option value="personality:lazy" selected="">Lazy<\/option>/);
    expect(inspector).toContain('Lazy: +40% Health growth / 20% Attack growth');
    expect(inspector).not.toContain('title="');

    const unsetBuild = createEmptyBuild(data.meta.snapshot, 'Personality unset');
    unsetBuild.party[0] = slotWith(AEGIS.id, null);
    const unsetInspector = renderToStaticMarkup(inRouter(createElement(InspectorPanel, inspectorProps({
      build: unsetBuild,
      patchSlot: () => {},
    }))));
    expect(unsetInspector).toMatch(/<option value="" selected="">Unset \(sim baseline\)<\/option>/);
    expect(unsetInspector).toContain('keeps the simulator Personality baseline toggle');
  });
});

