# Deployment and release

Siralim Atlas (current release **v4.0.0 "Siralim Industrial"**, the final public/marketing release of the Siralim Industrial line) is a static Vite + React PWA hosted on GitHub Pages at https://irulansb.github.io/siralim-atlas/. Deployment is **manual from a local machine** by pushing a built `dist/` snapshot to the `gh-pages` branch. There are **no GitHub Actions, no CI pipeline and no PR checks**; run the local checks yourself before deploying. Version `4.0.0` is shown in the app only under **Settings → About & updates**.

This release spans three separate public repositories, each deployed manually:

| Repo | Role | Deploy |
| --- | --- | --- |
| `IrulanSB/siralim-atlas` (this repo) | Static Atlas PWA | `npm run deploy` → `gh-pages` branch |
| `IrulanSB/iru-api` | Community backend Worker + D1 + KV + cron | `npx wrangler deploy` (see [BACKEND.md](BACKEND.md)) |
| Root portfolio repo (`IrulanSB/IrulanSB.github.io`) | Trimmed landing page with live project cards and anonymous daily visit counter | Existing local Pages deploy; root has its own `api-config.json` |

## One-time GitHub Pages setup

The site is served from the `gh-pages` branch root of `IrulanSB/siralim-atlas` as a project page (no custom domain).

1. In GitHub: **Settings → Pages → Build and deployment** → source **Deploy from a branch** → branch **`gh-pages`**, folder **`/` (root)**. The deploy script also includes `.nojekyll` so files/folders starting with underscores are served.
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
npm test                 # 1,576 Vitest tests across 122 files
python -m unittest discover -s pipeline -p "test_*.py"   # 123 Python tests
# or run them individually:
python pipeline/test_approve_submission.py        # 40
python pipeline/test_build_shared_library.py      # 13
python pipeline/test_extract_animations.py        # 11
python pipeline/test_extract_icons.py             # 15
python pipeline/test_extract_sprites.py           # 13
python pipeline/test_iru_api.py                   # 8
python pipeline/test_publish_submission.py        # 11
python pipeline/test_sim_evidence.py              # 2
python pipeline/test_submission_queue.py          # 10
python pipeline/validate_data.py                  # 6609 records + 0 shared builds + 1003 scenarios
python pipeline/extract_icons.py --check          # 209 committed icons + manifest + gameIcons.ts
python pipeline/extract_sprites.py --check        # 1358 battle sprites; 1362/1362 creatures mapped
python pipeline/extract_animations.py --check     # 23 WebP atlases / 1080 sprites / 11327 frames
npm run build            # tsc --noEmit + vite build -> dist/
npm run preview -- --host 127.0.0.1 --port 4173   # optional preview
npm run smoke            # 23-check Playwright browser suite in scripts/smoke.mjs (BASE_URL for the preview)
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

- **Atlas runtime config:** `public/api-config.json` carries the live Worker URL and public Turnstile site key (`{ "apiBaseUrl": "https://iru-api.iru-api.workers.dev", "turnstileSiteKey": "0x4AAAAAAG9UKVAenfInN-2U" }`). An empty/invalid `apiBaseUrl` disables every community API call and returns the app to static/offline snapshot mode. **Never put `ADMIN_TOKEN`, `TURNSTILE_SECRET`, `BALLOT_SECRET` or `GITHUB_TOKEN` in `api-config.json` or any static file.**
- **`iru-api` v4 deploy summary:** `npm install && npm test && npm run typecheck` (140 tests across 4 files) → `npx wrangler login` → create/apply D1 `ATLAS_DB` (`iru-api-atlas`, `npx wrangler d1 create iru-api-atlas` + `npx wrangler d1 migrations apply ATLAS_DB --remote`) → create KV `IRU_KV` and paste its id in `wrangler.toml` → set secrets `ADMIN_TOKEN`, `TURNSTILE_SECRET`, `BALLOT_SECRET`, and optional `GITHUB_TOKEN` (fine-grained read-only PAT for legacy GitHub reads) → set the public `TURNSTILE_SITE_KEY` in `[vars]` → `npx wrangler deploy`. Free plan includes Worker + D1 + KV + hourly Cron Trigger `17 * * * *`; no GitHub Actions. Full schema, endpoints, cache, privacy and troubleshooting details: [BACKEND.md](BACKEND.md).
- **Owner pipeline:** set `IRU_API_URL=https://iru-api.iru-api.workers.dev` and `ADMIN_TOKEN` (or use the local fallback token file) for `pipeline/submission_queue.py` / `pipeline/publish_submission.py`; see [SUBMISSIONS.md](../SUBMISSIONS.md). After approving a build, the pipeline commits `data/shared/approved/<slug>.json`, `public/data/sharedBuilds.json` and `public/data/meta.json` locally; **it never pushes or deploys** — review that commit, then run `npm run deploy`.
- **Root portfolio repo:** keeps its own `api-config.json` (empty = static fallback). With a configured Worker URL it renders trimmed live project cards (latest releases, last-updated timestamp, top-voted Shared build for Atlas) from `GET /v1/site/summary` and an anonymous daily visit counter (`POST /v1/site/hit` once per browser per day with a localStorage pending marker; no cookies/IP/path stored; `GET /v1/site/stats` for display). Live cards/counter stay hidden until configured; static cards remain the fallback. There is no other root analytics.
- **FE Field Guide / future apps:** reuse the same Worker through `GET /v1/repos/:repo/releases` and `/v1/repos/:repo/issues` (roadmap/reaction voting) after adding the public repo to `ALLOWED_REPOS`; see [BACKEND.md](BACKEND.md). Optional sync codes remain deferred.
- **No tokens in static sites:** the Worker holds all secrets; visitors need no credentials.

## Build output and PWA caching

`vite.config.ts` uses `base: './'`, React and `vite-plugin-pwa` with `registerType: 'autoUpdate'`, a manifest (`start_url: ./`, `scope: ./`, standalone display, maskable/any icons) and shortcuts for **Builds** (`./#/`), **Codex** (`./#/codex`) and **Data** (`./#/codex?tab=data`, the Codex Data tab).

Workbox precache:

- `globPatterns: ['**/*.{js,css,html,svg,png,json,woff2}']` precaches the app shell, every lazy route chunk (Home, Shared build page, Workbench, Numbers, Replay deep link, Optimize, Compare, Playbook, Codex including the Data tab, build-context Submit, Upgrade, Tutorial, Settings), and all committed `public/data/*.json` shards (all gameplay catalogs, `reference.json`, `rules.json`, `meta.json`, `scenarios.json`, `sharedBuilds.json`, etc.) plus `api-config.json`, so Home, Codex/Data, Numbers, Optimize, Compare, Upgrade, Playbook, Submit and Settings work offline after first load. The exact precache entry list is generated dynamically from the built assets at build time (route chunks and hashed filenames change with code), not hard-coded in this document. `maximumFileSizeToCacheInBytes` is 8 MB per file (largest shard `scenarios.json` ~4.6 MB, `traits.json` ~3.6 MB).
- `globIgnores: ['sprites/**', 'anim/**', 'media/tutorial/**', '404.html', 'og-image.png', 'social-preview.png', 'apple-touch-icon.png']`: sprites, **in-game icons** (`public/sprites/icons/**` is under `sprites/**`), animation atlases, tutorial videos/posters/captions, social images and the 404 page are **not** in the install-time precache.
- **Sprites and icons** (`public/sprites/*.png`, 1,358 battle sprites + `public/sprites/icons/**`, 209 PNGs + manifests) share the runtime `CacheFirst` cache (`atlas-sprites-v1`, up to 2,500 entries, 30-day max age), matched by `/\/sprites\/.*\.png$/` and filled on demand as Codex, Workbench, Data and other pages show them. Icons work offline after they have been viewed online; the app shell and text labels still render without them.
- **Animation atlases** (`public/anim/manifest.json` + 23 WebP sheets): manifest uses `StaleWhileRevalidate` (`atlas-anim-manifest-v1`); atlases use `CacheFirst` (`atlas-anim-v1`, 32 entries, 30 days) fetched only on demand for picker previews/Battle Replay (max 2 concurrent FX attempts, static under reduced motion). Nothing under `anim/**` is precached.
- **Tutorial media** (`public/media/tutorial/**`, 18 files / 24.1 MB: `tutorial-walkthrough-1080p.mp4`, `tutorial-walkthrough-720p.mp4`, `tutorial-walkthrough.en.vtt`/`.srt`, `poster-walkthrough.jpg`, `transcript.md` and 12 `step-*.jpg` visuals) is not precached; the Tutorial page streams its single walkthrough video on demand when online (or from the browser cache). The 404 fallback, social preview and apple-touch-icon are not needed offline.
- `cleanupOutdatedCaches: true` and `navigateFallback: 'index.html'` keep old deploys from serving stale assets; the app uses hash routing (`HashRouter`) so deep routes work on static Pages without server rewrites.

`public/.nojekyll` is committed and the deploy script also ensures `dist/.nojekyll` exists. Static files include `public/robots.txt`, `public/sitemap.xml`, `public/404.html`, `favicon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `og-image.png`, `social-preview.png` and `api-config.json`.

## Social preview and metadata

- `public/og-image.png` (1200×630 PNG, ~311 KB) is referenced by `index.html` for Open Graph/Twitter cards at the absolute live URL.
- `public/social-preview.png` (1200×630 PNG, ~295 KB) is a repository **Social preview** image for GitHub. GitHub does not read this from the repo automatically: upload it manually under **Settings → General → Social preview** (or via the repository settings UI) so shared GitHub links show the Atlas banner. `node scripts/tutorial/capture-og.mjs` regenerates both 1200×630 share images with Playwright if copy or branding changes (the older Obsidian-era `scripts/generate-social.mjs` is superseded and writes a 1280×640 preview — do not use it for v4).
- After changing any absolute URL or social image, redeploy and refresh the GitHub social preview upload manually.

## Documentation screenshots

Screenshots referenced by `README.md`, `docs/USAGE.md` and `docs/screenshots/README.md` live in `docs/screenshots/`. The v4.0.0 docs set is **34 documented PNGs** (enforced by `verify-tutorial.mjs`): the core set below plus `command-palette.png`, `setup-perks.png`, `inline-gear.png`, `team-planning.png`, `docked-picker.png`, `numbers.png`, `numbers-ladder.png`, `replay.png`, `compare-drawer.png`, `optimize-live.png`, `upgrade-picker.png`, `upgrade-paste.png`, `playbook-export.png`, `codex-drawer.png`, `data-explorer.png`, `scenarios.png`, `settings-hub.png`, `settings-sim.png`, `shared.png`, `shared-inreview.png`, `submit-preview.png` and `tutorial-steps.png`. All 34 are listed with captions in `docs/screenshots/README.md`. Desktop captures are 1440×900 at 1×; `mobile-home.png` is 390×844 at 2× (780×1688 PNG); every PNG is kept under 350 kB.

| File | View |
| --- | --- |
| `home.png` | Home Builds table with lean Open + ⋯ actions, Shared segments and toolbar |
| `workbench.png` | Workbench Sheet mode: roster with trait slots, right dock and inline gear panel |
| `fusion-picker.png` | Docked picker with fixed preview band, fusion preview and Filters/Use actions |
| `optimize.png` | Optimize with goal-first rail, live stage, All jobs (N) and outcome results |
| `compare.png` | Compare arena verdict board with scenario tabs, normalized bars and Details drawer |
| `playbook.png` | Playbook Compact default with sticky rail, pager and export sheet/print controls |
| `codex.png` | Codex with Creatures / Equipment / World categories, pinned Data, sub-tabs and creature mechanics |
| `codex-data.png` | Codex Data tab: Overview trust dashboard and Data explorer |
| `upgrade.png` | Upgrade with Saved / Shared / Paste targets, diff views and single Apply bar |
| `submit.png` | Build-context Submit Describe step with live preview, checks and Turnstile on Submit |
| `tutorial.png` | Tutorial page with the single walkthrough video, visual step-by-step tutorials and Quick Start routes |
| `mobile-home.png` | Phone Home (390×844 @2×): dense build rows and bottom navigation |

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

Optional flags: `--only=home,codex`, `--out=<directory>` and `--base=<url>`. The capture script seeds ordinary saved builds through `localStorage` and captures each view; see `docs/screenshots/README.md` for captions and any new files from the media refresh. Screenshots are documentation assets only (not part of `dist/`).

The Tutorial walkthrough video (single 1:35, 12-chapter video), poster, captions, transcript and 12 `step-*.jpg` visuals are produced by the tutorial media scripts and live in `public/media/tutorial/` (18 files, 24.1 MB) using the `tutorial-walkthrough` asset stem (`tutorial-walkthrough-1080p.mp4`, `tutorial-walkthrough-720p.mp4`, `tutorial-walkthrough.en.vtt`/`.srt`, `poster-walkthrough.jpg`, `transcript.md`, `step-*.jpg`; see [TUTORIAL.md](TUTORIAL.md)); they are built into `dist/` and published with the site, and the walkthrough can also be attached to a GitHub Release (`v4.0.0`). The PWA precache excludes `media/tutorial/**`.

## Release checklist

1. Refresh data snapshots if needed (`data/snapshots/<date>/`, curated files, `data/shared/approved/`), run `npm run data` and review `public/data/meta.json`. If the game install or assets changed, run `python pipeline/extract_icons.py`, `extract_sprites.py` and `extract_animations.py`, check each with `--check`, and commit regenerated assets, manifests and `src/lib/gameIcons.ts`.
2. Run Vitest (`npm test` — 1,576 tests / 122 files), Python tests (123), `python pipeline/validate_data.py` (`Validated 6609 records across 10 shards + 0 shared builds + 1003 scenarios`), `extract_icons.py --check`, `extract_sprites.py --check`, `extract_animations.py --check`, `npm run build` and (against a preview) `npm run smoke` (23 checks). Tutorial verification: `node scripts/tutorial/verify-tutorial.mjs` (197/197 checks).
3. Confirm tutorial media (single walkthrough, `tutorial-walkthrough` asset stem, 18 files / 24.1 MB), `docs/screenshots/` (34 PNGs) and docs counts are current; regenerate screenshots with `node scripts/tutorial/capture-docs-screenshots.mjs` when the UI changed. Local backup/import/reset behavior is documented in [USAGE.md](USAGE.md).
4. If updating the community backend, deploy `iru-api` (D1 migrations + secrets) and set `public/api-config.json` (and root repo `api-config.json`) to the Worker URL plus public Turnstile site key; otherwise keep `apiBaseUrl` empty for static/offline mode. No backend is required to browse the static snapshot.
5. `npm run deploy` (or `npm run deploy -- --skip-build` for the exact previewed build). The script creates a fresh single-commit `gh-pages` branch and force-pushes to `origin`; no GitHub Actions or CI is involved.
6. Update the GitHub repository social preview image manually if branding/copy changed; publish a GitHub Release (`v4.0.0`) with walkthrough downloads and release notes if desired.
7. Verify the live site: shell brand/topbar/footer, home Builds/Shared, Settings hub deep links, Submit flow with Turnstile against the live API, Shared page/voting, Tutorial route `#/tutorial`, Data `#/codex?tab=data`, PWA offline fallback (shell/data precached; sprites/icons/anim/tutorial media cached or streamed on demand), and `docs/screenshots/` links.

No release step runs in GitHub Actions; every build and publish action happens locally.
