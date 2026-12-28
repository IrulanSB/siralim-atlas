import { describe, expect, it } from 'vitest';
import {
  CHAPTERS, EXTERNAL_LINKS, QUICK_START_STEPS, SANITIZED_TIMELINE, STEP_TUTORIALS, TIMELINE, TUTORIAL_ROUTES,
  chapterAtTime, chapterById, clampSeek, downloadsForTimeline, formatBytes, formatTime, isAllowedTutorialRoute,
  mediaUrl, resolveTutorialQuery, sanitizeTutorialRoute, transcriptLineCount, tutorialHref,
} from './tutorialData';

describe('tutorial helpers and watch data', () => {
  it('formats times/bytes, resolves chapters/queries/media and remaps retired routes', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(59.99)).toBe('0:59');
    expect(formatTime(60)).toBe('1:00');
    expect(formatTime(95)).toBe('1:35');
    expect(formatTime(-5)).toBe('0:00');
    expect(formatTime(Number.NaN)).toBe('0:00');

    const chapters = CHAPTERS;
    const first = chapters[0];
    const second = chapters[1];
    expect(chapterAtTime(chapters, 0)?.id).toBe(first.id);
    expect(chapterAtTime(chapters, first.end - 0.01)?.id).toBe(first.id);
    expect(chapterAtTime(chapters, first.end)?.id).toBe(second.id);
    expect(chapterAtTime(chapters, TIMELINE.duration)?.id).toBe(chapters[chapters.length - 1].id);
    expect(chapterAtTime(chapters, -3)?.id).toBe(first.id);
    expect(chapterAtTime([], 10)).toBeNull();
    expect(chapterById(CHAPTERS, 'workbench')?.title).toBe('Workbench: Sheet, Categories & Spec');
    expect(chapterById(CHAPTERS, 'missing')).toBeNull();
    expect(chapterById(CHAPTERS, null)).toBeNull();
    expect(clampSeek(-10, 95)).toBe(0);
    expect(clampSeek(500, 95)).toBeCloseTo(94.95, 5);
    expect(clampSeek(30, 95)).toBe(30);
    expect(clampSeek(12, Number.NaN)).toBe(12);

    expect(tutorialHref()).toBe('/tutorial');
    expect(tutorialHref('workbench')).toBe('/tutorial?chapter=workbench');
    expect(resolveTutorialQuery(null)).toMatchObject({ chapter: null, requestedMissing: false });
    expect(resolveTutorialQuery('workbench')).toMatchObject({ chapter: { id: 'workbench' }, requestedMissing: false });
    expect(resolveTutorialQuery('nope')).toMatchObject({ chapter: null, requestedMissing: true });

    expect(mediaUrl('poster-walkthrough.jpg', './')).toBe('./media/tutorial/poster-walkthrough.jpg');
    expect(mediaUrl('poster-walkthrough.jpg', '/')).toBe('/media/tutorial/poster-walkthrough.jpg');
    expect(mediaUrl('/transcript.md', '/siralim-atlas/')).toBe('/siralim-atlas/media/tutorial/transcript.md');
    expect(mediaUrl('x.mp4', '')).toBe('./media/tutorial/x.mp4');
    expect(mediaUrl('poster-walkthrough.jpg')).toMatch(/(^\.\/|\/)media\/tutorial\/poster-walkthrough\.jpg$/);

    expect(formatBytes(0)).toBe('');
    expect(formatBytes(undefined)).toBe('');
    expect(formatBytes(900)).toBe('900 B');
    expect(formatBytes(2048)).toBe('2 KB');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 MB');

    expect(sanitizeTutorialRoute('/guides/hell-knight-infernal-vanguard/endgame')).toBe('/');
    expect(sanitizeTutorialRoute('/?tab=guides')).toBe('/');
    expect(sanitizeTutorialRoute('/data')).toBe('/codex?tab=data');
    expect(sanitizeTutorialRoute('/submit')).toBe('/');
    expect(sanitizeTutorialRoute('/codex')).toBe('/codex');
    expect(sanitizeTutorialRoute('/settings?section=sim')).toBe('/settings?section=sim');
  });

  it('ships one short walkthrough with contiguous chapters, real routes, transcript and downloads', () => {
    expect(TIMELINE).toMatchObject({
      id: 'walkthrough', label: 'Feature walkthrough', duration: 95, durationLabel: '1:35',
      video: 'tutorial-walkthrough-1080p.mp4', video720: 'tutorial-walkthrough-720p.mp4',
      captionsVtt: 'tutorial-walkthrough.en.vtt', captionsSrt: 'tutorial-walkthrough.en.srt',
      poster: 'poster-walkthrough.jpg',
    });
    expect(TIMELINE.duration).toBeGreaterThanOrEqual(60);
    expect(TIMELINE.duration).toBeLessThanOrEqual(100);
    expect(JSON.stringify(TIMELINE)).not.toMatch(/tutorial-(full|highlight)|poster-(full|highlight)|preview\.gif/);

    expect(CHAPTERS.map((c) => c.id)).toEqual([
      'home', 'workbench', 'numbers', 'replay', 'compare', 'optimize',
      'upgrade', 'playbook', 'codex', 'settings', 'shared', 'submit',
    ]);
    expect(CHAPTERS[0].start).toBe(0);
    const lastEnd = CHAPTERS[CHAPTERS.length - 1].end;
    expect(lastEnd).toBeLessThanOrEqual(TIMELINE.duration);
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

    expect(TUTORIAL_ROUTES).toEqual([
      '/', '/?tab=shared', '/compare', '/codex', '/codex?tab=data', '/settings', '/settings?section=sim', '/tutorial',
    ]);
    for (const ch of CHAPTERS) {
      expect(isAllowedTutorialRoute(ch.route), `${ch.id} -> ${ch.route}`).toBe(true);
      expect(ch.route).not.toMatch(/demo_|\/build\/|^\/guides|^\/data$|^\/submit$/);
      expect(ch.linkLabel.length).toBeGreaterThan(3);
    }

    expect(TIMELINE.transcript).toHaveLength(CHAPTERS.length);
    for (const section of TIMELINE.transcript) {
      const ch = chapterById(CHAPTERS, section.chapterId);
      expect(ch, `transcript ${section.chapterId}`).toBeTruthy();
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

    const items = downloadsForTimeline();
    expect(items).toHaveLength(6);
    expect(items.map((d) => d.file)).toEqual([
      TIMELINE.video, TIMELINE.video720, TIMELINE.captionsVtt, TIMELINE.captionsSrt, TIMELINE.poster, 'transcript.md',
    ]);
    expect(items.slice(0, 5).every((d) => d.download)).toBe(true);
  });
});

describe('visual tutorial content and links', () => {
  it('provides quick-start steps, step-by-step guides and refreshed copy without stale workflows', () => {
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
    for (const route of ['/compare', '/codex', '/settings']) expect(QUICK_START_STEPS.map((s) => s.route)).toContain(route);

    expect(STEP_TUTORIALS).toHaveLength(9);
    const guideIds = new Set<string>();
    for (const guide of STEP_TUTORIALS) {
      expect(guideIds.has(guide.id)).toBe(false);
      guideIds.add(guide.id);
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

    const quick = QUICK_START_STEPS.map((s) => `${s.title} ${s.text} ${s.alt}`).join('\n');
    const guides = STEP_TUTORIALS.map((g) => `${g.title} ${g.summary} ${g.imageAlt} ${g.steps.map((s) => s.text).join(' ')}`).join('\n');
    const all = `${quick}\n${guides}`;
    for (const needle of [/Sheet/, /Spec & Perks/, /Artifact/, /Acquisition/, /hover/i, /Target reached/i, /live-only/i, /phone/i, /Owner page/i, /shown to the reviewer/i, /4\.2\.3/]) {
      expect(all, `copy mentions ${needle}`).toMatch(needle);
    }
    expect(all).not.toMatch(/Setup tab|inline gear|Recommended picks|Q44|sheet-by-sheet|open a row for gear/i);
    expect(all).not.toMatch(/Team →|mode=team|Sheet · Team|Synergy matrix|\btheatre\b/i);
    expect(all).not.toMatch(/\b(releases|official|verified|unverified|patch notes)\b/i);
    expect(all).not.toMatch(/\/releases\b/);
    const walkthroughCopy = [
      ...SANITIZED_TIMELINE.chapters.map((c) => `${c.title} ${c.summary}`),
      ...SANITIZED_TIMELINE.transcript.map((s) => `${s.title} ${s.lines.map((l) => l.text).join(' ')}`),
    ].join('\n');
    expect(walkthroughCopy).toContain('Workbench: Sheet, Categories & Spec');
    expect(walkthroughCopy).toContain('Click a creature to update its Sheet categories below');
    expect(`${all}\n${walkthroughCopy}`).not.toMatch(/Team Gear|Team tab|Gear lives in Team|Party synergy|Synergy matrix|\btheatre\b|\bWorkbook\b|ADMIN_TOKEN|owner console|local owner console/i);
  });

  it('exposes the verified external links without releases', () => {
    expect(EXTERNAL_LINKS.live.href).toBe('https://irulansb.github.io/siralim-atlas/');
    expect(EXTERNAL_LINKS.github.href).toBe('https://github.com/IrulanSB/siralim-atlas');
    expect(EXTERNAL_LINKS.changelog).toEqual({
      label: 'Changelog', href: 'https://github.com/IrulanSB/siralim-atlas/blob/main/CHANGELOG.md',
    });
    expect(EXTERNAL_LINKS.wiki.href).toBe('https://siralimultimate.wiki.gg/');
    expect(EXTERNAL_LINKS).not.toHaveProperty('releases');
    expect(Object.values(EXTERNAL_LINKS).every((link) => !/\/releases\b/.test(link.href))).toBe(true);
  });
});
