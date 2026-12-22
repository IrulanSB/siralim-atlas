# Screenshots

Documentation captures for **v3.0.0 (Siralim Industrial)** referenced by [`../../README.md`](../../README.md), [`../USAGE.md`](../USAGE.md) and [`../DEPLOYMENT.md`](../DEPLOYMENT.md). They were captured from a local Vite dev server with the 2026-12-19 snapshot and four guide-free saved builds seeded by [`scripts/tutorial/seed.mjs`](../../scripts/tutorial/seed.mjs) (Hell Knight Endgame/Mid, Animator Endgame, Pyromancer Endgame). Desktop captures are 1440x900 at 1x; `mobile-home.png` is 390x844 at 2x. Every file is a PNG under 350 kB (large captures are palette-quantized with Pillow, using a 128-colour octree fallback when needed).

| File | View |
| --- | --- |
| `home.png` | Home **Builds** dense table (4 seeded saved builds) with Shared tab, toolbar actions (Tutorial, Import, New build), filters and mini party sprites |
| `workbench.png` | Workbench **Sheet** slot 01: unified roster with Innate / Fused / Artifact trait slots, markers, mode switch and docked Inspector |
| `fusion-picker.png` | Docked **Integrated picker** for fusion partner (filtered to `asura`) with Live fusion preview: fused trait, effective class, averaged base stats and searchable candidates |
| `optimize.png` | Optimize after a real Safe + Efreet family background job: Results header and actions, dual benchmark tiles with Replay sim, score facts, Resulting party, Top changes and the Results ready job strip |
| `compare.png` | Compare arena verdict board: 3 auto-picked saved builds, Arena scenarios (3 auto-picked), contender cards, verdict hero and Why cards |
| `playbook.png` | Playbook Full with sticky desktop **Sheet options** rail (pinned progress, Detail levels, Sections & order, Defaults), toolbar, pager and first parchment sheet |
| `codex.png` | Codex **Creatures** tab showing all 13 flat category tabs, shared search, class/New filters, sort and compact grouped creature rows with in-game icons |
| `codex-data.png` | Codex **Data** tab: Overview trust dashboard with coverage hero, snapshot tiles, source labels, coverage table and supporting cards |
| `upgrade.png` | Upgrade Mid build with saved Endgame target selected: target bar, target summary, cost/preset/apply bar and Before -> After diff across slots |
| `submit.png` | Build-context Submit (`#/build/demo_hk_end/submit`): Describe step with fixed build summary, metadata/commentary fields, Live preview (Public card) and Checks rail |
| `tutorial.png` | Tutorial page: two-cut switcher, poster-backed player, chapters rail and five-step quick start |
| `mobile-home.png` | Phone Home (390x844 @2x): dense build rows, toolbar and bottom navigation |

Regenerate from a running dev or preview server. The script defaults to `http://127.0.0.1:4342/`; use `--base` or `BASE_URL` for another port:

```bash
# Vite dev server (default base)
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4342 --strictPort
node scripts/tutorial/capture-docs-screenshots.mjs

# Or a production preview
npm run build
npm run preview -- --host 127.0.0.1 --port 4173 --strictPort
node scripts/tutorial/capture-docs-screenshots.mjs --base=http://127.0.0.1:4173/
```

Optional flags: `--only=home,codex-data`, `--out=<directory>`, `--base=<url>`. The script seeds builds through `localStorage`, opens the docked fusion picker with live preview, runs a real fast-pool background optimizer job (and dismisses the completion toast while leaving the Results ready strip), waits for Compare evaluations and image loads, selects the saved Upgrade target, scrolls the Playbook rail and checks mobile overflow. Every PNG stays under 350 kB. Documentation screenshots are not part of the production build (`dist/`). See [`../DEPLOYMENT.md`](../DEPLOYMENT.md) for the release flow.
