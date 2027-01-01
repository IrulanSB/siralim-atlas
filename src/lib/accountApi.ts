/**
 * Typed browser client + device session store for optional Siralim Atlas accounts
 * (iru-api Workstream D Phase 1: /v1/auth/*, /v1/me, /v1/me/builds*).
 *
 * Design rules:
 * - Every call resolves to a typed `{ ok: true, data, status }` or `{ ok: false, error, ... }`
 *   result; network errors, timeouts, malformed JSON and HTTP failures never throw.
 * - The bearer token is only ever sent in the `Authorization: Bearer` header and is never
 *   logged or placed in URLs. `Cache-Control: no-store` is set by the Worker.
 * - The session lives under `siralim-atlas.iru.auth.v1` (the `siralim-atlas.iru.*` namespace is
 *   excluded from backups and cleared by Settings → Storage → API cache / Delete everything).
 *   Expired sessions are dropped on load; only explicit invalid/expired-session 401s clear the session.
 * - Base URL comes from the same `api-config.json` as the existing `iruApi` client.
 */
import { fetchWithTimeout, getIruApiBaseUrl, normalizeApiBaseUrl, type CacheStorage } from './iruApi';
import type { Build } from './types';

export const AUTH_STORAGE_KEY = 'siralim-atlas.iru.auth.v1';
export const DEFAULT_ACCOUNT_API_TIMEOUT_MS = 8000;

export const ACCOUNT_USERNAME_MIN = 3;
export const ACCOUNT_USERNAME_MAX = 24;
export const ACCOUNT_DISPLAY_NAME_MAX = 60;
export const ACCOUNT_PASSWORD_MIN = 8;
export const ACCOUNT_PASSWORD_MAX = 128;
export const ACCOUNT_RECOVERY_CODE_COUNT = 10;

/**
 * Fallback cloud limits matching the v4.8 Worker contract (used until GET /v1/me or
 * GET /v1/me/backup/usage responds). All values are free-tier cloud backup limits.
 */
export const ACCOUNT_LIMIT_DEFAULTS = {
  maxBuilds: 150,
  maxActiveBuilds: 150,
  maxActiveBytes: 4 * 1024 * 1024,
  maxTotalBytes: 16 * 1024 * 1024,
  maxHistoryBytes: 8 * 1024 * 1024,
  maxTrashBytes: 4 * 1024 * 1024,
  maxBuildBytes: 256 * 1024,
  maxMetaBytes: 32 * 1024,
  maxTitleLength: 120,
  maxImportItems: 50,
  maxPageSize: 200,
  maxVersionsPerBuild: 5,
  versionCoalesceMinutes: 15,
  trashRetentionDays: 30,
  maxTombstones: 500,
  maxMutationsPerSync: 10,
  dailyWriteCredits: 200,
  dailySyncCalls: 2000,
} as const;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface AccountUser {
  id: string;
  username: string;
  displayName: string;
  createdAt: string;
  updatedAt: string;
}

export interface AuthSession {
  token: string;
  expiresAt: string;
  user: AccountUser;
}

export interface AccountUsage {
  /** Active (non-deleted) cloud builds. */
  buildsCount: number;
  /** Active build+meta JSON bytes. */
  bytesUsed: number;
  versionsCount: number;
  versionsBytes: number;
  trashCount: number;
  trashBytes: number;
  tombstoneCount: number;
  tombstonedCount: number;
  totalBuilds: number;
  /** Active + history + trash bytes (account total). */
  totalBytes: number;
  rows: number;
}

export interface AccountLimits {
  /** Active build slots (= maxActiveBuilds). */
  maxBuilds: number;
  maxActiveBuilds: number;
  /** Active build+meta JSON bytes. */
  maxActiveBytes: number;
  /** Whole-account bytes (active + history + trash). */
  maxTotalBytes: number;
  maxHistoryBytes: number;
  maxTrashBytes: number;
  maxBuildBytes: number;
  maxMetaBytes: number;
  maxTitleLength: number;
  maxImportItems: number;
  maxPageSize: number;
  maxVersionsPerBuild: number;
  versionCoalesceMinutes: number;
  trashRetentionDays: number;
  maxTombstones: number;
  maxMutationsPerSync: number;
  dailyWriteCredits: number;
  dailySyncCalls: number;
}

/** Service-wide (all accounts) free-tier guard state; `paused` pauses cloud writes. */
export interface BackupGlobalStatus {
  ok: boolean;
  paused: boolean;
  resetsAt: string;
  reason?: string;
}

/** Per-account daily sync budget state (resets at UTC midnight). */
export interface BackupDailyStatus {
  creditsRemaining: number;
  creditsUsed: number;
  creditsLimit: number;
  syncCallsRemaining: number;
  syncCallsUsed: number;
  syncCallsLimit: number;
  resetsAt: string;
}

export interface AccountMe {
  user: AccountUser;
  usage: AccountUsage;
  limits: AccountLimits;
  global: BackupGlobalStatus;
  daily: BackupDailyStatus;
}

export interface CloudBuildItem {
  id: string;
  title: string;
  build: Record<string, unknown> | null;
  meta: Record<string, unknown> | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface CloudBuildList {
  items: CloudBuildItem[];
  latestUpdatedAt: string | null;
  hasMore: boolean;
  nextSince: string | null;
}

export interface CloudBuildPutInput {
  title: string;
  build: Build | Record<string, unknown>;
  meta?: Record<string, unknown>;
  baseVersion?: number | null;
}

export interface CloudBuildPutResult {
  created: boolean;
  item: CloudBuildItem;
}

export interface CloudBuildDeleteResult {
  alreadyDeleted: boolean;
  item: CloudBuildItem;
}

export interface CloudBuildImportItem {
  id: string;
  title: string;
  build: Build | Record<string, unknown>;
  meta?: Record<string, unknown>;
}

export interface CloudBuildImportSkip {
  id: string;
  reason: string;
  server: CloudBuildItem | null;
}

export interface CloudBuildImportResult {
  created: CloudBuildItem[];
  skipped: CloudBuildImportSkip[];
  counts: { received: number; created: number; skipped: number };
}

export interface AccountItemError {
  index: number;
  id?: string;
  error: string;
  message: string;
  fieldErrors?: Record<string, string>;
}

/** A stored build version (metadata only; fetch the payload with getBuildVersion). */
export interface CloudBuildVersionMeta {
  buildId: string;
  version: number;
  title: string;
  sizeBytes: number;
  buildBytes: number;
  metaBytes: number;
  createdAt: string;
  updatedAt: string;
  current: boolean;
}

export interface CloudBuildVersionDetail extends CloudBuildVersionMeta {
  build: Record<string, unknown> | null;
  meta: Record<string, unknown> | null;
}

export interface CloudBuildVersionList {
  buildId: string;
  currentVersion: number;
  deletedAt: string | null;
  items: CloudBuildVersionMeta[];
  count: number;
  limits: { maxVersionsPerBuild: number; versionCoalesceMinutes: number; maxHistoryBytes: number };
}

export interface CloudTrashItem {
  id: string;
  title: string;
  version: number;
  sizeBytes: number;
  buildBytes: number;
  metaBytes: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string;
  expiresAt: string;
}

export interface CloudTrashDetail extends Omit<CloudTrashItem, 'deletedAt' | 'expiresAt'> {
  build: Record<string, unknown> | null;
  meta: Record<string, unknown> | null;
  deletedAt: string;
  expiresAt: string;
}

export type BackupMutationOp = 'put' | 'delete' | 'restore' | 'purge';

/** One idempotent cloud-backup mutation sent inside POST /v1/me/backup/sync. */
export interface BackupSyncMutation {
  clientMutationId: string;
  op: BackupMutationOp;
  buildId: string;
  baseVersion?: number | null;
  title?: string;
  build?: Build | Record<string, unknown>;
  meta?: Record<string, unknown>;
  version?: number;
  fromTrash?: boolean;
}

/** Per-item result inside a sync response (status 200 = success; 400/404/409/410/413 errors). */
export interface BackupSyncResultItem {
  clientMutationId: string;
  status: number;
  ok: boolean;
  error?: string;
  message?: string;
  item?: CloudBuildItem;
  server?: CloudBuildItem;
  fieldErrors?: Record<string, string>;
  scope?: string;
  created?: boolean;
  alreadyDeleted?: boolean;
  alreadyPurged?: boolean;
  purged?: boolean;
  restored?: boolean;
  restoredFrom?: { version?: number; fromTrash?: true };
  /** Worker returned 200 with no write/version bump because the active payload already matches. */
  unchanged?: boolean;
}

export interface BackupSyncResponse {
  results: BackupSyncResultItem[];
  items: CloudBuildItem[];
  latestUpdatedAt: string | null;
  hasMore: boolean;
  nextSince: string | null;
  usage: AccountUsage;
  limits: AccountLimits;
  global: BackupGlobalStatus;
  daily: BackupDailyStatus;
}

export interface BackupUsageResponse {
  usage: AccountUsage;
  limits: AccountLimits;
  global: BackupGlobalStatus;
  daily: BackupDailyStatus;
}

export interface CloudBuildRestoreInput {
  version?: number;
  fromTrash?: boolean;
  baseVersion: number;
  clientMutationId: string;
}

export interface CloudBuildRestoreResult {
  restored: true;
  restoredFrom: { version?: number; fromTrash?: true };
  item: CloudBuildItem;
}

export interface CloudTrashPurgeResult {
  purged: boolean;
  alreadyPurged: boolean;
  item: CloudBuildItem;
}

export interface AccountApiFailure {
  ok: false;
  error: string;
  message?: string;
  status?: number;
  fieldErrors?: Record<string, string>;
  retryAfter?: number;
  disabled?: boolean;
  /** True for transport/timeout failures (no HTTP response). */
  network?: boolean;
  server?: CloudBuildItem;
  usage?: Partial<AccountUsage>;
  limits?: Partial<AccountLimits>;
  itemErrors?: AccountItemError[];
  /** Cloud-backup pause/budget failure details (429 / 503). */
  reason?: string;
  scope?: string;
  resetsAt?: string;
  global?: BackupGlobalStatus;
  daily?: BackupDailyStatus;
}

export type AccountApiSuccess<T> = { ok: true; data: T; status: number };
export type AccountApiResult<T> = AccountApiSuccess<T> | AccountApiFailure;

export interface AccountApiOptions {
  /** Explicit base URL override (`''` or `null` disables the backend without reading config). */
  apiBaseUrl?: string | null;
  fetchImpl?: typeof fetch;
  storage?: CacheStorage | null;
  now?: () => number;
  timeoutMs?: number;
  /**
   * When false, register/recover/login return the session without saving it to device storage
   * (used while the one-time recovery codes step must be confirmed first). Defaults to true.
   */
  persistSession?: boolean;
}

export interface RegisterInput {
  username: string;
  password: string;
  displayName?: string;
  turnstileToken?: string | null;
}

export interface LoginInput {
  username: string;
  password: string;
  turnstileToken?: string | null;
}

export interface RecoverInput {
  username: string;
  recoveryCode: string;
  newPassword: string;
  turnstileToken?: string | null;
}

export interface ChangePasswordInput {
  currentPassword: string;
  newPassword: string;
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nonEmptyString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function stringOr(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function positiveInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

function defaultStorage(): CacheStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // Access can throw in hardened/private contexts.
  }
  return null;
}

function resolveStorage(options: AccountApiOptions): CacheStorage | null {
  return options.storage === undefined ? defaultStorage() : options.storage;
}

export function normalizeUsername(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim() : '';
}

/** Client-side username rule: 3–24 chars, letters/numbers/underscore. Returns an error or null. */
export function validateUsername(raw: unknown): string | null {
  const value = normalizeUsername(raw);
  if (!value) return 'Enter a username.';
  if (!/^[A-Za-z0-9_]{3,24}$/.test(value)) {
    return 'Username must be 3–24 letters, numbers or underscores.';
  }
  return null;
}

/** Client-side password rule: 8–128 characters. Returns an error or null. */
export function validatePassword(raw: unknown, label = 'Password'): string | null {
  const value = typeof raw === 'string' ? raw : '';
  if (!value) return `${label} is required.`;
  const length = Array.from(value).length;
  if (length < ACCOUNT_PASSWORD_MIN) return `${label} must be at least ${ACCOUNT_PASSWORD_MIN} characters.`;
  if (length > ACCOUNT_PASSWORD_MAX) return `${label} must be at most ${ACCOUNT_PASSWORD_MAX} characters.`;
  return null;
}

export function validateDisplayName(raw: unknown): string | null {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string') return 'Display name must be text.';
  const collapsed = raw.replace(/\s+/g, ' ').trim();
  if (Array.from(collapsed).length > ACCOUNT_DISPLAY_NAME_MAX) {
    return `Display name must be at most ${ACCOUNT_DISPLAY_NAME_MAX} characters.`;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Session store (device-local)
// ---------------------------------------------------------------------------

export type AuthSessionListener = (session: AuthSession | null) => void;
const authListeners = new Set<AuthSessionListener>();

/** Subscribe to session save/clear/expiry notifications. Returns an unsubscribe function. */
export function subscribeAuthSession(listener: AuthSessionListener): () => void {
  authListeners.add(listener);
  return () => { authListeners.delete(listener); };
}

/** Notify listeners (undefined reloads the current session from storage). */
export function notifyAuthSessionChanged(session?: AuthSession | null): void {
  const snapshot = session === undefined ? loadAuthSession() : session;
  for (const listener of Array.from(authListeners)) {
    try {
      listener(snapshot);
    } catch {
      // A broken listener must never break auth flows.
    }
  }
}

export function isAuthSessionExpired(session: AuthSession, now: number = Date.now()): boolean {
  const expires = Date.parse(session.expiresAt);
  return !Number.isFinite(expires) || expires <= now;
}

export function normalizeAccountUser(raw: unknown): AccountUser | null {
  if (!isRecord(raw)) return null;
  const id = nonEmptyString(raw.id);
  const username = nonEmptyString(raw.username);
  if (!id || !username) return null;
  const displayName = nonEmptyString(raw.displayName) ?? username;
  return {
    id,
    username,
    displayName,
    createdAt: stringOr(raw.createdAt),
    updatedAt: stringOr(raw.updatedAt),
  };
}

export function normalizeAuthSession(raw: unknown, now: number = Date.now()): AuthSession | null {
  if (!isRecord(raw)) return null;
  const token = nonEmptyString(raw.token);
  const expiresAt = nonEmptyString(raw.expiresAt);
  const user = normalizeAccountUser(raw.user);
  if (!token || !expiresAt || !user) return null;
  const session: AuthSession = { token, expiresAt, user };
  if (isAuthSessionExpired(session, now)) return null;
  return session;
}

/**
 * True only when the API explicitly reports the bearer token/session is invalid or expired.
 * Transient failures (network/timeout/5xx/429) and ambiguous 401s must never clear credentials.
 */
export function isSessionInvalidErrorCode(code: string | null | undefined): boolean {
  if (!code) return false;
  const normalized = code.trim().toLowerCase();
  switch (normalized) {
    case 'invalid_session':
    case 'invalid_token':
    case 'token_invalid':
    case 'session_expired':
    case 'expired_session':
    case 'token_expired':
    case 'expired_token':
    case 'expired':
    case 'invalid':
      return true;
    default:
      return normalized.startsWith('invalid_session');
  }
}

function removeStoredSession(storage: CacheStorage | null): void {
  if (!storage?.removeItem) return;
  try {
    storage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    // ignore hostile/full storage
  }
}

/**
 * Reads the stored session. Invalid or expired entries are removed and treated as signed out.
 * Never throws.
 */
export function loadAuthSession(
  storage: CacheStorage | null = defaultStorage(),
  now: number = Date.now(),
): AuthSession | null {
  if (!storage) return null;
  let raw: string | null = null;
  try {
    raw = storage.getItem(AUTH_STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    removeStoredSession(storage);
    return null;
  }
  const session = normalizeAuthSession(parsed, now);
  if (!session) removeStoredSession(storage);
  return session;
}

/** Removes the stored session when expired; returns true when an expired token was cleared. */
export function pruneAuthSession(
  storage: CacheStorage | null = defaultStorage(),
  now: number = Date.now(),
): boolean {
  if (!storage) return false;
  let raw: string | null = null;
  try {
    raw = storage.getItem(AUTH_STORAGE_KEY);
  } catch {
    return false;
  }
  if (!raw) return false;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    removeStoredSession(storage);
    notifyAuthSessionChanged(null);
    return true;
  }
  if (normalizeAuthSession(parsed, now)) return false;
  removeStoredSession(storage);
  notifyAuthSessionChanged(null);
  return true;
}

export function saveAuthSession(
  session: AuthSession,
  storage: CacheStorage | null = defaultStorage(),
): void {
  const clean: AuthSession = {
    token: session.token,
    expiresAt: session.expiresAt,
    user: session.user,
  };
  if (storage) {
    try {
      storage.setItem(AUTH_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Storage full/blocked: the in-memory listener still lets this tab use the session.
    }
  }
  notifyAuthSessionChanged(clean);
}

export function clearAuthSession(storage: CacheStorage | null = defaultStorage()): void {
  removeStoredSession(storage);
  notifyAuthSessionChanged(null);
}

// ---------------------------------------------------------------------------
// URL builders
// ---------------------------------------------------------------------------

function apiRoot(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

export function accountAuthUrl(
  baseUrl: string,
  action: 'register' | 'login' | 'logout' | 'recover' | 'password',
): string {
  return `${apiRoot(baseUrl)}/v1/auth/${action}`;
}

export function accountMeUrl(baseUrl: string): string {
  return `${apiRoot(baseUrl)}/v1/me`;
}

export function accountBuildsUrl(
  baseUrl: string,
  params: { since?: string | number | null } = {},
): string {
  const root = `${apiRoot(baseUrl)}/v1/me/builds`;
  const since = params.since;
  if (since === undefined || since === null || since === '') return root;
  return `${root}?since=${encodeURIComponent(String(since))}`;
}

export function accountBuildUrl(baseUrl: string, id: string): string {
  return `${apiRoot(baseUrl)}/v1/me/builds/${encodeURIComponent(id)}`;
}

export function accountImportUrl(baseUrl: string): string {
  return `${apiRoot(baseUrl)}/v1/me/builds/import`;
}

export function accountBackupSyncUrl(baseUrl: string): string {
  return `${apiRoot(baseUrl)}/v1/me/backup/sync`;
}

export function accountBackupUsageUrl(baseUrl: string): string {
  return `${apiRoot(baseUrl)}/v1/me/backup/usage`;
}

export function accountBuildVersionsUrl(baseUrl: string, id: string): string {
  return `${apiRoot(baseUrl)}/v1/me/builds/${encodeURIComponent(id)}/versions`;
}

export function accountBuildVersionUrl(baseUrl: string, id: string, version: number): string {
  return `${accountBuildVersionsUrl(baseUrl, id)}/${encodeURIComponent(String(version))}`;
}

export function accountBuildRestoreUrl(baseUrl: string, id: string): string {
  return `${apiRoot(baseUrl)}/v1/me/builds/${encodeURIComponent(id)}/restore`;
}

export function accountTrashUrl(baseUrl: string): string {
  return `${apiRoot(baseUrl)}/v1/me/trash`;
}

export function accountTrashItemUrl(baseUrl: string, id: string): string {
  return `${accountTrashUrl(baseUrl)}/${encodeURIComponent(id)}`;
}

// ---------------------------------------------------------------------------
// Response normalizers
// ---------------------------------------------------------------------------

export function normalizeAccountLimits(raw: unknown): AccountLimits {
  const src = isRecord(raw) ? raw : {};
  const pick = (keys: string[], fallback: number): number => {
    for (const key of keys) {
      const value = src[key];
      if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return value;
    }
    return fallback;
  };
  const maxActiveBuilds = pick(['maxActiveBuilds', 'maxBuilds'], ACCOUNT_LIMIT_DEFAULTS.maxBuilds);
  return {
    maxBuilds: maxActiveBuilds,
    maxActiveBuilds,
    maxActiveBytes: pick(['maxActiveBytes'], ACCOUNT_LIMIT_DEFAULTS.maxActiveBytes),
    // Legacy fallback: old responses sent maxTotalBytes as the active byte cap (2 MB).
    maxTotalBytes: pick(['maxTotalBytes'], ACCOUNT_LIMIT_DEFAULTS.maxTotalBytes),
    maxHistoryBytes: pick(['maxHistoryBytes'], ACCOUNT_LIMIT_DEFAULTS.maxHistoryBytes),
    maxTrashBytes: pick(['maxTrashBytes'], ACCOUNT_LIMIT_DEFAULTS.maxTrashBytes),
    maxBuildBytes: pick(['maxBuildBytes'], ACCOUNT_LIMIT_DEFAULTS.maxBuildBytes),
    maxMetaBytes: pick(['maxMetaBytes'], ACCOUNT_LIMIT_DEFAULTS.maxMetaBytes),
    maxTitleLength: pick(['maxTitleLength'], ACCOUNT_LIMIT_DEFAULTS.maxTitleLength),
    maxImportItems: pick(['maxImportItems'], ACCOUNT_LIMIT_DEFAULTS.maxImportItems),
    maxPageSize: pick(['maxPageSize'], ACCOUNT_LIMIT_DEFAULTS.maxPageSize),
    maxVersionsPerBuild: pick(['maxVersionsPerBuild'], ACCOUNT_LIMIT_DEFAULTS.maxVersionsPerBuild),
    versionCoalesceMinutes: pick(['versionCoalesceMinutes'], ACCOUNT_LIMIT_DEFAULTS.versionCoalesceMinutes),
    trashRetentionDays: pick(['trashRetentionDays'], ACCOUNT_LIMIT_DEFAULTS.trashRetentionDays),
    maxTombstones: pick(['maxTombstones'], ACCOUNT_LIMIT_DEFAULTS.maxTombstones),
    maxMutationsPerSync: pick(['maxMutationsPerSync'], ACCOUNT_LIMIT_DEFAULTS.maxMutationsPerSync),
    dailyWriteCredits: pick(['dailyWriteCredits'], ACCOUNT_LIMIT_DEFAULTS.dailyWriteCredits),
    dailySyncCalls: pick(['dailySyncCalls'], ACCOUNT_LIMIT_DEFAULTS.dailySyncCalls),
  };
}

export function normalizeAccountUsage(raw: unknown): AccountUsage {
  const src = isRecord(raw) ? raw : {};
  const count = (key: string) => Math.max(0, Math.floor(finiteNumber(src[key], 0)));
  return {
    buildsCount: count('buildsCount'),
    bytesUsed: count('bytesUsed'),
    versionsCount: count('versionsCount'),
    versionsBytes: count('versionsBytes'),
    trashCount: count('trashCount'),
    trashBytes: count('trashBytes'),
    tombstoneCount: count('tombstoneCount'),
    tombstonedCount: count('tombstonedCount') || count('tombstoneCount'),
    totalBuilds: count('totalBuilds'),
    totalBytes: count('totalBytes') || count('bytesUsed'),
    rows: count('rows'),
  };
}

function normalizeIsoOr(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function normalizeBackupGlobalStatus(raw: unknown): BackupGlobalStatus {
  const src = isRecord(raw) ? raw : {};
  const paused = src.paused === true || src.ok === false;
  const out: BackupGlobalStatus = {
    ok: src.ok === false ? false : !paused,
    paused,
    resetsAt: normalizeIsoOr(src.resetsAt),
  };
  const reason = nonEmptyString(src.reason);
  if (reason) out.reason = reason;
  return out;
}

export function normalizeBackupDailyStatus(raw: unknown): BackupDailyStatus {
  const src = isRecord(raw) ? raw : {};
  const creditsLimit = Math.max(0, Math.floor(finiteNumber(src.creditsLimit, ACCOUNT_LIMIT_DEFAULTS.dailyWriteCredits)));
  const syncCallsLimit = Math.max(0, Math.floor(finiteNumber(src.syncCallsLimit, ACCOUNT_LIMIT_DEFAULTS.dailySyncCalls)));
  return {
    creditsRemaining: Math.max(0, Math.floor(finiteNumber(src.creditsRemaining, creditsLimit))),
    creditsUsed: Math.max(0, Math.floor(finiteNumber(src.creditsUsed, 0))),
    creditsLimit,
    syncCallsRemaining: Math.max(0, Math.floor(finiteNumber(src.syncCallsRemaining, syncCallsLimit))),
    syncCallsUsed: Math.max(0, Math.floor(finiteNumber(src.syncCallsUsed, 0))),
    syncCallsLimit,
    resetsAt: normalizeIsoOr(src.resetsAt),
  };
}

export function normalizeBuildVersionMeta(raw: unknown): CloudBuildVersionMeta | null {
  if (!isRecord(raw)) return null;
  const buildId = nonEmptyString(raw.buildId);
  const version = positiveInt(raw.version);
  if (!buildId || !version) return null;
  const buildBytes = Math.max(0, Math.floor(finiteNumber(raw.buildBytes, 0)));
  const metaBytes = Math.max(0, Math.floor(finiteNumber(raw.metaBytes, 0)));
  return {
    buildId,
    version,
    title: stringOr(raw.title),
    sizeBytes: Math.max(0, Math.floor(finiteNumber(raw.sizeBytes, buildBytes + metaBytes))),
    buildBytes,
    metaBytes,
    createdAt: normalizeIsoOr(raw.createdAt),
    updatedAt: normalizeIsoOr(raw.updatedAt),
    current: raw.current === true,
  };
}

export function normalizeTrashItem(raw: unknown): CloudTrashItem | null {
  if (!isRecord(raw)) return null;
  const id = nonEmptyString(raw.id);
  const version = positiveInt(raw.version);
  const deletedAt = nonEmptyString(raw.deletedAt);
  if (!id || !version || !deletedAt) return null;
  const buildBytes = Math.max(0, Math.floor(finiteNumber(raw.buildBytes, 0)));
  const metaBytes = Math.max(0, Math.floor(finiteNumber(raw.metaBytes, 0)));
  return {
    id,
    title: stringOr(raw.title),
    version,
    sizeBytes: Math.max(0, Math.floor(finiteNumber(raw.sizeBytes, buildBytes + metaBytes))),
    buildBytes,
    metaBytes,
    createdAt: normalizeIsoOr(raw.createdAt),
    updatedAt: normalizeIsoOr(raw.updatedAt),
    deletedAt,
    expiresAt: normalizeIsoOr(raw.expiresAt),
  };
}

export function normalizeCloudBuildItem(raw: unknown): CloudBuildItem | null {
  if (!isRecord(raw)) return null;
  const id = nonEmptyString(raw.id);
  const version = positiveInt(raw.version);
  if (!id || !version) return null;
  const deletedAt = typeof raw.deletedAt === 'string' && raw.deletedAt.trim() ? raw.deletedAt : null;
  const build = deletedAt ? null : (isRecord(raw.build) ? raw.build : null);
  const meta = deletedAt ? null : (isRecord(raw.meta) ? raw.meta : null);
  return {
    id,
    title: stringOr(raw.title),
    build,
    meta,
    version,
    createdAt: stringOr(raw.createdAt),
    updatedAt: stringOr(raw.updatedAt),
    deletedAt,
  };
}

function normalizeFieldErrors(raw: unknown): Record<string, string> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value.trim()) out[key] = value.trim();
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeItemErrors(raw: unknown): AccountItemError[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: AccountItemError[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const message = nonEmptyString(item.message) ?? nonEmptyString(item.error) ?? 'Invalid item.';
    const error = nonEmptyString(item.error) ?? 'invalid_item';
    const fieldErrors = normalizeFieldErrors(item.fieldErrors);
    const entry: AccountItemError = {
      index: typeof item.index === 'number' && Number.isFinite(item.index) ? Math.max(0, Math.floor(item.index)) : 0,
      error,
      message,
    };
    if (typeof item.id === 'string' && item.id) entry.id = item.id;
    if (fieldErrors) entry.fieldErrors = fieldErrors;
    out.push(entry);
  }
  return out.length > 0 ? out : undefined;
}

interface ParsedAuthPayload {
  token: string;
  expiresAt: string;
  user: AccountUser;
  recoveryCodes?: string[];
}

function parseAuthPayload(raw: unknown, withRecoveryCodes: boolean): ParsedAuthPayload | null {
  if (!isRecord(raw)) return null;
  const token = nonEmptyString(raw.token);
  const expiresAt = nonEmptyString(raw.expiresAt);
  const user = normalizeAccountUser(raw.user);
  if (!token || !expiresAt || !user) return null;
  const out: ParsedAuthPayload = { token, expiresAt, user };
  if (withRecoveryCodes) {
    out.recoveryCodes = Array.isArray(raw.recoveryCodes)
      ? raw.recoveryCodes.filter((code): code is string => typeof code === 'string' && code.trim().length > 0)
      : [];
  }
  return out;
}

function parseMePayload(raw: unknown): AccountMe | null {
  if (!isRecord(raw)) return null;
  const user = normalizeAccountUser(raw.user);
  if (!user) return null;
  return {
    user,
    usage: normalizeAccountUsage(raw.usage),
    limits: normalizeAccountLimits(raw.limits),
    global: normalizeBackupGlobalStatus(raw.global),
    daily: normalizeBackupDailyStatus(raw.daily),
  };
}

function parseBackupUsagePayload(raw: unknown): BackupUsageResponse | null {
  if (!isRecord(raw)) return null;
  if (!isRecord(raw.usage)) return null;
  return {
    usage: normalizeAccountUsage(raw.usage),
    limits: normalizeAccountLimits(raw.limits),
    global: normalizeBackupGlobalStatus(raw.global),
    daily: normalizeBackupDailyStatus(raw.daily),
  };
}

function parseSyncResultItem(raw: unknown): BackupSyncResultItem | null {
  if (!isRecord(raw)) return null;
  const clientMutationId = typeof raw.clientMutationId === 'string' ? raw.clientMutationId : '';
  const status = Math.floor(finiteNumber(raw.status, 0));
  const ok = raw.ok === true;
  const out: BackupSyncResultItem = { clientMutationId, status, ok };
  const error = nonEmptyString(raw.error);
  if (error) out.error = error;
  const message = nonEmptyString(raw.message);
  if (message) out.message = message;
  if (raw.item !== undefined && raw.item !== null) {
    const item = normalizeCloudBuildItem(raw.item);
    if (item) out.item = item;
  }
  if (raw.server !== undefined && raw.server !== null) {
    const server = normalizeCloudBuildItem(raw.server);
    if (server) out.server = server;
  }
  const fieldErrors = normalizeFieldErrors(raw.fieldErrors);
  if (fieldErrors) out.fieldErrors = fieldErrors;
  const scope = nonEmptyString(raw.scope);
  if (scope) out.scope = scope;
  if (raw.created === true) out.created = true;
  if (raw.alreadyDeleted === true) out.alreadyDeleted = true;
  if (raw.alreadyPurged === true) out.alreadyPurged = true;
  if (raw.purged === true) out.purged = true;
  if (raw.restored === true) out.restored = true;
  if (raw.unchanged === true) out.unchanged = true;
  if (isRecord(raw.restoredFrom)) {
    const restoredFrom: { version?: number; fromTrash?: true } = {};
    const v = positiveInt(raw.restoredFrom.version);
    if (v) restoredFrom.version = v;
    if (raw.restoredFrom.fromTrash === true) restoredFrom.fromTrash = true;
    out.restoredFrom = restoredFrom;
  }
  return out;
}

function parseSyncPayload(raw: unknown): BackupSyncResponse | null {
  if (!isRecord(raw) || !Array.isArray(raw.results) || !Array.isArray(raw.items)) return null;
  const results: BackupSyncResultItem[] = [];
  for (const entry of raw.results) {
    const item = parseSyncResultItem(entry);
    if (item) results.push(item);
  }
  const items: CloudBuildItem[] = [];
  for (const entry of raw.items) {
    const item = normalizeCloudBuildItem(entry);
    if (item) items.push(item);
  }
  return {
    results,
    items,
    latestUpdatedAt: typeof raw.latestUpdatedAt === 'string' ? raw.latestUpdatedAt : null,
    hasMore: raw.hasMore === true,
    nextSince: typeof raw.nextSince === 'string' ? raw.nextSince : null,
    usage: normalizeAccountUsage(raw.usage),
    limits: normalizeAccountLimits(raw.limits),
    global: normalizeBackupGlobalStatus(raw.global),
    daily: normalizeBackupDailyStatus(raw.daily),
  };
}

function parseVersionListPayload(raw: unknown): CloudBuildVersionList | null {
  if (!isRecord(raw) || !Array.isArray(raw.items)) return null;
  const buildId = nonEmptyString(raw.buildId);
  if (!buildId) return null;
  const items: CloudBuildVersionMeta[] = [];
  for (const entry of raw.items) {
    const item = normalizeBuildVersionMeta(entry);
    if (item) items.push(item);
  }
  const limitsRaw = isRecord(raw.limits) ? raw.limits : {};
  return {
    buildId,
    currentVersion: Math.max(0, Math.floor(finiteNumber(raw.currentVersion, 0))),
    deletedAt: nonEmptyString(raw.deletedAt),
    items,
    count: Math.max(0, Math.floor(finiteNumber(raw.count, items.length))),
    limits: {
      maxVersionsPerBuild: Math.max(0, Math.floor(finiteNumber(limitsRaw.maxVersionsPerBuild, ACCOUNT_LIMIT_DEFAULTS.maxVersionsPerBuild))),
      versionCoalesceMinutes: Math.max(0, Math.floor(finiteNumber(limitsRaw.versionCoalesceMinutes, ACCOUNT_LIMIT_DEFAULTS.versionCoalesceMinutes))),
      maxHistoryBytes: Math.max(0, Math.floor(finiteNumber(limitsRaw.maxHistoryBytes, ACCOUNT_LIMIT_DEFAULTS.maxHistoryBytes))),
    },
  };
}

function parseVersionDetailPayload(raw: unknown): CloudBuildVersionDetail | null {
  if (!isRecord(raw)) return null;
  const item = normalizeBuildVersionMeta(raw.item);
  if (!item) return null;
  const src = raw.item as Record<string, unknown>;
  return {
    ...item,
    build: isRecord(src.build) ? src.build : null,
    meta: isRecord(src.meta) ? src.meta : null,
  };
}

function parseTrashListPayload(raw: unknown): { items: CloudTrashItem[]; count: number } | null {
  if (!isRecord(raw) || !Array.isArray(raw.items)) return null;
  const items: CloudTrashItem[] = [];
  for (const entry of raw.items) {
    const item = normalizeTrashItem(entry);
    if (item) items.push(item);
  }
  return { items, count: Math.max(0, Math.floor(finiteNumber(raw.count, items.length))) };
}

function parseTrashDetailPayload(raw: unknown): { item: CloudTrashDetail } | null {
  if (!isRecord(raw)) return null;
  const item = normalizeTrashItem(raw.item);
  if (!item) return null;
  const src = raw.item as Record<string, unknown>;
  return {
    item: {
      ...item,
      build: isRecord(src.build) ? src.build : null,
      meta: isRecord(src.meta) ? src.meta : null,
    },
  };
}

function parseRestorePayload(raw: unknown): CloudBuildRestoreResult | null {
  if (!isRecord(raw)) return null;
  const item = normalizeCloudBuildItem(raw.item);
  if (!item) return null;
  const restoredFrom: { version?: number; fromTrash?: true } = {};
  if (isRecord(raw.restoredFrom)) {
    const v = positiveInt(raw.restoredFrom.version);
    if (v) restoredFrom.version = v;
    if (raw.restoredFrom.fromTrash === true) restoredFrom.fromTrash = true;
  }
  return { restored: true, restoredFrom, item };
}

function parsePurgePayload(raw: unknown): CloudTrashPurgeResult | null {
  if (!isRecord(raw)) return null;
  const item = normalizeCloudBuildItem(raw.item);
  if (!item) return null;
  return { purged: raw.purged === true, alreadyPurged: raw.alreadyPurged === true, item };
}

function parseBuildList(raw: unknown): CloudBuildList | null {
  if (!isRecord(raw) || !Array.isArray(raw.items)) return null;
  const items: CloudBuildItem[] = [];
  for (const entry of raw.items) {
    const item = normalizeCloudBuildItem(entry);
    if (item) items.push(item);
  }
  const latestUpdatedAt = typeof raw.latestUpdatedAt === 'string'
    ? raw.latestUpdatedAt
    : raw.latestUpdatedAt === null
      ? null
      : items.length > 0
        ? items[items.length - 1].updatedAt
        : null;
  return {
    items,
    latestUpdatedAt,
    hasMore: raw.hasMore === true,
    nextSince: typeof raw.nextSince === 'string' ? raw.nextSince : null,
  };
}

function parsePutResult(raw: unknown): CloudBuildPutResult | null {
  if (!isRecord(raw)) return null;
  const item = normalizeCloudBuildItem(raw.item);
  if (!item) return null;
  return { created: raw.created === true, item };
}

function parseDeleteResult(raw: unknown): CloudBuildDeleteResult | null {
  if (!isRecord(raw)) return null;
  const item = normalizeCloudBuildItem(raw.item);
  if (!item) return null;
  return { alreadyDeleted: raw.alreadyDeleted === true, item };
}

function parseImportResult(raw: unknown): CloudBuildImportResult | null {
  if (!isRecord(raw)) return null;
  const createdRaw = Array.isArray(raw.created) ? raw.created : [];
  const created: CloudBuildItem[] = [];
  for (const entry of createdRaw) {
    const item = normalizeCloudBuildItem(entry);
    if (item) created.push(item);
  }
  const skipped: CloudBuildImportSkip[] = [];
  if (Array.isArray(raw.skipped)) {
    for (const entry of raw.skipped) {
      if (!isRecord(entry)) continue;
      const id = nonEmptyString(entry.id);
      if (!id) continue;
      skipped.push({
        id,
        reason: nonEmptyString(entry.reason) ?? 'skipped',
        server: entry.server == null ? null : normalizeCloudBuildItem(entry.server),
      });
    }
  }
  const countsRaw = isRecord(raw.counts) ? raw.counts : {};
  return {
    created,
    skipped,
    counts: {
      received: Math.max(0, Math.floor(finiteNumber(countsRaw.received, created.length + skipped.length))),
      created: Math.max(0, Math.floor(finiteNumber(countsRaw.created, created.length))),
      skipped: Math.max(0, Math.floor(finiteNumber(countsRaw.skipped, skipped.length))),
    },
  };
}

function parseFailure(status: number, body: unknown, retryAfterHeader?: number): AccountApiFailure {
  const src = isRecord(body) ? body : {};
  const failure: AccountApiFailure = {
    ok: false,
    error: nonEmptyString(src.error) ?? (status === 429 ? 'rate_limited' : `http_${status}`),
    status,
  };
  const message = nonEmptyString(src.message);
  if (message) failure.message = message;
  const fieldErrors = normalizeFieldErrors(src.fieldErrors);
  if (fieldErrors) failure.fieldErrors = fieldErrors;
  const retryAfterRaw = src.retryAfter;
  const retryAfter = typeof retryAfterRaw === 'number' && Number.isFinite(retryAfterRaw) && retryAfterRaw > 0
    ? retryAfterRaw
    : retryAfterHeader;
  if (retryAfter !== undefined && Number.isFinite(retryAfter) && retryAfter > 0) failure.retryAfter = retryAfter;
  if (src.server !== undefined && src.server !== null) {
    const server = normalizeCloudBuildItem(src.server);
    if (server) failure.server = server;
  }
  if (isRecord(src.usage)) failure.usage = normalizeAccountUsage(src.usage);
  if (isRecord(src.limits)) failure.limits = normalizeAccountLimits(src.limits);
  const itemErrors = normalizeItemErrors(src.itemErrors);
  if (itemErrors) failure.itemErrors = itemErrors;
  const reason = nonEmptyString(src.reason);
  if (reason) failure.reason = reason;
  const scope = nonEmptyString(src.scope);
  if (scope) failure.scope = scope;
  const resetsAt = nonEmptyString(src.resetsAt);
  if (resetsAt) failure.resetsAt = resetsAt;
  if (isRecord(src.global)) failure.global = normalizeBackupGlobalStatus(src.global);
  if (isRecord(src.daily)) failure.daily = normalizeBackupDailyStatus(src.daily);
  return failure;
}

function formatCloudBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(bytes % (1024 * 1024) === 0 ? 0 : 1)} MB`;
}

/** Human-readable copy for an account/sync API failure. Never includes any token. */
export function describeAccountError(
  failure: AccountApiFailure,
  context: 'login' | 'register' | 'recover' | 'password' | 'general' = 'general',
): string {
  if (failure.disabled) return 'Accounts are unavailable — the cloud backend is not configured.';
  const code = failure.error;
  switch (code) {
    case 'network_error':
      return 'Network unavailable — check your connection and retry.';
    case 'timeout':
      return 'The request timed out — check your connection and retry.';
    case 'rate_limited': {
      const wait = failure.retryAfter != null ? ` Try again in ${Math.ceil(failure.retryAfter)}s.` : ' Wait a moment and retry.';
      return `Too many requests.${wait}`;
    }
    case 'turnstile_failed':
    case 'turnstile_required':
      return 'Verification failed — retry.';
    case 'turnstile_unavailable':
      return 'Verification is temporarily unavailable — retry in a moment.';
    case 'invalid_credentials':
      return 'Incorrect username or password.';
    case 'invalid_recovery':
      return 'That username and recovery code did not match. Recovery codes are single-use.';
    case 'username_taken':
      return 'That username is already taken.';
    case 'invalid_password':
      return 'Current password is incorrect.';
    case 'account_disabled':
      return 'This account is disabled.';
    case 'unauthorized':
    case 'invalid_session':
    case 'not_signed_in':
    case 'session_expired':
      return 'Your session expired — sign in again.';
    case 'version_conflict':
      return 'The cloud copy changed. Review the conflict and choose how to continue.';
    case 'version_expired':
      return 'That cloud version or trash item has expired and can no longer be restored.';
    case 'sync_budget_exceeded':
      return failure.reason === 'sync_calls'
        ? 'Daily cloud sync limit reached (2000 calls/day). Sync pauses until the UTC day resets; local saving keeps working.'
        : 'Daily cloud write budget reached (200 backup credits/day). Sync pauses until the UTC day resets; local saving keeps working.';
    case 'cloud_backup_paused':
      return 'Cloud backup is temporarily paused to stay inside free-tier limits. Local saving keeps working; sync resumes after the pause or UTC day reset.';
    case 'build_quota_exceeded': {
      const max = failure.limits?.maxActiveBuilds ?? failure.limits?.maxBuilds ?? ACCOUNT_LIMIT_DEFAULTS.maxBuilds;
      return `Cloud build limit reached (${max} active builds). Delete a cloud build or keep this one on this device.`;
    }
    case 'storage_quota_exceeded': {
      const scope = failure.scope;
      if (scope === 'history') return 'Cloud version history is full (8 MB). Purge older items or keep this build on this device.';
      if (scope === 'trash') return 'Cloud trash is full (4 MB). Delete trash items forever or keep this build on this device.';
      if (scope === 'total') return 'Cloud account storage is full (16 MB total). Delete cloud or trash items, or keep this build on this device.';
      return `Cloud active storage is full (${formatCloudBytes(failure.limits?.maxActiveBytes ?? ACCOUNT_LIMIT_DEFAULTS.maxActiveBytes)} across builds). Delete a cloud build or keep this one on this device.`;
    }
    case 'build_too_large': {
      const max = failure.limits?.maxBuildBytes ?? ACCOUNT_LIMIT_DEFAULTS.maxBuildBytes;
      return `This build is too large for cloud sync (${formatCloudBytes(max)} max). It remains in your local library.`;
    }
    case 'meta_too_large':
      return 'Build metadata is too large for cloud sync. It remains in your local library.';
    case 'payload_too_large':
      return 'The upload is too large for the cloud backend. It remains in your local library.';
    case 'build_not_found':
    case 'trash_not_found':
    case 'version_not_found':
      return 'That cloud build was not found in your account (it may have been deleted or purged).';
    case 'invalid_build':
    case 'invalid_id':
    case 'invalid_json':
    case 'invalid_request':
    case 'invalid_registration':
    case 'invalid_import':
      if (failure.fieldErrors) {
        const first = Object.values(failure.fieldErrors)[0];
        if (first) return first;
      }
      if (context === 'login') return 'Enter your username and password.';
      if (context === 'register') return 'Check the account fields and retry.';
      if (context === 'recover') return 'Check the recovery fields and retry.';
      return failure.message || 'Some fields need attention — check them and retry.';
    case 'database_unavailable':
    case 'upstream_unavailable':
    case 'http_502':
    case 'http_503':
    case 'http_504':
      return 'Cloud sync is temporarily unavailable — retry in a moment.';
    default:
      if (failure.network) return 'Network unavailable — check your connection and retry.';
      return failure.message || `Request failed (${code}).`;
  }
}

// ---------------------------------------------------------------------------
// Request plumbing
// ---------------------------------------------------------------------------

async function resolveBaseUrl(options: AccountApiOptions): Promise<string> {
  if (Object.prototype.hasOwnProperty.call(options, 'apiBaseUrl') && options.apiBaseUrl !== undefined) {
    return normalizeApiBaseUrl(options.apiBaseUrl);
  }
  try {
    return await getIruApiBaseUrl({ fetchImpl: options.fetchImpl, timeoutMs: options.timeoutMs });
  } catch {
    return '';
  }
}

function headerRetryAfter(res: Response): number | undefined {
  try {
    const raw = res.headers?.get?.('Retry-After');
    if (!raw) return undefined;
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : undefined;
  } catch {
    return undefined;
  }
}

interface AccountRequestArgs {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  body?: unknown;
  /** When true, attaches the stored session bearer token (and clears it only on invalid_session/expired). */
  auth: boolean;
  timeoutMs?: number;
}

async function accountRequest<T>(
  args: AccountRequestArgs,
  options: AccountApiOptions,
  parse: (body: Record<string, unknown>, status: number) => T | null,
): Promise<AccountApiResult<T>> {
  const base = await resolveBaseUrl(options);
  if (!base) {
    return { ok: false, error: 'disabled', disabled: true, message: 'The cloud backend is not configured.' };
  }
  const storage = resolveStorage(options);
  const now = (options.now ?? Date.now)();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (args.body !== undefined) headers['Content-Type'] = 'application/json';
  let session: AuthSession | null = null;
  if (args.auth) {
    session = loadAuthSession(storage, now);
    if (!session) {
      return { ok: false, error: 'not_signed_in', status: 401, message: 'Sign in to continue.' };
    }
    headers.Authorization = `Bearer ${session.token}`;
  }
  const url = `${base.replace(/\/+$/, '')}${args.path}`;
  const init: RequestInit = { method: args.method, headers, cache: 'no-store' };
  if (args.body !== undefined) init.body = JSON.stringify(args.body);
  let res: Response;
  try {
    res = await fetchWithTimeout(
      url,
      init,
      args.timeoutMs ?? options.timeoutMs ?? DEFAULT_ACCOUNT_API_TIMEOUT_MS,
      options.fetchImpl,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    const timedOut = /timed out/i.test(message);
    return {
      ok: false,
      error: timedOut ? 'timeout' : 'network_error',
      network: true,
      message: timedOut ? 'The request timed out.' : 'Network unavailable.',
    };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (res.status === 401 && args.auth) {
    const failure = parseFailure(res.status, body, headerRetryAfter(res));
    // Only a genuine invalid/expired-session code may clear local credentials; an
    // ambiguous 401 (e.g. missing/malformed header via a proxy) keeps the stored session.
    if (isSessionInvalidErrorCode(failure.error)) {
      clearAuthSession(storage);
    }
    return failure;
  }
  if (!res.ok || (isRecord(body) && body.ok === false)) {
    const failure = parseFailure(res.status, body, headerRetryAfter(res));
    if (res.status === 401 && !args.auth) {
      // Keep endpoint-neutral codes for failed sign-in attempts.
      const errCode = isRecord(body) ? nonEmptyString(body.error) : null;
      if (errCode) failure.error = errCode;
    }
    return failure;
  }
  if (!isRecord(body)) {
    return { ok: false, error: 'invalid_response', status: res.status, message: 'Unexpected response from the cloud backend.' };
  }
  const parsed = parse(body, res.status);
  if (parsed === null) {
    return { ok: false, error: 'invalid_response', status: res.status, message: 'Unexpected response from the cloud backend.' };
  }
  return { ok: true, data: parsed, status: res.status };
}

function turnstileField(token: string | null | undefined): { turnstileToken?: string } {
  // Auth endpoints no longer require Turnstile; keep accepting an optional token for old clients.
  return typeof token === 'string' && token ? { turnstileToken: token } : {};
}

// ---------------------------------------------------------------------------
// Auth endpoints
// ---------------------------------------------------------------------------

export interface AuthWithRecoveryCodes extends AuthSession {
  recoveryCodes: string[];
}

/** POST /v1/auth/register — creates the account, stores the session and returns one-time recovery codes. */
export async function register(
  input: RegisterInput,
  options: AccountApiOptions = {},
): Promise<AccountApiResult<AuthWithRecoveryCodes>> {
  const payload: Record<string, unknown> = {
    username: normalizeUsername(input.username),
    password: input.password,
    ...turnstileField(input.turnstileToken),
  };
  const displayName = typeof input.displayName === 'string' ? input.displayName.replace(/\s+/g, ' ').trim() : '';
  if (displayName) payload.displayName = displayName;
  const result = await accountRequest(
    { method: 'POST', path: '/v1/auth/register', body: payload, auth: false },
    options,
    (body) => parseAuthPayload(body, true),
  );
  if (!result.ok) return result;
  const parsed = result.data as ParsedAuthPayload;
  const session: AuthSession = { token: parsed.token, expiresAt: parsed.expiresAt, user: parsed.user };
  if (options.persistSession !== false) saveAuthSession(session, resolveStorage(options));
  return {
    ok: true,
    status: result.status,
    data: { ...session, recoveryCodes: parsed.recoveryCodes ?? [] },
  };
}

/** POST /v1/auth/login — stores the session on success. */
export async function login(
  input: LoginInput,
  options: AccountApiOptions = {},
): Promise<AccountApiResult<AuthSession>> {
  const payload = {
    username: normalizeUsername(input.username),
    password: input.password,
    ...turnstileField(input.turnstileToken),
  };
  const result = await accountRequest(
    { method: 'POST', path: '/v1/auth/login', body: payload, auth: false },
    options,
    (body) => parseAuthPayload(body, false),
  );
  if (!result.ok) return result;
  const parsed = result.data as ParsedAuthPayload;
  const session: AuthSession = { token: parsed.token, expiresAt: parsed.expiresAt, user: parsed.user };
  if (options.persistSession !== false) saveAuthSession(session, resolveStorage(options));
  return { ok: true, status: result.status, data: session };
}

/**
 * POST /v1/auth/logout — revokes the current session server-side when possible.
 * Always clears the local session (so sync stops) even if the request fails.
 */
export async function logout(options: AccountApiOptions = {}): Promise<AccountApiResult<{ revoked: boolean }>> {
  const storage = resolveStorage(options);
  const session = loadAuthSession(storage, (options.now ?? Date.now)());
  let result: AccountApiResult<{ revoked: boolean }>;
  if (!session) {
    result = { ok: true, status: 200, data: { revoked: false } };
  } else {
    result = await accountRequest(
      { method: 'POST', path: '/v1/auth/logout', auth: true },
      options,
      (body) => ({ revoked: body.revoked === true }),
    );
  }
  clearAuthSession(storage);
  return result;
}

/** POST /v1/auth/recover — redeems a single-use recovery code, replaces codes, auto-signs-in. */
export async function recover(
  input: RecoverInput,
  options: AccountApiOptions = {},
): Promise<AccountApiResult<AuthWithRecoveryCodes>> {
  const payload = {
    username: normalizeUsername(input.username),
    recoveryCode: typeof input.recoveryCode === 'string' ? input.recoveryCode.trim() : '',
    newPassword: input.newPassword,
    ...turnstileField(input.turnstileToken),
  };
  const result = await accountRequest(
    { method: 'POST', path: '/v1/auth/recover', body: payload, auth: false },
    options,
    (body) => parseAuthPayload(body, true),
  );
  if (!result.ok) return result;
  const parsed = result.data as ParsedAuthPayload;
  const session: AuthSession = { token: parsed.token, expiresAt: parsed.expiresAt, user: parsed.user };
  if (options.persistSession !== false) saveAuthSession(session, resolveStorage(options));
  return {
    ok: true,
    status: result.status,
    data: { ...session, recoveryCodes: parsed.recoveryCodes ?? [] },
  };
}

/** POST /v1/auth/password — changes the password; keeps this session, revokes other sessions. */
export async function changePassword(
  input: ChangePasswordInput,
  options: AccountApiOptions = {},
): Promise<AccountApiResult<{ revokedOtherSessions: number }>> {
  return accountRequest(
    {
      method: 'POST',
      path: '/v1/auth/password',
      body: { currentPassword: input.currentPassword, newPassword: input.newPassword },
      auth: true,
    },
    options,
    (body) => ({ revokedOtherSessions: Math.max(0, Math.floor(finiteNumber(body.revokedOtherSessions, 0))) }),
  );
}

// ---------------------------------------------------------------------------
// Profile + cloud build endpoints
// ---------------------------------------------------------------------------

/** GET /v1/me — profile, usage and limits. */
export async function me(options: AccountApiOptions = {}): Promise<AccountApiResult<AccountMe>> {
  return accountRequest({ method: 'GET', path: '/v1/me', auth: true }, options, (body) => parseMePayload(body));
}

/** GET /v1/me/builds?since=... — incremental pull (active builds + tombstones). */
export async function listBuilds(
  params: { since?: string | number | null } = {},
  options: AccountApiOptions = {},
): Promise<AccountApiResult<CloudBuildList>> {
  const since = params.since;
  const query = since !== undefined && since !== null && since !== ''
    ? `?since=${encodeURIComponent(String(since))}`
    : '';
  return accountRequest({ method: 'GET', path: `/v1/me/builds${query}`, auth: true }, options, (body) => parseBuildList(body));
}

/** GET /v1/me/builds/:id — one build or tombstone. */
export async function getBuild(
  id: string,
  options: AccountApiOptions = {},
): Promise<AccountApiResult<{ item: CloudBuildItem }>> {
  return accountRequest(
    { method: 'GET', path: `/v1/me/builds/${encodeURIComponent(id)}`, auth: true },
    options,
    (body) => {
      const item = normalizeCloudBuildItem(body.item);
      return item ? { item } : null;
    },
  );
}

/** PUT /v1/me/builds/:id — create (no baseVersion) or optimistic update. */
export async function putBuild(
  id: string,
  input: CloudBuildPutInput,
  options: AccountApiOptions = {},
): Promise<AccountApiResult<CloudBuildPutResult>> {
  const payload: Record<string, unknown> = {
    title: input.title,
    build: input.build,
  };
  if (input.meta !== undefined) payload.meta = input.meta;
  if (input.baseVersion !== undefined && input.baseVersion !== null) payload.baseVersion = input.baseVersion;
  return accountRequest(
    { method: 'PUT', path: `/v1/me/builds/${encodeURIComponent(id)}`, body: payload, auth: true },
    options,
    (body) => parsePutResult(body),
  );
}

/** DELETE /v1/me/builds/:id — idempotent tombstone (optional baseVersion guard). */
export async function deleteBuild(
  id: string,
  input: { baseVersion?: number | null } = {},
  options: AccountApiOptions = {},
): Promise<AccountApiResult<CloudBuildDeleteResult>> {
  const payload = input.baseVersion !== undefined && input.baseVersion !== null
    ? { baseVersion: input.baseVersion }
    : undefined;
  return accountRequest(
    { method: 'DELETE', path: `/v1/me/builds/${encodeURIComponent(id)}`, body: payload, auth: true },
    options,
    (body) => parseDeleteResult(body),
  );
}

/** POST /v1/me/builds/import — idempotent bulk upload of local device builds (legacy endpoint). */
export async function importBuilds(
  builds: CloudBuildImportItem[],
  options: AccountApiOptions = {},
): Promise<AccountApiResult<CloudBuildImportResult>> {
  return accountRequest(
    {
      method: 'POST',
      path: '/v1/me/builds/import',
      body: { builds },
      auth: true,
      timeoutMs: Math.max(options.timeoutMs ?? 0, 15000),
    },
    options,
    (body) => parseImportResult(body),
  );
}

// ---------------------------------------------------------------------------
// v4.8 cloud backup: batched idempotent sync, usage, versions, trash
// ---------------------------------------------------------------------------

/**
 * POST /v1/me/backup/sync — batched, idempotent mutations (≤10) + incremental delta pull.
 * `results[i].clientMutationId` maps each per-item outcome back to its intent.
 */
export async function backupSync(
  input: { since?: string | null; mutations?: BackupSyncMutation[] },
  options: AccountApiOptions = {},
): Promise<AccountApiResult<BackupSyncResponse>> {
  const payload: Record<string, unknown> = {};
  if (input.since) payload.since = input.since;
  if (input.mutations !== undefined) payload.mutations = input.mutations;
  return accountRequest(
    {
      method: 'POST',
      path: '/v1/me/backup/sync',
      body: payload,
      auth: true,
      timeoutMs: Math.max(options.timeoutMs ?? 0, 15000),
    },
    options,
    (body) => parseSyncPayload(body),
  );
}

/** GET /v1/me/backup/usage — per-account usage/limits, daily budget and global pause state. */
export async function getBackupUsage(
  options: AccountApiOptions = {},
): Promise<AccountApiResult<BackupUsageResponse>> {
  return accountRequest(
    { method: 'GET', path: '/v1/me/backup/usage', auth: true },
    options,
    (body) => parseBackupUsagePayload(body),
  );
}

/** GET /v1/me/builds/:id/versions — last N stored versions (metadata only). */
export async function listBuildVersions(
  id: string,
  options: AccountApiOptions = {},
): Promise<AccountApiResult<CloudBuildVersionList>> {
  return accountRequest(
    { method: 'GET', path: `/v1/me/builds/${encodeURIComponent(id)}/versions`, auth: true },
    options,
    (body) => parseVersionListPayload(body),
  );
}

/** GET /v1/me/builds/:id/versions/:version — full payload of one stored version. */
export async function getBuildVersion(
  id: string,
  version: number,
  options: AccountApiOptions = {},
): Promise<AccountApiResult<{ item: CloudBuildVersionDetail }>> {
  return accountRequest(
    { method: 'GET', path: `/v1/me/builds/${encodeURIComponent(id)}/versions/${encodeURIComponent(String(version))}`, auth: true },
    options,
    (body) => {
      const item = parseVersionDetailPayload(body);
      return item ? { item } : null;
    },
  );
}

/** POST /v1/me/builds/:id/restore — restore a stored version or a trash item (idempotent). */
export async function restoreBuild(
  id: string,
  input: CloudBuildRestoreInput,
  options: AccountApiOptions = {},
): Promise<AccountApiResult<CloudBuildRestoreResult>> {
  const payload: Record<string, unknown> = {
    clientMutationId: input.clientMutationId,
    baseVersion: input.baseVersion,
  };
  if (input.fromTrash === true) payload.fromTrash = true;
  else if (input.version !== undefined) payload.version = input.version;
  return accountRequest(
    { method: 'POST', path: `/v1/me/builds/${encodeURIComponent(id)}/restore`, body: payload, auth: true },
    options,
    (body) => parseRestorePayload(body),
  );
}

/** GET /v1/me/trash — deleted builds retained for 30 days. */
export async function listTrash(
  options: AccountApiOptions = {},
): Promise<AccountApiResult<{ items: CloudTrashItem[]; count: number }>> {
  return accountRequest(
    { method: 'GET', path: '/v1/me/trash', auth: true },
    options,
    (body) => parseTrashListPayload(body),
  );
}

/** GET /v1/me/trash/:id — trash item metadata + payload. */
export async function getTrashItem(
  id: string,
  options: AccountApiOptions = {},
): Promise<AccountApiResult<{ item: CloudTrashDetail }>> {
  return accountRequest(
    { method: 'GET', path: `/v1/me/trash/${encodeURIComponent(id)}`, auth: true },
    options,
    (body) => parseTrashDetailPayload(body),
  );
}

/** DELETE /v1/me/trash/:id — purge a trash item forever (idempotent). */
export async function purgeTrashItem(
  id: string,
  options: AccountApiOptions = {},
): Promise<AccountApiResult<CloudTrashPurgeResult>> {
  return accountRequest(
    { method: 'DELETE', path: `/v1/me/trash/${encodeURIComponent(id)}`, auth: true },
    options,
    (body) => parsePurgePayload(body),
  );
}
