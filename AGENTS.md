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
  the landing page; `CHANGELOG.md` is current v5.x history; `CHANGELOG-archive.md` is pre-v4.
- Separate repositories: Worker backend `iru-api` lives at
  `C:\Windows\Temp\opencode\iru-api`; the root-site portfolio repo is also separate. Do not
  edit, deploy or touch either unless the task explicitly targets it. No live API/D1 calls.

## LOCKED CONTINUITY RULES

Never change these willy-nilly, and never reintroduce removed features/patterns:

- **Tooltips:** `InfoTip` only — no native `title` tooltips on UI elements.
- **Context menus & shortcuts:** use the shared `ContextMenu` primitive (portal, `role=menu`,
  viewport-clamped, right-click, Shift+F10/ContextMenu key, arrows, submenu, Esc restores focus,
  mobile long-press ~500ms) on roster rows, trait tiles, picker rows, gear rows, box grid and saved
  builds; no browser context menu there. **v5.2.0 adds context menus across the app** (release in
  progress; v5.1.0 live): Workbench Inspector/BoxInspector rows (relic/card/guild), MacroBuilder,
  NetherstoneBuilder, PersonalityPicker; Codex rows/detail/DataExplorer/Shared build; Videos cards,
  watch, series cards/pages + Owner Video series; Welcome/home cards (recent, daily, recommended,
  community, more-like, Codex tiles); Numbers turn chips/events/lanes/Optimize results/ScoreAnatomy/
  CandidatePool; Upgrade actions/targets/next-best rows; Compare contenders/pickers/party/scenario
  tabs+matrix/NextUpgrades/SoloScorecard; Playbook TOC/steps/shopping/sources/party; Acquisition
  tasks/route cards/shopping/queue/route map/phases/where-to-find; Owner queue/pending edits/detail/
  revisions; MySubmissions; Submit receipts; Settings snapshots; Account versions/trash;
  SaveStatusPopover; Riddle rows/results/examples. Native browser menus are preserved on inputs/
  textareas/selects/NoteField/modals/share/iframe (never hijacked). Keyboard guards live in `src/lib/hotkeys.ts` and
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
  filled slots; one Undo step per applied pick. The relic picker's **`Use & next`** (v5.0.0
  release, 2027-01-01; live) is multi-add: it keeps the
  picker open, advances to the next free bearer slot,
  and records one Undo step per add (shortcut hint text + `pickerFlow` comment stay in sync).
  **Overlay visibility (v5.1.0):** `isVisibleOverlayElement` in `src/lib/hotkeys.ts` ignores
  hidden/closed overlays (a closed mobile `<details class="build-nav-mobile">` menu no longer counts
  as an open menu) using `checkVisibility({visibilityProperty:true})` + closed-details/computed-style
  fallbacks; the Save-status popover is a modal dialog (`aria-modal="true"`) integrated with the
  topbar hotkey guards (topmost Esc closes + restores focus to the chip), and the Personality matrix
  popover closes on Esc in the capture phase (works on mobile).
- **Notes:** all note fields use `NoteField` in Inspector/Submit surfaces — **Slot note** in the Inspector
  creature view; Artifact/Netherstone/Spell Gems/Relics/Cards/Guilds notes in
  BoxInspector/NetherstoneBuilder; Build notes in BoxInspector — never inline in the visual box grid.
  Writes `Build.itemNotes` (stable refs) + mirrors legacy `party[].notes`/`nether.note`; Submit pulls
  those same fields; no Slot Notes/Build Notes tabs or overlay-only notes.
- **Density/type:** density never increases; 11px is the UI floor, 12px is body text.
- **Assets:** real game assets only — no fake or generated art for in-game content.
- **Text honesty & public source cleanup (v5.2.0 rule; release in progress):** game text is
  verbatim; internal source/estimate labels stay exactly
  `Game`, `Wiki`, `Game+Wiki`, `Unknown`, `Simulated`, `Modeled`, `Proxy` (no "Verified"/"Official").
  **Public surfaces omit unknown/empty source claims** — hidden `Unknown` labels/badges/claims/
  sections in `SourceCard`/`SourceChip`/Codex/`DataExplorer` (no fake mapping; neutral "Not
  documented" only where needed) and `DataExplorer` drops the Unknown filter chip. Acquisition
  public wording is **"No source recorded" / "No source" / "no-source left"** (replacing Unknown;
  zero-count hidden; internal ids/data attributes unchanged). Never fabricate sources or labels.
- **Hosting:** zero-cost Cloudflare/static Pages; **no CI, GitHub Actions, Releases, tags or
  GitHub issues**. Every build/test/deploy runs locally.
- **Repos:** root-site repo untouched; Worker repo untouched unless explicitly scoped.
- **User todos:** never bulk-clear user-owned todos. Archive verbatim before consolidating.
- **Versions:** a version bump touches `package.json`, `package-lock.json` (top-level **and**
  `packages[""].version`), `APP_VERSION` in `src/lib/backup.ts` and `public/data/meta.json`
  (`version` only). Run `npm run check:version`. Backup schema stays `BACKUP_VERSION = 1`.
  Never bump a version or deploy unless asked.
- **Welcome home, Builds landing, shell & removed Tutorial (v5.2.0 rule; release in progress —
  v5.1.0 remains live until release):** `/` is the **Welcome homepage** (app-native tokens + real
  shell topbar; reduced-motion safe, real game assets only — no fake/generated game art). Section
  order stays **Hero** → **FilmBand** (sprite film band, unchanged) → **Your Atlas** (`#your-atlas`)
  → **Recommended** (`#recommended`) → **More like yours** (`#more-like`) → **Community builds**
  (`#community`) → **Videos** (`#videos`) → **Codex** (`#codex`). **Homepage uses real approved
  Shared builds only** — curated showcase builds, Simulated showcase metrics and curated fallback
  are removed from the homepage. **Hero** is a real-build portal: up to 5 newest approved Shared
  builds as slides with derived real sprites/FX (aurora/embers/motes, cinema-sweep swap, **no hero
  text labels or source chip**), 6.6s auto-advance only when >1 slide, pausing on hover/keyboard
  `:focus-visible`/hidden tab, reduced motion static with working controls, icon-only dots/arrows
  only when >1 slide, CTA **Open build** → `/shared/:slug`. **0 approved builds:** honest brand
  portal with real assets, no fake build or metrics, CTAs **Submit a build** → `/builds?tab=shared`
  and **New build** → `/builds?new=1`; Daily/Recommended/More-like hidden. **1 approved:** single
  static hero/card (no dots/arrows/autoplay). **Multiple:** hero up to 5, Recommended up to 6,
  Community up to 4 + Share yours tile; Daily featured is a deterministic local-date pick among
  approved builds; More like yours matches saved builds against approved only
  (spec>class>theme incl. tags/description/buildName; hidden at 0 saves or 0 matches); Community
  builds is approved-only with honest loading/error/empty states + dashed **"Share yours / Submit a
  build →"** tile `[data-community-share]` → `#/builds?tab=shared` (no curated fallback). All
  approved home cards link `#/shared/:slug`; homepage cards have ContextMenus. **Your Atlas**
  remains compact: Continue/Start card (relic FX; New build + Import), Daily featured (approved
  pick), Explorer 5/5 classes + real counts 1,362 creatures / 43 specs / 1,003 scenarios + Next
  unlock, quick links New build → `/builds?new=1`, Import → `/builds?import=1`, Codex, Shared →
  `/builds?tab=shared`; Recent builds shown when saved (inline "Recent builds · none yet" at zero);
  **no Atlas totals panel**. **Recommended** compact rail (sprite/name/class · spec; whole card
  links `#/shared/:slug`; no taglines/sim metrics/Open build text; "All builds →"). Quiet plain
  headings **Your Atlas / Recommended / Community builds / Videos / Codex** — no `/` kickers, no
  editorial subtitles, and no "in motion"/"constellation"/"Explore"/"Open realms"/"Explore specs"
  copy. **Videos** section (heading "Videos" + "All videos →", no curator foot line; see the
  Community videos rule below). **Codex gallery** keeps plain "Codex" + "Open Codex →" and the
  **colorful look restored**: panels `[data-codex-panel]` in the same order/counts/real
  `#/codex?entry=…` links — Classes (5 tiles, no per-card Explore), Specializations (`All 43`),
  Spells + Relics side-by-side, Creatures, Realms, Statuses — with class-gradient tiles, class bars
  and large glowing sprites, 46px radial FX orbs / 40px canvases, creature sprite wells + Class ·
  Family, emblem wells and tinted panel accents; editorial copy stays banned; 390px/11px/real-assets
  rules hold. `/showcase/:slug` + `curatedShowcase` remain **for legacy direct links only** (read-
  only build sheet with **Copy to my builds**); `/builds?new=1` one-shot handler creates one blank
  build and replace-navigates to the Workbench (reload/back never duplicate); zero-saved state uses
  the welcome card; no build-JSON export. `/builds` remains the Builds landing and Builds nav is
  active only there; `/shared` redirects to `/builds?tab=shared`; `/tutorial` and legacy `/guides/*`
  redirect to `/builds`; lazy `#/videos` hub, `#/videos/watch/:videoId` watch page and (v5.2.0)
  `#/videos/series/:playlistId` series page; unknown routes redirect to `/`; no Home nav link;
  legacy `/?tab=…`, `/?shared=`, `/?import=1` redirects kept. Topbar/nav/footer are unchanged by
  Community videos (no Videos nav item; reached from the homepage + hash routes). Topbar is 36px
  icon-only with InfoTips/aria labels: left brand → `/` (`aria-label="Siralim Atlas — Home"`) →
  Builds → Codex → Search (pure icon, no Ctrl K keycap; aria/InfoTip keep the shortcut) → Riddle
  (`Alt+R`); right **Saved chip → Shortcuts (`?`) → Account → Settings** (no Jobs; one topbar Saved
  chip, no duplicate `.wb-saved`; the Saved chip is the approved exception — icon-only at all
  widths, 28px desktop / 40px mobile, **6px state-colored corner dot**, Saved/Saving spin/Journal 1/
  Not saved state colors, **no visible label**, status text in aria-label `… Open save status
  details.` + InfoTip; click opens the save-status dialog popover — see the Storage Health/Save chip
  rule below, no longer navigation to Settings; `TopbarIcon` standardized lucide 16px/18px stroke
  1.75, 28/40px hit boxes); no snapshot pill or word labels. Mobile bottom nav is icon-only
  Builds/Codex; footer is **GitHub + Owner only** (no Changelog/Wiki, tagline, disclaimer or
  snapshot line). **Tutorial stays removed** (no route/page/links/media/scripts/tests; `/tutorial`
  redirects to `/builds`). This rulebook and docs must not mention tutorial verification or media
  as current.
- **Community videos (v5.0.0 release, 2027-01-01; v5.1.0 homepage/hub refinements; v5.2.0 adds
  series/playlists + rotating Featured — release in progress, v5.1.0 remains live):**
  **YouTube only, Siralim Ultimate only, any Siralim community creator, owner-curated only** (no
  public posting form). Five categories in order **Guides, Builds & Combos, Runs & Boss Fights, News &
  Trailers, Community**. **v5.2.0 Featured rotation:** `featuredVideo(videos, now=Date.now())` is
  deterministic daily — pool sorted by id asc, FNV-1a over UTC `YYYY-MM-DD`; stable all day and
  rotates daily; **videos only** (series are not eligible); Official stays in the pool with its
  badge; `Featured` chip `[data-video-featured-chip]` only on the featured card; watch page
  unchanged; live-empty → `null`. Both homepage and hub use it (replaces "newest added"). **Series/
  playlists (v5.2.0):** `CommunityVideoSeries` model/parsers + feed `{videos, series, source}`
  (live success used as-is; live-empty stays empty; fallback only on error/invalid; old Worker
  missing `series` → `[]`); `SeriesCard` shows real thumbnail + `Playlist` / `N videos` / category
  chips; hub has a **Series** shelf directly **after Featured and above the category shelves**
  (hidden when empty; video counts/chips exclude series); lazy route
  `#/videos/series/:playlistId` is click-to-play
  (`youtube-nocookie.com/embed/videoseries?list=<id>&autoplay=1&rel=0` only after click), **Open on
  YouTube**, related same-category videos, loading/error/not-found states. Homepage **Videos**
  section (heading "Videos" + "All videos →", no curator foot line, between Community builds and
  Codex gallery) has **Featured**, then **Series** shelf directly under Featured and above the
  category shelves, then all **5 category shelves** in canonical order with **no descriptions**;
  featured excluded from its category shelf; empty shelf shows muted "No videos in this category
  yet."; compact cards; hidden/deferred fetch; honest empty state; explicit `Curated fallback`
  badge/note only when using the static fallback. `#/videos` hub: heading/rotating Featured, no
  category descriptions, featured excluded from shelves, Series shelf after Featured, counted
  All/category chips (`?category=` links, counts exclude series), SeriesCard shelf, fallback/
  loading/error/empty states, inline play. `#/videos/watch/:videoId` watch page: inline
  click-to-play player, title, category badge, creator link, recorded date/duration, description,
  class/spec tags, Open on YouTube, signed-in **Flag** form (reasons outdated/wrong-metadata/
  broken-link/other + optional note; signed-out disabled + InfoTip), related same-category. Lazy
  routes; unknown routes still redirect to `/`; **no topbar/nav/footer changes** (homepage + hash
  routes only). Cards use real YouTube thumbnails (`https://i.ytimg.com/vi/<id>/hqdefault.jpg`)
  with an `onError` obsidian play placeholder, duration + category chip, title link to the watch
  page (no description, no "Watch page →" link), creator + recorded date, and click-to-play
  swapping to `https://www.youtube-nocookie.com/embed/<id>?autoplay=1&rel=0` **only after click**
  (no iframe/autoplay on load, no native titles). The official Thylacine Studios trailer is badged
  **Official** on cards/watch. **Live-empty semantics:** `fetchLiveVideos` returns `[]` for a
  successful empty list (null only on error/invalid) and `fetchVideosWithFallback` returns
  `{videos: [], series: [], source: 'live'}` for live-empty (never resurrects the static fallback);
  fallback only on error/null; live `/v1/videos` no-store picks up newly added owner videos on
  reload. In-app Owner console `#/owner` **Videos** tab has the video list with flags (create via
  YouTube URL with server oEmbed autofill, edit, delete confirm, resolve flags; API accepts
  `youtubeUrl`/`url`/`youtubeId`; PATCH null/[] clears fields) and a **Video series** section
  (list/add/edit/delete, playlist URL autofill hints, validation). Context menus on video/series
  cards, watch page and series page. Static fallback `public/data/videos.json` (version 1) keeps the
  **18 approved real Siralim Ultimate videos** (12 recommended + 6 alternates verified 2027-01-01;
  Guides 3, Builds & Combos 4, Runs & Boss Fights 4, News & Trailers 3, Community 4; 17 community
  channels + 1 official Thylacine Studios trailer; Sisyphus Reborn appears twice — Runs + News) and
  gains top-level `series` with the Sisyphus Reborn playlist row (`PL08liXPDp6Hmrt5gCIc0C16uXVkdVf8NJ`,
  title "Siralim Ultimate (from Realm Depth 415 onwards)", category runs, videoCount 663,
  thumbnailVideoId `zp7FOENlm0g`) — **not indexed record data** (counts stay 6,609 records / 1,003
  scenarios). **Worker (v5.2.0 changes uncommitted until release):** existing live Worker is
  `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4` (previous v5.0.0 Worker `3b951e37` /
  `064fe230-75bb-4d4a-83d5-fc4fbad87266`) with `ATLAS_DB` migrations `0004_videos.sql` (`videos`
  id = 11-char YouTube ID PK, title, creator, creator_url, description, category CHECK
  guides/builds/runs/news/community, duration_seconds, recorded_on, tags JSON, created_at, updated_at;
  `video_flags` UNIQUE(video_id, account_id)) + `0005_seed_videos.sql` (idempotent INSERT OR IGNORE
  of the 18), public `GET /v1/videos` (KV-cached, invalidated on admin writes; sorted `recorded_on
  DESC` nulls last, `created_at DESC`; camelCase fields + additive generatedAt/cached/stale/
  ttlSeconds), `POST /v1/videos/:id/flag` (signed-in bearer, reasons outdated/wrong-metadata/
  broken-link/other, optional note, one flag/account/video upsert, rate limits 10/10 min + 40/day per
  account and 60/10 min + 200/day per IP, 404 missing, no public flag counts), admin (`ADMIN_TOKEN`
  Bearer/`X-Admin-Token`, no-store) `GET/POST /v1/admin/videos`, `PATCH/DELETE
  /v1/admin/videos/:id`, `DELETE /v1/admin/video-flags/:flagId`; limits title 200, creator 100,
  description 2000, tags ≤12×32, note ≤500, duration 0–86400, recordedOn strict YYYY-MM-DD.
  **v5.2.0 Worker additions (release order: apply D1 migrations `0006_video_series.sql` +
  `0007_seed_video_series.sql` → deploy Worker → deploy frontend):** `0006_video_series.sql`
  (`video_series` table) + `0007_seed_video_series.sql` (INSERT OR IGNORE Sisyphus Reborn playlist
  `PL08liXPDp6Hmrt5gCIc0C16uXVkdVf8NJ`, title "Siralim Ultimate (from Realm Depth 415 onwards)",
  creator "Sisyphus Reborn", creatorUrl `https://www.youtube.com/@aiqtidar`, category runs,
  videoCount 663, thumbnailVideoId `zp7FOENlm0g`); public `GET /v1/videos` additively returns
  `series` array (same KV envelope bumped v1→v2; old cache backfilled / as `[]` tolerant), sorted
  `created_at DESC, id DESC`; admin `GET/POST /v1/admin/video-series` and
  `PATCH/DELETE /v1/admin/video-series/:id` (ADMIN_TOKEN; playlist ID parsing from
  `playlist?v`/`watch?list`/`embed`/`videoseries`/`youtu.be`/bare; oEmbed playlist autofill when
  title/creator missing; validation title 200, creator 100, creatorUrl ≤500 http(s), description
  ≤2000, category 5 enum, videoCount int 0..100000 nullable, thumbnailVideoId 11-char nullable;
  PATCH null/'' clears optional; DELETE returns `{ok:true}`; invalidates videos cache). Worker local
  tests **290/290 across 10 files** + typecheck (v5.2.0 uncommitted). Remote D1 migrations applied
  currently: `ATLAS_DB` `0004_videos.sql` + `0005_seed_videos.sql` (`videos` 18 rows) and `BACKUP_DB`
  `0002_backup_dedupe.sql`; `0006`/`0007` stay **pending until v5.2.0 release** (TODO(release):
  applied + Worker commit/version + live `/v1/videos` series). Live Worker stays `437f324` / version
  `36027a1d-f3aa-4445-913f-d7eba568efa4` until release (bindings `IRU_KV`/`ATLAS_DB`/`BACKUP_DB`
  intact, cron preserved, `/health` 200 `turnstileRequired:true`, `/v1/videos` 200 with 18 videos
  newest-first, admin/flag 401 without credentials). **Current live frontend is v5.1.0** (2027-01-01
  two-repo release: Worker redeployed first as `437f324` with content-filter numeric hardening + 8s
  Turnstile siteverify timeout, no D1 migration; then frontend `gh-pages`
  `ef4bbf746f00f4462cf3d64e825bc3190f1a9327` / bundle `assets/index-DK0ldGbw.js`, main release commit
  `442a5c1`, live `meta.json` 5.1.0 confirmed, read-only live smoke 30/30 in 556.6 s with zero
  console/script errors); v5.2.0 is **not live yet** — TODO(release): v5.2.0 gh-pages commit/bundle,
  live smoke result/time, final live v5.2.0 status. Previous live frontend v5.0.0 (`gh-pages`
  `0251fd1dc3e8be24da3c09aba8f64582f21d219a`, main release commit `ff67c9d` + verification `caddfd7`,
  bundle `assets/index-Xr2p2_kN.js`, live `meta.json` 5.0.0; local smoke 30/30 in 534.1 s, live smoke
  30/30 in 552.0 s) stays history. `BACKUP_DB` stays cloud-backup-only.
- **Submit/Turnstile (v5.1.0 locked behavior):** Turnstile tokens are single-use; the token is
  cleared and `turnstileReset` bumped after **every** submit attempt outcome (any `!res.ok` —
  content/duplicate/validation/rate-limit/Turnstile — thrown network catch, and success; supersedes
  path too) because the Worker checks Turnstile before duplicate/content-filter and those
  rejections consume the token. `turnstileTokenRef`/`turnstileResetRef` are synced wrappers so
  `handleSubmit` reads the latest token and refuses to send an empty token when a site key is
  active. Primary Submit is disabled while a required fresh Turnstile token is pending
  (`siteKey && !isRevisionMode`; never disabled without a site key or in revision mode) with a lean
  inline "Preparing verification…" status (suppressed when `TurnstileBox` reports
  expired/error/unavailable). Error-banner **Retry** uses `planSubmitRetry`: clears the error and
  resets Turnstile when the token is missing (never resubmits a stale/empty token) and submits only
  when a fresh token exists. Revision mode ignores Turnstile tokens (Worker revisions don't require
  Turnstile) and has no dead token-reset code. `TurnstileBox` has optional `onStatusChange` and its
  unavailable copy points to Retry. `content_rejected`/`content_policy` copy says "Submission was not
  accepted because it did not pass content checks — review your title, credit, summary, strategy,
  tags and build/slot notes, then retry. Nothing was saved."; the Worker never echoes the matched
  term/field. The loop root cause was client-side token reuse (Worker secret/config were verified
  fine). Worker content filter folds leet digits→letters only for tokens containing at least one
  letter (`455`/`8008`/`7175` are not lexicon words; `a55`/`t357`/`m0ckb4dword` still detected) and
  phone/contact detection requires real phone shapes with ≥10 digits (`100-200-300`/`500-1000-2000`
  are not contacts; thresholds unchanged: 2 phones → held, 3 phones or ≥2 contact types → reject
  `contact_spam`); Turnstile siteverify fetch has an 8s `AbortController` timeout → `network_error`
  → `turnstile_failed`.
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
  **`.topbar-save-chip`** (`[data-save-chip]`) as the approved exception to the icon-only rule: it
  is NOT `.topbar-tool`; it is **icon-only at every width** (28px desktop, 40px / 18px icon mobile)
  with a **6px state-colored corner dot** and **no visible label**; state colors Saved / Saving
  (spinning icon) / Journal 1 / Not saved stay, status text lives in `aria-label` +
  InfoTip, innerText stays empty. **Save chip popover (v5.1.0, explicit locked-rule change):**
  clicking the chip no longer navigates to Settings; it opens an anchored dialog
  `[data-save-status-popover="true"]` (`role="dialog"`, `aria-modal="true"`,
  `aria-label="Save status"`, portal + `useTipPosition`; chip gets `aria-haspopup="dialog"`,
  `aria-expanded`, `aria-controls`; focus moves into the dialog after positioning; Tab trapped;
  topmost Esc closes + restores focus to the chip; outside pointerdown and route change close;
  `aria-modal` integrates topbar hotkey guards). Chip aria-label tail is
  `Open save status details.` (e.g. `Save status: Saved. Open save status details.`); the hover
  tooltip wrapper is removed. Popover shows the state row (label + detail), rows
  `[data-save-status-row]` — Last local commit, Pending journal ops, Local builds (+ snapshots),
  Export reminder (Never — export a backup / Overdue / date), Cloud backup line (honest status) —
  and footer link `[data-save-status-open-storage="true"]` **Open Storage Health →** which navigates
  to Settings Storage & backup and closes. Left 2 tools (Search, Riddle) and right 3 tools in order
  **Shortcuts → Account → Settings** (right order overall: single Saved chip → Shortcuts → Account
  → Settings; no Jobs; no duplicate `.wb-saved`) stay unchanged; 11px floor and no mobile overflow.
  **Auto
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
  current live frontend v5.1.0 (`gh-pages` `ef4bbf746f00f4462cf3d64e825bc3190f1a9327`, main release
  commit `442a5c1`, bundle `assets/index-DK0ldGbw.js`, released 2027-01-01; previous live v5.0.0
  `gh-pages` `0251fd1dc3e8be24da3c09aba8f64582f21d219a`, bundle `assets/index-Xr2p2_kN.js`; previous
  v4.13.0 was `d656aaa` / `assets/index-Dv8QAEc2.js`) + Worker `437f324`
  (version `36027a1d-f3aa-4445-913f-d7eba568efa4`, deployed 2027-01-01; previous v5.0.0 Worker
  `3b951e37` / version `064fe230-75bb-4d4a-83d5-fc4fbad87266`; `a802b02`/`48caed1`,
  version `c5fc760b-0b71-4cff-9bea-c04a261fa7c6`, was the Worker for frontend-only v4.9.0–v4.13.0).
  **v5.1.0 release (2027-01-01; live — two-repo release: Worker first, then frontend):** Worker
  redeployed first 2027-01-01 as `437f324` / version
  `36027a1d-f3aa-4445-913f-d7eba568efa4` (content-filter numeric hardening + 8s Turnstile siteverify
  timeout; 273/273 local tests across 9 files + typecheck; no D1 migration applied/needed; bindings
  `IRU_KV`/`ATLAS_DB`/`BACKUP_DB` intact, cron preserved); frontend published to `gh-pages`
  `ef4bbf746f00f4462cf3d64e825bc3190f1a9327` (main release commit `442a5c1`, bundle
  `assets/index-DK0ldGbw.js`), live `meta.json` 5.1.0 confirmed, read-only live smoke 30/30 in
  556.6 s with zero console/script errors. Limits: 150 active builds, 4 MiB active, 16 MiB account total (8 MiB history, 4 MiB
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
- **Cloud backup cadence + Worker dedupe (v5.0.0 release, 2027-01-01; live: Worker `437f324` /
  version `36027a1d-f3aa-4445-913f-d7eba568efa4` (previous v5.0.0 Worker `3b951e37` / version
  `064fe230-75bb-4d4a-83d5-fc4fbad87266`), frontend 5.0.0 `gh-pages` `0251fd1` / bundle
  `assets/index-Xr2p2_kN.js`, main release commit `ff67c9d`):** free-tier limits are unchanged (150 active builds, 4 MiB
  active, 16 MiB total incl. 8 MiB history + 4 MiB trash, 256 KiB build, 32 KiB meta, 5 versions/build
  15-min coalesce, 500 tombstones, 10 mutations/sync, 200 credits/day/account, 2,000 sync calls/day/
  account, 60,000 global credits/day, soft pause 250 MiB, hard 300 MiB). Frontend auto-push is
  trailing **5 min idle / 30 min max wait** (local saves stay instant via journal/IDB), persists
  dirty-since/last-edit/last-pull, skips unchanged builds via the server meta hash (`unchanged: true`,
  no version bump), and background mount/visibility/online/pause-expiry triggers are **pull-only**
  (≥5 min pull interval); manual Sync now/enable/restore flush immediately; batched outbox
  replay/backoff and Web Lock + BroadcastChannel cross-tab refresh stay; Account copy states 5 min/
  30 min honestly (no "Saved on this device"/"this device" wording). Worker: `BACKUP_DB`
  `migrations_backup/0002_backup_dedupe.sql` adds nullable `backup_builds.content_hash` (no backfill/
  index), canonical SHA-256 of `[title, build, meta]`; unchanged put = 0 credits / 0 mutation writes;
  coalesced update = **2 credits** (was 8); failed non-writes free; combined account sync-call+credits
  UPDATE; global full-weight charge; legacy `/v1/me/builds*` no-op/coalesce/conflict refunds;
  additive response fields; old v4.13 clients compatible. `0002_backup_dedupe.sql` is applied to
  `BACKUP_DB` remotely and the v5 Worker (`437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4`;
  previously the v5.0.0 Worker `3b951e37` / version `064fe230-75bb-4d4a-83d5-fc4fbad87266`) is live;
  the v5.0.0 frontend deployed after it on 2027-01-01 (v5.1.0 Worker redeploy applied no D1
  migration); `BACKUP_DB` stays cloud-backup-only.
- **Data safety & automatic cloud sync (v5.2.0 rule; release in progress — v5.1.0 live):**
  "1 change pending" means pending **cloud backup** — local builds are already saved instantly via
  journal + IndexedDB. Auto-push backoff retries are no longer cancelled by retryable pull/sync
  errors (cancelled only by pause/quota/auth); `lastPullAt` advances only on success; online clears
  retryable errors; boot anchors missing `dirtySince`/`lastEditAt` from the newest pending build's
  `updatedAt` (clamped) so reload pushes immediately when due; sync-applied remote changes no
  longer reset dirty anchors. Failed-hash changed builds are excluded from pending and surfaced as
  **"not backed up"** (no repeated sync calls). An **empty-library auto-delete guard** skips mass
  deletes when the local list is empty (reported honestly; deleting the very last local build never
  auto-deletes the cloud copy). `saveCloudSyncState` failure surfaces as a warning; pending copy is
  **"Backs up automatically in N min/now"** (never "use Sync now"). Storage Health matches
  Account/Save popover (pending/retrying/not backed up/guarded counts); multi-tab re-reads fresh
  local builds inside the lock; context menus on Settings snapshots, Account versions/trash and
  SaveStatusPopover. Limits, cadence and Worker endpoints below are unchanged.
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
  (dashed full-bleed) or `No perks ranked` muted chip with meters hidden — except the
  **Anointments** meter shows when anointed > 0 even with 0 ranked perks (v5.1.0); stays a
  read-only whole-box button (click/Enter opens Inspector, ContextMenu Open in Inspector only, no
  headers or inline actions). **Zero-value fractions hidden across Sheet (v5.1.0):** SpecBox
  (`0/N perks ranked`, `0/cap` anointments, `0/1` ascension when zero), NetherBox zero traits/spells
  counts + `0 / 8` extra row, GemsBox `SLOTS 0 / N` pips row when empty, BoxInspector Guilds
  `0 / N targeted`, Cards `0 sets targeted`, Relics `0 planned · 0 Piety` / `0/N unlocked`; the
  editor header hides `Anointments 0/5`. Never show zero-value fraction counters.
  **Anointments editor + guided Spec & Perks stack + Relic package (v5.0.0 Anointments/Relics live;
  v5.1.0 guided stack live):** the Inspector Spec & Perks
  editor keeps the v5.0.0 Anointments controls (violet `x/cap` pips + removable chips showing perk +
  owning spec; **`+ Add anointment`** searchable multi-add combobox over ALL eligible cross-spec
  perks, not just the active spec, excluding ineligible/duplicates and disabled at cap; old per-row
  `+ Anoint` removed; unsaved-edits Back guard offers **Save & close / Discard & close / Cancel**;
  in-memory session draft recovery). **Guided stack (v5.1.0):** no-spec state is a focused 2-column
  spec chooser (43 `[data-spec-id]` rows search/filter + detail; description collapsible
  `<details>`), so perks/anointments are not flooded; a chosen spec shows a compact chosen-spec
  header (seal/name/points/tags + Codex link + collapsed description); **Perks** is promoted top
  when 0 ranks; once ranked perks exist Perks collapses to a one-line summary (`pts · n/m ranked`,
  Edit toggle `[data-setup-perks-toggle]`) and **Anointments** is promoted above it; each section
  header has an `aria-expanded` toggle; **Change spec** `[data-setup-change-spec]` is pinned at the
  bottom and reopens the chooser preserving selection; manual expand/collapse is respected. **Live
  draft preview:** `SetupWorkspace` publishes `draftToBuild(build, draft)` via `onDraftChange` →
  `WorkbenchPage` holds `setupPreview` → passed as `specPreview` only to `TeamWorkspace`/`SpecBox`;
  the Sheet Spec box updates live while editing (adding 5 anointments shows `5/5 cap` before Save),
  is never persisted to the build/IDB/journal, and clears on Save/Save & close/Discard/Skip/close/
  build switch so discard reverts. **Relics:** Add Relic smart default-bearer banner
  (active free slot → first free slot, else Unattuned) + rank-10/plan-rank Piety cost preview; picker
  `statBonus` + availability facets, name/stat/rank-100-cost sorts, claims search, `Use & next`
  multi-add (one Undo per add); preview band/peek shows all 10 rank effects (scrollable); relic card
  Bearer select annotates/disables slots already holding a relic, flags legacy conflicts with
  InfoTip, offers **Attune to active slot**; zero-value Relics fractions hidden on Sheet (see
  zero-value fractions rule).
  **Roster Option D — name-first rail cell (v5.1.0 release, 2027-01-01; live; replaces v5.0.0
  Option C):** single primary-class color rail (2px; the
  fusion two-tone split is removed; brass active-slot selection rail unchanged); **no slot numbers
  `01–06`** on rows (slot identity stays in aria-label / Inspector / hover / context menu); class
  icon inline **before** the larger name (no class word text duplication); meta line = family/race +
  `RD n` + compact personality `+/−` stat icon pair (InfoTip name + +40%/−20% growth text; no gold
  name chip/truncation) + slot-note InfoTip; gear icons moved off the sprite into a **2×2 micro-rail
  at the right edge of the creature cell** (relic bearer real icon, artifact planned hammer, nether
  blueprint on/off, spell gem count; only when set; existing labels kept); the sprite stays clean
  except the fusion mini-sprite; the 3×6 INNATE/FUSED/ARTIFACT trait tiles are unchanged (same
  markup/classes/sizes); 58px desktop rows; drag grip + `Alt+Arrow` reorder unchanged and touch
  reorder buttons sit at the trailing end of row 1 on coarse/narrow; badge/note tooltips are
  **InfoTips only as sibling buttons** over the full-cell inspect overlay (never an InfoTip trigger
  nested inside another button); no native titles; `.wb-row-idx`/old badge/marker classes removed;
  scoped hover cards/peek unchanged. **Personality 5×5 stat-pair matrix (v5.1.0):** the native
  Inspector `<select>` is replaced by a compact trigger (name + `+/−` stat icons) opening an
  anchored popover: 5×5 matrix of Health, Attack, Intelligence, Defense, Speed — 20 personality
  cells (boost stat row × penalty stat col), 5 disabled neutral diagonal cells, hover/focus preview
  line, **Unset**, and a **Codex glossary link**; Esc closes + restores focus (capture-phase; works
  on mobile), outside click closes; roster rows show the compact two-stat `+/−` icon pair with
  InfoTip (name + percentages); data unchanged (`rules.personalities` 20 entries + neutral
  baseline). **Advisor triage feed (v5.1.0):** replaces wall-of-text cards — compact header stat
  chips (Fix/Improve/Verify counts with severity colors), context chips, one compact filter row;
  **Top priorities** — top 3 cards (`[data-advisor-top="true"]`) with title, short one-line summary
  (word-boundary capped ~72 chars; full WHY/coverage/evidence behind Expand details
  `[data-advisor-details-toggle]` / `.adv-details-panel`), metric bars, primary action + dismiss;
  **More findings** — repeated Verify items grouped by advice template (`[data-advisor-group="true"]`,
  count e.g. `Inert pick: spell ×105`, expandable `.adv-group-panel` listing items), remaining
  individual items as compact rows (`[data-advisor-row="true"]`) with expand-on-demand details; all
  items/actions/dismiss/evidence stay reachable; kept `.adv-filters`, `.adv-card`, `.adv-empty`,
  `.adv-notice`, `.adv-dismiss`, `data-advice-*` attributes; removed
  `.adv-stats/.adv-stat/.adv-priority*/.adv-foot/.adv-why`; pure helpers in
  `src/lib/advisor/triage.ts`. Notes are edited only in Inspector (see Notes
  rule). Slot/
  gear actions live in the roster row ContextMenu (Copy/Paste gear keep `Alt+C`/`Alt+V`; box
  ContextMenu keeps box quick actions); the collapsed/narrow Inspector reopen control is the
  header's icon-only `Open inspector` button. Fancy hover cards are scoped (`peekModel.ts`):
  left creature block = full slot summary; Innate tile = primary creature card; Fused tile =
  fusion partner stats + fused trait only; Artifact tile = artifact + artifact trait only;
  pickers show scoped row peeks. Acquisition sources live on all entity tooltips via the shared
  `SourcesBlock` (`src/components/SourceCard.tsx`: aggregate source chip + count + grouped
  role/title/subtitle/all claim fields, compact scrollable; documented `Game`/`Wiki`/`Game+Wiki`
  only publicly) rendered in
  `.wb-peek-sources` (full = all slot entries; innate = creature + trait-innate; fused = fusion +
  trait-fused; artifact = stat-*/trick-*/artifact-trait/artifact-spell only; Nether sources only
  while enabled; no cross-scope leakage), picker hover peeks + pinned preview bands +
  `PreviewTrait` dialogs (`PickerItem.claims` on all builders), and `SourceChip` InfoTip dialog
  popovers (`.wb-source-tip-pop`; `.source-block-group` when grouped) in Inspector trait rows,
  slot gear-line chip and Gem/Artifact/Nether editors. `claimsSourceLabel` lives in
  `src/lib/sourceLabels.ts` (re-exported from `workbench/sources.ts`); **v5.2.0 public cleanup:**
  `Unknown` labels/badges/claims/sections are hidden on public `SourceCard`/`SourceChip`/Codex/
  `DataExplorer` (no fake mapping; neutral "Not documented" only where needed); empty claims render
  no public unknown block. Acquisition public wording is “No source recorded” / “No source” /
  “no-source left” (replacing Unknown; zero-count hidden; internal ids/data attributes unchanged).
  Internal honesty vocabulary (`Game`, `Wiki`, `Game+Wiki`, `Unknown`, `Simulated`, `Modeled`,
  `Proxy`) stays intact. Spell Gem properties use the inline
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
  issue changes (incl. picker remount cue), and the 2px primary-class color rail from `--class-*`
  tokens (200ms color blend, no row-height change; v5.1.0 Option D removed the fusion two-tone
  split, leaving one primary-class rail while the brass selection glider stays). Rapid changes
  restart cleanly and timers/frames clean up on unmount. `prefers-reduced-motion: reduce` skips
  hooks/timers in JS and forces end states instantly in CSS. Single-step Undo, `Alt+Arrow` swap
  and drag/drop stay unchanged.
- **Numbers Observatory Rail & replay cleanup (v5.2.0 rule; release in progress — v5.1.0 live):**
  Numbers is **one continuous page with NO section navigation**: no jump rail, scrollspy, tab
  strip/tablist/`aria-selected`/`SegmentedTabs`, no presets and **no native `<select>` on the
  page** (shared dialogs `CandidatePoolModal` / `ScenarioPickerModal` keep their own internal
  tablist/select only while opened). Eight sections in flow order: **Overview → Timeline →
  Breakdown → Advisor → Coverage → Log → Optimize → Upgrade** (`[data-numbers-section]`; ids
  `numbers-overview`, `numbers-panel-replay`, `numbers-panel-breakdown`,
  `numbers-panel-advisor`, `numbers-panel-coverage`, `numbers-panel-log`, `numbers-panel-optimize`,
  `numbers-panel-upgrade`). Layout is a main column (`.numbers-obs-main`) + sticky right
  **Observatory rail** (`.numbers-obs-rail[data-numbers-rail]`, 300px; `NumbersObservatoryRail` in
  `numbersSticky.tsx`): **verdict hero** (sprite + big turns + Cleared/Not cleared chip),
  full-width gold **Enemy HP removed** bar with remaining notch, thin green **Team HP** bar, stacked
  violet **Coverage** bar (exact/approx/unmodeled), compact stat rows (Damage, Survivability,
  Consistency, Best/worst min–max track + expected tick), scenario block, slim remembered-ticks
  chip/note. The old circle/SVG dial/rings/legend/Quick facts are removed. **Timeline** is the real
  battle replay with **one transport + one scrubber + turn chips + `ReplayStage` arena + HP-lane
  `BattleTimeline` + event list** (preview 10 + Show all, `[data-filter-count]`
  `Showing X of Y events · N hidden (R routine) · click to seek`); removed duplicate replay UI
  (event strip, active-turn detail, extra turn/event bands/legend, `BattleTimeline` event-pip+
  turn-band rows, 6 category filter checkboxes, Key-only/Approx/Enemy always-on row, "Open
  full-page replay" link, mode prose). One preset toggle **Important** (default) / **All events** +
  compact **Options** popover (Approx, Enemy turns, Jump event #, Key ‹/›); keyboard ←/→ events,
  ↑/↓ turns, Home, Space kept. `beatImportance`: **outcome** (attacks/casts with amount or crit,
  heals/barriers >0, death/revive/summon/extraTurn/timeline, lethal/≥3% max-HP ticks, control-
  modified), **detail** (normal first statusApply, small ticks, zero-amount casts, non-crit dodge
  attacks), **noise** (proc, statusExpire, zero statusTick, companion crit/dodge, refresh applies,
  neutral other). Default Important hides noise only; the same visible set drives the playback
  timer, event/turn stepping, scrubber snapping, Key ‹/›, jump, turn chips, list, stage snap and
  timeline markers; truncated traces offer Load full log. Breakdown charts keep enemy-only Damage
  types labeled `Simulated damage dealt` (damageTaken separate), enemies 12 / sources 10 previews;
  Log preview 12 + filter + active-turn emphasis. **Optimize** (`OptimizeWorkspace`, lazy
  `React.lazy`/`Suspense`, always mounted inline): 8 goal weights as 0–10 tick cells synced with 8
  fine sliders + value, 9 move tick groups (All/None), single-choice planning caps (6 ticks, None
  default), gear/fusion/partner tick groups replacing selects, Advanced setup
  `details.opt-advanced` snapshot/gear/caps and Config & session results (Reset config, Clear
  results & pins); no goal presets. **Upgrade** (`UpgradeWorkspace`, lazy, always mounted inline):
  the 2-step Target → Plan & Apply flow below, with async evidence (never a synchronous sim wall
  on render). Context menus on turn chips, events, lanes, Optimize results, ScoreAnatomy and
  CandidatePool. **Local-only remembered ticks:** `atlas.numbers.ticks.<buildId>.v1`
  (sanitized/bounded; goals 0–10, moves, stageId cap, Upgrade selection scoped to `upgradeTargetKey`,
  and v5.2.0 `replayPreset`) holds these in this browser only — excluded from slim backups and
  cloud, orphan-cleaned, cleared by Delete everything; Reset ticks clears it. Legacy `?tab=` / hash
  deep links scroll once on load (no nav UI; `?tab=` persists except default breakdown), `?beat=`/
  `?rng=` preserved, `?run=` restored; legacy `/build/:id/optimize` → `/numbers?tab=optimize` and
  `/build/:id/upgrade` → `/numbers?tab=upgrade` preserve search/hash/state (`UpgradeRedirect`);
  Numbers captures Compare/Upgrade handoff state once as `routeState`; `isOptimizeWorkspaceRoute`
  suppresses the fixed job toast. Empty builds render all 8 sections + Observatory rail with inline
  Optimize + Upgrade mounted/visible and no nav/presets. Reduced motion is instant; Numbers footer
  has only Playbook. Workspace nav stays **four** tabs **Sheet · Numbers · Playbook · Acquisition**.
- **Upgrade freeze fix & async evidence (v5.2.0 rule; release in progress — v5.1.0 live):**
  **2 steps Target → Plan & Apply** stay (clickable indicator + Back); Target picker Saved/Shared/
  Paste + summary/legality/counts + Next: Plan & Apply; locked target, one unified **“X of Y
  actions”** count (header + `Apply X of Y actions`), **Next best upgrades** top-3 as ticks (real
  Simulated score gain + cost/unpriced chips), Changes search + section filter ticks + per-action
  Simulated gain/cost chips + Collapse/Expand all + per-group **All/None** ticks (no plan presets),
  Projected impact + Before→After (diff groups collapsed, expand inline), Apply/Save as new/Undo/
  reached panel (target-reached proof, View what changed)/destructive confirm (Group None can
  leave prerequisite `auto` ticks when another selected action requires them). **Root cause fixed:**
  synchronous render memos ran (18+6N) 20-turn simulations for current/preview/target evidence and
  next-best looping all 100–300 actions plus duplicate target evidence. Now Plan & Apply paints
  immediately; evidence (current/target/preview) + next-best run **after paint** in a Vite Web
  Worker (`upgradeEvidenceWorker`) with an abortable chunked `setTimeout(0)` fallback;
  cancellation tokens on target/selection/unmount/route; loading placeholders **`Simulated ·
  computing…`**; bounded 64-entry semantic-loadout evidence cache; next-best prefilters
  sim-affecting non-destructive/non-downgrade actions with prerequisite closures, caps
  **`NEXT_BEST_MAX_CANDIDATES = 24`** via deterministic category round-robin and honestly labels
  **"Bounded scan · top 24 of N eligible actions scored"**; gains only for candidate ids; preview
  evidence debounced 180ms; target evidence computed once; `applyUpgradeActions` optional
  `skipValidation`/`skipExact` fast path; reached snapshot deferred; context menus on action,
  target and next-best rows. Target persists in URL `?tab=upgrade&target=saved:<id>|shared:<id>` +
  memory; invalid/self/pasted keys fall back safely and clear; pasted targets stay memory-only;
  simulated gains stay `Simulated`.
- **Acquisition expanded (Farm board default + Route command toggle, `64ee71b`):**
  `/build/:id/acquisition` opens on the source-first **Farm board** (default) over the same unified
  tasks/ticks: slim ring summary strip (progressbar + missing/routes/no-source left + saved/snapshot/
  phase chips), Undo strip, left sidebar (Route stages filter per phase + Show all phases, Build
  budget full-build not tick-adjusted, By category bars), **Source routes** board (cards grouped from
  claim kinds/locations in `src/lib/acquisitionRoutes.ts`: route **Mark route done / Clear** with
  exact-previous-tick single-step Undo, `Show done (n)`, completed routes render last in Complete
  state, dashed **No source recorded** card for claim-less tasks with honest “No source recorded —
  track manually” + Copy list), and a full-width **Shopping list** card (all Playbook groups/lines,
  explicitly full build and not reduced by ticks). A shared view toggle switches to **Route command**
  (phase-first): dashboard donut + 7-phase route map (`[data-acq-route-node]`) + KPIs + source mix,
  **Next up** spotlight (unchanged `nextAcquisitionTask` = first missing in canonical route order) +
  route-order next-3 queue, collapsible phase sections (default complete/non-active collapsed;
  collapse memory per build) with **per-phase Mark done / Clear**, dashed **No source recorded**
  group, right rail
  (Shopping & budget, Where to find route filter, By category, Sources). Both views share search `/`,
  state chips All/Missing/Done/**No source** with counts (internal state id `unknown` and data
  attributes unchanged), category/source selects, result counts, **Copy
  menu** (Copy remaining default locked plaintext `buildName — Acquisition remaining (N/M left)` +
  phase blocks; Copy shopping list / by farm route / no-source list; clipboard fallback modal), Print +
  Playbook links, richer rows with additive `entityId` + Codex deep links, real tiles/monogram
  fallback, source chip + SourcesBlock InfoTip, How to get & sources details, and per-build UI prefs
  `atlas.acquisition.ui.<buildId>.v1` (view/stage/route/sort/phaseCollapsed; legacy `hideDone`
  migrates to Missing). Ticks remain only `Build.acquisitionDone` (travel through share/backup/
  submission/cloud sync); every tick/bulk/Reset uses single-step Undo restoring the exact previous
  sanitized tick set. Every duplicate/copy surface with ticks asks **Reset progress / Keep progress /
  Cancel** (Workbench duplicate, Home saved duplicate rail/menu/context, shared Save a copy, Compare
  save copy, Upgrade Save as new, submission edit clone; zero-tick copies skip;
  `duplicateBuild(buildId, { resetAcquisitionProgress })`). Multi-build overview and focus mode were
  not shipped; no Hide done toggle. **v5.2.0 public wording:** Acquisition surfaces replace public
  Unknown wording with “No source recorded” / “No source” / “no-source left” (zero-count hidden;
  internal ids/data attributes unchanged); context menus cover Acquisition tasks, route cards,
  shopping, queue, route map, phases and where-to-find.
- **Public Codex & data cleanup (v5.2.0 rule; release in progress — v5.1.0 live):** the public
  Codex **Data** tab is **Data explorer only** — removed Overview/coverage tables/trust tiles/
  registry/shared/snapshot provenance/"About" details/`SegmentedTabs`; legacy
  `dataView=overview` / overview `dataSection` URLs alias to `explorer:all`; `/data` redirect
  normalizes legacy. `DataOverview`/`dataSections` overview helpers remain unused/hidden (not
  public). **Private provenance removed from public surfaces:** `DataExplorer` (Source URL, raw
  record JSON, snapshot/build note), `CodexDetail` (scenario "Provenance & sources" disclosure,
  raw JSON, build stamp labels, Reference sources box), `SharedBuildPage` (Snapshot chip,
  Submission reviewer/ID card, Sources/provenance links/hints, Source Unknown line; Details heading
  **"Party loadout & team setup"**). Artifact rules links retarget glossary `term:artifact`;
  `commandSearch` data sublabel updated. **Unknown source labels/badges/claims/sections are hidden
  publicly** in `SourceCard`/`SourceChip`/Codex/`DataExplorer` (no fake mapping; neutral "Not
  documented" only where needed); `DataExplorer` drops the Unknown filter chip; the honesty label
  vocabulary (`Game`, `Wiki`, `Game+Wiki`, `Unknown`, `Simulated`, `Modeled`, `Proxy`) is preserved
  internally. Public counts/scenarios unchanged; no fabrication.
- **Simulator accuracy & documented limits (shipped v4.12.0 `5811c57` + `506be02`; pass 3 shipped v4.13.0 `57ea3b8`):** fixed gem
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
  breakdown sums). **Accuracy pass 3 (v4.13.0, `57ea3b8`; calc + tests only):** fixed dodge/crit
  formulas; Spell Gem property semantics (Generous ethereal copies, Magnetic copy potency, Singular
  empty-slot potency, Cascading missing-charge scaling, Cast Twice / Damage / Healing / Stat scaling)
  and gem-bound Cast Twice; removed `spellIgnoreDefense` double counting; modeled the
  additional-damage rule, stat-gain formula and turn-line reset; Languid Limbs single-attack cap,
  triggered extra-cast charges and relic double-apply guard; parser fallbacks and negative
  `statusChance` clamp; modeled trigger-category `actionChance`, status residues (Sleeping wake,
  Vivid Nightmares, Bomb extra detonation, Invisible maintain, Arcane extra charge, Shelled/Inverted
  + cards) and named caps/rules (Hemostasis, Diagnosis, Rough Recovery, Meaningless Mind, Faulty
  Fortune, Vext's Boldness, Further Beyond, Wretchedness, Languid Limbs, Memoriae, Escamotage,
  Unending Boon, Master of Cockatrices, additional-damage and status immunity). Benchmark/handoff
  semantics: Compare→Numbers forwards full resolved options; Optimize/Upgrade summaries use enemy
  benchmark survival. Residual approximations stay documented and never fabricated: no
  per-trigger-type gating for `actionChance`; residual non-routed static rules (`resourceGain`,
  `actionLimit`, targeting flags/immunity) remain approximations; triggered casts outside `doCast`
  do not consume charges and undocumented recharge is not invented; 136 profile-only (21 story / 105
  Nether / 10 False God) + 595 proxy scenarios remain explicitly labeled approximations and meta gaps
  are not fabricated; Gate ultimate action / 3 unmodeled challenge traits / Instability magnitudes /
  exact fusion % / exact enemy level curve / Rodian caveats / exact enemy artifact+trait loadout;
  gem rules apply to direct spell actions. Honesty labels stay exact (`Simulated`, `Modeled`,
  `Proxy`).
- **Shipped behavior that must stay verified (no regressions):** cross-slot trait drag &
  drop, Alt+Arrow swap, single-step Undo; InfoTip hover persistence, nested glossary and
  Codex deep links; native per-panel mobile scroll with no horizontal overflow; signature
  creatures max 1 across primary/fusion slots; real Spell Gem capacity + quick remove;
  submissions allowed with blockers/warnings (advisory, reviewer decides); Sheet categories
  + remembered category; Acquisition expanded (Farm board default + Route command toggle, Next up/
  Unknown in Route, exact-previous-tick Undo, Copy menu/copy prompt); Welcome homepage Director's
  Cut Living Portal routing + reduced-motion carousel + `/showcase/:slug` copy + `/builds?new=1`
  one-shot; Codex all 5 class chips + collapsible rail; Builds/Shared master-detail rail + collapse
  memory; Compare inline setup + Details rail; no GitHub Releases links. **v5.2.0 locks (release
  in progress):** homepage approved-Shared-only (0/1/multi states, real-build hero rotation, no
  curated showcase/Simulated metrics/curated fallback), colorful Codex gallery, Videos series shelf
  after Featured/hub/series route/rotating Featured/Owner Video series, ContextMenus across surfaces
  with native menus preserved, Codex Data explorer-only + private provenance removed + public
  Unknown omitted + Acquisition wording, Numbers single transport+scrubber + Important/All events +
  `beatImportance` count + Options popover + new Observatory rail visuals, Upgrade immediate paint
  + `Simulated · computing…` placeholders + bounded top-24 scan label, data-safety cloud sync
  (`1 change pending` copy, backoff cancellation rules, boot anchors, not-backed-up surfacing,
  empty-library guard, save-state warning), version 5.2.0 in 5 places (`BACKUP_VERSION = 1` stays).
  **Audit fix slice 1 locks
  (`38c7eb4`):** Compare solo shows `[data-solo-scorecard]` (Simulated) + `[data-solo-add-opponent]`
  → `.compare-picker-modal` with zero Verdict/ArenaBoard when one build is selected, solo contender
  Replay restored and scorecard before Details on mobile; Codex ≤720px keeps all 6 tabs visible in a
  3×2 grid (40px, no x-scroll), `.codex-more-btn` → `#codex-cat-sheet` 5-category sheet, compact
  cards (sprite/name/class/RD/Total/trait; `.codex-cg-family` hidden in grouped rows), desktop
  unchanged; PWA update toast prompts only with an existing controller + waiting/installing worker
  (never first install), dismiss ✕ persists `siralim.atlas.pwa.updateDismissed.v1:<swUrl>` in
  sessionStorage, mobile toast sits below topbar; Numbers `damageByKind` counts enemy-target damage
  only, `damageTaken` separate, label `Simulated damage dealt`. **v4.13.0 (released 2026-12-31,
  frontend-only):** the six commits after v4.12.0 (`57ea3b8`, `7edd709`, `38c7eb4`, `64ee71b`,
  `ba01e14`, `6c524b7`) shipped as **v4.13.0** on `gh-pages` (d656aaa54aee7a0a763ef4824ca3bea8f6f4b878; previous live frontend) using Worker
  `a802b02` + `48caed1` (version
  `c5fc760b-0b71-4cff-9bea-c04a261fa7c6`, deployed 2026-12-29 with `BACKUP_DB` D1 `iru-api-backups`
  and `migrations_backup/0001_cloud_backup.sql` applied remotely); v4.12.0 ran on `gh-pages`
  `46e2c08`; v4.10.0, v4.9.0 and v4.8.0 ran on the same Worker; earlier frontend-only
  v4.5.0/v4.6.0/v4.7.0 ran on Worker `6a08371` (version
  `de6fa98b-6499-4e07-a668-10284f4ec0df`, deployed 2026-12-28). The v4.8+ frontend requires Worker ≥
  a802b02 with `BACKUP_DB`; future releases with backend changes deploy/migrate the Worker before
  the frontend. Version 4.13.0 shipped; future bumps only when asked. Live verification
  2026-12-31: meta version 4.13.0 + bundle `assets/index-Dv8QAEc2.js`, read-only live smoke
  29/29 sections (512.4 s, zero console errors), Worker `/health` 200; release commit `aba563f`,
  `gh-pages` `d656aaa54aee7a0a763ef4824ca3bea8f6f4b878`. **v5.0.0 release (2027-01-01; live,
  two-repo release: Worker first, then frontend):** Worker `3b951e37` (version
  `064fe230-75bb-4d4a-83d5-fc4fbad87266`, parent `48caed1`/`a802b02`, bindings `IRU_KV`/`ATLAS_DB`/
  `BACKUP_DB`) is live with remote migrations applied (`BACKUP_DB` `migrations_backup/0002_backup_dedupe.sql`;
  `ATLAS_DB` `migrations/0004_videos.sql` + `0005_seed_videos.sql`; `videos` 18 rows,
  `backup_builds.content_hash` present, no pending migrations; `/health` 200, `/v1/videos` 200 with 18
  videos newest-first, admin/flag 401 without credentials). Frontend 5.0.0 is bumped in all five places
  (`BACKUP_VERSION = 1` stays), passed the local gate (**54 files / 963 tests**, fast 53/959, owner
  61, Python 178, validation 6,609 records / 1,003 scenarios, build precache 181 entries / 20,545.20
  KiB) plus local preview smoke **30/30 sections** in **534.1 s** with zero console/script errors, and
  was deployed to `gh-pages` `0251fd1dc3e8be24da3c09aba8f64582f21d219a` (main release commit `ff67c9d`).
  Live verification passed: site serves `meta.json` version **5.0.0** + bundle `assets/index-Xr2p2_kN.js`,
  read-only live smoke **30/30 sections** in **552.0 s** with zero console errors, Worker `/health` 200,
  `/v1/videos` 200 with 18 videos. **v5.1.0 release (2027-01-01; live — two-repo release: Worker
  redeployed first as `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4`, no D1 migration;
  then frontend `gh-pages` `ef4bbf746f00f4462cf3d64e825bc3190f1a9327` / bundle `assets/index-DK0ldGbw.js`,
  main release commit `442a5c1`, live `meta.json` 5.1.0 confirmed, read-only live smoke 30/30 in
  556.6 s with zero console/script errors):** frontend version 5.1.0 is bumped
  in all five places (`BACKUP_VERSION = 1` stays); `check:version` OK 5.1.0 in 5 places; Vitest
  **54 files / 979 tests** (fast **53 files / 975 tests**), owner **61**, Python full **178**,
  `validate:data` **6,609 records / 10 shards + 0 shared builds / 1,003 scenarios**, production build
  precache **168 entries / 20,599.68 KiB**; Worker live `437f324` / version
  `36027a1d-f3aa-4445-913f-d7eba568efa4` (273/273 across 9 files locally + typecheck; content-filter
  numeric hardening + 8s Turnstile siteverify timeout; bindings `IRU_KV`/`ATLAS_DB`/`BACKUP_DB`
  intact, cron preserved; migrations still applied; 18 video rows; previous v5.0.0 Worker `3b951e37`
  / version `064fe230-75bb-4d4a-83d5-fc4fbad87266`; `/health` 200, `/v1/videos` 200 with 18 videos);
  smoke suite still **30 sections** with updated assertions (full local release smoke passed
  **30/30 sections** in **539.5 s** with zero console/script errors; targeted runs: home/videos
  8 sections 127.8 s; Wave A 11 sections 247.3 s; read-only live smoke passed **30/30 sections** in
  **556.6 s** with zero console/script errors). No D1 migration applied or needed.
- Removed things stay removed (Team tab, Workbench Sources tab, bottom job strip, topbar Jobs
  button/popover, duplicate `.wb-saved` Workbench chip, standalone keyword browse lookup
  (header button/palette action/browse mode; contextual picker + macro Keywords stay), manual
  Protect storage button/toggle, old Numbers 7-tab strip/tablist AND the v4.12 Numbers jump rail/
  scrollspy/compact sticky toolbar/static empty rail/`--numbers-sticky-h`/`SegmentedTabs`/section
  nav, Numbers goal presets, Upgrade/plan presets, stage preset `<select>`, native `<select>` on
  Numbers (tick groups instead), Upgrade 3-step Review plan → Apply wizard, Numbers embedded
  `ReplayPanel`/`numbers-replay-tab`/timeline strip toggle, hero text labels/source chip and
  saved-first/Eternal Carousel hero, Atlas totals panel (6,609 records), visible Saved chip text
  label, phase-first Acquisition as the default view (now Route command toggle), `/` as Builds
  landing, home view toggles, legacy `/guides` / `/releases` links, rating/reaction-via-GitHub
  flows, Home nav/route, Tutorial route/media/scripts, public Shared status segments/pending rows,
  build-JSON sharing/export, Export JSON menu items, Compare/detail drawers, bottom Open in
  Inspector box labels, party-roster header bar/footer, slot/group/box headers, Slot note box,
  inline box notes/actions/acquisition mirrors, roster-header Inspector button, topbar Ctrl K
  keycap, left-side shortcuts icon and old first-sign-in upload prompt; v5.0.0 also removes the
  roster's right markers column and the per-row `+ Anoint` controls, and keeps no public video
  posting form, no iframe/autoplay on video page load, and no topbar/nav/footer Videos link;
  v5.1.0 removes roster Option C sprite-overlay badges/right-marker placement, row slot numbers
  `01–06` and class word text duplication, the fusion two-tone rail split, `.wb-row-idx`/old
  badge/marker classes, the Inspector personality native `<select>` (5×5 matrix popover instead),
  zero-value fraction counters (`0/N perks ranked`, `0/cap` anointments, `0/1` ascension, `0/8`
  extra row, `0/N` slots/targets/unlocked, editor `Anointments 0/5`), the old Advisor header stats
  row/`.adv-why`/`.adv-priority*`/`.adv-foot` cards, the homepage "/" kickers/editorial subtitles/
  "in motion"/"constellation"/"Explore"/"Open realms"/"Explore specs" copy and Codex per-card
  `Explore`, video category descriptions and "Watch page →"/Details links and the curator foot
  line, the old Save chip navigation to Settings and its hover tooltip wrapper; **v5.2.0 removes**
  old homepage curated showcase builds/Simulated metrics/curated fallback row, circular/SVG
  Observatory verdict dial + 4 gauge tiles + rings/legend/Quick facts, duplicate replay UI (event
  strip, active-turn detail, extra turn/event bands/legend, `BattleTimeline` event-pip/turn-band
  rows, 6 event-kind filter checkboxes, Key-only/Approx/Enemy always-on row, "Open full-page
  replay" link, mode prose), Codex Overview/coverage tables/trust tiles/registry/shared/snapshot
  provenance/"About" details/`SegmentedTabs`, public/private provenance (Source URL, raw record
  JSON, snapshot/build notes, scenario provenance disclosure, build stamp labels, Reference
  sources box, Shared Snapshot chip + reviewer/ID card + Sources links/hints + Source Unknown
  line), public Unknown labels/badges/claims/sections + DataExplorer Unknown filter chip, and
  "use Sync now" pending copy (internal `unknown` ids/data attributes stay).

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
- On ship: put durable detail in `CHANGELOG.md` (current history; v5.2.0 entry release in
  progress, latest live v5.1.0 entry 2027-01-01) or `CHANGELOG-archive.md` (pre-v4), capture any
  new rule in `AGENTS.md`, then delete
  the finished workstream note/plan.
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

## Test ladder (v5.2.0 release in progress — gate/smoke counts are TODO(release) placeholders; current live remains Worker `437f324` (v5.1.0 redeploy, no D1 migration) + frontend v5.1.0, measured locally 2027-01-01; historical v5.1.0: gh-pages `ef4bbf7`, bundle `assets/index-DK0ldGbw.js`)

| Step | Command | Measured |
| --- | --- | --- |
| Inner loop | `npx vitest run <changed test> --reporter=dot` | seconds |
| Related | `npm run test:related -- <changed src files>` | fast |
| Types | `npm run typecheck` | ~10–20s |
| Fast unit | `npm run test:fast` (excludes `optimizerStageCaps.test.ts`) | TODO(release) counts (v5.1.0 was 53 files / 975 tests) |
| Slow stage caps | `npm run test:slow` (`src/lib/sim/optimizerStageCaps.test.ts`) | 4 tests (verify TODO(release)) |
| All unit | `npm run test:unit` (`vitest run --reporter=dot`) | TODO(release) counts (v5.1.0 was 54 files / 979 tests) |
| Owner console | `npm run test:owner` (Node tests) | TODO(release) count (v5.1.0 was 61) |
| Python fast | `npm run test:py:fast` (slow subprocess tests skip) | TODO(release) counts (v5.1.0 was 178 tests, 12 skipped) |
| Python full | `npm run test:py` (sets `SIRALUM_SLOW=1`) | TODO(release) counts/timing (v5.1.0 was 178) |
| Data validation | `npm run validate:data` | 6,609 records / 1,003 scenarios (verify TODO(release)) |
| Version check | `npm run check:version` | 5.2.0 in 5 places (TODO(release) verify) |
| Release gate | `npm run test:gate` (unit + owner + full py + validate + version + build) | TODO(release) final gate + build precache entries/KiB |
| UI/browser | `npm run smoke` (Playwright preview suite; only when relevant) | TODO(release) section count/full local smoke result/time (v5.1.0 was 30 sections, 30/30 local in 539.5 s; live 30/30 in 556.6 s) |

Notes: `npm test` remains the full Vitest alias. Python slow tests in
`pipeline/test_build_shared_library.py` (`TestValidatorDirectShardEdits`) and
`pipeline/test_publish_submission.py` (`TestApproveFlow`, `TestBackendApiApprove`) run only
with `SIRALUM_SLOW=1`. `optimizerStageCaps.test.ts` is the designated `test:slow` module.
The Vitest suite is consolidated into behavior-focused domain suites (v5.2.0 counts
TODO(release); v5.1.0 was 54 files / 979 tests, fast 53 / 975; no per-module micro-test
files) with assertions auto-scaled from committed data; the small curated locked-invariant guard set lives
in `src/styles/uiGuards.test.ts` (native-title AST ban, 11px/12px typography floor/contrast, honesty labels,
brand/copy, mobile scroll). `scripts/smoke.mjs` (`npm run smoke`, `BASE_URL` for a local production preview,
optional `SMOKE_ONLY`) covers v4.5–v5.2 (v5.2.0 assertions release in progress; section count/result
TODO(release)): **v5.2.0 assertions** — approved-Shared-only homepage at `/` (0/1/multi states,
real-build hero slides up to 5 newest approved, derived real sprites/FX no curated showcase/Simulated
metrics, no curated fallback, 6.6s only >1 slide, hover/focus/reduced-motion, CTA `/shared/:slug` or
brand portal CTAs Submit a build/New build, Daily deterministic local-date pick, Recommended up to 6,
More-like saved-vs-approved matches hidden 0, Community up to 4 + Share yours tile, all cards
`#/shared/:slug`, colorful Codex panels restored), Videos Series shelf after Featured/hub/owner Video
series/lazy `#/videos/series/:playlistId` click-to-play + Open on YouTube + related, deterministic
rotating Featured (not newest-added) with Featured chip only on featured card, Codex Data explorer-only
+ legacy overview alias + public provenance removed + public Unknown omitted + Acquisition wording,
ContextMenus across new surfaces with native menus preserved on inputs/modals, Numbers single
transport+scrubber+HP-lane timeline + Important/All events toggle + Options popover + `beatImportance`
count + new Observatory rail visuals (no dial/4 gauges) + remembered `replayPreset`, Upgrade immediate
paint + async placeholders + bounded top-24 scan label, data-safety cloud sync pending copy/backoff/
not-backed-up/guard/warning, version 5.2.0. **Historical v5.1.0 smoke coverage (previous live):**
Welcome homepage at `/` (Lean Director's Cut curated-only 5-slide hero +
3 atlas FX canvases, real sprites, Simulated metrics, dots/arrows, 6.6s auto-advance
paused on hover then resumes, no source chip/text labels, film band, Your Atlas zero-saved + saved states with Daily
featured / Explorer 5/5 + 1,362/43/1,003 counts / quick action anchors / NO Atlas totals, Recommended compact rail,
More like cards, Community builds + `Share yours / Submit a build →` tile + curated fallback, Videos heading + newest-added
Featured + 5 shelves + live-empty semantics, simplified Codex panels + real `#/codex?entry=` links, `/builds?new=1`
one-shot handler, `/showcase/:slug` copy, brand→`/`, Builds active only `/builds`, reduced-motion static) + fresh
Builds landing (pure Search icon, right order icon-only Saved chip (28px/6px dot) → Shortcuts → Account → Settings,
no Jobs, standardized TopbarIcon, no Home nav, shared legacy redirects), approved-only Shared + live voting/Turnstile,
master-detail rails, Codex chips/rail + Fusion glossary/Fusion base stats formula + ≤720px 6-tab 3×2 grid + More
category sheet + compact cards, header-free 9-box Workbench + Inspector notes/actions + roster ContextMenu +
**Option D name-first roster** (primary rail, no slot numbers, class icon before name, meta RD + personality `+/−`
icons + slot note, 2×2 gear micro-rail right of creature cell, clean sprite) + **personality 5×5 matrix popover**
(Esc restore, mobile, Unset, Codex link) + **guided Spec & Perks stack** (43-row chooser, chosen header, Perks
promotion/collapse, Anointments promotion, Change spec, live draft preview in Sheet, zero-value fractions hidden) +
**Advisor triage feed** (stat chips, Top priorities, grouped More findings, expand details, kept/reachable actions) +
**Save-status popover** (open/aria-modal/focus/Tab/Esc restore/rows/Storage Health link) + hotkeys visibility fix +
scoped hover cards + gem-property combobox + contextual picker Keywords filter (no standalone keyword browse),
Workbench motion pack, Spec & Perks box, 3-tab dock Inspector/Advisor/Checks (zero Sources), scoped SourcesBlock on
hover cards/picker peeks/previews/SourceChip InfoTip popovers (historical v5.1 honest Unknown empty sources; v5.2 hides public Unknown/empty claims), blank-corner whole-box
click + dashed empty placeholders, lean-copy prose checks, Compare inline setup/rail + solo Simulated scorecard +
Add opponent picker + zero verdict/ArenaBoard + solo Replay + 390px order, Playbook 3-format export, import
flows, Settings storage (numbered Storage Health flow, collapsed advanced details, 16-row table, usage meter, Free
space safely, Clear optimizer data, slim backup + old-backup filtering, honest Protected status + auto-persist boot +
limited interaction/save retries + no Protect toggle), Session-only Optimize results/slim IDB job metadata, Numbers
Observatory Rail (one continuous page, NO section nav/jump rail/scrollspy/tab strip/tablist/select/presets, main +
sticky Observatory rail with dial/4 gauges/facts/remembered ticks, real ReplayStage arena + ReplayControls +
BattleTimeline lanes + event filters/key-only/jump-to-event/Key prev-next/row seek + event preview 10 `[data-filter-count]`,
Breakdown enemy-only `Simulated damage dealt` + separate damageTaken, previews, Advisor/Coverage/Log, legacy ?tab
scroll-once + /optimize//upgrade redirects + target URL/popstate/back-forward, empty build, inline Optimize 8 weight
tick cells + fine sliders + planning caps + remembered ticks store restore/reset + inline cancel UI/no Jobs popover,
Upgrade 2-step Target → Plan & Apply + unified X of Y count + Next-best ticks + group All/None + Projected impact +
Before→After + Apply/Undo/reached flow + invalid/self/pasted fallback), Acquisition expanded (Farm board default:
summary/route cards/No source recorded card/shopping list/Copy menu/route bulk + completed-last/Show done/exact Undo + filters,
Route command toggle persisted with route map/Next up/queue/No source group/Where-to-find filter/phase collapse/
per-phase bulk Undo/category+source selects/Copy remaining, view prefs, Cancel/Reset/Keep copy prompt), PWA update
prompt (never on first install, only with controller + waiting worker, sessionStorage dismiss, mobile below topbar),
keyboard shortcuts
(overlay from `?` with shared source rows, palette from typing field, open-menu guard, closed `<details>` ignored),
IndexedDB API caches + receipt
snapshots, boot cleanup, IDB primary quota auto-free/retry + GlobalToast + pending kept + IDB-blocked localStorage
fallback, v4.7 storage (legacy→IndexedDB migration + legacy key removed, fresh boot, rolling snapshots
auto/dedupe/1h/prune-3, Delete builds + Restore modal/Before restore, reset/delete-everything, cleanup preservation,
export reminder Never/Overdue cleared via Export now, Browser storage estimate + honest Protected Yes/No/Unsupported +
automatic boot persistence explanation, corrupt legacy backup, 390px labels/overflow), v4.8 checks (journal instant
save/replay + trim, separate snapshot DB + boot recovery for deleted/corrupt builds DB, delete Undo + Before delete
snapshot, import preserves auth/cloudSync/ballots/corrupt-backup, Storage Health tiles/statuses, icon-only Save chip
states (28px desktop / 40px 390px, 6px dot, no label) + 390px, auto-persist granted boot with no reload call, deny
retry cap 3, Safari install hint banner, auto-backup opt-in/
batched outbox/429+503 paused local-first, Account versions/trash restore with 409 conflict), Shell, mobile/tablet/PWA/
guards with external API mocked; v5.0.0 added the **videos** section (homepage Videos section, `#/videos` hub +
`?category=` chips, watch page click-to-play/no iframe before click, **Official** badge, signed-in flag form
+ signed-out disabled InfoTip, Owner Videos tab) plus roster badge coverage. **v5.0.0 release smoke:**
**30/30 sections** locally against a fresh production preview (534.1 s, zero console/script errors) and
**30/30** live (552.0 s, zero console errors; live meta 5.0.0 + bundle `assets/index-Xr2p2_kN.js`). The v4.13.0 smoke suite passed **29/29 sections** locally
against a fresh production preview (499.7 s, zero console errors) and **29/29** live (512.4 s, zero console
errors); v4.12.0 was **30/30** locally (476.5 s) and live (490.4 s). Worker repo tests live locally at
`C:\Windows\Temp\opencode\iru-api` (v5.2.0 uncommitted: **290/290 tests across 10 files** + typecheck;
read-only unless explicitly scoped; **live Worker remains `437f324` / version
`36027a1d-f3aa-4445-913f-d7eba568efa4`**, v5.1.0 redeploy with no D1 migration — content-filter
numeric hardening + 8s Turnstile siteverify timeout; v5.1.0 was 273/273 across 9 files; previous
v5.0.0 Worker `3b951e37` / version `064fe230-75bb-4d4a-83d5-fc4fbad87266` had 270/270; previous
`a802b02`/`48caed1` was 236 tests across 8 files). **v5.0.0 release (2027-01-01; live as previous live frontend, two-repo release:
Worker then frontend):** frontend `check:version` OK 5.0.0 in 5 places; Vitest **54 files / 963 tests** (fast **53 files /
959 tests**); owner **61**; Python full **178** (100.3 s); `validate:data` **6,609 records / 10 shards + 0
shared builds / 1,003 scenarios** (`public/data/videos.json` is not counted by the validator); production build
precache **181 entries / 20,545.20 KiB**; Worker local **270/270 across 9 files** + typecheck, Worker live
`3b951e37` with `BACKUP_DB` `0002_backup_dedupe.sql` + `ATLAS_DB` `0004_videos.sql`/`0005_seed_videos.sql`
applied remotely (18 video rows, `backup_builds.content_hash` present, no pending migrations; `/health` 200,
`/v1/videos` 200, admin/flag 401 without credentials); frontend `gh-pages` `0251fd1dc3e8be24da3c09aba8f64582f21d219a`
(main release commit `ff67c9d`, verification `caddfd7`), live `meta.json` 5.0.0 + bundle `assets/index-Xr2p2_kN.js`,
read-only live smoke **30/30** in **552.0 s** with zero console errors. **v5.1.0 release (2027-01-01; live — two-repo
release: Worker redeployed first as `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4`, no D1 migration;
then frontend `gh-pages` `ef4bbf746f00f4462cf3d64e825bc3190f1a9327` / bundle `assets/index-DK0ldGbw.js`, main
release commit `442a5c1`, live `meta.json` 5.1.0 confirmed, read-only live smoke 30/30 in 556.6 s with zero
console/script errors):** `check:version` OK 5.1.0 in
5 places; Vitest **54 files / 979 tests** (fast **53 files / 975 tests**); owner **61**; Python full **178**;
`validate:data` **6,609 records / 10 shards + 0 shared builds / 1,003 scenarios**; production build precache
**168 entries / 20,599.68 KiB**; Worker local **273/273 tests across 9 files** + typecheck (live `437f324` /
version `36027a1d-f3aa-4445-913f-d7eba568efa4`; no D1 migrations applied/needed; bindings intact; cron preserved;
content-filter numeric hardening + 8s Turnstile siteverify timeout); smoke suite still **30 sections** with updated
assertions (full local release smoke passed **30/30 sections** in **539.5 s** with zero console/script errors;
targeted: home/videos 8 sections 127.8 s; Wave A 11 sections 247.3 s; read-only live smoke **30/30 sections** in
**556.6 s** with zero console/script errors). **v5.2.0 release in progress (NOT live yet):** version
5.2.0 is bumped in all five places (`BACKUP_VERSION = 1` stays); gate counts, full local smoke
result/time, gh-pages commit/bundle, Worker v5.2.0 commit/version (migrations `0006_video_series.sql`
+ `0007_seed_video_series.sql` applied + redeploy), live smoke result/time and final live v5.2.0
status are all **TODO(release)** placeholders until the release finishes. Worker local v5.2.0 tests
are 290/290 across 10 files + typecheck; Live Worker remains `437f324` / version
`36027a1d-f3aa-4445-913f-d7eba568efa4` and live frontend remains v5.1.0 until release. Never claim
v5.2.0 is live before the deploy/verify completes. Never run `npm run data` for verification.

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
  Docs must reflect the live release accurately. **Current live is v5.1.0** (released 2027-01-01
  in a two-repo release: Worker first, then frontend; `gh-pages`
  `ef4bbf746f00f4462cf3d64e825bc3190f1a9327`, main release commit `442a5c1`, bundle
  `assets/index-DK0ldGbw.js`, live `meta.json` 5.1.0 confirmed, read-only live smoke 30/30 in
  556.6 s with zero console/script errors; **Worker live `437f324` / version
  `36027a1d-f3aa-4445-913f-d7eba568efa4`** — redeployed 2027-01-01 for v5.1.0 before the frontend
  with content-filter numeric hardening and an 8s Turnstile siteverify timeout (parent `3b951e37`;
  bindings `IRU_KV`/`ATLAS_DB`/`BACKUP_DB` intact; cron preserved; 273/273 local tests across 9
  files + typecheck; no D1 migration applied or needed) — with `BACKUP_DB`
  `migrations_backup/0002_backup_dedupe.sql` and `ATLAS_DB` `0004_videos.sql` +
  `0005_seed_videos.sql` applied remotely, `/health` 200, `/v1/videos` 200 with 18 videos;
  previous v5.0.0 Worker `3b951e37` / version `064fe230-75bb-4d4a-83d5-fc4fbad87266` and previous
  live frontend v5.0.0: `gh-pages` `0251fd1dc3e8be24da3c09aba8f64582f21d219a`, main release commit
  `ff67c9d` + verification `caddfd7`, bundle `assets/index-Xr2p2_kN.js`, live `meta.json` 5.0.0
  confirmed, read-only live smoke 30/30 in 552.0 s with zero console errors).
  **v5.1.0 release (2027-01-01; live) is complete:** version 5.1.0 is bumped in all
  five places (`BACKUP_VERSION = 1` stays), built/gated locally and preview-smoked (passed 30/30
  sections in 539.5 s with zero console/script errors), deployed to `gh-pages`
  `ef4bbf746f00f4462cf3d64e825bc3190f1a9327` (main release commit `442a5c1`, bundle
  `assets/index-DK0ldGbw.js`), and live-verified (`meta.json` 5.1.0 confirmed, read-only live smoke
  30/30 in 556.6 s with zero console/script errors). Worker `437f324` was redeployed first on 2027-01-01 with no D1 migration.
  **v5.2.0 release in progress (NOT live yet; docs must use TODO(release) for final facts):**
  v5.2.0 changes are Data safety & automatic cloud sync, approved-Shared-only homepage + colorful
  Codex gallery, Videos series/playlists + deterministic rotating Featured (Worker migrations
  `0006_video_series.sql` + `0007_seed_video_series.sql` + Worker redeploy before frontend),
  ContextMenus everywhere, Codex/Data/public cleanup + Unknown omission, Numbers replay cleanup +
  smart event filtering + new Observatory visuals, Upgrade freeze fix with async evidence, and
  version 5.2.0 in five places (`BACKUP_VERSION = 1` stays). Release order:
  TODO(release) apply D1 migrations 0006+0007 → Worker tests/deploy + commit/version → frontend
  5.2.0 gate (TODO(release) counts) → local full smoke (TODO(release) result/time) → deploy
  `gh-pages` (TODO(release) commit/bundle) → live smoke (TODO(release) result/time) → final live
  v5.2.0 status. Never claim an undeployed change is live in future releases; future releases require a matching Worker deploy/migration first
  when the backend changes; screenshots keep the v4.1 caveat (they also predate v5.0.0, v5.1.0
  and v5.2.0).
  **v5.0.0 release (2027-01-01; previous live frontend):** frontend version 5.0.0 is bumped in 5 places
  (`BACKUP_VERSION = 1` stays), locally gated, preview-smoked (30/30, 534.1 s) and deployed
  (release order: D1 migrations [applied] → Worker deploy [live `3b951e37`] → frontend 5.0.0
  bump → gate → local smoke 30/30 in 534.1 s → `npm run deploy` [`0251fd1`] → live verify
  [meta 5.0.0 + `assets/index-Xr2p2_kN.js`, live smoke 30/30 in 552.0 s]).
  **v5.1.0 release order (DONE 2027-01-01):** Worker redeploy first [`437f324` / version
  `36027a1d-f3aa-4445-913f-d7eba568efa4`, no D1 migration] → frontend 5.1.0 bump
  → gate → local full smoke (passed 30/30 sections in 539.5 s, zero console/script errors) → `npm run deploy` (`gh-pages` commit
  `ef4bbf746f00f4462cf3d64e825bc3190f1a9327`, main release commit `442a5c1`) → live verify (`meta.json` 5.1.0 + bundle
  `assets/index-DK0ldGbw.js`, live smoke 30/30 in 556.6 s, final live v5.1.0 status confirmed).
- Cleanup: remove stale `.openchamber/screenshots` JPG captures, `test-results/`, `tmp-*`,
  scratch files and temporary logs before finishing; leave no generated artifacts untracked.
- Release gate checklist: `npm run check:version`; `npm run typecheck`;
  `npm run test:unit`; `npm run test:owner`; `npm run test:py`; `npm run validate:data`;
  `npm run build`; smoke checks against a fresh preview if UI/routes changed;
  CHANGELOG + docs updated; deploy only when the user asks (`npm run deploy`). No CI.
