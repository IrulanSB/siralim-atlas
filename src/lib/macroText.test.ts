// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, MacroDef } from './types';
import { formatMacroText, parseMacroLineText, parseMacroText } from './macroText';
import { macroToText, renderMacroLine, type MacroRenderContext } from './macros';

function readShard<T>(name: string): T {
  const url = new URL(`../../public/data/${name}.json`, import.meta.url);
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T;
}

const data = {
  spells: readShard<AppData['spells']>('spells'),
  traits: readShard<AppData['traits']>('traits'),
  reference: readShard<AppData['reference']>('reference'),
} satisfies Pick<AppData, 'spells' | 'traits' | 'reference'>;
const ctx: MacroRenderContext = { data };

const macroA: MacroDef = {
  id: 'macro_a',
  name: 'Opening Turn',
  lines: [
    { testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '20', actionId: 'attack', actionParam: 'random-enemy' },
    {
      testGroupId: 'ally',
      testGroupParam: '2',
      conditionId: 'has-buff',
      conditionParam: 'buff:agile',
      actionId: 'cast-on',
      actionParam: 'spell:fireball',
      actionTargetParam: 'enemy-all',
    },
    {
      testGroupId: 'enemy-all',
      conditionId: 'has-minion',
      conditionParam: 'minion:amalgamation',
      actionId: 'cast-random-ethereal',
    },
  ],
};

const macroB: MacroDef = {
  id: 'macro_b',
  name: 'Emergency Defend',
  lines: [
    { testGroupId: 'this-creature', conditionId: 'health-lt', conditionParam: '50', actionId: 'defend' },
  ],
};

describe('macro text parser', () => {
  it('round-trips Copy Macro text with blank-line separated macros', () => {
    const text = formatMacroText([macroA, macroB], ctx);
    expect(text).toContain('Opening Turn\nIf this creature has > 20% Health, attack a random enemy');
    expect(text).toContain('\n\nEmergency Defend\n');
    const parsed = parseMacroText(text, ctx);
    expect(parsed.errors).toEqual([]);
    expect(parsed.unresolved).toEqual([]);
    expect(parsed.blocks).toHaveLength(2);
    expect(parsed.macros).toHaveLength(2);
    expect(parsed.macros[0]!.name).toBe('Opening Turn');
    expect(parsed.macros[0]!.lines).toEqual(macroA.lines);
    expect(parsed.macros[1]!.lines).toEqual(macroB.lines);
    expect(parsed.counts).toEqual({ macros: 2, lines: 4, ok: 4, unresolved: 0 });
    expect(text).toBe([macroToText(macroA, ctx), macroToText(macroB, ctx)].join('\n\n'));
  });

  it('parses the documented example line into ids using verbatim game wording', () => {
    const result = parseMacroLineText('If this creature has > 20% Health, attack a random enemy', ctx);
    expect('line' in result).toBe(true);
    if (!('line' in result)) return;
    expect(result.line).toEqual({
      testGroupId: 'this-creature',
      conditionId: 'health-gt',
      conditionParam: '20',
      actionId: 'attack',
      actionParam: 'random-enemy',
    });
    expect(result.text).toBe('If this creature has > 20% Health, attack a random enemy');
    expect(renderMacroLine(result.line, ctx)).toMatchObject({ complete: true, text: result.text });
  });

  it('ignores # comment lines and blank-line noise while keeping per-line results', () => {
    const text = [
      '# opening comment',
      '  # indented comment',
      '',
      'Mixed Macro',
      '# ignored inside the block',
      'If this creature has < 50% Health, defend',
      'If this creature has > 20% Health, attack a random enemy',
      'If this creature has > 20% Health, attack the moon',
      '',
      '',
      'Second',
      'If this creature has > 20% Health, attack a random enemy',
    ].join('\n');
    const parsed = parseMacroText(text, ctx);
    expect(parsed.blocks.map((b) => b.name)).toEqual(['Mixed Macro', 'Second']);
    expect(parsed.blocks[0]!.lines.map((l) => l.status)).toEqual(['ok', 'ok', 'unresolved']);
    expect(parsed.blocks[0]!.lines[2]!.error).toContain('Unknown target');
    expect(parsed.counts).toEqual({ macros: 2, lines: 4, ok: 3, unresolved: 1 });
    expect(parsed.unresolved).toHaveLength(1);
    // Only resolved lines are imported; the unresolved line is reported for preview editing.
    expect(parsed.macros[0]!.lines.map((l) => l.actionId)).toEqual(['defend', 'attack']);
    expect(parsed.macros).toHaveLength(2);
  });

  it('reports out-of-range numeric params and unknown traits without guessing', () => {
    const pct = parseMacroLineText('If this creature has > 150% Health, attack a random enemy', ctx);
    expect('error' in pct && pct.error).toContain('Invalid percent value "150"');
    const traitCtx = parseMacroLineText('If this creature has > 20% Health, cast Not A Real Spell', ctx);
    expect('error' in traitCtx && traitCtx.error).toContain('Unknown spell "Not A Real Spell"');
    const missing = parseMacroLineText('If this creature has > 20% Health, attack a random enemy');
    expect('line' in missing).toBe(true);
    const noData = parseMacroLineText('If this creature has Not A Real Buff, defend', ctx);
    expect('error' in noData).toBe(true);
    // has-buff / has-debuff / has-minion share the "has {1}" wording; the resolved value kind disambiguates.
    const debuff = parseMacroLineText('If this creature has Silenced, defend', ctx);
    expect('line' in debuff && debuff.line).toMatchObject({ conditionId: 'has-debuff', conditionParam: 'debuff:silenced' });
    const buff = parseMacroLineText('If this creature has Agile, defend', ctx);
    expect('line' in buff && buff.line).toMatchObject({ conditionId: 'has-buff', conditionParam: 'buff:agile' });
    const minion = parseMacroLineText('If this creature has Amalgamation, defend', ctx);
    expect('line' in minion && minion.line).toMatchObject({ conditionId: 'has-minion', conditionParam: 'minion:amalgamation' });
  });

  it('keeps a name-only macro as an empty macro and skips all-unresolved blocks on import', () => {
    const parsed = parseMacroText('Empty Macro\n\nBroken Macro\nNot a macro line', ctx);
    expect(parsed.blocks).toHaveLength(2);
    expect(parsed.blocks[0]!.macro).toEqual({ id: 'macro_import_1', name: 'Empty Macro', lines: [] });
    expect(parsed.macros.map((m) => m.name)).toEqual(['Empty Macro']);
    expect(parsed.unresolved).toHaveLength(1);
    expect(parsed.unresolved[0]!.error).toContain('must start with "If "');
  });

  it('returns empty results for blank input', () => {
    const parsed = parseMacroText('  \n# only comment\n\n', ctx);
    expect(parsed.blocks).toEqual([]);
    expect(parsed.macros).toEqual([]);
    expect(parsed.counts).toEqual({ macros: 0, lines: 0, ok: 0, unresolved: 0 });
  });
});
