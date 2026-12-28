import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle, ArrowRight, CheckCircle2, ChevronLeft, Copy, ExternalLink, RefreshCw, Save, ShieldCheck, WifiOff,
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
import { copyTextToClipboard, sharedBuildRef, sharedPageUrl } from '../../lib/submissions';
import {
  castAtlasVote, checkAtlasHealth, clearAtlasBallot, fetchAtlasSubmission, fetchAtlasVotes, fetchAtlasVotesByIds,
  fetchLiveSharedBuilds, getIruApiConfig, loadAtlasBallot, mergeSharedBuilds, saveAtlasBallot,
  type AtlasBallotState, type AtlasSubmissionDetail, type AtlasVoteEntry,
} from '../../lib/iruApi';
import { hasUsableEvidence, computeSimulatedEvidence } from '../../lib/communityEvidence';
import type { DataIndexes, SharedBuildEvidence, SharedBuildRecord } from '../../lib/types';
import { PartyLineup, sharedPartyTiles } from './PartyStrip';
import { EvidenceCharts } from './EvidenceCharts';
import { VotingBar } from './VotingBar';
import { TurnstileBox } from './TurnstileBox';
import { RevisionBadge, RevisionTimeline } from './SharedCommunity';
import { sharedRecordCredit } from './sharedLibrary';
import {
  humanizeVoteError, snapshotVoteForRecord, tagLabel, voteViewFromRaw, type VoteView,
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

function safeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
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
// Page (approved shared builds only)
// ---------------------------------------------------------------------------

export function SharedBuildPage() {
  const params = useParams<{ slug?: string }>();
  const rawParam = params.slug ?? '';
  const routeKey = useMemo(() => {
    try { return decodeURIComponent(rawParam).trim(); } catch { return rawParam.trim(); }
  }, [rawParam]);
  const { data, index } = useAppData();
  const { builds, importBuild } = useBuilds();

  const seedShared = useMemo(() => sharedBuildsOf(data), [data]);
  const [liveShared, setLiveShared] = useState<SharedBuildRecord[]>([]);
  const shared = useMemo(() => mergeSharedBuilds(seedShared, liveShared), [seedShared, liveShared]);
  const approved = useMemo(() => findApprovedSharedRecord(shared, routeKey), [shared, routeKey]);

  const [apiBase, setApiBase] = useState<string | null>(null);
  const [siteKey, setSiteKey] = useState('');
  const [feedState, setFeedState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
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
  // like /shared/<live-slug> resolve published submissions. Non-approved ids stay not-found.
  useEffect(() => {
    if (apiBase === null) return undefined;
    if (!apiBase) {
      setFeedState('ready');
      return undefined;
    }
    let cancelled = false;
    setFeedState('loading');
    fetchLiveSharedBuilds({ apiBaseUrl: apiBase, index })
      .then((records) => {
        if (cancelled) return;
        if (records) {
          setLiveShared(records);
          setFeedState('ready');
        } else {
          setFeedState('error');
        }
      })
      .catch(() => { if (!cancelled) setFeedState('error'); });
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
  }, [routeKey]);

  const detailLookupKey = approved
    ? (approved.submissionId?.trim() || approved.slug?.trim() || routeKey)
    : null;

  useEffect(() => {
    if (apiBase === null) return;
    if (!apiBase || !detailLookupKey) { setDetailState('idle'); return; }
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

  // Live votes for the approved build (id-based primary, legacy issue fallback).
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

  // Stable ballot target: approved records use their submission id / slug.
  const voteTargetId = approved
    ? (approved.submissionId?.trim() || approved.slug?.trim() || detail?.id || routeKey || null)
    : null;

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

  // ---- Derived view model (approved only) ----
  const build = approved?.build ?? null;
  const creditInfo = approved ? sharedRecordCredit(approved) : null;
  const credit = creditInfo?.name ?? 'Unknown submitter';
  const title = approved?.name || approved?.buildName || 'Shared build';
  const spec = {
    id: approved?.specId ?? build?.specializationId ?? null,
    name: approved ? sharedSpecLabel(approved) : 'Any specialization',
  };
  const rawEra = approved?.stage || detail?.meta.era || '';
  const eraInfo = rawEra ? stageFilterFor(rawEra) : null;
  const eraLabel = approved?.stageLabel || eraInfo?.label || '';
  const rd = approved?.rd ?? detail?.meta.realmDepth ?? null;
  const tags = (approved?.tags ?? detail?.meta.tags ?? [])
    .filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0);
  const summary = (approved?.description || detail?.meta.summary || '').trim();
  const strategy = (approved?.setup || detail?.meta.strategy || '').trim();
  const turnOrder = (approved?.turnOrder || detail?.meta.turnOrder || '').trim();
  const macros = (approved?.macros || detail?.meta.macros || '').trim();
  const statPriorities = (approved?.statPriorities || detail?.meta.statPriorities || '').trim();
  const reviewer = approved?.reviewer || detail?.reviewer || null;
  const reviewerNote = (approved?.reviewerNote || detail?.reviewerNote || '').trim();
  const approvedDate = approved?.approvedAt || detail?.approvedAt || null;
  const submittedDate = detail?.createdAt || null;
  const revisionNumber = approved?.publishedRevision ?? detail?.publishedRevision ?? detail?.revision ?? null;
  const supersedes = (approved?.supersedes ?? detail?.supersedes ?? '').trim();

  const tiles = useMemo(() => (approved ? sharedPartyTiles(approved, index) : null), [approved, index]);

  const computedEvidence = useMemo<SharedBuildEvidence | null>(() => {
    if (hasUsableEvidence(approved?.evidence)) return approved!.evidence!;
    if (hasUsableEvidence(detail?.evidence)) return detail!.evidence!;
    if (build) return computeSimulatedEvidence(data, build, { index });
    return null;
  }, [approved, detail, build, data, index]);

  const voteSource = useMemo<VoteView | null>(() => {
    if (voteOverride) return voteOverride;
    if (detail?.votes && !detail.votes.error) return voteViewFromRaw(detail.votes, 'live');
    if (approved) {
      const live = liveVotes[approved.submissionId ?? ''] ?? liveVotes[approved.slug ?? ''] ?? (approvedIssue != null ? liveVotes[String(approvedIssue)] : null);
      if (live && !live.error) return voteViewFromRaw(live, 'live');
      const snap = snapshotVoteForRecord(approved);
      if (snap) return snap;
      if (live) return voteViewFromRaw(live, 'live');
    }
    return null;
  }, [voteOverride, detail, approved, liveVotes, approvedIssue]);

  const copyBuild = approved?.build ?? null;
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
    const source = approved ? sharedBuildEntry(approved).build : copyBuild;
    if (!source) return;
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
    if (!approved) return;
    const ok = await copyTextToClipboard(sharedPageUrl(sharedBuildRef(approved)));
    setNotice(ok ? 'Link copied.' : 'Clipboard blocked — copy the address bar URL.');
  };

  const retry = () => {
    setDetailState('idle');
    setDetailOffline(false);
    setVotesState('idle');
    setVoteError(null);
    setVoteNotice(null);
    setVoteOverride(null);
    setRetryNonce((n) => n + 1);
  };

  // ---- Not found / loading (approved and live approved builds only) ----
  if (!approved) {
    const feedLoading = apiBase === null || (!!apiBase && (feedState === 'idle' || feedState === 'loading'));
    if (feedLoading) {
      return (
        <div className="shared-page">
          <div className="page-wrap shared-wrap">
            <p className="shared-loading" role="status">Loading shared build…</p>
          </div>
        </div>
      );
    }
    if (apiBase && feedState === 'error') {
      return (
        <div className="shared-page">
          <div className="page-wrap shared-wrap">
            <section className="obs-panel shared-missing" role="alert">
              <WifiOff size={18} aria-hidden="true" />
              <div>
                <h1>Shared build unavailable</h1>
                <p>Could not load live shared builds.</p>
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
              <p>{apiBase ? 'Not an approved shared build.' : 'Not in the bundled shared snapshot.'}</p>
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
  const anyNetworkError = backendConfigured && (detailState === 'error' || detailOffline || (votesState === 'error' && !detail?.votes));
  const showOfflineRetry = anyNetworkError || (backendConfigured && detailState === 'not_found' && !!approved);
  const showSnapshotBadge = !backendConfigured || showOfflineRetry || detailOffline || detailState === 'not_found';
  // Voting is only possible on live approved submissions when the detail call is reachable;
  // once a ballot token exists the Worker skips Turnstile for later votes/reactions.
  const votingEnabled = !!apiBase && !!voteTargetId && detailState === 'ready' && !detailOffline;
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

  const partyRows = buildPartyDetailRows(approved, index);
  const teamFacts = computeTeamFacts(approved, data, index);
  const sourceUrl = safeHttpsUrl(approved.sourceUrl);
  const plannerUrl = safeHttpsUrl(approved.plannerUrl);
  const submissionId = detail?.id ?? approved.submissionId ?? '—';
  // Details & sources only carries record facts not already shown in the hero or side card.
  const recordFacts: { label: string; value: string }[] = [];
  if (revisionNumber != null) recordFacts.push({ label: 'Revision', value: `v${revisionNumber}` });
  if (supersedes) recordFacts.push({ label: 'Supersedes', value: supersedes });
  const shownTiles = tiles ?? [];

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
              <span className="shared-status-chip is-approved">
                <ShieldCheck size={11} aria-hidden="true" /> Approved
              </span>
              <RevisionBadge rec={approved} />
              {eraInfo && <span className={`stage-tag stage-${eraInfo.id}`}>{eraLabel || eraInfo.label}</span>}
              {rd != null && <span className="depth-tag"><span className="sr-only">Reported Realm Depth </span>RD {rd}</span>}
              {approved.experimental && <span className="shared-exp-tag">Experimental</span>}
            </div>
            <h1 className="shared-title">{title}</h1>
            <div className="shared-meta-line">
              {spec.id ? <GameIcon kind="spec" id={spec.id} size={16} label={spec.name} /> : null}
              <strong className="shared-spec-name">{spec.name}</strong>
              <span className="shared-meta-sep">·</span>
              <span>Submitted by <strong className="shared-credit" data-shared-credit={creditInfo?.source}>{credit}</strong></span>
              {approvedDate ? (
                <>
                  <span className="shared-meta-sep">·</span>
                  <span>Approved {formatDate(approvedDate)}</span>
                </>
              ) : submittedDate ? (
                <>
                  <span className="shared-meta-sep">·</span>
                  <span>Submitted {formatDate(submittedDate)}</span>
                </>
              ) : null}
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
          <section className="shared-reviewer-note is-approved" aria-label="Reviewer note">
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
                  {`${shownTiles.filter((t) => t.name).length}/6 creatures`}
                </span>
              </div>
              <PartyLineup tiles={shownTiles} label={`Party for ${title}`} />
            </section>

            {(summary || strategy || turnOrder || macros || statPriorities) && (
              <section className="shared-card obs-panel shared-about-card" aria-label="Overview">
                <div className="shared-card-head">
                  <h2>Overview</h2>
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

            <RevisionTimeline rec={approved} />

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
                    <p className="lib-detail-prov">No source link.</p>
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
              {!canSaveCopy && (
                <p className="shared-side-note">No readable build to copy.</p>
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
