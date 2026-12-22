/**
 * Browser-side overlay + helpers injected by capture-tutorial.mjs.
 * Everything here is serialized and evaluated inside Playwright pages:
 *   - branded chapter/topic chip (top-right)
 *   - bold bottom captions (baked into the video)
 *   - spotlight callout boxes with labels
 *   - visible pointer cursor with click ripples (screencast has no OS cursor)
 *   - optional phone-showcase stage that frames the real app in a 390×844 iframe
 */

/** Runs in the top page once (safe to call repeatedly). */
export function installTutorialOverlay() {
  if (window.top !== window) return;
  const doc = document;
  if (window.__tutOverlay) return;

  // Slightly enlarge the app (1600×900 logical layout in a 1920×1080 frame) so text stays readable.
  if (!doc.getElementById('tut-zoom-style')) {
    const z = doc.createElement('style');
    z.id = 'tut-zoom-style';
    z.textContent = '#root{zoom:1.2} #root .topbar-meta{visibility:hidden} #root .submit-side-inner{max-height:calc((100vh / 1.2) - var(--header-h) - 128px)}';
    doc.documentElement.appendChild(z);
  }

  const css = `
  #tut-ov, #tut-ov * { box-sizing: border-box; }
  #tut-ov {
    position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; overflow: hidden;
    font-family: 'Segoe UI', 'Inter', system-ui, -apple-system, sans-serif; color: #fff;
  }
  .ov-vignette { position: absolute; inset: 0; background: radial-gradient(125% 105% at 50% 42%, transparent 66%, rgba(3, 4, 8, 0.4) 100%); }
  .ov-chip {
    position: absolute; top: 6px; right: var(--ov-chip-right, 310px); display: flex; align-items: center; height: 30px;
    border-radius: 999px; overflow: hidden; border: 1px solid rgba(215, 178, 106, 0.6);
    background: rgba(9, 10, 14, 0.9); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.55);
    font-size: 12px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase; white-space: nowrap;
  }
  .ov-chip-brand { display: inline-flex; align-items: center; gap: 5px; padding: 0 9px 0 5px; height: 100%; color: #f0d08c; }
  .ov-chip-brand svg { width: 19px; height: 19px; display: block; }
  .ov-chip-topic {
    display: inline-flex; align-items: center; height: 100%; padding: 0 12px; min-width: 120px; justify-content: center;
    background: linear-gradient(180deg, #f3d491, #d7b26a); color: #17130b; transition: opacity 0.15s ease;
  }
  .ov-callout {
    position: absolute; border: 2.5px solid #f0d08c; border-radius: 9px;
    box-shadow: 0 0 0 4px rgba(240, 208, 140, 0.2), 0 0 28px rgba(240, 208, 140, 0.38), inset 0 0 0 1px rgba(0, 0, 0, 0.45);
    animation: ovCalloutIn 0.2s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  .ov-callout[hidden] { display: none; }
  .ov-callout-label {
    position: absolute; bottom: calc(100% + 9px); white-space: nowrap;
    font-size: 19px; font-weight: 800; line-height: 1.2; letter-spacing: 0.005em; color: #17130b;
    background: linear-gradient(180deg, #ffe4a6, #e6ba66); padding: 5px 12px 5px; border-radius: 6px;
    box-shadow: 0 5px 16px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.45);
  }
  .ov-callout.is-below .ov-callout-label { bottom: auto; top: calc(100% + 9px); }
  .ov-bottom {
    position: absolute; left: 0; right: 0; bottom: 0; padding: 132px 86px 30px;
    background: linear-gradient(180deg, rgba(5, 6, 10, 0) 0%, rgba(5, 6, 10, 0.74) 46%, rgba(5, 6, 10, 0.94) 100%);
    display: flex; justify-content: center; align-items: flex-end;
  }
  .ov-cap {
    max-width: 1640px; text-align: center; font-size: 38px; line-height: 1.16; font-weight: 800; letter-spacing: -0.006em;
    color: #ffffff; text-shadow: 0 2px 0 rgba(0, 0, 0, 0.9), 0 4px 20px rgba(0, 0, 0, 0.9);
  }
  .ov-cap:empty { display: none; }
  #tut-ov.is-lift .ov-bottom {
    padding: 96px 86px 48px;
    background: linear-gradient(180deg, rgba(5, 6, 10, 0) 0%, rgba(5, 6, 10, 0.34) 42%, rgba(5, 6, 10, 0.58) 100%);
  }
  #tut-ov.is-lift .ov-cap {
    text-shadow: 0 2px 0 rgba(0, 0, 0, 0.95), 0 0 6px rgba(0, 0, 0, 0.95), 0 4px 22px rgba(0, 0, 0, 0.95);
  }
  .ov-cap em { font-style: normal; color: #ffd98a; }
  .ov-cap.is-pop { animation: ovCapIn 0.22s cubic-bezier(0.2, 0.8, 0.2, 1); }
  .ov-cap code { font-family: 'Cascadia Code', Consolas, monospace; font-size: 0.88em; color: #ffe1a3; }
  .ov-cursor { position: absolute; left: 0; top: 0; width: 0; height: 0; opacity: 1; transition: opacity 0.2s ease; }
  .ov-cursor.is-hidden { opacity: 0; }
  .ov-cursor svg { position: absolute; left: -4px; top: -3px; width: 32px; height: 32px; filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.75)); transform-origin: 6px 5px; transition: transform 0.07s ease; }
  .ov-cursor.is-down svg { transform: scale(0.84); }
  .ov-ring { position: absolute; left: -29px; top: -29px; width: 58px; height: 58px; border-radius: 50%; border: 3.5px solid #ffd98a; opacity: 0; box-shadow: 0 0 14px rgba(240, 208, 140, 0.7); }
  .ov-cursor.is-click .ov-ring { animation: ovRing 0.5s ease-out; }
  @keyframes ovRing { 0% { opacity: 0.95; transform: scale(0.35); } 100% { opacity: 0; transform: scale(1.3); } }
  @keyframes ovCapIn { from { opacity: 0; transform: translateY(12px) scale(0.985); } to { opacity: 1; transform: none; } }
  @keyframes ovCalloutIn { from { opacity: 0; transform: scale(0.96); } to { opacity: 1; transform: none; } }
  `;
  const style = doc.createElement('style');
  style.id = 'tut-ov-style';
  style.textContent = css;
  doc.documentElement.appendChild(style);

  const root = doc.createElement('div');
  root.id = 'tut-ov';
  root.innerHTML = `
    <div class="ov-vignette"></div>
    <div class="ov-chip">
      <span class="ov-chip-brand">
        <svg viewBox="0 0 40 40" fill="none" aria-hidden="true">
          <path d="M20 2.5 35 11v18L20 37.5 5 29V11L20 2.5Z" fill="#d7b26a" stroke="#f0d08c" stroke-width="1.4"/>
          <path d="M15.2 26.5c5.4 1.4 9.4-.9 9.4-5.2 0-4.6-6.4-3.5-7.3-6.5-.5-1.8.8-3.1 3-3.1 1.8 0 3.3.6 4.8 1.8M13.8 29h12" stroke="#17130b" stroke-width="2.4" stroke-linecap="round"/>
        </svg>
        Siralim Atlas
      </span>
      <span class="ov-chip-topic">Tutorial</span>
    </div>
    <div class="ov-callout" id="ov-callout" hidden><span class="ov-callout-label" id="ov-callout-label"></span></div>
    <div class="ov-bottom"><div class="ov-cap" id="ov-cap"></div></div>
    <div class="ov-cursor is-hidden" id="ov-cursor">
      <span class="ov-ring"></span>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 2.2 20 10.6l-7.2 1.6 4 7.4-2.9 1.6-4-7.5-5.4 5.4V2.2Z" fill="#ffffff" stroke="#0b0c10" stroke-width="1.5" stroke-linejoin="round"/></svg>
    </div>
  `;
  doc.body.appendChild(root);
  const $ = (sel) => root.querySelector(sel);
  const cap = $('#ov-cap');
  const topicEl = root.querySelector('.ov-chip-topic');
  const callout = $('#ov-callout');
  const calloutLabel = $('#ov-callout-label');
  const cursor = $('#ov-cursor');

  const moveCursor = (x, y) => {
    cursor.classList.remove('is-hidden');
    cursor.style.transform = `translate(${x}px, ${y}px)`;
  };
  window.addEventListener('mousemove', (e) => moveCursor(e.clientX, e.clientY), true);
  window.addEventListener('mousedown', () => cursor.classList.add('is-down'), true);
  window.addEventListener('mouseup', () => cursor.classList.remove('is-down'), true);
  window.addEventListener('click', (e) => {
    moveCursor(e.clientX, e.clientY);
    cursor.classList.remove('is-click');
    void cursor.offsetWidth;
    cursor.classList.add('is-click');
  }, true);

  const resolveEl = (sel) => {
    const m = String(sel).match(/^(.*?)\s*>>\s*nth=(\d+)$/);
    if (m) return doc.querySelectorAll(m[1])[Number(m[2])] || null;
    return doc.querySelector(sel);
  };

  window.__tutOverlay = {
    topic(text) { topicEl.textContent = text; },
    caption(html) {
      cap.innerHTML = html;
      cap.classList.remove('is-pop');
      void cap.offsetWidth;
      cap.classList.add('is-pop');
    },
    clearCaption() { cap.innerHTML = ''; },
    callout(target, text) {
      let r;
      if (typeof target === 'string') {
        const el = resolveEl(target);
        if (!el) return null;
        r = el.getBoundingClientRect();
      } else if (target && typeof target === 'object' && 'selector' in target) {
        const el = resolveEl(target.selector);
        if (!el) return null;
        r = el.getBoundingClientRect();
      } else {
        r = target;
      }
      if (!r || r.width <= 0) return null;
      const L = r.left ?? r.x ?? 0;
      const T = r.top ?? r.y ?? 0;
      const pad = 5;
      const x = Math.max(2, L - pad);
      const y = Math.max(2, T - pad);
      const w = Math.min(1920 - x - 2, r.width + pad * 2);
      const h = Math.min(1080 - y - 2, r.height + pad * 2);
      callout.hidden = false;
      calloutLabel.textContent = text || '';
      calloutLabel.style.display = text ? '' : 'none';
      callout.style.left = `${x}px`;
      callout.style.top = `${y}px`;
      callout.style.width = `${w}px`;
      callout.style.height = `${h}px`;
      const below = y < 96;
      callout.classList.toggle('is-below', below);
      if (text) {
        calloutLabel.style.left = '0px';
        calloutLabel.style.transform = 'none';
        const lw = calloutLabel.getBoundingClientRect().width;
        const center = x + w / 2;
        const left = Math.max(14, Math.min(1920 - 14 - lw, center - lw / 2));
        calloutLabel.style.left = `${left - x}px`;
      }
      callout.style.animation = 'none';
      void callout.offsetWidth;
      callout.style.animation = '';
      return { x, y, w, h };
    },
    calloutText(text, label) {
      const want = String(text).replace(/\s+/g, ' ').trim();
      const els = [...doc.querySelectorAll('h1,h2,h3,h4,p,strong,span,div,section,article,button,a,label,li,th,td,code,summary')]
        .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 1 && r.height > 1 && (el.textContent || '').replace(/\s+/g, ' ').includes(want); });
      if (!els.length) return null;
      let best = null; let bestArea = Infinity;
      for (const el of els) { const r = el.getBoundingClientRect(); const area = r.width * r.height; if (area < bestArea) { bestArea = area; best = r; } }
      return this.callout(best, label);
    },
    clearCallout() { callout.hidden = true; },
    showCursor(show) { cursor.classList.toggle('is-hidden', !show); },
    lift(on) { root.classList.toggle('is-lift', !!on); },
    chipRight(px) { root.style.setProperty('--ov-chip-right', `${Number(px) || 310}px`); },
  };
}

/** Injects a compact cursor + ring into the mobile-stage iframe document. */
export function installMiniCursor() {
  const doc = document;
  if (window.__tutMini) return;
  const style = doc.createElement('style');
  style.textContent = `
    #tut-mini { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; overflow: hidden; }
    #tut-mini .mc { position: absolute; left: 0; top: 0; width: 0; height: 0; }
    #tut-mini svg { position: absolute; left: -3px; top: -2px; width: 26px; height: 26px; filter: drop-shadow(0 2px 3px rgba(0,0,0,.7)); }
    #tut-mini .mr { position: absolute; left: -22px; top: -22px; width: 44px; height: 44px; border-radius: 50%; border: 3px solid #ffd98a; opacity: 0; }
    #tut-mini.is-click .mr { animation: mring .5s ease-out; }
    @keyframes mring { 0% { opacity: .95; transform: scale(.3); } 100% { opacity: 0; transform: scale(1.25); } }
  `;
  doc.documentElement.appendChild(style);
  const root = doc.createElement('div');
  root.id = 'tut-mini';
  root.innerHTML = `<div class="mc"><span class="mr"></span><svg viewBox="0 0 24 24"><path d="M4.5 2.2 20 10.6l-7.2 1.6 4 7.4-2.9 1.6-4-7.5-5.4 5.4V2.2Z" fill="#fff" stroke="#0b0c10" stroke-width="1.5" stroke-linejoin="round"/></svg></div>`;
  doc.body.appendChild(root);
  const cur = root.querySelector('.mc');
  const move = (e) => { cur.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`; };
  window.addEventListener('mousemove', move, true);
  window.addEventListener('click', (e) => {
    move(e);
    root.classList.remove('is-click');
    void root.offsetWidth;
    root.classList.add('is-click');
  }, true);
  window.__tutMini = { move };
}

/** Phone-showcase stage HTML (top-page overlay below #tut-ov). */
export function mobileStageHtml(appUrl) {
  return `
  <div id="ov-stage">
    <style>
      #ov-stage { position: fixed; inset: 0; z-index: 2147482000; overflow: hidden; font-family: 'Segoe UI', 'Inter', system-ui, sans-serif; color: #fff;
        background:
          radial-gradient(760px 560px at 18% 16%, rgba(215, 178, 106, 0.2), transparent 65%),
          radial-gradient(720px 560px at 88% 12%, rgba(168, 145, 224, 0.18), transparent 66%),
          radial-gradient(820px 600px at 76% 104%, rgba(200, 110, 77, 0.14), transparent 64%),
          linear-gradient(135deg, #171a26 0%, #0f1117 48%, #090a0e 100%);
      }
      #ov-stage .st-dots { position: absolute; inset: 0; background-image: radial-gradient(rgba(232,235,240,.12) 1.3px, transparent 1.5px); background-size: 30px 30px; -webkit-mask-image: linear-gradient(115deg, transparent 26%, #000 96%); mask-image: linear-gradient(115deg, transparent 26%, #000 96%); opacity: .6; }
      #ov-stage .st-rings { position: absolute; right: -90px; top: 50%; width: 880px; height: 880px; transform: translateY(-54%); opacity: .22; animation: stSpin 60s linear infinite; }
      @keyframes stSpin { to { transform: translateY(-54%) rotate(360deg); } }
      #ov-stage .st-copy { position: absolute; left: 84px; top: 120px; width: 820px; }
      #ov-stage .st-kicker { display: inline-flex; align-items: center; gap: 8px; font-size: 17px; font-weight: 800; letter-spacing: .14em; text-transform: uppercase; color: #f0d08c; }
      #ov-stage .st-kicker::before { content: ''; width: 34px; height: 2px; background: #d7b26a; }
      #ov-stage .st-title { margin: 14px 0 12px; font-size: 56px; line-height: 1.05; font-weight: 800; letter-spacing: -0.02em; }
      #ov-stage .st-title em { font-style: normal; color: #f0d08c; }
      #ov-stage .st-sub { font-size: 23px; line-height: 1.4; color: #c7ccd6; max-width: 720px; }
      #ov-stage .st-list { list-style: none; margin: 28px 0 0; padding: 0; display: flex; flex-direction: column; gap: 13px; }
      #ov-stage .st-list li { display: flex; align-items: flex-start; gap: 12px; font-size: 25px; font-weight: 650; line-height: 1.28; color: #eef0f4; }
      #ov-stage .st-list li::before { content: '◆'; color: #f0d08c; font-size: 15px; margin-top: 7px; flex: none; }
      #ov-stage .st-list li span { color: #aab3c2; font-weight: 500; font-size: 20px; display: block; margin-top: 2px; }
      #ov-stage .st-badges { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 28px; }
      #ov-stage .st-badge { display: inline-flex; align-items: center; gap: 6px; padding: 7px 12px; border: 1px solid rgba(215,178,106,.4); border-radius: 999px; background: rgba(9,10,14,.6); font-size: 17px; font-weight: 700; color: #f0d08c; }
      #ov-stage .phone { position: absolute; right: 176px; top: 66px; width: 432px; height: 900px; border-radius: 54px; padding: 15px; background: linear-gradient(160deg, #3a3f4d, #14161c 40%, #23262f); box-shadow: 0 40px 90px rgba(0,0,0,.65), 0 0 0 2px #0a0b0f, 0 0 0 5px rgba(215,178,106,.25), inset 0 0 0 2px rgba(255,255,255,.06); }
      #ov-stage .phone-screen { position: relative; width: 402px; height: 870px; border-radius: 40px; overflow: hidden; background: #13151a; border: 1px solid #000; }
      #ov-stage .phone-notch { position: absolute; z-index: 5; top: 10px; left: 50%; transform: translateX(-50%); width: 110px; height: 26px; border-radius: 999px; background: #05060a; box-shadow: 0 0 0 1px rgba(255,255,255,.05); pointer-events: none; }
      #ov-stage .phone iframe { width: 390px; height: 844px; border: 0; display: block; background: #13151a; margin: 13px 0 0 5px; }
    </style>
    <div class="st-dots"></div>
    <svg class="st-rings" viewBox="0 0 400 400" fill="none" aria-hidden="true">
      <circle cx="200" cy="200" r="190" stroke="#d7b26a" stroke-width="1"/>
      <circle cx="200" cy="200" r="160" stroke="#d7b26a" stroke-width="0.7" stroke-dasharray="3 7"/>
      <path d="M200 20 356 110v180L200 380 44 290V110L200 20Z" stroke="#f0d08c" stroke-width="1"/>
      <path d="M200 70 318 138v124L200 330 82 262V138L200 70Z" stroke="#d7b26a" stroke-width="0.8"/>
      <circle cx="200" cy="200" r="86" stroke="#d7b26a" stroke-width="0.6"/>
    </svg>
    <div class="st-copy">
      <div class="st-kicker" id="st-kicker">Mobile &amp; offline</div>
      <h2 class="st-title" id="st-title">The whole planner,<br><em>in your pocket.</em></h2>
      <p class="st-sub" id="st-sub">The same app reflows to a 390px phone: compact toolbars, dense rows and a three-tab bottom nav.</p>
      <ul class="st-list" id="st-list"></ul>
      <div class="st-badges" id="st-badges"></div>
    </div>
    <div class="phone">
      <div class="phone-notch"></div>
      <div class="phone-screen"><iframe id="ov-phone-frame" title="Siralim Atlas mobile preview" src="${appUrl}"></iframe></div>
    </div>
  </div>`;
}

/** Builds an animated branded title card document (intro / chapter / outro). */
export function cardHtml(card, kind) {
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const kicker = esc(card.kicker || '');
  const title = esc(card.title || '');
  const subtitle = esc(card.subtitle || '');
  const chips = (card.chips || []).map((c) => `<span class="chip">${esc(c)}</span>`).join('');
  const links = (card.links || []).map((c) => `<span class="link">${esc(c)}</span>`).join('');
  const isIntro = kind === 'intro';
  const isOutro = kind === 'outro';
  const bigTitle = isIntro || isOutro
    ? title.split(' ').map((w, i) => (i === 0 ? `<span class="accent">${esc(w)}</span>` : esc(w))).join(' ')
    : title;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; width: 1920px; height: 1080px; overflow: hidden; background: #07080c; color: #eef0f4;
      font-family: 'Segoe UI', 'Inter', system-ui, -apple-system, sans-serif; }
    .bg { position: absolute; inset: 0;
      background:
        radial-gradient(900px 640px at 14% 12%, rgba(215, 178, 106, 0.22), transparent 62%),
        radial-gradient(820px 640px at 90% 6%, rgba(168, 145, 224, 0.18), transparent 64%),
        radial-gradient(980px 660px at 78% 108%, rgba(200, 110, 77, 0.16), transparent 64%),
        linear-gradient(135deg, #181b28 0%, #0f1118 50%, #08090d 100%);
    }
    .dots { position: absolute; inset: 0; background-image: radial-gradient(rgba(232, 235, 240, 0.13) 1.4px, transparent 1.6px); background-size: 32px 32px;
      -webkit-mask-image: radial-gradient(90% 90% at 50% 50%, #000 30%, transparent 100%); mask-image: radial-gradient(90% 90% at 50% 50%, #000 30%, transparent 100%); opacity: .5; }
    .rings { position: absolute; left: 50%; top: 50%; width: 1040px; height: 1040px; margin: -520px 0 0 -520px; opacity: .3; animation: spin 46s linear infinite; }
    .rings2 { position: absolute; left: 50%; top: 50%; width: 760px; height: 760px; margin: -380px 0 0 -380px; opacity: .24; animation: spinBack 34s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    @keyframes spinBack { to { transform: rotate(-360deg); } }
    .glow { position: absolute; left: 50%; top: 50%; width: 900px; height: 560px; margin: -280px 0 0 -450px; border-radius: 50%;
      background: radial-gradient(closest-side, rgba(240, 208, 140, 0.22), transparent 72%); filter: blur(8px); animation: breathe 4.2s ease-in-out infinite alternate; }
    @keyframes breathe { from { opacity: .65; transform: scale(.92); } to { opacity: 1; transform: scale(1.08); } }
    .bar-top { position: absolute; left: 0; right: 0; top: 0; height: 5px; background: linear-gradient(90deg, #f0d08c, #d7b26a 26%, rgba(215, 178, 106, .18) 62%, transparent); }
    .frame { position: absolute; inset: 42px; border: 1px solid rgba(215, 178, 106, 0.26); border-radius: 18px; }
    .frame::before, .frame::after { content: ''; position: absolute; width: 26px; height: 26px; border: 2px solid #d7b26a; }
    .frame::before { left: -1px; top: -1px; border-right: 0; border-bottom: 0; border-radius: 18px 0 0 0; }
    .frame::after { right: -1px; bottom: -1px; border-left: 0; border-top: 0; border-radius: 0 0 18px 0; }
    .content { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 80px 150px 90px; }
    .kicker { display: inline-flex; align-items: center; gap: 14px; font-size: 24px; font-weight: 800; letter-spacing: 0.2em; text-transform: uppercase; color: #f0d08c; animation: rise .55s cubic-bezier(.2, .8, .2, 1) both; }
    .kicker::before, .kicker::after { content: ''; width: 54px; height: 2px; background: linear-gradient(90deg, transparent, #d7b26a); }
    .kicker::after { transform: scaleX(-1); }
    .title { margin: 26px 0 0; font-size: 128px; line-height: 1.02; font-weight: 800; letter-spacing: -0.03em; color: #fff; text-shadow: 0 6px 34px rgba(0, 0, 0, 0.65); animation: rise .62s .08s cubic-bezier(.2, .8, .2, 1) both; }
    .title .accent { color: #f0d08c; }
    .chapter .title { font-size: 106px; max-width: 1660px; }
    .chapter .kicker { font-size: 30px; letter-spacing: 0.24em; }
    .rule { width: 150px; height: 4px; margin: 30px 0 26px; border-radius: 2px; background: linear-gradient(90deg, #d7b26a, #f0d08c); animation: grow .55s .16s cubic-bezier(.2, .8, .2, 1) both; }
    .sub { font-size: 37px; line-height: 1.32; font-weight: 600; color: #c7ccd6; max-width: 1440px; animation: rise .58s .18s cubic-bezier(.2, .8, .2, 1) both; }
    .chapter .sub { font-size: 35px; }
    .chips { display: flex; flex-wrap: wrap; justify-content: center; gap: 14px; margin-top: 46px; }
    .chip { display: inline-flex; align-items: center; padding: 11px 22px; border-radius: 999px; border: 1px solid rgba(215, 178, 106, 0.45); background: rgba(9, 10, 14, 0.62); color: #f0d08c; font-size: 27px; font-weight: 700; letter-spacing: 0.01em; animation: rise .5s cubic-bezier(.2, .8, .2, 1) both; }
    .chip:nth-child(1) { animation-delay: .26s; } .chip:nth-child(2) { animation-delay: .34s; }
    .chip:nth-child(3) { animation-delay: .42s; } .chip:nth-child(4) { animation-delay: .5s; }
    .links { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px 28px; margin-top: 44px; animation: rise .55s .44s cubic-bezier(.2, .8, .2, 1) both; }
    .link { font-family: 'Cascadia Code', Consolas, monospace; font-size: 26px; font-weight: 600; color: #e8ebf0; }
    .link + .link::before { content: '·'; margin-right: 28px; color: #d7b26a; }
    .brandrow { position: absolute; left: 72px; bottom: 60px; display: flex; align-items: center; gap: 12px; font-size: 22px; font-weight: 800; letter-spacing: 0.16em; text-transform: uppercase; color: #c7ccd6; animation: fade .7s .3s both; }
    .brandrow svg { width: 34px; height: 34px; }
    .tag { position: absolute; right: 72px; bottom: 60px; font-size: 22px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #f0d08c; animation: fade .6s .36s both; }
    .chapter .num { position: absolute; right: 84px; top: 60px; font-size: 250px; line-height: 1; font-weight: 800; color: rgba(240, 208, 140, 0.08); letter-spacing: -0.04em; animation: fade .7s .1s both; }
    @keyframes rise { from { opacity: 0; transform: translateY(26px); } to { opacity: 1; transform: none; } }
    @keyframes grow { from { opacity: 0; width: 0; } to { opacity: 1; width: 150px; } }
    @keyframes fade { from { opacity: 0; } to { opacity: 1; } }
  </style></head><body class="${kind}">
    <div class="bg"></div>
    <div class="glow"></div>
    <div class="dots"></div>
    <svg class="rings" viewBox="0 0 400 400" fill="none" aria-hidden="true">
      <circle cx="200" cy="200" r="196" stroke="#d7b26a" stroke-width="0.8"/>
      <circle cx="200" cy="200" r="176" stroke="#d7b26a" stroke-width="0.6" stroke-dasharray="2 6"/>
      <path d="M200 12 363 106v188L200 388 37 294V106L200 12Z" stroke="#f0d08c" stroke-width="0.9"/>
      <path d="M200 48 331 124v152L200 352 69 276V124L200 48Z" stroke="#d7b26a" stroke-width="0.6"/>
      <circle cx="200" cy="200" r="112" stroke="#d7b26a" stroke-width="0.5"/>
    </svg>
    <svg class="rings2" viewBox="0 0 400 400" fill="none" aria-hidden="true">
      <circle cx="200" cy="200" r="190" stroke="#a891e0" stroke-width="0.9" stroke-dasharray="10 14"/>
      <path d="M200 20 356 110v180L200 380 44 290V110L200 20Z" stroke="#a891e0" stroke-width="0.7"/>
    </svg>
    <div class="bar-top"></div>
    <div class="frame"></div>
    ${kind === 'chapter' && card.kicker ? `<div class="num">${esc(String(card.kicker).replace(/[^0-9]/g, ''))}</div>` : ''}
    <div class="content">
      <div class="kicker">${kicker}</div>
      <h1 class="title">${bigTitle}</h1>
      <div class="rule"></div>
      <p class="sub">${subtitle}</p>
      ${chips ? `<div class="chips">${chips}</div>` : ''}
      ${links ? `<div class="links">${links}</div>` : ''}
    </div>
    <div class="brandrow">
      <svg viewBox="0 0 40 40" fill="none"><path d="M20 2.5 35 11v18L20 37.5 5 29V11L20 2.5Z" fill="#d7b26a" stroke="#f0d08c" stroke-width="1.4"/><path d="M15.2 26.5c5.4 1.4 9.4-.9 9.4-5.2 0-4.6-6.4-3.5-7.3-6.5-.5-1.8.8-3.1 3-3.1 1.8 0 3.3.6 4.8 1.8M13.8 29h12" stroke="#17130b" stroke-width="2.4" stroke-linecap="round"/></svg>
      Siralim Atlas Tutorial
    </div>
    <div class="tag">${isIntro ? 'Feature Tour · Complete Tutorial' : isOutro ? 'v3.0 · Build Planner & Sourcebook' : 'Siralim Atlas · Tutorial'}</div>
  </body></html>`;
}
