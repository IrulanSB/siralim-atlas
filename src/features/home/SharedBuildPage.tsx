import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, CheckCircle2, ChevronLeft, Copy, ExternalLink, History, Info, RefreshCw, Save, ShieldCheck, WifiOff,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import { CreatureSprite } from '../../components/ui';
import { GameIcon } from '../../components/GameIcon';
import { selectedPerksInOrder } from '../../lib/perkOrder';
import {
  ACQUISITION_CATEGORIES, ACQUISITION_CATEGORY_LABELS, buildAcquisitionTasks, clearAcquisitionDone,
} from '../../lib/acquisition';
import { sharedBuildEntry, sharedBuildsOf, sharedSpecLabel, stageFilterFor } from '../../lib/sharedBuilds';
import { formatDate } from '../../lib/format';
import {
  copyTextToClipboard, loadReceipts, mergeReceiptWithSubmission, saveReceipts, sharedBuildRef, sharedPageUrl,
  type SubmissionReceipt,
} from '../../lib/submissions';
import {
  castAtlasVote, checkAtlasHealth, clearAtlasBallot, fetchAtlasSubmission, fetchAtlasVotes, fetchAtlasVotesByIds,
  fetchLiveSharedBuilds, getIruApiConfig, invalidateAtlasPendingCache, loadAtlasBallot, mergeSharedBuilds,
  normalizeAtlasStatus, readAtlasPendingCache, saveAtlasBallot,
  type AtlasBallotState, type AtlasSubmissionDetail, type AtlasVoteEntry, type PendingSubmission,
} from '../../lib/iruApi';
import { hasUsableEvidence, computeSimulatedEvidence } from '../../lib/communityEvidence';
import type { DataIndexes, SharedBuildEvidence, SharedBuildRecord } from '../../lib/types';
import { PartyLineup, buildPartyTiles, pendingPartyTiles, sharedPartyTiles } from './PartyStrip';
import { EvidenceCharts } from './EvidenceCharts';
import { VotingBar } from './VotingBar';
import { TurnstileBox } from './TurnstileBox';
import { RevisionBadge, RevisionTimeline } from './SharedCommunity';
import {
  backendStatusLabel, humanizeVoteError, pendingKey, pendingStatus, snapshotVoteForRecord, tagLabel,
  voteViewFromRaw, type VoteView,
} from './communityHelpers';
import './shared.css';

// ---------------------------------------------------------------------------
// Pure resolvers (exported for tests)
// ---------------------------------------------------------------------------

/** Finds an approved shared record by slug, list id, `shared:` ref, submission id or build id. */
export function findApprovedSharedRecord(
  records: readonly SharedBuildRecord[],
  key: string | null | undefined,
): SharedBuildRecord | null {
  const raw = (key ?? '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const stripped = lower.startsWith('shared:') ? lower.slice('shared:'.length) : lower;
  for (const rec of records) {
    if (!rec) continue;
    const candidates = [
      rec.slug,
      rec.id,
      rec.slug ? `shared:${rec.slug}` : '',
      rec.submissionId ?? '',
      rec.build?.id ?? '',
    ].filter((v): v is string => typeof v === 'string' && v.length > 0).map((v) => v.toLowerCase());
    if (candidates.includes(lower) || candidates.includes(stripped)) return rec;
  }
  return null;
}

/** Finds a local receipt for the current route (submission id, slug or slug hint). */
export function findLocalReceiptForRoute(
  receipts: readonly SubmissionReceipt[],
  key: string | null | undefined,
  approved?: SharedBuildRecord | null,
): SubmissionReceipt | null {
  if (!receipts || receipts.length === 0) return null;
  if (approved?.submissionId) {
    const bySubmission = receipts.find((r) => r.id === approved.submissionId);
    if (bySubmission) return bySubmission;
  }
  const raw = (key ?? '').trim().toLowerCase();
  if (!raw) return null;
  return receipts.find((r) => r.id.toLowerCase() === raw)
    ?? receipts.find((r) => (r.slug ?? '').toLowerCase() === raw)
    ?? receipts.find((r) => (r.slugHint ?? '').toLowerCase() === raw)
    ?? null;
}

function findCachedPending(pending: readonly PendingSubmission[], key: string): PendingSubmission | null {
  const lower = key.trim().toLowerCase();
  if (!lower) return null;
  return pending.find((item) => {
    const candidates = [pendingKey(item), item.id, item.submissionId, item.slug, item.issueNumber != null ? String(item.issueNumber) : '']
      .filter((v): v is string => typeof v === 'string' && v.length > 0)
      .map((v) => v.toLowerCase());
    return candidates.includes(lower);
  }) ?? null;
}

function safeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function commentaryText(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string').join('\n').trim();
  return '';
}

function pendingSpecInfo(preview: PendingSubmission['preview'] | null | undefined, buildSpecId: string | null | undefined, index: DataIndexes): { id: string | null; name: string } {
  const rawId = (typeof preview?.specializationId === 'string' && preview.specializationId.trim())
    ? preview.specializationId.trim()
    : (buildSpecId && buildSpecId.trim() ? buildSpecId.trim() : null);
  const spec = rawId ? index.specById.get(rawId) ?? null : null;
  const name = spec?.name
    || (typeof preview?.specName === 'string' && preview.specName.trim() ? preview.specName.trim() : '')
    || 'Any specialization';
  return { id: spec?.id ?? rawId, name };
}

interface PartyDetailRow {
  slot: number;
  creature: { name: string; sprite: string | null; klass: string };
  fusionName: string | null;
  fusionTrait: string | null;
  artifactLine: string;
  gemLines: string[];
  netherLine: string | null;
  relicLine: string | null;
  notes: string;
}

function buildPartyDetailRows(rec: SharedBuildRecord, index: DataIndexes): PartyDetailRow[] {
  const data = rec.build;
  if (!data || !Array.isArray(data.party)) return [];
  const rows: PartyDetailRow[] = [];
  data.party.forEach((slot, i) => {
    const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
    if (!creature) return;
    const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
    const artifactTrait = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) : null;
    const statMods = slot.artifact.statSlots.filter(Boolean).map((id) => index.artModById.get(id!)?.name ?? id!);
    const trickMods = slot.artifact.trickSlots.filter(Boolean).map((id) => index.artModById.get(id!)?.name ?? id!);
    const planned = !!slot.artifact.typeId || slot.artifact.tier > 1 || slot.artifact.extraUpgrade || !!artifactTrait || statMods.length > 0 || trickMods.length > 0;
    const typeName = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId)?.name ?? slot.artifact.typeId : null;
    const artifactLine = planned
      ? `Artifact: ${typeName ?? 'No type'} · Tier ${slot.artifact.tier}${slot.artifact.extraUpgrade ? ' · extra upgrade' : ''}${artifactTrait ? ` · Trait: ${artifactTrait.name}` : ''}${statMods.length ? ` · Stats: ${statMods.join(', ')}` : ''}${trickMods.length ? ` · Tricks: ${trickMods.join(', ')}` : ''}`
      : 'Artifact: none planned';
    const gemLines = slot.gems
      .filter((g) => !!g.spellId)
      .map((g) => {
        const spellName = index.spellById.get(g.spellId!)?.name ?? g.spellId!;
        const props = g.propertyIds.filter(Boolean).map((pid) => index.gemPropById.get(pid!)?.name ?? pid!);
        return `${spellName} (T${g.tier}${props.length ? ` · ${props.join(', ')}` : ''})`;
      });
    const netherTraits = slot.nether.enabled ? slot.nether.traitIds.filter(Boolean).map((id) => index.traitById.get(id!)?.name ?? id!) : [];
    const netherSpells = slot.nether.enabled ? slot.nether.spellIds.filter(Boolean).map((id) => index.spellById.get(id!)?.name ?? id!) : [];
    const netherLine = slot.nether.enabled && (netherTraits.length > 0 || netherSpells.length > 0)
      ? `Nether: ${netherTraits.length ? netherTraits.join(', ') : 'no trait targets'}${netherSpells.length ? ` · Spells: ${netherSpells.join(', ')}` : ''}`
      : null;
    const relicPlan = data.relics.find((r) => r.bearer === i && r.relicId);
    const relic = relicPlan && relicPlan.relicId ? index.relicById.get(relicPlan.relicId) : null;
    const relicLine = relic ? `Relic: ${relic.name}${relicPlan?.rank && relicPlan.rank > 1 ? ` (rank ${relicPlan.rank})` : ''}` : null;
    rows.push({
      slot: i + 1,
      creature: { name: creature.name, sprite: creature.sprite, klass: creature.klass },
      fusionName: fusion?.name ?? null,
      fusionTrait: fusion ? index.traitById.get(fusion.traitId)?.name ?? null : null,
      artifactLine,
      gemLines,
      netherLine,
      relicLine,
      notes: slot.notes,
    });
  });
  return rows;
}

function computeTeamFacts(rec: SharedBuildRecord, data: Parameters<typeof selectedPerksInOrder>[1], index: DataIndexes): { label: string; value: string }[] {
  const b = rec.build;
  if (!b) return [];
  const facts: { label: string; value: string }[] = [{ label: 'Specialization', value: sharedSpecLabel(rec) }];
  const perks = selectedPerksInOrder(b, data).map(({ perk, rank, orderIndex }) => `${orderIndex + 1}. ${perk.name} ${rank}/${perk.ranks}`);
  if (perks.length > 0) facts.push({ label: 'Perks', value: perks.join('; ') });
  const anointments = b.anointments.map((id) => index.perkById.get(id)?.name ?? id);
  facts.push({ label: 'Anointments', value: anointments.length ? anointments.join(', ') : 'None' });
  const relicFacts = b.relics
    .filter((r) => r.relicId)
    .map((r, i) => {
      const slot = (r.bearer ?? i) + 1;
      const name = index.relicById.get(r.relicId!)?.name ?? r.relicId!;
      return `Slot ${slot}: ${name}${r.rank > 1 ? ` (rank ${r.rank})` : ''}`;
    });
  facts.push({ label: 'Relics', value: relicFacts.length ? relicFacts.join('; ') : 'None' });
  const cardFacts = Object.entries(b.cardTargets)
    .filter(([, tier]) => tier > 0)
    .map(([cardId, tier]) => `${index.cardById.get(cardId)?.family ?? cardId} (Tier ${tier})`);
  facts.push({ label: 'Cards', value: cardFacts.length ? cardFacts.join('; ') : 'None' });
  const guildFacts = Object.entries(b.guildTargets)
    .filter(([, rank]) => rank > 0)
    .map(([guildId, rank]) => `${data.reference.guilds.find((g) => g.id === guildId)?.name ?? guildId} (Rank ${rank})`);
  facts.push({ label: 'Guilds', value: guildFacts.length ? guildFacts.join('; ') : 'None' });
  return facts;
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export function SharedBuildPage() {
  const params = useParams<{ slug?: string }>();
  const rawParam = params.slug ?? '';
  const routeKey = useMemo(() => {
    try { return decodeURIComponent(rawParam).trim(); } catch { return rawParam.trim(); }
  }, [rawParam]);
  const { data, index } = useAppData();
  const { builds, importBuild } = useBuilds();
  const navigate = useNavigate();

  const seedShared = useMemo(() => sharedBuildsOf(data), [data]);
  const [liveShared, setLiveShared] = useState<SharedBuildRecord[]>([]);
  const shared = useMemo(() => mergeSharedBuilds(seedShared, liveShared), [seedShared, liveShared]);
  const approved = useMemo(() => findApprovedSharedRecord(shared, routeKey), [shared, routeKey]);

  const [receipts, setReceipts] = useState<SubmissionReceipt[]>(() => loadReceipts());
  useEffect(() => { setReceipts(loadReceipts()); }, [routeKey]);
  const localReceipt = useMemo(() => findLocalReceiptForRoute(receipts, routeKey, approved), [receipts, routeKey, approved]);
  const [cachedPendingList, setCachedPendingList] = useState<PendingSubmission[]>(() => readAtlasPendingCache()?.pending ?? []);
  const cachedPending = useMemo(() => findCachedPending(cachedPendingList, routeKey), [cachedPendingList, routeKey]);

  const [apiBase, setApiBase] = useState<string | null>(null);
  const [siteKey, setSiteKey] = useState('');
  useEffect(() => {
    let cancelled = false;
    getIruApiConfig()
      .then((cfg) => {
        if (cancelled) return;
        setApiBase(cfg.apiBaseUrl);
        if (cfg.turnstileSiteKey) setSiteKey(cfg.turnstileSiteKey);
      })
      .catch(() => { if (!cancelled) setApiBase(''); });
    return () => { cancelled = true; };
  }, []);
  useEffect(() => {
    if (!apiBase) return;
    let cancelled = false;
    checkAtlasHealth({ apiBaseUrl: apiBase })
      .then((health) => {
        if (cancelled) return;
        if (health.ok && health.turnstileSiteKey) setSiteKey((cur) => cur || health.turnstileSiteKey!);
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [apiBase]);

  const [retryNonce, setRetryNonce] = useState(0);

  // Live approved builds: merge the Worker approved feed with the bundled shard so routes
  // like /shared/<live-slug> resolve published submissions.
  useEffect(() => {
    if (!apiBase) return undefined;
    let cancelled = false;
    fetchLiveSharedBuilds({ apiBaseUrl: apiBase, index })
      .then((records) => { if (!cancelled && records) setLiveShared(records); })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [apiBase, index, retryNonce]);
  const [detail, setDetail] = useState<AtlasSubmissionDetail | null>(null);
  const [detailState, setDetailState] = useState<'idle' | 'loading' | 'ready' | 'error' | 'not_found'>('idle');
  const [detailOffline, setDetailOffline] = useState(false);
  const detailReqRef = useRef(0);

  useEffect(() => {
    setDetail(null);
    setDetailState('idle');
    setDetailOffline(false);
    setCachedPendingList(readAtlasPendingCache()?.pending ?? []);
  }, [routeKey]);

  const detailLookupKey = approved
    ? (approved.submissionId?.trim() || approved.slug?.trim() || routeKey)
    : routeKey;

  useEffect(() => {
    if (apiBase === null) return;
    if (!apiBase) { setDetailState('idle'); return; }
    const lookup = detailLookupKey.trim();
    if (!lookup) return;
    const reqId = ++detailReqRef.current;
    setDetailState('loading');
    setDetailOffline(false);
    fetchAtlasSubmission(lookup, { apiBaseUrl: apiBase, refresh: retryNonce > 0 })
      .then((res) => {
        if (detailReqRef.current !== reqId) return;
        if (res.ok) {
          setDetail(res.data);
          setDetailState('ready');
          setDetailOffline(res.stale);
          setReceipts((prev) => {
            let changed = false;
            const next = prev.map((receipt) => {
              if (receipt.id !== res.data.id && receipt.id !== lookup) return receipt;
              const merged = mergeReceiptWithSubmission(receipt, res.data);
              if (merged.status !== receipt.status || merged.reviewerNote !== receipt.reviewerNote || merged.slug !== receipt.slug || merged.revision !== receipt.revision) {
                changed = true;
              }
              return merged;
            });
            if (changed) saveReceipts(next);
            return changed ? next : prev;
          });
        } else if (res.disabled) {
          setDetailState('idle');
        } else if (res.error === 'not_found' || res.status === 404) {
          setDetailState('not_found');
        } else {
          setDetailState('error');
        }
      })
      .catch(() => { if (detailReqRef.current === reqId) setDetailState('error'); });
  }, [apiBase, detailLookupKey, retryNonce]);

  // Live votes for approved builds (id-based primary, legacy issue fallback).
  const [liveVotes, setLiveVotes] = useState<Record<string, AtlasVoteEntry>>({});
  const [votesState, setVotesState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const approvedIds = useMemo(() => {
    if (!approved) return [] as string[];
    return [approved.submissionId, approved.slug]
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim());
  }, [approved]);
  const approvedIssue = approved && typeof approved.issueNumber === 'number' && approved.issueNumber > 0
    ? approved.issueNumber
    : null;

  useEffect(() => {
    if (apiBase === null) return;
    if (!apiBase || !approved) { setVotesState('idle'); return; }
    if (approvedIds.length === 0 && approvedIssue == null) { setVotesState('idle'); return; }
    let cancelled = false;
    setVotesState('loading');
    let anyOk = false;
    const tasks: Promise<void>[] = [];
    if (approvedIds.length > 0) {
      tasks.push(fetchAtlasVotesByIds(approvedIds, { apiBaseUrl: apiBase, refresh: retryNonce > 0 })
        .then((map) => {
          if (cancelled || !map) return;
          anyOk = true;
          setLiveVotes((prev) => ({ ...prev, ...map }));
        })
        .catch(() => {}));
    }
    if (approvedIssue != null) {
      tasks.push(fetchAtlasVotes([approvedIssue], { apiBaseUrl: apiBase, refresh: retryNonce > 0 })
        .then((map) => {
          if (cancelled || !map) return;
          anyOk = true;
          setLiveVotes((prev) => ({ ...prev, ...map }));
        })
        .catch(() => {}));
    }
    Promise.all(tasks).then(() => {
      if (cancelled) return;
      setVotesState(anyOk ? 'ready' : 'error');
    });
    return () => { cancelled = true; };
  }, [apiBase, approved, approvedIds, approvedIssue, retryNonce]);

  // Vote state
  const [voteOverride, setVoteOverride] = useState<VoteView | null>(null);
  const [ballot, setBallot] = useState<AtlasBallotState | null>(null);
  const [ballotLoadedFor, setBallotLoadedFor] = useState<string | null>(null);
  const [myVote, setMyVote] = useState<'up' | 'down' | null>(null);
  const [myReaction, setMyReaction] = useState<string | null>(null);
  const [votingBusy, setVotingBusy] = useState(false);
  const [voteError, setVoteError] = useState<string | null>(null);
  const [voteNotice, setVoteNotice] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  useEffect(() => {
    setVoteOverride(null);
    setVoteError(null);
    setVoteNotice(null);
  }, [routeKey]);

  // Stable ballot/vote target: approved records keep their submission id/slug even after
  // live detail loads; pending/local routes prefer the backend submission id when known.
  const voteTargetId = approved
    ? (approved.submissionId?.trim() || approved.slug?.trim() || detail?.id || routeKey || null)
    : (detail?.id
      || localReceipt?.id
      || cachedPending?.submissionId
      || (cachedPending ? pendingKey(cachedPending) : null)
      || routeKey
      || null);

  useEffect(() => {
    const saved = voteTargetId ? loadAtlasBallot(voteTargetId) : null;
    setBallot(saved);
    setMyVote(saved?.vote ?? null);
    setMyReaction(saved?.reaction ?? null);
    setBallotLoadedFor(voteTargetId);
  }, [voteTargetId]);

  const castVote = async (nextVote: 'up' | 'down' | null, nextReaction: string | null) => {
    if (!apiBase || !voteTargetId || votingBusy) return;
    setVotingBusy(true);
    setVoteError(null);
    setVoteNotice(null);
    try {
      const res = await castAtlasVote(voteTargetId, {
        vote: nextVote,
        reaction: nextReaction,
        ballotToken: ballot?.token,
        turnstileToken: turnstileToken ?? undefined,
      }, { apiBaseUrl: apiBase });
      if (!res.ok) {
        if (res.error === 'invalid_ballot' || res.status === 401) {
          clearAtlasBallot(voteTargetId);
          setBallot(null);
          setTurnstileToken(null);
          setVoteError('Your vote session expired — click again to vote.');
        } else {
          setVoteError(`Could not save vote (${humanizeVoteError(res.error)}).`);
        }
        if (/turnstile/i.test(res.error) && siteKey) {
          setTurnstileToken(null);
          setTurnstileReset((n) => n + 1);
        }
        return;
      }
      const token = res.data.ballotToken || ballot?.token || '';
      const savedVote = res.data.ballot ? res.data.ballot.vote : nextVote;
      const savedReaction = res.data.ballot ? res.data.ballot.reaction : nextReaction;
      if (token) {
        const nextBallot: AtlasBallotState = { token, vote: savedVote, reaction: savedReaction };
        setBallot(nextBallot);
        saveAtlasBallot(voteTargetId, nextBallot);
      }
      setMyVote(savedVote);
      setMyReaction(savedReaction);
      setVoteOverride(voteViewFromRaw(res.data.votes, 'live'));
      invalidateAtlasPendingCache();
      setVoteNotice('Vote saved.');
      if (siteKey) {
        setTurnstileToken(null);
        setTurnstileReset((n) => n + 1);
      }
    } catch {
      setVoteError('Could not save vote (network unavailable).');
    } finally {
      setVotingBusy(false);
    }
  };

  // Saved-copy state
  const [savedCopyId, setSavedCopyId] = useState<string | null>(null);
  useEffect(() => { setSavedCopyId(null); }, [routeKey]);
  const [resetCopyProgress, setResetCopyProgress] = useState(false);
  useEffect(() => { setResetCopyProgress(false); }, [routeKey]);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 2600);
    return () => window.clearTimeout(t);
  }, [notice]);

  // ---- Derived view model ----
  const build = approved?.build ?? detail?.build ?? cachedPending?.build ?? localReceipt?.snapshot?.build ?? null;
  const preview = detail?.preview ?? cachedPending?.preview ?? null;

  const statusId = approved ? (detail?.status && detail.status !== 'in_review' && detail.status !== 'needs_changes' && detail.status !== 'declined' ? detail.status : 'approved') : normalizeAtlasStatus(detail?.status ?? localReceipt?.status ?? cachedPending?.status ?? 'in_review');
  const statusLabel = approved ? 'Approved' : (localReceipt && !detail ? backendStatusLabel(localReceipt.status ?? 'in_review') : backendStatusLabel(statusId));

  const title = approved?.name
    || detail?.meta.title
    || preview?.title
    || preview?.name
    || localReceipt?.title
    || cachedPending?.title
    || 'Shared build';

  const credit = approved?.author
    || detail?.meta.credit
    || preview?.credit
    || localReceipt?.snapshot?.meta.credit
    || (cachedPending ? cachedPending.author : '')
    || 'Unknown submitter';

  const spec = approved
    ? { id: approved.specId, name: sharedSpecLabel(approved) }
    : pendingSpecInfo(preview, build?.specializationId ?? null, index);

  const rawEra = approved?.stage
    || detail?.meta.era
    || preview?.stage
    || localReceipt?.snapshot?.meta.era
    || '';
  const eraInfo = rawEra ? stageFilterFor(rawEra) : null;
  const eraLabel = approved?.stageLabel || eraInfo?.label || '';

  const rd = approved?.rd
    ?? detail?.meta.realmDepth
    ?? preview?.testedRd
    ?? preview?.rd
    ?? localReceipt?.snapshot?.meta.realmDepth
    ?? null;

  const tags = (approved?.tags
    ?? detail?.meta.tags
    ?? preview?.tags
    ?? localReceipt?.snapshot?.meta.tags
    ?? []).filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0);

  const summary = (approved?.description
    || detail?.meta.summary
    || preview?.summary
    || preview?.description
    || localReceipt?.snapshot?.meta.summary
    || '').trim();

  const strategy = (approved?.setup
    || detail?.meta.strategy
    || preview?.strategy
    || localReceipt?.snapshot?.meta.strategy
    || '').trim();

  const commentary = preview?.commentary ?? {};
  const turnOrder = (approved?.turnOrder || detail?.meta.turnOrder || commentaryText(commentary.turnOrder) || localReceipt?.snapshot?.meta.turnOrder || '').trim();
  const macros = (approved?.macros || detail?.meta.macros || commentaryText(commentary.macros) || localReceipt?.snapshot?.meta.macros || '').trim();
  const statPriorities = (approved?.statPriorities || detail?.meta.statPriorities || commentaryText(commentary.statPriorities) || localReceipt?.snapshot?.meta.statPriorities || '').trim();

  const reviewer = approved?.reviewer || detail?.reviewer || null;
  const reviewerNote = (approved?.reviewerNote || detail?.reviewerNote || localReceipt?.reviewerNote || '').trim();
  const approvedDate = approved?.approvedAt || detail?.approvedAt || null;
  const submittedDate = detail?.createdAt || cachedPending?.createdAt || localReceipt?.createdAt || null;

  const revisionNumber = approved?.publishedRevision
    ?? detail?.publishedRevision
    ?? detail?.revision
    ?? localReceipt?.revision
    ?? (cachedPending?.revision ?? null);
  const supersedes = (approved?.supersedes
    ?? detail?.supersedes
    ?? localReceipt?.supersedes
    ?? cachedPending?.supersedes
    ?? '').trim();

  const tiles = useMemo(() => {
    if (approved) return sharedPartyTiles(approved, index);
    if (build) return buildPartyTiles(build.party ?? [], index);
    if (preview) return pendingPartyTiles(preview, index);
    return null;
  }, [approved, build, preview, index]);

  const computedEvidence = useMemo<SharedBuildEvidence | null>(() => {
    if (hasUsableEvidence(approved?.evidence)) return approved!.evidence!;
    if (hasUsableEvidence(detail?.evidence)) return detail!.evidence!;
    if (hasUsableEvidence(cachedPending?.evidence)) return cachedPending!.evidence!;
    if (build) return computeSimulatedEvidence(data, build, { index });
    return null;
  }, [approved, detail, cachedPending, build, data, index]);

  const voteSource = useMemo<VoteView | null>(() => {
    if (voteOverride) return voteOverride;
    if (detail?.votes && !detail.votes.error) return voteViewFromRaw(detail.votes, 'live');
    if (approved) {
      const live = liveVotes[approved.submissionId ?? ''] ?? liveVotes[approved.slug ?? ''] ?? (approvedIssue != null ? liveVotes[String(approvedIssue)] : null);
      if (live && !live.error) return voteViewFromRaw(live, 'live');
      const snap = snapshotVoteForRecord(approved);
      if (snap) return snap;
      if (live) return voteViewFromRaw(live, 'live');
      return null;
    }
    if (detail?.votes) return voteViewFromRaw(detail.votes, 'live');
    if (cachedPending?.votes) return voteViewFromRaw(cachedPending.votes, 'live');
    return null;
  }, [voteOverride, detail, approved, liveVotes, approvedIssue, cachedPending]);

  const copyBuild = approved?.build ?? build;
  const canSaveCopy = !!copyBuild && !!copyBuild.party;
  const copyHasProgress = (copyBuild?.acquisitionDone?.length ?? 0) > 0;
  const acqTasks = useMemo(
    () => (copyBuild && copyBuild.party ? buildAcquisitionTasks(copyBuild, data, index) : []),
    [copyBuild, data, index],
  );
  const acqGroups = useMemo(
    () => ACQUISITION_CATEGORIES.map((category) => ({
      category,
      label: ACQUISITION_CATEGORY_LABELS[category],
      tasks: acqTasks.filter((task) => task.category === category),
    })).filter((group) => group.tasks.length > 0),
    [acqTasks],
  );

  const saveCopy = () => {
    if (!copyBuild) return;
    const source = approved ? sharedBuildEntry(approved).build : copyBuild;
    const baseName = ((approved?.buildName || source.name || 'Shared build').trim() || 'Shared build');
    const existing = new Set(builds.map((b) => b.name.toLowerCase()));
    let name = baseName;
    let n = 2;
    while (existing.has(name.toLowerCase())) {
      name = `${baseName} (${n})`;
      n += 1;
    }
    const copied = { ...source, name };
    const created = importBuild(
      resetCopyProgress
        ? clearAcquisitionDone(copied)
        : copied,
    );
    setSavedCopyId(created.id);
    setNotice(`Saved “${created.name}” to Builds.`);
  };

  const copyLink = async () => {
    const ref = approved ? sharedBuildRef(approved) : (detail?.slug || routeKey);
    const ok = await copyTextToClipboard(sharedPageUrl(ref));
    setNotice(ok ? 'Link copied.' : 'Clipboard blocked — copy the address bar URL.');
  };

  const retry = () => {
    setDetailState('idle');
    setDetailOffline(false);
    setVotesState('idle');
    setVoteError(null);
    setVoteNotice(null);
    setVoteOverride(null);
    setCachedPendingList(readAtlasPendingCache()?.pending ?? []);
    setRetryNonce((n) => n + 1);
  };

  // ---- Not found ----
  const hasSnapshotSource = !!approved || !!detail || !!localReceipt || !!cachedPending;
  if (!hasSnapshotSource) {
    if (apiBase === null || detailState === 'loading' || (!!apiBase && detailState === 'idle')) {
      return (
        <div className="shared-page">
          <div className="page-wrap shared-wrap">
            <p className="shared-loading" role="status">Loading shared build…</p>
          </div>
        </div>
      );
    }
    if (detailState === 'error') {
      return (
        <div className="shared-page">
          <div className="page-wrap shared-wrap">
            <section className="obs-panel shared-missing" role="alert">
              <WifiOff size={18} aria-hidden="true" />
              <div>
                <h1>Submission unavailable</h1>
                <p>Could not load this submission from the backend. Check your connection and retry.</p>
              </div>
              <span className="shared-snapshot-chip-wrap">
                <button type="button" className="btn btn-sm btn-gold shared-retry-btn" onClick={retry}>
                  <RefreshCw size={12} aria-hidden="true" /> Retry
                </button>
                <Link to="/?tab=shared" className="btn btn-sm btn-ghost">
                  <ChevronLeft size={13} aria-hidden="true" /> Shared builds
                </Link>
              </span>
            </section>
          </div>
        </div>
      );
    }
    return (
      <div className="shared-page">
        <div className="page-wrap shared-wrap">
          <section className="obs-panel shared-missing" role="alert">
            <AlertTriangle size={18} aria-hidden="true" />
            <div>
              <h1>Build not found</h1>
              <p>{apiBase ? 'This link is not a known shared build or in-review submission.' : 'This link is not in the bundled shared snapshot. Live submissions need the configured backend.'}</p>
            </div>
            <Link to="/?tab=shared" className="btn btn-sm btn-primary">
              <ChevronLeft size={13} aria-hidden="true" /> Shared builds
            </Link>
          </section>
        </div>
      </div>
    );
  }

  // ---- Offline/snapshot chip ----
  const backendConfigured = !!apiBase;
  const anyNetworkError = backendConfigured && (detailState === 'error' || detailOffline || (!!approved && votesState === 'error' && !detail?.votes));
  const showOfflineRetry = anyNetworkError || (backendConfigured && !approved && detailState === 'not_found' && !!localReceipt?.snapshot);
  const showSnapshotBadge = !backendConfigured || showOfflineRetry || detailOffline || (!!approved && detailState === 'not_found');
  // Voting is only possible on live non-terminal submissions; once a ballot token exists
  // the Worker skips Turnstile for later votes/reactions, so the widget is not needed.
  const votableStatus = statusId === 'pending' || statusId === 'in_review' || statusId === 'approved';
  const votingEnabled = !!apiBase && !!voteTargetId && votableStatus && detailState === 'ready' && !detailOffline;
  const needsTurnstile = votingEnabled && !!siteKey && ballotLoadedFor === voteTargetId && !ballot?.token;
  const snapshotChip = (
    <span className="shared-snapshot-chip-wrap">
      <span className={`shared-snapshot-chip${showOfflineRetry ? ' is-offline' : ''}`}>
        {showOfflineRetry ? <WifiOff size={11} aria-hidden="true" /> : <ShieldCheck size={11} aria-hidden="true" />}
        {showOfflineRetry ? 'Offline snapshot' : 'Snapshot'}
        <span className="sr-only">
          {showOfflineRetry
            ? ' — live backend unreachable; showing the last saved snapshot.'
            : ' — showing saved snapshot data; live actions are unavailable.'}
        </span>
      </span>
      {showOfflineRetry && (
        <button
          type="button"
          className="btn btn-sm btn-ghost shared-retry-btn"
          onClick={retry}
          disabled={detailState === 'loading'}
          aria-label="Retry loading the latest status and votes"
        >
          <RefreshCw size={11} aria-hidden="true" /> {detailState === 'loading' ? 'Retrying…' : 'Retry'}
        </button>
      )}
    </span>
  );

  const partyRows = approved ? buildPartyDetailRows(approved, index) : [];
  const teamFacts = approved ? computeTeamFacts(approved, data, index) : [];
  const sourceUrl = safeHttpsUrl(approved?.sourceUrl);
  const plannerUrl = safeHttpsUrl(approved?.plannerUrl);
  const submissionId = detail?.id ?? (localReceipt && !localReceipt.issueUrl ? localReceipt.id : approved?.submissionId) ?? cachedPending?.submissionId ?? '—';
  // Details & sources only carries record facts not already shown in the hero or side card.
  const recordFacts: { label: string; value: string }[] = [];
  if (revisionNumber != null) recordFacts.push({ label: 'Revision', value: `v${revisionNumber}` });
  if (supersedes) recordFacts.push({ label: 'Supersedes', value: supersedes });

  const isPendingLike = !approved;
  const pendingTiles = !tiles && preview ? pendingPartyTiles(preview, index) : null;
  const shownTiles = tiles ?? pendingTiles;
  const previewOnly = !build && !!preview;

  return (
    <div className="shared-page">
      <div className="page-wrap shared-wrap">
        <nav className="shared-crumb" aria-label="Breadcrumb">
          <Link to="/?tab=shared" className="shared-back-link">
            <ChevronLeft size={13} aria-hidden="true" /> Shared builds
          </Link>
          {apiBase !== null && showSnapshotBadge && snapshotChip}
        </nav>

        <header className="shared-hero obs-panel">
          <div className="shared-hero-main">
            <div className="shared-hero-badges">
              <span className={`shared-status-chip is-${approved ? 'approved' : normalizeAtlasStatus(detail?.status ?? localReceipt?.status ?? cachedPending?.status ?? 'in_review')}`}>
                {approved ? <ShieldCheck size={11} aria-hidden="true" /> : <Info size={11} aria-hidden="true" />}
                {statusLabel}
              </span>
              {approved && <RevisionBadge rec={approved} />}
              {!approved && typeof revisionNumber === 'number' && revisionNumber > 1 && (
                <span className="shared-rev-tag"><History size={10} aria-hidden="true" /> Revision {revisionNumber}</span>
              )}
              {!approved && supersedes && <span className="shared-rev-tag">supersedes {supersedes}</span>}
              {eraInfo && <span className={`stage-tag stage-${eraInfo.id}`}>{eraLabel || eraInfo.label}</span>}
              {rd != null && <span className="depth-tag"><span className="sr-only">Reported Realm Depth </span>RD {rd}</span>}
              {(approved?.experimental || preview?.experimental) && <span className="shared-exp-tag">Experimental</span>}
            </div>
            <h1 className="shared-title">{title}</h1>
            <div className="shared-meta-line">
              {spec.id ? <GameIcon kind="spec" id={spec.id} size={16} label={spec.name} /> : null}
              <strong className="shared-spec-name">{spec.name}</strong>
              <span className="shared-meta-sep">·</span>
              <span>Submitted by <strong>{credit}</strong></span>
              {approvedDate && (
                <>
                  <span className="shared-meta-sep">·</span>
                  <span>Approved {formatDate(approvedDate)}</span>
                </>
              )}
              {!approvedDate && submittedDate && (
                <>
                  <span className="shared-meta-sep">·</span>
                  <span>Submitted {formatDate(submittedDate)}</span>
                </>
              )}
            </div>
            {tags.length > 0 && (
              <div className="shared-tags">
                {tags.map((tag) => <span className="shared-tag" key={tag}>{tagLabel(tag)}</span>)}
              </div>
            )}
          </div>
          <div className="shared-hero-actions">
            {canSaveCopy && (
              savedCopyId ? (
                <Link to={`/build/${savedCopyId}`} className="btn btn-primary shared-primary-btn shared-open-editor-btn">
                  Open in editor <ArrowRight size={14} aria-hidden="true" />
                </Link>
              ) : (
                <button type="button" className="btn btn-primary shared-primary-btn shared-save-copy-btn" onClick={saveCopy}>
                  <Save size={14} aria-hidden="true" /> Save a copy
                </button>
              )
            )}
            {canSaveCopy && !savedCopyId && copyHasProgress && (
              <label className="shared-acq-reset-opt">
                <input
                  type="checkbox"
                  checked={resetCopyProgress}
                  onChange={(e) => setResetCopyProgress(e.target.checked)}
                />
                <span>Reset acquisition progress</span>
              </label>
            )}
            <button type="button" className="btn btn-sm btn-ghost shared-copy-link-btn" onClick={() => void copyLink()}>
              <Copy size={12} aria-hidden="true" /> Copy link
            </button>
          </div>
        </header>

        <VotingBar
          submissionId={voteTargetId}
          vote={voteSource}
          apiEnabled={votingEnabled}
          myVote={myVote}
          myReaction={myReaction}
          busy={votingBusy}
          error={voteError}
          notice={voteNotice}
          onVote={(next) => void castVote(next, myReaction)}
          onReaction={(next) => void castVote(myVote, next)}
          turnstileSlot={needsTurnstile ? (
            <TurnstileBox key={voteTargetId ?? routeKey} siteKey={siteKey} onToken={setTurnstileToken} resetKey={turnstileReset} />
          ) : undefined}
        />

        {reviewerNote && (
          <section className={`shared-reviewer-note is-${approved ? 'approved' : normalizeAtlasStatus(detail?.status ?? localReceipt?.status ?? 'in_review')}`} aria-label="Reviewer note">
            <span className="shared-reviewer-note-cap">Reviewer note{reviewer ? ` · ${reviewer}` : ''}</span>
            <p>{reviewerNote}</p>
          </section>
        )}

        <div className="shared-grid">
          <main className="shared-main-col">
            <section className="shared-card obs-panel shared-party-card" aria-label="Party">
              <div className="shared-card-head">
                <h2>Party</h2>
                <span className="shared-card-meta">
                  {shownTiles ? `${shownTiles.filter((t) => t.name).length}/6 creatures` : 'No party preview'}
                </span>
              </div>
              {shownTiles ? (
                <PartyLineup tiles={shownTiles} label={`Party for ${title}`} />
              ) : (
                <p className="shared-muted">No party preview is available for this submission.</p>
              )}
            </section>

            {(summary || strategy || turnOrder || macros || statPriorities) && (
              <section className="shared-card obs-panel shared-about-card" aria-label="Overview">
                <div className="shared-card-head">
                  <h2>Overview</h2>
                  {previewOnly && <span className="shared-card-meta">Preview only</span>}
                </div>
                {summary && <p className="shared-summary">{summary}</p>}
                {strategy && (
                  <div className="shared-block">
                    <h3>Strategy &amp; game plan</h3>
                    <p>{strategy}</p>
                  </div>
                )}
                {(turnOrder || macros || statPriorities) && (
                  <div className="shared-detail-grid">
                    {turnOrder && (
                      <div className="shared-block">
                        <h3>Turn order</h3>
                        <p>{turnOrder}</p>
                      </div>
                    )}
                    {macros && (
                      <div className="shared-block">
                        <h3>Macros</h3>
                        <p>{macros}</p>
                      </div>
                    )}
                    {statPriorities && (
                      <div className="shared-block">
                        <h3>Stat priorities</h3>
                        <p>{statPriorities}</p>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {computedEvidence ? (
              <div className="shared-card obs-panel shared-evidence-card">
                <EvidenceCharts evidence={computedEvidence} />
              </div>
            ) : (
              <section className="shared-card obs-panel shared-evidence-empty" aria-label="Simulated evidence">
                <div className="shared-card-head">
                  <h2>Simulated evidence</h2>
                  <span className="ev-kind">Simulated</span>
                </div>
                <p className="shared-muted">Evidence appears once the build is readable.</p>
              </section>
            )}

            {approved && <RevisionTimeline rec={approved} />}
            {!approved && ((detail?.revisionHistory?.length ?? 0) > 0 || (typeof revisionNumber === 'number' && revisionNumber > 1) || !!supersedes) && (
              <section className="rev-timeline shared-card obs-panel" aria-label="Revision timeline">
                <div className="rev-timeline-head">
                  <h3>Revision timeline</h3>
                </div>
                <ol className="rev-timeline-list">
                  {(detail?.revisionHistory ?? [])
                    .filter((entry) => entry && entry.revision !== (revisionNumber ?? 1))
                    .map((entry, i) => (
                      <li key={`${entry.revision}-${entry.submissionId ?? i}`} className="rev-timeline-item">
                        <span className="rev-timeline-dot" aria-hidden="true" />
                        <span className="rev-timeline-card">
                          <strong>v{entry.revision}</strong>
                          {entry.title && <span className="rev-timeline-title">{entry.title}</span>}
                          {entry.approvedAt && <span className="rev-timeline-date">{formatDate(entry.approvedAt)}</span>}
                          {entry.supersedes && <span className="rev-timeline-super">supersedes {entry.supersedes}</span>}
                        </span>
                      </li>
                    ))}
                  <li className="rev-timeline-item is-current">
                    <span className="rev-timeline-dot" aria-hidden="true" />
                    <span className="rev-timeline-card">
                      <strong>v{revisionNumber ?? 1}</strong>
                      <span className="rev-timeline-current">current</span>
                      {supersedes && <span className="rev-timeline-super">supersedes {supersedes}</span>}
                    </span>
                  </li>
                </ol>
              </section>
            )}

            <details className="shared-details obs-panel">
              <summary>
                <span>Details &amp; sources</span>
                <span className="shared-details-hint">Party loadout, team rules, provenance</span>
              </summary>
              <div className="shared-details-body">
                {partyRows.length > 0 && (
                  <section className="shared-section">
                    <h3>Party loadout</h3>
                    <ul className="lib-party-list">
                      {partyRows.map((row) => (
                        <li key={row.slot}>
                          <span className="lib-party-slot">Slot {row.slot}</span>
                          <CreatureSprite name={row.creature.name} sprite={row.creature.sprite} klass={row.creature.klass} size="xs" />
                          <span className="lib-party-main">
                            <span>
                              <strong>{row.creature.name}</strong>
                              {row.fusionName ? <> fused with <strong>{row.fusionName}</strong>{row.fusionTrait ? <em> ({row.fusionTrait})</em> : null}</> : null}
                            </span>
                            <span className="lib-party-sub">{row.artifactLine}</span>
                            {row.gemLines.length > 0 && <span className="lib-party-sub">Spell Gems: {row.gemLines.join('; ')}</span>}
                            {row.netherLine && <span className="lib-party-sub">{row.netherLine}</span>}
                            {row.relicLine && <span className="lib-party-sub">{row.relicLine}</span>}
                            {row.notes && <span className="lib-party-sub lib-party-slot-notes">Slot notes: {row.notes}</span>}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                {teamFacts.length > 0 && (
                  <section className="shared-section">
                    <h3>Team setup</h3>
                    <dl className="preset-facts shared-facts">
                      {teamFacts.map((fact) => (
                        <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>
                      ))}
                    </dl>
                  </section>
                )}

                <section className="shared-section">
                  <h3>Sources</h3>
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
                    <p className="lib-detail-prov">No external source link provided.</p>
                  )}
                  {recordFacts.length > 0 && (
                    <dl className="preset-facts shared-facts shared-record-facts">
                      {recordFacts.map((fact) => (
                        <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value || '—'}</dd></div>
                      ))}
                    </dl>
                  )}
                </section>
              </div>
            </details>
            {acqGroups.length > 0 && (
              <section className="shared-card obs-panel shared-acq-card" aria-label="Acquisition how-to">
                <div className="shared-card-head">
                  <h2>Acquisition how-to</h2>
                  <span className="shared-card-meta">{acqTasks.length} item{acqTasks.length === 1 ? '' : 's'}</span>
                </div>
                <p className="shared-muted">
                  How to get every piece of this build — generated from the same snapshot sourcing data as the
                  Playbook and the unified Acquisition checklist.
                </p>
                <div className="shared-acq-groups">
                  {acqGroups.map((group) => (
                    <details key={group.category} className="shared-acq-group">
                      <summary>
                        {group.label} <span className="shared-acq-count">{group.tasks.length}</span>
                      </summary>
                      <ul className="shared-acq-list">
                        {group.tasks.map((task) => (
                          <li key={task.id} className="shared-acq-item">
                            <details>
                              <summary>
                                <strong>{task.title}</strong>
                                {task.qty ? <span className="shared-acq-qty">{task.qty}</span> : null}
                                <span className="shared-acq-where">{task.where}</span>
                              </summary>
                              <div className="shared-acq-body">
                                <p className="shared-acq-meta">
                                  {[task.cost, task.gate].filter(Boolean).join(' · ')}
                                </p>
                                {task.steps.length > 0 && (
                                  <ul className="shared-acq-steps">
                                    {task.steps.map((step) => <li key={step}>{step}</li>)}
                                  </ul>
                                )}
                                {task.prerequisites.length > 0 && (
                                  <p className="shared-acq-meta">Requires: {task.prerequisites.join(' · ')}</p>
                                )}
                                <p className="shared-acq-meta">
                                  Source: {task.sourceSummary.length > 0
                                    ? task.sourceSummary.map((s) => s.label).join(', ')
                                    : 'Unknown — no source claim recorded in the snapshot'}
                                </p>
                              </div>
                            </details>
                          </li>
                        ))}
                      </ul>
                    </details>
                  ))}
                </div>
              </section>
            )}
          </main>

          <aside className="shared-side-col">
            <section className="shared-card obs-panel shared-status-card" aria-label="Submission details">
              <div className="shared-card-head">
                <h2>Submission</h2>
              </div>
              <dl className="preset-facts shared-facts">
                {reviewer && !reviewerNote && <div><dt>Reviewer</dt><dd>{reviewer}</dd></div>}
                <div><dt>ID</dt><dd className="mono shared-sub-id">{submissionId}</dd></div>
              </dl>
              {isPendingLike && !reviewerNote && (
                <p className="shared-side-note">Awaiting review. Published builds appear under Approved.</p>
              )}
              {approved && !canSaveCopy && (
                <p className="shared-side-note">This record has no readable build to copy.</p>
              )}
              {!apiBase && (
                <p className="shared-side-note">Offline mode — counts come from the bundled snapshot.</p>
              )}
            </section>
          </aside>
        </div>
      </div>
      {notice && (
        <div className="toast" role="status">
          <CheckCircle2 size={13} aria-hidden="true" /> {notice}
        </div>
      )}
    </div>
  );
}
