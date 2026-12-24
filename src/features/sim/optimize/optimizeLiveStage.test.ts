import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  INFEASIBLE_PHASE,
  MERGING_PHASE,
  PHASE_DEFS,
  OptimizeLiveStage,
  beatKindForPhase,
  buildRibbonCells,
  deriveLanes,
  formatOutcome,
  isDonePhase,
  parseEvaluated,
  parseVariantCounts,
  phaseToCellIndex,
  resolvePoolInfo,
  segmentsForPct,
  shortLabelForPhase,
  variantReadout,
  type OptimizeLiveStageProps,
} from './OptimizeLiveStage';
import { encodeCandidatePoolMode } from '../../../lib/sim/candidatePools';

/* -------------------------------------------------------------------------- */
/* helpers                                                                     */
/* -------------------------------------------------------------------------- */

const ALL_MOVES = ['roster', 'fusions', 'order', 'traits', 'gems', 'artifacts', 'relics', 'perks', 'cards'] as const;
const ALL_MOVES_ON = Object.fromEntries(ALL_MOVES.map((m) => [m, true])) as Record<typeof ALL_MOVES[number], boolean>;

const TEST_DATA = {
  creatures: [
    { id: 'creature:animatus', name: 'Animatus', klass: 'Death', traitName: 'Brilliant Creation', sprite: 'sprites/spr_crits_battle_1001.png' },
    { id: 'creature:dread-wight', name: 'Dread Wight', klass: 'Death', traitName: 'Forbearance', sprite: 'sprites/spr_crits_battle_1002.png' },
    { id: 'creature:asclepias-fae', name: 'Asclepias Fae', klass: 'Nature', traitName: 'Dark Embrace', sprite: 'sprites/spr_crits_battle_1003.png' },
    { id: 'creature:blessed-chimera', name: 'Blessed Chimera', klass: 'Life', traitName: 'Frenzy', sprite: 'sprites/spr_crits_battle_1004.png' },
    { id: 'creature:gravekeeper', name: 'Gravekeeper', klass: 'Death', traitName: 'Armiger Strike', sprite: 'sprites/spr_crits_battle_1005.png' },
    { id: 'creature:lich-king', name: 'Lich King', klass: 'Death', traitName: 'Blood Weapon', sprite: 'sprites/spr_crits_battle_1006.png' },
    { id: 'creature:reclusive-wight', name: 'Reclusive Wight', klass: 'Death', traitName: 'Resurrection Code', sprite: 'sprites/spr_crits_battle_1007.png' },
    { id: 'creature:dusk-ossein', name: 'Dusk Ossein', klass: 'Death', traitName: 'Undeath', sprite: 'sprites/spr_crits_battle_1008.png' },
    { id: 'creature:terror-wight', name: 'Terror Wight', klass: 'Death', traitName: 'Death Touch', sprite: 'sprites/spr_crits_battle_1009.png' },
    { id: 'creature:eldritch-grimoire', name: 'Eldritch Grimoire', klass: 'Sorcery', traitName: 'Eldritch Essence', sprite: 'sprites/spr_crits_battle_1010.png' },
    { id: 'creature:lich-necromancer', name: 'Lich Necromancer', klass: 'Death', traitName: 'Necromastery', sprite: 'sprites/spr_crits_battle_1011.png' },
    { id: 'creature:lich-bloodletter', name: 'Lich Bloodletter', klass: 'Death', traitName: 'Heretic Blood', sprite: 'sprites/spr_crits_battle_1012.png' },
  ],
  spells: [
    { id: 'spell:corpse-explosion', name: 'Corpse Explosion' },
    { id: 'spell:summon-zombie', name: 'Summon Zombie' },
    { id: 'spell:corpse-shield', name: 'Corpse Shield' },
    { id: 'spell:dark-summoning', name: 'Dark Summoning' },
  ],
  traits: [
    { id: 'trait:frenzy', name: 'Frenzy' },
    { id: 'trait:undeath', name: 'Undeath' },
    { id: 'trait:dark-embrace', name: 'Dark Embrace' },
    { id: 'trait:armiger-strike', name: 'Armiger Strike' },
    { id: 'trait:blood-weapon', name: 'Blood Weapon' },
  ],
  perks: [{ id: 'perk:animator:thrive-on-death', name: 'Thrive on Death' }],
  relics: [{ id: 'relic:arbiter', name: 'Arbiter' }],
  cards: [{ id: 'cardset:inquisitor', family: 'Inquisitor' }],
  gemProps: [{ id: 'gemprop:increaseddamage', name: 'Increased Damage' }],
  rules: { artifactTypes: [{ id: 'staff', name: 'Staff' }, { id: 'shield', name: 'Shield' }] },
  reference: { guilds: [{ id: 'death', name: 'Death' }] },
  specs: [{ id: 'spec:animator', name: 'Animator' }],
};

function slot(i: number, primary: string, fusion: string, artifactType = 'staff') {
  return {
    id: `slot_${i + 1}`,
    creatureId: primary,
    fusionId: fusion,
    artifact: {
      typeId: artifactType,
      tier: 50,
      extraUpgrade: true,
      statSlots: ['artmod:intelligence', 'artmod:intelligence', 'artmod:health'],
      trickSlots: ['artmod:spellpotency', 'artmod:damagereduction'],
      spellSlotId: 'spell:corpse-explosion',
    },
    artifactTraitId: 'trait:frenzy',
    nether: { enabled: true, rarity: 375, traitIds: ['trait:frenzy', 'trait:undeath', null], spellIds: ['spell:corpse-explosion', null, null], extraGemSlots: 1, note: '' },
    gems: [
      { spellId: 'spell:corpse-explosion', tier: 15, propertyIds: ['gemprop:increaseddamage', null, null] },
      { spellId: 'spell:summon-zombie', tier: 15, propertyIds: [null, null, null] },
      { spellId: 'spell:corpse-shield', tier: 15, propertyIds: [null, null, null] },
      { spellId: 'spell:dark-summoning', tier: 15, propertyIds: [null, null, null] },
    ],
    notes: '',
  };
}

const SOURCE_PARTY: [string, string][] = [
  ['creature:animatus', 'creature:reclusive-wight'],
  ['creature:dread-wight', 'creature:dusk-ossein'],
  ['creature:asclepias-fae', 'creature:terror-wight'],
  ['creature:blessed-chimera', 'creature:eldritch-grimoire'],
  ['creature:gravekeeper', 'creature:lich-necromancer'],
  ['creature:lich-king', 'creature:lich-bloodletter'],
];

function makeBuild(partyOverride?: [string, string][], opts: { emptySlots?: number; duplicatePrimary?: boolean } = {}) {
  let pairs = partyOverride ?? SOURCE_PARTY;
  if (opts.duplicatePrimary) pairs = pairs.map(([p, f]) => ['creature:animatus', f]);
  const party = Array.from({ length: 6 }, (_, i) => {
    if (opts.emptySlots != null && i >= opts.emptySlots) {
      return { ...slot(i, '', ''), creatureId: null, fusionId: null, artifact: { ...slot(i, '', '').artifact, typeId: null }, artifactTraitId: null, nether: { enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' }, gems: [] };
    }
    const [p, f] = pairs[i] ?? [null, null];
    return slot(i, p as string, f as string, 'staff');
  });
  return {
    id: 'demo_anim_end',
    name: 'Animator — Corpse Bloom (Endgame)',
    createdAt: '',
    updatedAt: '',
    dataVersion: '',
    notes: '',
    specializationId: 'spec:animator',
    ascensionAllSpecs: false,
    party,
    perkRanks: {},
    perkOrder: [],
    anointments: ['perk:animator:thrive-on-death'],
    relics: [{ id: 'relic_1', relicId: 'relic:arbiter', bearer: 0, rank: 100 }],
    cardTargets: { 'cardset:inquisitor': 3 },
    guildTargets: { death: 50 },
  };
}

function makeRequest(patch: Record<string, any> = {}) {
  return {
    buildId: 'demo_anim_end',
    build: makeBuild(),
    sim: {},
    goals: {},
    acquisition: { hardMaxRd: null, softCost: false, maxCost: null },
    moves: { ...ALL_MOVES_ON },
    specMode: 'lock',
    candidateMode: 'all',
    fusionPolicy: 'prefer',
    gearPolicy: 'free',
    partnerPoolScope: 'same',
    locks: {},
    allowedSpecIds: null,
    ...patch,
  };
}

function makeResult() {
  // Accepted party intentionally differs from the source order to prove Done reads the real result build.
  const acceptedParty: [string, string][] = [
    ['creature:gravekeeper', 'creature:lich-necromancer'],
    ['creature:dread-wight', 'creature:dusk-ossein'],
    ['creature:asclepias-fae', 'creature:terror-wight'],
    ['creature:blessed-chimera', 'creature:eldritch-grimoire'],
    ['creature:animatus', 'creature:reclusive-wight'],
    ['creature:lich-king', 'creature:lich-bloodletter'],
  ];
  return {
    judged: 2440,
    evaluatedCreatures: 1362,
    elapsedMs: 21213,
    specMode: 'lock',
    chosenSpecName: 'Animator',
    infeasible: false,
    alternatives: Array.from({ length: 9 }, (_, i) => ({ rank: i + 2, build: makeBuild() })),
    best: {
      rank: 1,
      score: 496400,
      label: 'Gravekeeper + Lich Necromancer',
      summary: 'Accepted result summary.',
      metrics: { expectedDamage: 969604004, survivabilityPct: 80.5, ttkTurns: 1, consistencyPct: 100, fusedCount: 6 },
      build: makeBuild(acceptedParty),
      changes: [],
    },
  };
}

function render(props: OptimizeLiveStageProps = {}): string {
  return renderToStaticMarkup(createElement(OptimizeLiveStage, props));
}

function decode(html: string): string {
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function imgSrcs(html: string): string[] {
  const out: string[] = [];
  const re = /<img\b[^>]*\bsrc="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) out.push(m[1]);
  return out;
}

function tileSprites(html: string): string[] {
  const out: string[] = [];
  const re = /<span class="ols-tile-sprite"[^>]*>[\s\S]*?<img\b[^>]*\bsrc="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) out.push(m[1].split('/').pop() ?? '');
  return out;
}

function liveProps(phase: string, pct: number, extra: Partial<OptimizeLiveStageProps> = {}): OptimizeLiveStageProps {
  return {
    phase,
    pct,
    detail: '',
    request: makeRequest(),
    data: TEST_DATA,
    variants: [
      { key: 'balanced', label: 'Balanced', pct, phase },
      { key: 'fusion', label: 'Fusion-focused', pct: Math.max(0, pct - 2), phase },
      { key: 'roster', label: 'Roster-focused', pct: Math.max(0, pct - 3), phase },
      { key: 'gear', label: 'Gear-focused', pct: Math.max(0, pct - 4), phase },
    ],
    ...extra,
  };
}

const ALLOWED_IMG_PREFIXES = [
  'sprites/spr_crits_battle_',
  'sprites/icons/statuses/burning.png',
  'sprites/icons/relics/',
];

function assertOnlyRealSemanticAssets(html: string): void {
  for (const src of imgSrcs(html)) {
    const clean = src.replace(/^\/+/, '');
    expect(
      ALLOWED_IMG_PREFIXES.some((p) => clean.includes(p)),
      `unexpected asset ${src}`,
    ).toBe(true);
  }
  expect(html).not.toMatch(/icons\/(emblems|classes|resources|minions)\//);
  expect(html).not.toMatch(/icons\/specs\//);
}

/* -------------------------------------------------------------------------- */
/* pipeline / ribbon cells                                                     */
/* -------------------------------------------------------------------------- */

describe('buildRibbonCells (verbatim optimizer phases)', () => {
  it('builds the ordered pipeline from enabled moves with exact phase labels', () => {
    const cells = buildRibbonCells({ moves: { ...ALL_MOVES_ON }, specMode: 'lock', hasFusionVariant: true });
    expect(cells.map((c) => c.phase)).toEqual([
      'Scoring candidate pools',
      'Searching creature roster & fusions',
      'Pairing fusion partners',
      'Searching party order',
      'Searching trait placement',
      'Searching Spell Gems',
      'Searching Artifacts',
      'Searching Relics',
      'Searching Perks & Anointments',
      'Searching Cards & Guilds',
      'Refining fusion pairings after gear',
      'Refining roster & fusions',
      'Refining gear after structure',
      'Ranking results',
      'Enriching finalists',
      'Merging variant results',
      'Done',
    ]);
    const defPhases = new Set(PHASE_DEFS.map((d) => d.phase));
    for (const cell of cells) expect(defPhases.has(cell.phase)).toBe(true);
    expect(cells.some((c) => c.phase.includes('Checking specializations'))).toBe(false);
    expect(cells.some((c) => c.phase.includes('Revisiting specializations'))).toBe(false);
  });

  it('removes disabled move phases instead of greying them, and tags party order as gated', () => {
    const moves = { ...ALL_MOVES_ON, roster: false, fusions: false, gems: false, relics: false, cards: false, order: false };
    const cells = buildRibbonCells({ moves, hasFusionVariant: true });
    const phases = cells.map((c) => c.phase);
    expect(phases).not.toContain('Searching creature roster & fusions');
    expect(phases).not.toContain('Pairing fusion partners');
    expect(phases).not.toContain('Refining fusion pairings after gear');
    expect(phases).not.toContain('Searching Spell Gems');
    expect(phases).not.toContain('Searching Relics');
    expect(phases).not.toContain('Searching Cards & Guilds');
    expect(phases).toEqual(expect.arrayContaining([
      'Scoring candidate pools', 'Searching party order', 'Searching trait placement',
      'Searching Artifacts', 'Searching Perks & Anointments', 'Ranking results', 'Done',
    ]));
    const order = cells.find((c) => c.phase === 'Searching party order');
    expect(order?.gated).toBe(true);
    expect(order?.kind).toBe('order');
  });

  it('adds specialization cells only in choose mode and tags gear policies', () => {
    const locked = buildRibbonCells({ specMode: 'lock' });
    const choose = buildRibbonCells({ specMode: 'choose', gearPolicy: 'upgrade' });
    expect(locked.some((c) => c.phase === 'Checking specializations')).toBe(false);
    expect(choose[1].phase).toBe('Checking specializations');
    const revisitIdx = choose.findIndex((c) => c.phase === 'Revisiting specializations');
    expect(revisitIdx).toBeGreaterThan(choose.findIndex((c) => c.phase === 'Refining gear after structure'));
    expect(revisitIdx).toBeLessThan(choose.findIndex((c) => c.phase === 'Ranking results'));
    expect(choose.find((c) => c.key === 'gems')?.policy).toBe('upgrade');
    expect(choose.find((c) => c.key === 'scoring')?.policy).toBeUndefined();
    const keep = buildRibbonCells({ gearPolicy: 'keep' });
    expect(keep.find((c) => c.key === 'relics')?.policy).toBe('keep');
  });

  it('hides the Fusion-focused extra pass unless a fusion variant is running and appends infeasible', () => {
    const withFusion = buildRibbonCells({ hasFusionVariant: true });
    const without = buildRibbonCells({ hasFusionVariant: false });
    expect(withFusion.some((c) => c.phase === 'Refining fusion pairings after gear')).toBe(true);
    expect(without.some((c) => c.phase === 'Refining fusion pairings after gear')).toBe(false);
    const normal = buildRibbonCells({});
    expect(normal.some((c) => c.phase === INFEASIBLE_PHASE)).toBe(false);
    const infeasible = buildRibbonCells({ phase: INFEASIBLE_PHASE });
    expect(infeasible[infeasible.length - 1].phase).toBe(INFEASIBLE_PHASE);
    expect(infeasible[infeasible.length - 1].kind).toBe('infeasible');
  });
});

/* -------------------------------------------------------------------------- */
/* phase -> active cell index alignment                                        */
/* -------------------------------------------------------------------------- */

describe('phaseToCellIndex (ribbon active cell alignment)', () => {
  const cells = buildRibbonCells({});

  it('maps every canonical worker phase to the exact cell with the same verbatim label', () => {
    for (const def of PHASE_DEFS) {
      if (def.phase === 'Checking specializations' || def.phase === 'Revisiting specializations') continue;
      const idx = phaseToCellIndex(cells, def.phase);
      expect(idx, def.phase).toBeGreaterThanOrEqual(0);
      expect(cells[idx].phase, def.phase).toBe(def.phase);
    }
  });

  it('resolves job-level phases without inventing an active cell', () => {
    expect(phaseToCellIndex(cells, 'Queued')).toBe(-1);
    expect(phaseToCellIndex(cells, 'Starting worker')).toBe(0);
    expect(phaseToCellIndex(cells, 'Starting workers')).toBe(0);
    expect(cells[phaseToCellIndex(cells, 'Starting worker')].phase).toBe('Scoring candidate pools');
    const merging = phaseToCellIndex(cells, MERGING_PHASE);
    expect(cells[merging].phase).toBe(MERGING_PHASE);
    expect(phaseToCellIndex(cells, 'Handling variant error')).toBe(-1);
    expect(phaseToCellIndex(cells, 'Done')).toBe(cells.length - 1);
    expect(cells[phaseToCellIndex(cells, 'Done')].phase).toBe('Done');
    expect(phaseToCellIndex(cells, '')).toBe(-1);
    expect(phaseToCellIndex(cells, null)).toBe(-1);
  });

  it('snaps hidden/disabled move phases to the nearest preceding visible cell', () => {
    const moves = { ...ALL_MOVES_ON, gems: false, relics: false };
    const reduced = buildRibbonCells({ moves, hasFusionVariant: false });
    const gemIdx = phaseToCellIndex(reduced, 'Searching Spell Gems');
    expect(gemIdx).toBeGreaterThanOrEqual(0);
    expect(reduced[gemIdx].phase).toBe('Searching trait placement');
    const relicIdx = phaseToCellIndex(reduced, 'Searching Relics');
    expect(reduced[relicIdx].phase).toBe('Searching Artifacts');
    const refineFusion = phaseToCellIndex(reduced, 'Refining fusion pairings after gear');
    expect(reduced[refineFusion].phase).toBe('Refining roster & fusions');
    const specCheck = phaseToCellIndex(reduced, 'Checking specializations');
    expect(specCheck).toBe(0);
    const specRevisit = phaseToCellIndex(reduced, 'Revisiting specializations');
    expect(reduced[specRevisit].phase).toBe('Refining gear after structure');
  });

  it('returns -1 for unknown phases and handles embedded verbatim labels', () => {
    expect(phaseToCellIndex(cells, 'Thinking about lunch')).toBe(-1);
    expect(phaseToCellIndex(cells, INFEASIBLE_PHASE)).toBe(-1);
    expect(phaseToCellIndex(buildRibbonCells({ phase: INFEASIBLE_PHASE }), INFEASIBLE_PHASE)).toBe(cells.length);
    const embedded = phaseToCellIndex(cells, 'Balanced: Searching Relics — identity, bearer, rank · 732 evaluated');
    expect(cells[embedded].phase).toBe('Searching Relics');
    expect(beatKindForPhase('Searching Relics', cells)).toBe('relics');
    expect(beatKindForPhase('Queued', cells)).toBe('queued');
    expect(beatKindForPhase('Something new', cells)).toBe('scan');
  });

  it('exposes short labels for lanes without changing verbatim phases', () => {
    expect(shortLabelForPhase('Searching Perks & Anointments')).toBe('Perks & Anoint.');
    expect(shortLabelForPhase('Pairing fusion partners')).toBe('Pairing');
    expect(shortLabelForPhase('Starting worker')).toBe('Starting');
    expect(shortLabelForPhase('Refining fusion pairings after gear')).toBe('Refine fusions');
  });
});

/* -------------------------------------------------------------------------- */
/* percentage / parsing / formatting                                           */
/* -------------------------------------------------------------------------- */

describe('segmentsForPct + parsing + formatting', () => {
  it('fills the 8-segment rule from the real pct', () => {
    expect(segmentsForPct(0)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(segmentsForPct(50)).toEqual([1, 1, 1, 1, 0, 0, 0, 0]);
    expect(segmentsForPct(100)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    expect(segmentsForPct(42)).toEqual([1, 1, 1, 0.36, 0, 0, 0, 0]);
    expect(segmentsForPct(-5)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(segmentsForPct(Number.NaN)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(segmentsForPct(3)[0]).toBeCloseTo(0.24);
  });

  it('parses evaluated counts, variant counts and formats real outcomes', () => {
    expect(parseEvaluated('round 1 converged: 165 evaluated · 165 evaluated')).toBe(165);
    expect(parseEvaluated('type, tier, stat/trick mods, spell slot · 606 evaluated')).toBe(606);
    expect(parseEvaluated('1,588 evaluated')).toBe(1588);
    expect(parseEvaluated('spells, tiers, properties')).toBeNull();
    expect(parseVariantCounts('2/4 variants done · Balanced: Pairing fusion partners — partners 27')).toEqual({ done: 2, total: 4 });
    expect(parseVariantCounts('no counts here')).toBeNull();
    expect(isDonePhase('Done')).toBe(true);
    expect(isDonePhase(' Done ')).toBe(true);
    expect(isDonePhase('Donee')).toBe(false);
    expect(formatOutcome(makeResult())).toBe('DUMMY 969.6M · ENEMY 80.5% HP');
    expect(formatOutcome({ best: { metrics: { expectedDamage: 15627, survivabilityPct: 100 } } })).toBe('DUMMY 15.6K · ENEMY 100% HP');
    expect(formatOutcome({ best: {} })).toBeNull();
    expect(formatOutcome(null)).toBeNull();
  });
});

/* -------------------------------------------------------------------------- */
/* pool / variant helpers                                                      */
/* -------------------------------------------------------------------------- */

describe('resolvePoolInfo (real request pool semantics)', () => {
  it('recognizes Burning theme and parses real detail counts', () => {
    const burning = resolvePoolInfo({ candidateMode: 'theme:burning' }, '27 shortlist / 27 partners from Burning theme (27 eligible, 1362 statted)');
    expect(burning.isBurning).toBe(true);
    expect(burning.label).toBe('Burning theme');
    expect(burning.short).toBe('BURNING POOL');
    expect(burning.eligible).toBe(27);
    expect(burning.statted).toBe(1362);
    expect(resolvePoolInfo({ candidateMode: 'efreet-burning' }).isBurning).toBe(true);
    expect(resolvePoolInfo({ candidateMode: 'theme:burning' }, 'later detail without counts', undefined, { eligible: 27, statted: 1362 })).toMatchObject({ eligible: 27, statted: 1362 });
  });

  it('never marks other pools as Burning and derives their labels', () => {
    expect(resolvePoolInfo({ candidateMode: 'all' })).toMatchObject({ isBurning: false, label: 'All creatures' });
    expect(resolvePoolInfo({ candidateMode: 'build' })).toMatchObject({ isBurning: false, label: 'Current build' });
    expect(resolvePoolInfo({ candidateMode: 'custom' })).toMatchObject({ isBurning: false, label: 'Custom pool' });
    expect(resolvePoolInfo({ candidateMode: 'class:Sorcery' })).toMatchObject({ isBurning: false, label: 'Sorcery class' });
    expect(resolvePoolInfo({ candidateMode: 'family:Efreet' })).toMatchObject({ isBurning: false, label: 'Efreet family' });
    expect(resolvePoolInfo({ candidateMode: 'theme:poison' })).toMatchObject({ isBurning: false, label: 'Poison theme' });
    expect(resolvePoolInfo({ candidateMode: 'all' }, '', 'Saved pool label')).toMatchObject({ isBurning: false, label: 'Saved pool label' });
    expect(resolvePoolInfo(null).isBurning).toBe(false);
  });

  it('derives readable labels for encoded multi-pool selections and filters', () => {
    const multi = encodeCandidatePoolMode({ modes: ['theme:burning', 'theme:poison'] });
    expect(multi.startsWith('multi:')).toBe(true);
    const info = resolvePoolInfo({ candidateMode: multi });
    expect(info.isBurning).toBe(false);
    expect(info.label).toBe('Burning theme + Poison theme');
    const filtered = encodeCandidatePoolMode({ modes: ['theme:minions'], classes: ['Sorcery'], families: ['Efreet'], origins: ['guild'] });
    const filteredInfo = resolvePoolInfo({ candidateMode: filtered });
    expect(filteredInfo.label).toContain('Sorcery class only');
    expect(filteredInfo.label).toContain('Efreet family only');
    expect(filteredInfo.label).toContain('guild origin only');
  });
});

describe('deriveLanes + variantReadout', () => {
  it('uses explicit per-variant progress when provided', () => {
    const lanes = deriveLanes({
      pct: 42, phase: 'Searching Spell Gems',
      variants: [
        { key: 'balanced', label: 'Balanced', pct: 42, phase: 'Searching Spell Gems' },
        { key: 'fusion', label: 'Fusion-focused', pct: 51, phase: 'Searching Relics' },
        { key: 'roster', label: 'Roster-focused', pct: 40, phase: 'Searching Spell Gems' },
        { key: 'gear', label: 'Gear-focused', pct: 39, phase: 'Searching Artifacts' },
      ],
    });
    expect(lanes.map((l) => l.key)).toEqual(['balanced', 'fusion', 'roster', 'gear']);
    expect(lanes.find((l) => l.lead)?.key).toBe('fusion');
    expect(variantReadout(lanes)).toBe('VARIANTS 0/4 · FUSION-FOCUSED LEAD');
  });

  it('marks all lanes done on Done and pending on Queued', () => {
    const done = deriveLanes({
      pct: 100, phase: 'Done', isDone: true,
      variants: [
        { key: 'balanced', pct: 100, phase: 'Done', done: true },
        { key: 'fusion', pct: 100, phase: 'Done', done: true },
        { key: 'roster', pct: 100, phase: 'Done', done: true },
        { key: 'gear', pct: 100, phase: 'Done', done: true },
      ],
    });
    expect(done.every((l) => l.state === 'done' && l.done)).toBe(true);
    expect(variantReadout(done)).toBe('VARIANTS 4/4 DONE');
    const queued = deriveLanes({ pct: 0, phase: 'Queued' });
    expect(queued.every((l) => l.state === 'pending' && l.pct === 0)).toBe(true);
    expect(variantReadout(queued)).toBe('VARIANTS 0/4');
  });

  it('parses aggregate detail (done count + running lanes + lead)', () => {
    const detail = '1/4 variants done · Fusion-focused: Pairing fusion partners — partners 27 / wide 27 · 342 evaluated · Roster-focused: Searching creature roster & fusions — shortlist 27 from Burning theme (27 in pool) · 1 start';
    const lanes = deriveLanes({ pct: 26, phase: 'Pairing fusion partners', detail });
    expect(lanes.find((l) => l.key === 'fusion')).toMatchObject({ state: 'running', lead: true, pct: 26, phase: 'Pairing fusion partners' });
    expect(lanes.find((l) => l.key === 'roster')).toMatchObject({ state: 'running', phase: 'Searching creature roster & fusions' });
    expect(lanes.filter((l) => l.state === 'done')).toHaveLength(1);
    expect(variantReadout(lanes)).toBe('VARIANTS 1/4 DONE · FUSION-FOCUSED LEAD');
  });
});

/* -------------------------------------------------------------------------- */
/* Live-only truthful rendering                                                */
/* -------------------------------------------------------------------------- */

describe('OptimizeLiveStage live rendering (real request only, no demo data)', () => {
  it('renders a decorative live stage with no playback controls and real source party', () => {
    const html = render(liveProps('Scoring candidate pools', 2));
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('data-ols="live-stage"');
    expect(html).toContain('data-mode="live"');
    expect(html).toContain('data-phase="Scoring candidate pools"');
    expect(html).not.toContain('role="progressbar"');
    expect((html.match(/class="ols-tile(?: [^"]*)?"/g) ?? []).length).toBe(6);
    expect((html.match(/class="ols-lane is-/g) ?? []).length).toBe(4);
    expect((html.match(/class="ols-seg[ "]/g) ?? []).length).toBe(8);
    // Source party is shown truthfully: six distinct real primaries, Animatus only once.
    expect(tileSprites(html)).toEqual([
      'spr_crits_battle_1001.png', 'spr_crits_battle_1002.png', 'spr_crits_battle_1003.png',
      'spr_crits_battle_1004.png', 'spr_crits_battle_1005.png', 'spr_crits_battle_1006.png',
    ]);
    expect(tileSprites(html).filter((s) => s === 'spr_crits_battle_1001.png')).toHaveLength(1);
    // No playback controls / demo labels / fixture data.
    for (const term of ['ols-controls', 'Pause', 'Replay', 'Skip', 'Prev', 'Next', 'Playback speed', 'data-held', 'data-probe', 'ols-tile-incoming', 'Efreet', 'Efreet golden', 'Hot Lips']) {
      expect(html).not.toContain(term);
    }
    assertOnlyRealSemanticAssets(html);
  });

  it('never cycles one species (e.g. Animatus) into empty or other slots during live probes', () => {
    const req = makeRequest({ build: makeBuild(undefined, { emptySlots: 1 }) });
    for (const phase of ['Scoring candidate pools', 'Searching creature roster & fusions', 'Pairing fusion partners', 'Refining roster & fusions']) {
      const html = render(liveProps(phase, 42, { request: req }));
      expect(tileSprites(html).filter((s) => s === 'spr_crits_battle_1001.png'), phase).toHaveLength(1);
      expect(tileSprites(html), phase).toHaveLength(1);
      expect(html).not.toContain('ols-tile-incoming');
      expect(html).not.toContain('data-probe');
    }
    // Duplicate primary source party is shown as-is (no synthetic extra creatures), never hidden or "fixed" with fake frames.
    const dup = render(liveProps('Searching creature roster & fusions', 13, { request: makeRequest({ build: makeBuild(undefined, { duplicatePrimary: true }) }) }));
    expect(tileSprites(dup)).toEqual(Array.from({ length: 6 }, () => 'spr_crits_battle_1001.png'));
    expect(dup).toContain('data-verdict="SEARCH"');
    expect(dup).toContain('Shortlist');
    expect(dup).not.toContain('ols-tile-incoming');
  });

  it('uses real slot data on the operation bench and never invents a creature candidate', () => {
    const roster = render(liveProps('Searching creature roster & fusions', 13, { variants: undefined }));
    expect(roster).toContain('data-bench="swap"');
    expect(roster).toContain('data-verdict="SEARCH"');
    expect(roster).toContain('data-focus-slot="2"');
    expect(roster).toContain('data-creature="Dread Wight"');
    expect(roster).toContain('Shortlist');
    expect(roster).toContain('SHORTLIST · ALL CREATURES');
    expect(roster).toContain('data-side="candidate"');
    // Bench candidate is a scan glyph, not a fabricated creature marker.
    const candBlock = roster.slice(roster.indexOf('data-side="candidate"'));
    expect(candBlock).not.toContain('data-plate="creature"');

    const artifacts = render(liveProps('Searching Artifacts', 45, {
      detail: 'type, tier, stat/trick mods, spell slot · 606 evaluated',
      variants: undefined,
    }));
    expect(artifacts).toContain('data-bench="insert"');
    expect(artifacts).toContain('data-verdict="SEARCH"');
    expect(artifacts).toContain('data-has-artifact="true"');
    expect(artifacts).toContain('Staff T50+');
    // Real artifact spell name comes from the source build, not fixture data.
    expect(artifacts).toContain('Spell: Corpse Explosion');
    expect(artifacts).not.toContain('Balance In All Things');
    expect(artifacts).toContain('EVALUATED 606');
  });

  it('shows real Burning pool badge only for pure Burning theme', () => {
    const burning = render(liveProps('Scoring candidate pools', 2, { request: makeRequest({ candidateMode: 'theme:burning' }) }));
    expect(burning).toContain('data-pool-burning="true"');
    expect(burning).toContain('data-icon="burning"');
    expect(burning).toContain('BURNING THEME');
    const legacy = render(liveProps('Scoring candidate pools', 2, { request: makeRequest({ candidateMode: 'efreet-burning' }) }));
    expect(legacy).toContain('data-pool-burning="true"');
    const nonBurning = render(liveProps('Scoring candidate pools', 2));
    expect(nonBurning).toContain('data-pool-burning="false"');
    expect(nonBurning).not.toContain('data-icon="burning"');
    expect(nonBurning).toContain('ALL CREATURES');
    assertOnlyRealSemanticAssets(nonBurning);
  });

  it('shows real relic icons only when the source build has a relic; no fixture gear', () => {
    const noRelicReq = makeRequest();
    noRelicReq.build = { ...noRelicReq.build, relics: [] };
    const scoring = render(liveProps('Scoring candidate pools', 2, { request: noRelicReq }));
    expect(scoring).not.toContain('data-has-relic="true"');
    expect(scoring).not.toContain('Ribcracker');
    const relics = render(liveProps('Searching Relics', 48, { detail: 'identity, bearer, rank · 732 evaluated', variants: undefined }));
    expect(relics).toContain('data-bench="insert"');
    expect(relics).toContain('data-verdict="SEARCH"');
    expect(relics).toContain('Arbiter');
    expect((relics.match(/data-has-relic="true"/g) ?? []).length).toBe(1);
    expect(relics).toContain('EVALUATED 732');
    expect(relics).not.toContain('Ribcracker');
    assertOnlyRealSemanticAssets(relics);
  });

  it('renders queued, starting, merging, infeasible and error job phases truthfully', () => {
    const queued = render({ phase: 'Queued', pct: 0, request: makeRequest(), data: TEST_DATA });
    expect(queued).toContain('data-active-index="-1"');
    expect(queued).toContain('data-bench="status"');
    expect(queued).toContain('data-verdict="QUEUED"');
    expect(queued).toContain('ols-beat-queued');

    const starting = render({ phase: 'Starting worker', pct: 1, request: makeRequest(), data: TEST_DATA });
    expect(starting).toContain('data-active-index="0"');
    expect(starting).toContain('data-beat="starting"');
    expect(starting).toContain('data-verdict="START"');

    const merging = render({ phase: MERGING_PHASE, pct: 99, request: makeRequest(), data: TEST_DATA });
    expect(merging).toContain('data-bench="merge"');
    expect(merging).toContain('data-verdict="MERGE"');
    expect(merging).toContain('data-active-phase="Merging variant results"');

    const infeasible = render({ phase: INFEASIBLE_PHASE, pct: 100, detail: 'hard RD cap excludes every candidate', request: makeRequest(), data: TEST_DATA });
    expect(infeasible).toContain('data-beat="infeasible"');
    expect(infeasible).toContain('data-verdict="STOP"');
    expect(infeasible).toContain('No candidate satisfies requirements');
    expect(infeasible).toContain('hard RD cap excludes every candidate');

    const error = render({ phase: 'Handling variant error', pct: 40, detail: 'worker crashed', request: makeRequest(), data: TEST_DATA });
    expect(error).toContain('data-beat="error"');
    expect(error).toContain('data-verdict="ERROR"');
    expect(error).toContain('worker crashed');
  });

  it('aligns the active ribbon cell and bar target with the verbatim phase label', () => {
    const cells = buildRibbonCells({});
    for (const phase of ['Scoring candidate pools', 'Searching Spell Gems', 'Searching Relics', 'Refining gear after structure', 'Ranking results', 'Merging variant results', 'Done']) {
      const html = render(liveProps(phase, 50));
      const expectedIndex = cells.findIndex((c) => c.phase === phase);
      expect(html).toContain(`data-active-index="${expectedIndex}"`);
      expect(html).toContain(`data-active-phase="${phase}"`);
      expect((html.match(/ols-rb-cell is-active/g) ?? []).length).toBe(1);
      expect(html).toMatch(new RegExp(`data-ribbon-bar="true" data-target-index="${expectedIndex}" data-target-phase="${phase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
    }
  });

  it('shows real focus/lock semantics without fabricated swap overlays', () => {
    const lockedReq = makeRequest({ locks: { creature: [true, false, false, false, false, false] } });
    const oneLocked = render(liveProps('Searching creature roster & fusions', 13, { request: lockedReq, variants: undefined }));
    expect(oneLocked).toContain('data-locked="true"');
    expect(oneLocked).toContain('data-focus-slot="2"');
    const allLocked = render(liveProps('Searching creature roster & fusions', 10, {
      request: makeRequest({ locks: { creature: [true, true, true, true, true, true] } }),
      variants: undefined,
    }));
    expect(allLocked).toContain('data-verdict="KEPT"');
    expect(allLocked).toContain('data-focus-slot="1"');
    expect(allLocked).toContain('locked · creature kept');
    expect(allLocked).toContain('ols-lock-tag');
    expect(allLocked).not.toContain('ols-tile-incoming');
  });

  it('respects gearPolicy keep (no gear changes) and upgrade (same identity only)', () => {
    const keep = render(liveProps('Searching Artifacts', 45, {
      request: makeRequest({ gearPolicy: 'keep' }),
      detail: 'type, tier, stat/trick mods, spell slot · 606 evaluated',
      variants: undefined,
    }));
    expect(keep).toContain('data-verdict="KEPT"');
    expect(keep).toContain('data-bench="kept"');
    expect(keep).toContain('gear policy: keep existing');
    expect(keep).toContain('GEAR POLICY · KEEP');

    const upgradeEmptyReq = makeRequest({ gearPolicy: 'upgrade' });
    upgradeEmptyReq.build = makeBuild(undefined, { emptySlots: 1 });
    const upgradeEmpty = render(liveProps('Searching Artifacts', 45, { request: upgradeEmptyReq, variants: undefined }));
    // Empty slot 1 has no artifact: focus may land on another slot; policy keeps identities either way.
    expect(upgradeEmpty).not.toContain('data-verdict="SEARCH"');
    expect(upgradeEmpty).not.toContain('Sword T');
    expect(upgradeEmpty).not.toContain('Helmet T');

    const upgradeExisting = render(liveProps('Searching Artifacts', 45, { request: makeRequest({ gearPolicy: 'upgrade' }), variants: undefined }));
    expect(upgradeExisting).toContain('data-verdict="UPGRADE"');
    expect(upgradeExisting).toContain('Staff T50+');
    expect(upgradeExisting).toContain('Upgrade existing');
    expect(upgradeExisting).toContain('identity kept');
    expect(upgradeExisting).not.toContain('Sword T');
    expect(upgradeExisting).not.toContain('Helmet T');
  });

  it('renders real perks/cards/spec counts from the build instead of fixture samples', () => {
    const perks = render(liveProps('Searching Perks & Anointments', 50, { detail: 'spec perk ranks, anointments', variants: undefined }));
    expect(perks).toContain('Anointments 1/5');
    expect(perks).toContain('Animator');
    expect(perks).toContain('data-verdict="SEARCH"');
    expect(perks).not.toContain('Enduring Rage');
    const cards = render(liveProps('Searching Cards & Guilds', 51, { detail: 'sets, tiers, guilds', variants: undefined }));
    expect(cards).toContain('Card sets 1/4');
    expect(cards).toContain('Inquisitor T3');
    expect(cards).toContain('Death 50');
    expect(cards).not.toContain('Amphisbaena');
    const chooseReq = makeRequest({ specMode: 'choose', allowedSpecIds: ['spec:animator'] });
    const specCheck = render(liveProps('Checking specializations', 7, { request: chooseReq, variants: undefined }));
    expect(specCheck).toContain('Choose specialization');
    expect(specCheck).toContain('1 allowed');
  });

  it('shows real variant lanes and aggregate detail lanes', () => {
    const html = render({
      phase: 'Searching Spell Gems', pct: 42, request: makeRequest(), data: TEST_DATA,
      variants: [
        { key: 'balanced', label: 'Balanced', pct: 42, phase: 'Searching Spell Gems' },
        { key: 'fusion', label: 'Fusion-focused', pct: 51, phase: 'Searching Relics' },
        { key: 'roster', label: 'Roster-focused', pct: 30, phase: 'Pairing fusion partners', done: true },
        { key: 'gear', label: 'Gear-focused', pct: 39, phase: 'Searching Artifacts' },
      ],
    });
    expect(html).toContain('data-variant="balanced"');
    expect(html).toContain('data-variant="fusion"');
    expect(html).toContain('VARIANTS 1/4 DONE · FUSION-FOCUSED LEAD');
    expect(html).toMatch(/class="ols-vpin is-running is-lead" data-variant="fusion"/);
    expect(html).toMatch(/class="ols-lane is-done" data-variant="roster"[^>]*data-done="true"/);

    const detail = '1/4 variants done · Fusion-focused: Pairing fusion partners — partners 27 / wide 27 · 342 evaluated · Roster-focused: Searching creature roster & fusions — shortlist 27';
    const aggregate = render({ phase: 'Pairing fusion partners', pct: 26, detail, request: makeRequest(), data: TEST_DATA });
    expect(aggregate).toContain('data-variants-readout="VARIANTS 1/4 DONE · FUSION-FOCUSED LEAD"');
    expect(aggregate).toMatch(/class="ols-lane is-running is-lead" data-variant="fusion"/);
  });

  it('keeps the 8-segment hub and pct clamped from the real pct prop', () => {
    const html = render(liveProps('Searching Spell Gems', 42.4));
    expect(html).toContain('data-pct="42"');
    const segs = [...html.matchAll(/data-seg="(\d)" data-fill="(\d+)"/g)].map((m) => Number(m[2]));
    expect(segs).toEqual(segmentsForPct(42.4).map((f) => Math.round(f * 100)));
    expect(render(liveProps('Searching Spell Gems', 180))).toContain('data-pct="100"');
    expect(render(liveProps('Searching Spell Gems', -12))).toContain('data-pct="0"');
  });
});

/* -------------------------------------------------------------------------- */
/* Done gating + accepted state (real result only on Done)                     */
/* -------------------------------------------------------------------------- */

describe('OptimizeLiveStage Done gating + accepted state', () => {
  it('never shows accepted outcome before Done even when a result is passed', () => {
    const before = render(liveProps('Searching Relics', 48, { result: makeResult() }));
    expect(before).not.toContain('DUMMY 969.6M');
    expect(before).not.toContain('ENEMY 80.5% HP');
    expect(before).not.toContain('data-accepted="true"');
    expect(before).not.toContain('data-verdict="RESULT"');
    expect(before).not.toContain('data-bench="result"');
    expect(before).not.toContain('2,440 BUILDS');
    expect((before.match(/class="ols-tile is-accepted"/g) ?? []).length).toBe(0);
  });

  it('on Done displays the accepted result party/outcome exactly from result.best.build', () => {
    const result = makeResult();
    const done = render(liveProps('Done', 100, {
      result,
      detail: '2440 builds evaluated; complete · 2440 evaluated',
    }));
    expect(done).toContain('data-accepted="true"');
    expect(done).toContain('data-verdict="RESULT"');
    expect(done).toContain('data-bench="result"');
    expect(done).toContain('DUMMY 969.6M · ENEMY 80.5% HP');
    expect(done).toContain('2,440 BUILDS · 10 FINALISTS');
    expect(done).toContain('RESULT · SLOT 1');
    // Accepted party order starts with Gravekeeper (from result.best.build), not the source Animatus.
    expect(tileSprites(done)).toEqual([
      'spr_crits_battle_1005.png', 'spr_crits_battle_1002.png', 'spr_crits_battle_1003.png',
      'spr_crits_battle_1004.png', 'spr_crits_battle_1001.png', 'spr_crits_battle_1006.png',
    ]);
    expect(tileSprites(done).filter((s) => s === 'spr_crits_battle_1001.png')).toHaveLength(1);
    expect((done.match(/data-has-partner="true"/g) ?? []).length).toBe(6);
    expect((done.match(/data-gem-count="4"/g) ?? []).length).toBe(6);
    expect((done.match(/data-has-artifact="true"/g) ?? []).length).toBe(6);
    expect((done.match(/data-has-trait="true"/g) ?? []).length).toBe(6);
    expect((done.match(/class="ols-tile is-accepted/g) ?? []).length).toBe(6);
    expect(done).toContain('data-creature="Gravekeeper"');
    expect(done).toContain('6 fused');
    expect(done).toContain('1 card sets');
    expect(done).toContain('1 anointments');
    expect(done).toContain('Fused · Lich Necromancer');
    expect(done).toMatch(/class="ols-focus is-outcome" data-outcome="true">DUMMY 969\.6M · ENEMY 80\.5% HP</);
    assertOnlyRealSemanticAssets(done);
  });

  it('Done without a real result shows only done state (no invented outcome/party)', () => {
    const done = render(liveProps('Done', 100, { detail: '2440 builds evaluated; complete · 2440 evaluated' }));
    expect(done).not.toContain('data-accepted="true"');
    expect(done).not.toContain('DUMMY ');
    expect(done).not.toContain('ENEMY ');
    expect(done).not.toContain('data-bench="result"');
    expect(done).toContain('data-verdict="DONE"');
    expect(done).toContain('EVALUATED 2,440');
    expect(done).toContain('data-active-phase="Done"');
    expect(done).not.toContain('class="ols-tile is-accepted');
    expect(done).toContain('data-bench="status"');
    // Real source party remains visible, never a fixture party.
    expect(tileSprites(done)[0]).toBe('spr_crits_battle_1001.png');
  });

  it('renders static reduced-motion state without removing real phase/pct', () => {
    const html = render(liveProps('Searching Spell Gems', 42, { reducedMotion: true }));
    expect(html).toContain('is-reduced');
    expect(html).toContain('data-reduced="true"');
    expect(html).toContain('data-pct="42"');
    expect(html).toContain('data-phase="Searching Spell Gems"');
    expect(html).not.toContain('ols-controls');
  });

  it('renders safely with no request (empty live stage, no demo fallback)', () => {
    const html = render();
    expect(html).toContain('data-mode="live"');
    expect(html).toContain('data-phase="Starting worker"');
    expect((html.match(/class="ols-tile(?: [^"]*)?"/g) ?? []).length).toBe(6);
    expect(html).not.toContain('Efreet');
    expect(html).not.toContain('data-accepted="true"');
    expect(html).not.toContain('ols-controls');
  });
});

/* -------------------------------------------------------------------------- */
/* source + stylesheet guards                                                  */
/* -------------------------------------------------------------------------- */

describe('OptimizeLiveStage source + stylesheet guards', () => {
  const stageSrc = readFileSync(new URL('./OptimizeLiveStage.tsx', import.meta.url), 'utf8');
  const css = readFileSync(new URL('./optimizeLiveStage.css', import.meta.url), 'utf8');

  it('contains no demo datasets, fixture probes, synthetic party cycling or playback UI', () => {
    for (const banned of [
      'DEMO_LOOP_MS', 'DEMO_REQUEST', 'DEMO_RESULT', 'demoFrameAt', 'FIXTURE_', 'fixtureProbeSlot',
      'workingParty', 'uniquePartyCreatures', 'buildDerivedPool', 'DEMO_BEATS', 'demoFallbackBuild',
      'THEATRE_SPEEDS', 'onSpeedChange', 'onSkip', 'onPauseChange', 'Stage playback speed',
      'Skip stage playback', 'Replay stage', 'ols-controls', 'candidateIndex',
    ]) {
      expect(stageSrc, `stage source still contains ${banned}`).not.toContain(banned);
    }
    // Real accepted state is read from the real result only.
    expect(stageSrc).toContain('deriveAccepted');
    expect(stageSrc).toContain("phase === 'Done'");
    expect(stageSrc).toContain('resolvePartyFromBuild');
  });

  it('stylesheet uses finite one-shot animations, offscreen/reduced-motion guards, no pacing/controls', () => {
    expect(css).not.toMatch(/\binfinite\b/);
    expect(css).toContain('.ols.is-paused');
    expect(css).toContain('animation-play-state: paused');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('.ols.is-reduced');
    expect(css).toContain('height: 140px');
    expect(css).toContain('max-width: 720px');
    expect(css).toContain('@container (min-width: 1180px)');
    expect(css).toContain('@media (min-width: 721px)');
    expect(css).toContain('"hub lanes"');
    expect(css).toContain('grid-template-rows: auto 24px 62px 92px 94px auto;');
    for (const banned of ['--ols-pace', '--ols-speed', '.ols-controls', '.ols-ctrl', '.ols-speed', '.ols-tile-incoming']) {
      expect(css, `stage CSS still contains ${banned}`).not.toContain(banned);
    }
    // Selector hygiene: every style rule is scoped under .ols (plus the single
    // .opt-orb-panel integration hook and @-rules / keyframe stops).
    const stripped = css.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const line of stripped.split('\n')) {
      const m = /^\s*([^\s{}@][^{}]*?)\s*\{\s*$/.exec(line);
      if (!m) continue;
      const sel = m[1].trim();
      if (/^(?:\d+%|from|to)$/.test(sel)) continue;
      for (const part of sel.split(',')) {
        const s = part.trim();
        if (!s) continue;
        expect(s.startsWith('.ols') || s.startsWith('.opt-orb-panel > .ols'), `unscoped selector: ${s}`).toBe(true);
      }
    }
  });
});
