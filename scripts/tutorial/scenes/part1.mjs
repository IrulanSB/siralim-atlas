/** Chapters 1–3: Start here, Builds & Atlas guides, Inside an Atlas guide. */

const cap = async (ctx, html, sec) => { await ctx.caption(html); await ctx.wait(sec); };

const GUIDE = '/guides/hell-knight-infernal-vanguard/endgame';

export const PART1 = {
  /** Fast opening montage across every major screen (hook). */
  'c1-hook': {
    topic: 'Siralim Atlas',
    async run(ctx) {
      await ctx.reset('/', 600);
      ctx.markIn();
      await ctx.topic('Siralim Atlas');
      await ctx.caption('Plan a party. Test the fight. <em>Print the Playbook.</em>');
      await ctx.wait(0.8);
      await ctx.point('.build-card[data-build-id="demo_hk_end"] .build-card-title', { steps: 8, pauseMs: 60 }).catch(() => {});
      await ctx.topic('Atlas builds');
      await ctx.caption('12 Atlas-curated guides. <em>60 stage snapshots.</em>');
      await ctx.goto('/?tab=guides', '.atlas-row', 250);
      await ctx.wait(0.7);
      await ctx.point('.atlas-row .atlas-row-name >> nth=3', { steps: 8, pauseMs: 60 }).catch(() => {});
      await ctx.topic('Workbench');
      await ctx.caption('Workbench: every slot, fusion, artifact and gem.');
      await ctx.goto('/build/demo_hk_mid', '.wb-slot-editor', 280);
      await ctx.wait(0.75);
      await ctx.point('.wb-ed-name', { steps: 8, pauseMs: 60 }).catch(() => {});
      await ctx.topic('Fusion Board');
      await ctx.caption('Fusion Board searches trait text with highlights.');
      await ctx.goto('/build/demo_hk_end/fusion?slot=2', '.fz-board', 300);
      await ctx.wait(0.75);
      await ctx.point('.fz-search-input', { steps: 8, pauseMs: 60 }).catch(() => {});
      await ctx.topic('Numbers');
      await ctx.caption('Numbers simulates modeled fights across <em>708 scenarios</em>.');
      await ctx.goto('/build/demo_hk_end/numbers', '.numbers-page', 320);
      await ctx.wait(0.8);
      await ctx.point('.numbers-hero-tile >> nth=0', { steps: 8, pauseMs: 60 }).catch(() => {});
      await ctx.topic('Compare');
      await ctx.caption('Compare three builds on an arena verdict board.');
      await ctx.goto('/compare', '.compare-arena-board', 400);
      await ctx.wait(0.75);
      await ctx.point('.compare-verdict-panel', { steps: 8, pauseMs: 60 }).catch(() => {});
      await ctx.topic('Optimize');
      await ctx.caption('Search better fusions and gear with the optimizer.');
      await ctx.goto('/build/demo_hk_mid/optimize', '.opt-runbar', 300);
      await ctx.wait(0.75);
      await ctx.point('.opt-run-btn', { steps: 8, pauseMs: 60 }).catch(() => {});
      await ctx.topic('Playbook');
      await ctx.caption('Print a <em>70-page Playbook</em>.');
      await ctx.goto('/build/demo_hk_end/playbook', '.playbook-page', 350);
      await ctx.wait(0.8);
      await ctx.point('.pb-sheet', { steps: 6, pauseMs: 60 }).catch(() => {});
      await ctx.topic('Codex');
      await ctx.caption('Look up 1,362 creatures and 747 spells.');
      await ctx.goto('/codex', '.codex-row', 300);
      await ctx.wait(0.7);
      await ctx.point('.codex-row >> nth=0', { steps: 8, pauseMs: 60 }).catch(() => {});
      await ctx.topic('Data');
      await ctx.caption('See where every record comes from.');
      await ctx.goto('/data', '.data-hero', 300);
      await ctx.wait(0.75);
      await ctx.point('.data-hero', { steps: 6, pauseMs: 60 }).catch(() => {});
      await ctx.topic('Submit');
      await ctx.caption('Then submit a build for owner review.');
      await ctx.goto('/submit', '.submit-source-tab', 300);
      await ctx.wait(1.1);
      await ctx.point('.submit-build-preview, .submit-panel', { steps: 8, pauseMs: 60 }).catch(() => {});
    },
  },

  /** First look at Home: roomy Saved cards, spec seals, party tiles, fusion pins and the ⋯ menu. */
  'c1-home': {
    topic: 'Builds',
    async run(ctx) {
      await ctx.reset('/', 700);
      ctx.markIn();
      await ctx.caption('Four real builds saved <em>on this device</em> — no account needed.');
      await ctx.wait(1.6);
      await ctx.point('.build-card[data-build-id="demo_hk_end"] .build-card-title', { steps: 14, pauseMs: 90 });
      await ctx.callout('.build-card[data-build-id="demo_hk_end"] .build-party', 'Six party tiles · gold fusion pins');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await cap(ctx, 'Spec seals, party tiles and one-click Open, Playbook and Numbers.', 1.2);
      await ctx.point('.build-card[data-build-id="demo_hk_end"] .home-playbook-link', { steps: 10, pauseMs: 90 });
      await ctx.point('.build-card[data-build-id="demo_hk_end"] .home-numbers-link', { steps: 10, pauseMs: 90 });
      await ctx.caption('The ⋯ menu holds Submit, Share, Optimize, Upgrade, Compare, Export and Delete.');
      await ctx.wait(0.3);
      await ctx.click('.build-card[data-build-id="demo_hk_mid"] .card-menu-trigger', { steps: 14, after: 500 });
      await ctx.callout('.card-menu-pop', 'Submit · Share · Optimize · Upgrade · Compare · Export');
      await ctx.wait(1.7);
      await ctx.clearCallout();
      await ctx.click('.build-card[data-build-id="demo_hk_mid"] .card-menu-trigger', { steps: 8, after: 300 });
      await cap(ctx, 'Search, filter by legality or specialization, or flip to Rows.', 0.6);
      await ctx.click('.home-filters-btn', { steps: 10, after: 420 });
      await ctx.callout('.home-filters-pop', 'Filters: specialization + legality');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.click('.home-filters-btn', { steps: 6, after: 250 });
      await ctx.click('.home-view-btn >> nth=1', { steps: 10, after: 450 });
      await cap(ctx, 'Rows view keeps the same tools compact.', 0.9);
      await ctx.point('.build-list.view-rows .build-card >> nth=1', { steps: 10, pauseMs: 100 });
      await ctx.click('.home-view-btn >> nth=0', { steps: 8, after: 350 });
    },
  },

  /** Saved builds cards/rows/filters/search. */
  'c2-saved': {
    topic: 'Builds',
    async run(ctx) {
      await ctx.reset('/', 700);
      ctx.markIn();
      await cap(ctx, 'Saved builds opens as roomy cards: spec seal, badges, party tiles and fusion pins.', 1.7);
      await ctx.point('.build-card[data-build-id="demo_hk_mid"] .h-badges', { steps: 14, pauseMs: 100 });
      await ctx.callout('.build-card[data-build-id="demo_hk_mid"] .h-badges', 'Legal · 4/6 slots · Atlas · Mid');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.point('.home-view-btn >> nth=1', { steps: 10, pauseMs: 100 });
      await ctx.click('.home-view-btn >> nth=1', { steps: 8, after: 450 });
      await cap(ctx, 'Rows view tightens the same info for long libraries.', 1.2);
      await ctx.point('.build-list.view-rows .build-card >> nth=1', { steps: 12, pauseMs: 100 });
      await ctx.click('.home-view-btn >> nth=0', { steps: 8, after: 400 });
      await cap(ctx, 'Back to Cards — the choice is remembered on this device.', 0.9);
      await ctx.click('.home-filters-btn', { steps: 10, after: 420 });
      await ctx.caption('Filter by specialization or legality, or search creatures and notes.');
      await ctx.wait(0.8);
      await ctx.point('.home-filters-pop select >> nth=1', { steps: 10, pauseMs: 100 });
      await ctx.callout('.home-filters-pop', 'Specialization · Legality');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.click('.home-filters-btn', { steps: 6, after: 300 });
      await ctx.typeInto('.home-search input', 'hell', { delay: 55, after: 400 });
      await cap(ctx, 'Search narrows the list as you type.', 1.2);
      await ctx.callout('.home-res-count', 'Showing 2 of 4');
      await ctx.wait(0.7);
      await ctx.clearCallout();
    },
  },

  /** Card ⋯ menu: submit, share, optimize, upgrade, compare, duplicate, export, delete confirmation. */
  'c2-menu': {
    topic: 'Builds',
    async run(ctx) {
      await ctx.reset('/', 700);
      ctx.markIn();
      await ctx.caption('Every card has a quick menu: Submit, Share, Optimize, Upgrade, Compare, Duplicate, Export.');
      await ctx.wait(0.9);
      await ctx.click('.build-card[data-build-id="demo_hk_mid"] .card-menu-trigger', { steps: 16, after: 500 });
      await ctx.callout('.card-menu-pop', 'Submit · Share · Optimize · Upgrade · Compare · Export');
      await ctx.wait(2.0);
      await ctx.clearCallout();
      await ctx.point('.card-menu-pop .home-upgrade-link', { steps: 10, pauseMs: 110 });
      await cap(ctx, 'Duplicate, export JSON or delete — deleting asks first.', 1.1);
      await ctx.click('.card-menu-pop .card-menu-item:has-text("Duplicate")', { steps: 10, after: 650 });
      await ctx.wait(0.4);
      await ctx.click('.build-card:first-child .card-menu-trigger', { steps: 12, after: 450 });
      await ctx.point('.build-card:first-child .card-menu-item.is-danger', { steps: 8, pauseMs: 80 });
      await ctx.click('.build-card:first-child .card-menu-item.is-danger', { steps: 8, after: 500 });
      await ctx.callout('.modal-card', 'Delete asks first');
      await ctx.caption('Nothing leaves this browser unless you share or submit it.');
      await ctx.wait(1.9);
      await ctx.clearCallout();
      await ctx.click('.modal-card button:has-text("Cancel")', { steps: 12, after: 400 });
      await ctx.point('.toast, .home-head', { steps: 10, pauseMs: 80 }).catch(() => {});
    },
  },

  /** Import modal. */
  'c2-import': {
    topic: 'Builds',
    async run(ctx) {
      await ctx.reset('/', 700);
      ctx.markIn();
      await ctx.caption('Import a share code, a share link or an exported <code>.atlas.json</code> file.');
      await ctx.wait(1.5);
      await ctx.click('.home-import-btn', { steps: 16, after: 550 });
      await ctx.point('.import-textarea', { steps: 10, pauseMs: 100 });
      await ctx.callout('.import-drop', 'Drop a file or browse');
      await ctx.wait(2.1);
      await ctx.clearCallout();
      await cap(ctx, 'Paste, drop a file or browse — Atlas reads it and opens the build.', 1.6);
      await ctx.point('.import-textarea', { steps: 10, pauseMs: 110 });
      await ctx.click('.modal-card button:has-text("Cancel")', { steps: 12, after: 450 });
      await cap(ctx, 'Saved builds stay on this device. No accounts. No tracking.', 1.8);
      await ctx.scrollToSel('.footer-meta', 'center', 650);
      await ctx.point('.footer-meta', { steps: 10, pauseMs: 100 }).catch(() => {});
    },
  },

  /** Atlas builds showcase grid + filters + search + timeline links. */
  'c2-guides-tab': {
    topic: 'Atlas builds',
    async run(ctx) {
      await ctx.reset('/', 700);
      ctx.markIn();
      await ctx.caption('<em>Atlas builds</em>: 12 curated guides with 60 stage snapshots.');
      await ctx.wait(1.3);
      await ctx.click('.home-tab-guides', { steps: 14, after: 500 });
      await ctx.point('.atlas-row .atlas-row-name >> nth=0', { steps: 12, pauseMs: 100 });
      await cap(ctx, 'Showcase cards fan the endgame party, tags, evidence and difficulty.', 1.5);
      await ctx.callout('.atlas-row .h-timeline >> nth=0', 'Five-stage timeline: Early → Endgame');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.caption('Filter by specialization, stage, difficulty or tag.');
      await ctx.wait(0.4);
      await ctx.click('.home-filters-btn', { steps: 12, after: 450 });
      await ctx.point('.home-filters-pop select >> nth=1', { steps: 10, pauseMs: 90 });
      await ctx.callout('.home-filters-pop', 'Specialization · Stage · Difficulty · Tag');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.click('.home-filters-btn', { steps: 8, after: 300 });
      await ctx.caption('Search narrows the grid instantly — try <em>hell</em>.');
      await ctx.wait(0.5);
      await ctx.typeInto('.home-search input', 'hell', { delay: 55, after: 450 });
      await cap(ctx, 'Two Hell Knight guides, shown instantly.', 1.1);
      await ctx.callout('.home-res-count', 'Showing 2 of 12 guides');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.point('.atlas-row .h-atlas-end >> nth=0', { steps: 12, pauseMs: 110 });
      await ctx.callout('.atlas-row .h-timeline >> nth=0', 'Jump straight to any stage');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.scrollBy(520, 800);
      await ctx.point('.atlas-row .h-aname >> nth=5', { steps: 12, pauseMs: 100 }).catch(() => {});
      await cap(ctx, 'Twelve guides across every specialization, each labelled Atlas curated and Simulated.', 1.8);
      await ctx.top(600);
    },
  },

  /** Guide hero + party strip + stepper overview. */
  'c3-top': {
    topic: 'Atlas guide',
    async run(ctx) {
      await ctx.reset(GUIDE, 800);
      await ctx.page.waitForSelector('.guide-page', { timeout: 8000 });
      ctx.markIn();
      await cap(ctx, '<em>Hell Knight — Infernal Vanguard</em>: an Atlas curated guide.', 1.8);
      await ctx.point('.guide-title-row', { steps: 14, pauseMs: 100 });
      await ctx.callout('.guide-badges', 'Atlas curated · Hell Knight · Intermediate · tags');
      await ctx.wait(1.8);
      await ctx.clearCallout();
      await cap(ctx, 'The hero strip fans the endgame party with each fused trait.', 1.4);
      await ctx.point('.g-lineup .g-lu >> nth=0', { steps: 12, pauseMs: 110 });
      await ctx.callout('.g-lineup', 'Endgame party strip — fusion + trait per slot');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.point('.guide-action-bar', { steps: 10, pauseMs: 90 });
      await cap(ctx, 'Five stages run Early → Endgame. Each one is a complete snapshot.', 1.4);
      await ctx.point('.guide-stepper', { steps: 12, pauseMs: 110 });
      await ctx.callout('.guide-stepper', 'Early → Mid → Late → Gate → Endgame');
      await ctx.wait(1.6);
      await ctx.clearCallout();
    },
  },

  /** Stepper stage switching. */
  'c3-stepper': {
    topic: 'Atlas guide',
    async run(ctx) {
      await ctx.reset(GUIDE, 800);
      await ctx.page.waitForSelector('.guide-stepper', { timeout: 8000 });
      ctx.markIn();
      await ctx.caption('Jump stages with the stepper — hero, loadout, rules and commentary update.');
      await ctx.wait(0.6);
      await ctx.click('.guide-stepper .guide-step >> nth=3', { steps: 16, after: 700 });
      await ctx.wait(0.4);
      await ctx.caption('Stage envelopes are planning targets, not game restrictions.');
      await ctx.wait(1.3);
      await ctx.callout('.guide-stepper', 'Gate · RD 248–414');
      await ctx.wait(1.7);
      await ctx.clearCallout();
    },
  },

  /** Stage loadout: full fusion + innate traits, artifact & gems accordion, gems. */
  'c3-loadout': {
    topic: 'Atlas guide',
    async run(ctx) {
      await ctx.reset(GUIDE, 800);
      await ctx.page.waitForSelector('.guide-slot', { timeout: 8000 });
      ctx.markIn();
      await ctx.caption('Every stage lists the full loadout: creature, fusion, artifact and gems.');
      await ctx.wait(1.2);
      await ctx.scrollToText('Stage loadout', 'center', 800);
      await ctx.point('.guide-slot >> nth=0', { steps: 12, pauseMs: 100 });
      await ctx.callout('.guide-slot .g-trait-fusion >> nth=0', 'Fused trait — full text, inline icons');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await ctx.caption('Fusion and innate traits are spelled out in full for every slot.');
      await ctx.wait(1.1);
      await ctx.point('.guide-slot .g-trait-innate >> nth=1', { steps: 10, pauseMs: 100 });
      await ctx.caption('Open Artifact & gems for stat slots, trick slots, Artifact trait, Spell Gems and Nether.');
      await ctx.wait(0.6);
      await ctx.scrollToSel('.g-gear-acc .obs-acc-head >> nth=0', 'center', 700);
      await ctx.click('.g-gear-acc .obs-acc-head >> nth=0', { steps: 12, after: 550 });
      await ctx.scrollToSel('.guide-slot-artifact >> nth=0', 'center', 650);
      await ctx.callout('.guide-slot-artifact >> nth=0', 'Artifact plan + Nether + Spell Gems');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.caption('Spell Gems show the exact spell, tier and properties per slot.');
      await ctx.wait(0.5);
      await ctx.point('.guide-slot-gems >> nth=0', { steps: 12, pauseMs: 110 });
      await ctx.wait(0.8);
    },
  },

  /** Team rules accordion + upgrade priorities accordion. */
  'c3-rules': {
    topic: 'Atlas guide',
    async run(ctx) {
      await ctx.reset(GUIDE, 800);
      await ctx.page.waitForSelector('.guide-team', { timeout: 8000 });
      ctx.markIn();
      await ctx.caption('Team rules folds the specialization, perks, Anointments, Relics, cards and guilds into one accordion.');
      await ctx.wait(0.8);
      await ctx.scrollToSel('.guide-team', 'start', 800);
      await ctx.click('.guide-team .obs-acc-head', { steps: 12, after: 650 });
      await ctx.callout('.guide-team-grid', 'Team rules at a glance');
      await ctx.wait(1.7);
      await ctx.clearCallout();
      await cap(ctx, 'Upgrade priorities turn the previous stage into an actionable plan.', 1.2);
      await ctx.scrollToText('Upgrade from', 'center', 800);
      await ctx.click('.g-upg-strip .obs-acc-head', { steps: 12, after: 600 });
      await ctx.callout('.g-upg-strip', 'Upgrade from the previous stage');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await cap(ctx, 'Then the page drops into the full stage loadout and pick order.', 1.1);
      await ctx.scrollToText('Stage loadout', 'center', 700);
    },
  },

  /** Commentary, evidence and acquisition accordions. */
  'c3-commentary': {
    topic: 'Atlas guide',
    async run(ctx) {
      await ctx.reset(GUIDE, 800);
      await ctx.page.waitForSelector('.guide-commentary', { timeout: 8000 });
      ctx.markIn();
      await ctx.caption('How to play covers turn order, macros, stat priorities and matchups.');
      await ctx.wait(0.9);
      await ctx.scrollToSel('.guide-commentary', 'start', 800);
      await ctx.click('.guide-commentary .obs-acc-head', { steps: 12, after: 600 });
      await ctx.callout('.guide-commentary-grid', 'Turn order · macros · matchups');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await cap(ctx, 'Weaknesses, gates and mandatory pieces are spelled out.', 1.1);
      await ctx.point('.guide-commentary-row >> nth=0', { steps: 10, pauseMs: 100 });
      await ctx.caption('Evidence & known gaps show how far the simulator backs each claim.');
      await ctx.wait(0.5);
      await ctx.scrollToSel('.guide-evidence', 'start', 750);
      await ctx.click('.guide-evidence .obs-acc-head', { steps: 12, after: 600 });
      await ctx.callout('.guide-evidence-top', 'Simulated · Partial engine support · known gaps');
      await ctx.wait(1.7);
      await ctx.clearCallout();
      await ctx.caption('Acquisition route and shopping list close every guide.');
      await ctx.wait(0.4);
      await ctx.scrollToSel('.guide-acquisition', 'start', 700);
      await ctx.click('.guide-acquisition .obs-acc-head', { steps: 10, after: 600 });
      await ctx.point('.guide-acq-totals, .guide-acquisition .g-long-body', { steps: 10, pauseMs: 100 }).catch(() => {});
      await ctx.wait(1.4);
    },
  },

  /** Save stage + action bar + More menu + Upgrade my build. */
  'c3-save': {
    topic: 'Atlas guide',
    async run(ctx) {
      await ctx.reset(GUIDE, 800);
      await ctx.page.waitForSelector('.guide-save-stage', { timeout: 8000 });
      ctx.markIn();
      await ctx.caption('Save stage copies this snapshot into <em>Saved builds</em> on your device.');
      await ctx.wait(0.9);
      await ctx.click('.guide-save-stage', { steps: 16, after: 750 });
      await ctx.callout('.guide-banner-saved', 'Saved copy · open Edit, Numbers, Playbook or Upgrade');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await cap(ctx, 'The banner links straight to Edit, Numbers, Playbook and Upgrade.', 0.8);
      await ctx.click('.guide-more-btn', { steps: 10, after: 450 });
      await ctx.callout('.guide-more-menu', 'More: Save & open Edit · Numbers · Playbook');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.click('.guide-more-btn', { steps: 6, after: 250 });
      await ctx.caption('Or walk a saved build to this stage with Upgrade my build.');
      await ctx.wait(0.4);
      await ctx.point('.guide-upgrade-mine', { steps: 14, pauseMs: 130 });
      await ctx.wait(1.1);
    },
  },
};
