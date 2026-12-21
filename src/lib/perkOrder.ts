import type { AppData, Build, Perk } from './types';
import { activePerkPoints, specPerks } from './build';

export type PerkOrderDirection = 'up' | 'down';

export interface SelectedPerkInOrder {
  perk: Perk;
  rank: number;
  /** Rank × costPerRank. */
  cost: number;
  /** Zero-based position in the normalized perk order. */
  orderIndex: number;
}

function sameStringArray(a: string[] | undefined, b: string[]): boolean {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Normalize the advisory author pick order for the active specialization.
 * Drops duplicates, unknown/non-current-spec ids, and perks with zero ranks, then appends
 * ranked active-spec perks missing from the stored order in `specPerks` data order.
 * Idempotent and never mutates the build.
 */
export function normalizePerkOrder(build: Build, data: AppData): string[] {
  const perks = specPerks(build, data);
  const { ranks } = activePerkPoints(build, data);
  const allowed = new Set(perks.map((p) => p.id));
  const seen = new Set<string>();
  const out: string[] = [];
  const raw = Array.isArray(build.perkOrder) ? build.perkOrder : [];
  for (const id of raw) {
    if (typeof id !== 'string') continue;
    if (!allowed.has(id) || !(ranks[id] > 0) || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  for (const p of perks) {
    if (seen.has(p.id) || !(ranks[p.id] > 0)) continue;
    seen.add(p.id);
    out.push(p.id);
  }
  return out;
}

/**
 * All perks of the active specialization in display order: ranked perks first in author pick
 * order, then unranked perks in `specPerks` data order.
 */
export function orderedSpecPerks(build: Build, data: AppData): Perk[] {
  const perks = specPerks(build, data);
  if (perks.length === 0) return [];
  const byId = new Map(perks.map((p) => [p.id, p]));
  const order = normalizePerkOrder(build, data);
  const ranked = new Set(order);
  const out: Perk[] = [];
  for (const id of order) {
    const perk = byId.get(id);
    if (perk) out.push(perk);
  }
  for (const p of perks) {
    if (!ranked.has(p.id)) out.push(p);
  }
  return out;
}

/** Ranked active-spec perks with their rank, point cost and pick-order index. */
export function selectedPerksInOrder(build: Build, data: AppData): SelectedPerkInOrder[] {
  const perks = specPerks(build, data);
  if (perks.length === 0) return [];
  const byId = new Map(perks.map((p) => [p.id, p]));
  const { ranks } = activePerkPoints(build, data);
  const order = normalizePerkOrder(build, data);
  const out: SelectedPerkInOrder[] = [];
  order.forEach((id, orderIndex) => {
    const perk = byId.get(id);
    const rank = ranks[id] ?? 0;
    if (!perk || rank <= 0) return;
    out.push({ perk, rank, cost: rank * perk.costPerRank, orderIndex });
  });
  return out;
}

function moveNormalizedOrder(
  build: Build,
  order: string[],
  index: number,
  direction: PerkOrderDirection,
): Build {
  const target = direction === 'up' ? index - 1 : index + 1;
  if (target < 0 || target >= order.length) return build;
  const next = order.slice();
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return { ...build, perkOrder: next };
}

/**
 * Move one selected perk up or down in pick order. Operates on the normalized order; returns the
 * same build when the perk is not ranked/selected or is already at the requested edge.
 */
export function movePerkOrder(
  build: Build,
  data: AppData,
  perkId: string,
  direction: PerkOrderDirection,
): Build {
  const order = normalizePerkOrder(build, data);
  const index = order.indexOf(perkId);
  if (index < 0) return build;
  return moveNormalizedOrder(build, order, index, direction);
}

/** Move the selected perk at a zero-based normalized order index up or down. */
export function movePerkOrderAt(
  build: Build,
  data: AppData,
  orderIndex: number,
  direction: PerkOrderDirection,
): Build {
  const order = normalizePerkOrder(build, data);
  if (!Number.isInteger(orderIndex) || orderIndex < 0 || orderIndex >= order.length) return build;
  return moveNormalizedOrder(build, order, orderIndex, direction);
}

/**
 * Set a perk's rank (clamped to 0..perk.ranks) while maintaining pick order. Active-spec perks
 * with a positive rank are appended to the normalized order when newly selected; rank 0 removes
 * the rank entry and drops the perk from pick order. Returns the same build when nothing changes.
 */
export function setPerkRankWithOrder(
  build: Build,
  data: AppData,
  perkId: string,
  rank: number,
): Build {
  const perk = specPerks(build, data).find((p) => p.id === perkId);
  if (!perk) return build;

  const numeric = Number.isFinite(rank) ? Math.round(rank) : 0;
  const target = Math.max(0, Math.min(perk.ranks, numeric));
  const currentRaw = build.perkRanks[perkId];
  const rankAlready = target > 0 ? currentRaw === target : currentRaw === undefined;
  const orderHas = Array.isArray(build.perkOrder) && build.perkOrder.includes(perkId);
  const orderAlready = target > 0 ? orderHas : !orderHas;
  if (rankAlready && orderAlready) return build;

  const baseOrder = normalizePerkOrder(build, data);
  let nextOrder: string[];
  if (target > 0) {
    nextOrder = baseOrder.includes(perkId) ? baseOrder : [...baseOrder, perkId];
  } else {
    nextOrder = baseOrder.filter((id) => id !== perkId);
  }

  const nextRanks: Record<string, number> = { ...build.perkRanks };
  if (target > 0) nextRanks[perkId] = target;
  else delete nextRanks[perkId];

  const next: Build = { ...build, perkRanks: nextRanks };
  if (nextOrder.length > 0 || build.perkOrder !== undefined) next.perkOrder = nextOrder;
  return next;
}

/** Increase (or decrease with a negative delta) a perk's rank, maintaining pick order. */
export function addPerkRank(
  build: Build,
  data: AppData,
  perkId: string,
  delta = 1,
): Build {
  const perk = specPerks(build, data).find((p) => p.id === perkId);
  if (!perk) return build;
  const step = Number.isFinite(delta) ? Math.round(delta) : 0;
  if (step === 0) return build;
  const raw = build.perkRanks[perkId];
  // Never lower an over-cap rank when adding ranks.
  if (step > 0 && typeof raw === 'number' && raw >= perk.ranks) return build;
  const current = Math.max(0, Math.min(perk.ranks, Math.round(raw ?? 0) || 0));
  return setPerkRankWithOrder(build, data, perkId, current + step);
}

/** Remove a ranked active-spec perk and its pick-order entry. */
export function removePerkRank(build: Build, data: AppData, perkId: string): Build {
  const perk = specPerks(build, data).find((p) => p.id === perkId);
  if (!perk) return build;
  return setPerkRankWithOrder(build, data, perkId, 0);
}

/** Drop the stored pick order (ranked perks fall back to `specPerks` data order). */
export function clearPerkOrder(build: Build): Build {
  if (build.perkOrder === undefined) return build;
  const { perkOrder: _omitted, ...rest } = build;
  return rest;
}

/**
 * Prune and reconcile `perkOrder` after a spec switch or imported draft: drops stale/non-active
 * ids and appends ranked active-spec perks in data order. Returns the same build when already
 * normalized (an absent order stays absent when there is nothing ranked).
 */
export function prunePerkOrderForSpec(build: Build, data: AppData): Build {
  const nextOrder = normalizePerkOrder(build, data);
  if (build.perkOrder === undefined) {
    return nextOrder.length > 0 ? { ...build, perkOrder: nextOrder } : build;
  }
  if (sameStringArray(build.perkOrder, nextOrder)) return build;
  return { ...build, perkOrder: nextOrder };
}
