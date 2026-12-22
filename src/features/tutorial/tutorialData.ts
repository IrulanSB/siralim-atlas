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

export const CUT_IDS: readonly CutId[] = ['highlight', 'full'];
export const DEFAULT_CUT: CutId = 'highlight';
export const MEDIA_DIR = 'media/tutorial';

/**
 * Timeline chapter routes are validated against live routes. Older timelines may still
 * contain retired routes (Atlas guides, legacy /data, legacy /submit); remap those links
 * safely so chapter links never point at a dead page.
 */
export function sanitizeTutorialRoute(route: string): string {
  const raw = String(route ?? '').trim() || '/';
  if (raw.startsWith('/guides')) return '/';
  if (raw === '/data' || raw.startsWith('/data?') || raw.startsWith('/data#')) return '/codex?tab=data';
  if (raw === '/submit' || raw.startsWith('/submit?')) return '/';
  if (raw.startsWith('/?')) {
    const query = new URLSearchParams(raw.slice(2));
    if (query.get('tab') === 'guides') return '/';
  }
  return raw;
}

function sanitizeChapter(chapter: TutorialChapter): TutorialChapter {
  const route = sanitizeTutorialRoute(chapter.route);
  if (route === chapter.route) return chapter;
  const linkLabel = route === '/codex?tab=data' ? 'Open Data & sources' : 'Open Builds';
  return { ...chapter, route, linkLabel };
}

function sanitizeTimeline(raw: TutorialTimeline): TutorialTimeline {
  const cuts = Object.fromEntries(
    CUT_IDS.map((id) => {
      const cut = raw.cuts[id];
      return [id, { ...cut, chapters: cut.chapters.map(sanitizeChapter) }];
    }),
  ) as Record<CutId, TutorialCut>;
  return { ...raw, cuts };
}

export const TIMELINE = sanitizeTimeline(timelineJson as unknown as TutorialTimeline);

/** Short two-word labels shown under each cut's title in the switcher. */
export const CUT_SHORT_TAGLINES: Readonly<Record<CutId, string>> = {
  highlight: 'Quick tour',
  full: 'Full walkthrough',
};

/** Count of caption/transcript lines in a cut (e.g. 64 for Feature Tour, 189 for Complete). */
export function transcriptLineCount(cut: TutorialCut): number {
  return cut.transcript.reduce((n, section) => n + section.lines.length, 0);
}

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

/** 5-step offline quick start around the current app (short labels + one-liner copy). */
export const QUICK_START_STEPS: readonly QuickStartStep[] = [
  {
    title: 'Pick or import a build',
    text: 'Start blank, import a build, or copy Shared.',
    route: '/',
    linkLabel: 'Open Builds',
  },
  {
    title: 'Pick a specialization',
    text: 'Choose a spec and buy perks in order.',
  },
  {
    title: 'Fill traits and fuse inline',
    text: 'Edit traits, fusions, gear, and gems inline.',
  },
  {
    title: 'Simulate and replay',
    text: 'Test a fight, replay turns, and compare.',
    route: '/compare',
    linkLabel: 'Open Compare',
  },
  {
    title: 'Playbook and submit',
    text: 'Print a Playbook or submit from a build row.',
    route: '/',
    linkLabel: 'Open Builds',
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

