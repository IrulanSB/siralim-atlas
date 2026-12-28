/* The Codex detail sheet: one shared drawer that renders a structured archive entry
   for any category, with a compact identity strip, lean default sections, grouped
   sources and cross-links between entries.
   Deep-linked via `entryTab` + `entry` URL params; browser Back closes the sheet. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, ArrowUpRight, BookOpen, Calculator, Check, ChevronLeft, ChevronRight, Copy, Crown, ExternalLink,
  Gem, Info, MapPin, Medal, ScrollText, SearchX, Sparkles, Star, X,
} from 'lucide-react';
import { CodexGameIcon } from './CodexBits';
import { SourceList } from '../../components/SourceCard';
import { CreatureSprite } from '../../components/ui';
import { getClaims, useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import { classColor, formatNumber } from '../../lib/format';
import { formatSourceRegistry, neutralizeWording } from '../../lib/sourceLabels';
import {
  codexCategoryHref, glossaryCategoryLabel, glossaryRelated, glossarySourceTone, matchGlossaryEntries,
  resolveGlossaryEntry, type GlossaryEntry,
} from '../../data/glossary';
import type {
  AppData, ArtifactMod, CardSet, Creature, DataIndexes, GemProp, Material, Perk, Relic, ScenarioDef, SourceClaim,
  Spec, Spell, Trait,
} from '../../lib/types';
import {
  CodexBuildNote, CodexClassBadge, CodexSourceChip, DetailLabel, Disclosure, MechanicsSourceSection,
  MetaCell, PerkBadges, PrimarySourceSection, RelatedTerms, SlotTags, SourceGroups, TagGroups, TextConfidence,
  renderCodexStatusText,
} from './CodexBits';
import {
  artifactGroupLabel, artifactModGroup, artifactSlotLabel, classStatAverages, hashHue, isDuplicateEffectText,
  normalizeCodexClaims, orderedSpecPerks, perkFullCost, perkRankLabel, specStamp, tierLabel, traitOwnerInfo,
  type DetailRef,
} from './codexUtils';
import {
  MATERIAL_ACQUISITION_LABELS, SCENARIO_POLICY_NOTES, SCENARIO_POLICY_TONES, SCENARIO_CATEGORY_TONES,
  isScenarioSimulatable, materialAcquisition, materialSourceTone, pickSimulateBuildId,
  scenarioCategoryLabel, scenarioConfidenceLabel, scenarioSourceTone, simulateScenarioHref,
  sourceLabelForTone, statsPolicyLabel, summarizeScenarioEnemy,
} from './codexCollections';
import { entryShareUrl } from './codexUrl';
import { gemPropertyDescription } from '../../data/propertyDescriptions';
import { referenceEntryById, type ReferenceEntry, type ReferenceRelated } from '../../lib/referenceEntries';
import { resolveClaimEvidenceUrl } from '../../lib/wikiLinks';
import type { FormulaEntry } from '../../data/formulas';
import {
  formulaByDetailId, formulaEntryId, formulaGroupFor, formulaReferenceKindLabel, formulaReferenceLink,
} from '../../lib/formulaCodex';
import { formulaHonestyChipClass } from './CodexFormulas';

type FollowFn = (ref: DetailRef) => void;

interface ResolvedDetail {
  title: string;
  subtitle: string;
  copyText: string;
  identity: ReactNode;
  body: ReactNode;
  primaryAction?: { label: string; onClick: () => void };
}

interface CodexDetailProps {
  detail: DetailRef | null;
  historyLength: number;
  favorited: boolean;
  canPrev: boolean;
  canNext: boolean;
  positionLabel: string | null;
  onClose: () => void;
  onBack: () => void;
  onPrev: () => void;
  onNext: () => void;
  onFollow: (ref: DetailRef) => void;
  onToggleFavorite: (ref: DetailRef) => void;
}

function codexBuildLabel(data: AppData): string {
  const entries = formatSourceRegistry(data.meta.sourceRegistry ?? data.rules.sourceRegistry ?? []);
  const game = entries.find((entry) => entry.tone === 'game');
  if (game?.label) return game.label;
  return data.meta.steamBuildId
    ? `Installed 2.0 game files — build ${data.meta.steamBuildId}`
    : 'Installed 2.0 game files';
}

function identityItems(items: Array<{ key: string; label: string; value: ReactNode } | null | undefined | false>): ReactNode {
  return items.filter(Boolean).map((item) => {
    const entry = item as { key: string; label: string; value: ReactNode };
    return (
      <span className="codex-ident-item" key={entry.key}>
        <span className="codex-ident-k">{entry.label}</span>
        <span className="codex-ident-v">{entry.value}</span>
      </span>
    );
  });
}

export function CodexDetail({
  detail, historyLength, favorited, canPrev, canNext, positionLabel,
  onClose, onBack, onPrev, onNext, onFollow, onToggleFavorite,
}: CodexDetailProps) {
  const { data, index } = useAppData();
  const { builds } = useBuilds();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  const resolved = detail ? resolveDetail(detail, data, index, onFollow) : null;

  useEffect(() => {
    setCopied(false);
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [detail?.tab, detail?.id]);

  /* Following a cross-link (e.g., specialization -> perk) reuses the same rail; start at the top. */
  useLayoutEffect(() => {
    const body = document.querySelector<HTMLElement>('.codex-rail .codex-drawer-body');
    if (body) body.scrollTop = 0;
  }, [detail?.tab, detail?.id]);

  useEffect(() => () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
  }, []);

  const handleCopy = () => {
    if (!detail) return;
    const text = entryShareUrl(window.location.href, detail);
    void copyToClipboard(text).then((ok) => {
      if (!ok) return;
      setCopied(true);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1800);
    });
  };

  const handleFavorite = () => {
    if (detail) onToggleFavorite(detail);
  };

  const scenarioDef = detail?.tab === 'scenarios' ? index.scenarioById.get(detail.id) : undefined;
  const scenarioSimulatable = scenarioDef ? isScenarioSimulatable(scenarioDef) : false;
  const simulateHref = scenarioDef && scenarioSimulatable
    ? simulateScenarioHref(pickSimulateBuildId(builds), scenarioDef.id)
    : null;
  const simulateDisabledReason = scenarioDef && !scenarioSimulatable
    ? 'Profile-only or no waves \u2014 not simulatable'
    : 'Create a build first to simulate';

  if (!detail) {
    return (
      <section className="codex-drawer codex-rail is-empty" role="region" aria-label="Entry details">
        <div className="codex-drawer-body codex-rail-placeholder">
          <span className="codex-rail-placeholder-icon" aria-hidden="true"><BookOpen size={20} /></span>
          <h2>Select an entry</h2>
          <p>Choose a row or card on the left to read its full entry, sources and related links here. Every entry has a shareable deep link.</p>
        </div>
      </section>
    );
  }

  if (!resolved) {
    return (
      <section className="codex-drawer codex-rail is-missing" role="region" aria-label="Entry not found">
        <header className="modal-head codex-drawer-head">
          <div className="modal-title-wrap">
            <span className="obs-kicker codex-drawer-kicker">Entry not found</span>
            <h2 id="codex-rail-title" className="modal-title">This entry isn&rsquo;t in the snapshot</h2>
            <div className="codex-drawer-ident">
              <span className="codex-ident-item">
                <span className="codex-ident-k">Entry id</span>
                <span className="codex-ident-v"><code>{detail.id}</code></span>
              </span>
              <span className="codex-ident-item">
                <span className="codex-ident-k">Category</span>
                <span className="codex-ident-v">{detail.tab}</span>
              </span>
            </div>
          </div>
          <button
            type="button"
            className="icon-btn codex-drawer-x"
            onClick={onClose}
            aria-label="Clear selection"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="codex-drawer-body codex-rail-placeholder">
          <span className="codex-rail-placeholder-icon" aria-hidden="true"><SearchX size={20} /></span>
          <h3>No entry matches this ID</h3>
          <p>
            The committed 2.0 snapshot does not contain <code>{detail.id}</code>. The link may be mistyped,
            or the entry may not exist in the loaded data.
          </p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            <X size={13} aria-hidden="true" /> Clear selection
          </button>
        </div>
      </section>
    );
  }

  return (
    <section
      className="codex-drawer codex-rail"
      role="region"
      aria-label={`Entry details: ${resolved.title}`}
      data-entry-tab={detail.tab}
      data-entry-id={detail.id}
    >
      <header className="modal-head codex-drawer-head">
        <div className="modal-title-wrap">
          <span className="obs-kicker codex-drawer-kicker">{resolved.subtitle}</span>
          <h2 id="codex-rail-title" className="modal-title">{resolved.title}</h2>
          <div className="codex-drawer-ident">{resolved.identity}</div>
        </div>
        <button
          type="button"
          className="icon-btn codex-drawer-x"
          onClick={onClose}
          aria-label="Close entry"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </header>
      <div key={`${detail.tab}:${detail.id}`} className="modal-body codex-drawer-body">
        {resolved.body}
      </div>
      <footer className="modal-foot codex-drawer-foot">
        <div className="codex-modal-foot">
          <div className="codex-modal-foot-left">
            {historyLength > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
                <ArrowLeft size={14} aria-hidden="true" /> Previous entry
              </button>
            )}
            <div className="codex-pager" role="group" aria-label="Browse entries in this list">
              <button
                type="button"
                className="btn btn-ghost btn-sm codex-pager-btn"
                onClick={onPrev}
                disabled={!canPrev}
                aria-label="Previous entry"
              >
                <ChevronLeft size={15} aria-hidden="true" />
              </button>
              {positionLabel && <span className="codex-pager-pos">{positionLabel}</span>}
              <button
                type="button"
                className="btn btn-ghost btn-sm codex-pager-btn"
                onClick={onNext}
                disabled={!canNext}
                aria-label="Next entry"
              >
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="codex-modal-foot-right">
            {scenarioDef && (simulateHref ? (
              <Link
                to={simulateHref}
                className="btn btn-gold btn-sm codex-simulate-btn"
                onClick={onClose}
              >
                Simulate <span aria-hidden="true">&rarr;</span>
              </Link>
            ) : (
              <span
                className="btn btn-sm codex-simulate-btn is-disabled"
                aria-disabled="true"
                aria-label={`Simulate \u2014 ${simulateDisabledReason}`}
              >
                Simulate <span aria-hidden="true">&rarr;</span>
              </span>
            ))}
            {resolved.primaryAction && (
              <button
                type="button"
                className="btn btn-primary btn-sm codex-primary-action"
                onClick={resolved.primaryAction.onClick}
              >
                {resolved.primaryAction.label} <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              className={`btn btn-sm ${favorited ? 'btn-gold' : 'btn-secondary'}`}
              onClick={handleFavorite}
              aria-pressed={favorited}
            >
              <Star size={14} fill={favorited ? 'currentColor' : 'none'} aria-hidden="true" />
              {favorited ? 'Favorited' : 'Favorite'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleCopy}
            >
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              {copied ? 'Link copied' : 'Copy link'}
            </button>
          </div>
        </div>
      </footer>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Resolution                                                           */
/* ------------------------------------------------------------------ */

function resolveDetail(ref: DetailRef, data: AppData, index: DataIndexes, onFollow: FollowFn): ResolvedDetail | null {
  const buildLabel = codexBuildLabel(data);
  switch (ref.tab) {
    case 'creatures': {
      const item = index.creatureById.get(ref.id);
      return item ? buildCreature(item, data, index, onFollow, buildLabel) : null;
    }
    case 'traits': {
      const item = index.traitById.get(ref.id);
      return item ? buildTrait(item, data, index, onFollow, buildLabel) : null;
    }
    case 'spells': {
      const item = index.spellById.get(ref.id);
      return item ? buildSpell(item, buildLabel, onFollow) : null;
    }
    case 'artifacts': {
      const item = index.artModById.get(ref.id);
      return item ? buildArtifact(item, data, buildLabel, onFollow) : null;
    }
    case 'gems': {
      const item = index.gemPropById.get(ref.id);
      return item ? buildGem(item, buildLabel, onFollow) : null;
    }
    case 'relics': {
      const item = index.relicById.get(ref.id);
      return item ? buildRelic(item, data, buildLabel, onFollow) : null;
    }
    case 'specs': {
      const item = index.specById.get(ref.id);
      return item ? buildSpec(item, index, onFollow, buildLabel) : null;
    }
    case 'perks': {
      const item = index.perkById.get(ref.id);
      return item ? buildPerk(item, buildLabel, onFollow) : null;
    }
    case 'cards': {
      const item = index.cardById.get(ref.id);
      return item ? buildCardSet(item, buildLabel, onFollow) : null;
    }
    case 'ingredients': {
      const item = index.materialById.get(ref.id);
      return item ? buildIngredient(item, data, index, onFollow, buildLabel) : null;
    }
    case 'scenarios': {
      const item = index.scenarioById.get(ref.id);
      return item ? buildScenario(item, index, onFollow, buildLabel) : null;
    }
    case 'terms': {
      const entry = resolveGlossaryEntry(ref.id);
      return entry ? buildTerm(entry, onFollow) : null;
    }
    case 'reference': {
      const entry = referenceEntryById(data.reference, ref.id);
      return entry ? buildReference(entry, data, index, onFollow) : null;
    }
    case 'formulas': {
      const entry = formulaByDetailId(ref.id);
      return entry ? buildFormula(entry, data, index, onFollow) : null;
    }
  }
}

/** Unique glossary terms referenced by auto-detectable keywords in the text(s). */
function termsFor(...texts: Array<string | null | undefined>): GlossaryEntry[] {
  const combined = texts.filter((text): text is string => typeof text === 'string' && text.length > 0).join(' ');
  if (!combined) return [];
  return matchGlossaryEntries(combined, 8);
}

function normName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.top = '-1000px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = typeof document.execCommand === 'function' ? document.execCommand('copy') : false;
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ */
/* Creatures                                                            */
/* ------------------------------------------------------------------ */

const STAT_CELLS: ReadonlyArray<{ key: 'health' | 'attack' | 'intelligence' | 'defense' | 'speed'; label: string }> = [
  { key: 'health', label: 'Health' },
  { key: 'attack', label: 'Attack' },
  { key: 'intelligence', label: 'Intelligence' },
  { key: 'defense', label: 'Defense' },
  { key: 'speed', label: 'Speed' },
];

let averagesCache: { key: Creature[]; value: ReturnType<typeof classStatAverages> } | null = null;

function getClassAverages(data: AppData): ReturnType<typeof classStatAverages> {
  if (!averagesCache || averagesCache.key !== data.creatures) {
    averagesCache = { key: data.creatures, value: classStatAverages(data.creatures) };
  }
  return averagesCache.value;
}

/** Bars are normalised against the class average (average sits at the 50% mark), not against the creature's own max. */
function StatGrid({
  stats, averages, accent, averageLabel,
}: {
  stats: NonNullable<Creature['baseStats']>;
  averages: ReturnType<typeof classStatAverages>['overall'];
  accent: string;
  averageLabel: string;
}) {
  const cells = [...STAT_CELLS, { key: 'total' as const, label: 'Total' }];
  return (
    <div className="codex-stats">
      {cells.map((cell) => {
        const value = stats[cell.key];
        const avg = averages ? averages[cell.key] : null;
        const pct = avg && avg > 0 ? Math.round(((value - avg) / avg) * 100) : null;
        const width = avg && avg > 0
          ? Math.max(4, Math.min(100, Math.round((value / (avg * 2)) * 100)))
          : 50;
        const isTotal = cell.key === 'total';
        return (
          <div className={`codex-stat${isTotal ? ' codex-stat-total' : ''}`} key={cell.key}>
            <span className="codex-stat-label">
              {!isTotal && (
                <CodexGameIcon kind="stat" id={cell.key} size={14} label={cell.label} className="codex-stat-icon" />
              )}
              {cell.label}
            </span>
            <span className="codex-stat-value">{formatNumber(value)}</span>
            <span
              className="codex-stat-bar"
              aria-hidden="true"
            >
              {avg != null && <i className="codex-stat-avgmark" />}
              <span
                style={{
                  width: `${width}%`,
                  background: isTotal ? 'var(--gold)' : accent,
                }}
              />
            </span>
            <span className="codex-stat-compare">
              {avg != null && pct != null
                ? `${averageLabel} ${formatNumber(Math.round(avg))} · ${pct >= 0 ? '+' : ''}${pct}%`
                : 'No comparison'}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function buildCreature(c: Creature, data: AppData, index: DataIndexes, onFollow: FollowFn, buildLabel: string): ResolvedDetail {
  const trait = index.traitById.get(c.traitId) ?? data.traits.find((item) => item.name === c.traitName);
  const claims = getClaims(c);
  const hasStats = !!c.hasStats && !!c.baseStats;
  const stats = hasStats && c.baseStats ? c.baseStats : null;
  const material = c.materialId ? index.materialById.get(c.materialId) : undefined;
  const averages = getClassAverages(data);
  const classAvg = (c.klass && averages.byClass[c.klass]) || averages.overall;
  const averageLabel = c.klass && averages.byClass[c.klass] ? `${c.klass} avg` : 'Archive avg';

  const identity = identityItems([
    { key: 'family', label: 'Family', value: c.family ? `${c.family} family` : 'Not documented' },
    c.realmDepth != null
      ? { key: 'depth', label: 'Realm depth', value: `RD ${c.realmDepth}` }
      : null,
    {
      key: 'material',
      label: 'Trait material',
      value: material ? (
        <button
          type="button"
          className="codex-inline-link codex-material-link"
          onClick={() => onFollow({ tab: 'ingredients', id: material.id })}
        >
          <CodexGameIcon kind="material" id={material.id} size={16} label={material.name} />
          {material.name}
        </button>
      ) : (
        <span className="codex-material-link">
          {c.materialName ? (
            <CodexGameIcon kind="material" id={c.materialId || c.materialName} size={16} label={c.materialName} />
          ) : null}
          <span>{c.materialName || 'No material recorded'}</span>
        </span>
      ),
    },
  ]);

  const body = (
    <div className="codex-detail">
      <div className="codex-detail-hero">
        <CreatureSprite name={c.name} sprite={c.sprite} klass={c.klass} size="xl" className="codex-detail-sprite" />
        <div className="codex-detail-hero-main">
          <div className="codex-badges">
            {c.klass ? <CodexClassBadge klass={c.klass} /> : <span className="mini-tag">Class not documented</span>}
            {c.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
            {!stats && <span className="mini-tag mini-warn">No stats documented</span>}
          </div>
        </div>
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Base stats</DetailLabel>
        {stats ? (
          <>
            <StatGrid stats={stats} averages={classAvg} accent={c.klass ? classColor(c.klass) : 'var(--gold)'} averageLabel={averageLabel} />
            <p className="codex-stat-note">Bars compare against the {averageLabel.replace(/ avg$/, '')} average, shown at the 50% mark.</p>
          </>
        ) : (
          <p className="codex-nostat">
            <Info size={15} aria-hidden="true" />
            Base stats are not documented for this creature in the 2.0 snapshot.
          </p>
        )}
      </section>

      <section className="codex-detail-section">
        <DetailLabel icon={<Sparkles size={14} aria-hidden="true" />}>Innate trait</DetailLabel>
        {trait ? (
          <div className="codex-traitbox">
            <div className="codex-traitbox-head">
              <span className="codex-traitbox-name">{trait.name}</span>
              <span className="codex-badges">
                {trait.class ? <CodexClassBadge klass={trait.class} /> : <span className="mini-tag">Any class</span>}
                {trait.doesNotStack && <span className="mini-tag mini-red">No-stack</span>}
              </span>
            </div>
            <p className="codex-reading is-tight">{renderCodexStatusText(trait.text)}</p>
            <div className="codex-traitbox-foot">
              <TextConfidence value={trait.textConfidence} />
              <button
                type="button"
                className="btn btn-gold btn-sm"
                onClick={() => onFollow({ tab: 'traits', id: trait.id })}
              >
                Open trait entry <ArrowUpRight size={13} aria-hidden="true" />
              </button>
            </div>
          </div>
        ) : (
          <div className="codex-traitbox">
            <div className="codex-traitbox-head">
              <span className="codex-traitbox-name">{c.traitName || 'Innate trait not documented'}</span>
            </div>
            <p className="codex-traitbox-note">
              {c.traitName
                ? 'The full trait text is not documented in this snapshot.'
                : 'No innate trait is documented for this creature.'}
            </p>
          </div>
        )}
      </section>

      {c.masteryTrait && (
        <section className="codex-detail-section">
          <DetailLabel icon={<Sparkles size={14} aria-hidden="true" />}>Mastery trait</DetailLabel>
          <p className="codex-mastery">{renderCodexStatusText(c.masteryTrait)}</p>
        </section>
      )}

      <section className="codex-detail-section codex-usage-section">
        <DetailLabel>Usage</DetailLabel>
        <p className="codex-reading is-tight">
          Innate trait of {c.name}.{' '}
          {trait && trait.slots.length > 0
            ? 'The trait can also be used through the slots below.'
            : 'No additional trait slots are documented for this entry.'}
        </p>
        {trait && trait.slots.length > 0 && <SlotTags slots={trait.slots} long />}
      </section>

      <SourceGroups claims={claims} buildLabel={buildLabel} />
    </div>
  );
  return {
    title: c.name,
    subtitle: 'Creature',
    copyText: c.name,
    identity,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Traits                                                               */
/* ------------------------------------------------------------------ */

function traitHasTags(tags: Record<string, string[]> | null | undefined): boolean {
  if (!tags) return false;
  return ['triggers', 'verbs', 'targets', 'conditions', 'qualifiers', 'statusInteractions', 'markers']
    .some((key) => (tags[key] ?? []).length > 0);
}

function buildTrait(t: Trait, data: AppData, index: DataIndexes, onFollow: FollowFn, buildLabel: string): ResolvedDetail {
  const owner = traitOwnerInfo(t.creature, (name) => index.creatureByName.has(normName(name)));
  const ownerCreature = t.creature ? index.creatureByName.get(normName(t.creature)) : undefined;
  const material = (t.materialId ? index.materialById.get(t.materialId) : undefined)
    ?? (t.materialName ? data.materials.find((m) => m.name === t.materialName) : undefined);
  const normalized = normalizeCodexClaims(getClaims(t));
  const { primary, mechanics } = splitSourcesNormalized(normalized.claims);
  const hasTags = traitHasTags(t.tags);
  const moreMeta = [
    hasTags ? 'Mechanics tags' : null,
    mechanics.length > 0 ? `${mechanics.length} generic method${mechanics.length === 1 ? '' : 's'}` : null,
    normalized.hasGameEvidence ? 'Build info' : null,
  ].filter(Boolean).join(' · ');
  const hasMore = hasTags || mechanics.length > 0 || (normalized.hasGameEvidence && !!buildLabel);

  const identity = identityItems([
    {
      key: 'owner',
      label: 'Owner',
      value: (
        <span className="codex-meta-owner">
          <span>{owner.label}</span>
          {ownerCreature && (
            <button
              type="button"
              className="codex-inline-link"
              onClick={() => onFollow({ tab: 'creatures', id: ownerCreature.id })}
              aria-label={`Open creature ${ownerCreature.name}`}
            >
              Open creature
            </button>
          )}
        </span>
      ),
    },
    { key: 'family', label: 'Family', value: t.family ? `${t.family} family` : 'Not documented' },
    {
      key: 'material',
      label: 'Trait material',
      value: material ? (
        <button
          type="button"
          className="codex-inline-link codex-material-link"
          onClick={() => onFollow({ tab: 'ingredients', id: material.id })}
        >
          <CodexGameIcon kind="material" id={material.id} size={16} label={material.name} />
          {material.name}
        </button>
      ) : (
        <span className="codex-material-link">
          {t.materialName ? (
            <CodexGameIcon kind="material" id={t.materialId || t.materialName} size={16} label={t.materialName} />
          ) : null}
          <span>{t.materialName || 'No material recorded'}</span>
        </span>
      ),
    },
  ]);

  const body = (
    <div className="codex-detail">
      <div className="codex-badges codex-badges-lead">
        {t.class ? <CodexClassBadge klass={t.class} /> : <span className="mini-tag">Any class</span>}
        {t.doesNotStack && <span className="mini-tag mini-red">No-stack</span>}
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Effect</DetailLabel>
        <p className="codex-reading">{renderCodexStatusText(t.text)}</p>
        <TextConfidence value={t.textConfidence} />
      </section>

      <RelatedTerms entries={termsFor(t.text)} onOpen={onFollow} limit={6} />

      <section className="codex-detail-section">
        <DetailLabel>Available as</DetailLabel>
        {t.slots.length > 0 ? (
          <SlotTags slots={t.slots} long />
        ) : (
          <p className="codex-note">
            <Info size={14} aria-hidden="true" />
            <span>Slot availability is not documented for this trait.</span>
          </p>
        )}
      </section>

      <PrimarySourceSection claims={primary} mechanicsCount={mechanics.length} mechanicsCollapsed />

      {hasMore ? (
        <Disclosure className="codex-more-details" title="More details" meta={moreMeta}>
          <div className="codex-more-body">
            {hasTags && <TagGroups tags={t.tags} />}
            <MechanicsSourceSection claims={mechanics} />
            {normalized.hasGameEvidence && buildLabel ? <CodexBuildNote label={buildLabel} /> : null}
          </div>
        </Disclosure>
      ) : null}
    </div>
  );
  return {
    title: t.name,
    subtitle: 'Trait',
    copyText: t.name,
    identity,
    body,
    primaryAction: ownerCreature
      ? { label: 'Open creature', onClick: () => onFollow({ tab: 'creatures', id: ownerCreature.id }) }
      : undefined,
  };
}

function splitSourcesNormalized(claims: SourceClaim[]): { primary: SourceClaim[]; mechanics: SourceClaim[] } {
  const mechanics: SourceClaim[] = [];
  const primary: SourceClaim[] = [];
  for (const claim of claims) {
    if (['fusion', 'nether', 'traitSlot', 'anointment', 'slot'].includes(claim.kind)) mechanics.push(claim);
    else primary.push(claim);
  }
  return { primary, mechanics };
}

/* ------------------------------------------------------------------ */
/* Spells                                                               */
/* ------------------------------------------------------------------ */

function buildSpell(s: Spell, buildLabel: string, onFollow: FollowFn): ResolvedDetail {
  const identity = identityItems([
    { key: 'class', label: 'Class', value: s.klass || 'Not documented' },
    { key: 'charges', label: 'Charges', value: s.charges != null ? formatNumber(s.charges) : 'Not documented' },
  ]);
  const body = (
    <div className="codex-detail">
      <div className="codex-badges codex-badges-lead">
        {s.klass ? <CodexClassBadge klass={s.klass} /> : <span className="mini-tag">Class not documented</span>}
        {s.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
        <span className={`codex-charges${s.charges == null ? ' is-unknown' : ''}`}>
          {s.charges != null ? `${formatNumber(s.charges)} charges` : 'Charges: Not documented'}
        </span>
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Effect</DetailLabel>
        <p className="codex-reading">{renderCodexStatusText(s.text)}</p>
        <TextConfidence value={s.textConfidence} />
      </section>

      <RelatedTerms entries={termsFor(s.text)} onOpen={onFollow} />

      <TagGroups tags={s.tags} />
      <SourceGroups claims={getClaims(s)} buildLabel={buildLabel} />
    </div>
  );
  return {
    title: s.name,
    subtitle: 'Spell',
    copyText: s.name,
    identity,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Artifact properties                                                 */
/* ------------------------------------------------------------------ */

function buildArtifact(m: ArtifactMod, data: AppData, buildLabel: string, onFollow: FollowFn): ResolvedDetail {
  const group = artifactModGroup(m);
  const groupLabel = artifactGroupLabel(group);
  const slotLabel = artifactSlotLabel(m);
  const rules = data.rules;
  const slotRule = rules.artifactSlots.find((slot) => slot.type === m.slotType);
  const tone = group === 'stat' ? 'mini-gold' : group === 'trick' ? 'mini-violet' : 'mini-blue';
  const slotExplanation = group === 'slot'
    ? (m.slotType === 'trait'
      ? `${slotLabel} · unlocks at Artifact tier ${slotRule?.tier ?? 15}. ${rules.traitRules.materialUse} ${rules.artifactRules.unsocketing}`
      : `${slotLabel} · unlocks at Artifact tier ${slotRule?.tier ?? 50}. ${rules.artifactRules.artifactSpellSlot} ${rules.artifactRules.unsocketing}`)
    : null;

  const identity = identityItems([
    { key: 'group', label: 'Type', value: <span className={`mini-tag ${tone}`}>{groupLabel}</span> },
    { key: 'slot', label: 'Slot', value: slotLabel },
    m.materialName
      ? { key: 'material', label: 'Material', value: m.materialName }
      : null,
  ]);

  const body = (
    <div className="codex-detail">
      <section className="codex-detail-section">
        <DetailLabel>Effect</DetailLabel>
        <p className="codex-reading">{renderCodexStatusText(m.text)}</p>
      </section>

      {m.stats.length > 0 && (
        <section className="codex-detail-section">
          <DetailLabel>Stats</DetailLabel>
          <div className="codex-tag-values">
            {m.stats.map((stat) => (
              <span className="codex-tag codex-stat-tag" key={stat}>
                <CodexGameIcon kind="stat" id={stat} size={14} label={stat} />
                {stat}
              </span>
            ))}
          </div>
        </section>
      )}

      {slotExplanation && (
        <section className="codex-detail-section">
          <DetailLabel>Artifact slot rules</DetailLabel>
          <p className="codex-note">
            <Info size={14} aria-hidden="true" />
            <span>{slotExplanation}</span>
          </p>
          <div className="codex-detail-links">
            <Link to="/codex?tab=data" className="btn btn-secondary btn-sm">
              Artifact rules on Data <ArrowUpRight size={13} aria-hidden="true" />
            </Link>
          </div>
        </section>
      )}

      <RelatedTerms entries={termsFor(m.text, m.materialName)} onOpen={onFollow} limit={6} />

      <SourceGroups claims={getClaims(m)} buildLabel={buildLabel} />
    </div>
  );
  return {
    title: m.name,
    subtitle: 'Artifact property',
    copyText: m.name,
    identity,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Gem properties                                                       */
/* ------------------------------------------------------------------ */

function buildGem(g: GemProp, buildLabel: string, onFollow: FollowFn): ResolvedDetail {
  const hue = hashHue(g.materialName || g.name);
  const effect = gemPropertyDescription(g);
  const rollDiffers = !isDuplicateEffectText(effect.text, g.text)
    && g.text.trim().length > 0
    && g.text.trim().toLowerCase() !== g.name.trim().toLowerCase();
  const identity = identityItems([
    { key: 'material', label: 'Jewel material', value: g.materialName || 'Not documented' },
    { key: 'god', label: 'God', value: g.god || 'Not documented' },
    rollDiffers ? { key: 'roll', label: 'Base roll text', value: g.text } : null,
    { key: 'effectSource', label: 'Effect source', value: <CodexSourceChip label={effect.source} tone={effect.source === 'Game' ? 'game' : 'unknown'} /> },
  ]);
  const body = (
    <div className="codex-detail" style={{ '--gem-hue': hue } as CSSProperties}>
      <section className="codex-detail-section">
        <DetailLabel icon={<Gem size={14} aria-hidden="true" />}>Effect</DetailLabel>
        <p className="codex-reading">{renderCodexStatusText(effect.text)}</p>
        {effect.known ? (
          <p className="codex-note">
            <Info size={14} aria-hidden="true" />
            <span>
              Game effect text (verbatim from the installed 2.0 game strings). Property rolls scale with Spell Gem tier.
            </span>
          </p>
        ) : (
          <p className="codex-note is-warn">
            <Info size={14} aria-hidden="true" />
            <span>No effect description is documented for this property in the captured game text. Source: Unknown.</span>
          </p>
        )}
      </section>

      <RelatedTerms entries={termsFor(effect.text)} onOpen={onFollow} limit={6} />

      <SourceGroups claims={getClaims(g)} buildLabel={buildLabel} />
    </div>
  );
  return {
    title: g.name,
    subtitle: 'Gem property',
    copyText: g.name,
    identity,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Relics                                                               */
/* ------------------------------------------------------------------ */

function buildRelic(r: Relic, data: AppData, buildLabel: string, onFollow: FollowFn): ResolvedDetail {
  const rules = data.rules.relicRules;
  const rankRange = r.ranks.length > 0 ? ` · ranks ${r.ranks[0].rank}–${r.ranks[r.ranks.length - 1].rank}` : '';
  const identity = identityItems([
    { key: 'bonus', label: 'Stat bonus', value: `${r.statBonus || 'No bonus recorded'} bonus` },
    { key: 'scale', label: 'Scaling', value: `+${formatNumber(rules.statBonusPerRankPct)}% per rank` },
    { key: 'ranks', label: 'Rank effects', value: `${r.ranks.length}${rankRange}` },
  ]);
  const body = (
    <div className="codex-detail">
      <div className="codex-relic-hero">
        <span className="codex-relic-hero-icon" aria-hidden="true">
          <CodexGameIcon kind="relic" id={r.id} size={46} animate="hover" label={r.name} />
        </span>
        <div className="codex-relic-hero-main">
          {r.title && <p className="codex-relic-fulltitle">{r.title}</p>}
        </div>
      </div>

      <section className="codex-detail-section">
        <DetailLabel icon={<Crown size={14} aria-hidden="true" />}>Rank effects</DetailLabel>
        {r.ranks.length > 0 ? (
          <ol className="codex-ranks">
            {r.ranks.map((rank) => (
              <li className="codex-rank" key={rank.rank}>
                <span className="codex-rank-medallion" aria-hidden="true"><i>Rank</i><b>{rank.rank}</b></span>
                <p className="codex-rank-text"><span className="sr-only">Rank {rank.rank}: </span>{renderCodexStatusText(rank.text)}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="codex-note">
            <Info size={14} aria-hidden="true" />
            <span>Rank effects are not documented for this relic in this snapshot.</span>
          </p>
        )}
      </section>

      <RelatedTerms
        entries={termsFor(r.title, r.statBonus, ...r.ranks.map((rank) => rank.text))}
        onOpen={onFollow}
      />

      <Disclosure
        className="codex-relic-rules"
        title="Reliquary rules"
        meta="Unlock · rank upgrades · attunement · Piety"
      >
        <div className="codex-rules-note">
          <ul>
            <li><strong>Unlock.</strong> {rules.unlockProject} Unlocking a Relic costs {formatNumber(rules.unlockCostPiety)} Piety at the Reliquary.</li>
            <li><strong>Rank upgrades.</strong> {rules.upgradeCostFormula}. {rules.upgradeNote}</li>
            <li><strong>Attunement.</strong> {rules.attunement}</li>
            <li><strong>Piety.</strong> {rules.pietySources}</li>
          </ul>
        </div>
      </Disclosure>

      <SourceGroups claims={getClaims(r)} buildLabel={buildLabel} />
    </div>
  );
  return {
    title: r.name,
    subtitle: `Relic · ${r.god || 'God not documented'}`,
    copyText: r.name,
    identity,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Specializations                                                      */
/* ------------------------------------------------------------------ */

function buildSpec(spec: Spec, index: DataIndexes, onFollow: FollowFn, buildLabel: string): ResolvedDetail {
  const perks = orderedSpecPerks(spec, index);
  const identity = identityItems([
    { key: 'code', label: 'Spec code', value: specStamp(spec) },
    { key: 'perks', label: 'Perks in tree', value: formatNumber(perks.length) },
    { key: 'starter', label: 'Starter', value: spec.starterAllowed ? 'Eligible' : 'Not eligible' },
  ]);
  const body = (
    <div className="codex-detail">
      <div className="codex-spec-hero">
        <span className="codex-spec-stamp is-large has-icon" aria-hidden="true">
          <CodexGameIcon kind="spec" id={spec.id} size={48} animate="hover" label={spec.name} />
        </span>
        <div className="codex-spec-hero-main">
          <div className="codex-badges">
            {spec.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
            {spec.isChallenge && <span className="mini-tag mini-red">Challenge</span>}
            {spec.starterAllowed
              ? <span className="mini-tag mini-green">Starter-eligible</span>
              : <span className="mini-tag">Not starter-eligible</span>}
            <span className="mini-tag codex-spec-code">{specStamp(spec)}</span>
          </div>
        </div>
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Description</DetailLabel>
        <p className="codex-reading">{renderCodexStatusText(spec.description)}</p>
      </section>

      {spec.unlockText && (
        <p className="codex-note">
          <ScrollText size={14} aria-hidden="true" />
          <span>{renderCodexStatusText(spec.unlockText)}</span>
        </p>
      )}

      <SourceGroups claims={getClaims(spec)} buildLabel={buildLabel} />

      {perks.length > 0 ? (
        <Disclosure
          className="codex-spec-perks"
          title={`${formatNumber(perks.length)} ${perks.length === 1 ? 'perk' : 'perks'} in this tree`}
          meta="Expand perk tree"
        >
          <div className="codex-perk-list">
            {perks.map((perk) => (
              <article className="codex-perk-item" key={perk.id}>
                <div className="codex-perk-item-head">
                  <h4 className="codex-perk-item-name">{perk.name}</h4>
                  <span className="mini-tag codex-cost">{perkRankLabel(perk)}</span>
                  <PerkBadges perk={perk} />
                  <button
                    type="button"
                    className="codex-follow-btn"
                    onClick={() => onFollow({ tab: 'perks', id: perk.id })}
                    aria-label={`Open perk ${perk.name}`}
                  >
                    Details <ArrowUpRight size={12} aria-hidden="true" />
                  </button>
                </div>
                <p className="codex-perk-item-text">{renderCodexStatusText(perk.text)}</p>
              </article>
            ))}
          </div>
        </Disclosure>
      ) : (
        <p className="codex-note">
          <Info size={14} aria-hidden="true" />
          <span>No perks are documented for this specialization.</span>
        </p>
      )}
    </div>
  );
  return {
    title: spec.name,
    subtitle: 'Specialization',
    copyText: spec.name,
    identity,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Perks                                                                */
/* ------------------------------------------------------------------ */

function buildPerk(p: Perk, buildLabel: string, onFollow: FollowFn): ResolvedDetail {
  const identity = identityItems([
    { key: 'spec', label: 'Specialization', value: p.specName },
    { key: 'ranks', label: 'Ranks', value: formatNumber(p.ranks) },
    { key: 'cost', label: 'Cost per rank', value: formatNumber(p.costPerRank) },
    { key: 'full', label: 'Full cost', value: formatNumber(perkFullCost(p)) },
  ]);
  const body = (
    <div className="codex-detail">
      <div className="codex-badges codex-badges-lead">
        <PerkBadges perk={p} verbose />
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Effect</DetailLabel>
        <p className="codex-reading">{renderCodexStatusText(p.text)}</p>
        <TextConfidence value={p.textConfidence} />
      </section>

      {p.anointmentExcludedBy2_0 && (
        <p className="codex-note is-warn">
          <Info size={14} aria-hidden="true" />
          <span>
            2.0 excludes this perk from Anointments. It remains in the {p.specName} perk tree but is not
            Anointment-eligible under the 2.0 ruleset.
          </span>
        </p>
      )}

      <RelatedTerms entries={termsFor(p.text)} onOpen={onFollow} limit={6} />

      <TagGroups tags={p.tags} />
      <SourceGroups claims={getClaims(p)} buildLabel={buildLabel} />
    </div>
  );
  return {
    title: p.name,
    subtitle: `Perk · ${p.specName} specialization`,
    copyText: p.name,
    identity,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Card sets                                                            */
/* ------------------------------------------------------------------ */

function buildCardSet(set: CardSet, buildLabel: string, onFollow: FollowFn): ResolvedDetail {
  const maxRequired = set.tiers.length > 0 && set.tiers.every((tier) => tier.required > 0)
    ? Math.max(...set.tiers.map((tier) => tier.required))
    : null;
  const identity = identityItems([
    { key: 'tiers', label: 'Tiers', value: formatNumber(set.tiers.length) },
    {
      key: 'completion',
      label: 'Completion',
      value: maxRequired != null
        ? <span className="mini-tag mini-gold">All tiers at {formatNumber(maxRequired)} cards</span>
        : <span className="mini-tag">Some tier counts not documented</span>,
    },
  ]);
  const body = (
    <div className="codex-detail">
      <div className="codex-card-detail-tiers">
        {set.tiers.map((tier) => (
          <div className="codex-tier is-detail" key={tier.tier}>
            <span className="codex-tier-stamp" aria-hidden="true">
              <b>{tier.required > 0 ? formatNumber(tier.required) : '—'}</b>
              <i>{tier.required > 0 ? 'cards' : 'n/a'}</i>
            </span>
            <div className="codex-tier-body">
              <span className="codex-tier-label">
                {tierLabel(tier.tier)}{tier.required > 0 ? ` · ${formatNumber(tier.required)} cards needed` : ' · count not documented'}
              </span>
              <p className="codex-reading is-tight">{renderCodexStatusText(tier.text)}</p>
            </div>
          </div>
        ))}
      </div>
      <RelatedTerms entries={termsFor(...set.tiers.map((tier) => tier.text))} onOpen={onFollow} limit={6} />
      <SourceGroups claims={getClaims(set)} buildLabel={buildLabel} />
    </div>
  );
  return {
    title: set.family,
    subtitle: 'Card set',
    copyText: set.family,
    identity,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Trait materials (ingredients)                                        */
/* ------------------------------------------------------------------ */

function RecordLine({ id }: { id: string }) {
  return (
    <p className="codex-record-line">
      <span className="codex-k">Record id</span>
      <code>{id}</code>
    </p>
  );
}

function buildIngredient(m: Material, data: AppData, index: DataIndexes, onFollow: FollowFn, buildLabel: string): ResolvedDetail {
  const traitByName = new Map(data.traits.map((trait) => [trait.name, trait]));
  const acquisition = materialAcquisition(m);
  const sourceTone = materialSourceTone(m);
  const sourceClaimCount = m.acquisition.filter((claim) => claim.kind !== 'traitSlot').length;
  const identity = identityItems([
    { key: 'acquisition', label: 'Acquisition', value: MATERIAL_ACQUISITION_LABELS[acquisition] },
    { key: 'source', label: 'Source', value: <CodexSourceChip label={sourceLabelForTone(sourceTone)} tone={sourceTone} /> },
    { key: 'traits', label: 'Granted traits', value: formatNumber(m.traits.length) },
    { key: 'owners', label: 'Creature owners', value: formatNumber(m.owners.length) },
    { key: 'claims', label: 'Source claims', value: `${formatNumber(sourceClaimCount)} recorded` },
  ]);
  const body = (
    <div className="codex-detail">
      <div className="codex-material-hero">
        <CodexGameIcon kind="material" id={m.id} size={44} animate="none" label={m.name} />
        <div className="codex-material-hero-text">
          <p className="codex-reading is-tight">{data.rules.traitRules.materialUse}</p>
        </div>
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Grants traits</DetailLabel>
        {m.traits.length > 0 ? (
          <div className="codex-linkchips">
            {m.traits.map((name) => {
              const trait = traitByName.get(name);
              return trait ? (
                <button
                  key={name}
                  type="button"
                  className="codex-linkchip"
                  onClick={() => onFollow({ tab: 'traits', id: trait.id })}
                >
                  {name} <ArrowUpRight size={11} aria-hidden="true" />
                </button>
              ) : <span className="codex-tag" key={name}>{name}</span>;
            })}
          </div>
        ) : (
          <p className="codex-note">
            <Info size={14} aria-hidden="true" />
            <span>No traits are documented for this material.</span>
          </p>
        )}
      </section>

      <section className="codex-detail-section">
        <DetailLabel>Found on</DetailLabel>
        {m.owners.length > 0 ? (
          <div className="codex-linkchips">
            {m.owners.map((name) => {
              const creature = index.creatureByName.get(normName(name));
              return creature ? (
                <button
                  key={name}
                  type="button"
                  className="codex-linkchip"
                  onClick={() => onFollow({ tab: 'creatures', id: creature.id })}
                >
                  {name} <ArrowUpRight size={11} aria-hidden="true" />
                </button>
              ) : <span className="codex-tag" key={name}>{name}</span>;
            })}
          </div>
        ) : (
          <p className="codex-note">
            <Info size={14} aria-hidden="true" />
            <span>No creatures are documented as carrying this material.</span>
          </p>
        )}
      </section>

      <SourceGroups claims={getClaims(m)} buildLabel={buildLabel} />
      <RecordLine id={m.id} />
    </div>
  );
  return {
    title: m.name,
    subtitle: 'Trait material',
    copyText: m.name,
    identity,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Scenarios                                                            */
/* ------------------------------------------------------------------ */

function ScenarioWaveList({
  scenario, index, onFollow,
}: {
  scenario: ScenarioDef;
  index: DataIndexes;
  onFollow: FollowFn;
}) {
  const waves = scenario.waves ?? [];
  if (waves.length === 0) {
    return (
      <p className="codex-note">
        <Info size={14} aria-hidden="true" />
        <span>
          {scenario.statsPolicy === 'profile-only'
            ? 'Profile-only scenario: no waves are documented, so it is not simulator-ready.'
            : 'No waves are documented for this scenario.'}
        </span>
      </p>
    );
  }
  const creatureName = (id: string) => index.creatureById.get(id)?.name;
  return (
    <div className="codex-wave-list">
      {waves.map((wave, waveIndex) => {
        const enemies = wave.enemies ?? [];
        return (
          <div className="codex-wave" key={`wave-${waveIndex}`}>
            <div className="codex-wave-head">
              <span className="codex-wave-title">Wave {waveIndex + 1}</span>
              {wave.label && <span className="mini-tag">{wave.label}</span>}
              <span className="codex-k">{formatNumber(enemies.length)} {enemies.length === 1 ? 'enemy' : 'enemies'}</span>
            </div>
            {enemies.length > 0 ? (
              <ul className="codex-wave-enemies">
                {enemies.map((enemy, enemyIndex) => {
                  const info = summarizeScenarioEnemy(enemy, enemyIndex, creatureName);
                  const baseName = info.creatureName ?? info.creatureId ?? info.label ?? 'Unspecified enemy';
                  const fusionName = info.fusionId ? (info.fusionName ?? info.fusionId) : null;
                  const canOpenBase = !!info.creatureId && !!info.creatureName;
                  const canOpenFusion = !!info.fusionId && !!info.fusionName;
                  return (
                    <li className="codex-wave-enemy" key={info.key}>
                      {canOpenBase ? (
                        <button
                          type="button"
                          className="codex-inline-link"
                          onClick={() => onFollow({ tab: 'creatures', id: info.creatureId as string })}
                        >
                          {baseName}
                        </button>
                      ) : (
                        <span>{baseName}</span>
                      )}
                      {fusionName && (
                        <>
                          <span className="codex-k">+</span>
                          {canOpenFusion ? (
                            <button
                              type="button"
                              className="codex-inline-link"
                              onClick={() => onFollow({ tab: 'creatures', id: info.fusionId as string })}
                            >
                              {fusionName}
                            </button>
                          ) : <span>{fusionName}</span>}
                        </>
                      )}
                      {info.label && info.creatureId && <span className="codex-k">({info.label})</span>}
                      {info.level != null && <span className="codex-k">Lv {info.level}</span>}
                      {info.isBoss && <span className="mini-tag mini-gold">Boss</span>}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="codex-note"><span>No enemies listed for this wave.</span></p>
            )}
          </div>
        );
      })}
    </div>
  );
}

function buildScenario(s: ScenarioDef, index: DataIndexes, onFollow: FollowFn, buildLabel: string): ResolvedDetail {
  const categoryTone = SCENARIO_CATEGORY_TONES[s.category] ?? '';
  const policyTone = SCENARIO_POLICY_TONES[s.statsPolicy] ?? '';
  const sourceTone = scenarioSourceTone(s);
  const claims: SourceClaim[] = (s.provenance ?? []).map((claim) => {
    const evidenceUrl = resolveClaimEvidenceUrl({
      kind: claim.kind,
      label: claim.label,
      detail: claim.detail,
      evidenceUrl: claim.sourceUrl,
    });
    return {
      kind: claim.kind,
      label: neutralizeWording(claim.label),
      detail: claim.detail ? neutralizeWording(claim.detail) : undefined,
      evidence: claim.evidence,
      confidence: claim.confidence as SourceClaim['confidence'],
      ...(evidenceUrl ? { evidenceUrl } : {}),
    };
  });
  const normalized = normalizeCodexClaims(claims);
  const hasText = (value: string | null | undefined): value is string => !!value && value.trim().length > 0;
  const tags = s.tags ?? [];
  const waves = s.waves ?? [];
  const enemyTotal = waves.reduce((n, wave) => n + (wave.enemies?.length ?? 0), 0);
  const noteParts = [
    hasText(s.description) ? 'Description' : null,
    hasText(s.strategy) ? 'Strategy' : null,
    s.mechanics && s.mechanics.length > 0 ? 'Mechanics' : null,
    s.fixedTeamNotes && s.fixedTeamNotes.length > 0 ? 'Fixed team' : null,
    hasText(s.notes) ? 'Notes' : null,
    s.unmodeled && s.unmodeled.length > 0 ? 'Unmodeled' : null,
    tags.length > 0 ? 'Tags' : null,
  ].filter(Boolean);
  const levelBits = [
    s.allyLevel != null ? `Allies Lv ${formatNumber(s.allyLevel)}` : null,
    s.enemyLevel != null ? `Enemies Lv ${formatNumber(s.enemyLevel)}` : null,
  ].filter(Boolean).join(' · ');
  const identity = identityItems([
    { key: 'category', label: 'Category', value: scenarioCategoryLabel(s.category) },
    ...(hasText(s.group) ? [{ key: 'group', label: 'Group', value: s.group }] : []),
    ...(hasText(s.realm) ? [{ key: 'realm', label: 'Realm', value: s.realm }] : []),
    { key: 'depth', label: 'Realm depth', value: s.realmDepth != null ? `RD ${formatNumber(s.realmDepth)}` : 'Not documented' },
    ...(s.tier != null ? [{ key: 'tier', label: 'Tier', value: formatNumber(s.tier) }] : []),
    ...(s.difficulty != null ? [{ key: 'difficulty', label: 'Difficulty', value: formatNumber(s.difficulty) }] : []),
    { key: 'backing', label: 'Data backing', value: statsPolicyLabel(s.statsPolicy) },
    { key: 'confidence', label: 'Confidence', value: scenarioConfidenceLabel(s.confidence) },
  ]);

  const metaCells: Array<{ label: string; value: ReactNode }> = [
    { label: 'Objective', value: s.objective === 'clear' ? 'Clear the encounter' : String(s.objective) },
    ...(s.allyLevel != null ? [{ label: 'Ally level', value: formatNumber(s.allyLevel) }] : []),
    ...(s.enemyLevel != null ? [{ label: 'Enemy level', value: formatNumber(s.enemyLevel) }] : []),
  ];

  const body = (
    <div className="codex-detail">
      <section className="codex-detail-section codex-scenario-summary">
        <div className="codex-source-head">
          <DetailLabel>Summary</DetailLabel>
          <CodexSourceChip label={sourceLabelForTone(sourceTone)} tone={sourceTone} />
        </div>
        <p className="codex-scenario-summary-line">
          <span>{s.objective === 'clear' ? 'Clear the encounter' : String(s.objective)}</span>
          <span className="codex-dot" aria-hidden="true">·</span>
          <span>{formatNumber(waves.length)} {waves.length === 1 ? 'wave' : 'waves'} · {formatNumber(enemyTotal)} {enemyTotal === 1 ? 'enemy' : 'enemies'}</span>
          {levelBits && <><span className="codex-dot" aria-hidden="true">·</span><span>{levelBits}</span></>}
        </p>
        <p className="codex-note codex-note-compact">
          <Info size={14} aria-hidden="true" />
          <span>{SCENARIO_POLICY_NOTES[s.statsPolicy] ?? 'Readiness is derived from the scenario stats policy.'}</span>
        </p>
        <div className="codex-badges">
          <span className={`mini-tag${categoryTone ? ` ${categoryTone}` : ''}`}>{scenarioCategoryLabel(s.category)}</span>
          <span className={`mini-tag${policyTone ? ` ${policyTone}` : ''}`}>{statsPolicyLabel(s.statsPolicy)}</span>
          <span className="mini-tag">{scenarioConfidenceLabel(s.confidence)}</span>
        </div>
        <div className="codex-metagrid">
          {metaCells.map((cell) => (
            <MetaCell key={cell.label} label={cell.label} value={cell.value} />
          ))}
        </div>
      </section>

      <section className="codex-detail-section">
        <DetailLabel>Waves &amp; enemies</DetailLabel>
        <ScenarioWaveList scenario={s} index={index} onFollow={onFollow} />
      </section>

      {noteParts.length > 0 && (
        <Disclosure
          className="codex-scenario-notes"
          title="Description & notes"
          meta={`${noteParts.length} section${noteParts.length === 1 ? '' : 's'}`}
        >
          <div className="codex-more-body">
            {hasText(s.description) && (
              <section className="codex-detail-section">
                <DetailLabel>Scenario description</DetailLabel>
                <p className="codex-reading">{renderCodexStatusText(neutralizeWording(s.description))}</p>
              </section>
            )}
            {hasText(s.strategy) && (
              <section className="codex-detail-section">
                <DetailLabel>Strategy</DetailLabel>
                <p className="codex-reading">{renderCodexStatusText(neutralizeWording(s.strategy))}</p>
              </section>
            )}
            {s.mechanics && s.mechanics.length > 0 && (
              <section className="codex-detail-section">
                <DetailLabel>Mechanics</DetailLabel>
                <ul className="codex-detail-list">
                  {s.mechanics.map((line, i) => (
                    <li key={i}>{renderCodexStatusText(neutralizeWording(line))}</li>
                  ))}
                </ul>
              </section>
            )}
            {s.fixedTeamNotes && s.fixedTeamNotes.length > 0 && (
              <section className="codex-detail-section">
                <DetailLabel>Fixed team notes</DetailLabel>
                <ul className="codex-detail-list">
                  {s.fixedTeamNotes.map((line, i) => (
                    <li key={i}>{renderCodexStatusText(neutralizeWording(line))}</li>
                  ))}
                </ul>
              </section>
            )}
            {hasText(s.notes) && (
              <section className="codex-detail-section">
                <DetailLabel>Notes</DetailLabel>
                <p className="codex-reading">{renderCodexStatusText(neutralizeWording(s.notes))}</p>
              </section>
            )}
            {s.unmodeled && s.unmodeled.length > 0 && (
              <section className="codex-detail-section">
                <DetailLabel>Unmodeled</DetailLabel>
                <ul className="codex-detail-list is-warn">
                  {s.unmodeled.map((line, i) => (
                    <li key={i}>{renderCodexStatusText(neutralizeWording(line))}</li>
                  ))}
                </ul>
              </section>
            )}
            {tags.length > 0 && (
              <section className="codex-detail-section">
                <DetailLabel>Tags</DetailLabel>
                <div className="codex-tag-values">
                  {tags.map((tag) => (
                    <span className="codex-tag" key={tag}>{tag}</span>
                  ))}
                </div>
              </section>
            )}
          </div>
        </Disclosure>
      )}

      <Disclosure
        className="codex-scenario-sources"
        title="Provenance & sources"
        meta={normalized.claims.length > 0 ? `${normalized.claims.length} claim${normalized.claims.length === 1 ? '' : 's'}` : 'No claims recorded'}
      >
        <div className="codex-more-body">
          {normalized.claims.length > 0 ? (
            <SourceList claims={normalized.claims} nativeTitle={false} />
          ) : (
            <p className="codex-note">
              <Info size={14} aria-hidden="true" />
              <span>No provenance claims are documented for this scenario.</span>
            </p>
          )}
          {normalized.hasGameEvidence && buildLabel ? <CodexBuildNote label={buildLabel} /> : null}
        </div>
      </Disclosure>

      <RecordLine id={s.id} />

      <details className="codex-raw-json">
        <summary>Raw record JSON</summary>
        <pre>{JSON.stringify(s, null, 2)}</pre>
      </details>
    </div>
  );
  return {
    title: s.name,
    subtitle: `Scenario · ${scenarioCategoryLabel(s.category)}`,
    copyText: s.name,
    identity,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Formula reference entries (Codex Formulas category)                  */
/* ------------------------------------------------------------------ */

function buildFormula(entry: FormulaEntry, data: AppData, index: DataIndexes, onFollow: FollowFn): ResolvedDetail {
  const group = formulaGroupFor(entry.id);
  const identity = identityItems([
    { key: 'group', label: 'Group', value: group?.title ?? 'Formulas' },
    { key: 'honesty', label: 'Honesty', value: <span className={formulaHonestyChipClass(entry.label)}>{entry.label}</span> },
    { key: 'examples', label: 'Worked examples', value: String(entry.examples.length) },
    { key: 'refs', label: 'References', value: String(entry.references.length) },
  ]);
  const body = (
    <div className="codex-detail codex-formula-detail" data-formula-detail={entry.id}>
      <div className="codex-badges codex-badges-lead">
        <span className={formulaHonestyChipClass(entry.label)}>{entry.label}</span>
        {group ? <span className="mini-tag">{group.title}</span> : null}
      </div>

      <section className="codex-detail-section">
        <DetailLabel icon={<Calculator size={14} aria-hidden="true" />}>Formula</DetailLabel>
        <pre className="codex-formula-detail-code">{entry.formula}</pre>
        <p className="codex-reading">{entry.explanation}</p>
        {entry.breakdown && entry.breakdown.length > 0 ? (
          <ul className="codex-formula-detail-list">
            {entry.breakdown.map((line, i) => <li key={i}>{line}</li>)}
          </ul>
        ) : null}
      </section>

      {entry.examples.length > 0 ? (
        <section className="codex-detail-section">
          <DetailLabel>Worked examples</DetailLabel>
          <div className="codex-formula-detail-examples">
            {entry.examples.map((example, i) => (
              <article key={i} className="codex-formula-detail-example">
                <strong>{example.label}</strong>
                <code>{example.calculation}</code>
                <span className="codex-formula-detail-example-outcome">= {example.outcome}</span>
                {example.note ? <span className="codex-formula-detail-example-note">{example.note}</span> : null}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      {entry.caveats && entry.caveats.length > 0 ? (
        <section className="codex-detail-section">
          <DetailLabel>Caveats</DetailLabel>
          <ul className="codex-formula-detail-caveats">
            {entry.caveats.map((line, i) => <li key={i}>{line}</li>)}
          </ul>
        </section>
      ) : null}

      <section className="codex-detail-section">
        <DetailLabel>References</DetailLabel>
        <div className="codex-formula-refs">
          {entry.references.map((ref, i) => {
            const link = formulaReferenceLink(ref, data, index);
            const label = formulaReferenceKindLabel(ref.kind);
            return link ? (
              <button
                key={`${ref.kind}:${ref.id}:${i}`}
                type="button"
                className="codex-formula-ref"
                onClick={() => onFollow(link)}
                aria-label={`Open ${label} ${ref.id}`}
              >
                <span>{label}</span><code>{ref.id}</code> <ArrowUpRight size={10} aria-hidden="true" />
              </button>
            ) : (
              <span key={`${ref.kind}:${ref.id}:${i}`} className="codex-formula-ref">
                <span>{label}</span><code>{ref.id}</code>
              </span>
            );
          })}
        </div>
      </section>

      <RecordLine id={formulaEntryId(entry.id)} />
    </div>
  );
  return {
    title: entry.title,
    subtitle: `Formula · ${group?.title ?? 'Formulas'}`,
    copyText: `${entry.title} — ${entry.formula}`,
    identity,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Glossary terms (Codex Terms tab)                                     */
/* ------------------------------------------------------------------ */

function buildTerm(entry: GlossaryEntry, onFollow: FollowFn): ResolvedDetail {
  const related = glossaryRelated(entry);
  const categoryLabel = glossaryCategoryLabel(entry.category);
  const tone = glossarySourceTone(entry.source);
  const bodyText = entry.definition ?? entry.summary;
  const identity = identityItems([
    { key: 'category', label: 'Category', value: categoryLabel },
    { key: 'kind', label: 'Type', value: entry.kind },
    entry.duration ? { key: 'duration', label: 'Duration', value: entry.duration } : null,
    { key: 'source', label: 'Source', value: <CodexSourceChip label={entry.source} tone={tone} /> },
  ]);
  const body = (
    <div className="codex-detail codex-term-detail">
      <div className="codex-badges codex-badges-lead">
        <span className={`mini-tag codex-term-cat is-${entry.category}`}>{categoryLabel}</span>
        <span className="mini-tag">{entry.kind}</span>
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Definition</DetailLabel>
        <p className="codex-reading">{bodyText}</p>
        {entry.duration ? (
          <p className="codex-note">
            <Info size={14} aria-hidden="true" />
            <span>Default duration: {entry.duration} Statuses can last a set number of turns or end when a condition is met.</span>
          </p>
        ) : null}
      </section>

      {entry.howToGet ? (
        <section className="codex-detail-section">
          <DetailLabel icon={<MapPin size={14} aria-hidden="true" />}>Where to get it</DetailLabel>
          <p className="codex-term-get">
            <MapPin size={14} aria-hidden="true" />
            <span>{entry.howToGet}</span>
          </p>
        </section>
      ) : null}

      {entry.details && entry.details.length > 0 ? (
        <section className="codex-detail-section">
          <DetailLabel>Details</DetailLabel>
          <dl className="codex-term-facts">
            {entry.details.map((fact) => (
              <div className="codex-term-fact" key={fact.label}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>
        </section>
      ) : null}

      <section className="codex-detail-section">
        <div className="codex-source-head">
          <DetailLabel>Related terms</DetailLabel>
          <a className="codex-term-browse" href={codexCategoryHref(entry.category)}>
            Browse all {categoryLabel.toLowerCase()} <ArrowUpRight size={11} aria-hidden="true" />
          </a>
        </div>
        {related.length > 0 ? (
          <div className="codex-term-related">
            {related.map((rel) => (
              <button
                key={rel.id}
                type="button"
                className="codex-linkchip"
                onClick={() => onFollow({ tab: 'terms', id: rel.id })}
                aria-label={`Open glossary entry ${rel.title}`}
              >
                {rel.title} <ArrowUpRight size={11} aria-hidden="true" />
              </button>
            ))}
          </div>
        ) : (
          <p className="codex-note">
            <Info size={14} aria-hidden="true" />
            <span>No related terms are linked for this entry.</span>
          </p>
        )}
        {entry.codexTab ? (
          <div className="codex-detail-links">
            <a className="btn btn-secondary btn-sm" href={`#/codex?tab=${entry.codexTab}`}>
              Open the {entry.codexTab === 'materials' ? 'Materials' : entry.codexTab} tab <ArrowUpRight size={13} aria-hidden="true" />
            </a>
          </div>
        ) : null}
      </section>

      <RecordLine id={entry.id} />
    </div>
  );
  return {
    title: entry.title,
    subtitle: `Glossary · ${categoryLabel}`,
    copyText: entry.title,
    identity,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Reference rows (Gods & realms, Avatars, Guilds, False Gods, etc.)    */
/* ------------------------------------------------------------------ */

function referenceRelatedRef(
  rel: ReferenceRelated,
  data: AppData,
  index: DataIndexes,
): DetailRef | null {
  switch (rel.kind) {
    case 'creature': {
      const byName = index.creatureByName.get(normName(rel.target));
      if (byName) return { tab: 'creatures', id: byName.id };
      return index.creatureById.has(rel.target) ? { tab: 'creatures', id: rel.target } : null;
    }
    case 'spec': {
      const spec = data.specs.find((item) => item.name === rel.target || item.id === rel.target);
      return spec ? { tab: 'specs', id: spec.id } : null;
    }
    case 'spell': {
      const spell = index.spellByName.get(normName(rel.target));
      return spell ? { tab: 'spells', id: spell.id } : null;
    }
    case 'term': {
      const term = resolveGlossaryEntry(rel.target);
      return term ? { tab: 'terms', id: term.id } : null;
    }
    case 'reference': {
      const target = referenceEntryById(data.reference, rel.target);
      return target ? { tab: 'reference', id: target.id } : null;
    }
    default:
      return null;
  }
}

function buildReference(
  entry: ReferenceEntry,
  data: AppData,
  index: DataIndexes,
  onFollow: FollowFn,
): ResolvedDetail {
  const relatedLinks = entry.related
    .map((rel) => ({ rel, ref: referenceRelatedRef(rel, data, index) }))
    .filter((item): item is { rel: ReferenceRelated; ref: DetailRef } => item.ref != null);
  const identity = identityItems([
    { key: 'table', label: 'Table', value: entry.sectionLabel },
    { key: 'source', label: 'Source', value: <CodexSourceChip label={entry.source} tone={entry.tone} /> },
    { key: 'id', label: 'Entry id', value: <code>{entry.id}</code> },
  ]);
  const hasText = entry.text.trim().length > 0;
  const body = (
    <div className="codex-detail codex-reference-detail">
      <div className="codex-badges codex-badges-lead">
        {entry.badges.map((badge) => <span className="mini-tag" key={badge}>{badge}</span>)}
        <CodexSourceChip label={entry.source} tone={entry.tone} />
      </div>

      {hasText && (
        <section className="codex-detail-section">
          <DetailLabel>{entry.section === 'statuses' ? 'Effect' : 'Description'}</DetailLabel>
          <p className="codex-reading">{renderCodexStatusText(entry.text)}</p>
        </section>
      )}

      {entry.fields.length > 0 && (
        <section className="codex-detail-section">
          <DetailLabel>Details</DetailLabel>
          <div className="codex-metagrid">
            {entry.fields.map((field) => (
              <MetaCell key={field.label} label={field.label} value={field.value} />
            ))}
          </div>
        </section>
      )}

      {relatedLinks.length > 0 && (
        <section className="codex-detail-section">
          <DetailLabel>Related entries</DetailLabel>
          <div className="codex-linkchips">
            {relatedLinks.map(({ rel, ref }) => (
              <button
                key={`${rel.kind}:${rel.target}`}
                type="button"
                className="codex-linkchip"
                onClick={() => onFollow(ref)}
                aria-label={`Open ${rel.label}`}
              >
                {rel.label} <ArrowUpRight size={11} aria-hidden="true" />
              </button>
            ))}
          </div>
        </section>
      )}

      <section className="codex-detail-section codex-reference-sources">
        <DetailLabel icon={<ExternalLink size={14} aria-hidden="true" />}>Wiki sources</DetailLabel>
        {entry.wikiUrls.length > 0 ? (
          <ul className="codex-wiki-links">
            {entry.wikiUrls.map((link) => (
              <li key={link.url}>
                <a
                  className="codex-wiki-link"
                  href={link.url}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  <span>{link.label}</span>
                  <code>{link.url.replace(/^https?:\/\//, '')}</code>
                  <ExternalLink size={11} aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p className="codex-note">
            <Info size={14} aria-hidden="true" />
            <span>No direct wiki page is recorded for this entry in the snapshot. Source label: {entry.source}.</span>
          </p>
        )}
      </section>

      <RecordLine id={entry.id} />
    </div>
  );
  return {
    title: entry.name,
    subtitle: `Reference · ${entry.sectionLabel}`,
    copyText: entry.name,
    identity,
    body,
  };
}
