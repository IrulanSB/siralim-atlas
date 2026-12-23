/* The Codex detail sheet: one shared Modal (xl) that renders a structured archive entry
   for any category, with grouped sources and cross-links between entries.
   Deep-linked via `entryTab` + `entry` URL params; browser Back closes the sheet. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft, ArrowUpRight, Check, ChevronLeft, ChevronRight, Copy, Crown, Gem, Info,
  Medal, ScrollText, Sparkles, Star, X,
} from 'lucide-react';
import { GameIcon } from '../../components/GameIcon';
import { SourceList } from '../../components/SourceCard';
import { CreatureSprite } from '../../components/ui';
import { getClaims, useAppData } from '../../lib/data';
import { useBuilds } from '../../lib/store';
import { classColor, formatNumber } from '../../lib/format';
import { neutralizeWording } from '../../lib/sourceLabels';
import { renderStatusText } from '../../lib/statusText';
import type {
  AppData, ArtifactMod, CardSet, Creature, DataIndexes, GemProp, Material, Perk, Relic, ScenarioDef, SourceClaim,
  Spec, Spell, Trait,
} from '../../lib/types';
import {
  CodexClassBadge, CodexSourceChip, DetailLabel, MetaCell, PerkBadges, SlotTags, SourceGroups, TagGroups, TextConfidence,
} from './CodexBits';
import {
  artifactGroupLabel, artifactModGroup, artifactSlotLabel, classStatAverages, hashHue, isDuplicateEffectText,
  orderedSpecPerks, perkFullCost, perkRankLabel, specStamp, tierLabel, traitOwnerInfo,
  type DetailRef,
} from './codexUtils';
import {
  MATERIAL_ACQUISITION_LABELS, SCENARIO_POLICY_NOTES, SCENARIO_POLICY_TONES, SCENARIO_CATEGORY_TONES,
  isScenarioSimulatable, materialAcquisition, materialSourceTone, pickSimulateBuildId,
  scenarioCategoryLabel, scenarioConfidenceLabel, scenarioSourceTone, simulateScenarioHref,
  sourceLabelForTone, statsPolicyLabel, summarizeScenarioEnemy,
} from './codexCollections';
import { entryShareUrl } from './codexUrl';

type FollowFn = (ref: DetailRef) => void;

interface ResolvedDetail {
  title: string;
  subtitle: string;
  copyText: string;
  body: ReactNode;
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

export function CodexDetail({
  detail, historyLength, favorited, canPrev, canNext, positionLabel,
  onClose, onBack, onPrev, onNext, onFollow, onToggleFavorite,
}: CodexDetailProps) {
  const { data, index } = useAppData();
  const { builds } = useBuilds();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const resolved = detail ? resolveDetail(detail, data, index, onFollow) : null;
  const open = !!resolved;
  const missing = !!detail && !resolved;

  useEffect(() => {
    if (missing) onClose();
  }, [missing, onClose]);

  useEffect(() => {
    setCopied(false);
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, [detail?.tab, detail?.id]);

  /* Following a cross-link (e.g. specialization -> perk) reuses the same drawer; start at the top. */
  useLayoutEffect(() => {
    const body = document.querySelector<HTMLElement>('.codex-drawer-body');
    if (body) body.scrollTop = 0;
  }, [detail?.tab, detail?.id]);

  useEffect(() => {
    if (!open) return undefined;
    const previous = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    const previousOverflow = typeof document !== 'undefined' ? document.body.style.overflow : '';
    if (typeof document !== 'undefined') document.body.style.overflow = 'hidden';
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (typeof document !== 'undefined') document.body.style.overflow = previousOverflow;
      previous?.focus?.();
    };
  }, [open, onClose]);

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

  if (!resolved) return null;

  return (
    <div className="codex-drawer-layer">
      <div className="codex-drawer-backdrop" onClick={onClose} aria-hidden="true" />
      <aside
        className="codex-drawer codex-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="codex-drawer-title"
      >
        <header className="modal-head codex-drawer-head">
          <div className="modal-title-wrap">
            <span className="obs-kicker codex-drawer-kicker">{resolved.subtitle}</span>
            <h2 id="codex-drawer-title" className="modal-title">{resolved.title}</h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            className="icon-btn codex-drawer-x"
            onClick={onClose}
            aria-label="Close entry"
            title="Close (Esc)"
          >
            <X size={16} aria-hidden="true" />
          </button>
        </header>
        <div className="modal-body codex-drawer-body">
          {resolved.body}
        </div>
        <footer className="modal-foot codex-drawer-foot">
          <div className="codex-modal-foot">
            <div className="codex-modal-foot-left">
              <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
                <ArrowLeft size={14} aria-hidden="true" /> Back to results
              </button>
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
                  title="Previous entry ( [ )"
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
                  title="Next entry ( ] )"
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
              ))}
              <button
                type="button"
                className={`btn btn-sm ${favorited ? 'btn-gold' : 'btn-secondary'}`}
                onClick={handleFavorite}
                aria-pressed={favorited}
                title={favorited ? 'Remove from favorites' : 'Save to favorites'}
              >
                <Star size={14} fill={favorited ? 'currentColor' : 'none'} aria-hidden="true" />
                {favorited ? 'Favorited' : 'Favorite'}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleCopy}
                title="Copy a deep link to this entry"
              >
                {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                {copied ? 'Link copied' : 'Copy link'}
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>Close</button>
            </div>
          </div>
        </footer>
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Resolution                                                           */
/* ------------------------------------------------------------------ */

function resolveDetail(ref: DetailRef, data: AppData, index: DataIndexes, onFollow: FollowFn): ResolvedDetail | null {
  switch (ref.tab) {
    case 'creatures': {
      const item = index.creatureById.get(ref.id);
      return item ? buildCreature(item, data, index, onFollow) : null;
    }
    case 'traits': {
      const item = index.traitById.get(ref.id);
      return item ? buildTrait(item, data, index, onFollow) : null;
    }
    case 'spells': {
      const item = index.spellById.get(ref.id);
      return item ? buildSpell(item) : null;
    }
    case 'artifacts': {
      const item = index.artModById.get(ref.id);
      return item ? buildArtifact(item, data) : null;
    }
    case 'gems': {
      const item = index.gemPropById.get(ref.id);
      return item ? buildGem(item) : null;
    }
    case 'relics': {
      const item = index.relicById.get(ref.id);
      return item ? buildRelic(item, data) : null;
    }
    case 'specs': {
      const item = index.specById.get(ref.id);
      return item ? buildSpec(item, index, onFollow) : null;
    }
    case 'perks': {
      const item = index.perkById.get(ref.id);
      return item ? buildPerk(item) : null;
    }
    case 'cards': {
      const item = index.cardById.get(ref.id);
      return item ? buildCardSet(item) : null;
    }
    case 'ingredients': {
      const item = index.materialById.get(ref.id);
      return item ? buildIngredient(item, data, index, onFollow) : null;
    }
    case 'scenarios': {
      const item = index.scenarioById.get(ref.id);
      return item ? buildScenario(item, index, onFollow) : null;
    }
  }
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
                <GameIcon kind="stat" id={cell.key} size={14} label={cell.label} className="codex-stat-icon" />
              )}
              {cell.label}
            </span>
            <span className="codex-stat-value">{formatNumber(value)}</span>
            <span
              className="codex-stat-bar"
              title={avg != null ? `Bar: ${averageLabel} ${formatNumber(Math.round(avg))} sits at the 50% mark` : undefined}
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

function buildCreature(c: Creature, data: AppData, index: DataIndexes, onFollow: FollowFn): ResolvedDetail {
  const trait = index.traitById.get(c.traitId) ?? data.traits.find((item) => item.name === c.traitName);
  const claims = getClaims(c);
  const hasStats = !!c.hasStats && !!c.baseStats;
  const stats = hasStats && c.baseStats ? c.baseStats : null;
  const material = c.materialId ? index.materialById.get(c.materialId) : undefined;
  const averages = getClassAverages(data);
  const classAvg = (c.klass && averages.byClass[c.klass]) || averages.overall;
  const averageLabel = c.klass && averages.byClass[c.klass] ? `${c.klass} avg` : 'Archive avg';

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
          <p className="codex-hero-line">
            <span>{c.family ? `${c.family} family` : 'Family not documented'}</span>
            {c.realmDepth != null && (
              <>
                <span className="codex-dot" aria-hidden="true">·</span>
                <span>Realm depth {c.realmDepth}</span>
              </>
            )}
          </p>
          <p className="codex-hero-meta">
            <span className="codex-k">Trait material</span>
            {material ? (
              <button
                type="button"
                className="codex-inline-link codex-material-link"
                onClick={() => onFollow({ tab: 'ingredients', id: material.id })}
              >
                <GameIcon kind="material" id={material.id} size={18} label={material.name} />
                {material.name}
              </button>
            ) : (
              <span className="codex-material-link">
                {c.materialName ? (
                  <GameIcon kind="material" id={c.materialId || c.materialName} size={18} label={c.materialName} />
                ) : null}
                <span>{c.materialName || 'No material recorded'}</span>
              </span>
            )}
          </p>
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
            <p className="codex-reading is-tight">{renderStatusText(trait.text)}</p>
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
          <p className="codex-mastery">{renderStatusText(c.masteryTrait)}</p>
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

      <SourceGroups claims={claims} />
    </div>
  );
  return {
    title: c.name,
    subtitle: 'Creature',
    copyText: c.name,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Traits                                                               */
/* ------------------------------------------------------------------ */

function buildTrait(t: Trait, data: AppData, index: DataIndexes, onFollow: FollowFn): ResolvedDetail {
  const owner = traitOwnerInfo(t.creature, (name) => index.creatureByName.has(normName(name)));
  const ownerCreature = t.creature ? index.creatureByName.get(normName(t.creature)) : undefined;
  const material = (t.materialId ? index.materialById.get(t.materialId) : undefined)
    ?? (t.materialName ? data.materials.find((m) => m.name === t.materialName) : undefined);
  const body = (
    <div className="codex-detail">
      <div className="codex-badges codex-badges-lead">
        {t.class ? <CodexClassBadge klass={t.class} /> : <span className="mini-tag">Any class</span>}
        {t.doesNotStack && <span className="mini-tag mini-red">No-stack</span>}
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Effect</DetailLabel>
        <p className="codex-reading">{renderStatusText(t.text)}</p>
        <TextConfidence value={t.textConfidence} />
      </section>

      <div className="codex-metagrid">
        <MetaCell
          label="Owner"
          value={(
            <span className="codex-meta-owner">
              <span>{owner.label}</span>
              {ownerCreature && (
                <button
                  type="button"
                  className="codex-inline-link"
                  onClick={() => onFollow({ tab: 'creatures', id: ownerCreature.id })}
                >
                  Open creature
                </button>
              )}
            </span>
          )}
        />
        <MetaCell label="Family" value={t.family ? `${t.family} family` : 'Not documented'} />
        <MetaCell
          label="Trait material"
          value={material ? (
            <button
              type="button"
              className="codex-inline-link codex-material-link"
              onClick={() => onFollow({ tab: 'ingredients', id: material.id })}
            >
              <GameIcon kind="material" id={material.id} size={18} label={material.name} />
              {material.name}
            </button>
          ) : (
            <span className="codex-material-link">
              {t.materialName ? (
                <GameIcon kind="material" id={t.materialId || t.materialName} size={18} label={t.materialName} />
              ) : null}
              <span>{t.materialName || 'No material recorded'}</span>
            </span>
          )}
        />
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Available as</DetailLabel>
        {t.slots.length > 0 ? (
          <>
            <SlotTags slots={t.slots} long />
            {t.doesNotStack && (
              <p className="codex-note">
                <Info size={14} aria-hidden="true" />
                <span>{data.rules.traitRules.stackNote}</span>
              </p>
            )}
          </>
        ) : (
          <p className="codex-note">
            <Info size={14} aria-hidden="true" />
            <span>Slot availability is not documented for this trait.</span>
          </p>
        )}
      </section>

      <TagGroups tags={t.tags} />
      <SourceGroups claims={getClaims(t)} />
    </div>
  );
  return {
    title: t.name,
    subtitle: 'Trait',
    copyText: t.name,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Spells                                                               */
/* ------------------------------------------------------------------ */

function buildSpell(s: Spell): ResolvedDetail {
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
        <p className="codex-reading">{renderStatusText(s.text)}</p>
        <TextConfidence value={s.textConfidence} />
      </section>

      <TagGroups tags={s.tags} />
      <SourceGroups claims={getClaims(s)} />
    </div>
  );
  return {
    title: s.name,
    subtitle: 'Spell',
    copyText: s.name,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Artifact properties                                                 */
/* ------------------------------------------------------------------ */

function buildArtifact(m: ArtifactMod, data: AppData): ResolvedDetail {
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

  const body = (
    <div className="codex-detail">
      <div className="codex-badges codex-badges-lead">
        <span className={`mini-tag ${tone}`}>{groupLabel}</span>
        <span className="mini-tag">{slotLabel}</span>
        {m.materialName && (
          <span className="mini-tag"><span className="codex-k">Material</span> {m.materialName}</span>
        )}
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Effect</DetailLabel>
        <p className="codex-reading">{renderStatusText(m.text)}</p>
      </section>

      {m.stats.length > 0 && (
        <section className="codex-detail-section">
          <DetailLabel>Stats</DetailLabel>
          <div className="codex-tag-values">
            {m.stats.map((stat) => (
              <span className="codex-tag codex-stat-tag" key={stat}>
                <GameIcon kind="stat" id={stat} size={14} label={stat} />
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

      <SourceGroups claims={getClaims(m)} />
    </div>
  );
  return {
    title: m.name,
    subtitle: 'Artifact property',
    copyText: m.name,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Gem properties                                                       */
/* ------------------------------------------------------------------ */

function buildGem(g: GemProp): ResolvedDetail {
  const hue = hashHue(g.materialName || g.name);
  const body = (
    <div className="codex-detail">
      <div className="codex-gem-hero" style={{ '--gem-hue': hue } as CSSProperties}>
        <span className="codex-gem-emblem is-large" aria-hidden="true"><Gem size={20} /></span>
        <div className="codex-gem-hero-text">
          <p className="codex-gem-hero-line">
            <span><span className="codex-k">Jewel material</span> {g.materialName || 'Not documented'}</span>
            <span className="codex-dot" aria-hidden="true">·</span>
            <span><span className="codex-k">God</span> {g.god || 'Not documented'}</span>
          </p>
        </div>
      </div>

      {!isDuplicateEffectText(g.name, g.text) && (
        <section className="codex-detail-section">
          <DetailLabel>Effect</DetailLabel>
          <p className="codex-reading">{renderStatusText(g.text)}</p>
        </section>
      )}

      <SourceGroups claims={getClaims(g)} />
    </div>
  );
  return {
    title: g.name,
    subtitle: 'Gem property',
    copyText: g.name,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Relics                                                               */
/* ------------------------------------------------------------------ */

function buildRelic(r: Relic, data: AppData): ResolvedDetail {
  const rules = data.rules.relicRules;
  const rankRange = r.ranks.length > 0 ? ` · ranks ${r.ranks[0].rank}–${r.ranks[r.ranks.length - 1].rank}` : '';
  const body = (
    <div className="codex-detail">
      <div className="codex-relic-hero">
        <span className="codex-relic-hero-icon" aria-hidden="true">
          <GameIcon kind="relic" id={r.id} size={46} animate="hover" label={r.name} />
        </span>
        <div className="codex-relic-hero-main">
          {r.title && <p className="codex-relic-fulltitle">{r.title}</p>}
          <div className="codex-relic-summary">
            <span className="mini-tag mini-gold">{r.statBonus || 'No bonus recorded'} bonus</span>
            <span className="codex-relic-summary-text">
              +{formatNumber(rules.statBonusPerRankPct)}% per rank · {r.ranks.length} rank effects{rankRange}
            </span>
          </div>
        </div>
      </div>

      <section className="codex-detail-section">
        <DetailLabel icon={<Crown size={14} aria-hidden="true" />}>Rank effects</DetailLabel>
        {r.ranks.length > 0 ? (
          <ol className="codex-ranks">
            {r.ranks.map((rank) => (
              <li className="codex-rank" key={rank.rank}>
                <span className="codex-rank-medallion" aria-hidden="true"><i>Rank</i><b>{rank.rank}</b></span>
                <p className="codex-rank-text"><span className="sr-only">Rank {rank.rank}: </span>{renderStatusText(rank.text)}</p>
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

      <div className="codex-rules-note">
        <div className="codex-rules-note-head"><Crown size={14} aria-hidden="true" /><span>Reliquary rules</span></div>
        <ul>
          <li><strong>Unlock.</strong> {rules.unlockProject} Unlocking a Relic costs {formatNumber(rules.unlockCostPiety)} Piety at the Reliquary.</li>
          <li><strong>Rank upgrades.</strong> {rules.upgradeCostFormula}. {rules.upgradeNote}</li>
          <li><strong>Attunement.</strong> {rules.attunement}</li>
          <li><strong>Piety.</strong> {rules.pietySources}</li>
        </ul>
      </div>

      <SourceGroups claims={getClaims(r)} />
    </div>
  );
  return {
    title: r.name,
    subtitle: `Relic · ${r.god || 'God not documented'}`,
    copyText: r.name,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Specializations                                                      */
/* ------------------------------------------------------------------ */

function buildSpec(spec: Spec, index: DataIndexes, onFollow: FollowFn): ResolvedDetail {
  const perks = orderedSpecPerks(spec, index);
  const body = (
    <div className="codex-detail">
      <div className="codex-spec-hero">
        <span className="codex-spec-stamp is-large has-icon" aria-hidden="true">
          <GameIcon kind="spec" id={spec.id} size={48} animate="hover" label={spec.name} />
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
        <p className="codex-reading">{renderStatusText(spec.description)}</p>
      </section>

      {spec.unlockText && (
        <p className="codex-note">
          <ScrollText size={14} aria-hidden="true" />
          <span>{renderStatusText(spec.unlockText)}</span>
        </p>
      )}

      <SourceGroups claims={getClaims(spec)} />

      <section className="codex-detail-section">
        <div className="codex-source-head">
          <DetailLabel icon={<Medal size={14} aria-hidden="true" />}>Perks in this tree</DetailLabel>
          <span className="codex-count-pill">{perks.length} {perks.length === 1 ? 'perk' : 'perks'}</span>
        </div>
        {perks.length > 0 ? (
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
                <p className="codex-perk-item-text">{renderStatusText(perk.text)}</p>
              </article>
            ))}
          </div>
        ) : (
          <p className="codex-note">
            <Info size={14} aria-hidden="true" />
            <span>No perks are documented for this specialization.</span>
          </p>
        )}
      </section>
    </div>
  );
  return {
    title: spec.name,
    subtitle: 'Specialization',
    copyText: spec.name,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Perks                                                                */
/* ------------------------------------------------------------------ */

function buildPerk(p: Perk): ResolvedDetail {
  const body = (
    <div className="codex-detail">
      <div className="codex-badges codex-badges-lead">
        <PerkBadges perk={p} verbose />
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Effect</DetailLabel>
        <p className="codex-reading">{renderStatusText(p.text)}</p>
        <TextConfidence value={p.textConfidence} />
      </section>

      <div className="codex-metagrid">
        <MetaCell label="Ranks" value={formatNumber(p.ranks)} />
        <MetaCell label="Cost per rank" value={formatNumber(p.costPerRank)} />
        <MetaCell label="Full cost (all ranks)" value={formatNumber(perkFullCost(p))} />
      </div>

      {p.anointmentExcludedBy2_0 && (
        <p className="codex-note is-warn">
          <Info size={14} aria-hidden="true" />
          <span>
            2.0 excludes this perk from Anointments. It remains in the {p.specName} perk tree but is not
            Anointment-eligible under the 2.0 ruleset.
          </span>
        </p>
      )}

      <TagGroups tags={p.tags} />
      <SourceGroups claims={getClaims(p)} />
    </div>
  );
  return {
    title: p.name,
    subtitle: `Perk · ${p.specName} specialization`,
    copyText: p.name,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Card sets                                                            */
/* ------------------------------------------------------------------ */

function buildCardSet(set: CardSet): ResolvedDetail {
  const maxRequired = set.tiers.length > 0 && set.tiers.every((tier) => tier.required > 0)
    ? Math.max(...set.tiers.map((tier) => tier.required))
    : null;
  const body = (
    <div className="codex-detail">
      <div className="codex-badges codex-badges-lead">
        <span className="mini-tag">{set.tiers.length} tiers</span>
        {maxRequired != null
          ? <span className="mini-tag mini-gold">All tiers at {formatNumber(maxRequired)} cards</span>
          : <span className="mini-tag">Some tier counts not documented</span>}
      </div>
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
              <p className="codex-reading is-tight">{renderStatusText(tier.text)}</p>
            </div>
          </div>
        ))}
      </div>
      <SourceGroups claims={getClaims(set)} />
    </div>
  );
  return {
    title: set.family,
    subtitle: 'Card set',
    copyText: set.family,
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

function buildIngredient(m: Material, data: AppData, index: DataIndexes, onFollow: FollowFn): ResolvedDetail {
  const traitByName = new Map(data.traits.map((trait) => [trait.name, trait]));
  const acquisition = materialAcquisition(m);
  const sourceTone = materialSourceTone(m);
  const sourceClaimCount = m.acquisition.filter((claim) => claim.kind !== 'traitSlot').length;
  const body = (
    <div className="codex-detail">
      <div className="codex-material-hero">
        <GameIcon kind="material" id={m.id} size={44} animate="none" label={m.name} />
        <div className="codex-material-hero-text">
          <div className="codex-badges">
            <span className="mini-tag mini-gold">Trait material</span>
            <span className="mini-tag">{MATERIAL_ACQUISITION_LABELS[acquisition]}</span>
            <CodexSourceChip
              label={sourceLabelForTone(sourceTone)}
              tone={sourceTone}
              title="Source label derived from acquisition claims"
            />
          </div>
          <p className="codex-reading is-tight">{data.rules.traitRules.materialUse}</p>
        </div>
      </div>

      <div className="codex-metagrid">
        <MetaCell label="Granted traits" value={formatNumber(m.traits.length)} />
        <MetaCell label="Creature owners" value={formatNumber(m.owners.length)} />
        <MetaCell label="Acquisition" value={MATERIAL_ACQUISITION_LABELS[acquisition]} />
        <MetaCell label="Source claims" value={`${formatNumber(sourceClaimCount)} recorded`} />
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

      <SourceGroups claims={getClaims(m)} />
      <RecordLine id={m.id} />
    </div>
  );
  return {
    title: m.name,
    subtitle: 'Trait material',
    copyText: m.name,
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

function buildScenario(s: ScenarioDef, index: DataIndexes, onFollow: FollowFn): ResolvedDetail {
  const categoryTone = SCENARIO_CATEGORY_TONES[s.category] ?? '';
  const policyTone = SCENARIO_POLICY_TONES[s.statsPolicy] ?? '';
  const sourceTone = scenarioSourceTone(s);
  const claims: SourceClaim[] = (s.provenance ?? []).map((claim) => ({
    kind: claim.kind,
    label: neutralizeWording(claim.label),
    detail: claim.detail ? neutralizeWording(claim.detail) : undefined,
    evidence: claim.evidence,
    confidence: claim.confidence as SourceClaim['confidence'],
    ...(claim.sourceUrl ? { evidenceUrl: claim.sourceUrl } : {}),
  }));
  const hasText = (value: string | null | undefined): value is string => !!value && value.trim().length > 0;
  const tags = s.tags ?? [];
  const metaCells: Array<{ label: string; value: ReactNode }> = [
    { label: 'Category', value: scenarioCategoryLabel(s.category) },
    ...(hasText(s.group) ? [{ label: 'Group', value: s.group }] : []),
    ...(hasText(s.realm) ? [{ label: 'Realm', value: s.realm }] : []),
    { label: 'Realm depth', value: s.realmDepth != null ? `RD ${formatNumber(s.realmDepth)}` : 'Not documented' },
    ...(s.tier != null ? [{ label: 'Tier', value: formatNumber(s.tier) }] : []),
    ...(s.difficulty != null ? [{ label: 'Difficulty', value: formatNumber(s.difficulty) }] : []),
    { label: 'Data backing', value: statsPolicyLabel(s.statsPolicy) },
    { label: 'Confidence', value: scenarioConfidenceLabel(s.confidence) },
    { label: 'Objective', value: s.objective === 'clear' ? 'Clear the encounter' : String(s.objective) },
    ...(s.allyLevel != null ? [{ label: 'Ally level', value: formatNumber(s.allyLevel) }] : []),
    ...(s.enemyLevel != null ? [{ label: 'Enemy level', value: formatNumber(s.enemyLevel) }] : []),
  ];

  const body = (
    <div className="codex-detail">
      <div className="codex-badges codex-badges-lead">
        <span className={`mini-tag${categoryTone ? ` ${categoryTone}` : ''}`}>{scenarioCategoryLabel(s.category)}</span>
        <span className={`mini-tag${policyTone ? ` ${policyTone}` : ''}`}>{statsPolicyLabel(s.statsPolicy)}</span>
        <span className="mini-tag">{scenarioConfidenceLabel(s.confidence)}</span>
        <CodexSourceChip
          label={sourceLabelForTone(sourceTone)}
          tone={sourceTone}
          title="Source label derived from scenario provenance claims"
        />
      </div>

      <p className="codex-note">
        <Info size={14} aria-hidden="true" />
        <span>{SCENARIO_POLICY_NOTES[s.statsPolicy] ?? 'Readiness is derived from the scenario stats policy.'}</span>
      </p>

      {hasText(s.description) && (
        <section className="codex-detail-section">
          <DetailLabel>Scenario description</DetailLabel>
          <p className="codex-reading">{renderStatusText(neutralizeWording(s.description))}</p>
        </section>
      )}

      <div className="codex-metagrid">
        {metaCells.map((cell) => (
          <MetaCell key={cell.label} label={cell.label} value={cell.value} />
        ))}
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Waves &amp; enemies</DetailLabel>
        <ScenarioWaveList scenario={s} index={index} onFollow={onFollow} />
      </section>

      {hasText(s.strategy) && (
        <section className="codex-detail-section">
          <DetailLabel>Strategy</DetailLabel>
          <p className="codex-reading">{renderStatusText(neutralizeWording(s.strategy))}</p>
        </section>
      )}

      {s.mechanics && s.mechanics.length > 0 && (
        <section className="codex-detail-section">
          <DetailLabel>Mechanics</DetailLabel>
          <ul className="codex-detail-list">
            {s.mechanics.map((line, i) => (
              <li key={i}>{renderStatusText(neutralizeWording(line))}</li>
            ))}
          </ul>
        </section>
      )}

      {s.fixedTeamNotes && s.fixedTeamNotes.length > 0 && (
        <section className="codex-detail-section">
          <DetailLabel>Fixed team notes</DetailLabel>
          <ul className="codex-detail-list">
            {s.fixedTeamNotes.map((line, i) => (
              <li key={i}>{renderStatusText(neutralizeWording(line))}</li>
            ))}
          </ul>
        </section>
      )}

      {hasText(s.notes) && (
        <section className="codex-detail-section">
          <DetailLabel>Notes</DetailLabel>
          <p className="codex-reading">{renderStatusText(neutralizeWording(s.notes))}</p>
        </section>
      )}

      {s.unmodeled && s.unmodeled.length > 0 && (
        <section className="codex-detail-section">
          <DetailLabel>Unmodeled</DetailLabel>
          <ul className="codex-detail-list is-warn">
            {s.unmodeled.map((line, i) => (
              <li key={i}>{renderStatusText(neutralizeWording(line))}</li>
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

      <section className="codex-detail-section">
        <div className="codex-source-head">
          <DetailLabel icon={<Info size={14} aria-hidden="true" />}>Provenance &amp; sources</DetailLabel>
          <span className="source-count">
            {claims.length > 0 ? `${claims.length} claim${claims.length === 1 ? '' : 's'}` : 'No claims recorded'}
          </span>
        </div>
        {claims.length > 0 ? (
          <SourceList claims={claims} />
        ) : (
          <p className="codex-note">
            <Info size={14} aria-hidden="true" />
            <span>No provenance claims are documented for this scenario.</span>
          </p>
        )}
      </section>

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
    body,
  };
}
