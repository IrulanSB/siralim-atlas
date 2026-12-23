# Siralim Atlas — owner console (LOCAL ONLY)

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
| `PYTHON` | `python` on Windows, `python3` elsewhere | Python executable used to run `pipeline/submission_queue.py`. |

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
- Pipeline commands use `spawn(command, args, { shell: false })` with an argument array;
  notes are passed as a single `--note` argv element. The token and API URL are passed
  in the child environment (`ADMIN_TOKEN`, `IRU_API_URL`) only — never on the command line.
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
action is running, `413` body too large, `415` wrong content type, `422` pipeline failed
(captured output included), `500` pipeline could not start / internal, `502` upstream
unreachable or bad response, `503` token missing or upstream unavailable, `504` timeout.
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
- **Action returns 500 `pipeline_unavailable`** — Python could not be started. Verify
  `python --version` (or set `PYTHON` to the executable) and that
  `pipeline/submission_queue.py` exists relative to the repo root.
- **Action returns 422 `pipeline_failed`** — the pipeline refused or failed; the activity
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

Uses Node's built-in test runner (`lib.test.mjs` + `server.test.mjs`, 48 tests) covering
token resolution precedence, API URL/port/Python selection, id/slug/reviewer/note validation,
argv builders (no shell, single-element notes, injection rejection), the admin client
(auth headers, error mapping, timeouts), local lookups/enrichment, process capture/tails,
static MIME types + CSP, Host/Origin/custom-header/CSRF checks, body limits, unknown
actions, action plumbing, upstream error redaction, concurrency locking, and CLI parsing.
No live API calls or real mutations are made by the tests.

## Files

- `server.mjs` — local HTTP server, routing, CSRF/Host checks, proxy + action execution, CLI.
- `lib.mjs` — config/token resolution, validators, argv builders, admin client, lookups, process runner.
- `index.html`, `app.js`, `style.css` — static SPA (vanilla ES module, no dependencies).
- `lib.test.mjs`, `server.test.mjs` — `node:test` suites.
- `README.md` — this file.
