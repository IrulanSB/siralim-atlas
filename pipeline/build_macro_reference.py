"""Build data/curated/macroReference.json from the captured game snapshot (offline, stdlib only).

The macro reference is a planning-only translation of the in-game Macro Editor strings:
every template and label is copied verbatim from the captured snapshot tables
(`data/snapshots/<snapshot>/game/ui.json` and `codex.json`). Curated metadata (ids,
condition groups, parameter kinds, input ranges) is Atlas-side planning structure; it
never invents game wording.

Run:  python pipeline/build_macro_reference.py
"""
from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SNAPSHOT = "2026-12-19"
GAME_DIR = ROOT / "data" / "snapshots" / SNAPSHOT / "game"
OUT = ROOT / "data" / "curated" / "macroReference.json"

# ---------------------------------------------------------------------------
# Curated metadata (ids, groups, parameter kinds). Game wording lives in the
# snapshot tags referenced below and is read from the snapshot at build time.
# ---------------------------------------------------------------------------

TEST_GROUPS = [
    # (id, sourceTag, paramKind)
    ("this-creature", "L_MACRO_THIS_CREATURE", None),
    ("any-ally", "L_MACRO_ANY_ALLY", None),
    ("ally", "L_MACRO_ALLY_PARAM", "slot"),
    ("ally-all", "L_MACRO_ALLY_ALL", None),
    ("any-enemy", "L_MACRO_ANY_ENEMY", None),
    ("enemy", "L_MACRO_ENEMY_PARAM", "slot"),
    ("enemy-all", "L_MACRO_ENEMY_ALL", None),
    ("that-creature", "L_MACRO_THAT_CREATURE", None),
    ("random-ally", "L_MACRO_RANDOM_ALLY", None),
    ("random-enemy", "L_MACRO_RANDOM_ENEMY", None),
]

CONDITION_GROUPS = [
    ("health", "Health"),
    ("stats", "Highest / lowest stat"),
    ("timeline", "Timeline"),
    ("class-trait", "Class & trait"),
    ("buffs", "Buffs"),
    ("debuffs", "Debuffs"),
    ("minions", "Minions"),
    ("defenses", "Defend & provoke"),
    ("battle", "Battle state"),
    ("counts", "Ally & enemy counts"),
]

# (id, sourceTag, group, paramKind)
CONDITIONS = [
    ("health-gt", "L_MACRO_HEALTH_GTE", "health", "percent"),
    ("health-lt", "L_MACRO_HEALTH_LT", "health", "percent"),
    ("highest-attack", "L_MACRO_HIGHEST_ATTACK", "stats", None),
    ("lowest-attack", "L_MACRO_LOWEST_ATTACK", "stats", None),
    ("highest-defense", "L_MACRO_HIGHEST_DEFENSE", "stats", None),
    ("lowest-defense", "L_MACRO_LOWEST_DEFENSE", "stats", None),
    ("highest-health", "L_MACRO_HIGHEST_HEALTH", "stats", None),
    ("lowest-health", "L_MACRO_LOWEST_HEALTH", "stats", None),
    ("highest-intelligence", "L_MACRO_HIGHEST_INTELLIGENCE", "stats", None),
    ("lowest-intelligence", "L_MACRO_LOWEST_INTELLIGENCE", "stats", None),
    ("highest-max-health", "L_MACRO_HIGHEST_MAX_HEALTH", "stats", None),
    ("lowest-max-health", "L_MACRO_LOWEST_MAX_HEALTH", "stats", None),
    ("highest-speed", "L_MACRO_HIGHEST_SPEED", "stats", None),
    ("lowest-speed", "L_MACRO_LOWEST_SPEED", "stats", None),
    ("highest-timeline", "L_MACRO_HIGHEST_TIMELINE", "timeline", None),
    ("lowest-timeline", "L_MACRO_LOWEST_TIMELINE", "timeline", None),
    ("not-highest-timeline", "L_MACRO_NOT_HIGHEST_TIMELINE", "timeline", None),
    ("not-lowest-timeline", "L_MACRO_NOT_LOWEST_TIMELINE", "timeline", None),
    ("is-class", "L_MACRO_IS_CLASS", "class-trait", "class"),
    ("is-not-class", "L_MACRO_NOT_CLASS", "class-trait", "class"),
    ("has-trait", "L_MACRO_HAS_TRAIT", "class-trait", "trait"),
    ("not-has-trait", "L_MACRO_NOT_TRAIT", "class-trait", "trait"),
    ("has-buff", "L_MACRO_HAS_BUFF", "buffs", "buff"),
    ("not-has-buff", "L_MACRO_NOT_BUFF", "buffs", "buff"),
    ("buffs-gt", "L_MACRO_BUFFS_GTE", "buffs", "count"),
    ("buffs-lt", "L_MACRO_BUFFS_LT", "buffs", "count"),
    ("most-buffs", "L_MACRO_MOST_BUFFS", "buffs", None),
    ("least-buffs", "L_MACRO_LEAST_BUFFS", "buffs", None),
    ("has-debuff", "L_MACRO_HAS_DEBUFF", "debuffs", "debuff"),
    ("not-has-debuff", "L_MACRO_NOT_DEBUFF", "debuffs", "debuff"),
    ("debuffs-gt", "L_MACRO_DEBUFFS_GTE", "debuffs", "count"),
    ("debuffs-lt", "L_MACRO_DEBUFFS_LT", "debuffs", "count"),
    ("most-debuffs", "L_MACRO_MOST_DEBUFFS", "debuffs", None),
    ("least-debuffs", "L_MACRO_LEAST_DEBUFFS", "debuffs", None),
    ("has-minion", "L_MACRO_HAS_MINION", "minions", "minion"),
    ("not-has-minion", "L_MACRO_NOT_MINION", "minions", "minion"),
    ("minions-gt", "L_MACRO_MINIONS_GTE", "minions", "count"),
    ("minions-lt", "L_MACRO_MINIONS_LT", "minions", "count"),
    ("can-defend", "L_MACRO_CAN_DEFEND", "defenses", None),
    ("is-defending", "L_MACRO_IS_DEFENDING", "defenses", None),
    ("not-defending", "L_MACRO_NOT_DEFENDING", "defenses", None),
    ("can-provoke", "L_MACRO_CAN_PROVOKE", "defenses", None),
    ("is-provoking", "L_MACRO_IS_PROVOKING", "defenses", None),
    ("not-provoking", "L_MACRO_NOT_PROVOKING", "defenses", None),
    ("is-dead", "L_MACRO_IS_DEAD", "battle", None),
    ("deaths-gt", "L_MACRO_DEATHS_GTE", "battle", "count"),
    ("deaths-lt", "L_MACRO_DEATHS_LT", "battle", "count"),
    ("resurrects-gt", "L_MACRO_RESURRECTS_GTE", "battle", "count"),
    ("resurrects-lt", "L_MACRO_RESURRECTS_LT", "battle", "count"),
    ("on-turn", "L_MACRO_ON_TURN", "battle", "turn"),
    ("not-on-turn", "L_MACRO_NOT_ON_TURN", "battle", "turn"),
    ("turns-gt", "L_MACRO_TURNS_GT", "battle", "count"),
    ("turns-lt", "L_MACRO_TURNS_LT", "battle", "count"),
    ("knowledge-rank-gt", "L_MACRO_KNOWLEDGE_RANK_GTE", "battle", "rank"),
    ("knowledge-rank-lt", "L_MACRO_KNOWLEDGE_RANK_LT", "battle", "rank"),
    ("allies-gt", "L_MACRO_ALLIES_GTE", "counts", "count"),
    ("allies-lt", "L_MACRO_ALLIES_LT", "counts", "count"),
    ("enemies-gt", "L_MACRO_ENEMIES_GTE", "counts", "count"),
    ("enemies-lt", "L_MACRO_ENEMIES_LT", "counts", "count"),
    ("living-allies-gt", "L_MACRO_LIVING_ALLIES_GTE", "counts", "count"),
    ("living-allies-lt", "L_MACRO_LIVING_ALLIES_LT", "counts", "count"),
    ("living-enemies-gt", "L_MACRO_LIVING_ENEMIES_GTE", "counts", "count"),
    ("living-enemies-lt", "L_MACRO_LIVING_ENEMIES_LT", "counts", "count"),
    ("dead-allies-gt", "L_MACRO_DEAD_ALLIES_GTE", "counts", "count"),
    ("dead-allies-lt", "L_MACRO_DEAD_ALLIES_LT", "counts", "count"),
    ("dead-enemies-gt", "L_MACRO_DEAD_ENEMIES_GTE", "counts", "count"),
    ("dead-enemies-lt", "L_MACRO_DEAD_ENEMIES_LT", "counts", "count"),
]

# (id, sourceTag, [(field, paramKind), ...], (optionLabelText, optionLabelTag))
ACTIONS = [
    ("attack", "L_MACRO_ATTACK", [("actionParam", "target")], ("L_MACRO_ACTION_ATTACK",)),
    ("cast", "L_MACRO_CAST", [("actionParam", "spell")], ("L_MACRO_ACTION_CAST_SPELL",)),
    ("cast-on", "L_MACRO_CAST_ON", [("actionParam", "spell"), ("actionTargetParam", "target")], ("L_MACRO_ACTION_CAST_SPELL_ON",)),
    ("cast-random", "L_MACRO_CAST_RANDOM", [], None),
    ("cast-random-ethereal", "L_MACRO_CAST_RANDOM_ETH", [], None),
    ("cast-random-permanent", "L_MACRO_CAST_RANDOM_NONETH", [], None),
    ("defend", "L_MACRO_DEFEND", [], None),
    ("provoke", "L_MACRO_PROVOKE", [], None),
    ("skip-turn", "L_MACRO_SKIP_TURN", [], None),
    ("test-next-line", "L_MACRO_TEST_NEXT_LINE", [], None),
]

LABELS = [
    ("title", "L_COD_MACROS"),
    ("if", "L_MACRO_IF"),
    ("addLine", "L_MACRO_ADDLINE"),
    ("removeLine", "L_MACRO_REMOVELINE"),
    ("moveUp", "L_MACRO_MOVEUP"),
    ("moveDown", "L_MACRO_MOVEDOWN"),
    ("copyMacro", "L_MACRO_COPYMACRO"),
    ("editMacro", "L_MACRO_EDITMACRO"),
    ("renameMacro", "L_MACRO_RENAMEMACRO"),
    ("renamePrompt", "L_MACRO_RENAME_PROMPT"),
    ("defaultName", "L_MACRO_DEFAULT_NAME"),
    ("maxLinesMessage", "L_MACRO_MAX_LINES"),
    ("noLines", "L_MACRO_NO_LINES"),
    ("emptyMacro", "L_MENU_CRIT_MACROEMPTY"),
    ("assignMacro", "L_MENU_CRIT_ASSIGNMACRO"),
]

GUIDE_PAGES = [
    ("introduction", "L_CODT_MACROS_INTRODUCTION", "L_CODD_MACROS_INTRODUCTION"),
    ("parts-of-a-macro", "L_CODT_MACROS_PARTS_OF_A_MACRO", "L_CODD_MACROS_PARTS_OF_A_MACRO"),
    ("creating-a-macro", "L_CODT_MACROS_CREATING_A_MACRO", "L_CODD_MACROS_CREATING_A_MACRO"),
    ("parts-of-a-line", "L_CODT_MACROS_PARTS_OF_A_LINE", "L_CODD_MACROS_PARTS_OF_A_LINE"),
    ("using-a-macro", "L_CODT_MACROS_USING_A_MACRO", "L_CODD_MACROS_USING_A_MACRO"),
]

PARAM_KINDS = {
    "percent": {"input": "number", "min": 0, "max": 100, "hint": "Percent value 0–100 (in-game numeric bounds are not captured)."},
    "count": {"input": "number", "min": 0, "max": 999, "hint": "Whole number (in-game numeric bounds are not captured)."},
    "turn": {"input": "number", "min": 1, "max": 999, "hint": "Turn number (in-game numeric bounds are not captured)."},
    "rank": {"input": "number", "min": 0, "max": 999, "hint": "Knowledge Rank number (in-game numeric bounds are not captured)."},
    "slot": {"input": "select", "min": 1, "max": 6, "hint": "Numbered slot 1–6."},
    "class": {"input": "class"},
    "trait": {"input": "trait"},
    "buff": {"input": "status", "statusKind": "buff"},
    "debuff": {"input": "status", "statusKind": "debuff"},
    "minion": {"input": "minion"},
    "spell": {"input": "spell"},
    "target": {"input": "testGroup"},
}

UNKNOWNS = [
    "In-game editor menu ordering is not in the captured snapshot; options here are grouped for planning convenience.",
    "Numeric bounds for percentage, count, turn, rank and slot values are not in the captured snapshot; the Atlas input ranges are planning limits.",
    "The full in-game target picker list and any per-action target restrictions are not captured; target choices reuse the captured creature-group strings without parameters (numbered ally/enemy targets are not offered).",
    "The total number of macro slots per build/save is not captured; Atlas stores up to 24 macros per build, each with at most 20 lines (20 lines is the captured game limit).",
    "The in-game Copy Macro text format and any import/export format are not captured; Copy Macro in Atlas copies plain planning text only.",
]


def require(table: dict, tag: str) -> dict:
    if tag not in table or not isinstance(table[tag], dict) or not isinstance(table[tag].get("english"), str):
        raise SystemExit(f"Missing snapshot tag {tag}")
    return table[tag]


def main() -> None:
    ui = json.loads((GAME_DIR / "ui.json").read_text(encoding="utf-8"))
    codex = json.loads((GAME_DIR / "codex.json").read_text(encoding="utf-8"))

    labels = {}
    for key, tag in LABELS:
        entry = require(ui, tag) if tag in ui else require(codex, tag)
        labels[key] = {"text": entry["english"], "sourceTag": tag}

    test_groups = []
    for gid, tag, param in TEST_GROUPS:
        entry = require(ui, tag)
        item = {"id": gid, "template": entry["english"], "sourceTag": tag, "param": param}
        if entry.get("notes"):
            item["sourceNote"] = entry["notes"]
        test_groups.append(item)

    conditions = []
    for cid, tag, group, param in CONDITIONS:
        entry = require(ui, tag)
        item = {"id": cid, "template": entry["english"], "sourceTag": tag, "group": group, "param": param}
        if entry.get("notes"):
            item["sourceNote"] = entry["notes"]
        conditions.append(item)

    actions = []
    for aid, tag, params, option_label in ACTIONS:
        entry = require(ui, tag)
        item = {
            "id": aid,
            "template": entry["english"],
            "sourceTag": tag,
            "params": [{"field": field, "kind": kind, "placeholder": "{" + str(i + 1) + "}"} for i, (field, kind) in enumerate(params)],
        }
        if entry.get("notes"):
            item["sourceNote"] = entry["notes"]
        if option_label is not None:
            (label_tag,) = option_label
            if label_tag == tag:
                item["optionLabel"] = {"text": entry["english"], "sourceTag": label_tag}
            else:
                label_entry = require(ui, label_tag)
                item["optionLabel"] = {"text": label_entry["english"], "sourceTag": label_tag}
        else:
            item["optionLabel"] = {"text": entry["english"], "sourceTag": tag}
        actions.append(item)

    guide = []
    for page_id, title_tag, body_tag in GUIDE_PAGES:
        title = require(codex, title_tag)
        body = require(codex, body_tag)
        guide.append({
            "id": page_id,
            "title": title["english"],
            "titleSourceTag": title_tag,
            "body": body["english"],
            "bodySourceTag": body_tag,
        })

    out = {
        "schemaVersion": 1,
        "source": {
            "snapshot": SNAPSHOT,
            "uiTable": f"data/snapshots/{SNAPSHOT}/game/ui.json",
            "codexTable": f"data/snapshots/{SNAPSHOT}/game/codex.json",
            "note": "Every template, label and guide page below is copied verbatim from the captured 2.0 game tables (L_MACRO_* in ui.json; L_COD_MACROS / L_CODT_MACROS_* / L_CODD_MACROS_* in codex.json).",
        },
        "maxLines": 20,
        "maxLinesSourceTag": "L_CODD_MACROS_PARTS_OF_A_MACRO",
        "labels": labels,
        "paramKinds": PARAM_KINDS,
        "conditionGroups": [{"id": gid, "label": label} for gid, label in CONDITION_GROUPS],
        "testGroups": test_groups,
        "conditions": conditions,
        "actions": actions,
        "guide": guide,
        "unknowns": UNKNOWNS,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(
        f"Wrote {OUT.relative_to(ROOT)}: {len(test_groups)} test groups, "
        f"{len(conditions)} conditions, {len(actions)} actions, {len(guide)} guide pages"
    )


if __name__ == "__main__":
    main()
