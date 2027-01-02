import { ArrowUpRight, Star } from 'lucide-react';
import type { FormulaEntry, FormulaHonestyLabel } from '../../data/formulas';
import { FORMULA_GROUPS } from '../../data/formulas';
import { formulaEntryId } from '../../lib/formulaCodex';
import type { DetailRef } from './codexUtils';
import './codexFormulas.css';

export type FormulaHonestyTone = 'game' | 'wiki' | 'both' | 'unknown' | 'modeled' | 'simulated' | 'proxy';

export function formulaHonestyTone(label: FormulaHonestyLabel | string): FormulaHonestyTone {
  switch (label) {
    case 'Game': return 'game';
    case 'Wiki': return 'wiki';
    case 'Game+Wiki': return 'both';
    case 'Modeled': return 'modeled';
    case 'Simulated': return 'simulated';
    case 'Proxy': return 'proxy';
    default: return 'unknown';
  }
}

export function formulaHonestyChipClass(label: FormulaHonestyLabel | string): string {
  return `codex-honesty-chip is-${formulaHonestyTone(label)}`;
}

/**
 * Master-list surface for the Codex Formulas category: worked-example cards grouped by
 * FORMULA_GROUPS. Label chips render the exact formula honesty label; opening a card deep
 * links to `formula:<id>` in the shared Codex rail.
 */
export function CodexFormulas({
  entries, favorites, onOpen, selectedId,
}: {
  entries: readonly FormulaEntry[];
  tokens: readonly string[];
  favorites: ReadonlySet<string>;
  onOpen: (ref: DetailRef) => void;
  selectedId: string | null;
}) {
  const present = new Set(entries.map((entry) => entry.id));
  const groups = FORMULA_GROUPS
    .map((group) => ({ group, items: group.entries.filter((entry) => present.has(entry.id)) }))
    .filter((item) => item.items.length > 0);
  if (groups.length === 0) return null;
  return (
    <div className="codex-formulas" data-codex-formulas>
      {groups.map(({ group, items }) => (
        <section key={group.id} className="codex-formula-group" aria-label={group.title} data-formula-group={group.id}>
          <div className="codex-formula-group-head">
            <h2 className="codex-formula-group-title">{group.title}</h2>
            <p className="codex-formula-group-desc">{group.description}</p>
          </div>
          <div className="codex-formula-cards">
            {items.map((entry) => {
              const id = formulaEntryId(entry.id);
              const selected = selectedId === id;
              return (
                <article
                  key={entry.id}
                  className={`codex-formula-card${selected ? ' is-selected' : ''}`}
                  data-formula-id={entry.id}
                >
                  <button
                    type="button"
                    data-entry-tab="formulas"
                    data-entry-id={id}
                    data-entry-name={entry.title}
                    className="codex-formula-open"
                    onClick={() => onOpen({ tab: 'formulas', id })}
                    aria-label={`Open formula ${entry.title}`}
                    aria-pressed={selected}
                  >
                    <span className="codex-formula-card-head">
                      <span className="codex-formula-card-title">{entry.title}</span>
                      <span className={formulaHonestyChipClass(entry.label)}>{entry.label}</span>
                      {favorites.has(id) ? <Star size={11} fill="currentColor" className="codex-formula-fav" aria-label="Favorite" /> : null}
                      <ArrowUpRight size={13} className="codex-formula-open-icon" aria-hidden="true" />
                    </span>
                    <code className="codex-formula-code">{entry.formula}</code>
                    <span className="codex-formula-explanation">{entry.explanation}</span>
                    {entry.examples.length > 0 ? (
                      <span className="codex-formula-examples">
                        {entry.examples.slice(0, 3).map((example, i) => (
                          <span key={`${entry.id}-ex-${i}`} className="codex-formula-example">
                            <span className="codex-formula-example-label">{example.label}</span>
                            <span className="codex-formula-example-calc">{example.calculation}</span>
                            <span className="codex-formula-example-outcome">= {example.outcome}</span>
                          </span>
                        ))}
                        {entry.examples.length > 3 ? (
                          <span className="codex-formula-more">
                            +{entry.examples.length - 3} more worked example{entry.examples.length - 3 === 1 ? '' : 's'} in the entry
                          </span>
                        ) : null}
                      </span>
                    ) : null}
                  </button>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

export default CodexFormulas;
