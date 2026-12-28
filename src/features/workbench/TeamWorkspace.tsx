import React, { useMemo } from 'react';
import type { ReactNode } from 'react';
import {
  ClipboardPaste, Copy, Eye, Footprints, Gem, HardHat, Hammer, ListChecks, Plus, ScrollText, Shield, Sparkles, Sword, Trash2, Wand2,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { AppData, Build, DataIndexes, PartySlot, ValidationIssue } from '../../lib/types';
import type { MaximizeOptionId } from '../../lib/maximize';
import {
  activePerkPoints, anointmentCap, artifactCost, artifactTierRules, gemSlotCount, relicCostTotal, specPerks,
} from '../../lib/build';
import { formatNumber } from '../../lib/format';
import {
  cardNoteKey, getItemNote, guildNoteKey, relicNoteKey, setItemNote, slotNoteKey,
} from '../../lib/itemNotes';
import { GameIcon } from '../../components/GameIcon';
import { CreatureSprite } from '../../components/ui';
import { hasGameIcon } from '../../lib/gameIcons';
import { NoteField } from '../../components/NoteField';
import { MACRO_LABELS } from '../../data/macroReference';
import { MACRO_MAX_LINES, addMacro, newMacroId, renderMacroLine } from '../../lib/macros';
import {
  acquisitionScopeKey,
  type AcquisitionBoxKind, type AcquisitionScopeProgress,
} from '../../lib/acquisition';
import { acquisitionScopesForBuild } from '../../lib/acquisitionSelectors';
import { sameBuildForWorkbench } from '../../lib/buildFingerprint';
import { specMeta } from './specChooserHelpers';
import { SlotMenu } from './SlotMore';
import type { SlotTools } from './SlotMore';
import type { BoxFocus, BoxKind, MaxPulse, OpenPicker, OpenSources, PatchSlot } from './types';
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
  openSources: OpenSources;
  onOpenChecks: () => void;
  patchSlot: PatchSlot;
  tools: SlotTools;
  /** Currently selected roster slot; its gear boxes render in the grouped panel. */
  activeSlot: number;
  /** Selected visual box (highlighted in the grid; its detail is open in the Inspector). */
  selectedBox?: BoxFocus | null;
  /** Open a box's detail/editor in the right-rail Inspector (never defaults to Spec & Perks). */
  onFocusBox?: (box: BoxKind, itemId?: string | null) => void;
  /** Coalesced item-note write; falls back to onUpdate when omitted. */
  onItemNoteChange?: (key: string, value: string) => void;
  /** Coalesced Build Notes write; falls back to onUpdate when omitted. */
  onBuildNotesChange?: (value: string) => void;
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
  meta?: ReactNode;
  icon: ReactNode;
  selected: boolean;
  onOpen?: () => void;
  anchor?: string;
  className?: string;
  /** Non-interactive visual summary shown inside the clickable box button. */
  summary: ReactNode;
  /** Unified acquisition checklist progress for tasks scoped to this box/slot. */
  acq?: AcquisitionScopeProgress | null;
  /** Optional rich rows (buttons / inline NoteFields) rendered outside the button. */
  children?: ReactNode;
  /** Inline NoteField row rendered below the body. */
  footer?: ReactNode;
}

function BoxShell({
  box, title, meta, icon, selected, onOpen, anchor, className = '', summary, acq, children, footer,
}: BoxShellProps) {
  const handleArticleClick = (e: React.MouseEvent<HTMLElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, a, input, textarea, select, label')) return;
    onOpen?.();
  };
  return (
    <article
      className={`wb-box is-${box}${selected ? ' is-selected' : ''}${className ? ` ${className}` : ''}`}
      data-box={box}
      data-wb-anchor={anchor ?? box}
      onClick={handleArticleClick}
    >
      <button
        type="button"
        className="wb-box-main"
        onClick={onOpen}
        aria-pressed={selected}
        aria-label={`${title} — open in Inspector`}
      >
        <span className="wb-box-head">
          <span className="wb-box-title">
            <span className="wb-box-ico" aria-hidden="true">{icon}</span>
            <span className="wb-box-name">{title}</span>
          </span>
          {meta ? <span className="wb-box-meta">{meta}</span> : null}
          {acq && acq.total > 0 ? (
            <span
              className={`wb-box-acq${acq.done >= acq.total ? ' is-done' : ''}`}
              aria-label={`Acquisition checklist: ${acq.done} of ${acq.total} done`}
            >
              <ListChecks size={11} aria-hidden="true" /> {acq.done}/{acq.total}
            </span>
          ) : null}
        </span>
        <span className="wb-box-body">{summary}</span>
      </button>
      {children ? <div className="wb-box-extra">{children}</div> : null}
      {footer ? <div className="wb-box-note">{footer}</div> : null}
    </article>
  );
}

// ---------------------------------------------------------------------------
// Group 1 — Creature & Spec
// ---------------------------------------------------------------------------

function SpecBox({ build, data, index, selected, onFocus, acq }: {
  build: Build; data: AppData; index: DataIndexes; selected: boolean; onFocus?: () => void;
  acq?: AcquisitionScopeProgress | null;
}) {
  const spec = build.specializationId ? index.specById.get(build.specializationId) ?? null : null;
  const meta = spec ? specMeta(spec.id) : null;
  const perks = useMemo(() => specPerks(build, data), [build, data]);
  const points = useMemo(() => activePerkPoints(build, data), [build, data]);
  const cap = anointmentCap(build, data);
  const ranked = perks
    .map((p) => ({ perk: p, rank: Math.max(0, Math.min(p.ranks, points.ranks[p.id] ?? 0)) }))
    .filter((entry) => entry.rank > 0);

  return (
    <BoxShell
      box="spec"
      title="Spec & Perks"
      icon={<Sparkles size={14} />}
      selected={selected}
      onOpen={onFocus}
      acq={acq}
      meta={spec ? `${points.spent} pts · ${build.anointments.length}/${cap} anointed` : undefined}
      summary={spec ? (
        <>
          <span className="wb-box-spec">
            <span className="wb-box-spec-seal" aria-hidden="true">
              <GameIcon kind="spec" id={spec.id} size={24} animate="none" />
            </span>
            <span className="wb-box-spec-id">
              <span className="wb-box-lead">{spec.name}</span>
              <span className="wb-box-sub">
                {points.spent} pts · {ranked.length}/{perks.length} perks ranked
                {meta ? ` · ${meta.tags[0]}` : ''}
              </span>
            </span>
          </span>
          <span className="wb-box-chips">
            {ranked.length > 0 ? ranked.slice(0, 4).map(({ perk, rank }) => (
              <span
                key={perk.id}
                className={`wb-box-chip${build.anointments.includes(perk.id) ? ' is-anointed' : ''}`}
              >
                {perk.name} <b>{rank}/{perk.ranks}</b>
              </span>
            )) : (
              <span className="wb-box-chip is-muted">No perks ranked</span>
            )}
            {ranked.length > 4 ? <span className="wb-box-chip is-more">+{ranked.length - 4}</span> : null}
          </span>
        </>
      ) : (
        <span className="wb-box-empty">
          <strong>No specialization</strong>
        </span>
      )}
    />
  );
}

function SlotNoteBox({ build, index, slotIndex, selected, onFocus, onNote }: {
  build: Build; index: DataIndexes; slotIndex: number; selected: boolean; onFocus?: () => void;
  onNote: (key: string, value: string) => void;
}) {
  const slot = build.party[slotIndex];
  const creature = slot?.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const fusion = slot?.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
  const key = slotNoteKey('slot', slotIndex);
  const value = getItemNote(build, key);
  const noteText = value.trim();
  return (
    <BoxShell
      box="slot"
      title="Slot note"
      icon={<GameIcon kind="stat" id="intelligence" size={13} decorative />}
      selected={selected}
      onOpen={onFocus}
      meta={noteText ? `${noteText.length} chars` : 'No notes'}
      summary={(
        <>
          <span className="wb-box-creature">
            <span className="wb-box-sprites" aria-hidden="true">
              <span className={`wb-box-sprite${creature ? '' : ' is-empty'}`}>
                {creature
                  ? <CreatureSprite name={creature.name} sprite={creature.sprite} klass={creature.klass} size="xs" />
                  : <span className="wb-box-sprite-empty">—</span>}
              </span>
              {fusion ? (
                <>
                  <span className="wb-box-sprite-plus" aria-hidden="true">+</span>
                  <span className="wb-box-sprite">
                    <CreatureSprite name={fusion.name} sprite={fusion.sprite} klass={fusion.klass} size="xs" />
                  </span>
                </>
              ) : null}
            </span>
            <span className="wb-box-spec-id">
              <span className="wb-box-lead">
                {creature?.name ?? (slot?.creatureId ? 'Unknown creature' : 'Empty slot')}
                <span className="wb-box-sub-inline"> · Slot {pad2(slotIndex + 1)}</span>
              </span>
              {fusion ? <span className="wb-box-sub">+ {fusion.name}</span> : null}
            </span>
          </span>
          <span className={`wb-box-note-preview${noteText ? '' : ' is-empty'}`}>{noteText || 'No slot note'}</span>
        </>
      )}
      footer={(
        <NoteField
          compact
          label="Slot note"
          value={value}
          onChange={(next) => onNote(key, next)}
          placeholder="Why this creature is here…"
        />
      )}
    />
  );
}

// ---------------------------------------------------------------------------
// Group 2 — Loadout
// ---------------------------------------------------------------------------

function ArtifactBox({ build, index, data, slotIndex, selected, onFocus, onNote, acq }: {
  build: Build; index: DataIndexes; data: AppData; slotIndex: number; selected: boolean; onFocus?: () => void;
  onNote: (key: string, value: string) => void;
  acq?: AcquisitionScopeProgress | null;
}) {
  const slot = build.party[slotIndex];
  const art = slot?.artifact;
  const tierRules = artifactTierRules(data);
  const artType = art?.typeId ? index.artifactTypeById.get(art.typeId) ?? null : null;
  const TypeIcon = artType ? TYPE_ICONS[artType.id] ?? Shield : Hammer;
  const cost = artifactCost(art?.tier ?? 1, !!art?.extraUpgrade, data);
  const key = slotNoteKey('artifact', slotIndex);
  const note = getItemNote(build, key);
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
      icon={<TypeIcon size={14} aria-hidden="true" />}
      selected={selected}
      onOpen={onFocus}
      acq={acq}
      meta={`T${art?.tier ?? 1}${art?.extraUpgrade ? '+' : ''} · ${formatNumber(cost.total)} Brimstone`}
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
        <span className="wb-box-empty">
          <strong>No Artifact planned</strong>
        </span>
      )}
      footer={(
        <NoteField
          compact
          label="Artifact note"
          value={note}
          onChange={(next) => onNote(key, next)}
          placeholder="Why this artifact / tier…"
        />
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

function NetherBox({ build, index, data, slotIndex, selected, onFocus, onNote, acq }: {
  build: Build; index: DataIndexes; data: AppData; slotIndex: number; selected: boolean; onFocus?: () => void;
  onNote: (key: string, value: string) => void;
  acq?: AcquisitionScopeProgress | null;
}) {
  const slot = build.party[slotIndex];
  const nether = slot?.nether;
  const key = slotNoteKey('nether', slotIndex);
  const note = getItemNote(build, key);
  const rules = data.rules.netherStoneRules;
  const maxExtra = Math.max(0, Math.min(8, Math.round(Number.isFinite(rules.estimatedMaxSpellSlots) ? rules.estimatedMaxSpellSlots : 8)));
  const traits = (nether?.traitIds ?? []).map((id) => (id ? index.traitById.get(id) ?? null : null)).filter(Boolean);
  const spells = (nether?.spellIds ?? []).map((id) => (id ? index.spellById.get(id) ?? null : null)).filter(Boolean);
  const extra = Math.max(0, Math.min(maxExtra, nether?.extraGemSlots ?? 0));
  const on = !!nether?.enabled;

  return (
    <BoxShell
      box="nether"
      title="Netherstone"
      icon={<Sparkles size={14} aria-hidden="true" />}
      selected={selected}
      onOpen={onFocus}
      acq={acq}
      meta={(
        <>
          {on ? <span className="wb-box-badge is-gold">Rarity {formatNumber(nether?.rarity ?? 0)}</span> : null}
          <span className={`wb-box-badge${on ? ' is-on' : ''}`}>{on ? 'ON' : 'OFF'}</span>
        </>
      )}
      summary={on ? (
        <>
          <span className="wb-box-lead">
            {traits.length} trait{traits.length === 1 ? '' : 's'} · {spells.length} spell{spells.length === 1 ? '' : 's'}
          </span>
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
          <span className="wb-box-pips-row">
            <span className="wb-box-kicker">Extra</span>
            <SlotPips count={extra} max={maxExtra} />
            <span className="wb-box-pip-count">{extra} / {maxExtra}</span>
          </span>
        </>
      ) : (
        <span className="wb-box-empty">
          <strong>Netherstone off</strong>
        </span>
      )}
      footer={(
        <NoteField
          compact
          label="Netherstone note"
          value={note}
          onChange={(next) => onNote(key, next)}
          placeholder="Blueprint intent…"
        />
      )}
    />
  );
}

function GemsBox({ build, index, data, slotIndex, selected, onFocus, onNote, acq }: {
  build: Build; index: DataIndexes; data: AppData; slotIndex: number; selected: boolean; onFocus?: () => void;
  onNote: (key: string, value: string) => void;
  acq?: AcquisitionScopeProgress | null;
}) {
  const slot = build.party[slotIndex];
  const key = slotNoteKey('gems', slotIndex);
  const note = getItemNote(build, key);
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
      icon={<Gem size={14} aria-hidden="true" />}
      selected={selected}
      onOpen={onFocus}
      acq={acq}
      meta={`${filled} / ${total}`}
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
            <span className="wb-box-empty">
              <strong>No Spell Gems socketed</strong>
            </span>
          )}
          <span className="wb-box-pips-row">
            <span className="wb-box-kicker">Slots</span>
            <SlotPips count={filled} max={Math.max(total, filled)} />
            <span className="wb-box-pip-count">{filled} / {total}</span>
          </span>
        </>
      )}
      footer={(
        <NoteField
          compact
          label="Spell Gems note"
          value={note}
          onChange={(next) => onNote(key, next)}
          placeholder="Gem plan / property priorities…"
        />
      )}
    />
  );
}

// ---------------------------------------------------------------------------
// Group 3 — Build-wide
// ---------------------------------------------------------------------------

function RelicsBox({ build, data, index, selected, onFocus, onNote, onOpenPicker, acq }: {
  build: Build; data: AppData; index: DataIndexes; selected: boolean; onFocus?: () => void;
  onNote: (key: string, value: string) => void;
  onOpenPicker: OpenPicker;
  acq?: AcquisitionScopeProgress | null;
}) {
  const planned = build.relics.filter((r) => r.relicId);
  const total = build.relics.reduce((sum, rp) => sum + (rp.relicId ? relicCostTotal(rp.rank, data).total : 0), 0);
  const unchosen = build.relics.filter((r) => !r.relicId);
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
      icon={<GameIcon kind="relic" id={planned[0]?.relicId ?? 'relic'} size={14} decorative />}
      selected={selected}
      onOpen={onFocus}
      acq={acq}
      meta={`${planned.length} planned`}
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
          <span className="wb-box-sub">{formatNumber(total)} Piety total · awaken {formatNumber(data.rules.relicRules.unlockCostPiety)} Piety</span>
        </>
      ) : (
        <span className="wb-box-empty">
          <strong>No Relics planned</strong>
        </span>
      )}
      children={(
        <span className="wb-box-inline-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onOpenPicker(unchosen.length > 0
              ? { kind: 'teamRelic', slotIndex: 0, planId: unchosen[0].id }
              : { kind: 'teamRelic', slotIndex: 0 })}
          >
            Choose relic
          </button>
        </span>
      )}
      footer={planned.length > 0 ? (
        <>
          {planned.slice(0, 3).map((rp) => {
            const { relic } = relicPlanRow(rp);
            return rp.relicId ? (
              <div className="wb-box-item is-note" key={rp.id}>
                <NoteField
                  compact
                  hideLabel
                  label={`Relic note — ${relic?.name ?? rp.relicId}`}
                  value={getItemNote(build, relicNoteKey(rp.relicId))}
                  onChange={(next) => onNote(relicNoteKey(rp.relicId!), next)}
                  placeholder="Relic note…"
                />
              </div>
            ) : null;
          })}
          {planned.length > 3 ? <span className="wb-box-row-more">+{planned.length - 3} more</span> : null}
        </>
      ) : null}
    />
  );
}

function CardsBox({ build, index, selected, onFocus, onNote, onOpenPicker, acq }: {
  build: Build; index: DataIndexes; selected: boolean; onFocus?: () => void;
  onNote: (key: string, value: string) => void;
  onOpenPicker: OpenPicker;
  acq?: AcquisitionScopeProgress | null;
}) {
  const entries = Object.entries(build.cardTargets).filter(([, tier]) => (tier ?? 0) > 0);
  return (
    <BoxShell
      box="cards"
      title="Cards"
      icon={<GameIcon kind="emblem" id="card" size={14} decorative />}
      selected={selected}
      onOpen={onFocus}
      acq={acq}
      meta={`${entries.length} set${entries.length === 1 ? '' : 's'}`}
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
        <span className="wb-box-empty">
          <strong>No card sets targeted</strong>
        </span>
      )}
      children={(
        <span className="wb-box-inline-actions">
          <button type="button" className="link-btn" onClick={() => onOpenPicker({ kind: 'teamCard', slotIndex: 0 })}>+ Add card set</button>
        </span>
      )}
      footer={entries.length > 0 ? (
        <>
          {entries.slice(0, 3).map(([cid]) => {
            const set = index.cardById.get(cid);
            return (
              <div className="wb-box-item is-note" key={cid}>
                <NoteField
                  compact
                  hideLabel
                  label={`Card note — ${set?.family ?? cid}`}
                  value={getItemNote(build, cardNoteKey(cid))}
                  onChange={(next) => onNote(cardNoteKey(cid), next)}
                  placeholder="Card target note…"
                />
              </div>
            );
          })}
          {entries.length > 3 ? <span className="wb-box-row-more">+{entries.length - 3} more</span> : null}
        </>
      ) : null}
    />
  );
}

function GuildsBox({ build, data, selected, onFocus, onNote, acq }: {
  build: Build; data: AppData; selected: boolean; onFocus?: () => void;
  onNote: (key: string, value: string) => void;
  acq?: AcquisitionScopeProgress | null;
}) {
  const entries = Object.entries(build.guildTargets).filter(([, rank]) => (rank ?? 0) > 0);
  return (
    <BoxShell
      box="guilds"
      title="Guilds"
      icon={<GameIcon kind="resource" id="chaos" size={14} decorative />}
      selected={selected}
      onOpen={onFocus}
      acq={acq}
      meta={`${entries.length} / ${data.reference.guilds.length} targeted`}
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
        <span className="wb-box-empty">
          <strong>No Guild targets</strong>
        </span>
      )}
      footer={entries.length > 0 ? (
        <>
          {entries.slice(0, 3).map(([gid]) => {
            const guild = data.reference.guilds.find((g) => g.id === gid);
            return (
              <div className="wb-box-item is-note" key={gid}>
                <NoteField
                  compact
                  hideLabel
                  label={`Guild note — ${guild?.name ?? gid}`}
                  value={getItemNote(build, guildNoteKey(gid))}
                  onChange={(next) => onNote(guildNoteKey(gid), next)}
                  placeholder="Guild plan note…"
                />
              </div>
            );
          })}
          {entries.length > 3 ? <span className="wb-box-row-more">+{entries.length - 3} more</span> : null}
        </>
      ) : null}
    />
  );
}

function MacrosBox({ build, data, index, selected, onFocus, onAdd }: {
  build: Build; data: AppData; index: DataIndexes; selected: boolean; onFocus?: () => void; onAdd: () => void;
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
      icon={<ScrollText size={14} aria-hidden="true" />}
      selected={selected}
      onOpen={onFocus}
      meta={`${macros.length} saved`}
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
        <span className="wb-box-empty">
          <strong>No macros saved</strong>
        </span>
      )}
      children={(
        <span className="wb-box-inline-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onAdd}
            aria-label="Add macro — start a new macro in the Inspector"
          >
            <Plus size={12} aria-hidden="true" /> Add macro
          </button>
        </span>
      )}
    />
  );
}

function BuildNotesBox({ build, selected, onFocus, onNote }: {
  build: Build; selected: boolean; onFocus?: () => void; onNote: (value: string) => void;
}) {
  const chars = build.notes.trim().length;
  return (
    <BoxShell
      box="notes"
      title="Build notes"
      icon={<GameIcon kind="stat" id="speed" size={13} decorative />}
      selected={selected}
      onOpen={onFocus}
      meta={chars > 0 ? `${chars} chars` : 'No notes'}
      anchor="notes"
      summary={(
        <span className={`wb-box-note-preview${chars > 0 ? '' : ' is-empty'}`}>{build.notes.trim() || 'No build notes'}</span>
      )}
      footer={(
        <NoteField
          label="Build notes"
          value={build.notes}
          rows={2}
          maxLength={2000}
          onChange={onNote}
          placeholder="Turn order, swap reminders, why a pick bends a rule…"
          showCount={false}
        />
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
  selectedBox, onFocusBox, onItemNoteChange, onBuildNotesChange, onRunMax,
}: TeamWorkspaceProps) {
  void issues;
  const selectedSlotIndex = Math.max(0, Math.min(Math.max(0, build.party.length - 1), activeSlot));
  const selectedSlot: PartySlot | null = build.party[selectedSlotIndex] ?? null;
  const selectedCreature = selectedSlot?.creatureId ? index.creatureById.get(selectedSlot.creatureId) ?? null : null;
  const isSelected = (box: BoxKind): boolean => selectedBox?.box === box;

  const writeNote = (key: string, value: string) => {
    if (onItemNoteChange) onItemNoteChange(key, value);
    else onUpdate((b) => setItemNote(b, key, value));
  };
  const writeBuildNotes = (value: string) => {
    if (onBuildNotesChange) onBuildNotesChange(value);
    else onUpdate((b) => ({ ...b, notes: value }));
  };
  const openBox = (box: BoxKind, itemId?: string | null) => onFocusBox?.(box, itemId ?? null);
  const handleAddMacro = () => {
    const id = newMacroId();
    onUpdate((b) => addMacro(b, { id }).build);
    openBox('macros', id);
  };
  const acqScopes = useMemo(
    () => acquisitionScopesForBuild(build, data, index),
    [build, data, index],
  );
  const acqFor = (box: AcquisitionBoxKind, slotIndex?: number): AcquisitionScopeProgress | null =>
    acqScopes[acquisitionScopeKey(box, slotIndex)] ?? null;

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
    const name = boxEl.querySelector<HTMLElement>('.wb-box-name')?.textContent?.trim() || 'Box';
    return {
      items,
      label: `${name} actions`,
      anchor: boxEl.querySelector<HTMLElement>('.wb-box-main') ?? boxEl,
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
        <div className="teamw-box-head">
          <div className="teamw-box-head-main">
            <span className="teamw-box-slot">
              SLOT {pad2(selectedSlotIndex + 1)}
              {selectedCreature ? ` · ${selectedCreature.name}` : selectedSlot?.creatureId ? ' · Unknown creature' : ' · Empty slot'}
            </span>
          </div>
          <div className="wb-gear-actions teamw-box-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => tools.copyGear(selectedSlotIndex)}
              aria-label="Copy gear — copy Artifact, Artifact trait, Nether blueprint and Spell Gems (Alt+C)"
            >
              <Copy size={12} aria-hidden="true" /> Copy gear
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => tools.pasteGear(selectedSlotIndex)}
              disabled={!tools.clipboard.gear}
              aria-label={tools.clipboard.gear
                ? `Paste gear — ${tools.clipboardLabel ?? 'copied gear'} (Alt+V)`
                : 'Paste gear — copy gear from a slot first (Alt+C)'}
            >
              <ClipboardPaste size={12} aria-hidden="true" /> Paste gear
            </button>
            <SlotMenu slotIndex={selectedSlotIndex} slotCount={build.party.length} tools={tools} />
          </div>
        </div>

        <section className="teamw-group" aria-labelledby="teamw-group-creature">
          <header className="teamw-group-head">
            <h3 id="teamw-group-creature">Creature &amp; Spec</h3>
            <span className="teamw-group-count">2 boxes</span>
          </header>
          <div className="teamw-boxes teamw-boxes--creature">
            <SpecBox build={build} data={data} index={index} selected={isSelected('spec')} onFocus={() => openBox('spec')} acq={acqFor('spec')} />
            {selectedSlot ? (
              <SlotNoteBox
                build={build}
                index={index}
                slotIndex={selectedSlotIndex}
                selected={isSelected('slot')}
                onFocus={() => openBox('slot')}
                onNote={writeNote}
              />
            ) : null}
          </div>
        </section>

        <section className="teamw-group" aria-labelledby="teamw-group-loadout">
          <header className="teamw-group-head">
            <h3 id="teamw-group-loadout">Loadout</h3>
            <span className="teamw-group-count">3 boxes</span>
          </header>
          <div className="teamw-boxes teamw-boxes--loadout">
            <ArtifactBox
              build={build}
              index={index}
              data={data}
              slotIndex={selectedSlotIndex}
              selected={isSelected('artifact')}
              onFocus={() => openBox('artifact')}
              onNote={writeNote}
              acq={acqFor('artifact', selectedSlotIndex)}
            />
            <NetherBox
              build={build}
              index={index}
              data={data}
              slotIndex={selectedSlotIndex}
              selected={isSelected('nether')}
              onFocus={() => openBox('nether')}
              onNote={writeNote}
              acq={acqFor('nether', selectedSlotIndex)}
            />
            <GemsBox
              build={build}
              index={index}
              data={data}
              slotIndex={selectedSlotIndex}
              selected={isSelected('gems')}
              onFocus={() => openBox('gems')}
              onNote={writeNote}
              acq={acqFor('gems', selectedSlotIndex)}
            />
          </div>
        </section>

        <section className="teamw-group" aria-labelledby="teamw-group-build">
          <header className="teamw-group-head">
            <h3 id="teamw-group-build">Build-wide</h3>
            <span className="teamw-group-count">5 boxes</span>
          </header>
          <div className="teamw-boxes teamw-boxes--build">
            <RelicsBox
              build={build}
              data={data}
              index={index}
              selected={isSelected('relics')}
              onFocus={() => openBox('relics')}
              onNote={writeNote}
              onOpenPicker={onOpenPicker}
              acq={acqFor('relics')}
            />
            <CardsBox
              build={build}
              index={index}
              selected={isSelected('cards')}
              onFocus={() => openBox('cards')}
              onNote={writeNote}
              onOpenPicker={onOpenPicker}
              acq={acqFor('cards')}
            />
            <GuildsBox
              build={build}
              data={data}
              selected={isSelected('guilds')}
              onFocus={() => openBox('guilds')}
              onNote={writeNote}
              acq={acqFor('guilds')}
            />
            <MacrosBox
              build={build}
              data={data}
              index={index}
              selected={isSelected('macros')}
              onFocus={() => openBox('macros')}
              onAdd={handleAddMacro}
            />
            <BuildNotesBox
              build={build}
              selected={isSelected('notes')}
              onFocus={() => openBox('notes')}
              onNote={writeBuildNotes}
            />
          </div>
        </section>
      </div>
    </div>
  );
}

export const TeamWorkspace = React.memo(TeamWorkspaceComponent, areTeamWorkspacePropsEqual);
