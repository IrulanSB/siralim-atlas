# Shared builds — submission & owner review

Shared builds are **owner-approved** player-submitted builds published in the public **Shared builds** library (it starts empty — no builds are seeded). The public workflow uses a GitHub issue as the review thread plus an in-app **submission packet**:

1. A submitter builds a Saved build in Atlas (or has an Atlas share code / share link / JSON export) and opens **`#/submit`** (optionally `#/submit?build=<savedId>`).
2. Atlas runs client preflight (metadata, 0 legality errors, six creatures), builds packet format v1, saves a **local receipt** on the device, copies the packet JSON, and opens the GitHub issue form (`template=submit-build.yml`).
3. The submitter signs in to GitHub, pastes the packet JSON into the form's **Submission packet** field, and submits the issue. The created issue is the public review thread; its URL can be pasted back into the local receipt (on the confirmation screen or in the receipt list).
4. The owner reviews/comments/labels the issue on GitHub and runs the approval CLI locally:

   ```bash
   python pipeline/approve_submission.py --issue 42 --reviewer IrulanSB --note "Tested at RD 90"
   # or: --packet path/to/packet.json / --body-file issue-body.md
   # add --dry-run to validate without writing, --slug <slug> to override, --force to overwrite an existing slug
   ```

   The CLI validates the packet strictly against `public/data/*.json` and writes the owner-approved input record to `data/shared/approved/<slug>.json` (nothing is committed or pushed).
5. The owner rebuilds and verifies locally, then commits and opens a PR; merging to `main` deploys:

   ```bash
   npm run data    # includes pipeline/build_shared_library.py -> public/data/sharedBuilds.json
   npm test
   ```

6. The approved build appears in **Shared builds**. Local receipts switch from **In review** to **Approved** (with a *View shared build* link) when the loaded Shared builds shard contains a record with the same `submissionId`. Tracking is local; there is no backend or live polling.

Approved builds publish with the public credit name (`author` / `credit`), reviewer name, review/approval timestamps, and provenance links/notes. Edits to an approved build go through review again as a new revision; the published record stays live until the replacement is approved, rebuilt and merged. The owner may correct metadata or typos during review.

## Submission packet format v1

`src/lib/submissions.ts` builds and validates packets; `pipeline/approve_submission.py` validates them again on approval.

```json
{
  "format": "siralim-atlas-submission",
  "formatVersion": 1,
  "submissionId": "sub_<lowercase base36>",
  "submittedAt": "2026-12-20T12:34:56.000Z",
  "content": {
    "title": "Cleric Angel Wall",
    "credit": "Test Player",
    "stage": "story",
    "rd": 60,
    "tags": ["beginner-friendly", "tanky"],
    "summary": "One or two sentences for the public card.",
    "strategy": "How the build works, setup order, gearing priorities, weaknesses…",
    "experimental": false,
    "plannerUrl": "https://berated-bert.github.io/siralim-planner/…",
    "sourceUrl": "https://…",
    "build": { "…": "canonical Build (14 allowlisted fields, 6 party slots)" }
  },
  "clientChecks": {
    "preflight": { "errors": 0, "warnings": 0, "info": 0, "creatures": 6 },
    "dataVersion": "2026-12-19"
  }
}
```

- **Top-level, content, clientChecks, build, slot, artifact, nether, gem, relic keys are strict allowlists.** Unknown/private fields (email, Discord, phone, etc.) are rejected; canonical builds also drop unknown fields, legacy origin flags (`originCommunityId`, `originPresetId`, `originSharedId`) and `isSample`.
- **Quality bar**: 6/6 party slots resolve to known creatures, 0 legality errors, summary + strategy notes required. Warnings are allowed, shown to the reviewer, and listed by the approval CLI. `preflight.info` is optional; `errors` must be 0 and `creatures` must be 6.
- **Metadata limits**: title 3–70, credit 2–60, summary 20–160, strategy 80–4000, tested RD optional whole number 1–600, tags ≤4, URLs ≤500 chars and public https on approval, packet ≤128 KB (`131072` bytes).
- **Stages**: `story` (RD 1–64), `post-story` (RD 65+), `gotg` (RD 240+), `guilds` (RD 415+).
- **Tag vocabulary** (max 4, unique): `beginner-friendly`, `budget`, `no-relics`, `endgame`, `boss-killer`, `speed-farm`, `auto-battler`, `tanky`, `glass-cannon`, `combo`, `low-apm`, `high-apm`, `realm-push`, `experimental`, `thematic`.
- **Provenance URLs**: optional `plannerUrl` (must be `https://berated-bert.github.io/siralim-planner/…` at approval) and `sourceUrl` (public `https://` post/video/guide). Planner links are provenance only — Atlas does not decode them for submissions.
- **Plain text only**: public text fields (including build/slot/Nether notes) reject HTML/script markup, control characters, and email addresses.
- `submissionId` is generated on submit (e.g. `sub_<timestamp36><random36>`); it links local receipts to the approved record.

### Source decoding

`resolveSubmissionSource` accepts a saved build or pastes of an Atlas `SA1…` share code, an Atlas `#/import/SA1…` / `?code=` share link, or an exported Atlas JSON build. It rejects Siralim Planner and other external links with a pointer to the provenance fields.

## Issue template expectation

- Template path: `.github/ISSUE_TEMPLATE/submit-build.yml`.
- Form textarea id/field: **`submission_packet`** (label "Submission packet (JSON)").
- Issue-form URL: `https://github.com/IrulanSB/siralim-atlas/issues/new?template=submit-build.yml&title=…`.
- `pipeline/approve_submission.py` extracts the packet from: a raw packet file, a `### Submission packet` GitHub form section (plain or fenced JSON), any fenced ` ```json ` / `~~~json` block, `<submission_packet>…</submission_packet>` tags, or the whole issue body.
- The template placeholder matches the packet contract (`format: "siralim-atlas-submission"`, `formatVersion: 1`); placeholder values are illustrative only.

## Local storage

- Local receipts: `siralim-atlas.submissions.v1` — `{ id (submissionId), title, slugHint, buildId?, createdAt, issueUrl?, status? }` (max 100 receipts; malformed storage is ignored safely).
- Draft metadata (kept while editing in the workbench, including the remembered credit name): `siralim-atlas.submit-draft.v1` (no build payload, no private contact fields).
- Reusable exports from `src/features/submit/SubmitPage.tsx`: `useSubmissionReceipts`, `SubmissionReceiptList`, and alias `SubmissionReceipts` (for Home or other pages). Receipt status is derived by matching `submissionId` against `AppData.sharedBuilds.builds`.

## Owner CLI details

`pipeline/approve_submission.py`:

- Reads packet from `--packet PATH` or `--body-file PATH`, or fetches a GitHub issue with `gh issue view N --repo <repo> --json title,body,author,url,state,labels` (`--issue N`).
- Options: `--reviewer` (default `IrulanSB`), `--note` (stored as `reviewerNote`), `--slug` (override generated `<spec> <title>` kebab-case slug), `--dry-run`, `--force` (overwrite the same slug after re-review), hidden `--data-dir`/`--approved-dir` for tests.
- Validates the packet allowlists/size/text/URLs/contact rejection and the build structurally and for legality: six resolving creatures, specialization/perks, anointments cap (including Royal Highborn ascension), relic uniqueness/bearer/rank, artifacts types/tiers/slots/materials, Nether Stone locks/caps, Spell Gems tier/properties/uniqueness/class + slot counts, trait stacking warnings, cards/guilds targets, and forbidden-provider/legacy references. Warnings do not block.
- Generates a collision-checked slug, rejects duplicate `submissionId`, duplicate title+specialization, and duplicate build payload (ignoring ids/names/timestamps/notes), and writes the approved-input allowlist shape consumed by `pipeline/build_shared_library.py`:
  `slug, name, credit, author, description (summary), setup (strategy), stage, rd, experimental, tags, reviewer, reviewerNote?, reviewedAt, approvedAt, publishedRevision: 1, submissionId, sourceUrl?, plannerUrl?, provenanceNote, build`.
  The builder canonicalizes the public `SharedBuildRecord` (`id: shared:<slug>`, `buildName`, `stageLabel`, `extras`, generated notes, etc.) and replaces author-submitted `build.notes` with generated public approval/provenance prose.
- Output is only `data/shared/approved/<slug>.json`; the script never commits, pushes, or rewrites `public/data/sharedBuilds.json`. Follow the printed next steps (`npm run data`, `npm test`, commit + PR + merge).

## Tests

- `src/lib/submissions.test.ts` - packet validation/build, warnings allowed, canonical allowlist/no private fields, URL/contact/HTML rules, source decoding, issue URL/formatting, slug helpers, receipt CRUD/localStorage resilience, approved matching by `submissionId`, size caps.
- `pipeline/test_approve_submission.py` - **31 tests passed**: packet extraction, strict validation, build legality errors/warnings, approval CLI dry-run/write/duplicate/force/slug, and compatibility with `pipeline/build_shared_library.py`'s `normalize_record`.
- `pipeline/test_build_shared_library.py` - **8 tests passed**: Shared build record normalization, strict allowlists/lengths, deterministic shard rebuild and validation of direct shard edits.

Run: `npx vitest run src/lib/submissions.test.ts`, `python pipeline/test_approve_submission.py` and `python pipeline/test_build_shared_library.py`. The full suite is **609 Vitest tests across 35 files** (including 191 simulator tests), and the Python pipeline tests total **39 tests** (31 approval + 8 Shared build shard). `npm run data` validates **6,609 records across 10 gameplay shards + 0 shared builds + 708 scenarios**. The Playwright smoke suite in `scripts/smoke.mjs` (`npm run smoke` against a preview build) has **46 passing checks** plus a dedicated known-bug regression probe that currently fails on a real Codex trait-filter bug (see `README.md` Verification).
