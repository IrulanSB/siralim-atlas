/** Part 2 — The unified Workbench: spec chooser, docked picker, fusion, Inspector, More, Team and Build bar. */

const cap = async (ctx, html, sec) => { await ctx.caption(html); await ctx.wait(sec); };
const WB_END = '/build/demo_hk_end';
const WB_MID = '/build/demo_hk_mid';

async function openWb(ctx, route = WB_END, settle = 850) {
  await ctx.reset(route, settle);
  await ctx.page.waitForSelector('.wb-roster', { timeout: 8000 });
  await ctx.page.waitForTimeout(300);
}

export const PART2 = {
  /** New build → compact spec chooser → Choose → Slot 1 selected + docked picker auto-opens. */
  'c4-spec': {
    topic: 'Workbench',
    async run(ctx) {
      await ctx.reset('/', 600);
      ctx.markIn();
      await ctx.caption('New build opens a compact <em>specialization chooser</em>: a list with a detail pane.');
      await ctx.wait(0.3);
      await ctx.click('.home-new-btn', { steps: 12, after: 350 });
      await ctx.page.waitForSelector('.fsc-panel', { timeout: 6000 });
      await ctx.page.waitForTimeout(380);
      await ctx.callout('.fsc-panel', '43 specializations · Starter / Advanced / Challenge');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('Search or filter, then select a row to preview its role, key mechanics and perks.');
      await ctx.wait(0.3);
      await ctx.typeInto('.fsc-search-input', 'hell', { delay: 45, after: 420 });
      await ctx.click('.fsc-row:has-text("Hell Knight")', { steps: 12, after: 500 });
      await ctx.callout('.fsc-detail', 'Detail pane: role · key mechanics · perks · Choose Hell Knight');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.caption('Choose: Slot 01 is selected and the docked creature picker opens for it.');
      await ctx.wait(0.3);
      await ctx.click('.fsc-choose-inline', { steps: 12, after: 900 });
      await ctx.page.waitForSelector('.dp', { timeout: 6000 });
      await ctx.wait(0.35);
      await ctx.callout('.dp-head', 'Slot 01 · Choose creature — docked, not a modal');
      await ctx.wait(1.2);
      await ctx.clearCallout();
      await ctx.point('.dp-search input', { steps: 10, pauseMs: 100 });
      await ctx.wait(0.5);
    },
  },

  /** Docked creature picker on an empty slot: filters, sort, quick chips, rows with trait text, live preview, pick. */
  'c4-picker': {
    topic: 'Workbench',
    async run(ctx) {
      await openWb(ctx, WB_MID);
      await ctx.click('.wb-row[data-slot-index="4"] .wb-row-creature', { steps: 10, after: 500 });
      await ctx.page.waitForSelector('.dp', { timeout: 6000 });
      await ctx.page.waitForTimeout(250);
      ctx.markIn();
      await ctx.caption('The picker docks beside the roster — no modal to lose your place.');
      await ctx.wait(0.6);
      await ctx.callout('.dp-head', 'Slot 05 · Choose creature');
      await ctx.wait(0.8);
      await ctx.clearCallout();
      await ctx.caption('Filter by Class, Family, Race, Theme, Source, Usage and stat minimums; sort with Relevance auto.');
      await ctx.wait(0.4);
      await ctx.point('.dp-filters', { steps: 12, pauseMs: 90 });
      await ctx.point('.dp-mins', { steps: 12, pauseMs: 90 });
      await ctx.point('.dp-sort select', { steps: 10, pauseMs: 90 });
      await ctx.callout('.dp-chip-row', 'Quick chips: Recent · In party · Not in party · Relevance active');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await ctx.caption('Every candidate spells out its full innate trait; hover to preview stats and trait here.');
      await ctx.wait(0.35);
      await ctx.typeInto('.dp-search input', 'automaton', { delay: 36, after: 420 });
      await ctx.callout('.dp-status-row', 'Relevance ranks matches; sort breaks ties');
      await ctx.wait(0.8);
      await ctx.clearCallout();
      await ctx.point('.dp-row:not(.is-disabled) >> nth=0', { steps: 12, pauseMs: 110 });
      await ctx.callout('.dp-preview', 'Live preview · innate trait + base stats');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Pick the result — Slot 05 fills and the build stays a legal 5 of 6.');
      await ctx.wait(0.3);
      await ctx.click('.dp-row:not(.is-disabled) >> nth=0', { steps: 8, after: 700 });
      await ctx.callout('.wb-legal-pill', '5/6 creatures · legality stays checked');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.point('.wb-row[data-slot-index="4"] .wb-tslot.is-innate', { steps: 10, pauseMs: 100 });
      await ctx.wait(0.5);
    },
  },

  /** Click FUSED slot → fusion partner picker → search burning → live fusion preview → pick. */
  'c4-fusion': {
    topic: 'Workbench',
    async run(ctx) {
      await openWb(ctx, WB_END);
      ctx.markIn();
      await ctx.caption('Click the <em>FUSED</em> slot — the picker becomes a fusion partner search for that creature.');
      await ctx.wait(0.6);
      await ctx.click('.wb-row[data-slot-index="0"] .wb-tslot.is-fused', { steps: 12, after: 520 });
      await ctx.page.waitForSelector('.dp', { timeout: 6000 });
      await ctx.callout('.dp-head', 'Fusion partner for Asura Bonebreaker');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('Search a trait like <em>burning</em>: matches highlight while full innate text stays readable.');
      await ctx.wait(0.35);
      await ctx.typeInto('.dp-search input', 'burning', { delay: 40, after: 430 });
      await ctx.callout('.dp-relevance', 'Relevance active · highlighted matches');
      await ctx.wait(0.85);
      await ctx.clearCallout();
      await ctx.point('.dp-row:not(.is-disabled) .dp-row-desc >> nth=0', { steps: 12, pauseMs: 110 });
      await ctx.caption('Hover a candidate for the live fusion preview: fused trait, effective class and averaged stats.');
      await ctx.wait(0.3);
      await ctx.point('.dp-row:not(.is-disabled) >> nth=1', { steps: 12, pauseMs: 120 });
      await ctx.wait(0.35);
      await ctx.callout('.dp-preview', 'Live fusion preview · full fused trait · class · averaged stats · conflicts');
      await ctx.wait(1.3);
      await ctx.clearCallout();
      await ctx.caption('Pick a partner to fuse instantly — the fused trait and class update on the row.');
      await ctx.wait(0.35);
      await ctx.click('.dp-row:not(.is-disabled) >> nth=0', { steps: 8, after: 750 });
      await ctx.callout('.wb-row[data-slot-index="0"] .wb-tslot.is-fused', 'Fused slot updated · Undo is one click away');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Undo restores the previous partner exactly — every change autosaves.');
      await ctx.wait(0.35);
      await ctx.click('[aria-label="Undo last change"]', { steps: 12, after: 650 });
      await ctx.callout('.wb-row[data-slot-index="0"] .wb-tslot.is-fused', 'Previous partner restored');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.point('.wb-saved', { steps: 10, pauseMs: 90 });
      await ctx.wait(0.4);
    },
  },

  /** Docked Inspector tabs: full trait text, stats, fusion pair; Advisor, Checks, Sources. */
  'c4-inspector': {
    topic: 'Workbench',
    async run(ctx) {
      await openWb(ctx, WB_END);
      ctx.markIn();
      await ctx.caption('The docked Inspector shows the full trait text, stats and the fusion pair.');
      await ctx.wait(0.7);
      await ctx.point('.wb-insp-trait', { steps: 12, pauseMs: 90 });
      await ctx.callout('.wb-insp-trait', 'Full trait text · material · Sources link');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.click('.wb-insp-trait-tab:has-text("Fused")', { steps: 10, after: 480 });
      await ctx.callout('.wb-insp-trait', 'Fused trait · via partner · averaged stats below');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('Inspector, Advisor, Checks and Sources share the same docked tabs.');
      await ctx.wait(0.35);
      await ctx.click('.wb-dock-tab:has-text("Advisor")', { steps: 12, after: 520 });
      await ctx.callout('.adv-head', 'Advisor · prioritised advice for the whole build');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.point('.adv-card >> nth=0', { steps: 10, pauseMs: 90 }).catch(() => {});
      await ctx.caption('Checks validates legality; Sources lists every citation behind the slot.');
      await ctx.wait(0.3);
      await ctx.click('.wb-dock-tab:has-text("Checks")', { steps: 10, after: 430 });
      await ctx.callout('.wb-dock-body', 'Checks · legality against the 2.0 ruleset');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await ctx.click('.wb-dock-tab:has-text("Sources")', { steps: 10, after: 430 });
      await ctx.callout('.wb-dock-body', 'Sources · Game / Wiki claims per trait and item');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.click('.wb-dock-tab:has-text("Inspector")', { steps: 8, after: 350 });
      await ctx.point('.wb-insp-pair', { steps: 10, pauseMs: 90 });
      await ctx.wait(0.5);
    },
  },

  /** More expander: Artifact, Nether blueprint, Spell Gems, Notes and slot operations. */
  'c4-more': {
    topic: 'Workbench',
    async run(ctx) {
      await openWb(ctx, WB_END);
      ctx.markIn();
      await ctx.caption('Open <em>More</em> on Slot 01: Artifact, Nether blueprint, Spell Gems, Notes and slot operations.');
      await ctx.wait(0.6);
      await ctx.click('.wb-row[data-slot-index="0"] .wb-row-more-btn', { steps: 12, after: 520 });
      await ctx.page.waitForSelector('.wb-row-more', { timeout: 5000 });
      await ctx.callout('.wb-row-more', 'Expanded row: Artifact · Nether · Spell Gems · Notes');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.scrollToSel('.wb-row-more .wb-art-main', 'center', 600);
      await ctx.callout('.wb-row-more .wb-art-main', 'Artifact: type, tier, stat and trick slots, cost');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.scrollToSel('.wb-row-more .wb-gem[data-gem-index="0"]', 'center', 550);
      await ctx.callout('.wb-row-more .wb-gem[data-gem-index="0"]', 'Spell Gems · spell, tier, properties');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('Slot notes autosave as you type — Undo brings any change back.');
      await ctx.wait(0.35);
      await ctx.typeInto('.wb-notes', 'Open with Flame Lash to strip barriers.', { delay: 20, after: 280 });
      await ctx.callout('.wb-saved', 'Saved automatically · ink sigil pulse');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.scrollToSel('.wb-more-ops', 'center', 500);
      await ctx.callout('.wb-more-ops', 'Copy gear · Copy slot · Paste · Move · Swap · Clear');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.point('.wb-row-more .wb-row-flash, .wb-more-foot', { steps: 10, pauseMs: 90 }).catch(() => {});
      await ctx.wait(0.4);
    },
  },

  /** Team switch: specialization, perks, Anointments, Relics, cards, guilds. */
  'c4-team': {
    topic: 'Workbench',
    async run(ctx) {
      await openWb(ctx, WB_END);
      ctx.markIn();
      await ctx.caption('Switch the sheet to <em>Team</em> for specialization, perks, Anointments, Relics, cards and guilds.');
      await ctx.wait(0.65);
      await ctx.click('.wb-mode-btn:has-text("Team")', { steps: 12, after: 620 });
      await ctx.callout('.team-nav', 'Team sections · Spec · Perks · Anointments · Relics · Cards · Guilds');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('The perk tree carries ranks, pick order and points spent.');
      await ctx.wait(0.4);
      await ctx.scrollToSel('#team-section-perks', 'start', 600);
      await ctx.callout('#team-perks-title', 'Perk tree · ranks, pick order and points');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.caption('Anointments borrow other trees; Relics, card targets and guild ranks finish the rules.');
      await ctx.wait(0.35);
      await ctx.scrollToSel('#team-section-anointments', 'start', 550);
      await ctx.point('#team-section-anointments .team-section-head', { steps: 10, pauseMs: 90 });
      await ctx.wait(0.6);
      await ctx.scrollToSel('#team-section-relics', 'start', 550).catch(async () => {
        await ctx.click('.team-nav button:has-text("Relics")', { steps: 10, after: 500 }).catch(() => {});
      });
      await ctx.callout('.team-section:visible >> nth=0', 'Anointments, Relics, card targets and guild ranks');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.click('.wb-mode-btn:has-text("Sheet")', { steps: 10, after: 450 });
      await ctx.wait(0.5);
    },
  },

  /** Build bar, More menu, shortcuts, Share modal, Maximize menu + confirm + Undo. */
  'c4-max': {
    topic: 'Workbench',
    async run(ctx) {
      await openWb(ctx, WB_END);
      ctx.markIn();
      await ctx.caption('One build bar: name, spec chip, tabs, Undo/Redo, Saved, Legal, Maximize, Share and More.');
      await ctx.wait(0.65);
      await ctx.callout('.wb-head', 'Build bar · 34px workspace bar');
      await ctx.wait(0.9);
      await ctx.clearCallout();
      await ctx.caption('More holds change specialization, keyboard shortcuts, Export, Duplicate and Submit for review.');
      await ctx.wait(0.3);
      await ctx.click('.wb-head-more-btn', { steps: 12, after: 420 });
      await ctx.callout('.wb-head-more-pop', 'Change specialization · Shortcuts · Export · Duplicate · Submit for review');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.click('.wb-head-more-item:has-text("Keyboard shortcuts")', { steps: 10, after: 420 });
      await ctx.callout('.wb-help-pop', 'Shortcuts: [ ] slots · Alt+C/V gear · Ctrl+Z undo · ? help');
      await ctx.wait(1.0);
      await ctx.clearCallout();
      await ctx.page.keyboard.press('Escape');
      await ctx.wait(0.3);
      await ctx.caption('Share copies a link, a share code or an exported .atlas.json.');
      await ctx.wait(0.3);
      await ctx.click('.wb-head-share', { steps: 12, after: 500 });
      await ctx.page.waitForSelector('.share-modal', { timeout: 5000 });
      await ctx.callout('.share-modal', 'Share link · Share code · Export .atlas.json');
      await ctx.wait(1.05);
      await ctx.clearCallout();
      await ctx.click('.share-modal button:has-text("Close")', { steps: 10, after: 350 });
      await ctx.caption('Maximize caps one target group at a time and confirms before costly steps.');
      await ctx.wait(0.35);
      await ctx.point('.mxm-trigger', { steps: 12, pauseMs: 120 });
      await ctx.callout('.mxm-trigger', 'Maximize · perks, Relics, cards, guilds, artifacts');
      await ctx.wait(1.1);
      await ctx.clearCallout();
      await ctx.caption('Undo and Redo sit beside the Saved and Legal pills — every change autosaves.');
      await ctx.wait(0.35);
      await ctx.point('[aria-label="Undo last change"]', { steps: 12, pauseMs: 110 });
      await ctx.point('.wb-legal-pill', { steps: 10, pauseMs: 100 });
      await ctx.wait(0.5);
    },
  },
};
