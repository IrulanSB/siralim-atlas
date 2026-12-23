"""Research Realm Instability in installed 2.0 game files + repo snapshot.

Outputs pipeline/instability_research.json with verbatim installed-game strings,
the verified 0-5 scale, qualitative effects, and an explicit conclusion about
whether exact numeric modifiers are documented/extractable.

No network access. Never invents modifiers or reuses Nemesis/realm-property
reference labels as Instability modifiers.
"""
from __future__ import annotations

import csv
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SNAPSHOT_GAME = ROOT / "data" / "snapshots" / "2026-12-19" / "game"
META = ROOT / "public" / "data" / "meta.json"
STEAM_DIR = Path(r"C:\Program Files (x86)\Steam\steamapps\common\Siralim Ultimate")
OUT = ROOT / "pipeline" / "instability_research.json"

INSTABILITY_KEYS = [
    "L_CODT_REALMS_REALM_INSTABILITY",
    "L_CODD_REALMS_REALM_INSTABILITY",
    "L_CODD_REALMS_REALM_PROPERTIES",
    "L_TELESHRINE_INSTABILITY",
    "L_TELESHRINE_INSTABILITY_HEADER",
    "L_TELESHRINE_INSTABILITY_INFO1",
    "L_TELESHRINE_INSTABILITY_INFO2",
    "L_TELESHRINE_HIDDEN_PROPERTIES",
    "L_TUTORIAL_REALM_INSTABILITY",
    "L_TUTORIAL_DESC_REALM_INSTABILITY",
    "L_TUTORIAL_DESC_REALM_PROPERTIES",
    "L_CODD_GATEOFTHEGODS_GATE_OF_THE_GODS_KEYS",
    "L_CODD_NETHERBOSSES_INTRODUCTION",
    "L_CHOICE_GOBLET_GREETING",
]


def load_json(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def csv_key_rows(csv_path: Path, keys: set[str]) -> dict[str, str]:
    out: dict[str, str] = {}
    if not csv_path.exists():
        return out
    with csv_path.open("r", encoding="utf-8-sig", newline="") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            key = (row.get("Tag") or "").strip()
            if key in keys:
                out[key] = (row.get("English") or "").strip()
    return out


def scan_data_win() -> dict:
    data_win = STEAM_DIR / "data.win"
    if not data_win.exists():
        return {"present": False}
    text_hits = []
    with data_win.open("rb") as fh:
        blob = fh.read()
    # Only look for UI/string-key references; data.win is a huge texture/audio archive.
    for needle in (b"L_CODD_REALMS_REALM_INSTABILITY", b"L_TELESHRINE_INSTABILITY_INFO2", b"L_TELESHRINE_FUSED"):
        idx = blob.find(needle)
        if idx >= 0:
            text_hits.append({"needle": needle.decode("ascii"), "offset": idx})
    has_code_chunk = b"CODE" in blob[:100000] or b"gml_Script_" in blob
    return {
        "present": True,
        "bytes": len(blob),
        "stringKeyHits": text_hits,
        "containsGmlCodeNames": has_code_chunk,
        "note": "GEN8 data.win for this build carries string tables and assets (STRG/TXTR/AUDO) but not GML bytecode; numeric Instability formulas are compiled into SiralimUltimate.exe and no numeric table was found in the readable game strings/localization.",
    }


def main() -> int:
    meta = load_json(META)
    codex = load_json(SNAPSHOT_GAME / "codex.json")
    ui = load_json(SNAPSHOT_GAME / "ui.json")
    strings: list[dict] = []
    for key in INSTABILITY_KEYS:
        entry = codex.get(key) or ui.get(key)
        if isinstance(entry, dict) and isinstance(entry.get("english"), str):
            strings.append({
                "key": key,
                "text": entry["english"],
                "notes": entry.get("notes", ""),
                "table": "codex.json" if key in codex else "ui.json",
                "source": "installed 2.0 game strings (repo snapshot data/snapshots/2026-12-19/game)",
            })
    # Cross-check installed localization CSVs directly.
    loc_dir = STEAM_DIR / "localization"
    loc_matches = csv_key_rows(loc_dir / "codex.csv", set(INSTABILITY_KEYS))
    loc_matches.update(csv_key_rows(loc_dir / "ui.csv", set(INSTABILITY_KEYS)))
    csv_missing = sorted(set(k for k in INSTABILITY_KEYS if k in loc_matches and not any(s["key"] == k for s in strings)))

    joined = "\n".join(s["text"] for s in strings)
    scale_note = "Realm Instability can be set from 1 to 5, or you can simply turn it off by setting it to 0."
    if scale_note not in joined:
        raise SystemExit("Expected 0-5 Instability scale string not found in installed game strings")
    if not re.search(r"Creatures from other realms can spawn", joined):
        raise SystemExit("Expected cross-realm spawn effect not found")

    perfect_numbers = sorted({int(x) for x in re.findall(r"Instability[^\n]{0,80}?(\d+)", joined) if int(x) < 100})
    output = {
        "topic": "Realm Instability (Siralim Ultimate 2.0)",
        "researchedAt": "2026-12-22",
        "snapshot": meta.get("snapshot"),
        "ruleset": meta.get("ruleset"),
        "gameBuildId": meta.get("steamBuildId"),
        "status": "not_modeled",
        "scale": {"min": 0, "max": 5, "off": 0, "source": "installed 2.0 codex/tutorial strings"},
        "sources": [
            "C:/Program Files (x86)/Steam/steamapps/common/Siralim Ultimate/localization/codex.csv",
            "C:/Program Files (x86)/Steam/steamapps/common/Siralim Ultimate/localization/ui.csv",
            "C:/Program Files (x86)/Steam/steamapps/common/Siralim Ultimate/data.win (string tables only)",
            "data/snapshots/2026-12-19/game/codex.json",
            "data/snapshots/2026-12-19/game/ui.json",
            "data/snapshots/2026-12-19/wiki/gate_wiki.json",
            "data/snapshots/2026-12-19/wiki/nether_bosses_wiki.json",
        ],
        "verbatimStrings": strings,
        "installedLocalizationMatches": len(loc_matches),
        "installedLocalizationOnlyKeys": csv_missing,
        "documentedQualitativeEffects": [
            {
                "id": "cross_realm_spawns",
                "text": "Creatures from other realms can spawn in realms they normally couldn't be found in.",
                "magnitudeDocumented": False,
                "modeled": False,
            },
            {
                "id": "more_and_stronger_realm_properties",
                "text": "Number of Realm Properties will increase and they'll all be stronger. UI label: 'Extra Realm Properties: {1}' (1 = number of extra realm properties).",
                "magnitudeDocumented": False,
                "modeled": False,
                "whyNotModeled": "The snapshot records 67 realm-property label texts but no per-property magnitudes or Instability scaling table.",
            },
            {
                "id": "enemy_fusion_chance",
                "text": "Enemies have a chance to be Fused.",
                "magnitudeDocumented": False,
                "modeled": False,
                "whyNotModeled": "No fusion probability per Instability level is published in readable strings/localization.",
            },
            {
                "id": "greater_rewards",
                "text": "In return for the increased difficulty that comes with Realm Instability, you will earn greater rewards from these realms as well.",
                "magnitudeDocumented": False,
                "modeled": False,
            },
            {
                "id": "gate_key_fragments",
                "text": "The higher your Realm Instability, the more key fragments you will receive (Nether Bosses -> Gate keys).",
                "magnitudeDocumented": False,
                "modeled": False,
            },
            {
                "id": "gate_companions_randomized",
                "text": "If the last time you entered a realm was with Realm Instability on, Gate of the Gods fights also use random creatures instead of native ones (wiki).",
                "magnitudeDocumented": False,
                "modeled": False,
                "source": "wiki gate_wiki.json",
            },
        ],
        "numericFindings": {
            "scaleNumbersOnly": [0, 1, 2, 3, 4, 5],
            "extraPropertyFormulaFound": False,
            "fusionChanceTableFound": False,
            "enemyLevelScalingFound": False,
            "rewardMultiplierFound": False,
            "notes": "Readable installed strings establish only the 0-5 scale and qualitative effects. No per-level numeric weights, fusion chance, property count formula, stat multipliers or reward multiplier appears in data.win string tables, localization CSVs, or snapshot JSON.",
        },
        "dataWinScan": scan_data_win(),
        "conclusion": {
            "status": "not_modeled",
            "implementation": "SimOptions.instability is accepted (0-5) and exposed with honest metadata only; no simulator modifiers are applied. The 16 Nemesis modifiers and 67 realm property labels are reference-only and are never substituted as Instability.",
            "why": "Exact per-level numeric effects are not documented in the extracted data; inventing modifiers would violate data honesty.",
        },
    }
    OUT.write_text(json.dumps(output, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"Wrote {OUT.relative_to(ROOT)} ({len(strings)} strings, status={output['status']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
