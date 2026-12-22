/** Part 3 — Numbers & Replay, Compare builds, Optimize in the background. */

const cap = async (ctx, html, sec) => { await ctx.caption(html); await ctx.wait(sec); };

async function openNumbers(ctx, route = '/build/demo_hk_end/numbers', settle = 1300) {
  await ctx.reset(route, 900);
  await ctx.page.waitForSelector('.numbers-page', { timeout: 8000 });
  await ctx.page.waitForTimeout(settle);
}

async function openCompare(ctx) {
  await ctx.reset('/compare', 900);
  await ctx.page.waitForSelector('.compare-arena-board', { timeout: 8000 });
  await ctx.page.waitForTimeout(1900);
}

async function openOptimize(ctx, route = '/build/demo_hk_mid/optimize') {
  await ctx.reset(route, 900);
  await ctx.page.waitForSelector('.opt-runbar', { timeout: 8000 });
  await ctx.page.waitForTimeout(500);
}

async function selectThemePool(ctx, label = 'Frozen') {
  await ctx.page.locator('.opt-pool-card').click();
  await ctx.page.waitForSelector('.cnp-modal', { timeout: 6000 });
  await ctx.page.waitForTimeout(320);
  await ctx.page.locator('input[aria-label="Search creature pools"]').fill(label.toLowerCase());
  await ctx.page.waitForTimeout(420);
  await ctx.page.locator('.cnp-row').filter({ hasText: label }).first().click();
  await ctx.page.waitForTimeout(320);
  await ctx.page.locator('.cnp-modal button:has-text("Done")').click();
  await ctx.page.waitForTimeout(480);
}

async function runOptimizerAndWait(ctx) {
  await ctx.page.locator('.opt-runbar-action .opt-run-btn').filter({ hasText: /Run optimizer/i }).first().click();
  await ctx.page.waitForTimeout(450);
  await ctx.page.waitForFunction(() => {
    const action = document.querySelector('.opt-runbar-action');
    return !!action && !/Cancel/i.test(action.innerText) && !!document.querySelector('.opt-result-head');
  }, null, { timeout: 150000 });
  await ctx.page.waitForTimeout(600);
}

export const PART3 = {
  /* ----------------------------- Numbers ----------------------------- */

  'c6-overview': {
    topic: 'Numbers',
    async run(ctx) {
      await openNumbers(ctx);
      ctx.markIn();
      await cap(ctx, 'Numbers opens on an <em>auto-picked</em> scenario — every number is labelled modeled.', 0.8);
      await ctx.callout('.numbers-context', 'Auto-picked scenario · source tags · Why this scenario?');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.click('.numbers-why summary', { steps: 10, after: 420 });
      await ctx.callout('.numbers-why[open]', 'Why this scenario? — reasons and caveats');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.click('.numbers-why summary', { steps: 6, after: 220 });
      await ctx.caption('Hero tiles headline the fight: damage, turns, survivability, consistency, triggers and speed.');
      await ctx.wait(0.45);
      await ctx.point('.numbers-hero-tile >> nth=0', { steps: 12, pauseMs: 100 });
      await ctx.point('.numbers-hero-tile >> nth=2', { steps: 12, pauseMs: 100 });
      await ctx.callout('.numbers-hero', 'Damage · turns · survivability · consistency · triggers · speed');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.caption('The battle timeline draws HP curves, actions, statuses and deaths — click any event.');
      await ctx.wait(0.35);
      await ctx.scrollToSel('.numbers-timeline-panel', 'center', 650);
      await ctx.callout('.numbers-timeline-panel', 'Battle timeline · Simulated badge · Approx markers');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.caption('Tabs stay one click away: Breakdown, Replay, Log, Advisor and Coverage.');
      await ctx.wait(0.3);
      await ctx.scrollToSel('.numbers-tabsbar', 'center', 600);
      await ctx.point('.numbers-tabsbar .obs-tab:has-text("Coverage")', { steps: 12, pauseMs: 90 });
      await ctx.point('.numbers-tabsbar .obs-tab:has-text("Breakdown")', { steps: 10, pauseMs: 90 });
      await ctx.wait(0.7);
    },
  },

  'c6-scenario': {
    topic: 'Numbers',
    async run(ctx) {
      await openNumbers(ctx);
      ctx.markIn();
      await ctx.caption('Open the Scenario library — 708 fights across realms, story, Nether, gates and masters.');
      await ctx.wait(0.45);
      await ctx.click('.numbers-context-trigger', { steps: 12, after: 520 });
      await ctx.page.waitForSelector('.scn-modal', { timeout: 6000 });
      await ctx.page.waitForTimeout(350);
      await ctx.click('.scn-tab:has-text("Scenario library")', { steps: 10, after: 420 });
      await ctx.click('.scn-modal .chip:has-text("Gate of the Gods")', { steps: 12, after: 520 });
      await ctx.callout('.scn-modal', '708 scenarios · category chips · search');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Pick a scenario, Apply, and Numbers recomputes instantly.');
      await ctx.wait(0.35);
      await ctx.point('.scn-card-select >> nth=0', { steps: 10, pauseMs: 100 });
      await ctx.click('.scn-card-select >> nth=0', { steps: 8, after: 360 });
      await ctx.click('.scn-modal button:has-text("Apply scenario")', { steps: 12, after: 1400 });
      await ctx.callout('.numbers-context', 'Gate scenario applied');
      await ctx.wait(0.95);
      await ctx.clearCallout();
      await ctx.caption('Coverage separates exact, approximate and unmodeled clauses for the new fight.');
      await ctx.wait(0.3);
      await ctx.scrollToSel('.numbers-tabsbar', 'center', 600);
      await ctx.click('.numbers-tabsbar .obs-tab:has-text("Coverage")', { steps: 12, after: 480 });
      await ctx.scrollToSel('.numbers-tab-panel', 'start', 600);
      await ctx.callout('.numbers-cov-tiers', 'Exact · Approx · Unmodeled');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.point('.numbers-cov-tiers', { steps: 10, pauseMs: 90 }).catch(() => {});
      await ctx.wait(0.4);
    },
  },

  'c6-replay': {
    topic: 'Numbers',
    async run(ctx) {
      await openNumbers(ctx);
      ctx.markIn();
      await ctx.caption('Click any event dot — Replay opens at that beat with the Simulated badge.');
      await ctx.wait(0.45);
      await ctx.click('button.numbers-tl-dot.is-damage >> nth=0', { steps: 10, after: 250 });
      await ctx.page.waitForTimeout(650);
      await ctx.scrollToSel('.numbers-tab-panel .replay-panel', 'start', 750);
      await ctx.callout('.numbers-replay-tab .replay-head', 'Replay opens at the clicked event · Simulated');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Choose speed, press Play and watch the stage animate.');
      await ctx.wait(0.35);
      await ctx.point('.replay-panel .replay-speed-btn:has-text("2×")', { steps: 10, pauseMs: 90 });
      await ctx.click('.replay-panel .replay-speed-btn:has-text("2×")', { steps: 6, after: 220 });
      await ctx.click('.replay-panel .replay-big-play', { steps: 8, after: 80 });
      await ctx.wait(1.7);
      await ctx.callout('.replay-panel .replay-stage', 'Stage · HP bars · turn and event controls');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Scrub events and turns, switch Expected / Best / Worst, then jump back to Breakdown.');
      await ctx.wait(0.35);
      await ctx.point('.replay-panel .replay-rng-btn:has-text("Best")', { steps: 10, pauseMs: 90 });
      await ctx.click('.replay-panel .replay-rng-btn:has-text("Best")', { steps: 6, after: 300 }).catch(() => {});
      await ctx.point('.replay-panel .replay-tl-band >> nth=0', { steps: 10, pauseMs: 90 }).catch(() => {});
      await ctx.wait(0.8);
    },
  },

  'c6-settings': {
    topic: 'Numbers',
    async run(ctx) {
      await openNumbers(ctx);
      ctx.markIn();
      await ctx.caption('Simulation settings tune level, Realm Depth, turns, gear and baselines.');
      await ctx.wait(0.4);
      await ctx.click('.numbers-settings-trigger', { steps: 14, after: 520 });
      await ctx.page.waitForSelector('.numbers-drawer', { timeout: 5000 });
      await ctx.page.waitForTimeout(380);
      await ctx.callout('.numbers-drawer', 'Level · enemy override · Realm Depth · turns · gear');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Change turns from 5 to 10 and the model recomputes instantly.');
      await ctx.wait(0.35);
      const turns = ctx.page.locator('.numbers-drawer input[aria-label="Turns"]');
      await turns.click({ steps: 1 }).catch(() => {});
      await turns.fill('10');
      await turns.press('Tab');
      await ctx.wait(0.75);
      await ctx.click('.numbers-drawer-close', { steps: 10, after: 380 });
      await ctx.callout('.numbers-context', 'Now 10 turns — updated');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('Settings persist locally for Numbers, Optimize and Compare.');
      await ctx.wait(0.55);
      await ctx.point('.numbers-hero-tile >> nth=0', { steps: 10, pauseMs: 100 });
      await ctx.wait(0.4);
    },
  },

  /* ----------------------------- Compare ----------------------------- */

  'c8-auto': {
    topic: 'Compare',
    async run(ctx) {
      await openCompare(ctx);
      ctx.markIn();
      await ctx.caption('Open Compare and the arena fills itself — three contenders at a time.');
      await ctx.wait(0.65);
      await ctx.callout('.compare-tray', 'Auto-filled from Saved builds · 3/3');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Smart scenarios are auto-picked: dummy, enemy attack and a realm pack.');
      await ctx.wait(0.4);
      await ctx.callout('.compare-scenario-tabs', 'AUTO scenarios · why each was chosen');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.click('.compare-scenario-tab >> nth=1', { steps: 12, after: 560 });
      await ctx.page.waitForTimeout(500);
      await ctx.caption('Edit scenarios opens the arena setup drawer with base settings.');
      await ctx.wait(0.35);
      await ctx.click('button[aria-label="Edit scenarios and base settings"]', { steps: 12, after: 520 });
      await ctx.page.waitForSelector('.compare-drawer', { timeout: 5000 });
      await ctx.page.waitForTimeout(350);
      await ctx.callout('.compare-drawer', 'Arena setup · scenario set · base settings');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.35);
      await ctx.caption('Share builds a link carrying picks, settings and the scenario set.');
      await ctx.wait(0.35);
      await ctx.click('button[aria-label="Share comparison"]', { steps: 12, after: 480 });
      await ctx.page.waitForSelector('.compare-share-modal', { timeout: 5000 });
      await ctx.page.waitForTimeout(350);
      await ctx.click('input[aria-label="Include saved builds as share codes"]', { steps: 8, after: 420 });
      await ctx.callout('.compare-share-field', 'Share link · picks + settings + scenario set');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.click('.modal-card button[aria-label="Close dialog"]', { steps: 10, after: 380 });
      await ctx.wait(0.3);
    },
  },

  'c8-matrix': {
    topic: 'Compare',
    async run(ctx) {
      await openCompare(ctx);
      ctx.markIn();
      await ctx.caption('Every scenario gets an arena verdict: leader, margin, caveats and Why cards.');
      await ctx.wait(0.5);
      await ctx.scrollToSel('.compare-verdict-panel', 'center', 720);
      await ctx.callout('.compare-verdict-panel', 'Arena verdict · leader · Why cards');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Raw numbers flips exact values; vs start compares against the first build.');
      await ctx.wait(0.35);
      await ctx.scrollToSel('.compare-arena-tools', 'center', 680);
      await ctx.click('.compare-raw-toggle', { steps: 12, after: 450 });
      await ctx.callout('.compare-arena-tools', 'Raw numbers · vs start · fairness quick links');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Why cards spell out the verdict, profiles, Pareto front and caveats.');
      await ctx.wait(0.35);
      await ctx.scrollToSel('.compare-why-grid', 'center', 680);
      await ctx.point('.compare-why-card >> nth=0', { steps: 12, pauseMs: 100 });
      await ctx.callout('.compare-why-grid', 'Why cards: verdict · profiles · Pareto · caveats');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('The at-a-glance matrix lines up every build against every scenario.');
      await ctx.wait(0.3);
      await ctx.scrollToSel('.compare-overview-matrix-acc', 'center', 680);
      await ctx.click('.compare-overview-matrix-acc .obs-acc-head', { steps: 12, after: 550 });
      await ctx.page.waitForTimeout(600);
      await ctx.callout('.compare-overview-matrix-acc', 'At a glance matrix · every build × every scenario');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Build details opens full numbers and coverage; Replay runs a fresh battle.');
      await ctx.wait(0.35);
      await ctx.scrollToSel('.compare-details-btn >> nth=0', 'center', 650);
      await ctx.click('.compare-details-btn >> nth=0', { steps: 12, after: 520 });
      await ctx.page.waitForSelector('.compare-drawer', { timeout: 5000 });
      await ctx.page.waitForTimeout(380);
      await ctx.callout('.compare-drawer', 'Contender details · full numbers + modeled coverage');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.4);
      await ctx.scrollToSel('.compare-arena-col >> nth=0', 'center', 650).catch(() => {});
      await ctx.click('.compare-replay-btn >> nth=0', { steps: 12, after: 300 });
      await ctx.page.waitForSelector('.replay-modal', { timeout: 15000 });
      await ctx.page.waitForTimeout(700);
      await ctx.callout('.replay-modal', 'Battle replay · Expected / Best / Worst');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.click('.replay-modal .replay-big-play', { steps: 8, after: 80 }).catch(() => {});
      await ctx.wait(1.2);
      await ctx.point('.replay-modal .replay-stage', { steps: 10, pauseMs: 90 }).catch(() => {});
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.3);
    },
  },

  /* ----------------------------- Optimizer ----------------------------- */

  'c7-setup': {
    topic: 'Optimizer',
    async run(ctx) {
      await openOptimize(ctx);
      ctx.markIn();
      await ctx.caption('Optimize searches better fusions, order, gems and gear — no scenario picker or effort slider.');
      await ctx.wait(0.65);
      await ctx.callout('.opt-runbar', 'Pool · locks · rules · spec lock · Run optimizer');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Scoring presets set the goal; custom weights stay underneath.');
      await ctx.wait(0.4);
      await ctx.point('.opt-preset-row button:has-text("Max damage")', { steps: 12, pauseMs: 110 });
      await ctx.point('.opt-preset-row button:has-text("Balanced")', { steps: 10, pauseMs: 100 });
      await ctx.callout('.opt-scoring-section', 'Goal presets + custom weights');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('What may change toggles whole move groups.');
      await ctx.wait(0.35);
      await ctx.scrollToSel('.opt-moves-section', 'center', 550);
      await ctx.point('.opt-moves-section label >> nth=1', { steps: 12, pauseMs: 100 });
      await ctx.callout('.opt-moves-section', 'What may change — toggle any group');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Pool · locks · rules scopes the search — pick a focused theme like <em>Frozen</em>.');
      await ctx.wait(0.35);
      await ctx.top(420);
      await ctx.click('.opt-pool-card', { steps: 12, after: 480 });
      await ctx.page.waitForSelector('.cnp-modal', { timeout: 6000 });
      await ctx.page.waitForTimeout(350);
      await ctx.click('input[aria-label="Search creature pools"]', { steps: 10, after: 180 });
      await ctx.typeInto('input[aria-label="Search creature pools"]', 'frozen', { delay: 42, after: 420 });
      await ctx.point('.cnp-row:has-text("Frozen") >> nth=0', { steps: 12, pauseMs: 100 });
      await ctx.callout('.cnp-row:has-text("Frozen") >> nth=0', 'Frozen theme · 15 eligible');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.click('.cnp-row:has-text("Frozen") >> nth=0', { steps: 10, after: 400 });
      await ctx.click('.cnp-tabs .scn-tab:has-text("Locks & gear")', { steps: 12, after: 420 });
      await ctx.callout('.cnp-tabs', 'Pool · Required & banned · Locks & gear');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.click('.cnp-tabs .scn-tab:has-text("Pool")', { steps: 8, after: 260 });
      await ctx.click('.cnp-modal button:has-text("Done")', { steps: 10, after: 480 });
      await ctx.callout('.opt-pool-card', 'Frozen theme · 15 eligible');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.point('.opt-runbar-action .opt-run-btn', { steps: 12, pauseMs: 100 });
      await ctx.wait(0.4);
    },
  },

  'c7-run': {
    topic: 'Optimizer',
    async run(ctx) {
      await openOptimize(ctx);
      await selectThemePool(ctx, 'Frozen');
      ctx.markIn();
      await ctx.lift(true);
      await ctx.caption('Run optimizer searches candidates in a background worker.');
      await ctx.wait(0.4);
      await ctx.click('.opt-runbar-action .opt-run-btn', { steps: 10, after: 500 });
      await ctx.page.waitForSelector('.opt-orb-panel', { timeout: 8000 });
      await ctx.callout('.opt-orb-panel', 'Scrying orb · rifts pulse while searching');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('The bottom job strip follows you across routes with progress and Cancel.');
      await ctx.wait(0.35);
      await ctx.point('.opt-jobstrip', { steps: 10, pauseMs: 90 });
      await ctx.wait(1.0);
      await ctx.caption('Browse Home while it runs — completion still reaches you.');
      await ctx.wait(0.3);
      await ctx.goto('/', '.home-head', 350);
      await ctx.wait(0.35);
      await ctx.point('.opt-jobstrip', { steps: 10, pauseMs: 90 });
      await ctx.wait(0.55);
      await ctx.page.waitForFunction(() => !!document.querySelector('.opt-job-toast'), null, { timeout: 150000 });
      await ctx.page.waitForTimeout(280);
      await ctx.caption('Done: Open results from the toast, or use the strip’s Results ready.');
      await ctx.wait(0.25);
      await ctx.callout('.opt-job-toast', 'Completion toast · Open results');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.wait(0.3);
      await ctx.click('.opt-job-toast-open', { steps: 12, after: 500 });
      await ctx.page.waitForSelector('.opt-result-head', { timeout: 8000 });
      await ctx.page.waitForTimeout(650);
      await ctx.callout('.opt-result-head', 'Results ready · benchmark tiles, party, changes and alternatives');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.wait(0.4);
      await ctx.lift(false);
    },
  },

  'c7-results': {
    topic: 'Optimizer',
    async run(ctx) {
      await openOptimize(ctx);
      await selectThemePool(ctx, 'Frozen');
      await runOptimizerAndWait(ctx);
      await ctx.page.evaluate(() => window.scrollTo(0, 0));
      await ctx.page.waitForTimeout(250);
      ctx.markIn();
      await ctx.caption('Results compare the best candidate with your build on both benchmarks.');
      await ctx.wait(0.5);
      await ctx.callout('.opt-bench-grid', 'Training Dummy damage + Enemy attack survivability');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Benchmark tiles carry expected value, speed and consistency — Replay sim runs a battle.');
      await ctx.wait(0.35);
      await ctx.point('.opt-bench-tile .opt-replay-btn >> nth=0', { steps: 12, pauseMs: 110 });
      await ctx.callout('.opt-bench-tile >> nth=0', 'Replay sim · expected dummy benchmark');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.point('.opt-bench-tile >> nth=1', { steps: 12, pauseMs: 100 });
      await ctx.caption('The resulting party shows all six slots with fused traits, artifacts and gems.');
      await ctx.wait(0.35);
      await ctx.scrollToSel('.opt-party-grid', 'center', 650);
      await ctx.callout('.opt-party-grid', 'Resulting party · slots, fusions, gear');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Top changes list what moved; alternatives switch between ranked candidates.');
      await ctx.wait(0.3);
      await ctx.scrollToText('Top changes', 'center', 620);
      await ctx.callout('.opt-changes-panel', 'Top changes vs your build');
      await ctx.wait(0.95);
      await ctx.clearCallout();
      await ctx.scrollToText('Alternatives', 'center', 620);
      await ctx.point('.opt-alt-select >> nth=0', { steps: 12, pauseMs: 110 });
      await ctx.callout('.opt-alt-select >> nth=0', 'Alternatives — pick a rank to inspect');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.scrollBy(150, 450);
      await ctx.wait(0.4);
    },
  },

  'c7-save': {
    topic: 'Optimizer',
    async run(ctx) {
      await openOptimize(ctx);
      await selectThemePool(ctx, 'Frozen');
      await runOptimizerAndWait(ctx);
      await ctx.page.evaluate(() => window.scrollTo(0, 0));
      await ctx.page.waitForTimeout(250);
      ctx.markIn();
      await ctx.caption('Save a candidate as a new build — the original stays untouched.');
      await ctx.wait(0.55);
      await ctx.click('.opt-result-head button:has-text("Save as new build")', { steps: 14, after: 720 });
      await ctx.callout('.toast', 'Saved to Builds · original untouched');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Or Save &amp; Compare opens the copy beside the original with the same scenarios.');
      await ctx.wait(0.35);
      await ctx.click('.opt-result-head button:has-text("Save & Compare")', { steps: 14, after: 300 });
      await ctx.page.waitForSelector('.compare-arena-page', { timeout: 15000 });
      await ctx.page.waitForTimeout(1500);
      await ctx.callout('.compare-tray', 'Optimized copy + original · same scenarios');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.scrollToSel('.compare-verdict-panel', 'center', 720);
      await ctx.callout('.compare-verdict-panel', 'Verdict for the optimized copy');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.scrollToSel('.compare-why-grid', 'center', 650);
      await ctx.point('.compare-why-card >> nth=0', { steps: 12, pauseMs: 100 });
      await ctx.wait(0.8);
    },
  },
};
