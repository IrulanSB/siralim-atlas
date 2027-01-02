/**
 * Unified per-build Acquisition checklist model (Workstream G).
 *
 * Pure, deterministic derivation from a Build + snapshot data:
 *   - one task list covering creatures, innate/fused/artifact/nether traits,
 *     Artifact types and materials, Spells & Spell Gems, Nether Stones, Relics,
 *     Cards, Guilds and specialization perks/anointments;
 *   - stable task ids (`type:normalized-key`) so ticks survive harmless edits;
 *   - sourcing/how-to details pulled verbatim from the snapshot claims + rules.
 *
 * Ticks live on the build itself (`Build.acquisitionDone?: string[]`) so they
 * travel with local saves, share codes, backups, submissions and shared builds.
 * Nothing in this module invents game data; unknown sources stay explicit.
 */
import type {
  AppData, ArtifactMod, Build, CardSet, Creature, DataIndexes, GemProp, Guild, Perk, Relic, SourceClaim,
  Spec, Spell, Trait,
} from './types';
import { artifactCost, relicCostTotal } from './build';
import { selectedPerksInOrder } from './perkOrder';
import {
  claimsSourceLabel, safeSourceUrl, sourceLabel, sourceTone, type SourceLabel, type SourceTone,
} from './sourceLabels';
import { resolveClaimEvidenceUrl } from './wikiLinks';
import {
  GUIDE_PHASES, creatureWhere, laterPhase, phaseForRealmDepth, spellGatePhase, type GuidePhaseId,
} from './guide';

/* --------------------------------------------------------------------------
   Build field: acquisitionDone (optional, additive)
   -------------------------------------------------------------------------- */

export const ACQUISITION_DONE_MAX = 400;
export const ACQUISITION_DONE_ID_MAX = 120;
const ACQUISITION_DONE_ID_RE = /^[a-z0-9][a-z0-9_.:-]{0,119}$/;

export function isValidAcquisitionDoneId(raw: unknown): raw is string {
  return typeof raw === 'string'
    && raw.length > 0
    && raw.length <= ACQUISITION_DONE_ID_MAX
    && ACQUISITION_DONE_ID_RE.test(raw);
}

/** Strict shape validation for preflight / backups. Mirrors validate_acquisition_done. */
export function acquisitionDoneShapeErrors(raw: unknown): string[] {
  if (!Array.isArray(raw)) return ['acquisitionDone must be a list of task ids.'];
  const errors: string[] = [];
  if (raw.length > ACQUISITION_DONE_MAX) {
    errors.push(`has too many task ids (max ${ACQUISITION_DONE_MAX}).`);
  }
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  raw.forEach((item, index) => {
    if (typeof item !== 'string') {
      errors.push(`acquisitionDone[${index + 1}] must be a task id string.`);
      return;
    }
    if (item.length > ACQUISITION_DONE_ID_MAX) {
      errors.push(`acquisitionDone[${index + 1}] must be at most ${ACQUISITION_DONE_ID_MAX} characters.`);
      return;
    }
    if (!isValidAcquisitionDoneId(item)) {
      errors.push(`acquisitionDone[${index + 1}] must be a lowercase task id (letters, digits, _ . : -).`);
      return;
    }
    if (seen.has(item)) duplicates.add(item);
    seen.add(item);
  });
  if (duplicates.size > 0) {
    errors.push(`contains duplicate task ids: ${[...duplicates].sort().join(', ')}.`);
  }
  return errors;
}

/** Sanitized sorted unique tick list; invalid entries dropped; undefined when empty. */
export function sanitizeAcquisitionDone(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const set = new Set<string>();
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const id = item.trim();
    if (!isValidAcquisitionDoneId(id)) continue;
    set.add(id);
  }
  const out = [...set].sort().slice(0, ACQUISITION_DONE_MAX);
  return out.length > 0 ? out : undefined;
}

export function sameAcquisitionDone(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  if (!a || !b) return (a?.length ?? 0) === 0 && (b?.length ?? 0) === 0;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

/** Sanitize stored `build.acquisitionDone`; omits the key when empty; identity when unchanged. */
export function sanitizeBuildAcquisitionDone(build: Build): Build {
  if (!build || typeof build !== 'object') return build;
  const clean = sanitizeAcquisitionDone((build as { acquisitionDone?: unknown }).acquisitionDone);
  const hasKey = 'acquisitionDone' in build && build.acquisitionDone !== undefined;
  if (clean === undefined) {
    if (!hasKey) return build;
    const { acquisitionDone: _drop, ...rest } = build;
    return rest as Build;
  }
  if (hasKey && sameAcquisitionDone(build.acquisitionDone, clean)) return build;
  return { ...build, acquisitionDone: clean };
}

export function normalizeBuildAcquisitionDone(build: Build): Build {
  return sanitizeBuildAcquisitionDone(build);
}

/** Replace acquisition ticks immutably (canonical order, omit empty; same object when unchanged). */
export function setAcquisitionDone(build: Build, ids: readonly string[]): Build {
  const clean = sanitizeAcquisitionDone(ids);
  if (clean === undefined) {
    if (!('acquisitionDone' in build) || build.acquisitionDone === undefined) return build;
    const { acquisitionDone: _drop, ...rest } = build;
    return rest as Build;
  }
  if (build.acquisitionDone && sameAcquisitionDone(build.acquisitionDone, clean)) return build;
  return { ...build, acquisitionDone: clean };
}

export function clearAcquisitionDone(build: Build): Build {
  return setAcquisitionDone(build, []);
}

export function toggleAcquisitionDone(build: Build, taskId: string): Build {
  if (!isValidAcquisitionDoneId(taskId)) return build;
  const current = sanitizeAcquisitionDone(build.acquisitionDone) ?? [];
  const next = current.includes(taskId) ? current.filter((id) => id !== taskId) : [...current, taskId];
  return setAcquisitionDone(build, next);
}

export function isAcquisitionDone(build: Build, taskId: string): boolean {
  return Array.isArray(build.acquisitionDone) && build.acquisitionDone.includes(taskId);
}

/** Prune stale/invalid ticks that no longer match any current task id. */
export function pruneAcquisitionDone(build: Build, validIds: Iterable<string>): Build {
  const valid = new Set(validIds);
  const current = Array.isArray(build.acquisitionDone) ? build.acquisitionDone : [];
  const kept = current.filter((id) => valid.has(id));
  if (kept.length === current.length && sanitizeBuildAcquisitionDone(build) === build) return build;
  return setAcquisitionDone(build, kept);
}

/* --------------------------------------------------------------------------
   Task model
   -------------------------------------------------------------------------- */

export const ACQUISITION_CATEGORIES = [
  'creature', 'trait', 'artifact', 'spell', 'nether', 'relic', 'card', 'guild', 'perk',
] as const;
export type AcquisitionCategory = (typeof ACQUISITION_CATEGORIES)[number];

export const ACQUISITION_CATEGORY_LABELS: Record<AcquisitionCategory, string> = {
  creature: 'Creatures',
  trait: 'Traits',
  artifact: 'Artifacts & materials',
  spell: 'Spells & Spell Gems',
  nether: 'Nether Stones',
  relic: 'Relics',
  card: 'Cards',
  guild: 'Guilds',
  perk: 'Spec, perks & anointments',
};

export type AcquisitionTaskType =
  | 'creature' | 'trait' | 'artifact-type' | 'mod' | 'spell' | 'gem-prop'
  | 'nether' | 'relic' | 'card' | 'guild' | 'spec' | 'perk' | 'anointment' | 'ascension';

export type AcquisitionBoxKind = 'spec' | 'artifact' | 'nether' | 'gems' | 'relics' | 'cards' | 'guilds';

export interface AcquisitionScope {
  box: AcquisitionBoxKind;
  /** Zero-based party slot index; omitted for build-wide boxes (spec/relics/cards/guilds). */
  slotIndex?: number;
}

export function acquisitionScopeKey(box: AcquisitionBoxKind, slotIndex?: number | null): string {
  return slotIndex == null ? box : `${box}:${slotIndex}`;
}

export interface AcquisitionClaimView {
  claim: SourceClaim;
  label: SourceLabel;
  tone: SourceTone;
  url?: string;
}

export interface AcquisitionSourceSummary {
  label: SourceLabel;
  tone: SourceTone;
  count: number;
}

export interface AcquisitionTask {
  /** Stable id: `type:normalized-key` (e.g. `creature:asura-bonebreaker`, `spell:flame-lash`). */
  id: string;
  /**
   * Additive Codex entity id derived from existing catalog lookups (e.g. `creature:smoke-devil`,
   * `perk:hell-knight:...`). Omitted when the task has no single Codex entity (Artifact types,
   * Nether slots). Display-only; ticks stay keyed by `id`.
   */
  entityId?: string;
  type: AcquisitionTaskType;
  category: AcquisitionCategory;
  title: string;
  subtitle: string;
  /** Human quantity/dedupe label, e.g. "×2", "rank 50", "×8 cards". */
  qty: string;
  count: number;
  /** Slot / role usages merged into this one task. */
  uses: string[];
  where: string;
  cost: string;
  gate: string;
  prerequisites: string[];
  steps: string[];
  notes: string[];
  phase: GuidePhaseId;
  scopes: AcquisitionScope[];
  claims: SourceClaim[];
  claimViews: AcquisitionClaimView[];
  sourceSummary: AcquisitionSourceSummary[];
  /** Lowercased haystack for search/filter. */
  searchText: string;
}

function claimSourceInput(claim: SourceClaim): string {
  return claim.evidence && claim.evidence !== 'none' ? claim.evidence : claim.confidence;
}

export function summarizeAcquisitionClaims(claims: readonly SourceClaim[]): AcquisitionSourceSummary[] {
  const byTone = new Map<SourceTone, AcquisitionSourceSummary>();
  for (const claim of claims) {
    const input = claimSourceInput(claim);
    const tone = sourceTone(input);
    const existing = byTone.get(tone);
    if (existing) existing.count += 1;
    else byTone.set(tone, { label: sourceLabel(input), tone, count: 1 });
  }
  return [...byTone.values()];
}

export function toAcquisitionClaimViews(claims: readonly SourceClaim[]): AcquisitionClaimView[] {
  return claims.map((claim) => {
    const input = claimSourceInput(claim);
    const url = resolveClaimEvidenceUrl(claim) ?? safeSourceUrl(claim.evidenceUrl);
    return {
      claim,
      label: sourceLabel(input),
      tone: sourceTone(input),
      ...(url ? { url } : {}),
    };
  });
}

/** Normalize an entity id / label into a stable task key segment. */
export function normalizeAcquisitionKey(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z-]*:/, '')
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '');
  return cleaned.slice(0, 100) || 'unknown';
}

export function acquisitionTaskId(type: AcquisitionTaskType, rawKey: string): string {
  return `${type}:${normalizeAcquisitionKey(rawKey)}`;
}

/* --------------------------------------------------------------------------
   Shared derivation helpers (mirrors src/lib/guide.ts wording)
   -------------------------------------------------------------------------- */

function nf(n: number): string {
  return Math.max(0, Math.round(n)).toLocaleString('en-US');
}

function shortText(text: string | null | undefined, max = 190): string {
  const t = (text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(' ');
  return `${cut.slice(0, space > 60 ? space : max).trim()}…`;
}

function dedupeClaims(list: (SourceClaim | null | undefined)[]): SourceClaim[] {
  const seen = new Set<string>();
  const out: SourceClaim[] = [];
  for (const c of list) {
    if (!c) continue;
    const key = JSON.stringify([
      c.kind, c.label, c.detail ?? '', c.evidence ?? '', c.confidence,
      c.evidenceUrl ?? '', c.location ?? '', c.cost ?? '', c.prerequisites ?? '',
    ]);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

function shortClaimLabel(c: SourceClaim): string {
  if (c.kind === 'realm') {
    const m = c.label.match(/^Wild encounter\s*[—–-]\s*(.+)$/i);
    if (m) return m[1].trim();
    return c.location ?? 'Wild realm encounter';
  }
  const dash = c.label.indexOf(' — ');
  return (dash > 0 ? c.label.slice(0, dash) : c.label).trim();
}

function joinLabels(labels: string[], max = 3): string {
  const unique = [...new Set(labels.filter(Boolean))];
  if (unique.length <= max) return unique.join(' · ');
  return `${unique.slice(0, max).join(' · ')} +${unique.length - max} more`;
}

function spellWhere(claims: SourceClaim[]): string {
  const usable = claims.filter((c) => c.confidence !== 'unknown');
  if (!usable.length) return 'No documented source yet';
  return joinLabels(usable.map(shortClaimLabel), 2);
}

function traitMaterialWhere(claims: SourceClaim[]): string {
  const mission = claims.find((c) => c.kind === 'mission');
  const shop = claims.find((c) => c.kind === 'godShop');
  const unknown = claims.find((c) => c.kind === 'unknown');
  const special = claims.find((c) => c.kind === 'special');
  const routes: string[] = [];
  if (shop) {
    const cost = shop.cost?.trim();
    routes.push(`${shortClaimLabel(shop)}${cost ? ` (${cost})` : ''}`);
  }
  if (mission) routes.push('Assassination Mission (Knowledge rank S)');
  if (routes.length) return routes.join(' · ');
  if (unknown) return 'No documented material source (Rodian Mastery / special)';
  if (special) return shortClaimLabel(special);
  return 'Trait material — source not documented';
}

function traitMaterialClaims(trait: Trait): SourceClaim[] {
  const keep = new Set(['traitSlot', 'mission', 'special', 'godShop', 'unknown']);
  return (trait.acquisition ?? []).filter((c) => keep.has(c.kind));
}

function artifactModWhere(claims: SourceClaim[]): string {
  const c = claims.find((x) => x.kind === 'material') ?? claims[0];
  if (!c) return 'Artifact material';
  if (/^Stat material/i.test(c.label)) return 'Stat material — realm loot & shops';
  if (/^Trick material/i.test(c.label)) return 'Trick material — realm loot, chests & shops';
  return shortClaimLabel(c);
}

function specWhere(spec: Spec): string {
  const kinds = new Set((spec.unlock ?? []).map((c) => c.kind));
  if (spec.name === 'Antiquarian') return 'Everett unlock project (needs 10 Relics awakened)';
  if (spec.name === 'Royal') return 'Royal Mode New Game, or Everett project';
  if (kinds.has('starter') && kinds.has('project')) return 'New Game starter or Everett unlock project';
  if (kinds.has('project')) return 'Everett unlock project';
  return 'Specialization unlock';
}

function guildClaim(guild: Guild, data: AppData): SourceClaim {
  return {
    kind: 'guild',
    label: 'Siralim Ultimate Wiki — Guilds',
    detail: `${guild.name}: ${guild.bonuses.join(', ')}. Currency: ${guild.currency}. ${data.reference.guildNotes}`,
    evidence: 'wiki',
    confidence: 'community',
    evidenceUrl: 'https://siralimultimate.wiki.gg/wiki/Guilds',
    location: `Receptionist: ${guild.receptionist}`,
    prerequisites: guild.unlock,
  };
}

function creatureGateChip(c: Creature): string {
  const claims = c.acquisition ?? [];
  const kinds = new Set(claims.map((k) => k.kind));
  if (kinds.has('starter')) return 'Starter';
  if (kinds.has('guild')) return 'Guilds · RD 415+';
  if (kinds.has('gotg')) return 'Gate of the Gods';
  if (kinds.has('exotic') || kinds.has('stardust')) return 'RD 30+ · Otherworld Portal';
  if (typeof c.realmDepth === 'number') return `RD ${c.realmDepth}+`;
  return '';
}

function rawPhaseForCreature(creature: Creature, depthHint: GuidePhaseId | null): GuidePhaseId {
  const claims = creature.acquisition ?? [];
  const kinds = new Set(claims.map((c) => c.kind));
  if (kinds.has('starter')) return 'unlock';
  if (kinds.has('guild')) return 'guilds';
  if (kinds.has('gotg')) return 'gate';
  if (claims.some((c) => /Specialization/i.test(c.label) && c.kind === 'special')) return 'unlock';
  if (kinds.has('exotic') || kinds.has('stardust')) return 'campaign';
  const rd = creature.realmDepth;
  if (typeof rd === 'number') return phaseForRealmDepth(rd);
  if (depthHint === 'story' || depthHint === 'campaign') return 'story';
  return 'poststory';
}

function gemPropFavorRank(prop: GemProp): number {
  const value = prop.favorRank;
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 4;
}

function gemPropFavorLabel(prop: GemProp): string {
  return `Favor Rank ${gemPropFavorRank(prop)} · 1 Emblem in 2.0`;
}

function spellGateChip(spell: Spell): string {
  const gate = spellGatePhase(spell);
  if (gate === 'gate') return 'Gate of the Gods · RD 240+';
  if (gate === 'guilds') return 'Guilds · RD 415+';
  return '';
}

const PHASE_ORDER: Record<GuidePhaseId, number> = Object.fromEntries(
  GUIDE_PHASES.map((p, i) => [p.id, i]),
) as Record<GuidePhaseId, number>;

const CATEGORY_ORDER: Record<AcquisitionCategory, number> = Object.fromEntries(
  ACQUISITION_CATEGORIES.map((c, i) => [c, i]),
) as Record<AcquisitionCategory, number>;

const CATEGORY_BY_TYPE: Record<AcquisitionTaskType, AcquisitionCategory> = {
  creature: 'creature',
  trait: 'trait',
  'artifact-type': 'artifact',
  mod: 'artifact',
  spell: 'spell',
  'gem-prop': 'spell',
  nether: 'nether',
  relic: 'relic',
  card: 'card',
  guild: 'guild',
  spec: 'perk',
  perk: 'perk',
  anointment: 'perk',
  ascension: 'perk',
};

/* --------------------------------------------------------------------------
   Task builder
   -------------------------------------------------------------------------- */

interface TaskSeed {
  type: AcquisitionTaskType;
  key: string;
  title: string;
  subtitle?: string;
  phase: GuidePhaseId;
  count?: number;
}

interface TaskDraft {
  id: string;
  entityId?: string;
  type: AcquisitionTaskType;
  category: AcquisitionCategory;
  title: string;
  subtitle: string;
  count: number;
  qtyOverride?: string;
  qtyKind?: 'amber';
  uses: string[];
  whereParts: string[];
  costParts: string[];
  gateParts: string[];
  prerequisites: string[];
  steps: string[];
  notes: string[];
  phase: GuidePhaseId;
  scopes: AcquisitionScope[];
  scopeKeys: Set<string>;
  claims: SourceClaim[];
}

function addUnique(list: string[], value: string): void {
  const text = value.trim();
  if (text && !list.includes(text)) list.push(text);
}

function claimSummaryLine(claim: SourceClaim): string {
  const parts = [claim.label];
  if (claim.location && !claim.label.includes(claim.location)) parts.push(`— ${claim.location}`);
  if (claim.cost) parts.push(`· ${claim.cost}`);
  return parts.join(' ').replace(/\s+/g, ' ').trim();
}

/**
 * Build the deterministic unified acquisition task list for a build.
 * Same build + snapshot => same ids, order, labels and sourcing details.
 */
export function buildAcquisitionTasks(build: Build, data: AppData, index: DataIndexes): AcquisitionTask[] {
  const drafts = new Map<string, TaskDraft>();
  const shared = data.sharedBuilds?.builds?.find((r) => r && r.id && build.originSharedId && (r.id === build.originSharedId || r.slug === build.originSharedId));
  const depthHint: GuidePhaseId | null = shared
    ? (shared.stage === 'story' ? 'story'
      : shared.stage === 'post-story' ? 'poststory'
        : shared.stage === 'gotg' ? 'gate'
          : shared.stage === 'guilds' ? 'guilds' : null)
    : null;

  const upsert = (seed: TaskSeed): TaskDraft => {
    const id = acquisitionTaskId(seed.type, seed.key);
    const existing = drafts.get(id);
    if (existing) {
      if (seed.subtitle && !existing.subtitle) existing.subtitle = seed.subtitle;
      existing.phase = laterPhase(existing.phase, seed.phase);
      return existing;
    }
    const draft: TaskDraft = {
      id,
      type: seed.type,
      category: CATEGORY_BY_TYPE[seed.type],
      title: seed.title,
      subtitle: seed.subtitle ?? '',
      count: seed.count ?? 0,
      uses: [],
      whereParts: [],
      costParts: [],
      gateParts: [],
      prerequisites: [],
      steps: [],
      notes: [],
      phase: seed.phase,
      scopes: [],
      scopeKeys: new Set<string>(),
      claims: [],
    };
    drafts.set(id, draft);
    return draft;
  };

  const addUse = (d: TaskDraft, value: string) => addUnique(d.uses, value);
  const addWhere = (d: TaskDraft, value: string) => addUnique(d.whereParts, value);
  const addCost = (d: TaskDraft, value: string) => addUnique(d.costParts, value);
  const addGate = (d: TaskDraft, value: string) => addUnique(d.gateParts, value);
  const addPrereq = (d: TaskDraft, value: string) => addUnique(d.prerequisites, value);
  const addStep = (d: TaskDraft, value: string) => addUnique(d.steps, value);
  const addNote = (d: TaskDraft, value: string) => addUnique(d.notes, value);
  const addClaims = (d: TaskDraft, claims: readonly SourceClaim[] | null | undefined) => {
    if (!claims) return;
    for (const claim of claims) if (claim) d.claims.push(claim);
  };
  const addScope = (d: TaskDraft, scope: AcquisitionScope) => {
    const key = acquisitionScopeKey(scope.box, scope.slotIndex);
    if (d.scopeKeys.has(key)) return;
    d.scopeKeys.add(key);
    d.scopes.push(scope);
  };
  const addStepForRole = (d: TaskDraft, step: string) => addStep(d, step);

  const slotIndexes = build.party.map((slot, i) => ({ slot, i })).filter(({ slot }) => !!slot.creatureId);
  const creatureName = (slotIndex: number): string => {
    const slot = build.party[slotIndex];
    return (slot?.creatureId && index.creatureById.get(slot.creatureId)?.name) || `Slot ${slotIndex + 1}`;
  };

  /* --- Traits --- */
  const addTrait = (
    trait: Trait,
    opts: { role: 'innate' | 'fused' | 'artifact' | 'nether'; slotIndex?: number; label: string; phase: GuidePhaseId; creatureHint?: string },
  ) => {
    const d = upsert({
      type: 'trait',
      key: trait.id,
      title: trait.name,
      subtitle: `${trait.class || '?'} trait${trait.doesNotStack ? ' · does not stack' : ''} · ${shortText(trait.text, 170)}`,
      phase: opts.phase,
    });
    if (!d.entityId) d.entityId = trait.id;
    d.count += 1;
    addUse(d, opts.label);
    if (d.type === 'trait') {
      // Keep the latest/most relevant material hint in notes for artifact roles.
      if (opts.role === 'artifact' && trait.materialName) {
        addNote(d, `Artifact material: ${trait.materialName}`);
        goalStepArtifact(d, trait);
      }
    }
    if (opts.role === 'innate') {
      const name = opts.creatureHint || trait.creature || 'the creature';
      addWhere(d, `Innate trait of ${name}`);
      addClaims(d, (trait.acquisition ?? []).filter((c) => c.kind === 'innate'));
      addStep(d, `Obtain ${name}; its innate trait is ${trait.name}.`);
      addStep(d, shortText(trait.text, 180));
    } else if (opts.role === 'fused') {
      const partner = opts.creatureHint || trait.creature || 'this creature';
      addWhere(d, `Fused trait — ${partner}`);
      addGate(d, 'Fusion Lab');
      addClaims(d, (trait.acquisition ?? []).filter((c) => c.kind === 'fusion'));
      addStep(d, `Fuse ${partner} as the secondary parent into a primary creature; its innate trait becomes the Fused trait ${trait.name}.`);
      addStep(d, shortText(trait.text, 180));
    } else if (opts.role === 'artifact') {
      addWhere(d, traitMaterialWhere(trait.acquisition ?? []));
      addGate(d, 'Artifact Trait Slot · Tier 15+');
      addClaims(d, traitMaterialClaims(trait));
      if (!trait.materialName) addNote(d, 'No trait material is documented for this trait in the snapshot — Artifact Trait Slot only.');
      addPrereq(d, 'Artifact Trait Slot (Artifact tier 15+)');
      addStepForRole(d, 'Socket in the Artifact Trait Slot at the Blacksmith (tier 15+; any Artifact type can hold it).');
    } else {
      addWhere(d, 'Nether Slot — random rolls');
      addGate(d, 'Tier 50 + extra upgrade');
      addClaims(d, (trait.acquisition ?? []).filter((c) => c.kind === 'nether'));
      addPrereq(d, 'Tier-50 Artifact with the extra upgrade (Nether Slot)');
      addStepForRole(d, `Nether Stone target roll — random; traits can duplicate. Target: ${trait.name}.`);
      addStepForRole(d, shortText(trait.text, 180));
    }
    if (opts.role !== 'innate' && opts.role !== 'fused' && opts.role !== 'artifact' && opts.role !== 'nether') {
      addStep(d, shortText(trait.text, 180));
    }
    if (opts.role === 'artifact' && opts.slotIndex != null) addScope(d, { box: 'artifact', slotIndex: opts.slotIndex });
    if (opts.role === 'nether' && opts.slotIndex != null) addScope(d, { box: 'nether', slotIndex: opts.slotIndex });
    return d;
  };

  function goalStepArtifact(d: TaskDraft, trait: Trait): void {
    if (trait.materialName) {
      addStep(d, `Socket ${trait.materialName} into the Artifact Trait Slot to grant ${trait.name}.`);
    }
  }

  /* --- Artifact spells / gem spells --- */
  const addSpell = (
    spell: Spell,
    opts: { role: string; phase: GuidePhaseId; step: string; scope: AcquisitionScope; gate?: string },
  ) => {
    const d = upsert({
      type: 'spell',
      key: spell.id,
      title: spell.name,
      subtitle: `${spell.klass || '?'} spell · ${spell.charges ?? '?'} charges`,
      phase: opts.phase,
    });
    if (!d.entityId) d.entityId = spell.id;
    d.count += 1;
    addUse(d, opts.role);
    addWhere(d, spellWhere(spell.acquisition ?? []));
    addClaims(d, spell.acquisition ?? []);
    addStep(d, shortText(spell.text, 160));
    addStep(d, opts.step);
    const gate = opts.gate ?? spellGateChip(spell);
    if (gate) addGate(d, gate);
    addScope(d, opts.scope);
    return d;
  };

  /* --- 1. Party creatures + fusion partners --- */
  for (const { slot, i } of slotIndexes) {
    const primary = index.creatureById.get(slot.creatureId!);
    if (!primary) continue;
    const primaryPhase = rawPhaseForCreature(primary, depthHint);
    const pd = upsert({
      type: 'creature',
      key: primary.id,
      title: `Get ${primary.name}`,
      subtitle: `${primary.klass || '?'} · ${primary.race || '?'} race / family · innate ${primary.traitName || '?'}`,
      phase: primaryPhase,
    });
    if (!pd.entityId) pd.entityId = primary.id;
    pd.count += 1;
    addUse(pd, `Party · Slot ${i + 1}`);
    addWhere(pd, creatureWhere(primary.acquisition ?? []));
    const pg = creatureGateChip(primary);
    if (pg) addGate(pd, pg);
    addClaims(pd, primary.acquisition ?? []);
    addStep(pd, `${primary.klass || '?'} class · ${primary.race || '?'} race / family · innate trait: ${primary.traitName || '?'}`);

    if (slot.fusionId) {
      const partner = index.creatureById.get(slot.fusionId);
      if (partner) {
        const partnerPhase = rawPhaseForCreature(partner, depthHint);
        const fd = upsert({
          type: 'creature',
          key: partner.id,
          title: `Get ${partner.name}`,
          subtitle: `${partner.klass || '?'} · ${partner.race || '?'} race / family · innate ${partner.traitName || '?'}`,
          phase: partnerPhase,
        });
        if (!fd.entityId) fd.entityId = partner.id;
        fd.count += 1;
        addUse(fd, `Fusion partner for ${primary.name} · Slot ${i + 1}`);
        addWhere(fd, creatureWhere(partner.acquisition ?? []));
        const fg = creatureGateChip(partner);
        if (fg) addGate(fd, fg);
        addClaims(fd, partner.acquisition ?? []);
        addStep(fd, `${partner.klass || '?'} class · ${partner.race || '?'} race / family · innate trait: ${partner.traitName || '?'}`);
        addStep(fd, `Fuse as the secondary parent into ${primary.name} at the Fusion Lab.`);
      }
    }
  }

  /* --- 2. Traits (innate / fused / artifact / nether) --- */
  for (const { slot, i } of slotIndexes) {
    const primary = index.creatureById.get(slot.creatureId!);
    if (!primary) continue;
    const primaryPhase = rawPhaseForCreature(primary, depthHint);
    const primaryTrait = primary.traitId ? index.traitById.get(primary.traitId) : null;
    if (primaryTrait) {
      addTrait(primaryTrait, {
        role: 'innate', slotIndex: i, label: `Innate · Slot ${i + 1} (${primary.name})`,
        phase: primaryPhase, creatureHint: primary.name,
      });
    }
    if (slot.fusionId) {
      const partner = index.creatureById.get(slot.fusionId);
      if (partner) {
        const partnerTrait = partner.traitId ? index.traitById.get(partner.traitId) : null;
        if (partnerTrait) {
          const phase = laterPhase(laterPhase(primaryPhase, rawPhaseForCreature(partner, depthHint)), 'story');
          addTrait(partnerTrait, {
            role: 'fused', slotIndex: i,
            label: `Fused trait · Slot ${i + 1} (${partner.name} → ${primary.name})`,
            phase, creatureHint: partner.name,
          });
        }
      }
    }
    if (slot.artifactTraitId) {
      const trait = index.traitById.get(slot.artifactTraitId);
      if (trait) {
        addTrait(trait, {
          role: 'artifact', slotIndex: i,
          label: `Artifact Trait Slot · Slot ${i + 1} (${primary.name})`,
          phase: 'campaign',
        });
      }
    }
  }

  /* --- 3. Artifacts (type + materials + spell slot) --- */
  const plannedArtifacts = build.party
    .map((slot, i) => ({
      slot, i,
      primary: slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null,
      type: slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) ?? null : null,
    }))
    .filter(({ slot }) => !!slot.creatureId && (!!slot.artifact.typeId || slot.artifact.extraUpgrade
      || slot.artifact.statSlots.some(Boolean) || slot.artifact.trickSlots.some(Boolean) || !!slot.artifact.spellSlotId));

  interface TypeAggregate { type: NonNullable<typeof plannedArtifacts[number]['type']>; count: number; uses: string[]; totalCost: number; maxTier: number; hasExtra: boolean; slots: number[]; }
  const typeAggregates = new Map<string, TypeAggregate>();
  for (const e of plannedArtifacts) {
    if (!e.type) continue;
    const tier = Math.max(1, Math.min(50, Math.round(e.slot.artifact.tier || 1)));
    const extra = !!e.slot.artifact.extraUpgrade;
    const cost = artifactCost(tier, extra, data);
    const agg = typeAggregates.get(e.type.id) ?? {
      type: e.type, count: 0, uses: [], totalCost: 0, maxTier: 1, hasExtra: false, slots: [],
    };
    agg.count += 1;
    agg.totalCost += cost.total;
    agg.maxTier = Math.max(agg.maxTier, tier);
    agg.hasExtra = agg.hasExtra || extra;
    agg.slots.push(e.i);
    addUnique(agg.uses, `Slot ${e.i + 1} · ${e.primary?.name ?? 'Creature'} (tier ${tier}${extra ? ' + extra' : ''}, ${e.type.name})`);
    typeAggregates.set(e.type.id, agg);
  }
  const artRules = data.rules.artifactRules;
  const slotUnlockCopy = [...data.rules.artifactSlots]
    .sort((a, b) => a.tier - b.tier || a.id.localeCompare(b.id))
    .map((r) => `${r.label} at ${r.tier}`)
    .join(', ');
  for (const agg of typeAggregates.values()) {
    const d = upsert({
      type: 'artifact-type',
      key: agg.type.id,
      title: agg.type.name,
      subtitle: `Artifact type · base ${agg.type.stat} · ${agg.type.proc}% on ${agg.type.trigger}`,
      phase: 'story',
    });
    d.count += agg.count;
    for (const use of agg.uses) addUse(d, use);
    addWhere(d, 'Blacksmith');
    addCost(d, `${nf(agg.totalCost)} Brimstone (craft + upgrades)`);
    addGate(d, `Tier ${agg.maxTier}${agg.hasExtra ? ' + extra upgrade' : ''}`);
    addPrereq(d, 'Blacksmith');
    addStep(d, `Craft at the Blacksmith for ${nf(data.rules.artifactCosts.craft)} Brimstone each.`);
    addStep(d, `Upgrade to tier ${agg.maxTier}${agg.hasExtra ? ' and add the post-50 extra upgrade (opens the Nether Slot)' : ''}.`);
    addStep(d, `Unlock tiers: ${slotUnlockCopy}.`);
    addStep(d, `${artRules.innateStatSlot === 1 ? 'Innate artifact stat' : `${artRules.innateStatSlot} innate artifact stats`} + ${artRules.statSlotsSocketable} socketed Stat Slots (sockets at tiers ${data.rules.artifactSlots.filter((r) => r.type === 'stat').map((r) => r.tier).join(', ')}).`);
    if (!agg.type.note) addNote(d, `Game rules: ${data.rules.artifactCosts.note}`);
    else addNote(d, agg.type.note);
    for (const slotIndex of agg.slots) addScope(d, { box: 'artifact', slotIndex });
  }

  const statUnlockTiers = data.rules.artifactSlots.filter((r) => r.type === 'stat').map((r) => r.tier);
  const trickUnlockTiers = data.rules.artifactSlots.filter((r) => r.type === 'trick').map((r) => r.tier);

  const addMod = (mod: ArtifactMod, opts: { slotIndex: number; use: string; tier: number; phase: GuidePhaseId }) => {
    const isStat = mod.category === 'stat';
    const d = upsert({
      type: 'mod',
      key: mod.id,
      title: isStat ? `Stat Amber — ${mod.name}` : mod.name,
      subtitle: `${isStat ? 'Stat material' : mod.category === 'trick' ? 'Trick material' : 'Artifact material'} · ${mod.materialName}`,
      phase: opts.phase,
    });
    if (!d.entityId) d.entityId = mod.id;
    d.count += 1;
    if (isStat) d.qtyKind = 'amber';
    addUse(d, opts.use);
    addWhere(d, artifactModWhere(mod.acquisition ?? []));
    addGate(d, `Tier ${opts.tier}`);
    addClaims(d, mod.acquisition ?? []);
    addStep(d, shortText(mod.text, 180));
    if (isStat) {
      addStep(d, `Requires 5 ${mod.materialName.replace(/\s*\(5 socketed together\)\s*/i, '')} per stat slot at the Blacksmith (Stat Slot unlocks at tier ${opts.tier}).`);
      addPrereq(d, `Artifact tier ${opts.tier}+ for this Stat Slot`);
    } else {
      addStep(d, `Socket ${mod.materialName} into an Artifact ${mod.category === 'trick' ? 'Trick' : 'Artifact'} Slot at the Blacksmith (unlocks at tier ${opts.tier}); unsocketing destroys it.`);
      addPrereq(d, `Artifact tier ${opts.tier}+`);
    }
    addScope(d, { box: 'artifact', slotIndex: opts.slotIndex });
    return d;
  };

  for (const e of plannedArtifacts) {
    e.slot.artifact.statSlots.forEach((modId, si) => {
      if (!modId) return;
      const mod = index.artModById.get(modId);
      if (!mod) return;
      const tier = statUnlockTiers[si] ?? 3;
      const phase: 'story' | 'campaign' | 'poststory' = tier >= 35 ? 'poststory' : tier >= 10 ? 'campaign' : 'story';
      addMod(mod, {
        slotIndex: e.i, tier, phase,
        use: `Stat Slot ${si + 1} · Slot ${e.i + 1} (${e.primary?.name ?? 'Creature'})`,
      });
    });
    e.slot.artifact.trickSlots.forEach((modId, ti) => {
      if (!modId) return;
      const mod = index.artModById.get(modId);
      if (!mod) return;
      const tier = trickUnlockTiers[ti] ?? 5;
      const phase: GuidePhaseId = tier >= 25 ? 'poststory' : tier >= 10 ? 'campaign' : 'story';
      addMod(mod, {
        slotIndex: e.i, tier, phase,
        use: `Trick Slot ${ti + 1} · Slot ${e.i + 1} (${e.primary?.name ?? 'Creature'})`,
      });
    });
    const spellId = e.slot.artifact.spellSlotId;
    if (spellId) {
      const spell = index.spellById.get(spellId);
      if (spell) {
        addSpell(spell, {
          role: `Artifact Spell Slot · Slot ${e.i + 1} (${e.primary?.name ?? 'Creature'})`,
          phase: laterPhase(spellGatePhase(spell), 'gate'),
          step: `Artifact Spell Slot: casts automatically according to the ${e.type?.name ?? 'Artifact'} type; requires a tier-50 Artifact.`,
          gate: 'Tier 50 Artifact',
          scope: { box: 'artifact', slotIndex: e.i },
        });
      }
    }
  }

  /* --- 4. Spell Gems (spells + properties) --- */
  const propTiers = [5, 10, 15] as const;
  const propPhases: GuidePhaseId[] = ['story', 'campaign', 'poststory'];
  const addGemProp = (
    prop: GemProp,
    opts: { slotIndex: number; use: string; tier: number; phase: GuidePhaseId; spellName: string },
  ) => {
    const d = upsert({
      type: 'gem-prop',
      key: prop.id,
      title: prop.name,
      subtitle: `Spell Gem property · ${prop.materialName} jewel · ${prop.god} God Shop`,
      phase: opts.phase,
    });
    if (!d.entityId) d.entityId = prop.id;
    d.count += 1;
    addUse(d, opts.use);
    addWhere(d, `${prop.god} God Shop — ${gemPropFavorLabel(prop)}`);
    addGate(d, `Tier ${opts.tier} · ${gemPropFavorLabel(prop)}`);
    addPrereq(d, `Reach Favor Rank ${gemPropFavorRank(prop)} with ${prop.god}`);
    addClaims(d, prop.acquisition ?? []);
    addStep(d, `Buy the ${prop.materialName} jewel at the ${prop.god} God Shop (${gemPropFavorLabel(prop)}); Experiment Missions can also reward it.`);
    addStep(d, `Apply ${prop.name} to the ${opts.spellName} Spell Gem at Rhea the Enchanter (opens property slot at tier ${opts.tier}).`);
    addStep(d, `${prop.name}: ${prop.text}`);
    addScope(d, { box: 'gems', slotIndex: opts.slotIndex });
    return d;
  };

  for (const { slot, i } of slotIndexes) {
    slot.gems.forEach((gem, gi) => {
      if (!gem.spellId) return;
      const spell = index.spellById.get(gem.spellId);
      if (!spell) return;
      const gate = spellGatePhase(spell);
      const tier = Math.max(1, Math.min(15, Math.round(gem.tier || 1)));
      const maxProps = tier >= 15 ? 3 : tier >= 10 ? 2 : tier >= 5 ? 1 : 0;
      addSpell(spell, {
        role: `Spell Gem · Slot ${i + 1} Gem ${gi + 1} (${creatureName(i)})`,
        phase: gate,
        step: `Craft at Rhea the Enchanter from the inscription + Crystal (target tier ${tier}; property slots open at tiers 5, 10, 15).`,
        scope: { box: 'gems', slotIndex: i },
      });
      for (let pi = 0; pi < maxProps; pi += 1) {
        const pid = gem.propertyIds[pi];
        if (!pid) continue;
        const prop = index.gemPropById.get(pid);
        if (!prop) continue;
        addGemProp(prop, {
          slotIndex: i,
          tier: propTiers[pi] ?? 5,
          phase: laterPhase(gate, propPhases[pi] ?? 'story'),
          use: `Gem ${gi + 1} · Slot ${i + 1} (${spell.name})`,
          spellName: spell.name,
        });
      }
    });
  }

  /* --- 5. Nether Stones --- */
  const netherRules = data.rules.netherStoneRules;
  for (const { slot, i } of slotIndexes) {
    const n = slot.nether;
    if (!n?.enabled) continue;
    const traitIds = n.traitIds.filter(Boolean) as string[];
    const spellIds = n.spellIds.filter(Boolean) as string[];
    const traits = traitIds.map((id) => index.traitById.get(id)).filter((t): t is Trait => !!t);
    const spells = spellIds.map((id) => index.spellById.get(id)).filter((s): s is Spell => !!s);
    const extra = Math.max(0, Math.min(netherRules.estimatedMaxSpellSlots, Math.round(n.extraGemSlots || 0)));
    const rarity = Math.max(0, Math.round(n.rarity || 0));
    if (traits.length === 0 && spells.length === 0 && extra <= 0 && rarity <= 0) continue;

    const d = upsert({
      type: 'nether',
      key: `slot-${i + 1}`,
      title: `Nether Stone · Slot ${i + 1}`,
      subtitle: `Rarity target ${rarity} · +${extra} extra gem slot${extra === 1 ? '' : 's'}`,
      phase: 'gate',
    });
    d.count = Math.max(d.count, 1);
    addUse(d, `Slot ${i + 1} · ${creatureName(i)}`);
    addWhere(d, 'Nether Slot — random rolls');
    addCost(d, `Rarity target ${rarity}`);
    addGate(d, 'Tier 50 + extra upgrade');
    addPrereq(d, 'Tier-50 Artifact with the extra upgrade (Nether Slot)');
    addClaims(d, dedupeClaims(traits.flatMap((t) => (t.acquisition ?? []).filter((c) => c.kind === 'nether'))));
    addStep(d, 'Nether Stones roll randomly: the traits, spells and extra gem slots are targets to chase, not guaranteed picks.');
    addStep(d, 'Requires a tier-50 Artifact with the extra upgrade (Nether Slot).');
    for (const note of netherRules.notes) addStep(d, note);
    if (traits.length) addNote(d, `Target traits: ${traits.map((t) => t.name).join(', ')}`);
    if (spells.length) addNote(d, `Target spells: ${spells.map((s) => s.name).join(', ')}`);
    if (extra > 0) addNote(d, `Target extra gem slots: +${extra}`);
    addScope(d, { box: 'nether', slotIndex: i });

    for (const trait of traits) {
      addTrait(trait, {
        role: 'nether', slotIndex: i,
        label: `Nether Stone target · Slot ${i + 1} (${creatureName(i)})`,
        phase: 'gate',
      });
    }
    for (const spell of spells) {
      addSpell(spell, {
        role: `Nether Stone target · Slot ${i + 1} (${creatureName(i)})`,
        phase: 'gate',
        step: 'Nether Stone target roll — random; spells come from a restricted list and each gets a random trigger.',
        scope: { box: 'nether', slotIndex: i },
      });
    }
  }

  /* --- 6. Relics --- */
  for (const plan of build.relics) {
    if (!plan.relicId) continue;
    const relic: Relic | undefined = index.relicById.get(plan.relicId);
    if (!relic) continue;
    const rank = Math.max(1, Math.min(100, Math.round(plan.rank || 1)));
    const cost = relicCostTotal(rank, data);
    const d = upsert({
      type: 'relic',
      key: relic.id,
      title: relic.name,
      subtitle: `Relic · ${relic.statBonus} · ${relic.title}`,
      phase: rank <= 30 ? 'poststory' : 'gate',
    });
    if (!d.entityId) d.entityId = relic.id;
    const existingRank = d.count > 0 ? Number(d.qtyOverride?.replace(/[^0-9]/g, '') || 0) : 0;
    if (rank >= existingRank) {
      d.qtyOverride = `rank ${rank}`;
      d.costParts = [`${nf(cost.total)} Piety (unlock ${nf(cost.unlock)} + upgrades ${nf(cost.upgrades)})`];
      d.phase = rank <= 30 ? 'poststory' : 'gate';
    }
    d.count = Math.max(1, d.count + 1);
    const bearerName = plan.bearer != null
      ? (index.creatureById.get(build.party[plan.bearer]?.creatureId ?? '')?.name ?? null)
      : null;
    addUse(d, plan.bearer != null
      ? `Attune to Slot ${plan.bearer + 1}${bearerName ? ` (${bearerName})` : ''}`
      : 'Attune to its bearer at the Reliquary (free)');
    addWhere(d, 'Reliquary (RD 65+)');
    addGate(d, 'RD 65+ · Reliquary project');
    addPrereq(d, 'Reliquary project (available once the main story is complete, RD 65+)');
    addClaims(d, relic.acquisition ?? []);
    addStep(d, `Unlock at the Reliquary: ${nf(cost.unlock)} Piety.`);
    if (rank > 1) addStep(d, `Rank 1 → ${rank}: ${nf(cost.upgrades)} Piety. Perk ranks unlock at ranks 10, 20, … 100.`);
    addStep(d, `Stat bonus: ${relic.statBonus} (+0.1% per rank to the bearer).`);
    addScope(d, { box: 'relics' });
  }

  /* --- 7. Cards --- */
  const roman = (n: number): string => ['', 'I', 'II', 'III'][n] ?? String(n);
  for (const [cardId, tierRaw] of Object.entries(build.cardTargets)) {
    const rawTier = Number(tierRaw);
    if (!Number.isFinite(rawTier) || rawTier <= 0) continue;
    const card: CardSet | undefined = index.cardById.get(cardId);
    if (!card) continue;
    const targetTier = Math.max(1, Math.min(3, Math.round(rawTier)));
    const req = card.tiers.find((t) => t.tier === targetTier)?.required ?? 0;
    const phase: GuidePhaseId = targetTier === 1 ? 'poststory' : targetTier === 2 ? 'gate' : 'guilds';
    const dropClaim = (card.acquisition ?? []).find((c) => c.kind === 'card');
    const d = upsert({
      type: 'card',
      key: card.id,
      title: `${card.family} cards`,
      subtitle: `Card set · Tier ${roman(targetTier)} · ${req} cards required`,
      phase,
    });
    if (!d.entityId) d.entityId = card.id;
    d.count = Math.max(d.count, 1);
    d.qtyOverride = `×${req} cards`;
    addWhere(d, dropClaim ? shortClaimLabel(dropClaim) : `${card.family} card drops`);
    addGate(d, `Card Tier ${roman(targetTier)}`);
    addClaims(d, card.acquisition ?? []);
    addStep(d, `Collect ${req} ${card.family} cards; card set completion is account-wide.`);
    addStep(d, 'Cards drop from battles against creatures of the set and rarely from treasure; higher creature Knowledge improves drop odds (rank A is best).');
    for (const t of card.tiers.filter((x) => x.tier <= targetTier)) {
      addStep(d, `Tier ${t.tier} · ${t.required} cards: ${t.text}`);
      addPrereq(d, `Card Tier ${roman(t.tier)} (${t.required} ${card.family} cards)`);
    }
    addScope(d, { box: 'cards' });
  }

  /* --- 8. Guilds --- */
  for (const [gid, rankRaw] of Object.entries(build.guildTargets)) {
    if (!rankRaw) continue;
    const guild = data.reference.guilds.find((g) => g.id === gid) ?? null;
    const guildName = guild?.name ?? gid;
    const claim = guild ? guildClaim(guild, data) : null;
    const rank = Math.max(1, Math.min(50, Math.round(rankRaw)));
    const d = upsert({
      type: 'guild',
      key: guild?.id ?? gid,
      title: guildName,
      subtitle: `Guild target · rank ${rank} / 50${guild ? ` · ${guild.currency}` : ''}`,
      phase: 'guilds',
    });
    if (!d.entityId && guild) d.entityId = `guild:${guild.id}`;
    d.count = Math.max(d.count, 1);
    d.qtyOverride = `rank ${rank}`;
    addWhere(d, 'Guilds (unlocked at RD 415+)');
    addGate(d, 'Guilds · RD 415+');
    if (guild) {
      addPrereq(d, guild.unlock);
      addStep(d, `Currency: ${guild.currency} · Receptionist: ${guild.receptionist}.`);
      addStep(d, `Bonuses: ${guild.bonuses.join(', ')}.`);
      addStep(d, `Unlock: ${guild.unlock}`);
      addCost(d, `${guild.currency}`);
    } else {
      addStep(d, 'Guilds unlock at RD 415+.');
    }
    addClaims(d, claim ? [claim] : []);
    addScope(d, { box: 'guilds' });
  }

  /* --- 9. Specialization, perks, anointments, ascension --- */
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  if (spec) {
    const d = upsert({
      type: 'spec',
      key: spec.id,
      title: `Unlock ${spec.name} specialization`,
      subtitle: `Specialization · ${spec.abbreviation}`,
      phase: 'unlock',
    });
    if (!d.entityId) d.entityId = spec.id;
    d.count = Math.max(d.count, 1);
    addWhere(d, specWhere(spec));
    addClaims(d, spec.unlock ?? []);
    const reqClaims = (spec.unlock ?? []).filter((c) => c.kind === 'requirement');
    for (const c of reqClaims) addStep(d, shortText(c.detail ?? c.label, 220));
    addStep(d, 'If another specialization was chosen at New Game, complete the Everett project at the Wardrobe to switch.');
    addStep(d, spec.unlockText);
    addScope(d, { box: 'spec' });
  }

  const perks = spec ? selectedPerksInOrder(build, data) : [];
  const ascensionPerks = perks.filter((x) => x.perk.ascension);
  for (const entry of perks) {
    const { perk, rank, cost, orderIndex } = entry;
    const d = upsert({
      type: 'perk',
      key: perk.id,
      title: perk.name,
      subtitle: `${spec?.name ?? perk.specName} perk · rank ${rank}`,
      phase: perk.ascension ? 'ascension' : 'unlock',
    });
    if (!d.entityId) d.entityId = perk.id;
    d.count = Math.max(d.count, 1);
    d.qtyOverride = `${rank} rank${rank === 1 ? '' : 's'} · ${nf(cost)} pts`;
    addWhere(d, perk.ascension ? 'Specialization perk tree (after Ascension)' : 'Specialization perk tree');
    addCost(d, `${nf(cost)} perk points`);
    addGate(d, `Pick order #${orderIndex + 1}${perk.ascension ? ' · after Ascension' : ''}`);
    const specClaim = (perk.acquisition ?? []).filter((c) => c.kind === 'spec');
    addClaims(d, specClaim);
    addStep(d, `Buy ${rank} rank${rank === 1 ? '' : 's'} in pick order #${orderIndex + 1} (${nf(cost)} perk points).`);
    addStep(d, shortText(perk.text, 180));
    addStep(d, 'Perk points come from Realm Quests and are shared across specializations.');
    addScope(d, { box: 'spec' });
  }

  if (ascensionPerks.length > 0) {
    const d = upsert({
      type: 'ascension',
      key: spec?.id ?? 'specialization',
      title: `Ascend ${spec?.name ?? 'the specialization'}`,
      subtitle: 'Specialization ascension gate',
      phase: 'ascension',
    });
    if (!d.entityId && spec) d.entityId = spec.id;
    d.count = Math.max(d.count, 1);
    addWhere(d, 'Gate of the Gods (RD 240+)');
    addGate(d, 'Gate of the Gods · RD 240+');
    addPrereq(d, 'Defeat all 30 gods at Difficulty 10 or higher with this specialization (Caliban optional)');
    addStep(d, 'Defeat all 30 gods at Difficulty 10 or higher at the Gate of the Gods using this specialization (Caliban optional).');
    addStep(d, 'Ascension is a requirement gate and a floor, not the finish line — deep pushes continue past RD 540.');
    addScope(d, { box: 'spec' });
  }

  for (const id of build.anointments) {
    const perk = index.perkById.get(id);
    if (!perk) continue;
    const claims = (perk.acquisition ?? []).filter((c) => c.kind === 'anointment' || c.kind === 'falseGod');
    const gods = claims.filter((c) => c.kind === 'falseGod')
      .map((c) => c.label.replace(/^False God Anointment pool\s*[—–-]\s*/i, '').trim());
    const where = gods.length ? `False God bounty — ${joinLabels(gods, 3)}` : 'False God bounty (Guilds)';
    const d = upsert({
      type: 'anointment',
      key: perk.id,
      title: `Anoint ${perk.name}`,
      subtitle: `Anointment · from ${perk.specName}`,
      phase: 'guilds',
    });
    if (!d.entityId) d.entityId = perk.id;
    d.count = Math.max(d.count, 1);
    addUse(d, 'Equipped Anointment');
    addWhere(d, where);
    addGate(d, 'Guilds · RD 415+');
    addClaims(d, claims);
    addStep(d, `Pick ${perk.name} as a reward from a False God bounty once Guilds are unlocked (RD 415+).`);
    addStep(d, 'Using it does not require its home specialization.');
    addStep(d, shortText(perk.text, 180));
    addScope(d, { box: 'spec' });
  }

  /* --- Finalize --- */
  const finalized: AcquisitionTask[] = [];
  for (const d of drafts.values()) {
    const claims = dedupeClaims(d.claims);
    const prerequisites = [...d.prerequisites];
    const costParts = [...d.costParts];
    const steps = [...d.steps];
    for (const claim of claims) {
      if (claim.prerequisites) addUnique(prerequisites, claim.prerequisites);
      if (claim.cost) addUnique(costParts, claim.cost);
      const line = claimSummaryLine(claim);
      if (line && steps.length < 12) addUnique(steps, line);
    }
    const count = Math.max(1, d.count);
    const qty = d.qtyOverride ?? (d.qtyKind === 'amber' ? `${count * 5} Amber` : `×${count}`);
    const where = d.whereParts.length > 0 ? d.whereParts.join(' · ') : 'Source not documented';
    const cost = costParts.join(' · ');
    const gate = d.gateParts.join(' · ');
    const title = d.title;
    const subtitle = d.subtitle;
    const category = d.category;
    const sourceSummary = summarizeAcquisitionClaims(claims);
    const claimSearch = claims.flatMap((claim) => [
      claim.label, claim.location ?? '', claim.cost ?? '', claim.detail ?? '',
    ]);
    const searchText = [
      title, subtitle, ACQUISITION_CATEGORY_LABELS[category], d.type, qty, where, cost, gate,
      ...d.uses, ...steps, ...prerequisites, ...d.notes, ...claimSearch,
    ].join(' ').toLowerCase();
    finalized.push({
      id: d.id,
      ...(d.entityId ? { entityId: d.entityId } : {}),
      type: d.type,
      category,
      title,
      subtitle,
      qty,
      count,
      uses: d.uses,
      where,
      cost,
      gate,
      prerequisites,
      steps,
      notes: d.notes,
      phase: d.phase,
      scopes: d.scopes,
      claims,
      claimViews: toAcquisitionClaimViews(claims),
      sourceSummary,
      searchText,
    });
  }
  // Phase-first route order (Start → Ascension); category and title only break ties inside a phase.
  finalized.sort((a, b) =>
    PHASE_ORDER[a.phase] - PHASE_ORDER[b.phase]
    || CATEGORY_ORDER[a.category] - CATEGORY_ORDER[b.category]
    || a.title.localeCompare(b.title)
    || a.id.localeCompare(b.id));
  return finalized;
}

/* --------------------------------------------------------------------------
   Route helpers: aggregate sources, Next up, phase bulk marks, copy text
   -------------------------------------------------------------------------- */

/** Public Acquisition wording for tasks with no recorded source claims (never "Unknown"). */
export const ACQUISITION_NO_SOURCE_LABEL = 'No source recorded';

/** Map the internal shared source label to neutral Acquisition display wording. */
export function acquisitionDisplaySourceLabel(label: SourceLabel): string {
  return label === 'Unknown' ? ACQUISITION_NO_SOURCE_LABEL : label;
}

export interface AcquisitionTaskSourceInfo {
  /** Aggregate model label: Game, Wiki, Game + Wiki or Unknown (display via acquisitionDisplaySourceLabel). */
  label: SourceLabel;
  tone: SourceTone;
  /** Number of recorded source claims (0 for claim-less tasks). */
  claimCount: number;
  /** True when at least one claim is recorded in the snapshot. */
  hasClaims: boolean;
}

export interface AcquisitionSourceCounts {
  game: number;
  wiki: number;
  both: number;
  unknown: number;
}

export type AcquisitionCopyChoice = 'reset' | 'keep';

/** Aggregate source label + claim count for one task using the shared source vocabulary. */
export function acquisitionTaskSource(task: Pick<AcquisitionTask, 'claims'>): AcquisitionTaskSourceInfo {
  const claims = task.claims ?? [];
  const label = claimsSourceLabel(claims);
  return {
    label,
    tone: sourceTone(label),
    claimCount: claims.length,
    hasClaims: claims.length > 0,
  };
}

/** Claim-less tasks belong in the honest Unknown / track-manually bucket. */
export function isAcquisitionUnknownSourceTask(task: Pick<AcquisitionTask, 'claims'>): boolean {
  return (task.claims ?? []).length === 0;
}

export function summarizeAcquisitionSourceCounts(tasks: readonly AcquisitionTask[]): AcquisitionSourceCounts {
  const counts: AcquisitionSourceCounts = { game: 0, wiki: 0, both: 0, unknown: 0 };
  for (const task of tasks) {
    const label = claimsSourceLabel(task.claims);
    if (label === 'Game') counts.game += 1;
    else if (label === 'Wiki') counts.wiki += 1;
    else if (label === 'Game + Wiki') counts.both += 1;
    else counts.unknown += 1;
  }
  return counts;
}

/** First missing task in route order (tasks must already be phase-first). */
export function nextAcquisitionTask(
  tasks: readonly AcquisitionTask[],
  done: readonly string[] | null | undefined,
): AcquisitionTask | null {
  const doneSet = doneSetOf(done);
  return tasks.find((task) => !doneSet.has(task.id)) ?? null;
}

/** Concise real source lines (claim title/location/cost) for Next up; max 2 by default. */
export function acquisitionTaskSourceLines(task: AcquisitionTask, max = 2): string[] {
  const lines: string[] = [];
  for (const view of task.claimViews) {
    const { claim } = view;
    const label = claim.label.replace(/\s+/g, ' ').trim();
    if (!label) continue;
    const parts = [label];
    const lower = label.toLowerCase();
    if (claim.location && !lower.includes(claim.location.toLowerCase())) parts.push(claim.location);
    if (claim.cost && !parts.some((part) => part.toLowerCase().includes(claim.cost!.toLowerCase()))) {
      parts.push(claim.cost);
    }
    const line = parts.join(' · ').replace(/\s+/g, ' ').trim();
    if (line && !lines.includes(line)) lines.push(line);
    if (lines.length >= max) break;
  }
  if (lines.length === 0 && task.where && task.where !== 'Source not documented') {
    lines.push(task.where);
  }
  return lines.slice(0, max);
}

/** Check or clear an arbitrary set of task ids; returns sanitized canonical ticks. */
export function setAcquisitionTaskIdsDone(
  tasks: readonly AcquisitionTask[],
  done: readonly string[] | null | undefined,
  taskIds: Iterable<string>,
  checked: boolean,
): string[] {
  const valid = new Set(tasks.map((task) => task.id));
  const target = new Set<string>();
  for (const id of taskIds) if (valid.has(id)) target.add(id);
  const current = sanitizeAcquisitionDone(done) ?? [];
  const next = checked
    ? [...current, ...target]
    : current.filter((id) => !target.has(id));
  return sanitizeAcquisitionDone(next) ?? [];
}

/** Check or clear every task in one route phase; returns sanitized canonical ticks. */
export function setAcquisitionPhaseDone(
  tasks: readonly AcquisitionTask[],
  done: readonly string[] | null | undefined,
  phase: GuidePhaseId,
  checked: boolean,
): string[] {
  return setAcquisitionTaskIdsDone(
    tasks,
    done,
    tasks.filter((task) => task.phase === phase).map((task) => task.id),
    checked,
  );
}

export interface AcquisitionBulkResult {
  done: string[];
  undo: { label: string; previous: string[] };
}

/**
 * Mark done / Clear any task-id set (phase, farm route, selection) and capture the
 * exact previous ticks for the single-step Undo. Returns null when nothing changes.
 */
export function applyAcquisitionIdsBulk(
  tasks: readonly AcquisitionTask[],
  done: readonly string[] | null | undefined,
  taskIds: Iterable<string>,
  checked: boolean,
  label: string,
): AcquisitionBulkResult | null {
  const previous = sanitizeAcquisitionDone(done) ?? [];
  const next = setAcquisitionTaskIdsDone(tasks, previous, taskIds, checked);
  if (sameAcquisitionDone(previous, next)) return null;
  return {
    done: next,
    undo: {
      label: checked ? `Marked ${label} done` : `Cleared ${label}`,
      previous,
    },
  };
}

/**
 * Mark done / Clear one phase and capture the exact previous ticks for the
 * single-step Undo. Returns null when the ticks would not change.
 */
export function applyAcquisitionPhaseBulk(
  tasks: readonly AcquisitionTask[],
  done: readonly string[] | null | undefined,
  phase: GuidePhaseId,
  checked: boolean,
): AcquisitionBulkResult | null {
  const meta = GUIDE_PHASES.find((item) => item.id === phase);
  const title = meta?.title ?? phase;
  return applyAcquisitionIdsBulk(
    tasks,
    done,
    tasks.filter((task) => task.phase === phase).map((task) => task.id),
    checked,
    title,
  );
}

/** Restore the exact previous tick list captured by a bulk (or single) action. */
export function undoAcquisitionTicks(undo: { previous: readonly string[] } | null | undefined): string[] {
  return sanitizeAcquisitionDone(undo?.previous) ?? [];
}

/** Compact plaintext remaining-items list derived from the same tasks + ticks. */
export function formatAcquisitionRemainingText(
  tasks: readonly AcquisitionTask[],
  done: readonly string[] | null | undefined,
  options: { buildName?: string } = {},
): string {
  const doneSet = doneSetOf(done);
  const missing = tasks.filter((task) => !doneSet.has(task.id));
  const title = options.buildName?.trim()
    ? `${options.buildName.trim()} — Acquisition remaining`
    : 'Acquisition remaining';
  const lines = [`${title} (${missing.length}/${tasks.length} left)`];
  if (missing.length === 0) {
    lines.push('', 'All caught up — no remaining items.');
    return lines.join('\n');
  }
  for (const phase of GUIDE_PHASES) {
    const phaseTasks = missing.filter((task) => task.phase === phase.id);
    if (phaseTasks.length === 0) continue;
    lines.push('', `${phase.band} · ${phase.title}`);
    for (const task of phaseTasks) {
      const source = acquisitionDisplaySourceLabel(claimsSourceLabel(task.claims));
      lines.push(`- ${task.title}${task.qty ? ` ${task.qty}` : ''} · ${source}`);
    }
  }
  return lines.join('\n');
}

/** Number of sanitized acquisition ticks on a build (source for copy prompt + duplicates). */
export function acquisitionProgressCount(build: Pick<Build, 'acquisitionDone'>): number {
  return sanitizeAcquisitionDone(build.acquisitionDone)?.length ?? 0;
}

export function needsAcquisitionCopyPrompt(build: Pick<Build, 'acquisitionDone'>): boolean {
  return acquisitionProgressCount(build) > 0;
}

/** Apply the user's Reset/Keep choice for a build copy. */
export function applyAcquisitionCopyChoice(build: Build, choice: AcquisitionCopyChoice): Build {
  return choice === 'reset' ? clearAcquisitionDone(build) : build;
}

/* --------------------------------------------------------------------------
   Progress math
   -------------------------------------------------------------------------- */

export interface AcquisitionCategoryProgress {
  category: AcquisitionCategory;
  label: string;
  done: number;
  total: number;
}

export interface AcquisitionPhaseProgress {
  phase: GuidePhaseId;
  title: string;
  band: string;
  done: number;
  total: number;
  pct: number;
}

export interface AcquisitionTaskProgress {
  done: number;
  total: number;
  pct: number;
  categories: AcquisitionCategoryProgress[];
  phases: AcquisitionPhaseProgress[];
}

function doneSetOf(done: readonly string[] | null | undefined): Set<string> {
  return new Set(Array.isArray(done) ? done : []);
}

export function summarizeAcquisitionTasks(
  tasks: readonly AcquisitionTask[],
  done: readonly string[] | null | undefined,
): AcquisitionTaskProgress {
  const doneSet = doneSetOf(done ?? []);
  const validIds = new Set(tasks.map((t) => t.id));
  const catMap = new Map<AcquisitionCategory, AcquisitionCategoryProgress>();
  const phaseMap = new Map<GuidePhaseId, AcquisitionPhaseProgress>();
  for (const phase of GUIDE_PHASES) {
    phaseMap.set(phase.id, { phase: phase.id, title: phase.title, band: phase.band, done: 0, total: 0, pct: 0 });
  }
  let total = 0;
  let doneCount = 0;
  for (const task of tasks) {
    const isDone = doneSet.has(task.id) && validIds.has(task.id);
    total += 1;
    if (isDone) doneCount += 1;
    const cat = catMap.get(task.category) ?? {
      category: task.category, label: ACQUISITION_CATEGORY_LABELS[task.category], done: 0, total: 0,
    };
    cat.total += 1;
    if (isDone) cat.done += 1;
    catMap.set(task.category, cat);
    const phase = phaseMap.get(task.phase);
    if (phase) {
      phase.total += 1;
      if (isDone) phase.done += 1;
    }
  }
  const categories = ACQUISITION_CATEGORIES
    .map((c) => catMap.get(c))
    .filter((c): c is AcquisitionCategoryProgress => !!c && c.total > 0);
  const phases = GUIDE_PHASES
    .map((p) => phaseMap.get(p.id)!)
    .filter((p) => p.total > 0)
    .map((p) => ({ ...p, pct: p.total > 0 ? Math.round((p.done / p.total) * 100) : 0 }));
  return {
    done: doneCount,
    total,
    pct: total > 0 ? Math.round((doneCount / total) * 100) : 0,
    categories,
    phases,
  };
}

export interface AcquisitionScopeProgress {
  done: number;
  total: number;
}

/** Per-box (and per-slot box) progress surfaces for the Workbench mirror. */
export function summarizeAcquisitionScopes(
  tasks: readonly AcquisitionTask[],
  done: readonly string[] | null | undefined,
): Record<string, AcquisitionScopeProgress> {
  const doneSet = doneSetOf(done ?? []);
  const out: Record<string, AcquisitionScopeProgress> = {};
  for (const task of tasks) {
    const isDone = doneSet.has(task.id);
    for (const scope of task.scopes) {
      const key = acquisitionScopeKey(scope.box, scope.slotIndex);
      const entry = out[key] ?? { done: 0, total: 0 };
      entry.total += 1;
      if (isDone) entry.done += 1;
      out[key] = entry;
    }
  }
  return out;
}

export function acquisitionBoxProgress(
  tasks: readonly AcquisitionTask[],
  done: readonly string[] | null | undefined,
  box: AcquisitionBoxKind,
  slotIndex?: number | null,
): AcquisitionScopeProgress | null {
  const scopes = summarizeAcquisitionScopes(tasks, done);
  return scopes[acquisitionScopeKey(box, slotIndex)] ?? null;
}

/** True when a task id exists in the current task list. */
export function hasAcquisitionTask(tasks: readonly AcquisitionTask[], id: string): boolean {
  return tasks.some((t) => t.id === id);
}
