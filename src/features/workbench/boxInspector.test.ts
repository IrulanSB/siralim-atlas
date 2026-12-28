// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, PartySlot, ValidationIssue } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { createEmptyBuild, createEmptySlot } from '../../lib/build';
import { slotNoteKey, relicNoteKey, cardNoteKey, guildNoteKey } from '../../lib/itemNotes';
import { TeamWorkspace } from './TeamWorkspace';
import type { TeamWorkspaceProps } from './TeamWorkspace';
import { InspectorPanel } from './InspectorPanel';
import type { InspectorPanelProps } from './InspectorPanel';
import { BoxInspector, boxFocusHeader } from './BoxInspector';
import type { BoxFocus, BoxKind } from './types';
import type { SlotTools } from './SlotMore';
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
const HEALING = data.spells.find((s) => s.name === 'Healing') ?? data.spells[0]!;
const SPEC = data.specs.find((s) => s.name === 'Cleric') ?? data.specs[0]!;
const SPEC_PERK = data.perks.find((p) => p.specId === SPEC.id)!;
const ART_TYPE = data.rules.artifactTypes[0]!;
const ART_STAT = data.artifactMods.find((m) => m.category === 'stat')!;
const ART_TRICK = data.artifactMods.find((m) => m.category === 'trick')!;
const TRAIT_1 = data.traits[0]!;
const TRAIT_2 = data.traits[1]!;
const RELIC = data.relics.find((r) => r.name === 'Amalgam') ?? data.relics[0]!;
const CARD = data.cards[0]!;
const GUILD = data.reference.guilds[0]!;

function emptyTools(): SlotTools {
  const noop = () => {};
  return {
    clipboard: { slot: false, gear: false },
    clipboardLabel: null,
    copySlot: noop, pasteSlot: noop, duplicateSlot: noop, moveSlot: noop, swapSlots: noop, clearSlot: noop,
    copyGear: noop, pasteGear: noop, copyGearToSlot: noop, swapGear: noop, clearGear: noop,
    applyArtifactToEmpty: noop, resetGems: noop, duplicateGem: noop, resetGem: noop, removeGem: noop, removeExtraGems: noop,
  };
}

function richSlot(): PartySlot {
  return {
    ...createEmptySlot(3),
    creatureId: AEGIS.id,
    fusionId: SMOKE.id,
    artifactTraitId: TRAIT_1.id,
    artifact: {
      typeId: ART_TYPE.id,
      tier: 50,
      extraUpgrade: true,
      statSlots: [ART_STAT.id, null, null],
      trickSlots: [ART_TRICK.id, null],
      spellSlotId: FIREBALL.id,
    },
    nether: {
      enabled: true,
      rarity: 600,
      traitIds: [TRAIT_1.id, TRAIT_2.id, null],
      spellIds: [FIREBALL.id, HEALING.id, null],
      extraGemSlots: 4,
      note: '',
    },
    gems: [
      { spellId: FIREBALL.id, tier: 5, propertyIds: [null, null, null] },
      { spellId: HEALING.id, tier: 10, propertyIds: [null, null, null] },
      { spellId: null, tier: 1, propertyIds: [null, null, null] },
    ],
  };
}

function richBuild(): Build {
  const b = createEmptyBuild(data.meta.snapshot, 'Box Inspector Test');
  b.specializationId = SPEC.id;
  b.perkRanks = { [SPEC_PERK.id]: 2 };
  b.anointments = SPEC_PERK.anointmentEligible ? [SPEC_PERK.id] : [];
  b.party[0] = richSlot();
  b.relics = [{ id: 'relic_plan_0', relicId: RELIC.id, bearer: 0, rank: 50 }];
  b.cardTargets = { [CARD.id]: 2 };
  b.guildTargets = { [GUILD.id]: 12 };
  b.notes = 'Build notes strategy';
  b.itemNotes = {
    [slotNoteKey('slot', 0)]: 'Slot note text',
    [slotNoteKey('artifact', 0)]: 'Artifact note text',
    [slotNoteKey('nether', 0)]: 'Nether note text',
    [slotNoteKey('gems', 0)]: 'Gems note text',
    [relicNoteKey(RELIC.id)]: 'Relic note text',
    [cardNoteKey(CARD.id)]: 'Card note text',
    [guildNoteKey(GUILD.id)]: 'Guild note text',
  };
  b.macros = [
    {
      id: 'macro_triage',
      name: 'Healing Triage',
      lines: [
        { testGroupId: 'any-ally', conditionId: 'health-lt', conditionParam: '20', actionId: 'cast-on', actionParam: HEALING.id, actionTargetParam: 'that-creature' },
        { testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '20', actionId: 'attack', actionParam: 'random-enemy' },
      ],
    },
    {
      id: 'macro_watch',
      name: 'Trait Watch',
      lines: [
        { testGroupId: 'any-enemy', conditionId: 'has-trait', conditionParam: TRAIT_1.id, actionId: 'defend' },
      ],
    },
  ];
  return b;
}

function teamProps(build: Build, overrides: Partial<TeamWorkspaceProps> = {}): TeamWorkspaceProps {
  return {
    build, data, index, issues: [], onUpdate: () => {}, onOpenPicker: () => {}, openSources: () => {},
    onOpenChecks: () => {}, patchSlot: () => {}, tools: emptyTools(), activeSlot: 0, ...overrides,
  };
}

function stubAdvisorHook(count = 2): UseAdvisorReportResult {
  const counts = {
    total: count, fix: 0, improve: 0, verify: 0,
    byCategory: { fix: 0, improve: 0, verify: 0 },
    byConfidence: { rules: 0, modeled: 0, heuristic: 0, measured: 0 },
  };
  return {
    report: { items: [], counts, fingerprint: 'x' }, items: [], counts, totalCount: count,
    dismissed: [], dismiss: () => {}, restore: () => {}, clearDismissed: () => {},
  } as unknown as UseAdvisorReportResult;
}

function inspectorProps(build: Build, overrides: Partial<InspectorPanelProps> = {}): InspectorPanelProps {
  return {
    build, data, index, activeSlot: 0, activeTrait: 'innate', hoverTrait: null, tab: 'inspector',
    onTabChange: () => {}, onOpenPicker: () => {}, issues: [], slotIssues: [], onGoToIssue: () => {},
    sourceFocus: null, onClearFocus: () => {}, onOpenSources: () => {}, advisorCount: 2,
    advisorHook: stubAdvisorHook(2), onAdvisorApplyBuild: () => {}, onGoToSlot: () => {}, onGoToTeam: () => {},
    onOpenAdvisorPicker: () => {}, onOpenCoverage: () => {}, onOpenOptimizer: () => {}, onOpenNumbers: () => {},
    onUndo: () => {}, onChooseSpec: () => {}, hasSpec: true, ...overrides,
  };
}

function renderInspectorWithBox(build: Build, focus: BoxFocus, extra: Partial<InspectorPanelProps> = {}) {
  const boxDetail = createElement(BoxInspector, {
    build, data, index, boxFocus: focus, activeSlot: focus.slotIndex, issues: [], patchSlot: () => {},
    openPicker: () => {}, openSources: () => {}, onOpenChecks: () => {}, tools: emptyTools(),
    onUpdate: () => {}, onItemNoteChange: () => {}, onBuildNotesChange: () => {},
    onRunMax: () => {}, maxPulse: null, onFocusBox: () => {},
    onSetupConfirm: () => {}, onSetupSaveExit: () => {}, onSetupSkip: () => {},
  });
  return renderToStaticMarkup(createElement(MemoryRouter, null,
    createElement(InspectorPanel, inspectorProps(build, {
      boxFocus: focus,
      boxDetail,
      onExitBoxFocus: () => {},
      ...extra,
    }))));
}

describe('Grouped box grid summaries + inline notes', () => {
  it('shows compact Netherstone summary (rarity, counts, pips) with NO builder controls in the grid', () => {
    const build = richBuild();
    const html = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(TeamWorkspace, teamProps(build))));
    expect(html).toContain('data-box="nether"');
    expect(html).toContain('Rarity 600');
    expect(html).toContain('2 traits · 2 spells');
    expect(html).toContain(TRAIT_1.name);
    expect(html).toContain(FIREBALL.name);
    expect(html).toContain('4 / 8');
    expect(html).toContain('wb-pip is-on');
    // Compact summary only — the builder lives in Inspector.
    expect(html).not.toContain('Plan a Nether Stone');
    expect(html).not.toContain('Rarity budget');
    expect(html).not.toContain('Match rarity');
    expect(html).not.toContain('How Nether Stones work');
  });

  it('keeps grouped sections and every box inline note editable in the grid (no tab strip / accordions)', () => {
    const build = richBuild();
    const html = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(TeamWorkspace, teamProps(build))));
    expect(html).toContain('Creature &amp; Spec');
    expect(html).toContain('Loadout');
    expect(html).toContain('Build-wide');
    expect(html).not.toMatch(/role="tab"/);
    expect(html).not.toContain('<details');
    // Inline shared NoteFields with values from itemNotes.
    for (const note of [
      'Slot note text', 'Artifact note text', 'Nether note text', 'Gems note text',
      'Relic note text', 'Card note text', 'Guild note text', 'Build notes strategy',
    ]) {
      expect(html).toContain(note);
    }
    expect((html.match(/class="notefield/g) ?? []).length).toBeGreaterThanOrEqual(8);
    expect(html).toContain('aria-label="Relics — open in Inspector"');
    expect(html).toContain('aria-label="Netherstone — open in Inspector"');
    expect(html).toContain('aria-label="Artifact — open in Inspector"');
    expect(html).toContain('aria-label="Spell Gems — open in Inspector"');
    expect(html).toContain('aria-label="Cards — open in Inspector"');
    expect(html).toContain('aria-label="Guilds — open in Inspector"');
    expect(html).toContain('aria-label="Macros — open in Inspector"');
    expect(html).toContain('aria-label="Build notes — open in Inspector"');
    expect(html).toContain('aria-label="Spec &amp; Perks — open in Inspector"');
  });

  it('highlights the selected box and never renders the old flat category tab strip', () => {
    const build = richBuild();
    for (const box of ['spec', 'slot', 'artifact', 'nether', 'gems', 'relics', 'cards', 'guilds', 'macros', 'notes'] as BoxKind[]) {
      const html = renderToStaticMarkup(createElement(MemoryRouter, null,
        createElement(TeamWorkspace, teamProps(build, { selectedBox: { box, slotIndex: 0 } }))));
      expect(html).toContain(`data-selected-box="${box}"`);
      expect(html).toMatch(new RegExp(`wb-box is-${box} is-selected`));
      expect(html).not.toContain('teamw-tabs');
    }
  });
});

describe('Box → Inspector item-focus mapping', () => {
  const build = richBuild();

  it('keeps Inspector tabs and shows back-to-creature context for every box type', () => {
    const cases: { box: BoxKind; text: string[] }[] = [
      { box: 'spec', text: ['setup-body', 'Spec &amp; Perks', 'Max normal', 'Include Ascension'] },
      { box: 'slot', text: ['Slot note text', 'Slot 01 note', 'creature &amp; slot notes'] },
      { box: 'artifact', text: ['Artifact type', 'Artifact tier', 'Artifact note text', ART_STAT.name] },
      { box: 'nether', text: ['Nether Stone', 'Rarity budget', 'Trait 1', 'Spell 1', 'Extra Spell Gem slots', 'Nether note text'] },
      { box: 'gems', text: ['Spell Gems', 'All gems → T15', 'Manual slots', 'Gems note text', FIREBALL.name] },
      { box: 'relics', text: ['Relics', 'Add Relic', 'Max relic ranks', `${RELIC.name}`, 'Bearer', 'Relic note text'] },
      { box: 'cards', text: ['Cards', 'Add Card', 'Max to Tier III', CARD.family, 'Card note text'] },
      { box: 'guilds', text: ['Guilds', 'Max to 50', GUILD.name, 'Guild note text', 'Target 12'] },
      {
        box: 'macros',
        text: [
          'data-macros-detail', 'Planning reference — recreate these lines in the in-game Macro Editor', 'Atlas does not run macros',
          'In-game guide (5 pages, verbatim)', 'data-guide-page="introduction"', 'A macro is a set of instructions',
          'data-guide-page="using-a-macro"', 'Assign Macro',
          'Saved macros', '2 / 24 saved', 'Add macro', 'Healing Triage', 'Trait Watch',
          'data-macro-editor="macro_triage"', 'Edit Macro', '2 / 20 lines', 'Add Line', 'Copy Macro',
          'If any ally has &lt; 20% Health', `cast ${HEALING.name} on that creature`, 'attack a random enemy',
          'Not captured from the game (Unknown)',
        ],
      },
      { box: 'notes', text: ['Build notes', 'Build notes strategy', 'Item notes'] },
    ];
    for (const { box, text } of cases) {
      const html = renderInspectorWithBox(build, { box, slotIndex: 0 });
      for (const needle of text) {
        expect(html, `${box} should contain ${needle}`).toContain(needle);
      }
      expect(html).toContain('wb-insp-focus');
      expect(html).toContain(`data-box-focus="${box}"`);
      expect(html).toContain('wb-insp-back');
      expect(html).toContain('Back to Slot 01 · Aegis Angel creature');
      // Inspector · Advisor · Checks · Sources tabs stay available.
      expect(html).toContain('wb-tab-inspector');
      expect(html).toContain('wb-tab-advisor');
      expect(html).toContain('wb-tab-checks');
      expect(html).toContain('wb-tab-sources');
    }
  });

  it('Netherstone compact box opens the full visual builder with rarity frame, 3 trait/spell tiles, pips and note', () => {
    const html = renderInspectorWithBox(build, { box: 'nether', slotIndex: 0 });
    expect(html).toContain('class="wbn is-on"');
    expect(html).toContain('Nether Stone');
    expect(html).toContain('Rarity 600');
    expect(html).toContain('Rarity budget');
    expect(html).toContain('Match rarity');
    expect(html).toContain('Trait 1');
    expect(html).toContain('Trait 2');
    expect(html).toContain('Trait 3');
    expect(html).toContain('Choose trait');
    expect(html).toContain('Spell 1');
    expect(html).toContain('Spell 2');
    expect(html).toContain('Spell 3');
    expect(html).toContain('Choose spell');
    expect(html).toContain('Extra Spell Gem slots');
    expect(html).toContain('4 / 8');
    expect(html).toContain('Extra gem slots → 8');
    expect(html).toContain('Netherstone note');
    expect(html).toContain('Nether note text');
    expect(html).toContain('How Nether Stones work');
    // All existing Nether editing controls remain available.
    expect(html).toContain('Plan a Nether Stone');
    expect(html).toContain('Change trait');
    expect(html).toContain('Change spell');
    expect(html).toContain('Sources');
  });

  it('Netherstone builder shows the disabled blueprint idle state and rules when off', () => {
    const off = richBuild();
    off.party[0].nether = { ...off.party[0].nether, enabled: false };
    const html = renderInspectorWithBox(off, { box: 'nether', slotIndex: 0 });
    expect(html).toContain('Plan a Nether Stone');
    expect(html).toContain('Blueprint off');
    expect(html).toContain('OFF');
    expect(html).toContain('How Nether Stones work');
    expect(html).not.toContain('Rarity budget');
  });

  it('Relics detail keeps bearer assignment clear and flags invalid bearers; rail picker button is present', () => {
    const html = renderInspectorWithBox(build, { box: 'relics', slotIndex: 0 });
    expect(html).toContain('Add Relic');
    expect(html).toContain('data-relic-plan="relic_plan_0"');
    expect(html).toContain(`aria-label="${RELIC.name} bearer"`);
    expect(html).toContain(`Slot 01 — ${AEGIS.name}`);
    expect(html).toContain('Unattuned — no bearer');
    expect(html).toContain('Rank 50');
    expect(html).toContain('Relic note text');
    // Relic subtitle avoids repeating the god name.
    expect(html).not.toContain(`${RELIC.god} · ${RELIC.god}`);
    expect(html).not.toContain(`${RELIC.title} · ${RELIC.god}`);
    expect(html).toContain(`+${data.rules.relicRules.statBonusPerRankPct}% ${RELIC.statBonus}/rank`);

    const invalid = richBuild();
    invalid.relics[0].bearer = 9;
    const invalidHtml = renderInspectorWithBox(invalid, { box: 'relics', slotIndex: 0 });
    expect(invalidHtml).toContain('Invalid slot (9)');
    expect(invalidHtml).toContain('teamw-bearer-line');
  });

  it('boxFocusHeader labels each box with slot context and a back-to-creature action', () => {
    for (const box of ['slot', 'artifact', 'nether', 'gems', 'relics', 'cards', 'guilds', 'macros', 'notes', 'spec'] as BoxKind[]) {
      const header = boxFocusHeader({ box, slotIndex: 0 }, build, index);
      expect(header.kicker.toLowerCase()).toContain(box === 'nether' ? 'netherstone' : box === 'slot' ? 'slot note' : box === 'notes' ? 'build notes' : box);
      expect(header.backLabel).toBe('Back to Slot 01 · Aegis Angel creature');
    }
  });
});

describe('Macros box + builder surface', () => {
  it('shows saved macro names, line counts and first-line previews in the grid box', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(TeamWorkspace, teamProps(richBuild(), { selectedBox: { box: 'macros', slotIndex: 0 } }))));
    expect(html).toContain('data-box="macros"');
    expect(html).toContain('wb-box is-macros is-selected');
    expect(html).toContain('2 saved');
    expect(html).toContain('2 macros saved');
    expect(html).toContain('Healing Triage');
    expect(html).toContain('Trait Watch');
    expect(html).toContain(`2 / 20 lines · If any ally has &lt; 20% Health, cast ${HEALING.name} on that creature`);
    expect(html).toContain(`1 / 20 lines · If any enemy trait: ${TRAIT_1.name}, defend`);
    expect(html).toContain('aria-label="Add macro — start a new macro in the Inspector"');
    const watchHtml = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(TeamWorkspace, teamProps(richBuild(), { selectedBox: { box: 'macros', slotIndex: 0 } }))));
    expect(watchHtml).toContain('Trait Watch');
    expect(html).toContain('Build-wide');
    expect(html).toContain('5 boxes');
    expect(html).toContain('Relics · Cards · Guilds · Macros · Build notes');
    // Planning reference only: compact summary, no editor fields inside the grid box.
    expect(html).not.toContain('data-macros-detail');
    expect(html).not.toContain('In-game guide (5 pages');
  });

  it('shows the empty Macros box state when a build has no macros', () => {
    const build = richBuild();
    delete build.macros;
    const html = renderToStaticMarkup(createElement(MemoryRouter, null,
      createElement(TeamWorkspace, teamProps(build, { selectedBox: { box: 'macros', slotIndex: 0 } }))));
    expect(html).toContain('No macros saved');
    expect(html).toContain('0 saved');
    expect(html).toContain('Add macro');
  });

  it('renders the builder with 20-line cap hints, incomplete-line guidance and no native title tooltips', () => {
    const build = richBuild();
    build.macros = [
      {
        id: 'macro_full',
        name: 'Full Macro',
        lines: Array.from({ length: 20 }, () => ({
          testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '20', actionId: 'attack', actionParam: 'random-enemy',
        })),
      },
      {
        id: 'macro_draft',
        name: 'Draft Macro',
        lines: [{ testGroupId: 'ally', conditionId: 'has-buff', actionId: 'cast-on' }],
      },
    ];
    const fullHtml = renderInspectorWithBox(build, { box: 'macros', slotIndex: 0, itemId: 'macro_full' });
    expect(fullHtml).toContain('20 / 20 lines');
    expect(fullHtml).toContain('data-macro-line="19"');
    // Add Line is disabled at 20 lines and the captured game message is shown.
    expect(fullHtml).toContain('This macro already has the maximum number of lines.');
    expect(fullHtml).toMatch(/aria-label="Add Line to this macro"[^>]*disabled|disabled[^>]*aria-label="Add Line to this macro"/);

    const draftHtml = renderInspectorWithBox(build, { box: 'macros', slotIndex: 0, itemId: 'macro_draft' });
    expect(draftHtml).toContain('data-macro-editor="macro_draft"');
    expect(draftHtml).toContain('1 / 20 lines');
    expect(draftHtml).toContain('If ally ({1}) has {1}, cast {1} on {2}');
    expect(draftHtml).toContain('Needs {1}, {2} to match the in-game wording.');
    expect(draftHtml).toContain('wbm-guide-page');
    expect((draftHtml.match(/data-guide-page=/g) ?? []).length).toBe(5);
    expect(draftHtml).not.toMatch(/\stitle="/);
  });
});

describe('BoxInspector notes write through shared props', () => {
  it('renders note fields for Build notes and all item boxes with shared NoteField markup', () => {
    const html = renderInspectorWithBox(richBuild(), { box: 'artifact', slotIndex: 0 });
    expect(html).toContain('notefield');
    expect(html).toContain('Artifact note');
    expect(html).toContain('Artifact note text');
  });
});
