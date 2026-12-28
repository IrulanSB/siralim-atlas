import {
  DEFAULT_ATLAS_REPO,
  REACTION_FIELDS,
  normalizeAtlasStatus,
  normalizeReactions,
  reactionEntries,
  type AtlasVoteEntry,
  type AtlasVoteMap,
  type ReactionCounts,
  type ReactionEntry,
} from '../../lib/iruApi';
import { formatDate, formatDateTime } from '../../lib/format';
import { sharedSpecLabel } from '../../lib/sharedBuilds';
import { SUBMISSION_TAG_LABELS } from '../../lib/submissions';
import type { SharedBuildEvidence, SharedBuildRecord } from '../../lib/types';
import { toggleSortDir, type SortDir } from './sortHelpers';
export type { SortDir } from './sortHelpers';

// ---------------------------------------------------------------------------
// Status labels
// ---------------------------------------------------------------------------

export function backendStatusLabel(raw: string | null | undefined): string {
  switch (normalizeAtlasStatus(raw)) {
    case 'approved': return 'Approved';
    case 'needs_changes': return 'Needs changes';
    case 'declined': return 'Declined';
    default: return 'In review';
  }
}

export type SharedStatusBucket = 'approved' | 'in_review' | 'needs_changes' | 'declined';

export const SHARED_STATUS_LABELS: Record<SharedStatusBucket, string> = {
  approved: 'Approved',
  in_review: 'In review',
  needs_changes: 'Needs changes',
  declined: 'Declined',
};

export function sharedStatusBucket(raw: unknown): SharedStatusBucket {
  const id = normalizeAtlasStatus(raw);
  if (id === 'approved') return 'approved';
  if (id === 'needs_changes') return 'needs_changes';
  if (id === 'declined') return 'declined';
  return 'in_review';
}

export function sharedStatusLabel(raw: unknown): string {
  return SHARED_STATUS_LABELS[sharedStatusBucket(raw)];
}

/** Creature count for a shared record: extras.creatureCount when present, else party slots. */
export function sharedCreatureCount(rec: Pick<SharedBuildRecord, 'extras' | 'build'>): number {
  const raw = rec.extras?.creatureCount;
  const count = typeof raw === 'number' && Number.isFinite(raw)
    ? raw
    : (rec.build?.party ?? []).filter((slot) => !!slot?.creatureId).length;
  return Math.max(0, Math.min(6, Math.round(count)));
}

// ---------------------------------------------------------------------------
// Legacy issue URLs (kept for parsing old records; never rendered as vote actions)
// ---------------------------------------------------------------------------

export function constructIssueUrl(issueNumber: number): string {
  return `https://github.com/${DEFAULT_ATLAS_REPO}/issues/${issueNumber}`;
}

/** Returns a normalized https GitHub issue URL, or null when the value is not one. */
export function asGithubIssueUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:') return null;
    const host = url.hostname.toLowerCase();
    if (host !== 'github.com' && host !== 'www.github.com') return null;
    if (!/^\/[^/]+\/[^/]+\/issues\/\d+\/?$/.test(url.pathname)) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function isValidIssueNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

export interface SharedIssueUrlSource {
  issueNumber?: number | null;
  sourceUrl?: string | null;
  htmlUrl?: string | null;
  url?: string | null;
}

/**
 * Legacy issue URL for a record: explicit htmlUrl/url or GitHub issue sourceUrl first,
 * otherwise the canonical issue URL built from issueNumber. Null when neither exists.
 */
export function issueUrlForRecord(rec: SharedIssueUrlSource): string | null {
  const explicit = asGithubIssueUrl(rec.htmlUrl) ?? asGithubIssueUrl(rec.url) ?? asGithubIssueUrl(rec.sourceUrl);
  if (explicit) return explicit;
  if (isValidIssueNumber(rec.issueNumber)) return constructIssueUrl(rec.issueNumber);
  return null;
}

export function issueUrlForShared(rec: SharedBuildRecord): string | null {
  return issueUrlForRecord(rec);
}

// ---------------------------------------------------------------------------
// Vote view (snapshot or live) + merging
// ---------------------------------------------------------------------------

export interface VoteView extends ReactionCounts {
  total: number;
  net: number;
  capturedAt: string;
  stale: boolean;
  warning?: string;
  error?: string;
  source: 'live' | 'snapshot';
  issueNumber?: number;
  id?: string;
}

function nonNegInt(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(Math.floor(raw), Number.MAX_SAFE_INTEGER);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Converts any reactions snapshot / vote entry into a normalized VoteView (net = up − down). */
export function voteViewFromRaw(
  raw: unknown,
  source: VoteView['source'],
  issueNumber?: number | null,
): VoteView | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = isRecord(raw) ? raw : {};
  const nested = isRecord(record.votes) ? record.votes : null;
  const sourceRecord = nested ?? record;
  // Backend-native vote objects carry up/down at the top level and extra emoji reactions
  // under `reactions`; merge them instead of letting `reactions` replace the vote counts.
  const counts = normalizeReactions(sourceRecord);
  if (isRecord(sourceRecord.reactions)) {
    const topUp = sourceRecord['+1'] !== undefined ? sourceRecord['+1'] : sourceRecord.up;
    const topDown = sourceRecord['-1'] !== undefined ? sourceRecord['-1'] : sourceRecord.down;
    if (typeof topUp === 'number' && Number.isFinite(topUp)) counts.up = nonNegInt(topUp);
    if (typeof topDown === 'number' && Number.isFinite(topDown)) counts.down = nonNegInt(topDown);
  }
  const total = REACTION_FIELDS.reduce((sum, field) => sum + counts[field], 0);
  const issue = isValidIssueNumber(sourceRecord.issueNumber)
    ? sourceRecord.issueNumber
    : isValidIssueNumber(issueNumber)
      ? issueNumber
      : undefined;
  const id = typeof sourceRecord.id === 'string' && sourceRecord.id.trim()
    ? sourceRecord.id.trim()
    : (typeof record.id === 'string' && record.id.trim() ? record.id.trim() : undefined);
  const view: VoteView = {
    ...counts,
    total,
    net: counts.up - counts.down,
    capturedAt: typeof sourceRecord.capturedAt === 'string' ? sourceRecord.capturedAt : '',
    stale: sourceRecord.stale === true,
    source,
  };
  if (issue !== undefined) view.issueNumber = issue;
  if (id !== undefined) view.id = id;
  if (typeof sourceRecord.warning === 'string' && sourceRecord.warning.trim()) view.warning = sourceRecord.warning.trim();
  if (typeof sourceRecord.error === 'string' && sourceRecord.error.trim()) view.error = sourceRecord.error.trim();
  return view;
}

export function voteViewFromEntry(entry: AtlasVoteEntry | null | undefined, source: VoteView['source'] = 'live'): VoteView | null {
  if (!entry) return null;
  return voteViewFromRaw(entry, source, entry.issueNumber);
}

/** Bundled/snapshot reaction counts stored on an approved shard record (offline fallback). */
export function snapshotVoteForRecord(rec: Pick<SharedBuildRecord, 'reactions' | 'issueNumber'>): VoteView | null {
  if (!rec.reactions) return null;
  return voteViewFromRaw(rec.reactions, 'snapshot', rec.issueNumber);
}

export function liveVoteForIssue(liveVotes: AtlasVoteMap | Record<string, AtlasVoteEntry>, issueNumber: number | null | undefined): AtlasVoteEntry | null {
  if (!isValidIssueNumber(issueNumber)) return null;
  return liveVotes[String(issueNumber)] ?? null;
}

type SharedVoteLookup = Pick<SharedBuildRecord, 'reactions' | 'issueNumber'> & {
  id?: string;
  slug?: string;
  submissionId?: string | null;
};

/** Live vote lookup for a shared record: submission id / slug / shared id / legacy issue number. */
export function liveVoteForShared(
  liveVotes: AtlasVoteMap | Record<string, AtlasVoteEntry> | null | undefined,
  rec: SharedVoteLookup | null | undefined,
): AtlasVoteEntry | null {
  if (!liveVotes || !rec) return null;
  const keys: string[] = [];
  if (typeof rec.submissionId === 'string' && rec.submissionId.trim()) keys.push(rec.submissionId.trim());
  if (typeof rec.slug === 'string' && rec.slug.trim()) keys.push(rec.slug.trim());
  if (typeof rec.id === 'string' && rec.id.trim()) {
    keys.push(rec.id.trim());
    if (rec.id.startsWith('shared:')) keys.push(rec.id.slice('shared:'.length));
  }
  if (isValidIssueNumber(rec.issueNumber)) keys.push(String(rec.issueNumber));
  let errorEntry: AtlasVoteEntry | null = null;
  for (const key of keys) {
    const entry = liveVotes[key];
    if (!entry) continue;
    if (!entry.error) return entry;
    if (!errorEntry) errorEntry = entry;
  }
  return errorEntry;
}

/**
 * Merges a live vote entry over the shard snapshot for an approved record.
 * A live entry that only carries an error never wipes usable snapshot counts.
 */
export function mergeVoteForRecord(
  rec: Pick<SharedBuildRecord, 'reactions' | 'issueNumber'>,
  live: AtlasVoteEntry | null | undefined,
): VoteView | null {
  const snapshot = snapshotVoteForRecord(rec);
  if (live && !live.error) {
    return voteViewFromRaw(live, 'live', live.issueNumber ?? rec.issueNumber);
  }
  if (snapshot) return snapshot;
  if (live) return voteViewFromRaw(live, 'live', live.issueNumber ?? rec.issueNumber);
  return null;
}

export function mergedVoteForShared(
  rec: SharedVoteLookup,
  liveVotes: AtlasVoteMap | Record<string, AtlasVoteEntry> | null | undefined,
): VoteView | null {
  return mergeVoteForRecord(rec, liveVoteForShared(liveVotes, rec));
}

export function voteBreakdown(vote: VoteView | null | undefined): ReactionEntry[] {
  return reactionEntries(vote ?? null);
}

/** Optional reaction chips (everything except the up/down vote buttons). */
export function voteReactionBreakdown(vote: VoteView | null | undefined): ReactionEntry[] {
  return reactionEntries(vote ?? null).filter((entry) => entry.field !== 'up' && entry.field !== 'down');
}

export function voteTotals(vote: VoteView | null | undefined): { up: number; down: number; total: number; net: number } {
  if (!vote) return { up: 0, down: 0, total: 0, net: 0 };
  return { up: vote.up, down: vote.down, total: vote.total, net: vote.net };
}

export function humanizeVoteError(code: string | null | undefined): string {
  switch ((code ?? '').trim().toLowerCase()) {
    case 'not_found': return 'not found';
    case 'gone': return 'unavailable';
    case 'rate_limited': return 'rate limited — try again shortly';
    case 'turnstile_required': return 'verification required';
    case 'turnstile_failed': return 'verification failed — retry';
    case 'turnstile_unavailable': return 'verification unavailable';
    case 'ballot_invalid':
    case 'invalid_ballot': return 'ballot expired — retry';
    case 'submission_not_found': return 'submission not found';
    case 'submission_not_votable': return 'voting is closed for this submission';
    case 'database_unavailable': return 'backend unavailable';
    case 'upstream_unavailable': return 'backend unavailable';
    case 'network_error': return 'network unavailable';
    case 'disabled': return 'offline';
    case 'invalid_vote': return 'vote was not accepted';
    case 'invalid_reaction': return 'reaction is not supported';
    default: return code && code.trim() ? code.trim() : 'unavailable';
  }
}

export function voteTooltip(vote: VoteView | null | undefined): string {
  if (!vote) return 'No votes yet';
  const parts = [
    `Net ${vote.net > 0 ? '+' : ''}${vote.net}`,
    `Up ${vote.up}`,
    `Down ${vote.down}`,
    `Total ${vote.total}`,
  ];
  if (vote.source === 'snapshot') parts.push('snapshot counts');
  else parts.push('live votes');
  if (vote.capturedAt) parts.push(`captured ${formatDateTime(vote.capturedAt)}`);
  if (vote.stale) parts.push('stale cached counts');
  if (vote.error) parts.push(`unavailable (${humanizeVoteError(vote.error)})`);
  return parts.join(' · ');
}

export function voteCapturedLabel(vote: VoteView | null | undefined): string {
  if (!vote?.capturedAt) return 'No capture time';
  return `Captured ${formatDateTime(vote.capturedAt)}`;
}

// ---------------------------------------------------------------------------
// Sorting (bidirectional: every sortable column has asc + desc states)
// ---------------------------------------------------------------------------

export type SharedSortColumn = 'name' | 'spec' | 'party' | 'votes' | 'rd' | 'date';

export type SharedSort =
  | 'default'
  | 'most-upvoted'
  | 'least-upvoted'
  | 'newest'
  | 'oldest'
  | 'name-asc'
  | 'name-desc'
  | 'spec-asc'
  | 'spec-desc'
  | 'party-desc'
  | 'party-asc'
  | 'rd-asc'
  | 'rd-desc';

export interface SharedSortState {
  column: SharedSortColumn;
  dir: SortDir;
}

export interface SharedSortOption {
  id: SharedSort;
  label: string;
  column?: SharedSortColumn;
  dir?: SortDir;
}

export const SHARED_SORT_OPTIONS: readonly SharedSortOption[] = [
  { id: 'default', label: 'Curated order' },
  { id: 'most-upvoted', label: 'Most upvoted ↓', column: 'votes', dir: 'desc' },
  { id: 'least-upvoted', label: 'Least upvoted ↑', column: 'votes', dir: 'asc' },
  { id: 'newest', label: 'Newest first ↓', column: 'date', dir: 'desc' },
  { id: 'oldest', label: 'Oldest first ↑', column: 'date', dir: 'asc' },
  { id: 'name-asc', label: 'Name ↑ (A–Z)', column: 'name', dir: 'asc' },
  { id: 'name-desc', label: 'Name ↓ (Z–A)', column: 'name', dir: 'desc' },
  { id: 'spec-asc', label: 'Spec ↑ (A–Z)', column: 'spec', dir: 'asc' },
  { id: 'spec-desc', label: 'Spec ↓ (Z–A)', column: 'spec', dir: 'desc' },
  { id: 'party-desc', label: 'Party ↓ (most creatures)', column: 'party', dir: 'desc' },
  { id: 'party-asc', label: 'Party ↑ (fewest creatures)', column: 'party', dir: 'asc' },
  { id: 'rd-asc', label: 'Realm Depth ↑ (low → high)', column: 'rd', dir: 'asc' },
  { id: 'rd-desc', label: 'Realm Depth ↓ (high → low)', column: 'rd', dir: 'desc' },
];

const SHARED_SORT_STATE: Record<SharedSort, SharedSortState | null> = {
  default: null,
  'most-upvoted': { column: 'votes', dir: 'desc' },
  'least-upvoted': { column: 'votes', dir: 'asc' },
  newest: { column: 'date', dir: 'desc' },
  oldest: { column: 'date', dir: 'asc' },
  'name-asc': { column: 'name', dir: 'asc' },
  'name-desc': { column: 'name', dir: 'desc' },
  'spec-asc': { column: 'spec', dir: 'asc' },
  'spec-desc': { column: 'spec', dir: 'desc' },
  'party-desc': { column: 'party', dir: 'desc' },
  'party-asc': { column: 'party', dir: 'asc' },
  'rd-asc': { column: 'rd', dir: 'asc' },
  'rd-desc': { column: 'rd', dir: 'desc' },
};

export function sharedSortState(sort: SharedSort): SharedSortState | null {
  return SHARED_SORT_STATE[sort] ?? null;
}

/** First-click default: name/spec/RD ascending; party/votes/date descending (biggest/newest first). */
const SHARED_DEFAULT_DIR: Record<SharedSortColumn, SortDir> = {
  name: 'asc',
  spec: 'asc',
  party: 'desc',
  votes: 'desc',
  rd: 'asc',
  date: 'desc',
};

const SHARED_SORT_BY_COLUMN: Record<SharedSortColumn, [SharedSort, SharedSort]> = {
  name: ['name-asc', 'name-desc'],
  spec: ['spec-asc', 'spec-desc'],
  party: ['party-desc', 'party-asc'],
  votes: ['most-upvoted', 'least-upvoted'],
  rd: ['rd-asc', 'rd-desc'],
  date: ['newest', 'oldest'],
};

/** Clicking a column header: first click picks its natural direction, next click flips asc ↔ desc. */
export function nextSharedSort(column: SharedSortColumn, current: SharedSort): SharedSort {
  const state = sharedSortState(current);
  const [defaultId, altId] = SHARED_SORT_BY_COLUMN[column];
  if (state && state.column === column) {
    const nextDir = toggleSortDir(state.dir);
    return nextDir === SHARED_DEFAULT_DIR[column] ? defaultId : altId;
  }
  return defaultId;
}

export interface SharedSortVotes {
  net: number;
  up: number;
  total: number;
}

export interface SharedSortValues {
  name: string;
  spec: string;
  submitter: string;
  party: number;
  votes: SharedSortVotes;
  rd: number | null;
  date: string;
}

const ZERO_SORT_VOTES: SharedSortVotes = { net: 0, up: 0, total: 0 };

function compareSortText(a: string, b: string): number {
  return a.localeCompare(b, 'en', { sensitivity: 'base', numeric: true });
}

function compareVoteKeysAsc(
  a: { net: number; up: number; total: number },
  b: { net: number; up: number; total: number },
): number {
  return (a.net - b.net) || (a.up - b.up) || (a.total - b.total);
}

export function sharedRecordSortValues(
  rec: SharedBuildRecord,
  liveVotes: AtlasVoteMap | Record<string, AtlasVoteEntry> = {},
): SharedSortValues {
  const vote = mergeVoteForRecord(rec, liveVoteForShared(liveVotes, rec));
  const totals = vote ? voteTotals(vote) : ZERO_SORT_VOTES;
  return {
    name: rec.name || rec.buildName || '',
    spec: sharedSpecLabel(rec),
    submitter: rec.author || rec.credit || '',
    party: sharedCreatureCount(rec),
    votes: { net: totals.net, up: totals.up, total: totals.total },
    rd: typeof rec.rd === 'number' && Number.isFinite(rec.rd) ? rec.rd : null,
    date: rec.approvedAt || rec.reviewedAt || '',
  };
}

/**
 * Compare two sortable Shared rows. Returns 0 for the curated ("default") order.
 * Realm Depth always puts unknown depths last in both directions; other ties fall back
 * to stable, direction-independent tie-breakers.
 */
export function compareSharedSortValues(a: SharedSortValues, b: SharedSortValues, sort: SharedSort): number {
  const state = sharedSortState(sort);
  if (!state) return 0;
  const { column, dir } = state;
  if (column === 'rd') {
    const aMissing = a.rd == null || !Number.isFinite(a.rd);
    const bMissing = b.rd == null || !Number.isFinite(b.rd);
    if (aMissing && bMissing) return compareSortText(a.name, b.name) || compareSortText(a.spec, b.spec);
    if (aMissing) return 1;
    if (bMissing) return -1;
    const diff = (a.rd as number) - (b.rd as number);
    if (diff !== 0) return dir === 'desc' ? -diff : diff;
    return compareSortText(a.name, b.name);
  }
  let primary = 0;
  switch (column) {
    case 'name': primary = compareSortText(a.name, b.name); break;
    case 'spec': primary = compareSortText(a.spec, b.spec); break;
    case 'party': primary = a.party - b.party; break;
    case 'votes': primary = compareVoteKeysAsc(a.votes, b.votes); break;
    case 'date': primary = (a.date || '').localeCompare(b.date || ''); break;
  }
  if (primary !== 0) return dir === 'desc' ? -primary : primary;
  if (column === 'votes' || column === 'name') {
    const byDate = (b.date || '').localeCompare(a.date || '');
    if (byDate !== 0) return byDate;
  }
  return compareSortText(a.name, b.name)
    || compareSortText(a.spec, b.spec)
    || compareSortText(a.submitter, b.submitter);
}

/** Default keeps curated shard order; every other sort is bidirectional and deterministic. */
export function sortSharedRecords(
  records: readonly SharedBuildRecord[],
  sort: SharedSort,
  liveVotes: AtlasVoteMap | Record<string, AtlasVoteEntry> = {},
): SharedBuildRecord[] {
  if (sort === 'default') return [...records];
  return records
    .map((rec, index) => ({ rec, index, values: sharedRecordSortValues(rec, liveVotes) }))
    .sort((a, b) => compareSharedSortValues(a.values, b.values, sort) || (a.index - b.index))
    .map((entry) => entry.rec);
}

// ---------------------------------------------------------------------------
// Revision info
// ---------------------------------------------------------------------------

export function sharedRevisionNumber(rec: Pick<SharedBuildRecord, 'publishedRevision' | 'revisionHistory' | 'supersedes'>): number {
  const published = typeof rec.publishedRevision === 'number' && Number.isFinite(rec.publishedRevision)
    ? Math.floor(rec.publishedRevision)
    : 0;
  let historyMax = 0;
  if (Array.isArray(rec.revisionHistory)) {
    for (const entry of rec.revisionHistory) {
      const rev = typeof entry?.revision === 'number' && Number.isFinite(entry.revision) ? Math.floor(entry.revision) : 0;
      if (rev > historyMax) historyMax = rev;
    }
  }
  return Math.max(published, historyMax, 1);
}

export function hasRevisionInfo(rec: Pick<SharedBuildRecord, 'publishedRevision' | 'revisionHistory' | 'supersedes'>): boolean {
  return sharedRevisionNumber(rec) > 1
    || (Array.isArray(rec.revisionHistory) && rec.revisionHistory.length > 0)
    || (typeof rec.supersedes === 'string' && rec.supersedes.trim().length > 0);
}

// ---------------------------------------------------------------------------
// Tag labels + evidence formatting helpers
// ---------------------------------------------------------------------------

export function tagLabel(tag: string): string {
  return (SUBMISSION_TAG_LABELS as Record<string, string>)[tag] ?? tag.replace(/-/g, ' ');
}

export function formatEvidencePct(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 10) / 10;
  return `${rounded.toLocaleString('en-US', { maximumFractionDigits: 1 })}%`;
}

export function clampPct(value: number | null | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, value));
}

export function formatEvidenceNumber(value: number | null | undefined, maximumFractionDigits = 1): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', { maximumFractionDigits });
}

export function formatEvidenceTurns(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 10) / 10;
  return `${rounded.toLocaleString('en-US', { maximumFractionDigits: 1 })} ${Math.abs(rounded) === 1 ? 'turn' : 'turns'}`;
}

export function formatEvidenceScore(value: number | null | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export function evidenceGeneratedLabel(evidence: SharedBuildEvidence): string {
  const date = formatDate(evidence.generatedAt);
  const version = evidence.dataVersion && evidence.dataVersion.trim() ? evidence.dataVersion.trim() : '—';
  return `Generated ${date} · Data ${version}`;
}
