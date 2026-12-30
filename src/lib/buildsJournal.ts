/**
 * Synchronous write-ahead journal (localStorage) for pending saved-build edits plus the
 * prior-library marker used for boot recovery.
 *
 * Journal format (key `siralim-atlas.builds.journal.v1`, version 1):
 *   {
 *     version: 1,
 *     updatedAt: epoch ms,
 *     tabs: {
 *       [tabId]: { tab, seq, updatedAt, order: string[], ops: JournalOp[] }
 *     },
 *     checksum: crc32 hex of the compact payload (version, updatedAt, sorted tabs)
 *   }
 * Ops are compacted per build id (latest upsert/delete wins); oversized journals collapse
 * to a single `replace` op holding the current library. Every read validates JSON, shapes
 * and the checksum; corrupt/unknown journals are ignored, never thrown.
 *
 * Marker format (key `siralim-atlas.builds.state.v1`, version 1):
 *   { version: 1, hadBuilds: boolean, count: number, updatedAt: epoch ms }
 */
import type { Build } from './types';
import {
  BUILDS_JOURNAL_KEY, BUILDS_STATE_MARKER_KEY,
} from './storageKeys';

export const BUILDS_JOURNAL_VERSION = 1;
export const BUILDS_PRIOR_MARKER_VERSION = 1;
export const BUILDS_JOURNAL_MAX_OPS = 64;
export const BUILDS_JOURNAL_MAX_CHARS = 1_500_000;

export type BuildsJournalOp =
  | { kind: 'upsert'; id: string; seq: number; at: number; build: Build }
  | { kind: 'delete'; id: string; seq: number; at: number }
  | { kind: 'replace'; seq: number; at: number; builds: Build[] };

export interface BuildsJournalTabState {
  tab: string;
  seq: number;
  updatedAt: number;
  order: string[];
  ops: BuildsJournalOp[];
}

export interface BuildsJournalState {
  version: typeof BUILDS_JOURNAL_VERSION;
  updatedAt: number;
  tabs: Record<string, BuildsJournalTabState>;
  checksum: string;
}

export interface BuildsJournalTabInput {
  seq: number;
  updatedAt: number;
  order: readonly string[];
  ops: readonly BuildsJournalOp[];
}

export interface BuildsPriorStateMarker {
  version: typeof BUILDS_PRIOR_MARKER_VERSION;
  hadBuilds: boolean;
  count: number;
  updatedAt: number;
}

export interface JournalStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isStoredBuildLike(value: unknown): value is Build {
  if (!isRecord(value)) return false;
  if (typeof value.id !== 'string' || !value.id) return false;
  if (!Array.isArray(value.party)) return false;
  return true;
}

/** Deterministic CRC-32 (IEEE) rendered as 8 lowercase hex chars. */
export function crc32Hex(text: string): string {
  let crc = 0xffffffff;
  for (let i = 0; i < text.length; i += 1) {
    crc ^= text.charCodeAt(i);
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

function normalizeOpForChecksum(op: BuildsJournalOp): BuildsJournalOp {
  if (op.kind === 'upsert') return { kind: 'upsert', id: op.id, seq: op.seq, at: op.at, build: op.build };
  if (op.kind === 'delete') return { kind: 'delete', id: op.id, seq: op.seq, at: op.at };
  return { kind: 'replace', seq: op.seq, at: op.at, builds: op.builds };
}

function checksumPayload(updatedAt: number, tabs: Record<string, BuildsJournalTabState>): string {
  const orderedTabs: Record<string, unknown> = {};
  for (const key of Object.keys(tabs).sort()) {
    const tab = tabs[key];
    orderedTabs[key] = {
      tab: tab.tab,
      seq: tab.seq,
      updatedAt: tab.updatedAt,
      order: tab.order,
      ops: tab.ops.map(normalizeOpForChecksum),
    };
  }
  return JSON.stringify({ version: BUILDS_JOURNAL_VERSION, updatedAt, tabs: orderedTabs });
}

export function encodeBuildsJournal(tabsInput: Record<string, BuildsJournalTabState>, updatedAt: number): string {
  const tabs: Record<string, BuildsJournalTabState> = {};
  for (const key of Object.keys(tabsInput).sort()) {
    const tab = tabsInput[key];
    if (!tab || tab.ops.length === 0) continue;
    tabs[key] = {
      tab: key,
      seq: tab.seq,
      updatedAt: tab.updatedAt,
      order: [...tab.order],
      ops: tab.ops.map(normalizeOpForChecksum),
    };
  }
  const checksum = crc32Hex(checksumPayload(updatedAt, tabs));
  return JSON.stringify({ version: BUILDS_JOURNAL_VERSION, updatedAt, tabs, checksum });
}

function parseOp(raw: unknown): BuildsJournalOp | null {
  if (!isRecord(raw)) return null;
  if (!isFiniteNumber(raw.seq) || !isFiniteNumber(raw.at)) return null;
  if (raw.kind === 'upsert') {
    if (typeof raw.id !== 'string' || !raw.id) return null;
    if (!isStoredBuildLike(raw.build) || raw.build.id !== raw.id) return null;
    return { kind: 'upsert', id: raw.id, seq: raw.seq, at: raw.at, build: raw.build };
  }
  if (raw.kind === 'delete') {
    if (typeof raw.id !== 'string' || !raw.id) return null;
    return { kind: 'delete', id: raw.id, seq: raw.seq, at: raw.at };
  }
  if (raw.kind === 'replace') {
    if (!Array.isArray(raw.builds)) return null;
    const seen = new Set<string>();
    const builds: Build[] = [];
    for (const item of raw.builds) {
      if (!isStoredBuildLike(item) || seen.has(item.id)) return null;
      seen.add(item.id);
      builds.push(item);
    }
    return { kind: 'replace', seq: raw.seq, at: raw.at, builds };
  }
  return null;
}

/** Parse and validate a raw journal string; returns null when missing/corrupt/tampered. */
export function parseBuildsJournal(raw: string | null | undefined): BuildsJournalState | null {
  if (typeof raw !== 'string' || !raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  if (parsed.version !== BUILDS_JOURNAL_VERSION) return null;
  if (!isFiniteNumber(parsed.updatedAt)) return null;
  if (typeof parsed.checksum !== 'string' || !/^[0-9a-f]{8}$/.test(parsed.checksum)) return null;
  if (!isRecord(parsed.tabs)) return null;
  const tabs: Record<string, BuildsJournalTabState> = {};
  const keys = Object.keys(parsed.tabs);
  if (keys.length > 64) return null;
  for (const key of keys) {
    if (!key) return null;
    const rawTab = parsed.tabs[key];
    if (!isRecord(rawTab)) return null;
    if (rawTab.tab !== key) return null;
    if (!isFiniteNumber(rawTab.seq) || !isFiniteNumber(rawTab.updatedAt)) return null;
    if (!Array.isArray(rawTab.order)) return null;
    const order: string[] = [];
    const seenOrder = new Set<string>();
    for (const id of rawTab.order) {
      if (typeof id !== 'string' || !id || seenOrder.has(id)) return null;
      seenOrder.add(id);
      order.push(id);
    }
    if (!Array.isArray(rawTab.ops) || rawTab.ops.length === 0 || rawTab.ops.length > 500) return null;
    const ops: BuildsJournalOp[] = [];
    for (const rawOp of rawTab.ops) {
      const op = parseOp(rawOp);
      if (!op) return null;
      ops.push(op);
    }
    tabs[key] = { tab: key, seq: rawTab.seq, updatedAt: rawTab.updatedAt, order, ops };
  }
  const expected = crc32Hex(checksumPayload(parsed.updatedAt, tabs));
  if (expected !== parsed.checksum) return null;
  return { version: BUILDS_JOURNAL_VERSION, updatedAt: parsed.updatedAt, tabs, checksum: parsed.checksum };
}

export function readBuildsJournal(storage: JournalStorage | null | undefined): BuildsJournalState | null {
  if (!storage) return null;
  let raw: string | null;
  try { raw = storage.getItem(BUILDS_JOURNAL_KEY); } catch { return null; }
  return parseBuildsJournal(raw);
}

function writeJournalTabs(
  storage: JournalStorage,
  tabs: Record<string, BuildsJournalTabState>,
  updatedAt: number,
): BuildsJournalState | null {
  const nonEmpty = Object.fromEntries(
    Object.entries(tabs).filter(([, tab]) => tab && tab.ops.length > 0),
  ) as Record<string, BuildsJournalTabState>;
  if (Object.keys(nonEmpty).length === 0) {
    try { storage.removeItem?.(BUILDS_JOURNAL_KEY); } catch { /* ignore */ }
    return null;
  }
  const state: BuildsJournalState = {
    version: BUILDS_JOURNAL_VERSION,
    updatedAt,
    tabs: nonEmpty,
    checksum: '',
  };
  state.checksum = crc32Hex(checksumPayload(updatedAt, nonEmpty));
  const raw = JSON.stringify({
    version: state.version,
    updatedAt: state.updatedAt,
    tabs: Object.fromEntries(Object.keys(nonEmpty).sort().map((key) => [key, normalizeTab(nonEmpty[key])])),
    checksum: state.checksum,
  });
  if (raw.length > BUILDS_JOURNAL_MAX_CHARS) return null;
  try {
    storage.setItem(BUILDS_JOURNAL_KEY, raw);
    return state;
  } catch {
    return null;
  }
}

function normalizeTab(tab: BuildsJournalTabState): BuildsJournalTabState {
  return {
    tab: tab.tab,
    seq: tab.seq,
    updatedAt: tab.updatedAt,
    order: [...tab.order],
    ops: tab.ops.map(normalizeOpForChecksum),
  };
}

/**
 * Update this tab's journal slot, preserving other tabs' pending entries. Returns the written
 * state or null when nothing is pending or storage rejects the write (quota/blocked).
 */
export function writeBuildsJournalTab(
  storage: JournalStorage | null | undefined,
  tabId: string,
  input: BuildsJournalTabInput,
): BuildsJournalState | null {
  if (!storage || !tabId) return null;
  const existing = readBuildsJournal(storage);
  const tabs: Record<string, BuildsJournalTabState> = { ...(existing?.tabs ?? {}) };
  const ops = compactJournalOps(input.ops);
  if (ops.length === 0) {
    delete tabs[tabId];
  } else {
    tabs[tabId] = {
      tab: tabId,
      seq: input.seq,
      updatedAt: input.updatedAt,
      order: uniqueStrings(input.order),
      ops,
    };
  }
  return writeJournalTabs(storage, tabs, input.updatedAt);
}

/** Remove acknowledged ops from this tab's journal slot (other tabs' ops are preserved). */
export function ackBuildsJournalTab(
  storage: JournalStorage | null | undefined,
  tabId: string,
  acked: ReadonlyArray<{ id: string; seq: number }>,
  updatedAt: number,
): void {
  if (!storage || !tabId || acked.length === 0) return;
  const state = readBuildsJournal(storage);
  if (!state) return;
  const tabs: Record<string, BuildsJournalTabState> = { ...state.tabs };
  const tab = tabs[tabId];
  if (!tab) return;
  const nextOps = tab.ops.filter((op) => {
    if (op.kind === 'replace') {
      // Replace ops are acknowledged as a whole only when all pending work is done.
      return !acked.some((ack) => ack.seq >= op.seq);
    }
    const match = acked.find((ack) => ack.id === op.id && ack.seq >= op.seq);
    return !match;
  });
  if (nextOps.length === 0) delete tabs[tabId];
  else tabs[tabId] = { ...tab, ops: nextOps };
  writeJournalTabs(storage, tabs, updatedAt);
}

/** Clear specific tab journal slots (used after a replace/import/delete-all). */
export function clearBuildsJournalTabs(
  storage: JournalStorage | null | undefined,
  tabIds: Iterable<string>,
  updatedAt: number,
): void {
  if (!storage) return;
  const state = readBuildsJournal(storage);
  if (!state) return;
  const tabs: Record<string, BuildsJournalTabState> = { ...state.tabs };
  let changed = false;
  for (const tabId of tabIds) {
    if (tabs[tabId]) {
      delete tabs[tabId];
      changed = true;
    }
  }
  if (changed) writeJournalTabs(storage, tabs, updatedAt);
}

export function clearBuildsJournal(storage: JournalStorage | null | undefined): void {
  if (!storage) return;
  try { storage.removeItem?.(BUILDS_JOURNAL_KEY); } catch { /* ignore */ }
}

/** Collapse repeated edits/deletes per build id (highest seq wins) and drop ops superseded by replace. */
export function compactJournalOps(ops: readonly BuildsJournalOp[]): BuildsJournalOp[] {
  const replaces = ops.filter((op): op is Extract<BuildsJournalOp, { kind: 'replace' }> => op.kind === 'replace');
  const latestReplace = replaces.reduce<Extract<BuildsJournalOp, { kind: 'replace' }> | null>(
    (best, op) => (!best || op.seq >= best.seq ? op : best),
    null,
  );
  const byId = new Map<string, BuildsJournalOp>();
  for (const op of ops) {
    if (op.kind === 'replace') continue;
    if (latestReplace && op.seq <= latestReplace.seq) continue;
    const prev = byId.get(op.id);
    if (!prev || op.seq >= prev.seq) byId.set(op.id, op);
  }
  const compacted = [...byId.values()].sort((a, b) => a.seq - b.seq || a.at - b.at);
  if (latestReplace) return [latestReplace, ...compacted];
  return compacted;
}

/** Build a bounded tab payload: compact per-id ops, or collapse to a replace op when oversized. */
export function buildJournalTabInput(input: {
  seq: number;
  updatedAt: number;
  order: readonly string[];
  ops: readonly BuildsJournalOp[];
  allBuilds: readonly Build[];
  forceReplace?: boolean;
}): BuildsJournalTabInput {
  const compacted = compactJournalOps(input.ops);
  const hasReplace = compacted.some((op) => op.kind === 'replace');
  const needsReplace = input.forceReplace === true
    || compacted.length > BUILDS_JOURNAL_MAX_OPS
    || (hasReplace && compacted.length > 1);
  if (needsReplace) {
    return {
      seq: input.seq,
      updatedAt: input.updatedAt,
      order: uniqueStrings(input.order),
      ops: [{
        kind: 'replace',
        seq: input.seq,
        at: input.updatedAt,
        builds: input.allBuilds.map((build) => build),
      }],
    };
  }
  return {
    seq: input.seq,
    updatedAt: input.updatedAt,
    order: uniqueStrings(input.order),
    ops: compacted,
  };
}

function uniqueStrings(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    if (typeof value !== 'string' || !value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
}

function buildUpdatedAt(build: Build): string {
  return typeof build.updatedAt === 'string' ? build.updatedAt : '';
}

/** Apply one tab's ops/order on top of the current library (pure). */
export function applyBuildsJournalTab(
  baseBuilds: readonly Build[],
  baseOrder: readonly string[],
  tab: BuildsJournalTabState,
): { builds: Build[]; order: string[] } {
  let byId = new Map<string, Build>();
  for (const build of baseBuilds) byId.set(build.id, build);
  let order = uniqueStrings(baseOrder);
  let replacedOrder: string[] | null = null;

  const ops = [...tab.ops].sort((a, b) => a.seq - b.seq || a.at - b.at);
  for (const op of ops) {
    if (op.kind === 'replace') {
      byId = new Map();
      for (const build of op.builds) byId.set(build.id, build);
      replacedOrder = uniqueStrings(tab.order);
      order = replacedOrder.filter((id) => byId.has(id));
      continue;
    }
    if (op.kind === 'upsert') {
      const existing = byId.get(op.id);
      if (existing && buildUpdatedAt(existing) > buildUpdatedAt(op.build)) continue;
      byId.set(op.id, op.build);
      if (!order.includes(op.id)) {
        // New builds prepend locally (consistent with create/import behavior).
        order = [op.id, ...order];
      }
      continue;
    }
    byId.delete(op.id);
    order = order.filter((id) => id !== op.id);
  }

  const tabOrder = uniqueStrings(tab.order);
  const resultOrder: string[] = [];
  const seen = new Set<string>();
  for (const id of tabOrder) {
    if (!byId.has(id) || seen.has(id)) continue;
    seen.add(id);
    resultOrder.push(id);
  }
  // Preserve concurrent/base builds that this tab did not know about.
  if (!replacedOrder) {
    for (const id of order) {
      if (!byId.has(id) || seen.has(id)) continue;
      seen.add(id);
      resultOrder.push(id);
    }
  }
  for (const id of byId.keys()) {
    if (seen.has(id)) continue;
    seen.add(id);
    resultOrder.push(id);
  }
  return { builds: resultOrder.map((id) => byId.get(id)!), order: resultOrder };
}

/** Apply all pending journal tabs (oldest first) onto a library. */
export function applyBuildsJournal(
  baseBuilds: readonly Build[],
  baseOrder: readonly string[],
  journal: BuildsJournalState | null | undefined,
): { builds: Build[]; order: string[]; applied: boolean } {
  if (!journal || Object.keys(journal.tabs).length === 0) {
    return { builds: baseBuilds.slice(), order: uniqueStrings(baseOrder), applied: false };
  }
  let builds = baseBuilds.slice();
  let order = uniqueStrings(baseOrder);
  const tabs = Object.values(journal.tabs).sort(
    (a, b) => a.updatedAt - b.updatedAt || a.tab.localeCompare(b.tab),
  );
  for (const tab of tabs) {
    if (!tab.ops.length) continue;
    const next = applyBuildsJournalTab(builds, order, tab);
    builds = next.builds;
    order = next.order;
  }
  return { builds, order, applied: true };
}

/* --------------------------------------------------------------------------
   Prior-library marker (eviction/corruption recovery signal)
   -------------------------------------------------------------------------- */

export function isBuildsPriorStateMarker(value: unknown): value is BuildsPriorStateMarker {
  if (!isRecord(value)) return false;
  if (value.version !== BUILDS_PRIOR_MARKER_VERSION) return false;
  if (typeof value.hadBuilds !== 'boolean') return false;
  if (!isFiniteNumber(value.count) || value.count < 0) return false;
  if (!isFiniteNumber(value.updatedAt)) return false;
  return true;
}

export function readBuildsPriorStateMarker(storage: JournalStorage | null | undefined): BuildsPriorStateMarker | null {
  if (!storage) return null;
  let raw: string | null;
  try { raw = storage.getItem(BUILDS_STATE_MARKER_KEY); } catch { return null; }
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isBuildsPriorStateMarker(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeBuildsPriorStateMarker(
  storage: JournalStorage | null | undefined,
  count: number,
  updatedAt: number = Date.now(),
): boolean {
  if (!storage) return false;
  const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const marker: BuildsPriorStateMarker = {
    version: BUILDS_PRIOR_MARKER_VERSION,
    hadBuilds: safeCount > 0,
    count: safeCount,
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : Date.now(),
  };
  try {
    storage.setItem(BUILDS_STATE_MARKER_KEY, JSON.stringify(marker));
    return true;
  } catch {
    return false;
  }
}

export function clearBuildsPriorStateMarker(storage: JournalStorage | null | undefined): void {
  if (!storage) return;
  try { storage.removeItem?.(BUILDS_STATE_MARKER_KEY); } catch { /* ignore */ }
}
