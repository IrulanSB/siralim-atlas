import type { AppData, ArtifactMod, ArtifactType, DataIndexes, Spell } from '../types';
import { artifactTierRules } from '../build';
import { CLASS_PRIMARY_STAT, SIM_CONSTANTS } from './assumptions';
import { analyzeArtifactMod, analyzeSpell } from './effects';
import type { ScenarioDef, SimEnemyGem, StatKey } from './types';

/**
 * Fair, honestly-labeled enemy loadout (Modeled / Approximation).
 *
 * Real game facts (verified from wiki/in-game inspection):
 *  - Enemies have artifacts and class-appropriate Spell Gems; their artifacts scale in tier
 *    with Realm Depth, eventually reaching tier 50 with all stat and trick slots filled.
 *  - Enemy spell gems generally carry no enchant properties (2-3 class-legal gems is reasonable).
 *  - Enemies have innate traits (and fused traits under Instability); no Relics/Cards/Guilds.
 *  - Bosses are immune to instant-kill effects.
 *
 * Modeling assumptions (explicitly labeled, not game-published numbers):
 *  - Enemy artifact tier follows ENEMY_ARTIFACT_TIER_SCHEDULE by Realm Depth, reaching tier
 *    50 at RD 240+. Gate / Nether / False God templates use their endgame depth when the
 *    scenario has no explicit depth.
 *  - Artifact type is the class primary-stat artifact; every unlocked stat slot uses the
 *    primary-stat material and every unlocked trick slot uses the modeled offense/defense trick
 *    (exact enemy socket choices are not published; magnitudes reuse the same artifact-mod
 *    assumptions as the player model).
 *  - Enemy gems are the first 3 distinct modeled damaging class spells at tier 15, no properties.
 *  - No Relics, cards, guilds or Nether Stones are assumed for enemies.
 */

export const ENEMY_ARTIFACT_TIER_SCHEDULE: readonly { rd: number; tier: number }[] = Object.freeze([
  { rd: 1, tier: 5 },
  { rd: 15, tier: 10 },
  { rd: 30, tier: 15 },
  { rd: 50, tier: 20 },
  { rd: 75, tier: 30 },
  { rd: 100, tier: 35 },
  { rd: 150, tier: 40 },
  { rd: 200, tier: 45 },
  { rd: 240, tier: 50 },
]);

export const ENEMY_LOADOUT_ASSUMPTION = 'Enemy loadout (Modeled approximation): innate/fused traits, class-legal property-less tier-15 Spell Gems (up to 3), and a class artifact whose tier scales with Realm Depth to tier 50 with unlocked stat/trick slots; no Relics, cards, guilds or Nether Stones. Boss multipliers remain benchmark approximations.';

function clampTier(v: number, maxTier: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.max(1, Math.min(maxTier, Math.round(v)));
}

/** Enemy artifact tier modeled from Realm Depth (Modeling approximation; reaches T50 at RD 240+). */
export function enemyArtifactTierForDepth(realmDepth: number, category?: ScenarioDef['category'] | null, explicitTier?: number | null): number {
  if (typeof explicitTier === 'number' && Number.isFinite(explicitTier)) return clampTier(explicitTier, 50);
  const rdRaw = typeof realmDepth === 'number' && Number.isFinite(realmDepth) ? realmDepth : 1;
  let rd = rdRaw;
  if (category === 'gate' || category === 'falsegod') rd = Math.max(rd, 240);
  else if (category === 'nether' || category === 'master') rd = Math.max(rd, 100);
  // Explicit low depths still use the lowest scheduled tier; high depths reach T50.
  let chosen = ENEMY_ARTIFACT_TIER_SCHEDULE[0]!.tier;
  for (const step of ENEMY_ARTIFACT_TIER_SCHEDULE) {
    if (rd >= step.rd) chosen = step.tier;
  }
  return clampTier(chosen, 50);
}

export interface EnemyArtifactLoadout {
  tier: number;
  type: ArtifactType | null;
  typeId: string | null;
  statModIds: string[];
  trickModIds: string[];
  statPct: Partial<Record<StatKey, number>>;
  dealtPct: { attack: number; spell: number; indirect: number };
  takenLessPct: number;
  label: string;
  rules: string[];
}

/** Resolve the modeled enemy artifact loadout (stats + rules) for a creature class at a depth. */
export function resolveEnemyArtifactLoadout(args: {
  klass: string;
  realmDepth: number;
  category?: ScenarioDef['category'] | null;
  explicitTier?: number | null;
  data: Pick<AppData, 'rules'> | null | undefined;
  index: DataIndexes;
}): EnemyArtifactLoadout | null {
  const { klass, realmDepth, category, explicitTier, data, index } = args;
  if (!data?.rules) return null;
  const cfg = artifactTierRules(data);
  const tier = Math.min(cfg.maxTier, enemyArtifactTierForDepth(realmDepth, category, explicitTier));
  const primaryStat = CLASS_PRIMARY_STAT[klass] ?? 'attack';
  const statNames: Record<StatKey, string> = {
    health: 'health', attack: 'attack', intelligence: 'intelligence', defense: 'defense', speed: 'speed',
  };
  const typeDef = data.rules.artifactTypes.find((t) => t.stat.toLowerCase() === statNames[primaryStat])
    ?? data.rules.artifactTypes[0];
  const type = typeDef ? index.artifactTypeById.get(typeDef.id) ?? null : null;
  const statMods: ArtifactMod[] = [];
  const trickMods: ArtifactMod[] = [];
  if (typeDef) {
    const statId = `artmod:${primaryStat}`;
    const statMod = index.artModById.get(statId) ?? null;
    cfg.statSlotTiers.forEach((unlockTier, i) => {
      if (i < 3 && tier >= unlockTier && statMod) statMods.push(statMod);
    });
    const trickIds = primaryStat === 'intelligence'
      ? ['artmod:spellpotency', 'artmod:damagereduction']
      : ['artmod:attackdamage', 'artmod:damagereduction'];
    cfg.trickSlotTiers.forEach((unlockTier, i) => {
      if (i < 2 && tier >= unlockTier) {
        const mod = index.artModById.get(trickIds[i] ?? '');
        if (mod) trickMods.push(mod);
      }
    });
  }
  const statPct: Partial<Record<StatKey, number>> = {};
  const dealtPct = { attack: 0, spell: 0, indirect: 0 };
  let takenLessPct = 0;
  const rules: string[] = [];
  const typeFactor = Math.min(1, Math.max(0, tier / 50));
  if (type) {
    const pct = SIM_CONSTANTS.artifactTypeStatPctAt50 * typeFactor;
    statPct[primaryStat] = (statPct[primaryStat] ?? 0) + pct;
    rules.push(`${type.name} T${tier}: +${(pct * 100).toFixed(1)}% ${type.stat} (same artifact-type assumption as the player model, scaled to enemy depth tier)`);
  }
  for (const mod of statMods) {
    const mm = analyzeArtifactMod(mod);
    for (const [k, v] of Object.entries(mm.statPct) as [StatKey, number][]) {
      statPct[k] = (statPct[k] ?? 0) + (v ?? 0);
    }
    dealtPct.attack += mm.dealtPct.attack; dealtPct.spell += mm.dealtPct.spell; dealtPct.indirect += mm.dealtPct.indirect;
    if (mm.takenLessPct > 0) takenLessPct = 1 - (1 - takenLessPct) * (1 - Math.min(0.9, mm.takenLessPct));
  }
  if (statMods.length > 0) {
    rules.push(`${statMods.length}/3 stat slots filled with ${statMods[0]!.name} material (${(SIM_CONSTANTS.artifactStatSlotPctPerStat * 100)}% of stat per slot assumption)`);
  }
  for (const mod of trickMods) {
    const mm = analyzeArtifactMod(mod);
    dealtPct.attack += mm.dealtPct.attack; dealtPct.spell += mm.dealtPct.spell; dealtPct.indirect += mm.dealtPct.indirect;
    if (mm.takenLessPct > 0) takenLessPct = 1 - (1 - takenLessPct) * (1 - Math.min(0.9, mm.takenLessPct));
  }
  if (trickMods.length > 0) {
    rules.push(`${trickMods.length}/2 trick slots filled: ${trickMods.map((m) => m.name).join(', ')} (modeled magnitudes re-use the player artifact-mod assumptions)`);
  }
  const statModIds = statMods.map((m) => m.id);
  const trickModIds = trickMods.map((m) => m.id);
  return {
    tier,
    type,
    typeId: typeDef?.id ?? null,
    statModIds,
    trickModIds,
    statPct,
    dealtPct,
    takenLessPct: Math.min(0.9, takenLessPct),
    label: type ? `${type.name} T${tier}` : `Artifact T${tier}`,
    rules: [
      `Modeled enemy artifact: ${type ? `${type.name} T${tier}` : `T${tier}`} (tier scales with Realm Depth; T50 with all stat/trick slots at high depth). Exact enemy socket choices are not published; stats reuse the app's artifact assumptions.`,
      ...rules,
      'No Relics, cards, guilds or Nether Stones are assumed for enemies.',
    ],
  };
}

const gemCache = new WeakMap<object, Map<string, SimEnemyGem[]>>();

/** Deterministic tier-15 property-less class-legal damaging gems for an enemy class. */
export function defaultEnemyGems(klass: string, data: Pick<AppData, 'spells'> | null | undefined): SimEnemyGem[] {
  if (!data || !Array.isArray(data.spells)) return [];
  let perData = gemCache.get(data as object);
  if (!perData) {
    perData = new Map();
    gemCache.set(data as object, perData);
  }
  const cached = perData.get(klass);
  if (cached) return cached.map((g) => ({ ...g }));
  const candidates: { spell: Spell; score: number }[] = [];
  for (const spell of data.spells) {
    if (spell.klass !== klass) continue;
    const m = analyzeSpell(spell);
    if (!m.modeled || !m.damage || m.conditional) continue;
    const tierPotency = m.damage.tier?.potency ?? 1;
    const ignore = m.damage.tier?.ignoreDefense ?? 0;
    const score = tierPotency + ignore * 0.5;
    candidates.push({ spell, score });
  }
  candidates.sort((a, b) => b.score - a.score || a.spell.name.localeCompare(b.spell.name) || a.spell.id.localeCompare(b.spell.id));
  const seen = new Set<string>();
  const gems: SimEnemyGem[] = [];
  for (const { spell } of candidates) {
    if (seen.has(spell.id)) continue;
    seen.add(spell.id);
    gems.push({ spellId: spell.id, tier: 15 });
    if (gems.length >= 3) break;
  }
  perData.set(klass, gems.map((g) => ({ ...g })));
  return gems.map((g) => ({ ...g }));
}

/** Whether the enemy should receive auto-generated gems (none explicitly provided). */
export function shouldAutoAssignEnemyGems(explicit: SimEnemyGem[] | undefined | null): boolean {
  return !Array.isArray(explicit) || explicit.length === 0;
}
