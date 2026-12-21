import type { AppData, Build, CommunityBuildRecord, DataIndexes } from './types';

export interface CompareEntry {
  key: string;
  source: 'mine' | 'library';
  name: string;
  subtitle: string;
  build: Build;
  record?: CommunityBuildRecord;
}

export interface LibrarySuggestion {
  record: CommunityBuildRecord;
  score: number;
  reasons: string[];
}

export function communityEntry(record: CommunityBuildRecord): CompareEntry {
  const build: Build = { ...record.build, name: record.name, originCommunityId: record.id };
  return {
    key: `lib:${record.id}`,
    source: 'library',
    name: record.name,
    subtitle: `${record.specName ?? 'Any specialization'} · by ${record.author}${record.rd != null ? ` · RD ${record.rd}` : ''}`,
    build,
    record,
  };
}

export function myBuildEntry(build: Build): CompareEntry {
  return {
    key: `mine:${build.id}`,
    source: 'mine',
    name: build.name || 'Untitled build',
    subtitle: 'My build · saved in this browser',
    build,
  };
}

function partyTraitIds(build: Build, index: DataIndexes): Set<string> {
  const out = new Set<string>();
  for (const slot of build.party || []) {
    const p = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
    const f = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
    if (p?.traitId) out.add(p.traitId);
    if (f?.traitId) out.add(f.traitId);
    if (slot.artifactTraitId) out.add(slot.artifactTraitId);
    if (slot.nether?.enabled) for (const nt of slot.nether.traitIds || []) if (nt) out.add(nt);
  }
  return out;
}

function partyCreatureIds(build: Build): Set<string> {
  const out = new Set<string>();
  for (const slot of build.party || []) {
    if (slot.creatureId) out.add(slot.creatureId);
    if (slot.fusionId) out.add(slot.fusionId);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Compare key + persistence helpers
// ---------------------------------------------------------------------------

/** A compare key is either `mine:<buildId>` or `lib:<communityRecordId>`. */
export type CompareKeyParsed =
  | { source: 'mine'; id: string }
  | { source: 'library'; id: string };

/** Parse a compare key such as `mine:build_1` or `lib:community:chain-lightning-evoker`. */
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
 * Encode compare picks as `?b=mine:<id>,lib:<id>` (or '' when there are no valid keys).
 * Colons/commas inside ids are percent-encoded so ids round-trip safely.
 */
export function serializeCompareSearch(keys: string[]): string {
  const normalized = normalizeCompareKeys(keys);
  if (normalized.length === 0) return '';
  const encoded = normalized.map((key) => {
    const parsed = parseCompareKey(key)!;
    const prefix = parsed.source === 'mine' ? 'mine' : 'lib';
    // Keep ':' readable inside ids (e.g. community:chain-lightning-evoker) while escaping delimiters like ','.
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
  coverageOf?: (record: CommunityBuildRecord) => number | null | undefined;
  /** Optional modeled-coverage map keyed by community record id (0-100). */
  coverageByRecord?: CompareCoverageMap;
  /** Set false to rank on confidence + similarity alone. Defaults to true. */
  preferCoverage?: boolean;
  /** Compare keys already picked (`lib:<id>`); matching library records are skipped. */
  excludeKeys?: Iterable<string>;
  /** Community record ids to skip (used to keep a copied My build's origin out of suggestions). */
  excludeCommunityIds?: Iterable<string>;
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

function coverageForRecord(record: CommunityBuildRecord, options?: SuggestRelevantOptions): number | null {
  if (!options) return null;
  const fromMap = lookupCoverageMap(options.coverageByRecord, record.id);
  if (fromMap != null) return fromMap;
  if (options.coverageOf) return finiteNumberOrNull(options.coverageOf(record));
  return null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function originRecordFor(anchor: Build, data: AppData): CommunityBuildRecord | null {
  if (!anchor.originCommunityId) return null;
  return (data.communityBuilds?.builds ?? []).find((b) => b.id === anchor.originCommunityId) ?? null;
}

function compareRecordNames(a: CommunityBuildRecord, b: CommunityBuildRecord): number {
  return a.name.localeCompare(b.name) || a.id.localeCompare(b.id);
}

/**
 * Relevant community builds for an anchor build: same specialization, shared creatures/traits/fusions,
 * and similar author-stated stage / Realm Depth. Deterministic ranking for the Compare view.
 *
 * Ranking formula (scores are rounded to 0.1 only after the positive check):
 *   Similarity: same spec +50 (any-spec +8); shared creatures +9 each; shared traits +4 each (cap +24);
 *     same stage +12 and RD proximity up to +10 when the anchor has a community origin;
 *     encoded-extras proxy up to +4 (min(4, (anointments + relics + artifact traits) / 4)).
 *   Guardrails (applied before similarity decides close calls):
 *     confidence: 2.0 +28, 2.0-era +12, legacy +0; experimental builds -45.
 *     modeled coverage (when coverageOf / coverageByRecord is supplied and preferCoverage !== false):
 *       with anchor coverage known: clamp((candidate - anchor) * 0.35, -14, +20);
 *       with anchor coverage unknown: clamp((candidate - 60) * 0.30, -9, +15).
 *     The extras proxy is the built-in fallback when no caller coverage is provided.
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

  const library = data.communityBuilds?.builds ?? [];
  const anchorOrigin = originRecordFor(anchor, data);
  const anchorCreatures = partyCreatureIds(anchor);
  const anchorTraits = partyTraitIds(anchor, index);
  const anchorSpec = anchor.specializationId ? index.specById.get(anchor.specializationId)?.id ?? null : null;

  const excludeKeys = new Set<string>();
  for (const key of options.excludeKeys ?? []) {
    const normalized = normalizeCompareKey(key);
    if (normalized) excludeKeys.add(normalized);
  }
  const excludeCommunityIds = new Set<string>();
  for (const id of options.excludeCommunityIds ?? []) {
    if (typeof id === 'string' && id) excludeCommunityIds.add(id);
  }
  if (anchor.originCommunityId) excludeCommunityIds.add(anchor.originCommunityId);
  if (anchorOrigin) excludeCommunityIds.add(anchorOrigin.id);

  const preferCoverage = options.preferCoverage !== false;
  let anchorCoverage: number | null = null;
  if (preferCoverage) {
    if (anchorOrigin) anchorCoverage = coverageForRecord(anchorOrigin, options);
    if (anchorCoverage == null && anchor.originCommunityId) {
      anchorCoverage = lookupCoverageMap(options.coverageByRecord, anchor.originCommunityId);
    }
    if (anchorCoverage == null) anchorCoverage = lookupCoverageMap(options.coverageByRecord, anchor.id);
  }

  const scored: LibrarySuggestion[] = [];
  for (const record of library) {
    if (anchorOrigin && record.id === anchorOrigin.id) continue;
    if (excludeCommunityIds.has(record.id)) continue;
    if (excludeKeys.has(formatCompareKey('library', record.id))) continue;

    let score = 0;
    const reasons: string[] = [];

    // Specialization match (similarity)
    if (anchorSpec && record.specId === anchorSpec) {
      score += 50;
      reasons.push(`same specialization (${record.specName})`);
    } else if (record.anySpec) {
      score += 8;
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

    // Similar author-stated stage / RD (similarity; only meaningful when the anchor came from the library)
    if (anchorOrigin) {
      if (anchorOrigin.stage === record.stage && record.stage !== 'unknown') {
        score += 12;
        reasons.push(`same stage (${record.stageLabel})`);
      }
      if (anchorOrigin.rd != null && record.rd != null) {
        const diff = Math.abs(anchorOrigin.rd - record.rd);
        score += Math.max(0, 10 - Math.min(10, diff / 20));
        if (diff <= 25) reasons.push('similar tested Realm Depth');
      }
    }

    // Encoded-extras completeness proxy (also the fallback when no modeled coverage is supplied)
    const enc = (record.extras?.anointmentCount ?? 0) + (record.extras?.relicCount ?? 0) + (record.extras?.artifactTraitCount ?? 0);
    score += Math.min(4, enc / 4);

    // Guardrail: current-era / confidence tier before similarity decides the order.
    if (record.confidence === '2.0') {
      score += 28;
      reasons.push('2.0 · high confidence');
    } else if (record.confidence === '2.0-era') {
      score += 12;
      reasons.push('2.0-era · medium confidence');
    }
    if (record.experimental) {
      // Experimental entries are flagged theorycraft; keep them well below clean builds and always say so.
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
    if (reasons.length === 0) {
      reasons.push(record.anySpec ? 'any-specialization build' : 'community library build');
    }
    scored.push({ record, score: Math.round(score * 10) / 10, reasons });
  }

  scored.sort((a, b) => b.score - a.score || compareRecordNames(a.record, b.record));
  return scored.slice(0, max);
}

// ---------------------------------------------------------------------------
// Defaults + initial selection
// ---------------------------------------------------------------------------

function defaultAnchorTier(record: CommunityBuildRecord): number {
  if (record.confidence === '2.0' && !record.experimental) return 0;
  if (record.confidence === '2.0-era' && !record.experimental) return 1;
  if (!record.experimental) return 2;
  return 3;
}

function boundedCount(value: unknown, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, value));
}

function defaultAnchorQuality(record: CommunityBuildRecord, index: DataIndexes): number {
  const extras = record.extras ?? ({} as CommunityBuildRecord['extras']);
  let score = 0;
  // Clean, complete imports make better starting points for side-by-side comparison.
  score += boundedCount(extras.creatureCount, 6) * 2;
  score += boundedCount(extras.fusionCount, 6);
  score += boundedCount(extras.anointmentCount, 5) * 2;
  score += boundedCount(extras.relicCount, 6);
  score += boundedCount(extras.artifactTraitCount, 6);
  score += boundedCount(extras.netherTraitCount, 3);
  score -= boundedCount(Array.isArray(extras.missing) ? extras.missing.length : 0, 4) * 2;

  // Specific matches are more useful defaults than generic any-specialization threads.
  const specKnown = !!record.specId && !!index?.specById?.has(record.specId);
  if (!record.anySpec && specKnown) score += 8;

  // Prefer named build guides over question/comment threads.
  const name = record.name || '';
  if (/[:(]|—|–/.test(name) && !/^(comment build|what'?s the best|help|need |question|why |working on|stuck|should my|build destroyed)/i.test(name)) {
    score += 3;
  }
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
 * Pick clean default community anchors for global /compare when the user has no saved builds.
 * Prefers 2.0 non-experimental records with complete extras and valid references, then 2.0-era,
 * then other non-experimental. Experimental builds are excluded whenever any non-experimental
 * community build exists, and used only when the library has no non-experimental candidates at all.
 * Deterministic; diversifies specializations when n > 1 and enough distinct specs exist.
 * Never throws on empty/broken data.
 */
export function defaultCommunityAnchors(data: AppData, index: DataIndexes, n = 1): CommunityBuildRecord[] {
  const want = Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 1;
  if (want === 0) return [];
  const library = data.communityBuilds?.builds ?? [];
  if (library.length === 0) return [];

  // Never mix experimental theorycraft into clean defaults while any non-experimental build exists.
  const clean = library.filter((record) => !record.experimental);
  const pool = clean.length > 0 ? clean : library;

  const ranked: CommunityBuildRecord[] = [];
  for (let tier = 0; tier <= 3; tier += 1) {
    const group = pool
      .filter((record) => defaultAnchorTier(record) === tier)
      .map((record) => ({ record, score: defaultAnchorQuality(record, index) }))
      .sort((a, b) => b.score - a.score || compareRecordNames(a.record, b.record))
      .map((entry) => entry.record);
    ranked.push(...group);
  }
  if (ranked.length === 0) return [];

  const picked: CommunityBuildRecord[] = [];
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
  /** Per-build Compare anchor (saved My build). Takes precedence over myBuilds. */
  anchor?: Build | null;
  /** Saved My builds; when no anchor is passed the most recently updated build becomes the anchor. */
  myBuilds?: Build[];
  data: AppData;
  index: DataIndexes;
  /** Maximum entries including the anchor. Defaults to 3 and is clamped to 1..3 (Compare max). */
  limit?: number;
  coverageOf?: (record: CommunityBuildRecord) => number | null | undefined;
  coverageByRecord?: CompareCoverageMap;
  preferCoverage?: boolean;
}

export interface InitialCompareSelection {
  entries: CompareEntry[];
  anchorKey: string | null;
}

function latestMyBuild(builds: Build[]): Build | null {
  if (builds.length === 0) return null;
  const sorted = [...builds].sort((a, b) =>
    (b.updatedAt || '').localeCompare(a.updatedAt || '') ||
    (b.createdAt || '').localeCompare(a.createdAt || '') ||
    (a.name || '').localeCompare(b.name || '') ||
    (a.id || '').localeCompare(b.id || ''),
  );
  return sorted[0] ?? null;
}

/**
 * Initial Compare selection (pure, deterministic):
 *   1. explicit anchor when supplied (per-build Compare route);
 *   2. else the most recently updated saved My build (global /compare);
 *   3. else a clean default community anchor (global /compare with no saved builds).
 * Then fills remaining slots (up to limit, default 3 = anchor + 2) with relevant community
 * suggestions. Other My builds are deliberately never auto-filled: the user can add them from
 * the My builds picker, and auto-comparing the user's own builds would silently crowd out
 * relevant community reference points. A My build anchor's origin library record is never
 * suggested alongside it.
 */
export function initialCompareSelection(args: InitialCompareSelectionArgs): InitialCompareSelection {
  const { data, index } = args;
  const rawLimit = args.limit == null ? 3 : Number.isFinite(args.limit) ? Math.floor(args.limit) : 3;
  const limit = Math.max(1, Math.min(3, rawLimit));

  let anchorEntry: CompareEntry | null = null;
  if (args.anchor) {
    anchorEntry = myBuildEntry(args.anchor);
  } else {
    const latest = latestMyBuild(args.myBuilds ?? []);
    if (latest) anchorEntry = myBuildEntry(latest);
  }
  if (!anchorEntry) {
    const [defaultAnchor] = defaultCommunityAnchors(data, index, 1);
    if (defaultAnchor) anchorEntry = communityEntry(defaultAnchor);
  }
  if (!anchorEntry) return { entries: [], anchorKey: null };

  const entries: CompareEntry[] = [anchorEntry];
  if (entries.length >= limit) return { entries, anchorKey: anchorEntry.key };

  const usedKeys = new Set(entries.map((entry) => normalizeCompareKey(entry.key) ?? entry.key));
  const usedCommunityIds = new Set<string>();
  for (const entry of entries) {
    if (entry.record?.id) usedCommunityIds.add(entry.record.id);
    if (entry.build.originCommunityId) usedCommunityIds.add(entry.build.originCommunityId);
  }

  const suggestions = suggestRelevantLibrary(anchorEntry.build, data, index, limit - entries.length, {
    coverageOf: args.coverageOf,
    coverageByRecord: args.coverageByRecord,
    preferCoverage: args.preferCoverage,
    excludeKeys: usedKeys,
    excludeCommunityIds: usedCommunityIds,
  });

  for (const suggestion of suggestions) {
    if (entries.length >= limit) break;
    const id = suggestion.record.id;
    if (usedCommunityIds.has(id)) continue;
    const key = formatCompareKey('library', id);
    if (!key || usedKeys.has(key)) continue;
    const entry = communityEntry(suggestion.record);
    entries.push(entry);
    usedKeys.add(key);
    usedCommunityIds.add(id);
  }
  return { entries, anchorKey: anchorEntry.key };
}

/**
 * Resolve persisted compare keys to live entries against current data. Missing/deleted builds
 * and malformed keys are skipped. A My build and its origin library record are never both emitted:
 * whichever appears first in the key list wins. Defaults to Compare's max of 3 entries; pass
 * Infinity to resolve every valid key.
 */
export function resolveCompareEntries(
  keys: string[],
  myBuilds: Build[],
  data: AppData,
  limit = 3,
): CompareEntry[] {
  const max = Number.isFinite(limit) ? Math.max(0, Math.floor(limit)) : limit === Infinity ? Infinity : 3;
  if (max === 0) return [];
  const library = data.communityBuilds?.builds ?? [];
  const builds = myBuilds ?? [];
  const entries: CompareEntry[] = [];
  const seenKeys = new Set<string>();
  const selectedLibraryIds = new Set<string>();
  const selectedOriginIds = new Set<string>();

  for (const raw of normalizeCompareKeys(keys)) {
    if (entries.length >= max) break;
    const parsed = parseCompareKey(raw);
    if (!parsed) continue;
    if (parsed.source === 'mine') {
      const build = builds.find((b) => b.id === parsed.id);
      if (!build) continue;
      const key = formatCompareKey('mine', build.id);
      if (seenKeys.has(key)) continue;
      // Its origin library record was already selected; do not add the copy on top of it.
      if (build.originCommunityId && selectedLibraryIds.has(build.originCommunityId)) continue;
      seenKeys.add(key);
      if (build.originCommunityId) selectedOriginIds.add(build.originCommunityId);
      entries.push(myBuildEntry(build));
    } else {
      const record = library.find((r) => r.id === parsed.id);
      if (!record) continue;
      const key = formatCompareKey('library', record.id);
      if (seenKeys.has(key)) continue;
      // A selected My build already represents this community origin.
      if (selectedLibraryIds.has(record.id) || selectedOriginIds.has(record.id)) continue;
      seenKeys.add(key);
      selectedLibraryIds.add(record.id);
      entries.push(communityEntry(record));
    }
  }
  return entries;
}
