# Siralim Atlas — Agent Rulebook

Read this file first every session. It is the durable rulebook for this repository; memory,
workstream notes and plans are shorter-lived pointers that never override these rules.

## Project map & data flow

- `src/` — React + TypeScript PWA. `features/` owns pages/workflows (workbench, sim/replay,
  optimize, codex, playbook, home/shared, submit, owner, upgrade, settings, command);
  `lib/` owns build rules, simulator/optimizer, data loading (`buildIndexes`), codec/backup,
  submissions and shared helpers; `components/` owns shared UI (InfoTip, Picker, Obsidian).
- `pipeline/` — Python stdlib data pipeline: snapshot/refresh (`wiki_refresh`, `build_scenarios`,
  `build_shared_library`), extraction, validation (`validate_data.py`), owner approval/publish.
- `public/data/` — committed JSON shards + `meta.json` (counts, version, coverage, gaps) plus
  `sprites/`, `icons/` and `anim/`. Loaded by `src/lib/data.ts` at runtime.
- `tools/owner-console/` — local-only Node fallback operator console (never deployed);
  `tools/owner-console/README.md` is its source of truth.
- `scripts/` — release/smoke/social scripts plus `check-version.mjs`, `py-tests.mjs` (Python
  test wrapper) and `lib/seed.mjs`. Root `docs/` holds long-form guides; `README.md` is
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
  builds; no browser context menu there. Keyboard guards live in `src/lib/hotkeys.ts` and
  `src/lib/pickerKeys.ts`: `?` opens the shortcuts overlay (Global, Workbench, Pickers, Lists)
  only when not typing and no dialog/menu/picker is open; Alt+R (`code === "KeyR"` fallback on
  macOS, AltGr/Ctrl+Alt rejected) and single-key Workbench keys ignore typing/dialogs/menus/pickers
  while Ctrl/⌘ combos (Ctrl/⌘+K palette, Ctrl/⌘+, Settings) stay global except over another modal;
  topmost-only Esc (defaultPrevented/IME/repeat guards; picker/peek/filters/search close first,
  menu restores focus, InfoTip consumes Esc only when focus is inside its popup); picker focus
  stays on search, Enter chooses the highlighted/active row, Esc restores focus to search then
  closes to opener; overlay + Settings reference are generated from `GLOBAL_SHORTCUT_DEFS`,
  `WORKBENCH_SHORTCUTS`, `PICKER_*_KEYCAPS` and `SHORTCUT_GROUPS` (Redo label `Ctrl/⌘+Y`). Use &
  next (creature/fusion/artifactTrait pickers) and roster `Start here`/`NEXT` cues share
  `nextFillTarget`: creature → fusion → artifact trait, then the next unfilled slot skipping
  filled slots; one Undo step per applied pick.
- **Notes:** all note fields use `NoteField` in Inspector/Submit surfaces — **Slot note** in the Inspector
  creature view; Artifact/Netherstone/Spell Gems/Relics/Cards/Guilds notes in
  BoxInspector/NetherstoneBuilder; Build notes in BoxInspector — never inline in the visual box grid.
  Writes `Build.itemNotes` (stable refs) + mirrors legacy `party[].notes`/`nether.note`; Submit pulls
  those same fields; no Slot Notes/Build Notes tabs or overlay-only notes.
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
- **Welcome home, Builds landing, shell & removed Tutorial:** `/` is the **Welcome homepage**
  (animated **Eternal Carousel Director's Cut** + **Your Atlas** dashboard; user-approved
  animation exception, reduced-motion safe, real game assets only — no fake/generated game art):
  up to 5 saved builds first (recent, class-diverse) then fill from 5 curated real showcase
  builds; metrics via `evaluateBuild` on real library scenarios labeled `Simulated`; 6-second
  auto-advance pauses on hover, keyboard `:focus-visible` and hidden tab; dots/arrows jump and
  reset the timer; reduced motion renders static with working controls; CTA **Continue building**
  → `/build/:id` for saved, **Open build** → `/showcase/:slug` for curated; `/showcase/:slug` is a
  read-only build sheet with **Copy to my builds**; Your Atlas shows Recent builds, Continue card,
  quick actions (New build / Import → `/builds?import=1` / Codex / Shared) and real Atlas totals;
  zero-saved state uses the welcome card + curated hero; no build-JSON export. `/builds` remains
  the Builds landing and Builds nav is active only there; `/shared` redirects to
  `/builds?tab=shared`; `/tutorial` and legacy `/guides/*` redirect to `/builds`; unknown routes
  redirect to `/`; no Home nav link. Topbar is 36px icon-only with InfoTips/aria labels: left
  brand → `/` (`aria-label="Siralim Atlas — Home"`) → Builds → Codex → Search (pure icon, no Ctrl K
  keycap; aria/InfoTip keep the shortcut) → Riddle (`Alt+R`); right **Saved chip → Shortcuts (`?`)
  → Account → Settings** (no Jobs; one topbar Saved chip, no duplicate `.wb-saved`; `TopbarIcon`
  standardized lucide 16px/18px stroke 1.75, 28/40px hit boxes); no snapshot pill or word labels.
  Mobile bottom nav is icon-only Builds/Codex; footer is **GitHub + Owner only** (no Changelog/Wiki,
  tagline, disclaimer or snapshot line). **Tutorial stays removed** (no route/page/links/media/
  scripts/tests; `/tutorial` redirects to `/builds`). This rulebook and docs must not mention
  tutorial verification or media as current.
- **Sharing, imports & approved-only Shared:** build Share is **share link + Submit build only**
  (no share-code box, no build JSON export); no Export JSON in More/Build actions, Playbook
  Export (HTML/Markdown/Playbook bundle only), Optimize results or Upgrade Paste. Existing
  `#/import/SA1…` share links keep working; Home Import accepts share link/code, Planner link,
  SAM1 macro, Copy-Macro text and Siralim in-game export, and rejects raw build JSON. **Shared is
  approved-only** (no status segments, pending/declined fetches or pending rows; local receipts
  live on the Shared toolbar + Profile). Builds/Shared use master list + collapsible remembered
  **visual preview rail**; Codex and Compare right rails are collapsible and remembered; Compare
  Scenarios & base settings is inline (no drawer).
- **Storage, backups & quota:** saved builds are **user data** in IndexedDB `siralim-atlas-data`
  (v1), separate from regenerable cache DB `siralim-atlas-cache` and from snapshots DB
  `siralim-atlas-snapshots` (v1, store `snapshots`). The builds DB holds ONLY `builds` (per-build
  records keyed by id) and `meta` (`order: string[]` + `migration` marker `{version,state,source,at,count}`);
  snapshots live in the separate DB so builds-DB corruption/eviction cannot take them (legacy
  snapshots store migrates verified then clears). Hydration awaits the DB before render
  (`BuildsProvider` gate). Save behavior: edits write a synchronous localStorage journal
  `siralim-atlas.builds.journal.v1` (tab slots, CRC-32, ops upsert/delete/replace, compacted/bounded)
  BEFORE the 300 ms idle debounce / 1,000 ms max wait; writes use strict IndexedDB transactions
  with read-back verification and `tx.commit()` on visibility hidden; the journal is trimmed ONLY
  after a verified commit and replayed at boot. Prior-library marker `siralim-atlas.builds.state.v1`
  `{version,hadBuilds,count,updatedAt}` drives boot recovery: when it records a prior library and
  the builds DB is missing/empty/corrupt, recover the newest valid snapshot (verify a new snapshot
  before pruning; corrupt raw DB is preserved in `.corrupt-backup`). Multi-tab: Web Locks
  (`withBuildsLock`) + BroadcastChannel live-order merge/refresh; a stale tab must not overwrite
  concurrent additions/deletions, and same-build conflicts resolve by newer `updatedAt`. Legacy
  localStorage `siralim-atlas.builds.v1` migrates atomically with read-back verification
  (`migrating → ready`), then the legacy key is removed; corrupt legacy payload is copied to
  `.corrupt-backup` before an empty DB is initialized; failure rolls back and falls back to
  localStorage. If IndexedDB is unavailable/blocked, builds fall back to localStorage
  `siralim-atlas.builds.v1` (never memory-only). Corrupt IDB is backed up to `.corrupt-backup`
  and the session uses localStorage fallback. `.corrupt-backup`, journal and state marker stay in
  localStorage and are never auto-deleted by cleanup/quota/boot/**Reset settings** (only explicit
  Settings row Clear for corrupt backup or Delete everything removes them) and journal/marker are
  excluded from slim backups. **Snapshots:** rolling newest **3**
  `{version:1,id,createdAt,reason,label,builds}`; reasons `auto`, `before-import`,
  `before-delete-builds`, `before-delete`, `before-restore` (labels Automatic / Before import /
  Before delete builds / Before delete / Before restore). Boot auto snapshot runs only when
  non-empty, changed vs the newest snapshot, and newest is ≥1h old; explicit safety snapshots may
  record empty and run before import, Delete builds, single-build delete and restore. Single-build
  delete (Home/Workbench) saves a **Before delete** snapshot first and shows an **Undo** toast
  (restores memory/IDB/order; cloud-tombstoned builds restore under a new local id). Settings lists
  `N of 3 kept` rows + Restore modal (saves Before restore first, then replaces builds). Delete
  everything clears builds + snapshots + journal + state marker + corrupt backup + local app state;
  Reset settings / Delete builds keep builds/snapshots (Reset keeps journal/marker/corrupt);
  snapshots are excluded from slim backups and old-backup import and are never cleared by Free
  space safely, Clear optimizer data, API cache clear or localStorage cleanup; failures are
  non-fatal.
  Optimize results/pins are **session-only** (never persisted; legacy `atlas.optimize.result.*`
  keys cleaned at boot; reload starts empty). **Regenerable caches** live in IndexedDB
  `siralim-atlas-cache` / `kv`: API response caches (pending, votes, subvotes, submission detail),
  slim optimizer job metadata (no result payloads) and receipt snapshots (newest 12,
  `receipt:<id>`); when IDB is unavailable/blocked **these regenerable caches** fall back to
  memory, NEVER localStorage. Ballots, auth and cloudSync stay in localStorage; receipt metadata
  stays in localStorage (100 cap) + snapshots in IDB. Quota failure auto-frees only regenerable
  data (legacy/orphan/picker-memory localStorage keys + IDB API cache/job metadata), retries once
  and shows a GlobalToast; the error banner appears only if the retry fails and pending edits stay
  queued for a later retry. Never touch builds, snapshots, receipts, drafts, notes, ballots, auth,
  cloudSync, journal, state marker or corrupt backup in cleanup/quota paths.
  Settings preserves the **16-row** localStorage table (incl. `corruptBackup`, non-clearable
  `account`) and estimated localStorage meter (~5,242,880 chars / ~10.0 MB binary,
  browser-dependent), **Free space safely** and **Clear optimizer data**, plus **Browser storage**
  estimate (`navigator.storage.estimate()`, browser-dependent), honest
  **Protected: Yes/No/Unsupported** (`persisted()`) with plain explanation, **Build snapshots**
  list/restore, and **Last export** reminder (**Never — export a backup** / older than 14 days
  **Overdue — export a backup**; Export now clears it). Storage & backup is a **numbered flow**:
  Storage Health overview (7 tiles, no old summary strip) → **1 On this device** (builds/snapshots
  + Restore) → **2 Backup & restore** (Export now/Import + cloud card) → **3 Browser storage &
  cleanup** (estimate + storage protection, Free space safely, Clear optimizer data; the usage
  meter + 16-row table stay collapsed under `details[data-advanced-storage]` until opened) →
  **4 Install as an app** → Danger zone; Account & sync remains in the Data rail. Slim safe
  backups allowlist essential prefs and exclude optimizer results/jobs, API caches, corrupt backup,
  journal, state marker, receipts, drafts/submission edits, owner token, picker memory, account
  state and snapshots; importing old backups filters those excluded keys. **Import safety:** backup
  import preserves auth, cloudSync, ballots, `.corrupt-backup`, journal and marker and writes builds
  BEFORE preferences (failure rolls back prefs); snapshot data is never imported. BACKUP_VERSION
  stays 1.
- **Storage Health, Save chip, auto persistent storage & install hints:** Settings → Storage &
  backup is the **Storage Health** panel: 7 health tiles (local save, storage protection,
  persistence mode, last local commit, local builds/snapshots detail, off-device export reminder,
  cloud backup), save pipeline/statuses (`Saved`, `Saving…`, `Journal N` pending, `Not saved`),
  local copies, snapshot list/restore, export card with **Export now**, cloud status/usage/paused
  notice, Browser storage estimate + collapsed advanced usage meter/16-row table + Free space
  safely + Clear optimizer data, and **Install app**. The topbar has a compact
  **`.topbar-save-chip`** (`[data-save-chip]`, click opens Storage Health) as the approved exception
  to the icon-only rule: it is NOT `.topbar-tool`; left 2 tools (Search, Riddle) and right 3 tools
  in order **Shortcuts → Account → Settings** (right order overall: single Saved chip →
  Shortcuts → Account → Settings; no Jobs; no duplicate `.wb-saved`) stay unchanged;
  InfoTip/aria labels, 11px floor, label hidden on phones with no mobile overflow. **Auto
  persistent storage:** `navigator.storage.persist()` is requested **automatically at app boot**
  (shared once-per-app-load promise), plus limited automatic retries after the first user
  interaction and first saved build (max 3 attempts/load; failures never fatal). There is NO
  Protect button/toggle anywhere; show honest `Protected: Yes/No/Unsupported` +
  `[data-persist-explain]`. Legacy `siralim.atlas.storage.persistAsked` is still written for
  diagnostics but no longer blocks boot.
  Install hints: capture `beforeinstallprompt` for **Install app** in Storage Health; show a
  one-time dismissible Safari/iOS/macOS banner (`[data-install-hint-banner]`) with the backup-first
  warning, remembered in `siralim.atlas.storage.installHintDismissed`.
- **Cloud backup v4.8 (free-tier only, live since v4.8.0):** cloud backup uses the free-tier-only D1
  `BACKUP_DB` (`iru-api-backups`, separate from `ATLAS_DB`); **no R2, paid add-ons or paid plans**;
  limits are fixed and never close to limits or pay. The v4.8 frontend requires **Worker ≥ a802b02
  with `BACKUP_DB`** (production `database_id` bound in `wrangler.toml` by `48caed1`,
  `migrations_backup/0001_cloud_backup.sql` applied remote, Worker deployed BEFORE frontend). Live:
  v4.11.0 frontend + Worker `a802b02`/`48caed1` (version `c5fc760b-0b71-4cff-9bea-c04a261fa7c6`,
  deployed 2026-12-29; Worker unchanged in frontend-only v4.9.0/v4.10.0/v4.11.0). Limits: 150 active builds, 4 MiB active, 16 MiB account total (8 MiB history, 4 MiB
  trash 30 days), 256 KiB build, 32 KiB meta, 5 versions/build (15-min coalesce), 500 tombstones,
  10 mutations/sync; daily budgets 200 credits/account (put/restore 8, delete/purge 4) + 2,000
  sync calls/account, global 60,000 credits/day; soft pause 250 MiB, hard 300 MiB; errors
  `429 sync_budget_exceeded`, `503 cloud_backup_paused`, `409 build_quota_exceeded`,
  `413 storage_quota_exceeded`. Legacy `/v1/me/builds*` endpoints stay on `BACKUP_DB` with raised
  limits/versions/trash + lazy copy. Auto-backup is a one-time per-account/device opt-in (modal +
  Account card) defaulting to **Turn on automatic backup** vs **Local-only** (closing = Local-only);
  old upload prompt removed. Client sync is a batched idempotent persisted outbox
  (`clientMutationId`, ≤10/≤2 MiB) with replay/backoff/online retry and local-first pauses
  (429/503/quota until resetsAt/retryAfter); Account has versions (last 5, preview, restore, 409
  conflict resend/use-server) and trash (30-day countdown, restore, Delete forever). Snapshots are
  never uploaded to cloud backup.
- **Workbench visual boxes, notes, actions, scoped peeks & sources:** Workbench has no party-roster
  header bar/footer, no slot-row header, no group headings and no box title bars. The right dock has
  exactly three tabs **Inspector · Advisor · Checks** (no Sources tab; no open-sources plumbing/buttons).
  Nine header-free visual boxes render in two groups — **Loadout** (Artifact, Netherstone, Spell
  Gems) then **Build-wide** (Relics, Cards, Guilds, Macros, Build notes, **Spec & Perks** last) —
  as read-only visual summaries (real tiles/chips/icons/sprites, no helper lines or bottom Open
  in Inspector label); `.wb-box-main`/`.wb-box-body` flex-fill the whole box so every blank corner
  clicks and opens its Inspector editor, with no inline NoteFields, inline action buttons or
  acquisition mirror badges (scoped acquisition progress lives in the Inspector focus bar). Empty
  boxes render a dashed full-bleed `.wb-box-empty` placeholder tile with `.wb-box-empty-ico` + the
  existing labels/order (`No Artifact planned`, `Netherstone off`, `No Spell Gems socketed`, `No
  Relics planned`, `No card sets targeted`, `No Guild targets`, `No macros saved`, `No build notes`,
  `No specialization`). **Spec & Perks box (last, shipped in v4.11.0, `066533e`):** real spec seal +
  name, `N pts · X/Y perks ranked · tag` line, segmented violet **Anointments** meter (`x/cap`,
  e.g. `5/5 cap`), gold **Ascension** meter (`rank/max`, omitted when the spec has no ascension
  perk), up to 4 ranked rows with violet anointment diamonds, pips for ≤5-rank perks / gold bars
  for larger perks, numeric `rank/max`, `+N more ranked`; empty states `No specialization`
  (dashed full-bleed) or `No perks ranked` muted chip with meters hidden; stays a read-only
  whole-box button (click/Enter opens Inspector, ContextMenu Open in Inspector only, no headers
  or inline actions). Notes are edited only in Inspector (see Notes rule). Slot/
  gear actions live in the roster row ContextMenu (Copy/Paste gear keep `Alt+C`/`Alt+V`; box
  ContextMenu keeps box quick actions); the collapsed/narrow Inspector reopen control is the
  header's icon-only `Open inspector` button. Fancy hover cards are scoped (`peekModel.ts`):
  left creature block = full slot summary; Innate tile = primary creature card; Fused tile =
  fusion partner stats + fused trait only; Artifact tile = artifact + artifact trait only;
  pickers show scoped row peeks. Acquisition sources live on all entity tooltips via the shared
  `SourcesBlock` (`src/components/SourceCard.tsx`: aggregate `Game`/`Wiki`/`Game+Wiki`/`Unknown`
  chip + count + grouped role/title/subtitle/all claim fields, compact scrollable) rendered in
  `.wb-peek-sources` (full = all slot entries; innate = creature + trait-innate; fused = fusion +
  trait-fused; artifact = stat-*/trick-*/artifact-trait/artifact-spell only; Nether sources only
  while enabled; no cross-scope leakage), picker hover peeks + pinned preview bands +
  `PreviewTrait` dialogs (`PickerItem.claims` on all builders), and `SourceChip` InfoTip dialog
  popovers (`.wb-source-tip-pop`; `.source-block-group` when grouped) in Inspector trait rows,
  slot gear-line chip and Gem/Artifact/Nether editors. `claimsSourceLabel` lives in
  `src/lib/sourceLabels.ts` (re-exported from `workbench/sources.ts`); empty claims always show
  honest `Unknown` + “No sources recorded for this item.”. Spell Gem properties use the inline
  searchable family-grouped combobox (multi-add, dupes/capacity disabled, verbatim effects, one
  Undo per pick). Lean copy stays lean: no reintroduced helper paragraphs/status strips. Stat/math
  explanations live in Codex (Fusion glossary rounded-down rule + Formulas `fusion-base-stats`);
  Workbench and other pages keep numbers, labels and short tags. Game text verbatim and honesty
  labels exact.
- **Workbench motion pack (`src/features/workbench/motionPack.ts`, shipped in v4.10.0):**
  functional state-change-only motion, never ambient decoration — one-shot sprite chute on picker
  apply / `Alt+Arrow` swap / drag-drop / clear / Undo (140ms exit, 100ms delay + 200ms enter,
  clipped in the slot socket; primary + fusion sprites), 2px brass active-slot rail glider via
  `getBoundingClientRect` + `ResizeObserver` (220ms transform / 180ms height ease-out, no
  transition on first placement, `is-selected`/`aria-current` preserved), Inspector stat rAF
  count-up (220ms ease-out to exact final DOM text, 420ms changed-field brass flash; picker
  remount cue via WorkbenchPage; skipped on mount/unchanged), roster trait tiles + Inspector trait
  rows collapse (180ms) then stamp (120ms) with a temporary `aria-hidden` leaving element and no
  duplicate info, Checks dock count + Checks summary counts roll (150ms) + one-shot 360ms pulse on
  issue changes (incl. picker remount cue), and 2px primary/fusion class-color rails from
  `--class-*` tokens (200ms color blend, no row-height change). Rapid changes restart cleanly and
  timers/frames clean up on unmount. `prefers-reduced-motion: reduce` skips hooks/timers in JS and
  forces end states instantly in CSS. Single-step Undo, `Alt+Arrow` swap and drag/drop stay
  unchanged.
- **Numbers, Optimize & Upgrade — one-page dashboard (`c9a2f97`):** Numbers is **one scrolling page**
  with **no tab strip/tablist/`aria-selected`/`SegmentedTabs`** and eight sections in flow order:
  **Overview → Timeline → Breakdown → Advisor → Coverage → Log → Optimize → Upgrade**
  (`[data-numbers-section]`; ids `numbers-overview`, `numbers-panel-replay`, `numbers-panel-breakdown`,
  `numbers-panel-advisor`, `numbers-panel-coverage`, `numbers-panel-log`, `numbers-panel-optimize`,
  `numbers-panel-upgrade`). The unified **Timeline** stage combines the turn chart, shared
  `ReplayControls`, turn chips, active-turn detail, event strip, inline `ReplayPanel`
  (`#numbers-replay-detail.numbers-replay-tab`) and Events list; long lists use progressive
  disclosure previews (log 12 / events 8 / enemies 12 / sources 10 + Show all/fewer). A sticky
  **jump rail** (`.numbers-sticky-bar.numbers-jump-bar`, 8 anchor links + `.numbers-sticky-sentinel`
  / IntersectionObserver compact state, z-index 46) folds into the 22px compact identity/stats row,
  marks the active section `aria-current="location"` (scrollspy) and syncs URLs: jump clicks
  `replace` `?tab=`, legacy `?tab=breakdown` canonicalizes away, `?tab=replay` maps to Timeline with
  `?beat=`/`?rng=` preserved, `?target=` persists, and the URL-sync guard must never overwrite a
  route transition. `OptimizePage.tsx` exports `OptimizeWorkspace` and `UpgradePage.tsx` exports
  `UpgradeWorkspace`, each lazy-loaded via `React.lazy`/`Suspense` and **always mounted inline** in
  their sections (never hidden tab panels; `.optimize-page`/`.upgrade-page` keep state across jumps).
  Legacy `/build/:id/optimize` redirects to `/build/:id/numbers?tab=optimize` and legacy
  `/build/:id/upgrade` redirects to `/build/:id/numbers?tab=upgrade`, preserving search/hash/state
  (`replace`, `UpgradeRedirect`); Numbers captures Compare/Upgrade handoff state and passes it once
  as `routeState`; workspace links use `/numbers?tab=optimize`; `isOptimizeWorkspaceRoute`
  suppresses the fixed job toast on Optimize (inline toast owns the slot). Empty builds render a
  static `.numbers-jump-static` rail + all 8 sections (inline Optimize + Upgrade mounted/visible)
  with **no sticky bar**; the Numbers footer has only Playbook. **Upgrade Target-first wizard
  (shipped in v4.11.0, `6e6c693`):** steps **Target → Review plan → Apply** with clickable step
  indicator + Back/Next; step 1 target picker/summary/legality/presets; step 2 locked target strip,
  Review plan header (selected · Simulated delta), **Next best upgrades** top-3 above Changes
  (real `computeUpgradeEvidence` score deltas with prerequisite closure; only
  non-destructive/non-downgrade positive gains ranked; unavailable stays `—`), Changes search +
  section filter + per-action cost/unpriced + Simulated gain chips, Projected impact +
  Before→After open (diff groups collapsed, expand inline), preset/cost/action bar; step 3
  category/cost summary, Apply/Save as new/Back, notices/Undo, reached panel/snapshot/next steps,
  destructive-confirm modal. Target persists in the URL (`?tab=upgrade&target=saved:<id>|shared:<id>`)
  and memory; invalid/self/pasted keys fall back safely and clear; pasted targets stay memory-only;
  all simulated gain labels stay `Simulated`. `--numbers-sticky-h` offsets in-panel sticky elements
  (Upgrade `.up-sticky`, desktop Optimize `.opt-config` +6px — the Optimize max-height/sticky rule is
  desktop-only ≥681px so the ≤680px stacked layout stays unconstrained; `.opt-mobile-switch` and
  Optimize scroll margins). Reduced motion removes transitions/animations; 390px keeps 8 jump links
  at 40px touch height with active-link auto-scroll and no overflow; never add a second rail/tablist.
  Workspace nav stays **four** tabs **Sheet · Numbers · Playbook · Acquisition**.
- **Acquisition checklist (phase-first, unreleased main `7009488`):** `/build/:id/acquisition` is
  phase-first (phase → category → title) with a **Next up** card for the first missing task;
  claim-less tasks sit in a dashed **Unknown sources** group (Unknown / 0 claims, counted in
  totals). Filters are search + state chips (All/Missing/Done/Unknown) + category/source selects;
  rows show an aggregate source badge (`claimsSourceLabel`) + SourcesBlock InfoTip and How to get
  & sources details. Per-phase **Mark done / Clear** bulk actions and per-item ticks/Reset use
  single-step **Undo** restoring the exact previous sanitized tick set; **Copy remaining** copies
  plaintext `buildName — Acquisition remaining (N/M left)` + phase blocks, and a **Playbook** link
  is offered. Every duplicate/copy surface with ticks asks **Reset progress / Keep progress /
  Cancel** (Workbench duplicate, Home saved duplicate rail/menu/context, shared Save a copy,
  Compare save copy, Upgrade Save as new, submission edit clone; zero-tick copies skip;
  `duplicateBuild(buildId, { resetAcquisitionProgress })`). Ticks remain `Build.acquisitionDone`
  (travel through share/backup/submission/cloud sync); legacy `hideDone` preference migrates to
  Missing; no Hide done toggle.
- **Simulator accuracy & documented limits (unreleased main `5811c57` + `506be02`):** fixed gem
  tier/trigger/socket scope, trigger counting/battle-start triggers, status duration/potency/
  lasts-forever, enemy Burning healing leak, zero/negative card tiers, replay status-tick healing
  and trace-less plans, optimizer/upgrade benchmark survival (no dummy 100%), swapped Enemy/Team
  HP labels, `enemyTtk`, and Compare→Numbers forwarding full resolved run options. Modeled pass 2:
  `actionChance` (triggered clause repeats/scales + scoped ally bag), `statusChance`/
  `statusChanceMult` (Agile dodge, Savage crit, Confused redirect, Frozen thaw, Snared break),
  expected-weighted `extraAttack`/`extraCast`/`extraActionChance` (best/worst procChance; extra
  casts consume charges), fallback parser guard against bogus extra chances, per-gem static rules
  (`GemRuntime.rules`; Casts on Extra Target IR; More Charges → `maxCharges`), per-side rule bags
  (allies/enemies/allCreatures), real charges (`spell.charges` + More Charges; `modifyCharges`
  gain/spend/refill/set/percent, `prevent_spend`, battle-start clauses, casts consume, grants/waves
  reset), Gate 300 proxy scenarios in `proxyTemplates` + `Proxy` label in command search/fallback
  ladder, and seeded cross-surface parity (Numbers/Compare/quick equal, deterministic, finite,
  breakdown sums). Benchmark/handoff semantics: Compare→Numbers forwards full resolved options;
  Optimize/Upgrade summaries use enemy benchmark survival. Residual approximations stay documented
  and never fabricated: no per-trigger-type gating for `actionChance`; 5 `statusChance` activation
  cases not modeled (Sleeping wake, Bomb extra detonation, Inverted extra activation, Invisible
  maintain, Arcane extra charge); non-routed static rules (`critDamage`, `minionEffectiveness`,
  `dodgeChance`, `resourceGain`, `actionLimit`, `immunity`, targeting flags) + SHARED/MAGNETIC/
  SINGULAR approximate; Languid Limbs cap; triggered casts outside `doCast` do not consume charges
  and undocumented recharge is not invented; 136 profile-only (21 story / 105 Nether / 10 False
  God) + 595 proxy scenarios remain explicitly labeled approximations and meta gaps are not
  fabricated; Gate ultimate action / 3 unmodeled traits / Instability / exact enemy level curve /
  Rodian caveats; gem rules apply to direct spell actions. Honesty labels stay exact
  (`Simulated`, `Modeled`, `Proxy`).
- **Shipped behavior that must stay verified (no regressions):** cross-slot trait drag &
  drop, Alt+Arrow swap, single-step Undo; InfoTip hover persistence, nested glossary and
  Codex deep links; native per-panel mobile scroll with no horizontal overflow; signature
  creatures max 1 across primary/fusion slots; real Spell Gem capacity + quick remove;
  submissions allowed with blockers/warnings (advisory, reviewer decides); Sheet categories
  + remembered category; Acquisition phase-first checklist (Next up/Unknown/bulk Undo/copy
  prompt); Welcome homepage routing + reduced-motion carousel + `/showcase/:slug` copy; Codex all
  5 class chips + collapsible rail; Builds/Shared master-detail rail + collapse memory; Compare
  inline setup + Details rail; no GitHub Releases links. The unreleased main batch on top of
  v4.11.0 is **not live** until explicitly released; live stays v4.11.0 (2026-12-30, frontend-only)
  using Worker `a802b02` +
  `48caed1` (version `c5fc760b-0b71-4cff-9bea-c04a261fa7c6`, deployed 2026-12-29 with
  `BACKUP_DB` D1 `iru-api-backups` and `migrations_backup/0001_cloud_backup.sql` applied
  remotely); v4.10.0, v4.9.0 and v4.8.0 ran on the same Worker; earlier frontend-only
  v4.5.0/v4.6.0/v4.7.0 ran on
  Worker `6a08371` (version `de6fa98b-6499-4e07-a668-10284f4ec0df`, deployed 2026-12-28).
  The v4.8+ frontend requires Worker ≥ a802b02 with `BACKUP_DB`; future releases with backend
  changes deploy/migrate the Worker before the frontend. Version stays 4.11.0 until an explicit
  bump is requested.
- Removed things stay removed (Team tab, Workbench Sources tab, bottom job strip, topbar Jobs
  button/popover, duplicate `.wb-saved` Workbench chip, standalone keyword browse lookup
  (header button/palette action/browse mode; contextual picker + macro Keywords stay), manual
  Protect storage button/toggle, old Numbers 7-tab strip/tablist, `/` as Builds landing, home view
  toggles, legacy `/guides` / `/releases` links, rating/reaction-via-GitHub flows, Home
  nav/route, Tutorial route/media/scripts, public Shared status segments/pending rows, build-JSON
  sharing/export, Export JSON menu items, Compare/detail drawers, bottom Open in Inspector box
  labels, party-roster header bar/footer, slot/group/box headers, Slot note box, inline box
  notes/actions/acquisition mirrors, roster-header Inspector button, topbar Ctrl K keycap,
  left-side shortcuts icon and old first-sign-in upload prompt).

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
- Do not run the network pipeline (`npm run data`) unless explicitly asked. Smoke/Playwright
  only when relevant to the change.
- Stage only owned files explicitly (`git add <paths>`), never `git add -A`, especially when
  other agents share the worktree.

## Test ladder (measured locally 2026-12-30, Windows)

| Step | Command | Measured |
| --- | --- | --- |
| Inner loop | `npx vitest run <changed test> --reporter=dot` | seconds |
| Related | `npm run test:related -- <changed src files>` | fast |
| Types | `npm run typecheck` | ~10–20s |
| Fast unit | `npm run test:fast` (excludes `optimizerStageCaps.test.ts`) | ~19s wall, 51 files / 856 tests |
| Slow stage caps | `npm run test:slow` (`src/lib/sim/optimizerStageCaps.test.ts`) | 4 tests |
| All unit | `npm run test:unit` (`vitest run --reporter=dot`) | ~20s wall, 52 files / 860 tests |
| Owner console | `npm run test:owner` (61 Node tests) | ~1s |
| Python fast | `npm run test:py:fast` (slow subprocess tests skip) | ~35s (178 tests, 12 skipped) |
| Python full | `npm run test:py` (sets `SIRALUM_SLOW=1`) | ~60s (178 tests) |
| Data validation | `npm run validate:data` | ~2s (6,609 records) |
| Version check | `npm run check:version` | instant |
| Release gate | `npm run test:gate` (unit + owner + full py + validate + version + build) | minutes |
| UI/browser | `npm run smoke` (Playwright preview suite, 30 sections; only when relevant) | ~8min (476 s on fresh production preview of unreleased main) |

Notes: `npm test` remains the full Vitest alias. Python slow tests in
`pipeline/test_build_shared_library.py` (`TestValidatorDirectShardEdits`) and
`pipeline/test_publish_submission.py` (`TestApproveFlow`, `TestBackendApiApprove`) run only
with `SIRALUM_SLOW=1`. `optimizerStageCaps.test.ts` is the designated `test:slow` module.
The Vitest suite is consolidated into behavior-focused domain suites (52 files / 860 tests; no per-module micro-test
files) with assertions auto-scaled from committed data; the small curated locked-invariant guard set lives
in `src/styles/uiGuards.test.ts` (native-title AST ban, 11px/12px typography floor/contrast, honesty labels,
brand/copy, mobile scroll). `scripts/smoke.mjs` (`npm run smoke`, `BASE_URL` for a local production preview,
optional `SMOKE_ONLY`) covers v4.5–v4.11 + unreleased main: Welcome homepage at `/` (hero curated/saved real slides,
Simulated metrics, dots/arrows, 6s auto-advance paused on hover then resumes, Your Atlas zero-saved + saved states,
`/showcase/:slug` copy, brand→`/`, Builds active only `/builds`, reduced-motion static) + fresh Builds landing
(pure Search icon, right order Saved chip → Shortcuts → Account → Settings, no Jobs, standardized TopbarIcon, no Home
nav, shared legacy redirects), approved-only Shared + live voting/Turnstile, master-detail rails, Codex chips/rail +
Fusion glossary/Fusion base stats formula, header-free 9-box Workbench + Inspector notes/actions + roster ContextMenu +
scoped hover cards + gem-property combobox + contextual picker Keywords filter (no standalone keyword browse),
Workbench motion pack, Spec & Perks box, 3-tab dock Inspector/Advisor/Checks (zero Sources), scoped SourcesBlock on
hover cards/picker peeks/previews/SourceChip InfoTip popovers + honest Unknown empty sources, blank-corner whole-box
click + dashed empty placeholders, lean-copy prose checks, Compare inline setup/rail, Playbook 3-format export, import
flows, Settings storage (numbered Storage Health flow, collapsed advanced details, 16-row table, usage meter, Free
space safely, Clear optimizer data, slim backup + old-backup filtering, honest Protected status + auto-persist boot +
limited interaction/save retries + no Protect toggle), Session-only Optimize results/slim IDB job metadata, Optimize +
Upgrade embedded inline in the one-page Numbers dashboard (8 sections, no tab strip/tablist, sticky jump rail +
sentinel + compact identity/scrollspy/URL sync, unified stage + turn chips/event strip, progressive disclosure previews,
legacy ?tab mapping + /optimize//upgrade redirects, target URL/back-forward persistence, empty-build static rail,
inline Optimize cancel UI with no Jobs popover, Upgrade Target → Review plan → Apply wizard with Next best above Changes
+ Simulated cost/gain chips, Projected impact + Before→After, step 3 Apply/Save as new/Back, Apply/Undo/reached flow,
invalid/self/pasted fallback), Acquisition phase-first checklist (Next up, Unknown group, state chips + category/source
selects, per-phase bulk + exact single-step Undo, Copy remaining, Cancel/Reset/Keep copy prompt), keyboard shortcuts
(overlay from `?` with shared source rows, palette from typing field, open-menu guard), IndexedDB API caches + receipt
snapshots, boot cleanup, IDB primary quota auto-free/retry + GlobalToast + pending kept + IDB-blocked localStorage
fallback, v4.7 storage (legacy→IndexedDB migration + legacy key removed, fresh boot, rolling snapshots
auto/dedupe/1h/prune-3, Delete builds + Restore modal/Before restore, reset/delete-everything, cleanup preservation,
export reminder Never/Overdue cleared via Export now, Browser storage estimate + honest Protected Yes/No/Unsupported +
automatic boot persistence explanation, corrupt legacy backup, 390px labels/overflow), v4.8 checks (journal instant
save/replay + trim, separate snapshot DB + boot recovery for deleted/corrupt builds DB, delete Undo + Before delete
snapshot, import preserves auth/cloudSync/ballots/corrupt-backup, Storage Health tiles/statuses, Save chip states +
390px, auto-persist granted boot with no reload call, deny retry cap 3, Safari install hint banner, auto-backup opt-in/
batched outbox/429+503 paused local-first, Account versions/trash restore with 409 conflict), Shell, mobile/tablet/PWA/
guards with external API mocked. The updated full smoke suite passed **30/30 sections** locally against a fresh production preview of unreleased main (`476 s`, zero console errors). Worker repo tests live locally at
`C:\Windows\Temp\opencode\iru-api` (**236 tests across 8 files** + typecheck; read-only unless explicitly scoped).
Never run `npm run data` for verification.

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
  `docs/SIMULATOR.md`, `docs/USAGE.md`, `docs/screenshots/README.md`, `docs/PLANNER_IMPORT.md` for their domains.
  Docs must reflect the live release accurately (v4.11.0 frontend-only as of 2026-12-30 + Worker
  `a802b02`/`48caed1` with `BACKUP_DB` as of 2026-12-29, unchanged in v4.9.0/v4.10.0/v4.11.0) and never claim an
  unreleased build is live; the unreleased main batch on top of v4.11.0 is documented explicitly as
  unreleased (no version bump yet); future releases require a matching Worker deploy/migration first
  when the backend changes; screenshots keep the v4.1 caveat.
- Cleanup: remove stale `.openchamber/screenshots` JPG captures, `test-results/`, `tmp-*`,
  scratch files and temporary logs before finishing; leave no generated artifacts untracked.
- Release gate checklist: `npm run check:version`; `npm run typecheck`;
  `npm run test:unit`; `npm run test:owner`; `npm run test:py`; `npm run validate:data`;
  `npm run build`; smoke checks against a fresh preview if UI/routes changed;
  CHANGELOG + docs updated; deploy only when the user asks (`npm run deploy`). No CI.
