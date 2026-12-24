import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronRight, Sparkles, XCircle } from 'lucide-react';
import type { Build, DataIndexes, PartySlot, ValidationIssue } from '../../lib/types';
import type { PickerRequest } from './types';
import { formatNumber } from '../../lib/format';
import {
  matchGlossaryEntries, resolveGlossaryEntry,
  type GlossaryEntry,
} from '../../data/glossary';
import { GlossaryTerm } from './glossary';
import { InfoTip } from '../../components/InfoTip';

export interface PartyOverviewProps {
  build: Build;
  index: DataIndexes;
  issues: ValidationIssue[];
  onOpenPicker: (req: PickerRequest) => void;
  onOpenChecks: () => void;
  onChooseSpec?: () => void;
  onOpenGear: (slotIndex: number) => void;
  hasSpec: boolean;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** True when the slot has no planned Artifact content at all. */
function artifactIsEmpty(a: PartySlot['artifact']): boolean {
  return !a.typeId && (a.tier || 1) <= 1 && !a.extraUpgrade && !a.spellSlotId
    && !a.statSlots.some(Boolean) && !a.trickSlots.some(Boolean);
}

/* --------------------------------------------------------------------------
   Keyword selection: glossary terms that describe party mechanics (not
   bookkeeping terms like "Trait", "Class" or currency names).
   -------------------------------------------------------------------------- */

const COMBAT_SYNERGY_IDS = new Set<string>([
  'term:timeline', 'term:provoke', 'term:dodge', 'term:critical-hit', 'term:damage-types',
  'term:charges', 'term:spell-potency', 'term:retribution', 'term:infusion', 'term:minion',
  'term:buff', 'term:debuff',
]);
const MECHANIC_SYNERGY_IDS = new Set<string>(['term:spell-gem']);

function isSynergyKeyword(entry: GlossaryEntry): boolean {
  if (entry.category === 'status') return true;
  if (entry.category === 'stat') return entry.id !== 'term:total-stats';
  if (entry.category === 'combat') return COMBAT_SYNERGY_IDS.has(entry.id);
  if (entry.category === 'mechanic') return MECHANIC_SYNERGY_IDS.has(entry.id);
  return false;
}

function keywordTone(entry: GlossaryEntry): 'buff' | 'debuff' | 'stat' | 'combat' | 'mechanic' {
  if (entry.category === 'status') return entry.kind === 'Buff' ? 'buff' : 'debuff';
  if (entry.category === 'stat') return 'stat';
  if (entry.category === 'combat') return 'combat';
  return 'mechanic';
}

/* --------------------------------------------------------------------------
   Coverage roles: compact heuristic checklist derived from the same text.
   These are hint groups (not combat math) — each InfoTip says what counts.
   -------------------------------------------------------------------------- */

interface CoverageDef {
  id: string;
  label: string;
  hint: string;
  ids?: readonly string[];
  /** Additional text-level words (non-glossary wording) that count for this role. */
  text?: RegExp;
  /** Count any glossary status of this kind (Buff / Debuff). */
  statusKind?: 'Buff' | 'Debuff';
}

const COVERAGE_DEFS: readonly CoverageDef[] = [
  {
    id: 'offense',
    label: 'Offense',
    hint: 'Attack, Intellect, Critical Hit, damage-type, Retribution or Berserk keywords (or damage wording).',
    ids: ['term:attack', 'term:intelligence', 'term:critical-hit', 'term:damage-types', 'term:retribution', 'term:berserk'],
    text: /\b(?:attack|attacks|intellect|critical|crit|damage|damages)\b/i,
  },
  {
    id: 'survival',
    label: 'Survival',
    hint: 'Health, Defense, Barrier, Protected, Warded, Immune, Agile, Mending, Rebirth or Dodge keywords (or heal/shield wording).',
    ids: ['term:health', 'term:defense', 'term:barrier', 'term:protected', 'term:warded', 'term:immune', 'term:agile', 'term:mending', 'term:rebirth', 'term:shelled', 'term:stone', 'term:defensive', 'term:invisible', 'term:dodge'],
    text: /\b(?:heal|heals|healing|shield|shields|survive|survives)\b/i,
  },
  {
    id: 'cleanse-revive',
    label: 'Cleanse / revive',
    hint: 'Cleanse, dispel, resurrect, revive, Mending or Rebirth wording in trait, spell or gear text.',
    ids: ['term:mending', 'term:rebirth'],
    text: /\b(?:cleanse|cleanses|cleansed|dispel|dispels|resurrect|resurrects|revive|revives)\b/i,
  },
  {
    id: 'debuffs',
    label: 'Debuffs',
    hint: 'Any debuff status keyword (Burning, Poisoned, Bleeding, Vulnerable, …).',
    statusKind: 'Debuff',
  },
  {
    id: 'buffs',
    label: 'Buffs',
    hint: 'Any buff status keyword (Barrier, Berserk, Agile, Savage, …).',
    statusKind: 'Buff',
  },
  {
    id: 'speed',
    label: 'Speed / turns',
    hint: 'Speed, Timeline or Agile keywords (or extra-turn / turn-order wording).',
    ids: ['term:speed', 'term:timeline', 'term:agile'],
    text: /\b(?:turn order|extra turn|additional turn|faster)\b/i,
  },
  {
    id: 'provoke',
    label: 'Provoke / taunt',
    hint: 'Provoke or Taunting keywords (or provoke/taunt wording).',
    ids: ['term:provoke', 'term:taunting'],
    text: /\b(?:provoke|provokes|provoked|taunt|taunts)\b/i,
  },
  {
    id: 'minions',
    label: 'Minions',
    hint: 'Minion keyword or summon wording in trait, spell or gear text.',
    ids: ['term:minion'],
    text: /\b(?:summon|summons|summoned)\b/i,
  },
  {
    id: 'spell-engine',
    label: 'Spell engine',
    hint: 'Charges, Spell Potency, Spell Gem, Arcane or Infusion keywords plus Intellect.',
    ids: ['term:charges', 'term:spell-potency', 'term:spell-gem', 'term:arcane', 'term:infusion', 'term:intelligence'],
  },
];

interface SlotScan {
  slotIndex: number;
  playerName: string;
  keywords: Map<string, number>;
  statusKinds: Set<string>;
  text: string;
  traitIds: string[];
}

interface KeywordRow {
  entry: GlossaryEntry;
  tone: ReturnType<typeof keywordTone>;
  bySlot: Map<number, number>;
  slotCount: number;
  total: number;
}

const DEFAULT_VISIBLE_ROWS = 10;

/** Compact party synergy matrix: shared mechanics, coverage gaps, warnings and next steps. */
export function PartyOverview({
  build, index, issues, onOpenPicker, onOpenChecks, onChooseSpec, onOpenGear, hasSpec,
}: PartyOverviewProps) {
  const partySize = build.party.length;
  const [showAll, setShowAll] = useState(false);

  const scan = useMemo(() => {
    const scans: SlotScan[] = [];
    const addText = (slotScan: SlotScan, value: string | null | undefined) => {
      if (!value) return;
      slotScan.text += ` ${value}`;
      for (const entry of matchGlossaryEntries(value)) {
        if (!isSynergyKeyword(entry)) continue;
        slotScan.keywords.set(entry.id, (slotScan.keywords.get(entry.id) ?? 0) + 1);
        if (entry.category === 'status') slotScan.statusKinds.add(entry.kind);
      }
    };

    build.party.forEach((slot, slotIndex) => {
      if (!slot.creatureId) return;
      const creature = index.creatureById.get(slot.creatureId) ?? null;
      const fusion = slot.fusionId ? index.creatureById.get(slot.fusionId) ?? null : null;
      const hasFusion = !!creature && !!fusion && fusion.id !== creature.id;
      const slotScan: SlotScan = {
        slotIndex,
        playerName: creature?.name ?? 'Unknown creature',
        keywords: new Map(),
        statusKinds: new Set(),
        text: '',
        traitIds: [],
      };

      const innate = creature ? index.traitById.get(creature.traitId) ?? null : null;
      if (innate) {
        slotScan.traitIds.push(innate.id);
        addText(slotScan, innate.text);
      }
      if (hasFusion && fusion) {
        const fused = index.traitById.get(fusion.traitId) ?? null;
        if (fused) {
          slotScan.traitIds.push(fused.id);
          addText(slotScan, fused.text);
        }
      }
      if (slot.artifactTraitId) {
        const artTrait = index.traitById.get(slot.artifactTraitId) ?? null;
        if (artTrait) {
          slotScan.traitIds.push(artTrait.id);
          addText(slotScan, artTrait.text);
        }
      }
      const artType = slot.artifact.typeId ? index.artifactTypeById.get(slot.artifact.typeId) ?? null : null;
      addText(slotScan, artType?.note);
      for (const id of [...slot.artifact.statSlots, ...slot.artifact.trickSlots]) {
        if (!id) continue;
        addText(slotScan, index.artModById.get(id)?.text);
      }
      if (slot.artifact.spellSlotId) {
        addText(slotScan, index.spellById.get(slot.artifact.spellSlotId)?.text);
      }
      for (const gem of slot.gems) {
        if (gem.spellId) addText(slotScan, index.spellById.get(gem.spellId)?.text);
        for (const pid of gem.propertyIds) {
          if (pid) addText(slotScan, index.gemPropById.get(pid)?.text);
        }
      }
      scans.push(slotScan);
    });

    const keywordMap = new Map<string, { entry: GlossaryEntry; bySlot: Map<number, number>; total: number }>();
    for (const slotScan of scans) {
      for (const [id, count] of slotScan.keywords) {
        let row = keywordMap.get(id);
        if (!row) {
          const entry = resolveGlossaryEntry(id);
          if (!entry) continue;
          row = { entry, bySlot: new Map(), total: 0 };
          keywordMap.set(id, row);
        }
        row.bySlot.set(slotScan.slotIndex, count);
        row.total += count;
      }
    }
    const rows: KeywordRow[] = [...keywordMap.values()]
      .map(({ entry, bySlot, total }) => ({
        entry,
        tone: keywordTone(entry),
        bySlot,
        slotCount: bySlot.size,
        total,
      }))
      .sort((a, b) => b.slotCount - a.slotCount || b.total - a.total || a.entry.title.localeCompare(b.entry.title));

    const sharedCount = rows.filter((r) => r.slotCount >= 2).length;

    // Warnings: does-not-stack traits placed more than once across active trait slots.
    const traitOccurrences = new Map<string, number[]>();
    for (const slotScan of scans) {
      for (const id of slotScan.traitIds) {
        const arr = traitOccurrences.get(id) ?? [];
        arr.push(slotScan.slotIndex);
        traitOccurrences.set(id, arr);
      }
    }
    const conflicts = [...traitOccurrences.entries()]
      .filter(([id, slots]) => slots.length > 1 && !!index.traitById.get(id)?.doesNotStack)
      .map(([id, slots]) => ({
        id,
        name: index.traitById.get(id)?.name ?? 'Unknown trait',
        slots: [...new Set(slots)].sort((a, b) => a - b),
        repeats: slots.length,
      }))
      .sort((a, b) => b.repeats - a.repeats || a.name.localeCompare(b.name));

    const coverage = COVERAGE_DEFS.map((def) => {
      const slots: number[] = [];
      for (const slotScan of scans) {
        const keywordHit = (def.ids ?? []).some((id) => slotScan.keywords.has(id));
        const statusHit = !def.statusKind || slotScan.statusKinds.has(def.statusKind);
        const textHit = !def.text || def.text.test(slotScan.text);
        if (keywordHit || (def.statusKind && statusHit) || (def.text && textHit)) slots.push(slotScan.slotIndex);
      }
      return { def, slots };
    });

    return { scans, rows, sharedCount, conflicts, coverage };
  }, [build.party, index]);

  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.filter((i) => i.severity === 'warning').length;
  const unfilled = build.party.findIndex((s) => !s.creatureId);
  const unfused = build.party.findIndex((s) => !!s.creatureId && (!s.fusionId || s.fusionId === s.creatureId));
  const noArtifact = build.party.findIndex((s) => !!s.creatureId && artifactIsEmpty(s.artifact) && !s.artifactTraitId);

  const actions: { key: string; label: string; onClick: () => void; primary?: boolean }[] = [];
  if (unfilled >= 0) {
    const idx = unfilled;
    actions.push({ key: 'creature', label: `Choose creature · Slot ${pad2(idx + 1)}`, onClick: () => onOpenPicker({ kind: 'creature', slotIndex: idx }), primary: true });
  }
  if (unfilled < 0 && unfused >= 0) {
    const idx = unfused;
    actions.push({ key: 'fusion', label: `Choose fusion partner · Slot ${pad2(idx + 1)}`, onClick: () => onOpenPicker({ kind: 'fusion', slotIndex: idx }), primary: true });
  }
  if (!hasSpec && onChooseSpec) {
    actions.push({ key: 'spec', label: 'Choose specialization', onClick: onChooseSpec, primary: unfilled < 0 && unfused < 0 });
  }
  if (noArtifact >= 0 && unfilled < 0) {
    const idx = noArtifact;
    actions.push({ key: 'gear', label: `Open gear · Slot ${pad2(idx + 1)}`, onClick: () => onOpenGear(idx) });
  }

  const sharedRows = scan.rows.filter((r) => r.slotCount >= 2);
  const singleRows = scan.rows.filter((r) => r.slotCount < 2);
  const defaultRows = sharedRows.length >= DEFAULT_VISIBLE_ROWS
    ? sharedRows.slice(0, DEFAULT_VISIBLE_ROWS)
    : [
      ...sharedRows,
      ...singleRows.slice(0, Math.max(3, DEFAULT_VISIBLE_ROWS - sharedRows.length)),
    ];
  const visibleRows = showAll ? scan.rows : defaultRows;
  const hiddenRows = Math.max(0, scan.rows.length - visibleRows.length);
  const slots = build.party.map((_, i) => i);
  const rowStyle = {
    gridTemplateColumns: `minmax(104px, 150px) repeat(${Math.max(1, slots.length)}, minmax(18px, 1fr)) 42px`,
  };

  return (
    <section className="wb-overview wb-synergy" aria-label="Party synergy">
      <header className="wb-overview-head">
        <div className="wb-overview-title-wrap">
          <span className="obs-section-rune" aria-hidden="true" />
          <h2 className="wb-overview-title">Party synergy</h2>
        </div>
        <span className="wb-overview-facts">
          {scan.scans.length > 0 ? (
            <span>
              {scan.sharedCount > 0 ? `${scan.sharedCount} shared` : 'no shared mechanics'} · {scan.rows.length} keyword{scan.rows.length === 1 ? '' : 's'} from {scan.scans.length}/{partySize} slots
            </span>
          ) : (
            <span>0/{partySize} creatures chosen</span>
          )}
        </span>
        <button
          type="button"
          className={`wb-overview-checks${errors > 0 ? ' is-error' : warnings > 0 ? ' is-warn' : ' is-ok'}`}
          onClick={onOpenChecks}
          aria-label={`Open Checks: ${errors} error${errors === 1 ? '' : 's'}, ${warnings} warning${warnings === 1 ? '' : 's'}`}
        >
          {errors > 0 ? <XCircle size={12} aria-hidden="true" /> : warnings > 0 ? <AlertTriangle size={12} aria-hidden="true" /> : <CheckCircle2 size={12} aria-hidden="true" />}
          <span>{errors > 0 || warnings > 0 ? `${errors + warnings} check${errors + warnings === 1 ? '' : 's'}` : 'Checks clean'}</span>
        </button>
      </header>

      <div className="wb-syn-body">
        <div className="wb-syn-main">
          <div className="wb-syn-matrix" role="table" aria-label="Mechanic keyword by slot">
            <div className="wb-syn-row is-head" role="row" style={rowStyle}>
              <span role="columnheader" className="wb-syn-kw-col">Mechanic</span>
              {slots.map((i) => (
                <span
                  key={i}
                  role="columnheader"
                  className="wb-syn-cell wb-syn-colhead"
                  aria-label={`Slot ${pad2(i + 1)}${build.party[i].creatureId ? '' : ' — empty'}`}
                >
                  {pad2(i + 1)}
                </span>
              ))}
              <span role="columnheader" className="wb-syn-total wb-syn-colhead">Slots</span>
            </div>

            {scan.scans.length === 0 ? (
              <div className="wb-syn-empty">
                <Sparkles size={13} aria-hidden="true" />
                <span>Pick creatures to map shared mechanics, theme coverage and no-stack overlaps.</span>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => onOpenPicker({ kind: 'creature', slotIndex: 0 })}>
                  Choose creature
                </button>
              </div>
            ) : scan.rows.length === 0 ? (
              <div className="wb-syn-empty">
                <Sparkles size={13} aria-hidden="true" />
                <span>No glossary mechanics found in the current trait, spell or gear text.</span>
              </div>
            ) : (
              <>
                {visibleRows.map((row) => {
                  const shared = row.slotCount >= 2;
                  const inAll = scan.scans.length >= 3 && row.slotCount === scan.scans.length;
                  return (
                    <div
                      key={row.entry.id}
                      role="row"
                      className={`wb-syn-row${shared ? ' is-shared' : ''}${inAll ? ' is-party' : ''}`}
                      data-tone={row.tone}
                      style={rowStyle}
                    >
                      <span role="cell" className="wb-syn-kw">
                        <GlossaryTerm term={row.entry.id} variant="chip">{row.entry.title}</GlossaryTerm>
                      </span>
                      {slots.map((i) => {
                        const count = row.bySlot.get(i) ?? 0;
                        return (
                          <span
                            key={i}
                            role="cell"
                            className={`wb-syn-cell${count > 0 ? ' is-on' : ''}`}
                            aria-label={count > 0 ? `Slot ${pad2(i + 1)}: ${count} source${count === 1 ? '' : 's'}` : undefined}
                          >
                            {count > 0 ? (
                              <>
                                <i aria-hidden="true" />
                                {count > 1 ? <b aria-hidden="true">{count}</b> : null}
                              </>
                            ) : null}
                          </span>
                        );
                      })}
                      <span role="cell" className="wb-syn-total" aria-label={`${row.slotCount} of ${partySize} slots`}>
                        {row.slotCount}/{partySize}
                      </span>
                    </div>
                  );
                })}
                {(hiddenRows > 0 || showAll) && scan.rows.length > DEFAULT_VISIBLE_ROWS ? (
                  <button
                    type="button"
                    className="link-btn wb-syn-more"
                    aria-expanded={showAll}
                    onClick={() => setShowAll((v) => !v)}
                  >
                    {showAll ? 'Show shared + top single-slot mechanics' : `Show all ${scan.rows.length} keywords (${hiddenRows} more)`}
                  </button>
                ) : null}
              </>
            )}
          </div>

          <div className="wb-syn-coverage" role="group" aria-label="Theme coverage hints">
            <span className="wb-overview-next-kicker">Coverage</span>
            <div className="wb-syn-cov-list">
              {scan.coverage.map(({ def, slots: hitSlots }) => {
                const n = hitSlots.length;
                const state = n >= 2 ? 'shared' : n === 1 ? 'single' : 'gap';
                return (
                  <InfoTip
                    key={def.id}
                    plain
                    placement="top"
                    className="wb-syn-cov-tip"
                    triggerClassName={`wb-syn-cov is-${state}`}
                    label={`${def.label} coverage: ${n} of ${partySize} slot${partySize === 1 ? '' : 's'}${n === 0 ? ' — gap' : ''}`}
                    content={(
                      <span className="wb-syn-cov-tip-body">
                        <b>{def.label}: {n === 0 ? 'gap' : `${n}/${partySize} slots`}.</b> {def.hint}
                        {n > 0 ? ` In Slot ${hitSlots.map((s) => pad2(s + 1)).join(', ')}.` : ' No current party text matches this hint.'}
                      </span>
                    )}
                  >
                    <span className="wb-syn-cov-label">{def.label}</span>
                    <span className="wb-syn-cov-bar" aria-hidden="true">
                      {slots.map((i) => <i key={i} className={hitSlots.includes(i) ? 'is-on' : ''} />)}
                    </span>
                    <span className="wb-syn-cov-n">{n === 0 ? 'gap' : `${n}/${partySize}`}</span>
                  </InfoTip>
                );
              })}
            </div>
          </div>
        </div>

        <div className="wb-overview-side">
          {scan.conflicts.length > 0 ? (
            <div className="wb-syn-flags" aria-label="Synergy warnings">
              <span className="wb-overview-next-kicker">Warnings</span>
              <ul className="wb-syn-flag-list">
                {scan.conflicts.slice(0, 2).map((conflict) => (
                  <li key={conflict.id} className="wb-syn-flag">
                    <AlertTriangle size={11} aria-hidden="true" />
                    <span>
                      <b>{conflict.name}</b> does not stack — placed {conflict.repeats}× in Slot {conflict.slots.map((s) => pad2(s + 1)).join(', ')}.
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="wb-overview-next" aria-label="Next actions">
            <span className="wb-overview-next-kicker">Next steps</span>
            {actions.length > 0 ? (
              <ul className="wb-overview-actions">
                {actions.slice(0, 3).map((action) => (
                  <li key={action.key}>
                    <button
                      type="button"
                      className={`wb-overview-action${action.primary ? ' is-primary' : ''}`}
                      onClick={action.onClick}
                    >
                      {action.key === 'spec' ? <Sparkles size={11} aria-hidden="true" /> : null}
                      <span>{action.label}</span>
                      <ChevronRight size={11} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="wb-overview-done">
                <CheckCircle2 size={12} aria-hidden="true" /> Party looks complete — refine gear in Team.
              </p>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
