/** Chapters 9–13: Playbook, Codex, Data ledger, Submit & Shared, Mobile & PWA. */
import { openMobileStage, closeMobileStage, framePoint, sleep, installMiniCursor } from '../capture-kit.mjs';

const cap = async (ctx, html, sec) => { await ctx.caption(html); await ctx.wait(sec); };

async function openPlaybook(ctx, preset = null) {
  await ctx.reset('/build/demo_hk_end/playbook', 900);
  await ctx.page.waitForSelector('.pb-pager', { timeout: 8000 });
  if (preset === 'compact') await ctx.page.locator('.pb-preset-chip').filter({ hasText: 'Compact' }).click();
  if (preset === 'compact') await ctx.page.waitForTimeout(700);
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
  await ctx.page.waitForSelector('.codex-tab', { timeout: 8000 });
  await ctx.page.waitForTimeout(500);
}

async function openSubmit(ctx, mid = true) {
  await ctx.reset('/submit', 900);
  await ctx.page.waitForSelector('.submit-source-tab', { timeout: 8000 });
  if (mid) {
    const sel = ctx.page.locator('.submit-page select, main select').first();
    const value = await sel.evaluate((el) => [...el.options].find((o) => /\(Mid\)/.test(o.textContent || ''))?.value);
    if (value) await sel.selectOption(value);
    await ctx.page.waitForTimeout(650);
  }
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
      await ctx.callout('.pb-preset-chips', 'Compact · 23 pages  |  Full · 70 pages');
      await ctx.wait(2.0);
      await ctx.clearCallout();
      await ctx.point('.pb-preset-chip:has-text("Full")', { steps: 14, pauseMs: 140 });
      await ctx.caption('Full runs 70 A4 pages: contents, party slots, team rules, acquisition, shopping and commentary.');
      await ctx.click('.pb-toc-row:has-text("Party slots")', { steps: 16, after: 850 });
      await ctx.callout('.pb-pager', 'Page 2 / 70 · section jumps included');
      await ctx.wait(2.2);
      await ctx.clearCallout();
      await cap(ctx, 'Next / Prev and the section jump list keep 70 pages navigable.', 2.4);
      await ctx.point('.pb-pager-select', { steps: 14, pauseMs: 140 });
      await ctx.callout('.pb-pager-buttons', 'Prev · Next · section jump');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await cap(ctx, 'Every sheet prints cleanly to A4 or US Letter.', 2.4);
      await ctx.point('.pb-sheet', { steps: 12, pauseMs: 140 });
    },
  },

  'c9-compact': {
    topic: 'Playbook',
    async run(ctx) {
      await openPlaybook(ctx);
      ctx.markIn();
      await ctx.caption('Compact squeezes the same plan into 23 pages for quick reference.');
      await ctx.click('.pb-preset-chip:has-text("Compact")', { steps: 16, after: 900 });
      await ctx.callout('.pb-pager', 'Compact · 23 pages');
      await ctx.wait(1.8);
      await ctx.clearCallout();
      await cap(ctx, 'Switch back to Full whenever you want every source.', 2.2);
      await ctx.click('.pb-preset-chip:has-text("Full")', { steps: 14, after: 900 });
      await ctx.point('.pb-pager', { steps: 10, pauseMs: 120 });
    },
  },

  'c9-sections': {
    topic: 'Playbook',
    async run(ctx) {
      await openPlaybook(ctx);
      ctx.markIn();
      await ctx.caption('Jump to a section: party slots, team rules, acquisition, shopping, sources or commentary.');
      await jumpPlaybook(ctx, 'Team rules');
      await ctx.callout('.pb-pager', 'Team rules · section jump');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.point('.pb-sheet', { steps: 14, pauseMs: 140 });
      await cap(ctx, 'Acquisition route and shopping list turn the build into a step-by-step to-do list.', 2.8);
      await jumpPlaybook(ctx, 'Shopping list');
      await ctx.callout('.pb-pager', 'Shopping list · exact items and sources');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await ctx.point('.pb-sheet', { steps: 10, pauseMs: 120 });
      await ctx.point('.pb-sheet', { steps: 8, pauseMs: 120 });
      await cap(ctx, 'Author commentary and macros print right beside the loadout.', 2.6);
      await jumpPlaybook(ctx, 'Author commentary');
      await ctx.callout('.pb-pager', 'Author commentary & macros · page 69');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.point('.pb-pager-btn:has-text("Prev")', { steps: 14, pauseMs: 140 });
      await cap(ctx, 'Each section starts on its own page and keeps evidence attached.', 2.6);
      await jumpPlaybook(ctx, 'Sources');
      await ctx.point('.pb-sheet', { steps: 12, pauseMs: 120 });
    },
  },

  'c9-checklist': {
    topic: 'Playbook',
    async run(ctx) {
      await openPlaybook(ctx);
      await jumpPlaybook(ctx, 'Shopping list');
      ctx.markIn();
      await ctx.caption('On the shopping list, tick items off as you collect them.');
      await ctx.point('.pb-check >> nth=0', { click: true, steps: 18, after: 600 });
      await ctx.point('.pb-check >> nth=1', { click: true, steps: 14, after: 600 });
      await ctx.callout('.pb-sheet', 'Check-off progress is stored per build');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await cap(ctx, 'Progress is saved in this browser — close the tab and come back later.', 2.8);
      await ctx.point('.pb-check >> nth=2', { click: true, steps: 16, after: 500 });
      await ctx.wait(0.6);
      await cap(ctx, 'Options control sections, ticks, margins, ink and page size.', 2.7);
      await ctx.point('.pb-options-toggle', { steps: 14, pauseMs: 120 });
      await ctx.click('.pb-options-toggle', { steps: 8, after: 600 });
      await ctx.callout('.pb-options-panel, .pb-options, .modal-card, .pb-more-wrap', 'Options: sections · ticks · margins · ink · page size');
      await ctx.wait(1.4);
    },
  },

  'c9-export': {
    topic: 'Playbook',
    async run(ctx) {
      await openPlaybook(ctx);
      ctx.markIn();
      await ctx.caption('Print / Save PDF hands the sheets to your browser’s print dialog.');
      await ctx.callout('.pb-print-btn', 'Print / Save PDF · print-safe CSS');
      await ctx.wait(2.4);
      await ctx.clearCallout();
      await ctx.point('.pb-print-btn', { steps: 12, pauseMs: 120 });
      await cap(ctx, 'Export offers Markdown, HTML, JSON and the print document.', 2.8);
      await ctx.click('.pb-export-btn', { steps: 14, after: 600 });
      await ctx.callout('.pb-more-wrap, .pb-export-btn', 'Export: Markdown · HTML · JSON · document');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.4);
      await cap(ctx, 'Share creates a snapshot link so the Playbook travels with its build.', 2.8);
      await ctx.click('.playbook-page button:has-text("Share")', { steps: 14, after: 700 });
      await ctx.callout('.modal-card', 'Share snapshot · link + code');
      await ctx.wait(1.3);
    },
  },

  /* ----------------------------- Codex ----------------------------- */

  'c10-search': {
    topic: 'Codex',
    async run(ctx) {
      await openCodex(ctx);
      ctx.markIn();
      await ctx.caption('Codex is the searchable sourcebook: creatures, traits, spells, artifacts, relics, perks, cards and reference.');
      await ctx.callout('.codex-tab.is-active', 'Ten tabs · 1,362 creatures · 1,780 traits · 747 spells');
      await ctx.wait(1.7);
      await ctx.clearCallout();
      await ctx.point('.codex-tab >> nth=1', { steps: 14, pauseMs: 110 });
      await ctx.point('.codex-tab >> nth=2', { steps: 14, pauseMs: 110 });
      await ctx.point('.codex-tab >> nth=0', { steps: 14, pauseMs: 110 });
      await cap(ctx, 'Search by name, family, trait text, material or source — try <em>automaton</em>.', 2.8);
      await ctx.typeInto('.codex-page input[type="search"], main input[type="search"]', 'automaton', { delay: 42, after: 500 });
      await ctx.point('.codex-row >> nth=0', { steps: 14, pauseMs: 140 });
      await ctx.callout('.codex-row >> nth=0', 'Ancient Automaton · Sorcery · family Automaton');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await cap(ctx, 'Class chips, favorites, recents and sort keep results tidy.', 2.8);
      await ctx.click('.codex-chip:has-text("Sorcery")', { steps: 14, after: 550 });
      await ctx.point('.codex-row >> nth=1', { steps: 14, pauseMs: 140 });
      await ctx.point('.codex-row >> nth=2', { steps: 12, pauseMs: 120 });
      await cap(ctx, 'Pagination keeps large result sets instant.', 2.2);
      await ctx.point('.codex-tab.is-active', { steps: 12, pauseMs: 120 });
      await ctx.point('.codex-select, .codex-chip >> nth=0', { steps: 12, pauseMs: 120 });
    },
  },

  'c10-detail': {
    topic: 'Codex',
    async run(ctx) {
      await openCodex(ctx);
      await ctx.typeInto('.codex-page input[type="search"], main input[type="search"]', 'automaton', { delay: 18, after: 500 });
      await ctx.click('.codex-row >> nth=0', { steps: 10, after: 700 });
      await ctx.page.waitForSelector('.codex-modal', { timeout: 6000 });
      await ctx.page.waitForTimeout(400);
      ctx.markIn();
      await ctx.caption('Open a creature for base stats, innate trait, sources and where to find it.');
      await ctx.calloutText('Momentum', 'Innate trait + where it comes from');
      await ctx.wait(1.9);
      await ctx.clearCallout();
      await ctx.point('.codex-modal .codex-inline-link', { steps: 14, pauseMs: 140 });
      await cap(ctx, 'Traits link to their own entries; Favorite and Copy link save the page.', 2.8);
      await ctx.click('.codex-modal button:has-text("Favorite")', { steps: 14, after: 500 });
      await ctx.point('.codex-modal button:has-text("Copy link")', { steps: 14, pauseMs: 140 });
      await cap(ctx, 'Wiki and game-file citations sit right on every sheet.', 2.6);
      await ctx.scrollToSel('.evidence-link', 'center', 600);
      await ctx.callout('.evidence-link', 'Every record cites its source');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await cap(ctx, 'Close and keep browsing with Previous / Next entry.', 2.2);
      await ctx.point('.codex-modal button[aria-label="Next entry"]', { steps: 14, pauseMs: 140 });
      await ctx.click('[role=dialog] button[aria-label="Close dialog"]', { steps: 10, after: 450 });
    },
  },

  'c10-spells': {
    topic: 'Codex',
    async run(ctx) {
      await openCodex(ctx);
      ctx.markIn();
      await ctx.caption('Spells have their own filters: class, charges, tags and More filters.');
      await ctx.click('.codex-tab:has-text("Spells")', { steps: 16, after: 650 });
      await ctx.callout('.codex-tab.is-active', 'Spells · 747 entries');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.point('.codex-chip:has-text("More filters")', { click: true, steps: 14, after: 500 }).catch(() => {});
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.3);
      await cap(ctx, 'Search by effect or source, and sort by charges or damage tier.', 2.8);
      await ctx.typeInto('.codex-page input[type="search"], main input[type="search"]', 'fire', { delay: 45, after: 600 });
      await ctx.callout('.codex-select', 'Sort: charges · damage tier · new in 2.0');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.point('.codex-row >> nth=0', { steps: 14, pauseMs: 140 });
      await cap(ctx, 'Open any spell for charges, class, effect and sources.', 2.4);
      await ctx.click('.codex-row >> nth=0', { steps: 10, after: 700 });
      await ctx.page.waitForSelector('.codex-modal', { timeout: 6000 });
      await ctx.wait(0.5);
      await ctx.point('.codex-modal', { steps: 10, pauseMs: 140 });
      await ctx.calloutText('Charges', 'Charges · class · effect · sources');
      await ctx.wait(1.1);
    },
  },

  'c10-reference': {
    topic: 'Codex',
    async run(ctx) {
      await openCodex(ctx);
      ctx.markIn();
      await ctx.caption('Reference tables cover rules, statuses, sources and system numbers.');
      await ctx.click('.codex-tab:has-text("Reference")', { steps: 18, after: 700 });
      await ctx.callout('.codex-tab.is-active', 'Reference · 324 entries in tiles');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.point('.codex-tile >> nth=0', { steps: 14, pauseMs: 140 });
      await ctx.point('.codex-tile >> nth=1', { steps: 12, pauseMs: 120 });
      await ctx.caption('Artifacts and Gem properties have their own tabs — every entry cites a source.');
      await ctx.click('.codex-tab:has-text("Artifacts")', { steps: 14, after: 650 });
      await ctx.point('.codex-row, .codex-tile, .codex-card', { steps: 14, pauseMs: 140 });
      await ctx.wait(0.4);
      await ctx.point('.codex-row, .codex-tile, .codex-card', { steps: 10, pauseMs: 120 });
      await ctx.caption('Favorites, recents and deep links are stored locally for a quick return.');
      await ctx.click('.codex-tab:has-text("Gem properties")', { steps: 14, after: 650 });
      await ctx.point('.codex-row, .codex-tile, .codex-card', { steps: 14, pauseMs: 140 });
      await ctx.callout('.codex-tab.is-active', 'Gem properties · 28 entries');
      await ctx.wait(1.0);
      await ctx.clearCallout();
    },
  },

  /* ----------------------------- Data ledger ----------------------------- */

  'c11-coverage': {
    topic: 'Data',
    async run(ctx) {
      await ctx.reset('/data', 900);
      await ctx.page.waitForSelector('.data-page, .page-head', { timeout: 8000 });
      await ctx.page.waitForTimeout(600);
      ctx.markIn();
      await ctx.caption('The Data ledger shows what Atlas knows and how it knows it.');
      await ctx.callout('.page-head', 'Data ledger · snapshot 2026-12-19 · build 20548371');
      await ctx.wait(1.7);
      await ctx.clearCallout();
      await cap(ctx, '99.5% of 7,317 indexed records list a source: game files, wiki or both.', 2.9);
      await ctx.calloutText('ACQUISITION SOURCE COVERAGE', 'GAME · WIKI · GAME+WIKI · UNKNOWN');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.point('.data-page, main', { steps: 10, pauseMs: 100 });
      await cap(ctx, 'Coverage by record type: every creature, spell and scenario is sourced.', 2.8);
      await ctx.scrollToText('Coverage by record type', 'start', 750);
      await ctx.calloutText('COVERAGE BY RECORD TYPE', 'Sourced % per record type');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.point('.data-page, main', { steps: 14, pauseMs: 120 });
      await cap(ctx, 'Unknowns stay explicit — never silently filled in.', 2.5);
      await ctx.scrollBy(0, 260);
      await ctx.point('.data-page, main', { steps: 10, pauseMs: 120 });
    },
  },

  'c11-gaps': {
    topic: 'Data',
    async run(ctx) {
      await ctx.reset('/data', 900);
      await ctx.page.waitForSelector('.data-page, .page-head', { timeout: 8000 });
      await ctx.page.waitForTimeout(600);
      ctx.markIn();
      await ctx.caption('Scenario readiness separates data-backed, proxy and profile-only encounters.');
      await ctx.scrollToText('Scenario readiness', 'center', 800);
      await ctx.calloutText('SCENARIO READINESS', '272 data-backed · 300 proxy · 136 profile-only');
      await ctx.wait(2.0);
      await ctx.clearCallout();
      await ctx.point('.data-page, main', { steps: 10, pauseMs: 120 });
      await cap(ctx, 'Open gaps name the unknowns: wiki gaps, undocumented materials, unmodeled boss mechanics.', 2.8);
      await ctx.scrollToText('Open gaps', 'start', 800);
      await ctx.calloutText('Open gaps', 'Gaps stay visible — not guessed');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.point('.data-page, main', { steps: 10, pauseMs: 120 });
      await cap(ctx, 'Shared builds shows 0 approved — owner-approved submissions only.', 2.7);
      await ctx.scrollToText('0 approved shared builds', 'center', 800);
      await ctx.calloutText('0 approved shared builds', 'Shared starts empty');
      await ctx.wait(1.4);
    },
  },

  /* ----------------------------- Submit ----------------------------- */

  'c12-pick': {
    topic: 'Submit',
    async run(ctx) {
      await openSubmit(ctx, false);
      ctx.markIn();
      await ctx.caption('Submit starts from any saved build — here a partial 4-of-6 Mid party.');
      const sel = ctx.page.locator('.submit-page select, main select').first();
      const value = await sel.evaluate((el) => [...el.options].find((o) => /\(Mid\)/.test(o.textContent || ''))?.value);
      await sel.click();
      if (value) await sel.selectOption(value);
      await ctx.wait(0.75);
      await ctx.calloutText('Legal partial party', '4/6 creatures · 0 errors');
      await ctx.wait(1.9);
      await ctx.clearCallout();
      await cap(ctx, 'Partial parties of 1–6 creatures are allowed when they are legal.', 2.8);
      await ctx.point('.submit-page a:has-text("Edit in workbench"), button:has-text("Edit in workbench")', { steps: 14, pauseMs: 140 });
      await cap(ctx, 'Or paste a share code, link or JSON export instead.', 2.4);
      await ctx.click('.submit-source-tab:has-text("Paste")', { steps: 14, after: 600 });
      await ctx.point('textarea >> nth=0', { steps: 12, pauseMs: 140 });
      await ctx.callout('textarea >> nth=0', 'Paste SA1… code, share link or JSON');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.click('.submit-source-tab:has-text("Saved build")', { steps: 14, after: 500 });
    },
  },

  'c12-form': {
    topic: 'Submit',
    async run(ctx) {
      await openSubmit(ctx, true);
      ctx.markIn();
      await ctx.caption('Fill the public card: credit name, era, tags, short summary and strategy.');
      await ctx.typeInto('input[placeholder="Public credit name"]', 'Tour Demo', { delay: 55, after: 250 });
      
      const era = ctx.page.locator('.submit-page select, main select').nth(1);
      await era.selectOption({ label: 'Story · RD 1–64' }).catch(() => era.selectOption({ index: 1 }));
      await ctx.wait(0.4);
      await ctx.click('button.chip:has-text("Combo")', { steps: 12, after: 250 });
      await ctx.point('button.chip:has-text("Boss killer")', { click: true, steps: 10, after: 350 });
      await cap(ctx, 'Watch the Checks rail: blockers turn into ticks as fields are filled.', 2.8);
      await ctx.calloutText('Credit name (2–60)', 'Live preflight checks');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.click('textarea[placeholder^="One or two sentences"]', { steps: 10, after: 200 });
      await ctx.typeInto('textarea[placeholder^="One or two sentences"]', 'Partial Hell Knight shell that swaps in Asura attackers on the way to Late.', { delay: 9, after: 300 });
      await cap(ctx, 'The strategy field wants setup, turn order, gear priorities and caveats.', 2.8);
      await ctx.click('textarea[placeholder^="How the party works"]', { steps: 10, after: 200 });
      await ctx.typeInto('textarea[placeholder^="How the party works"]', 'Open with Skeleton Sniper and Skeleton Gunslinger, then swap in Asura Bonebreaker and Asura Gutslasher at RD 52.', { delay: 7, after: 450 });
      await ctx.calloutText('Checks', '0 blockers once required fields are filled');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await cap(ctx, 'Preflight blocks submission while anything required is missing.', 2.6);
      await ctx.point('.submit-rail, aside', { steps: 14, pauseMs: 140 }).catch(() => {});
      await ctx.point('input[placeholder="Public credit name"]', { steps: 14, pauseMs: 120 });
    },
  },

  'c12-preview': {
    topic: 'Submit',
    async run(ctx) {
      await openSubmit(ctx, true);
      await fillSubmit(ctx);
      await ctx.scrollToText('Public card', 'center', 850);
      await ctx.page.waitForTimeout(300);
      ctx.markIn();
      await ctx.caption('The preview shows the public card exactly as reviewers will see it.');
      await ctx.calloutText('Public card', 'Public card preview');
      await ctx.wait(1.9);
      await ctx.clearCallout();
      await ctx.point('[role="tab"]:has-text("Reviewer view")', { click: true, steps: 16, after: 700 });
      await ctx.wait(0.4);
      await ctx.callout('[role="tab"]:has-text("Reviewer view")', 'Reviewer view · snapshot + provenance');
      await ctx.wait(1.7);
      await ctx.clearCallout();
      await cap(ctx, 'Reviewer view adds the full snapshot, commentary and provenance.', 2.8);
      await ctx.point('main', { steps: 10, pauseMs: 120 });
      await ctx.scrollBy(0, 260);
      await cap(ctx, 'The issue and packet are public — never include private details.', 2.6);
      await ctx.top(750);
      await ctx.point('.submit-page .page-head, header', { steps: 14, pauseMs: 140 });
    },
  },

  'c12-packet': {
    topic: 'Submit',
    async run(ctx) {
      await openSubmit(ctx, true);
      await fillSubmit(ctx);
      await ctx.scrollToSel('button[type="submit"]', 'center', 800);
      await ctx.page.waitForTimeout(350);
      ctx.markIn();
      await ctx.caption('Preflight green? Copy the packet and open the GitHub issue form.');
      await ctx.callout('button[type="submit"]', 'Copies JSON packet · saves local receipt · opens GitHub');
      await ctx.wait(2.4);
      await ctx.clearCallout();
      await ctx.point('button[type="submit"]', { steps: 14, pauseMs: 160 });
      await cap(ctx, 'The packet carries metadata, public credit, commentary and the build snapshot.', 2.9);
      await ctx.point('button[type="submit"]', { steps: 8, pauseMs: 100 });
      await ctx.scrollBy(0, -160);
      await ctx.point('[role="tab"]:has-text("Reviewer view")', { steps: 12, pauseMs: 120 });
      await cap(ctx, 'Nothing publishes automatically: the issue is the public review thread.', 2.8);
      await ctx.top(800);
      await ctx.calloutText('Only owner-approved builds publish', 'Owner approval is a manual review step');
      await ctx.wait(1.7);
      await ctx.clearCallout();
      await cap(ctx, 'Shared builds starts at 0 — no seeded or fake approved records.', 2.7);
      await ctx.callout('.submit-page .page-head, .submit-head, header', 'Shared builds · owner-approved only');
      await ctx.wait(1.2);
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
        sub: 'The same app reflows to a 390px phone: compact toolbars, stacked cards and a five-tab bottom nav.',
        bullets: [
          ['Real saved builds on mobile', 'The same local library, rows and tutorial card'],
          ['Five-tab bottom nav', 'Builds · Compare · Codex · Data · Tutorial'],
          ['Tutorial page on a phone', 'Two cuts, chapters, quick start, transcript'],
        ],
        badges: ['390 × 844 viewport', 'No horizontal scroll', 'Dark & gold'],
      });
      await ctx.page.waitForTimeout(300);
      ctx.markIn();
      await ctx.caption('On a 390-pixel phone, the same app reflows: compact toolbars, stacked cards.');
      await framePoint(frame, '.build-card .build-card-title >> nth=0', { steps: 22, pauseMs: 200 });
      await framePoint(frame, '.build-card .build-card-title >> nth=1', { steps: 18, pauseMs: 160 });
      await ctx.wait(1.6);
      await ctx.caption('Five bottom tabs: Builds, Compare, Codex, Data and Tutorial.');
      await framePoint(frame, '.mobile-nav-link >> nth=0', { steps: 16, pauseMs: 140 });
      await framePoint(frame, '.mobile-nav-link >> nth=1', { steps: 10, pauseMs: 120 });
      await framePoint(frame, '.mobile-nav-link >> nth=2', { steps: 10, pauseMs: 120 });
      await framePoint(frame, '.mobile-nav-link >> nth=3', { steps: 10, pauseMs: 120 });
      await framePoint(frame, '.mobile-nav-link >> nth=4', { steps: 12, pauseMs: 160 });
      await ctx.wait(0.4);
      await ctx.caption('Tap Tutorial for cuts, chapters, quick start and downloads.');
      await framePoint(frame, '.mobile-nav-link >> nth=4', { click: true, steps: 8, after: 1100 });
      await framePoint(frame, '.tut-chapter >> nth=0', { steps: 18, pauseMs: 180 });
      await framePoint(frame, '.tut-rail', { steps: 14, pauseMs: 160 });
      await ctx.wait(1.6);
      await ctx.caption('Everything fits without horizontal scroll — picks, chapters and tables.');
      await framePoint(frame, '.tut-cut-card >> nth=1', { steps: 16, pauseMs: 180 });
      await ctx.wait(1.4);
      await closeMobileStage(ctx.page);
    },
  },

  'c13-offline': {
    topic: 'PWA',
    async run(ctx) {
      await ctx.reset('/', 800);
      const frame = await openMobileStage(ctx.page, ctx.baseUrl, {
        route: '/',
        kicker: 'Installable PWA',
        title: 'Install once.<br><em>Plan anywhere.</em>',
        sub: 'Atlas ships as an installable Progressive Web App. The shell and core data are precached; sprites and Codex load on demand.',
        bullets: [
          ['25-entry offline precache', 'App shell + data shards (~17 MB), ready offline'],
          ['Tutorial videos stay online', 'MP4s are excluded from the service worker'],
          ['Private by default', 'No accounts, no tracking, saved builds stay local'],
        ],
        badges: ['Installable PWA', 'Offline shell + data', 'Sprites cached on demand'],
      });
      await ctx.page.waitForTimeout(300);
      ctx.markIn();
      await ctx.caption('Install Atlas as a PWA — the app shell and core data are precached for offline use.');
      await framePoint(frame, '.home-tutorial-card', { steps: 22, pauseMs: 200 });
      await framePoint(frame, '.build-card >> nth=0', { steps: 16, pauseMs: 160 });
      await framePoint(frame, '.home-tab >> nth=0', { steps: 14, pauseMs: 140 });
      await ctx.wait(1.4);
      await ctx.caption('25 precache entries cover the shell and data; sprites and Codex load on demand.');
      await ctx.page.mouse.move(520, 420, { steps: 18 });
      await ctx.page.waitForTimeout(300);
      await ctx.page.mouse.move(560, 520, { steps: 14 });
      await ctx.wait(2.4);
      await ctx.caption('Tutorial videos stay online — nothing heavy is forced into the install.');
      await ctx.page.mouse.move(680, 560, { steps: 14 });
      await ctx.page.waitForTimeout(300);
      await framePoint(frame, '.mobile-nav-link >> nth=4', { steps: 18, pauseMs: 200 });
      await ctx.wait(1.3);
      await closeMobileStage(ctx.page);
    },
  },
};
