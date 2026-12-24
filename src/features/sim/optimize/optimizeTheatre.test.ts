import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pageSrc = readFileSync(new URL('../OptimizePage.tsx', import.meta.url), 'utf8');
const pageCss = readFileSync(new URL('../optimize.css', import.meta.url), 'utf8');
const stageCss = readFileSync(new URL('./optimizeLiveStage.css', import.meta.url), 'utf8');
const stageSrc = readFileSync(new URL('./OptimizeLiveStage.tsx', import.meta.url), 'utf8');
const resultSrc = readFileSync(new URL('./OptimizeResultPanel.tsx', import.meta.url), 'utf8');
const jobsStripSrc = readFileSync(new URL('./OptimizeJobsStrip.tsx', import.meta.url), 'utf8');
const jobsStripCss = readFileSync(new URL('./jobsStrip.css', import.meta.url), 'utf8');
const pacingSrc = readFileSync(new URL('./theatrePacing.ts', import.meta.url), 'utf8');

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
    expect(pageCss).toMatch(/@media \(min-width: 721px\) \{[\s\S]*?\.opt-live-panel \.ols \{[\s\S]*?height: clamp\(280px, 34vh, 340px\);[\s\S]*?grid-template-rows: 20px 30px 20px minmax\(0, 1fr\) 18px;/);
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
    expect(stageCss).toMatch(/@container \(min-width: 900px\) \{[\s\S]*?width: 64px; height: 64px;/);
  });

  it('keeps phone text walls in check: trimmed placeholder, short fusion notes, clamped status copy', () => {
    expect(pageSrc).not.toContain('Set a goal, pool and moves above');
    expect(pageSrc).not.toContain('fusionPolicyDef?.hint');
    expect(pageSrc).toContain('FUSION_POLICY_NOTES');
    expect(pageCss).toMatch(/\.opt-progress-phase \{[\s\S]*?-webkit-line-clamp: 3;/);
  });

  it('fixes Advanced setup toggling inside the scroll rail', () => {
    // Details is an overflow-clipped flex child; without flex:none it shrank and its body stayed clipped.
    expect(pageCss).toContain('.opt-config-scroll > * { flex: 0 0 auto; }');
    expect(pageCss).toMatch(/\.optimize-page details\.opt-advanced\.obs-acc \{[\s\S]*?overflow: visible;/);
    expect(pageSrc).toContain('onToggle={onAdvancedToggle}');
    expect(pageSrc).toContain('openAdvancedSetup');
    expect(pageSrc).toContain('revealAdvancedSetup');
  });

  it('drives goal presets and pool multi-select from shared config helpers', () => {
    expect(pageSrc).toContain('presetUiDefs');
    expect(pageSrc).toContain('presets.map');
    expect(pageSrc).toContain('parseCandidatePoolMode');
    expect(pageSrc).toContain('encodeCandidatePoolMode');
    expect(pageSrc).toContain('candidateModeIncludesCustom(candidateMode)');
    expect(pageSrc).toContain('opt-pool-chip');
    expect(stageSrc).toContain('parseCandidatePoolMode');
    expect(stageSrc).toContain('encodeCandidatePoolMode');
    expect(stageSrc).toContain('poolLabelForSelection');
  });

  it('resolves loaded optimize snapshots with v4.2 sim defaults and migration semantics', () => {
    expect(pageSrc).toContain('resolveDefaultSimOptions');
    expect(pageSrc).toContain('isLegacyDefaultSimOptions');
    expect(pageSrc).toContain('loadResolvedOptimizeConfig');
    expect(pageSrc).toContain('resolveDefaultSimOptions(merged.sim, build, data)');
  });

  it('shows worst-case enemy survival (real v4.2 metrics) alongside expected values', () => {
    expect(resultSrc).toContain('worstSurvivabilityPct');
    expect(resultSrc).toContain('worstDeaths');
    expect(resultSrc).toContain('Worst-case run');
  });

  it('removes decorative connector lines/duplicate creature strips from the stage', () => {
    expect(stageSrc).not.toContain('ols-links');
    expect(stageSrc).not.toContain('ols-matrix');
    expect(stageSrc).not.toContain('ols-constellation');
    expect(stageSrc).not.toContain('MiniStrip');
    expect(stageSrc).not.toContain('ols-scan');
    expect(stageCss).not.toContain('.ols-links');
    expect(stageCss).not.toContain('.ols-matrix');
    expect(stageCss).not.toContain('.ols-mini');
    expect(stageCss).not.toContain('.ols-scan');
  });

  it('renders visual score anatomy charts in results and theatre pacing controls', () => {
    expect(resultSrc).toContain('ScoreAnatomy');
    expect(pageSrc).toContain('useTheatrePacing');
    expect(pageSrc).toContain('onSkip={pacing.skip}');
    expect(stageSrc).toContain('Stage playback speed');
    expect(stageSrc).toContain('Skip stage playback to latest results');
  });

  it('portals job toasts into an in-flow Optimize slot so they never cover results', () => {
    expect(jobsStripSrc).toContain('createPortal');
    expect(jobsStripSrc).toContain('OPTIMIZE_JOB_TOAST_SLOT_ID');
    expect(jobsStripSrc).toContain('is-inline');
    expect(pageSrc).toContain('OPTIMIZE_JOB_TOAST_SLOT_ID');
    expect(pageSrc).toContain('opt-job-toast-slot');
    expect(jobsStripCss).toContain('.opt-job-toast.is-inline');
    expect(jobsStripCss).toMatch(/\.opt-job-toast\.is-inline \{[\s\S]*?position: static;/);
  });

  it('never presents a premature variant Done from a still-active job', () => {
    expect(pacingSrc).toContain('isPrematureDoneProgress(progress, live)');
    expect(pacingSrc).toContain("phase: 'Merging variant results'");
    expect(pageSrc).toContain("progressPhase = running && rawProgressPhase.trim() === 'Done'");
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
