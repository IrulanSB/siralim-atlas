# Community backend (`iru-api` v4)

Siralim Atlas is static-first, but its v4 community features — backend-native submissions, owner moderation, anonymous voting/reactions and the In-review/status feeds — are served by a companion Cloudflare Worker, **`iru-api`**, at [github.com/IrulanSB/iru-api](https://github.com/IrulanSB/iru-api). The live service is deployed at **`https://iru-api.iru-api.workers.dev`** and is currently healthy (`GET /health` 200 `{"ok":true,"version":"1.0.0","service":"iru-api","turnstileRequired":true}`; live Worker `3b951e37` / version `064fe230-75bb-4d4a-83d5-fc4fbad87266`, deployed 2027-01-01). The repository is public and has **no GitHub Actions or CI**; deployment is manual with Wrangler on the Cloudflare free plan (Worker + D1 + Workers KV + hourly Cron Trigger, using the free `*.workers.dev` URL, no custom domain).

**Deployed Worker commits:** live `iru-api` runs **`0cb6bdd`**, **`023eea8`**, **`199ebb3`**, **`ccf5269`**, **`4387a99`** (Phase 1 accounts/cloud builds), **`65a1d2a`** (Phase 2 owned submission edit revisions) and **`6a08371`** (v4.4 Worker-first deploy), deployed 2026-12-28 as Worker version **`de6fa98b-6499-4e07-a668-10284f4ec0df`** (v4.4.0; after the v4.3.0 Worker version `5b9008fa-62ab-4f8f-ad72-325b1771faec`). The deployed service adds public status feeds (`status=approved|in_review|pending|declined|needs_changes`), admin auto-publish on approval (automatic slug generation + cache invalidation), a CORS origin allowlist, failed-admin-authorization rate limiting (`429` + `Retry-After`), structural-only submission validation (`build.specializationId: null` accepted; rule-blocked builds stored intact for reviewer triage), optional bearer-token accounts/cloud build sync (`/v1/auth/*`, `/v1/me/builds*`) and owned submissions/edit revisions (`/v1/me/submissions*`, `/v1/admin/revision*`). Remote D1 migrations `0002_accounts.sql` and `0003_submission_edits.sql` were applied to `ATLAS_DB` before the v4.3.0 deploy; `npx wrangler d1 migrations list ATLAS_DB --remote` before the v4.4.0 Worker deploy reported no migrations to apply (commit `6a08371` adds none). **v4.4 Worker note:** `iru-api` commit **`6a08371`** (214 tests across 7 files) was deployed first on 2026-12-28 before the v4.4.0 frontend — it removes legacy auth/revision Turnstile enforcement and logs sanitized siteverify `error-codes` (no D1 migration, no response-shape change). The v4.5.0, v4.6.0 and v4.7.0 frontend releases (2026-12-29) were frontend-only; the Worker stayed on `6a08371` for them. **v4.8 cloud backup is live in `iru-api` commits `a802b02` + `48caed1`** (deployed 2026-12-29 as Worker version **`c5fc760b-0b71-4cff-9bea-c04a261fa7c6`**, before the v4.8.0 frontend), with the dedicated `BACKUP_DB` D1 `iru-api-backups` created and `migrations_backup/0001_cloud_backup.sql` applied remotely. GitHub Releases are no longer used for Atlas: release notes live in the repository `CHANGELOG.md`, the app About section/root landing link to Changelog, and `/v1/site/summary` returns `latestRelease: null` cleanly. **Previous live frontend v4.13.0 (released 2026-12-31, frontend-only; Worker unchanged, no D1 migration):** frontend-only changes on top of v4.12.0 (Director's Cut Living Portal homepage, Numbers Observatory Rail, expanded Acquisition with Farm board default + Route toggle, Compare solo, Codex mobile tabs/cards, icon-only Saved chip, PWA update prompt fix, enemy-only damage kinds and accuracy pass 3) plus v4.12.0's Welcome Home at `#/` + Your Atlas, one-page Numbers, accuracy audit passes 1+2, phase-first Acquisition, topbar cleanup, numbered Settings + automatic persistent storage and unified shortcuts require no Worker/D1/API contract change; Worker stays `a802b02`/`48caed1` on `BACKUP_DB` with the same endpoints/limits/contracts documented below. Published to `gh-pages` `d656aaa54aee7a0a763ef4824ca3bea8f6f4b878` (v4.12.0 was `46e2c08`). Live checks at v4.13.0 release: meta `4.13.0` + bundle `assets/index-Dv8QAEc2.js`, Worker `/health` 200 (then Worker `a802b02`/`48caed1`, `BACKUP_DB` unchanged; since replaced by the live v5.0.0 Worker `3b951e37`). **v5.0.0 release (2027-01-01; live — two-repo release: Worker first, then frontend):** Worker `3b951e37` (parent `48caed1`/`a802b02`; **version `064fe230-75bb-4d4a-83d5-fc4fbad87266`**; bindings `IRU_KV`/`ATLAS_DB`/`BACKUP_DB`) is **live** with remote D1 migrations applied — `BACKUP_DB` `migrations_backup/0002_backup_dedupe.sql` (backup content-hash dedupe and coalesce pricing; paired with the frontend auto-push cadence of trailing 5 min idle / 30 min max wait) and `ATLAS_DB` `migrations/0004_videos.sql` + `migrations/0005_seed_videos.sql` (owner-curated Community videos, flag endpoint and admin video endpoints, documented below; `videos` table 18 rows, `backup_builds.content_hash` present, no pending migrations). Worker tests **270/270 across 9 files** + typecheck. Live read-only checks: `GET /health` 200 `{"ok":true,"version":"1.0.0","service":"iru-api","turnstileRequired":true}`; `GET /v1/videos` 200 `ok:true` with 18 videos newest-first (first `_gx5SrYApG8` Stealthygolem 2026-10-15 runs; last `-z_JTU3t0Ws` Siralim Ultimate Trailer news 2021-03-04 Thylacine Studios tags Official); `GET /v1/admin/videos` no token 401; `POST /v1/videos/_gx5SrYApG8/flag` no auth 401. The frontend is **live** as `5.0.0` in all five places: published to `gh-pages` `0251fd1dc3e8be24da3c09aba8f64582f21d219a` (main release commit `ff67c9d`, bundle `assets/index-Xr2p2_kN.js`), passed the local gate and local preview smoke (**30/30 sections**, **534.1 s**, zero console/script errors), and passed live verification (live `meta.json` `5.0.0`, read-only live smoke **30/30 sections** in **552.0 s** with zero console errors). Previous live frontend was v4.13.0 (`d656aaa` + `assets/index-Dv8QAEc2.js`).

> **Deployed & migrated (2026-12-28):** `iru-api` Phase 1 accounts/cloud builds (`4387a99`, additive migration `migrations/0002_accounts.sql`) and Phase 2 owned submission edit revisions (`65a1d2a`, additive migration `migrations/0003_submission_edits.sql`) are live on the Worker. Both remote D1 migrations were applied to `ATLAS_DB` before deployment; verified live tables `users`, `sessions`, `user_builds`, `submission_revisions` and `submissions.owner_user_id`/`meta_json`. Live read-only checks: `/health` 200, approved feed 200, `/v1/me`, `/v1/me/builds` and `/v1/me/submissions` 401.
>
> **v4.4 Worker deploy done (2026-12-28):** Worker commit **`6a08371`** removes Turnstile enforcement from account auth and authenticated revisions (submissions and first ballots keep siteverify) and logs sanitized `error-codes` on siteverify failures without changing response shapes. It was deployed **before** the v4.4.0 Atlas frontend as Worker version **`de6fa98b-6499-4e07-a668-10284f4ec0df`**; `npx wrangler d1 migrations list ATLAS_DB --remote` reported no migrations to apply (no new migration in `6a08371`), and read-only live checks passed (`/health` 200, `/` 200, approved feed 200, `/v1/me`, `/v1/me/builds` and `/v1/me/submissions` 401).
>
> **v4.8 cloud backup deployed (2026-12-29):** `iru-api` commit **`a802b02`** adds the dedicated **`BACKUP_DB`** D1 (`iru-api-backups`, `migrations_backup/0001_cloud_backup.sql`), free-tier limits/versions/trash/budgets, and the batched idempotent sync client contract; commit **`48caed1`** binds the production `database_id` `a1b17f78-8549-4f83-86ab-5f61ab149d20` in `wrangler.toml` (we never deployed the placeholder). The D1 database was created, `migrations_backup/0001_cloud_backup.sql` was applied remotely (`npx wrangler d1 migrations apply BACKUP_DB --remote`), and the Worker was deployed as version **`c5fc760b-0b71-4cff-9bea-c04a261fa7c6`** **before** the v4.8.0 frontend. Tested **236 tests across 8 files** + typecheck; read-only live checks passed (`/health` 200, `/v1/me/backup/usage` 401 unauthenticated).

## Live configuration

The Atlas repo ships `public/api-config.json` pointing at the live backend and its public Turnstile site key:

```json
{
  "apiBaseUrl": "https://iru-api.iru-api.workers.dev",
  "turnstileSiteKey": "0x4AAAAAAG9UkVAenfInN-2U"
}
```

- **Configured URL = live mode.** The v4.4 app submits to the Worker, reads the **approved** live feed + id-based votes (public Shared is approved-only; no pending feed fetch), and enables anonymous voting/reactions. The Turnstile site key is public; secrets live only in Worker secrets.
- **Empty or invalid `apiBaseUrl` = static/offline mode.** Atlas makes no community API calls and uses the committed `public/data/sharedBuilds.json` snapshot (including optional `evidence`, `reactions` and revision fields). Shared builds remain readable offline.
- Never put `ADMIN_TOKEN`, `TURNSTILE_SECRET`, `BALLOT_SECRET` or `GITHUB_TOKEN` in `api-config.json`, static files or the repo. The only client-side backend values are the Worker base URL and the public Turnstile site key.

Live infrastructure: Worker **`iru-api`**, D1 database **`iru-api-atlas`** (binding `ATLAS_DB`, id `6729e4dc-588f-4a1e-94d7-b3b1b70d70e2`), KV namespace **`IRU_KV`** (binding `IRU_KV`), cron trigger `17 * * * *`. Configured Worker secrets: `ADMIN_TOKEN`, `TURNSTILE_SECRET`, `BALLOT_SECRET`; `GITHUB_TOKEN` is **unset** at the time of writing (legacy GitHub reads then use unauthenticated limits).

Related docs: [USAGE.md](USAGE.md) for the app flows, [SUBMISSIONS.md](../SUBMISSIONS.md) for the submission schema, moderation flow and owner pipeline, [tools/owner-console/README.md](../tools/owner-console/README.md) for the local fallback owner console, [DEPLOYMENT.md](DEPLOYMENT.md) for release steps.

## Architecture (v4)

```text
Static sites (GitHub Pages, no server, no secrets)
  Siralim Atlas             Root homepage           FE Field Guide / future apps
  public/api-config.json    api-config.json         api-config.json
              \                    |                    /
               v                   v                   v
                Cloudflare Worker "iru-api" (free plan, *.workers.dev)
   Public v4 API (D1-backed)               Legacy / auxiliary endpoints
   POST /v1/atlas/submissions              GET  /health, /
   GET  /v1/atlas/submissions?status=...   GET  /v1/atlas/votes?issues=...
   GET  /v1/atlas/submissions/{id}         GET  /v1/atlas/votes/{n}
   GET  /v1/atlas/pending                  GET  /v1/atlas/pending (legacy fallback)
   POST /v1/atlas/submissions/{id}/vote    GET  /v1/site/summary
   POST /v1/atlas/submissions/{id}/reaction POST /v1/site/hit
   GET  /v1/atlas/votes?ids=...            GET  /v1/site/stats
   GET  /v1/atlas/votes/summary?ids=...    GET  /v1/repos/:repo/releases
   GET  /v1/atlas/submissions/{id}/votes   GET  /v1/repos/:repo/issues[/:n]
   Admin /v1/admin/*  (Bearer ADMIN_TOKEN)
                                    |
                    +---------------+------------------+
                    v                                  v
        D1 database ATLAS_DB                 Workers KV IRU_KV
        source of truth:                     throttled read cache only:
        submissions, votes, reactions,       v1:atlas:submissions:pending
        rate_limits, cache_meta              v1:atlas:submissions:approved
                    |                        (+ legacy cache docs)
                    |                                  |
                    |                    GitHub REST API (legacy reads only)
                    |                    + raw.githubusercontent.com / Pages
                    |                    + optional GITHUB_TOKEN
                    v
        Cron Trigger "17 * * * *" (hourly at :17 UTC)
```

Design principles:

- **D1 is the source of truth** for v4 submissions, statuses, revisions, votes, reactions, rate limits and KV cache versions. Moderation runs through the admin API or the in-app Owner page; approving a submission publishes it live from the Worker (status PATCH `approved`, automatic slug if omitted, cache invalidation). The app overlays live approved builds over the committed `sharedBuilds.json` snapshot, so no static rebuild is required for live publishing; the owner pipeline can still export/commit local approved records and Shared shards when desired.
- **KV is a throttled read cache** for the public pending/approved/status feeds. Automatic KV writes are limited to at most once per cache key per `KV_WRITE_MIN_INTERVAL_MS` (10 minutes); admin status changes bump a cache version and invalidate the pending/approved feed caches, and `POST /v1/admin/rebuild-cache` forces writes. KV entries are retained for 30 days and serve as stale fallback.
- **Guests need no credentials; optional username accounts add cloud builds and owned edit revisions (Phase 1+2 deployed 2026-12-28; migrations `0002_accounts.sql` + `0003_submission_edits.sql` applied remotely; v4.4 prerequisite Worker `6a08371` removes auth/revision Turnstile enforcement and was deployed 2026-12-28 before the v4.4.0 frontend as version `de6fa98b-6499-4e07-a668-10284f4ec0df`).** There are no cookies, tracking, email or PII. Anonymous ballots are a random client token + an HMAC-signed server ballot ID. Only hashed IPs are used for rate-limit keys; the raw IP is used transiently for Turnstile verification. Accounts use bearer tokens only (see the accounts sections below).
- **Graceful degradation:** every endpoint returns JSON with `ok`; failures return bounded JSON errors. Atlas treats network/HTTP/shape failures as offline fallback and keeps the last snapshot/cache. The app never polls; cloud sync is event-driven (login, reconnect, manual Sync now; v5.0.0 release, 2027-01-01 — live — schedules auto-push as trailing 5 min idle / 30 min max wait with background triggers pull-only ≥5 min) with a single retry timer while changes are pending.
- **Security headers and CORS** are set on every response (see [Security, privacy and CORS](#security-privacy-and-cors)).

## Atlas accounts & cloud build sync (Workstream D Phase 1 — frontend)

> **Status:** the Worker-side accounts API and cloud-build endpoints are implemented in the `iru-api` repository (commit `4387a99`, additive D1 migration `migrations/0002_accounts.sql`) and **deployed to the live Worker** (2026-12-28, version `5b9008fa-62ab-4f8f-ad72-325b1771faec`, migration applied remotely). The Atlas frontend ships the complete typed client, sync engine and Account UI (`#/profile`) and is verified against mocked responses — no live API/D1 calls are made from tests. **The Worker repository's `README.md` ("Workstream D Phase 1 — accounts + cloud builds") is the source of truth for the backend contract**; this section mirrors the Atlas-facing contract and behavior.

Optional **username + password** accounts add per-user cloud builds to Atlas while guests keep local builds, share codes and anonymous submissions exactly as before. There is **no email or PII**, no cookies (GitHub Pages and `*.workers.dev` are cross-site, so every authenticated request uses `Authorization: Bearer <token>`), and all auth/`/v1/me` responses are `Cache-Control: no-store`.

### Backend contract used by Atlas

| Method | Path | Body / query | Success response |
| --- | --- | --- | --- |
| `POST` | `/v1/auth/register` | `{ username, password, displayName? }` (optional legacy `turnstileToken` ignored) | `201 { ok, token, expiresAt, user, recoveryCodes[10] }` |
| `POST` | `/v1/auth/login` | `{ username, password }` (optional legacy `turnstileToken` ignored) | `200 { ok, token, expiresAt, user }` |
| `POST` | `/v1/auth/logout` | Bearer, no body | `200 { ok, revoked }` (idempotent) |
| `POST` | `/v1/auth/recover` | `{ username, recoveryCode, newPassword }` (optional legacy `turnstileToken` ignored) | `200 { ok, token, expiresAt, user, recoveryCodes[10] }` (auto-login, all old sessions revoked) |
| `POST` | `/v1/auth/password` | Bearer `{ currentPassword, newPassword }` | `200 { ok, revokedOtherSessions }` |
| `GET` | `/v1/me` | Bearer | `200 { ok, user, usage, limits, global, daily }` |
| `GET` | `/v1/me/builds?since=<ISO\|ms>` | Bearer | `200 { ok, items, latestUpdatedAt, hasMore, nextSince }` (legacy route kept on `BACKUP_DB`) |
| `GET` | `/v1/me/builds/:id` | Bearer | `200 { ok, item }` |
| `PUT` | `/v1/me/builds/:id` | Bearer `{ title, build, meta?, baseVersion? }` | `201 { ok, created:true, item }` / `200 { ok, created:false, item }` |
| `DELETE` | `/v1/me/builds/:id` | Bearer optional `{ baseVersion }` / `?baseVersion=` | `200 { ok, alreadyDeleted, item }` (idempotent tombstone, 30-day trash) |
| `POST` | `/v1/me/builds/import` | Bearer `{ builds:[{ id, title, build, meta? }] }` | `200 { ok, created, skipped:[{ id, reason, server }], counts }` |
| `POST` | `/v1/me/backup/sync` | Bearer `{ since?, mutations?: [{ clientMutationId, op: put\|delete\|restore\|purge, buildId, baseVersion?, build?, meta?, title?, version?, fromTrash? }] }` | `200 { ok, results:[{ clientMutationId, status, ok, item?, server?, error?, restoredFrom? }], items, latestUpdatedAt, hasMore, nextSince, usage, limits, global, daily }` |
| `GET` | `/v1/me/backup/usage` | Bearer | `200 { ok, usage, limits, global, daily }` |
| `GET` | `/v1/me/builds/:id/versions` | Bearer | `200 { ok, buildId, currentVersion, deletedAt, items, count, limits: { maxVersionsPerBuild, versionCoalesceMinutes, maxHistoryBytes } }` |
| `GET` | `/v1/me/builds/:id/versions/:version` | Bearer | `200 { ok, item: { buildId, version, title, build, meta, sizeBytes, buildBytes, metaBytes, createdAt, updatedAt } }` |
| `POST` | `/v1/me/builds/:id/restore` | Bearer `{ clientMutationId, baseVersion, version? \| fromTrash?: true }` | `200 { ok, restored, restoredFrom, item }`; idempotent; `409 version_conflict` (+ `server`), `410 version_expired` |
| `GET` | `/v1/me/trash` | Bearer | `200 { ok, items, count }` (30-day trash metadata) |
| `GET` | `/v1/me/trash/:id` | Bearer | `200 { ok, item }` (metadata + build/meta) |
| `DELETE` | `/v1/me/trash/:id` | Bearer | `200 { ok, purged, alreadyPurged, item }` |

- **Auth:** usernames 3–24 `[A-Za-z0-9_]` (case-insensitive), passwords 8–128, optional display name ≤60, 10 single-use recovery codes `XXXX-XXXX-XXXX-XXXX` shown once after register/recover, 30-day bearer sessions. Register/login/recover do **not** require Turnstile: they remain protected by credential checks, PBKDF2-SHA256 (100k iterations), 80-bit single-use recovery codes and D1 rate limits (per-IP/username). Password change/logout/me/builds use the bearer token only.
- **Build items:** `{ id, title, build, meta, version, createdAt, updatedAt, deletedAt }`; tombstones keep metadata and clear `build`/`meta` to `null`. Ids are client-generated `[A-Za-z0-9_-]{8,64}` and scoped per user.
- **Limits (v4.8 free tier, Worker ≥ a802b02):** **150** active builds, **4 MiB** active build+meta JSON total, **256 KiB** per build, **32 KiB** meta, **16 MiB** total per account incl. **8 MiB** version history and **4 MiB** trash (30-day retention), **5** versions per build (15-minute coalesce), **500** tombstones, **10** mutations per sync, **200** daily write credits/account (put/restore 8, delete/purge 4) + **2,000** daily sync calls/account, global **60,000** write credits/day; soft pause **250 MiB**, hard fail-closed **300 MiB**; 120-character title; legacy import batches 1–50 items / ≤2 MiB. `GET /v1/me` limits may arrive as `maxBuilds`/`maxTotalBytes` or `maxActiveBuilds`/`maxActiveBytes` (Atlas accepts both).
- **Optimistic concurrency:** `PUT` without `baseVersion` creates; with `baseVersion` updates only when it matches the current version. Stale/missing-id create → `409 { ok:false, error:"version_conflict", server:<current item> }`; deleted ids cannot be resurrected. `DELETE` with stale `baseVersion` on an active row → `409 version_conflict` with the active `server`; repeated deletes return `alreadyDeleted:true`.
- **Import:** idempotent bulk upload for local device builds; existing ids are skipped with reason `exists`/`deleted` and the current `server` copy; duplicate ids in one request are reported; quota failures → `skipped.reason = "quota_exceeded"` or `409 build_quota_exceeded` / `413 storage_quota_exceeded`.
- **Errors:** `{ ok:false, error, message, fieldErrors?, retryAfter?, resetsAt?, server?, limits?, usage?, itemErrors?, global?, daily? }` with statuses `400/401/403/404/409/413/429/503`. Specific codes: `username_taken`, `invalid_credentials`, `invalid_recovery`, `invalid_password`, `account_disabled`, `version_conflict`, `build_quota_exceeded`, `storage_quota_exceeded`, `build_too_large`, `rate_limited`, **`sync_budget_exceeded`** (429 daily credits/sync calls), **`cloud_backup_paused`** (503 global pause/storage guard), `version_expired` (410), `trash_not_found`.
- **v4.8 sync semantics:** `POST /v1/me/backup/sync` applies mutations in order, replays idempotent `clientMutationId` results (so retries/reloads never duplicate), returns per-item results with the same status/error vocabulary as top-level errors, and then returns an incremental delta (`since`, `hasMore`/`nextSince`) plus `usage`, `limits`, `global` and `daily`. Stale `baseVersion` on put/delete/restore → per-item `409 version_conflict` with `server` (neither copy overwritten). Quota failures are per-item `409 build_quota_exceeded` / `413 storage_quota_exceeded` (scope active/history/trash/total/builds). Legacy `/v1/me/builds*` routes remain on `BACKUP_DB` with the raised limits/history/trash, lazy-copying legacy `ATLAS_DB` user builds on first access.
- **CORS/preflight:** methods include `PUT`; headers include `Content-Type, Accept, Authorization, X-Admin-Token, X-Ballot-Token`; `Cache-Control: no-store` on auth/me responses.

### Atlas frontend implementation

- **`src/lib/accountApi.ts`** — typed client for all endpoints above (`register`, `login`, `logout`, `recover`, `changePassword`, `me`, legacy build routes, plus v4.8 `backupSync`, `getBackupUsage`, `listBuildVersions`, `getBuildVersion`, `restoreBuild`, `listTrash`, `getTrashItem`, `purgeTrashItem`) using the shared `api-config.json` base URL and timeout wrapper from `iruApi`. Failures resolve to typed `{ ok:false, error, ... }` results (never throw); tokens are only sent as `Authorization: Bearer`, never logged or put in URLs. The **session store** lives at `siralim-atlas.iru.auth.v1` (`{ token, expiresAt, user }`): expired sessions are removed on load/prune, authenticated `401` responses clear the session **only** for explicit `invalid_session`/expired token codes (network/5xx/429/ambiguous 401s keep the stored session so transient failures never sign the user out), and `subscribeAuthSession` drives React state (plus cross-tab `storage` events and an expiry timer). Register/recover can defer persisting the session until the one-time recovery-codes step is confirmed.
- **`src/lib/cloudSync.ts`** — pure, testable sync engine + `createCloudSyncApi()` adapter. Sync state lives at `siralim-atlas.iru.cloudSync.v1` per account: cursor, per-build `{ version, hash, serverUpdatedAt, deleted, title }` map, conflicts, failed-build messages, `autoBackup` (`unset` / `enabled` / `local_only`), persisted `outbox` (`clientMutationId`, op put/delete/restore/purge), `pause` (budget/paused/quota + resetsAt/until), cached `usage`/`limits`/`global`/`daily`, `lastSyncedAt`. Both keys (auth + cloudSync, plus ballot tokens) sit under `siralim-atlas.iru.*` in localStorage, are excluded from slim backups (older backups filter them out on import), and are preserved by the Settings API cache clear (Delete everything clears them). Community API response caches (pending, votes, subvotes, submission detail) live in IndexedDB `siralim-atlas-cache` / `kv` under `siralim-atlas.iru.*` (memory fallback when IndexedDB is unavailable; never localStorage).
  - **One-time auto-backup opt-in (v4.8):** replaces the old `uploadPromptPending` prompt. On first sign-in for an account on a device the user chooses **Turn on automatic backup** (uploads ALL local builds and syncs every edit automatically) or **Local-only** (nothing uploads; can enable later); closing the modal = Local-only. The choice is remembered per account/device (`autoBackup` + `autoBackupDecidedAt`); legacy states migrate (`dismissed` → local_only, previously initialized → enabled).
  - **Batched outbox:** enabled auto-backup enqueues puts/deletes into the persisted outbox before sending; `POST /v1/me/backup/sync` sends ≤10 mutations / ≤2 MiB per request with stable `clientMutationId`s (replay-safe across reloads/retries), then pulls the incremental delta (`since`, `hasMore`/`nextSince`) and merges. Explicit restores/purges and conflict resolutions also go through the outbox.
  - **v5.0.0 cadence + hash skip (release 2027-01-01; live: Worker `3b951e37`, frontend 5.0.0 `gh-pages` `0251fd1` / bundle `assets/index-Xr2p2_kN.js`):** auto-push runs on a trailing **5 min idle / 30 min max wait** timer (local saves still commit instantly via journal/IDB), persists dirty-since/last-edit/last-pull in `siralim-atlas.iru.cloudSync.v1`, skips unchanged builds via the server meta hash (`unchanged: true`, no version bump), and makes background mount/visibility/online/pause-expiry triggers **pull-only** (≥5 min pull interval). Manual **Sync now**, enabling auto-backup and restores flush immediately; the Account card copy states the 5 min/30 min timing honestly without "Saved on this device"/"this device" phrasing.
  - **Pauses & retries:** 429 `sync_budget_exceeded` pauses auto-retry until `resetsAt`/`retryAfter`; 503 `cloud_backup_paused`/global pause or quota 409/413 sets a paused/quota state. Local edits keep saving and queued intents replay after reset; exponential backoff retries retryable network/5xx failures and online/visibility events retrigger when not paused.
  - **Pull/merge/conflicts:** clean local builds receive remote updates/tombstones; diverged copies (local edits + remote changes, unknown id with different content, remote tombstone vs local build, local deletion vs remote edit) become **conflicts** instead of overwriting. Identical content adopts the server version silently. `use_server` applies the cloud copy (or removes local for a tombstone); `keep_local` uploads local with the server's current `baseVersion` (remote tombstone → keeps local under a new id; local deletion → deletes remote); `duplicate_local` applies the server copy under the original id and saves local as a new build.
  - **Versions & trash:** Account restores historical versions (`POST /v1/me/builds/:id/restore` semantics via outbox, current cloud version saved as history, 409 conflict resend/use-server) or trash items (30-day retention, restore or purge forever). **Logout** clears the session and stops timers/sync immediately; local builds are untouched.
- **`src/features/account/`** — `#/profile` route (alias `/account` → `/profile`): signed-out **Sign in / Create account** tabs without any Turnstile widget or external verification script, client + server field errors, **recovery-codes step** (10 codes, copy all / download `.txt`, confirm-saved checkbox before the session is persisted), and **Recover account** flow (single-use code + new password). Signed-in dashboard shows profile, sync status (last synced, pending changes, outbox, paused notice, conflicts, retryable/offline errors), **Sync now**, auto-backup opt-in/local-only card with **Turn on automatic backup**/**Switch to local-only**, conflict cards with the three resolutions, **usage vs limits** bars + daily credits (`200/day` credits, `2,000/day` sync calls) from `/v1/me`/`/v1/me/backup/usage`, **Cloud version history** (last 5, preview, Restore confirm, 409 conflict resend/use-server), **Cloud trash** (countdown, Restore, Delete forever), local-only list with per-build/all upload, change password, and Log out. `CloudSyncProvider` shows the opt-in modal on non-profile routes when `autoBackup === 'unset'` and a conflict modal outside `/profile`; no legacy upload-prompt modal remains. (Account flows are unchanged in v4.12.0/v4.13.0.)
- **Top bar + Settings:** compact Account button (signed out: **Sign in**; signed in: lucide User icon — initials remain in the menu; v4.11.0 showed initials avatar) opens a menu with **Profile & sync / Sync now / Log out**. The topbar right order is **Saved chip → Shortcuts → Account → Settings** (no Jobs button; single topbar Saved chip); `Settings → Account & sync` (`?section=account`, in the Data rail) shows status and links to `/profile` and Storage & backup; `Settings → Storage & backup` uses the numbered flow — Storage Health overview (7 tiles incl. cloud status/usage/paused notice/local save statuses/journal/protection/snapshots/export reminder) → 1 On this device → 2 Backup & restore (Export now/Import backup + cloud card) → 3 Browser storage & cleanup (browser estimate + honest Protected status, Free space safely, Clear optimizer data; meter + 16-row table under collapsed Advanced storage details) → 4 Install as an app → Danger zone. Persistent storage is requested automatically on boot plus limited retries after first interaction/first saved build (no manual storage-protection button; legacy `persistAsked` marker diagnostics only). Topbar **`.topbar-save-chip`** (`[data-save-chip]`) opens Storage Health; since v4.13.0 it renders icon-only at all widths (28px desktop / 40px mobile, 6px state-colored dot, no visible label, status in aria-label/InfoTip; v4.12.0 hid a text label at ≤720px). No footer Data/Settings links were added.

### Tests & deploy note

- Atlas unit coverage (consolidated Vitest files under `src/`) covers account API request/response mapping, errors/timeouts, session expiry/401 clearing, cloud sync pull merge, conflict detection, batched outbox/idempotent replay, pause/reset handling, versions/trash restore/409 conflicts, quota/offline failures, sync engine adapter routing and all conflict resolutions. Playwright verification uses route-intercepted `/v1/auth/*`, `/v1/me/*` and `/api-config.json` mocks with zero live calls.
- Accounts are live on the v4.3.0 Worker (Phase 1 `4387a99` + Phase 2 `65a1d2a`, migrations `0002_accounts.sql`/`0003_submission_edits.sql` applied 2026-12-28). **v4.8 cloud backup (`a802b02` + `48caed1`, `BACKUP_DB`, `migrations_backup/0001_cloud_backup.sql`) was deployed 2026-12-29** as version `c5fc760b-0b71-4cff-9bea-c04a261fa7c6` before the v4.8.0 frontend; no static asset/secret changes were needed beyond the already-shipped `api-config.json`.

## Owned submissions & edit revisions (Workstream D Phase 2 - frontend)

> **Status:** the Worker-side owned-submission and edit-revision API is implemented in `iru-api` (commit `65a1d2a`, additive migration `migrations/0003_submission_edits.sql`) and **deployed to the live Worker** (2026-12-28, version `5b9008fa-62ab-4f8f-ad72-325b1771faec`) with the remote D1 migration applied. The Atlas frontend ships the typed client, My submissions panel, edit/revision submit flow and Owner Pending edits review against the contract below; verification uses mocked responses only. The Worker repo's `README.md` ("Workstream D Phase 2") is the source of truth.

Locked behavior: guests keep anonymous submissions; signed-in submissions are owned by the session user and can be edited later; pending/in-review revisions never touch the live submission, feeds or caches; the Owner console approves/requests changes/declines; approved edits replace the live build **in place** keeping the same id, slug, created_at and votes.

### Backend contract used by Atlas

| Method | Path | Auth | Body / query | Success response |
| --- | --- | --- | --- | --- |
| `POST` | `/v1/atlas/submissions` | optional Bearer session | `{ build, meta, turnstileToken }` | Guest (no header) stays anonymous; valid session sets `owner_user_id`; invalid/expired bearer → `401 invalid_session` (never stored as guest) |
| `GET` | `/v1/me/submissions?limit=&offset=` | Bearer | optional paging | `200 { ok, submissions:[{ id, title, status, slug, reviewerNote, approvedAt, createdAt, updatedAt, revisionNumber, openRevision, latestRevision }], count, hasMore, limit, offset }` |
| `GET` | `/v1/me/submissions/:id` | Bearer | none | `200 { ok, submission:{ live fields + build/meta/extras/tags/evidence/revisionHistory/openRevision }, revisions:[newest-first full revisions] }`; non-owner/guest `404` |
| `POST` | `/v1/me/submissions/:id/revisions` | Bearer | `{ build, title?, credit?, era?, summary?, strategy?, extras?, tags?, evidence? }` (optional legacy `turnstileToken` ignored) | `201 { ok, revision }`; `409 open_revision_exists` (+ `openRevision`); `422 content_rejected`; `429` + `Retry-After`; `400 invalid_revision` + `fieldErrors`; build ≤128 KiB, body ≤176 KiB |
| `GET` | `/v1/admin/revision-queue?limit=&offset=` | Admin Bearer / `X-Admin-Token` | optional paging | `200 { ok, generatedAt, counts:{ pending, in_review, review, approved, needs_changes, declined, superseded, held, all }, revisions:[summary + preview + submission], count, limit, offset }` (open revisions only) |
| `GET` | `/v1/admin/revisions/:id` | Admin | none | `200 { ok, generatedAt, revision(full build/evidence), submission(live admin detail), revisionHistory, revisions }` |
| `PATCH` | `/v1/admin/revisions/:id` | Admin | `{ status:"approved"\|"needs_changes"\|"declined", note?, reviewer? }` | `200 { ok, published, revision, submission? }`; approval updates the live row in place and invalidates caches; `409 duplicate_build_hash` / `409 revision_not_open`; needs_changes/declined require a note and leave the live build untouched |

### Atlas frontend implementation

- **Auth-aware Submit (`src/lib/revisionApi.ts`, `src/features/submit/SubmitPage.tsx`):** `submitAtlasSubmissionAuthed` reuses the Phase 1 session store and adds `Authorization: Bearer <session>` only when signed in (guests stay anonymous; a rejected/expired bearer clears the local session and returns `invalid_session` instead of falling back to guest). The Submit page shows signed-in/guest ownership copy, preserves validation/draft/receipt behavior, renders Turnstile only for new submissions (not revision mode), and the success view links to My submissions.
- **My submissions (`src/features/account/MySubmissionsPanel.tsx`, `AccountPage.tsx`):** the signed-in `#/profile` page lists owned submissions from `GET /v1/me/submissions` with truthful status chips (`Pending` / `In review` / `Approved` / `Needs changes` / `Declined`), revision number, live slug, timestamps, reviewer notes, open-revision status/notes, latest-revision notes, Refresh, Load more, empty/error/loading states, **View live** (approved slug → `/shared/:slug`), **Edit build** and **New submission**. Mobile layouts stack with no horizontal overflow.
- **Edit build (`MySubmissionsPanel.tsx`, `SubmitPage.tsx`, `revisionApi.ts`):** **Edit build** fetches `GET /v1/me/submissions/:id`, picks the base (open revision → newest needs_changes/declined revision → live row), clones the build into the local build store (or reuses the linked local copy stored under `siralim-atlas.submissions.edits.v1`), seeds the per-build Submit draft from the submission fields, and opens `/build/:buildId/submit?revision=<submissionId>` with the banner "Editing submission … — changes are a revision until approved" + Open in Workbench / My submissions links. The Describe/Preview/Submit steps reuse the existing form; Submit posts to `POST /v1/me/submissions/:id/revisions` with the canonical build, metadata, `extras` (null clears removed optional fields), tags and evidence (authenticated owner flow, no Turnstile widget/token required), and **never writes a local submission receipt**. While an open revision exists the page shows its status/note and disables Submit revision with an explanation; `409 open_revision_exists` and `409 revision_not_open`/`revision_conflict` are handled; after needs_changes/declined the user can edit and submit a fresh revision. Success shows "Revision vN pending review" with links to My submissions / keep editing / view live.
- **Owner Pending edits (`src/features/owner/OwnerPage.tsx`, `ownerApi.ts`, `src/lib/submissionDiff.ts`):** the Owner console adds a **Pending edits** section tab with open counts (pending/in review/held/open), a refreshable revision queue (title, live title/slug, live status, owner username when provided, revision number, status/held pills, timestamps), and a detail pane from `GET /v1/admin/revisions/:id`. The structured diff (`diffSubmissionRevision`) compares live → proposed across Title/Credit/Era/Summary/Strategy/Tags/extras (turn order, macros commentary, stat priorities, matchups, weakness, when to use, gate, mandatory, anointment/relic notes, changelog, content warnings, realm depth, experimental, planner/source links)/Simulated evidence, party creatures (primary/fusion/specialization), innate/fused/artifact traits, artifacts (type, tier/extra upgrade, stat/trick materials, spell), netherstones (enabled, rarity, traits, spells, extra gem slots, note), spell gems, relics, cards, guilds, perks/anointments, personality, gem slot bonus, slot/item/build notes and macros; unchanged revisions show "No changes between the live build and this revision." Actions: **Approve revision** (optional note, confirm modal, PATCH `approved`), **Request changes** (note required, PATCH `needs_changes`), **Decline revision** (note required, PATCH `declined`); responses refresh the queue/detail and invalidate local pending/submission caches, with notices stating live updated in place vs live build unchanged. `409 duplicate_build_hash` / `409 revision_not_open` errors surface clearly and refresh state. The existing submission queue/detail/stats/approve/decline/delete/merge/rebuild-cache flows are unchanged.
- **Tests & deploy note:** unit coverage (consolidated Vitest files under `src/`) covers revision API mapping, submission diff, My submissions, Owner revisions and Submit flows; mocked Playwright covers signed-in Bearer submit, guest anonymous submit, My submissions → Edit → clone/seed → revision POST (no receipt), open-revision lock, Owner queue → diff → approve/needs_changes note validation, 390px overflow and zero external requests. Phase 2 is live: `migrations/0003_submission_edits.sql` (and `0002_accounts.sql` for Phase 1) were applied remotely and Worker commit `65a1d2a` was deployed on 2026-12-28 (`/v1/me/submissions*` and `/v1/admin/revision*` live).

## Community videos (v5.0.0 release, 2027-01-01 — live: Worker `3b951e37` / version `064fe230-75bb-4d4a-83d5-fc4fbad87266`, frontend 5.0.0 `gh-pages` `0251fd1dc3e8be24da3c09aba8f64582f21d219a` / bundle `assets/index-Xr2p2_kN.js`, main release commit `ff67c9d`)

> **Status:** the `iru-api` repo additive `ATLAS_DB` migrations `migrations/0004_videos.sql` and `migrations/0005_seed_videos.sql` plus the endpoints below are **live**: migrations applied remotely 2027-01-01 (`videos` table 18 rows, no pending migrations), Worker deployed as `3b951e37` / version `064fe230-75bb-4d4a-83d5-fc4fbad87266` (`GET /v1/videos` 200 `ok:true` with 18 videos newest-first; `GET /v1/admin/videos` and `POST /v1/videos/:id/flag` 401 without credentials). `BACKUP_DB` stays cloud-backup-only. The frontend 5.0.0 is live (released 2027-01-01; `gh-pages` `0251fd1dc3e8be24da3c09aba8f64582f21d219a`, main release commit `ff67c9d`, bundle `assets/index-Xr2p2_kN.js`; local smoke 30/30 in 534.1 s, live smoke 30/30 in 552.0 s; previous live frontend v4.13.0 was `d656aaa` + `assets/index-Dv8QAEc2.js`). The Atlas frontend uses live Worker videos with the static curated fallback `public/data/videos.json` (18 approved real Siralim Ultimate videos; see [DATA.md](DATA.md)) when the live feed is unavailable, showing a **Curated fallback** badge; public reads are hidden/deferred and show an honest empty state when no videos exist.

- **Curation policy:** owner-curated only (no public posting form), YouTube only, Siralim Ultimate only, any Siralim community creator. Five categories in fixed order with DB values: **Guides** (`guides`), **Builds & Combos** (`builds`), **Runs & Boss Fights** (`runs`), **News & Trailers** (`news`), **Community** (`community`). The official Thylacine Studios trailer is tagged **Official**.
- **`ATLAS_DB` schema (applied remotely 2027-01-01):** `videos` — `id` (PK, 11-char YouTube video ID), `title`, `creator`, `creator_url`, `description`, `category` (`CHECK` in the five values), `duration_seconds`, `recorded_on`, `tags` (JSON), `created_at`, `updated_at`; `video_flags` — flags with `UNIQUE(video_id, account_id)` (one flag per account/video, upsert). `0005_seed_videos.sql` idempotently seeds the same 18 videos with `INSERT OR IGNORE`.
- **Public endpoints:**
  - `GET /v1/videos` — public list, KV-cached (invalidated on admin writes), sorted `recorded_on DESC` (nulls last), `created_at DESC`. Items use camelCase `id, title, creator, creatorUrl, description, category, durationSeconds, recordedOn, tags, addedAt, updatedAt` plus additive `generatedAt/cached/stale/ttlSeconds` cache metadata. No flag counts are exposed.
  - `POST /v1/videos/:id/flag` — signed-in bearer (`Authorization: Bearer`), body `{ reason, note? }` with reasons `outdated`, `wrong-metadata`, `broken-link`, `other` and optional note ≤500 chars; upserts one flag per account/video; rate limits **10 / 10 min + 40 / day per account** and **60 / 10 min + 200 / day per IP**; `404` for a missing video; no public flag counts.
- **Admin endpoints** (`ADMIN_TOKEN` as `Authorization: Bearer` or `X-Admin-Token`, `Cache-Control: no-store`):
  - `GET /v1/admin/videos` — public shape + flags (each with `accountName`, `createdAt`).
  - `POST /v1/admin/videos` — accepts `youtubeId` > `url` > `youtubeUrl` (precedence); category required; server-side YouTube oEmbed autofill with timeout for missing title/creator/creatorUrl metadata.
  - `PATCH /v1/admin/videos/:id` — partial update; `null` for cleared `creatorUrl`/`durationSeconds`/`recordedOn` stores `null`, `description: null` stores `''`, `tags: []` clears tags.
  - `DELETE /v1/admin/videos/:id` — deletes the video and cascades its flags.
  - `DELETE /v1/admin/video-flags/:flagId` — resolves/removes one flag.
- **Field limits:** title ≤200, creator ≤100, description ≤2000, tags ≤12 × 32 chars, flag note ≤500, `durationSeconds` 0–86400, `recordedOn` strict `YYYY-MM-DD`.
- **Atlas surfaces (v5.0.0 release, 2027-01-01; live, Worker + frontend):** homepage Videos section between Community builds and Codex gallery, `#/videos` hub (`?category=` deep link), `#/videos/watch/:videoId` watch page, and the in-app Owner `#/owner` **Videos** tab (list with flags, create from YouTube URL with server oEmbed autofill, edit, delete confirm, resolve flags). Cards use real YouTube thumbnails (`https://i.ytimg.com/vi/<id>/hqdefault.jpg`, obsidian play placeholder on error) and click-to-play swapping to `https://www.youtube-nocookie.com/embed/<id>?autoplay=1&rel=0` only after a click (no iframe/autoplay on load). Topbar/nav/footer are unchanged. Local Worker tests: **270/270 across 9 files** + typecheck (live Worker `3b951e37`).

## D1 schema (`migrations/0001_init.sql`; additive `0002_accounts.sql` + `0003_submission_edits.sql`, applied remotely 2026-12-28; `0004_videos.sql` + `0005_seed_videos.sql` applied remotely 2027-01-01 for v5.0.0)

| Table | Purpose / key columns |
| --- | --- |
| `submissions` | One row per submitted build: `id` (PK), `build_hash` (unique), `build_json`, `title`, `credit`, `era`, `summary`, `strategy`, `extras_json` (tags/commentary/optional fields), `tags_json`, `evidence_json`; `status` (`pending` / `in_review` / `approved` / `needs_changes` / `declined`), `revision_number`, `supersedes`, `revision_history_json`, `reviewer_note`, `reviewer`, `reviewed_at`, `approved_at`, `held` (0/1), `filter_reason_codes`, `slug`; `created_at`, `updated_at` |
| `votes` | Composite primary key `(submission_id, ballot_id)`; `value` (`up` / `down`), timestamps. One ballot per submission per ballot id; changing/removing updates/deletes the row |
| `reactions` | Composite primary key `(submission_id, ballot_id)`; one optional emoji reaction per ballot (`heart`, `laugh`, `hooray`, `confused`, `rocket`, `eyes`) |
| `rate_limits` | Hashed-key fixed-window counters (submit attempts, vote mutations, first-ballot attempts, ballot mutations) |
| `cache_meta` | Cache version/generation markers used to invalidate pending/approved KV feed caches on writes and admin rebuilds |

Builds, metadata and optional commentary are stored as compact JSON on the submission row; public feeds return only a bounded preview and aggregate vote counts, never complete builds or admin-only fields. `DELETE /v1/admin/submissions/{id}` removes a submission with its votes/reactions. Merge copies votes/reactions into a target and deletes the source.

## Backup D1 schema (`BACKUP_DB`, `migrations_backup/0001_cloud_backup.sql` — v4.8 live, applied 2026-12-29; `0002_backup_dedupe.sql` — v5.0.0, applied remotely 2027-01-01)

`BACKUP_DB` is a second free Cloudflare D1 database (`iru-api-backups`, id `a1b17f78-8549-4f83-86ab-5f61ab149d20`) binding, isolated from `ATLAS_DB` (2 of 10 free D1 databases). `wrangler.toml` binds the production `database_id` (commit `48caed1`); `migrations_backup/0001_cloud_backup.sql` was applied remotely before the v4.8.0 frontend deploy. Tables: `backup_builds` (active builds + 30-day trash + 500 tiny tombstones keyed `(user_id, id)` with `build_json`/`meta_json`/bytes/version/timestamps/`trash_expires_at`), `backup_versions` (per-build version history, newest 5, 15-minute coalesce, bytes), `backup_mutations` (idempotent `clientMutationId` results with TTL), `backup_accounts` (per-account daily credits/sync calls), `backup_meta` (global daily credits and total bytes; soft pause 250 MiB, hard fail-closed 300 MiB). Legacy `ATLAS_DB` `user_builds` rows lazy-copy into `BACKUP_DB` on first access; legacy `/v1/me/builds*` endpoints stay available on `BACKUP_DB` with the raised limits, versions and trash.

**v5.0.0 backup dedupe + cadence (release 2027-01-01; live: Worker `3b951e37` / version `064fe230-75bb-4d4a-83d5-fc4fbad87266`; frontend 5.0.0 `gh-pages` `0251fd1` / bundle `assets/index-Xr2p2_kN.js`; `BACKUP_DB` stays cloud-backup-only):** `migrations_backup/0002_backup_dedupe.sql` adds nullable `backup_builds.content_hash` (no backfill, no index; applied to `BACKUP_DB` remotely 2027-01-01, `backup_builds.content_hash` verified present). The Worker computes a canonical SHA-256 hash of `[title, build, meta]`: an unchanged `put` returns `unchanged: true` with **0 credits / 0 mutation writes** and no version bump; a coalesced update costs **2 credits** (was 8); failed non-writes are free; account sync-call+credits accounting uses a combined UPDATE; the global budget charges full weight; legacy `/v1/me/builds*` refunds no-op/coalesce/conflict cases; response fields are additive and old v4.13 clients remain compatible. All free-tier limits and prices for create/restore (8) and delete/purge (4) are unchanged. The v5 frontend schedules auto-push as trailing **5 min idle / 30 min max wait** (local saves stay instant via journal/IDB), persists dirty-since/last-edit/last-pull, skips unchanged builds via the server meta hash, treats background mount/visibility/online/pause-expiry triggers as **pull-only** (≥5 min pull interval), and flushes immediately on manual **Sync now**/enable/restore; batched outbox replay/backoff and Web Lock + BroadcastChannel refresh are unchanged. Local Worker tests: **270/270 across 9 files** + typecheck (live Worker `3b951e37`).

## Public v4 endpoints

All POST/PATCH bodies are JSON; content-type is validated for JSON bodies. Request-size caps: submit body **160 KB** (`build` ≤ 131,072 bytes), admin PATCH body 64 KB, vote body 4 KB. Unknown paths return `404` JSON; wrong methods return `405` with `Allow`; `OPTIONS` preflight returns `204`.

### `POST /v1/atlas/submissions`

Submit a build. Body: `{ "build": {...}, "meta": { ... }, "turnstileToken": "..." }`.

- **`meta`** (strict key allowlist): required `title`, `credit`, `era`/`stage` (`story` RD 1–64, `post-story` RD 65+, `gotg` RD 240+, `guilds` RD 415+), `summary`, `strategy`; optional `turnOrder`, `macros`, `statPriorities`, `matchups`, `weakness`, `whenToUse`, `gate`, `mandatory`, `anointNotes`, `relicNotes`, `changelog`, `contentWarnings` (≤10 × 200 chars), `tags` (≤4 × 40 chars, unique), `realmDepth`/`rd` (integer 1–600), `experimental` (boolean), `plannerUrl`/`sourceUrl` (http(s) ≤ 500 chars), `specName` (≤80), `supersedes` (approved slug or `sub_…` ≤120), and additional documented format-v2 commentary fields. Unknown meta keys are rejected. Length/range rules match [SUBMISSIONS.md](../SUBMISSIONS.md#metadata-limits).
- **`build`**: canonical Atlas build JSON for a party of **1–6** slots (empty slots pristine). The handler performs **structural/schema validation only** — shape, types, key allowlists, bounded lengths, 1–6 slots, and `specializationId` present as `null` or a non-empty string ≤120 chars. Siralim build-rule blockers/warnings (duplicate signature creatures, over-capacity gems, invalid fusions, bad relic/artifact/trait ids, no-spec builds, etc.) are accepted and the full build is stored intact for owner/reviewer triage; the owner pipeline still re-validates strictly before publishing.
- **Turnstile:** if `TURNSTILE_SECRET` is not configured → **503 `turnstile_unavailable`**. The token is verified server-side with Turnstile `siteverify`; a missing/invalid token → **403 `turnstile_failed`**.
- **Rate limits:** hashed client IP, 10 submit attempts per 10 minutes and 60/day. Exceeding → `429` with a rate-limit error.
- **Duplicate:** unique `build_hash`; duplicate → **409 `duplicate_submission`**.
- **Deterministic content filter** (`src/filter.ts`, no AI/network): scans all public free-text fields. Severe reasons (`lexicon_match`, `excessive_links`, `contact_spam`) → **422 `content_rejected`** with a generic message that never echoes matched terms. Suspicious reasons → stored with status **`in_review`**, `held = 1` and admin-only `filter_reason_codes`. Clean → status **`pending`**. Reason codes are never returned publicly.
- **Success:** `201` `{ ok: true, submission: detail }` where `detail` is the public submission shape (below). A revision addressed with `supersedes` links to the previous submission and carries the incremented `revision_number`; the stored revision history is maintained for later approval.

### `GET /v1/atlas/submissions?status=approved|in_review|pending|declined|needs_changes`

Truthful status-filtered public feed (deployed commit `0cb6bdd`). `/v1/atlas/approved` remains an alias for `status=approved`.

- `status=approved`: full published approved Shared builds (slug/build/votes/evidence/reviewer fields), newest first, limit 100, read through KV cache `v1:atlas:submissions:approved` (D1 read-through; stale fallback on D1 failure). **This is the live Shared feed used by the app** (merged ahead of the committed `sharedBuilds.json` snapshot). Approved records become visible as soon as the admin PATCH commits and caches are invalidated.
- `status=in_review` (or `pending`): preview-only pending + in-review rows in the same shape as `/v1/atlas/pending` (no full builds, no filter reason codes, no held flag).
- `status=declined` and `status=needs_changes`: public rows for that status only (with reviewer note where public), never mixed into In review.
- Unknown status → `400`; `pending` remains accepted. The Worker keeps all status feeds for admin/legacy use, but **v4.4 Atlas public Shared is approved-only** (`status=approved` + id-based votes; no public status segments or pending/declined rows; local receipts live on the Shared toolbar and Profile).

### `GET /v1/atlas/submissions/{id}`

Public submission detail by submission id or slug. Includes status, title/meta, build, preview/party, aggregate votes, revision fields and reviewer note; **excludes** `filterReasonCodes`, `held`, and any admin-only data. Not found → `404 submission_not_found`. Used for receipt sync (status/note/slug) and pending/revision pages.

### `GET /v1/atlas/pending`

Public aggregate-only feed of pending + in-review submissions, newest first, limit 100. Reads through `v1:atlas:submissions:pending` KV cache; supports `?refresh=1`. Rows contain preview metadata (title, credit, spec, stage, summary, strategy/commentary excerpts, tags, party count/party), status, aggregate votes and timestamps — **no full builds, no filter reason codes, no held flag**. Cached data is served with `stale: true` on upstream failure. (When no D1 binding is present, the same path falls back to the legacy GitHub pending behavior described below.)

### Voting and reactions

- **`POST /v1/atlas/submissions/{id}/vote`** — body `{ "vote": "up" | "down" | null, "reaction"?: "heart" | "laugh" | "hooray" | "confused" | "rocket" | "eyes" | null, "ballotToken"?: "...", "turnstileToken"?: "..." }`. Only `pending`, `in_review` and `approved` submissions are votable; other statuses → `409`. Vote `null` removes the vote; `reaction` (if present) sets/clears the optional single reaction. One vote and one reaction per ballot per submission, aggregate counts only. Returns `{ ok, id, ballotToken, newBallot?, votes, ballot }`.
  - **First ballot:** requires a valid Turnstile token (503/403 as above) and creates a new ballot id. The Atlas Shared page renders the widget only while live voting is available with no ballot token (interaction-only appearance; snapshot/declined/read-only pages never load it). The Worker returns an **HMAC-SHA256 ballot token** `v1.<16-byte hex ballot id>.<sig>` signed with `BALLOT_SECRET` (falling back to `ADMIN_TOKEN`, then `TURNSTILE_SECRET`). Invalid/malformed token → `401 invalid_ballot`.
  - **Rate limits:** vote mutations 120/hour per IP; first-ballot attempts 10/10 min + 30/day per IP and 60/hour per ballot (hashed keys).
- **`POST /v1/atlas/submissions/{id}/reaction`** — same handler in reaction mode; requires at least a `reaction` value. Aliases: `/votes…`, `/reaction(s)` action paths.
- **`GET /v1/atlas/votes?ids={id1},{id2}`** (max 100 ids; id or slug; optional `ballotToken` query or `X-Ballot-Token` header to include the caller's own ballot state). Legacy `?issues=12,34` remains supported for GitHub issue reactions.
- **`GET /v1/atlas/votes/summary?ids=…`** — aggregate vote/reaction summary (counts + net/total) for multiple submissions.
- **`GET /v1/atlas/submissions/{id}/votes`** — single submission aggregate summary + caller ballot state when a valid token is supplied.
- Vote summary shape: `{ up, down, heart, laugh, hooray, confused, rocket, eyes, total, net }` plus per-ballot state where requested. `net = up - down`; `total` sums all eight values. Comments are never read.

### `GET /health` and `GET /`

`GET /health` returns service and feature status, e.g. `{ "ok": true, "service": "iru-api", "version": "1.0.0", "repo": "IrulanSB/siralim-atlas", "cacheTtlSeconds": 3600, "kvRetentionSeconds": 2592000, "time": "...", "atlasDb": true, "turnstileRequired": true, "turnstileSiteKey": "0x4AAAAAAG9UkVAenfInN-2U" }`. `GET /` returns service info, `allowedRepos` and an endpoint index.

## Admin endpoints

All `/v1/admin/*` routes require `Authorization: Bearer <ADMIN_TOKEN>` (or `X-Admin-Token`). The token is compared in constant time using SHA-256 digests and an XOR loop. If `ADMIN_TOKEN` is unset → `503 admin_unavailable`; wrong/missing token → `401 unauthorized` with `WWW-Authenticate: Bearer`. **Repeated failed admin authorization attempts are rate-limited** (`429 rate_limited` with `Retry-After` / `retryAfter`); the in-app Owner page and local fallback console surface the retry delay. Tokens are never logged, echoed or stored.

| Method | Path | Behavior |
| --- | --- | --- |
| `GET` | `/v1/admin/queue?status=pending\|in_review\|held\|needs_changes\|declined\|approved\|all&limit=&offset=` | Returns `counts` + `submissions`. Default status `all`; limit default 50, max 200; `status=held` selects `held=1` rows. Each row includes submission metadata/preview/status/revision/supersedes/held/reason-code summary. Queue status tabs in the Owner page show **In review** (pending + in_review), **Approved**, **Declined**, **Needs changes** and **All** |
| `GET` | `/v1/admin/submissions/{id}` | Full admin detail: build, meta, extras, aggregate votes, `held`, `filterReasonCodes`, reviewer fields, revision history. By id or slug |
| `PATCH` | `/v1/admin/submissions/{id}` | Allowed keys: `status`, `title`, `reviewer_note`/`reviewerNote`, `reviewer`, `slug`, `evidence`, `revision_number`/`revisionNumber`, `revision_history`/`revisionHistory`, `supersedes`, `held`, `filter_reason_codes`/`filterReasonCodes`, `clear_filter_reasons`. Validates lengths (note ≤1000, reviewer ≤80 single line, slug kebab ≤80, evidence ≤8192 bytes, revision history ≤20 entries / 8192 bytes, supersedes slug or `sub_…` ≤120). **Status `approved` publishes the build live** (commit `023eea8`/`199ebb3`): the Worker creates/validates the approved record, **generates a slug from the title when blank** (or validates a supplied slug; collisions rejected), sets `approved_at`/`reviewed_at`, clears `held`, and **invalidates the pending/approved feed caches**. Optional title/note/reviewer fields are applied in the same PATCH. `needs_changes`/`declined` clear `held`, set `reviewed_at` and invalidate caches |
| `DELETE` | `/v1/admin/submissions/{id}` | Deletes votes/reactions and the submission (also removes live approved visibility) |
| `POST` | `/v1/admin/submissions/{id}/merge` | `{ "targetId": "..." }` merges the path submission into the target (also accepts `{ sourceId }` / `{ into }` forms); copies votes/reactions with `INSERT OR IGNORE` and deletes the source; self-merge rejected |
| `POST` | `/v1/admin/rebuild-cache` | Forces pending + approved KV cache writes; returns `{ ok, kvWrites, counts, sizes }` |
| `GET` | `/v1/admin/stats` | Aggregate submission/status/vote stats (live D1 counts) |

Aliases: `/v1/admin/submissions` (queue list), admin detail by slug. The in-app Owner page and owner pipeline use these endpoints; see [SUBMISSIONS.md](../SUBMISSIONS.md#owner-pipeline).

**Live D1 status note:** the held sample submission in the live `iru-api-atlas` D1 database was **declined by the owner** through the current flow. Live status counts/feeds reflect D1 (approved/pending/in-review/declined/needs_changes), so the sample is no longer part of the active held/in-review queue and does not appear as approved. Queue/stats counts are live values, not static totals.

### Owner page (`#/owner`, primary) and local fallback console

**Primary flow (v4.3.0+, live v5.0.0):** the in-app **Owner** page at `#/owner` (footer **Owner** link; footer is GitHub + Owner only) is the main moderation surface. It runs entirely in the browser against the same `/v1/admin/*` API:

- The owner enters their Worker **`ADMIN_TOKEN`** **once**; it is sent only as `Authorization: Bearer` to the configured `iru-api` base URL and kept privately on that browser (session-only by default, optional **Remember on this browser** opt-in). **Lock** clears it. The token is never bundled in the app. The page copy is trimmed to concise action/confirmation text and no longer exposes local token-file paths, environment details or public-site/storage-mechanics hints.
- Queue tabs **In review / Approved / Declined / Needs changes / All** with counts; detail separates public submission fields from admin-only fields (held flag, filter reason codes, reviewer fields) and shows the deterministic Simulated evidence.
- **Approve & publish** PATCHes `status: "approved"` (optional title/slug tweak; blank slug is generated/validated by the Worker) — the Worker publishes live and invalidates caches, so **no terminal, local commit, push or deploy is required**. **Decline** / **Needs changes** require a reviewer note; **Delete**, **Merge duplicate** and **Rebuild cache** are available with confirmations. `401` locks the page and asks to re-enter the token; `429` surfaces the retry delay.
- The app merges live approved builds over the committed snapshot, so approved builds appear in Shared immediately after refresh/invalidation. **Videos tab (v5.0.0 release, 2027-01-01; live):** the Owner page also has a **Videos** tab backed by the live admin video endpoints above (list with flags, create from YouTube URL with oEmbed autofill, edit, delete confirm, resolve flags).

**Local fallback console:** the Node server in [tools/owner-console/README.md](../tools/owner-console/README.md) (`npm run owner-console` → `http://127.0.0.1:8788/`, Node 18+, zero dependencies, loopback-only, never built or deployed) remains available as an offline/fallback tool that fronts the admin API and pipeline scripts (`submission_queue.py` / `publish_submission.py`):

- **Admin API usage:** `GET /health` (no token), `GET /v1/admin/stats`, `GET /v1/admin/queue?status=…`, `GET /v1/admin/submissions/{id}`, `POST /v1/admin/rebuild-cache`; `Authorization: Bearer ADMIN_TOKEN` is added server-side only.
- **Pipeline usage:** **Approve & publish** runs `submission_queue.py` → `publish_submission.py` (validates, computes Simulated evidence, rebuilds the Shared shard, validates, creates a local commit, then PATCHes `approved`); **Needs changes** / **Decline** require a note and PATCH the status + reviewer note; **Delete** calls `DELETE`; **Merge** calls `POST …/merge`. Because the Worker now auto-publishes on `approved`, the local pipeline commit is optional for live visibility; review and `npm run deploy` separately if you want the static shard refreshed.
- **Token handling:** resolves `ADMIN_TOKEN` from the environment or its local fallback token configuration (see [tools/owner-console/README.md](../tools/owner-console/README.md) for local fallback options), never sends it to the browser, URLs, argv, logs or error output, and redacts it from captured pipeline output. Requests are serialized; POSTs require loopback Host, exact Origin, `X-Owner-Console: 1` and JSON; static assets use CSP and `textContent`-only rendering.
- **Never deploys:** the console only creates a local commit; run `npm run deploy` (Atlas) separately. **The Worker (`4387a99` + `65a1d2a` v4.3.0, `6a08371` v4.4.0, and `a802b02` + `48caed1` v4.8) is deployed with `ATLAS_DB` migrations `0002_accounts.sql`/`0003_submission_edits.sql` and `BACKUP_DB` migration `0001_cloud_backup.sql` applied**; see the deployed commits above.
- **Tests:** local console **61 Node tests** (`node --test tools/owner-console`); Owner page/API helpers and copy guards (no local paths/environment/storage hints in visible Owner copy) are covered by the app's consolidated Vitest suite (see `README.md` for current counts); Worker tests live in the `iru-api` repository (`npm test`, current count there).

## Content filter (`src/filter.ts`)

Deterministic, no network, no AI:

1. **Normalization:** Unicode NFKC, strips zero-width/format/bidi/control characters, collapses whitespace, lowercases, folds common Cyrillic/Greek/Latin homoglyphs and contextual leet substitutions (`0→o`, `1→i`, `3→e`, `4→a`, `5→s`, `6/9→g`, `7→t`, `8→b`, `@/$`, `!/|/+`), and collapses repeated-character runs for matching.
2. **Lexicon:** bundled `src/assets/lexicon.json` generated from **LDNOOBW — List of Dirty, Naughty, Obscene, and Otherwise Bad Words** (multilingual lists, CC BY 4.0; attribution in the iru-api `NOTICE.md`). Matched tokens/phrases/substrings are checked field-by-field. Matched terms are never echoed in responses, logs or stored reason codes.
3. **Heuristics:** links/domains (≥5 links → severe `excessive_links`; 1–4 links → suspicious `links_present`), emails/phones (9–15 digits)/social handles/platforms (`contact_spam` severe; `contact_info` suspicious), repeated characters (same char ≥5), excessive caps (≥16 letters, ≥12 uppercase, ratio ≥0.6), emoji (≥6 or ≥3 and ratio ≥0.2), per-field length limits and total text >16,000 (`length_limit` / `excessive_length`).
4. **Verdict:** severe (`lexicon_match`, `excessive_links`, `contact_spam`) → reject `422 content_rejected` (generic error); any other reason → hold as `in_review` with `held=1` and reason codes; clean → `pending`. Fields scanned include title, credit, era, summary, strategy, optional commentary, tags, content warnings, build name/notes, slot notes and Nether notes.

## Legacy GitHub-backed endpoints (preserved)

These remain for compatibility and auxiliary features; they are not part of the v4 in-app submit/vote flow. GitHub is the source of truth for these reads; the Worker makes read-only public `GET` requests plus the anonymous KV hit counter.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/atlas/votes?issues=12,34` and `/v1/atlas/votes/{n}` | GitHub issue reaction counts (aliases `/votes`, `/votes/{n}`); max 100 issues, reactions capped at 5 pages/500 per issue, `up = +1`, `down = -1`, `net = up - down`; comments never counted. Fresh/stale consolidated KV doc `v1:atlas:votes`, 1-hour fresh TTL, 30-day retention |
| `GET` | `/v1/atlas/pending` | Only when no D1 binding is present: legacy GitHub open issues labeled `submission` + `status:pending` with bounded previews and GitHub reaction counts (max 40 rows, 2 pages). With D1 bound (live), this path serves the D1-backed pending/in-review feed |
| `GET` | `/v1/site/summary` | Root landing live tiles (creature/scenario counts, updated timestamp, top-voted Shared build from `sharedBuilds.json`); **`latestRelease` is `null`** now that GitHub Releases are removed, and the root landing uses only the updated date; cached in `v1:site:summary` |
| `POST` | `/v1/site/hit` | Anonymous aggregate daily page-hit increment in `v1:site:hits` (≤1 KB JSON body `{ path? }`, path validated but never stored; 1 KV write/hit) |
| `GET` | `/v1/site/stats` | Read-only daily/total hit stats |
| `GET` | `/v1/repos/{repo}/releases?limit=10` | Legacy generic allowlisted repo releases (limit 1–30, body excerpts 600 chars, KV doc `v1:repo:<repo>:releases`); kept for other allowlisted repos, never linked from Atlas or the root landing |
| `GET` | `/v1/repos/{repo}/issues?labels=...&state=...&sort=...&limit=...` | Allowlisted repo issue feed (≤5 labels, state `open\|closed\|all`, sort `reactions\|created\|updated`, limit 1–30; one 50-issue page; KV doc `v1:repo:<repo>:issues:<hash>`) |
| `GET` | `/v1/repos/{repo}/issues/{number}` | Single allowlisted issue detail (body excerpt 800 chars; KV doc `v1:repo:<repo>:issue:<number>`) |

- **Allowlist:** `ALLOWED_REPOS` defaults to `siralim-atlas,FE-Field-Guide,IrulanSB.github.io,iru-api` (case-insensitive; optional `owner/repo`). Invalid repo → `400 invalid_repo`; valid-looking but unlisted → `403 repo_not_allowed`. This is a proxy boundary, not authentication.
- **Cache fallback:** legacy endpoints return `cached`, `stale`, `ttlSeconds` and `warning` on stale fallback; `refresh=1` bypasses fresh cache and forces live reads. Pending/approved D1 feeds likewise serve cached KV data with stale markers when D1 is unavailable.
- **Cron warm-up:** hourly at `17 * * * *`, failure-isolated sequential warm-up of legacy pending/votes/summary/Atlas+FE feeds (bounded KV puts, never site hits). D1-backed pending/approved feeds use their own cache paths and admin rebuilds.
- **Root portfolio:** the compact bento landing at https://irulansb.github.io/ (separate root-site repo, Industrial palette) reads `/v1/site/summary` when its own `api-config.json` is configured: an Atlas hero tile with a real Workbench screenshot and Open Siralim Atlas / Watch the 1:35 tutorial CTAs, live stat tiles (1,362 creatures, 1,003 scenarios, LIVE updated date — no release line because `latestRelease` is `null`), FE Field Guide and About tiles, and the anonymous daily visit counter (`/v1/site/hit` once per browser per day, `/v1/site/stats` read-only). It keeps live rows/counter as the configured experience, falls back to static content when unconfigured, has no hardcoded version/release links and no analytics beyond the counter. **The root-site Watch the 1:35 tutorial CTA is a separate-repo asset/CTA and still points at the removed `#/tutorial` route until updated in the root repo; Atlas itself has no Tutorial page/media/route in v4.4.** Atlas itself has no hit counter or analytics; Changelog links point at https://github.com/IrulanSB/siralim-atlas/blob/main/CHANGELOG.md.

## Configuration

`wrangler.toml` `[vars]` (edit in the repo or Cloudflare dashboard and redeploy):

| Variable | Default in `wrangler.toml` | Notes |
| --- | --- | --- |
| `GITHUB_OWNER` | `IrulanSB` | Owner for legacy GitHub reads |
| `ATLAS_REPO` | `siralim-atlas` | Repo for legacy Atlas votes/pending(site) and summary; repo mismatch invalidates legacy votes/pending cache docs |
| `FE_REPO` | `FE-Field-Guide` | Repo for FE project metadata/summary and cron warm-up |
| `ALLOWED_REPOS` | `siralim-atlas,FE-Field-Guide,IrulanSB.github.io,iru-api` | Generic `/v1/repos/:repo/*` allowlist |
| `CACHE_TTL_SECONDS` | `3600` | Fresh cache TTL (1 hour); values below 60 clamp to 60 |
| `ALLOWED_ORIGIN` | `*` | CORS origin: `*` or comma-separated allowlist (e.g. `https://irulansb.github.io`); allowed origin matching echoes `Origin` + `Vary: Origin`; disallowed origins receive no CORS allow header. Not an auth boundary |
| `ATLAS_SITE_URL` | `https://irulansb.github.io/siralim-atlas/` | Homepage URL used in legacy summary and sharedBuilds Pages fallback |
| `FE_SITE_URL` | `https://irulansb.github.io/FE-Field-Guide/` | Homepage URL for FE project |
| `TURNSTILE_SITE_KEY` | `0x4AAAAAAG9UkVAenfInN-2U` | Public Turnstile site key (safe to expose); also returned by `/health` when configured |

Bindings: D1 `ATLAS_DB` (`iru-api-atlas`, migrations in `migrations/`), KV `IRU_KV`, and (v4.8 live) D1 `BACKUP_DB` (`iru-api-backups`, migrations in `migrations_backup/`). **v5.0.0 migrations (applied remotely 2027-01-01; live Worker `3b951e37` / version `064fe230-75bb-4d4a-83d5-fc4fbad87266`):** `ATLAS_DB` `migrations/0004_videos.sql` + `migrations/0005_seed_videos.sql` (18 video rows, no pending migrations) and `BACKUP_DB` `migrations_backup/0002_backup_dedupe.sql` (`backup_builds.content_hash` present); `BACKUP_DB` remains cloud-backup-only. Secrets (set with `npx wrangler secret put <NAME>`, never in `[vars]` or git):

| Secret | Required | Notes |
| --- | --- | --- |
| `ADMIN_TOKEN` | Yes for moderation | Bearer token for `/v1/admin/*`; unset → admin endpoints `503`. Also read by the owner pipeline/local fallback tooling via environment or local tooling token configuration |
| `TURNSTILE_SECRET` | Yes for submissions/first ballots | Server-side Turnstile siteverify key; unset → submissions/first-ballot writes `503 turnstile_unavailable` (account auth/revisions do not use Turnstile) |
| `BALLOT_SECRET` | Recommended | HMAC key for anonymous ballot tokens; falls back to `ADMIN_TOKEN`/`TURNSTILE_SECRET` if unset |
| `GITHUB_TOKEN` | No (recommended for legacy reads) | Fine-grained read-only PAT (Metadata, Issues, Contents read-only) raising GitHub's limit from 60/h to 5,000/h; used only in `Authorization: Bearer` to `api.github.com`, never sent to raw/Pages. Currently unset on the live Worker |

Local development uses the same ordinary KV/D1 bindings (Wrangler's local simulators); no paid add-ons, routes, custom domains, Durable Objects or R2 are used.

## Deploying `iru-api` (manual, Cloudflare free plan)

Prerequisites: a free Cloudflare account, Node.js/npm, and the `iru-api` repository cloned locally. No GitHub Actions or CI are used.

```bash
npm install
npm test                  # Worker test suite (live v5.0.0 3b951e37: 270/270 across 9 files; previous a802b02: 236 tests across 8 files)
npm run typecheck

npx wrangler login
npx wrangler d1 create iru-api-atlas         # paste database_id into wrangler.toml if creating new
npx wrangler d1 migrations apply ATLAS_DB --remote   # applies 0001 + 0002_accounts.sql + 0003_submission_edits.sql (applied remotely 2026-12-28) + 0004_videos.sql + 0005_seed_videos.sql (applied remotely 2027-01-01)
npx wrangler kv namespace create IRU_KV      # paste id into wrangler.toml if creating new

# v4.8 cloud backup (created + applied remotely 2026-12-29 before the v4.8.0 frontend):
npx wrangler d1 create iru-api-backups       # production id a1b17f78-8549-4f83-86ab-5f61ab149d20 bound in wrangler.toml [[d1_databases]] BACKUP_DB
npx wrangler d1 migrations apply BACKUP_DB --remote   # applies migrations_backup/0001_cloud_backup.sql (2026-12-29) + 0002_backup_dedupe.sql (applied remotely 2027-01-01)

# v5.0.0 release (2027-01-01; Worker live commit 3b951e37, version 064fe230-75bb-4d4a-83d5-fc4fbad87266):
# 1) BACKUP_DB 0002_backup_dedupe.sql applied remotely
# 2) ATLAS_DB 0004_videos.sql + 0005_seed_videos.sql applied remotely
# 3) Worker deployed; /health 200, /v1/videos 200 (18 seeded videos), admin/flag 401 without credentials
# 4) frontend 5.0.0 bumped in 5 places, gate + local preview smoke 30/30 (534.1 s) passed; deployed to gh-pages 0251fd1dc3e8be24da3c09aba8f64582f21d219a (main release commit ff67c9d); live meta 5.0.0 + bundle assets/index-Xr2p2_kN.js; live smoke 30/30 (552.0 s, zero console errors)

npx wrangler secret put ADMIN_TOKEN
npx wrangler secret put TURNSTILE_SECRET
npx wrangler secret put BALLOT_SECRET
npx wrangler secret put GITHUB_TOKEN         # optional; improves legacy GitHub limits

npx wrangler deploy                          # live: 3b951e37 (version 064fe230-75bb-4d4a-83d5-fc4fbad87266, deployed 2027-01-01); previous a802b02 + 48caed1 (version c5fc760b-0b71-4cff-9bea-c04a261fa7c6)
npx wrangler tail                            # optional logs
```

Smoke-test the deployed Worker:

```bash
curl https://iru-api.iru-api.workers.dev/health
curl https://iru-api.iru-api.workers.dev/
curl "https://iru-api.iru-api.workers.dev/v1/atlas/votes?issues=12"
curl "https://iru-api.iru-api.workers.dev/v1/atlas/submissions?status=approved"
curl https://iru-api.iru-api.workers.dev/v1/atlas/pending
curl https://iru-api.iru-api.workers.dev/v1/site/summary
curl https://iru-api.iru-api.workers.dev/v1/videos   # v5.0.0 live: 200 ok:true with 18 seeded videos newest-first
# optional legacy generic endpoint (not used by Atlas/root landing):
curl "https://iru-api.iru-api.workers.dev/v1/repos/FE-Field-Guide/releases?limit=5"
```

For a fresh deployment, create a Turnstile widget for the site origin, put its **public site key** in `TURNSTILE_SITE_KEY` (`wrangler.toml`) and in Atlas `public/api-config.json`, and put its **secret** in `TURNSTILE_SECRET`. Then set `apiBaseUrl` in Atlas `public/api-config.json` to the Worker URL (no trailing slash) and rebuild/redeploy Atlas. Leaving `apiBaseUrl` empty keeps Atlas static/offline. Owner tools use `IRU_API_URL` + `ADMIN_TOKEN` (set in the environment or local tooling token configuration; see [tools/owner-console/README.md](../tools/owner-console/README.md)). See [SUBMISSIONS.md](../SUBMISSIONS.md#owner-pipeline).

## Local development

```bash
npm install
npm test          # Vitest with mocked fetch + in-memory KV/D1 (node:sqlite adapter); no network
npm run typecheck
npx wrangler dev  # local Worker with simulated KV; D1 local binding
```

Copy `.dev.vars.example` to `.dev.vars` (gitignored) for local secrets (`GITHUB_TOKEN`, `ADMIN_TOKEN`, `TURNSTILE_SECRET`, `BALLOT_SECRET`, `TURNSTILE_SITE_KEY`). Tests never hit the network or deploy.

The Atlas repo's owner tooling talks to this deployed or local Worker through the same admin endpoints. The in-app **Owner** page (`#/owner`) is the primary browser flow; the local fallback console (`npm run owner-console`, 61 Node tests via `node --test tools/owner-console`) remains for offline use. Point either elsewhere with `--api-url` / `IRU_API_URL` (https only except localhost) and supply `ADMIN_TOKEN` privately (environment for standalone tools; local fallback token configuration documented in the internal console README). Neither is part of the Worker deploy and both require no schema changes.

## Security, privacy and CORS

- **Admin auth:** constant-time comparison of SHA-256 digests; `503` if the secret is unset, `401` on mismatch; **repeated failed admin auth attempts are rate-limited** (`429 rate_limited`, `Retry-After` / `retryAfter`); the token is never included in replies/logs. Owner tools send it only as `Authorization: Bearer`; the in-app Owner page keeps the Worker `ADMIN_TOKEN` privately in browser memory/session (remember only on explicit opt-in), and Lock clears it. Visible Owner copy is guarded against exposing local paths/environment or public-site details.
- **Writes (v4.4 footprint):** Turnstile is enforced server-side only for new submissions and first ballots (first ballot per submission) with `appearance: 'interaction-only'` so the widget stays invisible unless Cloudflare requires an interaction; Atlas mounts it only on Submit step 3 (new submissions, not revisions) and the live Shared page when no ballot token exists, renders once per mount and resets via `turnstile.reset(widgetId)` (hidden once a ballot token is saved). Authenticated revisions, account auth and cloud builds use bearer credentials/PBKDF2/recovery codes plus D1 rate limits with **no Turnstile widget or server enforcement** (Worker `6a08371` removed the legacy auth/revision Turnstile paths; deployed 2026-12-28 before the v4.4.0 frontend). Payload sizes are capped (submit 160 KB/body, build 128 KB, admin PATCH 64 KB, vote 4 KB); strict allowlists reject unknown meta/build keys; submission validation is structural/schema-only (rule-blocked and no-spec builds are stored intact for reviewer triage); the content filter scans all public free text, stores only reason codes, never matched terms, and returns generic messages.
- **Rate limiting:** D1 counters keyed by hashed IP/ballot bucket. Raw IPs are used transiently for Turnstile siteverify only; no raw IP, user-agent, cookies or full request metadata are stored in D1 or KV. Ballot tokens are HMAC-signed opaque ids, not accounts.
- **Feed cache safety:** KV feed docs carry a cache version from `cache_meta` and bounded previews only; malformed docs are ignored/refetched. Admin writes invalidate feed caches; automatic KV writes are throttled (min 10-minute gap per key) to stay well under the free 1,000 writes/day limit.
- **Headers:** every response includes `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, and `Content-Type: application/json; charset=utf-8`. CORS defaults to `*` (public data) or an explicit `ALLOWED_ORIGIN` allowlist (comma-separated origins; matching origins echoed with `Vary: Origin`). Preflight: `204`, `Access-Control-Allow-Methods: GET, POST, PATCH, DELETE, OPTIONS`, `Access-Control-Allow-Headers: Content-Type, Accept, Authorization, X-Admin-Token, X-Ballot-Token`, `Access-Control-Max-Age: 86400`.
- **Cost/abuse:** Worker free tier 100,000 req/day and 50 subrequests/invocation; D1/KV free allowances apply (check current Cloudflare docs). Public UGC writes (submissions/first ballots) are Turnstile-, validation- and rate-limit-gated; account/revision/cloud-build writes are credential- and rate-limit-gated. Do not put secrets in `api-config.json` or static files; restrict `ALLOWED_ORIGIN`/Cloudflare rate limits if abuse appears. Legacy `GITHUB_TOKEN` never goes to raw/Pages, and unexpected errors return a generic `500` without stack traces.

## Troubleshooting

- **Submission/first-ballot write endpoints return `503 turnstile_unavailable`:** set `TURNSTILE_SECRET` on the Worker and redeploy; Atlas sends the public site key from `api-config.json` or `/health` (account auth/revisions do not require Turnstile). `403 turnstile_failed` means the token was missing/expired or the widget domain/key does not match; the Worker logs sanitized siteverify `error-codes` (never the secret/token) so `invalid-input-secret`, `invalid-input-response`, etc. can be distinguished in `wrangler tail`/logs.
- **Admin endpoints return `503 admin_unavailable` / `401 unauthorized`:** set `ADMIN_TOKEN`; for pipeline use set `ADMIN_TOKEN` in the environment or local tooling token configuration. `401` means the Bearer token does not match. Repeated failures return **`429 rate_limited`** with `Retry-After`; wait for the window to reset before retrying (the Owner page shows the retry delay).
- **`409 duplicate_submission`:** the same canonical build hash already exists; modify the build or submit a revision through `supersedes`.
- **`422 content_rejected` with no detail:** a severe content-filter reason matched; matched terms are intentionally never echoed. Suspicious content instead returns `201` with status `in_review` and is visible to admins via `held`/`filter_reason_codes`.
- **Stale `In review` / `Approved` feeds:** KV caches are versioned and written at most once per key per 10 minutes; admin PATCHes invalidate them and `POST /v1/admin/rebuild-cache` forces fresh writes. `GET /v1/atlas/pending?refresh=1` requests a refreshed read.
- **`429` rate limit:** wait for the window to reset (submit 10/10 min + 60/day per IP; vote mutations 120/h per IP; first ballot 10/10 min + 30/day per IP + 60/h per ballot).
- **Cloud backup paused (`429 sync_budget_exceeded` / `503 cloud_backup_paused`):** daily per-account budget (200 credits / 2,000 sync calls, UTC reset), global 60k/day budget, or the free-tier storage guards (soft pause 250 MiB / hard 300 MiB). Atlas pauses sync until `resetsAt`/`retryAfter` while local saves and the outbox keep working; quota `409 build_quota_exceeded` / `413 storage_quota_exceeded` stay paused until the user frees space or deletes builds. Limits are fixed free-tier values; do not add paid capacity.
- **Legacy GitHub `403`/`429` or stale data:** unauthenticated GitHub is 60 requests/hour per shared Cloudflare egress IP; add a fine-grained read-only `GITHUB_TOKEN` for 5,000/hour. Cached legacy data is served `stale: true` for up to 30 days.
- **Atlas shows only bundled Shared builds:** `public/api-config.json` is empty/invalid or the Worker is unreachable; Atlas falls back silently to the snapshot. Check the served `api-config.json` base path and Worker `/health`.
- **D1 errors after a fresh deploy:** apply `migrations/0001_init.sql` with `npx wrangler d1 migrations apply ATLAS_DB --remote` and confirm the `ATLAS_DB` binding/database id in `wrangler.toml`. For v5.0.0 those migrations are applied remotely on the live Worker (`3b951e37`); for a fresh deploy apply `migrations_backup/0002_backup_dedupe.sql` to `BACKUP_DB` and `0004_videos.sql` + `0005_seed_videos.sql` to `ATLAS_DB` before deploying the Worker (otherwise backup dedupe/video endpoints fail on missing columns/tables; the frontend keeps its static videos fallback and local-first sync).
