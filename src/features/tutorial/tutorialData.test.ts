import { describe, expect, it } from 'vitest';
import metaJson from '../../../public/data/meta.json';
import guidesJson from '../../../public/data/atlasGuides.json';
import {
  CUT_IDS, CUT_SHORT_TAGLINES, DEFAULT_CUT, EXTERNAL_LINKS, GUIDE_FACTS, QUICK_START_STEPS, TIMELINE,
  chapterAtTime, chapterById, clampSeek, downloadsForCut, formatBytes, formatTime, getCut, isCutId, mediaUrl,
  parseCutParam, resolveTutorialQuery, transcriptLineCount, tutorialHref,
} from './tutorialData';

describe('tutorial helpers', () => {
  it('formats m:ss timestamps with flooring and clamping', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(59.99)).toBe('0:59');
    expect(formatTime(60)).toBe('1:00');
    expect(formatTime(270)).toBe('4:30');
    expect(formatTime(770)).toBe('12:50');
    expect(formatTime(-5)).toBe('0:00');
    expect(formatTime(Number.NaN)).toBe('0:00');
  });

  it('parses cut aliases safely', () => {
    expect(parseCutParam('full')).toBe('full');
    expect(parseCutParam('complete')).toBe('full');
    expect(parseCutParam('highlight')).toBe('highlight');
    expect(parseCutParam('tour')).toBe('highlight');
    expect(parseCutParam(null)).toBe(DEFAULT_CUT);
    expect(parseCutParam('nonsense', 'full')).toBe('full');
    expect(isCutId('full')).toBe(true);
    expect(isCutId('other')).toBe(false);
  });

  it('finds the chapter at a given time (start inclusive, end exclusive)', () => {
    const chapters = getCut('full').chapters;
    const first = chapters[0];
    const second = chapters[1];
    expect(chapterAtTime(chapters, 0)?.id).toBe(first.id);
    expect(chapterAtTime(chapters, first.end - 0.01)?.id).toBe(first.id);
    expect(chapterAtTime(chapters, first.end)?.id).toBe(second.id);
    expect(chapterAtTime(chapters, getCut('full').duration)?.id).toBe(chapters[chapters.length - 1].id);
    expect(chapterAtTime(chapters, -3)?.id).toBe(first.id);
    expect(chapterAtTime([], 10)).toBeNull();
  });

  it('looks up chapters by id and clamps seeks', () => {
    const chapters = getCut('highlight').chapters;
    expect(chapterById(chapters, 'workbench')?.title).toMatch(/Workbench/);
    expect(chapterById(chapters, 'missing')).toBeNull();
    expect(chapterById(chapters, null)).toBeNull();
    expect(clampSeek(-10, 270)).toBe(0);
    expect(clampSeek(500, 270)).toBeCloseTo(269.95, 5);
    expect(clampSeek(30, 270)).toBe(30);
    expect(clampSeek(12, Number.NaN)).toBe(12);
  });

  it('builds tutorial deep links', () => {
    expect(tutorialHref()).toBe('/tutorial?cut=highlight');
    expect(tutorialHref('full')).toBe('/tutorial?cut=full');
    expect(tutorialHref('full', 'compare')).toBe('/tutorial?cut=full&chapter=compare');
    expect(tutorialHref('highlight', 'workbench')).toBe('/tutorial?cut=highlight&chapter=workbench');
  });

  it('resolves ?cut and ?chapter, switching cuts when a chapter belongs to the other one', () => {
    const plain = resolveTutorialQuery(null, null);
    expect(plain.cut).toBe('highlight');
    expect(plain.chapter).toBeNull();

    const fullCh = resolveTutorialQuery('full', 'playbook');
    expect(fullCh.cut).toBe('full');
    expect(fullCh.chapter?.id).toBe('playbook');
    expect(fullCh.switchedForChapter).toBe(false);

    // `data` only exists in the Complete Tutorial; a highlight link lands on full instead of failing.
    const switched = resolveTutorialQuery('highlight', 'data');
    expect(switched.cut).toBe('full');
    expect(switched.chapter?.id).toBe('data');
    expect(switched.switchedForChapter).toBe(true);

    // `workbench` exists in both cuts, so the requested cut wins.
    expect(resolveTutorialQuery('full', 'workbench').cut).toBe('full');
    expect(resolveTutorialQuery('highlight', 'workbench').chapter?.id).toBe('workbench');

    const bad = resolveTutorialQuery('tour', 'nope');
    expect(bad.cut).toBe('highlight');
    expect(bad.chapter).toBeNull();
  });

  it('resolves media URLs safely against Vite base paths', () => {
    expect(mediaUrl('poster-full.jpg', './')).toBe('./media/tutorial/poster-full.jpg');
    expect(mediaUrl('poster-full.jpg', '/')).toBe('/media/tutorial/poster-full.jpg');
    expect(mediaUrl('/preview.gif', '/siralim-atlas/')).toBe('/siralim-atlas/media/tutorial/preview.gif');
    expect(mediaUrl('x.mp4', '')).toBe('./media/tutorial/x.mp4');
    // Default base in the Vite app resolves to a relative media path.
    expect(mediaUrl('poster-highlight.jpg')).toMatch(/(^\.\/|\/)media\/tutorial\/poster-highlight\.jpg$/);
  });

  it('formats byte sizes for download rows', () => {
    expect(formatBytes(0)).toBe('');
    expect(formatBytes(undefined)).toBe('');
    expect(formatBytes(900)).toBe('900 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('describes downloads per cut with stable asset names', () => {
    for (const id of CUT_IDS) {
      const cut = getCut(id);
      const items = downloadsForCut(cut);
      expect(items).toHaveLength(7);
      expect(items.map((d) => d.file)).toEqual([
        cut.video, cut.video720, cut.captionsVtt, cut.captionsSrt, cut.poster, 'transcript.md', 'preview.gif',
      ]);
    }
  });
});

describe('tutorial timeline data', () => {
  it('ships both cuts with the exact target durations and stable asset names', () => {
    expect(TIMELINE.cuts.highlight.label).toBe('Feature Tour');
    expect(TIMELINE.cuts.highlight.duration).toBe(270);
    expect(TIMELINE.cuts.highlight.durationLabel).toBe('4:30');
    expect(TIMELINE.cuts.full.label).toBe('Complete Tutorial');
    expect(TIMELINE.cuts.full.duration).toBe(770);
    expect(TIMELINE.cuts.full.durationLabel).toBe('12:50');

    for (const id of CUT_IDS) {
      const cut = getCut(id);
      const base = `tutorial-${id}`;
      expect(cut.video).toBe(`${base}-1080p.mp4`);
      expect(cut.video720).toBe(`${base}-720p.mp4`);
      expect(cut.captionsVtt).toBe(`${base}.en.vtt`);
      expect(cut.captionsSrt).toBe(`${base}.en.srt`);
      expect(cut.poster).toBe(`poster-${id}.jpg`);
    }
  });

  it('has contiguous, chronological chapters covering each cut exactly', () => {
    for (const id of CUT_IDS) {
      const cut = getCut(id);
      expect(cut.chapters.length).toBeGreaterThanOrEqual(6);
      expect(cut.chapters[0].start).toBe(0);
      const lastEnd = cut.chapters[cut.chapters.length - 1].end;
      expect(lastEnd).toBeLessThanOrEqual(cut.duration);
      // The animated outro card follows the final chapter (4–10s).
      expect(cut.duration - lastEnd).toBeGreaterThanOrEqual(4);
      expect(cut.duration - lastEnd).toBeLessThanOrEqual(10.01);
      const ids = new Set<string>();
      let prevEnd = 0;
      for (const ch of cut.chapters) {
        expect(ids.has(ch.id), `duplicate chapter ${ch.id}`).toBe(false);
        ids.add(ch.id);
        expect(ch.title.length).toBeGreaterThan(2);
        expect(ch.summary.length).toBeGreaterThan(10);
        expect(ch.start).toBeCloseTo(prevEnd, 3);
        expect(ch.end).toBeGreaterThan(ch.start);
        expect(ch.end).toBeLessThanOrEqual(cut.duration + 1e-6);
        expect(ch.start).toBeLessThan(cut.duration);
        prevEnd = ch.end;
      }
    }
  });

  it('links every chapter to a real, non-demo app route', () => {
    const validRoutes = [
      /^\/$/, /^\/\?tab=guides$/, /^\/compare$/, /^\/codex$/, /^\/data$/, /^\/submit$/, /^\/tutorial$/,
      /^\/guides\/[a-z0-9-]+(\/(early|mid|late|gate|endgame))?$/,
    ];
    for (const id of CUT_IDS) {
      for (const ch of getCut(id).chapters) {
        expect(ch.route.startsWith('/'), `${id}/${ch.id} route`).toBe(true);
        expect(ch.route, 'no demo build ids in chapter links').not.toMatch(/demo_|\/build\//);
        expect(validRoutes.some((r) => r.test(ch.route)), `${id}/${ch.id} -> ${ch.route}`).toBe(true);
        expect(ch.linkLabel.length).toBeGreaterThan(2);
      }
    }
  });

  it('keeps highlight chapter ids a subset aligned with full chapters', () => {
    const fullIds = new Set(getCut('full').chapters.map((c) => c.id));
    for (const ch of getCut('highlight').chapters) {
      expect(fullIds.has(ch.id), `highlight/${ch.id} missing from full`).toBe(true);
    }
    expect(getCut('highlight').chapters.map((c) => c.id)).toEqual(['start', 'builds', 'workbench', 'numbers', 'compare', 'playbook', 'submit']);
    expect(getCut('full').chapters.map((c) => c.id)).toEqual([
      'start', 'builds', 'guides', 'workbench', 'upgrade', 'numbers', 'optimize', 'compare', 'playbook', 'codex', 'data', 'submit', 'mobile',
    ]);
  });

  it('keeps generated transcript timestamps inside their chapter and cut', () => {
    for (const id of CUT_IDS) {
      const cut = getCut(id);
      for (const section of cut.transcript) {
        const ch = chapterById(cut.chapters, section.chapterId);
        expect(ch, `transcript section ${section.chapterId}`).toBeTruthy();
        if (!ch) continue;
        expect(section.start).toBeCloseTo(ch.start, 3);
        for (const line of section.lines) {
          expect(line.start).toBeGreaterThanOrEqual(ch.start - 0.001);
          expect(line.end).toBeLessThanOrEqual(ch.end + 0.05);
          expect(line.start).toBeLessThan(line.end);
          expect(line.text.trim().length).toBeGreaterThan(0);
        }
      }
    }
  });

  it('provides five short quick-start steps on stable routes and short cut taglines', () => {
    expect(QUICK_START_STEPS).toHaveLength(5);
    expect(QUICK_START_STEPS.map((s) => s.title)).toEqual([
      'Pick a guide', 'Save or import', 'Shape the party', 'Test and optimize', 'Upgrade and submit',
    ]);
    for (const step of QUICK_START_STEPS) {
      expect(step.title.length).toBeGreaterThan(5);
      expect(step.text.split(/\s+/).length).toBeLessThanOrEqual(10);
      expect(step.text.endsWith('.')).toBe(true);
      expect(step.route?.startsWith('/'), `${step.title} route`).toBe(true);
      expect((step.linkLabel ?? '').length).toBeGreaterThan(2);
    }
    expect(CUT_SHORT_TAGLINES).toEqual({ highlight: 'Quick tour', full: 'Full walkthrough' });
    expect(transcriptLineCount(getCut('highlight'))).toBe(81);
    expect(transcriptLineCount(getCut('full'))).toBe(223);
  });

  it('matches the published data counts quoted by the tutorial copy', () => {
    const meta = metaJson as { counts: Record<string, number> };
    const guides = guidesJson as { guides: { stages?: unknown[] }[] };
    const stages = guides.guides.reduce((n, g) => n + (g.stages?.length ?? 0), 0);
    expect(guides.guides).toHaveLength(GUIDE_FACTS.guides);
    expect(stages).toBe(GUIDE_FACTS.stages);
    expect(meta.counts.creatures).toBe(GUIDE_FACTS.creatures);
    expect(meta.counts.spells).toBe(GUIDE_FACTS.spells);
    expect(meta.counts.scenarios).toBe(GUIDE_FACTS.scenarios);
    expect(meta.counts.sharedBuilds).toBe(0);
    expect(meta.counts.atlasGuides).toBe(GUIDE_FACTS.guides);
  });

  it('exposes the expected external links', () => {
    expect(EXTERNAL_LINKS.live.href).toBe('https://irulansb.github.io/siralim-atlas/');
    expect(EXTERNAL_LINKS.github.href).toBe('https://github.com/IrulanSB/siralim-atlas');
    expect(EXTERNAL_LINKS.releases.href).toBe('https://github.com/IrulanSB/siralim-atlas/releases');
    expect(EXTERNAL_LINKS.wiki.href).toBe('https://siralimultimate.wiki.gg/');
  });
});
