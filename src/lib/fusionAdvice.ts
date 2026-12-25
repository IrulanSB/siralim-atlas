/**
 * Perk-aware fusion guidance.
 *
 * Some creatures have an active perk that already handles fusion in battle or
 * otherwise makes leaving the slot unfused the intended plan. The clearest
 * data-backed example is Animator's "Endowment":
 *
 *   "At the start of battle, your Animatus fuses with a copy of the second
 *    creature in your party. In addition, its race changes to that creature's
 *    race."
 *
 * An unfused Animatus therefore does not need a manual fusion partner; telling
 * the player to "Choose fusion partner" is bogus advice for that slot.
 *
 * Detection is text-driven over the build's active perks (active
 * specialization ranks or equipped Anointments), so future perks using the
 * same wording are picked up without hardcoding every creature id.
 */
import type { AppData, Build, DataIndexes } from './types';
import { activePerkRank } from './activePerks';

export interface FusionAdvice {
  /** True when leaving this slot unfused is the intended/perk-supported plan. */
  unfusedRecommended: boolean;
  /** Short human-readable explanation (null when no perk guidance applies). */
  reason: string | null;
  /** Active perk responsible, when any. */
  perkId: string | null;
  perkName: string | null;
  perkText: string | null;
  creatureName: string | null;
  source: 'perk' | null;
}

function matchesSpecies(creature: { name?: string; race?: string; family?: string } | null | undefined, token: string): boolean {
  if (!creature) return false;
  const t = token.trim().toLowerCase();
  if (!t) return false;
  return [creature.name, creature.race, creature.family].some((v) => (v ?? '').trim().toLowerCase() === t);
}

function fusionRuleFromPerkText(text: string): { subject: string | null } | null {
  const clean = (text ?? '').replace(/\s+/g, ' ').trim();
  if (!clean) return null;
  // Battle-start fusion/possession copy: "At the start of battle, your X fuses with a copy of ..."
  const startFuse = clean.match(/at the start of battle,?\s+your\s+(.+?)\s+fuses?\b/i);
  if (startFuse) return { subject: startFuse[1]!.trim() };
  // Cannot be fused: "Your X cannot be fused" / "Your X can't be fused"
  const cannotFuse = clean.match(/your\s+(.+?)\s+(?:cannot|can['’]t)\s+be\s+fused\b/i);
  if (cannotFuse) return { subject: cannotFuse[1]!.trim() };
  // Explicit unfused-only wording.
  const unfusedOnly = /(?:while|if|when)\s+(?:this creature is\s+)?unfused\b|without a fusion partner\b|has no fusion partner\b/i.test(clean);
  if (unfusedOnly) {
    const yourToken = clean.match(/your\s+([A-Z][A-Za-z' -]*?)\b/);
    return { subject: yourToken ? yourToken[1]!.trim() : null };
  }
  return null;
}

function activePerkList(build: Build, data: AppData, index?: DataIndexes): { id: string; name: string; text: string }[] {
  const source = index ? [...index.perkById.values()] : (data?.perks ?? []);
  const out: { id: string; name: string; text: string }[] = [];
  for (const p of source) {
    if (activePerkRank(build, data, p.id) > 0) out.push({ id: p.id, name: p.name, text: p.text });
  }
  return out;
}

/**
 * Perk-aware fusion guidance for one party slot. Pure.
 */
export function fusionAdviceForSlot(build: Build, slotIndex: number, data: AppData, index: DataIndexes): FusionAdvice {
  const slot = build?.party?.[slotIndex];
  const creature = slot?.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const none: FusionAdvice = {
    unfusedRecommended: false, reason: null, perkId: null, perkName: null, perkText: null,
    creatureName: creature?.name ?? null, source: null,
  };
  if (!creature) return none;
  for (const perk of activePerkList(build, data, index)) {
    const rule = fusionRuleFromPerkText(perk.text);
    if (!rule) continue;
    if (rule.subject && !matchesSpecies(creature, rule.subject)) continue;
    const reason = rule.subject
      ? `${creature.name} already fuses with a copy of the second party creature at battle start via ${perk.name}, so a manual fusion partner is not required.`
      : `${perk.name} makes leaving ${creature.name} unfused the intended plan.`;
    return {
      unfusedRecommended: true,
      reason,
      perkId: perk.id,
      perkName: perk.name,
      perkText: perk.text,
      creatureName: creature.name,
      source: 'perk',
    };
  }
  return none;
}

export function isUnfusedRecommended(build: Build, slotIndex: number, data: AppData, index: DataIndexes): boolean {
  return fusionAdviceForSlot(build, slotIndex, data, index).unfusedRecommended;
}

