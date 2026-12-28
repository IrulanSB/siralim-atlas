/**
 * Browser client + pure helpers for owned submissions and edit revisions
 * (iru-api Workstream D Phase 2: /v1/me/submissions*, auth-aware POST /v1/atlas/submissions).
 *
 * - Reuses the Phase 1 session store in `accountApi.ts` (bearer token in the Authorization
 *   header only; 401 clears the local session and returns `invalid_session`).
 * - Every call resolves to a typed result instead of throwing.
 * - The admin revision endpoints live in `src/features/owner/ownerApi.ts` (same admin token
 *   and redaction rules as the rest of the Owner console).
 */
import { fetchWithTimeout, getIruApiBaseUrl, normalizeApiBaseUrl, normalizeBackendSubmission } from './iruApi';
import type { AtlasSubmitRequest, AtlasSubmitResult, CacheStorage } from './iruApi';
import { clearAuthSession, isSessionInvalidErrorCode, loadAuthSession } from './accountApi';
import {
  SUBMISSION_LIMITS, emptySubmissionDraft, isSubmissionStage, isSubmissionTag, normalizeRd,
  type SubmissionDraft, type SubmissionStage,
} from './submissions';
import type { Build, SharedBuildEvidence } from './types';

export const OWNED_SUBMISSION_LIMIT = 50;
export const REVISION_LIMITS = {
  buildMaxBytes: 131072,
  bodyMaxBytes: 176 * 1024,
  evidenceMaxBytes: 8192,
  extrasMaxBytes: 16384,
  titleMax: SUBMISSION_LIMITS.titleMax,
  creditMax: SUBMISSION_LIMITS.creditMax,
  summaryMax: SUBMISSION_LIMITS.summaryMax,
  strategyMax: SUBMISSION_LIMITS.strategyMax,
  defaultTimeoutMs: 8000,
  createTimeoutMs: 15000,
} as const;

export const SUBMISSION_EDIT_LINKS_KEY = 'siralim-atlas.submissions.edits.v1';

/** Optional per-build commentary keys accepted by the Worker's `extras` object. */
export const REVISION_EXTRA_TEXT_KEYS = [
  'turnOrder', 'macros', 'statPriorities', 'matchups', 'weakness', 'whenToUse',
  'gate', 'mandatory', 'anointNotes', 'relicNotes', 'changelog',
] as const;

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface OwnedOpenRevision {
  id: string;
  status: string;
  revisionNumber: number;
  createdAt: string;
  updatedAt: string;
  reviewerNote: string | null;
}

export interface OwnedLatestRevision extends OwnedOpenRevision {
  title: string;
  reviewedAt: string | null;
  approvedAt: string | null;
}

export interface OwnedSubmissionSummary {
  id: string;
  title: string;
  status: string;
  slug: string | null;
  reviewerNote: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  revisionNumber: number;
  openRevision: OwnedOpenRevision | null;
  latestRevision: OwnedLatestRevision | null;
}

export interface OwnedSubmissionList {
  submissions: OwnedSubmissionSummary[];
  count: number;
  hasMore: boolean;
  limit: number;
  offset: number;
}

export interface OwnedRevision {
  id: string;
  submissionId: string;
  revisionNumber: number;
  status: string;
  title: string;
  credit: string;
  era: string;
  summary: string;
  strategy: string;
  tags: string[];
  extras: Record<string, unknown>;
  meta: Record<string, unknown>;
  build: Build | null;
  evidence: SharedBuildEvidence | null;
  reviewerNote: string | null;
  reviewer: string | null;
  reviewedAt: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  held?: boolean;
  buildHash?: string;
}

export interface OwnedSubmissionDetail {
  id: string;
  title: string;
  status: string;
  slug: string | null;
  credit: string;
  era: string;
  summary: string;
  strategy: string;
  tags: string[];
  extras: Record<string, unknown>;
  meta: Record<string, unknown>;
  build: Build | null;
  evidence: SharedBuildEvidence | null;
  reviewerNote: string | null;
  reviewer: string | null;
  reviewedAt: string | null;
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  revisionNumber: number;
  revisionHistory: Record<string, unknown>[];
  openRevision: OwnedOpenRevision | null;
  supersedes?: string;
}

export interface OwnedSubmissionDetailResponse {
  submission: OwnedSubmissionDetail;
  revisions: OwnedRevision[];
}

export interface RevisionCreateInput {
  build: Build | Record<string, unknown>;
  title?: string;
  credit?: string;
  era?: string;
  summary?: string;
  strategy?: string;
  extras?: Record<string, unknown>;
  tags?: string[];
  evidence?: unknown;
  turnstileToken?: string | null;
}

export interface RevisionApiFailure {
  ok: false;
  error: string;
  message?: string;
  status?: number;
  fieldErrors?: Record<string, string>;
  retryAfter?: number;
  disabled?: boolean;
  network?: boolean;
  /** True when the bearer session was rejected (and cleared locally). */
  sessionExpired?: boolean;
  openRevision?: OwnedOpenRevision | null;
}

export type RevisionApiSuccess<T> = { ok: true; data: T; status: number };
export type RevisionApiResult<T> = RevisionApiSuccess<T> | RevisionApiFailure;

export interface RevisionApiOptions {
  /** Explicit base URL override (`''` or `null` disables the backend without reading config). */
  apiBaseUrl?: string | null;
  fetchImpl?: typeof fetch;
  storage?: CacheStorage | null;
  now?: () => number;
  timeoutMs?: number;
}

/** Fields collected by the Submit Describe step that map onto revision metadata/extras. */
export interface RevisionDraftFields {
  title: string;
  credit: string;
  stage: string;
  rd: string;
  tags: string[];
  summary: string;
  strategy: string;
  turnOrder?: string;
  macros?: string;
  statPriorities?: string;
  matchups?: string;
  weakness?: string;
  whenToUse?: string;
  gate?: string;
  mandatory?: string;
  anointNotes?: string;
  relicNotes?: string;
  changelog?: string;
  contentWarnings?: string[];
  plannerUrl?: string;
  sourceUrl?: string;
  experimental?: boolean;
}

export interface RevisionPayload {
  build: Build;
  title: string;
  credit: string;
  era: string;
  summary: string;
  strategy: string;
  tags: string[];
  extras: Record<string, unknown>;
  evidence?: unknown;
  turnstileToken: string;
}

export type SubmissionMetaState = Omit<SubmissionDraft, 'build'>;

export interface RevisionEditBase {
  kind: 'open' | 'needs_changes' | 'declined' | 'live';
  build: Build | null;
  /** Live submission fields or the chosen revision's fields. */
  source: OwnedSubmissionDetail | OwnedRevision;
  revision: OwnedRevision | null;
}

export interface RevisionOpenState {
  canSubmitRevision: boolean;
  open: OwnedOpenRevision | null;
  nextRevisionNumber: number;
  reason: string | null;
}

export interface SubmissionEditLink {
  submissionId: string;
  buildId: string;
  title: string;
  linkedAt: string;
}

// ---------------------------------------------------------------------------
// Small shared helpers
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

function nullableString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function finiteNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function positiveInt(value: unknown, fallback = 1): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

function normalizeStringList(raw: unknown, max = 20): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const text = nonEmptyString(item);
    if (text && !out.includes(text)) out.push(text);
    if (out.length >= max) break;
  }
  return out;
}

function normalizeFieldErrors(raw: unknown): Record<string, string> | undefined {
  if (!isRecord(raw)) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value.trim()) out[key] = value.trim();
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function defaultStorage(): CacheStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // hardened/private contexts can throw
  }
  return null;
}

function resolveStorage(options: RevisionApiOptions): CacheStorage | null {
  return options.storage === undefined ? defaultStorage() : options.storage;
}

function apiRoot(baseUrl: string): string {
  return baseUrl.trim().replace(/\/+$/, '');
}

function cleanStatus(raw: unknown): string {
  return typeof raw === 'string' ? raw.trim().toLowerCase().replace(/[-\s]+/g, '_') : '';
}

export function normalizeRevisionStatus(raw: unknown): string {
  const status = cleanStatus(raw);
  if (status === 'pending' || status === 'in_review' || status === 'needs_changes' || status === 'approved' || status === 'declined' || status === 'superseded') {
    return status;
  }
  if (status === 'review' || status === 'queued') return 'in_review';
  if (status === 'changes_requested' || status === 'needs_changes_requested') return 'needs_changes';
  if (status === 'published') return 'approved';
  if (status === 'rejected') return 'declined';
  return status || 'pending';
}

export function isOpenRevisionStatus(status: unknown): boolean {
  const s = normalizeRevisionStatus(status);
  return s === 'pending' || s === 'in_review';
}

const REVISION_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  in_review: 'In review',
  approved: 'Approved',
  needs_changes: 'Needs changes',
  declined: 'Declined',
  superseded: 'Superseded',
};

export function revisionStatusLabel(status: unknown): string {
  const key = normalizeRevisionStatus(status);
  return REVISION_STATUS_LABELS[key] ?? (key ? key.replace(/_/g, ' ') : 'Unknown');
}

/** CSS tone key used by account/owner status chips. */
export function revisionStatusTone(status: unknown, held = false): 'pending' | 'review' | 'approved' | 'changes' | 'declined' | 'neutral' {
  if (held) return 'declined';
  switch (normalizeRevisionStatus(status)) {
    case 'approved': return 'approved';
    case 'needs_changes': return 'changes';
    case 'declined': return 'declined';
    case 'in_review': return 'review';
    case 'pending': return 'pending';
    default: return 'neutral';
  }
}

export function pickStatusLabel(status: unknown): string {
  switch (normalizeRevisionStatus(status)) {
    case 'pending': return 'Pending';
    case 'in_review': return 'In review';
    case 'approved': return 'Approved';
    case 'needs_changes': return 'Needs changes';
    case 'declined': return 'Declined';
    default: return revisionStatusLabel(status);
  }
}

// ---------------------------------------------------------------------------
// URL builders
// ---------------------------------------------------------------------------

export function ownSubmissionsUrl(baseUrl: string, params: { limit?: number; offset?: number } = {}): string {
  const root = `${apiRoot(baseUrl)}/v1/me/submissions`;
  const query: string[] = [];
  if (typeof params.limit === 'number' && Number.isFinite(params.limit) && params.limit > 0) {
    query.push(`limit=${Math.min(200, Math.floor(params.limit))}`);
  }
  if (typeof params.offset === 'number' && Number.isFinite(params.offset) && params.offset > 0) {
    query.push(`offset=${Math.floor(params.offset)}`);
  }
  return query.length > 0 ? `${root}?${query.join('&')}` : root;
}

export function ownSubmissionUrl(baseUrl: string, id: string): string {
  return `${apiRoot(baseUrl)}/v1/me/submissions/${encodeURIComponent(id)}`;
}

export function ownSubmissionRevisionsUrl(baseUrl: string, submissionId: string): string {
  return `${apiRoot(baseUrl)}/v1/me/submissions/${encodeURIComponent(submissionId)}/revisions`;
}

// ---------------------------------------------------------------------------
// Normalizers
// ---------------------------------------------------------------------------

export function normalizeOwnedOpenRevision(raw: unknown): OwnedOpenRevision | null {
  if (!isRecord(raw)) return null;
  const id = nonEmptyString(raw.id);
  if (!id) return null;
  return {
    id,
    status: normalizeRevisionStatus(raw.status),
    revisionNumber: positiveInt(raw.revisionNumber, 1),
    createdAt: stringOr(raw.createdAt),
    updatedAt: stringOr(raw.updatedAt),
    reviewerNote: nullableString(raw.reviewerNote ?? raw.reviewer_note),
  };
}

function normalizeOwnedLatestRevision(raw: unknown): OwnedLatestRevision | null {
  const base = normalizeOwnedOpenRevision(raw);
  if (!base || !isRecord(raw)) return null;
  return {
    ...base,
    title: stringOr(raw.title),
    reviewedAt: nullableString(raw.reviewedAt),
    approvedAt: nullableString(raw.approvedAt),
  };
}

export function normalizeOwnedSubmissionSummary(raw: unknown): OwnedSubmissionSummary | null {
  if (!isRecord(raw)) return null;
  const id = nonEmptyString(raw.id);
  if (!id) return null;
  return {
    id,
    title: stringOr(raw.title) || '(untitled)',
    status: normalizeRevisionStatus(raw.status),
    slug: nullableString(raw.slug),
    reviewerNote: nullableString(raw.reviewerNote ?? raw.reviewer_note),
    approvedAt: nullableString(raw.approvedAt),
    createdAt: stringOr(raw.createdAt),
    updatedAt: stringOr(raw.updatedAt),
    revisionNumber: positiveInt(raw.revisionNumber, 1),
    openRevision: normalizeOwnedOpenRevision(raw.openRevision),
    latestRevision: normalizeOwnedLatestRevision(raw.latestRevision),
  };
}

function asBuild(raw: unknown): Build | null {
  if (!isRecord(raw) || !Array.isArray(raw.party)) return null;
  return raw as unknown as Build;
}

export function normalizeOwnedRevision(raw: unknown): OwnedRevision | null {
  if (!isRecord(raw)) return null;
  const id = nonEmptyString(raw.id);
  const submissionId = nonEmptyString(raw.submissionId ?? raw.submission_id);
  if (!id || !submissionId) return null;
  return {
    id,
    submissionId,
    revisionNumber: positiveInt(raw.revisionNumber, 1),
    status: normalizeRevisionStatus(raw.status),
    title: stringOr(raw.title),
    credit: stringOr(raw.credit),
    era: stringOr(raw.era),
    summary: stringOr(raw.summary),
    strategy: stringOr(raw.strategy),
    tags: normalizeStringList(raw.tags, 10),
    extras: isRecord(raw.extras) ? raw.extras : {},
    meta: isRecord(raw.meta) ? raw.meta : {},
    build: asBuild(raw.build),
    evidence: isRecord(raw.evidence) ? (raw.evidence as unknown as SharedBuildEvidence) : null,
    reviewerNote: nullableString(raw.reviewerNote ?? raw.reviewer_note),
    reviewer: nullableString(raw.reviewer),
    reviewedAt: nullableString(raw.reviewedAt),
    approvedAt: nullableString(raw.approvedAt),
    createdAt: stringOr(raw.createdAt),
    updatedAt: stringOr(raw.updatedAt),
    ...(typeof raw.held === 'boolean' ? { held: raw.held } : {}),
    ...(nonEmptyString(raw.buildHash) ? { buildHash: nonEmptyString(raw.buildHash)! } : {}),
  };
}

export function normalizeOwnedSubmissionDetail(raw: unknown): OwnedSubmissionDetail | null {
  if (!isRecord(raw)) return null;
  const id = nonEmptyString(raw.id);
  if (!id) return null;
  const history = Array.isArray(raw.revisionHistory)
    ? raw.revisionHistory.filter(isRecord)
    : [];
  const detail: OwnedSubmissionDetail = {
    id,
    title: stringOr(raw.title) || '(untitled)',
    status: normalizeRevisionStatus(raw.status),
    slug: nullableString(raw.slug),
    credit: stringOr(raw.credit),
    era: stringOr(raw.era),
    summary: stringOr(raw.summary),
    strategy: stringOr(raw.strategy),
    tags: normalizeStringList(raw.tags, 10),
    extras: isRecord(raw.extras) ? raw.extras : {},
    meta: isRecord(raw.meta) ? raw.meta : {},
    build: asBuild(raw.build),
    evidence: isRecord(raw.evidence) ? (raw.evidence as unknown as SharedBuildEvidence) : null,
    reviewerNote: nullableString(raw.reviewerNote ?? raw.reviewer_note),
    reviewer: nullableString(raw.reviewer),
    reviewedAt: nullableString(raw.reviewedAt),
    approvedAt: nullableString(raw.approvedAt),
    createdAt: stringOr(raw.createdAt),
    updatedAt: stringOr(raw.updatedAt),
    revisionNumber: positiveInt(raw.revisionNumber, 1),
    revisionHistory: history,
    openRevision: normalizeOwnedOpenRevision(raw.openRevision),
  };
  const supersedes = nonEmptyString(raw.supersedes);
  if (supersedes) detail.supersedes = supersedes;
  return detail;
}

function parseFailure(
  status: number,
  body: unknown,
  sessionAuth: boolean,
  retryAfterHeader?: number,
): RevisionApiFailure {
  const src = isRecord(body) ? body : {};
  const error = nonEmptyString(src.error)
    ?? nonEmptyString(src.message)
    ?? (status === 429 ? 'rate_limited' : `http_${status}`);
  const failure: RevisionApiFailure = { ok: false, error, status };
  const message = nonEmptyString(src.message);
  if (message) failure.message = message;
  const fieldErrors = normalizeFieldErrors(src.fieldErrors);
  if (fieldErrors) failure.fieldErrors = fieldErrors;
  const retryBody = typeof src.retryAfter === 'number' && Number.isFinite(src.retryAfter) && src.retryAfter > 0
    ? src.retryAfter
    : undefined;
  const retry = retryBody ?? (retryAfterHeader && retryAfterHeader > 0 ? retryAfterHeader : undefined);
  if (retry) failure.retryAfter = retry;
  const openRevision = normalizeOwnedOpenRevision(src.openRevision);
  if (openRevision) failure.openRevision = openRevision;
  if (sessionAuth && status === 401) failure.sessionExpired = isSessionInvalidErrorCode(error);
  return failure;
}

// ---------------------------------------------------------------------------
// Request plumbing
// ---------------------------------------------------------------------------

async function resolveBaseUrl(options: RevisionApiOptions): Promise<string> {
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

interface RevisionRequestArgs {
  method: 'GET' | 'POST' | 'PATCH';
  path: string;
  body?: unknown;
  /** When true, loads the stored session bearer token; invalid_session/expired 401 clears it. */
  sessionAuth?: boolean;
  timeoutMs?: number;
}

async function revisionRequest<T>(
  args: RevisionRequestArgs,
  options: RevisionApiOptions,
  parse: (body: Record<string, unknown>, status: number) => T | null,
): Promise<RevisionApiResult<T>> {
  const base = await resolveBaseUrl(options);
  if (!base) {
    return { ok: false, error: 'disabled', disabled: true, message: 'The cloud backend is not configured.' };
  }
  const storage = resolveStorage(options);
  const now = (options.now ?? Date.now)();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (args.body !== undefined) headers['Content-Type'] = 'application/json';
  if (args.sessionAuth) {
    const session = loadAuthSession(storage, now);
    if (!session) {
      return { ok: false, error: 'not_signed_in', status: 401, sessionExpired: true, message: 'Sign in to continue.' };
    }
    headers.Authorization = `Bearer ${session.token}`;
  }
  const url = `${apiRoot(base)}${args.path}`;
  const init: RequestInit = { method: args.method, headers, cache: 'no-store' };
  if (args.body !== undefined) init.body = JSON.stringify(args.body);
  let res: Response;
  try {
    res = await fetchWithTimeout(
      url,
      init,
      args.timeoutMs ?? options.timeoutMs ?? REVISION_LIMITS.defaultTimeoutMs,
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
  if (!res.ok || (isRecord(body) && body.ok === false)) {
    const failure = parseFailure(res.status, body, args.sessionAuth === true, headerRetryAfter(res));
    // Rejected/expired bearer: clear local auth only for an explicit invalid/expired-session code.
    if (failure.sessionExpired) clearAuthSession(storage);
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

// ---------------------------------------------------------------------------
// Owned submissions endpoints
// ---------------------------------------------------------------------------

/** GET /v1/me/submissions — owned submissions with status, open/latest revision summaries. */
export async function listOwnSubmissions(
  params: { limit?: number; offset?: number } = {},
  options: RevisionApiOptions = {},
): Promise<RevisionApiResult<OwnedSubmissionList>> {
  const query: string[] = [];
  if (typeof params.limit === 'number' && Number.isFinite(params.limit) && params.limit > 0) {
    query.push(`limit=${Math.min(200, Math.floor(params.limit))}`);
  }
  if (typeof params.offset === 'number' && Number.isFinite(params.offset) && params.offset > 0) {
    query.push(`offset=${Math.floor(params.offset)}`);
  }
  const path = `/v1/me/submissions${query.length > 0 ? `?${query.join('&')}` : ''}`;
  return revisionRequest({ method: 'GET', path, sessionAuth: true }, options, (body) => {
    if (!Array.isArray(body.submissions)) return null;
    const submissions: OwnedSubmissionSummary[] = [];
    for (const entry of body.submissions) {
      const item = normalizeOwnedSubmissionSummary(entry);
      if (item) submissions.push(item);
    }
    const limit = positiveInt(body.limit, submissions.length || OWNED_SUBMISSION_LIMIT);
    const offset = Math.max(0, Math.floor(finiteNumber(body.offset, 0)));
    return {
      submissions,
      count: Math.max(0, Math.floor(finiteNumber(body.count, submissions.length))),
      hasMore: body.hasMore === true,
      limit,
      offset,
    };
  });
}

/** GET /v1/me/submissions/:id — live submission row + full revisions (newest first). */
export async function getOwnSubmission(
  id: string,
  options: RevisionApiOptions = {},
): Promise<RevisionApiResult<OwnedSubmissionDetailResponse>> {
  const key = typeof id === 'string' ? id.trim() : '';
  if (!key) return { ok: false, error: 'invalid_id', status: 0, message: 'Submission id is missing.' };
  return revisionRequest(
    { method: 'GET', path: `/v1/me/submissions/${encodeURIComponent(key)}`, sessionAuth: true },
    options,
    (body) => {
      const submission = normalizeOwnedSubmissionDetail(body.submission);
      if (!submission) return null;
      const rawRevisions = Array.isArray(body.revisions) ? body.revisions : [];
      const revisions: OwnedRevision[] = [];
      for (const entry of rawRevisions) {
        const revision = normalizeOwnedRevision(entry);
        if (revision) revisions.push(revision);
      }
      return { submission, revisions };
    },
  );
}

/** POST /v1/me/submissions/:id/revisions — create an owner edit revision for admin review. */
export async function createSubmissionRevision(
  submissionId: string,
  input: RevisionCreateInput,
  options: RevisionApiOptions = {},
): Promise<RevisionApiResult<{ revision: OwnedRevision }>> {
  const id = typeof submissionId === 'string' ? submissionId.trim() : '';
  if (!id) return { ok: false, error: 'invalid_id', status: 0, message: 'Submission id is missing.' };
  const payload: Record<string, unknown> = {
    build: input.build,
    turnstileToken: typeof input.turnstileToken === 'string' ? input.turnstileToken : '',
  };
  if (input.title !== undefined) payload.title = input.title;
  if (input.credit !== undefined) payload.credit = input.credit;
  if (input.era !== undefined) payload.era = input.era;
  if (input.summary !== undefined) payload.summary = input.summary;
  if (input.strategy !== undefined) payload.strategy = input.strategy;
  if (input.tags !== undefined) payload.tags = input.tags;
  if (input.extras !== undefined) payload.extras = input.extras;
  if (input.evidence !== undefined) payload.evidence = input.evidence;
  return revisionRequest(
    {
      method: 'POST',
      path: `/v1/me/submissions/${encodeURIComponent(id)}/revisions`,
      body: payload,
      sessionAuth: true,
      timeoutMs: Math.max(options.timeoutMs ?? 0, REVISION_LIMITS.createTimeoutMs),
    },
    options,
    (body) => {
      const revision = normalizeOwnedRevision(body.revision);
      return revision ? { revision } : null;
    },
  );
}

// ---------------------------------------------------------------------------
// Auth-aware public submission (POST /v1/atlas/submissions)
// ---------------------------------------------------------------------------

function parseAtlasError(body: unknown, status: number): { error: string; reasonCode?: string; fieldErrors?: Record<string, string> } {
  const src = isRecord(body) ? body : {};
  const error = nonEmptyString(src.error) ?? nonEmptyString(src.message) ?? (status === 429 ? 'rate_limited' : `http_${status}`);
  const out: { error: string; reasonCode?: string; fieldErrors?: Record<string, string> } = { error };
  const reasonCode = nonEmptyString(src.reasonCode ?? src.reason_code ?? src.code);
  if (reasonCode) out.reasonCode = reasonCode;
  const fieldErrors = normalizeFieldErrors(src.fieldErrors);
  if (fieldErrors) out.fieldErrors = fieldErrors;
  return out;
}

/**
 * POST /v1/atlas/submissions with optional session ownership:
 * - signed in → `Authorization: Bearer <session>` (submission becomes owned/editable);
 * - signed out → no Authorization header (anonymous guest submission, unchanged);
 * - rejected/expired bearer (`invalid_session`/expired code) → 401, local session cleared, nothing stored as guest.
 */
export async function submitAtlasSubmissionAuthed(
  request: AtlasSubmitRequest,
  options: RevisionApiOptions = {},
): Promise<AtlasSubmitResult> {
  const base = await resolveBaseUrl(options);
  if (!base) return { ok: false, error: 'disabled', disabled: true };
  const storage = resolveStorage(options);
  const session = loadAuthSession(storage, (options.now ?? Date.now)());
  const headers: Record<string, string> = { Accept: 'application/json', 'Content-Type': 'application/json' };
  if (session) headers.Authorization = `Bearer ${session.token}`;
  const supersedes = (request.supersedes ?? request.meta.supersedes ?? '').trim() || undefined;
  const meta = { ...request.meta };
  if (supersedes) meta.supersedes = supersedes;
  else delete meta.supersedes;
  const payload: Record<string, unknown> = {
    build: request.build,
    meta,
    turnstileToken: typeof request.turnstileToken === 'string' ? request.turnstileToken : '',
  };
  if (supersedes) payload.supersedes = supersedes;
  let res: Response;
  try {
    res = await fetchWithTimeout(
      `${apiRoot(base)}/v1/atlas/submissions`,
      { method: 'POST', headers, cache: 'no-store', body: JSON.stringify(payload) },
      options.timeoutMs ?? 12000,
      options.fetchImpl,
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    return { ok: false, error: /timed out/i.test(message) ? 'timeout' : 'network_error' };
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok || (isRecord(body) && body.ok === false)) {
    const info = parseAtlasError(body, res.status);
    if (res.status === 401 && session && isSessionInvalidErrorCode(info.error)) {
      clearAuthSession(storage);
      return {
        ok: false,
        error: info.error,
        reasonCode: 'invalid_session',
        ...(info.fieldErrors ? { fieldErrors: info.fieldErrors } : {}),
        status: 401,
      };
    }
    return {
      ok: false,
      error: info.error,
      ...(info.reasonCode ? { reasonCode: info.reasonCode } : {}),
      ...(info.fieldErrors ? { fieldErrors: info.fieldErrors } : {}),
      status: res.status,
    };
  }
  const detail = normalizeBackendSubmission(body);
  if (!detail) return { ok: false, error: 'invalid_response', status: res.status };
  return { ok: true, submission: detail, status: res.status };
}

// ---------------------------------------------------------------------------
// Pure helpers: status/state, base selection, draft <-> revision mapping
// ---------------------------------------------------------------------------

/** Newest-first sort by revisionNumber (defensive even if the server order changes). */
export function sortRevisionsNewestFirst(revisions: readonly OwnedRevision[]): OwnedRevision[] {
  return [...revisions].sort((a, b) => b.revisionNumber - a.revisionNumber || b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

/** Open revision state + next predicted revision number for an owned submission detail. */
export function describeRevisionOpenState(detail: OwnedSubmissionDetailResponse | null | undefined): RevisionOpenState {
  const submission = detail?.submission ?? null;
  const revisions = detail ? sortRevisionsNewestFirst(detail.revisions ?? []) : [];
  let maxRevision = submission?.revisionNumber ?? 1;
  for (const rev of revisions) maxRevision = Math.max(maxRevision, rev.revisionNumber);
  const openFromRevisions = revisions.find((rev) => isOpenRevisionStatus(rev.status)) ?? null;
  const open: OwnedOpenRevision | null = submission?.openRevision
    ?? (openFromRevisions ? {
      id: openFromRevisions.id,
      status: openFromRevisions.status,
      revisionNumber: openFromRevisions.revisionNumber,
      createdAt: openFromRevisions.createdAt,
      updatedAt: openFromRevisions.updatedAt,
      reviewerNote: openFromRevisions.reviewerNote,
    } : null);
  if (open) maxRevision = Math.max(maxRevision, open.revisionNumber);
  const nextRevisionNumber = maxRevision + 1;
  if (open) {
    return {
      canSubmitRevision: false,
      open,
      nextRevisionNumber,
      reason: `Revision v${open.revisionNumber} is awaiting review (${revisionStatusLabel(open.status)}). You can keep editing this local copy, but submit a new revision after the reviewer decides.`,
    };
  }
  return { canSubmitRevision: true, open: null, nextRevisionNumber, reason: null };
}

/**
 * Base content when opening Edit from My submissions:
 * 1. the open revision (so an in-progress proposal is what you see; submitting is locked),
 * 2. the newest revision when it was returned for changes or declined (continue from the
 *    proposal the reviewer already commented on),
 * 3. otherwise the live submission content.
 */
export function pickRevisionBase(detail: OwnedSubmissionDetailResponse): RevisionEditBase {
  const revisions = sortRevisionsNewestFirst(detail.revisions ?? []);
  const open = detail.submission.openRevision;
  const openRev = (open ? revisions.find((rev) => rev.id === open.id) : null)
    ?? revisions.find((rev) => isOpenRevisionStatus(rev.status))
    ?? null;
  if (openRev && openRev.build) {
    return { kind: 'open', build: openRev.build, source: openRev, revision: openRev };
  }
  const latest = revisions[0] ?? null;
  if (latest && (latest.status === 'needs_changes' || latest.status === 'declined') && latest.build) {
    return { kind: latest.status, build: latest.build, source: latest, revision: latest };
  }
  return { kind: 'live', build: detail.submission.build, source: detail.submission, revision: null };
}

function textFrom(source: { extras: Record<string, unknown>; meta: Record<string, unknown> }, key: string): string {
  const fromExtras = source.extras[key];
  if (typeof fromExtras === 'string' && fromExtras.trim()) return fromExtras.trim();
  const fromMeta = source.meta[key];
  if (typeof fromMeta === 'string' && fromMeta.trim()) return fromMeta.trim();
  return '';
}

function numberFrom(source: { extras: Record<string, unknown>; meta: Record<string, unknown> }, keys: string[]): number | null {
  for (const key of keys) {
    for (const bag of [source.extras, source.meta]) {
      const raw = bag[key];
      if (typeof raw === 'number' && Number.isFinite(raw)) return Math.trunc(raw);
      if (typeof raw === 'string' && raw.trim() && Number.isFinite(Number(raw.trim()))) return Math.trunc(Number(raw.trim()));
    }
  }
  return null;
}

/** Maps a live submission or revision payload onto the Submit form's draft metadata state. */
export function metaStateFromSubmissionSource(source: {
  title?: unknown; credit?: unknown; era?: unknown; summary?: unknown; strategy?: unknown;
  tags?: unknown; extras?: unknown; meta?: unknown;
}): SubmissionMetaState {
  const { build: _build, ...base } = emptySubmissionDraft();
  const extras = isRecord(source.extras) ? source.extras : {};
  const meta = isRecord(source.meta) ? source.meta : {};
  const bag = { extras, meta };
  const title = nonEmptyString(source.title) ?? textFrom(bag, 'title');
  const credit = nonEmptyString(source.credit) ?? textFrom(bag, 'credit');
  const eraRaw = nonEmptyString(source.era) ?? textFrom(bag, 'era') ?? textFrom(bag, 'stage');
  const stage: SubmissionStage | '' = isSubmissionStage(eraRaw) ? eraRaw : (isSubmissionStage(textFrom(bag, 'stage')) ? textFrom(bag, 'stage') as SubmissionStage : '');
  const summary = nonEmptyString(source.summary) ?? textFrom(bag, 'summary');
  const strategy = nonEmptyString(source.strategy) ?? textFrom(bag, 'strategy');
  const rawTags = Array.isArray(source.tags)
    ? source.tags
    : Array.isArray(extras.tags)
      ? extras.tags
      : Array.isArray(meta.tags)
        ? meta.tags
        : [];
  const tags = rawTags.filter(isSubmissionTag).slice(0, SUBMISSION_LIMITS.tagsMax);
  const rdNum = numberFrom(bag, ['realmDepth', 'rd']);
  const rawWarnings = Array.isArray(extras.contentWarnings)
    ? extras.contentWarnings
    : Array.isArray(meta.contentWarnings)
      ? meta.contentWarnings
      : [];
  const contentWarnings = rawWarnings
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, SUBMISSION_LIMITS.contentWarningsMax);
  const experimental = extras.experimental === true || meta.experimental === true;
  const out: SubmissionMetaState = {
    ...base,
    title: title.slice(0, SUBMISSION_LIMITS.titleMax),
    credit: credit.slice(0, SUBMISSION_LIMITS.creditMax),
    stage,
    rd: rdNum != null ? String(rdNum) : '',
    tags,
    summary: summary.slice(0, SUBMISSION_LIMITS.summaryMax),
    strategy: strategy.slice(0, SUBMISSION_LIMITS.strategyMax),
    contentWarnings,
    experimental,
    plannerUrl: textFrom(bag, 'plannerUrl'),
    sourceUrl: textFrom(bag, 'sourceUrl'),
  };
  for (const key of REVISION_EXTRA_TEXT_KEYS) out[key] = textFrom(bag, key);
  return out;
}

function cleanLine(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
}

function utf8Bytes(value: unknown): number {
  try {
    return new TextEncoder().encode(JSON.stringify(value)).length;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

/** Builds the exact Worker revision body from the Submit form draft (clears removed extras with null). */
export function buildRevisionPayload(args: {
  meta: RevisionDraftFields;
  build: Build;
  evidence?: unknown;
  turnstileToken?: string | null;
}): { payload: RevisionPayload; sizeError: string | null } {
  const { meta } = args;
  const extras: Record<string, unknown> = {};
  for (const key of REVISION_EXTRA_TEXT_KEYS) {
    const text = cleanLine(meta[key]);
    extras[key] = text || null;
  }
  const warnings = Array.isArray(meta.contentWarnings)
    ? meta.contentWarnings.map((line) => cleanLine(line)).filter(Boolean)
    : [];
  extras.contentWarnings = warnings.length > 0 ? warnings : null;
  const rd = normalizeRd(meta.rd).value;
  extras.realmDepth = rd ?? null;
  extras.experimental = meta.experimental === true;
  extras.plannerUrl = cleanLine(meta.plannerUrl) || null;
  extras.sourceUrl = cleanLine(meta.sourceUrl) || null;
  const payload: RevisionPayload = {
    build: args.build,
    title: cleanLine(meta.title),
    credit: cleanLine(meta.credit),
    era: isSubmissionStage(meta.stage) ? meta.stage : '',
    summary: cleanLine(meta.summary),
    strategy: cleanLine(meta.strategy),
    tags: Array.isArray(meta.tags) ? meta.tags.filter(isSubmissionTag).slice(0, SUBMISSION_LIMITS.tagsMax) : [],
    extras,
    turnstileToken: typeof args.turnstileToken === 'string' ? args.turnstileToken : '',
  };
  if (args.evidence === null) {
    payload.evidence = null;
  } else if (isRecord(args.evidence) && utf8Bytes(args.evidence) <= REVISION_LIMITS.evidenceMaxBytes) {
    payload.evidence = args.evidence;
  }
  return { payload, sizeError: checkRevisionPayloadSize(payload) };
}

/** Client-side size precheck matching the Worker limits (128 KiB build, 176 KiB body). */
export function checkRevisionPayloadSize(payload: { build: unknown }): string | null {
  const buildBytes = utf8Bytes(payload.build);
  if (Number.isFinite(buildBytes) && buildBytes > REVISION_LIMITS.buildMaxBytes) {
    return `This build is too large to submit as a revision (${buildBytes} bytes; limit ${REVISION_LIMITS.buildMaxBytes}). Shorten notes or macros.`;
  }
  const bodyBytes = utf8Bytes(payload);
  if (Number.isFinite(bodyBytes) && bodyBytes > REVISION_LIMITS.bodyMaxBytes) {
    return `This revision is too large to submit (${bodyBytes} bytes; limit ${REVISION_LIMITS.bodyMaxBytes}). Shorten notes or macro commentary.`;
  }
  return null;
}

/** Human-readable copy for a failed revision API call. Never includes tokens. */
export function describeRevisionError(failure: RevisionApiFailure, context: 'load' | 'revision' | 'list' = 'revision'): string {
  if (failure.disabled) return 'The cloud backend is not configured on this build.';
  const code = (failure.error || '').trim().toLowerCase();
  switch (code) {
    case 'network_error':
      return 'Network unavailable — check your connection and retry.';
    case 'timeout':
      return 'The request timed out — check your connection and retry.';
    case 'not_signed_in':
    case 'invalid_session':
    case 'unauthorized':
    case 'account_disabled':
      return 'Your session expired — sign in again to continue.';
    case 'rate_limited': {
      const wait = failure.retryAfter ? ` Try again in ${Math.ceil(failure.retryAfter)}s.` : ' Wait a moment and retry.';
      return `Too many revision requests.${wait}`;
    }
    case 'open_revision_exists':
      return failure.openRevision
        ? `Revision v${failure.openRevision.revisionNumber} is already awaiting review. Submit a new revision after the reviewer decides.`
        : 'A revision is already awaiting review for this submission.';
    case 'revision_conflict':
      return 'A concurrent revision was created. Reload and try again.';
    case 'turnstile_failed':
    case 'turnstile_required':
      return 'Verification failed — retry.';
    case 'turnstile_unavailable':
      return 'Verification is temporarily unavailable — retry in a moment.';
    case 'content_rejected':
    case 'content_policy':
      return 'The revision did not pass content checks — review the text and retry.';
    case 'payload_too_large':
    case 'build_too_large':
      return 'This revision is too large to submit (128 KB build / 176 KB request limit).';
    case 'invalid_revision':
    case 'invalid_json':
    case 'invalid_request': {
      const first = failure.fieldErrors ? Object.values(failure.fieldErrors)[0] : '';
      return first || failure.message || 'Some fields need attention — check Describe and retry.';
    }
    case 'submission_not_found':
      return 'This submission was not found in your account. Refresh My submissions.';
    case 'database_unavailable':
    case 'upstream_unavailable':
    case 'http_502':
    case 'http_503':
    case 'http_504':
      return 'Submissions are temporarily unavailable — retry in a moment.';
    default:
      if (failure.network) return 'Network unavailable — check your connection and retry.';
      if (context === 'load') return failure.message || 'Could not load your submission. Retry in a moment.';
      return failure.message || `Request failed (${failure.error || 'unknown'}).`;
  }
}

// ---------------------------------------------------------------------------
// Local edit links (submission id -> local cloned build id)
// ---------------------------------------------------------------------------

export interface EditLinkStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultLinkStorage(): EditLinkStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // ignore
  }
  return null;
}

function normalizeEditLink(raw: unknown): SubmissionEditLink | null {
  if (!isRecord(raw)) return null;
  const submissionId = nonEmptyString(raw.submissionId);
  const buildId = nonEmptyString(raw.buildId);
  if (!submissionId || !buildId) return null;
  return {
    submissionId,
    buildId,
    title: stringOr(raw.title),
    linkedAt: stringOr(raw.linkedAt),
  };
}

export function loadSubmissionEditLinks(storage: EditLinkStorage | null = defaultLinkStorage()): Record<string, SubmissionEditLink> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(SUBMISSION_EDIT_LINKS_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return {};
    const out: Record<string, SubmissionEditLink> = {};
    for (const [key, value] of Object.entries(parsed)) {
      const link = normalizeEditLink(value);
      if (link && link.submissionId === key) out[key] = link;
    }
    return out;
  } catch {
    return {};
  }
}

export function getSubmissionEditLink(
  submissionId: string,
  storage: EditLinkStorage | null = defaultLinkStorage(),
): SubmissionEditLink | null {
  const key = typeof submissionId === 'string' ? submissionId.trim() : '';
  if (!key) return null;
  return loadSubmissionEditLinks(storage)[key] ?? null;
}

export function saveSubmissionEditLink(
  link: { submissionId: string; buildId: string; title?: string; linkedAt?: string },
  storage: EditLinkStorage | null = defaultLinkStorage(),
): SubmissionEditLink | null {
  const clean = normalizeEditLink({
    submissionId: typeof link.submissionId === 'string' ? link.submissionId.trim() : '',
    buildId: typeof link.buildId === 'string' ? link.buildId.trim() : '',
    title: typeof link.title === 'string' ? link.title : '',
    linkedAt: typeof link.linkedAt === 'string' && link.linkedAt ? link.linkedAt : new Date().toISOString(),
  });
  if (!clean || !storage) return null;
  try {
    const all = loadSubmissionEditLinks(storage);
    all[clean.submissionId] = clean;
    storage.setItem(SUBMISSION_EDIT_LINKS_KEY, JSON.stringify(all));
    return clean;
  } catch {
    return null;
  }
}
