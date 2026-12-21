/**
 * Structural clause analysis: trigger extraction (natural language -> canonical
 * TriggerId), condition parsing, chance/duration/cap extraction and perk rank
 * scaling. All regexes operate on the clause's working text and mask matched
 * spans so later action patterns and residual detection stay honest.
 */

import type { TriggerId } from '../triggerRegistry';
import { normalizeTriggerId } from '../triggerRegistry';
import type { EffectCondition, EffectDuration, EffectSide, TargetSelector } from '../ir';
import type { StatusId } from '../statusRegistry';
import { getStatusDefinition } from '../statusRegistry';
import {
  CLASS_NAMES,
  PARSER_DEFAULTS,
  STAT_WORDS,
  extractStatuses,
  numberFromWord,
  orCondition,
  targetFromPhrase,
} from '../effectLexicon';
import {
  addAssumption,
  addCondition,
  addDraftTag,
  createDraft,
  isRangeMasked,
  maskRange,
  type ClauseDraft,
  type EffectSourceInfo,
} from './shared';

// ---------------------------------------------------------------------------
// Trigger extraction
// ---------------------------------------------------------------------------

interface TriggerRule {
  re: RegExp;
  trigger: TriggerId;
  scope?: 'self' | 'ally' | 'enemy' | 'global' | 'any';
  tags?: string[];
  meta?: Record<string, unknown>;
  /** Optional extra handling of the trigger predicate for conditions. */
  predicate?: string;
}

const SUBJ = '(?:this creature|the bearer|bearer|it|your creatures|your party|allies|an ally|one of your creatures|your other creatures|another ally|an enemy|enemy creatures|enemies|a creature|any creature|an adjacent ally|adjacent allies|a random enemy|the target|the caster|the attacker)';

const TRIGGER_RULES: TriggerRule[] = [
  // Battle-start family
  { re: /^after start-of-battle effects (?:are|have been) determined\b[,\s]*/i, trigger: 'after_start_of_battle_effects', scope: 'global', tags: ['battle', 'start'] },
  { re: /^at the start of (?:the )?battle\b[,\s]*/i, trigger: 'battle_start', scope: 'global', tags: ['battle', 'start'] },
  { re: /^at the start of (?:a |the first )?wave\b[,\s]*/i, trigger: 'wave_start', scope: 'global', tags: ['battle', 'wave'] },
  // Turn timing
  { re: /^at the start of (?:each|every) (?:enemy|enemy creature)(?:'s|s') turn\b[,\s]*/i, trigger: 'turn_start', scope: 'enemy', tags: ['turn', 'start'] },
  { re: /^at the start of (?:each|every) (?:other )?creature(?:'s|s') turn\b[,\s]*/i, trigger: 'turn_start', scope: 'global', tags: ['turn', 'start'] },
  { re: /^at the start of (?:this creature's|its|the bearer's|your creatures'|each allied creature's|an ally's) turn\b[,\s]*/i, trigger: 'turn_start', scope: 'self', tags: ['turn', 'start'] },
  { re: /^at the start of (?:the |each |every )?(?:turn|your turn)\b[,\s]*/i, trigger: 'turn_start', scope: 'self', tags: ['turn', 'start'] },
  { re: /^after (?:the bearer|this creature|it|your creatures|this relic) attacks? or is attacked\b[,\s]*/i, trigger: 'after_attack', scope: 'self', tags: ['attack', 'damage'], meta: { alternateTriggers: ['after_attacked'] } },
  { re: /^after (?:the bearer|this creature|it|your creatures) (?:is|are) damaged by an attack or spell\b[,\s]*/i, trigger: 'after_damage_taken', scope: 'self', tags: ['damage', 'taken'] },
  { re: /^after the bearer takes damage from an attack or spell\b[,\s]*/i, trigger: 'after_damage_taken', scope: 'self', tags: ['damage', 'taken'] },
  { re: /^at the end of each ally's turn\b[,\s]*/i, trigger: 'turn_end', scope: 'ally', tags: ['turn', 'end'] },
  { re: /^when this creature casts this spell\b[,\s]*/i, trigger: 'after_cast', scope: 'self', tags: ['cast', 'spell'] },
  { re: /^when (?:this creature|your creatures|an ally|allies)(?: or (?:its |their )?adjacent allies)? attacks?\b[,\s]*/i, trigger: 'after_attack', scope: 'self', tags: ['attack', 'action'] },
  { re: /^after (?:an? )?(?:adjacent|other) ally attacks?\b[,\s]*/i, trigger: 'after_attack', scope: 'ally', tags: ['attack', 'action'] },
  { re: /^after (?:an? )?(?:adjacent|other) ally casts? a spell\b[,\s]*/i, trigger: 'after_cast', scope: 'ally', tags: ['cast', 'spell'] },
  { re: /^after (?:an? )?(?:adjacent|other) ally heals?\b[,\s]*/i, trigger: 'after_heal', scope: 'ally', tags: ['healing'] },
  { re: /^after (?:an? )?adjacent (?:creature|ally) (?:is|are) killed\b[,\s]*/i, trigger: 'after_ally_death', scope: 'ally', tags: ['death'] },
  { re: /^after (?:an? )?(?:adjacent|other) ally dies?\b[,\s]*/i, trigger: 'after_ally_death', scope: 'ally', tags: ['death'] },
  { re: /^after (?:your creatures'|the bearer's|an enemy's|the target's)?\s*(?:[A-Z][a-z]+|buffs?|debuffs?|status(?:es)?)\s+(?:buffs?|debuffs?)?\s+(?:are|is)\s+(?:destroyed|removed|dispelled)\b[,\s]*/i, trigger: 'after_status_removed', scope: 'any', tags: ['status'] },
  { re: /^after (?:an enemy's|the target's|your creatures'|this creature's)?\s*[A-Z][a-z]+\s+(?:debuff|buff|status)?\s*(?:activates|triggers)\b[,\s]*/i, trigger: 'after_status_effect', scope: 'any', tags: ['status'] },
  { re: /^after (?:one of )?your creatures'? minions? (?:go(?:es)? away|leaves?|departs?)\b[,\s]*/i, trigger: 'after_minion_lost', scope: 'any', tags: ['minion'] },
  { re: /^after (?:the bearer|this creature|it|your creatures) takes? damage from an enemy\b[,\s]*/i, trigger: 'after_damage_taken', scope: 'self', tags: ['damage', 'taken'] },
  { re: /^when an enemy is hit by an attack\b[,\s]*/i, trigger: 'after_attack_damage', scope: 'self', tags: ['damage', 'attack'] },
  { re: /^when (?:this creature|your creatures|an ally|allies)(?: or (?:its |their )?adjacent allies)? attacks?\b[,\s]*/i, trigger: 'after_attack', scope: 'self', tags: ['attack', 'action'] },
  { re: /^after an enemy takes damage\b[,\s]*/i, trigger: 'after_damage_taken', scope: 'enemy', tags: ['damage', 'taken'] },
  { re: /^when an enemy takes damage\b[,\s]*/i, trigger: 'after_damage_taken', scope: 'enemy', tags: ['damage', 'taken'] },
  { re: /^after an enemy attacks\b[,\s]*/i, trigger: 'after_attacked', scope: 'enemy', tags: ['damage', 'attack'] },
  { re: /^when an enemy attacks\b[,\s]*/i, trigger: 'after_attacked', scope: 'enemy', tags: ['damage', 'attack'] },
  { re: /^after an enemy is healed\b[,\s]*/i, trigger: 'after_healed', scope: 'enemy', tags: ['healing'] },
  { re: /^when an enemy is healed\b[,\s]*/i, trigger: 'after_healed', scope: 'enemy', tags: ['healing'] },
  { re: /^when (?:this creature|your creatures|an ally)(?: or (?:its |their )?adjacent allies)? attacks?\b[,\s]*/i, trigger: 'after_attack', scope: 'self', tags: ['attack', 'action'] },
  { re: /^at the end of (?:each|every) (?:enemy|enemy creature)(?:'s|s') turn\b[,\s]*/i, trigger: 'turn_end', scope: 'enemy', tags: ['turn', 'end'] },
  { re: /^at the end of (?:each|every) creature(?:'s|s') turn\b[,\s]*/i, trigger: 'turn_end', scope: 'global', tags: ['turn', 'end'] },
  { re: /^at the end of (?:this creature's|its|the bearer's|your creatures'|each allied creature's|an ally's) turn\b[,\s]*/i, trigger: 'turn_end', scope: 'self', tags: ['turn', 'end'] },
  { re: /^at the end of (?:the |your )?turn\b[,\s]*/i, trigger: 'turn_end', scope: 'self', tags: ['turn', 'end'] },
  // Dodge / crit / damage / action triggers
  { re: /^after an enemy dodges\b(?: an attack)?[,\s]*/i, trigger: 'after_enemy_dodge', scope: 'enemy', tags: ['dodge', 'trigger'] },
  { re: /^when an enemy dodges\b(?: an attack)?[,\s]*/i, trigger: 'after_enemy_dodge', scope: 'enemy', tags: ['dodge', 'trigger'] },
  { re: /^after (?:your creatures'?|an enemy|enemies) (?:attack(?:s)? )?(?:is|are|gets?) dodged\b[,\s]*/i, trigger: 'after_enemy_dodge', scope: 'enemy', tags: ['dodge', 'trigger'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies) dodges?\b(?: an attack)?[,\s]*/i, trigger: 'after_dodged', scope: 'self', tags: ['dodge', 'trigger'] },
  { re: /^when (?:this creature|the bearer|it|your creatures|an ally|allies) dodges?\b(?: an attack)?[,\s]*/i, trigger: 'after_dodged', scope: 'self', tags: ['dodge', 'trigger'] },
  { re: /^after dodging\b(?: an attack)?[,\s]*/i, trigger: 'after_dodged', scope: 'self', tags: ['dodge', 'trigger'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an enemy|enemies|a creature) (?:deals?|dealt) critical (?:damage|hit)\b[,\s]*/i, trigger: 'after_critical', scope: 'self', tags: ['crit', 'trigger'] },
  { re: /^after dealing critical (?:damage|hit)\b[,\s]*/i, trigger: 'after_critical', scope: 'self', tags: ['crit', 'trigger'] },
  { re: /^when (?:this creature|the bearer|it|your creatures|an enemy|enemies) (?:deals?|lands?) (?:a )?critical\b[,\s]*/i, trigger: 'after_critical', scope: 'self', tags: ['crit', 'trigger'] },
  { re: /^after (?:this creature|the bearer|it|your creatures) (?:is|are|gets?) (?:dealt a critical hit|critically hit)\b[,\s]*/i, trigger: 'after_crit_received', scope: 'self', tags: ['crit', 'trigger'] },
  { re: /^after (?:this creature|the bearer|it|your creatures) (?:is|are) attacked\b[,\s]*/i, trigger: 'after_attacked', scope: 'self', tags: ['damage', 'attack'] },
  { re: /^after being attacked\b[,\s]*/i, trigger: 'after_attacked', scope: 'self', tags: ['damage', 'attack'] },
  { re: /^when (?:this creature|the bearer|it|your creatures) (?:is|are) attacked\b[,\s]*/i, trigger: 'after_attacked', scope: 'self', tags: ['damage', 'attack'] },
  { re: /^after (?:this creature|the bearer|it|your creatures) takes? damage\b[,\s]*/i, trigger: 'after_damage_taken', scope: 'self', tags: ['damage', 'taken'] },
  { re: /^after taking damage\b[,\s]*/i, trigger: 'after_damage_taken', scope: 'self', tags: ['damage', 'taken'] },
  { re: /^when (?:this creature|the bearer|it|your creatures) takes? damage\b[,\s]*/i, trigger: 'after_damage_taken', scope: 'self', tags: ['damage', 'taken'] },
  { re: /^after (?:this creature|the bearer|it|your creatures) deals? damage with an attack\b[,\s]*/i, trigger: 'after_attack_damage', scope: 'self', tags: ['damage', 'attack'] },
  { re: /^after (?:this creature|the bearer|it|your creatures) deals? damage with a spell\b[,\s]*/i, trigger: 'after_spell_damage', scope: 'self', tags: ['damage', 'spell'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies|an enemy|enemies) deals? damage\b[,\s]*/i, trigger: 'after_damage_dealt', scope: 'self', tags: ['damage', 'dealt'] },
  { re: /^after (?:this creature|the bearer|it|your creatures) attacks or casts\b[,\s]*/i, trigger: 'after_action', scope: 'self', tags: ['action'] },
  { re: /^after (?:your creatures|this creature|the bearer|an ally|allies) attacks?\b[,\s]*/i, trigger: 'after_attack', scope: 'self', tags: ['attack', 'action'] },
  { re: /^when (?:this creature|the bearer|it|your creatures|an ally|allies) attacks?\b[,\s]*/i, trigger: 'after_attack', scope: 'self', tags: ['attack', 'action'] },
  { re: /^after attacking\b[,\s]*/i, trigger: 'after_attack', scope: 'self', tags: ['attack', 'action'] },
  { re: /^after (?:your creatures|this creature|the bearer|an ally|allies|an enemy|enemies) manually casts?\b[,\s]*/i, trigger: 'after_manual_cast', scope: 'self', tags: ['cast', 'manual'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies|an enemy|enemies) casts? (?:a |an |one of )?(?:spell|Ethereal Spell Gem|Spell Gem)\b[,\s]*/i, trigger: 'after_cast', scope: 'self', tags: ['cast', 'spell'] },
  { re: /^after casting\b[,\s]*/i, trigger: 'after_cast', scope: 'self', tags: ['cast', 'spell'] },
  { re: /^when (?:this creature|the bearer|it|your creatures|an enemy|enemies) casts?\b[,\s]*/i, trigger: 'after_cast', scope: 'self', tags: ['cast', 'spell'] },
  { re: /^after (?:this creature|the bearer|it|your creatures) (?:is|are) targeted by (?:a spell|a cast)\b[,\s]*/i, trigger: 'after_targeted_by_cast', scope: 'self', tags: ['spell', 'target'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies) defends?\b[,\s]*/i, trigger: 'after_defend', scope: 'self', tags: ['defend'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies) provokes?\b[,\s]*/i, trigger: 'after_provoke', scope: 'self', tags: ['provoke'] },
  { re: /^after defending\b[,\s]*/i, trigger: 'after_defend', scope: 'self', tags: ['defend'] },
  { re: /^after provoking\b[,\s]*/i, trigger: 'after_provoke', scope: 'self', tags: ['provoke'] },
  // Healing
  { re: /^after (?:an ally|another ally|your other creatures|allies) (?:is|are) healed\b[,\s]*/i, trigger: 'after_ally_healed', scope: 'ally', tags: ['healing'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies) (?:is|are) healed\b[,\s]*/i, trigger: 'after_healed', scope: 'self', tags: ['healing'] },
  { re: /^after being healed\b[,\s]*/i, trigger: 'after_healed', scope: 'self', tags: ['healing'] },
  { re: /^when (?:this creature|the bearer|it|your creature|an ally) (?:is|are) healed\b[,\s]*/i, trigger: 'after_healed', scope: 'self', tags: ['healing'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies) heals?\b(?: (?:an ally|a creature|an enemy|another creature|itself))?[,\s]*/i, trigger: 'after_heal', scope: 'self', tags: ['healing'] },
  { re: /^after healing\b[,\s]*/i, trigger: 'after_heal', scope: 'self', tags: ['healing'] },
  { re: /^when (?:this creature|the bearer|it|your creatures|an ally) heals?\b[,\s]*/i, trigger: 'after_heal', scope: 'self', tags: ['healing'] },
  // Death / kill / resurrect
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies) kills?\b(?: an enemy| a creature)?[,\s]*/i, trigger: 'after_kill', scope: 'self', tags: ['death', 'kill'] },
  { re: /^after killing\b(?: an enemy| a creature)?[,\s]*/i, trigger: 'after_kill', scope: 'self', tags: ['death', 'kill'] },
  { re: /^when (?:this creature|the bearer|it|your creatures|an ally|allies) kills?\b(?: an enemy| a creature)?[,\s]*/i, trigger: 'after_kill', scope: 'self', tags: ['death', 'kill'] },
  { re: /^after an enemy (?:is killed|dies)\b[,\s]*/i, trigger: 'after_kill', scope: 'self', tags: ['death', 'kill'] },
  { re: /^when an enemy (?:is killed|dies)\b[,\s]*/i, trigger: 'after_kill', scope: 'self', tags: ['death', 'kill'] },
  { re: /^after (?:this creature|the bearer|it) dies?\b[,\s]*/i, trigger: 'after_death', scope: 'self', tags: ['death'] },
  { re: /^when (?:this creature|the bearer|it) dies?\b[,\s]*/i, trigger: 'after_death', scope: 'self', tags: ['death'] },
  { re: /^after (?:your creatures|an ally|allies|one of your creatures|another ally|a creature) (?:dies?|is killed|are killed)\b[,\s]*/i, trigger: 'after_ally_death', scope: 'ally', tags: ['death'] },
  { re: /^when (?:your creatures|an ally|allies|one of your creatures|another ally|a creature) (?:dies?|is killed|are killed)\b[,\s]*/i, trigger: 'after_ally_death', scope: 'ally', tags: ['death'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|a creature)(?: with (?:a |an )?[A-Z][a-z]+)? (?:is|are) resurrected\b[,\s]*/i, trigger: 'after_resurrect', scope: 'ally', tags: ['resurrection'] },
  { re: /^after being resurrected\b[,\s]*/i, trigger: 'after_resurrect', scope: 'ally', tags: ['resurrection'] },
  { re: /^when (?:this creature|the bearer|it|your creatures|an ally|a creature)(?: with (?:a |an )?[A-Z][a-z]+)? (?:is|are) resurrected\b[,\s]*/i, trigger: 'after_resurrect', scope: 'ally', tags: ['resurrection'] },
  // Status triggers
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies) (?:gains?|receives?|is given) (?:a |an )?buff\b[,\s]*/i, trigger: 'after_buff_gained', scope: 'self', tags: ['status', 'buff'] },
  { re: /^after (?:gaining|receiving) (?:a |an )?buff\b[,\s]*/i, trigger: 'after_buff_gained', scope: 'self', tags: ['status', 'buff'] },
  { re: /^after (?:an enemy|a creature|your creatures|this creature|an ally|the target) (?:is|are|gets?) (?:afflicted|afflict) with\b/i, trigger: 'after_status_applied', scope: 'any', tags: ['status'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies) (?:afflicts?|applies?) (?:a |an )?(?:debuff|status|buff)\b/i, trigger: 'after_status_applied', scope: 'any', tags: ['status'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an enemy) becomes? afflicted\b/i, trigger: 'after_status_applied', scope: 'any', tags: ['status'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies|an enemy) (?:is|are) afflicted with\b/i, trigger: 'after_status_applied', scope: 'any', tags: ['status'] },
  { re: /^when (?:an enemy|a creature|your creatures|this creature|an ally|the target) (?:is|are|gets?) (?:afflicted|afflict) with\b/i, trigger: 'after_status_applied', scope: 'any', tags: ['status'] },
  { re: /^when (?:this creature|the bearer|it|your creatures|an ally|allies|an enemy) (?:is|are) afflicted with\b/i, trigger: 'after_status_applied', scope: 'any', tags: ['status'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|an enemy) (?:gains?|receives?) (?:a |an )?(?:status|debuff)\b/i, trigger: 'after_status_applied', scope: 'any', tags: ['status'] },
  { re: /^after (?:a |an |this creature'?s |an enemy'?s )?(?:status|debuff|buff) (?:is |are )?removed\b[,\s]*/i, trigger: 'after_status_removed', scope: 'any', tags: ['status'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an enemy) removes? (?:a |an )?(?:status|debuff|buff)\b[,\s]*/i, trigger: 'after_status_removed', scope: 'any', tags: ['status'] },
  { re: /^after (?:a |an |this creature'?s |an enemy'?s )?(?:status|debuff|buff) expires\b[,\s]*/i, trigger: 'after_status_expired', scope: 'any', tags: ['status'] },
  { re: /^when (?:a |an |this creature'?s |an enemy'?s )?(?:status|debuff|buff) expires\b[,\s]*/i, trigger: 'after_status_expired', scope: 'any', tags: ['status'] },
  { re: /^after (?:a |an )?(?:status|debuff) (?:effect )?activates\b[,\s]*/i, trigger: 'after_status_effect', scope: 'any', tags: ['status'] },
  { re: /^after (?:Burning|Poisoned|Bleeding|Bomb|Mania)[^,]{0,40}?(?:deals? damage|damages?|ticks?|detonates?)\b[,\s]*/i, trigger: 'after_status_tick', scope: 'any', tags: ['status', 'tick'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an enemy|the target) takes? damage from (?:Burning|Poisoned|Bleeding|Bomb|Mania)\b[,\s]*/i, trigger: 'after_status_tick', scope: 'any', tags: ['status', 'tick'] },
  { re: /^when (?:this creature|the bearer|it|your creatures|an enemy|the target) takes? damage from (?:Burning|Poisoned|Bleeding|Bomb|Mania)\b[,\s]*/i, trigger: 'after_status_tick', scope: 'any', tags: ['status', 'tick'] },
  // Stat triggers
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies|an enemy|enemies) (?:gains?|gained|gained) (?:a |an )?(?:stat|stats)\b[,\s]*/i, trigger: 'after_stat_gain', scope: 'any', tags: ['stats', 'gain'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies) (?:stats? (?:are|is) (?:increased|raised)|(?:gains?|gain|gained) (?:a )?stats?|increase (?:their|its) stats?)\b[,\s]*/i, trigger: 'after_stat_gain', scope: 'any', tags: ['stats', 'gain'] },
  { re: /^after (?:gaining|gains? in) stats?\b[,\s]*/i, trigger: 'after_stat_gain', scope: 'any', tags: ['stats', 'gain'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies|an enemy|enemies) (?:loses?|losing) (?:a |an )?(?:stat|stats)\b[,\s]*/i, trigger: 'after_stat_loss', scope: 'any', tags: ['stats', 'loss'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies|an enemy|enemies) (?:stats? (?:are|is) (?:reduced|lowered)|lose (?:a )?stats?)\b[,\s]*/i, trigger: 'after_stat_loss', scope: 'any', tags: ['stats', 'loss'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies|an enemy|enemies) (?:gains?|loses?) (?:defense|attack|intelligence|speed|health|maximum health)\b[,\s]*/i, trigger: 'after_stat_change', scope: 'any', tags: ['stats'] },
  { re: /^after (?:a |an )?(?:stat|stats) (?:change|changes|is changed)\b[,\s]*/i, trigger: 'after_stat_change', scope: 'any', tags: ['stats'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|an enemy) (?:gains?|receives?) (?:a |an )?trait\b[,\s]*/i, trigger: 'after_trait_gained', scope: 'any', tags: ['trait'] },
  // Minions / timeline / resource
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies) (?:gains?|summons?|receives?) (?:a |an )?(?:minion|[A-Z][A-Za-z']+(?: [A-Z][A-Za-z']+)* minion)\b[,\s]*/i, trigger: 'after_minion_gained', scope: 'self', tags: ['minion'] },
  { re: /^after summoning\b[,\s]*/i, trigger: 'after_summon', scope: 'self', tags: ['minion'] },
  { re: /^after (?:a |an |your |this creature'?s )?minions? (?:attacks?|casts?|acts?|triggers?|heals?|deals? damage)\b[,\s]*/i, trigger: 'after_minion_act', scope: 'self', tags: ['minion'] },
  { re: /^after (?:a |an )?minion (?:is |are )?(?:removed|lost|leaves|departs)\b[,\s]*/i, trigger: 'after_minion_lost', scope: 'any', tags: ['minion'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies) (?:loses?|loses) (?:a |an )?minion\b[,\s]*/i, trigger: 'after_minion_lost', scope: 'any', tags: ['minion'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies|a creature|an enemy) (?:is|are) (?:moved|sent) to the (?:top|bottom) of the Timeline\b[,\s]*/i, trigger: 'after_timeline_move', scope: 'self', tags: ['timeline'] },
  { re: /^after (?:a |an )?(?:timeline) (?:move|change)\b[,\s]*/i, trigger: 'after_timeline_move', scope: 'self', tags: ['timeline'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies) takes? an extra turn\b[,\s]*/i, trigger: 'after_extra_turn', scope: 'self', tags: ['turn'] },
  { re: /^after (?:a |an )?(?:spell )?charges? (?:is|are) spent\b[,\s]*/i, trigger: 'after_charge_spent', scope: 'any', tags: ['charges'] },
  { re: /^after (?:this creature|the bearer|it|your creatures|an ally|allies) (?:spends?|uses?) (?:a |an |one )?(?:charge|charges)\b[,\s]*/i, trigger: 'after_charge_spent', scope: 'any', tags: ['charges'] },
  { re: /^after (?:an? )?effect activates\b[,\s]*/i, trigger: 'after_effect_activates', scope: 'any', tags: ['activation'] },
  { re: /^after (?:this creature'?s|an enemy'?s|a creature'?s) effect activates\b[,\s]*/i, trigger: 'after_effect_activates', scope: 'any', tags: ['activation'] },
];

/** Map a prefix trigger phrase (without masking) for testing/export. */
export function matchTriggerPrefix(text: string): { trigger: TriggerId; end: number; rule: TriggerRule } | null {
  for (const rule of TRIGGER_RULES) {
    const m = rule.re.exec(text);
    if (m) return { trigger: rule.trigger, end: m[0].length, rule };
  }
  return null;
}

export function extractTrigger(draft: ClauseDraft, source: EffectSourceInfo): void {
  const text = draft.workText;
  for (const rule of TRIGGER_RULES) {
    const m = rule.re.exec(text);
    if (!m) continue;
    draft.trigger = rule.trigger;
    draft.explicitTrigger = true;
    for (const tag of rule.tags ?? []) draft.tags.add(tag);
    if (rule.trigger !== 'passive') draft.tags.add(rule.trigger);
    if (rule.scope && rule.scope !== 'self') draft.meta.triggerScope = rule.scope;
    if (rule.meta) Object.assign(draft.meta, rule.meta);
    // Parse inline trigger predicates for conditions (e.g. "an enemy with Vulnerable").
    const pred = m[0];
    const statusConds = conditionsFromNounModifiers(pred);
    for (const c of statusConds) addCondition(draft, c);
    // Special trigger-predicate condition handling.
    if (/afflicted with/i.test(pred) && statusConds.length === 0) {
      const sts = extractStatuses(pred);
      if (sts.length === 1) addCondition(draft, { type: 'targetHasStatus', status: sts[0] });
      else if (sts.length > 1) {
        addCondition(
          draft,
          orCondition(`target afflicted with ${sts.join(' or ')}`, sts.map((s) => ({ type: 'targetHasStatus', status: s }))),
        );
      }
    }
    if (/while (?:it is )?defending or provoking/i.test(text)) {
      addCondition(
        draft,
        orCondition('defending or provoking', [
          { type: 'isDefending', source: 'self' },
          { type: 'isProvoking', source: 'self' },
        ]),
      );
    } else if (/while (?:it is )?defending/i.test(pred)) {
      addCondition(draft, { type: 'isDefending', source: 'self' });
    } else if (/while (?:it is )?provoking/i.test(pred)) {
      addCondition(draft, { type: 'isProvoking', source: 'self' });
    }
    const targetStatus = /(?:against|to) (?:an? )?enem(?:y|ies) with (?:a |an )?(?:debuff)?/i.exec(pred);
    if (targetStatus) {
      const sts = extractStatuses(pred);
      for (const st of sts) addCondition(draft, { type: 'targetHasStatus', status: st });
    }
    const usesTagScope = rule.scope === 'enemy' && /(?:enemy|enemies)/i.test(pred);
    if (usesTagScope) {
      draft.meta.triggerActor = 'enemy';
    }
    maskRange(draft, m.index, m.index + m[0].length, 'trigger');
    return;
  }
  if (/^after an enemy defends? or provokes?\b[,\s]*/i.test(draft.workText)) {
    const m = /^after an enemy defends? or provokes?\b[,\s]*/i.exec(draft.workText)!;
    draft.trigger = 'after_defend';
    draft.explicitTrigger = true;
    draft.meta.alternateTriggers = ['after_provoke'];
    draft.tags.add('defend');
    draft.tags.add('provoke');
    maskRange(draft, 0, m[0].length, 'trigger');
    return;
  }
  // Fallback to curated trigger tags when text did not start with a trigger phrase.
  // Avoid over-applying source-level trigger tags to standalone passive sentences in
  // multi-clause effects (e.g. "This creature's attacks deal 75% more damage." when
  // another clause is the triggered one). Spells default to `activated`.
  if (source.sourceKind === 'spell') {
    const tagTriggers = source.dataTags?.triggers ?? [];
    const nonActivated = tagTriggers.find((t) => t !== 'activated' && t !== 'passive' && t !== 'other' && t !== 'non_combat');
    const t = nonActivated ? normalizeTriggerId(nonActivated) : null;
    if (t && !staticPassiveClause(draft.normText)) {
      draft.trigger = t;
      draft.explicitTrigger = false;
      addAssumption(draft, 'parser.default_timing');
      draft.tags.add(t);
      draft.notes.push(`trigger inferred from tag ${nonActivated}`);
    } else {
      draft.trigger = 'activated';
    }
    return;
  }
  const tagTriggers = source.dataTags?.triggers ?? [];
  const clauseIndex = typeof draft.meta.__clauseIndex === 'number' ? draft.meta.__clauseIndex : 0;
  const continuation = /^(?:If\b|Then\b|Otherwise\b|When\b|After\b|Whenever\b|It\b|They\b|This effect\b|That\b|Each time\b|On\b|Once\b)/i.test(
    draft.normText.trim(),
  );
  if (clauseIndex > 0 && continuation) {
    for (const tag of tagTriggers) {
      if (tag === 'passive' || tag === 'other' || tag === 'non_combat') continue;
      const t = normalizeTriggerId(tag);
      if (t && t !== 'passive') {
        draft.trigger = t;
        draft.explicitTrigger = false;
        addAssumption(draft, 'parser.default_timing');
        draft.tags.add(t);
        draft.notes.push(`trigger inferred from tag ${tag}`);
        break;
      }
    }
  }
}

/** Heuristic: clause is an unconditional static passive statement, not a follow-up triggered sentence. */
function staticPassiveClause(text: string): boolean {
  const t = text.trim();
  if (/^(?:If\b|Then\b|In addition\b|Additionally\b|Otherwise\b|When\b|After\b|Whenever\b|It\b|They\b|Each time\b|On\b|Once\b)/i.test(t)) return false;
  return /\b(?:attacks?|spells?)\s+(?:deal|deals|are|is|have|has|do|does)\b|^(?:This creature|Your creatures|Enemies|All creatures|The bearer)\b/i.test(t);
}

// ---------------------------------------------------------------------------
// Condition parsing
// ---------------------------------------------------------------------------

function statusConditionsFromPhrase(phrase: string, negate = false): EffectCondition[] {
  const out: EffectCondition[] = [];
  const lower = phrase.toLowerCase();
  if (/\ba debuff\b|\bdebuffs?\b/.test(lower) && extractStatuses(phrase).length === 0) {
    out.push({ type: 'statusCount', source: 'target', kind: 'debuff', op: '>=', value: 1 });
    return out;
  }
  if (/\ba buff\b|\bbuffs?\b/.test(lower) && extractStatuses(phrase).length === 0) {
    out.push({ type: 'statusCount', source: 'target', kind: 'buff', op: '>=', value: 1 });
    return out;
  }
  const sts = extractStatuses(phrase);
  if (sts.length === 1) {
    const c: EffectCondition = { type: 'targetHasStatus', status: sts[0] };
    if (negate) (c as { negate?: boolean }).negate = true;
    out.push(c);
  } else if (sts.length > 1) {
    const alts = sts.map((s) => ({ type: 'targetHasStatus' as const, status: s, ...(negate ? { negate: true } : {}) }));
    if (/\bor\b|\beither\b/i.test(phrase) && !/\bboth\b|\band\b/i.test(phrase)) {
      out.push(orCondition(`target has any of ${sts.join(', ')}${negate ? ' (negated)' : ''}`, alts));
    } else {
      for (const a of alts) out.push(a);
    }
  }
  return out;
}

/** Conditions implied by noun modifiers like "enemies with Vulnerable". */
function conditionsFromNounModifiers(text: string): EffectCondition[] {
  const out: EffectCondition[] = [];
  const re =
    /\b(?:enemies|enemy|enemy creatures?|creatures?|targets?|them|those|ally|allies)\s+(?:that\s+|who\s+)?(with|without|have|has|that have|that are|afflicted with|not afflicted with|lacks?)\s+((?:both\s+|either\s+)?[A-Za-z]+(?:[ ,]+(?:and|or)?\s*[A-Za-z]+){0,8})/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    const full = m[0];
    // Skip affliction-action phrases ("afflicts the target with Burning").
    const before = text.slice(Math.max(0, m.index - 28), m.index + full.length);
    if (/afflict|inflict/i.test(before)) continue;
    const key = m[1].toLowerCase();
    if (key.includes('chance')) continue;
    const rest = m[2];
    if (!/[A-Z]/.test(rest) && !/\b(?:buff|debuff|status)/i.test(rest)) continue;
    const negate = /without|not|lacks?/i.test(key);
    const conds = statusConditionsFromPhrase(rest, negate);
    // In phrase, restrict to condition statuses only; if none extracted skip.
    for (const c of conds) out.push(c);
  }
  return out;
}

function sideFromPhrase(phrase: string): EffectSide | undefined {
  const p = phrase.toLowerCase();
  if (/\b(this creature|it|itself|caster|the bearer|bearer)\b/.test(p)) return 'self';
  if (/\b(your creatures|allies|ally|party)\b/.test(p)) return 'ally';
  if (/\b(target|enemy|enemies|attacker)\b/.test(p)) return 'target';
  return undefined;
}

function parseHpPctCondition(phrase: string): EffectCondition | null {
  const p = phrase.toLowerCase();
  const pctMatch = /(?:less than|below|under|more than|above|over|at least|at)\s+(\d+(?:\.\d+)?)%\s*(?:of (?:its|their|the target's|their maximum)?\s*)?(?:health|hp|maximum health)?/i.exec(phrase);
  const exact = /(?:at|with)\s+(\d+(?:\.\d+)?)%\s*(?:health|hp)/i.exec(phrase);
  const num = pctMatch?.[1] ?? exact?.[1];
  if (!num) {
    if (/\bmissing health\b|\bhealth it is missing\b/.test(p)) return null;
    return null;
  }
  let op: '<' | '<=' | '>' | '>=' | '==' = '==';
  if (/less than|below|under/.test(p)) op = '<';
  else if (/more than|above|over/.test(p)) op = '>';
  else if (/at least/.test(p)) op = '>=';
  else if (/at most/.test(p)) op = '<=';
  else if (/at\b|with\b/.test(p)) op = '==';
  let source: EffectSide = 'self';
  if (/\b(target|enemy|enemies)\b/.test(p)) source = 'target';
  else if (/\byour creatures|allies\b/.test(p)) source = 'ally';
  return { type: 'hpPct', source, op, value: Number(num) / 100 };
}

function splitAndConjuncts(text: string): string[] {
  return text.split(/\s*,\s*|\s+and\s+/i).map((x) => x.trim()).filter(Boolean);
}

/** Parse a condition phrase into one or more IR conditions. */
export function parseConditionPhrase(raw: string): EffectCondition[] {
  const phrase = raw.replace(/\s+/g, ' ').trim().replace(/[.?!]+$/, '');
  if (!phrase) return [];
  const out: EffectCondition[] = [];
  const p = phrase.toLowerCase();

  // party composition
  let m = /all (?:the )?(?:creatures|creature) in your (?:party|group) (?:are|is|belong to(?: the)?(?: race)?)\s*([A-Za-z][A-Za-z' -]*?)(?:[,.]|$)/i.exec(phrase);
  if (m && !/same race|same class/i.test(m[1])) {
    const value = m[1].trim();
    const classWord = CLASS_NAMES.find((c) => value.toLowerCase() === c.toLowerCase());
    if (classWord) out.push({ type: 'allClass', klass: classWord });
    else out.push({ type: 'allRace', race: value });
    return out;
  }
  if (/all (?:the )?(?:creatures|creature) in your (?:party|group) are the same (?:race|class|family)/i.test(phrase)) {
    out.push({ type: 'custom', description: phrase });
    return out;
  }
  m = /you (?:only )?have (?:only )?(\d+|one|two|three|four|five|six) living creatures?/i.exec(phrase);
  if (m) {
    const n = numberFromWord(m[1]) ?? 1;
    out.push({ type: 'count', subject: 'livingAllies', op: '==', value: n });
    return out;
  }
  m = /you have (?:at least|at most|more than|less than)?\s*(\d+|one|two|three|four|five|six)\s+(dead|living)?\s*(allies|creatures|enemies|minions|spell gems?|buff|debuff|status|traits?|cards?|artifacts?)/i.exec(phrase);
  if (m) {
    const n = numberFromWord(m[1]) ?? 0;
    const op: '<' | '<=' | '>' | '>=' | '==' = /at least/.test(p) ? '>=' : /at most/.test(p) ? '<=' : /more than/.test(p) ? '>' : /less than/.test(p) ? '<' : '==';
    const noun = m[3].toLowerCase();
    let subject: Extract<EffectCondition, { type: 'count' }>['subject'] = 'livingAllies';
    if (noun.startsWith('dead')) subject = 'deadAllies';
    else if (noun.startsWith('enem')) subject = 'livingEnemies';
    else if (noun.startsWith('minion')) subject = 'minions';
    else if (noun.startsWith('spell gem')) subject = 'gems';
    else if (noun.startsWith('buff')) subject = 'buffs';
    else if (noun.startsWith('debuff') || noun.startsWith('status')) subject = 'debuffs';
    else if (noun.startsWith('trait')) subject = 'traits';
    else if (noun.startsWith('card')) subject = 'cards';
    else if (noun.startsWith('artifact')) subject = 'artifacts';
    else if (noun.startsWith('creature') || noun.startsWith('ally')) subject = m[2]?.toLowerCase() === 'dead' ? 'deadAllies' : 'livingAllies';
    out.push({ type: 'count', subject, op, value: n });
    return out;
  }

  // health thresholds
  if (/\b(?:health|hp)\b/.test(p)) {
    const hp = parseHpPctCondition(phrase);
    if (hp) return [hp];
  }
  if (/missing health/i.test(phrase)) {
    return [{ type: 'custom', description: phrase, params: { stat: 'missingHp' } }];
  }

  // statuses on target / self
  if (/\b(?:afflicted with|has|have|with|without|lacks?|is|are)\b/.test(p) || extractStatuses(phrase).length > 0) {
    const sts = extractStatuses(phrase);
    if (sts.length > 0) {
      const isSelf = /\b(this creature|it has|it is|the bearer|caster|your creatures)\b/.test(p) && !/\b(target|enemy|enemies)\b/.test(p);
      const allySide = /\b(?:they're|they are|they have|they has|your creatures|allies)\b/.test(p) && !/\b(target|enemy|enemies)\b/.test(p);
      const negate = /\b(?:not|without|lacks?|doesn't|does not|isn't|aren't|no longer)\b/.test(p);
      if (sts.length > 1 && /\bor\b|\beither\b/i.test(p)) {
        const alts = sts.map((s) =>
          isSelf || allySide
            ? { type: 'hasStatus' as const, status: s, source: (allySide && !isSelf ? 'ally' : 'self') as 'ally' | 'self', ...(negate ? { negate: true } : {}) }
            : { type: 'targetHasStatus' as const, status: s, ...(negate ? { negate: true } : {}) },
        );
        out.push(orCondition(phrase, alts));
      } else {
        for (const s of sts) {
          if (isSelf || allySide) out.push({ type: 'hasStatus', status: s, source: allySide && !isSelf ? 'ally' : 'self', ...(negate ? { negate: true } : {}) });
          else out.push({ type: 'targetHasStatus', status: s, ...(negate ? { negate: true } : {}) });
        }
      }
      return out;
    }
    if (/\b(?:a |an )?(?:debuff|debuffs)\b/.test(p)) {
      out.push({ type: 'statusCount', source: /\bself\b|\bthis creature\b|\bit has\b/.test(p) ? 'self' : 'target', kind: 'debuff', op: /no |without|lacks?|doesn't|does not/.test(p) ? '==' : '>=', value: /no |without|lacks?|doesn't|does not/.test(p) ? 0 : 1 });
      return out;
    }
    if (/\b(?:a |an )?(?:buff|buffs)\b/.test(p)) {
      out.push({ type: 'statusCount', source: /\bthis creature\b|\bit has\b/.test(p) ? 'self' : 'target', kind: 'buff', op: /no |without|lacks?|doesn't|does not/.test(p) ? '==' : '>=', value: /no |without|lacks?|doesn't|does not/.test(p) ? 0 : 1 });
      return out;
    }
  }

  // action states
  if (/defending or provoking|defend(?:ing)? or provok(?:ing)?/.test(p)) {
    return [
      orCondition('defending or provoking', [
        { type: 'isDefending', source: 'self' },
        { type: 'isProvoking', source: 'self' },
      ]),
    ];
  }
  if (/\b(?:is |are )?defending\b/.test(p)) return [{ type: 'isDefending', source: /\btarget|enemy\b/.test(p) ? 'target' : 'self' }];
  if (/\b(?:is |are )?provoking\b/.test(p)) return [{ type: 'isProvoking', source: /\btarget|enemy\b/.test(p) ? 'target' : 'self' }];
  if (/\b(?:is |are )?dead\b|\bwhile dead\b|\bthey're dead\b|\bthey are dead\b/.test(p)) {
    return [{ type: 'actionState', state: 'dead', source: /\byour creatures|ally|allies|they're|they are|they\b/.test(p) ? 'ally' : 'self' }];
  }
  if (/\b(?:is |are )?alive\b/.test(p)) return [{ type: 'actionState', state: 'alive', source: /\byour creatures|ally\b/.test(p) ? 'ally' : 'self' }];
  if (/\b(?:is |are )?silenced\b/.test(p)) return [{ type: 'actionState', state: 'isSilenced', source: 'self' }];
  if (/\b(?:is |are )?frozen\b/.test(p)) return [{ type: 'actionState', state: 'isFrozen', source: 'self' }];
  if (/\b(?:is |are )?confused\b/.test(p)) return [{ type: 'actionState', state: 'isConfused', source: /\btarget|enemy\b/.test(p) ? 'target' : 'self' }];
  if (/\b(?:is |are )?invisible\b/.test(p)) return [{ type: 'actionState', state: 'isInvisible', source: 'self' }];
  if (/\b(?:is |are )?sleeping\b/.test(p)) return [{ type: 'actionState', state: 'isSleeping', source: 'self' }];
  if (/\b(?:is |are )?scorned\b/.test(p)) return [{ type: 'actionState', state: 'isScorned', source: 'self' }];
  if (/\b(?:has|have) acted\b|\bhas attacked\b/.test(p)) return [{ type: 'actionState', state: 'hasActed', source: sideFromPhrase(p) }];
  if (/\bnot (?:yet )?acted\b|\bhas not acted\b/.test(p)) return [{ type: 'actionState', state: 'hasNotActed', source: sideFromPhrase(p) }];

  if (/\bboss battle\b/i.test(p)) return [{ type: 'actionState', state: 'isBoss', source: 'target', negate: false }];
  if (/\bnot (?:their|its|your) turn|it is not their turn/.test(p)) return [{ type: 'custom', description: phrase, params: { offTurn: true } }];
  if (/\btop (?:half )?of the timeline\b/.test(p)) return [{ type: 'timelinePosition', position: 'top', source: /\btarget|enemy\b/.test(p) ? 'target' : 'self' }];
  if (/\bbottom (?:half )?of the timeline\b/.test(p)) return [{ type: 'timelinePosition', position: 'bottom', source: /\btarget|enemy\b/.test(p) ? 'target' : 'self' }];
  if (/\bfirst in the timeline\b|\bacts? first\b/.test(p)) return [{ type: 'timelinePosition', position: 'first', source: 'self' }];
  if (/\blast in the timeline\b|\bacts? last\b/.test(p)) return [{ type: 'timelinePosition', position: 'last', source: 'self' }];

  // stat comparisons
  m = /(?:this creature'?s|its|their|caster'?s)\s+(attack|intelligence|defense|speed|health)\s+(?:is|are)\s+(?:higher|greater|more)\s+than\s+(?:the target'?s|its|their|the enemy'?s)?\s*(attack|intelligence|defense|speed|health)/i.exec(phrase);
  if (m) {
    const s1 = STAT_WORDS[m[1].toLowerCase()];
    const s2 = STAT_WORDS[m[2].toLowerCase()];
    if (s1 && s2) {
      out.push({ type: 'casterStatCompare', stat: s1, compareTo: s2, against: 'target', op: '>' });
      return out;
    }
  }
  m = /(?:this creature'?s|its|their)\s+(attack|intelligence|defense|speed)\s+(?:is|are)\s+(?:within|not more than|at most)\s+(\d+(?:\.\d+)?)%\s+of\s+(?:each other|its|their)?\s*(attack|intelligence|defense|speed)?/i.exec(phrase);
  if (m) {
    const s1 = STAT_WORDS[m[1].toLowerCase()]!;
    const s2 = m[3] ? STAT_WORDS[m[3].toLowerCase()]! : s1;
    out.push({ type: 'casterStatCompare', stat: s1, compareTo: s2, against: 'self', op: '<=', multiplier: 1 + Number(m[2]) / 100 });
    return out;
  }
  m = /(?:target|enemy)(?:'s)?\s+(attack|intelligence|defense|speed|health)\s+is\s+(higher|lower|greater|less)\s+than\s+(?:the )?(?:target'?s|its|their)?\s*(attack|intelligence|defense|speed|health)?/i.exec(phrase);
  if (m) {
    out.push({ type: 'custom', description: phrase });
    return out;
  }

  // status effect / trigger event conditions
  if (/\bafflicted with a debuff\b|\bhas a debuff\b|\bwith a debuff\b/.test(p)) {
    out.push({ type: 'statusCount', source: 'target', kind: 'debuff', op: '>=', value: 1 });
    return out;
  }
  if (/\bhas (?:a )?trait\b|\bwith the trait\b/.test(p)) {
    const tm = /trait (?:called |named )?["']?([A-Z][A-Za-z' -]+?)["']?(?:[,.]|$)/i.exec(phrase);
    out.push({ type: 'hasTrait', traitName: tm?.[1]?.trim(), source: 'self' });
    return out;
  }
  if (/\b(?:casts?|cast) an? (Chaos|Death|Life|Nature|Sorcery) spell\b/.test(phrase)) {
    const cm = /\b(Chaos|Death|Life|Nature|Sorcery)\b/.exec(phrase);
    out.push({ type: 'custom', description: phrase, params: { spellClass: cm?.[1] } });
    return out;
  }
  if (/\b(?:spell|spells)\b/.test(p) && /\b(?:charged|charges?|sealed|ethereal|permanent)\b/.test(p)) {
    out.push({ type: 'custom', description: phrase });
    return out;
  }
  // Multiple independent conditions joined by "and" (only if each part parses).
  const parts = phrase.split(/\s+and\s+(?=(?:this creature|it |they |the target|target|enemy|enemies|your creatures|allies|health|attack|intelligence|defense|speed|not |no |is |are |has |have ))/i);
  if (parts.length > 1) {
    for (const part of parts) out.push(...parseConditionPhrase(part));
    if (out.length) return out;
  }
  // Generic fallback custom condition is preferable to dropping a real condition.
  out.push({ type: 'custom', description: phrase });
  return out;
}

function conditionSideFromClause(phrase: string): EffectSide {
  const side = sideFromPhrase(phrase);
  if (side) return side;
  if (/\b(?:they|their|they're)\b/.test(phrase.toLowerCase())) return 'ally';
  return 'self';
}

export function extractConditions(draft: ClauseDraft, source: EffectSourceInfo): void {
  // a. Leading conditional prefix, e.g. "If you have at least 3 dead creatures, ..."
  const leadRe = /^\s*(?:If|While|Unless|As long as|When)\s+(.+?),\s*/i;
  let lead = leadRe.exec(draft.workText);
  if (lead && !isRangeMasked(draft, lead.index, lead.index + lead[0].length)) {
    const content = lead[1];
    // Avoid treating a trigger-like "When this creature attacks" prefix as condition;
    // any trigger prefix was already masked before this runs.
    const conds = parseConditionPhrase(content);
    for (const c of conds) addCondition(draft, c);
    maskRange(draft, lead.index, lead.index + lead[0].length, 'condition');
  }

  // b. Embedded / trailing condition phrases: "if ...", "while ...", "unless ...", "as long as ..."
  const re = /(?:(?<!as )\bif\b|\bunless\b|\bwhile\b|\bas long as\b)\s+([^.;,]+?)(?=(?:\s+by\s+\d+(?:\.\d+)?%|[,.;]|$))/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(draft.workText)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (isRangeMasked(draft, start, end)) continue;
    const matchWord = /^(if|unless|while|as long as)$/i.exec(m[0])?.[1]?.toLowerCase();
    const beforeWord = draft.workText.slice(Math.max(0, start - 6), start).toLowerCase();
    if (matchWord === 'if' && /\bas\s+$/.test(beforeWord)) continue;
    const phrase = m[1];
    if (!phrase.trim()) continue;
    const conds = parseConditionPhrase(phrase);
    for (const c of conds) addCondition(draft, c);
    maskRange(draft, start, end, 'condition');
  }

  // c. Noun modifier status conditions, e.g. "enemies with Vulnerable".
  const modRe =
    /\b(?:enemies|enemy|target|targets|creatures?|them|those|allies|ally)\s+(?:with|without|that have|that has|that are|who are|afflicted with|not afflicted with|lacking)\s+((?:both\s+|either\s+)?(?:Burning|Poisoned|Bleeding|Weak|Vulnerable|Berserk|Scorned|Silenced|Frozen|Cursed|Blinded|Blind|Confused|Sleeping|Snared|Stone|Immune|Invisible|Defensive|Agile|Arcane|Barrier|Blighted|Bomb|Feared|Inverted|Leeching|Mania|Mending|Proficient|Protected|Rebirth|Repelling|Savage|Shelled|Splashing|Taunting|Warded)(?:\s*(?:,|and|or)\s*(?:Burning|Poisoned|Bleeding|Weak|Vulnerable|Berserk|Scorned|Silenced|Frozen|Cursed|Blinded|Blind|Confused|Sleeping|Snared|Stone|Immune|Invisible|Defensive|Agile|Arcane|Barrier|Blighted|Bomb|Feared|Inverted|Leeching|Mania|Mending|Proficient|Protected|Rebirth|Repelling|Savage|Shelled|Splashing|Taunting|Warded))*)/gi;
  let nm: RegExpExecArray | null;
  while ((nm = modRe.exec(draft.workText)) !== null) {
    const start = nm.index;
    const end = nm.index + nm[0].length;
    if (isRangeMasked(draft, start, end)) continue;
    const full = nm[0];
    // Do not mistake an action ("afflicts the target with Burning", "attacks enemies with Blind") for a condition.
    const prefix = draft.workText.slice(0, start);
    if (/(?:afflict|inflict|grant|give|apply|bestow|attack|damage|hit|strike|target|heal)\w*\s+(?:(?:the|a|an|each|all|every|random|its|their|your|that|those|adjacent|other)\s+)*$/i.test(prefix.slice(-45))) continue;
    if (/\bwith(?: a)? (?:\d+% )?chance\s*$/i.test(prefix.slice(-30))) continue;
    const negate = /without|not afflicted|lacking/i.test(full);
    const statuses = extractStatuses(nm[1]);
    if (statuses.length === 0) continue;
    if (statuses.length > 1 && /(either|or)\b/i.test(full) && !/\bboth\b|\band\b/i.test(full)) {
      addCondition(
        draft,
        orCondition(full, statuses.map((s) => ({ type: 'targetHasStatus', status: s, ...(negate ? { negate: true } : {}) }))),
      );
    } else {
      for (const st of statuses) addCondition(draft, { type: 'targetHasStatus', status: st, ...(negate ? { negate: true } : {}) });
    }
    // Mask only the modifier phrase ("with Burning"), leaving the subject noun for action parsing.
    const modKeyword = /\b(?:with|without|that\s+have|that\s+has|that\s+are|who\s+are|afflicted\s+with|not\s+afflicted\s+with|lacking)\b/i.exec(full);
    const maskStart = modKeyword ? start + modKeyword.index : start;
    maskRange(draft, maskStart, end, 'condition');
  }

  // d. parenthetical restrictions ("(other than its first turn)") and occurrence limits ("3 times in one turn")
  const parenRestrictionRe = /\((?:other than|except|excluding)[^)]*\)/gi;
  let prm: RegExpExecArray | null;
  while ((prm = parenRestrictionRe.exec(draft.workText)) !== null) {
    if (isRangeMasked(draft, prm.index, prm.index + prm[0].length)) continue;
    addCondition(draft, { type: 'custom', description: prm[0].replace(/[()]/g, '').trim() });
    maskRange(draft, prm.index, prm.index + prm[0].length, 'condition');
  }
  const occurrenceRe = /\b(\d+)\s+times?\s+in\s+(?:one|a single)\s+(turn|battle)\b/gi;
  let orm: RegExpExecArray | null;
  while ((orm = occurrenceRe.exec(draft.workText)) !== null) {
    if (isRangeMasked(draft, orm.index, orm.index + orm[0].length)) continue;
    if (/\b(?:takes? damage|attacked|attacks?)\s*$/i.test(draft.workText.slice(Math.max(0, orm.index - 20), orm.index))) {
      addCondition(draft, { type: 'custom', description: `${orm[1]} times in one ${orm[2]}`, params: { count: Number(orm[1]), period: orm[2].toLowerCase() } });
      maskRange(draft, orm.index, orm.index + orm[0].length, 'condition');
    }
  }
  const onceRe = /\b(?:once|only once|one time) per (turn|battle|creature per turn)\b/gi;
  let om: RegExpExecArray | null;
  while ((om = onceRe.exec(draft.workText)) !== null) {
    if (isRangeMasked(draft, om.index, om.index + om[0].length)) continue;
    addCondition(draft, om[1].toLowerCase() === 'battle' ? { type: 'oncePerBattle' } : { type: 'oncePerTurn' });
    maskRange(draft, om.index, om.index + om[0].length, 'condition');
  }
  const onceAtEnd = /\b(?:once per creature per turn|once per turn|once per battle)\b/gi;
  while ((om = onceAtEnd.exec(draft.workText)) !== null) {
    if (isRangeMasked(draft, om.index, om.index + om[0].length)) continue;
    addCondition(draft, /battle/i.test(om[0]) ? { type: 'oncePerBattle' } : { type: 'oncePerTurn' });
    maskRange(draft, om.index, om.index + om[0].length, 'condition');
  }

  // e. "unless ..." handled above; conditional phrases with "as long as" handled above.

  // f. conditional qualifiers attached to action subjects: "while they're dead", "while defending" etc.
  const whileStateRe = /\bwhile (?:they're|they are|it is|this creature is|your creatures are|the bearer is|defending|provoking|dead|alive)\b[^,.;]*?(?=\s+by\s+\d|\s+and\s+|[.;]|$)/gi;
  let wm: RegExpExecArray | null;
  while ((wm = whileStateRe.exec(draft.workText)) !== null) {
    const start = wm.index;
    const end = wm.index + wm[0].length;
    if (isRangeMasked(draft, start, end)) continue;
    const content = wm[0].replace(/^while\s+/i, '');
    for (const c of parseConditionPhrase(content)) addCondition(draft, c);
    maskRange(draft, start, end, 'condition');
  }

  // f2. "enemies that are defending or provoking" conditions
  const defProvCondRe = /\b(?:that|who)\s+(?:is|are|are currently)\s+(defending|provoking)(?:\s+or\s+(defending|provoking))?\b/gi;
  let dpm: RegExpExecArray | null;
  while ((dpm = defProvCondRe.exec(draft.workText)) !== null) {
    const start = dpm.index;
    const end = dpm.index + dpm[0].length;
    if (isRangeMasked(draft, start, end)) continue;
    const before = draft.workText.slice(Math.max(0, start - 60), start);
    const source = /\b(?:enem|target)/i.test(before) ? 'target' : 'self';
    const words = [dpm[1]!.toLowerCase()];
    if (dpm[2]) words.push(dpm[2].toLowerCase());
    if (words.includes('defending') && words.includes('provoking')) {
      addCondition(
        draft,
        orCondition('defending or provoking', [
          { type: 'isDefending', source },
          { type: 'isProvoking', source },
        ]),
      );
    } else if (words.includes('defending')) addCondition(draft, { type: 'isDefending', source });
    else addCondition(draft, { type: 'isProvoking', source });
    maskRange(draft, start, end, 'condition');
  }

  // g. for each / per unit scaling conditions (mask phrase, record scaling/perStack)
  extractPerUnit(draft);

  // h. conditional phrases introduced by "against ..."/"to ... creatures" are handled in actions.
  void source;
  void conditionSideFromClause;
}

function mapPerUnit(unitText: string): { per: NonNullable<import('../ir').ScalingExpr['per']> | 'custom'; basis?: import('../ir').ScalingExpr['basis']; filter?: import('../ir').ScalingExpr['filter'] } {
  const p = unitText.toLowerCase();
  if (/\bturn/.test(p)) return { per: 'turn', basis: 'count' };
  if (/\bcreature|\bally|\ballies/.test(p)) return { per: 'creature', basis: 'count' };
  if (/\benem/.test(p)) return { per: 'enemy', basis: 'count' };
  if (/\bbuff/.test(p)) return { per: 'buff', basis: 'count' };
  if (/\bdebuff|\bstatus/.test(p)) return { per: 'debuff', basis: 'count' };
  if (/\bminion/.test(p)) return { per: 'minion', basis: 'count' };
  if (/\bspell gem|\bgem/.test(p)) return { per: 'gem', basis: 'count' };
  if (/\btrait/.test(p)) return { per: 'trait', basis: 'count' };
  if (/\bcard/.test(p)) return { per: 'card', basis: 'count' };
  if (/\brank/.test(p)) return { per: 'rank', basis: 'rank' };
  if (/\bstack/.test(p)) return { per: 'stack', basis: 'stacks' };
  return { per: 'custom', basis: 'count' };
}

function extractPerUnit(draft: ClauseDraft): void {
  const re = /\bfor (?:each|every)\s+([^,.;]+?)(?=(?:\s+(?:in|on|of|among|the|they|it|this|your)\b)|[,.;]|$)/gi;
  let m: RegExpExecArray | null;
  const units: string[] = [];
  while ((m = re.exec(draft.workText)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (isRangeMasked(draft, start, end)) continue;
    units.push(m[1].trim());
  }
  // Also handle "for each ..." with longer tails (e.g. "for each buff the enemy has").
  const re2 = /\bfor (?:each|every)\s+([^,.;]+?)(?=(?:[,.;]|$))/gi;
  while ((m = re2.exec(draft.workText)) !== null) {
    const start = m.index;
    const end = m.index + m[0].length;
    if (isRangeMasked(draft, start, end)) continue;
    // Skip if covered by earlier range (approx by checking overlap in ranges only; actions not yet claimed)
    const tail = m[1].trim();
    if (!units.includes(tail)) units.push(tail);
    // Keep only the "for each <unit>" phrase in workText for parsing; tail conditions may be part of it.
    maskRange(draft, start, end, 'condition');
  }
  if (units.length > 0) {
    const first = units[0];
    const mapped = mapPerUnit(first);
    const st = extractStatuses(first);
    const cls = CLASS_NAMES.find((c) => new RegExp(`\\b${c}\\b`, 'i').test(first));
    const maxM = /(?:maximum|max)(?: of)?\s+(\d+)/i.exec(draft.normText);
    draft.scaling = {
      per: mapped.per,
      amount: 1,
      basis: mapped.basis,
      filter: st[0] ? { status: st[0] } : cls ? { klass: cls } : undefined,
      formula: `per ${first}`,
    };
    addCondition(draft, {
      type: 'perStack',
      per: first,
      min: 0,
      max: maxM ? Number(maxM[1]) : undefined,
    });
    draft.meta.perUnit = first;
    addDraftTag(draft, 'scaling');
  }
}

// ---------------------------------------------------------------------------
// Chance extraction
// ---------------------------------------------------------------------------

export interface ChanceRecord {
  value: number;
  start: number;
  end: number;
  unstated?: boolean;
  formula?: string;
}

export function extractChance(draft: ClauseDraft): void {
  // Run after action patterns for action-local chances; this handles remaining
  // clause-level chance phrases.
  const text = draft.workText;
  const records: ChanceRecord[] = [];
  const patterns: Array<{ re: RegExp; unstated?: boolean; formula?: boolean }> = [
    { re: /\b(?:has|have|with)\s+(?:an?\s+)?(\d+(?:\.\d+)?)%\s+chance(?:\s+(?:to|for|of))?/gi },
    { re: /\b(?:an?\s+)?independent\s+(\d+(?:\.\d+)?)%\s+chance(?:\s+(?:to|for|of))?/gi },
    { re: /\b(\d+(?:\.\d+)?)%\s+chance(?:\s+(?:to|for|of))?/gi },
    { re: /\b(?:has|have|with)\s+(?:an?\s+)?chance(?:\s+(?:to|for|of))?/gi, unstated: true },
  ];
  for (const pat of patterns) {
    pat.re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = pat.re.exec(text)) !== null) {
      const start = m.index;
      const end = m.index + m[0].length;
      if (isRangeMasked(draft, start, end)) continue;
      if (draft.actionRanges.some((r) => start < r.end && end > r.start)) continue;
      if (records.some((r) => start < r.end && end > r.start)) continue;
      const value = pat.unstated ? PARSER_DEFAULTS.unstatedChance : Number(m[1]) / 100;
      if (!Number.isFinite(value)) continue;
      records.push({ value, start, end, unstated: pat.unstated });
    }
  }
  // "chance equal to X% of <stat>" formulas
  const formulaRe = /\bchance equal to\s+(\d+(?:\.\d+)?)%\s+of (?:its|their|the target'?s)?\s*([^,.;]+)/gi;
  let fm: RegExpExecArray | null;
  while ((fm = formulaRe.exec(text)) !== null) {
    const start = fm.index;
    const end = fm.index + fm[0].length;
    if (isRangeMasked(draft, start, end)) continue;
    records.push({ value: PARSER_DEFAULTS.unstatedChance, start, end, unstated: true, formula: fm[0] });
  }
  if (records.length === 0) return;
  records.sort((a, b) => a.start - b.start);
  for (const rec of records) {
    if (rec.unstated) addAssumption(draft, rec.formula ? 'parser.unstated_magnitude' : 'parser.unstated_chance');
    if (rec.formula) draft.chanceFormula = rec.formula;
    // Apply to the next action after the chance phrase (or all actions after it
    // if multiple share the same qualifier, e.g. status list).
    const following = draft.actionRanges.filter((ar) => ar.start >= rec.end - 2).sort((a, b) => a.start - b.start);
    if (following.length > 0) {
      // If chance precedes multiple consecutive actions from a single list, apply to all of them.
      for (const ar of following) {
        if (rec.formula) {
          draft.actions[ar.actionIndex].note = `${draft.actions[ar.actionIndex].note ?? ''} ${rec.formula}`.trim();
          addAssumption(draft, 'parser.unstated_chance');
        }
        if (draft.actions[ar.actionIndex].chance == null) {
          draft.actions[ar.actionIndex].chance = rec.value;
        }
      }
    } else if (draft.actionRanges.length > 0) {
      const last = draft.actionRanges[draft.actionRanges.length - 1];
      if (draft.actions[last.actionIndex].chance == null) {
        draft.actions[last.actionIndex].chance = rec.value;
      }
    } else {
      draft.chance = rec.value;
    }
    maskRange(draft, rec.start, rec.end, 'chance');
  }
}

// ---------------------------------------------------------------------------
// Duration / caps
// ---------------------------------------------------------------------------

export function extractDurationAndCaps(draft: ClauseDraft): void {
  const durationRe = /\bfor\s+(\d+)\s+turns?\b/gi;
  let m: RegExpExecArray | null;
  while ((m = durationRe.exec(draft.workText)) !== null) {
    if (isRangeMasked(draft, m.index, m.index + m[0].length)) continue;
    draft.duration = Number(m[1]);
    maskRange(draft, m.index, m.index + m[0].length, 'duration');
  }
  const untilPatterns: Array<{ re: RegExp; dur: EffectDuration }> = [
    { re: /\buntil (?:the target |it |they )?(?:casts? a spell|cast a spell)\b/i, dur: 'until_cast' },
    { re: /\buntil (?:the target |it |they )?(?:takes? an action|acts?)\b/i, dur: 'until_action' },
    { re: /\buntil (?:the target |it |they )?(?:takes? damage|is damaged)\b/i, dur: 'until_damaged' },
    { re: /\buntil (?:the )?barrier (?:is )?depleted\b/i, dur: 'until_depleted' },
    { re: /\buntil (?:it )?detonates?\b/i, dur: 'until_detonated' },
    { re: /\buntil (?:they |it )?(?:break free|breaks free)\b/i, dur: 'until_break' },
    { re: /\buntil (?:they |it )?(?:wake|wakes|thaw|thaws)\b/i, dur: 'until_wake' },
    { re: /\buntil (?:it )?(?:is )?removed\b/i, dur: 'until_removed' },
  ];
  for (const p of untilPatterns) {
    const um = p.re.exec(draft.workText);
    if (um && !isRangeMasked(draft, um.index, um.index + um[0].length)) {
      draft.duration = p.dur;
      maskRange(draft, um.index, um.index + um[0].length, 'duration');
    }
  }
  if (!draft.duration) {
    if (/\bfor the rest of (?:the )?battle\b|\bpermanently\b/i.test(draft.workText)) {
      draft.duration = 'permanent';
    }
  }
  if (draft.duration !== undefined) {
    for (const a of draft.actions) {
      if ((a.type === 'applyStatus' || a.type === 'applyRandomStatus' || a.type === 'grantTrait' || a.type === 'modifyRule') && a.duration == null) {
        a.duration = draft.duration;
      }
      if (a.type === 'applyStatus' && a.turns == null && typeof draft.duration === 'number') {
        a.turns = draft.duration;
      }
    }
  }
  // Caps ("up to N", "maximum of N")
  const caps = [...draft.normText.matchAll(/\b(?:up to|maximum of|max)\s+(?:(\d+|one|two|three|four|five|six|ten)|all (?:six|six enemies))\b/gi)];
  for (const c of caps) {
    const n = numberFromWord(c[1]) ?? (/(\d+)/.exec(c[0]) ? Number(/(\d+)/.exec(c[0])![1]) : /six/i.test(c[0]) ? 6 : undefined);
    if (n != null) {
      draft.meta.cap = Math.max(typeof draft.meta.cap === 'number' ? draft.meta.cap : 0, n);
    }
  }
}

// ---------------------------------------------------------------------------
// Perk rank scaling
// ---------------------------------------------------------------------------

const COUNT_WORD_MAP: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
};

export interface MaxBonusInfo {
  text: string;
  percent?: number;
  count?: number;
}

export function extractMaxBonus(rawText: string): MaxBonusInfo | null {
  const m = /Maximum Bonus:\s*([^.]*)/i.exec(rawText);
  if (!m) return null;
  const body = m[1].trim();
  const pct = /(\d+(?:\.\d+)?)%/.exec(body);
  let count: number | undefined;
  if (/all six/i.test(body)) count = 6;
  else {
    const cm = /(?:^|\s)(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:extra\s+)?(?:buffs?|enemies?|enemy|creatures?|slots?|spell slots?|gems?|times?|additional times?|stack|attacks?|spells?)/i.exec(body);
    if (cm) count = COUNT_WORD_MAP[cm[1].toLowerCase()] ?? Number(cm[1]);
  }
  return { text: body, percent: pct ? Number(pct[1]) / 100 : undefined, count };
}

/**
 * Scale "N% ... per rank" / "N ... per rank" wording to the effective rank,
 * clamping against the printed Maximum Bonus. Mutates working text so regular
 * action patterns observe effective values; original clause text stays verbatim.
 */
export function applyPerkRankScaling(draft: ClauseDraft, rank: number, rawText: string): void {
  let text = draft.workText;
  const maxInfo = extractMaxBonus(rawText);
  let changed = false;
  // Percent values: "1% more damage per rank", "5% chance per rank", "2% of their Maximum Health per rank"
  text = text.replace(/(\d+(?:\.\d+)?)%(\s+[^.;]*?)\bper rank\b/gi, (full, numStr: string, rest: string) => {
    const base = Number(numStr) / 100;
    let value = base * rank;
    if (maxInfo?.percent != null) value = Math.min(value, maxInfo.percent);
    changed = true;
    // Format as percentage with enough precision (avoid 0.30000000004)
    const pct = Math.round(value * 10000) / 100;
    draft.meta.rankScaling = { ...(draft.meta.rankScaling as Record<string, unknown> | undefined), percentPerRank: base, maxPercent: maxInfo?.percent, effectivePercent: value };
    return `${pct}%${rest}`;
  });
  // Count values: "1 random buff per rank", "1 enemy per rank", "2 additional times per rank"
  text = text.replace(/(\d+)(\s+[^.;]*?)\bper rank\b/gi, (full, numStr: string, rest: string) => {
    if (!/\b(?:buff|enem|creature|slot|gem|time|additional|stack|attack|spell|card|trait|minion|turn|penetration)\b/i.test(rest)) return full;
    const base = Number(numStr);
    let value = base * rank;
    if (maxInfo?.count != null) value = Math.min(value, maxInfo.count);
    changed = true;
    draft.meta.rankScaling = { ...(draft.meta.rankScaling as Record<string, unknown> | undefined), countPerRank: base, maxCount: maxInfo?.count, effectiveCount: value };
    return `${value}${rest}`;
  });
  // "per rank" target selection wording ("highest Intelligence per rank", "1 enemy per rank" remaining)
  if (/\bper rank\b/i.test(text)) {
    const m = /(\d+|one|two|three|four|five|six)?\s*enemy per rank/i.exec(text);
    if (m) {
      const base = numberFromWord(m[1]) ?? 1;
      let value = base * rank;
      if (maxInfo?.count != null) value = Math.min(value, maxInfo.count);
      text = text.replace(m[0], `${value} enemies`);
      changed = true;
    }
  }
  if (changed) {
    // Keep trailing "per rank" references out of action parsing; they may still remain in target selection wording.
    text = text.replace(/\s*\bper rank\b/gi, (m, offset) => {
      // Preserve wording when it modifies a target count ("highest Intelligence per rank")
      const around = text.slice(Math.max(0, offset - 40), offset);
      if (/highest|lowest|top|bottom/i.test(around)) return ' (up to rank)';
      return '';
    });
    draft.workText = text;
    addAssumption(draft, 'parser.rank_scaling');
    draft.meta.rank = rank;
    if (maxInfo) draft.meta.maxBonus = maxInfo.text;
    const rs = draft.meta.rankScaling as { percentPerRank?: number; countPerRank?: number; effectivePercent?: number; effectiveCount?: number } | undefined;
    if (rs?.percentPerRank != null) {
      draft.scaling = {
        per: 'rank',
        amount: rs.percentPerRank,
        basis: 'rank',
        formula: `${Math.round(rs.percentPerRank * 1000) / 10}% per rank × rank ${rank}${
          maxInfo?.percent != null ? ` (max ${Math.round(maxInfo.percent * 100)}%)` : ''
        }`,
      };
    } else if (rs?.countPerRank != null) {
      draft.scaling = {
        per: 'rank',
        amount: rs.countPerRank,
        basis: 'rank',
        formula: `${rs.countPerRank} per rank × rank ${rank}${maxInfo?.count != null ? ` (max ${maxInfo.count})` : ''}`,
      };
    }
  }
}

export { createDraft, targetFromPhrase };
export type { TargetSelector, StatusId };
