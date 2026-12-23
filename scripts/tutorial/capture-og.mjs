#!/usr/bin/env node
/**
 * Renders the canonical 1200x630 Open Graph / social share images from real app art:
 *   public/og-image.png       (workbench screenshot + party sprites)
 *   public/social-preview.png (optimize live-stage screenshot + party sprites)
 *
 *   node scripts/tutorial/capture-og.mjs
 *   node scripts/tutorial/capture-og.mjs --out=C:/Windows/Temp/opencode/og-draft
 *
 * Uses Playwright Chromium (deviceScaleFactor 1, 1200x630) and inlines real sprites from
 * public/sprites/ plus fresh screenshots from docs/screenshots/. Pillow (optional) keeps the
 * final PNGs under 450 kB.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const args = process.argv.slice(2);
const opt = (name, fallback = '') => {
  const hit = args.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const OUT = path.resolve(opt('out', path.join(ROOT, 'public')));
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
const SPRITES = path.join(ROOT, 'public', 'sprites');
const PYTHON = process.env.PYTHON || [
  'C:/Users/iru/AppData/Roaming/uv/python/cpython-3.13-windows-x86_64-none/python.exe',
  'python',
].find((p) => p === 'python' || fs.existsSync(p));
fs.mkdirSync(OUT, { recursive: true });

const dataUri = (file) => {
  if (!fs.existsSync(file)) throw new Error(`missing image: ${file}`);
  return `data:image/png;base64,${fs.readFileSync(file).toString('base64')}`;
};

const CREATURES = [
  { name: 'Asura Bonebreaker', sprite: 'spr_crits_battle_2126.png', role: 'Chaos · Asura' },
  { name: 'Asura Heartripper', sprite: 'spr_crits_battle_2129.png', role: 'Fusion partner' },
  { name: 'Wildfire Efreet', sprite: 'spr_crits_battle_2298.png', role: 'Sorcery · Efreet' },
  { name: 'Frostfire Efreet', sprite: 'spr_crits_battle_2295.png', role: 'Fusion partner' },
  { name: 'Skeleton Sniper', sprite: 'spr_crits_battle_1747.png', role: 'Death · Skeleton' },
  { name: 'Shadow Reaper', sprite: 'spr_crits_battle_1635.png', role: 'Death · Reaper' },
];

function html({ shotFile, shotAlt, tagline, chips, badge }) {
  const shot = dataUri(path.join(SHOTS, shotFile));
  const sprites = CREATURES.map((c) => `
    <div class="crit">
      <span class="crit-art"><img src="${dataUri(path.join(SPRITES, c.sprite))}" alt=""></span>
      <span class="crit-copy"><b>${c.name}</b><i>${c.role}</i></span>
    </div>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; width: 1200px; height: 630px; overflow: hidden; background: #0d100d; color: #e6e9e0;
      font-family: 'Segoe UI', 'Inter', system-ui, -apple-system, sans-serif; }
    .bg { position: absolute; inset: 0; background: linear-gradient(135deg, #1c221c 0%, #11150f 46%, #0b0e0a 100%); }
    .grid { position: absolute; inset: 0; background-image: linear-gradient(rgba(192,162,92,.06) 1px, transparent 1px), linear-gradient(90deg, rgba(192,162,92,.06) 1px, transparent 1px); background-size: 48px 48px;
      -webkit-mask-image: linear-gradient(120deg, #000 10%, rgba(0,0,0,.35) 62%, transparent 96%); mask-image: linear-gradient(120deg, #000 10%, rgba(0,0,0,.35) 62%, transparent 96%); }
    .topbar { position: absolute; left: 0; top: 0; right: 0; height: 5px; background: #c0a25c; }
    .frame { position: absolute; inset: 22px; border: 1px solid #3a3d2c; border-radius: 2px; }
    .frame::before, .frame::after { content: ''; position: absolute; width: 26px; height: 26px; border: 2px solid #c0a25c; }
    .frame::before { left: -1px; top: -1px; border-right: 0; border-bottom: 0; }
    .frame::after { right: -1px; bottom: -1px; border-left: 0; border-top: 0; }
    .left { position: absolute; left: 58px; top: 60px; width: 590px; }
    .brand { display: flex; align-items: center; gap: 10px; font-family: 'Cascadia Code', Consolas, monospace; font-size: 16px; font-weight: 700; letter-spacing: .16em; text-transform: uppercase; color: #e2c47a; }
    .brand svg { width: 28px; height: 28px; }
    .title { margin: 22px 0 0; font-family: 'Trebuchet MS', 'Segoe UI', sans-serif; font-size: 82px; line-height: .96; font-weight: 800; letter-spacing: -0.035em; color: #f4f5ee; }
    .title span { color: #e2c47a; }
    .subtitle { margin: 12px 0 0; font-size: 29px; line-height: 1.16; font-weight: 700; letter-spacing: -0.01em; color: #dfe3d6; }
    .rule { width: 132px; height: 3px; margin: 22px 0 18px; background: #c0a25c; }
    .tagline { margin: 0; font-size: 20px; line-height: 1.36; font-weight: 500; color: #c4c9bc; max-width: 540px; }
    .chips { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 22px; }
    .chip { display: inline-flex; align-items: center; height: 29px; padding: 0 9px; border: 1px solid #6a623c; border-radius: 2px; background: #101410; color: #e2c47a; font-family: 'Cascadia Code', Consolas, monospace; font-size: 13px; font-weight: 700; white-space: nowrap; }
    .foot { position: absolute; left: 58px; bottom: 42px; display: flex; align-items: center; gap: 12px; font-family: 'Cascadia Code', Consolas, monospace; font-size: 14.5px; font-weight: 600; color: #99a190; }
    .foot b { color: #e2c47a; font-weight: 700; }
    .foot i { font-style: normal; color: #6f7768; }
    .right { position: absolute; right: 54px; top: 56px; width: 490px; }
    .shot-wrap { position: relative; padding: 7px; border: 1px solid #6a623c; background: #101410; box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45); }
    .shot-wrap::before { content: ''; position: absolute; left: 14px; right: 14px; top: -1px; height: 2px; background: #c0a25c; }
    .shot { display: block; width: 100%; aspect-ratio: 16 / 10; object-fit: cover; object-position: top left; border: 1px solid #2b2f24; }
    .shot-badge { position: absolute; right: 14px; bottom: 14px; padding: 4px 8px; border: 1px solid #6a623c; background: rgba(12, 16, 12, 0.94); color: #e2c47a; font-family: 'Cascadia Code', Consolas, monospace; font-size: 12.5px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; }
    .party { margin-top: 14px; padding: 8px; border: 1px solid #3a3d2c; background: #101410; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
    .crit { display: flex; align-items: center; gap: 7px; min-width: 0; padding: 5px 7px; border: 1px solid #2b2f24; background: #0c100c; }
    .crit-art { width: 38px; height: 38px; flex: none; display: grid; place-items: center; border: 1px solid #3a3d2c; background: #141a14; }
    .crit-art img { width: 34px; height: 34px; object-fit: contain; image-rendering: pixelated; }
    .crit-copy { display: flex; flex-direction: column; min-width: 0; gap: 1px; }
    .crit-copy b { font-size: 11.5px; font-weight: 700; color: #e6e9e0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .crit-copy i { font-style: normal; font-size: 10.5px; color: #99a190; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .stamp { position: absolute; right: 54px; top: 34px; }
  </style></head><body>
    <div class="bg"></div><div class="grid"></div><div class="topbar"></div><div class="frame"></div>
    <div class="left">
      <div class="brand">
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 1.8 21 7v10l-9 5.2L3 17V7l9-5.2Z" fill="rgba(192,162,92,.14)" stroke="#e2c47a" stroke-width="1.4" stroke-linejoin="round"/><path d="M12 5.3 16.5 12 12 18.7 7.5 12 12 5.3Z" fill="#c0a25c"/></svg>
        Siralim Atlas
      </div>
      <h1 class="title">Siralim <span>Atlas</span></h1>
      <p class="subtitle">Siralim Ultimate Build Planner</p>
      <div class="rule"></div>
      <p class="tagline">${tagline}</p>
      <div class="chips">${chips.map((c) => `<span class="chip">${c}</span>`).join('')}</div>
    </div>
    <div class="right">
      <div class="shot-wrap">
        <img class="shot" src="${shot}" alt="${shotAlt}">
        <span class="shot-badge">${badge}</span>
      </div>
      <div class="party">${sprites}</div>
    </div>
    <div class="foot"><b>irulansb.github.io/siralim-atlas</b><i>·</i>Fan-made planner<i>·</i>Offline-ready PWA<i>·</i>No accounts</div>
  </body></html>`;
}

const VARIANTS = [
  {
    file: 'og-image.png',
    shotFile: 'workbench.png',
    shotAlt: 'Siralim Atlas workbench showing the party roster and inspector',
    tagline: 'Build planner, simulator & 1,003-scenario encounter library. Plan a party, test fights, compare builds, optimize and print a Playbook.',
    chips: ['1,362 creatures', '747 spells', '1,003 scenarios', '43 specializations'],
    badge: 'Build planner',
  },
  {
    file: 'social-preview.png',
    shotFile: 'optimize-live.png',
    shotAlt: 'Siralim Atlas optimizer running the full-width live theatre during a background job',
    tagline: 'Build planner, simulator & 1,003-scenario encounter library. Modeled outcomes, background optimizer, Codex and honest source labels.',
    chips: ['1,362 creatures', '747 spells', '1,003 scenarios', 'Live optimizer theatre'],
    badge: 'Optimize live',
  },
];

const browser = await chromium.launch({ args: ['--force-color-profile=srgb', '--disable-lcd-text'] });
try {
  for (const v of VARIANTS) {
    const context = await browser.newContext({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1, colorScheme: 'dark' });
    const page = await context.newPage();
    await page.setContent(html(v), { waitUntil: 'load' });
    await page.evaluate(() => document.fonts?.ready);
    await page.waitForTimeout(250);
    const out = path.join(OUT, v.file);
    await page.screenshot({ path: out, type: 'png', animations: 'disabled' });
    await context.close();
    // Keep share images light (<= 480 kB) via Pillow quantization when needed.
    if (fs.statSync(out).size > 480 * 1024) {
      const code = `from PIL import Image; import sys; p=sys.argv[1]; im=Image.open(p).convert('RGB'); im.quantize(colors=256, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.FLOYDSTEINBERG).save(p, optimize=True)`;
      const res = spawnSync(PYTHON, ['-c', code, out], { encoding: 'utf8' });
      if (res.status !== 0) console.warn('  quantize failed:', (res.stderr || '').trim().slice(0, 160));
    }
    console.log(`${v.file.padEnd(20)} ${(fs.statSync(out).size / 1024).toFixed(1)} kB`);
  }
} finally {
  await browser.close();
}
