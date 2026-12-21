/**
 * Tutorial page data + pure helpers.
 *
 * Timings come from timeline.json, which scripts/tutorial/build-video.mjs writes from the
 * measured clip durations of the final MP4s. Keep UI-only copy (quick start, feature cards,
 * external links) here.
 */
import timelineJson from './timeline.json';

export type CutId = 'highlight' | 'full';

export interface TutorialChapter {
  id: string;
  title: string;
  /** Start time in seconds, matching the final MP4. */
  start: number;
  /** End time in seconds. */
  end: number;
  summary: string;
  /** In-app route the chapter demonstrates. */
  route: string;
  linkLabel: string;
}

export interface TutorialTranscriptLine {
  start: number;
  end: number;
  text: string;
}

export interface TutorialTranscriptSection {
  chapterId: string;
  title: string;
  start: number;
  lines: TutorialTranscriptLine[];
}

export interface TutorialCut {
  id: CutId;
  label: string;
  tagline: string;
  duration: number;
  durationLabel: string;
  video: string;
  video720: string;
  poster: string;
  captionsVtt: string;
  captionsSrt: string;
  chapters: TutorialChapter[];
  transcript: TutorialTranscriptSection[];
  files: Record<string, number>;
}

export interface TutorialTimeline {
  version: number;
  source: string;
  generatedAt: string;
  cuts: Record<CutId, TutorialCut>;
}

export const TIMELINE = timelineJson as unknown as TutorialTimeline;
export const CUT_IDS: readonly CutId[] = ['highlight', 'full'];
export const DEFAULT_CUT: CutId = 'highlight';
export const MEDIA_DIR = 'media/tutorial';

export function isCutId(value: unknown): value is CutId {
  return value === 'highlight' || value === 'full';
}

/** Accepts `full`, `highlight`, `tour` (alias), `complete` (alias) etc. Falls back safely. */
export function parseCutParam(raw: string | null | undefined, fallback: CutId = DEFAULT_CUT): CutId {
  const v = String(raw ?? '').trim().toLowerCase();
  if (v === 'full' || v === 'complete' || v === 'tutorial') return 'full';
  if (v === 'highlight' || v === 'tour' || v === 'feature') return 'highlight';
  return fallback;
}

export function getCut(id: CutId): TutorialCut {
  return TIMELINE.cuts[id];
}

/** m:ss floored, matching formatClock() in scripts/tutorial/timeline-lib.mjs. */
export function formatTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const total = Math.floor(safe + 1e-6);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function clampSeek(seconds: number, duration: number): number {
  if (!Number.isFinite(seconds) || seconds < 0) return 0;
  if (!Number.isFinite(duration) || duration <= 0) return seconds;
  return Math.min(seconds, Math.max(0, duration - 0.05));
}

/** Chapter containing `time` (start inclusive, end exclusive; last chapter wins at the very end). */
export function chapterAtTime(chapters: readonly TutorialChapter[], time: number): TutorialChapter | null {
  if (chapters.length === 0) return null;
  const t = Number.isFinite(time) ? Math.max(0, time) : 0;
  for (const ch of chapters) {
    if (t >= ch.start && t < ch.end) return ch;
  }
  if (t >= chapters[chapters.length - 1].start) return chapters[chapters.length - 1];
  return chapters[0];
}

export function chapterById(chapters: readonly TutorialChapter[], id: string | null | undefined): TutorialChapter | null {
  if (!id) return null;
  return chapters.find((c) => c.id === id) ?? null;
}

/** Stable `#/tutorial?cut=…&chapter=…` link (HashRouter path form). */
export function tutorialHref(cut: CutId = DEFAULT_CUT, chapterId?: string | null): string {
  const params = new URLSearchParams();
  params.set('cut', cut);
  if (chapterId) params.set('chapter', chapterId);
  return `/tutorial?${params.toString()}`;
}

export interface ResolvedTutorialQuery {
  cut: CutId;
  chapter: TutorialChapter | null;
  /** Chapter id that was requested but belongs to the other cut (switches cut). */
  switchedForChapter: boolean;
}

/**
 * Resolves `?cut=` and `?chapter=` search params. A chapter id that only exists in the other
 * cut switches to that cut so cross-cut chapter links still land on the right chapter.
 */
export function resolveTutorialQuery(
  cutParam: string | null | undefined,
  chapterParam: string | null | undefined,
  timeline: TutorialTimeline = TIMELINE,
): ResolvedTutorialQuery {
  const cut = parseCutParam(cutParam);
  const chapterId = chapterParam ? chapterParam.trim() : '';
  if (chapterId) {
    const here = chapterById(timeline.cuts[cut].chapters, chapterId);
    if (here) return { cut, chapter: here, switchedForChapter: false };
    const other: CutId = cut === 'full' ? 'highlight' : 'full';
    const there = chapterById(timeline.cuts[other].chapters, chapterId);
    if (there) return { cut: other, chapter: there, switchedForChapter: true };
  }
  return { cut, chapter: null, switchedForChapter: false };
}

/** Builds a base-relative public media URL (`base './'` on GitHub Pages subpaths). */
export function mediaUrl(name: string, base: string = (import.meta.env?.BASE_URL as string | undefined) ?? './'): string {
  const cleanBase = base && base.length > 0 ? base.replace(/\/+$/, '') + '/' : './';
  const cleanName = String(name).replace(/^\/+/, '');
  return `${cleanBase}${MEDIA_DIR}/${cleanName}`;
}

export function formatBytes(bytes: number | undefined | null): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export interface ExternalLink {
  label: string;
  href: string;
}

export const EXTERNAL_LINKS: { live: ExternalLink; github: ExternalLink; releases: ExternalLink; wiki: ExternalLink } = {
  live: { label: 'Live app', href: 'https://irulansb.github.io/siralim-atlas/' },
  github: { label: 'GitHub', href: 'https://github.com/IrulanSB/siralim-atlas' },
  releases: { label: 'Releases', href: 'https://github.com/IrulanSB/siralim-atlas/releases' },
  wiki: { label: 'Siralim Wiki', href: 'https://siralimultimate.wiki.gg/' },
};

export interface QuickStartStep {
  title: string;
  text: string;
  route?: string;
  linkLabel?: string;
}

/** 5-step offline quick start (plain text; works without watching the videos). */
export const QUICK_START_STEPS: readonly QuickStartStep[] = [
  {
    title: 'Start from a guide or a blank build',
    text: 'Open Atlas builds for 12 curated guides with 60 stage snapshots (Early to Endgame), or choose New build on the Builds page. Saved builds live in this browser only — no account, no tracking.',
    route: '/?tab=guides',
    linkLabel: 'Browse Atlas builds',
  },
  {
    title: 'Save or import a build',
    text: 'On a guide, Save stage copies that snapshot into Saved builds; Save & open Edit, Numbers or Playbook keeps your copy. Import accepts a share code, share link or .atlas.json file, and Export JSON / Share hand a build to another device.',
  },
  {
    title: 'Shape the party in Edit',
    text: 'Pick the specialization, then fill six slots with creature + fusion, Artifact, Spell Gems, Nether Stone and extra traits. Team & rules holds perks, Anointments, Relics, cards and guilds. Every change autosaves with Undo/Redo, Checks validates legality and the Advisor suggests next steps.',
  },
  {
    title: 'Test, optimize and compare',
    text: 'Numbers simulates modeled fights against scenarios and shows damage, survivability, coverage and a measured Advisor strip. Optimize searches better fusions, order, gems and gear. Compare lines up to three saved builds on smart benchmark scenarios.',
    route: '/compare',
    linkLabel: 'Open Compare',
  },
  {
    title: 'Upgrade, print and submit',
    text: 'Upgrade plan applies the next Atlas stage to a saved build as a checklist you can undo. Playbook turns it into a print-ready guide (Full or Compact), Codex and the Data ledger show every source and gap, and Submit sends a legal build for owner review — Shared builds start empty.',
    route: '/submit',
    linkLabel: 'Open Submit',
  },
];

export interface TutorialFeatureCard {
  id: string;
  title: string;
  text: string;
  route: string;
  linkLabel: string;
  /** Thumbnail under public/media/tutorial/ (generated by the capture/build scripts). */
  thumb: string;
}

export const FEATURE_CARDS: readonly TutorialFeatureCard[] = [
  {
    id: 'guides',
    title: 'Atlas builds',
    text: '12 curated guides, 60 stage snapshots, upgrade priorities, commentary, evidence and known model gaps.',
    route: '/?tab=guides',
    linkLabel: 'Atlas builds',
    thumb: 'shot-guides.jpg',
  },
  {
    id: 'workbench',
    title: 'Workbench & fusion',
    text: 'Every slot, fusion, artifact, spell gem, Nether Stone and rule — with picker facets, Advisor tips and autosave.',
    route: '/guides/hell-knight-infernal-vanguard/endgame',
    linkLabel: 'Save a stage to edit',
    thumb: 'shot-workbench.jpg',
  },
  {
    id: 'numbers',
    title: 'Numbers & Optimizer',
    text: 'Modeled damage, survivability and coverage across 708 scenarios, plus a dual-benchmark fusion optimizer.',
    route: '/guides/hell-knight-infernal-vanguard/endgame',
    linkLabel: 'Save & open Numbers',
    thumb: 'shot-numbers.jpg',
  },
  {
    id: 'compare',
    title: 'Compare builds',
    text: 'Up to three builds, auto-picked benchmark scenarios, an overview matrix, deltas, rationale and share links.',
    route: '/compare',
    linkLabel: 'Open Compare',
    thumb: 'shot-compare.jpg',
  },
  {
    id: 'playbook',
    title: 'Playbook',
    text: 'Full or Compact print-ready pages with acquisition route, shopping list, macros and check-off progress.',
    route: '/guides/hell-knight-infernal-vanguard/endgame',
    linkLabel: 'Save & open Playbook',
    thumb: 'shot-playbook.jpg',
  },
  {
    id: 'codex',
    title: 'Codex',
    text: '1,362 creatures, 1,780 traits, 747 spells, artifacts, relics, perks, cards and reference tables — searchable.',
    route: '/codex',
    linkLabel: 'Open Codex',
    thumb: 'shot-codex.jpg',
  },
  {
    id: 'data',
    title: 'Data ledger',
    text: '99.5% of indexed records list a source; scenarios show readiness and every known gap is named.',
    route: '/data',
    linkLabel: 'Open Data ledger',
    thumb: 'shot-data.jpg',
  },
  {
    id: 'submit',
    title: 'Submit & Shared',
    text: 'Preflight blocks, a JSON submission packet, public GitHub review and owner approval. Shared builds start empty.',
    route: '/submit',
    linkLabel: 'Open Submit',
    thumb: 'shot-submit.jpg',
  },
];

export interface DownloadItem {
  label: string;
  detail: string;
  file: string;
  download: boolean;
  external?: boolean;
}

/** Download list for a cut, with sizes from timeline.json when the build wrote them. */
export function downloadsForCut(cut: TutorialCut): DownloadItem[] {
  const size = (name: string) => formatBytes(cut.files[name]);
  const withSize = (base: string, name: string) => (size(name) ? `${base} · ${size(name)}` : base);
  return [
    { label: '1080p MP4', detail: withSize('1920×1080 · 30 fps · H.264 + AAC', cut.video), file: cut.video, download: true },
    { label: '720p MP4', detail: withSize('1280×720 · 30 fps · H.264 + AAC', cut.video720), file: cut.video720, download: true },
    { label: 'Captions (WebVTT)', detail: withSize('Soft track · English', cut.captionsVtt), file: cut.captionsVtt, download: true },
    { label: 'Captions (SRT)', detail: withSize('SubRip · English', cut.captionsSrt), file: cut.captionsSrt, download: true },
    { label: 'Poster frame', detail: withSize('1280×720 JPEG', cut.poster), file: cut.poster, download: true },
    { label: 'Transcript (Markdown)', detail: withSize('Timestamped captions', 'transcript.md'), file: 'transcript.md', download: false },
    { label: 'Preview GIF', detail: withSize('960px · README-friendly loop', 'preview.gif'), file: 'preview.gif', download: false },
  ];
}

/** Total chapters/stage counts quoted in copy (kept as constants for tests + UI). */
export const GUIDE_FACTS = {
  guides: 12,
  stages: 60,
  creatures: 1362,
  spells: 747,
  scenarios: 708,
} as const;
