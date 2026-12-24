/**
 * Reusable spell filter facets, sort comparators and recommendation helpers.
 * Shared by the generic Picker config, Codex spell tab, EncounterBuilder spell
 * chooser and CandidatePoolModal required/banned spell search.
 */
import type { Spell } from './types';
import {
  SPELL_DAMAGE_TIER_KEYS,
  SPELL_ROLE_IDS,
  SPELL_ROLE_LABELS,
  SPELL_SOURCE_KINDS_ORDER,
  SPELL_SOURCE_KIND_LABELS,
  spellFacts,
  type ChargesBand,
  type SpellDamageTierKey,
  type SpellFacts,
  type SpellRoleId,
} from './sim/effectTaxonomy';

export type SpellFacetGroupId = 'role' | 'targeting' | 'coverage' | 'source' | 'charges' | 'other';

export interface SpellFacetOptionDef {
  id: string;
  label: string;
  title?: string;
  match: (facts: SpellFacts) => boolean;
}

export interface SpellFacetGroupDef {
  id: SpellFacetGroupId;
  label: string;
  options: SpellFacetOptionDef[];
}

export type SpellFacetSelection = Partial<Record<SpellFacetGroupId, string[]>>;

const ROLE_MATCHERS: Record<SpellRoleId, (facts: SpellFacts) => boolean> = {
  damage: (f) => f.concepts.damage,
  aoe: (f) => f.concepts.aoe,
  heal: (f) => f.concepts['ally-heal'] || f.concepts['harmful-heal'],
  buff: (f) => f.concepts.buff,
  debuff: (f) => f.concepts.debuff,
  control: (f) => f.concepts.control,
  barrier: (f) => f.concepts.barrier,
  cleanse: (f) => f.concepts.cleanse,
  dispel: (f) => f.concepts.dispel,
  resurrect: (f) => f.concepts.resurrect,
  stats: (f) => f.concepts['stat-buff'] || f.concepts['stat-debuff'] || f.concepts['stat-steal'],
  minions: (f) => f.concepts.minions,
  timeline: (f) => f.concepts.timeline,
  'extra-action': (f) => f.concepts['extra-action'],
  charges: (f) => f.concepts.charges,
  arcane: (f) => f.concepts.arcane,
  kill: (f) => f.concepts.kill,
};

/** Role options in the canonical picker/Codex order. */
export const SPELL_ROLE_OPTIONS: SpellFacetOptionDef[] = SPELL_ROLE_IDS.map((id) => ({
  id,
  label: SPELL_ROLE_LABELS[id],
  match: ROLE_MATCHERS[id],
}));

export const SPELL_TARGETING_OPTIONS: SpellFacetOptionDef[] = [
  { id: 'all-enemies', label: 'All enemies', match: (f) => f.targeting.allEnemies },
  { id: 'all-allies', label: 'All allies', match: (f) => f.targeting.allAllies },
  { id: 'self', label: 'Self', match: (f) => f.targeting.self },
  { id: 'random-enemy', label: 'Random enemy', match: (f) => f.targeting.randomEnemy },
  { id: 'random-ally', label: 'Random ally', match: (f) => f.targeting.randomAlly },
  { id: 'dead-ally', label: 'Dead ally / revive', match: (f) => f.targeting.deadAlly },
];

export const SPELL_COVERAGE_OPTIONS: SpellFacetOptionDef[] = [
  { id: 'exact', label: 'Exact', title: 'Every clause is executed exactly (no assumptions)', match: (f) => f.coverage.tier === 'exact' },
  { id: 'approx', label: 'Approx', title: 'Modeled with explicit assumptions', match: (f) => f.coverage.tier === 'approx' },
  { id: 'unmodeled', label: 'Unmodeled', title: 'Has unmodeled clauses or is not executed', match: (f) => f.coverage.hasUnmodeled || f.coverage.tier === 'unmodeled' },
];

export const SPELL_SOURCE_OPTIONS: SpellFacetOptionDef[] = SPELL_SOURCE_KINDS_ORDER.map((id) => ({
  id,
  label: SPELL_SOURCE_KIND_LABELS[id] ?? id,
  match: (f) => f.sourceKinds.includes(id),
}));

export const SPELL_CHARGES_OPTIONS: SpellFacetOptionDef[] = [
  { id: 'low', label: 'Low (≤5)', title: '5 or fewer charges', match: (f) => f.chargesBand === 'low' },
  { id: 'mid', label: 'Mid (6–14)', title: '6 to 14 charges', match: (f) => f.chargesBand === 'mid' },
  { id: 'high', label: 'High (≥15)', title: '15 or more charges', match: (f) => f.chargesBand === 'high' },
];

export const SPELL_OTHER_OPTIONS: SpellFacetOptionDef[] = [
  { id: 'new2_0', label: 'New in 2.0', match: (f) => f.isNew2_0 },
  { id: 'low-charges', label: 'Low charges (≤5)', match: (f) => f.chargesBand === 'low' },
  { id: 'auto-cast-only', label: 'Auto-cast only', match: (f) => f.autoCastOnly },
  { id: 'ultimate', label: 'Ultimate', match: (f) => f.ultimate },
];

export const SPELL_FACET_GROUPS: SpellFacetGroupDef[] = [
  { id: 'role', label: 'Role', options: SPELL_ROLE_OPTIONS },
  { id: 'targeting', label: 'Targeting', options: SPELL_TARGETING_OPTIONS },
  { id: 'coverage', label: 'Coverage', options: SPELL_COVERAGE_OPTIONS },
  { id: 'source', label: 'Source', options: SPELL_SOURCE_OPTIONS },
  { id: 'charges', label: 'Charges', options: SPELL_CHARGES_OPTIONS },
  { id: 'other', label: 'Other', options: SPELL_OTHER_OPTIONS },
];

export function spellFacetOption(groupId: SpellFacetGroupId, optionId: string): SpellFacetOptionDef | undefined {
  return SPELL_FACET_GROUPS.find((g) => g.id === groupId)?.options.find((o) => o.id === optionId);
}

/** Predicate lookup map ({ groupId: { optionId: (facts) => boolean } }) for imperative callers. */
export const SPELL_FILTER_PREDICATES: Record<SpellFacetGroupId, Record<string, (facts: SpellFacts) => boolean>> = (() => {
  const out = {} as Record<SpellFacetGroupId, Record<string, (facts: SpellFacts) => boolean>>;
  for (const group of SPELL_FACET_GROUPS) {
    out[group.id] = {};
    for (const opt of group.options) out[group.id][opt.id] = opt.match;
  }
  return out;
})();

/** Predicate for one facet option; unknown ids match everything (safe for stale config). */
export function spellFilterPredicate(groupId: SpellFacetGroupId, optionId: string): (facts: SpellFacts) => boolean {
  return SPELL_FILTER_PREDICATES[groupId]?.[optionId] ?? (() => true);
}

/** True when an option matches a fact object. */
export function spellMatchesOption(facts: SpellFacts, groupId: SpellFacetGroupId, optionId: string): boolean {
  const opt = spellFacetOption(groupId, optionId);
  return !!opt && opt.match(facts);
}

/**
 * OR within a facet group, AND across facet groups. Empty groups are ignored.
 * Unknown option ids are ignored so stale URLs never hide the entire list.
 */
export function spellMatchesFacetSelection(facts: SpellFacts, selection: SpellFacetSelection | undefined): boolean {
  if (!selection) return true;
  for (const group of SPELL_FACET_GROUPS) {
    const selected = selection[group.id];
    if (!selected || selected.length === 0) continue;
    const opts = group.options.filter((o) => selected.includes(o.id));
    if (opts.length === 0) continue;
    if (!opts.some((o) => o.match(facts))) return false;
  }
  return true;
}

export function spellMatchesFacetGroup(facts: SpellFacts, groupId: SpellFacetGroupId, selected: string[] | undefined): boolean {
  if (!selected || selected.length === 0) return true;
  const group = SPELL_FACET_GROUPS.find((g) => g.id === groupId);
  if (!group) return true;
  const opts = group.options.filter((o) => selected.includes(o.id));
  if (opts.length === 0) return true;
  return opts.some((o) => o.match(facts));
}

export interface SpellFacetCountOptions {
  /** Extra predicate applied to every count (e.g. class filter already active). */
  base?: (facts: SpellFacts) => boolean;
}

/**
 * Facet counts over a set of facts: each option counts entries matching every
 * OTHER active facet group plus the option itself (standard faceted search).
 */
export function spellFacetCountsForFacts(
  factsList: readonly SpellFacts[],
  selection: SpellFacetSelection | undefined,
  opts: SpellFacetCountOptions = {},
): Record<SpellFacetGroupId, Record<string, number>> {
  const out = {} as Record<SpellFacetGroupId, Record<string, number>>;
  for (const group of SPELL_FACET_GROUPS) {
    out[group.id] = {};
    for (const option of group.options) {
      let count = 0;
      for (const f of factsList) {
        if (opts.base && !opts.base(f)) continue;
        // Apply every OTHER active facet group; the option itself supplies this group's value.
        let otherGroupsMatch = true;
        for (const other of SPELL_FACET_GROUPS) {
          if (other.id === group.id) continue;
          if (!spellMatchesFacetGroup(f, other.id, selection?.[other.id])) {
            otherGroupsMatch = false;
            break;
          }
        }
        if (!otherGroupsMatch) continue;
        if (option.match(f)) count += 1;
      }
      out[group.id][option.id] = count;
    }
  }
  return out;
}

export function spellFacetCounts(
  spells: readonly Spell[],
  selection: SpellFacetSelection | undefined,
  opts: SpellFacetCountOptions = {},
): Record<SpellFacetGroupId, Record<string, number>> {
  return spellFacetCountsForFacts(spells.map((s) => spellFacts(s)), selection, opts);
}

export function spellQueryTerms(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean);
}

export function spellMatchesQuery(facts: SpellFacts, query: string): boolean {
  const terms = spellQueryTerms(query);
  if (terms.length === 0) return true;
  const hay = `${facts.name} ${facts.searchText}`.toLowerCase();
  return terms.every((t) => hay.includes(t));
}

export interface SpellFilterOptions {
  query?: string;
  klass?: string | null;
  selection?: SpellFacetSelection;
  base?: (facts: SpellFacts) => boolean;
}

/** Filter spells by optional class, query and facet selection. */
export function filterSpells(spells: readonly Spell[], opts: SpellFilterOptions = {}): Spell[] {
  const klass = opts.klass && opts.klass !== 'All' && opts.klass !== 'all' ? opts.klass : null;
  return spells.filter((spell) => {
    const facts = spellFacts(spell);
    if (klass && facts.klass !== klass) return false;
    if (opts.base && !opts.base(facts)) return false;
    if (!spellMatchesQuery(facts, opts.query ?? '')) return false;
    return spellMatchesFacetSelection(facts, opts.selection);
  });
}

// ---------------------------------------------------------------------------
// Sort metrics
// ---------------------------------------------------------------------------

/** Every spell sort column is bidirectional (`-asc` / `-desc`); `recommended` is order-based. */
export type SpellSortId =
  | 'recommended'
  | 'name-asc'
  | 'name-desc'
  | 'damage-asc'
  | 'damage-desc'
  | 'charges-asc'
  | 'charges-desc'
  | 'new-asc'
  | 'new-desc';

export interface SpellSortOptionDef {
  id: SpellSortId;
  label: string;
}

/** Complete bidirectional spell sort list (shared by workbench pickers, SpellFilterBar and Codex). */
export const SPELL_SORT_OPTIONS: SpellSortOptionDef[] = [
  { id: 'recommended', label: 'Recommended' },
  { id: 'name-asc', label: 'Name (A → Z)' },
  { id: 'name-desc', label: 'Name (Z → A)' },
  { id: 'damage-desc', label: 'Damage tier (high → low)' },
  { id: 'damage-asc', label: 'Damage tier (low → high)' },
  { id: 'charges-desc', label: 'Charges (high → low)' },
  { id: 'charges-asc', label: 'Charges (low → high)' },
  { id: 'new-desc', label: 'New in 2.0 first' },
  { id: 'new-asc', label: 'New in 2.0 last' },
];

/** Legacy/short sort ids kept working (e.g. saved prefs or old URLs: `name` → `name-asc`). */
const SPELL_SORT_ALIASES: Readonly<Record<string, SpellSortId>> = {
  name: 'name-asc',
  alpha: 'name-asc',
  damage: 'damage-desc',
  charges: 'charges-desc',
  new: 'new-desc',
  newest: 'new-desc',
  relevance: 'recommended',
};

export function isSpellSortId(value: unknown): value is SpellSortId {
  return typeof value === 'string' && SPELL_SORT_OPTIONS.some((o) => o.id === value);
}

/** Map any stored/legacy spell sort id to a current bidirectional id (never throws). */
export function normalizeSpellSortId(value: unknown, fallback: SpellSortId = 'name-asc'): SpellSortId {
  if (typeof value !== 'string') return fallback;
  const raw = value.trim();
  if (!raw) return fallback;
  if (isSpellSortId(raw)) return raw;
  return SPELL_SORT_ALIASES[raw.toLowerCase()] ?? fallback;
}

export interface SpellSortContext {
  /** Ordered recommendation ids (best first). */
  recommendedOrder?: readonly string[] | Map<string, number>;
  /** Score per spell id; higher is better. */
  recommendedScores?: Record<string, number> | Map<string, number>;
}

function scoreOf(map: SpellSortContext['recommendedScores'], id: string): number | null {
  if (!map) return null;
  if (map instanceof Map) return map.has(id) ? map.get(id)! : null;
  return Object.prototype.hasOwnProperty.call(map, id) ? map[id] ?? null : null;
}

function orderOf(order: SpellSortContext['recommendedOrder'], id: string): number | null {
  if (!order) return null;
  if (order instanceof Map) return order.has(id) ? order.get(id)! : null;
  const idx = order.indexOf(id);
  return idx >= 0 ? idx : null;
}

/** Descending damage-tier delta (special-scaling damage recognized; 0 when tied). */
function damageMetricDelta(a: SpellFacts, b: SpellFacts): number {
  const specialDelta = Number(b.specialScaling) - Number(a.specialScaling);
  return (b.damageTier - a.damageTier) || (a.damageTier === 0 ? specialDelta : 0);
}

export function compareSpellFacts(
  a: SpellFacts,
  b: SpellFacts,
  sortId: SpellSortId,
  ctx: SpellSortContext = {},
): number {
  const byName = () => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
  switch (normalizeSpellSortId(sortId)) {
    case 'name-desc':
      return b.name.localeCompare(a.name) || b.id.localeCompare(a.id);
    case 'damage-desc':
      return damageMetricDelta(a, b) || byName();
    case 'damage-asc':
      return -damageMetricDelta(a, b) || byName();
    case 'charges-desc': {
      if (a.charges == null && b.charges == null) return byName();
      if (a.charges == null) return 1;
      if (b.charges == null) return -1;
      return (b.charges - a.charges) || byName();
    }
    case 'charges-asc': {
      if (a.charges == null && b.charges == null) return byName();
      if (a.charges == null) return 1;
      if (b.charges == null) return -1;
      return (a.charges - b.charges) || byName();
    }
    case 'new-desc':
      return (Number(b.isNew2_0) - Number(a.isNew2_0)) || byName();
    case 'new-asc':
      return (Number(a.isNew2_0) - Number(b.isNew2_0)) || byName();
    case 'recommended': {
      const oa = orderOf(ctx.recommendedOrder, a.id);
      const ob = orderOf(ctx.recommendedOrder, b.id);
      if (oa != null || ob != null) {
        if (oa == null) return 1;
        if (ob == null) return -1;
        if (oa !== ob) return oa - ob;
      }
      const sa = scoreOf(ctx.recommendedScores, a.id) ?? Number.NEGATIVE_INFINITY;
      const sb = scoreOf(ctx.recommendedScores, b.id) ?? Number.NEGATIVE_INFINITY;
      if (sa !== sb) return sb - sa;
      // Exact wins score ties over approx.
      const exactDelta = Number(b.coverage.tier === 'exact') - Number(a.coverage.tier === 'exact');
      if (exactDelta !== 0) return exactDelta;
      return byName();
    }
    case 'name-asc':
    default:
      return byName();
  }
}

export function sortSpells(spells: readonly Spell[], sortId: SpellSortId, ctx: SpellSortContext = {}): Spell[] {
  const effectiveSort = normalizeSpellSortId(sortId);
  const items = spells.map((spell) => ({ spell, facts: spellFacts(spell) }));
  items.sort((a, b) => compareSpellFacts(a.facts, b.facts, effectiveSort, ctx));
  return items.map((x) => x.spell);
}

export function compareSpellFactsForSort(
  sortId: SpellSortId,
  ctx: SpellSortContext = {},
): (a: SpellFacts, b: SpellFacts) => number {
  return (a, b) => compareSpellFacts(a, b, sortId, ctx);
}

// ---------------------------------------------------------------------------
// Coverage badges / role badges
// ---------------------------------------------------------------------------

export interface SpellBadgeDef {
  label: string;
  tone: 'gold' | 'warning' | 'success' | 'info' | 'danger' | 'neutral' | 'violet';
  title?: string;
}

export function spellCoverageBadge(facts: SpellFacts): SpellBadgeDef {
  if (facts.coverage.hasUnmodeled || facts.coverage.tier === 'unmodeled') {
    return { label: 'Unmodeled', tone: 'danger', title: 'Contains unmodeled clauses' };
  }
  if (facts.coverage.tier === 'exact') {
    return { label: 'Exact', tone: 'success', title: 'All clauses executed exactly' };
  }
  return { label: 'Approx', tone: 'warning', title: 'Modeled with explicit assumptions' };
}

/** Compact role badges for rows (max `limit`). */
export function spellRoleBadges(facts: SpellFacts, limit = 3): SpellBadgeDef[] {
  const roles = facts.roles.filter((r) => r !== 'aoe' || facts.concepts.aoe);
  const priority: SpellRoleId[] = [
    'damage', 'aoe', 'heal', 'barrier', 'buff', 'debuff', 'control', 'cleanse', 'dispel',
    'resurrect', 'stats', 'minions', 'timeline', 'extra-action', 'charges', 'arcane', 'kill',
  ];
  const sorted = [...roles].sort((a, b) => priority.indexOf(a) - priority.indexOf(b));
  return sorted.slice(0, limit).map((r) => ({
    label: SPELL_ROLE_LABELS[r],
    tone: r === 'damage' || r === 'aoe' ? 'info' : r === 'heal' || r === 'buff' || r === 'barrier' ? 'success' : r === 'debuff' || r === 'control' || r === 'kill' ? 'gold' : 'neutral',
  }));
}

export function spellKindBadge(facts: SpellFacts): SpellBadgeDef | null {
  if (!facts.kind) return null;
  if (/ultimate/i.test(facts.kind)) return { label: 'Ultimate', tone: 'gold' };
  if (/arsenal/i.test(facts.kind)) return { label: 'Arsenal', tone: 'violet' };
  if (/booze/i.test(facts.kind)) return { label: 'Booze', tone: 'gold' };
  return { label: facts.kind, tone: 'neutral' };
}

export function spellSpecialBadge(facts: SpellFacts): SpellBadgeDef | null {
  if (!facts.specialScaling) return null;
  return { label: 'Special scaling', tone: 'violet', title: 'Damage scales from a special formula/stat' };
}

export function spellIsUnmodeled(facts: SpellFacts): boolean {
  return facts.coverage.hasUnmodeled || facts.coverage.tier === 'unmodeled';
}

// ---------------------------------------------------------------------------
// Recommendation helpers (locked policy: exclude unmodeled; approx allowed
// with badge; exact wins ties)
// ---------------------------------------------------------------------------

export interface SpellRecommendationCandidate {
  spell: Spell;
  score: number;
  reason?: string;
}

export interface RankedSpellRecommendation {
  spell: Spell;
  facts: SpellFacts;
  score: number;
  exact: boolean;
  approx: boolean;
  reason?: string;
}

export interface RankSpellRecommendationsOptions {
  /** Allow unmodeled spells through (default false per recommendation policy). */
  includeUnmodeled?: boolean;
  limit?: number;
  reasons?: Record<string, string>;
}

/**
 * Sort scored spell candidates for recommendations.
 * - Unmodeled spells are excluded unless `includeUnmodeled` is set.
 * - Score descending; equal scores put exact coverage before approx.
 * - Stable tie-break by name for deterministic output.
 */
export function rankSpellRecommendations(
  candidates: readonly SpellRecommendationCandidate[],
  opts: RankSpellRecommendationsOptions = {},
): RankedSpellRecommendation[] {
  const ranked: RankedSpellRecommendation[] = [];
  for (const c of candidates) {
    const facts = spellFacts(c.spell);
    if (!opts.includeUnmodeled && spellIsUnmodeled(facts)) continue;
    ranked.push({
      spell: c.spell,
      facts,
      score: c.score,
      exact: facts.coverage.tier === 'exact',
      approx: facts.coverage.tier === 'approx',
      reason: opts.reasons?.[c.spell.id] ?? c.reason,
    });
  }
  ranked.sort((a, b) => {
    if (a.score !== b.score) return b.score - a.score;
    if (a.exact !== b.exact) return a.exact ? -1 : 1;
    return a.spell.name.localeCompare(b.spell.name) || a.spell.id.localeCompare(b.spell.id);
  });
  return opts.limit != null ? ranked.slice(0, Math.max(0, opts.limit)) : ranked;
}

/** Short coverage note suitable for a recommendation reason line. */
export function spellCoverageReason(facts: SpellFacts): string {
  if (facts.coverage.tier === 'exact') return 'Exact';
  if (facts.coverage.tier === 'unmodeled' || facts.coverage.hasUnmodeled) return 'Unmodeled';
  return 'Approx';
}

/** Coverage rank for sort/tie helpers (exact > approx > unmodeled). */
export function spellCoverageRank(facts: SpellFacts): number {
  if (facts.coverage.tier === 'exact') return 2;
  if (facts.coverage.tier === 'unmodeled' || facts.coverage.hasUnmodeled) return 0;
  return 1;
}

export function spellDamageTierRank(facts: SpellFacts): number {
  return facts.damageTier;
}

export function spellChargesBand(facts: SpellFacts): ChargesBand {
  return facts.chargesBand;
}

export function spellDamageTierKey(facts: SpellFacts): SpellDamageTierKey | 'special' | null {
  return facts.damageTierKey;
}

export { SPELL_DAMAGE_TIER_KEYS, SPELL_ROLE_LABELS };
