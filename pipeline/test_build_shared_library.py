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
import shared_fields  # noqa: E402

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
            "turnOrder": "Turn 1: buff -> shield.",
            "macros": "Shield macro each turn.",
            "statPriorities": "Health then Defense.",
            "matchups": "Good vs slow bosses.",
            "anointNotes": "Use Anointments for sustain.",
            "relicNotes": "Relics are optional.",
            "changelog": "v1.",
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
        self.assertEqual(out["turnOrder"], "Turn 1: buff -> shield.")
        self.assertEqual(out["macros"], "Shield macro each turn.")
        self.assertEqual(out["statPriorities"], "Health then Defense.")
        self.assertEqual(out["matchups"], "Good vs slow bosses.")
        self.assertEqual(out["changelog"], "v1.")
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
            "gate", "weakness", "setup", "anointNotes", "relicNotes", "turnOrder", "macros",
            "statPriorities", "matchups", "changelog", "contentWarnings",
            "reviewerNote", "submissionId", "sourceUrl", "plannerUrl", "provenanceNote",
            "issueNumber", "evidence", "reactions", "supersedes", "revisionHistory",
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
        for key in (
            "setup", "reviewerNote", "contentWarnings", "whenToUse", "turnOrder", "macros",
            "statPriorities", "matchups", "changelog", "issueNumber", "evidence", "reactions",
            "supersedes", "revisionHistory",
        ):
            self.assertNotIn(key, out)

    def test_exact_maximum_boundaries_are_accepted(self) -> None:
        record = self.make_record()
        record["name"] = "N" * builder.TITLE_MAX
        record["credit"] = "C" * builder.CREDIT_MAX
        record["author"] = record["credit"]
        record["description"] = "D" * builder.SUMMARY_MAX
        record["setup"] = "S" * builder.STRATEGY_MAX
        record["whenToUse"] = "W" * builder.STRATEGY_FIELD_LIMITS["whenToUse"][1]
        record["anointNotes"] = "A" * builder.STRATEGY_FIELD_LIMITS["anointNotes"][1]
        record["relicNotes"] = "R" * builder.STRATEGY_FIELD_LIMITS["relicNotes"][1]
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

    def test_all_commentary_field_maxima_and_combined_cap(self) -> None:
        for key, (_min_len, max_len) in builder.STRATEGY_FIELD_LIMITS.items():
            record = self.make_record()
            record[key] = "x" * max_len
            out, errs = self.normalize(record)
            self.assertEqual(errs, [], key)
            self.assertIsNotNone(out, key)
            self.assertEqual(len(out[key]), max_len)
            record[key] = "x" * (max_len + 1)
            out, errs = self.normalize(record)
            self.assertIsNone(out, key)
            self.assertTrue(any("at most" in e for e in errs), (key, errs))

        # Combined cap exactly 12000 passes; one more character fails.
        maxed = {
            "setup": "s" * 4000,
            "turnOrder": "t" * 500,
            "macros": "m" * 1200,
            "statPriorities": "p" * 800,
            "matchups": "x" * 800,
            "weakness": "w" * 600,
            "whenToUse": "u" * 500,
            "gate": "g" * 800,
            "mandatory": "d" * 800,
            "anointNotes": "a" * 800,
            "relicNotes": "r" * 800,
            "changelog": "l" * 400,
        }
        record = self.make_record()
        record.pop("contentWarnings", None)
        record.update(maxed)
        out, errs = self.normalize(record)
        self.assertEqual(errs, [])
        self.assertIsNotNone(out)
        record["turnOrder"] = "t" * 501
        out, errs = self.normalize(record)
        self.assertIsNone(out)
        self.assertTrue(any("combined limit" in e for e in errs), errs)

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
            (("whenToUse",), "x" * 501, "at most 500"),
            (("mandatory",), "Contact me at player@example.com for details.", "email"),
            (("gate",), "<img src=x onerror=alert(1)>", "HTML"),
            (("weakness",), "A weakened\x00section", "control"),
            (("anointNotes",), "x" * 801, "at most 800"),
            (("relicNotes",), "player@example.com", "email"),
            (("turnOrder",), "x" * 1201, "at most 1200"),
            (("turnOrder",), "Turn 1: <script>alert(1)</script>", "HTML"),
            (("turnOrder",), "Turn 1: player@example.com", "email"),
            (("macros",), "x" * 1201, "at most 1200"),
            (("macros",), "Macro bad\x07control", "control"),
            (("statPriorities",), "x" * 801, "at most 800"),
            (("statPriorities",), "<b>HP</b>", "HTML"),
            (("matchups",), "x" * 801, "at most 800"),
            (("matchups",), "Good vs player@example.com", "email"),
            (("changelog",), "x" * 401, "at most 400"),
            (("changelog",), "Copied from the Compendium.", "forbidden provider"),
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
            (("contentWarnings",), [], "not be empty"),
            (("contentWarnings",), [""], "required"),
            (("whenToUse",), "   ", "required"),
            (("turnOrder",), "", "required"),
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

    def test_partial_party_rules_and_commentary_mapping(self) -> None:
        for count in (1, 5):
            record = self.make_record()
            for i in range(count, 6):
                record["build"]["party"][i] = make_slot(None, i)
            out, errs = self.normalize(record)
            self.assertEqual(errs, [], f"{count} creatures: {errs}")
            self.assertIsNotNone(out)
            self.assertEqual(out["extras"]["creatureCount"], count)
            self.assertEqual(len(out["build"]["party"]), 6)
            self.assertEqual(out["build"]["party"][0]["notes"], "Opening slot note.")
            self.assertIsNone(out["build"]["party"][5]["creatureId"])
            # Empty slots normalize to pristine defaults.
            empty = out["build"]["party"][count]
            self.assertIsNone(empty["creatureId"])
            self.assertEqual(empty["gems"][0], {"spellId": None, "tier": 1, "propertyIds": [None, None, None]})
            self.assertEqual(out["turnOrder"], "Turn 1: buff -> shield.")
            self.assertEqual(out["macros"], "Shield macro each turn.")
            self.assertEqual(out["statPriorities"], "Health then Defense.")
            self.assertEqual(out["matchups"], "Good vs slow bosses.")
            self.assertEqual(out["changelog"], "v1.")

        # Duplicate creatures are allowed.
        record = self.make_record()
        record["build"]["party"][1]["creatureId"] = record["build"]["party"][0]["creatureId"]
        out, errs = self.normalize(record)
        self.assertEqual(errs, [])
        self.assertIsNotNone(out)

        # Zero creatures rejected.
        record = self.make_record()
        for i in range(6):
            record["build"]["party"][i] = make_slot(None, i)
        out, errs = self.normalize(record)
        self.assertIsNone(out)
        self.assertTrue(any("at least 1" in e for e in errs), errs)

        # Null slots with content rejected.
        for path, value in (
            (("build", "party", 5, "artifact", "typeId"), "shield"),
            (("build", "party", 5, "artifact", "tier"), 2),
            (("build", "party", 5, "artifactTraitId"), "trait:x"),
            (("build", "party", 5, "nether", "note"), "note"),
            (("build", "party", 5, "gems", 0, "tier"), 5),
            (("build", "party", 5, "notes"), "leftover note"),
            (("build", "party", 5, "fusionId"), self.creatures[0]),
        ):
            record = self.make_record()
            record["build"]["party"][5] = make_slot(None, 5)
            set_path(record, path, value)
            out, errs = self.normalize(record)
            self.assertIsNone(out, str(path))
            self.assertTrue(any("pristine" in e for e in errs), (path, errs))

        # Empty slot with omitted/empty gems still accepted (normalizes to default gems).
        record = self.make_record()
        record["build"]["party"][5] = make_slot(None, 5)
        record["build"]["party"][5]["gems"] = []
        out, errs = self.normalize(record)
        self.assertEqual(errs, [])
        self.assertIsNotNone(out)
        self.assertEqual(len(out["build"]["party"][5]["gems"]), self.ctx.default_gem_slots)

        # Relic bearer pointing at an empty slot rejected; filled slot accepted.
        relic_id = next(iter(self.ctx.relics_by_id))
        record = self.make_record()
        record["build"]["party"][5] = make_slot(None, 5)
        record["build"]["relics"] = [{"id": "r", "relicId": relic_id, "bearer": 5, "rank": 1}]
        out, errs = self.normalize(record)
        self.assertIsNone(out)
        self.assertTrue(any("no creature" in e for e in errs), errs)
        record["build"]["relics"] = [{"id": "r", "relicId": relic_id, "bearer": 0, "rank": 1}]
        out, errs = self.normalize(record)
        self.assertEqual(errs, [])

    def test_optional_v2_fields_passthrough_and_validation(self) -> None:
        evidence = {
            "kind": "simulated",
            "generatedAt": "2026-12-20T11:00:00Z",
            "dataVersion": self.meta["snapshot"],
            "coverage": {
                "exact": 6, "approx": 2, "unmodeled": 2,
                "exactPct": 60, "approxPct": 20, "modeledPct": 80, "unmodeledPct": 20,
            },
            "dummy": {"expectedDamage": 1234, "ttkTurns": 3, "speed": 633.9, "consistencyPct": 90},
            "enemy": {
                "survivabilityPct": 42.5, "control": 1.25, "reliabilityPct": 75,
                "ttkTurns": None, "enemyHpRemainingPct": 12.3,
            },
            "score": 55.5,
            "assumptionsCount": 48,
        }
        reactions = shared_fields.make_reactions({"+1": 3, "-1": 1, "heart": 2, "rocket": 1}, "2026-12-20T11:00:00Z")
        record = self.make_record()
        record.update({
            "issueNumber": 42,
            "evidence": evidence,
            "reactions": reactions,
            "supersedes": "previous-build",
            "publishedRevision": 3,
            "revisionHistory": [
                {"revision": 1, "submissionId": "sub_prev000001", "approvedAt": "2026-12-01T00:00:00Z", "title": "Old Build"},
                {"revision": 2, "submissionId": "sub_prev000002", "approvedAt": "2026-12-10T00:00:00Z", "supersedes": "previous-build"},
            ],
        })
        out, errs = self.normalize(record)
        self.assertEqual(errs, [])
        self.assertIsNotNone(out)
        self.assertEqual(out["issueNumber"], 42)
        self.assertEqual(out["evidence"], evidence)
        self.assertEqual(out["reactions"], reactions)
        self.assertEqual(list(out["reactions"].keys()), [
            "up", "down", "heart", "laugh", "hooray", "confused", "rocket", "eyes",
            "total", "net", "capturedAt",
        ])
        self.assertEqual(out["reactions"]["up"], 3)
        self.assertEqual(out["reactions"]["down"], 1)
        self.assertEqual(out["reactions"]["total"], 7)
        self.assertEqual(out["reactions"]["net"], 2)
        self.assertEqual(out["supersedes"], "previous-build")
        self.assertEqual(len(out["revisionHistory"]), 2)
        # Null issueNumber is allowed and omitted; absent reactions/evidence stay absent.
        record2 = self.make_record()
        record2["issueNumber"] = None
        out2, errs2 = self.normalize(record2)
        self.assertEqual(errs2, [])
        self.assertNotIn("issueNumber", out2)

        # Invalid optional fields are rejected.
        cases = [
            (("issueNumber",), 0, "issueNumber"),
            (("issueNumber",), True, "issueNumber"),
            (("issueNumber",), "42", "issueNumber"),
            (("evidence", "kind"), "modeled", "kind"),
            (("evidence", "generatedAt"), "not-a-date", "generatedAt"),
            (("evidence", "coverage", "exact"), -1, "coverage.exact"),
            (("evidence", "coverage", "exactPct"), 10, "exactPct"),
            (("evidence", "dummy", "consistencyPct"), 101, "consistencyPct"),
            (("evidence", "enemy", "survivabilityPct"), 101, "survivabilityPct"),
            (("evidence", "enemy", "control"), -1, "enemy.control"),
            (("evidence", "score"), 150, "score"),
            (("reactions", "total"), 99, "total"),
            (("reactions", "net"), 99, "net"),
            (("reactions", "up"), -1, "up"),
            (("reactions", "capturedAt"), "nope", "capturedAt"),
            (("supersedes",), "Not A Slug!", "supersedes"),
            (("supersedes",), "cleric-angel-wall", "own slug"),
            (("revisionHistory",), "nope", "revisionHistory"),
            (("revisionHistory",), [{"revision": 5}], "lower than publishedRevision"),
            (("revisionHistory",), [{"revision": 1}, {"revision": 1}], "strictly increasing"),
        ]
        for path, value, needle in cases:
            with self.subTest(path=path, needle=needle):
                rec = self.make_record()
                rec.update({
                    "issueNumber": 42,
                    "evidence": copy.deepcopy(evidence),
                    "reactions": copy.deepcopy(reactions),
                    "supersedes": "previous-build",
                    "publishedRevision": 3,
                })
                set_path(rec, path, value)
                out_bad, errs_bad = self.normalize(rec)
                self.assertIsNone(out_bad, f"expected rejection for {path}={value!r}")
                self.assertTrue(any(needle.lower() in e.lower() for e in errs_bad), (path, errs_bad))

        # Extra/unknown keys inside new nested shapes are rejected.
        for field, extra in (
            ("evidence", {"kind": "simulated", "extra": 1}),
            ("reactions", {"up": 0}),
        ):
            rec = self.make_record()
            rec[field] = extra
            out_bad, errs_bad = self.normalize(rec)
            self.assertIsNone(out_bad)
            self.assertTrue(any("missing required keys" in e for e in errs_bad), (field, errs_bad))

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


SLOW_ENABLED = os.environ.get("SIRALUM_SLOW") == "1"


@unittest.skipUnless(
    SLOW_ENABLED,
    "slow subprocess-heavy suite; set SIRALUM_SLOW=1 (npm run test:py) to run",
)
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
            shutil.copy2(PIPELINE_DIR / "shared_fields.py", tmp_root / "pipeline" / "shared_fields.py")
            shutil.copytree(ROOT / "public" / "data", tmp_root / "public" / "data")
            shutil.copytree(ROOT / "data" / "curated", tmp_root / "data" / "curated")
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

            # Additive build.itemNotes: valid map accepted, malformed key/value rejected.
            noted = copy.deepcopy(out)
            noted["build"]["itemNotes"] = {
                "artifact:1": "Artifact note.",
                "relic:relic:amalgam": "Relic note.",
                "card:cardset:abomination": "Card note.",
            }
            payload["builds"] = [noted]
            (data_dir / "sharedBuilds.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            result = self._run_validator(tmp_root)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            bad_notes = copy.deepcopy(out)
            bad_notes["build"]["itemNotes"] = {"slot:9": "bad key", "gems:1": "Contact me at private@example.com"}
            payload["builds"] = [bad_notes]
            (data_dir / "sharedBuilds.json").write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            result = self._run_validator(tmp_root)
            self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
            combined = (result.stdout + result.stderr).lower()
            self.assertIn("itemnotes", combined)
            payload["builds"] = [out]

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

    def test_validator_spec_signature_creature_field(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            (tmp_root / "pipeline").mkdir(parents=True)
            shutil.copy2(PIPELINE_DIR / "validate_data.py", tmp_root / "pipeline" / "validate_data.py")
            shutil.copy2(PIPELINE_DIR / "shared_fields.py", tmp_root / "pipeline" / "shared_fields.py")
            shutil.copytree(ROOT / "public" / "data", tmp_root / "public" / "data")
            shutil.copytree(ROOT / "data" / "curated", tmp_root / "data" / "curated")
            data_dir = tmp_root / "public" / "data"
            specs_path = data_dir / "specs.json"
            specs = json.loads(specs_path.read_text(encoding="utf-8"))

            # Current data validates and declares the three guaranteed party creatures on their specs.
            result = self._run_validator(tmp_root)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
            sig = {s["id"]: s["signatureCreatureId"] for s in specs if s.get("signatureCreatureId")}
            self.assertEqual(sig, {
                "spec:animator": "creature:animatus",
                "spec:grovetender": "creature:herbling",
                "spec:mermaid": "creature:benthic-guardian",
            })

            def write_specs(items):
                specs_path.write_text(json.dumps(items, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
                return self._run_validator(tmp_root)

            # Unknown creature id is rejected.
            bad = copy.deepcopy(specs)
            next(s for s in bad if s["id"] == "spec:animator")["signatureCreatureId"] = "creature:not-a-creature"
            result = write_specs(bad)
            self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
            self.assertIn("unknown signatureCreatureId", result.stdout + result.stderr)

            # Empty or non-string values are rejected.
            bad = copy.deepcopy(specs)
            next(s for s in bad if s["id"] == "spec:animator")["signatureCreatureId"] = ""
            result = write_specs(bad)
            self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
            self.assertIn("non-empty creature id", result.stdout + result.stderr)
            bad = copy.deepcopy(specs)
            next(s for s in bad if s["id"] == "spec:animator")["signatureCreatureId"] = ["creature:animatus"]
            result = write_specs(bad)
            self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
            self.assertIn("non-empty creature id", result.stdout + result.stderr)

            # Two specs cannot claim the same signature creature.
            bad = copy.deepcopy(specs)
            next(s for s in bad if s["id"] == "spec:engineer")["signatureCreatureId"] = "creature:animatus"
            result = write_specs(bad)
            self.assertEqual(result.returncode, 1, result.stdout + result.stderr)
            self.assertIn("already assigned", result.stdout + result.stderr)

    def test_validator_partial_party_and_commentary_direct_edits(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            (tmp_root / "pipeline").mkdir(parents=True)
            shutil.copy2(PIPELINE_DIR / "validate_data.py", tmp_root / "pipeline" / "validate_data.py")
            shutil.copy2(PIPELINE_DIR / "shared_fields.py", tmp_root / "pipeline" / "shared_fields.py")
            shutil.copytree(ROOT / "public" / "data", tmp_root / "public" / "data")
            shutil.copytree(ROOT / "data" / "curated", tmp_root / "data" / "curated")
            data_dir = tmp_root / "public" / "data"
            meta_path = data_dir / "meta.json"
            shard_path = data_dir / "sharedBuilds.json"

            record = self.make_record()
            for i in range(2, 6):
                record["build"]["party"][i] = make_slot(None, i)
            out, errs = self.normalize(record)
            self.assertEqual(errs, [])
            self.assertIsNotNone(out)
            base_meta = json.loads(meta_path.read_text(encoding="utf-8"))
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

            def write_and_run(builds):
                meta_path.write_text(json.dumps(base_meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
                shard_path.write_text(json.dumps({"meta": payload["meta"], "builds": builds}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
                return self._run_validator(tmp_root)

            result = write_and_run([out])
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

            def assert_bad(mutate, needles):
                bad = copy.deepcopy(out)
                mutate(bad)
                result = write_and_run([bad])
                self.assertEqual(result.returncode, 1, f"expected failure for {needles}: {result.stdout + result.stderr}")
                combined = (result.stdout + result.stderr).lower()
                for needle in needles:
                    self.assertIn(needle.lower(), combined, f"missing {needle!r} in {combined}")

            # Null slot content / gem content must be pristine.
            assert_bad(lambda b: b["build"]["party"][2].__setitem__("notes", "leftover"), ["pristine"])
            assert_bad(lambda b: b["build"]["party"][2]["gems"][0].__setitem__("tier", 5), ["pristine"])
            assert_bad(lambda b: b["build"]["party"][2]["artifact"].__setitem__("typeId", "shield"), ["pristine"])

            # Relic bearer must target a filled slot.
            relic_id = json.loads((data_dir / "relics.json").read_text(encoding="utf-8"))[0]["id"]
            assert_bad(
                lambda b: b["build"].__setitem__("relics", [{"id": f"srl-{SLUG}-1", "relicId": relic_id, "bearer": 2, "rank": 1}]),
                ["no creature"],
            )

            # Zero resolving creatures with pristine empty slots is rejected.
            def make_zero(b):
                for slot in b["build"]["party"]:
                    slot["creatureId"] = None
                    slot["fusionId"] = None
                    slot["artifactTraitId"] = None
                    slot["notes"] = ""
                    slot["artifact"] = {
                        "typeId": None, "tier": 1, "extraUpgrade": False,
                        "statSlots": [None, None, None], "trickSlots": [None, None], "spellSlotId": None,
                    }
                    slot["nether"] = {
                        "enabled": False, "rarity": 0, "traitIds": [None, None, None],
                        "spellIds": [None, None, None], "extraGemSlots": 0, "note": "",
                    }
                    slot["gems"] = [
                        {"spellId": None, "tier": 1, "propertyIds": [None, None, None]}
                        for _ in out["build"]["party"][0]["gems"]
                    ]
            assert_bad(make_zero, ["1..6 resolving creatures"])

            # Commentary bounds, plain text, present-empty, forbidden provider, combined cap.
            assert_bad(lambda b: b.__setitem__("turnOrder", "x" * 1201), ["at most 1200"])
            assert_bad(lambda b: b.__setitem__("macros", "<b>bad</b>"), ["html"])
            assert_bad(lambda b: b.__setitem__("whenToUse", ""), ["required"])
            assert_bad(lambda b: b.__setitem__("contentWarnings", []), ["non-empty list"])
            assert_bad(lambda b: b.__setitem__("changelog", "Copied from Compendium"), ["forbidden provider"])

            def max_commentary(b):
                b["setup"] = "s" * 4000
                b["turnOrder"] = "t" * 1200
                b["macros"] = "m" * 1200
                b["statPriorities"] = "p" * 800
                b["matchups"] = "x" * 800
                b["weakness"] = "w" * 600
                b["whenToUse"] = "u" * 500
                b["gate"] = "g" * 800
                b["mandatory"] = "d" * 800
                b["anointNotes"] = "a" * 800
                b["relicNotes"] = "r" * 800
                b["changelog"] = "l" * 400
                b.pop("contentWarnings", None)
            assert_bad(max_commentary, ["combined limit"])

            # Exact combined limit with commentary and partial party passes.
            good = copy.deepcopy(out)
            good["setup"] = "s" * 4000
            good["turnOrder"] = "t" * 500
            good["macros"] = "m" * 1200
            good["statPriorities"] = "p" * 800
            good["matchups"] = "x" * 800
            good["weakness"] = "w" * 600
            good["whenToUse"] = "u" * 500
            good["gate"] = "g" * 800
            good["mandatory"] = "d" * 800
            good["anointNotes"] = "a" * 800
            good["relicNotes"] = "r" * 800
            good["changelog"] = "l" * 400
            good.pop("contentWarnings", None)
            result = write_and_run([good])
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_validator_optional_v2_fields_accepted_and_bad_direct_edits_caught(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            (tmp_root / "pipeline").mkdir(parents=True)
            shutil.copy2(PIPELINE_DIR / "validate_data.py", tmp_root / "pipeline" / "validate_data.py")
            shutil.copy2(PIPELINE_DIR / "shared_fields.py", tmp_root / "pipeline" / "shared_fields.py")
            shutil.copytree(ROOT / "public" / "data", tmp_root / "public" / "data")
            shutil.copytree(ROOT / "data" / "curated", tmp_root / "data" / "curated")
            data_dir = tmp_root / "public" / "data"
            meta_path = data_dir / "meta.json"
            shard_path = data_dir / "sharedBuilds.json"

            record = self.make_record()
            record.update({
                "issueNumber": 42,
                "publishedRevision": 2,
                "supersedes": "previous-build",
                "evidence": {
                    "kind": "simulated",
                    "generatedAt": "2026-12-20T11:00:00Z",
                    "dataVersion": self.meta["snapshot"],
                    "coverage": {
                        "exact": 8, "approx": 1, "unmodeled": 1,
                        "exactPct": 80, "approxPct": 10, "modeledPct": 90, "unmodeledPct": 10,
                    },
                    "dummy": {"expectedDamage": 500, "ttkTurns": None, "speed": 100.5, "consistencyPct": 100},
                    "enemy": {"survivabilityPct": 25.5, "control": 1.5, "reliabilityPct": 60, "ttkTurns": 4},
                },
                "reactions": shared_fields.make_reactions({"+1": 5, "-1": 2, "eyes": 1}, "2026-12-20T10:00:00Z"),
                "revisionHistory": [
                    {"revision": 1, "submissionId": "sub_prev000001", "approvedAt": "2026-12-01T00:00:00Z"},
                ],
            })
            out, errs = self.normalize(record)
            self.assertEqual(errs, [])
            self.assertIsNotNone(out)
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            meta["counts"]["sharedBuilds"] = 1
            meta_path.write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            shard_meta = {
                "schemaVersion": builder.SCHEMA_VERSION,
                "generatedAt": out["approvedAt"],
                "count": 1,
                "reviewPolicy": builder.REVIEW_POLICY,
                "note": builder.SHARD_NOTE,
            }

            def write_and_run(entry):
                shard_path.write_text(
                    json.dumps({"meta": shard_meta, "builds": [entry]}, ensure_ascii=False, separators=(",", ":")),
                    encoding="utf-8",
                )
                return self._run_validator(tmp_root)

            result = write_and_run(out)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

            def assert_bad(mutate, needles):
                bad = copy.deepcopy(out)
                mutate(bad)
                result = write_and_run(bad)
                self.assertEqual(result.returncode, 1, f"expected failure for {needles}: {result.stdout + result.stderr}")
                combined = (result.stdout + result.stderr).lower()
                for needle in needles:
                    self.assertIn(needle.lower(), combined, f"missing {needle!r} in {combined}")

            assert_bad(lambda b: b.__setitem__("issueNumber", 0), ["issuenumber"])
            assert_bad(lambda b: b.__setitem__("issueNumber", "42"), ["issuenumber"])
            assert_bad(lambda b: b.__setitem__("evidence", {"kind": "modeled"}), ["evidence"])
            assert_bad(lambda b: b["evidence"]["coverage"].__setitem__("exactPct", 12), ["exactpct"])
            assert_bad(lambda b: b["evidence"]["enemy"].__setitem__("survivabilityPct", 120), ["survivabilitypct"])
            assert_bad(lambda b: b["reactions"].__setitem__("net", 99), ["net"])
            assert_bad(lambda b: b["reactions"].__setitem__("total", 99), ["total"])
            assert_bad(lambda b: b["reactions"].__setitem__("up", -1), ["up"])
            assert_bad(lambda b: b.__setitem__("supersedes", "Not A Slug!"), ["supersedes"])
            assert_bad(lambda b: b.__setitem__("supersedes", SLUG), ["own slug"])
            assert_bad(lambda b: b.__setitem__("revisionHistory", [{"revision": 2}]), ["revisionhistory"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
