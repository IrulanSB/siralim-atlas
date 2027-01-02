# Shared builds — submission, moderation, voting and owner pipeline

**Current live status (v5.1.0, released 2027-01-01):** frontend **v5.1.0** is live at https://irulansb.github.io/siralim-atlas/ (`gh-pages` `ef4bbf746f00f4462cf3d64e825bc3190f1a9327`, main release commit `442a5c1`, bundle `assets/index-DK0ldGbw.js`; live `meta.json` 5.1.0 confirmed; read-only live smoke 30/30 in 556.6 s with zero console/script errors). The live Worker is **`437f324`** (full `437f32416bcb3655eb754fec52f5e780e2e5ffe1`) / version **`36027a1d-f3aa-4445-913f-d7eba568efa4`** (`/health` 200, `/v1/videos` 200 with 18 videos; 273/273 local Worker tests across 9 files + typecheck; no D1 migration applied or needed for v5.1.0; parent `3b951e37` was the v5.0.0 Worker). Previous live frontend was v5.0.0 (released 2027-01-01; `gh-pages` `0251fd1dc3e8be24da3c09aba8f64582f21d219a`, main release commit `ff67c9d`, bundle `assets/index-Xr2p2_kN.js`). The Submit flow below reflects live v5.1.0; older release notes (v4.4.0, Worker `6a08371`, Worker `a802b02`/`48caed1`, v4.13.0) are history. **v5.2.0 release in progress (2027-01-02; NOT live yet — v5.1.0 remains live):** version 5.2.0 is bumped in all five places (`BACKUP_VERSION = 1` stays); no submission schema/contract change. For Shared/submissions it adds ContextMenus on Submit receipts, MySubmissions, Shared build, Owner queue/pending edits/detail/revisions and video/series cards; removes private provenance from the public Shared page (Snapshot chip, Submission reviewer/ID card, Sources/provenance links/hints, Source Unknown line; Details heading **"Party loadout & team setup"**); hides public Unknown source labels/badges/claims/sections; Owner page adds a **Video series** section (Worker migrations `0006_video_series.sql` + `0007_seed_video_series.sql`, `/v1/admin/video-series*`, pending until release). Worker local v5.2.0 tests are 290/290 across 10 files + typecheck; Worker deploy commit/version, migrations applied, gate counts, smoke, gh-pages commit/bundle, live smoke and final live status are **TODO(release)**; live Worker remains `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4`.

**Shared builds** is the owner-approved player-built library. It starts empty in every fresh snapshot (`public/data/sharedBuilds.json` has 0 approved builds); no builds are seeded and nothing is published automatically. In v4 the public workflow is **backend-native**: the app posts submissions, revision targets and anonymous votes directly to the `iru-api` v4 service (`POST /v1/atlas/submissions`, `POST /v1/atlas/submissions/{id}/vote`, …), backed by Cloudflare D1. Users never need a GitHub account and are never sent to a GitHub issue. GitHub issues remain only as an **admin/legacy fallback** in the owner pipeline when no API URL is configured.

**Owner review and publishing (v4.3.0 + Pending edits UI, primary flow):** the primary flow is the in-app **Owner** page on the live site (**`#/owner`**, linked in the minimal **GitHub + Owner** footer). Enter your Worker **`ADMIN_TOKEN`** once on the owner's browser (kept privately: session-only by default, optional **Remember on this browser**, **Lock** clears it), review the live queue, and use **Approve & publish** (optional title/slug tweak), **Decline**, **Needs changes**, **Delete** or **Merge duplicate**; the **Pending edits** tab reviews owned submission edit revisions (Phase 2 live: Worker `65a1d2a` deployed and `0003_submission_edits.sql` applied 2026-12-28). Approving writes D1 and invalidates the public caches, so the build appears live in Shared builds immediately — **publish is automatic** with no terminal, local commit, git push or deploy step. The page copy is trimmed and no longer mentions local token-file paths, environment details or public-site hints. Declined and needs-changes submissions require a reviewer note and leave the active In review queue; public Shared is **approved-only** in v4.4 (no public status segments or pending/declined rows) while owners see local receipts via the Shared **Submissions** button and **Profile → Local submissions** (signed-in submitters also see My submissions). The in-app Owner page works from the browser against the Worker admin API; the local Node fallback console (`tools/owner-console`, `npm run owner-console`) and Python pipeline (`pipeline/submission_queue.py`) remain available offline. See [docs/BACKEND.md](docs/BACKEND.md#owner-page-owner-primary-and-local-fallback-console). **Historical Worker requirement for v4.4+ (previously deployed 2026-12-28, not the current live Worker):** commit `6a08371` (removes auth/revision Turnstile enforcement; sanitized siteverify error logging; 214 tests) was deployed 2026-12-28 before the v4.4.0 frontend (version `de6fa98b-6499-4e07-a668-10284f4ec0df`; no new D1 migration, none pending). The live Worker is `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4` (273/273 tests across 9 files + typecheck).

## Public submission flow (v4)

1. **Build or edit a Saved build** in the Workbench. Partial parties of **1–6** resolving creatures are allowed; any unfilled slot must be **pristine** (see [Quality bar and party rules](#quality-bar-and-party-rules)). The build workspace tabs are 4 tabs **Sheet · Numbers · Playbook · Acquisition** (Optimize + Upgrade are embedded one-page Numbers sections; v4.11.0 had them as Numbers sub-tabs; the old Team tab is folded into the Sheet's grouped boxes + Inspector editors; legacy `?mode=team` links canonicalize to Sheet; Compare is on the Builds page tab, not the top bar); open Submit from the Workbench or Builds saved-row **⋯** menu (**Submit build…** / **Submit build for review**) or a Submissions receipt's actions. The route is **`/build/<id>/submit`** with the 4-tab build workspace bar. Live v5.1.0 keeps the same Submit flow, schema and backend contract and adds the **Submit/Turnstile token-reset fix** (see Step 3 below). Historically v4.13.0 was live as a frontend-only release (released 2026-12-31; Worker `a802b02`/`48caed1` unchanged, no D1 migration) with the same Submit flow (UI changes on top of v4.12.0: Director's Cut homepage, Numbers Observatory Rail, expanded Acquisition, Compare solo, Codex mobile tabs/cards, icon-only Saved chip, PWA prompt fix and accuracy pass 3); the build is fixed on this route (edit it in the Workbench or use **Edit in workbench** if you need another). `/submit` redirects to Builds (`/builds`; `/` is the Welcome Home — Lean Director's Cut in live v5.1.0, Director's Cut Living Portal in v5.0.0 and v4.13.0, while v4.11.0 served the Builds landing there).
2. **Step 1 · Describe.** Required fields:

   | Field | Rule / UI |
   | --- | --- |
   | **Title** | 3–70 characters, single line |
   | **Credit** | 2–60 characters; public display name |
   | **Era** | Select one: Story (RD 1–64), Post-story (RD 65+), Gate of the Gods (RD 240+), Guilds (RD 415+) |
   | **Short summary** | 20–160 characters for the public card |
   | **Strategy & game plan** | 80–4,000 characters (plain text) |

   A truncated **More detail (optional)** accordion holds **Turn order** (≤1,200), **Macros** (≤1,200), **Stat priorities** (≤800), **Realm depth** (optional tested RD 1–600) and **Tags** (up to 4 from the fixed 15-tag vocabulary). The same step has an optional **Supersedes** revision selector (see [Revisions](#revisions-and-resubmission)) with a live changed-fields diff against the selected published revision. Drafts persist per build in local storage while you edit. Nothing is public until you reach Submit. The Describe panel is lean in v4.4 (one **Back to build** link; the old helper paragraph was removed, no required-field banner), and Strategy & game plan stays synced with Build notes.
3. **Step 2 · Preview.** Shows the public card as readers will see it (In review preview, title, credit, era/band, realm depth, tags, summary, commentary, party strip), the locally computed **Simulated evidence** charts (deterministic engine; labeled Simulated, not an in-game measurement) and the **Checks** rail: Ready/blocker count (shown once) and five checks — **Roster**, **Spec**, **Legal**, **Duplicate**, **Evidence**. Form-requirement blockers jump to the field or step that needs attention; build-rule blockers (legality errors, duplicates, empty party/slot content, relic bearer on an empty slot) and warnings are advisory reviewer-visible notes and never disable submission.
4. **Step 3 · Submit.** Summarizes the build, era/RD, Supersedes target (if any), backend status and any warnings, then renders the Cloudflare **Turnstile** widget for **new submissions only** (`appearance: 'interaction-only'` — invisible unless Cloudflare requires an interaction; **not rendered in revision mode**; historical note: Worker `6a08371` deployed 2026-12-28 before the v4.4.0 frontend removed auth/revision Turnstile enforcement; the live Worker is `437f324`). **Turnstile tokens are single-use (live v5.1.0):** the token is cleared and the widget reset (`turnstileReset` bumped) after **every** submit attempt outcome — any non-OK response (content/duplicate/validation/rate-limit/Turnstile), thrown network errors, and success; supersedes path too — because the Worker checks Turnstile before duplicate/content-filter and those rejections consume the token. The primary **Submit build** / **Submit revision vN** button is disabled while a required fresh Turnstile token is pending (only when a site key is configured and not in revision mode) with a lean inline **"Preparing verification…"** status (suppressed when the widget reports expired/error/unavailable). Error-banner **Retry** clears the error and resets Turnstile when the token is missing (never resends a stale/empty token) and submits only when a fresh token exists. **Revision mode** ignores Turnstile tokens and posts to `/v1/me/submissions/:id/revisions` with no Turnstile widget. New submissions send `{ build, meta, turnstileToken }` directly to `POST /v1/atlas/submissions`. The button is also disabled offline/without `apiBaseUrl` (`Submissions are offline — review backend is not configured`) and while required Describe fields, content-policy checks, packet-size limits or a missing build fail. Build-rule blockers and warnings are shown to the reviewer and do **not** disable Submit — the reviewer decides whether to approve or decline; a server rule-error response keeps its own message and Retry. `content_rejected`/`content_policy` errors say: "Submission was not accepted because it did not pass content checks — review your title, credit, summary, strategy, tags and build/slot notes, then retry. Nothing was saved." (the Worker never echoes the matched term/field). The first submission returns `201` with status **In review**; no GitHub issue is opened, copied or posted.
5. **Confirmation and receipt.** The success view shows **Submission received / In review**, the title, submission ID, submitted time, revision/supersedes details, the current reviewer note (if any), status chip, total count and actions **Open submission** (public `/shared/<slug-or-id>`), **Copy link**, **Submit another**, **Back to build**. A local receipt is saved on the device (`siralim-atlas.submissions.v1`). **Revisions:** if an approved receipt exists for this build, the page offers **Submit revision vN** and auto-selects the approved target in Supersedes unless you change it.
6. **Review.** The receipt starts as **In review** and is refreshed from `GET /v1/atlas/submissions/{id}` when the app syncs receipts (status, reviewer note, slug). Saved rows on **Builds** and the **Submissions** receipt panel (Shared toolbar) plus **Profile → Local submissions** show **In review**, **Approved**, **Needs changes** or **Declined**; approved receipts match Shared records and expose **View live**. **Shared is approved-only in v4.4** (live approved feed + committed snapshot, no public status segments/pending rows or pending feed fetches; bidirectional sortable columns, search/filters, pagination and the master-detail preview rail remain). The `/shared/<slug>` page shows **approved** builds only; unknown or unapproved ids show **Build not found** (not an approved shared build). A stale live approved feed shows an error + **Retry** when it is the only source.

No GitHub sign-in, issue form, packet paste or issue URL is part of the user flow in v4. Public text fields must be plain text without HTML/script markup, control characters, emails or private contact details; everything submitted is treated as public.

## Revisions and resubmission

- **Supersedes** accepts an existing **approved** Shared build slug or `sub_…` id. On the Submit page the selector offers approved Shared builds (spec-matching targets first) and approved local receipts; choosing one shows the next revision number (`vN`) and a field-by-field `from → to` diff of every changed public field against the published revision. The diff is a convenience preview; the backend/publisher computes the canonical revision.
- Revising creates a **new submission** linked to the previous one (`supersedes`), not an edit of the live record. The live Shared build remains unchanged until the revision is approved, published, rebuilt and deployed.
- The **Builds** Shared-toolbar **Submissions** receipt panel, **Profile → Local submissions** and `/shared/:id` receipts expose **Resubmit revision** (`/build/<buildId>/submit?revise=<receiptId>`), **Open submission**, **Copy link** and **Remove** (local receipt only). `needs_changes` and `declined` submissions can be revised by fixing the build and submitting a new revision linked to the prior revision; `declined` also includes the reviewer's note.
- Revision history is carried on approved records as `publishedRevision` plus optional `revisionHistory` entries (`revision`, `submissionId`, `approvedAt`, `supersedes`, `title`) and is shown on the Shared page.

## Owned submissions and edit revisions (Workstream D Phase 2)

Signed-in users own the submissions they create; guests keep anonymous unowned submissions. The Worker Phase 2 API is deployed in `iru-api` commit `65a1d2a` (migration `migrations/0003_submission_edits.sql`) with remote D1 migration applied 2026-12-28 (Phase 1 accounts/cloud builds commit `4387a99` + `0002_accounts.sql` likewise deployed/applied); see [docs/BACKEND.md](docs/BACKEND.md#owned-submissions--edit-revisions-workstream-d-phase-2---frontend) for the endpoint table and frontend notes.

- **Signed-in submit:** `POST /v1/atlas/submissions` sends `Authorization: Bearer <session>` when signed in (the submission is owned); guests send no header and stay anonymous. Expired/invalid sessions return `401 invalid_session`, clear the local session and never silently submit as guest. The Submit page states whether the submission is owned (`Saved to your account — edit later from My submissions`) or a guest submission.
- **My submissions (`#/profile`):** signed-in users see owned submissions with status chips (Pending / In review / Approved / Needs changes / Declined), revision number, live slug, timestamps, reviewer notes, open-revision status/notes and latest-revision notes; actions are **View live** (approved `/shared/:slug`), **Edit build** and **New submission**. Guests see **Local submissions** receipts on the same Profile page with truthful statuses and **View live** for approved matches. Refresh, Load more, loading, error and empty states are included; mobile layouts do not overflow.
- **Edit build:** fetches `GET /v1/me/submissions/:id`, chooses the base (open revision → newest `needs_changes`/`declined` revision → live row), clones the build into the local build store (or reuses the linked local copy) with Describe fields seeded, and opens `/build/<buildId>/submit?revision=<submissionId>` with the "Editing submission … — changes are a revision until approved" banner and Workbench link. Changes go through the same Describe/Preview/Submit steps and post to `POST /v1/me/submissions/:id/revisions` **without a Turnstile widget** (v4.4 + Worker `6a08371`, deployed 2026-12-28; historical — revisions remain token-free on the live Worker `437f324`); **no local submission receipt** is written (receipts for guest/new submissions are untouched). At most one open revision per submission: while pending/in review, Submit revision is disabled and explained; after `needs_changes`/`declined` the user edits and submits a fresh revision. Pending edits never change the live build, feeds or caches.
- **Owner review (`#/owner` → Pending edits):** lists open revisions (counts, title/live slug, owner username if provided, revision number, status/held, timestamps) and shows a structured Live → Proposed diff (`src/lib/submissionDiff.ts`) covering party creatures/spec, innate/fused/artifact traits, artifacts (type/tier/stat+trick materials/spell), netherstones, spell gems, relics, cards, guilds, perks/anointments, personality, gem slot bonus, slot/item/build notes, macros, and all submission metadata/extras/evidence. **Approve revision** (optional note, confirm) publishes the revision in place keeping the same id, slug and votes and invalidates caches; **Request changes** and **Decline revision** require a note and leave the live build untouched; `409 duplicate_build_hash` / `409 revision_not_open` responses are shown clearly. Existing Owner submission queue/detail/actions remain unchanged.

## Submission packet format v2

The client builds the same strict **formatVersion 2** payload used by the backend and owner pipeline (`src/lib/submissions.ts` builds/validates; `pipeline/approve_submission.py` and `pipeline/shared_fields.py` validate again on approval). Legacy **formatVersion 1** packets remain accepted only by the owner pipeline for full six-creature parties (no v2 commentary fields). Format v2 also keeps the full optional commentary set for backend/pipeline compatibility even though the v4 Describe form exposes only the five required fields plus More detail listed above. Abbreviated example (a real packet always has a fixed six-slot `party` array and the complete canonical build):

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

The example shows one filled slot and five pristine empty slots (a legal partial party in v2). Format v2 packets from the API are reconstructed from the stored `build` + `meta`/`extras`; `supersedes` may be passed as a slug or `sub_…` id.

### Metadata limits

| Field | Rule |
| --- | --- |
| `title` | 3–70 chars, required, single line |
| `credit` | 2–60 chars, required public credit name |
| `stage` | Required: `story` (RD 1–64), `post-story` (RD 65+), `gotg` (RD 240+), `guilds` (RD 415+) |
| `rd` | Optional integer 1–600 (tested Realm Depth) or null; `meta.realmDepth` is also accepted (API: 1–600) |
| `tags` | ≤ 4 unique tags from the fixed vocabulary (API: each ≤ 40 chars) |
| `summary` | 20–160 chars, required |
| `strategy` | 80–4,000 chars, required |
| `plannerUrl` | Optional; must be `https://berated-bert.github.io/siralim-planner/...`; ≤ 500 chars; provenance only (never decoded) |
| `sourceUrl` | Optional public `https://` URL; ≤ 500 chars; provenance only |
| `experimental` | Optional boolean |
| `contentWarnings` | Optional list of up to 10 lines, each 1–200 chars; omit when unused |

**Tag vocabulary** (max 4, unique): `beginner-friendly`, `budget`, `no-relics`, `endgame`, `boss-killer`, `speed-farm`, `auto-battler`, `tanky`, `glass-cannon`, `combo`, `low-apm`, `high-apm`, `realm-push`, `experimental`, `thematic`.

### Optional commentary fields and limits

| Key | Label | Chars (min–max) |
| --- | --- | --- |
| `turnOrder` | Opening & turn order | 1–1,200 |
| `macros` | Macros & combos | 1–1,200 |
| `statPriorities` | Priorities (stats, perks & gear) | 1–800 |
| `matchups` | Matchups | 1–800 |
| `weakness` | Weaknesses & counters | 1–600 |
| `whenToUse` | When to use | 1–500 |
| `gate` | Acquisition / gate notes | 1–800 |
| `mandatory` | Mandatory pieces | 1–800 |
| `anointNotes` | Anointment commentary | 1–800 |
| `relicNotes` | Relic commentary | 1–800 |
| `changelog` | Revision notes | 1–400 |
| `contentWarnings` | Content warnings (list of lines) | up to 10 × 1–200 |

**Combined commentary cap:** `strategy` + all optional commentary fields + all `contentWarnings` lines must total **≤ 12,000 characters**. Per-slot commentary (`build.party[i].notes`) is separate (max 500 chars per slot); Nether notes are max 500 characters. `build.notes` is limited to 2,000 chars and validated as public text, but approved public records generate their own notes/provenance; author guidance belongs in `strategy`/commentary.

### Strict allowlists and safety

- Top-level, `content`, `clientChecks`, `preflight`, `build`, party slots, `artifact`, `nether`, `gems` and `relics` keys are **strict allowlists**. Unknown/private fields (email, Discord, phone, addresses, etc.) and obsolete declaration fields are rejected. Canonical builds drop unknown fields, legacy origin flags and `isSample`.
- **Public text only:** all public text fields (metadata, commentary, build/slot/Nether notes) reject HTML/script markup, `javascript:`/`vbscript:`, control characters and email addresses. Legacy/retired-library references and forbidden external provider references are rejected. Use plain text; HTML formatting is not supported.
- **Packet size:** compact UTF-8 packet JSON max **131,072 bytes (128 KB)**; the API request body cap is **160 KB** and the `build` object is capped at **131,072 bytes**. Packets are plain JSON with no embedded images/files. The API PATCH body cap is 64 KB and vote bodies are capped at 4 KB.
- **API source decoding:** `resolveSubmissionSource` accepts a saved build or pastes of an Atlas `SA1...` share code, `#/import/SA1...` / `?code=` share link, or exported Atlas JSON build; external planner links are rejected with a pointer to optional provenance fields. On the build-context route the saved build is fixed.

### Quality bar and party rules

- **Party:** 1–6 resolving creatures in the fixed six-slot array (format v2). Format v1 legacy packets require exactly 6 resolving creatures.
- **Legality:** build-rule legality errors are advisory for submission (shown to the reviewer, who decides; 0 errors is recommended). `clientChecks.preflight.errors` records the error count, `creatures` equals the number of resolving party creatures, and `warnings`/optional `info` are non-negative integers. **Signature creatures** (Animatus, Herbling, Benthic Guardian) may appear **at most once in a party across primary and fusion slots** (`team-signature-duplicate-<creatureId>` error); the Workbench and optimizer enforce the same rule and the Submit flow flags it for the reviewer.
- **Pristine empty slots:** `creatureId: null`; no fusion (`fusionId` blank), no artifact trait, no notes; artifact absent or default (typeId null, tier 1, extraUpgrade false, blank stat/trick/spell slots); Nether disabled/rarity 0/blank targets/extraGemSlots 0/blank note; gems empty defaults (spellId null, tier 1, blank propertyIds). Any gear, gems, notes, Nether or fusion on a null-creature slot is flagged as an advisory blocker for the reviewer.
- **Relic bearers** should point to a slot containing a resolving creature. Missing/invalid bearers, duplicates and legality issues are validated against the current snapshot rules (spec/perks, Anointment caps including Royal Highborn, Relic uniqueness/bearer/rank, artifact type/tier/slots/materials, Nether limits, Spell Gem tiers/properties/class and slot counts, trait stacking warnings, card/guild targets); findings are advisory for the Submit flow and stored intact for the reviewer.
- **Duplicates in the app:** validation flags an exact duplicate of an approved Shared build (`duplicate-approved`) or of a local in-review receipt with a matching canonical build hash (`duplicate-in-review`) as an advisory blocker shown to the reviewer; it does not block submission and the reviewer may decline it. The canonical build fingerprint ignores ids, names, timestamps and notes; slot-note differences alone do not make a build distinct.
- **Duplicates on the backend:** D1 enforces a unique `build_hash`; a repeat returns **409 `duplicate_submission`**. (Revisions with `supersedes` are linked deliberately.)
- **Duplicates on approval:** the publisher/approver rejects a duplicate `submissionId`, a duplicate title for the same specialization, and an identical canonical build payload against existing approved files and the current shard (unless overwriting the same slug with `--force`).

## Public Shared page, voting and statuses

`/shared/:slug` is a full page (in-app; pending submissions resolve by `sub_…` id or slug). It shows hero badges (**Approved** or current status, revision, Experimental), title, public credit, spec/stage/RD/tags, summary, strategy and commentary, party loadout and team setup, **Simulated evidence** charts (computed by the same deterministic engine; labeled Simulated), **Community votes**, revision timeline and **Save a copy** / **Copy link**; the page has a ContextMenu. **v5.2.0 public cleanup (release in progress):** private provenance is removed publicly — no **Snapshot** chip, no **Submission reviewer/ID** card, no **Sources/provenance** links/hints and no **Source Unknown** line; the collapsed Details heading is **"Party loadout & team setup"**; public Unknown labels/badges/claims/sections are hidden (no fake mapping; neutral "Not documented" only where needed). Offline or on API failure it shows committed/cached data with Retry.

Status semantics and categories:

| Status | Meaning | Where it appears |
| --- | --- | --- |
| `pending` | Clean submission waiting for first review | Admin queue only (grouped with `in_review` in the admin queue; not shown in public Shared) |
| `in_review` | Waiting for review; includes held/suspicious submissions with an internal `held=1` flag | Admin queue; local receipt on Shared toolbar / Profile; not in public Shared (approved-only) |
| `needs_changes` | Reviewer requested changes; requires a reviewer note; submitter can fix and resubmit a new revision | Admin queue; receipt/submission page/Profile; not in public Shared (approved-only) |
| `declined` | Rejected; requires a reviewer note; not shown as In review | Admin queue; receipt/submission page/Profile; not in public Shared (approved-only) |
| `approved` | Published live Shared build (automatic on owner approval; visibility via live approved feed + snapshot) | Public **Shared (approved-only)**; `/shared/<slug>`; admin queue |

`held` is an internal boolean flag (usually with `in_review`), not a public status. Public endpoints never return `filterReasonCodes`, `held`, full admin metadata or internal reasons. Admin-only fields (`filterReasonCodes`, `held`, full build/meta) are never returned by public endpoints. **Live D1 note:** the held sample submission in the live database was **declined by the owner**, so it is no longer in the held/in-review queue and counts are live D1 values. The app merges live approved records from the status feed ahead of the committed snapshot, so approval appears live immediately without rebuilding static data; optional local pipeline history/shards remain available for offline exports.

### Anonymous voting and reactions (backend-native)

- **Writes:** `POST /v1/atlas/submissions/{id}/vote` with `{ vote: "up"|"down"|null, reaction?: "heart"|"laugh"|"hooray"|"confused"|"rocket"|"eyes"|null, ballotToken?, turnstileToken? }`; an optional separate `POST …/reaction` sets/changes the reaction. Only `pending`, `in_review` and `approved` submissions are votable (otherwise `409`). One ballot per submission (upsert by `submission_id + ballot_id`), changeable/removable; optional one reaction per ballot, aggregate counts only.
- **Ballot token:** the first vote requires Turnstile and the Worker returns an HMAC-SHA256 token `v1.<16-byte hex ballot id>.<sig>` (key from `BALLOT_SECRET`, falling back to `ADMIN_TOKEN`/`TURNSTILE_SECRET`). The app stores it per submission (`siralim-atlas.iru.ballots.v1:<id>`); subsequent changes send `ballotToken` (or `X-Ballot-Token`). Invalid token → `401 invalid_ballot`. No accounts, cookies or emails; the token is an opaque device ballot id, not identity.
- **Reads:** `GET /v1/atlas/votes?ids={id1},{id2}` (max 100 ids; legacy `?issues=` still supported), `GET /v1/atlas/submissions/{id}/votes` and `GET /v1/atlas/votes/summary?ids=…` return aggregate `up`, `down`, six reaction counts, `total` and `net` (plus the caller's own ballot when a valid token is supplied). The v4 UI shows net/up/down, total, breakdown of all six reactions, the ballot's own state, source (live/snapshot), captured time and Retry/error notes. There are **no GitHub-reaction voting controls or GitHub-account instructions anywhere in the user flow**.
- **Fallback:** when `public/api-config.json` has an empty/invalid `apiBaseUrl` (or the API is unreachable), the app makes no vote writes, displays cached/committed snapshot aggregates and, if a previously approved record carries a legacy `reactions` snapshot, displays it labeled as a snapshot. The PWA remains fully usable offline.
- **Rate limits (D1, hashed keys):** vote mutations 120/hour per IP; first-ballot attempts 10/10 min + 30/day per IP and 60/hour per ballot; submit attempts 10/10 min + 60/day per IP. Client IP is used only for Turnstile verification and rate-limit hashing; raw IPs/user-agents are not stored in D1 tables. See [docs/BACKEND.md](docs/BACKEND.md) for all endpoints, schema and security.

### Local storage and IndexedDB

- **Saved builds & snapshots (live since v4.8.0, still live in v4.9.0–v4.13.0):** the user's build library lives in IndexedDB `siralim-atlas-data` v1 (`builds` per-build records, `meta.order` + migration marker only), separate from `siralim-atlas-cache` and from the v4.8 snapshots DB `siralim-atlas-snapshots` v1 (store `snapshots`; legacy snapshot records migrate verified then clear). Legacy localStorage `siralim-atlas.builds.v1` migrates with read-back verification then is removed; if IndexedDB is unavailable/blocked builds fall back to localStorage `siralim-atlas.builds.v1` (never memory-only). Corrupt payloads are preserved in `.corrupt-backup` (never auto-deleted, including Reset settings; explicit row Clear or Delete everything only). v4.8 adds the synchronous CRC journal `siralim-atlas.builds.journal.v1` (written before the 300 ms idle / 1 s max wait, trimmed after verified commit, replayed at boot), prior-state marker `siralim-atlas.builds.state.v1`, strict IDB transactions/readback/`tx.commit()` on hidden, Web Locks + BroadcastChannel multi-tab merge, boot recovery of newest valid snapshot when the marker exists and the builds DB is missing/empty/corrupt (verify-new-before-prune), and Builds/Workbench delete Undo + `before-delete` (**Before delete**) snapshots (reasons `auto`, `before-import`, `before-delete-builds`, `before-delete`, `before-restore`). Import preserves auth/cloudSync/ballots/`.corrupt-backup`/journal/marker, writes builds before preferences and never imports snapshots. Rolling snapshots keep the newest 3, are excluded from backups and are never cleared by cleanup/Clear optimizer/API cache clear; Delete everything clears builds + snapshots + journal + state marker + corrupt backup. Worker `a802b02` + `48caed1` + `BACKUP_DB` (`iru-api-backups`, migration `0001_cloud_backup.sql` applied remotely, deployed 2026-12-29 before the frontend) powered the v4.8.0+ cloud backup (historical; since replaced by the v5.0.0 Worker `3b951e37` and the live v5.1.0 Worker `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4` with the same `BACKUP_DB`). Since v4.12.0, Settings → Storage & backup uses the numbered flow and `navigator.storage.persist()` is requested automatically at boot plus limited retries (no manual storage-protection button); legacy `persistAsked` is diagnostics only.
- **Receipts:** `siralim-atlas.submissions.v1` stores metadata only: `{ id (submissionId), title, slugHint, slug?, buildId?, buildHash?, createdAt, revision?, supersedes?, reviewerNote?, status?, updatedAt? }` (max 100; malformed data ignored safely). Detail snapshots ({ build, meta }, newest **12**) live in IndexedDB `siralim-atlas-cache` / `kv` under `receipt:<id>` and are hydrated into the session cache on load — never in localStorage (legacy localStorage snapshots are migrated and stripped; stale IDB snapshots are pruned). Status starts `in-review`; `syncReceiptsWithBackend` refreshes status/reviewer note/slug from `GET /v1/atlas/submissions/{id}` (up to 12 per call) and never deletes a receipt just because the backend lacks it. An approved Shared build in the loaded shard also wins as `approved`.
- **Drafts:** `siralim-atlas.submit-drafts.v2` stores per-build Describe drafts (no build payload); `siralim-atlas.submit-draft.v1` remains read for single-draft fallback. Slim backups exclude drafts, receipts, submission edit links and snapshots; importing older backups filters those excluded keys out. See [USAGE.md](docs/USAGE.md#settings-hub-settings).
- **Ballots, auth/sync and API caches:** ballot tokens (`siralim-atlas.iru.ballots.v1:<id>`), auth (`siralim-atlas.iru.auth.v1`) and cloud sync state (`siralim-atlas.iru.cloudSync.v1`) stay in localStorage and are excluded from slim backups. API response caches (pending, votes, subvotes, submission detail) live in IndexedDB `siralim-atlas-cache` / `kv` under `siralim-atlas.iru.*` (legacy localStorage cache keys are cleaned at boot); when IndexedDB is unavailable these regenerable caches fall back to memory, never localStorage (saved builds instead fall back to localStorage). Clearing API cache removes IDB cache entries + legacy local cache keys and preserves ballots/auth/cloudSync; older backups cannot refill any of these keys on import.

## Moderation and content filter

The public `POST /v1/atlas/submissions` handler (`src/atlas.ts` + `src/filter.ts`) runs deterministic checks with no AI/network calls:

- **Turnstile** verification is mandatory: if `TURNSTILE_SECRET` is not configured the Worker returns `503 turnstile_unavailable`; a failed/invalid token → `403 turnstile_failed`. Live Worker `437f324` adds an 8s `AbortController` timeout on the Turnstile siteverify fetch (abort → `network_error` → `turnstile_failed`). Payload validation errors return `400`; duplicate `build_hash` → `409 duplicate_submission`.
- **Deterministic filter** scans all public free-text fields (title, credit, era, summary, strategy, optional commentary, tags, content warnings, build name/notes, slot/Nether notes). It normalizes Unicode NFKC, strips zero-width/bidi/control characters, collapses whitespace, folds homoglyphs and common leet substitutions, and runs heuristics for links/domains, emails, phones, social handles, repeated characters, excessive caps, emoji and length limits against the bundled LDNOOBW lexicon (CC BY 4.0, attribution in [NOTICE.md](NOTICE.md)) plus repeat-collapse rules. **Live Worker `437f324` numeric hardening:** leet digit→letter folding applies only to tokens containing at least one letter (pure numeric tokens like `455`/`8008`/`7175` are not lexicon words; genuine leet like `a55`/`t357`/`m0ckb4dword` is still detected), and phone/contact detection requires real phone shapes with ≥10 digits (`100-200-300`/`500-1000-2000` are not contacts; thresholds unchanged: 2 phones → suspicious held; 3 phones or ≥2 contact types → reject `contact_spam`).
  - **Severe** reasons (`lexicon_match`, `excessive_links`, `contact_spam`) → **422 `content_rejected`** with a generic message; matched terms are never echoed, logged or stored. In the app, `content_rejected`/`content_policy` copy tells the submitter to review title, credit, summary, strategy, tags and build/slot notes and ends "Nothing was saved."
  - **Suspicious** reasons (`links_present`, `contact_info`, `excessive_caps`, `repeated_characters`, `excessive_emoji`, `length_limit`, `excessive_length`, or non-severe lexicon hits) → stored with status **`in_review`**, `held=1` and admin-only `filter_reason_codes`; the public response is a normal `201` (the submitter sees In review).
  - **Clean** → status **`pending`**.
- **Admin-only fields:** reason codes, held flag, full detail and reviewer notes are exposed only via `/v1/admin/*` endpoints protected by `ADMIN_TOKEN`. Public detail/pending feeds return bounded previews without builds, internal flags or reason codes.
- **Owner actions:** list queue by status, inspect, publish/approve (with note/evidence/slug), request changes, decline, delete, merge duplicate votes/submissions, rebuild cache. `needs_changes` and `declined` are set with an optional explanation stored as `reviewer_note` and displayed on the receipt/Shared page; deletes remove votes/reactions; merging copies votes/reactions into the target and deletes the source.

## Owner pipeline

### Owner page (`#/owner`, primary — no terminal)

The primary moderation workflow is the in-app **Owner** page on the live site (`https://irulansb.github.io/siralim-atlas/#/owner`, linked from the footer). It calls the Worker admin API directly from the browser:

- **Token:** enter your Worker **`ADMIN_TOKEN`** once in the owner's browser; it is sent only as `Authorization: Bearer` to the `iru-api` base URL and kept privately (session-only by default; optional **Remember on this browser**; **Lock** clears it). The token is never bundled in the app or committed, and the page shows concise unlock/action copy without local file paths, environment details or storage-mechanics commentary.
- **Queue:** tabs **In review / Approved / Declined / Needs changes / All** with counts from live D1; detail separates public fields from ADMIN ONLY fields (held, filter reason codes, reviewer fields) and shows the deterministic Simulated evidence. `401` locks the console (token not accepted); `429 rate_limited` surfaces the retry delay.
- **Approve & publish:** optional title/slug tweak, then PATCH `{status: "approved", ...}`. The Worker **publishes live immediately**, generating/validating the slug, setting approved timestamps, clearing held and invalidating the pending/approved caches. No terminal, local commit, push, deploy or static shard edit is required; the build appears in Shared after the next feed read/refresh. Confirmation/notice copy is trimmed to the action and effect.
- **Decline / Needs changes:** reviewer note required; PATCHes the status + note (and reviewer if set); the row moves out of the active In review queue into its own public category and receipt status. **Delete**, **Merge duplicate** (target id/slug) and **Rebuild cache** are also available, each with confirmation.
- **Tests:** Owner token storage, validation, PATCH builders and API error handling (including 401/429) are covered by the consolidated Vitest suite under `src/features/owner/`, and copy guards protect against local token paths/environment hints in Owner copy; the live Worker's `/v1/admin/*` API is covered by the `iru-api` repository suite (**273/273 tests across 9 files** + typecheck on live Worker `437f324`; historical v4.x counts were 144 tests across 4 files, 214/7 and 236/8).

### Local fallback owner console (PC-only, offline tool)

`npm run owner-console` starts a zero-dependency Node 18+ server (`tools/owner-console/server.mjs`) on **`http://127.0.0.1:8788/`** that wraps the live admin API and the existing pipeline. It is **never part of the Vite build, `dist/` or GitHub Pages**, binds `127.0.0.1` only, and never pushes or deploys (run `npm run deploy` separately after reviewing the local commit if you use the fallback pipeline). It remains useful offline or when you explicitly want the Python pipeline to validate/build evidence/commit local shards.

- **Token and config:** reads `ADMIN_TOKEN` server-side from the environment or its local fallback token configuration (see [tools/owner-console/README.md](tools/owner-console/README.md) for local fallback options). The token is never sent to the browser, URLs, argv or logs and is redacted from captured pipeline output. `IRU_API_URL` defaults to `https://iru-api.iru-api.workers.dev`.
- **Read/proxy:** health, admin stats, queue by status (All / Pending / In review / Held / Needs changes / Approved / Declined), and admin submission detail enriched locally with creature/spell names and sprites; admin-only fields are shown separately from public fields.
- **Actions (serialized, one mutation at a time):**

  | Console action | Pipeline/API call | Effect |
  | --- | --- | --- |
  | **Approve & publish** | `python pipeline/submission_queue.py approve <id> [--note] [--slug] [--reviewer]` → `publish_submission.py --submission <id>` | Validates packet, computes Simulated evidence, writes `data/shared/approved/<slug>.json`, rebuilds `public/data/sharedBuilds.json` + `meta.json`, validates data, creates a **local git commit**, then PATCHes status `approved` (Worker auto-publishes live on the PATCH). Never pushes/deploys. |
  | **Needs changes** (note required) | `submission_queue.py needs-changes <id> --note <note>` | PATCH `needs_changes` + reviewer note. |
  | **Decline** (note required) | `submission_queue.py reject <id> --note <note>` | PATCH `declined` + reviewer note. |
  | **Delete** | `submission_queue.py delete <id>` | `DELETE /v1/admin/submissions/{id}` with votes/reactions. |
  | **Merge duplicate** | `submission_queue.py merge <id> --target <target>` | Copies votes/reactions to the target and deletes the source. |
  | **Rebuild cache** | `POST /v1/admin/rebuild-cache` | Forces pending/approved KV feed caches. |

- **Security:** loopback Host check, exact Origin + `X-Owner-Console: 1` + JSON content-type on POST, strict id/slug/note/reviewer validation, 64 KiB body cap, argument-array `spawn(..., { shell: false })`, no CORS/OPTIONS, strict CSP, fixed static file whitelist, `textContent`-only rendering, token redaction. See [tools/owner-console/README.md](tools/owner-console/README.md) for options, HTTP status codes, security model and troubleshooting.
- **Tests:** **61 Node tests** (`node --test tools/owner-console`) cover token resolution, Python interpreter resolution and launch diagnostics, validation, argv builders, admin client, Host/Origin/header/body checks, CSP, redaction, locking and CLI; no live API calls or real mutations are made.

No backend change is required for the console or the in-app Owner page: both use the existing admin endpoints below and the existing `ADMIN_TOKEN`; Worker commits `0cb6bdd`, `023eea8`, `199ebb3` were deployed early in v4 and remain ancestors of the live Worker `437f324`.

### Backend admin mode (v4, default when configured)

Set `IRU_API_URL` (e.g. `https://iru-api.iru-api.workers.dev`) or pass `--api-url` to route queue/publisher calls through the iru-api v4 admin API. Admin auth uses `ADMIN_TOKEN` from the environment or the local tooling's fallback token configuration (see [tools/owner-console/README.md](tools/owner-console/README.md) for local fallback options). The token is sent as `Authorization: Bearer …` and is never printed or stored in output. `pipeline/iru_api.py` exposes the shared HTTP client used by both scripts.

```bash
export IRU_API_URL=https://iru-api.iru-api.workers.dev
# env ADMIN_TOKEN=...  (or local tooling token configuration)
python pipeline/submission_queue.py list --check
python pipeline/submission_queue.py list --status held
python pipeline/submission_queue.py list --status all --limit 50 --json
python pipeline/submission_queue.py show sub_abc123
python pipeline/submission_queue.py approve sub_abc123 --note "Tested at RD 90"
python pipeline/submission_queue.py approve sub_abc123 --slug cleric-wall-v2 --supersedes cleric-wall
python pipeline/submission_queue.py needs-changes sub_abc123 --note "Please add the artifact tier"
python pipeline/submission_queue.py reject sub_abc123 --note "Not a legal build"
python pipeline/submission_queue.py delete sub_abc123
python pipeline/submission_queue.py merge sub_dup --target sub_keep
python pipeline/publish_submission.py --submission sub_abc123 --reviewer IrulanSB --note "Tested at RD 90"
```

Exact flags and behavior:

- **`pipeline/submission_queue.py`** (`--api-url URL` global/target option; `--repo` accepted for legacy mode):
  - `list [--status pending|in_review|held|needs_changes|declined|approved|all] [--limit N] [--offset N] [--check] [--json]` — API mode calls `GET /v1/admin/queue`; `--limit` defaults to 30 (API max 200); `--status` defaults to `pending`; `--check` runs local preflight on each returned submission's reconstructed packet; `--json` prints the raw queue JSON.
  - `show ID|ISSUE` — API mode fetches admin detail and prints submission metadata + packet preflight summary; legacy mode fetches the GitHub issue.
  - `approve ID|ISSUE [extra publisher flags]` — API mode dispatches to `publish_submission.py --submission ID` (plus `--note`, `--slug`, `--supersedes`, `--force`, `--dry-run`, `--no-gh`, `--api-url`, etc.); legacy mode dispatches `--issue N`.
  - `needs-changes ID|ISSUE --note TEXT [--dry-run] [--no-gh] [--repo] [--api-url]` and `reject ID|ISSUE --note TEXT [--dry-run] [--no-gh] [--repo] [--api-url]` — `--note` is required; API mode PATCHes `status: needs_changes`/`declined` with `reviewer_note` and `reviewer`; dry-run makes no HTTP calls.
  - `delete ID [--dry-run] [--api-url]` — `DELETE /v1/admin/submissions/{id}` (API mode only).
  - `merge SOURCE --target TARGET [--dry-run] [--api-url]` — `POST /v1/admin/submissions/{source}/merge` with `{ "targetId": TARGET }` (API mode only).
  - `refresh-reactions [SLUG] [--repo] [--dry-run] [--no-commit]` — legacy GitHub mode only; re-captures GitHub reaction snapshots for one/all approved records with an `issueNumber`.
  - Hidden test helpers: `--data-dir`, `--offset`.
- **`pipeline/publish_submission.py`** — one-command approve/publish or status change. Exactly one source: `--submission ID` (admin API detail; id or slug), `--issue N` (legacy `gh issue view`), `--packet PATH`, or `--body-file PATH`. Other flags: `--api-url URL`, `--no-api` (skip backend PATCH), `--no-gh` (skip legacy GitHub actions), `--repo` (default `IrulanSB/siralim-atlas`), `--reviewer` (default `IrulanSB`), `--note TEXT`, `--slug`, `--force`, `--supersedes`, `--reject`, `--needs-changes`, `--skip-evidence`, `--no-reactions`, `--no-commit`, `--dry-run`; hidden test helpers `--data-dir`, `--approved-dir`, `--generated-at`.
  - **Approve flow:** validate packet strictly (allowlists, size, public text/contact/HTML rules, commentary bounds/cap, partial-party pristine rules and relic bearers, complete build legality) → resolve slug/revision/supersedes → compute deterministic **Simulated** evidence with `pipeline/sim_evidence.mjs` (aborts on failure unless `--skip-evidence`) → capture reaction snapshot (API mode: aggregate `votes`/`reactions` from the admin detail; legacy mode: GitHub issue reactions counts only, never comments; skip with `--no-reactions`) → write `data/shared/approved/<slug>.json` → rebuild `public/data/sharedBuilds.json` and `meta.json` via `pipeline/build_shared_library.py` → run `pipeline/validate_data.py` → `git add`/`git commit` those three files locally (unless `--no-commit`; rolls files back on failure) → PATCH `/v1/admin/submissions/{id}` with `status: "approved"`, `reviewer`, `reviewer_note`, `slug`, `evidence`, `revision_number`, `revision_history` (when revising) and `supersedes` (unless `--no-api`/`--no-gh`); the Worker auto-publishes live on this PATCH (auto slug if omitted, cache invalidation). Legacy mode flips labels `status:approved` and posts the review comment. Never pushes or deploys.
  - **Dry run:** fetches/validates + computes evidence only; no writes, no PATCH, no git, no comments.
  - **Status actions:** `--submission/--issue` with `--needs-changes` or `--reject` (+ required `--note`) PATCHes `status` (`needs_changes`/`declined`), `reviewer_note` and `reviewer`; legacy mode edits labels/comments. Never touches published data.
  - **Review comment / summary (legacy mode; API mode prints a local summary):** slug/title, reviewer/note, Simulated evidence (coverage, dummy/enemy metrics, score when present, with a Simulated disclaimer that it is a deterministic model estimate, not an in-game measurement), reaction snapshot (`capturedAt`, total, net, up/down and other reactions) and a manual publication/deploy note.
- **`pipeline/approve_submission.py`** — legacy strict validator/packet writer: `--packet PATH | --issue N | --body-file PATH` plus `--repo`, `--reviewer`, `--note`, `--slug`, `--dry-run`, `--force`. Writes one approved input record (no evidence/reactions/revision additions, no commit/rebuild/push). `packet_from_backend_submission()` converts admin detail to a format-v2 packet for both CLI tools; provenance note records `Submitted via iru-api backend review (submission <id>).`
- **Legacy GitHub mode** activates only when neither `IRU_API_URL` nor `--api-url` is set. It uses `gh issue list/view/edit/comment` and `gh api` reactions on issues labeled `submission` + `status:pending` (template `.github/ISSUE_TEMPLATE/submit-build.yml`). This is an admin/legacy fallback; the v4 in-app user flow never creates or links GitHub issues.
- **`pipeline/shared_fields.py`** validates optional approved-record fields shared by approver/builder/validator:

  | Field | Shape / rules |
  | --- | --- |
  | `issueNumber` | Optional positive integer (legacy GitHub submission issue) |
  | `evidence` | Optional object, max 4,096 compact bytes: `kind: "simulated"`, `generatedAt` ISO-8601 (≤40 chars), `dataVersion`, `coverage { exact, approx, unmodeled, exactPct, approxPct, modeledPct, unmodeledPct }` (consistent 0–100 percentages), `dummy { expectedDamage, ttkTurns, speed, consistencyPct }`, `enemy { survivabilityPct, control, reliabilityPct, ttkTurns, enemyHpRemainingPct? }`, optional `score` 0–100 and `assumptionsCount`. Deterministic estimates only; never labeled as a game measurement |
  | `reactions` | Optional object, max 2,048 compact bytes: counts for `up`, `down`, `heart`, `laugh`, `hooray`, `confused`, `rocket`, `eyes` (non-negative ints ≤1e9), `total` (sum), `net` (`up - down`), `capturedAt` ISO-8601. Legacy GitHub reaction counts only, never comments |
  | `supersedes` | Optional string ≤120 chars referencing a prior approved slug or submission id; must not reference the record's own slug/submissionId |
  | `revisionHistory` | Optional list ≤20 entries / 8,192 bytes; each allows only `revision`, `submissionId`, `approvedAt`, `supersedes`, `title`; consistent with `publishedRevision` |
  | `publishedRevision` | Required integer ≥1; incremented by `--force` or by continuing a `--supersedes` chain |

- **`pipeline/build_shared_library.py`** reads only `data/shared/approved/*.json` and public data, canonicalizes the public record (`id: shared:<slug>`, `build.id: shared-<slug>`, slot ids `ssl-<slug>-N`, relic plan ids `srl-<slug>-N`, timestamps/dataVersion, regenerated notes/provenance), sorts by slug and rejects the whole batch on any invalid record. The shard timestamp is deterministic (latest `approvedAt`, or the snapshot date when empty). It never reads pending/private/raw data.
- **`pipeline/sim_evidence.mjs`** takes `--build <path|-> [--data-dir DIR] [--generated-at ISO] [--pretty]` and prints the deterministic Simulated summary used for `evidence`.
- **Publishing with the Worker (v4.2+):** the admin PATCH with `status: "approved"` auto-publishes live (automatic slug generation/validation + cache invalidation). The local commit from `publish_submission.py` is optional for live visibility; run `npm run deploy` separately if you want the committed static Shared shard/snapshot refreshed. **No terminal is required for moderation** — use the Owner page (`#/owner`); the CLI/pipeline remains for offline/fallback or scripted builds. Nothing in the pipeline pushes, deploys or runs in GitHub Actions/CI.

### Admin API endpoints used by tooling

All admin routes require `Authorization: Bearer <ADMIN_TOKEN>` (or `X-Admin-Token`), compared in constant time; `ADMIN_TOKEN` unset → `503 admin_unavailable`, wrong token → `401 unauthorized`; repeated failed admin auth attempts → **`429 rate_limited`** with `Retry-After` / `retryAfter`. Tokens are never logged.

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/admin/queue?status=pending\|in_review\|held\|needs_changes\|declined\|approved\|all&limit=&offset=` | Queue counts + submissions (default status `all`; limit default 50, max 200; `held=1` rows are returned under `held`) |
| `GET` | `/v1/admin/submissions/{id}` | Admin detail: build, meta, extras, votes, `held`, `filterReasonCodes` (id or slug) |
| `PATCH` | `/v1/admin/submissions/{id}` | Update status, `title`, reviewer_note/reviewerNote, reviewer, slug, evidence, revision_number/revisionNumber, revision_history/revisionHistory, supersedes, held, filter_reason_codes/filterReasonCodes, clear_filter_reasons; `status: approved` **publishes live** (auto slug if omitted/validated, cache invalidation) |
| `DELETE` | `/v1/admin/submissions/{id}` | Delete submission with its votes/reactions (also removes live approved visibility) |
| `POST` | `/v1/admin/submissions/{id}/merge` | `{ targetId }` (or `{ sourceId }`/`{ into }` variants) copies votes/reactions to the target and deletes the source |
| `POST` | `/v1/admin/rebuild-cache` | Force pending + approved KV feed writes |
| `GET` | `/v1/admin/stats` | Queue/table stats from live D1 (the held sample was declined by the owner; counts are live values) |

Public endpoints are documented in [docs/BACKEND.md](docs/BACKEND.md) (including public status feeds `approved|in_review|pending|declined|needs_changes`). The in-app Owner page (`#/owner`) is the primary front-end over this API; the local fallback console (`tools/owner-console`, see [tools/owner-console/README.md](tools/owner-console/README.md)) is optional and adds no deployed backend surface.

## Tests

- Consolidated Vitest suites under `src/lib/`, `src/features/`, `src/components/` and `src/styles/` (see `README.md` and `AGENTS.md` for the current measured test ladder; run `npm run test:unit` for counts) cover submission packet build/validation, advisory build blockers vs required form gates, partial parties and pristine slots, commentary bounds/cap, public text/contact rules, URLs/provenance, slug/receipts, duplicate flags, revisions/supersedes diff, Turnstile-aware submit flow, drafts/receipts, signature max-one validation, trait swap/context-menu flows, InfoTip/glossary hover persistence, Owner token storage/validation/PATCH builders/API error handling and copy guards, backend client/status feeds/voting/revisions, and the Builds Shared library/search/filters/sort/pagination (plus v4.12.0 coverage: Welcome Home/showcase, one-page Numbers, phase-first Acquisition/copy prompt, Settings numbered flow/auto-persist, shared shortcuts, accuracy audit passes 1+2; v4.13.0 coverage: Director's Cut homepage, Numbers Observatory Rail/remembered ticks/2-step Upgrade, expanded Acquisition Farm default + Route toggle, Compare solo, Codex mobile tabs/cards, PWA update prompt, icon-only Saved chip, accuracy pass 3; v5.1.0 coverage: Submit/Turnstile token reset after every attempt outcome, Retry planning, revision-mode token-free path, Option D roster, personality matrix, guided Spec & Perks stack, Advisor triage, save-status popover, Lean Director's Cut homepage; and v5.2.0 coverage (release in progress; final counts TODO(release)): ContextMenus across Submit/MySubmissions/Shared/Owner surfaces, public Shared provenance cleanup + Unknown omission, approved-Shared-only homepage, Videos series/rotating Featured, Codex public cleanup, Numbers replay/smart filtering/new rail, async Upgrade evidence, cloud-sync data safety).
- `pipeline/test_approve_submission.py`, `test_build_shared_library.py`, `test_publish_submission.py`, `test_sim_evidence.py`, `test_submission_queue.py`, `test_iru_api.py`, `test_item_notes.py`, `test_acquisition_done.py`, `test_macros.py`, `test_personalities.py`, `test_riddle_templates.py` and related pipeline tests — packet validation, Shared library rebuild, publish/rewrite/revision flows, evidence, queue triage, admin client and shared-field parity. Run `python -m unittest discover -s pipeline -p "test_*.py"` (or `npm run test:py`) for current results.
- `pipeline/test_approve_submission.py`, `test_build_shared_library.py`, `test_publish_submission.py`, `test_sim_evidence.py`, `test_submission_queue.py`, `test_iru_api.py` — packet validation, Shared library rebuild, publish/rewrite/revision flows, evidence, queue triage and admin client. Run `python -m unittest discover -s pipeline -p "test_*.py"` for the current count (avoid stale totals).
- `tools/owner-console/lib.test.mjs` + `server.test.mjs` — v5.1.0 **61 Node tests** (v5.2.0 count **TODO(release)**; local fallback console unchanged, no video/series tools; `node --test tools/owner-console`): token resolution precedence, API URL/port/Python selection and interpreter discovery, id/slug/reviewer/note validation, argv builders (no shell, single-element notes, injection rejection, launcher args), admin client, lookups/enrichment, process capture/tails, launch-failure diagnostics, static MIME/CSP, Host/Origin/custom-header/CSRF checks, body limits, unknown actions, action plumbing including a real auto-detected Python against a local mock admin API, upstream error redaction, concurrency locking and CLI parsing. No live API calls or real mutations.
- **v4.4.0 summary (2026-12-28):** submissions still allow build-rule blockers/warnings (advisory; reviewer decides) while required Describe fields, content policy, packet size and missing build gate. v4.4 adds interaction-only Turnstile on new submissions and first live votes only (no Turnstile on Account/auth/revision flows), removes build-JSON sharing/export, makes public Shared approved-only with local receipts on the Shared toolbar + Profile, and updates the Describe/confirmation copy. Worker commits `4387a99` (Phase 1 accounts/cloud builds), `65a1d2a` (Phase 2 owned submissions + admin-reviewed edit revisions) and `6a08371` (removes auth/revision Turnstile enforcement + sanitized siteverify error logging, 214 tests) were deployed historically; the v4.4.0 Worker-first deploy on 2026-12-28 was version `de6fa98b-6499-4e07-a668-10284f4ec0df`, with D1 migrations `0002_accounts.sql` and `0003_submission_edits.sql` applied and none pending (now superseded by the live Worker `437f324` / version `36027a1d-f3aa-4445-913f-d7eba568efa4`, no v5.1.0 D1 migration). **v4.11.0** (2026-12-30, frontend-only; Worker `a802b02`/`48caed1` unchanged, no D1 migration): Vitest 50 files / 801 tests (fast 49 / 797), owner-console 61, full Python 178, `check:version` 4.11.0, smoke 30/30 locally and live; Upgrade folded into Numbers as 7th sub-tab + Target → Review plan → Apply wizard (4-tab workspace nav, legacy `/upgrade` redirect, target in URL, Next best upgrades with Simulated chips), Workbench Spec & Perks box redesign (seal, meters, rank pips/bars, anointment markers, +N more ranked, empty states), and Numbers sticky compact toolbar (single sticky 7-tab strip, 22px identity row with real Damage/Turns/Survivability readouts, in-panel Upgrade/Optimize offsets, reduced-motion instant). **Prior v4.10.0** (2026-12-30, frontend-only; Worker `a802b02`/`48caed1` unchanged, no D1 migration): Vitest 49 files / 793 tests (fast 48 / 789), owner-console 61, full Python 178, `check:version` 4.10.0, smoke 29/29 locally and live; Workbench motion pack (state-change-only sprite chute, active-slot rail glider, stat count-up/flash, trait collapse/stamp, Checks roll/pulse, class-color rails, reduced-motion instant end states). **Prior v4.9.0** (2026-12-30, frontend-only; Worker `a802b02`/`48caed1` unchanged, no D1 migration): Vitest 49 files / 789 tests (fast 48 / 785), owner-console 61, full Python 178, `check:version` 4.9.0, smoke 29/29 locally and live; 3-tab Workbench dock + sources on tooltips/peeks, blank-corner whole-box clicks/empty placeholders, Optimize as 6th Numbers sub-tab + legacy `/optimize` redirect + 5-tab workspace nav. **Prior v4.8.0** (2026-12-29, Worker-first two-repo release): Vitest 49 files / 785 tests (fast 48 / 781), owner-console 61, full Python 178, `check:version` 4.8.0, smoke 28/28 locally, Worker `a802b02`/`48caed1` 236 tests across 8 files deployed with `BACKUP_DB` `iru-api-backups` + `migrations_backup/0001_cloud_backup.sql` applied remotely before the frontend. **Prior v4.7.0** (2026-12-29, frontend-only; Worker `6a08371` unchanged): `python pipeline/validate_data.py` validates 6,609 records across 10 shards + 0 shared builds + 1,003 scenarios; smoke 25/25 for live; Worker `6a08371` was live then with 214 tests across 7 files (historical). Docs screenshots remain v4.1 captures until recaptured. No CI and no GitHub Releases. **v4.12.0** (released 2026-12-31, frontend-only; Worker `a802b02`/`48caed1` unchanged, no D1 migration): Vitest 52 files / 860 tests (fast 51 / 856), owner-console 61, full Python 178, validate 6,609 records / 1,003 scenarios, `check:version` 4.12.0, full smoke suite passed 30/30 sections locally against a fresh production preview (476.5 s); adds accuracy audit passes 1+2, phase-first Acquisition route/tools/copy prompt, topbar/chrome cleanup (Jobs removed, single Saved chip, Saved → Shortcuts → Account → Settings, contextual-only keyword lookup), numbered Settings flow + automatic persistence, unified shortcuts, one-page Numbers dashboard with sticky jump rail (8 sections incl embedded Optimize + Upgrade), and the animated Welcome Home at `#/` (Builds at `/builds`, `/showcase/:slug`, `/shared` → Builds Shared). **v4.13.0** (released 2026-12-31, frontend-only; Worker `a802b02`/`48caed1` unchanged, no D1 migration; `gh-pages` `d656aaa54aee7a0a763ef4824ca3bea8f6f4b878`): Vitest 52 files / 903 tests (fast 51 / 899), owner-console 61, full Python 178, validate 6,609, `check:version` 4.13.0, smoke suite 29/29 sections locally (`499.7 s`) and live (`512.4 s`; `numbers-sticky` retired; v4.12.0 baseline 30/30, 476.5 s local / 490.4 s live); meta 4.13.0 + bundle `assets/index-Dv8QAEc2.js`, Worker `/health` 200; adds accuracy pass 3, icon-only Saved chip, Compare solo scorecard, Codex mobile tabs/cards, PWA update prompt fix, enemy-only damage kinds, expanded Acquisition (Farm board default + Route toggle), Director's Cut homepage, and Numbers Observatory Rail + local-only remembered ticks + 2-step Upgrade; no submission schema/contract change.
