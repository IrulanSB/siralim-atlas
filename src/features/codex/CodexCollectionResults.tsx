/* Result lists for the two collection tabs added in Stage 3B:
   Materials (trait materials) and Scenarios (encounter library). Flat, dense rows. */
import { Fragment, memo, type CSSProperties } from 'react';
import { ChevronRight, Star } from 'lucide-react';
import { GameIcon } from '../../components/GameIcon';
import { formatNumber } from '../../lib/format';
import type { Material, ScenarioDef } from '../../lib/types';
import { Highlight, CodexSourceChip } from './CodexBits';
import {
  MATERIAL_ACQUISITION_LABELS, SCENARIO_CATEGORY_TONES, SCENARIO_POLICY_NOTES, SCENARIO_POLICY_TONES,
  materialAcquisition, materialSourceTone, scenarioConfidenceLabel, scenarioCategoryShortLabel,
  sourceLabelForTone, statsPolicyLabel,
} from './codexCollections';
import type { DetailRef } from './codexUtils';

function FavMark() {
  return (
    <span className="codex-fav-ind" title="Favorite">
      <Star size={12} fill="currentColor" aria-hidden="true" />
      <span className="sr-only">Favorite</span>
    </span>
  );
}

export interface IngredientResultsProps {
  items: Material[];
  tokens: readonly string[];
  favorites: ReadonlySet<string>;
  onOpen: (ref: DetailRef) => void;
}

function IngredientResultsInner({ items, tokens, favorites, onOpen }: IngredientResultsProps) {
  return (
    <div className="codex-list codex-collection-list codex-material-list">
      {items.map((material) => {
        const favorite = favorites.has(material.id);
        const acquisition = materialAcquisition(material);
        const tone = materialSourceTone(material);
        return (
          <button
            key={material.id}
            type="button"
            className={`codex-row codex-collection-row codex-material-row${favorite ? ' is-favorite' : ''}`}
            style={{ '--row-accent': 'var(--gold)' } as CSSProperties}
            onClick={() => onOpen({ tab: 'ingredients', id: material.id })}
            aria-label={`Open trait material ${material.name}`}
          >
            <span className="codex-collection-main">
              <span className="codex-material-glyph" aria-hidden="true">
                <GameIcon kind="material" id={material.id} size={20} label={material.name} />
              </span>
              <span className="codex-collection-text">
                <span className="codex-row-top">
                  <span className="codex-row-title"><Highlight text={material.name} tokens={tokens} /></span>
                  {favorite && <FavMark />}
                  <span className="mini-tag">{MATERIAL_ACQUISITION_LABELS[acquisition]}</span>
                </span>
                <span className="codex-row-sub codex-collection-sub">
                  <span className="codex-meta-item">
                    <span className="codex-k">Traits</span>
                    <span className="codex-collection-inline">
                      {material.traits.length > 0
                        ? material.traits.map((trait, index) => (
                          <Fragment key={trait}>
                            {index > 0 && ', '}
                            <Highlight text={trait} tokens={tokens} />
                          </Fragment>
                        ))
                        : 'None documented'}
                    </span>
                  </span>
                  <span className="codex-meta-item">
                    <span className="codex-k">Found on</span>
                    <Highlight
                      text={material.owners.length > 0
                        ? material.owners.join(', ')
                        : 'No creature owner documented'}
                      tokens={tokens}
                    />
                  </span>
                </span>
              </span>
              <span className="codex-collection-side">
                <CodexSourceChip
                  tone={tone}
                  label={sourceLabelForTone(tone)}
                  title="Source label derived from acquisition claims"
                />
                <ChevronRight size={14} className="codex-chev" aria-hidden="true" />
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
export const IngredientResults = memo(IngredientResultsInner);

export interface ScenarioResultsProps {
  items: ScenarioDef[];
  tokens: readonly string[];
  favorites: ReadonlySet<string>;
  onOpen: (ref: DetailRef) => void;
}

function ScenarioResultsInner({ items, tokens, favorites, onOpen }: ScenarioResultsProps) {
  return (
    <div className="codex-list codex-collection-list codex-scenario-list">
      {items.map((scenario) => {
        const favorite = favorites.has(scenario.id);
        const categoryTone = SCENARIO_CATEGORY_TONES[scenario.category] ?? '';
        const policy = scenario.statsPolicy;
        const policyTone = SCENARIO_POLICY_TONES[policy] ?? '';
        const tags = scenario.tags ?? [];
        return (
          <button
            key={scenario.id}
            type="button"
            className={`codex-row codex-collection-row codex-scenario-row${favorite ? ' is-favorite' : ''}`}
            style={{ '--row-accent': 'var(--info)' } as CSSProperties}
            onClick={() => onOpen({ tab: 'scenarios', id: scenario.id })}
            aria-label={`Open scenario ${scenario.name}`}
          >
            <span className="codex-collection-main">
              <span className="codex-collection-text">
                <span className="codex-row-top">
                  <span className="codex-row-title"><Highlight text={scenario.name} tokens={tokens} /></span>
                  {favorite && <FavMark />}
                  <span className={`mini-tag${categoryTone ? ` ${categoryTone}` : ''}`}>
                    {scenarioCategoryShortLabel(scenario.category)}
                  </span>
                  <span
                    className={`mini-tag${policyTone ? ` ${policyTone}` : ''}`}
                    title={SCENARIO_POLICY_NOTES[policy]}
                  >
                    {statsPolicyLabel(policy)}
                  </span>
                  {scenario.tier != null && <span className="mini-tag">Tier {scenario.tier}</span>}
                  {scenario.difficulty != null && <span className="mini-tag">Difficulty {formatNumber(scenario.difficulty)}</span>}
                </span>
                <span className="codex-row-sub codex-collection-sub">
                  <span className="codex-meta-item">
                    <span className="codex-k">Realm</span>
                    <Highlight text={scenario.realm || 'Not documented'} tokens={tokens} />
                  </span>
                  <span className="codex-meta-item">
                    <span className="codex-k">RD</span>
                    {scenario.realmDepth != null ? formatNumber(scenario.realmDepth) : '—'}
                  </span>
                  {scenario.group && (
                    <span className="codex-meta-item">
                      <span className="codex-k">Group</span>
                      <Highlight text={scenario.group} tokens={tokens} />
                    </span>
                  )}
                  {tags.length > 0 && (
                    <span className="codex-scenario-tags">
                      {tags.slice(0, 3).map((tag) => (
                        <span className="codex-tag" key={tag}><Highlight text={tag} tokens={tokens} /></span>
                      ))}
                      {tags.length > 3 && <span className="codex-k">+{tags.length - 3}</span>}
                    </span>
                  )}
                </span>
              </span>
              <span className="codex-collection-side">
                <span className="codex-scenario-confidence">{scenarioConfidenceLabel(scenario.confidence)}</span>
                <ChevronRight size={14} className="codex-chev" aria-hidden="true" />
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );
}
export const ScenarioResults = memo(ScenarioResultsInner);
