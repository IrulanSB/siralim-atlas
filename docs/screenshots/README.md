# Screenshots

Documentation captures for **v2.1.0 (Obsidian Codex)** referenced by [`../../README.md`](../../README.md), [`../USAGE.md`](../USAGE.md) and [`../DEPLOYMENT.md`](../DEPLOYMENT.md). They were captured from a local Vite dev server with the 2026-12-19 snapshot and four saved builds seeded from the compiled Atlas guide stages ([`scripts/tutorial/seed.mjs`](../../scripts/tutorial/seed.mjs)). Desktop captures are 1440×900 at 1×; `mobile-home.png` is 390×844 at 2×. Every file is a PNG under 350 kB (large captures are palette-quantized with Pillow, using a 128-colour octree fallback when needed).

| File | View |
| --- | --- |
| `home.png` | Home: Saved builds in Cards (4 seeded Atlas stage builds) with Atlas builds tab and Obsidian Codex shell |
| `workbench.png` | Workbench Edit slot 01: party rail, six-section flow (Creature/Fusion/Extra traits/Artifact/Spell Gems/Notes), Advisor/Checks/Sources strip and slot toolbar |
| `fusion-board.png` | Full-screen Fusion Board route (`#/build/demo_hk_end/fusion?slot=1`): party slots, trait-first candidate browser with recommended shelf and trait text, Fusion Preview with fused trait and base-stat deltas |
| `optimize.png` | Optimize after a real Safe + Efreet family search: Results header with actions/chips, Training Dummy and Enemy attack benchmark tiles with Replay sim, score facts and Resulting party lineup |
| `compare.png` | Compare arena verdict board: 3 auto-picked saved builds, Arena scenarios (3 auto-picked), contender cards and verdict hero |
| `playbook.png` | Playbook Full (70 pages): compact toolbar, progress pager and cover/first parchment sheet |
| `codex.png` | Codex Creatures: compact grouped list with stat/material icons, filters and trait preview triggers |
| `guide.png` | Atlas guide Hell Knight — Infernal Vanguard Endgame: visual hero, party lineup, 5-stage stepper and stage plan |
| `upgrade.png` | Upgrade plan: Mid build targeting Late, styled target selects, target summary with party tiles and envelope pills, cost tiles and action toolbar |
| `data.png` | Data Overview trust dashboard: coverage hero, snapshot tiles, source labels and coverage table |
| `tutorial.png` | Tutorial: video-first cut switcher, poster player, chapters rail and quick start (palette-quantized PNG to stay under 350 kB) |
| `mobile-home.png` | Phone Home (390×844 @2×): Saved cards and bottom navigation |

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

Optional flags: `--only=home,codex`, `--out=<directory>`, `--base=<url>`. The script seeds builds through `localStorage`, stresses real UI flows (runs the optimizer, waits for Compare evaluations and image loads) and keeps every PNG under 350 kB. Documentation screenshots are not part of the production build (`dist/`). See [`../DEPLOYMENT.md`](../DEPLOYMENT.md) for the release flow.
