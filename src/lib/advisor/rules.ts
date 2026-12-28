/**
 * Deterministic static Advisor rules (Fix first → Improve → Verify) plus the
 * report assembler that merges optional measured items.
 *
 * All output is deterministic for a given build/data snapshot. Advice never
 * treats legal choices as errors; partial builds only get onboarding completeness
 * advice and evaluate the slots that exist. Coverage is diagnostic only and is
 * never treated as a strength.
 */
import type { AppData, Build, DataIndexes, Trait } from '../types';
import {
  artifactCost, artifactTierRules, effectiveCreatureClass, propSlotsForTier, relicCostTotal,
  swapClassFromProp, traitRefsForSlot,
} from '../build';
import { gemSwappedClass } from '../pickerUtils';
import { creatureGemCapacity, gemClassPermission, gemSlotLimit } from '../gems';
import { ARCHETYPE_BY_ID, archetypeReadinessFor } from '../sim/optimizerArchetypes';
import { resolveInstabilityMetadata } from '../sim/instability';
import type { SimOptions } from '../sim/types';
import { maxNonAscensionPerks } from '../maximize';
import { positionalPerkConflicts } from '../positional';
import { measuredAdvice, measuredAdviceFromOptimize } from './measured';
import { buildTeamProfile } from './profile';
import { countAdviceItems, makeAdviceItem, sortAdviceItems } from './util';
import {
  ROLE_GROUPS,
  type RoleGroupId,
} from './roles';
import type {
  AdviceAction, AdviceEvidence, AdviceItem, AdvisorPriority, AdvisorCounts, AdvisorReport, BuildAdviceOptions,
  PickFact,
} from './types';

export const ADVISOR_LOW_COVERAGE_PCT = 70;

const pad2 = (n: number): string => String(n + 1).padStart(2, '0');

function prefixSources(item: AdviceEvidence, facts: string[]): void {
  if (!item.facts) item.facts = [];
  for (const f of facts) if (f && !item.facts.includes(f)) item.facts.push(f);
}

function applyFixAction(fix: Extract<AdviceAction, { kind: 'apply-fix' }>['fix'], label: string, primary = true): AdviceAction {
  const key = JSON.stringify(fix);
  return {
    id: `apply:${fix.type}:${key.length}:${hashLite(key)}`,
    label,
    kind: 'apply-fix',
    fix,
    primary,
  };
}

function hashLite(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i += 1) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return Math.abs(h).toString(36);
}

function navSlot(slotIndex: number, anchor: string | undefined, label: string, primary = false): AdviceAction {
  return { id: `go:slot:${slotIndex}:${anchor ?? ''}`, label, kind: 'navigate', target: 'slot', slotIndex, ...(anchor ? { anchor } : {}), ...(primary ? { primary: true } : {}) };
}

function navTeam(anchor: string | undefined, label: string, primary = false): AdviceAction {
  return { id: `go:team:${anchor ?? ''}`, label, kind: 'navigate', target: 'team', ...(anchor ? { anchor } : {}), ...(primary ? { primary: true } : {}) };
}

function navTarget(target: 'coverage' | 'optimizer' | 'numbers' | 'workbench', label: string, primary = false): AdviceAction {
  return { id: `go:${target}`, label, kind: 'navigate', target, ...(primary ? { primary: true } : {}) };
}

function pickerAction(
  picker: Extract<AdviceAction, { kind: 'picker' }>['picker'],
  label: string,
  primary = false,
): AdviceAction {
  return {
    id: `pick:${picker.kind}:${picker.slotIndex}:${picker.gemIndex ?? picker.index ?? ''}:${picker.propIndex ?? ''}`,
    label,
    kind: 'picker',
    picker,
    ...(primary ? { primary: true } : {}),
  };
}

function anchorForPick(pick: PickFact): string {
  switch (pick.kind) {
    case 'trait': return 'traits';
    case 'spell':
    case 'gem-prop': return pick.kind === 'gem-prop' ? 'gems' : (pick.source.startsWith('Gem') ? 'gems' : 'gems');
    case 'artifact-mod':
    case 'artifact-spell': return 'artifact';
    case 'nether-spell': return 'nether';
    default: return 'overview';
  }
}

const ABILITY_GROUP_LABEL: Record<RoleGroupId, string> = {
  damage: 'damage',
  crit: 'crit',
  healing: 'healing/sustain',
  support: 'support',
  defense: 'defense',
  control: 'control/debuffs',
  utility: 'utility',
};

function artifactLabelForTier(data: AppData, tier: number): string[] {
  const labels = data.rules.artifactSlots.filter((r) => r.tier === tier).map((r) => r.label);
  return [...new Set(labels)];
}

function minGemTierForProps(count: number, data: AppData): number {
  const tiers = (data.rules.spellGemRules.propertyTiers?.length ? [...data.rules.spellGemRules.propertyTiers] : [5, 10, 15])
    .filter((t) => Number.isFinite(t) && t > 0)
    .sort((a, b) => a - b);
  for (const t of tiers) if (propSlotsForTier(t) >= count) return t;
  return tiers[tiers.length - 1] ?? 15;
}

function nextGemMilestone(tier: number, data: AppData): number | null {
  const maxTier = Math.max(1, Math.round(data.rules.spellGemRules.maxTier || 15));
  const tiers = (data.rules.spellGemRules.propertyTiers?.length ? [...data.rules.spellGemRules.propertyTiers] : [5, 10, 15])
    .filter((t) => Number.isFinite(t) && t > 0)
    .sort((a, b) => a - b);
  for (const t of tiers) {
    if (t > tier) return Math.min(maxTier, t);
  }
  return null;
}

function buildGuildBaselineNote(options: BuildAdviceOptions): boolean | null {
  if (options.simResult) return !!options.simResult.options?.baseline?.guildBonuses;
  if (options.simOptions) return !!options.simOptions.baseline?.guildBonuses;
  if (options.optimizeResult) return !!options.optimizeResult.dummyBenchmarkOptions?.baseline?.guildBonuses;
  return null;
}

/** Static rules only (no measured items). Deterministic and sorted. */
export function buildStaticAdvice(
  build: Build,
  data: AppData,
  index: DataIndexes,
  options: BuildAdviceOptions = {},
): AdviceItem[] {
  const profile = options.profile ?? buildTeamProfile(build, data, index);
  const items: AdviceItem[] = [];
  const push = (input: Omit<Parameters<typeof makeAdviceItem>[0], 'evidenceHash' | 'tier'>) => {
    items.push(makeAdviceItem(input));
  };
  const firstFilled = profile.filledSlotIndexes[0] ?? 0;
  const slotLabel = (i: number) => `Slot ${i + 1}`;
  const filled = profile.filledSlots;

  // -------------------------------------------------------------------------
  // Onboarding (empty / partial)
  // -------------------------------------------------------------------------
  if (profile.empty) {
    push({
      id: 'fix:onboarding:empty',
      category: 'fix',
      priority: 'medium',
      scope: 'build',
      title: 'Start a build: add a creature to Slot 1',
      reason: 'No creatures are chosen yet. Pick a creature for the first slot — role, coverage and upgrade advice appear as the party fills.',
      confidence: 'rules',
      evidence: { facts: [`0 of ${profile.partySize} slots filled`] },
      actions: [
        pickerAction({ kind: 'creature', slotIndex: 0 }, 'Choose a creature', true),
        navSlot(0, 'creature', 'Go to Slot 1'),
      ],
    });
    return sortAdviceItems(items);
  }

  if (profile.partial) {
    const nextEmpty = profile.emptySlotIndexes[0] ?? filled;
    push({
      id: 'fix:onboarding:partial',
      category: 'fix',
      priority: 'low',
      scope: 'build',
      title: `${filled} of ${profile.partySize} party slots filled`,
      reason: 'Partial builds are fine — the advice below only evaluates the slots already chosen. Add more creatures whenever you are ready.',
      confidence: 'rules',
      evidence: { facts: [`filled=${filled}/${profile.partySize}`, `emptySlots=${profile.emptySlotIndexes.join(', ')}`] },
      actions: [
        pickerAction({ kind: 'creature', slotIndex: nextEmpty }, 'Add a creature'),
        navSlot(nextEmpty, 'creature', `Go to Slot ${nextEmpty + 1}`),
      ],
    });
  }

  // -------------------------------------------------------------------------
  // Fix first: legality-adjacent repairs
  // -------------------------------------------------------------------------
  const tierRules = artifactTierRules(data);
  const artifactFixSlots = new Set<number>();
  const party = build.party ?? [];

  for (let i = 0; i < party.length; i += 1) {
    const slot = party[i];
    if (!slot) continue;
    const hasCreature = !!slot.creatureId;
    if (!hasCreature) continue;
    const art = slot.artifact;
    const maxTier = Math.max(1, Math.round(data.rules.artifactRules.maxTier || tierRules.maxTier || 50));

    // Artifact unlock requirements.
    if (art.tier >= 1 && art.tier <= maxTier) {
      const locked: string[] = [];
      let minTier = art.tier;
      let needExtra = art.extraUpgrade === true;
      (art.statSlots ?? []).forEach((modId, si) => {
        if (!modId) return;
        const unlock = tierRules.statSlotTiers[si];
        if (unlock != null && art.tier < unlock) {
          locked.push(artifactLabelForTier(data, unlock)[0] ?? `Stat Slot ${si + 1}`);
          minTier = Math.max(minTier, unlock);
        }
      });
      (art.trickSlots ?? []).forEach((modId, ti) => {
        if (!modId) return;
        const unlock = tierRules.trickSlotTiers[ti];
        if (unlock != null && art.tier < unlock) {
          locked.push(artifactLabelForTier(data, unlock)[0] ?? `Trick Slot ${ti + 1}`);
          minTier = Math.max(minTier, unlock);
        }
      });
      if (slot.artifactTraitId && art.tier < tierRules.artifactTraitTier) {
        locked.push(artifactLabelForTier(data, tierRules.artifactTraitTier)[0] ?? 'Artifact Trait Slot');
        minTier = Math.max(minTier, tierRules.artifactTraitTier);
      }
      if (art.spellSlotId && art.tier < tierRules.artifactSpellTier) {
        locked.push(artifactLabelForTier(data, tierRules.artifactSpellTier)[0] ?? 'Artifact Spell Slot');
        minTier = Math.max(minTier, tierRules.artifactSpellTier);
      }
      if (art.extraUpgrade && art.tier < tierRules.netherTier) {
        locked.push('post-50 Nether upgrade');
        minTier = Math.max(minTier, tierRules.netherTier);
      }
      const netherHasContent = slot.nether?.enabled
        || (slot.nether?.traitIds ?? []).some(Boolean)
        || (slot.nether?.spellIds ?? []).some(Boolean)
        || (slot.nether?.extraGemSlots ?? 0) > 0;
      if (netherHasContent) {
        if (art.tier < tierRules.netherTier) {
          locked.push('Nether Slot (tier 50)');
          minTier = Math.max(minTier, tierRules.netherTier);
        }
        if (tierRules.netherRequiresExtraUpgrade && !art.extraUpgrade) {
          locked.push('Nether Slot (extra upgrade)');
          minTier = Math.max(minTier, tierRules.netherTier);
          needExtra = true;
        }
      }
      if (locked.length > 0) {
        artifactFixSlots.add(i);
        minTier = Math.min(maxTier, Math.max(1, minTier));
        const added = Math.max(0, artifactCost(minTier, needExtra, data).total - artifactCost(art.tier, art.extraUpgrade === true, data).total);
        const fix = { type: 'raise-artifact-tier' as const, slotIndex: i, minTier, ...(needExtra ? { extraUpgrade: true } : {}) };
        push({
          id: `fix:artifact-unlock:${i}`,
          category: 'fix',
          priority: 'high',
          scope: 'slot',
          slotIndex: i,
          title: `Unlock ${locked[0]}${locked.length > 1 ? ` +${locked.length - 1}` : ''} in ${slotLabel(i)}`,
          reason: `Artifact tier ${art.tier}${art.extraUpgrade ? ' + extra' : ''} is below the tier ${minTier}${needExtra && !art.extraUpgrade ? ' + extra upgrade' : ''} requirement for ${locked.join(', ')}.`,
          confidence: 'rules',
          evidence: {
            facts: locked.map((l) => `locked=${l}`),
            rules: [`Artifact tier ${minTier}${needExtra ? ' + extra upgrade' : ''} unlocks ${locked.join(', ')}.`],
            costs: [{ label: `Artifact tier ${art.tier} → ${minTier}${needExtra ? ' + extra' : ''}`, amount: added, currency: 'Brimstone' }],
          },
          actions: [
            applyFixAction(fix, `Raise to tier ${minTier}${needExtra && !art.extraUpgrade ? ' + extra' : ''}`, true),
            navSlot(i, 'artifact', `Go to ${slotLabel(i)} artifact`),
          ],
        });
      }
    }

    // Artifact content without a type.
    const artifactContent = !!art.typeId || art.tier > 1 || art.extraUpgrade || art.spellSlotId != null
      || (art.statSlots ?? []).some(Boolean) || (art.trickSlots ?? []).some(Boolean) || slot.artifactTraitId != null;
    if (!art.typeId && artifactContent) {
      push({
        id: `fix:artifact-type:${i}`,
        category: 'fix',
        priority: 'medium',
        scope: 'slot',
        slotIndex: i,
        title: `Choose an Artifact type for ${slotLabel(i)}`,
        reason: 'The Artifact plan has content but no type, so its base stat and Spell Slot trigger are undefined.',
        confidence: 'rules',
        evidence: { facts: ['Artifact type: none'] },
        actions: [navSlot(i, 'artifact', `Go to ${slotLabel(i)} artifact`, true)],
      });
    }

    // Fusion setup repairs (orphan/bad/self).
    const fusionIssues = profile.issues.filter((issue) => issue.scope === 'slot' && issue.slotIndex === i && /-fusion-(orphan|bad|self)$/.test(issue.id));
    if (fusionIssues.length > 0) {
      push({
        id: `fix:fusion:${i}`,
        category: 'fix',
        priority: 'high',
        scope: 'slot',
        slotIndex: i,
        title: `Fix fusion setup in ${slotLabel(i)}`,
        reason: fusionIssues.map((x) => x.message).join(' '),
        confidence: 'rules',
        evidence: { facts: fusionIssues.map((x) => x.id) },
        actions: [
          pickerAction({ kind: 'fusion', slotIndex: i, reason: 'Choose a valid fusion partner' }, 'Choose fusion partner', true),
          navSlot(i, 'fusion', `Go to ${slotLabel(i)} fusion`),
        ],
      });
    }

    // Gem overflow / tier / property repairs + class / duplicate suggestions.
    const capacity = creatureGemCapacity(build, i, data, index);
    const allowedGems = gemSlotLimit(build, i, data, index);
    if ((slot.gems ?? []).length > allowedGems) {
      const removed = slot.gems.length - allowedGems;
      const extraParts = capacity.sources
        .filter((s) => s.kind !== 'base' && s.active && s.value !== 0)
        .map((s) => `${s.label} +${s.value}`);
      push({
        id: `fix:gem-overflow:${i}`,
        category: 'fix',
        priority: 'high',
        scope: 'slot',
        slotIndex: i,
        title: `${slotLabel(i)} lists ${slot.gems.length} Spell Gems for ${allowedGems} slots`,
        reason: `Trim ${removed} overflowing gem${removed === 1 ? '' : 's'} (base ${capacity.base}${extraParts.length ? ` + ${extraParts.join(' + ')}` : ' + slot bonuses'}) to restore legality.`,
        confidence: 'rules',
        evidence: {
          facts: [`gems=${slot.gems.length}`, `allowed=${allowedGems}`, `defaultSlots=${capacity.base}`],
          rules: [data.rules.spellGemRules.notes],
        },
        actions: [
          applyFixAction({ type: 'trim-overflow-gems', slotIndex: i }, `Trim to ${allowedGems} gem${allowedGems === 1 ? '' : 's'}`, true),
          navSlot(i, 'gems', `Go to ${slotLabel(i)} gems`),
        ],
      });
    }
    const seenSpellIds = new Set<string>();
    const duplicateSpellParts: string[] = [];
    (slot.gems ?? []).forEach((gem, gi) => {
      const props = (gem.propertyIds ?? []).filter((pid): pid is string => !!pid);
      const allowedProps = propSlotsForTier(gem.tier);
      if (props.length > allowedProps) {
        const needed = Math.min(Math.max(1, data.rules.spellGemRules.maxTier || 15), minGemTierForProps(props.length, data));
        push({
          id: `fix:gem-tier:${i}:${gi}`,
          category: 'fix',
          priority: 'high',
          scope: 'slot',
          slotIndex: i,
          title: `Raise Gem ${gi + 1} in ${slotLabel(i)} to tier ${needed}`,
          reason: `Gem ${gi + 1} has ${props.length} propert${props.length === 1 ? 'y' : 'ies'} selected, but tier ${gem.tier} allows ${allowedProps}. Tier ${needed} covers ${props.length}.`,
          confidence: 'rules',
          evidence: {
            facts: [`gemTier=${gem.tier}`, `props=${props.length}`, `allowedProps=${allowedProps}`, `neededTier=${needed}`],
            rules: [`Property slots open at tiers ${(data.rules.spellGemRules.propertyTiers ?? [5, 10, 15]).join(', ')}.`],
          },
          actions: [
            applyFixAction({ type: 'set-gem-tier-for-props', slotIndex: i, gemIndex: gi }, `Raise gem to tier ${needed}`, true),
            navSlot(i, 'gems', `Go to ${slotLabel(i)} gems`),
          ],
        });
      }
      const propSeen = new Set<string>();
      let hasDupProp = false;
      for (const pid of props) {
        if (propSeen.has(pid)) hasDupProp = true;
        propSeen.add(pid);
      }
      if (hasDupProp) {
        push({
          id: `fix:gem-prop-dupe:${i}:${gi}`,
          category: 'fix',
          priority: 'high',
          scope: 'slot',
          slotIndex: i,
          title: `Duplicate property on Gem ${gi + 1} in ${slotLabel(i)}`,
          reason: 'A Spell Gem property is selected more than once; keep one copy so the gem is legal.',
          confidence: 'rules',
          evidence: { facts: [`gem=${gi + 1}`] },
          actions: [
            applyFixAction({ type: 'clear-duplicate-props', slotIndex: i, gemIndex: gi }, 'Clear duplicate property', true),
            navSlot(i, 'gems', `Go to ${slotLabel(i)} gems`),
          ],
        });
      }
      if (!gem.spellId) {
        if (props.length > 0) {
          push({
            id: `fix:gem-nospell:${i}:${gi}`,
            category: 'fix',
            priority: 'medium',
            scope: 'slot',
            slotIndex: i,
            title: `Properties planned on empty Gem ${gi + 1} in ${slotLabel(i)}`,
            reason: 'A Spell Gem property needs a spell before it can take effect. Choose a spell or clear the stray properties.',
            confidence: 'rules',
            evidence: { facts: [`gem=${gi + 1}`, `props=${props.length}`] },
            actions: [
              pickerAction({ kind: 'gemSpell', slotIndex: i, gemIndex: gi, reason: 'Choose a spell for this gem' }, 'Choose a spell', true),
              applyFixAction({ type: 'clear-gem-props', slotIndex: i, gemIndex: gi }, 'Clear properties', false),
            ],
          });
        }
        return;
      }
      const spell = index.spellById.get(gem.spellId);
      if (!spell) return;
      if (seenSpellIds.has(spell.id)) {
        duplicateSpellParts.push(`Gem ${gi + 1} (${spell.name})`);
      } else {
        seenSpellIds.add(spell.id);
      }
      // Off-class gem suggestion (perk/trait/fusion/swap aware).
      const perm = gemClassPermission(build, i, spell, data, index, gem);
      const gemClass = perm.gemClass;
      const creatureClass = perm.creatureClass;
      if (!perm.allowed && creatureClass && gemClass) {
        const primary = index.creatureById.get(slot.creatureId ?? '') ?? null;
        const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
        const classNote = fusion?.name && primary
          ? `${primary.name} fused with ${fusion.name} takes ${fusion.name}'s class (${creatureClass})`
          : `${primary?.name ?? slotLabel(i)} is ${creatureClass}`;
        const swapProp = data.gemProps.find((p) => swapClassFromProp(p.key) === creatureClass) ?? null;
        const freeIndex = (gem.propertyIds ?? []).findIndex((p) => !p);
        const propIndex = freeIndex >= 0 ? freeIndex : 0;
        const swapped = gemSwappedClass(gem, index.gemPropById);
        push({
          id: `fix:gem-class:${i}:${gi}`,
          category: 'fix',
          priority: 'medium',
          scope: 'slot',
          slotIndex: i,
          title: `Off-class spell in ${slotLabel(i)} · Gem ${gi + 1}`,
          reason: `${spell.name} is ${gemClass}, but ${classNote}. By default a creature can only equip its class's gems — add ${swapProp ? swapProp.name : `Class Swap: ${creatureClass}`} or replace the spell.`,
          confidence: 'rules',
          evidence: {
            facts: [`spellClass=${spell.klass}`, `effectiveClass=${creatureClass}`, ...(swapped ? [`swappedClass=${swapped}`] : []), ...(swapProp ? [`swapProp=${swapProp.name}`] : [])],
            rules: [data.rules.spellGemRules.classRule],
          },
          actions: [
            pickerAction({
              kind: 'gemProp', slotIndex: i, gemIndex: gi, propIndex,
              suggestedClass: creatureClass, suggestedPropId: swapProp?.id ?? null,
              reason: `Add Class Swap: ${creatureClass} to Gem ${gi + 1}`,
            }, swapProp ? `Choose ${swapProp.name}` : `Add Class Swap: ${creatureClass}`, true),
            pickerAction({
              kind: 'gemSpell', slotIndex: i, gemIndex: gi,
              suggestedClass: creatureClass, reason: `Pick a ${creatureClass} spell for Gem ${gi + 1}`,
            }, `Pick a ${creatureClass} spell`),
            navSlot(i, 'gems', `Go to ${slotLabel(i)} gems`),
          ],
        });
      }
    });
    if (duplicateSpellParts.length > 0) {
      push({
        id: `fix:gem-duplicate:${i}`,
        category: 'fix',
        priority: 'medium',
        scope: 'slot',
        slotIndex: i,
        title: `Duplicate spells in ${slotLabel(i)} Spell Gems`,
        reason: `${duplicateSpellParts.join(', ')} duplicate another gem in this slot. ${data.rules.spellGemRules.duplicateRule}`,
        confidence: 'rules',
        evidence: {
          facts: duplicateSpellParts.map((p) => `duplicate=${p}`),
          rules: [data.rules.spellGemRules.duplicateRule],
        },
        actions: [
          applyFixAction({ type: 'dedupe-gems', slotIndex: i }, 'Clear duplicate gems', true),
          navSlot(i, 'gems', `Go to ${slotLabel(i)} gems`),
        ],
      });
    }
  }

  // Anointment repairs.
  const an = profile.anointments;
  if (an.overCap || an.duplicates.length > 0 || an.ineligible.length > 0 || an.unknown.length > 0) {
    const parts: string[] = [];
    if (an.overCap) parts.push(`${an.ids.length} equipped for a cap of ${an.cap}`);
    if (an.duplicates.length > 0) parts.push(`duplicates: ${an.duplicates.map((id) => index.perkById.get(id)?.name ?? id).join(', ')}`);
    if (an.ineligible.length > 0) parts.push(`ineligible: ${an.ineligible.map((id) => index.perkById.get(id)?.name ?? id).join(', ')}`);
    if (an.unknown.length > 0) parts.push(`unknown: ${an.unknown.join(', ')}`);
    push({
      id: 'fix:anointments',
      category: 'fix',
      priority: 'high',
      scope: 'team',
      title: 'Trim invalid or over-cap Anointments',
      reason: `Anointments need repair (${parts.join('; ')}). Trimming keeps the first valid unique Anointments up to the cap.`,
      confidence: 'rules',
      evidence: {
        facts: [`equipped=${an.ids.length}`, `cap=${an.cap}`, `valid=${an.validCount}`, ...parts],
        rules: [data.rules.anointmentRules.eligibilityRule ?? 'Only eligible perks may be equipped as Anointments.'],
      },
      actions: [
        applyFixAction({ type: 'trim-anointments' }, 'Trim Anointments', true),
        navTeam('anointments', 'Go to Anointments'),
      ],
    });
  }

  // Positional perks disabled by Animatus occupying the slot they target.
  for (const conflict of positionalPerkConflicts(build, data)) {
    const perkName = index.perkById.get(conflict.perkId)?.name ?? conflict.perkId;
    const animatusSlot = slotLabel(conflict.animatusSlotIndex);
    const targetSlot = slotLabel(conflict.targetSlotIndex);
    push({
      id: `fix:animator-slot-conflict-${conflict.perkId}`,
      category: 'fix',
      priority: 'medium',
      scope: 'team',
      title: `${perkName} is disabled with Animatus in ${animatusSlot}`,
      reason: `${perkName} targets ${targetSlot}, so placing Animatus in ${animatusSlot} turns it off (positional perk). Move Animatus to another slot or drop ${perkName}; nothing is reordered automatically.`,
      confidence: 'rules',
      evidence: {
        facts: [
          `perk=${conflict.perkId}`,
          `rank=${conflict.rank}`,
          `animatusSlot=${conflict.animatusSlotIndex + 1}`,
          `targetSlot=${conflict.targetPartySlot}`,
        ],
        pickIds: [`perk:${conflict.perkId}`],
      },
      actions: [
        navSlot(conflict.animatusSlotIndex, 'creature', `Go to ${animatusSlot}`, true),
        navTeam('perks', 'Go to perks'),
        navTeam('anointments', 'Go to Anointments'),
      ],
    });
  }

  // Cross-slot / same-slot non-stacking trait conflicts.
  const traitUsage = new Map<string, { trait: Trait; refs: { slotIndex: number; source: string }[] }>();
  for (let i = 0; i < party.length; i += 1) {
    const slot = party[i];
    if (!slot?.creatureId) continue;
    for (const ref of traitRefsForSlot(slot, index)) {
      const trait = index.traitById.get(ref.traitId);
      if (!trait) continue;
      let entry = traitUsage.get(ref.traitId);
      if (!entry) {
        entry = { trait, refs: [] };
        traitUsage.set(ref.traitId, entry);
      }
      entry.refs.push({ slotIndex: i, source: ref.source });
    }
  }
  for (const [tid, entry] of traitUsage) {
    if (!entry.trait.doesNotStack) continue;
    // "This creature ..." traits (e.g. Spell Tap, Prismagic) are individual creature
    // upgrades: two different creatures each carrying it is not a stacking conflict.
    // Team-wide traits ("Your creatures ...", "If all the creatures ...") become redundant across slots.
    const partyWide = !/^this creature\b/i.test(entry.trait.text ?? '');
    const bySlot = new Map<number, string[]>();
    for (const r of entry.refs) {
      const arr = bySlot.get(r.slotIndex) ?? [];
      arr.push(r.source);
      bySlot.set(r.slotIndex, arr);
    }
    const slotIndexes = [...bySlot.keys()].sort((a, b) => a - b);
    if (partyWide && slotIndexes.length >= 2) {
      const parts = slotIndexes.map((si) => `${slotLabel(si)} (${[...new Set(bySlot.get(si) ?? [])].join(', ')})`);
      push({
        id: `fix:nostack:${tid}`,
        category: 'fix',
        priority: 'medium',
        scope: 'team',
        title: `${entry.trait.name} does not stack across slots`,
        reason: `Selected in ${parts.join(' and ')}. Only one copy contributes — replace or clear the extra copies.`,
        confidence: 'rules',
        evidence: {
          facts: [`trait=${entry.trait.name}`, ...slotIndexes.map((si) => `slot=${si + 1} (${(bySlot.get(si) ?? []).join(', ')})`)],
          pickIds: [`trait:${tid}`],
          rules: [data.rules.traitRules?.stackNote ?? 'Non-stacking traits only apply once.'],
        },
        actions: [
          ...slotIndexes.slice(0, 3).map((si) => navSlot(si, 'traits', `Go to ${slotLabel(si)}`)),
          navTeam('overview', 'Go to team'),
        ],
      });
    }
    for (const si of slotIndexes) {
      const sources = bySlot.get(si) ?? [];
      if (sources.length >= 2) {
        // Same-slot duplicate sources do not stack for either holder-only or party-wide traits.
        push({
          id: `fix:nostack-slot:${tid}:${si}`,
          category: 'fix',
          priority: 'medium',
          scope: 'slot',
          slotIndex: si,
          title: `${entry.trait.name} is stacked in ${slotLabel(si)}`,
          reason: `Selected in ${sources.join(', ')} on the same creature. ${entry.trait.name} does not stack — keep one source.`,
          confidence: 'rules',
          evidence: {
            facts: sources.map((s) => `source=${s}`),
            pickIds: [`trait:${tid}`],
            rules: [data.rules.traitRules?.stackNote ?? 'Non-stacking traits only apply once.'],
          },
          actions: [navSlot(si, 'traits', `Go to ${slotLabel(si)}`, true)],
        });
      }
    }
  }

  // -------------------------------------------------------------------------
  // Improve
  // -------------------------------------------------------------------------
  if (!profile.spec.valid && !profile.empty) {
    push({
      id: 'improve:no-spec',
      category: 'improve',
      priority: 'low',
      scope: 'team',
      title: 'Choose a specialization',
      reason: 'No specialization is selected, so specialization perks cannot be evaluated or optimized.',
      confidence: 'rules',
      evidence: { facts: ['specialization=none'] },
      actions: [navTeam('specialization', 'Choose a specialization', true)],
    });
  }

  const gapItems: Partial<Record<RoleGroupId, AdviceItem>> = {};
  if (profile.filledSlots >= 3) {
    const group = (id: RoleGroupId) => profile.roleGroups[id];
    const gapActions = (group: 'damage' | 'defense' | 'healing' | 'control' | 'support'): AdviceAction[] => {
      if (group === 'defense' || group === 'healing' || group === 'control' || group === 'support') {
        return [
          pickerAction({ kind: 'gemSpell', slotIndex: firstFilled, gemIndex: 0, reason: `Add ${group} to the party` }, group === 'defense' ? 'Pick a defensive spell' : group === 'healing' ? 'Pick a healing spell' : group === 'control' ? 'Pick a control spell' : 'Pick a support spell', true),
          navTarget('coverage', 'Review coverage'),
        ];
      }
      return [navSlot(firstFilled, 'gems', 'Review Slot 1 gems', true), navTarget('coverage', 'Review coverage')];
    };
    const emitGap = (id: RoleGroupId, priority: AdvisorPriority, title: string, reason: string) => {
      const g = group(id);
      const item = makeAdviceItem({
        id: `improve:role-gap:${id}`,
        category: 'improve',
        priority,
        scope: 'team',
        title,
        reason,
        confidence: 'heuristic',
        evidence: {
          facts: [`slotsWithGroup=${g.slots.length}`, `rolesPresent=${profile.teamRoles.join(', ') || 'none'}`, `filledSlots=${filled}`],
          coverage: profile.coverage,
        },
        actions: gapActions(id as 'damage' | 'defense' | 'healing' | 'control' | 'support'),
      });
      gapItems[id] = item;
      items.push(item);
    };

    if (!group('damage').present) {
      emitGap('damage', 'high', 'No modeled damage sources detected', 'None of the chosen slots show damage roles in modeled IR/tags. Unmodeled effects could still deal damage — check Verify items and the Numbers tab.');
    }
    if (!group('defense').present) {
      emitGap('defense', 'medium', 'No defensive tools detected', 'No damage reduction, dodge, barrier, taunt, or immunity roles were found across the chosen slots. Add a defensive layer or verify unmodeled defenses.');
    }
    if (!group('healing').present) {
      emitGap('healing', 'medium', 'No healing or sustain detected', 'No direct healing, Leech, or Mending roles were found across the chosen slots. Consider a sustain source or verify unmodeled healing.');
    }
    if (!group('control').present) {
      emitGap('control', 'low', 'No control or debuffs detected', 'No control, hard control, or debuff roles were found across the chosen slots. Control reduces incoming pressure in real fights.');
    }
    if (!group('support').present) {
      emitGap('support', 'low', 'No buffs or support effects detected', 'No buff, cleanse, stat-gain, or copy-buff roles were found across the chosen slots.');
    }

    // Role excess: every filled slot is damage-oriented while a core layer is missing.
    if (filled >= 4) {
      const damageSlotSet = new Set<number>();
      for (const role of ROLE_GROUPS.find((g) => g.id === 'damage')!.roles) {
        for (const si of profile.roleSlotIndexes[role] ?? []) damageSlotSet.add(si);
      }
      const missing = (['defense', 'healing', 'control'] as const).filter((g) => !group(g).present);
      if (damageSlotSet.size >= filled && missing.length > 0) {
        push({
          id: 'improve:role-excess:damage',
          category: 'improve',
          priority: 'low',
          scope: 'team',
          title: `All ${filled} slots are damage-oriented`,
          reason: `Every filled slot shows a damage role while ${missing.map((m) => ABILITY_GROUP_LABEL[m]).join(', ')} has no detected source. Consider adding a defensive, healing, or control slot.`,
          confidence: 'heuristic',
          evidence: { facts: [`damageSlots=${damageSlotSet.size}/${filled}`, `missing=${missing.join(', ')}`], coverage: profile.coverage },
          actions: [navTarget('optimizer', 'Open Optimizer'), navTarget('coverage', 'Review coverage')],
        });
      }
    }
  }

  // Crit payoffs without an enabler.
  if (profile.hasCritPayoff && !profile.hasCritEnabler) {
    const payoffSlots = [...new Set(profile.picks.filter((p) => p.roles.includes('crit-payoff')).map((p) => p.slotIndex).filter((i): i is number => i != null))];
    const payoffNames = [...new Set(profile.picks.filter((p) => p.roles.includes('crit-payoff')).map((p) => p.name))];
    push({
      id: 'improve:crit-payoff',
      category: 'improve',
      priority: 'medium',
      scope: 'team',
      title: 'Critical-hit payoffs without a crit enabler',
      reason: `${payoffNames.slice(0, 3).join(', ')}${payoffNames.length > 3 ? ` +${payoffNames.length - 3} more` : ''} reward critical hits, but no crit-chance modifier or Savage enabler was detected. Add a crit source or drop the payoff.`,
      confidence: 'heuristic',
      evidence: { facts: [`critPayoffPicks=${payoffNames.join(', ')}`, ...payoffSlots.map((si) => `slot=${si + 1}`)] },
      actions: [
        ...(payoffSlots.length ? [navSlot(payoffSlots[0], 'traits', `Go to ${slotLabel(payoffSlots[0])}`, true)] : []),
        navTarget('optimizer', 'Open Optimizer'),
      ],
    });
  }

  // Class / race dependencies.
  {
    const teamDeps = new Map<string, { kind: 'race' | 'class' | 'family'; value: string; requiresAll: boolean; minCount: number; sources: string[]; slots: number[] }>();
    const selfDeps: { kind: 'race' | 'class'; value: string; slotIndex: number; name: string; source: string }[] = [];
    for (const dep of profile.dependencies) {
      if (!dep.value) continue;
      if ((dep.kind === 'race' || dep.kind === 'class' || dep.kind === 'family') && (dep.qualifier === 'allies' || dep.qualifier === 'team')) {
        const key = `${dep.kind}|${dep.value.toLowerCase()}|${dep.requiresAll ? 'all' : dep.minCount ?? 1}`;
        let entry = teamDeps.get(key);
        if (!entry) {
          entry = { kind: dep.kind, value: dep.value, requiresAll: dep.requiresAll === true, minCount: dep.minCount ?? 1, sources: [], slots: [] };
          teamDeps.set(key, entry);
        }
        const src = `${dep.name} (${dep.source})`;
        if (!entry.sources.includes(src)) entry.sources.push(src);
        if (dep.slotIndex != null && !entry.slots.includes(dep.slotIndex)) entry.slots.push(dep.slotIndex);
      } else if ((dep.kind === 'race' || dep.kind === 'class') && dep.qualifier === 'self' && dep.slotIndex != null) {
        selfDeps.push({ kind: dep.kind, value: dep.value, slotIndex: dep.slotIndex, name: dep.name, source: dep.source });
      }
    }
    const matchesValue = (kind: 'race' | 'class' | 'family', value: string, slotIndex: number): boolean => {
      const slot = party[slotIndex];
      if (!slot?.creatureId) return false;
      const c = index.creatureById.get(slot.creatureId);
      if (!c) return false;
      const needle = value.toLowerCase();
      if (kind === 'race') return c.race.toLowerCase() === needle || c.family.toLowerCase() === needle || c.race.toLowerCase().includes(needle) || c.family.toLowerCase().includes(needle);
      if (kind === 'class') {
        const eff = effectiveCreatureClass(slot, index)?.toLowerCase() ?? '';
        return c.klass.toLowerCase() === needle || eff === needle;
      }
      return c.family.toLowerCase() === needle;
    };
    const teamDepsEmitted = new Set<string>();
    for (const entry of teamDeps.values()) {
      const matching = profile.filledSlotIndexes.filter((si) => matchesValue(entry.kind, entry.value, si)).length;
      const required = entry.requiresAll ? filled : Math.max(0, entry.minCount);
      if (required > 0 && matching >= required) continue;
      const id = `improve:dependency:${entry.kind}:${entry.value.toLowerCase()}`;
      if (teamDepsEmitted.has(id)) continue;
      teamDepsEmitted.add(id);
      push({
        id,
        category: 'improve',
        priority: matching === 0 ? 'medium' : 'low',
        scope: 'team',
        title: `${entry.kind === 'race' ? 'Race' : entry.kind === 'class' ? 'Class' : 'Family'} dependency unmet: ${entry.value} (${matching}/${filled} match)`,
        reason: `${entry.sources.slice(0, 3).join(', ')}${entry.sources.length > 3 ? ` +${entry.sources.length - 3} more` : ''} expect${entry.sources.length === 1 ? 's' : ''} ${entry.requiresAll ? 'all allies' : `at least ${required}`} to be ${entry.value}; currently ${matching} of ${filled} filled slots match.`,
        confidence: 'heuristic',
        evidence: { facts: [`dependency=${entry.kind}:${entry.value}`, `matching=${matching}`, `required=${required}`, ...entry.sources] },
        actions: [
          ...entry.slots.slice(0, 2).map((si) => navSlot(si, 'traits', `Go to ${slotLabel(si)}`)),
          navTeam('overview', 'Review party'),
        ],
      });
    }
    const seenSelf = new Set<string>();
    for (const dep of selfDeps) {
      const key = `${dep.slotIndex}|${dep.kind}|${dep.value.toLowerCase()}`;
      if (seenSelf.has(key)) continue;
      seenSelf.add(key);
      if (matchesValue(dep.kind, dep.value, dep.slotIndex)) continue;
      const slot = party[dep.slotIndex];
      const c = slot?.creatureId ? index.creatureById.get(slot.creatureId) : null;
      const actual = c ? (dep.kind === 'race' ? `${c.race} / ${c.family}` : c.klass) : 'unknown';
      push({
        id: `improve:dependency:self:${dep.slotIndex}:${dep.kind}:${dep.value.toLowerCase()}`,
        category: 'improve',
        priority: 'low',
        scope: 'slot',
        slotIndex: dep.slotIndex,
        title: `${slotLabel(dep.slotIndex)} ${dep.kind} dependency: ${dep.value}`,
        reason: `${dep.name} (${dep.source}) expects ${dep.value}, but this slot is ${actual}.`,
        confidence: 'heuristic',
        evidence: { facts: [`dependency=${dep.kind}:${dep.value}`, `actual=${actual}`] },
        actions: [navSlot(dep.slotIndex, 'traits', `Go to ${slotLabel(dep.slotIndex)}`, true)],
      });
    }
  }

  // Low-tier upgrade milestones.
  for (let i = 0; i < party.length; i += 1) {
    const slot = party[i];
    if (!slot?.creatureId) continue;
    const art = slot.artifact;
    const maxTier = Math.max(1, Math.round(data.rules.artifactRules.maxTier || tierRules.maxTier || 50));
    if (slot && (art.typeId || art.tier > 1 || art.extraUpgrade || (art.statSlots ?? []).some(Boolean) || (art.trickSlots ?? []).some(Boolean) || slot.artifactTraitId || art.spellSlotId)) {
      if (!artifactFixSlots.has(i) && art.tier >= 1 && art.tier < maxTier && art.typeId) {
        const defs = data.rules.artifactSlots
          .filter((r) => r.tier > art.tier && r.tier <= maxTier)
          .sort((a, b) => a.tier - b.tier);
        const nextTier = defs.length ? defs[0]!.tier : null;
        if (nextTier != null) {
          const labels = artifactLabelForTier(data, nextTier);
          const added = Math.max(0, artifactCost(nextTier, art.extraUpgrade === true, data).total - artifactCost(art.tier, art.extraUpgrade === true, data).total);
          push({
            id: `improve:artifact-milestone:${i}`,
            category: 'improve',
            priority: 'low',
            scope: 'slot',
            slotIndex: i,
            title: `Next Artifact milestone for ${slotLabel(i)}: tier ${nextTier}`,
            reason: `Unlocks ${labels.join(', ') || `tier ${nextTier}`} — ${added.toLocaleString('en-US')} Brimstone from tier ${art.tier}${art.extraUpgrade ? ' + extra' : ''}.`,
            confidence: 'rules',
            evidence: {
              facts: [`fromTier=${art.tier}`, `toTier=${nextTier}`, ...labels.map((l) => `unlocks=${l}`)],
              costs: [{ label: `Artifact tier ${art.tier} → ${nextTier}`, amount: added, currency: 'Brimstone' }],
            },
            actions: [
              applyFixAction({ type: 'raise-artifact-tier', slotIndex: i, minTier: nextTier }, `Raise to tier ${nextTier}`, true),
              navSlot(i, 'artifact', `Go to ${slotLabel(i)} artifact`),
            ],
          });
        }
      }
    }
  }

  // Gem tier milestones.
  for (let i = 0; i < party.length; i += 1) {
    const slot = party[i];
    if (!slot?.creatureId) continue;
    const gemTiers = (slot.gems ?? [])
      .filter((g) => !!g.spellId && g.tier > 0 && g.tier < (data.rules.spellGemRules.maxTier || 15))
      .map((g) => nextGemMilestone(g.tier, data))
      .filter((t): t is number => t != null);
    if (gemTiers.length === 0) continue;
    const target = Math.min(...gemTiers);
    const eligible = (slot.gems ?? []).filter((g) => !!g.spellId && g.tier < target).length;
    if (eligible === 0) continue;
    push({
      id: `improve:gem-milestone:${i}`,
      category: 'improve',
      priority: 'low',
      scope: 'slot',
      slotIndex: i,
      title: `Next Spell Gem milestone for ${slotLabel(i)}: tier ${target}`,
      reason: `${eligible} selected gem${eligible === 1 ? '' : 's'} below tier ${target}; tier ${target} opens ${propSlotsForTier(target)} of 3 property slots. Upgrade at Rhea the Enchanter.`,
      confidence: 'rules',
      evidence: {
        facts: [`eligibleGems=${eligible}`, `targetTier=${target}`],
        rules: [data.rules.spellGemRules.notes].filter(Boolean),
      },
      actions: [
        applyFixAction({ type: 'raise-gem-milestone', slotIndex: i, tier: target }, `Raise gems to tier ${target}`, true),
        navSlot(i, 'gems', `Go to ${slotLabel(i)} gems`),
      ],
    });
  }

  // Relic rank milestones.
  const maxPerkRank = Math.max(1, Math.round(data.rules.relicRules.maxPerkRank || 100));
  for (const plan of build.relics ?? []) {
    if (!plan.relicId) continue;
    const relic = index.relicById.get(plan.relicId);
    if (!relic) continue;
    const rank = Math.max(1, Math.min(maxPerkRank, Math.round(plan.rank || 1)));
    if (rank >= maxPerkRank) continue;
    const milestones = (data.rules.relicRules.perkRanks?.length ? [...data.rules.relicRules.perkRanks] : [10, 20, 30, 40, 50, 60, 70, 80, 90, 100])
      .filter((r) => Number.isFinite(r) && r > rank && r <= maxPerkRank)
      .sort((a, b) => a - b);
    const next = milestones[0] ?? maxPerkRank;
    const added = Math.max(0, relicCostTotal(next, data).total - relicCostTotal(rank, data).total);
    push({
      id: `improve:relic-milestone:${plan.id}`,
      category: 'improve',
      priority: 'low',
      scope: 'team',
      title: `Next Relic milestone: ${relic.name} rank ${next}`,
      reason: `Rank ${next} unlocks the next Relic rank line (+${added.toLocaleString('en-US')} Piety; ${relicCostTotal(next, data).total.toLocaleString('en-US')} total).`,
      confidence: 'rules',
      evidence: {
        facts: [`fromRank=${rank}`, `toRank=${next}`],
        rules: [data.rules.relicRules.upgradeNote],
        costs: [{ label: `${relic.name} rank ${rank} → ${next}`, amount: added, currency: 'Piety' }],
      },
      actions: [
        applyFixAction({ type: 'set-relic-rank', planId: plan.id, rank: next }, `Raise to rank ${next}`, true),
        navTeam('relics', 'Go to Relics'),
      ],
    });
  }

  // Perk milestones (only once the player has started spending perk points).
  if (profile.spec.valid && profile.spec.unmaxedPerkIds.length > 0 && Object.values(build.perkRanks ?? {}).some((v) => Number(v) > 0)) {
    const res = maxNonAscensionPerks(build, data);
    if (res.changed) {
      push({
        id: 'improve:perk-milestone',
        category: 'improve',
        priority: 'low',
        scope: 'team',
        title: `Complete remaining ${profile.spec.name ?? ''} perks`.trim(),
        reason: `${profile.spec.unmaxedPerkIds.length} non-Ascension perk${profile.spec.unmaxedPerkIds.length === 1 ? '' : 's'} below max rank (${profile.spec.perkPoints} points spent; +${res.details.addedPoints} points to max).`,
        confidence: 'rules',
        evidence: {
          facts: [`unmaxedPerks=${profile.spec.unmaxedPerkIds.length}`, `spentPoints=${profile.spec.perkPoints}`],
          rules: [data.rules.teamRules.perkPointRule].filter(Boolean),
          costs: [{ label: 'Remaining non-Ascension perks', amount: res.details.addedPoints, currency: 'perk points' }],
        },
        actions: [
          applyFixAction({ type: 'max-perks' }, 'Max non-Ascension perks', true),
          navTeam('perks', 'Go to perks'),
        ],
      });
    }
  }

  // Stat balance heuristics.
  for (const s of profile.slots) {
    if (!s.hasCreature || !s.baseStats) continue;
    const bs = s.baseStats;
    const spellLeaning = (s.roles.includes('spell-damage') || s.roles.includes('extra-cast')) && !s.roles.includes('attack-damage') && !s.roles.includes('extra-attack');
    const attackLeaning = (s.roles.includes('attack-damage') || s.roles.includes('extra-attack')) && !s.roles.includes('spell-damage') && !s.roles.includes('extra-cast');
    if (spellLeaning && bs.attack > bs.intelligence * 1.15) {
      push({
        id: `improve:stat-balance:slot:${s.slotIndex}`,
        category: 'improve',
        priority: 'low',
        scope: 'slot',
        slotIndex: s.slotIndex,
        title: `${slotLabel(s.slotIndex)} leans on spells but has higher Attack`,
        reason: `Intelligence ${bs.intelligence} vs Attack ${bs.attack}: spell damage and casts scale with Intelligence while base Attack is higher. Consider Attack-scaling spells or artifact Intelligence stats.`,
        confidence: 'heuristic',
        evidence: { facts: [`intelligence=${bs.intelligence}`, `attack=${bs.attack}`, `slot=${s.slotIndex + 1}`] },
        actions: [navSlot(s.slotIndex, 'gems', `Review ${slotLabel(s.slotIndex)} gems`, true)],
      });
    } else if (attackLeaning && bs.intelligence > bs.attack * 1.15) {
      push({
        id: `improve:stat-balance:slot:${s.slotIndex}`,
        category: 'improve',
        priority: 'low',
        scope: 'slot',
        slotIndex: s.slotIndex,
        title: `${slotLabel(s.slotIndex)} leans on attacks but has higher Intelligence`,
        reason: `Attack ${bs.attack} vs Intelligence ${bs.intelligence}: attack damage scales with Attack while base Intelligence is higher. Consider spell or hybrid sources.`,
        confidence: 'heuristic',
        evidence: { facts: [`intelligence=${bs.intelligence}`, `attack=${bs.attack}`, `slot=${s.slotIndex + 1}`] },
        actions: [navSlot(s.slotIndex, 'gems', `Review ${slotLabel(s.slotIndex)} gems`, true)],
      });
    }
  }
  if (filled >= 4 && profile.stats.lowDefense && profile.roleGroups.defense.present) {
    push({
      id: 'improve:stat-balance:defense',
      category: 'improve',
      priority: 'low',
      scope: 'team',
      title: 'Low base Defense relative to offense',
      reason: `Average base Defense ${profile.stats.avgDefense} vs average higher offense stat ${profile.stats.avgOffense} across ${profile.stats.count} creatures. Defensive artifact stats or damage reduction will smooth incoming damage.`,
      confidence: 'heuristic',
      evidence: {
        facts: [`avgDefense=${profile.stats.avgDefense}`, `avgOffense=${profile.stats.avgOffense}`, `creatures=${profile.stats.count}`],
      },
      actions: [navTeam('overview', 'Review party'), navTarget('optimizer', 'Open Optimizer')],
    });
  }

  // Archetype suggestion (dominant hint across >= 2 slots).
  const topHint = profile.archetypes.hints.find((a) => (profile.archetypes.counts[a] ?? 0) >= 2);
  if (topHint && filled >= 2) {
    const count = profile.archetypes.counts[topHint] ?? 0;
    const def = ARCHETYPE_BY_ID[topHint];
    const readiness = archetypeReadinessFor(data, index, topHint);
    const candidates = readiness?.candidates ?? 0;
    const readinessPct = readiness?.readinessPct ?? 0;
    push({
      id: `improve:archetype:${topHint}`,
      category: 'improve',
      priority: 'low',
      scope: 'team',
      title: `Lean into ${def.label}`,
      reason: `${count} slot${count === 1 ? '' : 's'} already match${count === 1 ? 'es' : ''} ${def.label}; ${candidates} candidate creatures (${readinessPct}% modeled readiness) fit the theme.`,
      confidence: 'heuristic',
      evidence: {
        facts: [`archetype=${topHint}`, `slots=${count}`, `candidates=${candidates}`, `readinessPct=${readinessPct}`],
      },
      actions: [navTarget('optimizer', 'Open Optimizer with this theme', true)],
    });
  }

  // -------------------------------------------------------------------------
  // Verify: unmodeled / inert / approx picks + coverage + baseline
  // -------------------------------------------------------------------------
  const slotAnchor = (pick: PickFact): string => anchorForPick(pick);
  for (const pick of profile.unmodeledPicks) {
    const approxNote = pick.coverage.approx > 0 ? ` ${pick.coverage.approx} approx clause${pick.coverage.approx === 1 ? '' : 's'} also use assumptions.` : '';
    push({
      id: `verify:unmodeled:${pick.id}`,
      category: 'verify',
      priority: 'medium',
      scope: pick.slotIndex != null ? 'slot' : 'team',
      ...(pick.slotIndex != null ? { slotIndex: pick.slotIndex } : {}),
      title: `Unmodeled: ${pick.name}`,
      reason: `${pick.source}: ${pick.reasons[0] ?? 'Unmodeled clauses are ignored by the simulator.'}${approxNote}`,
      confidence: 'modeled',
      evidence: {
        pickIds: [pick.id],
        coverage: pick.coverage,
        ...(pick.assumptionIds.length ? { assumptionIds: pick.assumptionIds } : {}),
        facts: pick.reasons.slice(0, 3),
        ...(pick.rules.length ? { rules: pick.rules.slice(0, 3) } : {}),
      },
      actions: [
        ...(pick.slotIndex != null ? [navSlot(pick.slotIndex, slotAnchor(pick), `Go to ${slotLabel(pick.slotIndex)}`, true)] : [navTeam('overview', 'Review party', true)]),
        navTarget('coverage', 'Open coverage'),
      ],
    });
  }
  for (const pick of profile.inertPicks) {
    push({
      id: `verify:inert:${pick.id}`,
      category: 'verify',
      priority: 'medium',
      scope: pick.slotIndex != null ? 'slot' : 'team',
      ...(pick.slotIndex != null ? { slotIndex: pick.slotIndex } : {}),
      title: `Inert pick: ${pick.name}`,
      reason: `${pick.source}: ${pick.inertReason ?? pick.reasons[0] ?? 'This pick has no simulated effect in the current setup.'}`,
      confidence: 'modeled',
      evidence: {
        pickIds: [pick.id],
        facts: pick.reasons.slice(0, 2),
      },
      actions: [
        ...(pick.slotIndex != null ? [navSlot(pick.slotIndex, slotAnchor(pick), `Go to ${slotLabel(pick.slotIndex)}`, true)] : [navTeam('overview', 'Review party', true)]),
      ],
    });
  }
  for (const pick of profile.approxPicks) {
    push({
      id: `verify:approx:${pick.id}`,
      category: 'verify',
      priority: 'low',
      scope: pick.slotIndex != null ? 'slot' : 'team',
      ...(pick.slotIndex != null ? { slotIndex: pick.slotIndex } : {}),
      title: `Approx coverage: ${pick.name}`,
      reason: `${pick.source}: modeled with assumptions${pick.assumptionIds.length ? ` (${pick.assumptionIds.join(', ')})` : ''}.`,
      confidence: 'modeled',
      evidence: {
        pickIds: [pick.id],
        coverage: pick.coverage,
        ...(pick.assumptionIds.length ? { assumptionIds: pick.assumptionIds } : {}),
        ...(pick.rules.length ? { rules: pick.rules.slice(0, 2) } : {}),
      },
      actions: [
        ...(pick.slotIndex != null ? [navSlot(pick.slotIndex, slotAnchor(pick), `Go to ${slotLabel(pick.slotIndex)}`)] : []),
        navTarget('coverage', 'Open coverage'),
      ],
    });
  }
  if (profile.filledSlots > 0 && profile.coverage.total > 0 && profile.coverage.modeledPct < ADVISOR_LOW_COVERAGE_PCT) {
    push({
      id: 'verify:low-coverage',
      category: 'verify',
      priority: 'medium',
      scope: 'build',
      title: `Modeled coverage is ${profile.coverage.modeledPct}% (below ${ADVISOR_LOW_COVERAGE_PCT}%)`,
      reason: `${profile.coverage.exact} exact · ${profile.coverage.approx} approx · ${profile.coverage.unmodeled} unmodeled clauses across selected picks. Coverage is diagnostic and never a strength; unmodeled picks may still matter in game.`,
      confidence: 'modeled',
      evidence: {
        coverage: profile.coverage,
        facts: [
          `exact=${profile.coverage.exact}`,
          `approx=${profile.coverage.approx}`,
          `unmodeled=${profile.coverage.unmodeled}`,
          `threshold=${ADVISOR_LOW_COVERAGE_PCT}%`,
        ],
      },
      actions: [navTarget('coverage', 'Open coverage', true)],
    });
  }

  // Realm Instability context (only when the active scenario setting is above 0).
  const instabilityLevelRaw = options.simResult?.options?.instability ?? options.simOptions?.instability ?? 0;
  const instabilityLevel = typeof instabilityLevelRaw === 'number' && Number.isFinite(instabilityLevelRaw)
    ? Math.max(0, Math.min(5, Math.round(instabilityLevelRaw)))
    : 0;
  if (!profile.empty && instabilityLevel > 0) {
    const meta = resolveInstabilityMetadata(instabilityLevel);
    const fusionPct = meta.fusionChancePct;
    push({
      id: `verify:instability:${meta.level}`,
      category: 'verify',
      priority: 'low',
      scope: 'team',
      title: `Realm Instability ${meta.level} is active in this scenario`,
      reason: meta.summary,
      confidence: 'modeled',
      evidence: {
        facts: [
          `instability=${meta.level}/5`,
          ...(typeof fusionPct === 'number' ? [`fusionChancePct=${fusionPct}% (approx)`] : []),
          ...(typeof meta.extraRealmProperties === 'number' ? [`extraRealmProperties=${meta.extraRealmProperties} (not simulated)`] : []),
        ],
        rules: [meta.statusLabel],
      },
      actions: [navTarget('numbers', 'Open Numbers')],
    });
  }

  // Guild targets vs Guild bonuses baseline toggle.
  if (profile.guilds.length > 0) {
    const baselineOn = buildGuildBaselineNote(options);
    if (baselineOn !== true) {
      const explicitOff = baselineOn === false;
      const names = profile.guilds.map((g) => `${g.name} rank ${g.rank}`).join(', ');
      push({
        id: 'verify:guild-baseline-off',
        category: 'verify',
        priority: explicitOff ? 'medium' : 'low',
        scope: 'team',
        title: explicitOff ? 'Guild bonuses baseline is off' : 'Guild targets need the Guild bonuses baseline',
        reason: explicitOff
          ? `${profile.guilds.length} guild target${profile.guilds.length === 1 ? '' : 's'} planned (${names}), but the current Numbers settings have Guild bonuses baseline off, so they do not affect simulated numbers.`
          : `${profile.guilds.length} guild target${profile.guilds.length === 1 ? '' : 's'} planned (${names}). Guild bonuses are off by default in Numbers — enable the Guild bonuses baseline if they should count.`,
        confidence: explicitOff ? 'rules' : 'heuristic',
        evidence: {
          facts: [`guildTargets=${profile.guilds.length}`, `baselineGuildBonuses=${baselineOn == null ? 'unknown' : String(baselineOn)}`, ...profile.guilds.map((g) => `${g.id}:${g.rank}`)],
          rules: ['Guild bonuses only apply when the Guild bonuses baseline toggle is on; rank targets are otherwise campaign goals.'],
        },
        actions: [
          navTarget('numbers', 'Open Numbers', explicitOff),
          navTeam('guilds', 'Go to Guilds'),
        ],
      });
    }
  }

  return sortAdviceItems(items);
}

/** Build the complete Advisor report, merging measured items when a sim/optimizer result is supplied. */
export function buildAdvisorReport(
  build: Build,
  data: AppData,
  index: DataIndexes,
  options: BuildAdviceOptions = {},
): AdvisorReport {
  const profile = options.profile ?? buildTeamProfile(build, data, index);
  const staticItems = buildStaticAdvice(build, data, index, { ...options, profile });
  let measuredItems: AdviceItem[] = [];
  if (options.measured && options.measured.length > 0) {
    measuredItems = options.measured;
  } else if (options.optimizeCandidate || options.optimizeResult) {
    const candidate = options.optimizeCandidate ?? options.optimizeResult?.best ?? null;
    const optResult = options.optimizeResult ?? null;
    if (candidate) {
      measuredItems = measuredAdviceFromOptimize(candidate, optResult, profile, { limit: 4 });
    }
  } else if (options.simResult) {
    measuredItems = measuredAdvice(options.simResult, options.simOptions, build, profile, {
      limit: 4,
      ...(options.benchmarkName ? { benchmarkName: options.benchmarkName } : {}),
      ...(options.settingsLabel ? { settingsLabel: options.settingsLabel } : {}),
    });
  }
  const staticIds = new Set(staticItems.map((i) => i.id));
  const dedupedMeasured = measuredItems.filter((i) => !staticIds.has(i.id));
  const items = sortAdviceItems([...staticItems, ...dedupedMeasured]);
  return {
    profile,
    fingerprint: profile.fingerprint,
    buildId: build.id,
    items,
    staticItems,
    measuredItems: dedupedMeasured,
    counts: countAdviceItems(items),
  };
}

/** Static + optional measured items (sorted, grouped by category order). */
export function buildAdvice(
  build: Build,
  data: AppData,
  index: DataIndexes,
  options: BuildAdviceOptions = {},
): AdviceItem[] {
  return buildAdvisorReport(build, data, index, options).items;
}

export type { AdvisorCounts, AdvisorReport, SimOptions };
