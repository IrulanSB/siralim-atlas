"""Focused parity tests for manual Spell Gem slots in submission/shared validators."""
from __future__ import annotations

import sys
import unittest
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import approve_submission as approve  # noqa: E402
import build_shared_library as shared  # noqa: E402

DATA = PIPELINE_DIR.parent / "public" / "data"


def make_slot(creature_id: str | None, i: int = 0) -> dict:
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


class ManualGemSlotParityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.atlas = approve.AtlasData(DATA)
        cls.creature_ids = [c["id"] for c in cls.atlas.creatures[:6]]

    def build(self) -> dict:
        return {
            "id": "build_manual", "name": "Manual slots", "createdAt": "2026-12-20T12:00:00.000Z",
            "updatedAt": "2026-12-20T12:00:00.000Z", "dataVersion": self.atlas.meta["snapshot"],
            "notes": "", "specializationId": None,
            "party": [make_slot(cid, i) for i, cid in enumerate(self.creature_ids)],
            "perkRanks": {}, "anointments": [], "ascensionAllSpecs": False,
            "relics": [], "cardTargets": {}, "guildTargets": {},
        }

    def test_approve_accepts_valid_manual_bonus_and_allows_extra_gem(self) -> None:
        build = self.build()
        slot = build["party"][0]
        slot["gemSlotBonus"] = 1
        slot["gems"].append({"spellId": None, "tier": 1, "propertyIds": [None, None, None]})
        errors, _warnings = approve.validate_build(build, self.atlas)
        self.assertEqual(errors, [])
        record = approve.build_for_record(
            build, self.atlas, "manual", "Any spec — Manual slots", "2026-12-20T12:00:00Z"
        )
        self.assertEqual(record["party"][0].get("gemSlotBonus"), 1)
        self.assertEqual(record["party"][1].get("gemSlotBonus", None), None)

    def test_approve_rejects_bad_bonus_and_non_pristine_empty_slot(self) -> None:
        build = self.build()
        build["party"][0]["gemSlotBonus"] = 9
        errors, _warnings = approve.validate_build(build, self.atlas)
        self.assertTrue(any("gemSlotBonus" in e for e in errors))
        self.assertEqual(approve.build_for_record(
            build, self.atlas, "manual", "Any spec — Manual slots", "2026-12-20T12:00:00Z"
        )["party"][0].get("gemSlotBonus", None), None)

        empty = self.build()
        empty["party"][5] = make_slot(None, 5)
        empty["party"][5]["gemSlotBonus"] = 2
        errors, _warnings = approve.validate_build(empty, self.atlas)
        self.assertTrue(any("pristine" in e for e in errors))
        self.assertFalse(approve.is_pristine_empty_slot({"creatureId": None, "gemSlotBonus": 2, "gems": []}))
        self.assertTrue(approve.is_pristine_empty_slot({"creatureId": None, "gemSlotBonus": 0, "gems": []}))

    def test_approve_allows_more_gems_only_with_manual_bonus_and_shared_allowlists_field(self) -> None:
        build = self.build()
        build["party"][0]["gems"].append({"spellId": None, "tier": 1, "propertyIds": [None, None, None]})
        errors, _warnings = approve.validate_build(build, self.atlas)
        self.assertTrue(any("4 entries, but only 3 slots" in e for e in errors))
        build["party"][0]["gemSlotBonus"] = 1
        errors, _warnings = approve.validate_build(build, self.atlas)
        self.assertEqual(errors, [])
        self.assertIn("gemSlotBonus", shared.SLOT_ALLOWED)
        self.assertFalse(shared.is_pristine_empty_slot({
            "creatureId": None, "fusionId": None, "artifactTraitId": None,
            "gemSlotBonus": 1, "notes": "", "gems": [],
        }))


if __name__ == "__main__":
    unittest.main()
