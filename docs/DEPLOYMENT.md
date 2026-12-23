# Deployment and release

Siralim Atlas (current release **v4.1.0**, feedback update for **Siralim Industrial** — see [CHANGELOG.md](../CHANGELOG.md)) is a static Vite + React PWA hosted on GitHub Pages at https://irulansb.github.io/siralim-atlas/. Deployment is **manual from a local machine** by pushing a built `dist/` snapshot to the `gh-pages` branch. There are **no GitHub Actions, no CI pipeline and no PR checks**, and **no GitHub Releases** (release notes live in `CHANGELOG.md`; all prior releases/tags are removed in the release pass). Run the local checks yourself before deploying. Version `4.1.0` is shown in the app only under **Settings → About & updates**.

This release spans three separate public repositories, each deployed manually:

| Repo | Role | Deploy |
| --- | --- | --- |
| `IrulanSB/siralim-atlas` (this repo) | Static Atlas PWA | `npm run deploy` → `gh-pages` branch |
| `IrulanSB/iru-api` | Community backend Worker + D1 + KV + cron | `npx wrangler deploy` (see [BACKEND.md](BACKEND.md)) |
| Root portfolio repo (`IrulanSB/IrulanSB.github.io`) | Compact bento landing (Industrial palette) with Atlas hero tile, live stat tiles, FE Field Guide/About tiles and anonymous daily visit counter | Existing local Pages deploy; root has its own `api-config.json` |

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
npm test                 # 1,682 Vitest tests across 133 files
node --test tools/owner-console   # 48 local owner-console Node tests
python -m unittest discover -s pipeline -p "test_*.py"   # 124 Python tests
# or run them individually:
python pipeline/test_approve_submission.py        # 40
python pipeline/test_build_shared_library.py      # 14 (incl. signatureCreatureId validation)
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
npm run build            # tsc --noEmit + vite build -> dist/ (build reports 90 precache entries)
npm run preview -- --host 127.0.0.1 --port 4173   # optional preview
npm run smoke            # 23-check Playwright browser suite in scripts/smoke.mjs (BASE_URL for the preview)
node scripts/tutorial/verify-tutorial.mjs   # tutorial/media checks (205/205; see TUTORIAL.md)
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
- **Local owner console (PC-only, optional):** `npm run owner-console` serves `tools/owner-console` at `http://127.0.0.1:8788/` (binds `127.0.0.1` only; zero dependencies; Node 18+; never included in `dist/` or deployed). It reads `ADMIN_TOKEN` server-side, proxies the admin API and runs pipeline actions; **Approve & publish** validates, computes Simulated evidence, rebuilds the Shared shard, validates and creates a **local commit**, then PATCHes `approved` — it never pushes or deploys. Review with `git log -1` and run `npm run deploy` separately. Run `node --test tools/owner-console` (48 tests); see [tools/owner-console/README.md](../tools/owner-console/README.md). No `iru-api` backend or D1/KV changes are required for this tool.
- **Root portfolio repo (compact bento landing):** https://irulansb.github.io/ is a separate static repo deployed manually to its own GitHub Pages site and keeps its own `api-config.json` (empty = static fallback). In the Industrial palette it renders an Atlas hero tile with a real Workbench screenshot and **Open Siralim Atlas** / **Watch the 1:35 tutorial** CTAs, three live stat tiles (**1,362 creatures**, **1,003 scenarios**, **LIVE** updated date), an FE Field Guide tile, an About tile and the visit counter footer. It reads `GET /v1/site/summary` for live project data and `POST /v1/site/hit` once per browser per day with a localStorage pending marker (`GET /v1/site/stats` for display; no cookies/IP/path stored). Live rows and the counter stay hidden until configured; static content remains the fallback. There is no hardcoded app version or release link on the root landing and no other root analytics; **GitHub Releases are not used** (the Worker's site summary returns `latestRelease: null` cleanly and the landing uses the updated date; Atlas links to Changelog instead).
- **FE Field Guide / future apps:** reuse the same Worker through `/v1/repos/:repo/releases` (generic endpoint kept for allowed repos) and `/v1/repos/:repo/issues` (roadmap/reaction voting) after adding the public repo to `ALLOWED_REPOS`; see [BACKEND.md](BACKEND.md). Optional sync codes remain deferred.
- **No tokens in static sites:** the Worker holds all secrets; visitors need no credentials.

## Build output and PWA caching

`vite.config.ts` uses `base: './'`, React and `vite-plugin-pwa` with `registerType: 'autoUpdate'`, a manifest (`start_url: ./`, `scope: ./`, standalone display, maskable/any icons) and shortcuts for **Builds** (`./#/`), **Codex** (`./#/codex`) and **Data** (`./#/codex?tab=data`, the Codex Data tab).

Workbox precache:

- `globPatterns: ['**/*.{js,css,html,svg,png,json,woff2}']` precaches the app shell, every lazy route chunk (Home, Shared build page, Workbench, Numbers, Replay deep link, Optimize, Compare, Playbook, Codex including the Data tab, build-context Submit, Upgrade, Tutorial, Settings), and all committed `public/data/*.json` shards (all gameplay catalogs, `reference.json`, `rules.json`, `meta.json`, `scenarios.json`, `sharedBuilds.json`, etc.) plus `api-config.json`, so Home, Codex/Data, Numbers, Optimize, Compare, Upgrade, Playbook, Submit and Settings work offline after first load. The exact precache entry list is generated dynamically from the built assets at build time (route chunks and hashed filenames change with code), not hard-coded in this document. `maximumFileSizeToCacheInBytes` is 8 MB per file (largest shard `scenarios.json` ~4.6 MB, `traits.json` ~3.6 MB).
- `globIgnores: ['sprites/**', 'anim/**', 'media/tutorial/**', '404.html', 'og-image.png', 'social-preview.png', 'apple-touch-icon.png']`: sprites, **in-game icons** (`public/sprites/icons/**` is under `sprites/**`), animation atlases, tutorial videos/posters/captions, social images and the 404 page are **not** in the install-time precache.
- **Sprites and icons** (`public/sprites/*.png`, 1,358 battle sprites + `public/sprites/icons/**`, 209 PNGs + manifests) share the runtime `CacheFirst` cache (`atlas-sprites-v1`, up to 2,500 entries, 30-day max age), matched by `/\/sprites\/.*\.png$/` and filled on demand as Codex, Workbench, Data and other pages show them. Icons work offline after they have been viewed online; the app shell and text labels still render without them.
- **Animation atlases** (`public/anim/manifest.json` + 23 WebP sheets): manifest uses `StaleWhileRevalidate` (`atlas-anim-manifest-v1`); atlases use `CacheFirst` (`atlas-anim-v1`, 32 entries, 30 days) fetched only on demand for picker previews/Battle Replay (max 2 concurrent FX attempts, static under reduced motion). Nothing under `anim/**` is precached.
- **Tutorial media** (`public/media/tutorial/**`, 18 files / 24.0 MB: `tutorial-walkthrough-1080p.mp4` 95.0 s / 15.69 MB, `tutorial-walkthrough-720p.mp4` 7.87 MB, `tutorial-walkthrough.en.vtt`/`.srt` with 30 caption cues, `poster-walkthrough.jpg`, `transcript.md` and 12 `step-*.jpg` visuals) is not precached; the Tutorial page streams its single walkthrough video on demand when online (or from the browser cache). The 404 fallback, social preview and apple-touch-icon are not needed offline.
- `cleanupOutdatedCaches: true` and `navigateFallback: 'index.html'` keep old deploys from serving stale assets; the app uses hash routing (`HashRouter`) so deep routes work on static Pages without server rewrites.

`public/.nojekyll` is committed and the deploy script also ensures `dist/.nojekyll` exists. Static files include `public/robots.txt`, `public/sitemap.xml`, `public/404.html`, `favicon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `og-image.png`, `social-preview.png` and `api-config.json`.

## Social preview and metadata

- `public/og-image.png` (1200×630 PNG, ~303 KB, regenerated for v4.1.0) is referenced by `index.html` for Open Graph/Twitter cards at the absolute live URL.
- `public/social-preview.png` (1200×630 PNG, ~305 KB, regenerated for v4.1.0) is a repository **Social preview** image for GitHub. GitHub does not read this from the repo automatically: upload it manually under **Settings → General → Social preview** (or via the repository settings UI) so shared GitHub links show the Atlas banner. `node scripts/tutorial/capture-og.mjs` regenerates both 1200×630 share images with Playwright if copy or branding changes (the older Obsidian-era `scripts/generate-social.mjs` is superseded and writes a 1280×640 preview — do not use it for v4).
- After changing any absolute URL or social image, redeploy and refresh the GitHub social preview upload manually.

## Documentation screenshots

Screenshots referenced by `README.md`, `docs/USAGE.md` and `docs/screenshots/README.md` live in `docs/screenshots/`. [docs/screenshots/README.md](screenshots/README.md) is the authoritative list of current files and captions. The v4.1.0 set is **41 PNGs** (~5.55 MB total, each ≤272 KB): 34 existing captures recaptured for the new UI plus 7 new captures (`sheet-artifact-picker.png`, `codex-hover.png`, `upgrade-reached.png`, `optimize-mobile.png`, `playbook-mobile.png`, `playbook-mobile-options.png`, `owner-console.png`). Desktop captures are 1440×900 at 1×; phone captures are 390×844 at 2× (`mobile-home.png`, `optimize-mobile.png`, `playbook-mobile.png`, `playbook-mobile-options.png`).

| File | View |
| --- | --- |
| `home.png` | Home Builds table with lean Open + ⋯ actions, Shared segments and toolbar |
| `workbench.png` | Workbench Sheet/Team workspaces: roster trait slots, right dock, Team gear editor and Spec & Perks |
| `fusion-picker.png` | Docked picker with fixed 150px preview band, InfoTip trait text, fusion preview and Filters/Use actions |
| `optimize.png` | Optimize with goal-first rail, full-width live theatre, All jobs (N) and outcome results |
| `compare.png` | Compare arena verdict board with scenario tabs, normalized bars and Details drawer |
| `playbook.png` | Playbook Compact default with sticky rail, pager and export sheet/print controls |
| `codex.png` | Codex with Creatures / Equipment / World categories, pinned Data, sub-tabs, hover preview and drawer |
| `codex-data.png` | Codex Data tab: Overview trust dashboard and Data explorer |
| `upgrade.png` | Upgrade with Saved / Shared / Paste targets, target-reached proof, diff views and single Apply bar |
| `submit.png` | Build-context Submit with live preview, checks and Turnstile on Submit |
| `tutorial.png` | Tutorial page with the single walkthrough video, visual step-by-step tutorials and Quick Start routes |
| `mobile-home.png` | Phone Home (390×844 @2×): dense build rows, footer links and bottom navigation |
| `sheet-artifact-picker.png` | Sheet Artifact trait picker with live trait preview and current-trait check |
| `codex-hover.png` | Codex passive trait hover preview anchored below the hovered row |
| `upgrade-reached.png` | Upgrade Target reached proof panel with View what changed and next-step actions |
| `optimize-mobile.png` | Phone Optimize stacked live stage (390×844 @2×) with playback controls |
| `playbook-mobile.png` | Phone Playbook 44px toolbar/pager and stacked At a glance cards |
| `playbook-mobile-options.png` | Phone Playbook scrollable Options sheet |
| `owner-console.png` | Local PC-only owner console queue/detail view with Admin Only fields |

Supplementary captures (command palette, inline-gear/Team history, picker variants, numbers, replay, compare drawer, optimize live, playbook export, codex drawer, data explorer, scenarios, settings hub/sim, shared/in-review, submit preview, tutorial steps, etc.) are listed in `docs/screenshots/README.md`.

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

Optional flags: `--only=home,codex`, `--out=<directory>`, `--base=<url>`, `--owner-url=<url>` (for `owner-console.png`), `--skip-visuals` and `--visuals-only`. The capture script seeds ordinary saved builds through `localStorage` and captures each view; `owner-console.png` is captured from the real local console on `127.0.0.1` (`node tools/owner-console/server.mjs --port 8788`) read-only, or that one shot is skipped with a warning if it is not running. See `docs/screenshots/README.md` for captions, step-visual mappings and root-site asset resizing notes. Screenshots are documentation assets only (not part of `dist/`).

The Tutorial walkthrough video (single **1:35 / 95.0 s**, 12-chapter re-recorded video), poster, **30 caption cues** (VTT/SRT), transcript and 12 `step-*.jpg` visuals are produced by the tutorial media scripts and live in `public/media/tutorial/` (18 files, **24.0 MB**) using the `tutorial-walkthrough` asset stem (`tutorial-walkthrough-1080p.mp4` 15.69 MB, `tutorial-walkthrough-720p.mp4` 7.87 MB, `tutorial-walkthrough.en.vtt`/`.srt`, `poster-walkthrough.jpg`, `transcript.md`, `step-*.jpg`; see [TUTORIAL.md](TUTORIAL.md)); they are built into `dist/` and published with the site. Walkthrough media stays hosted on the site (there are no GitHub Release downloads). The PWA precache excludes `media/tutorial/**`.

## Release checklist

1. Refresh data snapshots if needed (`data/snapshots/<date>/`, curated files, `data/shared/approved/`), run `npm run data` and review `public/data/meta.json`. If the game install or assets changed, run `python pipeline/extract_icons.py`, `extract_sprites.py` and `extract_animations.py`, check each with `--check`, and commit regenerated assets, manifests and `src/lib/gameIcons.ts`.
2. Run Vitest (`npm test` — 1,682 tests / 133 files), owner-console tests (`node --test tools/owner-console` — 48), Python tests (124), `python pipeline/validate_data.py` (`Validated 6609 records across 10 shards + 0 shared builds + 1003 scenarios`), `extract_icons.py --check`, `extract_sprites.py --check`, `extract_animations.py --check`, `npm run build` (PWA currently 90 precache entries) and (against a preview) `npm run smoke` (23 checks). Tutorial verification: `node scripts/tutorial/verify-tutorial.mjs` (**205/205 checks**).
3. Confirm version `4.1.0` in `package.json`, `package-lock.json`, `src/lib/backup.ts` (`APP_VERSION`) and `public/data/meta.json`; tutorial media (single walkthrough 95.0 s, `tutorial-walkthrough` asset stem, 30 caption cues, 18 files / 24.0 MB), `docs/screenshots/` (**41 PNGs**, 34 recaptured + 7 new, ~5.55 MB, each ≤272 KB; see `docs/screenshots/README.md`), refreshed 1200×630 `public/og-image.png`/`public/social-preview.png` and the root-site captures (`atlas-workbench/setup/codex/numbers/playbook.png`) are current; regenerate screenshots with `node scripts/tutorial/capture-docs-screenshots.mjs` when the UI changed. Local backup/import/reset behavior is documented in [USAGE.md](USAGE.md).
4. If updating the community backend, deploy `iru-api` (D1 migrations + secrets) and set `public/api-config.json` (and root repo `api-config.json`) to the Worker URL plus public Turnstile site key; otherwise keep `apiBaseUrl` empty for static/offline mode. No backend is required to browse the static snapshot, and no backend deploy is required for this release unless `iru-api` itself changes. No GitHub Actions or CI is involved.
5. `npm run deploy` (or `npm run deploy -- --skip-build` for the exact previewed build) publishes Atlas: the script creates a fresh single-commit `gh-pages` branch and force-pushes to `origin`. Deploy the root portfolio repo separately from its own local checkout (compact bento landing; refreshed `atlas-workbench/setup/codex/numbers/playbook.png` captures at 1200×750, ≤300 KB each, `fe-field-guide.png` untouched) to its Pages site; it is not built from this repo.
6. **Do not create a GitHub Release** (no release assets; walkthrough media is hosted on the site and release notes live in `CHANGELOG.md`). In the release pass, delete the existing GitHub Releases and tags (`v2.0.0`, `v2.1.0`, `v3.0.0`, `v4.0.0`) once; app footer/About/Tutorial link to **Changelog** instead. Update the GitHub repository social preview image manually if branding/copy changed.
7. Verify the live site: version `4.1.0` in Settings → About & updates, shell brand/topbar (single Compare entry; 6 workspace tabs; mobile topbar Compare on build routes)/footer Changelog link (no Releases links), Home Builds/Shared, Settings hub deep links, Submit flow with Turnstile against the live API, Shared page/voting, Tutorial route `#/tutorial` (on-site media), Data `#/codex?tab=data`, PWA offline fallback (shell/data precached; sprites/icons/anim/tutorial media cached or streamed on demand), `docs/screenshots/` links, and the root landing at https://irulansb.github.io/.

No release step runs in GitHub Actions; every build and publish action happens locally.
