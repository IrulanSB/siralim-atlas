/**
 * Shared parser types/helpers for clause drafts, assumed tiers and action
 * ranges. Every parser module mutates a `ClauseDraft` and records consumed
 * normalized-text ranges so residual wording is detected honestly.
 */

import {
  stableClauseId,
  type CoverageTier,
  type DoNothingAction,
  type EffectAction,
  type EffectClause,
  type EffectCondition,
  type EffectDuration,
  type EffectIR,
  type EffectSourceKind,
  type ScalingExpr,
  type TargetSelector,
} from '../ir';
import type { TriggerId } from '../triggerRegistry';
import { missingAssumptionIds } from '../assumptionRegistry';

export interface EffectSourceInfo {
  sourceKind: EffectSourceKind;
  sourceId: string;
  name: string;
  rawText: string;
  /** Curated data tags: triggers/verbs/targets/statusInteractions/conditions/... */
  dataTags?: Record<string, string[]>;
  /** Text labels that help classification (spell class, card family, relic god...). */
  spellClass?: string;
  charges?: number | null;
  rank?: number;
  maxRank?: number;
  tier?: number;
  slotLabel?: string;
  /** Extra metadata merged into IR meta. */
  meta?: Record<string, unknown>;
}

export interface RangeMark {
  start: number;
  end: number;
  kind: 'trigger' | 'condition' | 'chance' | 'action' | 'meta' | 'duration' | 'target';
}

export interface ClauseDraft {
  /** Normalized clause text used for matching (same length as working text). */
  normText: string;
  /** Working text with structural phrases masked to spaces (same offsets). */
  workText: string;
  /** Verbatim original text slice. */
  rawText: string;
  span: { start: number; end: number };
  trigger: TriggerId;
  explicitTrigger: boolean;
  conditions: EffectCondition[];
  chance?: number;
  /** Dynamic chance formula that cannot be represented as a number yet. */
  chanceFormula?: string;
  target?: TargetSelector;
  actions: EffectAction[];
  actionRanges: Array<{ start: number; end: number; actionIndex: number }>;
  duration?: EffectDuration;
  stacks?: number;
  scaling?: ScalingExpr;
  tier?: CoverageTier;
  assumptions: Set<string>;
  tags: Set<string>;
  notes: string[];
  unmodeledReason?: string;
  utility?: DoNothingAction['utility'];
  meta: Record<string, unknown>;
  ranges: RangeMark[];
  /** Set true when the parser recognized meaningful content not mapped. */
  residual: boolean;
}

export function createDraft(params: {
  normText: string;
  rawText: string;
  span: { start: number; end: number };
  trigger?: TriggerId;
}): ClauseDraft {
  return {
    normText: params.normText,
    workText: params.normText,
    rawText: params.rawText,
    span: params.span,
    trigger: params.trigger ?? 'passive',
    explicitTrigger: params.trigger !== undefined && params.trigger !== 'passive',
    conditions: [],
    actions: [],
    actionRanges: [],
    assumptions: new Set(),
    tags: new Set(),
    notes: [],
    meta: {},
    ranges: [],
    residual: false,
  };
}

/** Mask a range of workText with spaces so later regexes ignore it. */
export function maskRange(draft: ClauseDraft, start: number, end: number, kind: RangeMark['kind']): void {
  if (start < 0) start = 0;
  if (end > draft.workText.length) end = draft.workText.length;
  if (end <= start) return;
  draft.ranges.push({ start, end, kind });
  const masked = ' '.repeat(end - start);
  draft.workText = draft.workText.slice(0, start) + masked + draft.workText.slice(end);
}

export function isRangeMasked(draft: ClauseDraft, start: number, end: number): boolean {
  return draft.ranges.some((r) => r.kind !== 'action' && start < r.end && end > r.start);
}

export function overlapsActionRange(draft: ClauseDraft, start: number, end: number): boolean {
  return draft.actionRanges.some((r) => start < r.end && end > r.start);
}

export const isActionRangeOverlap = overlapsActionRange;

export function addAssumption(draft: ClauseDraft, id: string): void {
  if (id) draft.assumptions.add(id);
}

export function addDraftTag(draft: ClauseDraft, ...tags: string[]): void {
  for (const tag of tags) {
    if (tag) draft.tags.add(tag);
  }
}

export function addCondition(draft: ClauseDraft, condition: EffectCondition): void {
  // Dedupe identical JSON conditions.
  const key = JSON.stringify(condition);
  if (draft.conditions.some((c) => JSON.stringify(c) === key)) return;
  draft.conditions.push(condition);
}

export function addAction(
  draft: ClauseDraft,
  action: EffectAction,
  range?: { start: number; end: number },
): number {
  // Avoid exact duplicate actions from overlapping patterns.
  const key = JSON.stringify(action);
  const existing = draft.actions.findIndex((a) => JSON.stringify(a) === key);
  if (existing >= 0) return existing;
  const index = draft.actions.length;
  draft.actions.push(action);
  if (range) draft.actionRanges.push({ ...range, actionIndex: index });
  return index;
}

export function markResidual(draft: ClauseDraft, reason: string): void {
  draft.residual = true;
  if (!draft.notes.includes(reason)) draft.notes.push(reason);
}

/** Convert a clause draft into a final EffectClause, enforcing tier/assumption honesty. */
export function finalizeClause(
  source: EffectSourceInfo,
  draft: ClauseDraft,
  index: number,
  fallbackTier: CoverageTier = 'unmodeled',
): EffectClause {
  const id = stableClauseId(source.sourceId, index);
  const hasExecutable = draft.actions.some((a) => a.type !== 'doNothing');
  let tier: CoverageTier = draft.tier ?? (hasExecutable ? 'approx' : 'unmodeled');
  if (!hasExecutable) {
    tier = 'unmodeled';
    if (!draft.unmodeledReason) draft.unmodeledReason = draft.residual ? 'unparsed effect text' : 'utility/no-op';
  }
  if (draft.unmodeledReason && !hasExecutable) tier = 'unmodeled';
  if (tier === 'exact' && draft.assumptions.size > 0) tier = 'approx';
  let assumptionIds = [...draft.assumptions].filter((id) => missingAssumptionIds([id]).length === 0);
  if (tier === 'approx' && assumptionIds.length === 0) {
    draft.assumptions.add('parser.partial_text');
    assumptionIds = [...draft.assumptions];
  }
  if (tier === 'exact' && assumptionIds.length > 0) tier = 'approx';
  if (tier === 'unmodeled') assumptionIds = assumptionIds.filter((id) => id !== 'parser.coverage_tiers');
  // fallbackTier is only advisory; utility/no-action clauses are always unmodeled.
  void fallbackTier;

  const actions: EffectAction[] = draft.actions.length
    ? draft.actions
    : [
        {
          type: 'doNothing',
          reason: draft.unmodeledReason ?? 'utility/no-op',
          utility: draft.utility ?? 'other',
        },
      ];

  // Internal draft bookkeeping keys (e.g. __clauseIndex) are stripped from clause meta.
  const publicMeta: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(draft.meta)) {
    if (!k.startsWith('__')) publicMeta[k] = v;
  }

  return {
    id,
    text: draft.rawText,
    span: draft.span,
    trigger: draft.trigger,
    conditions: draft.conditions,
    chance: draft.chance,
    target: draft.target ?? { kind: 'self' },
    actions,
    duration: draft.duration,
    stacks: draft.stacks,
    scaling: draft.scaling,
    tier,
    assumptionIds,
    unmodeledReason: tier === 'unmodeled' ? draft.unmodeledReason ?? 'utility/no-op' : undefined,
    tags: [...draft.tags],
    note: draft.notes.length ? draft.notes.join(' ') : undefined,
    meta: Object.keys(publicMeta).length ? publicMeta : undefined,
  };
}

export function titleCase(text: string): string {
  return text.replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/** Compact readable summary of an action for coverage/rules strings. */
export function actionSummary(action: EffectAction): string {
  switch (action.type) {
    case 'applyStatus':
      return `apply ${action.status}${action.chance != null ? ` (${Math.round(action.chance * 100)}%)` : ''}`;
    case 'applyRandomStatus':
      return `apply random ${action.pool}${action.count ? ` x${action.count}` : ''}`;
    case 'removeStatus':
      return `${action.mode} ${action.kind ?? 'status'}`;
    case 'dealDamage':
      return `deal ${action.damageKind} damage${
        action.amount.value && action.amount.value !== 1 ? ` x${action.amount.value}` : ''
      }`;
    case 'heal':
      return `heal (${action.amount.scaling}${action.amount.value !== 1 ? ` x${action.amount.value}` : ''})`;
    case 'modifyStats':
      return `${action.operation} ${action.stats?.join('/') ?? 'stats'}${
        action.amount != null ? ` ${action.mode === 'percent' ? `${Math.round(action.amount * 100)}%` : action.amount}` : ''
      }`;
    case 'grantBarrier':
      return 'grant Barrier';
    case 'gainShield':
      return `gain shield${action.negates ? ` vs ${action.negates}` : ''}`;
    case 'negate':
      return `negate ${action.what}`;
    case 'avoidDamage':
      return `avoid ${action.kind} damage`;
    case 'preventDamage':
      return `prevent ${action.damageKind ?? ''} damage`.trim();
    case 'resurrect':
      return `resurrect${action.hpPct != null ? ` at ${Math.round(action.hpPct * 100)}% HP` : ''}`;
    case 'kill':
      return 'kill';
    case 'summonMinion':
      return `summon ${action.minionName ?? 'minion'}`;
    case 'addMinionStack':
      return `add ${action.minionName ?? 'minion'} stack`;
    case 'removeMinion':
      return `remove ${action.minionName ?? 'minion'}`;
    case 'extraAttack':
      return `+${action.count ?? 1} extra attack${(action.count ?? 1) === 1 ? '' : 's'}`;
    case 'extraCast':
      return `+${action.count ?? 1} extra cast${(action.count ?? 1) === 1 ? '' : 's'}`;
    case 'extraTurn':
      return `+${action.count ?? 1} extra turn${(action.count ?? 1) === 1 ? '' : 's'}`;
    case 'attack':
      return `attack${action.hits && action.hits > 1 ? ` x${action.hits}` : ''}${
        action.multiplier && action.multiplier !== 1 ? ` (${Math.round(action.multiplier * 100)}%)` : ''
      }`;
    case 'castSpell':
      return `cast ${action.spellName ?? (action.spellClass ? `${action.spellClass} spell` : 'spell')}`;
    case 'defend':
      return 'defend';
    case 'provoke':
      return 'provoke';
    case 'moveTimeline':
      return `move to ${action.to}`;
    case 'modifyCharges':
      return `${action.mode} charge${action.amount != null ? ` ${action.amount}` : ''}`;
    case 'grantTrait':
      return `grant trait${action.traitName ? ` ${action.traitName}` : ''}`;
    case 'grantAbility':
      return `grant ${action.ability}${action.abilityName ? ` ${action.abilityName}` : ''}`;
    case 'copyBuff':
      return `${action.mode} buff`;
    case 'redirectTarget':
      return 'redirect target';
    case 'reflectDamage':
      return `reflect ${Math.round(action.fraction * 100)}% damage`;
    case 'modifyRule':
      return `modify ${action.rule}${action.value != null ? ` ${action.value}` : ''}`;
    case 'modifyDodge':
      return `dodge ${action.mode} ${action.value}`;
    case 'modifyCrit':
      return `crit ${action.stat} ${action.mode} ${action.value}`;
    case 'doNothing':
      return `unmodeled: ${action.reason}`;
    default:
      return (action as { type: string }).type;
  }
}

export function irSourceMeta(source: EffectSourceInfo): EffectIR['meta'] {
  return { ...(source.dataTags ? { dataTags: source.dataTags } : {}), ...(source.meta ?? {}) };
}

export function draftTriggerDefaults(draft: ClauseDraft): void {
  // placeholder for future trigger post-processing
  void draft;
}
