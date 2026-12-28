import { normalizePersonalityId } from './personality';
import type { AppData, Build, DataIndexes, SharedBuildRecord } from './types';
import type { SimOptions } from './sim/types';
import {
  sharedBuildEntry,
  sharedBuildsOf,
  sharedOriginOf,
} from './sharedBuilds';

export interface CompareEntry {
  key: string;
  source: 'mine' | 'library';
  name: string;
  subtitle: string;
  build: Build;
  record?: SharedBuildRecord;
}

export interface LibrarySuggestion {
  record: SharedBuildRecord;
  score: number;
  reasons: string[];
}

/** CompareEntry for an owner-approved shared build library record. */
export function sharedEntry(record: SharedBuildRecord): CompareEntry {
  return sharedBuildEntry(record);
}

export { sharedBuildEntry };

export function myBuildEntry(build: Build): CompareEntry {
  return {
    key: `mine:${build.id}`,
    source: 'mine',
    name: build.name || 'Untitled build',
    subtitle: 'Saved build · Saved on this device',
    build,
  };
}

// ---------------------------------------------------------------------------
// Saved-build coverage cache keys
// ---------------------------------------------------------------------------

function fnv1aHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Content fingerprint of the build fields that affect simulation/coverage.
 * Notes, names and `updatedAt` are deliberately excluded so cosmetic edits do not
 * invalidate cached coverage; callers pair this with `updatedAt` for saved builds.
 */
export function buildContentFingerprint(build: Build | null | undefined): string {
  if (!build) return 'none';
  try {
    const payload = {
      spec: build.specializationId ?? null,
      ascension: build.ascensionAllSpecs === true,
      perks: build.perkRanks ?? {},
      anointments: build.anointments ?? [],
      relics: build.relics ?? [],
      cards: build.cardTargets ?? {},
      guilds: build.guildTargets ?? {},
      party: (build.party ?? []).map((slot) => ({
        c: slot?.creatureId ?? null,
        f: slot?.fusionId ?? null,
        at: slot?.artifactTraitId ?? null,
        pers: normalizePersonalityId(slot?.personality) ?? null,
        art: slot?.artifact ?? null,
        nether: slot?.nether ?? null,
        gems: slot?.gems ?? [],
      })),
    };
    return fnv1aHash(JSON.stringify(payload));
  } catch {
    return 'invalid';
  }
}

/**
 * Scenario-independent options signature for modeled player-coverage caches. Player coverage only
 * depends on build-derivation settings (level, horizon, gear, baselines, dummy overrides); changing
 * the enemy scenario/scenarioId/encounter/enemyLevel must not invalidate or split coverage entries.
 */
export function coverageOptionsSignature(options: SimOptions): string {
  const baseline = options.baseline ?? { guildBonuses: false, mastery: false, knowledge: false, personality: false };
  const dummy = options.dummy ?? { hp: null, defense: null };
  return JSON.stringify([
    options.level,
    options.horizon,
    options.gearMode,
    [!!baseline.guildBonuses, !!baseline.mastery, !!baseline.knowledge, !!baseline.personality],
    [dummy.hp ?? null, dummy.defense ?? null],
    options.realmDepth,
  ]);
}

/**
 * Coverage cache key for a saved build. Includes the options signature, id, `updatedAt`
 * and a content hash so edits invalidate cached values even when the id stays the same.
 */
export function savedBuildCoverageCacheKey(optionsSignature: string, build: Build): string {
  return `${optionsSignature}|b:${build?.id ?? 'unknown'}|${build?.updatedAt ?? ''}|${buildContentFingerprint(build)}`;
}

/** Coverage cache key for a shared-library record (tied to its published revision + content). */
export function recordCoverageCacheKey(optionsSignature: string, record: SharedBuildRecord): string {
  return `${optionsSignature}|r:${record?.id ?? 'unknown'}|${record?.publishedRevision ?? ''}|${record?.approvedAt ?? ''}|${buildContentFingerprint(record?.build)}`;
}

function partyTraitIds(build: Build | null | undefined, index: DataIndexes): Set<string> {
  const out = new Set<string>();
  for (const slot of build?.party || []) {
    const p = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
    const f = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
    if (p?.traitId) out.add(p.traitId);
    if (f?.traitId) out.add(f.traitId);
    if (slot.artifactTraitId) out.add(slot.artifactTraitId);
    if (slot.nether?.enabled) for (const nt of slot.nether.traitIds || []) if (nt) out.add(nt);
  }
  return out;
}

function partyCreatureIds(build: Build | null | undefined): Set<string> {
  const out = new Set<string>();
  for (const slot of build?.party || []) {
    if (slot.creatureId) out.add(slot.creatureId);
    if (slot.fusionId) out.add(slot.fusionId);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Compare key + persistence helpers
// ---------------------------------------------------------------------------

/**
 * A compare key is either `mine:<savedBuildId>` or `lib:<sharedRecordId>`.
 * Shared record ids may themselves contain colons (e.g. `lib:shared:sample-build`).
 */
export type CompareKeyParsed =
  | { source: 'mine'; id: string }
  | { source: 'library'; id: string };

/** Parse a compare key such as `mine:build_1` or `lib:shared:sample-build`. */
export function parseCompareKey(raw: unknown): CompareKeyParsed | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const colon = trimmed.indexOf(':');
  if (colon <= 0) return null;
  const prefix = trimmed.slice(0, colon);
  const id = trimmed.slice(colon + 1).trim();
  if (!id) return null;
  if (prefix === 'mine') return { source: 'mine', id };
  if (prefix === 'lib') return { source: 'library', id };
  return null;
}

/** Build the canonical compare key for a source + id. Returns '' for an empty id. */
export function formatCompareKey(source: 'mine' | 'library', id: string): string {
  const clean = typeof id === 'string' ? id.trim() : '';
  if (!clean) return '';
  return `${source === 'mine' ? 'mine' : 'lib'}:${clean}`;
}

/** Canonicalize a single compare key, or null if it is malformed/unsupported. */
export function normalizeCompareKey(raw: unknown): string | null {
  const parsed = parseCompareKey(raw);
  if (!parsed) return null;
  return formatCompareKey(parsed.source, parsed.id);
}

/** Canonicalize, validate and de-duplicate a list of compare keys, preserving order. */
export function normalizeCompareKeys(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const key = normalizeCompareKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

function decodeQueryComponent(value: string): string {
  try {
    return decodeURIComponent(value.replace(/\+/g, '%20'));
  } catch {
    return value;
  }
}

function extractCompareQueryStrings(input: string): string[] {
  const s = input.trim();
  if (!s) return [];
  let query = '';
  const hashIdx = s.indexOf('#');
  if (hashIdx >= 0) {
    const hash = s.slice(hashIdx + 1);
    const hashQuestion = hash.indexOf('?');
    if (hashQuestion >= 0) {
      // HashRouter URL: #/compare?b=...
      query = hash.slice(hashQuestion + 1);
    } else {
      const beforeHash = s.slice(0, hashIdx);
      const beforeQuestion = beforeHash.indexOf('?');
      if (beforeQuestion >= 0) {
        // Plain URL: https://host/compare?b=...#fragment
        query = beforeHash.slice(beforeQuestion + 1);
      } else {
        // Bare hash query: #b=mine:...
        const m = hash.match(/(?:^|[/&])(b=.*)$/);
        if (m) query = m[1];
      }
    }
  } else {
    const question = s.indexOf('?');
    query = question >= 0 ? s.slice(question + 1) : s;
  }
  if (!query) return [];
  const values: string[] = [];
  for (const part of query.split('&')) {
    if (!part) continue;
    const eq = part.indexOf('=');
    const rawKey = eq >= 0 ? part.slice(0, eq) : part;
    if (decodeQueryComponent(rawKey).trim() !== 'b') continue;
    values.push(eq >= 0 ? part.slice(eq + 1) : '');
  }
  return values;
}

function parseRawCompareList(rawValue: string): string[] {
  const out: string[] = [];
  for (const rawChunk of rawValue.split(',')) {
    const chunk = rawChunk.trim();
    if (!chunk) continue;
    if (chunk.includes(':')) {
      // Delimiter-preserving encoding from serializeCompareSearch: `mine:<encoded id>`.
      const colon = chunk.indexOf(':');
      const prefix = decodeQueryComponent(chunk.slice(0, colon)).trim();
      const id = decodeQueryComponent(chunk.slice(colon + 1)).trim();
      const key = normalizeCompareKey(`${prefix}:${id}`);
      if (key) out.push(key);
    } else {
      // Fully percent-encoded value (for example a URLSearchParams-built query): decode once, then split.
      const decoded = decodeQueryComponent(chunk);
      for (const piece of decoded.split(',')) {
        const key = normalizeCompareKey(piece);
        if (key) out.push(key);
      }
    }
  }
  return out;
}

/**
 * Decode compare picks from a query string, bare query (`b=...`), hash-router URL
 * (`#/compare?b=...`) or full URL. Only the `b` parameter is read; malformed keys are dropped.
 */
export function parseCompareSearch(search: string): string[] {
  if (typeof search !== 'string') return [];
  const rawValues = extractCompareQueryStrings(search);
  const keys: string[] = [];
  for (const rawValue of rawValues) keys.push(...parseRawCompareList(rawValue));
  return normalizeCompareKeys(keys);
}

/**
 * Encode compare picks as `?b=mine:<id>,lib:<recordId>` (or '' when there are no valid keys).
 * Colons/commas inside ids are percent-encoded so ids round-trip safely.
 */
export function serializeCompareSearch(keys: string[]): string {
  const normalized = normalizeCompareKeys(keys);
  if (normalized.length === 0) return '';
  const encoded = normalized.map((key) => {
    const parsed = parseCompareKey(key)!;
    const prefix = parsed.source === 'mine' ? 'mine' : 'lib';
    // Keep ':' readable inside ids (e.g. shared:sample-build) while escaping delimiters like ','.
    return `${prefix}:${encodeURIComponent(parsed.id).replace(/%3A/gi, ':')}`;
  });
  return `?b=${encoded.join(',')}`;
}

export type CompareStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultCompareStorage(): CompareStorage | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) return window.sessionStorage;
  } catch {
    // sessionStorage can be blocked by privacy settings; the caller still works in memory.
  }
  try {
    if (typeof sessionStorage !== 'undefined' && sessionStorage) return sessionStorage;
  } catch {
    // ignore unavailable/blocked global sessionStorage
  }
  return null;
}

/** sessionStorage key for a Compare scope, e.g. `global` or `build:<id>`. */
export function storageKeyForCompare(scope: string): string {
  const clean = typeof scope === 'string' ? scope.trim() : '';
  return `atlas.compare.picks.v1.${clean || 'global'}`;
}

/** Save compare picks for a scope in sessionStorage (no-op when storage is unavailable). */
export function saveComparePicks(scope: string, keys: string[], storage: CompareStorage | null = defaultCompareStorage()): void {
  if (!storage) return;
  try {
    storage.setItem(storageKeyForCompare(scope), JSON.stringify(normalizeCompareKeys(keys)));
  } catch {
    // quota or blocked storage: ignore, selection stays in memory
  }
}

/** Load compare picks for a scope from sessionStorage. Returns [] when absent/corrupt/unavailable. */
export function loadComparePicks(scope: string, storage: CompareStorage | null = defaultCompareStorage()): string[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(storageKeyForCompare(scope));
    if (!raw) return [];
    return normalizeCompareKeys(JSON.parse(raw));
  } catch {
    return [];
  }
}

/** Remove saved compare picks for a scope. */
export function clearComparePicks(scope: string, storage: CompareStorage | null = defaultCompareStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(storageKeyForCompare(scope));
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Relevance suggestions
// ---------------------------------------------------------------------------

/** Modeled-coverage lookup: record id -> coverage percentage (0-100, same scale as coverage.pct). */
export type CompareCoverageMap = Record<string, number> | ReadonlyMap<string, number>;

export interface SuggestRelevantOptions {
  /** Optional modeled-coverage callback returning a 0-100 percentage (or null when unknown). */
  coverageOf?: (record: SharedBuildRecord) => number | null | undefined;
  /** Optional modeled-coverage map keyed by shared record id (0-100). */
  coverageByRecord?: CompareCoverageMap;
  /** Set false to rank on similarity alone. Defaults to true. */
  preferCoverage?: boolean;
  /** Compare keys already picked (`lib:<id>`); matching library records are skipped. */
  excludeKeys?: Iterable<string>;
  /** Shared record ids to skip (used to keep a copied saved build's origin out of suggestions). */
  excludeSharedIds?: Iterable<string>;
}

function finiteNumberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function lookupCoverageMap(map: CompareCoverageMap | undefined, id: string | null | undefined): number | null {
  if (!map || !id) return null;
  if (typeof (map as ReadonlyMap<string, number>).get === 'function') {
    return finiteNumberOrNull((map as ReadonlyMap<string, number>).get(id));
  }
  const record = map as Record<string, number>;
  return Object.prototype.hasOwnProperty.call(record, id) ? finiteNumberOrNull(record[id]) : null;
}

function coverageForRecord(record: SharedBuildRecord, options?: SuggestRelevantOptions): number | null {
  if (!options) return null;
  const fromMap = lookupCoverageMap(options.coverageByRecord, record.id);
  if (fromMap != null) return fromMap;
  if (options.coverageOf) return finiteNumberOrNull(options.coverageOf(record));
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function originRecordFor(anchor: Build, data: AppData): SharedBuildRecord | null {
  return sharedOriginOf(data, anchor);
}

function compareRecordNames(a: SharedBuildRecord, b: SharedBuildRecord): number {
  return String(a.name ?? '').localeCompare(String(b.name ?? '')) || String(a.id ?? '').localeCompare(String(b.id ?? ''));
}

function recordMatchesSharedIds(record: SharedBuildRecord, ids: Set<string>): boolean {
  return ids.has(record.id) || (!!record.build?.id && ids.has(record.build.id)) || (!!record.slug && ids.has(record.slug));
}

function safeCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function normalizedTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const tag of tags) {
    if (typeof tag !== 'string') continue;
    const clean = tag.trim().toLowerCase();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

/**
 * Relevant shared builds for an anchor build: same specialization, shared creatures/traits/fusions,
 * shared tags, similar stage / tested Realm Depth, and modeled coverage.
 *
 * Ranking (scores rounded to 0.1 only after the positive check):
 *   Similarity: same spec +50 (any-spec +8); shared creatures +9 each; shared traits +4 each (cap +24);
 *     when the anchor has a shared origin: same stage +12, RD proximity up to +10 (similar when <=25),
 *     shared tags +3 each (cap +9); encoded-extras completeness proxy up to +4.
 *   Guardrails:
 *     experimental -45 (flagged with an explicit 'experimental' reason whenever included).
 *     modeled coverage (when coverageOf / coverageByRecord is supplied and preferCoverage !== false):
 *       with anchor coverage known: clamp((candidate - anchor) * 0.35, -14, +20);
 *       with anchor coverage unknown: clamp((candidate - 60) * 0.30, -9, +15).
 *   Only builds with a positive final score are returned; ties break by name then stable id.
 */
export function suggestRelevantLibrary(
  anchor: Build,
  data: AppData,
  index: DataIndexes,
  limit = 5,
  options: SuggestRelevantOptions = {},
): LibrarySuggestion[] {
  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 5;
  if (max === 0) return [];

  const library = sharedBuildsOf(data);
  if (library.length === 0) return [];
  const anchorOrigin = originRecordFor(anchor, data);
  const anchorCreatures = partyCreatureIds(anchor);
  const anchorTraits = partyTraitIds(anchor, index);
  const anchorSpec = anchor.specializationId ? index.specById.get(anchor.specializationId)?.id ?? null : null;
  const anchorTags = normalizedTags(anchorOrigin?.tags);

  const excludeKeys = new Set<string>();
  for (const key of options.excludeKeys ?? []) {
    const normalized = normalizeCompareKey(key);
    if (normalized) excludeKeys.add(normalized);
  }
  const excludeSharedIds = new Set<string>();
  for (const id of options.excludeSharedIds ?? []) {
    if (typeof id === 'string' && id.trim()) excludeSharedIds.add(id.trim());
  }
  if (anchor.originSharedId) excludeSharedIds.add(anchor.originSharedId);
  if (anchorOrigin) excludeSharedIds.add(anchorOrigin.id);

  const preferCoverage = options.preferCoverage !== false;
  let anchorCoverage: number | null = null;
  if (preferCoverage) {
    if (anchorOrigin) anchorCoverage = coverageForRecord(anchorOrigin, options);
    if (anchorCoverage == null && anchor.originSharedId) {
      anchorCoverage = lookupCoverageMap(options.coverageByRecord, anchor.originSharedId);
    }
    if (anchorCoverage == null) anchorCoverage = lookupCoverageMap(options.coverageByRecord, anchor.id);
  }

  const scored: LibrarySuggestion[] = [];
  const seenRecords = new Set<string>();
  for (const record of library) {
    if (!record || typeof record !== 'object') continue;
    if (seenRecords.has(record.id)) continue;
    seenRecords.add(record.id);
    if (anchorOrigin && record.id === anchorOrigin.id) continue;
    if (recordMatchesSharedIds(record, excludeSharedIds)) continue;
    if (excludeKeys.has(formatCompareKey('library', record.id))) continue;

    let score = 0;
    const reasons: string[] = [];

    // Specialization match (similarity)
    if (anchorSpec && record.specId === anchorSpec) {
      score += 50;
      const specName = record.specName ?? index.specById.get(anchorSpec)?.name ?? 'same spec';
      reasons.push(`same specialization (${specName})`);
    } else if (record.anySpec) {
      score += 8;
      reasons.push('any-specialization build');
    }

    // Shared creatures / fusions (similarity)
    const recCreatures = partyCreatureIds(record.build);
    const sharedCreatures: string[] = [];
    for (const id of anchorCreatures) {
      if (recCreatures.has(id)) {
        const c = index.creatureById.get(id);
        if (c) sharedCreatures.push(c.name);
      }
    }
    if (sharedCreatures.length > 0) {
      score += sharedCreatures.length * 9;
      reasons.push(`shares ${sharedCreatures.slice(0, 3).join(', ')}${sharedCreatures.length > 3 ? ` +${sharedCreatures.length - 3} more` : ''}`);
    }

    // Shared traits (includes Artifact traits / Nether targets) (similarity)
    const recTraits = partyTraitIds(record.build, index);
    const sharedTraits: string[] = [];
    for (const id of anchorTraits) {
      if (recTraits.has(id)) {
        const t = index.traitById.get(id);
        if (t) sharedTraits.push(t.name);
      }
    }
    if (sharedTraits.length > 0) {
      score += Math.min(24, sharedTraits.length * 4);
      reasons.push(`shares traits: ${sharedTraits.slice(0, 2).join(', ')}`);
    }

    // Similar submitter-stated stage / RD / tags (only meaningful when the anchor came from the shared collection)
    if (anchorOrigin) {
      if (anchorOrigin.stage === record.stage && record.stage !== 'unknown') {
        score += 12;
        reasons.push(`same stage (${record.stageLabel || record.stage})`);
      }
      if (anchorOrigin.rd != null && record.rd != null) {
        const diff = Math.abs(anchorOrigin.rd - record.rd);
        score += Math.max(0, 10 - Math.min(10, diff / 20));
        if (diff <= 25) reasons.push('similar tested Realm Depth');
      }
      const recordTags = normalizedTags(record.tags);
      const sharedTags = anchorTags.filter((tag) => recordTags.includes(tag));
      if (sharedTags.length > 0) {
        score += Math.min(9, sharedTags.length * 3);
        reasons.push(`shared tags: ${sharedTags.slice(0, 3).join(', ')}`);
      }
    }

    // Encoded-extras completeness proxy (also the fallback when no modeled coverage is supplied)
    const extras = record.extras ?? ({} as SharedBuildRecord['extras']);
    const enc = safeCount(extras.anointmentCount) + safeCount(extras.relicCount) + safeCount(extras.artifactTraitCount);
    score += Math.min(4, enc / 4);

    // Guardrail: experimental builds stay well below clean builds and always say so.
    if (record.experimental) {
      score -= 45;
      reasons.push('experimental');
    }

    // Guardrail: modeled coverage relative to the anchor (when the caller can supply it).
    if (preferCoverage) {
      const coverage = coverageForRecord(record, options);
      if (coverage != null) {
        if (anchorCoverage != null) {
          const delta = coverage - anchorCoverage;
          if (delta !== 0) score += clamp(delta * 0.35, -14, 20);
          if (delta >= 3) reasons.push('higher modeled coverage');
        } else {
          score += clamp((coverage - 60) * 0.3, -9, 15);
          if (coverage >= 75) reasons.push('high modeled coverage');
        }
      }
    }

    if (score <= 0) continue;
    if (reasons.length === 0) reasons.push(enc > 0 ? 'complete build plan' : 'shared build');
    scored.push({ record, score: Math.round(score * 10) / 10, reasons });
  }

  scored.sort((a, b) => b.score - a.score || compareRecordNames(a.record, b.record));
  return scored.slice(0, max);
}

// ---------------------------------------------------------------------------
// Defaults + initial selection
// ---------------------------------------------------------------------------

function boundedCount(value: unknown, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, value));
}

function defaultAnchorQuality(record: SharedBuildRecord, index: DataIndexes): number {
  const extras = record.extras ?? ({} as SharedBuildRecord['extras']);
  let score = 0;
  // Clean, complete builds make better starting points for side-by-side comparison.
  score += boundedCount(extras.creatureCount, 6) * 2;
  score += boundedCount(extras.fusionCount, 6);
  score += boundedCount(extras.anointmentCount, 5) * 2;
  score += boundedCount(extras.relicCount, 6);
  score += boundedCount(extras.artifactTraitCount, 6);
  score += boundedCount(extras.netherTraitCount, 3);
  score -= boundedCount(Array.isArray(extras.missing) ? extras.missing.length : 0, 4) * 2;

  // Specific matches are more useful defaults than generic any-specialization builds.
  const specKnown = !!record.specId && !!index?.specById?.has(record.specId);
  if (!record.anySpec && specKnown) score += 8;
  if (record.rd != null) score += 1;
  if (record.stage && record.stage !== 'unknown') score += 1;

  // Penalize dangling creature references so defaults are valid against the current index.
  let broken = 0;
  for (const slot of record.build?.party ?? []) {
    if (slot.creatureId && !index?.creatureById?.has(slot.creatureId)) broken += 1;
    if (slot.fusionId && !index?.creatureById?.has(slot.fusionId)) broken += 1;
  }
  score -= Math.min(4, broken) * 3;
  return score;
}

/**
 * Pick clean default shared anchors for global /compare when the user has no saved builds.
 * Prefers non-experimental approved builds with complete extras and valid references;
 * experimental builds are excluded whenever any non-experimental build exists, and used only
 * when the library has no non-experimental candidates at all.
 * Deterministic; diversifies specializations when n > 1 and enough distinct specs exist.
 * Never throws on empty/broken data.
 */
export function defaultSharedAnchors(data: AppData, index: DataIndexes, n = 1): SharedBuildRecord[] {
  const want = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 1;
  if (want === 0) return [];
  const library = sharedBuildsOf(data);
  if (library.length === 0) return [];

  // Never mix experimental theorycraft into clean defaults while any non-experimental build exists.
  const clean = library.filter((record) => !record.experimental);
  const pool = clean.length > 0 ? clean : library;

  const ranked = pool
    .map((record) => ({ record, score: defaultAnchorQuality(record, index) }))
    .sort((a, b) => b.score - a.score || compareRecordNames(a.record, b.record))
    .map((entry) => entry.record);
  if (ranked.length === 0) return [];

  const picked: SharedBuildRecord[] = [];
  const used = new Set<string>();
  const usedSpecs = new Set<string>();
  // First pass favors distinct specs; second pass fills any remaining slots.
  for (let pass = 0; pass < 2 && picked.length < want; pass += 1) {
    for (const record of ranked) {
      if (picked.length >= want) break;
      if (used.has(record.id)) continue;
      const specKey = record.specId ?? (record.anySpec ? '__any__' : null);
      if (pass === 0) {
        if (!specKey || usedSpecs.has(specKey)) continue;
      }
      picked.push(record);
      used.add(record.id);
      if (specKey) usedSpecs.add(specKey);
    }
  }
  return picked;
}

export interface InitialCompareSelectionArgs {
  /** Per-build Compare anchor (saved build). Takes precedence over myBuilds. */
  anchor?: Build | null;
  /** Saved builds; used as fallback picks when Shared builds is empty, or as the anchor when non-empty. */
  myBuilds?: Build[];
  data: AppData;
  index: DataIndexes;
  /** Maximum entries including the anchor. Defaults to 3 and is clamped to 1..3 (Compare max). */
  limit?: number;
  coverageOf?: (record: SharedBuildRecord) => number | null | undefined;
  coverageByRecord?: CompareCoverageMap;
  preferCoverage?: boolean;
}

export interface InitialCompareSelection {
  entries: CompareEntry[];
  anchorKey: string | null;
}

function compareSavedBuilds(a: Build, b: Build): number {
  return (b.updatedAt || '').localeCompare(a.updatedAt || '')
    || (b.createdAt || '').localeCompare(a.createdAt || '')
    || (a.name || '').localeCompare(b.name || '')
    || (a.id || '').localeCompare(b.id || '');
}

function sortedMyBuilds(builds: Build[]): Build[] {
  return [...builds].sort(compareSavedBuilds);
}

function latestMyBuild(builds: Build[]): Build | null {
  if (builds.length === 0) return null;
  return sortedMyBuilds(builds)[0] ?? null;
}

/**
 * Initial Compare selection (pure, deterministic):
 *
 * When the shared library is empty:
 *   - explicit anchor first when supplied, then up to `limit` saved builds sorted by
 *     updatedAt/createdAt/name/id (deterministic); without an anchor just the saved builds.
 *   - returns `{ entries: [], anchorKey: null }` when there are no saved builds either.
 *
 * When the shared library has builds:
 *   1. explicit anchor when supplied (per-build Compare route);
 *   2. else the most recently updated saved build (global /compare);
 *   3. else a clean default shared anchor (global /compare with no saved builds).
 * Remaining slots are filled with relevant shared suggestions (never other saved builds).
 * A saved anchor's shared origin record is never suggested alongside it.
 */
export function initialCompareSelection(args: InitialCompareSelectionArgs): InitialCompareSelection {
  const { data, index } = args;
  const rawLimit = args.limit == null ? 3 : Number.isFinite(args.limit) ? Math.floor(args.limit) : 3;
  const limit = Math.max(1, Math.min(3, rawLimit));
  const myBuilds = args.myBuilds ?? [];
  const library = sharedBuildsOf(data);

  if (library.length === 0) {
    const entries: CompareEntry[] = [];
    const seenKeys = new Set<string>();
    const addSaved = (build: Build) => {
      if (entries.length >= limit) return;
      const key = formatCompareKey('mine', build.id);
      if (!key || seenKeys.has(key)) return;
      seenKeys.add(key);
      entries.push(myBuildEntry(build));
    };
    if (args.anchor) addSaved(args.anchor);
    for (const build of sortedMyBuilds(myBuilds)) addSaved(build);
    if (entries.length === 0) return { entries: [], anchorKey: null };
    return { entries, anchorKey: entries[0].key };
  }

  let anchorEntry: CompareEntry | null = null;
  if (args.anchor) {
    anchorEntry = myBuildEntry(args.anchor);
  } else {
    const latest = latestMyBuild(myBuilds);
    if (latest) anchorEntry = myBuildEntry(latest);
  }
  if (!anchorEntry) {
    const [defaultAnchor] = defaultSharedAnchors(data, index, 1);
    if (defaultAnchor) anchorEntry = sharedEntry(defaultAnchor);
  }
  if (!anchorEntry) return { entries: [], anchorKey: null };

  const entries: CompareEntry[] = [anchorEntry];
  if (entries.length >= limit) return { entries, anchorKey: anchorEntry.key };

  const usedKeys = new Set(entries.map((entry) => normalizeCompareKey(entry.key) ?? entry.key));
  const usedSharedIds = new Set<string>();
  for (const entry of entries) {
    if (entry.record?.id) usedSharedIds.add(entry.record.id);
    if (entry.build.originSharedId) usedSharedIds.add(entry.build.originSharedId);
  }

  // Ask for every candidate so experimental builds filtered below cannot crowd out clean ones.
  const suggestions = suggestRelevantLibrary(anchorEntry.build, data, index, library.length, {
    coverageOf: args.coverageOf,
    coverageByRecord: args.coverageByRecord,
    preferCoverage: args.preferCoverage,
    excludeKeys: usedKeys,
    excludeSharedIds: usedSharedIds,
  });
  const hasCleanLibrary = library.some((record) => !record.experimental);

  for (const suggestion of suggestions) {
    if (entries.length >= limit) break;
    const record = suggestion.record;
    // Never auto-fill an experimental build while any clean shared build exists.
    if (hasCleanLibrary && record.experimental) continue;
    if (usedSharedIds.has(record.id)) continue;
    const key = formatCompareKey('library', record.id);
    if (!key || usedKeys.has(key)) continue;
    entries.push(sharedEntry(record));
    usedKeys.add(key);
    usedSharedIds.add(record.id);
  }
  return { entries, anchorKey: anchorEntry.key };
}

export type ComparePickDiagnosticReason =
  | 'invalid'
  | 'duplicate'
  | 'limit'
  | 'localOnly'
  | 'unavailable'
  | 'dedupedOrigin';

export interface ComparePickDiagnostic {
  /** Canonical key (or raw text for malformed picks). */
  key: string;
  reason: ComparePickDiagnosticReason;
  /** Human-readable recovery text for the inline banner. */
  message: string;
  /** Display name when the key resolved to something (deduped origin / limit). */
  name?: string;
  /** Name of the entry that already represents the same origin (dedupedOrigin only). */
  otherName?: string;
}

export interface CompareResolution {
  entries: CompareEntry[];
  diagnostics: ComparePickDiagnostic[];
  resolvedKeys: string[];
}

/** Deterministic saved-build ordering used by Compare pickers and "Compare my saved builds". */
export function orderSavedBuildsForCompare(builds: Build[]): Build[] {
  return sortedMyBuilds((builds ?? []).filter((b) => !!b && typeof b.id === 'string' && !!b.id));
}

/** Canonical keys (`mine:<id>`) for the most recently updated saved builds, capped at `limit`. */
export function savedBuildKeysForCompare(builds: Build[], limit = 3): string[] {
  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : 3;
  if (max === 0) return [];
  const out: string[] = [];
  for (const build of orderSavedBuildsForCompare(builds)) {
    const key = formatCompareKey('mine', build.id);
    if (!key) continue;
    out.push(key);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Resolve persisted/URL compare keys with diagnostics.
 *
 * Same resolution rules as `resolveCompareEntries`: first occurrence wins, malformed keys are
 * skipped, and a saved build and its shared origin record are never both emitted. In addition
 * every dropped/merged pick is reported:
 *   - `localOnly`: `mine:<id>` was not found on this device (deleted or shared link from another device)
 *   - `unavailable`: `lib:<id>` is not in the approved shared library (removed/retired)
 *   - `dedupedOrigin`: entry duplicates the shared origin already represented by another pick
 *   - `duplicate`: same key listed more than once
 *   - `limit`: valid pick beyond the Compare cap
 *   - `invalid`: malformed key
 */
export function resolveCompareEntriesDetailed(
  keys: string[],
  myBuilds: Build[],
  data: AppData,
  limit = 3,
): CompareResolution {
  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : limit === Infinity ? Infinity : 3;
  const library = sharedBuildsOf(data);
  const builds = myBuilds ?? [];
  const buildsById = new Map<string, Build>();
  for (const build of builds) if (build && typeof build.id === 'string') buildsById.set(build.id, build);
  const libraryById = new Map<string, SharedBuildRecord>();
  for (const record of library) if (record && typeof record.id === 'string') libraryById.set(record.id, record);

  const entries: CompareEntry[] = [];
  const diagnostics: ComparePickDiagnostic[] = [];
  const attemptedKeys = new Set<string>();
  const selectedSharedIds = new Set<string>();
  const selectedOriginIds = new Set<string>();
  const rawList = Array.isArray(keys) ? keys : [];

  for (const raw of rawList) {
    const parsed = parseCompareKey(raw);
    if (!parsed) {
      const text = typeof raw === 'string' ? raw.trim() : '';
      const seen = diagnostics.some((d) => d.reason === 'invalid' && d.key === text);
      if (!seen) {
        diagnostics.push({
          key: text,
          reason: 'invalid',
          message: text ? `Ignored malformed pick “${text}”.` : 'Ignored an empty pick.',
        });
      }
      continue;
    }
    const key = formatCompareKey(parsed.source, parsed.id);
    if (!key) continue;
    if (attemptedKeys.has(key)) {
      diagnostics.push({ key, reason: 'duplicate', message: `“${key}” was listed more than once; duplicates were merged.` });
      continue;
    }
    attemptedKeys.add(key);

    if (parsed.source === 'mine') {
      const build = buildsById.get(parsed.id);
      if (!build) {
        diagnostics.push({
          key,
          reason: 'localOnly',
          message: `Saved build “${parsed.id}” is stored only on another device (or was deleted here). Saved builds stay local unless embedded as share codes.`,
        });
        continue;
      }
      const name = build.name || 'Untitled build';
      // Resolve origin through the live library so originSharedId aliases canonicalize.
      const originRecord = sharedOriginOf(data, build);
      const originId = originRecord?.id ?? build.originSharedId ?? null;
      if (originId && selectedSharedIds.has(originId)) {
        const other = entries.find((entry) => entry.record?.id === originId);
        diagnostics.push({
          key,
          name,
          otherName: other?.name ?? originId,
          reason: 'dedupedOrigin',
          message: `“${name}” was skipped because its shared origin${other?.name ? ` “${other.name}”` : ''} is already included.`,
        });
        continue;
      }
      if (entries.length >= max) {
        diagnostics.push({
          key,
          name,
          reason: 'limit',
          message: `“${name}” was left out because Compare holds at most ${max} builds.`,
        });
        continue;
      }
      if (originId) selectedOriginIds.add(originId);
      entries.push(myBuildEntry(build));
    } else {
      const record = libraryById.get(parsed.id);
      if (!record) {
        diagnostics.push({
          key,
          reason: 'unavailable',
          message: `Shared build “${parsed.id}” is not available in the approved shared library (removed or old link).`,
        });
        continue;
      }
      const name = record.name || 'Shared build';
      // A selected saved build or another shared record already represents this origin.
      if (selectedSharedIds.has(record.id) || selectedOriginIds.has(record.id)) {
        const viaMine = selectedOriginIds.has(record.id);
        const other = entries.find((entry) => (entry.record?.id ?? sharedOriginOf(data, entry.build)?.id ?? entry.build.originSharedId) === record.id);
        diagnostics.push({
          key,
          name,
          otherName: other?.name,
          reason: 'dedupedOrigin',
          message: viaMine
            ? `“${name}” was skipped because its saved copy${other?.name ? ` “${other.name}”` : ''} already represents this shared origin.`
            : `“${name}” was skipped because “${other?.name ?? 'another build'}” with the same shared origin is already included.`,
        });
        continue;
      }
      if (entries.length >= max) {
        diagnostics.push({
          key,
          name,
          reason: 'limit',
          message: `“${name}” was left out because Compare holds at most ${max} builds.`,
        });
        continue;
      }
      selectedSharedIds.add(record.id);
      entries.push(sharedEntry(record));
    }
  }
  return { entries, diagnostics, resolvedKeys: entries.map((entry) => entry.key) };
}

/**
 * Resolve persisted compare keys to live entries against current data. Missing/deleted builds,
 * malformed keys and retired `lib:community:*` keys are skipped. A saved build and its shared origin
 * record are never both emitted: whichever appears first in the key list wins.
 * Defaults to Compare's max of 3 entries; pass Infinity to resolve every valid key.
 */
export function resolveCompareEntries(
  keys: string[],
  myBuilds: Build[],
  data: AppData,
  limit = 3,
): CompareEntry[] {
  return resolveCompareEntriesDetailed(keys, myBuilds, data, limit).entries;
}
