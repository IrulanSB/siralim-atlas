# Deployment and release

Siralim Atlas is a static Vite + React PWA hosted on GitHub Pages at https://irulansb.github.io/siralim-atlas/. Deployment is **manual from a local machine** by pushing a built `dist/` snapshot to the `gh-pages` branch. There are **no GitHub Actions, no CI pipeline and no PR checks**; run the local checks yourself before deploying.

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
npm test                 # 971 Vitest tests across 67 files
python pipeline/test_approve_submission.py
python pipeline/test_build_shared_library.py
python pipeline/test_build_atlas_guides.py
python pipeline/validate_data.py
npm run build            # tsc --noEmit + vite build -> dist/
npm run preview -- --host 127.0.0.1 --port 4173   # optional preview
npm run smoke            # optional Playwright checks against the preview (set BASE_URL)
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

- `globPatterns: ['**/*.{js,css,html,svg,png,json,woff2}']` precaches the app shell and the committed `public/data/*.json` shards (all gameplay catalogs, `meta.json`, `scenarios.json`, `atlasGuides.json`, `sharedBuilds.json`, etc.) so Home, Codex, Numbers, Optimize, Compare, Atlas guides and Playbook work offline after first load. `maximumFileSizeToCacheInBytes` is 8 MB per file (largest shard `traits.json` ~3.8 MB, `scenarios.json` ~3.7 MB).
- `globIgnores: ['sprites/**', 'media/tutorial/**', '404.html', 'og-image.png', 'social-preview.png', 'apple-touch-icon.png']`: sprites, tutorial videos/posters/captions, social images and the 404 page are **not** in the install-time precache.
- **Sprites** (`public/sprites/*.png`, 1,198 files) use a runtime `CacheFirst` cache (`atlas-sprites-v1`, up to 2,500 entries, 30-day max age) filled on demand by Codex/Workbench as they appear.
- **Tutorial media** (`public/media/tutorial/**`) is not precached; the Tutorial page streams MP4s on demand when online (or from the browser cache). The 404 fallback and social preview are not needed offline.
- `cleanupOutdatedCaches: true` and `navigateFallback: 'index.html'` keep old deploys from serving stale assets; the app uses hash routing (`HashRouter`) so deep routes work on static Pages without server rewrites.

`public/.nojekyll` is committed and the deploy script also ensures `dist/.nojekyll` exists. Static files include `public/robots.txt`, `public/sitemap.xml`, `public/404.html`, `favicon.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png`, `og-image.png` and `social-preview.png`.

## Social preview and metadata

- `public/og-image.png` (1200x630) is referenced by `index.html` for Open Graph/Twitter cards at the absolute live URL.
- `public/social-preview.png` (1280x640) is a repository **Social preview** image for GitHub. GitHub does not read this from the repo automatically: upload it manually under **Settings -> General -> Social preview** (or via the repository settings UI) so shared GitHub links show the Atlas banner. `scripts/generate-social.mjs` regenerates the social/brand PNGs with Playwright if copy or branding changes.
- After changing any absolute URL or social image, redeploy and refresh the GitHub social preview upload manually.

## Documentation screenshots

Screenshots referenced by `README.md` and `docs/USAGE.md` live in `docs/screenshots/`. Capture them from the deployed or local preview at desktop width unless noted, using the current snapshot data:

| File | View |
| --- | --- |
| `home.png` | Home with Saved, Shared and Atlas builds tabs (Shared tab requires an approved build or a populated local fixture) |
| `workbench.png` | Workbench Edit with slot cards, Checks and Advisor rail |
| `fusion-board.png` | Fusion Board with roster tray and six pairs |
| `optimize.png` | Optimize with goal presets, stage caps and results |
| `compare.png` | Compare with tray, scenario set, overview matrix and panels |
| `playbook.png` | Playbook sheet with pager and options |
| `codex.png` | Codex browser (spells filter or creatures view) |
| `guide.png` | Atlas guide stage page with evidence and upgrade summary |
| `upgrade.png` | Upgrade plan with action list and cost totals |
| `data.png` | Data & sources ledger |
| `tutorial.png` | Tutorial page with video poster/cut selector |
| `mobile-home.png` | Phone-width (390 px) Home with mobile navigation |

Screenshots are documentation assets only (not part of `dist/`). The tutorial videos/posters/captions come from the tutorial production script and live in `public/media/tutorial/` (see [TUTORIAL.md](TUTORIAL.md)); they are built into `dist/` and published with the site, while the MP4 cuts can also be attached to a GitHub Release (`v2.0.0`).

## Release checklist

1. Refresh data snapshots if needed (`data/snapshots/<date>/`, curated files, `data/guides/`, `data/shared/approved/`), run `npm run data` and review `public/data/meta.json`.
2. Run Vitest, Python tests, `npm run build` and (against a preview) `npm run smoke`.
3. Confirm any tutorial/media or screenshot changes are in place and docs counts still match `meta.json`.
4. `npm run deploy` (or `npm run deploy -- --skip-build` for the exact previewed build).
5. Update the GitHub repository social preview image manually if it changed; publish a GitHub Release (`v2.0.0`) with tutorial MP4 downloads if desired.
6. Verify the live site, tutorial route `#/tutorial`, PWA install/offline behavior and `docs/screenshots/` links.

No release step runs in GitHub Actions; every build and publish action happens locally.
