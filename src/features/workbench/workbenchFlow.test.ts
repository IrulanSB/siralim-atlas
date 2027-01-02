// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, PartySlot, Perk, SourceClaim, Spec, ValidationIssue } from '../../lib/types';
import { buildIndexes } from '../../lib/data';
import { createEmptyBuild, createEmptySlot, effectiveBaseStats, validateBuild } from '../../lib/build';
import { recordBuildEdit, redoBuildHistory, undoBuildHistory } from '../../lib/buildHistory';
import { createFusionDraft, fusionPreview } from '../../lib/fusionPlan';
import { buildCreatureSearchIndex } from '../../lib/pickerUtils';
import { slotNoteKey, relicNoteKey, cardNoteKey, guildNoteKey } from '../../lib/itemNotes';
import {
  WORKBENCH_SHORTCUTS, applyPartyReorder, buildFusionRedirectTarget, matchWorkbenchShortcut, parseSlotParam,
  pickerContextTitle, pickerKickerLabel, reorderPartySlots, shortcutKeysLabel, slotFromSearch, specChooserFlow,
  swapTraitSlots, type TraitSwapLookup,
} from './workbenchHelpers';
import { claimsSourceLabel, buildSlotSourceEntries } from './sources';
import { SourcesBlock } from '../../components/SourceCard';
import { SourceChip } from './Card';
import {
  addDraftAnointment, anointmentChoices, applySetupDraft, applySignatureCreature, cacheSetupDraft,
  clearCachedSetupDraft, clearDraftPerks, createSetupDraft, draftPerkRank, draftToBuild, fillDraftPerks, filterAnointmentGroups,
  isAnointmentEligiblePerk, lowerDraftAnointmentsToCap, readCachedSetupDraft, removeDraftAnointment,
  resolveDraftAnointments, setDraftPerkRank, setupAnointmentCap, setupDraftChanged, setupPerkPoints,
  signatureCreatureForSpec, signatureCreatureNotice, switchDraftSpec, toggleDraftAnointment,
} from './setupHelpers';
import {
  DEFAULT_SPEC_FILTER, SPEC_FILTERS, filterSpecs, perkCostLabel, sortSpecsForChooser, specAbbr, specCategory,
  specFilterCounts, specIsAdvanced, specMatchesFilter, specMatchesQuery, specMeta, specMetaSlugs, specPerksFor,
  specSearchHaystack, specTags,
} from './specChooserHelpers';
import { Roster, rosterArtifactPlanned, rosterBadgeKinds } from './Roster';
import {
  PERSONALITY_GLOSSARY_HREF, PERSONALITY_PICKER_INITIAL, PersonalityPicker, personalityMatrixCells,
  personalityPickerReducer, personalityPreviewText,
} from './PersonalityPicker';
import { formulaCodexHref } from '../../lib/formulaCodex';
import {
  CHECK_ROLL_MS, CHUTE_TOTAL_MS, RAIL_GLIDE_MS, STAT_COUNT_MS, STAT_FLASH_MS, TRAIT_COLLAPSE_MS, TRAIT_STAMP_MS,
  classRailColors, countUpValue, railStyle, shouldAnimateSwap, shouldCountUp,
} from './motionPack';
import { buildPeekCardModel } from './peekModel';
import { SlotMore } from './SlotMore';
import type { SlotTools } from './SlotMore';
import { NetherEditor } from './NetherEditor';
import { ArtifactEditor } from './ArtifactEditor';
import { GemEditor } from './GemEditor';
import {
  GemPropertyCombobox, filterGemPropertyGroups, gemPropertyCapacityHint, gemPropertyChoices, nextOpenPropertySlot,
} from './GemPropertyCombobox';
import { TeamWorkspace } from './TeamWorkspace';
import type { TeamWorkspaceProps } from './TeamWorkspace';
import { describePicker } from './pickerConfig';
import { buildPickerItemSets } from './pickerItems';
import { DockPicker } from './DockPicker';
import { InspectorPanel } from './InspectorPanel';
import type { InspectorPanelProps } from './InspectorPanel';
import { ChecksBody } from './ChecksBody';
import type { UseAdvisorReportResult } from './AdvisorPanel';
import { BoxInspector, boxFocusHeader } from './BoxInspector';
import type { BoxFocus, BoxKind } from './types';
import { FusionCandidatePreview } from './FusionCandidatePreview';
import { AnointmentCombobox, SetupWorkspace, saveSetupDraft } from './SetupWorkspace';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';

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
const FIREBALL = data.spells.find((s) => s.name === 'Fireball')!;
const HEALING = data.spells.find((s) => s.name === 'Healing') ?? data.spells[0]!;
const SPEC = data.specs.find((s) => s.name === 'Royal') ?? data.specs[0]!;
const CLERIC = data.specs.find((s) => s.name === 'Cleric') ?? data.specs[0]!;
const SPEC_PERK = data.perks.find((p) => p.specId === CLERIC.id)!;
const ART_TYPE = data.rules.artifactTypes[0]!;
const ART_STAT = data.artifactMods.find((m) => m.category === 'stat')!;
const ART_TRICK = data.artifactMods.find((m) => m.category === 'trick')!;
const TRAIT_1 = data.traits[0]!;
const TRAIT_2 = data.traits[1]!;
const RELIC = data.relics.find((r) => r.name === 'Amalgam') ?? data.relics[0]!;
const ARBITER = data.relics.find((r) => r.name === 'Arbiter') ?? data.relics[0]!;
const CARD = data.cards[0]!;
const GUILD = data.reference.guilds[0]!;
const AEGIS_TRAIT = index.traitById.get(AEGIS.traitId)!;
const SMOKE_TRAIT = index.traitById.get(SMOKE.traitId)!;

function emptyTools(): SlotTools {
  const noop = () => {};
  return {
    clipboard: { slot: false, gear: false }, clipboardLabel: null,
    copySlot: noop, pasteSlot: noop, duplicateSlot: noop, moveSlot: noop, swapSlots: noop, clearSlot: noop,
    copyGear: noop, pasteGear: noop, copyGearToSlot: noop, swapGear: noop, clearGear: noop,
    applyArtifactToEmpty: noop, resetGems: noop, duplicateGem: noop, resetGem: noop, removeGem: noop, removeExtraGems: noop,
  };
}

function slotWith(creatureId: string | null, fusionId: string | null = null, patch: Partial<PartySlot> = {}): PartySlot {
  return { ...createEmptySlot(3), creatureId, fusionId, ...patch };
}

const render = (node: ReturnType<typeof createElement>) => renderToStaticMarkup(createElement(MemoryRouter, null, node));
const inRouter = (node: ReturnType<typeof createElement>) => node; // render() supplies the MemoryRouter

function teamProps(build: Build, overrides: Partial<TeamWorkspaceProps> = {}): TeamWorkspaceProps {
  return {
    build, data, index, issues: [], onUpdate: () => {}, onOpenPicker: () => {},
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

function inspectorProps(overrides: Partial<InspectorPanelProps> = {}): InspectorPanelProps {
  const build = createEmptyBuild(data.meta.snapshot, 'Inspector Test');
  build.party[0] = slotWith(AEGIS.id, SMOKE.id);
  return {
    build, data, index, activeSlot: 0, activeTrait: 'innate', hoverTrait: null, tab: 'inspector',
    onTabChange: () => {}, onOpenPicker: () => {}, issues: [], slotIssues: [], onGoToIssue: () => {},
    advisorCount: 2,
    advisorHook: stubAdvisorHook(2), onAdvisorApplyBuild: () => {}, onGoToSlot: () => {}, onGoToTeam: () => {},
    onOpenAdvisorPicker: () => {}, onOpenCoverage: () => {}, onOpenOptimizer: () => {}, onOpenNumbers: () => {},
    onUndo: () => {}, onChooseSpec: () => {}, hasSpec: true, ...overrides,
  };
}

function richSlot(): PartySlot {
  return {
    ...createEmptySlot(3),
    creatureId: AEGIS.id, fusionId: SMOKE.id, artifactTraitId: TRAIT_1.id,
    artifact: {
      typeId: ART_TYPE.id, tier: 50, extraUpgrade: true,
      statSlots: [ART_STAT.id, null, null], trickSlots: [ART_TRICK.id, null], spellSlotId: FIREBALL.id,
    },
    nether: {
      enabled: true, rarity: 600, traitIds: [TRAIT_1.id, TRAIT_2.id, null], spellIds: [FIREBALL.id, HEALING.id, null],
      extraGemSlots: 4, note: '',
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
  b.specializationId = CLERIC.id;
  b.perkRanks = { [SPEC_PERK.id]: 2 };
  b.anointments = SPEC_PERK.anointmentEligible ? [SPEC_PERK.id] : [];
  b.party[0] = richSlot();
  b.relics = [{ id: 'relic_plan_0', relicId: RELIC.id, bearer: 0, rank: 50 }];
  b.cardTargets = { [CARD.id]: 2 };
  b.guildTargets = { [GUILD.id]: 12 };
  b.notes = 'Build notes strategy';
  b.itemNotes = {
    [slotNoteKey('slot', 0)]: 'Slot note text', [slotNoteKey('artifact', 0)]: 'Artifact note text',
    [slotNoteKey('nether', 0)]: 'Nether note text', [slotNoteKey('gems', 0)]: 'Gems note text',
    [relicNoteKey(RELIC.id)]: 'Relic note text', [cardNoteKey(CARD.id)]: 'Card note text', [guildNoteKey(GUILD.id)]: 'Guild note text',
  };
  b.macros = [
    {
      id: 'macro_triage', name: 'Healing Triage',
      lines: [
        { testGroupId: 'any-ally', conditionId: 'health-lt', conditionParam: '20', actionId: 'cast-on', actionParam: HEALING.id, actionTargetParam: 'that-creature' },
        { testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '20', actionId: 'attack', actionParam: 'random-enemy' },
      ],
    },
    {
      id: 'macro_watch', name: 'Trait Watch',
      lines: [{ testGroupId: 'any-enemy', conditionId: 'has-trait', conditionParam: TRAIT_1.id, actionId: 'defend' }],
    },
  ];
  return b;
}

function renderInspectorWithBox(build: Build, focus: BoxFocus, extra: Partial<InspectorPanelProps> = {}) {
  const boxDetail = createElement(BoxInspector, {
    build, data, index, boxFocus: focus, activeSlot: focus.slotIndex, issues: [], patchSlot: () => {},
    openPicker: () => {}, onOpenChecks: () => {}, tools: emptyTools(),
    onUpdate: () => {}, onItemNoteChange: () => {}, onBuildNotesChange: () => {},
    onRunMax: () => {}, maxPulse: null, onFocusBox: () => {},
    onSetupConfirm: () => {}, onSetupSaveExit: () => {}, onSetupSkip: () => {},
  });
  return render(inRouter(createElement(InspectorPanel, inspectorProps({ build, boxFocus: focus, boxDetail, onExitBoxFocus: () => {}, ...extra }))));
}

/* ============================== pure helpers ============================== */

function keyEvent(patch: Partial<Parameters<typeof matchWorkbenchShortcut>[0]>) {
  return { key: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...patch };
}

describe('workbench helpers', () => {
  it('maps shortcuts, ignores unknown/composing/prevented events and exposes labels', () => {
    const mapping: Array<[Parameters<typeof matchWorkbenchShortcut>[0], string]> = [
      [keyEvent({ key: 'ArrowLeft', altKey: true }), 'prev-slot'],
      [keyEvent({ key: 'ArrowRight', altKey: true }), 'next-slot'],
      [keyEvent({ key: '[' }), 'prev-slot'],
      [keyEvent({ key: ']' }), 'next-slot'],
      [keyEvent({ key: 'c', altKey: true }), 'copy-gear'],
      [keyEvent({ key: 'v', code: 'KeyV', altKey: true }), 'paste-gear'],
      [keyEvent({ key: 'ç', code: 'KeyC', altKey: true }), 'copy-gear'],
      [keyEvent({ key: '√', code: 'KeyV', altKey: true }), 'paste-gear'],
      [keyEvent({ key: 'z', ctrlKey: true }), 'undo'],
      [keyEvent({ key: 'z', metaKey: true }), 'undo'],
      [keyEvent({ key: 'z', ctrlKey: true, shiftKey: true }), 'redo'],
      [keyEvent({ key: 'y', ctrlKey: true }), 'redo'],
      [keyEvent({ key: 'y', metaKey: true }), 'redo'],
    ];
    for (const [evt, expected] of mapping) expect(matchWorkbenchShortcut(evt), JSON.stringify(evt)).toBe(expected);
    for (const evt of [
      keyEvent({ key: 'x', ctrlKey: true }), keyEvent({ key: 'ArrowLeft' }), keyEvent({ key: 'ArrowLeft', altKey: true, shiftKey: true }),
      keyEvent({ key: 'c', ctrlKey: true, altKey: true }), keyEvent({ key: 'z' }),
      keyEvent({ key: 'z', ctrlKey: true, isComposing: true }), keyEvent({ key: 'z', ctrlKey: true, defaultPrevented: true }),
      keyEvent({ key: 'z', ctrlKey: true, repeat: true }), keyEvent({ key: 'c', altKey: true, repeat: true }),
      keyEvent({ key: '?', shiftKey: true }), keyEvent({ key: 'y', ctrlKey: true, shiftKey: true }),
      keyEvent({ key: 'c', code: 'KeyC', altKey: true, shiftKey: true }),
    ]) {
      expect(matchWorkbenchShortcut(evt), JSON.stringify(evt)).toBeNull();
    }
    expect(WORKBENCH_SHORTCUTS.map((s) => s.id)).toEqual(['prev-slot', 'next-slot', 'copy-gear', 'paste-gear', 'undo', 'redo']);
    expect(shortcutKeysLabel('copy-gear')).toBe('Alt+C');
    expect(shortcutKeysLabel('prev-slot')).toContain('[');
    expect(shortcutKeysLabel('redo')).toBe('Ctrl/⌘+Shift+Z or Ctrl/⌘+Y');
  });

  it('reorders party slots keeping ids and carrying relic bearers', () => {
    const party = ['A', 'B', 'C', 'D'].map((name, i) => ({ ...createEmptySlot(3), id: `slot_${i}`, notes: name }));
    const forward = reorderPartySlots(party, 0, 2);
    expect(forward.party.map((s) => s.notes)).toEqual(['B', 'C', 'A', 'D']);
    expect(forward.party.map((s) => s.id)).toEqual(['slot_0', 'slot_1', 'slot_2', 'slot_3']);
    expect(forward.indexMap).toEqual([2, 0, 1, 3]);
    const back = reorderPartySlots(party, 3, 1);
    expect(back.party.map((s) => s.notes)).toEqual(['A', 'D', 'B', 'C']);
    expect(back.indexMap).toEqual([0, 2, 3, 1]);
    const same = reorderPartySlots(party, 1, 1);
    expect(same.party).toBe(party);
    expect(same.indexMap).toEqual([0, 1, 2, 3]);
    expect(reorderPartySlots([], 0, 1).party).toEqual([]);

    const build: Build = { ...createEmptyBuild('snap', 'Reorder'), party };
    build.relics = [
      { id: 'r1', relicId: 'relic:a', bearer: 0, rank: 10 },
      { id: 'r2', relicId: 'relic:b', bearer: 2, rank: 10 },
      { id: 'r3', relicId: 'relic:c', bearer: null, rank: 10 },
    ];
    const next = applyPartyReorder(build, 0, 2);
    expect(next.party.map((s) => s.notes)).toEqual(['B', 'C', 'A', 'D']);
    expect(next.relics.map((r) => r.bearer)).toEqual([2, 1, null]);
    expect(applyPartyReorder(build, 2, 2)).toBe(build);
  });

  it('labels picker context, summarizes source claims, redirects legacy fusion and parses slot params', () => {
    const claim = (evidence: string, confidence: SourceClaim['confidence'] = 'verified'): SourceClaim =>
      ({ kind: 'realm', label: 'Test', evidence, confidence });
    expect(claimsSourceLabel([])).toBe('Unknown');
    expect(claimsSourceLabel([claim('game-files')])).toBe('Game');
    expect(claimsSourceLabel([claim('wiki')])).toBe('Wiki');
    expect(claimsSourceLabel([claim('game-files'), claim('wiki')])).toBe('Game + Wiki');
    expect(claimsSourceLabel([claim('none', 'unknown')])).toBe('Unknown');
    expect(claimsSourceLabel([claim('none', 'verified')])).toBe('Game');

    expect(pickerContextTitle({ kind: 'creature', slotIndex: 0 })).toBe('Slot 01 · Choose creature');
    expect(pickerContextTitle({ kind: 'creature', slotIndex: 0 }, { creatureName: 'Animatus' })).toBe('Slot 01 · Replace Animatus');
    expect(pickerContextTitle({ kind: 'fusion', slotIndex: 0 }, { primaryName: 'Animatus' })).toBe('Fusion partner for Animatus');
    expect(pickerContextTitle({ kind: 'fusion', slotIndex: 1 })).toBe('Slot 02 · Fusion partner');
    expect(pickerContextTitle({ kind: 'artifactTrait', slotIndex: 0 })).toBe('Slot 01 · Artifact trait');
    expect(pickerContextTitle({ kind: 'gemSpell', slotIndex: 1, gemIndex: 0 })).toBe('Slot 02 · Gem 1 spell');
    expect(pickerContextTitle({ kind: 'gemProp', slotIndex: 0, gemIndex: 1, propIndex: 2 })).toBe('Slot 01 · Gem 2 property 3');
    expect(pickerContextTitle({ kind: 'stat', slotIndex: 0, index: 0 })).toBe('Slot 01 · Stat slot I');
    expect(pickerContextTitle({ kind: 'trick', slotIndex: 0, index: 1 })).toBe('Slot 01 · Trick slot II');
    expect(pickerContextTitle({ kind: 'netherTrait', slotIndex: 2, index: 1 })).toBe('Slot 03 · Nether trait 2');
    expect(pickerContextTitle({ kind: 'netherSpell', slotIndex: 2, index: 0 })).toBe('Slot 03 · Nether spell 1');
    expect(pickerContextTitle({ kind: 'teamRelic', slotIndex: 0 })).toBe('Add Relic');
    expect(pickerContextTitle({ kind: 'teamRelic', slotIndex: 0, planId: 'p1' })).toBe('Change Relic');
    expect(pickerContextTitle({ kind: 'teamCard', slotIndex: 0 })).toBe('Add Card');
    for (const kind of ['creature', 'fusion', 'artifactTrait', 'artifactSpell'] as const) {
      const title = pickerContextTitle({ kind, slotIndex: 0 }, { creatureName: 'X', primaryName: 'X' }).toLowerCase();
      expect(title).not.toContain('current');
      expect(title).not.toContain('needs creature');
    }
    expect(pickerKickerLabel({ kind: 'creature', slotIndex: 0 })).toBe('Creature');
    expect(pickerKickerLabel({ kind: 'fusion', slotIndex: 0 })).toBe('Fusion partner');
    expect(pickerKickerLabel({ kind: 'artifactTrait', slotIndex: 2 })).toBe('Artifact trait');
    expect(pickerKickerLabel({ kind: 'teamRelic', slotIndex: 0 })).toBe('Relic');
    expect(pickerKickerLabel({ kind: 'teamCard', slotIndex: 0 })).toBe('Card set');
    expect(pickerKickerLabel({ kind: 'creature', slotIndex: 0 })).not.toContain('Integrated');

    expect(buildFusionRedirectTarget('b1', '?slot=3')).toBe('/build/b1?slot=3');
    expect(buildFusionRedirectTarget('b1', '')).toBe('/build/b1');
    expect(buildFusionRedirectTarget('b1', '?slot=abc')).toBe('/build/b1');
    expect(buildFusionRedirectTarget('b1', '?slot=0')).toBe('/build/b1');
    expect(parseSlotParam('')).toBeNull();
    expect(parseSlotParam('?slot=1')).toBe(0);
    expect(parseSlotParam('?slot=6')).toBe(5);
    expect(parseSlotParam('?slot=99')).toBe(5);
    expect(parseSlotParam('?slot=abc')).toBeNull();
    expect(parseSlotParam('?slot=0')).toBeNull();
    expect(slotFromSearch('?slot=2')).toBe(1);
    expect(specChooserFlow(true)).toEqual({ openSheet: true, selectSlot: 0, openCreaturePicker: true });
    expect(specChooserFlow(false)).toEqual({ openSheet: false, selectSlot: null, openCreaturePicker: false });
  });
});

describe('trait drag/drop swap validation', () => {
  function traitSlot(id: string, patch: Partial<PartySlot> = {}): PartySlot {
    return { ...createEmptySlot(3), id, ...patch };
  }
  function buildWith(...party: PartySlot[]): Build {
    return { ...createEmptyBuild('snap', 'Trait swap'), party };
  }
  function lookupFor(creatures: Record<string, string>, names: Record<string, string> = {}): TraitSwapLookup {
    const entries = Object.entries(creatures);
    return {
      traitOfCreature: (cid) => creatures[cid] ?? null,
      creaturesWithTrait: (tid) => entries.filter(([, t]) => t === tid).map(([cid]) => cid),
      hasTrait: (tid) => !tid.startsWith('missing:'),
      traitName: (tid) => names[tid] ?? tid,
    };
  }

  it('swaps/moves artifact traits immutably and allows planning tier locks while relaying validation errors', () => {
    const lookup = lookupFor({ 'c:a': 't:a', 'c:fa': 't:fa', 'c:b': 't:b', 'c:c': 't:c' });
    const build = buildWith(
      traitSlot('a', { creatureId: 'c:a', fusionId: 'c:fa', artifactTraitId: 't:one' }),
      traitSlot('b', { creatureId: 'c:b', artifactTraitId: 't:two' }),
      traitSlot('c', { creatureId: 'c:c' }),
    );
    const swap = swapTraitSlots(build, { slotIndex: 0, kind: 'artifact' }, { slotIndex: 1, kind: 'artifact' }, lookup);
    expect(swap.changed).toBe(true);
    expect(swap.build.party[0].artifactTraitId).toBe('t:two');
    expect(swap.build.party[1].artifactTraitId).toBe('t:one');
    expect(swap.build.party[0].creatureId).toBe('c:a');
    expect(swap.message).toContain('Swapped Artifact traits');
    expect(build.party[0].artifactTraitId).toBe('t:one');
    const move = swapTraitSlots(build, { slotIndex: 0, kind: 'artifact' }, { slotIndex: 2, kind: 'artifact' }, lookup);
    expect(move.changed).toBe(true);
    expect(move.build.party[0].artifactTraitId).toBeNull();
    expect(move.build.party[2].artifactTraitId).toBe('t:one');
    expect(move.message).toContain('Moved the Artifact trait');

    const planLookup = lookupFor({ 'c:a': 't:x', 'c:b': 't:y' });
    planLookup.validateBuild = (candidate) => (
      candidate.party[1].artifactTraitId === 't:b' && candidate.party[1].artifact.tier === 1
        ? [{ id: 'slot-2-artifact-trait-locked', message: 'Slot 2: locked' }] : []
    );
    const planBuild = buildWith(traitSlot('a', { creatureId: 'c:a', artifactTraitId: 't:b' }), traitSlot('b', { creatureId: 'c:b' }));
    expect(swapTraitSlots(planBuild, { slotIndex: 0, kind: 'artifact' }, { slotIndex: 1, kind: 'artifact' }, planLookup).changed).toBe(true);
    planLookup.validateBuild = (candidate) => (
      candidate.party[1].artifactTraitId === 't:b' ? [{ id: 'slot-2-fusion-self', message: 'Slot 2: a creature cannot be fused with itself.' }] : []
    );
    const blocked = swapTraitSlots(planBuild, { slotIndex: 0, kind: 'artifact' }, { slotIndex: 1, kind: 'artifact' }, planLookup);
    expect(blocked.changed).toBe(false);
    expect(blocked.rejected).toBe(true);
    expect(blocked.message).toContain('cannot be fused with itself');
  });

  it('swaps innate/fused across slots and within a slot, moves into empty slots and rejects orphans', () => {
    const lookup = lookupFor({ 'c:a': 't:x', 'c:b': 't:b', 'c:f': 't:y' });
    const cross = swapTraitSlots(
      buildWith(traitSlot('a', { creatureId: 'c:a' }), traitSlot('b', { creatureId: 'c:b', fusionId: 'c:f' })),
      { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'fused' }, lookup,
    );
    expect(cross.changed).toBe(true);
    expect(cross.build.party[0].creatureId).toBe('c:f');
    expect(cross.build.party[0].fusionId).toBeNull();
    expect(cross.build.party[1].creatureId).toBe('c:b');
    expect(cross.build.party[1].fusionId).toBe('c:a');
    expect(cross.message).toBe('Swapped t:x (Slot 01 innate) with t:y (Slot 02 fused).');

    const same = swapTraitSlots(
      buildWith(traitSlot('a', { creatureId: 'c:a', fusionId: 'c:f' })),
      { slotIndex: 0, kind: 'innate' }, { slotIndex: 0, kind: 'fused' }, lookup,
    );
    expect(same.changed).toBe(true);
    expect(same.build.party[0].creatureId).toBe('c:f');
    expect(same.build.party[0].fusionId).toBe('c:a');
    expect(same.message).toContain('in Slot 01');

    const moved = swapTraitSlots(
      buildWith(traitSlot('a', { creatureId: 'c:a' }), traitSlot('b', { creatureId: 'c:b' })),
      { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'fused' }, lookup,
    );
    expect(moved.changed).toBe(true);
    expect(moved.build.party[0].creatureId).toBeNull();
    expect(moved.build.party[1].fusionId).toBe('c:a');
    expect(moved.message).toContain('Moved t:x from Slot 01 innate to Slot 02 fused');

    const orphan = swapTraitSlots(
      buildWith(traitSlot('a', { creatureId: 'c:a', fusionId: 'c:f' }), traitSlot('b', { creatureId: 'c:b' })),
      { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'fused' }, lookup,
    );
    expect(orphan.changed).toBe(false);
    expect(orphan.rejected).toBe(true);
    expect(orphan.message).toMatch(/fusion partner/i);
  });

  it('checks artifact carriers, class/fusion swaps, self-fusion and keeps party row order', () => {
    const carrierLookup = lookupFor({ 'c:a': 't:x', 'c:b': 't:b', 'c:y': 't:y' });
    const withCarrier = buildWith(
      traitSlot('a', { creatureId: 'c:a' }),
      traitSlot('b', { creatureId: 'c:b', artifactTraitId: 't:y' }),
      traitSlot('c', { creatureId: 'c:a', artifactTraitId: 'missing:t' }),
    );
    const swapped = swapTraitSlots(withCarrier, { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'artifact' }, carrierLookup);
    expect(swapped.changed).toBe(true);
    expect(swapped.build.party[0].creatureId).toBe('c:y');
    expect(swapped.build.party[1].artifactTraitId).toBe('t:x');

    const noCarrier = buildWith(traitSlot('a', { creatureId: 'c:a', artifactTraitId: 't:material' }), traitSlot('b', { creatureId: 'c:b' }));
    const rejected = swapTraitSlots(noCarrier, { slotIndex: 0, kind: 'artifact' }, { slotIndex: 1, kind: 'innate' }, carrierLookup);
    expect(rejected.changed).toBe(false);
    expect(rejected.rejected).toBe(true);
    expect(rejected.build).toBe(noCarrier);
    expect(rejected.message).toMatch(/No creature in this data snapshot has t:material/);
    const unknown = swapTraitSlots(
      buildWith(traitSlot('a', { creatureId: 'c:a', artifactTraitId: 'missing:t' }), traitSlot('b', { creatureId: 'c:b' })),
      { slotIndex: 0, kind: 'artifact' }, { slotIndex: 1, kind: 'artifact' }, carrierLookup,
    );
    expect(unknown.rejected).toBe(true);
    expect(unknown.message).toMatch(/not in this data snapshot/);

    const classLookup = lookupFor({ 'c:a': 't:a', 'c:b': 't:b', 'c:x': 't:x', 'c:y': 't:y', 'c:fa': 't:fa', 'c:fb': 't:fb', 'c:c': 't:c' });
    const selfFuse = buildWith(traitSlot('a', { creatureId: 'c:a' }), traitSlot('b', { creatureId: 'c:b', fusionId: 'c:a' }));
    const blocked = swapTraitSlots(selfFuse, { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'innate' }, classLookup);
    expect(blocked.changed).toBe(false);
    expect(blocked.rejected).toBe(true);
    const clean = buildWith(
      traitSlot('slot_0', { creatureId: 'c:a', fusionId: 'c:x', notes: 'A' }),
      traitSlot('slot_1', { creatureId: 'c:b', fusionId: 'c:y', notes: 'B' }),
      traitSlot('slot_2', { notes: 'C' }),
    );
    const classes = swapTraitSlots(clean, { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'innate' }, classLookup);
    expect(classes.changed).toBe(true);
    expect(classes.build.party[0].creatureId).toBe('c:b');
    expect(classes.build.party[1].creatureId).toBe('c:a');
    expect(classes.build.party[0].fusionId).toBe('c:x');
    expect(classes.message).toContain('Swapped creatures');
    expect(classes.build.party.map((s) => s.id)).toEqual(['slot_0', 'slot_1', 'slot_2']);
    expect(classes.build.party.map((s) => s.notes)).toEqual(['A', 'B', 'C']);
    const collide = swapTraitSlots(
      buildWith(traitSlot('a', { creatureId: 'c:x' }), traitSlot('b', { creatureId: 'c:x', fusionId: 'c:y' })),
      { slotIndex: 0, kind: 'innate' }, { slotIndex: 1, kind: 'fused' }, classLookup,
    );
    expect(collide.changed).toBe(false);
    expect(collide.message).toMatch(/fused with itself/);
  });
});

/* ============================ spec helpers ============================ */

function specFixture(partial: Partial<Spec> & { id: string; name: string }): Spec {
  return {
    abbreviation: '', description: '', unlockText: '', unlock: [], perkIds: [], isNew2_0: false, isChallenge: false,
    starterAllowed: true, ...partial,
  };
}

describe('specification chooser helpers', () => {
  const allSpecs = data.specs;
  const allPerks = data.perks;

  it('abbreviates, searches, filters and sorts real specializations', () => {
    expect(specAbbr({ name: 'Evoker', abbreviation: 'EV' })).toBe('EV');
    expect(specAbbr({ name: 'Evoker', abbreviation: ' ev ' })).toBe('EV');
    expect(specAbbr({ name: 'Mermaid', abbreviation: '' })).toBe('ME');
    expect(specAbbr({ name: 'Antiquarian', abbreviation: null as unknown as string })).toBe('AN');
    expect(specAbbr({ name: 'Rune Knight', abbreviation: '   ' })).toBe('RK');
    expect(specAbbr({ name: 'Warden', abbreviation: '' })).toBe('WA');
    for (const s of allSpecs) {
      expect(specAbbr(s).length, s.name).toBeGreaterThan(0);
      expect(specAbbr(s).length, s.name).toBeLessThanOrEqual(4);
    }

    const evoker = specFixture({ id: 's:1', name: 'Evoker', abbreviation: 'EV', description: 'Lightning caster' });
    expect(specMatchesQuery(evoker, 'evok')).toBe(true);
    expect(specMatchesQuery(evoker, 'ev')).toBe(true);
    expect(specMatchesQuery(evoker, 'lightning caster')).toBe(true);
    expect(specMatchesQuery(specFixture({
      id: 's:1', name: 'Evoker',
      unlock: [{ kind: 'project', label: 'Unlock project', detail: 'Complete the Spire', evidence: 'game-files', confidence: 'verified' }],
    }), 'spire')).toBe(true);
    expect(specMatchesQuery(specFixture({ id: 's:1', name: 'Evoker', unlockText: 'After completing this Project' }), 'project')).toBe(true);
    expect(specMatchesQuery(specFixture({ id: 's:1', name: 'Evoker' }), 'pyromancer')).toBe(false);
    expect(specSearchHaystack(evoker)).toContain('ev');
    expect(specMatchesQuery(allSpecs.find((s) => s.id === 'spec:pyromancer')!, 'pyro')).toBe(true);
    expect(specMatchesQuery(allSpecs.find((s) => s.id === 'spec:pyromancer')!, 'flame')).toBe(true);
    expect(specMatchesQuery(allSpecs.find((s) => s.id === 'spec:spellweaver')!, 'colorwave')).toBe(true);
    expect(filterSpecs(allSpecs, 'pyro', 'all').map((s) => s.id)).toContain('spec:pyromancer');
    expect(filterSpecs(allSpecs, 'pyro', 'challenge')).toEqual([]);

    expect(SPEC_FILTERS.map((f) => f.label)).toEqual(['All', 'Starter', 'Advanced', 'Challenge']);
    expect(DEFAULT_SPEC_FILTER).toBe('all');
    const sample = specFixture({ id: 's:1', name: 'Test', starterAllowed: true, isChallenge: true });
    expect(specMatchesFilter(sample, 'all')).toBe(true);
    expect(specMatchesFilter(sample, 'starter')).toBe(true);
    expect(specMatchesFilter(sample, 'challenge')).toBe(true);
    expect(specMatchesFilter(sample, 'advanced')).toBe(false);
    expect(specMatchesFilter(specFixture({ id: 's:2', name: 'Req', unlock: [{ kind: 'requirement', label: 'Needs X', evidence: 'wiki', confidence: 'community' }] }), 'advanced')).toBe(true);
    expect(specMatchesFilter(specFixture({ id: 's:3', name: 'Locked', starterAllowed: false }), 'advanced')).toBe(true);
    const counts = specFilterCounts(allSpecs);
    expect(counts.all).toBe(allSpecs.length);
    expect(counts.starter).toBe(allSpecs.filter((s) => s.starterAllowed).length);
    expect(counts.advanced).toBe(allSpecs.filter((s) => specIsAdvanced(s)).length);
    expect(counts.advanced).toBe(allSpecs.filter((s) => specIsAdvanced(s)).length);
    expect(counts.challenge).toBe(allSpecs.filter((s) => s.isChallenge).length);
    expect(counts.challenge).toBe(allSpecs.filter((s) => s.isChallenge).length);
    expect(filterSpecs(allSpecs, '', 'advanced').map((s) => s.id).sort()).toEqual(allSpecs.filter((s) => specIsAdvanced(s)).map((s) => s.id).sort());
    expect(filterSpecs(allSpecs, '', 'challenge').every((s) => s.isChallenge)).toBe(true);
    expect(filterSpecs(allSpecs, '', 'starter').every((s) => s.starterAllowed)).toBe(true);

    const sorted = sortSpecsForChooser(allSpecs);
    expect(sorted).toHaveLength(allSpecs.length);
    const firstNonStarter = sorted.findIndex((s) => !s.starterAllowed);
    expect(firstNonStarter).toBeGreaterThan(0);
    expect(sorted.slice(0, firstNonStarter).every((s) => s.starterAllowed)).toBe(true);
    expect(sorted.slice(firstNonStarter).every((s) => !s.starterAllowed)).toBe(true);
    for (let i = 1; i < sorted.length; i += 1) {
      if (sorted[i - 1].starterAllowed === sorted[i].starterAllowed) {
        expect(sorted[i - 1].name.localeCompare(sorted[i].name, undefined, { sensitivity: 'base' })).toBeLessThanOrEqual(0);
      }
    }
    expect(sorted[sorted.length - 1].id).toBe('spec:antiquarian');
    expect(filterSpecs(allSpecs, 'challenge', 'all').length).toBeGreaterThan(0);
    expect(filterSpecs(allSpecs, 'no-such-specialization-xyz', 'all')).toEqual([]);
    expect(filterSpecs(allSpecs, 'deprived', 'challenge').map((s) => s.id)).toEqual(['spec:deprived']);
    expect(filterSpecs(allSpecs, 'deprived', 'advanced')).toEqual([]);

    expect(specCategory(allSpecs.find((s) => s.id === 'spec:deprived')!).id).toBe('challenge');
    expect(specCategory(allSpecs.find((s) => s.id === 'spec:pariah')!).id).toBe('challenge');
    expect(specCategory(allSpecs.find((s) => s.id === 'spec:antiquarian')!).id).toBe('advanced');
    expect(specCategory(allSpecs.find((s) => s.id === 'spec:fanatic')!).id).toBe('advanced');
    expect(specCategory(allSpecs.find((s) => s.id === 'spec:royal')!).id).toBe('advanced');
    expect(specCategory(allSpecs.find((s) => s.id === 'spec:hell-knight')!).id).toBe('starter');
    expect(specCategory(specFixture({ id: 's', name: 'X' }))).toEqual({ id: 'starter', label: 'Starter' });
  });

  it('covers metadata for all 43 specs and formats perks/costs/tags', () => {
    expect(allSpecs).toHaveLength(43);
    const slugs = new Set(specMetaSlugs());
    expect(slugs.size).toBe(43);
    const seenHooks = new Set<string>();
    for (const s of allSpecs) {
      const slug = s.id.replace(/^spec:/, '');
      expect(slugs.has(slug), `${s.name} missing metadata`).toBe(true);
      const meta = specMeta(s.id);
      expect(meta.hook.length, `${s.name} hook length`).toBeGreaterThan(8);
      expect(meta.hook.length, `${s.name} hook too long`).toBeLessThanOrEqual(60);
      expect(seenHooks.has(meta.hook), `${s.name} duplicate hook`).toBe(false);
      seenHooks.add(meta.hook);
      expect(meta.tags, `${s.name} tags`).toHaveLength(2);
      expect(meta.tags.every((tag) => tag.trim().length > 0 && tag.length <= 14), `${s.name} tag lengths`).toBe(true);
      expect(meta.keys.length, `${s.name} mechanics`).toBeGreaterThan(0);
      expect(meta.keys.every((key) => key.trim().length > 0 && key.length <= 32), `${s.name} key lengths`).toBe(true);
      expect(meta.acc, `${s.name} accent`).toMatch(/^#[0-9a-f]{6}$/i);
    }

    const evoker = allSpecs.find((s) => s.id === 'spec:evoker')!;
    const list = specPerksFor(evoker, allPerks);
    expect(list.length).toBe(evoker.perkIds.length);
    expect(list.map((p: Perk) => p.id)).toEqual(evoker.perkIds);
    expect(list.every((p: Perk) => p.specId === evoker.id)).toBe(true);
    const byId = new Map(allPerks.map((p) => [p.id, p]));
    const fake = specFixture({ id: 'spec:fake', name: 'Fake', perkIds: ['perk:missing', evoker.perkIds[0]] });
    expect(specPerksFor(fake, allPerks, byId).map((p) => p.id)).toEqual([evoker.perkIds[0]]);
    const missingOnly = specFixture({ id: evoker.id, name: 'Fake', perkIds: ['perk:missing'] });
    expect(specPerksFor(missingOnly, allPerks, byId).length).toBe(evoker.perkIds.length);
    const fallback = specPerksFor({ id: evoker.id, perkIds: [] }, allPerks);
    expect(fallback.length).toBeGreaterThan(0);
    expect(fallback.every((p) => p.specId === evoker.id)).toBe(true);

    const costs: Array<[{ ranks: number; costPerRank: number }, string]> = [
      [{ ranks: 1, costPerRank: 100 }, '100 pts'], [{ ranks: 30, costPerRank: 3 }, '3 pts × 30 ranks'],
      [{ ranks: 1, costPerRank: 1 }, '1 pt'], [{ ranks: 5, costPerRank: 1 }, '1 pt × 5 ranks'],
    ];
    for (const [perk, label] of costs) expect(perkCostLabel(perk)).toBe(label);
    const tags = specTags(specFixture({ id: 's', name: 'X', isNew2_0: true, isChallenge: true, starterAllowed: false }));
    expect(tags.map((t) => t.label)).toEqual(['New in 2.0', 'Challenge']);
    expect(tags.map((t) => t.id)).not.toContain('starter');
    expect(specTags(specFixture({ id: 's', name: 'X' })).map((t) => t.id)).toEqual(['starter']);
  });
});

/* ============================ setup + signature ============================ */

const monk = data.specs.find((s) => s.name === 'Monk')!;
const royal = data.specs.find((s) => s.name === 'Royal')!;
const hellKnight = data.specs.find((s) => s.name === 'Hell Knight')!;
const monkPerks = specPerksFor(monk, data.perks);
const hkPerks = specPerksFor(hellKnight, data.perks);
const royalPerks = specPerksFor(royal, data.perks);
const hkAscension = hkPerks.find((p) => p.ascension);

describe('setup draft and anointment rules', () => {
  it('creates/edits/applies drafts across spec switches with rank clamping, max/clear and points', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Setup');
    build.specializationId = monk.id;
    build.perkRanks = { [monkPerks[0].id]: 2 };
    build.anointments = [];
    const draft = createSetupDraft(build);
    expect(setupDraftChanged(build, draft)).toBe(false);
    expect(draft.specId).toBe(monk.id);
    expect(setupDraftChanged(build, setDraftPerkRank(draft, monkPerks[0], 3))).toBe(true);

    const royalBuild = createEmptyBuild(data.meta.snapshot, 'Switch');
    royalBuild.specializationId = royal.id;
    const royalFirst = royalPerks[0];
    royalBuild.perkRanks = { [royalFirst.id]: 2 };
    const switched = switchDraftSpec(createSetupDraft(royalBuild), monk.id);
    expect(switched.specId).toBe(monk.id);
    for (const perk of monkPerks) expect(draftPerkRank(switched, perk)).toBe(0);
    expect(switched.perkRanks[royalFirst.id]).toBe(2);
    const applied = applySetupDraft(royalBuild, switched, data, index);
    expect(applied.specializationId).toBe(monk.id);
    expect(applied.perkRanks[royalFirst.id]).toBe(2);
    expect(setupPerkPoints(royalBuild, switched, data)).toBe(0);

    const freshBuild = createEmptyBuild(data.meta.snapshot, 'Fresh');
    let fresh = switchDraftSpec(createSetupDraft(freshBuild), hellKnight.id);
    fresh = setDraftPerkRank(fresh, hkPerks[0], 1);
    const freshApplied = applySetupDraft(freshBuild, fresh, data, index);
    expect(freshApplied.specializationId).toBe(hellKnight.id);
    expect(freshApplied.perkRanks[hkPerks[0].id]).toBe(1);

    const perkBuild = createEmptyBuild(data.meta.snapshot, 'Perks');
    perkBuild.specializationId = hellKnight.id;
    let perkDraft = createSetupDraft(perkBuild);
    const first = hkPerks[0];
    expect(draftPerkRank(setDraftPerkRank(perkDraft, first, 999), first)).toBe(first.ranks);
    perkDraft = fillDraftPerks(perkDraft, data, 'max-normal');
    for (const perk of hkPerks) {
      expect(draftPerkRank(perkDraft, perk)).toBe(perk.ascension ? 0 : perk.ranks);
    }
    const maxAll = fillDraftPerks(createSetupDraft(perkBuild), data, 'max-all');
    if (hkAscension) expect(draftPerkRank(maxAll, hkAscension)).toBe(hkAscension.ranks);
    for (const perk of hkPerks) expect(draftPerkRank(maxAll, perk)).toBe(perk.ranks);
    expect(setupPerkPoints(perkBuild, maxAll, data)).toBe(hkPerks.reduce((sum, p) => sum + p.ranks * p.costPerRank, 0));
    const cleared = clearDraftPerks({ ...maxAll, ascensionAllSpecs: true }, data);
    for (const perk of hkPerks) expect(draftPerkRank(cleared, perk)).toBe(0);
  });

  it('toggles anointments up to the cap, trims on lower caps/Royal switch and respects ascension setting', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Anoint');
    build.specializationId = monk.id;
    const draft = createSetupDraft(build);
    const cap = setupAnointmentCap(build, draft, data);
    expect(cap).toBeGreaterThan(0);
    const eligible = data.perks.filter((p) => p.anointmentEligible).slice(0, cap + 2);
    let next = draft;
    for (const perk of eligible) next = toggleDraftAnointment(next, perk.id, cap);
    expect(next.anointments.length).toBe(cap);
    next = toggleDraftAnointment(next, eligible[0].id, cap);
    expect(next.anointments.length).toBe(cap - 1);
    next = toggleDraftAnointment(next, eligible[cap + 1].id, cap);
    expect(next.anointments.length).toBe(cap);
    expect(lowerDraftAnointmentsToCap(next, Math.max(0, cap - 1)).anointments.length).toBe(cap - 1);

    const royalBuild = createEmptyBuild(data.meta.snapshot, 'Royal');
    royalBuild.specializationId = royal.id;
    const highborn = royalPerks.find((p) => p.name === 'Highborn')!;
    const master = royalPerks.find((p) => p.name === 'Master of All')!;
    expect(highborn).toBeTruthy();
    expect(master).toBeTruthy();
    royalBuild.perkRanks = { [highborn.id]: 1, [master.id]: master.ranks >= 1 ? 1 : 0 };
    const royalDraft = createSetupDraft(royalBuild);
    const royalCap = setupAnointmentCap(royalBuild, royalDraft, data);
    expect(royalCap).toBeGreaterThan(data.rules.anointmentRules.baseCap);
    const royalEligible = data.perks.filter((p) => p.anointmentEligible).slice(0, royalCap);
    royalDraft.anointments = royalEligible.map((p) => p.id);
    const switched = switchDraftSpec(royalDraft, monk.id);
    const monkCap = setupAnointmentCap(royalBuild, switched, data);
    expect(monkCap).toBe(data.rules.anointmentRules.baseCap);
    expect(royalDraft.anointments.length).toBeGreaterThan(monkCap);
    expect(applySetupDraft(royalBuild, switched, data, index).anointments.length).toBe(monkCap);
    const dirty = {
      ...switched,
      perkRanks: { ...switched.perkRanks, [monkPerks[0].id]: 999 },
      anointments: [data.perks.find((p) => !p.anointmentEligible)!.id, 'perk:unknown:test', ...royalEligible.slice(0, 1).map((p) => p.id)],
    };
    const cleaned = applySetupDraft(royalBuild, dirty, data, index);
    expect(cleaned.perkRanks[monkPerks[0].id]).toBe(monkPerks[0].ranks);
    expect(cleaned.anointments).toEqual([royalEligible[0].id]);

    const ascBuild = createEmptyBuild(data.meta.snapshot, 'Asc');
    ascBuild.specializationId = royal.id;
    ascBuild.perkRanks = { [highborn.id]: 1 };
    const base = createSetupDraft(ascBuild);
    const offCap = setupAnointmentCap(ascBuild, base, data);
    const onCap = setupAnointmentCap(ascBuild, { ...base, ascensionAllSpecs: true }, data);
    expect(onCap).toBeGreaterThanOrEqual(offCap);
    expect(onCap).toBe(data.rules.anointmentRules.baseCap + data.rules.anointmentRules.royal.highbornAscensionExtra);
  });

  it('lists every eligible Anointment across all specs and searches name, spec and effect while excluding anointed/ineligible perks', () => {
    const eligible = data.perks.filter((p) => isAnointmentEligiblePerk(p));
    const choices = anointmentChoices(data);
    expect(eligible.length).toBeGreaterThan(0);
    expect(choices.length).toBe(eligible.length);
    expect(choices.every((choice) => isAnointmentEligiblePerk(choice.perk))).toBe(true);
    expect(new Set(choices.map((choice) => choice.specId)).size)
      .toBe(new Set(eligible.map((perk) => perk.specId)).size);
    expect(new Set(choices.map((choice) => choice.specId)).size).toBeGreaterThan(1);
    expect(isAnointmentEligiblePerk({ anointmentEligible: true, anointmentExcludedBy2_0: true })).toBe(false);
    expect(isAnointmentEligiblePerk({ anointmentEligible: false, anointmentExcludedBy2_0: false })).toBe(false);

    const own = choices.find((choice) => choice.specId === monk.id)!;
    const cross = choices.find((choice) => choice.specId !== monk.id)!;
    expect(own).toBeTruthy();
    expect(cross.specName).not.toBe(monk.name);
    expect(cross.effect.length).toBeGreaterThan(0);

    // Search by perk name, owning spec and effect text.
    const byName = filterAnointmentGroups(choices, cross.perk.name.toLowerCase()).flatMap((group) => group.rows);
    expect(byName.some((row) => row.perk.id === cross.perk.id)).toBe(true);
    const bySpec = filterAnointmentGroups(choices, cross.specName);
    expect(bySpec.length).toBe(1);
    expect(bySpec[0].specName).toBe(cross.specName);
    expect(bySpec[0].rows.every((row) => row.specId === cross.specId)).toBe(true);
    const effectTerm = cross.effect.toLowerCase().split(/[^a-z]+/).find((word) => word.length >= 6)!;
    const byEffect = filterAnointmentGroups(choices, effectTerm).flatMap((group) => group.rows);
    expect(byEffect.length).toBeGreaterThan(0);
    expect(byEffect.every((row) => row.search.includes(effectTerm))).toBe(true);
    expect(filterAnointmentGroups(choices, 'zzzznotpresent')).toEqual([]);

    // Already-equiped Anointments leave the picker rows; ineligible/excluded perks never appear.
    const remaining = filterAnointmentGroups(choices, '', [cross.perk.id]);
    const remainingRows = remaining.flatMap((group) => group.rows);
    expect(remainingRows.some((row) => row.perk.id === cross.perk.id)).toBe(false);
    expect(remainingRows.length).toBe(choices.length - 1);
    const ineligible = data.perks.find((perk) => !perk.anointmentEligible)!;
    const excluded = data.perks.find((perk) => perk.anointmentExcludedBy2_0)!;
    expect(choices.some((choice) => choice.perk.id === ineligible.id)).toBe(false);
    expect(choices.some((choice) => choice.perk.id === excluded.id)).toBe(false);
    const allNames = new Set(filterAnointmentGroups(choices, '').flatMap((group) => group.rows.map((row) => row.perk.name)));
    expect(allNames.has(ineligible.name)).toBe(false);
    for (const name of data.rules.anointmentRules.excludedPerks) expect(allNames.has(name)).toBe(false);
  });

  it('adds cross-spec Anointments, blocks cap/duplicates/ineligible perks, removes them and persists through the save path', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Cross-spec Anointments');
    build.specializationId = monk.id;
    const draft0 = createSetupDraft(build);
    const cap = setupAnointmentCap(build, draft0, data);
    const choices = anointmentChoices(data);
    const own = choices.find((choice) => choice.specId === monk.id)!;
    const other = choices.find((choice) => choice.specId !== monk.id)!;

    let draft = addDraftAnointment(draft0, own.perk, cap);
    draft = addDraftAnointment(draft, other.perk, cap);
    expect(draft.anointments).toEqual([own.perk.id, other.perk.id]);
    expect(addDraftAnointment(draft, other.perk, cap)).toBe(draft);

    const ineligible = data.perks.find((perk) => !perk.anointmentEligible)!;
    const excluded = data.perks.find((perk) => perk.anointmentExcludedBy2_0)!;
    expect(addDraftAnointment(draft, ineligible, cap)).toBe(draft);
    expect(addDraftAnointment(draft, excluded, cap)).toBe(draft);

    let capped = draft;
    const fill = choices.filter((choice) => !capped.anointments.includes(choice.perk.id)).slice(0, cap - capped.anointments.length);
    for (const choice of fill) capped = addDraftAnointment(capped, choice.perk, cap);
    expect(capped.anointments.length).toBe(cap);
    const overflow = choices.find((choice) => !capped.anointments.includes(choice.perk.id))!;
    expect(addDraftAnointment(capped, overflow.perk, cap)).toBe(capped);
    expect(capped.anointments.length).toBe(cap);

    const removed = removeDraftAnointment(capped, other.perk.id);
    expect(removed.anointments).not.toContain(other.perk.id);
    expect(removed.anointments.length).toBe(cap - 1);
    expect(removeDraftAnointment(removed, 'perk:not-there')).toBe(removed);

    const entries = resolveDraftAnointments(
      { ...draft, anointments: [own.perk.id, other.perk.id, 'perk:unknown:test'] },
      data,
      index.perkById,
    );
    expect(entries[0]).toMatchObject({ id: own.perk.id, name: own.perk.name, specName: own.specName, eligible: true });
    expect(entries[1]).toMatchObject({
      id: other.perk.id, name: other.perk.name, specName: other.specName, effect: other.effect, eligible: true,
    });
    expect(entries[2]).toMatchObject({ id: 'perk:unknown:test', perk: null, eligible: false });

    // Save path persists cross-spec Anointments and reopens intact.
    expect(setupDraftChanged(build, draft)).toBe(true);
    const saved = saveSetupDraft(build, draft, data, index);
    expect(saved.specializationId).toBe(monk.id);
    expect(saved.anointments).toEqual([own.perk.id, other.perk.id]);
    expect(validateBuild(saved, data, index).some((issue) => issue.id.startsWith('anoint-'))).toBe(false);
    expect(createSetupDraft(saved).anointments).toEqual([own.perk.id, other.perk.id]);

    // A saved build with an excluded perk is still cleaned on save.
    const dirty = { ...draft, anointments: [excluded.id, ...draft.anointments] };
    const cleaned = saveSetupDraft(build, dirty, data, index);
    expect(cleaned.anointments).not.toContain(excluded.id);
    expect(cleaned.anointments).toEqual([own.perk.id, other.perk.id]);
  });

  it('recalls unsaved setup drafts in memory until saved/discarded and drops drafts equal to the saved build', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Draft recovery');
    build.specializationId = monk.id;
    const baseline = createSetupDraft(build);
    expect(readCachedSetupDraft(build)).toBeNull();
    expect(setupDraftChanged(build, baseline)).toBe(false);

    const other = anointmentChoices(data).find((choice) => choice.specId !== monk.id)!;
    const edited = addDraftAnointment(baseline, other.perk, setupAnointmentCap(build, baseline, data));
    cacheSetupDraft(build.id, edited);
    const restored = readCachedSetupDraft(build)!;
    expect(restored).toEqual(edited);
    restored.anointments.push('perk:mutated');
    expect(readCachedSetupDraft(build)!.anointments).toEqual(edited.anointments);

    clearCachedSetupDraft(build.id);
    expect(readCachedSetupDraft(build)).toBeNull();
    cacheSetupDraft(build.id, baseline);
    expect(readCachedSetupDraft(build)).toBeNull();
  });
});

describe('signature specialization creatures', () => {
  const animator = data.specs.find((s) => s.id === 'spec:animator')!;
  const grovetender = data.specs.find((s) => s.id === 'spec:grovetender')!;
  const mermaid = data.specs.find((s) => s.id === 'spec:mermaid')!;
  const engineer = data.specs.find((s) => s.id === 'spec:engineer')!;
  const animatus = data.creatures.find((c) => c.id === 'creature:animatus')!;
  const herbling = data.creatures.find((c) => c.id === 'creature:herbling')!;
  const benthic = data.creatures.find((c) => c.id === 'creature:benthic-guardian')!;
  const roster = data.creatures
    .filter((c) => ![animatus.id, herbling.id, benthic.id].includes(c.id))
    .slice(0, 6)
    .map((c) => c.id);

  it('maps signature creatures and inserts on fresh/empty slots without duplicates', () => {
    expect(signatureCreatureForSpec(animator.id, data)).toEqual({ specId: animator.id, specName: 'Animator', creatureId: animatus.id, creatureName: 'Animatus' });
    expect(signatureCreatureForSpec(grovetender.id, data)).toEqual({ specId: grovetender.id, specName: 'Grovetender', creatureId: herbling.id, creatureName: 'Herbling' });
    expect(signatureCreatureForSpec(mermaid.id, data)).toEqual({ specId: mermaid.id, specName: 'Mermaid', creatureId: benthic.id, creatureName: 'Benthic Guardian' });
    expect(signatureCreatureForSpec(engineer.id, data)).toBeNull();
    expect(signatureCreatureForSpec('spec:antiquarian', data)).toBeNull();
    expect(signatureCreatureForSpec(null, data)).toBeNull();

    const build = createEmptyBuild(data.meta.snapshot, 'Fresh Signature');
    build.party[0].notes = 'keep these notes';
    build.party[0].gems[0].tier = 5;
    const before = build.party[0];
    const draft = switchDraftSpec(createSetupDraft(build), animator.id);
    const outcome = applySignatureCreature(build, draft, data);
    expect(outcome.status).toBe('inserted');
    expect(outcome.changed).toBe(true);
    expect(outcome.slotIndex).toBe(0);
    expect(outcome.party[0].creatureId).toBe(animatus.id);
    expect(outcome.party[0].fusionId).toBeNull();
    expect(outcome.party[0].artifact).toBe(before.artifact);
    expect(outcome.party[0].nether).toBe(before.nether);
    expect(outcome.party[0].gems).toBe(before.gems);
    expect(outcome.party[0].notes).toBe('keep these notes');
    expect(outcome.party.slice(1).every((s) => s.creatureId === null)).toBe(true);
    expect(build.party[0].creatureId).toBeNull();
    expect(signatureCreatureNotice(outcome)).toBe('Animator saved — Animatus added to Slot 01.');

    const existing = createEmptyBuild(data.meta.snapshot, 'Slot 3');
    existing.specializationId = monk.id;
    existing.party[0] = slotWith(AEGIS.id);
    existing.party[1] = slotWith(SMOKE.id);
    existing.party[3].notes = 'slot 4 notes';
    const filled = applySignatureCreature(existing, { specId: animator.id }, data);
    expect(filled.slotIndex).toBe(2);
    expect(filled.party.map((s) => s.creatureId)).toEqual([AEGIS.id, SMOKE.id, animatus.id, null, null, null]);
    expect(filled.party[2].fusionId).toBeNull();
    expect(filled.party[0]).toBe(existing.party[0]);
    expect(filled.party[3].notes).toBe('slot 4 notes');
    expect(signatureCreatureNotice(filled)).toBe('Animator saved — Animatus added to Slot 03.');

    const primary = createEmptyBuild(data.meta.snapshot, 'Primary Present');
    primary.specializationId = monk.id;
    primary.party[2] = slotWith(animatus.id);
    const primaryOutcome = applySignatureCreature(primary, { specId: animator.id }, data);
    expect(primaryOutcome.status).toBe('already-in-party');
    expect(primaryOutcome.party).toBe(primary.party);
    expect(signatureCreatureNotice(primaryOutcome)).toBe('Animator saved — Animatus is already in the party.');
    const fused = createEmptyBuild(data.meta.snapshot, 'Fusion Present');
    fused.specializationId = monk.id;
    fused.party[0] = slotWith(AEGIS.id, animatus.id);
    const fusedOutcome = applySignatureCreature(fused, { specId: animator.id }, data);
    expect(fusedOutcome.status).toBe('already-in-party');
    expect(fusedOutcome.party).toBe(fused.party);
    expect(validateBuild({ ...fused, specializationId: animator.id }, data, index).some((i) => i.id === 'team-signature-missing')).toBe(false);

    for (const [spec, creature] of [[animator, animatus], [grovetender, herbling], [mermaid, benthic]] as const) {
      const fresh = createEmptyBuild(data.meta.snapshot, `Fresh ${spec.name}`);
      const res = applySignatureCreature(fresh, { specId: spec.id }, data);
      expect(res.status).toBe('inserted');
      expect(res.party[0].creatureId).toBe(creature.id);
      expect(signatureCreatureNotice(res)).toBe(`${spec.name} saved — ${creature.name} added to Slot 01.`);
    }
  });

  it('warns on full party/missing creature, handles spec switching/same-spec and one-step undo/redo', () => {
    const full = createEmptyBuild(data.meta.snapshot, 'Full Party');
    full.specializationId = monk.id;
    full.party = full.party.map((slot, i) => ({ ...slot, creatureId: roster[i] }));
    const outcome = applySignatureCreature(full, { specId: animator.id }, data);
    expect(outcome.status).toBe('party-full');
    expect(outcome.party).toBe(full.party);
    expect(outcome.party.map((s) => s.creatureId)).toEqual(roster);
    expect(signatureCreatureNotice(outcome)).toBe('Party full — Animatus belongs in an Animator party.');
    const savedFull: Build = { ...full, specializationId: animator.id };
    const fullIssues = validateBuild(savedFull, data, index);
    expect(fullIssues.find((i) => i.id === 'team-signature-party-full')).toMatchObject({
      severity: 'warning', scope: 'team', field: 'party', message: 'Animator runs with Animatus — party is full.',
    });
    expect(fullIssues.filter((i) => i.id === 'team-signature-missing')).toHaveLength(0);

    const missing = createEmptyBuild(data.meta.snapshot, 'Missing Signature');
    missing.specializationId = animator.id;
    missing.party[0] = slotWith(AEGIS.id);
    const missingIssues = validateBuild(missing, data, index);
    expect(missingIssues.find((i) => i.id === 'team-signature-missing')).toMatchObject({
      severity: 'warning', scope: 'team', field: 'party', message: 'Animator runs with Animatus — add Animatus to the party.',
    });
    expect(missingIssues.some((i) => i.severity === 'error' && i.id.includes('signature'))).toBe(false);
    const present: Build = { ...missing, party: missing.party.map((s, i) => (i === 0 ? slotWith(animatus.id) : s)) };
    expect(validateBuild(present, data, index).some((i) => i.id === 'team-signature-missing')).toBe(false);

    const build = createEmptyBuild(data.meta.snapshot, 'Switch Away');
    build.specializationId = animator.id;
    build.party[0] = slotWith(animatus.id);
    const away = applySignatureCreature(build, { specId: monk.id }, data);
    expect(away.status).toBe('not-applicable');
    expect(away.party).toBe(build.party);
    expect(away.party[0].creatureId).toBe(animatus.id);
    expect(signatureCreatureNotice(away)).toBeNull();
    const swapped = applySignatureCreature(build, { specId: grovetender.id }, data);
    expect(swapped.slotIndex).toBe(1);
    expect(swapped.party[0].creatureId).toBe(animatus.id);
    expect(swapped.party[1].creatureId).toBe(herbling.id);

    const sameSpec = createEmptyBuild(data.meta.snapshot, 'Same Spec');
    sameSpec.specializationId = animator.id;
    const sameOutcome = applySignatureCreature(sameSpec, switchDraftSpec(createSetupDraft(sameSpec), animator.id), data);
    expect(sameOutcome.status).toBe('unchanged-spec');
    expect(sameOutcome.party).toBe(sameSpec.party);
    expect(sameOutcome.party[0].creatureId).toBeNull();
    expect(signatureCreatureNotice(sameOutcome)).toBeNull();

    const undoBuild = createEmptyBuild(data.meta.snapshot, 'Undo Together');
    const undoDraft = switchDraftSpec(createSetupDraft(undoBuild), animator.id);
    const signature = applySignatureCreature(undoBuild, undoDraft, data);
    expect(signature.changed).toBe(true);
    const base = applySetupDraft(undoBuild, undoDraft, data, index);
    const next: Build = { ...base, party: signature.party };
    const history = recordBuildEdit(undefined, undoBuild, next, { now: 1000, coalesceKey: 'wb-setup-1' });
    expect(history.past).toHaveLength(1);
    const undone = undoBuildHistory(history, next);
    expect(undone.build?.specializationId).toBeNull();
    expect(undone.build?.party[0].creatureId).toBeNull();
    const redone = redoBuildHistory(undone.history, undone.build!);
    expect(redone.build?.specializationId).toBe(animator.id);
    expect(redone.build?.party[0].creatureId).toBe(animatus.id);
  });
});

/* ============================== SSR flows ============================== */

describe('Roster SSR flows', () => {
  it('renders rows, cues, click semantics, personality and no legacy expanders', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Roster Test');
    build.party[1] = slotWith(AEGIS.id, null);
    build.party[2] = slotWith(AEGIS.id, SMOKE.id, { artifactTraitId: data.traits[0]!.id, personality: 'personality:lazy' });
    const html = render(inRouter(createElement(Roster, {
      build, data, index, issues: [], activeSlot: 0, activeTrait: 'fused', flash: null, hoverTrait: null,
      onSelectSlot: () => {}, onHoverTrait: () => {}, onOpenPicker: () => {}, onReorderSlot: () => {}, hasSpec: true,
    })));
    expect(html).not.toContain('>Party roster<');
    expect(html).not.toContain('wb-roster-head');
    expect(html).not.toContain('wb-roster-title');
    expect(html).not.toContain('wb-roster-count');
    expect(html).not.toContain('2/6 creatures');
    expect(html).not.toContain('wb-insp-open');
    expect((html.match(/data-slot-index="/g) ?? []).length).toBe(6);
    for (const kind of ['innate', 'fused', 'artifact']) {
      expect((html.match(new RegExp(`data-trait-slot="${kind}"`, 'g')) ?? []).length, kind).toBe(6);
    }
    expect(html).toContain('Aegis Angel');
    expect(html).toContain(SMOKE_TRAIT.name);
    expect(html).toContain('via Smoke Devil');
    expect(html).toContain('FUSE');
    expect(html).toContain('wb-tslot is-fused is-active');
    expect(html).toContain('Not set');
    expect((html.match(/Start here · Choose a creature/g) ?? []).length).toBe(1);
    expect(html).toContain('＋ Choose partner');
    expect(html).toContain('Choose a creature');
    expect(html).toContain('draggable="true"');
    expect(html).toContain('wb-row-grip');
    const clickBuild = createEmptyBuild(data.meta.snapshot, 'Click semantics');
    clickBuild.party[0] = slotWith(AEGIS.id, SMOKE.id);
    const clickHtml = render(inRouter(createElement(Roster, {
      build: clickBuild, data, index, issues: [], activeSlot: 0, activeTrait: 'innate', flash: null, hoverTrait: null,
      onSelectSlot: () => {}, onHoverTrait: () => {}, onOpenPicker: () => {}, onReorderSlot: () => {}, hasSpec: true,
    })));
    expect(clickHtml).toContain('class="wb-row-creature"');
    expect(clickHtml).toContain('aria-label="Inspect Slot 01 creature Aegis Angel fused with Smoke Devil"');
    // Option D: class icon inline before the name (no duplicated class word), meta line = family/race + RD.
    // Effective class follows the fusion partner (Aegis Angel + Smoke Devil = Chaos).
    expect(clickHtml).toMatch(/<span class="wb-row-name"><span class="gi gi-class"[^>]*aria-label="Chaos"[\s\S]*?<span class="wb-row-name-text">Aegis Angel<\/span><\/span>/);
    expect(clickHtml).toContain('<span class="wb-row-meta-text">Angel · RD 25</span>');
    expect(clickHtml).not.toContain('>Chaos ·');
    expect(clickHtml).not.toContain('>Chaos<');
    expect(clickHtml).not.toContain('Replace creature');
    expect(clickHtml).not.toContain('click to pick');
    expect(clickHtml).toContain('class="wb-tslot-main"');
    expect(clickHtml).toContain('aria-label="Inspect Innate trait:');
    expect(clickHtml).toContain('aria-label="Inspect Fused trait:');
    expect(clickHtml).toContain('aria-label="Inspect Artifact trait:');
    expect((clickHtml.match(/class="wb-tslot-change"/g) ?? []).length).toBe(18);
    expect(clickHtml).toContain(`aria-label="Change innate trait — ${AEGIS_TRAIT.name}"`);
    expect(clickHtml).toContain('aria-label="Change fused trait — ');
    expect(clickHtml).toContain('aria-label="Change artifact trait — ');
    for (const kicker of ['Innate', 'Fused', 'Artifact']) expect(clickHtml).toContain(`<span class="wb-tslot-kicker">${kicker}</span>`);
    expect(clickHtml).toContain('class="wb-tslot-move"');
    expect(clickHtml).toContain('class="wb-row-reorder"');
    expect(clickHtml).toContain('aria-label="Move Slot 01 down"');
    expect(html).not.toContain('wb-row-idx');
    expect(clickHtml).not.toContain('wb-row-idx');
    expect(html).not.toContain('c-badge');
    expect(clickHtml).not.toContain('wb-row-gear');
    expect(html).toContain('wb-row-personality');
    expect(html).toMatch(/wb-row-personality[^>]*aria-label="Personality: Lazy \(\+40% Health growth \/ 20% Attack growth\)"/);
    expect(html).toContain('wb-pers-pair');
    expect(html).not.toContain('>Lazy<');
    expect(html).not.toMatch(/wb-row-personality[^>]*title=/);

    expect(html).not.toContain('wb-row-more-btn');
    expect(html).not.toContain('wb-row-more');
    expect(html).not.toContain('Plan fusions');
    expect(html).not.toContain('Fusion Board');
    expect(html).not.toContain('/fusion');
    expect(html).not.toContain('wb-rail-team');
    expect(html).not.toContain('clamp-2');
    expect(html).not.toContain('Show Artifact, Nether, Spell Gems and Notes');
    expect(html).toContain('wb-row-fusion-sprite');
    expect(html).not.toContain('Click a creature for details below');
    expect(html).not.toContain('wb-roster-foot');
    expect(html).not.toContain('Team → Gear');
    expect(html).not.toContain('wb-roster-legend');
    expect(html).not.toContain('Trait slots: Innate');
    expect(html).not.toContain('wb-gear-panel');
    expect(html).not.toContain('data-gear-panel');
  });

  it('shows fused/artifact cues and Option D gear micro-rail without a right markers column or legality dots', () => {
    const artTrait = data.traits[0]!.id;
    const fusedBuild = createEmptyBuild(data.meta.snapshot, 'Cue Test');
    fusedBuild.party = fusedBuild.party.map((s, i) => slotWith(AEGIS.id, i === 3 ? null : SMOKE.id, { artifactTraitId: i === 3 ? null : artTrait }));
    const fused = render(inRouter(createElement(Roster, {
      build: fusedBuild, data, index, issues: [], activeSlot: 1, activeTrait: 'innate', flash: null, hoverTrait: null,
      onSelectSlot: () => {}, onHoverTrait: () => {}, onOpenPicker: () => {}, onReorderSlot: () => {}, hasSpec: true,
    })));
    expect(fused).not.toContain('Start here');
    expect(fused).toContain('＋ Fusion');
    expect(fused).toContain('NEXT');

    const artBuild = createEmptyBuild(data.meta.snapshot, 'Artifact Cue');
    artBuild.party = artBuild.party.map((s, i) => slotWith(AEGIS.id, SMOKE.id, { artifactTraitId: i === 2 ? null : artTrait }));
    const art = render(inRouter(createElement(Roster, {
      build: artBuild, data, index, issues: [], activeSlot: 0, activeTrait: 'innate', flash: null, hoverTrait: null,
      onSelectSlot: () => {}, onHoverTrait: () => {}, onOpenPicker: () => {}, onReorderSlot: () => {}, hasSpec: true,
    })));
    expect(art).not.toContain('Start here');
    expect(art).not.toContain('＋ Fusion');
    expect((art.match(/is-artifact is-empty is-cue/g) ?? []).length).toBe(1);
    expect(art).toContain('NEXT');

    const markerBuild = createEmptyBuild(data.meta.snapshot, 'Markers');
    markerBuild.party[0] = slotWith(AEGIS.id, null, {
      notes: 'remember this',
      nether: { enabled: true, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' },
    });
    markerBuild.party[0].gems[0] = { spellId: FIREBALL.id, tier: 5, propertyIds: [null, null, null] };
    const marked = render(inRouter(createElement(Roster, {
      build: markerBuild, data, index, issues: [], activeSlot: 0, activeTrait: 'innate', flash: null, hoverTrait: null,
      onSelectSlot: () => {}, onHoverTrait: () => {}, onOpenPicker: () => {}, onReorderSlot: () => {}, hasSpec: true,
    })));
    expect(marked).not.toContain('wb-legaldot');
    expect(marked).not.toContain('wb-row-markers');
    expect(marked).not.toContain('wb-marker is-');
    expect(marked).not.toContain('Spell Gem slots. Open');
    expect(marked).not.toContain('c-badge');
    expect(marked).toContain('wb-row-gear');
    expect(marked).toContain('wb-gear-badge is-nether-on');
    expect(marked).toContain('aria-label="Nether blueprint on"');
    expect(marked).toContain('wb-gear-badge is-gems');
    expect(marked).toContain('aria-label="1 Spell Gem socketed"');
    expect(marked).toContain('<span class="wb-gear-count">1</span>');
    expect(marked).toContain('wb-row-meta-note');
    expect(marked).toContain('aria-label="Slot note exists"');
  });

  it('renders Option D gear-rail cells (relic bearer, artifact, nether on/off, gems) in order with labels, icons, counts and sibling InfoTips only', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Option D gear rail');
    build.relics = [
      { id: 'relic_plan_0', relicId: RELIC.id, bearer: 0, rank: 50 },
      { id: 'relic_plan_unbound', relicId: ARBITER.id, bearer: null, rank: 10 },
    ];
    // Row 0: all four kinds (relic → artifact → nether → gems in the 2×2 rail) + personality + note.
    build.party[0] = slotWith(AEGIS.id, null, {
      artifact: { typeId: ART_TYPE.id, tier: 50, extraUpgrade: true, statSlots: [ART_STAT.id, null, null], trickSlots: [ART_TRICK.id, null], spellSlotId: FIREBALL.id },
      nether: { enabled: true, rarity: 600, traitIds: [TRAIT_1.id, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' },
      gems: [
        { spellId: FIREBALL.id, tier: 5, propertyIds: [null, null, null] },
        { spellId: HEALING.id, tier: 5, propertyIds: [null, null, null] },
        { spellId: null, tier: 1, propertyIds: [null, null, null] },
      ],
      notes: 'Remember this slot',
      personality: data.rules.personalities?.[0]?.id ?? null,
    });
    // Row 1: artifact via artifactTraitId only (empty artifact plan) + nether OFF with entries + 1 gem.
    build.party[1] = slotWith(SMOKE.id, null, {
      artifactTraitId: TRAIT_1.id,
      nether: { enabled: false, rarity: 0, traitIds: [null, TRAIT_2.id, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' },
      gems: [{ spellId: FIREBALL.id, tier: 1, propertyIds: [null, null, null] }],
    });
    // Row 2: single nether-on cell without entries (label without '— entries planned').
    build.party[2] = slotWith(SMOKE.id, null, {
      nether: { enabled: true, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' },
    });
    // Row 3: single artifact-planned cell from the artifact type only.
    build.party[3] = slotWith(AEGIS.id, null, {
      artifact: { typeId: ART_TYPE.id, tier: 1, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
    });
    // Row 4: single gems cell with 2 socketed gems (plural label + count digit).
    build.party[4] = slotWith(AEGIS.id, null, {
      gems: [
        { spellId: FIREBALL.id, tier: 1, propertyIds: [null, null, null] },
        { spellId: HEALING.id, tier: 1, propertyIds: [null, null, null] },
      ],
    });
    const html = render(inRouter(createElement(Roster, {
      build, data, index, issues: [], activeSlot: 0, activeTrait: 'innate', flash: null, hoverTrait: null,
      onSelectSlot: () => {}, onHoverTrait: () => {}, onOpenPicker: () => {}, onReorderSlot: () => {}, hasSpec: true,
    })));
    const rowHtml = (idx: number) => {
      const start = html.indexOf(`data-slot-index="${idx}"`);
      const end = idx < 5 ? html.indexOf(`data-slot-index="${idx + 1}"`) : html.length;
      return html.slice(start, end);
    };
    const row0 = rowHtml(0);
    const row1 = rowHtml(1);
    const row2 = rowHtml(2);
    const row3 = rowHtml(3);
    const row4 = rowHtml(4);
    const gearCells = (row: string) => Array.from(
      row.matchAll(/<button[^>]*class="[^"]*wb-gear-badge ([^"]+)"[^>]*aria-label="([^"]+)"/g),
    ).map((m) => ({ cls: m[1], label: m[2] }));
    const gearLabels = (row: string) => gearCells(row).map((cell) => cell.label);

    // No right markers column, no legacy sprite badges, no native title attributes anywhere in the roster.
    expect(html).not.toContain('wb-row-markers');
    expect(html).not.toContain('wb-marker is-');
    expect(html).not.toContain('wb-row-idx');
    expect(html).not.toContain('c-badge');
    expect(html).not.toContain(' title="');
    expect(html).not.toMatch(/ title=/);
    // Only slots with gear render the rail (rows 0–4; row 5 is empty).
    expect((html.match(/class="wb-row-gear"/g) ?? []).length).toBe(5);
    // The inspect button is an empty sibling overlay — gear/note InfoTip buttons are never nested inside it.
    for (const row of [row0, row1, row2, row3, row4]) {
      expect(row).toMatch(/<button type="button" class="wb-row-creature" aria-label="Inspect Slot \d+ creature [^"]+"><\/button>/);
      expect(row).not.toMatch(/<button[^>]*class="wb-row-creature"[^>]*>(?:(?!<\/button>)[^])*<button/);
      expect(row).not.toMatch(/<button[^>]*wb-gear-badge[^>]*>(?:(?!<\/button>)[\s\S])*<button/);
    }

    // Row 0: four cells in kind order + relic/artifact/nether/gems classes & labels.
    expect(gearCells(row0)).toEqual([
      { cls: 'is-relic', label: `Relic bearer — ${RELIC.name}` },
      { cls: 'is-artifact', label: 'Artifact planned' },
      { cls: 'is-nether-on', label: 'Nether blueprint on — entries planned' },
      { cls: 'is-gems', label: '2 Spell Gems socketed' },
    ]);
    expect(row0).not.toContain(ARBITER.name);
    expect(row0).toContain('gi-relic');
    expect(row0).toMatch(/src="[^"]*sprites\/icons\/relics\/[^"]+\.png"/);
    expect(row0).toContain('lucide-hammer');
    expect(row0).toContain('lucide-sparkles');
    expect(row0).toContain('lucide-gem');
    expect(row0).toContain('<span class="wb-gear-count">2</span>');
    // Sprite stays clean: only the fusion mini-sprite / equip motion / empty placeholder, no badges.
    const spriteSlice = row0.slice(row0.indexOf('wb-row-sprite-wrap'), row0.indexOf('wb-row-creature-text'));
    expect(spriteSlice).not.toContain('info-tip');
    expect(spriteSlice).not.toContain('wb-gear');
    expect(spriteSlice).not.toContain('<button');
    // Gear rail sits at the right edge of the creature cell (after meta line, before trait tiles).
    const metaStart = row0.indexOf('class="wb-row-meta"');
    const gearStart = row0.indexOf('wb-row-gear');
    const traitsStart = row0.indexOf('wb-row-traits');
    expect(gearStart).toBeGreaterThan(metaStart);
    expect(gearStart).toBeLessThan(traitsStart);
    // Slot note icon sits at the END of the .wb-row-meta line (after meta text and personality), 11px FileText.
    const metaSlice = row0.slice(metaStart, gearStart);
    const metaTextAt = metaSlice.indexOf('wb-row-meta-text');
    const personalityAt = metaSlice.indexOf('wb-row-personality');
    const noteAt = metaSlice.indexOf('wb-row-meta-note');
    expect(metaTextAt).toBeGreaterThan(-1);
    expect(personalityAt).toBeGreaterThan(metaTextAt);
    expect(noteAt).toBeGreaterThan(personalityAt);
    expect(metaSlice).toContain('<span class="wb-row-meta-text">Angel · RD 25</span>');
    expect(metaSlice).toMatch(/class="info-tip is-plain wb-row-meta-note"><button[^>]*class="[^"]*c-meta-note"[^>]*aria-label="Slot note exists"/);
    expect(metaSlice).toMatch(/lucide-file-text[^>]*>|<svg[^>]*width="11"[^>]*height="11"[^>]*class="lucide lucide-file-text"/);
    // Personality is a compact +/- stat icon chip (no gold name text), InfoTip sibling content/aria includes name+effect.
    const persSlice = metaSlice.slice(personalityAt, noteAt);
    expect(persSlice).toContain('wb-pers-pair');
    expect(persSlice).toContain('wb-pers-stat is-up');
    expect(persSlice).toContain('wb-pers-stat is-down');
    expect(persSlice).toContain('data-icon-id="health"');
    expect(persSlice).toContain('data-icon-id="attack"');
    expect(persSlice).toContain('>+</span>');
    expect(persSlice).toContain('>−</span>');
    expect(persSlice).not.toContain('>Lazy<');
    expect(row0.slice(0, metaStart)).not.toContain('c-meta-note');

    // Row 1: 3 cells; artifact from artifactTraitId; nether-off label/class; singular gem label/count.
    expect(gearCells(row1)).toEqual([
      { cls: 'is-artifact', label: 'Artifact planned' },
      { cls: 'is-nether-off', label: 'Nether blueprint off — entries kept' },
      { cls: 'is-gems', label: '1 Spell Gem socketed' },
    ]);
    expect(row1).toContain('<span class="wb-gear-count">1</span>');
    expect(row1).not.toContain('c-meta-note');

    // Row 2: single nether-on cell without entries.
    expect(gearCells(row2)).toEqual([{ cls: 'is-nether-on', label: 'Nether blueprint on' }]);

    // Row 3: single artifact-planned cell.
    expect(gearCells(row3)).toEqual([{ cls: 'is-artifact', label: 'Artifact planned' }]);

    // Row 4: single gems cell with plural label + count.
    expect(gearCells(row4)).toEqual([{ cls: 'is-gems', label: '2 Spell Gems socketed' }]);
    expect(row4).toContain('<span class="wb-gear-count">2</span>');

    // Pure helpers back the DOM order and artifact-planned condition.
    expect(rosterArtifactPlanned(build.party[0])).toBe(true);
    expect(rosterArtifactPlanned(build.party[1])).toBe(true);
    expect(rosterArtifactPlanned(build.party[2])).toBe(false);
    expect(rosterBadgeKinds(build.party[0], 0, build.relics)).toEqual(['relic', 'artifact', 'nether', 'gems']);
    expect(rosterBadgeKinds(build.party[2], 2, build.relics)).toEqual(['nether']);
  });

  it('keeps Option D roster CSS (no slot index, wider name-first cell, 2×2 gear rail, single class rail, touch-only reorder)', () => {
    const css = fs.readFileSync(new URL('./workbench.css', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    expect(css).not.toContain('.wb-row-markers');
    expect(css).not.toContain('.wb-marker');
    expect(css).not.toContain('.wb-row-idx');
    expect(css).not.toContain('.wb-row-classrail-seg');
    expect(css).not.toContain('.c-badge');
    expect(css).not.toContain('.wb-insp-personality-select');
    expect(css).not.toContain('.wb-insp-personality-note');
    expect(css).toContain('/* v5.1 Option D: grip | name-first creature cell (with 2×2 gear rail) | 3×6 trait grid. */');
    expect(css).toMatch(/\.wb-row-main \{[^}]*grid-template-columns: 12px minmax\(230px, 272px\) minmax\(0, 1fr\);/);
    expect(css).toContain('.wb-row-creature-wrap {');
    expect(css).toContain('.wb-row-creature-view {');
    expect(css).toContain('  .wb-row-main { grid-template-columns: 12px minmax(230px, 272px) minmax(0, 1fr); gap: 3px; }');
    expect(css).toContain('  .wb-row-main { grid-template-columns: 12px minmax(220px, 250px) minmax(0, 1fr); gap: 3px; }');
    for (const selector of [
      '.wb-row-classrail', '.wb-row-gear', '.wb-gear-badge.is-relic', '.wb-gear-badge.is-artifact',
      '.wb-gear-badge.is-nether-on', '.wb-gear-badge.is-nether-off', '.wb-gear-badge.is-gems', '.wb-gear-count',
      '.wb-row-personality', '.wb-pers-pair', '.wb-pers-pop', '.wb-pers-matrix', '.wb-row-meta-note', '.c-meta-note',
    ]) expect(css, selector).toContain(selector);
    expect(css).toContain('grid-template-columns: repeat(2, max-content);');
    expect(css).toContain('width: min(320px, calc(100vw - 24px));');
    expect(css).toContain('grid-template-columns: 34px repeat(5, minmax(0, 1fr));');
    expect(css).toMatch(/\.wb-row-reorder \{ display: none; align-items: center; gap: 2px; align-self: center; justify-self: end; \}/);
    expect(css).toMatch(/@media \(pointer: coarse\), \(max-width: 1023px\) \{\n  \.wb-row-reorder \{ display: inline-flex; \}/);
    expect(css).toContain('.wb-row-main > .wb-row-creature-wrap { grid-column: 1; grid-row: 1; }');
    expect(css).toContain('.wb-row-main > .wb-row-reorder { grid-column: 2; grid-row: 1; }');
    expect(css).toContain('.wb-row-main > .wb-row-traits { grid-column: 1 / -1; grid-row: 2; }');
    expect(css).not.toContain('.wb-row-main > .wb-row-creature {');
    expect(css).toMatch(/\.wb-row-creature-view \.wb-row-name\.is-empty \{ white-space: normal; \}/);
    // Tiles stay the unchanged 3-column repeat grid.
    expect(css).toContain('.wb-row-traits { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 4px; min-width: 0; }');
  });

  it('keeps rows and mobile Inspector access independent of the removed roster header', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Roster no header');
    build.party[0] = slotWith(AEGIS.id, SMOKE.id, { notes: 'Peek note' });
    const html = render(inRouter(createElement(Roster, {
      build, data, index, issues: [], activeSlot: 0, activeTrait: 'innate', flash: null,
      onSelectSlot: () => {}, onHoverTrait: () => {}, onOpenPicker: () => {}, onReorderSlot: () => {}, hasSpec: true,
    })));
    expect(html).toContain('class="wb-roster"');
    expect(html).toContain('class="wb-row');
    expect((html.match(/data-slot-index="/g) ?? []).length).toBe(6);
    expect(html).not.toContain('wb-roster-head');
    expect(html).not.toContain('>Party roster<');
    expect(html).not.toContain('Open Inspector panel');
    expect(html).not.toContain('wb-insp-open');
  });
});

describe('Workbench motion pack', () => {
  it('keeps timings in the motion budget and lands count-up, rail and class-rail helpers exactly', () => {
    expect(CHUTE_TOTAL_MS).toBeGreaterThanOrEqual(280);
    expect(CHUTE_TOTAL_MS).toBeLessThanOrEqual(340);
    expect(RAIL_GLIDE_MS).toBeGreaterThanOrEqual(200);
    expect(RAIL_GLIDE_MS).toBeLessThanOrEqual(280);
    expect(STAT_COUNT_MS).toBeGreaterThanOrEqual(200);
    expect(STAT_COUNT_MS).toBeLessThanOrEqual(240);
    expect(STAT_FLASH_MS).toBeLessThanOrEqual(600);
    expect(TRAIT_COLLAPSE_MS).toBeGreaterThanOrEqual(160);
    expect(TRAIT_COLLAPSE_MS).toBeLessThanOrEqual(200);
    expect(TRAIT_STAMP_MS).toBeGreaterThanOrEqual(100);
    expect(TRAIT_STAMP_MS).toBeLessThanOrEqual(150);
    expect(CHECK_ROLL_MS).toBeGreaterThanOrEqual(100);
    expect(CHECK_ROLL_MS).toBeLessThanOrEqual(180);

    // Count-up: starts at the old value, is monotonic, and ends at the exact target.
    expect(countUpValue(412, 455, 0)).toBe(412);
    expect(countUpValue(412, 455, 1)).toBe(455);
    expect(countUpValue(412, 455, 2)).toBe(455);
    expect(countUpValue(412, 455, -1)).toBe(412);
    expect(countUpValue(412, 412, 0.5)).toBe(412);
    let prev = 412;
    for (let p = 0.1; p < 1; p += 0.1) {
      const next = countUpValue(412, 455, p);
      expect(next).toBeGreaterThanOrEqual(prev);
      expect(next).toBeLessThanOrEqual(455);
      prev = next;
    }
    expect(countUpValue(455, 412, 0.5)).toBeLessThan(455);
    expect(countUpValue(455, 412, 1)).toBe(412);

    // Initial mount, unchanged values and reduced motion never animate.
    expect(shouldAnimateSwap(null, 'a', false, false)).toBe(false);
    expect(shouldAnimateSwap('a', 'a', true, false)).toBe(false);
    expect(shouldAnimateSwap('a', 'b', true, false)).toBe(true);
    expect(shouldAnimateSwap('a', 'b', true, true)).toBe(false);
    expect(shouldAnimateSwap('a', null, true, false)).toBe(true);
    expect(shouldCountUp(10, 10, true, false)).toBe(false);
    expect(shouldCountUp(10, 12, false, false)).toBe(false);
    expect(shouldCountUp(10, 12, true, true)).toBe(false);
    expect(shouldCountUp(10, 12, true, false)).toBe(true);

    expect(railStyle(116, 58)).toEqual({ transform: 'translateY(116px)', height: '58px' });
    expect(railStyle(12.345, 57.891)).toEqual({ transform: 'translateY(12.35px)', height: '57.89px' });
    expect(railStyle(-5, Number.NaN)).toEqual({ transform: 'translateY(0px)', height: '0px' });

    expect(classRailColors('Chaos', 'Life', true)).toEqual({
      primary: 'var(--class-chaos)', fusion: 'var(--class-life)',
    });
    expect(classRailColors('Nature', 'Death', false)).toEqual({
      primary: 'var(--class-nature)', fusion: null,
    });
    expect(classRailColors('Unknown', null, true)).toEqual({
      primary: 'var(--muted-foreground)', fusion: null,
    });
  });

  it('renders rail, class rails, sprite sockets and trait chip bodies on mount with zero motion hooks', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Motion Roster');
    build.party[0] = slotWith(AEGIS.id, SMOKE.id);
    build.party[1] = slotWith(SMOKE.id, null);
    const html = render(inRouter(createElement(Roster, {
      build, data, index, issues: [], activeSlot: 1, activeTrait: 'innate', flash: null,
      onSelectSlot: () => {}, onHoverTrait: () => {}, onOpenPicker: () => {}, onReorderSlot: () => {}, hasSpec: true,
    })));
    expect(html).toContain('class="wb-roster-list-wrap"');
    expect(html).toMatch(/class="wb-roster-rail is-instant"[^>]*aria-hidden="true"[^>]*data-rail-slot="1"/);
    expect(html).not.toContain('data-rail-slot="0"');
    expect((html.match(/class="wb-row-classrail"/g) ?? []).length).toBe(2);
    // Option D: single primary-class rail only (no split primary/fusion segments).
    const fusedRail = classRailColors(AEGIS.klass, SMOKE.klass, true);
    const singleRail = classRailColors(SMOKE.klass, null, false);
    expect(fusedRail.fusion).not.toBeNull();
    expect(html).toContain(`style="background-color:${fusedRail.primary}"`);
    expect(html).toContain(`style="background-color:${singleRail.primary}"`);
    // Row 0 (fused with another class) still contributes only its single primary-class rail.
    expect(html.split(`style="background-color:${singleRail.primary}"`).length - 1).toBe(1);
    expect(html.split(`style="background-color:${fusedRail.primary}"`).length - 1).toBe(1);
    expect(html).not.toContain('wb-row-classrail-seg');
    expect(html).not.toContain('wb-row-idx');
    expect((html.match(/wb-row-sprite-sock/g) ?? []).length).toBe(2);
    expect((html.match(/wb-tslot-body/g) ?? []).length).toBe(18);
    for (const hook of ['is-enter', 'is-exit', 'is-leaving', 'is-stamp', 'is-flash', 'is-roll', 'is-pop']) {
      expect(html, hook).not.toContain(hook);
    }
    // Selected-row semantics stay intact with the glider.
    expect(html).toContain('wb-row is-selected');
    expect(html).toContain('aria-current="true"');
    expect(html).toContain('data-slot-index="1"');
  });

  it('renders Inspector stats at final DOM values and leaves Checks roll hooks off initial mount', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Motion Inspector');
    build.party[0] = slotWith(AEGIS.id, SMOKE.id);
    const stats = effectiveBaseStats(build.party[0], index)!;
    const html = render(inRouter(createElement(InspectorPanel, inspectorProps({ build, activeSlot: 0 }))));
    for (const key of ['health', 'attack', 'intelligence', 'defense', 'speed', 'total'] as const) {
      expect(html).toContain(`>${stats[key].toLocaleString('en-US')}<`);
    }
    expect(html).toContain('wb-insp-stat-v');
    expect(html).not.toContain('is-flash');
    expect(html).not.toContain('is-stamp');
    expect(html).not.toContain('is-leaving');
    expect(html).not.toContain('is-roll');
    expect(html).not.toContain('is-pop');
    expect(html).toMatch(/class="wb-tab-count is-ok">0<\/span>/);

    const issue: ValidationIssue = {
      id: 'slot-1-gems-overflow', severity: 'error', scope: 'slot', slotIndex: 0, field: 'gems',
      message: 'Slot 1: 4 Spell Gems listed, but only 3 slots are available.',
    };
    const withIssue = render(inRouter(createElement(InspectorPanel, inspectorProps({
      build, activeSlot: 0, issues: [issue], slotIssues: [issue],
    }))));
    expect(withIssue).toMatch(/class="wb-tab-count is-warn">1<\/span>/);
    expect(withIssue).not.toContain('is-roll');
    const checks = render(inRouter(createElement(ChecksBody, {
      build, data, index, activeSlot: 0, issues: [issue], onGoToIssue: () => {},
    })));
    expect(checks).toMatch(/<strong>1<\/strong>/);
    expect(checks).not.toContain('is-roll');
  });

  it('keeps reduced-motion end states in workbench CSS', () => {
    const css = fs.readFileSync(new URL('./workbench.css', import.meta.url), 'utf8');
    const reducedIndex = css.lastIndexOf('@media (prefers-reduced-motion: reduce)');
    expect(reducedIndex).toBeGreaterThan(0);
    const reduced = css.slice(reducedIndex);
    for (const selector of [
      '.wb-row-chute-sprite.is-enter', '.wb-row-chute-sprite.is-exit', '.wb-tslot-body.is-leaving',
      '.wb-tslot-body.is-stamp', '.wb-insp-trait.is-leaving', '.wb-insp-trait.is-stamp',
      '.wb-insp-stat-v.is-flash', '.wb-tab-count.is-roll', '.wb-tab-count.is-pop',
      '.wb-check-stat strong.is-roll', '.wb-roster-rail', '.wb-row-classrail',
    ]) expect(reduced, selector).toContain(selector);
    expect(reduced).toContain('animation: none !important');
    expect(reduced).toContain('transition: none !important');
  });
});

describe('TeamWorkspace boxes + BoxInspector', () => {
  it('renders header-free grouped boxes with click-to-open visual summaries and leaves notes out of boxes', () => {
    const build = richBuild();
    build.party[0].notes = 'Slot note text';
    const html = render(inRouter(createElement(TeamWorkspace, teamProps(build, { selectedBox: { box: 'macros', slotIndex: 0 } }))));
    for (const chrome of [
      'teamw-group-head', 'teamw-box-head', 'teamw-box-head-main', 'teamw-group-count',
      'teamw-box-actions', 'wb-box-head', 'wb-box-title', 'wb-box-meta', 'wb-box-acq',
      'wb-box-extra', 'class="wb-box-note"', 'wb-box-inline-actions',
    ]) expect(html, chrome).not.toContain(chrome);
    expect(html).not.toContain('Creature &amp; Spec');
    expect(html).not.toContain('>Loadout<');
    expect(html).not.toContain('>Build-wide<');
    expect(html).not.toContain('2 boxes');
    expect(html).not.toContain('3 boxes');
    expect(html).not.toContain('5 boxes');
    expect(html).not.toMatch(/role="tab"/);
    expect(html).not.toContain('teamw-tabs');
    expect(html).not.toContain('teamw-panel');
    expect(html).not.toContain('<details');
    const boxOrder = [...html.matchAll(/data-box="([^"]+)"/g)].map((m) => m[1]);
    expect(boxOrder).toEqual(['artifact', 'nether', 'gems', 'relics', 'cards', 'guilds', 'macros', 'notes', 'spec']);
    expect(html).not.toContain('data-box="slot"');
    expect(html).toContain('data-selected-box="macros"');
    expect(html).toMatch(/wb-box is-macros is-selected/);
    expect(html).not.toContain('Rarity 600');
    expect(html).toContain('2 traits · 2 spells');
    expect(html).toContain(TRAIT_1.name);
    expect(html).toContain(FIREBALL.name);
    expect(html).toContain('4 / 8');
    expect(html).toContain('wb-pip is-on');
    expect(html).not.toContain('Plan a Nether Stone');
    expect(html).not.toContain('Rarity budget');
    expect(html).not.toContain('Match rarity');
    expect(html).not.toContain('How Nether Stones work');
    expect(html).toContain('Build notes strategy');
    for (const note of ['Artifact note text', 'Nether note text', 'Gems note text', 'Relic note text', 'Card note text', 'Guild note text']) {
      expect(html, note).not.toContain(note);
    }
    expect(html).not.toContain('class="notefield');
    expect(html).not.toContain('Slot note text');
    for (const label of ['Relics', 'Netherstone', 'Artifact', 'Spell Gems', 'Cards', 'Guilds', 'Macros', 'Build notes', 'Spec &amp; Perks']) {
      expect(html).toContain(`aria-label="${label} — open in Inspector"`);
    }
    expect(html).not.toContain('aria-label="Slot note — open in Inspector"');
    expect((html.match(/class="wb-box-main"/g) ?? []).length).toBe(9);
    expect(html).toContain('2 macros saved');
    expect(html).toContain('Healing Triage');
    expect(html).toContain('Trait Watch');
    expect(html).toContain(`2 / 20 lines · If any ally has &lt; 20% Health, cast ${HEALING.name} on that creature`);
    expect(html).toContain(`1 / 20 lines · If any enemy trait: ${TRAIT_1.name}, defend`);
    expect(html).not.toContain('Add macro');
    expect(html).not.toContain('Choose relic');
    expect(html).not.toContain('+ Add card set');
    expect(html).not.toContain('Copy gear');
    expect(html).not.toContain('Paste gear');
    expect(html).not.toContain('wb-slot-menu');
    expect(html).not.toContain('SLOT 01');
    expect(html).not.toContain('5 boxes');
    expect(html).not.toContain('Relics · Cards · Guilds · Macros · Build notes');
    expect(html).not.toContain('3 groups · boxes visible');
    expect(html).not.toContain('wb-box-foot');
    expect(html).not.toContain('wb-box-open');
    expect(html).not.toContain('Open in Inspector <');
    expect(html).not.toContain('data-macros-detail');
    expect(html).not.toContain('In-game guide (5 pages');
    expect(html).not.toContain('data-team-tab="acquisition"');
    expect(html).not.toMatch(/>Acquisition</);
    expect(html).not.toContain('role="dialog"');
    expect(html).toContain('data-icon-kind="spec"');
    expect(html).toContain('data-icon-kind="class"');

    const specsBuild = createEmptyBuild(data.meta.snapshot, 'Spec Box');
    specsBuild.specializationId = SPEC.id;
    const specBox = render(inRouter(createElement(TeamWorkspace, teamProps(specsBuild))));
    expect(specBox).toContain(SPEC.name);
    expect(specBox).toContain('0 pts · Anointment');
    expect(specBox).not.toContain('0 pts · 0/');
    expect(specBox).not.toMatch(/\d+\/\d+ perks ranked/);
    expect(specBox).toContain('wb-box-chip is-muted');
    expect(specBox).toContain('No perks ranked');
    expect(specBox).not.toContain('wb-spec-meters');
    expect(specBox).not.toContain('0/5 cap');
    expect(specBox).not.toContain('>0/1<');
    expect(specBox).not.toContain('setup-body');
    expect(specBox).not.toContain('Max normal');
    expect(specBox).not.toContain('Include Ascension');
    expect(specBox).not.toContain('Recommended picks');
    expect(specBox).not.toContain('>Setup<');

    // Rank pips + anointment cap variant (Hell Knight demo data: 691 pts, 8/16 ranked, 5/5 cap, ascension 1/1).
    const hkSpec = data.specs.find((s) => s.id === 'spec:hell-knight')!;
    const hkPerk = (slug: string) => data.perks.find((p) => p.id === `perk:hell-knight:${slug}`)!;
    const otherAnointed = data.perks.filter((p) => p.anointmentEligible && p.specId !== hkSpec.id).slice(0, 2);
    const hkBuild = createEmptyBuild(data.meta.snapshot, 'Spec Box HK');
    hkBuild.specializationId = hkSpec.id;
    const hkRanks: Record<string, number> = {
      [hkPerk('enduring-rage').id]: 1,
      [hkPerk('magma-diver').id]: 1,
      [hkPerk('reckless-abandon').id]: 1,
      [hkPerk('death-sentence').id]: 30,
      [hkPerk('executioner').id]: 50,
      [hkPerk('indomitable').id]: 1,
      [hkPerk('dreadnaught').id]: 1,
      [hkPerk('hellion').id]: 1,
    };
    hkBuild.perkRanks = hkRanks;
    hkBuild.perkOrder = Object.keys(hkRanks);
    hkBuild.anointments = [
      hkPerk('enduring-rage').id, hkPerk('magma-diver').id, hkPerk('reckless-abandon').id,
      otherAnointed[0].id, otherAnointed[1].id,
    ];
    const hkHtml = render(inRouter(createElement(TeamWorkspace, teamProps(hkBuild))));
    expect(hkHtml).toContain('Hell Knight');
    expect(hkHtml).toContain('691 pts · 8/16 perks ranked · Fury');
    expect(hkHtml).toContain('sprites/icons/specs/hell-knight.png');
    expect(hkHtml).toContain('data-icon-kind="spec"');
    expect(hkHtml).toContain('wb-spec-meters');
    expect(hkHtml).toContain('wb-spec-meter is-violet');
    expect(hkHtml).toContain('wb-spec-meter is-gold');
    expect(hkHtml).toContain('Anointments');
    expect(hkHtml).toContain('Ascension');
    expect(hkHtml).toContain('wb-spec-meter-v">5/5 cap</span>');
    expect(hkHtml).toContain('wb-spec-meter-v">1/1</span>');
    expect((hkHtml.match(/data-perk-id="/g) ?? []).length).toBe(4);
    expect([...hkHtml.matchAll(/data-perk-id="([^"]+)"/g)].map((m) => m[1])).toEqual([
      hkPerk('enduring-rage').id, hkPerk('magma-diver').id, hkPerk('reckless-abandon').id, hkPerk('death-sentence').id,
    ]);
    expect((hkHtml.match(/wb-spec-an-mark is-on/g) ?? []).length).toBe(3);
    expect(hkHtml).toContain('wb-spec-pips');
    expect(hkHtml).toContain('wb-spec-rankbar');
    expect(hkHtml).toMatch(/width:100%/);
    expect(hkHtml).toContain('>1/1</b>');
    expect(hkHtml).toContain('>30/30</b>');
    expect(hkHtml).toContain('wb-spec-foot');
    expect(hkHtml).toContain('>+4</span>');
    expect(hkHtml).toContain('more ranked');
    expect(hkHtml).not.toContain('Executioner');
    expect(hkHtml).not.toContain('wb-box-chips');

    const hkNoAsc = createEmptyBuild(data.meta.snapshot, 'Spec Box HK partial');
    hkNoAsc.specializationId = hkSpec.id;
    hkNoAsc.perkRanks = { [hkPerk('death-sentence').id]: 15 };
    const hkNoAscHtml = render(inRouter(createElement(TeamWorkspace, teamProps(hkNoAsc))));
    expect(hkNoAscHtml).toContain('45 pts · 1/16 perks ranked · Fury');
    expect(hkNoAscHtml).not.toContain('0/5 cap');
    expect(hkNoAscHtml).not.toContain('>0/1<');
    expect(hkNoAscHtml).not.toContain('wb-spec-meters');
    expect(hkNoAscHtml).toMatch(/width:50%/);
    expect(hkNoAscHtml).not.toContain('wb-spec-foot');
    expect(hkNoAscHtml).not.toContain('more ranked');

    const emptyMacros = richBuild();
    delete emptyMacros.macros;
    const emptyMacroHtml = render(inRouter(createElement(TeamWorkspace, teamProps(emptyMacros, { selectedBox: { box: 'macros', slotIndex: 0 } }))));
    expect(emptyMacroHtml).toContain('No macros saved');
    expect(emptyMacroHtml).not.toContain('2 saved');
    expect(emptyMacroHtml).not.toContain('Add macro');

    for (const box of ['spec', 'artifact', 'nether', 'gems', 'relics', 'cards', 'guilds', 'macros', 'notes'] as BoxKind[]) {
      const selected = render(inRouter(createElement(TeamWorkspace, teamProps(build, { selectedBox: { box, slotIndex: 0 } }))));
      expect(selected).toContain(`data-selected-box="${box}"`);
      expect(selected).toMatch(new RegExp(`wb-box is-${box} is-selected`));
    }

    const slotBuild = createEmptyBuild(data.meta.snapshot, 'Gear Boxes');
    slotBuild.party[2] = slotWith(SMOKE.id, null, {
      artifact: { typeId: ART_TYPE.id, tier: 10, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
      gems: [
        { spellId: FIREBALL.id, tier: 5, propertyIds: [null, null, null] },
        { spellId: null, tier: 1, propertyIds: [null, null, null] },
        { spellId: null, tier: 1, propertyIds: [null, null, null] },
      ],
    });
    slotBuild.party[0] = slotWith(AEGIS.id, null);
    const slotHtml = render(inRouter(createElement(TeamWorkspace, teamProps(slotBuild, { activeSlot: 2 }))));
    expect(slotHtml).not.toContain('SLOT 03');
    expect(slotHtml).toContain(FIREBALL.name);
    expect(slotHtml).not.toContain('wb-slot-menu-btn');
    expect(slotHtml).not.toContain('Copy gear');
    expect(slotHtml).not.toContain('Paste gear');
    expect(slotHtml).not.toContain('wb-gear-panel');
    expect(slotHtml).not.toContain('data-gear-tab=');
    expect(slotHtml).not.toContain('wb-row-more');
    expect(slotHtml).not.toContain('Aegis Angel');

    const relicBuild = createEmptyBuild(data.meta.snapshot, 'Relic Box');
    relicBuild.relics = [{ id: 'relic_plan_0', relicId: data.relics[0]!.id, bearer: 0, rank: 10 }];
    const relicHtml = render(inRouter(createElement(TeamWorkspace, teamProps(relicBuild))));
    expect(relicHtml).toContain(data.relics[0]!.name);
    expect(relicHtml).toContain('Piety');
    expect(relicHtml).not.toContain(`${data.relics[0]!.god} · ${data.relics[0]!.god}`);
    relicBuild.relics[0].bearer = 9;
    expect(render(inRouter(createElement(TeamWorkspace, teamProps(relicBuild))))).toContain('Invalid slot (9)');
  });

  it('renders pure visual box summaries with lean empty states and no inline notes or add controls', () => {
    const emptyBuild = createEmptyBuild(data.meta.snapshot, 'Empty Boxes');
    const emptyHtml = render(inRouter(createElement(TeamWorkspace, teamProps(emptyBuild))));
    for (const statusLine of [
      'No specialization', 'No Artifact planned', 'Netherstone off', 'No Spell Gems socketed',
      'No Relics planned', 'No card sets targeted', 'No Guild targets', 'No macros saved', 'No build notes',
    ]) expect(emptyHtml, statusLine).toContain(statusLine);
    for (const helper of [
      'Specs, perks and Anointments open in the Inspector.',
      'Choose a type, tier and materials in the Inspector.',
      'Open the Netherstone builder to set rarity',
      'open the builder to choose spells',
      'Open Relics in the Inspector',
      'Open Cards in the Inspector',
      'Open Guilds in the Inspector',
      'Plan verbatim macro lines',
      'Build strategy, turn order or swap reminders',
      'Creature &amp; slot commentary',
      'No slot note yet.',
      'wb-box-foot', 'wb-box-open', 'teamw-group-hint', 'teamw-box-groups-meta',
      'wb-box-head', 'wb-box-extra', 'class="wb-box-note"', 'notefield',
      'Choose relic', '+ Add card set', 'Add macro',
    ]) expect(emptyHtml, helper).not.toContain(helper);
    expect((emptyHtml.match(/class="wb-box-main"/g) ?? []).length).toBe(9);
    expect((emptyHtml.match(/class="wb-box-empty"/g) ?? []).length).toBe(9);
    expect((emptyHtml.match(/class="wb-box-empty-ico"/g) ?? []).length).toBe(9);
    expect(emptyHtml).toMatch(/wb-box-empty-ico[^>]*><svg/);
    // Zero-value fractions stay hidden on empty Sheet boxes.
    for (const zeroFraction of ['0 / 3', '0 / 8', '0/5 cap', '>0/1<', 'SLOTS', 'Slots']) {
      expect(emptyHtml, zeroFraction).not.toContain(zeroFraction);
    }
    expect(emptyHtml).not.toContain('wb-box-pips-row');

    // Enabled Nether with no traits/spells/extra slots hides zero fractions and still stands alone.
    const emptyNether = createEmptyBuild(data.meta.snapshot, 'Empty Nether');
    emptyNether.party[0] = slotWith(null, null, {
      nether: { enabled: true, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' },
    });
    const emptyNetherHtml = render(inRouter(createElement(TeamWorkspace, teamProps(emptyNether))));
    for (const zero of ['0 / 8', '0 traits', '0 spells']) expect(emptyNetherHtml, zero).not.toContain(zero);
    expect(emptyNetherHtml).toContain('No traits, spells or extra slots');
    emptyNether.party[0].nether = { ...emptyNether.party[0].nether, traitIds: [TRAIT_1.id, null, null], extraGemSlots: 2 };
    const partialNetherHtml = render(inRouter(createElement(TeamWorkspace, teamProps(emptyNether))));
    expect(partialNetherHtml).toContain('1 trait');
    expect(partialNetherHtml).not.toContain('0 spells');
    expect(partialNetherHtml).toContain('2 / 8');

    const rich = richBuild();
    const richHtml = render(inRouter(createElement(TeamWorkspace, teamProps(rich))));
    for (const visual of [
      'wb-box-tiles', 'wb-box-tile-ico', 'wb-box-rankbar',
      'wb-box-tier-chips', 'wb-box-arttype', 'wb-box-note-preview', 'wb-box-rank-pill',
    ]) expect(richHtml, visual).toContain(visual);
    expect(richHtml).toContain('sprites/');
    expect((richHtml.match(/class="wb-box-main"/g) ?? []).length).toBe(9);
    expect(richHtml).not.toContain('wb-box-foot');
    expect(richHtml).not.toContain('wb-box-extra');
    expect(richHtml).not.toContain('class="wb-box-note"');
    expect(richHtml).not.toContain('notefield');
    expect(richHtml).not.toContain('Choose relic');
    expect(richHtml).not.toContain('+ Add card set');
    expect(richHtml).not.toContain('Add macro');
    expect(richHtml).toContain('Build notes strategy');
    expect(richHtml).not.toContain('class="wb-box-empty"');
    expect(richHtml).toMatch(/wb-box-pip-count">2 \/ \d+</);
    expect(richHtml).toContain('4 / 8');

    const css = fs.readFileSync(new URL('./teamWorkspace.css', import.meta.url), 'utf8');
    const mainRule = /\.wb-box-main\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(mainRule).toContain('flex: 1 1 auto');
    const bodyRule = /\.wb-box-body\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(bodyRule).toContain('flex: 1 1 auto');
    const emptyRule = /\.wb-box-empty\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(emptyRule).toContain('flex: 1 1 auto');
    expect(emptyRule).toContain('border: 1px dashed');
  });

  it('maps every box focus to Inspector content, headers and nether/relic detail states', () => {
    const build = richBuild();
    const cases: { box: BoxKind; text: string[] }[] = [
      { box: 'spec', text: ['setup-body', 'Spec &amp; Perks', 'Cleric', 'Anointments', 'Perks', 'Change spec', 'data-setup-chosen'] },
      { box: 'artifact', text: ['Artifact type', 'Artifact tier', 'Artifact note text', ART_STAT.name] },
      { box: 'nether', text: ['Nether Stone', 'Rarity budget', 'Trait 1', 'Spell 1', 'Extra Spell Gem slots', 'Nether note text'] },
      { box: 'gems', text: ['Spell Gems', 'All gems → T15', 'Manual slots', 'Gems note text', FIREBALL.name] },
      { box: 'relics', text: ['Relics', 'Add Relic', 'Max relic ranks', RELIC.name, 'Bearer', 'Relic note text'] },
      { box: 'cards', text: ['Cards', 'Add Card', 'Max to Tier III', CARD.family, 'Card note text'] },
      { box: 'guilds', text: ['Guilds', 'Max to 50', GUILD.name, 'Guild note text', 'Target 12'] },
      {
        box: 'macros',
        text: [
          'data-macros-detail', 'Planning only; Atlas does not run macros.',
          'In-game guide (5 pages, verbatim)', 'data-guide-page="introduction"', 'A macro is a set of instructions',
          'data-guide-page="using-a-macro"', 'Assign Macro', 'Saved macros', '2 / 24 saved', 'Add macro',
          'Healing Triage', 'Trait Watch', 'data-macro-editor="macro_triage"', 'Edit Macro', '2 / 20 lines',
          'Add Line', 'Copy Macro', 'If any ally has &lt; 20% Health', `cast ${HEALING.name} on that creature`,
          'attack a random enemy', 'Not captured from the game (Unknown)',
        ],
      },
      { box: 'notes', text: ['Build notes', 'Build notes strategy', 'Item notes'] },
    ];
    for (const { box, text } of cases) {
      const html = renderInspectorWithBox(build, { box, slotIndex: 0 });
      for (const needle of text) expect(html, `${box} should contain ${needle}`).toContain(needle);
      expect(html).toContain('wb-insp-focus');
      expect(html).toContain(`data-box-focus="${box}"`);
      expect(html).toContain('wb-insp-back');
      expect(html).toContain('Back to Slot 01 · Aegis Angel creature');
      for (const tab of ['inspector', 'advisor', 'checks']) expect(html).toContain(`wb-tab-${tab}`);
      expect(html).not.toContain('wb-tab-sources');
    }
    for (const box of ['artifact', 'nether', 'gems', 'relics', 'cards', 'guilds', 'macros', 'notes', 'spec'] as BoxKind[]) {
      const header = boxFocusHeader({ box, slotIndex: 0 }, build, index);
      const expected = box === 'nether' ? 'netherstone' : box === 'notes' ? 'build notes' : box;
      expect(header.kicker.toLowerCase()).toContain(expected);
      expect(header.backLabel).toBe('Back to Slot 01 · Aegis Angel creature');
    }

    // Slot notes live in the Inspector creature view (when no box is focused).
    const slotNoteHtml = render(inRouter(createElement(InspectorPanel, inspectorProps({
      build, activeSlot: 0, boxFocus: null, onItemNoteChange: () => {},
    }))));
    for (const needle of [
      'Slot 01 note', 'Slot note text', 'Why this creature is here, swap reminders, off-class gem intent…',
      'Playbook + Submit.', 'maxLength="500"', 'class="notefield',
    ]) expect(slotNoteHtml, needle).toContain(needle);
    expect(slotNoteHtml).not.toContain('Slot 02 note');
    const otherSlotHtml = render(inRouter(createElement(InspectorPanel, inspectorProps({
      build, activeSlot: 1, boxFocus: null, onItemNoteChange: () => {},
    }))));
    expect(otherSlotHtml).toContain('Slot 02 note');
    expect(otherSlotHtml).not.toContain('Slot note text');
    expect(renderInspectorWithBox(build, { box: 'slot', slotIndex: 0 })).not.toContain('Slot note text');

    const nether = renderInspectorWithBox(build, { box: 'nether', slotIndex: 0 });
    for (const needle of [
      'class="wbn is-on"', 'Nether Stone', 'Rarity 600', 'Rarity budget', 'Match rarity', 'Trait 1', 'Trait 2', 'Trait 3',
      'Choose trait', 'Spell 1', 'Spell 2', 'Spell 3', 'Choose spell', 'Extra Spell Gem slots', '4 / 8',
      'Extra gem slots → 8', 'Netherstone note', 'Nether note text', 'How Nether Stones work', 'Plan a Nether Stone',
      'Change trait', 'Change spell', 'wb-source',
    ]) expect(nether, needle).toContain(needle);
    expect(nether).not.toContain('wb-src-btn');
    expect(nether).not.toContain('>Sources<');
    for (const banned of ['Budget guide, not a guarantee', 'not a guarantee.', 'Each extra slot adds', 'legacy Nether blueprint note', 'Each rank costs']) {
      expect(nether, banned).not.toContain(banned);
    }

    const off = richBuild();
    off.party[0].nether = { ...off.party[0].nether, enabled: false };
    const offHtml = renderInspectorWithBox(off, { box: 'nether', slotIndex: 0 });
    expect(offHtml).toContain('Plan a Nether Stone');
    expect(offHtml).toContain('Blueprint off');
    expect(offHtml).toContain('OFF');
    expect(offHtml).toContain('How Nether Stones work');
    expect(offHtml).not.toContain('Rarity budget');

    const relics = renderInspectorWithBox(build, { box: 'relics', slotIndex: 0 });
    for (const needle of [
      'Add Relic', 'data-relic-plan="relic_plan_0"', `aria-label="${RELIC.name} bearer"`, `Slot 01 — ${AEGIS.name}`,
      'Unattuned — no bearer', 'Rank 50', 'Relic note text', `+${data.rules.relicRules.statBonusPerRankPct}% ${RELIC.statBonus}/rank`,
    ]) expect(relics, needle).toContain(needle);
    expect(relics).not.toContain(`${RELIC.god} · ${RELIC.god}`);
    expect(relics).not.toContain(`${RELIC.title} · ${RELIC.god}`);
    const invalid = richBuild();
    invalid.relics[0].bearer = 9;
    const invalidHtml = renderInspectorWithBox(invalid, { box: 'relics', slotIndex: 0 });
    expect(invalidHtml).toContain('Invalid slot (9)');
    expect(invalidHtml).toContain('teamw-bearer-line');
    expect(renderInspectorWithBox(richBuild(), { box: 'artifact', slotIndex: 0 })).toContain('notefield');
  });

  it('renders macro builder line caps, incomplete guidance and verbatim guide pages', () => {
    const build = richBuild();
    build.macros = [
      {
        id: 'macro_full', name: 'Full Macro',
        lines: Array.from({ length: 20 }, () => ({
          testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '20', actionId: 'attack', actionParam: 'random-enemy',
        })),
      },
      { id: 'macro_draft', name: 'Draft Macro', lines: [{ testGroupId: 'ally', conditionId: 'has-buff', actionId: 'cast-on' }] },
    ];
    const fullHtml = renderInspectorWithBox(build, { box: 'macros', slotIndex: 0, itemId: 'macro_full' });
    expect(fullHtml).toContain('20 / 20 lines');
    expect(fullHtml).toContain('data-macro-line="19"');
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

describe('scoped roster peek card models', () => {
  const sectionTypes = (model: ReturnType<typeof buildPeekCardModel>) => model.sections.map((s) => s.type);
  const peekBuild = () => {
    const build = richBuild();
    build.party[0].notes = 'Peek note';
    build.party[0].personality = 'personality:lazy';
    return build;
  };

  it('full slot card includes every slot section with captions trimmed', () => {
    const build = peekBuild();
    const model = buildPeekCardModel(build.party[0], 0, null, data, index);
    expect(model.kicker).toBe('Slot 01');
    expect(model.name).toBe(AEGIS.name);
    expect(model.meta).toContain('Angel');
    expect(model.meta).toContain('RD 25');
    expect(sectionTypes(model)).toEqual(['stats', 'personality', 'trait', 'trait', 'artifact', 'nether', 'gems', 'notes']);
    const personality = model.sections.find((s) => s.type === 'personality');
    expect(personality).toMatchObject({ name: 'Lazy' });
    if (personality?.type === 'personality') {
      expect(personality.effect).toContain('+40% Health growth');
      expect(personality.effect).not.toContain('Game Codex');
      expect(personality.effect).not.toContain('baseline toggle');
    }
    const traits = model.sections.filter((s) => s.type === 'trait');
    expect(traits.map((t) => (t.type === 'trait' ? t.kicker : ''))).toEqual([
      'Innate trait', `Fused trait · via ${SMOKE.name}`,
    ]);
    const artifact = model.sections.find((s) => s.type === 'artifact');
    if (artifact?.type === 'artifact') {
      expect(artifact.name).toContain(ART_TYPE.name);
      expect(artifact.name).toContain('Tier 50');
      expect(artifact.name).toContain('post-50');
      expect(artifact.trait?.name).toBe(TRAIT_1.name);
      expect(artifact.spell).toBe(FIREBALL.name);
    }
    const nether = model.sections.find((s) => s.type === 'nether');
    if (nether?.type === 'nether') expect(nether.name).toContain('rarity 600');
    expect(model.sections.find((s) => s.type === 'notes')).toMatchObject({ text: 'Peek note' });
    expect(model.sections.find((s) => s.type === 'gems')).toMatchObject({ lines: expect.any(Array) });
    expect(model.sources.map((s) => s.key)).toEqual([
      'creature', 'trait-innate', 'fusion', 'trait-fused',
      'stat-0', 'trick-0', 'artifact-trait', 'artifact-spell',
      'nether-trait-0', 'nether-trait-1', 'nether-spell-0', 'nether-spell-1',
      'gem-0-spell', 'gem-1-spell',
    ]);
    expect(model.sources.find((s) => s.key === 'creature')?.claims).toEqual(AEGIS.acquisition);
    expect(model.sources.find((s) => s.key === 'trait-innate')?.claims).toEqual(AEGIS_TRAIT.acquisition);
    expect(model.sources.find((s) => s.key === 'fusion')?.claims).toEqual(SMOKE.acquisition);
    expect(model.sources.find((s) => s.key === 'trait-fused')?.claims).toEqual(SMOKE_TRAIT.acquisition);
    // Nether sources only exist while the blueprint is enabled.
    const netherOff = peekBuild();
    netherOff.party[0].nether = { ...netherOff.party[0].nether, enabled: false };
    const netherOffModel = buildPeekCardModel(netherOff.party[0], 0, null, data, index);
    expect(netherOffModel.sources.some((s) => s.key.startsWith('nether-'))).toBe(false);
  });

  it('innate tile card shows only creature stats, personality and innate trait', () => {
    const build = peekBuild();
    const model = buildPeekCardModel(build.party[0], 0, 'innate', data, index);
    expect(model.kicker).toBe('Slot 01');
    expect(model.name).toBe(AEGIS.name);
    expect(sectionTypes(model)).toEqual(['stats', 'personality', 'trait']);
    const trait = model.sections.find((s) => s.type === 'trait');
    expect(trait).toMatchObject({ kicker: 'Innate trait', name: AEGIS_TRAIT.name, text: AEGIS_TRAIT.text });
    expect(JSON.stringify(model.sections)).not.toContain('Nether stone');
    expect(JSON.stringify(model.sections)).not.toContain('Spell Gems');
    expect(JSON.stringify(model.sections)).not.toContain('Peek note');
    expect(JSON.stringify(model.sections)).not.toContain('Artifact');
    expect(sectionTypes(model)).not.toContain('artifact');
    expect(sectionTypes(model)).not.toContain('nether');
    expect(sectionTypes(model)).not.toContain('gems');
    expect(sectionTypes(model)).not.toContain('notes');
    expect(model.sources.map((s) => s.key)).toEqual(['creature', 'trait-innate']);
    expect(JSON.stringify(model.sources)).not.toContain(SMOKE.name);
    expect(JSON.stringify(model.sources)).not.toContain(FIREBALL.name);

    const unsetBuild = richBuild();
    const unsetModel = buildPeekCardModel(unsetBuild.party[0], 0, 'innate', data, index);
    const unsetPersonality = unsetModel.sections.find((s) => s.type === 'personality');
    expect(unsetPersonality).toMatchObject({ name: 'Unset', effect: null });
    const emptyModel = buildPeekCardModel(slotWith(null), 4, 'innate', data, index);
    expect(emptyModel).toMatchObject({ kicker: 'Slot 05', name: 'No creature', sections: [] });
    expect(emptyModel.sources).toEqual([]);
    const missingModel = buildPeekCardModel(slotWith('creature:not-in-snapshot'), 0, 'innate', data, index);
    expect(missingModel.sources).toMatchObject([{ key: 'creature', title: 'Unknown creature', claims: [] }]);
  });

  it('fused tile card shows only the partner creature stats and fused trait', () => {
    const build = peekBuild();
    const model = buildPeekCardModel(build.party[0], 0, 'fused', data, index);
    expect(model.kicker).toBe('Fused creature');
    expect(model.name).toBe(SMOKE.name);
    expect(model.meta).toBe('Chaos · Devil · RD 75');
    expect(sectionTypes(model)).toEqual(['stats', 'trait']);
    const stats = model.sections.find((s) => s.type === 'stats');
    if (stats?.type === 'stats') {
      expect(stats.stats.find((r) => r.key === 'health')?.value).toBe(SMOKE.baseStats!.health);
      expect(stats.stats.find((r) => r.key === 'total')?.value).toBe(SMOKE.baseStats!.total);
    }
    const trait = model.sections.find((s) => s.type === 'trait');
    expect(trait).toMatchObject({ kicker: 'Fused trait', name: SMOKE_TRAIT.name, text: SMOKE_TRAIT.text });
    expect(model.name).not.toContain(AEGIS.name);
    expect(sectionTypes(model)).not.toContain('personality');
    expect(sectionTypes(model)).not.toContain('artifact');
    expect(sectionTypes(model)).not.toContain('nether');
    expect(sectionTypes(model)).not.toContain('gems');
    expect(sectionTypes(model)).not.toContain('notes');
    expect(model.sources.map((s) => s.key)).toEqual(['fusion', 'trait-fused']);
    expect(JSON.stringify(model.sources)).not.toContain(AEGIS.name);
    expect(JSON.stringify(model.sources)).not.toContain(FIREBALL.name);

    const noPartner = buildPeekCardModel(slotWith(AEGIS.id), 0, 'fused', data, index);
    expect(noPartner).toMatchObject({ kicker: 'Fused creature', name: 'No fusion partner', sections: [] });
    expect(noPartner.sources).toEqual([]);
  });

  it('artifact tile card shows only the artifact plan and honest empty state', () => {
    const build = peekBuild();
    const model = buildPeekCardModel(build.party[0], 0, 'artifact', data, index);
    expect(model.kicker).toBe('Artifact · Slot 01');
    expect(model.name).toBe(`${ART_TYPE.name} · Tier 50 + post-50`);
    expect(model.meta).toBe(AEGIS.name);
    expect(sectionTypes(model)).toEqual(['artifact']);
    const section = model.sections[0];
    if (section?.type === 'artifact') {
      expect(section.kicker).toBeNull();
      expect(section.statMods[0]).toContain(ART_STAT.name);
      expect(section.trickMods[0]).toContain(ART_TRICK.name);
      expect(section.trait).toMatchObject({ name: TRAIT_1.name, text: TRAIT_1.text });
      expect(section.spell).toBe(FIREBALL.name);
    }
    expect(JSON.stringify(model)).not.toContain(SMOKE.name);
    expect(sectionTypes(model)).not.toContain('stats');
    expect(sectionTypes(model)).not.toContain('personality');
    expect(sectionTypes(model)).not.toContain('trait');
    expect(sectionTypes(model)).not.toContain('nether');
    expect(sectionTypes(model)).not.toContain('gems');
    expect(sectionTypes(model)).not.toContain('notes');
    expect(model.sources.map((s) => s.key)).toEqual(['stat-0', 'trick-0', 'artifact-trait', 'artifact-spell']);
    expect(JSON.stringify(model.sources)).not.toContain(AEGIS.name);
    expect(JSON.stringify(model.sources)).not.toContain(SMOKE.name);
    expect(model.sources.some((s) => s.key.startsWith('gem-') || s.key.startsWith('nether-'))).toBe(false);
    // Artifact scope includes the artifact spell's claims but never creature/trait/nether/gem groups.
    expect(model.sources.find((s) => s.key === 'artifact-spell')?.claims).toEqual(FIREBALL.acquisition);
    const noArtifact = buildPeekCardModel(slotWith(AEGIS.id), 0, 'artifact', data, index);
    expect(noArtifact).toMatchObject({ kicker: 'Artifact · Slot 01', name: 'No Artifact planned', sections: [] });
    expect(noArtifact.sources).toEqual([]);
  });
});

describe('SlotMore + editors', () => {
  function moreProps(tab: 'artifact' | 'nether' | 'gems' | 'notes' = 'artifact') {
    const build = createEmptyBuild(data.meta.snapshot, 'More Test');
    build.party[0] = slotWith(AEGIS.id, null, {
      artifact: { typeId: ART_TYPE.id, tier: 10, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
      nether: { enabled: true, rarity: 0, traitIds: [data.traits[0].id, null, null], spellIds: [FIREBALL.id, null, null], extraGemSlots: 1, note: '' },
    });
    return {
      slot: build.party[0], slotIndex: 0, slotCount: 6, build, data, index, issues: [],
      patchSlot: () => {}, openPicker: () => {}, onOpenChecks: () => {},
      tools: emptyTools(), onRunMax: () => {}, activeTab: tab,
    };
  }

  it('flattens gear panes and renders nether/artifact blueprint states', () => {
    const artifact = renderToStaticMarkup(createElement(SlotMore, moreProps('artifact')));
    expect(artifact).toContain('wb-gear-panel');
    expect(artifact).not.toContain('role="tablist"');
    expect(artifact).toContain('Artifact');
    expect(artifact).not.toContain('data-gear-tab=');
    expect(artifact).toContain('Copy gear');
    expect(artifact).toContain('Paste gear');
    expect(artifact).toContain('aria-haspopup="menu"');
    expect(artifact).toContain('data-gear-panel="artifact"');
    expect(artifact).toContain('data-acc="artifactSlots"');
    expect(artifact).toContain('aria-expanded="true"');
    expect(artifact).not.toContain('Plan a Nether Stone');
    expect(artifact).not.toContain('Match rarity to estimate');
    expect(artifact).not.toContain('wb-more-grid');
    expect(artifact).not.toContain('wb-more-foot');
    expect(artifact).not.toContain('clamp-2');
    expect(renderToStaticMarkup(createElement(SlotMore, moreProps('artifact')))).not.toContain('wb-gear-close');

    const netherTab = renderToStaticMarkup(createElement(SlotMore, moreProps('nether')));
    for (const needle of [
      'data-gear-panel="nether"', 'data-wb-anchor="nether"', 'Nether Stone', 'Plan a Nether Stone',
      'Match rarity to estimate', 'Extra gem slots → 8', 'Artifact tier 50 + post-50 upgrade', 'Blueprint note',
    ]) expect(netherTab, needle).toContain(needle);
    expect(netherTab).not.toContain('Artifact type');
    expect(netherTab).not.toContain('clamp-2');

    const gemsTab = renderToStaticMarkup(createElement(SlotMore, moreProps('gems')));
    expect(gemsTab).toContain('data-gear-panel="gems"');
    expect(gemsTab).toContain('All gems → T15');
    expect(gemsTab).not.toContain('Plan a Nether Stone');
    const notesTab = renderToStaticMarkup(createElement(SlotMore, moreProps('notes')));
    for (const needle of ['data-gear-panel="notes"', 'wb-notes', 'Slot notes', 'No notes']) expect(notesTab).toContain(needle);
    expect(notesTab).not.toContain('>Empty<');

    const slot = slotWith(AEGIS.id);
    slot.artifact = { ...slot.artifact, typeId: ART_TYPE.id, tier: 10 };
    const artifactEditor = renderToStaticMarkup(createElement(ArtifactEditor, {
      slot, slotIndex: 0, data, index, patch: () => {}, openPicker: () => {}, onRequestMax: () => {},
    }));
    expect(artifactEditor).not.toContain('Match rarity to estimate');
    expect(artifactEditor).not.toContain('Extra gem slots → 8');
    expect(artifactEditor).toContain('Open Nether');
    expect(artifactEditor).toContain('Nothing planned');
    expect(artifactEditor).not.toContain('No Nether Stone planned');
    expect(artifactEditor).not.toContain('motion-unseal');
    expect(artifactEditor).not.toContain('clamp-2');
    const netherEditor = renderToStaticMarkup(createElement(NetherEditor, {
      slot, slotIndex: 0, data, index, patch: () => {}, openPicker: () => {}, onRequestMax: () => {},
    }));
    expect(netherEditor).toContain('Plan a Nether Stone');
    expect(netherEditor).toContain('Nether Slot locked');
    expect(netherEditor).toContain('How Nether Stones work');
    const artifactBoxBuild = createEmptyBuild(data.meta.snapshot, 'Artifact Trait');
    artifactBoxBuild.party[0] = slotWith(AEGIS.id, null, {
      artifact: { typeId: ART_TYPE.id, tier: 20, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null },
      artifactTraitId: TRAIT_1.id,
    });
    const boxHtml = render(inRouter(createElement(TeamWorkspace, teamProps(artifactBoxBuild))));
    expect(boxHtml).toContain(TRAIT_1.name);
    expect(boxHtml).toContain('Trait: ' + TRAIT_1.name);
    expect(boxHtml).not.toContain('Change on Sheet');
    expect(boxHtml).toContain('data-wb-anchor="artifactTrait"');
    expect(renderToStaticMarkup(createElement(ArtifactEditor, {
      slot: artifactBoxBuild.party[0]!, slotIndex: 0, data, index, patch: () => {}, openPicker: () => {},
    }))).not.toContain('Change on Sheet');
  });

  it('renders gem cards, All gems T15 enable/disable and overflow removal banner', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Gem Editor');
    const slot = slotWith(AEGIS.id);
    slot.gems[0] = { spellId: FIREBALL.id, tier: 5, propertyIds: [null, null, null] };
    build.party[0] = slot;
    const props = {
      build, slot, slotIndex: 0, data, index, patch: () => {}, openPicker: () => {},
      onMaxGems: () => {}, onRemoveGem: () => {}, onRemoveExtraGems: () => {},
    };
    const html = renderToStaticMarkup(createElement(GemEditor, props));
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
    expect(renderToStaticMarkup(createElement(GemEditor, props))).toMatch(/wb-gem-maxall[^>]*disabled/);

    slot.gems = Array.from({ length: 6 }, () => ({ spellId: FIREBALL.id, tier: 1, propertyIds: [null, null, null] }));
    const overflow = renderToStaticMarkup(createElement(GemEditor, props));
    expect((overflow.match(/is-over-capacity/g) ?? []).length).toBeGreaterThan(0);
    expect(overflow).toContain('wb-gem-remove-extra');
    expect(overflow).toContain('Remove extra');
    expect(overflow).toContain('wb-gem-remove has-label');
    expect(overflow).toMatch(/Remove extra Gem \d+ — over capacity/);
    expect(overflow).toContain('Duplicate and off-class gems are warnings only.');
    expect(overflow).not.toContain('By default a creature cannot equip duplicate copies');
    expect(overflow).not.toContain('Warnings, not errors');
  });

  it('renders inline gem property chips, curated filled effects, capacity hints and searchable family groups', () => {
    const choices = gemPropertyChoices(data);
    expect(choices.length).toBe(data.gemProps.length);
    expect(new Set(choices.map((choice) => choice.family)).size).toBe(7);
    const attack = choices.find((choice) => choice.prop.name === 'Chance to Attack')!;
    expect(attack.effect).toBe('Creature has a chance to attack a random enemy after it casts the spell.');
    expect(attack.jewel).toBe('Bloodstone');
    expect(attack.god).toBe('Torun');
    const damage = choices.find((choice) => choice.prop.name === 'Increased Damage')!;
    expect(damage.effect).toBe('The spell deals additional damage.');
    expect(filterGemPropertyGroups(choices, 'chance to attack').flatMap((group) => group.rows).map((row) => row.prop.name)).toContain('Chance to Attack');
    expect(filterGemPropertyGroups(choices, 'tenebris').flatMap((group) => group.rows).some((row) => row.prop.name === 'Cascading')).toBe(true);
    expect(filterGemPropertyGroups(choices, 'increased damage').flatMap((group) => group.rows).some((row) => row.prop.name === 'Increased Damage')).toBe(true);
    expect(filterGemPropertyGroups(choices, 'zzzznotpresent')).toEqual([]);
    expect(gemPropertyCapacityHint(0, [5, 10, 15])).toBe('Tier 5 opens slot 1');
    expect(gemPropertyCapacityHint(1, [5, 10, 15])).toBe('Tier 10 opens slot 2');
    expect(gemPropertyCapacityHint(2, [5, 10, 15])).toBe('Tier 15 opens slot 3');
    expect(gemPropertyCapacityHint(3, [5, 10, 15])).toBe('All 3 property slots open');
    const gem: { spellId: string | null; tier: number; propertyIds: (string | null)[] } = { spellId: null, tier: 10, propertyIds: [null, null, null] };
    expect(nextOpenPropertySlot(gem, 2)).toBe(0);
    gem.propertyIds[0] = 'gemprop:cascading';
    expect(nextOpenPropertySlot(gem, 2)).toBe(1);
    gem.propertyIds[1] = 'gemprop:increaseddamage';
    expect(nextOpenPropertySlot(gem, 2)).toBe(-1);

    const openHtml = renderToStaticMarkup(createElement(GemPropertyCombobox, {
      gem: { spellId: FIREBALL.id, tier: 10, propertyIds: [null, null, null] },
      gi: 0, openProps: 2, propertyTiers: [5, 10, 15], data, mode: 'add', slotGems: [],
      open: true, onOpenChange: () => {}, onPick: () => {},
    }));
    for (const needle of [
      'role="combobox"', 'role="listbox"', 'aria-autocomplete="list"', 'aria-activedescendant=',
      'aria-label="Add property to Gem 1"', 'Add property', 'Tier 15 opens slot 3',
      'Extra casts &amp; targets', 'Cast after actions', 'Follow-up actions', 'Class Swap',
      'Potency scaling', 'Spell power &amp; charges', 'Targeting &amp; utility',
      'Chance to Attack', 'Creature has a chance to attack a random enemy after it casts the spell.',
      'Increased Damage', 'The spell deals additional damage.', 'Bloodstone', 'Torun',
      'Aquamarine', 'Tenebris',
    ]) expect(openHtml, needle).toContain(needle);
    expect(openHtml.match(/role="group"/g)?.length ?? 0).toBeGreaterThanOrEqual(7);

    const dupHtml = renderToStaticMarkup(createElement(GemPropertyCombobox, {
      gem: { spellId: FIREBALL.id, tier: 5, propertyIds: ['gemprop:cascading', null, null] },
      gi: 0, openProps: 1, propertyTiers: [5, 10, 15], data, mode: 'add', slotGems: [],
      open: true, onOpenChange: () => {}, onPick: () => {},
    }));
    expect(dupHtml).toContain('In this gem');
    const dupTag = /<button[^>]*data-prop-id="gemprop:cascading"[^>]*>/.exec(dupHtml)?.[0] ?? '';
    expect(dupTag).toContain('disabled');

    const noSlotHtml = renderToStaticMarkup(createElement(GemPropertyCombobox, {
      gem: { spellId: FIREBALL.id, tier: 1, propertyIds: [null, null, null] },
      gi: 0, openProps: 0, propertyTiers: [5, 10, 15], data, mode: 'add', slotGems: [],
      open: true, onOpenChange: () => {}, onPick: () => {},
    }));
    expect(noSlotHtml).toContain('No open slot');
    const noSlotOption = /<button[^>]*data-prop-id="[^"]+"[^>]*>/.exec(noSlotHtml)?.[0] ?? '';
    expect(noSlotOption).toContain('disabled');

    const changeHtml = renderToStaticMarkup(createElement(GemPropertyCombobox, {
      gem: { spellId: FIREBALL.id, tier: 5, propertyIds: ['gemprop:increaseddamage', null, null] },
      gi: 0, openProps: 1, propertyTiers: [5, 10, 15], data, mode: 'change', changeIndex: 0, slotGems: [],
      open: true, onOpenChange: () => {}, onPick: () => {},
    }));
    expect(changeHtml).toContain('aria-label="Change property 1 in Gem 1"');
    expect(changeHtml).toContain('Current');
    const currentTag = /<button[^>]*data-prop-id="gemprop:increaseddamage"[^>]*>/.exec(changeHtml)?.[0] ?? '';
    expect(currentTag).toContain('disabled');

    const build = createEmptyBuild(data.meta.snapshot, 'Gem Property Chips');
    const slot = slotWith(AEGIS.id);
    slot.gems[0] = { spellId: FIREBALL.id, tier: 5, propertyIds: ['gemprop:attackafter', null, null] };
    build.party[0] = slot;
    const gemHtml = renderToStaticMarkup(createElement(GemEditor, {
      build, slot, slotIndex: 0, data, index, patch: () => {}, openPicker: () => {},
    }));
    for (const needle of [
      'Tier 10 opens slot 2', 'Add property', 'Change', 'Chance to Attack',
      'Creature has a chance to attack a random enemy after it casts the spell.',
      'aria-label="Remove Chance to Attack from Gem 1"', 'wb-gemp-chip', 'wb-gemp-chip-x',
      'wb-source-trigger', `Sources for ${FIREBALL.name}:`, 'Sources for Chance to Attack:',
    ]) expect(gemHtml, needle).toContain(needle);
    expect(gemHtml).not.toContain('wb-src-btn');
    expect(gemHtml).not.toContain('Choose property');
    expect(gemHtml).not.toContain('1% Chance to Attack</p>');

    slot.gems[0] = { ...slot.gems[0], tier: 1 };
    const lockedHtml = renderToStaticMarkup(createElement(GemEditor, {
      build, slot, slotIndex: 0, data, index, patch: () => {}, openPicker: () => {},
    }));
    expect(lockedHtml).toContain('wb-gemp-chip is-locked');
    expect(lockedHtml).toContain('Tier 5 opens slot 1');
    expect(lockedHtml).toContain('Tier 5 unlocks this property slot; Checks flags it.');
    expect(lockedHtml).toContain('aria-label="Remove Chance to Attack from Gem 1"');
  });
});

describe('trimmed workbench prose', () => {
  it('keeps values/labels while removing stat, cost and capacity explanations', () => {
    const build = richBuild();
    const slot = build.party[0];
    const artifactHtml = renderToStaticMarkup(createElement(ArtifactEditor, {
      slot, slotIndex: 0, data, index, patch: () => {}, openPicker: () => {}, onRequestMax: () => {},
    }));
    expect(artifactHtml).toContain('Total Brimstone');
    for (const banned of ['step-priced', 'Blacksmith', 'Chaos Guild currency']) expect(artifactHtml, banned).not.toContain(banned);

    const gemHtml = renderToStaticMarkup(createElement(GemEditor, {
      build, slot, slotIndex: 0, data, index, patch: () => {}, openPicker: () => {},
    }));
    expect(gemHtml).toContain('Manual slots');
    for (const banned of ['Optional manual override for temporary', 'Ethereal/temporary gems are never counted automatically']) {
      expect(gemHtml, banned).not.toContain(banned);
    }

    const pickerHtml = render(inRouter(createElement(DockPicker, {
      request: { kind: 'creature', slotIndex: 0 }, view: describePicker({ kind: 'creature', slotIndex: 0 }, build, data, index, buildPickerItemSets(data, index))!,
      build, data, index, creatureIndex: buildCreatureSearchIndex(data, index),
      onSelect: () => {}, onClear: () => {}, onClose: () => {}, onUseNext: () => {},
    })));
    expect(pickerHtml).not.toContain('Select a row to preview it here — Use adds it to the slot.');
  });
});

describe('InspectorPanel + Checks + source blocks', () => {
  it('shows dock tabs, stacked traits, fusion pair, personality picker trigger and no warning surfaces', () => {
    const html = render(inRouter(createElement(InspectorPanel, inspectorProps({ activeTrait: 'fused', onCollapse: () => {}, patchSlot: () => {} }))));
    for (const needle of [
      'wb-dock-tabs', 'wb-tab-inspector', 'wb-tab-advisor', 'wb-tab-checks', 'role="tablist"',
      'aria-label="Inspector, advisor and checks"',
      'aria-selected="true"', 'Advisor', 'Checks', 'wb-dock-collapse', 'aria-label="Hide inspector panel"',
      'wb-source', 'aria-haspopup="dialog"', `Sources for ${AEGIS_TRAIT.name}:`,
      AEGIS.name, 'Angel', 'RD 25', 'wb-insp-stats', 'data-insp-trait-block="innate"', 'data-insp-trait-block="fused"',
      'data-insp-trait-block="artifact"', AEGIS_TRAIT.name, AEGIS_TRAIT.text.split(' ').slice(3, 8).join(' '),
      SMOKE_TRAIT.name, SMOKE_TRAIT.text.split(' ').slice(0, 8).join(' '), '100% more damage to creatures', 'Does not stack',
      'Fusion pair', 'Smoke Devil', 'Change partner', 'averaged with Smoke Devil',
    ]) expect(html, needle).toContain(needle);
    expect((html.match(/role="tab"/g) ?? []).length).toBe(3);
    expect(html).not.toContain('wb-tab-sources');
    expect(html).not.toContain('>Sources<');
    expect(html).not.toContain('wb-src-link');
    for (const banned of [
      'Averaged with the fusion partner', 'rounded down', 'Base stats before fusion',
      'About personality', 'Explicit personalities use the Game Codex', 'Game Codex (overrides baseline toggle',
      'No explicit personality', 'keeps the simulator Personality baseline toggle',
    ]) expect(html, banned).not.toContain(banned);
    expect(html).not.toContain('wb-insp-trait-tabs');
    expect(html).not.toMatch(/wb-insp-trait-tab[" ]/);
    expect(html).not.toContain('clamp-2');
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
    expect(html).not.toContain('title="');

    const lazy = createEmptyBuild(data.meta.snapshot, 'Personality UI');
    lazy.party[0] = slotWith(AEGIS.id, null, { personality: 'personality:lazy' });
    const lazyHtml = render(inRouter(createElement(InspectorPanel, inspectorProps({ build: lazy, patchSlot: () => {} }))));
    for (const needle of [
      'wb-insp-personality', 'wb-pers-trigger', 'aria-haspopup="dialog"', 'aria-expanded="false"',
      'aria-label="Personality: Lazy (+40% Health growth / 20% Attack growth). Change personality."',
      '>Lazy</span>', 'wb-pers-pair', 'data-icon-id="health"', 'data-icon-id="attack"', 'How?',
    ]) expect(lazyHtml, needle).toContain(needle);
    expect(lazyHtml).not.toContain('<select');
    expect(lazyHtml).not.toContain('wb-insp-personality-select');
    expect(lazyHtml).not.toContain('<option');
    expect(lazyHtml).not.toContain('wb-insp-personality-note');
    expect(lazyHtml).not.toContain('data-personality-matrix');
    expect(lazyHtml).not.toContain('title="');
    expect(lazyHtml).not.toContain('About personality');
    expect(lazyHtml).not.toContain('Game Codex (overrides baseline toggle');
    const unset = createEmptyBuild(data.meta.snapshot, 'Personality unset');
    unset.party[0] = slotWith(AEGIS.id, null);
    const unsetHtml = render(inRouter(createElement(InspectorPanel, inspectorProps({ build: unset, patchSlot: () => {} }))));
    expect(unsetHtml).toContain('aria-label="Personality: Unset / Global baseline. Change personality."');
    expect(unsetHtml).toContain('>Unset / Global baseline</span>');
    expect(unsetHtml).not.toContain('keeps the simulator Personality baseline toggle');
    expect(unsetHtml).not.toContain('No explicit personality');
  });

  it('renders the 5×5 personality matrix popover, set/unset/Esc/outside transitions and Codex glossary link', () => {
    const lazyRule = data.rules.personalities?.find((p) => p.id === 'personality:lazy')!;
    expect(lazyRule).toBeTruthy();
    // Matrix helper: 25 cells (20 personalities + 5 neutral diagonal cells), rows = boost, cols = penalty.
    const cells = personalityMatrixCells(data);
    expect(cells).toHaveLength(25);
    expect(cells.filter((c) => c.diagonal)).toHaveLength(5);
    expect(cells.filter((c) => c.disabled)).toHaveLength(5);
    expect(cells.filter((c) => c.rule)).toHaveLength(20);
    expect(Array.from(new Set(cells.map((c) => c.boostStat)))).toEqual(['health', 'attack', 'intelligence', 'defense', 'speed']);
    expect(cells.slice(0, 5).map((c) => c.penaltyStat)).toEqual(['health', 'attack', 'intelligence', 'defense', 'speed']);
    expect(cells[0]).toMatchObject({ boostStat: 'health', penaltyStat: 'health', diagonal: true, rule: null, value: null });
    const lazyCell = cells.find((c) => c.boostStat === 'health' && c.penaltyStat === 'attack');
    expect(lazyCell?.rule?.id).toBe('personality:lazy');
    expect(lazyCell?.value).toBe('personality:lazy');
    expect(lazyCell?.preview).toBe('Lazy: +40% Health growth / 20% Attack growth');
    expect(lazyCell?.ariaLabel).toBe(lazyCell?.preview);
    expect(personalityPreviewText(lazyRule)).toBe('Lazy: +40% Health growth / 20% Attack growth');
    const braveCell = cells.find((c) => c.boostStat === 'attack' && c.penaltyStat === 'defense');
    expect(braveCell?.preview).toBe('Brave: +40% Attack growth / 20% Defense growth');
    // Pure picker state machine: open/toggle, set/select close + focus return, Esc close + focus return, outside close.
    expect(PERSONALITY_PICKER_INITIAL).toEqual({ open: false, restoreFocus: false });
    const opened = personalityPickerReducer(PERSONALITY_PICKER_INITIAL, { type: 'toggle' });
    expect(opened).toEqual({ open: true, restoreFocus: false });
    expect(personalityPickerReducer(opened, { type: 'toggle' })).toEqual({ open: false, restoreFocus: false });
    expect(personalityPickerReducer(opened, { type: 'select' })).toEqual({ open: false, restoreFocus: true });
    expect(personalityPickerReducer(opened, { type: 'escape' })).toEqual({ open: false, restoreFocus: true });
    expect(personalityPickerReducer(opened, { type: 'outside' })).toEqual({ open: false, restoreFocus: false });
    const restore = personalityPickerReducer(opened, { type: 'escape' });
    expect(personalityPickerReducer(restore, { type: 'focus-restored' })).toEqual({ open: false, restoreFocus: false });
    expect(personalityPickerReducer(PERSONALITY_PICKER_INITIAL, { type: 'escape' })).toEqual(PERSONALITY_PICKER_INITIAL);

    // Open matrix markup (SSR with defaultOpen): dialog, 20 option cells, 5 disabled diagonal cells, unset + Codex link.
    const open = renderToStaticMarkup(createElement(PersonalityPicker, {
      data, value: 'personality:lazy', onChange: () => {}, slotIndex: 0, defaultOpen: true,
    }));
    expect(open).toContain('aria-haspopup="dialog"');
    expect(open).toContain('aria-expanded="true"');
    expect(open).toContain('class="wb-pers-pop"');
    expect(open).toContain('role="dialog"');
    expect(open).toContain('aria-label="Personality matrix — Slot 01"');
    expect(open).toContain('data-personality-matrix');
    expect((open.match(/class="wb-pers-cell is-option/g) ?? []).length).toBe(20);
    expect((open.match(/class="wb-pers-cell is-diagonal"/g) ?? []).length).toBe(5);
    expect((open.match(/class="wb-pers-cell[^"]*"[^>]*disabled/g) ?? []).length).toBe(5);
    expect(open).toContain('data-personality-id="personality:lazy"');
    expect(open).toMatch(/class="wb-pers-cell is-option is-selected" aria-pressed="true" aria-label="Lazy: \+40% Health growth \/ 20% Attack growth" data-personality-id="personality:lazy"/);
    expect(open).toContain('aria-label="Brave: +40% Attack growth / 20% Defense growth"');
    expect(open).toContain('role="status"');
    expect(open).toContain('>Lazy: +40% Health growth / 20% Attack growth</p>');
    expect(open).toContain('data-personality-unset');
    expect(open).toContain('>Unset / Global baseline</button>');
    expect(open).toContain(`href="${formulaCodexHref('stat-level-growth').replace(/&/g, '&amp;')}"`);
    expect(open).toContain('>Personality glossary → Codex</a>');
    expect(PERSONALITY_GLOSSARY_HREF).toBe(formulaCodexHref('stat-level-growth'));
    expect(open).not.toContain('title="');
    expect(open).not.toMatch(/ title=/);
    expect(open).not.toContain('<select');
    expect(open).not.toContain('<option');
    // Unset value shows the baseline option selected and the unset preview.
    const openUnset = renderToStaticMarkup(createElement(PersonalityPicker, {
      data, value: null, onChange: () => {}, slotIndex: 0, defaultOpen: true,
    }));
    expect(openUnset).toMatch(/class="wb-pers-unset is-selected" aria-pressed="true"/);
    expect(openUnset).toContain('Unset / Global baseline — no personality growth change.');
    expect((openUnset.match(/is-option is-selected/g) ?? []).length).toBe(0);
  });

  it('previews hovered traits and renders empty-slot/artifact CTAs', () => {
    const innate = render(inRouter(createElement(InspectorPanel, inspectorProps({ activeTrait: 'innate' }))));
    expect(innate).toContain(AEGIS_TRAIT.name);
    expect(innate).toContain('Innate trait');
    expect(innate).toContain(AEGIS_TRAIT.text.split(' ').slice(3, 8).join(' '));
    expect(innate).toContain(SMOKE_TRAIT.name);
    expect(innate).toContain('＋ Choose artifact trait');

    const build = createEmptyBuild(data.meta.snapshot, 'Hover Preview');
    build.party[0] = slotWith(AEGIS.id, null);
    build.party[1] = slotWith(null, null);
    build.party[2] = slotWith(SMOKE.id, null);
    const hovered = render(inRouter(createElement(InspectorPanel, inspectorProps({
      build, hoverTrait: { slotIndex: 2, kind: 'innate' }, activeTrait: 'innate',
    }))));
    expect(hovered).toContain('previewing Slot 03 innate');
    expect(hovered).toContain('data-insp-preview="innate"');
    expect(hovered).toContain(SMOKE_TRAIT.name);
    expect(hovered).toContain(SMOKE_TRAIT.text.split(' ').slice(0, 8).join(' '));
    expect(hovered).toContain(AEGIS_TRAIT.name);

    const empty = render(inRouter(createElement(InspectorPanel, inspectorProps({
      build: createEmptyBuild(data.meta.snapshot, 'Empty Inspector'), activeSlot: 0, hasSpec: false,
    }))));
    expect(empty).toContain('Empty slot');
    expect(empty).toContain('Choose creature');
    expect(empty).toContain('Choose specialization');
    const artifact = render(inRouter(createElement(InspectorPanel, inspectorProps({ activeTrait: 'artifact' }))));
    expect(artifact).toContain('Artifact trait not set');
    expect(artifact).toContain('＋ Choose artifact trait');
    expect(artifact).not.toContain('Artifact &amp; gear');
    expect(artifact).not.toContain('Edit artifact');
  });

  it('keeps warnings, counts and quick actions in Checks only, including duplicate no-stack notes', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Inspector Overflow');
    build.party[0] = slotWith(AEGIS.id, null);
    const issue: ValidationIssue = { id: 'slot-1-gems-overflow', severity: 'error', scope: 'slot', slotIndex: 0, field: 'gems', message: 'Slot 1: 4 Spell Gems listed, but only 3 slots are available.' };
    const warn: ValidationIssue = { id: 'slot-1-warning', severity: 'warning', scope: 'slot', slotIndex: 0, field: 'gems', message: 'Off-class Spell Gem warning.' };
    const info: ValidationIssue = { id: 'slot-1-info', severity: 'info', scope: 'slot', slotIndex: 0, field: 'gems', message: 'Info note about gems.' };
    const layout = render(inRouter(createElement(InspectorPanel, inspectorProps({
      build, activeTrait: 'innate', issues: [issue, warn, info], slotIssues: [issue, warn, info],
      issueQuickActions: () => [{ id: 'gems-trim', label: 'Trim to 3 gems', primary: true }], onIssueQuickAction: () => {},
    }))));
    for (const banned of ['Warnings &amp; legality', 'wb-insp-issue', 'Remove extra', 'Trim to 3 gems', 'No issues flagged']) {
      expect(layout).not.toContain(banned);
    }
    expect(layout).toMatch(/wb-tab-count is-warn">3</);

    const checks = render(inRouter(createElement(InspectorPanel, inspectorProps({
      build, tab: 'checks', issues: [issue, warn, info], slotIssues: [issue, warn, info],
      issueQuickActions: () => [{ id: 'gems-trim', label: 'Trim to 3 gems', primary: true }],
      onIssueQuickAction: () => {}, issueGoLabel: () => 'Go to Spell Gems',
    }))));
    for (const needle of [
      'wb-issue-groups', 'wb-issue-group is-error', 'wb-issue-group is-warning', 'wb-issue-group is-info',
      'Errors', 'Warnings', 'Info', 'wb-issue-group-count', 'Trim to 3 gems', issue.message,
    ]) expect(checks, needle).toContain(needle);

    const advisor = render(inRouter(createElement(InspectorPanel, inspectorProps({ tab: 'advisor' }))));
    expect(advisor).toContain('wb-advisor');
    expect(advisor).toContain('Advisor');
    expect(advisor).toContain('aria-selected="true"');

    const noStackBuild = createEmptyBuild(data.meta.snapshot, 'No-stack peer');
    noStackBuild.party[0] = slotWith(SMOKE.id, null);
    noStackBuild.party[1] = slotWith(SMOKE.id, null);
    const issues = validateBuild(noStackBuild, data, index);
    const noStack = render(inRouter(createElement(InspectorPanel, inspectorProps({
      build: noStackBuild, activeTrait: 'innate', tab: 'inspector', issues, slotIssues: issues.filter((i) => i.scope === 'slot' && i.slotIndex === 0),
    }))));
    expect(noStack).not.toContain('wb-insp-nostack-note');
    expect(noStack).not.toContain('Does not stack — also on');
    expect(noStack).not.toContain('Warnings &amp; legality');
    expect(noStack).toContain('Does not stack');
    const noStackChecks = render(inRouter(createElement(InspectorPanel, inspectorProps({
      build: noStackBuild, activeTrait: 'innate', tab: 'checks', issues,
    }))));
    expect(noStackChecks).toContain('wb-issue-groups');
    expect(noStackChecks).toContain('Warnings');
  });

  it('renders 3 dock tabs with advisor view and CheckBody issue groups', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Aside Test');
    build.specializationId = SPEC.id;
    build.party[0] = slotWith(AEGIS.id, null);
    const html = render(inRouter(createElement(InspectorPanel, inspectorProps({
      build, activeSlot: 0, tab: 'advisor', advisorCount: 4,
    }))));
    for (const needle of ['id="wb-tab-inspector"', 'id="wb-tab-checks"', 'id="wb-tab-advisor"', 'wb-advisor', 'Advisor', 'aria-label="Inspector, advisor and checks"']) {
      expect(html).toContain(needle);
    }
    expect(html).not.toContain('wb-tab-sources');
    expect((html.match(/role="tab"/g) ?? []).length).toBe(3);
    const checks = render(inRouter(createElement(ChecksBody, {
      build, data, index, activeSlot: 0,
      issues: [{ id: 'slot-01-fusion-self', severity: 'error', scope: 'slot', slotIndex: 0, field: 'fusion', message: 'Creature cannot be fused with itself.' }],
      onGoToIssue: () => {}, issueQuickActions: () => [{ id: 'fusion-clear', label: 'Clear fusion', primary: true }],
      onIssueQuickAction: () => {}, issueGoLabel: () => 'Go to fusion picker',
    })));
    for (const needle of ['Checks', 'Errors', '1', 'Creature cannot be fused with itself.', 'Clear fusion', 'Go to fusion picker']) expect(checks).toContain(needle);
    expect(checks).not.toContain('Fusion Board');
  });

  it('uses lean empty copy in Inspector, Checks, SourcesBlock and box details', () => {
    const emptyBuild = createEmptyBuild(data.meta.snapshot, 'Lean Copy');
    const noCreature = render(inRouter(createElement(InspectorPanel, inspectorProps({ build: emptyBuild, activeSlot: 0, hasSpec: true }))));
    expect(noCreature).toContain('Pick a creature.');
    expect(noCreature).not.toContain('Pick the primary creature for this slot.');
    const checks = render(inRouter(createElement(ChecksBody, {
      build: emptyBuild, data, index, activeSlot: 0, issues: [], onGoToIssue: () => {},
    })));
    expect(checks).toContain('No legality issues.');
    expect(checks).toContain('aria-label="Checks scope"');
    expect(checks).not.toContain('Combat numbers live');
    expect(checks).not.toContain('Checks cover legality');
    const sources = render(inRouter(createElement(SourcesBlock, { claims: [] })));
    expect(sources).toBe('');
    expect(sources).not.toContain('Unknown');
    expect(sources).not.toContain('No sources recorded for this item.');
    expect(sources).not.toContain('Pick a creature or item');
    const relicDetail = renderInspectorWithBox(createEmptyBuild(data.meta.snapshot, 'Relic Detail'), { box: 'relics', slotIndex: 0 });
    expect(relicDetail).toContain('No Relics planned.');
    expect(relicDetail).not.toContain('the chosen Relic pops into the Relics box');
    const notesDetail = renderInspectorWithBox(emptyBuild, { box: 'notes', slotIndex: 0 });
    expect(notesDetail).toContain('Playbook + Submit.');
    expect(notesDetail).not.toContain('Each box has its own inline NoteField');
    expect(notesDetail).not.toContain('>Slot notes<');
    const slotNoteView = render(inRouter(createElement(InspectorPanel, inspectorProps({
      build: emptyBuild, activeSlot: 0, boxFocus: null, onItemNoteChange: () => {},
    }))));
    expect(slotNoteView).toContain('Playbook + Submit.');
    expect(slotNoteView).toContain('Slot 01 note');
    const cardsDetail = renderInspectorWithBox(emptyBuild, { box: 'cards', slotIndex: 0 });
    expect(cardsDetail).toContain('No card sets targeted.');
    expect(cardsDetail).not.toContain('Add a family to choose its tier');
    expect(cardsDetail).not.toContain('0 sets targeted');
    const relicsDetail = renderInspectorWithBox(emptyBuild, { box: 'relics', slotIndex: 0 });
    expect(relicsDetail).toContain('Add Relic');
    expect(relicsDetail).toContain('No Relics planned.');
    expect(relicsDetail).toContain('awaken');
    expect(relicsDetail).not.toContain('0 planned');
    expect(relicsDetail).not.toContain('· 0 Piety');
    const guildsDetail = renderInspectorWithBox(emptyBuild, { box: 'guilds', slotIndex: 0 });
    expect(guildsDetail).toContain('rank 0–50');
    expect(guildsDetail).not.toMatch(/0 \/ \d+ targeted/);
    // A relic below its first effect threshold hides the zero unlocked fraction.
    const lowRelic = createEmptyBuild(data.meta.snapshot, 'Low Relic');
    lowRelic.relics = [{ id: 'relic_plan_0', relicId: RELIC.id, bearer: 0, rank: 1 }];
    const lowRelicHtml = renderInspectorWithBox(lowRelic, { box: 'relics', slotIndex: 0 });
    expect(lowRelicHtml).not.toMatch(/0\/\d+ unlocked at rank 1/);
    expect(lowRelicHtml).toContain('rank 1');
    const cardsAdd = renderInspectorWithBox(emptyBuild, { box: 'cards', slotIndex: 0 });
    expect(cardsAdd).toContain('Add Card');
    const macrosAdd = renderInspectorWithBox(emptyBuild, { box: 'macros', slotIndex: 0 });
    expect(macrosAdd).toContain('Add macro');
    expect(macrosAdd).toContain('aria-label="Add macro to this build"');
  });
});

describe('source blocks, SourceChip and picker row claims', () => {
  it('renders aggregate label, count, every claim field and hides undocumented Unknown sources', () => {
    const claims: SourceClaim[] = [
      {
        kind: 'realm', label: 'Realm drop', detail: 'Found in test chamber', evidence: 'wiki', confidence: 'community',
        location: 'Realm 3', cost: '10 essence', prerequisites: 'Gate D3', evidenceUrl: 'https://example.com/evidence',
      },
      { kind: 'innate', label: 'Innate source', evidence: 'game-files', confidence: 'verified' },
    ];
    const html = render(inRouter(createElement(SourcesBlock, {
      claims, role: 'Creature', title: 'Testy', subtitle: 'Chaos · Imp',
    })));
    for (const needle of [
      'data-source-label="Game + Wiki"', 'data-source-count="2"', '2 sources', 'source-badge-both',
      'source-block-role', 'Creature', 'Testy', 'Chaos · Imp',
      'Realm drop', 'Found in test chamber', 'Realm 3', '10 essence', 'Gate D3',
      'https://example.com/evidence', 'evidence-link', 'Innate source', 'claim-kind',
      'source-badge-game', 'source-badge-wiki',
    ]) expect(html, needle).toContain(needle);
    expect(html).not.toMatch(/\stitle="/);
    const noLinks = render(inRouter(createElement(SourcesBlock, { claims, links: false })));
    expect(noLinks).not.toContain('<a ');
    expect(noLinks).toContain('example.com');

    const empty = render(inRouter(createElement(SourcesBlock, { claims: [] })));
    expect(empty).toBe('');
    expect(empty).not.toContain('Unknown');

    const unknownClaim = render(inRouter(createElement(SourcesBlock, {
      claims: [{ kind: 'unknown', label: 'No place', evidence: 'none', confidence: 'unknown' }],
    })));
    expect(unknownClaim).toBe('');
    expect(unknownClaim).not.toContain('No place');

    const missingEntry = render(inRouter(createElement(SourcesBlock, {
      entries: [{ key: 'creature', role: 'Creature', title: 'Unknown creature', claims: [] }],
    })));
    expect(missingEntry).toBe('');
    expect(missingEntry).not.toContain('No sources recorded for this item.');

    const mixed = render(inRouter(createElement(SourcesBlock, {
      entries: [
        { key: 'unknown-entry', role: 'Creature', title: 'Undocumented', claims: [] },
        { key: 'known-entry', role: 'Trait', title: 'Documented', claims: [{ kind: 'innate', label: 'Innate source', evidence: 'game-files', confidence: 'verified' }] },
      ],
    })));
    expect(mixed).toContain('data-source-group="known-entry"');
    expect(mixed).not.toContain('unknown-entry');
    expect(mixed).not.toContain('Undocumented');
  });

  it('keeps grouped entry order and populates picker row claims', () => {
    const entries = buildSlotSourceEntries(richSlot(), data, index);
    const scoped = entries.filter((e) => ['creature', 'stat-0', 'gem-0-spell', 'artifact-spell'].includes(e.key));
    const html = render(inRouter(createElement(SourcesBlock, { entries: scoped, compact: true })));
    expect([...html.matchAll(/data-source-group="([^"]+)"/g)].map((m) => m[1]))
      .toEqual(['creature', 'stat-0', 'artifact-spell', 'gem-0-spell']);
    expect(html).toContain('source-block is-compact');
    expect(html).toContain('data-source-label=');
  });

  it('wires SourceChip through an InfoTip dialog trigger around the visible source pill', () => {
    const label = claimsSourceLabel(AEGIS_TRAIT.acquisition);
    const html = render(inRouter(createElement(SourceChip, {
      claims: AEGIS_TRAIT.acquisition, role: 'Innate trait', title: AEGIS_TRAIT.name,
    })));
    expect(html).toContain('class="wb-source"');
    expect(html).toContain(`data-src="${label}"`);
    expect(html).toContain(`Sources for ${AEGIS_TRAIT.name}: ${label}`);
    expect(html).toContain('aria-haspopup="dialog"');
    expect(html).toContain('wb-source-trigger');
    expect(html).toContain('info-tip');
    expect(html).not.toContain('title="');
    const empty = render(inRouter(createElement(SourceChip, { claims: [], title: 'Empty' })));
    expect(empty).toBe('');
    expect(empty).not.toContain('Unknown');
    const hiddenUnknown = render(inRouter(createElement(SourceChip, {
      claims: [{ kind: 'unknown', label: 'No place', evidence: 'none', confidence: 'unknown' }],
      title: 'Empty',
    })));
    expect(hiddenUnknown).toBe('');
    expect(hiddenUnknown).not.toContain('Sources for Empty');
  });
});

describe('DockPicker, FusionCandidatePreview, SetupWorkspace, BuildWorkspaceNav', () => {
  it('DockPicker renders explicit Use / Use & next, preview hints and no per-row apply or pre-roll FX', () => {
    const build = createEmptyBuild(data.meta.snapshot, 'Picker parity');
    build.party[0] = slotWith(AEGIS.id, null);
    const sets = buildPickerItemSets(data, index);
    const creatureView = describePicker({ kind: 'creature', slotIndex: 0 }, build, data, index, sets)!;
    const html = render(inRouter(createElement(DockPicker, {
      request: { kind: 'creature', slotIndex: 0 }, view: creatureView, build, data, index,
      creatureIndex: buildCreatureSearchIndex(data, index), onSelect: () => {}, onClear: () => {}, onClose: () => {}, onUseNext: () => {},
    })));
    for (const needle of [
      'dp-back', 'Back', 'dp-use', 'Use &amp; next', '↑↓ move · Enter use · Alt+Enter use &amp; next · Esc back',
      'data-current="true"', 'role="option"', 'aria-activedescendant=',
    ]) expect(html, needle).toContain(needle);
    for (const banned of ['dp-row-act', 'wb-oneshot-anim', 'dp-summon-sigil']) expect(html).not.toContain(banned);

    const spellView = describePicker({ kind: 'artifactSpell', slotIndex: 0 }, build, data, index, sets)!;
    const spellHtml = render(inRouter(createElement(DockPicker, {
      request: { kind: 'artifactSpell', slotIndex: 0 }, view: spellView, build, data, index,
      creatureIndex: buildCreatureSearchIndex(data, index), onSelect: () => {}, onClear: () => {}, onClose: () => {},
    })));
    for (const needle of ['dp-use', 'dp-back', 'Select a row to preview it here', '↑↓ move · Enter use · Esc back']) expect(spellHtml).toContain(needle);
    for (const banned of ['dp-row-act', 'wb-oneshot-anim']) expect(spellHtml).not.toContain(banned);
  });

  it('FusionCandidatePreview renders rich, overridden, empty and orphan states', () => {
    const b = createEmptyBuild(data.meta.snapshot, 'Board Test');
    b.specializationId = 'spec:cleric';
    b.party[0].creatureId = AEGIS.id;
    b.party[0].fusionId = SMOKE.id;
    b.party[0].gems[0] = { spellId: FIREBALL.id, tier: 5, propertyIds: [null, null, null] };
    b.party[0].artifact = { ...b.party[0].artifact, typeId: data.rules.artifactTypes[0]?.id ?? null, tier: 10 };
    b.relics = [{ id: 'relic_plan_0', relicId: ARBITER.id, bearer: 0, rank: 10 }];
    const slot: PartySlot = { ...createEmptySlot(3), creatureId: DIAMOND.id, fusionId: SMOKE.id, artifactTraitId: DIAMOND.traitId };
    slot.gems[0] = { spellId: HEALING.id, tier: 5, propertyIds: [null, null, null] };
    const previewBuild = { ...b, party: [{ ...slot }, ...b.party.slice(1)] };
    const preview = fusionPreview(DIAMOND.id, SMOKE.id, slot, index, data, {
      draft: createFusionDraft(previewBuild, data), build: previewBuild, slotIndex: 0,
    });
    expect(preview.classChanged).toBe(true);
    const html = renderToStaticMarkup(createElement(FusionCandidatePreview, { preview, index, compact: true }));
    const diamondTraitName = index.traitById.get(DIAMOND.traitId)!.name;
    for (const needle of [
      'aria-label="Fusion candidate preview"', 'is-compact', DIAMOND.name, SMOKE.name, 'Effective class', 'Chaos',
      'Does not stack', 'Fused trait', SMOKE_TRAIT.name, SMOKE_TRAIT.text.split(' ').slice(0, 4).join(' '),
      'Averaged base stats', 'Total',
      `Spell Gem off-class: ${HEALING.name}`, `No-stack conflict: ${diamondTraitName}`, 'Copy usage',
      'in current build', 'in roster',
    ]) expect(html, needle).toContain(needle);
    for (const banned of [
      'Averaged with the fusion partner', 'rounded down', 'Primary base stats before fusion',
      'Only one parent has documented stats', 'Class changes with the fusion partner',
      'Class comes from the fusion partner', 'Same class as the primary',
      'Add a fusion partner to make its innate trait',
    ]) expect(html, banned).not.toContain(banned);
    expect(html).not.toContain('<details');

    const custom = renderToStaticMarkup(createElement(FusionCandidatePreview, {
      preview, primaryName: 'Custom Primary', partnerName: 'Custom Partner',
    }));
    expect(custom).toContain('Custom Primary');
    expect(custom).toContain('Custom Partner');
    expect(custom).not.toContain('is-compact');
    const empty = renderToStaticMarkup(createElement(FusionCandidatePreview, {
      preview: fusionPreview(null, null, createEmptySlot(3), index, data),
    }));
    expect(empty).toContain('Choose a primary creature');
    expect(empty).toContain('No primary');
    const orphan = renderToStaticMarkup(createElement(FusionCandidatePreview, {
      preview: fusionPreview(null, SMOKE.id, createEmptySlot(3), index, data), index,
    }));
    expect(orphan).toContain('Missing primary creature');
  });

  it('SetupWorkspace guided stack focuses the chooser first, then compact spec header + guided sections', () => {
    // First run: focused 2-column chooser only — no perks/anointments flood.
    const noSpec = richBuild();
    noSpec.specializationId = null;
    const firstRun = renderToStaticMarkup(createElement(SetupWorkspace, {
      build: noSpec, data, index, firstRun: true, onConfirm: () => {}, onSaveExit: () => {}, onSkip: () => {},
    }));
    for (const needle of [
      'class="setup"', 'data-setup-stage="chooser"', 'setup-body is-choosing', 'setup-left', 'setup-detail',
      'Select a specialization', 'Skip for now', 'Save &amp; add creatures', 'All', 'Starter', 'Advanced', 'Challenge',
      '43 of 43 specializations', 'data-icon-kind="spec"',
    ]) expect(firstRun, needle).toContain(needle);
    expect(firstRun).not.toContain('Discard changes');
    expect(firstRun).not.toContain('Choose &amp; add creatures');
    expect(firstRun).not.toContain('data-perk-id=');
    expect(firstRun).not.toContain('data-setup-anointments');
    expect(firstRun).not.toContain('setup-perks');
    expect(firstRun).not.toContain('Current</span>');
    expect(firstRun).toMatch(/class="btn btn-primary btn-sm setup-cta"[^>]*disabled/);
    expect((firstRun.match(/data-spec-id="/g) ?? []).length).toBe(data.specs.length);
    const firstRowIdx = firstRun.indexOf('data-spec-id="');
    expect(firstRun.indexOf(filterSpecs(data.specs, '', 'all')[0].name, firstRowIdx)).toBeGreaterThan(firstRowIdx);
    expect(data.specs.length).toBe(43);

    // Chosen spec with zero ranked perks: compact header, Perks expanded first, Anointments next.
    const fresh = createEmptyBuild(data.meta.snapshot, 'Fresh Spec');
    fresh.specializationId = CLERIC.id;
    const freshHtml = renderToStaticMarkup(createElement(SetupWorkspace, {
      build: fresh, data, index, onConfirm: () => {}, onSaveExit: () => {}, onSkip: () => {},
    }));
    for (const needle of [
      'data-setup-stage="perks"', 'setup-body is-guided', 'data-setup-chosen', 'Cleric', '0 pts',
      '#/codex?entry=spec%3Acleric', 'Cleric in Codex', 'Change spec', 'data-setup-section="perks"',
      'data-setup-perks-toggle', 'aria-expanded="true"', 'Max normal', 'Clear', 'Include Ascension',
      'setup-rank-input', 'data-setup-anointments', 'data-anoint-meter="true">0/', '+ Add anointment',
      'No Anointments selected.', 'Save &amp; add creatures', 'setup-chosen-desc', 'Description',
    ]) expect(freshHtml, needle).toContain(needle);
    expect(freshHtml).not.toContain('Anointments 0/5');
    expect(freshHtml).not.toContain('setup-left');
    expect(freshHtml).not.toContain('class="setup-detail"');
    expect(freshHtml).not.toContain('data-spec-id=');
    expect((freshHtml.match(/data-perk-id="/g) ?? []).length).toBeGreaterThan(5);
    expect(freshHtml.indexOf('data-setup-section="perks"')).toBeLessThan(freshHtml.indexOf('data-setup-section="anointments"'));
    expect(freshHtml.indexOf('data-setup-change-spec')).toBeGreaterThan(freshHtml.indexOf('data-setup-section="anointments"'));
    expect(freshHtml).not.toContain(' title="');
    expect(freshHtml).not.toContain('role="dialog"');
    expect(freshHtml).not.toContain('Recommended picks');

    // Saved build with ranked perks: compact header, Perks collapsed to one-line summary below,
    // Anointments promoted above with live meter/pips/chips/combobox and Change spec pinned last.
    const build = richBuild();
    const draft = createSetupDraft(build);
    const pts = setupPerkPoints(build, draft, data);
    const cap = setupAnointmentCap(build, draft, data);
    const perkCount = specPerksFor(CLERIC, data.perks).length;
    const html = renderToStaticMarkup(createElement(SetupWorkspace, { build, data, index, onConfirm: () => {}, onSaveExit: () => {}, onSkip: () => {} }));
    for (const needle of [
      'class="setup"', 'data-setup-stage="perks"', 'setup-body is-guided', 'data-setup-chosen', 'Cleric',
      `${pts} pts`, '#/codex?entry=spec%3Acleric', 'Cleric in Codex', 'Change spec', 'Save &amp; add creatures',
      'Discard changes', 'Healing', 'Support', 'Spec &amp; Perks', 'Anointments 1/5',
      'data-anoint-meter="true">1/5<', 'data-setup-anointments', 'setup-pips', 'setup-pip is-on',
      `Remove ${SPEC_PERK.name} from Anointments`, `aria-label="1 of ${cap} Anointments equipped"`,
      'data-setup-section="perks"', `${pts} pts · 1/${perkCount} ranked`, 'aria-expanded="false"',
    ]) expect(html, needle).toContain(needle);
    expect((html.match(/data-setup-anointments/g) ?? []).length).toBe(1);
    expect((html.match(/data-perk-id="/g) ?? []).length).toBe(0);
    expect(html).not.toContain('setup-rank-input');
    expect(html).not.toContain('Max normal');
    expect(html).not.toContain('Include Ascension');
    expect(html).not.toContain('setup-left');
    expect(html).not.toContain('data-spec-id=');
    expect(html.indexOf('data-setup-anointments')).toBeLessThan(html.indexOf('data-setup-section="perks"'));
    expect(html.indexOf('data-setup-change-spec')).toBeGreaterThan(html.indexOf('data-setup-section="perks"'));
    expect(html).not.toContain('setup-anoint-btn');
    expect(html).not.toContain('+ Anoint');
    expect(html).not.toContain('− Anoint');
    expect(html).not.toContain(' title="');
    expect(html).not.toContain('role="dialog"');
    expect(html).not.toContain('Skip for now');
    expect(html).not.toContain('setup-back');
    expect(html).not.toContain('setup-close');
    expect(html).not.toContain('Recommended picks');
    for (const banned of [
      'Existing saved perk ranks', 'Pick from the list to read its roles',
      'Royal Highborn counts all specs as ascended', 'Each rank costs',
    ]) expect(html, banned).not.toContain(banned);
    expect(html).toMatch(/class="btn btn-primary btn-sm setup-cta"[^>]*disabled/);
  });

  it('Spec & Perks box previews 0→5 Anointments from the open draft, persists on save and reverts on discard', () => {
    const saved = createEmptyBuild(data.meta.snapshot, 'Live Preview');
    saved.specializationId = CLERIC.id;
    const baseBox = render(inRouter(createElement(TeamWorkspace, teamProps(saved))));
    expect(baseBox).toContain('Cleric');
    expect(baseBox).not.toContain('wb-spec-meters');
    expect(baseBox).not.toContain('5/5 cap');
    expect(baseBox).not.toContain('0/5 cap');
    expect(baseBox).not.toContain('>0/1<');

    const baseDraft = createSetupDraft(saved);
    const cap = setupAnointmentCap(saved, baseDraft, data);
    expect(cap).toBeGreaterThan(0);
    let draft = baseDraft;
    for (const choice of anointmentChoices(data).filter((c) => c.specId === CLERIC.id).slice(0, cap)) {
      draft = addDraftAnointment(draft, choice.perk, cap);
    }
    for (const choice of anointmentChoices(data)) {
      if (draft.anointments.length >= cap) break;
      draft = addDraftAnointment(draft, choice.perk, cap);
    }
    expect(draft.anointments.length).toBe(cap);
    expect(saved.anointments).toEqual([]); // drafts never mutate the persisted build
    const preview = draftToBuild(saved, draft);
    expect(preview.anointments).toEqual(draft.anointments);
    expect(saved.anointments).toEqual([]);

    // Live preview: Spec & Perks box shows the draft meter/ranks before Save.
    const liveBox = render(inRouter(createElement(TeamWorkspace, teamProps(saved, { specPreview: preview }))));
    expect(liveBox).toContain('wb-spec-meters');
    expect(liveBox).toContain('wb-spec-meter is-violet');
    expect(liveBox).toContain(`wb-spec-meter-v">${cap}/${cap} cap</span>`);
    expect(liveBox).toContain('No perks ranked');
    expect(liveBox).not.toContain(`0/${cap} cap`);
    expect(liveBox).not.toContain('>0/1<');

    const specPerk = specPerksFor(CLERIC, data.perks)[0];
    draft = setDraftPerkRank(draft, specPerk, 2);
    const rankedPreview = draftToBuild(saved, draft);
    const rankedBox = render(inRouter(createElement(TeamWorkspace, teamProps(saved, { specPreview: rankedPreview }))));
    expect(rankedBox).toContain(`data-perk-id="${specPerk.id}"`);
    expect(rankedBox).toContain(`wb-spec-meter-v">${cap}/${cap} cap</span>`);
    expect(rankedBox).toContain(`${setupPerkPoints(saved, draft, data)} pts`);

    // Save persists valid picks; the original build stays untouched until then.
    const persisted = saveSetupDraft(saved, draft, data, index);
    expect(persisted.anointments.length).toBe(cap);
    expect(persisted.perkRanks[specPerk.id]).toBe(2);
    expect(saved.anointments).toEqual([]);
    expect(saved.perkRanks).toEqual({});
    const savedBox = render(inRouter(createElement(TeamWorkspace, teamProps(persisted))));
    expect(savedBox).toContain(`wb-spec-meter-v">${cap}/${cap} cap</span>`);
    expect(savedBox).toContain(`data-perk-id="${specPerk.id}"`);

    // Discard/close clears the preview, reverting the box to the saved (empty) state.
    const revertedBox = render(inRouter(createElement(TeamWorkspace, teamProps(saved, { specPreview: null }))));
    expect(revertedBox).not.toContain('wb-spec-meters');
    expect(revertedBox).not.toContain(`${cap}/${cap} cap`);
    expect(revertedBox).toContain('No perks ranked');
  });

  it('SetupWorkspace Anointments section shows meter/pips/chips, cross-spec picker options and cap blocking without duplicate controls', () => {
    const build = richBuild();
    const cap = setupAnointmentCap(build, createSetupDraft(build), data);
    const html = renderToStaticMarkup(createElement(SetupWorkspace, {
      build, data, index, onConfirm: () => {}, onSaveExit: () => {}, onSkip: () => {},
    }));
    expect(html).toContain('data-setup-anointments');
    expect((html.match(/data-setup-anointments/g) ?? []).length).toBe(1);
    expect(html).toContain(`data-anoint-meter="true">1/${cap}<`);
    expect(html).toContain(`Anointments 1/${cap}`);
    expect(html).toContain(`aria-label="1 of ${cap} Anointments equipped"`);
    expect(html).toContain(`Remove ${SPEC_PERK.name} from Anointments`);
    expect(html).toContain('+ Add anointment');
    expect(html).toContain('setup-anoint-chip');
    expect(html).not.toContain('setup-anoint-btn');
    expect(html).not.toContain('+ Anoint');
    expect(html).not.toContain('− Anoint');
    expect(html).not.toContain(' title="');

    // Cross-spec equipped Anointment chip shows owning spec, effect and a removable InfoTip trigger.
    const cross = anointmentChoices(data).find((choice) => (
      choice.specId !== CLERIC.id
      && !/[&<>"']/.test(choice.perk.name + choice.specName + choice.effect.slice(0, 60))
    ))!;
    const crossBuild = createEmptyBuild(data.meta.snapshot, 'Cross-spec Anointment');
    crossBuild.specializationId = CLERIC.id;
    crossBuild.anointments = [cross.perk.id];
    const crossHtml = renderToStaticMarkup(createElement(SetupWorkspace, {
      build: crossBuild, data, index, onConfirm: () => {}, onSaveExit: () => {}, onSkip: () => {},
    }));
    expect(crossHtml).toContain(cross.perk.name);
    expect(crossHtml).toContain(cross.specName);
    expect(crossHtml).toContain(cross.effect.slice(0, 60));
    expect(crossHtml).toContain(`aria-label="Remove ${cross.perk.name} from Anointments"`);
    expect(crossHtml).toContain(`aria-label="${cross.perk.name} — ${cross.specName}"`);
    expect(crossHtml).toContain('aria-haspopup="dialog"');

    // Open picker lists eligible perks from other specs, excludes equipped and ineligible perks.
    const openHtml = renderToStaticMarkup(createElement(AnointmentCombobox, {
      data, equippedIds: [SPEC_PERK.id], cap, open: true, onOpenChange: () => {}, onAdd: () => {},
    }));
    expect(openHtml).toContain('data-anoint-panel');
    expect(openHtml).toContain('role="listbox"');
    expect(openHtml).toContain(`data-anoint-id="${cross.perk.id}"`);
    expect(openHtml).toContain(cross.specName);
    expect(openHtml).not.toContain(`data-anoint-id="${SPEC_PERK.id}"`);
    const ineligible = data.perks.find((perk) => !perk.anointmentEligible)!;
    const excluded = data.perks.find((perk) => perk.anointmentExcludedBy2_0)!;
    expect(openHtml).not.toContain(`data-anoint-id="${ineligible.id}"`);
    expect(openHtml).not.toContain(`data-anoint-id="${excluded.id}"`);

    // At the cap, options and the closed trigger are disabled with explicit cap labels.
    const fullIds = anointmentChoices(data).slice(0, cap).map((choice) => choice.perk.id);
    const capOpen = renderToStaticMarkup(createElement(AnointmentCombobox, {
      data, equippedIds: fullIds, cap, open: true, onOpenChange: () => {}, onAdd: () => {},
    }));
    expect(capOpen).toContain('Cap reached');
    expect(capOpen).toContain(`Cap ${cap} reached — remove one first`);
    const firstOption = /<button[^>]*role="option"[^>]*>/.exec(capOpen)?.[0] ?? '';
    expect(firstOption).toContain('disabled');
    const capClosed = renderToStaticMarkup(createElement(AnointmentCombobox, {
      data, equippedIds: fullIds, cap, open: false, onOpenChange: () => {}, onAdd: () => {},
    }));
    const trigger = /<button[^>]*data-anoint-add[^>]*>/.exec(capClosed)?.[0] ?? '';
    expect(trigger).toContain('disabled');
    expect(capClosed).toContain(`Cap ${cap} reached`);
    expect(capClosed).not.toContain('data-anoint-panel');
  });

  it('BuildWorkspaceNav renders four tabs (Optimize and Upgrade folded into Numbers) with Sheet/subroute active states and no Team/Submit/Compare tabs', () => {
    const build = richBuild();
    const activeTabLabels = (html: string) => [...html.matchAll(/<a[^>]*class="build-nav-tab is-active"[^>]*>[\s\S]*?<span>([^<]+)<\/span><\/a>/g)].map((m) => m[1]);
    const activeMobileLabels = (html: string) => [...html.matchAll(/<a[^>]*class="build-nav-mobile-item is-active"[^>]*>[\s\S]*?<span>([^<]+)<\/span><\/a>/g)].map((m) => m[1]);
    const renderNav = (entry?: string) => renderToStaticMarkup(createElement(MemoryRouter, entry ? { initialEntries: [entry] } : null, createElement(BuildWorkspaceNav, { build })));

    const sheetHtml = renderNav(`/build/${build.id}`);
    expect((sheetHtml.match(/class="build-nav-tab(?: is-active)?"/g) ?? []).length).toBe(4);
    expect((sheetHtml.match(/class="build-nav-mobile-item(?: is-active)?"/g) ?? []).length).toBe(4);
    for (const label of ['Sheet', 'Numbers', 'Playbook', 'Acquisition']) expect(sheetHtml).toContain(label);
    expect(sheetHtml).not.toContain('>Upgrade<');
    for (const banned of ['>Optimize<', '/optimize', '>Team<', 'mode=team', '>Edit<', 'Submit', `/build/${build.id}/submit`, 'Compare', `/build/${build.id}/compare`, 'Integrated picker', `/build/${build.id}/upgrade`]) {
      expect(sheetHtml).not.toContain(banned);
    }
    for (const route of ['', '/numbers', '/playbook', '/acquisition']) {
      expect(sheetHtml).toContain(`href="/build/${build.id}${route}"`);
    }
    expect(sheetHtml).toContain('build-nav-mobile');
    expect(sheetHtml).toContain('build-nav-mobile-menu');
    expect(activeTabLabels(sheetHtml)).toEqual(['Sheet']);
    expect(activeMobileLabels(sheetHtml)).toEqual(['Sheet']);
    expect(sheetHtml).toContain('aria-current="page"');
    expect(sheetHtml).toContain('Workspace tabs — Sheet');
    expect(activeTabLabels(renderNav(`/build/${build.id}?slot=3`))).toEqual(['Sheet']);
    const teamHtml = renderNav(`/build/${build.id}?mode=team`);
    expect(activeTabLabels(teamHtml)).toEqual(['Sheet']);
    expect(activeMobileLabels(teamHtml)).toEqual(['Sheet']);
    expect((teamHtml.match(/aria-current="page"/g) ?? []).length).toBe(2);

    const subroutes: Array<[string, string]> = [['numbers', 'Numbers'], ['playbook', 'Playbook'], ['acquisition', 'Acquisition']];
    for (const [slug, label] of subroutes) {
      const sub = renderNav(`/build/${build.id}/${slug}`);
      expect((sub.match(/class="build-nav-tab(?: is-active)?"/g) ?? []).length).toBe(4);
      expect(activeTabLabels(sub)).toEqual([label]);
      expect(activeMobileLabels(sub)).toEqual([label]);
      expect(sub).toContain(`Workspace tabs — ${label}`);
      expect(sub).toContain('aria-current="page"');
    }
    for (const search of ['?tab=optimize', '?tab=upgrade', '?tab=upgrade&target=saved%3Atarget_build']) {
      const numbersTab = renderNav(`/build/${build.id}/numbers${search}`);
      expect((numbersTab.match(/class="build-nav-tab(?: is-active)?"/g) ?? []).length).toBe(4);
      expect(activeTabLabels(numbersTab)).toEqual(['Numbers']);
      expect(activeMobileLabels(numbersTab)).toEqual(['Numbers']);
      expect(numbersTab).toContain('Workspace tabs — Numbers');
    }
    for (const slug of ['compare', 'submit']) {
      const nav = renderNav(`/build/${build.id}/${slug}`);
      expect((nav.match(/class="build-nav-tab(?: is-active)?"/g) ?? []).length).toBe(4);
      expect((nav.match(/class="build-nav-tab is-active"/g) ?? []).length).toBe(0);
      expect((nav.match(/class="build-nav-mobile-item(?: is-active)?"/g) ?? []).length).toBe(4);
      expect((nav.match(/class="build-nav-mobile-item is-active"/g) ?? []).length).toBe(0);
      expect(nav).toContain('Workspace tabs — Tabs');
    }
  });
});
