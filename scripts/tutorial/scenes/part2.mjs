/** Chapters 4–5: Workbench & editing, Upgrade plan. */

const cap = async (ctx, html, sec) => { await ctx.caption(html); await ctx.wait(sec); };
const UPGRADE_MID = '/build/demo_hk_mid/upgrade?guide=hell-knight-infernal-vanguard&stage=mid';

async function pickLate(ctx) {
  const sel = ctx.page.locator('select').nth(1);
  await sel.selectOption({ index: 2 });
  await ctx.page.waitForTimeout(850);
}

async function openFusionBoard(ctx, slotIndex = 0) {
  await ctx.reset('/build/demo_hk_end', 800);
  await ctx.click(`.wb-slot:visible >> nth=${slotIndex}`, { steps: 10, after: 450 });
  await ctx.scrollToSel('button:has-text("Open fusion board")', 'center', 650);
  await ctx.click('button:has-text("Open fusion board")', { steps: 10, after: 600 });
  await ctx.page.waitForSelector('.fb-modal', { timeout: 6000 });
  await ctx.page.waitForTimeout(450);
}

async function openSpellPicker(ctx) {
  await ctx.reset('/build/demo_hk_mid', 800);
  await ctx.click('.wb-slot:visible >> nth=0', { steps: 10, after: 450 });
  await ctx.scrollToSel('.wb-gem[data-gem-index="0"]', 'center', 700);
  await ctx.click('.wb-gem[data-gem-index="0"] button:has-text("Change")', { steps: 12, after: 650 });
  await ctx.page.waitForSelector('.picker-modal', { timeout: 6000 });
  await ctx.page.waitForTimeout(350);
}

export const PART2 = {
  /** Workbench first look: autosave, party rail, tabs. */
  'c4-open': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset('/build/demo_hk_mid', 850);
      ctx.markIn();
      await cap(ctx, 'The Workbench edits one slot at a time — every change autosaves.', 2.8);
      await ctx.point('.wb-slot:visible >> nth=1', { click: true, steps: 16, after: 450 });
      await ctx.callout('.wb-slot:visible >> nth=0', 'Party rail · slot 02 selected');
      await cap(ctx, 'The party rail tracks creatures, fusions, artifact tiers and gems.', 2.8);
      await ctx.clearCallout();
      await ctx.point('.wb-slot:visible >> nth=1', { steps: 8, pauseMs: 100 });
      await cap(ctx, 'Tabs jump to Numbers, Optimize, Upgrade, Playbook and Compare.', 2.5);
      await ctx.point('.build-nav-tab:has-text("Numbers")', { steps: 14, pauseMs: 100 });
      await ctx.point('.build-nav-tab:has-text("Optimize")', { steps: 14, pauseMs: 100 });
      await ctx.point('.build-nav-tab:has-text("Upgrade")', { steps: 14, pauseMs: 120 });
    },
  },

  /** Slot anatomy. */
  'c4-slot': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset('/build/demo_hk_mid', 850);
      await ctx.click('.wb-slot:visible >> nth=0', { steps: 8, after: 450 });
      ctx.markIn();
      await cap(ctx, 'A slot shows base stats, innate trait, fusion, artifact, gems and notes.', 3.0);
      await ctx.point('.wb-slot:visible >> nth=0', { steps: 10, pauseMs: 80 });
      await ctx.calloutText('HEALTH', 'Base stats after fusion');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await cap(ctx, 'Innate and fused traits spell out exactly what the slot does.', 2.8);
      await ctx.scrollToText('FUSION', 'center', 700);
      await ctx.calloutText('FUSED TRAIT', 'Fused trait + every source');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.point('.wb-slot:visible >> nth=2', { click: true, steps: 16, after: 450 });
      await cap(ctx, 'Pick any slot on the left to keep editing.', 2.4);
      await ctx.point('.wb-slot:visible >> nth=2', { steps: 6, pauseMs: 100 });
    },
  },

  /** Creature picker: search + preview + choose. */
  'c4-picker': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset('/build/demo_hk_mid', 850);
      await ctx.click('.wb-slot.is-empty:visible >> nth=0', { steps: 8, after: 450 });
      ctx.markIn();
      await ctx.caption('Empty slots wait for a primary creature — click <em>Choose a creature</em>.');
      await ctx.wait(0.8);
      await ctx.click('.wb-empty-cta', { steps: 16, after: 650 });
      await ctx.page.waitForSelector('.picker-modal', { timeout: 6000 });
      await ctx.wait(0.4);
      await cap(ctx, 'The picker previews stats, class and fused trait before you commit.', 2.8);
      await ctx.point('.picker-row >> nth=1', { steps: 12, pauseMs: 100 });
      await ctx.point('.picker-row >> nth=2', { steps: 12, pauseMs: 100 });
      await ctx.callout('.picker-side', 'Fusion preview');
      await ctx.wait(0.8);
      await ctx.clearCallout();
      await ctx.typeInto('.picker-modal input[role="combobox"]', 'automaton', { delay: 38, after: 450 });
      await cap(ctx, 'Search 1,362 creatures by name, trait, family or source.', 2.8);
      await ctx.point('.picker-row >> nth=0', { steps: 12, pauseMs: 140 });
      await ctx.callout('.picker-row >> nth=0', 'Ancient Automaton · Momentum');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await cap(ctx, 'Click to choose — the slot fills in and legality stays green.', 2.6);
      await ctx.click('.picker-row >> nth=0', { steps: 8, after: 700 });
      await ctx.point('.wb-slot:visible >> nth=4', { steps: 14, pauseMs: 120 });
      await ctx.callout('.wb-slot:visible >> nth=4', '5/6 slots filled · still legal');
      await ctx.wait(1.0);
    },
  },

  /** Picker quick filters + selects. */
  'c4-picker-filters': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset('/build/demo_hk_mid', 850);
      await ctx.click('.wb-slot.is-empty:visible >> nth=0', { steps: 8, after: 450 });
      await ctx.click('.wb-empty-cta', { steps: 10, after: 600 });
      await ctx.page.waitForSelector('.picker-modal', { timeout: 6000 });
      await ctx.page.waitForTimeout(350);
      ctx.markIn();
      await ctx.caption('Quick filters slice the list: party class, party family, unused, not in roster.');
      await ctx.click('.picker-modal .chip:has-text("Party class")', { steps: 16, after: 500 });
      await ctx.point('.picker-modal .picker-status', { steps: 10, pauseMs: 100 });
      await cap(ctx, 'Class, family and theme selects narrow it further.', 2.8);
      await ctx.page.locator('.picker-modal select').nth(1).selectOption({ label: 'Chaos' }).catch(() => {});
      await ctx.wait(0.5);
      await ctx.point('.picker-row >> nth=0', { steps: 12, pauseMs: 140 });
      await ctx.wait(0.4);
      await ctx.callout('.picker-modal .picker-status', 'Count + keyboard hints');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await cap(ctx, 'Reset filters or press Esc — nothing changes until you pick.', 2.4);
      await ctx.point('.picker-modal .link-btn:has-text("Reset filters")', { click: true, steps: 12, after: 400 });
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.5);
    },
  },

  /** Fusion Board. */
  'c4-fusion': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset('/build/demo_hk_end', 850);
      await ctx.click('.wb-slot:visible >> nth=0', { steps: 8, after: 450 });
      await ctx.scrollToSel('button:has-text("Open fusion board")', 'center', 650);
      await ctx.click('button:has-text("Open fusion board")', { steps: 12, after: 600 });
      await ctx.page.waitForSelector('.fb-modal', { timeout: 6000 });
      await ctx.page.waitForTimeout(450);
      ctx.markIn();
      await ctx.caption('Fusion Board shows all six pairs at once — draft changes stay unapplied.');
      await ctx.callout('.fb-seats, .fb-pairs, .fb-tray', 'Six slot-anchored pairs');
      await ctx.wait(2.6);
      await ctx.clearCallout();
      await ctx.point('.fb-row-main >> nth=0', { steps: 16, pauseMs: 120 });
      await cap(ctx, 'Search the creature library, add to the roster tray and seat a new partner.', 3.0);
      await ctx.click('.fb-modal input[aria-label^="Search creatures"]', { steps: 8, after: 200 });
      await ctx.typeInto('.fb-modal input[aria-label^="Search creatures"]', 'salamander', { delay: 34, after: 450 });
      await ctx.callout('.fb-lib-status', 'Live library results');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.point('.fb-row-main >> nth=0', { steps: 10, pauseMs: 120 });
      await cap(ctx, 'Swap roles inside a pair and the draft counter updates instantly.', 2.8);
      await ctx.click('button.fb-mini-btn[aria-label*="roles in Pair 02"]', { steps: 12, after: 450 });
      await ctx.wait(0.5);
      await ctx.calloutText('pairs changed', 'Draft changes — nothing applied yet');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await cap(ctx, 'Apply commits the draft as one undo-able edit.', 2.6);
      await ctx.click('.fb-modal button:has-text("Apply")', { steps: 16, after: 800 });
      await ctx.point('.wb-slot:visible >> nth=1', { steps: 12, pauseMs: 100 });
      await ctx.wait(0.8);
    },
  },

  /** Spell picker. */
  'c4-spell': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset('/build/demo_hk_mid', 850);
      await ctx.click('.wb-slot:visible >> nth=0', { steps: 8, after: 450 });
      await ctx.scrollToSel('.wb-gem[data-gem-index="0"]', 'center', 700);
      await ctx.click('.wb-gem[data-gem-index="0"] button:has-text("Change")', { steps: 12, after: 650 });
      await ctx.page.waitForSelector('.picker-modal', { timeout: 6000 });
      await ctx.page.waitForTimeout(350);
      ctx.markIn();
      await cap(ctx, 'Every Spell Gem opens a spell picker tuned to this creature.', 2.6);
      await ctx.point('.picker-row.is-pinned >> nth=0', { steps: 16, pauseMs: 120 });
      await cap(ctx, 'Quick chips filter to <em>Recommended</em>, matching class, damage or healing.', 3.0);
      await ctx.callout('.picker-modal .picker-list', 'Recommended picks pinned first (heuristic)');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.click('.picker-modal .chip:has-text("Matching class")', { steps: 12, after: 500 });
      await ctx.point('.picker-row >> nth=0', { steps: 14, pauseMs: 120 });
      await cap(ctx, 'Pick a spell to socket it — tier and properties stay editable.', 2.8);
      await ctx.click('.picker-row >> nth=0', { steps: 8, after: 700 });
      await ctx.callout('.wb-gem[data-gem-index="0"]', 'Gem updated · autosaved');
      await ctx.wait(1.3);
    },
  },

  /** Artifact editor. */
  'c4-artifact': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset('/build/demo_hk_mid', 850);
      await ctx.click('.wb-slot:visible >> nth=0', { steps: 8, after: 450 });
      await ctx.scrollToSel('.wb-art-head', 'center', 700);
      ctx.markIn();
      await ctx.caption('Artifact type sets the trigger: Sword, Helmet, Staff, Shield or Boots.');
      await ctx.callout('.wb-type-grid', 'Artifact type + cast trigger');
      await ctx.wait(0.8);
      await ctx.clearCallout();
      await ctx.point('.wb-type-grid button:has-text("Staff")', { steps: 12, pauseMs: 150 });
      await ctx.point('.wb-type-grid button:has-text("Sword")', { steps: 10, pauseMs: 100 });
      await ctx.caption('Tier presets, the slider and post-50 upgrades price themselves in Brimstone.');
      await ctx.scrollToSel('.wb-artslots-details summary', 'center', 600);
      await ctx.click('.wb-artslots-details summary', { steps: 12, after: 550 });
      await ctx.caption('Open Artifact slots to socket stat and trick materials.');
      await ctx.scrollToSel('.wb-artslots', 'center', 650);
      await ctx.callout('.wb-artslots', 'Stat & trick slots · each links to its source');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await ctx.point('.wb-artslot-main', { steps: 12, pauseMs: 140 });
    },
  },

  /** Advisor tab. */
  'c4-advisor': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset('/build/demo_hk_mid', 850);
      ctx.markIn();
      await ctx.caption('Advisor scans the build for quick wins and groups them by category.');
      await ctx.click('.wb-tab:has-text("Advisor")', { steps: 16, after: 650 });
      await ctx.callout('.adv-head', 'Fix · Improve · Verify');
      await ctx.wait(2.3);
      await ctx.clearCallout();
      await cap(ctx, 'Each card explains why, shows confidence and links to the right slot.', 3.0);
      await ctx.point('.adv-card >> nth=0', { steps: 14, pauseMs: 140 });
      await ctx.point('.adv-actions .btn >> nth=0', { steps: 10, pauseMs: 140 });
      await cap(ctx, 'Filter by category or scope, then apply a fix with one click — Undo is there.', 2.8);
      await ctx.point('.adv-filters .chip >> nth=1', { click: true, steps: 12, after: 450 });
      await ctx.point('.adv-actions .btn >> nth=0', { steps: 12, pauseMs: 160 });
      await ctx.scrollToSel('.adv-list', 'center', 550);
      await ctx.point('.adv-card >> nth=1', { steps: 12, pauseMs: 140 });
    },
  },

  /** Maximize menu + confirm. */
  'c4-maximize': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset('/build/demo_hk_mid', 850);
      ctx.markIn();
      await ctx.caption('Maximize fills sensible caps from the current build: perks, relics, cards, guilds.');
      await ctx.click('.wb-head button:has-text("Maximize")', { steps: 18, after: 550 });
      await ctx.point('.wb-head [role="menuitem"] >> nth=0', { steps: 14, pauseMs: 140 });
      await ctx.point('.wb-head [role="menuitem"] >> nth=1', { steps: 14, pauseMs: 120 });
      await ctx.callout('.wb-head [role="menu"], .max-menu, [role="menu"]', 'Maximize menu');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await cap(ctx, 'Every max action previews what changes and asks before applying.', 2.8);
      await ctx.click('.wb-head [role="menuitem"] >> nth=0', { steps: 10, after: 600 });
      await ctx.callout('.modal-card', 'Preview + confirm');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await cap(ctx, 'Cancel leaves the build untouched — or apply and Undo if needed.', 2.4);
      await ctx.click('.modal-card button:has-text("Cancel")', { steps: 14, after: 550 });
      await ctx.point('[aria-label="Undo last change"]', { steps: 14, pauseMs: 140 });
    },
  },

  /** Checks + save state + Share. */
  'c4-checks': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset('/build/demo_hk_mid', 850);
      ctx.markIn();
      await cap(ctx, 'Checks validates legality against the 2.0 ruleset — here: 0 errors, 0 warnings.', 2.8);
      await ctx.click('.wb-tab:has-text("Checks")', { steps: 18, after: 600 });
      await ctx.callout('.wb-status-pill', 'Legal · 0 errors · 0 warnings');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await cap(ctx, 'Every edit autosaves in this browser — Undo and Redo are always a click away.', 2.6);
      await ctx.point('[aria-label="Undo last change"]', { steps: 14, pauseMs: 120 });
      await ctx.point('.wb-head-share', { steps: 14, pauseMs: 150 });
      await cap(ctx, 'Share exports a link or code for another device.', 2.2);
      await ctx.click('.wb-head-share', { steps: 8, after: 600 });
      await ctx.callout('.modal-card', 'Share link · share code · .atlas.json');
      await ctx.wait(1.2);
    },
  },

  /** Upgrade: choose target stage. */
  'c5-target': {
    topic: 'Upgrade',
    async run(ctx) {
      await ctx.reset(UPGRADE_MID, 900);
      ctx.markIn();
      await cap(ctx, 'Upgrade plan starts on the build’s current stage — here, Mid.', 2.5);
      await ctx.callout('.upgrade-stage-banner', 'On stage: Mid · RD 26–64');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await cap(ctx, 'Choose any Atlas guide stage as the target — let’s pick <em>Late</em>.', 2.9);
      await ctx.page.locator('select').nth(1).scrollIntoViewIfNeeded();
      await ctx.click('select >> nth=1', { steps: 14, after: 100 });
      await pickLate(ctx);
      await ctx.callout('.upgrade-target-summary', 'Target: Late · RD 65–239');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await cap(ctx, 'Or target another saved build, a shared build, or the next stage in one click.', 2.4);
      await ctx.point('select >> nth=2', { steps: 14, pauseMs: 140 });
      await ctx.point('button:has-text("Next stage target")', { steps: 14, pauseMs: 140 });
    },
  },

  /** Upgrade: inspect checklist, uncheck one, restore. */
  'c5-plan': {
    topic: 'Upgrade',
    async run(ctx) {
      await ctx.reset(UPGRADE_MID, 900);
      await pickLate(ctx);
      ctx.markIn();
      await ctx.caption('Atlas diffs your build against the target and lists every change.');
      await ctx.scrollToSel('.upgrade-plan', 'start', 750);
      await ctx.callout('.upgrade-plan-toolbar', 'Select all · None · Apply selected / all');
      await ctx.wait(2.2);
      await ctx.clearCallout();
      await cap(ctx, 'Perks, creature swaps, fusions, artifacts, gems and more — each with a cost chip.', 3.0);
      await ctx.scrollToSel('.upgrade-group >> nth=2', 'center', 750);
      await ctx.calloutText('Replace Shadow Reaper', 'Slot 3 → Asura Fleshstomper');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.point('.upgrade-action-body >> nth=2', { steps: 12, pauseMs: 140 });
      await ctx.scrollToSel('.upgrade-plan-toolbar', 'center', 750);
      await cap(ctx, 'Uncheck anything you don’t want — Select all and None reset the list.', 2.8);
      await ctx.click('.upgrade-action-list input[type="checkbox"] >> nth=0', { steps: 12, after: 400 });
      await ctx.callout('.upgrade-count', '1 action excluded');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await ctx.click('.upgrade-select-all', { steps: 12, after: 400 });
      await cap(ctx, 'Apply all, apply only selected, or save the target as a new build.', 2.6);
      await ctx.point('.upgrade-plan-toolbar button:has-text("Apply selected")', { steps: 14, pauseMs: 140 });
      await ctx.point('.upgrade-plan-toolbar button:has-text("Apply all")', { steps: 14, pauseMs: 140 });
    },
  },

  /** Upgrade: apply all. */
  'c5-apply': {
    topic: 'Upgrade',
    async run(ctx) {
      await ctx.reset(UPGRADE_MID, 900);
      await pickLate(ctx);
      ctx.markIn();
      await ctx.caption('Apply all turns the checklist into the target stage in one undo-able step.');
      await ctx.scrollToSel('.upgrade-plan-toolbar', 'center', 650);
      await ctx.click('.upgrade-plan-toolbar button:has-text("Apply all")', { steps: 16, after: 1100 });
      await ctx.calloutText('now on target', 'Applied — now on target');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await cap(ctx, 'The header flips to On target and the plan collapses.', 2.8);
      await ctx.scrollTo({ top: 0, ms: 700 }).catch(() => ctx.top(700));
      await ctx.point('.upgrade-notice, .upgrade-head-meta', { steps: 14, pauseMs: 140 });
      await ctx.callout('.upgrade-head', 'Late stage · RD target 140');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await cap(ctx, 'Open Edit, Numbers or Playbook — or Optimize straight from this stage.', 2.8);
      await ctx.point('.upgrade-head-actions a:has-text("Numbers")', { steps: 14, pauseMs: 120 });
      await ctx.point('.upgrade-head-actions a:has-text("Playbook")', { steps: 12, pauseMs: 100 });
      await ctx.scrollToSel('button:has-text("Optimize for this stage")', 'center', 650).catch(() => {});
      await ctx.point('button:has-text("Optimize for this stage")', { steps: 12, pauseMs: 140 }).catch(() => {});
    },
  },

  /** Upgrade: undo. */
  'c5-undo': {
    topic: 'Upgrade',
    async run(ctx) {
      await ctx.reset(UPGRADE_MID, 900);
      await pickLate(ctx);
      await ctx.click('.upgrade-plan-toolbar button:has-text("Apply all")', { steps: 10, after: 1100 });
      ctx.markIn();
      await ctx.caption('Changed your mind? Undo reverts the whole upgrade in one click.');
      await ctx.click('.upgrade-notice-undo, .upgrade-undo-btn', { steps: 18, after: 900 });
      await ctx.calloutText('Last upgrade undone', 'Undone — original build restored');
      await ctx.wait(1.8);
      await ctx.clearCallout();
      await cap(ctx, 'The original Mid-stage build is back exactly as it was.', 2.6);
      await ctx.top(650);
      await ctx.point('.upgrade-on-stage-pill', { steps: 14, pauseMs: 140 });
    },
  },
};
