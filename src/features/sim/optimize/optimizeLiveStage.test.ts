import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  INFEASIBLE_PHASE, MERGING_PHASE, PHASE_DEFS, OptimizeLiveStage, beatKindForPhase, buildRibbonCells,
  deriveLanes, formatOutcome, isDonePhase, parseEvaluated, parseVariantCounts, phaseToCellIndex, resolvePoolInfo,
  segmentsForPct, shortLabelForPhase, variantReadout, type OptimizeLiveStageProps,
} from './OptimizeLiveStage';
import { encodeCandidatePoolMode } from '../../../lib/sim/candidatePools';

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
    { id: 'spell:corpse-explosion', name: 'Corpse Explosion' }, { id: 'spell:summon-zombie', name: 'Summon Zombie' },
    { id: 'spell:corpse-shield', name: 'Corpse Shield' }, { id: 'spell:dark-summoning', name: 'Dark Summoning' },
  ],
  traits: [
    { id: 'trait:frenzy', name: 'Frenzy' }, { id: 'trait:undeath', name: 'Undeath' },
    { id: 'trait:dark-embrace', name: 'Dark Embrace' }, { id: 'trait:armiger-strike', name: 'Armiger Strike' },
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
    id: `slot_${i + 1}`, creatureId: primary, fusionId: fusion,
    artifact: {
      typeId: artifactType, tier: 50, extraUpgrade: true,
      statSlots: ['artmod:intelligence', 'artmod:intelligence', 'artmod:health'],
      trickSlots: ['artmod:spellpotency', 'artmod:damagereduction'], spellSlotId: 'spell:corpse-explosion',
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
  ['creature:animatus', 'creature:reclusive-wight'], ['creature:dread-wight', 'creature:dusk-ossein'],
  ['creature:asclepias-fae', 'creature:terror-wight'], ['creature:blessed-chimera', 'creature:eldritch-grimoire'],
  ['creature:gravekeeper', 'creature:lich-necromancer'], ['creature:lich-king', 'creature:lich-bloodletter'],
];

function makeBuild(partyOverride?: [string, string][], opts: { emptySlots?: number; duplicatePrimary?: boolean } = {}) {
  let pairs = partyOverride ?? SOURCE_PARTY;
  if (opts.duplicatePrimary) pairs = pairs.map(([p, f]) => ['creature:animatus', f]);
  const party = Array.from({ length: 6 }, (_, i) => {
    if (opts.emptySlots != null && i >= opts.emptySlots) {
      return {
        ...slot(i, '', ''), creatureId: null, fusionId: null, artifact: { ...slot(i, '', '').artifact, typeId: null },
        artifactTraitId: null,
        nether: { enabled: false, rarity: 0, traitIds: [null, null, null], spellIds: [null, null, null], extraGemSlots: 0, note: '' },
        gems: [],
      };
    }
    const [p, f] = pairs[i] ?? [null, null];
    return slot(i, p as string, f as string, 'staff');
  });
  return {
    id: 'demo_anim_end', name: 'Animator — Corpse Bloom (Endgame)', createdAt: '', updatedAt: '', dataVersion: '', notes: '',
    specializationId: 'spec:animator', ascensionAllSpecs: false, party, perkRanks: {}, perkOrder: [],
    anointments: ['perk:animator:thrive-on-death'],
    relics: [{ id: 'relic_1', relicId: 'relic:arbiter', bearer: 0, rank: 100 }],
    cardTargets: { 'cardset:inquisitor': 3 }, guildTargets: { death: 50 },
  };
}

function makeRequest(patch: Record<string, any> = {}) {
  return {
    buildId: 'demo_anim_end', build: makeBuild(), sim: {}, goals: {},
    acquisition: { hardMaxRd: null, softCost: false, maxCost: null }, moves: { ...ALL_MOVES_ON },
    specMode: 'lock', candidateMode: 'all', fusionPolicy: 'prefer', gearPolicy: 'free', partnerPoolScope: 'same',
    locks: {}, allowedSpecIds: null, ...patch,
  };
}

function makeResult() {
  const acceptedParty: [string, string][] = [
    ['creature:gravekeeper', 'creature:lich-necromancer'], ['creature:dread-wight', 'creature:dusk-ossein'],
    ['creature:asclepias-fae', 'creature:terror-wight'], ['creature:blessed-chimera', 'creature:eldritch-grimoire'],
    ['creature:animatus', 'creature:reclusive-wight'], ['creature:lich-king', 'creature:lich-bloodletter'],
  ];
  return {
    judged: 2440, evaluatedCreatures: 1362, elapsedMs: 21213, specMode: 'lock', chosenSpecName: 'Animator', infeasible: false,
    alternatives: Array.from({ length: 9 }, (_, i) => ({ rank: i + 2, build: makeBuild() })),
    best: {
      rank: 1, score: 496400, label: 'Gravekeeper + Lich Necromancer', summary: 'Accepted result summary.',
      metrics: { expectedDamage: 969604004, survivabilityPct: 80.5, ttkTurns: 1, consistencyPct: 100, fusedCount: 6 },
      build: makeBuild(acceptedParty), changes: [],
    },
  };
}

function render(props: OptimizeLiveStageProps = {}): string {
  return renderToStaticMarkup(createElement(OptimizeLiveStage, props));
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
    phase, pct, detail: '', request: makeRequest(), data: TEST_DATA,
    variants: [
      { key: 'balanced', label: 'Balanced', pct, phase },
      { key: 'fusion', label: 'Fusion-focused', pct: Math.max(0, pct - 2), phase },
      { key: 'roster', label: 'Roster-focused', pct: Math.max(0, pct - 3), phase },
      { key: 'gear', label: 'Gear-focused', pct: Math.max(0, pct - 4), phase },
    ],
    ...extra,
  };
}

const ALLOWED_IMG_PREFIXES = ['sprites/spr_crits_battle_', 'sprites/icons/statuses/burning.png', 'sprites/icons/relics/'];

function assertOnlyRealSemanticAssets(html: string): void {
  for (const src of imgSrcs(html)) {
    const clean = src.replace(/^\/+/, '');
    expect(ALLOWED_IMG_PREFIXES.some((p) => clean.includes(p)), `unexpected asset ${src}`).toBe(true);
  }
  expect(html).not.toMatch(/icons\/(emblems|classes|resources|minions)\//);
  expect(html).not.toMatch(/icons\/specs\//);
}

describe('optimize live stage helpers', () => {
  it('builds the ordered ribbon from enabled moves, spec mode, gear policy and fusion/infeasible phases', () => {
    const cells = buildRibbonCells({ moves: { ...ALL_MOVES_ON }, specMode: 'lock', hasFusionVariant: true });
    expect(cells.map((c) => c.phase)).toEqual([
      'Scoring candidate pools', 'Searching creature roster & fusions', 'Pairing fusion partners', 'Searching party order',
      'Searching trait placement', 'Searching Spell Gems', 'Searching Artifacts', 'Searching Relics',
      'Searching Perks & Anointments', 'Searching Cards & Guilds', 'Refining fusion pairings after gear',
      'Refining roster & fusions', 'Refining gear after structure', 'Ranking results', 'Enriching finalists',
      'Merging variant results', 'Done',
    ]);
    const defPhases = new Set(PHASE_DEFS.map((d) => d.phase));
    for (const cell of cells) expect(defPhases.has(cell.phase)).toBe(true);
    expect(cells.some((c) => c.phase.includes('Checking specializations'))).toBe(false);

    const reduced = buildRibbonCells({
      moves: { ...ALL_MOVES_ON, roster: false, fusions: false, gems: false, relics: false, cards: false, order: false },
      hasFusionVariant: true,
    });
    const reducedPhases = reduced.map((c) => c.phase);
    for (const phase of [
      'Searching creature roster & fusions', 'Pairing fusion partners', 'Refining fusion pairings after gear',
      'Searching Spell Gems', 'Searching Relics', 'Searching Cards & Guilds',
    ]) expect(reducedPhases).not.toContain(phase);
    expect(reducedPhases).toEqual(expect.arrayContaining([
      'Scoring candidate pools', 'Searching party order', 'Searching trait placement', 'Searching Artifacts',
      'Searching Perks & Anointments', 'Ranking results', 'Done',
    ]));
    expect(reduced.find((c) => c.phase === 'Searching party order')).toMatchObject({ gated: true, kind: 'order' });

    const locked = buildRibbonCells({ specMode: 'lock' });
    const choose = buildRibbonCells({ specMode: 'choose', gearPolicy: 'upgrade' });
    expect(locked.some((c) => c.phase === 'Checking specializations')).toBe(false);
    expect(choose[1].phase).toBe('Checking specializations');
    const revisitIdx = choose.findIndex((c) => c.phase === 'Revisiting specializations');
    expect(revisitIdx).toBeGreaterThan(choose.findIndex((c) => c.phase === 'Refining gear after structure'));
    expect(revisitIdx).toBeLessThan(choose.findIndex((c) => c.phase === 'Ranking results'));
    expect(choose.find((c) => c.key === 'gems')?.policy).toBe('upgrade');
    expect(choose.find((c) => c.key === 'scoring')?.policy).toBeUndefined();
    expect(buildRibbonCells({ gearPolicy: 'keep' }).find((c) => c.key === 'relics')?.policy).toBe('keep');

    expect(buildRibbonCells({ hasFusionVariant: true }).some((c) => c.phase === 'Refining fusion pairings after gear')).toBe(true);
    expect(buildRibbonCells({ hasFusionVariant: false }).some((c) => c.phase === 'Refining fusion pairings after gear')).toBe(false);
    const infeasible = buildRibbonCells({ phase: INFEASIBLE_PHASE });
    expect(infeasible[infeasible.length - 1]).toMatchObject({ phase: INFEASIBLE_PHASE, kind: 'infeasible' });
  });

  it('maps worker phases to ribbon cells, snaps hidden phases, parses segments/counts/outcomes and labels lanes', () => {
    const cells = buildRibbonCells({});
    for (const def of PHASE_DEFS) {
      if (def.phase === 'Checking specializations' || def.phase === 'Revisiting specializations') continue;
      const idx = phaseToCellIndex(cells, def.phase);
      expect(idx, def.phase).toBeGreaterThanOrEqual(0);
      expect(cells[idx].phase, def.phase).toBe(def.phase);
    }
    expect(phaseToCellIndex(cells, 'Queued')).toBe(-1);
    expect(phaseToCellIndex(cells, 'Starting worker')).toBe(0);
    expect(phaseToCellIndex(cells, 'Starting workers')).toBe(0);
    expect(phaseToCellIndex(cells, MERGING_PHASE)).toBe(cells.findIndex((c) => c.phase === MERGING_PHASE));
    expect(phaseToCellIndex(cells, 'Handling variant error')).toBe(-1);
    expect(phaseToCellIndex(cells, 'Done')).toBe(cells.length - 1);
    expect(phaseToCellIndex(cells, '')).toBe(-1);
    expect(phaseToCellIndex(cells, null)).toBe(-1);
    const reduced = buildRibbonCells({ moves: { ...ALL_MOVES_ON, gems: false, relics: false }, hasFusionVariant: false });
    expect(reduced[phaseToCellIndex(reduced, 'Searching Spell Gems')].phase).toBe('Searching trait placement');
    expect(reduced[phaseToCellIndex(reduced, 'Searching Relics')].phase).toBe('Searching Artifacts');
    expect(reduced[phaseToCellIndex(reduced, 'Refining fusion pairings after gear')].phase).toBe('Refining roster & fusions');
    expect(phaseToCellIndex(reduced, 'Checking specializations')).toBe(0);
    expect(reduced[phaseToCellIndex(reduced, 'Revisiting specializations')].phase).toBe('Refining gear after structure');
    expect(phaseToCellIndex(cells, 'Thinking about lunch')).toBe(-1);
    expect(phaseToCellIndex(cells, INFEASIBLE_PHASE)).toBe(-1);
    expect(phaseToCellIndex(buildRibbonCells({ phase: INFEASIBLE_PHASE }), INFEASIBLE_PHASE)).toBe(cells.length);
    const embedded = phaseToCellIndex(cells, 'Balanced: Searching Relics — identity, bearer, rank · 732 evaluated');
    expect(cells[embedded].phase).toBe('Searching Relics');
    expect(beatKindForPhase('Searching Relics', cells)).toBe('relics');
    expect(beatKindForPhase('Queued', cells)).toBe('queued');
    expect(beatKindForPhase('Something new', cells)).toBe('scan');
    expect(shortLabelForPhase('Searching Perks & Anointments')).toBe('Perks & Anoint.');
    expect(shortLabelForPhase('Pairing fusion partners')).toBe('Pairing');
    expect(shortLabelForPhase('Starting worker')).toBe('Starting');
    expect(shortLabelForPhase('Refining fusion pairings after gear')).toBe('Refine fusions');

    expect(segmentsForPct(0)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(segmentsForPct(50)).toEqual([1, 1, 1, 1, 0, 0, 0, 0]);
    expect(segmentsForPct(100)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    expect(segmentsForPct(42)).toEqual([1, 1, 1, 0.36, 0, 0, 0, 0]);
    expect(segmentsForPct(-5)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(segmentsForPct(Number.NaN)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(segmentsForPct(3)[0]).toBeCloseTo(0.24);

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

  it('resolves pool info and variant lanes/readout from real request and aggregate detail', () => {
    const burning = resolvePoolInfo({ candidateMode: 'theme:burning' }, '27 shortlist / 27 partners from Burning theme (27 eligible, 1362 statted)');
    expect(burning).toMatchObject({ isBurning: true, label: 'Burning theme', short: 'BURNING POOL', eligible: 27, statted: 1362 });
    expect(resolvePoolInfo({ candidateMode: 'efreet-burning' }).isBurning).toBe(true);
    expect(resolvePoolInfo({ candidateMode: 'theme:burning' }, 'later detail without counts', undefined, { eligible: 27, statted: 1362 }))
      .toMatchObject({ eligible: 27, statted: 1362 });
    expect(resolvePoolInfo({ candidateMode: 'all' })).toMatchObject({ isBurning: false, label: 'All creatures' });
    expect(resolvePoolInfo({ candidateMode: 'build' })).toMatchObject({ isBurning: false, label: 'Current build' });
    expect(resolvePoolInfo({ candidateMode: 'custom' })).toMatchObject({ isBurning: false, label: 'Custom pool' });
    expect(resolvePoolInfo({ candidateMode: 'class:Sorcery' })).toMatchObject({ isBurning: false, label: 'Sorcery class' });
    expect(resolvePoolInfo({ candidateMode: 'family:Efreet' })).toMatchObject({ isBurning: false, label: 'Efreet family' });
    expect(resolvePoolInfo({ candidateMode: 'theme:poison' })).toMatchObject({ isBurning: false, label: 'Poison theme' });
    expect(resolvePoolInfo({ candidateMode: 'all' }, '', 'Saved pool label')).toMatchObject({ isBurning: false, label: 'Saved pool label' });
    expect(resolvePoolInfo(null).isBurning).toBe(false);
    const multi = encodeCandidatePoolMode({ modes: ['theme:burning', 'theme:poison'] });
    expect(multi.startsWith('multi:')).toBe(true);
    expect(resolvePoolInfo({ candidateMode: multi })).toMatchObject({ isBurning: false, label: 'Burning theme + Poison theme' });
    const filtered = encodeCandidatePoolMode({ modes: ['theme:minions'], classes: ['Sorcery'], families: ['Efreet'], origins: ['guild'] });
    const filteredInfo = resolvePoolInfo({ candidateMode: filtered });
    for (const part of ['Sorcery class only', 'Efreet family only', 'guild origin only']) expect(filteredInfo.label).toContain(part);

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
    const done = deriveLanes({
      pct: 100, phase: 'Done', isDone: true,
      variants: ['balanced', 'fusion', 'roster', 'gear'].map((key) => ({ key, pct: 100, phase: 'Done', done: true })),
    });
    expect(done.every((l) => l.state === 'done' && l.done)).toBe(true);
    expect(variantReadout(done)).toBe('VARIANTS 4/4 DONE');
    const queued = deriveLanes({ pct: 0, phase: 'Queued' });
    expect(queued.every((l) => l.state === 'pending' && l.pct === 0)).toBe(true);
    expect(variantReadout(queued)).toBe('VARIANTS 0/4');
    const detail = '1/4 variants done · Fusion-focused: Pairing fusion partners — partners 27 / wide 27 · 342 evaluated · Roster-focused: Searching creature roster & fusions — shortlist 27 from Burning theme (27 in pool) · 1 start';
    const aggregate = deriveLanes({ pct: 26, phase: 'Pairing fusion partners', detail });
    expect(aggregate.find((l) => l.key === 'fusion')).toMatchObject({
      state: 'running', lead: true, pct: 26, phase: 'Pairing fusion partners',
    });
    expect(aggregate.find((l) => l.key === 'roster')).toMatchObject({ state: 'running', phase: 'Searching creature roster & fusions' });
    expect(aggregate.filter((l) => l.state === 'done')).toHaveLength(1);
    expect(variantReadout(aggregate)).toBe('VARIANTS 1/4 DONE · FUSION-FOCUSED LEAD');
  });
});

describe('OptimizeLiveStage live rendering from real requests only', () => {
  it('renders a decorative live stage with real source party, assets and no demo/playback controls', () => {
    const html = render(liveProps('Scoring candidate pools', 2));
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('data-ols="live-stage"');
    expect(html).toContain('data-mode="live"');
    expect(html).toContain('data-phase="Scoring candidate pools"');
    expect(html).not.toContain('role="progressbar"');
    expect((html.match(/class="ols-tile(?: [^"]*)?"/g) ?? []).length).toBe(6);
    expect((html.match(/class="ols-lane is-/g) ?? []).length).toBe(4);
    expect((html.match(/class="ols-seg[ "]/g) ?? []).length).toBe(8);
    expect(tileSprites(html)).toEqual([
      'spr_crits_battle_1001.png', 'spr_crits_battle_1002.png', 'spr_crits_battle_1003.png',
      'spr_crits_battle_1004.png', 'spr_crits_battle_1005.png', 'spr_crits_battle_1006.png',
    ]);
    expect(tileSprites(html).filter((s) => s === 'spr_crits_battle_1001.png')).toHaveLength(1);
    for (const term of ['ols-controls', 'Pause', 'Replay', 'Skip', 'Prev', 'Next', 'Playback speed', 'data-held', 'data-probe', 'ols-tile-incoming', 'Efreet', 'Efreet golden', 'Hot Lips']) {
      expect(html).not.toContain(term);
    }
    assertOnlyRealSemanticAssets(html);
  });

  it('never cycles one species into empty slots, shows duplicate primaries as-is and uses real slot/bench data', () => {
    const req = makeRequest({ build: makeBuild(undefined, { emptySlots: 1 }) });
    for (const phase of ['Scoring candidate pools', 'Searching creature roster & fusions', 'Pairing fusion partners', 'Refining roster & fusions']) {
      const html = render(liveProps(phase, 42, { request: req }));
      expect(tileSprites(html).filter((s) => s === 'spr_crits_battle_1001.png'), phase).toHaveLength(1);
      expect(tileSprites(html), phase).toHaveLength(1);
      expect(html).not.toContain('ols-tile-incoming');
      expect(html).not.toContain('data-probe');
    }
    const dup = render(liveProps('Searching creature roster & fusions', 13, {
      request: makeRequest({ build: makeBuild(undefined, { duplicatePrimary: true }) }),
    }));
    expect(tileSprites(dup)).toEqual(Array.from({ length: 6 }, () => 'spr_crits_battle_1001.png'));
    expect(dup).toContain('data-verdict="SEARCH"');
    expect(dup).toContain('Shortlist');
    expect(dup).not.toContain('ols-tile-incoming');

    const roster = render(liveProps('Searching creature roster & fusions', 13, { variants: undefined }));
    expect(roster).toContain('data-bench="swap"');
    expect(roster).toContain('data-verdict="SEARCH"');
    expect(roster).toContain('data-focus-slot="2"');
    expect(roster).toContain('data-creature="Dread Wight"');
    expect(roster).toContain('Shortlist');
    expect(roster).toContain('SHORTLIST · ALL CREATURES');
    expect(roster).toContain('data-side="candidate"');
    expect(roster.slice(roster.indexOf('data-side="candidate"'))).not.toContain('data-plate="creature"');

    const artifacts = render(liveProps('Searching Artifacts', 45, {
      detail: 'type, tier, stat/trick mods, spell slot · 606 evaluated', variants: undefined,
    }));
    expect(artifacts).toContain('data-bench="insert"');
    expect(artifacts).toContain('data-verdict="SEARCH"');
    expect(artifacts).toContain('data-has-artifact="true"');
    expect(artifacts).toContain('Staff T50+');
    expect(artifacts).toContain('Spell: Corpse Explosion');
    expect(artifacts).not.toContain('Balance In All Things');
    expect(artifacts).toContain('EVALUATED 606');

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

    const burning = render(liveProps('Scoring candidate pools', 2, { request: makeRequest({ candidateMode: 'theme:burning' }) }));
    expect(burning).toContain('data-pool-burning="true"');
    expect(burning).toContain('data-icon="burning"');
    expect(burning).toContain('BURNING THEME');
    const legacyBurning = render(liveProps('Scoring candidate pools', 2, { request: makeRequest({ candidateMode: 'efreet-burning' }) }));
    expect(legacyBurning).toContain('data-pool-burning="true"');
    const nonBurning = render(liveProps('Scoring candidate pools', 2));
    expect(nonBurning).toContain('data-pool-burning="false"');
    expect(nonBurning).not.toContain('data-icon="burning"');
    expect(nonBurning).toContain('ALL CREATURES');
    assertOnlyRealSemanticAssets(nonBurning);
  });

  it('renders queued/starting/merging/infeasible/error phases and aligns the active ribbon cell', () => {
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

  it('honors lock/gear policy semantics, renders real build counts/variant lanes and clamps pct segments', () => {
    const oneLocked = render(liveProps('Searching creature roster & fusions', 13, {
      request: makeRequest({ locks: { creature: [true, false, false, false, false, false] } }), variants: undefined,
    }));
    expect(oneLocked).toContain('data-locked="true"');
    expect(oneLocked).toContain('data-focus-slot="2"');
    const allLocked = render(liveProps('Searching creature roster & fusions', 10, {
      request: makeRequest({ locks: { creature: [true, true, true, true, true, true] } }), variants: undefined,
    }));
    expect(allLocked).toContain('data-verdict="KEPT"');
    expect(allLocked).toContain('data-focus-slot="1"');
    expect(allLocked).toContain('locked · creature kept');
    expect(allLocked).toContain('ols-lock-tag');
    expect(allLocked).not.toContain('ols-tile-incoming');

    const keep = render(liveProps('Searching Artifacts', 45, {
      request: makeRequest({ gearPolicy: 'keep' }), detail: 'type, tier, stat/trick mods, spell slot · 606 evaluated', variants: undefined,
    }));
    expect(keep).toContain('data-verdict="KEPT"');
    expect(keep).toContain('data-bench="kept"');
    expect(keep).toContain('gear policy: keep existing');
    expect(keep).toContain('GEAR POLICY · KEEP');
    const upgradeEmptyReq = makeRequest({ gearPolicy: 'upgrade' });
    upgradeEmptyReq.build = makeBuild(undefined, { emptySlots: 1 });
    const upgradeEmpty = render(liveProps('Searching Artifacts', 45, { request: upgradeEmptyReq, variants: undefined }));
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
    const specCheck = render(liveProps('Checking specializations', 7, {
      request: makeRequest({ specMode: 'choose', allowedSpecIds: ['spec:animator'] }), variants: undefined,
    }));
    expect(specCheck).toContain('Choose specialization');
    expect(specCheck).toContain('1 allowed');

    const variants = render({
      phase: 'Searching Spell Gems', pct: 42, request: makeRequest(), data: TEST_DATA,
      variants: [
        { key: 'balanced', label: 'Balanced', pct: 42, phase: 'Searching Spell Gems' },
        { key: 'fusion', label: 'Fusion-focused', pct: 51, phase: 'Searching Relics' },
        { key: 'roster', label: 'Roster-focused', pct: 30, phase: 'Pairing fusion partners', done: true },
        { key: 'gear', label: 'Gear-focused', pct: 39, phase: 'Searching Artifacts' },
      ],
    });
    expect(variants).toContain('data-variant="balanced"');
    expect(variants).toContain('data-variant="fusion"');
    expect(variants).toContain('VARIANTS 1/4 DONE · FUSION-FOCUSED LEAD');
    expect(variants).toMatch(/class="ols-vpin is-running is-lead" data-variant="fusion"/);
    expect(variants).toMatch(/class="ols-lane is-done" data-variant="roster"[^>]*data-done="true"/);
    const aggregateDetail = '1/4 variants done · Fusion-focused: Pairing fusion partners — partners 27 / wide 27 · 342 evaluated · Roster-focused: Searching creature roster & fusions — shortlist 27';
    const aggregate = render({ phase: 'Pairing fusion partners', pct: 26, detail: aggregateDetail, request: makeRequest(), data: TEST_DATA });
    expect(aggregate).toContain('data-variants-readout="VARIANTS 1/4 DONE · FUSION-FOCUSED LEAD"');
    expect(aggregate).toMatch(/class="ols-lane is-running is-lead" data-variant="fusion"/);

    const pctHtml = render(liveProps('Searching Spell Gems', 42.4));
    expect(pctHtml).toContain('data-pct="42"');
    const segs = [...pctHtml.matchAll(/data-seg="(\d)" data-fill="(\d+)"/g)].map((m) => Number(m[2]));
    expect(segs).toEqual(segmentsForPct(42.4).map((f) => Math.round(f * 100)));
    expect(render(liveProps('Searching Spell Gems', 180))).toContain('data-pct="100"');
    expect(render(liveProps('Searching Spell Gems', -12))).toContain('data-pct="0"');
  });

  it('gates accepted results until Done, shows real result party on Done, and renders reduced/no-request safely', () => {
    const before = render(liveProps('Searching Relics', 48, { result: makeResult() }));
    for (const absent of ['DUMMY 969.6M', 'ENEMY 80.5% HP', 'data-accepted="true"', 'data-verdict="RESULT"', 'data-bench="result"', '2,440 BUILDS']) {
      expect(before).not.toContain(absent);
    }
    expect((before.match(/class="ols-tile is-accepted"/g) ?? []).length).toBe(0);

    const result = makeResult();
    const done = render(liveProps('Done', 100, { result, detail: '2440 builds evaluated; complete · 2440 evaluated' }));
    expect(done).toContain('data-accepted="true"');
    expect(done).toContain('data-verdict="RESULT"');
    expect(done).toContain('data-bench="result"');
    expect(done).toContain('DUMMY 969.6M · ENEMY 80.5% HP');
    expect(done).toContain('2,440 BUILDS · 10 FINALISTS');
    expect(done).toContain('RESULT · SLOT 1');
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

    const doneNoResult = render(liveProps('Done', 100, { detail: '2440 builds evaluated; complete · 2440 evaluated' }));
    expect(doneNoResult).not.toContain('data-accepted="true"');
    expect(doneNoResult).not.toContain('DUMMY ');
    expect(doneNoResult).not.toContain('ENEMY ');
    expect(doneNoResult).not.toContain('data-bench="result"');
    expect(doneNoResult).toContain('data-verdict="DONE"');
    expect(doneNoResult).toContain('EVALUATED 2,440');
    expect(doneNoResult).toContain('data-active-phase="Done"');
    expect(doneNoResult).not.toContain('class="ols-tile is-accepted');
    expect(doneNoResult).toContain('data-bench="status"');
    expect(tileSprites(doneNoResult)[0]).toBe('spr_crits_battle_1001.png');

    const reduced = render(liveProps('Searching Spell Gems', 42, { reducedMotion: true }));
    expect(reduced).toContain('is-reduced');
    expect(reduced).toContain('data-reduced="true"');
    expect(reduced).toContain('data-pct="42"');
    expect(reduced).toContain('data-phase="Searching Spell Gems"');
    expect(reduced).not.toContain('ols-controls');

    const empty = render();
    expect(empty).toContain('data-mode="live"');
    expect(empty).toContain('data-phase="Starting worker"');
    expect((empty.match(/class="ols-tile(?: [^"]*)?"/g) ?? []).length).toBe(6);
    expect(empty).not.toContain('Efreet');
    expect(empty).not.toContain('data-accepted="true"');
    expect(empty).not.toContain('ols-controls');
  });
});
