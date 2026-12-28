# Siralim Atlas — Agent Rulebook

Read this file first every session. It is the durable rulebook for this repository; memory,
workstream notes and plans are shorter-lived pointers that never override these rules.

## Project map & data flow

- `src/` — React + TypeScript PWA. `features/` owns pages/workflows (workbench, sim/replay,
  optimize, codex, playbook, home/shared, submit, owner, upgrade, settings, tutorial, command);
  `lib/` owns build rules, simulator/optimizer, data loading (`buildIndexes`), codec/backup,
  submissions and shared helpers; `components/` owns shared UI (InfoTip, Picker, Obsidian).
- `pipeline/` — Python stdlib data pipeline: snapshot/refresh (`wiki_refresh`, `build_scenarios`,
  `build_shared_library`), extraction, validation (`validate_data.py`), owner approval/publish.
- `public/data/` — committed JSON shards + `meta.json` (counts, version, coverage, gaps) plus
  `sprites/`, `icons/`, `anim/`, tutorial media. Loaded by `src/lib/data.ts` at runtime.
- `tools/owner-console/` — local-only Node fallback operator console (never deployed);
  `tools/owner-console/README.md` is its source of truth.
- `scripts/` — release/smoke/tutorial/social scripts plus `check-version.mjs` and
  `py-tests.mjs` (Python test wrapper). Root `docs/` holds long-form guides; `README.md` is
  the landing page; `CHANGELOG.md` is current v4.x history; `CHANGELOG-archive.md` is pre-v4.
- Separate repositories: Worker backend `iru-api` lives at
  `C:\Windows\Temp\opencode\iru-api`; the root-site portfolio repo is also separate. Do not
  edit, deploy or touch either unless the task explicitly targets it. No live API/D1 calls.

## LOCKED CONTINUITY RULES

Never change these willy-nilly, and never reintroduce removed features/patterns:

- **Tooltips:** `InfoTip` only — no native `title` tooltips on UI elements.
- **Context menus & shortcuts:** use the shared `ContextMenu` primitive (portal, `role=menu`,
  viewport-clamped, Shift+F10/ContextMenu key, arrows, submenu, Esc restores focus, mobile
  long-press ~500ms) on roster rows, trait tiles, picker rows, gear rows, box grid and saved
  builds; no browser context menu there. `?` opens the shortcuts overlay (Global, Workbench,
  Pickers, Lists) only when not typing and no dialog/picker is open; Alt+R and single-key
  Workbench keys ignore typing/dialogs/pickers while Ctrl/⌘ combos stay global. Use & next
  (creature/fusion/artifactTrait pickers) and roster `Start here`/`NEXT` cues share
  `nextFillTarget`: creature → fusion → artifact trait, then the next unfilled slot skipping
  filled slots; one Undo step per applied pick.
- **Notes:** inline `NoteField` writes `Build.itemNotes` (stable refs) + mirrors legacy `party[].notes`/`nether.note`; Submit pulls those same fields; no Slot Notes/Build Notes tabs or overlay-only notes.
- **Density/type:** density never increases; 11px is the UI floor, 12px is body text.
- **Assets:** real game assets only — no fake or generated art for in-game content.
- **Text honesty:** game text is verbatim; source/estimate labels are exactly
  `Game`, `Wiki`, `Game+Wiki`, `Unknown`, `Simulated`, `Modeled`, `Proxy` (no "Verified"/"Official").
- **Hosting:** zero-cost Cloudflare/static Pages; **no CI, GitHub Actions, Releases, tags or
  GitHub issues**. Every build/test/deploy runs locally.
- **Repos:** root-site repo untouched; Worker repo untouched unless explicitly scoped.
- **User todos:** never bulk-clear user-owned todos. Archive verbatim before consolidating.
- **Versions:** a version bump touches `package.json`, `package-lock.json` (top-level **and**
  `packages[""].version`), `APP_VERSION` in `src/lib/backup.ts` and `public/data/meta.json`
  (`version` only). Run `npm run check:version`. Backup schema stays `BACKUP_VERSION = 1`.
  Never bump a version or deploy unless asked.
- **Shipped behavior that must stay verified (no regressions):** cross-slot trait drag &
  drop, Alt+Arrow swap, single-step Undo; InfoTip hover persistence, nested glossary and
  Codex deep links; native per-panel mobile scroll with no horizontal overflow; signature
  creatures max 1 across primary/fusion slots; real Spell Gem capacity + quick remove;
  submissions allowed with blockers/warnings (advisory, reviewer decides); Sheet categories
  + remembered category; Acquisition checklist; no GitHub Releases links.
- Removed things stay removed (Team tab, bottom job strip, home view toggles, legacy
  `/guides` / `/releases` links, rating/reaction-via-GitHub flows).

## Workflow

1. **User idea** → capture it verbatim in a workstream note (archive source wording).
2. **Plan** only for approved work; at most one active plan.
3. **Change** minimally and only as discussed; do not refactor adjacent areas silently.
4. **Verify** with the ladder below (inner loop → relevant checks → release gate).
5. **Release** only when asked: CHANGELOG entry, docs updates, gate, then deploy.

**Continuity:** before reopening or reversing a decision, check OpenChamber memory,
active workstream note/plan, CHANGELOG and relevant docs. If a past decision is unclear,
ask with at most 3 concrete options; never silently rewrite prior decisions.

## Knowledge lifecycle

- `AGENTS.md`: durable rules only (this file).
- OpenChamber memory: compact **current state**, <2KB; rewrite/condense, never append endlessly.
- Workstream notes: ≤3000 characters; archive the user's idea verbatim; condense when stale.
- Plans: at most **1 active plan** at a time; delete when shipped/abandoned.
- On ship: put durable detail in `CHANGELOG.md` (current v4.x) or `CHANGELOG-archive.md`
  (pre-v4), capture any new rule in `AGENTS.md`, then delete the finished workstream note/plan.
- Todos: ≤10 workstream-level items; reword/merge, never bulk-clear; check off as done.

## Token & read discipline

- Read order: `AGENTS.md` → memory → active plan/note → targeted `grep`/range reads.
- Never whole-read `CHANGELOG.md`/archive, `SUBMISSIONS.md`, `docs/*.md`, `public/data/*.json`,
  `dist/`, lockfiles or `CHANGELOG-archive.md`. Use grep + offset/limit slices.
- Redirect noisy test runs to a temp file (e.g. `C:\Windows\Temp\opencode\...`) and surface
  only the last 10–15 lines. Vitest uses `--reporter=dot`.
- Do not rerun the full suite after every edit; use `test:related` / targeted files first.
- Do not run the network pipeline (`npm run data`) unless explicitly asked. Smoke,
  tutorial verification and Playwright only when relevant to the change.
- Stage only owned files explicitly (`git add <paths>`), never `git add -A`, especially when
  other agents share the worktree.

## Test ladder (measured locally 2026-12-28, Windows)

| Step | Command | Measured |
| --- | --- | --- |
| Inner loop | `npx vitest run <changed test> --reporter=dot` | seconds |
| Related | `npm run test:related -- <changed src files>` | fast |
| Types | `npm run typecheck` | ~10–20s |
| Fast unit | `npm run test:fast` (excludes `optimizerStageCaps.test.ts`) | ~12s wall, 46 files / 693 tests |
| Slow stage caps | `npm run test:slow` (`src/lib/sim/optimizerStageCaps.test.ts`) | ~3s (4 tests) |
| All unit | `npm run test:unit` (`vitest run --reporter=dot`) | ~12s wall, 47 files / 697 tests |
| Owner console | `npm run test:owner` (61 Node tests) | ~1s |
| Python fast | `npm run test:py:fast` (slow subprocess tests skip) | ~35s (178 tests, 12 skipped) |
| Python full | `npm run test:py` (sets `SIRALUM_SLOW=1`) | ~60s |
| Data validation | `npm run validate:data` | ~2s |
| Version check | `npm run check:version` | instant |
| Release gate | `npm run test:gate` (unit + owner + full py + validate + version + build) | minutes |
| UI/browser | `npm run smoke` / `node scripts/tutorial/verify-tutorial.mjs` (preview, only when relevant) | ~1–2min |

Notes: `npm test` remains the full Vitest alias. Python slow tests in
`pipeline/test_build_shared_library.py` (`TestValidatorDirectShardEdits`) and
`pipeline/test_publish_submission.py` (`TestApproveFlow`, `TestBackendApiApprove`) run only
with `SIRALUM_SLOW=1`. `optimizerStageCaps.test.ts` is the designated `test:slow` module.
The Vitest suite is consolidated into behavior-focused domain suites (47 files; no per-module micro-test
files) with assertions auto-scaled from committed data; the small curated locked-invariant guard set lives
in `src/styles/uiGuards.test.ts` (native-title AST ban, 11px/12px typography floor/contrast, honesty labels,
brand/copy, mobile scroll). Never run `npm run data` for verification.

## Delegation protocol

- Context packet (≤15 lines): goal, owned paths, forbidden paths, constraints/locked rules,
  verification commands, done-when, report cap. Reuse existing subagent sessions.
- Parallel agents only on non-overlapping files/directories. If paths overlap, serialize.
- Subagents cannot ask the user interactively: if blocked, finish with a plain-text
  `DECISION NEEDED` block (question, ≤3 options, recommendation, default assumption).
- Report template (≤25 lines / ≤300 words): Status; Changed (files); Verification (commands +
  numbers); Risks/Caveats; Decision needed only if blocked.

## Visual question protocol (user finds visual menus hard to navigate)

- Small choice: a plain native card with 2–5 options, recommended option marked.
- Visual A/B/C: one one-tap static mockup page using real project assets/data. Each option is
  one large button that submits immediately. No tabs, dropdowns, accordions, hover-only
  controls, drawers or multi-step flows.
- Max 3 questions per page, max 4 options per question, one theme per page.
- Generated images only for genuinely pictorial choices, never for UI mockups of app screens.

## Change hygiene & release checklist

- Add a `CHANGELOG.md` entry for every user-visible or workflow change (no version bump
  unless asked). Keep pre-v4 history in `CHANGELOG-archive.md`.
- Docs ownership: `README.md` landing/quick start/workflow pointer; `docs/DEPLOYMENT.md`
  release checklist; `docs/DATA.md` counts/validation/snapshot layout; the Worker repo's
  `README.md` (`iru-api`) is backend source of truth with `docs/BACKEND.md` mirroring the
  Atlas-facing API; `tools/owner-console/README.md` local console/backend fallback behaviour;
  `docs/SIMULATOR.md`, `docs/USAGE.md`, `docs/TUTORIAL.md` for their domains.
- Cleanup: remove stale `.openchamber/screenshots` JPG captures, `test-results/`, `tmp-*`,
  scratch files and temporary logs before finishing; leave no generated artifacts untracked.
- Release gate checklist: `npm run check:version`; `npm run typecheck`;
  `npm run test:unit`; `npm run test:owner`; `npm run test:py`; `npm run validate:data`;
  `npm run build`; smoke/tutorial checks against a fresh preview if UI/media/routes changed;
  CHANGELOG + docs updated; deploy only when the user asks (`npm run deploy`). No CI.
