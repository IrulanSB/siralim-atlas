# Optional community backend (`iru-api`)

Siralim Atlas is static-first. Live community votes, the In-review submission list and root-site project data are provided by an optional companion service, **`iru-api`**, at https://github.com/IrulanSB/iru-api. The repository is public and has **no GitHub Actions or CI**; deployment is manual with Wrangler on the Cloudflare free plan (Worker + Workers KV + hourly Cron Trigger, free `*.workers.dev` URL, no custom domain).

The Atlas repository ships `public/api-config.json` with an empty URL:

```json
{ "apiBaseUrl": "" }
```

- **Empty or invalid URL = static/offline mode.** Atlas never calls the Worker and uses the committed `public/data/sharedBuilds.json` snapshot (including its optional `reactions` and `evidence` fields). Shared builds still show vote snapshots, revision badges and Simulated summaries offline.
- **Configured URL = live mode.** The owner deploys the Worker once, pastes the printed `https://iru-api.<subdomain>.workers.dev` URL into `public/api-config.json` (no trailing slash), and rebuilds/redeploys Atlas. The app then requests live cached votes and the pending queue when the Shared tab is open and merges results over the snapshot.
- The root portfolio repository and future apps keep their own `api-config.json`; they are separate from Atlas. Static apps never contain a GitHub token or any secret.

Related docs: [USAGE.md](USAGE.md) for the voting/In-review UI, [SUBMISSIONS.md](../SUBMISSIONS.md) for approvals and `reactions`/`evidence` schema, [DEPLOYMENT.md](DEPLOYMENT.md) for release steps.

## Architecture

```text
Static sites (GitHub Pages, no server, no secrets)
  Siralim Atlas             Root homepage           FE Field Guide / future apps
  public/api-config.json    api-config.json         api-config.json
              \                    |                    /
               \                   v                   /
                Cloudflare Worker "iru-api" (free plan, *.workers.dev)
                GET  /health, /
                GET  /v1/atlas/votes?issues=...     (+ /votes alias)
                GET  /v1/atlas/votes/:n             (+ /votes/:n alias)
                GET  /v1/atlas/pending              (+ /pending alias)
                GET  /v1/site/summary
                POST /v1/site/hit   GET /v1/site/stats
                GET  /v1/repos/:repo/releases
                GET  /v1/repos/:repo/issues[/:number]
                                   |
                Workers KV (binding IRU_KV) - consolidated cache documents
                30-day retention, 1-hour fresh TTL (CACHE_TTL_SECONDS=3600)
                                   |
                GitHub REST API (public GET only) + optional read-only GITHUB_TOKEN
                raw.githubusercontent.com / GitHub Pages sharedBuilds.json
                                   ^
                Cron Trigger "17 * * * *" (hourly at :17 UTC) warms cache
```

Design principles:

- **GitHub is the source of truth** for votes, issues, releases and repository metadata. The Worker makes read-only public `GET` requests (plus the anonymous hit counter write in KV) and never writes to GitHub.
- **No accounts, no cookies, no tracking, no write APIs.** Visitors need no credentials. Optional GitHub sign-in only happens on GitHub itself when a visitor opens a submission issue to react or post.
- **Bounded payloads:** pending previews expose only allowlisted, length-capped public packet metadata; raw issue bodies, full packets, private notes/gear and complete submission JSON never appear in responses or KV. Release/issue bodies are excerpts only.
- **Graceful degradation:** every endpoint returns JSON with `ok`, `generatedAt`, `cached`, `stale` and `ttlSeconds` where applicable. If GitHub fails, fresh-enough or stale cached data is served with `stale: true` and a `warning`; with no cache the response is a `503` error. Atlas treats network/HTTP/shape failures as `null` and falls back to snapshot/offline data.
- **`refresh=1`** (or `refresh=true`) bypasses the fresh cache for that endpoint and forces live GitHub/Pages reads (still falling back to cache on failure). Use sparingly because it causes upstream calls and KV rewrites.

## Endpoints and response shapes

Base URL example: `https://iru-api.your-subdomain.workers.dev`. All responses are JSON with security headers and CORS (see [Privacy, security and CORS](#privacy-security-and-cors)). `OPTIONS` preflight returns `204`; non-GET methods return `405` JSON with `Allow` except `POST /v1/site/hit`; unknown paths return `404` JSON.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/health` | Smoke-test/service info |
| `GET` | `/` | Service info, `allowedRepos` and endpoint index |
| `GET` | `/v1/atlas/votes?issues=12,34` | Batch Siralim Atlas issue reaction counts (alias `/votes`) |
| `GET` | `/v1/atlas/votes/{issueNumber}` | Single-issue vote envelope (alias `/votes/{n}`) |
| `GET` | `/v1/atlas/pending` | Open pending submissions + bounded preview + votes (alias `/pending`) |
| `GET` | `/v1/site/summary` | Root homepage live project cards |
| `POST` | `/v1/site/hit` | Anonymous aggregate daily page-hit increment |
| `GET` | `/v1/site/stats` | Read-only daily/total hit stats |
| `GET` | `/v1/repos/{repo}/releases?limit=10` | Allowlisted repo releases |
| `GET` | `/v1/repos/{repo}/issues?labels=...&state=...&sort=...&limit=...` | Allowlisted repo roadmap/feature voting feed |
| `GET` | `/v1/repos/{repo}/issues/{number}` | Single allowlisted repo issue detail |

### `GET /health` and `GET /`

```json
{
  "ok": true,
  "service": "iru-api",
  "version": "1.0.0",
  "repo": "IrulanSB/siralim-atlas",
  "cacheTtlSeconds": 3600,
  "kvRetentionSeconds": 2592000,
  "time": "2026-12-22T12:00:00.000Z"
}
```

`GET /` adds `allowedRepos` and an `endpoints` index object.

### `GET /v1/atlas/votes?issues=12,34` and `/v1/atlas/votes/{n}`

- `issues` accepts comma-separated and/or repeated parameters; each must be a positive integer, duplicates collapse preserving order, max **100** issue tokens per request. Missing/empty/invalid -> `400` `{ "ok": false, "error": "invalid_issues" }`. Single endpoint invalid number -> `400 invalid_issue`.
- Per issue: fresh KV entry (`capturedAt` within `CACHE_TTL_SECONDS`) -> served with `stale: false`; stale/missing -> GitHub `GET /repos/{owner}/{repo}/issues/{n}/reactions?per_page=100`, following `Link: rel="next"` up to **5 pages** (max 500 reactions counted per issue). Concurrency batches 8 with per-request dedupe.
- Successful live reads update the single `v1:atlas:votes` KV document with one put per request. `404`/`410` produce zero counts with `error: "not_found"` / `"gone"` and are not cached. Upstream failures serve cached counts with `stale: true`, original `capturedAt` and a `warning`; with no cache they return zero counts plus `error` (`rate_limited`, `github_error` or `network_error`). Batch responses are `200` with per-issue error entries on partial failures; all-failed with no cache returns `503 upstream_unavailable` (still with the `votes` map).

```json
{
  "ok": true,
  "generatedAt": "2026-12-22T12:00:00.000Z",
  "cached": false,
  "stale": false,
  "ttlSeconds": 3600,
  "repo": "IrulanSB/siralim-atlas",
  "votes": {
    "12": {
      "issueNumber": 12,
      "up": 2, "down": 1, "heart": 1, "laugh": 0, "hooray": 0,
      "confused": 0, "rocket": 1, "eyes": 0,
      "total": 5, "net": 1,
      "capturedAt": "2026-12-22T12:00:00.000Z",
      "stale": false
    }
  }
}
```

Vote semantics: `up` = GitHub `+1` (👍) counts as +1, `down` = `-1` (👎) counts as -1, `net = up - down`, `total` = sum of all eight tracked reactions. Comments are never fetched or parsed as votes. Optional vote fields are `warning` and `error`.

### `GET /v1/atlas/pending`

- Reads GitHub `GET /repos/{owner}/{repo}/issues?labels=submission,status:pending&state=open&per_page=100&sort=created&direction=desc`, following `Link: rel="next"` for at most **2 pages** (200 issues max). Pull requests are excluded; duplicates removed; rows sorted newest-created first (issue number descending tie-break) and capped at **40** rows.
- Reactions come from the shared `v1:atlas:votes` document (fresh entries reused; stale/missing fetched with concurrency 8). A pending refresh writes at most 2 KV documents (votes if changed + pending).
- Cached in `v1:atlas:pending` for `CACHE_TTL_SECONDS` (1 hour); `refresh=1` bypasses the pending cache and fresh vote entries, refetching both. On GitHub failure, the cached list is returned up to 30-day KV retention with `cached: true, stale: true, warning`; no cache -> `503 upstream_unavailable` with `pending: []`.
- Row shape: `{ issueNumber, title, url, htmlUrl, author, createdAt, updatedAt, comments?, labels, votes, preview?, parseError? }`. `author` is the issue author login (`"unknown"` if missing); `comments` is omitted if GitHub does not return a non-negative number. `votes` is the same normalized reaction shape (including `stale`/`warning`/`error`). `preview` contains bounded safe metadata only; malformed/truncated/missing packets return a bounded `parseError` instead of breaking the row.
- **Preview bounds:** `title` 120, `credit` 80, `submissionId` 80, ids 120, `specName` 80, `stage` 32, `summary`/`description` 280, `strategy` 700, commentary fields 240, tags up to 8 x 40, content warnings up to 10 x 200, party always 6 slots of `{ creatureId, fusionId }` (nulls for unresolved slots; `partyCount` counts non-null `creatureId` slots). Raw issue bodies and complete packets never appear in responses or KV.
- Packet extraction accepts raw JSON, fenced `json` blocks, `<submission_packet>` tags, a `### Submission packet` issue-form section and embedded JSON; formats 1 and 2 are supported.
- **Carry-over:** an approved Shared build keeps the same `issueNumber`; pending votes therefore apply to the approved record with no migration. Approval stores a snapshot in `reactions` (see [SUBMISSIONS.md](../SUBMISSIONS.md)).

### Root homepage: `GET /v1/site/summary`, `POST /v1/site/hit`, `GET /v1/site/stats`

`GET /v1/site/summary` returns live project metadata for the two current static sites, cached in `v1:site:summary` for 1 hour (KV 30 days). `refresh=1` bypasses the summary cache; fresh joined vote entries are reused.

```json
{
  "ok": true,
  "generatedAt": "2026-12-22T12:00:00.000Z",
  "cached": false,
  "stale": false,
  "ttlSeconds": 3600,
  "projects": {
    "atlas": {
      "id": "atlas",
      "name": "Siralim Atlas",
      "homepageUrl": "https://irulansb.github.io/siralim-atlas/",
      "repo": "siralim-atlas",
      "latestRelease": {
        "tag": "v3.0.0",
        "name": "Siralim Atlas v3.0.0",
        "url": "https://github.com/IrulanSB/siralim-atlas/releases/tag/v3.0.0",
        "publishedAt": "2026-12-22T15:22:12.000Z"
      },
      "updatedAt": "2026-12-22T15:22:11.000Z",
      "topVotedBuild": {
        "slug": "beta-build",
        "name": "Beta Build",
        "specName": "Pyromancer",
        "net": 3, "up": 3, "down": 0, "total": 5,
        "url": "https://irulansb.github.io/siralim-atlas/#/?shared=beta-build"
      }
    },
    "fe-field-guide": {
      "id": "fe-field-guide",
      "name": "Fire Emblem Field Guide",
      "homepageUrl": "https://irulansb.github.io/FE-Field-Guide/",
      "repo": "FE-Field-Guide",
      "latestRelease": null,
      "updatedAt": "2026-12-21T18:04:56.000Z"
    }
  }
}
```

- **`latestRelease`** comes from GitHub `releases/latest`, falling back to the first non-draft, non-prerelease release; empty -> `null`. Shape `{ tag, name, url, publishedAt }`.
- **`updatedAt`** is repository `pushed_at`, falling back to `updated_at`.
- **`topVotedBuild`** (Atlas only): parsed from `https://raw.githubusercontent.com/IrulanSB/siralim-atlas/main/public/data/sharedBuilds.json` with GitHub Pages `sharedBuilds.json` as fallback. Builds without a valid positive `issueNumber` are skipped; zero-total-vote builds are omitted. Votes are joined from the consolidated `v1:atlas:votes` document. Highest **net** wins, ties by `up` desc, `total` desc, `name` asc (case-insensitive then case-sensitive), then slug; `url` is the Atlas home deep link `#/?shared=<slug>`. No qualifying builds -> `null`; FE has no `topVotedBuild` key. Raw/Pages requests never send `GITHUB_TOKEN`.
- **Caching/fallback:** one summary doc (+ one votes doc write if votes changed) per refresh. Fresh hit -> `cached: true, stale: false` with no upstream calls. Failure with cache (even expired, within 30-day retention) -> `200` with `cached: true, stale: true` and a `warning`; failure with no cache -> `503 upstream_unavailable` with `projects: {}`. `/v1/site/summary` uses `ATLAS_REPO`/`FE_REPO` directly (not gated by `ALLOWED_REPOS`). The trimmed root portfolio pages show live project cards (latest release, last updated, top-voted Shared build for Atlas) and the anonymous visit counter; these live cards/counter are **hidden until configured** with a non-empty `apiBaseUrl` and fall back to static cards when unavailable.

**Anonymous daily visit counter:**

- `POST /v1/site/hit` accepts optional JSON `{ "path"?: "/..." }` (max 1024 UTF-8 bytes; empty body or `{}` accepted). `path`, if present, must start with `/` and be <= 256 chars without control characters; it is validated and **never stored or returned**. Content-Type is not required (works with `sendBeacon`/`fetch`). Increments today's UTC count and cumulative total in the single KV doc `v1:site:hits` (`{ version, day, today, total, updatedAt }`, 30-day retention); on UTC rollover `today` resets to 1 and `total` accumulates. Response: `{ "ok": true, "today": 1, "total": 1, "day": "2026-12-22" }`. Errors: invalid JSON/object/path -> `400 invalid_body|invalid_path`; > 1 KB -> `413 payload_too_large`.
- `GET /v1/site/stats` is read-only and returns `{ ok, today, total, day }`; no doc/corrupt -> zeros; older UTC day -> `today: 0` with total preserved until the next hit.
- **Root portfolio behavior:** sends one `hit` per browser per day only (no cookies, no IP, no user-agent, no path storage), keeps a localStorage pending marker so a failed attempt can retry without double-counting on success, and displays aggregate counts only when the backend is configured. No other analytics are used on the root site; Atlas itself has no tracking or hit counter.
- KV is non-atomic and the hit count is best-effort: simultaneous hits can lose an increment; this is a lightweight aggregate counter, not analytics-grade billing.

### Generic repository endpoints (federation for FE Field Guide / future apps)

`ALLOWED_REPOS` defaults to `siralim-atlas,FE-Field-Guide,IrulanSB.github.io,iru-api` (comma-separated repo names under `GITHUB_OWNER`, optional `owner/repo`; case-insensitive; responses use canonical names). Invalid repo segment -> `400 invalid_repo`; valid-looking disallowed repo -> `403 repo_not_allowed` (no KV/GitHub call). This allowlist is a proxy boundary, not authentication; all exposed data is public. Do not add private repos or write-scoped tokens.

`GET /v1/repos/{repo}/releases?limit=10`

- `limit` 1-30 (default 10; invalid -> `400 invalid_limit`). Reads GitHub latest + releases list (per_page=30), caches normalized results in one doc `v1:repo:<repo>:releases` (30-day retention, 1-hour freshness); `limit` slices the cached list and does not affect the cache key.
- Response: `{ ok, repo, generatedAt, cached, stale, ttlSeconds, latest, releases }`. `latest` shape as above; each release item: `{ id, tag, name, url, publishedAt, prerelease, draft, bodyExcerpt }` with `bodyExcerpt` capped at 600 characters. Empty repo/no releases -> `latest: null, releases: []` cached. Upstream failure with cache -> `200` stale; no cache -> `503 upstream_unavailable`. `refresh=1` forces a refresh.

`GET /v1/repos/{repo}/issues`

- Query: `labels` (comma-separated, max 5 unique labels, each 1-40 chars matching `[A-Za-z0-9][A-Za-z0-9 _.:/-]{0,39}`; repeated params accepted; GitHub ANDs labels), `state` (`open` default, `closed`, `all`), `sort` (`reactions` default, `created`, `updated`), `limit` 1-30 (default 20). Invalid -> `400 invalid_query` (or `invalid_limit`).
- Scans one GitHub page of up to 50 issues (excluding PRs), scores/sorts candidates (reaction counts when `sort=reactions`), returns up to `limit` normalized issue rows and caches in one doc `v1:repo:<repo>:issues:<8-hex-hash>` (1-hour freshness, 30-day retention). Good for roadmap/feature voting via GitHub reactions; not a complete search index. Upstream failure with cache -> stale `200`; no cache -> `503`.

`GET /v1/repos/{repo}/issues/{number}`

- Returns normalized single issue detail (body excerpt bounded, labels, author, state, timestamps, reactions summary, comments count, URLs), excluding PRs. Cached in `v1:repo:<repo>:issue:<number>`. `404`/PR -> `404` JSON; upstream failure with cache -> stale `200`; no cache -> `503`; unparseable upstream payload -> `502 upstream_unavailable`. `refresh=1` supported.

## Cache model, KV budget and free-tier limits

**Consolidated KV documents** (one doc per concern; freshness checked per entry/document `capturedAt`, not key expiry; every put uses `expirationTtl = 2592000` = 30 days):

| Key | Value summary | Writer(s) |
| --- | --- | --- |
| `v1:atlas:votes` | `{ version:1, repo, updatedAt, entries: { "<issueNumber>": { up, down, heart, laugh, hooray, confused, rocket, eyes, total, net, capturedAt } } }` | votes batches/single, pending, summary, cron |
| `v1:atlas:pending` | `{ version:1, repo, capturedAt, pending: PendingVoteItem[] }` | pending |
| `v1:site:summary` | `{ version:1, capturedAt, data: { projects: { atlas, "fe-field-guide" } } }` | summary, cron |
| `v1:site:hits` | `{ version:1, day, today, total, updatedAt }` | only `POST /v1/site/hit` (cron never touches it) |
| `v1:repo:<repo>:releases` | `{ version:1, repo, capturedAt, latest, releases }` | generic releases, cron |
| `v1:repo:<repo>:issues:<hash>` | `{ version:1, repo, capturedAt, query, issues }` | generic issues, cron default queries |
| `v1:repo:<repo>:issue:<number>` | `{ version:1, repo, capturedAt, issue }` | generic single issue |

- **Freshness TTL:** `CACHE_TTL_SECONDS` default **3600 s (1 hour)**; invalid/non-positive -> 3600; values below 60 clamp to 60 (KV minimum). Entries older than TTL are stale, refreshed on demand and served as `stale: true` if GitHub fails.
- **Consolidated writes:** a cold `/v1/atlas/votes?issues=12,34,56` is **1** KV put; cold `/v1/atlas/pending` with 40 rows is at most **2** puts; cold `/v1/site/summary` with voted builds is at most **2** puts; fresh cache hits do **0** puts and **0** GitHub calls. One consolidated put per touched doc per request; `refresh=1` rewrites the doc once (still falls back to old data on failure).
- **Cron warm-up:** `wrangler.toml` sets `[triggers] crons = ["17 * * * *"]` (hourly at :17 UTC). `scheduled()` runs `runScheduledWarmup(env)` sequentially and failure-isolated: (1) `/v1/atlas/pending?refresh=1` (<=2 puts); (2) approved votes from `sharedBuilds.json` issue numbers via `/v1/atlas/votes?issues=...&refresh=1` (1 put per non-empty chunk, usually 1); (3) `/v1/site/summary?refresh=1` (1 put; fresh votes reused); (4–5) Atlas/FE releases (1 put each); (6–7) Atlas/FE default issue feeds (1 put each). Worst case **8** puts/run = **192/day**; an extra summary vote tick or extra 100-build batch gives **9**/run ~ **216/day**, i.e. ~200 writes/day worst case, far below KV's 1,000 writes/day free tier. Cron never writes site hits/stats.
- **Cloudflare free-tier allowances** (check current Cloudflare docs for exact limits, which may change): Workers **100,000 requests/day**, included Cron Triggers, **50 subrequests per invocation** cap; Workers KV **100,000 reads/day**, **1,000 writes/day**, 1,000 deletes/day, 1,000 lists/day, 1 GB storage; free `*.workers.dev` URL. Normal small-community volumes fit comfortably. `refresh=1` on a large pending/feed or a big cron warm-up can approach the 50-subrequest cap; failures then serve stale cache or errors. `GITHUB_TOKEN` raises GitHub's rate limit (60/h unauthenticated per shared egress IP -> **5,000/h**) but does **not** raise Cloudflare's subrequest cap.
- **GitHub API limits:** anonymous `60 requests/hour` per source IP (Cloudflare egress IPs are shared, so production can hit limits); a fine-grained read-only PAT secret raises this to `5,000 requests/hour`. Only `api.github.com` receives the token; `raw.githubusercontent.com` and GitHub Pages fallback requests never carry it.
- **KV caveats:** eventually consistent and non-atomic; read-modify-write can lose concurrent updates (caches self-heal; hit counter is best-effort). No WAF/rate limiting is configured by the repo; monitor usage, and disable/limit `POST /v1/site/hit` at the Cloudflare dashboard if abuse becomes a concern.
- **Public abuse surface:** `POST /v1/site/hit` is public and writes 1 KV entry per call; `sort=reactions` issue feeds are relatively expensive; reaction reads are capped at 5 pages (500 reactions) per issue and pending scans at 2 pages/200 issues -> newest 40.

## Configuration

`wrangler.toml` `[vars]` (edit in repo or Cloudflare dashboard and redeploy):

| Variable | Default | Notes |
| --- | --- | --- |
| `GITHUB_OWNER` | `IrulanSB` | Owner for all GitHub reads (`[A-Za-z0-9-]{1,39}`) |
| `ATLAS_REPO` | `siralim-atlas` | Repo for Atlas votes/pending/summary; repo mismatch invalidates cached votes/pending docs |
| `FE_REPO` | `FE-Field-Guide` | Repo for FE project metadata/summary and default cron warm-up |
| `ALLOWED_REPOS` | `siralim-atlas,FE-Field-Guide,IrulanSB.github.io,iru-api` | Generic `/v1/repos/:repo/*` allowlist (comma-separated, case-insensitive) |
| `CACHE_TTL_SECONDS` | `3600` | Fresh cache TTL in seconds; clamped >= 60 |
| `ALLOWED_ORIGIN` | `*` | CORS origin: `*` or comma-separated allowlist (e.g. `https://irulansb.github.io`); matching echoes `Origin` + `Vary: Origin`; not an auth boundary |
| `ATLAS_SITE_URL` | `https://irulansb.github.io/siralim-atlas/` | Homepage URL in summary and base for sharedBuilds Pages fallback |
| `FE_SITE_URL` | `https://irulansb.github.io/FE-Field-Guide/` | Homepage URL for FE project |

Secrets (never in `[vars]`, `api-config.json`, or committed files):

| Secret | Required | Notes |
| --- | --- | --- |
| `GITHUB_TOKEN` | No (recommended) | Optional fine-grained read-only PAT: Metadata read-only (mandatory), Issues read-only (issues/reactions/details), Contents read-only (releases). A classic no-scope public token also works; unauthenticated works with lower limits. Sent only in `Authorization: Bearer` to `api.github.com`; never logged, echoed, stored in KV, warnings or errors |

Binding: KV namespace **`IRU_KV`**. No routes, custom domains, R2, Durable Objects or paid add-ons are used. The source repo contains `wrangler.toml`, `src/core.ts`, `src/index.ts`, `src/core.test.ts`, `src/index.test.ts`, `package.json`/lock, `tsconfig.json`, `vitest.config.ts`, `.dev.vars.example` and `.gitignore`; no `.github/workflows/` exists.

## Deploying `iru-api` once (Cloudflare free plan)

Prerequisites: free Cloudflare account, Node.js/npm, cloned `iru-api` repository. No GitHub Actions or CI are used.

1. **Install and verify locally**

   ```bash
   npm install
   npm test          # 110 tests: 54 core + 56 index
   npm run typecheck
   ```

2. **Log in to Cloudflare** (browser OAuth once; alternatively set `CLOUDFLARE_API_TOKEN` in your shell):

   ```bash
   npx wrangler login
   ```

3. **Create the KV namespace and paste its id into `wrangler.toml`**

   ```bash
   npx wrangler kv namespace create IRU_KV
   ```

   Replace `REPLACE_WITH_YOUR_KV_NAMESPACE_ID` in `wrangler.toml` with the printed `id`. Optional preview namespace for remote dev: `npx wrangler kv namespace create IRU_KV --preview` and set `preview_id`.

4. **Create and store the optional read-only GitHub token** (recommended)

   GitHub Settings -> Developer settings -> Personal access tokens -> Fine-grained tokens: resource owner `IrulanSB`; repository access at least `siralim-atlas` and `FE-Field-Guide` (plus other repos in `ALLOWED_REPOS` such as `IrulanSB.github.io`, `iru-api`); repository permissions Metadata read-only (required), Issues read-only, Contents read-only. No write permissions. Store as a Worker secret:

   ```bash
   npx wrangler secret put GITHUB_TOKEN
   # paste the token when prompted (never commit it; .dev.vars is gitignored for local dev)
   ```

5. **Deploy**

   ```bash
   npx wrangler deploy
   # optional bundle validation without upload:
   npx wrangler deploy --dry-run
   ```

   Wrangler prints the free URL, e.g. `https://iru-api.your-subdomain.workers.dev`. No route/custom domain is configured. Hourly cron (`17 * * * *`) starts automatically; inspect via Cloudflare dashboard (Workers -> iru-api -> Logs/Triggers) or `npx wrangler tail`.

6. **Smoke-test**

   ```bash
   curl https://iru-api.your-subdomain.workers.dev/health
   curl "https://iru-api.your-subdomain.workers.dev/v1/atlas/votes?issues=12"
   curl https://iru-api.your-subdomain.workers.dev/v1/atlas/pending
   curl https://iru-api.your-subdomain.workers.dev/v1/site/summary
   curl -X POST -H "Content-Type: application/json" -d '{"path":"/"}' https://iru-api.your-subdomain.workers.dev/v1/site/hit
   curl https://iru-api.your-subdomain.workers.dev/v1/site/stats
   curl "https://iru-api.your-subdomain.workers.dev/v1/repos/FE-Field-Guide/releases?limit=5"
   curl "https://iru-api.your-subdomain.workers.dev/v1/repos/FE-Field-Guide/issues?labels=enhancement&sort=reactions&limit=20"
   ```

7. **Point the static apps at the Worker**

   Update `public/api-config.json` in Atlas (and the root portfolio / FE Field Guide `api-config.json`) to `{ "apiBaseUrl": "https://iru-api.your-subdomain.workers.dev" }` (no trailing slash), then rebuild/redeploy those static sites with their local scripts. Leave `{ "apiBaseUrl": "" }` to keep live backend disabled. Atlas uses the URL for `/v1/atlas/pending` and `/v1/atlas/votes?issues=...`; root uses `/v1/site/summary`, `/v1/site/hit` (once/browser/day) and `/v1/site/stats`.

## Local development (iru-api repo)

```bash
npm install
npm test          # Vitest with mocked fetch + in-memory KV; no network
npm run typecheck
npx wrangler dev  # local Worker on http://localhost:8787 with simulated KV
```

For a local token copy `.dev.vars.example` to `.dev.vars` and fill `GITHUB_TOKEN=github_pat_...`. Tests (`src/core.test.ts` 54 tests, `src/index.test.ts` 56 tests) never hit the network or deploy. `npm run deploy` / `npx wrangler deploy` is the only deploy action and requires Cloudflare login and a real KV namespace id.

## Federation to FE Field Guide and future apps

1. Add the public repo name to `ALLOWED_REPOS` (if not already present) and redeploy.
2. In the app, read `api-config.json` and enable live data only when `apiBaseUrl` is non-empty; always fall back gracefully on network/HTTP errors.
3. Use `GET /v1/repos/{repo}/releases?limit=N` for latest releases and `GET /v1/repos/{repo}/issues?labels=enhancement,roadmap&state=open&sort=reactions&limit=20` for roadmap/feature voting issues (GitHub reactions on issues, bounded previews, no auth for visitors). Single issue details come from `GET /v1/repos/{repo}/issues/{number}`.

```ts
type ApiConfig = { apiBaseUrl?: string };
async function getApiConfig(): Promise<ApiConfig> {
  try {
    const res = await fetch('./api-config.json', { cache: 'no-store' });
    if (!res.ok) return { apiBaseUrl: '' };
    const json = (await res.json()) as ApiConfig;
    return typeof json.apiBaseUrl === 'string' ? json : { apiBaseUrl: '' };
  } catch {
    return { apiBaseUrl: '' };
  }
}
async function loadReleasesAndRoadmap() {
  const { apiBaseUrl } = await getApiConfig();
  if (!apiBaseUrl) return null; // bundled/snapshot/offline fallback
  const base = apiBaseUrl.replace(/\/+$/, '');
  try {
    const [releasesRes, issuesRes] = await Promise.all([
      fetch(`${base}/v1/repos/FE-Field-Guide/releases?limit=5`),
      fetch(`${base}/v1/repos/FE-Field-Guide/issues?labels=enhancement,roadmap&state=open&sort=reactions&limit=20`),
    ]);
    if (!releasesRes.ok || !issuesRes.ok) return null;
    return { releases: await releasesRes.json(), issues: await issuesRes.json() };
  } catch {
    return null;
  }
}
```

Optional cross-device sync codes were considered and are **deferred**; there are no accounts, auth flows or write endpoints. Future apps can reuse the same Worker + `api-config.json` pattern.

## Privacy, security and CORS

- **Read-only public data:** only GitHub `GET` requests (`repos`, `releases`, `issues`, `reactions`) plus public static JSON (`raw.githubusercontent.com`/Pages fallback) and the KV hit counter. No GitHub writes, accounts, cookies, tracking scripts, or IP/UA/path storage. Anonymous daily visits are aggregate counts only on the root site; Atlas has no hit counter.
- **Bounded payloads:** pending previews allowlist public metadata and cap lengths; raw issue bodies, complete packets, gear/notes and full submission JSON never appear in responses or KV; release/issue bodies are excerpted (600/800 chars); titles/authors/labels bounded; pending capped at 40 rows/2 pages; issues scan capped at 50/1 page; reactions capped at 500/issue.
- **Token safety:** `GITHUB_TOKEN` is read only from Worker env/secret, used only as `Authorization: Bearer` to `https://api.github.com`, never logged/echoed/stored in KV/warnings, never sent to raw/Pages; `Link` next URLs are validated to stay on `api.github.com`; unexpected exceptions return generic `500 internal_error` with no stack trace or secret.
- **Cache poisoning:** KV docs are validated before use (version, repo, query, timestamps, shapes, bounds); malformed docs are ignored/refetched.
- **Headers:** every response is JSON with `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`. CORS defaults to `*` (`ALLOWED_ORIGIN`) because data is public read-only; `OPTIONS` returns `204` with `Access-Control-Allow-Methods: GET, POST, OPTIONS`, `Access-Control-Allow-Headers: Content-Type, Accept`, `Access-Control-Max-Age: 86400`. With an allowlist, a matching `Origin` is echoed with `Vary: Origin`; non-matching/no-Origin gets no CORS header. Tighten `ALLOWED_ORIGIN` if desired; CORS is not an auth boundary.
- **Abuse/cost:** public endpoints can be called by non-browser clients; monitor Cloudflare usage and rate-limit/disable `POST /v1/site/hit` or expensive `sort=reactions` queries at the edge if needed. Never put tokens in `api-config.json` or any static file.

## Troubleshooting

- **`403`/`429` from GitHub or `upstream_unavailable`:** unauthenticated GitHub is 60 requests/hour per shared egress IP. Add a fine-grained read-only `GITHUB_TOKEN` secret (5,000/hour) with access to each repo read and Metadata/Issues/Contents read-only permissions. Cached data serves `stale: true` for up to 30 days; a cold cache returns 503/zero errors.
- **Cron did not refresh everything:** cron runs at :17 UTC and warms only the default no-label open/reactions/limit=20 generic query; label/custom queries refresh lazily. Check `npx wrangler tail` or Cloudflare dashboard logs. Generic issues feed scans one page (max 50 issues) and is not exhaustive.
- **`repo_not_allowed` (403):** add the repo to `ALLOWED_REPOS` and redeploy. Summary projects use `ATLAS_REPO`/`FE_REPO`, not the allowlist.
- **`invalid_query` / `invalid_limit` (400):** labels must be <= 5 unique trimmed labels matching `[A-Za-z0-9][A-Za-z0-9 _.:/-]{0,39}`; `state` in `open|closed|all`; `sort` in `reactions|created|updated`; `limit` 1-30. Hit endpoint body must be a JSON object <= 1024 bytes; `path` starting `/` <= 256 chars.
- **No CORS header / browser blocked:** with an `ALLOWED_ORIGIN` allowlist the site's exact origin (scheme + host, e.g. `https://irulansb.github.io`) must be listed; wildcard `*` avoids this. Preflight returns 204 even for denied origins, just without `Access-Control-Allow-Origin`.
- **KV placeholder error on deploy:** run `npx wrangler kv namespace create IRU_KV` and paste the printed id into `wrangler.toml`; local `wrangler dev` works with simulated KV. KV is eventually consistent/non-atomic; concurrent writes can drop an update, and hit counts are best-effort and reset today at UTC midnight.
- **Site summary `stale: true` with `cached: false`:** rebuilt live but one or more joined vote counts came from stale cache; a later refresh can update them.
- **Reaction/pending truncation:** reactions cap at 500/issue (5 pages), pending at newest 40 (2 pages/200 scanned); older submissions remain visible on GitHub directly.
- **Static app shows no votes/In review:** `public/api-config.json` is empty or invalid, the Worker URL is unreachable, or the request failed; Atlas falls back to snapshot/offline mode silently by design. Check the file is served relative to the app base and has no trailing slash issues.
