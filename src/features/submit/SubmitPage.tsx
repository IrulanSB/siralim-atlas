import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Check, CheckCircle2, ChevronLeft, ChevronRight, Copy, ExternalLink, Eye, FileJson, Info,
  ListChecks, Pencil, Send, ShieldCheck, Upload, XCircle,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { CreatureSprite, StatusPill } from '../../components/ui';
import { GameIcon } from '../../components/GameIcon';
import { Accordion, Chip } from '../../components/obsidian';
import { renderStatusText } from '../../lib/statusText';
import { formatDateTime, formatNumber } from '../../lib/format';
import {
  ATLAS_REPO, COMMENTARY_FIELD_LABELS, RECEIPTS_STORAGE_KEY, SUBMISSION_COMMENTARY_FIELDS, SUBMISSION_LIMITS,
  SUBMISSION_STAGES, SUBMISSION_TAGS, SUBMISSION_TAG_LABELS, addReceipt as addStoredReceipt, applySlotNotesOverlay,
  buildSubmissionHash, buildSubmissionPacket, checkIssueUrl, checkPlannerUrl, checkPublicUrl,
  copyTextToClipboard, emptySubmissionDraft, findApprovedSharedBuildForReceipts, formatPacketJson, githubIssueUrl,
  isSubmissionStage, isSubmissionTag, loadDraftMeta, loadReceipts, normalizeContentWarnings, normalizeRd, receiptFromPacket,
  removeReceipt as removeStoredReceipt, resolveSubmissionSource, saveDraftMeta, sharedBuildsList, sharedBuildViewHref,
  slugHintFor, submissionIssueTitle, submissionStageLabel, submissionStatusForSavedBuild,
  updateReceipt as updateStoredReceipt, validateSubmissionDraft,
  type SharedBuildLike, type SubmissionCommentaryKey, type SubmissionDraft, type SubmissionDraftMeta, type SubmissionFieldKey,
  type SubmissionPacket, type SubmissionReceipt, type SubmissionSourceKind, type SubmissionTag, type SubmissionValidation,
} from '../../lib/submissions';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import './submit.css';

type MetaState = Omit<SubmissionDraft, 'build'>;
type SourceMode = 'saved' | 'paste';

function initialMetaState(): MetaState {
  const base = emptySubmissionDraft();
  const { build: _build, ...rest } = base;
  const loaded = loadDraftMeta();
  return {
    ...rest,
    ...loaded,
    slotNotes: loaded.slotNotes ?? rest.slotNotes,
    contentWarnings: loaded.contentWarnings ?? rest.contentWarnings,
  };
}

function charLen(s: string): number {
  return Array.from(s).length;
}

function normalizedFieldText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
}

function combinedCommentaryCount(meta: MetaState): number {
  let total = charLen(normalizedFieldText(meta.strategy));
  for (const field of SUBMISSION_COMMENTARY_FIELDS) total += charLen(normalizedFieldText(meta[field.key]));
  for (const warning of normalizeContentWarnings(meta.contentWarnings)) total += charLen(warning);
  return total;
}

const COMMENTARY_INPUT_IDS: Partial<Record<SubmissionCommentaryKey, string>> = {
  turnOrder: 'submit-turn-order',
  macros: 'submit-macros',
  statPriorities: 'submit-stat-priorities',
  matchups: 'submit-matchups',
  weakness: 'submit-weakness',
  whenToUse: 'submit-when-to-use',
  gate: 'submit-gate',
  mandatory: 'submit-mandatory',
  anointNotes: 'submit-anoint-notes',
  relicNotes: 'submit-relic-notes',
  changelog: 'submit-changelog',
};

/** The four essential commentary fields shown before the optional accordion. */
const ESSENTIAL_COMMENTARY_KEYS: readonly SubmissionCommentaryKey[] = ['turnOrder', 'macros', 'statPriorities'];
/** Remaining structured commentary fields folded into "More commentary (optional)". */
const MORE_COMMENTARY_KEYS: readonly SubmissionCommentaryKey[] = [
  'matchups', 'weakness', 'whenToUse', 'gate', 'mandatory', 'anointNotes', 'relicNotes', 'changelog',
];

function commentaryFieldDef(key: SubmissionCommentaryKey) {
  return SUBMISSION_COMMENTARY_FIELDS.find((field) => field.key === key)!;
}

const SUBMIT_STEPS = [
  { label: 'Choose build', target: 'submit-step-1' },
  { label: 'Describe', target: 'submit-step-2' },
  { label: 'Preview', target: 'submit-step-3' },
  { label: 'Submit', target: 'submit-action' },
] as const;

/** Build-context route (/build/:id/submit): the build is fixed, so Choose build is skipped. */
const SUBMIT_STEPS_BUILD = [
  { label: 'Describe', target: 'submit-step-2' },
  { label: 'Preview', target: 'submit-step-3' },
  { label: 'Submit', target: 'submit-action' },
] as const;

function fieldElementId(field: SubmissionFieldKey, mode: SourceMode): string {
  if (field === 'build') return mode === 'saved' ? 'submit-source-saved' : 'submit-source-paste';
  if (field === 'plannerUrl') return 'submit-planner-url';
  if (field === 'sourceUrl') return 'submit-source-url';
  if (field === 'size') return 'submit-rail';
  if (field === 'commentary' || field === 'strategy' || field === 'contentWarnings') {
    return field === 'strategy' ? 'submit-strategy' : field === 'contentWarnings' ? 'submit-content-warnings' : 'submit-commentary';
  }
  if (field === 'slotNotes') return 'submit-slot-notes';
  return COMMENTARY_INPUT_IDS[field as SubmissionCommentaryKey] ?? `submit-${field}`;
}

// ---------------------------------------------------------------------------
// Receipt hooks + reusable list (also importable by Home / other pages)
// ---------------------------------------------------------------------------
export function useSubmissionReceipts(): {
  receipts: SubmissionReceipt[];
  add: (receipt: SubmissionReceipt) => void;
  update: (id: string, patch: Partial<Pick<SubmissionReceipt, 'issueUrl' | 'status' | 'title' | 'slugHint' | 'buildId'>>) => void;
  remove: (id: string) => void;
  refresh: () => void;
} {
  const [receipts, setReceipts] = useState<SubmissionReceipt[]>(() => loadReceipts());
  const refresh = useCallback(() => setReceipts(loadReceipts()), []);
  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (e.key === RECEIPTS_STORAGE_KEY) refresh(); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [refresh]);
  const add = useCallback((receipt: SubmissionReceipt) => setReceipts(addStoredReceipt(receipt)), []);
  const update = useCallback((id: string, patch: Partial<Pick<SubmissionReceipt, 'issueUrl' | 'status' | 'title' | 'slugHint' | 'buildId'>>) => {
    setReceipts(updateStoredReceipt(id, patch));
  }, []);
  const remove = useCallback((id: string) => setReceipts(removeStoredReceipt(id)), []);
  return { receipts, add, update, remove, refresh };
}

function ReceiptRow({
  receipt, approved, onUpdate, onRemove, compact,
}: {
  receipt: SubmissionReceipt;
  approved: SharedBuildLike | null;
  onUpdate: (id: string, patch: Partial<Pick<SubmissionReceipt, 'issueUrl' | 'status'>>) => void;
  onRemove: (id: string) => void;
  compact: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [url, setUrl] = useState(receipt.issueUrl ?? '');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!editing) setUrl(receipt.issueUrl ?? '');
  }, [receipt.issueUrl, editing]);

  const saveLink = () => {
    const check = checkIssueUrl(url);
    if (!check.ok || !check.url) {
      setError(check.error ?? 'Paste a GitHub issue URL.');
      return;
    }
    onUpdate(receipt.id, { issueUrl: check.url });
    setError(null);
    setEditing(false);
  };

  const copyReceipt = async () => {
    const ok = await copyTextToClipboard(JSON.stringify(receipt, null, 2));
    setCopied(ok);
    if (ok) window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <li className={`submit-receipt${approved ? ' is-approved' : ''}`}>
      <div className="submit-receipt-main">
        <div className="submit-receipt-title-row">
          <strong className="submit-receipt-title">{receipt.title}</strong>
          {approved
            ? <StatusPill tone="green"><CheckCircle2 size={11} aria-hidden="true" /> Approved</StatusPill>
            : <StatusPill tone="gold"><Info size={11} aria-hidden="true" /> In review</StatusPill>}
        </div>
        <div className="submit-receipt-meta">
          <span>Submitted {formatDateTime(receipt.createdAt)}</span>
          <span className="mono submit-receipt-id">{receipt.id}</span>
          {receipt.issueUrl && (
            <a href={receipt.issueUrl} target="_blank" rel="noopener noreferrer" className="submit-receipt-link">
              <ExternalLink size={11} aria-hidden="true" /> Review thread
            </a>
          )}
        </div>
        {error && <div className="submit-field-error" role="alert">{error}</div>}
        {editing && (
          <div className="submit-receipt-editor">
            <label className="submit-label" htmlFor={`receipt-url-${receipt.id}`}>GitHub review thread URL</label>
            <div className="submit-receipt-editor-row">
              <input
                id={`receipt-url-${receipt.id}`}
                className="input"
                type="url"
                inputMode="url"
                placeholder="https://github.com/IrulanSB/siralim-atlas/issues/…"
                value={url}
                onChange={(e) => { setUrl(e.target.value); setError(null); }}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveLink(); } }}
              />
              <button type="button" className="btn btn-sm btn-primary" onClick={saveLink}>Save link</button>
              <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setEditing(false); setUrl(receipt.issueUrl ?? ''); setError(null); }}>Cancel</button>
            </div>
          </div>
        )}
      </div>
      <div className="submit-receipt-actions">
        {approved && (
          <a href={sharedBuildViewHref(approved)} className="btn btn-sm btn-gold">
            View shared build
          </a>
        )}
        {!editing && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setEditing(true); setError(null); }}>
            {receipt.issueUrl ? 'Edit thread link' : 'Add thread link'}
          </button>
        )}
        {!compact && (
          <button type="button" className="btn btn-sm btn-ghost" onClick={copyReceipt} title="Copy receipt JSON">
            <Copy size={12} aria-hidden="true" /> {copied ? 'Copied' : 'Copy receipt'}
          </button>
        )}
        <button
          type="button"
          className="btn btn-sm btn-ghost submit-receipt-remove"
          onClick={() => onRemove(receipt.id)}
          title="Remove this receipt"
          aria-label={`Remove receipt for ${receipt.title}`}
        >
          Remove
        </button>
      </div>
    </li>
  );
}

export interface SubmissionReceiptListProps {
  receipts?: SubmissionReceipt[];
  onUpdate?: (id: string, patch: Partial<Pick<SubmissionReceipt, 'issueUrl' | 'status'>>) => void;
  onRemove?: (id: string) => void;
  compact?: boolean;
}

/** Saved-on-device submission receipts with status derived from the loaded Shared builds shard. */
export function SubmissionReceiptList({ receipts: receiptsProp, onUpdate, onRemove, compact = false }: SubmissionReceiptListProps) {
  const { data } = useAppData();
  const local = useSubmissionReceipts();
  const receipts = receiptsProp ?? local.receipts;
  const sharedBuilds = useMemo(() => sharedBuildsList(data), [data]);
  const approvedMap = useMemo(() => findApprovedSharedBuildForReceipts(receipts, sharedBuilds), [receipts, sharedBuilds]);
  const update = onUpdate ?? local.update;
  const remove = onRemove ?? local.remove;
  return (
    <section className={`submit-receipts${compact ? ' is-compact' : ''}`} aria-label="Submission receipts on this device">
      <div className="submit-receipts-head">
        <div>
          <div className="eyebrow">Submission receipts</div>
          <h2>Submissions on this device</h2>
        </div>
        <span className="submit-receipts-count">{receipts.length}</span>
      </div>
      <p className="submit-receipts-note">
        Local to this device; a receipt switches to Approved when Shared builds include the same submission ID.
      </p>
      {receipts.length === 0 ? (
        <p className="submit-receipts-empty">No submission receipts yet.</p>
      ) : (
        <ul className="submit-receipt-list">
          {receipts.map((r) => (
            <ReceiptRow
              key={r.id}
              receipt={r}
              approved={approvedMap.get(r.id) ?? null}
              onUpdate={update}
              onRemove={remove}
              compact={compact}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Alias for pages that import the receipt list directly (e.g. Home). */
export const SubmissionReceipts = SubmissionReceiptList;

// ---------------------------------------------------------------------------
// Preview helpers
// ---------------------------------------------------------------------------
interface PartyDetail {
  index: number;
  creature: { name: string; sprite: string | null; klass: string } | null;
  fusionName: string | null;
  artifactTypeName: string | null;
  artifactTier: number;
  artifactTraitName: string | null;
  netherEnabled: boolean;
  netherTraits: string[];
  netherSpells: string[];
  gemLines: string[];
  relicName: string | null;
  notes: string;
  hasSlot: boolean;
}

function partyDetails(build: Build, index: DataIndexes): PartyDetail[] {
  return Array.from({ length: 6 }, (_, i) => {
    const slot = build.party[i];
    if (!slot) {
      return {
        index: i, creature: null, fusionName: null, artifactTypeName: null, artifactTier: 1, artifactTraitName: null,
        netherEnabled: false, netherTraits: [], netherSpells: [], gemLines: [], relicName: null, notes: '', hasSlot: false,
      };
    }
    const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
    const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
    const artifactType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) ?? null : null;
    const artifactTrait = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
    const netherTraits = slot.nether.enabled
      ? slot.nether.traitIds.filter(Boolean).map((id) => index.traitById.get(id!)?.name ?? id!)
      : [];
    const netherSpells = slot.nether.enabled
      ? slot.nether.spellIds.filter(Boolean).map((id) => index.spellById.get(id!)?.name ?? id!)
      : [];
    const gemLines = slot.gems
      .filter((g) => !!g.spellId)
      .map((g) => `${index.spellById.get(g.spellId!)?.name ?? g.spellId} (T${g.tier})`);
    const relicPlan = build.relics.find((r) => r.bearer === i && r.relicId);
    const relic = relicPlan?.relicId ? index.relicById.get(relicPlan.relicId) ?? null : null;
    return {
      index: i,
      creature: creature ? { name: creature.name, sprite: creature.sprite, klass: creature.klass } : null,
      fusionName: fusion?.name ?? null,
      artifactTypeName: artifactType?.name ?? null,
      artifactTier: slot.artifact.tier,
      artifactTraitName: artifactTrait?.name ?? null,
      netherEnabled: slot.nether.enabled,
      netherTraits,
      netherSpells,
      gemLines,
      relicName: relic?.name ?? null,
      notes: slot.notes,
      hasSlot: true,
    };
  });
}

interface CommentaryDisplayRow {
  key: string;
  label: string;
  max: number;
  value: string;
}

function commentaryDisplayRows(meta: MetaState): CommentaryDisplayRow[] {
  return [
    { key: 'strategy', label: COMMENTARY_FIELD_LABELS.strategy, max: SUBMISSION_LIMITS.strategyMax, value: normalizedFieldText(meta.strategy) },
    ...SUBMISSION_COMMENTARY_FIELDS.map((field) => ({
      key: field.key,
      label: field.label,
      max: field.max,
      value: normalizedFieldText(meta[field.key]),
    })),
  ];
}

function PublicCardPreview({
  meta, build, data, index,
}: {
  meta: MetaState;
  build: Build | null;
  data: AppData;
  index: DataIndexes;
}) {
  const spec = build?.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const specName = spec?.name ?? null;
  const rd = normalizeRd(meta.rd).value;
  const title = meta.title.trim() || 'Build title preview';
  const credit = meta.credit.trim() || 'Credit name';
  const summary = meta.summary.trim() || 'Short summary appears here (20–160 characters).';
  const stage = isSubmissionStage(meta.stage) ? meta.stage : null;
  const tags = meta.tags.filter(isSubmissionTag);
  const details = build ? partyDetails(build, index) : partyDetails({ party: [] } as unknown as Build, index);
  const filled = build ? build.party.filter((s) => !!s.creatureId).length : 0;
  const commentaryRows = commentaryDisplayRows(meta);
  const commentaryFilled = commentaryRows.filter((row) => !!row.value);
  const warnings = normalizeContentWarnings(meta.contentWarnings);
  const slotNotes = build
    ? Array.from({ length: 6 }, (_, i) => {
      const slot = build.party[i];
      if (!slot || !slot.creatureId) return null;
      const note = normalizedFieldText(slot.notes);
      return note ? { index: i, note } : null;
    }).filter((item): item is { index: number; note: string } => item !== null)
    : [];
  return (
    <div className="submit-public-card">
      <div className="submit-public-top">
        <span className="submit-approved-badge"><ShieldCheck size={11} aria-hidden="true" /> Approved build</span>
        {stage && <span className={`stage-tag stage-${stage}`}>{SUBMISSION_STAGES.find((s) => s.id === stage)?.label ?? stage}</span>}
        {rd != null && <span className="depth-tag">RD {rd}</span>}
        {meta.experimental && <span className="submit-exp-tag">Experimental</span>}
      </div>
      <h3 className="submit-public-title">{title}</h3>
      <p className="submit-public-byline">
        {spec ? <GameIcon kind="spec" id={spec.id} size={18} label={spec.name} /> : null}
        <span>
          <strong>{specName ?? 'Any specialization'}</strong> · Submitted by {credit}
          {stage ? ` · ${submissionStageLabel(stage)}` : ''}
        </span>
      </p>
      {tags.length > 0 && (
        <div className="chip-row submit-public-tags">
          {tags.map((tag) => <span className="chip is-active" key={tag}>{SUBMISSION_TAG_LABELS[tag]}</span>)}
        </div>
      )}
      <p className="submit-public-summary">{summary}</p>
      <div className="submit-public-party">
        {details.map((d) => (
          <span className="build-party-chip submit-public-chip" key={d.index} title={d.creature ? (d.fusionName ? `${d.creature.name} fused with ${d.fusionName}` : d.creature.name) : 'Empty slot'}>
            {d.creature ? (
              <>
                <CreatureSprite name={d.creature.name} sprite={d.creature.sprite} klass={d.creature.klass} size="xs" />
                <span className="build-party-pair">
                  <span className="build-party-name">{d.creature.name}</span>
                  {d.fusionName && <span className="build-party-fusion">+ {d.fusionName}</span>}
                </span>
              </>
            ) : <span className="build-empty-party">Empty slot</span>}
          </span>
        ))}
      </div>
      {(commentaryFilled.length > 0 || warnings.length > 0) && (
        <div className="submit-public-commentary" aria-label="Author commentary preview">
          {commentaryFilled.map((row) => (
            <div className="submit-commentary-row" key={row.key}>
              <div className="submit-commentary-row-head">
                <span>{row.label}</span>
                <span className="submit-count">{charLen(row.value)}/{row.max}</span>
              </div>
              <p className="submit-public-commentary-text">{renderStatusText(row.value, { iconSize: 15 })}</p>
            </div>
          ))}
          {warnings.length > 0 && (
            <div className="submit-commentary-row">
              <div className="submit-commentary-row-head">
                <span>{COMMENTARY_FIELD_LABELS.contentWarnings}</span>
                <span className="submit-count">{warnings.length}/{SUBMISSION_LIMITS.contentWarningsMax}</span>
              </div>
              <ul className="submit-public-warnings">
                {warnings.map((warning, i) => <li key={i}>{renderStatusText(warning, { iconSize: 14 })}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}
      {slotNotes.length > 0 && (
        <div className="submit-public-slot-notes" aria-label="Slot commentary preview">
          {slotNotes.map(({ index: slotIndex, note }) => (
            <div className="submit-commentary-row" key={slotIndex}>
              <div className="submit-commentary-row-head">
                <span>Slot {slotIndex + 1} commentary</span>
                <span className="submit-count">{charLen(note)}/{SUBMISSION_LIMITS.slotNotesMax}</span>
              </div>
              <p className="submit-public-commentary-text">{renderStatusText(note, { iconSize: 15 })}</p>
            </div>
          ))}
        </div>
      )}
      <div className="submit-public-foot">
        <span>{filled}/6 creatures{filled > 0 && filled < 6 ? ' · partial party' : ''}</span>
        <span>Reviewed &amp; approved by owner after GitHub review</span>
        {build && build.relics.filter((r) => r.relicId).length > 0 && <span>{build.relics.filter((r) => r.relicId).length} relic{build.relics.filter((r) => r.relicId).length === 1 ? '' : 's'}</span>}
        {build && build.anointments.length > 0 && <span>{build.anointments.length} anointment{build.anointments.length === 1 ? '' : 's'}</span>}
      </div>
    </div>
  );
}

function ReviewerSnapshot({
  meta, build, validation, data, index,
}: {
  meta: MetaState;
  build: Build | null;
  validation: SubmissionValidation;
  data: AppData;
  index: DataIndexes;
}) {
  const specName = build?.specializationId ? index.specById.get(build.specializationId)?.name ?? null : null;
  const rd = normalizeRd(meta.rd).value;
  const tags = meta.tags.filter(isSubmissionTag);
  const details = build ? partyDetails(build, index) : [];
  const errors = validation.buildIssues.filter((i) => i.severity === 'error');
  const warnings = validation.buildIssues.filter((i) => i.severity === 'warning');
  const infos = validation.buildIssues.filter((i) => i.severity === 'info');
  const plannerCheck = meta.plannerUrl.trim() ? checkPlannerUrl(meta.plannerUrl, 'Planner link') : null;
  const sourceCheck = meta.sourceUrl.trim() ? checkPublicUrl(meta.sourceUrl, 'Source URL') : null;
  const commentaryRows = commentaryDisplayRows(meta);
  const contentWarnings = normalizeContentWarnings(meta.contentWarnings);
  const combinedCount = combinedCommentaryCount(meta);
  const creatureTone = validation.creatures === 6 ? 'green' : validation.creatures > 0 ? 'gold' : 'red';
  return (
    <div className="submit-reviewer">
      <dl className="submit-fact-grid">
        <div><dt>Submission ID</dt><dd className="mono">generated on submit</dd></div>
        <div><dt>Title</dt><dd>{meta.title.trim() || '—'}</dd></div>
        <div><dt>Public credit</dt><dd>{meta.credit.trim() || '—'}</dd></div>
        <div><dt>Specialization</dt><dd>{specName ?? 'Any specialization'}</dd></div>
        <div><dt>Stage</dt><dd>{isSubmissionStage(meta.stage) ? submissionStageLabel(meta.stage) : '—'}</dd></div>
        <div><dt>Tested RD</dt><dd>{rd != null ? `RD ${rd}` : 'Not stated'}</dd></div>
        <div><dt>Tags</dt><dd>{tags.length ? tags.map((t) => SUBMISSION_TAG_LABELS[t]).join(', ') : 'None'}</dd></div>
        <div><dt>Experimental</dt><dd>{meta.experimental ? 'Yes' : 'No'}</dd></div>
        <div>
          <dt>Planner link</dt>
          <dd>
            {!meta.plannerUrl.trim() ? 'None'
              : plannerCheck?.ok && plannerCheck.url
                ? <a href={plannerCheck.url} target="_blank" rel="noopener noreferrer">{plannerCheck.url}</a>
                : <span className="submit-invalid-text">{meta.plannerUrl.trim()} (invalid)</span>}
          </dd>
        </div>
        <div>
          <dt>Source URL</dt>
          <dd>
            {!meta.sourceUrl.trim() ? 'None'
              : sourceCheck?.ok && sourceCheck.url
                ? <a href={sourceCheck.url} target="_blank" rel="noopener noreferrer">{sourceCheck.url}</a>
                : <span className="submit-invalid-text">{meta.sourceUrl.trim()} (invalid)</span>}
          </dd>
        </div>
      </dl>

      <div className="submit-reviewer-block">
        <h4>Short summary</h4>
        <p>{meta.summary.trim() || <span className="muted">Not written yet.</span>}</p>
      </div>
      <div className="submit-reviewer-block">
        <h4>Commentary</h4>
        <p className="submit-hint">
          Combined author text: {combinedCount}/{SUBMISSION_LIMITS.commentaryTotalMax} characters.
        </p>
        <div className="submit-commentary-list">
          {commentaryRows.map((row) => (
            <div className="submit-commentary-item" key={row.key}>
              <div className="submit-commentary-row-head">
                <span className="submit-commentary-item-label">{row.label}</span>
                <span className="submit-count">{charLen(row.value)}/{row.max}</span>
              </div>
              {row.value ? <p className="submit-pre">{renderStatusText(row.value, { iconSize: 15 })}</p> : <p className="muted">Not provided.</p>}
            </div>
          ))}
          <div className="submit-commentary-item">
            <div className="submit-commentary-row-head">
              <span className="submit-commentary-item-label">{COMMENTARY_FIELD_LABELS.contentWarnings}</span>
              <span className="submit-count">{contentWarnings.length}/{SUBMISSION_LIMITS.contentWarningsMax}</span>
            </div>
            {contentWarnings.length > 0 ? (
              <ul className="submit-public-warnings">
                {contentWarnings.map((warning, i) => <li key={i}>{renderStatusText(warning, { iconSize: 14 })}</li>)}
              </ul>
            ) : <p className="muted">None.</p>}
          </div>
        </div>
      </div>

      <div className="submit-reviewer-block">
        <h4>Party snapshot</h4>
        {!build ? <p className="muted">No build loaded yet.</p> : (
          <ol className="submit-snapshot-slots">
            {details.map((d) => (
              <li key={d.index} className={d.creature ? '' : 'is-empty'}>
                <span className="submit-snapshot-slot">Slot {d.index + 1}</span>
                <div className="submit-snapshot-body">
                  {d.creature ? (
                    <>
                      <div className="submit-snapshot-name">
                        <CreatureSprite name={d.creature.name} sprite={d.creature.sprite} klass={d.creature.klass} size="xs" />
                        <strong>{d.creature.name}</strong>
                        {d.fusionName && <span className="muted"> fused with <strong>{d.fusionName}</strong></span>}
                      </div>
                      <div className="submit-snapshot-facts">
                        <span>Artifact: {d.artifactTypeName ?? 'no type'} · tier {d.artifactTier}{d.artifactTraitName ? ` · trait: ${d.artifactTraitName}` : ''}</span>
                        {d.relicName && <span>Relic: {d.relicName}</span>}
                        {d.netherEnabled && (
                          <span>
                            Nether: {d.netherTraits.length ? d.netherTraits.join(', ') : 'no trait targets'}
                            {d.netherSpells.length ? ` · spells: ${d.netherSpells.join(', ')}` : ''}
                          </span>
                        )}
                        <span>Gems: {d.gemLines.length ? d.gemLines.join(', ') : 'none planned'}</span>
                        {d.notes && (
                          <span>Slot commentary ({charLen(d.notes.trim())}/{SUBMISSION_LIMITS.slotNotesMax}): {renderStatusText(d.notes, { iconSize: 14 })}</span>
                        )}
                      </div>
                    </>
                  ) : <span className="muted">Empty slot</span>}
                </div>
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="submit-reviewer-block">
        <h4>Client preflight</h4>
        <div className="row-wrap submit-preflight-pills">
          <StatusPill tone={errors.length ? 'red' : 'green'}>{errors.length} error{errors.length === 1 ? '' : 's'}</StatusPill>
          <StatusPill tone={warnings.length ? 'gold' : 'neutral'}>{warnings.length} warning{warnings.length === 1 ? '' : 's'}</StatusPill>
          <StatusPill tone={infos.length ? 'blue' : 'neutral'}>{infos.length} note{infos.length === 1 ? '' : 's'}</StatusPill>
          <StatusPill tone={creatureTone}>
            {validation.creatures}/6 creatures{validation.creatures > 0 && validation.creatures < 6 ? ' · partial allowed' : ''}
          </StatusPill>
        </div>
        {errors.length > 0 && (
          <ul className="submit-issue-list is-error">
            {errors.map((issue) => <li key={issue.id}><XCircle size={12} aria-hidden="true" /> {issue.message}</li>)}
          </ul>
        )}
        {warnings.length > 0 && (
          <ul className="submit-issue-list is-warning">
            {warnings.map((issue) => <li key={issue.id}><AlertTriangle size={12} aria-hidden="true" /> {issue.message}</li>)}
          </ul>
        )}
        {errors.length === 0 && warnings.length === 0 && infos.length === 0 && (
          <p className="submit-hint">No validation issues reported for this build.</p>
        )}
        {infos.length > 0 && (
          <ul className="submit-issue-list is-info">
            {infos.map((issue) => <li key={issue.id}><Info size={12} aria-hidden="true" /> {issue.message}</li>)}
          </ul>
        )}
        <p className="submit-hint">Preflight uses data snapshot {data.meta.snapshot}. Warnings do not block submission; partial parties of 1–6 creatures are allowed.</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Submit page
// ---------------------------------------------------------------------------
interface SubmittedState {
  packet: SubmissionPacket;
  json: string;
  receipt: SubmissionReceipt;
  issueUrl: string;
  copied: boolean;
  clipboardBlocked: boolean;
}

export function SubmitPage() {
  const { id } = useParams<{ id?: string }>();
  const { builds } = useBuilds();
  const buildId = (id ?? '').trim();
  if (!buildId) return <SubmitPageInner key="legacy" contextBuild={null} />;
  const build = builds.find((b) => b.id === buildId) ?? null;
  if (!build) return <SubmitPageMissing />;
  return <SubmitPageInner key={build.id} contextBuild={build} />;
}

function SubmitPageMissing() {
  return (
    <div className="submit-page">
      <div className="page-wrap submit-wrap">
        <section className="obs-panel submit-panel submit-missing" role="alert">
          <div className="submit-panel-head">
            <span className="submit-step" aria-hidden="true">!</span>
            <div>
              <h2>Build not found</h2>
              <p className="submit-panel-note">
                This saved build isn&apos;t stored on this device. It may have been removed, or saved on another device.
                Open a saved build and choose Submit from its workspace or row menu.
              </p>
            </div>
          </div>
          <div>
            <Link to="/" className="btn btn-sm btn-primary">
              <ArrowLeft size={13} aria-hidden="true" /> Back to Saved builds
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}

function SubmitPageInner({ contextBuild }: { contextBuild: Build | null }) {
  const buildContext = contextBuild !== null;
  const { data, index } = useAppData();
  const { builds, importBuild } = useBuilds();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const buildParam = buildContext ? '' : (searchParams.get('build') || '');

  const savedBuilds = useMemo(
    () => [...builds].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')),
    [builds],
  );
  const initialSaved = contextBuild ? contextBuild.id : (savedBuilds.some((b) => b.id === buildParam) ? buildParam : (savedBuilds[0]?.id ?? ''));

  const [sourceMode, setSourceMode] = useState<SourceMode>(() => (contextBuild || savedBuilds.length > 0 ? 'saved' : 'paste'));
  const [selectedBuildId, setSelectedBuildId] = useState<string>(contextBuild ? contextBuild.id : initialSaved);
  const [pasteText, setPasteText] = useState('');
  const [pasteBuild, setPasteBuild] = useState<Build | null>(null);
  const [pasteKind, setPasteKind] = useState<SubmissionSourceKind | null>(null);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [meta, setMeta] = useState<MetaState>(initialMetaState);
  const [previewTab, setPreviewTab] = useState<'public' | 'reviewer'>('public');
  const [moreOpen, setMoreOpen] = useState(true);
  const [activeStep, setActiveStep] = useState(0);
  const previewNowRef = useRef(new Date());
  const [touched, setTouched] = useState<Partial<Record<SubmissionFieldKey, boolean>>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [submitted, setSubmitted] = useState<SubmittedState | null>(null);
  const [reviewUrl, setReviewUrl] = useState('');
  const [reviewUrlError, setReviewUrlError] = useState<string | null>(null);
  const [reviewUrlNotice, setReviewUrlNotice] = useState<string | null>(null);
  const [receiptCopied, setReceiptCopied] = useState(false);
  const [confirmNotice, setConfirmNotice] = useState<string | null>(null);
  const autoTitleRef = useRef<string | null>(null);
  const slotPrefillRef = useRef<string | null>(null);
  const receiptHook = useSubmissionReceipts();
  const { receipts, add: addReceiptLocal, update: updateReceiptLocal, remove: removeReceiptLocal } = receiptHook;
  const sharedBuilds = useMemo(() => sharedBuildsList(data), [data]);
  const contextStatus = useMemo(
    () => (contextBuild ? submissionStatusForSavedBuild(contextBuild, receipts, sharedBuilds) : null),
    [contextBuild, receipts, sharedBuilds],
  );
  const steps = buildContext ? SUBMIT_STEPS_BUILD : SUBMIT_STEPS;

  // Keep the source selection in sync with ?build=<savedId> (legacy standalone usage).
  useEffect(() => {
    if (buildContext) return;
    if (buildParam && savedBuilds.some((b) => b.id === buildParam)) {
      setSourceMode('saved');
      setSelectedBuildId(buildParam);
    }
  }, [buildParam, savedBuilds, buildContext]);

  // Persist non-build metadata locally so edits in the workbench preserve the draft.
  useEffect(() => {
    saveDraftMeta(meta);
  }, [meta]);

  const selectedSaved = contextBuild
    ? contextBuild
    : (sourceMode === 'saved' ? savedBuilds.find((b) => b.id === selectedBuildId) ?? null : null);
  const chosenBuild = contextBuild ?? (sourceMode === 'saved' ? selectedSaved : pasteBuild);

  // Prefill the title from the chosen build when the title is empty or still the previous auto-title.
  useEffect(() => {
    if (!chosenBuild) return;
    const auto = chosenBuild.name.trim().slice(0, SUBMISSION_LIMITS.titleMax);
    setMeta((prev) => {
      if (!prev.title.trim() || prev.title === autoTitleRef.current) return { ...prev, title: auto };
      return prev;
    });
    autoTitleRef.current = auto;
  }, [chosenBuild?.id, chosenBuild?.name]);

  // Prefill per-slot commentary from the chosen build's slot notes; switching builds resets the overlay.
  useEffect(() => {
    if (!chosenBuild) return;
    const key = chosenBuild.id;
    if (slotPrefillRef.current === null) {
      slotPrefillRef.current = key;
      setMeta((prev) => {
        let changed = false;
        const next = Array.from({ length: 6 }, (_, i) => {
          const current = typeof prev.slotNotes?.[i] === 'string' ? prev.slotNotes[i] : '';
          if (current.trim()) return current;
          const fromBuild = chosenBuild.party[i]?.notes ?? '';
          if (fromBuild) changed = true;
          return fromBuild || current;
        });
        return changed ? { ...prev, slotNotes: next } : prev;
      });
      return;
    }
    if (slotPrefillRef.current === key) return;
    slotPrefillRef.current = key;
    setMeta((prev) => ({
      ...prev,
      slotNotes: Array.from({ length: 6 }, (_, i) => chosenBuild.party[i]?.notes ?? ''),
    }));
  }, [chosenBuild?.id]);

  const updateMeta = useCallback(<K extends keyof MetaState>(key: K, value: MetaState[K]) => {
    setMeta((prev) => ({ ...prev, [key]: value }));
  }, []);

  const draft: SubmissionDraft = useMemo(() => ({ ...meta, build: chosenBuild }), [meta, chosenBuild]);
  const preflight = useMemo(
    () => validateSubmissionDraft(draft, data, index, { receipts }),
    [draft, data, index, receipts],
  );
  const duplicateBlocker = preflight.blockers.find(
    (b) => b.id === 'duplicate-approved' || b.id === 'duplicate-in-review',
  );
  const previewBuild = useMemo(
    () => (chosenBuild ? applySlotNotesOverlay(chosenBuild, meta.slotNotes) : null),
    [chosenBuild, meta.slotNotes],
  );
  // Preview-only packet JSON (stable id/timestamp; the real packet is generated on submit).
  const previewPacketJson = useMemo(() => {
    if (!preflight.ok || !chosenBuild) return '';
    const result = buildSubmissionPacket(draft, data, index, {
      now: previewNowRef.current,
      submissionId: 'sub_preview',
      random: () => 0.5,
    }, { receipts });
    return result.ok && result.packet ? formatPacketJson(result.packet) : '';
  }, [draft, data, index, preflight.ok, chosenBuild, receipts]);

  const chosenSpec = chosenBuild?.specializationId ? index.specById.get(chosenBuild.specializationId) ?? null : null;
  const chosenSpecName = chosenSpec?.name ?? null;
  const chosenFilled = chosenBuild ? chosenBuild.party.filter((s) => !!s.creatureId).length : 0;
  const chosenIssues = useMemo(() => (chosenBuild ? validateBuild(chosenBuild, data, index) : []), [chosenBuild, data, index]);
  const chosenSum = summarizeIssues(chosenIssues);
  const warnings = preflight.buildIssues.filter((i) => i.severity === 'warning');

  const touch = (field: SubmissionFieldKey) => setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  const showError = (field: SubmissionFieldKey) => (touched[field] || submitAttempted) && !!preflight.fieldErrors[field];

  const focusField = useCallback((field: SubmissionFieldKey) => {
    setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
    const jump = () => {
      let id = fieldElementId(field, sourceMode);
      if (contextBuild && field === 'build') id = 'submit-build-summary';
      let el = typeof document !== 'undefined' ? document.getElementById(id) : null;
      if (!el && field === 'build') {
        el = document.getElementById(contextBuild ? 'submit-build-summary' : (sourceMode === 'saved' ? 'submit-mode-saved' : 'submit-mode-paste'));
      }
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        try { el.focus({ preventScroll: true }); } catch { el.focus(); }
      } else if (typeof document !== 'undefined') {
        const fallback = document.getElementById('submit-main');
        if (fallback) { fallback.scrollIntoView({ behavior: 'smooth', block: 'start' }); fallback.focus({ preventScroll: true }); }
      }
    };
    const needsMore = field === 'contentWarnings' || (MORE_COMMENTARY_KEYS as readonly string[]).includes(field);
    if (needsMore && !moreOpen) {
      setMoreOpen(true);
      window.setTimeout(jump, 0);
    } else {
      jump();
    }
  }, [sourceMode, moreOpen]);

  const toggleTag = (tag: SubmissionTag) => {
    touch('tags');
    setMeta((prev) => {
      const has = prev.tags.includes(tag);
      if (has) return { ...prev, tags: prev.tags.filter((t) => t !== tag) };
      if (prev.tags.length >= SUBMISSION_LIMITS.tagsMax) return prev;
      return { ...prev, tags: [...prev.tags, tag] };
    });
  };

  const loadPasted = () => {
    const res = resolveSubmissionSource(pasteText, data, index);
    if (!res.build) {
      setPasteBuild(null);
      setPasteKind(null);
      setPasteError(res.error ?? 'That build could not be read.');
      return;
    }
    setPasteBuild(res.build);
    setPasteKind(res.kind);
    setPasteError(null);
  };

  const openPasteCopyInWorkbench = () => {
    if (!pasteBuild) return;
    const created = importBuild(pasteBuild);
    navigate(`/build/${created.id}`);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (submitted) return;
    setSubmitAttempted(true);
    const result = buildSubmissionPacket(draft, data, index, { now: new Date() }, { receipts });
    if (!result.ok || !result.packet) {
      const first = result.validation.blockers[0]?.field ?? 'build';
      focusField(first);
      return;
    }
    const packet = result.packet;
    const json = formatPacketJson(packet);
    const specNameForSlug = packet.content.build.specializationId
      ? index.specById.get(packet.content.build.specializationId)?.name ?? null
      : null;
    const slugHint = slugHintFor(packet.content.title, specNameForSlug);
    const receipt = receiptFromPacket(packet, {
      buildId: sourceMode === 'saved' && selectedSaved ? selectedSaved.id : undefined,
      slugHint,
      buildHash: buildSubmissionHash(packet.content.build),
    });
    const issueUrl = githubIssueUrl(ATLAS_REPO, submissionIssueTitle(packet.content.title, specNameForSlug));

    // Open the GitHub issue form immediately in the click handler so popup blockers allow it.
    try {
      window.open(issueUrl, '_blank', 'noopener,noreferrer');
    } catch {
      // The confirmation view keeps the link available.
    }

    addReceiptLocal(receipt);
    setSubmitted({ packet, json, receipt, issueUrl, copied: true, clipboardBlocked: false });
    setSubmitAttempted(false);
    setReviewUrl('');
    setReviewUrlError(null);
    setReviewUrlNotice(null);
    setReceiptCopied(false);
    setConfirmNotice(null);

    void copyTextToClipboard(json).then((ok) => {
      setSubmitted((prev) => (prev && prev.packet.submissionId === packet.submissionId
        ? { ...prev, copied: ok, clipboardBlocked: !ok }
        : prev));
    });
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const copyPacketAgain = async () => {
    if (!submitted) return;
    const ok = await copyTextToClipboard(submitted.json);
    setSubmitted((prev) => (prev ? { ...prev, copied: ok, clipboardBlocked: !ok } : prev));
    setConfirmNotice(ok ? 'Packet copied to clipboard.' : 'Clipboard is unavailable — select the packet JSON in the fallback box and copy it manually.');
  };

  const saveReviewUrl = () => {
    if (!submitted) return;
    const check = checkIssueUrl(reviewUrl);
    if (!check.ok || !check.url) {
      setReviewUrlError(check.error ?? 'Paste the GitHub issue URL.');
      return;
    }
    updateReceiptLocal(submitted.receipt.id, { issueUrl: check.url });
    setSubmitted((prev) => (prev ? { ...prev, receipt: { ...prev.receipt, issueUrl: check.url } } : prev));
    setReviewUrl(check.url);
    setReviewUrlError(null);
    setReviewUrlNotice('Review thread link saved to the receipt.');
  };

  const copyReceipt = async () => {
    if (!submitted) return;
    const ok = await copyTextToClipboard(JSON.stringify(submitted.receipt, null, 2));
    setReceiptCopied(ok);
    setConfirmNotice(ok ? 'Receipt copied to clipboard.' : 'Clipboard is unavailable; the receipt stays listed below.');
    if (ok) window.setTimeout(() => setReceiptCopied(false), 1800);
  };

  const startAnother = () => {
    setSubmitted(null);
    setSubmitAttempted(false);
    setTouched({});
    const title = chosenBuild ? chosenBuild.name.trim().slice(0, SUBMISSION_LIMITS.titleMax) : '';
    autoTitleRef.current = title || null;
    setMeta((prev) => ({
      ...prev,
      title,
      rd: '',
      tags: [],
      summary: '',
      strategy: '',
      turnOrder: '',
      macros: '',
      statPriorities: '',
      matchups: '',
      weakness: '',
      whenToUse: '',
      gate: '',
      mandatory: '',
      anointNotes: '',
      relicNotes: '',
      changelog: '',
      contentWarnings: [],
      slotNotes: Array.from({ length: 6 }, () => ''),
      plannerUrl: '',
      sourceUrl: '',
      experimental: false,
    }));
    setPreviewTab('public');
    setMoreOpen(true);
    setActiveStep(0);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const selectMeta = (value: string) => updateMeta('stage', isSubmissionStage(value) ? value : '');
  const selectedStageOption = isSubmissionStage(meta.stage) ? SUBMISSION_STAGES.find((s) => s.id === meta.stage) ?? null : null;

  // -------------------------------------------------------------------------
  // Confirmation view
  // -------------------------------------------------------------------------
  if (submitted) {
    return (
      <div className="submit-page">
        {contextBuild && <BuildWorkspaceNav build={contextBuild} />}
        <div className="page-wrap submit-wrap">
          <header className="submit-head">
            <div className="submit-head-main">
              <span className="eyebrow">Shared builds submission</span>
              <h1>{submitted.copied ? 'Packet copied — finish on GitHub' : 'Packet ready — finish on GitHub'}</h1>
            </div>
            <div className="submit-head-actions">
              <Link to={contextBuild ? `/build/${contextBuild.id}` : '/'} className="btn btn-sm">
                <ArrowLeft size={13} aria-hidden="true" /> {contextBuild ? 'Back to build' : 'Back to Saved builds'}
              </Link>
            </div>
            <p className="submit-lede" title={`Submission “${submitted.packet.content.title}” is saved as a local receipt. The GitHub issue is the review thread and the packet JSON is the source of truth.`}>
              Submission <strong>“{submitted.packet.content.title}”</strong> is saved as a local receipt.
              The GitHub issue is the review thread and the packet JSON is the source of truth.
            </p>
          </header>

          <section className="submit-confirm" aria-labelledby="submit-confirm-title">
            <div className="submit-confirm-head">
              <div className="submit-confirm-icon" aria-hidden="true"><Send size={18} /></div>
              <div>
                <h2 id="submit-confirm-title">Finish the submission on GitHub</h2>
                <p className="submit-confirm-sub">
                  Packet ID <span className="mono">{submitted.packet.submissionId}</span> · {submitted.packet.content.credit}
                  {' · '}local receipt
                </p>
              </div>
            </div>

            <ol className="submit-steps">
              <li><strong>Sign in to GitHub.</strong> A GitHub account is required to post the issue.</li>
              <li>Open the submission issue form, then paste the packet JSON into the <strong>Submission packet</strong> field. Use <em>Copy packet again</em> if the field is empty. Leave <strong>Supersedes</strong> blank for a new build, or enter the existing shared slug/submission ID when updating an approved build.</li>
              <li>Confirm this public issue and packet contain no private details, then select <strong>Submit new issue</strong>.</li>
              <li>Optional: paste the created issue URL into the review-thread field below so the receipt links to the discussion.</li>
            </ol>

            {submitted.clipboardBlocked && (
              <div className="submit-copy-fallback" role="alert">
                <div className="form-error"><AlertTriangle size={14} aria-hidden="true" /> Clipboard access was blocked. Select the packet JSON below and copy it manually (Ctrl/Cmd+C).</div>
                <label className="submit-label" htmlFor="submit-fallback-json">Submission packet JSON</label>
                <textarea
                  id="submit-fallback-json"
                  className="input mono submit-packet-json"
                  readOnly
                  rows={10}
                  value={submitted.json}
                  onFocus={(e) => e.currentTarget.select()}
                  onClick={(e) => e.currentTarget.select()}
                />
              </div>
            )}

            <div className="submit-confirm-actions">
              <a className="btn btn-primary btn-lg" href={submitted.issueUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={15} aria-hidden="true" /> Open GitHub Issue
              </a>
              <button type="button" className="btn" onClick={copyPacketAgain}>
                <Copy size={14} aria-hidden="true" /> Copy packet again
              </button>
              <button type="button" className="btn" onClick={copyReceipt}>
                <Copy size={14} aria-hidden="true" /> {receiptCopied ? 'Receipt copied' : 'Copy receipt'}
              </button>
            </div>
            {confirmNotice && <div className="submit-notice" role="status"><Info size={13} aria-hidden="true" /> {confirmNotice}</div>}

            <div className="submit-review-link">
              <label className="submit-label" htmlFor="submit-review-url">Review thread URL <span className="submit-optional">optional</span></label>
              <div className="submit-review-link-row">
                <input
                  id="submit-review-url"
                  className="input"
                  type="url"
                  inputMode="url"
                  placeholder="https://github.com/IrulanSB/siralim-atlas/issues/…"
                  value={reviewUrl}
                  onChange={(e) => { setReviewUrl(e.target.value); setReviewUrlError(null); setReviewUrlNotice(null); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveReviewUrl(); } }}
                />
                <button type="button" className="btn btn-gold" onClick={saveReviewUrl}>Save link to receipt</button>
              </div>
              <p className="submit-hint">Paste the created issue URL after GitHub creates it (https://github.com/IrulanSB/siralim-atlas/issues/… only).</p>
              {reviewUrlError && <div className="submit-field-error" role="alert">{reviewUrlError}</div>}
              {reviewUrlNotice && <div className="submit-notice" role="status"><CheckCircle2 size={13} aria-hidden="true" /> {reviewUrlNotice}</div>}
            </div>

            <details className="submit-packet-details">
              <summary>Show packet JSON</summary>
              <textarea
                className="input mono submit-packet-json"
                readOnly
                rows={8}
                value={submitted.json}
                onFocus={(e) => e.currentTarget.select()}
                aria-label="Submission packet JSON"
              />
            </details>

            <div className="submit-confirm-foot">
              <button type="button" className="btn btn-ghost" onClick={startAnother}>Start another submission</button>
              <Link to={contextBuild ? `/build/${contextBuild.id}` : '/'} className="btn btn-ghost">
                <ArrowLeft size={13} aria-hidden="true" /> {contextBuild ? 'Back to build' : 'Back to Saved builds'}
              </Link>
            </div>
          </section>

          <SubmissionReceiptList
            receipts={receipts}
            onUpdate={updateReceiptLocal}
            onRemove={removeReceiptLocal}
          />
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Form view
  // -------------------------------------------------------------------------
  const titleCount = charLen(meta.title.trim());
  const creditCount = charLen(meta.credit.trim());
  const summaryCount = charLen(meta.summary.trim());
  const strategyCount = charLen(normalizedFieldText(meta.strategy));
  const commentaryCombinedCount = combinedCommentaryCount(meta);
  const warningEntries = normalizeContentWarnings(meta.contentWarnings);
  const filledSlotEntries = chosenBuild
    ? Array.from({ length: 6 }, (_, i) => ({ slot: chosenBuild.party[i], index: i })).filter((entry) => !!entry.slot?.creatureId)
    : [];
  const slotNoteError = (touched.slotNotes || submitAttempted) ? preflight.fieldErrors.slotNotes : undefined;
  const structuralBuildBlockers = preflight.blockers.filter((b) => {
    if (b.field !== 'build') return false;
    if (b.id === 'party-empty' || b.id === 'party-too-many') return false;
    if (b.id === 'duplicate-approved' || b.id === 'duplicate-in-review') return false;
    if (!b.id && chosenSum.error > 0) return false;
    return true;
  });

  const ready = preflight.ok && !!chosenBuild;
  const blockerCount = preflight.blockers.length;
  const moreFilled = MORE_COMMENTARY_KEYS.filter((key) => !!normalizedFieldText(meta[key])).length
    + (warningEntries.length > 0 ? 1 : 0);
  const moreChars = MORE_COMMENTARY_KEYS.reduce((n, key) => n + charLen(normalizedFieldText(meta[key])), 0)
    + warningEntries.reduce((n, warning) => n + charLen(warning), 0);

  const goToStep = (index: number) => {
    const clamped = Math.max(0, Math.min(steps.length - 1, index));
    setActiveStep(clamped);
    if (typeof document === 'undefined') return;
    const target = document.getElementById(steps[clamped].target);
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    try { target.focus({ preventScroll: true }); } catch { target.focus(); }
  };

  const renderCommentaryField = (key: SubmissionCommentaryKey, rows: number, wide = false) => {
    const field = commentaryFieldDef(key);
    const fieldId = COMMENTARY_INPUT_IDS[key]!;
    const count = charLen(normalizedFieldText(meta[key]));
    return (
      <div className={`submit-field${wide ? ' is-wide' : ''}`} key={key}>
        <div className="submit-label-row">
          <label htmlFor={fieldId} className="submit-label">{field.label} <span className="submit-optional">optional</span></label>
          <span className={`submit-count${count > field.max ? ' is-over' : ''}`}>{count}/{field.max}</span>
        </div>
        <textarea
          id={fieldId}
          className="input submit-commentary-input"
          rows={rows}
          value={meta[key]}
          maxLength={field.max}
          placeholder={field.placeholder}
          onChange={(e) => updateMeta(key, e.target.value)}
          onBlur={() => touch(key)}
          aria-invalid={showError(key) || undefined}
        />
        {showError(key) && <div className="submit-field-error" role="alert">{preflight.fieldErrors[key]}</div>}
      </div>
    );
  };

  const renderBuildSummary = () => (chosenBuild ? (
    <div className="submit-build-preview" id="submit-build-summary" aria-label="Selected build summary">
      <div className="submit-build-head">
        <div className="submit-build-title-wrap">
          <strong className="submit-build-name">{chosenBuild.name}</strong>
          <div className="submit-build-meta">
            {chosenSpec ? <GameIcon kind="spec" id={chosenSpec.id} size={18} label={chosenSpec.name} /> : null}
            {chosenSpecName ? <span className="spec-tag">{chosenSpecName}</span> : <span className="spec-tag is-empty">Any specialization</span>}
            <span>{chosenFilled}/6 creatures</span>
            {chosenBuild.relics.filter((r) => r.relicId).length > 0 && <span>{chosenBuild.relics.filter((r) => r.relicId).length} relic{chosenBuild.relics.filter((r) => r.relicId).length === 1 ? '' : 's'}</span>}
            {chosenBuild.anointments.length > 0 && <span>{chosenBuild.anointments.length} anointment{chosenBuild.anointments.length === 1 ? '' : 's'}</span>}
          </div>
        </div>
        {sourceMode === 'saved' && selectedSaved ? (
          <Link to={`/build/${selectedSaved.id}`} className="btn btn-sm">
            <Pencil size={12} aria-hidden="true" /> Edit in workbench
          </Link>
        ) : (
          <button type="button" className="btn btn-sm" onClick={openPasteCopyInWorkbench}>
            <Pencil size={12} aria-hidden="true" /> Open a copy in the workbench
          </button>
        )}
      </div>
      <div className="build-party submit-build-party">
        {partyDetails(chosenBuild, index).map((d) => (
          <span className="build-party-chip" key={d.index} title={d.creature ? (d.fusionName ? `${d.creature.name} fused with ${d.fusionName}` : d.creature.name) : 'Empty slot'}>
            {d.creature ? (
              <>
                <CreatureSprite name={d.creature.name} sprite={d.creature.sprite} klass={d.creature.klass} size="xs" />
                <span className="build-party-pair">
                  <span className="build-party-name">{d.creature.name}</span>
                  {d.fusionName && <span className="build-party-fusion">+ {d.fusionName}</span>}
                </span>
              </>
            ) : <span className="build-empty-party">Slot {d.index + 1}: empty</span>}
          </span>
        ))}
      </div>
      {chosenSum.error > 0 ? (
        <div className="submit-build-alert is-bad" role="alert">
          <XCircle size={15} aria-hidden="true" />
          <div>
            <strong>Not ready: {chosenSum.error} legality error{chosenSum.error === 1 ? '' : 's'}.</strong>
            <p>
              {sourceMode === 'saved' && selectedSaved
                ? 'Fix the build in the workbench, then return.'
                : 'Open a copy in the workbench, fix it, then submit the Saved build.'}
            </p>
            <ul className="submit-issue-list is-error">
              {chosenIssues.filter((i) => i.severity === 'error').slice(0, 6).map((issue) => <li key={issue.id}>{issue.message}</li>)}
              {chosenIssues.filter((i) => i.severity === 'error').length > 6 && <li>…and {chosenIssues.filter((i) => i.severity === 'error').length - 6} more in the workbench Checks panel.</li>}
            </ul>
          </div>
        </div>
      ) : chosenFilled === 0 ? (
        <div className="submit-build-alert is-bad" role="alert">
          <XCircle size={15} aria-hidden="true" />
          <div>
            <strong>Not ready: 0/6 creatures in the party.</strong>
            <p>Add at least one creature in the workbench; partial parties of 1–6 creatures are allowed.</p>
          </div>
        </div>
      ) : structuralBuildBlockers.length > 0 ? (
        <div className="submit-build-alert is-bad" role="alert">
          <XCircle size={15} aria-hidden="true" />
          <div>
            <strong>Not ready: fix the party slots below.</strong>
            <ul className="submit-issue-list is-error">
              {structuralBuildBlockers.slice(0, 6).map((b, i) => <li key={`${b.id}-${i}`}>{b.message}</li>)}
            </ul>
          </div>
        </div>
      ) : chosenFilled < 6 ? (
        <div className="submit-build-alert is-partial" role="status">
          <CheckCircle2 size={15} aria-hidden="true" />
          <div>
            <strong>Legal partial party — 0 errors, {chosenFilled}/6 creatures{chosenSum.warning > 0 ? `, ${chosenSum.warning} warning${chosenSum.warning === 1 ? '' : 's'} (non-blocking)` : ''}.</strong>
            <p>Partial parties of 1–6 creatures are allowed; empty slots stay pristine.</p>
          </div>
        </div>
      ) : (
        <div className="submit-build-alert is-ok">
          <CheckCircle2 size={15} aria-hidden="true" />
          <div>
            <strong>Legal build — 0 errors{chosenSum.warning > 0 ? `, ${chosenSum.warning} warning${chosenSum.warning === 1 ? '' : 's'} (non-blocking)` : ''}.</strong>
          </div>
        </div>
      )}
      {duplicateBlocker && (
        <div className="submit-build-alert is-bad submit-duplicate-alert" role="alert">
          <AlertTriangle size={15} aria-hidden="true" />
          <div>
            <strong>Duplicate submission blocked.</strong>
            <p>{duplicateBlocker.message}</p>
          </div>
        </div>
      )}
      {chosenSpecName == null && chosenBuild.specializationId == null && (
        <p className="submit-hint"><Info size={12} aria-hidden="true" /> No specialization chosen — publishes as any-specialization.</p>
      )}
    </div>
  ) : (
    <p className="submit-hint submit-build-none">
      {sourceMode === 'saved' ? 'Choose a saved build to preview its party and legality.' : 'Paste an Atlas code, link, or JSON and select Load preview.'}
    </p>
  ));

  return (
    <div className={`submit-page${buildContext ? ' submit-page-context' : ''}`}>
      {contextBuild && <BuildWorkspaceNav build={contextBuild} />}
      <div className="page-wrap submit-wrap">
        <header className="submit-head">
          <div className="submit-head-main">
            <span className="eyebrow">Shared builds</span>
            <h1 title={contextBuild ? contextBuild.name : undefined}>
              {contextBuild ? `Submit: ${contextBuild.name || 'Untitled build'}` : 'Submit a build'}
            </h1>
          </div>
          <div className="submit-head-actions">
            <Link to={contextBuild ? `/build/${contextBuild.id}` : '/'} className="btn btn-sm">
              <ArrowLeft size={13} aria-hidden="true" /> {contextBuild ? 'Back to build' : 'Back to Saved builds'}
            </Link>
            <a href={`https://github.com/${ATLAS_REPO}/issues`} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-ghost">
              <ExternalLink size={13} aria-hidden="true" /> Review issues
            </a>
          </div>
          <p
            className="submit-lede"
            title={contextBuild
              ? 'Submit this saved build for owner review on GitHub. The issue and packet are public — include no private details, and the credit name is shown publicly. Only owner-approved builds publish in Shared builds.'
              : 'Submit a Saved build or an Atlas share code, link, or JSON for owner review on GitHub. The issue and packet are public — include no private details, and the credit name is shown publicly. Only owner-approved builds publish in Shared builds.'}
          >
            {contextBuild
              ? 'Submit this saved build for owner review on GitHub. The issue and packet are public — include no private details, and the credit name is shown publicly. Only owner-approved builds publish in Shared builds.'
              : 'Submit a Saved build or an Atlas share code, link, or JSON for owner review on GitHub. The issue and packet are public — include no private details, and the credit name is shown publicly. Only owner-approved builds publish in Shared builds.'}
          </p>
        </header>

        {contextStatus && (
          <div className={`submit-status-banner is-${contextStatus.status}`} role="status">
            {contextStatus.status === 'approved'
              ? <CheckCircle2 size={14} aria-hidden="true" />
              : <Info size={14} aria-hidden="true" />}
            <span>
              <strong>{contextStatus.label}</strong>
              {contextStatus.status === 'approved' && (
                <>
                  {' — published as '}<span className="mono">shared:{contextStatus.slug}</span>
                  {contextStatus.revision != null ? ` · revision ${contextStatus.revision}` : ''}.
                </>
              )}
              {contextStatus.status === 'in-review' && (
                <>
                  {' — receipt '}<span className="mono">{contextStatus.receipt.id}</span>
                  {` · submitted ${formatDateTime(contextStatus.receipt.createdAt)}`}
                  {contextStatus.receipt.issueUrl ? '.' : ' · awaiting GitHub issue link.'}
                </>
              )}
            </span>
            {contextStatus.status === 'approved' && contextStatus.sharedBuild && (
              <a href={sharedBuildViewHref(contextStatus.sharedBuild)} className="submit-status-link">View shared build</a>
            )}
            {contextStatus.receipt.issueUrl && (
              <a href={contextStatus.receipt.issueUrl} target="_blank" rel="noopener noreferrer" className="submit-status-link">
                <ExternalLink size={11} aria-hidden="true" /> Review thread
              </a>
            )}
          </div>
        )}

        <nav className="submit-stepper" aria-label="Submission steps">
          <ol className="submit-step-list">
            {steps.map((step, index) => (
              <li key={step.target}>
                <button
                  type="button"
                  className={`submit-step-btn${index === activeStep ? ' is-active' : ''}${index < activeStep ? ' is-done' : ''}`}
                  aria-current={index === activeStep ? 'step' : undefined}
                  onClick={() => goToStep(index)}
                >
                  <span className="submit-step-num">{index + 1}</span>
                  <span>{step.label}</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="submit-step-controls">
            <button type="button" className="btn btn-sm btn-ghost" disabled={activeStep === 0} onClick={() => goToStep(activeStep - 1)}>
              <ChevronLeft size={13} aria-hidden="true" /> Back
            </button>
            <button type="button" className="btn btn-sm" disabled={activeStep === steps.length - 1} onClick={() => goToStep(activeStep + 1)}>
              Next <ChevronRight size={13} aria-hidden="true" />
            </button>
          </div>
        </nav>

        <form className="submit-layout" onSubmit={handleSubmit} noValidate>
          <main className="submit-main" id="submit-main" tabIndex={-1}>
            {/* Step 1 — build source (legacy standalone usage only; build-context route starts at Describe) */}
            {!buildContext && (
            <section className="obs-panel submit-panel" id="submit-step-1" tabIndex={-1} aria-labelledby="submit-step1-title">
              <div className="submit-panel-head">
                <span className="submit-step" aria-hidden="true">1</span>
                <div>
                  <h2 id="submit-step1-title">Choose the build</h2>
                  <p className="submit-panel-note">Saved build or Atlas share code, link, or JSON.</p>
                </div>
              </div>

              <div className="submit-source-tabs" role="tablist" aria-label="Build source">
                <button
                  type="button"
                  id="submit-mode-saved"
                  role="tab"
                  aria-selected={sourceMode === 'saved'}
                  className={`submit-source-tab${sourceMode === 'saved' ? ' is-active' : ''}`}
                  onClick={() => {
                    setSourceMode('saved');
                    if (!selectedBuildId && savedBuilds.length > 0) setSelectedBuildId(savedBuilds[0].id);
                  }}
                >
                  Saved build <span className="submit-tab-count">{savedBuilds.length}</span>
                </button>
                <button
                  type="button"
                  id="submit-mode-paste"
                  role="tab"
                  aria-selected={sourceMode === 'paste'}
                  className={`submit-source-tab${sourceMode === 'paste' ? ' is-active' : ''}`}
                  onClick={() => setSourceMode('paste')}
                >
                  Paste share code / link / JSON
                </button>
              </div>

              {sourceMode === 'saved' ? (
                <div className="submit-field">
                  {savedBuilds.length === 0 ? (
                    <div className="submit-inline-empty">
                      <FileJson size={16} aria-hidden="true" />
                      <div>
                        <strong>No saved builds on this device.</strong>
                        <p>Create or import a build in <Link to="/">Builds</Link>, or switch to <button type="button" className="link-btn" onClick={() => setSourceMode('paste')}>Paste share code / link / JSON</button>.</p>
                      </div>
                    </div>
                  ) : (
                    <>
                      <label htmlFor="submit-source-saved" className="submit-label">Saved build</label>
                      <select
                        id="submit-source-saved"
                        className="select"
                        value={selectedBuildId}
                        onChange={(e) => { setSelectedBuildId(e.target.value); setTouched((p) => ({ ...p, build: true })); }}
                      >
                        {!savedBuilds.some((b) => b.id === selectedBuildId) && <option value="">Choose a saved build…</option>}
                        {savedBuilds.map((b) => {
                          const sum = summarizeIssues(validateBuild(b, data, index));
                          const spec = b.specializationId ? index.specById.get(b.specializationId)?.name ?? 'Unknown spec' : 'Any spec';
                          const filled = b.party.filter((s) => !!s.creatureId).length;
                          return (
                            <option key={b.id} value={b.id}>
                              {b.name} — {spec} · {filled}/6 creatures · {sum.error} error{sum.error === 1 ? '' : 's'}{sum.warning > 0 ? ` · ${sum.warning} warning${sum.warning === 1 ? '' : 's'}` : ''}
                            </option>
                          );
                        })}
                      </select>
                    </>
                  )}
                </div>
              ) : (
                <div className="submit-field">
                  <label htmlFor="submit-source-paste" className="submit-label">Atlas share code, share link, or JSON export</label>
                  <textarea
                    id="submit-source-paste"
                    className="input mono submit-paste"
                    rows={3}
                    placeholder="SA1… code, https://…/#/import/SA1… link, or exported Atlas JSON"
                    value={pasteText}
                    onChange={(e) => { setPasteText(e.target.value); setPasteError(null); }}
                    onBlur={() => setTouched((p) => ({ ...p, build: true }))}
                    spellCheck={false}
                  />
                  {pasteError && <div className="form-error" role="alert"><AlertTriangle size={14} aria-hidden="true" /> {pasteError}</div>}
                  <div className="row-wrap submit-paste-row">
                    <button type="button" className="btn btn-sm btn-gold" onClick={loadPasted} disabled={!pasteText.trim()}>
                      <Upload size={13} aria-hidden="true" /> Load preview
                    </button>
                    {pasteBuild && pasteKind && (
                      <span className="submit-loaded-note"><CheckCircle2 size={12} aria-hidden="true" /> Loaded from {pasteKind === 'json' ? 'JSON export' : pasteKind === 'share-link' ? 'share link' : 'share code'}.</span>
                    )}
                    <span className="submit-hint">Planner links are provenance only (step 2).</span>
                  </div>
                </div>
              )}

              {renderBuildSummary()}
            </section>
            )}

            {/* Step 2 — metadata + commentary */}
            <section className="obs-panel submit-panel" id="submit-step-2" tabIndex={-1} aria-labelledby="submit-step2-title">
              <div className="submit-panel-head">
                <span className="submit-step" aria-hidden="true">{buildContext ? 1 : 2}</span>
                <div>
                  <h2 id="submit-step2-title">Describe the build</h2>
                  <p className="submit-panel-note">
                    {buildContext
                      ? 'Build is fixed to this saved build (edit via the workspace tab); plain text for the public card and reviewer snapshot.'
                      : 'Plain text for the public card and reviewer snapshot.'}
                  </p>
                </div>
              </div>

              {buildContext && renderBuildSummary()}

              <div className="submit-grid-2">
                <div className="submit-field">
                  <div className="submit-label-row">
                    <label htmlFor="submit-title" className="submit-label">Title <span className="submit-req">required</span></label>
                    <span className={`submit-count${titleCount > SUBMISSION_LIMITS.titleMax ? ' is-over' : ''}`}>{titleCount}/{SUBMISSION_LIMITS.titleMax}</span>
                  </div>
                  <input
                    id="submit-title"
                    className="input"
                    type="text"
                    value={meta.title}
                    maxLength={SUBMISSION_LIMITS.titleMax}
                    placeholder="e.g. Cleric Angel Wall"
                    onChange={(e) => updateMeta('title', e.target.value)}
                    onBlur={() => touch('title')}
                    aria-invalid={showError('title') || undefined}
                  />
                  {showError('title') && <div className="submit-field-error" role="alert">{preflight.fieldErrors.title}</div>}
                </div>
                <div className="submit-field">
                  <div className="submit-label-row">
                    <label htmlFor="submit-credit" className="submit-label">Credit name <span className="submit-req">required</span></label>
                    <span className={`submit-count${creditCount > SUBMISSION_LIMITS.creditMax ? ' is-over' : ''}`}>{creditCount}/{SUBMISSION_LIMITS.creditMax}</span>
                  </div>
                  <input
                    id="submit-credit"
                    className="input"
                    type="text"
                    value={meta.credit}
                    maxLength={SUBMISSION_LIMITS.creditMax}
                    placeholder="Public credit name"
                    onChange={(e) => updateMeta('credit', e.target.value)}
                    onBlur={() => touch('credit')}
                    aria-invalid={showError('credit') || undefined}
                  />
                  <p className="submit-hint">Shown as “Submitted by …”. 2–60 characters.</p>
                  {showError('credit') && <div className="submit-field-error" role="alert">{preflight.fieldErrors.credit}</div>}
                </div>
              </div>

              <div className="submit-grid-2">
                <div className="submit-field">
                  <label htmlFor="submit-stage" className="submit-label">Tested era <span className="submit-req">required</span></label>
                  <select
                    id="submit-stage"
                    className="select"
                    value={meta.stage}
                    onChange={(e) => { selectMeta(e.target.value); touch('stage'); }}
                    onBlur={() => touch('stage')}
                    aria-invalid={showError('stage') || undefined}
                  >
                    <option value="">Choose era…</option>
                    {SUBMISSION_STAGES.map((s) => (
                      <option key={s.id} value={s.id}>{s.label} · {s.band}</option>
                    ))}
                  </select>
                  <p className="submit-hint">{selectedStageOption ? selectedStageOption.hint : 'Pick the era where the build was tested; the band shows the typical Realm Depth range.'}</p>
                  {showError('stage') && <div className="submit-field-error" role="alert">{preflight.fieldErrors.stage}</div>}
                </div>
                <div className="submit-field">
                  <label htmlFor="submit-rd" className="submit-label">Tested Realm Depth <span className="submit-optional">optional</span></label>
                  <input
                    id="submit-rd"
                    className="input"
                    type="number"
                    min={SUBMISSION_LIMITS.rdMin}
                    max={SUBMISSION_LIMITS.rdMax}
                    step={1}
                    inputMode="numeric"
                    value={meta.rd}
                    placeholder="e.g. 60"
                    onChange={(e) => updateMeta('rd', e.target.value)}
                    onBlur={() => touch('rd')}
                    aria-invalid={showError('rd') || undefined}
                  />
                  <p className="submit-hint">Whole number {SUBMISSION_LIMITS.rdMin}–{SUBMISSION_LIMITS.rdMax}, or blank.</p>
                  {showError('rd') && <div className="submit-field-error" role="alert">{preflight.fieldErrors.rd}</div>}
                </div>
              </div>

              <div className="submit-field" id="submit-tags" tabIndex={-1}>
                <div className="submit-label-row">
                  <span className="submit-label" id="submit-tags-label">Tags <span className="submit-optional">up to {SUBMISSION_LIMITS.tagsMax}</span></span>
                  <span className="submit-count">{meta.tags.length}/{SUBMISSION_LIMITS.tagsMax}</span>
                </div>
                <div className="chip-row" role="group" aria-labelledby="submit-tags-label">
                  {SUBMISSION_TAGS.map((tag) => {
                    const active = meta.tags.includes(tag);
                    const disabled = !active && meta.tags.length >= SUBMISSION_LIMITS.tagsMax;
                    return (
                      <button
                        key={tag}
                        type="button"
                        className={`chip${active ? ' is-active' : ''}`}
                        aria-pressed={active}
                        disabled={disabled}
                        onClick={() => toggleTag(tag)}
                        title={disabled ? `Remove a tag before adding another (max ${SUBMISSION_LIMITS.tagsMax})` : SUBMISSION_TAG_LABELS[tag]}
                      >
                        {SUBMISSION_TAG_LABELS[tag]}
                      </button>
                    );
                  })}
                </div>
                {showError('tags') && <div className="submit-field-error" role="alert">{preflight.fieldErrors.tags}</div>}
              </div>

              <div className="submit-field">
                <div className="submit-label-row">
                  <label htmlFor="submit-summary" className="submit-label">Short summary <span className="submit-req">required</span></label>
                  <span className={`submit-count${summaryCount > SUBMISSION_LIMITS.summaryMax ? ' is-over' : ''}`}>{summaryCount}/{SUBMISSION_LIMITS.summaryMax}</span>
                </div>
                <textarea
                  id="submit-summary"
                  className="input"
                  rows={2}
                  value={meta.summary}
                  maxLength={SUBMISSION_LIMITS.summaryMax}
                  placeholder="One or two sentences for the public build card."
                  onChange={(e) => updateMeta('summary', e.target.value)}
                  onBlur={() => touch('summary')}
                  aria-invalid={showError('summary') || undefined}
                />
                <p className="submit-hint">{SUBMISSION_LIMITS.summaryMin}–{SUBMISSION_LIMITS.summaryMax} characters, plain text.</p>
                {showError('summary') && <div className="submit-field-error" role="alert">{preflight.fieldErrors.summary}</div>}
              </div>

              <div className="submit-commentary-group" id="submit-commentary" tabIndex={-1}>
                <div className="submit-essentials-head">
                  <div>
                    <span className="obs-kicker">Essentials</span>
                    <p className="submit-hint">Strategy &amp; game plan (required), then turn order, macros and stat priorities.</p>
                  </div>
                  <span
                    id="submit-commentary-count"
                    className={`submit-count submit-combined-count${commentaryCombinedCount > SUBMISSION_LIMITS.commentaryTotalMax ? ' is-over' : ''}`}
                  >
                    {commentaryCombinedCount}/{SUBMISSION_LIMITS.commentaryTotalMax} combined
                  </span>
                </div>

                <div className="submit-field">
                  <div className="submit-label-row">
                    <label htmlFor="submit-strategy" className="submit-label">{COMMENTARY_FIELD_LABELS.strategy} <span className="submit-req">required</span></label>
                    <span className={`submit-count${strategyCount > SUBMISSION_LIMITS.strategyMax ? ' is-over' : ''}`}>{strategyCount}/{SUBMISSION_LIMITS.strategyMax}</span>
                  </div>
                  <textarea
                    id="submit-strategy"
                    className="input submit-commentary-input"
                    rows={4}
                    value={meta.strategy}
                    maxLength={SUBMISSION_LIMITS.strategyMax}
                    placeholder="How the party works, opening setup, turn order, gearing priorities, key traits and relics, weaknesses or caveats."
                    onChange={(e) => updateMeta('strategy', e.target.value)}
                    onBlur={() => touch('strategy')}
                    aria-invalid={showError('strategy') || undefined}
                  />
                  <p className="submit-hint">{SUBMISSION_LIMITS.strategyMin}–{SUBMISSION_LIMITS.strategyMax} chars; plain text only (use →); shown in full to the reviewer.</p>
                  {showError('strategy') && <div className="submit-field-error" role="alert">{preflight.fieldErrors.strategy}</div>}
                </div>

                <div className="submit-essential-grid">
                  {ESSENTIAL_COMMENTARY_KEYS.map((key) => renderCommentaryField(key, 2, key === 'statPriorities'))}
                </div>

                <Accordion
                  title="More commentary (optional)"
                  icon={<ListChecks size={14} aria-hidden="true" />}
                  meta={`${moreFilled}/${MORE_COMMENTARY_KEYS.length + 1} filled · ${formatNumber(moreChars)} chars`}
                  open={moreOpen}
                  onOpenChange={setMoreOpen}
                  id="submit-more-commentary"
                  className="submit-more-acc"
                  contentClassName="submit-more-content"
                >
                  <p className="submit-hint">Optional guide sections; blank fields are omitted. Plain text only, use → instead of angle brackets.</p>
                  <div className="submit-more-grid">
                    {MORE_COMMENTARY_KEYS.map((key) => renderCommentaryField(
                      key,
                      2,
                      key === 'gate' || key === 'mandatory' || key === 'anointNotes' || key === 'relicNotes' || key === 'changelog',
                    ))}
                  </div>
                  <div className="submit-field">
                    <div className="submit-label-row">
                      <label htmlFor="submit-content-warnings" className="submit-label">{COMMENTARY_FIELD_LABELS.contentWarnings} <span className="submit-optional">optional</span></label>
                      <span className={`submit-count${warningEntries.length > SUBMISSION_LIMITS.contentWarningsMax ? ' is-over' : ''}`}>{warningEntries.length}/{SUBMISSION_LIMITS.contentWarningsMax}</span>
                    </div>
                    <textarea
                      id="submit-content-warnings"
                      className="input submit-commentary-input"
                      rows={2}
                      value={(Array.isArray(meta.contentWarnings) ? meta.contentWarnings : []).join('\n')}
                      placeholder="One content warning per line (max 10 lines, 200 characters each)."
                      onChange={(e) => updateMeta('contentWarnings', e.target.value.split(/\r?\n/))}
                      onBlur={() => touch('contentWarnings')}
                      aria-invalid={showError('contentWarnings') || undefined}
                    />
                    <p className="submit-hint">One per line; up to {SUBMISSION_LIMITS.contentWarningsMax} lines, {SUBMISSION_LIMITS.contentWarningMaxLen} characters each.</p>
                    {showError('contentWarnings') && <div className="submit-field-error" role="alert">{preflight.fieldErrors.contentWarnings}</div>}
                  </div>
                </Accordion>
                {showError('commentary') && <div className="submit-field-error" role="alert">{preflight.fieldErrors.commentary}</div>}
              </div>

              <div className="submit-slot-notes" id="submit-slot-notes" tabIndex={-1}>
                <div className="submit-label-row">
                  <span className="submit-label">Slot commentary <span className="submit-optional">optional</span></span>
                  <span className="submit-count">{filledSlotEntries.length} filled slot{filledSlotEntries.length === 1 ? '' : 's'}</span>
                </div>
                <p className="submit-hint">Optional per-slot commentary for filled slots (up to {SUBMISSION_LIMITS.slotNotesMax} chars each); empty slots stay pristine.</p>
                {filledSlotEntries.length === 0 ? (
                  <p className="submit-hint">Add a creature to a party slot to write slot commentary.</p>
                ) : filledSlotEntries.map(({ slot, index: slotIndex }) => {
                  const note = typeof meta.slotNotes?.[slotIndex] === 'string' ? meta.slotNotes[slotIndex] : (slot.notes ?? '');
                  const count = charLen(note.trim());
                  const inputId = `submit-slot-note-${slotIndex + 1}`;
                  return (
                    <div className="submit-field submit-slot-note" key={slot.id || slotIndex}>
                      <div className="submit-label-row">
                        <label htmlFor={inputId} className="submit-label">Slot {slotIndex + 1} commentary <span className="submit-optional">optional</span></label>
                        <span className={`submit-count${count > SUBMISSION_LIMITS.slotNotesMax ? ' is-over' : ''}`}>{count}/{SUBMISSION_LIMITS.slotNotesMax}</span>
                      </div>
                      <textarea
                        id={inputId}
                        className="input submit-commentary-input"
                        rows={2}
                        value={note}
                        maxLength={SUBMISSION_LIMITS.slotNotesMax}
                        placeholder={`Commentary for ${index.creatureById.get(slot.creatureId!)?.name ?? `slot ${slotIndex + 1}`}`}
                        onChange={(e) => {
                          const value = e.target.value;
                          setMeta((prev) => {
                            const next = Array.from({ length: 6 }, (_, i) => {
                              if (typeof prev.slotNotes?.[i] === 'string') return prev.slotNotes[i];
                              return chosenBuild?.party[i]?.notes ?? '';
                            });
                            next[slotIndex] = value;
                            return { ...prev, slotNotes: next };
                          });
                        }}
                        onBlur={() => touch('slotNotes')}
                        aria-invalid={showError('slotNotes') || undefined}
                      />
                    </div>
                  );
                })}
                {slotNoteError && <div className="submit-field-error" role="alert">{slotNoteError}</div>}
              </div>

              <div className="submit-grid-2">
                <div className="submit-field">
                  <label htmlFor="submit-planner-url" className="submit-label">Planner link <span className="submit-optional">optional provenance</span></label>
                  <input
                    id="submit-planner-url"
                    className="input"
                    type="url"
                    inputMode="url"
                    value={meta.plannerUrl}
                    placeholder="https://berated-bert.github.io/siralim-planner/…"
                    onChange={(e) => updateMeta('plannerUrl', e.target.value)}
                    onBlur={() => touch('plannerUrl')}
                    aria-invalid={showError('plannerUrl') || undefined}
                  />
                  <p className="submit-hint">Optional https://berated-bert.github.io/siralim-planner/… link (provenance only; not decoded).</p>
                  {showError('plannerUrl') && <div className="submit-field-error" role="alert">{preflight.fieldErrors.plannerUrl}</div>}
                </div>
                <div className="submit-field">
                  <label htmlFor="submit-source-url" className="submit-label">Original source URL <span className="submit-optional">optional provenance</span></label>
                  <input
                    id="submit-source-url"
                    className="input"
                    type="url"
                    inputMode="url"
                    value={meta.sourceUrl}
                    placeholder="https://… source link, video, or guide"
                    onChange={(e) => updateMeta('sourceUrl', e.target.value)}
                    onBlur={() => touch('sourceUrl')}
                    aria-invalid={showError('sourceUrl') || undefined}
                  />
                  <p className="submit-hint">Optional public https:// link to the original post, video, or guide.</p>
                  {showError('sourceUrl') && <div className="submit-field-error" role="alert">{preflight.fieldErrors.sourceUrl}</div>}
                </div>
              </div>

              <label className="submit-check">
                <input
                  type="checkbox"
                  checked={meta.experimental}
                  onChange={(e) => updateMeta('experimental', e.target.checked)}
                />
                <span><strong>Experimental build</strong> — mark as untested or off-meta for readers.</span>
              </label>
            </section>

            {/* Step 3 — preview & finalize */}
            <section className="obs-panel submit-panel submit-preview-step" id="submit-step-3" tabIndex={-1} aria-labelledby="submit-step3-title">
              <div className="submit-panel-head">
                <span className="submit-step" aria-hidden="true">{buildContext ? 2 : 3}</span>
                <div>
                  <h2 id="submit-step3-title">Preview &amp; finalize</h2>
                  <p className="submit-panel-note">Reviewer snapshot in the live preview; packet preview below.</p>
                </div>
              </div>

              <div className="submit-finalize-grid">
                <div className="submit-privacy-card">
                  <div className="submit-privacy-head"><ShieldCheck size={15} aria-hidden="true" /><strong>Public submission</strong></div>
                  <p>The GitHub issue and packet are public — include no private details; the credit name is shown publicly. Only owner-approved builds publish in Shared builds.</p>
                </div>
                <div className="submit-finalize-status">
                  <div className="submit-privacy-head">
                    <Eye size={15} aria-hidden="true" />
                    <strong>{ready ? 'Ready to submit' : `${blockerCount} blocker${blockerCount === 1 ? '' : 's'} to clear`}</strong>
                  </div>
                  {warnings.length > 0 ? (
                    <ul className="submit-issue-list is-warning">
                      {warnings.slice(0, 4).map((issue) => <li key={issue.id}><AlertTriangle size={12} aria-hidden="true" /> {issue.message}</li>)}
                      {warnings.length > 4 && <li>…and {warnings.length - 4} more reviewer-visible warning{warnings.length - 4 === 1 ? '' : 's'}.</li>}
                    </ul>
                  ) : (
                    <p className="submit-hint">Warnings do not block submission; partial parties of 1–6 creatures are allowed.</p>
                  )}
                </div>
              </div>

              <Accordion
                title="Packet JSON preview"
                icon={<FileJson size={14} aria-hidden="true" />}
                meta={previewPacketJson ? 'format v2 · preview' : 'waiting for blockers'}
                id="submit-packet-preview"
                className="submit-packet-preview"
              >
                {previewPacketJson ? (
                  <>
                    <p className="submit-hint">Preview only — the submission ID and timestamp are generated when you submit.</p>
                    <pre className="submit-packet-preview-json">{previewPacketJson}</pre>
                  </>
                ) : (
                  <p className="submit-hint">Clear the blockers to preview the packet JSON. Submitting builds format v2, copies it, and opens the GitHub issue form.</p>
                )}
              </Accordion>

              <div className="submit-finalize-actions">
                <button type="button" className="btn btn-secondary" onClick={() => goToStep(steps.length - 1)}>
                  <Send size={13} aria-hidden="true" /> Go to submit action
                </button>
                <span className="submit-hint">Nothing is sent automatically: submitting builds the packet, saves a local receipt, copies the JSON, and opens the prefilled GitHub issue form.</span>
              </div>
            </section>
          </main>

          {/* Live preview + checks rail */}
          <aside className="submit-rail submit-side" id="submit-rail" tabIndex={-1} aria-label="Submission checks">
            <div className="submit-rail-inner submit-side-inner">
              <section className="obs-panel obs-panel-flush submit-live-preview" id="submit-preview-panel" aria-label="Live preview">
                <header className="submit-live-head">
                  <div className="submit-live-head-row">
                    <div className="submit-live-title">
                      <span className="obs-kicker">Live preview</span>
                      <span className="submit-live-sub">{previewTab === 'public' ? 'Public card' : 'Reviewer snapshot'}</span>
                    </div>
                    <div className="submit-preview-tabs" role="tablist" aria-label="Preview mode">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={previewTab === 'public'}
                        className={`chip submit-preview-tab${previewTab === 'public' ? ' is-active' : ''}`}
                        onClick={() => setPreviewTab('public')}
                      >
                        Public card
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={previewTab === 'reviewer'}
                        className={`chip submit-preview-tab${previewTab === 'reviewer' ? ' is-active' : ''}`}
                        onClick={() => setPreviewTab('reviewer')}
                      >
                        Reviewer snapshot<span className="sr-only"> Reviewer view</span>
                      </button>
                    </div>
                  </div>
                  <div className="submit-live-chips" aria-label="Readiness summary">
                    {ready
                      ? <StatusPill tone="green"><Check size={11} aria-hidden="true" /> Ready</StatusPill>
                      : <StatusPill tone="gold">{blockerCount} blocker{blockerCount === 1 ? '' : 's'}</StatusPill>}
                    <StatusPill tone={preflight.errorCount ? 'red' : 'green'}>{preflight.errorCount} error{preflight.errorCount === 1 ? '' : 's'}</StatusPill>
                    <StatusPill tone={preflight.warningCount ? 'gold' : 'neutral'}>{preflight.warningCount} warning{preflight.warningCount === 1 ? '' : 's'}</StatusPill>
                    <StatusPill tone={chosenFilled === 0 ? 'red' : chosenFilled === 6 ? 'green' : 'gold'}>{chosenFilled}/6 creatures</StatusPill>
                    <StatusPill tone={commentaryCombinedCount > SUBMISSION_LIMITS.commentaryTotalMax ? 'red' : 'neutral'}>{commentaryCombinedCount}/{SUBMISSION_LIMITS.commentaryTotalMax} chars</StatusPill>
                  </div>
                </header>
                <div className="submit-live-body">
                  {previewTab === 'public'
                    ? <PublicCardPreview meta={meta} build={previewBuild} data={data} index={index} />
                    : <ReviewerSnapshot meta={meta} build={previewBuild} validation={preflight} data={data} index={index} />}
                </div>
              </section>

              <section className="obs-panel submit-checks-panel" aria-label="Submission checks">
                <div className="submit-rail-head">
                  <span className="submit-rail-title"><ListChecks size={15} aria-hidden="true" /> Checks</span>
                  {ready
                    ? <StatusPill tone="green"><Check size={11} aria-hidden="true" /> Ready</StatusPill>
                    : <StatusPill tone="gold">{blockerCount} blocker{blockerCount === 1 ? '' : 's'}</StatusPill>}
                </div>

                <div className="submit-rail-section">
                  <h3>Readiness</h3>
                  {ready ? (
                    <div className="submit-rail-ok"><CheckCircle2 size={14} aria-hidden="true" /> All checks pass — ready to submit.</div>
                  ) : (
                    <>
                      <p className="submit-rail-note">Clear blockers before submitting; select one to jump to its field.</p>
                      <ul className="submit-blocker-list">
                        {preflight.blockers.map((blocker, i) => (
                          <li key={`${blocker.field}-${i}`}>
                            <button type="button" className="submit-blocker-btn" onClick={() => focusField(blocker.field)}>
                              <AlertTriangle size={12} aria-hidden="true" />
                              <span>{blocker.message}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </>
                  )}
                </div>

                <div className="submit-rail-section">
                  <h3>Build</h3>
                  <ul className="submit-rail-list">
                    <li className={chosenBuild ? 'is-ok' : 'is-bad'}>
                      {chosenBuild ? <Check size={12} aria-hidden="true" /> : <XCircle size={12} aria-hidden="true" />}
                      <span>{chosenBuild ? 'Build selected' : 'No build selected'}</span>
                    </li>
                    <li className={chosenFilled === 0 ? 'is-bad' : chosenFilled === 6 ? 'is-ok' : 'is-warn'}>
                      {chosenFilled === 0 ? <XCircle size={12} aria-hidden="true" /> : <Check size={12} aria-hidden="true" />}
                      <span>
                        {chosenFilled}/6 creatures — {chosenFilled === 6 ? 'full party' : chosenFilled === 0 ? 'add at least 1' : 'partial party allowed'}
                      </span>
                    </li>
                    <li className={preflight.errorCount === 0 && !!chosenBuild ? 'is-ok' : 'is-bad'}>
                      {preflight.errorCount === 0 && !!chosenBuild ? <Check size={12} aria-hidden="true" /> : <XCircle size={12} aria-hidden="true" />}
                      <span>{preflight.errorCount} legality error{preflight.errorCount === 1 ? '' : 's'} (0 required)</span>
                    </li>
                    <li className={preflight.warningCount > 0 ? 'is-warn' : 'is-ok'}>
                      {preflight.warningCount > 0 ? <AlertTriangle size={12} aria-hidden="true" /> : <Check size={12} aria-hidden="true" />}
                      <span>{preflight.warningCount} warning{preflight.warningCount === 1 ? '' : 's'} — allowed, visible to reviewer</span>
                    </li>
                    <li className="is-neutral">
                      <Info size={12} aria-hidden="true" />
                      <span>{chosenSpecName ?? (chosenBuild ? 'Any specialization' : 'Specialization —')}</span>
                    </li>
                  </ul>
                  {warnings.length > 0 && (
                    <details className="submit-rail-details">
                      <summary>Reviewer-visible warnings ({warnings.length})</summary>
                      <ul className="submit-issue-list is-warning">
                        {warnings.map((issue) => <li key={issue.id}><AlertTriangle size={11} aria-hidden="true" /> {issue.message}</li>)}
                      </ul>
                    </details>
                  )}
                  <p className="submit-rail-note">
                    <Info size={12} aria-hidden="true" /> Exact duplicates of approved Shared builds or local in-review submissions are blocked before submitting.
                  </p>
                </div>

                <div className="submit-rail-section">
                  <h3>Metadata</h3>
                  <ul className="submit-rail-list">
                    <RailCheck ok={!!meta.title.trim() && !preflight.fieldErrors.title} label={`Title (${SUBMISSION_LIMITS.titleMin}–${SUBMISSION_LIMITS.titleMax})`} onJump={() => focusField('title')} />
                    <RailCheck ok={!!meta.credit.trim() && !preflight.fieldErrors.credit} label={`Credit name (${SUBMISSION_LIMITS.creditMin}–${SUBMISSION_LIMITS.creditMax})`} onJump={() => focusField('credit')} />
                    <RailCheck ok={isSubmissionStage(meta.stage)} label="Tested era chosen" onJump={() => focusField('stage')} />
                    <RailCheck ok={!preflight.fieldErrors.rd} label={`Realm Depth valid (${SUBMISSION_LIMITS.rdMin}–${SUBMISSION_LIMITS.rdMax} or blank)`} onJump={() => focusField('rd')} />
                    <RailCheck ok={!preflight.fieldErrors.tags} label={`Tags (max ${SUBMISSION_LIMITS.tagsMax})`} onJump={() => focusField('tags')} />
                    <RailCheck ok={!!meta.summary.trim() && !preflight.fieldErrors.summary} label={`Summary (${SUBMISSION_LIMITS.summaryMin}–${SUBMISSION_LIMITS.summaryMax})`} onJump={() => focusField('summary')} />
                    <RailCheck ok={!preflight.fieldErrors.plannerUrl && !preflight.fieldErrors.sourceUrl} label="Provenance links valid" onJump={() => focusField(preflight.fieldErrors.plannerUrl ? 'plannerUrl' : 'sourceUrl')} />
                  </ul>
                </div>

                <div className="submit-rail-section">
                  <h3>Commentary</h3>
                  <ul className="submit-rail-list">
                    <RailCheck
                      ok={!preflight.fieldErrors.commentary && commentaryCombinedCount <= SUBMISSION_LIMITS.commentaryTotalMax}
                      label={`Combined author text (${commentaryCombinedCount}/${SUBMISSION_LIMITS.commentaryTotalMax})`}
                      onJump={() => focusField('commentary')}
                    />
                    <RailCheck
                      ok={!!normalizedFieldText(meta.strategy) && !preflight.fieldErrors.strategy}
                      label={`${COMMENTARY_FIELD_LABELS.strategy} (${strategyCount}/${SUBMISSION_LIMITS.strategyMax})`}
                      onJump={() => focusField('strategy')}
                    />
                    {SUBMISSION_COMMENTARY_FIELDS.map((field) => {
                      const count = charLen(normalizedFieldText(meta[field.key]));
                      return (
                        <RailCheck
                          key={field.key}
                          ok={!preflight.fieldErrors[field.key]}
                          label={`${field.label} (${count}/${field.max})`}
                          onJump={() => focusField(field.key)}
                        />
                      );
                    })}
                    <RailCheck
                      ok={!preflight.fieldErrors.contentWarnings}
                      label={`${COMMENTARY_FIELD_LABELS.contentWarnings} (${warningEntries.length}/${SUBMISSION_LIMITS.contentWarningsMax})`}
                      onJump={() => focusField('contentWarnings')}
                    />
                    {filledSlotEntries.length === 0 ? (
                      <li className="is-neutral">
                        <Info size={12} aria-hidden="true" />
                        <span>Slot commentary (no filled slots)</span>
                      </li>
                    ) : filledSlotEntries.map(({ slot, index: slotIndex }) => {
                      const rawNote = typeof meta.slotNotes?.[slotIndex] === 'string'
                        ? meta.slotNotes[slotIndex]
                        : (slot?.notes ?? '');
                      const count = charLen(normalizedFieldText(rawNote));
                      return (
                        <RailCheck
                          key={`slot-note-${slotIndex}`}
                          ok={!preflight.fieldErrors.slotNotes}
                          label={`Slot ${slotIndex + 1} commentary (${count}/${SUBMISSION_LIMITS.slotNotesMax})`}
                          onJump={() => focusField('slotNotes')}
                        />
                      );
                    })}
                  </ul>
                </div>

                <div className="submit-action-wrap" id="submit-action" tabIndex={-1}>
                  {duplicateBlocker && (
                    <div className="submit-rail-duplicate" role="alert">
                      <AlertTriangle size={12} aria-hidden="true" />
                      <span>{duplicateBlocker.message}</span>
                    </div>
                  )}
                  <button type="submit" className="btn btn-primary btn-lg btn-block submit-submit-btn" disabled={!ready} onClick={() => { if (!ready) setSubmitAttempted(true); }}>
                    <Send size={14} aria-hidden="true" /> Copy packet &amp; open GitHub issue
                  </button>
                  <p className="submit-rail-note submit-rail-foot">
                    Builds the packet, saves a local receipt, copies the JSON, and opens the GitHub issue form in a new tab.
                    A GitHub account is required to post.
                  </p>
                </div>
              </section>
            </div>
          </aside>
        </form>

        <SubmissionReceiptList
          receipts={receipts}
          onUpdate={updateReceiptLocal}
          onRemove={removeReceiptLocal}
        />
      </div>
    </div>
  );
}

function RailCheck({ ok, label, onJump }: { ok: boolean; label: string; onJump: () => void }) {
  return (
    <li className={ok ? 'is-ok' : 'is-bad'}>
      {ok ? <Check size={12} aria-hidden="true" /> : <XCircle size={12} aria-hidden="true" />}
      <button type="button" className="submit-rail-check-btn" onClick={onJump} title={ok ? label : `Jump to ${label}`}>
        {label}
      </button>
    </li>
  );
}
