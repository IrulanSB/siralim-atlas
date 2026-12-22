/** Chapters 9–13: Playbook, Codex, Data ledger, Submit & Shared, Mobile & PWA. */
import { openMobileStage, closeMobileStage, framePoint } from '../capture-kit.mjs';

const cap = async (ctx, html, sec) => { await ctx.caption(html); await ctx.wait(sec); };

async function openPlaybook(ctx, preset = null) {
  await ctx.reset('/build/demo_hk_end/playbook', 900);
  await ctx.page.waitForSelector('.pb-pager', { timeout: 8000 });
  if (preset === 'compact') {
    await ctx.page.locator('.pb-preset-chip').filter({ hasText: 'Compact' }).click();
    await ctx.page.waitForTimeout(700);
  }
  await ctx.page.waitForTimeout(650);
}

async function jumpPlaybook(ctx, label) {
  const sel = ctx.page.locator('.pb-pager-select');
  const value = await sel.evaluate((el, lab) => [...el.options].find((o) => o.textContent.includes(lab))?.value, label);
  if (value) await sel.selectOption(value);
  await ctx.page.waitForTimeout(850);
}

async function openCodex(ctx) {
  await ctx.reset('/codex', 900);
  await ctx.page.waitForSelector('.codex-row', { timeout: 8000 });
  await ctx.page.waitForTimeout(500);
}

async function selectSubmitBuild(ctx, match) {
  const sel = ctx.page.locator('.submit-page select').first();
  const value = await sel.evaluate((el, pat) => {
    const re = new RegExp(pat);
    return [...el.options].find((o) => re.test(o.textContent || ''))?.value;
  }, match);
  if (value) await sel.selectOption(value);
  await ctx.page.waitForTimeout(650);
}

async function openSubmit(ctx) {
  await ctx.reset('/submit', 900);
  await ctx.page.waitForSelector('.submit-source-tab', { timeout: 8000 });
  await ctx.page.waitForTimeout(350);
}

async function fillSubmit(ctx) {
  await ctx.page.locator('input[placeholder="Public credit name"]').fill('Tour Demo');
  const era = ctx.page.locator('.submit-page select, main select').nth(1);
  await era.selectOption({ label: 'Story · RD 1–64' }).catch(async () => { await era.selectOption({ index: 1 }); });
  await ctx.page.getByRole('button', { name: 'Combo', exact: true }).click();
  await ctx.page.getByRole('button', { name: 'Boss killer', exact: true }).click();
  await ctx.page.locator('textarea[placeholder^="One or two sentences"]').fill('Partial Hell Knight shell that swaps in Asura attackers on the way to Late.');
  await ctx.page.locator('textarea[placeholder^="How the party works"]').fill('Open with Skeleton Sniper and Skeleton Gunslinger, then swap in Asura Bonebreaker and Asura Gutslasher at RD 52. Keep it legal, keep it simple.');
  await ctx.page.waitForTimeout(450);
}

export const PART4 = {
  /* ----------------------------- Playbook ----------------------------- */

  'c9-full': {
    topic: 'Playbook',
    async run(ctx) {
      await openPlaybook(ctx);
      ctx.markIn();
      await ctx.caption('Playbook turns a saved build into a print-ready guide.');
      await ctx.wait(0.7);
      await ctx.callout('.pb-preset-chips', 'Compact · 23 pages  |  Full · 70 pages');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.point('.pb-preset-chip:has-text("Full")', { steps: 12, pauseMs: 110 });
      await ctx.caption('Jump straight to a section from the contents — Party slots.');
      await ctx.wait(0.4);
      await ctx.click('.pb-toc-row:has-text("Party slots")', { steps: 14, after: 850 });
      await ctx.callout('.pb-pager', 'Page 2 / 70 · section jumps included');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await cap(ctx, 'Full runs 70 A4 pages: contents, slots, team rules, acquisition, shopping and commentary.', 1.4);
      await ctx.point('.pb-sheet', { steps: 12, pauseMs: 110 });
      await ctx.click('.pb-pager-btn:has-text("Next")', { steps: 12, after: 850 });
      await ctx.callout('.pb-pager', 'Page 3 / 70 · section jumps included');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.point('.pb-pager-select', { steps: 12, pauseMs: 100 });
      await ctx.callout('.pb-pager-buttons', 'Prev · Next · section jump list');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await cap(ctx, 'Every sheet prints cleanly to A4 or US Letter.', 1.3);
      await ctx.point('.pb-sheet', { steps: 10, pauseMs: 100 });
      await ctx.wait(0.4);
    },
  },

  'c9-compact': {
    topic: 'Playbook',
    async run(ctx) {
      await openPlaybook(ctx);
      ctx.markIn();
      await ctx.caption('Compact squeezes the same plan into 23 pages for quick reference.');
      await ctx.wait(0.8);
      await ctx.click('.pb-preset-chip:has-text("Compact")', { steps: 14, after: 950 });
      await ctx.callout('.pb-pager', 'Compact · 23 pages');
      await ctx.wait(1.8);
      await ctx.clearCallout();
      await cap(ctx, 'Switch back to Full whenever you want every source.', 1.0);
      await ctx.click('.pb-preset-chip:has-text("Full")', { steps: 12, after: 950 });
      await ctx.callout('.pb-pager', 'Full · 70 pages');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.point('.pb-pager', { steps: 10, pauseMs: 110 });
      await ctx.wait(0.6);
    },
  },

  'c9-sections': {
    topic: 'Playbook',
    async run(ctx) {
      await openPlaybook(ctx);
      ctx.markIn();
      await ctx.caption('Jump to a section: party slots, team rules, acquisition, shopping, sources or commentary.');
      await ctx.wait(0.8);
      await jumpPlaybook(ctx, 'Team rules');
      await ctx.callout('.pb-pager', 'Team rules · section jump');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.point('.pb-sheet', { steps: 12, pauseMs: 110 });
      await cap(ctx, 'Acquisition route and shopping list turn the build into a step-by-step to-do list.', 1.0);
      await jumpPlaybook(ctx, 'Shopping list');
      await ctx.callout('.pb-pager', 'Shopping list · exact items and sources');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await ctx.point('.pb-sheet', { steps: 10, pauseMs: 100 });
      await ctx.point('.pb-sheet', { steps: 8, pauseMs: 100 });
      await ctx.caption('Author commentary and macros print right beside the loadout.');
      await ctx.wait(0.5);
      await jumpPlaybook(ctx, 'Author commentary');
      await ctx.callout('.pb-pager', 'Author commentary & macros');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.point('.pb-pager-btn:has-text("Prev")', { steps: 12, pauseMs: 110 });
      await cap(ctx, 'Each section starts on its own page and keeps evidence attached.', 1.0);
      await jumpPlaybook(ctx, 'Sources');
      await ctx.callout('.pb-pager', 'Sources & evidence');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.point('.pb-sheet', { steps: 12, pauseMs: 110 });
      await ctx.wait(0.5);
    },
  },

  'c9-checklist': {
    topic: 'Playbook',
    async run(ctx) {
      await openPlaybook(ctx);
      await jumpPlaybook(ctx, 'Shopping list');
      ctx.markIn();
      await ctx.caption('On the shopping list, tick items off as you collect them.');
      await ctx.wait(0.7);
      await ctx.point('.pb-check >> nth=0', { click: true, steps: 14, after: 600 });
      await ctx.point('.pb-check >> nth=1', { click: true, steps: 12, after: 600 });
      await ctx.callout('.pb-sheet', 'Check-off progress is stored per build');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await cap(ctx, 'Progress is saved in this browser — close the tab and come back later.', 2.0);
      await ctx.point('.pb-check >> nth=2', { click: true, steps: 14, after: 500 });
      await ctx.wait(0.5);
      await cap(ctx, 'Options control sections, ticks, margins, ink and page size.', 2.2);
      await ctx.point('.pb-options-toggle', { steps: 12, pauseMs: 110 });
      await ctx.click('.pb-options-toggle', { steps: 8, after: 650 });
      await ctx.callout('.pb-options', 'Sheet options: preset · paper · detail · sections');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.45);
    },
  },

  'c9-export': {
    topic: 'Playbook',
    async run(ctx) {
      await openPlaybook(ctx);
      ctx.markIn();
      await ctx.caption('Print / Save PDF hands the sheets to your browser’s print dialog.');
      await ctx.wait(0.7);
      await ctx.callout('.pb-print-btn', 'Print / Save PDF · print-safe CSS');
      await ctx.wait(2.0);
      await ctx.clearCallout();
      await ctx.point('.pb-print-btn', { steps: 12, pauseMs: 110 });
      await cap(ctx, 'Export offers Markdown, HTML, JSON and the print document.', 1.2);
      await ctx.click('.pb-export-btn', { steps: 14, after: 600 });
      await ctx.callout('.pb-more-wrap, .pb-export-btn', 'Export: Markdown · HTML · JSON · document');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.4);
      await ctx.caption('Share creates a snapshot link so the Playbook travels with its build.');
      await ctx.wait(0.5);
      await ctx.click('.pb-share-btn', { steps: 14, after: 700 });
      await ctx.page.waitForSelector('.modal-card', { timeout: 5000 });
      await ctx.wait(0.4);
      await ctx.callout('.modal-card', 'Share snapshot · link + code');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.point('.modal-card .modal-head', { steps: 8, pauseMs: 90 }).catch(() => {});
      await ctx.wait(0.6);
    },
  },

  /* ----------------------------- Codex ----------------------------- */

  'c10-search': {
    topic: 'Codex',
    async run(ctx) {
      await openCodex(ctx);
      ctx.markIn();
      await ctx.caption('Codex is the searchable sourcebook: creatures, traits, spells, artifacts, gems, relics, perks, cards and Reference.');
      await ctx.wait(1.1);
      await ctx.callout('.codex-tabs', 'Ten tabs · 1,362 creatures · 1,780 traits · 747 spells');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.point('#codex-tab-traits', { steps: 12, pauseMs: 100 });
      await ctx.point('#codex-tab-spells', { steps: 12, pauseMs: 100 });
      await ctx.point('#codex-tab-creatures', { steps: 12, pauseMs: 100 });
      await ctx.caption('Search by name, family, trait text, material or source — try <em>automaton</em>.');
      await ctx.wait(0.5);
      await ctx.typeInto('.codex-page input[type="search"]', 'automaton', { delay: 42, after: 500 });
      await ctx.page.waitForTimeout(400);
      await ctx.point('.codex-creature-row >> nth=0', { steps: 12, pauseMs: 120 });
      await ctx.callout('.codex-creature-row >> nth=0', 'Ancient Automaton · Sorcery · family Automaton');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await cap(ctx, 'Every row carries a sprite, stats, innate trait preview and source count.', 0.8);
      await ctx.point('.codex-creature-row >> nth=0', { steps: 10, pauseMs: 100 });
      await ctx.point('.codex-creature-side >> nth=0', { steps: 10, pauseMs: 100 }).catch(() => {});
      await ctx.caption('Class chips, favorites, recents and sort keep results tidy.');
      await ctx.wait(0.6);
      await ctx.click('.codex-chip:has-text("Sorcery")', { steps: 12, after: 500 });
      await ctx.page.waitForTimeout(450);
      await ctx.point('.codex-creature-row >> nth=0', { steps: 10, pauseMs: 110 }).catch(() => {});
      await ctx.callout('.codex-shelf-filters', 'Class chips · favorites · recents · sort');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.point('.codex-viewtoggle, .codex-shelf-summary', { steps: 10, pauseMs: 100 }).catch(() => {});
      await ctx.wait(0.5);
    },
  },

  'c10-detail': {
    topic: 'Codex',
    async run(ctx) {
      await openCodex(ctx);
      await ctx.typeInto('.codex-page input[type="search"]', 'automaton', { delay: 18, after: 500 });
      await ctx.click('.codex-creature-open >> nth=0', { steps: 10, after: 700 });
      await ctx.page.waitForSelector('.codex-modal', { timeout: 6000 });
      await ctx.page.waitForTimeout(400);
      ctx.markIn();
      await ctx.caption('Open a creature for base stats, innate trait, sources and where to find it.');
      await ctx.wait(0.9);
      await ctx.callout('.codex-modal .codex-stats', 'Base stats vs class average');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.caption('Traits link to their own entries; Favorite and Copy link save the page.');
      await ctx.wait(0.7);
      await ctx.point('.codex-modal .codex-inline-link >> nth=0', { steps: 12, pauseMs: 110 });
      await ctx.click('.codex-modal button:has-text("Favorite")', { steps: 12, after: 500 });
      await ctx.point('.codex-modal button:has-text("Copy link")', { steps: 12, pauseMs: 110 });
      await ctx.caption('Sources stay attached to every record.');
      await ctx.wait(0.5);
      await ctx.scrollToSel('.codex-source-section >> nth=0', 'center', 650);
      await ctx.callout('.codex-source-section >> nth=0', 'Source claims with links');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await cap(ctx, 'Close and keep browsing with Previous / Next entry.', 0.9);
      await ctx.point('.codex-modal button[aria-label="Next entry"]', { steps: 12, pauseMs: 110 });
      await ctx.click('.codex-modal button[aria-label="Close dialog"]', { steps: 10, after: 450 });
    },
  },

  'c10-spells': {
    topic: 'Codex',
    async run(ctx) {
      await openCodex(ctx);
      ctx.markIn();
      await ctx.caption('Spells have their own filters: class, charges, tags and More filters.');
      await ctx.wait(0.7);
      await ctx.click('#codex-tab-spells', { steps: 14, after: 650 });
      await ctx.callout('.codex-tabs', 'Spells · 747 entries');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('Search by effect or source, and sort by charges or name.');
      await ctx.wait(0.5);
      await ctx.typeInto('.codex-page input[type="search"]', 'fire', { delay: 45, after: 600 });
      await ctx.callout('.codex-shelf-filters', 'Class · charges · More filters');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.caption('Open any spell for charges, class, effect and sources.');
      await ctx.wait(0.6);
      await ctx.point('.codex-spell-row >> nth=0', { steps: 12, pauseMs: 120 });
      await ctx.click('.codex-spell-row >> nth=0', { steps: 10, after: 700 });
      await ctx.page.waitForSelector('.codex-modal', { timeout: 6000 });
      await ctx.wait(0.5);
      await ctx.point('.codex-modal', { steps: 10, pauseMs: 110 });
      await ctx.callout('.codex-modal .codex-detail', 'Charges · class · effect · sources');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('Status terms render with animated inline icons throughout.');
      await ctx.wait(0.8);
      await ctx.scrollToSel('.codex-source-section', 'center', 650).catch(() => {});
      await ctx.point('.codex-source-section >> nth=0', { steps: 10, pauseMs: 110 }).catch(() => {});
      await ctx.wait(1.0);
    },
  },

  'c10-reference': {
    topic: 'Codex',
    async run(ctx) {
      await openCodex(ctx);
      ctx.markIn();
      await ctx.caption('Reference tables cover gods, avatars, guilds, statuses, realms, nemeses and favor.');
      await ctx.wait(0.6);
      await ctx.click('#codex-tab-reference', { steps: 14, after: 700 });
      await ctx.callout('.codex-ref-nav', 'Nine reference tables · 324 rows');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('Jump to Status effects — each row carries its animated in-game icon.');
      await ctx.wait(0.6);
      await ctx.click('.codex-ref-nav .codex-chip:has-text("Status effects")', { steps: 12, after: 700 });
      await ctx.wait(1.1);
      await ctx.callout('.codex-status-item >> nth=0', 'Status effect · animated icon · duration · description');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.point('.codex-status-glyph >> nth=2', { steps: 12, pauseMs: 110 });
      await ctx.wait(0.7);
    },
  },

  /* ----------------------------- Data ledger ----------------------------- */

  'c11-coverage': {
    topic: 'Data',
    async run(ctx) {
      await ctx.reset('/data', 900);
      await ctx.page.waitForSelector('.data-page', { timeout: 8000 });
      await ctx.page.waitForTimeout(600);
      ctx.markIn();
      await ctx.caption('The Data ledger shows what Atlas knows and how it knows it.');
      await ctx.wait(0.8);
      await ctx.callout('.data-hero', '99.5% of 7,317 indexed records list a source');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.caption('Source labels: Game, Wiki, Game + Wiki or Unknown — never invented.');
      await ctx.wait(0.5);
      await ctx.callout('[aria-labelledby="source-labels-title"]', 'Game · Wiki · Game + Wiki · Unknown');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await cap(ctx, 'Snapshot tiles count ruleset, build, creatures, scenarios, Shared builds and Atlas guides.', 1.0);
      await ctx.point('.data-tile-grid', { steps: 10, pauseMs: 110 });
      await ctx.callout('.data-tile-grid', 'Snapshot facts');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.caption('Coverage by record type shows sourced % — unknowns stay explicit.');
      await ctx.wait(0.4);
      await ctx.scrollToSel('[aria-labelledby="coverage-title"]', 'start', 750);
      await ctx.callout('[aria-labelledby="coverage-title"]', 'Coverage by record type');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.scrollBy(260, 650);
      await ctx.point('.coverage-table', { steps: 12, pauseMs: 110 });
      await ctx.caption('Scenario readiness, open gaps and Shared builds follow below.');
      await ctx.wait(1.2);
    },
  },

  'c11-gaps': {
    topic: 'Data',
    async run(ctx) {
      await ctx.reset('/data', 900);
      await ctx.page.waitForSelector('.data-page', { timeout: 8000 });
      await ctx.page.waitForTimeout(600);
      ctx.markIn();
      await ctx.caption('Switch to Data explorer to search all 7,317 indexed records.');
      await ctx.wait(0.6);
      await ctx.click('.obs-tab:has-text("Data explorer")', { steps: 14, after: 650 });
      await ctx.page.waitForTimeout(850);
      await ctx.callout('.data-cat-grid', 'Categories: creatures, traits, spells, relics, scenarios…');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.caption('Search by name, trait or source — try <em>burning</em>.');
      await ctx.wait(0.5);
      await ctx.typeInto('input[aria-label="Search records"]', 'burning', { delay: 45, after: 600 });
      await ctx.caption('Open any record for fields, sources and acquisition in a drawer.');
      await ctx.wait(0.5);
      await ctx.click('.data-ex-name-btn >> nth=0', { steps: 12, after: 650 });
      await ctx.page.waitForSelector('.data-drawer', { timeout: 5000 });
      await ctx.wait(0.5);
      await ctx.callout('.data-drawer', 'Record details · fields · sources · raw JSON');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await ctx.click('.data-drawer-close', { steps: 10, after: 450 });
      await ctx.wait(0.3);
      await ctx.click('.data-cat-btn:has-text("Traits")', { steps: 12, after: 450 });
      await ctx.page.waitForTimeout(650);
      await ctx.point('.data-explorer-row >> nth=0', { steps: 10, pauseMs: 100 });
      await ctx.caption('Filter by source badges or category chips to audit any slice.');
      await ctx.wait(1.5);
      await ctx.callout('.data-source-chips', 'All sources · Game · Wiki · Game + Wiki · Unknown');
      await ctx.wait(1.2);
      await ctx.clearCallout();
    },
  },

  /* ----------------------------- Submit ----------------------------- */

  'c12-pick': {
    topic: 'Submit',
    async run(ctx) {
      await openSubmit(ctx);
      ctx.markIn();
      await ctx.caption('Submit starts from any saved build — here a partial 4-of-6 Mid party.');
      await ctx.wait(0.7);
      await selectSubmitBuild(ctx, '\\(Mid\\)');
      await ctx.page.locator('#submit-title').fill('Hell Knight — Infernal Vanguard (Mid)').catch(() => {});
      await ctx.page.waitForTimeout(400);
      await ctx.callout('.submit-build-alert.is-partial', 'Legal partial party · 4/6 creatures');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await ctx.caption('Partial parties of 1–6 creatures are allowed when they are legal.');
      await ctx.wait(0.8);
      await ctx.point('.submit-build-preview a:has-text("Edit in workbench")', { steps: 12, pauseMs: 110 });
      await ctx.caption('Or paste a share code, link or JSON export instead.');
      await ctx.wait(0.5);
      await ctx.click('.submit-source-tab:has-text("Paste")', { steps: 12, after: 600 });
      await ctx.point('.submit-page textarea >> nth=0', { steps: 10, pauseMs: 110 });
      await ctx.callout('.submit-paste', 'Paste SA1… code, share link or JSON');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.click('.submit-source-tab:has-text("Saved build")', { steps: 10, after: 500 });
      await ctx.wait(0.4);
    },
  },

  'c12-form': {
    topic: 'Submit',
    async run(ctx) {
      await openSubmit(ctx);
      ctx.markIn();
      await ctx.caption('Fill the public card: credit name, era, tags, short summary and strategy.');
      await ctx.wait(0.7);
      await ctx.typeInto('input[placeholder="Public credit name"]', 'Tour Demo', { delay: 45, after: 220 });
      const era = ctx.page.locator('.submit-page select, main select').nth(1);
      await era.selectOption({ label: 'Story · RD 1–64' }).catch(() => era.selectOption({ index: 1 }));
      await ctx.wait(0.35);
      await ctx.click('.chip:has-text("Combo")', { steps: 10, after: 250 });
      await ctx.point('.chip:has-text("Boss killer")', { steps: 10, pauseMs: 100 });
      await ctx.click('.chip:has-text("Boss killer")', { steps: 6, after: 350 });
      await ctx.caption('Watch the Checks rail: blockers turn into ticks as fields are filled.');
      await ctx.wait(0.7);
      await ctx.calloutText('Credit name (2–60)', 'Live preflight checks');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.caption('The strategy field wants setup, turn order, gear priorities and caveats.');
      await ctx.wait(0.4);
      await ctx.click('textarea[placeholder^="One or two sentences"]', { steps: 8, after: 200 });
      await ctx.typeInto('textarea[placeholder^="One or two sentences"]', 'Partial Hell Knight shell that swaps in Asura attackers on the way to Late.', { delay: 8, after: 250 });
      await ctx.click('textarea[placeholder^="How the party works"]', { steps: 8, after: 200 });
      await ctx.typeInto('textarea[placeholder^="How the party works"]', 'Open with Skeleton Sniper and Skeleton Gunslinger, then swap in Asura Bonebreaker and Asura Gutslasher at RD 52.', { delay: 6, after: 350 });
      await ctx.caption('Open More commentary for optional guide sections and content notes.');
      await ctx.wait(0.4);
      await ctx.scrollToSel('.submit-more-acc .obs-acc-head', 'center', 600);
      await ctx.click('.submit-more-acc .obs-acc-head', { steps: 12, after: 600 });
      await ctx.callout('.submit-more-acc', 'More commentary: optional sections · content notes');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.caption('Toggle Public card and Reviewer snapshot in the live preview.');
      await ctx.wait(0.5);
      await ctx.click('.submit-preview-tab:has-text("Reviewer")', { steps: 12, after: 600 });
      await ctx.wait(0.5);
      await ctx.callout('.submit-live-preview', 'Reviewer snapshot · full fields + raw commentary');
      await ctx.wait(1.5);
      await ctx.clearCallout();
    },
  },

  'c12-preview': {
    topic: 'Submit',
    async run(ctx) {
      await openSubmit(ctx);
      await fillSubmit(ctx);
      await ctx.scrollToSel('.submit-live-preview', 'center', 700);
      await ctx.page.waitForTimeout(300);
      ctx.markIn();
      await ctx.caption('The live preview shows the Public card exactly as reviewers will see it.');
      await ctx.wait(0.7);
      await ctx.callout('.submit-live-preview .submit-public-card', 'Public card preview');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.caption('Switch to Reviewer snapshot for full commentary and provenance.');
      await ctx.wait(0.5);
      await ctx.click('.submit-preview-tab:has-text("Reviewer")', { steps: 12, after: 650 });
      await ctx.wait(0.5);
      await ctx.callout('.submit-live-preview .submit-reviewer', 'Reviewer snapshot · metadata + commentary + snapshot');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await ctx.caption('Scroll on for the full slot snapshot and validation issues.');
      await ctx.wait(0.7);
      await ctx.scrollToSel('.submit-live-preview .submit-live-body', 'center', 600);
      await ctx.scrollBy(240, 650);
      await ctx.point('.submit-live-body .submit-reviewer-block >> nth=2', { steps: 10, pauseMs: 100 }).catch(() => {});
      await ctx.caption('The GitHub issue and packet are public — never include private details.');
      await ctx.wait(0.5);
      await ctx.scrollToSel('#submit-step-3', 'center', 700);
      await ctx.callout('#submit-step-3 .submit-privacy-card', 'Public submission · owner review before anything publishes');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await ctx.point('#submit-step-3 .submit-privacy-card', { steps: 10, pauseMs: 100 });
      await ctx.wait(0.5);
    },
  },

  'c12-packet': {
    topic: 'Submit',
    async run(ctx) {
      await openSubmit(ctx);
      await fillSubmit(ctx);
      await ctx.scrollToSel('.submit-submit-btn', 'center', 800);
      await ctx.page.waitForTimeout(350);
      ctx.markIn();
      await ctx.caption('Preflight green? Copy the packet and open the GitHub issue form.');
      await ctx.wait(0.8);
      await ctx.callout('.submit-submit-btn', 'Copies JSON packet · saves local receipt · opens GitHub');
      await ctx.wait(1.8);
      await ctx.clearCallout();
      await ctx.point('.submit-submit-btn', { steps: 12, pauseMs: 120 });
      await ctx.caption('The packet carries metadata, public credit, commentary and the build snapshot.');
      await ctx.wait(1.3);
      await ctx.caption('Open Packet JSON preview to inspect exactly what gets posted.');
      await ctx.wait(0.5);
      await ctx.scrollToSel('.submit-packet-preview .obs-acc-head', 'center', 750);
      await ctx.click('.submit-packet-preview .obs-acc-head', { steps: 12, after: 600 });
      await ctx.page.waitForTimeout(500);
      await ctx.callout('.submit-packet-preview', 'Packet JSON preview · format v2');
      await ctx.wait(1.7);
      await ctx.clearCallout();
      await ctx.caption('Nothing publishes automatically: the issue is the public review thread.');
      await ctx.wait(0.7);
      await ctx.scrollToSel('#submit-step-3 .submit-privacy-card', 'center', 700);
      await ctx.callout('#submit-step-3 .submit-privacy-card', 'Shared builds starts empty · owner-approved only');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await cap(ctx, 'Shared builds starts empty — no seeded records, nothing publishes without owner review.', 1.6);
      await ctx.point('#submit-step-3 .submit-privacy-card', { steps: 10, pauseMs: 100 });
      await ctx.wait(0.5);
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
        sub: 'The same app reflows to a 390px phone: compact toolbars, roomy saved cards and a five-tab bottom nav.',
        bullets: [
          ['Real saved builds on mobile', 'The same local library, spec seals and party tiles'],
          ['Five-tab bottom nav', 'Builds · Compare · Codex · Data · Tutorial'],
          ['Tutorial on a phone', 'Two cuts, chapters, quick start, transcript'],
        ],
        badges: ['390 × 844 viewport', 'No horizontal scroll', 'Dark & gold'],
      });
      await ctx.page.waitForTimeout(300);
      ctx.markIn();
      await ctx.caption('On a 390-pixel phone, the same app reflows: compact toolbars and roomy saved cards.');
      await ctx.wait(0.8);
      await framePoint(frame, '.build-card .build-card-title >> nth=0', { steps: 22, pauseMs: 200 });
      await framePoint(frame, '.build-card .build-card-title >> nth=1', { steps: 18, pauseMs: 160 });
      await ctx.wait(1.2);
      await ctx.caption('Five bottom tabs: Builds, Compare, Codex, Data and Tutorial.');
      await ctx.wait(0.5);
      await framePoint(frame, '.mobile-nav-link >> nth=0', { steps: 14, pauseMs: 130 });
      await framePoint(frame, '.mobile-nav-link >> nth=1', { steps: 8, pauseMs: 100 });
      await framePoint(frame, '.mobile-nav-link >> nth=2', { steps: 8, pauseMs: 100 });
      await framePoint(frame, '.mobile-nav-link >> nth=3', { steps: 8, pauseMs: 100 });
      await framePoint(frame, '.mobile-nav-link >> nth=4', { steps: 10, pauseMs: 130 });
      await ctx.wait(0.3);
      await ctx.caption('Tap Tutorial for cuts, chapters, quick start and downloads.');
      await ctx.wait(0.5);
      await framePoint(frame, '.mobile-nav-link >> nth=4', { click: true, steps: 8, after: 1100 });
      await framePoint(frame, '.tut-chapter >> nth=0', { steps: 18, pauseMs: 180 });
      await framePoint(frame, '.tut-rail', { steps: 12, pauseMs: 140 });
      await ctx.wait(1.2);
      await ctx.caption('Everything fits without horizontal scroll — cuts, chapters and quick start.');
      await ctx.wait(0.6);
      await framePoint(frame, '.tut-cut-card >> nth=1', { click: true, steps: 14, after: 1100 });
      await framePoint(frame, '.tut-chapter >> nth=1', { steps: 16, pauseMs: 160 });
      await ctx.wait(1.2);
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
        sub: 'Atlas ships as an installable Progressive Web App. The shell and core data are precached; sprites and Codex load on demand.',
        bullets: [
          ['25-entry offline precache', 'App shell + data shards, ready offline'],
          ['Workbench fits a phone', 'Party rail, six sections, drawers and autosave'],
          ['Videos stay online', 'MP4s are excluded from the service worker'],
        ],
        badges: ['Installable PWA', 'Offline shell + data', 'Sprites cached on demand'],
      });
      await ctx.page.waitForTimeout(300);
      ctx.markIn();
      await ctx.caption('Install Atlas as a PWA — the app shell and core data are precached for offline use.');
      await ctx.wait(0.9);
      await framePoint(frame, '.wb-rail-main >> nth=1', { click: true, steps: 18, pauseMs: 180, after: 650 });
      await ctx.caption('The mobile Workbench keeps the party rail, six sections and drawers.');
      await ctx.wait(0.7);
      await framePoint(frame, '.wb-strip-advisor', { steps: 16, pauseMs: 170 });
      await framePoint(frame, '.wb-acc-wrap[data-acc="artifactSlots"] .obs-acc-head', { steps: 16, pauseMs: 170 });
      await framePoint(frame, '.wb-acc-wrap[data-acc="artifactSlots"] .obs-acc-head', { click: true, steps: 8, after: 700 });
      await ctx.caption('25 precache entries cover the shell and data; sprites load on demand.');
      await ctx.wait(0.6);
      await framePoint(frame, '.wb-tier-presets .wb-preset-chip >> nth=2', { steps: 16, pauseMs: 180 });
      await ctx.wait(0.3);
      await ctx.caption('Tutorial videos stay online — nothing heavy is forced into the install.');
      await ctx.wait(0.6);
      await framePoint(frame, '.wb-card[data-wb-section="fusion"]', { steps: 16, pauseMs: 160 });
      await ctx.wait(0.8);
      await closeMobileStage(ctx.page);
    },
  },
};
