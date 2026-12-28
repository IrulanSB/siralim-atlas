// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, PartySlot } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { createEmptyBuild, createEmptySlot } from '../../lib/build';
import { TeamWorkspace } from './TeamWorkspace';
import type { TeamWorkspaceProps } from './TeamWorkspace';
import { Roster } from './Roster';
import { SlotMore } from './SlotMore';
import type { SlotTools } from './SlotMore';
import { ArtifactEditor } from './ArtifactEditor';
import { SetupWorkspace } from './SetupWorkspace';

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
const SPEC = data.specs.find((s) => s.name === 'Cleric') ?? data.specs[0]!;
const ART_TYPE = data.rules.artifactTypes[0]!.id;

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

function render(node: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(createElement(MemoryRouter, null, node));
}

describe('Sheet grouped visual boxes', () => {
  it('renders three grouped sections with all visual boxes visible and no category tab strip or accordions', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Boxes');
    build.specializationId = SPEC.id;
    build.party[0] = slotWith(AEGIS.id, SMOKE.id, {
      artifact: { typeId: ART_TYPE, tier: 10, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
      artifactTraitId: data.traits[0].id,
      nether: { enabled: true, rarity: 0, traitIds: [data.traits[0].id, null, null], spellIds: [FIREBALL.id, null, null], extraGemSlots: 1, note: '' },
    });
    build.relics = [{ id: 'relic_plan_0', relicId: data.relics[0].id, bearer: 0, rank: 10 }];
    build.cardTargets = { [data.cards[0].id]: 2 };
    build.guildTargets = { [data.reference.guilds[0].id]: 5 };
    build.notes = 'Turn order note';
    const html = render(createElement(TeamWorkspace, teamProps(build, { selectedBox: { box: 'relics', slotIndex: 0 } })));
    expect(html).toContain('Creature &amp; Spec');
    expect(html).toContain('Loadout');
    expect(html).toContain('Build-wide');
    expect(html).not.toContain('role="tab"');
    expect(html).not.toContain('role="tablist"');
    expect(html).not.toContain('teamw-tabs');
    expect(html).not.toContain('teamw-panel');
    expect(html).not.toContain('<details');
    for (const box of ['spec', 'slot', 'artifact', 'nether', 'gems', 'relics', 'cards', 'guilds', 'macros', 'notes']) {
      expect(html).toContain(`data-box="${box}"`);
    }
    expect(html).toContain('Macros');
    expect(html).toContain('data-selected-box="relics"');
    expect(html).toMatch(/wb-box is-relics is-selected/);
    expect(html).toContain('Spec &amp; Perks');
    expect(html).toContain('Slot note');
    expect(html).toContain('Netherstone');
    expect(html).toContain('Spell Gems');
    expect(html).toContain('Relics');
    expect(html).toContain('Cards');
    expect(html).toContain('Guilds');
    expect(html).toContain('Build notes');
    expect(html).toContain('notefield');
    expect(html).toContain('Artifact note');
    expect(html).toContain('Netherstone note');
    expect(html).toContain('Spell Gems note');
    expect(html).toContain('Turn order note');
    expect(html).toContain('Open in Inspector');
    expect(html).not.toContain('data-team-tab="acquisition"');
    // Real data assets/icons and compact summaries.
    expect(html).toContain('data-icon-kind="spec"');
    expect(html).toContain('data-icon-kind="class"');
    expect(html).toContain('Rarity 0');
  });

  it('selected slot boxes summarize the active slot gear, notes and slot tools', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Gear Boxes');
    build.party[2] = slotWith(SMOKE.id, null, {
      artifact: { typeId: ART_TYPE, tier: 10, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
      gems: [
        { spellId: FIREBALL.id, tier: 5, propertyIds: [null, null, null] },
        { spellId: null, tier: 1, propertyIds: [null, null, null] },
        { spellId: null, tier: 1, propertyIds: [null, null, null] },
      ],
    });
    build.party[0] = slotWith(AEGIS.id, null);
    const html = render(createElement(TeamWorkspace, teamProps(build, { activeSlot: 2 })));
    expect(html).toContain('SLOT 03 · Smoke Devil');
    expect(html).toContain('data-box="gems"');
    expect(html).toContain(FIREBALL.name);
    expect(html).toContain('Copy gear');
    expect(html).toContain('Paste gear');
    expect(html).toContain('wb-slot-menu-btn');
    expect(html).not.toContain('wb-gear-panel');
    expect(html).not.toContain('data-team-panel=');
    expect(html).not.toContain('data-gear-tab=');
    expect(html).not.toContain('wb-row-more');
    expect(html).not.toContain('wb-gear-close');
    // Only the active slot's gem (Fireball) is summarized, not the other slot's creature.
    expect(html).not.toContain('Aegis Angel');
  });

  it('Artifact box shows the chosen artifact trait with its canonical summary', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Artifact Trait');
    const trait = data.traits[0]!;
    build.party[0] = slotWith(AEGIS.id, null, {
      artifact: {
        typeId: ART_TYPE,
        tier: 20,
        extraUpgrade: false,
        statSlots: [null, null, null],
        trickSlots: [null, null],
        spellSlotId: null,
      },
      artifactTraitId: trait.id,
    });
    const html = render(createElement(TeamWorkspace, teamProps(build, { activeSlot: 0 })));
    expect(html).toContain(trait.name);
    expect(html).toContain('Trait: ' + trait.name);
    expect(html).toContain('data-box="artifact"');
    expect(html).not.toContain('Change on Sheet');
    expect(html).toContain('data-wb-anchor="artifactTrait"');

    const editor = renderToStaticMarkup(createElement(ArtifactEditor, {
      slot: build.party[0]!, slotIndex: 0, data, index, patch: () => {}, openPicker: () => {}, openSources: () => {},
    }));
    expect(editor).not.toContain('Change on Sheet');
  });

  it('Spec & Perks box summarizes the spec and opens the setup workspace in Inspector (not in the box grid)', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Spec Box');
    build.specializationId = SPEC.id;
    const html = render(createElement(TeamWorkspace, teamProps(build)));
    expect(html).toContain('data-box="spec"');
    expect(html).toContain('Spec &amp; Perks');
    expect(html).toContain(SPEC.name);
    expect(html).not.toContain('setup-body');
    expect(html).not.toContain('Max normal');
    expect(html).not.toContain('Include Ascension');
    expect(html).not.toContain('Recommended picks');
    expect(html).not.toContain('>Setup<');
  });

  it('desktop roster rows render without colored legality dots or gem markers; traits are inspect + labelled change buttons', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Click semantics');
    build.party[0] = slotWith(AEGIS.id, SMOKE.id);
    const html = render(createElement(Roster, {
      build, data, index, issues: [], activeSlot: 0, activeTrait: 'artifact',
      flash: null, hoverTrait: null,
      onSelectSlot: () => {}, onHoverTrait: () => {}, onOpenPicker: () => {},
      onReorderSlot: () => {}, hasSpec: true,
    }));
    expect((html.match(/data-trait-slot="artifact"/g) ?? []).length).toBe(6);
    expect(html).not.toContain('wb-legaldot');
    expect(html).not.toContain('wb-row-more-btn');
    expect(html).not.toContain('wb-row-more');
    expect(html).not.toContain('wb-gear-panel');
    expect(html).not.toContain('data-gear-panel');
    expect(html).toContain('Click a creature for details below');
    expect(html).not.toContain('Team → Gear');
  });

  it('SlotMore renders the active gear pane and slot tools with no inner tab bar or expander close button', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'SlotMore');
    build.party[0] = slotWith(AEGIS.id, null, { artifact: { typeId: ART_TYPE, tier: 10, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null } });
    const html = renderToStaticMarkup(createElement(SlotMore, {
      slot: build.party[0]!,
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
      activeTab: 'artifact',
    }));
    expect((html.match(/data-gear-tab="/g) ?? []).length).toBe(0);
    expect(html).not.toContain('role="tablist"');
    expect(html).toContain('Artifact');
    expect(html).toContain('Copy gear');
    expect(html).toContain('data-gear-panel="artifact"');
    expect(html).not.toContain('wb-gear-close');
  });

  it('SetupWorkspace keeps Max normal / Max all helper path / Clear but has no Recommended picks', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Setup Workspace');
    build.specializationId = SPEC.id;
    const html = renderToStaticMarkup(createElement(SetupWorkspace, {
      build, data, index, onConfirm: () => {}, onSaveExit: () => {}, onSkip: () => {},
    }));
    expect(html).toContain('Spec &amp; Perks');
    expect(html).not.toContain('Recommended picks');
    expect(html).toContain('Max normal');
    expect(html).toContain('Clear');
    expect(html).toContain('Include Ascension');
  });

  it('Relics box summarizes names, bearer, rank, Piety and flags invalid bearers', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Relic Box');
    build.specializationId = SPEC.id;
    const relic = data.relics[0]!;
    build.relics = [{ id: 'relic_plan_0', relicId: relic.id, bearer: 0, rank: 10 }];
    const html = render(createElement(TeamWorkspace, teamProps(build)));
    expect(html).toContain(relic.name);
    expect(html).toContain('Piety');
    expect(html).toContain('Empty');
    expect(html).not.toContain(`${relic.god} · ${relic.god}`);
    expect(html).not.toContain('teamw-bearer-line');

    build.relics = [{ id: 'relic_plan_0', relicId: relic.id, bearer: 9, rank: 10 }];
    const invalidHtml = render(createElement(TeamWorkspace, teamProps(build)));
    expect(invalidHtml).toContain('Invalid slot (9)');
  });

  it('Mobile dock hides its generic bar while a picker renders its own header + close button', () => {
    const css = fs.readFileSync(new URL('./workbench.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.wb-dock\.is-picking\s*>\s*\.wb-dock-mobile-bar[^{]*\{\s*display:\s*none\s*!important;/);
    // Accordion meta takes the remaining width (basis 0) so the chevron never wraps onto a lone row.
    expect(css).toMatch(/\.wb-acc-wrap\s+\.obs-acc-head\s+\.obs-acc-meta\s*\{[^}]*flex:\s*1 1 0;/);
  });

  it('Roster hover peek stays interactive/bridged and the dock collapse control is in-flow (no reserved gutter)', () => {
    const css = fs.readFileSync(new URL('./workbench.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.info-tip-pop\.is-rich\.wb-peek\s*\{[^}]*pointer-events:\s*auto/);
    expect(css).not.toContain('.wb-dock-handle');
    expect(css).not.toMatch(/\.wb-dock\s*\{[^}]*margin-left:\s*24px/);
    expect(css).toMatch(/\.wb-sheet\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+360px/);
    expect(css).toMatch(/\.wb-sheet\.is-dock-collapsed\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    const roster = fs.readFileSync(new URL('./Roster.tsx', import.meta.url), 'utf8');
    expect(roster).toMatch(/document\.addEventListener\('pointerdown', onPointerDown, true\)/);
    expect(roster).toMatch(/isPointNearTipCluster/);
    expect(roster).toMatch(/onPointerEnter=\{handlePeekPointerEnter\}/);
  });

  it('desktop roster is fully displayed (flex none, no inner scroll) and the categories panel owns its scroll', () => {
    const css = fs.readFileSync(new URL('./workbench.css', import.meta.url), 'utf8');
    const rosterRule = /\.wb-sheet > \.wb-roster-col > \.wb-roster\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rosterRule).toMatch(/flex:\s*none/);
    expect(rosterRule).not.toMatch(/overflow-y:\s*auto/);
    expect(rosterRule).not.toMatch(/max-height/);
    expect(css).not.toMatch(/max-height:\s*46%/);
    const teamRule = /\.wb-sheet > \.wb-roster-col > \.wb-team-panel\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(teamRule).toMatch(/flex:\s*1 1 0/);
    expect(teamRule).toMatch(/min-height:\s*220px/);
    expect(teamRule).toMatch(/overflow:\s*hidden/);
    expect(css).toMatch(/\.wb-team-panel \.teamw > \.teamw-panel,\s*\.wb-team-panel \.teamw > \.teamw-scroll\s*\{[^}]*overflow-y:\s*auto/);
    // Short viewports: the sheet scrolls the left column while the dock stays sticky/usable.
    expect(css).toMatch(/\.wb-sheet\s*\{[^}]*overflow-y:\s*auto/);
    expect(css).toMatch(/\.wb-dock\s*\{[^}]*position:\s*sticky/);
  });
});

