# Screenshots

Documentation captures referenced by [`../../README.md`](../../README.md) and [`../USAGE.md`](../USAGE.md). They were captured from a local preview of the production build using the 2026-12-19 snapshot and four saved builds seeded from the compiled Atlas guide stages ([`scripts/tutorial/seed.mjs`](../../scripts/tutorial/seed.mjs)). Desktop captures are 1440×900 at 1×; `mobile-home.png` is 390×844 at 2×. Every file is a PNG under 350 kB.

| File | View |
| --- | --- |
| `home.png` | Home: Saved builds in compact Rows (4 seeded Atlas stage builds), Atlas builds tab and tutorial card |
| `workbench.png` | Workbench Edit: party rail, slot + fusion editor and Advisor rail (Checks beside it) |
| `fusion-board.png` | Fusion Board: six prefilled pairs, roster tray, creature library and fusion preview |
| `optimize.png` | Optimize: Safe preset + Efreet family pool, dual Training Dummy / Enemy attack benchmark results and Why this wins |
| `compare.png` | Compare: three auto-picked saved builds, smart scenarios (Training Dummy, Enemy attack benchmark, Amalgam Gardens RD 64) and At a glance matrix |
| `playbook.png` | Playbook Full (70 pages): cover/first sheet, compact toolbar and pager |
| `codex.png` | Codex: Creatures tab, compact grouped list with sprites, stats and filters |
| `guide.png` | Atlas guide: Hell Knight — Infernal Vanguard Endgame stage with header, stepper, stage plan and upgrade summary |
| `upgrade.png` | Upgrade plan: Mid saved build targeting Late, cost chips, selection toolbar and action list |
| `data.png` | Data ledger: source coverage, badges, coverage table and scenario readiness |
| `tutorial.png` | Tutorial: Feature Tour cut selector, poster/player and chapters (palette-quantized PNG to stay under 350 kB) |
| `mobile-home.png` | Phone Home (390×844 @2×): saved rows, tutorial card, Atlas builds tab and bottom navigation |

Regenerate from a running preview (`npm run build`, then `node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4196 --strictPort`) with:

```bash
node scripts/tutorial/capture-docs-screenshots.mjs
```

Optional flags: `--only=home,codex` and `--out=<directory>`. See [`../DEPLOYMENT.md`](../DEPLOYMENT.md) for release notes. Documentation screenshots are not part of the production build.
