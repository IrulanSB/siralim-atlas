// @ts-ignore -- @types/node is not installed in this project; Vitest runs these tests in Node.
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

function read(rel: string): string {
  return fs.readFileSync(new URL(`../../../${rel}`, import.meta.url), 'utf8');
}

const CANONICAL_BRAND = 'Siralim Atlas — Siralim Ultimate Build Planner';
const CANONICAL_DESCRIPTION = 'Plan Siralim Ultimate builds, compare parties, simulate fights, and browse every creature, trait, spell, relic, perk, and source.';

const indexHtml = read('index.html');
const viteConfig = read('vite.config.ts');
const appSource = read('src/App.tsx');
const shellCss = read('src/styles/shell.css');
const paletteCss = read('src/features/command/commandPalette.css');
const paletteSource = read('src/features/command/CommandPalette.tsx');

function jsonLd(): { name?: string; alternateName?: string; description?: string; url?: string } {
  const match = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(indexHtml);
  expect(match, 'index.html carries a JSON-LD block').not.toBeNull();
  return JSON.parse(match![1]) as { name?: string; alternateName?: string; description?: string; url?: string };
}

describe('brand + metadata (index.html, PWA manifest)', () => {
  it('uses the canonical brand in title, Open Graph and Twitter cards and drops the old sourcebook brand', () => {
    expect(indexHtml).toContain(`<title>${CANONICAL_BRAND}</title>`);
    expect(indexHtml).toContain(`<meta property="og:title" content="${CANONICAL_BRAND}" />`);
    expect(indexHtml).toContain(`<meta name="twitter:title" content="${CANONICAL_BRAND}" />`);
    expect(indexHtml).toContain(`<meta name="description" content="${CANONICAL_DESCRIPTION}" />`);
    expect(indexHtml).toContain(`<meta property="og:description" content="${CANONICAL_DESCRIPTION}" />`);
    expect(indexHtml).toContain(`<meta name="twitter:description" content="${CANONICAL_DESCRIPTION}" />`);
    expect(indexHtml).toContain('<meta name="application-name" content="Siralim Atlas" />');
    expect(indexHtml).not.toContain('2.0 Build Planner');
    expect(indexHtml).not.toContain('Sourcebook');
    expect(indexHtml).not.toContain('sourcebook');
    expect(indexHtml).not.toMatch(/\b3\.0\.0\b|\b4\.0\.0\b/);
  });

  it('keeps the existing OG image path for both social cards', () => {
    expect(indexHtml).toContain('<meta property="og:image" content="https://irulansb.github.io/siralim-atlas/og-image.png" />');
    expect(indexHtml).toContain('<meta name="twitter:image" content="https://irulansb.github.io/siralim-atlas/og-image.png" />');
    expect(indexHtml).toContain('<meta property="og:image:alt" content="Siralim Atlas — Siralim Ultimate Build Planner" />');
    expect(indexHtml).toContain('<meta name="twitter:image:alt" content="Siralim Atlas — Siralim Ultimate Build Planner" />');
  });

  it('carries the canonical brand and description in JSON-LD', () => {
    const data = jsonLd();
    expect(data.name).toBe(CANONICAL_BRAND);
    expect(data.alternateName).toBe('Siralim Atlas');
    expect(data.description).toBe(CANONICAL_DESCRIPTION);
    expect(data.url).toBe('https://irulansb.github.io/siralim-atlas/');
  });

  it('ships the canonical manifest name, short_name and description via the PWA plugin', () => {
    expect(viteConfig).toContain(`name: '${CANONICAL_BRAND}'`);
    expect(viteConfig).toContain("short_name: 'Siralim Atlas'");
    expect(viteConfig).toContain(`description: '${CANONICAL_DESCRIPTION}'`);
    expect(viteConfig).not.toContain('2.0 Build Planner');
    expect(viteConfig).not.toContain('Sourcebook');
    // Runtime caching rules stay intact.
    expect(viteConfig).toContain('atlas-sprites-v1');
  });

  it('keeps sprites and animation atlases out of precache and runtime-caches anim assets', () => {
    expect(viteConfig).toMatch(/globIgnores:\s*\[[\s\S]*?'sprites\/\*\*',[\s\S]*?'anim\/\*\*'/);
    expect(viteConfig).toMatch(/urlPattern:\s*\/\\\/anim\\\/manifest\\\.json\$\/,\s*handler:\s*'StaleWhileRevalidate'/);
    expect(viteConfig).toContain("cacheName: 'atlas-anim-manifest-v1'");
    expect(viteConfig).toContain('maxEntries: 4');
    expect(viteConfig).toContain('maxAgeSeconds: 86400');
    expect(viteConfig).toMatch(/urlPattern:\s*\/\\\/anim\\\/\[\^\/\]\+\\\.webp\$\/,\s*handler:\s*'CacheFirst'/);
    expect(viteConfig).toContain("cacheName: 'atlas-anim-v1'");
    expect(viteConfig).toContain('maxEntries: 32');
    expect(viteConfig).toContain('maxAgeSeconds: 2592000');
    // Sprites stay usable offline via their own runtime cache.
    expect(viteConfig).toContain("cacheName: 'atlas-sprites-v1'");
    expect(viteConfig).toMatch(/urlPattern:\s*\/\\\/sprites\\\/\.\*\\\.png\$\/,\s*handler:\s*'CacheFirst'/);
  });
});

describe('app shell integration (src/App.tsx)', () => {
  it('lazy-loads SettingsPage on /settings and drops the old Settings drawer', () => {
    expect(appSource).toContain("import('./features/settings/SettingsPage')");
    expect(appSource).toContain('m.SettingsPage');
    expect(appSource).toContain('<Route path="/settings" element={<SettingsPage />} />');
    expect(appSource).not.toContain('SettingsSheet');
    expect(appSource).not.toContain('settingsOpen');
    expect(appSource).not.toContain('onOpenSettings={openSettings} />');
  });

  it('keeps the 3-tab nav, legacy redirects and the shared build route', () => {
    expect(appSource).toContain('path="/" element={<HomePage />}');
    expect(appSource).toContain('path="/guides" element={<Navigate to="/" replace />}');
    expect(appSource).toContain('path="/submit" element={<Navigate to="/" replace />}');
    expect(appSource).toContain('path="/data" element={<Navigate to="/codex?tab=data" replace />}');
    expect(appSource).toContain('path="/tutorial" element={<TutorialPage />}');
    expect(appSource).toContain('path="/shared/:slug" element={<SharedBuildPage />}');
    expect(appSource).toContain("import('./features/home/SharedBuildPage').then((m) => ({ default: m.SharedBuildPage }))");
    expect(appSource).not.toContain('brand-sub');
    expect(appSource).not.toContain('2.0 Build Planner');
    // Primary nav labels remain Builds / Compare / Codex.
    expect(appSource).toContain('<span>Builds</span>');
    expect(appSource).toContain('<span>Compare</span>');
    expect(appSource).toContain('<span>Codex</span>');
  });

  it('routes the topbar gear and Ctrl/Cmd+, to /settings with dedupe and palette close', () => {
    expect(appSource).toContain('key !== \'k\' && key !== \',\'');
    expect(appSource).toContain('setPaletteOpen(false);');
    expect(appSource).toContain("if (pathnameRef.current !== '/settings') navigate('/settings');");
    expect(appSource).toContain('className={`topbar-tool topbar-settings');
    expect(appSource).toContain('aria-label="Settings"');
    expect(appSource).toContain('aria-current={settingsRoute ? \'page\' : undefined}');
  });

  it('shows Search + OS-aware Ctrl/⌘ K in the topbar trigger at all widths', () => {
    expect(appSource).toContain('detectModKey');
    expect(appSource).toContain('cmdk-trigger-label">Search</span>');
    expect(appSource).toContain('<Kbd>{modKey}</Kbd><Kbd>K</Kbd>');
    expect(appSource).toContain('Search and jump (${paletteShortcutLabel})');
    expect(shellCss).toContain('.topbar-tools .cmdk-trigger-hint');
    expect(shellCss).toMatch(/@media \(max-width: 720px\)[\s\S]*?\.topbar-tools \.cmdk-trigger-hint \{ display: none; \}/);
    expect(shellCss).not.toContain('.brand-sub');
  });

  it('renders the full footer with external + in-app links, disclaimer and pinned shell wrapper', () => {
    expect(appSource).toContain('app-shell');
    expect(appSource).toContain('>GitHub</a>');
    expect(appSource).toContain('>Changelog</a>');
    expect(appSource).toContain('EXTERNAL_LINKS.changelog.href');
    expect(appSource).not.toContain('>Releases</a>');
    expect(appSource).not.toContain('EXTERNAL_LINKS.releases');
    expect(appSource).not.toContain('/releases');
    expect(appSource).toContain('>Siralim Wiki</a>');
    expect(appSource).toContain('to="/owner">Owner</Link>');
    expect(appSource).not.toContain('to="/tutorial">Tutorial</Link>');
    expect(appSource).toContain('to="/codex?tab=data">Data</Link>');
    expect(appSource).toContain('to="/settings">Settings</Link>');
    expect(appSource).toContain('An unofficial fan-made planner. Not affiliated with or endorsed by Thylacine Studios.');
    expect(appSource).toContain('No accounts. No tracking. Saved builds stay on this device.');
  });

  it('points the primary Compare tab at the build Compare route on live build routes', () => {
    expect(appSource).toContain('function compareNavTarget');
    expect(appSource).toContain("matchPath('/build/:id/*', pathname)");
    expect(appSource).toContain('`/build/${buildId}/compare`');
    expect(appSource).toContain(": '/compare'");
    expect(appSource).toContain('const compare = compareNavTarget(pathname, builds);');
    expect(appSource).toContain('<NavLink to={compare.to}');
    expect(appSource).toContain('buildsSection && !compare.active');
    expect(appSource).toContain('compare.to, compare.active');
  });

  it('keeps one in-build Compare entry on phones as a 44px topbar link', () => {
    expect(appSource).toContain('topbar-tool topbar-compare');
    expect(appSource).toContain('aria-label="Compare"');
    expect(shellCss).toMatch(/\.topbar-tools \.topbar-tool\.topbar-compare\s*\{[^}]*display:\s*none/);
    expect(shellCss).toMatch(/\.topbar-tools \.topbar-tool\.topbar-compare\.is-active\s*\{/);
    expect(shellCss).toMatch(/@media \(max-width: 720px\)[\s\S]*?\.topbar\.is-build \.topbar-tools \.topbar-tool\.topbar-compare\s*\{[^}]*display:\s*inline-flex;[^}]*height:\s*44px;[^}]*min-width:\s*44px/);
  });

  it('passes only open/onClose to the rewritten CommandPalette', () => {
    expect(appSource).toContain('<CommandPalette open={paletteOpen} onClose={closePalette} />');
  });
});

describe('command palette component + flat 760px styles', () => {
  it('implements the flat 760px command center without gradients, blur, glow or 16px radii', () => {
    expect(paletteCss).toContain('max-width: 760px');
    expect(paletteCss).not.toMatch(/backdrop-filter/);
    expect(paletteCss).not.toMatch(/linear-gradient|radial-gradient/);
    expect(paletteCss).not.toMatch(/drop-shadow/);
    expect(paletteCss).not.toMatch(/border-radius:\s*(1[0-9]|[2-9][0-9])px/);
    expect(paletteCss).toContain('@media (prefers-reduced-motion: reduce)');
    expect(paletteCss).toContain('@media (max-width: 720px)');
    expect(paletteCss).toMatch(/\.cmdk-type\s*\{[^}]*height:\s*40px/);
    expect(paletteCss).toMatch(/\.cmdk-row\s*\{[^}]*min-height:\s*44px/);
  });

  it('wires scopes, typed tabs, build picker, share modal, recents and update check', () => {
    expect(paletteSource).toContain('PALETTE_SCOPES');
    expect(paletteSource).toContain('role="dialog"');
    expect(paletteSource).toContain('aria-modal="true"');
    expect(paletteSource).toContain('role="combobox"');
    expect(paletteSource).toContain('role="listbox"');
    expect(paletteSource).toContain('role="option"');
    expect(paletteSource).toContain('aria-activedescendant');
    expect(paletteSource).toContain('aria-selected');
    expect(paletteSource).toContain('cycleTypeTab');
    expect(paletteSource).toContain('cycleScope');
    expect(paletteSource).toContain('checkForUpdates');
    expect(paletteSource).toContain('rememberRecentId');
    expect(paletteSource).toContain('ShareBuildModal');
    expect(paletteSource).toContain('buildToolRoute');
    expect(paletteSource).toContain("item.action.type === 'show-type'");
    expect(paletteSource).toContain('Choose a build for');
    expect(paletteSource).not.toContain('+{group.more}');
    // Lazy index: built only while the palette is mounted for open / closing.
    expect(paletteSource).toContain('render\n      ? buildCommandIndex');
  });
});

describe('shell.css stacking + mobile budget', () => {
  it('defines the z-index budget for topbar/mobile nav/palette/modal/toast and drops the retired bottom job strip', () => {
    expect(shellCss).toContain('--shell-z-topbar: 60');
    expect(shellCss).toContain('--shell-z-mobile-nav: 70');
    expect(shellCss).toContain('--shell-z-palette: 97');
    expect(shellCss).toContain('--shell-z-modal: 100');
    expect(shellCss).toContain('--shell-z-toast: 120');
    expect(shellCss).not.toContain('--shell-z-jobstrip');
    expect(shellCss).not.toContain('.opt-jobstrip');
    expect(shellCss).not.toContain('body.has-opt-jobstrip');
    expect(shellCss).toContain('bottom: calc(var(--shell-mobile-nav-h) + 10px + env(safe-area-inset-bottom));');
    expect(shellCss).toContain('padding-bottom: calc(var(--shell-mobile-nav-h) + env(safe-area-inset-bottom));');
    expect(paletteCss).toContain('z-index: 97');
    expect(paletteCss).not.toContain('z-index: 96');
  });

  it('pins the footer, keeps the disclaimer wrapping and sizes mobile touch targets', () => {
    expect(shellCss).toMatch(/\.app-shell\s*\{[^}]*display:\s*flex;[^}]*flex-direction:\s*column/);
    expect(shellCss).toMatch(/\.footer-note\s*\{[^}]*white-space:\s*normal/);
    expect(shellCss).toMatch(/\.app-main\s*\{[^}]*flex:\s*1 0 auto/);
    expect(shellCss).toMatch(/\.site-footer\s*\{[^}]*flex:\s*none/);
    expect(shellCss).toMatch(/@media \(max-width: 720px\)\s*\{[\s\S]*?:root\s*\{\s*--header-h:\s*44px;\s*\}/);
    expect(shellCss).toMatch(/\.topbar-tools \.topbar-tool\s*\{\s*height:\s*40px;\s*min-width:\s*40px/);
    expect(shellCss).toContain('height: calc(var(--shell-mobile-nav-h) + env(safe-area-inset-bottom));');
    expect(shellCss).toContain('.mobile-nav-link.is-active { color: var(--gold-bright); background: #171b16; }');
    expect(shellCss).toContain('.footer-link { display: inline-flex; align-items: center; min-height: 40px;');
  });
});
