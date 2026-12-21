import fs from 'node:fs';
import path from 'node:path';

export const ROOT = 'C:/Users/iru/Documents/siralum';
export const BASE = process.env.BASE_URL || 'http://127.0.0.1:4195/';
export const STORE_KEY = 'siralim-atlas.builds.v1';

export function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}

/** Build the seeded demo Saved builds from real compiled Atlas guide stage snapshots. */
export function seedBuilds() {
  const guides = readJson('public/data/atlasGuides.json').guides;
  const pick = (slug, stageId) => {
    const g = guides.find((x) => x.slug === slug);
    const s = g?.stages.find((x) => x.id === stageId);
    if (!g || !s) throw new Error(`missing guide stage ${slug}/${stageId}`);
    return { g, s };
  };
  const make = (slug, stageId, id, name, updatedAt) => {
    const { g, s } = pick(slug, stageId);
    return {
      ...structuredClone(s.build),
      id,
      name,
      createdAt: updatedAt,
      updatedAt,
      originGuideId: g.id,
      originStageId: s.id,
    };
  };
  return [
    make('hell-knight-infernal-vanguard', 'endgame', 'demo_hk_end', 'Hell Knight — Infernal Vanguard (Endgame)', '2026-12-20T18:40:00.000Z'),
    make('animator-corpse-bloom', 'endgame', 'demo_anim_end', 'Animator — Corpse Bloom (Endgame)', '2026-12-20T16:15:00.000Z'),
    make('pyromancer-efreet-living-flame', 'endgame', 'demo_pyro_end', 'Pyromancer — Efreet Living Flame (Endgame)', '2026-12-19T21:05:00.000Z'),
    make('hell-knight-infernal-vanguard', 'mid', 'demo_hk_mid', 'Hell Knight — Infernal Vanguard (Mid)', '2026-12-18T14:20:00.000Z'),
  ];
}

if (process.argv[1] && process.argv[1].endsWith('seed.mjs')) {
  const b = seedBuilds();
  console.log(b.map((x) => `${x.id} | ${x.name} | party ${x.party.filter((s) => s.creatureId).length}/6`).join('\n'));
}
