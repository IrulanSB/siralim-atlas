import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ArrowLeft, Check, CheckCircle2, Copy, Download, FileText, ListChecks, Printer, RotateCcw, Save, Share2, ShieldCheck,
} from 'lucide-react';
import { useAppData } from '../../lib/data';
import { useBuild } from '../../lib/store';
import { summarizeIssues, validateBuild } from '../../lib/build';
import { buildAcquisitionGuide, type GuideOrigin, type GuidePhaseMeta, type GuideStep } from '../../lib/guide';
import { buildShareUrl, encodeBuild } from '../../lib/codec';
import { buildToMarkdown, collectSourceItems, downloadBuildJson, slotIsEmpty, type SourceItem } from '../plan/export';
import {
  PLAYBOOK_SECTIONS, normalizeSections, readBuildSections, readGlobalSections, readPlaybookProgress, resetPlaybookProgress,
  saveBuildSections, saveGlobalSections, togglePlaybookProgress, type PlaybookProgress, type PlaybookSectionId,
} from '../../lib/playbookStore';
import { ASSUMPTION_LINES } from '../../lib/sim/assumptions';
import { evaluateBuild, formatDamage } from '../../lib/sim/evaluate';
import { describeScenario, resolveSimScenario } from '../../lib/sim/scenarios';
import { loadSimOptions } from '../../lib/sim/settings';
import type { CombatantSummary, PerTurnMetrics } from '../../lib/sim/types';
import { BuildWorkspaceNav } from '../build/BuildWorkspaceNav';
import { CompactSourceItem, PartySlotCard, TeamRulesSection } from './PlaybookSheets';
import { EmptyState, Modal } from '../../components/ui';
import { formatDate, formatDateTime, formatNumber } from '../../lib/format';
import '../plan/plan.css';
import './playbook.css';

interface PlaybookPageDef { key: string; kind: string; label: string; node: ReactNode; }

function formatLicenseLabel(license: string | undefined): string {
  if (!license) return '';
  const normalized = license.trim().toLowerCase();
  if (normalized === 'cc-by-4.0') return 'CC BY 4.0';
  if (normalized === 'cc-by-sa-4.0') return 'CC BY-SA 4.0';
  if (normalized === 'cc0-1.0') return 'CC0 1.0';
  return license.trim();
}

function sharedOriginAttribution(origin: GuideOrigin): string {
  const credit = origin.credit?.trim() || origin.author?.trim() || 'Unknown submitter';
  const reviewer = origin.reviewer?.trim();
  const date = origin.approvedAt || origin.reviewedAt;
  const reviewed = reviewer
    ? `Reviewed & approved by ${reviewer}${date ? ` (${formatDate(date)})` : ''}`
    : `Reviewed & approved${date ? ` (${formatDate(date)})` : ''}`;
  return `Shared build "${origin.name || 'Untitled build'}" by ${credit} · ${reviewed}`;
}

const PLAYBOOK_ASSUMPTION_LINES = ASSUMPTION_LINES.filter((line) => (
  /Scenario enemies|Enemy Spell Gems and traits|Gate of the Gods|Realm Depth|Non-dummy scenarios|Burning potency|Custom encounters/i.test(line)
));

function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState<boolean>(() => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false
  ));
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    const update = () => setMatches(mq.matches);
    update();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', update);
      return () => mq.removeEventListener('change', update);
    }
    return undefined;
  }, [query]);
  return matches;
}

function playbookTurnWaves(perTurn: PerTurnMetrics[], combatants: CombatantSummary[], wavesTotal: number): (number | null)[] {
  if (perTurn.length === 0) return [];
  if (wavesTotal <= 1) return perTurn.map(() => (wavesTotal === 1 ? 1 : null));
  const waveHp: number[] = Array.from({ length: wavesTotal }, () => 0);
  for (const c of combatants) {
    if (c.side !== 'enemy') continue;
    const runtime = c as CombatantSummary & { wave?: number; uid?: string };
    let wave = typeof runtime.wave === 'number' && Number.isFinite(runtime.wave) ? runtime.wave : null;
    if (wave == null && runtime.uid) {
      const m = /^enemy:w(\d+):/.exec(runtime.uid);
      if (m) wave = Number(m[1]);
    }
    const w = wave ?? 0;
    if (w >= 0 && w < waveHp.length) waveHp[w] += Math.max(0, c.maxHp);
  }
  const total = waveHp.reduce((sum, hp) => sum + hp, 0);
  if (total <= 0 || waveHp.some((hp) => hp <= 0)) return perTurn.map(() => null);
  const cumulative: number[] = [];
  let acc = 0;
  for (const hp of waveHp) {
    acc += hp;
    cumulative.push(acc);
  }
  const eps = total * 0.0015;
  let prevSpent = 0;
  return perTurn.map((pt, i) => {
    const frac = Math.max(0, Math.min(100, pt.enemyHpRemainingPct)) / 100;
    const spent = (1 - frac) * total;
    let wave = 1;
    while (wave < wavesTotal && spent > cumulative[wave - 1] + eps) wave += 1;
    if (wave < wavesTotal && spent <= cumulative[wave - 1] + eps && prevSpent >= cumulative[wave - 1] - eps && i > 0) wave += 1;
    prevSpent = spent;
    return wave;
  });
}

function downloadJson(build: ReturnType<typeof useBuild>) {
  if (!build) return;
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

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // fall through to execCommand
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

function groupIssues(issues: ReturnType<typeof validateBuild>): { key: string; severity: string; text: string }[] {
  const groups = new Map<string, { severity: string; base: string; slots: number[]; message: string }>();
  for (const issue of issues) {
    const m = issue.message.match(/^Slot (\d+):\s*(.*)$/);
    const key = `${issue.severity}|${m ? m[2] : issue.message}`;
    const g = groups.get(key) ?? { severity: issue.severity, base: m ? m[2] : issue.message, slots: [] as number[], message: issue.message };
    if (m && !g.slots.includes(Number(m[1]))) g.slots.push(Number(m[1]));
    groups.set(key, g);
  }
  return [...groups.values()].map((g) => {
    if (g.slots.length <= 1) return { key: `${g.severity}|${g.message}`, severity: g.severity, text: g.message };
    const sorted = [...g.slots].sort((a, b) => a - b);
    const contiguous = sorted[sorted.length - 1] - sorted[0] === sorted.length - 1;
    const label = sorted.length > 2 && contiguous ? `Slots ${sorted[0]}–${sorted[sorted.length - 1]}` : `Slots ${sorted.join(', ')}`;
    return { key: `${g.severity}|${g.base}`, severity: g.severity, text: `${label}: ${g.base}` };
  });
}

export function PlaybookPage() {
  const { id } = useParams<{ id: string }>();
  const { data, index } = useAppData();
  const build = useBuild(id);

  const [selection, setSelection] = useState(() => (build ? readBuildSections(build.id) : { sections: normalizeSections(null), isOverride: false }));
  const [progress, setProgress] = useState<PlaybookProgress>(() => (build ? readPlaybookProgress(build.id) : { steps: [], shop: [] }));
  const [notice, setNotice] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [markdownOpen, setMarkdownOpen] = useState(false);
  const [markdownText, setMarkdownText] = useState('');
  const isMobileViewport = useMediaQuery('(max-width: 720px)');
  const [optionsOpen, setOptionsOpen] = useState<boolean>(() => (
    !(typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 720px)').matches)
  ));
  const generatedAt = useMemo(() => new Date().toISOString(), [id]);

  useEffect(() => {
    setOptionsOpen(!isMobileViewport);
  }, [isMobileViewport]);

  useEffect(() => {
    if (!build) return;
    setSelection(readBuildSections(build.id));
    setProgress(readPlaybookProgress(build.id));
  }, [build?.id]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(null), 3000);
    return () => window.clearTimeout(t);
  }, [notice]);

  const sections = selection.sections;
  const stepSet = useMemo(() => new Set(progress.steps), [progress.steps]);
  const shopSet = useMemo(() => new Set(progress.shop), [progress.shop]);
  const simOptions = useMemo(() => loadSimOptions(), []);
  const simResolved = useMemo(() => resolveSimScenario(simOptions, data, index), [simOptions, data, index]);
  const simResult = useMemo(() => {
    if (!build || !sections.includes('numbers')) return null;
    try { return evaluateBuild(build, data, index, simOptions, 'playbook'); } catch { return null; }
  }, [build, data, index, sections, simOptions]);

  const guide = useMemo(() => (build ? buildAcquisitionGuide(build, data, index) : null), [build, data, index]);
  const issues = useMemo(() => (build ? validateBuild(build, data, index) : []), [build, data, index]);
  const groupedIssues = useMemo(() => groupIssues(issues), [issues]);
  const sources = useMemo(() => (build ? collectSourceItems(build, data, index) : null), [build, data, index]);
  const shareUrl = useMemo(() => (shareOpen && build ? buildShareUrl(build) : ''), [shareOpen, build]);
  const shareCode = useMemo(() => (shareOpen && build ? encodeBuild(build) : ''), [shareOpen, build]);

  if (!build || !guide) {
    return (
      <div className="playbook-page">
        <div className="sim-page" style={{ paddingTop: 18 }}>
          <EmptyState
            icon={<FileText size={20} />}
            title="Build not found"
            action={<Link to="/" className="btn btn-primary"><ArrowLeft size={15} aria-hidden="true" /> Back to builds</Link>}
          >
            This build isn’t in Saved builds. It may have been removed, or saved on another device.
          </EmptyState>
        </div>
      </div>
    );
  }

  const origin = guide.origin;
  const isSharedOrigin = origin.kind === 'shared';

  const toggleSection = (sid: PlaybookSectionId) => {
    const next = sections.includes(sid) ? sections.filter((x) => x !== sid) : [...sections, sid];
    const normalized = normalizeSections(next);
    setSelection({ sections: normalized, isOverride: true });
    saveBuildSections(build.id, normalized);
  };
  const useGlobalDefault = () => {
    const global = readGlobalSections();
    setSelection({ sections: global, isOverride: false });
    saveBuildSections(build.id, null);
    setNotice('Using the global default for this build.');
  };
  const saveAsGlobalDefault = () => {
    saveGlobalSections(sections);
    setSelection((s) => ({ ...s, isOverride: true }));
    setNotice('Saved as the global default for other builds.');
  };
  const resetProgress = () => {
    resetPlaybookProgress(build.id);
    setProgress({ steps: [], shop: [] });
    setNotice('Reset all check-offs for this build.');
  };
  const toggleStep = (key: string) => { setProgress(togglePlaybookProgress(build.id, 'steps', key)); };
  const toggleShop = (key: string) => { setProgress(togglePlaybookProgress(build.id, 'shop', key)); };

  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const sum = summarizeIssues(issues);
  const hasErrors = sum.error > 0;
  const hasWarnings = sum.warning > 0;
  const slotEntries = build.party.map((slot, i) => ({ slot, i }));
  const filledSlots = slotEntries.filter(({ slot }) => !slotIsEmpty(slot));
  const emptySlotLabels = slotEntries.filter(({ slot }) => slotIsEmpty(slot)).map(({ i }) => `Slot ${i + 1}`);
  const selectedSet = new Set(sections);
  const counts: Partial<Record<PlaybookSectionId, number>> = {};
  const pages: PlaybookPageDef[] = [];

  const pageCountFor = (sid: PlaybookSectionId) => counts[sid] ?? 0;

  /* ------------------------------ Summary page ------------------------------ */
  if (selectedSet.has('summary')) {
    pages.push({
      key: 'summary', kind: 'summary', label: 'Summary · legality · where it comes from',
      node: (
        <>
          <header className="plan-head">
            <div className="plan-head-top">
              <div className="plan-doc-eyebrow">Siralim Atlas — Playbook</div>
              <div className="plan-head-snapshot">Snapshot {data.meta.snapshot} · game build {data.meta.steamBuildId || '—'} · ruleset 2.0</div>
            </div>
            <h1 className="plan-title">{build.name || 'Untitled build'}</h1>
            <div className="plan-head-badges">
              {spec ? (
                <span className="plan-spec-pill">
                  <span className="plan-spec-pill-abbr" aria-hidden="true">{spec.abbreviation || spec.name.slice(0, 2).toUpperCase()}</span>
                  {spec.name}
                  {spec.isChallenge && <em>Challenge</em>}
                  {spec.isNew2_0 && <em>New in 2.0</em>}
                  {spec.starterAllowed && <em>Starter-eligible</em>}
                </span>
              ) : build.specializationId ? (
                <span className="plan-pill-muted is-bad">Unknown specialization</span>
              ) : (
                <span className="plan-pill-muted">Any specialization</span>
              )}
              {isSharedOrigin && (
                <>
                  <span className="plan-pill-muted">Shared build{origin.stageLabel ? ` · ${origin.stageLabel}` : ''}</span>
                  {origin.approvedAt && (
                    <span className="approved-badge" title="Reviewed and approved by the site owner">
                      <ShieldCheck size={11} aria-hidden="true" /> Approved build
                    </span>
                  )}
                </>
              )}
              <span className="plan-pill-muted">Generated {formatDate(generatedAt)}</span>
            </div>
            <div className={`plan-legality ${hasErrors ? 'is-error' : hasWarnings ? 'is-warn' : 'is-ok'}`}>
              <div className="plan-legality-head">
                {hasErrors ? <FileText size={18} aria-hidden="true" /> : hasWarnings ? <RotateCcw size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}
                <strong>
                  {hasErrors || hasWarnings ? `${sum.error} error${sum.error === 1 ? '' : 's'} · ${sum.warning} warning${sum.warning === 1 ? '' : 's'}` : 'No legality issues'}
                </strong>
                {sum.info > 0 && <span className="plan-legality-info">{sum.info} note{sum.info === 1 ? '' : 's'}</span>}
              </div>
              {groupedIssues.length > 0 && (
                <ul className="plan-legality-list">
                  {groupedIssues.map((issue) => (
                    <li key={issue.key} className={`plan-issue is-${issue.severity}`}>
                      <span>{issue.text}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <p className="plan-disclaimer">This sheet checks legality and sourcing with the simulator assumptions listed on the Numbers tab. It is a planning model, not a combat simulation of every in-game interaction.</p>
            {isSharedOrigin ? (
              <>
                <p className="plan-origin">
                  <strong>Where this build comes from:</strong> {sharedOriginAttribution(origin)}.
                  {origin.license ? <> License: {formatLicenseLabel(origin.license)}.</> : null}
                  {(origin.sourceUrl || origin.plannerUrl) && (
                    <>
                      {' '}
                      {origin.sourceUrl && <a href={origin.sourceUrl} target="_blank" rel="noreferrer noopener">Source</a>}
                      {origin.sourceUrl && origin.plannerUrl && ' · '}
                      {origin.plannerUrl && <a href={origin.plannerUrl} target="_blank" rel="noreferrer noopener">Planner link</a>}
                    </>
                  )}
                </p>
                {origin.reviewerNote?.trim() && (
                  <p className="plan-origin"><strong>Reviewer note:</strong> {origin.reviewerNote}</p>
                )}
              </>
            ) : (
              <p className="plan-origin"><strong>Where this build comes from:</strong> Saved build, using gameplay data from the installed 2.0 game files and the Siralim Wiki.</p>
            )}
            {isSharedOrigin && (origin.description || origin.whenToUse || origin.mandatory) && (
              <>
                {origin.description && (
                  <div className="plan-head-notes">
                    <span className="plan-label">Summary</span>
                    <p>{origin.description}</p>
                  </div>
                )}
                {origin.whenToUse && (
                  <div className="plan-head-notes">
                    <span className="plan-label">When to use</span>
                    <p>{origin.whenToUse}</p>
                  </div>
                )}
                {origin.mandatory && (
                  <div className="plan-head-notes">
                    <span className="plan-label">Mandatory pieces</span>
                    <p>{origin.mandatory}</p>
                  </div>
                )}
              </>
            )}
          </header>
        </>
      ),
    });
    counts.summary = 1;
  }

  /* ------------------------------ Overview page ----------------------------- */
  if (selectedSet.has('overview')) {
    const overviewRows = slotEntries.map(({ slot, i }) => {
      const c = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
      const f = slot.fusionId ? index.creatureById.get(slot.fusionId) : null;
      const at = slot.artifactTraitId ? index.traitById.get(slot.artifactTraitId) : null;
      const nt = slot.nether.enabled ? slot.nether.traitIds.filter(Boolean).map((tid) => index.traitById.get(tid!)?.name ?? '').filter(Boolean) : [];
      const rp = build.relics.find((r) => r.bearer === i && r.relicId);
      const relic = rp?.relicId ? index.relicById.get(rp.relicId) : null;
      const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) : null;
      const artText = artType || slot.artifact.tier > 1
        ? `${artType?.name ?? 'Artifact'} · T${slot.artifact.tier}${slot.artifact.extraUpgrade ? '+' : ''}`
        : '—';
      const traitText = [at?.name, nt.length ? `Nether: ${nt.join(', ')}` : ''].filter(Boolean).join(' · ');
      return (
        <tr key={i}>
          <td className="plan-num">{i + 1}</td>
          <td>{c ? <><strong>{c.name}</strong>{f ? <> + {f.name}</> : null}</> : <span className="plan-muted-inline">empty</span>}</td>
          <td>{artText}</td>
          <td>{traitText || <span className="plan-muted-inline">—</span>}</td>
          <td>{relic ? relic.name : <span className="plan-muted-inline">—</span>}</td>
        </tr>
      );
    });
    const perkNames = Object.entries(build.perkRanks || {}).filter(([, r]) => r > 0).map(([pid]) => index.perkById.get(pid)?.name ?? pid);
    const spend = guide.totals.perkPoints;
    const anointNames = build.anointments.map((pid) => index.perkById.get(pid)?.name ?? pid);
    const relicNames = build.relics.filter((rp) => rp.relicId).map((rp) => `${index.relicById.get(rp.relicId!)?.name ?? '?'} (rank ${rp.rank})`);
    const cardsText = Object.entries(build.cardTargets).filter(([, tier]) => tier > 0).map(([cid, tier]) => `${index.cardById.get(cid)?.family ?? cid} T${tier}`).join(', ');
    const guildsText = Object.entries(build.guildTargets).filter(([, rank]) => rank > 0).map(([gid, rank]) => `${data.reference.guilds.find((g) => g.id === gid)?.name ?? gid} rank ${rank}`).join(', ');
    pages.push({
      key: 'overview', kind: 'overview', label: 'At a glance · party & team',
      node: (
        <>
          <div className="plan-page-heading">
            <div className="plan-kicker">Section · Party &amp; team</div>
            <h2>At a glance</h2>
            <p>A compact list of every party slot plus the team-wide targets for this build.</p>
          </div>
          {filledSlots.length === 0 ? (
            <p className="plan-none">No creatures or gear planned in the six party slots yet.</p>
          ) : (
            <>
              <table className="plan-overview-table">
                <thead><tr><th>Slot</th><th>Creature + fusion</th><th>Artifact</th><th>Artifact trait / Nether</th><th>Relic</th></tr></thead>
                <tbody>{overviewRows}</tbody>
              </table>
              {emptySlotLabels.length > 0 && <p className="plan-empty-slots">Empty slots ({emptySlotLabels.length} of 6): {emptySlotLabels.join(', ')}.</p>}
            </>
          )}
          <div className="plan-overview-team">
            <span><strong>Specialization</strong> {spec ? spec.name : 'Any specialization'}</span>
            <span><strong>Perks</strong> {perkNames.length ? `${perkNames.length} chosen · ${formatNumber(spend)} pts${perkNames.length ? ` · ${perkNames.slice(0, 5).join(', ')}` : ''}` : 'none'}</span>
            <span><strong>Anointments</strong> {anointNames.length ? anointNames.join(', ') : 'none'}</span>
            <span><strong>Relics</strong> {relicNames.length ? relicNames.join(', ') : 'none'}</span>
            <span><strong>Card targets</strong> {cardsText || 'none'}</span>
            <span><strong>Guild targets</strong> {guildsText || 'none'}</span>
          </div>
        </>
      ),
    });
    counts.overview = 1;
  }

  /* ------------------------------ Slot pages -------------------------------- */
  if (selectedSet.has('slots')) {
    let slotPages = 0;
    filledSlots.forEach(({ slot, i }, fi) => {
      const c = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
      slotPages += 1;
      pages.push({
        key: `slot-${i}`, kind: 'slot', label: `Slot ${i + 1}${c ? ` · ${c.name}` : ''} · full loadout`,
        node: (
          <>
            <div className="plan-page-heading">
              <div className="plan-kicker">Section · Party · slot {fi + 1} of {filledSlots.length}</div>
              <h2>Slot {i + 1}{c ? ` — ${c.name}` : ''}</h2>
              <p>Base stats come from the Siralim Wiki; item sources are collected in the Sources section when enabled.</p>
            </div>
            <div className="plan-slots">
              <PartySlotCard slot={slot} slotIndex={i} data={data} index={index} />
            </div>
          </>
        ),
      });
    });
    counts.slots = slotPages;
  }

  /* ------------------------------ Team pages -------------------------------- */
  if (selectedSet.has('team')) {
    const anointNames = build.anointments;
    const hasTeamFirst = !!spec || Object.values(build.perkRanks || {}).some((r) => r > 0) || anointNames.length > 0;
    const hasTeamSecond = build.relics.some((rp) => rp.relicId) || Object.values(build.cardTargets || {}).some((t) => t > 0) || Object.values(build.guildTargets || {}).some((r) => r > 0);
    if (hasTeamFirst) {
      pages.push({ key: 'team-perks', kind: 'team', label: 'Team rules · Specialization, perks & Anointments', node: <TeamRulesSection build={build} data={data} index={index} part="first" /> });
    }
    if (hasTeamSecond) {
      pages.push({ key: 'team-gear', kind: 'team', label: 'Team rules · Relics, cards & Guilds', node: <TeamRulesSection build={build} data={data} index={index} part="second" /> });
    }
    counts.team = (hasTeamFirst ? 1 : 0) + (hasTeamSecond ? 1 : 0);
  }

  /* ------------------------------ Acquisition route ------------------------- */
  if (selectedSet.has('route') && guide.phases.length > 0) {
    const stepNumbers = new Map<string, number>();
    let n = 0;
    for (const ph of guide.phases) for (const st of ph.steps) { n += 1; stepNumbers.set(`${ph.meta.id}:${st.id}`, n); }
    const metaLen = (s: GuideStep) => [s.where, s.cost, s.gate].filter(Boolean).join(' · ').length;
    const stepCost = (s: GuideStep) => 1 + ((s.title.length + metaLen(s) > 96) ? 1 : 0);
    const CAP = 34;
    interface RouteBlock { meta: GuidePhaseMeta; steps: GuideStep[]; continued: boolean; phaseId: string }
    const buckets: RouteBlock[][] = [];
    let bucket: RouteBlock[] = [];
    let used = 0;
    const flush = () => { if (bucket.length > 0) { buckets.push(bucket); bucket = []; used = 0; } };
    for (const ph of guide.phases) {
      const remaining = [...ph.steps];
      let first = true;
      while (remaining.length > 0 || first) {
        const headerCost = first ? 3 : 2;
        const need = headerCost + (remaining.length ? stepCost(remaining[0]) : 0);
        if (bucket.length > 0 && used + need > CAP) flush();
        if (bucket.length === 0) used = 0;
        const block: RouteBlock = { meta: ph.meta, steps: [], continued: !first, phaseId: ph.meta.id };
        bucket.push(block);
        used += headerCost;
        while (remaining.length > 0 && used + stepCost(remaining[0]) <= CAP) {
          const st = remaining.shift()!;
          block.steps.push(st);
          used += stepCost(st);
        }
        if (block.steps.length === 0 && remaining.length > 0) {
          const st = remaining.shift()!;
          block.steps.push(st);
          used += stepCost(st);
        }
        first = false;
        if (remaining.length === 0) break;
      }
      if (used >= CAP) flush();
    }
    flush();
    buckets.forEach((blocks, bi) => {
      const phaseLabels = blocks.map((b) => `${b.meta.title}${b.continued ? ' (cont.)' : ''}`).join(' → ');
      pages.push({
        key: `route-${bi}`, kind: 'route', label: `Acquisition route${buckets.length > 1 ? ` (${bi + 1}/${buckets.length})` : ''} · ${phaseLabels}`,
        node: (
          <>
            <div className="plan-page-heading">
              <div className="plan-kicker">Section · Acquisition route{buckets.length > 1 ? ` · page ${bi + 1} of ${buckets.length}` : ''}</div>
              <h2>Acquisition route</h2>
              <p>Follow in order; tick steps on screen as progress is made. Printed boxes are blank for paper tracking. Steps use the categories, Realm Depth gates and sources from the 2.0 game data and wiki.</p>
            </div>
            {blocks.map((block, bxi) => (
              <div className="pb-route-block" key={`${block.phaseId}-${bxi}`}>
                <div className="pb-phase-head">
                  <div className="pb-phase-title">
                    <span className="pb-phase-band">{block.meta.band}</span>
                    <h3>{block.meta.title}{block.continued ? ' (continued)' : ''}</h3>
                  </div>
                  {!block.continued && <p className="pb-phase-summary">{block.meta.summary}</p>}
                  {!block.continued && block.meta.milestones.length > 0 && (
                    <p className="pb-milestones">{block.meta.milestones.join(' · ')}</p>
                  )}
                </div>
                <ol className="pb-steps">
                  {block.steps.map((step) => {
                    const key = `${block.phaseId}:${step.id}`;
                    const checked = stepSet.has(key);
                    return (
                      <li className="pb-step-row" key={step.id}>
                        <button type="button" role="checkbox" aria-checked={checked} aria-label={`${checked ? 'Uncheck' : 'Check'} step ${stepNumbers.get(key)}: ${step.title}`}
                          className={`pb-check${checked ? ' is-done' : ''}`} onClick={() => toggleStep(key)}>
                          {checked && <Check size={11} aria-hidden="true" />}
                        </button>
                        <span className="pb-step-no">{stepNumbers.get(key)}</span>
                        <span className="pb-step-main">
                          <strong>{step.title}</strong>
                          {(step.where || step.cost || step.gate) && (
                            <span className="pb-step-meta">
                              {step.where && <span>{step.where}</span>}
                              {step.cost && <span>{step.cost}</span>}
                              {step.gate && <span>{step.gate}</span>}
                            </span>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>
            ))}
          </>
        ),
      });
    });
    counts.route = buckets.length;
  }

  /* ------------------------------ Shopping list ----------------------------- */
  if (selectedSet.has('shopping') && guide.shopping.length > 0) {
    const itemCost = (name: string, qty: string, where: string, note?: string, cost?: string) =>
      1 + ((name.length + qty.length + where.length + (note?.length ?? 0) + (cost?.length ?? 0) > 110) ? 1 : 0);
    const CAP = 36;
    interface ShopBlock { category: string; items: typeof guide.shopping[number]['items'] }
    const buckets: ShopBlock[][] = [];
    let bucket: ShopBlock[] = [];
    let used = 0;
    const flush = () => { if (bucket.length > 0) { buckets.push(bucket); bucket = []; used = 0; } };
    for (const group of guide.shopping) {
      const remaining = [...group.items];
      let first = true;
      while (remaining.length > 0 || first) {
        const headerCost = 2;
        const firstItem = remaining[0];
        const need = headerCost + (firstItem ? itemCost(firstItem.name, firstItem.qty, firstItem.where, firstItem.note, firstItem.cost) : 0);
        if (bucket.length > 0 && used + need > CAP) flush();
        if (bucket.length === 0) used = 0;
        const block: ShopBlock = { category: group.category, items: [] };
        bucket.push(block);
        used += headerCost;
        while (remaining.length > 0 && used + itemCost(remaining[0].name, remaining[0].qty, remaining[0].where, remaining[0].note, remaining[0].cost) <= CAP) {
          const it = remaining.shift()!;
          block.items.push(it);
          used += itemCost(it.name, it.qty, it.where, it.note, it.cost);
        }
        if (block.items.length === 0 && remaining.length > 0) {
          const it = remaining.shift()!;
          block.items.push(it);
          used += itemCost(it.name, it.qty, it.where, it.note, it.cost);
        }
        first = false;
        if (remaining.length === 0) break;
      }
      if (used >= CAP) flush();
    }
    flush();
    buckets.forEach((blocks, bi) => {
      pages.push({
        key: `shopping-${bi}`, kind: 'shopping', label: `Shopping list${buckets.length > 1 ? ` (${bi + 1}/${buckets.length})` : ''} · ${blocks.map((b) => b.category).join(', ')}`,
        node: (
          <>
            <div className="plan-page-heading">
              <div className="plan-kicker">Section · Shopping list{buckets.length > 1 ? ` · page ${bi + 1} of ${buckets.length}` : ''}</div>
              <h2>Shopping list</h2>
              <p>Everything the selected pieces require, aggregated by quantity and source. Total entries: {guide.shopping.reduce((s, g) => s + g.items.length, 0)}.</p>
            </div>
            {blocks.map((block, bxi) => (
              <div className="pb-shop-block" key={`${block.category}-${bxi}`}>
                <h3 className="pb-shop-cat">{block.category} <span>{block.items.length} item{block.items.length === 1 ? '' : 's'}</span></h3>
                <ul className="pb-shop-list">
                  {block.items.map((item) => {
                    const key = `${block.category}|${item.id}`;
                    const checked = shopSet.has(key);
                    return (
                      <li className="pb-shop-row" key={item.id}>
                        <button type="button" role="checkbox" aria-checked={checked} aria-label={`${checked ? 'Uncheck' : 'Check'} shopping item ${item.name}`}
                          className={`pb-check${checked ? ' is-done' : ''}`} onClick={() => toggleShop(key)}>
                          {checked && <Check size={11} aria-hidden="true" />}
                        </button>
                        <span className="pb-shop-name">{item.name}</span>
                        <span className="pb-shop-qty">{item.qty}</span>
                        <span className="pb-shop-where">{item.where}{item.cost ? ` · ${item.cost}` : ''}{item.note ? ` — ${item.note}` : ''}</span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </>
        ),
      });
    });
    counts.shopping = buckets.length;
  }

  /* ------------------------------ Sources pages ----------------------------- */
  if (selectedSet.has('sources') && sources) {
    let sourcePages = 0;
    const renderItems = (items: SourceItem[]) => items.map((item, idx) => <CompactSourceItem key={`${item.key}-${idx}`} item={item} />);
    for (const group of sources.party) {
      if (group.items.length === 0) continue;
      const coreItems = group.items.filter((it) => !it.key.startsWith('gem-') && !it.key.startsWith('nether-'));
      const gemItems = group.items.filter((it) => it.key.startsWith('gem-') || it.key.startsWith('nether-'));
      if (coreItems.length) {
        sourcePages += 1;
        pages.push({
          key: `src-${group.slotIndex}-core`, kind: 'sources',
          label: `Sources · ${group.slotIndex + 1}${group.heading.includes('·') ? group.heading.slice(group.heading.indexOf('·')) : ''} · creature, traits & Artifact`,
          node: (
            <>
              <div className="plan-page-heading">
                <div className="plan-kicker">Section · Sources</div>
                <h2>{group.heading}</h2>
                <p>Creature, fusion, innate / fused / Artifact traits, Artifact materials and Artifact spell.</p>
              </div>
              <div className="plan-source-group">{renderItems(coreItems)}</div>
            </>
          ),
        });
      }
      if (gemItems.length) {
        sourcePages += 1;
        pages.push({
          key: `src-${group.slotIndex}-gems`, kind: 'sources',
          label: `Sources · slot ${group.slotIndex + 1} · gems & Nether`,
          node: (
            <>
              <div className="plan-page-heading">
                <div className="plan-kicker">Section · Sources (continued)</div>
                <h2>{group.heading} — Spell Gems &amp; Nether</h2>
                <p>Nether Stone targets, Spell Gems, gem properties and their sources.</p>
              </div>
              <div className="plan-source-group">{renderItems(gemItems)}</div>
            </>
          ),
        });
      }
    }
    if (sources.team.length > 0) {
      const chunkSize = 6;
      const chunks: SourceItem[][] = [];
      for (let ci = 0; ci < sources.team.length; ci += chunkSize) chunks.push(sources.team.slice(ci, ci + chunkSize));
      chunks.forEach((chunk, ci) => {
        sourcePages += 1;
        pages.push({
          key: `src-team-${ci}`, kind: 'sources',
          label: `Sources · team & rules${chunks.length > 1 ? ` (${ci + 1}/${chunks.length})` : ''}`,
          node: (
            <>
              <div className="plan-page-heading">
                <div className="plan-kicker">Section · Sources{chunks.length > 1 ? ` (${ci + 1}/${chunks.length})` : ''}</div>
                <h2>Team &amp; rules</h2>
                <p>Specialization, Anointments, Relics, cards and Guilds.</p>
              </div>
              <div className="plan-source-group">{renderItems(chunk)}</div>
            </>
          ),
        });
      });
    }
    counts.sources = sourcePages;
  }

  /* ------------------------------ Notes page -------------------------------- */
  if (selectedSet.has('notes')) {
    const notes = build.notes.trim();
    const sharedBits = isSharedOrigin ? [
      { label: 'Summary', text: origin.description },
      { label: 'When to use', text: origin.whenToUse },
      { label: 'Mandatory pieces', text: origin.mandatory },
      { label: 'Unlock / gate notes', text: origin.gate },
      { label: 'Weaknesses', text: origin.weakness },
      { label: 'Setup & piloting', text: origin.setup },
      { label: 'Anointment notes', text: origin.anointNotes },
      { label: 'Relic notes', text: origin.relicNotes },
    ].filter((x) => (x.text ?? '').trim()) : [];
    if (notes || sharedBits.length > 0 || isSharedOrigin) {
      pages.push({
        key: 'notes', kind: 'notes', label: 'Build notes & setup',
        node: (
          <>
            <div className="plan-page-heading">
              <div className="plan-kicker">Section · Notes</div>
              <h2>Build notes &amp; setup</h2>
              <p>{isSharedOrigin
                ? 'Notes saved with this build plus setup notes supplied with the shared build.'
                : 'Notes saved with this build.'}</p>
            </div>
            {notes && (
              <div className="pb-note-block">
                <h3>Build notes</h3>
                <p>{notes}</p>
              </div>
            )}
            {sharedBits.map((b) => (
              <div className="pb-note-block" key={b.label}>
                <h3>{b.label}</h3>
                <p>{b.text}</p>
              </div>
            ))}
            {isSharedOrigin && (
              <div className="pb-note-block">
                <h3>Source / credit</h3>
                <p>
                  {sharedOriginAttribution(origin)}.
                  {origin.license ? ` License: ${formatLicenseLabel(origin.license)}.` : ''}
                </p>
                {origin.reviewerNote?.trim() && (
                  <p><strong>Reviewer note:</strong> {origin.reviewerNote}</p>
                )}
                {origin.provenanceNote?.trim() && <p>{origin.provenanceNote}</p>}
                {(origin.sourceUrl || origin.plannerUrl) && (
                  <p>
                    {origin.sourceUrl && <a href={origin.sourceUrl} target="_blank" rel="noreferrer noopener">Source</a>}
                    {origin.sourceUrl && origin.plannerUrl && ' · '}
                    {origin.plannerUrl && <a href={origin.plannerUrl} target="_blank" rel="noreferrer noopener">Planner link</a>}
                  </p>
                )}
              </div>
            )}
          </>
        ),
      });
      counts.notes = 1;
    }
  }

  /* ------------------------------ Numbers page ------------------------------ */
  if (selectedSet.has('numbers')) {
    if (simResult && simResult.expected.combatants.some((c) => c.side === 'ally')) {
      const e = simResult.expected;
      const isClear = e.waves != null || e.clearTurns != null;
      const effectiveResolved = isClear || simResolved.objective !== 'clear'
        ? simResolved
        : { ...simResolved, kind: 'fallback-dummy' as const, objective: 'dummy' as const };
      const summary = describeScenario(effectiveResolved);
      const wavesTotal = isClear ? (e.waves ?? 1) : 0;
      const wavesCleared = isClear ? (e.wavesCleared ?? (e.clearTurns != null ? wavesTotal : 0)) : 0;
      const clearTurns = e.clearTurns ?? e.ttkTurns;
      const encounterHp = e.encounterHp ?? e.targetHp;
      const waveNums = isClear && wavesTotal > 1 ? playbookTurnWaves(e.perTurn, e.combatants, wavesTotal) : [];
      const rows = e.breakdown.slice(0, 8);
      const enemyCov = simResult.enemyCoverage;
      const scenarioWarnings = [...new Set([
        ...simResolved.warnings,
        ...simResult.assumptions
          .filter((line) => line.startsWith('Warning: '))
          .map((line) => line.slice('Warning: '.length).trim())
          .filter(Boolean),
      ])];
      const scenarioUnmodeled = simResolved.unmodeled ?? [];
      const hasEnemyCoverage = !!enemyCov && (enemyCov.total > 0 || enemyCov.ignored.length > 0);
      // Estimate printed height (px at A4 width); split coverage/assumptions onto a second sheet when the
      // combined summary would crowd the fixed 297mm page (e.g. 20-turn multi-wave runs).
      const summaryWeight =
        70 + 90 // heading + metric tiles
        + (isClear ? 30 : 0)
        + (rows.length > 0 ? 25 + rows.length * 16 : 0)
        + 35 + e.perTurn.length * 18 // turn table
        + (simResult.coverage.ignored.length > 0 ? 25 : 0)
        + (hasEnemyCoverage ? 35 : 0)
        + (scenarioWarnings.length > 0 ? 60 : 0)
        + (scenarioUnmodeled.length > 0 ? 60 : 0)
        + 200 + 25; // assumptions list + closing note
      const splitNumbersSheet = summaryWeight > 900;

      const heading = (
        <div className="plan-page-heading">
          <div className="plan-kicker">Section · Simulator</div>
          <h2>Simulator summary</h2>
          <p>
            {summary.label} — {summary.detail}. Objective: {isClear
              ? `clear all ${wavesTotal} wave${wavesTotal === 1 ? '' : 's'} (damage capped at enemy HP)`
              : 'training dummy (no enemy turns)'} ·
            {` ${simOptions.horizon} turns · ${simOptions.gearMode === 'max' ? 'max gear' : 'benchmark gear'} · neutral baselines unless toggled in Numbers.`}
          </p>
        </div>
      );
      const metricsBlock = (
        <div className="pb-metrics">
          {isClear ? (
            <>
              <div>
                <span>Damage to clear</span>
                <strong>{formatDamage(e.totalDamage)}</strong>
                <em>{formatDamage(simResult.worst.totalDamage)} – {formatDamage(simResult.best.totalDamage)} bounds · target HP {formatDamage(e.targetHp)} / total {formatDamage(encounterHp)}</em>
              </div>
              <div>
                <span>Turns to clear</span>
                <strong>{clearTurns != null ? `${clearTurns} turn${clearTurns === 1 ? '' : 's'}` : 'Not cleared in horizon'}</strong>
                <em>{wavesCleared}/{wavesTotal} wave{wavesTotal === 1 ? '' : 's'} cleared · {formatNumber(e.enemyHpRemainingPct)}% enemy HP left</em>
              </div>
            </>
          ) : (
            <>
              <div><span>Expected damage</span><strong>{formatDamage(e.totalDamage)}</strong><em>{formatDamage(simResult.worst.totalDamage)} – {formatDamage(simResult.best.totalDamage)} bounds</em></div>
              <div><span>Time to kill</span><strong>{e.ttkTurns != null ? `${e.ttkTurns} turn${e.ttkTurns === 1 ? '' : 's'}` : 'Not in horizon'}</strong><em>target HP {formatDamage(e.targetHp)}</em></div>
            </>
          )}
          <div><span>Team HP left</span><strong>{e.teamHpRemainingPct}%</strong><em>took {formatDamage(e.damageTaken)} · {e.deaths} deaths</em></div>
          <div><span>Consistency</span><strong>{Math.round((simResult.worst.totalDamage / Math.max(1, e.totalDamage)) * 100)}%</strong><em>floor vs expected</em></div>
          <div><span>Modeled coverage</span><strong>{simResult.coverage.pct}%</strong><em>{simResult.coverage.modeled}/{simResult.coverage.total} effects</em></div>
        </div>
      );
      const turnsTable = (
        <table className="plan-overview-table pb-num-table">
          <thead>
            <tr>
              <th>Turn</th>
              {wavesTotal > 1 && <th>Wave</th>}
              <th>Damage</th><th>Damage taken</th><th>Enemy HP</th><th>Team HP</th>
            </tr>
          </thead>
          <tbody>
            {e.perTurn.map((pt, idx) => (
              <tr key={pt.turn}>
                <td>{pt.turn}</td>
                {wavesTotal > 1 && <td>{waveNums[idx] != null ? `Wave ${waveNums[idx]}` : '—'}</td>}
                <td>{formatNumber(pt.damage)}</td><td>{formatNumber(pt.damageTaken)}</td><td>{pt.enemyHpRemainingPct}%</td><td>{pt.teamHpRemainingPct}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      );
      const breakdownBlock = rows.length > 0 ? (
        <>
          <h3 className="pb-subhead">Damage by source</h3>
          <div className="pb-breakdown">
            {rows.map((b) => (
              <div key={b.source}><span>{b.source}</span><em>{formatDamage(b.amount)} · {b.pct}%</em></div>
            ))}
          </div>
        </>
      ) : null;
      const appendix = (
        <>
          {simResult.coverage.ignored.length > 0 && (
            <p className="pb-cov-note">
              <strong>Unmodeled build effects:</strong> {simResult.coverage.ignored.slice(0, 10).join(', ')}
              {simResult.coverage.ignored.length > 10 ? ` (+${simResult.coverage.ignored.length - 10} more)` : ''}.
            </p>
          )}
          {hasEnemyCoverage && enemyCov && (
            <p className="pb-cov-note">
              <strong>Enemy coverage:</strong> {enemyCov.pct}% modeled ({enemyCov.modeled}/{enemyCov.total})
              {enemyCov.ignored.length > 0 ? ` · unmodeled: ${enemyCov.ignored.slice(0, 6).join(', ')}${enemyCov.ignored.length > 6 ? ` +${enemyCov.ignored.length - 6} more` : ''}` : ''}.
            </p>
          )}
          {scenarioWarnings.length > 0 && (
            <p className="pb-cov-note">
              <strong>Scenario warnings:</strong> {scenarioWarnings.slice(0, 3).join(' · ')}
              {scenarioWarnings.length > 3 ? ` (+${scenarioWarnings.length - 3} more)` : ''}.
            </p>
          )}
          {scenarioUnmodeled.length > 0 && (
            <p className="pb-cov-note">
              <strong>Scenario unmodeled notes:</strong> {scenarioUnmodeled.slice(0, 4).join(' · ')}
              {scenarioUnmodeled.length > 4 ? ` (+${scenarioUnmodeled.length - 4} more)` : ''}.
            </p>
          )}
          <h3 className="pb-subhead">Modeled formulas &amp; assumptions</h3>
          <ul className="pb-assumptions">
            {PLAYBOOK_ASSUMPTION_LINES.map((line) => <li key={line}>{line}</li>)}
          </ul>
          <p className="pb-cov-note">
            Deterministic model using Siralim Wiki combat formulas and documented assumptions; full formula notes, coverage rules and the turn log are on the Numbers tab.
          </p>
        </>
      );
      const clearEndNote = isClear ? (
        <p className="pb-cov-note">
          Fights end when all {wavesTotal} wave{wavesTotal === 1 ? '' : 's'} are cleared; unused turns count as zero and damage credit is capped at enemy HP.
        </p>
      ) : null;

      pages.push({
        key: 'numbers', kind: 'numbers', label: splitNumbersSheet ? 'Simulator summary (1/2)' : 'Simulator summary',
        node: (
          <>
            {heading}
            {metricsBlock}
            {turnsTable}
            {clearEndNote}
            {breakdownBlock}
            {!splitNumbersSheet && appendix}
          </>
        ),
      });
      if (splitNumbersSheet) {
        pages.push({
          key: 'numbers-2', kind: 'numbers', label: 'Simulator summary (2/2) · coverage & assumptions',
          node: (
            <>
              <div className="plan-page-heading">
                <div className="plan-kicker">Section · Simulator (continued)</div>
                <h2>Coverage &amp; assumptions</h2>
                <p>
                  {summary.label} — {summary.detail}
                  {isClear ? ` · ${wavesCleared}/${wavesTotal} waves cleared · ${formatNumber(e.enemyHpRemainingPct)}% enemy HP left` : ''}
                </p>
              </div>
              {appendix}
            </>
          ),
        });
        counts.numbers = 2;
      } else {
        counts.numbers = 1;
      }
    }
  }

  const footerMeta = `Siralim Atlas · ${build.name} · snapshot ${data.meta.snapshot} · game build ${data.meta.steamBuildId || '—'} · generated ${formatDateTime(generatedAt)}`;
  const totalPages = pages.length;

  const shareCopy = async (kind: 'url' | 'code') => {
    const ok = await copyText(kind === 'url' ? shareUrl : shareCode);
    if (ok) { setCopiedKey(kind); setNotice(kind === 'url' ? 'Share link copied.' : 'Share code copied.'); } else { setNotice('Clipboard blocked — select the text and copy it manually.'); }
  };
  const openMarkdown = async () => {
    const md = buildToMarkdown(build, data, index, issues);
    setMarkdownText(md);
    setMarkdownOpen(true);
  };

  return (
    <div className="playbook-page">
      <BuildWorkspaceNav build={build} />
      <header className="pb-toolbar">
        <div className="pb-toolbar-inner">
          <Link to={`/build/${build.id}`} className="btn btn-sm btn-ghost pb-toolbar-back"><ArrowLeft size={14} aria-hidden="true" /> Edit build</Link>
          <span className="pb-toolbar-title">Playbook</span>
          <span className="plan-snapshot-pill">Snapshot {data.meta.snapshot} · 2.0</span>
          <div className="pb-toolbar-actions">
            <button type="button" className="btn btn-sm" onClick={openMarkdown}><FileText size={14} aria-hidden="true" /> Markdown</button>
            <button type="button" className="btn btn-sm" onClick={() => downloadJson(build)}><Download size={14} aria-hidden="true" /> Export JSON</button>
            <button type="button" className="btn btn-sm" onClick={() => setShareOpen(true)}><Share2 size={14} aria-hidden="true" /> Share</button>
            <button type="button" className="btn btn-sm btn-primary" onClick={() => window.print()} disabled={totalPages === 0}><Printer size={14} aria-hidden="true" /> Print / Save PDF</button>
          </div>
        </div>
      </header>

      <div className="pb-layout">
        <main className="pb-main">
          {totalPages === 0 ? (
            <div className="pb-empty">
              <EmptyState icon={<FileText size={20} />} title="No sections selected">
                Tick at least one section in <strong>Sheet options</strong> to build the printable Playbook.
              </EmptyState>
            </div>
          ) : (
            <div className="plan-sheet-wrap">
              {pages.map((pg, pi) => (
                <article className={`plan-doc plan-page-sheet plan-sheet-${pg.kind}`} key={pg.key} aria-label={`${build.name} — ${pg.label} (page ${pi + 1} of ${totalPages})`}>
                  <div className="plan-page-body">{pg.node}</div>
                  <footer className="plan-page-foot">
                    <span className="plan-page-foot-label">{pg.label}</span>
                    <span className="plan-page-foot-meta">{footerMeta}</span>
                    <span className="plan-page-foot-num">Page {pi + 1} / {totalPages}</span>
                  </footer>
                </article>
              ))}
            </div>
          )}
        </main>

        <aside className="pb-options" aria-label="Playbook sheet options">
          <details
            className="pb-options-details"
            open={optionsOpen}
            onToggle={(ev) => {
              const next = ev.currentTarget.open;
              if (next !== optionsOpen) setOptionsOpen(next);
            }}
          >
            <summary className="pb-options-summary">
              <span className="pb-options-summary-title">Sheet options · {PLAYBOOK_SECTIONS.length} sections</span>
              <span className="pb-options-summary-meta">{sections.length} on · {totalPages} A4 page{totalPages === 1 ? '' : 's'}</span>
              <span className="pb-options-summary-chevron" aria-hidden="true">▾</span>
            </summary>
            <div className="pb-options-inner">
              <div className="pb-options-head">
                <div>
                  <div className="pb-options-eyebrow">Sheet options</div>
                  <strong className="pb-options-count">{totalPages} A4 page{totalPages === 1 ? '' : 's'}</strong>
                </div>
                <span className="pb-options-size">210 × 297 mm</span>
              </div>
              <p className="pb-options-note">
                Tick the parts to include. The preview and page count update immediately; printing emits one numbered A4 sheet per page.
              </p>
              <div className="pb-options-list" role="group" aria-label="Sections to include">
                {PLAYBOOK_SECTIONS.map((s) => {
                  const checked = selectedSet.has(s.id);
                  const count = pageCountFor(s.id);
                  const empty = checked && count === 0;
                  return (
                    <label className={`pb-option${checked ? ' is-on' : ''}`} key={s.id} title={s.hint}>
                      <input type="checkbox" checked={checked} onChange={() => toggleSection(s.id)} />
                      <span className="pb-option-text">
                        <strong>{s.label}</strong>
                        <em>{s.hint}</em>
                      </span>
                      {checked && <span className={`pb-option-pages${empty ? ' is-empty' : ''}`}>{empty ? 'empty' : `${count}p`}</span>}
                    </label>
                  );
                })}
              </div>
              <div className="pb-options-actions">
                <button type="button" className="btn btn-sm" onClick={saveAsGlobalDefault} title="Save this section selection as the default for other builds">
                  <Save size={13} aria-hidden="true" /> Save as global default
                </button>
                <button type="button" className="btn btn-sm" onClick={useGlobalDefault} disabled={!selection.isOverride} title="Clear this build’s override and use the global default">
                  <RotateCcw size={13} aria-hidden="true" /> Use global default
                </button>
                <span className="pb-options-state">{selection.isOverride ? 'This build uses custom sheet options.' : 'Using the global default for this build.'}</span>
              </div>
              <div className="pb-options-progress">
                <div>
                  <strong>{stepSet.size}</strong> route step{stepSet.size === 1 ? '' : 's'} · <strong>{shopSet.size}</strong> shopping item{shopSet.size === 1 ? '' : 's'} checked
                </div>
                <button type="button" className="btn btn-sm btn-ghost" onClick={resetProgress} disabled={progress.steps.length === 0 && progress.shop.length === 0}>
                  <RotateCcw size={13} aria-hidden="true" /> Reset check-offs
                </button>
              </div>
              <p className="pb-options-note">Check-offs save on this device per build. Printed checkboxes stay blank so paper sheets are reusable.</p>
            </div>
          </details>
        </aside>
      </div>

      <Modal open={shareOpen} onClose={() => setShareOpen(false)} title="Share this build" subtitle="Saved builds stay on this device. A link, code, or exported file moves a build to another device." size="md">
        <div className="pb-share">
          <label className="pb-share-field">
            <span>Share link</span>
            <textarea className="input" readOnly rows={2} value={shareUrl} aria-label="Share link" onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn btn-sm" onClick={() => shareCopy('url')}><Copy size={13} aria-hidden="true" /> {copiedKey === 'url' ? 'Copied' : 'Copy link'}</button>
          </label>
          <label className="pb-share-field">
            <span>Share code</span>
            <textarea className="input" readOnly rows={3} value={shareCode} aria-label="Share code" onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="btn btn-sm" onClick={() => shareCopy('code')}><Copy size={13} aria-hidden="true" /> {copiedKey === 'code' ? 'Copied' : 'Copy code'}</button>
          </label>
          <div className="row-wrap">
            <button type="button" className="btn btn-sm" onClick={() => downloadJson(build)}><Download size={13} aria-hidden="true" /> Export .atlas.json</button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setShareOpen(false)}>Close</button>
          </div>
        </div>
      </Modal>

      <Modal open={markdownOpen} onClose={() => setMarkdownOpen(false)} title="Markdown sheet" subtitle="Plain-text version of the build sheet for notes or forums." size="md">
        <div className="pb-share">
          <textarea className="input" readOnly rows={14} value={markdownText} aria-label="Markdown sheet" onFocus={(e) => e.currentTarget.select()} />
          <div className="row-wrap">
            <button type="button" className="btn btn-sm btn-primary" onClick={async () => { const ok = await copyText(markdownText); setNotice(ok ? 'Markdown copied.' : 'Clipboard blocked — select the text and copy it manually.'); }}>
              <Copy size={13} aria-hidden="true" /> Copy Markdown
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setMarkdownOpen(false)}>Close</button>
          </div>
        </div>
      </Modal>

      {notice && <div className="toast" role="status"><CheckCircle2 size={14} aria-hidden="true" /> {notice}</div>}
    </div>
  );
}
