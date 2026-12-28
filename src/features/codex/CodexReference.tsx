/* Reference tab: master list of every reference row (Gods & realms, Avatars, Guilds,
   False Gods, Status effects, Minions, Realm properties, Nemesis modifiers, Favor ranks
   and Realm details). Clicking a row opens its full detail in the Codex right rail;
   no table is a dead end and every row has a deep link. */
import {
  ChevronRight, Coins, Crown, Dna, ExternalLink, Info, Landmark, MapPin, RotateCcw, SearchX,
  ShieldAlert, Sparkles, Swords,
} from 'lucide-react';
import { EmptyDiorama } from '../../components/obsidian';
import { Button } from '../../components/ui';
import { formatNumber } from '../../lib/format';
import {
  REFERENCE_SECTIONS, referenceEntrySectionCounts, referenceSectionMeta,
  type ReferenceEntry, type ReferenceSectionId,
} from '../../lib/referenceEntries';
import { CodexSourceChip, Highlight } from './CodexBits';
import type { DetailRef } from './codexUtils';

export interface CodexReferenceProps {
  entries: readonly ReferenceEntry[];
  query: string;
  tokens: readonly string[];
  onOpen: (ref: DetailRef) => void;
  onClearSearch: () => void;
  selectedId?: string | null;
}

function SectionIcon({ section }: { section: ReferenceSectionId }) {
  switch (section) {
    case 'gods': return <MapPin size={13} aria-hidden="true" />;
    case 'realms': return <MapPin size={13} aria-hidden="true" />;
    case 'avatars': return <Crown size={13} aria-hidden="true" />;
    case 'guilds': return <Landmark size={13} aria-hidden="true" />;
    case 'falseGods': return <Swords size={13} aria-hidden="true" />;
    case 'statuses': return <Sparkles size={13} aria-hidden="true" />;
    case 'minions': return <Dna size={13} aria-hidden="true" />;
    case 'realmProperties': return <ShieldAlert size={13} aria-hidden="true" />;
    case 'nemesis': return <Swords size={13} aria-hidden="true" />;
    case 'favor': return <Coins size={13} aria-hidden="true" />;
    default: return <Info size={13} aria-hidden="true" />;
  }
}

export function CodexReference({
  entries, query, tokens, onOpen, onClearSearch, selectedId = null,
}: CodexReferenceProps) {
  const trimmed = query.trim();
  const counts = referenceEntrySectionCounts(entries);
  const grouped = REFERENCE_SECTIONS
    .map((section) => ({
      section,
      items: entries.filter((entry) => entry.section === section.id),
    }))
    .filter((group) => group.items.length > 0);

  const sourceNote = (
    <div className="codex-ref-evidence codex-ref-evidence-compact">
      <Info size={14} aria-hidden="true" />
      <div className="codex-ref-evidence-body">
        <span className="codex-ref-evidence-line">
          <strong>Reference sources</strong>
          <CodexSourceChip label="Game + Wiki" tone="both" />
        </span>
        <p>Installed 2.0 game data and the Siralim Ultimate Wiki. Wiki pages can lag behind the live game.</p>
        <div className="codex-ref-links">
          <a href="https://siralimultimate.wiki.gg/" target="_blank" rel="noreferrer noopener">
            Siralim Ultimate Wiki <ExternalLink size={11} aria-hidden="true" />
          </a>
        </div>
      </div>
    </div>
  );

  return (
    <div className="codex-ref codex-ref-list">
      <div className="codex-ref-overview">
        <div className="codex-ref-total">
          <strong>{formatNumber(entries.length)} {entries.length === 1 ? 'row' : 'rows'}</strong>
          <span>{trimmed ? 'matching the current search' : `across ${REFERENCE_SECTIONS.length} reference tables`}</span>
        </div>
        {!trimmed && (
          <ul className="codex-ref-breakdown" aria-label="Reference row counts by table">
            {REFERENCE_SECTIONS.map((section) => (
              <li key={section.id}>
                <span>{section.label}</span>
                <b>{formatNumber(counts[section.id])}</b>
              </li>
            ))}
          </ul>
        )}
      </div>

      {entries.length === 0 ? (
        <EmptyDiorama
          compact
          icon={<SearchX size={19} />}
          title="No reference rows match"
          line={trimmed
            ? `Nothing in the reference tables matches “${trimmed}”. Try a god, realm, status, guild, avatar, False God or rank number.`
            : 'Nothing in the reference tables matched the current filter.'}
          slots={3}
          actions={(
            <Button variant="gold" size="sm" onClick={onClearSearch}>
              <RotateCcw size={14} aria-hidden="true" /> Clear search
            </Button>
          )}
        />
      ) : (
        <div className="codex-ref-groups">
          {grouped.map(({ section, items }) => (
            <section
              className="codex-ref-group"
              key={section.id}
              aria-labelledby={`codex-ref-group-${section.id}`}
            >
              <header className="codex-ref-group-head">
                <span className="codex-ref-folio" aria-hidden="true">{section.roman}</span>
                <h2 className="codex-ref-group-title" id={`codex-ref-group-${section.id}`}>{section.label}</h2>
                <span className="codex-ref-count">{formatNumber(items.length)} {items.length === 1 ? 'row' : 'rows'}</span>
              </header>
              <div className="codex-ref-rows">
                {items.map((entry) => {
                  const active = selectedId === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      className={`codex-ref-row${active ? ' is-selected' : ''}`}
                      onClick={() => onOpen({ tab: 'reference', id: entry.id })}
                      aria-label={`Open ${referenceSectionMeta(entry.section).label} entry ${entry.name}`}
                      aria-current={active ? 'true' : undefined}
                    >
                      <span className={`codex-ref-row-icon is-${entry.section}`} aria-hidden="true">
                        <SectionIcon section={entry.section} />
                      </span>
                      <span className="codex-ref-row-main">
                        <span className="codex-ref-row-title">
                          <Highlight text={entry.name} tokens={tokens} />
                        </span>
                        <span className="codex-ref-row-sub">
                          <Highlight text={entry.subtitle} tokens={tokens} />
                        </span>
                      </span>
                      <span className="codex-ref-row-side">
                        {entry.badges.length > 1 && (
                          <span className="mini-tag codex-ref-row-badge">{entry.badges[1]}</span>
                        )}
                        <ChevronRight size={14} className="codex-chev" aria-hidden="true" />
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}

      {sourceNote}
    </div>
  );
}

export default CodexReference;

/** Re-exported for other Codex reference surfaces that only need a small type guard. */
export function isReferenceSection(value: string): value is ReferenceSectionId {
  return REFERENCE_SECTIONS.some((section) => section.id === value);
}

export type { ReferenceEntry };
