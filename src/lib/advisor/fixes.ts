/**
 * Pure, safe Advisor fixes.
 *
 * Locked policy: only repairs / additive changes are auto-applied:
 *   - raise Artifact tier (to unlock or next milestone)
 *   - set/raise Spell Gem tier to cover selected properties or a milestone
 *   - trim overflowing gems, dedupe duplicated spells/properties, clear stray props
 *   - trim invalid/duplicate/over-cap Anointments
 *   - Raise a Relic to its next rank milestone
 *   - run the safe maximize helpers (perks/relics/cards/guilds/gems)
 *
 * Replacement choices (spells, traits, creatures, picks that need a different
 * option) are never applied here — rules surface picker/navigation requests.
 * The input build is never mutated; no-ops return the same build reference.
 */
import type { AppData, Build } from '../types';
import { artifactTierRules, defaultGemSlots, makeEmptyGem, propSlotsForTier } from '../build';
import {
  maxCardTargets, maxGemTiers, maxGuildTargets, maxNonAscensionPerks, maxRelicRanks, trimAnointments,
} from '../maximize';
import type { AdviceFixAction, AdviceFixResult } from './types';

function allowedGemSlots(slot: Build['party'][number], data: AppData): number {
  let extra = 0;
  const mods = new Map(data.artifactMods.map((m) => [m.id, m]));
  for (const modId of slot.artifact.trickSlots ?? []) {
    if (!modId) continue;
    if (mods.get(modId)?.key === 'SPELLGEMSLOTS') extra += 1;
  }
  if (slot.nether?.enabled) extra += Math.max(0, Math.min(8, slot.nether.extraGemSlots || 0));
  return defaultGemSlots(data) + extra;
}

function clampInt(value: number, lo: number, hi: number): number {
  const n = Number.isFinite(value) ? Math.round(value) : lo;
  return Math.max(lo, Math.min(hi, n));
}

function noop(build: Build, message: string): AdviceFixResult {
  return { build, changed: false, message };
}

function replaceSlot(build: Build, slotIndex: number, slot: Build['party'][number]): Build {
  return {
    ...build,
    party: build.party.map((s, i) => (i === slotIndex ? slot : s)),
  };
}

function gemTierForPropCount(count: number, data: AppData): number {
  const tiers = (data.rules.spellGemRules.propertyTiers?.length ? [...data.rules.spellGemRules.propertyTiers] : [5, 10, 15])
    .filter((t) => Number.isFinite(t) && t > 0)
    .sort((a, b) => a - b);
  for (const tier of tiers) {
    if (propSlotsForTier(tier) >= count) return tier;
  }
  return tiers[tiers.length - 1] ?? 15;
}

/** Apply a safe Advisor fix; pure (never mutates `build`). */
export function applyAdviceFix(build: Build, data: AppData, action: AdviceFixAction): AdviceFixResult {
  switch (action.type) {
    case 'max-perks': {
      const res = maxNonAscensionPerks(build, data);
      return { build: res.build, changed: res.changed, message: res.summary };
    }
    case 'max-relics': {
      const res = maxRelicRanks(build, data);
      return { build: res.build, changed: res.changed, message: res.summary };
    }
    case 'max-cards': {
      const res = maxCardTargets(build, data);
      return { build: res.build, changed: res.changed, message: res.summary };
    }
    case 'max-guilds': {
      const res = maxGuildTargets(build, data);
      return { build: res.build, changed: res.changed, message: res.summary };
    }
    case 'max-gems': {
      const res = maxGemTiers(build, data);
      return { build: res.build, changed: res.changed, message: res.summary };
    }
    case 'trim-anointments': {
      const res = trimAnointments(build, data);
      return { build: res.build, changed: res.changed, message: res.summary };
    }
    case 'raise-artifact-tier': {
      const slot = build.party[action.slotIndex];
      if (!slot) return noop(build, 'No matching Artifact slot.');
      const rules = artifactTierRules(data);
      const maxTier = Math.max(1, Math.round(rules.maxTier || data.rules.artifactRules.maxTier || 50));
      const minTier = action.minTier != null ? clampInt(action.minTier, 1, maxTier) : maxTier;
      const wantExtra = action.extraUpgrade === true;
      const netherTier = clampInt(rules.netherTier, 1, maxTier);
      const toTier = Math.max(slot.artifact.tier, minTier, wantExtra ? netherTier : 1);
      const toExtra = slot.artifact.extraUpgrade === true || wantExtra;
      if (toTier === slot.artifact.tier && toExtra === slot.artifact.extraUpgrade) {
        return noop(build, `Artifact in Slot ${action.slotIndex + 1} is already at tier ${slot.artifact.tier}${slot.artifact.extraUpgrade ? ' with the extra upgrade' : ''}.`);
      }
      const nextSlot = { ...slot, artifact: { ...slot.artifact, tier: toTier, extraUpgrade: toExtra } };
      return {
        build: replaceSlot(build, action.slotIndex, nextSlot),
        changed: true,
        message: `Raised Artifact in Slot ${action.slotIndex + 1} to tier ${toTier}${toExtra && !slot.artifact.extraUpgrade ? ' + extra upgrade' : ''}.`,
      };
    }
    case 'set-gem-tier-for-props': {
      const slot = build.party[action.slotIndex];
      const gem = slot?.gems[action.gemIndex];
      if (!slot || !gem) return noop(build, 'No matching Spell Gem.');
      const props = (gem.propertyIds ?? []).filter(Boolean).length;
      const maxTier = Math.max(1, Math.round(data.rules.spellGemRules.maxTier || 15));
      const wanted = props > 0 ? Math.min(maxTier, gemTierForPropCount(props, data)) : Math.max(1, gem.tier);
      const toTier = Math.max(gem.tier, wanted);
      if (toTier === gem.tier) {
        return noop(build, `Gem ${action.gemIndex + 1} in Slot ${action.slotIndex + 1} already covers its properties at tier ${gem.tier}.`);
      }
      const nextSlot = {
        ...slot,
        gems: slot.gems.map((g, gi) => (gi === action.gemIndex ? { ...g, tier: toTier } : g)),
      };
      return {
        build: replaceSlot(build, action.slotIndex, nextSlot),
        changed: true,
        message: `Raised Gem ${action.gemIndex + 1} in Slot ${action.slotIndex + 1} to tier ${toTier} to cover ${props} propert${props === 1 ? 'y' : 'ies'}.`,
      };
    }
    case 'set-gem-tier': {
      const slot = build.party[action.slotIndex];
      const gem = slot?.gems[action.gemIndex];
      if (!slot || !gem) return noop(build, 'No matching Spell Gem.');
      const maxTier = Math.max(1, Math.round(data.rules.spellGemRules.maxTier || 15));
      const target = clampInt(action.tier, 1, maxTier);
      // Additive/repair only: never lower a valid tier; normalize an invalid out-of-range tier.
      const invalid = !Number.isFinite(gem.tier) || gem.tier < 1 || gem.tier > maxTier;
      const toTier = invalid ? target : Math.max(gem.tier, target);
      if (toTier === gem.tier) {
        return noop(build, `Gem ${action.gemIndex + 1} in Slot ${action.slotIndex + 1} is already tier ${gem.tier}.`);
      }
      const nextSlot = {
        ...slot,
        gems: slot.gems.map((g, gi) => (gi === action.gemIndex ? { ...g, tier: toTier } : g)),
      };
      return {
        build: replaceSlot(build, action.slotIndex, nextSlot),
        changed: true,
        message: `Raised Gem ${action.gemIndex + 1} in Slot ${action.slotIndex + 1} to tier ${toTier}.`,
      };
    }
    case 'raise-gem-milestone': {
      const slot = build.party[action.slotIndex];
      if (!slot) return noop(build, 'No matching Spell Gem slot.');
      const maxTier = Math.max(1, Math.round(data.rules.spellGemRules.maxTier || 15));
      const target = clampInt(action.tier, 1, maxTier);
      let raised = 0;
      const nextGems = slot.gems.map((gem) => {
        if (!gem.spellId || gem.tier >= target) return gem;
        raised += 1;
        return { ...gem, tier: target };
      });
      if (raised === 0) return noop(build, `No selected Spell Gems in Slot ${action.slotIndex + 1} are below tier ${target}.`);
      return {
        build: replaceSlot(build, action.slotIndex, { ...slot, gems: nextGems }),
        changed: true,
        message: `Raised ${raised} Spell Gem${raised === 1 ? '' : 's'} in Slot ${action.slotIndex + 1} to tier ${target}.`,
      };
    }
    case 'trim-overflow-gems': {
      const slot = build.party[action.slotIndex];
      if (!slot) return noop(build, 'No matching Spell Gem slot.');
      const allowed = allowedGemSlots(slot, data);
      if (slot.gems.length <= allowed) {
        return noop(build, `Slot ${action.slotIndex + 1} already lists ${slot.gems.length} gem${slot.gems.length === 1 ? '' : 's'} for ${allowed} slot${allowed === 1 ? '' : 's'}.`);
      }
      const removed = slot.gems.length - allowed;
      return {
        build: replaceSlot(build, action.slotIndex, { ...slot, gems: slot.gems.slice(0, allowed) }),
        changed: true,
        message: `Trimmed ${removed} overflowing Spell Gem${removed === 1 ? '' : 's'} from Slot ${action.slotIndex + 1} (${allowed} slot${allowed === 1 ? '' : 's'} available).`,
      };
    }
    case 'dedupe-gems': {
      const slot = build.party[action.slotIndex];
      if (!slot) return noop(build, 'No matching Spell Gem slot.');
      const seen = new Set<string>();
      const cleared: number[] = [];
      const nextGems = slot.gems.map((gem, gi) => {
        if (!gem.spellId) return gem;
        if (!seen.has(gem.spellId)) {
          seen.add(gem.spellId);
          return gem;
        }
        cleared.push(gi + 1);
        return { ...makeEmptyGem(), tier: Number.isFinite(gem.tier) ? gem.tier : 1 };
      });
      if (cleared.length === 0) return noop(build, `Slot ${action.slotIndex + 1} has no duplicate Spell Gems.`);
      return {
        build: replaceSlot(build, action.slotIndex, { ...slot, gems: nextGems }),
        changed: true,
        message: `Cleared duplicate spell${cleared.length === 1 ? '' : 's'} from Gem ${cleared.join(', ')} in Slot ${action.slotIndex + 1}.`,
      };
    }
    case 'clear-duplicate-props': {
      const slot = build.party[action.slotIndex];
      const gem = slot?.gems[action.gemIndex];
      if (!slot || !gem) return noop(build, 'No matching Spell Gem.');
      const seen = new Set<string>();
      let removed = 0;
      const nextProps = (gem.propertyIds ?? []).map((pid) => {
        if (!pid) return null;
        if (seen.has(pid)) { removed += 1; return null; }
        seen.add(pid);
        return pid;
      });
      if (removed === 0) return noop(build, `Gem ${action.gemIndex + 1} in Slot ${action.slotIndex + 1} has no duplicate properties.`);
      const nextSlot = {
        ...slot,
        gems: slot.gems.map((g, gi) => (gi === action.gemIndex ? { ...g, propertyIds: nextProps } : g)),
      };
      return {
        build: replaceSlot(build, action.slotIndex, nextSlot),
        changed: true,
        message: `Cleared ${removed} duplicate propert${removed === 1 ? 'y' : 'ies'} from Gem ${action.gemIndex + 1} in Slot ${action.slotIndex + 1}.`,
      };
    }
    case 'clear-gem-props': {
      const slot = build.party[action.slotIndex];
      const gem = slot?.gems[action.gemIndex];
      if (!slot || !gem) return noop(build, 'No matching Spell Gem.');
      if (!(gem.propertyIds ?? []).some(Boolean)) {
        return noop(build, `Gem ${action.gemIndex + 1} in Slot ${action.slotIndex + 1} has no properties.`);
      }
      const length = Math.max(3, gem.propertyIds?.length ?? 3);
      const nextSlot = {
        ...slot,
        gems: slot.gems.map((g, gi) => (gi === action.gemIndex ? { ...g, propertyIds: Array.from({ length }, () => null) } : g)),
      };
      return {
        build: replaceSlot(build, action.slotIndex, nextSlot),
        changed: true,
        message: `Cleared properties from Gem ${action.gemIndex + 1} in Slot ${action.slotIndex + 1}.`,
      };
    }
    case 'set-relic-rank': {
      const idx = (build.relics ?? []).findIndex((r) => r.id === action.planId);
      if (idx < 0) return noop(build, 'Relic plan not found.');
      const plan = build.relics[idx]!;
      const maxRank = Math.max(1, Math.round(data.rules.relicRules.maxPerkRank || 100));
      const target = clampInt(action.rank, 1, maxRank);
      if (plan.rank >= target) return noop(build, `Relic plan is already at rank ${plan.rank}.`);
      const relicName = plan.relicId ? data.relics.find((r) => r.id === plan.relicId)?.name ?? plan.relicId : 'Relic';
      const nextRelics = build.relics.map((r, i) => (i === idx ? { ...r, rank: target } : r));
      return {
        build: { ...build, relics: nextRelics },
        changed: true,
        message: `Raised ${relicName} to rank ${target}.`,
      };
    }
    default:
      return noop(build, 'Unknown Advisor fix action.');
  }
}

