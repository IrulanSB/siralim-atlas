import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Check, CheckCircle2, Copy, ExternalLink, FileJson, Info, ListChecks, Pencil, Send,
  ShieldCheck, Upload, XCircle,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { CreatureSprite, StatusPill } from '../../components/ui';
import { formatDateTime } from '../../lib/format';
import {
  ATLAS_REPO, RECEIPTS_STORAGE_KEY, SUBMISSION_LICENSE_LABEL, SUBMISSION_LIMITS, SUBMISSION_STAGES, SUBMISSION_TAGS,
  SUBMISSION_TAG_LABELS, addReceipt as addStoredReceipt, buildSubmissionPacket, checkIssueUrl, checkPlannerUrl, checkPublicUrl,
  copyTextToClipboard, emptySubmissionDraft, findApprovedSharedBuildForReceipts, formatPacketJson, githubIssueUrl,
  isSubmissionStage, isSubmissionTag, loadDraftMeta, loadReceipts, normalizeRd, receiptFromPacket, removeReceipt as removeStoredReceipt,
  resolveSubmissionSource, saveDraftMeta, sharedBuildsList, sharedBuildViewHref, slugHintFor, submissionStageLabel,
  updateReceipt as updateStoredReceipt, validateSubmissionDraft,
  type SharedBuildLike, type SubmissionDraft, type SubmissionDraftMeta, type SubmissionFieldKey, type SubmissionPacket,
  type SubmissionReceipt, type SubmissionSourceKind, type SubmissionTag, type SubmissionValidation,
} from '../../lib/submissions';
import type { AppData, Build, DataIndexes } from '../../lib/types';
import './submit.css';

type MetaState = Omit<SubmissionDraft, 'build'>;
type SourceMode = 'saved' | 'paste';

function initialMetaState(): MetaState {
  const base = emptySubmissionDraft();
  const { build: _build, ...rest } = base;
  return { ...rest, ...loadDraftMeta() };
}

function charLen(s: string): number {
  return Array.from(s).length;
}

function fieldElementId(field: SubmissionFieldKey, mode: SourceMode): string {
  if (field === 'build') return mode === 'saved' ? 'submit-source-saved' : 'submit-source-paste';
  if (field === 'plannerUrl') return 'submit-planner-url';
  if (field === 'sourceUrl') return 'submit-source-url';
  if (field === 'size') return 'submit-rail';
  return `submit-${field}`;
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
          <h2>Submissions from this device</h2>
        </div>
        <span className="submit-receipts-count">{receipts.length}</span>
      </div>
      <p className="submit-receipts-note">
        Tracking stays on this device — approvals publish in Shared builds. A receipt switches to Approved when Shared builds include a build with the same submission ID.
      </p>
      {receipts.length === 0 ? (
        <p className="submit-receipts-empty">No submission receipts yet. Packets sent for review are tracked on this device.</p>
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

function PublicCardPreview({
  meta, build, data, index,
}: {
  meta: MetaState;
  build: Build | null;
  data: AppData;
  index: DataIndexes;
}) {
  const specName = build?.specializationId ? index.specById.get(build.specializationId)?.name ?? null : null;
  const rd = normalizeRd(meta.rd).value;
  const title = meta.title.trim() || 'Build title preview';
  const credit = meta.credit.trim() || 'Credit name';
  const summary = meta.summary.trim() || 'Short summary appears here (20–160 characters).';
  const stage = isSubmissionStage(meta.stage) ? meta.stage : null;
  const tags = meta.tags.filter(isSubmissionTag);
  const details = build ? partyDetails(build, index) : partyDetails({ party: [] } as unknown as Build, index);
  const filled = build ? build.party.filter((s) => !!s.creatureId).length : 0;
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
        <strong>{specName ?? 'Any specialization'}</strong> · Submitted by {credit}
        {stage ? ` · ${submissionStageLabel(stage)}` : ''}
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
      <div className="submit-public-foot">
        <span>{filled}/6 creatures</span>
        <span>License: {SUBMISSION_LICENSE_LABEL}</span>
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
        <div><dt>License</dt><dd>{SUBMISSION_LICENSE_LABEL}{meta.licenseAccepted ? ' · accepted' : ' · not accepted'}</dd></div>
        <div><dt>Declaration</dt><dd>{meta.declarationAccepted ? 'Confirmed' : 'Not confirmed'}</dd></div>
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
        <h4>Strategy notes</h4>
        <p className="submit-pre">{meta.strategy.trim() || <span className="muted">Not written yet.</span>}</p>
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
                        {d.notes && <span>Notes: {d.notes}</span>}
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
          <StatusPill tone={validation.creatures === 6 ? 'green' : 'red'}>{validation.creatures}/6 creatures</StatusPill>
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
        <p className="submit-hint">Preflight uses data snapshot {data.meta.snapshot}. Warnings are visible to the reviewer and do not block submission.</p>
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
  const { data, index } = useAppData();
  const { builds, importBuild } = useBuilds();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const buildParam = searchParams.get('build') || '';

  const savedBuilds = useMemo(
    () => [...builds].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')),
    [builds],
  );
  const initialSaved = savedBuilds.some((b) => b.id === buildParam) ? buildParam : (savedBuilds[0]?.id ?? '');

  const [sourceMode, setSourceMode] = useState<SourceMode>(() => (savedBuilds.length > 0 ? 'saved' : 'paste'));
  const [selectedBuildId, setSelectedBuildId] = useState<string>(initialSaved);
  const [pasteText, setPasteText] = useState('');
  const [pasteBuild, setPasteBuild] = useState<Build | null>(null);
  const [pasteKind, setPasteKind] = useState<SubmissionSourceKind | null>(null);
  const [pasteError, setPasteError] = useState<string | null>(null);
  const [meta, setMeta] = useState<MetaState>(initialMetaState);
  const [previewTab, setPreviewTab] = useState<'public' | 'reviewer'>('public');
  const [touched, setTouched] = useState<Partial<Record<SubmissionFieldKey, boolean>>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [submitted, setSubmitted] = useState<SubmittedState | null>(null);
  const [reviewUrl, setReviewUrl] = useState('');
  const [reviewUrlError, setReviewUrlError] = useState<string | null>(null);
  const [reviewUrlNotice, setReviewUrlNotice] = useState<string | null>(null);
  const [receiptCopied, setReceiptCopied] = useState(false);
  const [confirmNotice, setConfirmNotice] = useState<string | null>(null);
  const autoTitleRef = useRef<string | null>(null);
  const receiptHook = useSubmissionReceipts();
  const { receipts, add: addReceiptLocal, update: updateReceiptLocal, remove: removeReceiptLocal } = receiptHook;

  // Keep the source selection in sync with ?build=<savedId> (e.g. returning from the workbench).
  useEffect(() => {
    if (buildParam && savedBuilds.some((b) => b.id === buildParam)) {
      setSourceMode('saved');
      setSelectedBuildId(buildParam);
    }
  }, [buildParam, savedBuilds]);

  // Persist non-build metadata locally so edits in the workbench preserve the draft.
  useEffect(() => {
    saveDraftMeta(meta);
  }, [meta]);

  const selectedSaved = sourceMode === 'saved' ? savedBuilds.find((b) => b.id === selectedBuildId) ?? null : null;
  const chosenBuild = sourceMode === 'saved' ? selectedSaved : pasteBuild;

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

  const updateMeta = useCallback(<K extends keyof MetaState>(key: K, value: MetaState[K]) => {
    setMeta((prev) => ({ ...prev, [key]: value }));
  }, []);

  const draft: SubmissionDraft = useMemo(() => ({ ...meta, build: chosenBuild }), [meta, chosenBuild]);
  const preflight = useMemo(() => validateSubmissionDraft(draft, data, index), [draft, data, index]);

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
    let id = fieldElementId(field, sourceMode);
    let el = typeof document !== 'undefined' ? document.getElementById(id) : null;
    if (!el && field === 'build') {
      el = document.getElementById(sourceMode === 'saved' ? 'submit-mode-saved' : 'submit-mode-paste');
    }
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      try { el.focus({ preventScroll: true }); } catch { el.focus(); }
    } else if (typeof document !== 'undefined') {
      const fallback = document.getElementById('submit-main');
      if (fallback) { fallback.scrollIntoView({ behavior: 'smooth', block: 'start' }); fallback.focus({ preventScroll: true }); }
    }
  }, [sourceMode]);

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
    const result = buildSubmissionPacket(draft, data, index, { now: new Date() });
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
    });
    const issueUrl = githubIssueUrl(ATLAS_REPO, `[Build submission] ${packet.content.title}`);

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
    setReviewUrlNotice('Review thread link saved to the receipt on this device.');
  };

  const copyReceipt = async () => {
    if (!submitted) return;
    const ok = await copyTextToClipboard(JSON.stringify(submitted.receipt, null, 2));
    setReceiptCopied(ok);
    setConfirmNotice(ok ? 'Receipt copied to clipboard.' : 'Clipboard is unavailable; the receipt stays listed on this device below.');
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
      plannerUrl: '',
      sourceUrl: '',
      experimental: false,
      declarationAccepted: false,
      licenseAccepted: false,
    }));
    setPreviewTab('public');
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
        <div className="page-wrap submit-wrap">
          <header className="submit-head">
            <div className="submit-head-main">
              <div className="eyebrow">Shared builds submission</div>
              <h1>{submitted.copied ? 'Packet copied — finish on GitHub' : 'Packet ready — finish on GitHub'}</h1>
              <p className="submit-lede">
                Submission <strong>“{submitted.packet.content.title}”</strong> is saved as a receipt on this device.
                The GitHub issue is the review thread and the packet JSON is the source of truth.
              </p>
            </div>
            <div className="submit-head-actions">
              <Link to="/" className="btn btn-sm"><ArrowLeft size={13} aria-hidden="true" /> Back to Saved builds</Link>
            </div>
          </header>

          <section className="submit-confirm" aria-labelledby="submit-confirm-title">
            <div className="submit-confirm-head">
              <div className="submit-confirm-icon" aria-hidden="true"><Send size={18} /></div>
              <div>
                <h2 id="submit-confirm-title">Finish the submission on GitHub</h2>
                <p className="submit-confirm-sub">
                  Packet ID <span className="mono">{submitted.packet.submissionId}</span> · {submitted.packet.content.credit}
                  {' · '}{SUBMISSION_LICENSE_LABEL} · receipt saved on this device
                </p>
              </div>
            </div>

            <ol className="submit-steps">
              <li><strong>Sign in to GitHub.</strong> The submission issue and review thread are public and need a GitHub account.</li>
              <li>Open the submission issue form, then paste the packet JSON into the <strong>Submission packet</strong> field. Use <em>Copy packet again</em> if the field is empty.</li>
              <li>Tick the declaration checkboxes in the GitHub form and select <strong>Submit new issue</strong>.</li>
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
              <p className="submit-hint">Paste the created issue URL after GitHub creates it (https://github.com/IrulanSB/siralim-atlas/issues/… only). Tracking stays on this device — approvals publish in Shared builds.</p>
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
              <Link to="/" className="btn btn-ghost"><ArrowLeft size={13} aria-hidden="true" /> Back to Saved builds</Link>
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
  const strategyCount = charLen(meta.strategy.trim());

  const ready = preflight.ok && !!chosenBuild;
  const blockerCount = preflight.blockers.length;

  return (
    <div className="submit-page">
      <div className="page-wrap submit-wrap">
        <header className="submit-head">
          <div className="submit-head-main">
            <div className="eyebrow">Shared builds</div>
            <h1>Submit a build</h1>
            <p className="submit-lede">
              Send a saved build or an Atlas share code/link/JSON for owner review on GitHub. Approved submissions publish in
              Shared builds under CC BY 4.0 with a public credit name. Nothing is published automatically.
            </p>
          </div>
          <div className="submit-head-actions">
            <Link to="/" className="btn btn-sm"><ArrowLeft size={13} aria-hidden="true" /> Back to Saved builds</Link>
            <a href={`https://github.com/${ATLAS_REPO}/issues`} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-ghost">
              <ExternalLink size={13} aria-hidden="true" /> Review issues
            </a>
          </div>
        </header>

        <form className="submit-layout" onSubmit={handleSubmit} noValidate>
          <main className="submit-main" id="submit-main" tabIndex={-1}>
            {/* Step 1 — build source */}
            <section className="submit-panel" aria-labelledby="submit-step1-title">
              <div className="submit-panel-head">
                <span className="submit-step" aria-hidden="true">1</span>
                <div>
                  <h2 id="submit-step1-title">Choose the build</h2>
                  <p className="submit-panel-note">Use a Saved build on this device, or load an Atlas share code, share link, or JSON export.</p>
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
                    rows={4}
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
                    <span className="submit-hint">Planner links are provenance only — paste those in the Planner link field in step 2.</span>
                  </div>
                </div>
              )}

              {chosenBuild ? (
                <div className="submit-build-preview" aria-label="Selected build summary">
                  <div className="submit-build-head">
                    <div className="submit-build-title-wrap">
                      <strong className="submit-build-name">{chosenBuild.name}</strong>
                      <div className="submit-build-meta">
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
                  {chosenSum.error > 0 || chosenFilled < 6 ? (
                    <div className="submit-build-alert is-bad" role="alert">
                      <XCircle size={15} aria-hidden="true" />
                      <div>
                        <strong>Not ready: {chosenSum.error > 0 ? `${chosenSum.error} legality error${chosenSum.error === 1 ? '' : 's'}` : 'party incomplete'}{chosenFilled < 6 ? ` · ${chosenFilled} of 6 creatures` : ''}.</strong>
                        <p>
                          {sourceMode === 'saved' && selectedSaved
                            ? 'Fix the build in the workbench, then return to this page. Draft metadata stays on this device.'
                            : 'Open a copy in the workbench and fix it there, then submit the fixed Saved build. Draft metadata stays on this device.'}
                        </p>
                        {chosenIssues.filter((i) => i.severity === 'error').length > 0 && (
                          <ul className="submit-issue-list is-error">
                            {chosenIssues.filter((i) => i.severity === 'error').slice(0, 6).map((issue) => <li key={issue.id}>{issue.message}</li>)}
                            {chosenIssues.filter((i) => i.severity === 'error').length > 6 && <li>…and {chosenIssues.filter((i) => i.severity === 'error').length - 6} more in the workbench Checks panel.</li>}
                          </ul>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="submit-build-alert is-ok">
                      <CheckCircle2 size={15} aria-hidden="true" />
                      <div>
                        <strong>Legal build — 0 errors{chosenSum.warning > 0 ? `, ${chosenSum.warning} warning${chosenSum.warning === 1 ? '' : 's'} (non-blocking)` : ''}.</strong>
                        <p>
                          {sourceMode === 'saved' && selectedSaved ? 'Editing in the workbench keeps the metadata draft on this device.' : 'Copies opened in the workbench are added to Saved builds.'}
                          {' '}Warnings are shared with the reviewer.
                        </p>
                      </div>
                    </div>
                  )}
                  {chosenSpecName == null && chosenBuild.specializationId == null && (
                    <p className="submit-hint"><Info size={12} aria-hidden="true" /> No specialization chosen — the build publishes as an any-specialization build.</p>
                  )}
                </div>
              ) : (
                <p className="submit-hint submit-build-none">
                  {sourceMode === 'saved' ? 'Choose a saved build to preview its party and legality.' : 'Paste an Atlas code, link, or JSON and select Load preview.'}
                </p>
              )}
            </section>

            {/* Step 2 — metadata */}
            <section className="submit-panel" aria-labelledby="submit-step2-title">
              <div className="submit-panel-head">
                <span className="submit-step" aria-hidden="true">2</span>
                <div>
                  <h2 id="submit-step2-title">Describe the build</h2>
                  <p className="submit-panel-note">Public fields only — never include private contact details. Plain text; the packet is posted publicly as the GitHub issue.</p>
                </div>
              </div>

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
                  <p className="submit-hint">Shown publicly as “Submitted by …”. 2–60 characters; remembered on this device.</p>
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
                  <p className="submit-hint">Whole number 1–600; leave blank if unstated.</p>
                  {showError('rd') && <div className="submit-field-error" role="alert">{preflight.fieldErrors.rd}</div>}
                </div>
              </div>

              <div className="submit-field" id="submit-tags" tabIndex={-1}>
                <div className="submit-label-row">
                  <span className="submit-label" id="submit-tags-label">Tags <span className="submit-optional">up to 4</span></span>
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
                  rows={3}
                  value={meta.summary}
                  maxLength={SUBMISSION_LIMITS.summaryMax}
                  placeholder="One or two sentences for the public build card."
                  onChange={(e) => updateMeta('summary', e.target.value)}
                  onBlur={() => touch('summary')}
                  aria-invalid={showError('summary') || undefined}
                />
                <p className="submit-hint">Public card summary, {SUBMISSION_LIMITS.summaryMin}–{SUBMISSION_LIMITS.summaryMax} characters. Plain text only.</p>
                {showError('summary') && <div className="submit-field-error" role="alert">{preflight.fieldErrors.summary}</div>}
              </div>

              <div className="submit-field">
                <div className="submit-label-row">
                  <label htmlFor="submit-strategy" className="submit-label">Strategy notes <span className="submit-req">required</span></label>
                  <span className={`submit-count${strategyCount > SUBMISSION_LIMITS.strategyMax ? ' is-over' : ''}`}>{strategyCount}/{SUBMISSION_LIMITS.strategyMax}</span>
                </div>
                <textarea
                  id="submit-strategy"
                  className="input"
                  rows={8}
                  value={meta.strategy}
                  maxLength={SUBMISSION_LIMITS.strategyMax}
                  placeholder="How the party works, opening setup, gearing priorities, key traits and relics, weaknesses or caveats."
                  onChange={(e) => updateMeta('strategy', e.target.value)}
                  onBlur={() => touch('strategy')}
                  aria-invalid={showError('strategy') || undefined}
                />
                <p className="submit-hint">{SUBMISSION_LIMITS.strategyMin}–{SUBMISSION_LIMITS.strategyMax} characters. Published as the build&apos;s strategy / setup notes and visible in full to the reviewer.</p>
                {showError('strategy') && <div className="submit-field-error" role="alert">{preflight.fieldErrors.strategy}</div>}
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
                  <p className="submit-hint">
                    Optional https://berated-bert.github.io/siralim-planner/… link only (https required; http:// links are rejected).
                    Stored as provenance only; Atlas does not decode Planner links for this submission.
                  </p>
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
                  <p className="submit-hint">
                    Optional public https:// link to the original post, video, or guide (https required; http:// links are rejected).
                  </p>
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

              <div className="submit-license-box">
                <div className="submit-license-head">
                  <ShieldCheck size={16} aria-hidden="true" />
                  <strong>Published under {SUBMISSION_LICENSE_LABEL}</strong>
                  <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer" className="submit-license-link">
                    License summary <ExternalLink size={11} aria-hidden="true" />
                  </a>
                </div>
                <p className="submit-license-copy">
                  Approved builds publish in Shared builds with the public credit name above under CC BY 4.0: credit is required, and
                  others may share and adapt the build and notes with attribution. Nothing is published until the owner approves it.
                </p>
                <label className="submit-check" htmlFor="submit-declaration">
                  <input
                    id="submit-declaration"
                    type="checkbox"
                    checked={meta.declarationAccepted}
                    onChange={(e) => { updateMeta('declarationAccepted', e.target.checked); touch('declaration'); }}
                    aria-invalid={showError('declaration') || undefined}
                  />
                  <span><strong>Declaration:</strong> this build is the submitter&apos;s original work, or permission to share it has been granted, and the credit name above is accurate.</span>
                </label>
                {showError('declaration') && <div className="submit-field-error" role="alert">{preflight.fieldErrors.declaration}</div>}
                <label className="submit-check" htmlFor="submit-license">
                  <input
                    id="submit-license"
                    type="checkbox"
                    checked={meta.licenseAccepted}
                    onChange={(e) => { updateMeta('licenseAccepted', e.target.checked); touch('license'); }}
                    aria-invalid={showError('license') || undefined}
                  />
                  <span><strong>CC BY 4.0 credit &amp; license permission:</strong> the build and notes may be published under CC BY 4.0 with the public credit name above (credit required).</span>
                </label>
                {showError('license') && <div className="submit-field-error" role="alert">{preflight.fieldErrors.license}</div>}
              </div>
            </section>

            {/* Step 3 — preview */}
            <section className="submit-panel" aria-labelledby="submit-preview-title">
              <div className="submit-panel-head submit-preview-head">
                <span className="submit-step" aria-hidden="true">3</span>
                <div>
                  <h2 id="submit-preview-title">Preview</h2>
                  <p className="submit-panel-note">Public card preview and the reviewer snapshot generated from the same packet.</p>
                </div>
                <div className="submit-preview-tabs" role="tablist" aria-label="Preview mode">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={previewTab === 'public'}
                    className={`chip${previewTab === 'public' ? ' is-active' : ''}`}
                    onClick={() => setPreviewTab('public')}
                  >
                    Public card
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={previewTab === 'reviewer'}
                    className={`chip${previewTab === 'reviewer' ? ' is-active' : ''}`}
                    onClick={() => setPreviewTab('reviewer')}
                  >
                    Reviewer view
                  </button>
                </div>
              </div>
              {previewTab === 'public'
                ? <PublicCardPreview meta={meta} build={chosenBuild} data={data} index={index} />
                : <ReviewerSnapshot meta={meta} build={chosenBuild} validation={preflight} data={data} index={index} />}
            </section>
          </main>

          {/* Checks rail */}
          <aside className="submit-rail" id="submit-rail" tabIndex={-1} aria-label="Submission checks">
            <div className="submit-rail-inner">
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
                    <p className="submit-rail-note">Clear each blocker before submitting. Selecting a blocker jumps to the field.</p>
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
                  <li className={chosenFilled === 6 ? 'is-ok' : 'is-bad'}>
                    {chosenFilled === 6 ? <Check size={12} aria-hidden="true" /> : <XCircle size={12} aria-hidden="true" />}
                    <span>{chosenFilled}/6 creatures in party</span>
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
                  <Info size={12} aria-hidden="true" /> Duplicate submissions cannot be checked here; the owner checks duplicates during GitHub review. No backend lookup runs.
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
                  <RailCheck ok={!!meta.strategy.trim() && !preflight.fieldErrors.strategy} label={`Strategy notes (${SUBMISSION_LIMITS.strategyMin}–${SUBMISSION_LIMITS.strategyMax})`} onJump={() => focusField('strategy')} />
                  <RailCheck ok={!preflight.fieldErrors.plannerUrl && !preflight.fieldErrors.sourceUrl} label="Provenance links valid" onJump={() => focusField(preflight.fieldErrors.plannerUrl ? 'plannerUrl' : 'sourceUrl')} />
                  <RailCheck ok={meta.declarationAccepted} label="Declaration confirmed" onJump={() => focusField('declaration')} />
                  <RailCheck ok={meta.licenseAccepted} label={`${SUBMISSION_LICENSE_LABEL} accepted`} onJump={() => focusField('license')} />
                </ul>
              </div>

              <button type="submit" className="btn btn-primary btn-lg btn-block submit-submit-btn" disabled={!ready} onClick={() => { if (!ready) setSubmitAttempted(true); }}>
                <Send size={14} aria-hidden="true" /> Copy packet &amp; open GitHub issue
              </button>
              <p className="submit-rail-note submit-rail-foot">
                Submitting builds the packet, saves a receipt on this device, copies the packet JSON, and opens the GitHub issue form
                in a new tab. A GitHub account is required to post the issue. Nothing publishes until owner review and approval.
              </p>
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
