"""Focused tests for per-build macro plans (build.macros) across TS/Python parity surfaces."""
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
REFERENCE = ROOT / "data" / "curated" / "macroReference.json"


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


def sample_macros() -> list[dict]:
    return [
        {
            "id": "macro_triage",
            "name": "Healing Triage",
            "lines": [
                {"testGroupId": "any-ally", "conditionId": "health-lt", "conditionParam": "20",
                 "actionId": "cast-on", "actionParam": "spell:healing", "actionTargetParam": "that-creature"},
                {"testGroupId": "this-creature", "conditionId": "health-gt", "conditionParam": "20",
                 "actionId": "attack", "actionParam": "random-enemy"},
            ],
        },
        {
            "id": "macro_status",
            "name": "Status Watch",
            "lines": [
                {"testGroupId": "ally", "testGroupParam": "2", "conditionId": "is-class", "conditionParam": "Life",
                 "actionId": "defend"},
                {"testGroupId": "enemy", "testGroupParam": "1", "conditionId": "has-buff", "conditionParam": "buff:agile",
                 "actionId": "cast", "actionParam": "spell:healing"},
                {"testGroupId": "any-enemy", "conditionId": "has-trait", "conditionParam": "trait:some-trait",
                 "actionId": "skip-turn"},
                {"testGroupId": "this-creature", "conditionId": "is-dead", "actionId": "test-next-line"},
                {"testGroupId": "random-ally", "conditionId": "buffs-gt", "conditionParam": "2",
                 "actionId": "cast-random-ethereal"},
            ],
        },
    ]


class MacroReferenceParityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.ref = json.loads(REFERENCE.read_text(encoding="utf-8"))

    def test_shared_field_vocabularies_match_curated_reference(self) -> None:
        ref = self.ref
        self.assertEqual(ref["maxLines"], shared_fields.MACRO_MAX_LINES)
        self.assertEqual(shared_fields.MACRO_MAX_LINES, 20)
        self.assertEqual({g["id"]: g["param"] for g in ref["testGroups"]}, shared_fields.MACRO_TEST_GROUPS)
        self.assertEqual({c["id"]: c["param"] for c in ref["conditions"]}, shared_fields.MACRO_CONDITIONS)
        self.assertEqual(len(ref["conditions"]), 67)
        self.assertEqual(len(ref["testGroups"]), 10)
        self.assertEqual(len(ref["actions"]), 10)
        expected_actions = {
            a["id"]: {p["field"]: p["kind"] for p in a["params"]} for a in ref["actions"]
        }
        self.assertEqual(expected_actions, shared_fields.MACRO_ACTIONS)
        target_ids = {g["id"] for g in ref["testGroups"] if g["param"] is None}
        self.assertEqual(target_ids, shared_fields.MACRO_TARGET_GROUP_IDS)
        self.assertEqual(ref["labels"]["defaultName"]["text"], shared_fields.MACRO_DEFAULT_NAME_TEMPLATE)
        self.assertEqual(shared_fields.macro_default_name(3), "Macro 3")
        ranges = {
            kind: [defn["min"], defn["max"]]
            for kind, defn in ref["paramKinds"].items() if "min" in defn
        }
        self.assertEqual(
            {k: list(v) for k, v in shared_fields.MACRO_PARAM_RANGES.items()},
            ranges,
        )

    def test_reference_entries_still_match_captured_snapshot_strings(self) -> None:
        snapshot = self.ref["source"]["snapshot"]
        game = ROOT / "data" / "snapshots" / snapshot / "game"
        ui = json.loads((game / "ui.json").read_text(encoding="utf-8"))
        codex = json.loads((game / "codex.json").read_text(encoding="utf-8"))
        for group in self.ref["testGroups"]:
            self.assertEqual(group["template"], ui[group["sourceTag"]]["english"])
        for condition in self.ref["conditions"]:
            self.assertEqual(condition["template"], ui[condition["sourceTag"]]["english"])
        for action in self.ref["actions"]:
            self.assertEqual(action["template"], ui[action["sourceTag"]]["english"])
            self.assertEqual(action["optionLabel"]["text"], ui[action["optionLabel"]["sourceTag"]]["english"])
        for page in self.ref["guide"]:
            self.assertEqual(page["title"], codex[page["titleSourceTag"]]["english"])
            self.assertEqual(page["body"], codex[page["bodySourceTag"]]["english"])


class MacroSharedFieldTests(unittest.TestCase):
    def test_validate_accepts_valid_macros_and_incomplete_lines(self) -> None:
        macros = sample_macros()
        self.assertEqual(shared_fields.validate_macros(macros), [])
        self.assertEqual(shared_fields.validate_macros([]), [])
        # Empty macros and empty lines are valid planning state.
        self.assertEqual(shared_fields.validate_macros([{"id": "m1", "name": "Empty", "lines": []}]), [])
        self.assertEqual(shared_fields.validate_macros([
            {"id": "m1", "name": "Draft", "lines": [{"testGroupId": "this-creature", "conditionId": "health-gt", "actionId": "attack"}]},
        ]), [])

    def test_validate_rejects_bad_shapes_ids_params_and_public_text(self) -> None:
        base = {"id": "m1", "name": "Test", "lines": []}
        cases = [
            ("not a list", "list"),
            ([{**base, "extra": 1}], "unknown keys"),
            ([{"id": "bad id!", "name": "Test", "lines": []}], "id"),
            ([{"id": "m1", "name": "", "lines": []}], "name"),
            ([{"id": "m1", "name": "x" * 61, "lines": []}], "at most 60"),
            ([{"id": "m1", "name": "line\nbreak", "lines": []}], "single line"),
            ([{"id": "m1", "name": "<b>html</b>", "lines": []}], "HTML"),
            ([{"id": "m1", "name": "mail me at private@example.com", "lines": []}], "email"),
            ([{"id": "m1", "name": "bad\x07control", "lines": []}], "safe text"),
            ([{"id": "m1", "name": "Test"}], "lines"),
            ([{**base, "lines": [{"testGroupId": "nope", "conditionId": "is-dead", "actionId": "defend"}]}], "testGroupId"),
            ([{**base, "lines": [{"testGroupId": "this-creature", "conditionId": "nope", "actionId": "defend"}]}], "conditionId"),
            ([{**base, "lines": [{"testGroupId": "this-creature", "conditionId": "is-dead", "actionId": "nope"}]}], "actionId"),
            ([{**base, "lines": [{"testGroupId": "this-creature", "conditionId": "is-dead", "actionId": "defend", "x": 1}]}], "unknown keys"),
            ([{**base, "lines": [{"testGroupId": "this-creature", "conditionId": "health-gt", "conditionParam": "101", "actionId": "defend"}]}], "conditionParam"),
            ([{**base, "lines": [{"testGroupId": "this-creature", "conditionId": "health-gt", "conditionParam": 20, "actionId": "defend"}]}], "conditionParam"),
            ([{**base, "lines": [{"testGroupId": "this-creature", "conditionId": "is-dead", "conditionParam": "20", "actionId": "defend"}]}], "not supported"),
            ([{**base, "lines": [{"testGroupId": "ally", "testGroupParam": "7", "conditionId": "is-dead", "actionId": "defend"}]}], "testGroupParam"),
            ([{**base, "lines": [{"testGroupId": "this-creature", "testGroupParam": "1", "conditionId": "is-dead", "actionId": "defend"}]}], "not supported"),
            ([{**base, "lines": [{"testGroupId": "this-creature", "conditionId": "is-class", "conditionParam": "Bard", "actionId": "defend"}]}], "conditionParam"),
            ([{**base, "lines": [{"testGroupId": "this-creature", "conditionId": "is-dead", "actionId": "attack", "actionParam": "ally"}]}], "actionParam"),
            ([{**base, "lines": [{"testGroupId": "this-creature", "conditionId": "is-dead", "actionId": "attack", "actionTargetParam": "random-enemy"}]}], "not supported"),
            ([{**base, "lines": [{"testGroupId": "this-creature", "conditionId": "is-dead", "actionId": "defend", "actionParam": "x"}]}], "not supported"),
        ]
        for raw, needle in cases:
            errors = shared_fields.validate_macros(raw)
            self.assertTrue(errors, raw)
            self.assertTrue(any(needle.lower() in e.lower() for e in errors), (raw, errors, needle))
        self.assertTrue(any("too many macros" in e for e in shared_fields.validate_macros(
            [{"id": f"m{i}", "name": f"M{i}", "lines": []} for i in range(25)]
        )))
        line = {"testGroupId": "this-creature", "conditionId": "is-dead", "actionId": "defend"}
        self.assertTrue(any("too many lines" in e for e in shared_fields.validate_macros(
            [{"id": "m1", "name": "Long", "lines": [line] * 21}]
        )))

    def test_clean_macros_sanitizes_limits_and_drops_invalid_lines(self) -> None:
        self.assertEqual(shared_fields.clean_macros(None), [])
        self.assertEqual(shared_fields.clean_macros({"bad": 1}), [])
        raw = [
            None,
            {
                "id": "bad id!",
                "name": "  Trim   me\nnow  ",
                "lines": [
                    {"testGroupId": "this-creature", "conditionId": "health-gt", "conditionParam": 20,
                     "actionId": "attack", "actionParam": "random-enemy"},
                    {"testGroupId": "ally", "conditionId": "is-class", "conditionParam": "life",
                     "testGroupParam": "2", "actionId": "defend", "actionParam": "unused"},
                    {"testGroupId": "nope", "conditionId": "is-dead", "actionId": "defend"},
                    {"testGroupId": "this-creature", "conditionId": "health-gt", "conditionParam": "150",
                     "actionId": "cast-on", "actionParam": "spell:healing"},
                ],
            },
            {"id": "dup", "name": "First", "lines": [{"testGroupId": "this-creature", "conditionId": "is-dead", "actionId": "defend"}]},
            {"id": "dup", "name": "Second", "lines": [{"testGroupId": "this-creature", "conditionId": "is-dead", "actionId": "defend"}]},
        ]
        cleaned = shared_fields.clean_macros(raw)
        self.assertEqual(len(cleaned), 3)
        self.assertEqual(cleaned[0]["id"], "macro_1")
        self.assertEqual(cleaned[0]["name"], "Trim me now")
        self.assertEqual(cleaned[0]["lines"], [
            {"testGroupId": "this-creature", "conditionId": "health-gt", "conditionParam": "20",
             "actionId": "attack", "actionParam": "random-enemy"},
            {"testGroupId": "ally", "testGroupParam": "2", "conditionId": "is-class", "conditionParam": "Life",
             "actionId": "defend"},
            {"testGroupId": "this-creature", "conditionId": "health-gt", "actionId": "cast-on", "actionParam": "spell:healing"},
        ])
        self.assertEqual([m["id"] for m in cleaned[1:]], ["dup", "dup_2"])
        limited = shared_fields.clean_macros([
            {"id": "m", "name": "Many", "lines": [{"testGroupId": "this-creature", "conditionId": "is-dead", "actionId": "defend"}] * 25},
        ])
        self.assertEqual(len(limited[0]["lines"]), 20)
        self.assertEqual(len(shared_fields.clean_macros([{"id": f"m{i}", "name": f"M{i}", "lines": []} for i in range(30)])), 24)


class MacroPipelineParityTests(unittest.TestCase):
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
            "id": "build_macros", "name": "Macros", "createdAt": "2026-12-27T00:00:00.000Z",
            "updatedAt": "2026-12-27T00:00:00.000Z", "dataVersion": self.atlas.meta["snapshot"],
            "notes": "Build strategy notes.", "specializationId": None,
            "party": [make_slot(cid, i) for i, cid in enumerate(self.creatures)],
            "perkRanks": {}, "anointments": [], "ascensionAllSpecs": False,
            "relics": [], "cardTargets": {}, "guildTargets": {},
        }

    def test_approve_accepts_optional_macros_and_canonicalizes(self) -> None:
        self.assertIn("macros", approve.BUILD_ALLOWED)
        legacy = self.build()
        errors, _warnings = approve.validate_build(legacy, self.atlas)
        self.assertEqual(errors, [])
        legacy_record = approve.build_for_record(legacy, self.atlas, "macros", "Any spec — Macros", "2026-12-27T00:00:00Z")
        self.assertNotIn("macros", legacy_record)

        build = self.build()
        build["macros"] = sample_macros()
        errors, _warnings = approve.validate_build(build, self.atlas)
        self.assertEqual(errors, [])
        record = approve.build_for_record(build, self.atlas, "macros", "Any spec — Macros", "2026-12-27T00:00:00Z")
        self.assertEqual(record["macros"], sample_macros())
        self.assertNotEqual(
            approve.build_core_hash(record),
            approve.build_core_hash(legacy_record),
        )
        # Line order/content is part of the hash.
        reordered = self.build()
        reordered["macros"] = sample_macros()
        reordered["macros"][0]["lines"] = list(reversed(reordered["macros"][0]["lines"]))
        other_record = approve.build_for_record(reordered, self.atlas, "macros", "Any spec — Macros", "2026-12-27T00:00:00Z")
        self.assertNotEqual(approve.build_core_hash(record), approve.build_core_hash(other_record))

    def make_packet(self, build: dict) -> dict:
        return {
            "format": approve.FORMAT,
            "formatVersion": 1,
            "submissionId": "sub_macros0001ab",
            "submittedAt": "2026-12-27T12:00:00.000Z",
            "content": {
                "title": "Macro Packet",
                "credit": "Test Player",
                "stage": "story",
                "rd": 60,
                "tags": ["beginner-friendly"],
                "summary": "A sturdy Life party that keeps the team alive through story realms.",
                "strategy": "Open with the healing macro, keep defensive lines above offensive lines, and refresh buffs before boss waves.",
                "experimental": False,
                "build": build,
            },
            "clientChecks": {
                "preflight": {"errors": 0, "warnings": 0, "info": 0, "creatures": 6},
                "dataVersion": self.atlas.meta["snapshot"],
            },
        }

    def test_approve_rejects_invalid_macros_and_forbidden_text(self) -> None:
        bad_shapes = [
            ("not-a-list", "macros"),
            ([{"id": "m1", "name": "Test", "lines": [], "extra": 1}], "macros"),
            ([{"id": "m1", "name": "Test", "lines": [{"testGroupId": "nope", "conditionId": "is-dead", "actionId": "defend"}]}], "macros"),
            ([{"id": "m1", "name": "<script>x</script>", "lines": []}], "macros"),
            ([{"id": "m1", "name": "Ping private@example.com", "lines": []}], "macros"),
        ]
        for bad, needle in bad_shapes:
            build = self.build()
            build["macros"] = bad
            errors, _warnings = approve.validate_build(build, self.atlas)
            self.assertTrue(any(needle in e for e in errors), (bad, errors))

        # A valid macro plan passes packet validation.
        build = self.build()
        build["macros"] = sample_macros()
        errors, _warnings = approve.validate_packet(self.make_packet(build), self.atlas)
        self.assertEqual(errors, [])

        # Forbidden provider text in a macro name is rejected by packet validation.
        named = self.build()
        named["macros"] = [{"id": "m1", "name": "Uses Rover API", "lines": []}]
        errors, _warnings = approve.validate_packet(self.make_packet(named), self.atlas)
        self.assertTrue(any("forbidden provider" in e and "macros" in e for e in errors), errors)

    def test_builder_accepts_optional_macros_and_outputs_canonical_list(self) -> None:
        self.assertIn("macros", builder.BUILD_ALLOWED)
        raw = self.build()
        raw["notes"] = "Author notes are dropped by the builder."
        errors: list[str] = []
        res = builder.normalize_build(raw, "macros", "reviewer", "credit", "2026-12-27T00:00:00Z",
                                      "provenance", None, None, self.ctx, errors.append)
        self.assertEqual(errors, [])
        self.assertIsNotNone(res)
        self.assertNotIn("macros", res[2])

        raw["macros"] = sample_macros() + [{"id": "draft", "name": "  Draft   name ", "lines": [
            {"testGroupId": "this-creature", "conditionId": "health-gt", "conditionParam": "30",
             "actionId": "cast-on", "actionParam": "spell:healing", "actionTargetParam": "that-creature"},
            {"testGroupId": "any-ally", "conditionId": "is-class", "conditionParam": "Life", "actionId": "defend"},
        ]}]
        errors = []
        res = builder.normalize_build(raw, "macros", "reviewer", "credit", "2026-12-27T00:00:00Z",
                                      "provenance", None, None, self.ctx, errors.append)
        self.assertEqual(errors, [])
        self.assertEqual(res[2]["macros"], sample_macros() + [{"id": "draft", "name": "Draft name", "lines": [
            {"testGroupId": "this-creature", "conditionId": "health-gt", "conditionParam": "30",
             "actionId": "cast-on", "actionParam": "spell:healing", "actionTargetParam": "that-creature"},
            {"testGroupId": "any-ally", "conditionId": "is-class", "conditionParam": "Life", "actionId": "defend"},
        ]}])

        invalid_cases = [
            [{"id": "m1", "name": "Test", "lines": [{"testGroupId": "this-creature", "conditionId": "is-dead", "actionId": "defend", "actionParam": "x"}]}],
            [{"id": "m1", "name": "Test", "lines": [{"testGroupId": "nope", "conditionId": "is-dead", "actionId": "defend"}]}],
            [{"id": "m1", "name": "Test", "lines": [], "extra": 1}],
            [{"id": "m1", "name": "<b>html</b>", "lines": []}],
        ]
        for bad in invalid_cases:
            raw["macros"] = bad
            errors = []
            res = builder.normalize_build(raw, "macros", "reviewer", "credit", "2026-12-27T00:00:00Z",
                                          "provenance", None, None, self.ctx, errors.append)
            self.assertIsNone(res, bad)
            self.assertTrue(any("macros" in e for e in errors), (bad, errors))

    def test_validate_data_accepts_optional_macros_field(self) -> None:
        source = (PIPELINE_DIR / "validate_data.py").read_text(encoding="utf-8")
        self.assertIn('SHARED_BUILD_OPTIONAL_FIELDS.add("macros")', source)
        self.assertIn('validate_macros(build.get("macros"))', source)


if __name__ == "__main__":
    unittest.main()
