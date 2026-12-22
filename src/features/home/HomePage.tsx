import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, ArrowUpRight, BarChart3, Bookmark, CheckCircle2, ChevronDown, ChevronRight, Copy,
  Download, ExternalLink, FileJson, FileText, FlaskConical, GraduationCap, MoreHorizontal, Pencil, Plus, RefreshCw, Scale, Search, Send, Share2,
  ShieldCheck, SlidersHorizontal, Sparkles, Trash2, Upload, XCircle,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { selectedPerksInOrder } from '../../lib/perkOrder';
import { decodeBuild } from '../../lib/codec';
import {
  SHARED_STAGE_FILTERS, sharedBuildEntry, sharedBuildById, sharedBuildsOf, sharedOriginOf, sharedSpecLabel,
  stageFilterFor,
} from '../../lib/sharedBuilds';
import { buildsShareLoadout } from '../../lib/stagePresets';
import {
  findApprovedSharedBuildForReceipts,
  loadReceipts,
  sharedBuildsList,
  type SubmissionReceipt,
} from '../../lib/submissions';
import {
  fetchAtlasPending,
  fetchAtlasVote,
  fetchAtlasVotes,
  getIruApiBaseUrl,
  type AtlasVoteEntry,
  type PendingSubmission,
} from '../../lib/iruApi';
import type { AppData, Build, SharedBuildRecord } from '../../lib/types';
import { CreatureSprite, EmptyState, Modal } from '../../components/ui';
import { Chip, EmptyDiorama } from '../../components/obsidian';
import { GameIcon } from '../../components/GameIcon';
import { ShareBuildModal } from '../../components/ShareBuildModal';
import { formatDate, formatNumber } from '../../lib/format';
import { MiniParty, savedPartyTiles, sharedPartyTiles, type SavedTile } from './PartyStrip';
import {
  EvidenceBlock,
  PendingDetail,
  PendingRow,
  PendingTableHead,
  RevisionBadge,
  RevisionDetails,
  VoteBadge,
  VoteSection,
} from './SharedCommunity';
import {
  humanizeVoteError,
  issueUrlForShared,
  isValidIssueNumber,
  liveVoteForIssue,
  mergeVoteForRecord,
  pendingCommentarySubtitle,
  pendingDisplayTitle,
  pendingSearchText,
  sortPendingItems,
  sortSharedRecords,
  tagLabel,
  type SharedSort,
  type VoteView,
} from './communityHelpers';
import './home.css';

export { MiniParty, savedPartyTiles, sharedPartyTiles } from './PartyStrip';

type HomeTab = 'saved' | 'shared';
export type SavedSubmissionStatus = 'In review' | 'Approved';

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
 * Local submission status per saved build id, from `siralim-atlas.submissions.v1` receipts.
 * Receipts switch to Approved when Shared builds include the same submission id.
 */
export function savedSubmissionStatuses(
  data: AppData,
  builds: readonly Build[],
  receipts: readonly SubmissionReceipt[] = loadReceipts(),
): Map<string, SavedSubmissionStatus> {
  const out = new Map<string, SavedSubmissionStatus>();
  if (receipts.length === 0 || builds.length === 0) return out;
  const buildIds = new Set(builds.map((b) => b.id));
  const approved = findApprovedSharedBuildForReceipts(receipts, sharedBuildsList(data));
  for (const receipt of receipts) {
    const buildId = receipt.buildId;
    if (!buildId || !buildIds.has(buildId)) continue;
    const status: SavedSubmissionStatus = approved.has(receipt.id) ? 'Approved' : 'In review';
    if (out.get(buildId) !== 'Approved') out.set(buildId, status);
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

/** Only https links are rendered as clickable provenance. */
function safeHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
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

/** One Saved builds row: dense single-line table row with mini party sprites and More menu. */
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
        title="Submit, Share, Optimize, Upgrade, Compare, Duplicate, Export JSON, Delete"
        onClick={() => onToggleMenu(b)}
      >
        <MoreHorizontal size={14} aria-hidden="true" />
      </button>
      {menuOpen && (
        <div className="card-menu-pop" id={`saved-card-menu-${b.id}`} role="menu" aria-label={`More actions for ${b.name}`}>
          <Link
            role="menuitem"
            to={`/build/${b.id}/submit`}
            className="card-menu-item home-submit-link"
            title="Submit this build for owner review"
            aria-label={`Submit ${b.name} for review`}
            onClick={onCloseMenu}
          >
            <Send size={12} aria-hidden="true" /><span>Submit for review</span>
          </Link>
          <button
            type="button"
            role="menuitem"
            className="card-menu-item"
            onClick={() => { onCloseMenu(); onShare(b); }}
          >
            <Share2 size={12} aria-hidden="true" /><span>Share</span>
          </button>
          <Link role="menuitem" to={`/build/${b.id}/optimize`} className="card-menu-item" onClick={onCloseMenu}>
            <FlaskConical size={12} aria-hidden="true" /><span>Optimize</span>
          </Link>
          <Link role="menuitem" to={`/build/${b.id}/upgrade`} className="card-menu-item home-upgrade-link" onClick={onCloseMenu}>
            <ArrowUpRight size={12} aria-hidden="true" /><span>Upgrade plan</span>
          </Link>
          <Link role="menuitem" to={`/build/${b.id}/compare`} className="card-menu-item" onClick={onCloseMenu}>
            <Scale size={12} aria-hidden="true" /><span>Compare</span>
          </Link>
          <div className="card-menu-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="card-menu-item"
            onClick={() => { onCloseMenu(); onDuplicate(b); }}
          >
            <Copy size={12} aria-hidden="true" /><span>Duplicate</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className="card-menu-item"
            onClick={() => { onCloseMenu(); onExport(b); }}
          >
            <Download size={12} aria-hidden="true" /><span>Export JSON</span>
          </button>
          <div className="card-menu-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="card-menu-item is-danger"
            onClick={() => { onCloseMenu(); onDelete(b); }}
          >
            <Trash2 size={12} aria-hidden="true" /><span>Delete</span>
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
            tone={submissionStatus === 'Approved' ? 'success' : 'gold'}
            className={`h-badge hl-chip hl-submission-chip${submissionStatus === 'Approved' ? ' is-approved' : ' is-in-review'}`}
            title={submissionStatus === 'Approved'
              ? 'A receipt on this device matches an approved Shared build'
              : 'Submitted from this device; awaiting review'}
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
          <Link
            to={`/build/${b.id}/playbook`}
            className="btn btn-sm btn-ghost home-playbook-link"
            title="Open the printable Playbook (sheet + acquisition guide)"
            aria-label={`Playbook for ${b.name}`}
          >
            <FileText size={12} aria-hidden="true" /><span className="home-act-label">Playbook</span>
          </Link>
          <Link
            to={`/build/${b.id}/numbers`}
            className="btn btn-sm btn-ghost home-numbers-link"
            title="Open Numbers: simulated damage and coverage"
            aria-label={`Numbers for ${b.name}`}
          >
            <BarChart3 size={12} aria-hidden="true" /><span className="home-act-label">Numbers</span>
          </Link>
          {menu}
        </div>
      </div>
    </article>
  );
}

export interface SharedBuildRowProps {
  rec: SharedBuildRecord;
  tiles: SavedTile[];
  position: number;
  /** Merged live/snapshot vote view; defaults to the shard snapshot reactions. */
  vote?: VoteView | null;
  onDetails: (rec: SharedBuildRecord) => void;
  onSaveCopy: (rec: SharedBuildRecord) => void;
}

/** One Shared builds row: dense table row with approved badge, vote badge, meta and mini party. */
export function SharedBuildRow({ rec, tiles, position, vote, onDetails, onSaveCopy }: SharedBuildRowProps) {
  const stageLabel = stageFilterFor(rec.stage).label || rec.stage;
  const author = rec.author || rec.credit || 'Unknown submitter';
  const reviewer = rec.reviewer || 'site owner';
  const approvedDate = formatDate(rec.approvedAt || rec.reviewedAt);
  const partyBadge = sharedPartyBadge(rec);
  const count = sharedCreatureCount(rec);
  const specLabel = sharedSpecLabel(rec);
  const shownVote = vote !== undefined ? vote : mergeVoteForRecord(rec, null);
  return (
    <article
      className="hl-row hl-tr hl-shared-row shared-row"
      role="row"
      data-shared-id={rec.id}
      style={{ '--i': position } as CSSProperties}
    >
      <div className="hl-cell hl-col-name" role="cell">
        <button
          type="button"
          className="lib-row-name hl-name-link"
          onClick={() => onDetails(rec)}
          title="Open shared build details"
        >
          {rec.name}
        </button>
        <span className="approved-badge" title={`Reviewed and approved by ${reviewer}`}>
          <ShieldCheck size={10} aria-hidden="true" /> Approved build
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
        <VoteBadge vote={shownVote} onClick={() => onDetails(rec)} />
      </div>

      <div className="hl-cell hl-col-stage" role="cell">
        <span className={`stage-tag stage-${rec.stage}`}>{stageLabel}</span>
        {rec.rd != null && (
          <span className="depth-tag" title="Tested Realm Depth reported by the submitter">RD {rec.rd}</span>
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
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => onDetails(rec)}>Details</button>
          <button type="button" className="btn btn-sm btn-gold" onClick={() => onSaveCopy(rec)}>Save a copy</button>
        </div>
      </div>
    </article>
  );
}

/** Home toolbar actions: Tutorial link, Import and New build (Submit is a per-build action). */
export function HomeHeadActions({ onImport, onNew }: { onImport: () => void; onNew: () => void }) {
  return (
    <div className="section-actions home-head-actions">
      <Link
        to="/tutorial"
        className="btn btn-sm btn-ghost home-tutorial-link"
        aria-label="Open the Tutorial"
        title="Tutorial: feature tour and walkthrough"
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

export function HomePage() {
  const { data, index } = useAppData();
  const { builds, createBuild, importBuild, deleteBuild, duplicateBuild, patchBuild } = useBuilds();
  const navigate = useNavigate();
  const { code } = useParams<{ code?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const shared = useMemo(() => sharedBuildsOf(data), [data]);
  const submissionStatuses = useMemo(() => savedSubmissionStatuses(data, builds), [data, builds]);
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
  const [libVisible, setLibVisible] = useState(LIB_PAGE);
  const [detail, setDetail] = useState<SharedBuildRecord | null>(null);
  const [pendingDetailIssue, setPendingDetailIssue] = useState<number | null>(null);
  const [apiBase, setApiBase] = useState('');
  const [liveVotes, setLiveVotes] = useState<Record<string, AtlasVoteEntry>>({});
  const [pending, setPending] = useState<PendingSubmission[] | null>(null);
  const [pendingMeta, setPendingMeta] = useState<{ generatedAt: string; stale: boolean } | null>(null);
  const [pendingRefreshing, setPendingRefreshing] = useState(false);
  const [pendingRefreshError, setPendingRefreshError] = useState<string | null>(null);
  const [refreshingIssue, setRefreshingIssue] = useState<number | null>(null);
  const [voteRefreshError, setVoteRefreshError] = useState<string | null>(null);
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
  const sharedVotesRequestedRef = useRef('');
  const pendingRequestedRef = useRef(false);

  const activeTab: HomeTab = tab;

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

  const sharedParam = searchParams.get('shared');
  useEffect(() => {
    if (!sharedParam) return;
    const record = sharedBuildById(data, sharedParam);
    if (record) {
      setTab('shared');
      setDetail(record);
    } else {
      setNotice('Build not found.');
    }
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.delete('shared');
      return next;
    }, { replace: true });
  }, [sharedParam, data, setSearchParams]);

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

  useEffect(() => { setLibVisible(LIB_PAGE); }, [query, libSpec, libStage, sharedSort, activeTab]);

  // Read api-config.json once; empty/unreachable = static snapshot-only mode.
  useEffect(() => {
    aliveRef.current = true;
    let cancelled = false;
    getIruApiBaseUrl()
      .then((base) => { if (!cancelled && aliveRef.current) setApiBase(base); })
      .catch(() => { if (!cancelled && aliveRef.current) setApiBase(''); });
    return () => { cancelled = true; };
  }, []);

  const q = query.trim().toLowerCase();

  const approvedIssueNumbers = useMemo(() => {
    const set = new Set<number>();
    for (const rec of shared) {
      if (isValidIssueNumber(rec.issueNumber)) set.add(rec.issueNumber);
    }
    return [...set].sort((a, b) => a - b);
  }, [shared]);
  const approvedIssueKey = approvedIssueNumbers.join(',');

  // Live votes + pending queue load when the Shared tab is visited and a backend is configured.
  useEffect(() => {
    if (activeTab !== 'shared' || !apiBase) return;
    const voteKey = `${apiBase}|${approvedIssueKey}`;
    if (approvedIssueKey && sharedVotesRequestedRef.current !== voteKey) {
      sharedVotesRequestedRef.current = voteKey;
      const numbers = approvedIssueNumbers;
      fetchAtlasVotes(numbers, { apiBaseUrl: apiBase })
        .then((map) => {
          if (aliveRef.current && map) setLiveVotes((prev) => ({ ...prev, ...map }));
        })
        .catch(() => {});
    }
    if (!pendingRequestedRef.current) {
      pendingRequestedRef.current = true;
      fetchAtlasPending({ apiBaseUrl: apiBase })
        .then((res) => {
          if (!aliveRef.current) return;
          if (res) {
            setPending(res.pending);
            setPendingMeta({ generatedAt: res.generatedAt, stale: res.stale });
          } else {
            setPending(null);
          }
        })
        .catch(() => {
          if (aliveRef.current) setPending(null);
        });
    }
  }, [activeTab, apiBase, approvedIssueKey, approvedIssueNumbers]);

  const pendingDetail = useMemo(
    () => (pendingDetailIssue != null && pending
      ? pending.find((item) => item.issueNumber === pendingDetailIssue) ?? null
      : null),
    [pending, pendingDetailIssue],
  );

  useEffect(() => {
    setVoteRefreshError(null);
  }, [detail, pendingDetailIssue]);

  const specOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rec of shared) {
      const label = sharedSpecLabel(rec);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => (
      (a[0] === 'Any specialization' ? 1 : 0) - (b[0] === 'Any specialization' ? 1 : 0) || a[0].localeCompare(b[0])
    ));
  }, [shared]);

  const stageOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rec of shared) counts.set(rec.stage, (counts.get(rec.stage) ?? 0) + 1);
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
  }, [shared]);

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

  // Close the filter popover whenever the active tab changes by any route (deep link, shared modal).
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

  const copySharedBuild = (record: SharedBuildRecord, mode: 'save' | 'workbench' | 'playbook' | 'numbers') => {
    // sharedBuildEntry keeps originSharedId pointing at the approved shared record; importBuild sanitizes and re-ids.
    const entry = sharedBuildEntry(record);
    const created = importBuild({ ...entry.build, name: uniqueBuildName(entry.build.name || record.name) });
    setDetail(null);
    if (mode === 'workbench') {
      navigate(`/build/${created.id}`);
    } else if (mode === 'playbook') {
      navigate(`/build/${created.id}/playbook`);
    } else if (mode === 'numbers') {
      navigate(`/build/${created.id}/numbers`);
    } else {
      setNotice(`Saved “${created.name}” to Builds.`);
      setTab('saved');
      setTabParam('saved');
      setQuery('');
      setSavedSpec('all');
      setSavedLegality('all');
      setLibSpec('all');
      setLibStage('all');
    }
  };

  const openSharedDetail = (record: SharedBuildRecord) => {
    setVoteRefreshError(null);
    setDetail(record);
  };

  const openPendingDetail = (item: PendingSubmission) => {
    setVoteRefreshError(null);
    setPendingDetailIssue(item.issueNumber);
  };

  const refreshIssueVotes = async (issueNumber: number) => {
    if (!apiBase) return;
    setRefreshingIssue(issueNumber);
    setVoteRefreshError(null);
    try {
      const entry = await fetchAtlasVote(issueNumber, { refresh: true, apiBaseUrl: apiBase });
      if (!aliveRef.current) return;
      if (!entry) {
        setVoteRefreshError('Could not refresh votes. Showing the last known counts.');
        return;
      }
      if (entry.error) {
        setVoteRefreshError(`Could not refresh votes (${humanizeVoteError(entry.error)}). Showing the last known counts.`);
        return;
      }
      setLiveVotes((prev) => ({ ...prev, [String(issueNumber)]: entry }));
      setPending((prev) => (prev
        ? prev.map((item) => (item.issueNumber === issueNumber ? { ...item, votes: entry } : item))
        : prev));
    } catch {
      if (aliveRef.current) setVoteRefreshError('Could not refresh votes. Showing the last known counts.');
    } finally {
      if (aliveRef.current) setRefreshingIssue((cur) => (cur === issueNumber ? null : cur));
    }
  };

  const refreshPendingList = async () => {
    if (!apiBase) return;
    setPendingRefreshing(true);
    setPendingRefreshError(null);
    try {
      const res = await fetchAtlasPending({ refresh: true, apiBaseUrl: apiBase });
      if (!aliveRef.current) return;
      if (!res) {
        setPendingRefreshError('Could not refresh the in-review list. Showing the last known list.');
        return;
      }
      setPending(res.pending);
      setPendingMeta({ generatedAt: res.generatedAt, stale: res.stale });
    } catch {
      if (aliveRef.current) setPendingRefreshError('Could not refresh the in-review list. Showing the last known list.');
    } finally {
      if (aliveRef.current) setPendingRefreshing(false);
    }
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
  const pendingRows = useMemo(() => sortPendingItems(pending ?? [], sharedSort), [pending, sharedSort]);
  const visiblePending = useMemo(() => {
    if (!q) return pendingRows;
    return pendingRows.filter((item) => pendingSearchText(item, index).includes(q));
  }, [pendingRows, q, index]);
  const hasAnyBuildData = builds.length > 0
    || shared.length > 0
    || (activeTab === 'shared' && (!!apiBase || (pending?.length ?? 0) > 0));
  const sharedEmptyOnline = !!apiBase || (pending !== null && pending.length > 0);

  const renderSavedEmpty = (): ReactNode => (
    <div className="home-empty">
      <EmptyDiorama
        title="No builds yet"
        line="Builds stay on this device. Start blank or import a build."
        actions={(
          <div className="row-wrap home-empty-actions">
            <button type="button" className="btn btn-primary" onClick={startNewBuild}>
              <Plus size={13} aria-hidden="true" /> New build
            </button>
            <button type="button" className="btn" onClick={openImport}>
              <Upload size={13} aria-hidden="true" /> Import build
            </button>
          </div>
        )}
      />
    </div>
  );

  const renderSharedEmpty = (): ReactNode => (
    <div className="home-empty">
      {sharedEmptyOnline ? (
        <EmptyDiorama
          title="No approved community builds yet"
          line="Open submissions appear under In review while they wait for review."
        />
      ) : (
        <EmptyDiorama
          title="No shared builds yet"
          line="Approved community builds appear here after review."
        />
      )}
    </div>
  );

  const renderInReviewSection = (): ReactNode => {
    if (pending === null) return null;
    const total = pending.length;
    return (
      <section className="shared-inreview" aria-label="Submissions in review">
        <div className="shared-subhead">
          <h2 className="shared-subhead-title">
            In review <span className="shared-subhead-count">{formatNumber(total)}</span>
          </h2>
          <span
            className="shared-subhead-note"
            title={pendingMeta?.generatedAt ? `Updated ${pendingMeta.generatedAt} via the community API` : 'Open GitHub submissions waiting for owner review'}
          >
            Open GitHub submissions awaiting owner review · votes carry over when approved
          </span>
          {pendingMeta?.stale && (
            <span className="pending-stale-note" title="GitHub request failed; the community API served its stale cached list">
              stale cache
            </span>
          )}
          {!!apiBase && (
            <button
              type="button"
              className="btn btn-sm btn-ghost pending-refresh-btn"
              onClick={() => void refreshPendingList()}
              disabled={pendingRefreshing}
              title="Refresh open submissions and votes (bypasses the 1-hour cache)"
            >
              <RefreshCw size={11} aria-hidden="true" /> {pendingRefreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          )}
        </div>
        {pendingRefreshError && <p className="pending-refresh-error" role="status">{pendingRefreshError}</p>}
        {total === 0 ? (
          <p className="pending-empty-line">No open submissions in review.</p>
        ) : visiblePending.length === 0 ? (
          <p className="pending-empty-line">No in-review submissions match your search.</p>
        ) : (
          <div className="hl-table hl-shared-table hl-pending-table" role="table" aria-label="Submissions in review">
            <PendingTableHead />
            <div className="hl-tbody" role="rowgroup">
              {visiblePending.map((item, i) => (
                <PendingRow
                  key={item.issueNumber}
                  item={item}
                  index={index}
                  position={i}
                  onDetails={openPendingDetail}
                />
              ))}
            </div>
          </div>
        )}
      </section>
    );
  };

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
                title="Owner-approved community builds"
              >
                <ShieldCheck size={12} aria-hidden="true" /> Shared <span className="home-tab-count">{formatNumber(shared.length)}</span>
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
                    title="Sort shared builds and in-review submissions"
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
                              <option value="all">All specializations ({formatNumber(shared.length)})</option>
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
                              <option value="all">All stages ({formatNumber(shared.length)})</option>
                              {stageOptions.map((s) => (
                                <option key={s.id} value={s.id}>{s.label} ({formatNumber(s.count)})</option>
                              ))}
                            </select>
                          </label>
                          <div className="home-filters-foot">
                            <span className="lib-count">
                              Showing <strong>{formatNumber(Math.min(libVisible, filteredShared.length))}</strong> of <strong>{formatNumber(filteredShared.length)}</strong>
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
            {shared.length === 0 ? renderSharedEmpty() : filteredShared.length === 0 ? (
              <EmptyState
                icon={<Search size={17} aria-hidden="true" />}
                title="No shared builds match those filters"
                action={<button type="button" className="btn" onClick={clearSharedFilters}>Clear filters</button>}
              >
                Try another specialization, stage, or search term (submitters and creature names work too).
              </EmptyState>
            ) : (
              <>
                <div className="hl-table hl-shared-table" role="table" aria-label="Shared builds">
                  <SharedTableHead />
                  <div className="hl-tbody" role="rowgroup">
                    {sortedShared.slice(0, libVisible).map((rec, i) => (
                      <SharedBuildRow
                        key={rec.id}
                        rec={rec}
                        tiles={sharedPartyTiles(rec, index)}
                        position={i}
                        vote={mergeVoteForRecord(rec, liveVoteForIssue(liveVotes, rec.issueNumber))}
                        onDetails={openSharedDetail}
                        onSaveCopy={(record) => copySharedBuild(record, 'save')}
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
            )}
            {renderInReviewSection()}
          </main>
        ) : (
          <main className="builds-panel" role="tabpanel" aria-label="Builds">
            {builds.length === 0 ? renderSavedEmpty() : filteredBuilds.length === 0 ? (
              <EmptyState
                icon={<Search size={17} aria-hidden="true" />}
                title="No builds match those filters"
                action={<button type="button" className="btn" onClick={clearSavedFilters}>Clear filters</button>}
              >
                Try another specialization, legality filter, or search term.
              </EmptyState>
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

      {/* Shared build detail modal */}
      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail ? detail.name : ''}
        subtitle={detail
          ? `${sharedSpecLabel(detail)} · Submitted by ${detail.author || detail.credit || 'Unknown submitter'} · ${detail.stageLabel || stageFilterFor(detail.stage).label}${detail.rd != null ? ` · Tested RD ${detail.rd}` : ''}`
          : undefined}
        size="lg"
      >
        {detail && (() => {
          const rec = detail;
          const b = rec.build;
          const author = rec.author || rec.credit || 'Unknown submitter';
          const reviewer = rec.reviewer || 'site owner';
          const specLabel = sharedSpecLabel(rec);
          const stageLabel = rec.stageLabel || stageFilterFor(rec.stage).label;
          const sourceUrl = safeHttpsUrl(rec.sourceUrl);
          const plannerUrl = safeHttpsUrl(rec.plannerUrl);
          const recIssue = isValidIssueNumber(rec.issueNumber) ? rec.issueNumber : null;
          const recVote = mergeVoteForRecord(rec, liveVoteForIssue(liveVotes, rec.issueNumber));
          const recIssueUrl = issueUrlForShared(rec);
          const anointments = b.anointments.map((id) => index.perkById.get(id)?.name ?? id);
          const relicFacts = b.relics
            .filter((r) => r.relicId)
            .map((r, i) => {
              const slot = (r.bearer ?? i) + 1;
              const name = index.relicById.get(r.relicId!)?.name ?? r.relicId!;
              return `Slot ${slot}: ${name}${r.rank > 1 ? ` (rank ${r.rank})` : ''}`;
            });
          const cardFacts = Object.entries(b.cardTargets)
            .filter(([, tier]) => tier > 0)
            .map(([cardId, tier]) => `${index.cardById.get(cardId)?.family ?? cardId} (Tier ${tier})`);
          const guildFacts = Object.entries(b.guildTargets)
            .filter(([, rank]) => rank > 0)
            .map(([guildId, rank]) => `${data.reference.guilds.find((g) => g.id === guildId)?.name ?? guildId} (Rank ${rank})`);

          const partySlots: {
            index: number;
            creature: { name: string; sprite: string | null; klass: string };
            fusionName: string | null;
            fusionTrait: string | null;
            artifactTypeName: string | null;
            artifactTier: number;
            extraUpgrade: boolean;
            artifactTraitName: string | null;
            statMods: string[];
            trickMods: string[];
            gemLines: string[];
            netherEnabled: boolean;
            netherTraits: string[];
            netherSpells: string[];
            relicName: string | null;
            relicRank: number | null;
            notes: string;
          }[] = [];
          b.party.forEach((slot, i) => {
            const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
            if (!creature) return;
            const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
            const artifactTrait = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) : null;
            const statMods = slot.artifact.statSlots.filter(Boolean).map((id) => index.artModById.get(id!)?.name ?? id!);
            const trickMods = slot.artifact.trickSlots.filter(Boolean).map((id) => index.artModById.get(id!)?.name ?? id!);
            const gemLines = slot.gems
              .filter((g) => !!g.spellId)
              .map((g) => {
                const spellName = index.spellById.get(g.spellId!)?.name ?? g.spellId!;
                const props = g.propertyIds.filter(Boolean).map((pid) => index.gemPropById.get(pid!)?.name ?? pid!);
                return `${spellName} (T${g.tier}${props.length ? ` · ${props.join(', ')}` : ''})`;
              });
            const netherTraits = slot.nether.enabled
              ? slot.nether.traitIds.filter(Boolean).map((id) => index.traitById.get(id!)?.name ?? id!)
              : [];
            const netherSpells = slot.nether.enabled
              ? slot.nether.spellIds.filter(Boolean).map((id) => index.spellById.get(id!)?.name ?? id!)
              : [];
            const relicPlan = b.relics.find((r) => r.bearer === i && r.relicId);
            const relic = relicPlan && relicPlan.relicId ? index.relicById.get(relicPlan.relicId) : null;
            partySlots.push({
              index: i,
              creature: { name: creature.name, sprite: creature.sprite, klass: creature.klass },
              fusionName: fusion?.name ?? null,
              fusionTrait: fusion ? (index.traitById.get(fusion.traitId)?.name ?? null) : null,
              artifactTypeName: slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId)?.name ?? null : null,
              artifactTier: slot.artifact.tier,
              extraUpgrade: slot.artifact.extraUpgrade,
              artifactTraitName: artifactTrait?.name ?? null,
              statMods,
              trickMods,
              gemLines,
              netherEnabled: slot.nether.enabled,
              netherTraits,
              netherSpells,
              relicName: relic?.name ?? null,
              relicRank: relicPlan?.rank ?? null,
              notes: slot.notes,
            });
          });

          const partyBadge = sharedPartyBadge(rec);
          const partyPerks = selectedPerksInOrder(b, data).map(({ perk, rank, orderIndex }) => `${orderIndex + 1}. ${perk.name} ${rank}/${perk.ranks}`);
          const emptySlotLabels = b.party
            .map((slot, i) => (slot?.creatureId ? null : `Slot ${i + 1}`))
            .filter((label): label is string => !!label);
          const commentaryGroups: {
            key: string;
            title: string;
            notes: { key: string; label: string; text: string; wide?: boolean; warn?: boolean }[];
          }[] = [
            {
              key: 'how-to-play',
              title: 'How to play',
              notes: [
                { key: 'summary', label: 'Summary', text: rec.description ?? '', wide: true },
                { key: 'setup', label: 'Strategy & game plan', text: rec.setup ?? '', wide: true },
                { key: 'turnOrder', label: 'Opening & turn order', text: rec.turnOrder ?? '', wide: true },
                { key: 'macros', label: 'Macros & combos', text: rec.macros ?? '', wide: true },
                { key: 'statPriorities', label: 'Priorities (stats, perks & gear)', text: rec.statPriorities ?? '' },
                { key: 'whenToUse', label: 'When to use', text: rec.whenToUse ?? '' },
              ],
            },
            {
              key: 'matchups',
              title: 'Matchups & weaknesses',
              notes: [
                { key: 'matchups', label: 'Matchups', text: rec.matchups ?? '', wide: true },
                { key: 'weakness', label: 'Weaknesses & counters', text: rec.weakness ?? '', wide: true },
                { key: 'gate', label: 'Acquisition / gate notes', text: rec.gate ?? '', wide: true },
              ],
            },
            {
              key: 'team',
              title: 'Team commentary',
              notes: [
                { key: 'mandatory', label: 'Mandatory pieces', text: rec.mandatory ?? '', wide: true },
                { key: 'anointNotes', label: 'Anointment commentary', text: rec.anointNotes ?? '', wide: true },
                { key: 'relicNotes', label: 'Relic commentary', text: rec.relicNotes ?? '', wide: true },
              ],
            },
            {
              key: 'revision',
              title: 'Revision & reviewer',
              notes: [
                { key: 'changelog', label: 'Revision notes', text: rec.changelog ?? '', wide: true },
                { key: 'reviewerNote', label: 'Reviewer note', text: rec.reviewerNote ?? '', wide: true },
                {
                  key: 'contentWarnings',
                  label: 'Content notes',
                  text: Array.isArray(rec.contentWarnings) ? rec.contentWarnings.join('\n') : '',
                  wide: true,
                  warn: true,
                },
                { key: 'provenanceNote', label: 'Provenance', text: rec.provenanceNote ?? '', wide: true },
              ],
            },
          ]
            .map((group) => ({ ...group, notes: group.notes.filter((note) => note.text.trim().length > 0) }))
            .filter((group) => group.notes.length > 0);

          return (
            <div className="preset-detail shared-detail">
              <div className="lib-detail-badges">
                <span className="approved-badge">
                  <ShieldCheck size={11} aria-hidden="true" /> Approved build
                </span>
                <span
                  className={`shared-party-badge${partyBadge.partial ? ' is-partial' : ' is-full'}`}
                  title={partyBadge.partial ? 'This shared build fills fewer than six party slots' : 'Full six-creature party'}
                >
                  {partyBadge.text}
                </span>
                <span className={`stage-tag stage-${rec.stage}`}>{stageLabel}</span>
                {rec.rd != null && (
                  <span className="depth-tag" title="Tested Realm Depth reported by the submitter">Tested RD {rec.rd}</span>
                )}
                {rec.experimental && <span className="shared-exp-tag">Experimental</span>}
                <RevisionBadge rec={rec} />
              </div>

              <div className="shared-approval">
                <span>Reviewed &amp; approved by <strong>{reviewer}</strong> · {formatDate(rec.approvedAt || rec.reviewedAt)}</span>
                <span>Submitted by <strong>{author}</strong></span>
              </div>

              {rec.tags.length > 0 && (
                <div className="shared-tags">
                  {rec.tags.map((tag) => <span className="shared-tag" key={tag}>{tagLabel(tag)}</span>)}
                </div>
              )}

              <VoteSection
                vote={recVote}
                issueUrl={recIssueUrl}
                apiEnabled={!!apiBase}
                canRefresh={!!recIssue}
                onRefresh={recIssue ? () => void refreshIssueVotes(recIssue) : undefined}
                refreshing={refreshingIssue === recIssue}
                refreshError={voteRefreshError}
                note="Votes are GitHub reactions on the submission issue (not comments); 👍 up and 👎 down form the net score."
              />

              {commentaryGroups.length > 0 && (
                <div className="shared-commentary">
                  {commentaryGroups.map((group) => (
                    <section className="shared-commentary-group" key={group.key}>
                      <h3>{group.title}</h3>
                      <div className="shared-notes">
                        {group.notes.map((note) => (
                          <div
                            className={`lib-detail-block shared-note${note.wide ? ' shared-note-wide' : ''}${note.warn ? ' shared-note-warning' : ''}`}
                            key={note.key}
                          >
                            <span className="preset-origin-label">
                              {note.warn && <AlertTriangle size={10} aria-hidden="true" />} {note.label}
                            </span>
                            <p>{note.text.trim()}</p>
                          </div>
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              )}

              <section className="shared-section">
                <h3>Party</h3>
                {partySlots.length === 0 ? (
                  <p className="muted small">No creatures listed in this build.</p>
                ) : (
                  <ul className="lib-party-list">
                    {partySlots.map((s) => {
                      const artifactPlanned = !!s.artifactTypeName || s.artifactTier > 1 || s.extraUpgrade || !!s.artifactTraitName
                        || s.statMods.length > 0 || s.trickMods.length > 0;
                      return (
                        <li key={s.index}>
                          <span className="lib-party-slot">Slot {s.index + 1}</span>
                          <CreatureSprite name={s.creature.name} sprite={s.creature.sprite} klass={s.creature.klass} size="xs" />
                          <span className="lib-party-main">
                            <span>
                              <strong>{s.creature.name}</strong>
                              {s.fusionName ? (
                                <> fused with <strong>{s.fusionName}</strong>{s.fusionTrait ? <em> ({s.fusionTrait})</em> : null}</>
                              ) : null}
                            </span>
                            <span className="lib-party-sub">
                              {artifactPlanned ? (
                                <>
                                  Artifact: {s.artifactTypeName ?? 'No type'} · Tier {s.artifactTier}
                                  {s.extraUpgrade ? ' · extra upgrade' : ''}
                                  {s.artifactTraitName ? ` · Artifact trait: ${s.artifactTraitName}` : ''}
                                  {s.statMods.length ? ` · Stat mods: ${s.statMods.join(', ')}` : ''}
                                  {s.trickMods.length ? ` · Trick mods: ${s.trickMods.join(', ')}` : ''}
                                </>
                              ) : 'Artifact: none planned'}
                            </span>
                            {s.gemLines.length > 0 && <span className="lib-party-sub">Spell Gems: {s.gemLines.join('; ')}</span>}
                            {s.netherEnabled && (s.netherTraits.length > 0 || s.netherSpells.length > 0) && (
                              <span className="lib-party-sub">
                                Nether Stone: {s.netherTraits.length ? s.netherTraits.join(', ') : 'no trait targets'}
                                {s.netherSpells.length ? ` · Spells: ${s.netherSpells.join(', ')}` : ''}
                              </span>
                            )}
                            {s.relicName && (
                              <span className="lib-party-sub">
                                Relic: {s.relicName}{s.relicRank && s.relicRank > 1 ? ` (rank ${s.relicRank})` : ''}
                              </span>
                            )}
                            {s.notes && <span className="lib-party-sub lib-party-slot-notes">Slot commentary: {s.notes}</span>}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {emptySlotLabels.length > 0 && (
                  <p className="shared-empty-slots">Empty slots: {emptySlotLabels.join(', ')}.</p>
                )}
              </section>

              <section className="shared-section">
                <h3>Team setup</h3>
                <dl className="preset-facts shared-facts">
                  <div><dt>Specialization</dt><dd>{specLabel}</dd></div>
                  {partyPerks.length > 0 && (
                    <div><dt>Perks</dt><dd>{partyPerks.join('; ')}</dd></div>
                  )}
                  <div><dt>Anointments</dt><dd>{anointments.length ? anointments.join(', ') : 'None'}</dd></div>
                  <div><dt>Relics</dt><dd>{relicFacts.length ? relicFacts.join('; ') : 'None'}</dd></div>
                  <div><dt>Cards</dt><dd>{cardFacts.length ? cardFacts.join('; ') : 'None'}</dd></div>
                  <div><dt>Guilds</dt><dd>{guildFacts.length ? guildFacts.join('; ') : 'None'}</dd></div>
                </dl>
              </section>

              <EvidenceBlock evidence={rec.evidence} />
              <RevisionDetails rec={rec} />

              <div className="preset-origin shared-provenance">
                <span className="preset-origin-label">Provenance</span>
                {(sourceUrl || plannerUrl) ? (
                  <ul className="preset-origin-links">
                    {sourceUrl && (
                      <li>
                        <a href={sourceUrl} target="_blank" rel="noreferrer noopener">
                          <ExternalLink size={11} aria-hidden="true" /> Source link
                        </a>
                      </li>
                    )}
                    {plannerUrl && (
                      <li>
                        <a href={plannerUrl} target="_blank" rel="noreferrer noopener">
                          <ExternalLink size={11} aria-hidden="true" /> Planner link
                        </a>
                      </li>
                    )}
                  </ul>
                ) : (
                  <p className="lib-detail-prov">No external source or Planner link was provided.</p>
                )}
                <dl className="preset-facts shared-facts shared-record-facts">
                  <div><dt>Reviewed</dt><dd>{formatDate(rec.reviewedAt)}</dd></div>
                  <div><dt>Published</dt><dd>{formatDate(rec.approvedAt)}</dd></div>
                  <div><dt>Revision</dt><dd>{rec.publishedRevision ? `Published revision ${rec.publishedRevision}` : '—'}</dd></div>
                </dl>
              </div>

              <div className="row-wrap preset-actions shared-actions">
                <button type="button" className="btn" onClick={() => copySharedBuild(rec, 'save')}>
                  <Copy size={13} aria-hidden="true" /> Save a copy
                </button>
                <button type="button" className="btn" onClick={() => copySharedBuild(rec, 'workbench')}>
                  Save &amp; open Edit <ArrowRight size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => copySharedBuild(rec, 'numbers')}
                  title="Saves a copy to Saved builds and opens its Numbers page"
                >
                  <BarChart3 size={13} aria-hidden="true" /> Save &amp; open Numbers
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => copySharedBuild(rec, 'playbook')}
                  title="Saves a copy to Saved builds and opens its printable Playbook"
                >
                  <FileText size={13} aria-hidden="true" /> Save &amp; open Playbook
                </button>
              </div>
              <p className="shared-approval-note">Listing covers legality, clarity and credit review; it is not a guarantee of meta strength.</p>
            </div>
          );
        })()}
      </Modal>

      {/* In-review submission detail modal */}
      <Modal
        open={!!pendingDetail}
        onClose={() => setPendingDetailIssue(null)}
        title={pendingDetail ? pendingDisplayTitle(pendingDetail) : ''}
        subtitle={pendingDetail ? pendingCommentarySubtitle(pendingDetail, index) : undefined}
        size="lg"
      >
        {pendingDetail && (
          <PendingDetail
            item={pendingDetail}
            index={index}
            apiEnabled={!!apiBase}
            refreshing={refreshingIssue === pendingDetail.issueNumber}
            refreshError={voteRefreshError}
            onRefresh={() => void refreshIssueVotes(pendingDetail.issueNumber)}
          />
        )}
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
        <p className="muted">“{deleteTarget?.name}” will be removed from Builds on this device. Export a build copy first to keep it.</p>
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
