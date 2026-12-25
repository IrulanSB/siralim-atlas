import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import {
  AlertTriangle, Check, ChevronDown, ChevronLeft, ChevronRight, Plus, Sparkles, Trash2,
} from 'lucide-react';
import type { AppData, Build, DataIndexes, PartySlot, RelicPlan, ValidationIssue } from '../../lib/types';
import type { MaximizeOptionId } from '../../lib/maximize';
import {
  activePerkPoints, anointmentCap, relicCostTotal, specPerks,
} from '../../lib/build';
import { formatNumber } from '../../lib/format';
import { GameIcon } from '../../components/GameIcon';
import { InfoTip } from '../../components/InfoTip';
import { Stepper } from '../../components/ui';
import { GlossaryText } from './glossary';
import { specMeta } from './specChooserHelpers';
import { SetupWorkspace } from './SetupWorkspace';
import type { SetupDraft } from './setupHelpers';
import { SlotMore } from './SlotMore';
import type { SlotTools } from './SlotMore';
import type {
  GearTab, MaxPulse, OpenPicker, OpenSources, PatchSlot, TeamTab,
} from './types';
import { DEFAULT_TEAM_TAB, normalizeTeamTab } from './teamTabMemory';
import { AcquisitionPanel } from '../acquisition';
import './teamWorkspace.css';

export interface TeamWorkspaceProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  issues: ValidationIssue[];
  onUpdate: (updater: (b: Build) => Build, message?: string) => void;
  onOpenPicker: OpenPicker;
  openSources: OpenSources;
  onOpenChecks: () => void;
  patchSlot: PatchSlot;
  tools: SlotTools;
  /** Currently selected roster slot; its gear fields render in the flat gear categories. */
  activeSlot: number;
  activeTab?: TeamTab;
  onTabChange?: (tab: TeamTab) => void;
  onRunMax?: (actionId: MaximizeOptionId, slotIndex?: number) => void;
  maxPulse?: MaxPulse | null;
  setupFirstRun?: boolean;
  onSetupConfirm: (draft: SetupDraft) => void;
  onSetupSaveExit: (draft: SetupDraft) => void;
  onSetupSkip: () => void;
}

const TEAM_TABS: { id: TeamTab; label: string }[] = [
  { id: 'spec', label: 'Spec & Perks' },
  { id: 'artifact', label: 'Artifact' },
  { id: 'nether', label: 'Nether' },
  { id: 'gems', label: 'Spell Gems' },
  { id: 'slotNotes', label: 'Slot Notes' },
  { id: 'relics', label: 'Relics' },
  { id: 'cards', label: 'Cards' },
  { id: 'guilds', label: 'Guilds' },
  { id: 'notes', label: 'Build Notes' },
  { id: 'acquisition', label: 'Acquisition' },
];

const GEAR_PANE_BY_TAB: Partial<Record<TeamTab, GearTab>> = {
  artifact: 'artifact',
  nether: 'nether',
  gems: 'gems',
  slotNotes: 'notes',
};

function gearPaneToTab(pane: GearTab): TeamTab {
  return pane === 'notes' ? 'slotNotes' : pane;
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

interface TeamSummaryProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  onOpenSpec: () => void;
}

function TeamSummary({ build, data, index, onOpenSpec }: TeamSummaryProps) {
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const meta = spec ? specMeta(spec.id) : null;
  const perks = useMemo(() => specPerks(build, data), [build, data]);
  const points = useMemo(() => activePerkPoints(build, data), [build, data]);
  const cap = anointmentCap(build, data);
  const selectedPerks = perks
    .map((p) => ({ perk: p, rank: Math.max(0, Math.min(p.ranks, points.ranks[p.id] ?? 0)) }))
    .filter((entry) => entry.rank > 0);

  return (
    <section className="teamw-summary" aria-label="Build summary">
      <div className="teamw-summary-main">
        {spec ? (
          <>
            <span className="teamw-seal" aria-hidden="true">
              <GameIcon kind="spec" id={spec.id} size={26} animate="none" label={spec.name} />
            </span>
            <div className="teamw-summary-id">
              <div className="teamw-summary-title">
                <h2>{spec.name}</h2>
                {meta ? (
                  <span className="teamw-tags">
                    <span className="setup-tag is-acc" style={{ '--acc': meta.acc } as CSSProperties}>{meta.tags[0]}</span>
                    <span className="setup-tag">{meta.tags[1]}</span>
                  </span>
                ) : null}
              </div>
              <div className="teamw-metrics">
                <span><strong>{formatNumber(points.spent)}</strong> pts</span>
                <span><strong>{build.anointments.length}</strong> / {cap} Anointments</span>
                <span><strong>{selectedPerks.length}</strong> / {perks.length} perks ranked</span>
              </div>
            </div>
          </>
        ) : (
          <div className="teamw-summary-id">
            <div className="teamw-summary-title"><h2>No specialization</h2></div>
            <div className="teamw-metrics"><span>Specs, perks and Anointments live in Spec &amp; Perks.</span></div>
          </div>
        )}
      </div>
      <button type="button" className="btn btn-secondary btn-sm teamw-edit" onClick={onOpenSpec}>
        <Sparkles size={12} aria-hidden="true" /> Spec &amp; Perks
      </button>
      <div className="teamw-perk-chips" aria-label="Selected perks">
        {selectedPerks.length > 0 ? selectedPerks.map(({ perk, rank }) => (
          <InfoTip
            key={perk.id}
            plain
            placement="top"
            triggerClassName={`teamw-chip${build.anointments.includes(perk.id) ? ' is-anointed' : ''}`}
            label={`${perk.name} rank ${rank} of ${perk.ranks}: ${perk.text}`}
            content={(
              <span className="teamw-perk-tip">
                <b>Rank {rank} of {perk.ranks}{build.anointments.includes(perk.id) ? ' · Anointed' : ''}.</b>{' '}
                <GlossaryText text={perk.text} interactive={false} iconSize={11} />
              </span>
            )}
          >
            {perk.name} <b>{rank}/{perk.ranks}</b>
          </InfoTip>
        )) : (
          <span className="teamw-chip is-muted">No perks ranked yet — open Spec &amp; Perks</span>
        )}
        {build.anointments.length > 0 ? (
          <span className="teamw-anoint-line">
            <Sparkles size={11} aria-hidden="true" /> {build.anointments.length}/{cap} anointed
          </span>
        ) : null}
      </div>
    </section>
  );
}

export function TeamWorkspace({
  build, data, index, issues, onUpdate, onOpenPicker, openSources, onOpenChecks, patchSlot, tools,
  activeSlot, activeTab, onTabChange, onRunMax, maxPulse,
  setupFirstRun = false, onSetupConfirm, onSetupSaveExit, onSetupSkip,
}: TeamWorkspaceProps) {
  const initialTab = normalizeTeamTab(activeTab ?? DEFAULT_TEAM_TAB);
  const [localTab, setLocalTab] = useState<TeamTab>(initialTab);
  const tab = activeTab !== undefined ? normalizeTeamTab(activeTab) : localTab;
  const setTab = (next: TeamTab) => {
    setLocalTab(next);
    if (next !== tab) onTabChange?.(next);
  };

  const tabsRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [tabOverflow, setTabOverflow] = useState({ overflow: false, left: false, right: false });

  const measureTabs = useCallback(() => {
    const el = tabsRef.current;
    if (!el) return;
    const overflow = el.scrollWidth > el.clientWidth + 1;
    const left = overflow && el.scrollLeft > 1;
    const right = overflow && el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setTabOverflow((prev) => (prev.overflow === overflow && prev.left === left && prev.right === right
      ? prev
      : { overflow, left, right }));
  }, []);

  const scrollTabIntoView = useCallback((id: TeamTab) => {
    const scroller = tabsRef.current;
    const el = tabRefs.current[id];
    if (!scroller || !el) return;
    const sRect = scroller.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const pad = 8;
    let next = scroller.scrollLeft;
    if (eRect.left < sRect.left + pad) next -= sRect.left + pad - eRect.left;
    else if (eRect.right > sRect.right - pad) next += eRect.right - (sRect.right - pad);
    if (next !== scroller.scrollLeft) scroller.scrollLeft = Math.max(0, next);
    measureTabs();
  }, [measureTabs]);

  useEffect(() => {
    measureTabs();
    const scroller = tabsRef.current;
    if (!scroller) return;
    const sync = () => {
      measureTabs();
      scrollTabIntoView(tab);
    };
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(sync) : null;
    ro?.observe(scroller);
    window.addEventListener('resize', sync);
    return () => {
      ro?.disconnect();
      window.removeEventListener('resize', sync);
    };
  }, [measureTabs, scrollTabIntoView, tab]);

  // Remembered/active category should always be visible on mount and on every change (including
  // the reflow when the overflow chevrons first appear and narrow the scroller).
  useEffect(() => {
    scrollTabIntoView(tab);
  }, [tab, scrollTabIntoView, tabOverflow.overflow]);

  const scrollTabsBy = (dir: -1 | 1) => {
    const el = tabsRef.current;
    if (!el) return;
    el.scrollLeft += dir * Math.max(120, Math.round(el.clientWidth * 0.7));
    measureTabs();
  };

  const moveTabFocus = (from: TeamTab, step: 1 | -1 | 'first' | 'last') => {
    const idx = TEAM_TABS.findIndex((t) => t.id === from);
    if (idx < 0) return;
    const nextIdx = step === 'first'
      ? 0
      : step === 'last'
        ? TEAM_TABS.length - 1
        : (idx + step + TEAM_TABS.length) % TEAM_TABS.length;
    const next = TEAM_TABS[nextIdx].id;
    setTab(next);
    tabRefs.current[next]?.focus();
  };

  const onTabListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const id = (e.target as HTMLElement | null)?.dataset?.teamTab as TeamTab | undefined;
    if (!id) return;
    if (e.key === 'ArrowRight') { e.preventDefault(); moveTabFocus(id, 1); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); moveTabFocus(id, -1); }
    else if (e.key === 'Home') { e.preventDefault(); moveTabFocus(id, 'first'); }
    else if (e.key === 'End') { e.preventDefault(); moveTabFocus(id, 'last'); }
  };

  const relicTotal = build.relics.reduce((sum, rp) => sum + (rp.relicId ? relicCostTotal(rp.rank, data).total : 0), 0);
  const cardEntries = Object.entries(build.cardTargets).filter(([, tier]) => (tier ?? 0) > 0);
  const guildEntries = Object.entries(build.guildTargets).filter(([, rank]) => (rank ?? 0) > 0);
  const selectedSlotIndex = Math.max(0, Math.min(Math.max(0, build.party.length - 1), activeSlot));
  const selectedSlot = build.party[selectedSlotIndex] ?? null;
  const selectedCreature = selectedSlot?.creatureId ? index.creatureById.get(selectedSlot.creatureId) ?? null : null;
  const slotIssues = issues.filter((i) => i.scope === 'slot' && i.slotIndex === selectedSlotIndex);

  const updateRelic = (planId: string, patch: Partial<RelicPlan>) => {
    onUpdate((b) => ({ ...b, relics: b.relics.map((r) => (r.id === planId ? { ...r, ...patch } : r)) }));
  };
  const removeRelic = (planId: string, name: string) => {
    onUpdate((b) => ({ ...b, relics: b.relics.filter((r) => r.id !== planId) }), `Removed ${name}.`);
  };
  const setCardTarget = (setId: string, tier: number) => {
    onUpdate((b) => {
      const next = { ...b.cardTargets };
      if (tier <= 0) delete next[setId];
      else next[setId] = tier;
      return { ...b, cardTargets: next };
    });
  };
  const removeCardSet = (setId: string, label: string) => {
    onUpdate((b) => {
      const next = { ...b.cardTargets };
      delete next[setId];
      return { ...b, cardTargets: next };
    }, `Removed ${label} target.`);
  };
  const setGuildTarget = (guildId: string, rank: number) => {
    onUpdate((b) => {
      const next = { ...b.guildTargets };
      if (rank <= 0) delete next[guildId];
      else next[guildId] = rank;
      return { ...b, guildTargets: next };
    });
  };

  const tabCount = (id: TeamTab): number => {
    if (id === 'relics') return build.relics.length;
    if (id === 'cards') return cardEntries.length;
    if (id === 'guilds') return guildEntries.length;
    if (id === 'notes') return build.notes.trim() ? 1 : 0;
    if (id === 'slotNotes') return selectedSlot?.notes.trim() ? 1 : 0;
    return 0;
  };

  const gearPane = GEAR_PANE_BY_TAB[tab];

  return (
    <div className="teamw" data-team-tab={tab}>
      <div className="teamw-tabs-shell">
        <button
          type="button"
          className="teamw-tabscroll is-left"
          hidden={!tabOverflow.overflow}
          disabled={!tabOverflow.left}
          onClick={() => scrollTabsBy(-1)}
          aria-label="Scroll categories left"
          tabIndex={tabOverflow.overflow && tabOverflow.left ? 0 : -1}
        >
          <ChevronLeft size={14} aria-hidden="true" />
        </button>
        <div className={`teamw-tabs-wrap${tabOverflow.left ? ' has-left' : ''}${tabOverflow.right ? ' has-right' : ''}`}>
          <div
            className="teamw-tabs"
            role="tablist"
            aria-label="Sheet categories"
            aria-orientation="horizontal"
            ref={tabsRef}
            onScroll={measureTabs}
            onKeyDown={onTabListKeyDown}
          >
            {TEAM_TABS.map((t) => {
              const count = tabCount(t.id);
              return (
                <button
                  key={t.id}
                  ref={(el) => { tabRefs.current[t.id] = el; }}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.id}
                  tabIndex={tab === t.id ? 0 : -1}
                  id={`team-tab-${t.id}`}
                  aria-controls={`team-panel-${t.id}`}
                  className={`teamw-tab${tab === t.id ? ' is-active' : ''}`}
                  data-team-tab={t.id}
                  onClick={() => setTab(t.id)}
                >
                  {t.label}
                  {count > 0 ? <span className="teamw-tab-count">{count}</span> : null}
                </button>
              );
            })}
          </div>
        </div>
        <button
          type="button"
          className="teamw-tabscroll is-right"
          hidden={!tabOverflow.overflow}
          disabled={!tabOverflow.right}
          onClick={() => scrollTabsBy(1)}
          aria-label="Scroll categories right"
          tabIndex={tabOverflow.overflow && tabOverflow.right ? 0 : -1}
        >
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>

      {tab === 'spec' ? (
        <section className="teamw-panel teamw-spec" id="team-panel-spec" role="tabpanel" aria-labelledby="team-tab-spec" data-team-panel="spec">
          <SetupWorkspace
            key={build.id}
            build={build}
            data={data}
            index={index}
            firstRun={setupFirstRun || !build.specializationId}
            onConfirm={onSetupConfirm}
            onSaveExit={onSetupSaveExit}
            onSkip={onSetupSkip}
          />
        </section>
      ) : null}

      {gearPane && selectedSlot ? (
        <section
          className={`teamw-panel teamw-gear is-${tab}`}
          id={`team-panel-${tab}`}
          role="tabpanel"
          aria-labelledby={`team-tab-${tab}`}
          data-team-panel={tab}
        >
          <SlotMore
            slot={selectedSlot}
            slotIndex={selectedSlotIndex}
            slotCount={build.party.length}
            slotLabel={`Slot ${pad2(selectedSlotIndex + 1)}${selectedCreature ? ` · ${selectedCreature.name}` : selectedSlot.creatureId ? ' · Unknown creature' : ' · Empty slot'}`}
            build={build}
            data={data}
            index={index}
            issues={slotIssues}
            patchSlot={patchSlot}
            openPicker={onOpenPicker}
            openSources={openSources}
            onOpenChecks={onOpenChecks}
            tools={tools}
            onRunMax={onRunMax}
            maxPulse={maxPulse}
            activeTab={gearPane}
            onOpenCategory={(next) => setTab(gearPaneToTab(next))}
          />
        </section>
      ) : null}

      {(tab === 'relics' || tab === 'cards' || tab === 'guilds' || tab === 'notes') ? (
        <TeamSummary build={build} data={data} index={index} onOpenSpec={() => setTab('spec')} />
      ) : null}

      {tab === 'relics' ? (
        <section className="teamw-panel" id="team-panel-relics" role="tabpanel" aria-labelledby="team-tab-relics" data-team-panel="relics">
          <div className="teamw-panel-head">
            <div className="teamw-panel-title">
              <h3>Relics</h3>
              <span className="teamw-panel-meta">{build.relics.length} planned · {formatNumber(relicTotal)} Piety · awaken {formatNumber(data.rules.relicRules.unlockCostPiety)} Piety</span>
            </div>
            <div className="teamw-panel-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onRunMax?.('max-relics')}
                disabled={!onRunMax || build.relics.length === 0}
                aria-label="Max relic ranks — raise every planned Relic to rank 100"
              >
                Max relic ranks
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onOpenPicker({ kind: 'teamRelic', slotIndex: 0 })}>
                <Plus size={13} aria-hidden="true" /> Add Relic
              </button>
            </div>
          </div>
          {build.relics.length === 0 ? (
            <p className="teamw-empty">No Relics planned. Add one, then pick a bearer and target rank.</p>
          ) : (
            <div className="teamw-list">
              {build.relics.map((rp) => {
                const relic = rp.relicId ? index.relicById.get(rp.relicId) ?? null : null;
                const cost = relicCostTotal(rp.rank, data);
                const rank = Math.max(1, Math.min(100, Math.round(rp.rank || 1)));
                const effects = relic ? [...relic.ranks].sort((a, b) => a.rank - b.rank) : [];
                const unlocked = effects.filter((e) => e.rank <= rank);
                const locked = effects.filter((e) => e.rank > rank);
                const bearerInvalid = rp.bearer != null && (rp.bearer < 0 || rp.bearer >= build.party.length);
                return (
                  <article key={rp.id} className="teamw-relic">
                    <div className="teamw-relic-head">
                      <span className="teamw-relic-ico" aria-hidden="true">
                        <GameIcon kind="relic" id={relic?.id ?? rp.relicId ?? 'relic'} size={28} />
                      </span>
                      <div className="teamw-relic-id">
                        <h4>{relic ? relic.name : rp.relicId ? 'Unknown Relic' : 'Relic not chosen'}</h4>
                        {relic ? (
                          <p>
                            {relic.title}
                            {relic.god && !relic.title.toLowerCase().includes(relic.god.toLowerCase()) ? ` · ${relic.god}` : ''}
                            {' '}· +{data.rules.relicRules.statBonusPerRankPct}% {relic.statBonus}/rank
                          </p>
                        ) : (
                          <p className="is-warn"><AlertTriangle size={12} aria-hidden="true" /> Not in this data snapshot — choose another Relic.</p>
                        )}
                      </div>
                      <div className="teamw-row-actions">
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => onOpenPicker({ kind: 'teamRelic', slotIndex: 0, planId: rp.id })}>
                          Change
                        </button>
                        <button type="button" className="icon-btn" onClick={() => removeRelic(rp.id, relic?.name ?? 'relic')} aria-label={`Remove ${relic?.name ?? 'relic'}`}>
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    {relic ? (
                      <>
                        <div className="teamw-relic-controls">
                          <div className="teamw-field">
                            <span className="teamw-label">Rank</span>
                            <div className="teamw-rank">
                              <Stepper value={rank} min={1} max={100} onChange={(v) => updateRelic(rp.id, { rank: v })} ariaLabel={`${relic.name} rank`} />
                              <span className="teamw-rank-val">Rank {rp.rank}</span>
                              <span className="teamw-cost">{formatNumber(cost.total)} Piety</span>
                            </div>
                          </div>
                          <label className="teamw-field teamw-bearer">
                            <span className="teamw-label">Bearer</span>
                            <select
                              className="select select-sm"
                              value={rp.bearer == null ? '' : String(rp.bearer)}
                              aria-label={`${relic.name} bearer`}
                              onChange={(e) => updateRelic(rp.id, { bearer: e.target.value === '' ? null : Number(e.target.value) })}
                            >
                              <option value="">Unattuned — no bearer</option>
                              {build.party.map((slot, si) => {
                                const c = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
                                return (
                                  <option key={si} value={si}>
                                    Slot {pad2(si + 1)} — {c?.name ?? (slot.creatureId ? 'Unknown creature' : 'Empty')}
                                  </option>
                                );
                              })}
                            </select>
                            {bearerInvalid ? (
                              <span className="teamw-bearer-line is-warn">Invalid slot ({rp.bearer})</span>
                            ) : null}
                          </label>
                        </div>
                        <details className="teamw-details">
                          <summary>
                            <ChevronDown size={12} aria-hidden="true" />
                            {relic.name} effects — {unlocked.length}/{effects.length} unlocked
                          </summary>
                          <ul className="teamw-effect-list">
                            {unlocked.map((e) => (
                              <li key={e.rank} className="is-unlocked">
                                <span className="teamw-rank-pill">R{e.rank}</span>
                                <span><GlossaryText text={e.text} iconSize={11} /></span>
                                <Check size={12} aria-hidden="true" />
                              </li>
                            ))}
                            {locked.map((e) => (
                              <li key={e.rank} className="is-locked">
                                <span className="teamw-rank-pill">R{e.rank}</span>
                                <span><GlossaryText text={e.text} iconSize={11} /></span>
                              </li>
                            ))}
                          </ul>
                        </details>
                      </>
                    ) : null}
                  </article>
                );
              })}
            </div>
          )}
          <details className="teamw-details teamw-rules">
            <summary><ChevronDown size={12} aria-hidden="true" /> Relic rules &amp; Piety</summary>
            <p>{data.rules.relicRules.attunement} One Relic per creature; duplicates and missing bearers are flagged by Checks.</p>
            <p>{data.rules.relicRules.unlockProject} {data.rules.relicRules.pietySources}</p>
          </details>
        </section>
      ) : null}

      {tab === 'cards' ? (
        <section className="teamw-panel" id="team-panel-cards" role="tabpanel" aria-labelledby="team-tab-cards" data-team-panel="cards">
          <div className="teamw-panel-head">
            <div className="teamw-panel-title">
              <h3>Cards</h3>
              <span className="teamw-panel-meta">{cardEntries.length} set{cardEntries.length === 1 ? '' : 's'} targeted</span>
            </div>
            <div className="teamw-panel-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onRunMax?.('max-cards')}
                disabled={!onRunMax || cardEntries.length === 0}
                aria-label="Max to Tier III — raise every targeted card set to its highest tier"
              >
                Max to Tier III
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onOpenPicker({ kind: 'teamCard', slotIndex: 0 })}>
                <Plus size={13} aria-hidden="true" /> Add Card
              </button>
            </div>
          </div>
          {cardEntries.length === 0 ? (
            <p className="teamw-empty">No card sets targeted. Add a family to choose its tier.</p>
          ) : (
            <div className="teamw-list">
              {cardEntries.map(([cid, rawTier]) => {
                const set = index.cardById.get(cid);
                if (!set) {
                  return (
                    <article key={cid} className="teamw-card-set">
                      <div className="teamw-row-head">
                        <h4>Unknown card set</h4>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => removeCardSet(cid, cid)}>
                          <Trash2 size={12} aria-hidden="true" /> Remove
                        </button>
                      </div>
                      <p className="teamw-inline-warn"><AlertTriangle size={12} aria-hidden="true" /> Card set “{cid}” is not in this data snapshot.</p>
                    </article>
                  );
                }
                const tiers = [...set.tiers].sort((a, b) => a.tier - b.tier);
                const target = Math.max(0, Math.round(rawTier));
                return (
                  <article key={cid} className="teamw-card-set">
                    <div className="teamw-row-head">
                      <div className="teamw-row-title">
                        <h4>{set.family} cards</h4>
                        <p>{tiers.map((t) => (t.required > 0 ? t.required : '—')).join(' / ')} cards across {tiers.length} tiers · target {target > 0 ? `Tier ${ROMAN[target] ?? target}` : 'none'}</p>
                      </div>
                      <div className="teamw-row-actions">
                        <div className="teamw-seg" role="group" aria-label={`${set.family} target tier`}>
                          {[0, ...tiers.map((t) => t.tier)].map((n) => (
                            <button
                              key={n}
                              type="button"
                              className={`teamw-seg-btn${target === n ? ' is-active' : ''}`}
                              aria-pressed={target === n}
                              onClick={() => setCardTarget(set.id, n)}
                            >
                              {n === 0 ? 'None' : ROMAN[n] ?? n}
                            </button>
                          ))}
                        </div>
                        <button type="button" className="icon-btn" onClick={() => removeCardSet(set.id, `${set.family} cards`)} aria-label={`Remove ${set.family} cards target`}>
                          <Trash2 size={13} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                    <details className="teamw-details">
                      <summary><ChevronDown size={12} aria-hidden="true" /> Tier effects</summary>
                      <ul className="teamw-tier-list">
                        {tiers.map((t) => {
                          const reached = target >= t.tier;
                          return (
                            <li key={t.tier} className={`${reached ? 'is-reached' : ''}${target === t.tier ? ' is-target' : ''}`}>
                              <span className="teamw-rank-pill">{ROMAN[t.tier] ?? t.tier}</span>
                              <span className="teamw-tier-body">
                                <b>{t.required > 0 ? `${t.required} cards` : 'Card count unlisted'}{target === t.tier ? ' · Target' : reached ? ' · Reached' : ''}</b>
                                <span><GlossaryText text={t.text} iconSize={11} /></span>
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </details>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {tab === 'guilds' ? (
        <section className="teamw-panel" id="team-panel-guilds" role="tabpanel" aria-labelledby="team-tab-guilds" data-team-panel="guilds">
          <div className="teamw-panel-head">
            <div className="teamw-panel-title">
              <h3>Guilds</h3>
              <span className="teamw-panel-meta">{guildEntries.length} / {data.reference.guilds.length} targeted · rank 0–50</span>
            </div>
            <div className="teamw-panel-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onRunMax?.('max-guilds')}
                disabled={!onRunMax || guildEntries.length === 0}
                aria-label="Max to 50 — raise every targeted guild to rank 50"
              >
                Max to 50
              </button>
            </div>
          </div>
          <div className="teamw-list">
            {data.reference.guilds.map((g) => {
              const raw = build.guildTargets[g.id] ?? 0;
              const rank = Math.max(0, Math.min(50, Math.round(raw || 0)));
              return (
                <article key={g.id} className={`teamw-guild${rank > 0 ? ' is-active' : ''}`}>
                  <div className="teamw-guild-main">
                    <div className="teamw-guild-title">
                      <h4>{g.name}</h4>
                      <span className="teamw-currency">
                        <GameIcon kind="resource" id={g.currency.toLowerCase()} size={12} label={g.currency} /> {g.currency}
                      </span>
                      {rank > 0 ? <span className="teamw-rank-pill is-gold">Target {rank}</span> : null}
                    </div>
                    <details className="teamw-details">
                      <summary><ChevronDown size={12} aria-hidden="true" /> Bonuses &amp; unlock</summary>
                      <p><GlossaryText text={g.bonuses.join(' · ')} iconSize={11} /></p>
                      <p className="teamw-muted">Receptionist: {g.receptionist} · {g.unlock}</p>
                    </details>
                  </div>
                  <div className="teamw-guild-control">
                    <Stepper
                      value={rank}
                      min={0}
                      max={50}
                      onChange={(v) => setGuildTarget(g.id, v)}
                      ariaLabel={`${g.name} target rank`}
                    />
                    <span className="teamw-rank-val">{rank}/50</span>
                    {rank > 0 ? (
                      <button type="button" className="link-btn teamw-clear" onClick={() => setGuildTarget(g.id, 0)} aria-label={`Clear ${g.name} target rank`}>
                        Clear
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
          <details className="teamw-details teamw-rules">
            <summary><ChevronDown size={12} aria-hidden="true" /> Guild rank rules</summary>
            <p>{data.reference.guildNotes}</p>
          </details>
        </section>
      ) : null}

      {tab === 'notes' ? (
        <section className="teamw-panel" id="team-panel-notes" role="tabpanel" aria-labelledby="team-tab-notes" data-team-panel="notes">
          <div className="teamw-panel-head">
            <div className="teamw-panel-title">
              <h3>Build strategy</h3>
              <span className="teamw-panel-meta">{formatNumber(build.notes.length)} characters · prints in the Playbook</span>
            </div>
          </div>
          <label className="sr-only" htmlFor="teamw-notes">Build notes</label>
          <textarea
            id="teamw-notes"
            className="input teamw-notes"
            rows={8}
            value={build.notes}
            onChange={(e) => onUpdate((b) => ({ ...b, notes: e.target.value }))}
            placeholder="Turn order, swap reminders, why a pick bends a rule…"
            spellCheck
          />
        </section>
      ) : null}

      {tab === 'acquisition' ? (
        <section
          className="teamw-panel teamw-acq"
          id="team-panel-acquisition"
          role="tabpanel"
          aria-labelledby="team-tab-acquisition"
          data-team-panel="acquisition"
        >
          <AcquisitionPanel build={build} data={data} index={index} fill />
        </section>
      ) : null}
    </div>
  );
}
