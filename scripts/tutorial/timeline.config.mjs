/**
 * Single source of truth for the one short v4 tutorial walkthrough.
 *
 * - capture-tutorial.mjs records the intro/outro title cards and every shot listed here.
 * - build-video.mjs trims each shot/card to its target duration, concatenates, muxes music
 *   and writes src/features/tutorial/timeline.json.
 * - TutorialPage.tsx renders chapters/transcripts straight from timeline.json.
 *
 * There is exactly ONE cut: no full/highlight second video. Keep it short (60-100 s).
 */

export const FPS = 30;
export const WIDTH = 1920;
export const HEIGHT = 1080;

/** Raw recording lengths for title cards; the build trims them to `cardDurations`. */
export const CARD_RAW = { intro: 4.0, outro: 6.0 };

export const CARDS = {
  intro: {
    kind: 'intro',
    kicker: 'Siralim Atlas — Siralim Ultimate Build Planner',
    title: 'Build. Test. Share.',
    subtitle: 'A short walkthrough of the planner, simulator, optimizer, Codex and community tools.',
    chips: ['1,362 creatures', '747 spells', '1,003 scenarios', '43 specializations'],
  },
  outro: {
    kind: 'outro',
    kicker: 'Siralim Atlas — Fan-made planner',
    title: 'Plan. Test. Print. Play.',
    subtitle: 'No accounts. No tracking. Saved builds stay on this device.',
    links: ['irulansb.github.io/siralim-atlas', 'GitHub — IrulanSB/siralim-atlas', 'Tutorial: #/tutorial'],
    chips: ['Builds · Compare · Codex', '1,003 scenarios', '1,362 creatures · 747 spells', 'Offline-ready PWA'],
  },
};

/**
 * The walkthrough cut. `cardDurations` trims the intro and outro cards. Chapter bounds are
 * the cumulative sums of cards + shot targets; the final chapter ends at duration - outro.
 * Routes are real, build-free app routes validated by tutorialData.test.ts.
 */
export const CUTS = {
  walkthrough: {
    id: 'walkthrough',
    label: 'Feature walkthrough',
    tagline: 'A short tour of planning, simulation, and community tools',
    fileBase: 'tutorial-walkthrough',
    duration: 95,
    cardDurations: { intro: 2.2, outro: 3.6 },
    chapters: [
      {
        id: 'home',
        title: 'Home & command center',
        summary: 'The Builds home table, Shared and Import, and the Ctrl+K command center.',
        route: '/',
        linkLabel: 'Open Builds',
        card: 'intro',
        shots: [{ id: 'w-home', target: 7.0 }],
      },
      {
        id: 'workbench',
        title: 'Workbench: Sheet, Categories & Spec',
        summary: 'Sheet trait slots and Artifact picker, then the selected creature\'s categories below the roster: Spec & Perks, Artifact, Nether, Spell Gems, Slot Notes, Relics, Cards, Guilds, Build Notes and Acquisition.',
        route: '/',
        linkLabel: 'Open Builds',
        shots: [{ id: 'w-workbench', target: 13.4 }],
      },
      {
        id: 'numbers',
        title: 'Numbers & benchmark ladder',
        summary: 'Hero outcome tiles, damage and HP chart, run overrides and the suggested benchmark ladder.',
        route: '/',
        linkLabel: 'Open a build',
        shots: [{ id: 'w-numbers', target: 6.5 }],
      },
      {
        id: 'replay',
        title: 'Replay: outcome & annotated truth',
        summary: 'Event-by-event replay with a mode-aware CLEARED / FAILED / WIPED outcome banner, truthful turns, Defeated overlays and enemy turn markers.',
        route: '/',
        linkLabel: 'Open a build',
        shots: [{ id: 'w-replay', target: 5.8 }],
      },
      {
        id: 'compare',
        title: 'Compare builds',
        summary: 'Arena board across auto-picked scenarios, verdict banner, comparison details drawer and topbar Compare.',
        route: '/compare',
        linkLabel: 'Open Compare',
        shots: [{ id: 'w-compare', target: 5.7 }],
      },
      {
        id: 'optimize',
        title: 'Optimize: live stage',
        summary: 'Left config rail and live-only stage with real progress, top-bar Jobs, and before/after results.',
        route: '/',
        linkLabel: 'Open a build',
        shots: [{ id: 'w-optimize', target: 14.2 }],
      },
      {
        id: 'upgrade',
        title: 'Upgrade: target reached',
        summary: 'Saved, Shared or pasted targets with a grouped Before → After diff, presets and costs, then a Target reached panel with what changed.',
        route: '/',
        linkLabel: 'Open a build',
        shots: [{ id: 'w-upgrade', target: 9.9 }],
      },
      {
        id: 'playbook',
        title: 'Playbook',
        summary: 'Compact and Full print sheets with check-offs, export formats, and a compact mobile toolbar, pager and Options sheet.',
        route: '/',
        linkLabel: 'Open a build',
        shots: [{ id: 'w-playbook', target: 5.1 }],
      },
      {
        id: 'codex',
        title: 'Codex & Data trust',
        summary: 'Creature stat grid with passive trait hover preview, lean detail drawer, then the Data trust dashboard.',
        route: '/codex',
        linkLabel: 'Open Codex',
        shots: [{ id: 'w-codex', target: 8.4 }],
      },
      {
        id: 'settings',
        title: 'Settings hub',
        summary: 'A full-page Settings hub with Sim & replay defaults, storage and backup, shortcuts and updates.',
        route: '/settings',
        linkLabel: 'Open Settings',
        shots: [{ id: 'w-settings', target: 4.2 }],
      },
      {
        id: 'shared',
        title: 'Shared & voting',
        summary: 'Approved builds with reaction votes and the in-review submissions queue (sample fixture data).',
        route: '/?tab=shared',
        linkLabel: 'Open Shared',
        shots: [{ id: 'w-shared', target: 5.3 }],
      },
      {
        id: 'submit',
        title: 'Submit a build',
        summary: 'Describe, Preview and Submit with readiness checks, live simulated evidence and direct-to-review delivery.',
        route: '/',
        linkLabel: 'Open Builds',
        shots: [{ id: 'w-submit', target: 3.7 }],
      },
    ],
  },
};

export function round3(n) {
  return Math.round(n * 1000) / 1000;
}

/** Ordered list of every unique app shot and its target duration. */
export function allShots() {
  const map = new Map();
  for (const cut of Object.values(CUTS)) {
    for (const chapter of cut.chapters) {
      for (const shot of chapter.shots) {
        map.set(shot.id, { id: shot.id, target: shot.target, maxTarget: shot.target, chapter: chapter.id });
      }
    }
  }
  return map;
}

/** Ordered list of raw title-card clips to record (intro + outro only). */
export function allCards() {
  return [
    { key: 'intro', cardKey: 'intro', raw: CARD_RAW.intro },
    { key: 'outro', cardKey: 'outro', raw: CARD_RAW.outro },
  ];
}

/**
 * Computes the final timeline for the walkthrough cut from measured card raw durations.
 * The intro card opens the first chapter; the outro sits after the last chapter.
 */
export function computeTimeline(cardRawDurations = {}) {
  const cut = CUTS.walkthrough;
  const entries = [];
  const chapters = [];
  let t = 0;
  const push = (kind, entry) => {
    const start = round3(t);
    t += entry.duration;
    entries.push({ ...entry, kind, start, end: round3(t) });
  };

  const introRaw = cardRawDurations.intro ?? CARD_RAW.intro;
  if (cut.cardDurations.intro > introRaw + 0.01) {
    throw new Error(`intro card: duration ${cut.cardDurations.intro}s does not fit raw card (${introRaw.toFixed(2)}s)`);
  }

  for (const ch of cut.chapters) {
    const chapterStart = round3(t);
    if (ch.card === 'intro') {
      push('card', { key: 'intro', cardKey: 'intro', duration: cut.cardDurations.intro, chapterId: ch.id });
    }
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

  // The outro absorbs the remainder so the cut hits its exact target duration.
  const outro = round3(cut.duration - t);
  const outroRaw = cardRawDurations.outro ?? CARD_RAW.outro;
  if (outro < 2.5) throw new Error(`walkthrough: outro would be ${outro}s - shorten shots/cards.`);
  if (outro > outroRaw + 0.01) {
    throw new Error(`outro card: needs ${outro}s but raw card is ${outroRaw.toFixed(2)}s`);
  }
  push('card', { key: 'outro', cardKey: 'outro', duration: outro, chapterId: null });

  if (Math.abs(t - cut.duration) > 0.002) {
    throw new Error(`walkthrough: timeline is ${round3(t)}s, expected ${cut.duration}s (check shot targets + card durations)`);
  }
  return { entries, chapters, duration: round3(t) };
}
