import type { KeyboardEvent as ReactKeyboardEvent, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import {
  AlertTriangle, BookOpen, Check, ChevronDown, Copy, Info, Lock, Minus, Pencil, Plus, Sparkles, Trash2, X,
} from 'lucide-react';
import type { AppData, DataIndexes, PartySlot, Spell, Trait } from '../../lib/types';
import type { MaximizeOptionId } from '../../lib/maximize';
import { NETHER_RARITY_CAP, NETHER_RARITY_SPELL_COST, NETHER_RARITY_TRAIT_COST } from '../../lib/maximize';
import { artifactTierRules, netherSlotUnlocked } from '../../lib/build';
import { formatNumber } from '../../lib/format';
import { InfoTip } from '../../components/InfoTip';
import { NoteField } from '../../components/NoteField';
import { Stepper } from '../../components/ui';
import { GameIcon } from '../../components/GameIcon';
import { SourceChip } from './Card';
import { GlossaryText } from './glossary';
import type { OpenPicker } from './types';
import {
  menuItem, menuSeparator, useContextMenu, useContextMenuTrigger, type ContextMenuEntry,
} from '../../components/ContextMenu';
import { copyTextToClipboard } from '../../lib/submissions';

function clampTier(tier: number, maxTier: number): number {
  const n = Number.isFinite(tier) ? Math.round(tier) : 1;
  return Math.max(1, Math.min(maxTier, n));
}

function isNativeMenuTarget(target: EventTarget | null, root: Element): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('input, textarea, select, label, a, [contenteditable="true"]')) return true;
  const btn = target.closest('button');
  return !!btn && btn !== root;
}

function isTypingMenuTarget(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('input, textarea, select, [contenteditable="true"]');
}

function guardMenuTrigger(trigger: ReturnType<typeof useContextMenuTrigger>) {
  return {
    onContextMenu: (e: ReactMouseEvent<HTMLElement>) => {
      if (isNativeMenuTarget(e.target, e.currentTarget)) return;
      trigger.onContextMenu(e);
    },
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      if (isNativeMenuTarget(e.target, e.currentTarget)) return;
      trigger.onPointerDown(e);
    },
    onKeyDown: (e: ReactKeyboardEvent<HTMLElement>) => {
      if (isTypingMenuTarget(e.target)) return;
      trigger.onKeyDown(e);
    },
    onClickCapture: trigger.onClickCapture,
  };
}

export interface NetherTileMenuInput {
  kind: 'trait' | 'spell';
  hasValue: boolean;
  entityName?: string | null;
  entityText?: string | null;
  onChange: () => void;
  onClear: () => void;
  onCopyName: () => void;
  onCopyText: () => void;
}

export function netherTileMenuItems(input: NetherTileMenuInput): ContextMenuEntry[] {
  const noun = input.kind === 'trait' ? 'trait' : 'spell';
  const changeLabel = input.kind === 'trait'
    ? (input.hasValue ? 'Change trait…' : 'Choose trait…')
    : (input.hasValue ? 'Change spell…' : 'Choose spell…');
  return [
    menuItem('change', changeLabel, input.onChange, { icon: <Pencil size={12} /> }),
    menuItem('clear', 'Clear', input.onClear, { icon: <Trash2 size={12} />, danger: true, disabled: !input.hasValue }),
    menuSeparator('copy'),
    menuItem('copy-name', `Copy ${noun} name`, input.onCopyName, {
      icon: <Copy size={12} />, disabled: !input.hasValue || !input.entityName,
    }),
    menuItem('copy-text', `Copy ${noun} text`, input.onCopyText, {
      icon: <Copy size={12} />, disabled: !input.hasValue || !input.entityText,
    }),
  ];
}

export interface NetherHeaderMenuInput {
  enabled: boolean;
  canMatchRarity: boolean;
  canMatchAction: boolean;
  canMaxExtraSlots: boolean;
  canMaxAction: boolean;
  onSetEnabled: (enabled: boolean) => void;
  onMatchRarity: () => void;
  onMaxExtraSlots: () => void;
}

export function netherHeaderMenuItems(input: NetherHeaderMenuInput): ContextMenuEntry[] {
  return [
    menuItem('toggle', input.enabled ? 'Turn blueprint off' : 'Turn blueprint on', () => input.onSetEnabled(!input.enabled), {
      icon: input.enabled ? <X size={12} /> : <Check size={12} />,
    }),
    menuItem('match-rarity', 'Match rarity to estimate', input.onMatchRarity, {
      disabled: !input.canMatchAction || !input.canMatchRarity,
    }),
    menuItem('max-extra', 'Max extra Spell Gem slots', input.onMaxExtraSlots, {
      disabled: !input.canMaxAction || !input.canMaxExtraSlots,
    }),
  ];
}

function NetherTraitTile({
  i, valueId, trait, onChange, onClear,
}: {
  i: number;
  valueId: string | null;
  trait: Trait | null;
  onChange: () => void;
  onClear: () => void;
}) {
  const menu = useContextMenu();
  const trigger = useContextMenuTrigger(menu, () => netherTileMenuItems({
    kind: 'trait',
    hasValue: !!valueId,
    entityName: trait?.name ?? null,
    entityText: trait?.text ?? null,
    onChange,
    onClear,
    onCopyName: () => { if (trait) void copyTextToClipboard(trait.name); },
    onCopyText: () => { if (trait?.text) void copyTextToClipboard(trait.text); },
  }));
  return (
    <>
      <div className={`wbn-tile${valueId ? ' has-value' : ''}`} {...guardMenuTrigger(trigger)}>
        <div className="wbn-tile-head">
          <span className="wbn-tile-label">Trait {i + 1}</span>
        </div>
        {valueId && trait ? (
          <>
            <div className="wbn-tile-name">
              <GameIcon kind="material" id={trait.materialId || trait.id} size={16} decorative />
              <span>{trait.name}</span>
              {trait.doesNotStack ? <span className="mini-tag mini-warning">No-stack</span> : null}
              <SourceChip
                claims={trait.acquisition}
                role={`Nether Stone trait ${i + 1} · random roll`}
                title={trait.name}
              />
            </div>
            <div className="wbn-tile-sub">Material · {trait.materialName || 'not documented'}</div>
            <p className="wbn-tile-text"><GlossaryText text={trait.text} iconSize={12} /></p>
            <div className="wbn-tile-actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={onChange}>
                Change trait
              </button>
              <button type="button" className="icon-btn wb-clear-btn" onClick={onClear} aria-label={`Clear Nether trait ${i + 1}`}>
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          </>
        ) : valueId ? (
          <>
            <div className="wbn-tile-name"><span>Unknown trait</span></div>
            <p className="wb-hint is-warn">Not found in this data snapshot.</p>
            <div className="wbn-tile-actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={onChange}>
                Change trait
              </button>
              <button type="button" className="icon-btn wb-clear-btn" onClick={onClear} aria-label={`Clear Nether trait ${i + 1}`}>
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          </>
        ) : (
          <button type="button" className="wb-pickbtn wbn-pick" onClick={onChange} {...trigger}>
            <Plus size={13} aria-hidden="true" /> Choose trait
          </button>
        )}
      </div>
      {menu.menu}
    </>
  );
}

function NetherSpellTile({
  i, valueId, spell, onChange, onClear,
}: {
  i: number;
  valueId: string | null;
  spell: Spell | null;
  onChange: () => void;
  onClear: () => void;
}) {
  const menu = useContextMenu();
  const trigger = useContextMenuTrigger(menu, () => netherTileMenuItems({
    kind: 'spell',
    hasValue: !!valueId,
    entityName: spell?.name ?? null,
    entityText: spell?.text ?? null,
    onChange,
    onClear,
    onCopyName: () => { if (spell) void copyTextToClipboard(spell.name); },
    onCopyText: () => { if (spell?.text) void copyTextToClipboard(spell.text); },
  }));
  return (
    <>
      <div className={`wbn-tile${valueId ? ' has-value' : ''}`} {...guardMenuTrigger(trigger)}>
        <div className="wbn-tile-head">
          <span className="wbn-tile-label">Spell {i + 1}</span>
        </div>
        {valueId && spell ? (
          <>
            <div className="wbn-tile-name">
              {spell.klass ? <GameIcon kind="class" id={spell.klass} size={15} decorative /> : null}
              <span>{spell.name}</span>
              {spell.isNew2_0 ? <span className="mini-tag mini-gold">2.0</span> : null}
              <SourceChip
                claims={spell.acquisition}
                role={`Nether Stone spell ${i + 1} · random trigger`}
                title={spell.name}
              />
            </div>
            <div className="wbn-tile-sub">{spell.klass || 'Unknown class'} · {spell.charges ?? '?'} charges</div>
            {spell.text ? <p className="wbn-tile-text"><GlossaryText text={spell.text} iconSize={12} /></p> : null}
            <div className="wbn-tile-actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={onChange}>
                Change spell
              </button>
              <button type="button" className="icon-btn wb-clear-btn" onClick={onClear} aria-label={`Clear Nether spell ${i + 1}`}>
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          </>
        ) : valueId ? (
          <>
            <div className="wbn-tile-name"><span>Unknown spell</span></div>
            <p className="wb-hint is-warn">Not found in this data snapshot.</p>
            <div className="wbn-tile-actions">
              <button type="button" className="btn btn-secondary btn-sm" onClick={onChange}>
                Change spell
              </button>
              <button type="button" className="icon-btn wb-clear-btn" onClick={onClear} aria-label={`Clear Nether spell ${i + 1}`}>
                <X size={14} aria-hidden="true" />
              </button>
            </div>
          </>
        ) : (
          <button type="button" className="wb-pickbtn wbn-pick" onClick={onChange} {...trigger}>
            <Plus size={13} aria-hidden="true" /> Choose spell
          </button>
        )}
      </div>
      {menu.menu}
    </>
  );
}

export interface NetherstoneBuilderProps {
  slot: PartySlot;
  slotIndex: number;
  data: AppData;
  index: DataIndexes;
  patch: (updater: (slot: PartySlot) => PartySlot) => void;
  openPicker: OpenPicker;
  onRequestMax?: (actionId: MaximizeOptionId, slotIndex?: number) => void;
  /** Inline nether note value (shared itemNotes model, legacy nether.note mirror). */
  noteValue: string;
  onNoteChange: (value: string) => void;
}

/**
 * Full visual Netherstone builder shown in the right-rail Inspector when the Netherstone
 * box is selected (Q3-B). Compact summary stays in the grid; all editing lives here:
 * enable toggle, rarity budget frame, 3 trait tiles, 3 spell tiles, extra Spell Gem slot
 * pips/stepper and the shared inline note.
 */
export function NetherstoneBuilder({
  slot, slotIndex, data, index, patch, openPicker, onRequestMax, noteValue, onNoteChange,
}: NetherstoneBuilderProps) {
  const art = slot.artifact;
  const nether = slot.nether;
  const rules = data.rules.netherStoneRules;
  const tierRules = artifactTierRules(data);
  const maxTier = tierRules.maxTier;
  const tier = clampTier(art.tier, maxTier);
  const artType = art.typeId ? index.artifactTypeById.get(art.typeId) ?? null : null;
  const unlocked = netherSlotUnlocked(tier, art.extraUpgrade, data);
  const requirement = `Artifact tier ${tierRules.netherTier}${tierRules.netherRequiresExtraUpgrade ? ' + post-50 upgrade' : ''}`;

  const maxTraits = Math.max(1, Math.min(3, rules.maxTraits || 3));
  const maxSpells = Math.max(1, Math.min(3, rules.maxSpells || 3));
  const maxExtra = Math.max(0, Math.min(8, rules.estimatedMaxSpellSlots || 8));

  const chosenTraits = nether.traitIds.slice(0, maxTraits).filter(Boolean).length;
  const chosenSpells = nether.spellIds.slice(0, maxSpells).filter(Boolean).length;
  const listCost = chosenTraits * (rules.traitRarityCost || 0) + chosenSpells * (rules.spellRarityCost || 0);
  const estimateTraits = nether.traitIds.filter((id) => typeof id === 'string' && id.trim().length > 0).length;
  const estimateSpells = nether.spellIds.filter((id) => typeof id === 'string' && id.trim().length > 0).length;
  const rarityEstimate = Math.min(
    NETHER_RARITY_CAP,
    estimateTraits * NETHER_RARITY_TRAIT_COST + estimateSpells * NETHER_RARITY_SPELL_COST,
  );
  const canMatchRarity = rarityEstimate > nether.rarity;
  const extraSlotsMax = Math.max(0, Math.round(Number.isFinite(rules.estimatedMaxSpellSlots) ? rules.estimatedMaxSpellSlots : 8));
  const canMaxExtraSlots = nether.extraGemSlots < extraSlotsMax;

  const patchNether = (updater: (n: PartySlot['nether']) => PartySlot['nether']) => {
    patch((s) => ({ ...s, nether: updater(s.nether) }));
  };
  const setEnabled = (enabled: boolean) => patchNether((n) => ({ ...n, enabled }));
  const setRarity = (raw: string) => {
    const n = raw.trim() === '' ? 0 : Number(raw);
    if (Number.isNaN(n)) return;
    patchNether((prev) => ({ ...prev, rarity: Math.max(0, Math.min(9999, Math.round(n))) }));
  };
  const bumpRarity = (delta: number) => patchNether((prev) => ({
    ...prev,
    rarity: Math.max(0, Math.min(9999, Math.round((prev.rarity || 0) + delta))),
  }));
  const setTraitAt = (i: number, value: string | null) => {
    patchNether((n) => ({ ...n, traitIds: n.traitIds.map((v, k) => (k === i ? value : v)) }));
  };
  const setSpellAt = (i: number, value: string | null) => {
    patchNether((n) => ({ ...n, spellIds: n.spellIds.map((v, k) => (k === i ? value : v)) }));
  };

  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;
  const extra = Math.max(0, Math.min(maxExtra, nether.extraGemSlots || 0));

  const headerMenu = useContextMenu();
  const headerTrigger = useContextMenuTrigger(headerMenu, () => netherHeaderMenuItems({
    enabled: nether.enabled,
    canMatchRarity,
    canMatchAction: !!onRequestMax,
    canMaxExtraSlots,
    canMaxAction: !!onRequestMax,
    onSetEnabled: setEnabled,
    onMatchRarity: () => onRequestMax?.('estimate-nether-rarity', slotIndex),
    onMaxExtraSlots: () => onRequestMax?.('max-nether-extra-gems', slotIndex),
  }));

  return (
    <div className={`wbn${nether.enabled ? ' is-on' : ''}${unlocked ? '' : ' is-locked'}`}>
      <header className="wbn-frame" tabIndex={0} aria-label="Nether Stone blueprint actions" {...guardMenuTrigger(headerTrigger)}>
        <div className="wbn-frame-main">
          <span className="wbn-stone-ico" aria-hidden="true"><Sparkles size={18} /></span>
          <div className="wbn-frame-id">
            <h4>Nether Stone</h4>
            <p>
              Slot {String(slotIndex + 1).padStart(2, '0')}
              {creature ? ` · ${creature.name}` : ''}
              {artType ? ` · ${artType.name}` : ''}
              {' '}· {nether.enabled ? 'Blueprint on' : 'Blueprint off'}
            </p>
          </div>
        </div>
        <div className="wbn-frame-badges">
          <span className="wbn-badge is-gold">Rarity {formatNumber(nether.rarity)}</span>
          <span className={`wbn-badge${nether.enabled ? ' is-on' : ''}`}>{nether.enabled ? 'ON' : 'OFF'}</span>
        </div>
      </header>
      {headerMenu.menu}

      <label className="wb-toggle wb-toggle-nether wbn-toggle">
        <input
          type="checkbox"
          checked={nether.enabled}
          onChange={(e) => setEnabled(e.target.checked)}
        />
        <span className="wb-toggle-box" aria-hidden="true"><Check size={13} /></span>
        <span className="wb-toggle-text">
          <span className="wb-toggle-title">Plan a Nether Stone</span>
          <span className="wb-toggle-sub">Targets only; rolls random.</span>
        </span>
      </label>

      {!unlocked ? (
        <p className={`wb-hint${nether.enabled ? ' is-warn' : ''}`} role={nether.enabled ? 'status' : undefined}>
          {nether.enabled ? <AlertTriangle size={13} aria-hidden="true" /> : <Lock size={13} aria-hidden="true" />}
          {nether.enabled
            ? `Blueprint on while locked — needs ${requirement}. Checks flags this; entries are kept.`
            : `Nether Slot locked — needs ${requirement}. Planning ahead is allowed.`}
        </p>
      ) : null}

      {nether.enabled ? (
        <>
          <section className="wbn-sec" aria-label="Rarity budget">
            <div className="wbn-sec-head">
              <span className="wbn-sec-title">Rarity budget</span>
              <InfoTip
                label="About the Nether Stone rarity budget"
                content="Roll budget; estimates are guides, not guarantees."
                placement="top"
              />
              <span className="wbn-sec-meta">0–9,999 · est. {formatNumber(rarityEstimate)}</span>
            </div>
            <div className="wbn-rarity-row">
              <button type="button" className="wbn-step-btn" onClick={() => bumpRarity(-10)} aria-label="Lower rarity budget by 10">
                <Minus size={13} aria-hidden="true" />
              </button>
              <input
                type="number"
                className="input wbn-rarity-input"
                min={0}
                max={9999}
                step={10}
                inputMode="numeric"
                value={nether.rarity}
                onChange={(e) => setRarity(e.target.value)}
                aria-label="Nether Stone rarity budget, 0 to 9999"
              />
              <button type="button" className="wbn-step-btn" onClick={() => bumpRarity(10)} aria-label="Raise rarity budget by 10">
                <Plus size={13} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm motion-press"
                onClick={() => onRequestMax?.('estimate-nether-rarity', slotIndex)}
                disabled={!onRequestMax || !canMatchRarity}
                aria-label={rarityEstimate <= 0
                  ? 'Match rarity to estimate — add trait or spell rolls to estimate a rarity budget'
                  : canMatchRarity
                    ? `Match rarity to estimate — raise rarity to the estimated budget (${formatNumber(rarityEstimate)})`
                    : 'Match rarity to estimate — rarity is already at or above the estimate'}
              >
                Match rarity{rarityEstimate > 0 ? ` (${formatNumber(rarityEstimate)})` : ''}
              </button>
            </div>
            {listCost > 0 ? (
              <p className="wbn-estimate">
                Estimated rarity cost: <strong>{formatNumber(listCost)}</strong>{' '}
                ({chosenTraits} trait × {formatNumber(rules.traitRarityCost)} + {chosenSpells} spell × {formatNumber(rules.spellRarityCost)})
              </p>
            ) : null}
          </section>

          <section className="wbn-sec" aria-label="Nether Stone traits">
            <div className="wbn-sec-head">
              <span className="wbn-sec-title">Traits</span>
              <InfoTip
                label="About Nether Stone traits"
                content="Up to three random traits."
                placement="top"
              />
              <span className="wbn-sec-meta">{chosenTraits}/{maxTraits} listed · random rolls</span>
            </div>
            <div className="wbn-tiles">
              {Array.from({ length: maxTraits }, (_, i) => {
                const valueId = nether.traitIds[i] ?? null;
                const trait = valueId ? index.traitById.get(valueId) ?? null : null;
                return (
                  <NetherTraitTile
                    key={`trait-${i}`}
                    i={i}
                    valueId={valueId}
                    trait={trait}
                    onChange={() => openPicker({ kind: 'netherTrait', slotIndex, index: i })}
                    onClear={() => setTraitAt(i, null)}
                  />
                );
              })}
            </div>
          </section>

          <section className="wbn-sec" aria-label="Nether Stone spells">
            <div className="wbn-sec-head">
              <span className="wbn-sec-title">Spells</span>
              <InfoTip
                label="About Nether Stone spells"
                content="Up to three random-trigger spells."
                placement="top"
              />
              <span className="wbn-sec-meta">{chosenSpells}/{maxSpells} listed · random trigger</span>
            </div>
            <div className="wbn-tiles">
              {Array.from({ length: maxSpells }, (_, i) => {
                const valueId = nether.spellIds[i] ?? null;
                const spell = valueId ? index.spellById.get(valueId) ?? null : null;
                return (
                  <NetherSpellTile
                    key={`spell-${i}`}
                    i={i}
                    valueId={valueId}
                    spell={spell}
                    onChange={() => openPicker({ kind: 'netherSpell', slotIndex, index: i })}
                    onClear={() => setSpellAt(i, null)}
                  />
                );
              })}
            </div>
          </section>

          <section className="wbn-sec" aria-label="Extra Spell Gem slots">
            <div className="wbn-sec-head">
              <span className="wbn-sec-title">Extra Spell Gem slots</span>
              <span className="wbn-sec-meta">{extra} / {maxExtra}</span>
            </div>
            <div className="wbn-extra-row">
              <span className="wbn-pips" aria-hidden="true">
                {Array.from({ length: Math.max(1, extraSlotsMax) }, (_, i) => (
                  <span key={i} className={`wb-pip${i < extra ? ' is-on' : ''}`} />
                ))}
              </span>
              <Stepper
                value={extra}
                min={0}
                max={maxExtra}
                onChange={(v) => patchNether((n) => ({ ...n, extraGemSlots: v }))}
                ariaLabel="Extra Spell Gem slots granted by the Nether Stone"
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm motion-press"
                onClick={() => onRequestMax?.('max-nether-extra-gems', slotIndex)}
                disabled={!onRequestMax || !canMaxExtraSlots}
                aria-label={canMaxExtraSlots
                  ? `Extra gem slots → ${extraSlotsMax} — set this Nether Stone's extra Spell Gem slots to ${extraSlotsMax}`
                  : `Extra gem slots → ${extraSlotsMax} — already at ${extraSlotsMax} extra Spell Gem slots`}
              >
                Extra gem slots → {extraSlotsMax}
              </button>
            </div>
          </section>

          <section className="wbn-sec" aria-label="Nether Stone note">
            <NoteField
              label="Netherstone note"
              value={noteValue}
              rows={3}
              maxLength={500}
              onChange={onNoteChange}
              placeholder="e.g. two defensive traits and one extra gem slot"
            />
          </section>
        </>
      ) : unlocked ? (
        <p className="wb-nether-idle">
          <Info size={13} aria-hidden="true" />
          Nether Slot is open. Turn on &ldquo;Plan a Nether Stone&rdquo; to record random rolls.
        </p>
      ) : null}

      <details className="wb-details wb-nether-faq">
        <summary>
          <span><BookOpen size={13} aria-hidden="true" /> How Nether Stones work</span>
          <ChevronDown size={14} className="wb-details-chev" aria-hidden="true" />
        </summary>
        <ul>
          {rules.notes.map((note, i) => <li key={i}>{note}</li>)}
        </ul>
      </details>
    </div>
  );
}

export default NetherstoneBuilder;
