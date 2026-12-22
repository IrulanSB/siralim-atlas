import {
  DEFAULT_ATLAS_REPO,
  REACTION_FIELDS,
  normalizeReactions,
  reactionEntries,
  type AtlasVoteEntry,
  type AtlasVoteMap,
  type PendingSubmission,
  type ReactionCounts,
  type ReactionEntry,
} from '../../lib/iruApi';
import { formatDate, formatDateTime } from '../../lib/format';
import { stageFilterFor } from '../../lib/sharedBuilds';
import { SUBMISSION_TAG_LABELS } from '../../lib/submissions';
import type { DataIndexes, SharedBuildEvidence, SharedBuildRecord } from '../../lib/types';

// ---------------------------------------------------------------------------
// Issue URLs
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
 * Issue URL for a record: explicit htmlUrl/url or GitHub issue sourceUrl first,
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

export function issueUrlForPending(item: PendingSubmission): string {
  return asGithubIssueUrl(item.htmlUrl) ?? asGithubIssueUrl(item.url) ?? constructIssueUrl(item.issueNumber);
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
  source: 'live' | 'snapshot' | 'pending';
  issueNumber?: number;
}

function nonNegInt(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(Math.floor(raw), Number.MAX_SAFE_INTEGER);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Converts any reactions snapshot / vote entry into a normalized VoteView. */
export function voteViewFromRaw(
  raw: unknown,
  source: VoteView['source'],
  issueNumber?: number | null,
): VoteView | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = isRecord(raw) ? raw : {};
  const nested = isRecord(record.votes) ? record.votes : null;
  const sourceRecord = nested ?? record;
  const counts = normalizeReactions(sourceRecord);
  const total = REACTION_FIELDS.reduce((sum, field) => sum + counts[field], 0);
  const issue = isValidIssueNumber(sourceRecord.issueNumber)
    ? sourceRecord.issueNumber
    : isValidIssueNumber(issueNumber)
      ? issueNumber
      : undefined;
  const view: VoteView = {
    ...counts,
    total,
    net: counts.up - counts.down,
    capturedAt: typeof sourceRecord.capturedAt === 'string' ? sourceRecord.capturedAt : '',
    stale: sourceRecord.stale === true,
    source,
  };
  if (issue !== undefined) view.issueNumber = issue;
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

export function pendingVoteView(item: Pick<PendingSubmission, 'votes' | 'issueNumber'>): VoteView | null {
  if (!item.votes) return null;
  return voteViewFromRaw(item.votes, 'pending', item.issueNumber);
}

export function voteBreakdown(vote: VoteView | null | undefined): ReactionEntry[] {
  return reactionEntries(vote ?? null);
}

export function voteTotals(vote: VoteView | null | undefined): { up: number; down: number; total: number; net: number } {
  if (!vote) return { up: 0, down: 0, total: 0, net: 0 };
  return { up: vote.up, down: vote.down, total: vote.total, net: vote.net };
}

export function humanizeVoteError(code: string | null | undefined): string {
  switch ((code ?? '').trim().toLowerCase()) {
    case 'not_found': return 'issue not found';
    case 'gone': return 'issue unavailable';
    case 'rate_limited': return 'GitHub rate limit';
    case 'github_error': return 'GitHub unavailable';
    case 'network_error': return 'network unavailable';
    case 'upstream_unavailable': return 'GitHub unavailable';
    default: return code && code.trim() ? code.trim() : 'unavailable';
  }
}

export function voteTooltip(vote: VoteView | null | undefined): string {
  if (!vote) return 'No vote data yet';
  const parts = [
    `Net ${vote.net > 0 ? '+' : ''}${vote.net}`,
    `Up ${vote.up}`,
    `Down ${vote.down}`,
    `Total ${vote.total}`,
  ];
  if (vote.source === 'snapshot') parts.push('shard snapshot');
  else if (vote.source === 'pending') parts.push('live GitHub reactions');
  else parts.push('live GitHub reactions');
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
// Sorting
// ---------------------------------------------------------------------------

export type SharedSort = 'default' | 'most-upvoted';

function compareVoteKeys(
  a: { net: number; up: number; total: number },
  b: { net: number; up: number; total: number },
): number {
  return (b.net - a.net) || (b.up - a.up) || (b.total - a.total);
}

/** Default keeps curated shard order; "most-upvoted" sorts by net, up, total, then date desc. */
export function sortSharedRecords(
  records: readonly SharedBuildRecord[],
  sort: SharedSort,
  liveVotes: AtlasVoteMap | Record<string, AtlasVoteEntry> = {},
): SharedBuildRecord[] {
  if (sort !== 'most-upvoted') return [...records];
  return records
    .map((rec, index) => {
      const vote = mergeVoteForRecord(rec, liveVoteForIssue(liveVotes, rec.issueNumber));
      return {
        rec,
        index,
        vote: vote ? voteTotals(vote) : { net: 0, up: 0, total: 0 },
        date: rec.approvedAt || rec.reviewedAt || '',
      };
    })
    .sort((a, b) => compareVoteKeys(a.vote, b.vote)
      || b.date.localeCompare(a.date)
      || (a.index - b.index))
    .map((entry) => entry.rec);
}

/** Default keeps backend order (newest first); "most-upvoted" sorts pending rows by net too. */
export function sortPendingItems(
  items: readonly PendingSubmission[],
  sort: SharedSort,
): PendingSubmission[] {
  if (sort !== 'most-upvoted') return [...items];
  return items
    .map((item, index) => {
      const vote = pendingVoteView(item);
      return {
        item,
        index,
        vote: vote ? voteTotals(vote) : { net: 0, up: 0, total: 0 },
        date: item.createdAt || '',
      };
    })
    .sort((a, b) => compareVoteKeys(a.vote, b.vote)
      || b.date.localeCompare(a.date)
      || (a.index - b.index))
    .map((entry) => entry.item);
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
// Pending submission display helpers
// ---------------------------------------------------------------------------

export function pendingDisplayTitle(item: PendingSubmission): string {
  const p = item.preview;
  const candidate = p?.name?.trim() || p?.title?.trim() || item.title?.trim();
  return candidate || `Submission #${item.issueNumber}`;
}

export function pendingCredit(item: PendingSubmission): string {
  const p = item.preview;
  const credit = (p?.credit || p?.author || '').trim();
  if (credit) return credit;
  const login = (item.author || '').trim();
  if (!login) return 'Unknown submitter';
  return login.startsWith('@') ? login : `@${login}`;
}

export function pendingGithubLogin(item: PendingSubmission): string | null {
  const login = (item.author || '').trim();
  if (!login) return null;
  const handle = login.startsWith('@') ? login : `@${login}`;
  const credit = (item.preview?.credit || item.preview?.author || '').trim();
  if (credit.toLowerCase() === handle.toLowerCase() || credit.toLowerCase() === login.toLowerCase()) return null;
  return handle;
}

export interface PendingSpecDisplay {
  iconId: string | null;
  name: string;
}

export function pendingSpecDisplay(item: PendingSubmission, index: DataIndexes): PendingSpecDisplay {
  const preview = item.preview;
  const id = typeof preview?.specializationId === 'string' && preview.specializationId.trim()
    ? preview.specializationId.trim()
    : null;
  const spec = id ? index.specById.get(id) ?? null : null;
  const name = spec?.name
    || (preview?.specName && preview.specName.trim() ? preview.specName.trim() : '')
    || 'Any specialization';
  return { iconId: spec?.id ?? id, name };
}

export function pendingStage(item: PendingSubmission): { id: string; label: string; className: string } | null {
  const raw = item.preview?.stage;
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const id = raw.trim();
  const info = stageFilterFor(id);
  const known = id === 'story' || id === 'post-story' || id === 'gotg' || id === 'guilds';
  return { id, label: info.label || id, className: known ? id : 'unknown' };
}

export function pendingRd(item: PendingSubmission): number | null {
  const p = item.preview;
  const value = p?.testedRd ?? p?.rd;
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

export function pendingTags(item: PendingSubmission): string[] {
  const tags = item.preview?.tags;
  if (!Array.isArray(tags)) return [];
  return tags.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0);
}

export function tagLabel(tag: string): string {
  return (SUBMISSION_TAG_LABELS as Record<string, string>)[tag] ?? tag.replace(/-/g, ' ');
}

export const PENDING_COMMENTARY_FIELDS: readonly { key: string; label: string }[] = [
  { key: 'turnOrder', label: 'Opening & turn order' },
  { key: 'macros', label: 'Macros & combos' },
  { key: 'statPriorities', label: 'Priorities (stats, perks & gear)' },
  { key: 'matchups', label: 'Matchups' },
  { key: 'weakness', label: 'Weaknesses & counters' },
  { key: 'whenToUse', label: 'When to use' },
  { key: 'gate', label: 'Acquisition / gate notes' },
  { key: 'mandatory', label: 'Mandatory pieces' },
  { key: 'anointNotes', label: 'Anointment notes' },
  { key: 'relicNotes', label: 'Relic notes' },
  { key: 'changelog', label: 'Revision notes' },
  { key: 'contentWarnings', label: 'Content notes' },
];

export interface PendingCommentaryNote {
  key: string;
  label: string;
  text: string;
  warn?: boolean;
}

export function pendingCommentaryNotes(item: PendingSubmission): PendingCommentaryNote[] {
  const commentary = item.preview?.commentary;
  if (!commentary || typeof commentary !== 'object') return [];
  const out: PendingCommentaryNote[] = [];
  for (const field of PENDING_COMMENTARY_FIELDS) {
    const value = commentary[field.key];
    let text = '';
    if (Array.isArray(value)) text = value.filter((line) => typeof line === 'string').join('\n').trim();
    else if (typeof value === 'string') text = value.trim();
    if (!text) continue;
    out.push({
      key: field.key,
      label: field.label,
      text,
      warn: field.key === 'contentWarnings' ? true : undefined,
    });
  }
  return out;
}

export function pendingSearchText(item: PendingSubmission, index: DataIndexes): string {
  const preview = item.preview;
  const spec = pendingSpecDisplay(item, index);
  const names = (preview?.party ?? [])
    .flatMap((slot) => [slot?.creatureId, slot?.fusionId].map((id) => (id ? index.creatureById.get(id)?.name ?? '' : '')))
    .join(' ');
  return [
    pendingDisplayTitle(item),
    item.title,
    item.author,
    pendingCredit(item),
    spec.name,
    preview?.stage ?? '',
    (preview?.tags ?? []).join(' '),
    preview?.summary ?? '',
    preview?.strategy ?? '',
    (preview?.party ?? []).length ? names : '',
    `#${item.issueNumber}`,
  ].filter(Boolean).join(' ').toLowerCase();
}

export function pendingSummaryText(item: PendingSubmission): string {
  const p = item.preview;
  const text = (p?.summary || p?.description || '').trim();
  return text;
}

export function pendingCommentarySubtitle(item: PendingSubmission, index: DataIndexes): string {
  const spec = pendingSpecDisplay(item, index);
  const stage = pendingStage(item);
  const rd = pendingRd(item);
  const parts = [spec.name];
  if (stage) parts.push(stage.label);
  parts.push(`Submitted by ${pendingCredit(item)}`);
  if (item.createdAt) parts.push(formatDate(item.createdAt));
  parts.push(`Issue #${item.issueNumber}`);
  if (rd != null) parts.push(`Tested RD ${rd}`);
  return parts.join(' · ');
}

// ---------------------------------------------------------------------------
// Evidence formatting helpers
// ---------------------------------------------------------------------------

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
