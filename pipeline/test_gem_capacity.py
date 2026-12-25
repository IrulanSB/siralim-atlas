"""Focused tests for shared Spell Gem capacity validation rules."""
from __future__ import annotations

import json
import sys
import unittest
from pathlib import Path

PIPELINE_DIR = Path(__file__).resolve().parent
if str(PIPELINE_DIR) not in sys.path:
    sys.path.insert(0, str(PIPELINE_DIR))

from shared_fields import allowed_gem_slots, gem_class_permission  # noqa: E402

ROOT = PIPELINE_DIR.parent
DATA = ROOT / "public" / "data"


def load(name: str):
    return json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))


class GemCapacityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.rules = load("rules")
        cls.artifact_mods = load("artifactMods")
        cls.specs = load("specs")
        cls.perks = load("perks")
        cls.traits = load("traits")
        cls.creatures = load("creatures")
        cls.gem_props = load("gemProps")
        cls.spells = load("spells")
        cls.spells_by_id = {s["id"]: s for s in cls.spells}

    def slots(self, *creature_ids: str) -> list[dict]:
        out = []
        for cid in creature_ids:
            out.append({
                "creatureId": cid or None,
                "fusionId": None,
                "artifact": {"typeId": None, "tier": 1, "extraUpgrade": False, "statSlots": [None, None, None],
                             "trickSlots": [None, None], "spellSlotId": None},
                "artifactTraitId": None,
                "nether": {"enabled": False, "rarity": 0, "traitIds": [None, None, None],
                           "spellIds": [None, None, None], "extraGemSlots": 0, "note": ""},
                "gems": [], "notes": "",
            })
        while len(out) < 6:
            out.append({})
        return out

    def capacity(self, build: dict, slot_index: int) -> int:
        return allowed_gem_slots(
            build, build["party"][slot_index], slot_index,
            rules=self.rules, artifact_mods=self.artifact_mods, specs=self.specs,
            perks=self.perks, traits=self.traits, creatures=self.creatures,
        )

    def test_animatus_gray_matter_only_animatus(self) -> None:
        build = {
            "specializationId": "spec:animator",
            "perkRanks": {"perk:animator:gray-matter": 2},
            "anointments": [],
            "party": self.slots("creature:animatus", "creature:aegis-angel"),
        }
        self.assertEqual(self.capacity(build, 0), 5)
        self.assertEqual(self.capacity(build, 1), 3)

    def test_evoker_expanded_mind_and_anointment(self) -> None:
        build = {
            "specializationId": "spec:evoker",
            "perkRanks": {"perk:evoker:expanded-mind": 3},
            "anointments": [],
            "party": self.slots("creature:aegis-angel"),
        }
        self.assertEqual(self.capacity(build, 0), 6)
        anoint = {
            "specializationId": None,
            "perkRanks": {},
            "anointments": ["perk:evoker:expanded-mind"],
            "party": self.slots("creature:aegis-angel"),
        }
        self.assertEqual(self.capacity(anoint, 0), 4)

    def test_druid_sovereignty_and_gear_bonuses(self) -> None:
        build = {
            "specializationId": "spec:druid",
            "perkRanks": {"perk:druid:sovereignty": 1},
            "anointments": [],
            "party": self.slots("creature:aegis-angel", "creature:smoke-devil"),
        }
        self.assertEqual(self.capacity(build, 0), 7)  # 3 + 4 missing
        build["party"][0]["artifact"]["trickSlots"][0] = "artmod:spellgemslots"
        build["party"][0]["nether"]["enabled"] = True
        build["party"][0]["nether"]["extraGemSlots"] = 2
        self.assertEqual(self.capacity(build, 0), 10)

    def test_traits_holder_and_party(self) -> None:
        build = {
            "specializationId": None,
            "perkRanks": {},
            "anointments": [],
            "party": self.slots("creature:ashmouth-cerberus", "creature:aegis-angel"),
        }
        self.assertEqual(self.capacity(build, 0), 6)  # Spell Tap holder +3
        self.assertEqual(self.capacity(build, 1), 3)
        build["party"][1]["artifactTraitId"] = "trait:adept-wizarding"
        self.assertEqual(self.capacity(build, 0), 7)
        self.assertEqual(self.capacity(build, 1), 4)

    def test_anointment_spec_gating_and_cap(self) -> None:
        build = {
            "specializationId": "spec:evoker",
            "perkRanks": {"perk:animator:gray-matter": 5},
            "anointments": [],
            "party": self.slots("creature:animatus"),
        }
        self.assertEqual(self.capacity(build, 0), 3)  # wrong specialization: rank ignored
        build["specializationId"] = "spec:animator"
        self.assertEqual(self.capacity(build, 0), 8)  # rank 5 clamps at 5 ranks
        build["specializationId"] = None
        build["perkRanks"] = {}
        build["anointments"] = ["perk:animator:gray-matter"]
        self.assertEqual(self.capacity(build, 0), 4)
        build["anointments"] = ["perk:evoker:expanded-mind", "perk:druid:sovereignty"]
        self.assertEqual(self.capacity(build, 0), 9)  # 3 + 1 Expanded Mind + 5 missing slots
    def test_no_stack_traits_and_class_swap_permissions(self) -> None:
        # Duplicate no-stack traits apply once; Conduit Strike counts unique classes.
        build = {
            "specializationId": None,
            "perkRanks": {},
            "anointments": [],
            "party": self.slots("creature:ashmouth-cerberus", "creature:aegis-angel", "creature:mireling-striker"),
        }
        build["party"][0]["artifactTraitId"] = "trait:spell-tap"
        build["party"][1]["artifactTraitId"] = "trait:adept-wizarding"
        self.assertEqual(self.capacity(build, 0), 7)  # 3 + Spell Tap 3 once + Adept 1
        build["party"][2]["artifactTraitId"] = "trait:adept-wizarding"
        self.assertEqual(self.capacity(build, 1), 4)  # 3 + Adept 1 once
        # Mireling Striker (Chaos) + Aegis (Life) + Cerberus (Chaos) = 2 unique classes,
        # plus the party-wide Adept Wizarding bonus.
        self.assertEqual(self.capacity(build, 2), 6)

        # Class permission: plain off-class denied; Evoker mastery / anointment allow.
        aegis = self.slots("creature:aegis-angel")
        perm = gem_class_permission(
            {"specializationId": "spec:evoker", "perkRanks": {"perk:evoker:chaos-mastery": 1},
             "anointments": [], "party": aegis},
            0, self.spells_by_id["spell:chaos-bolt"], [],
            specs=self.specs, perks=self.perks, traits=self.traits, creatures=self.creatures,
            gem_props=self.gem_props,
        )
        self.assertEqual((perm["allowed"], perm["gem_class"], perm["creature_class"]), (True, "Chaos", "Life"))
        build_anoint = {
            "specializationId": "spec:cleric", "perkRanks": {},
            "anointments": ["perk:evoker:chaos-mastery"], "party": self.slots("creature:aegis-angel"),
        }
        perm_anoint = gem_class_permission(
            build_anoint, 0, self.spells_by_id["spell:chaos-bolt"], [],
            specs=self.specs, perks=self.perks, traits=self.traits, creatures=self.creatures,
            gem_props=self.gem_props,
        )
        self.assertTrue(perm_anoint["allowed"])
        denied = gem_class_permission(
            {"specializationId": "spec:evoker", "perkRanks": {"perk:evoker:life-mastery": 1},
             "anointments": [], "party": aegis},
            0, self.spells_by_id["spell:chaos-bolt"], [],
            specs=self.specs, perks=self.perks, traits=self.traits, creatures=self.creatures,
            gem_props=self.gem_props,
        )
        self.assertFalse(denied["allowed"])
        # Class Swap properties: later selected swap wins (mirrors picker/validation).
        swapped_life_last = gem_class_permission(
            {"specializationId": None, "perkRanks": {}, "anointments": [], "party": aegis},
            0, self.spells_by_id["spell:chaos-bolt"], ["gemprop:swapchaos", "gemprop:swaplife", None],
            specs=self.specs, perks=self.perks, traits=self.traits, creatures=self.creatures,
            gem_props=self.gem_props,
        )
        swapped_chaos_last = gem_class_permission(
            {"specializationId": None, "perkRanks": {}, "anointments": [], "party": aegis},
            0, self.spells_by_id["spell:chaos-bolt"], ["gemprop:swaplife", "gemprop:swapchaos", None],
            specs=self.specs, perks=self.perks, traits=self.traits, creatures=self.creatures,
            gem_props=self.gem_props,
        )
        self.assertTrue(swapped_life_last["allowed"])
        self.assertFalse(swapped_chaos_last["allowed"])
        # Holder trait + fusion effective class.
        prism = gem_class_permission(
            {"specializationId": None, "perkRanks": {}, "anointments": [], "party": self.slots("creature:prismagician")},
            0, self.spells_by_id["spell:chaos-bolt"], [],
            specs=self.specs, perks=self.perks, traits=self.traits, creatures=self.creatures,
            gem_props=self.gem_props,
        )
        self.assertTrue(prism["allowed"])
        fused_party = self.slots("creature:aegis-angel")
        fused_party[0]["fusionId"] = "creature:ashmouth-cerberus"
        fused = gem_class_permission(
            {"specializationId": None, "perkRanks": {}, "anointments": [], "party": fused_party},
            0, self.spells_by_id["spell:chaos-bolt"], [],
            specs=self.specs, perks=self.perks, traits=self.traits, creatures=self.creatures,
            gem_props=self.gem_props,
        )
        self.assertTrue(fused["allowed"])
        self.assertEqual(fused["creature_class"], "Chaos")


if __name__ == "__main__":
    unittest.main()
