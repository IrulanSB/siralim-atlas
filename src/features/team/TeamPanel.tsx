import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent as ReactDragEvent } from 'react';
import {
  AlertTriangle, BookOpen, Check, ChevronDown, ChevronUp, ExternalLink, GripVertical, Info, Plus, Sparkles, Trash2, X, XCircle,
} from 'lucide-react';
import type { Build, Perk, PickerItem, RelicPlan, SourceClaim } from '../../lib/types';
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
import { maximizeOptions } from '../../lib/maximize';
import type { MaximizeOptionId, MaximizeOptionSummary } from '../../lib/maximize';
import {
  movePerkOrder, normalizePerkOrder, prunePerkOrderForSpec, selectedPerksInOrder, setPerkRankWithOrder,
} from '../../lib/perkOrder';
import { formatNumber } from '../../lib/format';
import { Button, Modal, Stepper } from '../../components/ui';
import { AnointmentPips, BulkSweep, OrderBadge, SpecSeal } from '../../components/Motion';
import { Picker } from '../../components/Picker';
import { SourceList } from '../../components/SourceCard';
import { GameIcon } from '../../components/GameIcon';
import { renderStatusText } from '../../lib/statusText';
import type { MaxPulse } from '../workbench/types';
import './team.css';

const GUILD_WIKI_URL = 'https://siralimultimate.wiki.gg/wiki/Guilds';
const SPEC_ROMAN = ['I', 'II', 'III', 'IV', 'V'];

type TeamSectionId = 'spec' | 'perks' | 'anointments' | 'relics' | 'cards' | 'guilds' | 'notes';
type SectionIssueCounts = { error: number; warning: number; info: number };

const TEAM_SECTIONS: { id: TeamSectionId; label: string }[] = [
  { id: 'spec', label: 'Spec' },
  { id: 'perks', label: 'Perks' },
  { id: 'anointments', label: 'Anointments' },
  { id: 'relics', label: 'Relics' },
  { id: 'cards', label: 'Cards' },
  { id: 'guilds', label: 'Guilds' },
  { id: 'notes', label: 'Notes' },
];

function emptyIssueCounts(): SectionIssueCounts {
  return { error: 0, warning: 0, info: 0 };
}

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

/** Author abbreviation, or initials for the three 2.0 specs that have a null abbreviation in the snapshot. */
function specAbbr(spec: { name: string; abbreviation?: string | null }): string {
  const abbr = spec.abbreviation?.trim();
  if (abbr) return abbr;
  const words = spec.name.trim().split(/\s+/).filter(Boolean);
  if (words.length > 1) return words.map((word) => word[0]).join('').slice(0, 3).toUpperCase();
  return spec.name.trim().slice(0, 3).toUpperCase();
}

function sectionForIssue(field?: string): TeamSectionId | null {
  if (!field) return null;
  if (field === 'party' || field === 'specialization') return 'spec';
  if (field.startsWith('perk:')) return 'perks';
  if (field === 'anointments') return 'anointments';
  if (field.startsWith('relic:')) return 'relics';
  if (field.startsWith('cards:')) return 'cards';
  if (field.startsWith('guilds:')) return 'guilds';
  return null;
}

function issueSummary(counts: SectionIssueCounts): string {
  const parts: string[] = [];
  if (counts.error) parts.push(`${counts.error} error${counts.error === 1 ? '' : 's'}`);
  if (counts.warning) parts.push(`${counts.warning} warning${counts.warning === 1 ? '' : 's'}`);
  if (counts.info) parts.push(`${counts.info} info`);
  return parts.join(', ');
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

export interface TeamPanelProps {
  build: Build;
  /** Route bulk maximize actions through the WorkbenchPage (single snapshot, Undo toast, confirm modal). */
  onRunMax?: (actionId: MaximizeOptionId) => void;
  /** One-shot pulse after a bulk maximize action so the affected list plays sweep feedback. */
  maxPulse?: MaxPulse | null;
  /** Opens the Workbench's compact SpecChooser (falls back to the in-panel picker when omitted). */
  onChooseSpec?: () => void;
}

export function TeamPanel({ build, onRunMax, maxPulse, onChooseSpec }: TeamPanelProps) {
  const { data, index } = useAppData();
  const { updateBuild } = useBuilds();
  const update = (updater: (b: Build) => Build) => updateBuild(build.id, updater);

  const [specPickerOpen, setSpecPickerOpen] = useState(false);
  const [anointPickerOpen, setAnointPickerOpen] = useState(false);
  const [relicPickerOpen, setRelicPickerOpen] = useState(false);
  const [relicPickerTarget, setRelicPickerTarget] = useState<string | null>(null);
  const [cardPickerOpen, setCardPickerOpen] = useState(false);
  const [activeSection, setActiveSection] = useState<TeamSectionId>('spec');
  const [navTop, setNavTop] = useState<number | null>(null);
  const [pendingSpec, setPendingSpec] = useState<{ id: string | null; nextCap: number } | null>(null);
  const [movedPerkId, setMovedPerkId] = useState<string | null>(null);
  const navRef = useRef<HTMLDivElement>(null);
  const movedTimerRef = useRef<number | null>(null);
  const dragPerkRef = useRef<string | null>(null);
  const sectionRefs = useRef<Record<TeamSectionId, HTMLElement | null>>({
    spec: null, perks: null, anointments: null, relics: null, cards: null, guilds: null, notes: null,
  });

  const teamIssues = useMemo(
    () => validateBuild(build, data, index).filter((i) => i.scope === 'team'),
    [build, data, index],
  );

  const issueCounts = useMemo(() => {
    const counts: Record<TeamSectionId, SectionIssueCounts> = {
      spec: emptyIssueCounts(),
      perks: emptyIssueCounts(),
      anointments: emptyIssueCounts(),
      relics: emptyIssueCounts(),
      cards: emptyIssueCounts(),
      guilds: emptyIssueCounts(),
      notes: emptyIssueCounts(),
    };
    for (const issue of teamIssues) {
      const section = sectionForIssue(issue.field);
      if (section) counts[section][issue.severity] += 1;
    }
    return counts;
  }, [teamIssues]);

  // Keep the panel nav tucked directly under whichever app/workbench headers are sticky.
  useEffect(() => {
    const headers = ['.topbar', '.build-nav', '.wb-head']
      .map((selector) => document.querySelector<HTMLElement>(selector))
      .filter((el): el is HTMLElement => !!el);
    const measure = () => {
      let bottom = 0;
      for (const el of headers) {
        const style = window.getComputedStyle(el);
        if (style.position !== 'sticky' && style.position !== 'fixed') continue;
        const top = Number.parseFloat(style.top);
        const height = el.getBoundingClientRect().height;
        bottom = Math.max(bottom, (Number.isFinite(top) ? top : 0) + height);
      }
      if (bottom > 0) setNavTop(Math.round(bottom + 8));
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    headers.forEach((el) => observer?.observe(el));
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, []);

  useEffect(() => {
    const updateActive = () => {
      const navBottom = navRef.current?.getBoundingClientRect().bottom ?? 0;
      const threshold = (navBottom > 0 ? navBottom : 140) + 24;
      let current: TeamSectionId = TEAM_SECTIONS[0].id;
      for (const section of TEAM_SECTIONS) {
        const el = sectionRefs.current[section.id];
        if (el && el.getBoundingClientRect().top <= threshold) current = section.id;
      }
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) {
        current = TEAM_SECTIONS[TEAM_SECTIONS.length - 1].id;
      }
      setActiveSection((prev) => (prev === current ? prev : current));
    };
    let frame = 0;
    const schedule = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        updateActive();
      });
    };
    updateActive();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, []);

  const bindSection = (id: TeamSectionId) => (el: HTMLElement | null) => {
    sectionRefs.current[id] = el;
  };

  const jumpToSection = (id: TeamSectionId) => {
    const el = sectionRefs.current[id];
    if (!el) return;
    setActiveSection(id);
    const reduce = typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
  };

  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const perks = useMemo(() => specPerks(build, data), [build, data]);
  const points = useMemo(() => activePerkPoints(build, data), [build, data]);
  const selectedOrdered = useMemo(() => selectedPerksInOrder(build, data), [build, data]);
  const selectedPerkIds = useMemo(() => new Set(selectedOrdered.map((entry) => entry.perk.id)), [selectedOrdered]);
  const unselectedPerks = useMemo(() => perks.filter((perk) => !selectedPerkIds.has(perk.id)), [perks, selectedPerkIds]);
  const maxSummary = useMemo(() => maximizeOptions(build, data), [build, data]);
  const maxOptionMap = useMemo(
    () => new Map(maxSummary.options.map((option) => [option.id, option])),
    [maxSummary],
  );
  const maxPulseKey = (ids: MaximizeOptionId[]): string | null => (
    maxPulse && ids.includes(maxPulse.actionId) ? `${maxPulse.actionId}:${maxPulse.seq}` : null
  );
  const perkPulse = maxPulseKey(['max-perks', 'max-perks-ascension']);
  const relicPulse = maxPulseKey(['max-relics']);
  const cardPulse = maxPulseKey(['max-cards']);
  const guildPulse = maxPulseKey(['max-guilds']);
  const anointPulse = maxPulseKey(['trim-anointments']);

  const maxOpt = (id: MaximizeOptionId): MaximizeOptionSummary | undefined => maxOptionMap.get(id);
  const maxDisabled = (id: MaximizeOptionId): boolean => !onRunMax || !maxOpt(id)?.available;
  const maxTitle = (id: MaximizeOptionId): string | undefined => {
    const opt = maxOpt(id);
    if (!opt) return undefined;
    return opt.available ? opt.summary : opt.disabledReason ?? opt.summary;
  };
  const runMax = (id: MaximizeOptionId) => {
    if (!onRunMax) return;
    onRunMax(id);
  };

  useEffect(() => () => {
    if (movedTimerRef.current != null) window.clearTimeout(movedTimerRef.current);
  }, []);

  // --- Anointment state -----------------------------------------------------
  const ar = data.rules.anointmentRules;
  const cap = anointmentCap(build, data);
  const highbornActive = isRoyalPerkActive(build, data, 'Highborn');
  const masterActive = isRoyalPerkActive(build, data, 'Master of All');
  const isRoyal = spec?.name === 'Royal';
  const atCap = build.anointments.length >= cap;
  const overCap = build.anointments.length > cap;

  const capParts: string[] = [`base ${ar.baseCap}`];
  const highbornExtraForToggle = build.ascensionAllSpecs ? ar.royal.highbornAscensionExtra : ar.royal.highbornExtra;
  if (highbornActive) capParts.push(`Highborn +${highbornExtraForToggle}`);
  if (masterActive) capParts.push(`Master of All +${ar.royal.masterOfAllExtra}`);
  const capFormula = capParts.join(' + ');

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

  const rankedPerkCount = perks.reduce((count, p) => count + ((points.ranks[p.id] ?? 0) > 0 ? 1 : 0), 0);

  // --- Picker item builders -------------------------------------------------
  const specItems = useMemo<PickerItem[]>(
    () => data.specs.map((s) => {
      const group = s.isNew2_0 ? 'New in 2.0' : s.isChallenge ? 'Challenge' : s.starterAllowed ? 'Starter-eligible' : 'Advanced';
      const abbr = specAbbr(s);
      return {
        id: s.id,
        title: s.name,
        subtitle: `${abbr} · ${s.perkIds.length} perks`,
        description: s.description,
        meta: s.isChallenge ? 'Challenge' : s.isNew2_0 ? '2.0' : s.starterAllowed ? 'Starter' : 'Advanced',
        badges: [
          ...(s.isNew2_0 ? [{ label: 'New in 2.0', tone: 'gold' }] : []),
          ...(s.isChallenge ? [{ label: 'Challenge', tone: 'red' }] : []),
        ],
        group,
        searchText: `${s.name} ${abbr} ${group} ${s.description} ${s.unlockText}`,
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
        subtitle: `${p.specName} · max ${p.ranks} · ${formatNumber(p.costPerRank)} pts/rank`,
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
  const applySpec = (id: string | null) => update((b) => prunePerkOrderForSpec({ ...b, specializationId: id }, data));
  const clearSpec = () => requestSpecChange(null);

  function requestSpecChange(id: string | null) {
    const nextId = id ?? null;
    if ((build.specializationId ?? null) === nextId) return;
    const nextBuild = prunePerkOrderForSpec({ ...build, specializationId: nextId }, data);
    if (isRoyal) {
      const nextCap = anointmentCap(nextBuild, data);
      if (build.anointments.length > nextCap) {
        setPendingSpec({ id: nextId, nextCap });
        return;
      }
    }
    applySpec(nextId);
  }

  const flashMoved = (perkId: string) => {
    setMovedPerkId(perkId);
    if (movedTimerRef.current != null) window.clearTimeout(movedTimerRef.current);
    movedTimerRef.current = window.setTimeout(() => {
      setMovedPerkId((cur) => (cur === perkId ? null : cur));
      movedTimerRef.current = null;
    }, 520);
  };

  const setPerkRank = (perkId: string, rank: number) => update((b) => setPerkRankWithOrder(b, data, perkId, rank));

  const movePerk = (perkId: string, direction: 'up' | 'down') => {
    update((b) => movePerkOrder(b, data, perkId, direction));
    flashMoved(perkId);
  };

  const reorderPerk = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    update((b) => {
      const order = normalizePerkOrder(b, data);
      const from = order.indexOf(fromId);
      const to = order.indexOf(toId);
      if (from < 0 || to < 0 || from === to) return b;
      let next = b;
      const direction = from < to ? 'down' : 'up';
      for (let step = 0; step < Math.abs(to - from); step += 1) {
        next = movePerkOrder(next, data, fromId, direction);
      }
      return next;
    });
    flashMoved(fromId);
  };

  const onPerkDragStart = (e: ReactDragEvent<HTMLSpanElement>, perkId: string) => {
    dragPerkRef.current = perkId;
    try {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', perkId);
    } catch {
      // Drag data may be unavailable in synthetic events; the ref still carries the source.
    }
  };
  const onPerkDragEnd = () => { dragPerkRef.current = null; };
  const onPerkDragOver = (e: ReactDragEvent<HTMLElement>) => {
    if (dragPerkRef.current) e.preventDefault();
  };
  const onPerkDrop = (e: ReactDragEvent<HTMLElement>, targetId: string) => {
    const fromId = dragPerkRef.current;
    dragPerkRef.current = null;
    if (!fromId) return;
    e.preventDefault();
    reorderPerk(fromId, targetId);
  };

  const clearPerkRanks = () => update((b) => {
    if (!spec) return b;
    const next = { ...b.perkRanks };
    for (const id of new Set([...spec.perkIds, ...perks.map((p) => p.id)])) delete next[id];
    return prunePerkOrderForSpec({ ...b, perkRanks: next }, data);
  });

  const addAnointment = (perkId: string) => update((b) => (
    b.anointments.includes(perkId) ? b : { ...b, anointments: [...b.anointments, perkId] }
  ));

  const removeAnointmentAt = (removeIndex: number) => update((b) => ({
    ...b,
    anointments: b.anointments.filter((_, i) => i !== removeIndex),
  }));

  const removeAnointmentById = (perkId: string) => update((b) => ({
    ...b,
    anointments: b.anointments.filter((id) => id !== perkId),
  }));

  const toggleAnointment = (perkId: string) => {
    if (build.anointments.includes(perkId)) removeAnointmentById(perkId);
    else addAnointment(perkId);
  };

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

  const renderPerkRow = (p: Perk, orderIndex?: number) => {
    const rank = Math.max(0, Math.min(p.ranks, points.ranks[p.id] ?? 0));
    const subtotal = rank * p.costPerRank;
    const isAnointed = build.anointments.includes(p.id);
    const willOverCap = !isAnointed && atCap;
    const anointTitle = isAnointed
      ? `Remove ${p.name} from Anointments`
      : willOverCap
        ? `Cap ${build.anointments.length}/${cap} reached — adding ${p.name} exceeds the cap and triggers validation`
        : `Add ${p.name} as an Anointment`;
    const picked = orderIndex != null;
    const isFirst = picked && orderIndex === 0;
    const isLast = picked && orderIndex === selectedOrdered.length - 1;
    const moved = picked && movedPerkId === p.id;
    return (
      <article
        key={p.id}
        className={`team-perk${rank > 0 ? ' is-active' : ''}${picked ? ' is-picked' : ''}${moved ? ' motion-row-move' : ''}`}
        onDragOver={picked ? onPerkDragOver : undefined}
        onDrop={picked ? (e) => onPerkDrop(e, p.id) : undefined}
      >
        <div className="team-perk-head">
          <div className="team-perk-title-wrap">
            {picked ? (
              <div className="team-perk-order-row">
                <span
                  className="team-perk-drag"
                  draggable
                  onDragStart={(e) => onPerkDragStart(e, p.id)}
                  onDragEnd={onPerkDragEnd}
                  title="Drag to reorder pick order"
                  aria-hidden="true"
                >
                  <GripVertical size={14} />
                </span>
                <OrderBadge n={orderIndex + 1} animateKey={`${p.id}:${orderIndex}`} />
                <span className="team-perk-move-group" role="group" aria-label={`${p.name} pick order`}>
                  <button
                    type="button"
                    className="team-perk-move motion-press"
                    aria-label={`Move ${p.name} up in pick order`}
                    title={isFirst ? `${p.name} is already first` : `Move ${p.name} up in pick order`}
                    disabled={isFirst}
                    onClick={() => movePerk(p.id, 'up')}
                  >
                    <ChevronUp size={15} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="team-perk-move motion-press"
                    aria-label={`Move ${p.name} down in pick order`}
                    title={isLast ? `${p.name} is already last` : `Move ${p.name} down in pick order`}
                    disabled={isLast}
                    onClick={() => movePerk(p.id, 'down')}
                  >
                    <ChevronDown size={15} aria-hidden="true" />
                  </button>
                </span>
              </div>
            ) : null}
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
              className="btn btn-sm btn-ghost team-max-btn motion-press"
              onClick={() => setPerkRank(p.id, p.ranks)}
              disabled={rank >= p.ranks}
            >
              Max
            </button>
          </div>
        </div>
        <p className="team-perk-text">{renderStatusText(p.text)}</p>
        <div className="team-perk-foot">
          <span className={`team-perk-cost${rank > 0 ? ' has-cost' : ''}`}>
            {formatNumber(p.costPerRank)} × {rank} = <strong>{formatNumber(subtotal)}</strong> pts
          </span>
          {p.anointmentEligible && (
            <button
              type="button"
              className={`team-anoint-quick${isAnointed ? ' is-on' : ''}${willOverCap ? ' is-over-cap' : ''}`}
              aria-pressed={isAnointed}
              aria-label={anointTitle}
              title={anointTitle}
              onClick={() => toggleAnointment(p.id)}
            >
              {isAnointed && <X size={12} aria-hidden="true" />}
              {isAnointed ? 'Remove Anoint' : '+ Anoint'}
            </button>
          )}
        </div>
      </article>
    );
  };

  const navItems: { id: TeamSectionId; label: string; count: string; description: string }[] = [
    { id: 'spec', label: 'Spec', count: spec ? '1' : '0', description: spec ? `${spec.name} selected` : 'No specialization selected' },
    { id: 'perks', label: 'Perks', count: String(rankedPerkCount), description: `${rankedPerkCount} of ${perks.length} ranked` },
    { id: 'anointments', label: 'Anointments', count: `${build.anointments.length}/${cap}`, description: `${build.anointments.length} of ${cap} equipped` },
    { id: 'relics', label: 'Relics', count: String(build.relics.length), description: `${build.relics.length} planned` },
    { id: 'cards', label: 'Cards', count: String(cardEntries.length), description: `${cardEntries.length} set${cardEntries.length === 1 ? '' : 's'} targeted` },
    { id: 'guilds', label: 'Guilds', count: String(guildEntries.length), description: `${guildEntries.length} guild${guildEntries.length === 1 ? '' : 's'} targeted` },
    { id: 'notes', label: 'Notes', count: formatNumber(build.notes.length), description: `${formatNumber(build.notes.length)} characters` },
  ];

  return (
    <div
      className="team-panel"
      style={navTop != null ? ({ '--team-nav-top': `${navTop}px` } as CSSProperties) : undefined}
    >
      <div className="team-nav-wrap" ref={navRef}>
        <nav className="team-nav" aria-label="Team panel sections">
          {navItems.map((item) => {
            const counts = issueCounts[item.id];
            const issuesText = issueSummary(counts);
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={`team-nav-btn${active ? ' is-active' : ''}`}
                aria-current={active ? 'location' : undefined}
                aria-label={`${item.label}: ${item.description}${issuesText ? `. ${issuesText}` : ''}`}
                title={`${item.label} — ${item.description}${issuesText ? ` · ${issuesText}` : ''}`}
                onClick={() => jumpToSection(item.id)}
              >
                <span className="team-nav-label">{item.label}</span>
                <span className="team-nav-count">{item.count}</span>
                {(counts.error > 0 || counts.warning > 0) && (
                  <span className="team-nav-dots" aria-hidden="true">
                    {counts.error > 0 && <span className="team-nav-dot is-error" />}
                    {counts.warning > 0 && <span className="team-nav-dot is-warning" />}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </div>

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
      <section
        ref={bindSection('spec')}
        id="team-section-spec"
        className="team-section"
        aria-labelledby="team-spec-title"
      >
        <div className="team-section-head">
          <div>
            <div className="eyebrow">01 · Team identity</div>
            <h2 id="team-spec-title" className="team-section-title">Specialization</h2>
            <p className="team-section-help">Stored ranks are kept when switching.</p>
          </div>
          {spec && (
            <span className="team-section-seal" aria-hidden="true" title={spec.name}>
              <SpecSeal abbr={specAbbr(spec)} name={spec.name} size={42} active animateKey={spec.id} />
            </span>
          )}
        </div>
        <div className="team-section-body">
          {spec ? (
            <div className="team-spec">
              <div className="team-spec-top">
                <div className="team-spec-id">
                  <SpecSeal abbr={specAbbr(spec)} name={spec.name} size={46} active animateKey={spec.id} className="team-spec-seal" />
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
                  <Button size="sm" variant="gold" className="motion-press" onClick={() => (onChooseSpec ? onChooseSpec() : setSpecPickerOpen(true))}>Change</Button>
                  <Button size="sm" variant="ghost" onClick={clearSpec}>Clear</Button>
                </div>
              </div>
              <p className="team-spec-desc">{renderStatusText(spec.description)}</p>
              {spec.unlockText && <p className="team-spec-unlock"><strong>Unlock:</strong> {renderStatusText(spec.unlockText)}</p>}
              <SourceToggle claims={spec.unlock} label="Unlock sources" />
            </div>
          ) : (
            <div className="team-empty">
              <div>
                <strong>{build.specializationId ? 'That specialization is not in this data snapshot.' : 'No specialization chosen yet.'}</strong>
                <p className="muted small">
                  {build.specializationId
                    ? 'Pick one from the snapshot to restore its perk tree.'
                    : 'Pick one to open its perk tree and Anointments.'}
                </p>
              </div>
              <Button variant="primary" onClick={() => (onChooseSpec ? onChooseSpec() : setSpecPickerOpen(true))}>
                <Sparkles size={15} aria-hidden="true" /> Choose specialization
              </Button>
            </div>
          )}
        </div>
      </section>

      {/* 2 · Perks =========================================================== */}
      <section
        ref={bindSection('perks')}
        id="team-section-perks"
        className="team-section"
        aria-labelledby="team-perks-title"
      >
        <div className="team-section-head">
          <div>
            <div className="eyebrow">02 · Perk tree</div>
            <h2 id="team-perks-title" className="team-section-title">Perks{spec ? ` — ${spec.name}` : ''}</h2>
            <p className="team-section-help">Ranks apply to this tree only; pick order is reader advice.</p>
          </div>
          <div className="team-section-meta">
            <span className="pill pill-gold">{formatNumber(points.spent)} pts spent</span>
            {spec && (
              <>
                <Button
                  size="sm"
                  variant="secondary"
                  className="motion-press"
                  onClick={() => runMax('max-perks')}
                  disabled={maxDisabled('max-perks')}
                  title={maxTitle('max-perks') ?? 'Max every non-Ascension perk in this tree'}
                >
                  Max normal perks
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="motion-press"
                  onClick={() => runMax('max-perks-ascension')}
                  disabled={maxDisabled('max-perks-ascension')}
                  title={maxTitle('max-perks-ascension') ?? 'Max every perk, including Ascension'}
                >
                  Include Ascension
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={clearPerkRanks}
                  disabled={!hasAnyPerkRanks}
                  title="Clear ranks and pick order for this specialization's perks. Other specializations keep their stored ranks."
                >
                  Clear perks
                </Button>
              </>
            )}
          </div>
        </div>
        <div className="team-section-body">
          {!spec ? (
            <p className="team-muted-note">Choose a specialization above to see its perk tree.</p>
          ) : perks.length === 0 ? (
            <p className="team-muted-note">No perks are recorded for this specialization in the snapshot.</p>
          ) : (
            <BulkSweep as="div" triggerKey={perkPulse} className="team-list-sweep">
              <div className="team-perk-list">
                {selectedOrdered.map(({ perk, orderIndex }) => renderPerkRow(perk, orderIndex))}
                {unselectedPerks.length > 0 ? (
                  <>
                    {selectedOrdered.length > 0 ? (
                      <div className="team-perk-divider" role="separator">
                        <span>Not picked yet</span>
                      </div>
                    ) : (
                      <div className="team-perk-divider is-first" role="separator">
                        <span>Not picked yet</span>
                      </div>
                    )}
                    {unselectedPerks.map((p) => renderPerkRow(p))}
                  </>
                ) : null}
              </div>
            </BulkSweep>
          )}
          <details className="team-details team-rules-details obs-acc">
            <summary>Perk point rules</summary>
            <div className="team-details-body">
              <p>{data.rules.teamRules.perkPointRule}</p>
            </div>
          </details>
        </div>
      </section>

      {/* 3 · Anointments ===================================================== */}
      <section
        ref={bindSection('anointments')}
        id="team-section-anointments"
        className="team-section"
        aria-labelledby="team-anoint-title"
      >
        <div className="team-section-head">
          <div>
            <div className="eyebrow">03 · Borrowed perks</div>
            <h2 id="team-anoint-title" className="team-section-title">Anointments</h2>
            <p className="team-section-help">{ar.sourceKind}</p>
          </div>
          <div className="team-section-meta">
            <AnointmentPips
              count={build.anointments.length}
              cap={cap}
              bonus={Math.max(0, cap - ar.baseCap)}
              size={8}
              className="team-anoint-pips"
            />
            <span className={`team-count-pill team-anoint-cap-pill${overCap ? ' is-bad' : atCap ? ' is-full' : ''}`}>
              {build.anointments.length} / {cap} equipped
            </span>
            {overCap
              ? <span className="mini-tag mini-red">Over cap</span>
              : atCap
                ? <span className="mini-tag mini-gold">Cap reached</span>
                : null}
            <Button
              size="sm"
              variant="secondary"
              className="motion-press"
              onClick={() => runMax('trim-anointments')}
              disabled={maxDisabled('trim-anointments')}
              title={maxTitle('trim-anointments') ?? 'Trim ineligible, duplicate and over-cap Anointments'}
            >
              Trim to cap/ineligible
            </Button>
          </div>
        </div>
        <div className="team-section-body">
          <div className="team-cap">
            <div className="team-cap-row">
              <span className="team-field-label">Effective cap</span>
              <span className="team-cap-formula">{capFormula} = <strong>{cap}</strong></span>
            </div>
            {isRoyal && (
              <label className="team-check">
                <input
                  type="checkbox"
                  checked={build.ascensionAllSpecs}
                  onChange={(e) => update((b) => ({ ...b, ascensionAllSpecs: e.target.checked }))}
                />
                <span>
                  <strong>Highborn: treat all other non-challenge specs as ascended (+{ar.royal.highbornAscensionExtra} cap instead of +{ar.royal.highbornExtra}).</strong>
                  <span className="team-check-help">
                    {highbornActive
                      ? `Highborn active: cap ${cap} = base ${ar.baseCap} + Highborn ${highbornExtraForToggle}${masterActive ? ` + Master of All ${ar.royal.masterOfAllExtra}` : ''}.`
                      : `Needs 1+ rank in Highborn. With the current checkbox, active cap would be ${ar.baseCap + highbornExtraForToggle + (masterActive ? ar.royal.masterOfAllExtra : 0)}.`}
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
            <p className="team-muted-note">No Anointments equipped yet. Add up to {cap} from any tree&apos;s eligible perks.</p>
          ) : (
            <BulkSweep as="div" triggerKey={anointPulse} className="team-list-sweep">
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
                        ? <p className="team-anoint-text">{renderStatusText(perk.text)}</p>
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
            </BulkSweep>
          )}

          <div className="team-row-wrap">
            <Button variant="secondary" size="sm" onClick={() => setAnointPickerOpen(true)}>
              <Plus size={15} aria-hidden="true" /> Add Anointment
            </Button>
            <span className="team-muted-inline">{anointItems.length} eligible perk{anointItems.length === 1 ? '' : 's'} available</span>
          </div>

          <details className="team-details team-rules-details obs-acc">
            <summary>Eligibility &amp; sources</summary>
            <div className="team-details-body">
              {ar.eligibilityRule && <p>{ar.eligibilityRule}</p>}
              <p>{ar.sources}</p>
            </div>
          </details>
        </div>
      </section>

      {/* 4 · Relics ========================================================== */}
      <section
        ref={bindSection('relics')}
        id="team-section-relics"
        className="team-section"
        aria-labelledby="team-relic-title"
      >
        <div className="team-section-head">
          <div>
            <div className="eyebrow">04 · Reliquary</div>
            <h2 id="team-relic-title" className="team-section-title">Relics</h2>
            <p className="team-section-help">
              Awaken for {formatNumber(relicRules.unlockCostPiety)} Piety; ranks 10–100 unlock effects.
            </p>
          </div>
          <div className="team-section-meta">
            <span className="pill pill-gold">{build.relics.length} planned · {formatNumber(relicTotal)} Piety</span>
            <Button
              size="sm"
              variant="secondary"
              className="motion-press"
              onClick={() => runMax('max-relics')}
              disabled={maxDisabled('max-relics')}
              title={maxTitle('max-relics') ?? 'Raise every planned Relic to rank 100'}
            >
              Max relic ranks
            </Button>
            <Button size="sm" variant="primary" className="motion-press" onClick={openAddRelic}>
              <Plus size={15} aria-hidden="true" /> Add relic
            </Button>
          </div>
        </div>
        <div className="team-section-body">
          {build.relics.length === 0 ? (
            <p className="team-muted-note">
              No Relics planned. Add one, then choose a bearer and target rank.
            </p>
          ) : (
            <BulkSweep as="div" triggerKey={relicPulse} className="team-list-sweep">
              <div className="team-relic-list">
                {build.relics.map((rp) => {
                const relic = rp.relicId ? index.relicById.get(rp.relicId) ?? null : null;
                const cost = relicCostTotal(rp.rank, data);
                const relicIssues = teamIssues.filter((i) => i.field === `relic:${rp.id}`);
                const rankValue = Math.max(1, Math.min(100, Math.round(rp.rank || 1)));
                const nextRank = rankValue < 100 ? rankValue + 1 : null;
                const nextUpgradeCost = nextRank != null
                  ? relicCostTotal(nextRank, data).upgrades - cost.upgrades
                  : null;
                const rankRows = relic ? [...relic.ranks].sort((a, b) => a.rank - b.rank) : [];
                const unlocked = rankRows.filter((x) => x.rank <= rp.rank);
                const locked = rankRows.filter((x) => x.rank > rp.rank);
                const newestRank = unlocked.length ? unlocked[unlocked.length - 1].rank : null;
                const bearerSlotIndex = rp.bearer != null && rp.bearer >= 0 && rp.bearer <= 5 ? rp.bearer : null;
                const bearerSlot = bearerSlotIndex != null ? build.party[bearerSlotIndex] : null;
                const bearerCreature = bearerSlot?.creatureId ? index.creatureById.get(bearerSlot.creatureId) ?? null : null;
                const bearerEmpty = bearerSlotIndex != null && !bearerSlot?.creatureId;
                const bearerUnset = rp.bearer == null || bearerEmpty || bearerSlotIndex == null;
                const bearerText = rp.bearer == null
                  ? 'Not chosen'
                  : bearerSlotIndex == null
                    ? `Invalid slot (${rp.bearer})`
                    : `Slot ${bearerSlotIndex + 1}${bearerCreature ? ` — ${bearerCreature.name}` : bearerSlot?.creatureId ? ' — unknown creature' : ' — empty'}`;

                return (
                  <article key={rp.id} className="team-relic">
                    <div className="team-relic-head">
                      <div className="team-relic-title">
                        <span className="team-relic-icon" aria-hidden="true">
                          <GameIcon kind="relic" id={relic?.id ?? rp.relicId ?? 'relic'} size={30} />
                        </span>
                        <div className="team-relic-title-text">
                        <h3>{relic ? relic.name : rp.relicId ? 'Unknown Relic' : 'Relic not chosen'}</h3>
                        {relic && (
                          <>
                            <p className="team-relic-sub">
                              {relic.title} · <span className="team-relic-god">{relic.god}</span> · {relic.statBonus} bonus
                            </p>
                            <p className={`team-relic-bearer-line${bearerUnset ? ' is-unset' : ''}`}>
                              <span className="team-field-label">Bearer</span>
                              <span>
                                {bearerCreature?.klass ? <GameIcon kind="class" id={bearerCreature.klass} size={12} /> : null}
                                {bearerText}
                              </span>
                            </p>
                          </>
                        )}
                        </div>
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
                          <div className="team-field">
                            <span className="team-field-label">Bearer</span>
                            <div className="team-bearer-buttons" role="group" aria-label={`${relic.name} bearer`}>
                              <button
                                type="button"
                                className={`team-bearer-btn${rp.bearer == null ? ' is-active' : ''}`}
                                aria-pressed={rp.bearer == null}
                                onClick={() => updateRelic(rp.id, { bearer: null })}
                                title="Leave unattuned — validation warns until a bearer is chosen"
                              >
                                <span className="team-bearer-slot">Unattuned</span>
                                <span className="team-bearer-name">No bearer</span>
                              </button>
                              {build.party.map((slot, si) => {
                                const c = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
                                const selected = rp.bearer === si;
                                const empty = !slot.creatureId;
                                return (
                                  <button
                                    key={si}
                                    type="button"
                                    className={`team-bearer-btn${selected ? ' is-active' : ''}${empty ? ' is-empty' : ''}`}
                                    aria-pressed={selected}
                                    onClick={() => updateRelic(rp.id, { bearer: si })}
                                    title={empty
                                      ? `Slot ${si + 1} has no creature — selecting it triggers a warning`
                                      : `Attune ${relic.name} to ${c?.name ?? 'creature'} (Slot ${si + 1})`}
                                  >
                                    <span className="team-bearer-slot">Slot {si + 1}</span>
                                    <span className="team-bearer-name">
                                      {c?.klass ? <GameIcon kind="class" id={c.klass} size={12} /> : null}
                                      {c?.name ?? (slot.creatureId ? 'Unknown creature' : 'Empty')}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        </div>

                        <div className="team-cost-card">
                          <div className="team-cost-row">
                            <span>Awaken <strong>{formatNumber(cost.unlock)}</strong></span>
                            <span aria-hidden="true">+</span>
                            <span>upgrades <strong>{formatNumber(cost.upgrades)}</strong></span>
                            <span aria-hidden="true">=</span>
                            <span className="team-cost-total"><strong>{formatNumber(cost.total)}</strong> Piety</span>
                          </div>
                          <p className="team-cost-note">
                            {nextRank != null && nextUpgradeCost != null
                              ? `Next rank ${nextRank}: ${formatNumber(nextUpgradeCost)} Piety (${formatNumber(nextRank)} × 100). Stats: +${relicRules.statBonusPerRankPct}% ${relic.statBonus} per rank.`
                              : `Max rank 100. Stats: +${relicRules.statBonusPerRankPct}% ${relic.statBonus} per rank.`}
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
                                  <span className="team-effect-text">{renderStatusText(x.text)}</span>
                                  {x.rank === newestRank && <span className="mini-tag mini-gold">Newest</span>}
                                </li>
                              ))}
                            </ul>
                          )}
                          {locked.length > 0 && (
                            <details className="team-details obs-acc">
                              <summary>Locked later ranks ({locked.length})</summary>
                              <ul className="team-effect-list is-locked">
                                {locked.map((x) => (
                                  <li key={x.rank}>
                                    <span className="team-rank-pill">Rank {x.rank}</span>
                                    <span className="team-effect-text">{renderStatusText(x.text)}</span>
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
            </BulkSweep>
          )}

          <details className="team-details team-rules-details obs-acc">
            <summary>Relic rules, ranks &amp; Piety sources</summary>
            <div className="team-details-body">
              <p>{relicRules.attunement} One Relic per creature; duplicates and missing bearers are flagged by validation.</p>
              <p>{relicRules.unlockProject} {relicRules.pietySources}</p>
              <p>Every rank in {relicRules.perkRanks.join(', ')} unlocks the next effect; ranks past 100 only add the stat bonus.</p>
            </div>
          </details>
        </div>
      </section>

      {/* 5 · Card targets ==================================================== */}
      <section
        ref={bindSection('cards')}
        id="team-section-cards"
        className="team-section"
        aria-labelledby="team-cards-title"
      >
        <div className="team-section-head">
          <div>
            <div className="eyebrow">05 · Account bonuses</div>
            <h2 id="team-cards-title" className="team-section-title">Card targets</h2>
            <p className="team-section-help">Reached tiers are highlighted.</p>
          </div>
          <div className="team-section-meta">
            <span className="pill pill-gold">{cardEntries.length} set{cardEntries.length === 1 ? '' : 's'} targeted</span>
            <Button
              size="sm"
              variant="secondary"
              className="motion-press"
              onClick={() => runMax('max-cards')}
              disabled={maxDisabled('max-cards')}
              title={maxTitle('max-cards') ?? 'Raise every targeted card set to its highest tier'}
            >
              Max to Tier III
            </Button>
            <Button size="sm" variant="primary" className="motion-press" onClick={() => setCardPickerOpen(true)}>
              <Plus size={15} aria-hidden="true" /> Add card set
            </Button>
          </div>
        </div>
        <div className="team-section-body">
          {cardEntries.length === 0 ? (
            <p className="team-muted-note">
              No card sets targeted. Add a family to choose its tier.
            </p>
          ) : (
            <BulkSweep as="div" triggerKey={cardPulse} className="team-list-sweep">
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
                              title={n === 0 ? `Clear target and remove ${set.family} cards` : `Target Tier ${roman(n)}`}
                              onClick={() => setCardTarget(set.id, n)}
                            >
                              {n === 0 ? 'None' : roman(n)}
                            </button>
                          ))}
                        </div>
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
                              <p>{renderStatusText(t.text)}</p>
                            </div>
                            {reached
                              ? <Check size={16} className={`team-tier-check${reached ? ' motion-check-stamp' : ''}`} aria-label="Reached" />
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
            </BulkSweep>
          )}

          <details className="team-details team-rules-details obs-acc">
            <summary>Card drops &amp; set rules</summary>
            <div className="team-details-body">
              <p>
                Card drops come from battles against that family&apos;s creatures and higher creature Knowledge improves drop odds.
                Card set effects are account-wide and can be toggled in the Cards menu.
              </p>
            </div>
          </details>
        </div>
      </section>

      {/* 6 · Guilds ========================================================== */}
      <section
        ref={bindSection('guilds')}
        id="team-section-guilds"
        className="team-section"
        aria-labelledby="team-guilds-title"
      >
        <div className="team-section-head">
          <div>
            <div className="eyebrow">06 · Endgame goals</div>
            <h2 id="team-guilds-title" className="team-section-title">Guilds</h2>
            <p className="team-section-help">Target rank 0–50.</p>
          </div>
          <div className="team-section-meta">
            <span className="pill pill-gold">{guildEntries.length} / {data.reference.guilds.length} targeted</span>
            <Button
              size="sm"
              variant="secondary"
              className="motion-press"
              onClick={() => runMax('max-guilds')}
              disabled={maxDisabled('max-guilds')}
              title={maxTitle('max-guilds') ?? 'Raise every targeted guild to rank 50'}
            >
              Max to 50
            </Button>
          </div>
        </div>
        <div className="team-section-body">
          <BulkSweep as="div" triggerKey={guildPulse} className="team-list-sweep">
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
                      <span className="pill pill-gold team-guild-currency">
                        <GameIcon kind="resource" id={g.currency.toLowerCase()} size={13} label={g.currency} />
                        {g.currency}
                      </span>
                      {rank > 0 && <span className="mini-tag mini-green">Target rank {rank}</span>}
                    </div>
                    <p className="team-guild-bonuses">
                      <span className="team-field-label">Bonuses</span> {renderStatusText(g.bonuses.join(' · '))}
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
                      <button
                        type="button"
                        className="link-btn team-guild-clear"
                        onClick={() => setGuildTarget(g.id, 0)}
                        aria-label={`Clear ${g.name} target rank`}
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </article>
              );
              })}
            </div>
          </BulkSweep>

          <details className="team-details team-rules-details obs-acc">
            <summary>Guild rank rules &amp; wiki</summary>
            <div className="team-details-body">
              <p>{data.reference.guildNotes}</p>
              <p className="team-details-link">
                <ExternalLink size={13} aria-hidden="true" />
                <span>
                  Reference: <a href={GUILD_WIKI_URL} target="_blank" rel="noreferrer noopener">Siralim Ultimate Wiki — Guilds</a>
                </span>
              </p>
            </div>
          </details>
        </div>
      </section>

      {/* 7 · Build notes ===================================================== */}
      <section
        ref={bindSection('notes')}
        id="team-section-notes"
        className="team-section"
        aria-labelledby="team-notes-title"
      >
        <div className="team-section-head">
          <div>
            <div className="eyebrow">07 · Strategy scratchpad</div>
            <h2 id="team-notes-title" className="team-section-title">Build notes</h2>
            <p className="team-section-help">Notes print in the Playbook.</p>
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
            placeholder="Turn order, swap reminders, why a pick bends a rule…"
            aria-labelledby="team-notes-title"
            spellCheck
          />
        </div>
      </section>

      {/* Pickers ============================================================= */}
      <Modal
        open={!!pendingSpec}
        onClose={() => setPendingSpec(null)}
        title="Switch specialization?"
        size="sm"
        footer={(
          <div className="team-confirm-actions">
            <Button variant="ghost" onClick={() => setPendingSpec(null)}>Cancel</Button>
            <Button
              variant="primary"
              className="motion-press"
              onClick={() => {
                if (!pendingSpec) return;
                const nextId = pendingSpec.id;
                setPendingSpec(null);
                applySpec(nextId);
              }}
            >
              Switch anyway
            </Button>
          </div>
        )}
      >
        {pendingSpec ? (
          <div className="team-confirm-body">
            <p>
              <strong>Leaving Royal lowers the Anointment cap to {pendingSpec.nextCap}.</strong>
            </p>
            <p>
              {build.anointments.length} Anointment{build.anointments.length === 1 ? ' is' : 's are'} equipped, so{' '}
              {build.anointments.length - pendingSpec.nextCap} would exceed the new cap. Stored perk ranks are kept,
              and Checks will flag the over-cap Anointments until you trim or remove them.
            </p>
          </div>
        ) : null}
      </Modal>

      <Picker
        open={specPickerOpen}
        onClose={() => setSpecPickerOpen(false)}
        title={spec ? 'Change specialization' : 'Choose a specialization'}
        subtitle={`${data.specs.length} specializations · switching keeps stored perk ranks.`}
        items={specItems}
        selectedId={build.specializationId}
        onSelect={requestSpecChange}
        placeholder="Search specializations by name, role, or unlock…"
        emptyText="No specialization matches that search."
      />

      <Picker
        open={anointPickerOpen}
        onClose={() => setAnointPickerOpen(false)}
        title="Add an Anointment"
        subtitle={`${anointItems.length} eligible perk${anointItems.length === 1 ? '' : 's'} not equipped.`}
        items={anointItems}
        onSelect={addAnointment}
        placeholder="Search perks by name, spec, or effect…"
        emptyText="Every eligible Anointment is already equipped."
      />

      <Picker
        open={relicPickerOpen}
        onClose={() => {
          setRelicPickerOpen(false);
          setRelicPickerTarget(null);
        }}
        title={relicPickerTarget ? 'Change Relic' : 'Add a Relic'}
        subtitle={`${data.relics.length} Relics · ${formatNumber(relicRules.unlockCostPiety)} Piety to awaken.`}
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
        subtitle={`${data.cards.length} families · new targets start at Tier I.`}
        items={cardItems}
        onSelect={addCardSet}
        placeholder="Search card sets by family or effect…"
        emptyText="Every card set is already targeted."
      />
    </div>
  );
}
