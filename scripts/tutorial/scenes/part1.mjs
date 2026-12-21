/** Chapters 1–3: Start here, Builds & Atlas guides, Inside an Atlas guide. */

const cap = async (ctx, html, sec) => { await ctx.caption(html); await ctx.wait(sec); };

const GUIDE = '/guides/hell-knight-infernal-vanguard/endgame';

export const PART1 = {
  /** Fast opening montage across every major screen (hook). */
  'c1-hook': {
    topic: 'Atlas builds',
    async run(ctx) {
      await ctx.reset('/', 600);
      ctx.markIn();
      await ctx.topic('Atlas builds');
      await ctx.caption('12 curated Atlas guides. <em>60 stage snapshots.</em>');
      await ctx.goto('/?tab=guides', '.atlas-row', 250);
      await ctx.wait(1.15);
      await ctx.point('.atlas-row:nth-child(4) .atlas-row-name', { steps: 10, pauseMs: 80 });
      await ctx.wait(0.15);
      await ctx.topic('Workbench');
      await ctx.caption('Edit every slot, fusion, artifact and gem.');
      await ctx.goto('/build/demo_hk_mid', '.wb-slot:visible', 280);
      await ctx.wait(1.0);
      await ctx.point('.wb-slot:visible >> nth=1', { steps: 10, pauseMs: 60 });
      await ctx.wait(0.15);
      await ctx.topic('Numbers');
      await ctx.caption('Simulate modeled fights across <em>708 scenarios</em>.');
      await ctx.goto('/build/demo_hk_end/numbers', '.numbers-page, main', 320);
      await ctx.wait(1.15);
      await ctx.point('.num-metrics, .numbers-metrics, h2', { steps: 8, pauseMs: 60 }).catch(() => {});
      await ctx.wait(0.1);
      await ctx.topic('Optimize');
      await ctx.caption('Search better builds with the optimizer.');
      await ctx.goto('/build/demo_hk_mid/optimize', '.opt-runbar', 300);
      await ctx.wait(1.05);
      await ctx.point('.opt-runbar-action button', { steps: 10, pauseMs: 80 });
      await ctx.wait(0.1);
      await ctx.topic('Compare');
      await ctx.caption('Compare three builds side by side.');
      await ctx.goto('/compare', '.compare-tray, main', 420);
      await ctx.wait(1.55);
      await ctx.point('button:has-text("Compare my saved builds"), .compare-tray', { steps: 10, pauseMs: 80 });
      await ctx.topic('Playbook');
      await ctx.caption('Print a <em>70-page Playbook</em>.');
      await ctx.goto('/build/demo_hk_end/playbook', '.playbook-page', 420);
      await ctx.wait(1.45);
      await ctx.point('.pb-sheet, .pb-pager', { steps: 8, pauseMs: 80 }).catch(() => {});
      await ctx.topic('Codex');
      await ctx.caption('Look up 1,362 creatures and 747 spells.');
      await ctx.goto('/codex', '.codex-tab', 280);
      await ctx.wait(1.1);
      await ctx.point('.codex-row', { steps: 10, pauseMs: 80 });
      await ctx.wait(0.1);
      await ctx.topic('Data');
      await ctx.caption('See where every record comes from.');
      await ctx.goto('/data', '.page-head', 280);
      await ctx.wait(1.1);
      await ctx.point('.page-head', { steps: 8, pauseMs: 80 });
      await ctx.topic('Submit');
      await ctx.caption('Then submit a build for owner review.');
      await ctx.goto('/submit', '.submit-source-tab', 300);
      await ctx.wait(1.15);
    },
  },

  /** First look at Home with four real saved builds. */
  'c1-home': {
    topic: 'Builds',
    async run(ctx) {
      await ctx.reset('/', 700);
      ctx.markIn();
      await cap(ctx, 'Four real builds saved <em>on this device</em> — no account needed.', 3.0);
      await ctx.point('.build-card[data-build-id="demo_hk_end"] .build-card-title', { steps: 16, pauseMs: 100 });
      await ctx.callout('.build-card[data-build-id="demo_hk_end"] .build-party', 'Real party · 6 slots');
      await cap(ctx, 'Every row shows spec, legality, relics and a real party strip.', 3.1);
      await ctx.clearCallout();
      await ctx.point('.build-card[data-build-id="demo_hk_end"] .home-playbook-link', { steps: 12, pauseMs: 100 });
      await cap(ctx, 'Jump straight to Playbook, Numbers or the Workbench.', 2.8);
      await ctx.point('.home-tutorial-card', { steps: 12, pauseMs: 120 });
      await ctx.callout('.home-tutorial-card', 'Feature Tour 4:30 · Complete 12:50');
      await ctx.wait(0.8);
    },
  },

  /** Saved builds rows/cards/filters. */
  'c2-saved': {
    topic: 'Builds',
    async run(ctx) {
      await ctx.reset('/', 700);
      ctx.markIn();
      await cap(ctx, 'Saved builds is home. Rows stay compact: spec, legality, slots, relics.', 3.2);
      await ctx.point('.build-card[data-build-id="demo_hk_mid"] .build-row-sub', { steps: 16, pauseMs: 120 });
      await ctx.callout('.build-card[data-build-id="demo_hk_mid"] .build-row-sub', 'Legality + slots + Atlas origin');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.point('.home-view-btn >> nth=1', { click: true, steps: 14, after: 450 });
      await cap(ctx, 'Cards view packs two builds per row with party names.', 2.6);
      await ctx.point('.build-list.view-cards .build-card >> nth=1', { steps: 12, pauseMs: 120 });
      await ctx.point('.home-view-btn >> nth=0', { click: true, steps: 12, after: 450 });
      await ctx.point('.home-filters-btn', { click: true, steps: 10, after: 420 });
      await cap(ctx, 'Sort, filter by specialization or legality, or search creatures.', 3.0);
      await ctx.point('.home-filters-pop select >> nth=1', { steps: 12, pauseMs: 100 });
      await ctx.callout('.home-filters-pop', 'Specialization · Legality');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.point('.home-filters-btn', { click: true, steps: 8, after: 300 });
    },
  },

  /** Row overflow menu: duplicate, export, delete confirmation. */
  'c2-menu': {
    topic: 'Builds',
    async run(ctx) {
      await ctx.reset('/', 700);
      ctx.markIn();
      await ctx.caption('Every row has a quick menu: Submit for review, Share, Optimize, Upgrade, Compare.');
      await ctx.click('.build-card[data-build-id="demo_hk_mid"] .card-menu-trigger', { steps: 18, after: 500 });
      await ctx.callout('.card-menu-pop', 'Submit · Share · Optimize · Upgrade · Compare');
      await ctx.wait(2.4);
      await ctx.clearCallout();
      await ctx.point('.card-menu-pop .home-upgrade-link', { steps: 12, pauseMs: 120 });
      await cap(ctx, 'Duplicate, export JSON or delete — deleting asks first.', 3.0);
      await ctx.point('.card-menu-pop .card-menu-item:has-text("Duplicate")', { click: true, steps: 10, after: 650 });
      await ctx.wait(0.5);
      await ctx.point('.build-card:first-child .card-menu-trigger', { click: true, steps: 12, after: 450 });
      await ctx.point('.build-card:first-child .card-menu-item.is-danger', { click: true, steps: 10, after: 550 });
      await ctx.callout('.modal-card', 'Delete asks first');
      await cap(ctx, 'Nothing leaves this browser unless you share or submit it.', 2.5);
      await ctx.clearCallout();
      await ctx.point('.modal-card button:has-text("Cancel")', { click: true, steps: 12, after: 350 });
    },
  },

  /** Import modal. */
  'c2-import': {
    topic: 'Builds',
    async run(ctx) {
      await ctx.reset('/', 700);
      ctx.markIn();
      await ctx.caption('Import a share code, a share link or an exported <code>.atlas.json</code> file.');
      await ctx.click('.home-import-btn', { steps: 18, after: 550 });
      await ctx.point('.import-textarea', { steps: 10, pauseMs: 100 });
      await ctx.callout('.import-drop', 'Drop a file or browse');
      await ctx.wait(2.2);
      await ctx.clearCallout();
      await cap(ctx, 'Paste, drop a file or browse — Atlas validates and opens the build.', 3.0);
      await ctx.point('.import-textarea', { steps: 10, pauseMs: 120 });
      await ctx.point('.modal-card button:has-text("Cancel")', { click: true, steps: 12, after: 450 });
      await cap(ctx, 'Saved builds stay on this device. No accounts. No tracking.', 2.6);
      await ctx.point('.footer-meta', { steps: 12, pauseMs: 120 });
    },
  },

  /** Atlas builds tab, filters, search. */
  'c2-guides-tab': {
    topic: 'Atlas builds',
    async run(ctx) {
      await ctx.reset('/', 700);
      ctx.markIn();
      await ctx.caption('<em>Atlas builds</em>: 12 curated guides with 60 stage snapshots.');
      await ctx.click('.home-tab-guides', { steps: 16, after: 500 });
      await ctx.point('.atlas-row .atlas-row-name >> nth=0', { steps: 14, pauseMs: 100 });
      await ctx.wait(0.5);
      await cap(ctx, 'Each row shows spec, difficulty, evidence and stage coverage.', 3.0);
      await ctx.callout('.atlas-row .lib-row-main >> nth=0', 'Atlas curated · evidence · 5 stages');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.point('.home-filters-btn', { click: true, steps: 12, after: 450 });
      await cap(ctx, 'Filter by specialization, stage, difficulty or tag.', 3.2);
      await ctx.point('.home-filters-pop select >> nth=1', { steps: 12, pauseMs: 100 });
      await ctx.point('.home-filters-btn', { click: true, steps: 8, after: 320 });
      await cap(ctx, 'Search narrows instantly — try <em>hell</em>.', 2.6);
      await ctx.typeInto('.home-search input', 'hell', { delay: 55, after: 450 });
      await ctx.point('.atlas-row .atlas-view-link >> nth=0', { steps: 14, pauseMs: 140 });
      await ctx.callout('.atlas-list', '2 Hell Knight guides');
      await ctx.wait(1.4);
    },
  },

  /** Guide header + stepper overview. */
  'c3-top': {
    topic: 'Atlas guide',
    async run(ctx) {
      await ctx.reset(GUIDE, 800);
      await ctx.page.waitForSelector('.guide-page', { timeout: 8000 });
      ctx.markIn();
      await cap(ctx, '<em>Hell Knight — Infernal Vanguard</em>: an Atlas curated guide.', 2.8);
      await ctx.point('.guide-title-row', { steps: 16, pauseMs: 100 });
      await ctx.callout('.guide-head-meta', 'Evidence · revision · curator · known model gaps');
      await cap(ctx, 'Header states evidence, revision, curator and known model gaps.', 3.4);
      await ctx.clearCallout();
      await ctx.point('.guide-stepper', { steps: 14, pauseMs: 120 });
      await cap(ctx, 'Five stages run Early → Endgame. Each one is a complete snapshot.', 3.2);
      await ctx.callout('.guide-stepper', 'Early → Mid → Late → Gate → Endgame');
      await ctx.wait(1.0);
    },
  },

  /** Stepper stage switching. */
  'c3-stepper': {
    topic: 'Atlas guide',
    async run(ctx) {
      await ctx.reset(GUIDE, 800);
      await ctx.page.waitForSelector('.guide-stepper', { timeout: 8000 });
      ctx.markIn();
      await ctx.caption('Jump stages with the stepper — loadout, rules and commentary update.');
      await ctx.click('.guide-stepper a.guide-step >> nth=3', { steps: 18, after: 650 });
      await ctx.wait(0.4);
      await cap(ctx, 'Stage caps are planning envelopes, not game restrictions.', 2.6);
      await ctx.callout('.guide-stepper', 'Gate of the Gods · RD 240–414');
      await ctx.wait(1.6);
    },
  },

  /** Stage loadout: slots, artifacts, gems. */
  'c3-loadout': {
    topic: 'Atlas guide',
    async run(ctx) {
      await ctx.reset(GUIDE, 800);
      await ctx.page.waitForSelector('.guide-slot', { timeout: 8000 });
      ctx.markIn();
      await ctx.caption('Every stage lists the full loadout: creature, fusion, artifact and gems.');
      await ctx.scrollToText('Stage loadout', 'center', 800);
      await ctx.point('.guide-slot >> nth=0', { steps: 16, pauseMs: 120 });
      await cap(ctx, 'Each slot shows base stats, fusion partner and the artifact plan.', 3.2);
      await ctx.scrollToSel('.guide-slot-artifact >> nth=0', 'center', 750);
      await ctx.callout('.guide-slot-artifact >> nth=0', 'Artifact plan');
      await ctx.wait(0.6);
      await ctx.clearCallout();
      await cap(ctx, 'Stat slots, trick slots, Artifact trait, Spell slot — all named.', 3.0);
      await ctx.point('.guide-slot-artifact .guide-art-grid >> nth=0', { steps: 12, pauseMs: 120 });
      await ctx.scrollToSel('.guide-slot-artifact >> nth=1', 'center', 750);
      await cap(ctx, 'Spell Gems show the exact spell, tier and properties per slot.', 3.0);
      await ctx.point('.guide-slot-artifact >> nth=1', { steps: 12, pauseMs: 120 });
    },
  },

  /** Team rules + upgrade summary. */
  'c3-rules': {
    topic: 'Atlas guide',
    async run(ctx) {
      await ctx.reset(GUIDE, 800);
      await ctx.page.waitForSelector('.guide-team-grid', { timeout: 8000 });
      ctx.markIn();
      await ctx.caption('Team rules summarizes the specialization, perks, Anointments, Relics, cards and guilds.');
      await ctx.scrollToText('Team rules', 'start', 800);
      await ctx.wait(0.2);
      await ctx.callout('.guide-team-grid', 'Team rules at a glance');
      await ctx.wait(2.4);
      await ctx.clearCallout();
      await cap(ctx, 'Upgrade priorities turn the previous stage into an actionable plan.', 3.2);
      await ctx.scrollToText('Upgrade from', 'center', 800);
      await ctx.point('.guide-upgrade-list >> nth=0', { steps: 14, pauseMs: 120 });
      await ctx.callout('.guide-upgrade-list >> nth=0', 'Upgrade priorities');
      await cap(ctx, 'Then the page drops into the full stage loadout and pick order.', 2.6);
    },
  },

  /** Commentary, evidence and acquisition. */
  'c3-commentary': {
    topic: 'Atlas guide',
    async run(ctx) {
      await ctx.reset(GUIDE, 800);
      await ctx.page.waitForSelector('.guide-commentary-grid', { timeout: 8000 });
      ctx.markIn();
      await ctx.caption('How to play covers turn order, macros, stat priorities and matchups.');
      await ctx.scrollToText('How to play', 'start', 850);
      await ctx.callout('.guide-commentary-grid', 'Turn order · macros · matchups');
      await ctx.wait(2.4);
      await ctx.clearCallout();
      await cap(ctx, 'Weaknesses, gates and mandatory pieces are spelled out.', 2.7);
      await ctx.scrollToSel('.guide-commentary-grid', 'center', 750);
      await ctx.point('.guide-commentary-grid', { steps: 14, pauseMs: 120 });
      await cap(ctx, 'Evidence & known model gaps show how far the simulator backs each claim.', 3.2);
      await ctx.scrollToText('Evidence & known model gaps', 'start', 850);
      await ctx.callout('.guide-evidence-top', 'Verification + engine support');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await cap(ctx, 'Acquisition route and shopping list close every guide.', 2.4);
      await ctx.scrollToText('Acquisition route', 'start', 850);
      await ctx.point('.guide-acq-table, .guide-acq, .guide-body', { steps: 14, pauseMs: 120 }).catch(() => {});
    },
  },

  /** Save stage + actions. */
  'c3-save': {
    topic: 'Atlas guide',
    async run(ctx) {
      await ctx.reset(GUIDE, 800);
      await ctx.page.waitForSelector('.guide-save-stage', { timeout: 8000 });
      ctx.markIn();
      await ctx.caption('Save stage copies this snapshot into <em>Saved builds</em> on your device.');
      await ctx.click('.guide-save-stage', { steps: 18, after: 750 });
      await ctx.callout('.guide-banner-saved', 'Saved copy · open Edit, Numbers, Playbook or Upgrade');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.point('.guide-action-bar .guide-save-stage', { steps: 8, pauseMs: 80 });
      await cap(ctx, 'Save & open Edit, Numbers or Playbook — or copy the whole stage.', 2.9);
      await ctx.point('.guide-action-bar button:has-text("Save & open Numbers")', { steps: 18, pauseMs: 140 });
      await cap(ctx, 'Upgrade my build walks a saved build to the next Atlas stage.', 2.5);
      await ctx.point('.guide-action-bar button:has-text("Upgrade my build")', { steps: 14, pauseMs: 140 });
    },
  },
};
