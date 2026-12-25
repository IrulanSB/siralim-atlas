import { describe, expect, it } from 'vitest';
import {
  CHAPTERS, EXTERNAL_LINKS, QUICK_START_STEPS, SANITIZED_TIMELINE, STEP_TUTORIALS, TIMELINE, TUTORIAL_ROUTES,
  chapterAtTime, chapterById, clampSeek, downloadsForTimeline, formatBytes, formatTime, isAllowedTutorialRoute,
  mediaUrl, resolveTutorialQuery, sanitizeTutorialRoute, transcriptLineCount, tutorialHref,
} from './tutorialData';

describe('tutorial helpers', () => {
  it('formats m:ss timestamps with flooring and clamping', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(59.99)).toBe('0:59');
    expect(formatTime(60)).toBe('1:00');
    expect(formatTime(95)).toBe('1:35');
    expect(formatTime(-5)).toBe('0:00');
    expect(formatTime(Number.NaN)).toBe('0:00');
  });

  it('finds the chapter at a given time (start inclusive, end exclusive)', () => {
    const chapters = CHAPTERS;
    const first = chapters[0];
    const second = chapters[1];
    expect(chapterAtTime(chapters, 0)?.id).toBe(first.id);
    expect(chapterAtTime(chapters, first.end - 0.01)?.id).toBe(first.id);
    expect(chapterAtTime(chapters, first.end)?.id).toBe(second.id);
    expect(chapterAtTime(chapters, TIMELINE.duration)?.id).toBe(chapters[chapters.length - 1].id);
    expect(chapterAtTime(chapters, -3)?.id).toBe(first.id);
    expect(chapterAtTime([], 10)).toBeNull();
  });

  it('looks up chapters by id and clamps seeks', () => {
    expect(chapterById(CHAPTERS, 'workbench')?.title).toBe('Workbench: Sheet, Categories & Spec');
    expect(chapterById(CHAPTERS, 'missing')).toBeNull();
    expect(chapterById(CHAPTERS, null)).toBeNull();
    expect(clampSeek(-10, 95)).toBe(0);
    expect(clampSeek(500, 95)).toBeCloseTo(94.95, 5);
    expect(clampSeek(30, 95)).toBe(30);
    expect(clampSeek(12, Number.NaN)).toBe(12);
  });

  it('builds single-video chapter deep links', () => {
    expect(tutorialHref()).toBe('/tutorial');
    expect(tutorialHref('workbench')).toBe('/tutorial?chapter=workbench');
  });

  it('resolves ?chapter=, ignores legacy cut params and handles unknown ids safely', () => {
    const plain = resolveTutorialQuery(null);
    expect(plain.chapter).toBeNull();
    expect(plain.requestedMissing).toBe(false);

    const ch = resolveTutorialQuery('workbench');
    expect(ch.chapter?.id).toBe('workbench');
    expect(ch.requestedMissing).toBe(false);

    const missing = resolveTutorialQuery('nope');
    expect(missing.chapter).toBeNull();
    expect(missing.requestedMissing).toBe(true);
  });

  it('resolves media URLs safely against Vite base paths', () => {
    expect(mediaUrl('poster-walkthrough.jpg', './')).toBe('./media/tutorial/poster-walkthrough.jpg');
    expect(mediaUrl('poster-walkthrough.jpg', '/')).toBe('/media/tutorial/poster-walkthrough.jpg');
    expect(mediaUrl('/transcript.md', '/siralim-atlas/')).toBe('/siralim-atlas/media/tutorial/transcript.md');
    expect(mediaUrl('x.mp4', '')).toBe('./media/tutorial/x.mp4');
    expect(mediaUrl('poster-walkthrough.jpg')).toMatch(/(^\.\/|\/)media\/tutorial\/poster-walkthrough\.jpg$/);
  });

  it('formats byte sizes for download rows', () => {
    expect(formatBytes(0)).toBe('');
    expect(formatBytes(undefined)).toBe('');
    expect(formatBytes(900)).toBe('900 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');
  });

  it('remaps retired routes to live pages', () => {
    expect(sanitizeTutorialRoute('/guides/hell-knight-infernal-vanguard/endgame')).toBe('/');
    expect(sanitizeTutorialRoute('/?tab=guides')).toBe('/');
    expect(sanitizeTutorialRoute('/data')).toBe('/codex?tab=data');
    expect(sanitizeTutorialRoute('/submit')).toBe('/');
    expect(sanitizeTutorialRoute('/codex')).toBe('/codex');
    expect(sanitizeTutorialRoute('/settings?section=sim')).toBe('/settings?section=sim');
  });
});

describe('walkthrough timeline data', () => {
  it('ships exactly one short walkthrough with stable asset names', () => {
    expect(TIMELINE.id).toBe('walkthrough');
    expect(TIMELINE.label).toBe('Feature walkthrough');
    expect(TIMELINE.duration).toBe(95);
    expect(TIMELINE.durationLabel).toBe('1:35');
    expect(TIMELINE.duration).toBeGreaterThanOrEqual(60);
    expect(TIMELINE.duration).toBeLessThanOrEqual(100);
    expect(TIMELINE.video).toBe('tutorial-walkthrough-1080p.mp4');
    expect(TIMELINE.video720).toBe('tutorial-walkthrough-720p.mp4');
    expect(TIMELINE.captionsVtt).toBe('tutorial-walkthrough.en.vtt');
    expect(TIMELINE.captionsSrt).toBe('tutorial-walkthrough.en.srt');
    expect(TIMELINE.poster).toBe('poster-walkthrough.jpg');
    // No second cut, no stale two-cut asset names.
    const raw = JSON.stringify(TIMELINE);
    expect(raw).not.toMatch(/tutorial-(full|highlight)|poster-(full|highlight)|preview\.gif/);
  });

  it('has 12 contiguous, chronological chapters within the cut', () => {
    expect(CHAPTERS.map((c) => c.id)).toEqual([
      'home', 'workbench', 'numbers', 'replay', 'compare', 'optimize',
      'upgrade', 'playbook', 'codex', 'settings', 'shared', 'submit',
    ]);
    expect(CHAPTERS[0].start).toBe(0);
    const lastEnd = CHAPTERS[CHAPTERS.length - 1].end;
    expect(lastEnd).toBeLessThanOrEqual(TIMELINE.duration);
    // Branded outro card follows the last chapter (2.5-6 s).
    expect(TIMELINE.duration - lastEnd).toBeGreaterThanOrEqual(2.5);
    expect(TIMELINE.duration - lastEnd).toBeLessThanOrEqual(6.01);
    let prevEnd = 0;
    for (const ch of CHAPTERS) {
      expect(ch.title.length).toBeGreaterThan(3);
      expect(ch.summary.length).toBeGreaterThan(15);
      expect(ch.start).toBeCloseTo(prevEnd, 3);
      expect(ch.end).toBeGreaterThan(ch.start);
      expect(ch.end).toBeLessThanOrEqual(TIMELINE.duration + 1e-6);
      prevEnd = ch.end;
    }
  });

  it('links every chapter to a real, build-free route', () => {
    expect(TUTORIAL_ROUTES).toEqual([
      '/', '/?tab=shared', '/compare', '/codex', '/codex?tab=data', '/settings', '/settings?section=sim', '/tutorial',
    ]);
    for (const ch of CHAPTERS) {
      expect(isAllowedTutorialRoute(ch.route), `${ch.id} -> ${ch.route}`).toBe(true);
      expect(ch.route).not.toMatch(/demo_|\/build\/|^\/guides|^\/data$|^\/submit$/);
      expect(ch.linkLabel.length).toBeGreaterThan(3);
    }
  });

  it('keeps transcript timestamps inside their chapter and cut', () => {
    expect(TIMELINE.transcript).toHaveLength(CHAPTERS.length);
    for (const section of TIMELINE.transcript) {
      const ch = chapterById(CHAPTERS, section.chapterId);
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
    expect(transcriptLineCount()).toBeGreaterThanOrEqual(24);
    expect(transcriptLineCount(SANITIZED_TIMELINE)).toBe(transcriptLineCount());
  });

  it('describes walkthrough downloads with stable asset names', () => {
    const items = downloadsForTimeline();
    expect(items).toHaveLength(6);
    expect(items.map((d) => d.file)).toEqual([
      TIMELINE.video, TIMELINE.video720, TIMELINE.captionsVtt, TIMELINE.captionsSrt, TIMELINE.poster, 'transcript.md',
    ]);
    expect(items.slice(0, 5).every((d) => d.download)).toBe(true);
  });
});

describe('visual tutorial content', () => {
  it('provides 8 visual quick-start steps, each on a real route with a screenshot', () => {
    expect(QUICK_START_STEPS).toHaveLength(8);
    const ids = new Set<string>();
    for (const step of QUICK_START_STEPS) {
      expect(ids.has(step.id)).toBe(false);
      ids.add(step.id);
      expect(step.title.length).toBeGreaterThan(5);
      expect(step.text.split(/\s+/).length).toBeLessThanOrEqual(16);
      expect(step.text.endsWith('.')).toBe(true);
      expect(isAllowedTutorialRoute(step.route), `${step.id} -> ${step.route}`).toBe(true);
      expect(step.linkLabel.length).toBeGreaterThan(3);
      expect(step.image).toMatch(/^step-[a-z0-9-]+\.jpg$/);
      expect(step.alt.length).toBeGreaterThan(8);
    }
    expect(QUICK_START_STEPS.map((s) => s.route)).toContain('/compare');
    expect(QUICK_START_STEPS.map((s) => s.route)).toContain('/codex');
    expect(QUICK_START_STEPS.map((s) => s.route)).toContain('/settings');
  });

  it('provides visual step-by-step tutorials with concise steps and working route links', () => {
    expect(STEP_TUTORIALS).toHaveLength(9);
    const ids = new Set<string>();
    for (const guide of STEP_TUTORIALS) {
      expect(ids.has(guide.id)).toBe(false);
      ids.add(guide.id);
      expect(guide.title.length).toBeGreaterThan(8);
      expect(guide.summary.length).toBeGreaterThan(12);
      expect(guide.image).toMatch(/^step-[a-z0-9-]+\.jpg$/);
      expect(guide.imageAlt.length).toBeGreaterThan(8);
      expect(guide.steps.length).toBeGreaterThanOrEqual(3);
      expect(guide.links.length).toBeGreaterThanOrEqual(1);
      for (const link of guide.links) {
        expect(isAllowedTutorialRoute(link.route), `${guide.id} link -> ${link.route}`).toBe(true);
        expect(link.label.length).toBeGreaterThan(3);
      }
      for (const step of guide.steps) {
        expect(step.text.length).toBeGreaterThan(20);
        if (step.route) expect(isAllowedTutorialRoute(step.route)).toBe(true);
      }
    }
    const linkedRoutes = new Set(STEP_TUTORIALS.flatMap((g) => g.links.map((l) => l.route)));
    for (const route of ['/', '/compare', '/codex', '/codex?tab=data', '/settings', '/settings?section=sim', '/?tab=shared']) {
      expect(linkedRoutes.has(route), `guides link ${route}`).toBe(true);
    }
  });

  it('describes the refreshed feedback-update UI without stale workflows', () => {
    const quick = QUICK_START_STEPS.map((s) => `${s.title} ${s.text} ${s.alt}`).join('\n');
    const guides = STEP_TUTORIALS.map((g) => `${g.title} ${g.summary} ${g.imageAlt} ${g.steps.map((s) => s.text).join(' ')}`).join('\n');
    const all = `${quick}\n${guides}`;
    // New UI vocabulary is covered across the cards and guides.
    for (const needle of [/Sheet/, /Spec & Perks/, /Artifact/, /Acquisition/, /hover/i, /Target reached/i, /live-only/i, /phone/i, /Owner page/i, /shown to the reviewer/i, /4\.2\.3/]) {
      expect(all, `copy mentions ${needle}`).toMatch(needle);
    }
    // Retired v4.0.0 workflows/pages are gone from the copy.
    expect(all).not.toMatch(/Setup tab|inline gear|Recommended picks|Q44|sheet-by-sheet|open a row for gear/i);
    // Retired v4.2.1 Team tab / theatre copy is gone from the current copy.
    expect(all).not.toMatch(/Team →|mode=team|Sheet · Team|Synergy matrix|\btheatre\b/i);
    expect(all).not.toMatch(/\b(releases|official|verified|unverified|patch notes)\b/i);
    expect(all).not.toMatch(/\/releases\b/);
    // Walkthrough chapter/transcript copy is also updated and leaks no internal ops.
    const walkthroughCopy = [
      ...SANITIZED_TIMELINE.chapters.map((c) => `${c.title} ${c.summary}`),
      ...SANITIZED_TIMELINE.transcript.map((s) => `${s.title} ${s.lines.map((l) => l.text).join(' ')}`),
    ].join('\n');
    expect(walkthroughCopy).toContain('Workbench: Sheet, Categories & Spec');
    expect(walkthroughCopy).toContain('Click a creature to update its Sheet categories below');
    expect(`${all}\n${walkthroughCopy}`).not.toMatch(/Team Gear|Team tab|Gear lives in Team|Party synergy|Synergy matrix|\btheatre\b|\bWorkbook\b|ADMIN_TOKEN|owner console|local owner console/i);
  });

  it('exposes the expected external links', () => {
    expect(EXTERNAL_LINKS.live.href).toBe('https://irulansb.github.io/siralim-atlas/');
    expect(EXTERNAL_LINKS.github.href).toBe('https://github.com/IrulanSB/siralim-atlas');
    expect(EXTERNAL_LINKS.changelog).toEqual({
      label: 'Changelog',
      href: 'https://github.com/IrulanSB/siralim-atlas/blob/main/CHANGELOG.md',
    });
    expect(EXTERNAL_LINKS.wiki.href).toBe('https://siralimultimate.wiki.gg/');
    expect(EXTERNAL_LINKS).not.toHaveProperty('releases');
    expect(Object.values(EXTERNAL_LINKS).every((link) => !/\/releases\b/.test(link.href))).toBe(true);
  });
});
