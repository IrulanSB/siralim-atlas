"""Focused tests for curated personality rules and slot-personality parity."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

import approve_submission as approve  # noqa: E402
import build_shared_library as builder  # noqa: E402

ROOT = PIPELINE_DIR.parent
DATA = ROOT / "public" / "data"
VALIDATOR = PIPELINE_DIR / "validate_data.py"

# Exact mapping derived from the installed game Codex strings
# (L_CODD_CREATURES_{HEALTH,ATTACK,INTELLIGENCE,DEFENSE,SPEED}_PERSONALITIES).
CODEX_MAPPING = {
    "Lazy": ("health", "attack"),
    "Apathetic": ("health", "defense"),
    "Relaxed": ("health", "speed"),
    "Indifferent": ("health", "intelligence"),
    "Reckless": ("attack", "health"),
    "Brave": ("attack", "defense"),
    "Brutal": ("attack", "intelligence"),
    "Daring": ("attack", "speed"),
    "Analytical": ("intelligence", "health"),
    "Careful": ("intelligence", "attack"),
    "Clever": ("intelligence", "defense"),
    "Shrewd": ("intelligence", "speed"),
    "Selfless": ("defense", "health"),
    "Protective": ("defense", "attack"),
    "Gentle": ("defense", "intelligence"),
    "Peaceful": ("defense", "speed"),
    "Nervous": ("speed", "health"),
    "Bashful": ("speed", "attack"),
    "Shy": ("speed", "intelligence"),
    "Timid": ("speed", "defense"),
}


def load(name: str):
    return json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))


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


class PersonalityDataTests(unittest.TestCase):
    def test_curated_rules_match_game_codex_mapping(self) -> None:
        rules = load("rules")
        curated = json.loads((ROOT / "data" / "curated" / "core.json").read_text(encoding="utf-8"))
        self.assertEqual(curated.get("personalities"), rules.get("personalities"))
        rows = rules.get("personalities")
        self.assertIsInstance(rows, list)
        self.assertEqual(len(rows), 20)
        ids = [r["id"] for r in rows]
        names = [r["name"] for r in rows]
        self.assertEqual(len(set(ids)), 20)
        self.assertEqual(len(set(names)), 20)
        self.assertEqual(set(names), set(CODEX_MAPPING))
        stats = {"health", "attack", "intelligence", "defense", "speed"}
        for row in rows:
            self.assertEqual(set(row), {"id", "name", "boostStat", "penaltyStat"})
            self.assertIn(row["boostStat"], stats)
            self.assertIn(row["penaltyStat"], stats)
            self.assertNotEqual(row["boostStat"], row["penaltyStat"])
            self.assertEqual((row["boostStat"], row["penaltyStat"]), CODEX_MAPPING[row["name"]])
        for stat in stats:
            self.assertEqual(sum(1 for r in rows if r["boostStat"] == stat), 4)
            self.assertEqual(sum(1 for r in rows if r["penaltyStat"] == stat), 4)

    def test_shared_personality_helper_matches_curated_ids(self) -> None:
        import shared_fields

        rules = load("rules")
        ids = shared_fields.personality_id_set(rules)
        self.assertEqual(len(ids), 20)
        self.assertIn("personality:lazy", ids)
        self.assertEqual(shared_fields.normalize_personality_id(" personality:lazy ", ids), "personality:lazy")
        self.assertIsNone(shared_fields.normalize_personality_id("personality:not-real", ids))
        self.assertIsNone(shared_fields.normalize_personality_id("", ids))
        self.assertIsNone(shared_fields.normalize_personality_id(3, ids))


class PersonalityValidatorTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.data_dir = Path(self._tmp.name) / "data"
        shutil.copytree(DATA, self.data_dir)

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def run_validator(self) -> subprocess.CompletedProcess[str]:
        env = dict(os.environ)
        env["SIRALIM_ATLAS_DATA_DIR"] = str(self.data_dir)
        return subprocess.run(
            [sys.executable, str(VALIDATOR)],
            capture_output=True, text=True, env=env, cwd=str(ROOT),
        )

    def edit_personalities(self, mutate) -> None:
        path = self.data_dir / "rules.json"
        rules = json.loads(path.read_text(encoding="utf-8"))
        mutate(rules["personalities"])
        path.write_text(json.dumps(rules, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

    def assert_rejected(self, needle: str) -> None:
        result = self.run_validator()
        self.assertNotEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn(needle, result.stdout + result.stderr)

    def test_curated_personalities_validate(self) -> None:
        result = self.run_validator()
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

    def test_wrong_count_duplicate_id_and_name_rejected(self) -> None:
        self.edit_personalities(lambda rows: rows.pop())
        self.assert_rejected("expected 20 entries")
        shutil.copy(DATA / "rules.json", self.data_dir / "rules.json")
        self.edit_personalities(lambda rows: rows[1].update({"id": rows[0]["id"]}))
        self.assert_rejected("duplicate id")
        shutil.copy(DATA / "rules.json", self.data_dir / "rules.json")
        self.edit_personalities(lambda rows: rows[1].update({"name": rows[0]["name"]}))
        self.assert_rejected("duplicate name")

    def test_invalid_stats_and_same_stat_rejected(self) -> None:
        self.edit_personalities(lambda rows: rows[0].update({"boostStat": "luck"}))
        self.assert_rejected("boostStat must be one of")
        shutil.copy(DATA / "rules.json", self.data_dir / "rules.json")
        self.edit_personalities(lambda rows: rows[0].update({"penaltyStat": "mana"}))
        self.assert_rejected("penaltyStat must be one of")
        shutil.copy(DATA / "rules.json", self.data_dir / "rules.json")
        self.edit_personalities(lambda rows: rows[0].update({"penaltyStat": rows[0]["boostStat"]}))
        self.assert_rejected("boostStat and penaltyStat must differ")


class PersonalitySlotParityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.atlas = approve.AtlasData(DATA)
        cls.creature_ids = [c["id"] for c in cls.atlas.creatures[:6]]
        meta = builder.load("meta")
        cls.ctx = builder.Context(
            meta=meta, specs=builder.load("specs"), perks=builder.load("perks"),
            relics=builder.load("relics"), cards=builder.load("cards"),
            reference=builder.load("reference"), rules=builder.load("rules"),
        )

    def build(self) -> dict:
        return {
            "id": "build_personality", "name": "Personality", "createdAt": "2026-12-20T12:00:00.000Z",
            "updatedAt": "2026-12-20T12:00:00.000Z", "dataVersion": self.atlas.meta["snapshot"],
            "notes": "", "specializationId": None,
            "party": [make_slot(cid, i) for i, cid in enumerate(self.creature_ids)],
            "perkRanks": {}, "anointments": [], "ascensionAllSpecs": False,
            "relics": [], "cardTargets": {}, "guildTargets": {},
        }

    def test_approve_accepts_absent_and_valid_personality(self) -> None:
        build = self.build()
        errors, _warnings = approve.validate_build(build, self.atlas)
        self.assertEqual(errors, [])
        record = approve.build_for_record(
            build, self.atlas, "persona", "Any spec — Personality", "2026-12-20T12:00:00Z"
        )
        self.assertNotIn("personality", record["party"][0])

        build["party"][0]["personality"] = "personality:lazy"
        errors, _warnings = approve.validate_build(build, self.atlas)
        self.assertEqual(errors, [])
        record = approve.build_for_record(
            build, self.atlas, "persona", "Any spec — Personality", "2026-12-20T12:00:00Z"
        )
        self.assertEqual(record["party"][0].get("personality"), "personality:lazy")
        self.assertNotIn("personality", record["party"][1])
        without = self.build()
        self.assertNotEqual(
            approve.build_core_hash(record),
            approve.build_core_hash(approve.build_for_record(
                without, self.atlas, "persona", "Any spec — Personality", "2026-12-20T12:00:00Z"
            )),
        )

    def test_approve_rejects_unknown_empty_or_non_string_personality(self) -> None:
        for bad in ("personality:not-real", "", 7):
            build = self.build()
            build["party"][0]["personality"] = bad
            errors, _warnings = approve.validate_build(build, self.atlas)
            self.assertTrue(any("personality" in e for e in errors), errors)
            record = approve.build_for_record(
                build, self.atlas, "persona", "Any spec — Personality", "2026-12-20T12:00:00Z"
            )
            self.assertNotIn("personality", record["party"][0])

    def test_empty_slot_with_personality_is_not_pristine(self) -> None:
        build = self.build()
        build["party"][5] = make_slot(None, 5)
        build["party"][5]["personality"] = "personality:lazy"
        errors, _warnings = approve.validate_build(build, self.atlas)
        self.assertTrue(any("pristine" in e for e in errors), errors)
        self.assertFalse(approve.is_pristine_empty_slot({"creatureId": None, "personality": "personality:lazy", "gems": []}))
        self.assertTrue(approve.is_pristine_empty_slot({"creatureId": None, "personality": None, "gems": []}))

    def test_shared_allowlist_and_normalize_slot_personality(self) -> None:
        self.assertIn("personality", builder.SLOT_ALLOWED)
        self.assertIn("personality", approve.SLOT_ALLOWED)
        self.assertFalse(builder.is_pristine_empty_slot({
            "creatureId": None, "fusionId": None, "artifactTraitId": None,
            "personality": "personality:lazy", "notes": "", "gems": [],
        }))

        raw = make_slot(self.creature_ids[0], 0)
        raw["personality"] = "personality:brave"
        errors: list[str] = []
        slot = builder.normalize_slot(raw, "persona", 0, "party[1]", self.ctx, errors.append)
        self.assertEqual(errors, [])
        self.assertEqual(slot.get("personality"), "personality:brave")

        raw_absent = make_slot(self.creature_ids[0], 0)
        errors = []
        slot_absent = builder.normalize_slot(raw_absent, "persona", 0, "party[1]", self.ctx, errors.append)
        self.assertEqual(errors, [])
        self.assertNotIn("personality", slot_absent)

        raw_bad = make_slot(self.creature_ids[0], 0)
        raw_bad["personality"] = "personality:not-real"
        errors = []
        slot_bad = builder.normalize_slot(raw_bad, "persona", 0, "party[1]", self.ctx, errors.append)
        self.assertIsNone(slot_bad)
        self.assertTrue(any("personality" in e for e in errors), errors)


if __name__ == "__main__":
    unittest.main()
