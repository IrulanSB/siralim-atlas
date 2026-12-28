"""Focused tests for additive build.itemNotes parity across pipeline helpers."""
from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent
ROOT = PIPELINE_DIR.parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import approve_submission as approve  # noqa: E402
import build_shared_library as builder  # noqa: E402
import shared_fields  # noqa: E402

DATA = ROOT / "public" / "data"


def load(name: str):
    return json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))


def make_slot(creature_id, i: int) -> dict:
    return {
        "id": f"slot_{i + 1}",
        "creatureId": creature_id,
        "fusionId": None,
        "artifact": {
            "typeId": None, "tier": 1, "extraUpgrade": False,
            "statSlots": [None, None, None], "trickSlots": [None, None], "spellSlotId": None,
        },
        "artifactTraitId": None,
        "nether": {
            "enabled": False, "rarity": 0, "traitIds": [None, None, None],
            "spellIds": [None, None, None], "extraGemSlots": 0, "note": "",
        },
        "gems": [{"spellId": None, "tier": 1, "propertyIds": [None, None, None]} for _ in range(3)],
        "notes": "",
    }


class ItemNotesSharedFieldTests(unittest.TestCase):
    def test_validate_accepts_canonical_keys_and_rejects_bad_shapes(self) -> None:
        valid = {
            "slot:1": "Slot note",
            "artifact:2": "Artifact note",
            "nether:6": "Nether note",
            "gems:3": "Gem note",
            "relic:relic:amalgam": "Relic note",
            "card:cardset:abomination": "Card note",
            "guild:death": "Guild note",
        }
        self.assertEqual(shared_fields.validate_item_notes(valid), [])
        for raw in (
            None,
            [],
            "notes",
            {"slot:0": "bad slot"},
            {"slot:7": "bad slot"},
            {"unknown:1": "bad kind"},
            {"slot:1": 5},
            {"slot:1": "x" * 501},
            {"artifact:1": "Contact me at player@example.com"},
            {"artifact:1": "<b>html</b>"},
            {"artifact:1": "bad\x07control"},
        ):
            errors = shared_fields.validate_item_notes(raw)
            self.assertTrue(len(errors) > 0, raw)
        too_many = {f"artifact:{i}": "x" for i in range(1, 7)}
        too_many.update({f"relic:r{i}": "x" for i in range(60)})
        self.assertTrue(any("too many" in e for e in shared_fields.validate_item_notes(too_many)))

    def test_clean_and_canonical_drop_redundant_slot_nether_duplicates(self) -> None:
        raw = {
            "slot:1": "Opening note",
            "nether:1": "Nether note",
            "artifact:1": "Artifact note",
            "gems:1": "  ",
            "bad key": "ignored",
        }
        self.assertEqual(
            shared_fields.clean_item_notes(raw),
            {"artifact:1": "Artifact note", "nether:1": "Nether note", "slot:1": "Opening note"},
        )
        build = {"party": [{"notes": "Opening note", "nether": {"note": "Nether note"}}]}
        self.assertEqual(
            shared_fields.canonical_item_notes(raw, build),
            {"artifact:1": "Artifact note"},
        )
        self.assertEqual(shared_fields.canonical_item_notes({}, build), {})


class ItemNotesPipelineParityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.atlas = approve.AtlasData(DATA)
        cls.creatures = [c["id"] for c in cls.atlas.creatures[:6]]
        meta = load("meta")
        cls.ctx = builder.Context(
            meta=meta, specs=load("specs"), perks=load("perks"), relics=load("relics"),
            cards=load("cards"), reference=load("reference"), rules=load("rules"),
        )

    def build(self) -> dict:
        build = {
            "id": "build_item_notes", "name": "Item Notes", "createdAt": "2026-12-27T00:00:00.000Z",
            "updatedAt": "2026-12-27T00:00:00.000Z", "dataVersion": self.atlas.meta["snapshot"],
            "notes": "Build strategy notes.", "specializationId": None,
            "party": [make_slot(cid, i) for i, cid in enumerate(self.creatures)],
            "perkRanks": {}, "anointments": [], "ascensionAllSpecs": False,
            "relics": [], "cardTargets": {}, "guildTargets": {},
        }
        build["party"][0]["notes"] = "Opening slot note."
        build["party"][1]["nether"]["note"] = "Nether blueprint note."
        return build

    def test_approve_accepts_valid_item_notes_and_keeps_old_builds_valid(self) -> None:
        self.assertIn("itemNotes", approve.BUILD_ALLOWED)
        legacy = self.build()
        errors, _warnings = approve.validate_build(legacy, self.atlas)
        self.assertEqual(errors, [])
        legacy_record = approve.build_for_record(legacy, self.atlas, "item-notes", "Any spec — Item Notes", "2026-12-27T00:00:00Z")
        self.assertNotIn("itemNotes", legacy_record)

        build = self.build()
        build["itemNotes"] = {
            "slot:1": "Opening slot note.",
            "nether:2": "Nether blueprint note.",
            "artifact:1": "Artifact note.",
            "gems:1": "Gems note.",
            "relic:relic:amalgam": "Relic note.",
            "card:cardset:abomination": "Card note.",
            "guild:death": "Guild note.",
        }
        errors, _warnings = approve.validate_build(build, self.atlas)
        self.assertEqual(errors, [])
        record = approve.build_for_record(build, self.atlas, "item-notes", "Any spec — Item Notes", "2026-12-27T00:00:00Z")
        self.assertEqual(record["itemNotes"], {
            "artifact:1": "Artifact note.",
            "card:cardset:abomination": "Card note.",
            "gems:1": "Gems note.",
            "guild:death": "Guild note.",
            "relic:relic:amalgam": "Relic note.",
        })
        # Mirrored legacy slot/nether duplicates do not change the core hash vs an old build.
        legacy_without_legacy_notes = self.build()
        legacy_without_legacy_notes["party"][0]["notes"] = "Opening slot note."
        legacy_without_legacy_notes["party"][1]["nether"]["note"] = "Nether blueprint note."
        only_redundant = self.build()
        only_redundant["itemNotes"] = {"slot:1": "Opening slot note.", "nether:2": "Nether blueprint note."}
        self.assertEqual(
            approve.build_core_hash(approve.build_for_record(only_redundant, self.atlas, "item-notes", "Any spec — Item Notes", "2026-12-27T00:00:00Z")),
            approve.build_core_hash(approve.build_for_record(legacy_without_legacy_notes, self.atlas, "item-notes", "Any spec — Item Notes", "2026-12-27T00:00:00Z")),
        )
        # Any real item note changes the hash.
        other = self.build()
        other["itemNotes"] = {"artifact:1": "Different artifact note."}
        self.assertNotEqual(
            approve.build_core_hash(record),
            approve.build_core_hash(approve.build_for_record(other, self.atlas, "item-notes", "Any spec — Item Notes", "2026-12-27T00:00:00Z")),
        )

    def test_approve_rejects_invalid_item_notes(self) -> None:
        for bad, needle in (
            ([], "itemNotes"),
            ({"slot:0": "x"}, "itemNotes"),
            ({"artifact:1": 3}, "itemNotes"),
            ({"artifact:1": "x" * 501}, "itemNotes"),
            ({"artifact:1": "mail me at private@example.com"}, "itemNotes"),
            ({"artifact:1": "<script>x</script>"}, "itemNotes"),
        ):
            build = self.build()
            build["itemNotes"] = bad
            errors, _warnings = approve.validate_build(build, self.atlas)
            self.assertTrue(any(needle in e for e in errors), (bad, errors))

    def test_builder_accepts_item_notes_and_outputs_canonical_map(self) -> None:
        self.assertIn("itemNotes", builder.BUILD_ALLOWED)
        raw = {
            "id": "build_item_notes", "name": "Item Notes", "createdAt": "2026-12-27T00:00:00.000Z",
            "updatedAt": "2026-12-27T00:00:00.000Z", "dataVersion": self.ctx.meta["snapshot"],
            "notes": "Author notes are dropped by the builder.", "specializationId": None,
            "party": [make_slot(cid, i) for i, cid in enumerate(self.creatures)],
            "perkRanks": {}, "anointments": [], "ascensionAllSpecs": False,
            "relics": [], "cardTargets": {}, "guildTargets": {},
        }
        raw["party"][0]["notes"] = "Opening slot note."
        # Absent itemNotes stays absent; old approved inputs remain valid.
        errors: list[str] = []
        res = builder.normalize_build(raw, "item-notes", "reviewer", "credit", "2026-12-27T00:00:00Z",
                                      "provenance", None, None, self.ctx, errors.append)
        self.assertEqual(errors, [])
        self.assertIsNotNone(res)
        self.assertNotIn("itemNotes", res[2])

        raw["itemNotes"] = {
            "slot:1": "Opening slot note.",
            "artifact:1": "Artifact note.",
            "gems:1": "Gems note.",
            "relic:relic:amalgam": "Relic note.",
            "card:cardset:abomination": "Card note.",
            "guild:death": "Guild note.",
        }
        errors = []
        res = builder.normalize_build(raw, "item-notes", "reviewer", "credit", "2026-12-27T00:00:00Z",
                                      "provenance", None, None, self.ctx, errors.append)
        self.assertEqual(errors, [])
        self.assertEqual(res[2]["itemNotes"], {
            "artifact:1": "Artifact note.",
            "card:cardset:abomination": "Card note.",
            "gems:1": "Gems note.",
            "guild:death": "Guild note.",
            "relic:relic:amalgam": "Relic note.",
        })

        raw["itemNotes"] = {"artifact:1": "Contact player@example.com"}
        errors = []
        res = builder.normalize_build(raw, "item-notes", "reviewer", "credit", "2026-12-27T00:00:00Z",
                                      "provenance", None, None, self.ctx, errors.append)
        self.assertIsNone(res)
        self.assertTrue(any("itemNotes" in e for e in errors), errors)

    def test_validate_data_accepts_optional_item_notes_fields(self) -> None:
        source = (PIPELINE_DIR / "validate_data.py").read_text(encoding="utf-8")
        self.assertIn('SHARED_BUILD_OPTIONAL_FIELDS = {"itemNotes"}', source)
        self.assertIn("validate_item_notes(build.get(\"itemNotes\"))", source)
        self.assertEqual(shared_fields.validate_item_notes({"artifact:1": "ok"}), [])


if __name__ == "__main__":
    unittest.main()
