// Generates the static social/brand images with Chromium (Playwright is already a devDependency):
//   public/og-image.png       1200x630  (Open Graph / Twitter card)
//   public/social-preview.png 1280x640  (GitHub repository social preview, upload manually)
//   public/apple-touch-icon.png 180x180 (full-bleed, opaque)
// Usage: node scripts/generate-social.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC = path.join(ROOT, 'public');
fs.mkdirSync(PUBLIC, { recursive: true });

const FONT = "'Segoe UI', 'Inter', 'Helvetica Neue', Arial, sans-serif";
const MONO = "'Cascadia Code', 'JetBrains Mono', 'SFMono-Regular', Consolas, monospace";

function emblem(prefix, size = 64) {
  return `
  <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64" aria-hidden="true">
    <defs>
      <radialGradient id="${prefix}-bg" cx="35%" cy="25%" r="90%">
        <stop offset="0" stop-color="#3a3052"/>
        <stop offset=".55" stop-color="#201a2d"/>
        <stop offset="1" stop-color="#0d0b12"/>
      </radialGradient>
      <radialGradient id="${prefix}-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="#d7b26a" stop-opacity=".28"/>
        <stop offset="1" stop-color="#d7b26a" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="64" height="64" rx="14" fill="url(#${prefix}-bg)"/>
    <circle cx="32" cy="32" r="30" fill="url(#${prefix}-glow)"/>
    <rect x="1" y="1" width="62" height="62" rx="13" fill="none" stroke="#c9aa70" stroke-opacity=".55" stroke-width="1.5"/>
    <path d="M32 8 52 19.5v25L32 56 12 44.5v-25L32 8Z" fill="none" stroke="#d7b26a" stroke-width="1.7"/>
    <path d="M32 15.5 45.5 23v18L32 48.5 18.5 41V23L32 15.5Z" fill="none" stroke="#c9aa70" stroke-opacity=".45" stroke-width="1"/>
    <path d="M24.5 42.5c7.4 2 13-1.2 13-7.2 0-6.4-8.8-4.9-10.1-9-.7-2.5 1.1-4.3 4.2-4.3 2.5 0 4.6.8 6.7 2.5M22.5 46.5h19" fill="none" stroke="#f0d08c" stroke-width="2.9" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>`;
}

function socialHtml(width, height) {
  const k = width / 1200;
  const px = (n) => `${(n * k).toFixed(2)}px`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    position: relative;
    width: ${width}px;
    height: ${height}px;
    overflow: hidden;
    color: #e8ebf0;
    font-family: ${FONT};
    background:
      radial-gradient(${px(760)} ${px(540)} at 12% 14%, rgba(215, 178, 106, 0.20), transparent 64%),
      radial-gradient(${px(640)} ${px(480)} at 92% 4%, rgba(168, 145, 224, 0.17), transparent 66%),
      radial-gradient(${px(780)} ${px(520)} at 82% 112%, rgba(200, 110, 77, 0.13), transparent 64%),
      linear-gradient(135deg, #171a26 0%, #0f1117 48%, #090a0e 100%);
  }
  .decor {
    position: absolute;
    inset: 0;
    overflow: hidden;
  }
  .dots {
    position: absolute;
    inset: 0;
    background-image: radial-gradient(rgba(232, 235, 240, 0.11) 1.2px, transparent 1.4px);
    background-size: ${px(28)} ${px(28)};
    -webkit-mask-image: linear-gradient(115deg, transparent 34%, rgba(0, 0, 0, 0.8) 100%);
    mask-image: linear-gradient(115deg, transparent 34%, rgba(0, 0, 0, 0.8) 100%);
    opacity: 0.55;
  }
  .hexfield {
    position: absolute;
    right: ${px(-150)};
    top: 50%;
    width: ${px(660)};
    height: ${px(660)};
    transform: translateY(-50%) rotate(12deg);
    opacity: 0.16;
  }
  .vignette {
    position: absolute;
    inset: 0;
    background: radial-gradient(120% 100% at 50% 45%, transparent 52%, rgba(0, 0, 0, 0.46) 100%);
  }
  .hairline {
    position: absolute;
    left: 0; right: 0; top: 0;
    height: ${px(5)};
    background: linear-gradient(90deg, #e9c98b 0%, #d7b26a 22%, rgba(215, 178, 106, 0.2) 58%, transparent 100%);
  }
  .content {
    position: relative;
    z-index: 1;
    width: 100%;
    height: 100%;
    padding: ${px(66)} ${px(78)} ${px(56)};
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .hero {
    display: flex;
    align-items: center;
    gap: ${px(42)};
  }
  .emblem {
    position: relative;
    flex: none;
    width: ${px(164)};
    height: ${px(164)};
  }
  .emblem::before {
    content: '';
    position: absolute;
    inset: ${px(-36)};
    border-radius: 50%;
    background: radial-gradient(circle, rgba(215, 178, 106, 0.28), transparent 66%);
    filter: blur(${px(8)});
  }
  .emblem svg {
    position: relative;
    display: block;
    width: 100%;
    height: 100%;
    filter: drop-shadow(0 ${px(20)} ${px(34)} rgba(0, 0, 0, 0.55));
  }
  .copy { min-width: 0; }
  .kicker {
    margin: 0 0 ${px(10)};
    color: #d7b26a;
    font-size: ${px(23)};
    font-weight: 700;
    letter-spacing: 0.26em;
    line-height: 1.2;
  }
  .title {
    margin: 0;
    font-size: ${px(109)};
    font-weight: 800;
    letter-spacing: -0.035em;
    line-height: 1.0;
    white-space: nowrap;
    background: linear-gradient(180deg, #fdf0d2 0%, #f0d08c 42%, #d7b26a 78%, #bd9759 100%);
    -webkit-background-clip: text;
    background-clip: text;
    color: transparent;
    filter: drop-shadow(0 ${px(8)} ${px(22)} rgba(0, 0, 0, 0.45));
  }
  .subtitle {
    margin-top: ${px(14)};
    color: #eef0f4;
    font-size: ${px(35)};
    font-weight: 600;
    letter-spacing: 0.005em;
    line-height: 1.2;
    white-space: nowrap;
  }
  .subtitle .dot {
    color: #d7b26a;
    font-weight: 700;
    padding: 0 ${px(4)};
  }
  .lower {
    display: flex;
    flex-direction: column;
    gap: ${px(24)};
  }
  .chips {
    display: flex;
    align-items: center;
    gap: ${px(13)};
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: ${px(10)};
    padding: ${px(10)} ${px(19)};
    border: 1px solid rgba(215, 178, 106, 0.32);
    border-radius: 999px;
    background: rgba(215, 178, 106, 0.075);
    color: #ecd7a9;
    font-size: ${px(21.5)};
    font-weight: 600;
    letter-spacing: 0.01em;
    line-height: 1.2;
    white-space: nowrap;
  }
  .chip i {
    width: ${px(8)};
    height: ${px(8)};
    border-radius: 50%;
    background: #d7b26a;
    box-shadow: 0 0 ${px(10)} rgba(215, 178, 106, 0.7);
  }
  .chip.c1 i { background: #d7b26a; box-shadow: 0 0 ${px(10)} rgba(215, 178, 106, 0.7); }
  .chip.c2 i { background: #e18862; box-shadow: 0 0 ${px(10)} rgba(200, 110, 77, 0.75); }
  .chip.c3 i { background: #b7a3eb; box-shadow: 0 0 ${px(10)} rgba(168, 145, 224, 0.75); }
  .chip.c4 i { background: #84c3ee; box-shadow: 0 0 ${px(10)} rgba(111, 179, 232, 0.75); }
  .rule {
    height: 1px;
    background: linear-gradient(90deg, rgba(215, 178, 106, 0.45) 0%, rgba(215, 178, 106, 0.14) 60%, transparent 100%);
  }
  .foot {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: ${px(24)};
    white-space: nowrap;
  }
  .tagline {
    color: #aab3c2;
    font-size: ${px(23.5)};
    font-weight: 500;
    letter-spacing: 0.01em;
  }
  .url {
    color: #d7b26a;
    font-family: ${MONO};
    font-size: ${px(20.5)};
    font-weight: 600;
    letter-spacing: 0.005em;
  }
</style>
</head>
<body>
  <div class="hairline"></div>
  <div class="decor">
    <div class="dots"></div>
    <svg class="hexfield" viewBox="0 0 400 400" fill="none" aria-hidden="true">
      <path d="M200 24 352 112v176L200 376 48 288V112L200 24Z" stroke="#d7b26a" stroke-width="1.6"/>
      <path d="M200 84 303 143.5v113L200 316 97 256.5v-113L200 84Z" stroke="#d7b26a" stroke-width="1.2"/>
      <path d="M200 144 254 175v62l-54 31-54-31v-62l54-31Z" stroke="#d7b26a" stroke-width="1"/>
      <path d="M200 24v60M352 112l-49 31.5M352 288l-49-31.5M200 376v-60M48 288l49-31.5M48 112l49 31.5" stroke="#d7b26a" stroke-width="1"/>
    </svg>
    <div class="vignette"></div>
  </div>
  <div class="content">
    <div class="hero">
      <div class="emblem">${emblem('og', 164)}</div>
      <div class="copy">
        <p class="kicker">SIRALIM ULTIMATE 2.0</p>
        <h1 class="title">Siralim Atlas</h1>
        <div class="subtitle">Build Planner <span class="dot">·</span> Playbook <span class="dot">·</span> Simulator</div>
      </div>
    </div>
    <div class="lower">
      <div class="chips">
        <span class="chip c1"><i></i>Atlas curated builds</span>
        <span class="chip c2"><i></i>Optimizer</span>
        <span class="chip c3"><i></i>Sourcebook</span>
        <span class="chip c4"><i></i>Offline PWA</span>
      </div>
      <div class="rule"></div>
      <div class="foot">
        <span class="tagline">Plan a party. Check legality. Find every source.</span>
        <span class="url">irulansb.github.io/siralim-atlas</span>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function appleIconHtml() {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  html, body { margin: 0; padding: 0; width: 180px; height: 180px; overflow: hidden; background: #0c0a11; }
  svg { display: block; width: 180px; height: 180px; }
</style>
</head>
<body>
  <svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="0 0 64 64" aria-hidden="true">
    <defs>
      <radialGradient id="bg" cx="35%" cy="22%" r="95%">
        <stop offset="0" stop-color="#3d3358"/>
        <stop offset=".5" stop-color="#241d34"/>
        <stop offset="1" stop-color="#0c0a11"/>
      </radialGradient>
      <radialGradient id="glow" cx="50%" cy="50%" r="50%">
        <stop offset="0" stop-color="#d7b26a" stop-opacity=".26"/>
        <stop offset="1" stop-color="#d7b26a" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="64" height="64" fill="url(#bg)"/>
    <circle cx="32" cy="32" r="33" fill="url(#glow)"/>
    <rect x="3.4" y="3.4" width="57.2" height="57.2" rx="12" fill="none" stroke="#c9aa70" stroke-opacity=".34" stroke-width="0.8"/>
    <g transform="translate(32 32) scale(1.18) translate(-32 -32)">
      <path d="M32 8 52 19.5v25L32 56 12 44.5v-25L32 8Z" fill="none" stroke="#d7b26a" stroke-width="1.8"/>
      <path d="M32 15.5 45.5 23v18L32 48.5 18.5 41V23L32 15.5Z" fill="none" stroke="#c9aa70" stroke-opacity=".46" stroke-width="1.05"/>
      <path d="M24.5 42.5c7.4 2 13-1.2 13-7.2 0-6.4-8.8-4.9-10.1-9-.7-2.5 1.1-4.3 4.2-4.3 2.5 0 4.6.8 6.7 2.5M22.5 46.5h19" fill="none" stroke="#f0d08c" stroke-width="3.0" stroke-linecap="round" stroke-linejoin="round"/>
    </g>
  </svg>
</body>
</html>`;
}

const browser = await chromium.launch();

async function render(html, width, height, file) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(html, { waitUntil: 'load' });
  await page.evaluate(() => document.fonts?.ready);
  // Guard against accidental clipping or horizontal overflow.
  const metrics = await page.evaluate(() => ({
    scrollW: document.documentElement.scrollWidth,
    scrollH: document.documentElement.scrollHeight,
    innerW: window.innerWidth,
    innerH: window.innerHeight,
  }));
  if (metrics.scrollW > width || metrics.scrollH > height) {
    throw new Error(`${file}: content overflows ${width}x${height} (${JSON.stringify(metrics)})`);
  }
  await page.screenshot({ path: path.join(PUBLIC, file), type: 'png' });
  await page.close();
  console.log(`wrote public/${file} (${width}x${height})`);
}

try {
  await render(socialHtml(1200, 630), 1200, 630, 'og-image.png');
  await render(socialHtml(1280, 640), 1280, 640, 'social-preview.png');
  await render(appleIconHtml(), 180, 180, 'apple-touch-icon.png');
} finally {
  await browser.close();
}
