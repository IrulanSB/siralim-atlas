import { describe, expect, it } from 'vitest';
import {
  CLASS_ICONS,
  EMBLEM_ICONS,
  GAME_ICON_ALIASES,
  GAME_ICON_COUNTS,
  GAME_ICON_TOTAL,
  GAME_ICONS,
  MATERIAL_ICONS,
  MINION_ICONS,
  RELIC_ICONS,
  RESOURCE_ICONS,
  SPEC_ICONS,
  STAT_ICONS,
  STATUS_ICONS,
  gameIconUrl,
  hasGameIcon,
  resolveGameIcon,
  resolveGameIconKey,
} from './gameIcons';

describe('gameIcons manifest', () => {
  it('exports self-consistent counts and valid paths for every icon map', () => {
    const maps = {
      status: STATUS_ICONS, class: CLASS_ICONS, stat: STAT_ICONS, resource: RESOURCE_ICONS, spec: SPEC_ICONS,
      relic: RELIC_ICONS, minion: MINION_ICONS, emblem: EMBLEM_ICONS, material: MATERIAL_ICONS,
    } as const;
    let derivedTotal = 0;
    for (const [kind, map] of Object.entries(maps)) {
      const count = Object.keys(map).length;
      expect(count, kind).toBeGreaterThan(0);
      expect(GAME_ICON_COUNTS[kind as keyof typeof GAME_ICON_COUNTS], kind).toBe(count);
      derivedTotal += count;
    }
    expect(GAME_ICON_TOTAL).toBe(derivedTotal);
    expect(Object.values(GAME_ICON_COUNTS).reduce((a, b) => a + b, 0)).toBe(derivedTotal);
    expect(Object.keys(GAME_ICONS)).toHaveLength(Object.keys(maps).length);
    const allPaths = Object.values(GAME_ICONS).flatMap((map) => Object.values(map));
    expect(allPaths.length).toBe(derivedTotal);
    expect(allPaths.every((path) => /^sprites\/icons\/[a-z]+\/[a-z0-9-]+\.png$/.test(path))).toBe(true);
  });

  it('resolves statuses by full reference id, bare id or display name', () => {
    expect(resolveGameIconKey('status', 'debuff:burning')).toBe('burning');
    expect(resolveGameIconKey('status', 'burning')).toBe('burning');
    expect(resolveGameIconKey('status', 'Burning')).toBe('burning');
    expect(resolveGameIconKey('status', 'buff:protected')).toBe('protected');
    expect(resolveGameIcon('status', 'burning')).toBe('sprites/icons/statuses/burning.png');
    expect(hasGameIcon('status', 'debuff:burning')).toBe(true);
    expect(hasGameIcon('status', 'not-a-status')).toBe(false);
  });

  it('honours import.meta.env.BASE_URL when building URLs', () => {
    const url = gameIconUrl('status', 'burning');
    expect(url).not.toBeNull();
    const base = import.meta.env.BASE_URL.endsWith('/') ? import.meta.env.BASE_URL : `${import.meta.env.BASE_URL}/`;
    expect(url).toBe(`${base}sprites/icons/statuses/burning.png`);
    expect(url).not.toContain('//sprites');
    expect(gameIconUrl('status', 'nope')).toBeNull();
  });

  it('resolves specs by canonical id or display name, including legacy-named sprites', () => {
    expect(resolveGameIcon('spec', 'spec:hell-knight')).toBe('sprites/icons/specs/hell-knight.png');
    expect(resolveGameIcon('spec', 'Hell Knight')).toBe('sprites/icons/specs/hell-knight.png');
    expect(resolveGameIcon('spec', 'spec:defiler')).toBe('sprites/icons/specs/defiler.png');
    expect(resolveGameIcon('spec', 'spec:rune-knight')).toBe('sprites/icons/specs/rune-knight.png');
    expect(resolveGameIcon('spec', 'spec:sorcerer')).toBe('sprites/icons/specs/sorcerer.png');
    expect(resolveGameIcon('spec', 'Witch Doctor')).toBe('sprites/icons/specs/witch-doctor.png');
  });

  it('resolves relics, minions, emblems and materials with aliases and names', () => {
    expect(resolveGameIcon('relic', 'relic:prime-ventus')).toBe('sprites/icons/relics/prime-ventus.png');
    expect(resolveGameIcon('relic', 'Prime & Ventus')).toBe('sprites/icons/relics/prime-ventus.png');
    expect(resolveGameIcon('relic', 'Thousand Needles')).toBe('sprites/icons/relics/thousand-needles.png');
    expect(resolveGameIcon('relic', '5740-ng')).toBe('sprites/icons/relics/5740-ng.png');

    expect(resolveGameIcon('minion', 'minion:amalgamation')).toBe('sprites/icons/minions/amalgamation.png');
    expect(resolveGameIcon('minion', 'Torun Junior')).toBe('sprites/icons/minions/torun-junior.png');
    expect(resolveGameIcon('minion', 'inner-demons')).toBe('sprites/icons/minions/inner-demons.png');
    expect(resolveGameIcon('minion', 'minion:inner-demons')).toBe('sprites/icons/minions/inner-demons.png');
    expect(hasGameIcon('minion', 'minion:unstable-horror')).toBe(false);

    expect(resolveGameIcon('emblem', '4080')).toBe('sprites/icons/emblems/4080.png');
    expect(resolveGameIcon('emblem', 'r080')).toBe('sprites/icons/emblems/4080.png');
    expect(resolveGameIcon('emblem', 'emblem_r080')).toBe('sprites/icons/emblems/4080.png');
    expect(resolveGameIcon('emblem', 'Forgotten Lab')).toBe('sprites/icons/emblems/4080.png');
    expect(resolveGameIcon('emblem', "T'mere M'rgo")).toBe('sprites/icons/emblems/tmeremrgo.png');
    expect(resolveGameIcon('emblem', "Titan's Wound")).toBe('sprites/icons/emblems/mortem.png');
    expect(resolveGameIcon('emblem', 'Aeolian')).toBe('sprites/icons/emblems/aeolian.png');

    expect(resolveGameIcon('material', 'material:bloodsoaked-cross')).toBe(
      'sprites/icons/materials/bloodsoaked-cross.png',
    );
    expect(resolveGameIcon('material', 'Bloodsoaked Cross')).toBe(
      'sprites/icons/materials/bloodsoaked-cross.png',
    );
    expect(resolveGameIcon('material', "Adept's Tool Bag")).toBe(
      'sprites/icons/materials/adepts-tool-bag.png',
    );
    expect(resolveGameIcon('material', "Gorgon's Eye")).toBe('sprites/icons/materials/gorgons-eye.png');
    expect(GAME_ICON_ALIASES.emblem?.r080).toBe('4080');
    expect(GAME_ICON_ALIASES.emblem?.['forgotten-lab']).toBe('4080');
  });

  it('resolves classes, stats, resources and stat short aliases', () => {
    expect(resolveGameIcon('class', 'Chaos')).toBe('sprites/icons/classes/chaos.png');
    expect(resolveGameIcon('class', 'class:sorcery')).toBe('sprites/icons/classes/sorcery.png');
    expect(resolveGameIcon('stat', 'health')).toBe('sprites/icons/stats/health.png');
    expect(resolveGameIcon('stat', 'hlt')).toBe('sprites/icons/stats/health.png');
    expect(resolveGameIcon('stat', 'stat_hlt')).toBe('sprites/icons/stats/health.png');
    expect(resolveGameIcon('stat', 'intelligence')).toBe('sprites/icons/stats/intelligence.png');
    expect(resolveGameIcon('resource', 'brimstone')).toBe('sprites/icons/resources/brimstone.png');
    expect(resolveGameIcon('resource', 'resource_power')).toBe('sprites/icons/resources/power.png');
  });
});
