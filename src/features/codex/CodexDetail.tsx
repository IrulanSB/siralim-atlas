/* The Codex detail sheet: one shared Modal (xl) that renders a structured archive entry
   for any category, with a "Where to get it" source list and cross-links between entries. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import {
  ArrowLeft, ArrowUpRight, Check, Copy, Crown, Gem, Info, Medal, ScrollText, Sparkles,
} from 'lucide-react';
import { ClassBadge, CreatureSprite, Modal } from '../../components/ui';
import { getClaims, useAppData } from '../../lib/data';
import { classColor, formatNumber, titleCase } from '../../lib/format';
import type {
  AppData, ArtifactMod, CardSet, Creature, DataIndexes, GemProp, Perk, Relic, Spec, Spell, Trait,
} from '../../lib/types';
import {
  DetailLabel, MetaCell, PerkBadges, SlotTags, SourceSection, TagGroups, TextConfidence,
} from './CodexBits';
import {
  hashHue, orderedSpecPerks, perkRankLabel, specStamp, tierLabel,
  type DetailRef,
} from './codexUtils';

type FollowFn = (ref: DetailRef) => void;

interface ResolvedDetail {
  title: string;
  subtitle: string;
  categoryLabel: string;
  copyText: string;
  body: ReactNode;
}

interface CodexDetailProps {
  detail: DetailRef | null;
  historyLength: number;
  onClose: () => void;
  onBack: () => void;
  onFollow: (ref: DetailRef) => void;
}

export function CodexDetail({ detail, historyLength, onClose, onBack, onFollow }: CodexDetailProps) {
  const { data, index } = useAppData();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  const resolved = detail ? resolveDetail(detail, data, index, onFollow) : null;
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

  /* Following a cross-link (e.g. specialization -> perk) reuses the same dialog; start at the top. */
  useLayoutEffect(() => {
    const body = document.querySelector<HTMLElement>('.codex-modal .modal-body');
    if (body) body.scrollTop = 0;
  }, [detail?.tab, detail?.id]);

  useEffect(() => () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
  }, []);

  const handleCopy = () => {
    if (!resolved) return;
    void copyToClipboard(resolved.copyText).then((ok) => {
      if (!ok) return;
      setCopied(true);
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <Modal
      open={!!resolved}
      onClose={onClose}
      size="xl"
      title={resolved?.title}
      subtitle={resolved ? <span className="codex-modal-sub">{resolved.subtitle}</span> : undefined}
      className="codex-modal"
      bodyClassName="codex-modal-body"
      footer={resolved ? (
        <div className="codex-modal-foot">
          <div className="codex-modal-foot-left">
            {historyLength > 0 && (
              <button type="button" className="btn btn-ghost btn-sm" onClick={onBack}>
                <ArrowLeft size={14} aria-hidden="true" /> Back
              </button>
            )}
            <span className="codex-modal-cat">{resolved.categoryLabel}</span>
          </div>
          <div className="codex-modal-foot-right">
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopy}>
              {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
              {copied ? 'Copied' : 'Copy name'}
            </button>
            <button type="button" className="btn btn-primary btn-sm" onClick={onClose}>Close</button>
          </div>
        </div>
      ) : undefined}
    >
      {resolved?.body}
    </Modal>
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
    case 'materials': {
      const item = index.artModById.get(ref.id);
      return item ? buildMaterial(item) : null;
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

function StatGrid({ stats, accent }: { stats: NonNullable<Creature['baseStats']>; accent: string }) {
  const max = Math.max(stats.health, stats.attack, stats.intelligence, stats.defense, stats.speed, 1);
  return (
    <div className="codex-stats">
      {STAT_CELLS.map((cell) => {
        const value = stats[cell.key];
        return (
          <div className="codex-stat" key={cell.key}>
            <span className="codex-stat-label">{cell.label}</span>
            <span className="codex-stat-value">{formatNumber(value)}</span>
            <span className="codex-stat-bar">
              <span style={{ width: `${Math.max(8, Math.round((value / max) * 100))}%`, background: accent }} />
            </span>
          </div>
        );
      })}
      <div className="codex-stat codex-stat-total">
        <span className="codex-stat-label">Total</span>
        <span className="codex-stat-value">{formatNumber(stats.total)}</span>
        <span className="codex-stat-bar">
          <span style={{ width: '100%', background: 'linear-gradient(90deg, var(--gold), var(--gold-bright))' }} />
        </span>
      </div>
    </div>
  );
}

function buildCreature(c: Creature, data: AppData, index: DataIndexes, onFollow: FollowFn): ResolvedDetail {
  const trait = index.traitById.get(c.traitId) ?? data.traits.find((item) => item.name === c.traitName);
  const claims = getClaims(c);
  const body = (
    <div className="codex-detail">
      <div className="codex-detail-hero">
        <CreatureSprite name={c.name} sprite={c.sprite} klass={c.klass} size="xl" className="codex-detail-sprite" />
        <div className="codex-detail-hero-main">
          <div className="codex-badges">
            {c.klass ? <ClassBadge klass={c.klass} /> : <span className="mini-tag">Unlisted class</span>}
            {c.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
            <span className="mini-tag">{c.family} family</span>
          </div>
          <p className="codex-hero-line">
            <span>{c.race}</span>
            <span className="codex-dot" aria-hidden="true">·</span>
            <span>{c.family} family</span>
          </p>
          <p className="codex-hero-note">
            Innate trait <strong>{c.traitName || '—'}</strong>
            <span className="codex-dot" aria-hidden="true">·</span>
            Material <strong>{c.materialName || '—'}</strong>
          </p>
        </div>
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Base stats</DetailLabel>
        {c.hasStats && c.baseStats ? (
          <StatGrid stats={c.baseStats} accent={c.klass ? classColor(c.klass) : 'var(--gold)'} />
        ) : (
          <p className="codex-nostat">
            <Info size={15} aria-hidden="true" />
            Base stats are not documented for this creature in the 2.0 snapshot.
          </p>
        )}
      </section>

      <div className="codex-metagrid">
        <MetaCell label="Class" value={c.klass || 'Not listed'} />
        <MetaCell label="Race" value={c.race || '—'} />
        <MetaCell label="Family" value={c.family || '—'} />
        <MetaCell label="Trait material" value={c.materialName || '—'} />
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Innate trait</DetailLabel>
        {trait ? (
          <div className="codex-traitbox">
            <div className="codex-traitbox-head">
              <span className="codex-traitbox-name">{trait.name}</span>
              <span className="codex-badges">
                {trait.class ? <ClassBadge klass={trait.class} /> : <span className="mini-tag">Any class</span>}
                {trait.doesNotStack && <span className="mini-tag mini-red">No-stack</span>}
              </span>
            </div>
            <p className="codex-reading is-tight">{trait.text}</p>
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
              <span className="codex-traitbox-name">{c.traitName || 'No innate trait recorded'}</span>
            </div>
            <p className="codex-traitbox-note">The full trait text is not recorded in this snapshot.</p>
          </div>
        )}
      </section>

      {c.masteryTrait && (
        <section className="codex-detail-section">
          <DetailLabel icon={<Sparkles size={14} aria-hidden="true" />}>Mastery trait</DetailLabel>
          <p className="codex-mastery">{c.masteryTrait}</p>
        </section>
      )}

      <SourceSection claims={claims} />
    </div>
  );
  return {
    title: c.name,
    subtitle: `Creature · ${c.klass || 'class not listed'} · ${c.family} family`,
    categoryLabel: 'Creature',
    copyText: c.name,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Traits                                                               */
/* ------------------------------------------------------------------ */

function buildTrait(t: Trait, data: AppData, index: DataIndexes, onFollow: FollowFn): ResolvedDetail {
  const owner = t.creature ? index.creatureByName.get(normName(t.creature)) : undefined;
  const body = (
    <div className="codex-detail">
      <div className="codex-badges codex-badges-lead">
        {t.class ? <ClassBadge klass={t.class} /> : <span className="mini-tag">Any class</span>}
        {t.doesNotStack && <span className="mini-tag mini-red">No-stack</span>}
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Effect</DetailLabel>
        <p className="codex-reading">{t.text}</p>
        <TextConfidence value={t.textConfidence} />
      </section>

      <div className="codex-metagrid">
        <MetaCell label="Creature" value={t.creature || '—'} />
        <MetaCell label="Family" value={t.family || '—'} />
        <MetaCell label="Class" value={t.class || 'Any class'} />
        <MetaCell label="Trait material" value={t.materialName || '—'} />
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Available as</DetailLabel>
        {t.slots.length > 0 ? (
          <>
            <SlotTags slots={t.slots} long />
            {owner && (
              <div className="codex-follow-row">
                <button
                  type="button"
                  className="btn btn-gold btn-sm"
                  onClick={() => onFollow({ tab: 'creatures', id: owner.id })}
                >
                  Open {owner.name} <ArrowUpRight size={13} aria-hidden="true" />
                </button>
              </div>
            )}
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
            <span>No slot information is recorded for this trait.</span>
          </p>
        )}
      </section>

      <TagGroups tags={t.tags} />
      <SourceSection claims={getClaims(t)} />
    </div>
  );
  return {
    title: t.name,
    subtitle: `Trait · ${t.class || 'any class'}${t.creature ? ` · ${t.creature}` : ''}`,
    categoryLabel: 'Trait',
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
        <ClassBadge klass={s.klass} />
        {s.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
        <span className={`codex-charges${s.charges == null ? ' is-unknown' : ''}`}>
          {s.charges != null ? `${formatNumber(s.charges)} charges` : 'Charges not documented'}
        </span>
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Effect</DetailLabel>
        <p className="codex-reading">{s.text}</p>
        <TextConfidence value={s.textConfidence} />
      </section>

      <div className="codex-metagrid">
        <MetaCell label="Class" value={s.klass || '—'} />
        <MetaCell label="Charges" value={s.charges != null ? formatNumber(s.charges) : 'Not documented'} />
        <MetaCell label="Added in 2.0" value={s.isNew2_0 ? 'Yes' : 'No'} />
      </div>

      <TagGroups tags={s.tags} />
      <SourceSection claims={getClaims(s)} />
    </div>
  );
  return {
    title: s.name,
    subtitle: `Spell · ${s.klass}${s.charges != null ? ` · ${formatNumber(s.charges)} charges` : ''}`,
    categoryLabel: 'Spell',
    copyText: s.name,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Artifact materials                                                   */
/* ------------------------------------------------------------------ */

function buildMaterial(m: ArtifactMod): ResolvedDetail {
  const isStat = m.category === 'stat';
  const isTrick = m.category === 'trick';
  const categoryLabel = isStat ? 'Stat material' : isTrick ? 'Trick material' : `${titleCase(m.category)} material`;
  const slotLabel = `${titleCase(m.slotType)} slot`;
  const body = (
    <div className="codex-detail">
      <div className="codex-badges codex-badges-lead">
        <span className={`mini-tag ${isStat ? 'mini-gold' : isTrick ? 'mini-violet' : ''}`}>{categoryLabel}</span>
        <span className="mini-tag">{slotLabel}</span>
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Effect</DetailLabel>
        <p className="codex-reading">{m.text}</p>
      </section>

      <div className="codex-metagrid">
        <MetaCell label="Category" value={categoryLabel} />
        <MetaCell label="Slot" value={slotLabel} />
        <MetaCell label="Material" value={m.materialName || '—'} />
      </div>

      {m.stats.length > 0 && (
        <section className="codex-detail-section">
          <DetailLabel>Stats</DetailLabel>
          <div className="codex-tag-values">
            {m.stats.map((stat) => <span className="codex-tag" key={stat}>{stat}</span>)}
          </div>
        </section>
      )}

      <SourceSection claims={getClaims(m)} />
    </div>
  );
  return {
    title: m.name,
    subtitle: `Artifact material · ${categoryLabel} · ${slotLabel}`,
    categoryLabel: 'Artifact material',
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
          <span className="eyebrow">Gem property</span>
          <p className="codex-gem-hero-line">
            {g.materialName}
            <span className="codex-dot" aria-hidden="true">·</span>
            {g.god || 'God not listed'}
          </p>
        </div>
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Effect</DetailLabel>
        <p className="codex-reading">{g.text}</p>
      </section>

      <div className="codex-metagrid">
        <MetaCell label="Jewel material" value={g.materialName || '—'} />
        <MetaCell label="God" value={g.god || 'Not listed'} />
      </div>

      <SourceSection claims={getClaims(g)} />
    </div>
  );
  return {
    title: g.name,
    subtitle: `Gem property · ${g.materialName}${g.god ? ` · ${g.god}` : ''}`,
    categoryLabel: 'Gem property',
    copyText: g.name,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Relics                                                               */
/* ------------------------------------------------------------------ */

function buildRelic(r: Relic, data: AppData): ResolvedDetail {
  const rules = data.rules.relicRules;
  const body = (
    <div className="codex-detail">
      <div className="codex-relic-headline">
        <p className="codex-relic-fulltitle">{r.title}</p>
        <div className="codex-badges">
          <span className="mini-tag mini-gold">{r.statBonus} bonus</span>
          <span className="mini-tag">God · {r.god}</span>
          <span className="mini-tag">{r.ranks.length} rank effects</span>
        </div>
      </div>

      <div className="codex-metagrid">
        <MetaCell label="God" value={r.god || '—'} />
        <MetaCell label="Stat bonus" value={`${r.statBonus} · +${formatNumber(rules.statBonusPerRankPct)}% per rank`} />
        <MetaCell
          label="Rank effects"
          value={r.ranks.length > 0 ? `${r.ranks.length} steps · ranks ${r.ranks[0].rank}–${r.ranks[r.ranks.length - 1].rank}` : '—'}
        />
      </div>

      <section className="codex-detail-section">
        <DetailLabel icon={<Crown size={14} aria-hidden="true" />}>Rank effects</DetailLabel>
        <ol className="codex-ranks">
          {r.ranks.map((rank) => (
            <li className="codex-rank" key={rank.rank}>
              <span className="codex-rank-medallion" aria-hidden="true"><i>Rank</i><b>{rank.rank}</b></span>
              <p className="codex-rank-text"><span className="sr-only">Rank {rank.rank}: </span>{rank.text}</p>
            </li>
          ))}
        </ol>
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

      <SourceSection claims={getClaims(r)} />
    </div>
  );
  return {
    title: r.name,
    subtitle: `Relic · ${r.god} · ${r.statBonus} bonus`,
    categoryLabel: 'Relic',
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
        <span className="codex-spec-stamp is-large" aria-hidden="true">{specStamp(spec)}</span>
        <div className="codex-spec-hero-main">
          <div className="codex-badges">
            {spec.isNew2_0 && <span className="mini-tag mini-gold">New in 2.0</span>}
            {spec.isChallenge && <span className="mini-tag mini-red">Challenge</span>}
            {spec.starterAllowed
              ? <span className="mini-tag mini-green">Starter-eligible</span>
              : <span className="mini-tag">Not starter-eligible</span>}
          </div>
          <p className="codex-spec-hero-meta">
            {spec.abbreviation && <span>Abbreviation <strong>{spec.abbreviation}</strong></span>}
            {spec.abbreviation && <span className="codex-dot" aria-hidden="true">·</span>}
            <span>{perks.length} {perks.length === 1 ? 'perk' : 'perks'} in the tree</span>
          </p>
        </div>
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Description</DetailLabel>
        <p className="codex-reading">{spec.description}</p>
      </section>

      <div className="codex-metagrid">
        <MetaCell label="Abbreviation" value={spec.abbreviation || (spec.isNew2_0 ? 'Not printed (new in 2.0)' : '—')} />
        <MetaCell label="Perks in tree" value={formatNumber(perks.length)} />
        <MetaCell label="Starter-eligible" value={spec.starterAllowed ? 'Yes' : 'No'} />
        <MetaCell label="Added in 2.0" value={spec.isNew2_0 ? 'Yes' : 'No'} />
      </div>

      {spec.unlockText && (
        <p className="codex-note">
          <ScrollText size={14} aria-hidden="true" />
          <span>{spec.unlockText}</span>
        </p>
      )}

      <SourceSection claims={getClaims(spec)} />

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
                <p className="codex-perk-item-text">{perk.text}</p>
              </article>
            ))}
          </div>
        ) : (
          <p className="codex-note">
            <Info size={14} aria-hidden="true" />
            <span>No perks are recorded for this specialization.</span>
          </p>
        )}
      </section>
    </div>
  );
  return {
    title: spec.name,
    subtitle: `Specialization${spec.abbreviation ? ` · ${spec.abbreviation}` : spec.isNew2_0 ? ' · New in 2.0' : ''}`,
    categoryLabel: 'Specialization',
    copyText: spec.name,
    body,
  };
}

/* ------------------------------------------------------------------ */
/* Perks                                                                */
/* ------------------------------------------------------------------ */

function buildPerk(p: Perk): ResolvedDetail {
  const fullCost = p.ranks * p.costPerRank;
  const body = (
    <div className="codex-detail">
      <div className="codex-badges codex-badges-lead">
        <PerkBadges perk={p} verbose />
        <span className="mini-tag codex-cost">{perkRankLabel(p)}</span>
      </div>

      <section className="codex-detail-section">
        <DetailLabel>Effect</DetailLabel>
        <p className="codex-reading">{p.text}</p>
      </section>

      <div className="codex-metagrid">
        <MetaCell label="Specialization" value={p.specName} />
        <MetaCell label="Ranks" value={formatNumber(p.ranks)} />
        <MetaCell label="Cost per rank" value={formatNumber(p.costPerRank)} />
        <MetaCell label="Full cost" value={formatNumber(fullCost)} />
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
      {!p.ascension && !p.anointmentEligible && !p.anointmentExcludedBy2_0 && (
        <p className="codex-note is-warn">
          <Info size={14} aria-hidden="true" />
          <span>
            {p.name} cannot be equipped as an Anointment. It is a {p.specName} capstone perk (Royal&apos;s Master
            of All raises the Anointment cap by 10 and is itself not Anointment-eligible).
          </span>
        </p>
      )}

      <TagGroups tags={p.tags} />
      <SourceSection claims={getClaims(p)} />
    </div>
  );
  return {
    title: p.name,
    subtitle: `Perk · ${p.specName} specialization`,
    categoryLabel: 'Perk',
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
          : <span className="mini-tag">Some tier counts unlisted</span>}
      </div>
      <div className="codex-card-detail-tiers">
        {set.tiers.map((tier) => (
          <div className="codex-tier is-detail" key={tier.tier}>
            <span className="codex-tier-stamp" aria-hidden="true">
              <b>{tier.required > 0 ? formatNumber(tier.required) : '—'}</b>
              <i>{tier.required > 0 ? 'cards' : 'unlisted'}</i>
            </span>
            <div className="codex-tier-body">
              <span className="codex-tier-label">
                {tierLabel(tier.tier)}{tier.required > 0 ? ` · ${formatNumber(tier.required)} cards needed` : ' · count unlisted'}
              </span>
              <p className="codex-reading is-tight">{tier.text}</p>
            </div>
          </div>
        ))}
      </div>
      <SourceSection claims={getClaims(set)} />
    </div>
  );
  return {
    title: set.family,
    subtitle: `Card set · ${set.tiers.length} tiers`,
    categoryLabel: 'Card set',
    copyText: set.family,
    body,
  };
}
