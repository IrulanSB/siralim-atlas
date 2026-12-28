"""Focused tests for additive build.acquisitionDone parity across pipeline helpers."""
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


class AcquisitionDoneSharedFieldTests(unittest.TestCase):
    def test_validate_accepts_canonical_ids_and_rejects_bad_shapes(self) -> None:
        valid = [
            "artifact-type:sword",
            "card:asura",
            "creature:asura-bonebreaker",
            "guild:chaos",
            "mod:attack",
            "nether:slot-1",
            "perk:gladiator-frenzy",
            "relic:vitreous",
            "spell:flame-lash",
            "trait:sword-dance",
            "gem-prop:increaseddamage",
        ]
        self.assertEqual(shared_fields.validate_acquisition_done(valid), [])
        self.assertEqual(shared_fields.validate_acquisition_done([]), [])
        for raw in (
            None,
            "ticks",
            {},
            4,
            [4],
            [None],
            [""],
            ["bad id"],
            ["UPPER:id"],
            ["spell:" + "x" * 130],
            ["spell:flame-lash", "spell:flame-lash"],
        ):
            errors = shared_fields.validate_acquisition_done(raw)
            self.assertTrue(len(errors) > 0, raw)
        too_many = [f"mod:m{i}" for i in range(shared_fields.ACQUISITION_DONE_MAX + 1)]
        self.assertTrue(any("too many" in e for e in shared_fields.validate_acquisition_done(too_many)))

    def test_clean_and_canonical_sort_dedupe_drop_invalid_and_cap(self) -> None:
        raw = [
            "spell:flame-lash",
            "creature:4080",
            "spell:flame-lash",
            "bad id",
            "UPPER:id",
            4,
            None,
            " trait:sword-dance ",
        ]
        self.assertEqual(
            shared_fields.clean_acquisition_done(raw),
            ["creature:4080", "spell:flame-lash", "trait:sword-dance"],
        )
        self.assertEqual(shared_fields.canonical_acquisition_done(raw), shared_fields.clean_acquisition_done(raw))
        self.assertEqual(shared_fields.clean_acquisition_done("nope"), [])
        capped = shared_fields.clean_acquisition_done(
            [f"mod:m{i}" for i in range(shared_fields.ACQUISITION_DONE_MAX + 20)]
        )
        self.assertEqual(len(capped), shared_fields.ACQUISITION_DONE_MAX)


class AcquisitionDonePipelineParityTests(unittest.TestCase):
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
        return {
            "id": "build_acq_done", "name": "Acquisition Done",
            "createdAt": "2026-12-28T00:00:00.000Z", "updatedAt": "2026-12-28T00:00:00.000Z",
            "dataVersion": self.atlas.meta["snapshot"], "notes": "Build strategy notes.",
            "specializationId": None,
            "party": [make_slot(cid, i) for i, cid in enumerate(self.creatures)],
            "perkRanks": {}, "anointments": [], "ascensionAllSpecs": False,
            "relics": [], "cardTargets": {}, "guildTargets": {},
        }

    def test_approve_accepts_valid_ticks_and_keeps_old_builds_valid(self) -> None:
        self.assertIn("acquisitionDone", approve.BUILD_ALLOWED)
        legacy = self.build()
        errors, _warnings = approve.validate_build(legacy, self.atlas)
        self.assertEqual(errors, [])
        legacy_record = approve.build_for_record(
            legacy, self.atlas, "acq-done", "Any spec — Acquisition Done", "2026-12-28T00:00:00Z"
        )
        self.assertNotIn("acquisitionDone", legacy_record)

        build = self.build()
        build["acquisitionDone"] = ["spell:flame-lash", "creature:asura-bonebreaker"]
        errors, _warnings = approve.validate_build(build, self.atlas)
        self.assertEqual(errors, [])
        record = approve.build_for_record(
            build, self.atlas, "acq-done", "Any spec — Acquisition Done", "2026-12-28T00:00:00Z"
        )
        self.assertEqual(
            record["acquisitionDone"],
            ["creature:asura-bonebreaker", "spell:flame-lash"],
        )
        # Ticks are part of the canonical build hash, so progress differences are revision content.
        other = self.build()
        other["acquisitionDone"] = ["spell:flame-lash"]
        self.assertNotEqual(
            approve.build_core_hash(record),
            approve.build_core_hash(approve.build_for_record(
                other, self.atlas, "acq-done", "Any spec — Acquisition Done", "2026-12-28T00:00:00Z"
            )),
        )

    def test_approve_rejects_invalid_ticks(self) -> None:
        for bad, needle in (
            ("nope", "acquisitionDone"),
            ([4], "acquisitionDone"),
            (["bad id"], "acquisitionDone"),
            (["UPPER:id"], "acquisitionDone"),
            (["spell:a", "spell:a"], "acquisitionDone"),
            (["spell:" + "x" * 130], "acquisitionDone"),
        ):
            build = self.build()
            build["acquisitionDone"] = bad
            errors, _warnings = approve.validate_build(build, self.atlas)
            self.assertTrue(any(needle in e for e in errors), (bad, errors))

    def test_builder_accepts_ticks_and_outputs_canonical_sorted_list(self) -> None:
        self.assertIn("acquisitionDone", builder.BUILD_ALLOWED)
        raw = {
            "id": "build_acq_done", "name": "Acquisition Done",
            "createdAt": "2026-12-28T00:00:00.000Z", "updatedAt": "2026-12-28T00:00:00.000Z",
            "dataVersion": self.ctx.meta["snapshot"], "notes": "Author notes are dropped by the builder.",
            "specializationId": None,
            "party": [make_slot(cid, i) for i, cid in enumerate(self.creatures)],
            "perkRanks": {}, "anointments": [], "ascensionAllSpecs": False,
            "relics": [], "cardTargets": {}, "guildTargets": {},
        }
        errors: list[str] = []
        res = builder.normalize_build(
            raw, "acq-done", "reviewer", "credit", "2026-12-28T00:00:00Z",
            "provenance", None, None, self.ctx, errors.append,
        )
        self.assertEqual(errors, [])
        self.assertIsNotNone(res)
        self.assertNotIn("acquisitionDone", res[2])

        raw["acquisitionDone"] = ["spell:flame-lash", "creature:4080"]
        errors = []
        res = builder.normalize_build(
            raw, "acq-done", "reviewer", "credit", "2026-12-28T00:00:00Z",
            "provenance", None, None, self.ctx, errors.append,
        )
        self.assertEqual(errors, [])
        self.assertEqual(res[2]["acquisitionDone"], ["creature:4080", "spell:flame-lash"])

        raw["acquisitionDone"] = ["bad id"]
        errors = []
        res = builder.normalize_build(
            raw, "acq-done", "reviewer", "credit", "2026-12-28T00:00:00Z",
            "provenance", None, None, self.ctx, errors.append,
        )
        self.assertIsNone(res)
        self.assertTrue(any("acquisitionDone" in e for e in errors), errors)

    def test_validate_data_accepts_optional_acquisition_done_field(self) -> None:
        source = (PIPELINE_DIR / "validate_data.py").read_text(encoding="utf-8")
        self.assertIn('SHARED_BUILD_OPTIONAL_FIELDS.add("acquisitionDone")', source)
        self.assertIn('validate_acquisition_done(build.get("acquisitionDone"))', source)
        self.assertEqual(shared_fields.validate_acquisition_done(["creature:4080"]), [])


if __name__ == "__main__":
    unittest.main()
