import { useMemo, useState } from 'react';
import {
  AlertTriangle, BookOpen, Check, ChevronDown, ChevronUp, ExternalLink, Info, Plus, Sparkles, Trash2, X, XCircle,
} from 'lucide-react';
import type { Build, PickerItem, RelicPlan, SourceClaim } from '../../lib/types';
import { useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import {
  activePerkPoints,
  anointmentCap,
  isRoyalPerkActive,
  relicCostTotal,
  specPerks,
  validateBuild,
} from '../../lib/build';
import { formatNumber } from '../../lib/format';
import { Button, Stepper } from '../../components/ui';
import { Picker } from '../../components/Picker';
import { SourceList } from '../../components/SourceCard';
import './team.css';

const GUILD_WIKI_URL = 'https://siralimultimate.wiki.gg/wiki/Guilds';
const SPEC_ROMAN = ['I', 'II', 'III', 'IV', 'V'];

function roman(n: number): string {
  return SPEC_ROMAN[n - 1] ?? String(n);
}

function newRelicPlanId(): string {
  return `relic_${Math.random().toString(36).slice(2, 9)}${Date.now().toString(36).slice(-3)}`;
}

function letterBand(family: string): string {
  const c = family.trim().charAt(0).toUpperCase();
  if (c <= 'F') return 'A–F';
  if (c <= 'L') return 'G–L';
  if (c <= 'R') return 'M–R';
  return 'S–Z';
}

function SourceToggle({ claims, label = 'Sources' }: { claims: SourceClaim[]; label?: string }) {
  const [open, setOpen] = useState(false);
  const known = claims.filter((c) => c.confidence !== 'unknown').length;
  return (
    <div className="team-source">
      <button type="button" className="team-source-toggle" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <BookOpen size={14} aria-hidden="true" />
        <span>{open ? 'Hide sources' : label}</span>
        <span className="team-source-count">
          {claims.length === 0 ? 'Unknown' : `${known}/${claims.length} sourced`}
        </span>
        {open ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
      </button>
      {open && (
        <div className="team-source-body">
          <SourceList claims={claims} emptyText="Unknown — no source recorded for this item in the 2.0 snapshot." />
        </div>
      )}
    </div>
  );
}

export function TeamPanel({ build }: { build: Build }) {
  const { data, index } = useAppData();
  const { updateBuild } = useBuilds();
  const update = (updater: (b: Build) => Build) => updateBuild(build.id, updater);

  const [specPickerOpen, setSpecPickerOpen] = useState(false);
  const [anointPickerOpen, setAnointPickerOpen] = useState(false);
  const [relicPickerOpen, setRelicPickerOpen] = useState(false);
  const [relicPickerTarget, setRelicPickerTarget] = useState<string | null>(null);
  const [cardPickerOpen, setCardPickerOpen] = useState(false);

  const teamIssues = useMemo(
    () => validateBuild(build, data, index).filter((i) => i.scope === 'team'),
    [build, data, index],
  );

  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const perks = useMemo(() => specPerks(build, data), [build, data]);
  const points = useMemo(() => activePerkPoints(build, data), [build, data]);

  // --- Anointment state -----------------------------------------------------
  const ar = data.rules.anointmentRules;
  const cap = anointmentCap(build, data);
  const highbornActive = isRoyalPerkActive(build, data, 'Highborn');
  const masterActive = isRoyalPerkActive(build, data, 'Master of All');
  const isRoyal = spec?.name === 'Royal';
  const overCap = build.anointments.length > cap;

  const capParts: string[] = [`base ${ar.baseCap}`];
  if (highbornActive) capParts.push(`Highborn +${build.ascensionAllSpecs ? ar.royal.highbornAscensionExtra : ar.royal.highbornExtra}`);
  if (masterActive) capParts.push(`Master of All +${ar.royal.masterOfAllExtra}`);

  const seenAnoints = new Set<string>();
  const anointRows = build.anointments.map((pid, i) => {
    const perk = index.perkById.get(pid) ?? null;
    let issue: string | null = null;
    if (!perk) issue = 'Unknown perk';
    else if (!perk.anointmentEligible) {
      issue = perk.anointmentExcludedBy2_0 ? 'Ineligible — excluded in 2.0' : 'Ineligible as an Anointment';
    } else if (seenAnoints.has(pid)) issue = 'Duplicate selection';
    if (perk) seenAnoints.add(pid);
    return { pid, i, perk, issue };
  });

  // --- Relic state ----------------------------------------------------------
  const relicRules = data.rules.relicRules;
  const relicTotal = build.relics.reduce(
    (sum, rp) => sum + (rp.relicId ? relicCostTotal(rp.rank, data).total : 0),
    0,
  );

  // --- Card / guild state ---------------------------------------------------
  const cardEntries = Object.entries(build.cardTargets).filter(([, tier]) => (tier ?? 0) > 0);
  const guildEntries = Object.entries(build.guildTargets).filter(([, rank]) => (rank ?? 0) > 0);

  // --- Picker item builders -------------------------------------------------
  const specItems = useMemo<PickerItem[]>(
    () => data.specs.map((s) => {
      const group = s.isNew2_0 ? 'New in 2.0' : s.isChallenge ? 'Challenge' : s.starterAllowed ? 'Starter-eligible' : 'Advanced';
      return {
        id: s.id,
        title: s.name,
        subtitle: `${s.abbreviation} · ${s.perkIds.length} perks · ${group}`,
        description: s.description,
        meta: s.isChallenge ? 'Challenge' : s.isNew2_0 ? '2.0' : s.starterAllowed ? 'Starter' : 'Advanced',
        badges: [
          ...(s.isNew2_0 ? [{ label: 'New in 2.0', tone: 'gold' }] : []),
          ...(s.isChallenge ? [{ label: 'Challenge', tone: 'red' }] : []),
        ],
        group,
        searchText: `${s.name} ${s.abbreviation} ${group} ${s.description} ${s.unlockText}`,
      };
    }),
    [data.specs],
  );

  const anointItems = useMemo<PickerItem[]>(() => {
    const chosen = new Set(build.anointments);
    return data.perks
      .filter((p) => p.anointmentEligible && !chosen.has(p.id))
      .map((p) => ({
        id: p.id,
        title: p.name,
        subtitle: `${p.specName} · ${p.ranks} rank${p.ranks === 1 ? '' : 's'} · ${formatNumber(p.costPerRank)} pts/rank`,
        description: p.text,
        meta: p.specName,
        badges: p.ascension ? [{ label: 'Ascension', tone: 'violet' }] : [],
        group: p.specName,
        searchText: `${p.name} ${p.specName} ${p.text}`,
      }));
  }, [data.perks, build.anointments]);

  const relicItems = useMemo<PickerItem[]>(
    () => data.relics.map((r) => {
      const sorted = [...r.ranks].sort((a, b) => a.rank - b.rank);
      const top = sorted.slice(0, 2);
      return {
        id: r.id,
        title: r.name,
        subtitle: `${r.title} · ${r.god} · ${r.statBonus}`,
        description: top.map((x) => `Rank ${x.rank}: ${x.text}`).join(' · '),
        badges: [{ label: `${r.ranks.length} effects`, tone: 'gold' }],
        meta: `+${relicRules.statBonusPerRankPct}% ${r.statBonus}/rank`,
        searchText: `${r.name} ${r.title} ${r.god} ${r.statBonus} ${r.ranks.map((x) => x.text).join(' ')}`,
      };
    }),
    [data.relics, relicRules.statBonusPerRankPct],
  );

  const cardItems = useMemo<PickerItem[]>(
    () => data.cards
      .filter((c) => !((build.cardTargets[c.id] ?? 0) > 0))
      .map((c) => {
        const tiers = [...c.tiers].sort((a, b) => a.tier - b.tier);
        return {
          id: c.id,
          title: `${c.family} cards`,
          subtitle: tiers.every((t) => t.required > 0)
            ? `Tiers at ${tiers.map((t) => t.required).join(' / ')} cards`
            : `Tier counts: ${tiers.map((t) => (t.required > 0 ? t.required : 'unlisted')).join(' / ')}`,
          description: tiers[0] ? `Tier I: ${tiers[0].text}` : undefined,
          meta: `${tiers.length} tiers`,
          group: letterBand(c.family),
          searchText: `${c.family} cards ${tiers.map((t) => t.text).join(' ')}`,
        };
      }),
    [data.cards, build.cardTargets],
  );

  // --- Handlers -------------------------------------------------------------
  const setSpec = (id: string) => update((b) => ({ ...b, specializationId: id }));
  const clearSpec = () => update((b) => ({ ...b, specializationId: null }));

  const setPerkRank = (perkId: string, rank: number) => update((b) => {
    const next = { ...b.perkRanks };
    if (rank <= 0) delete next[perkId];
    else next[perkId] = rank;
    return { ...b, perkRanks: next };
  });

  const clearPerkRanks = () => update((b) => {
    if (!spec) return b;
    const next = { ...b.perkRanks };
    for (const id of new Set([...spec.perkIds, ...perks.map((p) => p.id)])) delete next[id];
    return { ...b, perkRanks: next };
  });

  const addAnointment = (perkId: string) => update((b) => (
    b.anointments.includes(perkId) ? b : { ...b, anointments: [...b.anointments, perkId] }
  ));

  const removeAnointmentAt = (removeIndex: number) => update((b) => ({
    ...b,
    anointments: b.anointments.filter((_, i) => i !== removeIndex),
  }));

  const addRelic = (relicId: string) => update((b) => ({
    ...b,
    relics: [...b.relics, { id: newRelicPlanId(), relicId, bearer: null, rank: 10 }],
  }));

  const changeRelic = (planId: string, relicId: string) => update((b) => ({
    ...b,
    relics: b.relics.map((r) => (r.id === planId ? { ...r, relicId } : r)),
  }));

  const updateRelic = (planId: string, patch: Partial<RelicPlan>) => update((b) => ({
    ...b,
    relics: b.relics.map((r) => (r.id === planId ? { ...r, ...patch } : r)),
  }));

  const removeRelic = (planId: string) => update((b) => ({
    ...b,
    relics: b.relics.filter((r) => r.id !== planId),
  }));

  const openAddRelic = () => {
    setRelicPickerTarget(null);
    setRelicPickerOpen(true);
  };

  const openChangeRelic = (planId: string) => {
    setRelicPickerTarget(planId);
    setRelicPickerOpen(true);
  };

  const setCardTarget = (setId: string, tier: number) => update((b) => {
    const next = { ...b.cardTargets };
    if (tier <= 0) delete next[setId];
    else next[setId] = tier;
    return { ...b, cardTargets: next };
  });

  const addCardSet = (setId: string) => update((b) => {
    if ((b.cardTargets[setId] ?? 0) > 0) return b;
    return { ...b, cardTargets: { ...b.cardTargets, [setId]: 1 } };
  });

  const removeCardSet = (setId: string) => update((b) => {
    const next = { ...b.cardTargets };
    delete next[setId];
    return { ...b, cardTargets: next };
  });

  const setGuildTarget = (guildId: string, rank: number) => update((b) => {
    const next = { ...b.guildTargets };
    if (rank <= 0) delete next[guildId];
    else next[guildId] = rank;
    return { ...b, guildTargets: next };
  });

  const setNotes = (notes: string) => update((b) => ({ ...b, notes }));

  const hasAnyPerkRanks = perks.some((p) => (points.ranks[p.id] ?? 0) > 0);

  return (
    <div className="team-panel">
      {teamIssues.length > 0 && (
        <div className="team-issues" role="status" aria-live="polite" aria-label="Team legality issues">
          {teamIssues.map((issue) => (
            <div key={issue.id} className={`team-issue team-issue-${issue.severity}`}>
              {issue.severity === 'error'
                ? <XCircle size={15} aria-hidden="true" />
                : issue.severity === 'warning'
                  ? <AlertTriangle size={15} aria-hidden="true" />
                  : <Info size={15} aria-hidden="true" />}
              <span>{issue.message}</span>
            </div>
          ))}
        </div>
      )}

      {/* 1 · Specialization ================================================== */}
      <section className="team-section" aria-labelledby="team-spec-title">
        <div className="team-section-head">
          <div>
            <div className="eyebrow">01 · Team identity</div>
            <h2 id="team-spec-title" className="team-section-title">Specialization</h2>
            <p className="team-section-help">
              Pick one of the {data.specs.length} specializations in the 2.0 snapshot. Switching keeps every tree&apos;s stored perk ranks.
            </p>
          </div>
          {spec && <span className="team-section-chip" aria-hidden="true">{spec.abbreviation}</span>}
        </div>
        <div className="team-section-body">
          {spec ? (
            <div className="team-spec">
              <div className="team-spec-top">
                <div className="team-spec-id">
                  <span className="team-spec-abbr" aria-hidden="true">{spec.abbreviation}</span>
                  <div>
                    <div className="team-spec-name">{spec.name}</div>
                    <div className="team-tag-row">
                      {spec.isChallenge && <span className="mini-tag mini-red">Challenge</span>}
                      {spec.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
                      {spec.starterAllowed && <span className="mini-tag mini-green">Starter-eligible</span>}
                      {!spec.isNew2_0 && !spec.isChallenge && !spec.starterAllowed && <span className="mini-tag">Advanced</span>}
                      <span className="mini-tag mini-blue">{perks.length} perks</span>
                    </div>
                  </div>
                </div>
                <div className="team-row-actions">
                  <Button size="sm" variant="gold" onClick={() => setSpecPickerOpen(true)}>Change</Button>
                  <Button size="sm" variant="ghost" onClick={clearSpec}>Clear</Button>
                </div>
              </div>
              <p className="team-spec-desc">{spec.description}</p>
              {spec.unlockText && <p className="team-spec-unlock"><strong>Unlock:</strong> {spec.unlockText}</p>}
              <SourceToggle claims={spec.unlock} label="Unlock sources" />
            </div>
          ) : (
            <div className="team-empty">
              <div>
                <strong>{build.specializationId ? 'The stored specialization is not in this data snapshot.' : 'No specialization chosen yet.'}</strong>
                <p className="muted small">
                  {build.specializationId
                    ? 'Pick a specialization from the 2.0 snapshot to restore the perk tree.'
                    : `Pick a spec to open its perk tree and Anointment rules. ${data.specs.length} specializations are available in 2.0.`}
                </p>
              </div>
              <Button variant="primary" onClick={() => setSpecPickerOpen(true)}>
                <Sparkles size={15} aria-hidden="true" /> Choose specialization
              </Button>
            </div>
          )}
        </div>
      </section>

      {/* 2 · Perks =========================================================== */}
      <section className="team-section" aria-labelledby="team-perks-title">
        <div className="team-section-head">
          <div>
            <div className="eyebrow">02 · Perk tree</div>
            <h2 id="team-perks-title" className="team-section-title">Perks{spec ? ` — ${spec.name}` : ''}</h2>
            <p className="team-section-help">
              Perk ranks for the chosen specialization only. Points are earned from Realm Quests and shared across specializations. Atlas tracks total spend, but does not track unspent perk points.
            </p>
          </div>
          <div className="team-section-meta">
            <span className="pill pill-gold">{formatNumber(points.spent)} pts spent</span>
            {spec && (
              <Button
                size="sm"
                variant="ghost"
                onClick={clearPerkRanks}
                disabled={!hasAnyPerkRanks}
                title="Clear ranks for this specialization's perks. Other specializations keep their stored ranks."
              >
                Clear perks
              </Button>
            )}
          </div>
        </div>
        <div className="team-section-body">
          {!spec ? (
            <p className="team-muted-note">Choose a specialization above to see its perk tree.</p>
          ) : perks.length === 0 ? (
            <p className="team-muted-note">No perks are recorded for this specialization in the snapshot.</p>
          ) : (
            <div className="team-perk-list">
              {perks.map((p) => {
                const rank = Math.max(0, Math.min(p.ranks, points.ranks[p.id] ?? 0));
                const subtotal = rank * p.costPerRank;
                return (
                  <article key={p.id} className={`team-perk${rank > 0 ? ' is-active' : ''}`}>
                    <div className="team-perk-head">
                      <div className="team-perk-title-wrap">
                        <h3 className="team-perk-name">{p.name}</h3>
                        <div className="team-tag-row">
                          {p.ascension && <span className="mini-tag mini-violet">Ascension</span>}
                          {p.anointmentEligible
                            ? <span className="mini-tag mini-green">Anointment eligible</span>
                            : <span className="mini-tag">Not anointment</span>}
                          <span className="team-perk-tree">In {p.specName} tree · max {p.ranks}</span>
                        </div>
                      </div>
                      <div className="team-perk-control">
                        <Stepper
                          value={rank}
                          min={0}
                          max={p.ranks}
                          onChange={(v) => setPerkRank(p.id, v)}
                          ariaLabel={`${p.name} ranks`}
                        />
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost team-max-btn"
                          onClick={() => setPerkRank(p.id, p.ranks)}
                          disabled={rank >= p.ranks}
                        >
                          Max
                        </button>
                      </div>
                    </div>
                    <p className="team-perk-text">{p.text}</p>
                    <div className="team-perk-foot">
                      <span className={`team-perk-cost${rank > 0 ? ' has-cost' : ''}`}>
                        {formatNumber(p.costPerRank)} × {rank} = <strong>{formatNumber(subtotal)}</strong> pts
                      </span>
                      {p.anointmentEligible && <span className="team-perk-hint">Eligible for the Anointment bar below.</span>}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
          <p className="team-helpbox">
            <Info size={14} aria-hidden="true" />
            <span>{data.rules.teamRules.perkPointRule} Ranks in other specializations are kept when switching.</span>
          </p>
        </div>
      </section>

      {/* 3 · Anointments ===================================================== */}
      <section className="team-section" aria-labelledby="team-anoint-title">
        <div className="team-section-head">
          <div>
            <div className="eyebrow">03 · Borrowed perks</div>
            <h2 id="team-anoint-title" className="team-section-title">Anointments</h2>
            <p className="team-section-help">
              Equip eligible perks from any specialization. Anointment use does not require the specialization that grants the perk.
            </p>
          </div>
          <div className="team-section-meta">
            <span className={`team-count-pill${overCap ? ' is-bad' : ''}`}>{build.anointments.length} / {cap} equipped</span>
          </div>
        </div>
        <div className="team-section-body">
          <div className="team-cap">
            <div className="team-cap-row">
              <span className="team-field-label">Effective cap</span>
              <span className="team-cap-formula">{capParts.join(' + ')} = <strong>{cap}</strong></span>
            </div>
            {isRoyal && (
              <label className="team-check">
                <input
                  type="checkbox"
                  checked={build.ascensionAllSpecs}
                  onChange={(e) => update((b) => ({ ...b, ascensionAllSpecs: e.target.checked }))}
                />
                <span>
                  <strong>Highborn: all other non-challenge specializations are ascended (+{ar.royal.highbornAscensionExtra} instead of +{ar.royal.highbornExtra})</strong>
                  <span className="team-check-help">
                    Royal only. When Highborn has at least 1 rank, this raises the Anointment cap from base {ar.baseCap} + {ar.royal.highbornExtra} to base {ar.baseCap} + {ar.royal.highbornAscensionExtra} (Master of All still adds +{ar.royal.masterOfAllExtra}).
                    {highbornActive ? ' Highborn is active now.' : ' Highborn is not active yet — put at least 1 rank in it.'}
                  </span>
                </span>
              </label>
            )}
            {overCap && (
              <p className="team-inline-error" role="alert">
                <AlertTriangle size={14} aria-hidden="true" />
                {build.anointments.length} Anointments selected, but the cap is {cap}. Remove {build.anointments.length - cap} or raise the cap.
              </p>
            )}
          </div>

          {anointRows.length === 0 ? (
            <p className="team-muted-note">No Anointments equipped. Add up to {cap} from any specialization&apos;s eligible perks.</p>
          ) : (
            <ul className="team-anoint-list">
              {anointRows.map(({ pid, i, perk, issue }) => (
                <li key={`${pid}-${i}`} className={`team-anoint${issue ? ' has-issue' : ''}`}>
                  <div className="team-anoint-main">
                    <div className="team-anoint-head">
                      <strong>{perk ? perk.name : 'Unknown perk'}</strong>
                      {perk && <span className="pill pill-violet team-anoint-spec">{perk.specName}</span>}
                      {issue && <span className="mini-tag mini-red">{issue}</span>}
                    </div>
                    {perk
                      ? <p className="team-anoint-text">{perk.text}</p>
                      : <p className="team-anoint-text muted">The stored id “{pid}” is not in this data snapshot.</p>}
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => removeAnointmentAt(i)}
                    aria-label={`Remove ${perk ? perk.name : 'this Anointment'}`}
                  >
                    <X size={14} aria-hidden="true" /> Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <div className="team-row-wrap">
            <Button variant="secondary" size="sm" onClick={() => setAnointPickerOpen(true)}>
              <Plus size={15} aria-hidden="true" /> Add Anointment
            </Button>
            <span className="team-muted-inline">{anointItems.length} eligible perk{anointItems.length === 1 ? '' : 's'} available to add</span>
          </div>

          <div className="team-helpbox team-helpbox-col">
            <p><Info size={14} aria-hidden="true" /><span><strong>Where Anointments come from:</strong> {ar.sources}</span></p>
            <p><Sparkles size={14} aria-hidden="true" /><span>{ar.sourceKind}</span></p>
          </div>
        </div>
      </section>

      {/* 4 · Relics ========================================================== */}
      <section className="team-section" aria-labelledby="team-relic-title">
        <div className="team-section-head">
          <div>
            <div className="eyebrow">04 · Reliquary</div>
            <h2 id="team-relic-title" className="team-section-title">Relics</h2>
            <p className="team-section-help">
              Each Relic is awakened for {formatNumber(relicRules.unlockCostPiety)} Piety and upgraded with Piety. Every 10 ranks unlocks a listed effect; one Relic per creature, and the same Relic cannot be attuned twice in a party.
            </p>
          </div>
          <div className="team-section-meta">
            <span className="pill pill-gold">{build.relics.length} planned · {formatNumber(relicTotal)} Piety</span>
            <Button size="sm" variant="primary" onClick={openAddRelic}>
              <Plus size={15} aria-hidden="true" /> Add relic
            </Button>
          </div>
        </div>
        <div className="team-section-body">
          {build.relics.length === 0 ? (
            <p className="team-muted-note">
              No Relics planned. Add one to pick a bearer, set a rank target, and see the Piety cost and unlocked effects.
            </p>
          ) : (
            <div className="team-relic-list">
              {build.relics.map((rp) => {
                const relic = rp.relicId ? index.relicById.get(rp.relicId) ?? null : null;
                const cost = relicCostTotal(rp.rank, data);
                const relicIssues = teamIssues.filter((i) => i.field === `relic:${rp.id}`);
                const rankValue = Math.max(1, Math.min(100, Math.round(rp.rank || 1)));
                const rankRows = relic ? [...relic.ranks].sort((a, b) => a.rank - b.rank) : [];
                const unlocked = rankRows.filter((x) => x.rank <= rp.rank);
                const locked = rankRows.filter((x) => x.rank > rp.rank);
                const newestRank = unlocked.length ? unlocked[unlocked.length - 1].rank : null;
                const bearerSlot = rp.bearer != null && rp.bearer >= 0 && rp.bearer <= 5 ? build.party[rp.bearer] : null;
                const bearerEmpty = rp.bearer != null && rp.bearer >= 0 && rp.bearer <= 5 && !bearerSlot?.creatureId;

                return (
                  <article key={rp.id} className="team-relic">
                    <div className="team-relic-head">
                      <div className="team-relic-title">
                        <h3>{relic ? relic.name : rp.relicId ? 'Unknown Relic' : 'Relic not chosen'}</h3>
                        {relic && (
                          <p className="team-relic-sub">
                            {relic.title} · <span className="team-relic-god">{relic.god}</span> · {relic.statBonus} bonus
                          </p>
                        )}
                      </div>
                      <div className="team-row-actions">
                        <Button size="sm" variant="secondary" onClick={() => openChangeRelic(rp.id)}>Change</Button>
                        <Button size="sm" variant="ghost" onClick={() => removeRelic(rp.id)} aria-label={`Remove ${relic ? relic.name : 'relic'}`}>
                          <Trash2 size={14} aria-hidden="true" /> Remove
                        </Button>
                      </div>
                    </div>

                    {relicIssues.map((issue) => (
                      <p key={issue.id} className={`team-inline-${issue.severity}`}>
                        <AlertTriangle size={14} aria-hidden="true" /> {issue.message}
                      </p>
                    ))}

                    {!relic ? (
                      <p className="team-muted-note">
                        {rp.relicId
                          ? `The stored Relic id “${rp.relicId}” is not in this data snapshot. Choose a Relic to replace it.`
                          : 'No Relic selected yet. Use Change to pick one.'}
                      </p>
                    ) : (
                      <>
                        <div className="team-relic-controls">
                          <div className="team-field">
                            <span className="team-field-label">Rank</span>
                            <div className="team-rank-control">
                              <Stepper
                                value={rankValue}
                                min={1}
                                max={100}
                                onChange={(v) => updateRelic(rp.id, { rank: v })}
                                ariaLabel={`${relic.name} rank`}
                              />
                              <input
                                type="range"
                                className="team-range"
                                min={1}
                                max={100}
                                value={rankValue}
                                onChange={(e) => updateRelic(rp.id, { rank: Number(e.target.value) })}
                                aria-label={`${relic.name} rank slider`}
                              />
                              <span className="team-rank-value">Rank {rp.rank}</span>
                            </div>
                          </div>
                          <label className="team-field">
                            <span className="team-field-label">Bearer</span>
                            <select
                              className="select team-bearer-select"
                              value={rp.bearer == null ? '' : String(rp.bearer)}
                              onChange={(e) => updateRelic(rp.id, { bearer: e.target.value === '' ? null : Number(e.target.value) })}
                              aria-label={`${relic.name} bearer`}
                            >
                              <option value="">Unattuned</option>
                              {build.party.map((slot, si) => {
                                const c = slot.creatureId ? index.creatureById.get(slot.creatureId) : null;
                                return (
                                  <option key={si} value={si}>{`Slot ${si + 1} — ${c ? c.name : 'Empty'}`}</option>
                                );
                              })}
                            </select>
                          </label>
                        </div>

                        {bearerEmpty && (
                          <p className="team-inline-warning">
                            <AlertTriangle size={14} aria-hidden="true" /> Slot {rp.bearer != null ? rp.bearer + 1 : '?'} has no creature yet.
                          </p>
                        )}

                        <div className="team-cost-card">
                          <div className="team-cost-row">
                            <span>Awaken <strong>{formatNumber(cost.unlock)}</strong></span>
                            <span aria-hidden="true">+</span>
                            <span>upgrades <strong>{formatNumber(cost.upgrades)}</strong></span>
                            <span aria-hidden="true">=</span>
                            <span className="team-cost-total"><strong>{formatNumber(cost.total)}</strong> Piety</span>
                          </div>
                          <p className="team-cost-note">
                            {relicRules.upgradeCostFormula}. Stat bonus: +{relicRules.statBonusPerRankPct}% {relic.statBonus} per rank.
                          </p>
                        </div>

                        <div className="team-relic-effects">
                          <div className="team-field-label">Unlocked effects ({unlocked.length}/{rankRows.length})</div>
                          {unlocked.length === 0 ? (
                            <p className="team-muted-note">
                              No rank effects yet — the first unlocks at rank {rankRows[0]?.rank ?? 10}.
                            </p>
                          ) : (
                            <ul className="team-effect-list">
                              {unlocked.map((x) => (
                                <li key={x.rank} className={x.rank === newestRank ? 'is-newest' : undefined}>
                                  <span className="team-rank-pill">Rank {x.rank}</span>
                                  <span className="team-effect-text">{x.text}</span>
                                  {x.rank === newestRank && <span className="mini-tag mini-gold">Newest</span>}
                                </li>
                              ))}
                            </ul>
                          )}
                          {locked.length > 0 && (
                            <details className="team-details">
                              <summary>Locked later ranks ({locked.length})</summary>
                              <ul className="team-effect-list is-locked">
                                {locked.map((x) => (
                                  <li key={x.rank}>
                                    <span className="team-rank-pill">Rank {x.rank}</span>
                                    <span className="team-effect-text">{x.text}</span>
                                  </li>
                                ))}
                              </ul>
                            </details>
                          )}
                        </div>

                        <SourceToggle claims={relic.acquisition} />
                      </>
                    )}
                  </article>
                );
              })}
            </div>
          )}

          <div className="team-helpbox team-helpbox-col">
            <p><Info size={14} aria-hidden="true" /><span>{relicRules.attunement}</span></p>
            <p><Info size={14} aria-hidden="true" /><span>{relicRules.unlockProject} {relicRules.pietySources}</span></p>
            <p>
              <BookOpen size={14} aria-hidden="true" />
              <span>
                Duplicate Relics, two Relics on one creature, and missing bearers are checked by validation above.
                Every rank in {relicRules.perkRanks.join(', ')} unlocks the next effect; ranks past 100 only add the stat bonus.
              </span>
            </p>
          </div>
        </div>
      </section>

      {/* 5 · Card targets ==================================================== */}
      <section className="team-section" aria-labelledby="team-cards-title">
        <div className="team-section-head">
          <div>
            <div className="eyebrow">05 · Account bonuses</div>
            <h2 id="team-cards-title" className="team-section-title">Card targets</h2>
            <p className="team-section-help">
              Track how many cards are needed for a family&apos;s account-wide set bonuses. Pick a target tier; reached tiers are highlighted.
            </p>
          </div>
          <div className="team-section-meta">
            <span className="pill pill-gold">{cardEntries.length} set{cardEntries.length === 1 ? '' : 's'} targeted</span>
            <Button size="sm" variant="primary" onClick={() => setCardPickerOpen(true)}>
              <Plus size={15} aria-hidden="true" /> Add card set
            </Button>
          </div>
        </div>
        <div className="team-section-body">
          {cardEntries.length === 0 ? (
            <p className="team-muted-note">
              No card sets targeted yet. Add a family to see its {data.cards.length > 0 ? 'three ' : ''}tiers and required card counts.
            </p>
          ) : (
            <div className="team-card-list">
              {cardEntries.map(([cid, rawTier]) => {
                const set = index.cardById.get(cid);
                if (!set) {
                  return (
                    <article key={cid} className="team-card-set">
                      <div className="team-card-head">
                        <div>
                          <h3>Unknown card set</h3>
                          <p className="team-card-sub">Target Tier {roman(rawTier)}</p>
                        </div>
                        <div className="team-row-actions">
                          <Button size="sm" variant="ghost" onClick={() => removeCardSet(cid)}>
                            <Trash2 size={14} aria-hidden="true" /> Remove
                          </Button>
                        </div>
                      </div>
                      <p className="team-inline-error">
                        <AlertTriangle size={14} aria-hidden="true" /> Card set “{cid}” is not in this data snapshot.
                      </p>
                    </article>
                  );
                }
                const tiers = [...set.tiers].sort((a, b) => a.tier - b.tier);
                const target = Math.max(0, Math.round(rawTier));
                const beyond = target > tiers.length;
                return (
                  <article key={cid} className={`team-card-set${target > 0 && !beyond ? ' is-targeted' : ''}`}>
                    <div className="team-card-head">
                      <div>
                        <h3>{set.family} cards</h3>
                        <p className="team-card-sub">
                          {tiers.map((t) => (t.required > 0 ? t.required : '—')).join(' / ')} cards across {tiers.length} tiers{tiers.some((t) => t.required <= 0) ? ' (— = unlisted)' : ''}
                          {target > 0 ? ` · target Tier ${roman(target)}` : ' · no target'}
                        </p>
                      </div>
                      <div className="team-row-actions">
                        <div className="team-segmented" role="group" aria-label={`${set.family} target tier`}>
                          {[0, ...tiers.map((t) => t.tier)].map((n) => (
                            <button
                              key={n}
                              type="button"
                              className={`team-seg-btn${target === n ? ' is-active' : ''}`}
                              aria-pressed={target === n}
                              onClick={() => setCardTarget(set.id, n)}
                            >
                              {n === 0 ? 'None' : roman(n)}
                            </button>
                          ))}
                        </div>
                        <Button size="sm" variant="ghost" onClick={() => removeCardSet(set.id)} aria-label={`Remove ${set.family} card set`}>
                          <Trash2 size={14} aria-hidden="true" /> Remove
                        </Button>
                      </div>
                    </div>
                    {beyond && (
                      <p className="team-inline-error" role="alert">
                        <AlertTriangle size={14} aria-hidden="true" /> Target Tier {roman(target)} is beyond this set&apos;s {tiers.length} tiers.
                      </p>
                    )}
                    <ul className="team-tier-list">
                      {tiers.map((t) => {
                        const reached = target >= t.tier;
                        const isTarget = target === t.tier;
                        return (
                          <li key={t.tier} className={`team-tier${reached ? ' is-reached' : ''}${isTarget ? ' is-target' : ''}`}>
                            <span className="team-tier-badge">{roman(t.tier)}</span>
                            <div className="team-tier-body">
                              <div className="team-tier-top">
                                <strong>{t.required > 0 ? `${t.required} cards` : 'Card count unlisted'}</strong>
                                <span className="team-tier-state">{isTarget ? 'Target' : reached ? 'Reached' : 'Not reached'}</span>
                              </div>
                              <p>{t.text}</p>
                            </div>
                            {reached
                              ? <Check size={16} className="team-tier-check" aria-label="Reached" />
                              : <span className="team-tier-lock" aria-hidden="true">—</span>}
                          </li>
                        );
                      })}
                    </ul>
                    <SourceToggle claims={set.acquisition} label="Drop & set sources" />
                  </article>
                );
              })}
            </div>
          )}

          <p className="team-helpbox">
            <Info size={14} aria-hidden="true" />
            <span>
              Card drops come from battles against that family&apos;s creatures and higher creature Knowledge improves drop odds.
              Card set effects are account-wide and can be toggled in the Cards menu.
            </span>
          </p>
        </div>
      </section>

      {/* 6 · Guilds ========================================================== */}
      <section className="team-section" aria-labelledby="team-guilds-title">
        <div className="team-section-head">
          <div>
            <div className="eyebrow">06 · Endgame goals</div>
            <h2 id="team-guilds-title" className="team-section-title">Guilds</h2>
            <p className="team-section-help">
              Set a target rank 0–50 for each Guild. Guild reputation rises in steps of 1,000; each rank improves a permanent bonus and unlocks shop offerings.
            </p>
          </div>
          <div className="team-section-meta">
            <span className="pill pill-gold">{guildEntries.length} / {data.reference.guilds.length} targeted</span>
          </div>
        </div>
        <div className="team-section-body">
          <div className="team-guild-list">
            {data.reference.guilds.map((g) => {
              const stored = build.guildTargets[g.id] ?? 0;
              const rank = Math.max(0, Math.min(50, Math.round(stored)));
              const outOfRange = stored < 0 || stored > 50;
              return (
                <article key={g.id} className={`team-guild${rank > 0 ? ' is-active' : ''}`}>
                  <div className="team-guild-main">
                    <div className="team-guild-head">
                      <h3>{g.name}</h3>
                      <span className="pill pill-gold">{g.currency}</span>
                      {rank > 0 && <span className="mini-tag mini-green">Target rank {rank}</span>}
                    </div>
                    <p className="team-guild-bonuses">
                      <span className="team-field-label">Bonuses</span> {g.bonuses.join(' · ')}
                    </p>
                    <p className="team-guild-meta">
                      <span>Receptionist: <strong>{g.receptionist}</strong></span>
                      <span>{g.unlock}</span>
                    </p>
                    {outOfRange && (
                      <p className="team-inline-error">
                        <AlertTriangle size={14} aria-hidden="true" /> Stored rank {stored} is outside 0–50.
                      </p>
                    )}
                  </div>
                  <div className="team-guild-control">
                    <span className="team-field-label">Target rank</span>
                    <Stepper
                      value={rank}
                      min={0}
                      max={50}
                      onChange={(v) => setGuildTarget(g.id, v)}
                      ariaLabel={`${g.name} target rank`}
                    />
                    <span className="team-guild-rank">{rank} / 50</span>
                    {rank > 0 && (
                      <button type="button" className="link-btn team-guild-clear" onClick={() => setGuildTarget(g.id, 0)}>
                        Clear
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          <div className="team-helpbox team-helpbox-col">
            <p><Info size={14} aria-hidden="true" /><span>{data.reference.guildNotes}</span></p>
            <p>
              <ExternalLink size={14} aria-hidden="true" />
              <span>
                Reference: <a href={GUILD_WIKI_URL} target="_blank" rel="noreferrer noopener">Siralim Ultimate Wiki — Guilds</a>
              </span>
            </p>
          </div>
        </div>
      </section>

      {/* 7 · Build notes ===================================================== */}
      <section className="team-section" aria-labelledby="team-notes-title">
        <div className="team-section-head">
          <div>
            <div className="eyebrow">07 · Strategy scratchpad</div>
            <h2 id="team-notes-title" className="team-section-title">Build notes</h2>
            <p className="team-section-help">
              Notes stay with the build and print in the Playbook. Use them for turn order, swap reminders, or why a pick bends a default rule.
            </p>
          </div>
          <div className="team-section-meta">
            <span className="muted small">{formatNumber(build.notes.length)} characters</span>
          </div>
        </div>
        <div className="team-section-body">
          <textarea
            className="input team-notes"
            rows={6}
            value={build.notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Strategy, reminders, rotation notes…"
            aria-labelledby="team-notes-title"
            spellCheck
          />
        </div>
      </section>

      {/* Pickers ============================================================= */}
      <Picker
        open={specPickerOpen}
        onClose={() => setSpecPickerOpen(false)}
        title={spec ? 'Change specialization' : 'Choose a specialization'}
        subtitle={`${data.specs.length} specializations in the 2.0 snapshot. Switching keeps every tree's stored perk ranks.`}
        items={specItems}
        selectedId={build.specializationId}
        onSelect={setSpec}
        placeholder="Search specializations by name, role, or unlock…"
        emptyText="No specialization matches that search."
      />

      <Picker
        open={anointPickerOpen}
        onClose={() => setAnointPickerOpen(false)}
        title="Add an Anointment"
        subtitle={`${anointItems.length} eligible perks not already equipped. Anointments work without their home specialization.`}
        items={anointItems}
        onSelect={addAnointment}
        placeholder="Search perks by name, specialization, or effect…"
        emptyText="Every eligible Anointment is already equipped."
      />

      <Picker
        open={relicPickerOpen}
        onClose={() => {
          setRelicPickerOpen(false);
          setRelicPickerTarget(null);
        }}
        title={relicPickerTarget ? 'Change Relic' : 'Add a Relic'}
        subtitle={`${data.relics.length} Relics in the 2.0 snapshot. Each is awakened for ${formatNumber(relicRules.unlockCostPiety)} Piety at the Reliquary.`}
        items={relicItems}
        selectedId={relicPickerTarget ? build.relics.find((r) => r.id === relicPickerTarget)?.relicId ?? undefined : undefined}
        onSelect={(id) => {
          if (relicPickerTarget) changeRelic(relicPickerTarget, id);
          else addRelic(id);
        }}
        placeholder="Search Relics by name, god, stat, or effect…"
        emptyText="No Relic matches that search."
      />

      <Picker
        open={cardPickerOpen}
        onClose={() => setCardPickerOpen(false)}
        title="Add a card set target"
        subtitle={`${data.cards.length} card families in the 2.0 snapshot. Adding a set starts its target at Tier I.`}
        items={cardItems}
        onSelect={addCardSet}
        placeholder="Search card sets by family or effect…"
        emptyText="Every card set is already targeted."
      />
    </div>
  );
}
