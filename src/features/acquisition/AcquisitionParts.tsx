/**
 * Shared Acquisition UI pieces used by both the Farm board and Route command views:
 * task rows with real tiles + Codex deep links, source chip, copy menu/fallback modal,
 * undo/reset controls and budget/category widgets. No native title tooltips.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check, ExternalLink, RotateCcw, Undo2,
} from 'lucide-react';
import type { AppData, DataIndexes } from '../../lib/types';
import { EVIDENCE_KINDS } from '../../lib/format';
import { InfoTip } from '../../components/InfoTip';
import { Modal } from '../../components/ui';
import { SourcesBlock } from '../../components/SourceCard';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuTrigger,
  type ContextMenuEntry,
} from '../../components/ContextMenu';
import { copyTextToClipboard } from '../../lib/submissions';
import {
  acquisitionDisplaySourceLabel,
  acquisitionTaskSource,
  type AcquisitionClaimView,
  type AcquisitionSourceCounts,
  type AcquisitionTask,
  type AcquisitionTaskProgress,
} from '../../lib/acquisition';
import {
  acquisitionTaskVisual,
  type AcquisitionTaskVisual,
} from '../../lib/acquisitionRoutes';

export type AcquisitionCopyKind = 'remaining' | 'shopping' | 'byRoute' | 'unknown';

export function acqAssetUrl(path: string): string {
  const base = import.meta.env?.BASE_URL ?? './';
  const prefix = base.endsWith('/') ? base : `${base}/`;
  return `${prefix}${path.replace(/^\/+/, '')}`;
}

export interface AcqTileProps {
  visual: AcquisitionTaskVisual;
  size?: 'md' | 'lg';
  className?: string;
}

/** Real game sprite/icon tile; honest monogram glyph + class rail when no icon exists. */
export function AcqTile({ visual, size = 'md', className = '' }: AcqTileProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [visual.image]);
  const showImage = Boolean(visual.image) && !failed;
  const klass = visual.classSlug ? ` acq-klass-${visual.classSlug}` : '';
  const cls = `acq-tile acq-tile-${visual.iconKind}${size === 'lg' ? ' acq-tile-lg' : ''}${klass}${className ? ` ${className}` : ''}`;
  return (
    <span className={cls} aria-hidden="true" data-acq-tile={visual.iconKind}>
      {showImage ? (
        <img
          className={`acq-tile-img${visual.iconKind === 'sprite' ? ' is-sprite' : ''}`}
          src={acqAssetUrl(visual.image as string)}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="acq-tile-glyph">{visual.glyph}</span>
      )}
    </span>
  );
}

/** Aggregate source badge (Game / Wiki / Game + Wiki / No source recorded) opening shared SourcesBlock in an InfoTip dialog. */
export function TaskSourceChip({ task }: { task: AcquisitionTask }) {
  const info = acquisitionTaskSource(task);
  const display = acquisitionDisplaySourceLabel(info.label);
  return (
    <InfoTip
      plain
      variant="dialog"
      hoverOpen
      placement="top"
      maxWidth={380}
      contentClassName="wb-source-tip-pop acq-source-tip-pop"
      triggerClassName="acq-source-trigger"
      label={`Sources for ${task.title}: ${display}`}
      content={(
        <SourcesBlock
          claims={task.claims}
          title={task.title}
          subtitle={task.subtitle || undefined}
          emptyText="No sources recorded for this item."
          compact
        />
      )}
    >
      <span className={`acq-source acq-source-${info.tone}`} data-acq-source={info.label}>
        {display}
      </span>
    </InfoTip>
  );
}

export function ClaimList({ views }: { views: AcquisitionClaimView[] }) {
  if (views.length === 0) {
    return (
      <p className="acq-claim-empty">
        No sources recorded — track manually. Rules-derived details above come from snapshot rules.
      </p>
    );
  }
  return (
    <ul className="acq-claims">
      {views.map((view, i) => {
        const { claim } = view;
        const kindLabel = EVIDENCE_KINDS[claim.kind] ?? claim.kind;
        return (
          <li key={`${claim.kind}-${claim.label}-${i}`} className="acq-claim">
            <div className="acq-claim-head">
              <span className="acq-claim-kind">{kindLabel}</span>
              <span className={`acq-source acq-source-${view.tone}`}>{view.label}</span>
            </div>
            <div className="acq-claim-label">{claim.label}</div>
            {claim.detail ? <p className="acq-claim-note">{claim.detail}</p> : null}
            {(claim.location || claim.cost || claim.prerequisites) ? (
              <dl className="acq-claim-meta">
                {claim.location ? <div><dt>Where</dt><dd>{claim.location}</dd></div> : null}
                {claim.cost ? <div><dt>Cost</dt><dd>{claim.cost}</dd></div> : null}
                {claim.prerequisites ? <div><dt>Requires</dt><dd>{claim.prerequisites}</dd></div> : null}
              </dl>
            ) : null}
            {view.url ? (
              <a className="acq-claim-link" href={view.url} target="_blank" rel="noreferrer noopener">
                {view.url} <ExternalLink size={11} aria-hidden="true" />
              </a>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export interface AcqTaskRowProps {
  task: AcquisitionTask;
  checked: boolean;
  isNext: boolean;
  onToggle: (id: string) => void;
  data: AppData;
  index: DataIndexes;
  /** Hidden done rows stay in the DOM (Show done toggle) so counts/tests stay stable. */
  hidden?: boolean;
  className?: string;
}

/** Richer checklist row: checkbox, real tile/class rail, source chip, Codex link + how-to. */
export function AcqTaskRow({
  task, checked, isNext, onToggle, data, index, hidden = false, className = '',
}: AcqTaskRowProps) {
  const info = acquisitionTaskSource(task);
  const visual = acquisitionTaskVisual(task, data, index);
  const claimCount = info.claimCount;
  const menu = useContextMenu();
  const trigger = useContextMenuTrigger(menu, () => {
    const items: ContextMenuEntry[] = [
      menuItem('task-toggle', checked ? 'Mark not done' : 'Mark done', () => onToggle(task.id)),
      menuSeparator('task-sep-1'),
      menuItem('task-copy-name', 'Copy name', () => { void copyTextToClipboard(task.title); }),
      menuItem('task-copy-details', 'Copy task details', () => {
        const lines = [
          `${task.title}${task.qty ? ` ${task.qty}` : ''}`,
          task.subtitle,
          task.where,
          task.cost,
          task.gate,
          ...task.steps,
        ].filter((line): line is string => typeof line === 'string' && line.trim().length > 0);
        void copyTextToClipboard(lines.join('\n'));
      }),
    ];
    if (visual.codexUrl) {
      items.push(menuItem('task-open-codex', 'Open in Codex', () => {
        window.location.hash = visual.codexUrl as string;
      }));
    }
    return items;
  });
  return (
    <li
      className={`acq-row acq-task${checked ? ' is-done' : ''}${isNext ? ' is-next' : ''}${hidden ? ' is-row-hidden' : ''}${className ? ` ${className}` : ''}`}
      hidden={hidden || undefined}
      tabIndex={0}
      data-acq-id={task.id}
      data-acq-entity={task.entityId}
      data-acq-category={task.category}
      data-acq-type={task.type}
      data-acq-phase={task.phase}
      data-acq-source={info.label}
      {...trigger}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={`${checked ? 'Uncheck' : 'Check'} ${task.title}${task.qty ? ` (${task.qty})` : ''}`}
        className={`acq-check${checked ? ' is-done' : ''}`}
        onClick={() => onToggle(task.id)}
      >
        {checked ? <Check size={13} aria-hidden="true" /> : null}
      </button>
      <AcqTile visual={visual} />
      <div className="acq-row-main">
        <div className="acq-row-title">
          <strong>{task.title}</strong>
          {task.qty ? <span className="acq-qty">{task.qty}</span> : null}
          {isNext ? <span className="acq-next-tag">Next</span> : null}
          <TaskSourceChip task={task} />
          <span className="acq-claim-count" aria-label={`${claimCount} source claim${claimCount === 1 ? '' : 's'}`}>
            {claimCount} claim{claimCount === 1 ? '' : 's'}
          </span>
          {visual.codexUrl ? (
            <a
              className="acq-codex"
              href={visual.codexUrl}
              aria-label={`Open ${task.title} in Codex`}
              data-acq-codex-link={task.id}
            >
              <ExternalLink size={12} aria-hidden="true" />
            </a>
          ) : null}
        </div>
        {task.subtitle ? <p className="acq-row-sub">{task.subtitle}</p> : null}
        {(task.where || task.cost || task.gate) ? (
          <div className="acq-row-meta">
            {task.where ? <span className="acq-meta-where">{task.where}</span> : null}
            {task.cost ? <span className="acq-meta-cost">{task.cost}</span> : null}
            {task.gate ? <span className="acq-meta-gate">{task.gate}</span> : null}
          </div>
        ) : null}
        <details className="acq-details">
          <summary className="acq-details-summary">
            How to get &amp; sources{claimCount > 0 ? ` (${claimCount})` : ' · no source recorded'}
          </summary>
          <div className="acq-details-body">
            {task.uses.length > 0 ? (
              <div className="acq-detail-group">
                <span className="acq-detail-kicker">Needed for</span>
                <ul className="acq-bullets">
                  {task.uses.map((use) => <li key={use}>{use}</li>)}
                </ul>
              </div>
            ) : null}
            {task.steps.length > 0 ? (
              <div className="acq-detail-group">
                <span className="acq-detail-kicker">How to get</span>
                <ul className="acq-bullets">
                  {task.steps.map((step) => <li key={step}>{step}</li>)}
                </ul>
              </div>
            ) : null}
            {(task.prerequisites.length > 0 || task.notes.length > 0) ? (
              <div className="acq-detail-group">
                <span className="acq-detail-kicker">Requirements &amp; notes</span>
                <ul className="acq-bullets">
                  {task.prerequisites.map((prereq) => <li key={`req-${prereq}`}>{prereq}</li>)}
                  {task.notes.map((note) => <li key={`note-${note}`}>{note}</li>)}
                </ul>
              </div>
            ) : null}
            <div className="acq-detail-group">
              <span className="acq-detail-kicker">Source claims</span>
              <ClaimList views={task.claimViews} />
            </div>
          </div>
        </details>
      </div>
      {menu.menu}
    </li>
  );
}

export interface UndoStripProps {
  undo: { label: string; previous: string[] } | null;
  onUndo: () => void;
}

export function UndoStrip({ undo, onUndo }: UndoStripProps) {
  if (!undo) return null;
  return (
    <div className="acq-undo-strip" role="status" aria-live="polite">
      <span className="acq-undo-wrap">
        <button
          type="button"
          className="acq-undo-btn"
          onClick={onUndo}
          aria-label={`Undo: ${undo.label}`}
          data-acq-undo=""
        >
          <Undo2 size={12} aria-hidden="true" /> Undo
        </button>
        <span className="acq-undo-label">{undo.label}</span>
      </span>
    </div>
  );
}

export interface ResetControlProps {
  doneCount: number;
  confirming: boolean;
  onAsk: () => void;
  onCancel: () => void;
  onConfirm: () => void;
}

export function ResetControl({ doneCount, confirming, onAsk, onCancel, onConfirm }: ResetControlProps) {
  if (confirming) {
    return (
      <span className="acq-reset-confirm" role="group" aria-label="Confirm reset acquisition progress">
        <span className="acq-reset-q">Clear {doneCount} tick{doneCount === 1 ? '' : 's'}?</span>
        <button type="button" className="acq-reset acq-reset-yes" onClick={onConfirm}>Confirm reset</button>
        <button type="button" className="acq-reset" onClick={onCancel}>Cancel</button>
      </span>
    );
  }
  return (
    <button
      type="button"
      className="acq-reset"
      onClick={onAsk}
      disabled={doneCount === 0}
      aria-label="Reset acquisition progress"
    >
      <RotateCcw size={12} aria-hidden="true" /> Reset progress
    </button>
  );
}

export interface CopyMenuProps {
  missingCount: number;
  shoppingLines: number;
  routeCount: number;
  unknownMissing: number;
  onCopy: (kind: AcquisitionCopyKind) => void;
  disabled?: boolean;
}

const COPY_ITEMS: { kind: AcquisitionCopyKind; label: string }[] = [
  { kind: 'remaining', label: 'Copy remaining' },
  { kind: 'shopping', label: 'Copy shopping list' },
  { kind: 'byRoute', label: 'Copy by farm route' },
  { kind: 'unknown', label: 'Copy no-source list' },
];

/** Copy ▾ menu (default action remains Copy remaining with the locked plaintext format). */
export function CopyMenu({
  missingCount, shoppingLines, routeCount, unknownMissing, onCopy, disabled = false,
}: CopyMenuProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useCallback(() => setOpen(false), []);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
        const trigger = wrapRef.current?.querySelector<HTMLButtonElement>('.acq-copy-menu-btn');
        trigger?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    const first = menuRef.current?.querySelector<HTMLButtonElement>('[role="menuitem"]');
    first?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, close]);

  const descFor = (kind: AcquisitionCopyKind): string => {
    if (kind === 'remaining') {
      return `Phase-first plaintext · ${missingCount} missing item${missingCount === 1 ? '' : 's'} · same format as today`;
    }
    if (kind === 'shopping') {
      return `${shoppingLines} lines · quantities, vendors, costs (full build)`;
    }
    if (kind === 'byRoute') {
      return `${routeCount} source route${routeCount === 1 ? '' : 's'} · ${missingCount} missing item${missingCount === 1 ? '' : 's'}`;
    }
    return `${unknownMissing} missing item${unknownMissing === 1 ? '' : 's'} with 0 claims · for source enrichment`;
  };

  return (
    <div className="acq-menu-wrap" ref={wrapRef}>
      <button
        type="button"
        className="acq-extra-btn acq-copy-menu-btn"
        data-acq-copy-menu=""
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
      >
        <CopyGlyph /> Copy <span aria-hidden="true">▾</span>
      </button>
      {open ? (
        <div className="acq-copy-menu" id="acq-copy-menu" role="menu" aria-label="Copy acquisition lists" ref={menuRef}>
          {COPY_ITEMS.map((item) => (
            <button
              key={item.kind}
              type="button"
              role="menuitem"
              data-acq-copy-menu-item={item.kind}
              onClick={() => {
                setOpen(false);
                onCopy(item.kind);
              }}
            >
              <b>
                {item.label}
                {item.kind === 'remaining' ? <span className="acq-menu-default">Default</span> : null}
              </b>
              <span>{descFor(item.kind)}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function CopyGlyph() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <rect width="14" height="14" x="8" y="8" rx="2" ry="2" />
      <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2" />
    </svg>
  );
}

export interface CopyFallbackModalProps {
  text: string | null;
  label: string;
  onClose: () => void;
}

/** Clipboard fallback: visible readonly textarea with Select all when the clipboard is blocked. */
export function CopyFallbackModal({ text, label, onClose }: CopyFallbackModalProps) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [copied, setCopied] = useState(false);
  useEffect(() => { setCopied(false); }, [text]);
  if (!text) return null;
  return (
    <Modal
      open
      onClose={onClose}
      title="Copy acquisition list"
      subtitle={label}
      size="md"
      className="acq-fallback-modal"
      footer={(
        <div className="acq-copy-actions">
          <button
            type="button"
            className="btn btn-ghost acq-fallback-close"
            onClick={onClose}
          >
            Close
          </button>
          <button
            type="button"
            className="btn btn-primary acq-fallback-select"
            data-autofocus
            onClick={() => {
              const el = ref.current;
              if (!el) return;
              el.focus();
              el.select();
              try {
                if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
                  document.execCommand('copy');
                }
              } catch {
                // Selection stays visible for manual copy.
              }
              setCopied(true);
            }}
          >
            {copied ? 'Select all again' : 'Select all'}
          </button>
        </div>
      )}
    >
      <p className="acq-fallback-note">
        Clipboard access was blocked. The list is selected below — press Ctrl/⌘+C to copy it.
      </p>
      <textarea
        ref={ref}
        className="acq-fallback-text"
        readOnly
        value={text}
        aria-label={`${label} plaintext`}
        spellCheck={false}
        rows={12}
      />
    </Modal>
  );
}

export function ProgressRing({
  pct, size = 72, stroke = 6, label,
}: {
  pct: number;
  size?: number;
  stroke?: number;
  label?: string;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const cx = size / 2;
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <svg
      className="acq-ring-svg"
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      focusable="false"
    >
      <circle cx={cx} cy={cx} r={r} fill="none" stroke="#262c25" strokeWidth={stroke} />
      <circle
        cx={cx}
        cy={cx}
        r={r}
        fill="none"
        stroke="#e2c47a"
        strokeWidth={stroke}
        strokeDasharray={c.toFixed(1)}
        strokeDashoffset={(c * (1 - clamped / 100)).toFixed(1)}
        transform={`rotate(-90 ${cx} ${cx})`}
      />
    </svg>
  );
}

export function MixBar({
  counts,
  total,
  label,
}: {
  counts: AcquisitionSourceCounts;
  total: number;
  label: string;
}) {
  const order: { key: keyof typeof counts; label: string; color: string }[] = [
    { key: 'game', label: 'Game', color: '#7fa891' },
    { key: 'wiki', label: 'Wiki', color: '#c0a25c' },
    { key: 'both', label: 'Game + Wiki', color: '#e2c47a' },
    { key: 'unknown', label: 'No source recorded', color: '#6f766a' },
  ];
  const summary = order.map((item) => `${item.label} ${counts[item.key]}`).join(', ');
  return (
    <div className="acq-mix-bar" role="img" aria-label={`${label}: ${summary}`}>
      {order.map((item) => counts[item.key] > 0 ? (
        <span
          key={item.key}
          className={item.key === 'unknown' ? 'is-unknown' : ''}
          style={{ width: `${total > 0 ? (counts[item.key] / total) * 100 : 0}%`, background: item.color }}
        />
      ) : null)}
    </div>
  );
}

export function MixLegend({ counts }: { counts: AcquisitionSourceCounts }) {
  const order: { key: keyof typeof counts; label: string; color: string }[] = [
    { key: 'game', label: 'Game', color: '#7fa891' },
    { key: 'wiki', label: 'Wiki', color: '#c0a25c' },
    { key: 'both', label: 'Game + Wiki', color: '#e2c47a' },
    { key: 'unknown', label: 'No source recorded', color: '#6f766a' },
  ];
  return (
    <div className="acq-mix-legend">
      {order.map((item) => (item.key === 'unknown' && counts.unknown === 0 ? null : (
        <span className="acq-mix-item" key={item.key}>
          <i className="acq-dot" style={{ background: item.color }} />{item.label}<b>{counts[item.key]}</b>
        </span>
      )))}
    </div>
  );
}

export function SourceInfoTip() {
  return (
    <InfoTip
      placement="top"
      label="Source labels explained"
      title="Source labels"
      content={(
        <>
          <p>Game = recorded in installed 2.0 game data; Wiki = recorded on the Siralim Wiki; Game + Wiki = both agree; No source recorded = no source claim recorded in the snapshot.</p>
          <p>Labels stay Game, Wiki, Game + Wiki and No source recorded — nothing is averaged or upgraded.</p>
        </>
      )}
    />
  );
}

export function SourceMix({
  counts, total, showAllLabel = true,
}: {
  counts: AcquisitionSourceCounts;
  total: number;
  showAllLabel?: boolean;
}) {
  return (
    <div className="acq-mix">
      <div className="acq-mix-head">
        <span>{showAllLabel ? `All ${total} items by source` : `All ${total} items`}</span>
        <SourceInfoTip />
      </div>
      <MixBar counts={counts} total={total} label="Source mix" />
      <MixLegend counts={counts} />
    </div>
  );
}

export interface CategoryBarsProps {
  categories: AcquisitionTaskProgress['categories'];
}

export function CategoryBars({ categories }: CategoryBarsProps) {
  return (
    <div className="acq-cat-list">
      {categories.map((cat) => {
        const pct = cat.total > 0 ? Math.round((cat.done / cat.total) * 100) : 0;
        const complete = cat.total > 0 && cat.done === cat.total;
        return (
          <div className={`acq-cat-row${complete ? ' is-complete' : ''}`} key={cat.category} data-acq-cat-row={cat.category}>
            <span className="acq-cat-name">{cat.label}</span>
            <span className="acq-cat-count"><b>{cat.done}</b>/{cat.total}</span>
            <span className={`acq-bar${complete ? ' is-done' : ''}`} aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
          </div>
        );
      })}
    </div>
  );
}


