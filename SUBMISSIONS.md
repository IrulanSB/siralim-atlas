# Shared builds - submission and owner review

**Shared builds** is the owner-approved player-built library. It starts empty in every fresh snapshot (`public/data/sharedBuilds.json` has 0 builds); no builds are seeded and nothing is published automatically. The public workflow uses a GitHub issue as the review thread plus an in-app **submission packet** (format v2).

1. Build a Saved build in Atlas (or have an Atlas `SA1...` share code, `#/import/SA1...` link or exported JSON) and open **`#/submit`** (optionally `#/submit?build=<savedId>`). The split-screen editor has a 4-step progress bar (**Choose build → Describe → Preview → Submit**), a main editor column, and a right rail with **Live preview** (Public card / Reviewer snapshot toggle) and **Checks**.
2. Step 1 **Choose the build** selects a Saved build or loads a pasted share code/link/JSON with a party/legality preview. Step 2 **Describe the build** collects metadata and essentials-first commentary: required **Strategy & game plan** plus Turn order, Macros and Stat priorities, followed by a collapsed **More commentary (optional)** accordion holding the remaining format-v2 fields, content warnings and optional per-slot commentary. Step 3 **Preview & finalize** shows the public-card readiness summary and a collapsible **Packet JSON preview** (format v2). Step 4 **Submit** is the ready-state action in the Checks rail; Atlas runs client preflight (metadata, legality, party completeness, commentary caps), builds a **formatVersion 2** packet, saves a **local receipt** on the device, copies the packet JSON to the clipboard and opens the GitHub issue form (`.github/ISSUE_TEMPLATE/submit-build.yml`). The button stays disabled until blockers are cleared; the live preview and Checks jump to the field that needs attention.
3. The submitter signs in to GitHub (a GitHub account is required), pastes the packet JSON into the form's **Submission packet (JSON)** field and creates the issue. The issue is the public review thread; its URL can be pasted back into the local receipt (on the confirmation screen or from the receipt list).
4. The owner reviews/comments/labels the issue on GitHub and runs the approval CLI locally:

   ```bash
   python pipeline/approve_submission.py --issue 42 --reviewer IrulanSB --note "Tested at RD 90"
   # or: --packet path/to/packet.json / --body-file issue-body.md
   # add --dry-run to validate without writing, --slug <slug> to override, --force to overwrite an existing slug after re-review
   ```

   The CLI validates the packet strictly against `public/data/*.json` and writes the owner-approved input record to `data/shared/approved/<slug>.json`. It never commits, pushes or rebuilds the public shard.
5. The owner rebuilds and verifies locally, then commits and opens a PR:

   ```bash
   npm run data   # rebuilds gameplay/scenario/Atlas guide shards + public/data/sharedBuilds.json, then validates
   npm test       # 1,173 Vitest tests across 87 files
   ```

   Commit `data/shared/approved/<slug>.json` and the regenerated `public/data/sharedBuilds.json`, open a PR and merge. Deployment is a separate local step: `npm run deploy` pushes the built site to the `gh-pages` branch (no GitHub Actions or CI; see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md)).
6. The approved build appears in **Shared builds** (the tab appears once at least one build is approved). Local receipts switch from **In review** to **Approved** (with a view link) when the loaded Shared builds shard contains a record with the same `submissionId`. Tracking is local only; there is no backend or live polling.

Approved builds publish with the public credit name (`author` / `credit`), reviewer display name, review/approval dates, an optional reviewer note, author commentary, optional public provenance links, tags, stage/optional tested RD and the validated canonical build. Approval covers legality, clarity and credit review, not a guarantee of meta strength. Edits to an approved build require a fresh review/revision; the published record stays live until the replacement is approved, rebuilt and merged. The owner may correct metadata or typos during review. A re-approval with `--force` on the same slug increments `publishedRevision`.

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

### Submit page layout (v2.1.0)

- **Split-screen editor:** left column holds the numbered panels **01 Choose the build**, **02 Describe the build** and **03 Preview & finalize**; right rail holds the live preview and Checks. Mobile stacks them.
- **Essentials-first commentary:** Strategy (required) plus the three essential optional fields (Turn order, Macros, Stat priorities) sit in the open Essentials block with a live combined author-text counter. **More commentary (optional)** is a collapsed accordion containing Matchups, Weaknesses & counters, When to use, Acquisition / gate notes, Mandatory pieces, Anointment commentary, Relic commentary and Revision notes, plus Content warnings. All format-v2 fields remain available with the same limits; blank fields are omitted from the packet.
- **Live preview:** toggles between **Public card** (as readers will see the approved build header, tags, summary, commentary and party) and **Reviewer snapshot** (reviewer-facing build/details snapshot), updating as you type.
- **Checks rail:** Readiness (blockers jump to the field), Build (selection, party count, legality errors/warnings, spec), Metadata and Commentary checklists, plus the submit action **Copy packet & open GitHub issue** (builds packet, saves receipt, copies JSON, opens the issue form; a GitHub account is required to post).
- **Progress:** the four-step nav (Choose build, Describe, Preview, Submit) tracks the active panel and offers Back/Next and jump-to-step controls. Submission never posts automatically; preflight still runs client-side and again in `pipeline/approve_submission.py`.

### Strict allowlists and safety

- Top-level, `content`, `clientChecks`, `preflight`, `build`, `party` slots, `artifact`, `nether`, `gems` and `relics` keys are **strict allowlists**. Unknown/private fields (email, Discord, phone, addresses, etc.) and obsolete declaration fields are rejected. Canonical builds drop unknown fields, legacy origin flags and `isSample`.
- **Public text only:** all public text fields (metadata, commentary, build/slot/Nether notes) reject HTML/script markup, `javascript:`/`vbscript:`, control characters and email addresses. Legacy/retired-library references and forbidden external provider references are rejected. HTML formatting is not supported; use plain text lines.
- **Duplicates:** approval rejects a duplicate `submissionId`, a duplicate title for the same specialization, and an identical canonical build payload (ignoring ids/names/timestamps/notes; slot-notes differences alone do not make a build distinct). Use a revised build and fresh submission instead of resubmitting an identical one.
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

`resolveSubmissionSource` accepts a Saved build or pastes of an Atlas `SA1...` share code, an Atlas `#/import/SA1...` / `?code=` share link, or an exported Atlas JSON build. It rejects external planner links and other URLs with a pointer to the optional provenance fields.

## Issue template expectation

- Template path: `.github/ISSUE_TEMPLATE/submit-build.yml`.
- Labels: `submission`, `status:pending` (maintainers may add e.g. `status:needs-changes`, `status:approved`, `status:declined`).
- Form textarea id/field: **`submission_packet`** (label "Submission packet (JSON)").
- Issue-form URL: `https://github.com/IrulanSB/siralim-atlas/issues/new?template=submit-build.yml&title=...`.
- `pipeline/approve_submission.py` extracts the packet from: a raw packet file, a `### Submission packet` GitHub form section (plain or fenced JSON), any fenced ` ```json ` / `~~~json` block, `<submission_packet>...</submission_packet>` tags, or the whole issue body. The template placeholder matches format v2 (`"formatVersion": 2`).
- An optional **Additional context for the reviewer** field is for provenance/review history only; the packet is the source of truth. Issues and packets are public - never include private contact details or personal information.

## Local storage

- Local receipts: `siralim-atlas.submissions.v1` - `{ id (submissionId), title, slugHint, buildId?, createdAt, issueUrl?, status? }` (max 100 receipts; malformed storage ignored safely). Receipt status is derived by matching `submissionId` against `AppData.sharedBuilds.builds`; it flips to Approved when the approved shard is loaded.
- Draft metadata (kept while editing the Submit form, including remembered credit name, commentary fields, contentWarnings and slot-note overlay): `siralim-atlas.submit-draft.v1` (no build payload, no private contact fields).
- Reusable exports from `src/features/submit/SubmitPage.tsx`: `useSubmissionReceipts`, `SubmissionReceiptList`, `SubmissionReceipts` (for Home or other pages).

## Owner CLI details

`pipeline/approve_submission.py`:

- Reads packet from `--packet PATH` or `--body-file PATH`, or fetches a GitHub issue with `gh issue view N --repo <repo> --json title,body,author,url,state,labels` (`--issue N`, default repo `IrulanSB/siralim-atlas`).
- Options: `--reviewer` (default `IrulanSB`; 1-60 plain chars), `--note` (stored as public `reviewerNote`, max 1,000 chars), `--slug` (explicit lowercase kebab-case <= 80; default generated from `<spec> <title>` or `title` when any-spec), `--dry-run` (validate/print only, write nothing), `--force` (overwrite the same slug after re-review, increments `publishedRevision`), hidden `--data-dir` / `--approved-dir` for tests.
- Validates format v1/v2 allowlists, packet size, public text/contact/HTML rejection, commentary bounds and combined cap, partial-party pristine rules and relic bearers, and the complete build legality against current shards (creatures, fusion, specialization/perks, Anointments caps, Relics, Artifacts, Nether, Spell Gems and properties, cards, Guilds, warnings). Warnings do not block; errors reject without writing.
- Rejects duplicate `submissionId`, duplicate title for the same specialization and duplicate canonical build payload against existing approved files and the current shard (unless overwriting the same slug with `--force`). Generates a collision-checked slug.
- Writes only `data/shared/approved/<slug>.json` with the strict approved-input allowlist:
  `slug, name, credit, author, description (summary), setup (strategy), stage, rd, experimental, tags, [optional commentary: whenToUse, mandatory, gate, weakness, turnOrder, macros, statPriorities, matchups, anointNotes, relicNotes, changelog, contentWarnings], reviewer, reviewerNote?, reviewedAt, approvedAt, publishedRevision, submissionId, sourceUrl?, plannerUrl?, provenanceNote, build`.
- The builder (`pipeline/build_shared_library.py`) reads only `data/shared/approved/*.json` and public data, canonicalizes the public record (`id: shared:<slug>`, `build.id: shared-<slug>`, build name, slot ids `ssl-<slug>-N`, relic plan ids `srl-<slug>-N`, timestamps/dataVersion, recomputed extras, generated notes/provenance), sorts by slug and rejects the whole batch on any invalid record. The shard timestamp is deterministic (latest `approvedAt`, or snapshot date when empty). It never reads raw/pending/private submissions.
- The CLI never commits, pushes or rebuilds `public/data/sharedBuilds.json`. After it prints the written path, follow its next steps: review the file, `npm run data`, `npm test`, commit the approved file and regenerated shard, open a PR and merge; deploy separately with `npm run deploy`.

## Public display and revisions

Each Shared build entry carries an **Approved build** badge, "Reviewed & approved by &lt;reviewer&gt;" with date and optional reviewer note, public credit, stage, optional tested RD, tags, summary, strategy, commentary, optional Source/Planner links (only when provided publicly), content warnings when present, and party count (**Partial party - N/6 creatures** when fewer than six). Detail view shows the complete canonical plan and actions **Save a copy**, **Save & open Edit**, **Save & open Numbers**, **Save & open Playbook**. Copies remember the Shared origin (`originSharedId`); approval is not a meta-strength guarantee.

## Tests

- `src/lib/submissions.test.ts` - packet validation/build, v2 partial parties and pristine slots, commentary fields/bounds/combined cap, content warnings, plain text/contact/HTML rules, URLs and planner provenance, source decoding, issue URL/formatting, slug/receipt helpers, receipt persistence/approved matching, packet size caps.
- `pipeline/test_approve_submission.py` - **36 tests**: packet extraction, strict allowlists, v2 partial-party acceptance and legacy v1 six-creature requirement, null-slot content and relic-bearer rejection, commentary bounds/cap, build legality/warnings, approval CLI dry-run/write/duplicate/force/slug, revision increment, issue fetch, duplicate title/payload rules, record shape and builder compatibility.
- `pipeline/test_build_shared_library.py` - **11 tests**: record normalization, strict allowlists/lengths, partial-party and commentary mapping, deterministic rebuild, whole-batch failure and validator checks for direct shard edits.
- Full suite: **1,173 Vitest tests across 87 files**; Python pipeline tests total **74** (36 approval + 11 Shared-build shard + 12 Atlas guides + 15 icon extraction, documented in `docs/DATA.md`). `npm run data` validates **6,609 records across 10 gameplay shards + 0 shared builds + 12 Atlas guides + 708 scenarios**. Browser smoke checks live in `scripts/smoke.mjs` (`npm run smoke`); there is no CI.
