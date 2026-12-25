"""Tests for pipeline/approve_submission.py (stdlib unittest).

Run with:
    python pipeline/test_approve_submission.py
    python -m unittest pipeline/test_approve_submission.py
"""
from __future__ import annotations

import contextlib
import copy
import io
import json
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import approve_submission as approve  # noqa: E402

try:
    import build_shared_library as builder  # noqa: E402
except Exception:  # pragma: no cover - optional compatibility test
    builder = None

STRATEGY = (
    "Open with the Cleric shield buffs, keep the party topped up, and let the fused attackers "
    "grind down each realm boss while protecting the healer."
)
SUMMARY = "A sturdy Life party that keeps the team alive through story realms."
ISSUE_URL = "https://github.com/IrulanSB/siralim-atlas/issues/42"


def make_slot(creature_id: str, i: int = 0) -> dict:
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


class ApprovalTestBase(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.atlas = approve.AtlasData(approve.DATA_DIR)
        spec = next((s for s in cls.atlas.specs if s["id"] == "spec:cleric"), cls.atlas.specs[0])
        cls.spec_id = spec["id"]
        cls.spec_name = spec["name"]
        cls.creatures = [c["id"] for c in cls.atlas.creatures[:6]]

    def make_packet(self) -> dict:
        build = {
            "id": "build_test123",
            "name": "Cleric Angel Wall",
            "createdAt": "2026-12-20T12:00:00.000Z",
            "updatedAt": "2026-12-20T12:00:00.000Z",
            "dataVersion": self.atlas.meta["snapshot"],
            "notes": "",
            "specializationId": self.spec_id,
            "party": [make_slot(cid, i) for i, cid in enumerate(self.creatures)],
            "perkRanks": {},
            "anointments": [],
            "ascensionAllSpecs": False,
            "relics": [],
            "cardTargets": {},
            "guildTargets": {},
        }
        return {
            "format": approve.FORMAT,
            "formatVersion": 1,
            "submissionId": "sub_test000001ab",
            "submittedAt": "2026-12-20T12:34:56.000Z",
            "content": {
                "title": "Cleric Angel Wall",
                "credit": "Test Player",
                "stage": "story",
                "rd": 60,
                "tags": ["beginner-friendly", "tanky"],
                "summary": SUMMARY,
                "strategy": STRATEGY,
                "experimental": False,
                "plannerUrl": "https://berated-bert.github.io/siralim-planner/#abc",
                "sourceUrl": "https://example.com/posts/123",
                "build": build,
            },
            "clientChecks": {
                "preflight": {"errors": 0, "warnings": 0, "info": 0, "creatures": 6},
                "dataVersion": self.atlas.meta["snapshot"],
            },
        }

    def make_packet_v2(self, creature_count: int = 6) -> dict:
        packet = self.make_packet()
        packet["formatVersion"] = approve.FORMAT_VERSION
        packet["clientChecks"]["preflight"]["creatures"] = creature_count
        for i in range(creature_count, 6):
            packet["content"]["build"]["party"][i]["creatureId"] = None
        return packet

    def validate(self, packet: dict):
        return approve.validate_packet(packet, self.atlas)

    def assert_invalid(self, packet: dict, needle: str) -> None:
        errors, _warnings = self.validate(packet)
        self.assertTrue(errors, f"expected validation errors containing {needle!r}")
        self.assertTrue(
            any(needle.lower() in e.lower() for e in errors),
            f"expected an error containing {needle!r}, got: {errors}",
        )


class TestPacketValidation(ApprovalTestBase):
    def test_valid_packet_passes_with_no_errors_or_warnings(self) -> None:
        errors, warnings = self.validate(self.make_packet())
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

    def test_warnings_are_allowed(self) -> None:
        packet = self.make_packet()
        packet["content"]["build"]["party"][0]["artifact"]["tier"] = 2  # content without a type -> warning
        errors, warnings = self.validate(packet)
        self.assertEqual(errors, [])
        self.assertEqual(len(warnings), 1)
        self.assertIn("choose an Artifact type", warnings[0])

        # Nether blueprint with content while disabled (legal tier-50 artifact with extra upgrade) -> warning only.
        packet = self.make_packet()
        slot = packet["content"]["build"]["party"][0]
        slot["artifact"].update({"typeId": "shield", "tier": 50, "extraUpgrade": True})
        slot["nether"]["traitIds"][0] = self.atlas.traits[0]["id"]
        errors, warnings = self.validate(packet)
        self.assertEqual(errors, [])
        self.assertTrue(any("Nether Stone blueprint has entries" in w for w in warnings))

    def test_rejects_legacy_license_and_declaration_fields(self) -> None:
        # Packets no longer carry license or declaration fields; the strict allowlist rejects them.
        for key, value in (
            ("license", "cc-by-4.0"),
            ("licenseAccepted", True),
            ("declarationAccepted", True),
        ):
            packet = self.make_packet()
            packet["content"][key] = value
            self.assert_invalid(packet, key)
            self.assert_invalid(packet, "unknown/private content keys")

    def test_strict_allowlists_reject_private_and_unknown_fields(self) -> None:
        for location in ("packet", "content", "build", "slot"):
            packet = self.make_packet()
            if location == "packet":
                packet["email"] = "private@example.com"
            elif location == "content":
                packet["content"]["discord"] = "user#0001"
            elif location == "build":
                packet["content"]["build"]["contact"] = "private@example.com"
            else:
                packet["content"]["build"]["party"][0]["phone"] = "555-1234"
            self.assert_invalid(packet, "unknown")

        packet = self.make_packet()
        packet["clientChecks"]["extra"] = True
        self.assert_invalid(packet, "unknown keys")

        packet = self.make_packet()
        packet["format"] = "other-format"
        self.assert_invalid(packet, "format")

        packet = self.make_packet()
        packet["formatVersion"] = 3
        self.assert_invalid(packet, "formatVersion")
        packet = self.make_packet()
        packet["formatVersion"] = 0
        self.assert_invalid(packet, "formatVersion")

        packet = self.make_packet()
        packet["formatVersion"] = True
        self.assert_invalid(packet, "formatVersion")

        packet = self.make_packet()
        packet["submissionId"] = "not-a-submission-id"
        self.assert_invalid(packet, "submissionId")

        packet = self.make_packet()
        packet["submittedAt"] = "yesterday"
        self.assert_invalid(packet, "submittedAt")

    def test_text_lengths_plain_text_and_contact_rejection(self) -> None:
        cases = [
            ("title", "ab", "at least 3"),
            ("title", "x" * 71, "at most 70"),
            ("title", "Line\nBreak", "single line"),
            ("credit", "x", "at least 2"),
            ("credit", "x" * 61, "at most 60"),
            ("summary", "too short", "at least 20"),
            ("summary", "x" * 161, "at most 160"),
            ("strategy", "too short", "at least 80"),
            ("strategy", "x" * 4001, "at most 4000"),
        ]
        for field, value, needle in cases:
            packet = self.make_packet()
            packet["content"][field] = value
            self.assert_invalid(packet, needle)

        for field, value, needle in [
            ("summary", "Contact me at player@example.com for the full Cleric setup.", "email"),
            ("credit", "Player <b>name</b>", "HTML"),
            ("strategy", STRATEGY + " <script>alert(1)</script>", "HTML"),
            ("strategy", STRATEGY + " javascript:alert(1)", "HTML"),
            ("title", "DM someone@example.org", "email"),
        ]:
            packet = self.make_packet()
            packet["content"][field] = value
            self.assert_invalid(packet, needle)

        # Build notes, slot notes and Nether notes are public too.
        packet = self.make_packet()
        packet["content"]["build"]["notes"] = "email me at private@example.com"
        self.assert_invalid(packet, "email")
        packet = self.make_packet()
        packet["content"]["build"]["party"][1]["notes"] = "<img src=x onerror=alert(1)>"
        self.assert_invalid(packet, "HTML")
        packet = self.make_packet()
        packet["content"]["build"]["party"][0]["nether"]["note"] = "x" * 501
        self.assert_invalid(packet, "too long")

    def test_stage_rd_and_tags(self) -> None:
        for stage in ("story", "post-story", "gotg", "guilds"):
            packet = self.make_packet()
            packet["content"]["stage"] = stage
            errors, _ = self.validate(packet)
            self.assertEqual(errors, [], stage)
        for stage in ("unknown", "", "endgame", 5):
            packet = self.make_packet()
            packet["content"]["stage"] = stage
            self.assert_invalid(packet, "stage")

        for rd in (None, 1, 600):
            packet = self.make_packet()
            packet["content"]["rd"] = rd
            errors, _ = self.validate(packet)
            self.assertEqual(errors, [], str(rd))
        for rd in (0, 601, -2, 1.5, "60", True):
            packet = self.make_packet()
            packet["content"]["rd"] = rd
            self.assert_invalid(packet, "rd")

        errors, _ = self.validate(self.make_packet())
        self.assertEqual(errors, [])
        packet = self.make_packet()
        packet["content"]["tags"] = list(approve.SUBMISSION_TAGS[:5])
        self.assert_invalid(packet, "at most 4")
        packet = self.make_packet()
        packet["content"]["tags"] = ["tanky", "tanky"]
        self.assert_invalid(packet, "repeat")
        packet = self.make_packet()
        packet["content"]["tags"] = ["made-up-tag"]
        self.assert_invalid(packet, "unknown tag")
        packet = self.make_packet()
        packet["content"]["tags"] = [1]
        self.assert_invalid(packet, "list of tag strings")

    def test_urls_require_https_public_and_planner_host(self) -> None:
        # http is rejected by the approval script because the Shared builds builder requires https
        packet = self.make_packet()
        packet["content"]["sourceUrl"] = "http://example.com/guide"
        self.assert_invalid(packet, "https")

        packet = self.make_packet()
        packet["content"]["sourceUrl"] = "https://berated-bert.github.io/siralim-planner/#not-source"
        errors, _ = self.validate(packet)
        self.assertEqual(errors, [])  # valid public https source URL (any public host)

        bad_planners = [
            "javascript:alert(1)",
            "data:text/html,<script>alert(1)</script>",
            "http://berated-bert.github.io/siralim-planner/#x",
            "https://example.com/siralim-planner/",
            "https://berated-bert.github.io/other",
            "https://localhost/siralim-planner/",
            "https://127.0.0.1/siralim-planner/",
            "https://user:pass@berated-bert.github.io/siralim-planner/",
            "https://berated-bert.github.io/siralim-planner/?email=a@b.com",
            "https://berated-bert.github.io/siralim-planner/<!--x-->",
        ]
        for url in bad_planners:
            packet = self.make_packet()
            packet["content"]["plannerUrl"] = url
            self.assert_invalid(packet, "plannerUrl")

        for url in [
            "javascript:alert(1)",
            "data:text/html,x",
            "ftp://example.com/x",
            "http://example.com/x",
            "https://localhost/x",
            "https://192.168.1.5/x",
            "https://10.0.0.2/x",
            "https://printer.local/x",
            "https://user:pass@example.com/x",
            "not a url",
        ]:
            packet = self.make_packet()
            packet["content"]["sourceUrl"] = url
            self.assert_invalid(packet, "sourceUrl")

        packet = self.make_packet()
        packet["content"]["plannerUrl"] = "https://example.com/" + "a" * 600
        self.assert_invalid(packet, "too long")

    def test_format_v2_accepts_valid_partial_packets_and_legacy_v1_requires_six(self) -> None:
        errors, warnings = self.validate(self.make_packet_v2(6))
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])
        for count in range(1, 7):
            packet = self.make_packet_v2(count)
            errors, _ = self.validate(packet)
            self.assertEqual(errors, [], f"{count} creatures: {errors}")

        # 0 creatures blocked in v2.
        zero = self.make_packet_v2(0)
        errors, _ = self.validate(zero)
        self.assertTrue(any("at least 1" in e.lower() for e in errors), errors)
        self.assertTrue(any("1..6" in e for e in errors), errors)

        # Legacy v1 still requires six resolving creatures.
        for count in (1, 5):
            legacy = self.make_packet()
            for i in range(count - 1, 6):
                legacy["content"]["build"]["party"][i]["creatureId"] = None
            legacy["clientChecks"]["preflight"]["creatures"] = count
            errors, _ = self.validate(legacy)
            self.assertTrue(any("creatureId" in e or "all six" in e for e in errors), errors)
            self.assertTrue(any("6 required" in e for e in errors), errors)

        # Pristine empty slot with an empty gem list is accepted.
        packet = self.make_packet_v2(5)
        packet["content"]["build"]["party"][5]["gems"] = []
        errors, _ = self.validate(packet)
        self.assertEqual(errors, [])

        # Duplicate creatures are allowed.
        dup = self.make_packet_v2(6)
        dup["content"]["build"]["party"][1]["creatureId"] = dup["content"]["build"]["party"][0]["creatureId"]
        errors, _ = self.validate(dup)
        self.assertEqual(errors, [])

        # Preflight creature count must be an integer 1..6 and match resolving creatures.
        mismatch = self.make_packet_v2(5)
        mismatch["clientChecks"]["preflight"]["creatures"] = 4
        self.assert_invalid(mismatch, "must equal")
        for bad_count in (0, 7, -1):
            bad = self.make_packet_v2(5)
            bad["clientChecks"]["preflight"]["creatures"] = bad_count
            errors, _ = self.validate(bad)
            self.assertTrue(any("preflight.creatures" in e for e in errors), errors)

    def test_format_v2_rejects_null_slot_content_and_empty_relic_bearers(self) -> None:
        def mutate_slot(fn):
            packet = self.make_packet_v2(5)
            fn(packet["content"]["build"]["party"][5])
            return packet

        trait_id = self.atlas.traits[0]["id"]
        spell_id = self.atlas.spells[0]["id"]
        prop_id = self.atlas.gem_props[0]["id"]
        cid = self.creatures[0]
        cases = [
            (mutate_slot(lambda s: s["artifact"].update({"typeId": "shield"})), "pristine"),
            (mutate_slot(lambda s: s["artifact"].update({"tier": 2})), "pristine"),
            (mutate_slot(lambda s: s["artifact"].update({"statSlots": [next(m["id"] for m in self.atlas.artifact_mods if m["category"] == "stat"), None, None]})), "pristine"),
            (mutate_slot(lambda s: s.update({"artifactTraitId": trait_id})), "pristine"),
            (mutate_slot(lambda s: s["nether"].update({"enabled": True})), "pristine"),
            (mutate_slot(lambda s: s["nether"].update({"note": "nether note"})), "pristine"),
            (mutate_slot(lambda s: s["gems"][0].update({"spellId": spell_id})), "pristine"),
            (mutate_slot(lambda s: s["gems"][0].update({"propertyIds": [prop_id, None, None], "tier": 5})), "pristine"),
            (mutate_slot(lambda s: s.update({"notes": "leftover note"})), "pristine"),
            (mutate_slot(lambda s: s.update({"fusionId": cid})), "pristine"),
        ]
        for packet, needle in cases:
            self.assert_invalid(packet, needle)

        relic_id = self.atlas.relics[0]["id"]
        packet = self.make_packet_v2(5)
        packet["content"]["build"]["relics"] = [{"id": "r", "relicId": relic_id, "bearer": 5, "rank": 1}]
        errors, _ = self.validate(packet)
        self.assertTrue(any("no resolving creature" in e for e in errors), errors)

        packet = self.make_packet_v2(5)
        packet["content"]["build"]["relics"] = [{"id": "r", "relicId": relic_id, "bearer": 0, "rank": 1}]
        errors, _ = self.validate(packet)
        self.assertEqual(errors, [])

    def test_commentary_fields_bounds_combined_cap_and_safety(self) -> None:
        packet = self.make_packet_v2(5)
        commentary = {
            "turnOrder": "Turn 1: buff -> shield.",
            "macros": "Shield macro each turn.",
            "statPriorities": "Health then Defense.",
            "matchups": "Good vs slow bosses.",
            "weakness": "Weak to dispel.",
            "whenToUse": "Story realms.",
            "gate": "Tier 50 artifact.",
            "mandatory": "Cleric anchor.",
            "anointNotes": "Sustain first.",
            "relicNotes": "Optional on slot 1.",
            "changelog": "v1.",
            "contentWarnings": ["Bright spell effects.", "Flashing lights."],
        }
        packet["content"].update(commentary)
        errors, warnings = self.validate(packet)
        self.assertEqual(errors, [])
        self.assertEqual(warnings, [])

        # Optional keys must be omitted when unused and present-empty values rejected.
        for key in ("turnOrder", "macros", "weakness", "contentWarnings"):
            for empty in ("", "   ", None):
                p = self.make_packet_v2(5)
                p["content"][key] = empty
                self.assert_invalid(p, key)
        p = self.make_packet_v2(5)
        p["content"]["contentWarnings"] = []
        errors, _ = self.validate(p)
        self.assertTrue(any("must not be empty" in e for e in errors), errors)

        # Per-field upper bounds and exact boundary acceptance.
        limits = {
            "turnOrder": 1200, "macros": 1200, "statPriorities": 800, "matchups": 800,
            "weakness": 600, "whenToUse": 500, "gate": 800, "mandatory": 800,
            "anointNotes": 800, "relicNotes": 800, "changelog": 400,
        }
        for key, max_len in limits.items():
            p = self.make_packet_v2(5)
            p["content"][key] = "c" * max_len
            errors, _ = self.validate(p)
            self.assertEqual(errors, [], key)
            p["content"][key] = "c" * (max_len + 1)
            self.assert_invalid(p, "at most")

        # contentWarnings list bounds.
        p = self.make_packet_v2(5)
        p["content"]["contentWarnings"] = ["w"] * 11
        self.assert_invalid(p, "at most 10")
        p = self.make_packet_v2(5)
        p["content"]["contentWarnings"] = ["w" * 201]
        self.assert_invalid(p, "at most 200")
        p = self.make_packet_v2(5)
        p["content"]["contentWarnings"] = ["ok", ""]
        self.assert_invalid(p, "required")
        p = self.make_packet_v2(5)
        p["content"]["contentWarnings"] = "not a list"
        self.assert_invalid(p, "list of strings")

        # Combined cap: all maxima sum to 12700; trim turnOrder to 500 for exactly 12000.
        maxed = {
            "strategy": "s" * 4000,
            "turnOrder": "t" * 1200,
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
        p = self.make_packet_v2(5)
        p["content"].update(maxed)
        errors, _ = self.validate(p)
        self.assertTrue(any("combined limit" in e for e in errors), errors)
        maxed["turnOrder"] = "t" * 500
        p["content"].update(maxed)
        errors, _ = self.validate(p)
        self.assertEqual(errors, [], errors)

        # Plain text rules + forbidden provider/legacy references on commentary.
        for key, value, needle in [
            ("turnOrder", "Contact player@example.com", "email"),
            ("macros", "<b>bad</b>", "HTML"),
            ("weakness", "javascript:alert(1)", "HTML"),
            ("changelog", "bad\x07control", "control"),
            ("matchups", "Use the Compendium route.", "forbidden provider"),
            ("gate", "Copied from communityBuilds data.", "legacy community"),
        ]:
            p = self.make_packet_v2(5)
            p["content"][key] = value
            self.assert_invalid(p, needle)
        p = self.make_packet_v2(5)
        p["content"]["contentWarnings"] = ["Contact player@example.com"]
        self.assert_invalid(p, "email")

        # Legacy v1 packets reject the new commentary keys.
        legacy = self.make_packet()
        legacy["content"]["turnOrder"] = "Turn 1"
        self.assert_invalid(legacy, "unknown/private content keys")

    def test_forbidden_provider_text_is_rejected(self) -> None:
        packet = self.make_packet()
        packet["content"]["strategy"] = STRATEGY + " Copied from the Compendium."
        self.assert_invalid(packet, "forbidden provider")

    def test_build_requires_exactly_six_resolving_creatures(self) -> None:
        packet = self.make_packet()
        packet["content"]["build"]["party"] = packet["content"]["build"]["party"][:5]
        errors, _ = self.validate(packet)
        self.assertTrue(any("exactly 6 slots" in e for e in errors), errors)

        packet = self.make_packet()
        packet["content"]["build"]["party"][2] = make_slot("creature:does-not-exist", 2)
        self.assert_invalid(packet, "creatureId must resolve")

        packet = self.make_packet()
        packet["content"]["build"]["party"][0]["creatureId"] = None
        self.assert_invalid(packet, "creatureId")

        packet = self.make_packet()
        packet["content"]["build"]["party"][0]["fusionId"] = "creature:nope"
        self.assert_invalid(packet, "fusionId")

        packet = self.make_packet()
        packet["clientChecks"]["preflight"]["creatures"] = 5
        self.assert_invalid(packet, "6 required")

        packet = self.make_packet()
        packet["clientChecks"]["preflight"]["errors"] = 2
        self.assert_invalid(packet, "0 required")

        packet = self.make_packet()
        packet["content"]["build"]["specializationId"] = "spec:does-not-exist"
        self.assert_invalid(packet, "specializationId")

    def test_any_spec_build_is_allowed(self) -> None:
        packet = self.make_packet()
        packet["content"]["build"]["specializationId"] = None
        errors, _ = self.validate(packet)
        self.assertEqual(errors, [])

    def test_artifact_structural_and_legality_errors(self) -> None:
        def mutate(fn):
            packet = self.make_packet()
            fn(packet["content"]["build"]["party"][0], packet["content"]["build"])
            return packet

        stat_mod = next(m["id"] for m in self.atlas.artifact_mods if m["category"] == "stat")
        trick_mod = next(m["id"] for m in self.atlas.artifact_mods if m["category"] == "trick")
        spell_gem_mod = next((m["id"] for m in self.atlas.artifact_mods if m["key"] == "SPELLGEMSLOTS"), None)
        trait_id = self.atlas.traits[0]["id"]
        spell_id = self.atlas.spells[0]["id"]

        cases = [
            (mutate(lambda s, b: s["artifact"].update({"typeId": "unknown"})), "artifact.typeId"),
            (mutate(lambda s, b: s["artifact"].update({"typeId": "shield", "tier": 0})), "artifact.tier"),
            (mutate(lambda s, b: s["artifact"].update({"typeId": "shield", "tier": 51})), "artifact.tier"),
            (mutate(lambda s, b: s["artifact"].update({"typeId": "shield", "tier": 49, "extraUpgrade": True})), "extraUpgrade"),
            (mutate(lambda s, b: s["artifact"].update({"typeId": "shield", "tier": 2, "statSlots": [stat_mod, None, None]})), "unlocks at artifact tier 3"),
            (mutate(lambda s, b: s["artifact"].update({"typeId": "shield", "tier": 25, "statSlots": [trick_mod, None, None]})), "not a stat"),
            (mutate(lambda s, b: s["artifact"].update({"typeId": "shield", "tier": 25, "trickSlots": [None, stat_mod]})), "not a trick"),
            (mutate(lambda s, b: s["artifact"].update({"typeId": "shield", "tier": 4, "trickSlots": [trick_mod, None]})), "unlocks at artifact tier 5"),
            (mutate(lambda s, b: s["artifact"].update({"typeId": "shield", "tier": 14, "artifactTraitId": None, "tier": 14}) or s.update({"artifactTraitId": trait_id})), "artifactTraitId unlocks"),
            (mutate(lambda s, b: s["artifact"].update({"typeId": "shield", "tier": 49, "spellSlotId": spell_id})), "spellSlotId unlocks"),
            (mutate(lambda s, b: s["artifact"].update({"typeId": "shield", "tier": 50, "spellSlotId": "spell:nope"})), "spellSlotId"),
            (mutate(lambda s, b: s.update({"artifactTraitId": "trait:nope"})), "artifactTraitId"),
            (mutate(lambda s, b: s["nether"].update({"enabled": True})), "Nether Slot"),
            (mutate(lambda s, b: s["artifact"].update({"typeId": "shield", "tier": 50, "extraUpgrade": True}) or s["nether"].update({"enabled": True, "rarity": -1})), "rarity"),
            (mutate(lambda s, b: s["artifact"].update({"typeId": "shield", "tier": 50, "extraUpgrade": True}) or s["nether"].update({"enabled": True, "extraGemSlots": 9})), "extraGemSlots"),
            (mutate(lambda s, b: s["artifact"].update({"typeId": "shield", "tier": 50, "extraUpgrade": True}) or s["nether"].update({"enabled": True, "traitIds": [trait_id, trait_id, trait_id, trait_id]})), "at most 3"),
            (mutate(lambda s, b: s["artifact"].update({"typeId": "shield", "tier": 50, "extraUpgrade": True}) or s["nether"].update({"enabled": True, "spellIds": [spell_id, None, None], "extraGemSlots": 1}) or s["gems"].append({"spellId": None, "tier": 1, "propertyIds": [None, None, None]})), ""),
        ]
        # The last case is valid (5 gems allowed with 1 extra nether slot).
        for packet, needle in cases:
            errors, _ = self.validate(packet)
            if needle == "":
                self.assertEqual(errors, [])
            else:
                self.assertTrue(any(needle.lower() in e.lower() for e in errors), f"{needle!r} not in {errors}")

        # Trick slot Spell Gem Slots grant an extra gem slot.
        packet = self.make_packet()
        slot = packet["content"]["build"]["party"][0]
        slot["artifact"].update({"typeId": "shield", "tier": 5, "trickSlots": [spell_gem_mod, None]})
        slot["gems"].append({"spellId": None, "tier": 1, "propertyIds": [None, None, None]})
        errors, _ = self.validate(packet)
        self.assertEqual(errors, [])

        # Overflow is still an error without the slot.
        packet = self.make_packet()
        packet["content"]["build"]["party"][0]["gems"].append({"spellId": None, "tier": 1, "propertyIds": [None, None, None]})
        self.assert_invalid(packet, "only 3 slots")

    def test_gem_errors_and_warnings(self) -> None:
        prop = self.atlas.gem_props[0]["id"]
        spell = self.atlas.spells[0]
        cases = []

        def mutate(fn):
            packet = self.make_packet()
            fn(packet["content"]["build"]["party"][0])
            return packet

        cases.append((mutate(lambda s: s["gems"][0].update({"tier": 0})), "tier must be an integer"))
        cases.append((mutate(lambda s: s["gems"][0].update({"tier": 16})), "tier must be an integer"))
        cases.append((mutate(lambda s: s["gems"][0].update({"spellId": "spell:nope"})), "spellId"))
        cases.append((mutate(lambda s: s["gems"][0].update({"propertyIds": ["gemprop:nope", None, None]})), "propertyIds"))
        cases.append((mutate(lambda s: s["gems"][0].update({"tier": 5, "propertyIds": [prop, prop, None]})), "more than once"))
        cases.append((mutate(lambda s: s["gems"][0].update({"tier": 4, "propertyIds": [prop, None, None]})), "allows 0 property"))
        for packet, needle in cases:
            errors, _ = self.validate(packet)
            self.assertTrue(any(needle.lower() in e.lower() for e in errors), f"{needle!r} not in {errors}")

        # Warning: properties on an empty gem.
        packet = mutate(lambda s: s["gems"][0].update({"tier": 5, "propertyIds": [prop, None, None]}))
        errors, warnings = self.validate(packet)
        self.assertEqual(errors, [])
        self.assertTrue(any("empty Spell Gem" in w for w in warnings))

        # Warning: duplicate spell in the same slot (use one matching the creature's class if possible).
        matching = next((x["id"] for x in self.atlas.spells if x.get("klass") == self.atlas.creatures[0].get("klass")), spell["id"])
        packet = mutate(lambda s: (s["gems"][0].update({"spellId": matching}), s["gems"][1].update({"spellId": matching})))
        errors, warnings = self.validate(packet)
        self.assertEqual(errors, [])
        self.assertTrue(any("equipped in both Gem 1 and Gem 2" in w for w in warnings))

    def test_evoker_mastery_suppresses_off_class_gem_warning(self) -> None:
        aegis = next(c["id"] for c in self.atlas.creatures if c["name"] == "Aegis Angel")
        chaos_bolt = next(s["id"] for s in self.atlas.spells if s["name"] == "Chaos Bolt")
        packet = self.make_packet()
        build = packet["content"]["build"]
        build["specializationId"] = "spec:evoker"
        build["perkRanks"] = {"perk:evoker:chaos-mastery": 1}
        build["party"][0]["creatureId"] = aegis
        build["party"][0]["gems"][0]["spellId"] = chaos_bolt
        errors, warnings = self.validate(packet)
        self.assertEqual(errors, [])
        self.assertFalse(any("is Chaos" in w or "own class's gems" in w for w in warnings), warnings)

        # Without the mastery the off-class gem still warns.
        packet["content"]["build"]["perkRanks"] = {}
        errors, warnings = self.validate(packet)
        self.assertEqual(errors, [])
        self.assertTrue(any("is Chaos" in w for w in warnings), warnings)

    def test_team_perks_anointments_relics_cards_guilds(self) -> None:
        spec = self.atlas.specs_by_id[self.spec_id]
        perk_id = spec["perkIds"][0]
        perk = self.atlas.perks_by_id[perk_id]
        eligible = next(p["id"] for p in self.atlas.perks if p.get("anointmentEligible"))
        ineligible = next(p["id"] for p in self.atlas.perks if not p.get("anointmentEligible"))
        relic_id = self.atlas.relics[0]["id"]
        card = self.atlas.cards[0]
        gid = next(iter(self.atlas.guild_ids))

        good = self.make_packet()
        good["content"]["build"]["perkRanks"] = {perk_id: min(1, perk["ranks"])}
        good["content"]["build"]["anointments"] = [eligible]
        good["content"]["build"]["relics"] = [{"id": "relic_1", "relicId": relic_id, "bearer": 0, "rank": 10}]
        good["content"]["build"]["cardTargets"] = {card["id"]: 1}
        good["content"]["build"]["guildTargets"] = {gid: 10}
        errors, _ = self.validate(good)
        self.assertEqual(errors, [])

        cases = []
        p = copy.deepcopy(good); p["content"]["build"]["perkRanks"] = {perk_id: perk["ranks"] + 1}; cases.append((p, "perkRanks"))
        p = copy.deepcopy(good); p["content"]["build"]["perkRanks"] = {"perk:nope": 1}; cases.append((p, "unknown perk"))
        p = copy.deepcopy(good); p["content"]["build"]["perkRanks"] = {perk_id: True}; cases.append((p, "perkRanks"))
        p = copy.deepcopy(good); p["content"]["build"]["anointments"] = ["perk:nope"]; cases.append((p, "unknown perk"))
        p = copy.deepcopy(good); p["content"]["build"]["anointments"] = [eligible, eligible]; cases.append((p, "more than once"))
        p = copy.deepcopy(good); p["content"]["build"]["anointments"] = [ineligible]; cases.append((p, "not Anointment-eligible"))
        p = copy.deepcopy(good); p["content"]["build"]["anointments"] = [eligible] * 1; p["content"]["build"]["anointments"] = [eligible]; p["content"]["build"]["relics"] = [{"id": "r", "relicId": "relic:nope", "bearer": 0, "rank": 1}]; cases.append((p, "relicId"))
        p = copy.deepcopy(good); p["content"]["build"]["relics"] = [{"id": "r1", "relicId": relic_id, "bearer": 0, "rank": 1}, {"id": "r2", "relicId": relic_id, "bearer": 1, "rank": 1}]; cases.append((p, "attuned more than once"))
        p = copy.deepcopy(good); p["content"]["build"]["relics"] = [{"id": "r", "relicId": relic_id, "bearer": 0, "rank": 101}]; cases.append((p, "rank must be an integer 1..100"))
        p = copy.deepcopy(good); p["content"]["build"]["relics"] = [{"id": "r", "relicId": relic_id, "bearer": 6, "rank": 1}]; cases.append((p, "bearer"))
        p = copy.deepcopy(good); p["content"]["build"]["cardTargets"] = {card["id"]: 9}; cases.append((p, "cardTargets"))
        p = copy.deepcopy(good); p["content"]["build"]["cardTargets"] = {"cardset:nope": 1}; cases.append((p, "unknown card set"))
        p = copy.deepcopy(good); p["content"]["build"]["guildTargets"] = {gid: 51}; cases.append((p, "guildTargets"))
        p = copy.deepcopy(good); p["content"]["build"]["guildTargets"] = {"guild:nope": 1}; cases.append((p, "unknown guild"))
        p = copy.deepcopy(good); p["content"]["build"]["party"][0]["artifact"]["trickSlots"] = [None, None]; p["content"]["build"]["party"][0]["artifact"]["tier"] = 1; p["content"]["build"]["party"][0]["artifact"]["statSlots"] = [None, None, None]
        for packet, needle in cases:
            errors, _ = self.validate(packet)
            self.assertTrue(any(needle.lower() in e.lower() for e in errors), f"{needle!r} not in {errors}")

    def test_anointment_cap_including_royal_highborn(self) -> None:
        royal_perks = [p for p in self.atlas.perks if p.get("specName") == "Royal"]
        highborn = next((p for p in royal_perks if p.get("name") == "Highborn"), None)
        if not highborn or "spec:royal" not in self.atlas.specs_by_id:
            self.skipTest("Royal spec data unavailable")
        eligible = [p["id"] for p in self.atlas.perks if p.get("anointmentEligible")]
        base = self.make_packet()
        base["content"]["build"]["specializationId"] = "spec:royal"
        base["content"]["build"]["anointments"] = eligible[:6]
        errors, _ = self.validate(base)
        self.assertTrue(any("over the cap of 5" in e for e in errors), errors)
        base["content"]["build"]["perkRanks"] = {highborn["id"]: 1}
        errors, _ = self.validate(base)
        self.assertEqual(errors, [])  # Highborn raises the cap to 8
        base["content"]["build"]["ascensionAllSpecs"] = True
        base["content"]["build"]["anointments"] = eligible[:9]
        errors, _ = self.validate(base)
        self.assertEqual(errors, [])  # Ascended Highborn raises the cap to 10
        base["content"]["build"]["anointments"] = eligible[:11]
        errors, _ = self.validate(base)
        self.assertTrue(any("over the cap of 10" in e for e in errors), errors)

    def test_trait_stack_warning(self) -> None:
        candidate = next(
            (c for c in self.atlas.creatures if self.atlas.traits_by_id.get(c["traitId"], {}).get("doesNotStack")),
            None,
        )
        if not candidate:
            self.skipTest("no doesNotStack creature fixture")
        packet = self.make_packet()
        slot = packet["content"]["build"]["party"][0]
        slot["creatureId"] = candidate["id"]
        slot["artifact"].update({"typeId": "shield", "tier": 15})
        slot["artifactTraitId"] = candidate["traitId"]
        errors, warnings = self.validate(packet)
        self.assertEqual(errors, [])
        self.assertTrue(any("does not stack" in w for w in warnings), warnings)

    def test_oversized_packet_rejected(self) -> None:
        packet = self.make_packet()
        errors, _ = self.validate(packet)
        self.assertEqual(errors, [])
        errors, _ = approve.validate_packet(packet, self.atlas, raw_size=approve.PACKET_MAX_BYTES + 1)
        self.assertTrue(any("too large" in e for e in errors))

    def test_packet_size_uses_compact_utf8_json_and_cap_boundary(self) -> None:
        packet = self.make_packet()
        compact = approve.packet_compact_size(packet)
        spaced = len(json.dumps(packet, ensure_ascii=False).encode("utf-8"))
        self.assertEqual(compact, len(json.dumps(packet, ensure_ascii=False, separators=(",", ":")).encode("utf-8")))
        self.assertLess(compact, spaced)  # default json.dumps adds spaces after separators

        # Exact compact boundary is allowed; one byte over is rejected.
        errors, _ = approve.validate_packet(packet, self.atlas, raw_size=approve.PACKET_MAX_BYTES)
        self.assertEqual(errors, [])
        errors, _ = approve.validate_packet(packet, self.atlas, raw_size=approve.PACKET_MAX_BYTES + 1)
        self.assertTrue(any("too large" in e for e in errors))

        # Payload at exactly the compact limit whose default (spaced) encoding exceeds it.
        n = approve.PACKET_MAX_BYTES - len('{"x":""}')
        boundary_obj = {"x": "a" * n}
        self.assertEqual(approve.packet_compact_size(boundary_obj), approve.PACKET_MAX_BYTES)
        self.assertGreater(len(json.dumps(boundary_obj, ensure_ascii=False).encode("utf-8")), approve.PACKET_MAX_BYTES)
        errors, _ = approve.validate_packet(boundary_obj, self.atlas, raw_size=approve.packet_compact_size(boundary_obj))
        self.assertFalse(any("too large" in e for e in errors))
        errors, _ = approve.validate_packet(
            boundary_obj, self.atlas, raw_size=len(json.dumps(boundary_obj, ensure_ascii=False).encode("utf-8")),
        )
        self.assertTrue(any("too large" in e for e in errors))

        # UTF-8 bytes, not code points, are counted.
        self.assertEqual(approve.packet_compact_size({"x": "é"}), len('{"x":"é"}'.encode("utf-8")))
        self.assertEqual(approve.packet_compact_size({"x": "é"}), 10)

        # Packet files measure the compact re-serialization, not pretty file bytes.
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "packet.json"
            path.write_text(json.dumps(packet, indent=2), encoding="utf-8")
            parsed, size, meta = approve.read_packet_input(SimpleNamespace(
                packet=str(path), body_file=None, issue=None, repo=approve.DEFAULT_REPO,
            ))
            self.assertEqual(parsed, packet)
            self.assertEqual(size, compact)
            self.assertIsNone(meta)


class TestExtraction(ApprovalTestBase):
    def test_accepts_whole_json_fenced_code_packet_tags_and_issue_form_sections(self) -> None:
        packet = self.make_packet()
        compact = json.dumps(packet)
        pretty = json.dumps(packet, indent=2)
        self.assertEqual(approve.extract_packet(compact), packet)
        self.assertEqual(approve.extract_packet(pretty), packet)
        self.assertEqual(approve.extract_packet(f"```json\n{pretty}\n```"), packet)
        self.assertEqual(approve.extract_packet(f"~~~json\n{compact}\n~~~"), packet)
        self.assertEqual(approve.extract_packet(f"<submission_packet>\n{pretty}\n</submission_packet>"), packet)
        self.assertEqual(approve.extract_packet(f'<submission_packet id="x">```json\n{compact}\n```</submission_packet>'), packet)

        issue_body = (
            "### Submission packet (JSON)\n\n"
            f"{pretty}\n\n"
            "### Additional context for the reviewer (optional)\n\n"
            "- [X] Public issue notes\n\n"
            "_No response_\n"
        )
        self.assertEqual(approve.extract_packet(issue_body), packet)

        fenced_section_body = (
            "### Submission packet (JSON)\n\n"
            f"```json\n{pretty}\n```\n\n"
            "### Additional context for the reviewer (optional)\n\n- [X] ok\n"
        )
        self.assertEqual(approve.extract_packet(fenced_section_body), packet)

        embedded = f"Here is the packet:\n\nsome text\n{compact}\n\nThanks!"
        self.assertEqual(approve.extract_packet(embedded), packet)

        no_newline_fence = "```json " + compact + " ```"
        self.assertEqual(approve.extract_packet(no_newline_fence), packet)

    def test_rejects_missing_malformed_or_wrong_format(self) -> None:
        for text in ("", "   ", "no json here", "### Submission packet\n\n_No response_\n", "```json\n{bad\n```"):
            with self.assertRaises(ValueError):
                approve.extract_packet(text)
        wrong = self.make_packet()
        wrong["format"] = "something-else"
        with self.assertRaises(ValueError):
            approve.extract_packet(json.dumps(wrong))


class TestSlugAndRecord(ApprovalTestBase):
    def test_slugify_and_generate_slug(self) -> None:
        self.assertEqual(approve.slugify("Cleric Angel Wall!"), "cleric-angel-wall")
        self.assertEqual(approve.slugify("  Ünïcode — Crème Brûlée  "), "unicode-creme-brulee")
        self.assertEqual(approve.slugify("---"), "")
        self.assertEqual(len(approve.slugify("a" * 100)), 64)
        self.assertFalse(approve.slugify("word " * 30).endswith("-"))
        self.assertEqual(approve.generate_slug("Cleric Angel Wall", "Cleric"), "cleric-cleric-angel-wall")
        self.assertEqual(approve.generate_slug("Any Build Title", None), "any-build-title")
        self.assertEqual(approve.generate_slug("!!!", None), "shared-build")
        self.assertEqual(approve.slugify("Cleric Angel Wall"), approve.slugify("cleric  angel  wall"))

    def test_record_shape_and_builder_compatibility(self) -> None:
        packet = self.make_packet()
        now = datetime(2026, 12, 21, 1, 2, 3, tzinfo=timezone.utc)
        record = approve.build_approved_record(
            packet, self.atlas, "cleric-angel-wall", "IrulanSB", "Tested at RD 90",
            {"url": ISSUE_URL, "author": "submitter"}, now,
        )
        self.assertEqual(approve.validate_approved_record_shape(record, "cleric-angel-wall"), [])
        self.assertEqual(record["slug"], "cleric-angel-wall")
        self.assertEqual(record["name"], "Cleric Angel Wall")
        self.assertEqual(record["credit"], "Test Player")
        self.assertEqual(record["author"], "Test Player")
        self.assertEqual(record["description"], SUMMARY)
        self.assertEqual(record["setup"], STRATEGY)
        self.assertNotIn("license", record)
        self.assertNotIn("licenseAccepted", record)
        self.assertNotIn("declarationAccepted", record)
        self.assertEqual(record["reviewer"], "IrulanSB")
        self.assertEqual(record["reviewerNote"], "Tested at RD 90")
        self.assertEqual(record["reviewedAt"], "2026-12-21T01:02:03Z")
        self.assertEqual(record["approvedAt"], "2026-12-21T01:02:03Z")
        self.assertEqual(record["publishedRevision"], 1)
        self.assertEqual(record["submissionId"], packet["submissionId"])
        self.assertIn(ISSUE_URL, record["provenanceNote"])
        self.assertIn("@submitter", record["provenanceNote"])
        self.assertEqual(record["sourceUrl"], "https://example.com/posts/123")
        self.assertEqual(record["plannerUrl"], "https://berated-bert.github.io/siralim-planner/#abc")
        self.assertEqual(record["build"]["id"], "shared-cleric-angel-wall")
        self.assertEqual(record["build"]["name"], f"{self.spec_name} — Cleric Angel Wall")
        self.assertEqual(record["build"]["specializationId"], self.spec_id)
        self.assertEqual(len(record["build"]["party"]), 6)
        self.assertEqual(record["build"]["party"][0]["id"], "ssl-cleric-angel-wall-1")
        self.assertNotIn("originCommunityId", json.dumps(record))
        self.assertNotIn("email", record)
        # Optional fields are omitted rather than emitted as null/empty.
        no_opts = approve.build_approved_record(packet, self.atlas, "cleric-angel-wall", "IrulanSB", None, None, now)
        self.assertNotIn("reviewerNote", no_opts)
        self.assertEqual(no_opts["provenanceNote"], "Submitted via GitHub issue review (packet import).")

        if builder is not None:
            ctx = builder.Context(
                meta=builder.load("meta"), specs=builder.load("specs"), perks=builder.load("perks"),
                relics=builder.load("relics"), cards=builder.load("cards"),
                reference=builder.load("reference"), rules=builder.load("rules"),
            )
            errs: list[str] = []
            out = builder.normalize_record(record, "cleric-angel-wall", ctx, errs)
            self.assertEqual(errs, [])
            self.assertIsNotNone(out)
            self.assertEqual(out["id"], "shared:cleric-angel-wall")
            self.assertEqual(out["buildName"], f"{self.spec_name} — Cleric Angel Wall")
            self.assertEqual(out["description"], SUMMARY)
            self.assertEqual(out["setup"], STRATEGY)
            self.assertEqual(out["extras"]["creatureCount"], 6)
            self.assertNotIn("license", out)
            self.assertNotIn("License:", out["build"]["notes"])

    def test_v2_partial_commentary_record_mapping_and_builder_compat(self) -> None:
        packet = self.make_packet_v2(2)
        packet["content"].update({
            "strategy": STRATEGY + "\nSecond line.",
            "turnOrder": "Turn 1: buff -> shield.",
            "macros": "Shield macro.",
            "statPriorities": "Health then Defense.",
            "matchups": "Good vs slow bosses.",
            "weakness": "Weak to dispel.",
            "whenToUse": "Story realms.",
            "gate": "Tier 50 artifact.",
            "mandatory": "Cleric anchor.",
            "anointNotes": "Sustain first.",
            "relicNotes": "Optional on slot 1.",
            "changelog": "v1.",
            "contentWarnings": ["Bright effects.", "Flashing."],
        })
        errors, _ = self.validate(packet)
        self.assertEqual(errors, [])
        now = datetime(2026, 12, 21, 1, 2, 3, tzinfo=timezone.utc)
        record = approve.build_approved_record(packet, self.atlas, "partial-commentary", "IrulanSB", None, None, now)
        self.assertEqual(approve.validate_approved_record_shape(record, "partial-commentary"), [])
        self.assertEqual(record["setup"], STRATEGY + "\nSecond line.")
        for key in (
            "turnOrder", "macros", "statPriorities", "matchups", "weakness", "whenToUse",
            "gate", "mandatory", "anointNotes", "relicNotes", "changelog",
        ):
            self.assertIn(key, record)
        self.assertEqual(record["contentWarnings"], ["Bright effects.", "Flashing."])
        self.assertEqual(len(record["build"]["party"]), 6)
        self.assertIsNotNone(record["build"]["party"][0]["creatureId"])
        self.assertIsNone(record["build"]["party"][2]["creatureId"])
        self.assertEqual(record["build"]["party"][2]["notes"], "")
        # Optional commentary keys are omitted when absent.
        plain = approve.build_approved_record(self.make_packet_v2(5), self.atlas, "plain-partial", "IrulanSB", None, None, now)
        for key in (
            "turnOrder", "macros", "statPriorities", "matchups", "weakness", "whenToUse",
            "gate", "mandatory", "anointNotes", "relicNotes", "changelog", "contentWarnings",
        ):
            self.assertNotIn(key, plain)
        if builder is not None:
            ctx = builder.Context(
                meta=builder.load("meta"), specs=builder.load("specs"), perks=builder.load("perks"),
                relics=builder.load("relics"), cards=builder.load("cards"),
                reference=builder.load("reference"), rules=builder.load("rules"),
            )
            errs: list[str] = []
            out = builder.normalize_record(record, "partial-commentary", ctx, errs)
            self.assertEqual(errs, [])
            self.assertIsNotNone(out)
            self.assertEqual(out["setup"], STRATEGY + "\nSecond line.")
            self.assertEqual(out["turnOrder"], "Turn 1: buff -> shield.")
            self.assertEqual(out["changelog"], "v1.")
            self.assertEqual(out["contentWarnings"], ["Bright effects.", "Flashing."])
            self.assertEqual(out["extras"]["creatureCount"], 2)
            self.assertEqual(len(out["build"]["party"]), 6)
            self.assertIsNone(out["build"]["party"][2]["creatureId"])

    def test_build_core_hash_preserves_slot_and_nether_notes_but_strips_local_fields(self) -> None:
        build = self.make_packet()["content"]["build"]
        base_hash = approve.build_core_hash(build)
        self.assertIsNotNone(base_hash)

        slot_note = copy.deepcopy(build)
        slot_note["party"][0]["notes"] = "Different slot note"
        self.assertNotEqual(approve.build_core_hash(slot_note), base_hash)

        nether_note = copy.deepcopy(build)
        nether_note["party"][0]["nether"]["note"] = "Different nether note"
        self.assertNotEqual(approve.build_core_hash(nether_note), base_hash)

        both = copy.deepcopy(build)
        both["party"][0]["notes"] = "Both notes"
        both["party"][0]["nether"]["note"] = "Both nether notes"
        other = copy.deepcopy(both)
        other["party"][0]["notes"] = "Changed again"
        self.assertNotEqual(approve.build_core_hash(both), approve.build_core_hash(other))

        # Root/local fields and generated nested ids do not affect the content hash.
        local = copy.deepcopy(build)
        local["id"] = "build_other"
        local["name"] = "Other local name"
        local["createdAt"] = "2020-01-01T00:00:00.000Z"
        local["updatedAt"] = "2020-01-02T00:00:00.000Z"
        local["dataVersion"] = "other-snapshot"
        local["notes"] = "Local root notes are dropped by the builder"
        local["party"][0]["id"] = "slot_other"
        local["relics"] = [{"id": "relic_local_1", "relicId": None, "bearer": None, "rank": 1}]
        with_relic = copy.deepcopy(build)
        with_relic["relics"] = [{"id": "relic_generated_9", "relicId": None, "bearer": None, "rank": 1}]
        self.assertEqual(approve.build_core_hash(local), approve.build_core_hash(with_relic))

    def test_next_published_revision(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            approved_dir = Path(tmp)
            self.assertEqual(approve.next_published_revision(approved_dir, "first-build"), 1)
            target = approved_dir / "first-build.json"
            target.write_text(json.dumps({"publishedRevision": 1}), encoding="utf-8")
            self.assertEqual(approve.next_published_revision(approved_dir, "first-build"), 2)
            target.write_text(json.dumps({"publishedRevision": 7}), encoding="utf-8")
            self.assertEqual(approve.next_published_revision(approved_dir, "first-build"), 8)
            target.write_text(json.dumps({"publishedRevision": "3"}), encoding="utf-8")
            self.assertEqual(approve.next_published_revision(approved_dir, "first-build"), 1)
            target.write_text("{broken", encoding="utf-8")
            self.assertEqual(approve.next_published_revision(approved_dir, "first-build"), 1)

    def test_optional_v2_fields_issue_number_and_revisions(self) -> None:
        packet = self.make_packet()
        now = datetime(2026, 12, 21, 1, 2, 3, tzinfo=timezone.utc)
        evidence = {
            "kind": "simulated",
            "generatedAt": "2026-12-21T01:02:03Z",
            "dataVersion": self.atlas.meta["snapshot"],
            "coverage": {
                "exact": 6, "approx": 2, "unmodeled": 0,
                "exactPct": 75, "approxPct": 25, "modeledPct": 100, "unmodeledPct": 0,
            },
            "dummy": {"expectedDamage": 1480, "ttkTurns": None, "speed": 633.9, "consistencyPct": 100},
            "enemy": {"survivabilityPct": 0.5, "control": 0.7, "reliabilityPct": 0, "ttkTurns": None, "enemyHpRemainingPct": 71.2},
            "score": 33,
            "assumptionsCount": 48,
        }
        reactions = {
            "up": 2, "down": 1, "heart": 1, "laugh": 0, "hooray": 0, "confused": 0, "rocket": 0, "eyes": 0,
            "total": 4, "net": 1, "capturedAt": "2026-12-21T01:02:03Z",
        }
        record = approve.build_approved_record(
            packet, self.atlas, "v2-build", "IrulanSB", None,
            {"url": ISSUE_URL, "author": "submitter", "number": 42}, now,
            published_revision=2, issue_number=42, evidence=evidence, reactions=reactions,
            supersedes="previous-build",
            revision_history=[{"revision": 1, "submissionId": "sub_prev000001", "approvedAt": "2026-12-01T00:00:00Z"}],
        )
        self.assertEqual(approve.validate_approved_record_shape(record, "v2-build"), [])
        self.assertEqual(record["issueNumber"], 42)
        self.assertEqual(record["evidence"], evidence)
        self.assertEqual(record["reactions"], reactions)
        self.assertEqual(record["supersedes"], "previous-build")
        self.assertEqual(record["revisionHistory"][0]["revision"], 1)

        # issueNumber is derived from a GitHub issue sourceUrl when no issue metadata is passed.
        packet2 = self.make_packet()
        packet2["content"]["sourceUrl"] = "https://github.com/IrulanSB/siralim-atlas/issues/77"
        record2 = approve.build_approved_record(packet2, self.atlas, "src-issue", "IrulanSB", None, None, now)
        self.assertEqual(record2["issueNumber"], 77)
        self.assertIn("packet import", record2["provenanceNote"])
        self.assertNotIn("reactions", record2)

        # Packet imports without a GitHub issue URL omit issueNumber.
        packet3 = self.make_packet()
        record3 = approve.build_approved_record(packet3, self.atlas, "no-issue", "IrulanSB", None, None, now)
        self.assertNotIn("issueNumber", record3)

        # Invalid optional shapes are reported by validate_approved_record_shape.
        bad = copy.deepcopy(record)
        bad["issueNumber"] = 0
        bad["evidence"]["kind"] = "modeled"
        bad["reactions"]["net"] = 99
        bad["revisionHistory"] = [{"revision": 5}]
        errors = approve.validate_approved_record_shape(bad, "v2-build")
        joined = "\n".join(errors).lower()
        for needle in ("issuenumber", "evidence", "reactions", "revisionhistory"):
            self.assertIn(needle, joined)

    def test_extract_supersedes_from_body(self) -> None:
        body = (
            "### Submission packet (JSON)\n\n```json\n{}\n```\n\n"
            "### Supersedes (optional)\n\ncleric-angel-wall\n\n"
            "### Additional context for the reviewer (optional)\n\n- [X] ok\n"
        )
        self.assertEqual(approve.extract_supersedes_from_body(body), "cleric-angel-wall")
        body_id = "### Supersedes (optional)\n\nsub_prev000001\n"
        self.assertEqual(approve.extract_supersedes_from_body(body_id), "sub_prev000001")
        self.assertIsNone(approve.extract_supersedes_from_body("### Supersedes (optional)\n\n_No response_\n"))
        self.assertIsNone(approve.extract_supersedes_from_body(""))

    def test_revision_history_with_keeps_prior_revisions(self) -> None:
        existing = {
            "publishedRevision": 1, "submissionId": "sub_prev000001",
            "approvedAt": "2026-12-01T00:00:00Z", "name": "Old Title",
        }
        hist = approve.revision_history_with(existing, 2)
        self.assertEqual(len(hist), 1)
        self.assertEqual(hist[0]["revision"], 1)
        self.assertEqual(hist[0]["submissionId"], "sub_prev000001")
        self.assertEqual(hist[0]["title"], "Old Title")

        existing2 = {
            "publishedRevision": 2, "submissionId": "sub_prev000002",
            "approvedAt": "2026-12-10T00:00:00Z", "name": "Old Title", "supersedes": "original-build",
            "revisionHistory": hist,
        }
        hist2 = approve.revision_history_with(existing2, 3)
        self.assertEqual([e["revision"] for e in hist2], [1, 2])
        self.assertEqual(hist2[1]["submissionId"], "sub_prev000002")
        self.assertEqual(hist2[1]["supersedes"], "original-build")
        self.assertEqual(approve.revision_history_with(None, 1), [])

    def test_validate_reviewer_and_note(self) -> None:
        self.assertIsNone(approve.validate_reviewer("IrulanSB"))
        self.assertIsNotNone(approve.validate_reviewer(""))
        self.assertIsNotNone(approve.validate_reviewer("x" * 61))
        self.assertIsNotNone(approve.validate_reviewer("IrulanSB <b>x</b>"))
        self.assertIsNotNone(approve.validate_reviewer("owner@example.com"))
        self.assertIsNone(approve.validate_reviewer_note(None))
        self.assertIsNone(approve.validate_reviewer_note("  "))
        self.assertIsNotNone(approve.validate_reviewer_note("x" * 1001))
        self.assertIsNotNone(approve.validate_reviewer_note("email me at a@b.com"))


class TestCli(ApprovalTestBase):
    def run_cli(self, argv: list[str]) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = approve.main(argv)
        return code, out.getvalue(), err.getvalue()

    def test_approve_write_dry_run_duplicate_and_force(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            approved_dir = tmpdir / "approved"
            packet_path = tmpdir / "packet.json"
            packet_path.write_text(json.dumps(self.make_packet(), indent=2), encoding="utf-8")
            base = ["--packet", str(packet_path), "--data-dir", str(approve.DATA_DIR), "--approved-dir", str(approved_dir)]

            # Dry run writes nothing.
            code, out, err = self.run_cli(base + ["--dry-run", "--slug", "cleric-angel-wall"])
            self.assertEqual(code, 0, err)
            self.assertIn("Dry run: no files written.", out)
            self.assertFalse(approved_dir.exists())

            # Normal run writes the approved input file.
            code, out, err = self.run_cli(base + ["--slug", "cleric-angel-wall", "--note", "Tested in story"])
            self.assertEqual(code, 0, err)
            target = approved_dir / "cleric-angel-wall.json"
            self.assertTrue(target.exists())
            self.assertIn("npm run data", out)
            self.assertIn("npm test", out)
            saved = json.loads(target.read_text(encoding="utf-8"))
            self.assertEqual(saved["reviewer"], "IrulanSB")
            self.assertEqual(saved["reviewerNote"], "Tested in story")
            self.assertEqual(saved["slug"], "cleric-angel-wall")
            self.assertEqual(saved["publishedRevision"], 1)

            # Re-running without --force fails as a duplicate and leaves the file unchanged.
            target.write_text(json.dumps(saved, indent=2) + "\n", encoding="utf-8")
            code, out, err = self.run_cli(base + ["--slug", "cleric-angel-wall"])
            self.assertEqual(code, 1)
            self.assertIn("already exists", err.lower())

            # Duplicate submission under another slug is also rejected (submissionId/title/build duplicates).
            code, out, err = self.run_cli(base + ["--slug", "another-slug"])
            self.assertEqual(code, 1)
            self.assertIn("duplicate", err.lower())

            # --force rewrites the same approved file.
            code, out, err = self.run_cli(base + ["--slug", "cleric-angel-wall", "--force", "--note", "Re-reviewed"])
            self.assertEqual(code, 0, err)
            self.assertIn("Overwrote", out)
            saved2 = json.loads(target.read_text(encoding="utf-8"))
            self.assertEqual(saved2["reviewerNote"], "Re-reviewed")
            self.assertEqual(saved2["publishedRevision"], 2)

    def test_approve_v2_partial_packet_with_commentary(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            approved_dir = tmpdir / "approved"
            packet_path = tmpdir / "packet.json"
            packet = self.make_packet_v2(2)
            packet["content"].update({
                "turnOrder": "Turn 1: buff -> shield.",
                "macros": "Shield macro.",
                "changelog": "v1.",
                "contentWarnings": ["Bright effects."],
            })
            packet_path.write_text(json.dumps(packet, indent=2), encoding="utf-8")
            code, out, err = self.run_cli([
                "--packet", str(packet_path), "--slug", "partial-two",
                "--data-dir", str(approve.DATA_DIR), "--approved-dir", str(approved_dir),
            ])
            self.assertEqual(code, 0, err)
            saved = json.loads((approved_dir / "partial-two.json").read_text(encoding="utf-8"))
            self.assertEqual(saved["turnOrder"], "Turn 1: buff -> shield.")
            self.assertEqual(saved["changelog"], "v1.")
            self.assertEqual(saved["contentWarnings"], ["Bright effects."])
            self.assertEqual(len(saved["build"]["party"]), 6)
            self.assertIsNone(saved["build"]["party"][2]["creatureId"])
            self.assertEqual(saved["build"]["party"][2]["notes"], "")
            self.assertIsNone(saved["build"]["party"][5]["creatureId"])

    def test_force_reapproval_increments_published_revision_and_dry_run_is_read_only(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            approved_dir = tmpdir / "approved"
            packet_path = tmpdir / "packet.json"
            packet_path.write_text(json.dumps(self.make_packet()), encoding="utf-8")
            base = ["--packet", str(packet_path), "--slug", "rev-build", "--data-dir", str(approve.DATA_DIR), "--approved-dir", str(approved_dir)]

            code, out, err = self.run_cli(base)
            self.assertEqual(code, 0, err)
            target = approved_dir / "rev-build.json"
            self.assertEqual(json.loads(target.read_text(encoding="utf-8"))["publishedRevision"], 1)

            # Force re-approval bumps 1 -> 2.
            code, out, err = self.run_cli(base + ["--force", "--note", "Second review"])
            self.assertEqual(code, 0, err)
            self.assertEqual(json.loads(target.read_text(encoding="utf-8"))["publishedRevision"], 2)

            # Dry-run with --force shows the planned next revision but leaves the file untouched.
            code, out, err = self.run_cli(base + ["--force", "--dry-run", "--note", "Dry run"])
            self.assertEqual(code, 0, err)
            self.assertIn('"publishedRevision": 3', out)
            saved = json.loads(target.read_text(encoding="utf-8"))
            self.assertEqual(saved["publishedRevision"], 2)
            self.assertEqual(saved["reviewerNote"], "Second review")

            # Revision continues from the existing approved file value.
            saved["publishedRevision"] = 7
            target.write_text(json.dumps(saved), encoding="utf-8")
            code, out, err = self.run_cli(base + ["--force"])
            self.assertEqual(code, 0, err)
            self.assertEqual(json.loads(target.read_text(encoding="utf-8"))["publishedRevision"], 8)

    def test_auto_slug_and_body_file_input(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            approved_dir = tmpdir / "approved"
            body_path = tmpdir / "issue.md"
            packet = self.make_packet()
            body = (
                "### Submission packet (JSON)\n\n"
                + json.dumps(packet, indent=2)
                + "\n\n### Additional context for the reviewer (optional)\n\n- [X] ok\n"
            )
            body_path.write_text(body, encoding="utf-8")
            code, out, err = self.run_cli([
                "--body-file", str(body_path), "--data-dir", str(approve.DATA_DIR), "--approved-dir", str(approved_dir),
            ])
            self.assertEqual(code, 0, err)
            expected_slug = approve.generate_slug("Cleric Angel Wall", self.spec_name)
            self.assertTrue((approved_dir / f"{expected_slug}.json").exists())
            saved = json.loads((approved_dir / f"{expected_slug}.json").read_text(encoding="utf-8"))
            self.assertEqual(saved["slug"], expected_slug)
            self.assertIn("packet import", saved["provenanceNote"])

    def test_rejects_invalid_packet_and_bad_slug(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            approved_dir = tmpdir / "approved"
            packet_path = tmpdir / "packet.json"
            bad = self.make_packet()
            bad["content"]["title"] = "x"
            packet_path.write_text(json.dumps(bad), encoding="utf-8")
            code, out, err = self.run_cli(["--packet", str(packet_path), "--data-dir", str(approve.DATA_DIR), "--approved-dir", str(approved_dir)])
            self.assertEqual(code, 1)
            self.assertIn("ERROR:", err)
            self.assertFalse(approved_dir.exists())

            good_path = tmpdir / "good.json"
            good_path.write_text(json.dumps(self.make_packet()), encoding="utf-8")
            code, out, err = self.run_cli([
                "--packet", str(good_path), "--slug", "Bad Slug!", "--data-dir", str(approve.DATA_DIR), "--approved-dir", str(approved_dir),
            ])
            self.assertEqual(code, 1)
            self.assertIn("slug", err.lower())
            self.assertFalse(approved_dir.exists())

            code, out, err = self.run_cli([
                "--packet", str(good_path), "--reviewer", "owner@example.com", "--data-dir", str(approve.DATA_DIR), "--approved-dir", str(approved_dir),
            ])
            self.assertEqual(code, 1)
            self.assertIn("reviewer", err.lower())

    def test_issue_fetch_uses_gh_and_records_public_provenance(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            approved_dir = tmpdir / "approved"
            body = "### Submission packet (JSON)\n\n" + json.dumps(self.make_packet(), indent=2) + "\n\n### Additional context for the reviewer (optional)\n\n- [X] ok\n"
            gh_payload = {
                "title": "[Build submission] Cleric Angel Wall",
                "body": body,
                "author": {"login": "submitter"},
                "url": ISSUE_URL,
                "state": "OPEN",
                "labels": [],
            }
            proc = subprocess.CompletedProcess(
                args=["gh"], returncode=0, stdout=json.dumps(gh_payload), stderr="",
            )
            with mock.patch.object(approve.subprocess, "run", return_value=proc) as run_mock:
                code, out, err = self.run_cli([
                    "--issue", "42", "--repo", "IrulanSB/siralim-atlas",
                    "--data-dir", str(approve.DATA_DIR), "--approved-dir", str(approved_dir),
                ])
            self.assertEqual(code, 0, err)
            called = run_mock.call_args[0][0]
            self.assertEqual(called[:3], ["gh", "issue", "view"])
            self.assertIn("42", called)
            self.assertIn("IrulanSB/siralim-atlas", called)
            self.assertIn("title,body,author,url,state,labels", called)
            saved = json.loads((approved_dir / f"{approve.generate_slug('Cleric Angel Wall', self.spec_name)}.json").read_text(encoding="utf-8"))
            self.assertIn(ISSUE_URL, saved["provenanceNote"])
            self.assertIn("@submitter", saved["provenanceNote"])
            self.assertEqual(saved["submissionId"], "sub_test000001ab")
            self.assertNotIn("submitter", json.dumps(saved["build"]))

    def test_force_reapproval_records_revision_history_and_ignores_superseded_duplicates(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            approved_dir = tmpdir / "approved"
            packet_path = tmpdir / "packet.json"
            packet_path.write_text(json.dumps(self.make_packet()), encoding="utf-8")
            base = [
                "--packet", str(packet_path), "--slug", "rev-history",
                "--data-dir", str(approve.DATA_DIR), "--approved-dir", str(approved_dir),
            ]
            code, out, err = self.run_cli(base)
            self.assertEqual(code, 0, err)
            target = approved_dir / "rev-history.json"
            code, out, err = self.run_cli(base + ["--force"])
            self.assertEqual(code, 0, err)
            saved = json.loads(target.read_text(encoding="utf-8"))
            self.assertEqual(saved["publishedRevision"], 2)
            self.assertEqual(len(saved["revisionHistory"]), 1)
            self.assertEqual(saved["revisionHistory"][0]["revision"], 1)
            self.assertEqual(saved["revisionHistory"][0]["submissionId"], "sub_test000001ab")

            code, out, err = self.run_cli(base + ["--force"])
            self.assertEqual(code, 0, err)
            saved = json.loads(target.read_text(encoding="utf-8"))
            self.assertEqual(saved["publishedRevision"], 3)
            self.assertEqual([e["revision"] for e in saved["revisionHistory"]], [1, 2])

            # Duplicate detection can skip a superseded slug (used by publish --supersedes new-slug).
            entries, _slugs = approve.load_existing_approvals(approved_dir, approve.DATA_DIR)
            packet = self.make_packet()
            new_record = approve.build_approved_record(packet, self.atlas, "new-rev-slug", "IrulanSB")
            errors = approve.check_duplicates(packet, new_record, entries, "new-rev-slug", False, approved_dir)
            self.assertTrue(any("duplicate" in e.lower() for e in errors))
            errors_ignored = approve.check_duplicates(
                packet, new_record, entries, "new-rev-slug", False, approved_dir, {"rev-history"}
            )
            self.assertEqual(errors_ignored, [])

    def test_rejects_duplicate_title_in_another_approved_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            approved_dir = tmpdir / "approved"
            approved_dir.mkdir()
            # Existing approved record with a different submissionId but same title/spec.
            record = approve.build_approved_record(self.make_packet(), self.atlas, "existing-build", "IrulanSB")
            (approved_dir / "existing-build.json").write_text(json.dumps(record), encoding="utf-8")

            packet = self.make_packet()
            packet["submissionId"] = "sub_other000001"
            packet["content"]["title"] = "Cleric Angel Wall"
            packet_path = tmpdir / "packet.json"
            packet_path.write_text(json.dumps(packet), encoding="utf-8")
            code, out, err = self.run_cli([
                "--packet", str(packet_path), "--slug", "new-slug", "--data-dir", str(approve.DATA_DIR), "--approved-dir", str(approved_dir),
            ])
            self.assertEqual(code, 1)
            self.assertIn("duplicate title", err.lower())

            # Different title but identical build payload is also rejected.
            packet["content"]["title"] = "Different Title"
            packet_path.write_text(json.dumps(packet), encoding="utf-8")
            code, out, err = self.run_cli([
                "--packet", str(packet_path), "--slug", "new-slug", "--data-dir", str(approve.DATA_DIR), "--approved-dir", str(approved_dir),
            ])
            self.assertEqual(code, 1)
            self.assertIn("duplicate build payload", err.lower())

    def test_builds_differing_only_in_slot_notes_are_not_duplicate_payloads(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmpdir = Path(tmp)
            approved_dir = tmpdir / "approved"
            approved_dir.mkdir()
            existing = approve.build_approved_record(self.make_packet(), self.atlas, "existing-build", "IrulanSB")
            (approved_dir / "existing-build.json").write_text(json.dumps(existing), encoding="utf-8")

            packet = self.make_packet()
            packet["submissionId"] = "sub_notes000001"
            packet["content"]["title"] = "Cleric Angel Wall — Slot Note Revision"
            packet["content"]["build"]["party"][0]["notes"] = "Revised slot note (only difference)."
            packet_path = tmpdir / "packet.json"
            packet_path.write_text(json.dumps(packet), encoding="utf-8")

            code, out, err = self.run_cli([
                "--packet", str(packet_path), "--slug", "slot-note-revision", "--data-dir", str(approve.DATA_DIR),
                "--approved-dir", str(approved_dir),
            ])
            self.assertEqual(code, 0, err)
            saved = json.loads((approved_dir / "slot-note-revision.json").read_text(encoding="utf-8"))
            self.assertEqual(saved["build"]["party"][0]["notes"], "Revised slot note (only difference).")
            self.assertEqual(saved["publishedRevision"], 1)

            # A second approval with the exact same slot notes is still a duplicate payload.
            packet["submissionId"] = "sub_notes000002"
            packet["content"]["title"] = "Cleric Angel Wall — Another Revision"
            packet_path.write_text(json.dumps(packet), encoding="utf-8")
            code, out, err = self.run_cli([
                "--packet", str(packet_path), "--slug", "another-revision", "--data-dir", str(approve.DATA_DIR),
                "--approved-dir", str(approved_dir),
            ])
            self.assertEqual(code, 1)
            self.assertIn("duplicate build payload", err.lower())


if __name__ == "__main__":
    unittest.main(verbosity=2)
