/* Result collections for Materials and Scenarios.
   Materials: compact icon grid (material icon, name, trait and source).
   Scenarios: compact rows grouped by type with depth, enemy summary, readiness badges and
   a Simulate action that hands the scenario to the most recent build's Numbers page. */
import { Fragment, memo, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Star } from 'lucide-react';
import { GameIcon } from '../../components/GameIcon';
import { formatNumber } from '../../lib/format';
import type { Material, ScenarioDef } from '../../lib/types';
import { Highlight, CodexSourceChip } from './CodexBits';
import {
  MATERIAL_ACQUISITION_LABELS, SCENARIO_CATEGORIES, SCENARIO_CATEGORY_LABELS, SCENARIO_CATEGORY_TONES,
  SCENARIO_POLICY_NOTES, SCENARIO_POLICY_TONES, isScenarioSimulatable, materialAcquisition,
  materialSourceTone, scenarioCategoryShortLabel, scenarioSourceTone, sourceLabelForTone,
  statsPolicyLabel, summarizeScenarioEnemies, simulateScenarioHref,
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
    <div className="codex-list codex-collection-list codex-material-grid">
      {items.map((material) => {
        const favorite = favorites.has(material.id);
        const acquisition = materialAcquisition(material);
        const tone = materialSourceTone(material);
        const traits = material.traits ?? [];
        const traitText = traits.length > 0
          ? `${traits.slice(0, 2).join(', ')}${traits.length > 2 ? ` +${traits.length - 2}` : ''}`
          : 'No trait documented';
        return (
          <button
            key={material.id}
            type="button"
            className={`codex-row codex-collection-row codex-material-row codex-material-card${favorite ? ' is-favorite' : ''}`}
            style={{ '--row-accent': 'var(--gold)' } as CSSProperties}
            onClick={() => onOpen({ tab: 'ingredients', id: material.id })}
            aria-label={`Open trait material ${material.name}`}
          >
            <span className="codex-material-glyph" aria-hidden="true">
              <GameIcon kind="material" id={material.id} size={30} label={material.name} />
            </span>
            <span className="codex-material-body">
              <span className="codex-row-top">
                <span className="codex-row-title"><Highlight text={material.name} tokens={tokens} /></span>
                {favorite && <FavMark />}
              </span>
              <span className="codex-material-trait">
                <Highlight text={traitText} tokens={tokens} />
              </span>
              <span className="codex-material-foot">
                <span className="mini-tag">{MATERIAL_ACQUISITION_LABELS[acquisition]}</span>
                <CodexSourceChip
                  tone={tone}
                  label={sourceLabelForTone(tone)}
                  title="Source label derived from acquisition claims"
                />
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
  /** Most recent local build id, or null when there is no build to simulate with. */
  buildId?: string | null;
  resolveCreatureName?: (id: string) => string | undefined;
}

function ScenarioResultsInner({
  items, tokens, favorites, onOpen, buildId = null, resolveCreatureName,
}: ScenarioResultsProps) {
  const known = new Set<string>(SCENARIO_CATEGORIES);
  const groups: Array<{ category: string; items: ScenarioDef[] }> = [];
  for (const category of SCENARIO_CATEGORIES) {
    const list = items.filter((item) => item.category === category);
    if (list.length > 0) groups.push({ category, items: list });
  }
  const leftovers = items.filter((item) => !known.has(item.category));
  if (leftovers.length > 0) groups.push({ category: 'other', items: leftovers });

  const lookup = resolveCreatureName ?? (() => undefined);

  return (
    <div className="codex-list codex-collection-list codex-scenario-list">
      {groups.map((group) => (
        <Fragment key={group.category}>
          <div className="codex-grouphead codex-scenario-grouphead" role="presentation">
            <span className="codex-grouphead-label">
              {SCENARIO_CATEGORY_LABELS[group.category as keyof typeof SCENARIO_CATEGORY_LABELS] ?? group.category}
            </span>
            <span className="codex-grouphead-meta">
              {formatNumber(group.items.length)} {group.items.length === 1 ? 'scenario' : 'scenarios'}
            </span>
          </div>
          {group.items.map((scenario) => {
            const favorite = favorites.has(scenario.id);
            const categoryTone = SCENARIO_CATEGORY_TONES[scenario.category] ?? '';
            const policy = scenario.statsPolicy;
            const policyTone = SCENARIO_POLICY_TONES[policy] ?? '';
            const summary = summarizeScenarioEnemies(scenario, lookup);
            const simulatable = isScenarioSimulatable(scenario);
            const href = simulatable ? simulateScenarioHref(buildId, scenario.id) : null;
            const enemyText = summary.enemyCount > 0
              ? `${formatNumber(summary.enemyCount)} in ${summary.waveCount} wave${summary.waveCount === 1 ? '' : 's'}${summary.names.length ? ` \u00b7 ${summary.names.join(', ')}` : ''}${summary.enemyCount > summary.names.length ? ' \u2026' : ''}`
              : 'No waves documented';
            const simulateDisabledReason = !simulatable
              ? 'Profile-only or no waves \u2014 not simulatable'
              : 'Create a build first to simulate';
            return (
              <div
                key={scenario.id}
                className={`codex-row codex-collection-row codex-scenario-row${favorite ? ' is-favorite' : ''}`}
                style={{ '--row-accent': 'var(--info)' } as CSSProperties}
              >
                <button
                  type="button"
                  className="codex-row-open codex-scenario-open"
                  onClick={() => onOpen({ tab: 'scenarios', id: scenario.id })}
                  aria-label={`Open scenario ${scenario.name}`}
                >
                  <span className="codex-collection-text">
                    <span className="codex-row-top">
                      <span className="codex-row-title"><Highlight text={scenario.name} tokens={tokens} /></span>
                      {favorite && <FavMark />}
                      <span
                        className={`mini-tag codex-readiness${policyTone ? ` ${policyTone}` : ''}`}
                        title={SCENARIO_POLICY_NOTES[policy]}
                      >
                        {statsPolicyLabel(policy)}
                      </span>
                      {categoryTone && group.category === 'other' && (
                        <span className={`mini-tag ${categoryTone}`}>{scenarioCategoryShortLabel(scenario.category)}</span>
                      )}
                      {scenario.tier != null && <span className="mini-tag">Tier {formatNumber(scenario.tier)}</span>}
                      {scenario.difficulty != null && (
                        <span className="mini-tag">Difficulty {formatNumber(scenario.difficulty)}</span>
                      )}
                    </span>
                    <span className="codex-row-sub codex-collection-sub">
                      {scenario.realm && (
                        <span className="codex-meta-item">
                          <span className="codex-k">Realm</span>
                          <Highlight text={scenario.realm} tokens={tokens} />
                        </span>
                      )}
                      <span className="codex-meta-item">
                        <span className="codex-k">Depth</span>
                        {scenario.realmDepth != null
                          ? `RD ${formatNumber(scenario.realmDepth)}`
                          : scenario.difficulty != null
                            ? `Difficulty ${formatNumber(scenario.difficulty)}`
                            : 'Not documented'}
                      </span>
                      <span className="codex-meta-item codex-scenario-enemies">
                        <span className="codex-k">Enemies</span>
                        <span className="codex-scenario-enemy-text">
                          <Highlight text={enemyText} tokens={tokens} />
                        </span>
                      </span>
                    </span>
                  </span>
                </button>
                <span className="codex-scenario-actions">
                  {href ? (
                    <Link
                      to={href}
                      className="btn btn-sm btn-gold codex-simulate-btn"
                      title="Open this scenario in Numbers for your latest build"
                    >
                      Simulate <span aria-hidden="true">&rarr;</span>
                    </Link>
                  ) : (
                    <span
                      className="btn btn-sm codex-simulate-btn is-disabled"
                      aria-disabled="true"
                      title={simulateDisabledReason}
                    >
                      Simulate <span aria-hidden="true">&rarr;</span>
                    </span>
                  )}
                  <ChevronRight size={14} className="codex-chev" aria-hidden="true" />
                </span>
              </div>
            );
          })}
        </Fragment>
      ))}
    </div>
  );
}
export const ScenarioResults = memo(ScenarioResultsInner);
