/**
 * Lightweight browser client for the optional Atlas community API (iru-api Cloudflare Worker).
 *
 * The static app stays fully functional with no backend: `public/api-config.json` holds
 * `{ "apiBaseUrl": "" }` by default, which disables every network call so callers fall back to
 * shared-shard snapshots and offline local receipts. When the owner deploys the Worker and
 * pastes its base URL into `api-config.json`, this client reads backend-native submissions,
 * anonymous votes, pending feeds and legacy cached GitHub reaction counts.
 *
 * Design rules:
 * - API fetch helpers never throw to callers; network/HTTP/timeout/shape failures resolve to
 *   `null` or a typed `{ ok: false, error }` result.
 * - Responses are cached in IndexedDB (`siralim-atlas-cache` / `kv`, keyed under
 *   `siralim-atlas.iru.*`; ballots stay in localStorage) and never in localStorage.
 *   `refresh` bypasses the local cache.
 * - Config is fetched once per session from `api-config.json` (relative to BASE_URL).
 */
import { normalizePersonalityId } from './personality';
import type {
  ArtifactPlan, Build, DataIndexes, GemPlan, NetherPlan, PartySlot, SharedBuildEvidence,
  SharedBuildExtras, SharedBuildReactions, SharedBuildRecord, SharedBuildRevision,
} from './types';
import { stageFilterFor } from './sharedBuilds';
import { normalizeManualGemSlotBonus } from './gems';
import { sanitizeBuildItemNotes, sanitizeItemNotes } from './itemNotes';
import { sanitizeBuildMacros, sanitizeMacros } from './macros';
import { sanitizeAcquisitionDone, sanitizeBuildAcquisitionDone } from './acquisition';
import { idbDelete, idbEntries, idbGet, idbSet, type IdbKvBackend } from './idbStore';
import { isIruCacheStorageKey } from './storageKeys';

export const IRU_API_CONFIG_FILE = 'api-config.json';
export const DEFAULT_IRU_API_TIMEOUT_MS = 3000;
export const DEFAULT_IRU_API_SUBMIT_TIMEOUT_MS = 12000;
export const IRU_API_CACHE_TTL_MS = 60 * 60 * 1000;
export const IRU_API_MAX_BATCH = 100;
export const IRU_API_MAX_PENDING = 60;
/** Every temporary API cache / ballot key lives under this prefix (never backed up). */
export const IRU_API_CACHE_PREFIX = 'siralim-atlas.iru.';
export const IRU_VOTE_CACHE_PREFIX = 'siralim-atlas.iru.votes.v1:';
export const IRU_PENDING_CACHE_KEY = 'siralim-atlas.iru.pending.v1';
export const IRU_SUBMISSION_CACHE_PREFIX = 'siralim-atlas.iru.submission.v1:';
export const IRU_SUBMISSION_VOTE_CACHE_PREFIX = 'siralim-atlas.iru.subvotes.v1:';
export const IRU_BALLOT_STORAGE_PREFIX = 'siralim-atlas.iru.ballots.v1:';
export const DEFAULT_ATLAS_REPO = 'IrulanSB/siralim-atlas';

// ---------------------------------------------------------------------------
// Reaction helpers
// ---------------------------------------------------------------------------

export const REACTION_FIELDS = [
  'up',
  'down',
  'heart',
  'laugh',
  'hooray',
  'confused',
  'rocket',
  'eyes',
] as const;

export type ReactionField = (typeof REACTION_FIELDS)[number];
export type ReactionCounts = Record<ReactionField, number>;

export interface ReactionMeta {
  field: ReactionField;
  emoji: string;
  label: string;
}

/** Reaction order + display metadata shared by rows, modals and tests. */
export const REACTION_META: readonly ReactionMeta[] = [
  { field: 'up', emoji: '👍', label: 'Up' },
  { field: 'down', emoji: '👎', label: 'Down' },
  { field: 'heart', emoji: '❤️', label: 'Heart' },
  { field: 'laugh', emoji: '😄', label: 'Laugh' },
  { field: 'hooray', emoji: '🎉', label: 'Hooray' },
  { field: 'confused', emoji: '😕', label: 'Confused' },
  { field: 'rocket', emoji: '🚀', label: 'Rocket' },
  { field: 'eyes', emoji: '👀', label: 'Eyes' },
];

const GITHUB_REACTION_ALIASES: Record<string, ReactionField> = {
  '+1': 'up',
  up: 'up',
  thumbsup: 'up',
  '-1': 'down',
  down: 'down',
  thumbsdown: 'down',
  heart: 'heart',
  laugh: 'laugh',
  hooray: 'hooray',
  confused: 'confused',
  rocket: 'rocket',
  eyes: 'eyes',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return 0;
  return Math.min(Math.floor(value), Number.MAX_SAFE_INTEGER);
}

function toPositiveInt(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string' && /^\d{1,15}$/.test(value.trim())) {
    const n = Number(value.trim());
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}

function reactionFieldFromValue(value: unknown): ReactionField | null {
  if (typeof value !== 'string') return null;
  const key = value.trim().toLowerCase();
  if (!key) return null;
  return GITHUB_REACTION_ALIASES[key] ?? null;
}

export function zeroReactionCounts(): ReactionCounts {
  return { up: 0, down: 0, heart: 0, laugh: 0, hooray: 0, confused: 0, rocket: 0, eyes: 0 };
}

/**
 * Normalizes GitHub reaction arrays (`[{ content: '+1' }]` or plain strings) and
 * aggregated reaction objects (GitHub keys `+1`/`-1` or normalized `up`/`down`, flat or
 * nested under `reactions`) into bounded non-negative counts. Unknown values are ignored.
 */
export function normalizeReactions(raw: unknown): ReactionCounts {
  const counts = zeroReactionCounts();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      let field: ReactionField | null = null;
      if (typeof item === 'string') field = reactionFieldFromValue(item);
      else if (isRecord(item)) {
        field = reactionFieldFromValue(item.content) ?? reactionFieldFromValue(item.reaction) ?? reactionFieldFromValue(item.type);
      }
      if (field) counts[field] += 1;
    }
    return counts;
  }
  if (isRecord(raw)) {
    if (Array.isArray(raw.reactions)) return normalizeReactions(raw.reactions);
    const source = isRecord(raw.reactions) ? raw.reactions : raw;
    for (const field of REACTION_FIELDS) {
      let value: unknown;
      if (field === 'up') value = source['+1'] !== undefined ? source['+1'] : source.up;
      else if (field === 'down') value = source['-1'] !== undefined ? source['-1'] : source.down;
      else value = source[field];
      counts[field] = toCount(value);
    }
  }
  return counts;
}

/** Net score: `up - down` (`+1` reactions minus `-1` reactions). */
export function netScore(raw: unknown): number {
  const counts = normalizeReactions(raw);
  return counts.up - counts.down;
}

/** Sum of all tracked reactions. */
export function reactionTotal(raw: unknown): number {
  const counts = normalizeReactions(raw);
  return REACTION_FIELDS.reduce((sum, field) => sum + counts[field], 0);
}

export interface ReactionEntry extends ReactionMeta {
  count: number;
}

/** Ordered reaction breakdown for compact UI grids (all 8 tracked reactions). */
export function reactionEntries(raw: unknown): ReactionEntry[] {
  const counts = normalizeReactions(raw);
  return REACTION_META.map((meta) => ({ ...meta, count: counts[meta.field] }));
}

// ---------------------------------------------------------------------------
// API response types
// ---------------------------------------------------------------------------

export interface AtlasVoteEntry extends ReactionCounts {
  /** Legacy GitHub issue number when the entry came from the issue-based API. */
  issueNumber?: number;
  /** Backend-native submission id / slug key when the entry came from the id-based API. */
  id?: string;
  total: number;
  net: number;
  capturedAt: string;
  stale: boolean;
  warning?: string;
  error?: string;
}

export type AtlasVoteMap = Record<string, AtlasVoteEntry>;

export interface PendingPreviewPartySlot {
  creatureId: string | null;
  fusionId: string | null;
  personality?: string | null;
}

export interface PendingPreview {
  formatVersion?: number | null;
  submissionId?: string | null;
  title?: string;
  name?: string;
  credit?: string;
  author?: string;
  stage?: string | null;
  specializationId?: string | null;
  specName?: string | null;
  rd?: number | null;
  testedRd?: number | null;
  tags?: string[];
  experimental?: boolean;
  summary?: string;
  description?: string;
  strategy?: string;
  commentary?: Record<string, string | string[] | undefined>;
  party?: PendingPreviewPartySlot[];
  partyCount?: number;
}

export interface PendingSubmission {
  /** Stable key: backend submission id, or `issue:<n>` for legacy issue-based items. */
  id?: string;
  /** Backend-native submission id (absent for legacy issue rows). */
  submissionId?: string;
  /** Legacy GitHub issue number (absent for backend-native rows). */
  issueNumber?: number;
  title: string;
  url: string;
  htmlUrl: string;
  author: string;
  createdAt: string;
  updatedAt: string;
  comments?: number;
  labels: string[];
  status?: string;
  slug?: string | null;
  reviewerNote?: string | null;
  votes: AtlasVoteEntry;
  preview?: PendingPreview;
  parseError?: string;
  /** Full build when supplied by a backend-native pending/detail payload. */
  build?: Build | null;
  evidence?: SharedBuildEvidence | null;
  revision?: number | null;
  supersedes?: string | null;
}

/** Live pending feed shape (backend-native or legacy issue rows). */
export interface AtlasPendingResult {
  pending: PendingSubmission[];
  generatedAt: string;
  stale: boolean;
  cached: boolean;
  repo: string;
}

// ---------------------------------------------------------------------------
// Backend-native submission types (POST/GET /v1/atlas/submissions)
// ---------------------------------------------------------------------------

export interface AtlasSubmissionMetaInput {
  title: string;
  credit: string;
  era: string;
  summary: string;
  strategy: string;
  turnOrder?: string;
  macros?: string;
  statPriorities?: string;
  tags?: string[];
  realmDepth?: number | null;
  supersedes?: string;
}

export interface AtlasSubmissionMeta extends AtlasSubmissionMetaInput {
  [key: string]: unknown;
}

export interface AtlasSubmissionDetail {
  id: string;
  status: string;
  slug?: string | null;
  meta: AtlasSubmissionMeta;
  build?: Build | null;
  preview?: PendingPreview;
  votes?: AtlasVoteEntry;
  reviewerNote?: string | null;
  reviewer?: string | null;
  createdAt?: string;
  updatedAt?: string;
  reviewedAt?: string | null;
  approvedAt?: string | null;
  revision?: number | null;
  publishedRevision?: number | null;
  supersedes?: string | null;
  revisionHistory?: SharedBuildRevision[];
  evidence?: SharedBuildEvidence | null;
}

export type AtlasApiResult<T> =
  | { ok: true; data: T; cached: boolean; stale: boolean }
  | { ok: false; error: string; status?: number; disabled?: boolean };

export type AtlasSubmitResult =
  | { ok: true; submission: AtlasSubmissionDetail; status: number }
  | {
    ok: false;
    error: string;
    reasonCode?: string;
    status?: number;
    fieldErrors?: Record<string, string>;
    disabled?: boolean;
  };

export interface AtlasSubmitRequest {
  build: Build;
  meta: AtlasSubmissionMetaInput;
  turnstileToken?: string | null;
  /** Optional approved target (slug or submission id) this revision supersedes. */
  supersedes?: string | null;
}

export type AtlasVoteChoice = 'up' | 'down' | null;

export interface AtlasVoteRequest {
  vote: AtlasVoteChoice;
  reaction?: string | null;
  ballotToken?: string | null;
  turnstileToken?: string | null;
}

export interface AtlasVoteResponse {
  ballotToken?: string | null;
  votes: AtlasVoteEntry;
  /** This ballot's stored choice as returned by the backend. */
  ballot?: { vote: 'up' | 'down' | null; reaction: string | null };
}

export interface AtlasBallotState {
  token: string;
  vote: 'up' | 'down' | null;
  reaction: string | null;
}

export interface AtlasHealthResult {
  ok: boolean;
  apiBaseUrl: string;
  status?: number;
  service?: string;
  turnstileSiteKey?: string;
  turnstileRequired?: boolean;
  disabled?: boolean;
}

export interface IruApiConfig {
  apiBaseUrl: string;
  turnstileSiteKey: string;
}

// ---------------------------------------------------------------------------
// Options / storage
// ---------------------------------------------------------------------------

export interface CacheStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
  key?(index: number): string | null;
  readonly length?: number;
}

export interface IruApiRequestOptions {
  /** Explicit base URL override (`''` or `null` disables the backend without reading config). */
  apiBaseUrl?: string | null;
  fetchImpl?: typeof fetch;
  /** localStorage-like storage for persistent ballots (never API response caches). */
  storage?: CacheStorage | null;
  /** Optional IndexedDB cache backend override (tests); `null` disables response caching. */
  cache?: IdbKvBackend | null;
  now?: () => number;
  timeoutMs?: number;
  cacheTtlMs?: number;
}

export interface IruApiConfigOptions {
  fetchImpl?: typeof fetch;
  configUrl?: string;
  timeoutMs?: number;
  /** Ignore and replace the in-memory cached config promise. */
  force?: boolean;
}

export interface FetchVotesOptions extends IruApiRequestOptions {
  refresh?: boolean;
}

export interface FetchPendingOptions extends IruApiRequestOptions {
  refresh?: boolean;
}

function defaultStorage(): CacheStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Access can throw in hardened/private contexts.
  }
  return null;
}

function resolveStorage(options: IruApiRequestOptions): CacheStorage | null {
  return options.storage === undefined ? defaultStorage() : options.storage;
}

function resolveFetch(options: { fetchImpl?: typeof fetch }): typeof fetch | null {
  if (options.fetchImpl) return options.fetchImpl;
  try {
    if (typeof fetch === 'function') return fetch.bind(globalThis);
  } catch {
    // ignore
  }
  return null;
}

// ---------------------------------------------------------------------------
// Base URL config (api-config.json, cached in memory)
// ---------------------------------------------------------------------------

let configPromise: Promise<IruApiConfig> | null = null;

const EMPTY_IRU_API_CONFIG: IruApiConfig = { apiBaseUrl: '', turnstileSiteKey: '' };

/** Clears the in-memory config/health caches (tests / explicit reloads). */
export function resetIruApiState(): void {
  configPromise = null;
  healthPromise = null;
  healthPromiseBase = '';
}

/** Validates and normalizes an apiBaseUrl; empty/invalid → ''. */
export function normalizeApiBaseUrl(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return '';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return '';
  const path = url.pathname.replace(/\/+$/, '');
  return `${url.origin}${path}`;
}

/** Path to api-config.json relative to the app base (BASE_URL-aware). */
export function resolveApiConfigUrl(baseUrl?: string): string {
  let base = baseUrl;
  if (base === undefined) {
    try {
      base = import.meta.env?.BASE_URL;
    } catch {
      base = undefined;
    }
  }
  const raw = typeof base === 'string' && base.trim() ? base.trim() : './';
  const withSlash = raw.endsWith('/') ? raw : `${raw}/`;
  return `${withSlash}${IRU_API_CONFIG_FILE}`;
}

function normalizeTurnstileSiteKey(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 200) return '';
  return trimmed;
}

async function loadApiConfig(options: IruApiConfigOptions): Promise<IruApiConfig> {
  const fetchImpl = resolveFetch(options);
  if (!fetchImpl) return { ...EMPTY_IRU_API_CONFIG };
  const url = options.configUrl ?? resolveApiConfigUrl();
  try {
    const res = await fetchWithTimeout(
      url,
      { method: 'GET', cache: 'no-store', headers: { Accept: 'application/json' } },
      options.timeoutMs ?? DEFAULT_IRU_API_TIMEOUT_MS,
      fetchImpl,
    );
    if (!res.ok) return { ...EMPTY_IRU_API_CONFIG };
    const body: unknown = await res.json();
    if (!isRecord(body)) return { ...EMPTY_IRU_API_CONFIG };
    const apiBaseUrl = normalizeApiBaseUrl(body.apiBaseUrl);
    const turnstileSiteKey = apiBaseUrl ? normalizeTurnstileSiteKey(body.turnstileSiteKey) : '';
    return { apiBaseUrl, turnstileSiteKey };
  } catch {
    return { ...EMPTY_IRU_API_CONFIG };
  }
}

function readIruApiConfig(options: IruApiConfigOptions = {}): Promise<IruApiConfig> {
  if (options.force) configPromise = null;
  if (!configPromise) configPromise = loadApiConfig(options).catch(() => ({ ...EMPTY_IRU_API_CONFIG }));
  return configPromise;
}

/**
 * Reads `api-config.json` once per session: `{ apiBaseUrl, turnstileSiteKey? }`.
 * Empty apiBaseUrl means backend disabled (offline/static mode).
 */
export function getIruApiConfig(options: IruApiConfigOptions = {}): Promise<IruApiConfig> {
  return readIruApiConfig(options);
}

/**
 * Reads the configured API base URL from `api-config.json` once per session.
 * Empty string means backend disabled (offline/static mode).
 */
export function getIruApiBaseUrl(options: IruApiConfigOptions = {}): Promise<string> {
  return readIruApiConfig(options).then((config) => config.apiBaseUrl);
}

async function resolveBaseUrl(options: IruApiRequestOptions): Promise<string> {
  if (Object.prototype.hasOwnProperty.call(options, 'apiBaseUrl') && options.apiBaseUrl !== undefined) {
    return normalizeApiBaseUrl(options.apiBaseUrl);
  }
  return getIruApiBaseUrl({ fetchImpl: options.fetchImpl, timeoutMs: options.timeoutMs });
}

// ---------------------------------------------------------------------------
// URL builders
// ---------------------------------------------------------------------------

function apiRoot(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

export function atlasVotesUrl(baseUrl: string, issueNumbers: readonly number[], refresh = false): string {
  const query = `issues=${issueNumbers.join(',')}${refresh ? '&refresh=1' : ''}`;
  return `${apiRoot(baseUrl)}/v1/atlas/votes?${query}`;
}

export function atlasVoteUrl(baseUrl: string, issueNumber: number, refresh = false): string {
  return `${apiRoot(baseUrl)}/v1/atlas/votes/${issueNumber}${refresh ? '?refresh=1' : ''}`;
}

export function atlasPendingUrl(baseUrl: string, refresh = false): string {
  return `${apiRoot(baseUrl)}/v1/atlas/pending${refresh ? '?refresh=1' : ''}`;
}

export function atlasSubmissionsUrl(baseUrl: string, status?: string): string {
  const root = `${apiRoot(baseUrl)}/v1/atlas/submissions`;
  return status ? `${root}?status=${encodeURIComponent(status)}` : root;
}

export function atlasSubmissionUrl(baseUrl: string, id: string): string {
  return `${apiRoot(baseUrl)}/v1/atlas/submissions/${encodeURIComponent(id)}`;
}

export function atlasSubmissionVoteUrl(baseUrl: string, id: string): string {
  return `${apiRoot(baseUrl)}/v1/atlas/submissions/${encodeURIComponent(id)}/vote`;
}

export function atlasVotesByIdsUrl(baseUrl: string, ids: readonly string[], refresh = false): string {
  const query = ids.map((id) => encodeURIComponent(id)).join(',');
  return `${apiRoot(baseUrl)}/v1/atlas/votes?ids=${query}${refresh ? '&refresh=1' : ''}`;
}

export function atlasHealthUrl(baseUrl: string): string {
  return `${apiRoot(baseUrl)}/health`;
}

// ---------------------------------------------------------------------------
// Fetch with timeout
// ---------------------------------------------------------------------------

/** Fetch wrapper with an AbortController timeout (~3s by default). */
export async function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs: number = DEFAULT_IRU_API_TIMEOUT_MS,
  fetchImpl?: typeof fetch,
): Promise<Response> {
  const doFetch = fetchImpl ?? resolveFetch({});
  if (!doFetch) throw new Error('fetch unavailable');
  const timeout = Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : DEFAULT_IRU_API_TIMEOUT_MS;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const request = controller
      ? doFetch(url, { ...init, signal: controller.signal })
      : doFetch(url, init);
    if (!controller) return await request;
    return await new Promise<Response>((resolve, reject) => {
      timer = setTimeout(() => {
        try {
          controller.abort();
        } catch {
          // ignore abort errors
        }
        reject(new Error('Request timed out'));
      }, timeout);
      request.then(
        (res) => {
          if (timer) clearTimeout(timer);
          resolve(res);
        },
        (err) => {
          if (timer) clearTimeout(timer);
          reject(err);
        },
      );
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

interface JsonResponse {
  ok: boolean;
  status: number;
  body: unknown;
}

async function requestJsonWithInit(
  url: string,
  options: IruApiRequestOptions,
  init: RequestInit,
): Promise<JsonResponse | null> {
  const fetchImpl = resolveFetch(options);
  if (!fetchImpl) return null;
  try {
    const res = await fetchWithTimeout(
      url,
      { cache: 'no-store', headers: { Accept: 'application/json', ...(init.headers ?? {}) }, ...init },
      options.timeoutMs ?? DEFAULT_IRU_API_TIMEOUT_MS,
      fetchImpl,
    );
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    return { ok: res.ok, status: res.status, body };
  } catch {
    return null;
  }
}

async function requestJson(
  url: string,
  options: IruApiRequestOptions,
): Promise<JsonResponse | null> {
  return requestJsonWithInit(url, options, { method: 'GET' });
}

async function postJson(
  url: string,
  payload: unknown,
  options: IruApiRequestOptions,
): Promise<JsonResponse | null> {
  return requestJsonWithInit(url, options, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
}

// ---------------------------------------------------------------------------
// Local cache (IndexedDB, 1h TTL, safe JSON; never writes localStorage)
// ---------------------------------------------------------------------------

interface CacheEnvelope {
  savedAt: number;
  data: unknown;
}

export function iruVoteCacheKey(issueNumber: number): string {
  return `${IRU_VOTE_CACHE_PREFIX}${issueNumber}`;
}

export function iruPendingCacheKey(): string {
  return IRU_PENDING_CACHE_KEY;
}

function cacheTtl(options: IruApiRequestOptions): number {
  const ttl = options.cacheTtlMs;
  return typeof ttl === 'number' && Number.isFinite(ttl) && ttl >= 0 ? ttl : IRU_API_CACHE_TTL_MS;
}

function removeLegacyLocalCacheKey(key: string, options: IruApiRequestOptions): void {
  const storage = resolveStorage(options);
  if (!storage?.removeItem) return;
  if (!isIruCacheStorageKey(key)) return;
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }
}

async function cacheGet(key: string, options: IruApiRequestOptions): Promise<string | null> {
  if (options.cache === null) return null;
  try {
    if (options.cache) return await options.cache.get(key);
    return await idbGet(key);
  } catch {
    return null;
  }
}

async function cacheSet(key: string, value: string, options: IruApiRequestOptions): Promise<void> {
  if (options.cache === null) return;
  try {
    if (options.cache) await options.cache.set(key, value);
    else await idbSet(key, value);
  } catch {
    // Quota/private-mode failures must never break the UI.
  }
}

async function cacheDeleteRaw(key: string, options: IruApiRequestOptions): Promise<void> {
  if (options.cache === null) return;
  try {
    if (options.cache) await options.cache.delete(key);
    else await idbDelete(key);
  } catch {
    // ignore
  }
}

async function cacheEntries(options: IruApiRequestOptions): Promise<Array<[string, string]>> {
  if (options.cache === null) return [];
  try {
    if (options.cache) return await options.cache.entries();
    return await idbEntries();
  } catch {
    return [];
  }
}

async function readCache(key: string, options: IruApiRequestOptions): Promise<unknown | null> {
  const raw = await cacheGet(key, options);
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    await removeCache(key, options);
    return null;
  }
  if (!isRecord(parsed)) return null;
  const savedAt = parsed.savedAt;
  if (typeof savedAt !== 'number' || !Number.isFinite(savedAt)) return null;
  const now = (options.now ?? Date.now)();
  const age = now - savedAt;
  if (age < 0) {
    // Clock moved backwards; treat as untrusted stale cache.
    return null;
  }
  if (age > cacheTtl(options)) {
    // Expired entries are stale-read fallbacks; cleanup/free-space sweeps prune them.
    return null;
  }
  return parsed.data ?? null;
}

async function writeCache(key: string, data: unknown, options: IruApiRequestOptions): Promise<void> {
  removeLegacyLocalCacheKey(key, options);
  const envelope: CacheEnvelope = { savedAt: (options.now ?? Date.now)(), data };
  await cacheSet(key, JSON.stringify(envelope), options);
}

async function removeCache(key: string, options: IruApiRequestOptions): Promise<void> {
  await cacheDeleteRaw(key, options);
  removeLegacyLocalCacheKey(key, options);
}

async function readCachedVote(issueNumber: number, options: IruApiRequestOptions): Promise<AtlasVoteEntry | null> {
  const raw = await readCache(iruVoteCacheKey(issueNumber), options);
  if (!raw) return null;
  const entry = normalizeVoteEntry(raw, issueNumber);
  if (!entry || entry.error) return null;
  return entry;
}

async function writeCachedVote(entry: AtlasVoteEntry, options: IruApiRequestOptions): Promise<void> {
  if (entry.error || !entry.issueNumber) return;
  await writeCache(iruVoteCacheKey(entry.issueNumber), entry, options);
}

async function readCachedPending(options: IruApiRequestOptions, allowExpired = false): Promise<AtlasPendingResult | null> {
  let raw: unknown = null;
  if (allowExpired) {
    const text = await cacheGet(IRU_PENDING_CACHE_KEY, options);
    if (text) {
      try {
        raw = JSON.parse(text);
      } catch {
        raw = null;
      }
    }
  } else {
    raw = await readCache(IRU_PENDING_CACHE_KEY, options);
  }
  if (!isRecord(raw)) return null;
  const data = allowExpired && isRecord(raw.data) ? raw.data : raw;
  if (!Array.isArray(data.pending)) return null;
  const repo = typeof data.repo === 'string' && data.repo.trim() ? data.repo.trim() : DEFAULT_ATLAS_REPO;
  return {
    pending: normalizePendingList(data.pending, repo),
    generatedAt: typeof data.generatedAt === 'string' ? data.generatedAt : '',
    stale: data.stale === true,
    cached: true,
    repo,
  };
}

/** Reads the cached pending list regardless of TTL (offline fallback). Never throws. */
export async function readAtlasPendingCache(options: IruApiRequestOptions = {}): Promise<AtlasPendingResult | null> {
  return readCachedPending(options, true);
}

/** Drops the cached pending list (IndexedDB + legacy localStorage key) so the next visit re-fetches. */
export async function invalidateAtlasPendingCache(
  storage: CacheStorage | null = defaultStorage(),
  options: { cache?: IdbKvBackend | null } = {},
): Promise<void> {
  await removeCache(IRU_PENDING_CACHE_KEY, { ...options, storage });
}

/** Drops one cached public submission detail (by id or slug) after an owner mutation. */
export async function invalidateAtlasSubmissionCache(
  id: string,
  options: IruApiRequestOptions = {},
): Promise<void> {
  const key = typeof id === 'string' ? id.trim() : '';
  if (!key) return;
  await removeCache(iruSubmissionCacheKey(key), options);
}

export function iruSubmissionCacheKey(id: string): string {
  return `${IRU_SUBMISSION_CACHE_PREFIX}${id}`;
}

export function iruSubmissionVoteCacheKey(id: string): string {
  return `${IRU_SUBMISSION_VOTE_CACHE_PREFIX}${id}`;
}

export function iruBallotStorageKey(submissionId: string): string {
  return `${IRU_BALLOT_STORAGE_PREFIX}${submissionId}`;
}

/**
 * Removes every API response cache entry (IndexedDB + legacy localStorage keys under
 * `siralim-atlas.iru.*`), preserving ballots, auth and cloudSync state. Returns removed count.
 */
export async function clearIruApiCache(
  storage: CacheStorage | null = defaultStorage(),
  options: { cache?: IdbKvBackend | null } = {},
): Promise<number> {
  let removed = 0;
  const entries = await cacheEntries(options);
  for (const [key] of entries) {
    if (!isIruCacheStorageKey(key)) continue;
    if (options.cache) {
      try { await options.cache.delete(key); removed += 1; } catch { /* ignore */ }
    } else {
      try { await idbDelete(key); removed += 1; } catch { /* ignore */ }
    }
  }
  if (storage) {
    try {
      if (typeof storage.key === 'function' && typeof storage.length === 'number') {
        const keys: string[] = [];
        for (let i = 0; i < storage.length; i += 1) {
          const key = storage.key(i);
          if (typeof key === 'string' && isIruCacheStorageKey(key)) keys.push(key);
        }
        for (const key of keys) {
          try {
            storage.removeItem?.(key);
            removed += 1;
          } catch {
            // ignore
          }
        }
      }
    } catch {
      // ignore hostile storage
    }
  }
  return removed;
}

// ---------------------------------------------------------------------------
// Normalizers
// ---------------------------------------------------------------------------

function emptyVoteEntry(issueNumber: number, capturedAt = ''): AtlasVoteEntry {
  return {
    issueNumber,
    ...zeroReactionCounts(),
    total: 0,
    net: 0,
    capturedAt,
    stale: false,
  };
}

/** Normalizes a vote entry (flat or nested under `reactions` / `votes`). */
export function normalizeVoteEntry(raw: unknown, fallbackIssueNumber?: number): AtlasVoteEntry | null {
  const record = isRecord(raw) ? raw : null;
  if (!record) return null;
  const nestedVotes = isRecord(record.votes) ? record.votes : null;
  const source = nestedVotes ?? record;
  const issueNumber =
    toPositiveInt(record.issueNumber)
    ?? (nestedVotes ? toPositiveInt(nestedVotes.issueNumber) : null)
    ?? (fallbackIssueNumber !== undefined ? toPositiveInt(fallbackIssueNumber) : null);
  if (!issueNumber) return null;
  const counts = normalizeReactions(source);
  const total = REACTION_FIELDS.reduce((sum, field) => sum + counts[field], 0);
  const entry: AtlasVoteEntry = {
    issueNumber,
    ...counts,
    total,
    net: counts.up - counts.down,
    capturedAt: typeof source.capturedAt === 'string' ? source.capturedAt : '',
    stale: source.stale === true,
  };
  if (typeof source.warning === 'string' && source.warning.trim()) entry.warning = source.warning.trim();
  if (typeof source.error === 'string' && source.error.trim()) entry.error = source.error.trim();
  return entry;
}

function safeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function normalizePreview(raw: unknown): PendingPreview | null {
  if (!isRecord(raw)) return null;
  const out: PendingPreview = {};
  if (raw.formatVersion === null) out.formatVersion = null;
  else if (typeof raw.formatVersion === 'number' && Number.isFinite(raw.formatVersion)) out.formatVersion = raw.formatVersion;
  if (raw.submissionId === null) out.submissionId = null;
  else if (typeof raw.submissionId === 'string') out.submissionId = raw.submissionId;
  for (const key of ['title', 'name', 'credit', 'author', 'summary', 'description', 'strategy'] as const) {
    if (typeof raw[key] === 'string') out[key] = raw[key] as string;
  }
  for (const key of ['stage', 'specializationId', 'specName'] as const) {
    if (raw[key] === null) out[key] = null;
    else if (typeof raw[key] === 'string') out[key] = raw[key] as string;
  }
  for (const key of ['rd', 'testedRd'] as const) {
    if (raw[key] === null) out[key] = null;
    else if (typeof raw[key] === 'number' && Number.isFinite(raw[key])) out[key] = raw[key] as number;
  }
  if (typeof raw.experimental === 'boolean') out.experimental = raw.experimental;
  if (typeof raw.partyCount === 'number' && Number.isFinite(raw.partyCount) && raw.partyCount >= 0) {
    out.partyCount = Math.floor(raw.partyCount);
  }
  if (Array.isArray(raw.tags)) {
    const tags: string[] = [];
    const seen = new Set<string>();
    for (const tag of raw.tags) {
      if (typeof tag !== 'string') continue;
      const t = tag.trim();
      if (!t || seen.has(t)) continue;
      seen.add(t);
      tags.push(t);
      if (tags.length >= 8) break;
    }
    out.tags = tags;
  }
  if (Array.isArray(raw.party)) {
    const party: PendingPreviewPartySlot[] = [];
    for (let i = 0; i < 6; i += 1) {
      const slot = raw.party[i];
      if (isRecord(slot)) {
        const personality = normalizePersonalityId(slot.personality);
        party.push({
          creatureId: typeof slot.creatureId === 'string' && slot.creatureId.trim() ? slot.creatureId.trim() : null,
          fusionId: typeof slot.fusionId === 'string' && slot.fusionId.trim() ? slot.fusionId.trim() : null,
          ...(personality !== undefined ? { personality } : {}),
        });
      } else if (typeof slot === 'string' && slot.trim()) {
        party.push({ creatureId: slot.trim(), fusionId: null });
      } else {
        party.push({ creatureId: null, fusionId: null });
      }
    }
    out.party = party;
  }
  if (isRecord(raw.commentary)) {
    const commentary: Record<string, string | string[] | undefined> = {};
    for (const [key, value] of Object.entries(raw.commentary)) {
      if (typeof value === 'string' && value.trim()) commentary[key] = value;
      else if (Array.isArray(value)) {
        const lines = value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
        if (lines.length > 0) commentary[key] = lines;
      }
    }
    out.commentary = commentary;
  }
  return out;
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function firstNonEmptyString(...values: unknown[]): string | null {
  for (const value of values) {
    const text = nonEmptyString(value);
    if (text) return text;
  }
  return null;
}

function numberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value.trim()))) return Number(value.trim());
  return null;
}

function parseMaybeJsonObject(value: unknown): Record<string, unknown> | null {
  if (isRecord(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed: unknown = JSON.parse(value);
      return isRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }
  return null;
}

function cleanStringList(raw: unknown, max = 20): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    const text = nonEmptyString(item);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
    if (out.length >= max) break;
  }
  return out;
}

/** Canonical status used by the UI: in_review | approved | needs_changes | declined | other. */
export function normalizeAtlasStatus(raw: unknown): string {
  const text = typeof raw === 'string' ? raw.trim().toLowerCase().replace(/[-\s]+/g, '_') : '';
  if (!text) return 'in_review';
  if (text === 'pending' || text === 'in_review' || text === 'review' || text === 'queued') return 'in_review';
  if (text === 'approved' || text === 'published') return 'approved';
  if (text === 'needs_changes' || text === 'changes_requested' || text === 'needs_changes_requested') return 'needs_changes';
  if (text === 'declined' || text === 'rejected' || text === 'removed') return 'declined';
  return text;
}

/** Returns the stable key for a pending/submission row. */
export function pendingSubmissionKey(item: Pick<PendingSubmission, 'id' | 'submissionId' | 'issueNumber'>): string {
  return nonEmptyString(item.id)
    ?? nonEmptyString(item.submissionId)
    ?? (typeof item.issueNumber === 'number' && item.issueNumber > 0 ? `issue:${item.issueNumber}` : '');
}

function emptyKeyedVote(id: string, capturedAt = ''): AtlasVoteEntry {
  return { id, ...zeroReactionCounts(), total: 0, net: 0, capturedAt, stale: false };
}

/**
 * Normalizes backend-native vote payloads `{ up, down, net, reactions }` (or a nested
 * `votes` object) into an AtlasVoteEntry keyed by submission id. Net is always up − down.
 */
export function normalizeSubmissionVote(raw: unknown, fallbackId?: string): AtlasVoteEntry | null {
  if (!isRecord(raw)) return null;
  const src = isRecord(raw.votes) ? raw.votes : raw;
  const id = firstNonEmptyString(src.id, src.submissionId, raw.id, raw.submissionId, fallbackId);
  const issueNumber = toPositiveInt(src.issueNumber) ?? toPositiveInt(raw.issueNumber);
  if (!id && !issueNumber) return null;
  const counts = zeroReactionCounts();
  const sources: Record<string, unknown>[] = [];
  if (isRecord(src.reactions)) sources.push(src.reactions);
  sources.push(src);
  const hasOwn = (rec: Record<string, unknown>, key: string) => Object.prototype.hasOwnProperty.call(rec, key);
  for (const field of REACTION_FIELDS) {
    const aliases: string[] = field === 'up' ? ['+1', 'up', 'thumbsup'] : field === 'down' ? ['-1', 'down', 'thumbsdown'] : [field];
    let found = false;
    for (const source of sources) {
      for (const key of aliases) {
        if (hasOwn(source, key)) {
          const value = source[key];
          if (typeof value === 'number' && Number.isFinite(value)) {
            counts[field] = toCount(value);
            found = true;
          } else {
            counts[field] = 0;
            found = true;
          }
          break;
        }
      }
      if (found) break;
    }
  }
  // reaction arrays / strings (e.g. { reactions: [{ reaction: 'heart' }] }) are added on top.
  if (Array.isArray(src.reactions)) {
    const extra = normalizeReactions(src.reactions);
    for (const field of REACTION_FIELDS) {
      counts[field] = Math.max(counts[field], extra[field]);
    }
  }
  const total = REACTION_FIELDS.reduce((sum, field) => sum + counts[field], 0);
  const entry: AtlasVoteEntry = {
    ...(id ? { id } : {}),
    ...(issueNumber ? { issueNumber } : {}),
    ...counts,
    total,
    net: counts.up - counts.down,
    capturedAt: typeof src.capturedAt === 'string' ? src.capturedAt : (typeof raw.capturedAt === 'string' ? raw.capturedAt : ''),
    stale: src.stale === true || raw.stale === true,
  };
  const warning = firstNonEmptyString(src.warning, raw.warning);
  const error = firstNonEmptyString(src.error, raw.error);
  if (warning) entry.warning = warning;
  if (error) entry.error = error;
  return entry;
}

function buildPreviewParty(build: Build | null | undefined): PendingPreviewPartySlot[] | undefined {
  if (!build || !Array.isArray(build.party)) return undefined;
  return build.party.slice(0, 6).map((slot) => {
    const personality = normalizePersonalityId(slot?.personality);
    return {
      creatureId: typeof slot?.creatureId === 'string' && slot.creatureId.trim() ? slot.creatureId.trim() : null,
      fusionId: typeof slot?.fusionId === 'string' && slot.fusionId.trim() ? slot.fusionId.trim() : null,
      ...(personality !== undefined ? { personality } : {}),
    };
  });
}

function previewFromParts(parts: {
  id: string;
  title: string;
  credit: string;
  era: string;
  summary: string;
  strategy: string;
  tags: string[];
  realmDepth: number | null;
  specName?: string | null;
  build?: Build | null;
  meta?: Record<string, unknown>;
}): PendingPreview {
  const commentary: Record<string, string | string[]> = {};
  const meta = parts.meta ?? {};
  for (const key of ['turnOrder', 'macros', 'statPriorities', 'matchups', 'weakness', 'whenToUse', 'gate', 'mandatory', 'anointNotes', 'relicNotes', 'changelog']) {
    const text = nonEmptyString(meta[key]);
    if (text) commentary[key] = text;
  }
  const party = buildPreviewParty(parts.build);
  const preview: PendingPreview = {
    formatVersion: 2,
    submissionId: parts.id,
    title: parts.title,
    name: parts.title,
    credit: parts.credit,
    author: parts.credit,
    stage: parts.era || null,
    rd: parts.realmDepth,
    testedRd: parts.realmDepth,
    tags: parts.tags,
    summary: parts.summary,
    description: parts.summary,
    strategy: parts.strategy,
    partyCount: party ? party.filter((slot) => !!slot.creatureId).length : 0,
  };
  if (parts.build?.specializationId) preview.specializationId = parts.build.specializationId;
  if (parts.specName) preview.specName = parts.specName;
  if (party) preview.party = party;
  if (Object.keys(commentary).length > 0) preview.commentary = commentary;
  if (isRecord(meta.contentWarnings)) { /* not applicable */ }
  return preview;
}

/** Normalizes GET/POST submission payloads from the backend into a stable detail object. */
export function normalizeBackendSubmission(raw: unknown): AtlasSubmissionDetail | null {
  if (!isRecord(raw)) return null;
  const src = isRecord(raw.submission) ? raw.submission : raw;
  const id = firstNonEmptyString(src.id, src.submissionId, src.submission_id, raw.id);
  if (!id) return null;
  const metaSrc = isRecord(src.meta) ? src.meta : isRecord(src.metadata) ? src.metadata : {};
  const contentSrc = isRecord(src.content) ? src.content : {};
  const rawBuild = parseMaybeJsonObject(src.build ?? src.build_json ?? contentSrc.build ?? metaSrc.build);
  const build = rawBuild && Array.isArray(rawBuild.party) ? (rawBuild as unknown as Build) : null;

  const title = firstNonEmptyString(src.title, metaSrc.title, contentSrc.title) ?? build?.name ?? '';
  const credit = firstNonEmptyString(src.credit, metaSrc.credit, metaSrc.author, contentSrc.credit, src.author) ?? '';
  const era = firstNonEmptyString(metaSrc.era, metaSrc.stage, src.era, src.stage, contentSrc.stage) ?? '';
  const summary = firstNonEmptyString(metaSrc.summary, src.summary, contentSrc.summary, contentSrc.description, src.description) ?? '';
  const strategy = firstNonEmptyString(metaSrc.strategy, src.strategy, contentSrc.strategy, src.setup) ?? '';
  const turnOrder = firstNonEmptyString(metaSrc.turnOrder, src.turnOrder, contentSrc.turnOrder);
  const macros = firstNonEmptyString(metaSrc.macros, src.macros, contentSrc.macros);
  const statPriorities = firstNonEmptyString(metaSrc.statPriorities, src.statPriorities, contentSrc.statPriorities);
  const tags = cleanStringList(metaSrc.tags ?? src.tags ?? contentSrc.tags, 8);
  const realmDepth = numberOrNull(metaSrc.realmDepth ?? metaSrc.rd ?? src.realmDepth ?? src.rd ?? contentSrc.rd);
  const supersedes = firstNonEmptyString(src.supersedes, metaSrc.supersedes, metaSrc.supersedesRef);

  const meta: AtlasSubmissionMeta = { title, credit, era, summary, strategy };
  if (turnOrder) meta.turnOrder = turnOrder;
  if (macros) meta.macros = macros;
  if (statPriorities) meta.statPriorities = statPriorities;
  const extraTextKeys = [
    'whenToUse', 'mandatory', 'gate', 'weakness', 'matchups', 'anointNotes', 'relicNotes',
    'changelog', 'specName',
  ] as const;
  for (const key of extraTextKeys) {
    const value = firstNonEmptyString(metaSrc[key], contentSrc[key], src[key]);
    if (value) meta[key] = value;
  }
  const warnings = cleanStringList(metaSrc.contentWarnings ?? src.contentWarnings, 10);
  if (warnings.length > 0) meta.contentWarnings = warnings;
  const experimentalRaw = metaSrc.experimental ?? src.experimental ?? contentSrc.experimental;
  if (typeof experimentalRaw === 'boolean') meta.experimental = experimentalRaw;
  for (const key of ['plannerUrl', 'sourceUrl'] as const) {
    const value = firstNonEmptyString(metaSrc[key], src[key], contentSrc[key]);
    if (value) meta[key] = value;
  }
  if (tags.length > 0) meta.tags = tags;
  if (realmDepth != null) meta.realmDepth = realmDepth;
  if (supersedes) meta.supersedes = supersedes;

  const previewRaw = normalizePreview(src.preview);
  const derivedPreview = previewFromParts({
    id, title, credit, era, summary, strategy, tags, realmDepth, build,
    specName: firstNonEmptyString(metaSrc.specName, src.specName, previewRaw?.specName),
    meta: { ...contentSrc, ...metaSrc, turnOrder, macros, statPriorities },
  });
  const preview: PendingPreview = previewRaw
    ? {
      ...derivedPreview,
      ...previewRaw,
      party: previewRaw.party ?? derivedPreview.party,
      tags: previewRaw.tags ?? derivedPreview.tags,
      commentary: previewRaw.commentary ?? derivedPreview.commentary,
    }
    : derivedPreview;
  if (!preview.party && Array.isArray(src.party)) {
    const party: PendingPreviewPartySlot[] = [];
    for (let i = 0; i < 6; i += 1) {
      const slot = src.party[i];
      if (isRecord(slot)) {
        const personality = normalizePersonalityId(slot.personality);
        party.push({
          creatureId: nonEmptyString(slot.creatureId),
          fusionId: nonEmptyString(slot.fusionId),
          ...(personality !== undefined ? { personality } : {}),
        });
      } else if (typeof slot === 'string' && slot.trim()) {
        party.push({ creatureId: slot.trim(), fusionId: null });
      } else {
        party.push({ creatureId: null, fusionId: null });
      }
    }
    if (party.some((slot) => !!slot.creatureId)) {
      preview.party = party;
      preview.partyCount = party.filter((slot) => !!slot.creatureId).length;
    }
  }

  const rawVotes = src.votes ?? src.voteCounts ?? src.vote_counts ?? src.reactions;
  const votes = rawVotes != null ? normalizeSubmissionVote(rawVotes, id) ?? emptyKeyedVote(id) : undefined;

  const detail: AtlasSubmissionDetail = {
    id,
    status: normalizeAtlasStatus(src.status ?? src.state),
    meta,
    preview,
  };
  const slug = firstNonEmptyString(src.slug);
  if (slug) detail.slug = slug;
  if (build) detail.build = build;
  if (votes) detail.votes = votes;
  const reviewerNote = firstNonEmptyString(src.reviewerNote, src.reviewer_note, src.note);
  if (reviewerNote) detail.reviewerNote = reviewerNote;
  const reviewer = firstNonEmptyString(src.reviewer, src.reviewedBy, src.reviewed_by);
  if (reviewer) detail.reviewer = reviewer;
  const createdAt = firstNonEmptyString(src.createdAt, src.created_at, src.submittedAt);
  if (createdAt) detail.createdAt = createdAt;
  const updatedAt = firstNonEmptyString(src.updatedAt, src.updated_at);
  if (updatedAt) detail.updatedAt = updatedAt;
  const reviewedAt = firstNonEmptyString(src.reviewedAt, src.reviewed_at);
  if (reviewedAt) detail.reviewedAt = reviewedAt;
  const approvedAt = firstNonEmptyString(src.approvedAt, src.approved_at);
  if (approvedAt) detail.approvedAt = approvedAt;
  const revision = numberOrNull(src.revision ?? src.revisionNumber ?? src.revision_number);
  if (revision != null) detail.revision = revision;
  const publishedRevision = numberOrNull(src.publishedRevision ?? src.published_revision ?? src.revision);
  if (publishedRevision != null) detail.publishedRevision = publishedRevision;
  if (supersedes) detail.supersedes = supersedes;
  if (Array.isArray(src.revisionHistory)) detail.revisionHistory = src.revisionHistory as SharedBuildRevision[];
  if (isRecord(src.evidence)) detail.evidence = src.evidence as unknown as SharedBuildEvidence;
  return detail;
}

function normalizePendingItem(
  raw: unknown,
  fallbackRepo: string,
): PendingSubmission | null {
  if (!isRecord(raw)) return null;
  const merged: Record<string, unknown> = isRecord(raw.submission)
    ? { ...raw, ...raw.submission, preview: raw.preview ?? raw.submission.preview }
    : raw;
  const issueNumber = toPositiveInt(merged.issueNumber) ?? toPositiveInt(merged.number);
  const nativeIdRaw = nonEmptyString(merged.id) ?? nonEmptyString(merged.submissionId) ?? nonEmptyString(merged.submission_id);
  const nativeId = nativeIdRaw && !(issueNumber !== null && nativeIdRaw === String(issueNumber)) ? nativeIdRaw : null;

  if (!nativeId) {
    // Legacy issue-based pending row.
    if (!issueNumber) return null;
    const htmlUrl = safeHttpsUrl(merged.htmlUrl) ?? safeHttpsUrl(merged.url) ?? `https://github.com/${fallbackRepo}/issues/${issueNumber}`;
    const url = safeHttpsUrl(merged.url) ?? htmlUrl;
    const preview = normalizePreview(merged.preview);
    const votes = normalizeVoteEntry(merged.votes, issueNumber) ?? emptyVoteEntry(issueNumber);
    const item: PendingSubmission = {
      id: `issue:${issueNumber}`,
      issueNumber,
      title: typeof merged.title === 'string' && merged.title.trim() ? merged.title.trim() : `Submission #${issueNumber}`,
      url,
      htmlUrl,
      author: typeof merged.author === 'string' && merged.author.trim() ? merged.author.trim() : 'unknown',
      createdAt: typeof merged.createdAt === 'string' ? merged.createdAt : '',
      updatedAt: typeof merged.updatedAt === 'string' ? merged.updatedAt : (typeof merged.createdAt === 'string' ? merged.createdAt : ''),
      labels: [],
      votes,
    };
    if (typeof merged.comments === 'number' && Number.isFinite(merged.comments) && merged.comments >= 0) {
      item.comments = Math.floor(merged.comments);
    }
    if (Array.isArray(merged.labels)) item.labels = cleanStringList(merged.labels, 20);
    if (preview) item.preview = preview;
    if (typeof merged.parseError === 'string' && merged.parseError.trim()) item.parseError = merged.parseError.trim();
    return item;
  }

  // Backend-native pending row (issue-less, keyed by submission id).
  const detail = normalizeBackendSubmission(merged);
  if (!detail) return null;
  const htmlUrl = safeHttpsUrl(merged.htmlUrl) ?? safeHttpsUrl(merged.url) ?? '';
  const url = safeHttpsUrl(merged.url) ?? htmlUrl;
  const preview = detail.preview ?? normalizePreview(merged.preview);
  const item: PendingSubmission = {
    id: detail.id,
    submissionId: detail.id,
    title: detail.meta.title.trim() || preview?.title?.trim() || `Submission ${detail.id}`,
    url,
    htmlUrl,
    author: detail.meta.credit.trim() || 'unknown',
    createdAt: detail.createdAt ?? '',
    updatedAt: detail.updatedAt ?? detail.createdAt ?? '',
    labels: [],
    status: detail.status,
    votes: detail.votes ?? emptyKeyedVote(detail.id),
  };
  if (issueNumber) item.issueNumber = issueNumber;
  if (detail.slug) item.slug = detail.slug;
  if (detail.reviewerNote) item.reviewerNote = detail.reviewerNote;
  if (preview) item.preview = preview;
  if (detail.build) item.build = detail.build;
  if (detail.evidence) item.evidence = detail.evidence;
  if (detail.revision != null) item.revision = detail.revision;
  if (detail.supersedes) item.supersedes = detail.supersedes;
  if (typeof merged.comments === 'number' && Number.isFinite(merged.comments) && merged.comments >= 0) {
    item.comments = Math.floor(merged.comments);
  }
  if (Array.isArray(merged.labels)) item.labels = cleanStringList(merged.labels, 20);
  if (typeof merged.parseError === 'string' && merged.parseError.trim()) item.parseError = merged.parseError.trim();
  return item;
}

function normalizePendingList(rawList: unknown[], repo: string): PendingSubmission[] {
  const out: PendingSubmission[] = [];
  const seen = new Set<string>();
  for (const raw of rawList) {
    const item = normalizePendingItem(raw, repo);
    if (!item) continue;
    const key = pendingSubmissionKey(item);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= IRU_API_MAX_PENDING) break;
  }
  return out;
}

function normalizeIssueList(issueNumbers: readonly number[]): number[] {
  const seen = new Set<number>();
  const out: number[] = [];
  for (const raw of issueNumbers) {
    const n = toPositiveInt(raw);
    if (!n || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// ---------------------------------------------------------------------------
// API fetchers (all resolve to null/failure instead of throwing)
// ---------------------------------------------------------------------------

/**
 * Fetches reactions for up to 100 issues per request (batched automatically).
 * Returns a map keyed by issue number string. Entries served from the local 1h cache
 * are merged with freshly fetched batches; partial batch failures return whatever
 * entries are available. Backend disabled → null. Nothing could be fetched → null.
 */
export async function fetchAtlasVotes(
  issueNumbers: readonly number[],
  options: FetchVotesOptions = {},
): Promise<AtlasVoteMap | null> {
  const base = await resolveBaseUrl(options);
  if (!base) return null;
  const issues = normalizeIssueList(issueNumbers);
  if (issues.length === 0) return {};
  const refresh = options.refresh === true;
  const out: AtlasVoteMap = {};
  const missing: number[] = [];
  if (!refresh) {
    for (const issueNumber of issues) {
      const cached = await readCachedVote(issueNumber, options);
      if (cached) out[String(issueNumber)] = cached;
      else missing.push(issueNumber);
    }
  } else {
    missing.push(...issues);
  }
  if (missing.length === 0) return out;

  let anySuccess = false;
  const batches = chunk(missing, IRU_API_MAX_BATCH);
  const responses = await Promise.all(
    batches.map((batch) => requestJson(atlasVotesUrl(base, batch, refresh), options)),
  );
  for (let batchIndex = 0; batchIndex < responses.length; batchIndex += 1) {
    const response = responses[batchIndex];
    if (!response || !response.ok || !isRecord(response.body) || response.body.ok !== true) continue;
    const votes = response.body.votes;
    if (!isRecord(votes)) continue;
    anySuccess = true;
    for (const issueNumber of batches[batchIndex]) {
      const entry = normalizeVoteEntry(votes[String(issueNumber)], issueNumber);
      if (!entry) continue;
      out[String(issueNumber)] = entry;
      if (entry.error) await removeCache(iruVoteCacheKey(issueNumber), options);
      else await writeCachedVote(entry, options);
    }
  }

  if (anySuccess || Object.keys(out).length > 0) return out;
  return null;
}

/**
 * Fetches a single issue's vote entry (local cache first unless `refresh` is set).
 * Backend disabled / network / HTTP / shape failure → null.
 */
export async function fetchAtlasVote(
  issueNumber: number,
  options: FetchVotesOptions = {},
): Promise<AtlasVoteEntry | null> {
  const base = await resolveBaseUrl(options);
  if (!base) return null;
  const issue = toPositiveInt(issueNumber);
  if (!issue) return null;
  const refresh = options.refresh === true;
  if (!refresh) {
    const cached = await readCachedVote(issue, options);
    if (cached) return cached;
  }
  const response = await requestJson(atlasVoteUrl(base, issue, refresh), options);
  if (!response || !response.ok || !isRecord(response.body) || response.body.ok !== true) return null;
  const votes = response.body.votes;
  if (!isRecord(votes)) return null;
  const entry = normalizeVoteEntry(votes[String(issue)], issue);
  if (!entry) return null;
  if (entry.error) await removeCache(iruVoteCacheKey(issue), options);
  else await writeCachedVote(entry, options);
  return entry;
}

/**
 * Fetches the bounded pending-submission list with votes and safe previews.
 * On the backend-native Worker (`capturedAt` present), the truthful `declined` and
 * `needs_changes` public status feeds are merged in too, each row keeping its own `status`
 * so callers can bucket them without ever showing declined rows under In review.
 * Local 1h cache is used unless `refresh` is set. Backend disabled / failure → null.
 */
export async function fetchAtlasPending(options: FetchPendingOptions = {}): Promise<AtlasPendingResult | null> {
  const base = await resolveBaseUrl(options);
  if (!base) return null;
  const refresh = options.refresh === true;
  if (!refresh) {
    const cached = await readCachedPending(options);
    if (cached) return cached;
  }
  const response = await requestJson(atlasPendingUrl(base, refresh), options);
  if (!response || !response.ok || !isRecord(response.body) || response.body.ok === false) return null;
  const rawPending = Array.isArray(response.body.pending)
    ? response.body.pending
    : Array.isArray(response.body.submissions)
      ? response.body.submissions
      : null;
  if (!rawPending) return null;
  const repo = typeof response.body.repo === 'string' && response.body.repo.trim()
    ? response.body.repo.trim()
    : DEFAULT_ATLAS_REPO;
  const combinedRaw: unknown[] = [...rawPending];
  if (typeof response.body.capturedAt === 'string') {
    // Backend-native D1 queue: add the other public status buckets for category tabs.
    const [declinedRes, needsChangesRes] = await Promise.all([
      requestJson(atlasSubmissionsUrl(base, 'declined'), options).catch(() => null),
      requestJson(atlasSubmissionsUrl(base, 'needs_changes'), options).catch(() => null),
    ]);
    for (const extra of [declinedRes, needsChangesRes]) {
      if (!extra || !extra.ok || !isRecord(extra.body) || extra.body.ok === false) continue;
      if (Array.isArray(extra.body.submissions)) combinedRaw.push(...extra.body.submissions);
    }
  }
  const result: AtlasPendingResult = {
    pending: normalizePendingList(combinedRaw, repo),
    generatedAt: typeof response.body.generatedAt === 'string' ? response.body.generatedAt : '',
    stale: response.body.stale === true,
    cached: response.body.cached === true,
    repo,
  };
  await writeCache(IRU_PENDING_CACHE_KEY, {
    pending: result.pending,
    generatedAt: result.generatedAt,
    stale: result.stale,
    repo: result.repo,
  }, options);
  return result;
}

// ---------------------------------------------------------------------------
// Backend-native Atlas submissions + voting (issue-less)
// ---------------------------------------------------------------------------

async function readAnyAgeCache(key: string, options: IruApiRequestOptions): Promise<unknown | null> {
  const raw = await cacheGet(key, options);
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !('data' in parsed)) return null;
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

function parseApiErrorBody(body: unknown, status: number): {
  error: string;
  reasonCode?: string;
  fieldErrors?: Record<string, string>;
} {
  const rec = isRecord(body) ? body : {};
  const error = firstNonEmptyString(rec.error, rec.message)
    ?? (status === 429 ? 'rate_limited' : `http_${status}`);
  const out: { error: string; reasonCode?: string; fieldErrors?: Record<string, string> } = { error };
  const reasonCode = firstNonEmptyString(rec.reasonCode, rec.reason_code, rec.code);
  if (reasonCode) out.reasonCode = reasonCode;
  const rawFields = isRecord(rec.fieldErrors) ? rec.fieldErrors : isRecord(rec.errors) ? rec.errors : null;
  if (rawFields) {
    const fieldErrors: Record<string, string> = {};
    for (const [key, value] of Object.entries(rawFields)) {
      const message = typeof value === 'string' ? value.trim() : '';
      if (message) fieldErrors[key] = message;
    }
    if (Object.keys(fieldErrors).length > 0) out.fieldErrors = fieldErrors;
  } else if (Array.isArray(rec.errors)) {
    const fieldErrors: Record<string, string> = {};
    for (const item of rec.errors) {
      if (!isRecord(item)) continue;
      const field = firstNonEmptyString(item.field, item.path, item.key);
      const message = firstNonEmptyString(item.message, item.error);
      if (field && message && !fieldErrors[field]) fieldErrors[field] = message;
    }
    if (Object.keys(fieldErrors).length > 0) out.fieldErrors = fieldErrors;
  }
  return out;
}

/** Reads a cached submission detail regardless of TTL (offline snapshot fallback). */
export async function readCachedAtlasSubmission(id: string, options: IruApiRequestOptions = {}): Promise<AtlasSubmissionDetail | null> {
  const key = id.trim();
  if (!key) return null;
  const raw = await readAnyAgeCache(iruSubmissionCacheKey(key), options);
  if (!raw) return null;
  return normalizeBackendSubmission(raw);
}

export interface FetchSubmissionOptions extends IruApiRequestOptions {
  refresh?: boolean;
}

/**
 * Fetches one backend submission by id/slug. Falls back to the locally cached detail
 * (marked stale) when the network or server fails; backend disabled is reported separately.
 */
export async function fetchAtlasSubmission(
  id: string,
  options: FetchSubmissionOptions = {},
): Promise<AtlasApiResult<AtlasSubmissionDetail>> {
  const base = await resolveBaseUrl(options);
  if (!base) return { ok: false, error: 'disabled', disabled: true };
  const key = id.trim();
  if (!key) return { ok: false, error: 'invalid_id' };
  const cacheKey = iruSubmissionCacheKey(key);
  const refresh = options.refresh === true;
  if (!refresh) {
    const fresh = await readCache(cacheKey, options);
    const freshDetail = fresh ? normalizeBackendSubmission(fresh) : null;
    if (freshDetail) return { ok: true, data: freshDetail, cached: true, stale: false };
  }
  const response = await requestJson(atlasSubmissionUrl(base, key), options);
  if (!response) {
    const fallback = await readCachedAtlasSubmission(key, options);
    if (fallback) return { ok: true, data: fallback, cached: true, stale: true };
    return { ok: false, error: 'network_error' };
  }
  if (!response.ok) {
    const info = parseApiErrorBody(response.body, response.status);
    if (response.status !== 404) {
      const fallback = await readCachedAtlasSubmission(key, options);
      if (fallback) return { ok: true, data: fallback, cached: true, stale: true };
    }
    return { ok: false, error: info.error, status: response.status };
  }
  const body = response.body;
  if (!isRecord(body) || body.ok === false) {
    const info = parseApiErrorBody(body, response.status);
    return { ok: false, error: info.error, status: response.status };
  }
  const detail = normalizeBackendSubmission(body);
  if (!detail) return { ok: false, error: 'invalid_response', status: response.status };
  await writeCache(cacheKey, detail, options);
  return { ok: true, data: detail, cached: false, stale: false };
}

/**
 * Submits a build directly to the backend queue (POST /v1/atlas/submissions).
 * Returns structured 422 errors (`error`, `reasonCode`, `fieldErrors`) without throwing.
 */
export async function submitAtlasSubmission(
  request: AtlasSubmitRequest,
  options: IruApiRequestOptions = {},
): Promise<AtlasSubmitResult> {
  const base = await resolveBaseUrl(options);
  if (!base) return { ok: false, error: 'disabled', disabled: true };
  const supersedes = (request.supersedes ?? request.meta.supersedes ?? '').trim() || undefined;
  const meta: AtlasSubmissionMetaInput = { ...request.meta };
  if (supersedes) meta.supersedes = supersedes;
  else delete meta.supersedes;
  const payload: Record<string, unknown> = {
    build: request.build,
    meta,
    turnstileToken: typeof request.turnstileToken === 'string' ? request.turnstileToken : '',
  };
  if (supersedes) payload.supersedes = supersedes;
  const response = await postJson(
    atlasSubmissionsUrl(base),
    payload,
    { ...options, timeoutMs: options.timeoutMs ?? DEFAULT_IRU_API_SUBMIT_TIMEOUT_MS },
  );
  if (!response) return { ok: false, error: 'network_error' };
  const body = response.body;
  if (!response.ok || (isRecord(body) && body.ok === false)) {
    const info = parseApiErrorBody(body, response.status);
    return {
      ok: false,
      error: info.error,
      ...(info.reasonCode ? { reasonCode: info.reasonCode } : {}),
      ...(info.fieldErrors ? { fieldErrors: info.fieldErrors } : {}),
      status: response.status,
    };
  }
  const detail = normalizeBackendSubmission(body);
  if (!detail) return { ok: false, error: 'invalid_response', status: response.status };
  return { ok: true, submission: detail, status: response.status };
}

function votesFromBody(body: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const raw = body.votes ?? body.results ?? body.reactions ?? body.items;
  if (isRecord(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      out[key] = value;
    }
    return out;
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (!isRecord(item)) continue;
      const key = firstNonEmptyString(item.id, item.submissionId, item.submission_id, item.slug);
      if (key) out[key] = item;
    }
    return out;
  }
  if (body.up !== undefined || body.down !== undefined || body.reactions !== undefined) {
    const key = firstNonEmptyString(body.id, body.submissionId, body.submission_id);
    if (key) out[key] = body;
  }
  return out;
}

/**
 * Fetches backend-native vote summaries for submission ids via GET /v1/atlas/votes?ids=...
 * Returns a map keyed by each requested id (plus the entry's own id). Null when disabled/failed.
 */
export async function fetchAtlasVotesByIds(
  ids: readonly string[],
  options: FetchVotesOptions = {},
): Promise<AtlasVoteMap | null> {
  const base = await resolveBaseUrl(options);
  if (!base) return null;
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of ids) {
    const id = typeof raw === 'string' ? raw.trim() : '';
    if (!id || seen.has(id)) continue;
    seen.add(id);
    clean.push(id);
  }
  if (clean.length === 0) return {};
  const refresh = options.refresh === true;
  const out: AtlasVoteMap = {};
  const missing: string[] = [];
  if (!refresh) {
    for (const id of clean) {
      const cachedRaw = await readCache(iruSubmissionVoteCacheKey(id), options);
      const cached = cachedRaw ? normalizeSubmissionVote(cachedRaw, id) : null;
      if (cached && !cached.error) out[id] = cached;
      else missing.push(id);
    }
  } else {
    missing.push(...clean);
  }
  if (missing.length === 0) return out;
  let anySuccess = false;
  const batches = chunk(missing, IRU_API_MAX_BATCH);
  const responses = await Promise.all(
    batches.map((batch) => requestJson(atlasVotesByIdsUrl(base, batch, refresh), options)),
  );
  for (let batchIndex = 0; batchIndex < responses.length; batchIndex += 1) {
    const response = responses[batchIndex];
    if (!response || !response.ok || !isRecord(response.body) || response.body.ok === false) continue;
    const map = votesFromBody(response.body);
    anySuccess = true;
    const batch = batches[batchIndex];
    for (const [key, rawEntry] of Object.entries(map)) {
      const entry = normalizeSubmissionVote(rawEntry, key);
      if (!entry) continue;
      out[key] = entry;
      if (entry.id && entry.id !== key) out[entry.id] = entry;
      if (entry.error) await removeCache(iruSubmissionVoteCacheKey(key), options);
      else await writeCache(iruSubmissionVoteCacheKey(key), entry, options);
    }
    // Single-id responses may omit the id or return flat `{ up, down, net, reactions }`.
    if (batch.length === 1 && !out[batch[0]]) {
      const nested = response.body.votes;
      const flatRaw = isRecord(nested) && (nested.up !== undefined || nested.down !== undefined || nested.reactions !== undefined)
        ? nested
        : (response.body.up !== undefined || response.body.down !== undefined || response.body.reactions !== undefined
          ? response.body
          : Object.keys(map).length === 1 ? Object.values(map)[0] : null);
      const entry = normalizeSubmissionVote(flatRaw, batch[0]);
      if (entry) {
        out[batch[0]] = entry;
        if (!entry.error) await writeCache(iruSubmissionVoteCacheKey(batch[0]), entry, options);
      }
    }
  }
  if (anySuccess || Object.keys(out).length > 0) return out;
  return null;
}

export type AtlasPublicFeedStatus = 'approved' | 'in_review' | 'pending' | 'declined' | 'needs_changes';

/**
 * Fetches a truthful status-filtered public feed via
 * GET /v1/atlas/submissions?status=…:
 * - approved: full published builds (slug/build/votes/evidence/reviewer fields)
 * - in_review (or pending): preview-only pending + in_review rows (same shape as pending feed)
 * - declined / needs_changes: public rows for that status only (never mixed with in_review)
 * Backend disabled / failure → null.
 */
export async function fetchAtlasSubmissionFeed(
  status: AtlasPublicFeedStatus,
  options: IruApiRequestOptions = {},
): Promise<AtlasSubmissionDetail[] | null> {
  const base = await resolveBaseUrl(options);
  if (!base) return null;
  const response = await requestJson(atlasSubmissionsUrl(base, status), options);
  if (!response || !response.ok || !isRecord(response.body) || response.body.ok === false) return null;
  const rawList = Array.isArray(response.body.submissions)
    ? response.body.submissions
    : Array.isArray(response.body.approved)
      ? response.body.approved
      : Array.isArray(response.body.pending)
        ? response.body.pending
        : null;
  if (!rawList) return null;
  const out: AtlasSubmissionDetail[] = [];
  for (const item of rawList) {
    const detail = normalizeBackendSubmission(item);
    if (detail) out.push(detail);
  }
  return out;
}

/**
 * Fetches approved submission details (status + votes + full build) via
 * GET /v1/atlas/submissions?status=approved. Backend disabled / failure → null.
 */
export async function fetchAtlasApprovedSubmissions(
  options: IruApiRequestOptions = {},
): Promise<AtlasSubmissionDetail[] | null> {
  return fetchAtlasSubmissionFeed('approved', options);
}

// ---------------------------------------------------------------------------
// Live approved Shared builds (Worker-driven publication, no static shard edit)
// ---------------------------------------------------------------------------

export interface SharedBuildMappingOptions {
  /** Optional app data indexes used to resolve specialization display names. */
  index?: Pick<DataIndexes, 'specById'> | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

function trimmedOrEmpty(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function finiteNumberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() && Number.isFinite(Number(value.trim()))) return Number(value.trim());
  return null;
}

function cleanStage(value: unknown): SharedBuildRecord['stage'] {
  const text = trimmedOrEmpty(value);
  return text === 'story' || text === 'post-story' || text === 'gotg' || text === 'guilds' ? text : 'unknown';
}

function stringArray(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const text = trimmedOrEmpty(item);
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
    if (out.length >= max) break;
  }
  return out;
}

function sanitizeArtifactPlan(raw: unknown): ArtifactPlan {
  const src = asRecord(raw) ?? {};
  const stringOrNull = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
  const slots = (value: unknown, count: number): (string | null)[] => {
    const arr = Array.isArray(value) ? value : [];
    return Array.from({ length: count }, (_, i) => stringOrNull(arr[i]));
  };
  const tier = finiteNumberOrNull(src.tier);
  return {
    typeId: stringOrNull(src.typeId),
    tier: tier != null && tier >= 1 ? Math.min(Math.floor(tier), 50) : 1,
    extraUpgrade: src.extraUpgrade === true,
    statSlots: slots(src.statSlots, 3),
    trickSlots: slots(src.trickSlots, 2),
    spellSlotId: stringOrNull(src.spellSlotId),
  };
}

function sanitizeNetherPlan(raw: unknown): NetherPlan {
  const src = asRecord(raw) ?? {};
  const stringOrNull = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
  const slots = (value: unknown): (string | null)[] => {
    const arr = Array.isArray(value) ? value : [];
    return Array.from({ length: 3 }, (_, i) => stringOrNull(arr[i]));
  };
  const rarity = finiteNumberOrNull(src.rarity);
  const extraGemSlots = finiteNumberOrNull(src.extraGemSlots);
  return {
    enabled: src.enabled === true,
    rarity: rarity != null && rarity >= 0 ? Math.floor(rarity) : 0,
    traitIds: slots(src.traitIds),
    spellIds: slots(src.spellIds),
    extraGemSlots: extraGemSlots != null && extraGemSlots >= 0 ? Math.min(Math.floor(extraGemSlots), 6) : 0,
    note: typeof src.note === 'string' ? src.note : '',
  };
}

function sanitizeGems(raw: unknown): GemPlan[] {
  const arr = Array.isArray(raw) ? raw : [];
  const gems: GemPlan[] = [];
  for (let i = 0; i < Math.max(3, Math.min(arr.length, 6)); i += 1) {
    const src = asRecord(arr[i]) ?? {};
    const tier = finiteNumberOrNull(src.tier);
    const props = Array.isArray(src.propertyIds) ? src.propertyIds : [];
    gems.push({
      spellId: typeof src.spellId === 'string' && src.spellId.trim() ? src.spellId.trim() : null,
      tier: tier != null && tier >= 1 ? Math.min(Math.floor(tier), 15) : 1,
      propertyIds: Array.from({ length: 3 }, (_, j) => (
        typeof props[j] === 'string' && props[j].trim() ? (props[j] as string).trim() : null
      )),
    });
  }
  return gems;
}

function sanitizePartySlot(raw: unknown, index: number): PartySlot {
  const src = asRecord(raw) ?? {};
  const stringOrNull = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);
  const gemSlotBonus = normalizeManualGemSlotBonus(src.gemSlotBonus);
  const personality = normalizePersonalityId(src.personality);
  return {
    id: trimmedOrEmpty(src.id) || `slot_${index + 1}`,
    creatureId: stringOrNull(src.creatureId),
    fusionId: stringOrNull(src.fusionId),
    artifact: sanitizeArtifactPlan(src.artifact),
    artifactTraitId: stringOrNull(src.artifactTraitId),
    ...(gemSlotBonus !== undefined ? { gemSlotBonus } : {}),
    ...(personality !== undefined ? { personality } : {}),
    nether: sanitizeNetherPlan(src.nether),
    gems: sanitizeGems(src.gems),
    notes: typeof src.notes === 'string' ? src.notes : '',
  };
}

/** Normalizes a backend build to the canonical Build shape so live records render safely. */
export function sanitizeLiveBuild(
  raw: Build | Record<string, unknown>,
  detail: Pick<AtlasSubmissionDetail, 'id' | 'createdAt' | 'updatedAt' | 'meta'>,
  slug: string,
  buildName: string,
  approvedAt: string,
): Build {
  const src = asRecord(raw) ?? {};
  const partyRaw = Array.isArray(src.party) ? src.party.slice(0, 6) : [];
  const party = partyRaw.map((slot, i) => sanitizePartySlot(slot, i));
  const relicPlans = Array.isArray(src.relics)
    ? src.relics.filter(isRecord).slice(0, 12).map((relic, i) => ({
      id: trimmedOrEmpty(relic.id) || `relic_${i + 1}`,
      relicId: typeof relic.relicId === 'string' && relic.relicId.trim() ? relic.relicId.trim() : null,
      bearer: typeof relic.bearer === 'number' && Number.isFinite(relic.bearer) ? Math.max(0, Math.floor(relic.bearer)) : null,
      rank: typeof relic.rank === 'number' && Number.isFinite(relic.rank) && relic.rank >= 1 ? Math.floor(relic.rank) : 1,
    }))
    : [];
  const numberMap = (value: unknown): Record<string, number> => {
    const out: Record<string, number> = {};
    if (!isRecord(value)) return out;
    for (const [key, rawValue] of Object.entries(value)) {
      if (typeof rawValue === 'number' && Number.isFinite(rawValue)) out[key] = rawValue;
    }
    return out;
  };
  const perkOrder = Array.isArray(src.perkOrder)
    ? src.perkOrder.filter((id): id is string => typeof id === 'string' && id.trim().length > 0).slice(0, 64)
    : undefined;
  const dataVersion = trimmedOrEmpty(src.dataVersion) || trimmedOrEmpty(detail.meta?.era) || 'live';
  const itemNotes = sanitizeItemNotes(src.itemNotes);
  const macros = sanitizeMacros(src.macros);
  const acquisitionDone = sanitizeAcquisitionDone(src.acquisitionDone);
  const build: Build = {
    id: trimmedOrEmpty(src.id) || detail.id,
    name: trimmedOrEmpty(src.name) || buildName || slug,
    createdAt: trimmedOrEmpty(src.createdAt) || detail.createdAt || approvedAt || new Date(0).toISOString(),
    updatedAt: trimmedOrEmpty(src.updatedAt) || detail.updatedAt || approvedAt || new Date(0).toISOString(),
    dataVersion,
    notes: typeof src.notes === 'string' ? src.notes : '',
    specializationId: typeof src.specializationId === 'string' && src.specializationId.trim()
      ? src.specializationId.trim()
      : null,
    party,
    perkRanks: numberMap(src.perkRanks),
    ...(perkOrder ? { perkOrder } : {}),
    anointments: stringArray(src.anointments, 12),
    ascensionAllSpecs: src.ascensionAllSpecs === true,
    relics: relicPlans,
    cardTargets: numberMap(src.cardTargets),
    guildTargets: numberMap(src.guildTargets),
    ...(Object.keys(itemNotes).length > 0 ? { itemNotes } : {}),
    ...(macros ? { macros } : {}),
    ...(acquisitionDone ? { acquisitionDone } : {}),
  };
  return sanitizeBuildAcquisitionDone(sanitizeBuildMacros(sanitizeBuildItemNotes(build)));
}

function liveSharedExtras(build: Build): SharedBuildExtras {
  let fusionCount = 0;
  let anointmentCount = Array.isArray(build.anointments) ? build.anointments.length : 0;
  let relicCount = 0;
  let netherTraitCount = 0;
  let artifactTraitCount = 0;
  let creatureCount = 0;
  for (const slot of build.party) {
    if (slot.creatureId) creatureCount += 1;
    if (slot.fusionId) fusionCount += 1;
    if (slot.artifactTraitId) artifactTraitCount += 1;
    if (slot.nether.enabled) {
      netherTraitCount += slot.nether.traitIds.filter((id) => typeof id === 'string' && id.length > 0).length;
    }
  }
  relicCount = build.relics.filter((relic) => !!relic.relicId).length;
  return {
    fusionCount,
    anointmentCount,
    relicCount,
    netherTraitCount,
    artifactTraitCount,
    creatureCount,
    missing: [],
  };
}

/**
 * Maps a backend submission detail (from the approved feed, or any status feed with a build)
 * into the SharedBuildRecord shape used by the Shared builds UI. Returns null when the
 * submission has no readable build. All text stays plain data — the UI renders it as text.
 */
export function sharedRecordFromSubmission(
  detail: AtlasSubmissionDetail,
  options: SharedBuildMappingOptions = {},
): SharedBuildRecord | null {
  if (!detail || typeof detail.id !== 'string' || !detail.id.trim()) return null;
  const rawBuild = asRecord(detail.build);
  if (!rawBuild || !Array.isArray(rawBuild.party) || rawBuild.party.length === 0) return null;
  const meta = asRecord(detail.meta) ?? {};
  const preview = asRecord(detail.preview) ?? {};
  const commentary = asRecord(preview.commentary) ?? {};
  const slugRaw = trimmedOrEmpty(detail.slug);
  const slug = slugRaw || detail.id.trim();
  const title =
    firstNonEmptyString(meta.title, preview.title, preview.name, rawBuild.name) ?? 'Shared build';
  const credit =
    firstNonEmptyString(meta.credit, preview.credit, preview.author) ?? 'Unknown submitter';
  const specId = typeof rawBuild.specializationId === 'string' && rawBuild.specializationId.trim()
    ? rawBuild.specializationId.trim()
    : null;
  const specName =
    (specId && options.index?.specById.get(specId)?.name)
    || firstNonEmptyString(meta.specName, preview.specName)
    || null;
  const stage = cleanStage(meta.era ?? preview.stage ?? meta.stage);
  const rd = finiteNumberOrNull(meta.realmDepth ?? meta.rd ?? preview.rd);
  const tags = stringArray(meta.tags ?? preview.tags, 8);
  const experimental = meta.experimental === true || preview.experimental === true;
  const description = firstNonEmptyString(meta.summary, preview.summary, preview.description) ?? '';
  const setup = firstNonEmptyString(meta.strategy, preview.strategy) ?? '';
  const approvedAt =
    firstNonEmptyString(detail.approvedAt, detail.updatedAt, detail.createdAt) ?? '';
  const reviewedAt =
    firstNonEmptyString(detail.reviewedAt, detail.approvedAt, detail.updatedAt, detail.createdAt) ?? '';
  const reviewer = firstNonEmptyString(detail.reviewer) ?? 'Owner';
  const revisionNumber = finiteNumberOrNull(detail.publishedRevision ?? detail.revision) ?? 1;
  const buildName = `${specName || 'Any spec'} — ${title}`;
  const build = sanitizeLiveBuild(rawBuild, detail, slug, buildName, approvedAt);

  const commentaryText = (key: string): string | undefined => {
    const direct = trimmedOrEmpty(meta[key]);
    if (direct) return direct;
    const fromPreview = commentary[key];
    if (typeof fromPreview === 'string' && fromPreview.trim()) return fromPreview.trim();
    if (Array.isArray(fromPreview)) {
      const joined = fromPreview
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .join('\n')
        .trim();
      if (joined) return joined;
    }
    return undefined;
  };
  const warningsSource = Array.isArray(meta.contentWarnings)
    ? meta.contentWarnings
    : Array.isArray(commentary.contentWarnings)
      ? commentary.contentWarnings
      : [];
  const contentWarnings = stringArray(warningsSource, 10);
  const sourceUrl = trimmedOrEmpty(meta.sourceUrl) || undefined;
  const plannerUrl = trimmedOrEmpty(meta.plannerUrl) || undefined;

  const votes = detail.votes;
  const reactions: SharedBuildReactions | undefined = votes && !votes.error
    ? {
      up: votes.up,
      down: votes.down,
      heart: votes.heart,
      laugh: votes.laugh,
      hooray: votes.hooray,
      confused: votes.confused,
      rocket: votes.rocket,
      eyes: votes.eyes,
      total: votes.total,
      net: votes.net,
      capturedAt: votes.capturedAt || approvedAt,
    }
    : undefined;

  const evidenceRaw = asRecord(detail.evidence);
  const evidence = evidenceRaw
    && asRecord(evidenceRaw.dummy)
    && asRecord(evidenceRaw.enemy)
    && asRecord(evidenceRaw.coverage)
    ? (evidenceRaw as unknown as SharedBuildEvidence)
    : undefined;

  const issueNumberRaw = meta.issueNumber;
  const issueNumber =
    typeof issueNumberRaw === 'number' && Number.isInteger(issueNumberRaw) && issueNumberRaw > 0
      ? issueNumberRaw
      : undefined;

  const optional: Partial<SharedBuildRecord> = {};
  const whenToUse = commentaryText('whenToUse');
  if (whenToUse) optional.whenToUse = whenToUse;
  const mandatory = commentaryText('mandatory');
  if (mandatory) optional.mandatory = mandatory;
  const gate = commentaryText('gate');
  if (gate) optional.gate = gate;
  const weakness = commentaryText('weakness');
  if (weakness) optional.weakness = weakness;
  const anointNotes = commentaryText('anointNotes');
  if (anointNotes) optional.anointNotes = anointNotes;
  const relicNotes = commentaryText('relicNotes');
  if (relicNotes) optional.relicNotes = relicNotes;
  const turnOrder = commentaryText('turnOrder');
  if (turnOrder) optional.turnOrder = turnOrder;
  const macros = commentaryText('macros');
  if (macros) optional.macros = macros;
  const statPriorities = commentaryText('statPriorities');
  if (statPriorities) optional.statPriorities = statPriorities;
  const matchups = commentaryText('matchups');
  if (matchups) optional.matchups = matchups;
  const changelog = commentaryText('changelog');
  if (changelog) optional.changelog = changelog;
  if (contentWarnings.length > 0) optional.contentWarnings = contentWarnings;
  if (detail.reviewerNote) optional.reviewerNote = detail.reviewerNote;
  if (issueNumber !== undefined) optional.issueNumber = issueNumber;
  if (evidence) optional.evidence = evidence;
  if (reactions) optional.reactions = reactions;
  if (detail.supersedes) optional.supersedes = detail.supersedes;
  if (Array.isArray(detail.revisionHistory) && detail.revisionHistory.length > 0) {
    optional.revisionHistory = detail.revisionHistory;
  }
  if (sourceUrl) optional.sourceUrl = sourceUrl;
  if (plannerUrl) optional.plannerUrl = plannerUrl;

  return {
    id: `shared:${slug}`,
    slug,
    submissionId: detail.id.trim(),
    name: title,
    buildName,
    specId,
    specName,
    anySpec: specId === null,
    stage,
    stageLabel: stageFilterFor(stage).label,
    rd,
    experimental,
    tags,
    author: credit,
    credit,
    description,
    setup,
    ...optional,
    reviewer,
    reviewedAt,
    approvedAt,
    publishedRevision: revisionNumber > 0 ? Math.floor(revisionNumber) : 1,
    provenanceNote: 'Published live from the iru-api review queue.',
    build,
    extras: liveSharedExtras(build),
  };
}

/**
 * Merges live published records ahead of the bundled static shard seeds, deduping by
 * submission id, slug and record id. Live records are sorted newest-approved first so
 * ordering stays stable; seed order is preserved for fallback records.
 */
export function mergeSharedBuilds(
  seedRecords: readonly SharedBuildRecord[] | null | undefined,
  liveRecords: readonly SharedBuildRecord[] | null | undefined,
): SharedBuildRecord[] {
  const out: SharedBuildRecord[] = [];
  const seen = new Set<string>();
  const add = (records: readonly SharedBuildRecord[] | null | undefined) => {
    for (const rec of records ?? []) {
      if (!rec || typeof rec !== 'object') continue;
      const keys = [rec.submissionId, rec.slug, rec.id]
        .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
        .map((value) => value.trim().toLowerCase());
      if (keys.length === 0 || keys.some((key) => seen.has(key))) continue;
      for (const key of keys) seen.add(key);
      out.push(rec);
    }
  };
  const sortedLive = [...(liveRecords ?? [])].sort((a, b) => (
    (b.approvedAt || '').localeCompare(a.approvedAt || '') || a.id.localeCompare(b.id)
  ));
  add(sortedLive);
  add(seedRecords);
  return out;
}

/**
 * Fetches live approved submissions and maps them to SharedBuildRecord[] (null when the
 * backend is disabled/unreachable). Merge with the bundled seed list using mergeSharedBuilds.
 */
export async function fetchLiveSharedBuilds(
  options: IruApiRequestOptions & SharedBuildMappingOptions = {},
): Promise<SharedBuildRecord[] | null> {
  const list = await fetchAtlasApprovedSubmissions(options);
  if (!list) return null;
  const out: SharedBuildRecord[] = [];
  const seen = new Set<string>();
  for (const detail of list) {
    if (detail.status && detail.status !== 'approved') continue;
    const record = sharedRecordFromSubmission(detail, { index: options.index });
    if (!record) continue;
    const key = record.slug.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(record);
  }
  return out;
}

/** Casts an anonymous in-app vote/reaction ballot on submission id. */
export async function castAtlasVote(
  id: string,
  request: AtlasVoteRequest,
  options: IruApiRequestOptions = {},
): Promise<AtlasApiResult<AtlasVoteResponse>> {
  const base = await resolveBaseUrl(options);
  if (!base) return { ok: false, error: 'disabled', disabled: true };
  const key = id.trim();
  if (!key) return { ok: false, error: 'invalid_id' };
  const payload: Record<string, unknown> = { vote: request.vote ?? null };
  if (request.reaction !== undefined) payload.reaction = request.reaction ?? null;
  if (request.ballotToken) payload.ballotToken = request.ballotToken;
  if (request.turnstileToken) payload.turnstileToken = request.turnstileToken;
  const response = await postJson(atlasSubmissionVoteUrl(base, key), payload, {
    ...options,
    timeoutMs: options.timeoutMs ?? DEFAULT_IRU_API_SUBMIT_TIMEOUT_MS,
  });
  if (!response) return { ok: false, error: 'network_error' };
  const body = response.body;
  if (!response.ok || (isRecord(body) && body.ok === false)) {
    const info = parseApiErrorBody(body, response.status);
    return { ok: false, error: info.error, status: response.status };
  }
  const src = isRecord(body) ? body : {};
  const votes = normalizeSubmissionVote(src.votes ?? src, key);
  if (!votes) return { ok: false, error: 'invalid_response', status: response.status };
  const ballotToken = firstNonEmptyString(src.ballotToken, src.ballot_token, src.receipt);
  const rawBallot = isRecord(src.ballot) ? src.ballot : null;
  const ballot: AtlasVoteResponse['ballot'] = rawBallot
    ? {
      vote: rawBallot.vote === 'up' || rawBallot.vote === 'down' ? rawBallot.vote : null,
      reaction: typeof rawBallot.reaction === 'string' && rawBallot.reaction.trim() ? rawBallot.reaction.trim() : null,
    }
    : undefined;
  // Keep the per-id vote cache warm so the next page load shows the latest aggregate.
  await writeCache(iruSubmissionVoteCacheKey(key), votes, options);
  return {
    ok: true,
    data: { ...(ballotToken ? { ballotToken } : {}), votes, ...(ballot ? { ballot } : {}) },
    cached: false,
    stale: false,
  };
}

let healthPromise: Promise<AtlasHealthResult> | null = null;
let healthPromiseBase = '';

/** Health check for the configured backend (`GET /health`). Never throws. */
export async function checkAtlasHealth(options: IruApiRequestOptions = {}): Promise<AtlasHealthResult> {
  const base = await resolveBaseUrl(options);
  if (!base) return { ok: false, apiBaseUrl: '', disabled: true };
  const run = async (): Promise<AtlasHealthResult> => {
    const response = await requestJson(atlasHealthUrl(base), options);
    if (!response) return { ok: false, apiBaseUrl: base };
    if (!response.ok || !isRecord(response.body)) return { ok: false, apiBaseUrl: base, status: response.status };
    const body = response.body;
    const turnstileObj = isRecord(body.turnstile) ? body.turnstile : null;
    const siteKey = firstNonEmptyString(body.turnstileSiteKey, body.turnstile_site_key, turnstileObj?.siteKey);
    const requiredRaw = typeof body.turnstile === 'boolean' ? body.turnstile : body.turnstileRequired;
    const out: AtlasHealthResult = {
      ok: body.ok !== false,
      apiBaseUrl: base,
      status: response.status,
    };
    const service = firstNonEmptyString(body.service, body.name);
    if (service) out.service = service;
    if (siteKey) out.turnstileSiteKey = siteKey;
    if (typeof requiredRaw === 'boolean') out.turnstileRequired = requiredRaw;
    return out;
  };
  if (!options.fetchImpl) {
    if (healthPromise && healthPromiseBase === base) return healthPromise;
    healthPromise = run();
    healthPromiseBase = base;
    return healthPromise;
  }
  return run();
}

// ---------------------------------------------------------------------------
// Anonymous ballot persistence (device-local, under the API-cache prefix)
// ---------------------------------------------------------------------------

export function loadAtlasBallot(
  submissionId: string,
  storage: CacheStorage | null = defaultStorage(),
): AtlasBallotState | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(iruBallotStorageKey(submissionId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const token = firstNonEmptyString(parsed.token);
    if (!token || token.length > 500) return null;
    const vote = parsed.vote === 'up' || parsed.vote === 'down' ? parsed.vote : null;
    const reaction = typeof parsed.reaction === 'string' && parsed.reaction.trim() ? parsed.reaction.trim() : null;
    return { token, vote, reaction };
  } catch {
    return null;
  }
}

export function saveAtlasBallot(
  submissionId: string,
  state: AtlasBallotState,
  storage: CacheStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  const token = firstNonEmptyString(state.token);
  if (!submissionId || !token || token.length > 500) return;
  try {
    const clean: AtlasBallotState = {
      token,
      vote: state.vote === 'up' || state.vote === 'down' ? state.vote : null,
      reaction: typeof state.reaction === 'string' && state.reaction.trim() ? state.reaction.trim() : null,
    };
    storage.setItem(iruBallotStorageKey(submissionId), JSON.stringify(clean));
  } catch {
    // Non-fatal: the ballot still applies for this session.
  }
}

export function clearAtlasBallot(
  submissionId: string,
  storage: CacheStorage | null = defaultStorage(),
): void {
  if (!storage?.removeItem) return;
  try {
    storage.removeItem(iruBallotStorageKey(submissionId));
  } catch {
    // ignore
  }
}
