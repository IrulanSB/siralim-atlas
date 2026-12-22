/** Chapters 6–8: Numbers simulator, Fusion optimizer, Compare builds. */

const cap = async (ctx, html, sec) => { await ctx.caption(html); await ctx.wait(sec); };
const POOL_THEME = 'Frozen';

async function openNumbers(ctx, route = '/build/demo_hk_end/numbers') {
  await ctx.reset(route, 900);
  await ctx.page.waitForSelector('.numbers-page', { timeout: 8000 });
  await ctx.page.waitForTimeout(1500);
}

async function openOptimize(ctx, route = '/build/demo_hk_mid/optimize') {
  await ctx.reset(route, 900);
  await ctx.page.waitForSelector('.opt-runbar', { timeout: 8000 });
  await ctx.page.waitForTimeout(500);
}

async function selectThemePool(ctx, label = POOL_THEME) {
  await ctx.page.locator('.opt-pool-card').click();
  await ctx.page.waitForSelector('.cnp-modal', { timeout: 6000 });
  await ctx.page.waitForTimeout(300);
  const row = ctx.page.locator('.cnp-row').filter({ hasText: label }).first();
  if (!(await row.count())) {
    await ctx.page.locator('input[aria-label="Search creature pools"]').fill(label.toLowerCase()).catch(() => {});
    await ctx.page.waitForTimeout(350);
  }
  await ctx.page.locator('.cnp-row').filter({ hasText: label }).first().click();
  await ctx.page.waitForTimeout(350);
  await ctx.page.locator('.cnp-modal button:has-text("Done")').click();
  await ctx.page.waitForTimeout(500);
}

async function runOptimizerAndWait(ctx) {
  await ctx.page.locator('.opt-run-btn').filter({ hasText: /Run optimizer/i }).first().click();
  await ctx.page.waitForTimeout(500);
  await ctx.page.waitForFunction(() => {
    const el = document.querySelector('.opt-runbar-action');
    return !!el && !/Cancel search/i.test(el.innerText) && !!document.querySelector('.opt-result-head');
  }, null, { timeout: 150000 });
  await ctx.page.waitForTimeout(800);
}

async function openCompare(ctx) {
  await ctx.reset('/compare', 900);
  await ctx.page.waitForSelector('.compare-arena-page', { timeout: 8000 });
  await ctx.page.waitForTimeout(1900);
}

export const PART3 = {
  /* ----------------------------- Numbers ----------------------------- */

  'c6-overview': {
    topic: 'Numbers',
    async run(ctx) {
      await openNumbers(ctx);
      ctx.markIn();
      await cap(ctx, 'Numbers opens on an <em>auto-picked</em> scenario — and every number is labelled modeled.', 1.5);
      await ctx.callout('.numbers-context', 'Auto-picked scenario · source tags · why this scenario?');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await cap(ctx, 'Hero tiles headline the fight: damage, turns, survivability, consistency, triggers and speed.', 1.5);
      await ctx.point('.numbers-hero-tile >> nth=0', { steps: 12, pauseMs: 120 });
      await ctx.point('.numbers-hero-tile >> nth=2', { steps: 12, pauseMs: 110 });
      await ctx.callout('.numbers-hero', 'Damage · turns · survivability · consistency · triggers · speed');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await cap(ctx, 'The battle timeline draws HP curves, actions, statuses and deaths — click any event.', 1.4);
      await ctx.point('.numbers-timeline-panel', { steps: 10, pauseMs: 110 });
      await ctx.callout('.numbers-timeline-panel', 'Battle timeline · Simulated badge · Approx markers');
      await ctx.wait(1.7);
      await ctx.clearCallout();
      await ctx.caption('Every tab stays one click away: Breakdown, Replay, Log, Advisor and Coverage.');
      await ctx.wait(0.4);
      await ctx.scrollToSel('.numbers-tabsbar', 'center', 650);
      await ctx.point('.numbers-tabsbar .obs-tab:has-text("Coverage")', { steps: 12, pauseMs: 100 });
      await ctx.point('.numbers-tabsbar .obs-tab:has-text("Breakdown")', { steps: 10, pauseMs: 100 });
      await ctx.wait(1.4);
    },
  },

  'c6-chart': {
    topic: 'Numbers',
    async run(ctx) {
      await openNumbers(ctx);
      ctx.markIn();
      await ctx.caption('Breakdown is the default tab: damage per turn, party stats and what each slot brings.');
      await ctx.wait(0.8);
      await ctx.scrollToText('Damage per turn', 'start', 700);
      await ctx.callout('.numbers-turns-panel', 'Damage per turn');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await cap(ctx, 'The party table lists fused final HP, Attack, Intellect, Defense and Speed per ally.', 1.1);
      await ctx.point('.numbers-party-table', { steps: 12, pauseMs: 110 });
      await ctx.callout('.numbers-party-panel', '6 allies · final stats');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await cap(ctx, 'By source shows where damage comes from; coverage stays a tab away.', 0.8);
      await ctx.scrollBy(430, 700);
      await ctx.point('.numbers-breakdown', { steps: 12, pauseMs: 110 });
      await ctx.callout('.numbers-breakdown', 'Damage by source');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.scrollBy(360, 700);
      await ctx.point('.numbers-slotlist', { steps: 10, pauseMs: 100 });
      await ctx.caption('Scroll on for enemies, statuses, coverage tiers and assumptions.');
      await ctx.wait(1.0);
    },
  },

  'c6-scenario': {
    topic: 'Numbers',
    async run(ctx) {
      await openNumbers(ctx);
      ctx.markIn();
      await ctx.caption('Numbers opens on an <em>auto-picked</em> scenario — open Why this scenario? for the reasons.');
      await ctx.wait(0.6);
      await ctx.click('.numbers-why summary', { steps: 12, after: 450 });
      await ctx.callout('.numbers-why[open]', 'Why this scenario? — reasons and caveats');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.click('.numbers-why summary', { steps: 6, after: 250 });
      await ctx.caption('Change the scenario to test a different fight.');
      await ctx.wait(0.6);
      await ctx.click('.numbers-context-trigger', { steps: 14, after: 600 });
      await ctx.page.waitForSelector('.scn-modal', { timeout: 6000 });
      await ctx.page.waitForTimeout(400);
      await ctx.caption('The Scenario library holds 708 fights — filter to <em>Gate of the Gods</em>.');
      await ctx.wait(0.5);
      await ctx.click('.scn-tab:has-text("Scenario library")', { steps: 12, after: 450 });
      await ctx.click('.scn-modal .chip:has-text("Gate of the Gods")', { steps: 12, after: 550 });
      await ctx.caption('Pick a card and Apply — Numbers recomputes instantly.');
      await ctx.wait(0.6);
      await ctx.point('.scn-card-select >> nth=0', { steps: 10, pauseMs: 110 });
      await ctx.click('.scn-card-select >> nth=0', { steps: 8, after: 450 });
      await ctx.click('.scn-modal button:has-text("Apply scenario")', { steps: 12, after: 1500 });
      await ctx.callout('.numbers-context', 'Gate scenario applied');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.caption('Coverage separates exact, approximate and unmodeled clauses for the new fight.');
      await ctx.wait(0.35);
      await ctx.scrollToSel('.numbers-tabsbar', 'center', 650);
      await ctx.click('.numbers-tabsbar .obs-tab:has-text("Coverage")', { steps: 12, after: 450 });
      await ctx.scrollToSel('.numbers-tab-panel', 'start', 650);
      await ctx.callout('.numbers-cov-tiers', 'Exact · Approx · Unmodeled');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.point('.numbers-cov-tiers', { steps: 10, pauseMs: 100 }).catch(() => {});
      await ctx.wait(0.5);
    },
  },

  'c6-run': {
    topic: 'Numbers',
    async run(ctx) {
      await openNumbers(ctx);
      ctx.markIn();
      await ctx.caption('Switch to a quick preset: a six-enemy Realm pack.');
      await ctx.wait(0.7);
      await ctx.click('.numbers-context-trigger', { steps: 12, after: 500 });
      await ctx.page.waitForSelector('.scn-modal', { timeout: 6000 });
      await ctx.page.waitForTimeout(350);
      await ctx.click('.scn-tab:has-text("Quick presets")', { steps: 10, after: 450 });
      await ctx.page.waitForTimeout(250);
      await ctx.click('.scn-preset-card:has-text("Realm pack")', { steps: 12, after: 450 });
      await ctx.click('.scn-modal button:has-text("Apply scenario")', { steps: 12, after: 1400 });
      await cap(ctx, 'Now the party faces six benchmark enemies that act and attack.', 1.3);
      await ctx.callout('.numbers-context', 'Realm pack · 6 benchmark enemies');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await cap(ctx, 'Hero tiles and the battle timeline recompute for the new fight.', 1.1);
      await ctx.point('.numbers-hero-tile >> nth=1', { steps: 12, pauseMs: 110 });
      await ctx.point('.numbers-hero-tile >> nth=2', { steps: 12, pauseMs: 110 });
      await ctx.caption('Click any event dot to open the Replay at that beat.');
      await ctx.wait(0.5);
      await ctx.click('button.numbers-tl-dot.is-damage', { steps: 10, after: 250 });
      await ctx.page.waitForTimeout(600);
      await ctx.scrollToSel('.numbers-tab-panel .replay-panel', 'start', 800);
      await ctx.callout('.numbers-tab-panel .replay-head', 'Replay opens at the clicked event · Simulated badge');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.caption('Scrub events, change speed and press Play to watch the stage animate.');
      await ctx.wait(0.4);
      await ctx.point('.numbers-tab-panel .replay-speed-btn:has-text("2×")', { steps: 10, pauseMs: 100 });
      await ctx.click('.numbers-tab-panel .replay-speed-btn:has-text("2×")', { steps: 6, after: 200 });
      await ctx.click('.numbers-tab-panel .replay-big-play', { steps: 8, after: 100 });
      await ctx.wait(1.9);
      await ctx.callout('.numbers-tab-panel .replay-controls', 'Transport · speed · event scrubber · Approx markers');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.point('.numbers-tab-panel .replay-stage', { steps: 10, pauseMs: 100 }).catch(() => {});
      await ctx.wait(0.5);
    },
  },

  'c6-settings': {
    topic: 'Numbers',
    async run(ctx) {
      await openNumbers(ctx);
      ctx.markIn();
      await ctx.caption('Open Settings to tune level, Realm Depth, turns, gear and baselines.');
      await ctx.wait(0.6);
      await ctx.click('.numbers-settings-trigger', { steps: 14, after: 550 });
      await ctx.page.waitForSelector('.numbers-drawer', { timeout: 4000 });
      await ctx.wait(0.4);
      await ctx.callout('.numbers-drawer', 'Level · enemy override · Realm Depth · turns · gear');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.caption('Change turns from 5 to 10 and the model recomputes instantly.');
      await ctx.wait(0.4);
      await ctx.click('.numbers-drawer input[aria-label="Turns"]', { steps: 10, after: 200 });
      await ctx.page.keyboard.press('Control+A');
      await ctx.page.waitForTimeout(80);
      await ctx.page.keyboard.type('10', { delay: 85 });
      await ctx.page.keyboard.press('Tab');
      await ctx.wait(0.7);
      await ctx.click('.numbers-drawer-close', { steps: 10, after: 350 });
      await ctx.callout('.numbers-context', 'Now 10 turns — updated');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('Settings persist locally for Numbers, Optimize and Compare.');
      await ctx.wait(0.7);
      await ctx.point('.numbers-hero-tile >> nth=0', { steps: 10, pauseMs: 100 });
    },
  },

  /* ----------------------------- Optimizer ----------------------------- */

  'c7-setup': {
    topic: 'Optimizer',
    async run(ctx) {
      await openOptimize(ctx);
      ctx.markIn();
      await cap(ctx, 'Optimize searches better fusions, order, gems and gear — no scenario picker needed.', 1.2);
      await ctx.callout('.opt-runbar', 'Pool · specialization · max effort · Run optimizer');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await cap(ctx, 'Scoring presets: Balanced, Max damage, Safe, Control or Budget.', 1.0);
      await ctx.point('.opt-preset-row button:has-text("Max damage")', { steps: 12, pauseMs: 140 });
      await ctx.point('.opt-preset-row button:has-text("Balanced")', { steps: 10, pauseMs: 110 });
      await ctx.callout('.opt-scoring-section', 'Goal presets + custom weights');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await cap(ctx, 'What may change toggles whole move groups; locks and rules sit under Advanced.', 1.0);
      await ctx.point('.opt-moves-section label >> nth=1', { steps: 12, pauseMs: 110 });
      await ctx.point('.opt-moves-section label >> nth=5', { steps: 12, pauseMs: 110 });
      await ctx.callout('.opt-moves-section', 'What may change — toggle any group');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await cap(ctx, 'Lock the specialization and choose how fusions and gear are treated.', 1.0);
      await ctx.point('select[aria-label="Specialization mode"]', { steps: 12, pauseMs: 110 });
      await ctx.point('select[aria-label="Fusion policy"]', { steps: 12, pauseMs: 110 });
      await ctx.callout('.opt-fusion-policy', 'Fusion policy');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.scrollToSel('.opt-advanced', 'center', 600);
      await ctx.point('.opt-advanced summary', { steps: 10, pauseMs: 110 });
      await ctx.caption('Advanced caps and allowed specializations stay one scroll away.');
      await ctx.wait(1.0);
    },
  },

  'c7-pool': {
    topic: 'Optimizer',
    async run(ctx) {
      await openOptimize(ctx);
      ctx.markIn();
      await ctx.caption('Pool · locks · rules decides which creatures the optimizer may search.');
      await ctx.wait(0.8);
      await ctx.click('.opt-pool-card', { steps: 14, after: 500 });
      await ctx.page.waitForSelector('.cnp-modal', { timeout: 6000 });
      await ctx.wait(0.4);
      await cap(ctx, 'Browse archetype presets or filter by family, class, theme or origin.', 1.1);
      await ctx.point('.cnp-preset >> nth=3', { steps: 12, pauseMs: 110 });
      await ctx.point('.cnp-preset >> nth=4', { steps: 10, pauseMs: 100 });
      await ctx.callout('.cnp-presets', 'Archetype pools & readiness');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.caption('Search pools by name, family or tag — pick a focused theme like <em>Frozen</em>.');
      await ctx.wait(0.4);
      await ctx.click('input[aria-label="Search creature pools"]', { steps: 10, after: 200 });
      await ctx.typeInto('input[aria-label="Search creature pools"]', 'frozen', { delay: 45, after: 450 });
      await ctx.point('.cnp-row:has-text("Frozen") >> nth=0', { steps: 12, pauseMs: 110 });
      await ctx.callout('.cnp-row:has-text("Frozen") >> nth=0', 'Frozen theme · 15 eligible');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await cap(ctx, 'Click to scope the pool, then check Required & banned and Locks & gear.', 0.7);
      await ctx.click('.cnp-row:has-text("Frozen") >> nth=0', { steps: 10, after: 450 });
      await ctx.click('.cnp-tabs .scn-tab:has-text("Locks & gear")', { steps: 12, after: 450 });
      await ctx.point('.cnp-panel', { steps: 8, pauseMs: 90 });
      await ctx.callout('.cnp-tabs', 'Pool · Required & banned · Locks & gear');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.click('.cnp-tabs .scn-tab:has-text("Pool")', { steps: 8, after: 300 });
      await ctx.click('.cnp-modal button:has-text("Done")', { steps: 10, after: 500 });
      await ctx.callout('.opt-pool-line', 'Frozen theme · 15 eligible of 1,362');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.point('.opt-run-btn', { steps: 12, pauseMs: 110 });
      await ctx.wait(0.4);
    },
  },

  'c7-run': {
    topic: 'Optimizer',
    async run(ctx) {
      await openOptimize(ctx);
      await selectThemePool(ctx);
      ctx.markIn();
      await ctx.caption('Run optimizer searches alternatives in a background worker.');
      await ctx.wait(0.45);
      await ctx.click('.opt-run-btn', { steps: 12, after: 500 });
      await ctx.wait(0.25);
      await ctx.callout('.opt-orb-panel, .opt-progress', 'Scrying orb · rifts pulse while searching');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await cap(ctx, 'Every candidate is scored on both benchmarks: dummy damage and enemy-attack survival.', 2.2);
      await ctx.page.mouse.move(880, 300, { steps: 14 });
      await ctx.page.mouse.move(1040, 330, { steps: 18 });
      await ctx.callout('.opt-runbar-action', 'Running · Cancel search any time');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await cap(ctx, 'A focused 15-creature theme runs in about 13 seconds — orb, phase and percent stay live.', 2.6);
      await ctx.page.mouse.move(930, 380, { steps: 16 });
      await ctx.page.mouse.move(1080, 300, { steps: 16 });
      await ctx.page.waitForFunction(() => {
        const el = document.querySelector('.opt-runbar-action');
        return !!el && !/Cancel search/i.test(el.innerText) && !!document.querySelector('.opt-result-head');
      }, null, { timeout: 150000 });
      await ctx.page.waitForTimeout(400);
      await ctx.caption('Results arrive ranked on both benchmarks — the original build is untouched.');
      await ctx.wait(0.4);
      await ctx.callout('.opt-result-head', 'Ranked results ready');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.caption('Replay sim runs a full battle for a candidate; Save as new build keeps the original.');
      await ctx.wait(0.4);
      await ctx.point('.opt-bench-tile .opt-replay-btn >> nth=0', { steps: 12, pauseMs: 130 });
      await ctx.callout('.opt-bench-tile >> nth=0', 'Replay sim · expected dummy benchmark');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.scrollToSel('.opt-party-grid', 'center', 700);
      await ctx.point('.opt-party-grid', { steps: 10, pauseMs: 110 });
      await ctx.wait(0.9);
    },
  },

  'c7-results': {
    topic: 'Optimizer',
    async run(ctx) {
      await openOptimize(ctx);
      await selectThemePool(ctx);
      await runOptimizerAndWait(ctx);
      ctx.markIn();
      await cap(ctx, 'Results compare the best candidate against your build on both benchmarks.', 1.0);
      await ctx.callout('.opt-bench-tile >> nth=0', 'Training Dummy · expected damage · Replay sim');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.point('.opt-bench-tile >> nth=1', { steps: 12, pauseMs: 110 });
      await ctx.caption('Resulting party shows all six slots, fused traits, artifacts and gems.');
      await ctx.wait(0.6);
      await ctx.scrollToSel('.opt-party-grid', 'center', 700);
      await ctx.callout('.opt-party-grid', 'Resulting party · 6/6 filled · 6 fused');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('Top changes list what moved; alternatives let you compare ranked candidates.');
      await ctx.wait(0.4);
      await ctx.scrollToText('Top changes', 'center', 700);
      await ctx.callout('.opt-change-list >> nth=0', 'Top changes vs your build');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.scrollToText('Alternatives', 'center', 700);
      await ctx.point('.opt-alt-select >> nth=0', { steps: 12, pauseMs: 120 });
      await ctx.callout('.opt-alt-select >> nth=0', 'Alternatives — pick a rank to inspect');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.scrollBy(0, 180, 500).catch(() => {});
      await ctx.wait(0.4);
    },
  },

  'c7-save': {
    topic: 'Optimizer',
    async run(ctx) {
      await openOptimize(ctx);
      await selectThemePool(ctx);
      await runOptimizerAndWait(ctx);
      ctx.markIn();
      await ctx.caption('Happy with a candidate? Save it as a new build — the original is never touched.');
      await ctx.wait(0.8);
      await ctx.callout('.opt-result-head .btn:has-text("Save as new build")', 'Save copy · original untouched');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.click('.opt-result-head .btn:has-text("Save as new build")', { steps: 14, after: 750 });
      await ctx.callout('.toast', 'Saved to Saved builds · original untouched');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('Or Save &amp; Compare opens it beside the original with the same scenarios.');
      await ctx.wait(0.7);
      await ctx.click('.opt-result-head .btn:has-text("Save & Compare")', { steps: 14, after: 900 });
      await ctx.page.waitForSelector('.compare-arena-page', { timeout: 12000 });
      await ctx.page.waitForTimeout(1600);
      await ctx.callout('.compare-arena-board', 'Optimized copy + starting build · same scenarios');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('The optimized copy sits beside the original; picks and settings travel in the link.');
      await ctx.wait(0.5);
      await ctx.scrollToSel('.compare-verdict-panel', 'center', 750);
      await ctx.callout('.compare-verdict-panel .compare-winner-headline', 'Verdict for the optimized copy');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.scrollToSel('.compare-why-grid', 'center', 700);
      await ctx.point('.compare-why-card >> nth=0', { steps: 12, pauseMs: 110 });
      await ctx.callout('.compare-why-card >> nth=0', 'Why cards explain the verdict');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('Use Save a copy on either contender to keep it in Saved builds.');
      await ctx.wait(1.4);
    },
  },

  /* ----------------------------- Compare ----------------------------- */

  'c8-auto': {
    topic: 'Compare',
    async run(ctx) {
      await openCompare(ctx);
      ctx.markIn();
      await ctx.caption('Open Compare with saved builds and the arena fills itself — three contenders at a time.');
      await ctx.wait(1.2);
      await ctx.callout('.compare-tray', 'Auto-filled from Saved builds · 3/3');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('Smart scenarios are auto-picked: dummy, enemy attack and a realm pack.');
      await ctx.wait(0.8);
      await ctx.callout('.compare-scenario-bar', 'Auto-picked: Training Dummy · Enemy attack · Realm pack');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.click('.compare-scenario-tab >> nth=1', { steps: 12, after: 600 });
      await ctx.page.waitForTimeout(500);
      await ctx.caption('Share builds a link that carries picks, settings and the scenario set (<code>set=</code>).');
      await ctx.wait(0.5);
      await ctx.click('button[aria-label="Share comparison"]', { steps: 12, after: 500 });
      await ctx.page.waitForSelector('.compare-share-modal', { timeout: 5000 });
      await ctx.wait(0.4);
      await ctx.page.locator('.compare-share-option').filter({ hasText: 'Include saved builds as share codes' }).click();
      await ctx.page.waitForTimeout(500);
      await ctx.callout('.compare-share-field', 'Share link · b= picks · s= settings · set= scenarios');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await ctx.click('.modal-card button[aria-label="Close dialog"]', { steps: 10, after: 400 });
      await ctx.caption('Edit scenarios opens the set editor drawer with base settings.');
      await ctx.wait(0.4);
      await ctx.click('button[aria-label="Edit scenarios and base settings"]', { steps: 12, after: 550 });
      await ctx.page.waitForSelector('.compare-drawer', { timeout: 5000 });
      await ctx.wait(0.4);
      await ctx.callout('.compare-drawer', 'Scenario set editor · base settings');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.4);
    },
  },

  'c8-scenarios': {
    topic: 'Compare',
    async run(ctx) {
      await openCompare(ctx);
      ctx.markIn();
      await ctx.caption('Each scenario tab carries its actor summary; the arena board explains why it was picked.');
      await ctx.wait(0.6);
      await ctx.click('.compare-scenario-tab >> nth=2', { steps: 12, after: 550 });
      await ctx.page.waitForTimeout(650);
      await ctx.scrollToSel('.compare-arena-head', 'center', 700);
      await ctx.callout('.compare-arena-head', 'Scenario profile · why chosen · flags');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.caption('Edit scenarios opens the set editor drawer with base settings.');
      await ctx.wait(0.5);
      await ctx.top(550);
      await ctx.click('button[aria-label="Edit scenarios and base settings"]', { steps: 12, after: 500 });
      await ctx.page.waitForSelector('.compare-drawer', { timeout: 5000 });
      await ctx.wait(0.5);
      await ctx.callout('.compare-drawer', 'Scenario set editor · base settings');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.point('.compare-drawer .compare-set-row >> nth=0', { steps: 10, pauseMs: 100 });
      await ctx.click('.compare-drawer button:has-text("Add scenario")', { steps: 12, after: 550 });
      await ctx.page.waitForSelector('.compare-scenario-modal', { timeout: 5000 });
      await ctx.page.waitForTimeout(350);
      await ctx.callout('.compare-scenario-modal', 'Add benchmark scenario · library + built-ins');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.page.keyboard.press('Escape');
      await ctx.page.waitForSelector('.compare-scenario-modal', { state: 'detached', timeout: 3000 }).catch(() => {});
      await ctx.wait(0.35);
      await ctx.page.keyboard.press('Escape');
      await ctx.page.waitForSelector('.compare-drawer', { state: 'detached', timeout: 3000 }).catch(() => {});
      await ctx.wait(0.35);
      await ctx.caption('Change, reorder or remove up to four picks — or re-pick auto.');
      await ctx.wait(0.7);
      await ctx.point('.compare-remove-btn >> nth=0', { steps: 12, pauseMs: 120 }).catch(() => {});
      await ctx.wait(0.5);
    },
  },

  'c8-matrix': {
    topic: 'Compare',
    async run(ctx) {
      await openCompare(ctx);
      ctx.markIn();
      await ctx.caption('Every scenario gets an arena verdict: leader, margin, caveats and Why cards.');
      await ctx.wait(0.6);
      await ctx.scrollToSel('.compare-verdict-panel', 'center', 700);
      await ctx.callout('.compare-verdict-panel', 'Arena verdict · leader · Why cards');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('Bars compare focus metrics; Exact numbers switches to raw values.');
      await ctx.wait(0.5);
      await ctx.scrollToSel('.compare-arena-toggles', 'center', 700);
      await ctx.point('.compare-raw-toggle', { steps: 12, pauseMs: 110 });
      await ctx.click('.compare-raw-toggle', { steps: 8, after: 500 });
      await ctx.wait(0.45);
      await ctx.callout('.compare-arena-tools', 'Exact numbers · vs start');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('Why cards spell out the overall verdict, profiles, Pareto front and caveats.');
      await ctx.wait(0.5);
      await ctx.scrollToSel('.compare-why-grid', 'center', 700);
      await ctx.point('.compare-why-card >> nth=0', { steps: 12, pauseMs: 110 });
      await ctx.callout('.compare-why-grid', 'Why cards: verdict · profiles · Pareto · caveats');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.scrollToText('At a glance matrix', 'center', 700);
      await ctx.click('.compare-overview-matrix-acc .obs-acc-head', { steps: 12, after: 550 });
      await ctx.page.waitForTimeout(650);
      await ctx.callout('.compare-overview-matrix-acc', 'At a glance matrix · every build × every scenario');
      await ctx.wait(1.4);
      await ctx.clearCallout();
    },
  },

  'c8-detail': {
    topic: 'Compare',
    async run(ctx) {
      await openCompare(ctx);
      ctx.markIn();
      await ctx.caption('Switch scenario tabs for rationale, focus metrics, mechanisms and coverage.');
      await ctx.wait(0.6);
      await ctx.click('.compare-scenario-tab >> nth=1', { steps: 14, after: 550 });
      await ctx.page.waitForTimeout(700);
      await ctx.scrollToSel('.compare-arena-head', 'center', 700);
      await ctx.callout('.compare-arena-head', 'Enemy attack profile · why + flags');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('Build details opens full metrics and modeled coverage for that contender.');
      await ctx.wait(0.5);
      await ctx.scrollToSel('.compare-details-btn >> nth=0', 'center', 700);
      await ctx.click('.compare-details-btn >> nth=0', { steps: 12, after: 550 });
      await ctx.page.waitForSelector('.compare-drawer', { timeout: 5000 });
      await ctx.wait(0.5);
      await ctx.callout('.compare-drawer', 'Contender details · full numbers by scenario');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.45);
      await ctx.caption('Replay runs a fresh simulated battle for any contender and scenario.');
      await ctx.wait(0.5);
      await ctx.scrollToSel('.compare-arena-col >> nth=0', 'center', 700);
      await ctx.click('.compare-replay-btn >> nth=0', { steps: 12, after: 500 });
      await ctx.page.waitForSelector('.replay-modal', { timeout: 15000 });
      await ctx.page.waitForTimeout(900);
      await ctx.callout('.replay-modal', 'Battle replay · Expected / Best / Worst');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.click('.replay-modal .replay-big-play', { steps: 8, after: 100 });
      await ctx.wait(1.9);
      await ctx.point('.replay-modal .replay-stage, .replay-modal .replay-arena', { steps: 10, pauseMs: 100 }).catch(() => {});
      await ctx.wait(0.5);
    },
  },
};
