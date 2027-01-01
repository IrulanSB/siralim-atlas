import React, { useMemo } from 'react';
import type { ReactNode } from 'react';
import {
  BookOpen, ClipboardPaste, Copy, Eye, Footprints, Gem, HardHat, Hammer, Layers, Plus, ScrollText, Shield, Sparkles, Sword, Trash2, Trophy, Wand2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { AppData, Build, DataIndexes, ValidationIssue } from '../../lib/types';
import type { MaximizeOptionId } from '../../lib/maximize';
import {
  activePerkPoints, anointmentCap, artifactTierRules, gemSlotCount, relicCostTotal, specPerks,
} from '../../lib/build';
import { selectedPerksInOrder } from '../../lib/perkOrder';
import { formatNumber } from '../../lib/format';
import { GameIcon } from '../../components/GameIcon';
import { CreatureSprite } from '../../components/ui';
import { hasGameIcon } from '../../lib/gameIcons';
import { MACRO_LABELS } from '../../data/macroReference';
import { MACRO_MAX_LINES, addMacro, newMacroId, renderMacroLine } from '../../lib/macros';
import { sameBuildForWorkbench } from '../../lib/buildFingerprint';
import { specMeta } from './specChooserHelpers';
import type { SlotTools } from './SlotMore';
import type { BoxFocus, BoxKind, MaxPulse, OpenPicker, PatchSlot } from './types';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuDelegation, type ContextMenuEntry,
} from '../../components/ContextMenu';
import { spatialNeighbor, type SpatialDirection } from '../../lib/contextMenu';
import './teamWorkspace.css';

export interface TeamWorkspaceProps {
  build: Build;
  data: AppData;
  index: DataIndexes;
  issues: ValidationIssue[];
  onUpdate: (updater: (b: Build) => Build, message?: string) => void;
  onOpenPicker: OpenPicker;
  onOpenChecks: () => void;
  patchSlot: PatchSlot;
  tools: SlotTools;
  /** Currently selected roster slot; its gear boxes render in the grouped panel. */
  activeSlot: number;
  /**
   * Live read-only preview of the unsaved Spec & Perks draft. Used only by the Spec & Perks box
   * so its meters/ranked rows/Anointments reflect the open editor before Save; never persisted.
   */
  specPreview?: Build | null;
  /** Selected visual box (highlighted in the grid; its detail is open in the Inspector). */
  selectedBox?: BoxFocus | null;
  /** Open a box's detail/editor in the right-rail Inspector (never defaults to Spec & Perks). */
  onFocusBox?: (box: BoxKind, itemId?: string | null) => void;
  onRunMax?: (actionId: MaximizeOptionId, slotIndex?: number) => void;
  maxPulse?: MaxPulse | null;
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];
const TYPE_ICONS: Record<string, LucideIcon> = {
  helmet: HardHat,
  sword: Sword,
  staff: Wand2,
  shield: Shield,
  boots: Footprints,
};

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

interface BoxShellProps {
  box: BoxKind;
  title: string;
  selected: boolean;
  onOpen?: () => void;
  anchor?: string;
  className?: string;
  /** Non-interactive visual summary shown inside the clickable box button. */
  summary: ReactNode;
}

function BoxShell({
  box, title, selected, onOpen, anchor, className = '', summary,
}: BoxShellProps) {
  return (
    <article
      className={`wb-box is-${box}${selected ? ' is-selected' : ''}${className ? ` ${className}` : ''}`}
      data-box={box}
      data-wb-anchor={anchor ?? box}
    >
      <button
        type="button"
        className="wb-box-main"
        onClick={onOpen}
        aria-pressed={selected}
        aria-label={`${title} — open in Inspector`}
      >
        <span className="wb-box-body">{summary}</span>
      </button>
    </article>
  );
}

/** Dashed placeholder tile shown inside empty boxes (fills the whole click target). */
function BoxEmpty({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <span className="wb-box-empty">
      <span className="wb-box-empty-ico" aria-hidden="true">{icon}</span>
      <strong>{label}</strong>
    </span>
  );
}

// ---------------------------------------------------------------------------
// Build-wide — Spec & Perks (last box)
// ---------------------------------------------------------------------------

const SPEC_SHOWN_PERKS = 4;

function SpecBox({ build, previewBuild, data, index, selected, onFocus }: {
  build: Build; previewBuild?: Build | null; data: AppData; index: DataIndexes; selected: boolean; onFocus?: () => void;
}) {
  const shownBuild = previewBuild ?? build;
  const spec = shownBuild.specializationId ? index.specById.get(shownBuild.specializationId) ?? null : null;
  const meta = spec ? specMeta(spec.id) : null;
  const perks = useMemo(() => specPerks(shownBuild, data), [shownBuild, data]);
  const points = useMemo(() => activePerkPoints(shownBuild, data), [shownBuild, data]);
  const ranked = useMemo(() => selectedPerksInOrder(shownBuild, data), [shownBuild, data]);
  const cap = anointmentCap(shownBuild, data);
  const anointed = Array.isArray(shownBuild.anointments) ? shownBuild.anointments.length : 0;
  const capSegments = Math.max(cap, anointed, 1);
  const ascensionPerks = useMemo(() => perks.filter((p) => p.ascension), [perks]);
  const ascensionMax = ascensionPerks.reduce((n, p) => n + Math.max(1, Math.round(p.ranks)), 0);
  const ascensionRank = ascensionPerks.reduce((n, p) => n + (points.ranks[p.id] ?? 0), 0);
  const shown = ranked.slice(0, SPEC_SHOWN_PERKS);
  const moreRanked = ranked.length - shown.length;
  // Hide zero-value counters until non-zero; the Anointments meter still appears when Anointments
  // are equipped even if no perks are ranked yet (e.g. live draft preview).
  const showAnointMeter = anointed > 0;
  const showAscensionMeter = ascensionMax > 0 && ascensionRank > 0;
  const hasMeters = showAnointMeter || showAscensionMeter;
  const subline = spec
    ? `${points.spent} pts${ranked.length > 0 ? ` · ${ranked.length}/${perks.length} perks ranked` : ''}${meta ? ` · ${meta.tags[0]}` : ''}`
    : '';

  return (
    <BoxShell
      box="spec"
      title="Spec & Perks"
      selected={selected}
      onOpen={onFocus}
      summary={spec ? (
        <>
          <span className="wb-box-spec">
            <span className="wb-box-spec-seal" aria-hidden="true">
              <GameIcon kind="spec" id={spec.id} size={24} animate="none" decorative />
            </span>
            <span className="wb-box-spec-id">
              <span className="wb-box-lead">{spec.name}</span>
              <span className="wb-box-sub">{subline}</span>
            </span>
          </span>
          {hasMeters ? (
            <span className="wb-spec-meters">
              {showAnointMeter ? (
                <span className="wb-spec-meter is-violet">
                  <span className="wb-spec-meter-k">Anointments</span>
                  <span className="wb-spec-meter-bar" aria-hidden="true">
                    {Array.from({ length: capSegments }, (_, i) => (
                      <i key={i} className={i < anointed ? 'is-on' : ''} />
                    ))}
                  </span>
                  <span className="wb-spec-meter-v">{anointed}/{cap} cap</span>
                </span>
              ) : null}
              {showAscensionMeter ? (
                <span className="wb-spec-meter is-gold">
                  <span className="wb-spec-meter-k">Ascension</span>
                  <span className="wb-spec-meter-bar" aria-hidden="true">
                    {Array.from({ length: ascensionMax }, (_, i) => (
                      <i key={i} className={i < ascensionRank ? 'is-on' : ''} />
                    ))}
                  </span>
                  <span className="wb-spec-meter-v">{ascensionRank}/{ascensionMax}</span>
                </span>
              ) : null}
            </span>
          ) : null}
          {ranked.length > 0 ? (
            <>
              <span className="wb-spec-rows">
                {shown.map(({ perk, rank }) => {
                  const isAnointed = shownBuild.anointments.includes(perk.id);
                  const max = Math.max(1, Math.round(perk.ranks));
                  const pct = Math.max(0, Math.min(100, Math.round((rank / max) * 100)));
                  return (
                    <span
                      key={perk.id}
                      className={`wb-spec-row${isAnointed ? ' is-anointed' : ''}`}
                      data-perk-id={perk.id}
                    >
                      <i className={`wb-spec-an-mark${isAnointed ? ' is-on' : ''}`} aria-hidden="true" />
                      <span className="wb-spec-row-name">{perk.name}</span>
                      <span className="wb-spec-rank">
                        {max <= 5 ? (
                          <span className="wb-spec-pips" aria-hidden="true">
                            {Array.from({ length: max }, (_, i) => (
                              <i key={i} className={i < rank ? 'is-on' : ''} />
                            ))}
                          </span>
                        ) : (
                          <span className="wb-spec-rankbar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
                        )}
                        <b className="wb-spec-rank-n">{rank}/{max}</b>
                      </span>
                    </span>
                  );
                })}
              </span>
              {moreRanked > 0 ? (
                <span className="wb-spec-foot">
                  <span className="wb-spec-more">+{moreRanked}</span>{' '}
                  <span className="wb-spec-more-note">more ranked</span>
                </span>
              ) : null}
            </>
          ) : (
            <span className="wb-box-chips">
              <span className="wb-box-chip is-muted">No perks ranked</span>
            </span>
          )}
        </>
      ) : (
        <BoxEmpty icon={<Sparkles size={18} />} label="No specialization" />
      )}
    />
  );
}

// ---------------------------------------------------------------------------
// Loadout — Artifact, Netherstone, Spell Gems
// ---------------------------------------------------------------------------

function ArtifactBox({ build, index, data, slotIndex, selected, onFocus }: {
  build: Build; index: DataIndexes; data: AppData; slotIndex: number; selected: boolean; onFocus?: () => void;
}) {
  const slot = build.party[slotIndex];
  const art = slot?.artifact;
  const tierRules = artifactTierRules(data);
  const artType = art?.typeId ? index.artifactTypeById.get(art.typeId) ?? null : null;
  const TypeIcon = artType ? TYPE_ICONS[artType.id] ?? Shield : Hammer;
  const trait = slot?.artifactTraitId ? index.traitById.get(slot.artifactTraitId) ?? null : null;
  const spell = art?.spellSlotId ? index.spellById.get(art.spellSlotId) ?? null : null;
  const modIcon = (modId: string | null | undefined) => {
    const mod = modId ? index.artModById.get(modId) ?? null : null;
    if (!mod) return null;
    if (mod.category === 'stat' && mod.stats[0] && hasGameIcon('stat', mod.stats[0])) {
      return <GameIcon kind="stat" id={mod.stats[0]} size={12} decorative />;
    }
    if (mod.materialName && hasGameIcon('material', mod.materialName)) {
      return <GameIcon kind="material" id={mod.materialName} size={12} decorative />;
    }
    return null;
  };
  const summaryChips: { key: string; text: string; icon?: React.ReactNode; tone?: string; anchor?: string }[] = [
    ...(art?.statSlots ?? []).map((id, i) => (id ? {
      key: `stat-${i}`,
      text: `Stat ${i + 1}: ${index.artModById.get(id)?.name ?? 'Unknown'}`,
      icon: modIcon(id),
    } : null)),
    ...(art?.trickSlots ?? []).map((id, i) => (id ? {
      key: `trick-${i}`,
      text: `Trick ${i + 1}: ${index.artModById.get(id)?.name ?? 'Unknown'}`,
      icon: modIcon(id),
    } : null)),
    trait ? {
      key: 'trait',
      text: `Trait: ${trait.name}`,
      icon: trait.materialName && hasGameIcon('material', trait.materialName)
        ? <GameIcon kind="material" id={trait.materialName} size={12} decorative />
        : null,
      tone: 'violet',
      anchor: 'artifactTrait',
    } : null,
    spell ? {
      key: 'spell',
      text: `Spell: ${spell.name}`,
      icon: <GameIcon kind="class" id={spell.klass || 'unknown'} size={12} decorative />,
      tone: 'gold',
    } : null,
  ].filter(Boolean) as { key: string; text: string; icon?: React.ReactNode; tone?: string; anchor?: string }[];

  return (
    <BoxShell
      box="artifact"
      title="Artifact"
      selected={selected}
      onOpen={onFocus}
      summary={artType || summaryChips.length > 0 ? (
        <>
          <span className="wb-box-lead-row">
            <span className="wb-box-arttype">
              <span className="wb-box-arttype-ico" aria-hidden="true"><TypeIcon size={16} /></span>
              <span className="wb-box-lead">{artType?.name ?? 'Artifact'}</span>
            </span>
            {artType ? <span className="wb-box-badge is-gold">{artType.proc}% on {artType.trigger.toLowerCase()}</span> : null}
            {art?.extraUpgrade ? <span className="wb-box-badge">post-{tierRules.netherTier}</span> : null}
          </span>
          {artType ? <span className="wb-box-sub">base {artType.stat}</span> : null}
          {summaryChips.length > 0 ? (
            <span className="wb-box-chips">
              {summaryChips.slice(0, 5).map((chip) => (
                <span
                  key={chip.key}
                  className={`wb-box-chip${chip.tone ? ` is-${chip.tone}` : ''}`}
                  data-wb-anchor={chip.anchor}
                >
                  {chip.icon}{chip.text}
                </span>
              ))}
              {summaryChips.length > 5 ? <span className="wb-box-chip is-more">+{summaryChips.length - 5}</span> : null}
            </span>
          ) : artType ? (
            <span className="wb-box-sub">No materials yet</span>
          ) : null}
        </>
      ) : (
        <BoxEmpty icon={<Hammer size={18} />} label="No Artifact planned" />
      )}
    />
  );
}

function SlotPips({ count, max }: { count: number; max: number }) {
  const safeMax = Math.max(1, max);
  return (
    <span className="wb-pips" aria-hidden="true">
      {Array.from({ length: safeMax }, (_, i) => (
        <span key={i} className={`wb-pip${i < count ? ' is-on' : ''}`} />
      ))}
    </span>
  );
}

function NetherBox({ build, index, data, slotIndex, selected, onFocus }: {
  build: Build; index: DataIndexes; data: AppData; slotIndex: number; selected: boolean; onFocus?: () => void;
}) {
  const slot = build.party[slotIndex];
  const nether = slot?.nether;
  const rules = data.rules.netherStoneRules;
  const maxExtra = Math.max(0, Math.min(8, Math.round(Number.isFinite(rules.estimatedMaxSpellSlots) ? rules.estimatedMaxSpellSlots : 8)));
  const traits = (nether?.traitIds ?? []).map((id) => (id ? index.traitById.get(id) ?? null : null)).filter(Boolean);
  const spells = (nether?.spellIds ?? []).map((id) => (id ? index.spellById.get(id) ?? null : null)).filter(Boolean);
  const extra = Math.max(0, Math.min(maxExtra, nether?.extraGemSlots ?? 0));
  const on = !!nether?.enabled;
  const countParts = [
    traits.length > 0 ? `${traits.length} trait${traits.length === 1 ? '' : 's'}` : null,
    spells.length > 0 ? `${spells.length} spell${spells.length === 1 ? '' : 's'}` : null,
  ].filter(Boolean);

  return (
    <BoxShell
      box="nether"
      title="Netherstone"
      selected={selected}
      onOpen={onFocus}
      summary={on ? (
        <>
          {countParts.length > 0 ? (
            <span className="wb-box-lead">{countParts.join(' · ')}</span>
          ) : null}
          {traits.length > 0 ? (
            <span className="wb-box-list">
              {traits.slice(0, 3).map((t, i) => (
                <span className="wb-box-row is-tile" key={`${t!.id}-${i}`}>
                  <GameIcon kind="material" id={t!.materialId || t!.id} size={12} decorative />
                  <span className="wb-box-row-name">{t!.name}</span>
                  {t!.doesNotStack ? <span className="mini-tag mini-warning">NS</span> : null}
                </span>
              ))}
            </span>
          ) : null}
          {spells.length > 0 ? (
            <span className="wb-box-list">
              {spells.slice(0, 3).map((s, i) => (
                <span className="wb-box-row is-tile" key={`${s!.id}-${i}`}>
                  <GameIcon kind="class" id={s!.klass || 'unknown'} size={12} decorative />
                  <span className="wb-box-row-name">{s!.name}</span>
                  {s!.isNew2_0 ? <span className="mini-tag mini-gold">2.0</span> : null}
                </span>
              ))}
            </span>
          ) : null}
          {extra > 0 ? (
            <span className="wb-box-pips-row">
              <span className="wb-box-kicker">Extra</span>
              <SlotPips count={extra} max={maxExtra} />
              <span className="wb-box-pip-count">{extra} / {maxExtra}</span>
            </span>
          ) : countParts.length === 0 ? (
            <span className="wb-box-chips">
              <span className="wb-box-chip is-muted">No traits, spells or extra slots</span>
            </span>
          ) : null}
        </>
      ) : (
        <BoxEmpty icon={<Sparkles size={18} />} label="Netherstone off" />
      )}
    />
  );
}

function GemsBox({ build, index, data, slotIndex, selected, onFocus }: {
  build: Build; index: DataIndexes; data: AppData; slotIndex: number; selected: boolean; onFocus?: () => void;
}) {
  const slot = build.party[slotIndex];
  const total = slot ? gemSlotCount(slot, data, index, build, slotIndex) : 0;
  const gems = slot?.gems ?? [];
  const filledGems = gems.map((g, gi) => ({ gi, spell: g.spellId ? index.spellById.get(g.spellId) ?? null : null, tier: g.tier }))
    .filter((row) => row.spell);
  const filled = filledGems.length;
  const rows = filledGems.slice(0, 4);

  return (
    <BoxShell
      box="gems"
      title="Spell Gems"
      selected={selected}
      onOpen={onFocus}
      summary={(
        <>
          {filled > 0 ? (
            <>
              <span className="wb-box-lead-row">
                <span className="wb-box-lead">{filled} of {total} Spell Gem slot{total === 1 ? '' : 's'} socketed</span>
                {gems.length > total ? <span className="wb-box-badge is-warn">+{gems.length - total} overflow</span> : null}
              </span>
              <span className="wb-box-list">
                {rows.map((row) => (
                  <span className="wb-box-row is-tile" key={row.gi}>
                    <GameIcon kind="class" id={row.spell?.klass || 'unknown'} size={12} decorative />
                    <span className="wb-box-row-name">{row.spell?.name ?? 'Unknown spell'}</span>
                    <span className="wb-box-row-side">T{row.tier}{row.spell?.isNew2_0 ? ' · 2.0' : ''}</span>
                  </span>
                ))}
                {filled > rows.length ? (
                  <span className="wb-box-row wb-box-row-more">+{filled - rows.length} more gem{filled - rows.length === 1 ? '' : 's'}</span>
                ) : null}
              </span>
            </>
          ) : (
            <BoxEmpty icon={<Gem size={18} />} label="No Spell Gems socketed" />
          )}
          {filled > 0 ? (
            <span className="wb-box-pips-row">
              <span className="wb-box-kicker">Slots</span>
              <SlotPips count={filled} max={Math.max(total, filled)} />
              <span className="wb-box-pip-count">{filled} / {total}</span>
            </span>
          ) : null}
        </>
      )}
    />
  );
}

// ---------------------------------------------------------------------------
// Group 3 — Build-wide
// ---------------------------------------------------------------------------

function RelicsBox({ build, data, index, selected, onFocus }: {
  build: Build; data: AppData; index: DataIndexes; selected: boolean; onFocus?: () => void;
}) {
  const planned = build.relics.filter((r) => r.relicId);
  const total = build.relics.reduce((sum, rp) => sum + (rp.relicId ? relicCostTotal(rp.rank, data).total : 0), 0);
  const relicPlanRow = (rp: Build['relics'][number]) => {
    const relic = rp.relicId ? index.relicById.get(rp.relicId) ?? null : null;
    const bearerSlot = rp.bearer != null && rp.bearer >= 0 && rp.bearer < build.party.length ? build.party[rp.bearer] : null;
    const bearerCreature = bearerSlot?.creatureId ? index.creatureById.get(bearerSlot.creatureId) ?? null : null;
    const bearerLabel = rp.bearer == null
      ? 'Unattuned'
      : rp.bearer < 0 || rp.bearer > 5
        ? `Invalid slot (${rp.bearer})`
        : `Slot ${pad2(rp.bearer + 1)} — ${bearerCreature?.name ?? 'Empty'}`;
    return {
      relic,
      bearerCreature,
      bearerLabel,
      rank: Math.max(1, Math.min(100, Math.round(rp.rank || 1))),
    };
  };
  return (
    <BoxShell
      box="relics"
      title="Relics"
      selected={selected}
      onOpen={onFocus}
      anchor="relics"
      summary={planned.length > 0 ? (
        <>
          <span className="wb-box-tiles">
            {planned.slice(0, 3).map((rp) => {
              const { relic, bearerCreature, bearerLabel, rank } = relicPlanRow(rp);
              return (
                <span className="wb-box-tile" key={rp.id}>
                  <span className="wb-box-tile-ico" aria-hidden="true">
                    <GameIcon kind="relic" id={relic?.id ?? rp.relicId ?? 'relic'} size={20} />
                  </span>
                  <span className="wb-box-tile-main">
                    <span className="wb-box-tile-name">{relic?.name ?? 'Unknown Relic'}</span>
                    <span className="wb-box-tile-sub">
                      <span className="wb-box-rank-pill">R{rank}</span>
                      <span className="wb-box-bearer">
                        {bearerCreature ? (
                          <CreatureSprite
                            name={bearerCreature.name}
                            sprite={bearerCreature.sprite}
                            klass={bearerCreature.klass}
                            size="xs"
                          />
                        ) : null}
                        <span>{bearerLabel}</span>
                      </span>
                    </span>
                  </span>
                  <span className="wb-box-tile-side">{formatNumber(relicCostTotal(rp.rank, data).total)} Piety</span>
                </span>
              );
            })}
            {planned.length > 3 ? <span className="wb-box-row-more">+{planned.length - 3} more</span> : null}
          </span>
          <span className="wb-box-sub">{formatNumber(total)} Piety total</span>
        </>
      ) : (
        <BoxEmpty icon={<Trophy size={18} />} label="No Relics planned" />
      )}
    />
  );
}

function CardsBox({ build, index, selected, onFocus }: {
  build: Build; index: DataIndexes; selected: boolean; onFocus?: () => void;
}) {
  const entries = Object.entries(build.cardTargets).filter(([, tier]) => (tier ?? 0) > 0);
  return (
    <BoxShell
      box="cards"
      title="Cards"
      selected={selected}
      onOpen={onFocus}
      anchor="cards"
      summary={entries.length > 0 ? (
        <span className="wb-box-tiles">
          {entries.slice(0, 3).map(([cid, tier]) => {
            const set = index.cardById.get(cid);
            const safeTier = Math.max(0, Math.min(3, Math.round(tier ?? 0)));
            return (
              <span className="wb-box-tile" key={cid}>
                <span className="wb-box-tile-ico" aria-hidden="true">
                  <GameIcon kind="emblem" id="card" size={18} />
                </span>
                <span className="wb-box-tile-main">
                  <span className="wb-box-tile-name">{set?.family ?? 'Unknown card set'}</span>
                  <span className="wb-box-tile-sub">
                    Tier {ROMAN[safeTier] ?? safeTier}
                    {set ? ` · ${set.tiers.map((t) => (t.required > 0 ? t.required : '—')).join('/')} cards` : ''}
                  </span>
                </span>
                <span className="wb-box-tier-chips" aria-hidden="true">
                  {[1, 2, 3].map((i) => (
                    <span key={i} className={`wb-box-tier-chip${i <= safeTier ? ' is-on' : ''}`}>{ROMAN[i]}</span>
                  ))}
                </span>
              </span>
            );
          })}
          {entries.length > 3 ? <span className="wb-box-row-more">+{entries.length - 3} more</span> : null}
        </span>
      ) : (
        <BoxEmpty icon={<Layers size={18} />} label="No card sets targeted" />
      )}
    />
  );
}

function GuildsBox({ build, data, selected, onFocus }: {
  build: Build; data: AppData; selected: boolean; onFocus?: () => void;
}) {
  const entries = Object.entries(build.guildTargets).filter(([, rank]) => (rank ?? 0) > 0);
  return (
    <BoxShell
      box="guilds"
      title="Guilds"
      selected={selected}
      onOpen={onFocus}
      anchor="guilds"
      summary={entries.length > 0 ? (
        <span className="wb-box-tiles">
          {entries.slice(0, 3).map(([gid, rank]) => {
            const guild = data.reference.guilds.find((g) => g.id === gid);
            const safeRank = Math.max(0, Math.min(50, Math.round(rank ?? 0)));
            const currency = (guild?.currency ?? 'chaos').toLowerCase();
            return (
              <span className="wb-box-tile" key={gid}>
                <span className="wb-box-tile-ico" aria-hidden="true">
                  <GameIcon kind="resource" id={currency} size={18} />
                </span>
                <span className="wb-box-tile-main">
                  <span className="wb-box-tile-name">{guild?.name ?? 'Unknown Guild'}</span>
                  <span className="wb-box-tile-sub">{guild?.currency ?? '—'} · rank {safeRank} / 50</span>
                  <span className="wb-box-rankbar" aria-hidden="true">
                    <i style={{ width: `${(safeRank / 50) * 100}%` }} />
                  </span>
                </span>
                <span className="wb-box-tier-chip is-on">R{safeRank}</span>
              </span>
            );
          })}
          {entries.length > 3 ? <span className="wb-box-row-more">+{entries.length - 3} more</span> : null}
        </span>
      ) : (
        <BoxEmpty icon={<Shield size={18} />} label="No Guild targets" />
      )}
    />
  );
}

function MacrosBox({ build, data, index, selected, onFocus }: {
  build: Build; data: AppData; index: DataIndexes; selected: boolean; onFocus?: () => void;
}) {
  const macros = build.macros ?? [];
  const preview = macros.slice(0, 3).map((macro) => {
    const first = macro.lines[0] ? renderMacroLine(macro.lines[0], { data, index }) : null;
    return {
      id: macro.id,
      name: macro.name.trim() || MACRO_LABELS.title.text,
      lineCount: macro.lines.length,
      preview: first ? first.text : MACRO_LABELS.emptyMacro.text,
    };
  });
  return (
    <BoxShell
      box="macros"
      title={MACRO_LABELS.title.text}
      selected={selected}
      onOpen={onFocus}
      anchor="macros"
      summary={macros.length > 0 ? (
        <>
          <span className="wb-box-lead">{macros.length} macro{macros.length === 1 ? '' : 's'} saved</span>
          <span className="wb-box-tiles">
            {preview.map((row) => (
              <span className="wb-box-tile" key={row.id}>
                <span className="wb-box-tile-ico" aria-hidden="true"><ScrollText size={14} /></span>
                <span className="wb-box-tile-main">
                  <span className="wb-box-tile-name">{row.name}</span>
                  <span className="wb-box-tile-sub">{row.lineCount} / {MACRO_MAX_LINES} lines · {row.preview}</span>
                </span>
              </span>
            ))}
            {macros.length > preview.length ? (
              <span className="wb-box-row-more">+{macros.length - preview.length} more</span>
            ) : null}
          </span>
        </>
      ) : (
        <BoxEmpty icon={<ScrollText size={18} />} label="No macros saved" />
      )}
    />
  );
}

function BuildNotesBox({ build, selected, onFocus }: {
  build: Build; selected: boolean; onFocus?: () => void;
}) {
  const chars = build.notes.trim().length;
  return (
    <BoxShell
      box="notes"
      title="Build notes"
      selected={selected}
      onOpen={onFocus}
      anchor="notes"
      summary={chars > 0 ? (
        <span className="wb-box-note-preview">{build.notes.trim()}</span>
      ) : (
        <BoxEmpty icon={<BookOpen size={18} />} label="No build notes" />
      )}
    />
  );
}

// ---------------------------------------------------------------------------
// Workspace root
// ---------------------------------------------------------------------------

function sameBoxFocus(a?: BoxFocus | null, b?: BoxFocus | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.box === b.box && a.slotIndex === b.slotIndex && (a.itemId ?? null) === (b.itemId ?? null);
}

function sameMaxPulse(a?: MaxPulse | null, b?: MaxPulse | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.actionId === b.actionId && a.seq === b.seq && a.slotIndex === b.slotIndex;
}

function areTeamWorkspacePropsEqual(prev: TeamWorkspaceProps, next: TeamWorkspaceProps): boolean {
  if (!sameBuildForWorkbench(prev.build, next.build)) return false;
  if ((prev.specPreview ?? null) !== (next.specPreview ?? null)) return false;
  if (prev.data !== next.data || prev.index !== next.index) return false;
  if (prev.activeSlot !== next.activeSlot) return false;
  if (!sameBoxFocus(prev.selectedBox, next.selectedBox)) return false;
  if (!sameMaxPulse(prev.maxPulse, next.maxPulse)) return false;
  if (prev.tools.clipboard.gear !== next.tools.clipboard.gear) return false;
  if (prev.tools.clipboard.slot !== next.tools.clipboard.slot) return false;
  if ((prev.tools.clipboardLabel ?? null) !== (next.tools.clipboardLabel ?? null)) return false;
  return true;
}

function TeamWorkspaceComponent({
  build, data, index, issues, onUpdate, onOpenPicker, tools, activeSlot,
  specPreview, selectedBox, onFocusBox, onRunMax,
}: TeamWorkspaceProps) {
  void issues;
  const selectedSlotIndex = Math.max(0, Math.min(Math.max(0, build.party.length - 1), activeSlot));
  const isSelected = (box: BoxKind): boolean => selectedBox?.box === box;
  const openBox = (box: BoxKind, itemId?: string | null) => onFocusBox?.(box, itemId ?? null);
  const handleAddMacro = () => {
    const id = newMacroId();
    onUpdate((b) => addMacro(b, { id }).build);
    openBox('macros', id);
  };

  // Box grid context menu (right-click / Shift+F10 / long-press) with box quick actions.
  const buildBoxMenu = (box: BoxKind): ContextMenuEntry[] => {
    const si = selectedSlotIndex;
    const openItem = menuItem('open', 'Open in Inspector', () => openBox(box), { icon: <Eye size={12} />, shortcut: 'Enter' });
    const gearMenu = (tail: ContextMenuEntry[]): ContextMenuEntry[] => [
      openItem,
      menuSeparator('gear'),
      menuItem('copy-gear', 'Copy gear', () => tools.copyGear(si), { icon: <Copy size={12} /> }),
      menuItem('paste-gear', 'Paste gear', () => tools.pasteGear(si), {
        icon: <ClipboardPaste size={12} />, disabled: !tools.clipboard.gear,
      }),
      menuSeparator('clear'),
      ...tail,
    ];
    switch (box) {
      case 'artifact':
      case 'nether':
        return gearMenu([
          menuItem('clear-gear', 'Clear gear', () => tools.clearGear(si), { icon: <Trash2 size={12} />, danger: true }),
        ]);
      case 'gems':
        return gearMenu([
          menuItem('reset-gems', 'Reset Spell Gems', () => tools.resetGems(si), { icon: <Trash2 size={12} />, danger: true }),
        ]);
      case 'relics':
        return [
          openItem,
          menuSeparator('actions'),
          menuItem('add-relic', 'Add Relic…', () => onOpenPicker({ kind: 'teamRelic', slotIndex: 0 }), { icon: <Plus size={12} /> }),
          menuItem('max-relics', 'Max relic ranks', () => onRunMax?.('max-relics'), {
            icon: <Sparkles size={12} />, disabled: !onRunMax || build.relics.length === 0,
          }),
        ];
      case 'cards': {
        const cards = Object.values(build.cardTargets).filter((t) => (t ?? 0) > 0).length;
        return [
          openItem,
          menuSeparator('actions'),
          menuItem('add-card', 'Add Card…', () => onOpenPicker({ kind: 'teamCard', slotIndex: 0 }), { icon: <Plus size={12} /> }),
          menuItem('max-cards', 'Max to Tier III', () => onRunMax?.('max-cards'), {
            icon: <Sparkles size={12} />, disabled: !onRunMax || cards === 0,
          }),
        ];
      }
      case 'guilds': {
        const guilds = Object.values(build.guildTargets).filter((r) => (r ?? 0) > 0).length;
        return [
          openItem,
          menuSeparator('actions'),
          menuItem('max-guilds', 'Max to 50', () => onRunMax?.('max-guilds'), {
            icon: <Sparkles size={12} />, disabled: !onRunMax || guilds === 0,
          }),
        ];
      }
      case 'macros':
        return [
          openItem,
          menuSeparator('actions'),
          menuItem('add-macro', 'Add macro', () => handleAddMacro(), { icon: <Plus size={12} /> }),
        ];
      default:
        return [openItem];
    }
  };

  const boxMenu = useContextMenu();
  const boxMenuHandlers = useContextMenuDelegation(boxMenu, (target) => {
    if (target.closest('input, textarea, select, label, a, button:not(.wb-box-main)')) return null;
    const boxEl = target.closest<HTMLElement>('.wb-box[data-box]');
    if (!boxEl) return null;
    const box = boxEl.dataset.box as BoxKind | undefined;
    if (!box) return null;
    const items = buildBoxMenu(box);
    if (items.length === 0) return null;
    const main = boxEl.querySelector<HTMLElement>('.wb-box-main');
    const name = main?.getAttribute('aria-label')?.replace(/\s+—\s+open in Inspector$/i, '').trim() || 'Box';
    return {
      items,
      label: `${name} actions`,
      anchor: main ?? boxEl,
    };
  });

  /** Box grid 2D arrows: spatial neighbor with sensible row/column wrapping (Enter opens natively). */
  const handleBoxGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    const dir: SpatialDirection | null = e.key === 'ArrowLeft' ? 'left'
      : e.key === 'ArrowRight' ? 'right'
        : e.key === 'ArrowUp' ? 'up'
          : e.key === 'ArrowDown' ? 'down'
            : null;
    if (!dir) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    const main = target?.closest<HTMLElement>('.wb-box-main');
    if (!main || !e.currentTarget.contains(main)) return;
    const boxes = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('.wb-box'));
    const current = boxes.findIndex((b) => b === main.closest('.wb-box'));
    if (current < 0) return;
    e.preventDefault();
    const rects = boxes.map((b) => {
      const r = b.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height };
    });
    const next = spatialNeighbor(rects, current, dir);
    if (next == null) return;
    const btn = boxes[next].querySelector<HTMLElement>('.wb-box-main');
    if (btn) {
      btn.focus({ preventScroll: true });
      if (typeof btn.scrollIntoView === 'function') btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  };

  return (
    <div
      className="teamw teamw-boxgrid"
      data-selected-box={selectedBox?.box ?? ''}
      onContextMenu={boxMenuHandlers.onContextMenu}
      onPointerDown={boxMenuHandlers.onPointerDown}
      onClickCapture={boxMenuHandlers.onClickCapture}
      onKeyDown={(e) => {
        boxMenuHandlers.onKeyDown(e);
        handleBoxGridKeyDown(e);
      }}
    >
      {boxMenu.menu}
      <div className="teamw-scroll">
        <section className="teamw-group" aria-label="Loadout">
          <div className="teamw-boxes teamw-boxes--loadout">
            <ArtifactBox
              build={build}
              index={index}
              data={data}
              slotIndex={selectedSlotIndex}
              selected={isSelected('artifact')}
              onFocus={() => openBox('artifact')}
            />
            <NetherBox
              build={build}
              index={index}
              data={data}
              slotIndex={selectedSlotIndex}
              selected={isSelected('nether')}
              onFocus={() => openBox('nether')}
            />
            <GemsBox
              build={build}
              index={index}
              data={data}
              slotIndex={selectedSlotIndex}
              selected={isSelected('gems')}
              onFocus={() => openBox('gems')}
            />
          </div>
        </section>

        <section className="teamw-group" aria-label="Build-wide">
          <div className="teamw-boxes teamw-boxes--build">
            <RelicsBox
              build={build}
              data={data}
              index={index}
              selected={isSelected('relics')}
              onFocus={() => openBox('relics')}
            />
            <CardsBox
              build={build}
              index={index}
              selected={isSelected('cards')}
              onFocus={() => openBox('cards')}
            />
            <GuildsBox
              build={build}
              data={data}
              selected={isSelected('guilds')}
              onFocus={() => openBox('guilds')}
            />
            <MacrosBox
              build={build}
              data={data}
              index={index}
              selected={isSelected('macros')}
              onFocus={() => openBox('macros')}
            />
            <BuildNotesBox
              build={build}
              selected={isSelected('notes')}
              onFocus={() => openBox('notes')}
            />
            <SpecBox
              build={build}
              previewBuild={specPreview}
              data={data}
              index={index}
              selected={isSelected('spec')}
              onFocus={() => openBox('spec')}
            />
          </div>
        </section>
      </div>
    </div>
  );
}

export const TeamWorkspace = React.memo(TeamWorkspaceComponent, areTeamWorkspacePropsEqual);
