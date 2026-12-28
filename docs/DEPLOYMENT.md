# Deployment and release

Siralim Atlas (current release **v4.3.0** — accounts/cloud sync, owned edit revisions, Codex formulas/Data rebuild, grouped-box Workbench and unified Acquisition checklist; see [CHANGELOG.md](../CHANGELOG.md)) is a static Vite + React PWA hosted on GitHub Pages at https://irulansb.github.io/siralim-atlas/. Deployment is **manual from a local machine** by pushing a built `dist/` snapshot to the `gh-pages` branch. There are **no GitHub Actions, no CI pipeline and no PR checks**, and **no GitHub Releases** (release notes live in `CHANGELOG.md`; all prior releases/tags are removed in the release pass). Run the local checks yourself before deploying. Version `4.3.0` is shown in the app only under **Settings → About & updates**.

This release spans three separate public repositories, each with manual deployment:

| Repo | Role | Deploy |
| --- | --- | --- |
| `IrulanSB/siralim-atlas` (this repo) | Static Atlas PWA | `npm run deploy` → `gh-pages` branch |
| `IrulanSB/iru-api` | Community backend Worker + D1 + KV + cron | Live Worker runs commits `0cb6bdd`, `023eea8`, `199ebb3`, `ccf5269`, `4387a99` (accounts/cloud builds) and `65a1d2a` (owned submission edit revisions) — deployed 2026-12-28 as version `5b9008fa-62ab-4f8f-ad72-325b1771faec`, with remote D1 migrations `0002_accounts.sql` and `0003_submission_edits.sql` applied (see [BACKEND.md](BACKEND.md)) |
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
npm test                 # Vitest suite (simulator, optimizer, charts, workbench, owner page, UI guards)
node --test tools/owner-console   # 61 local owner-console Node tests
python -m unittest discover -s pipeline -p "test_*.py"   # Python pipeline tests
# or run pipeline suites individually:
python pipeline/test_approve_submission.py
python pipeline/test_build_shared_library.py
python pipeline/test_extract_animations.py
python pipeline/test_extract_icons.py
python pipeline/test_extract_sprites.py
python pipeline/test_iru_api.py
python pipeline/test_publish_submission.py
python pipeline/test_sim_evidence.py
python pipeline/test_submission_queue.py
python pipeline/validate_data.py                  # 6609 records + 0 shared builds + 1003 scenarios
python pipeline/extract_icons.py --check          # 209 committed icons + manifest + gameIcons.ts
python pipeline/extract_sprites.py --check        # 1358 battle sprites; 1362/1362 creatures mapped
python pipeline/extract_animations.py --check     # 23 WebP atlases / 1080 sprites / 11327 frames
npm run build            # tsc --noEmit + vite build -> dist/ (precache entries generated from built assets)
npm run preview -- --host 127.0.0.1 --port 4173   # optional preview
npm run smoke            # Playwright browser suite in scripts/smoke.mjs (BASE_URL for the preview)
node scripts/tutorial/verify-tutorial.mjs   # tutorial/media checks (see TUTORIAL.md)
```

**Release verification (v4.3.0, 2026-12-28):** `scripts/smoke.mjs` and `scripts/tutorial/verify-tutorial.mjs` carry current UI expectations (Home/Builds/Codex top nav, Builds · Shared · Compare tabs, **6-tab Sheet · Numbers · Optimize · Upgrade · Playbook · Acquisition** workspace rail, grouped box grid + Inspector item-focus editors, top-rail Acquisition checklist, grouped-box/Inspector picker + swap flows, 4.3.0 version, advisory Submit blockers/warnings) and pass locally against a preview (**smoke 23/23, tutorial 209/209**). `python pipeline/validate_data.py` validates 6,609 records across 10 shards + 0 shared builds + 1,003 scenarios, and `npm run check:version` confirms `4.3.0` in all five places. Run the full release gate (`npm run test:gate`) and see `README.md` / `AGENTS.md` for current measured test counts (Vitest 47 files / 697 tests after consolidation; Worker 213 tests across 7 files).

Then publish:

```bash
npm run deploy                 # build, then force-push a fresh single-commit gh-pages branch
npm run deploy -- --skip-build # publish existing dist/ (e.g. after previewing that exact build)
npm run deploy -- --dry-run    # build/prepare the gh-pages commit locally and print what would be pushed
```

`scripts/deploy-pages.mjs` creates a temporary git repository from `dist/`, commits all files with a single deploy commit on a fresh `gh-pages` branch and force-pushes it to `origin`. The `main` branch history stays clean and separate from deploy history. Because the branch is replaced each time, Pages always serves exactly the last deployed `dist/`.

After pushing, allow a few seconds for GitHub Pages. If the first deployment fails to appear, confirm the Pages source points at `gh-pages` root, then re-run `npm run deploy`.

## Community backend, Owner moderation and root portfolio

- **Atlas runtime config:** `public/api-config.json` carries the live Worker URL and public Turnstile site key (`{ "apiBaseUrl": "https://iru-api.iru-api.workers.dev", "turnstileSiteKey": "0x4AAAAAAG9UkVAenfInN-2U" }`). An empty/invalid `apiBaseUrl` disables every community API call and returns the app to static/offline snapshot mode. **Never put `ADMIN_TOKEN`, `TURNSTILE_SECRET`, `BALLOT_SECRET` or `GITHUB_TOKEN` in `api-config.json` or any static file.**
- **Worker deployed for v4.3.0 (2026-12-28):** live `iru-api` includes commits **`0cb6bdd`** (public status feeds), **`023eea8`** (admin auto-publish/cache invalidation/CORS/rate limiting work), **`199ebb3`** (publish/slug/status follow-up), **`ccf5269`** (structural-only submission validation), **`4387a99`** (Phase 1 accounts/cloud builds) and **`65a1d2a`** (Phase 2 owned submissions/edit revisions), deployed as Worker version **`5b9008fa-62ab-4f8f-ad72-325b1771faec`**. Remote D1 migrations **`0002_accounts.sql`** and **`0003_submission_edits.sql`** were applied to `ATLAS_DB` before the deploy; verified live tables `users`, `sessions`, `user_builds`, `submission_revisions` and `submissions.owner_user_id`/`meta_json`. The live service supports `GET /v1/atlas/submissions?status=approved|in_review|pending|declined|needs_changes`, admin `PATCH` `approved` that **publishes live with an auto-generated slug and cache invalidation**, CORS origin allowlist, failed-admin-auth rate limiting, structural-only submission validation (`build.specializationId: null` accepted, rule-blocked builds stored intact for reviewer triage), optional bearer-token accounts/cloud-build sync (`/v1/auth/*`, `/v1/me/builds*`) and owned submissions/edit revisions (`/v1/me/submissions*`, `/v1/admin/revision*`). Verified read-only live: `/health` 200, approved feed 200, `/v1/me`, `/v1/me/builds` and `/v1/me/submissions` 401. See [BACKEND.md](BACKEND.md) for schema/endpoints/security and the manual Wrangler commands; Worker tests live in the `iru-api` repo (**213 tests** across 7 files).
- **Owner moderation (primary — website Owner page, `#/owner`):** open https://irulansb.github.io/siralim-atlas/#/owner (footer **Owner** link) on the owner's browser. Enter your Worker **`ADMIN_TOKEN`** once, kept privately (session-only by default, optional **Remember on this browser** opt-in, **Lock** clears it); the Owner page has trimmed copy and no local-path, environment or public-site hints. Queue tabs **In review / Approved / Declined / Needs changes / All**; **Approve & publish** makes the build appear live in Shared builds immediately (optional title/slug tweak; blank slug auto-generated by the Worker; caches invalidated), **Decline** / **Needs changes** require a reviewer note, and **Delete**, **Merge duplicate**, **Rebuild cache** are available. No terminal, local commit, push, `npm run deploy` or static shard edit is needed for live moderation. The token is never bundled or committed.
- **Local fallback console (offline/optional):** `npm run owner-console` serves `tools/owner-console` at `http://127.0.0.1:8788/` (binds `127.0.0.1` only; zero dependencies; Node 18+; never included in `dist/` or deployed). It reads `ADMIN_TOKEN` server-side, proxies the admin API and can run pipeline actions; its **Approve & publish** validates, computes Simulated evidence, rebuilds the Shared shard, validates and creates a **local commit**, then PATCHes `approved` — it never pushes or deploys. With Worker auto-publish the local commit is optional for live visibility; review with `git log -1` and run `npm run deploy` separately if you want the static shard refreshed. Run `node --test tools/owner-console` (61 tests); see [tools/owner-console/README.md](../tools/owner-console/README.md). No `iru-api` backend or D1/KV changes are required for this tool.
- **Root portfolio repo (compact bento landing):** https://irulansb.github.io/ is a separate static repo deployed manually to its own GitHub Pages site and keeps its own `api-config.json` (empty = static fallback). In the Industrial palette it renders an Atlas hero tile with a real Workbench screenshot and **Open Siralim Atlas** / **Watch the 1:35 tutorial** CTAs, three live stat tiles (**1,362 creatures**, **1,003 scenarios**, **LIVE** updated date), an FE Field Guide tile, an About tile and the visit counter footer. It reads `GET /v1/site/summary` for live project data and `POST /v1/site/hit` once per browser per day with a localStorage pending marker (`GET /v1/site/stats` for display; no cookies/IP/path stored). Live rows and the counter stay hidden until configured; static content remains the fallback. There is no hardcoded app version or release link on the root landing and no other root analytics; **GitHub Releases are not used** (the Worker's site summary returns `latestRelease: null` cleanly and the landing uses the updated date; Atlas links to Changelog instead).
- **FE Field Guide / future apps:** reuse the same Worker through `/v1/repos/:repo/releases` (generic endpoint kept for allowed repos) and `/v1/repos/:repo/issues` (roadmap/reaction voting) after adding the public repo to `ALLOWED_REPOS`; see [BACKEND.md](BACKEND.md). Optional sync codes remain deferred.
- **No tokens in static sites:** the Worker holds all secrets; visitors need no credentials.

## Build output and PWA caching

`vite.config.ts` uses `base: './'`, React and `vite-plugin-pwa` with `registerType: 'prompt'`, a manifest (`start_url: ./`, `scope: ./`, standalone display, any + maskable icons) and shortcuts for **Builds** (`./#/`), **Codex** (`./#/codex`) and **Data** (`./#/codex?tab=data`, the Codex Data tab). New service workers wait instead of reloading open tabs: `UpdatePrompt` shows an unobtrusive `Update available` toast with a **Reload** button, and the page reloads only when the user clicks it (offline precache stays active until then). The v4.2 asset pass adds the **Rune Compass** icon set: `icon-192.png`, `icon-512.png`, `icon-maskable-512.png` (maskable), `apple-touch-icon.png` (180×180), `favicon-16x16.png`, `favicon-32x32.png`, `favicon-48x48.png`, `favicon.ico` and `favicon.svg`.

Workbox precache:

- `globPatterns: ['**/*.{js,css,html,svg,png,json,woff2}']` precaches the app shell, every lazy route chunk (Home, Shared build page, Workbench, Numbers, Replay deep link, Optimize, Compare, Playbook, Codex including Data/Terms, build-context Submit, Upgrade, Tutorial, Settings, Owner page), and all committed `public/data/*.json` shards (all gameplay catalogs, `reference.json`, `rules.json`, `meta.json`, `scenarios.json`, `sharedBuilds.json`, etc.) plus `api-config.json`, so Home, Codex/Data, Numbers, Optimize, Compare, Upgrade, Playbook, Submit, Owner chrome and Settings work offline after first load (Owner actions require the live API). The exact precache entry list is generated dynamically from the built assets at build time (route chunks and hashed filenames change with code), not hard-coded in this document. `maximumFileSizeToCacheInBytes` is 8 MB per file (largest shard `scenarios.json` ~4.6 MB, `traits.json` ~3.6 MB).
- `globIgnores: ['sprites/**', 'anim/**', 'media/tutorial/**', '404.html', 'og-image.png', 'social-preview.png', 'apple-touch-icon.png']`: sprites, **in-game icons** (`public/sprites/icons/**` is under `sprites/**`), animation atlases, tutorial videos/posters/captions, social images and the 404 page are **not** in the install-time precache. The new manifest icons are tiny; the existing `includeManifestIcons: false` avoids duplicate entries.
- **Sprites and icons** (`public/sprites/*.png`, 1,358 battle sprites + `public/sprites/icons/**`, 209 PNGs + manifests) share the runtime `CacheFirst` cache (`atlas-sprites-v1`, up to 2,500 entries, 30-day max age), matched by `/\/sprites\/.*\.png$/` and filled on demand as Codex, Workbench, Data and other pages show them. Icons work offline after they have been viewed online; the app shell and text labels still render without them.
- **Animation atlases** (`public/anim/manifest.json` + 23 WebP sheets): manifest uses `StaleWhileRevalidate` (`atlas-anim-manifest-v1`); atlases use `CacheFirst` (`atlas-anim-v1`, 32 entries, 30 days) fetched only on demand for picker previews/Battle Replay (max 2 concurrent FX attempts, static under reduced motion; random pre-sprite creature animation was removed in v4.2). Nothing under `anim/**` is precached.
- **Tutorial media** (`public/media/tutorial/**`, 18 files / 24.0 MB: `tutorial-walkthrough-1080p.mp4` 95.0 s / 15.69 MB, `tutorial-walkthrough-720p.mp4` 7.87 MB, `tutorial-walkthrough.en.vtt`/`.srt` with 30 caption cues, `poster-walkthrough.jpg`, `transcript.md` and 12 `step-*.jpg` visuals) is not precached; the Tutorial page streams its single walkthrough video on demand when online (or from the browser cache). **These media files and their transcript are still the v4.1.0 capture** (tutorial page copy in `tutorialData.ts`/`TutorialPage.tsx` is updated for v4.2.3; re-record/re-capture is a follow-up). The 404 fallback, social preview and apple-touch-icon are not needed offline.
- `cleanupOutdatedCaches: true` and `navigateFallback: 'index.html'` keep old deploys from serving stale assets; the app uses hash routing (`HashRouter`) so deep routes work on static Pages without server rewrites.

`public/.nojekyll` is committed and the deploy script also ensures `dist/.nojekyll` exists. Static files include `public/robots.txt`, `public/sitemap.xml`, `public/404.html`, `favicon.svg`, `favicon.ico`, `favicon-16x16.png`, `favicon-32x32.png`, `favicon-48x48.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`, `og-image.png`, `social-preview.png` and `api-config.json`.

## Social preview and metadata

- `public/og-image.png` (1200×630 PNG, Rune Compass branding) is referenced by `index.html` for Open Graph/Twitter cards at the absolute live URL.
- `public/social-preview.png` (1280×640 PNG) is a repository **Social preview** image for GitHub. GitHub does not read this from the repo automatically: upload it manually under **Settings → General → Social preview** (or via the repository settings UI) so shared GitHub links show the Atlas banner.
- `node scripts/generate-social.mjs` is the regenerated v4.2 brand/social generator (Chromium/Playwright): it writes `public/og-image.png` (1200×630), `public/social-preview.png` (1280×640) and `public/apple-touch-icon.png` (180×180, opaque) using the Rune Compass emblem. The older `scripts/tutorial/capture-og.mjs` still renders 1200×630 screenshots and predates the icon refresh; prefer `generate-social.mjs` for v4.2+ brand/social changes.
- After changing any absolute URL or social image, redeploy and refresh the GitHub social preview upload manually.

## Documentation screenshots

Screenshots referenced by `README.md`, `docs/USAGE.md` and `docs/screenshots/README.md` live in `docs/screenshots/`. [docs/screenshots/README.md](screenshots/README.md) is the authoritative list of current files and captions. **The current set is the v4.1.0 set (41 PNGs, ~5.55 MB, each ≤272 KB): 34 captures refreshed for v4.1 plus 7 new captures (`sheet-artifact-picker.png`, `codex-hover.png`, `upgrade-reached.png`, `optimize-mobile.png`, `playbook-mobile.png`, `playbook-mobile-options.png`, `owner-console.png`). It predates v4.2.0 through v4.3.0** and does not show the current UI (Home/Builds/Codex nav, Builds/Shared/Compare tabs, 6-tab workspace incl Acquisition, grouped boxes + Inspector editors, live-only Optimize stage/top-bar Jobs, trimmed Owner copy or the in-app Owner page). Desktop captures are 1440×900 at 1×; phone captures are 390×844 at 2× (`mobile-home.png`, `optimize-mobile.png`, `playbook-mobile.png`, `playbook-mobile-options.png`). Re-capture as a follow-up media pass.

| File | View |
| --- | --- |
| `home.png` | Home Builds table with lean Open + ⋯ actions, Shared segments and toolbar |
| `workbench.png` | Workbench Sheet/Team workspaces: roster trait slots, right dock, Team gear editor and Spec & Perks |
| `fusion-picker.png` | Docked picker with fixed 150px preview band, InfoTip trait text, fusion preview and Filters/Use actions |
| `optimize.png` | Optimize results (v4.1 capture: pre-v4.2.1 rail/theatre/job strip; current UI uses left rail, showcase/results and top-bar Jobs) |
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
| `optimize-mobile.png` | Phone Optimize stacked stage (390×844 @2×, v4.1 capture with the retired playback controls; current UI is live-only) |
| `playbook-mobile.png` | Phone Playbook 44px toolbar/pager and stacked At a glance cards |
| `playbook-mobile-options.png` | Phone Playbook scrollable Options sheet |
| `owner-console.png` | Local PC-only fallback owner console queue/detail view with Admin Only fields (in-app Owner page not yet captured) |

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

Optional flags: `--only=home,codex`, `--out=<directory>`, `--base=<url>`, `--owner-url=<url>` (for `owner-console.png`), `--skip-visuals` and `--visuals-only`. The capture script seeds ordinary saved builds through `localStorage` and captures each view; `owner-console.png` is captured from the real local fallback console on `127.0.0.1` (`node tools/owner-console/server.mjs --port 8788`) read-only, or that one shot is skipped with a warning if it is not running. The capture script's expected UI strings/tab counts are v4.2-era and still need updating for the v4.2.1–v4.3.0 changes (6-tab rail **Sheet · Numbers · Optimize · Upgrade · Playbook · Acquisition**, grouped boxes + Inspector editors, top-rail Acquisition checklist, live-only Optimize, trimmed Owner copy, version 4.3.0) when recapturing. See `docs/screenshots/README.md` for captions, step-visual mappings and root-site asset resizing notes. Screenshots are documentation assets only (not part of `dist/`).

The Tutorial walkthrough video (single **1:35 / 95.0 s**, 12-chapter video recorded from the v4.1.0 UI), poster, **30 caption cues** (VTT/SRT), transcript and 12 `step-*.jpg` visuals live in `public/media/tutorial/` (18 files, **24.0 MB**) using the `tutorial-walkthrough` asset stem (`tutorial-walkthrough-1080p.mp4` 15.69 MB, `tutorial-walkthrough-720p.mp4` 7.87 MB, `tutorial-walkthrough.en.vtt`/`.srt`, `poster-walkthrough.jpg`, `transcript.md`, `step-*.jpg`; see [TUTORIAL.md](TUTORIAL.md)); they are built into `dist/` and published with the site. Walkthrough media stays hosted on the site (there are no GitHub Release downloads). The PWA precache excludes `media/tutorial/**`. **Media and tutorial transcript are still the v4.1.0 capture; v4.2/v4.2.1/v4.2.3 tutorial page copy changed, so re-record/re-capture before marketing those visuals as current.**

## Release checklist

1. Refresh data snapshots if needed (`data/snapshots/<date>/`, curated files, `data/shared/approved/`), run `npm run data` and review `public/data/meta.json`. If the game install or assets changed, run `python pipeline/extract_icons.py`, `extract_sprites.py` and `extract_animations.py`, check each with `--check`, and commit regenerated assets, manifests and `src/lib/gameIcons.ts`.
2. Follow `AGENTS.md` (test ladder + release gate). Quick inner loop: `npm run test:fast`, `npm run test:py:fast`, `npm run typecheck`. Release gate: `npm run test:gate` (all Vitest via `test:unit`, owner-console via `test:owner`, full Python via `test:py` with `SIRALUM_SLOW=1`, `validate:data`, `check:version`, `build`). Equivalent manual steps: run Vitest (`npm test`; see `README.md` for current measured counts), owner-console tests (`node --test tools/owner-console` — **61**), Python pipeline tests, `python pipeline/validate_data.py` (`Validated 6609 records across 10 shards + 0 shared builds + 1003 scenarios`), `extract_icons.py --check`, `extract_sprites.py --check`, `extract_animations.py --check`, `npm run build` (precache entries are dynamic) and (against a preview) `npm run smoke`. Tutorial verification: `node scripts/tutorial/verify-tutorial.mjs`. Smoke and tutorial verification carry current UI expectations (Home/Builds/Codex, Builds/Shared/Compare, 6-tab **Sheet · Numbers · Optimize · Upgrade · Playbook · Acquisition** rail, grouped box grid + Inspector editors, top-rail Acquisition; 4.3.0 version) and pass locally (smoke 23/23, tutorial 209/209 against a preview); tutorial video/transcript and docs screenshots remain v4.1 captures until recaptured. Worker tests live in the `iru-api` repo (213 tests across 7 files).
3. Confirm version **`4.3.0`** in `package.json`, `package-lock.json` (top-level and `packages[""].version`), `src/lib/backup.ts` (`APP_VERSION`) and `public/data/meta.json` (`version` only; keep regenerated counts/meta intact) — `npm run check:version` asserts all four places and exits nonzero on mismatch. Confirm backup schema stays `BACKUP_VERSION = 1`. Tutorial **copy** in `src/features/tutorial/tutorialData.ts` and `TutorialPage.tsx` carries the **4.3.0** version label, but has **not yet been refreshed** for the post-v4.2.3 UI waves (Home/Builds/Codex nav, Compare on the Builds tab, 6-tab workspace incl Acquisition, grouped boxes + Inspector editors); tutorial media (single walkthrough 95.0 s, 30 caption cues, 18 files / 24.0 MB) and `docs/screenshots/` (**41 PNGs**, v4.1 captures) are still the older captures — recapture only if doing a media pass, and regenerate with `node scripts/tutorial/capture-docs-screenshots.mjs`. Social/brand assets: `public/og-image.png` (1200×630), `public/social-preview.png` (1280×640), `public/apple-touch-icon.png` (180×180) and the Rune Compass icon set can be regenerated with `node scripts/generate-social.mjs` (and other icon assets as configured). Local backup/import/reset behavior is documented in [USAGE.md](USAGE.md).
4. **Backend:** **The v4.3.0 Worker (`4387a99` + `65a1d2a`, version `5b9008fa-62ab-4f8f-ad72-325b1771faec`) is deployed** with remote D1 migrations `0002_accounts.sql` (users/sessions/user_builds) and `0003_submission_edits.sql` (owner_user_id/meta_json + submission_revisions) applied on 2026-12-28; it builds on `0cb6bdd`, `023eea8`, `199ebb3` and `ccf5269` (status feeds, admin auto-publish/slug/cache invalidation, CORS allowlist, admin auth rate limiting, structural-only submission validation). It adds optional accounts/cloud build sync and owned submissions/edit revisions (`/v1/auth/*`, `/v1/me/builds*`, `/v1/me/submissions*`, `/v1/admin/revision*`). Confirm `public/api-config.json` still points at `https://iru-api.iru-api.workers.dev` with the public Turnstile site key; never add secrets. For future backend changes, apply any new D1 migrations before deploying the Worker manually. No backend is required to browse the static snapshot.
5. `npm run deploy` (or `npm run deploy -- --skip-build` for the exact previewed build) publishes Atlas: the script creates a fresh single-commit `gh-pages` branch and force-pushes to `origin`. Deploy the root portfolio repo separately from its own local checkout if its captures/content changed; it is not built from this repo.
6. **Do not create a GitHub Release** (no release assets; walkthrough media is hosted on the site and release notes live in `CHANGELOG.md`). Keep prior GitHub Releases/tags removed; app footer/About/Tutorial link to **Changelog**. Update the GitHub repository social preview image manually if branding/copy changed (upload the current `public/social-preview.png`, 1280×640).
7. Verify the live site: version `4.3.0` in Settings → About & updates, shell brand/topbar (**Home · Builds · Codex**; Builds page **Builds · Shared · Compare** tabs; global **Jobs** chip and **Riddle** solver `Alt+R`; **6 workspace tabs Sheet · Numbers · Optimize · Upgrade · Playbook · Acquisition**) and footer **GitHub · Changelog · Owner · Siralim Wiki** (no Tutorial duplicate; no Releases links), Home Builds/Shared categories (**All / Approved / In review / Needs changes / Declined**), **Owner page `#/owner`** (Worker `ADMIN_TOKEN` entered once, trimmed copy, queue tabs incl **Pending edits** for available edit revisions, Approve & publish live, Decline/Needs changes note required; do not use real data for a smoke test unless intentional), Sheet roster + **grouped box grid** (**Creature & Spec / Loadout / Build-wide**; remembered box; legacy `gear` → Artifact) opening editors in the **Inspector** item-focus surface + Back bar, top-rail **Acquisition** page (unified checklist, search/category/Hide done/confirm Reset, ticks on `Build.acquisitionDone` mirrored on boxes), trait drag & drop / context-menu **Swap with slot** / Alt+Arrow + Undo, dock Hide inspector panel + roster **Inspector** button (no 24px handle rail), perk-aware advice (no bogus fusion warning for Animatus), real gem capacity + quick remove-gem, Artifact field order, signature max-one validation, real default scenario/Instability partial labels/enemy loadout in Numbers, Optimize left rail + main showcase, live-only stage (no playback controls) and topbar Jobs popover/sheet, 10 presets and all move groups off default, Settings hub deep links (9 sections incl **Account & sync**), Submit flow (from build ⋯ menu) with Turnstile against the live API, Shared page/voting, Tutorial route `#/tutorial` (on-site media; v4.3.0 version label, v4.1 media; post-v4.2.3 copy refresh pending), Codex 5 categories (Creatures/Equipment/World/Formulas/Data incl Terms) and `/codex?tab=data`, PWA offline fallback (shell/data precached; sprites/icons/anim/tutorial media cached or streamed on demand), `docs/screenshots/` links, and the root landing at https://irulansb.github.io/.

No release step runs in GitHub Actions; every build and publish action happens locally.
