import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pageSrc = readFileSync(new URL('../OptimizePage.tsx', import.meta.url), 'utf8');
const pageCss = readFileSync(new URL('../optimize.css', import.meta.url), 'utf8');
const stageCss = readFileSync(new URL('./optimizeLiveStage.css', import.meta.url), 'utf8');
const resultSrc = readFileSync(new URL('./OptimizeResultPanel.tsx', import.meta.url), 'utf8');

describe('Optimize full-width live theatre layout contract', () => {
  it('renders the live theatre above the config/results layout instead of inside the results column', () => {
    const stageSlot = pageSrc.indexOf('opt-stage-slot');
    const layout = pageSrc.indexOf('opt-layout');
    expect(stageSlot).toBeGreaterThan(-1);
    expect(layout).toBeGreaterThan(stageSlot);
    // The live panel markup lives before the two-column layout (full workspace width).
    expect(pageSrc.indexOf('opt-live-panel')).toBeLessThan(layout);
    // Results column no longer contains the live progress panel.
    const resultsStart = pageSrc.indexOf('<main className="opt-results"');
    expect(resultsStart).toBeGreaterThan(layout);
    const resultsBlock = pageSrc.slice(resultsStart, pageSrc.indexOf('</main>', resultsStart));
    expect(resultsBlock).not.toContain('opt-live-panel');
    expect(resultsBlock).not.toContain('OptimizeLiveStage');
  });

  it('collapses the finished stage into a compact replay strip above results and reopens the Done stage', () => {
    expect(pageSrc).toContain('opt-replay-strip');
    expect(pageSrc).toContain('Replay stage');
    expect(pageSrc).toContain('Hide stage');
    expect(pageSrc).toContain('setStageOpen(false)');
    // Done stage renders the real snapshot best result only via phase="Done" gating.
    expect(pageSrc).toMatch(/phase="Done"[\s\S]{0,400}result=\{snap\.result\}/);
  });

  it('ships desktop clamp sizing that never competes with status copy or the rail', () => {
    expect(pageCss).toMatch(/@media \(min-width: 721px\) \{[\s\S]*?\.opt-live-panel \.ols \{[\s\S]*?height: clamp\(240px, 34vh, 340px\);[\s\S]*?grid-template-rows: 20px 30px 20px minmax\(0, 1fr\) 18px;/);
    expect(pageCss).toContain('.opt-replay-strip');
    expect(pageCss).toMatch(/\.opt-orb-body \{[\s\S]*?grid-template-areas:[\s\S]*?"note actions"/);
    // Status copy under the stage, never a row-sharing sibling stealing stage width.
    expect(pageCss).not.toMatch(/\.opt-live-panel \{\s*position: relative;\s*display: flex;\s*align-items: stretch;\s*gap: 12px;/);
  });

  it('fixes phone stacking: sticky switch scroll margin, compact result header, wider scroll safe stage', () => {
    // Sticky switch height is accounted for in scroll margins (no ~10px overlap).
    expect(pageCss).toContain('+ 58px)');
    expect(pageCss).toContain('scroll-margin-top');
    // Mobile result header titles no longer take a 320px vertical flex basis.
    const mobileBlock = pageCss.slice(pageCss.indexOf('@media (max-width: 680px)'));
    expect(mobileBlock).toContain('.opt-head-titles { flex: 0 1 auto; width: 100%;');
    // Stage phone layout stacks hub/lanes, 3x2 bay and Swap Bench with >=12px captions.
    expect(stageCss).toContain('"hub lanes"');
    expect(stageCss).toMatch(/@media \(max-width: 720px\) \{[\s\S]*?\.ols-bench-cap \{[\s\S]*?font-size: 12px;/);
    expect(stageCss).toMatch(/@media \(max-width: 720px\) \{[\s\S]*?\.ols-pan-text b \{[\s\S]*?font-size: 12px;/);
    // Times 2 larger sprites on phone (32-40px) and wide theatre sprites.
    expect(stageCss).toContain('.ols-tile-sprite,');
    expect(stageCss).toMatch(/@media \(max-width: 720px\) \{[\s\S]*?width: 32px; height: 32px;/);
    expect(stageCss).toMatch(/@container \(min-width: 900px\) \{[\s\S]*?width: 56px; height: 56px;/);
  });

  it('keeps phone text walls in check: trimmed placeholder, short fusion notes, clamped status copy', () => {
    expect(pageSrc).not.toContain('Set a goal, pool and moves above');
    expect(pageSrc).not.toContain('fusionPolicyDef?.hint');
    expect(pageSrc).toContain('FUSION_POLICY_NOTES');
    expect(pageCss).toMatch(/\.opt-progress-phase \{[\s\S]*?-webkit-line-clamp: 3;/);
  });
});

describe('Optimize duplicate action cleanup', () => {
  it('keeps exactly one Save & Compare action (header) for the selected candidate', () => {
    // Only the ResultHeader renders a Save & Compare button (Scale icon + label).
    const saveCompareButtons = resultSrc.match(/<Scale[^>]*\/>\s*Save &amp; Compare/g) ?? [];
    expect(saveCompareButtons).toHaveLength(1);
    expect(resultSrc).not.toContain('Save and compare candidate');
    expect(resultSrc).not.toContain('Save optimized copy &amp; open full Compare');
    expect(resultSrc).toContain('Save copy');
    // Alternatives rows keep pin / save-copy / export only.
    const altStart = resultSrc.indexOf('function AlternativesPanel');
    const altEnd = resultSrc.indexOf('/* Made-build comparison', altStart);
    const altBlock = resultSrc.slice(altStart, altEnd);
    expect(altBlock).not.toContain('onSaveAndCompare');
    expect(altBlock).not.toContain('Scale');
    // Made comparison points to the single header action instead of duplicating it.
    const madeStart = resultSrc.indexOf('function MadeCompareBlock');
    const madeEnd = resultSrc.indexOf('function BenchmarkDetails', madeStart);
    const madeBlock = resultSrc.slice(madeStart, madeEnd);
    expect(madeBlock).not.toContain('onSaveAndCompare');
    expect(madeBlock).not.toContain('btn-gold');
    expect(madeBlock).toContain('Save &amp; Compare');
  });

  it('trims duplicated result-header chips already shown in the config rail', () => {
    const headerStart = resultSrc.indexOf('function ResultHeader');
    const headerEnd = resultSrc.indexOf('function OutcomeDashboard', headerStart);
    const header = resultSrc.slice(headerStart, headerEnd);
    expect(header).not.toContain('Pool · {');
    expect(header).not.toContain('Fusion · {');
    expect(header).not.toContain('Gear · {');
    expect(header).not.toContain('Spec · {');
    expect(header).toContain('Hard RD');
    expect(header).toContain('Cost cap');
    expect(header).toContain('Stage ·');
    expect(header).toContain('Gear caps active');
  });
});
