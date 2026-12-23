/**
 * Browser-side overlay + helpers injected by capture-tutorial.mjs.
 * Flat industrial steel / olive / brass styling to match the v4 shell:
 *   - brand + topic chip (top-right, clear of the topbar tools)
 *   - bold bottom captions (baked into the video)
 *   - spotlight callout boxes with labels
 *   - visible pointer cursor with click ripples (screencast has no OS cursor)
 *   - optional phone-showcase stage and animated title cards
 */

/** Runs in the top page once (safe to call repeatedly). */
export function installTutorialOverlay() {
  if (window.top !== window) return;
  const doc = document;
  if (window.__tutOverlay) return;

  // Slightly enlarge the app (1600x900 logical layout in a 1920x1080 frame) so text stays readable.
  if (!doc.getElementById('tut-zoom-style')) {
    const z = doc.createElement('style');
    z.id = 'tut-zoom-style';
    z.textContent = '#root{zoom:1.2} #root .topbar-meta{visibility:hidden}';
    doc.documentElement.appendChild(z);
  }

  const css = `
  #tut-ov, #tut-ov * { box-sizing: border-box; }
  #tut-ov {
    position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; overflow: hidden;
    font-family: 'Segoe UI', 'Inter', system-ui, -apple-system, sans-serif; color: #e6e9e0;
  }
  .ov-vignette { position: absolute; inset: 0; background: linear-gradient(180deg, rgba(6, 8, 6, 0.12) 0%, transparent 14%, transparent 72%, rgba(6, 8, 6, 0.34) 100%); }
  .ov-chip {
    position: absolute; top: 10px; right: var(--ov-chip-right, 440px); display: flex; align-items: stretch; height: 28px;
    border-radius: 2px; overflow: hidden; border: 1px solid #6a623c; background: #0c100c;
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.55);
    font-family: 'Cascadia Code', Consolas, monospace; font-size: 11.5px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; white-space: nowrap;
  }
  .ov-chip-brand { display: inline-flex; align-items: center; gap: 6px; padding: 0 10px 0 7px; height: 100%; color: #e2c47a; border-right: 1px solid #3a3d2c; background: #101410; }
  .ov-chip-brand svg { width: 16px; height: 16px; display: block; }
  .ov-chip-topic {
    display: inline-flex; align-items: center; height: 100%; padding: 0 11px; min-width: 96px; justify-content: center;
    background: #c0a25c; color: #101410; transition: opacity 0.15s ease;
  }
  .ov-callout {
    position: absolute; border: 2px solid #e2c47a; border-radius: 2px;
    box-shadow: 0 0 0 3px rgba(226, 196, 122, 0.16), 0 6px 18px rgba(0, 0, 0, 0.45);
    background: rgba(226, 196, 122, 0.04);
    animation: ovCalloutIn 0.16s ease-out;
  }
  .ov-callout[hidden] { display: none; }
  .ov-callout-label {
    position: absolute; bottom: calc(100% + 7px); left: 0; white-space: nowrap;
    font-size: 18px; font-weight: 700; line-height: 1.2; letter-spacing: 0.005em; color: #101410;
    background: #e2c47a; border: 1px solid #f0d99f; padding: 5px 11px; border-radius: 2px;
    box-shadow: 0 3px 10px rgba(0, 0, 0, 0.5);
  }
  .ov-callout.is-below .ov-callout-label { bottom: auto; top: calc(100% + 7px); }
  .ov-bottom {
    position: absolute; left: 0; right: 0; bottom: 0; padding: 120px 86px 30px;
    background: linear-gradient(180deg, rgba(6, 8, 6, 0) 0%, rgba(6, 8, 6, 0.78) 46%, rgba(6, 8, 6, 0.95) 100%);
    display: flex; justify-content: center; align-items: flex-end;
  }
  .ov-cap {
    max-width: 1660px; text-align: center; font-size: 37px; line-height: 1.18; font-weight: 700; letter-spacing: -0.004em;
    color: #f4f5ee; text-shadow: 0 2px 0 rgba(0, 0, 0, 0.9), 0 4px 18px rgba(0, 0, 0, 0.9);
  }
  .ov-cap:empty { display: none; }
  #tut-ov.is-lift .ov-bottom {
    padding: 96px 86px 48px;
    background: linear-gradient(180deg, rgba(6, 8, 6, 0) 0%, rgba(6, 8, 6, 0.32) 42%, rgba(6, 8, 6, 0.56) 100%);
  }
  #tut-ov.is-lift .ov-cap { text-shadow: 0 2px 0 rgba(0, 0, 0, 0.95), 0 0 6px rgba(0, 0, 0, 0.95), 0 4px 22px rgba(0, 0, 0, 0.95); }
  .ov-cap em { font-style: normal; color: #ffd98a; }
  .ov-cap.is-pop { animation: ovCapIn 0.18s ease-out; }
  .ov-cap code { font-family: 'Cascadia Code', Consolas, monospace; font-size: 0.88em; color: #ffe1a3; }
  .ov-cursor { position: absolute; left: 0; top: 0; width: 0; height: 0; opacity: 1; transition: opacity 0.2s ease; }
  .ov-cursor.is-hidden { opacity: 0; }
  .ov-cursor svg { position: absolute; left: -4px; top: -3px; width: 32px; height: 32px; filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.75)); transform-origin: 6px 5px; transition: transform 0.07s ease; }
  .ov-cursor.is-down svg { transform: scale(0.84); }
  .ov-ring { position: absolute; left: -29px; top: -29px; width: 58px; height: 58px; border-radius: 50%; border: 3px solid #ffd98a; opacity: 0; }
  .ov-cursor.is-click .ov-ring { animation: ovRing 0.45s ease-out; }
  @keyframes ovRing { 0% { opacity: 0.95; transform: scale(0.35); } 100% { opacity: 0; transform: scale(1.3); } }
  @keyframes ovCapIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
  @keyframes ovCalloutIn { from { opacity: 0; transform: scale(0.98); } to { opacity: 1; transform: none; } }
  `;
  let style = doc.getElementById('tut-ov-style');
  if (!style) {
    style = doc.createElement('style');
    style.id = 'tut-ov-style';
    doc.documentElement.appendChild(style);
  }
  style.textContent = css;

  doc.getElementById('tut-ov')?.remove();
  const root = doc.createElement('div');
  root.id = 'tut-ov';
  root.innerHTML = `
    <div class="ov-vignette"></div>
    <div class="ov-chip">
      <span class="ov-chip-brand">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M12 1.8 21 7v10l-9 5.2L3 17V7l9-5.2Z" fill="rgba(192,162,92,.14)" stroke="#e2c47a" stroke-width="1.4" stroke-linejoin="round"/>
          <path d="M12 5.3 16.5 12 12 18.7 7.5 12 12 5.3Z" fill="#c0a25c"/>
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
      for (const el of els) { const r = el.getBoundingClientRect(); const area = r.width * r.height; if (area < bestArea) { bestArea = area; best = el; } }
      return this.callout(best, label);
    },
    clearCallout() { callout.hidden = true; },
    showCursor(show) { cursor.classList.toggle('is-hidden', !show); },
    lift(on) { root.classList.toggle('is-lift', !!on); },
    chipRight(px) { root.style.setProperty('--ov-chip-right', `${Number(px) || 440}px`); },
  };
}

/** Injects a compact cursor + ring into an iframe document (optional mobile showcase). */
export function installMiniCursor() {
  const doc = document;
  if (window.__tutMini) return;
  const style = doc.createElement('style');
  style.textContent = `
    #tut-mini { position: fixed; inset: 0; z-index: 2147483000; pointer-events: none; overflow: hidden; }
    #tut-mini .mc { position: absolute; left: 0; top: 0; width: 0; height: 0; }
    #tut-mini svg { position: absolute; left: -3px; top: -2px; width: 26px; height: 26px; filter: drop-shadow(0 2px 3px rgba(0,0,0,.7)); }
    #tut-mini .mr { position: absolute; left: -22px; top: -22px; width: 44px; height: 44px; border-radius: 50%; border: 3px solid #e2c47a; opacity: 0; }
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
  window.addEventListener('click', (e) => { move(e); root.classList.remove('is-click'); void root.offsetWidth; root.classList.add('is-click'); }, true);
  window.__tutMini = { move };
}

/** Minimal phone showcase stage HTML (kept for optional mobile scenes). */
export function mobileStageHtml(appUrl) {
  return `
  <div id="ov-stage">
    <style>
      #ov-stage { position: fixed; inset: 0; z-index: 2147482000; overflow: hidden; font-family: 'Segoe UI', system-ui, sans-serif; color: #e6e9e0;
        background: linear-gradient(135deg, #1b211c 0%, #101410 52%, #0c0f0c 100%); }
      #ov-stage .st-copy { position: absolute; left: 84px; top: 120px; width: 820px; }
      #ov-stage .st-kicker { font-family: 'Cascadia Code', Consolas, monospace; font-size: 16px; font-weight: 700; letter-spacing: .14em; text-transform: uppercase; color: #c0a25c; }
      #ov-stage .st-title { margin: 14px 0 12px; font-size: 54px; line-height: 1.06; font-weight: 800; letter-spacing: -0.02em; }
      #ov-stage .st-title em { font-style: normal; color: #e2c47a; }
      #ov-stage .st-sub { font-size: 22px; line-height: 1.42; color: #c4c9bc; max-width: 720px; }
      #ov-stage .st-list { list-style: none; margin: 26px 0 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
      #ov-stage .st-list li { font-size: 23px; font-weight: 600; line-height: 1.3; color: #eef0e8; }
      #ov-stage .st-list li span { color: #99a190; font-weight: 500; font-size: 19px; display: block; margin-top: 2px; }
      #ov-stage .st-badges { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 26px; }
      #ov-stage .st-badge { display: inline-flex; align-items: center; padding: 6px 11px; border: 1px solid #6a623c; border-radius: 2px; background: #101410; font-family: 'Cascadia Code', Consolas, monospace; font-size: 15px; font-weight: 700; color: #e2c47a; }
      #ov-stage .phone { position: absolute; right: 176px; top: 66px; width: 432px; height: 900px; border-radius: 28px; padding: 15px; background: #1b211c; box-shadow: 0 30px 70px rgba(0,0,0,.6), 0 0 0 2px #0a0d0a, 0 0 0 4px #3a3d2c; }
      #ov-stage .phone iframe { width: 390px; height: 844px; border: 0; display: block; background: #101410; margin: 13px 0 0 6px; }
    </style>
    <div class="st-copy">
      <div class="st-kicker" id="st-kicker">Mobile &amp; offline</div>
      <h2 class="st-title" id="st-title">The planner, in your pocket.</h2>
      <p class="st-sub" id="st-sub"></p>
      <ul class="st-list" id="st-list"></ul>
      <div class="st-badges" id="st-badges"></div>
    </div>
    <div class="phone"><iframe id="ov-phone-frame" title="Siralim Atlas mobile preview" src="${appUrl}"></iframe></div>
  </div>`;
}

/** Builds a flat industrial title card document (intro / outro). */
export function cardHtml(card, kind = 'intro') {
  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const chips = (card.chips || []).map((c, i) => `<span class="chip" style="animation-delay:${0.2 + i * 0.07}s">${esc(c)}</span>`).join('');
  const links = (card.links || []).map((c, i) => `<span class="link" style="animation-delay:${0.28 + i * 0.08}s">${esc(c)}</span>`).join('');
  const words = String(card.title || '');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; width: 1920px; height: 1080px; overflow: hidden; background: #0c0f0c; color: #e6e9e0;
      font-family: 'Segoe UI', 'Inter', system-ui, -apple-system, sans-serif; }
    .bg { position: absolute; inset: 0; background: linear-gradient(135deg, #1b211c 0%, #11150f 52%, #0a0d0a 100%); }
    .grid { position: absolute; inset: 0; background-image: linear-gradient(rgba(192,162,92,.055) 1px, transparent 1px), linear-gradient(90deg, rgba(192,162,92,.055) 1px, transparent 1px); background-size: 64px 64px;
      -webkit-mask-image: linear-gradient(115deg, transparent 18%, #000 92%); mask-image: linear-gradient(115deg, transparent 18%, #000 92%); }
    .bar-top { position: absolute; left: 0; right: 0; top: 0; height: 4px; background: #c0a25c; }
    .frame { position: absolute; inset: 40px; border: 1px solid #3a3d2c; border-radius: 2px; }
    .frame::before, .frame::after { content: ''; position: absolute; width: 22px; height: 22px; border: 2px solid #c0a25c; }
    .frame::before { left: -1px; top: -1px; border-right: 0; border-bottom: 0; }
    .frame::after { right: -1px; bottom: -1px; border-left: 0; border-top: 0; }
    .content { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 80px 150px 110px; }
    .kicker { display: inline-flex; align-items: center; gap: 14px; font-family: 'Cascadia Code', Consolas, monospace; font-size: 22px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: #e2c47a; animation: rise .45s ease-out both; }
    .kicker::before, .kicker::after { content: ''; width: 48px; height: 1px; background: #6a623c; }
    .title { margin: 26px 0 0; font-size: 132px; line-height: 1.02; font-weight: 800; letter-spacing: -0.03em; color: #f4f5ee; animation: rise .5s .06s ease-out both; }
    .title .accent { color: #e2c47a; }
    .rule { width: 150px; height: 3px; margin: 30px 0 26px; background: #c0a25c; animation: grow .5s .12s ease-out both; }
    .sub { font-size: 35px; line-height: 1.34; font-weight: 500; color: #c4c9bc; max-width: 1420px; animation: rise .5s .14s ease-out both; }
    .chips { display: flex; flex-wrap: wrap; justify-content: center; gap: 12px; margin-top: 42px; }
    .chip { display: inline-flex; align-items: center; padding: 10px 18px; border-radius: 2px; border: 1px solid #6a623c; background: #101410; color: #e2c47a; font-family: 'Cascadia Code', Consolas, monospace; font-size: 24px; font-weight: 700; animation: rise .42s ease-out both; }
    .links { display: flex; flex-direction: column; align-items: center; gap: 10px; margin-top: 38px; }
    .link { font-family: 'Cascadia Code', Consolas, monospace; font-size: 24px; font-weight: 600; color: #dfe3d6; animation: rise .42s ease-out both; }
    .brandrow { position: absolute; left: 72px; bottom: 58px; display: flex; align-items: center; gap: 11px; font-family: 'Cascadia Code', Consolas, monospace; font-size: 19px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: #c4c9bc; animation: fade .6s .2s both; }
    .brandrow svg { width: 30px; height: 30px; }
    .tag { position: absolute; right: 72px; bottom: 58px; font-family: 'Cascadia Code', Consolas, monospace; font-size: 19px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: #e2c47a; animation: fade .6s .24s both; }
    @keyframes rise { from { opacity: 0; transform: translateY(18px); } to { opacity: 1; transform: none; } }
    @keyframes grow { from { opacity: 0; width: 0; } to { opacity: 1; width: 150px; } }
    @keyframes fade { from { opacity: 0; } to { opacity: 1; } }
  </style></head><body class="${esc(kind)}">
    <div class="bg"></div>
    <div class="grid"></div>
    <div class="bar-top"></div>
    <div class="frame"></div>
    <div class="content">
      <div class="kicker">${esc(card.kicker || '')}</div>
      <h1 class="title">${esc(words)}</h1>
      <div class="rule"></div>
      <p class="sub">${esc(card.subtitle || '')}</p>
      ${chips ? `<div class="chips">${chips}</div>` : ''}
      ${links ? `<div class="links">${links}</div>` : ''}
    </div>
    <div class="brandrow">
      <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 1.8 21 7v10l-9 5.2L3 17V7l9-5.2Z" fill="rgba(192,162,92,.14)" stroke="#e2c47a" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 5.3 16.5 12 12 18.7 7.5 12 12 5.3Z" fill="#c0a25c"/></svg>
      Siralim Atlas
    </div>
    <div class="tag">${kind === 'outro' ? 'Tutorial · #/tutorial' : 'Siralim Ultimate Build Planner'}</div>
  </body></html>`;
}
