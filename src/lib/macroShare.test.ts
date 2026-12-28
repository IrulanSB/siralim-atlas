import LZString from 'lz-string';
import { describe, expect, it } from 'vitest';
import type { MacroDef } from './types';
import {
  MACRO_SHARE_PREFIX,
  buildMacroShareUrl,
  decodeMacroShare,
  encodeMacroShare,
  macroShareHash,
} from './macroShare';
import { sanitizeMacros } from './macros';

const macro: MacroDef = {
  id: 'macro_test_1',
  name: 'Test Macro ✓',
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
  ],
};

const second: MacroDef = {
  id: 'macro_test_2',
  name: 'Defend Low',
  lines: [{ testGroupId: 'this-creature', conditionId: 'health-lt', conditionParam: '50', actionId: 'defend' }],
};

describe('macro share codes', () => {
  it('uses the SAM1 prefix and round-trips single or multiple macros', () => {
    const single = encodeMacroShare(macro);
    expect(single.startsWith(MACRO_SHARE_PREFIX)).toBe(true);
    const decodedSingle = decodeMacroShare(single);
    expect(decodedSingle.error).toBeUndefined();
    expect(decodedSingle.macros).toEqual([macro]);

    const multi = encodeMacroShare([macro, second]);
    expect(multi.startsWith(MACRO_SHARE_PREFIX)).toBe(true);
    const decodedMulti = decodeMacroShare(multi);
    expect(decodedMulti.error).toBeUndefined();
    expect(decodedMulti.macros).toEqual([macro, second]);
    expect(decodedMulti.warnings).toEqual([]);
  });

  it('accepts hash links, full URLs, encoded codes and ?code= links', () => {
    const code = encodeMacroShare(macro);
    expect(decodeMacroShare(`${macroShareHash(code)}`).macros).toEqual([macro]);
    expect(decodeMacroShare(`https://siralim-atlas.example/#/macro/import/${code}`).macros).toEqual([macro]);
    expect(decodeMacroShare(`#/macro/import/${code}?from=home`).macros).toEqual([macro]);
    expect(decodeMacroShare(`?code=${encodeURIComponent(code)}`).macros).toEqual([macro]);
    const base = 'https://siralim-atlas.example/app/';
    const url = buildMacroShareUrl(macro, { origin: 'https://siralim-atlas.example', pathname: '/app/' });
    expect(url.startsWith(`${base}#/macro/import/${MACRO_SHARE_PREFIX}`)).toBe(true);
    expect(decodeMacroShare(url).macros).toEqual([macro]);
  });

  it('rejects empty, truncated, malformed and non-macro codes with clear errors', () => {
    expect(decodeMacroShare('').error).toMatch(/Paste a macro share code/);
    expect(decodeMacroShare('   ').error).toMatch(/Paste a macro share code/);
    expect(decodeMacroShare('SAM1not-a-code').error).toMatch(/could not be decoded/);
    const valid = encodeMacroShare(macro);
    expect(decodeMacroShare(valid.slice(0, Math.floor(valid.length / 2))).error).toMatch(/could not be decoded/);
    const emptyJson = MACRO_SHARE_PREFIX + LZString.compressToEncodedURIComponent(JSON.stringify({ v: 1, macros: [] }));
    expect(decodeMacroShare(emptyJson).error).toMatch(/does not contain any/);
    const buildLike = MACRO_SHARE_PREFIX + LZString.compressToEncodedURIComponent(JSON.stringify({ name: 'Not macros', party: [] }));
    expect(decodeMacroShare(buildLike).error).toMatch(/Siralim Atlas macros/);
    const invalidMacro = MACRO_SHARE_PREFIX + LZString.compressToEncodedURIComponent(JSON.stringify({
      v: 1,
      macros: [{ bogus: true }, { testGroupId: 'nope' }],
    }));
    expect(decodeMacroShare(invalidMacro).error).toMatch(/not contain any valid macros/);
  });

  it('drops invalid entries/lines with warnings and keeps valid macros', () => {
    const payload = {
      v: 1,
      macros: [
        macro,
        { bogus: true },
        { id: 'm3', name: 'Mixed', lines: [...macro.lines, { testGroupId: 'bad', conditionId: 'bad', actionId: 'bad' }] },
      ],
    };
    const code = MACRO_SHARE_PREFIX + LZString.compressToEncodedURIComponent(JSON.stringify(payload));
    const result = decodeMacroShare(code);
    expect(result.error).toBeUndefined();
    expect(result.macros.map((m) => m.name)).toEqual(['Test Macro ✓', 'Mixed']);
    expect(result.macros[1]!.lines).toHaveLength(2);
    expect(result.warnings.join(' ')).toMatch(/invalid macro/);
    expect(result.warnings.join(' ')).toMatch(/invalid macro line/);
  });

  it('sanitizes before encoding and refuses empty macro input', () => {
    const dirty: MacroDef = {
      id: 'dirty',
      name: '  Dirty   Name  ',
      lines: [
        ...macro.lines,
        { testGroupId: 'bad', conditionId: 'bad', actionId: 'bad' },
      ],
    };
    const decoded = decodeMacroShare(encodeMacroShare(dirty));
    expect(decoded.macros[0]!.name).toBe('Dirty Name');
    expect(decoded.macros[0]!.lines).toEqual(sanitizeMacros([macro])![0]!.lines);
    expect(() => encodeMacroShare({ id: 'empty', name: 'Empty', lines: [] })).not.toThrow();
    expect(() => encodeMacroShare({} as MacroDef)).toThrow(/no valid macros/);
  });
});
