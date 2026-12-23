/**
 * Capture kit for tutorial videos: frame-accurate screencast recording of scripted Playwright
 * scenes, with marks + caption timings stored next to the JPEG frames for build-video.mjs.
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { installTutorialOverlay, installMiniCursor, cardHtml, mobileStageHtml } from './overlay.mjs';
import { installEmptyBackend } from './fixtures.mjs';
import { seedBuilds, STORE_KEY } from './seed.mjs';

export { installTutorialOverlay, installMiniCursor, cardHtml, mobileStageHtml };

export const WORK_DIR = process.env.TUTORIAL_WORK || 'C:/Windows/Temp/opencode/video-prod/tutorial-v4';
export const RAW_DIR = path.join(WORK_DIR, process.env.TUTORIAL_DRY === '1' ? 'raw-dry' : 'raw');
export const MANIFEST_PATH = path.join(WORK_DIR, process.env.TUTORIAL_DRY === '1' ? 'manifest-dry.json' : 'manifest.json');
export const TAIL_HOLD = Number(process.env.TUTORIAL_TAIL_HOLD || 3.0);
export const VIEW = { width: 1920, height: 1080 };

export function loadManifest() {
  try {
    return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
  } catch {
    return { shots: {}, cards: {} };
  }
}

export function saveManifest(manifest) {
  fs.mkdirSync(WORK_DIR, { recursive: true });
  fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
}

/** Dry-rehearsal mode: scales sleeps and skips frame I/O to validate selectors fast. */
export const DRY = process.env.TUTORIAL_DRY === '1';

export function sleep(ms) {
  const scaled = DRY ? Math.max(6, Math.min(160, ms * 0.03)) : ms;
  return new Promise((r) => setTimeout(r, scaled));
}

export async function waitFor(predicate, timeoutMs = 12000, interval = 40, label = 'condition') {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await predicate()) return true;
    await sleep(interval);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

export async function launchBrowser() {
  return chromium.launch({ args: ['--force-color-profile=srgb', '--disable-lcd-text'] });
}

export async function newAppPage(browser) {
  const context = await browser.newContext({
    viewport: VIEW,
    deviceScaleFactor: 1,
    colorScheme: 'dark',
    reducedMotion: 'no-preference',
    locale: 'en-US',
    permissions: ['clipboard-read', 'clipboard-write'],
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  // Deterministic + honest: live backend reads return empty unless a scene installs fixtures.
  await installEmptyBackend(page);
  // The Submit chapter opens the GitHub issue form in a new tab; close extra tabs so the
  // recording page keeps focus and nothing lingers after a scene.
  context.on('page', (extra) => {
    if (extra !== page) extra.close().catch(() => {});
  });
  page.on('pageerror', (e) => console.warn('[pageerror]', e.message));
  return { context, page };
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

/** Records one app shot. `run(ctx)` performs the scene. */
export async function recordShot(page, id, opts, run) {
  const { topic = 'Tutorial', baseUrl, maxTarget, seeds = seedBuilds() } = opts;
  const dir = path.join(RAW_DIR, id);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'frames'), { recursive: true });

  const frames = [];
  let firstTs = null;
  let recording = true;

  let lastFrameAt = Date.now();
  const onFrame = (f) => {
    if (!recording) return;
    if (firstTs == null) firstTs = f.timestamp;
    frames.push({ data: f.data, ts: f.timestamp });
    lastFrameAt = Date.now();
  };

  await page.evaluate(installTutorialOverlay);
  await page.evaluate((t) => {
    window.__tutOverlay.topic(t);
    window.__tutOverlay.clearCaption();
    window.__tutOverlay.clearCallout();
    window.__tutOverlay.showCursor(false);
    window.__tutOverlay.lift(false);
    window.__tutOverlay.chipRight(440);
  }, topic);

  if (DRY) {
    await sleep(10);
    frames.push({ data: null, ts: Date.now() });
  } else {
    await page.screencast.start({ size: VIEW, quality: 88, onFrame });
    await waitFor(() => frames.length >= 1, 8000, 25, `first frame for ${id}`);
  }
  const firstFrameTs = frames[0].ts;
  const nowMs = () => Date.now();
  const rel = (ms) => Math.max(0, (ms - firstFrameTs) / 1000);

  let inMs = null;
  let actionEndMs = null;
  let capStartMs = null;
  let capText = '';
  const captions = [];

  const closeCaption = (atMs) => {
    if (capStartMs != null && capText) {
      const c = { start: rel(capStartMs), end: rel(atMs) };
      if (c.end - c.start > 0.05) captions.push({ ...c, text: capText });
    }
    capStartMs = null;
    capText = '';
  };

  const overlay = (fn, ...args) => page.evaluate(fn, ...args);
  const ctx = {
    id,
    page,
    baseUrl,
    topic: async (text) => { await overlay((t) => window.__tutOverlay.topic(t), text); },
    now: () => rel(nowMs()),
    markIn() {
      if (inMs == null) inMs = nowMs();
    },
    async caption(html, plain) {
      const t = nowMs();
      closeCaption(t);
      const text = plain ?? String(html).replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
      capStartMs = t;
      capText = text;
      await overlay((h) => window.__tutOverlay.caption(h), html);
    },
    async clearCaption() {
      closeCaption(nowMs());
      await overlay(() => window.__tutOverlay.clearCaption());
    },
    async callout(target, text) {
      if (typeof target === 'string') {
        try {
          const loc = page.locator(target).filter({ visible: true }).first();
          const box = await loc.boundingBox({ timeout: 1500 });
          if (box && box.width > 0) {
            return page.evaluate(([rect, label]) => window.__tutOverlay.callout(rect, label), [box, text]);
          }
        } catch { /* fall through to overlay-side resolution */ }
      }
      return page.evaluate(([t, label]) => {
        const sel = t && typeof t === 'object' && 'selector' in t ? t.selector : t;
        return window.__tutOverlay.callout(sel, label);
      }, [target, text]);
    },
    async calloutText(text, label) {
      const clean = String(text).replace(/\s+/g, ' ').trim();
      return page.evaluate(([needle, lab]) => window.__tutOverlay.calloutText(needle, lab), [clean, label]);
    },
    async clearCallout() {
      await overlay(() => window.__tutOverlay.clearCallout());
    },
    async scrollToText(text, block = 'center', ms = 750) {
      const clean = String(text).replace(/\s+/g, ' ').trim();
      await page.evaluate(([needle, b, dry]) => {
        const els = [...document.querySelectorAll('h1,h2,h3,h4,p,strong,span,div,section,article,button,a,label,li,summary')]
          .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && (el.textContent || '').replace(/\s+/g, ' ').includes(needle); });
        if (!els.length) return;
        let best = null; let bestArea = Infinity;
        for (const el of els) { const r = el.getBoundingClientRect(); const area = r.width * r.height; if (area < bestArea) { bestArea = area; best = el; } }
        best.scrollIntoView({ behavior: dry ? 'instant' : 'smooth', block: b });
      }, [clean, block, DRY]);
      await sleep(ms);
    },
    async calloutFor(target, text, seconds) {
      await ctx.callout(target, text);
      await sleep(seconds * 1000);
      await ctx.clearCallout();
    },
    async showCursor(show) {
      await overlay((s) => window.__tutOverlay.showCursor(s), show);
    },
    /** Moves baked captions up and lightens the bottom gradient so a bottom-fixed strip stays visible. */
    async lift(on) {
      await overlay((v) => window.__tutOverlay.lift(v), on);
    },
    /** Shifts the topic chip left of a right-side drawer (e.g. Settings). */
    async chipRight(px = 440) {
      await overlay((v) => window.__tutOverlay.chipRight(v), px);
    },
    /** Moves to an element's visual center and optionally clicks it. */
    async point(selector, opts = {}) {
      const loc = typeof selector === 'string' ? page.locator(selector).filter({ visible: true }).first() : selector;
      await loc.waitFor({ state: 'visible', timeout: 8000 });
      // Bring the target into the viewport first (like a user scrolling to it) so mouse coordinates
      // always land inside the recorded 1920×1080 frame, including sticky rails and long forms.
      await loc.scrollIntoViewIfNeeded({ timeout: 1800 }).catch(() => {});
      const box = await loc.boundingBox();
      if (!box) throw new Error(`no box for ${selector}`);
      const x = box.x + box.width * (opts.rx ?? 0.5);
      const y = box.y + box.height * (opts.ry ?? 0.5);
      await page.mouse.move(x, y, { steps: opts.steps ?? 14 });
      await sleep(opts.pauseMs ?? 140);
      if (opts.click) {
        await page.mouse.down();
        await sleep(55);
        await page.mouse.up();
        await sleep(opts.after ?? 320);
      }
      return { x, y, box };
    },
    async click(selector, opts = {}) {
      return ctx.point(selector, { ...opts, click: true });
    },
    async wait(sec) {
      await sleep(Math.max(0, sec * 1000));
    },
    /** Wait until the recording clock reaches `absSec` (no-op if already past). */
    async until(absSec) {
      const remain = absSec - rel(nowMs());
      if (remain > 0.01) await sleep(remain * 1000);
    },
    /** Reloads the app with the seeded demo builds at `route` (fresh deterministic state). */
    async reset(route = '/', waitMs = 450, seedData = seeds) {
      await page.evaluate(([key, data, r]) => {
        // Clear every app-namespaced preference so shots never inherit state from a previous scene.
        for (const store of [window.localStorage, window.sessionStorage]) {
          const kill = [];
          for (let i = 0; i < store.length; i += 1) {
            const k = store.key(i);
            if (k && (k.startsWith('siralim-atlas.') || k.startsWith('siralim.atlas.') || k.startsWith('atlas.'))) kill.push(k);
          }
          kill.forEach((k) => store.removeItem(k));
        }
        window.localStorage.setItem(key, JSON.stringify(data));
        window.location.hash = '#' + r;
        window.location.reload();
      }, [STORE_KEY, seedData, route]);
      await page.waitForFunction(() => {
        const root = document.querySelector('#root');
        return !!root && root.children.length > 0;
      }, null, { timeout: 15000 });
      await page.waitForTimeout(waitMs);
      await page.evaluate(installTutorialOverlay);
      await page.evaluate((t) => {
        window.__tutOverlay.topic(t);
        window.__tutOverlay.clearCaption();
        window.__tutOverlay.clearCallout();
        window.__tutOverlay.showCursor(false);
      }, topic);
    },
    async goto(route, waitSel, extraMs = 250) {
      await page.evaluate((h) => { window.location.hash = '#' + h; }, route);
      if (waitSel) await page.waitForSelector(waitSel, { state: 'visible', timeout: 10000 });
      await page.waitForTimeout(extraMs);
    },
    async scrollTo(y, ms = 750) {
      await page.evaluate(([top, dry]) => window.scrollTo({ top, behavior: dry ? 'instant' : 'smooth' }), [y, DRY]);
      await sleep(ms);
    },
    async scrollToSel(selector, block = 'start', ms = 750) {
      try {
        const loc = page.locator(selector).filter({ visible: true }).first();
        await loc.evaluate((el, [b, dry]) => el.scrollIntoView({ behavior: dry ? 'instant' : 'smooth', block: b }), [block, DRY], { timeout: 2500 });
      } catch {
        // best-effort scroll; scenes tolerate a non-scrolling selector
      }
      await sleep(ms);
    },
    async top(ms = 600) {
      await ctx.scrollTo(0, ms);
    },
    async scrollBy(dy, ms = 700) {
      await page.evaluate(([d, dry]) => window.scrollBy({ top: d, behavior: dry ? 'instant' : 'smooth' }), [dy, DRY]);
      await sleep(ms);
    },
    async typeInto(selector, text, opts = {}) {
      const loc = page.locator(selector).filter({ visible: true }).first();
      await loc.waitFor({ state: 'visible', timeout: 8000 });
      await loc.click();
      await page.waitForTimeout(180);
      if (opts.clear) {
        await page.keyboard.press('Control+A');
        await page.waitForTimeout(80);
      }
      await loc.pressSequentially(text, { delay: opts.delay ?? 28 });
      await page.waitForTimeout(DRY ? 200 : (opts.after ?? 200));
      const got = await loc.inputValue().catch(() => '');
      if (got !== text) {
        // Controlled inputs can drop keys while a heavy list re-renders; make sure the value is exact.
        await loc.fill(text);
        await page.waitForTimeout(200);
      }
    },
  };

  if (process.env.TUTORIAL_TRACE === '1') {
    for (const key of Object.keys(ctx)) {
      if (typeof ctx[key] !== 'function') continue;
      const fn = ctx[key];
      ctx[key] = async (...args) => {
        const label = typeof args[0] === 'string' ? args[0].slice(0, 60) : '';
        const t0 = Date.now();
        fs.appendFileSync(path.join(WORK_DIR, 'trace.log'), `${Date.now() % 100000} [trace ${id}] -> ${key} ${label}\n`);
        try {
          const res = await fn(...args);
          fs.appendFileSync(path.join(WORK_DIR, 'trace.log'), `${Date.now() % 100000} [trace ${id}] <- ${key} ${label} (${Date.now() - t0}ms)\n`);
          return res;
        } catch (e) {
          fs.appendFileSync(path.join(WORK_DIR, 'trace.log'), `${Date.now() % 100000} [trace ${id}] x ${key} ${label}: ${String(e.message).slice(0, 120)}\n`);
          throw e;
        }
      };
    }
  }
  const watchdog = DRY ? null : setInterval(() => {
    if (Date.now() - lastFrameAt > Number(process.env.TUTORIAL_WATCHDOG_MS || 100000)) {
      console.error(`[watchdog] shot ${id}: no frames for 100s — page likely frozen; exiting so the batch can resume.`);
      process.exit(2);
    }
  }, 3000);
  watchdog?.unref?.();
  let error = null;
  try {
    await run(ctx);
  } catch (e) {
    error = e;
    console.error(`[shot ${id}] FAILED:`, e.message);
    if (DRY) {
      try { await page.screenshot({ path: path.join(WORK_DIR, `dry-fail-${id}.png`) }); } catch { /* ignore */ }
    }
  }
  actionEndMs = nowMs();
  closeCaption(actionEndMs);
  if (inMs == null) inMs = firstFrameTs;

  const actionLen = (actionEndMs - inMs) / 1000;
  const holdTotal = Math.max(actionLen, maxTarget) + (error ? 0.4 : TAIL_HOLD);
  const remain = holdTotal - (nowMs() - inMs) / 1000;
  if (remain > 0) await sleep(remain * 1000);
  const stopMs = nowMs();
  recording = false;
  if (watchdog) clearInterval(watchdog);
  if (!DRY) {
    await page.screencast.stop();
    await sleep(90);
  }

  const frameList = [];
  if (!DRY) {
    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      const file = `f${String(i).padStart(5, '0')}.jpg`;
      fs.writeFileSync(path.join(dir, 'frames', file), f.data);
      frameList.push({ file, t: Math.round((f.ts - firstFrameTs) * 10) / 10 });
    }
  }
  const meta = {
    id,
    topic,
    in: round3((inMs - firstFrameTs) / 1000),
    actionEnd: round3((actionEndMs - firstFrameTs) / 1000),
    stop: round3((stopMs - firstFrameTs) / 1000),
    duration: round3((stopMs - firstFrameTs) / 1000),
    maxTarget,
    actionLength: round3(actionLen),
    overrun: round3(Math.max(0, actionLen - maxTarget)),
    firstTs: Math.round(firstFrameTs),
    frames: frameList,
    captions: captions.map((c) => ({ start: round3(c.start), end: round3(c.end), text: c.text })),
    error: error ? String(error.message || error) : null,
  };
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2), 'utf8');
  return meta;
}

/** Records an animated title card. Returns meta (frames stored on disk). */
export async function recordCard(page, key, card, rawSeconds) {
  const safe = key.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  const dir = path.join(RAW_DIR, 'cards', safe);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'frames'), { recursive: true });

  await page.setContent(cardHtml(card, card.kind || 'chapter'), { waitUntil: 'load' });

  const frames = [];
  let firstTs = null;
  let recording = true;
  const onFrame = (f) => {
    if (!recording) return;
    if (firstTs == null) firstTs = f.timestamp;
    frames.push({ data: f.data, ts: f.timestamp });
  };
  if (DRY) return { key, cardKey: card.kind || 'chapter', dir, duration: rawSeconds, frames: [] };
  await page.screencast.start({ size: VIEW, quality: 90, onFrame });
  const startWall = Date.now();
  await waitFor(() => frames.length >= 1, 8000, 25, `first frame for card ${key}`);
  while ((Date.now() - startWall) / 1000 < rawSeconds) {
    await sleep(30);
  }
  recording = false;
  await page.screencast.stop();
  await sleep(90);
  const endWall = Date.now();
  const frameList = [];
  for (let i = 0; i < frames.length; i++) {
    const file = `f${String(i).padStart(5, '0')}.jpg`;
    fs.writeFileSync(path.join(dir, 'frames', file), frames[i].data);
    frameList.push({ file, t: Math.round((frames[i].ts - firstTs) * 10) / 10 });
  }
  return {
    key,
    cardKey: card.kind || 'chapter',
    dir,
    firstTs: Math.round(firstTs),
    duration: round3(Math.max(rawSeconds, (endWall - firstTs) / 1000)),
    frames: frameList,
  };
}

/** Opens the mobile-stage showcase in the current page and returns the iframe Frame handle. */
export async function openMobileStage(page, baseUrl, { route = '/', kicker, title, sub, bullets = [], badges = [] }) {
  const url = `${baseUrl}#${route}`;
  await page.evaluate(([html, copy]) => {
    const root = document.querySelector('#root');
    if (root) root.style.display = 'none';
    let hideStyle = document.getElementById('ov-hide-top-cursor');
    if (!hideStyle) {
      hideStyle = document.createElement('style');
      hideStyle.id = 'ov-hide-top-cursor';
      hideStyle.textContent = '#tut-ov .ov-cursor{display:none}';
      document.documentElement.appendChild(hideStyle);
    }
    document.getElementById('ov-stage')?.remove();
    document.body.insertAdjacentHTML('beforeend', html);
    document.getElementById('st-kicker').textContent = copy.kicker;
    document.getElementById('st-title').innerHTML = copy.title;
    document.getElementById('st-sub').textContent = copy.sub;
    document.getElementById('st-list').innerHTML = copy.bullets.map((b) => `<li><div>${b[0]}<span>${b[1] || ''}</span></div></li>`).join('');
    document.getElementById('st-badges').innerHTML = copy.badges.map((b) => `<span class="st-badge">${b}</span>`).join('');
  }, [mobileStageHtml(url), { kicker, title, sub, bullets, badges }]);
  const frame = await waitForFrame(page, (f) => f.url().startsWith(baseUrl) || f.url().includes('#'), 15000);
  await frame.waitForFunction(() => {
    const root = document.querySelector('#root');
    return !!root && root.children.length > 0;
  }, null, { timeout: 15000 });
  await frame.waitForTimeout(500);
  await frame.evaluate(installMiniCursor);
  return frame;
}

export async function waitForFrame(page, predicate, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    for (const f of page.frames()) {
      if (f === page.mainFrame()) continue;
      if (predicate(f)) return f;
    }
    await sleep(80);
  }
  throw new Error('Timed out waiting for mobile iframe');
}

export async function closeMobileStage(page) {
  await page.evaluate(() => {
    document.getElementById('ov-hide-top-cursor')?.remove();
    document.getElementById('ov-stage')?.remove();
    const root = document.querySelector('#root');
    if (root) root.style.display = '';
  });
  await sleep(300);
}

/** Point + click helpers for elements inside the mobile iframe (frame locator API). */
export async function framePoint(frame, selector, opts = {}) {
  const loc = frame.locator(selector).filter({ visible: true }).first();
  await loc.waitFor({ state: 'visible', timeout: 8000 });
  await loc.scrollIntoViewIfNeeded().catch(() => {});
  const box = await loc.boundingBox();
  if (!box) throw new Error(`no box in frame for ${selector}`);
  const page = frame.page();
  // frame.locator(...).boundingBox() already returns main-page viewport coordinates.
  const x = box.x + box.width * (opts.rx ?? 0.5);
  const y = box.y + box.height * (opts.ry ?? 0.5);
  await page.mouse.move(x, y, { steps: opts.steps ?? 16 });
  await sleep(opts.pauseMs ?? 160);
  if (opts.click) {
    await page.mouse.down();
    await sleep(60);
    await page.mouse.up();
    await sleep(opts.after ?? 380);
  }
  return { x, y };
}

/** Spotlight an element inside the mobile iframe using the top-page overlay. */
export async function frameCallout(frame, selector, label) {
  const loc = frame.locator(selector).filter({ visible: true }).first();
  const box = await loc.boundingBox({ timeout: 2500 });
  if (!box) return null;
  const page = frame.page();
  return page.evaluate(([rect, text]) => window.__tutOverlay.callout(rect, text), [box, label]);
}
