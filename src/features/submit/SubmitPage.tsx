import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, Check, CheckCircle2, ChevronLeft, ChevronRight, Copy, ExternalLink, History, Info,
  ListChecks, RefreshCw, RotateCcw, Send, WifiOff,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuildActions, useBuilds } from '../../lib/store';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { CreatureSprite, StatusPill } from '../../components/ui';
import { GameIcon } from '../../components/GameIcon';
import { NoteField } from '../../components/NoteField';
import { Accordion } from '../../components/obsidian';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuTrigger,
} from '../../components/ContextMenu';
import { formatDateTime } from '../../lib/format';
import { collectBuildNoteFields, setItemNote, slotNoteKey } from '../../lib/itemNotes';
import {
  SUBMISSION_LIMITS, SUBMISSION_STAGES, SUBMISSION_TAGS, SUBMISSION_TAG_LABELS,
  addReceipt, approvedRevisionTargets, buildAtlasSubmissionRequest, buildSubmissionHash,
  clearDraftMetaForBuild, copyTextToClipboard, detectBuildRevisionTarget, diffSubmissionAgainstShared,
  emptySubmissionDraft, hydrateReceiptSnapshots, isSubmissionStage, isSubmissionTag, loadDraftMetaForBuild, loadReceipts,
  receiptFromAtlasSubmission, resolveRevisionTargetByRef, saveDraftMetaForBuild, sharedBuildsList, sharedPageUrl,
  validateSubmissionDraft,
  type RevisionTarget, type SharedBuildLike, type SubmissionBlocker, type SubmissionDiffRow, type SubmissionDraft,
  type SubmissionFieldKey, type SubmissionReceipt, type SubmissionTag, type SubmissionValidation,
} from '../../lib/submissions';
import {
  checkAtlasHealth, getIruApiConfig, invalidateAtlasPendingCache, type AtlasSubmissionDetail,
} from '../../lib/iruApi';
import {
  buildRevisionPayload, createSubmissionRevision, describeRevisionError, describeRevisionOpenState,
  getOwnSubmission, metaStateFromSubmissionSource, pickRevisionBase, pickStatusLabel, revisionStatusLabel,
  submitAtlasSubmissionAuthed,
  type OwnedRevision, type OwnedSubmissionDetailResponse,
} from '../../lib/revisionApi';
import { useAuthSession } from '../account/CloudSyncProvider';
import { computeSimulatedEvidence } from '../../lib/communityEvidence';
import { loadSimOptions } from '../../lib/sim/settings';
import { resolveDefaultSimOptions } from '../../lib/sim/defaults';
import { resolveInstabilityMetadata } from '../../lib/sim/instability';
import { describeScenario, resolveSimScenario } from '../../lib/sim/scenarios';
import type { Build, SharedBuildEvidence } from '../../lib/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { PartyLineup, buildPartyTiles } from '../home/PartyStrip';
import { EvidenceCharts } from '../home/EvidenceCharts';
import { TurnstileBox, type TurnstileStatus } from '../home/TurnstileBox';
import { ReceiptStatusChip, reviewerNoteSnippet } from '../home/SubmissionsPanel';
import { backendStatusLabel, humanizeVoteError, tagLabel } from '../home/communityHelpers';
import {
  SubmitBenchmarkContext, SubmitBenchmarkSummary, SubmitInstabilityScale, SubmitObjectiveBars, SubmitReadinessMeter,
} from './SubmitVisuals';
import './submit.css';

export type MetaState = Omit<SubmissionDraft, 'build'>;
export type SubmitStepId = 'describe' | 'preview' | 'submit';

export const SUBMIT_STEPS: readonly { id: SubmitStepId; label: string }[] = [
  { id: 'describe', label: 'Describe' },
  { id: 'preview', label: 'Preview' },
  { id: 'submit', label: 'Submit' },
] as const;

/** Five required Describe fields. */
export const REQUIRED_DESCRIBE_FIELDS = [
  { key: 'title', label: 'Title' },
  { key: 'credit', label: 'Credit' },
  { key: 'era', label: 'Era' },
  { key: 'summary', label: 'Short summary' },
  { key: 'strategy', label: 'Strategy & game plan' },
] as const;

/** Collapsed "More detail (optional)" fields. */
export const MORE_DETAIL_FIELDS = [
  { key: 'turnOrder', label: 'Turn order' },
  { key: 'macros', label: 'Macros' },
  { key: 'statPriorities', label: 'Stat priorities' },
  { key: 'realmDepth', label: 'Realm depth' },
  { key: 'tags', label: 'Tags' },
] as const;

/** Element ids used to jump from checks/blockers to Describe fields. */
export const SUBMIT_FIELD_IDS: Partial<Record<SubmissionFieldKey | 'realmDepth' | 'era', string>> = {
  build: 'submit-build-summary',
  title: 'submit-title',
  credit: 'submit-credit',
  stage: 'submit-era',
  era: 'submit-era',
  summary: 'submit-summary',
  strategy: 'submit-strategy',
  turnOrder: 'submit-turn-order',
  macros: 'submit-macros',
  statPriorities: 'submit-stat-priorities',
  rd: 'submit-realm-depth',
  realmDepth: 'submit-realm-depth',
  tags: 'submit-tags',
  commentary: 'submit-strategy',
};

const MORE_DETAIL_KEYS: readonly SubmissionFieldKey[] = ['turnOrder', 'macros', 'statPriorities', 'rd', 'tags'];

export function emptyMetaState(): MetaState {
  const { build: _build, ...rest } = emptySubmissionDraft();
  return rest;
}

/** Prefills blank fields from a published revision when starting a revision. */
export function prefillMetaFromTarget(meta: MetaState, target: RevisionTarget): MetaState {
  const sb = target.sharedBuild;
  const next: MetaState = { ...meta };
  if (!next.title.trim() || next.title.trim() === '') next.title = String(sb.name ?? '').slice(0, SUBMISSION_LIMITS.titleMax);
  if (!next.credit.trim()) next.credit = String(sb.credit || sb.author || '').slice(0, SUBMISSION_LIMITS.creditMax);
  if (!next.stage && isSubmissionStage(sb.stage)) next.stage = sb.stage;
  if (!next.summary.trim()) next.summary = String(sb.description ?? '').slice(0, SUBMISSION_LIMITS.summaryMax);
  if (!next.strategy.trim()) next.strategy = String(sb.setup ?? '').slice(0, SUBMISSION_LIMITS.strategyMax);
  if (!next.turnOrder.trim()) next.turnOrder = String(sb.turnOrder ?? '').slice(0, SUBMISSION_LIMITS.turnOrderMax);
  if (!next.macros.trim()) next.macros = String(sb.macros ?? '').slice(0, SUBMISSION_LIMITS.macrosMax);
  if (!next.statPriorities.trim()) next.statPriorities = String(sb.statPriorities ?? '').slice(0, SUBMISSION_LIMITS.statPrioritiesMax);
  if (!next.rd.trim() && typeof sb.rd === 'number' && Number.isFinite(sb.rd)) next.rd = String(sb.rd);
  if (next.tags.length === 0 && Array.isArray(sb.tags)) {
    next.tags = sb.tags.filter(isSubmissionTag).slice(0, SUBMISSION_LIMITS.tagsMax);
  }
  return next;
}

/** Per-build initial draft state; blank revision drafts prefill from the published revision. */
export function initialSubmitMeta(
  build: Build,
  receipts: readonly SubmissionReceipt[],
  shared: readonly SharedBuildLike[],
): MetaState {
  const base = emptyMetaState();
  const loaded = loadDraftMetaForBuild(build.id);
  const hasDraft = Object.keys(loaded).length > 0;
  const savedNotes = (build.notes ?? '').replace(/\r\n?/g, '\n');
  const meta: MetaState = {
    ...base,
    ...loaded,
    title: (loaded.title && loaded.title.trim()) ? loaded.title : build.name.trim().slice(0, SUBMISSION_LIMITS.titleMax),
    // Build notes are the canonical source of strategy/notes; fall back to legacy draft meta.
    strategy: savedNotes.trim() ? savedNotes.slice(0, Math.max(SUBMISSION_LIMITS.strategyMax, SUBMISSION_LIMITS.notesMax)) : (loaded.strategy ?? base.strategy),
    tags: loaded.tags ?? base.tags,
    slotNotes: loaded.slotNotes ?? base.slotNotes,
    contentWarnings: loaded.contentWarnings ?? base.contentWarnings,
  };
  const target = detectBuildRevisionTarget(build, receipts, shared);
  if (target && !hasDraft) {
    const seed: MetaState = { ...meta, title: meta.title === build.name.trim().slice(0, SUBMISSION_LIMITS.titleMax) ? '' : meta.title };
    return prefillMetaFromTarget(seed, target);
  }
  return meta;
}

/** Human-friendly error copy for a failed backend submit (never echoes server internals blindly). */
export function describeSubmitError(res: { error: string; reasonCode?: string; status?: number; disabled?: boolean }): string {
  if (res.disabled) return 'Submissions are offline — the review backend is not configured.';
  const code = (res.reasonCode || res.error || '').trim().toLowerCase();
  switch (code) {
    case 'network_error':
      return 'Network unavailable — check your connection and retry.';
    case 'rate_limited':
      return 'Too many requests — wait a moment and retry.';
    case 'invalid_session':
    case 'unauthorized':
    case 'not_signed_in':
      return 'Your session expired — sign in again to submit. Your draft stays on this device.';
    case 'account_disabled':
      return 'This account is disabled — sign in with an active account or submit as a guest.';
    case 'open_revision_exists':
      return 'A revision is already awaiting review for this submission.';
    case 'turnstile_required':
      return 'Verification is required — retry.';
    case 'turnstile_failed':
      return 'Verification failed — retry.';
    case 'turnstile_unavailable':
      return 'Verification is temporarily unavailable — retry in a moment.';
    case 'database_unavailable':
    case 'upstream_unavailable':
      return 'Submissions are temporarily unavailable — retry in a moment.';
    case 'duplicate':
    case 'duplicate_build':
    case 'duplicate_submission':
      return 'An identical submission is already approved or in review.';
    case 'content_rejected':
    case 'content_policy':
      return 'Submission was not accepted because it did not pass content checks — review your title, credit, summary, strategy, tags and build/slot notes, then retry. Nothing was saved.';
    case 'validation_failed':
    case 'invalid_submission':
    case 'invalid_request':
      if (/rule|legality|blocker|warning|invalid build|build invalid/i.test(res.error)) {
        return 'The server rejected this build on a rule check — edit the build or retry.';
      }
      return 'Some fields need attention — check Describe and retry.';
    case 'rule_violation':
    case 'rule_error':
    case 'legality_error':
    case 'build_invalid':
    case 'build_blocked':
      return 'The server rejected this build on a rule check — edit the build or retry.';
    default: {
      const raw = res.error.trim();
      if (raw && !/^http_\d+$/.test(raw) && raw !== 'invalid_response') {
        return `Could not submit (${res.reasonCode ? humanizeVoteError(res.reasonCode) : raw}).`;
      }
      return 'Could not submit — retry in a moment.';
    }
  }
}

export interface TurnstileState {
  token: string | null;
  reset: number;
}

export function isFreshTurnstileToken(token: string | null | undefined): token is string {
  return typeof token === 'string' && token.trim().length > 0;
}

/** New submissions need a Turnstile token when a site key is configured; revisions never do. */
export function freshTurnstileRequired(siteKey: string | null | undefined, isRevisionMode: boolean): boolean {
  return !isRevisionMode && typeof siteKey === 'string' && siteKey.trim().length > 0;
}

/** Every new-submission attempt spends the single-use token, so always clear it and request a fresh one. */
export function nextTurnstileState(state: TurnstileState): TurnstileState {
  return { token: null, reset: state.reset + 1 };
}

/** Pure failure mapping for a new-submission submit: error copy + fresh Turnstile token state. */
export function resolveSubmitFailure(
  failure: { error: string; reasonCode?: string; status?: number; disabled?: boolean },
  state: TurnstileState,
): { error: string; turnstile: TurnstileState } {
  return { error: describeSubmitError(failure), turnstile: nextTurnstileState(state) };
}

/** Primary Submit button gate: disabled while a required fresh Turnstile token is missing. */
export function canSendSubmit(args: {
  siteKey?: string | null;
  isRevisionMode?: boolean;
  token?: string | null;
}): boolean {
  if (!freshTurnstileRequired(args.siteKey, args.isRevisionMode === true)) return true;
  return isFreshTurnstileToken(args.token);
}

/** Token sent with the submit request; refuses to send an empty token when Turnstile is active. */
export function submitTurnstileToken(args: {
  siteKey?: string | null;
  isRevisionMode?: boolean;
  token?: string | null;
}): { ok: true; token: string | undefined } | { ok: false } {
  if (args.isRevisionMode === true) return { ok: true, token: undefined };
  if (isFreshTurnstileToken(args.token)) return { ok: true, token: args.token };
  if (freshTurnstileRequired(args.siteKey, false)) return { ok: false };
  return { ok: true, token: undefined };
}

/** Error-banner Retry policy: never resubmit with a missing/spent Turnstile token. */
export function planSubmitRetry(args: {
  siteKey?: string | null;
  isRevisionMode?: boolean;
  token?: string | null;
  canAttempt: boolean;
  submitting?: boolean;
}): { action: 'none' | 'submit' | 'reset-turnstile' } {
  if (args.submitting || !args.canAttempt) return { action: 'none' };
  if (freshTurnstileRequired(args.siteKey, args.isRevisionMode === true) && !isFreshTurnstileToken(args.token)) {
    return { action: 'reset-turnstile' };
  }
  return { action: 'submit' };
}

export interface SubmitCheckRow {
  id: 'roster' | 'spec' | 'legal' | 'duplicate' | 'evidence';
  label: string;
  state: 'ok' | 'warn' | 'bad';
  detail: string;
}

export interface SubmitGate {
  /** Form requirements met and a canonical build exists; advisory build blockers/warnings never gate submission. */
  canSubmit: boolean;
  /** Blockers that still require a form fix before submitting (required fields, content policy, packet size). */
  requiredBlockers: SubmissionBlocker[];
  /** Build-side blockers (legality, duplicates, empty slots) shown to the reviewer. */
  advisoryBlockers: SubmissionBlocker[];
}

/** Splits preflight blockers into form requirements vs reviewer-visible advisory build findings. */
export function submitGate(validation: SubmissionValidation): SubmitGate {
  const requiredBlockers = validation.blockers.filter((blocker) => blocker.advisory !== true);
  const advisoryBlockers = validation.blockers.filter((blocker) => blocker.advisory === true);
  return {
    canSubmit: validation.submittable && !!validation.canonicalBuild && requiredBlockers.length === 0,
    requiredBlockers,
    advisoryBlockers,
  };
}

export function submitCheckRows(args: {
  validation: SubmissionValidation;
  build: Build;
  specName: string | null;
  evidence: SharedBuildEvidence | null;
}): SubmitCheckRow[] {
  const { validation, build, specName, evidence } = args;
  const filled = build.party.filter((slot) => !!slot.creatureId).length;
  const duplicate = validation.blockers.find((b) => b.id === 'duplicate-approved' || b.id === 'duplicate-in-review');
  const legalErrors = validation.errorCount;
  return [
    {
      id: 'roster',
      label: 'Roster',
      state: filled === 0 ? 'bad' : filled === 6 ? 'ok' : 'warn',
      detail: filled === 0 ? 'No creatures' : `${filled}/6 creatures${filled < 6 ? ' · partial allowed' : ''}`,
    },
    {
      id: 'spec',
      label: 'Spec',
      state: 'ok',
      detail: specName ?? 'Any specialization',
    },
    {
      id: 'legal',
      label: 'Legal',
      state: legalErrors > 0 ? 'bad' : 'ok',
      detail: legalErrors > 0
        ? `${legalErrors} error${legalErrors === 1 ? '' : 's'}`
        : `0 errors${validation.warningCount > 0 ? ` · ${validation.warningCount} warning${validation.warningCount === 1 ? '' : 's'}` : ''}`,
    },
    {
      id: 'duplicate',
      label: 'Duplicate',
      state: duplicate ? 'bad' : 'ok',
      detail: duplicate ? 'Duplicate found — reviewer decides' : 'No duplicate found',
    },
    {
      id: 'evidence',
      label: 'Evidence',
      state: evidence ? 'ok' : 'warn',
      detail: evidence ? `Simulated · score ${evidence.score != null ? Math.round(evidence.score) : '—'}` : 'Not available yet',
    },
  ];
}

function charLen(s: string): number {
  return Array.from(s).length;
}

function fieldText(value: unknown): string {
  return typeof value === 'string' ? value.replace(/\r\n?/g, '\n').trim() : '';
}

function partySummary(build: Build, index: ReturnType<typeof useAppData>['index']): string {
  const names = build.party
    .map((slot) => (slot.creatureId ? index.creatureById.get(slot.creatureId)?.name ?? slot.creatureId : null))
    .filter((name): name is string => !!name);
  return names.length > 0 ? names.join(', ') : 'No creatures';
}

// ---------------------------------------------------------------------------
// Page entry
// ---------------------------------------------------------------------------

export function SubmitPage() {
  const { id } = useParams<{ id?: string }>();
  const { builds } = useBuilds();
  const buildId = (id ?? '').trim();
  if (!buildId) return <SubmitPageMissing />;
  const build = builds.find((b) => b.id === buildId) ?? null;
  if (!build) return <SubmitPageMissing />;
  return <SubmitPageInner key={build.id} build={build} />;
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
                Build not on this device. Open a saved build and choose Submit build… from its row menu.
              </p>
            </div>
          </div>
          <div>
            <Link to="/builds" className="btn btn-sm btn-primary">
              <ArrowLeft size={13} aria-hidden="true" /> Back to Builds
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}

interface SubmittedState {
  submission: AtlasSubmissionDetail;
  receipt: SubmissionReceipt;
  meta: MetaState;
  selectedTarget: RevisionTarget | null;
}

function SubmitPageInner({ build }: { build: Build }) {
  const { data, index } = useAppData();
  const navigate = useNavigate();
  const receiptMenu = useContextMenu();
  const { updateBuild: updateSavedBuild, patchBuild: patchSavedBuild } = useBuildActions();
  const [searchParams] = useSearchParams();
  const reviseParam = (searchParams.get('revise') ?? '').trim();
  const revisionSubmissionId = (searchParams.get('revision') ?? '').trim() || null;
  const isRevisionMode = !!revisionSubmissionId;
  const session = useAuthSession();

  const initialReceipts = useMemo(() => loadReceipts(), []);
  const [receipts, setReceipts] = useState<SubmissionReceipt[]>(initialReceipts);
  useEffect(() => {
    let alive = true;
    void hydrateReceiptSnapshots().then(() => {
      if (alive) setReceipts(loadReceipts());
    });
    return () => { alive = false; };
  }, []);
  const sharedBuilds = useMemo(() => sharedBuildsList(data), [data]);
  const [meta, setMeta] = useState<MetaState>(() => {
    const initial = initialSubmitMeta(build, initialReceipts, sharedBuilds);
    if (!reviseParam) return initial;
    const target = resolveRevisionTargetByRef(
      initialReceipts.find((r) => r.id === reviseParam)?.supersedes
        ?? initialReceipts.find((r) => r.id === reviseParam)?.slug
        ?? reviseParam,
      sharedBuilds,
      initialReceipts,
    ) ?? detectBuildRevisionTarget(build, initialReceipts, sharedBuilds);
    return target ? prefillMetaFromTarget(initial, target) : initial;
  });
  const [stepIndex, setStepIndex] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  const [touched, setTouched] = useState<Partial<Record<SubmissionFieldKey, boolean>>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [submitted, setSubmitted] = useState<SubmittedState | null>(null);
  const [apiBase, setApiBase] = useState<string | null>(null);
  const [siteKey, setSiteKey] = useState('');
  const [turnstileRequired, setTurnstileRequired] = useState(false);
  const [configRetry, setConfigRetry] = useState(0);
  const [healthNote, setHealthNote] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [turnstileStatus, setTurnstileStatus] = useState<TurnstileStatus>('idle');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [confirmNotice, setConfirmNotice] = useState<string | null>(null);
  const [ownedDetail, setOwnedDetail] = useState<OwnedSubmissionDetailResponse | null>(null);
  const [ownedLoading, setOwnedLoading] = useState(false);
  const [ownedError, setOwnedError] = useState<string | null>(null);
  const [ownedNonce, setOwnedNonce] = useState(0);
  const [revisionSubmitted, setRevisionSubmitted] = useState<{ revision: OwnedRevision; title: string } | null>(null);
  const ownedSeededRef = useRef(false);
  const aliveRef = useRef(true);
  const turnstileTokenRef = useRef<string | null>(null);
  const turnstileResetRef = useRef(0);
  const applyTurnstileState = useCallback((next: TurnstileState) => {
    turnstileTokenRef.current = next.token;
    turnstileResetRef.current = next.reset;
    setTurnstileToken(next.token);
    setTurnstileReset(next.reset);
  }, []);
  const applyTurnstileToken = useCallback((token: string | null) => {
    turnstileTokenRef.current = token;
    setTurnstileToken(token);
  }, []);
  const resetTurnstile = useCallback(() => {
    applyTurnstileState(nextTurnstileState({ token: turnstileTokenRef.current, reset: turnstileResetRef.current }));
  }, [applyTurnstileState]);

  const detectedTarget = useMemo(
    () => detectBuildRevisionTarget(build, receipts, sharedBuilds),
    [build, receipts, sharedBuilds],
  );
  const revisionTargets = useMemo(
    () => approvedRevisionTargets(sharedBuilds, receipts),
    [sharedBuilds, receipts],
  );
  const [supersedesRef, setSupersedesRef] = useState<string>(() => {
    const direct = reviseParam
      ? resolveRevisionTargetByRef(reviseParam, sharedBuilds, initialReceipts)
        ?? resolveRevisionTargetByRef(initialReceipts.find((r) => r.id === reviseParam)?.slug ?? '', sharedBuilds, initialReceipts)
      : null;
    return direct?.ref ?? detectBuildRevisionTarget(build, initialReceipts, sharedBuilds)?.ref ?? '';
  });
  const [supersedesTouched, setSupersedesTouched] = useState(false);

  // Auto-fill Supersedes when an approved receipt appears on this build (unless the user chose).
  useEffect(() => {
    if (!supersedesTouched && detectedTarget && supersedesRef !== detectedTarget.ref) {
      setSupersedesRef(detectedTarget.ref);
    }
  }, [detectedTarget, supersedesTouched, supersedesRef]);

  useEffect(() => {
    aliveRef.current = true;
    return () => { aliveRef.current = false; };
  }, []);

  // Resolve backend config (+ optional Turnstile site key from config or /health).
  useEffect(() => {
    let cancelled = false;
    setApiBase(null);
    getIruApiConfig({ force: configRetry > 0 })
      .then((cfg) => {
        if (cancelled) return;
        setApiBase(cfg.apiBaseUrl);
        setSiteKey(cfg.turnstileSiteKey || '');
      })
      .catch(() => { if (!cancelled) { setApiBase(''); setSiteKey(''); } });
    return () => { cancelled = true; };
  }, [configRetry]);

  useEffect(() => {
    if (!apiBase) return;
    let cancelled = false;
    checkAtlasHealth({ apiBaseUrl: apiBase })
      .then((health) => {
        if (cancelled) return;
        if (health.ok) {
          setHealthNote(null);
          if (typeof health.turnstileRequired === 'boolean') setTurnstileRequired(health.turnstileRequired);
          if (health.turnstileSiteKey) setSiteKey((cur) => cur || health.turnstileSiteKey!);
        } else {
          setHealthNote('Health check failed — you can still try submitting.');
        }
      })
      .catch(() => { if (!cancelled) setHealthNote('Health check failed — you can still try submitting.'); });
    return () => { cancelled = true; };
  }, [apiBase, configRetry]);

  // Persist this build's draft independently (keyed by build id).
  useEffect(() => {
    saveDraftMetaForBuild(build.id, meta);
  }, [build.id, meta]);

  // Revision mode (?revision=<submissionId>): load the owned submission for open-revision state.
  useEffect(() => {
    if (!isRevisionMode || !revisionSubmissionId || !apiBase) {
      setOwnedLoading(false);
      return undefined;
    }
    let cancelled = false;
    setOwnedLoading(true);
    setOwnedError(null);
    getOwnSubmission(revisionSubmissionId, { apiBaseUrl: apiBase })
      .then((res) => {
        if (cancelled) return;
        setOwnedLoading(false);
        if (!res.ok) {
          if (res.sessionExpired) {
            setOwnedError('Your session expired — sign in again from Profile to load this submission.');
          } else {
            setOwnedError(describeRevisionError(res, 'load'));
          }
          return;
        }
        setOwnedDetail(res.data);
        setOwnedError(null);
        // Direct URL visit with no saved draft: seed Describe fields from the submission base.
        if (!ownedSeededRef.current && Object.keys(loadDraftMetaForBuild(build.id)).length === 0) {
          const base = pickRevisionBase(res.data);
          if (base.build) {
            const seeded = metaStateFromSubmissionSource(base.source);
            saveDraftMetaForBuild(build.id, seeded);
            patchSavedBuild(build.id, { notes: seeded.strategy }, { coalesceKey: 'submission-edit-seed' });
            setMeta(seeded);
          }
        }
        ownedSeededRef.current = true;
      })
      .catch(() => {
        if (cancelled) return;
        setOwnedLoading(false);
        setOwnedError('Could not load this submission. Check your connection and retry.');
      });
    return () => { cancelled = true; };
  }, [isRevisionMode, revisionSubmissionId, apiBase, ownedNonce, build.id, patchSavedBuild]);

  const revisionOpenState = useMemo(() => describeRevisionOpenState(ownedDetail), [ownedDetail]);
  const revisionBlocked = isRevisionMode && (!ownedDetail || !revisionOpenState.canSubmitRevision);

  // Two-way sync: Build notes ↔ Submit Strategy & game plan. Typing here writes to the
  // build store (so the Sheet's Build notes box updates); edits made in the Sheet update here.
  const prevBuildNotesRef = useRef(build.notes);
  const initialStrategyPushedRef = useRef(false);
  useEffect(() => {
    if (!initialStrategyPushedRef.current) {
      initialStrategyPushedRef.current = true;
      const trimmedNotes = (build.notes ?? '').trim();
      if (!trimmedNotes && meta.strategy.trim()) {
        patchSavedBuild(build.id, { notes: meta.strategy }, { coalesceKey: 'submit-strategy' });
      }
      return;
    }
    if (prevBuildNotesRef.current === build.notes) return;
    prevBuildNotesRef.current = build.notes;
    setMeta((prev) => (prev.strategy === build.notes ? prev : { ...prev, strategy: build.notes }));
  }, [build.notes, build.id, meta.strategy, patchSavedBuild]);

  // Migrate legacy slot-notes draft overlays into the build's shared item notes (no overlay-only path).
  const legacySlotNotes = meta.slotNotes;
  useEffect(() => {
    const hasLegacy = Array.isArray(legacySlotNotes)
      && legacySlotNotes.some((entry) => typeof entry === 'string' && entry.trim() !== '');
    if (!hasLegacy) return;
    updateSavedBuild(build.id, (b) => {
      let next = b;
      legacySlotNotes.forEach((entry, i) => {
        if (typeof entry === 'string' && entry.trim()) next = setItemNote(next, slotNoteKey('slot', i), entry);
      });
      return next;
    }, { coalesceKey: 'submit-legacy-notes' });
    setMeta((prev) => ({ ...prev, slotNotes: [] }));
  }, [build.id, legacySlotNotes, updateSavedBuild]);

  const updateStrategy = useCallback((value: string) => {
    setMeta((prev) => ({ ...prev, strategy: value }));
    prevBuildNotesRef.current = value;
    patchSavedBuild(build.id, { notes: value }, { coalesceKey: 'submit-strategy' });
  }, [build.id, patchSavedBuild]);

  const updateItemNote = useCallback((key: string, value: string) => {
    updateSavedBuild(build.id, (b) => setItemNote(b, key, value), { coalesceKey: `submit-note-${key}` });
  }, [build.id, updateSavedBuild]);

  const itemNoteFields = useMemo(() => collectBuildNoteFields(build, index, data), [build, index, data]);

  const updateMeta = useCallback(<K extends keyof MetaState>(key: K, value: MetaState[K]) => {
    setMeta((prev) => ({ ...prev, [key]: value }));
  }, []);

  const selectedTarget = useMemo(
    () => resolveRevisionTargetByRef(supersedesRef, sharedBuilds, receipts),
    [supersedesRef, sharedBuilds, receipts],
  );
  const nextRevisionNumber = selectedTarget ? selectedTarget.nextRevision : null;

  const draft: SubmissionDraft = useMemo(() => ({ ...meta, build }), [meta, build]);
  const preflight = useMemo(
    () => validateSubmissionDraft(draft, data, index, { receipts }),
    [draft, data, index, receipts],
  );
  const gate = useMemo(() => submitGate(preflight), [preflight]);
  const ready = preflight.ok;
  const submittable = gate.canSubmit;
  const tokenRequiredForSubmit = freshTurnstileRequired(siteKey, isRevisionMode);
  const submitTokenReady = canSendSubmit({ siteKey, isRevisionMode, token: turnstileToken });
  const blockerCount = preflight.blockers.length;
  const requiredBlockers = gate.requiredBlockers;
  const duplicateBlocker = preflight.blockers.find(
    (b) => b.id === 'duplicate-approved' || b.id === 'duplicate-in-review',
  );
  const chosenSpec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const chosenSpecName = chosenSpec?.name ?? null;
  const filledCreatures = build.party.filter((slot) => !!slot.creatureId).length;
  const buildIssues = useMemo(() => validateBuild(build, data, index), [build, data, index]);
  const buildSum = summarizeIssues(buildIssues);
  const warnings = preflight.buildIssues.filter((issue) => issue.severity === 'warning');

  // Live Simulated evidence is derived from the saved build only (not re-run on metadata typing).
  // Notes live on the build itself (inline itemNotes + build.notes), so no overlay-only copy is used.
  const previewBuild = build;
  const evidence = useMemo(() => computeSimulatedEvidence(data, previewBuild, { index }), [data, previewBuild, index]);
  const checkRows = useMemo(
    () => submitCheckRows({ validation: preflight, build, specName: chosenSpecName, evidence }),
    [preflight, build, chosenSpecName, evidence],
  );

  // Saved Numbers settings (real default scenario + Realm Instability) shown as context; the
  // Simulated evidence itself always runs the fixed default benchmarks above.
  const savedSimOptions = useMemo(() => loadSimOptions(), []);
  const numbersScenario = useMemo(() => {
    try {
      const resolvedInput = resolveDefaultSimOptions(savedSimOptions, build, data);
      return describeScenario(resolveSimScenario(resolvedInput, data, index));
    } catch {
      return null;
    }
  }, [savedSimOptions, build, data, index]);
  const instabilityInfo = useMemo(() => {
    const meta = resolveInstabilityMetadata(savedSimOptions.instability ?? 0);
    return { level: meta.level, statusLabel: meta.statusLabel, summary: meta.summary };
  }, [savedSimOptions]);
  const requiredDone = useMemo(() => REQUIRED_DESCRIBE_FIELDS.filter((f) => {
    if (f.key === 'title') return !!meta.title.trim();
    if (f.key === 'credit') return !!meta.credit.trim();
    if (f.key === 'era') return isSubmissionStage(meta.stage);
    if (f.key === 'summary') return !!meta.summary.trim();
    return !!meta.strategy.trim();
  }).length, [meta.title, meta.credit, meta.stage, meta.summary, meta.strategy]);

  const changedDiffRows = useMemo<SubmissionDiffRow[]>(() => {
    if (!selectedTarget) return [];
    const rows = diffSubmissionAgainstShared({
      title: meta.title,
      credit: meta.credit,
      stage: meta.stage,
      rd: meta.rd,
      tags: meta.tags,
      summary: meta.summary,
      strategy: meta.strategy,
      turnOrder: meta.turnOrder,
      macros: meta.macros,
      statPriorities: meta.statPriorities,
    }, build, selectedTarget.sharedBuild, index);
    return rows.filter((row) => row.changed);
  }, [selectedTarget, meta, build, index]);

  const moreFilled = useMemo(() => {
    let n = 0;
    if (fieldText(meta.turnOrder)) n += 1;
    if (fieldText(meta.macros)) n += 1;
    if (fieldText(meta.statPriorities)) n += 1;
    if (meta.rd.trim()) n += 1;
    if (meta.tags.length > 0) n += 1;
    return n;
  }, [meta.turnOrder, meta.macros, meta.statPriorities, meta.rd, meta.tags]);

  // Existing status banners: latest non-approved receipt note etc.
  const latestReceiptForBuild = useMemo(
    () => receipts.filter((r) => r.buildId === build.id).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))[0] ?? null,
    [receipts, build.id],
  );
  const approvedForBuild = detectedTarget;
  const priorNeedsChanges = latestReceiptForBuild && !approvedForBuild && (latestReceiptForBuild.status === 'needs-changes' || latestReceiptForBuild.status === 'declined')
    ? latestReceiptForBuild
    : null;

  const touch = (field: SubmissionFieldKey) => setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
  const showError = (field: SubmissionFieldKey) => (touched[field] || submitAttempted) && !!preflight.fieldErrors[field];

  const focusField = useCallback((field: SubmissionFieldKey) => {
    setTouched((prev) => (prev[field] ? prev : { ...prev, [field]: true }));
    setStepIndex((cur) => (cur === 0 ? cur : 0));
    const needsMore = MORE_DETAIL_KEYS.includes(field);
    if (needsMore) setMoreOpen(true);
    const jump = () => {
      const domId = SUBMIT_FIELD_IDS[field] ?? `submit-${String(field)}`;
      const el = typeof document !== 'undefined' ? document.getElementById(domId) ?? document.getElementById('submit-build-summary') : null;
      if (!el) return;
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      try { el.focus({ preventScroll: true }); } catch { el.focus(); }
    };
    if (typeof window !== 'undefined') window.setTimeout(jump, needsMore ? 60 : 0);
  }, []);

  const toggleTag = (tag: SubmissionTag) => {
    touch('tags');
    setMeta((prev) => {
      const has = prev.tags.includes(tag);
      if (has) return { ...prev, tags: prev.tags.filter((t) => t !== tag) };
      if (prev.tags.length >= SUBMISSION_LIMITS.tagsMax) return prev;
      return { ...prev, tags: [...prev.tags, tag] };
    });
  };

  const chooseRevisionTarget = (targetRef: string) => {
    setSupersedesTouched(true);
    setSupersedesRef(targetRef);
    setSubmitError(null);
    const target = resolveRevisionTargetByRef(targetRef, sharedBuilds, receipts);
    if (target) {
      setMeta((prev) => {
        const autoTitle = prev.title.trim() === '' || prev.title.trim() === build.name.trim();
        return prefillMetaFromTarget({ ...prev, title: autoTitle ? '' : prev.title }, target);
      });
    }
  };

  const clearSupersedes = () => {
    setSupersedesTouched(true);
    setSupersedesRef('');
    setSubmitError(null);
  };

  const goToStep = (indexTarget: number) => {
    const clamped = Math.max(0, Math.min(SUBMIT_STEPS.length - 1, indexTarget));
    setStepIndex(clamped);
    if (typeof document !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSubmit = async () => {
    if (submitting) return;
    setSubmitAttempted(true);
    setSubmitError(null);
    setConfirmNotice(null);
    const fresh = validateSubmissionDraft(draft, data, index, { receipts });
    const freshGate = submitGate(fresh);
    if (!freshGate.canSubmit || !fresh.canonicalBuild) {
      const firstField = freshGate.requiredBlockers[0]?.field ?? 'build';
      focusField(firstField);
      return;
    }
    if (!apiBase) {
      setSubmitError('Submissions are offline — the review backend is not configured.');
      return;
    }
    if (isRevisionMode) {
      if (!revisionSubmissionId) return;
      if (!ownedDetail) {
        setSubmitError(ownedLoading ? 'Still loading this submission — retry in a moment.' : 'This submission could not be loaded. Retry from My submissions.');
        return;
      }
      const freshOpen = describeRevisionOpenState(ownedDetail);
      if (!freshOpen.canSubmitRevision) {
        setSubmitError(freshOpen.reason ?? 'A revision is already awaiting review for this submission.');
        return;
      }
      // Revisions are authenticated edits and do not require Turnstile.
      const { payload, sizeError } = buildRevisionPayload({
        meta,
        build: fresh.canonicalBuild,
        evidence,
      });
      if (sizeError) {
        setSubmitError(sizeError);
        return;
      }
      setSubmitting(true);
      try {
        const res = await createSubmissionRevision(revisionSubmissionId, {
          build: payload.build,
          title: payload.title,
          credit: payload.credit,
          era: payload.era,
          summary: payload.summary,
          strategy: payload.strategy,
          tags: payload.tags,
          extras: payload.extras,
          ...(payload.evidence !== undefined ? { evidence: payload.evidence } : {}),
          turnstileToken: payload.turnstileToken,
        }, { apiBaseUrl: apiBase });
        if (!aliveRef.current) return;
        if (!res.ok) {
          setSubmitError(describeRevisionError(res));
          if (res.error === 'open_revision_exists' || res.error === 'revision_conflict') {
            setOwnedNonce((n) => n + 1);
          }
          return;
        }
        setRevisionSubmitted({ revision: res.data.revision, title: payload.title || build.name });
        // Refresh the submission detail so an immediate revisit shows the open revision lock.
        setOwnedNonce((n) => n + 1);
        if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
      } catch {
        if (aliveRef.current) setSubmitError('Network unavailable — check your connection and retry.');
      } finally {
        if (aliveRef.current) setSubmitting(false);
      }
      return;
    }
    const tokenResult = submitTurnstileToken({ siteKey, isRevisionMode: false, token: turnstileTokenRef.current });
    if (!tokenResult.ok) {
      setSubmitError('Verification is not ready — wait for the check above, then retry.');
      resetTurnstile();
      return;
    }
    const request = buildAtlasSubmissionRequest(meta, fresh.canonicalBuild, { supersedes: selectedTarget?.ref ?? null });
    setSubmitting(true);
    try {
      const res = await submitAtlasSubmissionAuthed({
        build: request.build,
        meta: request.meta,
        turnstileToken: tokenResult.token,
        supersedes: selectedTarget?.ref ?? null,
      }, { apiBaseUrl: apiBase });
      if (!aliveRef.current) return;
      if (!res.ok) {
        const outcome = resolveSubmitFailure(res, { token: turnstileTokenRef.current, reset: turnstileResetRef.current });
        applyTurnstileState(outcome.turnstile);
        setSubmitError(outcome.error);
        return;
      }
      const nowIso = new Date().toISOString();
      const enriched: AtlasSubmissionDetail = {
        ...res.submission,
        meta: {
          ...request.meta,
          ...res.submission.meta,
          title: res.submission.meta.title || request.meta.title,
          credit: res.submission.meta.credit || request.meta.credit,
          era: res.submission.meta.era || request.meta.era,
          summary: res.submission.meta.summary || request.meta.summary,
          strategy: res.submission.meta.strategy || request.meta.strategy,
          ...(res.submission.meta.supersedes || request.meta.supersedes ? { supersedes: res.submission.meta.supersedes || request.meta.supersedes } : {}),
        },
        build: res.submission.build ?? request.build,
        createdAt: res.submission.createdAt ?? nowIso,
        updatedAt: res.submission.updatedAt ?? nowIso,
        ...(selectedTarget ? { supersedes: res.submission.supersedes ?? selectedTarget.ref, revision: res.submission.revision ?? selectedTarget.nextRevision } : {}),
      };
      const receipt = receiptFromAtlasSubmission(enriched, {
        buildId: build.id,
        buildHash: buildSubmissionHash(request.build),
        now: new Date(nowIso),
      });
      const nextReceipts = addReceipt(receipt);
      setReceipts(nextReceipts);
      clearDraftMetaForBuild(build.id);
      invalidateAtlasPendingCache();
      setSubmitted({ submission: enriched, receipt, meta, selectedTarget });
      resetTurnstile();
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch {
      if (aliveRef.current) {
        setSubmitError('Network unavailable — check your connection and retry.');
        resetTurnstile();
      }
    } finally {
      if (aliveRef.current) setSubmitting(false);
    }
  };

  const handleRetry = () => {
    const plan = planSubmitRetry({
      siteKey,
      isRevisionMode,
      token: turnstileTokenRef.current,
      canAttempt: submittable && !!apiBase && !revisionBlocked,
      submitting,
    });
    if (plan.action === 'none') return;
    setSubmitError(null);
    if (plan.action === 'reset-turnstile') {
      resetTurnstile();
      return;
    }
    void handleSubmit();
  };

  const startAnother = () => {
    const fresh: MetaState = {
      ...emptyMetaState(),
      title: build.name.trim().slice(0, SUBMISSION_LIMITS.titleMax),
      strategy: build.notes,
      slotNotes: Array.from({ length: 6 }, () => ''),
    };
    setSubmitted(null);
    setSubmitAttempted(false);
    setTouched({});
    setSubmitError(null);
    setMoreOpen(false);
    setStepIndex(0);
    setSupersedesTouched(true);
    setSupersedesRef('');
    setMeta(fresh);
    saveDraftMetaForBuild(build.id, fresh);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const copyLinkForReceipt = async (receipt: SubmissionReceipt) => {
    const ref = receipt.slug || receipt.id;
    const ok = await copyTextToClipboard(sharedPageUrl(ref));
    setConfirmNotice(ok ? 'Link copied.' : 'Clipboard blocked — open the submission and copy the address bar URL.');
  };

  const receiptTrigger = useContextMenuTrigger(receiptMenu, () => {
    if (!submitted) return [];
    const { receipt } = submitted;
    const ref = receipt.slug || receipt.id;
    return [
      menuItem('receipt-open', 'Open submission', () => navigate(`/shared/${encodeURIComponent(ref)}`)),
      menuItem('receipt-copy-id', 'Copy receipt ID', () => { void copyTextToClipboard(receipt.id); }),
      menuItem('receipt-copy-title', 'Copy title', () => { void copyTextToClipboard(receipt.title); }),
      menuItem('receipt-copy-link', 'Copy link', () => { void copyLinkForReceipt(receipt); }),
      menuSeparator('receipt-sep'),
      menuItem('receipt-another', 'Submit another', startAnother),
    ];
  });

  // -------------------------------------------------------------------------
  // Revision submitted view (owned submission edit — no new receipt)
  // -------------------------------------------------------------------------
  if (revisionSubmitted) {
    const rev = revisionSubmitted.revision;
    const liveSlug = ownedDetail?.submission.slug ?? null;
    return (
      <div className="submit-page submit-page-context">
        <BuildWorkspaceNav build={build} />
        <div className="page-wrap submit-wrap">
          <header className="submit-head">
            <div className="submit-head-main">
              <span className="eyebrow">Owned submission</span>
              <h1>Revision submitted</h1>
            </div>
            <div className="submit-head-actions">
              <Link to={`/build/${build.id}`} className="btn btn-sm">
                <ArrowLeft size={13} aria-hidden="true" /> Back to build
              </Link>
            </div>
          </header>
          <section className="obs-panel submit-confirm" aria-labelledby="submit-revision-confirm-title">
            <div className="submit-confirm-head">
              <div className="submit-confirm-icon" aria-hidden="true"><CheckCircle2 size={20} /></div>
              <div>
                <h2 id="submit-revision-confirm-title">Revision v{rev.revisionNumber} pending review</h2>
                <p className="submit-confirm-sub">
                  <strong>{revisionSubmitted.title}</strong> · submission <span className="mono">{rev.submissionId}</span>
                  {rev.id ? <> · revision <span className="mono">{rev.id}</span></> : null}
                </p>
              </div>
              <span className="shared-status-chip is-in_review">{revisionStatusLabel(rev.status)}</span>
            </div>
            <p className="submit-confirm-note">
              Live build, votes and link stay unchanged until approved; track status in My submissions.
            </p>
            <dl className="submit-confirm-facts">
              <div><dt>Submitted</dt><dd>{formatDateTime(rev.createdAt || new Date().toISOString())}</dd></div>
              <div><dt>Submission</dt><dd className="mono">{rev.submissionId}</dd></div>
              <div><dt>Revision</dt><dd>v{rev.revisionNumber}</dd></div>
              <div><dt>Status</dt><dd>{revisionStatusLabel(rev.status)}</dd></div>
            </dl>
            <div className="submit-confirm-actions">
              <Link to="/profile" className="btn btn-primary btn-lg">
                <Send size={14} aria-hidden="true" /> My submissions
              </Link>
              <Link to={`/build/${build.id}`} className="btn btn-ghost">
                Keep editing local copy
              </Link>
              {liveSlug ? (
                <Link to={`/shared/${encodeURIComponent(liveSlug)}`} className="btn btn-ghost">
                  <ExternalLink size={13} aria-hidden="true" /> View live build
                </Link>
              ) : null}
            </div>
          </section>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Submitted view: automatic receipt + In review status
  // -------------------------------------------------------------------------
  if (submitted) {
    const { receipt, submission, selectedTarget: target } = submitted;
    const ref = receipt.slug || receipt.id;
    return (
      <div className="submit-page submit-page-context">
        <BuildWorkspaceNav build={build} />
        <div className="page-wrap submit-wrap">
          <header className="submit-head">
            <div className="submit-head-main">
              <span className="eyebrow">Shared builds</span>
              <h1>Submission received</h1>
            </div>
            <div className="submit-head-actions">
              <Link to={`/build/${build.id}`} className="btn btn-sm">
                <ArrowLeft size={13} aria-hidden="true" /> Back to build
              </Link>
            </div>
          </header>

          <section className="obs-panel submit-confirm" aria-labelledby="submit-confirm-title" tabIndex={0} {...receiptTrigger}>
            <div className="submit-confirm-head">
              <div className="submit-confirm-icon" aria-hidden="true"><CheckCircle2 size={20} /></div>
              <div>
                <h2 id="submit-confirm-title">Status</h2>
                <p className="submit-confirm-sub">
                  <strong>{receipt.title}</strong> · ID <span className="mono">{receipt.id}</span>
                  {receipt.revision != null && receipt.revision > 1 ? ` · revision v${receipt.revision}` : ''}
                </p>
              </div>
              <ReceiptStatusChip status={receipt.status ?? 'in-review'} />
            </div>

            <dl className="submit-confirm-facts">
              <div><dt>Submitted</dt><dd>{formatDateTime(receipt.createdAt)}</dd></div>
              <div><dt>Spec</dt><dd>{chosenSpecName ?? 'Any specialization'}</dd></div>
              <div><dt>Roster</dt><dd>{filledCreatures}/6 creatures</dd></div>
              {target && <div><dt>Supersedes</dt><dd>{target.ref} · v{target.nextRevision}</dd></div>}
              {receipt.reviewerNote && (
                <div className="is-wide">
                  <dt>Reviewer note</dt>
                  <dd>{reviewerNoteSnippet(receipt.reviewerNote, 160)}</dd>
                </div>
              )}
            </dl>

            <p className="submit-confirm-note">
              Approved builds publish to Shared.
              {session ? ' Saved to your account.' : ' Guest submission — sign in next time to own edits.'}
            </p>
            {session ? (
              <div className="submit-notice" role="status">
                <Info size={13} aria-hidden="true" /> Owned by @{session.user.username} · <Link to="/profile" className="link-btn">Open My submissions</Link>
              </div>
            ) : null}

            {submitted.submission.status && submitted.submission.status !== 'in_review' && submitted.submission.status !== 'pending' && (
              <div className="submit-notice" role="status">
                <Info size={13} aria-hidden="true" /> Current status: {backendStatusLabel(submitted.submission.status)}
              </div>
            )}

            <div className="submit-confirm-actions">
              <Link to={`/shared/${encodeURIComponent(ref)}`} className="btn btn-primary btn-lg submit-open-detail-link">
                <ExternalLink size={15} aria-hidden="true" /> Open submission
              </Link>
              <button type="button" className="btn submit-copy-link-btn" onClick={() => void copyLinkForReceipt(receipt)}>
                <Copy size={14} aria-hidden="true" /> Copy link
              </button>
              <button type="button" className="btn btn-ghost" onClick={startAnother}>
                <RotateCcw size={13} aria-hidden="true" /> Submit another
              </button>
            </div>
            {confirmNotice && <div className="submit-notice" role="status"><Info size={13} aria-hidden="true" /> {confirmNotice}</div>}
          </section>
          {receiptMenu.menu}
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------------------
  // Step 1 — Describe
  // -------------------------------------------------------------------------
  const titleCount = charLen(meta.title.trim());
  const creditCount = charLen(meta.credit.trim());
  const summaryCount = charLen(meta.summary.trim());
  const strategyCount = charLen(fieldText(meta.strategy));
  const selectedStageHint = isSubmissionStage(meta.stage)
    ? SUBMISSION_STAGES.find((s) => s.id === meta.stage)?.hint ?? ''
    : '';
  const activeStep = SUBMIT_STEPS[stepIndex];

  const nextRevisionLabel = nextRevisionNumber != null ? `v${nextRevisionNumber}` : null;

  const renderMetaError = (field: SubmissionFieldKey) => (
    showError(field) && preflight.fieldErrors[field]
      ? <div className="submit-field-error" role="alert">{preflight.fieldErrors[field]}</div>
      : null
  );

  const renderOptionalText = (key: 'turnOrder' | 'macros' | 'statPriorities', label: string, rows: number, placeholder: string, max: number) => {
    const value = meta[key] ?? '';
    const count = charLen(fieldText(value));
    const inputId = SUBMIT_FIELD_IDS[key]!;
    return (
      <div className="submit-field" key={key}>
        <div className="submit-label-row">
          <label htmlFor={inputId} className="submit-label">{label} <span className="submit-optional">optional</span></label>
          <span className={`submit-count${count > max ? ' is-over' : ''}`}>{count}/{max}</span>
        </div>
        <textarea
          id={inputId}
          className="input submit-commentary-input"
          rows={rows}
          value={value}
          maxLength={max}
          placeholder={placeholder}
          onChange={(e) => updateMeta(key, e.target.value)}
          onBlur={() => touch(key)}
          aria-invalid={showError(key) || undefined}
        />
        {renderMetaError(key)}
      </div>
    );
  };

  const partyTiles = buildPartyTiles(build.party, index);

  return (
    <div className="submit-page submit-page-context">
      <BuildWorkspaceNav build={build} />
      <div className="page-wrap submit-wrap">
        <header className="submit-head">
          <div className="submit-head-main">
            <span className="eyebrow">Shared builds</span>
            <h1>Submit: {build.name || 'Untitled build'}</h1>
          </div>
          <div className="submit-head-actions">
            <Link to={`/build/${build.id}`} className="btn btn-sm">
              <ArrowLeft size={13} aria-hidden="true" /> Back to build
            </Link>
          </div>
        </header>

        {/* Ownership / revision mode banners */}
        {isRevisionMode ? (
          <div className="submit-status-banner is-revision" role="status">
            <History size={14} aria-hidden="true" />
            <span>
              <strong>Editing submission{ownedDetail ? ` “${ownedDetail.submission.title}”` : ''}</strong> — changes are a revision until approved.
              Live build, votes and link stay unchanged.
            </span>
            <span className="submit-status-actions">
              <Link to={`/build/${build.id}`} className="btn btn-sm btn-ghost">Open in Workbench</Link>
              <Link to="/profile" className="btn btn-sm btn-ghost">My submissions</Link>
            </span>
          </div>
        ) : session ? (
          <div className="submit-status-banner is-owned" role="status">
            <CheckCircle2 size={14} aria-hidden="true" />
            <span>
              Signed in as <strong>@{session.user.username}</strong> — saved to your account; edits are revisions until approved.
            </span>
          </div>
        ) : (
          <div className="submit-status-banner is-guest" role="status">
            <Info size={14} aria-hidden="true" />
            <span>
              Guest submission — anonymous, can’t be edited later. <Link to="/profile" className="submit-inline-link">Sign in</Link> to own edits.
            </span>
          </div>
        )}
        {isRevisionMode && ownedLoading && !ownedDetail ? (
          <div className="submit-status-banner is-revision" role="status">
            <RefreshCw size={14} className="spin" aria-hidden="true" />
            <span>Loading submission details…</span>
          </div>
        ) : null}
        {isRevisionMode && ownedError && !ownedDetail ? (
          <div className="submit-status-banner is-declined" role="alert">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>{ownedError}</span>
            <span className="submit-status-actions">
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => setOwnedNonce((n) => n + 1)}>
                <RefreshCw size={11} aria-hidden="true" /> Retry
              </button>
              <Link to="/profile" className="btn btn-sm btn-ghost">My submissions</Link>
            </span>
          </div>
        ) : null}
        {isRevisionMode && ownedDetail && revisionOpenState.open ? (
          <div className="submit-status-banner is-changes" role="status">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>
              <strong>Revision v{revisionOpenState.open.revisionNumber} is {revisionStatusLabel(revisionOpenState.open.status)}.</strong>{' '}
              {revisionOpenState.reason}
              {revisionOpenState.open.reviewerNote ? ` Reviewer note: ${revisionOpenState.open.reviewerNote}` : ''}
            </span>
            <span className="submit-status-actions">
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => setOwnedNonce((n) => n + 1)}>
                <RefreshCw size={11} aria-hidden="true" /> Refresh status
              </button>
            </span>
          </div>
        ) : null}

        {/* Status banners */}
        {!isRevisionMode && approvedForBuild && (
          <div className="submit-status-banner is-approved" role="status">
            <CheckCircle2 size={14} aria-hidden="true" />
            <span>
              <strong>Approved:</strong> {approvedForBuild.title} · published as <span className="mono">{approvedForBuild.ref}</span> (v{approvedForBuild.publishedRevision}).
              {selectedTarget?.ref === approvedForBuild.ref
                ? ` Submitting revision v${approvedForBuild.nextRevision} — Supersedes auto-filled.`
                : ' Choose Submit revision to send an update.'}
            </span>
            <span className="submit-status-actions">
              {selectedTarget?.ref !== approvedForBuild.ref && (
                <button type="button" className="btn btn-sm btn-gold submit-revise-offer" onClick={() => chooseRevisionTarget(approvedForBuild.ref)}>
                  <History size={11} aria-hidden="true" /> Submit revision v{approvedForBuild.nextRevision}
                </button>
              )}
              <Link to={`/shared/${encodeURIComponent(approvedForBuild.ref)}`} className="btn btn-sm btn-ghost">
                View shared
              </Link>
            </span>
          </div>
        )}
        {!isRevisionMode && priorNeedsChanges && (
          <div className={`submit-status-banner is-${priorNeedsChanges.status === 'declined' ? 'declined' : 'changes'}`} role="status">
            <AlertTriangle size={14} aria-hidden="true" />
            <span>
              <strong>{backendStatusLabel(priorNeedsChanges.status === 'declined' ? 'declined' : 'needs_changes')}:</strong>{' '}
              {reviewerNoteSnippet(priorNeedsChanges.reviewerNote, 140) || 'Update the build and resubmit a revision.'}
              {' '}ID <span className="mono">{priorNeedsChanges.id}</span>
            </span>
          </div>
        )}

        {/* 3-step stepper */}
        <nav className="submit-stepper" aria-label="Submission steps">
          <ol className="submit-step-list">
            {SUBMIT_STEPS.map((step, indexStep) => (
              <li key={step.id}>
                <button
                  type="button"
                  className={`submit-step-btn${indexStep === stepIndex ? ' is-active' : ''}${indexStep < stepIndex ? ' is-done' : ''}`}
                  aria-current={indexStep === stepIndex ? 'step' : undefined}
                  onClick={() => goToStep(indexStep)}
                >
                  <span className="submit-step-num">{indexStep + 1}</span>
                  <span>{step.label}</span>
                </button>
              </li>
            ))}
          </ol>
          <div className="submit-step-controls">
            <button type="button" className="btn btn-sm btn-ghost" disabled={stepIndex === 0} onClick={() => goToStep(stepIndex - 1)}>
              <ChevronLeft size={13} aria-hidden="true" /> Back
            </button>
            <button type="button" className="btn btn-sm" disabled={stepIndex === SUBMIT_STEPS.length - 1} onClick={() => goToStep(stepIndex + 1)}>
              Next <ChevronRight size={13} aria-hidden="true" />
            </button>
          </div>
        </nav>

        <div className={`submit-layout is-step-${activeStep.id}`}>
          <main className="submit-main" id="submit-main">
            {/* ---------------- Step 1: Describe ---------------- */}
            {stepIndex === 0 && (
              <section className="obs-panel submit-panel" id="submit-step-describe" aria-labelledby="submit-describe-title">
                <div className="submit-panel-head">
                  <span className="submit-step" aria-hidden="true">1</span>
                  <div>
                    <h2 id="submit-describe-title">Describe the build</h2>
                  </div>
                </div>

                <div className="submit-build-preview" id="submit-build-summary" aria-label="Build summary">
                  <div className="submit-build-head">
                    <div className="submit-build-title-wrap">
                      <strong className="submit-build-name">{build.name}</strong>
                      <span className="submit-build-meta">
                        {chosenSpec ? <GameIcon kind="spec" id={chosenSpec.id} size={16} label={chosenSpec.name} /> : null}
                        {chosenSpecName ? <span className="spec-tag">{chosenSpecName}</span> : <span className="spec-tag is-empty">Any specialization</span>}
                        <span>{filledCreatures}/6 creatures</span>
                        {buildSum.error > 0 && <span className="submit-build-err">{buildSum.error} legality error{buildSum.error === 1 ? '' : 's'}</span>}
                      </span>
                    </div>
                  </div>
                  <PartyLineup tiles={partyTiles} label={`Party for ${build.name}`} />
                  {buildSum.error > 0 && (
                    <div className="submit-inline-alert is-warn" role="status">
                      <AlertTriangle size={13} aria-hidden="true" />
                      <span>{buildSum.error} legality error{buildSum.error === 1 ? '' : 's'} — advisory; shown to reviewer.</span>
                    </div>
                  )}
                  {duplicateBlocker && (
                    <div className="submit-inline-alert is-warn" role="status">
                      <AlertTriangle size={13} aria-hidden="true" />
                      <span>{duplicateBlocker.message}</span>
                    </div>
                  )}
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
                    {renderMetaError('title')}
                  </div>
                  <div className="submit-field">
                    <div className="submit-label-row">
                      <label htmlFor="submit-credit" className="submit-label">Credit <span className="submit-req">required</span></label>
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
                    {renderMetaError('credit')}
                  </div>
                </div>

                <div className="submit-field">
                  <label htmlFor="submit-era" className="submit-label">Era <span className="submit-req">required</span></label>
                  <select
                    id="submit-era"
                    className="select"
                    value={meta.stage}
                    onChange={(e) => { updateMeta('stage', isSubmissionStage(e.target.value) ? e.target.value : ''); touch('stage'); }}
                    onBlur={() => touch('stage')}
                    aria-invalid={showError('stage') || undefined}
                  >
                    <option value="">Choose era…</option>
                    {SUBMISSION_STAGES.map((stage) => (
                      <option key={stage.id} value={stage.id}>{stage.label} · {stage.band}</option>
                    ))}
                  </select>
                  {selectedStageHint && <p className="submit-hint">{selectedStageHint}</p>}
                  {renderMetaError('stage')}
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
                    placeholder="One or two sentences for the public card."
                    onChange={(e) => updateMeta('summary', e.target.value)}
                    onBlur={() => touch('summary')}
                    aria-invalid={showError('summary') || undefined}
                  />
                  {renderMetaError('summary')}
                </div>

                <div className="submit-field">
                  <div className="submit-label-row">
                    <label htmlFor="submit-strategy" className="submit-label">Strategy &amp; game plan <span className="submit-req">required</span></label>
                    <span className={`submit-count${strategyCount > SUBMISSION_LIMITS.strategyMax ? ' is-over' : ''}`}>{strategyCount}/{SUBMISSION_LIMITS.strategyMax}</span>
                  </div>
                  <textarea
                    id="submit-strategy"
                    className="input submit-commentary-input"
                    rows={5}
                    value={meta.strategy}
                    maxLength={SUBMISSION_LIMITS.strategyMax}
                    placeholder="How the party works: setup, priorities, key pieces, caveats."
                    onChange={(e) => updateStrategy(e.target.value)}
                    onBlur={() => touch('strategy')}
                    aria-invalid={showError('strategy') || undefined}
                  />
                  <p className="submit-hint">Synced with Build notes (Sheet), Playbook and exports.</p>
                  {renderMetaError('strategy')}
                </div>

                <div className="submit-notes-panel" id="submit-notes">
                  <div className="submit-label-row">
                    <span className="submit-label">Notes from the build</span>
                    <span className="submit-notes-count">{itemNoteFields.length} field{itemNoteFields.length === 1 ? '' : 's'}</span>
                  </div>
                  {itemNoteFields.length === 0 ? (
                    <p className="submit-hint submit-notes-empty">No item notes yet.</p>
                  ) : (
                    <div className="submit-notes-list">
                      {itemNoteFields.map((field) => (
                        <NoteField
                          key={field.key}
                          label={field.label}
                          value={field.value}
                          rows={2}
                          maxLength={SUBMISSION_LIMITS.slotNotesMax}
                          onChange={(next) => updateItemNote(field.key, next)}
                          placeholder="Add a note…"
                        />
                      ))}
                    </div>
                  )}
                </div>

                <Accordion
                  title="More detail (optional)"
                  icon={<ListChecks size={14} aria-hidden="true" />}
                  meta={`${moreFilled}/${MORE_DETAIL_FIELDS.length} added`}
                  open={moreOpen}
                  onOpenChange={setMoreOpen}
                  id="submit-more-detail"
                  className="submit-more-acc"
                  contentClassName="submit-more-content"
                >
                  <div className="submit-more-grid">
                    {renderOptionalText('turnOrder', 'Turn order', 2, 'Opening plays and turn sequence.', SUBMISSION_LIMITS.turnOrderMax)}
                    {renderOptionalText('macros', 'Macros', 2, 'Repeatable loops and combos.', SUBMISSION_LIMITS.macrosMax)}
                    {renderOptionalText('statPriorities', 'Stat priorities', 2, 'Which stats to prioritize on artifacts, gems and relics.', SUBMISSION_LIMITS.statPrioritiesMax)}
                  </div>
                  <div className="submit-grid-2">
                    <div className="submit-field">
                      <label htmlFor="submit-realm-depth" className="submit-label">Realm depth <span className="submit-optional">optional</span></label>
                      <input
                        id="submit-realm-depth"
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
                      <p className="submit-hint">Tested depth {SUBMISSION_LIMITS.rdMin}–{SUBMISSION_LIMITS.rdMax}, or blank.</p>
                      {renderMetaError('rd')}
                    </div>
                    <div className="submit-field">
                      <div className="submit-label-row">
                        <span className="submit-label" id="submit-tags-label">Tags <span className="submit-optional">up to {SUBMISSION_LIMITS.tagsMax}</span></span>
                        <span className="submit-count">{meta.tags.length}/{SUBMISSION_LIMITS.tagsMax}</span>
                      </div>
                      <div className="chip-row" role="group" aria-labelledby="submit-tags-label" id="submit-tags" tabIndex={-1}>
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
                              aria-label={disabled ? `${SUBMISSION_TAG_LABELS[tag]} (max ${SUBMISSION_LIMITS.tagsMax} tags)` : undefined}
                              onClick={() => toggleTag(tag)}
                            >
                              {SUBMISSION_TAG_LABELS[tag]}
                            </button>
                          );
                        })}
                      </div>
                      {renderMetaError('tags')}
                    </div>
                  </div>
                </Accordion>

                {/* Revision target + simple diff (guest/new submissions only; owned edits use ?revision=) */}
                {!isRevisionMode && (
                <div className="submit-revision-box" id="submit-revision">
                  <div className="submit-revision-head">
                    <span className="obs-kicker"><History size={12} aria-hidden="true" /> Revision</span>
                    {selectedTarget && (
                      <button type="button" className="link-btn submit-clear-revision" onClick={clearSupersedes}>
                        Clear
                      </button>
                    )}
                  </div>
                  <label className="submit-field" htmlFor="submit-supersedes">
                    <span className="submit-label">Supersedes <span className="submit-optional">optional approved target</span></span>
                    <select
                      id="submit-supersedes"
                      className="select"
                      value={supersedesRef}
                      onChange={(e) => chooseRevisionTarget(e.target.value)}
                    >
                      <option value="">No — new submission</option>
                      {revisionTargets.map((target) => (
                        <option key={target.ref} value={target.ref}>
                          {target.title} · v{target.publishedRevision} → revision v{target.nextRevision}
                        </option>
                      ))}
                    </select>
                  </label>
                  {selectedTarget && (
                    <div className="submit-revision-diff">
                      <p className="submit-revision-line">
                        {detectedTarget?.ref === selectedTarget.ref ? 'Revision detected from this build: ' : 'Revision target: '}
                        <strong>{selectedTarget.title}</strong> · publishing as <strong>v{selectedTarget.nextRevision}</strong>
                      </p>
                      {changedDiffRows.length === 0 ? (
                        <p className="submit-hint">No changes vs v{selectedTarget.publishedRevision} yet.</p>
                      ) : (
                        <ul className="submit-diff-list" aria-label="Changes vs published revision">
                          {changedDiffRows.map((row) => (
                            <li key={row.field} className={`submit-diff-row is-${row.field}`}>
                              <span className="submit-diff-label">{row.label}</span>
                              <span className="submit-diff-from">{row.from}</span>
                              <span className="submit-diff-arrow" aria-hidden="true">→</span>
                              <span className="submit-diff-to">{row.to}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
                )}

                <div className="submit-step-foot">
                  {submittable && (
                    <span className="submit-foot-note">
                      {blockerCount > 0 || warnings.length > 0
                        ? 'Advisory — reviewer decides.'
                        : 'No blockers — continue to Preview.'}
                    </span>
                  )}
                  <button type="button" className="btn btn-primary submit-next-btn" onClick={() => goToStep(1)}>
                    Preview build <ChevronRight size={13} aria-hidden="true" />
                  </button>
                </div>
              </section>
            )}

            {/* ---------------- Step 2: Preview ---------------- */}
            {stepIndex === 1 && (
              <section className="obs-panel submit-panel submit-preview-step" id="submit-step-preview" aria-labelledby="submit-preview-title">
                <div className="submit-panel-head">
                  <span className="submit-step" aria-hidden="true">2</span>
                  <div>
                    <h2 id="submit-preview-title">Preview</h2>
                  </div>
                </div>

                <div className="submit-preview-context" aria-label="Benchmark context and Realm Instability">
                  <SubmitBenchmarkContext
                    scenarioLabel={numbersScenario?.label}
                    scenarioDetail={numbersScenario?.detail}
                  />
                  <SubmitInstabilityScale instability={instabilityInfo} />
                </div>

                <article className="submit-public-card" aria-label="Public card preview">
                  <header className="submit-public-head">
                    <div className="submit-public-badges">
                      <span className="shared-status-chip is-in_review">In review preview</span>
                      {isRevisionMode && (
                        <span className="shared-rev-tag"><History size={10} aria-hidden="true" /> Revision v{revisionOpenState.nextRevisionNumber}</span>
                      )}
                      {!isRevisionMode && selectedTarget && (
                        <span className="shared-rev-tag"><History size={10} aria-hidden="true" /> Revision v{selectedTarget.nextRevision}</span>
                      )}
                      {isSubmissionStage(meta.stage) && (
                        <span className={`stage-tag stage-${meta.stage}`}>
                          {SUBMISSION_STAGES.find((s) => s.id === meta.stage)?.label} · {meta.rd.trim() ? `RD ${meta.rd.trim()}` : (SUBMISSION_STAGES.find((s) => s.id === meta.stage)?.band ?? '')}
                        </span>
                      )}
                    </div>
                    <h3 className="submit-public-title">{meta.title.trim() || 'Untitled build'}</h3>
                    <div className="submit-public-meta">
                      {chosenSpec ? <GameIcon kind="spec" id={chosenSpec.id} size={15} label={chosenSpec.name} /> : null}
                      <strong>{chosenSpecName ?? 'Any specialization'}</strong>
                      <span>·</span>
                      <span>Submitted by <strong>{meta.credit.trim() || '—'}</strong></span>
                    </div>
                    {meta.tags.length > 0 && (
                      <div className="shared-tags">
                        {meta.tags.map((tag) => <span className="shared-tag" key={tag}>{tagLabel(tag)}</span>)}
                      </div>
                    )}
                  </header>
                  <PartyLineup tiles={partyTiles} label={`Party for ${meta.title.trim() || build.name}`} />
                  <div className="submit-public-copy">
                    <p className="submit-public-summary">{meta.summary.trim() || 'Short summary appears here.'}</p>
                    <div className="shared-block">
                      <h4>Strategy &amp; game plan</h4>
                      <p>{meta.strategy.trim() || 'Strategy appears here.'}</p>
                    </div>
                    {(fieldText(meta.turnOrder) || fieldText(meta.macros) || fieldText(meta.statPriorities)) && (
                      <div className="submit-public-extra">
                        {fieldText(meta.turnOrder) && <div><span className="preset-origin-label">Turn order</span><p>{fieldText(meta.turnOrder)}</p></div>}
                        {fieldText(meta.macros) && <div><span className="preset-origin-label">Macros</span><p>{fieldText(meta.macros)}</p></div>}
                        {fieldText(meta.statPriorities) && <div><span className="preset-origin-label">Stat priorities</span><p>{fieldText(meta.statPriorities)}</p></div>}
                      </div>
                    )}
                  </div>
                </article>

                {evidence ? (
                  <EvidenceCharts evidence={evidence} />
                ) : (
                  <div className="submit-evidence-empty" role="status">
                    <strong>Simulated evidence unavailable</strong>
                    <span>Evaluation unavailable — you can still submit.</span>
                  </div>
                )}

                <section className="submit-checks-block" aria-label="Submission checks">
                  <SubmitReadinessMeter
                    rows={checkRows}
                    ready={ready}
                    requiredDone={requiredDone}
                    requiredTotal={REQUIRED_DESCRIBE_FIELDS.length}
                    moreFilled={moreFilled}
                    moreTotal={MORE_DETAIL_FIELDS.length}
                  />
                  {(preflight.blockers.length > 0 || warnings.length > 0) && (
                    <p className="submit-hint">Advisory — reviewer decides.</p>
                  )}
                  {!ready && preflight.blockers.length > 0 && (
                    <ul className="submit-blocker-list" aria-label="Blockers">
                      {preflight.blockers.slice(0, 8).map((blocker, i) => (
                        <li key={`${blocker.field}-${i}`}>
                          <button type="button" className="submit-blocker-btn" onClick={() => focusField(blocker.field)}>
                            <AlertTriangle size={12} aria-hidden="true" />
                            <span>{blocker.message}</span>
                          </button>
                        </li>
                      ))}
                      {preflight.blockers.length > 8 && (
                        <li className="submit-blocker-more">…and {preflight.blockers.length - 8} more.</li>
                      )}
                    </ul>
                  )}
                  {warnings.length > 0 && (
                    <details className="submit-warning-details">
                      <summary>Reviewer-visible warnings ({warnings.length})</summary>
                      <ul className="submit-warning-list">
                        {warnings.map((issue) => <li key={issue.id}><AlertTriangle size={11} aria-hidden="true" /> {issue.message}</li>)}
                      </ul>
                    </details>
                  )}
                </section>

                <div className="submit-step-foot">
                  <button type="button" className="btn btn-ghost" onClick={() => goToStep(0)}>
                    <ChevronLeft size={13} aria-hidden="true" /> Back to Describe
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary submit-next-btn submit-zero-blocker-cta"
                    disabled={!submittable}
                    onClick={() => goToStep(2)}
                  >
                    Continue to Submit <ChevronRight size={13} aria-hidden="true" />
                  </button>
                </div>
              </section>
            )}

            {/* ---------------- Step 3: Submit ---------------- */}
            {stepIndex === 2 && (
              <section className="obs-panel submit-panel submit-submit-step" id="submit-step-submit" aria-labelledby="submit-final-title">
                <div className="submit-panel-head">
                  <span className="submit-step" aria-hidden="true">3</span>
                  <div>
                    <h2 id="submit-final-title">
                      {isRevisionMode
                        ? `Submit revision v${revisionOpenState.nextRevisionNumber}`
                        : selectedTarget ? `Submit revision v${selectedTarget.nextRevision}` : 'Submit build'}
                    </h2>
                    <p className="submit-panel-note">
                      {isRevisionMode
                        ? 'Live build stays unchanged until approved.'
                        : 'Status starts as In review.'}
                    </p>
                  </div>
                </div>

                <ol className="submit-final-flow" aria-label="What happens after submitting">
                  {isRevisionMode ? (
                    <>
                      <li>
                        <span className="submit-flow-num" aria-hidden="true">1</span>
                        <span className="submit-flow-text"><strong>Pending review</strong><em>Reviewer compares this revision with the live build</em></span>
                      </li>
                      <li>
                        <span className="submit-flow-num" aria-hidden="true">2</span>
                        <span className="submit-flow-text"><strong>Approved</strong><em>Replaces the live build in place — same id, slug and votes</em></span>
                      </li>
                      <li>
                        <span className="submit-flow-num" aria-hidden="true">3</span>
                        <span className="submit-flow-text"><strong>Changes requested</strong><em>Live build stays unchanged; edit and submit a fresh revision</em></span>
                      </li>
                    </>
                  ) : (
                    <>
                      <li>
                        <span className="submit-flow-num" aria-hidden="true">1</span>
                        <span className="submit-flow-text"><strong>In review</strong><em>Reviewer sees the public card, Simulated evidence and warnings</em></span>
                      </li>
                      <li>
                        <span className="submit-flow-num" aria-hidden="true">2</span>
                        <span className="submit-flow-text"><strong>Approved</strong><em>Publishes to Shared builds with credit and tags</em></span>
                      </li>
                      <li>
                        <span className="submit-flow-num" aria-hidden="true">3</span>
                        <span className="submit-flow-text"><strong>Community</strong><em>Votes and reactions on the shared page</em></span>
                      </li>
                    </>
                  )}
                </ol>

                <div className="submit-final-grid">
                  <div className="submit-final-card">
                    <SubmitReadinessMeter
                      rows={checkRows}
                      ready={ready}
                      requiredDone={requiredDone}
                      requiredTotal={REQUIRED_DESCRIBE_FIELDS.length}
                      moreFilled={moreFilled}
                      moreTotal={MORE_DETAIL_FIELDS.length}
                    />
                  </div>
                  <div className="submit-final-card submit-final-evidence">
                    <div className="submit-final-ev-head">
                      <span className="submit-readiness-title">Simulated evidence</span>
                      {evidence && (
                        <span className="submit-final-score">
                          {evidence.score != null && Number.isFinite(evidence.score)
                            ? `${Math.round(evidence.score * 10) / 10}`
                            : '—'} <em>/ 100</em>
                        </span>
                      )}
                    </div>
                    <SubmitObjectiveBars evidence={evidence} compact />
                    {numbersScenario && (
                      <div className="submit-final-context">
                        <span>Numbers scenario</span>
                        <strong>{numbersScenario.label}</strong>
                        <span className="submit-final-inst">
                          Instability {instabilityInfo.level === 0 ? '0 (Off)' : `${instabilityInfo.level} · ${instabilityInfo.statusLabel}`}
                        </span>
                      </div>
                    )}
                  </div>
                </div>

                <dl className="submit-confirm-facts">
                  <div><dt>Title</dt><dd>{meta.title.trim() || '—'}</dd></div>
                  <div><dt>Credit</dt><dd>{meta.credit.trim() || '—'}</dd></div>
                  <div><dt>Era</dt><dd>{isSubmissionStage(meta.stage) ? `${SUBMISSION_STAGES.find((s) => s.id === meta.stage)?.label} · ${SUBMISSION_STAGES.find((s) => s.id === meta.stage)?.band}` : '—'}</dd></div>
                  <div><dt>Spec</dt><dd>{chosenSpecName ?? 'Any specialization'}</dd></div>
                  <div><dt>Realm depth</dt><dd>{meta.rd.trim() ? `RD ${meta.rd.trim()}` : 'Not stated'}</dd></div>
                  {isRevisionMode && ownedDetail && (
                    <div className="is-wide">
                      <dt>Editing submission</dt>
                      <dd>
                        {ownedDetail.submission.title} ({ownedDetail.submission.id}) · live status {pickStatusLabel(ownedDetail.submission.status)}
                        {' '}· submitting revision v{revisionOpenState.nextRevisionNumber}
                      </dd>
                    </div>
                  )}
                  {!isRevisionMode && selectedTarget && (
                    <div className="is-wide">
                      <dt>Supersedes</dt>
                      <dd>{selectedTarget.title} ({selectedTarget.ref}) · publishing as v{selectedTarget.nextRevision} · {changedDiffRows.length} changed field{changedDiffRows.length === 1 ? '' : 's'}</dd>
                    </div>
                  )}
                  <div className="is-wide">
                    <dt>Roster</dt>
                    <dd>{filledCreatures}/6 creatures · {partySummary(build, index)}</dd>
                  </div>
                </dl>
                {isRevisionMode && revisionBlocked && (
                  <div className="submit-inline-alert is-bad" role="alert">
                    <AlertTriangle size={14} aria-hidden="true" />
                    <span>
                      {!ownedDetail
                        ? 'Loading submission — submitting unlocks once review state is known.'
                        : revisionOpenState.reason ?? 'A revision is already awaiting review for this submission.'}
                    </span>
                  </div>
                )}

                {!submittable && (
                  <div className="submit-inline-alert is-bad" role="alert">
                    <AlertTriangle size={14} aria-hidden="true" />
                    <span>
                      {requiredBlockers.length} required item{requiredBlockers.length === 1 ? '' : 's'} to complete before submitting.
                      {' '}
                      <button type="button" className="link-btn" onClick={() => focusField(requiredBlockers[0]?.field ?? 'title')}>
                        Go to first issue
                      </button>
                    </span>
                  </div>
                )}
                {submittable && (blockerCount > 0 || warnings.length > 0) && (
                  <div className="submit-inline-alert is-warn" role="status">
                    <Info size={14} aria-hidden="true" />
                    <span>
                      {blockerCount > 0 ? `${blockerCount} blocker${blockerCount === 1 ? '' : 's'}` : ''}
                      {blockerCount > 0 && warnings.length > 0 ? ' and ' : ''}
                      {warnings.length > 0 ? `${warnings.length} warning${warnings.length === 1 ? '' : 's'}` : ''}
                      {' '}— advisory; reviewer decides. Review in Preview.
                    </span>
                  </div>
                )}

                {apiBase === null ? (
                  <div className="submit-backend-note is-checking" role="status">
                    <RefreshCw size={13} className="spin" aria-hidden="true" /> Checking review backend…
                  </div>
                ) : !apiBase ? (
                  <div className="submit-backend-note is-offline" role="alert">
                    <WifiOff size={14} aria-hidden="true" />
                    <div>
                      <strong>Submissions are offline — review backend is not configured.</strong>
                      <p>Draft stays on this device. Configure apiBaseUrl in api-config.json, then retry.</p>
                    </div>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={() => setConfigRetry((n) => n + 1)}>
                      <RefreshCw size={11} aria-hidden="true" /> Retry
                    </button>
                  </div>
                ) : healthNote ? (
                  <div className="submit-backend-note is-warn" role="status">
                    <Info size={13} aria-hidden="true" /> {healthNote}
                  </div>
                ) : null}

                {siteKey && apiBase && !isRevisionMode && (
                  <div className="submit-turnstile">
                    <TurnstileBox
                      siteKey={siteKey}
                      onToken={applyTurnstileToken}
                      onStatusChange={setTurnstileStatus}
                      resetKey={turnstileReset}
                    />
                  </div>
                )}
                {tokenRequiredForSubmit && !submitTokenReady && submittable
                  && (turnstileStatus === 'idle' || turnstileStatus === 'ready') && (
                  <div className="submit-backend-note is-checking" role="status">
                    <RefreshCw size={13} className="spin" aria-hidden="true" /> Preparing verification…
                  </div>
                )}
                {apiBase && turnstileRequired && !siteKey && !isRevisionMode && (
                  <div className="submit-backend-note is-warn" role="status">
                    <Info size={13} aria-hidden="true" />
                    <span>Verification key missing; submitting may be rejected until it is set.</span>
                  </div>
                )}

                {submitError && (
                  <div className="submit-submit-error" role="alert">
                    <AlertTriangle size={14} aria-hidden="true" />
                    <span>{submitError}</span>
                    <button type="button" className="btn btn-sm btn-ghost" onClick={handleRetry} disabled={submitting || !submittable || !apiBase || revisionBlocked}>
                      <RefreshCw size={11} aria-hidden="true" /> Retry
                    </button>
                  </div>
                )}

                <div className="submit-final-actions">
                  <button
                    type="button"
                    className="btn btn-primary btn-lg submit-submit-btn"
                    disabled={!submittable || submitting || !apiBase || revisionBlocked || !submitTokenReady}
                    onClick={() => void handleSubmit()}
                  >
                    <Send size={14} aria-hidden="true" /> {isRevisionMode
                      ? (submitting ? `Submitting revision v${revisionOpenState.nextRevisionNumber}…` : `Submit revision v${revisionOpenState.nextRevisionNumber}`)
                      : submitting
                        ? (selectedTarget ? `Submitting revision v${selectedTarget.nextRevision}…` : 'Submitting…')
                        : (selectedTarget ? `Submit revision v${selectedTarget.nextRevision}` : 'Submit build')}
                  </button>
                </div>

                <div className="submit-step-foot">
                  <button type="button" className="btn btn-ghost" onClick={() => goToStep(1)} disabled={submitting}>
                    <ChevronLeft size={13} aria-hidden="true" /> Back to preview
                  </button>
                </div>
              </section>
            )}
          </main>

          {/* Live preview card rail (Describe step); on later steps a compact readiness summary */}
          <aside className="submit-rail submit-side" aria-label="Live preview">
            {stepIndex === 0 ? (
              <>
                <section className="obs-panel submit-live-preview" aria-label="Live preview card">
                  <header className="submit-live-head">
                    <span className="obs-kicker">Live preview</span>
                    <div className="submit-live-chips" aria-label="Readiness summary">
                      {ready
                        ? <StatusPill tone="green"><Check size={11} aria-hidden="true" /> Ready</StatusPill>
                        : <StatusPill tone="gold">{blockerCount} blocker{blockerCount === 1 ? '' : 's'}</StatusPill>}
                      <StatusPill tone={preflight.errorCount ? 'red' : 'green'}>{preflight.errorCount} error{preflight.errorCount === 1 ? '' : 's'}</StatusPill>
                    </div>
                  </header>
                  <article className="submit-preview-card">
                    <div className="submit-preview-badges">
                      {isSubmissionStage(meta.stage) && (
                        <span className={`stage-tag stage-${meta.stage}`}>
                          {SUBMISSION_STAGES.find((s) => s.id === meta.stage)?.label}
                        </span>
                      )}
                      {meta.rd.trim() && <span className="depth-tag">RD {meta.rd.trim()}</span>}
                      {selectedTarget && <span className="shared-rev-tag">Revision v{selectedTarget.nextRevision}</span>}
                    </div>
                    <h3 className="submit-preview-title">{meta.title.trim() || build.name || 'Untitled build'}</h3>
                    <div className="submit-preview-meta">
                      {chosenSpec ? <GameIcon kind="spec" id={chosenSpec.id} size={14} label={chosenSpec.name} /> : null}
                      <span>{chosenSpecName ?? 'Any specialization'}</span>
                      <span>·</span>
                      <span>{meta.credit.trim() || 'Credit name'}</span>
                    </div>
                    {meta.tags.length > 0 && (
                      <div className="submit-preview-tags">
                        {meta.tags.map((tag) => <span className="shared-tag" key={tag}>{tagLabel(tag)}</span>)}
                      </div>
                    )}
                    <div className="submit-preview-mini-party" aria-label={`Party: ${filledCreatures} creatures`}>
                      {partyTiles.map((tile) => (tile.name ? (
                        <span key={tile.slot} className="submit-preview-mini-slot" role="img" aria-label={tile.title}>
                          <CreatureSprite name={tile.name} sprite={tile.sprite} klass={tile.klass} size="xs" />
                        </span>
                      ) : (
                        <span key={tile.slot} className="submit-preview-mini-slot is-empty" aria-hidden="true">{tile.slot}</span>
                      )))}
                    </div>
                    <p className="submit-preview-summary">{meta.summary.trim() || 'Short summary preview.'}</p>
                    {fieldText(meta.strategy) && (
                      <p className="submit-preview-strategy">{fieldText(meta.strategy).slice(0, 220)}{fieldText(meta.strategy).length > 220 ? '…' : ''}</p>
                    )}
                  </article>
                  {preflight.blockers.length > 0 && (
                    <button
                      type="button"
                      className="submit-rail-blockers-btn"
                      onClick={() => focusField(preflight.blockers[0].field)}
                    >
                      <ListChecks size={12} aria-hidden="true" /> Review blockers
                    </button>
                  )}
                </section>
                <section className="obs-panel submit-rail-meter" aria-label="Readiness summary">
                  <span className="obs-kicker">Readiness</span>
                  <SubmitReadinessMeter
                    rows={checkRows}
                    ready={ready}
                    requiredDone={requiredDone}
                    requiredTotal={REQUIRED_DESCRIBE_FIELDS.length}
                    moreFilled={moreFilled}
                    moreTotal={MORE_DETAIL_FIELDS.length}
                    compact
                  />
                </section>
                <SubmitBenchmarkSummary
                  evidence={evidence}
                  instability={instabilityInfo}
                  scenarioLabel={numbersScenario?.label}
                  scenarioDetail={numbersScenario?.detail}
                />
              </>
            ) : (
              <>
                <section className="obs-panel submit-rail-summary" aria-label="Readiness">
                  <span className="obs-kicker">Readiness</span>
                  <SubmitReadinessMeter
                    rows={checkRows}
                    ready={ready}
                    requiredDone={requiredDone}
                    requiredTotal={REQUIRED_DESCRIBE_FIELDS.length}
                    moreFilled={moreFilled}
                    moreTotal={MORE_DETAIL_FIELDS.length}
                    compact
                  />
                  <dl className="preset-facts shared-facts">
                    <div><dt>Revision</dt><dd>{selectedTarget ? `v${selectedTarget.nextRevision} · supersedes ${selectedTarget.ref}` : 'New submission'}</dd></div>
                    <div><dt>Backend</dt><dd>{apiBase === null ? 'Checking…' : apiBase ? 'Connected' : 'Offline'}</dd></div>
                  </dl>
                </section>
              </>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}
