# Deployment and release

Siralim Atlas (current release **v3.0.0**, Siralim Industrial) is a static Vite + React PWA hosted on GitHub Pages at https://irulansb.github.io/siralim-atlas/. Deployment is **manual from a local machine** by pushing a built `dist/` snapshot to the `gh-pages` branch. There are **no GitHub Actions, no CI pipeline and no PR checks**; run the local checks yourself before deploying.

This release spans three separate public repositories, each deployed manually:

| Repo | Role | Deploy |
| --- | --- | --- |
| `IrulanSB/siralim-atlas` (this repo) | Static Atlas PWA | `npm run deploy` -> `gh-pages` branch |
| `IrulanSB/iru-api` | Optional cloud backend Worker + KV + cron | `npx wrangler deploy` (see [BACKEND.md](BACKEND.md)) |
| Root portfolio repo (`IrulanSB/IrulanSB.github.io`) | Trimmed landing page with live project cards and anonymous daily visit counter | Existing local Pages deploy; root has its own `api-config.json` |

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

## Deploying Atlas

```bash
# Local checks first
npm test                 # 1,269 Vitest tests across 94 files
python -m unittest discover -s pipeline -p "test_*.py"   # 84 Python tests
# or run them individually:
python pipeline/test_approve_submission.py        # 40
python pipeline/test_build_shared_library.py      # 13
python pipeline/test_extract_icons.py             # 15
python pipeline/test_publish_submission.py        # 7
python pipeline/test_sim_evidence.py              # 2
python pipeline/test_submission_queue.py          # 7
python pipeline/validate_data.py                  # 6609 records + 0 shared builds + 708 scenarios
python pipeline/extract_icons.py --check          # 209 committed icons + manifest + gameIcons.ts
npm run build            # tsc --noEmit + vite build -> dist/
npm run preview -- --host 127.0.0.1 --port 4173   # optional preview
npm run smoke            # 52-check Playwright browser suite in scripts/smoke.mjs (BASE_URL for the preview)
```

Then publish:

```bash
npm run deploy                 # build, then force-push a fresh single-commit gh-pages branch
npm run deploy -- --skip-build # publish existing dist/ (e.g. after previewing that exact build)
npm run deploy -- --dry-run    # build/prepare the gh-pages commit locally and print what would be pushed
```

`scripts/deploy-pages.mjs` creates a temporary git repository from `dist/`, commits all files with a single deploy commit on a fresh `gh-pages` branch and force-pushes it to `origin`. The `main` branch history stays clean and separate from deploy history. Because the branch is replaced each time, Pages always serves exactly the last deployed `dist/`.

After pushing, allow a few seconds for GitHub Pages. If the first deployment fails to appear, confirm the Pages source points at `gh-pages` root, then re-run `npm run deploy`.

## Community backend and root portfolio

- **Atlas runtime config:** `public/api-config.json` ships as `{ "apiBaseUrl": "" }`. Empty means the app is fully static/offline: no community API calls, Shared builds use the bundled `sharedBuilds.json` snapshot (including vote snapshots and Simulated evidence). To enable live votes and In-review rows, deploy `iru-api` once (https://github.com/IrulanSB/iru-api) with Wrangler, paste the free `https://iru-api.<subdomain>.workers.dev` URL into `public/api-config.json` (no trailing slash), then build/deploy Atlas. Never put a GitHub token or secret in `api-config.json` or any static file.
- **`iru-api` deploy summary:** `npm install && npm test && npm run typecheck` -> `npx wrangler login` -> `npx wrangler kv namespace create IRU_KV` (paste id into `wrangler.toml`) -> optional `npx wrangler secret put GITHUB_TOKEN` (fine-grained read-only PAT; raises GitHub limit to 5,000/h) -> `npx wrangler deploy`. Free plan includes Worker + KV + hourly Cron Trigger `17 * * * *`; no GitHub Actions. Full endpoint, cache, privacy and troubleshooting details: [BACKEND.md](BACKEND.md).
- **Root portfolio repo:** keeps its own `api-config.json` (empty = static fallback). With a configured Worker URL it renders trimmed live project cards (latest releases, last-updated timestamp, top-voted Shared build for Atlas) from `GET /v1/site/summary` and an anonymous daily visit counter (`POST /v1/site/hit` once per browser per day with a localStorage pending marker; no cookies/IP/path stored; `GET /v1/site/stats` for display). Live cards/counter stay hidden until configured; static cards remain the fallback. There is no other root analytics. Changing the root site uses its own local Pages deploy, separate from Atlas.
- **FE Field Guide / future apps:** reuse the same Worker through `GET /v1/repos/:repo/releases` and `/v1/repos/:repo/issues` (roadmap/reaction voting) after adding the public repo to `ALLOWED_REPOS`; see [BACKEND.md](BACKEND.md). Optional sync codes remain deferred.
- **No tokens in static sites:** the Worker holds any optional `GITHUB_TOKEN` secret; visitors need no credentials.

## Build output and PWA caching

`vite.config.ts` uses `base: './'`, React and `vite-plugin-pwa` with `registerType: 'autoUpdate'`, a manifest (`start_url: ./`, `scope: ./`, standalone display, maskable/any icons) and shortcuts for **Builds** (`./#/`), **Codex** (`./#/codex`) and **Data** (`./#/codex?tab=data`, the merged Codex Data tab).

Workbox precache:

- `globPatterns: ['**/*.{js,css,html,svg,png,json,woff2}']` precaches the app shell, every lazy route chunk (Home, Workbench, Numbers, Optimize, Compare, Playbook, Codex including the Data tab, build-context Submit, Upgrade, Tutorial), and all committed `public/data/*.json` shards (all gameplay catalogs, `reference.json`, `rules.json`, `meta.json`, `scenarios.json`, `sharedBuilds.json`, etc.) plus `api-config.json`, so Home, Codex/Data, Numbers, Optimize, Compare, Upgrade, Playbook and Submit work offline after first load. The exact precache entry list is generated dynamically from the built assets at build time (route chunks and hashed filenames change with code), not hard-coded in this document. `maximumFileSizeToCacheInBytes` is 8 MB per file (largest shard `traits.json` ~3.8 MB, `scenarios.json` ~3.7 MB).
- `globIgnores: ['sprites/**', 'media/tutorial/**', '404.html', 'og-image.png', 'social-preview.png', 'apple-touch-icon.png']`: sprites, **in-game icons** (`public/sprites/icons/**` is under `sprites/**`), tutorial videos/posters/captions, social images and the 404 page are **not** in the install-time precache.
- **Sprites and icons** (`public/sprites/*.png`, 1,198 battle sprites + `public/sprites/icons/**`, 209 PNGs + manifest) share the runtime `CacheFirst` cache (`atlas-sprites-v1`, up to 2,500 entries, 30-day max age), matched by `/\/sprites\/.*\.png$/` and filled on demand as Codex, Workbench, Data and other pages show them. Icons work offline after they have been viewed online; the app shell and text labels still render without them.
- **Tutorial media** (`public/media/tutorial/**`) is not precached; the Tutorial page streams MP4s on demand when online (or from the browser cache). The 404 fallback, social preview and apple-touch-icon are not needed offline.
- `cleanupOutdatedCaches: true` and `navigateFallback: 'index.html'` keep old deploys from serving stale assets; the app uses hash routing (`HashRouter`) so deep routes work on static Pages without server rewrites.

`public/.nojekyll` is committed and the deploy script also ensures `dist/.nojekyll` exists. Static files include `public/robots.txt`, `public/sitemap.xml`, `public/404.html`, `favicon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `og-image.png`, `social-preview.png` and `api-config.json`.

## Social preview and metadata

- `public/og-image.png` (1200x630) is referenced by `index.html` for Open Graph/Twitter cards at the absolute live URL.
- `public/social-preview.png` (1280x640) is a repository **Social preview** image for GitHub. GitHub does not read this from the repo automatically: upload it manually under **Settings -> General -> Social preview** (or via the repository settings UI) so shared GitHub links show the Atlas banner. `scripts/generate-social.mjs` regenerates the social/brand PNGs with Playwright if copy or branding changes.
- After changing any absolute URL or social image, redeploy and refresh the GitHub social preview upload manually.

## Documentation screenshots

Screenshots referenced by `README.md`, `docs/USAGE.md` and `docs/screenshots/README.md` live in `docs/screenshots/`. They were captured for v3.0.0 from the Siralim Industrial UI with the 2026-12-19 snapshot and four seeded saved builds from the guide-free `scripts/tutorial/seed.mjs` (Hell Knight Endgame/Mid, Animator Endgame, Pyromancer Endgame). Desktop captures are 1440x900 at 1x; `mobile-home.png` is 390x844 at 2x; every PNG is kept under 350 kB.

| File | View |
| --- | --- |
| `home.png` | Home Builds dense table (4 seeded saved builds) with Shared tab, toolbar actions and mini party sprites |
| `workbench.png` | Workbench Edit slot 01: unified roster with Innate/Fused/Artifact trait slots and docked Inspector |
| `fusion-picker.png` | Docked fusion partner picker with live fusion preview (fused trait, effective class, averaged stats) |
| `optimize.png` | Optimize after a fast Safe + Efreet family background run: results header, dual benchmark tiles with Replay sim and Resulting party |
| `compare.png` | Compare arena verdict board: 3 auto-picked saved builds, Arena scenarios (3 auto-picked), contender cards and verdict |
| `playbook.png` | Playbook Full with sticky desktop options rail scrolled to detail levels/sections and paper/sheet chrome |
| `codex.png` | Codex Creatures with all 13 flat category tabs visible and compact creature rows with icons |
| `codex-data.png` | Codex Data tab: Overview trust dashboard with coverage hero, snapshot tiles and coverage table |
| `upgrade.png` | Upgrade Mid -> Endgame saved target: target bar, before/after diff across slots, costs and apply bar |
| `submit.png` | Build-context Submit (`/build/demo_hk_end/submit`): Describe step, fixed build summary, live preview and Checks rail |
| `tutorial.png` | Tutorial: cut switcher, poster/player, chapters rail and quick start |
| `mobile-home.png` | Phone Home (390x844 @2x): dense build rows and bottom navigation |

Regenerate from a running dev or preview server. The script defaults to `http://127.0.0.1:4342/`; use `--base` or `BASE_URL` for another port:

```bash
# Option A: Vite dev server on 4342
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4342 --strictPort
node scripts/tutorial/capture-docs-screenshots.mjs

# Option B: production preview on another port
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
node scripts/tutorial/capture-docs-screenshots.mjs --base=http://127.0.0.1:4173/
```

Optional flags: `--only=home,codex`, `--out=<directory>` and `--base=<url>`. The script seeds builds through `localStorage`, runs a real fast-pool background optimizer job for `optimize.png`, waits for Compare evaluations, selects the saved Upgrade target, opens the docked fusion picker with live preview, scrolls the Playbook rail and keeps every PNG under 350 kB. Large captures are palette-quantized with Pillow (256-colour median cut, then a 128-colour octree fallback). See [`screenshots/README.md`](screenshots/README.md) for captions. Screenshots are documentation assets only (not part of `dist/`).

The tutorial videos/posters/captions come from the tutorial production scripts and live in `public/media/tutorial/` (see [TUTORIAL.md](TUTORIAL.md)); they are built into `dist/` and published with the site, while the MP4 cuts can also be attached to a GitHub Release (`v3.0.0`). Tutorial videos: ~3:30 Feature Tour + ~10:00 Complete Tutorial, music + bold captions, no voice-over; asset names stay the same when cuts are re-captured.

## Release checklist

1. Refresh data snapshots if needed (`data/snapshots/<date>/`, curated files, `data/shared/approved/`), run `npm run data` and review `public/data/meta.json`. If the game install or icons changed, run `python pipeline/extract_icons.py` and check with `--check`; commit the regenerated assets, manifest and `src/lib/gameIcons.ts`.
2. Run Vitest (`npm test` - 1,269 tests / 94 files), Python tests (84), `python pipeline/validate_data.py` (`Validated 6609 records across 10 shards + 0 shared builds + 708 scenarios`), `python pipeline/extract_icons.py --check`, `npm run build` and (against a preview) `npm run smoke`.
3. Confirm tutorial media, `docs/screenshots/` and docs counts are current; regenerate screenshots with `node scripts/tutorial/capture-docs-screenshots.mjs` when the UI changed. Local backup/import/reset behavior is documented in [USAGE.md](USAGE.md).
4. If enabling live community data, deploy `iru-api` (once or for updates) and set `public/api-config.json` (and root repo `api-config.json`) to the Worker URL; otherwise keep `apiBaseUrl` empty for static/offline mode. No backend is required to ship Atlas.
5. `npm run deploy` (or `npm run deploy -- --skip-build` for the exact previewed build). The script creates a fresh single-commit `gh-pages` branch and force-pushes to `origin`; no GitHub Actions or CI is involved.
6. Update the GitHub repository social preview image manually if branding/copy changed; publish a GitHub Release (`v3.0.0`) with tutorial MP4 downloads and release notes.
7. Verify the live site, Tutorial route `#/tutorial`, PWA install/offline behavior (shell/data precached, sprites/icons cached on demand), Settings hub defaults/tools, build-context Submit, Shared/In-review fallback (with empty and configured `api-config.json`) and `docs/screenshots/` links.

No release step runs in GitHub Actions; every build and publish action happens locally.
