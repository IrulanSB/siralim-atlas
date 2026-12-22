/** Part 4 — Upgrade, Playbook, Codex, Data, Submit, Settings/palette and Mobile/PWA. */
import { openMobileStage, closeMobileStage, framePoint } from '../capture-kit.mjs';

const cap = async (ctx, html, sec) => { await ctx.caption(html); await ctx.wait(sec); };

async function openPlaybook(ctx, preset = null) {
  await ctx.reset('/build/demo_hk_end/playbook', 900);
  await ctx.page.waitForSelector('.pb-pager', { timeout: 8000 });
  if (preset === 'compact') {
    await ctx.page.locator('.pb-preset-chip').filter({ hasText: 'Compact' }).click();
    await ctx.page.waitForTimeout(750);
  }
  await ctx.page.waitForTimeout(600);
}

async function jumpPlaybook(ctx, label) {
  const sel = ctx.page.locator('.pb-pager-select');
  const value = await sel.evaluate((el, lab) => [...el.options].find((o) => o.textContent.includes(lab))?.value, label);
  if (value) await sel.selectOption(value);
  await ctx.page.waitForTimeout(800);
}

async function openCodex(ctx) {
  await ctx.reset('/codex', 850);
  await ctx.page.waitForSelector('.codex-row', { timeout: 8000 });
  await ctx.page.waitForTimeout(450);
}

async function openUpgradeTarget(ctx, targetValue = 'saved:demo_hk_end') {
  await ctx.reset('/build/demo_hk_mid/upgrade', 900);
  await ctx.page.waitForSelector('.upgrade-page', { timeout: 8000 });
  const sel = ctx.page.locator('select[aria-label="Target saved or shared build"]');
  await sel.scrollIntoViewIfNeeded().catch(() => {});
  await sel.selectOption(targetValue);
  await ctx.page.waitForTimeout(950);
  await ctx.page.evaluate(() => window.scrollTo(0, 0));
  await ctx.page.waitForTimeout(200);
}

async function fillSubmit(ctx, { slow = false } = {}) {
  const page = ctx.page;
  await page.locator('#submit-title').fill('Hell Knight — Infernal Vanguard (Mid)');
  if (slow) {
    await ctx.typeInto('#submit-credit', 'Tour Demo', { delay: 38, after: 180 });
  } else {
    await page.locator('#submit-credit').fill('Tour Demo');
  }
  await page.locator('#submit-stage').selectOption({ label: 'Story · RD 1–64' });
  await page.waitForTimeout(200);
  for (const tag of ['Combo', 'Boss killer']) {
    await page.locator(`.chip:has-text("${tag}")`).first().click();
    await page.waitForTimeout(180);
  }
  if (slow) {
    await ctx.typeInto('#submit-summary', 'Partial Hell Knight shell that swaps in Asura attackers on the way to Late.', { delay: 8, after: 180 });
    await ctx.typeInto('#submit-strategy', 'Open with Asura attackers and overwhelm the enemy before they act. Swap in the full six-slot party as you reach Late.', { delay: 5, after: 260 });
  } else {
    await page.locator('#submit-summary').fill('Partial Hell Knight shell that swaps in Asura attackers on the way to Late.');
    await page.locator('#submit-strategy').fill('Open with Asura attackers and overwhelm the enemy before they act. Swap in the full six-slot party as you reach Late.');
  }
  await page.waitForTimeout(350);
}

export const PART4 = {
  /* ----------------------------- Upgrade ----------------------------- */

  'c5-target': {
    topic: 'Upgrade',
    async run(ctx) {
      await ctx.reset('/build/demo_hk_mid/upgrade', 900);
      await ctx.page.waitForSelector('.upgrade-page', { timeout: 8000 });
      await ctx.page.waitForTimeout(300);
      ctx.markIn();
      await ctx.caption('Upgrade starts from any saved build — choose a Saved or Shared target, or paste a code.');
      await ctx.wait(0.55);
      await ctx.callout('.up-target-bar', 'Target: Saved / Shared · paste share code, link or JSON');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Select the Endgame build as target — the target summary and diff appear at once.');
      await ctx.wait(0.35);
      const sel = ctx.page.locator('select[aria-label="Target saved or shared build"]');
      await ctx.point(sel, { steps: 12, pauseMs: 90 });
      await sel.selectOption('saved:demo_hk_end');
      await ctx.page.waitForTimeout(950);
      await ctx.callout('.up-target-summary', 'Saved target · changes and slots counted · Legal');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Paste accepts a share code, import link or JSON too.');
      await ctx.wait(0.35);
      await ctx.click('[data-testid="upgrade-paste-toggle"]', { steps: 12, after: 420 });
      await ctx.callout('.up-paste-row', 'Paste SA1… code, link or JSON → Load target');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.point('[data-testid="upgrade-paste-input"]', { steps: 10, pauseMs: 90 });
      await ctx.wait(0.4);
    },
  },

  'c5-plan': {
    topic: 'Upgrade',
    async run(ctx) {
      await openUpgradeTarget(ctx);
      ctx.markIn();
      await ctx.caption('Before → After cards show every slot and the team; filter to a single slot.');
      await ctx.wait(0.45);
      await ctx.callout('.up-diff', 'Before → After · changes per slot');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.click('.up-slot-chip:has-text("Slot 1")', { steps: 10, after: 430 });
      await ctx.callout('.up-diff-grid', 'Slot filter + Changes only');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await ctx.click('.up-slot-chip:has-text("All")', { steps: 8, after: 320 });
      await ctx.caption('Quick presets pick All, Non-destructive, Gear, Creatures+team or None.');
      await ctx.wait(0.35);
      await ctx.scrollToSel('.up-sticky', 'center', 520);
      await ctx.click('.up-preset[data-preset="gear"]', { steps: 12, after: 420 });
      await ctx.callout('.up-presets', 'Presets: All · Non-destructive · Gear · Creatures+team · None');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.click('.up-preset[data-preset="all"]', { steps: 8, after: 350 });
      await ctx.caption('Grouped costs total Brimstone, Piety, perk points, cards and guild ranks.');
      await ctx.wait(0.35);
      await ctx.callout('.up-sticky-costs', 'Selected cost totals · update with the preset');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.scrollToSel('.up-changes', 'start', 540);
      await ctx.point('.up-group-head >> nth=0', { steps: 10, pauseMs: 90 });
      await ctx.callout('.up-groups', 'Grouped changes · per-group counts and costs');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.wait(0.3);
    },
  },

  'c5-apply': {
    topic: 'Upgrade',
    async run(ctx) {
      await openUpgradeTarget(ctx);
      ctx.markIn();
      await ctx.caption('Pick a preset — Non-destructive previews the safe subset and its costs.');
      await ctx.wait(0.35);
      await ctx.click('.up-preset[data-preset="non-destructive"]', { steps: 12, after: 480 });
      await ctx.callout('.up-sticky', 'Non-destructive selection · counts and costs update');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('Apply all takes the remaining actions after one destructive-confirm dialog.');
      await ctx.wait(0.3);
      await ctx.click('.upgrade-apply-all', { steps: 12, after: 320 });
      await ctx.page.waitForSelector('.modal-card', { timeout: 5000 });
      await ctx.page.waitForTimeout(300);
      await ctx.callout('.modal-card', 'Confirm destructive upgrades? — Undo stays available');
      await ctx.wait(0.95);
      await ctx.clearCallout();
      await ctx.click('.upgrade-confirm-apply', { steps: 12, after: 950 });
      await ctx.callout('.up-applied-banner', 'Applied all · now on target · Undo available');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('Undo reverts the whole upgrade — the original Mid build returns exactly.');
      await ctx.wait(0.3);
      await ctx.click('.upgrade-notice-undo', { steps: 12, after: 850 });
      await ctx.callout('.up-target-summary', 'Back on Mid · upgrade plan restored');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.top(450);
      await ctx.point('.up-undo-btn, .up-target-bar', { steps: 10, pauseMs: 90 }).catch(() => {});
      await ctx.wait(0.4);
    },
  },

  /* ----------------------------- Playbook ----------------------------- */

  'c9-rail': {
    topic: 'Playbook',
    async run(ctx) {
      await openPlaybook(ctx);
      ctx.markIn();
      await ctx.caption('Playbook turns a build into print-ready A4 sheets — with a sticky options rail.');
      await ctx.wait(0.55);
      await ctx.callout('.pb-rail', 'Progress checklist · paper · detail · sections');
      await ctx.wait(1.05);
      await ctx.clearCallout();
      await ctx.caption('Presets live in the toolbar only; the pager stays pinned while you jump.');
      await ctx.wait(0.35);
      await ctx.point('.pb-preset-chips', { steps: 12, pauseMs: 90 });
      await ctx.callout('.pb-preset-chips', 'Compact · 22 pages | Full · 68 pages');
      await ctx.wait(0.85);
      await ctx.clearCallout();
      await ctx.click('.pb-toc-row:has-text("Party slots")', { steps: 12, after: 800 });
      await ctx.callout('.pb-pager', 'Page 2 / 68 · section jumps included');
      await ctx.wait(0.85);
      await ctx.clearCallout();
      await ctx.caption('Full is 68 A4 pages: slots, team rules, acquisition, shopping, sources and commentary.');
      await ctx.wait(0.35);
      await ctx.point('.pb-sheet', { steps: 12, pauseMs: 90 });
      await ctx.callout('.pb-sheet', 'Print-ready sheet · A4 or US Letter');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await ctx.click('.pb-preset-chip:has-text("Compact")', { steps: 12, after: 850 });
      await ctx.callout('.pb-pager', 'Compact · 22 pages');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await ctx.click('.pb-preset-chip:has-text("Full")', { steps: 10, after: 850 });
      await ctx.point('.pb-print-btn', { steps: 12, pauseMs: 100 });
      await ctx.wait(0.5);
    },
  },

  'c9-sections': {
    topic: 'Playbook',
    async run(ctx) {
      await openPlaybook(ctx);
      ctx.markIn();
      await ctx.caption('Jump to any section: team rules, shopping list, sources and author commentary.');
      await ctx.wait(0.4);
      await jumpPlaybook(ctx, 'Team rules');
      await ctx.callout('.pb-pager', 'Team rules · section jump');
      await ctx.wait(0.8);
      await ctx.clearCallout();
      await ctx.point('.pb-sheet', { steps: 10, pauseMs: 90 });
      await ctx.caption('Shopping list check-offs are stored per build on this device.');
      await ctx.wait(0.35);
      await jumpPlaybook(ctx, 'Shopping list');
      await ctx.callout('.pb-pager', 'Shopping list · tick items as you collect them');
      await ctx.wait(0.55);
      await ctx.clearCallout();
      await ctx.click('.pb-check >> nth=0', { steps: 10, after: 430 });
      await ctx.click('.pb-check >> nth=1', { steps: 8, after: 430 });
      await ctx.callout('.pb-progress-overall', 'Progress checklist updates in the sticky rail');
      await ctx.wait(0.95);
      await ctx.clearCallout();
      await ctx.caption('Rail options update the sheets live — paper, detail levels, sections and order.');
      await ctx.wait(0.3);
      await ctx.point('.pb-rail-pinned', { steps: 10, pauseMs: 90 });
      await ctx.wait(0.35);
      await ctx.caption('Export Markdown, HTML or JSON; Share copies a snapshot link and code.');
      await ctx.wait(0.3);
      await ctx.click('.pb-export-btn', { steps: 12, after: 420 });
      await ctx.callout('.pb-export-pop, .pb-export-menu', 'Export: Markdown · HTML · JSON');
      await ctx.wait(0.85);
      await ctx.clearCallout();
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.3);
      await ctx.click('.pb-share-btn', { steps: 12, after: 620 });
      await ctx.page.waitForSelector('.modal-card', { timeout: 5000 });
      await ctx.page.waitForTimeout(350);
      await ctx.callout('.modal-card', 'Share this build · link + code + .atlas.json');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.3);
    },
  },

  /* ----------------------------- Codex ----------------------------- */

  'c10-search': {
    topic: 'Codex',
    async run(ctx) {
      await openCodex(ctx);
      ctx.markIn();
      await ctx.caption('Codex is 13 flat scrollable tabs: creatures through cards, then Materials, Scenarios, Reference and Data.');
      await ctx.wait(0.75);
      await ctx.callout('.codex-tabs', '13 tabs · Creatures 1,362 · Traits 1,780 · Spells 747');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.point('#codex-tab-materials', { steps: 10, pauseMs: 70 });
      await ctx.point('#codex-tab-scenarios', { steps: 10, pauseMs: 70 });
      await ctx.point('#codex-tab-reference', { steps: 10, pauseMs: 70 });
      await ctx.point('#codex-tab-data', { steps: 10, pauseMs: 80 });
      await ctx.caption('Search by name, family, trait text, material or source — try <em>automaton</em>.');
      await ctx.wait(0.3);
      await ctx.typeInto('#codex-search', 'automaton', { delay: 40, after: 480 });
      await ctx.point('.codex-creature-open >> nth=0', { steps: 12, pauseMs: 100 });
      await ctx.callout('.codex-row >> nth=0', 'Row: sprite · class · family · innate trait text · sources');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('Open a creature for base stats, innate trait, sources and links.');
      await ctx.wait(0.3);
      await ctx.click('.codex-creature-open >> nth=0', { steps: 10, after: 650 });
      await ctx.page.waitForSelector('.codex-modal', { timeout: 6000 });
      await ctx.page.waitForTimeout(400);
      await ctx.callout('.codex-modal .codex-stats', 'Base stats vs class average');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.click('.codex-modal button:has-text("Favorite")', { steps: 10, after: 350 }).catch(() => {});
      await ctx.point('.codex-modal button:has-text("Copy link")', { steps: 10, pauseMs: 90 }).catch(() => {});
      await ctx.scrollToSel('.codex-modal .codex-detail-section >> nth=1', 'center', 550).catch(() => {});
      await ctx.callout('.codex-modal .codex-traitbox', 'Innate trait · full text · confidence');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await ctx.click('.codex-modal button:has-text("Close")', { steps: 10, after: 350 }).catch(async () => {
        await ctx.click('.codex-modal button[aria-label="Close dialog"]', { steps: 10, after: 350 }).catch(() => {});
      });
      await ctx.wait(0.3);
    },
  },

  'c10-materials': {
    topic: 'Codex',
    async run(ctx) {
      await openCodex(ctx);
      ctx.markIn();
      await ctx.caption('Materials lists 1,738 trait materials with source badges and acquisition filters.');
      await ctx.wait(0.35);
      await ctx.click('#codex-tab-materials', { steps: 12, after: 620 });
      await ctx.callout('.codex-shelf-filters', 'Source chips: Wiki · Game + Wiki · Unknown');
      await ctx.wait(0.95);
      await ctx.clearCallout();
      await ctx.typeInto('#codex-search', 'aaxer', { delay: 36, after: 450 });
      await ctx.point('.codex-material-row >> nth=0', { steps: 12, pauseMs: 100 });
      await ctx.callout('.codex-material-row >> nth=0', 'Material · source · traits · found on');
      await ctx.wait(0.95);
      await ctx.clearCallout();
      await ctx.page.locator('.codex-search-clear').click({ timeout: 900 }).catch(async () => {
        await ctx.page.locator('#codex-search').fill('');
      });
      await ctx.wait(0.35);
      await ctx.click('#codex-tab-scenarios', { steps: 12, after: 620 });
      await ctx.caption('Scenarios: 708 entries filter by category and data backing.');
      await ctx.wait(0.35);
      await ctx.callout('.codex-shelf-filters', 'Realm · Story · Nether · Gate · Master · False God');
      await ctx.wait(0.95);
      await ctx.clearCallout();
      await ctx.click('.codex-chip:has-text("Gate")', { steps: 10, after: 480 });
      await ctx.point('.codex-scenario-row >> nth=0', { steps: 12, pauseMs: 100 });
      await ctx.callout('.codex-scenario-row >> nth=0', 'Scenario · category · data backing');
      await ctx.wait(0.95);
      await ctx.clearCallout();
      await ctx.click('#codex-tab-reference', { steps: 12, after: 650 });
      await ctx.caption('Reference tables cover gods, avatars, guilds, status effects, nemeses and favor.');
      await ctx.wait(0.35);
      await ctx.scrollToText('Status effects', 'center', 550);
      await ctx.calloutText('Status effects', 'Reference tables · jump chips · status effects');
      await ctx.wait(0.95);
      await ctx.clearCallout();
      await ctx.point('.codex-chip:has-text("Guilds")', { steps: 10, pauseMs: 90 }).catch(() => {});
      await ctx.wait(0.4);
    },
  },

  /* ----------------------------- Data ----------------------------- */

  'c11-data': {
    topic: 'Data',
    async run(ctx) {
      await ctx.reset('/codex?tab=data', 850);
      await ctx.page.waitForSelector('.data-overview', { timeout: 8000 });
      await ctx.page.waitForTimeout(500);
      ctx.markIn();
      await ctx.caption('The Data tab shows what Atlas knows and how it knows it.');
      await ctx.wait(0.35);
      await ctx.callout('.data-hero', 'Source labels · coverage · snapshot facts');
      await ctx.wait(0.65);
      await ctx.clearCallout();
      await ctx.caption('Source labels: Game only, Wiki only, Game + Wiki or Unknown — never invented.');
      await ctx.wait(0.25);
      await ctx.scrollToSel('[aria-labelledby="source-labels-title"]', 'center', 420);
      await ctx.callout('[aria-labelledby="source-labels-title"]', 'Game only · Wiki only · Game + Wiki · Unknown');
      await ctx.wait(0.65);
      await ctx.clearCallout();
      await ctx.scrollToSel('.coverage-table', 'center', 420);
      await ctx.point('.coverage-table', { steps: 10, pauseMs: 80 });
      await ctx.callout('.coverage-table', 'Coverage by record type · sourced %');
      await ctx.wait(0.55);
      await ctx.clearCallout();
      await ctx.caption('Switch to Data explorer to search all 7,317 indexed records.');
      await ctx.wait(0.2);
      await ctx.top(360);
      await ctx.click('.obs-tab:has-text("Data explorer")', { steps: 12, after: 520 });
      await ctx.callout('.data-cat-grid', 'Categories: creatures, traits, materials, spells, scenarios…');
      await ctx.wait(0.7);
      await ctx.clearCallout();
      await ctx.caption('Search <em>burning</em> and open any record for fields, sources and raw JSON.');
      await ctx.wait(0.25);
      await ctx.typeInto('input[aria-label="Search records"]', 'burning', { delay: 38, after: 480 });
      await ctx.click('.data-ex-name-btn >> nth=0', { steps: 12, after: 560 });
      await ctx.page.waitForSelector('.data-drawer', { timeout: 5000 });
      await ctx.page.waitForTimeout(350);
      await ctx.callout('.data-drawer', 'Record details · fields · sources · raw JSON');
      await ctx.wait(0.95);
      await ctx.clearCallout();
      await ctx.click('.data-drawer-close', { steps: 10, after: 360 });
      await ctx.wait(0.25);
      await ctx.click('.data-cat-btn:has-text("Traits")', { steps: 12, after: 420 });
      await ctx.callout('.data-source-chips', 'Filter by source: Game · Wiki · Game + Wiki · Unknown');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await ctx.point('.data-explorer-row >> nth=0', { steps: 10, pauseMs: 90 });
      await ctx.wait(0.35);
    },
  },

  /* ----------------------------- Submit ----------------------------- */

  'c12-form': {
    topic: 'Submit',
    async run(ctx) {
      await ctx.reset('/build/demo_hk_mid/submit', 900);
      await ctx.page.waitForSelector('.submit-page', { timeout: 8000 });
      await ctx.page.waitForTimeout(450);
      ctx.markIn();
      await ctx.caption('Submit is a build-context route — the workspace bar stays and three steps guide you.');
      await ctx.wait(0.55);
      await ctx.callout('.submit-step-list', '1 Describe → 2 Preview → 3 Submit');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('Partial parties are allowed — this 4/6 Mid build is legal.');
      await ctx.wait(0.35);
      await ctx.callout('.submit-build-alert.is-partial', 'Legal partial party · 4/6 creatures');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('Describe: title, credit, era, tags, summary and strategy.');
      await ctx.wait(0.3);
      await fillSubmit(ctx, { slow: true });
      await ctx.callout('.submit-live-chips', 'Ready · 0 errors · 4/6 creatures');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('The Checks rail turns from blockers to ticks as fields fill.');
      await ctx.wait(0.35);
      await ctx.point('.submit-rail-ok', { steps: 12, pauseMs: 100 });
      await ctx.callout('.submit-rail-ok', 'All checks pass — ready to submit');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.click('.submit-more-acc .obs-acc-head', { steps: 12, after: 520 });
      await ctx.callout('.submit-more-acc', 'More commentary (optional) · content notes');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.point('.submit-preview-tab:has-text("Reviewer")', { steps: 10, pauseMs: 90 });
      await ctx.wait(0.4);
    },
  },

  'c12-preview': {
    topic: 'Submit',
    async run(ctx) {
      await ctx.reset('/build/demo_hk_mid/submit', 900);
      await ctx.page.waitForSelector('.submit-page', { timeout: 8000 });
      await ctx.page.waitForTimeout(350);
      await fillSubmit(ctx);
      ctx.markIn();
      await ctx.caption('The live preview shows the Public card exactly as readers will see it.');
      await ctx.wait(0.55);
      await ctx.callout('.submit-live-preview', 'Live preview · Public card / Reviewer snapshot');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('Switch to Reviewer snapshot for full commentary and provenance.');
      await ctx.wait(0.35);
      await ctx.click('.submit-preview-tab:has-text("Reviewer")', { steps: 12, after: 580 });
      await ctx.callout('.submit-live-preview .submit-reviewer', 'Reviewer snapshot · metadata + commentary + party');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Open Packet JSON preview to inspect exactly what gets posted.');
      await ctx.wait(0.35);
      await ctx.scrollToSel('.submit-packet-preview', 'center', 620);
      await ctx.click('.submit-packet-preview .obs-acc-head', { steps: 12, after: 520 });
      await ctx.page.waitForTimeout(350);
      await ctx.callout('.submit-packet-preview', 'Packet JSON preview · format v2');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.scrollToSel('#submit-step-3', 'center', 560);
      await ctx.callout('.submit-privacy-card', 'Public submission · owner review before anything publishes');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.point('.submit-step-btn >> nth=2', { steps: 10, pauseMs: 90 });
      await ctx.wait(0.4);
    },
  },

  'c12-submit': {
    topic: 'Submit',
    async run(ctx) {
      await ctx.reset('/build/demo_hk_mid/submit', 900);
      await ctx.page.waitForSelector('.submit-page', { timeout: 8000 });
      await ctx.page.waitForTimeout(350);
      await fillSubmit(ctx);
      await ctx.scrollToSel('.submit-action-wrap', 'center', 650);
      await ctx.page.waitForTimeout(250);
      ctx.markIn();
      await ctx.caption('Preflight green? Copy the packet, save a local receipt and open the prefilled GitHub issue.');
      await ctx.wait(0.55);
      await ctx.callout('.submit-action-wrap', 'Copy packet & open GitHub issue');
      await ctx.wait(0.95);
      await ctx.clearCallout();
      await ctx.page.evaluate(() => {
        const inner = document.querySelector('.submit-side-inner');
        if (inner) inner.scrollTop = inner.scrollHeight;
      });
      await ctx.page.waitForTimeout(250);
      await ctx.click('.submit-submit-btn', { steps: 14, after: 900 });
      await ctx.page.waitForSelector('.submit-confirm', { timeout: 6000 });
      await ctx.page.waitForTimeout(350);
      await ctx.caption('Packet copied — finish on GitHub; the packet JSON is the source of truth.');
      await ctx.wait(0.35);
      await ctx.callout('.submit-confirm', 'Packet ID · local receipt · GitHub issue is the review thread');
      await ctx.wait(1.15);
      await ctx.clearCallout();
      await ctx.caption('Revisiting the build shows the local In review receipt — and blocks an exact duplicate.');
      await ctx.wait(0.4);
      await ctx.goto('/', '.home-head', 320);
      await ctx.wait(0.3);
      await ctx.goto('/build/demo_hk_mid/submit', '.submit-page', 450);
      await ctx.page.waitForTimeout(450);
      await ctx.callout('.submit-duplicate-alert', 'Duplicate submission blocked · receipt already in review');
      await ctx.wait(1.15);
      await ctx.clearCallout();
      await ctx.scrollToSel('.submit-receipts', 'center', 620);
      await ctx.callout('.submit-receipts', 'Local receipt · In review on this device');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.wait(0.35);
    },
  },

  /** Short submit flow for the Feature Tour (no real submit / popup). */
  'c12-flow': {
    topic: 'Submit',
    async run(ctx) {
      await ctx.reset('/build/demo_hk_mid/submit', 900);
      await ctx.page.waitForSelector('.submit-page', { timeout: 8000 });
      await ctx.page.waitForTimeout(400);
      ctx.markIn();
      await ctx.caption('Submit starts from a build: three steps — Describe, Preview, Submit.');
      await ctx.wait(0.45);
      await ctx.callout('.submit-step-list', '1 Describe → 2 Preview → 3 Submit · workspace bar stays');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await ctx.caption('Partial parties are allowed — this 4/6 Mid build is legal.');
      await ctx.wait(0.35);
      await ctx.callout('.submit-build-alert.is-partial', 'Legal partial party · 4/6 creatures');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await fillSubmit(ctx);
      await ctx.callout('.submit-live-chips', 'Ready · 0 errors · 4/6 creatures');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await ctx.caption('The live preview toggles Public card and Reviewer snapshot; checks turn green.');
      await ctx.wait(0.3);
      await ctx.click('.submit-preview-tab:has-text("Reviewer")', { steps: 12, after: 550 });
      await ctx.callout('.submit-live-preview .submit-reviewer', 'Reviewer snapshot · live preview');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.scrollToSel('.submit-packet-preview', 'center', 600);
      await ctx.point('.submit-packet-preview .obs-acc-head', { steps: 12, pauseMs: 100 });
      await ctx.wait(0.5);
    },
  },

  /* ----------------------------- Settings & palette ----------------------------- */

  'c13-settings': {
    topic: 'Settings',
    async run(ctx) {
      await ctx.reset('/', 700);
      ctx.markIn();
      await ctx.chipRight(680);
      await ctx.caption('Settings is a hub drawer with nine sections, from backup to shortcuts and updates.');
      await ctx.wait(0.4);
      await ctx.click('.topbar-settings', { steps: 12, after: 550 });
      await ctx.page.waitForSelector('.settings-sheet', { timeout: 5000 });
      await ctx.page.waitForTimeout(450);
      await ctx.callout('.settings-nav', 'Data backup · Sim & replay · Optimizer · Playbook · Advisor · Compare · Data tools · Shortcuts · App');
      await ctx.wait(1.25);
      await ctx.clearCallout();
      await ctx.click('.settings-nav-btn:has-text("Sim & replay")', { steps: 12, after: 550 });
      await ctx.page.waitForTimeout(300);
      await ctx.callout('.settings-section[data-section-id="sim"]', 'Sim & replay defaults · edit values live');
      await ctx.wait(0.95);
      await ctx.clearCallout();
      await ctx.caption('Change a default and it saves immediately for Numbers, Optimize and Compare.');
      await ctx.wait(0.35);
      const turns = ctx.page.locator('input[aria-label="Turns / horizon"]');
      await turns.click({ steps: 1 });
      await turns.fill('8');
      await turns.press('Tab');
      await ctx.page.waitForTimeout(650);
      await ctx.callout('.settings-section[data-section-id="sim"]', 'Saved · turns default is now 8');
      await ctx.wait(0.95);
      await ctx.clearCallout();
      await ctx.click('.settings-nav-btn:has-text("Playbook")', { steps: 12, after: 520 });
      await ctx.page.waitForTimeout(300);
      await ctx.callout('.settings-section[data-section-id="playbook"]', 'Playbook defaults · preset, paper, detail, sections');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.click('.settings-nav-btn:has-text("Shortcuts")', { steps: 12, after: 500 });
      await ctx.callout('.settings-section[data-section-id="shortcuts"]', 'Shortcuts reference');
      await ctx.wait(0.8);
      await ctx.clearCallout();
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.3);
    },
  },

  'c13-palette': {
    topic: 'Command palette',
    async run(ctx) {
      await ctx.reset('/', 700);
      ctx.markIn();
      await ctx.caption('Ctrl+K opens the command palette: pages, builds, creatures and commands.');
      await ctx.wait(0.4);
      await ctx.page.keyboard.press('Control+K');
      await ctx.page.waitForSelector('.cmdk-panel', { timeout: 5000 });
      await ctx.page.waitForTimeout(400);
      await ctx.callout('.cmdk-panel', 'Builds · Compare · Codex · New build · Import · Settings · Export backup');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.typeInto('.cmdk-input', 'compare', { delay: 45, after: 380 });
      await ctx.callout('.cmdk-row.is-active', 'Search narrows to Compare');
      await ctx.wait(0.85);
      await ctx.clearCallout();
      await ctx.page.keyboard.press('Enter');
      await ctx.page.waitForSelector('.compare-arena-board', { timeout: 10000 });
      await ctx.page.waitForTimeout(1200);
      await ctx.caption('Jumping to Compare — the same pages are reachable from the topbar.');
      await ctx.wait(0.5);
      await ctx.callout('.topnav', 'Topbar: Builds · Compare · Codex');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await ctx.goto('/tutorial', '.tut-cut-card', 550);
      await ctx.page.waitForFunction(() => {
        const v = document.querySelector('video');
        return v && v.readyState >= 1 && Number.isFinite(v.duration) && v.duration > 1;
      }, null, { timeout: 15000 });
      await ctx.caption('Tutorial page: two cuts, chapters, quick start and transcript — no autoplay.');
      await ctx.wait(0.35);
      await ctx.callout('.tut-cuts', 'Feature Tour 3:30 · Complete Tutorial 10:00');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.point('.tut-chapter >> nth=0', { steps: 10, pauseMs: 90 });
      await ctx.point('.tut-transcript .tut-tx-summary', { steps: 10, pauseMs: 90 });
      await ctx.wait(0.45);
    },
  },

  /* ----------------------------- Mobile & PWA ----------------------------- */

  'c13-app': {
    topic: 'Mobile',
    async run(ctx) {
      await ctx.reset('/', 800);
      const frame = await openMobileStage(ctx.page, ctx.baseUrl, {
        route: '/',
        kicker: 'Mobile & offline',
        title: 'The whole planner,<br><em>in your pocket.</em>',
        sub: 'The same app reflows to a 390px phone: dense build rows, a concise toolbar and a three-tab bottom nav.',
        bullets: [
          ['Real saved builds on mobile', 'The same local library, spec icons and party sprites'],
          ['Three bottom tabs', 'Builds · Compare · Codex'],
          ['Tutorial in the Home toolbar', 'Two cuts, chapters, quick start, transcript'],
        ],
        badges: ['390 × 844 viewport', 'No horizontal scroll', 'Siralim Industrial UI'],
      });
      await ctx.page.waitForTimeout(350);
      ctx.markIn();
      await ctx.caption('On a 390-pixel phone the same app reflows: dense rows and a concise toolbar.');
      await ctx.wait(0.6);
      await framePoint(frame, '.home-tutorial-link', { steps: 18, pauseMs: 150 });
      await framePoint(frame, '.build-card .build-card-title >> nth=0', { steps: 18, pauseMs: 160 });
      await framePoint(frame, '.build-card .build-card-title >> nth=1', { steps: 14, pauseMs: 140 });
      await ctx.wait(0.9);
      await ctx.caption('Three bottom tabs: Builds, Compare and Codex — Tutorial lives in the Home toolbar.');
      await ctx.wait(0.45);
      await framePoint(frame, '.mobile-nav-link >> nth=0', { steps: 12, pauseMs: 110 });
      await framePoint(frame, '.mobile-nav-link >> nth=1', { steps: 8, pauseMs: 90 });
      await framePoint(frame, '.mobile-nav-link >> nth=2', { steps: 8, pauseMs: 90 });
      await ctx.wait(0.25);
      await framePoint(frame, '.home-tutorial-link', { click: true, steps: 10, after: 1050 });
      await framePoint(frame, '.tut-cut-card >> nth=0', { steps: 16, pauseMs: 150 });
      await framePoint(frame, '.tut-cut-card >> nth=1', { steps: 12, pauseMs: 130 });
      await framePoint(frame, '.tut-chapter >> nth=0', { steps: 14, pauseMs: 140 });
      await framePoint(frame, '.tut-rail', { steps: 10, pauseMs: 110 });
      await ctx.caption('Tutorial keeps two cuts, chapters, quick start and downloads without horizontal scroll.');
      await ctx.wait(0.9);
      await ctx.wait(0.4);
      await closeMobileStage(ctx.page);
    },
  },

  'c13-offline': {
    topic: 'PWA',
    async run(ctx) {
      await ctx.reset('/', 800);
      const frame = await openMobileStage(ctx.page, ctx.baseUrl, {
        route: '/build/demo_hk_end',
        kicker: 'Installable PWA',
        title: 'Install once.<br><em>Plan anywhere.</em>',
        sub: 'Atlas ships as an installable Progressive Web App. The shell and core data shards are precached; sprites and Codex load on demand.',
        bullets: [
          ['Offline-ready precache', 'App shell + data shards, ready offline'],
          ['Workbench fits a phone', 'Roster rows, traited slots, More gear and autosave'],
          ['Videos stay online', 'MP4s are excluded from the service worker'],
        ],
        badges: ['Installable PWA', 'Offline shell + data', 'Sprites cached on demand'],
      });
      await ctx.page.waitForTimeout(350);
      ctx.markIn();
      await ctx.caption('Install Atlas as a PWA — the app shell and core data are precached for offline use.');
      await ctx.wait(0.75);
      await framePoint(frame, '.wb-row[data-slot-index="0"] .wb-row-creature', { steps: 16, pauseMs: 150 });
      await framePoint(frame, '.wb-row[data-slot-index="1"] .wb-tslot.is-fused', { steps: 14, pauseMs: 140 });
      await ctx.wait(0.6);
      await ctx.caption('The mobile Workbench keeps roster rows, trait slots and row More gear.');
      await ctx.wait(0.45);
      await framePoint(frame, '.wb-row[data-slot-index="0"] .wb-row-more-btn', { click: true, steps: 12, after: 700 });
      await framePoint(frame, '.wb-acc-wrap[data-acc="artifactSlots"] .obs-acc-head', { click: true, steps: 12, after: 650 }).catch(() => {});
      await ctx.wait(0.3);
      await ctx.caption('Sprites load on demand; Tutorial videos stay online — nothing heavy is forced into the install.');
      await ctx.wait(0.65);
      await framePoint(frame, '.wb-more-bar, .wb-row-more', { steps: 12, pauseMs: 130 }).catch(() => {});
      await ctx.wait(0.6);
      await closeMobileStage(ctx.page);
    },
  },
};
