import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pageSrc = readFileSync(new URL('../OptimizePage.tsx', import.meta.url), 'utf8');
const pageCss = readFileSync(new URL('../optimize.css', import.meta.url), 'utf8');
const stageCss = readFileSync(new URL('./optimizeLiveStage.css', import.meta.url), 'utf8');
const stageSrc = readFileSync(new URL('./OptimizeLiveStage.tsx', import.meta.url), 'utf8');
const resultSrc = readFileSync(new URL('./OptimizeResultPanel.tsx', import.meta.url), 'utf8');
const resultChartsSrc = readFileSync(new URL('./OptimizeResultCharts.tsx', import.meta.url), 'utf8');
const jobsSource = readFileSync(new URL('./OptimizeJobsStrip.tsx', import.meta.url), 'utf8');
const jobsCss = readFileSync(new URL('./jobsStrip.css', import.meta.url), 'utf8');
const jobsProvider = readFileSync(new URL('../../../lib/optimizeJobs.tsx', import.meta.url), 'utf8');
const appSrc = readFileSync(new URL('../../../App.tsx', import.meta.url), 'utf8');
const shellCss = readFileSync(new URL('../../../styles/shell.css', import.meta.url), 'utf8');

describe('Optimize rail + showcase/results layout contract (v4.2.1)', () => {
  it('puts the compact run bar, live showcase and results inside the right main column beside the config rail', () => {
    const layout = pageSrc.indexOf('<div className="opt-layout">');
    const config = pageSrc.indexOf('<aside className="opt-config"');
    const main = pageSrc.indexOf('<div className="opt-main">');
    const runbar = pageSrc.indexOf('className="opt-runbar"');
    const stage = pageSrc.indexOf('className="opt-stage-slot"');
    const results = pageSrc.indexOf('<main className="opt-results"');
    expect(layout).toBeGreaterThan(-1);
    expect(config).toBeGreaterThan(layout);
    expect(main).toBeGreaterThan(config);
    // Run bar, stage and results all live inside .opt-main (after the aside).
    expect(runbar).toBeGreaterThan(main);
    expect(stage).toBeGreaterThan(runbar);
    expect(results).toBeGreaterThan(runbar);
    expect(pageSrc.indexOf('</aside>')).toBeLessThan(main);
    expect(pageSrc.indexOf('</aside>')).toBeLessThan(runbar);
    // Results column does not own a second stage; showcase sits above it in the main column.
    expect(stage).toBeLessThan(results);
    const resultsBlock = pageSrc.slice(results, pageSrc.indexOf('</main>', results));
    expect(resultsBlock).not.toContain('opt-live-panel');
    expect(resultsBlock).not.toContain('OptimizeLiveStage');
    // Toast slot is reserved in-flow above the stage/results, inside the main column.
    const toastSlot = pageSrc.indexOf('opt-job-toast-slot', runbar);
    expect(toastSlot).toBeGreaterThan(runbar);
    expect(toastSlot).toBeLessThan(stage);
    expect(toastSlot).toBeLessThan(results);
  });

  it('shows the live showcase only while a job is active and never renders replay strips or Done-stage replays', () => {
    expect(pageSrc).toContain('const showLivePanel = activeJobVisible && liveStageRequest != null;');
    expect(pageSrc).toContain('{showLivePanel && (');
    expect(pageSrc).toContain('phase={progressPhase}');
    // The stage only receives the active job request; accepted output lives in the real results panel.
    expect(pageSrc).toContain('const liveStageRequest = activeJobForBuild?.request ?? null;');
    expect(pageSrc).not.toContain('liveStageResult');
    expect(pageSrc).not.toContain('opt-replay-strip');
    expect(pageSrc).not.toContain('Replay stage');
    expect(pageSrc).not.toContain('Hide stage');
    expect(pageSrc).not.toContain('doneStageOpen');
    expect(pageSrc).not.toContain('setStageOpen');
    expect(pageSrc).not.toContain('opt-orb-panel opt-live-panel is-done-stage');
    // No playback/pacing/speed hooks or controls remain on the page.
    expect(pageSrc).not.toContain('useTheatrePacing');
    expect(pageSrc).not.toContain('theatrePacing');
    expect(pageSrc).not.toContain('loadTheatreSpeed');
    expect(pageSrc).not.toContain('onSpeedChange');
    expect(pageSrc).not.toContain('onSkip');
    expect(pageSrc).not.toContain('onPauseChange');
    expect(pageSrc).not.toContain('Skip to results');
    expect(pageSrc).not.toContain('Pacing');
    expect(pageSrc).not.toContain('Stage playback');
  });

  it('styles a sticky left config rail and right main column on desktop, stacked order on mobile', () => {
    expect(pageCss).toMatch(/\.optimize-page \.opt-layout \{[\s\S]*?grid-template-columns: 272px minmax\(0, 1fr\);/);
    expect(pageCss).toMatch(/\.opt-main \{[\s\S]*?grid-column: 2;[\s\S]*?display: flex;[\s\S]*?flex-direction: column;/);
    expect(pageCss).toMatch(/\.opt-config \{[\s\S]*?position: sticky;[\s\S]*?grid-column: 1;/);
    expect(pageCss).toContain('.opt-config-scroll > * { flex: 0 0 auto; }');
    // Mobile: main wrapper dissolves so rail/results switch keeps its established order.
    expect(pageCss).toMatch(/@media \(max-width: 680px\) \{[\s\S]*?\.opt-main \{ display: contents; \}/);
    expect(pageCss).toMatch(/\.opt-runbar \{ order: 0; width: 100%; \}/);
    expect(pageCss).toMatch(/\.opt-job-toast-slot \{ order: 1; width: 100%; \}/);
    expect(pageCss).toMatch(/\.opt-mobile-switch \{ order: 2; width: 100%; \}/);
    expect(pageCss).toMatch(/\.opt-config \{ order: 3;/);
    expect(pageCss).toMatch(/\.opt-stage-slot \{ order: 4; width: 100%; \}/);
    expect(pageCss).toMatch(/\.opt-results \{ order: 5; width: 100%; padding-bottom: 4px; \}/);
    // Sticky switch (~48px tall + 8px gap) sits above scroll targets so it never overlaps them.
    expect(pageCss).toContain('+ 58px)');
    expect(pageCss).toContain('scroll-margin-top');
    expect(pageCss).not.toContain('.opt-replay-strip');
    expect(pageCss).not.toContain('.opt-replay-stage-btn');
  });

  it('ships desktop stage clamp sizing inside the right main column', () => {
    expect(pageCss).toMatch(/@media \(min-width: 721px\) \{[\s\S]*?\.opt-live-panel \.ols \{[\s\S]*?height: clamp\(280px, 34vh, 340px\);[\s\S]*?grid-template-rows: 20px 30px 20px minmax\(0, 1fr\) 18px;/);
    expect(pageCss).toMatch(/\.opt-orb-body \{[\s\S]*?grid-template-areas:[\s\S]*?"note actions"/);
    expect(pageCss).not.toMatch(/\.opt-live-panel \{\s*position: relative;\s*display: flex;\s*align-items: stretch;\s*gap: 12px;/);
  });

  it('keeps phone stacking and readable stage sizing', () => {
    const mobileBlock = pageCss.slice(pageCss.indexOf('@media (max-width: 680px)'));
    expect(mobileBlock).toContain('.opt-head-titles { flex: 0 1 auto; width: 100%;');
    expect(stageCss).toContain('"hub lanes"');
    expect(stageCss).toMatch(/@media \(max-width: 720px\) \{[\s\S]*?\.ols-bench-cap \{[\s\S]*?font-size: 12px;/);
    expect(stageCss).toMatch(/@media \(max-width: 720px\) \{[\s\S]*?\.ols-pan-text b \{[\s\S]*?font-size: 12px;/);
    expect(stageCss).toContain('.ols-tile-sprite { width: 32px; height: 32px; top: 40%; }');
    expect(stageCss).toMatch(/@container \(min-width: 1180px\) \{[\s\S]*?\.ols-tile-sprite \{ width: 64px; height: 64px; top: 42%; \}/);
  });

  it('trims verbose page copy while keeping short guidance', () => {
    expect(pageSrc).not.toContain('Set a goal, pool and moves above');
    expect(pageSrc).not.toContain('fusionPolicyDef?.hint');
    expect(pageSrc).toContain('FUSION_POLICY_NOTES');
    expect(pageSrc).not.toContain('Presets set scoring weights and may enable cost');
    expect(pageSrc).not.toContain('Hard RD removes creatures unlocking above it');
    expect(pageSrc).toContain('Hard RD filters unlocks; cost cap limits estimated build cost.');
    expect(pageSrc).not.toContain('Saved with this build only');
    expect(pageSrc).not.toContain('Scores the Training Dummy + real enemy-attack dual benchmarks; the original build stays untouched until you save a copy.');
    expect(pageSrc).toContain('Ranks legal changes on Training Dummy and enemy attack; the original build stays untouched.');
    expect(pageCss).toMatch(/\.opt-progress-phase \{[\s\S]*?-webkit-line-clamp: 3;/);
    expect(resultSrc).toContain('Scaled per metric.');
    expect(resultSrc).toContain('Pareto</span> = not dominated on any modeled metric.');
    expect(resultSrc).not.toContain('Same snapshot dummy + enemy benchmarks; optimizer weights are not applied to made builds. Deltas are the made build relative to the optimized copy.');
    expect(resultSrc).not.toContain('Save &amp; Compare</strong> at the top of Results saves optimized');
    expect(resultChartsSrc).toContain('Real dual-benchmark scores; coverage is never scored.');
  });

  it('fixes Advanced setup toggling inside the scroll rail', () => {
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

  it('keeps decorative cleanup: no connector lines/duplicate creature strips on the stage', () => {
    expect(stageSrc).not.toContain('ols-links');
    expect(stageSrc).not.toContain('ols-matrix');
    expect(stageSrc).not.toContain('ols-constellation');
    expect(stageSrc).not.toContain('MiniStrip');
    expect(stageSrc).not.toContain('ols-scan');
    expect(stageSrc).not.toContain('ols-tile-incoming');
    expect(stageCss).not.toContain('.ols-links');
    expect(stageCss).not.toContain('.ols-matrix');
    expect(stageCss).not.toContain('.ols-mini');
    expect(stageCss).not.toContain('.ols-scan');
    expect(stageCss).not.toContain('.ols-tile-incoming');
  });

  it('renders visual score anatomy charts in results and has no stage playback controls', () => {
    expect(resultSrc).toContain('ScoreAnatomy');
    expect(stageSrc).toContain('ols-hub');
    expect(stageSrc).not.toContain('ols-controls');
    expect(stageSrc).not.toContain('Stage playback speed');
    expect(stageSrc).not.toContain('Skip stage playback to latest results');
    expect(stageCss).not.toContain('.ols-controls');
    expect(stageCss).not.toContain('--ols-pace');
    expect(stageCss).not.toContain('--ols-speed');
  });

  it('removes demo datasets, fixture probes and synthetic candidate cycling from the stage', () => {
    for (const banned of ['DEMO_', 'demoFrameAt', 'fixtureProbeSlot', 'FIXTURE_', 'workingParty', 'uniquePartyCreatures', 'buildDerivedPool', 'candidates[(i + 1)']) {
      expect(stageSrc, `stage still contains ${banned}`).not.toContain(banned);
    }
    // Accepted state comes only from the real result on Done.
    expect(stageSrc).toContain("const result = isDone ? (args.resultProp ?? null) : null;");
    expect(stageSrc).toContain('deriveAccepted(result, args.dataIdx)');
    // Jobs provider no longer renders the old fixed bottom strip or body padding classes.
    expect(jobsProvider).not.toContain('<OptimizeJobsStrip');
    expect(jobsProvider).not.toContain('has-opt-jobstrip');
    expect(jobsProvider).toContain('toast,');
  });

  it('portals no toasts: Optimize renders the job toast in its reserved in-flow slot, other routes get a fixed toast', () => {
    expect(jobsSource).not.toContain('createPortal');
    expect(jobsSource).not.toContain('createRoot');
    expect(pageSrc).toContain('OPTIMIZE_JOB_TOAST_SLOT_ID');
    expect(pageSrc).toContain('opt-job-toast-slot');
    expect(pageSrc).toContain('<OptimizeJobToast />');
    expect(jobsSource).toContain('is-inline');
    expect(jobsSource).toContain('is-fixed');
    expect(jobsCss).toContain('.opt-job-toast.is-inline');
    expect(jobsCss).toMatch(/\.opt-job-toast\.is-inline \{[\s\S]*?position: static;/);
    expect(jobsCss).toContain('.opt-job-toast.is-fixed');
    expect(jobsCss).not.toContain('.opt-jobstrip');
    expect(jobsCss).not.toContain('body.has-opt-jobstrip');
    expect(shellCss).not.toContain('has-opt-jobstrip');
    expect(shellCss).not.toContain('--shell-z-jobstrip');
  });

  it('moves background jobs into the global top bar with a popover/sheet and touch targets', () => {
    expect(appSrc).toContain("import { TopbarJobs } from './features/sim/optimize/OptimizeJobsStrip'");
    const toolsStart = appSrc.indexOf('<div className="topbar-tools">');
    const toolsEnd = appSrc.indexOf('</div>\n        </div>\n      </div>', toolsStart);
    const tools = appSrc.slice(toolsStart, toolsEnd);
    expect(tools).toContain('<TopbarJobs />');
    expect(tools.indexOf('<TopbarJobs />')).toBeGreaterThan(tools.indexOf('topbar-compare'));
    expect(tools.indexOf('<TopbarJobs />')).toBeLessThan(tools.indexOf('cmdk-trigger'));
    expect(jobsSource).toContain('topbar-jobs-trigger');
    expect(jobsSource).toContain('opt-jobs-pop');
    expect(jobsSource).toContain('aria-haspopup="dialog"');
    expect(jobsCss).toContain('.topbar-jobs-trigger');
    expect(jobsCss).toContain('.opt-jobs-pop');
    expect(jobsCss).toContain('@media (max-width: 720px)');
    expect(jobsCss).toMatch(/\.opt-jobs-pop \{[\s\S]*?bottom: 0;/);
    expect(jobsCss).toContain('min-height: 40px');
    expect(jobsCss).toContain('width: 40px');
    expect(jobsCss).toContain('width: 28px');
    expect(jobsCss).toContain('.opt-jobs-pop.has-mobile-nav');
  });

  it('never presents a premature variant Done from a still-active job (job UI + live stage)', () => {
    expect(jobsSource).toContain("phase === 'Done' ? 'Merging variant results' : phase");
    expect(pageSrc).toContain("progressPhase = running && rawProgressPhase.trim() === 'Done' ? 'Merging variant results' : rawProgressPhase");
    expect(pageSrc).toContain('role="progressbar"');
    expect(pageSrc).toContain('aria-valuenow={pct}');
  });
});

describe('Optimize duplicate action cleanup', () => {
  it('keeps exactly one Save & Compare action (header) for the selected candidate', () => {
    const saveCompareButtons = resultSrc.match(/<Scale[^>]*\/>\s*Save &amp; Compare/g) ?? [];
    expect(saveCompareButtons).toHaveLength(1);
    expect(resultSrc).not.toContain('Save and compare candidate');
    expect(resultSrc).not.toContain('Save optimized copy &amp; open full Compare');
    expect(resultSrc).toContain('Save copy');
    const altStart = resultSrc.indexOf('function AlternativesPanel');
    const altEnd = resultSrc.indexOf('/* Made-build comparison', altStart);
    const altBlock = resultSrc.slice(altStart, altEnd);
    expect(altBlock).not.toContain('onSaveAndCompare');
    expect(altBlock).not.toContain('Scale');
    const madeStart = resultSrc.indexOf('function MadeCompareBlock');
    const madeEnd = resultSrc.indexOf('function BenchmarkDetails', madeStart);
    const madeBlock = resultSrc.slice(madeStart, madeEnd);
    expect(madeBlock).not.toContain('onSaveAndCompare');
    expect(madeBlock).not.toContain('btn-gold');
    expect(madeBlock).not.toContain('Save &amp; Compare</strong> at the top');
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
