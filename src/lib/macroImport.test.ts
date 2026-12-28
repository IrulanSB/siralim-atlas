// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AppData, Build, MacroDef } from './types';
import { createEmptyBuild } from './build';
import { encodeMacroShare, macroShareHash } from './macroShare';
import { formatMacroText } from './macroText';
import {
  appendMacrosToBuild, downloadTextFile, isMacroShareText, macroExportText, macroImportFilename,
  macroImportHash, parseMacroImport, parseMacroImportHash, previewMacrosWithNames,
} from './macroImport';
import type { MacroRenderContext } from './macros';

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

const macro: MacroDef = {
  id: 'macro_a',
  name: 'Opening Turn',
  lines: [
    { testGroupId: 'this-creature', conditionId: 'health-gt', conditionParam: '20', actionId: 'attack', actionParam: 'random-enemy' },
    { testGroupId: 'this-creature', conditionId: 'has-debuff', conditionParam: 'debuff:silenced', actionId: 'cast-on', actionParam: 'spell:fireball', actionTargetParam: 'enemy-all' },
  ],
};

function emptyBuild(): Build {
  return createEmptyBuild('test');
}

describe('macro import preview', () => {
  it('parses Copy-Macro text with per-line OK/unresolved results and skips unresolved lines', () => {
    const text = [
      '# comment',
      'Opening Turn',
      'If this creature has > 20% Health, attack a random enemy',
      'If this creature has > 20% Health, attack the moon',
    ].join('\n');
    const preview = parseMacroImport(text, ctx);
    expect(preview.kind).toBe('text');
    expect(isMacroShareText(text)).toBe(false);
    expect(preview.counts).toEqual({ macros: 1, lines: 2, ok: 1, unresolved: 1 });
    expect(preview.blocks).toHaveLength(1);
    expect(preview.blocks[0]!.lines.map((line) => line.status)).toEqual(['ok', 'unresolved']);
    expect(preview.blocks[0]!.lines[1]!.error).toContain('Unknown target');
    expect(preview.macros).toHaveLength(1);
    expect(preview.macros[0]!.lines).toHaveLength(1);
    expect(preview.blocks[0]!.macro?.name).toBe('Opening Turn');
    expect(preview.unresolved).toHaveLength(1);
  });

  it('previews SAM1 share codes and hash links, and handles invalid codes honestly', () => {
    const code = encodeMacroShare(macro);
    expect(isMacroShareText(code)).toBe(true);
    const fromCode = parseMacroImport(code, ctx);
    expect(fromCode.kind).toBe('share');
    expect(fromCode.error).toBeUndefined();
    expect(fromCode.blocks).toHaveLength(1);
    expect(fromCode.blocks[0]!.lines.map((line) => line.status)).toEqual(['ok', 'ok']);
    expect(fromCode.macros[0]!.name).toBe('Opening Turn');
    expect(fromCode.macros[0]!.lines).toEqual(macro.lines);

    const link = `https://atlas.example/#/macro/import/${code}`;
    expect(isMacroShareText(link)).toBe(true);
    const fromLink = parseMacroImport(link, ctx);
    expect(fromLink.error).toBeUndefined();
    expect(fromLink.macros[0]!.name).toBe('Opening Turn');

    const bad = parseMacroImport('SAM1not-a-real-code', ctx);
    expect(bad.kind).toBe('share');
    expect(bad.macros).toEqual([]);
    expect(bad.error).toBeTruthy();

    const empty = parseMacroImport('   ', ctx);
    expect(empty.kind).toBe('empty');
    expect(empty.error).toBeUndefined();
  });

  it('round-trips formatted text and applies editable name overrides by block index', () => {
    const text = formatMacroText([macro, { id: 'macro_b', name: 'Second', lines: [macro.lines[0]!] }], ctx);
    const preview = parseMacroImport(text, ctx);
    expect(preview.macros).toHaveLength(2);
    expect(preview.errors).toEqual([]);
    const renamed = previewMacrosWithNames(preview, { 1: 'Renamed Second' });
    expect(renamed.map((m) => m.name)).toEqual(['Opening Turn', 'Renamed Second']);
    expect(macroExportText([renamed[0]!], ctx)).toBe(formatMacroText([macro], ctx));
  });
});

describe('macro import append and caps', () => {
  it('adds macros with fresh ids and respects the 24-macro cap, name cap and 20-line cap', () => {
    const build = emptyBuild();
    const longName = 'N'.repeat(90);
    const manyLines = Array.from({ length: 25 }, () => macro.lines[0]!);
    const first = appendMacrosToBuild(build, [{ id: 'macro_import_1', name: longName, lines: manyLines }]);
    expect(first.error).toBeUndefined();
    expect(first.added).toHaveLength(1);
    expect(first.added[0]!.id).not.toBe('macro_import_1');
    expect(first.added[0]!.name).toHaveLength(60);
    expect(first.added[0]!.lines).toHaveLength(20);
    expect(first.build.macros).toHaveLength(1);

    const full: Build = {
      ...build,
      macros: Array.from({ length: 24 }, (_, i) => ({ id: `m${i}`, name: `Macro ${i + 1}`, lines: [] })),
    };
    const blocked = appendMacrosToBuild(full, [macro]);
    expect(blocked.added).toEqual([]);
    expect(blocked.error).toContain('24');
    expect(blocked.build).toBe(full);
    expect(appendMacrosToBuild(build, []).error).toBeTruthy();
  });

  it('caps additions at the remaining slots and reports skipped macros', () => {
    const build: Build = {
      ...emptyBuild(),
      macros: Array.from({ length: 23 }, (_, i) => ({ id: `m${i}`, name: `Macro ${i + 1}`, lines: [] })),
    };
    const result = appendMacrosToBuild(build, [macro, { ...macro, name: 'Second' }]);
    expect(result.added).toHaveLength(1);
    expect(result.skipped).toBe(1);
    expect(result.build.macros).toHaveLength(24);
  });
});

describe('macro import route and filename helpers', () => {
  it('parses #/macro/import/SAM1… routes with optional build targets', () => {
    const code = encodeMacroShare(macro);
    expect(parseMacroImportHash(macroShareHash(code))).toEqual({ code, buildId: null });
    expect(parseMacroImportHash(macroImportHash(code, 'build_42'))).toEqual({ code, buildId: 'build_42' });
    expect(parseMacroImportHash(`#/build/build_7/macro/import/${code}`)).toEqual({ code, buildId: 'build_7' });
    expect(parseMacroImportHash('#/codex')).toBeNull();
    expect(parseMacroImportHash('#/macro/import/')).toBeNull();
    expect(parseMacroImportHash('')).toBeNull();
  });

  it('builds safe text filenames and guards SSR downloads', () => {
    expect(macroImportFilename('Opening Turn!')).toBe('siralim-macro-opening-turn.txt');
    expect(macroImportFilename('')).toBe('siralim-macro-macro.txt');
    expect(() => downloadTextFile('x.txt', 'hello')).not.toThrow();
  });
});
