/**
 * Lightweight browser client for the optional Atlas community API (iru-api Cloudflare Worker).
 *
 * The static app stays fully functional with no backend: `public/api-config.json` holds
 * `{ "apiBaseUrl": "" }` by default, which disables every network call and makes the
 * fetchers return `null` so callers fall back to shared-shard snapshots. When the owner
 * deploys the Worker and pastes its base URL into `api-config.json`, this client reads
 * cached public GitHub reaction counts and the bounded pending-submission list.
 *
 * Design rules:
 * - Never throws to callers; network/HTTP/timeout/shape failures resolve to `null` (or a
 *   partial map for batch votes).
 * - Responses are cached in localStorage with a 1 hour TTL (never error entries); `refresh`
 *   skips the local cache and asks the Worker to bypass its KV cache (`?refresh=1`).
 * - Config is fetched once per session from `api-config.json` (relative to BASE_URL).
 */

export const IRU_API_CONFIG_FILE = 'api-config.json';
export const DEFAULT_IRU_API_TIMEOUT_MS = 3000;
export const IRU_API_CACHE_TTL_MS = 60 * 60 * 1000;
export const IRU_API_MAX_BATCH = 100;
export const IRU_API_MAX_PENDING = 60;
export const IRU_VOTE_CACHE_PREFIX = 'siralim-atlas.iru.votes.v1:';
export const IRU_PENDING_CACHE_KEY = 'siralim-atlas.iru.pending.v1';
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
  issueNumber: number;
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
  issueNumber: number;
  title: string;
  url: string;
  htmlUrl: string;
  author: string;
  createdAt: string;
  updatedAt: string;
  comments?: number;
  labels: string[];
  votes: AtlasVoteEntry;
  preview?: PendingPreview;
  parseError?: string;
}

export interface AtlasPendingResult {
  pending: PendingSubmission[];
  generatedAt: string;
  stale: boolean;
  cached: boolean;
  repo: string;
}

// ---------------------------------------------------------------------------
// Options / storage
// ---------------------------------------------------------------------------

export interface CacheStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface IruApiRequestOptions {
  /** Explicit base URL override (`''` or `null` disables the backend without reading config). */
  apiBaseUrl?: string | null;
  fetchImpl?: typeof fetch;
  storage?: CacheStorage | null;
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

let configPromise: Promise<string> | null = null;

/** Clears the in-memory config cache (tests / explicit reloads). */
export function resetIruApiState(): void {
  configPromise = null;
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

async function loadApiConfig(options: IruApiConfigOptions): Promise<string> {
  const fetchImpl = resolveFetch(options);
  if (!fetchImpl) return '';
  const url = options.configUrl ?? resolveApiConfigUrl();
  try {
    const res = await fetchWithTimeout(
      url,
      { method: 'GET', cache: 'no-store', headers: { Accept: 'application/json' } },
      options.timeoutMs ?? DEFAULT_IRU_API_TIMEOUT_MS,
      fetchImpl,
    );
    if (!res.ok) return '';
    const body: unknown = await res.json();
    if (!isRecord(body)) return '';
    return normalizeApiBaseUrl(body.apiBaseUrl);
  } catch {
    return '';
  }
}

/**
 * Reads the configured API base URL from `api-config.json` once per session.
 * Empty string means backend disabled (offline/static mode).
 */
export function getIruApiBaseUrl(options: IruApiConfigOptions = {}): Promise<string> {
  if (options.force) configPromise = null;
  if (!configPromise) configPromise = loadApiConfig(options).catch(() => '');
  return configPromise;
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

async function requestJson(
  url: string,
  options: IruApiRequestOptions,
): Promise<JsonResponse | null> {
  const fetchImpl = resolveFetch(options);
  if (!fetchImpl) return null;
  try {
    const res = await fetchWithTimeout(
      url,
      { method: 'GET', cache: 'no-store', headers: { Accept: 'application/json' } },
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

// ---------------------------------------------------------------------------
// Local cache (localStorage, 1h TTL, safe JSON)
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

function readCache(key: string, options: IruApiRequestOptions): unknown | null {
  const storage = resolveStorage(options);
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    const savedAt = parsed.savedAt;
    if (typeof savedAt !== 'number' || !Number.isFinite(savedAt)) return null;
    const now = (options.now ?? Date.now)();
    const age = now - savedAt;
    if (age < 0) {
      // Clock moved backwards; treat as untrusted stale cache.
      return null;
    }
    if (age > cacheTtl(options)) return null;
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

function writeCache(key: string, data: unknown, options: IruApiRequestOptions): void {
  const storage = resolveStorage(options);
  if (!storage) return;
  try {
    const envelope: CacheEnvelope = { savedAt: (options.now ?? Date.now)(), data };
    storage.setItem(key, JSON.stringify(envelope));
  } catch {
    // Quota/private-mode failures must never break the UI.
  }
}

function removeCache(key: string, options: IruApiRequestOptions): void {
  const storage = resolveStorage(options);
  if (!storage?.removeItem) return;
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }
}

function readCachedVote(issueNumber: number, options: IruApiRequestOptions): AtlasVoteEntry | null {
  const raw = readCache(iruVoteCacheKey(issueNumber), options);
  if (!raw) return null;
  const entry = normalizeVoteEntry(raw, issueNumber);
  if (!entry || entry.error) return null;
  return entry;
}

function writeCachedVote(entry: AtlasVoteEntry, options: IruApiRequestOptions): void {
  if (entry.error) return;
  writeCache(iruVoteCacheKey(entry.issueNumber), entry, options);
}

function readCachedPending(options: IruApiRequestOptions): AtlasPendingResult | null {
  const raw = readCache(IRU_PENDING_CACHE_KEY, options);
  if (!isRecord(raw) || !Array.isArray(raw.pending)) return null;
  const repo = typeof raw.repo === 'string' && raw.repo.trim() ? raw.repo.trim() : DEFAULT_ATLAS_REPO;
  return {
    pending: normalizePendingList(raw.pending, repo),
    generatedAt: typeof raw.generatedAt === 'string' ? raw.generatedAt : '',
    stale: raw.stale === true,
    cached: true,
    repo,
  };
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
        party.push({
          creatureId: typeof slot.creatureId === 'string' && slot.creatureId.trim() ? slot.creatureId.trim() : null,
          fusionId: typeof slot.fusionId === 'string' && slot.fusionId.trim() ? slot.fusionId.trim() : null,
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

function normalizePendingItem(
  raw: unknown,
  fallbackRepo: string,
): PendingSubmission | null {
  if (!isRecord(raw)) return null;
  const issueNumber = toPositiveInt(raw.issueNumber) ?? toPositiveInt(raw.number);
  if (!issueNumber) return null;
  const htmlUrl = safeHttpsUrl(raw.htmlUrl) ?? safeHttpsUrl(raw.url) ?? `https://github.com/${fallbackRepo}/issues/${issueNumber}`;
  const url = safeHttpsUrl(raw.url) ?? htmlUrl;
  const preview = normalizePreview(raw.preview);
  const votes = normalizeVoteEntry(raw.votes, issueNumber) ?? emptyVoteEntry(issueNumber);
  const item: PendingSubmission = {
    issueNumber,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : `Submission #${issueNumber}`,
    url,
    htmlUrl,
    author: typeof raw.author === 'string' && raw.author.trim() ? raw.author.trim() : 'unknown',
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : (typeof raw.createdAt === 'string' ? raw.createdAt : ''),
    labels: [],
    votes,
  };
  if (typeof raw.comments === 'number' && Number.isFinite(raw.comments) && raw.comments >= 0) {
    item.comments = Math.floor(raw.comments);
  }
  if (Array.isArray(raw.labels)) {
    const labels: string[] = [];
    const seen = new Set<string>();
    for (const label of raw.labels) {
      const name = typeof label === 'string' ? label.trim() : '';
      if (!name || seen.has(name)) continue;
      seen.add(name);
      labels.push(name);
      if (labels.length >= 20) break;
    }
    item.labels = labels;
  }
  if (preview) item.preview = preview;
  if (typeof raw.parseError === 'string' && raw.parseError.trim()) item.parseError = raw.parseError.trim();
  return item;
}

function normalizePendingList(rawList: unknown[], repo: string): PendingSubmission[] {
  const out: PendingSubmission[] = [];
  const seen = new Set<number>();
  for (const raw of rawList) {
    const item = normalizePendingItem(raw, repo);
    if (!item || seen.has(item.issueNumber)) continue;
    seen.add(item.issueNumber);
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
      const cached = readCachedVote(issueNumber, options);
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
  responses.forEach((response, batchIndex) => {
    if (!response || !response.ok || !isRecord(response.body) || response.body.ok !== true) return;
    const votes = response.body.votes;
    if (!isRecord(votes)) return;
    anySuccess = true;
    for (const issueNumber of batches[batchIndex]) {
      const entry = normalizeVoteEntry(votes[String(issueNumber)], issueNumber);
      if (!entry) continue;
      out[String(issueNumber)] = entry;
      if (entry.error) removeCache(iruVoteCacheKey(issueNumber), options);
      else writeCachedVote(entry, options);
    }
  });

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
    const cached = readCachedVote(issue, options);
    if (cached) return cached;
  }
  const response = await requestJson(atlasVoteUrl(base, issue, refresh), options);
  if (!response || !response.ok || !isRecord(response.body) || response.body.ok !== true) return null;
  const votes = response.body.votes;
  if (!isRecord(votes)) return null;
  const entry = normalizeVoteEntry(votes[String(issue)], issue);
  if (!entry) return null;
  if (entry.error) removeCache(iruVoteCacheKey(issue), options);
  else writeCachedVote(entry, options);
  return entry;
}

/**
 * Fetches the bounded pending-submission list with votes and safe previews.
 * Local 1h cache is used unless `refresh` is set. Backend disabled / failure → null.
 */
export async function fetchAtlasPending(options: FetchPendingOptions = {}): Promise<AtlasPendingResult | null> {
  const base = await resolveBaseUrl(options);
  if (!base) return null;
  const refresh = options.refresh === true;
  if (!refresh) {
    const cached = readCachedPending(options);
    if (cached) return cached;
  }
  const response = await requestJson(atlasPendingUrl(base, refresh), options);
  if (!response || !response.ok || !isRecord(response.body) || response.body.ok !== true) return null;
  const rawPending = response.body.pending;
  if (!Array.isArray(rawPending)) return null;
  const repo = typeof response.body.repo === 'string' && response.body.repo.trim()
    ? response.body.repo.trim()
    : DEFAULT_ATLAS_REPO;
  const result: AtlasPendingResult = {
    pending: normalizePendingList(rawPending, repo),
    generatedAt: typeof response.body.generatedAt === 'string' ? response.body.generatedAt : '',
    stale: response.body.stale === true,
    cached: response.body.cached === true,
    repo,
  };
  writeCache(IRU_PENDING_CACHE_KEY, {
    pending: result.pending,
    generatedAt: result.generatedAt,
    stale: result.stale,
    repo: result.repo,
  }, options);
  return result;
}
