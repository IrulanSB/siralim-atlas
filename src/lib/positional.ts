/**
 * Positional perk conflict rules.
 *
 * Data-driven from `rules.positionalPerks` (curated in data/curated/core.json).
 * Some Animator perks target a fixed 1-based party slot for their effect on
 * Animatus (Endowment: slot 2, Molecular Betrayal: slot 3, Cogmind: slot 4,
 * Damnation's Edge: slot 5, Forged by Pain: slot 6). If Animatus is placed in
 * the targeted slot, that positional perk is disabled by game behavior.
 *
 * A perk is active when its active rank > 0 (own specialization rank or an
 * equipped Anointment, via activePerkRank). No text parsing is used here.
 */
import type { AppData, Build } from './types';
import { activePerkRank } from './activePerks';

export interface PositionalPerkConflict {
  perkId: string;
  /** Zero-based party slot index of Animatus/the subject creature. */
  animatusSlotIndex: number;
  /** Zero-based party slot index targeted by the perk (targetPartySlot - 1). */
  targetSlotIndex: number;
  /** 1-based target party slot from the curated rule (2..6). */
  targetPartySlot: number;
  /** Active rank that is disabled by the conflict. */
  rank: number;
}

/** All active positional perks disabled because the subject creature occupies the target slot. */
export function positionalPerkConflicts(
  build: Build,
  data: Pick<AppData, 'rules'> & Partial<Pick<AppData, 'perks' | 'specs'>> | null | undefined,
): PositionalPerkConflict[] {
  const rules = Array.isArray(data?.rules?.positionalPerks) ? data!.rules.positionalPerks! : [];
  if (rules.length === 0) return [];
  const party = Array.isArray(build?.party) ? build.party : [];
  const out: PositionalPerkConflict[] = [];
  for (const rule of rules) {
    if (!rule?.perkId || !rule.subjectCreatureId) continue;
    const targetPartySlot = Math.round(Number(rule.targetPartySlot));
    if (!Number.isFinite(targetPartySlot) || targetPartySlot < 1 || targetPartySlot > party.length) continue;
    // Only primary creature slots count for the subject (Visit 1-based target slot).
    const animatusSlotIndex = party.findIndex((slot) => slot?.creatureId === rule.subjectCreatureId);
    if (animatusSlotIndex < 0) continue;
    const targetSlotIndex = targetPartySlot - 1;
    if (targetSlotIndex !== animatusSlotIndex) continue;
    const rank = activePerkRank(build, data as Pick<AppData, 'perks' | 'specs'>, rule.perkId);
    if (rank <= 0) continue;
    out.push({ perkId: rule.perkId, animatusSlotIndex, targetSlotIndex, targetPartySlot, rank });
  }
  return out;
}

/** Placement conflicts regardless of whether the positional perk currently has ranks. */
export function inertPositionalPerkIds(
  build: Build,
  data: Pick<AppData, 'rules'> & Partial<Pick<AppData, 'perks' | 'specs'>> | null | undefined,
): Set<string> {
  const rules = Array.isArray(data?.rules?.positionalPerks) ? data!.rules.positionalPerks! : [];
  const party = Array.isArray(build?.party) ? build.party : [];
  const out = new Set<string>();
  for (const rule of rules) {
    if (!rule?.perkId || !rule.subjectCreatureId) continue;
    const targetPartySlot = Math.round(Number(rule.targetPartySlot));
    if (!Number.isFinite(targetPartySlot) || targetPartySlot < 1 || targetPartySlot > party.length) continue;
    const animatusSlotIndex = party.findIndex((slot) => slot?.creatureId === rule.subjectCreatureId);
    if (animatusSlotIndex < 0) continue;
    if (targetPartySlot - 1 !== animatusSlotIndex) continue;
    out.add(rule.perkId);
  }
  return out;
}
