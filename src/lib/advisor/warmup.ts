/**
 * Chunkable analysis warm-up for the Workbench Advisor.
 *
 * `buildAdvisorReport()` parses effect text for every selected trait/spell/mod/perk/
 * relic/card, and (when an archetype suggestion applies) for every statted creature's
 * trait in the snapshot. Parsing is pure and cached module-wide, so these jobs can be
 * run in small idle slices before the report is assembled without changing results.
 */
import type { AppData, Build, DataIndexes } from '../types';
import { activePerkPoints, fusedTraitId, primaryTraitId, specPerks } from '../build';
import {
  analyzeArtifactMod, analyzeGemProp, analyzeGenericText, analyzePerk, analyzeRelic, analyzeSpell, analyzeTrait,
} from '../sim/effects';
import { traitFacts } from '../sim/optimizerArchetypes';
import {
  roleTagsForArtifactMod, roleTagsForCardTier, roleTagsForGemProp, roleTagsForPerk, roleTagsForRelic,
  roleTagsForSpell, roleTagsForTrait,
} from './roles';
import type { TeamProfile } from './types';

export interface AdvisorWarmupJob {
  key: string;
  run: () => void;
}

/** Jobs that warm every analyzer/role-fact used by `buildTeamProfile` for this build. */
export function collectAdvisorBuildJobs(build: Build, data: AppData, index: DataIndexes): AdvisorWarmupJob[] {
  const jobs: AdvisorWarmupJob[] = [];
  const seen = new Set<string>();
  const add = (key: string, run: () => void) => {
    if (seen.has(key)) return;
    seen.add(key);
    jobs.push({ key, run });
  };

  for (const slot of build.party ?? []) {
    if (!slot.creatureId) continue;
    const traitIds = [
      primaryTraitId(slot, index),
      fusedTraitId(slot, index),
      slot.artifactTraitId,
      ...(slot.nether?.enabled ? (slot.nether.traitIds ?? []) : []),
    ];
    for (const traitId of traitIds) {
      if (!traitId) continue;
      const trait = index.traitById.get(traitId);
      if (!trait) continue;
      add(`trait:${trait.id}`, () => {
        analyzeTrait(trait);
        roleTagsForTrait(trait);
      });
    }

    for (const modId of [...(slot.artifact?.statSlots ?? []), ...(slot.artifact?.trickSlots ?? [])]) {
      if (!modId) continue;
      const mod = index.artModById.get(modId);
      if (!mod) continue;
      add(`artmod:${mod.id}`, () => {
        analyzeArtifactMod(mod);
        roleTagsForArtifactMod(mod);
      });
    }

    if (slot.artifact?.spellSlotId) {
      const spell = index.spellById.get(slot.artifact.spellSlotId);
      if (spell) {
        add(`spell:${spell.id}`, () => {
          analyzeSpell(spell);
          roleTagsForSpell(spell);
        });
      }
    }

    if (slot.nether?.enabled) {
      for (const spellId of slot.nether.spellIds ?? []) {
        if (!spellId) continue;
        const spell = index.spellById.get(spellId);
        if (!spell) continue;
        // Nether spell targets are inert: the profile analyzes them but skips role facts.
        add(`spell:${spell.id}`, () => {
          analyzeSpell(spell);
          roleTagsForSpell(spell);
        });
      }
    }

    for (const gem of slot.gems ?? []) {
      if (gem.spellId) {
        const spell = index.spellById.get(gem.spellId);
        if (spell) {
          add(`spell:${spell.id}`, () => {
            analyzeSpell(spell);
            roleTagsForSpell(spell);
          });
        }
      }
      for (const propId of gem.propertyIds ?? []) {
        if (!propId) continue;
        const prop = index.gemPropById.get(propId);
        if (!prop) continue;
        add(`gemprop:${prop.id}`, () => {
          analyzeGemProp(prop);
          roleTagsForGemProp(prop);
        });
      }
    }
  }

  const activeRanks = activePerkPoints(build, data).ranks;
  for (const perk of specPerks(build, data)) {
    const rank = activeRanks[perk.id] ?? 0;
    if (rank <= 0) continue;
    add(`perk:${perk.id}:${rank}`, () => {
      analyzePerk(perk, rank);
      roleTagsForPerk(perk, rank);
    });
  }

  const seenAnointments = new Set<string>();
  for (const perkId of build.anointments ?? []) {
    if (seenAnointments.has(perkId)) continue;
    seenAnointments.add(perkId);
    const perk = index.perkById.get(perkId);
    if (!perk) continue;
    add(`perk:${perk.id}:1`, () => {
      analyzePerk(perk, 1);
      roleTagsForPerk(perk, 1);
    });
  }

  for (const plan of build.relics ?? []) {
    if (!plan.relicId) continue;
    const relic = index.relicById.get(plan.relicId);
    if (!relic) continue;
    const rank = Math.max(1, Math.min(100, Math.round(plan.rank || 1)));
    add(`relic:${relic.id}:${rank}`, () => {
      analyzeRelic(relic, rank);
      roleTagsForRelic(relic, rank);
    });
  }

  for (const [cardId, tierRaw] of Object.entries(build.cardTargets ?? {})) {
    const tier = Math.max(0, Math.min(3, Math.round(Number(tierRaw) || 0)));
    if (!tier) continue;
    const card = index.cardById.get(cardId);
    if (!card) continue;
    for (const t of card.tiers.filter((entry) => entry.tier <= tier)) {
      add(`card:${card.id}:${t.tier}`, () => {
        analyzeGenericText(`${card.family} Tier ${t.tier}`, t.text);
        roleTagsForCardTier(card, t.tier);
      });
    }
  }

  return jobs;
}

/**
 * Jobs that warm `traitFacts` for every statted creature trait scanned by
 * `archetypeReadiness()` / `allArchetypeIds()`.
 */
export function collectArchetypeReadinessJobs(data: AppData, index: DataIndexes): AdvisorWarmupJob[] {
  const jobs: AdvisorWarmupJob[] = [];
  const seen = new Set<string>();
  for (const creature of data.creatures ?? []) {
    if (!creature.baseStats || !creature.traitId) continue;
    if (seen.has(creature.traitId)) continue;
    const trait = index.traitById.get(creature.traitId);
    if (!trait) continue;
    seen.add(creature.traitId);
    jobs.push({
      key: `trait-facts:${trait.id}`,
      run: () => { traitFacts(trait); },
    });
  }
  return jobs;
}

/**
 * Mirrors the Archetype suggestion condition in `buildStaticAdvice`: only then does
 * the report read `archetypeReadinessFor()` (which scans the creature corpus).
 */
export function advisorProfileNeedsArchetypeReadiness(profile: TeamProfile): boolean {
  if (profile.filledSlots < 2) return false;
  return !!profile.archetypes.hints.find((a) => (profile.archetypes.counts[a] ?? 0) >= 2);
}
