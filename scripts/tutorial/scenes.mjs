/**
 * v4.1.0 tutorial walkthrough scenes (one short cut, 95 s, 12 chapters).
 * Each entry is a real Playwright scene driven through capture-kit context helpers:
 * resets the app to seeded demo builds, clicks real controls, shows callouts + captions.
 */
import { sleep } from './capture-kit.mjs';
import { installSharedFixtures, removeSharedFixtures } from './fixtures.mjs';

async function waitSel(ctx, selector, timeout = 15000) {
  await ctx.page.waitForSelector(selector, { state: 'visible', timeout });
}

async function pressEsc(ctx) {
  await ctx.page.keyboard.press('Escape');
  await sleep(280);
}

const loc = (ctx, selector, text) => ctx.page.locator(selector).filter({ hasText: text }).first();

export const SCENES = {
  /** Home Builds table -> Ctrl+K command center. */
  'w-home': {
    topic: 'Home',
    run: async (ctx) => {
      await ctx.reset('/', 700);
      await waitSel(ctx, '.hl-saved-row[data-build-id="demo_hk_end"]');
      await ctx.markIn();
      await ctx.caption('Builds home lists saved parties, with <em>Shared</em> and <em>Import</em> beside the table.');
      await sleep(260);
      await ctx.callout('.hl-saved-table', 'Local saved builds');
      await ctx.point('.hl-saved-row[data-build-id="demo_hk_end"] .hl-name-link', { pauseMs: 550 });
      await sleep(1550);
      await ctx.clearCallout();
      await ctx.caption('<em>Ctrl+K</em> opens the command center: pages, builds, Codex entries and actions.');
      await ctx.page.keyboard.press('Control+K');
      await waitSel(ctx, '.cmdk-panel');
      await ctx.page.keyboard.type('compare', { delay: 45 });
      await sleep(520);
      await ctx.callout('.cmdk-panel', 'Command center');
      await sleep(2300);
      await ctx.clearCallout();
      await pressEsc(ctx);
      await sleep(220);
    },
  },

  /** Workbench: Sheet -> Artifact trait picker -> Sheet categories for the selected creature -> Spec & Perks. */
  'w-workbench': {
    topic: 'Workbench',
    run: async (ctx) => {
      await ctx.reset('/build/demo_hk_end', 650);
      await waitSel(ctx, '.wb-row');
      await waitSel(ctx, '.wb-row [data-trait-slot="fused"]');
      await ctx.markIn();
      await ctx.caption('The <em>Sheet</em> shows six slots with innate, fused and artifact trait slots.');
      await ctx.callout('.wb-roster', 'Party Sheet');
      await sleep(1200);
      await ctx.clearCallout();
      await ctx.click('.wb-row[data-slot-index="0"] [data-trait-slot="artifact"]', { pauseMs: 160, after: 420 });
      await waitSel(ctx, '.dp-controls');
      await ctx.caption('Artifact traits open the <em>docked picker</em> right on the Sheet.');
      await sleep(180);
      await ctx.typeInto('.dp-search input', 'dance', { delay: 38 });
      await sleep(260);
      await ctx.point('.dp-row >> nth=0', { pauseMs: 320 });
      await ctx.callout('.wb-dock', 'Artifact trait picker');
      await sleep(1450);
      await ctx.clearCallout();
      await ctx.click('.dp-close', { pauseMs: 120, after: 380 });
      await ctx.page.waitForSelector('.dp-controls', { state: 'detached', timeout: 8000 }).catch(() => {});

      await ctx.click(loc(ctx, '.wb-mode-btn', 'Team'), { pauseMs: 160, after: 460 });
      await waitSel(ctx, '.teamw-party');
      await ctx.caption('Click a creature to update its <em>Sheet categories</em> below: Spec &amp; Perks, Artifact, Nether, Spell Gems, Slot Notes, Relics, Cards, Guilds, Build Notes and Acquisition.');
      await ctx.callout('.teamw-party', 'Sheet categories panel');
      await sleep(1050);
      await ctx.clearCallout();
      await ctx.callout('.wb-gear-panel', 'Sheet categories: Artifact · Nether · Spell Gems · Slot Notes');
      await sleep(1400);
      await ctx.clearCallout();

      await ctx.click(loc(ctx, '.teamw-tab', 'Spec & Perks'), { pauseMs: 150, after: 460 });
      await waitSel(ctx, '.setup-perk-list');
      await ctx.caption('<em>Spec &amp; Perks</em> edits specialization, perk ranks and Anointments on one screen.');
      await ctx.callout('.setup-perks', 'Spec & Perks');
      await sleep(1250);
      await ctx.clearCallout();
      await ctx.callout('.setup-detail', '43 specializations');
      await sleep(950);
      await ctx.clearCallout();
    },
  },

  /** Numbers: hero tiles, turn chart, run-overrides drawer with benchmark ladder. */
  'w-numbers': {
    topic: 'Numbers',
    run: async (ctx) => {
      await ctx.reset('/build/demo_hk_end/numbers', 650);
      await waitSel(ctx, '.numbers-hero');
      await sleep(900);
      await ctx.markIn();
      await ctx.caption('Numbers: modeled damage, turns to clear, survivability and consistency.');
      await ctx.callout('.numbers-hero', 'Hero outcomes');
      await sleep(1750);
      await ctx.clearCallout();
      await ctx.caption('<em>Run overrides</em> checks a suggested benchmark ladder from target pack to anchor depth.');
      await ctx.click('.numbers-settings-trigger', { pauseMs: 180, after: 480 });
      await waitSel(ctx, '.numbers-overrides-drawer');
      await sleep(750);
      await ctx.callout('.numbers-ladder-section', 'Suggested benchmark ladder');
      await sleep(1950);
      await ctx.clearCallout();
      await sleep(150);
    },
  },

  /** Replay: truthful mode-aware outcome banner + event timeline. */
  'w-replay': {
    topic: 'Replay',
    run: async (ctx) => {
      await ctx.reset('/build/demo_hk_end/replay', 650);
      await waitSel(ctx, '.replay-ctl-play');
      await waitSel(ctx, '.replay-outcome');
      await sleep(450);
      await ctx.markIn();
      await ctx.caption('Replay walks the run event by event — the banner reports the real outcome.');
      await ctx.callout('.replay-outcome', 'Mode-aware outcome banner');
      await ctx.click(loc(ctx, '.replay-speed-btn', '2×'), { pauseMs: 140, after: 240 });
      await ctx.click('.replay-ctl-play', { pauseMs: 160, after: 380 });
      await sleep(1050);
      await ctx.click('.replay-ctl-play', { pauseMs: 120, after: 260 }).catch(() => {});
      await ctx.clearCallout();
      await ctx.caption('Expected, Best and Worst each get truthful turns, Defeated overlays and enemy-turn markers.');
      await ctx.click(loc(ctx, '.replay-rng-btn', 'Worst'), { pauseMs: 160, after: 460 });
      await ctx.callout('.replay-outcome', 'Worst case: WIPED · Clear FAIL');
      await sleep(1150);
      await ctx.clearCallout();
      await sleep(120);
    },
  },

  /** Compare arena board + details drawer, Compare lives in the top bar. */
  'w-compare': {
    topic: 'Compare',
    run: async (ctx) => {
      await ctx.reset('/compare', 600);
      await waitSel(ctx, '.compare-arena-page');
      await ctx.page.waitForFunction(() => {
        const cols = [...document.querySelectorAll('.compare-arena-col')];
        return cols.length >= 2 && cols.every((el) => !el.classList.contains('is-pending') && !el.classList.contains('is-empty'));
      }, null, { timeout: 60000 }).catch(() => {});
      await sleep(500);
      await ctx.markIn();
      await ctx.caption('<em>Compare</em> lives in the top bar and scores saved builds across auto-picked scenarios.');
      await ctx.callout('.compare-verdict-banner', 'Arena verdict');
      await sleep(1500);
      await ctx.clearCallout();
      await ctx.caption('<em>Details</em> explains the verdict, tradeoffs and coverage behind it.');
      await ctx.click(ctx.page.locator('button[aria-label="Open comparison details"]').first(), { pauseMs: 160, after: 520 });
      await waitSel(ctx, '.compare-details-drawer');
      await ctx.callout('.compare-details-drawer', 'Comparison details');
      await sleep(2200);
      await ctx.clearCallout();
    },
  },

  /** Optimize: config -> run -> live-only stage -> results. */
  'w-optimize': {
    topic: 'Optimize',
    run: async (ctx) => {
      await ctx.reset('/build/demo_pyro_end/optimize', 650);
      await waitSel(ctx, '.opt-runbar');
      await sleep(150);
      await ctx.markIn();
      await ctx.caption('Optimize: pick a goal, a candidate pool and what may change.');
      await ctx.callout('.opt-config', 'Goal, pool & change rules');
      await sleep(450);
      await ctx.clearCallout();
      await ctx.click(loc(ctx, '.opt-preset-row button', 'Safe'), { pauseMs: 120, after: 200 });
      await ctx.click('button.opt-pool-card', { pauseMs: 140, after: 300 });
      await waitSel(ctx, '.cnp-modal .cnp-row');
      await sleep(100);
      await ctx.click(loc(ctx, '.cnp-row', 'Efreet family'), { pauseMs: 140, after: 200 });
      await ctx.click(loc(ctx, '.cnp-foot-actions button', 'Done'), { pauseMs: 120, after: 240 });
      await ctx.page.waitForSelector('.cnp-modal', { state: 'detached', timeout: 10000 });
      // Restrict to creature + fusion moves so the real background job finishes during the shot
      // and still finds a visible improvement.
      await ctx.click(loc(ctx, '.opt-moves-section .link-btn', 'None'), { pauseMs: 105, after: 130 });
      for (const label of ['Replace creatures', 'Fusion partners']) {
        await ctx.page.locator('.opt-move').filter({ hasText: label }).locator('input').check();
        await sleep(60);
      }
      await ctx.caption('Run it: the <em>live-only stage</em> shows real progress and phases while the job runs in the background.');
      await ctx.page.locator('.opt-runbar-action button').filter({ hasText: /Run optimizer/i }).first().click();
      await waitSel(ctx, '.opt-live-panel', 10000);
      await sleep(320);
      await ctx.callout('.opt-live-stage', 'Live-only stage — real progress, no playback controls');
      await sleep(1250);
      await ctx.clearCallout();
      // Wait for the real run to finish (the results panel replaces the live stage).
      await ctx.page.waitForFunction(() => {
        const res = document.querySelector('.opt-results');
        return !!res && !!document.querySelector('.opt-outcome-block') && !document.querySelector('.opt-live-panel');
      }, null, { timeout: 45000 }).catch(() => {});
      await ctx.caption('Results show before/after metrics and the resulting party.');
      await ctx.callout('.opt-outcome-block', 'Before → after');
      await sleep(1650);
      await ctx.clearCallout();
    },
  },

  /** Upgrade: target picker -> grouped diff -> apply all -> Target reached panel. */
  'w-upgrade': {
    topic: 'Upgrade',
    run: async (ctx) => {
      await ctx.reset('/build/demo_hk_mid/upgrade', 650);
      await waitSel(ctx, '.up-target-trigger');
      await sleep(300);
      await ctx.markIn();
      await ctx.caption('Upgrade targets a saved or Shared build, or a pasted share code.');
      await ctx.click('.up-target-trigger', { pauseMs: 160, after: 380 });
      await waitSel(ctx, '.up-target-panel');
      await ctx.callout('.up-target-panel', 'Saved, Shared or Paste');
      await sleep(1150);
      await ctx.clearCallout();
      await ctx.click(loc(ctx, '.up-target-option', 'Endgame'), { pauseMs: 180, after: 450 });
      await waitSel(ctx, '.up-diff');
      await waitSel(ctx, '.up-sticky');
      await ctx.caption('Before → after diffs group by slot, with presets, costs and selected counts.');
      await ctx.callout('.up-diff', 'Grouped Before → After diff');
      await sleep(1550);
      await ctx.clearCallout();
      await ctx.click(loc(ctx, '.up-preset', 'All'), { pauseMs: 130, after: 260 });
      await ctx.click('[data-testid="upgrade-apply-primary"]', { pauseMs: 150, after: 380 });
      await waitSel(ctx, '[role="dialog"]');
      await sleep(260);
      await ctx.click(ctx.page.locator('[role="dialog"] button').filter({ hasText: /Apply \d+ changes/ }).last(), { pauseMs: 150, after: 420 });
      await waitSel(ctx, '[data-testid="on-target-panel"]');
      await sleep(420);
      await ctx.caption('Apply the full target: the <em>Target reached</em> panel confirms what changed.');
      await ctx.callout('[data-testid="on-target-panel"]', 'Target reached');
      await sleep(1900);
      await ctx.clearCallout();
    },
  },

  /** Playbook compact sheet -> export menu; mobile mention. */
  'w-playbook': {
    topic: 'Playbook',
    run: async (ctx) => {
      await ctx.reset('/build/demo_hk_end/playbook', 650);
      await waitSel(ctx, '.pb-toolbar');
      await waitSel(ctx, '.plan-page-sheet');
      await sleep(450);
      await ctx.markIn();
      await ctx.caption('Playbook prints the build as a <em>Compact</em> or <em>Full</em> sheet with check-offs.');
      await ctx.callout('.pb-toolbar', 'Compact / Full presets');
      await sleep(1300);
      await ctx.clearCallout();
      await ctx.caption('On phones: compact toolbar, pager and Options sheet. Export HTML, Markdown, JSON or a bundle.');
      await ctx.click('.pb-export-btn', { pauseMs: 160, after: 420 });
      await waitSel(ctx, '.pb-export-sheet');
      await ctx.callout('.pb-export-sheet', 'Export options');
      await sleep(1950);
      await ctx.clearCallout();
    },
  },

  /** Codex hover trait preview + lean drawer, then Data trust dashboard. */
  'w-codex': {
    topic: 'Codex',
    run: async (ctx) => {
      await ctx.reset('/codex', 650);
      await waitSel(ctx, '.codex-creature-row');
      await sleep(450);
      await ctx.markIn();
      await ctx.caption('Codex: 1,362 creatures with stats, traits and source labels.');
      await ctx.callout('.codex-creature-grid', 'Creature stat grid');
      await sleep(1000);
      await ctx.clearCallout();
      await ctx.point('.codex-creature-row .codex-creature-trait >> nth=0', { pauseMs: 340 });
      await waitSel(ctx, '.codex-trait-preview');
      await ctx.caption('Hover a trait for the passive preview right below the row.');
      await ctx.callout('.codex-trait-preview', 'Hover trait preview');
      await sleep(1400);
      await ctx.clearCallout();
      await ctx.page.mouse.move(40, 520);
      await sleep(160);
      await ctx.click('.codex-creature-open >> nth=0', { pauseMs: 160, after: 420 });
      await waitSel(ctx, '.codex-drawer');
      await ctx.caption('Open any row for the lean drawer: stats, trait, usage and sources.');
      await ctx.callout('.codex-drawer', 'Lean entry drawer');
      await sleep(1500);
      await ctx.clearCallout();
      await pressEsc(ctx);
      await sleep(160);
      await ctx.caption('The <em>Data</em> tab adds a trust dashboard: sources, coverage and gaps.');
      await ctx.goto('/codex?tab=data&dataView=overview', '.data-overview', 480);
      await ctx.callout('.data-overview', 'Data trust dashboard');
      await sleep(1550);
      await ctx.clearCallout();
    },
  },

  /** Settings hub: Sim defaults -> Storage & backup. */
  'w-settings': {
    topic: 'Settings',
    run: async (ctx) => {
      await ctx.reset('/settings?section=sim', 650);
      await waitSel(ctx, '.settings-content');
      await sleep(420);
      await ctx.markIn();
      await ctx.caption('Settings hub: Sim & replay defaults, Optimize, Playbook, Advisor and Compare.');
      await ctx.callout('.settings-content', 'Sim & replay defaults');
      await sleep(1150);
      await ctx.clearCallout();
      await ctx.caption('<em>Storage &amp; backup</em> exports builds and preferences; no account needed.');
      await ctx.click(loc(ctx, '.settings-rail-btn', 'Storage & backup'), { pauseMs: 150, after: 440 });
      await waitSel(ctx, '.settings-data-table');
      await ctx.callout('.settings-content', 'Storage & backup');
      await sleep(1400);
      await ctx.clearCallout();
    },
  },

  /** Shared tab with sample approved/pending fixture records + votes. */
  'w-shared': {
    topic: 'Shared · sample data',
    run: async (ctx) => {
      await installSharedFixtures(ctx.page);
      await ctx.reset('/?tab=shared', 650);
      await waitSel(ctx, '.shared-row', 15000);
      await sleep(800);
      await ctx.markIn();
      await ctx.caption('Shared lists approved builds with reaction votes, tags and saved copies.');
      await ctx.callout('.hl-shared-table', 'Approved builds (sample data)');
      await sleep(1800);
      await ctx.clearCallout();
      await ctx.caption('The <em>In review</em> queue shows pending submissions before approval.');
      await ctx.click(loc(ctx, '.shared-segment', 'In review'), { pauseMs: 160, after: 420 });
      await waitSel(ctx, '.hl-pending-row', 15000);
      await ctx.callout('.hl-pending-table', 'In review (sample data)');
      await sleep(2050);
      await ctx.clearCallout();
      await removeSharedFixtures(ctx.page);
    },
  },

  /** Submit: preview step with readiness + simulated evidence. */
  'w-submit': {
    topic: 'Submit',
    run: async (ctx) => {
      await ctx.reset('/build/demo_hk_end/submit', 650);
      await waitSel(ctx, '.submit-main');
      await ctx.page.fill('#submit-credit', 'AtlasDemo');
      await ctx.page.selectOption('#submit-era', 'guilds');
      await ctx.page.fill('#submit-summary', 'Six Asura fusions stack Pyre and Sword Dance for fast endgame clears.');
      await ctx.page.fill('#submit-strategy', 'Open with Asura Bonebreaker to spread Pyre, then let the fused Asura line chain Sword Dance procs into Flame Lash spell gems. Keep party order so the fastest attackers act first and Shadow Reaper cleans up survivors with Revenant Toll.');
      await ctx.click(loc(ctx, '.submit-step-controls button', 'Next'), { pauseMs: 120, after: 500 });
      await sleep(450);
      await ctx.markIn();
      await ctx.caption('Submit builds a public card, readiness checks and simulated evidence.');
      await ctx.callout('.submit-main', 'Preview & simulated evidence');
      await sleep(1450);
      await ctx.clearCallout();
      await ctx.caption('Send directly to review; status starts as <em>In review</em>.');
      await ctx.callout('.submit-rail', 'Readiness rail');
      await sleep(1550);
      await ctx.clearCallout();
    },
  },
};
