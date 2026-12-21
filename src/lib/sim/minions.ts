/**
 * Minion registry (all 27 Siralim Ultimate minions from reference data).
 *
 * Definitions are static so the engine can initialize/parse minions without
 * depending on a particular AppData snapshot; runtime names/chance-to-leave are
 * merged with `data.reference.minions` when available.
 */

import { SIM_CONSTANTS } from './assumptions';

export interface MinionDefinition {
  id: string;
  name: string;
  /** Normalized key (lowercase kebab). */
  key: string;
  chanceToLeavePct: number;
  maxStacks: number;
  kind: 'lesserDemon' | 'greaterDemon' | 'standard' | 'special';
  text: string;
  behaviors: string[];
}

const RAW_MINIONS: Array<{ id: string; name: string; text: string; leave: number }> = [
  { id: 'minion:amalgamation', name: 'Amalgamation', text: "After the Amalgamation's master deals damage with an attack or spell, this minion deals damage to a random enemy equal to 5% of its master's highest stat multiplied by the number of minions it has.", leave: 25 },
  { id: 'minion:animated-gem', name: 'Animated Gem', text: "After the Animated Gem's master manually casts a spell, this minion casts one of its master's Spell Gems as well, chosen randomly.", leave: 25 },
  { id: 'minion:animated-weapon', name: 'Animated Weapon', text: "When the Animated Weapon's master attacks, it deals additional damage equal to the highest total stat from all of its Artifact's Stat Slots.", leave: 25 },
  { id: 'minion:asmodeus', name: 'Asmodeus', text: "When Asmodeus' master attacks, it always deals critical damage, cannot be dodged, and damages all other enemies for 50% less damage. This minion is a Greater Demon.", leave: 35 },
  { id: 'minion:beelzebub', name: 'Beelzebub', text: "When Beelzebub's master kills an enemy, it gains a random Greater Demon. This minion is a Greater Demon.", leave: 35 },
  { id: 'minion:belphegor', name: 'Belphegor', text: "When Belphegor's master casts a single-target spell, it targets all the creatures fighting on the target's side. This minion is a Greater Demon.", leave: 35 },
  { id: 'minion:brim-fiends', name: 'Brim Fiends', text: "When this minion's master attacks, it sacrifices each Brim Fiends to increase its damage by 50% per stack. Maximum of 9 stacks. This minion is a Lesser Demon.", leave: 5 },
  { id: 'minion:chaos-satyrs', name: 'Chaos Satyrs', text: "After this minion's master defends or provokes, it sacrifices each Chaos Satyrs to deal damage to enemies equal to 15% of its highest stat per stack. Maximum of 9 stacks. This minion is a Lesser Demon.", leave: 5 },
  { id: 'minion:conquest', name: 'Conquest', text: "After Conquest's master manually casts a spell, it grants all your creatures a random buff.", leave: 25 },
  { id: 'minion:death', name: 'Death', text: "At the start of Death's master's turn, it has a chance to kill the enemy with the lowest health. The chance is increased based on how low the enemy's health is.", leave: 25 },
  { id: 'minion:dire-wolves', name: 'Dire Wolves', text: "After this minion's master attacks, each Dire Wolves deals damage to the target equal to 30% of its speed. Maximum of 5 stacks.", leave: 25 },
  { id: 'minion:doppelganger', name: 'Doppelganger', text: "The Doppelganger's master has a 25% chance to take an extra turn.", leave: 25 },
  { id: 'minion:famine', name: 'Famine', text: "After Famine's master attacks, it decreases the target's Maximum health by an amount equal to 30% of the damage dealt.", leave: 25 },
  { id: 'minion:fire-imps', name: 'Fire Imps', text: "When this minion's master casts a spell, it sacrifices each Fire Imps to increase its potency by 30% per stack. Maximum of 9 stacks. This minion is a Lesser Demon.", leave: 5 },
  { id: 'minion:guardian-of-surathli', name: 'Guardian of Surathli', text: "After the Guardian of Surathli's master is killed, it is resurrected with 100% health and receives a Barrier that absorbs damage equal to 100% of its Health. Then, this minion disappears.", leave: 0 },
  { id: 'minion:illusion', name: 'Illusion', text: "This Illusion's master's post-action effects (on-attack, on-cast, and so on) activate 2 additional times.", leave: 25 },
  { id: 'minion:leviathan', name: 'Leviathan', text: "When Leviathan's master kills an enemy, it gains 5 stacks of each Lesser Demon. This minion is a Greater Demon.", leave: 35 },
  { id: 'minion:lucifer', name: 'Lucifer', text: "At the start of Lucifer's master's turn, it attacks random enemies 3 times. This minion is a Greater Demon.", leave: 35 },
  { id: 'minion:mammon', name: 'Mammon', text: "When Mammon's master takes damage, the damage is reduced by 2% for each stack of each Lesser Demon it has. This minion is a Greater Demon.", leave: 35 },
  { id: 'minion:microbots', name: 'Microbots', text: "At the end of this minion's master's turn, each Microbots deals damage to a random enemy equal to 50% of its intelligence. Maximum of 9 stacks.", leave: 25 },
  { id: 'minion:satanachia', name: 'Satanachia', text: "At the end of Satanachia's master's turn, it casts the last 3 spells creatures cast in the current battle. This minion is a Greater Demon.", leave: 35 },
  { id: 'minion:spiderlings', name: 'Spiderlings', text: "After this minion's master takes damage from an enemy, each of its Spiderlings explode, dealing damage to the enemy equal to 50% of the master's Current health. Maximum of 9 stacks.", leave: 25 },
  { id: 'minion:torun-junior', name: 'Torun Junior', text: 'Torun Junior SHOOTS LASERS AND!@#$.', leave: 0 },
  { id: 'minion:unstable-horror', name: 'Unstable Horror', text: "This minion's master has 5% more stats for each Unstable Horror it has. After this minion's master defends or provokes, it deals damage to all enemies equal to 10% of its master's highest stat for each stack of Unstable Horror it has. Maximum of 9 stacks.", leave: 25 },
  { id: 'minion:war', name: 'War', text: "After War's master is damaged, it deals damage to the enemy equal to 50% of the damage taken.", leave: 25 },
  { id: 'minion:writhelings', name: 'Writhelings', text: "After this minion's master takes damage from an attack or spell, each Writhelings afflicts a random enemy with a random debuff. Maximum of 5 stacks.", leave: 25 },
  { id: 'minion:zombies', name: 'Zombies', text: "At the start of this minion's master's turn, each Zombies deals damage to a random enemy equal to 50% of its attack. Maximum of 9 stacks.", leave: 25 },
];

function minionKey(nameOrId: string): string {
  return nameOrId
    .replace(/^minion:/i, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function maxStacksFromText(text: string): number {
  const m = /Maximum of (\d+) stacks?/i.exec(text);
  if (m) return Math.max(1, Number(m[1]));
  if (/each of its Spiderlings explode/i.test(text)) return 9;
  if (/Maximum of 9 stacks/i.test(text)) return SIM_CONSTANTS.minionStackCapPerType;
  return 1;
}

function behaviorsFromText(text: string): string[] {
  const out: string[] = [];
  if (/after .*master deals damage with an attack or spell/i.test(text)) out.push('afterMasterDamage');
  if (/after .*master manually casts a spell/i.test(text)) out.push('afterManualCast');
  if (/when .*master attacks/i.test(text)) out.push('afterMasterAttack');
  if (/when .*master kills/i.test(text)) out.push('afterMasterKill');
  if (/casts a single-target spell/i.test(text)) out.push('onSingleTargetCast');
  if (/after .*master defends or provokes/i.test(text)) out.push('afterMasterDefendProvoke');
  if (/start of .*master'?s turn/i.test(text)) out.push('startOfMasterTurn');
  if (/end of .*master'?s turn/i.test(text)) out.push('endOfMasterTurn');
  if (/after .*master is damaged|when .*master takes damage|master is damaged/i.test(text)) out.push('afterMasterDamaged');
  if (/after .*master is killed/i.test(text)) out.push('afterMasterKilled');
  if (/chance to take an extra turn/i.test(text)) out.push('extraTurnChance');
  if (/post-action effects.*2 additional times/i.test(text)) out.push('repeatPostAction');
  if (/more stats for each/i.test(text)) out.push('masterStats');
  if (/when .*master casts a spell/i.test(text) && !/manually/i.test(text)) out.push('onMasterCast');
  return out;
}

export const MINION_DEFINITIONS: readonly MinionDefinition[] = Object.freeze(
  RAW_MINIONS.map((m) => {
    const isGreater = /Greater Demon/i.test(m.text);
    const isLesser = /Lesser Demon/i.test(m.text);
    const kind: MinionDefinition['kind'] = isGreater ? 'greaterDemon' : isLesser ? 'lesserDemon' : 'standard';
    return {
      id: m.id,
      name: m.name,
      key: minionKey(m.name),
      chanceToLeavePct: m.leave / 100,
      maxStacks: maxStacksFromText(m.text),
      kind,
      text: m.text,
      behaviors: behaviorsFromText(m.text),
    };
  }),
);

export const MINION_BY_ID: Record<string, MinionDefinition> = Object.fromEntries(MINION_DEFINITIONS.map((m) => [m.id, m]));
export const MINION_BY_KEY: Record<string, MinionDefinition> = Object.fromEntries(MINION_DEFINITIONS.map((m) => [m.key, m]));

export function resolveMinion(nameOrId: string | null | undefined): MinionDefinition | null {
  if (!nameOrId) return null;
  const raw = nameOrId.trim();
  if (!raw) return null;
  if (MINION_BY_ID[raw]) return MINION_BY_ID[raw]!;
  if (MINION_BY_KEY[raw]) return MINION_BY_KEY[raw]!;
  const key = minionKey(raw);
  if (MINION_BY_KEY[key]) return MINION_BY_KEY[key]!;
  // Match by name without punctuation (e.g. "Guardian of Surathli").
  for (const def of MINION_DEFINITIONS) {
    if (def.key === key || minionKey(def.name) === key) return def;
  }
  return null;
}

export interface MinionRuntime {
  id: string;
  key: string;
  name: string;
  stacks: number;
  chanceToLeavePct: number;
  maxStacks: number;
  kind: MinionDefinition['kind'];
  behaviors: string[];
  text: string;
}

export function createMinionRuntime(nameOrId: string, stacks = 1, maxStacksOverride?: number): MinionRuntime | null {
  const def = resolveMinion(nameOrId);
  if (!def) return null;
  const max = maxStacksOverride && maxStacksOverride > 0 ? maxStacksOverride : def.maxStacks;
  return {
    id: def.id,
    key: def.key,
    name: def.name,
    stacks: Math.max(1, Math.min(max, Math.round(stacks))),
    chanceToLeavePct: def.chanceToLeavePct,
    maxStacks: max,
    kind: def.kind,
    behaviors: def.behaviors,
    text: def.text,
  };
}
