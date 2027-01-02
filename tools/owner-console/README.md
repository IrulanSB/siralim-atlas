# Siralim Atlas — owner console (LOCAL ONLY, offline fallback)

> **Primary flow (v4.2+): use the in-app Owner page on the live site — `#/owner`,
> linked from the site footer next to Changelog.** It talks directly to the `iru-api`
> admin API from the browser (token entered once on the owner's browser) and
> **Approve & publish** writes the published build live with automatic cache
> invalidation — no terminal, local server, git commit, push or deploy step.
> This local Node console remains available as an offline/fallback tool for the
> pipeline scripts described below; its approval step still creates a local commit
> and is not required for publishing.
>
> **Community videos (v5.0.0, released 2027-01-01; live):** curation/admin of
> owner-curated Community videos lives in the in-app Owner console (`#/owner`,
> **Videos** tab) against the live Worker `/v1/admin/videos*` endpoints
> (`437f324`, version `36027a1d-f3aa-4445-913f-d7eba568efa4`; previous v5.0.0
> Worker `3b951e37`, version `064fe230-75bb-4d4a-83d5-fc4fbad87266`; `ATLAS_DB`
> video migrations applied, no pending migrations; previous live frontend v5.0.0 at
> `gh-pages` `0251fd1` / bundle `assets/index-Xr2p2_kN.js`).
> **v5.1.0 (2027-01-01; live — two-repo release: Worker redeployed first as `437f324` / version
> `36027a1d-f3aa-4445-913f-d7eba568efa4` with content-filter numeric hardening +
> 8s Turnstile siteverify timeout, no D1 migration applied/needed; then frontend
> `gh-pages` `ef4bbf746f00f4462cf3d64e825bc3190f1a9327` / main release commit `442a5c1` /
> bundle `assets/index-DK0ldGbw.js`; live `meta.json` 5.1.0 confirmed, read-only live smoke
> 30/30 in 556.6 s with zero console/script errors)** keeps the video endpoints,
> `/v1/admin/videos*` and in-app Owner Videos tab unchanged (bindings intact; cron
> preserved; 273/273 local Worker tests across 9 files + typecheck); the frontend
> consumes `/v1/videos` with live-empty semantics (an empty live list stays empty
> and never resurrects the static fallback; fallback only on error/null) and adds
> the Submit/Turnstile token-reset fix.
> This local fallback console is unchanged and has no video tools.
>
> **v5.2.0 release in progress (2027-01-02; NOT live yet — current live remains v5.1.0):** the in-app Owner page (`#/owner`) adds a **Video series** section in the Videos tab (list/add/edit/delete, playlist URL autofill hints, validation) backed by the uncommitted Worker `/v1/admin/video-series` GET/POST/PATCH/DELETE endpoints and pending `ATLAS_DB` migrations `0006_video_series.sql` + `0007_seed_video_series.sql` (release order: apply migrations → deploy Worker → deploy frontend; **TODO(release)** markers for applied migrations, Worker deploy commit/version, final live status). The in-app Owner page also gains ContextMenus on queue/pending edits/detail/revisions and video/series cards; shared codex/data public cleanup and homepage/video UI changes do not affect this local console. Worker local v5.2.0 tests are 290/290 across 10 files + typecheck; live Worker remains `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4` until release. Refresh `docs/screenshots` / final counts after release (**TODO(release)**).

A PC-only review console for the owner. It wraps the live `iru-api` admin API
(`https://iru-api.iru-api.workers.dev`) and the existing publish pipeline behind
a small Node server that listens **only on `127.0.0.1`** and serves a static UI.

- **Not deployed.** Nothing in this folder is part of the Vite build or GitHub Pages.
- **Zero new dependencies.** Node 18+ built-ins only (`node:http`, `node:fs`, `node:child_process`, `fetch`).
- **`ADMIN_TOKEN` never leaves this PC's Node process.** It is not sent to the browser,
  not put in URLs or command-line arguments, not logged, and is redacted from captured
  pipeline output before it is returned to the UI.

## Start

```powershell
# from the repository root
npm run owner-console
# or
node tools/owner-console/server.mjs

# options
node tools/owner-console/server.mjs --port 8788 --api-url https://iru-api.iru-api.workers.dev
```

Open <http://127.0.0.1:8788/> in a desktop browser on the same PC. Stop with `Ctrl+C`.

| Option / env | Default | Notes |
| --- | --- | --- |
| `--port <n>` / `PORT` | `8788` | Always bound to `127.0.0.1`; `0` picks a free port. |
| `--api-url <url>` / `IRU_API_URL` | `https://iru-api.iru-api.workers.dev` | `https` only; plain `http` is allowed only for `localhost`/`127.0.0.1`. |
| `ADMIN_TOKEN` | unset | Admin bearer token. Preferred source. |
| `IRU_API_TOKEN_FILE` | unset | Path to a local token file (overrides the default path). |
| `IRU_API_ADMIN_TOKEN_FILE` | unset | Legacy fallback for `IRU_API_TOKEN_FILE`. |
| default token file | `C:\Windows\Temp\opencode\iru-api\.admin-token.txt` | Same fallback as `pipeline/iru_api.py`. |
| `OWNER_CONSOLE_PYTHON` | unset (auto-detect) | Preferred Python 3 executable or launcher + args (for example `py -3`, or a quoted path with spaces) used to run `pipeline/submission_queue.py`. |
| `PYTHON` | unset (auto-detect) | Legacy fallback for the Python executable (`OWNER_CONSOLE_PYTHON` wins when both are set). |

`OWNER_CONSOLE_PYTHON` / `PYTHON` accept an executable plus optional launcher arguments
(`"C:\Program Files\Python313\python.exe"`, `py -3`, `uv`-managed `python.exe`, ...); both are
passed to `spawn` as an argument array with `shell: false` — no shell is ever involved.
When neither env var is set, the console probes candidates in order and picks the first working
Python 3:

1. project virtualenvs (`.venv`, `venv`: `Scripts\python.exe` on Windows, `bin/python3` / `bin/python` elsewhere),
2. Windows: `py -3`, then `python3` / `python` on `PATH`; macOS/Linux: `python3`, `python`,
3. `uv python find` (if `uv` is installed).

On Windows this deliberately **skips the Microsoft Store `python.exe` app-execution alias**
(it exits `9009` with "Python was not found") and **`.cmd`/`.bat` shims** such as uv's
`python.cmd` (Node cannot spawn those with `shell: false`). The selected interpreter is verified
with a real Python 3 probe at startup and printed in the startup banner, e.g.
`python:   C:\Users\...\uv\python\...\python.exe (Python 3.13.17; uv python find)`.
If no interpreter works, the server still starts (health/read-only routes work) and pipeline
actions return `500 pipeline_unavailable` with the attempted candidates, each failure's
stderr tail, and setup instructions.

Token resolution order (identical to `pipeline/iru_api.py`):
`ADMIN_TOKEN` env → `IRU_API_TOKEN_FILE` → `IRU_API_ADMIN_TOKEN_FILE` → the default
local token file. A missing token does not stop the server: health still works and
admin routes return `503 admin_token_missing` with instructions.

## What the UI does

- **Health chip** — `GET /api/health` proxies the Worker's public `/health` (no token
  sent) and shows whether the API is reachable and whether a token is configured.
- **Stats strip** — `GET /api/stats` proxies admin stats (counts, votes, reactions, KV).
- **Queue** — `GET /api/queue?status=…` with tabs `All`, `Pending`, `In review`, `Held`,
  `Needs changes`, `Approved`, `Declined` and counts from the admin queue. Summaries
  include `held`, `filterReasonCodes`, reviewer note, votes and meta.
- **Detail** — `GET /api/submission/:id` proxies the admin detail (full `meta`/`build`/`extras`)
  and enriches the party with creature/fusion names, spell names and local sprites from
  `public/data/*.json` + `public/sprites/` (read-only). Admin-only fields (`held`,
  `filterReasonCodes`, reviewer note/name, build hash, votes) are shown in a separate
  **ADMIN ONLY** box; public fields are shown separately. The raw admin JSON is available
  under a `<details>` block.
- **Activity log** — every action result and the captured pipeline stdout/stderr tail
  (last 8,000 chars per stream, 12,000 chars combined; token redacted) is shown in the
  session log, with a "Refresh queue" control and automatic refresh after each action.

The backend status names are `pending`, `in_review`, `approved`, `needs_changes`,
`declined`; `held` is a boolean flag (usually with `in_review`), exposed as its own
queue filter/count.

## Owner actions

All actions are serialized (one mutating action at a time; a concurrent request gets
`409 action_in_progress`). Every action asks for confirmation in the UI and explains
whether it writes/commits anything.

| UI action | Endpoint | What actually runs | Writes / commits? |
| --- | --- | --- | --- |
| Approve & publish | `POST /api/actions/approve` `{id, note?, slug?, reviewer?}` | `python pipeline/submission_queue.py approve <id> [--note …] [--slug …] [--reviewer …]` → `publish_submission.py --submission <id>` | Validates packet, generates Simulated evidence, writes `data/shared/approved/<slug>.json`, rebuilds `public/data/sharedBuilds.json` + `public/data/meta.json`, validates data, **creates a local git commit**, then PATCHes status=`approved`. **Never pushes or deploys.** |
| Needs changes | `POST /api/actions/needs-changes` `{id, note}` | `python pipeline/submission_queue.py needs-changes <id> --note <note>` | PATCHes status=`needs_changes` + reviewer note. No files, commit, push or deploy. |
| Decline | `POST /api/actions/reject` `{id, note}` | `python pipeline/submission_queue.py reject <id> --note <note>` | PATCHes status=`declined` + reviewer note. No files, commit, push or deploy. |
| Delete | `POST /api/actions/delete` `{id}` | `python pipeline/submission_queue.py delete <id>` | `DELETE /v1/admin/submissions/:id` (submission + votes + reactions). No git changes. Cannot be undone. |
| Merge duplicate | `POST /api/actions/merge` `{id, target}` | `python pipeline/submission_queue.py merge <id> --target <target>` | Moves votes/reactions to the target and deletes the source. No git changes. |
| Rebuild cache | `POST /api/actions/rebuild-cache` `{}` | `POST /v1/admin/rebuild-cache` via the server's admin client | Rebuilds pending + approved list caches in the Worker. Submissions untouched. |

**Deploying is separate.** After an approval the pipeline has only created a local
commit. Review it, push when ready, and run:

```powershell
npm run deploy
```

The console never runs `git push`, `npm run deploy`, or any deploy script. If an
approval fails after the local commit (for example the backend PATCH fails), the log
shows the pipeline's error and the committed files remain for manual recovery —
the pipeline itself reports the exact state.

## Security model

- Binds to `127.0.0.1` only (`server.listen({ host: '127.0.0.1' })`). Never `0.0.0.0`.
- Requires a loopback `Host` header (`127.0.0.1` or `localhost`, on the console port)
  on every request (DNS-rebinding guard).
- `POST /api/actions/*` requires all of:
  - an `Origin` header exactly matching the console origin (`http://<Host>`),
  - `X-Owner-Console: 1` (custom header forces a CORS preflight, which this server never grants),
  - `Content-Type: application/json`,
  - a JSON object body of at most 64 KiB,
  - `Sec-Fetch-Site` (when present) of `same-origin` or `none`.
- No CORS headers and no `OPTIONS` handler are provided; `GET`/`POST` only.
- Strict validation before anything runs: ids/slugs must start with a letter or digit and
  contain only `[A-Za-z0-9_-]` (no whitespace, leading dash, path characters, or shell
  metacharacters); slugs are lowercase kebab-case ≤ 80 chars; notes are ≤ 1000 chars with
  no control characters other than newline/tab; reviewer names are whitelisted; unknown
  actions, unknown fields and non-object bodies are rejected with `400`.
- Pipeline commands use `spawn(command, args, { shell: false })` with an argument array
  (including any resolved Python launcher arguments); notes are passed as a single `--note`
  argv element. Auto-detected interpreters are real executables; `.cmd`/`.bat` shims and Store
  alias stubs are never run through a shell. The token and API URL are passed in the child
  environment (`ADMIN_TOKEN`, `IRU_API_URL`) only — never on the command line.
- `ADMIN_TOKEN` is resolved per request on the server, sent only as `Authorization: Bearer`
  to admin endpoints (never to `/health`), and never included in any JSON response,
  HTML/JS/CSS asset, log line, or error message. Captured pipeline stdout/stderr/output
  is redacted (raw and URL-encoded token) before being returned or truncated.
- The UI renders **all** server/submission data through `textContent` and DOM APIs — no
  `innerHTML`, no HTML string templates, no inline event handlers, no inline scripts/styles.
  A strict CSP (`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:`)
  is sent with the HTML.
- Sprites are served read-only from `public/sprites/` only for filenames matching
  `spr_crits_battle_<digits>.png`; everything else under `/sprites/` is `404`.
- Static assets are a fixed whitelist (`/`, `/index.html`, `/app.js`, `/style.css`);
  there is no directory traversal or arbitrary file serving.
- The UI contains no mock/sample data; it shows only live API data (or explicit empty/error states).

The console is meant for the owner's PC. Do not port-forward it, put it behind a tunnel,
or add it to the deployed site.

## HTTP API summary (local server)

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/` (also `/index.html`, `/app.js`, `/style.css`) | Static console UI. |
| GET | `/sprites/spr_crits_battle_<n>.png` | Read-only local sprite. |
| GET | `/api/health` | Worker `/health` + `tokenConfigured`/`tokenSource` (no secret). |
| GET | `/api/stats` | `GET /v1/admin/stats` passthrough. |
| GET | `/api/queue?status=all&limit=&offset=` | `GET /v1/admin/queue` passthrough. |
| GET | `/api/submission/:id` | `GET /v1/admin/submissions/:id` + `enriched` party lookups. |
| POST | `/api/actions/approve` | Run pipeline approve. |
| POST | `/api/actions/needs-changes` | Run pipeline needs-changes (note required). |
| POST | `/api/actions/reject` | Run pipeline reject (note required). |
| POST | `/api/actions/delete` | Run pipeline delete. |
| POST | `/api/actions/merge` | Run pipeline merge (`target` required). |
| POST | `/api/actions/rebuild-cache` | Direct admin cache rebuild. |

Status codes: `400` validation/unknown field/query, `401` upstream rejected token, `403`
Host/Origin/custom-header, `404` missing submission/endpoint, `405` method, `409` another
action is running, `413` body too large, `415` wrong content type, `422` pipeline exited
non-zero (captured output included), `500` Python interpreter not found / pipeline could not
start (candidate attempts and captured stderr tail included), `502` upstream unreachable or bad
response, `503` token missing or upstream unavailable, `504` timeout.
The console never includes the upstream response body verbatim; messages are sanitized.

## Troubleshooting

- **Chip says "API offline" / health returns 502** — the Worker is unreachable. Check
  `IRU_API_URL`, network access, and `https://iru-api.iru-api.workers.dev/health` in a
  browser. Health does not use the token, so this is independent of `ADMIN_TOKEN`.
- **Chip says "token missing", admin routes return 503 `admin_token_missing`** — set
  `ADMIN_TOKEN`, or create/point to the token file:
  `C:\Windows\Temp\opencode\iru-api\.admin-token.txt` (or set `IRU_API_TOKEN_FILE`).
  Restart the console if you rely on an env var; the file is re-read per request.
- **Actions fail with `401 unauthorized` / log shows 401** — `ADMIN_TOKEN` on this PC does
  not match the Worker secret. Update the env/file. The token is never printed, so compare
  by re-copying it instead of reading it from console output.
- **`503 admin_unavailable`** — the Worker has no `ADMIN_TOKEN` secret configured
  (`npx wrangler secret put ADMIN_TOKEN` in the iru-api repo).
- **`503 database_unavailable`** — iru-api's storage is temporarily unavailable; retry later.
- **Port already in use** — pass `--port 8790` (or stop the other console instance).
- **Action returns 500 `pipeline_unavailable`** — Python could not be resolved/started, or the
  child exited during launch (for example Windows exit `9009` from the Microsoft Store
  `python.exe` alias stub, or `py` launcher exit `101`). Read the startup `python:` banner and
  the action message/output; the response lists attempted candidates and captured stderr.
  `python --version` in PowerShell can be misleading on Windows because PowerShell runs the
  earlier `python.cmd` shim while Node's shell-free spawn cannot. Set `OWNER_CONSOLE_PYTHON`
  to a real `python.exe` (for example the path printed by `uv python find`, or a launcher such
  as `py -3`; quote paths containing spaces), or install Python, then **restart** the console.
  Also verify `pipeline/submission_queue.py` exists relative to the repo root.
- **Action returns 422 `pipeline_failed`** — the pipeline ran and refused or failed; the activity
  log shows its stdout/stderr tail (for example preflight/validation errors, duplicate
  build, slug already exists, or a rejected note containing markup/links/emails).
  Nothing was deployed. If approve failed after committing, inspect `git log -1` and the
  pipeline's error message.
- **Action returns 409 `action_in_progress`** — another action is still running; wait for
  the activity log entry to finish and retry.
- **`EADDRINUSE` / server exits** — check the port option; the CLI prints a concise error.

## Tests

```powershell
node --test tools/owner-console
```

Uses Node's built-in test runner (`lib.test.mjs` + `server.test.mjs`; v5.1.0 61 tests, v5.2.0 final count **TODO(release)**) covering
token resolution precedence, API URL/port/Python selection, Python interpreter resolution
(env override with launcher args, project venvs, `py -3`, PATH search skipping Windows Store
aliases and `.cmd`/`.bat` shims, `uv python find`, failure diagnostics), launch-failure
classification, id/slug/reviewer/note validation, argv builders (no shell, single-element
notes, injection rejection, launcher args), the admin client (auth headers, error mapping,
timeouts), local lookups/enrichment, process capture/tails, static MIME types + CSP,
Host/Origin/custom-header/CSRF checks, body limits, unknown actions, action plumbing including
a real auto-detected Python running `submission_queue.py reject` against a local mock admin API
(no live calls), upstream error redaction, concurrency locking, and CLI parsing.
No live API calls or real mutations are made by the tests.

## Files

- `server.mjs` — local HTTP server, routing, CSRF/Host checks, proxy + action execution, CLI.
- `lib.mjs` — config/token resolution, validators, argv builders, admin client, lookups, process runner.
- `index.html`, `app.js`, `style.css` — static SPA (vanilla ES module, no dependencies).
- `lib.test.mjs`, `server.test.mjs` — `node:test` suites.
- `README.md` — this file.
