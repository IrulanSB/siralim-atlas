/**
 * Canonical trigger registry for the full-coverage effect IR and rebuilt engine.
 *
 * Canonical ids are snake_case and describe the event from the effect owner's
 * perspective unless noted (`after_dodged` = owner dodged; `after_enemy_dodge`
 * = an enemy dodged; `after_attacked` = owner was attacked).
 *
 * Aliases cover legacy data tags (`start_of_battle`, `after_dodge`,
 * `after_damaged`, ...), artifact trigger strings (`Attack`, `Cast`,
 * `Defend`, `Provoke`, `Start of turn`) and common text phrasings.
 */

export const TRIGGER_IDS = [
  'passive',
  'battle_start',
  'wave_start',
  'after_start_of_battle_effects',
  'turn_start',
  'turn_end',
  'before_action',
  'before_attack',
  'before_cast',
  'before_defend',
  'before_provoke',
  'activated',
  'after_action',
  'after_attack',
  'after_attacked',
  'after_attack_damage',
  'after_spell_damage',
  'after_damage_taken',
  'after_damage_dealt',
  'after_dodged',
  'after_enemy_dodge',
  'after_critical',
  'after_crit_received',
  'after_cast',
  'after_spell_cast',
  'after_manual_cast',
  'after_defend',
  'after_provoke',
  'after_heal',
  'after_healed',
  'after_ally_healed',
  'after_kill',
  'after_death',
  'after_ally_death',
  'after_resurrect',
  'after_summon',
  'after_status_applied',
  'after_buff_gained',
  'after_status_tick',
  'after_status_effect',
  'after_status_expired',
  'after_status_removed',
  'after_stat_gain',
  'after_stat_loss',
  'after_stat_change',
  'after_trait_gained',
  'after_minion_act',
  'after_minion_gained',
  'after_minion_lost',
  'after_extra_turn',
  'after_timeline_move',
  'after_charge_spent',
  'after_effect_activates',
  'after_targeted_by_cast',
] as const;

export type TriggerId = (typeof TRIGGER_IDS)[number];

export type TriggerCategory =
  | 'passive'
  | 'battle'
  | 'turn'
  | 'action'
  | 'damage'
  | 'status'
  | 'stat'
  | 'resource'
  | 'death'
  | 'timeline'
  | 'minion';

export type TriggerOwnerPerspective = 'self' | 'ally' | 'enemy' | 'any' | 'global';

export interface TriggerDefinition {
  id: TriggerId;
  label: string;
  category: TriggerCategory;
  /** Short description of when the event fires in the engine loop. */
  timing: string;
  /** Deterministic ordering priority within the same timestamp (higher resolves first). */
  priority: number;
  /** Whose event the trigger observes relative to the effect owner. */
  owner: TriggerOwnerPerspective;
  description: string;
  aliases: string[];
  tags: string[];
  /** Per-turn cap for this event category (wiki: 15 actions per category per turn). */
  perTurnCap?: number;
  /** Per-battle cap for this event (wiki: 10 resurrections per creature per battle). */
  perBattleCap?: number;
  /** Cap on simultaneous/active instances, for non-per-turn limits (e.g. 10 extra traits at once). */
  activeCap?: number;
  /** True when the event only counts if actual Health damage occurred (on-attack trigger rule). */
  requiresHealthDamage?: boolean;
}

const ENTRIES: TriggerDefinition[] = [
  {
    id: 'passive',
    label: 'Passive / static',
    category: 'passive',
    timing: 'Always active while the source exists; evaluated when relevant stats/damage/rules are computed.',
    priority: 0,
    owner: 'any',
    description: 'Static modifier, rule change, immunity or continuous effect with no discrete event.',
    aliases: ['static', 'always', 'continuous', 'non_combat', 'noncombat', 'passive_effect', 'aura'],
    tags: ['passive', 'static'],
  },
  {
    id: 'battle_start',
    label: 'Start of battle',
    category: 'battle',
    timing: 'Before start-of-battle ordering completes; traits, races/classes, gems, statuses/minions, stats.',
    priority: 1000,
    owner: 'global',
    description: 'Fires at the start of a battle, including start-of-battle status/minion/stat effects.',
    aliases: ['start_of_battle', 'start_of_battle_effect', 'battle_start_effect', 'at_start_of_battle', 'start_battle'],
    tags: ['battle', 'start'],
  },
  {
    id: 'wave_start',
    label: 'Start of wave',
    category: 'battle',
    timing: 'When a new enemy wave enters the active encounter.',
    priority: 950,
    owner: 'global',
    description: 'Fires when a wave begins, including the first wave after battle start effects.',
    aliases: ['start_of_wave', 'new_wave', 'wave_start_effect', 'wave_begins'],
    tags: ['battle', 'wave', 'scenario'],
  },
  {
    id: 'after_start_of_battle_effects',
    label: 'After start-of-battle effects',
    category: 'battle',
    timing: 'After traits, races/classes, gems, statuses/minions and start-of-battle stat changes are determined.',
    priority: 900,
    owner: 'global',
    description: 'Fires after the full start-of-battle effect sequence and before the battle formally starts.',
    aliases: ['after_start_of_battle', 'post_start_of_battle', 'after_battle_start_effects'],
    tags: ['battle', 'start'],
  },
  {
    id: 'turn_start',
    label: 'Start of turn',
    category: 'turn',
    timing: 'At the start of the creature\'s turn before status ticks/actions.',
    priority: 800,
    owner: 'self',
    description: 'Fires at the start of the owner\'s turn (status ticks and start-of-turn effects).',
    aliases: ['start_of_turn', 'turn_begins', 'begin_turn', 'on_turn_start'],
    tags: ['turn', 'start'],
  },
  {
    id: 'turn_end',
    label: 'End of turn',
    category: 'turn',
    timing: 'At the end of the creature\'s turn after its action and end-of-turn status effects.',
    priority: 100,
    owner: 'self',
    description: 'Fires at the end of the owner\'s turn (end-of-turn status damage, automatic Defend/Provoke, expiry).',
    aliases: ['end_of_turn', 'turn_ends', 'end_turn', 'on_turn_end'],
    tags: ['turn', 'end'],
  },
  {
    id: 'before_action',
    label: 'Before action',
    category: 'action',
    timing: 'When the creature is about to choose/perform its action (attack, cast, defend, provoke).',
    priority: 750,
    owner: 'self',
    description: 'Fires before the owner performs an action; can prevent, redirect or modify the action.',
    aliases: ['before_act', 'pre_action', 'before_turn_action'],
    tags: ['action', 'before'],
  },
  {
    id: 'before_attack',
    label: 'Before attack',
    category: 'action',
    timing: 'Immediately before an attack action resolves (after target selection, before dodge/crit/damage).',
    priority: 720,
    owner: 'self',
    description: 'Fires before the owner attacks; used for prevention, retargeting or pre-attack modifiers.',
    aliases: ['pre_attack', 'before_attacking', 'about_to_attack'],
    tags: ['action', 'attack', 'before'],
  },
  {
    id: 'before_cast',
    label: 'Before cast',
    category: 'action',
    timing: 'Immediately before a spell cast resolves (after spell/target selection, before charges/damage).',
    priority: 720,
    owner: 'self',
    description: 'Fires before the owner casts a spell; used for prevention, charge changes or cast modifiers.',
    aliases: ['pre_cast', 'before_casting', 'before_spell_cast', 'about_to_cast'],
    tags: ['action', 'cast', 'before'],
  },
  {
    id: 'before_defend',
    label: 'Before defend',
    category: 'action',
    timing: 'Immediately before a Defend action applies its stance.',
    priority: 720,
    owner: 'self',
    description: 'Fires before the owner Defends.',
    aliases: ['pre_defend', 'before_defending'],
    tags: ['action', 'defend', 'before'],
  },
  {
    id: 'before_provoke',
    label: 'Before provoke',
    category: 'action',
    timing: 'Immediately before a Provoke action applies its stance.',
    priority: 720,
    owner: 'self',
    description: 'Fires before the owner Provokes.',
    aliases: ['pre_provoke', 'before_provoking'],
    tags: ['action', 'provoke', 'before'],
  },
  {
    id: 'activated',
    label: 'Spell / ability activated',
    category: 'action',
    timing: 'When a spell, ability or activated effect begins resolving (manual or automatic).',
    priority: 700,
    owner: 'self',
    description: 'Fires when the effect itself is activated; legacy and spell-tag data uses this for cast/use events.',
    aliases: ['activate', 'on_activate', 'spell_activated', 'ability_activated', 'use'],
    tags: ['action', 'spell', 'activation'],
  },
  {
    id: 'after_action',
    label: 'After action',
    category: 'action',
    timing: 'After the creature completes its chosen action (attack, cast, defend, provoke or skip).',
    priority: 650,
    owner: 'self',
    description: 'Fires after the owner completes any action, including actions that deal no health damage.',
    aliases: ['after_act', 'post_action', 'action_complete'],
    tags: ['action', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_attack',
    label: 'After attack',
    category: 'action',
    timing: 'After the owner performs an attack action (legacy "after this creature attacks"; health-damage rule applies for on-attack triggers).',
    priority: 650,
    owner: 'self',
    description: 'Fires after the owner attacks; on-attack effects require actual Health damage unless the text says otherwise.',
    aliases: ['attack', 'after_attacking', 'on_attack', 'after_this_creature_attacks', 'when_attacks', 'after_melee_attack'],
    tags: ['action', 'attack', 'after'],
    perTurnCap: 15,
    requiresHealthDamage: true,
  },
  {
    id: 'after_attacked',
    label: 'After being attacked',
    category: 'damage',
    timing: 'After the owner is targeted by and resolves an enemy attack.',
    priority: 640,
    owner: 'self',
    description: 'Fires after the owner is attacked (hit, dodged or negated); use after_damage_taken when health damage is required.',
    aliases: ['after_being_attacked', 'when_attacked', 'attacked', 'after_enemy_attacks_this_creature'],
    tags: ['damage', 'attack', 'defender'],
    perTurnCap: 15,
  },
  {
    id: 'after_attack_damage',
    label: 'After attack damage',
    category: 'damage',
    timing: 'After the owner\'s attack deals Health damage to a target.',
    priority: 640,
    owner: 'self',
    description: 'Fires after an attack by the owner actually deals Health damage; barrier/shell/dodge do not satisfy it.',
    aliases: ['after_attack_deals_damage', 'after_attack_hits', 'on_attack_hit'],
    tags: ['damage', 'attack', 'trigger'],
    perTurnCap: 15,
    requiresHealthDamage: true,
  },
  {
    id: 'after_spell_damage',
    label: 'After spell damage',
    category: 'damage',
    timing: 'After a spell cast by the owner deals Health damage to one or more targets.',
    priority: 640,
    owner: 'self',
    description: 'Fires after the owner\'s spell actually deals Health damage.',
    aliases: ['after_spell_deals_damage', 'after_cast_damage', 'on_spell_hit'],
    tags: ['damage', 'spell', 'trigger'],
    perTurnCap: 15,
    requiresHealthDamage: true,
  },
  {
    id: 'after_damage_taken',
    label: 'After damage taken',
    category: 'damage',
    timing: 'After the owner takes damage (health, barrier or negation event depending on clause conditions).',
    priority: 640,
    owner: 'self',
    description: 'Fires after the owner takes damage; conditions can require Health damage or a specific damage kind.',
    aliases: ['after_damaged', 'when_damaged', 'after_taking_damage', 'on_damaged', 'damage_taken'],
    tags: ['damage', 'taken'],
    perTurnCap: 15,
  },
  {
    id: 'after_damage_dealt',
    label: 'After damage dealt',
    category: 'damage',
    timing: 'After the owner deals damage with any attack, spell or indirect/triggered source.',
    priority: 640,
    owner: 'self',
    description: 'Fires after the owner deals damage of any kind (use after_attack_damage / after_spell_damage for attack/spell-specific damage).',
    aliases: ['after_deals_damage', 'deals_damage', 'after_dealing_damage', 'on_damage_dealt'],
    tags: ['damage', 'dealt'],
    perTurnCap: 15,
    requiresHealthDamage: true,
  },
  {
    id: 'after_dodged',
    label: 'After owner dodges',
    category: 'damage',
    timing: 'After the owner successfully dodges an incoming attack.',
    priority: 640,
    owner: 'self',
    description: 'Fires when the owner dodges an attack (owner\'s perspective).',
    aliases: ['after_dodge', 'on_dodge', 'when_dodges', 'dodged', 'after_this_creature_dodges', 'after_dodging'],
    tags: ['dodge', 'trigger', 'damage'],
    perTurnCap: 15,
  },
  {
    id: 'after_enemy_dodge',
    label: 'After an enemy dodges',
    category: 'damage',
    timing: 'After an attack by the owner (or owner\'s side) is dodged by an enemy.',
    priority: 640,
    owner: 'enemy',
    description: 'Fires when an enemy dodges (e.g. "After an enemy dodges, afflict it with Burning and Scorned").',
    aliases: ['after_enemy_dodges', 'when_enemy_dodges', 'enemy_dodged', 'after_dodged_by_enemy'],
    tags: ['dodge', 'trigger', 'enemy'],
    perTurnCap: 15,
  },
  {
    id: 'after_critical',
    label: 'After critical hit',
    category: 'damage',
    timing: 'After the owner deals critical damage with an attack or spell.',
    priority: 640,
    owner: 'self',
    description: 'Fires when the owner deals a critical hit.',
    aliases: ['after_crit', 'after_critical_hit', 'after_deals_critical', 'on_critical', 'when_crits', 'after_this_creature_deals_critical_damage'],
    tags: ['crit', 'trigger', 'damage'],
    perTurnCap: 15,
  },
  {
    id: 'after_crit_received',
    label: 'After critical hit received',
    category: 'damage',
    timing: 'After the owner takes critical damage from an enemy attack or spell.',
    priority: 640,
    owner: 'self',
    description: 'Fires when the owner is critically hit.',
    aliases: ['after_being_crit', 'after_takes_critical', 'after_critical_damage_taken', 'on_crit_received', 'crit_received'],
    tags: ['crit', 'trigger', 'defender'],
    perTurnCap: 15,
  },
  {
    id: 'after_cast',
    label: 'After cast',
    category: 'action',
    timing: 'After the owner finishes casting a spell (manual or automatic depending on conditions).',
    priority: 650,
    owner: 'self',
    description: 'Fires after the owner casts a spell.',
    aliases: ['cast', 'after_casting', 'on_cast', 'after_this_creature_casts', 'when_casts'],
    tags: ['action', 'cast', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_spell_cast',
    label: 'After spell cast',
    category: 'action',
    timing: 'After a spell cast by the owner resolves, including additional casts.',
    priority: 650,
    owner: 'self',
    description: 'Spell-specific cast trigger; use after_manual_cast when only manual casts count.',
    aliases: ['after_spell_cast_resolves', 'after_spell_casting', 'spell_cast'],
    tags: ['action', 'spell', 'cast'],
    perTurnCap: 15,
  },
  {
    id: 'after_manual_cast',
    label: 'After manual cast',
    category: 'action',
    timing: 'After the owner manually casts a spell (not automatic/additional casts triggered by other effects).',
    priority: 650,
    owner: 'self',
    description: 'Fires only for manual casts; automatic casts from traits/minions do not count.',
    aliases: ['after_manually_casting', 'after_manual_spell_cast', 'manual_cast', 'on_manual_cast'],
    tags: ['action', 'cast', 'manual'],
    perTurnCap: 15,
  },
  {
    id: 'after_defend',
    label: 'After defend',
    category: 'action',
    timing: 'After the owner performs a Defend action (including automatic Defensive Defend at end of turn).',
    priority: 650,
    owner: 'self',
    description: 'Fires after the owner Defends.',
    aliases: ['defend', 'after_defending', 'on_defend', 'after_this_creature_defends'],
    tags: ['action', 'defend', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_provoke',
    label: 'After provoke',
    category: 'action',
    timing: 'After the owner performs a Provoke action (including automatic Taunting Provoke at end of turn).',
    priority: 650,
    owner: 'self',
    description: 'Fires after the owner Provokes.',
    aliases: ['provoke', 'after_provoking', 'on_provoke', 'after_this_creature_provokes'],
    tags: ['action', 'provoke', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_heal',
    label: 'After heal',
    category: 'action',
    timing: 'After the owner performs a healing effect (spell, trait, Leeching, Mending or other source).',
    priority: 630,
    owner: 'self',
    description: 'Fires after the owner heals a creature (including self-heal).',
    aliases: ['heal', 'after_healing', 'on_heal', 'after_this_creature_heals', 'after_heals'],
    tags: ['healing', 'action', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_healed',
    label: 'After being healed',
    category: 'status',
    timing: 'After the owner receives healing (effective healing or attempted heal depending on clause).',
    priority: 630,
    owner: 'self',
    description: 'Fires after the owner is healed by any source.',
    aliases: ['after_being_healed', 'when_healed', 'healed', 'after_receives_healing', 'after_recovering_health'],
    tags: ['healing', 'recipient', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_ally_healed',
    label: 'After ally healed',
    category: 'action',
    timing: 'After an ally of the owner receives healing.',
    priority: 630,
    owner: 'ally',
    description: 'Fires when one of the owner\'s allies (other than or including self per clause) is healed.',
    aliases: ['after_ally_heals', 'when_ally_healed', 'ally_healed'],
    tags: ['healing', 'ally', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_kill',
    label: 'After kill',
    category: 'death',
    timing: 'After the owner kills an enemy creature (reduces it to 0 Health).',
    priority: 630,
    owner: 'self',
    description: 'Fires when the owner kills a creature.',
    aliases: ['kill', 'after_killing', 'on_kill', 'after_this_creature_kills', 'when_kills'],
    tags: ['death', 'kill', 'after'],
  },
  {
    id: 'after_death',
    label: 'After death',
    category: 'death',
    timing: 'After the owner dies (before resurrection checks or after, depending on clause trigger).',
    priority: 500,
    owner: 'self',
    description: 'Fires when the owner dies.',
    aliases: ['death', 'dies', 'died', 'after_died', 'on_death', 'when_dies', 'after_this_creature_dies'],
    tags: ['death', 'owner', 'after'],
  },
  {
    id: 'after_ally_death',
    label: 'After ally death',
    category: 'death',
    timing: 'After another creature on the owner\'s side dies.',
    priority: 500,
    owner: 'ally',
    description: 'Fires when an ally (excluding or including owner per clause) dies.',
    aliases: ['ally_dies', 'ally_death', 'after_ally_dies', 'when_ally_dies', 'after_creature_dies'],
    tags: ['death', 'ally', 'after'],
  },
  {
    id: 'after_resurrect',
    label: 'After resurrect',
    category: 'death',
    timing: 'After a creature is resurrected and restored to the battlefield.',
    priority: 560,
    owner: 'ally',
    description: 'Fires after the owner, an ally, or (per clause) any creature is resurrected.',
    aliases: ['after_resurrected', 'after_being_resurrected', 'resurrect', 'resurrected', 'on_resurrect', 'after_resurrection'],
    tags: ['resurrection', 'death', 'after'],
    perBattleCap: 10,
  },
  {
    id: 'after_summon',
    label: 'After summon / add minion',
    category: 'minion',
    timing: 'After a creature gains or summons a minion.',
    priority: 630,
    owner: 'self',
    description: 'Fires after a minion is granted or summoned (see after_minion_gained for per-minion triggers).',
    aliases: ['after_summoning', 'on_summon', 'after_minion_summoned', 'summon'],
    tags: ['minion', 'summon', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_status_applied',
    label: 'After status applied / afflicted',
    category: 'status',
    timing: 'After a buff or debuff is successfully applied to a creature.',
    priority: 630,
    owner: 'any',
    description: 'Fires after a status is applied; use conditions/target to distinguish "enemy is afflicted" vs "ally gains a buff".',
    aliases: ['after_afflicted', 'after_status_afflicted', 'status_applied', 'after_afflicting', 'after_receives_status', 'applied_status'],
    tags: ['status', 'apply', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_buff_gained',
    label: 'After buff gained',
    category: 'status',
    timing: 'After a creature gains a buff specifically (not a debuff).',
    priority: 630,
    owner: 'any',
    description: 'Buff-specific application trigger (legacy `after_gains_buff`).',
    aliases: ['after_gains_buff', 'after_gain_buff', 'after_gains_a_buff', 'buff_gained', 'after_buff_applied'],
    tags: ['status', 'buff', 'apply', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_status_tick',
    label: 'After status tick',
    category: 'status',
    timing: 'After a periodic status deals damage or heals at start/end of turn (Burning, Poisoned, Bleeding, Mending, Mania).',
    priority: 600,
    owner: 'any',
    description: 'Fires after a damage-over-time or heal-over-time status ticks.',
    aliases: ['status_tick', 'after_dot_tick', 'after_burning_damage', 'after_poison_damage', 'after_bleeding_damage', 'after_status_damage'],
    tags: ['status', 'tick', 'dot'],
    perTurnCap: 15,
  },
  {
    id: 'after_status_effect',
    label: 'After status effect activates',
    category: 'status',
    timing: 'After a status-specific effect occurs (Bomb detonates, Snared breaks free, Blighted converts healing, etc.).',
    priority: 600,
    owner: 'any',
    description: 'Generic status-effect activation trigger; refine with status conditions in the clause.',
    aliases: ['after_effect_activates', 'after_status_activates', 'status_effect_activates', 'after_status_procs'],
    tags: ['status', 'effect', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_status_expired',
    label: 'After status expired',
    category: 'status',
    timing: 'After a status naturally expires at end of turn/duration.',
    priority: 600,
    owner: 'any',
    description: 'Fires after a status expires naturally (distinct from removal/cleanse).',
    aliases: ['status_expired', 'after_status_expires', 'after_status_expiry', 'after_status_wears_off', 'status_wears_off'],
    tags: ['status', 'expire', 'after'],
  },
  {
    id: 'after_status_removed',
    label: 'After status removed',
    category: 'status',
    timing: 'After a status is removed, cleansed, dispelled, stolen or consumed.',
    priority: 600,
    owner: 'any',
    description: 'Fires after any status removal (including expiry unless the clause specifies otherwise).',
    aliases: ['status_removed', 'after_status_cleansed', 'after_status_dispelled', 'after_status_stolen', 'status_consumed'],
    tags: ['status', 'remove', 'after'],
  },
  {
    id: 'after_stat_gain',
    label: 'After stat gain',
    category: 'stat',
    timing: 'After a creature gains stats (temporary or permanent, including start-of-battle stat increases).',
    priority: 630,
    owner: 'any',
    description: 'Fires after a stat gain resolves (after diminishing returns are applied).',
    aliases: ['stat_gain', 'after_gains_stats', 'after_gaining_stats', 'after_stats_gained', 'after_buff_stats'],
    tags: ['stats', 'gain', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_stat_loss',
    label: 'After stat loss',
    category: 'stat',
    timing: 'After a creature loses stats (reduction, steal or sacrifice).',
    priority: 630,
    owner: 'any',
    description: 'Fires after a stat loss resolves (blocked by Warded/Feared as applicable).',
    aliases: ['stat_loss', 'after_loses_stats', 'after_losing_stats', 'after_stats_lost', 'after_debuff_stats'],
    tags: ['stats', 'loss', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_stat_change',
    label: 'After any stat change',
    category: 'stat',
    timing: 'After either a gain or loss of stats resolves.',
    priority: 625,
    owner: 'any',
    description: 'Generic legacy data tag covering both stat gain and stat loss; parser should refine to gain/loss from text when possible.',
    aliases: ['stat_change', 'after_stats_change', 'after_stat_changed'],
    tags: ['stats', 'change', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_trait_gained',
    label: 'After trait gained',
    category: 'action',
    timing: 'After a creature gains a temporary or granted trait in battle.',
    priority: 630,
    owner: 'any',
    description: 'Fires after a trait is granted in battle; active extra in-battle traits are capped at 10 at a time.',
    aliases: ['after_gains_trait', 'after_gain_trait', 'trait_gained', 'after_trait_granted', 'grant_trait'],
    tags: ['trait', 'grant', 'after'],
    activeCap: 10,
  },
  {
    id: 'after_minion_act',
    label: 'After minion acts',
    category: 'minion',
    timing: 'After a minion belonging to the owner of this effect performs its action/trigger.',
    priority: 630,
    owner: 'self',
    description: 'Fires after the owner\'s minion attacks, casts, heals or deals damage.',
    aliases: ['minion_act', 'after_minion_acts', 'after_minion_attacks', 'after_minion_casts', 'minion_triggered'],
    tags: ['minion', 'act', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_minion_gained',
    label: 'After minion gained',
    category: 'minion',
    timing: 'After a creature gains a minion (any stack increment).',
    priority: 630,
    owner: 'any',
    description: 'Fires after a minion is gained (legacy `after_minion_gained`).',
    aliases: ['after_gains_minion', 'after_gain_minion', 'minion_gained', 'after_minion_added'],
    tags: ['minion', 'gain', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_minion_lost',
    label: 'After minion lost',
    category: 'minion',
    timing: 'After a creature loses a minion or a minion leaves/departs.',
    priority: 630,
    owner: 'any',
    description: 'Fires after a minion is removed, sacrificed or leaves (legacy `after_minion_lost`).',
    aliases: ['after_loses_minion', 'after_lose_minion', 'minion_lost', 'after_minion_removed', 'after_minion_departs'],
    tags: ['minion', 'loss', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_extra_turn',
    label: 'After extra turn / action',
    category: 'turn',
    timing: 'After an extra turn or extra action granted to a creature finishes resolving.',
    priority: 600,
    owner: 'any',
    description: 'Fires after an extra turn/action effect completes (subject to action limits).',
    aliases: ['extra_turn', 'after_extra_action', 'after_additional_turn', 'after_extra_attack'],
    tags: ['turn', 'extra', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_timeline_move',
    label: 'After timeline move',
    category: 'timeline',
    timing: 'After a creature is moved to the top, bottom or another position on the Timeline.',
    priority: 630,
    owner: 'self',
    description: 'Fires after the owner (or target per clause) is moved on the Timeline.',
    aliases: ['after_moved_on_timeline', 'after_moved_to_top', 'after_moved_to_bottom', 'timeline_move', 'after_timeline_moved'],
    tags: ['timeline', 'move', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_charge_spent',
    label: 'After charge spent',
    category: 'resource',
    timing: 'After a Spell Gem consumes one or more charges.',
    priority: 630,
    owner: 'any',
    description: 'Fires after charges are spent (charges prevented by Arcane do not count as spent).',
    aliases: ['charge_spent', 'after_spell_charge_spent', 'after_charges_spent', 'charge_consumed'],
    tags: ['charges', 'spell', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_effect_activates',
    label: 'After effect activates',
    category: 'action',
    timing: 'After a named trait, perk, card or spell effect activates its special behavior.',
    priority: 630,
    owner: 'any',
    description: 'Generic effect-activation trigger (legacy `after_effect_activates`).',
    aliases: ['effect_activates', 'after_effect_activated', 'effect_triggered', 'after_special_effect'],
    tags: ['effect', 'activation', 'after'],
    perTurnCap: 15,
  },
  {
    id: 'after_targeted_by_cast',
    label: 'After targeted by cast',
    category: 'action',
    timing: 'After a creature is targeted by (or affected by) another creature\'s spell cast.',
    priority: 640,
    owner: 'self',
    description: 'Fires after the owner is affected by an enemy/ally spell cast (legacy `after_targeted_by_cast`).',
    aliases: ['after_targeted_by_spell', 'after_affected_by_spell', 'after_enemy_cast_on_this', 'targeted_by_cast'],
    tags: ['action', 'spell', 'target', 'after'],
    perTurnCap: 15,
  },
];

export const TRIGGER_REGISTRY: Readonly<Record<TriggerId, TriggerDefinition>> = Object.freeze(
  ENTRIES.reduce<Record<TriggerId, TriggerDefinition>>((acc, entry) => {
    acc[entry.id] = Object.freeze({
      ...entry,
      aliases: [...entry.aliases],
      tags: [...entry.tags],
    });
    return acc;
  }, {} as Record<TriggerId, TriggerDefinition>),
);

export const TRIGGER_LIST: readonly TriggerDefinition[] = Object.freeze(TRIGGER_IDS.map((id) => TRIGGER_REGISTRY[id]));

function slugTrigger(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .trim()
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** All normalized trigger aliases (canonical ids + metadata aliases + common parser phrasing). */
export const TRIGGER_ALIASES: Readonly<Record<string, TriggerId>> = (() => {
  const map: Record<string, TriggerId> = {};
  const register = (alias: string, id: TriggerId) => {
    const key = slugTrigger(alias);
    if (key && !(key in map)) map[key] = id;
  };
  for (const id of TRIGGER_IDS) register(id, id);
  for (const entry of TRIGGER_LIST) {
    for (const alias of entry.aliases) register(alias, entry.id);
  }
  // Extra natural-language / artifact-string aliases.
  const extra: Array<[string, TriggerId]> = [
    ['start of turn', 'turn_start'],
    ['end of turn', 'turn_end'],
    ['start of battle', 'battle_start'],
    ['start of wave', 'wave_start'],
    ['after this creature attacks', 'after_attack'],
    ['after this creature is attacked', 'after_attacked'],
    ['after this creature attacks or casts', 'after_action'],
    ['after attacks', 'after_attack'],
    ['after casts', 'after_cast'],
    ['after defending', 'after_defend'],
    ['after provoking', 'after_provoke'],
    ['after attacking', 'after_attack'],
    ['when this creature attacks', 'after_attack'],
    ['when this creature is attacked', 'after_attacked'],
    ['when this creature attacks or casts', 'after_action'],
    ['when this creature casts', 'after_cast'],
    ['when this creature defends', 'after_defend'],
    ['when this creature provokes', 'after_provoke'],
    ['when this creature is healed', 'after_healed'],
    ['when this creature heals', 'after_heal'],
    ['when this creature dies', 'after_death'],
    ['when this creature kills', 'after_kill'],
    ['when an enemy dies', 'after_kill'],
    ['when an enemy is killed', 'after_kill'],
    ['when an enemy dodges', 'after_enemy_dodge'],
    ['after an enemy dodges', 'after_enemy_dodge'],
    ['when this creature dodges', 'after_dodged'],
    ['after dodging', 'after_dodged'],
    ['after taking damage', 'after_damage_taken'],
    ['when this creature takes damage', 'after_damage_taken'],
    ['after dealing damage', 'after_damage_dealt'],
    ['when this creature deals damage', 'after_damage_dealt'],
    ['when this creature deals damage with an attack', 'after_attack_damage'],
    ['after this creature deals damage with an attack', 'after_attack_damage'],
    ['when this creature deals damage with a spell', 'after_spell_damage'],
    ['after this creature deals damage with a spell', 'after_spell_damage'],
    ['after being attacked', 'after_attacked'],
    ['after being healed', 'after_healed'],
    ['after gaining a buff', 'after_buff_gained'],
    ['after gaining stats', 'after_stat_gain'],
    ['after losing stats', 'after_stat_loss'],
    ['after being resurrected', 'after_resurrect'],
    ['after being moved to the top of the timeline', 'after_timeline_move'],
    ['after being moved to the bottom of the timeline', 'after_timeline_move'],
    ['when this creature is moved to the top of the timeline', 'after_timeline_move'],
    ['when this creature is moved to the bottom of the timeline', 'after_timeline_move'],
    ['after start of battle effects are determined', 'after_start_of_battle_effects'],
    ['after start of battle', 'after_start_of_battle_effects'],
    ['passive effect', 'passive'],
    ['other', 'passive'],
  ];
  for (const [alias, id] of extra) register(alias, id);
  return Object.freeze(map);
})();

/** Normalize a trigger id, legacy data tag, artifact trigger string or short phrase to a canonical TriggerId. */
export function normalizeTriggerId(input: string | null | undefined): TriggerId | null {
  if (!input) return null;
  const key = slugTrigger(input);
  if (!key) return null;
  return TRIGGER_ALIASES[key] ?? null;
}

/** Look up trigger metadata by canonical id or alias; returns null when unknown. */
export function getTriggerDefinition(id: string | null | undefined): TriggerDefinition | null {
  const canonical = normalizeTriggerId(id);
  return canonical ? TRIGGER_REGISTRY[canonical] : null;
}

/** True when the input resolves to a registered canonical trigger id. */
export function isTriggerId(input: string | null | undefined): input is TriggerId {
  return normalizeTriggerId(input) !== null;
}

/** List trigger ids whose per-turn or per-battle caps apply to a given action category tag. */
export function triggerIdsByTag(tag: string): TriggerId[] {
  const needle = tag.toLowerCase();
  return TRIGGER_IDS.filter((id) => {
    const def = TRIGGER_REGISTRY[id];
    return def.tags.some((t) => t.toLowerCase() === needle) || def.category === needle;
  });
}
