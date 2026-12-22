# Deployment and release

Siralim Atlas (current release **v2.1.0**, Obsidian Codex) is a static Vite + React PWA hosted on GitHub Pages at https://irulansb.github.io/siralim-atlas/. Deployment is **manual from a local machine** by pushing a built `dist/` snapshot to the `gh-pages` branch. There are **no GitHub Actions, no CI pipeline and no PR checks**; run the local checks yourself before deploying.

## One-time GitHub Pages setup

The site is served from the `gh-pages` branch root of `IrulanSB/siralim-atlas` as a project page (no custom domain).

1. In GitHub: **Settings -> Pages -> Build and deployment** -> source **Deploy from a branch** -> branch **`gh-pages`**, folder **`/` (root)**. The deploy script also includes `.nojekyll` so files/folders starting with underscores are served.
2. Or configure with the GitHub CLI:

   ```bash
   gh api -X PUT repos/IrulanSB/siralim-atlas/pages \
     -f build_type=legacy -f "source[branch]=gh-pages" -f "source[path]=/"
   ```

3. The repository must have a git `origin` remote pointing at the GitHub repo and local credentials/SSH configured for push. The script reads `git remote get-url origin`, `git config user.name/email` (falling back to `Siralim Atlas Deploy <deploy@localhost>`) and force-pushes the generated branch.

If you fork and rename the repository or use a user site, update `base` in `vite.config.ts` (currently `./` so relative asset paths work on any subpath) and the absolute URLs in `index.html` (canonical/Open Graph/Twitter/JSON-LD), `public/404.html`, `public/robots.txt` and `public/sitemap.xml`.

## Deploying

```bash
# Local checks first
npm test                 # 1,173 Vitest tests across 87 files
python -m unittest discover -s pipeline -p "test_*.py"   # 74 Python tests
# or run them individually:
python pipeline/test_approve_submission.py        # 36
python pipeline/test_build_shared_library.py      # 11
python pipeline/test_build_atlas_guides.py        # 12
python pipeline/test_extract_icons.py             # 15
python pipeline/validate_data.py                  # 6,609 records + 0 shared + 12 guides + 708 scenarios
python pipeline/extract_icons.py --check          # 209 committed icons + manifest + gameIcons.ts
npm run build            # tsc --noEmit + vite build -> dist/
npm run preview -- --host 127.0.0.1 --port 4173   # optional preview
npm run smoke            # Playwright browser suite in scripts/smoke.mjs (set BASE_URL against the preview)
```

Then publish:

```bash
npm run deploy                 # build, then force-push a fresh single-commit gh-pages branch
npm run deploy -- --skip-build # publish existing dist/ (e.g. after previewing that exact build)
npm run deploy -- --dry-run    # build/prepare the gh-pages commit locally and print what would be pushed
```

`scripts/deploy-pages.mjs` creates a temporary git repository from `dist/`, commits all files with a single deploy commit on a fresh `gh-pages` branch and force-pushes it to `origin`. The `main` branch history stays clean and separate from deploy history. Because the branch is replaced each time, Pages always serves exactly the last deployed `dist/`.

After pushing, allow a few seconds for GitHub Pages. If the first deployment fails to appear, confirm the Pages source points at `gh-pages` root, then re-run `npm run deploy`.

## Build output and PWA caching

`vite.config.ts` uses `base: './'`, React and `vite-plugin-pwa` with `registerType: 'autoUpdate'`, a manifest (`start_url: ./`, `scope: ./`, standalone display, maskable/any icons) and shortcuts for **Builds** (`./#/`), **Codex** (`./#/codex`) and **Data** (`./#/data`).

Workbox precache:

- `globPatterns: ['**/*.{js,css,html,svg,png,json,woff2}']` precaches the app shell, every lazy route chunk (Home, Workbench, Fusion Board, Numbers, Optimize, Compare, Playbook, Codex, Data, Submit, guides, Upgrade, Tutorial), and the committed `public/data/*.json` shards (all gameplay catalogs, `reference.json`, `rules.json`, `meta.json`, `scenarios.json`, `atlasGuides.json`, `sharedBuilds.json`, etc.) so Home, Codex, Numbers, Optimize, Compare, Atlas guides, Upgrade, Playbook and Data work offline after first load. The precache now has more entries than v2.0 because of the added routes/chunks and generated shards. `maximumFileSizeToCacheInBytes` is 8 MB per file (largest shard `traits.json` ~3.8 MB, `scenarios.json` ~3.7 MB).
- `globIgnores: ['sprites/**', 'media/tutorial/**', '404.html', 'og-image.png', 'social-preview.png', 'apple-touch-icon.png']`: sprites, **in-game icons** (`public/sprites/icons/**` is under `sprites/**`), tutorial videos/posters/captions, social images and the 404 page are **not** in the install-time precache.
- **Sprites and icons** (`public/sprites/*.png`, 1,198 battle sprites + `public/sprites/icons/**`, 209 PNGs + manifest) share the runtime `CacheFirst` cache (`atlas-sprites-v1`, up to 2,500 entries, 30-day max age), matched by `/\/sprites\/.*\.png$/` and filled on demand as Codex, Workbench, Fusion Board, Data and other pages show them. Icons work offline after they have been viewed online; the app shell and text labels still render without them.
- **Tutorial media** (`public/media/tutorial/**`) is not precached; the Tutorial page streams MP4s on demand when online (or from the browser cache). The 404 fallback, social preview and apple-touch-icon are not needed offline.
- `cleanupOutdatedCaches: true` and `navigateFallback: 'index.html'` keep old deploys from serving stale assets; the app uses hash routing (`HashRouter`) so deep routes work on static Pages without server rewrites.

`public/.nojekyll` is committed and the deploy script also ensures `dist/.nojekyll` exists. Static files include `public/robots.txt`, `public/sitemap.xml`, `public/404.html`, `favicon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `og-image.png` and `social-preview.png`.

## Social preview and metadata

- `public/og-image.png` (1200x630) is referenced by `index.html` for Open Graph/Twitter cards at the absolute live URL.
- `public/social-preview.png` (1280x640) is a repository **Social preview** image for GitHub. GitHub does not read this from the repo automatically: upload it manually under **Settings -> General -> Social preview** (or via the repository settings UI) so shared GitHub links show the Atlas banner. `scripts/generate-social.mjs` regenerates the social/brand PNGs with Playwright if copy or branding changes.
- After changing any absolute URL or social image, redeploy and refresh the GitHub social preview upload manually.

## Documentation screenshots

Screenshots referenced by `README.md`, `docs/USAGE.md` and `docs/screenshots/README.md` live in `docs/screenshots/`. They were captured in v2.1.0 from the Obsidian Codex UI with the 2026-12-19 snapshot and four seeded Atlas stage builds (`scripts/tutorial/seed.mjs`). Desktop captures are 1440×900 at 1×; `mobile-home.png` is 390×844 at 2×; every PNG is kept under 350 kB.

| File | View |
| --- | --- |
| `home.png` | Home Saved builds in Cards (4 seeded Atlas builds) with Atlas builds tab |
| `workbench.png` | Workbench Edit slot 01: party rail, six-section flow, Advisor/Checks/Sources strip |
| `fusion-board.png` | Full-screen Fusion Board route (`/build/demo_hk_end/fusion`): slots, trait-first browser/shelf and fused-trait preview |
| `optimize.png` | Optimize Safe + Efreet family results: Results header, dual benchmark tiles with Replay sim and Resulting party |
| `compare.png` | Compare arena verdict board: 3 auto-picked saved builds, arena scenarios and contenders |
| `playbook.png` | Playbook Full (70 pages) chrome, pager and cover sheet |
| `codex.png` | Codex Creatures compact grouped list with in-game icons and trait previews |
| `guide.png` | Atlas guide Endgame hero, party lineup, stage stepper and stage plan |
| `upgrade.png` | Upgrade plan Mid build targeting Late: target selects, target summary, cost tiles and action toolbar |
| `data.png` | Data Overview trust dashboard |
| `tutorial.png` | Tutorial video-first page: cut switcher, poster/player, chapters and quick start |
| `mobile-home.png` | Phone Home (390×844 @2×): Saved cards and bottom navigation |

Regenerate from a running dev or preview server (the script defaults to `http://127.0.0.1:4342/`; use `--base` or `BASE_URL` for another port):

```bash
# Option A: Vite dev server on 4342
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4342 --strictPort
node scripts/tutorial/capture-docs-screenshots.mjs

# Option B: production preview on another port
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
node scripts/tutorial/capture-docs-screenshots.mjs --base=http://127.0.0.1:4173/
```

Optional flags: `--only=home,codex`, `--out=<directory>` and `--base=<url>`. The script runs a real local optimizer search for `optimize.png` and waits for Compare evaluations to settle. Large captures are palette-quantized with Pillow (256-colour median cut, then a 128-colour octree fallback) to stay under 350 kB. See [`screenshots/README.md`](screenshots/README.md) for captions. Screenshots are documentation assets only (not part of `dist/`).

The tutorial videos/posters/captions come from the tutorial production scripts and live in `public/media/tutorial/` (see [TUTORIAL.md](TUTORIAL.md)); they are built into `dist/` and published with the site, while the MP4 cuts can also be attached to a GitHub Release (`v2.1.0`). Tutorial videos: Feature Tour 4:30 + Complete Tutorial 12:50 (music + captions, no voice-over); asset names stay the same if the cuts are re-captured against the redesigned UI.

## Release checklist

1. Refresh data snapshots if needed (`data/snapshots/<date>/`, curated files, `data/guides/`, `data/shared/approved/`), run `npm run data` and review `public/data/meta.json`. If the game install or icons changed, run `python pipeline/extract_icons.py` and check with `--check`; commit the regenerated assets, manifest and `src/lib/gameIcons.ts`.
2. Run Vitest (`npm test` - 1,173 tests / 87 files), Python tests (74), `python pipeline/validate_data.py`, `npm run build` and (against a preview) `npm run smoke`.
3. Confirm tutorial media, `docs/screenshots/` and docs counts are current; regenerate screenshots with `node scripts/tutorial/capture-docs-screenshots.mjs` when the UI changed. Local backup/import/reset behavior is documented in [USAGE.md](USAGE.md).
4. `npm run deploy` (or `npm run deploy -- --skip-build` for the exact previewed build). The script creates a fresh single-commit `gh-pages` branch and force-pushes to `origin`; no GitHub Actions or CI is involved.
5. Update the GitHub repository social preview image manually if branding/copy changed; publish a GitHub Release (`v2.1.0`) with tutorial MP4 downloads if desired.
6. Verify the live site, Tutorial route `#/tutorial`, PWA install/offline behavior (shell/data precached, sprites/icons cached on demand), Settings backup/import/reset and `docs/screenshots/` links.

No release step runs in GitHub Actions; every build and publish action happens locally.
