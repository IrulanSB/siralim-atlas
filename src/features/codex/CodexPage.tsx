/* Siralim Atlas — CodexPage
   A searchable archive of the 2.0 snapshot: ten categories, each searchable through one shared
   field, filterable with chips, deep-linkable with ?tab=<category>, and opening a shared detail
   sheet with its source card attached. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Anvil, BookOpen, Check, ChevronDown, Compass, Crown, Dna, Gem, Landmark, Layers, Medal,
  RotateCcw, Search, SearchX, Sparkles, Swords, X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useAppData } from '../../lib/data';
import { formatNumber } from '../../lib/format';
import { Button, EmptyState } from '../../components/ui';
import type { ArtifactMod, CardSet, Creature, GemProp, Perk, Relic, Spec, Spell, Trait } from '../../lib/types';
import { CodexDetail } from './CodexDetail';
import { CodexReference } from './CodexReference';
import {
  CardResults, CreatureResults, GemResults, MaterialResults, PerkResults, RelicResults, SpellResults, SpecResults, TraitResults,
} from './CodexResults';
import {
  CLASS_FILTERS, CODEX_TABS, PAGE_SIZE, allTokensMatch, claimsText, classCounts, filterReference, hasArtifactSlot,
  isCodexTab, makeHaystack, matchesClass, queryTokens, referenceMatchTotal, referenceRowTotal, tagText,
  type ClassFilter, type CodexTab, type DetailRef,
} from './codexUtils';
import './codex.css';

/* ------------------------------------------------------------------ */
/* Static tab metadata                                                  */
/* ------------------------------------------------------------------ */

interface TabMeta {
  label: string;
  icon: LucideIcon;
  placeholder: string;
}

const TAB_META: Record<CodexTab, TabMeta> = {
  creatures: {
    label: 'Creatures', icon: Swords,
    placeholder: 'Search creatures by name, race, family, trait or material…',
  },
  traits: {
    label: 'Traits', icon: Dna,
    placeholder: 'Search traits by name, effect text, creature, class or tag…',
  },
  spells: {
    label: 'Spells', icon: Sparkles,
    placeholder: 'Search spells by name, effect text, class or tag…',
  },
  materials: {
    label: 'Artifact materials', icon: Anvil,
    placeholder: 'Search artifact materials by name, material or effect…',
  },
  gems: {
    label: 'Gem properties', icon: Gem,
    placeholder: 'Search gem properties by name, jewel, god or effect…',
  },
  relics: {
    label: 'Relics', icon: Crown,
    placeholder: 'Search relics by name, god, stat bonus or rank effect…',
  },
  specs: {
    label: 'Specializations', icon: Compass,
    placeholder: 'Search specializations by name, description or unlock text…',
  },
  perks: {
    label: 'Perks', icon: Medal,
    placeholder: 'Search perks by name, effect text, specialization or tag…',
  },
  cards: {
    label: 'Cards', icon: Layers,
    placeholder: 'Search card sets by family or tier effect…',
  },
  reference: {
    label: 'Reference', icon: Landmark,
    placeholder: 'Search reference tables: gods, realms, guilds, statuses, ranks…',
  },
};

const TAB_ORDER: readonly CodexTab[] = CODEX_TABS;

const SHELF_TITLE: Record<Exclude<CodexTab, 'reference'>, string> = {
  creatures: 'The bestiary',
  traits: 'Trait archive',
  spells: 'Spell grimoire',
  materials: 'Artifact materials',
  gems: 'Gem properties',
  relics: 'Relics of the gods',
  specs: 'Specializations',
  perks: 'Perk ledger',
  cards: 'Card sets',
};

const NOUNS: Record<Exclude<CodexTab, 'reference'>, readonly [string, string]> = {
  creatures: ['creature', 'creatures'],
  traits: ['trait', 'traits'],
  spells: ['spell', 'spells'],
  materials: ['material', 'materials'],
  gems: ['gem property', 'gem properties'],
  relics: ['relic', 'relics'],
  specs: ['specialization', 'specializations'],
  perks: ['perk', 'perks'],
  cards: ['card set', 'card sets'],
};

/* ------------------------------------------------------------------ */
/* Typed result sets                                                    */
/* ------------------------------------------------------------------ */

type Results =
  | { tab: 'creatures'; items: Creature[]; total: number }
  | { tab: 'traits'; items: Trait[]; total: number }
  | { tab: 'spells'; items: Spell[]; total: number }
  | { tab: 'materials'; items: ArtifactMod[]; total: number }
  | { tab: 'gems'; items: GemProp[]; total: number }
  | { tab: 'relics'; items: Relic[]; total: number }
  | { tab: 'specs'; items: Spec[]; total: number }
  | { tab: 'perks'; items: Perk[]; total: number }
  | { tab: 'cards'; items: CardSet[]; total: number }
  | { tab: 'reference'; items: never[]; total: number };

const PAGED_TABS: ReadonlySet<CodexTab> = new Set<CodexTab>(['creatures', 'traits', 'spells', 'perks', 'cards']);

/* ------------------------------------------------------------------ */
/* Page                                                                 */
/* ------------------------------------------------------------------ */

export function CodexPage() {
  const { data } = useAppData();
  const [searchParams, setSearchParams] = useSearchParams();

  const rawTab = searchParams.get('tab');
  const tab: CodexTab = isCodexTab(rawTab) ? rawTab : 'creatures';

  const [query, setQuery] = useState('');
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [detail, setDetail] = useState<DetailRef | null>(null);
  const [history, setHistory] = useState<DetailRef[]>([]);

  const [creatureClass, setCreatureClass] = useState<ClassFilter>('All');
  const [creatureNewOnly, setCreatureNewOnly] = useState(false);
  const [traitClass, setTraitClass] = useState<ClassFilter>('All');
  const [traitNoStack, setTraitNoStack] = useState(false);
  const [traitArtifactOnly, setTraitArtifactOnly] = useState(false);
  const [spellClass, setSpellClass] = useState<ClassFilter>('All');
  const [materialCat, setMaterialCat] = useState<'all' | 'stat' | 'trick'>('all');
  const [specFilter, setSpecFilter] = useState<'all' | 'new' | 'challenge' | 'starter'>('all');
  const [perkSpec, setPerkSpec] = useState('all');
  const [perkAnointOnly, setPerkAnointOnly] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const firstTabRun = useRef(true);

  /* Keep the active tab visible in the horizontally scrolling tab strip (deep links like ?tab=perks on phones). */
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const el = tabRefs.current[TAB_ORDER.indexOf(tab)];
      const strip = el?.parentElement;
      if (!el || !strip) return;
      const stripRect = strip.getBoundingClientRect();
      const elRect = el.getBoundingClientRect();
      const delta = (elRect.left + elRect.width / 2) - (stripRect.left + stripRect.width / 2);
      if (Math.abs(delta) > 2) strip.scrollLeft += delta;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [tab]);

  /* Normalise an unknown ?tab= value to the default category. */
  useEffect(() => {
    if (rawTab != null && !isCodexTab(rawTab)) {
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set('tab', 'creatures');
        return next;
      }, { replace: true });
    }
  }, [rawTab, setSearchParams]);

  /* ---------------- base data memo ---------------- */

  const baseMaterials = useMemo<ArtifactMod[]>(
    () => data.artifactMods.filter((mod) => mod.category === 'stat' || mod.category === 'trick'),
    [data.artifactMods],
  );

  const tokens = useMemo(() => queryTokens(query), [query]);

  const filteredRef = useMemo(
    () => filterReference(data.reference, tokens),
    [data.reference, tokens],
  );

  const perkSpecNames = useMemo(
    () => Array.from(new Set(data.perks.map((perk) => perk.specName).filter(Boolean)))
      .sort((a, b) => a.localeCompare(b)),
    [data.perks],
  );

  const tabCounts = useMemo<Record<CodexTab, number>>(() => ({
    creatures: data.creatures.length,
    traits: data.traits.length,
    spells: data.spells.length,
    materials: baseMaterials.length,
    gems: data.gemProps.length,
    relics: data.relics.length,
    specs: data.specs.length,
    perks: data.perks.length,
    cards: data.cards.length,
    reference: referenceRowTotal(data.reference),
  }), [data, baseMaterials]);

  const sectionCounts = useMemo(() => ({
    creatureClass: classCounts(data.creatures.map((creature) => creature.klass)),
    traitClass: classCounts(data.traits.map((trait) => trait.class)),
    spellClass: classCounts(data.spells.map((spell) => spell.klass)),
    creatureNew: data.creatures.filter((creature) => creature.isNew2_0).length,
    traitNoStack: data.traits.filter((trait) => trait.doesNotStack).length,
    traitArtifact: data.traits.filter((trait) => hasArtifactSlot(trait.slots)).length,
    matStat: baseMaterials.filter((mod) => mod.category === 'stat').length,
    matTrick: baseMaterials.filter((mod) => mod.category === 'trick').length,
    specNew: data.specs.filter((spec) => spec.isNew2_0).length,
    specChallenge: data.specs.filter((spec) => spec.isChallenge).length,
    specStarter: data.specs.filter((spec) => spec.starterAllowed).length,
    perkAnoint: data.perks.filter((perk) => perk.anointmentEligible).length,
  }), [data, baseMaterials]);

  /* ---------------- reset behaviour ---------------- */

  const resetFilters = useCallback(() => {
    setCreatureClass('All');
    setCreatureNewOnly(false);
    setTraitClass('All');
    setTraitNoStack(false);
    setTraitArtifactOnly(false);
    setSpellClass('All');
    setMaterialCat('all');
    setSpecFilter('all');
    setPerkSpec('all');
    setPerkAnointOnly(false);
  }, []);

  /* Switching category (including browser back/forward) clears search, filters, paging and detail. */
  useLayoutEffect(() => {
    setQuery('');
    resetFilters();
    setDetail(null);
    setHistory([]);
    setVisible(PAGE_SIZE);
    if (!firstTabRun.current && typeof window !== 'undefined' && window.scrollY > 240) {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
    firstTabRun.current = false;
  }, [tab, resetFilters]);

  /* Any change to search or filters restarts the visible window at 60. */
  const filterKey = [
    tab, query, creatureClass, creatureNewOnly ? '1' : '0', traitClass, traitNoStack ? '1' : '0',
    traitArtifactOnly ? '1' : '0', spellClass, materialCat, specFilter, perkSpec, perkAnointOnly ? '1' : '0',
  ].join('\u0000');

  /* Before paint, so a long list never flashes its old window when the query or a filter changes. */
  useLayoutEffect(() => {
    setVisible(PAGE_SIZE);
  }, [filterKey]);

  const selectTab = useCallback((nextTab: CodexTab) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      next.set('tab', nextTab);
      return next;
    });
  }, [setSearchParams]);

  /* ---------------- detail sheet ---------------- */

  const openDetail = useCallback((ref: DetailRef) => {
    setDetail(ref);
    setHistory([]);
  }, []);

  const followDetail = useCallback((ref: DetailRef) => {
    if (!detail) {
      setDetail(ref);
      return;
    }
    if (detail.tab === ref.tab && detail.id === ref.id) return;
    setHistory((prev) => [...prev, detail]);
    setDetail(ref);
  }, [detail]);

  const closeDetail = useCallback(() => {
    setDetail(null);
    setHistory([]);
  }, []);

  const backDetail = useCallback(() => {
    if (!history.length) return;
    const previous = history[history.length - 1];
    setHistory(history.slice(0, -1));
    setDetail(previous);
  }, [history]);

  /* "/" focuses the archive search, as long as the user is not already typing or reading a detail sheet. */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || detail) return;
      const target = event.target as HTMLElement | null;
      if (target) {
        const tagName = target.tagName;
        if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT' || target.isContentEditable) return;
      }
      event.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [detail]);

  /* ---------------- filtering ---------------- */

  const results = useMemo((): Results => {
    switch (tab) {
      case 'creatures': {
        const searching = tokens.length > 0;
        const items = data.creatures.filter((creature) => {
          if (!matchesClass(creature.klass, creatureClass)) return false;
          if (creatureNewOnly && !creature.isNew2_0) return false;
          if (!searching) return true;
          return allTokensMatch(
            makeHaystack([
              creature.name, creature.race, creature.family, creature.klass || 'other',
              creature.traitName, creature.materialName, claimsText(creature.acquisition),
            ]),
            tokens,
          );
        });
        return { tab, items, total: data.creatures.length };
      }
      case 'traits': {
        const items = data.traits.filter((trait) => {
          if (!matchesClass(trait.class, traitClass)) return false;
          if (traitNoStack && !trait.doesNotStack) return false;
          if (traitArtifactOnly && !hasArtifactSlot(trait.slots)) return false;
          if (!tokens.length) return true;
          return allTokensMatch(
            makeHaystack([
              trait.name, trait.text, trait.creature, trait.family, trait.class || 'any class',
              trait.materialName, tagText(trait.tags),
            ]),
            tokens,
          );
        });
        return { tab, items, total: data.traits.length };
      }
      case 'spells': {
        const items = data.spells.filter((spell) => {
          if (!matchesClass(spell.klass, spellClass)) return false;
          if (!tokens.length) return true;
          return allTokensMatch(
            makeHaystack([spell.name, spell.text, spell.klass, tagText(spell.tags), claimsText(spell.acquisition)]),
            tokens,
          );
        });
        return { tab, items, total: data.spells.length };
      }
      case 'materials': {
        const items = baseMaterials.filter((mod) => {
          if (materialCat !== 'all' && mod.category !== materialCat) return false;
          if (!tokens.length) return true;
          const categoryText = mod.category === 'stat' ? 'stat material' : mod.category === 'trick' ? 'trick material' : `${mod.category} material`;
          return allTokensMatch(
            makeHaystack([mod.name, mod.text, mod.materialName, categoryText, mod.slotType, mod.stats.join(' ')]),
            tokens,
          );
        });
        return { tab, items, total: baseMaterials.length };
      }
      case 'gems': {
        const items = data.gemProps.filter((gem) => {
          if (!tokens.length) return true;
          return allTokensMatch(makeHaystack([gem.name, gem.text, gem.materialName, gem.god]), tokens);
        });
        return { tab, items, total: data.gemProps.length };
      }
      case 'relics': {
        const items = data.relics.filter((relic) => {
          if (!tokens.length) return true;
          return allTokensMatch(
            makeHaystack([
              relic.name, relic.title, relic.god, relic.statBonus,
              relic.ranks.map((rank) => rank.text).join(' '),
            ]),
            tokens,
          );
        });
        return { tab, items, total: data.relics.length };
      }
      case 'specs': {
        const items = data.specs.filter((spec) => {
          if (specFilter === 'new' && !spec.isNew2_0) return false;
          if (specFilter === 'challenge' && !spec.isChallenge) return false;
          if (specFilter === 'starter' && !spec.starterAllowed) return false;
          if (!tokens.length) return true;
          return allTokensMatch(
            makeHaystack([spec.name, spec.abbreviation, spec.description, spec.unlockText]),
            tokens,
          );
        });
        return { tab, items, total: data.specs.length };
      }
      case 'perks': {
        const items = data.perks.filter((perk) => {
          if (perkSpec !== 'all' && perk.specName !== perkSpec) return false;
          if (perkAnointOnly && !perk.anointmentEligible) return false;
          if (!tokens.length) return true;
          return allTokensMatch(
            makeHaystack([perk.name, perk.text, perk.specName, tagText(perk.tags), claimsText(perk.acquisition)]),
            tokens,
          );
        });
        return { tab, items, total: data.perks.length };
      }
      case 'cards': {
        const items = data.cards.filter((set) => {
          if (!tokens.length) return true;
          return allTokensMatch(
            makeHaystack([set.family, set.tiers.map((tier) => tier.text).join(' ')]),
            tokens,
          );
        });
        return { tab, items, total: data.cards.length };
      }
      case 'reference':
        return { tab, items: [], total: referenceRowTotal(data.reference) };
    }
  }, [
    tab, data, baseMaterials, tokens, creatureClass, creatureNewOnly, traitClass, traitNoStack, traitArtifactOnly,
    spellClass, materialCat, specFilter, perkSpec, perkAnointOnly,
  ]);

  const meta = TAB_META[tab];
  const TabIcon = meta.icon;
  const isReference = tab === 'reference';
  const activeFilterCount = [
    tab === 'creatures' && creatureClass !== 'All',
    tab === 'creatures' && creatureNewOnly,
    tab === 'traits' && traitClass !== 'All',
    tab === 'traits' && traitNoStack,
    tab === 'traits' && traitArtifactOnly,
    tab === 'spells' && spellClass !== 'All',
    tab === 'materials' && materialCat !== 'all',
    tab === 'specs' && specFilter !== 'all',
    tab === 'perks' && perkSpec !== 'all',
    tab === 'perks' && perkAnointOnly,
  ].filter(Boolean).length;
  const filteredCount = isReference ? referenceMatchTotal(filteredRef) : results.items.length;
  const paged = PAGED_TABS.has(tab);
  const shownCount = paged ? Math.min(visible, filteredCount) : filteredCount;
  const noun: readonly [string, string] = isReference ? ['entry', 'entries'] : NOUNS[tab];

  const clearSearchAndFilters = () => {
    setQuery('');
    resetFilters();
  };

  /* ---------------- tab keyboard navigation ---------------- */

  const handleTabKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const currentIndex = TAB_ORDER.indexOf(tab);
    let nextIndex = -1;
    switch (event.key) {
      case 'ArrowRight': nextIndex = (currentIndex + 1) % TAB_ORDER.length; break;
      case 'ArrowLeft': nextIndex = (currentIndex - 1 + TAB_ORDER.length) % TAB_ORDER.length; break;
      case 'Home': nextIndex = 0; break;
      case 'End': nextIndex = TAB_ORDER.length - 1; break;
      default: return;
    }
    event.preventDefault();
    const nextTab = TAB_ORDER[nextIndex];
    if (nextTab !== tab) selectTab(nextTab);
    const el = tabRefs.current[nextIndex];
    el?.focus();
    el?.scrollIntoView({ block: 'nearest', inline: 'center' });
  };

  /* ---------------- filter shelf rendering ---------------- */

  const chipClass = (active: boolean) => `chip codex-chip${active ? ' is-active' : ''}`;

  const renderClassChips = (
    counts: Record<ClassFilter, number>,
    value: ClassFilter,
    onChange: (next: ClassFilter) => void,
    label: string,
  ) => (
    <div className="codex-chipgroup" role="group" aria-label={label}>
      {CLASS_FILTERS.map((filter) => (
        <button
          key={filter}
          type="button"
          className={chipClass(value === filter)}
          aria-pressed={value === filter}
          title={filter === 'Other' ? 'Entries without one of the five classes' : undefined}
          onClick={() => onChange(filter)}
        >
          {filter}
          <span className="chip-count">{formatNumber(counts[filter])}</span>
        </button>
      ))}
    </div>
  );

  const renderFilters = (): ReactNode => {
    switch (tab) {
      case 'creatures':
        return (
          <>
            {renderClassChips(sectionCounts.creatureClass, creatureClass, setCreatureClass, 'Filter creatures by class')}
            <button
              type="button"
              className={chipClass(creatureNewOnly)}
              aria-pressed={creatureNewOnly}
              onClick={() => setCreatureNewOnly((value) => !value)}
            >
              {creatureNewOnly && <Check size={12} aria-hidden="true" />}
              New in 2.0
              <span className="chip-count">{formatNumber(sectionCounts.creatureNew)}</span>
            </button>
          </>
        );

      case 'traits':
        return (
          <>
            {renderClassChips(sectionCounts.traitClass, traitClass, setTraitClass, 'Filter traits by class')}
            <button
              type="button"
              className={chipClass(traitNoStack)}
              aria-pressed={traitNoStack}
              onClick={() => setTraitNoStack((value) => !value)}
            >
              {traitNoStack && <Check size={12} aria-hidden="true" />}
              No-stack only
              <span className="chip-count">{formatNumber(sectionCounts.traitNoStack)}</span>
            </button>
            <button
              type="button"
              className={chipClass(traitArtifactOnly)}
              aria-pressed={traitArtifactOnly}
              onClick={() => setTraitArtifactOnly((value) => !value)}
            >
              {traitArtifactOnly && <Check size={12} aria-hidden="true" />}
              Can be Artifact trait
              <span className="chip-count">{formatNumber(sectionCounts.traitArtifact)}</span>
            </button>
          </>
        );

      case 'spells':
        return renderClassChips(sectionCounts.spellClass, spellClass, setSpellClass, 'Filter spells by class');

      case 'materials': {
        const options: ReadonlyArray<{ key: 'all' | 'stat' | 'trick'; label: string; count: number }> = [
          { key: 'all', label: 'All materials', count: baseMaterials.length },
          { key: 'stat', label: 'Stat materials', count: sectionCounts.matStat },
          { key: 'trick', label: 'Trick materials', count: sectionCounts.matTrick },
        ];
        return (
          <>
            <div className="codex-chipgroup" role="group" aria-label="Filter artifact materials by category">
              {options.map((option) => (
                <button
                  key={option.key}
                  type="button"
                  className={chipClass(materialCat === option.key)}
                  aria-pressed={materialCat === option.key}
                  onClick={() => setMaterialCat(option.key)}
                >
                  {option.label}
                  <span className="chip-count">{formatNumber(option.count)}</span>
                </button>
              ))}
            </div>
            <span className="codex-shelf-hint">
              Trait slot and Spell slot materials (2) are documented with the planner&rsquo;s Artifact rules.
            </span>
          </>
        );
      }

      case 'specs': {
        const options: ReadonlyArray<{ key: 'all' | 'new' | 'challenge' | 'starter'; label: string; count: number }> = [
          { key: 'all', label: 'All specs', count: data.specs.length },
          { key: 'new', label: 'New in 2.0', count: sectionCounts.specNew },
          { key: 'challenge', label: 'Challenge', count: sectionCounts.specChallenge },
          { key: 'starter', label: 'Starter-eligible', count: sectionCounts.specStarter },
        ];
        return (
          <div className="codex-chipgroup" role="group" aria-label="Filter specializations">
            {options.map((option) => (
              <button
                key={option.key}
                type="button"
                className={chipClass(specFilter === option.key)}
                aria-pressed={specFilter === option.key}
                onClick={() => setSpecFilter(option.key)}
              >
                {option.label}
                <span className="chip-count">{formatNumber(option.count)}</span>
              </button>
            ))}
          </div>
        );
      }

      case 'perks':
        return (
          <>
            <label className="codex-select-wrap">
              <span className="codex-select-label">Specialization</span>
              <select
                className="select codex-select"
                value={perkSpec}
                aria-label="Filter perks by specialization"
                onChange={(event) => setPerkSpec(event.target.value)}
              >
                <option value="all">All specs</option>
                {perkSpecNames.map((name) => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>
            <button
              type="button"
              className={chipClass(perkAnointOnly)}
              aria-pressed={perkAnointOnly}
              onClick={() => setPerkAnointOnly((value) => !value)}
            >
              {perkAnointOnly && <Check size={12} aria-hidden="true" />}
              Anointment-eligible only
              <span className="chip-count">{formatNumber(sectionCounts.perkAnoint)}</span>
            </button>
          </>
        );

      case 'gems':
        return (
          <span className="codex-shelf-hint">
            All {formatNumber(data.gemProps.length)} properties in the 2.0 snapshot, with the jewel material and god they come from.
          </span>
        );

      case 'relics':
        return (
          <span className="codex-shelf-hint">
            Every Relic lists {data.rules.relicRules.perkRanks.length} rank effects, from rank {data.rules.relicRules.perkRanks[0]} to rank {data.rules.relicRules.perkRanks[data.rules.relicRules.perkRanks.length - 1]}.
          </span>
        );

      case 'cards':
        return (
          <span className="codex-shelf-hint">
            Three tiers per set · collect the listed number of cards to unlock each tier effect.
          </span>
        );

      default:
        return null;
    }
  };

  /* ---------------- result rendering ---------------- */

  const renderResults = (): ReactNode => {
    switch (results.tab) {
      /* Paged categories render only the visible window; "Show more" grows `visible` by PAGE_SIZE. */
      case 'creatures': return <CreatureResults items={results.items.slice(0, shownCount)} onOpen={openDetail} />;
      case 'traits': return <TraitResults items={results.items.slice(0, shownCount)} onOpen={openDetail} />;
      case 'spells': return <SpellResults items={results.items.slice(0, shownCount)} onOpen={openDetail} />;
      case 'materials': return <MaterialResults items={results.items} onOpen={openDetail} />;
      case 'gems': return <GemResults items={results.items} onOpen={openDetail} />;
      case 'relics': return <RelicResults items={results.items} onOpen={openDetail} />;
      case 'specs': return <SpecResults items={results.items} onOpen={openDetail} />;
      case 'perks': return <PerkResults items={results.items.slice(0, shownCount)} onOpen={openDetail} />;
      case 'cards': return <CardResults items={results.items.slice(0, shownCount)} onOpen={openDetail} />;
      case 'reference': return null;
    }
  };

  /* ---------------- render ---------------- */

  const textConfidence = data.meta.textConfidence ?? {};
  const traitsVerified = textConfidence.traitsVerified ?? 0;
  const traitsTotal = textConfidence.traitsTotal ?? data.traits.length;

  return (
    <div className="codex-page">
      <div className="page-wrap">
        <header className="codex-masthead">
          <span className="codex-masthead-watermark" aria-hidden="true">2.0</span>
          <div className="codex-masthead-copy">
            <div className="eyebrow codex-masthead-eyebrow">
              <span className="codex-eyebrow-rule" aria-hidden="true" />
              Codex · 2.0 snapshot
            </div>
            <h1 className="codex-masthead-title">The <em>2.0</em> Codex</h1>
            <p className="codex-masthead-lede">
              Search every creature, trait, spell, relic, perk and rule — with its source card attached.
            </p>
            <div className="codex-masthead-stats" aria-label="Archive totals">
              <span><b>{formatNumber(data.creatures.length)}</b> creatures</span>
              <span><b>{formatNumber(data.traits.length)}</b> traits</span>
              <span><b>{formatNumber(data.spells.length)}</b> spells</span>
              <span><b>{formatNumber(data.perks.length)}</b> perks</span>
              <span><b>{formatNumber(data.relics.length)}</b> relics</span>
              <span><b>{formatNumber(data.specs.length)}</b> specializations</span>
              <span><b>{formatNumber(data.cards.length)}</b> card sets</span>
            </div>
          </div>
          <aside className="codex-colophon" aria-label="Snapshot colophon">
            <div className="codex-colophon-head">
              <span className="codex-colophon-mark" aria-hidden="true"><BookOpen size={15} /></span>
              <span>Archive folio</span>
            </div>
            <dl className="codex-colophon-list">
              <div><dt>Snapshot</dt><dd>{data.meta.snapshot}</dd></div>
              <div><dt>Game build</dt><dd>{data.meta.steamBuildId || '—'}</dd></div>
              <div><dt>Ruleset</dt><dd>2.0 only</dd></div>
              <div>
                <dt>Trait text verified</dt>
                <dd>{formatNumber(traitsVerified)}<span> / {formatNumber(traitsTotal)}</span></dd>
              </div>
            </dl>
          </aside>
        </header>
      </div>

      <div className="codex-indexbar">
        <div className="page-wrap codex-indexbar-inner">
          <div className="codex-searchrow">
            <div className="search-field codex-search-field">
              <Search size={18} className="codex-search-icon" aria-hidden="true" />
              <input
                ref={searchRef}
                id="codex-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={meta.placeholder}
                aria-label={`Search ${meta.label}`}
                autoComplete="off"
                spellCheck={false}
                enterKeyHint="search"
              />
              {query ? (
                <button
                  type="button"
                  className="search-clear codex-search-clear"
                  onClick={() => { setQuery(''); searchRef.current?.focus(); }}
                  aria-label="Clear search"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              ) : (
                <kbd className="kbd codex-search-kbd" aria-hidden="true" title="Press / to search">/</kbd>
              )}
              <span className="codex-search-count" aria-live="polite">
                <b>{formatNumber(filteredCount)}</b>
                <span className="codex-search-count-word"> {filteredCount === 1 ? 'result' : 'results'}</span>
              </span>
            </div>
          </div>

          <div className="codex-tabs" role="tablist" aria-label="Codex categories" onKeyDown={handleTabKeyDown}>
            {TAB_ORDER.map((key, tabIndex) => {
              const tabMeta = TAB_META[key];
              const TabIconForTab = tabMeta.icon;
              const active = key === tab;
              return (
                <button
                  key={key}
                  id={`codex-tab-${key}`}
                  ref={(el) => { tabRefs.current[tabIndex] = el; }}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-controls="codex-panel"
                  tabIndex={active ? 0 : -1}
                  className={`codex-tab${active ? ' is-active' : ''}`}
                  onClick={() => { if (!active) selectTab(key); }}
                >
                  <span className="codex-tab-label">
                    <TabIconForTab size={14} aria-hidden="true" />
                    {tabMeta.label}
                  </span>
                  <span className="codex-tab-count">{formatNumber(tabCounts[key])}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="page-wrap">
        <div id="codex-panel" className="codex-panel" role="tabpanel" aria-labelledby={`codex-tab-${tab}`}>
          {!isReference && (
            <section className="codex-shelf" aria-label={`${meta.label} filters and result summary`}>
              <h2 className="codex-shelf-title">
                <TabIcon size={18} aria-hidden="true" />
                {SHELF_TITLE[tab]}
              </h2>
              <div className="codex-shelf-filters">
                {renderFilters()}
                {activeFilterCount > 0 && (
                  <button
                    type="button"
                    className="chip codex-chip codex-chip-reset"
                    onClick={resetFilters}
                    aria-label={`Reset ${activeFilterCount} active ${activeFilterCount === 1 ? 'filter' : 'filters'}`}
                  >
                    <RotateCcw size={11} aria-hidden="true" />
                    Reset filters
                    <span className="chip-count">{activeFilterCount}</span>
                  </button>
                )}
              </div>
              <div className="codex-shelf-summary">
                Showing <b>{formatNumber(shownCount)}</b> of <b>{formatNumber(filteredCount)}</b>
                {filteredCount !== results.total && <span> · {formatNumber(results.total)} in archive</span>}
              </div>
            </section>
          )}

          <div className="codex-stage">
            {isReference ? (
              <CodexReference
                data={data}
                filtered={filteredRef}
                query={query}
                onClearSearch={() => setQuery('')}
              />
            ) : filteredCount === 0 ? (
              <EmptyState
                icon={<SearchX size={19} />}
                title="Nothing in the archive matches"
                action={(
                  <Button variant="gold" onClick={clearSearchAndFilters}>
                    <RotateCcw size={14} aria-hidden="true" /> Clear search &amp; filters
                  </Button>
                )}
              >
                {query.trim() ? (
                  <>
                    No {noun[1]} match <strong>“{query.trim()}”</strong> with the current filters.
                    Try a shorter phrase or another tab.
                  </>
                ) : (
                  <>
                    No {noun[1]} match the current filters. Clear them to see the full archive again.
                  </>
                )}
              </EmptyState>
            ) : (
              <>
                {renderResults()}
                {paged && (
                  filteredCount > shownCount ? (
                    <div className="codex-more">
                      <button
                        type="button"
                        className="btn btn-secondary codex-more-btn"
                        onClick={() => setVisible((value) => value + PAGE_SIZE)}
                      >
                        Show {formatNumber(Math.min(PAGE_SIZE, filteredCount - shownCount))} more
                        <ChevronDown size={15} aria-hidden="true" />
                      </button>
                      <p className="codex-more-note">
                        Showing {formatNumber(shownCount)} of {formatNumber(filteredCount)} {noun[1]} · {PAGE_SIZE} more per click
                      </p>
                    </div>
                  ) : (
                    <p className="codex-end">
                      End of list · showing all {formatNumber(filteredCount)} {noun[1]}
                    </p>
                  )
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <CodexDetail
        detail={detail}
        historyLength={history.length}
        onClose={closeDetail}
        onBack={backDetail}
        onFollow={followDetail}
      />
    </div>
  );
}
