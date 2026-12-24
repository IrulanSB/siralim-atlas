/* Codex Terms tab: a searchable, category-filtered glossary of status effects,
   stats, combat terms, mechanics and currencies. Cards open the shared detail
   drawer (deep-linked as entryTab=terms&entry=term:<slug>). */
import { useMemo, type ReactNode } from 'react';
import { BookOpen, RotateCcw, SearchX } from 'lucide-react';
import { EmptyDiorama } from '../../components/obsidian';
import { Button } from '../../components/ui';
import { formatNumber } from '../../lib/format';
import {
  GLOSSARY_CATEGORY_ORDER, GLOSSARY_ENTRIES, glossaryCategories, glossaryCategoryDef,
  glossarySourceTone, glossaryTokens, type GlossaryCategory, type GlossaryCategoryCounts,
  type GlossaryCategoryFilter, type GlossaryEntry,
} from '../../data/glossary';
import { CodexSourceChip, Highlight } from './CodexBits';
import type { DetailRef } from './codexUtils';
import './codexTerms.css';

export interface CodexTermsProps {
  /** Entries already filtered by the current search + category (catalog order). */
  entries: readonly GlossaryEntry[];
  query: string;
  category: GlossaryCategoryFilter;
  /** Match counts per category under the current query. */
  counts: GlossaryCategoryCounts;
  onCategoryChange: (category: GlossaryCategoryFilter) => void;
  onOpen: (ref: DetailRef) => void;
  onClearSearch: () => void;
}

const CATEGORY_CHIPS: ReadonlyArray<{ id: GlossaryCategoryFilter; label: string; short: string }> = [
  { id: 'all', label: 'All terms', short: 'All' },
  ...glossaryCategories().map((def) => ({ id: def.id, label: def.label, short: def.shortLabel })),
];

function categoryToneClass(category: GlossaryCategory): string {
  return `is-${category}`;
}

function TermCard({
  entry, tokens, onOpen,
}: {
  entry: GlossaryEntry;
  tokens: readonly string[];
  onOpen: (ref: DetailRef) => void;
}) {
  const category = glossaryCategoryDef(entry.category);
  return (
    <button
      type="button"
      className={`codex-term-card ${categoryToneClass(entry.category)}`}
      onClick={() => onOpen({ tab: 'terms', id: entry.id })}
      aria-label={`Open glossary entry ${entry.title} (${entry.kind})`}
    >
      <span className="codex-term-card-head">
        <span className="codex-term-card-title">
          <Highlight text={entry.title} tokens={tokens} />
        </span>
        <span className="codex-term-card-meta">
          <span className="mini-tag codex-term-kind">{entry.kind}</span>
          <CodexSourceChip label={entry.source} tone={glossarySourceTone(entry.source)} />
        </span>
      </span>
      <span className="codex-term-card-summary">
        <Highlight text={entry.summary} tokens={tokens} />
      </span>
      <span className="codex-term-card-foot">
        <span className="codex-term-card-cat">{category.shortLabel}</span>
        {entry.duration ? <span className="codex-term-card-note">Duration: {entry.duration}</span> : null}
        {entry.howToGet ? <span className="codex-term-card-note">Where to get it</span> : null}
        {entry.related && entry.related.length > 0 ? (
          <span className="codex-term-card-note">
            {entry.related.length} related {entry.related.length === 1 ? 'term' : 'terms'}
          </span>
        ) : null}
      </span>
    </button>
  );
}

function TermGrid({
  entries, tokens, onOpen,
}: {
  entries: readonly GlossaryEntry[];
  tokens: readonly string[];
  onOpen: (ref: DetailRef) => void;
}) {
  return (
    <div className="codex-term-grid">
      {entries.map((entry) => (
        <TermCard key={entry.id} entry={entry} tokens={tokens} onOpen={onOpen} />
      ))}
    </div>
  );
}

export function CodexTerms({
  entries, query, category, counts, onCategoryChange, onOpen, onClearSearch,
}: CodexTermsProps) {
  const tokens = useMemo(() => glossaryTokens(query), [query]);
  const trimmed = query.trim();
  const activeCategory = glossaryCategoryDef(category === 'all' ? 'status' : category);
  /* Category sections are for browsing; while searching, keep global relevance order so the best match is first. */
  const grouped = useMemo(() => {
    if (category !== 'all' || trimmed) return [];
    return GLOSSARY_CATEGORY_ORDER
      .map((cat) => ({
        category: cat,
        def: glossaryCategoryDef(cat),
        items: entries.filter((entry) => entry.category === cat),
      }))
      .filter((group) => group.items.length > 0);
  }, [entries, category, trimmed]);

  const totalTerms = GLOSSARY_ENTRIES.length;
  const headNote = trimmed
    ? `${formatNumber(entries.length)} of ${formatNumber(totalTerms)} terms match “${trimmed}”${category === 'all' ? '' : ` in ${activeCategory.label}`}`
    : category === 'all'
      ? `${formatNumber(totalTerms)} terms across statuses, stats, combat, mechanics and currencies`
      : `${formatNumber(entries.length)} ${activeCategory.label.toLowerCase()}${entries.length === 1 ? '' : ''}`;

  return (
    <div className="codex-terms">
      <header className="codex-terms-head">
        <div className="codex-terms-title">
          <BookOpen size={15} aria-hidden="true" />
          <h2>Glossary &amp; mechanics</h2>
        </div>
        <p className="codex-terms-sub">
          Plain definitions with their source labels. Game text keeps its exact wording; click any term for the full
          entry, where to get it and related links.
        </p>
      </header>

      <div className="codex-terms-bar">
        <div className="codex-chipgroup codex-term-cats" role="group" aria-label="Glossary categories">
          {CATEGORY_CHIPS.map((chip) => {
            const active = category === chip.id;
            const count = counts[chip.id] ?? 0;
            return (
              <button
                key={chip.id}
                type="button"
                className={`chip codex-chip${active ? ' is-active' : ''}`}
                aria-pressed={active}
                onClick={() => onCategoryChange(chip.id)}
              >
                {chip.label}
                <span className="chip-count">{formatNumber(count)}</span>
              </button>
            );
          })}
        </div>
        <span className="codex-terms-count" aria-live="polite">{headNote}</span>
      </div>

      {category !== 'all' ? (
        <p className="codex-terms-blurb">
          <span className={`codex-term-dot ${categoryToneClass(category)}`} aria-hidden="true" />
          {activeCategory.description}
        </p>
      ) : null}

      {entries.length === 0 ? (
        <EmptyDiorama
          compact
          icon={<SearchX size={19} />}
          title="No glossary terms match"
          line={trimmed
            ? `Nothing in ${category === 'all' ? 'the glossary' : activeCategory.label.toLowerCase()} matches “${trimmed}”. Try an alias like “Blinded” or a category like “currency”.`
            : `No terms are listed in ${activeCategory.label.toLowerCase()} yet.`}
          slots={3}
          actions={trimmed ? (
            <Button variant="gold" size="sm" onClick={onClearSearch}>
              <RotateCcw size={14} aria-hidden="true" /> Clear search
            </Button>
          ) : undefined}
        />
      ) : category === 'all' && !trimmed ? (
        <div className="codex-terms-groups">
          {grouped.map((group) => (
            <section className="codex-terms-group" key={group.category} aria-labelledby={`codex-term-group-${group.category}`}>
              <div className="codex-terms-group-head">
                <h3 id={`codex-term-group-${group.category}`}>
                  <span className={`codex-term-dot ${categoryToneClass(group.category)}`} aria-hidden="true" />
                  {group.def.label}
                </h3>
                <span className="codex-terms-group-count">
                  {formatNumber(group.items.length)} {group.items.length === 1 ? 'term' : 'terms'}
                </span>
              </div>
              <p className="codex-terms-blurb">{group.def.description}</p>
              <TermGrid entries={group.items} tokens={tokens} onOpen={onOpen} />
            </section>
          ))}
        </div>
      ) : (
        <TermGrid entries={entries} tokens={tokens} onOpen={onOpen} />
      )}
    </div>
  );
}

export default CodexTerms;
