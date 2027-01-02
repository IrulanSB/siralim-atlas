/**
 * Browser client + pure helpers for the in-app Owner console (route #/owner).
 *
 * The admin token is supplied at runtime, sent as `Authorization: Bearer` to the admin
 * endpoints, and stored only when "Remember on this browser" is chosen.
 */
import {
  isVideoCategory, isYouTubePlaylistId, normalizeVideoSeries, parseVideoSeriesList, parseYouTubeId,
  parseYouTubePlaylistId,
  type AdminVideo, type CommunityVideoSeries,
} from '../../lib/videos';

export const OWNER_TOKEN_LOCAL_KEY = 'siralim-atlas.owner.token.v1';
export const OWNER_TOKEN_SESSION_KEY = 'siralim-atlas.owner.token.session.v1';
export const OWNER_TOKEN_MAX_LENGTH = 512;
/** Session-only by default: checking "Remember on this browser" opts into localStorage. */
export const OWNER_REMEMBER_DEFAULT = false;
export const OWNER_DEFAULT_TIMEOUT_MS = 15_000;

export type OwnerStatusTabKey = 'review' | 'approved' | 'declined' | 'needs_changes' | 'all';
export const OWNER_QUEUE_TABS: readonly { key: OwnerStatusTabKey; label: string }[] = [
  { key: 'review', label: 'In review' },
  { key: 'approved', label: 'Approved' },
  { key: 'declined', label: 'Declined' },
  { key: 'needs_changes', label: 'Needs changes' },
  { key: 'all', label: 'All' },
];

export const OWNER_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  in_review: 'In review',
  approved: 'Approved',
  needs_changes: 'Needs changes',
  declined: 'Declined',
  superseded: 'Superseded',
};

export function ownerStatusLabel(status: unknown): string {
  const key = typeof status === 'string' ? status.trim().toLowerCase() : '';
  return OWNER_STATUS_LABELS[key] ?? (key || 'Unknown');
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface OwnerTokenStorages {
  local?: StorageLike | null;
  session?: StorageLike | null;
}

export interface StoredOwnerToken {
  token: string;
  remember: boolean;
}

function defaultLocalStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch {
    // hardened/private contexts can throw
  }
  return null;
}

function defaultSessionStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) return window.sessionStorage;
  } catch {
    // ignore
  }
  return null;
}

function resolveStorages(storages: OwnerTokenStorages = {}): { local: StorageLike | null; session: StorageLike | null } {
  return {
    local: storages.local === undefined ? defaultLocalStorage() : storages.local,
    session: storages.session === undefined ? defaultSessionStorage() : storages.session,
  };
}

/** Trims and validates a typed token; returns null for empty/too-long/control-character input. */
export function normalizeOwnerToken(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > OWNER_TOKEN_MAX_LENGTH) return null;
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return null;
  return trimmed;
}

/** Reads the stored owner token (session-only first, then remembered localStorage). Never throws. */
export function readStoredOwnerToken(storages: OwnerTokenStorages = {}): StoredOwnerToken | null {
  const { local, session } = resolveStorages(storages);
  try {
    const sessionToken = session ? normalizeOwnerToken(session.getItem(OWNER_TOKEN_SESSION_KEY)) : null;
    if (sessionToken) return { token: sessionToken, remember: false };
  } catch {
    // ignore
  }
  try {
    const localToken = local ? normalizeOwnerToken(local.getItem(OWNER_TOKEN_LOCAL_KEY)) : null;
    if (localToken) return { token: localToken, remember: true };
  } catch {
    // ignore
  }
  return null;
}

/** Stores the token either in localStorage (remember) or sessionStorage (session-only). */
export function storeOwnerToken(
  rawToken: string,
  remember: boolean,
  storages: OwnerTokenStorages = {},
): boolean {
  const token = normalizeOwnerToken(rawToken);
  if (!token) return false;
  const { local, session } = resolveStorages(storages);
  try {
    if (remember) {
      if (!local) return false;
      local.setItem(OWNER_TOKEN_LOCAL_KEY, token);
      try { session?.removeItem(OWNER_TOKEN_SESSION_KEY); } catch { /* ignore */ }
      return true;
    }
    if (!session) return false;
    session.setItem(OWNER_TOKEN_SESSION_KEY, token);
    try { local?.removeItem(OWNER_TOKEN_LOCAL_KEY); } catch { /* ignore */ }
    return true;
  } catch {
    return false;
  }
}

/** Removes the owner token from both storages (Lock / Forget). Never throws. */
export function clearStoredOwnerToken(storages: OwnerTokenStorages = {}): void {
  const { local, session } = resolveStorages(storages);
  try { local?.removeItem(OWNER_TOKEN_LOCAL_KEY); } catch { /* ignore */ }
  try { session?.removeItem(OWNER_TOKEN_SESSION_KEY); } catch { /* ignore */ }
}

// ---------------------------------------------------------------------------
// API types + request helper
// ---------------------------------------------------------------------------

export interface OwnerAdminCounts {
  pending: number;
  in_review: number;
  review: number;
  approved: number;
  needs_changes: number;
  declined: number;
  held: number;
  all: number;
}

export interface OwnerVoteSummary {
  up: number;
  down: number;
  heart?: number;
  laugh?: number;
  hooray?: number;
  confused?: number;
  rocket?: number;
  eyes?: number;
  total: number;
  net: number;
  capturedAt?: string;
  stale?: boolean;
}

export interface OwnerPreviewSlot {
  creatureId: string | null;
  fusionId: string | null;
}

export interface OwnerPreview {
  title?: string;
  name?: string;
  credit?: string;
  author?: string;
  stage?: string | null;
  summary?: string;
  description?: string;
  strategy?: string;
  tags?: string[];
  rd?: number | null;
  testedRd?: number | null;
  specName?: string | null;
  specializationId?: string | null;
  experimental?: boolean;
  party?: OwnerPreviewSlot[];
  partyCount?: number;
  commentary?: Record<string, unknown>;
}

export interface OwnerSubmissionSummary {
  id: string;
  status: string;
  held?: boolean;
  filterReasonCodes?: string[];
  title?: string;
  credit?: string;
  era?: string;
  summary?: string;
  strategy?: string;
  tags?: string[];
  meta?: Record<string, unknown>;
  preview?: OwnerPreview | null;
  reviewerNote?: string | null;
  reviewer?: string | null;
  slug?: string | null;
  supersedes?: string | null;
  revisionNumber?: number;
  revisionHistory?: unknown[];
  evidence?: unknown;
  votes?: OwnerVoteSummary;
  createdAt?: string;
  updatedAt?: string;
  reviewedAt?: string | null;
  approvedAt?: string | null;
  buildHash?: string;
  build?: unknown;
  extras?: Record<string, unknown>;
}

export interface OwnerQueueResponse {
  ok: true;
  status: string;
  generatedAt: string;
  counts: OwnerAdminCounts;
  submissions: OwnerSubmissionSummary[];
}

export interface OwnerStatsResponse {
  ok: true;
  generatedAt: string;
  counts: OwnerAdminCounts;
  votes?: number;
  reactions?: number;
  kvAvailable?: boolean;
}

export interface OwnerSubmissionResponse {
  ok: true;
  submission: OwnerSubmissionSummary;
  published?: boolean;
}

export interface OwnerMergeResponse {
  ok: true;
  merged: { sourceId: string; targetId: string };
  target?: OwnerSubmissionSummary;
  submission?: OwnerSubmissionSummary;
}

export interface OwnerRebuildResponse {
  ok: true;
  rebuilt?: string[];
  kvWrites?: number;
  counts?: OwnerAdminCounts;
  sizes?: { pending?: number; approved?: number };
}

export type OwnerApiResult<T> =
  | { ok: true; data: T }
  | {
    ok: false;
    status: number;
    error: string;
    message: string;
    fieldErrors?: Record<string, string>;
    retryAfter?: number;
  };

export interface OwnerRequestOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  /** Fallback 404 message when the server does not return one. */
  notFoundMessage?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function sanitizeText(value: unknown, maxLength = 300): string {
  if (typeof value !== 'string') return '';
  const cleaned = value
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.length > maxLength ? `${cleaned.slice(0, maxLength - 1)}…` : cleaned;
}

function sanitizeCode(value: unknown): string {
  return typeof value === 'string' && /^[a-z0-9_.-]{1,64}$/i.test(value) ? value : 'request_failed';
}

function redactToken(text: string, token: string): string {
  if (!text || !token) return text;
  return text.split(token).join('[redacted]');
}

function resolveFetch(options: OwnerRequestOptions): typeof fetch | null {
  if (options.fetchImpl) return options.fetchImpl;
  try {
    if (typeof fetch === 'function') return fetch.bind(globalThis);
  } catch {
    // ignore
  }
  return null;
}

function friendlyErrorMessage(status: number, code: string, serverMessage: string, notFoundMessage?: string): string {
  if (status === 401) return 'Token not accepted. Try again.';
  if (status === 429) {
    return serverMessage || 'Too many attempts. Try again later.';
  }
  if (code === 'admin_unavailable') return 'Owner access is not enabled.';
  if (status === 503) return 'Service unavailable. Try again shortly.';
  if (status === 404) return serverMessage || notFoundMessage || 'Submission not found.';
  if (serverMessage) return serverMessage;
  return `Request failed (HTTP ${status}).`;
}

/** Core JSON request to the iru-api admin endpoints. Never includes the token in error text. */
export async function ownerApiRequest<T>(
  apiBaseUrl: string,
  token: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  path: string,
  body: unknown,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<T>> {
  const base = typeof apiBaseUrl === 'string' ? apiBaseUrl.trim().replace(/\/+$/, '') : '';
  const cleanToken = normalizeOwnerToken(token);
  if (!base) {
    return { ok: false, status: 0, error: 'backend_disabled', message: 'Owner tools are unavailable on this build.' };
  }
  if (!cleanToken) {
    return { ok: false, status: 0, error: 'token_missing', message: 'Enter the admin token.' };
  }
  const fetchImpl = resolveFetch(options);
  if (!fetchImpl) {
    return { ok: false, status: 0, error: 'network_error', message: 'Network requests are unavailable in this browser.' };
  }
  const url = `${base}${path}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: `Bearer ${cleanToken}`,
  };
  const init: RequestInit = { method, headers, cache: 'no-store' };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const timeoutMs = typeof options.timeoutMs === 'number' && options.timeoutMs > 0
    ? options.timeoutMs
    : OWNER_DEFAULT_TIMEOUT_MS;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let response: Response;
  try {
    if (controller) {
      init.signal = controller.signal;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          try { controller.abort(); } catch { /* ignore */ }
          reject(new Error('timeout'));
        }, timeoutMs);
      });
      response = await Promise.race([fetchImpl(url, init), timeoutPromise]);
    } else {
      response = await fetchImpl(url, init);
    }
  } catch {
    return {
      ok: false,
      status: 0,
      error: 'network_error',
      message: 'Could not reach the server. Check your connection and try again.',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }

  let raw = '';
  try {
    raw = await response.text();
  } catch {
    raw = '';
  }
  let parsed: unknown = null;
  if (raw.trim()) {
    try { parsed = JSON.parse(raw); } catch { parsed = null; }
  }
  const data = asRecord(parsed);
  if (!response.ok || (data && data.ok === false)) {
    const code = sanitizeCode(data?.error);
    const retryHeader = Number(response.headers?.get?.('retry-after') ?? '');
    const retryBody = typeof data?.retryAfter === 'number' && Number.isFinite(data.retryAfter)
      ? data.retryAfter
      : null;
    const retryAfter = Number.isFinite(retryHeader) && retryHeader > 0 ? Math.ceil(retryHeader) : retryBody ?? undefined;
    let fieldErrors: Record<string, string> | undefined;
    const rawFields = asRecord(data?.fieldErrors);
    if (rawFields) {
      fieldErrors = {};
      for (const [key, value] of Object.entries(rawFields).slice(0, 20)) {
        if (typeof value === 'string') {
          fieldErrors[sanitizeCode(key)] = sanitizeText(redactToken(value, cleanToken), 200);
        }
      }
    }
    const serverMessage = sanitizeText(redactToken(typeof data?.message === 'string' ? data.message : '', cleanToken));
    const status = response.status;
    const message = friendlyErrorMessage(status, code, serverMessage, options.notFoundMessage);
    return {
      ok: false,
      status,
      error: code,
      message: status === 429 && retryAfter && !/try again in/i.test(message)
        ? `${message} Try again in ${retryAfter}s.`
        : message,
      ...(fieldErrors && Object.keys(fieldErrors).length > 0 ? { fieldErrors } : {}),
      ...(retryAfter !== undefined ? { retryAfter } : {}),
    };
  }
  if (!data) {
    return {
      ok: false,
      status: response.status,
      error: 'invalid_response',
      message: 'Unexpected response from the server.',
    };
  }
  return { ok: true, data: data as unknown as T };
}

export function fetchOwnerStats(
  apiBaseUrl: string,
  token: string,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<OwnerStatsResponse>> {
  return ownerApiRequest<OwnerStatsResponse>(apiBaseUrl, token, 'GET', '/v1/admin/stats', undefined, options);
}

export function fetchOwnerQueue(
  apiBaseUrl: string,
  token: string,
  status: OwnerStatusTabKey = 'review',
  query: { limit?: number; offset?: number } = {},
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<OwnerQueueResponse>> {
  const params = new URLSearchParams();
  params.set('status', status);
  if (typeof query.limit === 'number' && Number.isFinite(query.limit)) params.set('limit', String(Math.floor(query.limit)));
  if (typeof query.offset === 'number' && Number.isFinite(query.offset) && query.offset > 0) {
    params.set('offset', String(Math.floor(query.offset)));
  }
  return ownerApiRequest<OwnerQueueResponse>(
    apiBaseUrl,
    token,
    'GET',
    `/v1/admin/queue?${params.toString()}`,
    undefined,
    options,
  );
}

export function fetchOwnerSubmission(
  apiBaseUrl: string,
  token: string,
  id: string,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<OwnerSubmissionResponse>> {
  const key = typeof id === 'string' ? id.trim() : '';
  if (!key) return Promise.resolve({ ok: false, status: 0, error: 'invalid_id', message: 'Submission id is missing.' });
  return ownerApiRequest<OwnerSubmissionResponse>(
    apiBaseUrl,
    token,
    'GET',
    `/v1/admin/submissions/${encodeURIComponent(key)}`,
    undefined,
    options,
  );
}

export function patchOwnerSubmission(
  apiBaseUrl: string,
  token: string,
  id: string,
  patch: Record<string, unknown>,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<OwnerSubmissionResponse>> {
  const key = typeof id === 'string' ? id.trim() : '';
  if (!key) return Promise.resolve({ ok: false, status: 0, error: 'invalid_id', message: 'Submission id is missing.' });
  return ownerApiRequest<OwnerSubmissionResponse>(
    apiBaseUrl,
    token,
    'PATCH',
    `/v1/admin/submissions/${encodeURIComponent(key)}`,
    patch,
    options,
  );
}

export function deleteOwnerSubmission(
  apiBaseUrl: string,
  token: string,
  id: string,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<{ ok: true; deleted: boolean; id: string }>> {
  const key = typeof id === 'string' ? id.trim() : '';
  if (!key) return Promise.resolve({ ok: false, status: 0, error: 'invalid_id', message: 'Submission id is missing.' });
  return ownerApiRequest(
    apiBaseUrl,
    token,
    'DELETE',
    `/v1/admin/submissions/${encodeURIComponent(key)}`,
    undefined,
    options,
  );
}

export function mergeOwnerSubmission(
  apiBaseUrl: string,
  token: string,
  id: string,
  targetId: string,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<OwnerMergeResponse>> {
  const key = typeof id === 'string' ? id.trim() : '';
  const target = typeof targetId === 'string' ? targetId.trim() : '';
  if (!key || !target) {
    return Promise.resolve({ ok: false, status: 0, error: 'invalid_merge', message: 'Enter the target submission id or slug to keep.' });
  }
  return ownerApiRequest<OwnerMergeResponse>(
    apiBaseUrl,
    token,
    'POST',
    `/v1/admin/submissions/${encodeURIComponent(key)}/merge`,
    { targetId: target },
    options,
  );
}

export function rebuildOwnerCache(
  apiBaseUrl: string,
  token: string,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<OwnerRebuildResponse>> {
  return ownerApiRequest<OwnerRebuildResponse>(apiBaseUrl, token, 'POST', '/v1/admin/rebuild-cache', {}, options);
}

/** Count for an owner queue tab from the backend counts object. */
export function ownerTabCount(counts: Partial<OwnerAdminCounts> | null | undefined, tab: OwnerStatusTabKey): number {
  if (!counts) return 0;
  const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);
  if (tab === 'review') {
    if (typeof counts.review === 'number' && Number.isFinite(counts.review)) return num(counts.review);
    return num(counts.pending) + num(counts.in_review);
  }
  if (tab === 'all') return num(counts.all);
  if (tab === 'approved') return num(counts.approved);
  if (tab === 'declined') return num(counts.declined);
  return num(counts.needs_changes);
}

// ---------------------------------------------------------------------------
// Input validation (mirrors the Worker's PATCH validation)
// ---------------------------------------------------------------------------

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const NOTE_FORBIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export const OWNER_LIMITS = {
  title: 70,
  slug: 80,
  note: 1000,
  reviewer: 80,
  id: 120,
} as const;

/** Client-side slug preview matching the Worker's server-side generator. */
export function suggestOwnerSlug(title: string): string {
  const ascii = (title || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x00-\x7F]/g, '');
  let slug = ascii
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '');
  if (slug.length > 64) slug = slug.slice(0, 64).replace(/-+$/g, '');
  return slug || 'shared-build';
}

export function validateOwnerSlug(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return { ok: false, error: 'Slug is required.' };
  if (text.length > OWNER_LIMITS.slug || !SLUG_PATTERN.test(text)) {
    return { ok: false, error: 'Use lowercase letters, digits and single hyphens (max 80 characters).' };
  }
  return { ok: true, value: text };
}

export function validateOwnerTitle(
  raw: unknown,
  { required = true }: { required?: boolean } = {},
): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') return { ok: false, error: 'Title must be text.' };
  const text = raw.trim();
  if (!text) return required ? { ok: false, error: 'Title is required.' } : { ok: true, value: '' };
  if ([...text].length > OWNER_LIMITS.title) {
    return { ok: false, error: `Title must be at most ${OWNER_LIMITS.title} characters.` };
  }
  if (/[\r\n]/.test(text)) return { ok: false, error: 'Title must be a single line.' };
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) {
    return { ok: false, error: 'Title contains unsupported control characters.' };
  }
  return { ok: true, value: text };
}

export function validateOwnerNote(
  raw: unknown,
  { required = false }: { required?: boolean } = {},
): { ok: true; value: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null) {
    return required ? { ok: false, error: 'A reviewer note is required.' } : { ok: true, value: '' };
  }
  if (typeof raw !== 'string') return { ok: false, error: 'Reviewer note must be text.' };
  const text = raw.trim();
  if (!text) return required ? { ok: false, error: 'A reviewer note is required.' } : { ok: true, value: '' };
  if ([...text].length > OWNER_LIMITS.note) {
    return { ok: false, error: `Reviewer note must be at most ${OWNER_LIMITS.note} characters.` };
  }
  if (NOTE_FORBIDDEN.test(text)) {
    return { ok: false, error: 'Reviewer note contains unsupported control characters.' };
  }
  return { ok: true, value: text };
}

export function validateOwnerReviewer(raw: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, value: '' };
  if (typeof raw !== 'string') return { ok: false, error: 'Reviewer name must be text.' };
  const text = raw.trim();
  if (!text) return { ok: true, value: '' };
  if ([...text].length > OWNER_LIMITS.reviewer || /[\r\n]/.test(text)) {
    return { ok: false, error: `Reviewer name must be a single line of at most ${OWNER_LIMITS.reviewer} characters.` };
  }
  if (NOTE_FORBIDDEN.test(text)) return { ok: false, error: 'Reviewer name contains unsupported control characters.' };
  return { ok: true, value: text };
}

export interface OwnerApproveInput {
  originalTitle?: string;
  title?: string;
  slug?: string;
  note?: string;
  reviewer?: string;
}

/** Builds a validated PATCH body for Approve & publish (optional title/slug tweak + note/reviewer). */
export function buildOwnerApprovePatch(
  input: OwnerApproveInput,
): { ok: true; patch: Record<string, unknown>; suggestedSlug: string } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const patch: Record<string, unknown> = { status: 'approved' };
  const titleResult = validateOwnerTitle(input.title ?? '', { required: false });
  let effectiveTitle = typeof input.originalTitle === 'string' ? input.originalTitle.trim() : '';
  if (!titleResult.ok) {
    errors.title = titleResult.error;
  } else if (titleResult.value) {
    effectiveTitle = titleResult.value;
    if (typeof input.originalTitle !== 'string' || titleResult.value !== input.originalTitle.trim()) {
      patch.title = titleResult.value;
    }
  }
  const slugText = typeof input.slug === 'string' ? input.slug.trim() : '';
  if (slugText) {
    const slugResult = validateOwnerSlug(slugText);
    if (!slugResult.ok) errors.slug = slugResult.error;
    else patch.slug = slugResult.value;
  }
  const noteResult = validateOwnerNote(input.note, { required: false });
  if (!noteResult.ok) errors.note = noteResult.error;
  else if (noteResult.value) patch.reviewer_note = noteResult.value;
  const reviewerResult = validateOwnerReviewer(input.reviewer);
  if (!reviewerResult.ok) errors.reviewer = reviewerResult.error;
  else if (reviewerResult.value) patch.reviewer = reviewerResult.value;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, patch, suggestedSlug: suggestOwnerSlug(effectiveTitle || 'shared-build') };
}

/** Builds a validated PATCH body for Decline or Needs changes (reviewer note required). */
export function buildOwnerReviewNotePatch(
  status: 'declined' | 'needs_changes',
  input: { note?: string; reviewer?: string },
): { ok: true; patch: Record<string, unknown> } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const patch: Record<string, unknown> = { status };
  const noteResult = validateOwnerNote(input.note, { required: true });
  if (!noteResult.ok) errors.note = noteResult.error;
  else patch.reviewer_note = noteResult.value;
  const reviewerResult = validateOwnerReviewer(input.reviewer);
  if (!reviewerResult.ok) errors.reviewer = reviewerResult.error;
  else if (reviewerResult.value) patch.reviewer = reviewerResult.value;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, patch };
}

export function isValidOwnerSubmissionId(raw: unknown): raw is string {
  return typeof raw === 'string'
    && raw.length >= 1
    && raw.length <= OWNER_LIMITS.id
    && /^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(raw);
}

// ---------------------------------------------------------------------------
// Workstream D Phase 2: admin revision review (pending edits)
// ---------------------------------------------------------------------------

export type OwnerRevisionDecision = 'approved' | 'needs_changes' | 'declined';

export interface OwnerRevisionCounts {
  pending: number;
  in_review: number;
  review: number;
  approved: number;
  needs_changes: number;
  declined: number;
  superseded: number;
  held: number;
  all: number;
}

export interface OwnerRevisionSummary {
  id: string;
  submissionId: string;
  revisionNumber: number;
  status: string;
  held?: boolean;
  filterReasonCodes?: string[];
  buildHash?: string;
  title?: string;
  credit?: string;
  era?: string;
  summary?: string;
  strategy?: string;
  tags?: string[];
  extras?: Record<string, unknown>;
  meta?: Record<string, unknown>;
  preview?: OwnerPreview | null;
  reviewerNote?: string | null;
  reviewer?: string | null;
  reviewedAt?: string | null;
  approvedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  createdByUserId?: string;
  /** Optional owner display fields when the backend supplies them. */
  ownerUsername?: string;
  /** Full revision content (detail endpoint only). */
  build?: unknown;
  evidence?: unknown;
  submission?: OwnerSubmissionSummary | null;
}

export interface OwnerRevisionQueueResponse {
  ok: true;
  generatedAt: string;
  counts: OwnerRevisionCounts;
  revisions: OwnerRevisionSummary[];
  count: number;
  limit: number;
  offset: number;
}

export interface OwnerRevisionDetailResponse {
  ok: true;
  generatedAt: string;
  revision: OwnerRevisionSummary;
  submission: OwnerSubmissionSummary;
  revisionHistory: unknown[];
  revisions: OwnerRevisionSummary[];
}

export interface OwnerRevisionPatchResponse {
  ok: true;
  published: boolean;
  revision: OwnerRevisionSummary;
  submission?: OwnerSubmissionSummary;
}

export function isOpenOwnerRevisionStatus(status: unknown): boolean {
  const key = typeof status === 'string' ? status.trim().toLowerCase() : '';
  return key === 'pending' || key === 'in_review';
}

export function ownerRevisionOpenCount(counts: Partial<OwnerRevisionCounts> | null | undefined): number {
  if (!counts) return 0;
  const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);
  if (typeof counts.review === 'number' && Number.isFinite(counts.review)) return num(counts.review);
  return num(counts.pending) + num(counts.in_review);
}

/** Owner username when the payload provides one (newer backend/admin detail); otherwise ''. */
export function ownerRevisionOwnerLabel(rev: Partial<OwnerRevisionSummary> | null | undefined): string {
  if (!rev || typeof rev !== 'object') return '';
  const record = rev as Record<string, unknown>;
  const candidates: unknown[] = [
    record.ownerUsername,
    record.owner_username,
    record.ownerName,
    record.username,
  ];
  const submission = record.submission && typeof record.submission === 'object'
    ? (record.submission as Record<string, unknown>)
    : null;
  if (submission) {
    candidates.push(submission.ownerUsername, submission.owner_username, submission.ownerName);
  }
  for (const value of candidates) {
    if (typeof value === 'string' && value.trim()) return value.trim();
  }
  return '';
}

/** Keeps the selected revision id when it is still in the queue, otherwise picks the first row. */
export function nextOwnerRevisionSelection(
  rows: readonly Pick<OwnerRevisionSummary, 'id'>[],
  previousId: string | null,
): string | null {
  if (previousId && rows.some((row) => row.id === previousId)) return previousId;
  return rows.length > 0 ? rows[0].id : null;
}

export function fetchOwnerRevisionQueue(
  apiBaseUrl: string,
  token: string,
  query: { limit?: number; offset?: number } = {},
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<OwnerRevisionQueueResponse>> {
  const params = new URLSearchParams();
  if (typeof query.limit === 'number' && Number.isFinite(query.limit) && query.limit > 0) {
    params.set('limit', String(Math.min(200, Math.floor(query.limit))));
  }
  if (typeof query.offset === 'number' && Number.isFinite(query.offset) && query.offset > 0) {
    params.set('offset', String(Math.floor(query.offset)));
  }
  const suffix = params.toString();
  return ownerApiRequest<OwnerRevisionQueueResponse>(
    apiBaseUrl,
    token,
    'GET',
    `/v1/admin/revision-queue${suffix ? `?${suffix}` : ''}`,
    undefined,
    options,
  );
}

export function fetchOwnerRevision(
  apiBaseUrl: string,
  token: string,
  revisionId: string,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<OwnerRevisionDetailResponse>> {
  const key = typeof revisionId === 'string' ? revisionId.trim() : '';
  if (!isValidOwnerSubmissionId(key)) {
    return Promise.resolve({ ok: false, status: 0, error: 'invalid_id', message: 'Revision id is missing or invalid.' });
  }
  return ownerApiRequest<OwnerRevisionDetailResponse>(
    apiBaseUrl,
    token,
    'GET',
    `/v1/admin/revisions/${encodeURIComponent(key)}`,
    undefined,
    options,
  );
}

export function patchOwnerRevision(
  apiBaseUrl: string,
  token: string,
  revisionId: string,
  patch: Record<string, unknown>,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<OwnerRevisionPatchResponse>> {
  const key = typeof revisionId === 'string' ? revisionId.trim() : '';
  if (!isValidOwnerSubmissionId(key)) {
    return Promise.resolve({ ok: false, status: 0, error: 'invalid_id', message: 'Revision id is missing or invalid.' });
  }
  return ownerApiRequest<OwnerRevisionPatchResponse>(
    apiBaseUrl,
    token,
    'PATCH',
    `/v1/admin/revisions/${encodeURIComponent(key)}`,
    patch,
    options,
  );
}

/**
 * Builds a validated PATCH body for a revision decision:
 * - approved: optional note (omitted to preserve any existing note),
 * - needs_changes / declined: note required,
 * - reviewer optional for all.
 */
export function buildOwnerRevisionPatch(
  status: OwnerRevisionDecision,
  input: { note?: string; reviewer?: string } = {},
): { ok: true; patch: Record<string, unknown> } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const patch: Record<string, unknown> = { status };
  const noteRequired = status !== 'approved';
  const noteResult = validateOwnerNote(input.note, { required: noteRequired });
  if (!noteResult.ok) errors.note = noteResult.error;
  else if (noteResult.value) patch.note = noteResult.value;
  const reviewerResult = validateOwnerReviewer(input.reviewer);
  if (!reviewerResult.ok) errors.reviewer = reviewerResult.error;
  else if (reviewerResult.value) patch.reviewer = reviewerResult.value;
  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, patch };
}

// ---------------------------------------------------------------------------
// Community videos admin (owner-curated YouTube list + viewer flags)
// ---------------------------------------------------------------------------

export interface OwnerVideosResponse {
  ok: true;
  videos: AdminVideo[];
}

export interface OwnerVideoResponse {
  ok: true;
  video: AdminVideo;
}

export interface OwnerVideoFormInput {
  youtubeUrl: string;
  title: string;
  creator: string;
  creatorUrl: string;
  description: string;
  category: string;
  durationMinutes: string;
  durationSeconds: string;
  recordedOn: string;
  tags: string;
}

export const OWNER_VIDEO_LIMITS = {
  title: 120,
  creator: 80,
  creatorUrl: 300,
  description: 2000,
  tag: 30,
  tags: 12,
  maxDurationSeconds: 24 * 60 * 60,
} as const;

const OWNER_VIDEO_FORBIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

export function emptyOwnerVideoForm(): OwnerVideoFormInput {
  return {
    youtubeUrl: '',
    title: '',
    creator: '',
    creatorUrl: '',
    description: '',
    category: '',
    durationMinutes: '',
    durationSeconds: '',
    recordedOn: '',
    tags: '',
  };
}

/** Comma-separated tags → trimmed, case-insensitively de-duplicated list. */
export function parseOwnerVideoTags(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(',')) {
    const tag = part.replace(/\s+/g, ' ').trim();
    if (!tag) continue;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year
    && date.getUTCMonth() === month - 1
    && date.getUTCDate() === day;
}

/** Prefills the edit form from an admin video row (YouTube link is locked when editing). */
export function ownerVideoFormFromVideo(
  video: Pick<AdminVideo, 'title' | 'creator' | 'creatorUrl' | 'description' | 'category' | 'durationSeconds' | 'recordedOn' | 'tags'>,
): OwnerVideoFormInput {
  const total = typeof video.durationSeconds === 'number' && Number.isFinite(video.durationSeconds) && video.durationSeconds >= 0
    ? Math.floor(video.durationSeconds)
    : null;
  return {
    youtubeUrl: '',
    title: typeof video.title === 'string' ? video.title : '',
    creator: typeof video.creator === 'string' ? video.creator : '',
    creatorUrl: typeof video.creatorUrl === 'string' ? video.creatorUrl : '',
    description: typeof video.description === 'string' ? video.description : '',
    category: isVideoCategory(video.category) ? video.category : '',
    durationMinutes: total != null ? String(Math.floor(total / 60)) : '',
    durationSeconds: total != null ? String(total % 60) : '',
    recordedOn: typeof video.recordedOn === 'string' ? video.recordedOn : '',
    tags: Array.isArray(video.tags) ? video.tags.join(', ') : '',
  };
}

/**
 * Validates and builds the admin create (POST) or edit (PATCH) body for a community video.
 * Create requires a valid YouTube URL and category; title/creator may be left blank for oEmbed.
 * Edit requires title/creator/category and sends null for cleared optional fields.
 */
export function buildOwnerVideoPayload(
  input: Partial<OwnerVideoFormInput>,
  { mode }: { mode: 'create' | 'edit' },
): { ok: true; payload: Record<string, unknown> } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const payload: Record<string, unknown> = {};

  const youtubeUrl = typeof input.youtubeUrl === 'string' ? input.youtubeUrl.trim() : '';
  if (mode === 'create') {
    if (!youtubeUrl) errors.youtubeUrl = 'YouTube URL is required.';
    else if (!parseYouTubeId(youtubeUrl)) {
      errors.youtubeUrl = 'Enter a valid YouTube link (watch, youtu.be, shorts, live or embed) or 11-character video ID.';
    } else {
      payload.youtubeUrl = youtubeUrl;
    }
  }

  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) {
    if (mode === 'edit') errors.title = 'Title is required.';
  } else if (/[\r\n]/.test(title)) {
    errors.title = 'Title must be a single line.';
  } else if ([...title].length > OWNER_VIDEO_LIMITS.title) {
    errors.title = `Title must be at most ${OWNER_VIDEO_LIMITS.title} characters.`;
  } else if (OWNER_VIDEO_FORBIDDEN.test(title)) {
    errors.title = 'Title contains unsupported control characters.';
  } else {
    payload.title = title;
  }

  const creator = typeof input.creator === 'string' ? input.creator.trim() : '';
  if (!creator) {
    if (mode === 'edit') errors.creator = 'Creator is required.';
  } else if (/[\r\n]/.test(creator)) {
    errors.creator = 'Creator must be a single line.';
  } else if ([...creator].length > OWNER_VIDEO_LIMITS.creator) {
    errors.creator = `Creator must be at most ${OWNER_VIDEO_LIMITS.creator} characters.`;
  } else if (OWNER_VIDEO_FORBIDDEN.test(creator)) {
    errors.creator = 'Creator contains unsupported control characters.';
  } else {
    payload.creator = creator;
  }

  const creatorUrl = typeof input.creatorUrl === 'string' ? input.creatorUrl.trim() : '';
  if (creatorUrl) {
    let validUrl = false;
    try {
      const parsed = new URL(creatorUrl);
      validUrl = (parsed.protocol === 'https:' || parsed.protocol === 'http:') && creatorUrl.length <= OWNER_VIDEO_LIMITS.creatorUrl;
    } catch {
      validUrl = false;
    }
    if (!validUrl) errors.creatorUrl = 'Enter a full http(s) creator link (max 300 characters).';
    else payload.creatorUrl = creatorUrl;
  } else if (mode === 'edit') {
    payload.creatorUrl = null;
  }

  const description = typeof input.description === 'string'
    ? input.description.replace(/\r\n?/g, '\n').trim()
    : '';
  if (OWNER_VIDEO_FORBIDDEN.test(description)) {
    errors.description = 'Description contains unsupported control characters.';
  } else if ([...description].length > OWNER_VIDEO_LIMITS.description) {
    errors.description = `Description must be at most ${OWNER_VIDEO_LIMITS.description} characters.`;
  } else if (description || mode === 'edit') {
    payload.description = description;
  }

  const category = typeof input.category === 'string' ? input.category.trim() : '';
  if (!category) errors.category = 'Category is required.';
  else if (!isVideoCategory(category)) errors.category = 'Choose a valid category.';
  else payload.category = category;

  const minutesRaw = typeof input.durationMinutes === 'string' ? input.durationMinutes.trim() : '';
  const secondsRaw = typeof input.durationSeconds === 'string' ? input.durationSeconds.trim() : '';
  if (minutesRaw || secondsRaw) {
    const minutes = minutesRaw === '' ? 0 : Number(minutesRaw);
    const seconds = secondsRaw === '' ? 0 : Number(secondsRaw);
    if (!Number.isInteger(minutes) || !Number.isInteger(seconds) || minutes < 0 || seconds < 0) {
      errors.durationSeconds = 'Enter whole minutes and seconds.';
    } else if (seconds > 59) {
      errors.durationSeconds = 'Seconds must be between 0 and 59.';
    } else {
      const total = minutes * 60 + seconds;
      if (total > OWNER_VIDEO_LIMITS.maxDurationSeconds) {
        errors.durationSeconds = 'Duration must be 24 hours or less.';
      } else if (total > 0) {
        payload.durationSeconds = total;
      } else if (mode === 'edit') {
        payload.durationSeconds = null;
      }
    }
  } else if (mode === 'edit') {
    payload.durationSeconds = null;
  }

  const recordedOn = typeof input.recordedOn === 'string' ? input.recordedOn.trim() : '';
  if (recordedOn) {
    if (!isValidIsoDate(recordedOn)) errors.recordedOn = 'Use YYYY-MM-DD for the recorded date.';
    else payload.recordedOn = recordedOn;
  } else if (mode === 'edit') {
    payload.recordedOn = null;
  }

  const tags = parseOwnerVideoTags(input.tags);
  if (tags.length > OWNER_VIDEO_LIMITS.tags) {
    errors.tags = `Use at most ${OWNER_VIDEO_LIMITS.tags} tags.`;
  } else if (tags.some((tag) => [...tag].length > OWNER_VIDEO_LIMITS.tag)) {
    errors.tags = `Each tag must be at most ${OWNER_VIDEO_LIMITS.tag} characters.`;
  } else if (tags.some((tag) => OWNER_VIDEO_FORBIDDEN.test(tag))) {
    errors.tags = 'Tags contain unsupported control characters.';
  } else if (tags.length > 0 || mode === 'edit') {
    payload.tags = tags;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, payload };
}

export function fetchOwnerVideos(
  apiBaseUrl: string,
  token: string,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<OwnerVideosResponse>> {
  return ownerApiRequest<OwnerVideosResponse>(
    apiBaseUrl,
    token,
    'GET',
    '/v1/admin/videos',
    undefined,
    { notFoundMessage: 'Video not found.', ...options },
  );
}

export function createOwnerVideo(
  apiBaseUrl: string,
  token: string,
  payload: Record<string, unknown>,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<OwnerVideoResponse>> {
  return ownerApiRequest<OwnerVideoResponse>(
    apiBaseUrl,
    token,
    'POST',
    '/v1/admin/videos',
    payload,
    { notFoundMessage: 'Video not found.', ...options },
  );
}

export function updateOwnerVideo(
  apiBaseUrl: string,
  token: string,
  id: string,
  patch: Record<string, unknown>,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<OwnerVideoResponse>> {
  const key = typeof id === 'string' ? id.trim() : '';
  if (!parseYouTubeId(key)) {
    return Promise.resolve({ ok: false, status: 0, error: 'invalid_id', message: 'Video id is missing or invalid.' });
  }
  return ownerApiRequest<OwnerVideoResponse>(
    apiBaseUrl,
    token,
    'PATCH',
    `/v1/admin/videos/${encodeURIComponent(key)}`,
    patch,
    { notFoundMessage: 'Video not found.', ...options },
  );
}

export function deleteOwnerVideo(
  apiBaseUrl: string,
  token: string,
  id: string,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<{ ok: true }>> {
  const key = typeof id === 'string' ? id.trim() : '';
  if (!parseYouTubeId(key)) {
    return Promise.resolve({ ok: false, status: 0, error: 'invalid_id', message: 'Video id is missing or invalid.' });
  }
  return ownerApiRequest<{ ok: true }>(
    apiBaseUrl,
    token,
    'DELETE',
    `/v1/admin/videos/${encodeURIComponent(key)}`,
    undefined,
    { notFoundMessage: 'Video not found.', ...options },
  );
}

export function resolveOwnerVideoFlag(
  apiBaseUrl: string,
  token: string,
  flagId: string,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<{ ok: true }>> {
  const key = typeof flagId === 'string' ? flagId.trim() : '';
  if (!isValidOwnerSubmissionId(key)) {
    return Promise.resolve({ ok: false, status: 0, error: 'invalid_id', message: 'Flag id is missing or invalid.' });
  }
  return ownerApiRequest<{ ok: true }>(
    apiBaseUrl,
    token,
    'DELETE',
    `/v1/admin/video-flags/${encodeURIComponent(key)}`,
    undefined,
    { notFoundMessage: 'Flag not found.', ...options },
  );
}

// ---------------------------------------------------------------------------
// Community video series admin (owner-curated YouTube playlists)
// ---------------------------------------------------------------------------

export interface OwnerVideoSeriesListResponse {
  ok: true;
  series: CommunityVideoSeries[];
}

export interface OwnerVideoSeriesResponse {
  ok: true;
  series: CommunityVideoSeries | null;
}

export interface OwnerVideoSeriesFormInput {
  youtubeUrl: string;
  title: string;
  creator: string;
  creatorUrl: string;
  category: string;
  description: string;
  videoCount: string;
  thumbnailVideoId: string;
}

export const OWNER_VIDEO_SERIES_LIMITS = {
  title: 200,
  creator: 100,
  creatorUrl: 300,
  description: 2000,
  videoCountMax: 100000,
} as const;

export function emptyOwnerVideoSeriesForm(): OwnerVideoSeriesFormInput {
  return {
    youtubeUrl: '',
    title: '',
    creator: '',
    creatorUrl: '',
    category: '',
    description: '',
    videoCount: '',
    thumbnailVideoId: '',
  };
}

/** Prefills the series edit form from a series row (playlist link is locked when editing). */
export function ownerVideoSeriesFormFromSeries(
  series: Pick<
    CommunityVideoSeries,
    'title' | 'creator' | 'creatorUrl' | 'category' | 'description' | 'videoCount' | 'thumbnailVideoId'
  >,
): OwnerVideoSeriesFormInput {
  const count = typeof series.videoCount === 'number' && Number.isFinite(series.videoCount) && series.videoCount >= 0
    ? Math.floor(series.videoCount)
    : null;
  return {
    youtubeUrl: '',
    title: typeof series.title === 'string' ? series.title : '',
    creator: typeof series.creator === 'string' ? series.creator : '',
    creatorUrl: typeof series.creatorUrl === 'string' ? series.creatorUrl : '',
    category: isVideoCategory(series.category) ? series.category : '',
    description: typeof series.description === 'string' ? series.description : '',
    videoCount: count != null ? String(count) : '',
    thumbnailVideoId: typeof series.thumbnailVideoId === 'string' ? series.thumbnailVideoId : '',
  };
}

/**
 * Validates and builds the admin create (POST) or edit (PATCH) body for a video series.
 * Create requires a valid YouTube playlist URL/id and category; title/creator may be left
 * blank for Worker oEmbed autofill. Edit requires title/creator/category and sends null for
 * cleared optional fields.
 */
export function buildOwnerVideoSeriesPayload(
  input: Partial<OwnerVideoSeriesFormInput>,
  { mode }: { mode: 'create' | 'edit' },
): { ok: true; payload: Record<string, unknown> } | { ok: false; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const payload: Record<string, unknown> = {};

  const youtubeUrl = typeof input.youtubeUrl === 'string' ? input.youtubeUrl.trim() : '';
  if (mode === 'create') {
    if (!youtubeUrl) errors.youtubeUrl = 'YouTube playlist URL is required.';
    else if (!parseYouTubePlaylistId(youtubeUrl)) {
      errors.youtubeUrl = 'Enter a valid YouTube playlist link (youtube.com/playlist?list=…) or playlist ID.';
    } else {
      payload.youtubeUrl = youtubeUrl;
    }
  }

  const title = typeof input.title === 'string' ? input.title.trim() : '';
  if (!title) {
    if (mode === 'edit') errors.title = 'Title is required.';
  } else if (/[\r\n]/.test(title)) {
    errors.title = 'Title must be a single line.';
  } else if ([...title].length > OWNER_VIDEO_SERIES_LIMITS.title) {
    errors.title = `Title must be at most ${OWNER_VIDEO_SERIES_LIMITS.title} characters.`;
  } else if (OWNER_VIDEO_FORBIDDEN.test(title)) {
    errors.title = 'Title contains unsupported control characters.';
  } else {
    payload.title = title;
  }

  const creator = typeof input.creator === 'string' ? input.creator.trim() : '';
  if (!creator) {
    if (mode === 'edit') errors.creator = 'Creator is required.';
  } else if (/[\r\n]/.test(creator)) {
    errors.creator = 'Creator must be a single line.';
  } else if ([...creator].length > OWNER_VIDEO_SERIES_LIMITS.creator) {
    errors.creator = `Creator must be at most ${OWNER_VIDEO_SERIES_LIMITS.creator} characters.`;
  } else if (OWNER_VIDEO_FORBIDDEN.test(creator)) {
    errors.creator = 'Creator contains unsupported control characters.';
  } else {
    payload.creator = creator;
  }

  const creatorUrl = typeof input.creatorUrl === 'string' ? input.creatorUrl.trim() : '';
  if (creatorUrl) {
    let validUrl = false;
    try {
      const parsed = new URL(creatorUrl);
      validUrl = (parsed.protocol === 'https:' || parsed.protocol === 'http:')
        && creatorUrl.length <= OWNER_VIDEO_SERIES_LIMITS.creatorUrl;
    } catch {
      validUrl = false;
    }
    if (!validUrl) errors.creatorUrl = 'Enter a full http(s) creator link (max 300 characters).';
    else payload.creatorUrl = creatorUrl;
  } else if (mode === 'edit') {
    payload.creatorUrl = null;
  }

  const description = typeof input.description === 'string'
    ? input.description.replace(/\r\n?/g, '\n').trim()
    : '';
  if (OWNER_VIDEO_FORBIDDEN.test(description)) {
    errors.description = 'Description contains unsupported control characters.';
  } else if ([...description].length > OWNER_VIDEO_SERIES_LIMITS.description) {
    errors.description = `Description must be at most ${OWNER_VIDEO_SERIES_LIMITS.description} characters.`;
  } else if (description || mode === 'edit') {
    payload.description = description;
  }

  const category = typeof input.category === 'string' ? input.category.trim() : '';
  if (!category) errors.category = 'Category is required.';
  else if (!isVideoCategory(category)) errors.category = 'Choose a valid category.';
  else payload.category = category;

  const countRaw = typeof input.videoCount === 'string' ? input.videoCount.trim() : '';
  if (countRaw) {
    if (!/^\d+$/.test(countRaw)) {
      errors.videoCount = 'Enter a whole number of videos (0 or more).';
    } else {
      const count = Number(countRaw);
      if (!Number.isSafeInteger(count) || count < 0 || count > OWNER_VIDEO_SERIES_LIMITS.videoCountMax) {
        errors.videoCount = `Video count must be between 0 and ${OWNER_VIDEO_SERIES_LIMITS.videoCountMax}.`;
      } else {
        payload.videoCount = count;
      }
    }
  } else if (mode === 'edit') {
    payload.videoCount = null;
  }

  const thumbRaw = typeof input.thumbnailVideoId === 'string' ? input.thumbnailVideoId.trim() : '';
  if (thumbRaw) {
    const thumbId = parseYouTubeId(thumbRaw);
    if (!thumbId) errors.thumbnailVideoId = 'Enter an 11-character YouTube video ID (or leave blank).';
    else payload.thumbnailVideoId = thumbId;
  } else if (mode === 'edit') {
    payload.thumbnailVideoId = null;
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };
  return { ok: true, payload };
}

function extractOwnerSeriesList(data: Record<string, unknown>): CommunityVideoSeries[] {
  if (Array.isArray(data.series)) return parseVideoSeriesList(data.series);
  if (Array.isArray(data.videoSeries)) return parseVideoSeriesList(data.videoSeries);
  return [];
}

function extractOwnerSeriesItem(data: Record<string, unknown>): CommunityVideoSeries | null {
  const raw = data.series ?? data.videoSeries ?? data.item ?? null;
  if (Array.isArray(raw)) return null;
  return normalizeVideoSeries(raw);
}

export async function fetchOwnerVideoSeries(
  apiBaseUrl: string,
  token: string,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<OwnerVideoSeriesListResponse>> {
  const res = await ownerApiRequest<Record<string, unknown>>(
    apiBaseUrl,
    token,
    'GET',
    '/v1/admin/video-series',
    undefined,
    { notFoundMessage: 'Video series not found.', ...options },
  );
  if (!res.ok) return res;
  const data = res.data && typeof res.data === 'object' ? res.data : {};
  return { ok: true, data: { ok: true, series: extractOwnerSeriesList(data) } };
}

export async function createOwnerVideoSeries(
  apiBaseUrl: string,
  token: string,
  payload: Record<string, unknown>,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<OwnerVideoSeriesResponse>> {
  const res = await ownerApiRequest<Record<string, unknown>>(
    apiBaseUrl,
    token,
    'POST',
    '/v1/admin/video-series',
    payload,
    { notFoundMessage: 'Video series not found.', ...options },
  );
  if (!res.ok) return res;
  const data = res.data && typeof res.data === 'object' ? res.data : {};
  return { ok: true, data: { ok: true, series: extractOwnerSeriesItem(data) } };
}

export async function updateOwnerVideoSeries(
  apiBaseUrl: string,
  token: string,
  id: string,
  patch: Record<string, unknown>,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<OwnerVideoSeriesResponse>> {
  const key = typeof id === 'string' ? id.trim() : '';
  if (!isYouTubePlaylistId(key)) {
    return Promise.resolve({ ok: false, status: 0, error: 'invalid_id', message: 'Series id is missing or invalid.' });
  }
  const res = await ownerApiRequest<Record<string, unknown>>(
    apiBaseUrl,
    token,
    'PATCH',
    `/v1/admin/video-series/${encodeURIComponent(key)}`,
    patch,
    { notFoundMessage: 'Video series not found.', ...options },
  );
  if (!res.ok) return res;
  const data = res.data && typeof res.data === 'object' ? res.data : {};
  return { ok: true, data: { ok: true, series: extractOwnerSeriesItem(data) } };
}

export async function deleteOwnerVideoSeries(
  apiBaseUrl: string,
  token: string,
  id: string,
  options: OwnerRequestOptions = {},
): Promise<OwnerApiResult<{ ok: true }>> {
  const key = typeof id === 'string' ? id.trim() : '';
  if (!isYouTubePlaylistId(key)) {
    return Promise.resolve({ ok: false, status: 0, error: 'invalid_id', message: 'Series id is missing or invalid.' });
  }
  return ownerApiRequest<{ ok: true }>(
    apiBaseUrl,
    token,
    'DELETE',
    `/v1/admin/video-series/${encodeURIComponent(key)}`,
    undefined,
    { notFoundMessage: 'Video series not found.', ...options },
  );
}
