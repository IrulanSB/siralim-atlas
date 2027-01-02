import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import type { AppData, DataIndexes, PersonalityRule } from '../../lib/types';
import type { ContextMenuEntry, ContextMenuItem } from '../../lib/contextMenu';
import { createEmptySlot } from '../../lib/build';
import {
  inspectorCreatureMenuItems, inspectorFusionMenuItems, inspectorGearMenuItems, inspectorSlotSummary,
  inspectorTraitMenuItems, traitChangeLabel,
} from './InspectorPanel';
import { cardRowMenuItems, guildRowMenuItems, relicRowMenuItems } from './BoxInspector';
import { macroLineMenuItems, macroRowMenuItems } from './MacroBuilder';
import { netherHeaderMenuItems, netherTileMenuItems } from './NetherstoneBuilder';
import {
  personalityCellMenuItems, personalityClipboardText, personalityMatrixCells, PersonalityPicker,
  personalityTriggerMenuItems,
} from './PersonalityPicker';
import { PERSONALITY_STATS, PERSONALITY_STAT_LABELS } from '../../lib/personality';

function ids(entries: readonly ContextMenuEntry[]): string[] {
  return entries.map((entry) => (
    entry.kind === 'separator' ? '—' : entry.id
  ));
}

function labels(entries: readonly ContextMenuEntry[]): string[] {
  return entries.map((entry) => (
    entry.kind === 'separator' ? '—' : entry.label
  ));
}

function item(entries: readonly ContextMenuEntry[], id: string): ContextMenuItem {
  const found = entries.find((entry): entry is ContextMenuItem => entry.kind === 'item' && entry.id === id);
  if (!found) throw new Error(`Missing menu item ${id}`);
  return found;
}

function click(entries: readonly ContextMenuEntry[], id: string): void {
  item(entries, id).onSelect();
}

describe('InspectorPanel context menus', () => {
  it('builds trait row menus with change/clear/copy states', () => {
    const onChange = vi.fn();
    const onClear = vi.fn();
    const onCopyName = vi.fn();
    const onCopyText = vi.fn();
    const entries = inspectorTraitMenuItems({
      kind: 'artifact',
      hasValue: true,
      hasTrait: true,
      traitText: 'Trait text',
      canClear: true,
      onChange,
      onClear,
      onCopyName,
      onCopyText,
    });
    expect(ids(entries)).toEqual(['change', 'clear', '—', 'copy-name', 'copy-text']);
    expect(labels(entries)).toEqual([
      'Change artifact trait…', 'Clear', '—', 'Copy trait name', 'Copy trait text',
    ]);
    expect(item(entries, 'clear').danger).toBe(true);
    expect(item(entries, 'clear').disabled).toBeFalsy();
    click(entries, 'change');
    click(entries, 'clear');
    click(entries, 'copy-name');
    click(entries, 'copy-text');
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onClear).toHaveBeenCalledTimes(1);
    expect(onCopyName).toHaveBeenCalledTimes(1);
    expect(onCopyText).toHaveBeenCalledTimes(1);

    const empty = inspectorTraitMenuItems({
      kind: 'fused',
      hasValue: false,
      hasTrait: false,
      traitText: null,
      canClear: false,
      onChange: () => {},
      onClear: () => {},
      onCopyName: () => {},
      onCopyText: () => {},
    });
    expect(item(empty, 'change').label).toBe('Choose fusion partner…');
    expect(item(empty, 'clear').disabled).toBe(true);
    expect(item(empty, 'copy-name').disabled).toBe(true);
    expect(item(empty, 'copy-text').disabled).toBe(true);
    expect(traitChangeLabel('innate', true)).toBe('Change creature…');
    expect(traitChangeLabel('innate', false)).toBe('Choose creature…');
    expect(traitChangeLabel('artifact', false)).toBe('Choose artifact trait…');
  });

  it('builds creature header, fusion partner and gear line menus', () => {
    const calls: string[] = [];
    const entries = inspectorCreatureMenuItems({
      canClearCreature: true,
      canClearFusion: true,
      onChangeCreature: () => calls.push('creature'),
      onChangeFusion: () => calls.push('fusion'),
      onChangeArtifactTrait: () => calls.push('artifact-trait'),
      onClearCreature: () => calls.push('clear-creature'),
      onClearFusion: () => calls.push('clear-fusion'),
      onCopyName: () => calls.push('copy-name'),
      onCopySummary: () => calls.push('copy-summary'),
    });
    expect(ids(entries)).toEqual([
      'change-creature', 'change-fusion', 'change-artifact-trait', '—',
      'clear-creature', 'clear-fusion', '—', 'copy-name', 'copy-summary',
    ]);
    expect(item(entries, 'clear-creature').danger).toBe(true);
    for (const id of ['change-creature', 'change-fusion', 'change-artifact-trait', 'clear-creature', 'clear-fusion', 'copy-name', 'copy-summary']) {
      click(entries, id);
    }
    expect(calls).toEqual([
      'creature', 'fusion', 'artifact-trait', 'clear-creature', 'clear-fusion', 'copy-name', 'copy-summary',
    ]);
    const locked = inspectorCreatureMenuItems({
      canClearCreature: false,
      canClearFusion: false,
      onChangeCreature: () => {},
      onChangeFusion: () => {},
      onChangeArtifactTrait: () => {},
      onClearCreature: () => {},
      onClearFusion: () => {},
      onCopyName: () => {},
      onCopySummary: () => {},
    });
    expect(item(locked, 'clear-creature').disabled).toBe(true);
    expect(item(locked, 'clear-fusion').disabled).toBe(true);

    const fusionChange = vi.fn();
    const fusionClear = vi.fn();
    const fusionCopy = vi.fn();
    const fusion = inspectorFusionMenuItems({
      changeLabel: 'Change fusion partner…',
      hasFusionId: true,
      canClear: true,
      canCopyName: true,
      onChange: fusionChange,
      onClear: fusionClear,
      onCopyName: fusionCopy,
    });
    expect(labels(fusion)).toEqual(['Change fusion partner…', 'Clear fusion partner', '—', 'Copy partner name']);
    click(fusion, 'change');
    click(fusion, 'clear');
    click(fusion, 'copy-name');
    expect(fusionChange).toHaveBeenCalledTimes(1);
    expect(fusionClear).toHaveBeenCalledTimes(1);
    expect(fusionCopy).toHaveBeenCalledTimes(1);
    const fusionNone = inspectorFusionMenuItems({
      changeLabel: 'Choose creature…',
      hasFusionId: false,
      canClear: false,
      canCopyName: false,
      onChange: () => {},
      onClear: () => {},
      onCopyName: () => {},
    });
    expect(item(fusionNone, 'clear').disabled).toBe(true);
    expect(item(fusionNone, 'copy-name').disabled).toBe(true);

    const gear = inspectorGearMenuItems({
      onOpenArtifact: () => calls.push('gear-artifact'),
      onOpenNether: () => calls.push('gear-nether'),
      onOpenGems: () => calls.push('gear-gems'),
      onCopySummary: () => calls.push('copy-gear'),
    });
    expect(labels(gear)).toEqual([
      'Open Artifact in Inspector', 'Open Netherstone Builder', 'Open Spell Gems', '—', 'Copy gear summary',
    ]);
    for (const id of ['open-artifact', 'open-nether', 'open-gems', 'copy-gear-summary']) click(gear, id);
    expect(calls.slice(-5)).toEqual(['copy-summary', 'gear-artifact', 'gear-nether', 'gear-gems', 'copy-gear']);
  });

  it('formats the copyable slot summary', () => {
    const creature = (id: string, name: string, klass: string, traitId: string) => ({
      id, name, klass, traitId, traitName: `${name} trait`,
      family: 'Angel', race: 'Angel', materialName: 'M', materialId: 'm', sprite: null,
      isNew2_0: false, masteryTrait: '', acquisition: [], hasStats: true,
      baseStats: { health: 100, attack: 50, intelligence: 40, defense: 30, speed: 20, total: 240 },
    });
    const trait = (id: string, name: string) => ({ id, name, text: `${name} text`, acquisition: [] });
    const index = {
      creatureById: new Map([
        ['c1', creature('c1', 'Aegis Angel', 'Cleric', 't1')],
        ['c2', creature('c2', 'Smoke Devil', 'Sorcery', 't2')],
      ]),
      traitById: new Map([
        ['t1', trait('t1', 'Innate One')],
        ['t2', trait('t2', 'Fused Two')],
        ['t3', trait('t3', 'Artifact Three')],
      ]),
    } as unknown as DataIndexes;
    const slot = {
      ...createEmptySlot(3),
      creatureId: 'c1',
      fusionId: 'c2',
      artifactTraitId: 't3',
    };
    const summary = inspectorSlotSummary(slot, 0, index);
    expect(summary).toContain('Slot 01 — Aegis Angel (fused with Smoke Devil)');
    expect(summary).toContain('Class Sorcery');
    expect(summary).toContain('Innate: Innate One · Fused: Fused Two · Artifact: Artifact Three');
    expect(inspectorSlotSummary(createEmptySlot(3), 1, index)).toBe('Slot 02 — Empty slot');
    expect(inspectorSlotSummary({ ...createEmptySlot(3), creatureId: 'missing' }, 2, index)).toBe('Slot 03 — Unknown creature');
  });
});

describe('BoxInspector context menus', () => {
  it('builds relic row menus with bearer submenu and actions', () => {
    const calls: string[] = [];
    const entries = relicRowMenuItems({
      hasRelicChoice: true,
      hasRelicName: true,
      canAttuneActive: true,
      hasBearer: true,
      bearerOptions: [
        { index: 0, label: 'Slot 01 — Aegis Angel', disabled: false, current: true },
        { index: 1, label: 'Slot 02 — Smoke Devil', disabled: true, current: false },
        { index: 2, label: 'Slot 03 — Empty', disabled: false, current: false },
      ],
      onChange: () => calls.push('change'),
      onAttuneActive: () => calls.push('attune-active'),
      onSetBearer: (slotIndex) => calls.push(`bearer:${slotIndex}`),
      onClearBearer: () => calls.push('clear-bearer'),
      onCopyName: () => calls.push('copy-name'),
      onRemove: () => calls.push('remove'),
    });
    expect(ids(entries)).toEqual([
      'change', 'attune-active', 'attune-slot', 'clear-bearer', '—', 'copy-name', '—', 'remove',
    ]);
    expect(item(entries, 'remove').danger).toBe(true);
    const submenu = entries.find((e) => e.kind === 'submenu' && e.id === 'attune-slot');
    expect(submenu?.kind).toBe('submenu');
    if (submenu?.kind === 'submenu') {
      expect(labels(submenu.items)).toEqual([
        'Slot 01 — Aegis Angel (current)', 'Slot 02 — Smoke Devil', 'Slot 03 — Empty',
      ]);
      expect(item(submenu.items, 'attune-slot-0').disabled).toBe(true);
      expect(item(submenu.items, 'attune-slot-1').disabled).toBe(true);
      expect(item(submenu.items, 'attune-slot-2').disabled).toBeFalsy();
      click(submenu.items, 'attune-slot-2');
    }
    click(entries, 'change');
    click(entries, 'attune-active');
    click(entries, 'clear-bearer');
    click(entries, 'copy-name');
    click(entries, 'remove');
    expect(calls).toEqual(['bearer:2', 'change', 'attune-active', 'clear-bearer', 'copy-name', 'remove']);

    const empty = relicRowMenuItems({
      hasRelicChoice: false,
      hasRelicName: false,
      canAttuneActive: false,
      hasBearer: false,
      bearerOptions: [],
      onChange: () => {},
      onAttuneActive: () => {},
      onSetBearer: () => {},
      onClearBearer: () => {},
      onCopyName: () => {},
      onRemove: () => {},
    });
    expect(item(empty, 'change').label).toBe('Choose Relic…');
    expect(item(empty, 'clear-bearer').disabled).toBe(true);
    expect(item(empty, 'copy-name').disabled).toBe(true);
    expect(ids(empty)).not.toContain('attune-active');
    expect(ids(empty)).not.toContain('attune-slot');
  });

  it('builds card target tier and guild rows', () => {
    const tierCalls: number[] = [];
    const cards = cardRowMenuItems({
      isKnown: true,
      tiers: [1, 2, 3],
      target: 2,
      onSetTier: (tier) => tierCalls.push(tier),
      onRemove: () => tierCalls.push(-1),
      onCopyName: () => tierCalls.push(-2),
    });
    expect(ids(cards)).toEqual(['set-tier', 'copy-name', '—', 'remove']);
    const tiers = cards.find((e) => e.kind === 'submenu' && e.id === 'set-tier');
    expect(tiers?.kind).toBe('submenu');
    if (tiers?.kind === 'submenu') {
      expect(labels(tiers.items)).toEqual(['None', 'I', 'II', 'III']);
      expect(item(tiers.items, 'tier-2').disabled).toBe(true);
      click(tiers.items, 'tier-0');
      click(tiers.items, 'tier-3');
    }
    click(cards, 'copy-name');
    click(cards, 'remove');
    expect(tierCalls).toEqual([0, 3, -2, -1]);
    expect(item(cards, 'remove').danger).toBe(true);

    const unknownCards = cardRowMenuItems({
      isKnown: false, tiers: [], target: 0,
      onSetTier: () => {}, onRemove: () => {}, onCopyName: () => {},
    });
    expect(ids(unknownCards)).toEqual(['copy-name', '—', 'remove']);

    const guildCalls: Array<number | string> = [];
    const guild = guildRowMenuItems({
      rank: 12,
      onSetRank: (rank) => guildCalls.push(rank),
      onCopyName: () => guildCalls.push('copy'),
    });
    expect(labels(guild)).toEqual(['Set rank to 50', 'Clear target rank', '—', 'Copy guild name']);
    expect(item(guild, 'max-rank').disabled).toBeFalsy();
    expect(item(guild, 'clear-rank').disabled).toBeFalsy();
    click(guild, 'max-rank');
    click(guild, 'clear-rank');
    click(guild, 'copy-name');
    expect(guildCalls).toEqual([50, 0, 'copy']);
    const maxed = guildRowMenuItems({ rank: 50, onSetRank: () => {}, onCopyName: () => {} });
    expect(item(maxed, 'max-rank').disabled).toBe(true);
    const cleared = guildRowMenuItems({ rank: 0, onSetRank: () => {}, onCopyName: () => {} });
    expect(item(cleared, 'clear-rank').disabled).toBe(true);
  });
});

describe('MacroBuilder context menus', () => {
  it('builds saved macro row menus and actions', () => {
    const calls: string[] = [];
    const entries = macroRowMenuItems({
      lineCount: 2,
      onEdit: () => calls.push('edit'),
      onCopyName: () => calls.push('copy-name'),
      onCopyText: () => calls.push('copy-text'),
      onDelete: () => calls.push('delete'),
    });
    expect(ids(entries)).toEqual(['edit', 'copy-name', 'copy-text', '—', 'delete']);
    expect(item(entries, 'delete').danger).toBe(true);
    expect(item(entries, 'delete').label).toBe('Delete macro…');
    for (const id of ['edit', 'copy-name', 'copy-text', 'delete']) click(entries, id);
    expect(calls).toEqual(['edit', 'copy-name', 'copy-text', 'delete']);
    const empty = macroRowMenuItems({
      lineCount: 0, onEdit: () => {}, onCopyName: () => {}, onCopyText: () => {}, onDelete: () => {},
    });
    expect(item(empty, 'copy-text').disabled).toBe(true);
  });

  it('builds macro line move/copy/remove menus', () => {
    const moves: number[] = [];
    const calls: string[] = [];
    const entries = macroLineMenuItems({
      text: 'Cast Healing',
      lineIndex: 1,
      lineCount: 3,
      onMove: (delta) => moves.push(delta),
      onCopyText: () => calls.push('copy'),
      onRemove: () => calls.push('remove'),
    });
    expect(labels(entries)).toEqual(['Move line up', 'Move line down', 'Copy line text', '—', 'Remove line']);
    expect(item(entries, 'move-up').disabled).toBeFalsy();
    expect(item(entries, 'move-down').disabled).toBeFalsy();
    click(entries, 'move-up');
    click(entries, 'move-down');
    click(entries, 'copy-text');
    click(entries, 'remove');
    expect(moves).toEqual([-1, 1]);
    expect(calls).toEqual(['copy', 'remove']);
    expect(item(entries, 'remove').danger).toBe(true);
    const only = macroLineMenuItems({
      text: '', lineIndex: 0, lineCount: 1,
      onMove: () => {}, onCopyText: () => {}, onRemove: () => {},
    });
    expect(item(only, 'move-up').disabled).toBe(true);
    expect(item(only, 'move-down').disabled).toBe(true);
    expect(item(only, 'copy-text').disabled).toBe(true);
  });
});

describe('NetherstoneBuilder context menus', () => {
  it('builds nether trait and spell tile menus', () => {
    const calls: string[] = [];
    const trait = netherTileMenuItems({
      kind: 'trait',
      hasValue: true,
      entityName: 'Savage',
      entityText: 'Boosts attacks',
      onChange: () => calls.push('change-trait'),
      onClear: () => calls.push('clear-trait'),
      onCopyName: () => calls.push('copy-trait-name'),
      onCopyText: () => calls.push('copy-trait-text'),
    });
    expect(labels(trait)).toEqual([
      'Change trait…', 'Clear', '—', 'Copy trait name', 'Copy trait text',
    ]);
    expect(item(trait, 'clear').danger).toBe(true);
    for (const id of ['change', 'clear', 'copy-name', 'copy-text']) click(trait, id);
    expect(calls).toEqual(['change-trait', 'clear-trait', 'copy-trait-name', 'copy-trait-text']);

    const spell = netherTileMenuItems({
      kind: 'spell',
      hasValue: false,
      entityName: null,
      entityText: null,
      onChange: () => calls.push('choose-spell'),
      onClear: () => calls.push('clear-spell'),
      onCopyName: () => calls.push('copy-spell-name'),
      onCopyText: () => calls.push('copy-spell-text'),
    });
    expect(item(spell, 'change').label).toBe('Choose spell…');
    expect(item(spell, 'clear').disabled).toBe(true);
    expect(item(spell, 'copy-name').disabled).toBe(true);
    expect(item(spell, 'copy-text').disabled).toBe(true);
    click(spell, 'change');
    expect(calls.at(-1)).toBe('choose-spell');
  });

  it('builds nether header menus with toggle and action disabled states', () => {
    const calls: Array<boolean | string> = [];
    const enabled = netherHeaderMenuItems({
      enabled: true,
      canMatchRarity: true,
      canMatchAction: true,
      canMaxExtraSlots: true,
      canMaxAction: true,
      onSetEnabled: (on) => calls.push(on),
      onMatchRarity: () => calls.push('rarity'),
      onMaxExtraSlots: () => calls.push('extra'),
    });
    expect(labels(enabled)).toEqual([
      'Turn blueprint off', 'Match rarity to estimate', 'Max extra Spell Gem slots',
    ]);
    click(enabled, 'toggle');
    click(enabled, 'match-rarity');
    click(enabled, 'max-extra');
    expect(calls).toEqual([false, 'rarity', 'extra']);

    const disabled = netherHeaderMenuItems({
      enabled: false,
      canMatchRarity: false,
      canMatchAction: false,
      canMaxExtraSlots: false,
      canMaxAction: false,
      onSetEnabled: (on) => calls.push(on),
      onMatchRarity: () => {},
      onMaxExtraSlots: () => {},
    });
    expect(item(disabled, 'toggle').label).toBe('Turn blueprint on');
    expect(item(disabled, 'match-rarity').disabled).toBe(true);
    expect(item(disabled, 'max-extra').disabled).toBe(true);
    click(disabled, 'toggle');
    expect(calls.at(-1)).toBe(true);
  });
});

describe('PersonalityPicker context menus', () => {
  const rule: PersonalityRule = {
    id: 'careful',
    name: 'Careful',
    boostStat: 'health',
    penaltyStat: 'attack',
  };

  it('builds trigger and cell menus, clipboard text and previews', () => {
    expect(personalityClipboardText(rule)).toBe('Careful (Health ↑ / Attack ↓)');
    const calls: string[] = [];
    const trigger = personalityTriggerMenuItems({
      hasValue: true,
      isDisabled: false,
      onOpen: () => calls.push('open'),
      onClear: () => calls.push('clear'),
      onCopy: () => calls.push('copy'),
    });
    expect(ids(trigger)).toEqual(['open', 'clear', '—', 'copy']);
    expect(labels(trigger)).toEqual(['Change personality…', 'Clear personality', '—', 'Copy personality']);
    expect(item(trigger, 'clear').danger).toBe(true);
    click(trigger, 'open');
    click(trigger, 'clear');
    click(trigger, 'copy');
    expect(calls).toEqual(['open', 'clear', 'copy']);
    const noValue = personalityTriggerMenuItems({
      hasValue: false,
      isDisabled: false,
      onOpen: () => {},
      onClear: () => {},
      onCopy: () => {},
    });
    expect(item(noValue, 'clear').disabled).toBe(true);
    expect(item(noValue, 'copy').disabled).toBe(true);
    const disabled = personalityTriggerMenuItems({
      hasValue: true,
      isDisabled: true,
      onOpen: () => {},
      onClear: () => {},
      onCopy: () => {},
    });
    expect(item(disabled, 'open').disabled).toBe(true);
    expect(item(disabled, 'clear').disabled).toBe(true);
    expect(item(disabled, 'copy').disabled).toBeFalsy();

    const cellCalls: string[] = [];
    const cell = personalityCellMenuItems({
      name: 'Careful',
      hasValue: true,
      isDisabled: false,
      onSet: () => cellCalls.push('set'),
      onCopy: () => cellCalls.push('copy'),
      onClear: () => cellCalls.push('clear'),
    });
    expect(labels(cell)).toEqual(['Set Careful', 'Copy personality', '—', 'Clear personality']);
    click(cell, 'set');
    click(cell, 'copy');
    click(cell, 'clear');
    expect(cellCalls).toEqual(['set', 'copy', 'clear']);
    const cellNoValue = personalityCellMenuItems({
      name: 'Careful',
      hasValue: false,
      isDisabled: true,
      onSet: () => {},
      onCopy: () => {},
      onClear: () => {},
    });
    expect(item(cellNoValue, 'set').disabled).toBe(true);
    expect(item(cellNoValue, 'clear').disabled).toBe(true);
    expect(item(cellNoValue, 'copy').disabled).toBeFalsy();
  });

  it('renders the 5×5 matrix and picker without native title tooltips', () => {
    const rules: PersonalityRule[] = [];
    for (const boostStat of PERSONALITY_STATS) {
      for (const penaltyStat of PERSONALITY_STATS) {
        if (boostStat === penaltyStat) continue;
        rules.push({
          id: `${boostStat}-${penaltyStat}`,
          name: `${PERSONALITY_STAT_LABELS[boostStat]} / ${PERSONALITY_STAT_LABELS[penaltyStat]}`,
          boostStat,
          penaltyStat,
        });
      }
    }
    const data = { rules: { personalities: rules } } as unknown as AppData;
    expect(personalityMatrixCells(data)).toHaveLength(25);
    const html = renderToStaticMarkup(createElement(PersonalityPicker, {
      data,
      value: null,
      onChange: () => {},
      defaultOpen: true,
    }));
    expect((html.match(/data-personality-id="/g) ?? []).length).toBe(20);
    expect(html).not.toMatch(/\btitle="/);
    expect(html).toContain('data-personality-unset');
  });
});
