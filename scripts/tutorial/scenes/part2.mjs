/** Chapters 4–5: Workbench & editing, Upgrade plan. */

const cap = async (ctx, html, sec) => { await ctx.caption(html); await ctx.wait(sec); };
const WB = '/build/demo_hk_mid';
const UPGRADE_MID = '/build/demo_hk_mid/upgrade?guide=hell-knight-infernal-vanguard&stage=mid';

async function selectSlot(ctx, idx) {
  await ctx.click(`.wb-rail-main:visible >> nth=${idx}`, { steps: 8, after: 450 });
}

async function pickLate(ctx) {
  const sel = ctx.page.locator('select[aria-label="Target guide stage"]');
  await sel.scrollIntoViewIfNeeded().catch(() => {});
  await sel.selectOption({ index: 2 });
  await ctx.page.waitForTimeout(900);
}

async function openUpgradeLate(ctx) {
  await ctx.reset(UPGRADE_MID, 900);
  await ctx.page.waitForSelector('.upgrade-page', { timeout: 8000 });
  await pickLate(ctx);
}

export const PART2 = {
  /* ----------------------------- Workbench ----------------------------- */

  /** Workbench first look: party rail, six sections, Edit in Fusion Board, toolbar + shortcut. */
  'c4-open': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset(WB, 850);
      await ctx.page.waitForSelector('.wb-slot-editor', { timeout: 8000 });
      ctx.markIn();
      await cap(ctx, 'The Workbench edits one slot at a time — every change autosaves.', 1.2);
      await selectSlot(ctx, 1);
      await ctx.callout('.wb-rail-wrap', 'Party rail · slot 02 selected · drag to reorder');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.caption('Six numbered sections: Creature, Fusion, Extra traits, Artifact, Spell Gems, Notes.');
      await ctx.wait(0.6);
      await ctx.scrollToSel('.wb-card[data-wb-section="fusion"]', 'center', 650);
      await ctx.callout('.wb-fusion-foot', 'Edit in Fusion Board → · autosaved');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await cap(ctx, 'Toolbar: slot arrows, Copy gear, More — and shortcuts like ] for the next slot.', 0.9);
      await ctx.top(550);
      await ctx.point('.wb-toolbar .wb-tbtn:has-text("Copy gear")', { steps: 12, pauseMs: 100 });
      await ctx.click('.wb-toolbar .wb-tbtn:has-text("Copy gear")', { steps: 6, after: 350 });
      await ctx.page.keyboard.press(']');
      await ctx.wait(0.55);
      await ctx.callout('.wb-rail-card.is-active', 'Shortcut ] → slot 03');
      await ctx.wait(1.4);
      await ctx.clearCallout();
    },
  },

  /** Slot anatomy: base stats, full innate + fused traits, Edit in Fusion Board. */
  'c4-slot': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset(WB, 850);
      await ctx.page.waitForSelector('.wb-slot-editor', { timeout: 8000 });
      await selectSlot(ctx, 0);
      ctx.markIn();
      await cap(ctx, 'A slot shows base stats, innate trait, fusion, artifact, gems and notes.', 1.5);
      await ctx.point('.wb-ed-name', { steps: 12, pauseMs: 100 });
      await ctx.callout('.wb-stats', 'Base stats after fusion');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await cap(ctx, 'Innate and fused traits spell out the full effect — inline status icons included.', 1.4);
      await ctx.scrollToSel('.wb-trait-block.is-fused', 'center', 700);
      await ctx.callout('.wb-trait-block.is-fused', 'Fused trait · full text · sources');
      await ctx.wait(1.6);
      await ctx.clearCallout();
      await cap(ctx, 'Edit in Fusion Board opens the full-screen pair board for this slot.', 1.4);
      await ctx.point('.wb-fusion-actions a.wb-btn', { steps: 14, pauseMs: 110 });
      await ctx.callout('.wb-fusion-actions', 'Edit in Fusion Board →');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await cap(ctx, 'Pick any slot on the rail to keep editing.', 0.8);
      await ctx.scrollTo({ top: 0, ms: 500 }).catch(() => ctx.top(500));
      await selectSlot(ctx, 2);
      await ctx.point('.wb-rail-card.is-active', { steps: 10, pauseMs: 100 });
      await ctx.wait(0.7);
    },
  },

  /** Creature picker: empty slot → Choose a creature → search automaton → fill 5/6. */
  'c4-picker': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset(WB, 850);
      await ctx.page.waitForSelector('.wb-slot-editor', { timeout: 8000 });
      await ctx.click('.wb-rail-card.is-empty .wb-rail-main:visible >> nth=0', { steps: 8, after: 500 });
      ctx.markIn();
      await ctx.caption('Empty slots wait for a primary creature — click <em>Choose a creature</em>.');
      await ctx.wait(0.9);
      await ctx.click('.wb-empty-cta', { steps: 14, after: 650 });
      await ctx.page.waitForSelector('.picker-modal', { timeout: 6000 });
      await ctx.wait(0.4);
      await cap(ctx, 'The picker previews stats, class and fused trait before you commit.', 1.4);
      await ctx.point('.picker-row >> nth=1', { steps: 12, pauseMs: 100 });
      await ctx.point('.picker-row >> nth=2', { steps: 12, pauseMs: 100 });
      await ctx.callout('.picker-side', 'Fusion preview');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Search 1,362 creatures by name, trait, family or source.');
      await ctx.wait(0.4);
      await ctx.typeInto('.picker-modal input[role="combobox"]', 'automaton', { delay: 38, after: 450 });
      await cap(ctx, 'Quick filters scope party class, party family or unused creatures.', 1.2);
      await ctx.callout('.picker-quick', 'Party class · Party family · Not in party');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('Ancient Automaton appears at the top — click to choose.');
      await ctx.wait(0.6);
      await ctx.point('.picker-row >> nth=0', { steps: 12, pauseMs: 130 });
      await ctx.callout('.picker-row >> nth=0', 'Ancient Automaton · Momentum');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.click('.picker-row >> nth=0', { steps: 8, after: 700 });
      await ctx.callout('.wb-rail-count', '5/6 slots filled · still legal');
      await ctx.caption('The slot fills in and legality stays green.');
      await ctx.wait(1.5);
      await ctx.clearCallout();
    },
  },

  /** Picker quick filters + selects. */
  'c4-picker-filters': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset(WB, 850);
      await ctx.page.waitForSelector('.wb-slot-editor', { timeout: 8000 });
      await ctx.click('.wb-rail-card.is-empty .wb-rail-main:visible >> nth=0', { steps: 8, after: 450 });
      await ctx.click('.wb-empty-cta', { steps: 10, after: 600 });
      await ctx.page.waitForSelector('.picker-modal', { timeout: 6000 });
      await ctx.page.waitForTimeout(350);
      ctx.markIn();
      await ctx.caption('Quick filters slice the list: party class, party family, unused, not in roster.');
      await ctx.wait(1.0);
      await ctx.click('.picker-modal .picker-quick .chip:has-text("Party class")', { steps: 14, after: 500 });
      await ctx.point('.picker-modal .picker-status', { steps: 10, pauseMs: 100 });
      await cap(ctx, 'Class, family and theme selects narrow it further.', 1.3);
      await ctx.page.locator('.picker-modal select').nth(1).selectOption({ label: 'Chaos' }).catch(() => {});
      await ctx.wait(0.5);
      await ctx.point('.picker-row >> nth=0', { steps: 12, pauseMs: 130 });
      await ctx.wait(0.3);
      await ctx.callout('.picker-modal .picker-status', 'Count + keyboard hints');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await cap(ctx, 'Reset filters or press Esc — nothing changes until you pick.', 1.2);
      await ctx.click('.picker-modal .link-btn:has-text("Reset filters")', { steps: 12, after: 400 });
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.6);
      await ctx.point('.wb-empty-cta', { steps: 10, pauseMs: 100 }).catch(() => {});
    },
  },

  /** Fusion Board route: search burning, highlights + Relevance auto, Recommended shelf, Fuse + merge, Undo toast, replay. */
  'c4-fusion': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset('/build/demo_hk_end/fusion?slot=2', 850);
      await ctx.page.waitForSelector('.fz-board', { timeout: 8000 });
      await ctx.page.waitForTimeout(600);
      ctx.markIn();
      await ctx.caption('The Fusion Board is a full-screen workshop — six slot-anchored pairs, saved automatically.');
      await ctx.wait(1.4);
      await ctx.callout('.fz-rail', 'Six slot-anchored pairs · live preview');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('The Recommended shelf suggests partners for this slot — search a trait like <em>burning</em>.');
      await ctx.wait(0.9);
      await ctx.callout('.fz-shelf', 'Recommended for Slot 02');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.click('.fz-search-input', { steps: 10, after: 200 });
      await ctx.typeInto('.fz-search-input', 'burning', { delay: 40, after: 450 });
      await ctx.callout('.fz-toolbar', 'Relevance picked automatically · Auto');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.caption('Matches highlight in trait text — status keywords keep their in-game icons.');
      await ctx.wait(0.8);
      await ctx.point('.fz-cand .fz-cand-trait >> nth=0', { steps: 12, pauseMs: 110 });
      await ctx.callout('.fz-cand >> nth=0', 'Trait-text match with highlights');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.caption('Click Fuse: the pair merges into a full fused-trait preview with stat deltas.');
      await ctx.wait(0.45);
      await ctx.click('.fz-cand-fuse >> nth=0', { steps: 12, after: 120 });
      await ctx.wait(0.25);
      await ctx.callout('.fz-preview .fz-pv-body', 'Merged preview · full fused trait + deltas');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('A toast confirms the fusion and offers Undo — everything autosaves.');
      await ctx.wait(0.6);
      await ctx.callout('.fz-toast', 'Undo toast · saved automatically');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.caption('Replay the merge, then undo it — the previous partner returns at once.');
      await ctx.wait(0.4);
      await ctx.click('.fz-replay-btn', { steps: 12, after: 100 });
      await ctx.wait(0.35);
      await ctx.click('.fz-undo-btn', { steps: 10, after: 800 });
      await ctx.wait(0.35);
      await ctx.callout('.fz-toast', 'Undid last change · previous partner restored');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.point('.fz-pv-saved', { steps: 10, pauseMs: 100 });
    },
  },

  /** Spell picker: change gem spell, matching class, tier presets. */
  'c4-spell': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset(WB, 850);
      await ctx.page.waitForSelector('.wb-slot-editor', { timeout: 8000 });
      await ctx.scrollToSel('.wb-gem[data-gem-index="0"]', 'center', 700);
      await ctx.click('.wb-gem[data-gem-index="0"] button:has-text("Change")', { steps: 12, after: 650 });
      await ctx.page.waitForSelector('.picker-modal', { timeout: 6000 });
      await ctx.page.waitForTimeout(350);
      ctx.markIn();
      await ctx.caption('Every Spell Gem opens a spell picker tuned to this creature.');
      await ctx.wait(1.1);
      await ctx.point('.picker-row.is-pinned >> nth=0', { steps: 14, pauseMs: 110 });
      await cap(ctx, 'Recommended picks sit first (heuristic), with quick chips for matching class or damage.', 1.5);
      await ctx.callout('.picker-modal .picker-list', 'Recommended picks pinned first (heuristic)');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.caption('Filter to matching class, then pick a spell to socket it.');
      await ctx.wait(0.6);
      await ctx.click('.picker-modal .picker-quick .chip:has-text("Matching class")', { steps: 12, after: 500 });
      await ctx.point('.picker-row >> nth=0', { steps: 12, pauseMs: 110 });
      await ctx.click('.picker-row >> nth=0', { steps: 8, after: 700 });
      await ctx.callout('.wb-gem[data-gem-index="0"]', 'Gem updated · autosaved');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('Tier presets unlock more property slots — the save sigil pulses as it writes.');
      await ctx.wait(0.6);
      await ctx.click('.wb-gem[data-gem-index="0"] .wb-preset-chip:has-text("T10")', { steps: 12, after: 500 });
      await ctx.wait(0.4);
      await ctx.callout('.wb-gem[data-gem-index="0"] .wb-gemtier', 'Tier presets + property slots');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.point('.wb-saved', { steps: 10, pauseMs: 100 });
      await ctx.wait(0.6);
    },
  },

  /** Artifact accordion expand + type switch + tier presets + cost breakdown. */
  'c4-artifact': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset(WB, 850);
      await ctx.page.waitForSelector('.wb-slot-editor', { timeout: 8000 });
      ctx.markIn();
      await ctx.caption('Artifact slots open as an accordion — type, tier, stat and trick slots in one place.');
      await ctx.wait(0.5);
      await ctx.scrollToSel('.wb-acc-wrap[data-acc="artifactSlots"] .obs-acc-head', 'center', 650);
      await ctx.click('.wb-acc-wrap[data-acc="artifactSlots"] .obs-acc-head', { steps: 12, after: 550 });
      await ctx.callout('.wb-type-grid', 'Artifact type + cast trigger');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.point('.wb-type-grid .wb-type:has-text("Staff")', { steps: 12, pauseMs: 130 });
      await ctx.click('.wb-type-grid .wb-type:has-text("Sword")', { steps: 8, after: 350 });
      await ctx.caption('Tier presets, the slider and post-50 upgrades price themselves in Brimstone.');
      await ctx.wait(0.6);
      await ctx.click('.wb-tier-presets .wb-preset-chip:has-text("T25")', { steps: 12, after: 450 });
      await ctx.wait(0.3);
      await ctx.callout('.wb-cost-breakdown', 'Tier cost breakdown · Brimstone');
      await ctx.wait(0.9);
      await ctx.clearCallout();
    },
  },

  /** Advisor drawer: open, inspect cards, filter, close. */
  'c4-advisor': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset(WB, 850);
      await ctx.page.waitForSelector('.wb-slot-editor', { timeout: 8000 });
      ctx.markIn();
      await ctx.caption('Advisor scans the whole build and groups quick wins by category.');
      await ctx.wait(1.0);
      await ctx.click('.wb-strip-advisor', { steps: 14, after: 650 });
      await ctx.page.waitForSelector('.wb-drawer', { timeout: 4000 });
      await ctx.wait(0.4);
      await ctx.callout('.wb-drawer .adv-head', 'Fix first · Improve · Check');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('Each card explains why, shows confidence and links to the right slot.');
      await ctx.wait(1.3);
      await ctx.point('.wb-drawer .adv-card >> nth=0', { steps: 12, pauseMs: 110 });
      await ctx.callout('.wb-drawer .adv-card >> nth=0', 'Why · cost · rules');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Filter by scope or confidence, then apply a fix with one click.');
      await ctx.wait(0.8);
      await ctx.click('.wb-drawer .adv-filters .chip >> nth=1', { steps: 12, after: 450 });
      await ctx.point('.wb-drawer .adv-actions .btn >> nth=0', { steps: 12, pauseMs: 120 });
      await ctx.callout('.wb-drawer .adv-filters', 'Scope + confidence filters');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('Close the drawer and the Workbench is right where you left it.');
      await ctx.wait(0.6);
      await ctx.click('.wb-drawer-close', { steps: 12, after: 400 });
      await ctx.point('.wb-strip-advisor', { steps: 10, pauseMs: 100 });
      await ctx.callout('.wb-strip-advisor', 'Advisor, Checks and Sources open as drawers');
      await ctx.wait(1.1);
      await ctx.clearCallout();
    },
  },

  /** Toolbar More menu, keyboard shortcuts popover, Maximize menu + confirm. */
  'c4-maximize': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset(WB, 850);
      await ctx.page.waitForSelector('.wb-slot-editor', { timeout: 8000 });
      ctx.markIn();
      await ctx.caption('The More menu gathers specialization, Advisor, shortcuts, Share, Export, Duplicate and Submit.');
      await ctx.wait(1.0);
      await ctx.click('.wb-head-more-btn', { steps: 14, after: 450 });
      await ctx.callout('.wb-head-more-pop', 'More: Share · Export · Duplicate · Submit · Undo/Redo');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.click('.wb-head-more-item:has-text("Keyboard shortcuts")', { steps: 12, after: 450 });
      await ctx.wait(0.25);
      await ctx.callout('.wb-help-pop', 'Shortcuts: [ ] switch slots · Alt+C/V gear · Ctrl+Z undo');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.3);
      await ctx.caption('Maximize fills sensible caps from the current build — one target group at a time.');
      await ctx.wait(0.6);
      await ctx.click('.mxm-trigger', { steps: 12, after: 450 });
      await ctx.callout('.mxm-menu', 'Maximize targets: perks, Relics, cards, guilds, artifacts');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.click('.mxm-menu .mxm-item:not(.is-disabled) >> nth=0', { steps: 12, after: 500 });
      await ctx.callout('.modal-card', 'Preview + confirm · single undoable step');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('Cancel leaves the build untouched — Undo stays one click away.');
      await ctx.wait(0.5);
      await ctx.click('.modal-card button:has-text("Cancel")', { steps: 12, after: 450 });
      await ctx.point('[aria-label="Undo last change"]', { steps: 12, pauseMs: 120 });
      await ctx.wait(0.4);
    },
  },

  /** Checks drawer, Sources drawer, Notes open + save pulse, Share modal. */
  'c4-checks': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset(WB, 850);
      await ctx.page.waitForSelector('.wb-slot-editor', { timeout: 8000 });
      ctx.markIn();
      await ctx.caption('Checks validates legality against the 2.0 ruleset — here: 0 errors, 0 warnings.');
      await ctx.wait(0.7);
      await ctx.click('.wb-strip-checks', { steps: 14, after: 550 });
      await ctx.page.waitForSelector('.wb-drawer', { timeout: 4000 });
      await ctx.page.waitForTimeout(350);
      await ctx.callout('.wb-drawer .wb-drawer-head', 'Legality checks drawer');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.click('.wb-drawer-close', { steps: 10, after: 400 });
      await ctx.page.waitForSelector('.wb-drawer', { state: 'detached', timeout: 4000 }).catch(() => {});
      await ctx.page.waitForTimeout(250);
      await ctx.caption('Sources opens every citation for this slot — Game, Wiki or both.');
      await ctx.wait(0.3);
      await ctx.click('.wb-strip-sources', { steps: 12, after: 550 });
      await ctx.page.waitForSelector('.wb-drawer', { timeout: 4000 });
      await ctx.page.waitForTimeout(350);
      await ctx.callout('.wb-drawer .wb-drawer-head', 'Slot sources drawer');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.click('.wb-drawer-close', { steps: 10, after: 350 });
      await ctx.caption('Type a note and the ink sigil pulses as the build autosaves.');
      await ctx.wait(0.3);
      await ctx.scrollToSel('.wb-card[data-wb-section="notes"]', 'center', 600);
      await ctx.typeInto('textarea.wb-notes', 'Focus crit chains first.', { delay: 26, after: 180, clear: true });
      await ctx.wait(0.25);
      await ctx.callout('.wb-saved', 'Autosaved · ink sigil pulse');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('Share exports a link, share code or .atlas.json.');
      await ctx.wait(0.3);
      await ctx.top(500);
      await ctx.click('.wb-head-share', { steps: 12, after: 550 });
      await ctx.wait(0.4);
      await ctx.callout('.modal-card', 'Share link · share code · .atlas.json');
      await ctx.wait(0.9);
      await ctx.clearCallout();
    },
  },

  /* ----------------------------- Upgrade ----------------------------- */

  /** Upgrade: choose target stage. */
  'c5-target': {
    topic: 'Upgrade',
    async run(ctx) {
      await ctx.reset(UPGRADE_MID, 900);
      await ctx.page.waitForSelector('.upgrade-page', { timeout: 8000 });
      ctx.markIn();
      await ctx.caption('Upgrade plan starts on the build’s current stage — here, Mid.');
      await ctx.wait(1.2);
      await ctx.callout('.upgrade-stage-banner', 'On stage: Mid · RD 26–64');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.caption('Choose any Atlas guide stage as the target — let’s pick <em>Late</em>.');
      await ctx.wait(0.7);
      await ctx.scrollToSel('.upgrade-target-card', 'center', 650);
      await ctx.point('select[aria-label="Target guide stage"]', { steps: 12, pauseMs: 100 });
      await ctx.page.locator('select[aria-label="Target guide stage"]').selectOption({ index: 2 });
      await ctx.page.waitForTimeout(900);
      await ctx.callout('.upgrade-target-summary', 'Target: Late · RD 65–239 · 6/6 party');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await ctx.caption('Or target another saved build — or jump straight with Next stage.');
      await ctx.wait(0.6);
      await ctx.point('select[aria-label="Target saved or shared build"]', { steps: 12, pauseMs: 110 });
      await ctx.top(600);
      await ctx.point('.upgrade-next-chip', { steps: 12, pauseMs: 100 });
      await ctx.callout('.upgrade-head', 'On stage Mid → Target Late');
      await ctx.wait(1.3);
      await ctx.clearCallout();
    },
  },

  /** Upgrade: inspect checklist, cost tiles, uncheck one, restore. */
  'c5-plan': {
    topic: 'Upgrade',
    async run(ctx) {
      await openUpgradeLate(ctx);
      ctx.markIn();
      await ctx.caption('Atlas diffs your build against the target and lists every change.');
      await ctx.wait(1.0);
      await ctx.scrollToSel('.upgrade-plan-toolbar', 'start', 700);
      await ctx.callout('.upgrade-plan-toolbar', 'Select all · None · Apply selected / all');
      await ctx.wait(1.4);
      await ctx.clearCallout();
      await cap(ctx, 'Cost tiles total Brimstone, Piety, perk points, cards and guild ranks.', 1.1);
      await ctx.point('.upgrade-tiles .up-stat-tile >> nth=0', { steps: 12, pauseMs: 110 });
      await ctx.callout('.upgrade-tiles', 'Planned cost totals');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.caption('Perks, creature swaps, fusions, artifacts, gems and more — each with a cost chip.');
      await ctx.wait(0.7);
      await ctx.scrollToSel('.upgrade-action-list input[type="checkbox"] >> nth=0', 'center', 700);
      await ctx.point('.upgrade-action-body >> nth=2', { steps: 12, pauseMs: 110 });
      await ctx.scrollToSel('.upgrade-warning-strip', 'center', 700);
      await ctx.callout('.upgrade-warning-strip', 'Destructive actions are flagged — you confirm first');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await cap(ctx, 'Uncheck anything you don’t want — Select all and None reset the list.', 1.1);
      await ctx.scrollToSel('.upgrade-action-list input[type="checkbox"] >> nth=0', 'center', 650);
      await ctx.click('.upgrade-action-list input[type="checkbox"] >> nth=0', { steps: 10, after: 500 });
      await ctx.callout('.upgrade-count', 'Selection updates live');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await ctx.click('.upgrade-select-all', { steps: 10, after: 450 });
      await cap(ctx, 'Apply all, apply only selected, or save the target as a new build.', 0.8);
      await ctx.scrollToSel('.upgrade-plan-toolbar', 'center', 700);
      await ctx.point('.upgrade-plan-toolbar .upgrade-apply-selected', { steps: 12, pauseMs: 110 });
      await ctx.point('.upgrade-plan-toolbar .upgrade-apply-all', { steps: 12, pauseMs: 100 });
      await ctx.point('.upgrade-plan-toolbar .upgrade-save-new', { steps: 12, pauseMs: 110 });
      await ctx.wait(0.8);
    },
  },

  /** Upgrade: apply all with confirmation, header flips to On target, follow-up links. */
  'c5-apply': {
    topic: 'Upgrade',
    async run(ctx) {
      await openUpgradeLate(ctx);
      ctx.markIn();
      await ctx.caption('Apply all turns the checklist into the target stage in one undo-able step.');
      await ctx.wait(0.8);
      await ctx.scrollToSel('.upgrade-plan-toolbar', 'center', 650);
      await ctx.click('.upgrade-apply-all', { steps: 14, after: 550 });
      await ctx.page.waitForSelector('.modal-card', { timeout: 5000 });
      await ctx.wait(0.35);
      await ctx.callout('.modal-card', 'Confirm destructive upgrades? — Undo stays available');
      await ctx.wait(1.5);
      await ctx.clearCallout();
      await ctx.click('.upgrade-confirm-apply', { steps: 14, after: 1000 });
      await ctx.wait(0.4);
      await ctx.callout('.upgrade-banner-ok, .upgrade-on-target', 'Applied · now on target');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.caption('The header flips to On target and the plan collapses.');
      await ctx.wait(0.4);
      await ctx.top(650);
      await ctx.callout('.upgrade-head', 'Late stage · target RD 140');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.caption('Open Edit, Numbers or Playbook — or Optimize straight for this stage.');
      await ctx.wait(1.2);
      await ctx.point('.upgrade-optimize-btn:visible >> nth=0', { steps: 12, pauseMs: 110 });
      await ctx.callout('.upgrade-on-target-actions, .upgrade-head-actions', 'Save copy · Open Playbook · Optimize for this stage');
      await ctx.wait(1.3);
      await ctx.clearCallout();
    },
  },

  /** Upgrade: undo. */
  'c5-undo': {
    topic: 'Upgrade',
    async run(ctx) {
      await openUpgradeLate(ctx);
      await ctx.click('.upgrade-apply-all', { steps: 10, after: 450 });
      await ctx.page.waitForSelector('.modal-card', { timeout: 5000 });
      await ctx.wait(0.3);
      await ctx.click('.upgrade-confirm-apply', { steps: 10, after: 1000 });
      await ctx.wait(0.4);
      ctx.markIn();
      await ctx.caption('Changed your mind? Undo reverts the whole upgrade in one click.');
      await ctx.wait(0.9);
      await ctx.callout('.upgrade-banner-ok', 'Undo the whole upgrade');
      await ctx.wait(0.8);
      await ctx.clearCallout();
      await ctx.click('.upgrade-undo-btn', { steps: 16, after: 800 });
      await ctx.caption('The original Mid-stage build is back exactly as it was.');
      await ctx.wait(1.3);
      await ctx.calloutText('Last upgrade undone', 'Undone — original build restored');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.top(550);
      await ctx.point('.upgrade-on-stage-pill', { steps: 12, pauseMs: 110 });
      await ctx.wait(0.4);
    },
  },
};
