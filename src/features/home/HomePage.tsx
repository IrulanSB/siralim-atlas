import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, Bookmark, CheckCircle2, ChevronDown, ChevronRight, Copy, Download, FileJson, GraduationCap, Inbox,
  MoreHorizontal, Pencil, Plus, RefreshCw, Search, Send, Share2, ShieldCheck, SlidersHorizontal, Sparkles, Trash2, Upload,
  XCircle,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { decodeBuild } from '../../lib/codec';
import {
  SHARED_STAGE_FILTERS, sharedBuildEntry, sharedBuildsOf, sharedOriginOf, sharedSpecLabel, stageFilterFor,
} from '../../lib/sharedBuilds';
import { buildsShareLoadout } from '../../lib/stagePresets';
import {
  loadReceipts, removeReceipt, saveReceipts, sharedBuildsList, sharedBuildRef,
  submissionStatusForSavedBuild, type SubmissionReceipt,
} from '../../lib/submissions';
import {
  fetchAtlasApprovedSubmissions, fetchAtlasPending, fetchAtlasVotes, fetchAtlasVotesByIds, getIruApiBaseUrl,
  readAtlasPendingCache,
  type AtlasVoteEntry, type PendingSubmission,
} from '../../lib/iruApi';
import { syncReceiptsWithBackend } from '../../lib/communitySync';
import type { AppData, Build, SharedBuildRecord } from '../../lib/types';
import { Modal } from '../../components/ui';
import { Chip } from '../../components/obsidian';
import { GameIcon } from '../../components/GameIcon';
import { ShareBuildModal } from '../../components/ShareBuildModal';
import { formatDate, formatNumber } from '../../lib/format';
import { MiniParty, savedPartyTiles, sharedPartyTiles, type SavedTile } from './PartyStrip';
import {
  PendingRow, PendingTableHead, RevisionBadge, VoteBadge,
} from './SharedCommunity';
import { SubmissionsPanel } from './SubmissionsPanel';
import {
  mergedVoteForShared, pendingSearchText, pendingSpecDisplay, pendingStage,
  sortPendingItems, sortSharedRecords, tagLabel, type SharedSort, type VoteView,
} from './communityHelpers';
import './home.css';
import './shared.css';

export { MiniParty, savedPartyTiles, sharedPartyTiles } from './PartyStrip';

type HomeTab = 'saved' | 'shared';
type SharedSegment = 'approved' | 'in_review';
export type SavedSubmissionStatus = 'In review' | 'Approved' | 'Needs changes' | 'Declined';

const LIB_PAGE = 30;

function shortUpdated(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

interface SavedOriginInfo {
  kind: 'shared' | null;
  chipLabel: string | null;
  tooltip: string;
  edited: boolean;
}

/**
 * Derive the origin chip and "Locally edited" state from stored shared origin fields.
 * The copy is considered edited when its semantic loadout differs from the shared origin snapshot.
 */
export function savedOriginInfo(data: AppData, build: Build): SavedOriginInfo {
  const origin = sharedOriginOf(data, build);
  if (origin) {
    const entry = sharedBuildEntry(origin);
    const edited = !!entry.build && !buildsShareLoadout(build, entry.build, data);
    const author = origin.author || origin.credit || 'Unknown submitter';
    return {
      kind: 'shared',
      chipLabel: `Shared · ${author}`,
      tooltip: `Saved from shared build “${origin.name}” · ${author}${edited ? ' · locally edited' : ''}`,
      edited,
    };
  }
  return { kind: null, chipLabel: null, tooltip: '', edited: false };
}

/**
 * Local submission status per saved build id, from receipts plus approved Shared builds.
 * Receipts switch to Approved when Shared builds include the same submission id.
 */
export function savedSubmissionStatuses(
  data: AppData,
  builds: readonly Build[],
  receipts: readonly SubmissionReceipt[] = loadReceipts(),
): Map<string, SavedSubmissionStatus> {
  const out = new Map<string, SavedSubmissionStatus>();
  if (receipts.length === 0 || builds.length === 0) return out;
  const shared = sharedBuildsList(data);
  for (const build of builds) {
    const status = submissionStatusForSavedBuild(build, receipts, shared);
    if (status) out.set(build.id, status.label);
  }
  return out;
}

function downloadJson(build: Build) {
  const blob = new Blob([JSON.stringify(build, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${build.name.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'siralim-build'}.atlas.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function sharedCreatureCount(rec: SharedBuildRecord): number {
  const raw = rec.extras?.creatureCount;
  const count = typeof raw === 'number' && Number.isFinite(raw)
    ? raw
    : (rec.build?.party ?? []).filter((slot) => !!slot?.creatureId).length;
  return Math.max(0, Math.min(6, Math.round(count)));
}

function sharedPartyBadge(rec: SharedBuildRecord): { text: string; partial: boolean } {
  const count = sharedCreatureCount(rec);
  return count < 6
    ? { text: `Partial party · ${count}/6 creatures`, partial: true }
    : { text: `${count}/6 creatures`, partial: false };
}

function savedSubmissionChipClass(status: SavedSubmissionStatus): string {
  switch (status) {
    case 'Approved': return 'is-approved';
    case 'Needs changes': return 'is-needs-changes';
    case 'Declined': return 'is-declined';
    default: return 'is-in-review';
  }
}

function savedSubmissionTone(status: SavedSubmissionStatus): 'success' | 'gold' | 'ember' | 'danger' {
  switch (status) {
    case 'Approved': return 'success';
    case 'Needs changes': return 'ember';
    case 'Declined': return 'danger';
    default: return 'gold';
  }
}

// ---------------------------------------------------------------------------
// Saved builds row: dense single-line row, Open + one lean 5-item menu
// ---------------------------------------------------------------------------

export interface SavedBuildRowProps {
  build: Build;
  sum: { error: number; warning: number; info: number };
  originInfo: SavedOriginInfo;
  submissionStatus?: SavedSubmissionStatus | null;
  tiles: SavedTile[];
  specName: string;
  position: number;
  isRenaming: boolean;
  menuOpen: boolean;
  renameDraft: string;
  onRenameDraft: (value: string) => void;
  onBeginRename: (build: Build) => void;
  onCommitRename: (build: Build) => void;
  onCancelRename: () => void;
  onTitleClick: (e: ReactMouseEvent<HTMLAnchorElement>, build: Build) => void;
  onTitleDoubleClick: (e: ReactMouseEvent<HTMLAnchorElement>, build: Build) => void;
  onToggleMenu: (build: Build) => void;
  onCloseMenu: () => void;
  onShare: (build: Build) => void;
  onDuplicate: (build: Build) => void;
  onExport: (build: Build) => void;
  onDelete: (build: Build) => void;
}

/** One Saved builds row: Open + ⋯ menu with Share…, Export JSON, Duplicate build, Submit build…, Delete build…. */
export function SavedBuildRow({
  build: b, sum, originInfo, submissionStatus = null, tiles, specName, position,
  isRenaming, menuOpen, renameDraft,
  onRenameDraft, onBeginRename, onCommitRename, onCancelRename,
  onTitleClick, onTitleDoubleClick, onToggleMenu, onCloseMenu, onShare, onDuplicate, onExport, onDelete,
}: SavedBuildRowProps) {
  const filled = b.party.filter((s) => s.creatureId).length;
  const originEmpty = !originInfo.chipLabel && !originInfo.edited;
  const menu = (
    <div className="card-menu" data-menu-id={b.id} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className={`btn btn-sm btn-ghost card-menu-trigger${menuOpen ? ' is-open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-controls={`saved-card-menu-${b.id}`}
        aria-label={`More actions for ${b.name}`}
        title="Share, Export JSON, Duplicate, Submit, Delete"
        onClick={() => onToggleMenu(b)}
      >
        <MoreHorizontal size={14} aria-hidden="true" />
      </button>
      {menuOpen && (
        <div className="card-menu-pop" id={`saved-card-menu-${b.id}`} role="menu" aria-label={`More actions for ${b.name}`}>
          <button
            type="button"
            role="menuitem"
            className="card-menu-item home-share-action"
            onClick={() => { onCloseMenu(); onShare(b); }}
          >
            <Share2 size={12} aria-hidden="true" /><span>Share…</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="card-menu-item home-export-action"
            onClick={() => { onCloseMenu(); onExport(b); }}
          >
            <Download size={12} aria-hidden="true" /><span>Export JSON</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="card-menu-item home-duplicate-action"
            onClick={() => { onCloseMenu(); onDuplicate(b); }}
          >
            <Copy size={12} aria-hidden="true" /><span>Duplicate build</span>
          </button>
          <Link
            role="menuitem"
            to={`/build/${b.id}/submit`}
            className="card-menu-item home-submit-link home-submit-action"
            title="Submit this build for owner review"
            aria-label={`Submit ${b.name} for review`}
            onClick={onCloseMenu}
          >
            <Send size={12} aria-hidden="true" /><span>Submit build…</span>
          </Link>
          <div className="card-menu-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="card-menu-item is-danger home-delete-action"
            onClick={() => { onCloseMenu(); onDelete(b); }}
          >
            <Trash2 size={12} aria-hidden="true" /><span>Delete build…</span>
          </button>
        </div>
      )}
    </div>
  );

  return (
    <article
      className={`hl-row hl-tr hl-saved-row build-card${menuOpen ? ' is-menu-open' : ''}`}
      role="row"
      data-build-id={b.id}
      style={{ '--i': position } as CSSProperties}
    >
      <div className="hl-cell hl-col-name" role="cell">
        {isRenaming ? (
          <input
            className="build-card-title-input hl-rename-input"
            value={renameDraft}
            onChange={(e) => onRenameDraft(e.target.value)}
            onBlur={() => onCommitRename(b)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); onCommitRename(b); }
              else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onCancelRename(); }
            }}
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            onFocus={(e) => e.currentTarget.select()}
            aria-label={`Rename ${b.name}`}
            placeholder="Build name"
            maxLength={80}
            autoFocus
          />
        ) : (
          <>
            <Link
              to={`/build/${b.id}`}
              className="build-card-title hl-name-link"
              title={`${b.name} — open build (double-click the name to rename)`}
              onClick={(e) => onTitleClick(e, b)}
              onDoubleClick={(e) => onTitleDoubleClick(e, b)}
            >
              {b.name}
            </Link>
            <button
              type="button"
              className="build-rename-btn hl-rename-btn"
              aria-label={`Rename ${b.name}`}
              title="Rename build"
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); onBeginRename(b); }}
            >
              <Pencil size={11} aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      <div className="hl-cell hl-col-spec" role="cell">
        <span className="hl-spec-inline" title={specName}>
          <GameIcon kind="spec" id={b.specializationId || 'spec:deprived'} size={16} label={specName} />
          <span className="hl-spec-name">{specName}</span>
        </span>
      </div>

      <div className="hl-cell hl-col-party" role="cell">
        <MiniParty tiles={tiles} />
      </div>

      <div className="hl-cell hl-col-status" role="cell">
        {sum.error > 0 ? (
          <Chip
            tone="danger"
            className="h-badge hl-chip hl-chip-error"
            title={`${sum.error} legality error${sum.error === 1 ? '' : 's'}`}
          >
            <XCircle size={10} aria-hidden="true" /> {sum.error} error{sum.error === 1 ? '' : 's'}
          </Chip>
        ) : (
          <Chip tone="success" className="h-badge hl-chip hl-legal" title="No legality errors">
            <span className="h-dot h-dot-ok" aria-hidden="true" /> Legal
          </Chip>
        )}
        {sum.warning > 0 && (
          <Chip
            tone="ember"
            className="h-badge hl-chip hl-chip-warn"
            title={`${sum.warning} validation warning${sum.warning === 1 ? '' : 's'}`}
          >
            <AlertTriangle size={10} aria-hidden="true" /> {sum.warning} warning{sum.warning === 1 ? '' : 's'}
          </Chip>
        )}
        {submissionStatus && (
          <Chip
            tone={savedSubmissionTone(submissionStatus)}
            className={`h-badge hl-chip hl-submission-chip ${savedSubmissionChipClass(submissionStatus)}`}
            title={submissionStatus === 'Approved'
              ? 'A receipt on this device matches an approved Shared build'
              : submissionStatus === 'In review'
                ? 'Submitted from this device; awaiting review'
                : submissionStatus === 'Needs changes'
                  ? 'Reviewer requested changes; open Submissions to resubmit a revision'
                  : 'Submission was declined; open Submissions for the reviewer note'}
          >
            <ShieldCheck size={10} aria-hidden="true" /> {submissionStatus}
          </Chip>
        )}
        <span className="hl-chip-quiet h-slots" title={`${filled} of 6 party slots filled`}>{filled}/6 slots</span>
      </div>

      <div className={`hl-cell hl-col-origin${originEmpty ? ' is-empty' : ''}`} role="cell">
        {originInfo.chipLabel && (
          <Chip
            tone="gold"
            className="h-badge hl-chip hl-origin-chip h-origin"
            icon={<Sparkles size={9} aria-hidden="true" />}
            title={originInfo.tooltip}
          >
            <span className="hl-chip-label">{originInfo.chipLabel}</span>
          </Chip>
        )}
        {originInfo.edited && (
          <Chip
            tone="ember"
            className="h-badge hl-chip hl-edited-chip h-edited"
            title="This copy's loadout differs from its origin snapshot"
          >
            <span className="h-dot h-dot-amber" aria-hidden="true" /> Locally edited
          </Chip>
        )}
        {originEmpty && <span className="hl-origin-local" title="Saved locally on this device">Local</span>}
      </div>

      <div className="hl-cell hl-col-updated" role="cell">
        <time
          className="hl-updated"
          dateTime={b.updatedAt || undefined}
          title={`Updated ${formatDate(b.updatedAt)}`}
        >
          {shortUpdated(b.updatedAt)}
        </time>
      </div>

      <div className="hl-cell hl-col-actions" role="cell">
        <div className="hl-actions lib-row-actions">
          <Link to={`/build/${b.id}`} className="btn btn-sm btn-primary home-open-link" title={`Open ${b.name} in the workbench`}>
            Open <ChevronRight size={12} aria-hidden="true" />
          </Link>
          {menu}
        </div>
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------
// Shared builds row (approved)
// ---------------------------------------------------------------------------

export interface SharedBuildRowProps {
  rec: SharedBuildRecord;
  tiles: SavedTile[];
  position: number;
  /** Merged live/snapshot vote view; defaults to the shard snapshot reactions. */
  vote?: VoteView | null;
  onSaveCopy: (rec: SharedBuildRecord) => void;
}

/** One approved Shared builds row: links to the full /shared/:slug page. */
export function SharedBuildRow({ rec, tiles, position, vote, onSaveCopy }: SharedBuildRowProps) {
  const stageLabel = stageFilterFor(rec.stage).label || rec.stage;
  const author = rec.author || rec.credit || 'Unknown submitter';
  const reviewer = rec.reviewer || 'site owner';
  const approvedDate = formatDate(rec.approvedAt || rec.reviewedAt);
  const partyBadge = sharedPartyBadge(rec);
  const count = sharedCreatureCount(rec);
  const specLabel = sharedSpecLabel(rec);
  const shownVote = vote !== undefined ? vote : mergedVoteForShared(rec, null);
  const href = `/shared/${encodeURIComponent(sharedBuildRef(rec))}`;
  return (
    <article
      className="hl-row hl-tr hl-shared-row shared-row"
      role="row"
      data-shared-id={rec.id}
      style={{ '--i': position } as CSSProperties}
    >
      <div className="hl-cell hl-col-name" role="cell">
        <Link to={href} className="lib-row-name hl-name-link" title="Open full shared build page">
          {rec.name}
        </Link>
        <span className="approved-badge" title={`Reviewed and approved by ${reviewer}`}>
          <ShieldCheck size={10} aria-hidden="true" /> Approved
        </span>
        <RevisionBadge rec={rec} />
        {rec.experimental && <span className="shared-exp-tag" title="Experimental shared build">Experimental</span>}
      </div>

      <div className="hl-cell hl-col-byline" role="cell">
        <span
          className="lib-byline hl-byline-inner"
          title={`Submitted by ${author} · Reviewed and approved by ${reviewer}`}
        >
          <strong>{specLabel}</strong><span className="hl-byline-stage"> · {stageLabel}</span> · {author} · {approvedDate}
        </span>
      </div>

      <div className="hl-cell hl-col-party" role="cell">
        <MiniParty tiles={tiles} />
        <span
          className={`shared-party-badge hl-party-count${partyBadge.partial ? ' is-partial' : ' is-full'}`}
          title={partyBadge.text}
        >
          {count}/6
        </span>
      </div>

      <div className="hl-cell hl-col-votes" role="cell">
        <VoteBadge vote={shownVote} />
      </div>

      <div className="hl-cell hl-col-stage" role="cell">
        <span className={`stage-tag stage-${rec.stage}`}>{stageLabel}</span>
        {rec.rd != null && (
          <span className="depth-tag" title="Reported Realm Depth">RD {rec.rd}</span>
        )}
        {rec.tags.length > 0 && (
          <span className="shared-tags-inline">
            {rec.tags.slice(0, 2).map((tag) => <span className="shared-tag" key={tag}>{tagLabel(tag)}</span>)}
            {rec.tags.length > 2 && (
              <span className="shared-tag shared-tag-more" title={rec.tags.slice(2).map(tagLabel).join(', ')}>
                +{rec.tags.length - 2}
              </span>
            )}
          </span>
        )}
      </div>

      <div className="hl-cell hl-col-actions" role="cell">
        <div className="hl-actions lib-row-actions">
          <Link to={href} className="btn btn-sm btn-gold shared-open-link" title={`Open ${rec.name}`}>
            Open <ChevronRight size={12} aria-hidden="true" />
          </Link>
          <button type="button" className="btn btn-sm btn-ghost shared-save-copy-btn" onClick={() => onSaveCopy(rec)}>
            Save a copy
          </button>
        </div>
      </div>
    </article>
  );
}

/** Home toolbar actions: Tutorial ghost, Import and New build (Submit is a per-build action). */
export function HomeHeadActions({ onImport, onNew }: { onImport: () => void; onNew: () => void }) {
  return (
    <div className="section-actions home-head-actions">
      <Link
        to="/tutorial"
        className="btn btn-sm btn-ghost home-tutorial-link"
        aria-label="Open the Tutorial"
        title="Tutorial: walkthrough and feature guide"
      >
        <GraduationCap size={13} aria-hidden="true" /><span className="home-act-label">Tutorial</span>
      </Link>
      <button
        type="button"
        className="btn btn-ghost home-import-btn"
        onClick={onImport}
        aria-label="Import build"
        title="Import a build from a share code, link or JSON file"
      >
        <Upload size={13} aria-hidden="true" /><span className="home-act-label">Import</span>
      </button>
      <button type="button" className="btn btn-primary home-new-btn" onClick={onNew}>
        <Plus size={13} aria-hidden="true" /><span>New build</span>
      </button>
    </div>
  );
}

function SavedTableHead() {
  return (
    <div className="hl-thead" role="rowgroup">
      <div className="hl-tr" role="row">
        <span className="hl-th hl-col-name" role="columnheader">Name</span>
        <span className="hl-th hl-col-spec" role="columnheader">Spec</span>
        <span className="hl-th hl-col-party" role="columnheader">Party</span>
        <span className="hl-th hl-col-status" role="columnheader">Status</span>
        <span className="hl-th hl-col-origin" role="columnheader">Origin</span>
        <span className="hl-th hl-col-updated" role="columnheader">Updated</span>
        <span className="hl-th hl-col-actions" role="columnheader">Actions</span>
      </div>
    </div>
  );
}

function SharedTableHead() {
  return (
    <div className="hl-thead" role="rowgroup">
      <div className="hl-tr" role="row">
        <span className="hl-th hl-col-name" role="columnheader">Name</span>
        <span className="hl-th hl-col-byline" role="columnheader">Spec · Submitter</span>
        <span className="hl-th hl-col-party" role="columnheader">Party</span>
        <span className="hl-th hl-col-votes" role="columnheader">Votes</span>
        <span className="hl-th hl-col-stage" role="columnheader">Stage · Tags</span>
        <span className="hl-th hl-col-actions" role="columnheader">Actions</span>
      </div>
    </div>
  );
}

function CompactEmpty({ icon, title, line }: { icon: ReactNode; title: string; line: string }) {
  return (
    <div className="home-empty-panel" role="status">
      <span className="home-empty-icon" aria-hidden="true">{icon}</span>
      <div>
        <strong className="home-empty-title">{title}</strong>
        <p className="home-empty-line">{line}</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Home page
// ---------------------------------------------------------------------------

export function HomePage() {
  const { data, index } = useAppData();
  const { builds, createBuild, importBuild, deleteBuild, duplicateBuild, patchBuild } = useBuilds();
  const navigate = useNavigate();
  const { code } = useParams<{ code?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const shared = useMemo(() => sharedBuildsOf(data), [data]);
  const sharedLike = useMemo(() => sharedBuildsList(data), [data]);
  const existingBuildIds = useMemo(() => new Set(builds.map((b) => b.id)), [builds]);
  const [receipts, setReceipts] = useState<SubmissionReceipt[]>(() => loadReceipts());
  const submissionStatuses = useMemo(() => savedSubmissionStatuses(data, builds, receipts), [data, builds, receipts]);

  const [tab, setTab] = useState<HomeTab>(() => {
    const explicit = searchParams.get('tab');
    if (explicit === 'shared') return 'shared';
    if (explicit === 'saved' || explicit === 'guides') return 'saved';
    if (builds.length === 0 && shared.length > 0) return 'shared';
    return 'saved';
  });
  const [query, setQuery] = useState('');
  const [savedSpec, setSavedSpec] = useState('all');
  const [savedLegality, setSavedLegality] = useState<'all' | 'errors' | 'legal' | 'warnings'>('all');
  const [savedSort, setSavedSort] = useState<'updated' | 'name'>('updated');
  const [libSpec, setLibSpec] = useState('all');
  const [libStage, setLibStage] = useState('all');
  const [sharedSort, setSharedSort] = useState<SharedSort>('default');
  const [sharedSegment, setSharedSegment] = useState<SharedSegment>('approved');
  const [libVisible, setLibVisible] = useState(LIB_PAGE);
  const [pendingVisible, setPendingVisible] = useState(LIB_PAGE);
  const [apiBase, setApiBase] = useState<string | null>(null);
  const [liveVotes, setLiveVotes] = useState<Record<string, AtlasVoteEntry>>({});
  const [pending, setPending] = useState<PendingSubmission[] | null>(null);
  const [pendingMeta, setPendingMeta] = useState<{ generatedAt: string; stale: boolean } | null>(null);
  const [pendingStatus, setPendingStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [pendingError, setPendingError] = useState<string | null>(null);
  const [submissionsOpen, setSubmissionsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Build | null>(null);
  const [shareTarget, setShareTarget] = useState<Build | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const autoImported = useRef(false);
  const dragDepth = useRef(0);
  const renameActiveRef = useRef<string | null>(null);
  const titleNavTimer = useRef<number | null>(null);
  const filtersRef = useRef<HTMLDivElement>(null);
  const aliveRef = useRef(true);
  const pendingReqRef = useRef(0);
  const votesRequestedRef = useRef('');
  const receiptsSyncedRef = useRef('');

  const activeTab: HomeTab = tab;
  const apiEnabled = !!apiBase;
  const activeSegment: SharedSegment = apiEnabled ? sharedSegment : 'approved';

  const openImport = () => { setImportError(null); setDragActive(false); dragDepth.current = 0; setImportOpen(true); };
  const closeImport = () => { setImportOpen(false); setImportError(null); setDragActive(false); dragDepth.current = 0; };
  const startNewBuild = () => { const b = createBuild(); navigate(`/build/${b.id}`, { state: { chooseSpec: true } }); };

  const setTabParam = (next: HomeTab) => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (next === 'shared') params.set('tab', 'shared');
      else params.delete('tab');
      return params;
    }, { replace: true });
  };

  const selectTab = (next: HomeTab) => {
    if (next === activeTab) return;
    setTab(next);
    setQuery('');
    setSavedSpec('all');
    setSavedLegality('all');
    setLibSpec('all');
    setLibStage('all');
    setMenuOpenId(null);
    setFiltersOpen(false);
    setTabParam(next);
  };

  // Deep link: /?tab=shared (Builds remains the default; legacy ?tab=guides falls back to Builds).
  const tabParam = searchParams.get('tab');
  useEffect(() => {
    if (tabParam === 'shared') setTab('shared');
    else if (tabParam === 'saved' || tabParam === 'guides') setTab('saved');
  }, [tabParam]);

  const clearSharedFilters = () => {
    setQuery('');
    setLibSpec('all');
    setLibStage('all');
  };

  const clearSavedFilters = () => {
    setQuery('');
    setSavedSpec('all');
    setSavedLegality('all');
  };

  const tryImport = (raw: string) => {
    const res = decodeBuild(raw, data, index);
    if (!res.build) { setImportError(res.error ?? 'Could not read that build.'); return; }
    const created = importBuild(res.build);
    closeImport();
    setImportText('');
    navigate(`/build/${created.id}`);
  };

  useEffect(() => {
    if (!code || autoImported.current) return;
    autoImported.current = true;
    const res = decodeBuild(code, data, index);
    if (res.build) {
      const created = importBuild(res.build);
      navigate(`/build/${created.id}`, { replace: true });
    } else {
      setImportError(res.error ?? 'That build share link could not be read.');
      setImportOpen(true);
      navigate('/', { replace: true });
    }
  }, [code, data, index, importBuild, navigate]);

  // Legacy /?shared=<slug> deep links now land on the full shared build page.
  const sharedParam = searchParams.get('shared');
  useEffect(() => {
    if (!sharedParam) return;
    const target = sharedParam.trim();
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('shared');
      return next;
    }, { replace: true });
    if (target) navigate(`/shared/${encodeURIComponent(target)}`, { replace: true });
  }, [sharedParam, setSearchParams, navigate]);

  const importParam = searchParams.get('import');
  useEffect(() => {
    const hashImport = importParam === '1';
    let windowImport = false;
    try {
      windowImport = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('import') === '1';
    } catch {
      windowImport = false;
    }
    if (!hashImport && !windowImport) return;
    setImportError(null);
    setImportOpen(true);
    if (hashImport) {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.delete('import');
        return next;
      }, { replace: true });
    }
    if (windowImport) {
      try {
        const next = new URLSearchParams(window.location.search);
        next.delete('import');
        const qs = next.toString();
        window.history.replaceState(
          window.history.state,
          '',
          `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`,
        );
      } catch {
        // History replacement is best-effort; the modal still opens.
      }
    }
  }, [importParam, setSearchParams]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3600);
    return () => window.clearTimeout(t);
  }, [notice]);

  useEffect(() => {
    setLibVisible(LIB_PAGE);
    setPendingVisible(LIB_PAGE);
  }, [query, libSpec, libStage, sharedSort, activeTab, sharedSegment]);

  // Read api-config.json once; empty/unreachable = static snapshot-only mode.
  useEffect(() => {
    aliveRef.current = true;
    let cancelled = false;
    getIruApiBaseUrl()
      .then((base) => { if (!cancelled && aliveRef.current) setApiBase(base); })
      .catch(() => { if (!cancelled && aliveRef.current) setApiBase(''); });
    return () => { cancelled = true; };
  }, []);

  // Reset pending request state when the API base resolves/changes.
  useEffect(() => {
    pendingReqRef.current += 1;
    setPending(null);
    setPendingMeta(null);
    setPendingError(null);
    setPendingStatus('idle');
    if (!apiBase) setSharedSegment('approved');
    votesRequestedRef.current = '';
  }, [apiBase]);

  const q = query.trim().toLowerCase();

  // Pending queue loader. Retry resets request state and bypasses the local cache.
  const loadPending = useCallback((refresh: boolean) => {
    if (!apiBase) return;
    const reqId = ++pendingReqRef.current;
    setPendingStatus('loading');
    setPendingError(null);
    fetchAtlasPending({ apiBaseUrl: apiBase, refresh })
      .then((res) => {
        if (!aliveRef.current || reqId !== pendingReqRef.current) return;
        if (res) {
          setPending(res.pending);
          setPendingMeta({ generatedAt: res.generatedAt, stale: res.stale });
          setPendingStatus('ready');
          setPendingError(null);
          return;
        }
        // Failure: keep rows already on screen, otherwise fall back to any cached list.
        setPending((prev) => {
          if (prev && prev.length > 0) return prev;
          return readAtlasPendingCache({ apiBaseUrl: apiBase })?.pending ?? prev ?? [];
        });
        setPendingStatus('error');
        setPendingError('Could not load in-review submissions.');
      })
      .catch(() => {
        if (!aliveRef.current || reqId !== pendingReqRef.current) return;
        setPending((prev) => {
          if (prev && prev.length > 0) return prev;
          return readAtlasPendingCache({ apiBaseUrl: apiBase })?.pending ?? prev ?? [];
        });
        setPendingStatus('error');
        setPendingError('Could not load in-review submissions.');
      });
  }, [apiBase]);

  const retryPending = () => {
    // Reset request state, then re-fetch (bypassing the 1h cache).
    pendingReqRef.current += 1;
    setPendingError(null);
    setPendingStatus('loading');
    loadPending(true);
  };

  // Load the in-review queue as soon as the backend config resolves so the Shared badge
  // includes In review counts. Cache-first fetch makes tab re-entries cheap; after a submit
  // or vote invalidates the cached pending list, the next mount/visit picks up fresh rows.
  useEffect(() => {
    if (!apiBase) return;
    if (pendingStatus === 'loading') return;
    loadPending(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiBase, activeTab]);

  // Live votes for approved records (id-based primary, legacy issue fallback + approved feed).
  const approvedVoteIds = useMemo(() => {
    const ids: string[] = [];
    for (const rec of shared) {
      if (rec.submissionId) ids.push(rec.submissionId);
      if (rec.slug) ids.push(rec.slug);
    }
    return [...new Set(ids)].sort();
  }, [shared]);
  const approvedIssueNumbers = useMemo(() => {
    const set = new Set<number>();
    for (const rec of shared) {
      if (typeof rec.issueNumber === 'number' && Number.isInteger(rec.issueNumber) && rec.issueNumber > 0) set.add(rec.issueNumber);
    }
    return [...set].sort((a, b) => a - b);
  }, [shared]);
  const approvedVoteKey = `${approvedVoteIds.join(',')}|${approvedIssueNumbers.join(',')}`;

  useEffect(() => {
    if (activeTab !== 'shared' || !apiBase) return;
    if (approvedVoteIds.length === 0 && approvedIssueNumbers.length === 0) return;
    const requestKey = `${apiBase}|${approvedVoteKey}`;
    if (votesRequestedRef.current === requestKey) return;
    votesRequestedRef.current = requestKey;
    let cancelled = false;
    const merge = (map: Record<string, AtlasVoteEntry> | null) => {
      if (cancelled || !map) return;
      const keys = Object.keys(map);
      if (keys.length === 0) return;
      setLiveVotes((prev) => ({ ...prev, ...map }));
    };
    const fallbackApprovedFeed = () => fetchAtlasApprovedSubmissions({ apiBaseUrl: apiBase }).then((list) => {
      if (cancelled || !list) return;
      const next: Record<string, AtlasVoteEntry> = {};
      for (const item of list) {
        if (!item.votes) continue;
        next[item.id] = item.votes;
        if (item.slug) next[item.slug] = item.votes;
      }
      if (Object.keys(next).length > 0) setLiveVotes((prev) => ({ ...prev, ...next }));
    }).catch(() => {});
    const runIds = () => {
      if (approvedVoteIds.length === 0) return Promise.resolve(false);
      return fetchAtlasVotesByIds(approvedVoteIds, { apiBaseUrl: apiBase })
        .then((map) => {
          if (map && Object.values(map).some((entry) => !entry.error)) {
            merge(map);
            return true;
          }
          // No usable D1 vote entries (e.g. legacy shared records): try the approved feed,
          // then fall back to legacy issue-keyed votes when available.
          return fallbackApprovedFeed().then(() => false);
        })
        .catch(() => false);
    };
    const runIssues = () => {
      if (approvedIssueNumbers.length === 0) return Promise.resolve();
      return fetchAtlasVotes(approvedIssueNumbers, { apiBaseUrl: apiBase })
        .then((map) => { merge(map); })
        .catch(() => {});
    };
    if (approvedVoteIds.length === 0) {
      void runIssues();
    } else {
      void runIds().then((ok) => {
        if (!ok) void runIssues();
      });
    }
  }, [activeTab, apiBase, approvedVoteIds, approvedIssueNumbers, approvedVoteKey]);

  // Refresh receipt statuses from the backend once per Shared visit and whenever the panel opens.
  const refreshReceipts = useCallback(() => {
    if (!apiBase || receipts.length === 0) return;
    syncReceiptsWithBackend(receipts, { apiBaseUrl: apiBase, limit: 12 })
      .then((res) => {
        if (!aliveRef.current || !res.changed) return;
        saveReceipts(res.receipts);
        setReceipts(res.receipts);
      })
      .catch(() => {});
  }, [apiBase, receipts]);

  useEffect(() => {
    if (activeTab !== 'shared' || !apiBase || receipts.length === 0) return;
    const key = `${apiBase}|${receipts.length}`;
    if (receiptsSyncedRef.current === key) return;
    receiptsSyncedRef.current = key;
    refreshReceipts();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, apiBase, receipts.length]);

  // Spec + stage filter options include both approved builds and in-review submissions.
  const specOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rec of shared) {
      const label = sharedSpecLabel(rec);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    if (apiEnabled && pending) {
      for (const item of pending) {
        const label = pendingSpecDisplay(item, index).name;
        counts.set(label, (counts.get(label) ?? 0) + 1);
      }
    }
    return [...counts.entries()].sort((a, b) => (
      (a[0] === 'Any specialization' ? 1 : 0) - (b[0] === 'Any specialization' ? 1 : 0) || a[0].localeCompare(b[0])
    ));
  }, [shared, apiEnabled, pending, index]);

  const stageOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rec of shared) counts.set(rec.stage, (counts.get(rec.stage) ?? 0) + 1);
    if (apiEnabled && pending) {
      for (const item of pending) {
        const st = pendingStage(item);
        if (st) counts.set(st.id, (counts.get(st.id) ?? 0) + 1);
      }
    }
    const order = [...SHARED_STAGE_FILTERS.map((s) => s.id), 'unknown'];
    return [...counts.entries()]
      .sort((a, b) => {
        const ai = order.indexOf(a[0]);
        const bi = order.indexOf(b[0]);
        return (ai === -1 ? order.length : ai) - (bi === -1 ? order.length : bi) || a[0].localeCompare(b[0]);
      })
      .map(([id, count]) => {
        const info = stageFilterFor(id);
        const label = info.label || id;
        return { id, label: `${label}${info.band ? ` · ${info.band}` : ''}`, count };
      });
  }, [shared, apiEnabled, pending]);

  const filteredShared = useMemo(() => {
    return shared.filter((rec) => {
      if (libSpec !== 'all' && sharedSpecLabel(rec) !== libSpec) return false;
      if (libStage !== 'all' && rec.stage !== libStage) return false;
      if (!q) return true;
      const names = rec.build.party
        .flatMap((s) => [s.creatureId, s.fusionId].map((id) => (id ? index.creatureById.get(id)?.name ?? '' : '')))
        .join(' ');
      const haystack = [
        rec.name, rec.buildName, rec.author, rec.credit, sharedSpecLabel(rec), rec.stageLabel,
        rec.description, rec.whenToUse, rec.mandatory, rec.gate, rec.weakness, rec.setup,
        rec.turnOrder, rec.macros, rec.statPriorities, rec.matchups, rec.changelog,
        rec.anointNotes, rec.relicNotes, rec.tags.join(' '), (rec.contentWarnings ?? []).join(' '), names,
      ].filter(Boolean).join(' ').toLowerCase();
      return haystack.includes(q);
    });
  }, [shared, libSpec, libStage, q, index]);

  const sortedShared = useMemo(
    () => sortSharedRecords(filteredShared, sharedSort, liveVotes),
    [filteredShared, sharedSort, liveVotes],
  );

  const pendingRows = useMemo(
    () => (apiEnabled && pending ? sortPendingItems(pending, sharedSort) : []),
    [apiEnabled, pending, sharedSort],
  );

  const filteredPending = useMemo(() => {
    if (!apiEnabled) return [];
    return pendingRows.filter((item) => {
      if (libSpec !== 'all' && pendingSpecDisplay(item, index).name !== libSpec) return false;
      if (libStage !== 'all') {
        const st = pendingStage(item);
        if (!st || st.id !== libStage) return false;
      }
      if (!q) return true;
      return pendingSearchText(item, index).includes(q);
    });
  }, [apiEnabled, pendingRows, libSpec, libStage, q, index]);

  const savedValidation = useMemo(() => {
    const byId = new Map<string, ReturnType<typeof summarizeIssues>>();
    let withErrors = 0;
    let legal = 0;
    let withWarnings = 0;
    for (const b of builds) {
      const sum = summarizeIssues(validateBuild(b, data, index));
      byId.set(b.id, sum);
      if (sum.error > 0) withErrors += 1;
      else legal += 1;
      if (sum.warning > 0) withWarnings += 1;
    }
    return { byId, withErrors, legal, withWarnings };
  }, [builds, data, index]);

  const savedSpecOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const b of builds) {
      const id = b.specializationId && index.specById.has(b.specializationId) ? b.specializationId : 'none';
      counts.set(id, (counts.get(id) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([id, count]) => ({
        id,
        name: id === 'none' ? 'No specialization' : index.specById.get(id)?.name ?? 'Unknown specialization',
        count,
      }))
      .sort((a, b) => (a.id === 'none' ? 1 : 0) - (b.id === 'none' ? 1 : 0) || a.name.localeCompare(b.name));
  }, [builds, index]);

  const filteredBuilds = useMemo(() => {
    const filtered = builds.filter((b) => {
      if (savedSpec !== 'all') {
        const specId = b.specializationId && index.specById.has(b.specializationId) ? b.specializationId : 'none';
        if (specId !== savedSpec) return false;
      }
      if (savedLegality !== 'all') {
        const sum = savedValidation.byId.get(b.id);
        if (!sum) return false;
        if (savedLegality === 'errors' && sum.error === 0) return false;
        if (savedLegality === 'legal' && sum.error > 0) return false;
        if (savedLegality === 'warnings' && sum.warning === 0) return false;
      }
      if (!q) return true;
      const spec = b.specializationId ? index.specById.get(b.specializationId)?.name ?? '' : '';
      const names = b.party
        .flatMap((s) => [s.creatureId, s.fusionId].map((id) => (id ? index.creatureById.get(id)?.name ?? '' : '')))
        .join(' ');
      return `${b.name} ${spec} ${names} ${b.notes}`.toLowerCase().includes(q);
    });
    if (savedSort === 'name') {
      filtered.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })
        || (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    } else {
      filtered.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    }
    return filtered;
  }, [builds, savedSpec, savedLegality, savedSort, savedValidation, q, index]);

  useEffect(() => {
    if (!menuOpenId) return;
    const onDown = (e: MouseEvent) => {
      const el = e.target instanceof Element ? e.target.closest('.card-menu') : null;
      if (!el || el.getAttribute('data-menu-id') !== menuOpenId) setMenuOpenId(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpenId(null);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpenId]);

  useEffect(() => {
    if (!filtersOpen) return;
    const onDown = (e: MouseEvent) => {
      if (filtersRef.current && e.target instanceof Node && !filtersRef.current.contains(e.target)) setFiltersOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFiltersOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [filtersOpen]);

  useEffect(() => {
    setFiltersOpen(false);
    setMenuOpenId(null);
  }, [activeTab]);

  useEffect(() => () => {
    aliveRef.current = false;
    if (titleNavTimer.current != null) window.clearTimeout(titleNavTimer.current);
  }, []);

  const onFile = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      const text = await file.text();
      setImportText(text);
      setImportError(null);
    } catch {
      setImportError('That file could not be read.');
    }
  };

  const onDropFiles = (e: ReactDragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) void onFile(file);
  };

  const beginRename = (build: Build) => {
    setMenuOpenId(null);
    renameActiveRef.current = build.id;
    setRenamingId(build.id);
    setRenameDraft(build.name);
  };

  const cancelRename = () => {
    renameActiveRef.current = null;
    setRenamingId(null);
    setRenameDraft('');
  };

  const commitRename = (build: Build) => {
    if (renameActiveRef.current !== build.id) return;
    renameActiveRef.current = null;
    const next = renameDraft.trim() || 'Untitled build';
    setRenamingId(null);
    setRenameDraft('');
    if (next !== build.name) {
      patchBuild(build.id, { name: next }, { coalesceKey: `rename:${build.id}` });
      setNotice(`Renamed to “${next}”.`);
    }
  };

  const handleTitleClick = (e: ReactMouseEvent<HTMLAnchorElement>, build: Build) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    if (e.detail > 1) {
      if (titleNavTimer.current != null) {
        window.clearTimeout(titleNavTimer.current);
        titleNavTimer.current = null;
      }
      return;
    }
    if (titleNavTimer.current != null) window.clearTimeout(titleNavTimer.current);
    titleNavTimer.current = window.setTimeout(() => {
      titleNavTimer.current = null;
      navigate(`/build/${build.id}`);
    }, 220);
  };

  const handleTitleDoubleClick = (e: ReactMouseEvent<HTMLAnchorElement>, build: Build) => {
    e.preventDefault();
    e.stopPropagation();
    if (titleNavTimer.current != null) {
      window.clearTimeout(titleNavTimer.current);
      titleNavTimer.current = null;
    }
    beginRename(build);
  };

  const uniqueBuildName = (base: string): string => {
    const existing = new Set(builds.map((b) => b.name.toLowerCase()));
    if (!existing.has(base.toLowerCase())) return base;
    let n = 2;
    while (existing.has(`${base} (${n})`.toLowerCase())) n += 1;
    return `${base} (${n})`;
  };

  const copySharedBuild = (record: SharedBuildRecord) => {
    // sharedBuildEntry keeps originSharedId pointing at the approved shared record; importBuild sanitizes and re-ids.
    const entry = sharedBuildEntry(record);
    const created = importBuild({ ...entry.build, name: uniqueBuildName(entry.build.name || record.name) });
    setNotice(`Saved “${created.name}” to Builds.`);
  };

  const handleRemoveReceipt = (receipt: SubmissionReceipt) => {
    const next = removeReceipt(receipt.id);
    setReceipts(next);
    setNotice('Receipt removed.');
  };

  const handleResubmitReceipt = (receipt: SubmissionReceipt) => {
    if (!receipt.buildId || !existingBuildIds.has(receipt.buildId)) return;
    setSubmissionsOpen(false);
    navigate(`/build/${receipt.buildId}/submit?revise=${encodeURIComponent(receipt.id)}`);
  };

  const openSubmissions = () => {
    setReceipts(loadReceipts());
    setSubmissionsOpen(true);
    if (apiBase) refreshReceipts();
  };

  const savedFilterCount = (savedSpec !== 'all' ? 1 : 0) + (savedLegality !== 'all' ? 1 : 0);
  const sharedFilterCount = (libSpec !== 'all' ? 1 : 0) + (libStage !== 'all' ? 1 : 0);
  const filterCount = activeTab === 'shared' ? sharedFilterCount : savedFilterCount;
  const filtersPopoverId = 'home-filters-pop';
  const searchPlaceholder = activeTab === 'shared'
    ? 'Search shared builds, in-review submissions, submitters, specs…'
    : 'Search builds, creatures, specs…';
  const searchLabel = activeTab === 'shared' ? 'Search shared builds' : 'Search builds';
  const filtersLabel = activeTab === 'shared' ? 'Filter shared builds' : 'Filter builds';

  const approvedCount = shared.length;
  const inReviewCount = apiEnabled ? (pending?.length ?? 0) : 0;
  const sharedBadgeCount = approvedCount + inReviewCount;
  const hasAnyBuildData = builds.length > 0
    || (activeTab === 'shared' && (approvedCount > 0 || apiEnabled || receipts.length > 0));
  const submissionsCount = receipts.length;

  const renderSavedEmpty = (): ReactNode => (
    <div className="home-empty">
      <CompactEmpty
        icon={<Bookmark size={16} />}
        title="No builds yet"
        line="Start blank or import a build. Saved builds stay on this device."
      />
    </div>
  );

  const renderSharedEmpty = (): ReactNode => (
    <div className="home-empty">
      <CompactEmpty
        icon={<ShieldCheck size={16} />}
        title={apiEnabled ? 'No approved builds yet' : 'No shared builds yet'}
        line={apiEnabled ? 'Approved community builds appear here.' : 'Approved builds ship in the data snapshot.'}
      />
    </div>
  );

  const renderInReviewEmpty = (): ReactNode => (
    <div className="home-empty">
      <CompactEmpty
        icon={<Inbox size={16} />}
        title="No submissions in review"
        line="Pending submissions appear here while they wait for review."
      />
    </div>
  );

  const renderSharedToolbarSegments = (): ReactNode => (
    <div className="shared-segments-row">
      <div className="shared-segments" role="tablist" aria-label="Shared build status">
        <button
          type="button"
          role="tab"
          aria-selected={activeSegment === 'approved'}
          className={`shared-segment${activeSegment === 'approved' ? ' is-active' : ''}`}
          onClick={() => setSharedSegment('approved')}
        >
          Approved <span className="shared-segment-count">{formatNumber(approvedCount)}</span>
        </button>
        {apiEnabled && (
          <button
            type="button"
            role="tab"
            aria-selected={activeSegment === 'in_review'}
            className={`shared-segment${activeSegment === 'in_review' ? ' is-active' : ''}`}
            onClick={() => setSharedSegment('in_review')}
          >
            In review <span className="shared-segment-count">{formatNumber(inReviewCount)}</span>
            {pendingStatus === 'loading' && <RefreshCw size={11} className="spin" aria-hidden="true" />}
          </button>
        )}
      </div>
      <div className="shared-segments-actions">
        <button
          type="button"
          className="btn btn-sm btn-ghost home-submissions-btn"
          onClick={openSubmissions}
          title="Local submission receipts on this device"
        >
          <Inbox size={12} aria-hidden="true" /> Submissions{submissionsCount > 0 ? ` (${formatNumber(submissionsCount)})` : ''}
        </button>
      </div>
    </div>
  );

  return (
    <div className="home">
      <div className="page-wrap">
        <header className="home-head">
          <h1 className="sr-only">Builds</h1>
          <div className="home-tb-row home-tb-row1">
            <div className="home-tabs" role="tablist" aria-label="Builds and shared builds">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'saved'}
                className={`home-tab${activeTab === 'saved' ? ' is-active' : ''}`}
                onClick={() => selectTab('saved')}
              >
                <Bookmark size={12} aria-hidden="true" /> Builds <span className="home-tab-count">{formatNumber(builds.length)}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'shared'}
                className={`home-tab${activeTab === 'shared' ? ' is-active' : ''}`}
                onClick={() => selectTab('shared')}
                title="Approved community builds and in-review submissions"
              >
                <ShieldCheck size={12} aria-hidden="true" /> Shared <span className="home-tab-count">{formatNumber(sharedBadgeCount)}</span>
              </button>
            </div>
            <HomeHeadActions onImport={openImport} onNew={startNewBuild} />
          </div>

          {hasAnyBuildData && (
            <div className="home-tb-row home-tb-row2">
              <div className="obs-field-wrap home-search">
                <Search size={13} aria-hidden="true" />
                <input
                  type="search"
                  placeholder={searchPlaceholder}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label={searchLabel}
                />
              </div>
              {(activeTab === 'shared' || builds.length > 0) && (
                <div className="home-controls">
                  {activeTab === 'saved' && (
                    <select
                      className="obs-field obs-field-sm home-sort"
                      value={savedSort}
                      onChange={(e) => setSavedSort(e.target.value as 'updated' | 'name')}
                      aria-label="Sort saved builds"
                      title="Sort saved builds"
                    >
                      <option value="updated">Recently updated</option>
                      <option value="name">Name (A–Z)</option>
                    </select>
                  )}
                  {activeTab === 'shared' && (
                    <select
                      className="obs-field obs-field-sm home-sort home-shared-sort"
                      value={sharedSort}
                      onChange={(e) => setSharedSort(e.target.value as SharedSort)}
                      aria-label="Sort shared builds"
                      title="Sort approved and in-review submissions"
                    >
                      <option value="default">Curated order</option>
                      <option value="most-upvoted">Most upvoted</option>
                    </select>
                  )}
                  <div className="home-filters" ref={filtersRef}>
                    <button
                      type="button"
                      className={`btn btn-sm btn-ghost home-filters-btn${filtersOpen ? ' is-open' : ''}${filterCount > 0 ? ' has-filters' : ''}`}
                      aria-haspopup="dialog"
                      aria-expanded={filtersOpen}
                      aria-controls={filtersPopoverId}
                      onClick={() => setFiltersOpen((v) => !v)}
                      title={filtersLabel}
                    >
                      <SlidersHorizontal size={12} aria-hidden="true" />
                      <span>Filters{filterCount > 0 ? ` (${filterCount})` : ''}</span>
                      <ChevronDown size={12} aria-hidden="true" className="home-filters-chev" />
                    </button>
                    {filtersOpen && (
                      <div className="home-filters-pop" id={filtersPopoverId} role="dialog" aria-label={filtersLabel}>
                        {activeTab === 'shared' ? (
                          <>
                            <label className="lib-filter-field">
                              <span>Specialization</span>
                              <select
                                className="obs-field obs-field-sm"
                                value={libSpec}
                                onChange={(e) => setLibSpec(e.target.value)}
                                aria-label="Filter shared builds by specialization"
                              >
                                <option value="all">All specializations ({formatNumber(approvedCount + inReviewCount)})</option>
                                {specOptions.map(([name, count]) => (
                                  <option key={name} value={name}>{name} ({formatNumber(count)})</option>
                                ))}
                              </select>
                            </label>
                            <label className="lib-filter-field">
                              <span>Stage</span>
                              <select
                                className="obs-field obs-field-sm"
                                value={libStage}
                                onChange={(e) => setLibStage(e.target.value)}
                                aria-label="Filter shared builds by stage"
                              >
                                <option value="all">All stages ({formatNumber(approvedCount + inReviewCount)})</option>
                                {stageOptions.map((s) => (
                                  <option key={s.id} value={s.id}>{s.label} ({formatNumber(s.count)})</option>
                                ))}
                              </select>
                            </label>
                            <div className="home-filters-foot">
                              <span className="lib-count">
                                Showing <strong>{formatNumber(activeSegment === 'approved' ? Math.min(libVisible, filteredShared.length) : Math.min(pendingVisible, filteredPending.length))}</strong> of <strong>{formatNumber(activeSegment === 'approved' ? filteredShared.length : filteredPending.length)}</strong>
                              </span>
                              {sharedFilterCount > 0 && (
                                <button type="button" className="link-btn" onClick={clearSharedFilters}>Clear filters</button>
                              )}
                            </div>
                          </>
                        ) : (
                          <>
                            <label className="lib-filter-field">
                              <span>Specialization</span>
                              <select
                                className="obs-field obs-field-sm"
                                value={savedSpec}
                                onChange={(e) => setSavedSpec(e.target.value)}
                                aria-label="Filter saved builds by specialization"
                              >
                                <option value="all">All specializations ({formatNumber(builds.length)})</option>
                                {savedSpecOptions.map((s) => (
                                  <option key={s.id} value={s.id}>{s.name} ({formatNumber(s.count)})</option>
                                ))}
                              </select>
                            </label>
                            <label className="lib-filter-field">
                              <span>Legality</span>
                              <select
                                className="obs-field obs-field-sm"
                                value={savedLegality}
                                onChange={(e) => setSavedLegality(e.target.value as 'all' | 'errors' | 'legal' | 'warnings')}
                                aria-label="Filter saved builds by legality"
                              >
                                <option value="all">All builds ({formatNumber(builds.length)})</option>
                                <option value="errors">Has errors ({formatNumber(savedValidation.withErrors)})</option>
                                <option value="legal">Legal ({formatNumber(savedValidation.legal)})</option>
                                <option value="warnings">Has warnings ({formatNumber(savedValidation.withWarnings)})</option>
                              </select>
                            </label>
                            <div className="home-filters-foot">
                              <span className="lib-count">
                                Showing <strong>{formatNumber(filteredBuilds.length)}</strong> of <strong>{formatNumber(builds.length)}</strong>
                              </span>
                              {savedFilterCount > 0 && (
                                <button type="button" className="link-btn" onClick={clearSavedFilters}>Clear filters</button>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                  {activeTab === 'saved' && builds.length > 0 && (
                    <span className="home-res-count">
                      Showing <strong>{formatNumber(filteredBuilds.length)}</strong> of <strong>{formatNumber(builds.length)}</strong>
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </header>

        {activeTab === 'shared' ? (
          <main className="lib-panel shared-panel" role="tabpanel" aria-label="Shared">
            {renderSharedToolbarSegments()}
            {activeSegment === 'approved' ? (
              approvedCount === 0 ? renderSharedEmpty() : filteredShared.length === 0 ? (
                <div className="home-empty">
                  <CompactEmpty
                    icon={<Search size={16} />}
                    title="No shared builds match"
                    line="Try another filter or search."
                  />
                  <div className="home-empty-action"><button type="button" className="btn btn-sm" onClick={clearSharedFilters}>Clear filters</button></div>
                </div>
              ) : (
                <>
                  <div className="hl-table hl-shared-table" role="table" aria-label="Approved shared builds">
                    <SharedTableHead />
                    <div className="hl-tbody" role="rowgroup">
                      {sortedShared.slice(0, libVisible).map((rec, i) => (
                        <SharedBuildRow
                          key={rec.id}
                          rec={rec}
                          tiles={sharedPartyTiles(rec, index)}
                          position={i}
                          vote={mergedVoteForShared(rec, liveVotes)}
                          onSaveCopy={copySharedBuild}
                        />
                      ))}
                    </div>
                  </div>
                  {sortedShared.length > libVisible && (
                    <div className="lib-more">
                      <button type="button" className="btn" onClick={() => setLibVisible((v) => v + LIB_PAGE)}>
                        Show {LIB_PAGE} more <ChevronRight size={13} aria-hidden="true" />
                      </button>
                      <span>Showing {formatNumber(Math.min(libVisible, sortedShared.length))} of {formatNumber(sortedShared.length)} shared builds</span>
                    </div>
                  )}
                </>
              )
            ) : (
              <>
                {pendingError && (
                  <div className="pending-inline-error" role="alert">
                    <AlertTriangle size={13} aria-hidden="true" />
                    <span>{pendingError}{pending && pending.length > 0 ? ' Showing saved rows.' : ''}</span>
                    <button
                      type="button"
                      className="btn btn-sm btn-gold pending-retry-btn"
                      onClick={retryPending}
                      disabled={pendingStatus === 'loading'}
                    >
                      <RefreshCw size={11} aria-hidden="true" /> {pendingStatus === 'loading' ? 'Retrying…' : 'Retry'}
                    </button>
                  </div>
                )}
                {pendingMeta?.stale && (
                  <div className="pending-stale-line" role="status">
                    <AlertTriangle size={12} aria-hidden="true" /> Showing the last cached in-review list.
                    <button type="button" className="link-btn" onClick={retryPending} disabled={pendingStatus === 'loading'}>Retry</button>
                  </div>
                )}
                {pending === null && pendingStatus === 'loading' ? (
                  <div className="home-empty">
                    <CompactEmpty icon={<RefreshCw size={16} className="spin" />} title="Loading in review" line="Fetching pending submissions." />
                  </div>
                ) : (pending?.length ?? 0) === 0 ? (
                  pendingError ? (
                    <div className="home-empty">
                      <CompactEmpty icon={<AlertTriangle size={16} />} title="In review unavailable" line="Could not load pending submissions." />
                      <div className="home-empty-action">
                        <button type="button" className="btn btn-sm btn-gold" onClick={retryPending}>
                          <RefreshCw size={12} aria-hidden="true" /> Retry
                        </button>
                      </div>
                    </div>
                  ) : renderInReviewEmpty()
                ) : filteredPending.length === 0 ? (
                  <div className="home-empty">
                    <CompactEmpty icon={<Search size={16} />} title="No in-review builds match" line="Try another filter or search." />
                    <div className="home-empty-action"><button type="button" className="btn btn-sm" onClick={clearSharedFilters}>Clear filters</button></div>
                  </div>
                ) : (
                  <>
                    <div className="hl-table hl-shared-table hl-pending-table" role="table" aria-label="Submissions in review">
                      <PendingTableHead />
                      <div className="hl-tbody" role="rowgroup">
                        {filteredPending.slice(0, pendingVisible).map((item, i) => (
                          <PendingRow
                            key={item.id ?? item.submissionId ?? item.issueNumber ?? i}
                            item={item}
                            index={index}
                            position={i}
                            onDetails={(entry) => navigate(`/shared/${encodeURIComponent(entry.slug || entry.submissionId || (entry.id ?? ''))}`)}
                          />
                        ))}
                      </div>
                    </div>
                    {filteredPending.length > pendingVisible && (
                      <div className="lib-more">
                        <button type="button" className="btn" onClick={() => setPendingVisible((v) => v + LIB_PAGE)}>
                          Show {LIB_PAGE} more <ChevronRight size={13} aria-hidden="true" />
                        </button>
                        <span>Showing {formatNumber(Math.min(pendingVisible, filteredPending.length))} of {formatNumber(filteredPending.length)} in-review submissions</span>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </main>
        ) : (
          <main className="builds-panel" role="tabpanel" aria-label="Builds">
            {builds.length === 0 ? renderSavedEmpty() : filteredBuilds.length === 0 ? (
              <div className="home-empty">
                <CompactEmpty icon={<Search size={16} />} title="No builds match" line="Try another filter or search." />
                <div className="home-empty-action"><button type="button" className="btn btn-sm" onClick={clearSavedFilters}>Clear filters</button></div>
              </div>
            ) : (
              <div className="hl-table hl-saved-table" role="table" aria-label="Builds">
                <SavedTableHead />
                <div className="hl-tbody" role="rowgroup">
                  {filteredBuilds.map((b, i) => {
                    const sum = savedValidation.byId.get(b.id) ?? { error: 0, warning: 0, info: 0 };
                    const spec = b.specializationId ? index.specById.get(b.specializationId) : null;
                    return (
                      <SavedBuildRow
                        key={b.id}
                        build={b}
                        sum={sum}
                        originInfo={savedOriginInfo(data, b)}
                        submissionStatus={submissionStatuses.get(b.id) ?? null}
                        tiles={savedPartyTiles(b, index)}
                        specName={spec?.name ?? 'No specialization'}
                        position={i}
                        isRenaming={renamingId === b.id}
                        menuOpen={menuOpenId === b.id}
                        renameDraft={renameDraft}
                        onRenameDraft={setRenameDraft}
                        onBeginRename={beginRename}
                        onCommitRename={commitRename}
                        onCancelRename={cancelRename}
                        onTitleClick={handleTitleClick}
                        onTitleDoubleClick={handleTitleDoubleClick}
                        onToggleMenu={(build) => setMenuOpenId((cur) => (cur === build.id ? null : build.id))}
                        onCloseMenu={() => setMenuOpenId(null)}
                        onShare={(build) => setShareTarget(build)}
                        onDuplicate={(build) => {
                          const copy = duplicateBuild(build.id);
                          if (copy) setNotice(`Duplicated as “${copy.name}”.`);
                        }}
                        onExport={(build) => {
                          downloadJson(build);
                          setNotice('Build exported as JSON.');
                        }}
                        onDelete={(build) => setDeleteTarget(build)}
                      />
                    );
                  })}
                </div>
              </div>
            )}
          </main>
        )}
      </div>

      {/* Local submission receipts panel */}
      <Modal
        open={submissionsOpen}
        onClose={() => setSubmissionsOpen(false)}
        title="Submissions"
        subtitle="Receipts on this device — status, reviewer notes, links and revisions."
        size="lg"
      >
        <SubmissionsPanel
          receipts={receipts}
          sharedBuilds={sharedLike}
          existingBuildIds={existingBuildIds}
          onRemove={handleRemoveReceipt}
          onResubmit={handleResubmitReceipt}
          onClose={() => setSubmissionsOpen(false)}
        />
      </Modal>

      <Modal
        open={importOpen}
        onClose={closeImport}
        title="Import build"
        subtitle="Paste a share code, a full share link, or an exported .atlas.json file."
        size="md"
      >
        <div className="stack">
          <label
            className={`import-drop${dragActive ? ' is-dragging' : ''}`}
            htmlFor="build-file"
            onDragEnter={(e) => {
              e.preventDefault();
              dragDepth.current += 1;
              setDragActive(true);
            }}
            onDragOver={(e) => {
              e.preventDefault();
              if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
              if (!dragActive) setDragActive(true);
            }}
            onDragLeave={(e) => {
              e.preventDefault();
              dragDepth.current = Math.max(0, dragDepth.current - 1);
              if (dragDepth.current === 0) setDragActive(false);
            }}
            onDrop={onDropFiles}
          >
            <FileJson size={18} aria-hidden="true" />
            <div>
              <strong>{dragActive ? 'Drop file to load it' : 'Drag & drop or choose a file'}</strong>
              <span>JSON export from Siralim Atlas (.atlas.json)</span>
            </div>
            <input
              id="build-file"
              ref={fileRef}
              type="file"
              accept=".json,.atlas.json,application/json,text/plain"
              className="sr-only"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onFile(file);
                e.target.value = '';
              }}
            />
            <span className="btn btn-sm">Browse</span>
          </label>
          <div className="rule-labelled"><span>or paste</span></div>
          <textarea
            className="input import-textarea obs-field"
            rows={6}
            placeholder="Paste SA1… code, https://…/#/import/SA1… link, or JSON…"
            value={importText}
            onChange={(e) => { setImportText(e.target.value); setImportError(null); }}
            spellCheck={false}
            aria-label="Build code, share link, or JSON"
          />
          {importError && <div className="form-error" role="alert"><AlertTriangle size={13} aria-hidden="true" /> {importError}</div>}
          <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-ghost" onClick={closeImport}>Cancel</button>
            <button type="button" className="btn btn-primary" onClick={() => tryImport(importText)} disabled={!importText.trim()}>
              <Upload size={13} aria-hidden="true" /> Import build
            </button>
          </div>
        </div>
      </Modal>

      <ShareBuildModal
        build={shareTarget}
        open={!!shareTarget}
        onClose={() => setShareTarget(null)}
        onNotice={(message) => setNotice(message)}
      />

      <Modal
        open={!!deleteTarget}
        onClose={() => setDeleteTarget(null)}
        title="Delete this build?"
        size="sm"
      >
        <p className="muted">“{deleteTarget?.name}” will be removed from Builds on this device. Submission receipts stay. Export a build copy first to keep it.</p>
        <div className="row-wrap" style={{ justifyContent: 'flex-end', marginTop: 12, gap: 5 }}>
          <button type="button" className="btn btn-ghost" onClick={() => setDeleteTarget(null)}>Cancel</button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => {
              if (deleteTarget) {
                deleteBuild(deleteTarget.id);
                setNotice(`Deleted “${deleteTarget.name}”.`);
              }
              setDeleteTarget(null);
            }}
          >
            <Trash2 size={13} aria-hidden="true" /> Delete build
          </button>
        </div>
      </Modal>

      {notice && <div className="toast" role="status"><CheckCircle2 size={13} aria-hidden="true" /> {notice}</div>}
    </div>
  );
}
