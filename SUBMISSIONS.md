# Shared builds - submission and owner review

**Shared builds** is the owner-approved player-built library. It starts empty in every fresh snapshot (`public/data/sharedBuilds.json` has 0 builds); no builds are seeded and nothing is published automatically. The public workflow uses a GitHub issue as the review thread plus an in-app **submission packet** (format v2).

1. Build or edit a Saved build in Atlas (partial parties of 1-6 creatures are allowed; empty slots must be pristine), then choose **Submit for review** from the build workspace More menu or from the build's row More menu on Home. This opens the build-context route **`/build/<id>/submit`** with the build workspace bar. The standalone `/submit` route redirects to Home.
2. The split-screen editor has three steps - **1 Describe**, **2 Preview**, **3 Submit** - plus a right rail with **Live preview** (Public card / Reviewer snapshot) and **Checks**. The build is fixed to the saved build on this route (edit it in the workbench or go back if you need another). Step 1 collects metadata and essentials-first commentary: required **Strategy & game plan** plus Turn order, Macros and Stat priorities, followed by a collapsed **More commentary (optional)** accordion holding the remaining format-v2 fields, content warnings and optional per-slot commentary. Step 2 reviews the public submission/privacy card, readiness summary and a collapsible **Packet JSON preview** (format v2). Step 3 is the ready-state action in the Checks rail.
3. Atlas runs client preflight (metadata, legality, party completeness, commentary caps, duplicate checks), builds a **formatVersion 2** packet, saves a **local receipt** on the device (with `buildId` and `buildHash`), copies the packet JSON to the clipboard and opens the GitHub issue form (`.github/ISSUE_TEMPLATE/submit-build.yml`, labels `submission` and `status:pending`). The button **Copy packet & open GitHub issue** stays disabled until blockers are cleared; the live preview and Checks jump to the field that needs attention.
4. The submitter signs in to GitHub (a GitHub account is required), pastes the packet JSON into the form's **Submission packet (JSON)** field, optionally fills **Supersedes (optional)** with an existing approved slug or `submissionId` when revising an existing Shared build, checks the public-content/legality/Simulated-evidence confirmations, and creates the issue. The issue is the public review thread; its URL can be pasted back into the local receipt on the confirmation screen or from the receipt list.
5. The owner triages on GitHub, then uses the queue helper and the one-command publisher locally:

   ```bash
   python pipeline/submission_queue.py list --check
   python pipeline/submission_queue.py show 42
   python pipeline/submission_queue.py approve 42 --note "Tested at RD 90"
   python pipeline/submission_queue.py approve 42 --slug cleric-wall-v2 --supersedes cleric-wall
   python pipeline/submission_queue.py needs-changes 42 --note "Please add the artifact tier"
   python pipeline/submission_queue.py reject 42 --note "Not a legal build"
   python pipeline/submission_queue.py refresh-reactions cleric-wall
   # or call the publisher directly:
   python pipeline/publish_submission.py --issue 42 --reviewer IrulanSB --note "Tested at RD 90"
   # also: --packet path/to/packet.json, --body-file issue-body.md, --dry-run, --no-commit, --no-gh,
   # --no-reactions, --skip-evidence, --slug <slug>, --supersedes <slug>, --force
   ```

   `pipeline/publish_submission.py` validates the packet strictly against `public/data/*.json`, computes deterministic **Simulated** evidence with `pipeline/sim_evidence.mjs` (esbuild-bundled `evaluateQuick` dummy + enemy benchmark summary, labeled Simulated), captures a reaction snapshot from the issue via `gh api repos/<repo>/issues/<N>/reactions` (counts only, never comments), writes the owner-approved input record to `data/shared/approved/<slug>.json` (including `issueNumber`, `evidence`, `reactions`, and revision linkage when supplied), rebuilds `public/data/sharedBuilds.json` and the `meta.json` ledger, validates all shards, and commits those files locally (unless `--no-commit`). It then flips the issue status label (`status:approved`, `status:needs-changes` or `status:declined`) and posts a standard review comment via `gh` (unless `--no-gh`). It never pushes or deploys. `pipeline/approve_submission.py` remains the underlying strict packet validator and packet-only writer; `pipeline/submission_queue.py` dispatches approve / needs-changes / reject to the publisher.
6. The owner pushes the local commit/PR, then deploys separately with `npm run deploy` (no GitHub Actions or CI). The approved build appears in the **Shared** tab (Shared is always visible, with an empty state when nothing is approved). Local receipts switch from **In review** to **Approved** (with a view link) when the loaded Shared builds shard contains a matching `submissionId`; the saved build's row shows an In review or Approved status chip from the same helper.

Approved builds publish with the public credit name (`author` / `credit`), reviewer display name, review/approval dates, an optional reviewer note, author commentary, optional public provenance links, tags, stage/optional tested RD, the validated canonical build, optional `issueNumber`, deterministic Simulated `evidence`, the GitHub reaction `reactions` snapshot and optional revision fields (`supersedes`, `revisionHistory`, `publishedRevision`). Approval covers legality, clarity and credit review, not a guarantee of meta strength. Edits to an approved build require a fresh review/revision; the published record stays live until the replacement is approved, rebuilt and merged. The owner may correct metadata or typos during review. A re-approval with `--force` on the same slug increments `publishedRevision`, and `--supersedes` continues the revision number and keeps prior entries in `revisionHistory`.

## Submission packet format v2

`src/lib/submissions.ts` builds and validates packets; `pipeline/approve_submission.py` validates them again on approval. **formatVersion 2** is current; legacy **formatVersion 1** packets remain accepted only for full six-creature parties using the legacy content allowlist (no v2 commentary fields). This is an abbreviated example - a real packet always has a fixed six-slot `party` array and the complete canonical fields:

```json
{
  "format": "siralim-atlas-submission",
  "formatVersion": 2,
  "submissionId": "sub_<lowercase base36>",
  "submittedAt": "2026-12-20T12:34:56.000Z",
  "content": {
    "title": "Cleric Angel Wall",
    "credit": "Test Player",
    "stage": "story",
    "rd": 60,
    "tags": ["beginner-friendly", "tanky"],
    "summary": "One or two sentences for the public card.",
    "strategy": "Required strategy & game plan: opening, turn order, gearing priorities, key perks/Anointments/Relics, weaknesses and caveats.",
    "turnOrder": "Optional opening/turn order commentary.",
    "macros": "Optional repeatable loops and combos.",
    "statPriorities": "Optional stat priorities.",
    "matchups": "Optional matchups.",
    "weakness": "Optional weaknesses and counters.",
    "whenToUse": "Optional when to pick this build.",
    "gate": "Optional unlock gates and requirements.",
    "mandatory": "Optional mandatory pieces.",
    "anointNotes": "Optional Anointment notes.",
    "relicNotes": "Optional Relic notes.",
    "changelog": "Optional revision notes.",
    "contentWarnings": ["Optional content warning line"],
    "experimental": false,
    "plannerUrl": "https://berated-bert.github.io/siralim-planner/...",
    "sourceUrl": "https://example.com/public-guide-or-video",
    "build": {
      "id": "canonical-build-id",
      "name": "Cleric Angel Wall",
      "createdAt": "2026-12-20T12:00:00.000Z",
      "updatedAt": "2026-12-20T12:00:00.000Z",
      "dataVersion": "2026-12-19",
      "notes": "",
      "specializationId": "spec:cleric",
      "party": [
        {
          "id": "slot_1",
          "creatureId": "creature:...",
          "fusionId": null,
          "artifact": {
            "typeId": "staff",
            "tier": 25,
            "extraUpgrade": false,
            "statSlots": [null, null, null],
            "trickSlots": [null, null],
            "spellSlotId": null
          },
          "artifactTraitId": null,
          "nether": {
            "enabled": false, "rarity": 0,
            "traitIds": [null, null, null], "spellIds": [null, null, null],
            "extraGemSlots": 0, "note": ""
          },
          "gems": [
            { "spellId": null, "tier": 1, "propertyIds": [null, null, null] },
            { "spellId": null, "tier": 1, "propertyIds": [null, null, null] },
            { "spellId": null, "tier": 1, "propertyIds": [null, null, null] }
          ],
          "notes": "Optional per-slot commentary (max 500 chars)."
        }
      ],
      "perkRanks": {},
      "anointments": [],
      "ascensionAllSpecs": false,
      "relics": [],
      "cardTargets": {},
      "guildTargets": {}
    }
  },
  "clientChecks": {
    "preflight": { "errors": 0, "warnings": 0, "info": 0, "creatures": 1 },
    "dataVersion": "2026-12-19"
  }
}
```

The example shows one filled slot and five pristine empty slots (a legal partial party in v2). In a real packet `build.party` always has a fixed six-slot array; empty slots have `creatureId: null` and pristine default gear.

### Build-context Submit layout (v3.0.0)

- **Route and header:** `/build/<id>/submit` opens with the build workspace bar; the page header shows **Shared builds**, `Submit: <build name>`, Back to build, Review issues and a three-step progress nav (**1 Describe**, **2 Preview**, **3 Submit**). The build is fixed and summarized at the top of Describe with **Edit in workbench**.
- **Split-screen editor:** the main column holds the numbered panels **01 Describe the build**, **02 Preview & finalize** and the submit action; the right rail holds the live preview and Checks. Mobile stacks them.
- **Essentials-first commentary:** Strategy (required) plus Turn order, Macros and Stat priorities sit in the open Essentials block with a live combined author-text counter. **More commentary (optional)** is a collapsed accordion containing Matchups, Weaknesses & counters, When to use, Acquisition / gate notes, Mandatory pieces, Anointment commentary, Relic commentary and Revision notes, plus Content warnings. All format-v2 fields remain available with the same limits; blank fields are omitted from the packet.
- **Live preview:** toggles between **Public card** (as readers will see the approved build header, tags, summary, commentary and party) and **Reviewer snapshot** (reviewer-facing build/details snapshot), updating as you type.
- **Checks rail:** Readiness (blockers jump to the field), Build (selection, party count, legality errors/warnings, spec), Metadata, Commentary and duplicate checks, plus the submit action **Copy packet & open GitHub issue** (runs preflight, saves a receipt with `buildId`/`buildHash`, copies the packet JSON, opens the issue form; a GitHub account is required to post).
- **After submit:** a confirmation panel repeats **Open GitHub Issue** and **Copy packet again**, notes the optional Supersedes field, and shows **Submissions on this device** receipts with status derived from the loaded Shared builds shard.

### Strict allowlists and safety

- Top-level, `content`, `clientChecks`, `preflight`, `build`, `party` slots, `artifact`, `nether`, `gems` and `relics` keys are **strict allowlists**. Unknown/private fields (email, Discord, phone, addresses, etc.) and obsolete declaration fields are rejected. Canonical builds drop unknown fields, legacy origin flags and `isSample`.
- **Public text only:** all public text fields (metadata, commentary, build/slot/Nether notes) reject HTML/script markup, `javascript:`/`vbscript:`, control characters and email addresses. Legacy/retired-library references and forbidden external provider references are rejected. HTML formatting is not supported; use plain text lines.
- **Duplicates in the app:** validation blocks an exact duplicate of an approved Shared build (`duplicate-approved`) or of a local in-review receipt with a matching canonical build hash (`duplicate-in-review`). The canonical build fingerprint ignores ids, names, timestamps and notes; slot-notes differences alone do not make a build distinct. Use a revised build and a fresh submission instead of resubmitting an identical one.
- **Duplicates on approval:** the publisher/approver rejects a duplicate `submissionId`, a duplicate title for the same specialization, and an identical canonical build payload against existing approved files and the current shard (unless overwriting the same slug with `--force`).
- **Size:** compact UTF-8 packet JSON max **131,072 bytes (128 KB)**. Packets are intentionally plain JSON with no embedded images/files.

### Quality bar and party rules

- Party: **1-6 resolving creatures** in the fixed six-slot array (format v2). Format v1 legacy packets require exactly **6 resolving creatures**.
- **0 legality errors** required; warnings are allowed, shown to the reviewer and listed by the approval CLI. `clientChecks.preflight.errors` must be 0 and `clientChecks.preflight.creatures` must equal the number of resolving party creatures (1-6 for v2, 6 for v1). `warnings` and optional `info` must be non-negative integers.
- Every empty slot must be **pristine**: `creatureId: null`; no fusion (`fusionId` blank), no artifact trait, no notes, artifact is absent or default (typeId null, tier 1, extraUpgrade false, blank stat/trick/spell slots), Nether disabled/rarity 0/blank targets/extraGemSlots 0/blank note, and gems are empty defaults (spellId null, tier 1, blank propertyIds). Slots with a null creature but any gear, gems, notes, Nether or fusion content are rejected.
- **Relic bearers** must point to a slot containing a resolving creature. Missing/invalid bearers, duplicates and legality issues are validated against the current snapshot rules (specialization/perks, Anointment caps including Royal Highborn, Relic uniqueness/bearer/rank, artifact type/tier/slots/materials, Nether limits, Spell Gem tiers/properties/class and slot counts, trait stacking warnings, card/guild targets).
- `build.notes` in the packet is limited to 2,000 characters and validated as public text, but the approved public record's `notes` are generated from approval/provenance metadata; author build notes are not carried over. Keep author strategy in **strategy**/commentary. Per-slot commentary lives in `build.party[i].notes` and is preserved (max 500 characters per slot); Nether notes are max 500 characters.

### Metadata limits

| Field | Rule |
| --- | --- |
| `title` | 3-70 chars, required, single line |
| `credit` | 2-60 chars, required public credit name |
| `stage` | Required: `story` (RD 1-64), `post-story` (RD 65+), `gotg` (RD 240+), `guilds` (RD 415+) |
| `rd` | Optional integer 1-600 (tested Realm Depth) or null |
| `tags` | <= 4 unique tags from the fixed vocabulary |
| `summary` | 20-160 chars, required |
| `strategy` | 80-4,000 chars, required |
| `plannerUrl` | Optional; must be `https://berated-bert.github.io/siralim-planner/...`; <= 500 chars; provenance only (never decoded) |
| `sourceUrl` | Optional public `https://` URL (video/post/guide); <= 500 chars; provenance only |
| `experimental` | Optional boolean (flags the build; auto-fill skips experimental builds while clean ones exist) |
| `contentWarnings` | Optional list of up to 10 lines, each 1-200 chars; omit when unused |

**Tag vocabulary** (max 4, unique): `beginner-friendly`, `budget`, `no-relics`, `endgame`, `boss-killer`, `speed-farm`, `auto-battler`, `tanky`, `glass-cannon`, `combo`, `low-apm`, `high-apm`, `realm-push`, `experimental`, `thematic`.

### Optional commentary fields and limits

All fields are optional in the packet; when present they must be non-empty plain text within limits. Compared with v1, v2 adds these fields (plus `contentWarnings`):

| Key | Label | Chars (min-max) |
| --- | --- | --- |
| `turnOrder` | Opening & turn order | 1-1,200 |
| `macros` | Macros & combos | 1-1,200 |
| `statPriorities` | Priorities (stats, perks & gear) | 1-800 |
| `matchups` | Matchups | 1-800 |
| `weakness` | Weaknesses & counters | 1-600 |
| `whenToUse` | When to use | 1-500 |
| `gate` | Acquisition / gate notes | 1-800 |
| `mandatory` | Mandatory pieces | 1-800 |
| `anointNotes` | Anointment commentary | 1-800 |
| `relicNotes` | Relic commentary | 1-800 |
| `changelog` | Revision notes | 1-400 |
| `contentWarnings` | Content warnings (list of lines) | up to 10 x 1-200 |

**Combined commentary cap:** `strategy` + all optional commentary fields + all `contentWarnings` lines must total **<= 12,000 characters**. This is separate from per-slot commentary (up to 500 chars per slot).

### Source decoding

`resolveSubmissionSource` accepts a Saved build or pastes of an Atlas `SA1...` share code, an Atlas `#/import/SA1...` / `?code=` share link, or an exported Atlas JSON build. It rejects external planner links and other URLs with a pointer to the optional provenance fields. On the build-context route the saved build is fixed, so the Share/import code is only needed for older standalone submission flows.

## Issue template expectation

- Template path: `.github/ISSUE_TEMPLATE/submit-build.yml`.
- Labels: `submission`, `status:pending` (maintainers flip status labels to `status:needs-changes`, `status:approved`, `status:declined`).
- Form fields: **`submission_packet`** textarea (label "Submission packet (JSON)", rendered as JSON), optional **`supersedes`** input (existing approved slug or `sub_...` id), required **`confirmations`** checkboxes (public content/no private details, 0 legality errors and unchanged packet, understands manual publication with Simulated evidence and reaction snapshot), and optional **`review_thread_notes`** textarea for reviewer context only.
- Issue-form URL: `https://github.com/IrulanSB/siralim-atlas/issues/new?template=submit-build.yml&title=...&labels=submission,status:pending`.
- `pipeline/approve_submission.py` and `publish_submission.py` extract the packet from: a raw packet file, a `### Submission packet` GitHub form section (plain or fenced JSON), any fenced ` ```json ` / `~~~json ` block, `<submission_packet>...</submission_packet>` tags, or the whole issue body. The template placeholder matches format v2 (`"formatVersion": 2`). `supersedes` is read from the issue form field or passed via `--supersedes`.
- Issues and packets are public - never include private contact details or personal information.

## Local storage

- Local receipts: `siralim-atlas.submissions.v1` - `{ id (submissionId), title, slugHint, buildId?, buildHash?, createdAt, issueUrl?, status? }` (max 100 receipts; malformed storage ignored safely). `buildHash` is the short canonical build fingerprint used to block duplicates of in-review submissions. Receipt status is derived by matching `submissionId` against `AppData.sharedBuilds.builds`; it flips to Approved when the approved shard is loaded. Saved rows use `savedSubmissionStatuses` / `submissionStatusForSavedBuild` to show **In review** or **Approved** chips for the originating `buildId`.
- Draft metadata (kept while editing the Describe form, including remembered credit name, commentary fields, contentWarnings and slot-note overlay): `siralim-atlas.submit-draft.v1` (no build payload, no private contact fields).
- Reusable exports from `src/features/submit/SubmitPage.tsx`: `useSubmissionReceipts`, `SubmissionReceiptList`, `SubmissionReceipts` (for Home or other pages).

## Owner pipeline details

### One-command publisher: `pipeline/publish_submission.py`

- Sources: `--issue N` (fetch via `gh issue view`), `--packet PATH` or `--body-file PATH` (mutually exclusive). `--repo` defaults to `IrulanSB/siralim-atlas`; `--reviewer` defaults to `IrulanSB`.
- Flags: `--note TEXT` (stored as public `reviewerNote` on approval, or required explanation for `--reject` / `--needs-changes`), `--slug` (lowercase kebab-case <= 80; default generated from `<spec> <title>` or `title`), `--supersedes SLUG` (existing approved slug or submissionId; continues revision and keeps history), `--force` (overwrite same slug after re-review; increments `publishedRevision`), `--reject` / `--needs-changes` (mutually exclusive with approval; require `--issue` and `--note`), `--skip-evidence`, `--no-reactions`, `--no-gh`, `--no-commit`, `--dry-run`, plus hidden test helpers `--data-dir`, `--approved-dir`, `--generated-at`.
- Approve steps: validate packet (allowlists, size, public text/contact/HTML rules, commentary bounds/cap, partial-party pristine rules and relic bearers, complete build legality) -> resolve slug/revision/supersedes -> compute Simulated evidence via `pipeline/sim_evidence.mjs` (fail-safe: aborts unless `--skip-evidence`) -> capture issue reaction snapshot via `gh api --paginate --slurp repos/<repo>/issues/<N>/reactions?per_page=100` (zeros + warning if unavailable; `--no-reactions`/`--no-gh` stores zeros as configured) -> write `data/shared/approved/<slug>.json` -> rebuild `public/data/sharedBuilds.json` and `meta.json` ledger via `pipeline/build_shared_library.py` -> run `pipeline/validate_data.py` -> `git add`/commit the three files (unless `--no-commit`; rolls files back on failure) -> flip the issue's `status:*` label via `gh issue edit` and post a standard review comment via `gh issue comment` (unless `--no-gh`).
- Standard review comment: the approval comment summarizes the approved slug/title, reviewer/note, Simulated evidence (coverage, dummy/enemy metrics, normalized score when present, with a Simulated disclaimer that it is a deterministic model estimate and not an in-game measurement), the captured GitHub reaction snapshot (`capturedAt`, total, net, up/down and other reactions), and the manual publication/deploy note. `--needs-changes` / `--reject` posts the reviewer's explanation plus the new status and next-step guidance. Comments are posted only to the issue thread; votes continue to come from reactions only.
- Status actions: `--needs-changes` flips to `status:needs-changes`; `--reject` flips to `status:declined`; both require `--issue` and `--note`, post a standard comment, and never touch published data. Never pushes or deploys.
- Legacy validator/writer: `pipeline/approve_submission.py` still handles `--packet`/`--body-file`/`--issue` with `--slug`, `--force`, `--dry-run`, `--reviewer`, `--note`, and is reused by both `publish_submission.py` and `submission_queue.py` for strict packet validation. It writes the approved input without the evidence/reaction/revision additions.

### Queue helper: `pipeline/submission_queue.py`

- `list [--check] [--json] [--limit N]` - lists open issues with labels `submission` + `status:pending`; `--check` fetches each body and prints preflight status; `--json` prints raw `gh` JSON; `--limit` defaults to 30.
- `show N` - fetch/validate an issue packet and print its summary/preflight.
- `approve N [--note ...] [extra publish flags...]` - dispatches to `publish_submission.py --issue N` with forwarded flags (e.g. `--slug`, `--supersedes`, `--dry-run`, `--no-gh`).
- `needs-changes N --note TEXT [--dry-run] [--no-gh]` and `reject N --note TEXT [--dry-run] [--no-gh]` - dispatch status changes.
- `refresh-reactions [SLUG] [--repo ...] [--dry-run] [--no-commit]` - re-captures reaction snapshots for one approved record or all approved records that have an `issueNumber`, writes/validates/rebuilds, and commits unless `--no-commit` (never pushes/deploys).

### Approved record schema additions (`pipeline/shared_fields.py`)

All fields are optional on approved inputs and the public shard; records written before these fields existed remain valid and are never required to add them. `pipeline/approve_submission.py`, `pipeline/build_shared_library.py` and `pipeline/validate_data.py` share the same validators/normalizers.

| Field | Shape / rules |
| --- | --- |
| `issueNumber` | Optional positive integer (submission GitHub issue number) in approved input and public record; reactions carry over by this number |
| `evidence` | Optional object, max 4096 compact bytes: `kind: "simulated"`, `generatedAt` ISO-8601 (<= 40 chars), `dataVersion` non-empty string, `coverage { exact, approx, unmodeled, exactPct, approxPct, modeledPct, unmodeledPct }` (non-negative ints; percentages 0-100 consistent with tier counts), `dummy { expectedDamage, ttkTurns (number or null), speed, consistencyPct }`, `enemy { survivabilityPct, control, reliabilityPct, ttkTurns, enemyHpRemainingPct? }`, optional `score` 0-100 and `assumptionsCount` non-negative int. Deterministic engine estimates only; labels use Simulated wording, never a game measurement |
| `reactions` | Optional object, max 2048 compact bytes: counts for `up`, `down`, `heart`, `laugh`, `hooray`, `confused`, `rocket`, `eyes` (each non-negative int <= 1e9), `total` (sum of all eight), `net` (`up - down`), `capturedAt` ISO-8601. Counts are GitHub issue reactions only, never comments |
| `supersedes` | Optional string <= 120 chars referencing a prior approved slug or submission id; must not reference the record's own slug/submissionId |
| `revisionHistory` | Optional list up to 20 entries, max 8192 bytes; each entry requires `revision` and allows only `revision`, `submissionId`, `approvedAt`, `supersedes`, `title`; revisions must be consistent with `publishedRevision` |
| `publishedRevision` | Already required integer >= 1; incremented by `--force` or by continuing a `--supersedes` chain |

`public/data/sharedBuilds.json` includes these optional fields on approved records. `pipeline/validate_data.py` honors the `SIRALIM_ATLAS_DATA_DIR` environment variable (default `public/data`) so tests/CI-like local runs can validate an alternate data directory without editing files.

### Builder and validator behavior

- `pipeline/build_shared_library.py` reads only `data/shared/approved/*.json` and public data, canonicalizes the public record (`id: shared:<slug>`, `build.id: shared-<slug>`, build name, slot ids `ssl-<slug>-N`, relic plan ids `srl-<slug>-N`, timestamps/dataVersion, recomputed extras, generated notes/provenance), sorts by slug and rejects the whole batch on any invalid record. The shard timestamp is deterministic (latest `approvedAt`, or snapshot date when empty). It never reads raw/pending/private submissions.
- `pipeline/approve_submission.py` / `publish_submission.py` reject duplicate `submissionId`, duplicate title for the same specialization and duplicate canonical build payload against existing approved files and the current shard (unless overwriting the same slug with `--force`). Warnings do not block; errors reject without writing.
- After an approval commit, push the branch/PR and deploy separately with `npm run deploy` (see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)). No GitHub Actions or CI runs any of this.

## Public display, voting and revisions

Each Shared build entry carries an **Approved build** badge, "Reviewed & approved by `<reviewer>`" with date and optional reviewer note, public credit, stage, optional tested RD, tags, summary, strategy, commentary, content warnings when present, party count (**Partial party - N/6 creatures** when fewer than six), optional **Revision N** badge/history, and provenance links when provided. The detail modal shows the complete canonical plan, **Community votes** section (net/up/down, breakdown of all eight reactions, source snapshot/live, captured time, **Vote on GitHub** and **Refresh votes**), **Simulated summary** (coverage tiers + dummy/enemy metrics + score/assumptions, labeled Simulated - a deterministic model estimate, not an in-game measurement), revision details, provenance and actions **Save a copy**, **Save & open Edit**, **Save & open Numbers**, **Save & open Playbook**. Copies remember the Shared origin (`originSharedId`) and approval is not a meta-strength guarantee.

Votes are GitHub reactions on the submission issue only: `+1` (up) adds +1, `-1` (down) subtracts 1, `net = up - down`; comments never count. Pending submissions returned by the optional backend `/v1/atlas/pending` appear under **In review** in the Shared tab (newest first, max 40, with Refresh, stale-cache indicator, preview title/spec/stage/party/votes/tags, detail modal and **Vote on GitHub**). Pending votes carry into the approved record via the same `issueNumber`; approval stores a snapshot in `reactions`. The app merges live counts over the shard snapshot using the optional `iru-api` Worker (one-hour API cache and one-hour local cache; `refresh=1` bypasses caches; failures fall back to snapshot/offline). With `public/api-config.json` left empty the app makes no community API calls and shows only bundled snapshot data.

## Tests

- `src/lib/submissions.test.ts` - packet validation/build, v2 partial parties and pristine slots, commentary fields/bounds/combined cap, content warnings, plain text/contact/HTML rules, URLs and planner provenance, source decoding, issue URL/formatting, slug/receipt helpers with `buildId`/`buildHash`, duplicate blocking, receipt persistence/approved matching, packet size caps. `src/lib/iruApi.test.ts` covers the backend client, cache TTL, normalization and graceful failure.
- `pipeline/test_approve_submission.py` - **40 tests**: packet extraction, strict allowlists, v2 partial-party acceptance and legacy v1 six-creature requirement, null-slot content and relic-bearer rejection, commentary bounds/cap, build legality/warnings, approval CLI dry-run/write/duplicate/force/slug, revision increment, issue fetch, duplicate title/payload rules, record shape and builder compatibility.
- `pipeline/test_build_shared_library.py` - **13 tests**: record normalization, strict allowlists/lengths, partial-party and commentary mapping, optional shared fields (`issueNumber`, `evidence`, `reactions`, `supersedes`, `revisionHistory`), deterministic rebuild, whole-batch failure and validator checks for direct shard edits.
- `pipeline/test_publish_submission.py` - **7 tests**: one-command approval/decline/needs-changes flows, evidence failure safety, reaction snapshot handling, supersedes/revision history, dry-run/no-commit/no-gh, file rollback and commit/label/comment commands.
- `pipeline/test_sim_evidence.py` - **2 tests**: deterministic `evaluateQuick` Simulated evidence shape, coverage/percent rounding and validation against `shared_fields`.
- `pipeline/test_submission_queue.py` - **7 tests**: queue listing/preflight display, show, approve dispatch, needs-changes/reject dispatch, reaction refresh and JSON/limit handling.
- `pipeline/test_extract_icons.py` - **15 tests** for the icon extractor (game-install decode check skipped when the game install is absent).
- Full suite: **1,269 Vitest tests across 94 files**; Python pipeline tests total **84** (40 + 13 + 15 + 7 + 2 + 7, documented in `docs/DATA.md`). `npm run data` validates `Validated 6609 records across 10 shards + 0 shared builds + 708 scenarios`. Browser smoke checks live in `scripts/smoke.mjs` (`npm run smoke`); there is no CI.
