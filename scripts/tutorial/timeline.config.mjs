/**
 * Single source of truth for the two tutorial cuts.
 *
 * - capture-tutorial.mjs records every shot listed here (plus the title cards).
 * - build-video.mjs trims each shot/card to its target duration, concatenates,
 *   muxes music and writes src/features/tutorial/timeline.json.
 * - TutorialPage.tsx renders chapters/transcripts straight from timeline.json.
 * - Cards: intro + 9 highlight chapter cards + 12 full chapter cards + outro (22 raw clips).
 *
 * Highlight targets must never exceed the matching full target (they share the
 * same raw recording), and each target must fit inside the recorded actions.
 */

export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;

/** Raw recording lengths for title cards; the build trims them per cut. */
export const CARD_RAW = { intro: 4.0, chapter: 3.0, outro: 10.0 };

/** Title card copy. Chapter cards are keyed `<cut>:<chapterId>`. */
export const CARDS = {
  intro: {
    kind: 'intro',
    kicker: 'Siralim Atlas · Build Planner & Sourcebook',
    title: 'The Tutorial',
    subtitle: 'Plan a party. Test the fight. Print the Playbook. Play.',
    chips: ['1,362 creatures', '747 spells', '708 scenarios', '13 Codex tabs'],
  },
  outro: {
    kind: 'outro',
    kicker: 'Siralim Atlas · Fan-made planner',
    title: 'Plan. Test. Print. Play.',
    subtitle: 'No accounts. No tracking. Saved builds stay on this device.',
    links: ['irulansb.github.io/siralim-atlas', 'GitHub · IrulanSB/siralim-atlas', 'Tutorial: #/tutorial'],
    chips: ['Builds · Compare · Codex', '708 scenarios', '1,362 creatures · 747 spells', 'Offline-ready PWA'],
  },
  'full:builds': {
    kind: 'chapter', kicker: 'Chapter 01', title: 'Builds & Shared',
    subtitle: 'A dense Builds table, the row action menu, filters, import, and an honest empty Shared tab.',
  },
  'full:workbench': {
    kind: 'chapter', kicker: 'Chapter 02', title: 'The unified Workbench',
    subtitle: 'One sheet: spec chooser, docked picker, inline fusion preview, Inspector, More gear and Team rules.',
  },
  'full:numbers': {
    kind: 'chapter', kicker: 'Chapter 03', title: 'Numbers & Replay',
    subtitle: 'Auto-picked scenarios, Why reasons, hero tiles, battle timeline, Replay and settings.',
  },
  'full:compare': {
    kind: 'chapter', kicker: 'Chapter 04', title: 'Compare builds',
    subtitle: 'Arena verdict board: auto-filled contenders, smart scenarios, Why cards, matrix and replay.',
  },
  'full:optimize': {
    kind: 'chapter', kicker: 'Chapter 05', title: 'Optimize in the background',
    subtitle: 'Scoring, pools and rules, then a scrying orb and a persistent job strip while you browse.',
  },
  'full:upgrade': {
    kind: 'chapter', kicker: 'Chapter 06', title: 'Upgrade plan',
    subtitle: 'Saved, Shared or pasted targets with before/after diff cards, presets and undoable applies.',
  },
  'full:playbook': {
    kind: 'chapter', kicker: 'Chapter 07', title: 'Playbook',
    subtitle: 'A sticky options rail, progress checklist, pinned pager, check-offs and print-ready sheets.',
  },
  'full:codex': {
    kind: 'chapter', kicker: 'Chapter 08', title: 'Codex',
    subtitle: '13 flat tabs: creatures, traits, spells, materials, scenarios, reference tables and more.',
  },
  'full:data': {
    kind: 'chapter', kicker: 'Chapter 09', title: 'Data & sources',
    subtitle: 'The Data tab: honest source labels, coverage by record type, open gaps and the Data explorer.',
  },
  'full:submit': {
    kind: 'chapter', kicker: 'Chapter 10', title: 'Submit a build',
    subtitle: 'A build-context route: Describe, Preview, Submit — partial parties allowed, receipts saved locally.',
  },
  'full:extras': {
    kind: 'chapter', kicker: 'Chapter 11', title: 'Settings & command palette',
    subtitle: 'Nine settings sections with live defaults, Ctrl+K search and the simplified Tutorial page.',
  },
  'full:mobile': {
    kind: 'chapter', kicker: 'Chapter 12', title: 'Mobile, PWA & wrap-up',
    subtitle: 'The same planner at 390px with three tabs, plus an installable offline-ready PWA.',
  },
  'highlight:builds': {
    kind: 'chapter', kicker: 'Chapter 01', title: 'Builds & Shared',
    subtitle: 'Dense saved rows, the ⋯ action menu, import, and an honest empty Shared tab.',
  },
  'highlight:workbench': {
    kind: 'chapter', kicker: 'Chapter 02', title: 'Sheet, traits & fusion',
    subtitle: 'Spec chooser, docked picker, famous trait slots, live fusion preview and More gear.',
  },
  'highlight:numbers': {
    kind: 'chapter', kicker: 'Chapter 03', title: 'Numbers & Replay',
    subtitle: 'Auto-picked scenario, modeled hero tiles, battle timeline and the animated Replay.',
  },
  'highlight:compare': {
    kind: 'chapter', kicker: 'Chapter 04', title: 'Compare builds',
    subtitle: 'Arena verdict board: three contenders, auto scenarios, Why cards and a share link.',
  },
  'highlight:optimize': {
    kind: 'chapter', kicker: 'Chapter 05', title: 'Optimize & Upgrade',
    subtitle: 'Background optimizer jobs with a persistent strip, then diff-first upgrade plans.',
  },
  'highlight:playbook': {
    kind: 'chapter', kicker: 'Chapter 06', title: 'Playbook',
    subtitle: 'Sticky options rail, check-off progress, presets and print-ready sheets.',
  },
  'highlight:codex': {
    kind: 'chapter', kicker: 'Chapter 07', title: 'Codex & Data',
    subtitle: '13 Codex tabs, creature details and the honest Data ledger and explorer.',
  },
  'highlight:submit': {
    kind: 'chapter', kicker: 'Chapter 08', title: 'Submit, mobile & wrap-up',
    subtitle: 'Owner-reviewed submission from a build, the 390px phone layout and offline-ready PWA.',
  },
};

/**
 * Cuts. `cardDurations` are per-cut trim durations for the raw title cards.
 * The build script verifies the summed length against `targetDuration` and lets
 * the outro card absorb any small remainder (within its raw recording length).
 */
export const CUTS = {
  highlight: {
    label: 'Feature Tour',
    tagline: 'Every headline feature in three and a half minutes',
    fileBase: 'tutorial-highlight',
    targetDuration: 210,
    cardDurations: { intro: 2.6, chapter: 1.6, outro: 6 },
    chapters: [
      {
        id: 'start', title: 'Start here',
        summary: 'What Siralim Atlas is and the fastest route through Builds, the Workbench, Numbers, Compare and more.',
        route: '/', linkLabel: 'Open builds',
        card: 'intro',
        shots: [
          { id: 'c1-hook', target: 9 },
          { id: 'c1-home', target: 7.5 },
        ],
      },
      {
        id: 'builds', title: 'Builds & Shared',
        summary: 'Dense saved rows, the ⋯ action menu, filters, import and the honest empty Shared tab.',
        route: '/', linkLabel: 'Open builds',
        card: 'highlight:builds',
        shots: [
          { id: 'c2-saved', target: 10 },
          { id: 'c2-shared', target: 7.2 },
        ],
      },
      {
        id: 'workbench', title: 'Sheet, traits & fusion',
        summary: 'Unified sheet with the compact spec chooser, docked picker, trait slots, live fusion preview and More gear.',
        route: '/', linkLabel: 'Open builds',
        card: 'highlight:workbench',
        shots: [
          { id: 'c4-spec', target: 9.2 },
          { id: 'c4-picker', target: 8.4 },
          { id: 'c4-fusion', target: 11.6 },
          { id: 'c4-more', target: 8.3 },
        ],
      },
      {
        id: 'numbers', title: 'Numbers & Replay',
        summary: 'Auto-picked scenario, Why reasons, modeled hero tiles, battle timeline and the animated Replay.',
        route: '/', linkLabel: 'Open a build',
        card: 'highlight:numbers',
        shots: [
          { id: 'c6-overview', target: 11 },
          { id: 'c6-replay', target: 10.2 },
        ],
      },
      {
        id: 'compare', title: 'Compare builds',
        summary: 'Arena verdict board with auto-filled contenders, smart scenarios, Why cards and a share link.',
        route: '/compare', linkLabel: 'Open Compare',
        card: 'highlight:compare',
        shots: [
          { id: 'c8-auto', target: 9.2 },
          { id: 'c8-matrix', target: 8.2 },
        ],
      },
      {
        id: 'optimize', title: 'Optimize & Upgrade',
        summary: 'Background optimizer jobs with a persistent strip, then diff-first upgrade plans with presets and Undo.',
        route: '/', linkLabel: 'Open a build',
        card: 'highlight:optimize',
        shots: [
          { id: 'c7-run', target: 10.9 },
          { id: 'c7-results', target: 9.2 },
          { id: 'c5-apply', target: 11.4 },
        ],
      },
      {
        id: 'playbook', title: 'Playbook',
        summary: 'Sticky options rail, check-off progress, presets in the toolbar and print-ready sheets.',
        route: '/', linkLabel: 'Open a build',
        card: 'highlight:playbook',
        shots: [
          { id: 'c9-rail', target: 10.3 },
        ],
      },
      {
        id: 'codex', title: 'Codex & Data',
        summary: '13 flat Codex tabs, creature details and the honest Data ledger with its explorer.',
        route: '/codex', linkLabel: 'Open Codex',
        card: 'highlight:codex',
        shots: [
          { id: 'c10-search', target: 8 },
          { id: 'c11-data', target: 9.1 },
        ],
      },
      {
        id: 'submit', title: 'Submit, mobile & wrap-up',
        summary: 'Submit a legal partial build for owner review, then the 390px phone layout and offline-ready PWA.',
        route: '/', linkLabel: 'Open builds',
        card: 'highlight:submit',
        shots: [
          { id: 'c12-flow', target: 9.7 },
          { id: 'c13-app', target: 8.4 },
        ],
      },
    ],
  },
  full: {
    label: 'Complete Tutorial',
    tagline: 'Every feature, end to end, in order',
    fileBase: 'tutorial-full',
    targetDuration: 600,
    cardDurations: { intro: 3.0, chapter: 1.8, outro: 6 },
    chapters: [
      {
        id: 'start', title: 'Start here',
        summary: 'What Siralim Atlas is, the numbers behind it and the route through this tutorial.',
        route: '/', linkLabel: 'Open builds',
        card: 'intro',
        shots: [
          { id: 'c1-hook', target: 13.6 },
          { id: 'c1-home', target: 10.9 },
        ],
      },
      {
        id: 'builds', title: 'Builds & Shared',
        summary: 'Saved rows, the ⋯ menu, filters, search, the honest empty Shared tab, fresh empty state and import.',
        route: '/', linkLabel: 'Open builds',
        card: 'full:builds',
        shots: [
          { id: 'c2-saved', target: 18.9 },
          { id: 'c2-shared', target: 11.9 },
          { id: 'c2-empty', target: 11.2 },
        ],
      },
      {
        id: 'workbench', title: 'The unified Workbench',
        summary: 'Spec chooser, docked creature picker, fusion partner picker with live preview, Inspector tabs, More gear, Team, Share and Maximize.',
        route: '/', linkLabel: 'Start a build',
        card: 'full:workbench',
        shots: [
          { id: 'c4-spec', target: 13.3 },
          { id: 'c4-picker', target: 13.9 },
          { id: 'c4-fusion', target: 16.7 },
          { id: 'c4-inspector', target: 15.6 },
          { id: 'c4-more', target: 14.8 },
          { id: 'c4-team', target: 13.5 },
          { id: 'c4-max', target: 15.8 },
        ],
      },
      {
        id: 'numbers', title: 'Numbers & Replay',
        summary: 'Auto-picked scenario, Why reasons, hero tiles, battle timeline, Scenario library, Coverage, Replay and settings.',
        route: '/', linkLabel: 'Open a build',
        card: 'full:numbers',
        shots: [
          { id: 'c6-overview', target: 14.6 },
          { id: 'c6-scenario', target: 16.4 },
          { id: 'c6-replay', target: 14 },
          { id: 'c6-settings', target: 10.6 },
        ],
      },
      {
        id: 'compare', title: 'Compare builds',
        summary: 'Auto-filled tray, smart scenarios, set editor, share link, Why cards, raw numbers, matrix, details and replay.',
        route: '/compare', linkLabel: 'Open Compare',
        card: 'full:compare',
        shots: [
          { id: 'c8-auto', target: 16.6 },
          { id: 'c8-matrix', target: 24 },
        ],
      },
      {
        id: 'optimize', title: 'Optimize in the background',
        summary: 'Scoring, move groups and pool rules, then a job that keeps running across routes, results and Save & Compare.',
        route: '/', linkLabel: 'Open a build',
        card: 'full:optimize',
        shots: [
          { id: 'c7-setup', target: 20.8 },
          { id: 'c7-run', target: 34.8 },
          { id: 'c7-results', target: 14.4 },
          { id: 'c7-save', target: 13.9 },
        ],
      },
      {
        id: 'upgrade', title: 'Upgrade plan',
        summary: 'Saved, Shared or pasted targets, before/after diff cards, slot filter, presets, grouped costs, apply and Undo.',
        route: '/', linkLabel: 'Open a build',
        card: 'full:upgrade',
        shots: [
          { id: 'c5-target', target: 11 },
          { id: 'c5-plan', target: 15 },
          { id: 'c5-apply', target: 14.7 },
        ],
      },
      {
        id: 'playbook', title: 'Playbook',
        summary: 'Sticky right rail, progress checklist, presets only in the toolbar, check-offs, options, export, share and print.',
        route: '/', linkLabel: 'Open a build',
        card: 'full:playbook',
        shots: [
          { id: 'c9-rail', target: 14.7 },
          { id: 'c9-sections', target: 16.3 },
        ],
      },
      {
        id: 'codex', title: 'Codex',
        summary: '13 flat tabs, creature search and detail, Materials, Scenarios and Reference tables.',
        route: '/codex', linkLabel: 'Open Codex',
        card: 'full:codex',
        shots: [
          { id: 'c10-search', target: 15.7 },
          { id: 'c10-materials', target: 16.7 },
        ],
      },
      {
        id: 'data', title: 'Data & sources',
        summary: 'The Data tab: source labels, coverage, open gaps, the Data explorer and record drawers.',
        route: '/codex?tab=data', linkLabel: 'Open Data & sources',
        card: 'full:data',
        shots: [
          { id: 'c11-data', target: 18.1 },
        ],
      },
      {
        id: 'submit', title: 'Submit a build',
        summary: 'Build-context route: Describe, Preview and Submit steps, partial parties, checks rail, packet preview, receipt and duplicate blocking.',
        route: '/', linkLabel: 'Open builds to submit',
        card: 'full:submit',
        shots: [
          { id: 'c12-form', target: 17.5 },
          { id: 'c12-preview', target: 13.2 },
          { id: 'c12-submit', target: 13.6 },
        ],
      },
      {
        id: 'extras', title: 'Settings & command palette',
        summary: 'Nine settings sections with live defaults, the Ctrl+K command palette and the simplified Tutorial page.',
        route: '/tutorial', linkLabel: 'Open Tutorial',
        card: 'full:extras',
        shots: [
          { id: 'c13-settings', target: 15 },
          { id: 'c13-palette', target: 14.5 },
        ],
      },
      {
        id: 'mobile', title: 'Mobile, PWA & wrap-up',
        summary: 'The 390px phone layout with three tabs, the Tutorial page on mobile, the mobile Workbench and the offline-ready PWA.',
        route: '/tutorial', linkLabel: 'Open Tutorial',
        card: 'full:mobile',
        shots: [
          { id: 'c13-app', target: 12.5 },
          { id: 'c13-offline', target: 10.7 },
        ],
      },
    ],
  },
};

/** Ordered list of every unique app shot and its longest target across cuts. */
export function allShots() {
  const map = new Map();
  for (const [cutId, cut] of Object.entries(CUTS)) {
    for (const chapter of cut.chapters) {
      for (const shot of chapter.shots) {
        const prev = map.get(shot.id);
        if (prev) {
          prev.targets[cutId] = shot.target;
          prev.maxTarget = Math.max(prev.maxTarget, shot.target);
        } else {
          map.set(shot.id, { id: shot.id, targets: { [cutId]: shot.target }, maxTarget: shot.target, chapter: chapter.id });
        }
      }
    }
  }
  return map;
}

/** Ordered list of raw title-card clips to record. */
export function allCards() {
  const out = [{ key: 'intro', cardKey: 'intro', raw: CARD_RAW.intro }];
  for (const [cutId, cut] of Object.entries(CUTS)) {
    for (const chapter of cut.chapters) {
      const cardKey = chapter.card;
      if (cardKey === 'intro') continue;
      out.push({ key: `card:${cutId}:${chapter.id}`, cardKey, raw: CARD_RAW.chapter, cutId, chapterId: chapter.id });
    }
  }
  out.push({ key: 'outro', cardKey: 'outro', raw: CARD_RAW.outro });
  return out;
}

/**
 * Computes the final timeline for a cut from measured card durations.
 * `cardRawDurations[key]` = measured raw length (seconds) of each title-card clip.
 * The outro is stretched (up to its raw length) so the cut hits targetDuration.
 */
export function computeTimeline(cutId, cardRawDurations) {
  const cut = CUTS[cutId];
  const entries = [];
  let t = 0;
  const push = (kind, entry) => {
    const start = round3(t);
    t += entry.duration;
    entries.push({ ...entry, kind, start, end: round3(t) });
  };
  const outroEntry = { kind: 'outro', key: 'outro', cardKey: 'outro' };
  const bodyDurationBeforeOutro = () => {
    let total = 0;
    for (const ch of cut.chapters) {
      total += ch.card === 'intro' ? cut.cardDurations.intro : cut.cardDurations.chapter;
      for (const s of ch.shots) total += s.target;
    }
    return total;
  };
  const neededOutro = round3(cut.targetDuration - bodyDurationBeforeOutro());
  const outroRaw = cardRawDurations.outro ?? CARD_RAW.outro;
  if (neededOutro > outroRaw + 0.01) {
    throw new Error(`${cutId}: outro needs ${neededOutro}s but raw outro is only ${outroRaw}s — shorten some shots or cards.`);
  }
  if (neededOutro < 4) {
    throw new Error(`${cutId}: outro would be ${neededOutro}s (target already exceeded) — shorten shots/cards.`);
  }

  const chapters = [];
  for (const ch of cut.chapters) {
    const duration = ch.card === 'intro' ? cut.cardDurations.intro : cut.cardDurations.chapter;
    const cardKey = ch.card === 'intro' ? 'intro' : `card:${cutId}:${ch.id}`;
    const chapterStart = round3(t);
    push('card', { key: cardKey, cardKey: ch.card, duration, chapterId: ch.id });
    for (const s of ch.shots) {
      push('shot', { key: s.id, duration: s.target, chapterId: ch.id });
    }
    chapters.push({
      id: ch.id,
      title: ch.title,
      start: chapterStart,
      end: round3(t),
      summary: ch.summary,
      route: ch.route,
      linkLabel: ch.linkLabel,
    });
  }
  push('card', { ...outroEntry, duration: neededOutro, chapterId: null });
  if (Math.abs(t - cut.targetDuration) > 0.002) {
    throw new Error(`${cutId}: timeline is ${t}s, expected ${cut.targetDuration}s`);
  }
  return { entries, chapters, duration: round3(t) };
}

export function round3(n) {
  return Math.round(n * 1000) / 1000;
}

export function chapterForShot(cutId, shotId) {
  const cut = CUTS[cutId];
  for (const ch of cut.chapters) {
    if (ch.shots.some((s) => s.id === shotId)) return ch.id;
  }
  return null;
}
