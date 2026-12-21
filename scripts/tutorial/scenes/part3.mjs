/** Chapters 6–8: Numbers simulator, Fusion optimizer, Compare builds. */

const cap = async (ctx, html, sec) => { await ctx.caption(html); await ctx.wait(sec); };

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

async function selectCurrentBuildPool(ctx) {
  await ctx.page.locator('.opt-runbar button[aria-label^="Creature pool"]').click();
  await ctx.page.waitForSelector('.cnp-modal', { timeout: 6000 });
  await ctx.page.waitForTimeout(300);
  await ctx.page.locator('.cnp-row').filter({ hasText: 'Current build' }).first().click();
  await ctx.page.waitForTimeout(450);
  await ctx.page.keyboard.press('Escape');
  await ctx.page.waitForTimeout(500);
}

async function runOptimizerAndWait(ctx) {
  await ctx.page.locator('.opt-runbar-action button').filter({ hasText: /Run optimizer/i }).first().click();
  await ctx.page.waitForTimeout(700);
  await ctx.page.waitForFunction(() => {
    const el = document.querySelector('.opt-runbar-action');
    return !!el && !/Cancel search/i.test(el.innerText);
  }, null, { timeout: 120000 });
  await ctx.page.waitForTimeout(800);
}

async function openCompare(ctx) {
  await ctx.reset('/compare', 900);
  await ctx.page.waitForSelector('.compare-tray, .compare-page, h1', { timeout: 8000 });
  await ctx.page.waitForTimeout(1900);
}

export const PART3 = {
  /* ----------------------------- Numbers ----------------------------- */

  'c6-overview': {
    topic: 'Numbers',
    async run(ctx) {
      await openNumbers(ctx);
      ctx.markIn();
      await cap(ctx, 'Numbers runs a deterministic modeled fight and summarizes it in seconds.', 2.8);
      await ctx.calloutText('DAMAGE · 5 TURNS', 'Headline metrics');
      await ctx.wait(1.0);
      await ctx.point('.numbers-page .sim-stat >> nth=1', { steps: 14, pauseMs: 140 });
      await ctx.clearCallout();
      await cap(ctx, 'Damage, time-to-kill, survivability, consistency, modeled effects and Speed.', 3.0);
      await ctx.point('.numbers-page .sim-stat >> nth=3', { steps: 14, pauseMs: 120 });
      await ctx.point('.numbers-page .sim-stat >> nth=5', { steps: 14, pauseMs: 120 });
      await ctx.calloutText('MODELED EFFECTS', 'Coverage: exact vs approximate');
      await cap(ctx, 'Coverage is reported honestly: exact, approximate and unmodeled clauses.', 3.0);
      await ctx.clearCallout();
      await ctx.point('.numbers-page .sim-stat >> nth=4', { steps: 14, pauseMs: 120 });
      await ctx.scrollTo(150, 650);
      await cap(ctx, 'A measured Advisor strip flags risks and next steps from this run.', 2.7);
      await ctx.calloutText('ADVISOR · MEASURED NEXT STEPS', 'Measured advice — no extra simulation');
      await ctx.wait(1.1);
    },
  },

  'c6-chart': {
    topic: 'Numbers',
    async run(ctx) {
      await openNumbers(ctx);
      ctx.markIn();
      await ctx.caption('Damage per turn, sources and party tables show where the numbers come from.');
      await ctx.scrollToText('Damage per turn', 'start', 750);
      await ctx.calloutText('By source', 'Damage by source');
      await ctx.wait(2.3);
      await ctx.clearCallout();
      await ctx.point('.numbers-page table >> nth=0', { steps: 16, pauseMs: 140 });
      await cap(ctx, 'The party table lists HP, Attack, Intelligence, Defense and Speed per slot.', 2.8);
      await ctx.scrollTo(320, 650);
      await ctx.point('.numbers-page h2:has-text("Party"), .numbers-page table >> nth=1', { steps: 14, pauseMs: 120 }).catch(() => {});
      await cap(ctx, 'Scroll on for enemies, coverage tiers and assumptions.', 2.3);
      await ctx.scrollTo(620, 750);
      await ctx.point('.numbers-page', { steps: 12, pauseMs: 120 });
    },
  },

  'c6-scenario': {
    topic: 'Numbers',
    async run(ctx) {
      await openNumbers(ctx);
      ctx.markIn();
      await ctx.caption('Change the scenario to test a different fight.');
      await ctx.wait(0.7);
      await ctx.click('.numbers-context-trigger', { steps: 16, after: 650 });
      await ctx.page.waitForSelector('.scn-modal', { timeout: 6000 });
      await ctx.wait(0.3);
      await cap(ctx, 'The Scenario library holds 708 fights — let’s filter to Gate of the Gods.', 2.8);
      await ctx.click('.scn-tab:has-text("Scenario library")', { steps: 12, after: 450 });
      await ctx.click('.scn-modal .chip:has-text("Gate of the Gods")', { steps: 14, after: 550 });
      await ctx.point('.scn-card-select >> nth=0', { steps: 12, pauseMs: 140 });
      await cap(ctx, 'Pick a card and Apply — Numbers recomputes instantly.', 2.8);
      await ctx.click('.scn-card-select >> nth=0', { steps: 8, after: 450 });
      await ctx.click('.scn-modal button:has-text("Apply scenario")', { steps: 12, after: 1500 });
      await ctx.callout('.numbers-context', 'Gate scenario applied');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await cap(ctx, 'Coverage separates exact, approximate and unmodeled effects for the new fight.', 2.7);
      await ctx.point('.numbers-context', { steps: 10, pauseMs: 140 });
      await ctx.scrollTo(140, 650);
      await ctx.point('.numbers-page .sim-stat >> nth=4', { steps: 12, pauseMs: 140 });
    },
  },

  'c6-run': {
    topic: 'Numbers',
    async run(ctx) {
      await openNumbers(ctx);
      ctx.markIn();
      await ctx.caption('Switch to a preset fight: a six-enemy Realm pack.');
      await ctx.click('.numbers-context-trigger', { steps: 14, after: 550 });
      await ctx.page.waitForSelector('.scn-modal', { timeout: 6000 });
      await ctx.click('.scn-tab:has-text("Quick presets")', { steps: 10, after: 450 });
      await ctx.click('.scn-preset-card:has-text("Realm pack")', { steps: 12, after: 450 });
      await ctx.click('.scn-modal button:has-text("Apply scenario")', { steps: 12, after: 1600 });
      await cap(ctx, 'Now the party faces six benchmark enemies that act and attack.', 2.8);
      await ctx.callout('.numbers-context', 'Realm pack · 6 benchmark enemies');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.point('.numbers-page .sim-stat >> nth=2', { steps: 12, pauseMs: 140 });
      await cap(ctx, 'Time-to-kill, survivability and deaths update for the new fight.', 2.8);
      await ctx.point('.numbers-page .sim-stat >> nth=1', { steps: 14, pauseMs: 140 });
      await ctx.scrollTo(130, 650);
      await cap(ctx, 'Open this exact scenario in Compare to line up other builds.', 2.6);
      await ctx.point('.numbers-context-compare', { steps: 18, pauseMs: 160 });
      await ctx.callout('.numbers-context-compare', 'Jump to Compare with this scenario');
      await ctx.wait(1.1);
    },
  },

  'c6-settings': {
    topic: 'Numbers',
    async run(ctx) {
      await openNumbers(ctx);
      ctx.markIn();
      await ctx.caption('Open Settings to tune level, enemy level, Realm Depth and turns.');
      await ctx.click('.numbers-settings-summary', { steps: 16, after: 600 });
      await ctx.callout('.numbers-settings-body', 'Level · enemy override · Realm Depth · turns · gear');
      await ctx.wait(0.8);
      await ctx.clearCallout();
      await ctx.caption('Change turns from 5 to 10 and the model recomputes instantly.');
      await ctx.click('.numbers-settings-body input[aria-label="Turns"]', { steps: 10, after: 220 });
      await ctx.page.keyboard.press('Control+A');
      await ctx.page.waitForTimeout(90);
      await ctx.page.keyboard.type('10', { delay: 95 });
      await ctx.page.keyboard.press('Tab');
      await ctx.wait(0.85);
      await ctx.point('.numbers-context', { steps: 12, pauseMs: 120 });
      await ctx.callout('.numbers-context', 'Now 10 turns — updated');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await ctx.caption('Settings persist locally and can be saved globally for every build.');
      await ctx.calloutText('Save settings globally', 'Save as global defaults');
      await ctx.wait(0.9);
      await ctx.clearCallout();
    },
  },

  /* ----------------------------- Optimizer ----------------------------- */

  'c7-setup': {
    topic: 'Optimizer',
    async run(ctx) {
      await openOptimize(ctx);
      ctx.markIn();
      await ctx.caption('Pick the target scenario and what the optimizer is allowed to change.');
      await ctx.callout('.opt-moves-section', 'What may change — toggle any group');
      await ctx.wait(2.1);
      await ctx.clearCallout();
      await ctx.point('.opt-moves-section label >> nth=1', { steps: 14, pauseMs: 120 });
      await ctx.point('.opt-moves-section label >> nth=5', { steps: 14, pauseMs: 120 });
      await cap(ctx, 'Scoring presets: Balanced, Max damage, Safe, Control or Budget.', 2.8);
      await ctx.point('.opt-preset-row button:has-text("Max damage")', { steps: 14, pauseMs: 180 });
      await ctx.point('.opt-preset-row button:has-text("Balanced")', { steps: 12, pauseMs: 140 });
      await ctx.callout('.opt-scoring-section', 'Goal presets + custom weights');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await cap(ctx, 'Lock the specialization and choose how fusions and gear are treated.', 2.8);
      await ctx.point('.opt-runbar select[aria-label="Specialization mode"]', { steps: 14, pauseMs: 140 });
      await ctx.point('.opt-fusion-policy select', { steps: 12, pauseMs: 120 });
      await cap(ctx, 'Checkboxes and advanced caps stay one scroll away.', 2.2);
      await ctx.scrollToSel('.opt-section >> nth=3', 'center', 600).catch(() => {});
      await ctx.point('.opt-config', { steps: 10, pauseMs: 120 });
    },
  },

  'c7-pool': {
    topic: 'Optimizer',
    async run(ctx) {
      await openOptimize(ctx);
      await ctx.page.locator('.opt-runbar button[aria-label^="Creature pool"]').click();
      await ctx.page.waitForSelector('.cnp-modal', { timeout: 6000 });
      await ctx.page.waitForTimeout(450);
      ctx.markIn();
      await cap(ctx, 'Pool · locks · rules decides which creatures the optimizer may use.', 2.7);
      await ctx.point('.cnp-preset >> nth=3', { steps: 16, pauseMs: 140 });
      await ctx.point('.cnp-preset >> nth=4', { steps: 12, pauseMs: 120 });
      await cap(ctx, 'Browse trait pools — or scope the pool to your current build.', 2.8);
      await ctx.scrollToSel('.cnp-row:has-text("Current build")', 'center', 600);
      await ctx.point('.cnp-row:has-text("Current build")', { steps: 14, pauseMs: 140 });
      await ctx.callout('.cnp-row:has-text("Current build")', 'Only creatures already in this build');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await cap(ctx, 'Click <em>Current build</em> — eligible drops from 1,362 to 8.', 2.6);
      await ctx.click('.cnp-row:has-text("Current build")', { steps: 10, after: 550 });
      await ctx.click('.cnp-modal button[aria-label="Close dialog"]', { steps: 10, after: 650 });
      await ctx.wait(0.4);
      await ctx.callout('.opt-pool-line', 'Current build · 8 eligible of 1,362');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await cap(ctx, 'A focused pool means a fast, targeted search.', 2.2);
      await ctx.point('.opt-runbar-action button', { steps: 14, pauseMs: 140 });
    },
  },

  'c7-run': {
    topic: 'Optimizer',
    async run(ctx) {
      await openOptimize(ctx);
      await selectCurrentBuildPool(ctx);
      ctx.markIn();
      await ctx.caption('Run optimizer searches alternatives in a background worker.');
      await ctx.click('.opt-runbar-action button:has-text("Run optimizer")', { steps: 16, after: 650 });
      await ctx.callout('.opt-runbar-action', 'Running · Cancel search any time');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await cap(ctx, 'Every candidate is scored on <em>both</em> benchmarks: dummy damage and enemy-attack survival.', 3.2);
      await ctx.page.mouse.move(1150, 430, { steps: 14 });
      await ctx.page.mouse.move(1200, 420, { steps: 18 });
      await ctx.wait(2.2);
      await cap(ctx, 'Eight creatures take about ten seconds — progress stays visible the whole way.', 2.6);
      await ctx.page.mouse.move(1260, 460, { steps: 14 });
      await ctx.page.waitForFunction(() => {
        const el = document.querySelector('.opt-runbar-action');
        return !!el && !/Cancel search/i.test(el.innerText);
      }, null, { timeout: 90000 });
      await ctx.page.waitForTimeout(500);
      await cap(ctx, 'Results arrive ranked on both benchmarks — and the original build is untouched.', 2.9);
      await ctx.callout('.opt-results', 'Ranked results ready');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.point('.opt-results button:has-text("Save & Compare")', { steps: 14, pauseMs: 120 }).catch(() => {});
    },
  },

  'c7-results': {
    topic: 'Optimizer',
    async run(ctx) {
      await openOptimize(ctx);
      await selectCurrentBuildPool(ctx);
      await runOptimizerAndWait(ctx);
      ctx.markIn();
      await cap(ctx, 'Results compare every candidate against your build on both benchmarks.', 2.8);
      await ctx.callout('.opt-results', 'Dual-benchmark scores + measured notes');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.point('.opt-results', { steps: 10, pauseMs: 120 });
      await cap(ctx, 'Next steps and measured notes flag trade-offs before you save anything.', 2.8);
      await ctx.calloutText('NEXT STEPS', 'Measured next steps');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.point('.opt-results', { steps: 10, pauseMs: 120 });
      await cap(ctx, 'Save as new build, export JSON, Save &amp; Compare or pin a candidate.', 2.8);
      await ctx.callout('.opt-results .btn:has-text("Save as new build")', 'Save, export, compare or pin');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await cap(ctx, 'Scroll for the full ranked table with made-build deltas and coverage.', 2.6);
      await ctx.scrollToSel('.opt-results table', 'center', 750).catch(() => ctx.page.evaluate(() => window.scrollBy(0, 620)));
      await ctx.wait(0.5);
    },
  },

  'c7-save': {
    topic: 'Optimizer',
    async run(ctx) {
      await openOptimize(ctx);
      await selectCurrentBuildPool(ctx);
      await runOptimizerAndWait(ctx);
      ctx.markIn();
      await cap(ctx, 'Happy with a candidate? Save it as a new build — the original is never touched.', 2.8);
      await ctx.callout('.opt-results .btn:has-text("Save as new build")', 'Save copy · original untouched');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.click('.opt-results button:has-text("Save as new build")', { steps: 14, after: 900 });
      await ctx.calloutText('Saved', 'Saved to Saved builds · original untouched');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await cap(ctx, 'Or hit <em>Save &amp; Compare</em> to open it beside the original with the same scenario.', 2.8);
      await ctx.click('.opt-results button:has-text("Save & Compare")', { steps: 14, after: 1400 });
      await ctx.page.waitForSelector('h1:has-text("Compare builds")', { timeout: 10000 });
      await ctx.page.waitForTimeout(1500);
      await ctx.callout('.compare-tray', 'Optimized copy + starting build, same scenario');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await cap(ctx, 'The comparison is encoded in the link — use Save a copy to keep either build.', 2.6);
      await ctx.point('.compare-tray button:has-text("Save a copy") >> nth=0', { steps: 14, pauseMs: 140 });
      await ctx.point('.compare-tray button:has-text("Save a copy") >> nth=1', { steps: 14, pauseMs: 140 });
    },
  },

  /* ----------------------------- Compare ----------------------------- */

  'c8-auto': {
    topic: 'Compare',
    async run(ctx) {
      await openCompare(ctx);
      ctx.markIn();
      await ctx.caption('Open Compare with saved builds and the tray fills itself — three at a time.');
      await ctx.callout('.compare-tray', 'Auto-filled from Saved builds');
      await ctx.point('.compare-tray button:has-text("Swap") >> nth=0', { steps: 16, pauseMs: 140 });
      await ctx.wait(2.0);
      await ctx.clearCallout();
      await cap(ctx, 'Smart scenarios are picked for you: dummy, enemy attack and a realm pack.', 2.9);
      await ctx.scrollToText('Benchmark scenarios', 'start', 750);
      await ctx.calloutText('Auto-picked', 'Smart scenario set — up to four');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await ctx.point('button:has-text("Add scenario")', { steps: 14, pauseMs: 140 });
      await cap(ctx, 'Change, reorder, remove or add scenarios — up to four per comparison.', 2.6);
      await ctx.point('button[aria-label^="Remove scenario"]', { steps: 12, pauseMs: 140 });
      await ctx.point('button:has-text("Re-pick auto")', { steps: 14, pauseMs: 140 });
      await ctx.scrollToSel('.compare-tray', 'center', 700);
      await cap(ctx, 'Swap any build, reset picks or clear the tray to start again.', 2.4);
      await ctx.point('.compare-tray button:has-text("Swap") >> nth=0', { steps: 14, pauseMs: 140 });
    },
  },

  'c8-scenarios': {
    topic: 'Compare',
    async run(ctx) {
      await openCompare(ctx);
      ctx.markIn();
      await ctx.caption('Every scenario explains why it was chosen and what it tests.');
      await ctx.scrollToText('Benchmark scenarios', 'start', 750);
      await ctx.calloutText('Why chosen', 'Why this scenario was picked');
      await ctx.wait(2.3);
      await ctx.clearCallout();
      await ctx.point('button[aria-label^="Move scenario"]', { steps: 14, pauseMs: 140 });
      await cap(ctx, 'Edit or add up to four — swap, reorder or remove them freely.', 2.6);
      await ctx.click('button:has-text("Add scenario")', { steps: 14, after: 700 });
      await ctx.callout('.scn-modal', 'Scenario library + custom encounters');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.45);
      await cap(ctx, 'Scenario cards label data-backed, proxy and representative samples honestly.', 2.6);
      await ctx.point('button[aria-label^="Remove scenario"] >> nth=0', { steps: 12, pauseMs: 140 });
    },
  },

  'c8-matrix': {
    topic: 'Compare',
    async run(ctx) {
      await openCompare(ctx);
      ctx.markIn();
      await ctx.caption('At a glance compares every build across all scenarios with Best and Pareto badges.');
      await ctx.scrollToText('At a glance', 'center', 800);
      await ctx.calloutText('At a glance', 'Overview matrix · Best · Pareto · Dominated');
      await ctx.wait(2.2);
      await ctx.clearCallout();
      await ctx.point('table >> nth=0', { steps: 14, pauseMs: 140 });
      await cap(ctx, 'Deltas vs the starting build and Differences only spotlight what changed.', 2.8);
      await ctx.click('button:has-text("Deltas vs starting build")', { steps: 14, after: 550 });
      await ctx.wait(0.4);
      await ctx.click('button:has-text("Differences only")', { steps: 12, after: 550 });
      await ctx.callout('table >> nth=0', 'Showing differences only');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await cap(ctx, 'Ties are never broken by an opaque score — every verdict has a reason.', 2.7);
      await ctx.scrollToText('RATIONALE', 'start', 700);
      await ctx.point('[role="tab"]:has-text("Enemy attack benchmark")', { steps: 14, pauseMs: 140 });
    },
  },

  'c8-detail': {
    topic: 'Compare',
    async run(ctx) {
      await openCompare(ctx);
      ctx.markIn();
      await ctx.caption('Switch scenario tabs for rationale, focus metrics, mechanisms, coverage and damage sources.');
      await ctx.scrollToText('RATIONALE', 'start', 750);
      await ctx.click('[role="tab"]:has-text("Enemy attack benchmark")', { steps: 16, after: 700 });
      await ctx.calloutText('SCENARIO FOCUS METRICS', 'Reason codes → focus metrics → mechanisms');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await ctx.point('[role="tab"]:has-text("Amalgam Gardens")', { steps: 14, pauseMs: 140 });
      await ctx.point('[role="tab"]:has-text("Enemy attack benchmark")', { steps: 14, pauseMs: 140 });
      await cap(ctx, 'Next upgrades lists, for each build, which scenario metrics it is losing.', 2.8);
      await ctx.scrollToText('Next upgrades', 'start', 750);
      await ctx.point('text=Next upgrades', { steps: 10, pauseMs: 100 }).catch(() => {});
      await ctx.scrollBy(0, 250);
      await ctx.wait(0.4);
      await ctx.callout('.compare-tray, main', 'Per-build upgrade hints');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await cap(ctx, 'Share or export the whole comparison, or print it to PDF.', 2.5);
      await ctx.top(800);
      await ctx.click('button:has-text("Share") >> nth=0', { steps: 14, after: 700 });
      await ctx.callout('.modal-card', 'Share link · export · Print / PDF');
      await ctx.wait(1.2);
    },
  },
};
