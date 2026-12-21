"""Tests for pipeline/build_shared_library.py + Shared builds shard validation (stdlib unittest).

Run with:
    python pipeline/test_build_shared_library.py
    python -m unittest pipeline/test_build_shared_library.py
"""
from __future__ import annotations

import contextlib
import copy
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

PIPELINE_DIR = Path(__file__).resolve().parent
ROOT = PIPELINE_DIR.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import build_shared_library as builder  # noqa: E402

STRATEGY = (
    "Open with the Cleric shield buffs, keep the party topped up, and let the fused attackers "
    "grind down each realm boss while protecting the healer."
)
SUMMARY = "A sturdy Life party that keeps the team alive through story realms."
PROVENANCE = (
    "Submitted via GitHub issue review: https://github.com/IrulanSB/siralim-atlas/issues/42 "
    "(GitHub @submitter)."
)
SLUG = "cleric-angel-wall"


def make_slot(creature_id: str, i: int) -> dict:
    return {
        "id": f"slot_{i + 1}",
        "creatureId": creature_id,
        "fusionId": None,
        "artifact": {
            "typeId": None,
            "tier": 1,
            "extraUpgrade": False,
            "statSlots": [None, None, None],
            "trickSlots": [None, None],
            "spellSlotId": None,
        },
        "artifactTraitId": None,
        "nether": {
            "enabled": False,
            "rarity": 0,
            "traitIds": [None, None, None],
            "spellIds": [None, None, None],
            "extraGemSlots": 0,
            "note": "",
        },
        "gems": [
            {"spellId": None, "tier": 1, "propertyIds": [None, None, None]},
            {"spellId": None, "tier": 1, "propertyIds": [None, None, None]},
            {"spellId": None, "tier": 1, "propertyIds": [None, None, None]},
        ],
        "notes": "",
    }


def set_path(record: dict, path: tuple, value) -> None:
    cur = record
    for key in path[:-1]:
        cur = cur[key]
    cur[path[-1]] = value


class SharedBuildBase(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        meta = builder.load("meta")
        specs = builder.load("specs")
        perks = builder.load("perks")
        relics = builder.load("relics")
        cards = builder.load("cards")
        reference = builder.load("reference")
        rules = builder.load("rules")
        creatures = builder.load("creatures")
        cls.ctx = builder.Context(
            meta=meta, specs=specs, perks=perks, relics=relics, cards=cards,
            reference=reference, rules=rules,
        )
        cls.meta = meta
        spec = next((s for s in specs if s["id"] == "spec:cleric"), specs[0])
        cls.spec_id = spec["id"]
        cls.spec_name = spec["name"]
        cls.creatures = [c["id"] for c in creatures[:6]]

    def make_record(self) -> dict:
        build = {
            "id": "build_test123",
            "name": "Cleric Angel Wall",
            "createdAt": "2026-12-20T12:00:00.000Z",
            "updatedAt": "2026-12-20T12:00:00.000Z",
            "dataVersion": self.meta["snapshot"],
            "notes": "AUTHOR RAW NOTE that must be dropped from the published build.",
            "specializationId": self.spec_id,
            "party": [make_slot(cid, i) for i, cid in enumerate(self.creatures)],
            "perkRanks": {},
            "anointments": [],
            "ascensionAllSpecs": False,
            "relics": [],
            "cardTargets": {},
            "guildTargets": {},
        }
        build["party"][0]["notes"] = "Opening slot note."
        build["party"][1]["nether"]["note"] = "Nether note."
        return {
            "slug": SLUG,
            "name": "Cleric Angel Wall",
            "credit": "Test Player",
            "author": "Test Player",
            "description": SUMMARY,
            "setup": STRATEGY,
            "whenToUse": "Good for early story realms.",
            "mandatory": "Keep the shield up.",
            "gate": "No hard gate.",
            "weakness": "Low burst damage.",
            "anointNotes": "Use Anointments for sustain.",
            "relicNotes": "Relics are optional.",
            "contentWarnings": ["Contains bright spell effects."],
            "tags": ["beginner-friendly", "tanky"],
            "stage": "story",
            "rd": 60,
            "experimental": False,
            "reviewer": "IrulanSB",
            "reviewerNote": "Tested at RD 90",
            "reviewedAt": "2026-12-20T10:00:00Z",
            "approvedAt": "2026-12-20T11:30:00Z",
            "publishedRevision": 1,
            "submissionId": "sub_test000001",
            "sourceUrl": "https://example.com/posts/123",
            "plannerUrl": "https://berated-bert.github.io/siralim-planner/#abc",
            "provenanceNote": PROVENANCE,
            "build": build,
        }

    def normalize(self, record: dict):
        errs: list[str] = []
        out = builder.normalize_record(record, SLUG, self.ctx, errs)
        return out, errs

    def assert_rejected(self, mutate, needle: str) -> None:
        record = self.make_record()
        mutate(record)
        out, errs = self.normalize(record)
        self.assertIsNone(out, f"expected rejection for {needle!r}")
        self.assertTrue(errs, f"expected errors containing {needle!r}")
        self.assertTrue(
            any(needle.lower() in e.lower() for e in errs),
            f"expected {needle!r} in errors: {errs}",
        )


class TestNormalizeRecord(SharedBuildBase):
    def test_valid_record_accepted_and_canonicalized(self) -> None:
        record = self.make_record()
        out, errs = self.normalize(record)
        self.assertEqual(errs, [])
        self.assertIsNotNone(out)
        self.assertEqual(out["id"], f"shared:{SLUG}")
        self.assertEqual(out["buildName"], f"{self.spec_name} — Cleric Angel Wall")
        self.assertEqual(out["author"], "Test Player")
        self.assertEqual(out["credit"], "Test Player")
        self.assertEqual(out["description"], SUMMARY)
        self.assertEqual(out["setup"], STRATEGY)
        self.assertEqual(out["tags"], ["beginner-friendly", "tanky"])
        self.assertEqual(out["contentWarnings"], ["Contains bright spell effects."])
        self.assertEqual(out["reviewer"], "IrulanSB")
        self.assertEqual(out["reviewerNote"], "Tested at RD 90")
        self.assertNotIn("license", out)
        self.assertNotIn("License:", out["build"]["notes"])
        self.assertEqual(out["sourceUrl"], "https://example.com/posts/123")
        self.assertEqual(out["plannerUrl"], "https://berated-bert.github.io/siralim-planner/#abc")
        self.assertEqual(out["build"]["id"], f"shared-{SLUG}")
        self.assertEqual(out["build"]["notes"].count("AUTHOR RAW NOTE"), 0)
        self.assertIn("Approved shared build by Test Player.", out["build"]["notes"])
        self.assertIn("Reviewed & approved by IrulanSB", out["build"]["notes"])
        self.assertEqual(out["build"]["party"][0]["notes"], "Opening slot note.")
        self.assertEqual(out["build"]["party"][1]["nether"]["note"], "Nether note.")
        self.assertEqual(out["extras"]["creatureCount"], 6)

    def test_optional_fields_can_be_omitted(self) -> None:
        record = self.make_record()
        for key in (
            "author", "summary", "stage", "rd", "experimental", "tags", "whenToUse", "mandatory",
            "gate", "weakness", "setup", "anointNotes", "relicNotes", "contentWarnings",
            "reviewerNote", "submissionId", "sourceUrl", "plannerUrl", "provenanceNote",
        ):
            record.pop(key, None)
        out, errs = self.normalize(record)
        self.assertEqual(errs, [])
        self.assertIsNotNone(out)
        self.assertEqual(out["stage"], "unknown")
        self.assertIsNone(out["rd"])
        self.assertEqual(out["tags"], [])
        self.assertIsNone(out["sourceUrl"])
        self.assertIsNone(out["plannerUrl"])
        self.assertIsNone(out["submissionId"])
        self.assertEqual(out["provenanceNote"], builder.DEFAULT_PROVENANCE_NOTE)
        for key in ("setup", "reviewerNote", "contentWarnings", "whenToUse"):
            self.assertNotIn(key, out)

    def test_exact_maximum_boundaries_are_accepted(self) -> None:
        record = self.make_record()
        record["name"] = "N" * builder.TITLE_MAX
        record["credit"] = "C" * builder.CREDIT_MAX
        record["author"] = record["credit"]
        record["description"] = "D" * builder.SUMMARY_MAX
        record["setup"] = "S" * builder.STRATEGY_MAX
        record["whenToUse"] = "W" * builder.OPTIONAL_STRATEGY_MAX
        record["tags"] = list(builder.SUBMISSION_TAGS[:builder.TAGS_MAX])
        record["contentWarnings"] = ["W" * builder.CONTENT_WARNING_MAX] * builder.MAX_CONTENT_WARNINGS
        record["reviewer"] = "R" * builder.MAX_REVIEWER
        record["reviewerNote"] = "N" * builder.MAX_REVIEWER_NOTE
        record["provenanceNote"] = "P" * builder.MAX_PROVENANCE_NOTE
        record["submissionId"] = "I" * builder.ID_MAX
        record["sourceUrl"] = "https://example.com/" + "a" * (builder.URL_MAX - len("https://example.com/"))
        record["plannerUrl"] = (
            "https://berated-bert.github.io/siralim-planner/"
            + "a" * (builder.URL_MAX - len("https://berated-bert.github.io/siralim-planner/"))
        )
        record["build"]["party"][0]["notes"] = "s" * builder.SLOT_NOTES_MAX
        record["build"]["party"][1]["nether"]["note"] = "n" * builder.SLOT_NOTES_MAX
        out, errs = self.normalize(record)
        self.assertEqual(errs, [])
        self.assertIsNotNone(out)
        self.assertLessEqual(len(out["build"]["notes"]), builder.NOTES_MAX)
        self.assertEqual(out["tags"], list(builder.SUBMISSION_TAGS[:builder.TAGS_MAX]))

    def test_text_safety_lengths_tags_and_notes_rejected(self) -> None:
        cases: list[tuple[tuple, object, str]] = [
            (("name",), "ab", "at least 3"),
            (("name",), "x" * 71, "at most 70"),
            (("name",), "Line\nBreak", "single line"),
            (("name",), "Contact player@example.com", "email"),
            (("name",), "<b>Name</b>", "HTML"),
            (("name",), "Bad\x07Name", "control"),
            (("credit",), "x", "at least 2"),
            (("credit",), "x" * 61, "at most 60"),
            (("credit",), "<b>Player</b>", "HTML"),
            (("credit",), "player@example.com", "email"),
            (("credit",), "Line\nBreak", "single line"),
            (("author",), "x", "at least 2"),
            (("author",), "x" * 61, "at most 60"),
            (("author",), "player@example.com", "email"),
            (("description",), "Too short summary.", "at least 20"),
            (("description",), "x" * 161, "at most 160"),
            (("description",), "Contact me at player@example.com for the full setup details.", "email"),
            (("description",), "A sturdy Life party with <script>alert(1)</script> for story.", "HTML"),
            (("description",), "A sturdy Life party with bad\x07control characters inside.", "control"),
            (("summary",), "Too short summary.", "at least 20"),
            (("summary",), "x" * 161, "at most 160"),
            (("setup",), "Too short strategy.", "at least 80"),
            (("setup",), "x" * 4001, "at most 4000"),
            (("setup",), STRATEGY + " <script>alert(1)</script>", "HTML"),
            (("setup",), STRATEGY + " email player@example.com", "email"),
            (("setup",), STRATEGY + " bad\x07control", "control"),
            (("whenToUse",), "x" * 4001, "at most 4000"),
            (("mandatory",), "Contact me at player@example.com for details.", "email"),
            (("gate",), "<img src=x onerror=alert(1)>", "HTML"),
            (("weakness",), "A weakened\x00section", "control"),
            (("anointNotes",), "x" * 4001, "at most 4000"),
            (("relicNotes",), "player@example.com", "email"),
            (("tags",), ["beginner-friendly", "budget", "no-relics", "endgame", "tanky"], "at most 4"),
            (("tags",), ["tanky", "tanky"], "repeat"),
            (("tags",), ["made-up-tag"], "unknown tag"),
            (("tags",), [1], "non-empty strings"),
            (("tags",), ["tanky "], "unknown tag"),
            (("contentWarnings",), ["w"] * 11, "at most 10"),
            (("contentWarnings",), ["x" * 201], "at most 200"),
            (("contentWarnings",), ["Contact me at player@example.com"], "email"),
            (("contentWarnings",), ["<b>warning</b>"], "HTML"),
            (("contentWarnings",), ["bad\x07warning"], "control"),
            (("reviewer",), "x" * 61, "1..60"),
            (("reviewer",), "IrulanSB <b>x</b>", "HTML"),
            (("reviewer",), "owner@example.com", "email"),
            (("reviewer",), "Owner\x07Name", "control"),
            (("reviewerNote",), "x" * 1001, "at most 1000"),
            (("reviewerNote",), "Contact me at a@b.com", "email"),
            (("reviewerNote",), "Reviewed <b>ok</b>", "HTML"),
            (("reviewerNote",), "Reviewed\x07ok", "control"),
            (("provenanceNote",), "x" * 501, "at most 500"),
            (("provenanceNote",), "Submitted by owner@example.com", "email"),
            (("provenanceNote",), "Submitted via <script>alert(1)</script>", "HTML"),
            (("provenanceNote",), "Submitted\x07via issue", "control"),
            (("submissionId",), "x" * 121, "at most 120"),
            (("submissionId",), "sub_test000001\nnext", "single line"),
            (("submissionId",), "sub_test000001<script>", "HTML"),
            (("rd",), 0, "rd"),
            (("rd",), 601, "rd"),
            (("rd",), True, "rd"),
            (("stage",), "endgame", "stage"),
            (("reviewedAt",), "not-a-date", "reviewedAt"),
            (("reviewedAt",), "2026-12-20T10:00:00Z" + "Z" * 30, "reviewedAt"),
            (("approvedAt",), "not-a-date", "approvedAt"),
            (("approvedAt",), "2026-12-20T09:00:00Z", "earlier"),
            (("publishedRevision",), 0, "publishedRevision"),
            (("publishedRevision",), True, "publishedRevision"),
            (("sourceUrl",), "http://example.com/guide", "https"),
            (("sourceUrl",), "https://localhost/x", "public host"),
            (("sourceUrl",), "https://127.0.0.1/x", "public host"),
            (("sourceUrl",), "https://user:pass@localhost/x", "credentials"),
            (("sourceUrl",), "ftp://example.com/x", "https"),
            (("sourceUrl",), "https://example.com/" + "a" * 500, "at most 500"),
            (("sourceUrl",), "https://example.com/x?email=a@b.com", "email"),
            (("sourceUrl",), "https://example.com/<b>x</b>", "HTML"),
            (("plannerUrl",), "https://example.com/siralim-planner/", "berated-bert"),
            (("plannerUrl",), "https://berated-bert.github.io/other", "berated-bert"),
            (("plannerUrl",), "https://berated-bert.github.io/siralim-planner/?email=a@b.com", "email"),
            (("plannerUrl",), "https://berated-bert.github.io/siralim-planner/<!--x-->", "HTML"),
            (("plannerUrl",), "https://user:pass@localhost/siralim-planner/", "credentials"),
            (("plannerUrl",), "http://berated-bert.github.io/siralim-planner/", "https"),
            (("plannerUrl",), "https://localhost/siralim-planner/", "public host"),
            (("build", "notes"), "Contact me at player@example.com", "email"),
            (("build", "notes"), "x" * 2001, "at most 2000"),
            (("build", "notes"), "<b>note</b>", "HTML"),
            (("build", "notes"), "bad\x07note", "control"),
            (("build", "party", 0, "notes"), "Contact me at private@example.com", "email"),
            (("build", "party", 0, "notes"), "<img src=x onerror=alert(1)>", "HTML"),
            (("build", "party", 0, "notes"), "x" * 501, "at most 500"),
            (("build", "party", 0, "notes"), "bad\x07note", "control"),
            (("build", "party", 0, "nether", "note"), "Contact me at private@example.com", "email"),
            (("build", "party", 0, "nether", "note"), "<script>alert(1)</script>", "HTML"),
            (("build", "party", 0, "nether", "note"), "x" * 501, "at most 500"),
            (("build", "party", 0, "nether", "note"), "bad\x07note", "control"),
            (("build", "id"), "x" * 81, "build.id"),
            (("build", "name"), "Contact me at a@b.com", "build.name"),
            (("build", "dataVersion"), "x" * 41, "build.dataVersion"),
            (("description",), "A sturdy Life build copied from the Compendium site.", "forbidden provider"),
            (("description",), "A sturdy Life build copied from communityBuilds data.", "legacy community"),
        ]
        for path, value, needle in cases:
            with self.subTest(path=path, needle=needle):
                self.assert_rejected(lambda rec, p=path, v=value: set_path(rec, p, v), needle)

    def test_unknown_and_private_keys_are_rejected(self) -> None:
        def add_top(rec):
            rec["contactEmail"] = "player@example.com"

        self.assert_rejected(add_top, "unknown/private top-level")

        def add_build(rec):
            rec["build"]["email"] = "player@example.com"

        self.assert_rejected(add_build, "unknown/private build keys")

        def add_slot(rec):
            rec["build"]["party"][0]["threadUrl"] = "https://example.com/thread"

        self.assert_rejected(add_slot, "unknown keys rejected")

        def add_artifact(rec):
            rec["build"]["party"][0]["artifact"]["private"] = "x"

        self.assert_rejected(add_artifact, "artifact unknown keys rejected")

        def add_missing_required(rec):
            rec.pop("reviewer")

        self.assert_rejected(add_missing_required, "missing required keys")

        for key, value in (
            ("license", "cc-by-4.0"),
            ("licenseAccepted", True),
            ("declarationAccepted", True),
        ):
            def add_legacy(rec, k=key, v=value):
                rec[k] = v

            self.assert_rejected(add_legacy, "unknown/private top-level")


class TestShardPipeline(SharedBuildBase):
    def _copy_builder_data(self, tmp: Path) -> tuple[Path, Path]:
        data_dir = tmp / "public" / "data"
        data_dir.mkdir(parents=True)
        needed = [
            "meta", "specs", "perks", "relics", "cards", "reference", "rules", "creatures",
            "traits", "spells", "gemProps", "artifactMods",
        ]
        for name in needed:
            shutil.copy2(ROOT / "public" / "data" / f"{name}.json", data_dir / f"{name}.json")
        approved_dir = tmp / "data" / "shared" / "approved"
        approved_dir.mkdir(parents=True)
        return data_dir, approved_dir

    def _run_main(self, data_dir: Path, approved_dir: Path) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with mock.patch.multiple(builder, DATA=data_dir, APPROVED=approved_dir, ROOT=data_dir.parents[1]):
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = builder.main()
        return code, out.getvalue(), err.getvalue()

    def test_valid_record_builds_deterministically_and_empty_shard_is_valid(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            data_dir, approved_dir = self._copy_builder_data(tmp_path)
            meta_path = data_dir / "meta.json"
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            meta["generatedAt"] = "2025-01-01T00:00:00.000Z"
            meta_path.write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            before_meta = meta_path.read_bytes()

            # No approved files: valid empty shard, fixed snapshot timestamp, meta generatedAt untouched.
            code, out, err = self._run_main(data_dir, approved_dir)
            self.assertEqual(code, 0, err)
            empty_bytes = (data_dir / "sharedBuilds.json").read_bytes()
            empty = json.loads(empty_bytes)
            self.assertEqual(empty["builds"], [])
            self.assertEqual(empty["meta"]["count"], 0)
            self.assertEqual(empty["meta"]["generatedAt"], "2026-12-19T00:00:00.000Z")
            meta_after_empty = json.loads(meta_path.read_text(encoding="utf-8"))
            self.assertEqual(meta_after_empty["counts"]["sharedBuilds"], 0)
            self.assertEqual(meta_after_empty["generatedAt"], "2025-01-01T00:00:00.000Z")
            self.assertNotIn("communityBuilds", meta_after_empty["counts"])
            self.assertNotIn("communityBuilds", meta_after_empty["snapshotNotes"])
            self.assertNotIn("license", meta_after_empty["snapshotNotes"]["sharedBuilds"].lower())
            self.assertFalse(any(g.startswith("Shared builds: ") for g in meta_after_empty["gaps"]))
            # Re-running empty is byte-identical (no timestamp churn).
            code, _, err = self._run_main(data_dir, approved_dir)
            self.assertEqual(code, 0, err)
            self.assertEqual((data_dir / "sharedBuilds.json").read_bytes(), empty_bytes)
            self.assertNotEqual(before_meta, b"")

            # Add a valid approved file and build twice: shard bytes stay identical.
            record = self.make_record()
            (approved_dir / f"{SLUG}.json").write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")
            code, out, err = self._run_main(data_dir, approved_dir)
            self.assertEqual(code, 0, err)
            shard_bytes = (data_dir / "sharedBuilds.json").read_bytes()
            shard = json.loads(shard_bytes)
            self.assertEqual(shard["meta"]["count"], 1)
            self.assertEqual(shard["meta"]["generatedAt"], "2026-12-20T11:30:00Z")
            self.assertEqual([b["id"] for b in shard["builds"]], [f"shared:{SLUG}"])
            self.assertNotIn("AUTHOR RAW NOTE", json.dumps(shard))
            meta_after = json.loads(meta_path.read_text(encoding="utf-8"))
            self.assertEqual(meta_after["counts"]["sharedBuilds"], 1)
            self.assertEqual(meta_after["generatedAt"], "2025-01-01T00:00:00.000Z")

            code, _, err = self._run_main(data_dir, approved_dir)
            self.assertEqual(code, 0, err)
            self.assertEqual((data_dir / "sharedBuilds.json").read_bytes(), shard_bytes)

            # Removing the approved file restores the deterministic empty shard.
            (approved_dir / f"{SLUG}.json").unlink()
            code, _, err = self._run_main(data_dir, approved_dir)
            self.assertEqual(code, 0, err)
            self.assertEqual((data_dir / "sharedBuilds.json").read_bytes(), empty_bytes)

    def test_bad_approved_batch_fails_loudly_without_writing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            data_dir, approved_dir = self._copy_builder_data(tmp_path)
            code, _, err = self._run_main(data_dir, approved_dir)
            self.assertEqual(code, 0, err)
            base_shard = (data_dir / "sharedBuilds.json").read_bytes()
            base_meta = (data_dir / "meta.json").read_bytes()
            good = self.make_record()
            bad = self.make_record()
            bad["slug"] = "bad-build"
            bad["build"]["id"] = "build_bad"
            bad["description"] = "Contact me at private@example.com for details."
            (approved_dir / f"{SLUG}.json").write_text(json.dumps(good), encoding="utf-8")
            (approved_dir / "bad-build.json").write_text(json.dumps(bad), encoding="utf-8")
            code, _, err = self._run_main(data_dir, approved_dir)
            self.assertEqual(code, 1)
            self.assertIn("email", err.lower())
            self.assertEqual((data_dir / "sharedBuilds.json").read_bytes(), base_shard)
            self.assertEqual((data_dir / "meta.json").read_bytes(), base_meta)


class TestValidatorDirectShardEdits(SharedBuildBase):
    """Run a copied validate_data.py against a temp public/data tree with directly edited shards."""

    def _run_validator(self, tmp_root: Path) -> subprocess.CompletedProcess:
        env = dict(os.environ)
        env["PYTHONIOENCODING"] = "utf-8"
        return subprocess.run(
            [sys.executable, str(tmp_root / "pipeline" / "validate_data.py")],
            cwd=str(tmp_root), capture_output=True, text=True, encoding="utf-8", errors="replace",
            env=env,
        )

    def test_validator_accepts_empty_and_valid_shard_and_catches_direct_bad_edits(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            (tmp_root / "pipeline").mkdir(parents=True)
            shutil.copy2(PIPELINE_DIR / "validate_data.py", tmp_root / "pipeline" / "validate_data.py")
            shutil.copytree(ROOT / "public" / "data", tmp_root / "public" / "data")
            data_dir = tmp_root / "public" / "data"

            # Empty shard (copied from repo) validates.
            result = self._run_validator(tmp_root)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

            # Generate a valid approved record and write it directly to the shard + meta ledger.
            record = self.make_record()
            out, errs = self.normalize(record)
            self.assertEqual(errs, [])
            self.assertIsNotNone(out)
            base_meta = json.loads((data_dir / "meta.json").read_text(encoding="utf-8"))
            base_meta["counts"]["sharedBuilds"] = 1
            payload = {
                "meta": {
                    "schemaVersion": builder.SCHEMA_VERSION,
                    "generatedAt": out["approvedAt"],
                    "count": 1,
                    "reviewPolicy": builder.REVIEW_POLICY,
                    "note": builder.SHARD_NOTE,
                },
                "builds": [out],
            }
            (data_dir / "meta.json").write_text(json.dumps(base_meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            (data_dir / "sharedBuilds.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            result = self._run_validator(tmp_root)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

            # Directly edit the published record: unsafe/long text, bad tag, unsafe notes, bad URL.
            bad = copy.deepcopy(out)
            bad["description"] = "Contact me at private@example.com " + "x" * 140
            bad["tags"] = ["made-up-tag"]
            bad["build"]["party"][0]["notes"] = "Contact me at private@example.com"
            bad["build"]["notes"] = "<script>alert(1)</script>"
            bad["plannerUrl"] = "https://berated-bert.github.io/siralim-planner/?email=a@b.com"
            bad["contentWarnings"] = ["w"] * 11
            payload["builds"] = [bad]
            (data_dir / "sharedBuilds.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            result = self._run_validator(tmp_root)
            self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
            combined = (result.stdout + result.stderr).lower()
            for needle in ("at most 160", "unknown tag", "email", "html", "at most 10", "failed"):
                self.assertIn(needle, combined)

            # Private/unknown fields (including legacy license) and short name are caught too.
            bad2 = copy.deepcopy(out)
            bad2["contactEmail"] = "private@example.com"
            bad2["license"] = "cc-by-4.0"
            bad2["name"] = "ab"
            bad2["buildName"] = f"{self.spec_name} — ab"
            bad2["build"]["name"] = bad2["buildName"]
            payload["builds"] = [bad2]
            (data_dir / "sharedBuilds.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            result = self._run_validator(tmp_root)
            self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
            combined = (result.stdout + result.stderr).lower()
            self.assertIn("unexpected/private fields", combined)
            self.assertIn("at least 3", combined)

            # Core naming/path rules still enforced: unsafe build/slot URLs and text.
            bad3 = copy.deepcopy(out)
            bad3["sourceUrl"] = "http://example.com/x"
            bad3["setup"] = "too short"
            bad3["reviewer"] = "owner@example.com"
            payload["builds"] = [bad3]
            (data_dir / "sharedBuilds.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            result = self._run_validator(tmp_root)
            self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
            combined = (result.stdout + result.stderr).lower()
            for needle in ("https", "at least 80", "email"):
                self.assertIn(needle, combined)


if __name__ == "__main__":
    unittest.main(verbosity=2)
