import { describe, expect, it } from 'vitest';
import {
  normalizeFxToken,
  parseAnimAtlasManifest,
  selectFxAtlasForBeat,
} from './fxAtlas';

describe('animation atlas manifest adapter', () => {
  it('parses a sheets manifest with frame grids', () => {
    const manifest = parseAnimAtlasManifest({
      sheets: [
        {
          kind: 'spell',
          id: 'spe_flamestrike',
          name: 'Flamestrike',
          src: 'fx/flamestrike.webp',
          frameWidth: 128,
          frameHeight: 128,
          columns: 4,
          frameCount: 8,
          fps: 16,
        },
        {
          kind: 'creature',
          sprite: 'anim_badapple',
          subject: 'Bad Apple',
          file: 'fx/badapple.webp',
          frames: [1, 3, 5, 7],
          columns: 4,
          cellPx: 96,
        },
        {
          kind: 'relic',
          name: 'Blazefury',
          url: 'https://cdn.example/blazefury.webp',
          frameWidth: 64,
          frameHeight: 64,
          frames: [{ x: 0, y: 0, w: 64, h: 64 }, { x: 64, y: 0, w: 64, h: 64 }],
        },
      ],
    }, 'https://atlas.example/app/');
    expect(manifest).not.toBeNull();
    const sheets = manifest!.sheets;
    expect(sheets).toHaveLength(3);
    const spell = sheets.find((s) => s.kind === 'spell')!;
    expect(spell.src).toBe('https://atlas.example/app/fx/flamestrike.webp');
    expect(spell.frames).toHaveLength(8);
    expect(spell.frames[5]).toEqual({ x: 128, y: 128, w: 128, h: 128 });
    expect(spell.tokens).toContain('flamestrike');
    const creature = sheets.find((s) => s.kind === 'creature')!;
    expect(creature.frames).toEqual([
      { x: 96, y: 0, w: 96, h: 96 },
      { x: 288, y: 0, w: 96, h: 96 },
      { x: 96, y: 96, w: 96, h: 96 },
      { x: 288, y: 96, w: 96, h: 96 },
    ]);
    const relic = sheets.find((s) => s.kind === 'relic')!;
    expect(relic.src).toBe('https://cdn.example/blazefury.webp');
  });

  it('parses grouped/map manifests and rejects empty manifests', () => {
    const manifest = parseAnimAtlasManifest({
      atlases: {
        spell: {
          flamestrike: { file: 'spell/flamestrike.webp', columns: 4, frames: 8 },
        },
      },
    }, 'https://atlas.example/');
    expect(manifest?.sheets[0]).toMatchObject({ kind: 'spell', id: 'flamestrike', frameWidth: 64 });
    expect(parseAnimAtlasManifest({ sheets: [] }, 'https://x/')).toBeNull();
    expect(parseAnimAtlasManifest(null, 'https://x/')).toBeNull();
  });

  it('selects only real matching events per kind', () => {
    const manifest = parseAnimAtlasManifest({
      sheets: [
        { kind: 'spell', id: 'spe_flamestrike', name: 'Flamestrike', src: 'a.webp', frameCount: 8 },
        { kind: 'relic', id: 'anim_relic_blazefury', name: 'Blazefury', src: 'b.webp', frameCount: 6 },
        { kind: 'creature', id: 'anim_badapple', name: 'Bad Apple', src: 'c.webp', frameCount: 6 },
      ],
    }, 'https://atlas.example/')!;
    expect(selectFxAtlasForBeat(manifest, { kind: 'cast', spellName: 'Flame Lash' })).toBeNull();
    expect(selectFxAtlasForBeat(manifest, { kind: 'cast', spellName: 'Flamestrike', source: 'Artifact: Flamestrike' })?.sheet.id)
      .toBe('spe_flamestrike');
    expect(selectFxAtlasForBeat(manifest, { kind: 'proc', source: 'Relic: Blazefury' })?.sheet.id).toBe('anim_relic_blazefury');
    expect(selectFxAtlasForBeat(manifest, { kind: 'death', actorName: 'Bad Apple' })?.sheet.id).toBe('anim_badapple');
    expect(selectFxAtlasForBeat(manifest, { kind: 'attack', actorName: 'Bad Apple' })).toBeNull();
    expect(selectFxAtlasForBeat(null, { kind: 'cast', spellName: 'Flamestrike' })).toBeNull();
  });

  it('parses the public/anim manifest schema (atlases + sprites + mapping)', () => {
    const manifest = parseAnimAtlasManifest({
      atlases: {
        'spell-04': { url: 'anim/spell-04-abc.webp', width: 1024, height: 2112, frames: 512 },
        'relic-00': { url: 'anim/relic-00-def.webp', width: 1024, height: 1728, frames: 429 },
      },
      sprites: {
        spe_flamestrike: {
          category: 'spell', atlas: 'spell-04', fps: 12, loop: false,
          frames: [[0, 0, 64, 64], [64, 0, 64, 64]],
          mapping: { kind: 'spell', id: 'spell:flamestrike', name: 'Flamestrike' },
        },
        spe_unmapped: {
          category: 'spell', atlas: 'spell-04', fps: 12, loop: false,
          frames: [[0, 64, 64, 64]], mapping: null,
        },
        anim_relic_blazefury: {
          category: 'relic', atlas: 'relic-00', fps: 12, loop: false,
          frames: [[0, 0, 64, 64]],
          mapping: { kind: 'relic', id: 'relic:blazefury', name: 'Blazefury' },
        },
      },
    }, 'https://atlas.example/');
    expect(manifest).not.toBeNull();
    expect(manifest!.sheets).toHaveLength(2);
    const spell = manifest!.sheets.find((s) => s.kind === 'spell')!;
    expect(spell.id).toBe('spell:flamestrike');
    expect(spell.src).toBe('https://atlas.example/anim/spell-04-abc.webp');
    expect(spell.frames).toEqual([{ x: 0, y: 0, w: 64, h: 64 }, { x: 64, y: 0, w: 64, h: 64 }]);
    expect(spell.tokens).toContain('flamestrike');
    expect(selectFxAtlasForBeat(manifest, { kind: 'cast', spellName: 'Flamestrike' })?.sheet.id).toBe('spell:flamestrike');
    expect(selectFxAtlasForBeat(manifest, { kind: 'cast', spellName: 'Unmapped' })).toBeNull();
  });

  it('normalizes match tokens', () => {
    expect(normalizeFxToken('spe_flamestrike')).toBe('flamestrike');
    expect(normalizeFxToken('Relic: Blazefury')).toBe('blazefury');
    expect(normalizeFxToken('Artifact: Flame Lash')).toBe('flamelash');
    expect(normalizeFxToken('spell:flamestrike')).toBe('flamestrike');
  });
});
