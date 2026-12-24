import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BURNING_THEME_IDS,
  DEMO_LOOP_MS,
  DEMO_REQUEST,
  DEMO_RESULT,
  INFEASIBLE_PHASE,
  MERGING_PHASE,
  PHASE_DEFS,
  OptimizeLiveStage,
  beatKindForPhase,
  buildRibbonCells,
  demoFrameAt,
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

function textOf(html: string, cls: string): string {
  const re = new RegExp(`class="[^"]*\\b${cls}\\b[^"]*"[^>]*>([\\s\\S]*?)<\\/(?:span|b|em|p|div|i)>`);
  const m = re.exec(html);
  return m ? decode(m[1]) : '';
}

function imgSrcs(html: string): string[] {
  const out: string[] = [];
  const re = /<img\b[^>]*\bsrc="([^"]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) out.push(m[1]);
  return out;
}

function cloneRequest(patch: Record<string, any>): any {
  const req = JSON.parse(JSON.stringify(DEMO_REQUEST));
  for (const [k, v] of Object.entries(patch)) {
    if (k === 'moves' || k === 'locks') req[k] = { ...(req[k] ?? {}), ...v };
    else req[k] = v;
  }
  return req;
}

function liveProps(phase: string, pct: number, extra: Partial<OptimizeLiveStageProps> = {}): OptimizeLiveStageProps {
  return {
    phase,
    pct,
    detail: '',
    request: DEMO_REQUEST,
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
    const cells = buildRibbonCells({ moves: Object.fromEntries(ALL_MOVES.map((m) => [m, true])), specMode: 'lock', hasFusionVariant: true });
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
    // Every cell label is a verbatim optimizer phase.
    const defPhases = new Set(PHASE_DEFS.map((d) => d.phase));
    for (const cell of cells) expect(defPhases.has(cell.phase)).toBe(true);
    expect(cells.some((c) => c.phase.includes('Checking specializations'))).toBe(false);
    expect(cells.some((c) => c.phase.includes('Revisiting specializations'))).toBe(false);
  });

  it('removes disabled move phases instead of greying them, and tags party order as gated', () => {
    const moves = Object.fromEntries(ALL_MOVES.map((m) => [m, true]));
    moves.roster = false;
    moves.fusions = false;
    moves.gems = false;
    moves.relics = false;
    moves.cards = false;
    moves.order = false;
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

  it('hides the Fusion-focused extra pass unless a fusion variant is running', () => {
    const withFusion = buildRibbonCells({ hasFusionVariant: true });
    const without = buildRibbonCells({ hasFusionVariant: false });
    expect(withFusion.some((c) => c.phase === 'Refining fusion pairings after gear')).toBe(true);
    expect(without.some((c) => c.phase === 'Refining fusion pairings after gear')).toBe(false);
  });

  it('appends the terminal infeasible cell only when the real phase is infeasible', () => {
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
      const idx = phaseToCellIndex(cells, def.phase);
      if (def.phase === 'Checking specializations' || def.phase === 'Revisiting specializations') {
        continue;
      }
      if (def.phase === 'Refining fusion pairings after gear') {
        // present in these cells (hasFusionVariant default true)
        expect(idx).toBeGreaterThanOrEqual(0);
      }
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
    const moves = Object.fromEntries(ALL_MOVES.map((m) => [m, true]));
    moves.gems = false;
    moves.relics = false;
    const reduced = buildRibbonCells({ moves, hasFusionVariant: false });
    const gemIdx = phaseToCellIndex(reduced, 'Searching Spell Gems');
    expect(gemIdx).toBeGreaterThanOrEqual(0);
    expect(reduced[gemIdx].phase).toBe('Searching trait placement');
    const relicIdx = phaseToCellIndex(reduced, 'Searching Relics');
    expect(reduced[relicIdx].phase).toBe('Searching Artifacts');
    // Fusion-focused extra pass hidden -> aliases to the structural refine cell.
    const refineFusion = phaseToCellIndex(reduced, 'Refining fusion pairings after gear');
    expect(reduced[refineFusion].phase).toBe('Refining roster & fusions');
    // Hidden specialize cells fall back to the nearest preceding visible cell.
    const specCheck = phaseToCellIndex(reduced, 'Checking specializations');
    expect(specCheck).toBe(0);
    expect(reduced[specCheck].phase).toBe('Scoring candidate pools');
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
/* percentage / segments                                                       */
/* -------------------------------------------------------------------------- */

describe('segmentsForPct + formatting', () => {
  it('fills the 8-segment rule from the real pct', () => {
    expect(segmentsForPct(0)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(segmentsForPct(50)).toEqual([1, 1, 1, 1, 0, 0, 0, 0]);
    expect(segmentsForPct(100)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    expect(segmentsForPct(42)).toEqual([1, 1, 1, 0.36, 0, 0, 0, 0]);
    expect(segmentsForPct(-5)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(segmentsForPct(140)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    expect(segmentsForPct(Number.NaN)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    expect(segmentsForPct(3)[0]).toBeCloseTo(0.24);
  });

  it('parses evaluated counts, variant counts and formats real outcomes', () => {
    expect(parseEvaluated('round 1 converged: 165 evaluated · 165 evaluated')).toBe(165);
    expect(parseEvaluated('type, tier, stat/trick mods, spell slot · 606 evaluated')).toBe(606);
    expect(parseEvaluated('2440 builds evaluated; complete · 2440 evaluated')).toBe(2440);
    expect(parseEvaluated('1,588 evaluated')).toBe(1588);
    expect(parseEvaluated('spells, tiers, properties')).toBeNull();
    expect(parseVariantCounts('2/4 variants done · Balanced: Pairing fusion partners — partners 27')).toEqual({ done: 2, total: 4 });
    expect(parseVariantCounts('no counts here')).toBeNull();
    expect(isDonePhase('Done')).toBe(true);
    expect(isDonePhase(' Done ')).toBe(true);
    expect(isDonePhase('Donee')).toBe(false);
    expect(formatOutcome(DEMO_RESULT)).toBe('DUMMY 969.6M · ENEMY 80.5% HP');
    expect(formatOutcome({ best: { metrics: { expectedDamage: 15627, survivabilityPct: 100 } } })).toBe('DUMMY 15.6K · ENEMY 100% HP');
    expect(formatOutcome({ best: {} })).toBeNull();
    expect(formatOutcome(null)).toBeNull();
  });
});

/* -------------------------------------------------------------------------- */
/* pool / asset semantics                                                      */
/* -------------------------------------------------------------------------- */

describe('resolvePoolInfo (asset selection semantics)', () => {
  it('recognizes Burning theme (current + legacy id) and parses pool counts', () => {
    const burning = resolvePoolInfo({ candidateMode: 'theme:burning' }, '27 shortlist / 27 partners from Burning theme (27 eligible, 1362 statted)');
    expect(burning.isBurning).toBe(true);
    expect(burning.label).toBe('Burning theme');
    expect(burning.short).toBe('BURNING POOL');
    expect(burning.eligible).toBe(27);
    expect(burning.statted).toBe(1362);
    expect(resolvePoolInfo({ candidateMode: 'efreet-burning' }).isBurning).toBe(true);
    expect(resolvePoolInfo({ candidateMode: 'theme:burning' }, 'later detail without counts', undefined, { eligible: 27, statted: 1362 })).toMatchObject({ eligible: 27, statted: 1362 });
  });

  it('never marks other pools as Burning and derives their real labels', () => {
    expect(resolvePoolInfo({ candidateMode: 'all' })).toMatchObject({ isBurning: false, label: 'All creatures' });
    expect(resolvePoolInfo({ candidateMode: 'build' })).toMatchObject({ isBurning: false, label: 'Current build' });
    expect(resolvePoolInfo({ candidateMode: 'custom' })).toMatchObject({ isBurning: false, label: 'Custom pool' });
    expect(resolvePoolInfo({ candidateMode: 'class:Sorcery' })).toMatchObject({ isBurning: false, label: 'Sorcery class' });
    expect(resolvePoolInfo({ candidateMode: 'family:Efreet' })).toMatchObject({ isBurning: false, label: 'Efreet family' });
    expect(resolvePoolInfo({ candidateMode: 'theme:poison' })).toMatchObject({ isBurning: false, label: 'Poison theme' });
    expect(resolvePoolInfo({ candidateMode: 'all' }, '', 'Special pool')).toMatchObject({ isBurning: false, label: 'Special pool' });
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
    // Stored job poolLabel still wins over the derived label.
    expect(resolvePoolInfo({ candidateMode: multi }, '', 'Saved pool label').label).toBe('Saved pool label');
  });

  it('covers all 27 real Burning-theme creatures with real sprites or monogram fallbacks', () => {
    expect(BURNING_THEME_IDS).toHaveLength(27);
    expect(new Set(BURNING_THEME_IDS).size).toBe(27);
    expect(BURNING_THEME_IDS).toContain('creature:hot-lips');
    expect(BURNING_THEME_IDS).toContain('creature:pyro-grimoire');
    expect(BURNING_THEME_IDS).toContain('creature:mite-skirmisher');
  });
});

/* -------------------------------------------------------------------------- */
/* variant lanes                                                               */
/* -------------------------------------------------------------------------- */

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
    expect(lanes.map((l) => l.initial)).toEqual(['B', 'F', 'R', 'G']);
    expect(lanes.find((l) => l.lead)?.key).toBe('fusion');
    expect(lanes.every((l) => l.state === 'running')).toBe(true);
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
    expect(done.some((l) => l.lead)).toBe(false);
    expect(variantReadout(done)).toBe('VARIANTS 4/4 DONE');
    const queued = deriveLanes({ pct: 0, phase: 'Queued' });
    expect(queued).toHaveLength(4);
    expect(queued.every((l) => l.state === 'pending' && l.pct === 0)).toBe(true);
    expect(variantReadout(queued)).toBe('VARIANTS 0/4');
  });

  it('parses aggregate detail (done count + running lanes + lead)', () => {
    const detail = '1/4 variants done · Fusion-focused: Pairing fusion partners — partners 27 / wide 27 · 342 evaluated · Roster-focused: Searching creature roster & fusions — shortlist 27 from Burning theme (27 in pool) · 1 start';
    const lanes = deriveLanes({ pct: 26, phase: 'Pairing fusion partners', detail });
    expect(lanes.map((l) => l.key)).toEqual(['balanced', 'fusion', 'roster', 'gear']);
    expect(lanes.find((l) => l.key === 'fusion')).toMatchObject({ state: 'running', lead: true, pct: 26, phase: 'Pairing fusion partners' });
    expect(lanes.find((l) => l.key === 'roster')).toMatchObject({ state: 'running', phase: 'Searching creature roster & fusions' });
    expect(lanes.find((l) => l.key === 'fusion')?.done).toBe(false);
    // exactly 1 done (doneCount = 1, parsed running = 2, unparsed = 1 -> done)
    expect(lanes.filter((l) => l.state === 'done')).toHaveLength(1);
    expect(variantReadout(lanes)).toBe('VARIANTS 1/4 DONE · FUSION-FOCUSED LEAD');
  });

  it('handles raw-detail aggregates with a single running lane and no label', () => {
    const lanes = deriveLanes({ pct: 67, phase: 'Refining gear after structure', detail: '3/4 variants done · pass 1 · 1466 evaluated' });
    expect(lanes.filter((l) => l.state === 'done')).toHaveLength(3);
    expect(lanes.filter((l) => l.state === 'running')).toHaveLength(1);
    expect(lanes.find((l) => l.state === 'running')?.phase).toBe('Refining gear after structure');
  });
});

/* -------------------------------------------------------------------------- */
/* showcase loop                                                               */
/* -------------------------------------------------------------------------- */

describe('demoFrameAt (Efreet golden showcase loop)', () => {
  it('drives real fixture phases and ends on Done with real metrics', () => {
    expect(demoFrameAt(0)).toMatchObject({ phase: 'Scoring candidate pools', pct: 0, done: false });
    const pairing = demoFrameAt(2500);
    expect(pairing.phase).toBe('Pairing fusion partners');
    expect(pairing.pct).toBe(26);
    expect(pairing.variants.every((v) => v.phase === 'Pairing fusion partners')).toBe(true);
    const traits = demoFrameAt(4000);
    expect(traits.phase).toBe('Searching trait placement');
    expect(traits.pct).toBe(40);
    const gears = demoFrameAt(4800);
    expect(gears.phase).toBe('Searching Spell Gems');
    expect(gears.pct).toBe(42);
    const refineFusion = demoFrameAt(9300);
    expect(refineFusion.phase).toBe('Refining fusion pairings after gear');
    expect(refineFusion.variants.find((v) => v.key === 'fusion')?.phase).toBe('Refining fusion pairings after gear');
    const done = demoFrameAt(11800);
    expect(done).toMatchObject({ phase: 'Done', pct: 100, done: true });
    expect(done.variants.every((v) => v.done && v.pct === 100)).toBe(true);
    // Loop wraps.
    expect(demoFrameAt(DEMO_LOOP_MS + 2500).phase).toBe('Pairing fusion partners');
    // pct is a rounded average in 0..99 while running.
    for (let ms = 0; ms < 11500; ms += 250) {
      const f = demoFrameAt(ms);
      expect(f.pct).toBeGreaterThanOrEqual(0);
      expect(f.pct).toBeLessThanOrEqual(99);
      expect(f.variants).toHaveLength(4);
    }
  });
});

/* -------------------------------------------------------------------------- */
/* SSR rendering                                                               */
/* -------------------------------------------------------------------------- */

describe('OptimizeLiveStage live rendering', () => {
  it('renders an aria-hidden decorative stage with the showcase fallback and real assets', () => {
    const html = render();
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain('data-ols="live-stage"');
    expect(html).toContain('data-mode="demo"');
    expect(html).not.toContain('role="progressbar"');
    expect(html).toContain('data-phase="Scoring candidate pools"');
    expect(html).toContain('data-active-index="0"');
    expect(html).toContain('data-active-phase="Scoring candidate pools"');
    // 6 real party tiles, 4 variant lanes, 8 segments.
    expect((html.match(/class="ols-tile(?: [^"]*)?"/g) ?? []).length).toBe(6);
    expect((html.match(/class="ols-lane is-/g) ?? []).length).toBe(4);
    expect((html.match(/class="ols-seg[ "]/g) ?? []).length).toBe(8);
    // Burning badge + real Burning pool candidate sprites in the demo.
    expect(html).toContain('data-icon="burning"');
    expect(html).toContain('sprites/icons/statuses/burning.png');
    expect(html).toContain('BURNING THEME');
    expect(html).toContain('27 ELIGIBLE');
    expect(imgSrcs(html).some((s) => s.includes('spr_crits_battle_2298.png'))).toBe(true);
    assertOnlyRealSemanticAssets(html);
  });

  it('keeps the decorative stage aria-hidden and renders accessible playback controls outside it', () => {
    const html = render();
    expect(html).toContain('class="ols-shell"');
    expect(html).toMatch(/<div class="ols-controls" role="group" aria-label="Live stage playback controls">/);
    expect(html).toContain('aria-label="Pause stage animation"');
    expect(html).toContain('aria-label="Previous phase"');
    expect(html).toContain('aria-label="Next phase"');
    expect(html).toContain('aria-label="Replay stage animation"');
    expect(html).toContain('aria-pressed="false"');
    // Controls sit after the aria-hidden stage block (not inside it).
    expect(html.indexOf('class="ols-controls"')).toBeGreaterThan(html.indexOf('class="ols-sr"'));
    // Live mode describes the follow-live replay action instead of the showcase replay.
    const live = render(liveProps('Searching Spell Gems', 42));
    expect(live).toContain('aria-label="Replay stage — follow live progress"');
    expect(live).toContain('Following live');
    // Reduced motion labels the static frame state while keeping controls usable.
    const reduced = render({ reducedMotion: true });
    expect(reduced).toContain('Reduced motion · static');
    expect(reduced).toContain('aria-label="Next phase"');
  });

  it('shows the real pct prop in the hub and fills the 8-segment rule', () => {
    const html = render(liveProps('Searching Spell Gems', 42.4));
    expect(html).toContain('data-pct="42"');
    expect(textOf(html, 'ols-hub-pct')).toBe('42 %');
    const segs = [...html.matchAll(/data-seg="(\d)" data-fill="(\d+)"/g)].map((m) => Number(m[2]));
    expect(segs).toEqual(segmentsForPct(42.4).map((f) => Math.round(f * 100)));
    expect(segs.slice(0, 3).every((v) => v === 100)).toBe(true);
    expect(segs[3]).toBe(39);
    expect(segs.slice(4).every((v) => v === 0)).toBe(true);
    // Clamps out-of-range values like the parent pct.
    expect(render(liveProps('Searching Spell Gems', 180))).toContain('data-pct="100"');
    expect(render(liveProps('Searching Spell Gems', -12))).toContain('data-pct="0"');
  });

  it('aligns the active ribbon cell and bar target with the verbatim phase label', () => {
    const cells = buildRibbonCells({});
    for (const phase of ['Scoring candidate pools', 'Searching Spell Gems', 'Searching Relics', 'Refining gear after structure', 'Ranking results', 'Merging variant results', 'Done']) {
      const html = render(liveProps(phase, 50));
      const expectedIndex = cells.findIndex((c) => c.phase === phase);
      expect(html).toContain(`data-active-index="${expectedIndex}"`);
      expect(html).toContain(`data-active-phase="${phase}"`);
      // exactly one active cell, whose data-phase is the exact phase and whose full label is shown
      const activeCellMatch = /class="ols-rb-cell is-active[^"]*"[^>]*>([\s\S]*?)<\/span>/.exec(html);
      expect(activeCellMatch).not.toBeNull();
      expect(html).toMatch(new RegExp(`<span[^>]*class="[^"]*ols-rb-cell is-active[^"]*"[^>]*data-phase="${phase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
      expect(html).toMatch(new RegExp(`data-ribbon-bar="true" data-target-index="${expectedIndex}" data-target-phase="${phase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"`));
      expect((html.match(/ols-rb-cell is-active/g) ?? []).length).toBe(1);
    }
  });

  it('handles queued, starting, merging, infeasible and error job phases', () => {
    const queued = render({ phase: 'Queued', pct: 0, request: DEMO_REQUEST });
    expect(queued).toContain('data-active-index="-1"');
    expect(queued).toContain('data-bench="status"');
    expect(queued).toContain('data-verdict="QUEUED"');
    expect(queued).toContain('ols-beat-queued');
    expect(queued).not.toContain('ols-rb-cell is-active');

    const starting = render({ phase: 'Starting worker', pct: 1, request: DEMO_REQUEST });
    expect(starting).toContain('data-active-index="0"');
    expect(starting).toContain('data-beat="starting"');
    expect(starting).toContain('data-verdict="START"');

    const merging = render({ phase: MERGING_PHASE, pct: 99, request: DEMO_REQUEST });
    expect(merging).toContain('data-bench="merge"');
    expect(merging).toContain('data-verdict="MERGE"');
    expect(merging).toContain('data-active-phase="Merging variant results"');

    const infeasible = render({ phase: INFEASIBLE_PHASE, pct: 100, detail: 'hard RD cap excludes every candidate', request: DEMO_REQUEST });
    expect(infeasible).toContain('data-beat="infeasible"');
    expect(infeasible).toContain('data-verdict="STOP"');
    expect(infeasible).toContain('No candidate satisfies requirements');
    expect(infeasible).toContain('hard RD cap excludes every candidate');
    expect(infeasible).toMatch(new RegExp(`data-active-phase="${INFEASIBLE_PHASE}"`));

    const error = render({ phase: 'Handling variant error', pct: 40, detail: 'worker crashed', request: DEMO_REQUEST });
    expect(error).toContain('data-beat="error"');
    expect(error).toContain('data-verdict="ERROR"');
    expect(error).toContain('worker crashed');
  });

  it('displays the four real variant lanes and their per-variant state', () => {
    const html = render({
      phase: 'Searching Spell Gems', pct: 42, request: DEMO_REQUEST,
      variants: [
        { key: 'balanced', label: 'Balanced', pct: 42, phase: 'Searching Spell Gems' },
        { key: 'fusion', label: 'Fusion-focused', pct: 51, phase: 'Searching Relics' },
        { key: 'roster', label: 'Roster-focused', pct: 30, phase: 'Pairing fusion partners', done: true },
        { key: 'gear', label: 'Gear-focused', pct: 39, phase: 'Searching Artifacts' },
      ],
    });
    expect(html).toContain('data-variant="balanced"');
    expect(html).toContain('data-variant="fusion"');
    expect(html).toContain('data-variant="roster"');
    expect(html).toContain('data-variant="gear"');
    expect(html).toContain('VARIANTS 1/4 DONE · FUSION-FOCUSED LEAD');
    expect(html).toMatch(/class="ols-vpin is-running is-lead" data-variant="fusion"/);
    expect(html).toMatch(/class="ols-lane is-done" data-variant="roster"[^>]*data-done="true"/);
    expect(html).toContain('data-variant="fusion" data-state="running" data-phase="Searching Relics" data-pct="51"');
  });

  it('derives lanes from the aggregate detail when variants are not passed', () => {
    const detail = '1/4 variants done · Fusion-focused: Pairing fusion partners — partners 27 / wide 27 · 342 evaluated · Roster-focused: Searching creature roster & fusions — shortlist 27 from Burning theme (27 in pool)';
    const html = render({ phase: 'Pairing fusion partners', pct: 26, detail, request: DEMO_REQUEST });
    expect(html).toContain('data-variants-readout="VARIANTS 1/4 DONE · FUSION-FOCUSED LEAD"');
    expect(html).toContain('data-variant="fusion" data-state="running" data-phase="Pairing fusion partners"');
    // 1 done lane is inferred for the unlisted worker (balanced); fusion + roster are running.
    expect((html.match(/class="ols-lane is-done"/g) ?? []).length).toBe(1);
    expect(html).toMatch(/class="ols-lane is-running is-lead" data-variant="fusion" data-state="running" data-phase="Pairing fusion partners"/);
    expect(html).toMatch(/class="ols-lane is-running" data-variant="roster" data-state="running" data-phase="Searching creature roster &amp; fusions"/);
  });
});

describe('OptimizeLiveStage asset + semantic selection', () => {
  it('shows Burning-pool candidates and the burning badge only for the Burning pool', () => {
    const burning = render(liveProps('Scoring candidate pools', 2));
    expect(burning).toContain('data-pool-burning="true"');
    expect(burning).toContain('data-icon="burning"');
    expect(burning).toContain('BURNING POOL');
    // Candidate pan cycles real Burning-pool creatures only (includes Hot Lips monogram at some tick).
    const nonBurning = render(liveProps('Scoring candidate pools', 2, { request: cloneRequest({ candidateMode: 'all', poolLabel: undefined }) }));
    expect(nonBurning).toContain('data-pool-burning="false"');
    expect(nonBurning).not.toContain('data-icon="burning"');
    expect(nonBurning).not.toContain('sprites/icons/statuses/burning.png');
    expect(nonBurning).toContain('ALL CREATURES');
    // Party tiles still show the user's own source party (real build), but the candidate pan
    // must never show Burning-pool creatures that are not in the non-Burning candidate list.
    expect(nonBurning).not.toContain('data-creature="Pyro Grimoire"');
    expect(nonBurning).not.toContain('data-creature="Hot Lips"');
    expect(nonBurning).not.toContain('BURNING POOL');
    // Legacy pool id still means Burning.
    const legacy = render(liveProps('Scoring candidate pools', 2, { request: cloneRequest({ candidateMode: 'efreet-burning' }) }));
    expect(legacy).toContain('data-pool-burning="true"');
    expect(legacy).toContain('data-icon="burning"');
    assertOnlyRealSemanticAssets(nonBurning);
    assertOnlyRealSemanticAssets(burning);
  });

  it('shows real relic icons only from the Relics phase onward, never during scoring', () => {
    const scoring = render(liveProps('Scoring candidate pools', 2));
    expect(scoring).not.toMatch(/sprites\/icons\/relics\//);
    const relics = render(liveProps('Searching Relics', 48, {
      detail: 'identity, bearer, rank · 732 evaluated',
      variants: undefined,
    }));
    const srcs = imgSrcs(relics);
    for (const icon of ['ribcracker', 'brambleskin', 'blazefury', '5740-ng', 'amalgam', 'whisper']) {
      expect(srcs.some((s) => s.includes(`sprites/icons/relics/${icon}.png`)), icon).toBe(true);
    }
    expect(relics).toContain('data-bench="insert"');
    expect(relics).toContain('data-verdict="INSERT"');
    expect(relics).toMatch(/data-has-relic="true"/);
    expect(relics).toContain('EVALUATED 732');
    assertOnlyRealSemanticAssets(relics);
  });

  it('uses Hot Lips initials monogram HL (no fake sprite) and real partner sprites in Pairing', () => {
    const html = render(liveProps('Pairing fusion partners', 26, {
      detail: 'partners 27 / wide 27 · 342 evaluated',
      variants: undefined,
    }));
    expect(html).toContain('data-bench="press"');
    expect(html).toContain('data-verdict="FUSE"');
    expect(html).toContain('is-press');
    expect(html).toContain('Fused trait:');
    expect(html).toContain('Inherited class:');
    // All six partners docked (Mite x4, Pyro, Hot Lips monogram).
    expect((html.match(/class="ols-tile-partner"/g) ?? []).length).toBe(6);
    expect(html).toContain('data-partner="Hot Lips"');
    expect((html.match(/<span class="ols-monogram"[^>]*>HL<\/span>/g) ?? []).length).toBeGreaterThanOrEqual(1);
    expect(imgSrcs(html).some((s) => s.includes('spr_crits_battle_2343.png'))).toBe(true);
    // No invented sprite for Hot Lips: exactly 5 partner sprite tiles have an img, one is monogram.
    const partnerBlocks = html.match(/<span class="ols-tile-partner"[\s\S]*?<b class="ols-plus"/g) ?? [];
    expect(partnerBlocks).toHaveLength(6);
    expect(partnerBlocks.filter((b) => b.includes('<img')).length).toBe(5);
    expect(partnerBlocks.filter((b) => b.includes('>HL<')).length).toBe(1);
    assertOnlyRealSemanticAssets(html);
  });

  it('runs Swap Bench SWAP vs KEPT for roster replacements, concurrently across tiles', () => {
    const swap = render(liveProps('Searching creature roster & fusions', 12.2, {
      detail: 'shortlist 27 from Burning theme (27 in pool) · 1 start · 2 evaluated',
      variants: undefined,
    }));
    expect(swap).toContain('data-bench="swap"');
    expect(swap).toContain('data-verdict="SWAP"');
    expect(swap).toContain('data-focus-slot="1"');
    expect(swap).toContain('CURRENT · SLOT 1');
    expect(swap).toContain('CANDIDATE · BURNING POOL');
    // incoming overlays for the 5 slots whose source creature differs from Volcanic Efreet
    expect((swap.match(/class="ols-tile-incoming"/g) ?? []).length).toBe(5);
    expect(swap).toMatch(/class="ols-tile is-focus is-swapping"/);
    // Slot 2 is already Volcanic Efreet -> confirm (KEPT when focused)
    expect(swap).toMatch(/data-slot="2"[^>]*/);
    const kept = render(liveProps('Searching creature roster & fusions', 13, { variants: undefined }));
    // pct 13 focuses slot index 1 (already Volcanic) -> explicit KEPT verdict
    expect(kept).toContain('data-verdict="KEPT"');
    expect(kept).toContain('data-bench="kept"');
    expect(kept).toContain('kept');
  });

  it('shows Swap Bench INSERT for Spell Gems with real class-legal spells and properties', () => {
    const html = render({ demo: true, demoAtMs: 4500 });
    expect(html).toContain('data-phase="Searching Spell Gems"');
    expect(html).toContain('data-pct="42"');
    expect(html).toContain('data-bench="insert"');
    expect(html).toContain('data-verdict="INSERT"');
    expect(html).toContain('data-focus-slot="2"');
    expect(html).toContain('Magma Shower');
    expect(html).toContain('T15');
    expect(html).toContain('Defense Penetration');
    expect(html).toContain('Potency Based on Speed');
    expect(html).toContain('CANDIDATE · SPELL');
    expect(html).toContain('T15 · Nature · Slot 2 Gem 1');
    // all six tiles carry 3 gem pips after the gem phase settles
    expect((html.match(/data-gem-count="3"/g) ?? []).length).toBe(6);
    expect((html.match(/class="ols-cell ols-cell-g is-on"/g) ?? []).length).toBe(18);
    assertOnlyRealSemanticAssets(html);
  });

  it('shows Swap Bench INSERT for Artifacts with typed plates (no fake item art)', () => {
    const html = render({ demo: true, demoAtMs: 4000 }); // traits
    expect(html).toContain('data-phase="Searching trait placement"');
    expect(html).toContain('data-verdict="INSERT"');
    expect(html).toContain('Artifact:');
    expect(html).toContain('Nether:');
    const art = render({ demo: true, demoAtMs: 5600 }); // artifacts
    expect(art).toContain('data-phase="Searching Artifacts"');
    expect(art).toContain('data-bench="insert"');
    expect(art).toContain('data-verdict="INSERT"');
    expect(art).toContain('Staff T50+');
    expect(art).toContain('Spell: Balance In All Things');
    expect((art.match(/data-has-artifact="true"/g) ?? []).length).toBe(6);
    expect(art).toContain('ols-cell ols-cell-a is-on');
    assertOnlyRealSemanticAssets(art);
  });

  it('shows KEPT order check, and gates the order beat when moves.order is off', () => {
    const checked = render(liveProps('Searching party order', 34, { variants: undefined }));
    expect(checked).toContain('data-bench="order"');
    expect(checked).toContain('data-verdict="KEPT"');
    expect(checked).toContain('order checked · no swap');
    expect(checked).not.toContain('data-gated="true"');
    // Party order uses the single party bay (no duplicate mini creature strip).
    expect(checked).not.toContain('ols-mini');
    expect(checked).toContain('class="ols-party is-order-scan"');

    const gated = render(liveProps('Searching party order', 34, { request: cloneRequest({ moves: { order: false } }), variants: undefined }));
    expect(gated).toContain('data-bench="kept"');
    expect(gated).toContain('data-verdict="KEPT"');
    expect(gated).toContain('party order move off');
    expect(gated).toMatch(/data-phase="Searching party order"[^>]*data-gated="true"|data-gated="true"[^>]*data-phase="Searching party order"/);
    expect(gated).not.toContain('ols-mini');
    expect(gated).not.toContain('is-order-scan');
  });

  it('keeps the bottom-right object readout consistent with the bench during gear refinement', () => {
    const html = render({ demo: true, demoAtMs: 10000 });
    expect(html).toContain('data-beat="refine-gear"');
    expect(html).toContain('class="ols-party is-refining"');
    const candStart = html.indexOf('data-side="candidate"');
    const panText = html.indexOf('<span class="ols-pan-text"><b>', candStart);
    const titleStart = html.indexOf('<b>', panText) + 3;
    const titleEnd = html.indexOf('</b>', titleStart);
    const title = decode(html.slice(titleStart, titleEnd));
    expect(title.length).toBeGreaterThan(0);
    const focusText = textOf(html, 'ols-focus');
    expect(focusText).toContain('REFINING GEAR AFTER STRUCTURE');
    expect(focusText.toUpperCase()).toContain(title.toUpperCase());
  });

  it('removes disabled move phases from the ribbon and snaps hidden live phases safely', () => {
    const req = cloneRequest({ moves: { gems: false, relics: false, cards: false } });
    const html = render(liveProps('Searching trait placement', 40, { request: req, detail: 'pool 37 · 588 evaluated', variants: undefined }));
    expect(html).not.toContain('data-phase="Searching Spell Gems"');
    expect(html).not.toContain('data-phase="Searching Relics"');
    expect(html).not.toContain('data-phase="Searching Cards & Guilds"');
    expect(html).toContain('data-phase="Searching trait placement"');
    expect(html).toContain('EVALUATED 588 · POOL 37 TRAITS');
    expect(html).not.toMatch(/sprites\/icons\/relics\//);
    // A hidden/disabled phase arriving live highlights the nearest visible preceding cell,
    // while the BR readout keeps the real phase string.
    const hidden = render(liveProps('Searching Spell Gems', 42, { request: req, variants: undefined }));
    expect(hidden).toContain('data-phase="Searching Spell Gems"');
    expect(hidden).toContain('data-active-phase="Searching trait placement"');
    expect(hidden).not.toContain('data-phase="Searching Spell Gems" data-cell-index');
    expect(hidden).toContain('SEARCHING SPELL GEMS');
    expect((hidden.match(/class="ols-cell ols-cell-g is-on"/g) ?? []).length).toBe(0);
    expect((hidden.match(/data-gem-count="3"/g) ?? []).length).toBe(0);
  });

  it('respects gearPolicy keep (no inserts) and upgrade (same identity only)', () => {
    const keep = render(liveProps('Searching Artifacts', 45, {
      request: cloneRequest({ gearPolicy: 'keep' }),
      detail: 'type, tier, stat/trick mods, spell slot · 606 evaluated',
      variants: undefined,
    }));
    expect(keep).toContain('data-verdict="KEPT"');
    expect(keep).toContain('data-bench="kept"');
    expect(keep).toContain('gear policy: keep existing');
    expect(textOf(keep, 'ols-focus')).toContain('GEAR POLICY KEEP · KEPT');
    expect((keep.match(/data-has-artifact="true"/g) ?? []).length).toBe(0);
    expect((keep.match(/data-has-relic="true"/g) ?? []).length).toBe(0);

    const upgradeReq = cloneRequest({ gearPolicy: 'upgrade' });
    // upgrade keeps identities: source has no artifact -> nothing inserted, verdict KEPT.
    const upgradeEmpty = render(liveProps('Searching Artifacts', 45, { request: upgradeReq, variants: undefined }));
    expect(upgradeEmpty).toContain('data-verdict="KEPT"');
    expect(upgradeEmpty).toContain('No existing gear');
    expect((upgradeEmpty.match(/data-has-artifact="true"/g) ?? []).length).toBe(0);

    const withArtifact = cloneRequest({ gearPolicy: 'upgrade' });
    for (const slot of withArtifact.build.party) {
      slot.artifact = { typeId: 'staff', tier: 12, extraUpgrade: false, statSlots: [null, null, null], trickSlots: [null, null], spellSlotId: null };
    }
    const upgradeExisting = render(liveProps('Searching Artifacts', 45, { request: withArtifact, variants: undefined }));
    expect(upgradeExisting).toContain('data-verdict="UPGRADE"');
    expect(upgradeExisting).toContain('Staff T12');
    expect(upgradeExisting).toContain('Staff T50+');
    expect(upgradeExisting).toContain('identity kept');
    // Every owned identity remains a Staff (never swapped to another type); empty slots stay empty.
    expect((upgradeExisting.match(/data-has-artifact="true"/g) ?? []).length).toBe(6);
    expect(upgradeExisting).not.toContain('Sword T');
    expect(upgradeExisting).not.toContain('Helmet T');
  });

  it('respects slot locks: locked slots keep source state and focus skips to editable slots', () => {
    const oneLocked = render(liveProps('Searching creature roster & fusions', 12.2, {
      request: cloneRequest({ locks: { creature: [true, false, false, false, false, false] } }),
      variants: undefined,
    }));
    expect(oneLocked).toContain('data-locked="true"');
    expect(oneLocked).toContain('data-focus-slot="2"'); // skipped locked slot 1
    // slot 1 locked (kept Wildfire), slot 2 already Volcanic (confirm), slots 3-6 swap concurrently -> 4 overlays
    expect((oneLocked.match(/class="ols-tile-incoming"/g) ?? []).length).toBe(4);
    const lockedAt = oneLocked.indexOf('<div class="ols-tile is-locked" data-slot="1"');
    const tile1End = oneLocked.indexOf('<div class="ols-tile', lockedAt + 12);
    const tile1 = lockedAt >= 0 ? oneLocked.slice(lockedAt, tile1End > lockedAt ? tile1End : undefined) : '';
    expect(tile1).toContain('spr_crits_battle_2298.png');
    expect(tile1).not.toContain('spr_crits_battle_2297.png');
    const allLocked = render(liveProps('Searching creature roster & fusions', 12.2, {
      request: cloneRequest({ locks: { creature: [true, true, true, true, true, true] } }),
      variants: undefined,
    }));
    expect(allLocked).toContain('data-verdict="KEPT"');
    expect(allLocked).toContain('data-focus-slot="1"');
    expect((allLocked.match(/class="ols-tile-incoming"/g) ?? []).length).toBe(0);
    expect(allLocked).toContain('locked');
    expect(allLocked).toContain('ols-lock-tag');
  });
});

describe('OptimizeLiveStage Done gating + accepted state (real result only on Done)', () => {
  it('never shows accepted outcome or result verdict before Done, even when result is passed', () => {
    const before = render(liveProps('Searching Relics', 48, { result: DEMO_RESULT }));
    expect(before).not.toContain('DUMMY 969.6M');
    expect(before).not.toContain('ENEMY 80.5% HP');
    expect(before).not.toContain('data-accepted="true"');
    expect(before).not.toContain('data-verdict="RESULT"');
    expect(before).not.toContain('data-bench="result"');
    expect(before).not.toContain('2,440 BUILDS');
    // While running, tiles reflect probe state only (data-probe), never accepted state.
    expect(before).toContain('data-probe="true"');
    expect((before.match(/class="ols-tile is-accepted"/g) ?? []).length).toBe(0);
  });

  it('resolves the accepted build + real outcome from result on Done (Full fixture)', () => {
    const done = render(liveProps('Done', 100, {
      result: DEMO_RESULT,
      detail: '2440 builds evaluated; complete · 2440 evaluated',
    }));
    expect(done).toContain('data-accepted="true"');
    expect(done).toContain('data-verdict="RESULT"');
    expect(done).toContain('data-bench="result"');
    expect(done).toContain('DUMMY 969.6M · ENEMY 80.5% HP');
    expect(done).toContain('2,440 BUILDS · 10 FINALISTS');
    expect(done).toContain('RESULT · SLOT 1');
    expect(done).toContain('Staff T50+');
    expect(done).toContain('Balance In All Things');
    // accepted party: 6 fused Volcanic Efreets, 18 gems, 6 relics, Hot Lips monogram.
    expect((done.match(/data-has-partner="true"/g) ?? []).length).toBe(6);
    expect((done.match(/data-gem-count="3"/g) ?? []).length).toBe(6);
    expect((done.match(/data-has-relic="true"/g) ?? []).length).toBe(6);
    expect((done.match(/data-has-artifact="true"/g) ?? []).length).toBe(6);
    expect(done).toContain('data-partner="Hot Lips"');
    expect((done.match(/<span class="ols-monogram"[^>]*>HL<\/span>/g) ?? []).length).toBeGreaterThanOrEqual(1);
    expect(done).toContain('6 fused');
    expect(done).toContain('4 card sets');
    expect(done).toContain('5 anointments');
    expect((done.match(/class="ols-tile is-accepted/g) ?? []).length).toBe(6);
    // accepted outcome is in the bottom rail, verdict says RESULT not PROBE
    expect(done).toMatch(/class="ols-focus is-outcome" data-outcome="true">DUMMY 969\.6M · ENEMY 80\.5% HP</);
    assertOnlyRealSemanticAssets(done);
  });

  it('Done without a result shows only probing/done state (no invented outcome)', () => {
    const done = render(liveProps('Done', 100, { detail: '2440 builds evaluated; complete · 2440 evaluated' }));
    expect(done).not.toContain('data-accepted="true"');
    expect(done).not.toContain('DUMMY ');
    expect(done).not.toContain('ENEMY ');
    expect(done).not.toContain('data-bench="result"');
    expect(done).toContain('data-verdict="DONE"');
    expect(done).toContain('EVALUATED 2,440');
    expect(done).toContain('data-active-phase="Done"');
    expect(done).not.toContain('data-bench="result"');
    expect(done).not.toContain('class="ols-tile is-accepted');
    expect(done).toContain('data-bench="status"');
  });

  it('showcase loop settles on real fixture outcomes at Done', () => {
    const live = render({ demo: true, demoAtMs: 11800 });
    expect(live).toContain('data-mode="demo"');
    expect(live).toContain('data-phase="Done"');
    expect(live).toContain('data-pct="100"');
    expect(live).toContain('data-accepted="true"');
    expect(live).toContain('DUMMY 969.6M · ENEMY 80.5% HP');
    expect(live).toContain('VARIANTS 4/4 DONE');
    const pairing = render({ demo: true, demoAtMs: 2500 });
    expect(pairing).toContain('data-phase="Pairing fusion partners"');
    expect(pairing).toContain('data-bench="press"');
    expect(pairing).not.toContain('data-accepted="true"');
    expect(pairing).not.toContain('DUMMY 969.6M');
  });
});

describe('OptimizeLiveStage reduced motion + performance guards', () => {
  it('renders static reduced-motion state and Done showcase frame without timers', () => {
    const reduced = render({ reducedMotion: true });
    expect(reduced).toContain('is-reduced');
    expect(reduced).toContain('data-reduced="true"');
    expect(reduced).toContain('data-phase="Done"');
    expect(reduced).toContain('data-pct="100"');
    expect(reduced).toContain('DUMMY 969.6M · ENEMY 80.5% HP');
    // static Done frame has no running entrance animations / scan / press bodies
    expect(reduced).not.toContain('ols-scan');
    expect(reduced).not.toContain('is-press');
    // reduced live frame still shows the real pct and phase
    const liveReduced = render(liveProps('Searching Spell Gems', 42, { reducedMotion: true }));
    expect(liveReduced).toContain('is-reduced');
    expect(liveReduced).toContain('data-pct="42"');
    expect(liveReduced).toContain('data-phase="Searching Spell Gems"');
    expect(liveReduced).not.toMatch(/<span class="ols-scan"/);
  });

  it('stylesheet uses finite one-shot animations, pause + reduced-motion guards, and scoped selectors', () => {
    const css = readFileSync(new URL('./optimizeLiveStage.css', import.meta.url), 'utf8');
    expect(css).not.toMatch(/\binfinite\b/);
    expect(css).toContain('.ols.is-paused');
    expect(css).toContain('animation-play-state: paused');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain('.ols.is-reduced');
    expect(css).toContain('height: 140px');
    expect(css).toContain('max-width: 720px');
    // Desktop theatre tokens + phone stacked layout + accessible playback controls.
    expect(css).toContain('@container (min-width: 900px)');
    expect(css).toContain('@media (min-width: 721px)');
    expect(css).toContain('"hub lanes"');
    expect(css).toContain('grid-template-rows: auto 24px 62px 92px 94px auto;');
    expect(css).toContain('.ols-shell');
    expect(css).toContain('.ols-controls');
    expect(css).toContain('.ols-ctrl-btn');
    expect(css).toContain('outline: 2px solid var(--ols-brass-bright)');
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
