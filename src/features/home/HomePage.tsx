import { lazy, Suspense, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, DragEvent as ReactDragEvent, MouseEvent as ReactMouseEvent, ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, Bookmark, CheckCircle2, ChevronDown, ChevronRight, Copy, Download, Eye, FileJson, GraduationCap, Inbox,
  MoreHorizontal, Pencil, Plus, RefreshCw, Scale, Search, Send, Share2, ShieldCheck, SlidersHorizontal, Sparkles, Trash2, Upload,
  XCircle,
} from 'lucide-react';
import { useAppData, useEnsureAppDataShards, type DeferredShard } from '../../lib/data';
import { RouteFallback } from '../../components/RouteFallback';
import { homeTabFromParam, homeTabParam, type HomeTab } from './homeTabs';
import { useBuilds } from '../../lib/store';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { decodeBuild } from '../../lib/codec';
import { clearAcquisitionDone } from '../../lib/acquisition';
import {
  SHARED_STAGE_FILTERS, sharedBuildEntry, sharedBuildsOf, sharedOriginOf, sharedSpecLabel, stageFilterFor,
} from '../../lib/sharedBuilds';
import { buildsShareLoadout } from '../../lib/stagePresets';
import {
  copyTextToClipboard, loadReceipts, removeReceipt, saveReceipts, sharedBuildsList, sharedBuildRef,
  submissionStatusForSavedBuild, type SubmissionReceipt,
} from '../../lib/submissions';
import { detectImportInput, plannerImportBuildName } from '../../lib/importDetect';
import { importFromSiralimPlanner } from '../../lib/siralimPlannerImport';
import { draftToBuild, parseSiralimExport } from '../../lib/siralimExport';
import {
  appendMacrosToBuild, parseMacroImport, previewMacrosWithNames,
} from '../../lib/macroImport';
import { formatMacroText } from '../../lib/macroText';
import { PlannerImportPreviewPanel, SiralimExportPreviewPanel } from './ImportPreviewBits';
import { MacroImportPanel } from '../workbench/MacroImportBits';
import './importPanels.css';
import {
  fetchAtlasApprovedSubmissions, fetchAtlasPending, fetchAtlasVotes, fetchAtlasVotesByIds, fetchLiveSharedBuilds,
  getIruApiBaseUrl, mergeSharedBuilds, readAtlasPendingCache,
  type AtlasVoteEntry, type PendingSubmission,
} from '../../lib/iruApi';
import { syncReceiptsWithBackend } from '../../lib/communitySync';
import type { AppData, Build, SharedBuildRecord } from '../../lib/types';
import { Modal } from '../../components/ui';
import { Chip } from '../../components/obsidian';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuTrigger, type ContextMenuEntry,
} from '../../components/ContextMenu';
import { GameIcon } from '../../components/GameIcon';
import { ShareBuildModal } from '../../components/ShareBuildModal';
import { formatDate, formatNumber } from '../../lib/format';
import { MiniParty, savedPartyTiles, sharedPartyTiles, type SavedTile } from './PartyStrip';
import {
  PendingRow, PendingTableHead, RevisionBadge, SharedPagination, SortTh, VoteBadge, sharedSortThProps,
} from './SharedCommunity';
import {
  SHARED_PAGE_SIZE, applySharedViewToParams, buildSharedLibraryEntries, filterSharedLibraryEntries,
  pendingPreviewClasses, readSharedViewParams, sharedClassOptions, sharedPageSlice, sharedRecordCredit,
  type SharedViewState,
} from './sharedLibrary';
import { SubmissionsPanel } from './SubmissionsPanel';
import {
  SHARED_SEGMENTS, SHARED_SORT_OPTIONS, compareSharedSortValues, isSharedSegment, mergedVoteForShared,
  nextSharedSort, partitionPendingByStatus, pendingKey, pendingSearchText, pendingSortValues, pendingSpecDisplay,
  pendingStage, sharedCreatureCount, sharedRecordSortValues, sharedSortState, sortPendingItems,
  sortSharedRecords, tagLabel, type PendingStatusPartition, type SharedSegment, type SharedSort,
  type VoteView,
} from './communityHelpers';
import {
  SAVED_SORT_OPTIONS, nextSavedSort, savedSortState, sortSavedBuilds, type SavedSort, type SavedSortColumn,
} from './sortHelpers';
import './home.css';
import './shared.css';

export { MiniParty, savedPartyTiles, sharedPartyTiles } from './PartyStrip';
export type { HomeTab } from './homeTabs';

export type SavedSubmissionStatus = 'In review' | 'Approved' | 'Needs changes' | 'Declined';
export type { SharedSegment, SharedSort } from './communityHelpers';

const COMPARE_SHARDS: readonly DeferredShard[] = ['scenarios'];
const NO_SHARDS: readonly DeferredShard[] = [];
const ComparePage = lazy(() => import('../sim/ComparePage').then((m) => ({ default: m.ComparePage })));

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
  /** Context-menu Open / Submit navigation (falls back to hash navigation when omitted). */
  onOpen?: (build: Build) => void;
  onSubmit?: (build: Build) => void;
}

/** One Saved builds row: Open + ⋯ menu with Share…, Export JSON, Duplicate build, Submit build…, Delete build…. */
export function SavedBuildRow({
  build: b, sum, originInfo, submissionStatus = null, tiles, specName, position,
  isRenaming, menuOpen, renameDraft,
  onRenameDraft, onBeginRename, onCommitRename, onCancelRename,
  onTitleClick, onTitleDoubleClick, onToggleMenu, onCloseMenu, onShare, onDuplicate, onExport, onDelete,
  onOpen, onSubmit,
}: SavedBuildRowProps) {
  const filled = b.party.filter((s) => s.creatureId).length;
  const originEmpty = !originInfo.chipLabel && !originInfo.edited;
  const rowMenu = useContextMenu();
  const rowTrigger = useContextMenuTrigger(rowMenu, () => {
    const openBuild = () => {
      onCloseMenu();
      if (onOpen) onOpen(b);
      else if (typeof window !== 'undefined') window.location.hash = `#/build/${b.id}`;
    };
    const submit = () => {
      onCloseMenu();
      if (onSubmit) onSubmit(b);
      else if (typeof window !== 'undefined') window.location.hash = `#/build/${b.id}/submit`;
    };
    const items: ContextMenuEntry[] = [
      menuItem('open', 'Open', openBuild, { icon: <Eye size={12} /> }),
      menuItem('rename', 'Rename', () => { onCloseMenu(); onBeginRename(b); }, { icon: <Pencil size={12} />, shortcut: 'F2' }),
      menuSeparator('build'),
      menuItem('duplicate', 'Duplicate', () => { onCloseMenu(); onDuplicate(b); }, { icon: <Copy size={12} /> }),
      menuItem('share', 'Share…', () => { onCloseMenu(); onShare(b); }, { icon: <Share2 size={12} /> }),
      menuItem('export', 'Export JSON', () => { onCloseMenu(); onExport(b); }, { icon: <Download size={12} /> }),
      menuItem('submit', 'Submit…', submit, { icon: <Send size={12} /> }),
      menuSeparator('danger'),
      menuItem('delete', 'Delete…', () => { onCloseMenu(); onDelete(b); }, { icon: <Trash2 size={12} />, danger: true }),
    ];
    return items;
  });
  const menu = (
    <div className="card-menu" data-menu-id={b.id} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        className={`btn btn-sm btn-ghost card-menu-trigger${menuOpen ? ' is-open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-controls={`saved-card-menu-${b.id}`}
        aria-label={`More actions for ${b.name}`}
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
      tabIndex={0}
      data-build-id={b.id}
      style={{ '--i': position } as CSSProperties}
      onContextMenu={rowTrigger.onContextMenu}
      onPointerDown={rowTrigger.onPointerDown}
      onClickCapture={rowTrigger.onClickCapture}
      onKeyDown={rowTrigger.onKeyDown}
    >
      {rowMenu.menu}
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
              onClick={(e) => onTitleClick(e, b)}
              onDoubleClick={(e) => onTitleDoubleClick(e, b)}
            >
              {b.name}
            </Link>
            <button
              type="button"
              className="build-rename-btn hl-rename-btn"
              aria-label={`Rename ${b.name}`}
              onClick={(e) => { e.preventDefault(); e.stopPropagation(); onBeginRename(b); }}
            >
              <Pencil size={11} aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      <div className="hl-cell hl-col-spec" role="cell">
        <span className="hl-spec-inline">
          <GameIcon kind="spec" id={b.specializationId || 'spec:deprived'} size={16} label={specName} />
          <span className="hl-spec-name">{specName}</span>
        </span>
      </div>

      <div className="hl-cell hl-col-party" role="cell">
        <MiniParty tiles={tiles} />
      </div>

      <div className="hl-cell hl-col-status" role="cell">
        {sum.error > 0 ? (
          <Chip tone="danger" className="h-badge hl-chip hl-chip-error">
            <XCircle size={10} aria-hidden="true" /> {sum.error} error{sum.error === 1 ? '' : 's'}
          </Chip>
        ) : (
          <Chip tone="success" className="h-badge hl-chip hl-legal">
            <span className="h-dot h-dot-ok" aria-hidden="true" /><span className="sr-only">No legality errors </span>Legal
          </Chip>
        )}
        {sum.warning > 0 && (
          <Chip tone="ember" className="h-badge hl-chip hl-chip-warn">
            <AlertTriangle size={10} aria-hidden="true" /> {sum.warning} warning{sum.warning === 1 ? '' : 's'}
          </Chip>
        )}
        {submissionStatus && (
          <Chip
            tone={savedSubmissionTone(submissionStatus)}
            className={`h-badge hl-chip hl-submission-chip ${savedSubmissionChipClass(submissionStatus)}`}
          >
            <ShieldCheck size={10} aria-hidden="true" /> {submissionStatus}
            <span className="sr-only">
              {submissionStatus === 'Approved'
                ? ' — a receipt on this device matches an approved Shared build'
                : submissionStatus === 'In review'
                  ? ' — submitted from this device; awaiting review'
                  : submissionStatus === 'Needs changes'
                    ? ' — reviewer requested changes; open Submissions to resubmit a revision'
                    : ' — submission declined; open Submissions for the reviewer note'}
            </span>
          </Chip>
        )}
        <span className="hl-chip-quiet h-slots">{filled}/6 slots</span>
      </div>

      <div className={`hl-cell hl-col-origin${originEmpty ? ' is-empty' : ''}`} role="cell">
        {originInfo.chipLabel && (
          <Chip
            tone="gold"
            className="h-badge hl-chip hl-origin-chip h-origin"
            icon={<Sparkles size={9} aria-hidden="true" />}
          >
            <span className="hl-chip-label">{originInfo.chipLabel}</span>
            <span className="sr-only"> — {originInfo.tooltip}</span>
          </Chip>
        )}
        {originInfo.edited && (
          <Chip tone="ember" className="h-badge hl-chip hl-edited-chip h-edited">
            <span className="h-dot h-dot-amber" aria-hidden="true" /> Locally edited
          </Chip>
        )}
        {originEmpty && <span className="hl-origin-local">Local</span>}
      </div>

      <div className="hl-cell hl-col-updated" role="cell">
        <time
          className="hl-updated"
          dateTime={b.updatedAt || undefined}
          aria-label={`Updated ${formatDate(b.updatedAt)}`}
        >
          {shortUpdated(b.updatedAt)}
        </time>
      </div>

      <div className="hl-cell hl-col-actions" role="cell">
        <div className="hl-actions lib-row-actions">
          <Link
            to={`/build/${b.id}`}
            className="btn btn-sm btn-primary home-open-link"
            aria-label={`Open ${b.name} in the workbench`}
          >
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
  const creditInfo = sharedRecordCredit(rec);
  const reviewer = rec.reviewer || 'site owner';
  const approvedDate = formatDate(rec.approvedAt || rec.reviewedAt);
  const partyBadge = sharedPartyBadge(rec);
  const count = sharedCreatureCount(rec);
  const specLabel = sharedSpecLabel(rec);
  const shownVote = vote !== undefined ? vote : mergedVoteForShared(rec, null);
  const href = `/shared/${encodeURIComponent(sharedBuildRef(rec))}`;
  const extraTags = rec.tags.slice(2).map(tagLabel);
  return (
    <article
      className="hl-row hl-tr hl-shared-row shared-row"
      role="row"
      data-shared-id={rec.id}
      style={{ '--i': position } as CSSProperties}
    >
      <div className="hl-cell hl-col-name" role="cell">
        <Link to={href} className="lib-row-name hl-name-link">
          {rec.name}
        </Link>
        <span className="approved-badge">
          <ShieldCheck size={10} aria-hidden="true" /> Approved
          <span className="sr-only"> — reviewed and approved by {reviewer}</span>
        </span>
        <RevisionBadge rec={rec} />
        {rec.experimental && <span className="shared-exp-tag">Experimental</span>}
      </div>

      <div className="hl-cell hl-col-byline" role="cell">
        <span className="lib-byline hl-byline-inner">
          <strong>{specLabel}</strong><span className="hl-byline-stage"> · {stageLabel}</span> ·{' '}
          <span className="shared-credit" data-shared-credit={creditInfo.source}>{creditInfo.name}</span> · {approvedDate}
        </span>
      </div>

      <div className="hl-cell hl-col-party" role="cell">
        <MiniParty tiles={tiles} />
        <span className={`shared-party-badge hl-party-count${partyBadge.partial ? ' is-partial' : ' is-full'}`}>
          {count}/6
          {partyBadge.partial ? <span className="sr-only"> · {partyBadge.text}</span> : null}
        </span>
      </div>

      <div className="hl-cell hl-col-votes" role="cell">
        <VoteBadge vote={shownVote} />
      </div>

      <div className="hl-cell hl-col-stage" role="cell">
        <span className={`stage-tag stage-${rec.stage}`}>{stageLabel}</span>
        {rec.rd != null && (
          <span className="depth-tag"><span className="sr-only">Reported Realm Depth </span>RD {rec.rd}</span>
        )}
        {rec.tags.length > 0 && (
          <span className="shared-tags-inline">
            {rec.tags.slice(0, 2).map((tag) => <span className="shared-tag" key={tag}>{tagLabel(tag)}</span>)}
            {rec.tags.length > 2 && (
              <span className="shared-tag shared-tag-more">
                +{rec.tags.length - 2}
                {extraTags.length > 0 ? <span className="sr-only"> {extraTags.join(', ')}</span> : null}
              </span>
            )}
          </span>
        )}
      </div>

      <div className="hl-cell hl-col-actions" role="cell">
        <div className="hl-actions lib-row-actions">
          <Link to={href} className="btn btn-sm btn-gold shared-open-link" aria-label={`Open ${rec.name}`}>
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
      >
        <GraduationCap size={13} aria-hidden="true" /><span className="home-act-label">Tutorial</span>
      </Link>
      <button
        type="button"
        className="btn btn-ghost home-import-btn"
        onClick={onImport}
        aria-label="Import build"
      >
        <Upload size={13} aria-hidden="true" /><span className="home-act-label">Import</span>
      </button>
      <button type="button" className="btn btn-primary home-new-btn" onClick={onNew}>
        <Plus size={13} aria-hidden="true" /><span>New build</span>
      </button>
    </div>
  );
}

function SavedTableHead({
  sort,
  onSort,
}: {
  sort?: SavedSort;
  onSort?: (next: SavedSort) => void;
}) {
  const state = sort ? savedSortState(sort) : null;
  const th = (label: string, column: SavedSortColumn, className: string, sortLabel?: string) => {
    const active = state?.column === column;
    return (
      <SortTh
        label={label}
        className={className}
        active={active}
        dir={active ? state!.dir : null}
        sortLabel={sortLabel}
        onSort={sort && onSort ? () => onSort(nextSavedSort(column, sort)) : undefined}
      />
    );
  };
  return (
    <div className="hl-thead" role="rowgroup">
      <div className="hl-tr" role="row">
        {th('Name', 'name', 'hl-col-name')}
        {th('Spec', 'spec', 'hl-col-spec', 'specialization')}
        {th('Party', 'party', 'hl-col-party', 'party creature count')}
        <SortTh label="Status" className="hl-col-status" />
        <SortTh label="Origin" className="hl-col-origin" />
        {th('Updated', 'updated', 'hl-col-updated', 'updated date')}
        <SortTh label="Actions" className="hl-col-actions" />
      </div>
    </div>
  );
}

function SharedTableHead({
  sort,
  onSort,
}: {
  sort?: SharedSort;
  onSort?: (next: SharedSort) => void;
}) {
  return (
    <div className="hl-thead" role="rowgroup">
      <div className="hl-tr" role="row">
        <SortTh className="hl-col-name" {...sharedSortThProps('Name', 'name', sort, onSort)} />
        <SortTh className="hl-col-byline" {...sharedSortThProps('Spec · Submitter', 'spec', sort, onSort, 'specialization')} />
        <SortTh className="hl-col-party" {...sharedSortThProps('Party', 'party', sort, onSort, 'party creature count')} />
        <SortTh className="hl-col-votes" {...sharedSortThProps('Votes', 'votes', sort, onSort)} />
        <SortTh className="hl-col-stage" {...sharedSortThProps('Stage · RD', 'rd', sort, onSort, 'realm depth')} />
        <SortTh label="Actions" className="hl-col-actions" />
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
  const { builds, createBuild, importBuild, updateBuild, deleteBuild, duplicateBuild, patchBuild } = useBuilds();
  const navigate = useNavigate();
  const { code } = useParams<{ code?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const seedShared = useMemo(() => sharedBuildsOf(data), [data]);
  const [liveShared, setLiveShared] = useState<SharedBuildRecord[]>([]);
  const shared = useMemo(() => mergeSharedBuilds(seedShared, liveShared), [seedShared, liveShared]);
  const sharedLike = useMemo(() => shared, [shared]);
  const existingBuildIds = useMemo(() => new Set(builds.map((b) => b.id)), [builds]);
  const [receipts, setReceipts] = useState<SubmissionReceipt[]>(() => loadReceipts());
  const submissionStatuses = useMemo(() => savedSubmissionStatuses(data, builds, receipts), [data, builds, receipts]);

  const [tab, setTab] = useState<HomeTab>(() => {
    const explicit = homeTabFromParam(searchParams.get('tab'));
    if (explicit) return explicit;
    if (builds.length === 0 && shared.length > 0) return 'shared';
    return 'saved';
  });
  // Shared library view state is deep-linkable through URL params (q/spec/stage/class/sort/page).
  const initialSharedViewRef = useRef<SharedViewState | null>(null);
  if (initialSharedViewRef.current === null) initialSharedViewRef.current = readSharedViewParams(searchParams);
  const initialSharedView = initialSharedViewRef.current;
  const [query, setQuery] = useState(initialSharedView.query);
  const [savedSpec, setSavedSpec] = useState('all');
  const [savedLegality, setSavedLegality] = useState<'all' | 'errors' | 'legal' | 'warnings'>('all');
  const [savedSort, setSavedSort] = useState<SavedSort>('updated');
  const [libSpec, setLibSpec] = useState(initialSharedView.spec);
  const [libStage, setLibStage] = useState(initialSharedView.stage);
  const [libClass, setLibClass] = useState(initialSharedView.klass);
  const [sharedSort, setSharedSort] = useState<SharedSort>(initialSharedView.sort);
  const [sharedSegment, setSharedSegment] = useState<SharedSegment>(() => {
    const raw = searchParams.get('status');
    return isSharedSegment(raw) ? raw : 'approved';
  });
  const [libPage, setLibPage] = useState(initialSharedView.page);
  const [pendingPage, setPendingPage] = useState(1);
  const [allPage, setAllPage] = useState(1);
  const [apiBase, setApiBase] = useState<string | null>(null);
  const [liveSharedStatus, setLiveSharedStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [liveSharedReload, setLiveSharedReload] = useState(0);
  const [liveVotes, setLiveVotes] = useState<Record<string, AtlasVoteEntry>>({});
  const [pending, setPending] = useState<PendingSubmission[] | null>(null);
  const [pendingMeta, setPendingMeta] = useState<{ generatedAt: string; stale: boolean } | null>(null);
  const [pendingStatus, setPendingStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [pendingError, setPendingError] = useState<string | null>(null);
  const [submissionsOpen, setSubmissionsOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [importResetProgress, setImportResetProgress] = useState(false);
  const [importNames, setImportNames] = useState<Record<number, string>>({});
  const [macroTargetBuildId, setMacroTargetBuildId] = useState('');
  const [macroCopyStatus, setMacroCopyStatus] = useState<string | null>(null);
  const [macroImportError, setMacroImportError] = useState<string | null>(null);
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
  const sharedPanelRef = useRef<HTMLElement>(null);
  const aliveRef = useRef(true);
  const pendingReqRef = useRef(0);
  const votesRequestedRef = useRef('');
  const receiptsSyncedRef = useRef('');

  const activeTab: HomeTab = tab;
  const compareShards = useEnsureAppDataShards(activeTab === 'compare' ? COMPARE_SHARDS : NO_SHARDS);
  const apiEnabled = !!apiBase;
  const activeSegment: SharedSegment = apiEnabled ? sharedSegment : 'approved';

  const resetImportState = () => {
    setImportOpen(false);
    setImportError(null);
    setImportResetProgress(false);
    setImportNames({});
    setMacroCopyStatus(null);
    setMacroImportError(null);
    setDragActive(false);
    dragDepth.current = 0;
  };

  const deferredImportText = useDeferredValue(importText);
  const importDetection = useMemo(() => detectImportInput(deferredImportText), [deferredImportText]);
  const importKind = detectImportInput(importText).kind;
  const isMacroImport = importKind === 'macro-share' || importKind === 'macro-text';
  const isPlannerImport = importKind === 'planner';
  const isExportImport = importKind === 'siralim-export';
  const plannerPreview = useMemo(
    () => (importDetection.kind === 'planner' ? importFromSiralimPlanner(deferredImportText, data) : null),
    [importDetection.kind, deferredImportText, data],
  );
  const exportDraft = useMemo(
    () => (importDetection.kind === 'siralim-export' ? parseSiralimExport(deferredImportText, data) : null),
    [importDetection.kind, deferredImportText, data],
  );
  const exportBuild = useMemo(
    () => (exportDraft ? draftToBuild(exportDraft, data, index) : null),
    [exportDraft, data, index],
  );
  const macroPreview = useMemo(
    () => (importDetection.kind === 'macro-share' || importDetection.kind === 'macro-text'
      ? parseMacroImport(deferredImportText, { data, index })
      : null),
    [importDetection.kind, deferredImportText, data, index],
  );
  const macroPreviewMacros = useMemo(
    () => (macroPreview ? previewMacrosWithNames(macroPreview, importNames) : []),
    [macroPreview, importNames],
  );
  const resolvedMacroTargetId = builds.some((b) => b.id === macroTargetBuildId)
    ? macroTargetBuildId
    : (builds[0]?.id ?? '');

  useEffect(() => {
    if (!importOpen) return;
    setMacroTargetBuildId((current) => (current && builds.some((b) => b.id === current) ? current : (builds[0]?.id ?? '')));
  }, [importOpen, builds]);
  const openImport = () => { setImportError(null); setDragActive(false); dragDepth.current = 0; setImportOpen(true); };
  const closeImport = () => {
    resetImportState();
    if (code) navigate('/', { replace: true });
  };
  const startNewBuild = () => { const b = createBuild(); navigate(`/build/${b.id}`, { state: { chooseSpec: true } }); };

  const setTabParam = (next: HomeTab) => {
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      const param = homeTabParam(next);
      if (param) params.set('tab', param);
      else params.delete('tab');
      return params;
    }, { replace: true });
  };

  const resetSharedPages = () => {
    setLibPage(1);
    setPendingPage(1);
    setAllPage(1);
  };

  const changeSharedQuery = (value: string) => {
    setQuery(value);
    resetSharedPages();
  };
  const changeSharedSpec = (value: string) => {
    setLibSpec(value);
    resetSharedPages();
  };
  const changeSharedStage = (value: string) => {
    setLibStage(value);
    resetSharedPages();
  };
  const changeSharedClass = (value: string) => {
    setLibClass(value);
    resetSharedPages();
  };
  const changeSharedSort = (next: SharedSort) => {
    setSharedSort(next);
    resetSharedPages();
  };
  const changeSavedSort = (next: SavedSort) => setSavedSort(next);

  const selectTab = (next: HomeTab) => {
    if (next === activeTab) return;
    setTab(next);
    setQuery('');
    setSavedSpec('all');
    setSavedLegality('all');
    setLibSpec('all');
    setLibStage('all');
    setLibClass('all');
    resetSharedPages();
    setMenuOpenId(null);
    setFiltersOpen(false);
    setTabParam(next);
  };

  const selectSharedSegment = (next: SharedSegment) => {
    if (next === activeSegment) return;
    setSharedSegment(next);
    resetSharedPages();
    setMenuOpenId(null);
    setFiltersOpen(false);
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      if (next === 'approved') params.delete('status');
      else params.set('status', next);
      return params;
    }, { replace: true });
  };

  // Deep link: ?tab=shared|compare (Builds is the default; legacy ?tab=guides falls back to Builds).
  const tabParam = searchParams.get('tab');
  useEffect(() => {
    const fromParam = homeTabFromParam(tabParam);
    if (fromParam) {
      setTab(fromParam);
      return;
    }
    if (tabParam == null) {
      setTab((prev) => (
        prev === 'compare' || prev === 'shared'
          ? (builds.length === 0 && shared.length > 0 ? 'shared' : 'saved')
          : prev
      ));
    }
    // builds/shared lengths only select the first-visit default when a tab param is removed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabParam]);

  // Deep link: /?tab=shared&status=declined|needs_changes|in_review|all (Approved is the default).
  const statusParam = searchParams.get('status');
  useEffect(() => {
    if (isSharedSegment(statusParam)) setSharedSegment(statusParam);
  }, [statusParam]);

  // Shared library view state <-> URL params (q/spec/stage/class/sort/page). Replaced in place
  // so filtering never grows browser history; non-Shared tabs keep their URL clean.
  const viewQuery = query;
  const viewSpec = libSpec;
  const viewStage = libStage;
  const viewClass = libClass;
  const viewSort = sharedSort;
  const viewPage = libPage;
  const activeTabForUrl = activeTab;
  const sharedView = useMemo<SharedViewState>(
    () => ({ query: viewQuery, spec: viewSpec, stage: viewStage, klass: viewClass, sort: viewSort, page: viewPage }),
    [viewQuery, viewSpec, viewStage, viewClass, viewSort, viewPage],
  );
  const sharedViewSig = useMemo(() => JSON.stringify(sharedView), [sharedView]);
  const urlView = useMemo(() => readSharedViewParams(searchParams), [searchParams]);
  const urlViewSig = useMemo(() => JSON.stringify(urlView), [urlView]);
  const sharedSyncRef = useRef<{ stateSig: string; urlSig: string } | null>(null);
  if (sharedSyncRef.current === null) sharedSyncRef.current = { stateSig: sharedViewSig, urlSig: urlViewSig };
  useEffect(() => {
    const prev = sharedSyncRef.current!;
    const urlTargetsShared = activeTabForUrl === 'shared' || homeTabFromParam(searchParams.get('tab')) === 'shared';
    if (urlViewSig !== prev.urlSig) {
      // External URL change (deep link, back/forward, edited address): apply it to state.
      sharedSyncRef.current = { stateSig: sharedViewSig, urlSig: urlViewSig };
      if (urlTargetsShared) {
        if (urlView.query !== viewQuery) setQuery(urlView.query);
        if (urlView.spec !== viewSpec) setLibSpec(urlView.spec);
        if (urlView.stage !== viewStage) setLibStage(urlView.stage);
        if (urlView.klass !== viewClass) setLibClass(urlView.klass);
        if (urlView.sort !== viewSort) setSharedSort(urlView.sort);
        if (urlView.page !== viewPage) setLibPage(urlView.page);
      }
      return;
    }
    if (sharedViewSig !== prev.stateSig) {
      // State change: mirror into the URL (replaced in place; non-Shared tabs stay clean).
      const next = applySharedViewToParams(searchParams, sharedView, activeTabForUrl === 'shared');
      const nextView = readSharedViewParams(next);
      sharedSyncRef.current = { stateSig: sharedViewSig, urlSig: JSON.stringify(nextView) };
      if (next.toString() !== searchParams.toString()) setSearchParams(next, { replace: true });
    }
  }, [
    sharedViewSig, urlViewSig, activeTabForUrl, searchParams, setSearchParams, sharedView, urlView,
    viewQuery, viewSpec, viewStage, viewClass, viewSort, viewPage,
  ]);

  const clearSharedFilters = () => {
    setQuery('');
    setLibSpec('all');
    setLibStage('all');
    setLibClass('all');
    resetSharedPages();
  };

  const clearSavedFilters = () => {
    setQuery('');
    setSavedSpec('all');
    setSavedLegality('all');
    setLibPage(1);
  };

  const tryImport = (raw: string) => {
    const detection = detectImportInput(raw);
    if (detection.kind === 'planner') {
      const res = importFromSiralimPlanner(raw, data);
      if (!res.ok || !res.draft) { setImportError(res.error ?? 'Could not read that Siralim Planner link.'); return; }
      const created = importBuild({ ...res.draft, name: plannerImportBuildName(res.preview) });
      resetImportState();
      setImportText('');
      navigate(`/build/${created.id}`);
      return;
    }
    if (detection.kind === 'siralim-export') {
      const draft = parseSiralimExport(raw, data);
      if (draft.slots.length === 0 && !draft.characterName && !draft.specId) {
        setImportError('No creatures or character could be read from that in-game export text.');
        return;
      }
      const built = draftToBuild(draft, data, index);
      const created = importBuild(built);
      resetImportState();
      setImportText('');
      navigate(`/build/${created.id}`);
      return;
    }
    if (detection.kind === 'in-game-text') {
      setImportError('That looks like pasted game text, not a build, Copy-Macro or Siralim in-game export. Paste a build share code/link, a Siralim Planner link, Copy-Macro text (name line then “If ” lines), or a Siralim in-game export (CHARACTER / CREATURES sections).');
      return;
    }
    if (detection.kind === 'macro-share' || detection.kind === 'macro-text') {
      setImportError(null);
      return;
    }
    const res = decodeBuild(raw, data, index);
    if (!res.build) { setImportError(res.error ?? 'Could not read that build.'); return; }
    const imported = importResetProgress ? clearAcquisitionDone(res.build) : res.build;
    const created = importBuild(imported);
    resetImportState();
    setImportText('');
    navigate(`/build/${created.id}`);
  };

  const tryAddImportMacro = () => {
    const target = builds.find((b) => b.id === resolvedMacroTargetId);
    if (!target) { setMacroImportError('Choose a local build first, or use Copy macro.'); return; }
    const freshPreview = parseMacroImport(importText, { data, index });
    const freshMacros = previewMacrosWithNames(freshPreview, importNames);
    if (freshMacros.length === 0) {
      setMacroImportError(freshPreview.error ?? 'No resolved macro lines to import.');
      return;
    }
    const result = appendMacrosToBuild(target, freshMacros);
    if (result.added.length === 0) {
      setMacroImportError(result.error ?? 'No macros could be added.');
      return;
    }
    updateBuild(target.id, () => result.build);
    resetImportState();
    setImportText('');
    navigate(`/build/${target.id}`);
  };

  const copyImportMacroText = async () => {
    const freshPreview = parseMacroImport(importText, { data, index });
    const freshMacros = previewMacrosWithNames(freshPreview, importNames);
    if (freshMacros.length === 0) {
      setMacroImportError(freshPreview.error ?? 'Nothing to copy.');
      return;
    }
    const ok = await copyTextToClipboard(formatMacroText(freshMacros, { data, index }));
    setMacroImportError(null);
    setMacroCopyStatus(ok
      ? 'Copied Copy-Macro text (name + complete lines). Paste it in a build’s Macro builder → Import macro.'
      : 'Clipboard blocked — copy the macro text manually from the preview.');
  };

  useEffect(() => {
    autoImported.current = false;
  }, [code]);

  useEffect(() => {
    if (!code || autoImported.current) return;
    autoImported.current = true;
    const res = decodeBuild(code, data, index);
    if (res.build) {
      // Shared links carrying checklist ticks pause in the import modal so the optional
      // reset checkbox is offered (default keeps ticks; no data loss).
      if (Array.isArray(res.build.acquisitionDone) && res.build.acquisitionDone.length > 0) {
        setImportText(code);
        setImportError(null);
        setImportOpen(true);
        return;
      }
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

  // Read api-config.json once; empty/unreachable = static snapshot-only mode.
  useEffect(() => {
    aliveRef.current = true;
    let cancelled = false;
    getIruApiBaseUrl()
      .then((base) => { if (!cancelled && aliveRef.current) setApiBase(base); })
      .catch(() => { if (!cancelled && aliveRef.current) setApiBase(''); });
    return () => { cancelled = true; };
  }, []);

  // Load live published builds from the Worker approved feed and merge them ahead of the
  // bundled static shard (declined/needs-changes rows stay in the pending buckets only).
  useEffect(() => {
    if (!apiBase) {
      setLiveSharedStatus('idle');
      return undefined;
    }
    let cancelled = false;
    setLiveSharedStatus('loading');
    fetchLiveSharedBuilds({ apiBaseUrl: apiBase, index })
      .then((records) => {
        if (cancelled) return;
        if (records) {
          setLiveShared(records);
          setLiveSharedStatus('ready');
        } else {
          setLiveSharedStatus('error');
        }
      })
      .catch(() => {
        if (!cancelled) setLiveSharedStatus('error');
      });
    return () => { cancelled = true; };
  }, [apiBase, index, activeTab, liveSharedReload]);

  // Reset pending request state when the API base resolves/changes.
  useEffect(() => {
    pendingReqRef.current += 1;
    setPending(null);
    setPendingMeta(null);
    setPendingError(null);
    setPendingStatus('idle');
    if (apiBase === '') setSharedSegment('approved');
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
        setPendingError('Could not load pending submissions.');
      })
      .catch(() => {
        if (!aliveRef.current || reqId !== pendingReqRef.current) return;
        setPending((prev) => {
          if (prev && prev.length > 0) return prev;
          return readAtlasPendingCache({ apiBaseUrl: apiBase })?.pending ?? prev ?? [];
        });
        setPendingStatus('error');
        setPendingError('Could not load pending submissions.');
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

  // Truthful status buckets: Approved rows come from the shared library; pending-feed rows split
  // into In review / Needs changes / Declined. Approved rows are never shown under In review.
  const pendingPartition = useMemo<PendingStatusPartition>(
    () => (apiEnabled ? partitionPendingByStatus(pending) : partitionPendingByStatus(null)),
    [apiEnabled, pending],
  );
  const approvedCount = shared.length;
  const inReviewCount = pendingPartition.in_review.length;
  const needsChangesCount = pendingPartition.needs_changes.length;
  const declinedCount = pendingPartition.declined.length;
  const pendingAllCount = pendingPartition.all.length;
  const allSharedCount = approvedCount + pendingAllCount;
  const sharedBadgeCount = allSharedCount;

  // Precomputed search text + party classes once per record, so typing stays cheap at scale.
  const sharedEntries = useMemo(() => buildSharedLibraryEntries(shared, index), [shared, index]);

  // Spec + stage filter options include approved builds and every pending status bucket.
  const specOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rec of shared) {
      const label = sharedSpecLabel(rec);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    for (const item of pendingPartition.all) {
      const label = pendingSpecDisplay(item, index).name;
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => (
      (a[0] === 'Any specialization' ? 1 : 0) - (b[0] === 'Any specialization' ? 1 : 0) || a[0].localeCompare(b[0])
    ));
  }, [shared, pendingPartition, index]);

  const stageOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const rec of shared) counts.set(rec.stage, (counts.get(rec.stage) ?? 0) + 1);
    for (const item of pendingPartition.all) {
      const st = pendingStage(item);
      if (st) counts.set(st.id, (counts.get(st.id) ?? 0) + 1);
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
  }, [shared, pendingPartition]);

  const classOptions = useMemo(
    () => sharedClassOptions(sharedEntries, pendingPartition.all, index),
    [sharedEntries, pendingPartition, index],
  );

  const filteredShared = useMemo(() => {
    const entries = filterSharedLibraryEntries(sharedEntries, {
      query,
      spec: libSpec,
      stage: libStage,
      klass: libClass,
    });
    return entries.map((entry) => entry.rec);
  }, [sharedEntries, query, libSpec, libStage, libClass]);

  const sortedShared = useMemo(
    () => sortSharedRecords(filteredShared, sharedSort, liveVotes),
    [filteredShared, sharedSort, liveVotes],
  );

  const filteredPendingByBucket = useMemo(() => {
    const empty = {
      in_review: [] as PendingSubmission[],
      needs_changes: [] as PendingSubmission[],
      declined: [] as PendingSubmission[],
      all: [] as PendingSubmission[],
    };
    if (!apiEnabled) return empty;
    const keep = (item: PendingSubmission): boolean => {
      if (libSpec !== 'all' && pendingSpecDisplay(item, index).name !== libSpec) return false;
      if (libStage !== 'all') {
        const st = pendingStage(item);
        if (!st || st.id !== libStage) return false;
      }
      if (libClass !== 'all' && !pendingPreviewClasses(item, index).includes(libClass)) return false;
      if (!q) return true;
      return pendingSearchText(item, index).includes(q);
    };
    return {
      in_review: pendingPartition.in_review.filter(keep),
      needs_changes: pendingPartition.needs_changes.filter(keep),
      declined: pendingPartition.declined.filter(keep),
      all: pendingPartition.all.filter(keep),
    };
  }, [apiEnabled, pendingPartition, libSpec, libStage, libClass, q, index]);

  const sortedPendingByBucket = useMemo(() => {
    if (!apiEnabled) {
      return {
        in_review: [] as PendingSubmission[],
        needs_changes: [] as PendingSubmission[],
        declined: [] as PendingSubmission[],
        all: [] as PendingSubmission[],
      };
    }
    return {
      in_review: sortPendingItems(filteredPendingByBucket.in_review, sharedSort, index),
      needs_changes: sortPendingItems(filteredPendingByBucket.needs_changes, sharedSort, index),
      declined: sortPendingItems(filteredPendingByBucket.declined, sharedSort, index),
      all: sortPendingItems(filteredPendingByBucket.all, sharedSort, index),
    };
  }, [apiEnabled, filteredPendingByBucket, sharedSort, index]);

  // "All" segment: approved + non-approved pending rows sorted together with the same comparator.
  const allSharedRows = useMemo(() => {
    const approvedRows = filteredShared.map((rec, order) => ({
      kind: 'approved' as const,
      key: `shared:${rec.id}`,
      rec,
      values: sharedRecordSortValues(rec, liveVotes),
      order,
    }));
    const pendingRows = filteredPendingByBucket.all.map((item, i) => ({
      kind: 'pending' as const,
      key: `pending:${pendingKey(item) || i}`,
      item,
      values: pendingSortValues(item, index),
      order: approvedRows.length + i,
    }));
    const rows = [...approvedRows, ...pendingRows];
    if (sharedSort !== 'default') {
      rows.sort((a, b) => compareSharedSortValues(a.values, b.values, sharedSort) || (a.order - b.order));
    }
    return rows;
  }, [filteredShared, filteredPendingByBucket.all, sharedSort, liveVotes, index]);

  // Bounded page slices: only one page of rows renders, so large libraries stay fast.
  const libPageInfo = useMemo(() => sharedPageSlice(sortedShared, libPage, SHARED_PAGE_SIZE), [sortedShared, libPage]);
  const allPageInfo = useMemo(() => sharedPageSlice(allSharedRows, allPage, SHARED_PAGE_SIZE), [allSharedRows, allPage]);
  const activePendingFiltered = useMemo(
    () => (activeSegment === 'approved' || activeSegment === 'all' ? [] : sortedPendingByBucket[activeSegment]),
    [activeSegment, sortedPendingByBucket],
  );
  const pendingPageInfo = useMemo(
    () => sharedPageSlice(activePendingFiltered, pendingPage, SHARED_PAGE_SIZE),
    [activePendingFiltered, pendingPage],
  );
  useEffect(() => {
    if (libPage !== libPageInfo.page) setLibPage(libPageInfo.page);
  }, [libPage, libPageInfo.page]);
  useEffect(() => {
    if (allPage !== allPageInfo.page) setAllPage(allPageInfo.page);
  }, [allPage, allPageInfo.page]);
  useEffect(() => {
    if (pendingPage !== pendingPageInfo.page) setPendingPage(pendingPageInfo.page);
  }, [pendingPage, pendingPageInfo.page]);

  const goToSharedPage = (setter: (page: number) => void) => (page: number) => {
    setter(page);
    const el = sharedPanelRef.current;
    if (el && typeof el.scrollIntoView === 'function') {
      try {
        el.scrollIntoView({ block: 'start' });
      } catch {
        // Scrolling is a convenience; page changes still apply.
      }
    }
  };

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
    const specNameForBuild = (b: Build): string => (
      (b.specializationId ? index.specById.get(b.specializationId)?.name : '') || 'No specialization'
    );
    const partyCountForBuild = (b: Build): number => b.party.filter((slot) => !!slot.creatureId).length;
    return sortSavedBuilds(filtered, savedSort, {
      specNameOf: specNameForBuild,
      partyCountOf: partyCountForBuild,
    });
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

  /** Saved builds list keys: ↑↓ moves between rows, Enter opens the build, F2 renames inline. */
  const handleSavedTableKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    if (!target) return;
    const tag = target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) return;
    const row = target.closest<HTMLElement>('.hl-saved-row[data-build-id]');
    if (!row || !e.currentTarget.contains(row)) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('.hl-saved-row[data-build-id]'));
      const idx = rows.indexOf(row);
      if (idx < 0) return;
      const next = Math.max(0, Math.min(rows.length - 1, idx + (e.key === 'ArrowDown' ? 1 : -1)));
      if (next === idx) return;
      e.preventDefault();
      rows[next].focus();
      return;
    }
    const buildId = row.getAttribute('data-build-id');
    const b = buildId ? builds.find((x) => x.id === buildId) ?? null : null;
    if (!b) return;
    if (e.key === 'F2') {
      e.preventDefault();
      beginRename(b);
      return;
    }
    if (e.key === 'Enter') {
      if (target.closest('a, button')) return; // native link/button activation
      e.preventDefault();
      navigate(`/build/${b.id}`);
    }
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
  const sharedFilterCount = (libSpec !== 'all' ? 1 : 0) + (libStage !== 'all' ? 1 : 0) + (libClass !== 'all' ? 1 : 0);
  const filterCount = activeTab === 'shared' ? sharedFilterCount : savedFilterCount;
  const filtersPopoverId = 'home-filters-pop';
  const searchPlaceholder = activeTab === 'shared'
    ? 'Search shared builds, submitters, specs, realm depth…'
    : 'Search builds, creatures, specs…';
  const searchLabel = activeTab === 'shared' ? 'Search shared builds' : 'Search builds';
  const filtersLabel = activeTab === 'shared' ? 'Filter shared builds' : 'Filter builds';

  const hasAnyBuildData = activeTab !== 'compare' && (
    builds.length > 0 || (activeTab === 'shared' && (approvedCount > 0 || apiEnabled || receipts.length > 0))
  );
  const submissionsCount = receipts.length;

  const segmentCount = (segment: SharedSegment): number => {
    switch (segment) {
      case 'all': return allSharedCount;
      case 'approved': return approvedCount;
      case 'in_review': return inReviewCount;
      case 'needs_changes': return needsChangesCount;
      case 'declined': return declinedCount;
      default: return 0;
    }
  };
  const segmentLabel = (segment: SharedSegment): string => (
    SHARED_SEGMENTS.find((item) => item.id === segment)?.label ?? segment
  );
  const segmentMatchNoun: Record<SharedSegment, string> = {
    all: 'shared builds',
    approved: 'shared builds',
    in_review: 'in-review builds',
    needs_changes: 'needs-changes builds',
    declined: 'declined builds',
  };
  const activePendingRawCount = activeSegment === 'approved' || activeSegment === 'all'
    ? 0
    : pendingPartition[activeSegment].length;
  const activePageInfo = activeSegment === 'approved'
    ? libPageInfo
    : activeSegment === 'all'
      ? allPageInfo
      : pendingPageInfo;
  const activeTotal = activePageInfo.total;
  const pendingLoading = pending === null && pendingStatus === 'loading';

  const renderSavedEmpty = (): ReactNode => (
    <div className="home-empty">
      <CompactEmpty
        icon={<Bookmark size={16} />}
        title="No builds yet"
        line="Start blank or import a build."
      />
    </div>
  );

  const renderSharedEmpty = (segment: SharedSegment = 'approved'): ReactNode => {
    if (segment === 'in_review') {
      return (
        <div className="home-empty">
          <CompactEmpty
            icon={<Inbox size={16} />}
            title="No submissions in review"
            line="Pending submissions appear here while they wait for review."
          />
        </div>
      );
    }
    if (segment === 'needs_changes') {
      return (
        <div className="home-empty">
          <CompactEmpty
            icon={<AlertTriangle size={16} />}
            title="No submissions need changes"
            line="Submissions with reviewer-requested changes appear here."
          />
        </div>
      );
    }
    if (segment === 'declined') {
      return (
        <div className="home-empty">
          <CompactEmpty
            icon={<XCircle size={16} />}
            title="No declined submissions"
            line="Declined submissions appear here with the reviewer’s note."
          />
        </div>
      );
    }
    if (segment === 'all') {
      return (
        <div className="home-empty">
          <CompactEmpty
            icon={<ShieldCheck size={16} />}
            title="No shared builds yet"
            line={apiEnabled ? 'Approved and reviewed community submissions appear here.' : 'Approved builds ship in the data snapshot.'}
          />
        </div>
      );
    }
    return (
      <div className="home-empty">
        <CompactEmpty
          icon={<ShieldCheck size={16} />}
          title={apiEnabled ? 'No approved builds yet' : 'No shared builds yet'}
          line={apiEnabled ? 'Approved community builds appear here.' : 'Approved builds ship in the data snapshot.'}
        />
      </div>
    );
  };

  const renderSharedNoMatches = (segment: SharedSegment): ReactNode => (
    <div className="home-empty">
      <CompactEmpty
        icon={<Search size={16} />}
        title={`No ${segmentMatchNoun[segment]} match`}
        line="Try another filter or search."
      />
      <div className="home-empty-action"><button type="button" className="btn btn-sm" onClick={clearSharedFilters}>Clear filters</button></div>
    </div>
  );

  const renderLiveSharedLoading = (): ReactNode => (
    <div className="home-empty">
      <CompactEmpty
        icon={<RefreshCw size={16} className="spin" />}
        title="Loading shared builds"
        line="Fetching approved community builds."
      />
    </div>
  );

  const renderLiveSharedError = (): ReactNode => (
    <div className="home-empty">
      <CompactEmpty
        icon={<AlertTriangle size={16} />}
        title="Shared builds unavailable"
        line="Could not load approved community builds. Showing the bundled snapshot if available."
      />
      <div className="home-empty-action">
        <button type="button" className="btn btn-sm btn-gold" onClick={() => setLiveSharedReload((n) => n + 1)}>
          <RefreshCw size={12} aria-hidden="true" /> Retry
        </button>
      </div>
    </div>
  );

  const renderPendingLoading = (segment: SharedSegment): ReactNode => (
    <div className="home-empty">
      <CompactEmpty
        icon={<RefreshCw size={16} className="spin" />}
        title={`Loading ${segmentLabel(segment).toLowerCase()}`}
        line="Fetching pending submissions."
      />
    </div>
  );

  const renderPendingUnavailable = (segment: SharedSegment): ReactNode => (
    <div className="home-empty">
      <CompactEmpty
        icon={<AlertTriangle size={16} />}
        title={`${segmentLabel(segment)} unavailable`}
        line="Could not load pending submissions."
      />
      <div className="home-empty-action">
        <button type="button" className="btn btn-sm btn-gold" onClick={retryPending}>
          <RefreshCw size={12} aria-hidden="true" /> Retry
        </button>
      </div>
    </div>
  );

  const renderPendingError = (): ReactNode => (
    pendingError ? (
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
    ) : null
  );

  const renderPendingStale = (): ReactNode => (
    pendingMeta?.stale ? (
      <div className="pending-stale-line" role="status">
        <AlertTriangle size={12} aria-hidden="true" /> Showing the last cached pending list.
        <button type="button" className="link-btn" onClick={retryPending} disabled={pendingStatus === 'loading'}>Retry</button>
      </div>
    ) : null
  );

  const renderSharedToolbarSegments = (): ReactNode => {
    const segments = apiEnabled ? SHARED_SEGMENTS : SHARED_SEGMENTS.filter((segment) => segment.id === 'approved');
    return (
      <div className="shared-segments-row">
        <div className="shared-segments" role="tablist" aria-label="Shared build status">
          {segments.map((segment) => {
            const active = activeSegment === segment.id;
            const toneClass = segment.id === 'needs_changes' || segment.id === 'declined' ? ` seg-${segment.id}` : '';
            return (
              <button
                key={segment.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`shared-segment${active ? ' is-active' : ''}${toneClass}`}
                onClick={() => selectSharedSegment(segment.id)}
              >
                {segment.label} <span className="shared-segment-count">{formatNumber(segmentCount(segment.id))}</span>
                {segment.id === 'in_review' && pendingStatus === 'loading' && (
                  <RefreshCw size={11} className="spin" aria-hidden="true" />
                )}
              </button>
            );
          })}
        </div>
        <div className="shared-segments-actions">
          <button
            type="button"
            className="btn btn-sm btn-ghost home-submissions-btn"
            onClick={openSubmissions}
          >
            <Inbox size={12} aria-hidden="true" /> Submissions{submissionsCount > 0 ? ` (${formatNumber(submissionsCount)})` : ''}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div className={`home${activeTab === 'compare' ? ' is-compare' : ''}`}>
      <div className="page-wrap">
        <header className="home-head">
          <h1 className="sr-only">Builds</h1>
          <div className="home-tb-row home-tb-row1">
            <div className="home-tabs" role="tablist" aria-label="Builds, shared builds and compare">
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
              >
                <ShieldCheck size={12} aria-hidden="true" /> Shared <span className="home-tab-count">{formatNumber(sharedBadgeCount)}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'compare'}
                className={`home-tab home-tab-compare${activeTab === 'compare' ? ' is-active' : ''}`}
                onClick={() => selectTab('compare')}
              >
                <Scale size={12} aria-hidden="true" /> Compare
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
                  onChange={(e) => changeSharedQuery(e.target.value)}
                  aria-label={searchLabel}
                />
              </div>
              {(activeTab === 'shared' || builds.length > 0) && (
                <div className="home-controls">
                  {activeTab === 'saved' && (
                    <select
                      className="obs-field obs-field-sm home-sort"
                      value={savedSort}
                      onChange={(e) => changeSavedSort(e.target.value as SavedSort)}
                      aria-label="Sort saved builds (ascending or descending)"
                    >
                      {SAVED_SORT_OPTIONS.map((option) => (
                        <option key={option.id} value={option.id}>{option.label}</option>
                      ))}
                    </select>
                  )}
                  {activeTab === 'shared' && (
                    <select
                      className="obs-field obs-field-sm home-sort home-shared-sort"
                      value={sharedSort}
                      onChange={(e) => changeSharedSort(e.target.value as SharedSort)}
                      aria-label="Sort shared builds (ascending or descending)"
                    >
                      {SHARED_SORT_OPTIONS.map((option) => (
                        <option key={option.id} value={option.id}>{option.label}</option>
                      ))}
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
                                onChange={(e) => changeSharedSpec(e.target.value)}
                                aria-label="Filter shared builds by specialization"
                              >
                                <option value="all">All specializations ({formatNumber(allSharedCount)})</option>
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
                                onChange={(e) => changeSharedStage(e.target.value)}
                                aria-label="Filter shared builds by stage"
                              >
                                <option value="all">All stages ({formatNumber(allSharedCount)})</option>
                                {stageOptions.map((s) => (
                                  <option key={s.id} value={s.id}>{s.label} ({formatNumber(s.count)})</option>
                                ))}
                              </select>
                            </label>
                            <label className="lib-filter-field">
                              <span>Class (party)</span>
                              <select
                                className="obs-field obs-field-sm"
                                value={libClass}
                                onChange={(e) => changeSharedClass(e.target.value)}
                                aria-label="Filter shared builds by class"
                              >
                                <option value="all">All classes ({formatNumber(allSharedCount)})</option>
                                {classOptions.map((option) => (
                                  <option key={option.name} value={option.name}>{option.name} ({formatNumber(option.count)})</option>
                                ))}
                              </select>
                            </label>
                            <div className="home-filters-foot">
                              <span className="lib-count">
                                Showing <strong>{activeTotal === 0 ? '0' : `${formatNumber(activePageInfo.from)}–${formatNumber(activePageInfo.to)}`}</strong> of <strong>{formatNumber(activeTotal)}</strong>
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
                            {savedFilterCount > 0 && (
                              <div className="home-filters-foot is-end">
                                <button type="button" className="link-btn" onClick={clearSavedFilters}>Clear filters</button>
                              </div>
                            )}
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
                  {activeTab === 'shared' && (
                    <span className="home-res-count home-shared-count" aria-live="polite">
                      Showing{' '}
                      <strong>
                        {activeTotal === 0 ? '0' : `${formatNumber(activePageInfo.from)}–${formatNumber(activePageInfo.to)}`}
                      </strong>{' '}
                      of <strong>{formatNumber(activeTotal)}</strong>
                    </span>
                  )}
                </div>
              )}
            </div>
          )}
        </header>

        {activeTab === 'compare' ? (
          <main className="compare-panel" role="tabpanel" aria-label="Compare">
            {compareShards.error ? (
              <div className="home-compare-state" role="alert">
                <AlertTriangle size={15} aria-hidden="true" />
                <div>
                  <strong>Compare data could not be loaded.</strong>
                  <p>{compareShards.error}</p>
                  <button type="button" className="btn btn-sm btn-gold" onClick={compareShards.retry}>Retry</button>
                </div>
              </div>
            ) : !compareShards.ready ? (
              <RouteFallback />
            ) : (
              <Suspense fallback={<RouteFallback />}>
                <ComparePage embedded />
              </Suspense>
            )}
          </main>
        ) : activeTab === 'shared' ? (
          <main ref={sharedPanelRef} className="lib-panel shared-panel" role="tabpanel" aria-label="Shared">
            {renderSharedToolbarSegments()}
            {activeSegment === 'approved' ? (
              approvedCount === 0 ? (
                apiEnabled && liveSharedStatus === 'loading'
                  ? renderLiveSharedLoading()
                  : apiEnabled && liveSharedStatus === 'error'
                    ? renderLiveSharedError()
                    : renderSharedEmpty('approved')
              ) : filteredShared.length === 0 ? renderSharedNoMatches('approved') : (
                <>
                  <div className="hl-table hl-shared-table" role="table" aria-label="Approved shared builds">
                    <SharedTableHead sort={sharedSort} onSort={changeSharedSort} />
                    <div className="hl-tbody" role="rowgroup">
                      {libPageInfo.items.map((rec, i) => (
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
                  <SharedPagination
                    page={libPageInfo.page}
                    pageCount={libPageInfo.pageCount}
                    total={libPageInfo.total}
                    from={libPageInfo.from}
                    to={libPageInfo.to}
                    noun="shared builds"
                    label="Approved shared builds pagination"
                    onPage={goToSharedPage(setLibPage)}
                  />
                </>
              )
            ) : activeSegment === 'all' ? (
              <>
                {renderPendingError()}
                {renderPendingStale()}
                {allSharedRows.length === 0 ? (
                  pendingLoading && approvedCount === 0
                    ? renderPendingLoading('in_review')
                    : pendingError && approvedCount === 0 && pendingAllCount === 0
                      ? renderPendingUnavailable('in_review')
                      : allSharedCount === 0
                        ? (approvedCount === 0 && apiEnabled && liveSharedStatus === 'loading'
                          ? renderLiveSharedLoading()
                          : approvedCount === 0 && apiEnabled && liveSharedStatus === 'error'
                            ? renderLiveSharedError()
                            : renderSharedEmpty('all'))
                        : renderSharedNoMatches('all')
                ) : (
                  <>
                    <div className="hl-table hl-shared-table hl-all-table" role="table" aria-label="All shared builds and submissions">
                      <SharedTableHead sort={sharedSort} onSort={changeSharedSort} />
                      <div className="hl-tbody" role="rowgroup">
                        {allPageInfo.items.map((row, i) => (
                          row.kind === 'approved' ? (
                            <SharedBuildRow
                              key={row.key}
                              rec={row.rec}
                              tiles={sharedPartyTiles(row.rec, index)}
                              position={i}
                              vote={mergedVoteForShared(row.rec, liveVotes)}
                              onSaveCopy={copySharedBuild}
                            />
                          ) : (
                            <PendingRow
                              key={row.key}
                              item={row.item}
                              index={index}
                              position={i}
                              onDetails={(entry) => navigate(`/shared/${encodeURIComponent(entry.slug || entry.submissionId || (entry.id ?? ''))}`)}
                            />
                          )
                        ))}
                      </div>
                    </div>
                    <SharedPagination
                      page={allPageInfo.page}
                      pageCount={allPageInfo.pageCount}
                      total={allPageInfo.total}
                      from={allPageInfo.from}
                      to={allPageInfo.to}
                      noun="shared builds and submissions"
                      label="All shared builds pagination"
                      onPage={goToSharedPage(setAllPage)}
                    />
                  </>
                )}
              </>
            ) : (
              <>
                {renderPendingError()}
                {renderPendingStale()}
                {activePendingRawCount === 0 ? (
                  pendingLoading
                    ? renderPendingLoading(activeSegment)
                    : pendingError
                      ? renderPendingUnavailable(activeSegment)
                      : renderSharedEmpty(activeSegment)
                ) : activePendingFiltered.length === 0 ? renderSharedNoMatches(activeSegment) : (
                  <>
                    <div
                      className="hl-table hl-shared-table hl-pending-table"
                      role="table"
                      aria-label={activeSegment === 'in_review'
                        ? 'Submissions in review'
                        : activeSegment === 'needs_changes'
                          ? 'Submissions needing changes'
                          : 'Declined submissions'}
                    >
                      <PendingTableHead sort={sharedSort} onSort={changeSharedSort} />
                      <div className="hl-tbody" role="rowgroup">
                        {pendingPageInfo.items.map((item, i) => (
                          <PendingRow
                            key={item.id ?? item.submissionId ?? item.issueNumber ?? (pendingKey(item) || `${pendingPageInfo.start + i}`)}
                            item={item}
                            index={index}
                            position={i}
                            onDetails={(entry) => navigate(`/shared/${encodeURIComponent(entry.slug || entry.submissionId || (entry.id ?? ''))}`)}
                          />
                        ))}
                      </div>
                    </div>
                    <SharedPagination
                      page={pendingPageInfo.page}
                      pageCount={pendingPageInfo.pageCount}
                      total={pendingPageInfo.total}
                      from={pendingPageInfo.from}
                      to={pendingPageInfo.to}
                      noun={segmentMatchNoun[activeSegment]}
                      label={`${segmentLabel(activeSegment)} pagination`}
                      onPage={goToSharedPage(setPendingPage)}
                    />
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
              <div className="hl-table hl-saved-table" role="table" aria-label="Builds" onKeyDown={handleSavedTableKeyDown}>
                <SavedTableHead sort={savedSort} onSort={setSavedSort} />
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
                        onOpen={(build) => navigate(`/build/${build.id}`)}
                        onSubmit={(build) => navigate(`/build/${build.id}/submit`)}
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
        subtitle="Status, reviewer notes, links and revisions."
        size="lg"
      >
        <SubmissionsPanel
          receipts={receipts}
          sharedBuilds={sharedLike}
          existingBuildIds={existingBuildIds}
          onRemove={handleRemoveReceipt}
          onResubmit={handleResubmitReceipt}
        />
      </Modal>

      <Modal
        open={importOpen}
        onClose={closeImport}
        title="Import"
        subtitle="Build code/link, .atlas.json, Siralim Planner link, macro text/SAM1 code, or Siralim in-game export text."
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
            placeholder="Paste SA1… build code/link, Siralim Planner link, SAM1… macro code/link, Copy-Macro text, Siralim in-game export text, or JSON…"
            value={importText}
            onChange={(e) => {
              setImportText(e.target.value);
              setImportError(null);
              setImportNames({});
              setMacroCopyStatus(null);
              setMacroImportError(null);
            }}
            spellCheck={false}
            aria-label="Build code, share link, Siralim Planner link, macro text or SAM1 code, Siralim in-game export text, or JSON"
          />
          {importError && <div className="form-error" role="alert"><AlertTriangle size={13} aria-hidden="true" /> {importError}</div>}
          {isPlannerImport && plannerPreview ? (
            <PlannerImportPreviewPanel result={plannerPreview} />
          ) : null}
          {isExportImport && exportDraft && exportBuild ? (
            <SiralimExportPreviewPanel draft={exportDraft} build={exportBuild} />
          ) : null}
          {isMacroImport ? (
            <div className="import-macro-preview" data-home-macro-import>
              {macroPreview ? (
                <MacroImportPanel
                  preview={macroPreview}
                  nameOverrides={importNames}
                  onNameChange={(blockIndex, name) => setImportNames((prev) => ({ ...prev, [blockIndex]: name }))}
                  ariaLabel="Macro import preview"
                />
              ) : null}
              {builds.length > 0 ? (
                <div className="import-macro-target">
                  <label className="wbm-field-label" htmlFor="home-macro-target">Add to local build</label>
                  <select
                    id="home-macro-target"
                    className="select"
                    value={resolvedMacroTargetId}
                    onChange={(e) => { setMacroTargetBuildId(e.target.value); setMacroImportError(null); }}
                    aria-label="Local build to receive the imported macro"
                  >
                    {builds.map((build) => <option key={build.id} value={build.id}>{build.name}</option>)}
                  </select>
                </div>
              ) : (
                <p className="import-macro-hint">
                  No local builds yet. Create a build first to add macros, or use Copy macro to copy the text.
                </p>
              )}
              {macroImportError && <div className="form-error" role="alert"><AlertTriangle size={13} aria-hidden="true" /> {macroImportError}</div>}
              {macroCopyStatus ? <p className="import-macro-status" role="status">{macroCopyStatus}</p> : null}
              <p className="import-macro-hint">
                Macros are added to the chosen build as one Undo step; the 24-macro and 20-line caps apply. In-game Copy Macro text needs a macro name line followed by lines starting with “If ”.
              </p>
            </div>
          ) : null}
          {isPlannerImport && plannerPreview?.ok && plannerPreview.draft ? (
            <p className="import-target-name">
              New local build: <strong>{plannerImportBuildName(plannerPreview.preview)}</strong> · artifact details, gems, cards, guilds and personality stay empty.
            </p>
          ) : null}
          {!isMacroImport && !isPlannerImport && !isExportImport ? (
            <>
              <label className="import-reset-option">
                <input
                  type="checkbox"
                  checked={importResetProgress}
                  onChange={(e) => setImportResetProgress(e.target.checked)}
                />
                <span>Reset acquisition progress after import</span>
              </label>
              <p className="import-reset-hint">
                Off by default: checklist ticks saved in the imported build are kept. Tick this to start the checklist fresh.
              </p>
            </>
          ) : null}
          <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn btn-ghost" onClick={closeImport}>Cancel</button>
            {isMacroImport ? (
              <>
                <button type="button" className="btn btn-secondary" onClick={() => void copyImportMacroText()} disabled={!importText.trim()}>
                  <Copy size={13} aria-hidden="true" /> Copy macro
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={tryAddImportMacro}
                  disabled={!importText.trim() || macroPreviewMacros.length === 0 || !resolvedMacroTargetId}
                >
                  <Upload size={13} aria-hidden="true" /> Add to build
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => tryImport(importText)} disabled={!importText.trim()}>
                <Upload size={13} aria-hidden="true" /> {isPlannerImport || isExportImport ? 'Import as new build' : 'Import build'}
              </button>
            )}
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
        <p className="muted">“{deleteTarget?.name}” will be removed from Builds. Submission receipts stay. Export a build copy first to keep it.</p>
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
