/**
 * Single source of truth for the two tutorial cuts.
 *
 * - capture-tutorial.mjs records every shot listed here (plus the title cards).
 * - build-video.mjs trims each shot/card to its target duration, concatenates,
 *   muxes music and writes src/features/tutorial/timeline.json.
 * - TutorialPage.tsx renders chapters/transcripts straight from timeline.json.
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
    kicker: 'Siralim Atlas · 2.0 Build Planner & Sourcebook',
    title: 'The Tutorial',
    subtitle: 'Plan a party. Test the fight. Print the Playbook. Play.',
    chips: ['1,362 creatures', '747 spells', '708 scenarios', '12 Atlas guides'],
  },
  outro: {
    kind: 'outro',
    kicker: 'Siralim Atlas · Fan-made planner',
    title: 'Plan. Test. Print. Play.',
    subtitle: 'No accounts. No tracking. Saved builds stay on this device.',
    links: ['irulansb.github.io/siralim-atlas', 'GitHub · IrulanSB/siralim-atlas', 'Tutorial: #/tutorial'],
    chips: ['12 Atlas guides · 60 stages', '708 scenarios', '1,362 creatures · 747 spells', '25-entry offline precache'],
  },
  'full:builds': {
    kind: 'chapter', kicker: 'Chapter 01', title: 'Builds & Atlas guides',
    subtitle: 'Saved builds as roomy cards, then Atlas showcase cards with five-stage timelines.',
  },
  'full:guides': {
    kind: 'chapter', kicker: 'Chapter 02', title: 'Inside an Atlas guide',
    subtitle: 'Hero party strip, stepper, full loadout traits, team rules, commentary, evidence and saving a copy.',
  },
  'full:workbench': {
    kind: 'chapter', kicker: 'Chapter 03', title: 'Workbench & editing',
    subtitle: 'A six-section Workbench, full-screen Fusion Board, Advisor drawers and autosave.',
  },
  'full:upgrade': {
    kind: 'chapter', kicker: 'Chapter 04', title: 'Upgrade plan',
    subtitle: 'Turn a saved build into the next Atlas stage with cost tiles and a checklist you control.',
  },
  'full:numbers': {
    kind: 'chapter', kicker: 'Chapter 05', title: 'Numbers simulator',
    subtitle: 'Cockpit hero tiles, battle timeline, Replay, Breakdown, Coverage and settings.',
  },
  'full:optimize': {
    kind: 'chapter', kicker: 'Chapter 06', title: 'Fusion optimizer',
    subtitle: 'Fusion policy, scrying orb, ranked results, party lineup, top changes and alternatives.',
  },
  'full:compare': {
    kind: 'chapter', kicker: 'Chapter 07', title: 'Compare builds',
    subtitle: 'Arena verdict board: scenario tabs, Why cards, bars, drawers, replay and share links.',
  },
  'full:playbook': {
    kind: 'chapter', kicker: 'Chapter 08', title: 'Playbook',
    subtitle: 'A print-ready guide to your build — from cover to shopping list.',
  },
  'full:codex': {
    kind: 'chapter', kicker: 'Chapter 09', title: 'Codex',
    subtitle: '1,362 creatures, 1,780 traits, 747 spells — trait previews, icons and Reference tables.',
  },
  'full:data': {
    kind: 'chapter', kicker: 'Chapter 10', title: 'Data ledger',
    subtitle: 'The Data dashboard and explorer: labels, coverage, sources and honest gaps.',
  },
  'full:submit': {
    kind: 'chapter', kicker: 'Chapter 11', title: 'Submit & Shared builds',
    subtitle: 'Split editor with live preview, preflight checks, packet preview and owner review.',
  },
  'full:mobile': {
    kind: 'chapter', kicker: 'Chapter 12', title: 'Mobile, PWA & wrap-up',
    subtitle: 'The same planner on a 390px phone — installable and offline-ready.',
  },
  'highlight:builds': {
    kind: 'chapter', kicker: 'Chapter 01', title: 'Builds & Atlas guides',
    subtitle: 'Roomy Saved cards, 12 Atlas showcase guides, 60 stage snapshots.',
  },
  'highlight:workbench': {
    kind: 'chapter', kicker: 'Chapter 02', title: 'Workbench & Upgrade',
    subtitle: 'Fusion Board, a six-section Workbench and Upgrade plans — autosaved and undoable.',
  },
  'highlight:numbers': {
    kind: 'chapter', kicker: 'Chapter 03', title: 'Numbers & Optimizer',
    subtitle: 'The Numbers cockpit, then the optimizer’s scrying orb and ranked results.',
  },
  'highlight:compare': {
    kind: 'chapter', kicker: 'Chapter 04', title: 'Compare builds',
    subtitle: 'Arena verdict board: three contenders, scenario tabs, Why cards and share links.',
  },
  'highlight:playbook': {
    kind: 'chapter', kicker: 'Chapter 05', title: 'Playbook, Codex & Data',
    subtitle: 'Print the Playbook, look up facts in Codex and explore the Data ledger.',
  },
  'highlight:submit': {
    kind: 'chapter', kicker: 'Chapter 06', title: 'Submit, mobile & wrap-up',
    subtitle: 'Owner-reviewed Shared builds, a phone layout, an offline PWA — and play.',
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
    tagline: 'Every headline feature in four and a half minutes',
    fileBase: 'tutorial-highlight',
    targetDuration: 270,
    cardDurations: { intro: 3.0, chapter: 1.9, outro: 6.25 },
    chapters: [
      {
        id: 'start', title: 'Start here',
        summary: 'What Siralim Atlas is and the fastest route through the whole app.',
        route: '/', linkLabel: 'Open builds',
        card: 'intro',
        shots: [
          { id: 'c1-hook', target: 9.06 },
          { id: 'c1-home', target: 8 },
        ],
      },
      {
        id: 'builds', title: 'Builds & Atlas guides',
        summary: 'Saved builds on this device, the 12-guide Atlas library and saving a stage snapshot.',
        route: '/?tab=guides', linkLabel: 'Atlas builds',
        card: 'highlight:builds',
        shots: [
          { id: 'c2-guides-tab', target: 7.7 },
          { id: 'c3-top', target: 10.73 },
          { id: 'c3-save', target: 9.15 },
        ],
      },
      {
        id: 'workbench', title: 'Workbench, fusion & Upgrade',
        summary: 'Edit slots and fusions with Advisor guidance, then apply the next Atlas stage.',
        route: '/guides/hell-knight-infernal-vanguard/endgame', linkLabel: 'Open a guide to start',
        card: 'highlight:workbench',
        shots: [
          { id: 'c4-picker', target: 16.14 },
          { id: 'c4-fusion', target: 19 },
          { id: 'c4-advisor', target: 6.95 },
          { id: 'c5-plan', target: 9.55 },
          { id: 'c5-apply', target: 13 },
        ],
      },
      {
        id: 'numbers', title: 'Numbers & Optimizer',
        summary: 'Read modeled metrics, switch scenarios, then run the optimizer and inspect ranked results.',
        route: '/guides/hell-knight-infernal-vanguard/endgame', linkLabel: 'Save a stage to test',
        card: 'highlight:numbers',
        shots: [
          { id: 'c6-overview', target: 13.25 },
          { id: 'c6-scenario', target: 14.33 },
          { id: 'c7-run', target: 18.15 },
          { id: 'c7-results', target: 10.67 },
        ],
      },
      {
        id: 'compare', title: 'Compare builds',
        summary: 'Auto-filled tray, smart benchmark scenarios, overview matrix and deltas.',
        route: '/compare', linkLabel: 'Open Compare',
        card: 'highlight:compare',
        shots: [
          { id: 'c8-auto', target: 14.6 },
          { id: 'c8-matrix', target: 10.03 },
        ],
      },
      {
        id: 'playbook', title: 'Playbook, Codex & Data',
        summary: 'Playbook pages, Codex search and the Data ledger in one sweep.',
        route: '/guides/hell-knight-infernal-vanguard/endgame', linkLabel: 'Save & open Playbook',
        card: 'highlight:playbook',
        shots: [
          { id: 'c9-full', target: 5.64 },
          { id: 'c9-sections', target: 14.2 },
          { id: 'c10-search', target: 9.6 },
          { id: 'c11-coverage', target: 6.8 },
        ],
      },
      {
        id: 'submit', title: 'Submit, mobile & wrap-up',
        summary: 'Owner-review submission flow, the 390px phone layout, offline PWA and next steps.',
        route: '/submit', linkLabel: 'Open Submit',
        card: 'highlight:submit',
        shots: [
          { id: 'c12-form', target: 14.53 },
          { id: 'c13-app', target: 9.53 },
        ],
      },
    ],
  },
  full: {
    label: 'Complete Tutorial',
    tagline: 'Every feature, end to end, in order',
    fileBase: 'tutorial-full',
    targetDuration: 770,
    cardDurations: { intro: 3.1, chapter: 2.0, outro: 6.02 },
    chapters: [
      {
        id: 'start', title: 'Start here',
        summary: 'What Siralim Atlas is, the numbers behind it and the route through this tutorial.',
        route: '/', linkLabel: 'Open builds',
        card: 'intro',
        shots: [
          { id: 'c1-hook', target: 15.53 },
          { id: 'c1-home', target: 14.6 },
        ],
      },
      {
        id: 'builds', title: 'Builds home',
        summary: 'Saved builds on this device: rows, cards, filters, the row menu, import and export.',
        route: '/', linkLabel: 'Open builds',
        card: 'full:builds',
        shots: [
          { id: 'c2-saved', target: 13.5 },
          { id: 'c2-menu', target: 11 },
          { id: 'c2-import', target: 10.6 },
          { id: 'c2-guides-tab', target: 18.3 },
        ],
      },
      {
        id: 'guides', title: 'Inside an Atlas guide',
        summary: 'Stage stepper, loadout, team rules, commentary, evidence and saving a stage snapshot.',
        route: '/guides/hell-knight-infernal-vanguard', linkLabel: 'Open Hell Knight guide',
        card: 'full:guides',
        shots: [
          { id: 'c3-top', target: 10.73 },
          { id: 'c3-stepper', target: 5.16 },
          { id: 'c3-loadout', target: 11.3 },
          { id: 'c3-rules', target: 10.7 },
          { id: 'c3-commentary', target: 12.8 },
          { id: 'c3-save', target: 9.15 },
        ],
      },
      {
        id: 'workbench', title: 'Workbench & editing',
        summary: 'Open a saved build, edit slots, pick creatures and fusions, browse artifacts, cast with the Advisor and manage Checks and Undo.',
        route: '/guides/hell-knight-infernal-vanguard/endgame', linkLabel: 'Save a stage to edit',
        card: 'full:workbench',
        shots: [
          { id: 'c4-open', target: 10.6 },
          { id: 'c4-slot', target: 13.6 },
          { id: 'c4-picker', target: 16.14 },
          { id: 'c4-picker-filters', target: 9.89 },
          { id: 'c4-fusion', target: 19.4 },
          { id: 'c4-spell', target: 12.95 },
          { id: 'c4-artifact', target: 6.92 },
          { id: 'c4-advisor', target: 13.2 },
          { id: 'c4-maximize', target: 14.1 },
          { id: 'c4-checks', target: 15.65 },
        ],
      },
      {
        id: 'upgrade', title: 'Upgrade plan',
        summary: 'Pick a target stage, review the checklist, apply actions and undo safely.',
        route: '/guides/hell-knight-infernal-vanguard', linkLabel: 'Open a guide',
        card: 'full:upgrade',
        shots: [
          { id: 'c5-target', target: 9.57 },
          { id: 'c5-plan', target: 17.26 },
          { id: 'c5-apply', target: 13 },
          { id: 'c5-undo', target: 6.93 },
        ],
      },
      {
        id: 'numbers', title: 'Numbers simulator',
        summary: 'Read metrics, inspect damage sources, switch scenarios, run a modeled fight and tune settings.',
        route: '/guides/hell-knight-infernal-vanguard/endgame', linkLabel: 'Save & open Numbers',
        card: 'full:numbers',
        shots: [
          { id: 'c6-overview', target: 13.25 },
          { id: 'c6-chart', target: 10.61 },
          { id: 'c6-scenario', target: 19.24 },
          { id: 'c6-run', target: 20.2 },
          { id: 'c6-settings', target: 8.7 },
        ],
      },
      {
        id: 'optimize', title: 'Fusion optimizer',
        summary: 'Choose scoring, pool, locks and rules; run the optimizer, read ranked results and save a copy.',
        route: '/guides/hell-knight-infernal-vanguard/endgame', linkLabel: 'Save & open Optimize',
        card: 'full:optimize',
        shots: [
          { id: 'c7-setup', target: 12.7 },
          { id: 'c7-pool', target: 17.2 },
          { id: 'c7-run', target: 19.3 },
          { id: 'c7-results', target: 10.67 },
          { id: 'c7-save', target: 16.36 },
        ],
      },
      {
        id: 'compare', title: 'Compare builds',
        summary: 'Auto-filled tray, smart scenarios, the overview matrix, scenario tabs, rationale and share links.',
        route: '/compare', linkLabel: 'Open Compare',
        card: 'full:compare',
        shots: [
          { id: 'c8-auto', target: 15.49 },
          { id: 'c8-scenarios', target: 13.8 },
          { id: 'c8-matrix', target: 13.48 },
          { id: 'c8-detail', target: 16.5 },
        ],
      },
      {
        id: 'playbook', title: 'Playbook',
        summary: 'Full and Compact modes, section jumps, check-off progress, exports and printing.',
        route: '/guides/hell-knight-infernal-vanguard/endgame', linkLabel: 'Save & open Playbook',
        card: 'full:playbook',
        shots: [
          { id: 'c9-full', target: 13.87 },
          { id: 'c9-compact', target: 8.59 },
          { id: 'c9-sections', target: 14.15 },
          { id: 'c9-checklist', target: 13.45 },
          { id: 'c9-export', target: 11.75 },
        ],
      },
      {
        id: 'codex', title: 'Codex',
        summary: 'Search and filter creatures, open detail sheets, filter spells and browse reference tables.',
        route: '/codex', linkLabel: 'Open Codex',
        card: 'full:codex',
        shots: [
          { id: 'c10-search', target: 13.13 },
          { id: 'c10-detail', target: 10.41 },
          { id: 'c10-spells', target: 12.95 },
          { id: 'c10-reference', target: 8.55 },
        ],
      },
      {
        id: 'data', title: 'Data ledger',
        summary: 'Coverage, source labels, scenario readiness, the Shared count and honest open gaps.',
        route: '/data', linkLabel: 'Open Data ledger',
        card: 'full:data',
        shots: [
          { id: 'c11-coverage', target: 11.83 },
          { id: 'c11-gaps', target: 16.2 },
        ],
      },
      {
        id: 'submit', title: 'Submit & Shared builds',
        summary: 'Build a legal submission, pass preflight, preview the public card and understand owner review.',
        route: '/submit', linkLabel: 'Open Submit',
        card: 'full:submit',
        shots: [
          { id: 'c12-pick', target: 8.89 },
          { id: 'c12-form', target: 17.7 },
          { id: 'c12-preview', target: 11.7 },
          { id: 'c12-packet', target: 13.5 },
        ],
      },
      {
        id: 'mobile', title: 'Mobile, PWA & wrap-up',
        summary: 'The 390px phone layout, five-tab mobile navigation, installable offline PWA and where to go next.',
        route: '/tutorial', linkLabel: 'Open Tutorial page',
        card: 'full:mobile',
        shots: [
          { id: 'c13-app', target: 13.4 },
          { id: 'c13-offline', target: 8.5 },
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
