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
    activeTab: 'artifact',
    onSetupConfirm: () => {},
    onSetupSaveExit: () => {},
    onSetupSkip: () => {},
    ...overrides,
  };
}

function render(node: ReturnType<typeof createElement>): string {
  return renderToStaticMarkup(createElement(MemoryRouter, null, node));
}

describe('Sheet categories panel (flat categories)', () => {
  it('categories are Spec & Perks (first) · Artifact · Nether · Spell Gems · Slot Notes · Relics · Cards · Guilds · Build Notes with no Setup/Team/Acquisition label', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Tabs');
    build.specializationId = SPEC.id;
    const html = render(createElement(TeamWorkspace, teamProps(build, { activeTab: 'relics' })));
    const tabs = [...html.matchAll(/role="tab"[^>]*>([^<]+)/g)].map((m) => m[1]!.trim());
    expect(tabs).toEqual(['Spec &amp; Perks', 'Artifact', 'Nether', 'Spell Gems', 'Slot Notes', 'Relics', 'Cards', 'Guilds', 'Build Notes']);
    expect(html).not.toContain('>Setup<');
    expect(html).not.toContain('Edit → Setup');
    expect(html).toContain('Spec &amp; Perks');
    expect(html).toContain('data-team-panel="relics"');
    expect(html).not.toMatch(/>\s*Team\s*</);
    expect(html).not.toContain('data-team-tab="acquisition"');
    // Horizontal tablist semantics: roving tabIndex + overflow scroll affordances.
    expect(html).toContain('aria-orientation="horizontal"');
    expect(html).toMatch(/role="tab"[^>]*aria-selected="true"[^>]*tabindex="0"[^>]*id="team-tab-relics"/);
    expect((html.match(/role="tab"[^>]*tabindex="-1"/g) ?? []).length).toBe(8);
    expect(html).toContain('class="teamw-tabscroll is-left"');
    expect(html).toContain('class="teamw-tabscroll is-right"');
    expect(html).toContain('aria-label="Scroll categories left"');
    expect(html).toContain('aria-label="Scroll categories right"');

    // Default category is Spec & Perks when no activeTab is supplied.
    const defaultHtml = render(createElement(TeamWorkspace, teamProps(build, { activeTab: undefined })));
    expect(defaultHtml).toContain('data-team-panel="spec"');
  });

  it('gear categories render the selected slot editor directly with no party strip and no inner gear tab bar', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Gear Strip');
    build.party[0] = slotWith(AEGIS.id, SMOKE.id, {
      artifact: {
        typeId: ART_TYPE,
        tier: 10,
        extraUpgrade: false,
        statSlots: [null, null, null],
        trickSlots: [null, null],
        spellSlotId: null,
      },
      artifactTraitId: data.traits[0].id,
      nether: { enabled: true, rarity: 0, traitIds: [data.traits[0].id, null, null], spellIds: [FIREBALL.id, null, null], extraGemSlots: 1, note: '' },
    });
    build.party[2] = slotWith(SMOKE.id, null, {
      gems: [{ spellId: FIREBALL.id, tier: 5, propertyIds: [null, null, null] }, { spellId: null, tier: 1, propertyIds: [null, null, null] }, { spellId: null, tier: 1, propertyIds: [null, null, null] }],
    });
    const html = render(createElement(TeamWorkspace, teamProps(build, { activeSlot: 2, activeTab: 'gems' })));
    expect(html).toContain('data-team-panel="gems"');
    expect(html).not.toContain('teamw-party');
    expect(html).not.toContain('data-team-slot=');
    expect((html.match(/wb-gear-panel/g) ?? []).length).toBe(1);
    expect(html).toContain('data-gear-panel="gems"');
    // Flattened: the top-level tab list is the only tablist; no inner Artifact/Nether/Gems/Notes tab bar.
    expect((html.match(/role="tablist"/g) ?? []).length).toBe(1);
    expect(html).not.toContain('data-gear-tab=');
    expect(html).toContain('Slot 03 · Smoke Devil');
    expect(html).toContain('Spell Gems');
    expect(html).toContain('Copy gear');
    expect(html).toContain('Paste gear');
    expect(html).toContain('wb-slot-menu-btn');
    expect(html).not.toContain('wb-row-more');
    expect(html).not.toContain('wb-gear-close');
  });

  it('Artifact category shows the chosen artifact trait with its canonical slot summary', () => {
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
    const html = render(createElement(TeamWorkspace, teamProps(build, { activeSlot: 0, activeTab: 'artifact' })));
    expect(html).toContain(trait.name);
    expect(html).toContain('data-gear-panel="artifact"');
    expect(html).not.toContain('Change on Sheet');
    expect(html).toContain('Trait: ' + trait.name);

    const editor = renderToStaticMarkup(createElement(ArtifactEditor, {
      slot: build.party[0]!, slotIndex: 0, data, index, patch: () => {}, openPicker: () => {}, openSources: () => {},
    }));
    expect(editor).not.toContain('Change on Sheet');
  });

  it('Spec & Perks tab embeds the in-page setup workspace without Recommended picks', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Spec Tab');
    build.specializationId = SPEC.id;
    const html = render(createElement(TeamWorkspace, teamProps(build, { activeTab: 'spec' })));
    expect(html).toContain('data-team-panel="spec"');
    expect(html).toContain('setup-body');
    expect(html).toContain('Spec &amp; Perks');
    expect(html).toContain('Max normal');
    expect(html).toContain('Include Ascension');
    expect(html).toContain('Clear');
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

  it('Team Relics subtitle does not repeat the god name already inside the relic title', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Relic Subtitle');
    build.specializationId = SPEC.id;
    const relic = data.relics[0]!;
    expect(relic.title.toLowerCase()).toContain(relic.god.toLowerCase());
    build.relics = [{ id: 'relic_plan_0', relicId: relic.id, bearer: 0, rank: 10 }];
    const html = render(createElement(TeamWorkspace, teamProps(build, { activeTab: 'relics' })));
    expect(html).toContain(`${relic.title}`);
    expect(html).not.toContain(`${relic.god} · ${relic.god}`);
    expect(html).not.toContain(`${relic.title} · ${relic.god}`);
    expect(html).toContain(`+${data.rules.relicRules.statBonusPerRankPct}% ${relic.statBonus}/rank`);
    // The bearer select already shows Slot NN — Name; no duplicate bearer line is rendered for valid bearers.
    expect(html).not.toContain('teamw-bearer-line');

    build.relics = [{ id: 'relic_plan_0', relicId: relic.id, bearer: 9, rank: 10 }];
    const invalidHtml = render(createElement(TeamWorkspace, teamProps(build, { activeTab: 'relics' })));
    expect(invalidHtml).toContain('teamw-bearer-line');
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
    expect(css).toMatch(/\.wb-team-panel \.teamw > \.teamw-panel\s*\{[^}]*overflow-y:\s*auto/);
    // Short viewports: the sheet scrolls the left column while the dock stays sticky/usable.
    expect(css).toMatch(/\.wb-sheet\s*\{[^}]*overflow-y:\s*auto/);
    expect(css).toMatch(/\.wb-dock\s*\{[^}]*position:\s*sticky/);
  });
});

