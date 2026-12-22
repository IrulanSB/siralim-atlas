/** Part 1 — Start here, Builds & Shared. */

const cap = async (ctx, html, sec) => { await ctx.caption(html); await ctx.wait(sec); };

export const PART1 = {
  /** Fast opening montage across every major screen (hook). */
  'c1-hook': {
    topic: 'Siralim Atlas',
    async run(ctx) {
      await ctx.reset('/', 500);
      ctx.markIn();
      await ctx.topic('Siralim Atlas');
      await ctx.caption('Plan a party. Test the fight. <em>Print the Playbook.</em>');
      await ctx.wait(0.55);
      await ctx.point('.build-card[data-build-id="demo_hk_end"] .build-card-title', { steps: 8, pauseMs: 50 }).catch(() => {});

      await ctx.topic('Workbench');
      await ctx.caption('One unified Workbench: sheet, traits, fusions and gear.');
      await ctx.goto('/build/demo_hk_end', '.wb-roster', 260);
      await ctx.wait(0.55);
      await ctx.point('.wb-row[data-slot-index="0"] .wb-tslot.is-fused', { steps: 8, pauseMs: 50 }).catch(() => {});

      await ctx.topic('Numbers');
      await ctx.caption('Numbers simulates modeled fights — then replays them.');
      await ctx.goto('/build/demo_hk_end/numbers', '.numbers-page', 320);
      await ctx.wait(0.55);
      await ctx.point('.numbers-hero-tile >> nth=0', { steps: 8, pauseMs: 50 }).catch(() => {});

      await ctx.topic('Compare');
      await ctx.caption('Compare three builds on an arena verdict board.');
      await ctx.goto('/compare', '.compare-arena-board', 380);
      await ctx.wait(0.6);
      await ctx.point('.compare-arena-col-title >> nth=0', { steps: 8, pauseMs: 50 }).catch(() => {});

      await ctx.topic('Optimize');
      await ctx.caption('The optimizer runs in the background while you browse.');
      await ctx.goto('/build/demo_hk_mid/optimize', '.opt-runbar', 300);
      await ctx.wait(0.55);
      await ctx.point('.opt-run-btn', { steps: 8, pauseMs: 50 }).catch(() => {});

      await ctx.topic('Upgrade');
      await ctx.caption('Upgrade plans diff before and after — apply what you choose.');
      await ctx.goto('/build/demo_hk_mid/upgrade', '.upgrade-page', 300);
      await ctx.wait(0.55);
      await ctx.point('.up-target-bar select', { steps: 8, pauseMs: 50 }).catch(() => {});

      await ctx.topic('Playbook');
      await ctx.caption('Print a <em>68-page Playbook</em> with a sticky options rail.');
      await ctx.goto('/build/demo_hk_end/playbook', '.pb-sheet', 350);
      await ctx.wait(0.6);
      await ctx.point('.pb-sheet', { steps: 6, pauseMs: 50 }).catch(() => {});

      await ctx.topic('Codex');
      await ctx.caption('Look up 1,362 creatures, 747 spells and 13 tabs.');
      await ctx.goto('/codex', '.codex-row', 320);
      await ctx.wait(0.55);
      await ctx.point('.codex-row >> nth=0', { steps: 8, pauseMs: 50 }).catch(() => {});

      await ctx.topic('Data');
      await ctx.caption('See where every record comes from.');
      await ctx.goto('/codex?tab=data', '.data-overview', 340);
      await ctx.wait(0.55);
      await ctx.point('.data-hero', { steps: 6, pauseMs: 50 }).catch(() => {});

      await ctx.topic('Submit');
      await ctx.caption('Then submit a build for owner review.');
      await ctx.goto('/build/demo_hk_mid/submit', '.submit-page', 360);
      await ctx.wait(0.9);
      await ctx.point('.submit-step-btn >> nth=1', { steps: 8, pauseMs: 50 }).catch(() => {});
    },
  },

  /** First look at Home: concise toolbar, dense Builds rows, mini sprites and actions. */
  'c1-home': {
    topic: 'Builds',
    async run(ctx) {
      await ctx.reset('/', 600);
      ctx.markIn();
      await ctx.caption('Four real builds saved <em>on this device</em> — no account needed.');
      await ctx.wait(0.9);
      await ctx.point('.home-tab.is-active', { steps: 10, pauseMs: 70 });
      await ctx.callout('.hl-saved-table', 'Dense Builds table · 4 saved builds');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('Each row keeps spec, party sprites, legality, origin, date and actions.');
      await ctx.wait(0.4);
      await ctx.point('.build-card[data-build-id="demo_hk_end"] .hl-col-party', { steps: 12, pauseMs: 80 });
      await ctx.point('.build-card[data-build-id="demo_hk_end"] .hl-col-status', { steps: 10, pauseMs: 80 });
      await ctx.callout('.build-card[data-build-id="demo_hk_end"] .hl-actions', 'Open · Playbook · Numbers · ⋯');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.caption('Open, Playbook, Numbers and the ⋯ menu live on every row.');
      await ctx.wait(0.4);
      await ctx.point('.build-card[data-build-id="demo_hk_end"] .home-playbook-link', { steps: 10, pauseMs: 80 });
      await ctx.point('.build-card[data-build-id="demo_hk_end"] .home-numbers-link', { steps: 10, pauseMs: 80 });
      await ctx.caption('Tutorial sits in the Home toolbar beside Import and New build.');
      await ctx.wait(0.35);
      await ctx.point('.home-tutorial-link', { steps: 12, pauseMs: 90 });
      await ctx.callout('.home-head-actions', 'Tutorial · Import · New build');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.point('.home-tab:has-text("Shared")', { steps: 10, pauseMs: 90 });
    },
  },

  /** Saved builds: search, filters, the ⋯ menu, duplicate and delete confirmation. */
  'c2-saved': {
    topic: 'Builds',
    async run(ctx) {
      await ctx.reset('/', 600);
      ctx.markIn();
      await ctx.caption('Search narrows the table as you type — try <em>hell</em>.');
      await ctx.wait(0.45);
      await ctx.typeInto('.home-search input', 'hell', { delay: 45, after: 450 });
      await ctx.callout('.home-res-count', 'Showing 2 of 4');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.page.locator('.home-search input').fill('');
      await ctx.wait(0.35);
      await ctx.caption('Filters narrow by specialization and legality; sort by date or name.');
      await ctx.wait(0.35);
      await ctx.click('.home-filters-btn', { steps: 12, after: 420 });
      await ctx.callout('.home-filters-pop', 'Filters: specialization + legality');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.click('.home-filters-btn', { steps: 8, after: 280 });
      await ctx.caption('The ⋯ menu holds Submit for review, Share, Optimize, Upgrade plan, Compare, Duplicate, Export and Delete.');
      await ctx.wait(0.3);
      await ctx.click('.build-card[data-build-id="demo_hk_mid"] .card-menu-trigger', { steps: 14, after: 480 });
      await ctx.callout('.card-menu-pop', 'Submit for review · Share · Optimize · Upgrade plan · Compare · Export');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.point('.card-menu-pop .home-upgrade-link', { steps: 10, pauseMs: 90 });
      await ctx.click('.card-menu-pop .card-menu-item:has-text("Duplicate")', { steps: 10, after: 700 });
      await ctx.callout('.toast', 'Duplicated as a new local build');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await ctx.caption('Delete always asks first — nothing leaves this browser unless you share or submit it.');
      await ctx.wait(0.35);
      await ctx.click('.build-card[data-build-id="demo_hk_mid"] .card-menu-trigger', { steps: 12, after: 420 });
      await ctx.click('.card-menu-pop .card-menu-item.is-danger', { steps: 10, after: 500 });
      await ctx.callout('.modal-card', 'Delete this build? — Cancel or Delete');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.click('.modal-card button:has-text("Cancel")', { steps: 10, after: 380 });
      await ctx.point('.home-head', { steps: 8, pauseMs: 80 }).catch(() => {});
      await ctx.wait(0.4);
    },
  },

  /** Shared tab (honest empty state) + Import modal. */
  'c2-shared': {
    topic: 'Shared',
    async run(ctx) {
      await ctx.reset('/?tab=shared', 600);
      ctx.markIn();
      await ctx.caption('<em>Shared</em> holds owner-approved community builds — it starts honestly empty.');
      await ctx.wait(0.9);
      await ctx.callout('.shared-panel .home-empty', 'No shared builds yet · no seeded or mock votes');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.caption('No in-review or live-API list appears while the voting backend is not configured.');
      await ctx.wait(0.8);
      await ctx.point('.home-tab.is-active', { steps: 10, pauseMs: 80 });
      await ctx.caption('Import a share code, share link or exported <code>.atlas.json</code> from the toolbar.');
      await ctx.wait(0.3);
      await ctx.click('.home-tab:has-text("Builds")', { steps: 12, after: 450 });
      await ctx.click('.home-import-btn', { steps: 12, after: 480 });
      await ctx.page.waitForSelector('.import-textarea', { timeout: 5000 });
      await ctx.callout('.modal-card', 'Import build · drop a file or paste a code/link/JSON');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.point('.import-textarea', { steps: 10, pauseMs: 90 });
      await ctx.click('.modal-card button:has-text("Cancel")', { steps: 10, after: 380 });
      await ctx.caption('Saved builds stay on this device. No accounts. No tracking.');
      await ctx.wait(0.8);
    },
  },

  /** Fresh browser empty state + Import modal from the empty state. */
  'c2-empty': {
    topic: 'Builds',
    async run(ctx) {
      await ctx.reset('/', 500, []);
      ctx.markIn();
      await ctx.caption('A fresh browser starts empty: <em>New build</em> or <em>Import build</em>.');
      await ctx.wait(0.9);
      await ctx.callout('.home-empty', 'No builds yet · start blank or import');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Import accepts a share code, a full share link or an exported JSON file.');
      await ctx.wait(0.35);
      await ctx.click('.home-empty-actions button:has-text("Import build")', { steps: 14, after: 550 });
      await ctx.page.waitForSelector('.import-textarea', { timeout: 5000 });
      await ctx.callout('.import-drop', 'Drag & drop or browse a .atlas.json file');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.point('.import-textarea', { steps: 10, pauseMs: 100 });
      await ctx.callout('.import-textarea', 'or paste SA1… code, share link or JSON');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.click('.modal-card button:has-text("Cancel")', { steps: 12, after: 400 });
      await ctx.point('.home-empty-actions button:has-text("New build")', { steps: 12, pauseMs: 120 });
      await ctx.wait(0.6);
    },
  },
};
