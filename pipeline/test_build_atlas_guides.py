"""Tests for pipeline/build_atlas_guides.py + Atlas guides shard validation (stdlib unittest).

Run with:
    python pipeline/test_build_atlas_guides.py
    python -m unittest pipeline/test_build_atlas_guides.py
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

import build_atlas_guides as builder  # noqa: E402

SLUG = "fixture-guide"
OVERVIEW = (
    "This is a synthetic fixture overview used only by the Atlas guides compiler unit tests. "
    "It is long enough to satisfy the minimum overview limit without describing a real build."
)
EVIDENCE_SUMMARY = "Synthetic fixture evidence summary for compiler validation tests."


def set_path(record: dict, path: tuple, value) -> None:
    cur = record
    for key in path[:-1]:
        cur = cur[key]
    cur[path[-1]] = value


def empty_slot() -> dict:
    return {
        "id": "slot_x",
        "creatureId": None,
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


class AtlasGuideBase(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.ctx = builder.Context()
        cls.meta = cls.ctx.meta
        cls.spec_id = "spec:cleric"
        cls.spec_name = cls.ctx.specs_by_id[cls.spec_id]["name"]
        cls.creatures = sorted(cls.ctx.creature_ids)[:6]
        cls.perk_id = next(
            p["id"] for p in builder.load("perks")
            if p["specId"] == cls.spec_id and not p.get("ascension")
        )
        cls.ascension_perk_id = next(
            p["id"] for p in builder.load("perks")
            if p["specId"] == cls.spec_id and p.get("ascension")
        )
        cls.anoint_id = next(
            p["id"] for p in builder.load("perks") if p.get("anointmentEligible")
        )
        cls.ineligible_perk_id = next(
            p["id"] for p in builder.load("perks")
            if not p.get("anointmentEligible") and not p.get("ascension")
        )
        cls.relic_id = next(iter(cls.ctx.relics_by_id))
        cls.card_id = next(iter(cls.ctx.cards_by_id))
        cls.guild_id = sorted(cls.ctx.guild_ids)[0]
        cls.spell_id = next(iter(sorted(cls.ctx.spell_ids)))
        cls.gem_prop_ids = sorted(cls.ctx.gem_prop_ids)[:3]
        cls.gem_prop_id = cls.gem_prop_ids[0]
        cls.gem_prop_id_2 = cls.gem_prop_ids[1]
        cls.scenario_id = next(iter(sorted(cls.ctx.scenario_ids)))
        cls.art_type_id = sorted(cls.ctx.artifact_types)[0]
        cls.stat_mod_id = next(m["id"] for m in cls.ctx.art_mods_by_id.values() if m["category"] == "stat")
        cls.trick_mod_id = next(m["id"] for m in cls.ctx.art_mods_by_id.values() if m["category"] == "trick")

    def make_early_build(self) -> dict:
        party = [empty_slot(), empty_slot(), empty_slot(), empty_slot(), empty_slot(), empty_slot()]
        party[0]["creatureId"] = self.creatures[0]
        party[0]["notes"] = "Opening slot note preserved by the compiler."
        party[0]["artifact"] = {
            "typeId": self.art_type_id,
            "tier": 5,
            "extraUpgrade": False,
            "statSlots": [self.stat_mod_id, None, None],
            "trickSlots": [self.trick_mod_id, None],
            "spellSlotId": None,
        }
        party[0]["gems"] = [
            {"spellId": self.spell_id, "tier": 5, "propertyIds": [self.gem_prop_id, None, None]},
            {"spellId": None, "tier": 1, "propertyIds": [None, None, None]},
            {"spellId": None, "tier": 1, "propertyIds": [None, None, None]},
        ]
        party[1]["creatureId"] = self.creatures[1]
        return {
            "id": "wrong-id",
            "name": "Wrong source name",
            "notes": "Stage build note preserved by the compiler.",
            "specializationId": self.spec_id,
            "party": party,
            "perkRanks": {self.perk_id: 1},
            "perkOrder": [self.perk_id],
            "anointments": [],
            "ascensionAllSpecs": False,
            "relics": [],
            "cardTargets": {},
            "guildTargets": {},
            "originGuideId": "atlas:other-guide",
            "originSharedId": "shared:other-build",
            "isSample": True,
        }

    def make_endgame_build(self) -> dict:
        party = [empty_slot() for _ in range(6)]
        for i, cid in enumerate(self.creatures):
            party[i]["creatureId"] = cid
        return {
            "notes": "Endgame snapshot.",
            "specializationId": self.spec_id,
            "party": party,
            "perkRanks": {self.perk_id: 2},
            "perkOrder": [self.perk_id],
            "anointments": [],
            "ascensionAllSpecs": False,
            "relics": [],
            "cardTargets": {},
            "guildTargets": {},
        }

    def make_stage(self, stage_id: str, rd: int, build: dict | None = None) -> dict:
        return {
            "id": stage_id,
            "rdTarget": rd,
            "headline": f"Fixture {stage_id} headline",
            "summary": f"A sufficiently long fixture summary for the {stage_id} stage.",
            "goals": ["Reach the next planning milestone."],
            "changes": ["Swap in the fixture gear."],
            "tips": ["Fixture tip for testing."],
            "commentary": {"turnOrder": "Open with the fixture action."},
            "upgradePriority": ["Upgrade the fixture pieces first."],
            "build": build if build is not None else (self.make_early_build() if stage_id == "early" else self.make_endgame_build()),
        }

    def make_record(self) -> dict:
        commentary = {key: f"Fixture {key} commentary text." for key in builder.STAGE_COMMENTARY_FIELDS}
        return {
            "slug": SLUG,
            "name": "Fixture Atlas Guide",
            "specializationId": self.spec_id,
            "tags": ["beginner-friendly", "tanky"],
            "difficulty": "beginner",
            "summary": "A synthetic fixture guide used only by compiler unit tests.",
            "overview": OVERVIEW,
            "commentary": commentary,
            "stages": [
                self.make_stage("early", 10),
                self.make_stage("endgame", 420),
            ],
            "evidence": {
                "verification": "simulated",
                "dataVersion": self.meta["snapshot"],
                "summary": EVIDENCE_SUMMARY,
                "rd": 420,
                "scenarioIds": [self.scenario_id],
                "engineSupport": "moderate",
                "knownModelGaps": ["Fixture gap only."],
                "optimizer": {
                    "dummyDamage": 12345,
                    "enemySurvivabilityPct": 80,
                    "coveragePct": 70,
                    "objectives": ["Fixture objective."],
                    "notes": ["Fixture optimizer note."],
                },
                "sim": {
                    "horizonTurns": 5,
                    "clearedScenarios": [self.scenario_id],
                    "failedScenarios": [],
                    "notes": ["Fixture sim note."],
                },
            },
            "curator": "Atlas Test",
            "revision": 1,
            "createdAt": "2026-12-20T10:00:00Z",
            "updatedAt": "2026-12-20T12:00:00Z",
        }

    def normalize(self, record: dict):
        errs: list[str] = []
        out = builder.normalize_guide(record, SLUG, self.ctx, errs)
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

    def insert_stage(self, record: dict, stage_id: str, rd: int) -> dict:
        order = ("early", "mid", "late", "gate", "endgame")
        stage = self.make_stage(stage_id, rd)
        stages = record["stages"] + [stage]
        stages.sort(key=lambda s: order.index(s["id"]))
        record["stages"] = stages
        return stage


class TestNormalizeGuide(AtlasGuideBase):
    def test_valid_guide_accepted_and_canonicalized(self) -> None:
        record = self.make_record()
        out, errs = self.normalize(record)
        self.assertEqual(errs, [])
        self.assertIsNotNone(out)
        self.assertEqual(out["id"], f"atlas:{SLUG}")
        self.assertEqual(out["slug"], SLUG)
        self.assertEqual(out["specName"], self.spec_name)
        self.assertEqual([s["id"] for s in out["stages"]], ["early", "endgame"])
        self.assertEqual(out["evidence"]["dataVersion"], self.meta["snapshot"])
        self.assertEqual(out["createdAt"], "2026-12-20T10:00:00Z")

        early = out["stages"][0]
        b = early["build"]
        self.assertEqual(early["commentary"], {"turnOrder": "Open with the fixture action."})
        self.assertEqual(early["upgradePriority"], ["Upgrade the fixture pieces first."])
        self.assertEqual(b["id"], f"atlasg:{SLUG}:early")
        self.assertEqual(b["name"], f"{self.spec_name} — Fixture Atlas Guide · Early")
        self.assertEqual(b["dataVersion"], self.meta["snapshot"])
        self.assertEqual(b["createdAt"], "2026-12-20T10:00:00Z")
        self.assertEqual(b["updatedAt"], "2026-12-20T12:00:00Z")
        self.assertEqual(b["notes"], "Stage build note preserved by the compiler.")
        self.assertEqual(b["perkOrder"], [self.perk_id])
        self.assertEqual(b["perkRanks"], {self.perk_id: 1})
        for origin_key in ("originGuideId", "originSharedId", "originStageId", "isSample"):
            self.assertNotIn(origin_key, b)
        self.assertEqual(b["party"][0]["id"], f"ags-{SLUG}-early-1")
        self.assertEqual(b["party"][0]["notes"], "Opening slot note preserved by the compiler.")
        self.assertIsNone(b["party"][2]["creatureId"])
        self.assertEqual(b["party"][2]["id"], f"ags-{SLUG}-early-3")
        self.assertEqual(b["party"][2]["gems"][0], {"spellId": None, "tier": 1, "propertyIds": [None, None, None]})

    def test_optional_fields_and_all_stages_in_canonical_order(self) -> None:
        record = self.make_record()
        for key in ("createdAt", "updatedAt"):
            record.pop(key, None)
        # Add mid/late/gate stages in canonical order.
        record["stages"] = [
            self.make_stage("early", 25),
            self.make_stage("mid", 64),
            self.make_stage("late", 239),
            self.make_stage("gate", 414),
            self.make_stage("endgame", 415),
        ]
        # Omit optional stage fields entirely.
        for stage in record["stages"]:
            for key in ("changes", "tips", "commentary", "upgradePriority"):
                stage.pop(key, None)
        out, errs = self.normalize(record)
        self.assertEqual(errs, [])
        self.assertIsNotNone(out)
        self.assertEqual([s["id"] for s in out["stages"]], ["early", "mid", "late", "gate", "endgame"])
        self.assertEqual(out["createdAt"], f"{self.meta['snapshot']}T00:00:00.000Z")
        self.assertEqual(out["updatedAt"], f"{self.meta['snapshot']}T00:00:00.000Z")
        for stage in out["stages"]:
            self.assertNotIn("changes", stage)
            self.assertNotIn("tips", stage)

    def test_stage_order_and_required_stages(self) -> None:
        self.assert_rejected(lambda r: r.__setitem__("stages", list(reversed(r["stages"]))), "canonical order")
        self.assert_rejected(lambda r: r.__setitem__("stages", [r["stages"][1]]), "early stage")
        self.assert_rejected(lambda r: r.__setitem__("stages", [r["stages"][0]]), "endgame stage")
        self.assert_rejected(lambda r: r["stages"].append(copy.deepcopy(r["stages"][0])), "repeats stage id")
        self.assert_rejected(lambda r: r.__setitem__("stages", []), "early stage")
        self.assert_rejected(lambda r: r.__setitem__("stages", "nope"), "stages must be a list")

    def test_envelope_violations(self) -> None:
        # early artifact tier cap
        self.assert_rejected(
            lambda r: r["stages"][0]["build"]["party"][0]["artifact"].__setitem__("tier", 15),
            "planning envelope",
        )
        # early gem cap
        def early_gem_tier(r):
            r["stages"][0]["build"]["party"][0]["gems"][0]["tier"] = 10
        self.assert_rejected(early_gem_tier, "planning envelope")
        # early extra upgrade (tier 50 + extra; catches tier/extra envelope)
        def early_extra(r):
            r["stages"][0]["build"]["party"][0]["artifact"].update({"tier": 50, "extraUpgrade": True})
        self.assert_rejected(early_extra, "planning envelope")
        # early relic
        def early_relic(r):
            r["stages"][0]["build"]["relics"] = [{"relicId": self.relic_id, "bearer": 0, "rank": 1}]
        self.assert_rejected(early_relic, "Relics are outside")
        # early card target
        def early_card(r):
            r["stages"][0]["build"]["cardTargets"] = {self.card_id: 1}
        self.assert_rejected(early_card, "outside the early planning envelope")
        # early guild
        def early_guild(r):
            r["stages"][0]["build"]["guildTargets"] = {self.guild_id: 1}
        self.assert_rejected(early_guild, "Guild targets are outside")
        # early anointment
        def early_anoint(r):
            r["stages"][0]["build"]["anointments"] = [self.anoint_id]
        self.assert_rejected(early_anoint, "Anointments are outside")
        # early ascension
        def early_ascension_flag(r):
            r["stages"][0]["build"]["ascensionAllSpecs"] = True
        self.assert_rejected(early_ascension_flag, "ascensionAllSpecs is outside")
        def early_ascension_perk(r):
            r["stages"][0]["build"]["perkRanks"][self.ascension_perk_id] = 1
        self.assert_rejected(early_ascension_perk, "Ascension perk")
        # early nether
        def early_nether(r):
            r["stages"][0]["build"]["party"][0]["nether"]["enabled"] = True
        self.assert_rejected(early_nether, "Nether Stone content is outside")

        # mid caps
        record = self.make_record()
        stage = self.insert_stage(record, "mid", 40)
        stage["build"]["party"][0]["artifact"]["tier"] = 25
        out, errs = self.normalize(record)
        self.assertIsNone(out)
        self.assertTrue(any("planning envelope" in e for e in errs), errs)

        # late card tier > 1
        record = self.make_record()
        stage = self.insert_stage(record, "late", 100)
        stage["build"]["cardTargets"] = {self.card_id: 2}
        out, errs = self.normalize(record)
        self.assertIsNone(out)
        self.assertTrue(any("planning envelope" in e for e in errs), errs)

        # late nether
        record = self.make_record()
        stage = self.insert_stage(record, "late", 100)
        stage["build"]["party"][0]["nether"]["enabled"] = True
        out, errs = self.normalize(record)
        self.assertIsNone(out)
        self.assertTrue(any("Nether" in e and "planning envelope" in e for e in errs), errs)

        # gate card tier 3
        record = self.make_record()
        stage = self.insert_stage(record, "gate", 300)
        stage["build"]["cardTargets"] = {self.card_id: 3}
        out, errs = self.normalize(record)
        self.assertIsNone(out)
        self.assertTrue(any("planning envelope" in e for e in errs), errs)

        # gate guilds/anointments/ascension not allowed
        for mutate, needle in (
            (lambda s: s["build"]["guildTargets"].__setitem__(self.guild_id, 1), "Guild targets"),
            (lambda s: s["build"].__setitem__("anointments", [self.anoint_id]), "Anointments"),
            (lambda s: s["build"].__setitem__("ascensionAllSpecs", True), "ascensionAllSpecs"),
        ):
            record = self.make_record()
            stage = self.insert_stage(record, "gate", 300)
            mutate(stage)
            out, errs = self.normalize(record)
            self.assertIsNone(out)
            self.assertTrue(any(needle in e and "planning envelope" in e for e in errs), (needle, errs))

        # gate / endgame allow tier 50 + extra upgrade (with Nether content)
        record = self.make_record()
        stage = record["stages"][1]
        b0 = stage["build"]["party"][0]
        b0["artifact"].update({"typeId": self.art_type_id, "tier": 50, "extraUpgrade": True})
        b0["artifact"]["statSlots"] = [self.stat_mod_id, self.stat_mod_id, self.stat_mod_id]
        b0["artifact"]["trickSlots"] = [self.trick_mod_id, self.trick_mod_id]
        b0["nether"] = {
            "enabled": True, "rarity": 300,
            "traitIds": [next(iter(sorted(self.ctx.trait_ids))), None, None],
            "spellIds": [self.spell_id, None, None],
            "extraGemSlots": 1, "note": "Nether note.",
        }
        b0["gems"] = [
            {"spellId": self.spell_id, "tier": 15, "propertyIds": list(self.gem_prop_ids)},
            {"spellId": None, "tier": 1, "propertyIds": [None, None, None]},
            {"spellId": None, "tier": 1, "propertyIds": [None, None, None]},
            {"spellId": None, "tier": 1, "propertyIds": [None, None, None]},
        ]
        stage["build"]["relics"] = [{"relicId": self.relic_id, "bearer": 0, "rank": 100}]
        stage["build"]["cardTargets"] = {self.card_id: 3}
        stage["build"]["guildTargets"] = {self.guild_id: 50}
        stage["build"]["anointments"] = [self.anoint_id]
        stage["build"]["ascensionAllSpecs"] = True
        out, errs = self.normalize(record)
        self.assertEqual(errs, [])
        self.assertIsNotNone(out)
        end_b = out["stages"][1]["build"]
        self.assertEqual(end_b["relics"][0]["id"], f"agr-{SLUG}-endgame-1")

    def test_endgame_full_party_and_legality(self) -> None:
        def only_two(r):
            for i in range(2, 6):
                r["stages"][1]["build"]["party"][i] = empty_slot()
        self.assert_rejected(only_two, "6/6")

        # Gems exceed available slots.
        def extra_gem(r):
            r["stages"][1]["build"]["party"][0]["gems"].append(
                {"spellId": None, "tier": 1, "propertyIds": [None, None, None]})
        self.assert_rejected(extra_gem, "only 3 slots")

        # Properties on empty gem / property slot locked.
        def locked_prop(r):
            r["stages"][1]["build"]["party"][0]["gems"][0] = {
                "spellId": self.spell_id, "tier": 5,
                "propertyIds": [self.gem_prop_id, self.gem_prop_id_2, None],
            }
        self.assert_rejected(locked_prop, "locked")

        def prop_on_empty(r):
            r["stages"][1]["build"]["party"][0]["gems"][0] = {
                "spellId": None, "tier": 5,
                "propertyIds": [self.gem_prop_id, None, None],
            }
        self.assert_rejected(prop_on_empty, "empty Spell Gem")

        # Nether lock and disabled content.
        def nether_no_slot(r):
            r["stages"][1]["build"]["party"][0]["nether"]["enabled"] = True
        self.assert_rejected(nether_no_slot, "Nether Slot")

        # Endgame envelope allows tier 50 + extra; extra without tier 50 fails.
        def extra_without_50(r):
            r["stages"][1]["build"]["party"][0]["artifact"]["extraUpgrade"] = True
        self.assert_rejected(extra_without_50, "requires tier 50")

        # Artifact slot unlocks (stat slot I tier 3, artifact trait tier 15, spell slot tier 50).
        def stat_locked(r):
            r["stages"][1]["build"]["party"][0]["artifact"]["statSlots"][0] = self.stat_mod_id
        self.assert_rejected(stat_locked, "unlocks at artifact tier 3")

        def trick_locked(r):
            r["stages"][1]["build"]["party"][0]["artifact"]["trickSlots"][0] = self.trick_mod_id
        self.assert_rejected(trick_locked, "unlocks at artifact tier 5")

        def trait_locked(r):
            r["stages"][1]["build"]["party"][0]["artifactTraitId"] = next(iter(sorted(self.ctx.trait_ids)))
        self.assert_rejected(trait_locked, "unlocks at artifact tier 15")

        def spell_slot_locked(r):
            r["stages"][1]["build"]["party"][0]["artifact"]["spellSlotId"] = self.spell_id
        self.assert_rejected(spell_slot_locked, "unlocks at artifact tier 50")

        # Fusion legality.
        def self_fusion(r):
            r["stages"][1]["build"]["party"][0]["fusionId"] = r["stages"][1]["build"]["party"][0]["creatureId"]
        self.assert_rejected(self_fusion, "fused with itself")

        # Relic rules (partial gate stage allowed; bearer slot must have a creature).
        record = self.make_record()
        gate = self.insert_stage(record, "gate", 300)
        gate["build"]["party"][5] = empty_slot()
        gate["build"]["relics"] = [{"relicId": self.relic_id, "bearer": 5, "rank": 1}]
        out, errs = self.normalize(record)
        self.assertIsNone(out)
        self.assertTrue(any("no creature" in e for e in errs), errs)

        def relic_dup(r):
            r["stages"][1]["build"]["relics"] = [
                {"relicId": self.relic_id, "bearer": 0, "rank": 1},
                {"relicId": self.relic_id, "bearer": 1, "rank": 1},
            ]
        self.assert_rejected(relic_dup, "attuned more than once")

        def relic_rank_over(r):
            r["stages"][1]["build"]["relics"] = [{"relicId": self.relic_id, "bearer": 0, "rank": 101}]
        self.assert_rejected(relic_rank_over, "rank must be")

    def test_bad_ids_and_unknown_keys(self) -> None:
        cases: list[tuple[tuple, object, str]] = [
            (("overview",), "Too short overview.", "at least 80"),
            (("summary",), "Too short.", "at least 20"),
            (("name",), "ab", "at least 3"),
            (("name",), "Line\nBreak", "single line"),
            (("tags",), ["beginner-friendly", "budget", "no-relics", "endgame", "tanky"], "at most 4"),
            (("tags",), ["tanky", "tanky"], "repeat"),
            (("tags",), ["made-up-tag"], "unknown tag"),
            (("difficulty",), "expert", "difficulty"),
            (("curator",), "x", "at least 2"),
            (("revision",), 0, "revision"),
            (("revision",), True, "revision"),
            (("createdAt",), "not-a-date", "createdAt"),
            (("updatedAt",), "2026-12-20T09:00:00Z", "earlier"),
            (("specName",), "Whatever", "unknown keys rejected"),
            (("contactEmail",), "private@example.com", "unknown keys rejected"),
            (("commentary", "turnOrder"), "", "required"),
            (("commentary", "turnOrder"), "x" * 1201, "at most 1200"),
            (("commentary", "extra"), "x", "unknown keys rejected"),
            (("evidence", "verification"), "rumour", "verification"),
            (("evidence", "dataVersion"), "1999-01-01", "snapshot"),
            (("evidence", "summary"), "short", "at least 20"),
            (("evidence", "engineSupport"), "excellent", "engineSupport"),
            (("evidence", "scenarioIds"), ["scenario:nope"], "does not resolve"),
            (("evidence", "rd"), 601, "rd"),
            (("evidence", "optimizer", "unknownKey"), 1, "unknown keys rejected"),
            (("evidence", "optimizer", "dummyDamage"), -1, "non-negative"),
            (("evidence", "optimizer", "coveragePct"), 101, "0..100"),
            (("evidence", "sim", "horizonTurns"), 0, "1..50"),
            (("evidence", "sim", "clearedScenarios"), ["scenario:nope"], "does not resolve"),
            (("evidence", "optimizer", "objectives"), ["x" * 121], "at most 120"),
            (("stages", 0, "rdTarget"), 26, "rdTarget"),
            (("stages", 0, "rdTarget"), 0, "rdTarget"),
            (("stages", 0, "id"), "prologue", "must be one of"),
            (("stages", 0, "headline"), "ab", "at least 3"),
            (("stages", 0, "summary"), "short", "at least 20"),
            (("stages", 0, "goals"), [], "at least 1"),
            (("stages", 0, "goals"), ["g"] * 7, "at most 6"),
            (("stages", 0, "changes"), ["c"] * 9, "at most 8"),
            (("stages", 0, "tips"), ["t"] * 9, "at most 8"),
            (("stages", 0, "upgradePriority"), ["p"] * 9, "at most 8"),
            (("stages", 0, "commentary", "extra"), "x", "unknown keys rejected"),
            (("stages", 0, "unknownStageKey"), 1, "unknown keys rejected"),
            (("stages", 0, "build", "unknownBuildKey"), 1, "unknown keys rejected"),
            (("stages", 0, "build", "specializationId"), "spec:evoker", "must equal"),
            (("stages", 0, "build", "party", 0, "unknownSlotKey"), 1, "unknown keys rejected"),
            (("stages", 0, "build", "party", 0, "creatureId"), "creature:nope", "resolve"),
            (("stages", 0, "build", "party", 0, "fusionId"), "creature:nope", "fusionId"),
            (("stages", 0, "build", "party", 0, "artifact", "typeId"), "hat", "artifact.typeId"),
            (("stages", 0, "build", "party", 0, "artifact", "tier"), 0, "artifact.tier"),
            (("stages", 0, "build", "party", 0, "artifact", "statSlots", 0), "artmod:nope", "statSlots"),
            (("stages", 0, "build", "party", 0, "artifact", "statSlots", 0), "artmod:attackdamage", "not a stat"),
            (("stages", 0, "build", "party", 0, "artifact", "trickSlots", 0), "artmod:attack", "not a trick"),
            (("stages", 0, "build", "party", 0, "nether", "unknownNetherKey"), 1, "unknown keys rejected"),
            (("stages", 0, "build", "party", 0, "nether", "enabled"), True, "planning envelope"),
            (("stages", 0, "build", "party", 0, "nether", "rarity"), -1, "non-negative"),
            (("stages", 0, "build", "party", 0, "gems", 0, "spellId"), "spell:nope", "does not resolve"),
            (("stages", 0, "build", "party", 0, "gems", 0, "tier"), 16, "tier must be"),
            (("stages", 0, "build", "party", 0, "gems", 0, "propertyIds", 0), "gemprop:nope", "does not resolve"),
            (("stages", 0, "build", "party", 0, "gems", 0, "propertyIds", 1), self.gem_prop_id_2, "locked"),
            (("stages", 0, "build", "party", 0, "notes"), "x" * 501, "at most 500"),
            (("stages", 0, "build", "notes"), "x" * 2001, "at most 2000"),
            (("stages", 0, "build", "perkRanks"), {"perk:nope": 1}, "unknown perk"),
            (("stages", 0, "build", "perkRanks"), {self.perk_id: 9999}, "integer 0.."),
            (("stages", 0, "build", "perkRanks"), {self.perk_id: 1, self.ascension_perk_id: 1}, "Ascension perk"),
            (("stages", 0, "build", "perkOrder"), ["perk:nope"], "unknown perk"),
            (("stages", 0, "build", "perkOrder"), [self.perk_id, self.perk_id], "repeats perk"),
            (("stages", 0, "build", "anointments"), [self.ineligible_perk_id], "not Anointment-eligible"),
            (("stages", 0, "build", "anointments"), [self.anoint_id], "planning envelope"),
            (("stages", 0, "build", "ascensionAllSpecs"), True, "planning envelope"),
            (("stages", 1, "build", "relics"), [{"relicId": "relic:nope", "bearer": 0, "rank": 1}], "does not resolve"),
            (("stages", 0, "build", "relics"), [{"relicId": self.relic_id, "bearer": 0, "rank": 1}], "planning envelope"),
            (("stages", 0, "build", "cardTargets"), {self.card_id: 1}, "planning envelope"),
            (("stages", 0, "build", "guildTargets"), {self.guild_id: 1}, "planning envelope"),
            (("stages", 0, "build", "cardTargets"), {"cardset:nope": 1}, "unknown card set"),
            (("stages", 0, "build", "guildTargets"), {"nope": 1}, "unknown guild"),
        ]
        for path, value, needle in cases:
            with self.subTest(path=path, needle=needle):
                self.assert_rejected(lambda rec, p=path, v=value: set_path(rec, p, v), needle)

    def test_non_pristine_empty_slot_and_endgame_bad_refs(self) -> None:
        def empty_slot_notes(r):
            r["stages"][0]["build"]["party"][5]["notes"] = "leftover"
        self.assert_rejected(empty_slot_notes, "pristine")

        def empty_slot_gem(r):
            r["stages"][0]["build"]["party"][5]["gems"][0]["tier"] = 5
        self.assert_rejected(empty_slot_gem, "pristine")

        def endgame_bad_creature(r):
            r["stages"][1]["build"]["party"][0]["creatureId"] = "creature:nope"
        self.assert_rejected(endgame_bad_creature, "resolve to a known creature")

        def endgame_bad_gem_prop(r):
            r["stages"][0]["build"]["party"][0]["gems"][0]["propertyIds"][0] = "gemprop:nope"
        self.assert_rejected(endgame_bad_gem_prop, "does not resolve")

    def test_commentary_combined_cap_and_text_safety(self) -> None:
        def max_combined(r):
            r["overview"] = "o" * 4000
            lengths = {key: builder.COMMENTARY_LIMITS[key][1] for key in builder.COMMENTARY_LIMITS}
            # overview 4000 + commentary maxima 8600 = 12600 > 12000
            for key, n in lengths.items():
                r["commentary"][key] = "x" * n
        self.assert_rejected(max_combined, "combined limit")

        cases = [
            (lambda r: r.__setitem__("overview", OVERVIEW + " Copied from the Compendium provider."), "forbidden provider"),
            (lambda r: r.__setitem__("summary", "A summary mentioning communityBuilds data."), "legacy community"),
            (lambda r: r.__setitem__("summary", "An official Atlas guide summary for testing."), "disallowed terminology"),
            (lambda r: r.__setitem__("summary", "An Approved build summary for the tests."), "disallowed terminology"),
            (lambda r: r["stages"][0].__setitem__("headline", "Contact me at player@example.com"), "email"),
            (lambda r: r["stages"][0].__setitem__("summary", "A stage summary with <b>HTML</b> markup inside."), "HTML"),
            (lambda r: r["stages"][0]["goals"].__setitem__(0, "Bad\x07control"), "control"),
            (lambda r: r["stages"][0]["build"]["party"][0].__setitem__("notes", "Contact private@example.com"), "email"),
            (lambda r: r["stages"][0]["build"]["party"][0]["nether"].__setitem__("note", "<script>alert(1)</script>"), "HTML"),
        ]
        for mutate, needle in cases:
            with self.subTest(needle=needle):
                self.assert_rejected(mutate, needle)

    def test_slug_rules(self) -> None:
        errs: list[str] = []
        out = builder.normalize_guide(self.make_record(), "other-slug", self.ctx, errs)
        self.assertIsNone(out)
        self.assertTrue(any("must match filename" in e for e in errs), errs)
        record = self.make_record()
        record["slug"] = "Bad Slug"
        errs = []
        out = builder.normalize_guide(record, "Bad Slug", self.ctx, errs)
        self.assertIsNone(out)
        self.assertTrue(any("kebab-case" in e for e in errs), errs)


class TestShardPipeline(AtlasGuideBase):
    def _copy_builder_data(self, tmp: Path) -> tuple[Path, Path]:
        data_dir = tmp / "public" / "data"
        data_dir.mkdir(parents=True)
        needed = [
            "meta", "specs", "perks", "relics", "cards", "reference", "rules", "creatures",
            "traits", "spells", "gemProps", "artifactMods", "scenarios",
        ]
        for name in needed:
            shutil.copy2(ROOT / "public" / "data" / f"{name}.json", data_dir / f"{name}.json")
        guides_dir = tmp / "data" / "guides"
        guides_dir.mkdir(parents=True)
        return data_dir, guides_dir

    def _run_main(self, data_dir: Path, guides_dir: Path) -> tuple[int, str, str]:
        out, err = io.StringIO(), io.StringIO()
        with mock.patch.multiple(builder, DATA=data_dir, GUIDES=guides_dir, ROOT=data_dir.parents[1]):
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = builder.main()
        return code, out.getvalue(), err.getvalue()

    def test_empty_and_valid_guide_shard_deterministic(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            data_dir, guides_dir = self._copy_builder_data(tmp_path)
            meta_path = data_dir / "meta.json"
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
            meta["generatedAt"] = "2025-01-01T00:00:00.000Z"
            meta_path.write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")

            # Empty directory: valid empty shard, ledger updated, meta.generatedAt untouched.
            code, _, err = self._run_main(data_dir, guides_dir)
            self.assertEqual(code, 0, err)
            empty_bytes = (data_dir / "atlasGuides.json").read_bytes()
            empty = json.loads(empty_bytes)
            self.assertEqual(empty["guides"], [])
            self.assertEqual(empty["meta"]["count"], 0)
            self.assertEqual(empty["meta"]["generatedAt"], f"{self.meta['snapshot']}T00:00:00.000Z")
            self.assertEqual(empty["meta"]["reviewPolicy"], builder.REVIEW_POLICY)
            meta_after = json.loads(meta_path.read_text(encoding="utf-8"))
            self.assertEqual(meta_after["counts"]["atlasGuides"], 0)
            self.assertTrue(meta_after["snapshotNotes"]["atlasGuides"])
            self.assertEqual(meta_after["generatedAt"], "2025-01-01T00:00:00.000Z")
            self.assertEqual(meta_after["counts"]["sharedBuilds"], 0)
            code, _, err = self._run_main(data_dir, guides_dir)
            self.assertEqual(code, 0, err)
            self.assertEqual((data_dir / "atlasGuides.json").read_bytes(), empty_bytes)

            # Valid guide: canonical deterministic shard.
            record = self.make_record()
            (guides_dir / f"{SLUG}.json").write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")
            code, _, err = self._run_main(data_dir, guides_dir)
            self.assertEqual(code, 0, err)
            shard_bytes = (data_dir / "atlasGuides.json").read_bytes()
            shard = json.loads(shard_bytes)
            self.assertEqual(shard["meta"]["count"], 1)
            self.assertEqual(shard["meta"]["generatedAt"], "2026-12-20T12:00:00Z")
            self.assertEqual([g["id"] for g in shard["guides"]], [f"atlas:{SLUG}"])
            self.assertNotIn("AUTHOR RAW NOTE", json.dumps(shard))
            self.assertEqual(shard["guides"][0]["stages"][0]["build"]["id"], f"atlasg:{SLUG}:early")
            meta_after = json.loads(meta_path.read_text(encoding="utf-8"))
            self.assertEqual(meta_after["counts"]["atlasGuides"], 1)
            code, _, err = self._run_main(data_dir, guides_dir)
            self.assertEqual(code, 0, err)
            self.assertEqual((data_dir / "atlasGuides.json").read_bytes(), shard_bytes)

            # Removing source restores deterministic empty shard.
            (guides_dir / f"{SLUG}.json").unlink()
            code, _, err = self._run_main(data_dir, guides_dir)
            self.assertEqual(code, 0, err)
            self.assertEqual((data_dir / "atlasGuides.json").read_bytes(), empty_bytes)

    def test_bad_batch_fails_loudly_without_writing(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            data_dir, guides_dir = self._copy_builder_data(tmp_path)
            code, _, err = self._run_main(data_dir, guides_dir)
            self.assertEqual(code, 0, err)
            base_shard = (data_dir / "atlasGuides.json").read_bytes()
            base_meta = (data_dir / "meta.json").read_bytes()
            good = self.make_record()
            bad = self.make_record()
            bad["slug"] = "bad-guide"
            bad["overview"] = "This overview mentions an Approved build and should be rejected by the compiler."
            (guides_dir / f"{SLUG}.json").write_text(json.dumps(good), encoding="utf-8")
            (guides_dir / "bad-guide.json").write_text(json.dumps(bad), encoding="utf-8")
            code, _, err = self._run_main(data_dir, guides_dir)
            self.assertEqual(code, 1)
            self.assertIn("disallowed terminology", err.lower())
            self.assertEqual((data_dir / "atlasGuides.json").read_bytes(), base_shard)
            self.assertEqual((data_dir / "meta.json").read_bytes(), base_meta)


class TestValidatorDirectShardEdits(AtlasGuideBase):
    def _run_validator(self, tmp_root: Path) -> subprocess.CompletedProcess:
        env = dict(os.environ)
        env["PYTHONIOENCODING"] = "utf-8"
        return subprocess.run(
            [sys.executable, str(tmp_root / "pipeline" / "validate_data.py")],
            cwd=str(tmp_root), capture_output=True, text=True, encoding="utf-8", errors="replace", env=env,
        )

    def test_validator_accepts_empty_and_valid_shard_and_catches_bad_edits(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            (tmp_root / "pipeline").mkdir(parents=True)
            shutil.copy2(PIPELINE_DIR / "validate_data.py", tmp_root / "pipeline" / "validate_data.py")
            shutil.copytree(ROOT / "public" / "data", tmp_root / "public" / "data")
            data_dir = tmp_root / "public" / "data"
            meta_path = data_dir / "meta.json"
            shard_path = data_dir / "atlasGuides.json"

            result = self._run_validator(tmp_root)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

            record = self.make_record()
            out, errs = self.normalize(record)
            self.assertEqual(errs, [])
            self.assertIsNotNone(out)
            base_meta = json.loads(meta_path.read_text(encoding="utf-8"))
            base_meta["counts"]["atlasGuides"] = 1
            payload = {
                "meta": {
                    "schemaVersion": builder.SCHEMA_VERSION,
                    "generatedAt": out["updatedAt"],
                    "count": 1,
                    "reviewPolicy": builder.REVIEW_POLICY,
                    "note": builder.SHARD_NOTE,
                },
                "guides": [out],
            }
            meta_path.write_text(json.dumps(base_meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            shard_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            result = self._run_validator(tmp_root)
            self.assertEqual(result.returncode, 0, result.stdout + result.stderr)

            def assert_bad(mutate, needles):
                bad = copy.deepcopy(out)
                mutate(bad)
                shard_path.write_text(
                    json.dumps({"meta": payload["meta"], "guides": [bad]}, ensure_ascii=False, separators=(",", ":")),
                    encoding="utf-8",
                )
                result = self._run_validator(tmp_root)
                self.assertEqual(result.returncode, 1, f"expected failure for {needles}: {result.stdout + result.stderr}")
                combined = (result.stdout + result.stderr).lower()
                for needle in needles:
                    self.assertIn(needle.lower(), combined, f"missing {needle!r} in {combined}")

            # Stage order / missing required stage.
            assert_bad(lambda b: b["stages"].reverse(), ["canonical order"])
            assert_bad(lambda b: b.__setitem__("stages", [b["stages"][0]]), ["endgame stage"])
            assert_bad(lambda b: b.__setitem__("stages", [b["stages"][1]]), ["early stage"])
            # Envelope violations.
            assert_bad(lambda b: b["stages"][0]["build"]["party"][0]["artifact"].__setitem__("tier", 15), ["planning envelope"])
            assert_bad(lambda b: b["stages"][0]["build"]["party"][0]["gems"][0].__setitem__("tier", 10), ["planning envelope"])
            assert_bad(lambda b: b["stages"][0]["build"]["relics"].append(
                {"id": f"agr-{SLUG}-early-1", "relicId": self.relic_id, "bearer": 0, "rank": 1}), ["relics are outside"])
            assert_bad(lambda b: b["stages"][0]["build"]["party"][0]["nether"].__setitem__("enabled", True), ["planning envelope"])
            assert_bad(lambda b: b["stages"][1]["build"]["guildTargets"].__setitem__(self.guild_id, 1) if False else
                       b["stages"][0]["build"]["guildTargets"].__setitem__(self.guild_id, 1), ["planning envelope"])
            # Endgame 6/6.
            assert_bad(lambda b: b["stages"][1]["build"]["party"][5].__setitem__("creatureId", None), ["6/6"])
            # Forbidden/legacy/terminology text.
            assert_bad(lambda b: b.__setitem__("overview", OVERVIEW + " Copied from the Compendium."), ["forbidden provider"])
            assert_bad(lambda b: b.__setitem__("summary", "A summary referencing communityBuilds data."), ["legacy community"])
            assert_bad(lambda b: b["stages"][0].__setitem__("headline", "An official fixture headline"), ["disallowed terminology"])
            # Shape / canonical ids / required fields.
            assert_bad(lambda b: b["stages"][0]["build"].__setitem__("id", "wrong"), ["build.id must be"])
            assert_bad(lambda b: b["stages"][0]["build"]["party"][0].__setitem__("id", "wrong"), ["id must be"])
            assert_bad(lambda b: b.__setitem__("contactEmail", "private@example.com"), ["unexpected/private fields"])
            assert_bad(lambda b: b["stages"][0]["build"].__setitem__("dataVersion", "nope"), ["dataVersion"])
            assert_bad(lambda b: b["commentary"].pop("turnOrder"), ["turnOrder"])
            assert_bad(lambda b: b["stages"][0]["build"]["party"][0]["gems"][0]["propertyIds"].__setitem__(0, "gemprop:nope"), ["unresolved"])
            # Meta ledger checks.
            base_meta_bad = copy.deepcopy(base_meta)
            base_meta_bad["counts"]["atlasGuides"] = 5
            meta_path.write_text(json.dumps(base_meta_bad, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            shard_path.write_text(json.dumps(payload, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
            result = self._run_validator(tmp_root)
            self.assertEqual(result.returncode, 1)
            self.assertIn("meta.counts.atlasGuides", result.stdout + result.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
