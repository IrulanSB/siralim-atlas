/**
 * v4.0.0 tutorial walkthrough scenes (one short cut, ~96 s).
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
      await sleep(300);
      await ctx.callout('.hl-saved-table', 'Local saved builds');
      await ctx.point('.hl-saved-row[data-build-id="demo_hk_end"] .hl-name-link', { pauseMs: 550 });
      await sleep(1650);
      await ctx.clearCallout();
      await ctx.caption('<em>Ctrl+K</em> opens the command center: pages, builds, Codex entries and actions.');
      await ctx.page.keyboard.press('Control+K');
      await waitSel(ctx, '.cmdk-panel');
      await ctx.page.keyboard.type('compare', { delay: 45 });
      await sleep(550);
      await ctx.callout('.cmdk-panel', 'Command center');
      await sleep(2350);
      await ctx.clearCallout();
      await pressEsc(ctx);
      await sleep(250);
    },
  },

  /** Workbench roster, docked fusion picker preview, inline gear, Setup perks, Team. */
  'w-workbench': {
    topic: 'Workbench',
    run: async (ctx) => {
      await ctx.reset('/build/demo_hk_end', 650);
      await waitSel(ctx, '.wb-row');
      await waitSel(ctx, '.wb-row [data-trait-slot="fused"]');
      await ctx.markIn();
      await ctx.caption('The roster shows six slots with <em>innate</em>, <em>fused</em> and <em>artifact</em> traits.');
      await ctx.callout('.wb-roster', 'Party roster');
      await sleep(550);
      await ctx.clearCallout();
      await ctx.point('.wb-row[data-slot-index="0"] [data-trait-slot="fused"]', { click: true, pauseMs: 180, after: 550 });
      await waitSel(ctx, '.dp-controls');
      await ctx.caption('Trait slots open the <em>docked picker</em> with a live fusion preview.');
      await sleep(200);
      await ctx.typeInto('.dp-search input', 'asura', { delay: 40 });
      await sleep(300);
      await ctx.point('.dp-row >> nth=0', { pauseMs: 380 });
      await sleep(520);
      await ctx.callout('.wb-dock', 'Docked picker — live preview');
      await sleep(1300);
      await ctx.clearCallout();
      await ctx.click('.dp-close', { pauseMs: 140, after: 450 });
      await ctx.page.waitForSelector('.dp-controls', { state: 'detached', timeout: 8000 }).catch(() => {});
      await sleep(120);

      await ctx.caption('Open gear inline for artifact, Nether, spell gems and notes.');
      await ctx.point('.wb-row[data-slot-index="0"] .wb-row-more-btn', { click: true, pauseMs: 180, after: 550 });
      await waitSel(ctx, '.wb-row-more');
      await ctx.callout('.wb-row-more', 'Inline gear panel');
      await sleep(1300);
      await ctx.clearCallout();
      await ctx.point('.wb-row[data-slot-index="0"] .wb-row-more-btn', { click: true, pauseMs: 140, after: 450 });

      await ctx.caption('<em>Setup</em> edits the specialization, perk ranks and Anointments on one screen.');
      await ctx.click(loc(ctx, '.wb-mode-btn', 'Setup'), { pauseMs: 180, after: 600 });
      await waitSel(ctx, '.setup-perk-list');
      await ctx.callout('.setup-perks', 'Perk editor');
      await sleep(1300);
      await ctx.clearCallout();

      await ctx.caption('<em>Team</em> plans Relics, Cards, Guilds and notes.');
      await ctx.click(loc(ctx, '.wb-mode-btn', 'Team'), { pauseMs: 180, after: 650 });
      await waitSel(ctx, '.teamw');
      await sleep(120);
      await ctx.callout('.teamw', 'Team planning');
      await sleep(1100);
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
      await sleep(2200);
      await ctx.clearCallout();
      await ctx.caption('<em>Run overrides</em> checks a suggested benchmark ladder from target pack to anchor depth.');
      await ctx.click('.numbers-settings-trigger', { pauseMs: 200, after: 500 });
      await waitSel(ctx, '.numbers-overrides-drawer');
      await sleep(850);
      await ctx.callout('.numbers-ladder-section', 'Suggested benchmark ladder');
      await sleep(2300);
      await ctx.clearCallout();
      await sleep(200);
    },
  },

  /** Replay route: play through the simulated turn. */
  'w-replay': {
    topic: 'Replay',
    run: async (ctx) => {
      await ctx.reset('/build/demo_hk_end/replay', 650);
      await waitSel(ctx, '.replay-ctl-play');
      await sleep(400);
      await ctx.markIn();
      await ctx.caption('Replay walks the simulated turn event by event.');
      await ctx.callout('.replay-arena', 'Replay stage');
      await ctx.click('.replay-ctl-play', { pauseMs: 180, after: 450 });
      await sleep(950);
      await ctx.click(loc(ctx, '.replay-speed-btn', '2×'), { pauseMs: 160, after: 300 });
      await sleep(1500);
      await ctx.clearCallout();
      await ctx.caption('Scrub events, switch turns and compare Expected, Best and Worst runs.');
      await sleep(1100);
    },
  },

  /** Compare arena board + details drawer. */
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
      await ctx.caption('Compare scores saved builds against auto-picked scenarios.');
      await ctx.callout('.compare-verdict-banner', 'Arena verdict');
      await sleep(1700);
      await ctx.clearCallout();
      await ctx.caption('<em>Details</em> explains the verdict, tradeoffs and coverage behind it.');
      await ctx.click(ctx.page.locator('button[aria-label="Open comparison details"]').first(), { pauseMs: 180, after: 600 });
      await waitSel(ctx, '.compare-details-drawer');
      await ctx.callout('.compare-details-drawer', 'Comparison details');
      await sleep(2500);
      await ctx.clearCallout();
    },
  },

  /** Optimize: config -> run -> Q44 live stage -> results. */
  'w-optimize': {
    topic: 'Optimize',
    run: async (ctx) => {
      await ctx.reset('/build/demo_pyro_end/optimize', 650);
      await waitSel(ctx, '.opt-runbar');
      await sleep(150);
      await ctx.markIn();
      await ctx.caption('Optimize: pick a goal, a candidate pool and what may change.');
      await ctx.callout('.opt-config', 'Goal, pool & change rules');
      await sleep(420);
      await ctx.clearCallout();
      await ctx.click(loc(ctx, '.opt-preset-row button', 'Safe'), { pauseMs: 130, after: 220 });
      await ctx.click('button.opt-pool-card', { pauseMs: 150, after: 320 });
      await waitSel(ctx, '.cnp-modal .cnp-row');
      await sleep(100);
      await ctx.click(loc(ctx, '.cnp-row', 'Efreet family'), { pauseMs: 150, after: 220 });
      await ctx.click(loc(ctx, '.cnp-foot-actions button', 'Done'), { pauseMs: 130, after: 260 });
      await ctx.page.waitForSelector('.cnp-modal', { state: 'detached', timeout: 10000 });
      // Narrow the move set so the real background job finishes during the shot.
      await ctx.click(loc(ctx, '.opt-moves-section .link-btn', 'None'), { pauseMs: 110, after: 150 });
      for (const label of ['Party order', 'Spell Gems']) {
        await ctx.page.locator('.opt-move').filter({ hasText: label }).locator('input').check();
        await sleep(60);
      }
      await ctx.caption('Run it: the <em>Q44 Phase Pipeline</em> live stage tracks every worker phase.');
      await ctx.page.locator('.opt-runbar-action button').filter({ hasText: /Run optimizer/i }).first().click();
      await waitSel(ctx, '.opt-live-panel', 10000);
      await sleep(320);
      await ctx.callout('.opt-live-panel', 'Q44 Phase Pipeline — live stage');
      // Wait for the real run to finish (the results panel replaces the live stage).
      await ctx.page.waitForFunction(() => {
        const res = document.querySelector('.opt-results');
        return !!res && !!document.querySelector('.opt-outcome-block') && !document.querySelector('.opt-live-panel');
      }, null, { timeout: 45000 }).catch(() => {});
      await ctx.clearCallout();
      await sleep(120);
      await ctx.caption('Results show before/after metrics and the resulting party.');
      await ctx.callout('.opt-outcome-block', 'Before → after');
      await sleep(1700);
      await ctx.clearCallout();
    },
  },

  /** Upgrade: target combobox -> saved target diff. */
  'w-upgrade': {
    topic: 'Upgrade',
    run: async (ctx) => {
      await ctx.reset('/build/demo_hk_mid/upgrade', 650);
      await waitSel(ctx, '.up-target-trigger');
      await sleep(350);
      await ctx.markIn();
      await ctx.caption('Upgrade targets a saved or Shared build, or a pasted share code.');
      await ctx.click('.up-target-trigger', { pauseMs: 180, after: 450 });
      await waitSel(ctx, '.up-target-panel');
      await ctx.callout('.up-target-panel', 'Saved, Shared or Paste');
      await sleep(1500);
      await ctx.clearCallout();
      await ctx.click(loc(ctx, '.up-target-option', 'Endgame'), { pauseMs: 200, after: 550 });
      await waitSel(ctx, '.up-diff');
      await waitSel(ctx, '.up-sticky');
      await ctx.caption('Before → after diffs group by slot, with presets, costs and selected counts.');
      await ctx.callout('.up-diff', 'Before → after diff');
      await sleep(2700);
      await ctx.clearCallout();
    },
  },

  /** Playbook compact sheet -> export menu. */
  'w-playbook': {
    topic: 'Playbook',
    run: async (ctx) => {
      await ctx.reset('/build/demo_hk_end/playbook', 650);
      await waitSel(ctx, '.pb-toolbar');
      await waitSel(ctx, '.plan-page-sheet');
      await sleep(500);
      await ctx.markIn();
      await ctx.caption('Playbook prints the build as a <em>Compact</em> or <em>Full</em> sheet with check-offs.');
      await ctx.callout('.pb-toolbar', 'Compact / Full presets');
      await sleep(1500);
      await ctx.clearCallout();
      await ctx.caption('Export HTML, Markdown, build JSON or a Playbook bundle.');
      await ctx.click('.pb-export-btn', { pauseMs: 180, after: 500 });
      await waitSel(ctx, '.pb-export-sheet');
      await ctx.callout('.pb-export-sheet', 'Export options');
      await sleep(2300);
      await ctx.clearCallout();
    },
  },

  /** Codex creature grid + drawer, then Data trust dashboard. */
  'w-codex': {
    topic: 'Codex',
    run: async (ctx) => {
      await ctx.reset('/codex', 650);
      await waitSel(ctx, '.codex-creature-open');
      await sleep(500);
      await ctx.markIn();
      await ctx.caption('Codex: 1,362 creatures with stats, traits and source labels.');
      await ctx.callout('.codex-creature-grid', 'Creature stat grid');
      await sleep(1600);
      await ctx.clearCallout();
      await ctx.click('.codex-creature-open >> nth=0', { pauseMs: 180, after: 500 });
      await waitSel(ctx, '.codex-drawer');
      await ctx.caption('Open any row for stats, trait text and acquisition sources.');
      await ctx.callout('.codex-drawer', 'Entry details');
      await sleep(1900);
      await ctx.clearCallout();
      await pressEsc(ctx);
      await sleep(250);
      await ctx.caption('The <em>Data</em> tab adds a trust dashboard: sources, coverage and gaps.');
      await ctx.goto('/codex?tab=data&dataView=overview', '.data-overview', 550);
      await ctx.callout('.data-overview', 'Data trust dashboard');
      await sleep(1750);
      await ctx.clearCallout();
    },
  },

  /** Settings hub: Sim defaults -> Storage & backup. */
  'w-settings': {
    topic: 'Settings',
    run: async (ctx) => {
      await ctx.reset('/settings?section=sim', 650);
      await waitSel(ctx, '.settings-content');
      await sleep(450);
      await ctx.markIn();
      await ctx.caption('Settings hub: Sim & replay defaults, Optimize, Playbook, Advisor and Compare.');
      await ctx.callout('.settings-content', 'Sim & replay defaults');
      await sleep(1300);
      await ctx.clearCallout();
      await ctx.caption('<em>Storage &amp; backup</em> exports builds and preferences; no account needed.');
      await ctx.click(loc(ctx, '.settings-rail-btn', 'Storage & backup'), { pauseMs: 160, after: 500 });
      await waitSel(ctx, '.settings-data-table');
      await ctx.callout('.settings-content', 'Storage & backup');
      await sleep(1500);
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
      await sleep(900);
      await ctx.markIn();
      await ctx.caption('Shared lists approved builds with reaction votes, tags and saved copies.');
      await ctx.callout('.hl-shared-table', 'Approved builds (sample data)');
      await sleep(1900);
      await ctx.clearCallout();
      await ctx.caption('The <em>In review</em> queue shows pending submissions before approval.');
      await ctx.click(loc(ctx, '.shared-segment', 'In review'), { pauseMs: 180, after: 450 });
      await waitSel(ctx, '.hl-pending-row', 15000);
      await ctx.callout('.hl-pending-table', 'In review (sample data)');
      await sleep(2100);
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
      await ctx.page.fill('#submit-strategy', 'Open with Asura Bonebreaker to spread Pyre, then let the fused Asura line chain Sword Dance procs into Flame Lash spell gems. Keep party order so the fastest attackers act first and Shadow Reaper cleans up survivors.');
      await ctx.click(loc(ctx, '.submit-step-controls button', 'Next'), { pauseMs: 140, after: 550 });
      await sleep(500);
      await ctx.markIn();
      await ctx.caption('Submit builds a public card, readiness checks and simulated evidence.');
      await ctx.callout('.submit-main', 'Preview & simulated evidence');
      await sleep(1500);
      await ctx.clearCallout();
      await ctx.caption('Send directly to review; status starts as <em>In review</em>.');
      await ctx.callout('.submit-rail', 'Readiness');
      await sleep(1600);
      await ctx.clearCallout();
    },
  },
};
