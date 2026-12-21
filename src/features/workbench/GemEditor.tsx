import { AlertTriangle, BookOpen, CheckCircle2, ChevronDown, Copy, Gem, Info, Lock, Plus, RotateCcw, Search, X, XCircle } from 'lucide-react';
import type { AppData, DataIndexes, GemPlan, PartySlot, ValidationIssue } from '../../lib/types';
import { defaultGemSlots, extraGemSlots, gemSlotCount, propSlotsForTier } from '../../lib/build';
import { formatNumber } from '../../lib/format';
import { ClassDot, Stepper } from '../../components/ui';
import { BulkSweep, GemFacets } from '../../components/Motion';
import { Card } from './Card';
import { propFocus, spellFocus } from './sources';
import type { OpenPicker, OpenSources } from './types';

const FALLBACK_PROPERTY_TIERS = [5, 10, 15];

function isUnknownMaterial(name: string | null | undefined): boolean {
  return !name || /not documented/i.test(name);
}

/** Per-card issue count / clean tick shown in the Spell Gems header. */
function SectionIssues({ issues }: { issues?: ValidationIssue[] }) {
  if (!issues) return null;
  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  if (errors === 0 && warnings === 0) {
    return (
      <span className="wb-card-issues is-ok" title="No issues in the Spell Gems section">
        <CheckCircle2 size={14} aria-hidden="true" />
        <span className="sr-only">No issues in the Spell Gems section</span>
      </span>
    );
  }
  return (
    <span className="wb-card-issues" title={`${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'} in the Spell Gems section`}>
      {errors > 0 && <span className="wb-card-issue is-error"><XCircle size={13} aria-hidden="true" />{errors}</span>}
      {warnings > 0 && <span className="wb-card-issue is-warn"><AlertTriangle size={13} aria-hidden="true" />{warnings}</span>}
    </span>
  );
}

interface GemCardProps {
  gem: GemPlan;
  gi: number;
  totalSlots: number;
  slotIndex: number;
  creatureName: string | null;
  data: AppData;
  index: DataIndexes;
  propertyTiers: number[];
  onSpell: (gi: number, spellId: string | null) => void;
  onTier: (gi: number, tier: number) => void;
  onProp: (gi: number, propIndex: number, propId: string | null) => void;
  onDuplicate?: (gi: number) => void;
  onReset?: (gi: number) => void;
  openPicker: OpenPicker;
  openSources: OpenSources;
}

function GemCard({
  gem, gi, totalSlots, slotIndex, creatureName, data, index, propertyTiers, onSpell, onTier, onProp, onDuplicate, onReset, openPicker, openSources,
}: GemCardProps) {
  const maxTier = data.rules.spellGemRules.maxTier || 15;
  const tier = Math.max(1, Math.min(maxTier, Math.round(gem.tier || 1)));
  const openProps = propSlotsForTier(tier);
  const spell = gem.spellId ? index.spellById.get(gem.spellId) ?? null : null;
  const milestone = (i: number) => propertyTiers[i] ?? FALLBACK_PROPERTY_TIERS[i] ?? (i + 1) * 5;
  const hasValue = !!gem.spellId;
  const chosenPropNames = gem.propertyIds
    .map((pid) => (pid ? index.gemPropById.get(pid)?.name ?? 'Unknown property' : null))
    .filter((name): name is string => !!name);
  const propSummary = chosenPropNames.length > 0 ? chosenPropNames.join(' · ') : 'No properties chosen';
  // Gem tier presets: 1 plus each property-unlock tier, capped at maxTier, deduped + sorted.
  const tierPresets = Array.from(new Set([1, ...propertyTiers.filter((t) => t <= maxTier), maxTier]))
    .filter((t) => t >= 1 && t <= maxTier)
    .sort((a, b) => a - b);

  return (
    <article className={`wb-gem${hasValue ? ' has-spell' : ' is-empty'}`} data-gem-index={gi}>
      <header className="wb-gem-head">
        <span className="wb-gem-facets-wrap">
          <GemFacets
            klass={spell?.klass}
            lit={openProps}
            max={3}
            animateKey={`${gem.spellId ?? 'empty'}:${tier}`}
            size={30}
            label={`Gem ${gi + 1} facets, ${openProps} unlocked property slot${openProps === 1 ? '' : 's'}`}
          />
          <span className="wb-gem-no"><Gem size={13} aria-hidden="true" /> Gem {gi + 1}</span>
        </span>
        <span className="wb-gem-meta">
          Slot {gi + 1} of {totalSlots}{spell ? ` · ${spell.name}` : ''}
        </span>
        <span className="wb-gem-head-actions">
          {onDuplicate ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm wb-gem-act"
              onClick={() => onDuplicate(gi)}
              title="Add a copy of this gem as the next Spell Gem; past the slot count, Checks flags the overflow"
            >
              <Copy size={13} aria-hidden="true" /> Duplicate
            </button>
          ) : null}
          {onReset ? (
            <button
              type="button"
              className="icon-btn wb-iconbtn-sm wb-clear-btn"
              onClick={() => onReset(gi)}
              aria-label={`Reset Gem ${gi + 1}`}
              title="Reset this gem (clear spell, tier and properties)"
            >
              <RotateCcw size={14} aria-hidden="true" />
            </button>
          ) : null}
        </span>
      </header>

      <div className="wb-gem-cols">
        {/* --- Spell + tier --- */}
        <div className="wb-gem-col">
          {hasValue ? (
            <div className="wb-spellbox">
              <div className="wb-spellbox-main">
                <div className="wb-picked-name">
                  <ClassDot klass={spell?.klass} />
                  {spell?.name ?? 'Unknown spell'}
                  {spell?.isNew2_0 ? <span className="mini-tag mini-gold">2.0</span> : null}
                </div>
                {spell ? (
                  <div className="wb-picked-sub">{spell.klass || 'Unknown class'} · {spell.charges ?? '?'} charges</div>
                ) : (
                  <p className="wb-hint is-warn">
                    <AlertTriangle size={12} aria-hidden="true" /> Not found in this data snapshot. Clear it and choose again.
                  </p>
                )}
                {spell?.text ? <p className="wb-picked-text clamp-2">{spell.text}</p> : null}
              </div>
              <div className="wb-spellbox-actions">
                {spell ? (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm wb-src-btn"
                    onClick={() => openSources(spellFocus(`Gem ${gi + 1} spell`, spell, creatureName ? `for ${creatureName}` : undefined))}
                  >
                    <BookOpen size={13} aria-hidden="true" /> Sources
                  </button>
                ) : null}
                <button type="button" className="btn btn-secondary btn-sm" onClick={() => openPicker({ kind: 'gemSpell', slotIndex, gemIndex: gi })}>
                  Change
                </button>
                <button
                  type="button"
                  className="icon-btn wb-clear-btn"
                  onClick={() => onSpell(gi, null)}
                  aria-label={`Clear the spell in Gem ${gi + 1}`}
                  title="Clear spell"
                >
                  <X size={15} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="wb-pickbtn wb-pickbtn-lg"
              onClick={() => openPicker({ kind: 'gemSpell', slotIndex, gemIndex: gi })}
            >
              <span className="wb-pickbtn-icon" aria-hidden="true"><Search size={16} /></span>
              <span className="wb-pickbtn-text">
                <strong>Choose a spell</strong>
                <span>Search {formatNumber(data.spells.length)} spells by name, class, effect or source</span>
              </span>
            </button>
          )}

          <div className="wb-gemtier">
            <div className="wb-gemtier-row">
              <span className="wb-field-label" id={`wb-gemtier-${gi}`}>Gem tier</span>
              <Stepper
                value={tier}
                min={1}
                max={maxTier}
                onChange={(v) => onTier(gi, v)}
                ariaLabel={`Gem ${gi + 1} tier`}
              />
              <div className="wb-gemtier-presets" role="group" aria-label={`Gem ${gi + 1} tier presets`}>
                {tierPresets.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className={`chip wb-preset-chip${tier === t ? ' is-active' : ''}`}
                    aria-pressed={tier === t}
                    title={`Tier ${t}${t > 1 ? ` — ${propSlotsForTier(t)} of 3 property slots open` : ' — no property slots yet'}`}
                    onClick={() => onTier(gi, t)}
                  >
                    T{t}
                  </button>
                ))}
              </div>
            </div>
            <p className={`wb-gemtier-status${openProps === 0 ? ' is-none' : ''}`}>
              <strong key={`tier-${tier}`} className="motion-tier-pop">Tier {tier}</strong>
              {' → '}
              {openProps === 0
                ? `no property slots open yet (first at tier ${milestone(0)})`
                : `${openProps} of 3 property slots open`}
            </p>
          </div>
        </div>

        {/* --- Properties (collapsed by default; summary shows chosen names) --- */}
        <div className="wb-gem-col wb-props">
          <details className="wb-gem-props-details">
            <summary className="wb-gem-props-summary">
              <span className="wb-props-head">
                <span className="wb-props-title">Properties</span>
                <span className="wb-props-count">{openProps} of 3 open</span>
              </span>
              <span className="wb-props-summary-text" title={propSummary}>{propSummary}</span>
              <ChevronDown size={14} className="wb-details-chev" aria-hidden="true" />
            </summary>
            <div className="wb-props-list">
          {[0, 1, 2].map((pi) => {
            const enabled = pi < openProps;
            const ms = milestone(pi);
            const propId = gem.propertyIds[pi] ?? null;
            const prop = propId ? index.gemPropById.get(propId) ?? null : null;
            const unknown = prop ? isUnknownMaterial(prop.materialName) : false;

            // Locked and empty: just a quiet hint.
            if (!enabled && !propId) {
              return (
                <div className="wb-prop is-locked" key={pi}>
                  <span className="wb-prop-no">P{pi + 1}</span>
                  <span className="wb-prop-locktext">
                    <Lock size={12} aria-hidden="true" /> Tier {ms} unlocks this property slot
                  </span>
                </div>
              );
            }

            return (
              <div
                className={`wb-prop ${enabled ? 'is-on' : 'is-locked is-warn'}${propId ? ' has-value' : ' is-empty'}`}
                key={pi}
              >
                <div className="wb-prop-head">
                  <span className="wb-prop-no">P{pi + 1}</span>
                  {propId ? (
                    <div className="wb-prop-title">
                      {prop?.name ?? 'Unknown property'}
                      {unknown ? <span className="mini-tag">Unknown</span> : null}
                      {!enabled ? <span className="mini-tag mini-warning">Locked</span> : null}
                    </div>
                  ) : (
                    <div className="wb-prop-title is-empty">No property chosen</div>
                  )}
                  {propId ? (
                    <div className="wb-prop-actions">
                      {prop ? (
                        <button
                          type="button"
                          className="icon-btn wb-iconbtn-sm"
                          onClick={() => openSources(propFocus(`Gem ${gi + 1} · property ${pi + 1}`, prop))}
                          aria-label={`Sources for ${prop.name}`}
                          title="Sources"
                        >
                          <BookOpen size={14} aria-hidden="true" />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="icon-btn wb-iconbtn-sm wb-clear-btn"
                        onClick={() => onProp(gi, pi, null)}
                        aria-label={`Clear property ${pi + 1} in Gem ${gi + 1}`}
                        title="Clear property"
                      >
                        <X size={15} aria-hidden="true" />
                      </button>
                    </div>
                  ) : null}
                </div>

                {propId ? (
                  <>
                    {prop?.text ? <p className="wb-prop-text clamp-2">{prop.text}</p> : null}
                    <div className="wb-prop-foot">
                      <span className="wb-prop-mat">
                        {prop ? (prop.materialName || 'Material not documented') : 'Not in this data snapshot'}
                      </span>
                      <button
                        type="button"
                        className="link-btn wb-prop-change"
                        onClick={() => openPicker({ kind: 'gemProp', slotIndex, gemIndex: gi, propIndex: pi })}
                      >
                        Change
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="wb-prop-foot">
                    <span className="wb-prop-mat">Opened at tier {ms}</span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openPicker({ kind: 'gemProp', slotIndex, gemIndex: gi, propIndex: pi })}
                    >
                      <Plus size={13} aria-hidden="true" /> Choose property
                    </button>
                  </div>
                )}

                {!enabled && propId ? (
                  <p className="wb-hint is-warn">
                    <AlertTriangle size={12} aria-hidden="true" />
                    Tier {ms} unlocks this property slot. It is still selected while locked, so Checks flags it until the tier is raised or the property is cleared.
                  </p>
                ) : null}
              </div>
            );
          })}
            </div>
          </details>
        </div>
      </div>
    </article>
  );
}

export interface GemEditorProps {
  slot: PartySlot;
  slotIndex: number;
  data: AppData;
  index: DataIndexes;
  patch: (updater: (slot: PartySlot) => PartySlot) => void;
  openPicker: OpenPicker;
  openSources: OpenSources;
  /** Issues already filtered to this slot (drives the header count / tick). */
  issues?: ValidationIssue[];
  onOpenChecks?: () => void;
  /** Duplicate a gem into the next free Spell Gem slot (respects the slot count). */
  onDuplicateGem?: (gi: number) => void;
  /** Reset a single gem to an empty tier-1 gem. */
  onResetGem?: (gi: number) => void;
  /** Reset every gem in this slot to empty tier-1 gems. */
  onResetGems?: () => void;
  /** Raise every gem that has a chosen spell in this slot to the gem tier cap. */
  onMaxGems?: () => void;
  /** One-shot sweep trigger after a bulk maximize action. */
  maxPulseKey?: string | number | null;
}

export function GemEditor({
  slot, slotIndex, data, index, patch, openPicker, openSources, issues, onOpenChecks, onDuplicateGem, onResetGem, onResetGems,
  onMaxGems, maxPulseKey,
}: GemEditorProps) {
  const rules = data.rules.spellGemRules;
  const maxTier = rules.maxTier || 15;
  const propertyTiers = rules.propertyTiers && rules.propertyTiers.length ? rules.propertyTiers : FALLBACK_PROPERTY_TIERS;
  const anyGemDirty = slot.gems.some((g) => !!g.spellId || (g.tier || 1) > 1 || g.propertyIds.some(Boolean));
  const anyGemBelowMax = slot.gems.some((g) => !!g.spellId && (g.tier || 1) < maxTier);

  // Slot-count breakdown: base + "Spell Gem Slots" trick materials + Nether Stone.
  const base = defaultGemSlots(data);
  const trickExtra = extraGemSlots({ ...slot, nether: { ...slot.nether, enabled: false } }, index);
  const netherExtra = slot.nether.enabled ? Math.max(0, Math.min(8, slot.nether.extraGemSlots || 0)) : 0;
  const total = gemSlotCount(slot, data, index);
  const gems = slot.gems;
  const filled = gems.filter((g) => !!g.spellId).length;
  const creature = slot.creatureId ? index.creatureById.get(slot.creatureId) ?? null : null;

  const parts: string[] = [`${base} base`];
  if (trickExtra > 0) parts.push(`+ ${trickExtra} from Spell Gem Slots trick material${trickExtra === 1 ? '' : 's'}`);
  if (netherExtra > 0) parts.push(`+ ${netherExtra} from the Nether Stone`);
  const noExtras = trickExtra === 0 && netherExtra === 0;

  const setSpell = (gi: number, spellId: string | null) => {
    patch((s) => ({ ...s, gems: s.gems.map((g, k) => (k === gi ? { ...g, spellId } : g)) }));
  };
  const setTier = (gi: number, next: number) => {
    const tier = Math.max(1, Math.min(maxTier, Math.round(next)));
    patch((s) => ({ ...s, gems: s.gems.map((g, k) => (k === gi ? { ...g, tier } : g)) }));
  };
  // All three property slots are always stored; lowering the tier keeps them (Checks flags the mismatch).
  const setProp = (gi: number, pi: number, propId: string | null) => {
    patch((s) => ({
      ...s,
      gems: s.gems.map((g, k) => (k === gi
        ? { ...g, propertyIds: [0, 1, 2].map((j) => (j === pi ? propId : (g.propertyIds[j] ?? null))) }
        : g)),
    }));
  };

  return (
    <Card
      step="05"
      eyebrow="Spell Gems"
      title={(
        <span className="wb-title-with-issues">
          Spell Gems <SectionIssues issues={issues} />
        </span>
      )}
      actions={(
        <>
          {onMaxGems ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm wb-gem-maxall motion-press"
              onClick={onMaxGems}
              disabled={!anyGemBelowMax}
              title={anyGemBelowMax
                ? `Raise every gem with a chosen spell in this slot to tier ${maxTier}`
                : `No gem with a spell is below tier ${maxTier}`}
            >
              All gems → T{maxTier}
            </button>
          ) : null}
          {onResetGems ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm wb-gem-resetall"
              onClick={onResetGems}
              disabled={!anyGemDirty}
              title="Clear every spell, property and tier in this slot's Spell Gems"
            >
              <RotateCcw size={13} aria-hidden="true" /> Reset gems
            </button>
          ) : null}
          <span className="pill pill-gold wb-gem-pill">
            <Gem size={12} aria-hidden="true" /> {filled}/{gems.length} socketed
          </span>
        </>
      )}
    >
      <p className="wb-gems-explain">
        <Gem size={15} aria-hidden="true" />
        <span>
          <strong>{total} Spell Gem slot{total === 1 ? '' : 's'}</strong> for this creature: {parts.join(' ')}.
          {noExtras ? ' Trick materials with “Spell Gem Slots” and a Nether Stone can add more.' : ''}
        </span>
      </p>

      {gems.length > total ? (
        <p className="wb-hint is-warn" role="status">
          <AlertTriangle size={13} aria-hidden="true" />
          This slot lists {gems.length} gems, but only {total} Spell Gem slots are open. Checks reports the overflow.
        </p>
      ) : null}
      {gems.length < total ? (
        <p className="wb-hint" role="status">
          <Info size={13} aria-hidden="true" />
          {total - gems.length} more Spell Gem slot{total - gems.length === 1 ? '' : 's'} will appear on the next change to this slot.
        </p>
      ) : null}

      <BulkSweep as="div" triggerKey={maxPulseKey} className="wb-gems-sweep">
        <div className="wb-gems-list">
          {gems.map((gem, gi) => (
            <GemCard
              key={gi}
              gem={gem}
              gi={gi}
              totalSlots={total}
              slotIndex={slotIndex}
              creatureName={creature?.name ?? null}
              data={data}
              index={index}
              propertyTiers={propertyTiers}
              onSpell={setSpell}
              onTier={setTier}
              onProp={setProp}
              onDuplicate={onDuplicateGem}
              onReset={onResetGem}
              openPicker={openPicker}
              openSources={openSources}
            />
          ))}
        </div>
      </BulkSweep>

      <p className="wb-footnote">
        <Info size={13} aria-hidden="true" />
        <span>
          {rules.duplicateRule} {rules.classRule} Both are warnings, not hard errors — override them with traits, Relics or gem properties when that is the plan.
        </span>
      </p>
    </Card>
  );
}
