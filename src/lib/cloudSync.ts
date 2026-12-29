/**
 * Cloud build sync engine for optional Atlas accounts.
 *
 * Connects the local saved-build library (Builds store: IndexedDB with localStorage fallback)
 * to the iru-api `/v1/me/builds*` endpoints. All network work goes through an injected `CloudSyncApi`
 * and local reads/writes go through a small host adapter, so the merge/conflict/push/prompt
 * logic is pure enough to unit test without a browser or backend.
 *
 * Safety rules (locked product decisions):
 * - First sign-in never uploads existing device builds silently: it flags an upload prompt
 *   (`uploadPromptPending`) listing local builds that aren't in the cloud yet, with sizes.
 *   Choosing "Not now" keeps those builds device-local (`dismissed`) until explicitly uploaded.
 * - Remote/local divergence never overwrites either side: conflicts are recorded in state and
 *   surfaced for explicit resolution (`keep_local` / `use_server` / `duplicate_local`).
 * - Version map (`builds[id] = { version, hash, ... }`) is persisted per account so optimistic
 *   concurrency uses the server's `baseVersion`, and deletes become idempotent tombstones.
 * - Every failure path leaves local builds and pending changes intact; retryable failures keep
 *   the change pending, and non-retryable failures (oversized/quota/invalid) are reported.
 */
import {
  ACCOUNT_LIMIT_DEFAULTS,
  describeAccountError,
  deleteBuild,
  importBuilds,
  listBuilds,
  putBuild,
  type AccountApiFailure,
  type AccountApiOptions,
  type AccountApiResult,
  type AccountLimits,
  type CloudBuildDeleteResult,
  type CloudBuildImportItem,
  type CloudBuildImportResult,
  type CloudBuildItem,
  type CloudBuildList,
  type CloudBuildPutInput,
  type CloudBuildPutResult,
} from './accountApi';
import type { CacheStorage } from './iruApi';
import { normalizePersonalityId } from './personality';
import type { Build, PartySlot } from './types';

/** Stored under the `siralim-atlas.iru.*` namespace so it is excluded from backups. */
export const CLOUD_SYNC_STORAGE_KEY = 'siralim-atlas.iru.cloudSync.v1';
export const CLOUD_SYNC_STATE_VERSION = 1 as const;
export const SYNC_DEBOUNCE_MS = 700;
export const AUTO_RETRY_MS = 15000;
export const CLOUD_BUILD_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

// ---------------------------------------------------------------------------
// State model
// ---------------------------------------------------------------------------

export interface BuildSyncEntry {
  version: number;
  /** Content hash of the local build matching this server version; '' for tombstones. */
  hash: string;
  serverUpdatedAt: string;
  deleted: boolean;
}

export type CloudConflictReason = 'both_changed' | 'id_exists' | 'delete_conflict' | 'remote_deleted';

export interface CloudConflict {
  id: string;
  title: string;
  /** Snapshot of the local build at conflict detection (live store copy is authoritative). */
  local: Build | null;
  server: CloudBuildItem;
  reason: CloudConflictReason;
  detectedAt: string;
}

export interface CloudSyncFailure {
  error: string;
  message: string;
  kind: 'oversized' | 'quota' | 'invalid' | 'other';
  /** Content hash the failure applies to; a later local edit retries automatically. */
  hash: string;
  title: string;
  at: string;
}

export interface CloudSyncState {
  version: typeof CLOUD_SYNC_STATE_VERSION;
  accountId: string | null;
  initialized: boolean;
  cursor: string | null;
  builds: Record<string, BuildSyncEntry>;
  conflicts: Record<string, CloudConflict>;
  dismissed: Record<string, true>;
  failed: Record<string, CloudSyncFailure>;
  uploadPromptPending: boolean;
  lastSyncedAt: string | null;
}

export interface PendingChanges {
  newIds: string[];
  changedIds: string[];
  deleteIds: string[];
  pendingCount: number;
}

export interface UploadCandidate {
  id: string;
  title: string;
  sizeBytes: number;
  updatedAt: string;
  status: 'ready' | 'too_large' | 'invalid';
  reason?: string;
  dismissed?: boolean;
  failed?: CloudSyncFailure;
}

export type LocalBuildMutation =
  | { type: 'upsert'; build: Build }
  | { type: 'remove'; id: string };

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function defaultStorage(): CacheStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // ignore hardened storage
  }
  return null;
}

export function createEmptyCloudSyncState(accountId: string | null = null): CloudSyncState {
  return {
    version: CLOUD_SYNC_STATE_VERSION,
    accountId,
    initialized: false,
    cursor: null,
    builds: {},
    conflicts: {},
    dismissed: {},
    failed: {},
    uploadPromptPending: false,
    lastSyncedAt: null,
  };
}

function normalizeBuildSyncEntry(raw: unknown): BuildSyncEntry | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.version !== 'number' || !Number.isSafeInteger(raw.version) || raw.version < 1) return null;
  return {
    version: raw.version,
    hash: typeof raw.hash === 'string' ? raw.hash : '',
    serverUpdatedAt: typeof raw.serverUpdatedAt === 'string' ? raw.serverUpdatedAt : '',
    deleted: raw.deleted === true,
  };
}

function normalizeCloudBuildItemLoose(raw: unknown): CloudBuildItem | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  if (typeof raw.version !== 'number' || !Number.isSafeInteger(raw.version) || raw.version < 1) return null;
  return {
    id: raw.id,
    title: typeof raw.title === 'string' ? raw.title : '',
    build: isRecord(raw.build) ? raw.build : null,
    meta: isRecord(raw.meta) ? raw.meta : null,
    version: raw.version,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : '',
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    deletedAt: typeof raw.deletedAt === 'string' && raw.deletedAt ? raw.deletedAt : null,
  };
}

export function normalizeCloudSyncState(raw: unknown, accountId: string | null = null): CloudSyncState {
  if (!isRecord(raw)) return createEmptyCloudSyncState(accountId);
  const storedAccount = typeof raw.accountId === 'string' && raw.accountId ? raw.accountId : null;
  if (accountId && storedAccount !== accountId) return createEmptyCloudSyncState(accountId);
  const state = createEmptyCloudSyncState(storedAccount ?? accountId);
  state.initialized = raw.initialized === true;
  state.cursor = typeof raw.cursor === 'string' && raw.cursor ? raw.cursor : null;
  state.uploadPromptPending = raw.uploadPromptPending === true;
  state.lastSyncedAt = typeof raw.lastSyncedAt === 'string' && raw.lastSyncedAt ? raw.lastSyncedAt : null;
  if (isRecord(raw.builds)) {
    for (const [id, entry] of Object.entries(raw.builds)) {
      const normalized = normalizeBuildSyncEntry(entry);
      if (normalized) state.builds[id] = normalized;
    }
  }
  if (isRecord(raw.conflicts)) {
    for (const [id, entry] of Object.entries(raw.conflicts)) {
      if (!isRecord(entry)) continue;
      const server = normalizeCloudBuildItemLoose(entry.server);
      if (!server) continue;
      const reason = entry.reason === 'both_changed' || entry.reason === 'id_exists'
        || entry.reason === 'delete_conflict' || entry.reason === 'remote_deleted'
        ? entry.reason
        : 'both_changed';
      state.conflicts[id] = {
        id,
        title: typeof entry.title === 'string' ? entry.title : '',
        local: isRecord(entry.local) ? (entry.local as unknown as Build) : null,
        server,
        reason,
        detectedAt: typeof entry.detectedAt === 'string' ? entry.detectedAt : '',
      };
    }
  }
  if (isRecord(raw.dismissed)) {
    for (const [id, value] of Object.entries(raw.dismissed)) {
      if (value === true) state.dismissed[id] = true;
    }
  }
  if (isRecord(raw.failed)) {
    for (const [id, entry] of Object.entries(raw.failed)) {
      if (!isRecord(entry)) continue;
      const kind = entry.kind === 'oversized' || entry.kind === 'quota' || entry.kind === 'invalid'
        ? entry.kind
        : 'other';
      state.failed[id] = {
        error: typeof entry.error === 'string' ? entry.error : 'sync_failed',
        message: typeof entry.message === 'string' ? entry.message : 'This build could not be synced.',
        kind,
        hash: typeof entry.hash === 'string' ? entry.hash : '',
        title: typeof entry.title === 'string' ? entry.title : '',
        at: typeof entry.at === 'string' ? entry.at : '',
      };
    }
  }
  return state;
}

export function loadCloudSyncState(
  storage: CacheStorage | null = defaultStorage(),
  accountId: string | null = null,
): CloudSyncState {
  if (!storage) return createEmptyCloudSyncState(accountId);
  try {
    const raw = storage.getItem(CLOUD_SYNC_STORAGE_KEY);
    if (!raw) return createEmptyCloudSyncState(accountId);
    return normalizeCloudSyncState(JSON.parse(raw), accountId);
  } catch {
    return createEmptyCloudSyncState(accountId);
  }
}

export function saveCloudSyncState(
  state: CloudSyncState,
  storage: CacheStorage | null = defaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(CLOUD_SYNC_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Quota/blocked storage: keep syncing in memory; never throw into the UI.
  }
}

/** Returns `state` when it belongs to `accountId`, otherwise a fresh state for that account. */
export function ensureSyncStateForAccount(state: CloudSyncState, accountId: string): CloudSyncState {
  if (state.accountId === accountId) return state;
  return createEmptyCloudSyncState(accountId);
}

// ---------------------------------------------------------------------------
// Pure build helpers
// ---------------------------------------------------------------------------

/** Deterministic JSON with sorted object keys (mirrors JSON.stringify semantics). */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) {
    return `[${value.map((item) => (item === undefined || typeof item === 'function' || typeof item === 'symbol' ? 'null' : stableStringify(item))).join(',')}]`;
  }
  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const parts: string[] = [];
  for (const key of keys) {
    const item = record[key];
    if (item === undefined || typeof item === 'function' || typeof item === 'symbol') continue;
    parts.push(`${JSON.stringify(key)}:${stableStringify(item)}`);
  }
  return `{${parts.join(',')}}`;
}

/** Two independent FNV-1a 32-bit hashes rendered as 16 hex chars. */
export function hashString(text: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code;
    h2 = Math.imul(h2, 0x85ebca6b);
    h2 ^= h2 >>> 13;
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function hashBuild(build: Build | Record<string, unknown>): string {
  return hashString(stableStringify(build));
}

export function buildSizeBytes(build: unknown): number {
  let json: string;
  try {
    json = JSON.stringify(build) ?? '';
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(json).length;
  return json.length * 2;
}

/** Normalizes a build name into the server's 120-char single-line title rules. */
export function normalizeCloudTitle(raw: unknown): string {
  const text = typeof raw === 'string' ? raw : '';
  return text.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, ACCOUNT_LIMIT_DEFAULTS.maxTitleLength);
}

export function isCloudBuildId(id: string): boolean {
  return CLOUD_BUILD_ID_RE.test(id);
}

function stringOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function padStringNulls(value: unknown, length: number): (string | null)[] {
  const arr = Array.isArray(value) ? value : [];
  return Array.from({ length }, (_, i) => (typeof arr[i] === 'string' && (arr[i] as string).trim() ? (arr[i] as string) : null));
}

function coerceRemoteSlot(raw: unknown, index: number): PartySlot {
  const slot = isRecord(raw) ? raw : {};
  const artifactSrc = isRecord(slot.artifact) ? slot.artifact : {};
  const artifact = {
    ...artifactSrc,
    typeId: stringOrNull(artifactSrc.typeId),
    tier: Math.max(1, Math.floor(numberOr(artifactSrc.tier, 1))),
    extraUpgrade: artifactSrc.extraUpgrade === true,
    statSlots: padStringNulls(artifactSrc.statSlots, 3),
    trickSlots: padStringNulls(artifactSrc.trickSlots, 2),
    spellSlotId: stringOrNull(artifactSrc.spellSlotId),
  };
  const netherSrc = isRecord(slot.nether) ? slot.nether : {};
  const nether = {
    ...netherSrc,
    enabled: netherSrc.enabled === true,
    rarity: Math.max(0, Math.floor(numberOr(netherSrc.rarity, 0))),
    traitIds: padStringNulls(netherSrc.traitIds, 3),
    spellIds: padStringNulls(netherSrc.spellIds, 3),
    extraGemSlots: Math.max(0, Math.min(8, Math.floor(numberOr(netherSrc.extraGemSlots, 0)))),
    note: typeof netherSrc.note === 'string' ? netherSrc.note : '',
  };
  const gemsRaw = Array.isArray(slot.gems) ? slot.gems : [];
  const gems = gemsRaw.filter(isRecord).slice(0, 8).map((gem) => ({
    ...gem,
    spellId: stringOrNull(gem.spellId),
    tier: Math.max(1, Math.floor(numberOr(gem.tier, 1))),
    propertyIds: padStringNulls(gem.propertyIds, 3),
  }));
  while (gems.length < 3) gems.push({ spellId: null, tier: 1, propertyIds: [null, null, null] });
  const personality = normalizePersonalityId(slot.personality);
  const out: PartySlot = {
    ...(slot as unknown as PartySlot),
    id: typeof slot.id === 'string' && slot.id ? slot.id : `slot_${index + 1}`,
    creatureId: stringOrNull(slot.creatureId),
    fusionId: stringOrNull(slot.fusionId),
    artifact: artifact as PartySlot['artifact'],
    artifactTraitId: stringOrNull(slot.artifactTraitId),
    nether: nether as PartySlot['nether'],
    gems: gems as PartySlot['gems'],
    notes: typeof slot.notes === 'string' ? slot.notes : '',
  };
  if (personality !== undefined) out.personality = personality;
  else delete (out as { personality?: string }).personality;
  if (typeof slot.gemSlotBonus !== 'number' || !Number.isFinite(slot.gemSlotBonus)) delete (out as { gemSlotBonus?: number }).gemSlotBonus;
  return out;
}

/**
 * Converts a cloud build item into a safe local Build (returns null for tombstones or
 * unreadable payloads). Preserves the build payload as-is (only filling missing fields) so
 * the content hash round-trips identically after a push/pull.
 */
export function cloudItemToBuild(item: CloudBuildItem): Build | null {
  if (!item || item.deletedAt || !isRecord(item.build)) return null;
  const raw = item.build;
  if (!Array.isArray(raw.party)) return null;
  const party = raw.party.filter(isRecord).slice(0, 6).map((slot, index) => coerceRemoteSlot(slot, index));
  if (party.length === 0) return null;
  const fallbackTime = item.updatedAt || item.createdAt || new Date(0).toISOString();
  const build: Record<string, unknown> = {
    ...raw,
    id: item.id,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : (item.title || 'Untitled build'),
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : (item.createdAt || fallbackTime),
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : fallbackTime,
    dataVersion: typeof raw.dataVersion === 'string' && raw.dataVersion ? raw.dataVersion : 'unknown',
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    specializationId: typeof raw.specializationId === 'string' && raw.specializationId.trim() ? raw.specializationId : null,
    party,
    perkRanks: isRecord(raw.perkRanks) ? raw.perkRanks : {},
    anointments: Array.isArray(raw.anointments) ? raw.anointments.filter((x): x is string => typeof x === 'string') : [],
    ascensionAllSpecs: raw.ascensionAllSpecs === true,
    relics: Array.isArray(raw.relics) ? raw.relics.filter(isRecord) : [],
    cardTargets: isRecord(raw.cardTargets) ? raw.cardTargets : {},
    guildTargets: isRecord(raw.guildTargets) ? raw.guildTargets : {},
  };
  return build as unknown as Build;
}

/** Applies local mutations (upsert replaces in place / prepends new; remove deletes). Pure. */
export function applyLocalMutations(builds: Build[], mutations: readonly LocalBuildMutation[]): Build[] {
  if (mutations.length === 0) return builds;
  const next = builds.slice();
  for (const mutation of mutations) {
    if (mutation.type === 'remove') {
      const index = next.findIndex((build) => build.id === mutation.id);
      if (index >= 0) next.splice(index, 1);
      continue;
    }
    const index = next.findIndex((build) => build.id === mutation.build.id);
    if (index >= 0) next[index] = mutation.build;
    else next.unshift(mutation.build);
  }
  return next;
}

export interface BuildCloudValidation {
  ok: boolean;
  kind?: 'oversized' | 'invalid';
  message?: string;
  sizeBytes: number;
  title: string;
}

export function formatByteSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function resolveLimits(limits?: Partial<AccountLimits> | null): AccountLimits {
  return {
    maxBuilds: limits?.maxBuilds ?? ACCOUNT_LIMIT_DEFAULTS.maxBuilds,
    maxTotalBytes: limits?.maxTotalBytes ?? ACCOUNT_LIMIT_DEFAULTS.maxTotalBytes,
    maxBuildBytes: limits?.maxBuildBytes ?? ACCOUNT_LIMIT_DEFAULTS.maxBuildBytes,
    maxMetaBytes: limits?.maxMetaBytes ?? ACCOUNT_LIMIT_DEFAULTS.maxMetaBytes,
    maxTitleLength: limits?.maxTitleLength ?? ACCOUNT_LIMIT_DEFAULTS.maxTitleLength,
    maxImportItems: limits?.maxImportItems ?? ACCOUNT_LIMIT_DEFAULTS.maxImportItems,
    maxPageSize: limits?.maxPageSize ?? ACCOUNT_LIMIT_DEFAULTS.maxPageSize,
  };
}

export function validateBuildForCloud(
  build: Build,
  limitsInput?: Partial<AccountLimits> | null,
): BuildCloudValidation {
  const limits = resolveLimits(limitsInput);
  const title = normalizeCloudTitle(build?.name);
  const sizeBytes = buildSizeBytes(build);
  if (!build || typeof build.id !== 'string' || !isCloudBuildId(build.id)) {
    return {
      ok: false,
      kind: 'invalid',
      message: 'This build id can’t be synced (ids need 8–64 letters, numbers, _ or -). It remains in your local library.',
      sizeBytes,
      title,
    };
  }
  if (!isRecord(build) || !Array.isArray(build.party)) {
    return { ok: false, kind: 'invalid', message: 'This build can’t be read for upload. It remains in your local library.', sizeBytes, title };
  }
  if (sizeBytes > limits.maxBuildBytes) {
    return {
      ok: false,
      kind: 'oversized',
      message: `Too large for cloud sync (${formatByteSize(sizeBytes)}; max ${formatByteSize(limits.maxBuildBytes)} per build). It remains in your local library.`,
      sizeBytes,
      title,
    };
  }
  return { ok: true, sizeBytes, title };
}

// ---------------------------------------------------------------------------
// Immutable state updates
// ---------------------------------------------------------------------------

function withBuildEntry(state: CloudSyncState, id: string, entry: BuildSyncEntry): CloudSyncState {
  return { ...state, builds: { ...state.builds, [id]: entry } };
}

function withoutBuildEntry(state: CloudSyncState, id: string): CloudSyncState {
  if (!(id in state.builds)) return state;
  const builds = { ...state.builds };
  delete builds[id];
  return { ...state, builds };
}

function withConflict(state: CloudSyncState, conflict: CloudConflict): CloudSyncState {
  return { ...state, conflicts: { ...state.conflicts, [conflict.id]: conflict } };
}

function withoutConflict(state: CloudSyncState, id: string): CloudSyncState {
  if (!(id in state.conflicts)) return state;
  const conflicts = { ...state.conflicts };
  delete conflicts[id];
  return { ...state, conflicts };
}

function withFailure(state: CloudSyncState, id: string, failure: CloudSyncFailure): CloudSyncState {
  return { ...state, failed: { ...state.failed, [id]: failure } };
}

function withoutFailure(state: CloudSyncState, id: string): CloudSyncState {
  if (!(id in state.failed)) return state;
  const failed = { ...state.failed };
  delete failed[id];
  return { ...state, failed };
}

function withoutDismissed(state: CloudSyncState, id: string): CloudSyncState {
  if (!(id in state.dismissed)) return state;
  const dismissed = { ...state.dismissed };
  delete dismissed[id];
  return { ...state, dismissed };
}

// ---------------------------------------------------------------------------
// Upload candidates + upload prompt + pending changes
// ---------------------------------------------------------------------------

export interface CollectUploadOptions {
  limits?: Partial<AccountLimits> | null;
  includeDismissed?: boolean;
}

/** Local builds that aren't in the cloud yet (never uploaded), with sizes + skip status. */
export function getUploadCandidates(
  state: CloudSyncState,
  localBuilds: readonly Build[],
  options: CollectUploadOptions = {},
): UploadCandidate[] {
  const limits = resolveLimits(options.limits);
  const out: UploadCandidate[] = [];
  for (const build of localBuilds) {
    if (!build || typeof build.id !== 'string') continue;
    if (state.builds[build.id]) continue;
    if (state.conflicts[build.id]) continue;
    const dismissed = state.dismissed[build.id] === true;
    if (dismissed && !options.includeDismissed) continue;
    const validation = validateBuildForCloud(build, limits);
    const candidate: UploadCandidate = {
      id: build.id,
      title: validation.title || normalizeCloudTitle(build.name) || 'Untitled build',
      sizeBytes: validation.sizeBytes,
      updatedAt: typeof build.updatedAt === 'string' ? build.updatedAt : '',
      status: validation.ok ? 'ready' : validation.kind === 'oversized' ? 'too_large' : 'invalid',
    };
    if (!validation.ok && validation.message) candidate.reason = validation.message;
    if (dismissed) candidate.dismissed = true;
    const failed = state.failed[build.id];
    if (failed) candidate.failed = failed;
    out.push(candidate);
  }
  return out;
}

/** Local builds that exist only on this device (dismissed or failed, not conflicts). */
export function getLocalOnlyBuilds(
  state: CloudSyncState,
  localBuilds: readonly Build[],
  options: CollectUploadOptions = {},
): UploadCandidate[] {
  return getUploadCandidates(state, localBuilds, { ...options, includeDismissed: true });
}

/** Pending local edits/creates/deletes not yet reflected on the server. */
export function derivePendingChanges(state: CloudSyncState, localBuilds: readonly Build[]): PendingChanges {
  const localById = new Map<string, Build>();
  for (const build of localBuilds) {
    if (build && typeof build.id === 'string') localById.set(build.id, build);
  }
  const newIds: string[] = [];
  const changedIds: string[] = [];
  const deleteIds: string[] = [];
  for (const [id, build] of localById) {
    if (state.conflicts[id]) continue;
    const meta = state.builds[id];
    const hash = hashBuild(build);
    if (meta) {
      if (meta.deleted) continue;
      if (meta.hash !== hash) changedIds.push(id);
      continue;
    }
    if (state.uploadPromptPending) continue;
    if (state.dismissed[id]) continue;
    if (state.failed[id] && state.failed[id].hash === hash) continue;
    newIds.push(id);
  }
  for (const [id, meta] of Object.entries(state.builds)) {
    if (state.conflicts[id]) continue;
    if (meta.deleted) continue;
    if (localById.has(id)) continue;
    const failure = state.failed[id];
    if (failure && failure.hash === '') continue;
    deleteIds.push(id);
  }
  return {
    newIds,
    changedIds,
    deleteIds,
    pendingCount: newIds.length + changedIds.length + deleteIds.length,
  };
}

// ---------------------------------------------------------------------------
// Pull merge (pure)
// ---------------------------------------------------------------------------

export interface MergeRemoteResult {
  state: CloudSyncState;
  mutations: LocalBuildMutation[];
  imported: number;
  updated: number;
  removed: number;
  conflictCount: number;
}

function dedupeItems(items: readonly CloudBuildItem[]): CloudBuildItem[] {
  const byId = new Map<string, CloudBuildItem>();
  for (const item of items) {
    const current = byId.get(item.id);
    if (!current || item.version >= current.version) byId.set(item.id, item);
  }
  return Array.from(byId.values());
}

/**
 * Merges pulled server items into state + local builds without ever overwriting divergent data.
 * Pure: returns the next state, local mutations to apply, and counters.
 */
export function mergeRemoteItems(
  inputState: CloudSyncState,
  localBuilds: readonly Build[],
  rawItems: readonly CloudBuildItem[],
  now: number | string = Date.now(),
): MergeRemoteResult {
  const detectedAt = typeof now === 'string' ? now : new Date(now).toISOString();
  const localById = new Map<string, Build>();
  for (const build of localBuilds) {
    if (build && typeof build.id === 'string') localById.set(build.id, build);
  }
  let state: CloudSyncState = { ...inputState };
  const mutations: LocalBuildMutation[] = [];
  let imported = 0;
  let updated = 0;
  let removed = 0;
  let conflictCount = 0;

  const addConflict = (id: string, local: Build | null, server: CloudBuildItem, reason: CloudConflictReason, title: string) => {
    state = withConflict(state, {
      id,
      title: title || local?.name || server.title || id,
      local,
      server,
      reason,
      detectedAt,
    });
    conflictCount += 1;
  };

  for (const item of dedupeItems(rawItems)) {
    const id = item.id;
    const local = localById.get(id) ?? null;
    const existing = state.builds[id];
    const localHash = local ? hashBuild(local) : null;
    const serverBuild = cloudItemToBuild(item);
    const serverHash = serverBuild ? hashBuild(serverBuild) : null;

    if (existing) {
      if (item.version <= existing.version) continue;
      if (item.deletedAt) {
        if (!local) {
          state = withBuildEntry(state, id, { version: item.version, hash: '', serverUpdatedAt: item.updatedAt, deleted: true });
          state = withoutFailure(state, id);
          state = withoutDismissed(state, id);
          state = withoutConflict(state, id);
          continue;
        }
        const localDirty = existing.deleted || localHash !== existing.hash;
        if (!localDirty) {
          mutations.push({ type: 'remove', id });
          state = withBuildEntry(state, id, { version: item.version, hash: '', serverUpdatedAt: item.updatedAt, deleted: true });
          state = withoutFailure(state, id);
          state = withoutDismissed(state, id);
          state = withoutConflict(state, id);
          removed += 1;
        } else {
          addConflict(id, local, item, 'remote_deleted', local.name);
        }
        continue;
      }
      // Remote active revision newer than what we last synced.
      if (!serverBuild || serverHash === null) {
        // Unreadable payload: report and leave local/state untouched (never delete local data).
        state = withFailure(state, id, {
          error: 'invalid_cloud_build',
          message: 'A cloud copy could not be read on this device and was skipped.',
          kind: 'invalid',
          hash: existing.hash,
          title: item.title || id,
          at: detectedAt,
        });
        continue;
      }
      const localDirty = local
        ? (existing.deleted || localHash !== existing.hash)
        : !existing.deleted;
      if (!localDirty) {
        mutations.push({ type: 'upsert', build: serverBuild });
        if (local) updated += 1;
        else imported += 1;
        state = withBuildEntry(state, id, { version: item.version, hash: serverHash, serverUpdatedAt: item.updatedAt, deleted: false });
        state = withoutFailure(state, id);
        state = withoutDismissed(state, id);
        state = withoutConflict(state, id);
        continue;
      }
      if (local && localHash === serverHash) {
        // Both sides converged to identical content: adopt the newer server version silently.
        state = withBuildEntry(state, id, { version: item.version, hash: serverHash, serverUpdatedAt: item.updatedAt, deleted: false });
        state = withoutFailure(state, id);
        state = withoutDismissed(state, id);
        state = withoutConflict(state, id);
        continue;
      }
      const reason: CloudConflictReason = !local ? 'delete_conflict' : existing.deleted ? 'remote_deleted' : 'both_changed';
      addConflict(id, local, item, reason, local?.name ?? item.title);
      continue;
    }

    // No known version for this id yet.
    if (!local) {
      if (item.deletedAt) {
        state = withBuildEntry(state, id, { version: item.version, hash: '', serverUpdatedAt: item.updatedAt, deleted: true });
      } else if (serverBuild && serverHash !== null) {
        mutations.push({ type: 'upsert', build: serverBuild });
        state = withBuildEntry(state, id, { version: item.version, hash: serverHash, serverUpdatedAt: item.updatedAt, deleted: false });
        state = withoutFailure(state, id);
        state = withoutDismissed(state, id);
        imported += 1;
      } else {
        state = withFailure(state, id, {
          error: 'invalid_cloud_build',
          message: 'A cloud copy could not be read on this device and was skipped.',
          kind: 'invalid',
          hash: '',
          title: item.title || id,
          at: detectedAt,
        });
      }
      continue;
    }
    if (item.deletedAt) {
      addConflict(id, local, item, 'remote_deleted', local.name);
      continue;
    }
    if (serverBuild && serverHash === localHash) {
      // Same id + identical content (e.g. after local sync state was cleared): dedupe silently.
      state = withBuildEntry(state, id, { version: item.version, hash: serverHash ?? '', serverUpdatedAt: item.updatedAt, deleted: false });
      state = withoutFailure(state, id);
      state = withoutDismissed(state, id);
      continue;
    }
    addConflict(id, local, item, 'id_exists', local.name);
  }

  return { state, mutations, imported, updated, removed, conflictCount };
}

// ---------------------------------------------------------------------------
// Error classification
// ---------------------------------------------------------------------------

export type CloudFailureKind = 'quota' | 'oversized' | 'invalid' | 'auth' | 'retryable' | 'conflict' | 'other';

export interface CloudErrorInfo {
  kind: CloudFailureKind;
  error: string;
  message: string;
  retryable: boolean;
}

export function classifyCloudError(failure: AccountApiFailure): CloudErrorInfo {
  const code = failure.error;
  if (failure.disabled) {
    return { kind: 'retryable', error: code, message: describeAccountError(failure), retryable: false };
  }
  if (failure.network || failure.error === 'network_error' || failure.error === 'timeout') {
    return { kind: 'retryable', error: code, message: describeAccountError(failure), retryable: true };
  }
  if (failure.status === 401 || code === 'unauthorized' || code === 'invalid_session' || code === 'not_signed_in' || code === 'session_expired') {
    return { kind: 'auth', error: code, message: 'Your session expired — sign in again.', retryable: false };
  }
  if (failure.status === 403 && code === 'account_disabled') {
    return { kind: 'auth', error: code, message: 'This account is disabled.', retryable: false };
  }
  if (failure.status === 429 || code === 'rate_limited' || (failure.status !== undefined && failure.status >= 500)) {
    return { kind: 'retryable', error: code, message: describeAccountError(failure), retryable: true };
  }
  if (code === 'version_conflict') {
    return { kind: 'conflict', error: code, message: describeAccountError(failure), retryable: false };
  }
  if (code === 'build_quota_exceeded' || code === 'storage_quota_exceeded') {
    const message = code === 'build_quota_exceeded'
      ? 'Cloud build limit reached (max 50 active builds). This build remains in your local library.'
      : 'Cloud storage is full (max 2 MB across builds). This build remains in your local library.';
    return { kind: 'quota', error: code, message, retryable: false };
  }
  if (code === 'build_too_large' || code === 'meta_too_large' || code === 'payload_too_large') {
    const message = code === 'build_too_large'
      ? 'Too large for cloud sync (128 KB max per build). This build remains in your local library.'
      : code === 'meta_too_large'
        ? 'Build metadata is too large for cloud sync. This build remains in your local library.'
        : 'The upload is too large for the cloud backend. This build remains in your local library.';
    return { kind: 'oversized', error: code, message, retryable: false };
  }
  if (failure.status === 400 || code.startsWith('invalid_')) {
    return { kind: 'invalid', error: code, message: describeAccountError(failure), retryable: false };
  }
  return { kind: 'other', error: code, message: describeAccountError(failure), retryable: false };
}

function failureKindToSyncKind(kind: CloudFailureKind): CloudSyncFailure['kind'] {
  if (kind === 'quota') return 'quota';
  if (kind === 'oversized') return 'oversized';
  if (kind === 'invalid') return 'invalid';
  return 'other';
}

// ---------------------------------------------------------------------------
// API adapter
// ---------------------------------------------------------------------------

export interface CloudSyncApi {
  listBuilds(params: { since?: string | null }): Promise<AccountApiResult<CloudBuildList>>;
  putBuild(id: string, input: CloudBuildPutInput): Promise<AccountApiResult<CloudBuildPutResult>>;
  deleteBuild(id: string, input?: { baseVersion?: number | null }): Promise<AccountApiResult<CloudBuildDeleteResult>>;
  importBuilds(items: CloudBuildImportItem[]): Promise<AccountApiResult<CloudBuildImportResult>>;
}

/** Binds the accountApi build endpoints to fixed request options (base URL, storage, fetch mock). */
export function createCloudSyncApi(options: AccountApiOptions = {}): CloudSyncApi {
  return {
    listBuilds: (params) => listBuilds(params, options),
    putBuild: (id, input) => putBuild(id, input, options),
    deleteBuild: (id, input) => deleteBuild(id, input ?? {}, options),
    importBuilds: (items) => importBuilds(items, options),
  };
}

// ---------------------------------------------------------------------------
// Sync run
// ---------------------------------------------------------------------------

export interface CloudSyncHost {
  accountId: string;
  api: CloudSyncApi;
  state: CloudSyncState;
  saveState: (state: CloudSyncState) => void;
  readBuilds: () => Build[];
  applyMutations: (mutations: LocalBuildMutation[]) => boolean | Promise<boolean>;
  isActive?: () => boolean;
  now?: () => number;
  limits?: Partial<AccountLimits> | null;
}

export interface CloudSyncErrorInfo {
  error: string;
  message: string;
  retryable: boolean;
}

export interface CloudSyncRunResult {
  state: CloudSyncState;
  status: 'ok' | 'offline' | 'unauthorized' | 'error';
  error?: CloudSyncErrorInfo;
  pulled: number;
  pushed: number;
  deleted: number;
  conflicts: number;
  failed: number;
  promptPending: boolean;
}

function errorResult(
  base: CloudSyncRunResult,
  status: CloudSyncRunResult['status'],
  info: CloudErrorInfo | CloudSyncErrorInfo,
): CloudSyncRunResult {
  return {
    ...base,
    status,
    error: { error: info.error, message: info.message, retryable: info.retryable },
  };
}

const MAX_PULL_PAGES = 100;

/**
 * One sync pass: pull remote changes since cursor (all pages) → merge/conflict-detect →
 * apply local mutations → push pending deletes + local edits/creates (skipping conflicts,
 * dismissed local-only builds, and failed unchanged builds). Never throws.
 */
export async function runCloudSync(host: CloudSyncHost): Promise<CloudSyncRunResult> {
  const now = host.now ?? Date.now;
  const isActive = () => (host.isActive ? host.isActive() : true);
  let state = ensureSyncStateForAccount(host.state, host.accountId);
  if (state !== host.state) host.saveState(state);
  const result: CloudSyncRunResult = {
    state,
    status: 'ok',
    pulled: 0,
    pushed: 0,
    deleted: 0,
    conflicts: 0,
    failed: 0,
    promptPending: state.uploadPromptPending,
  };
  const commit = () => { result.state = state; host.saveState(state); };
  const limits = resolveLimits(host.limits);

  // ---- Pull phase -------------------------------------------------------
  const wasInitialized = state.initialized;
  const collected = new Map<string, CloudBuildItem>();
  const seenCursors = new Set<string>();
  let since: string | null = state.cursor;
  let latest: string | null = state.cursor;
  for (let page = 0; page < MAX_PULL_PAGES; page += 1) {
    if (!isActive()) return result;
    const res = await host.api.listBuilds({ since });
    if (!isActive()) return result;
    if (!res.ok) {
      const info = classifyCloudError(res);
      commit();
      return errorResult(result, info.kind === 'auth' ? 'unauthorized' : info.retryable ? 'offline' : 'error', info);
    }
    const data = res.data;
    for (const item of data.items) {
      const existing = collected.get(item.id);
      if (!existing || item.version >= existing.version) collected.set(item.id, item);
    }
    if (data.latestUpdatedAt && (!latest || data.latestUpdatedAt > latest)) latest = data.latestUpdatedAt;
    if (!data.hasMore) break;
    const next = data.nextSince;
    if (!next || next === since || seenCursors.has(next)) break;
    seenCursors.add(next);
    since = next;
  }

  const items = Array.from(collected.values());
  const merged = mergeRemoteItems(state, host.readBuilds(), items, now());
  if (merged.mutations.length > 0) {
    const applied = await host.applyMutations(merged.mutations);
    if (!applied) {
      commit();
      return errorResult(result, 'error', {
        error: 'local_storage_failed',
        message: 'Could not save synced builds on this device. Free some space and retry.',
        retryable: false,
      });
    }
  }
  state = { ...merged.state, cursor: latest ?? merged.state.cursor };
  result.pulled = merged.imported + merged.updated;
  result.conflicts += merged.conflictCount;

  if (!wasInitialized) {
    state = { ...state, initialized: true };
    const candidates = getUploadCandidates(state, host.readBuilds(), { limits });
    state = { ...state, uploadPromptPending: candidates.length > 0 };
    result.promptPending = state.uploadPromptPending;
  }
  state = { ...state, lastSyncedAt: new Date(now()).toISOString() };
  commit();

  if (!state.initialized || state.uploadPromptPending) {
    // First sign-in with local device builds waits for the explicit upload / not-now choice.
    return result;
  }

  // ---- Push deletes (tombstones derived from known builds missing locally) ------
  const localIdsBeforePush = new Set(host.readBuilds().map((build) => build.id));
  const deleteIds = Object.keys(state.builds).filter((id) => {
    const entry = state.builds[id];
    if (entry.deleted) return false;
    if (state.conflicts[id]) return false;
    const failure = state.failed[id];
    if (failure && failure.hash === '') return false;
    return !localIdsBeforePush.has(id);
  });
  for (const id of deleteIds) {
    if (!isActive()) return result;
    const entry = state.builds[id];
    if (!entry || entry.deleted) continue;
    const res = await host.api.deleteBuild(id, { baseVersion: entry.version });
    if (!isActive()) return result;
    if (res.ok) {
      const item = res.data.item;
      state = withBuildEntry(state, id, { version: item.version, hash: '', serverUpdatedAt: item.updatedAt, deleted: true });
      state = withoutFailure(state, id);
      state = withoutDismissed(state, id);
      state = withoutConflict(state, id);
      result.deleted += 1;
      commit();
      continue;
    }
    const info = classifyCloudError(res);
    if (info.kind === 'auth') {
      commit();
      return errorResult(result, 'unauthorized', info);
    }
    if (info.kind === 'conflict' && res.server) {
      if (res.server.deletedAt) {
        state = withBuildEntry(state, id, { version: res.server.version, hash: '', serverUpdatedAt: res.server.updatedAt, deleted: true });
        state = withoutFailure(state, id);
        state = withoutDismissed(state, id);
        commit();
        continue;
      }
      state = withConflict(state, {
        id,
        title: res.server.title || id,
        local: null,
        server: res.server,
        reason: 'delete_conflict',
        detectedAt: new Date(now()).toISOString(),
      });
      state = withoutFailure(state, id);
      result.conflicts += 1;
      commit();
      continue;
    }
    if (res.status === 404 || res.error === 'build_not_found') {
      state = withoutBuildEntry(state, id);
      state = withoutFailure(state, id);
      commit();
      continue;
    }
    if (info.retryable) {
      commit();
      return errorResult(result, 'offline', info);
    }
    state = withFailure(state, id, {
      error: info.error,
      message: info.message,
      kind: failureKindToSyncKind(info.kind),
      hash: '',
      title: '',
      at: new Date(now()).toISOString(),
    });
    result.failed += 1;
    commit();
  }

  // ---- Push local creates/edits ----------------------------------------
  const localBuilds = host.readBuilds();
  for (const build of localBuilds) {
    if (!isActive()) return result;
    const id = build.id;
    if (state.conflicts[id]) continue;
    if (state.dismissed[id]) continue;
    const meta = state.builds[id];
    const hash = hashBuild(build);
    if (meta && !meta.deleted && meta.hash === hash) continue;
    const priorFailure = state.failed[id];
    if (priorFailure && priorFailure.hash === hash) continue;
    const validation = validateBuildForCloud(build, limits);
    if (!validation.ok) {
      state = withFailure(state, id, {
        error: validation.kind === 'oversized' ? 'build_too_large' : 'invalid_build',
        message: validation.message ?? 'This build can’t be synced.',
        kind: validation.kind === 'oversized' ? 'oversized' : 'invalid',
        hash,
        title: validation.title || id,
        at: new Date(now()).toISOString(),
      });
      result.failed += 1;
      commit();
      continue;
    }
    const baseVersion = meta && !meta.deleted ? meta.version : undefined;
    const res = await host.api.putBuild(id, {
      title: validation.title,
      build,
      meta: {},
      ...(baseVersion !== undefined ? { baseVersion } : {}),
    });
    if (!isActive()) return result;
    if (res.ok) {
      const item = res.data.item;
      state = withBuildEntry(state, id, { version: item.version, hash, serverUpdatedAt: item.updatedAt, deleted: false });
      state = withoutConflict(state, id);
      state = withoutFailure(state, id);
      state = withoutDismissed(state, id);
      result.pushed += 1;
      commit();
      continue;
    }
    const info = classifyCloudError(res);
    if (info.kind === 'auth') {
      commit();
      return errorResult(result, 'unauthorized', info);
    }
    if (info.kind === 'conflict' && res.server) {
      const server = res.server;
      if (!server.deletedAt) {
        const serverBuild = cloudItemToBuild(server);
        if (serverBuild && hashBuild(serverBuild) === hash) {
          // Same content already on server: adopt its version instead of flagging a conflict.
          state = withBuildEntry(state, id, { version: server.version, hash, serverUpdatedAt: server.updatedAt, deleted: false });
          state = withoutConflict(state, id);
          state = withoutFailure(state, id);
          state = withoutDismissed(state, id);
          commit();
          continue;
        }
      }
      state = withConflict(state, {
        id,
        title: validation.title || id,
        local: build,
        server,
        reason: meta ? (meta.deleted ? 'remote_deleted' : 'both_changed') : 'id_exists',
        detectedAt: new Date(now()).toISOString(),
      });
      state = withoutFailure(state, id);
      result.conflicts += 1;
      commit();
      continue;
    }
    if (info.retryable) {
      commit();
      return errorResult(result, 'offline', info);
    }
    state = withFailure(state, id, {
      error: info.error,
      message: info.message,
      kind: failureKindToSyncKind(info.kind),
      hash,
      title: validation.title || id,
      at: new Date(now()).toISOString(),
    });
    result.failed += 1;
    commit();
  }

  state = { ...state, lastSyncedAt: new Date(now()).toISOString() };
  commit();
  return result;
}

// ---------------------------------------------------------------------------
// Upload prompt + explicit local upload (importBuilds)
// ---------------------------------------------------------------------------

export interface CloudUploadResult {
  state: CloudSyncState;
  status: 'ok' | 'offline' | 'unauthorized' | 'error';
  uploaded: { id: string; title: string; version: number }[];
  skipped: { id: string; title: string; reason: string; message: string }[];
  conflicts: number;
  error?: CloudSyncErrorInfo;
}

/**
 * Marks the current upload candidates as "not now" (device-local only) and closes the prompt.
 * New builds created after this still sync automatically; dismissed builds can be uploaded
 * explicitly from the Account page.
 */
export function dismissUploadPrompt(host: Pick<CloudSyncHost, 'accountId' | 'state' | 'saveState' | 'readBuilds'>): CloudSyncState {
  let state = ensureSyncStateForAccount(host.state, host.accountId);
  const candidates = getUploadCandidates(state, host.readBuilds());
  const dismissed = { ...state.dismissed };
  for (const candidate of candidates) dismissed[candidate.id] = true;
  state = { ...state, uploadPromptPending: false, dismissed };
  host.saveState(state);
  return state;
}

function generateLocalBuildId(existing: Set<string>): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const id = `build_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;
    if (!existing.has(id) && isCloudBuildId(id)) return id;
  }
  // Extremely unlikely fallback: timestamp-based id that always matches the server regex.
  return `build_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.slice(0, 64);
}

/** Explicitly uploads local builds via POST /v1/me/builds/import (idempotent, reports skips). */
export async function uploadLocalBuildsToCloud(
  host: CloudSyncHost,
  ids?: readonly string[],
): Promise<CloudUploadResult> {
  const now = host.now ?? Date.now;
  const isActive = () => (host.isActive ? host.isActive() : true);
  const limits = resolveLimits(host.limits);
  let state = ensureSyncStateForAccount(host.state, host.accountId);
  if (state !== host.state) host.saveState(state);
  const result: CloudUploadResult = { state, status: 'ok', uploaded: [], skipped: [], conflicts: 0 };
  const commit = () => { result.state = state; host.saveState(state); };
  const iso = () => new Date(now()).toISOString();

  const localBuilds = host.readBuilds();
  const localById = new Map(localBuilds.map((build) => [build.id, build]));
  let targets: Build[];
  if (ids !== undefined) {
    const wanted = new Set(ids);
    targets = localBuilds.filter((build) => wanted.has(build.id) && !state.builds[build.id] && !state.conflicts[build.id]);
  } else {
    targets = localBuilds.filter((build) => !state.builds[build.id] && !state.conflicts[build.id]);
  }

  const ready: { build: Build; title: string; hash: string; size: number }[] = [];
  for (const build of targets) {
    const validation = validateBuildForCloud(build, limits);
    const title = validation.title || normalizeCloudTitle(build.name) || 'Untitled build';
    if (!validation.ok) {
      const message = validation.message ?? 'This build can’t be uploaded.';
      state = withFailure(state, build.id, {
        error: validation.kind === 'oversized' ? 'build_too_large' : 'invalid_build',
        message,
        kind: validation.kind === 'oversized' ? 'oversized' : 'invalid',
        hash: hashBuild(build),
        title,
        at: iso(),
      });
      result.skipped.push({ id: build.id, title, reason: validation.kind ?? 'invalid', message });
      commit();
      continue;
    }
    ready.push({ build, title, hash: hashBuild(build), size: validation.sizeBytes });
  }

  // Chunk by import limits: max 50 items and max 2 MB of build_json per request.
  const chunks: typeof ready[] = [];
  let current: typeof ready = [];
  let currentBytes = 0;
  for (const entry of ready) {
    if (current.length >= limits.maxImportItems || (current.length > 0 && currentBytes + entry.size > limits.maxTotalBytes)) {
      chunks.push(current);
      current = [];
      currentBytes = 0;
    }
    current.push(entry);
    currentBytes += entry.size;
  }
  if (current.length > 0) chunks.push(current);

  for (const chunk of chunks) {
    if (!isActive()) return result;
    const items: CloudBuildImportItem[] = chunk.map((entry) => ({
      id: entry.build.id,
      title: entry.title,
      build: entry.build,
      meta: {},
    }));
    const res = await host.api.importBuilds(items);
    if (!isActive()) return result;
    if (!res.ok) {
      const info = classifyCloudError(res);
      if (info.kind === 'auth') {
        commit();
        result.status = 'unauthorized';
        result.error = { error: info.error, message: info.message, retryable: false };
        return result;
      }
      if (info.retryable) {
        commit();
        result.status = 'offline';
        result.error = { error: info.error, message: info.message, retryable: true };
        return result;
      }
      if (info.kind === 'quota' || info.kind === 'oversized') {
        for (const entry of chunk) {
          state = withFailure(state, entry.build.id, {
            error: info.error,
            message: info.message,
            kind: failureKindToSyncKind(info.kind),
            hash: entry.hash,
            title: entry.title,
            at: iso(),
          });
          result.skipped.push({ id: entry.build.id, title: entry.title, reason: info.error, message: info.message });
        }
        commit();
        continue;
      }
      if (info.kind === 'invalid' && res.itemErrors && res.itemErrors.length > 0) {
        const errorById = new Map<string, string>();
        for (const itemError of res.itemErrors) {
          const entry = chunk[itemError.index];
          if (entry) errorById.set(entry.build.id, itemError.message);
        }
        for (const entry of chunk) {
          const message = errorById.get(entry.build.id) ?? info.message;
          state = withFailure(state, entry.build.id, {
            error: info.error,
            message,
            kind: 'invalid',
            hash: entry.hash,
            title: entry.title,
            at: iso(),
          });
          result.skipped.push({ id: entry.build.id, title: entry.title, reason: info.error, message });
        }
        commit();
        continue;
      }
      result.status = 'error';
      result.error = { error: info.error, message: info.message, retryable: false };
      commit();
      return result;
    }

    const chunkById = new Map(chunk.map((entry) => [entry.build.id, entry]));
    let handled = new Set<string>();
    for (const item of res.data.created) {
      const entry = chunkById.get(item.id);
      if (!entry) continue;
      handled.add(item.id);
      state = withBuildEntry(state, item.id, { version: item.version, hash: entry.hash, serverUpdatedAt: item.updatedAt, deleted: false });
      state = withoutFailure(state, item.id);
      state = withoutDismissed(state, item.id);
      state = withoutConflict(state, item.id);
      result.uploaded.push({ id: item.id, title: entry.title, version: item.version });
    }
    for (const skip of res.data.skipped) {
      const entry = chunkById.get(skip.id);
      if (!entry) continue;
      handled.add(skip.id);
      const server = skip.server;
      if (skip.reason === 'exists' || skip.reason === 'duplicate_id') {
        if (server && !server.deletedAt) {
          const serverBuild = cloudItemToBuild(server);
          if (serverBuild && hashBuild(serverBuild) === entry.hash) {
            // Dedupe by id: same content already in the cloud → link it silently.
            state = withBuildEntry(state, skip.id, { version: server.version, hash: entry.hash, serverUpdatedAt: server.updatedAt, deleted: false });
            state = withoutFailure(state, skip.id);
            state = withoutDismissed(state, skip.id);
            result.skipped.push({
              id: skip.id,
              title: entry.title,
              reason: 'exists',
              message: 'Already in your cloud library (same content) — linked by id.',
            });
          } else {
            state = withConflict(state, {
              id: skip.id,
              title: entry.title,
              local: entry.build,
              server,
              reason: 'id_exists',
              detectedAt: iso(),
            });
            state = withoutFailure(state, skip.id);
            result.conflicts += 1;
            result.skipped.push({
              id: skip.id,
              title: entry.title,
              reason: 'conflict',
              message: 'A different cloud build already uses this id — resolve the conflict.',
            });
          }
        } else if (server && server.deletedAt) {
          state = withConflict(state, {
            id: skip.id,
            title: entry.title,
            local: entry.build,
            server,
            reason: 'remote_deleted',
            detectedAt: iso(),
          });
          state = withoutFailure(state, skip.id);
          result.conflicts += 1;
          result.skipped.push({
            id: skip.id,
            title: entry.title,
            reason: 'deleted',
            message: 'This build was deleted from your cloud library — resolve the conflict.',
          });
        } else {
          result.skipped.push({
            id: skip.id,
            title: entry.title,
            reason: skip.reason,
            message: 'Already exists in your cloud library.',
          });
        }
        continue;
      }
      if (skip.reason === 'quota_exceeded') {
        const message = 'Cloud build limit reached (max 50 active builds). This build remains in your local library.';
        state = withFailure(state, skip.id, {
          error: 'build_quota_exceeded',
          message,
          kind: 'quota',
          hash: entry.hash,
          title: entry.title,
          at: iso(),
        });
        result.skipped.push({ id: skip.id, title: entry.title, reason: 'quota_exceeded', message });
        continue;
      }
      result.skipped.push({
        id: skip.id,
        title: entry.title,
        reason: skip.reason,
        message: `Skipped by the server (${skip.reason}).`,
      });
    }
    // Defensive: anything neither created nor reported skipped stays pending and reported.
    for (const entry of chunk) {
      if (handled.has(entry.build.id)) continue;
      result.skipped.push({
        id: entry.build.id,
        title: entry.title,
        reason: 'not_processed',
        message: 'The server did not confirm this build — it remains in your local library and will retry.',
      });
    }
    commit();
  }

  state = { ...state, uploadPromptPending: false, lastSyncedAt: iso() };
  commit();
  return result;
}

// ---------------------------------------------------------------------------
// Conflict resolution
// ---------------------------------------------------------------------------

export type ConflictResolution = 'keep_local' | 'use_server' | 'duplicate_local';

export interface CloudConflictResult {
  state: CloudSyncState;
  status: 'ok' | 'conflict' | 'offline' | 'unauthorized' | 'error';
  message?: string;
  error?: CloudSyncErrorInfo;
  conflict?: CloudConflict;
}

/**
 * Resolves one conflict explicitly:
 * - use_server: replace local with the server copy (or remove local if server tombstone).
 * - keep_local: overwrite the server with local using its current version, or if the server
 *   deleted the id, keep local content under a fresh id. If local was deleted, delete remote.
 * - duplicate_local: keep the server copy under the original id and save local content as a
 *   new local build (which then uploads as a new cloud build).
 */
export async function resolveCloudConflict(
  host: CloudSyncHost,
  id: string,
  resolution: ConflictResolution,
): Promise<CloudConflictResult> {
  const now = host.now ?? Date.now;
  const isActive = () => (host.isActive ? host.isActive() : true);
  let state = ensureSyncStateForAccount(host.state, host.accountId);
  const commit = () => host.saveState(state);
  const iso = () => new Date(now()).toISOString();
  const conflict = state.conflicts[id];
  if (!conflict) {
    return { state, status: 'ok', message: 'That conflict was already resolved.' };
  }
  const local = host.readBuilds().find((build) => build.id === id) ?? null;
  const server = conflict.server;

  if (resolution === 'use_server') {
    const mutations: LocalBuildMutation[] = [];
    if (server.deletedAt) {
      if (local) mutations.push({ type: 'remove', id });
      if (mutations.length > 0 && !(await host.applyMutations(mutations))) {
        return { state, status: 'error', message: 'Could not save synced builds on this device. Free some space and retry.' };
      }
      state = withBuildEntry(state, id, { version: server.version, hash: '', serverUpdatedAt: server.updatedAt, deleted: true });
    } else {
      const serverBuild = cloudItemToBuild(server);
      if (!serverBuild) {
        return { state, status: 'error', message: 'The cloud copy could not be read on this device.' };
      }
      if (!(await host.applyMutations([{ type: 'upsert', build: serverBuild }]))) {
        return { state, status: 'error', message: 'Could not save synced builds on this device. Free some space and retry.' };
      }
      state = withBuildEntry(state, id, { version: server.version, hash: hashBuild(serverBuild), serverUpdatedAt: server.updatedAt, deleted: false });
    }
    state = withoutConflict(state, id);
    state = withoutFailure(state, id);
    state = withoutDismissed(state, id);
    commit();
    return { state, status: 'ok' };
  }

  if (resolution === 'duplicate_local') {
    if (!local) {
      return { state, status: 'error', message: 'There is no local build to duplicate.' };
    }
    const existingIds = new Set(host.readBuilds().map((build) => build.id));
    existingIds.add(id);
    const newId = generateLocalBuildId(existingIds);
    const timestamp = iso();
    const copy: Build = { ...local, id: newId, createdAt: timestamp, updatedAt: timestamp };
    const mutations: LocalBuildMutation[] = [{ type: 'upsert', build: copy }];
    if (server.deletedAt) {
      mutations.push({ type: 'remove', id });
      state = withBuildEntry(state, id, { version: server.version, hash: '', serverUpdatedAt: server.updatedAt, deleted: true });
    } else {
      const serverBuild = cloudItemToBuild(server);
      if (!serverBuild) return { state, status: 'error', message: 'The cloud copy could not be read on this device.' };
      mutations.push({ type: 'upsert', build: serverBuild });
      state = withBuildEntry(state, id, { version: server.version, hash: hashBuild(serverBuild), serverUpdatedAt: server.updatedAt, deleted: false });
    }
    if (!(await host.applyMutations(mutations))) {
      return { state, status: 'error', message: 'Could not save synced builds on this device. Free some space and retry.' };
    }
    state = withoutConflict(state, id);
    state = withoutFailure(state, id);
    state = withoutDismissed(state, id);
    commit();
    return { state, status: 'ok', message: 'Local copy saved as a new build; the server copy is now in place.' };
  }

  // keep_local
  if (!local) {
    // Local build was deleted; keeping local means deleting the remote copy.
    if (server.deletedAt) {
      state = withoutConflict(state, id);
      state = withBuildEntry(state, id, { version: server.version, hash: '', serverUpdatedAt: server.updatedAt, deleted: true });
      commit();
      return { state, status: 'ok' };
    }
    if (!isActive()) return { state, status: 'ok' };
    const res = await host.api.deleteBuild(id, { baseVersion: server.version });
    if (!isActive()) return { state, status: 'ok' };
    if (res.ok) {
      const item = res.data.item;
      state = withBuildEntry(state, id, { version: item.version, hash: '', serverUpdatedAt: item.updatedAt, deleted: true });
      state = withoutConflict(state, id);
      state = withoutFailure(state, id);
      state = withoutDismissed(state, id);
      commit();
      return { state, status: 'ok' };
    }
    const info = classifyCloudError(res);
    if (info.kind === 'auth') {
      commit();
      return { state, status: 'unauthorized', error: { error: info.error, message: info.message, retryable: false } };
    }
    if (info.kind === 'conflict' && res.server) {
      const updated: CloudConflict = {
        ...conflict,
        local: null,
        server: res.server,
        reason: 'delete_conflict',
        detectedAt: iso(),
      };
      state = withConflict(state, updated);
      commit();
      return { state, status: 'conflict', conflict: updated, message: 'The cloud copy changed again — review and choose again.' };
    }
    if (res.status === 404 || res.error === 'build_not_found') {
      state = withoutBuildEntry(state, id);
      state = withoutConflict(state, id);
      state = withoutFailure(state, id);
      commit();
      return { state, status: 'ok' };
    }
    if (info.retryable) {
      commit();
      return { state, status: 'offline', error: { error: info.error, message: info.message, retryable: true } };
    }
    return { state, status: 'error', error: { error: info.error, message: info.message, retryable: false } };
  }

  // Local build exists; keeping it.
  if (server.deletedAt) {
    // Tombstoned ids cannot be resurrected: keep local content under a fresh id.
    const existingIds = new Set(host.readBuilds().map((build) => build.id));
    existingIds.add(id);
    const newId = generateLocalBuildId(existingIds);
    const timestamp = iso();
    const copy: Build = { ...local, id: newId, createdAt: timestamp, updatedAt: timestamp };
    if (!(await host.applyMutations([{ type: 'upsert', build: copy }, { type: 'remove', id }]))) {
      return { state, status: 'error', message: 'Could not save synced builds on this device. Free some space and retry.' };
    }
    state = withBuildEntry(state, id, { version: server.version, hash: '', serverUpdatedAt: server.updatedAt, deleted: true });
    state = withoutConflict(state, id);
    state = withoutFailure(state, id);
    state = withoutDismissed(state, id);
    commit();
    return { state, status: 'ok', message: 'Local build kept as a new build; it will upload under a new id.' };
  }

  const validation = validateBuildForCloud(local, host.limits);
  if (!validation.ok) {
    const message = validation.message ?? 'This build can’t be uploaded.';
    return { state, status: 'error', error: { error: 'build_too_large', message, retryable: false } };
  }
  if (!isActive()) return { state, status: 'ok' };
  const hash = hashBuild(local);
  const res = await host.api.putBuild(id, {
    title: validation.title,
    build: local,
    meta: {},
    baseVersion: server.version,
  });
  if (!isActive()) return { state, status: 'ok' };
  if (res.ok) {
    const item = res.data.item;
    state = withBuildEntry(state, id, { version: item.version, hash, serverUpdatedAt: item.updatedAt, deleted: false });
    state = withoutConflict(state, id);
    state = withoutFailure(state, id);
    state = withoutDismissed(state, id);
    commit();
    return { state, status: 'ok' };
  }
  const info = classifyCloudError(res);
  if (info.kind === 'auth') {
    commit();
    return { state, status: 'unauthorized', error: { error: info.error, message: info.message, retryable: false } };
  }
  if (info.kind === 'conflict' && res.server) {
    const updated: CloudConflict = {
      ...conflict,
      local,
      server: res.server,
      reason: res.server.deletedAt ? 'remote_deleted' : 'both_changed',
      detectedAt: iso(),
    };
    state = withConflict(state, updated);
    commit();
    return { state, status: 'conflict', conflict: updated, message: 'The cloud copy changed again — review and choose again.' };
  }
  if (info.retryable) {
    commit();
    return { state, status: 'offline', error: { error: info.error, message: info.message, retryable: true } };
  }
  commit();
  return { state, status: 'error', error: { error: info.error, message: info.message, retryable: false } };
}

/** Exported for tests that want to assert the routed API surface. */
export type CloudSyncApiShape = ReturnType<typeof createCloudSyncApi>;
