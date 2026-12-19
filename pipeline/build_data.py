"""Build the Siralim Atlas dataset from the committed snapshot.

Reads only files under data/snapshots/2026-12-19 and data/curated, and writes compact JSON
shards to public/data/. Run with: python pipeline/build_data.py
"""
from __future__ import annotations

import csv
import difflib
import json
import re
import sys
import unicodedata
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

from xlsx_reader import read_xlsx, rows_to_dicts

ROOT = Path(__file__).resolve().parent.parent
SNAP = ROOT / "data" / "snapshots" / "2026-12-19"
CURATED = ROOT / "data" / "curated"
OUT = ROOT / "public" / "data"
OUT.mkdir(parents=True, exist_ok=True)

CLASSES = ["Chaos", "Death", "Life", "Nature", "Sorcery"]


def load(path: Path):
    return json.loads(path.read_text(encoding="utf-8"))


def norm(s: str | None) -> str:
    return re.sub(r"\s+", " ", (s or "").strip()).lower()


def slugify(s: str) -> str:
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode("ascii")
    s = s.lower().replace("'", "").replace("’", "")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s or "unknown"


def clean_text(s: str | None) -> str:
    return re.sub(r"\s+", " ", (s or "").replace("\\n", "\n")).strip()


def parse_num(v, default=None):
    try:
        f = float(v)
        return int(f) if f.is_integer() else f
    except Exception:
        return default


# ---------------------------------------------------------------------------
# Sources
# ---------------------------------------------------------------------------
core = load(CURATED / "core.json")
reference_curated = load(CURATED / "reference.json")
SOURCE_LIST = core["meta"]["sources"]


def claim(kind, label, detail="", evidence="compendium-v2", confidence="community", **extra):
    c = {"kind": kind, "label": label, "evidence": evidence, "confidence": confidence}
    if detail:
        c["detail"] = detail
    for k, v in extra.items():
        if v not in (None, ""):
            c[k] = v
    return c


def unknown_claim(detail: str):
    return claim("unknown", "No verified source yet", detail, evidence="none", confidence="unknown")


def dedupe_claims(claims):
    seen = set()
    out = []
    for c in claims:
        key = (c.get("kind"), c.get("label"), c.get("location"), c.get("cost"))
        if key in seen:
            continue
        seen.add(key)
        out.append(c)
    return out


# ---------------------------------------------------------------------------
# Load raw snapshot tables
# ---------------------------------------------------------------------------
game_meta = load(SNAP / "game" / "_meta.json")
game = {p.stem: load(p) for p in (SNAP / "game").glob("*.json") if not p.name.startswith("_")}
tokens = load(SNAP / "structured" / "source_game" / "tokens.json")
idx = load(SNAP / "structured" / "index.json")
idx_records = idx["records"]

TOKEN_RE = re.compile(r"\{([^{}]+)\}")


def resolve_tokens(text: str | None) -> str:
    if not text:
        return ""

    def repl(m):
        key = m.group(1)
        if key in tokens:
            return tokens[key]
        raw = key.split("_")[-1]
        return raw.replace("_", " ").title()

    text = TOKEN_RE.sub(repl, text)
    # Strip inline icon/term markup tags such as [icons,1972], [slot_spell], [battle_attack],
    # [life_paladin_retribution] and [temporary]; the visible name follows the tag.
    text = re.sub(r"\[[A-Za-z0-9_,]+\]", "", text)
    return clean_text(text)


def local_name_desc(table: str, name_prefix: str, desc_prefix: str) -> dict[str, str]:
    src = game.get(table, {})
    out: dict[str, str] = {}
    for key, entry in src.items():
        if not key.startswith(name_prefix):
            continue
        suffix = key[len(name_prefix):]
        desc_entry = src.get(desc_prefix + suffix)
        if not desc_entry:
            continue
        name = norm(entry.get("english", ""))
        if name and name not in out:
            out[name] = resolve_tokens(desc_entry.get("english", ""))
    return out


local_trait_text = local_name_desc("traits", "L_TRAIT_NAME_", "L_TRAIT_DESC_")
local_spell_text = local_name_desc("spells", "L_SN_", "L_SD_")


def local_perk_text() -> dict[str, tuple[str, str]]:
    """Map normalized perk name -> (game key, resolved description) from game/perks.json."""
    src = game.get("perks", {})
    out: dict[str, tuple[str, str]] = {}
    for key, entry in src.items():
        if not key.startswith("L_P_") or key.endswith("_DESC"):
            continue
        desc_entry = src.get(key + "_DESC")
        if not desc_entry:
            continue
        name = norm(entry.get("english", ""))
        if not name or name in out:
            continue
        # Value placeholders like <5> or <2.5> render as the number inside the brackets.
        raw_desc = re.sub(r"<([^<>]+)>", r"\1", desc_entry.get("english", ""))
        # Drop appended status-tooltip expansions ({CONDDESC_*}) so the perk line stays concise.
        raw_desc = re.sub(r"\s*\{CONDDESC_[A-Z0-9_]+\}", "", raw_desc)
        out[name] = (key, resolve_tokens(raw_desc))
    return out


local_perks = local_perk_text()
game_ui = game.get("ui", {})

TEXT_MATCH_TRANSLATE = str.maketrans({"\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"'})


def text_matches(a: str | None, b: str | None) -> bool:
    """Compare resolved game text with a structured record's text (ignoring whitespace/quote glyphs)."""
    na = clean_text((a or "").translate(TEXT_MATCH_TRANSLATE))
    nb = clean_text((b or "").translate(TEXT_MATCH_TRANSLATE))
    return bool(na) and na == nb


def perk_compare_key(s: str) -> str:
    s = (s or "").lower().replace("(s)", "")
    s = re.sub(r"\d+s\b", lambda m: m.group(0)[:-1], s)
    s = re.sub(r"[^a-z0-9%]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def pick_perk_text(game_text: str, structured_text: str) -> tuple[str, str]:
    """Pick the verified 2.0 game text for a perk.

    Returns (text, confidence). The installed game string is canonical. Many Structured Compendium
    entries append a per-rank / "Maximum Bonus" scaling summary to the same wording; those are kept
    only when the remaining wording matches the game string closely (>= 0.92 similarity). Otherwise
    the game string wins, since the community record may describe an older patch.
    """
    structured_text = structured_text or ""
    if not game_text:
        return structured_text, "community"
    if text_matches(game_text, structured_text):
        return game_text, "verified"
    stripped = re.sub(r"\s*Maximum Bonus:.*$", "", structured_text)
    stripped = re.sub(r"\s+per rank", "", stripped, flags=re.I)
    if difflib.SequenceMatcher(None, perk_compare_key(game_text), perk_compare_key(stripped)).ratio() >= 0.92:
        return structured_text, "verified"
    return game_text, "verified"

comp = read_xlsx(SNAP / "compendium.xlsx")
sheet20_raw = read_xlsx(SNAP / "creatures20.xlsx")
sheet20_rows = []
for row in sheet20_raw.get("Sheet1", []):
    d = {chr(65 + i): (row.get(chr(65 + i), "") or "").strip() for i in range(9)}
    if norm(d["B"]) in ("creature", "") or (d["A"].lower() == "sprite" and d["B"].lower() == "creature"):
        continue
    if not d["B"]:
        continue
    sheet20_rows.append({
        "creature": d["B"], "class": d["C"], "trait_name": d["D"], "trait_description": d["E"],
        "race": d["F"], "material": d["G"], "realm": d["H"], "mastery_trait": d["I"],
    })
sheet20_by_name = {norm(r["creature"]): r for r in sheet20_rows if r["creature"] and r["creature"].lower() != "creature"}

traits_rows = rows_to_dicts(comp["Traits"], header_row=1, cols=6)
# header row 0 is a title row; row 1 is the real header. rows_to_dicts uses explicit header index.
traits_rows = [
    {"class": r.get("Class", ""), "family": r.get("Family", ""), "creature": r.get("Creature", ""),
     "trait_name": r.get("Trait Name", ""), "description": r.get("Trait Description", ""),
     "material": r.get("Material Name", "")}
    for r in traits_rows if r.get("Creature") or r.get("Trait Name")
]
spells_rows = rows_to_dicts(comp["Spells"], header_row=0, cols=4)
relics_rows = rows_to_dicts(comp["Relics"], header_row=0, cols=5)
cards_rows = rows_to_dicts(comp["Cards"], header_row=0, cols=5)
godshop_rows = []
for r in rows_to_dicts(comp["God Shops"], header_row=0, cols=6):
    godshop_rows.append({
        "god": r.get("God", ""), "tier": parse_num(r.get("Tier")), "item": r.get("Item", ""),
        "price": r.get("Price", ""), "type": r.get("Type", ""), "description": r.get("Description", ""),
    })
riddles = [r for r in rows_to_dicts(comp["Riddles"], header_row=0, cols=2) if r.get("God")]
avatars_ref = [r for r in rows_to_dicts(comp["Avatar Reference Sheet"], header_row=0, cols=5) if r.get("Avatar")]
favor_ranks = rows_to_dicts(comp["Favor Ranks"], header_row=0, cols=3)
blessings_rows = rows_to_dicts(comp["Blessings of the Gods"], header_row=0, cols=3)
realm_props_sheet = rows_to_dicts(comp["Realm Properties"], header_row=0, cols=4)
nemesis_sheet = rows_to_dicts(comp["Nemesis Modifiers"], header_row=0, cols=2)

api_creatures = list(csv.DictReader((SNAP / "api" / "creatures.csv").open(encoding="utf-8-sig", newline="")))
api_spells = list(csv.DictReader((SNAP / "api" / "spells.csv").open(encoding="utf-8-sig", newline="")))
api_creature_by_name = {norm(r["name"]): r for r in api_creatures}
api_spell_by_name = {norm(r["name"]): r for r in api_spells}
api_creature_aliases = {"abacus": "abacus mimic", "avaritia sin": "avarita sin", "bashcloak": "bashloack"}
# Rover API name typos that are really rows for Compendium creatures; never add as separate creatures.
API_ALIAS_TARGETS = set(api_creature_aliases.values())
# Compendium trait-name typos resolved to the canonical in-game / Structured Compendium name.
TRAIT_NAME_FIXES = {"scoundrel strike": "Scoundrel's Strike"}

def mat_key(s: str | None) -> str:
    """Normalize a material name, folding possessive apostrophes (Kraynaks' == Kraynaks's)."""
    s = re.sub(r"['’]s\b", "", (s or "").lower())
    return re.sub(r"[^a-z0-9]", "", s)


# Canonical trait-material names from the installed 2.0 game item strings (L_MAT_* keys).
game_materials_by_key: dict[str, str] = {}
for _key, _entry in game.get("items", {}).items():
    if _key.startswith("L_MAT_"):
        _name = (_entry.get("english") or "").strip()
        if _name:
            game_materials_by_key[mat_key(_name)] = _name


# Compendium material names that do not match the 2.0 game item strings by spelling alone.
GAME_MATERIAL_ALIASES = {
    "opalscenteye": "Opalescent Eye",
    "bersekersweat": "Berserker Sweat",
    "gloopidatorgel": "Gloopdiator Gel",
    "mathtextbook": "Mathematics Textbook",
    "neutralhivenetworkimplant": "Neural Hive Network Implant",
    "voltaticpelt": "Voltaic Pelt",
    "particleof8004": "Particle of B004",
    "fadedgarnet": "Fading Garnet",
    "tetsuoyakodon": "Armored Eggshell",
    "sigiloftheleeche": "Sigil of the Leech",
    "sigilofthesphinxe": "Sigil of the Sphinx",
}

# Nether Bosses are identified by their boss-script keys in the installed game files (L_D_NBOSS_*).
NETHER_BOSS_TOKENS = {
    m.group(1)
    for k in game.get("bosses", {})
    if (m := re.match(r"L_D_NBOSS_([A-Z0-9]+?)(?:_\d+|_LOOP|_END)?$", k))
}
NETHER_BOSS_NAME_ALIASES = {
    "aspect of meraxis": "ASPECTS", "blacksmith ianne": "IANNE",
    "inner darkness": "SHADOWS", "judgement and mercy": "JUDGMENTANDMERCY",
}


def is_nether_boss(name: str) -> bool:
    token = re.sub(r"[^A-Z0-9]", "", (name or "").upper())
    return token in NETHER_BOSS_TOKENS or NETHER_BOSS_NAME_ALIASES.get(norm(name)) in NETHER_BOSS_TOKENS


def resolve_material_name(comp_name: str, sheet_name: str = "") -> str:
    """Pick the canonical 2.0 material name. Returns '' when the source says no material exists."""
    for candidate in (sheet_name, comp_name):
        if not candidate or not candidate.strip():
            continue
        if norm(candidate) == "no material exists":
            return ""
        key = mat_key(candidate)
        if key in game_materials_by_key:
            return game_materials_by_key[key]
        if key in GAME_MATERIAL_ALIASES:
            return GAME_MATERIAL_ALIASES[key]
    # Not present in the 2.0 game item strings: keep the Compendium spelling (e.g. legacy boss items).
    for candidate in (sheet_name, comp_name):
        if candidate and candidate.strip() and norm(candidate) != "no material exists":
            return candidate.strip()
    return ""


def canonical_material_name(name: str) -> str:
    return resolve_material_name(name)

# Structured index lookups
idx_traits_by_name = {norm(r["name"]): r for r in idx_records if r["type"] == "traits"}
idx_spells_by_name = {norm(r["name"]): r for r in idx_records if r["type"] == "spells"}
idx_specs_by_name = {norm(r["name"]): r for r in idx_records if r["type"] == "specs"}
idx_perks = [r for r in idx_records if r["type"] == "perks"]
idx_cards = [r for r in idx_records if r["type"] == "cards"]
idx_relics = [r for r in idx_records if r["type"] == "relics"]
status_kind = {norm(s["name"]): s["kind"] for s in idx.get("statuses", [])}

# God shop indexing
mana_by_item = defaultdict(list)
traitmat_by_item = defaultdict(list)
inscription_by_item = defaultdict(list)
craftmat_by_item = defaultdict(list)
for row in godshop_rows:
    key = norm(row["item"])
    if row["type"] == "Mana":
        mana_by_item[key].append(row)
    elif row["type"] == "Trait":
        traitmat_by_item[mat_key(row["item"])].append(row)
    elif row["type"] == "Inscription":
        inscription_by_item[key].append(row)
    elif row["type"] == "Crafting Material":
        craftmat_by_item[key].append(row)

# ---------------------------------------------------------------------------
# Realm classification
# ---------------------------------------------------------------------------
KNOWN_REALMS = {
    "Refuge of the Magi", "Faraway Enclave", "Torture Chamber", "The Barrens", "Cutthroat Jungle",
    "Bastion of the Void", "Sanctum Umbra", "Azure Dream", "Titan's Wound", "Eternity's End",
    "Frostbite Caverns", "Temple of Lies", "Great Pandemonium", "Kingdom of Heretics", "Blood Grove",
    "The Swamplands", "Arachnid Nest", "Unsullied Meadows", "Where the Dead Ships Dwell",
    "Caustic Reactor", "Path of the Damned", "Land of Breath & Balance",
    "Land of Breath and Balance", "Forgotten Lab", "Gambler's Hive", "Damarel", "Amalgam Gardens",
    "Fae Lands", "Astral Gallery", "Overgrown Temple", "Sea Blood Grove", "Forbidden Depths",
    "Sanctum Imbra", "Frostbite Cavern",
}
REALM_ALIASES = {
    "Frostbite Cavern": "Frostbite Caverns",
    "Sanctum Imbra": "Sanctum Umbra",
    "Land of Breath & Balance": "Land of Breath and Balance",
}


def classify_source_token(token: str) -> list[dict]:
    """Turn a token from a source string into acquisition claims."""
    t = token.strip()
    if not t or t.lower() == "unknown":
        return []
    # Gate of the Gods is a special god-challenge feature, not a wild realm.
    if t == "Gate of the Gods":
        return [claim(
            "gotg", "Gate of the Gods — god challenge",
            "Challenge this god at the Gate of the Gods (unlocked by defeating each Nether Boss). Winning grants 10% of that god's Mana per difficulty; at 100% Mana you can summon the Avatar. (Game Codex: Gate of the Gods.)",
            evidence="game-files", confidence="verified", location="Gate of the Gods",
            prerequisites="Unlock the Gate of the Gods and obtain a Gate of the Gods Key",
        )]
    if t in KNOWN_REALMS:
        realm = REALM_ALIASES.get(t, t)
        return [claim("realm", f"Wild encounter — {realm}", f"Can spawn in {realm}.", evidence="rover-api")]
    if t == "Otherworld Portal":
        return [claim("exotic", "Otherworld Portal", "Starting at Realm Depth 30, Otherworld Portals sometimes appear in realms and lead to an Exotic creature's lair. Defeating it grants Mana to summon the Exotic plus Stardust (spendable at Nethermancer Ned for any Exotic).", evidence="game-files", confidence="verified", prerequisites="Reach Realm Depth 30")]
    if t.endswith("Guild"):
        return [claim("guild", t, f"Sold by the {t} shop once Guilds are unlocked in the post-game. See Reference → Guilds.", evidence="rover-api", prerequisites="Unlock Guilds in the post-game")]
    if t.endswith("God Shop"):
        god = t[: -len(" God Shop")]
        return [claim("godShop", f"{god} God Shop", f"Offered at the {god} God Shop. See the specific offer below when listed.", evidence="rover-api", location=f"{god} God Shop")]
    if t == "Arena Shop":
        return [claim("arena", "Arena Shop", "Purchased from the Arena Shop with Glory.", evidence="rover-api")]
    if t == "Gambling Dwarf Shop":
        return [claim("special", "Gambling Dwarves", "Related to the Gambling Dwarves side activity.", evidence="rover-api")]
    if t == "Rare Encounter":
        return [claim("special", "Rare Encounter", "Spawns as a rare encounter in realms.", evidence="rover-api")]
    if t == "Nether Realms":
        return [claim("special", "Nether Realms", "Encountered through Nether Realms portals.", evidence="rover-api")]
    if t == "Treasure Golems":
        return [claim("special", "Treasure Golems", "Obtained through the Treasure Golem rare encounter.", evidence="rover-api")]
    if t == "Other":
        return []
    # Prose source or special condition; keep it visible as documented by the community source.
    return [claim("special", t, "Listed as a source for this creature in the Rover API creature data.", evidence="rover-api")]


def god_shop_claim(row: dict, item_type: str) -> dict:
    desc = row["description"]
    tier = row["tier"]
    label = f"{row['god']} God Shop — {row['item']}"
    return claim(
        "godShop", label, desc, evidence="compendium-v2", location=f"{row['god']} God Shop",
        cost=f"Favor Tier {tier}; listed price {row['price']}",
        prerequisites=f"Unlock {row['god']} God Shop tier {tier} through Favor.",
    )


# Extra documented sources that the Rover API / Compendium do not carry (wiki specialization pages).
CREATURE_EXTRA_CLAIMS: dict[str, list[dict]] = {
    "benthic guardian": [claim(
        "starter", "Mermaid starting creature",
        "Benthic Guardian is the Mermaid specialization's primary starting creature. Start a new game as Mermaid (or unlock Mermaid) to obtain it.",
        evidence="wiki", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Mermaid",
        prerequisites="Choose Mermaid as your starting specialization",
    )],
    "pearlescent denizen": [claim(
        "starter", "Mermaid secondary starting creature",
        "After the tutorial battle with Everett, Pearlescent Denizen is unlocked as the Mermaid specialization's secondary starting creature.",
        evidence="wiki", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Mermaid",
        prerequisites="Choose Mermaid as your starting specialization",
    )],
}


def build_creature_acquisition(name: str, race: str, api_row: dict | None, sheet_row: dict | None) -> list[dict]:
    claims: list[dict] = []
    seen_realms = set()
    tokens_list: list[str] = []
    if api_row and api_row.get("sources"):
        tokens_list = [x.strip() for x in api_row["sources"].split(",") if x.strip()]
    for tok in tokens_list:
        for c in classify_source_token(tok):
            if c["kind"] == "realm":
                key = c["label"]
                if key in seen_realms:
                    continue
                seen_realms.add(key)
            claims.append(c)
    # 2.0 Creatures sheet realm
    if sheet_row:
        realm_val = sheet_row.get("realm", "").strip()
        if realm_val and realm_val.upper() not in ("N/A", "NA", "NONE", "UNKNOWN"):
            for realm in re.split(r"\s*(?:,|/|\band\b)\s*", realm_val):
                realm = realm.strip()
                if not realm:
                    continue
                label = f"Wild encounter — {realm}"
                if label in seen_realms:
                    continue
                # If an API realm with the same base name exists, skip duplicate
                if any(label.lower().replace("iver", "").replace("ern", "").replace("s", "") in x.lower() for x in seen_realms):
                    continue
                seen_realms.add(label)
                claims.append(claim("realm", label, f"Listed as a habitat for this 2.0 creature.", evidence="creatures20-sheet"))
    # God shop mana offer (more specific than the API "X God Shop" token)
    for row in mana_by_item.get(norm(name), []):
        claims.append(god_shop_claim(row, "Mana"))
    # Godspawn share the "Gate of the Gods" API token but are obtained through Godspawn projects.
    if norm(race) == "godspawn":
        claims = [c for c in claims if c["kind"] != "gotg"]
        claims.append(claim(
            "gotg", "Gate of the Gods — Godspawn project",
            "Godspawn do not roam realms; each is obtained one at a time through a Godspawn project that requires buying their Heart from their parent god (wiki: Godspawn). The Rover API lists Gate of the Gods as the source.",
            evidence="wiki", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Godspawn",
            prerequisites="Unlock the Gate of the Gods; buy the Godspawn's Heart from its parent god",
        ))
    # Exotics
    if norm(race) == "exotic" or norm(name) in ("puffergryph",):
        if not any(c["kind"] == "exotic" for c in claims):
            claims.append(claim("exotic", "Otherworld Portal", "Starting at Realm Depth 30, Otherworld Portals sometimes appear in realms and lead to an Exotic creature's lair. Defeating it grants Mana to summon the Exotic plus Stardust (spendable at Nethermancer Ned for any Exotic).", evidence="game-files", confidence="verified", prerequisites="Reach Realm Depth 30"))
        claims.append(claim("stardust", "Nethermancer Ned — Stardust purchase", "2.0: Exotics drop Stardust. Nethermancer Ned sells any Exotic creature for 10,000 Stardust.", cost="10,000 Stardust", evidence="wiki", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Exotic", confidence="community"))
    for extra in CREATURE_EXTRA_CLAIMS.get(norm(name), []):
        claims.append(extra)
    claims = dedupe_claims(claims)
    if not claims:
        if is_nether_boss(name):
            detail = f"{name} is a Nether Boss (fought via Nether Realms; identified by its boss script in the installed 2.0 game files). No specific depth or unlock condition for this boss is recorded in our sources yet — check its Codex entry in-game."
        else:
            detail = f"{name} appears in the 2.0 creature data as a special or boss creature, but no standard habitat or unlock method is recorded in our sources. Check its Codex entry in-game."
        claims.append(unknown_claim(detail))
    return claims


# ---------------------------------------------------------------------------
# Traits + Materials
# ---------------------------------------------------------------------------
DOES_NOT_STACK_RE = re.compile(
    r"does not stack|doesn't stack"
    r"|does not work if any of your other|does not work if another creature has this trait"
    r"|will not activate if another|does not activate if another"
    r"|does not work with creatures (?:that|who) also have this trait|does not work on creatures that also have this trait"
    r"|does not benefit from creatures that also have this trait|does not heal creatures that also have this trait"
    r"|does not affect other creatures with the same trait|does not stack with creatures"
    r"|does not activate if (?:more than one|the attacking)|ignored if .*?(?:ally|creature) has the same trait"
    r"|ignores other creatures with this same trait|only activates if none of your other creatures have it"
    r"|can only have one|only one of these traits",
    re.I,
)
TAG_KEYS = ["triggers", "verbs", "targets", "conditions", "qualifiers", "statusInteractions", "families", "equip", "markers"]


def compact_tags(rec: dict | None) -> dict:
    if not rec:
        return {}
    facets = rec.get("facets", {}) or {}
    out = {}
    for k in TAG_KEYS:
        if facets.get(k):
            out[k] = facets[k]
    return out


# Material registry built first (needs owner/trait)
material_index: dict[str, dict] = {}


def get_material(name: str, creature: str, trait_name: str, trait_id: str) -> dict | None:
    name = (name or "").strip()
    if not name or norm(name) == "no material exists":
        return None
    mid = f"material:{slugify(name)}"
    if mid not in material_index:
        material_index[mid] = {
            "id": mid, "name": name, "owners": [], "traits": [], "acquisition": [], "searchBlob": "",
        }
    mat = material_index[mid]
    # "Mastery Trait" and "Backer Trait" are placeholder rows, not targetable creatures.
    if creature and creature not in ("Mastery Trait", "Backer Trait") and creature not in mat["owners"]:
        mat["owners"].append(creature)
    if trait_name not in mat["traits"]:
        mat["traits"].append(trait_name)
    return mat


# Compose traits (all rows, including Mastery/Backer placeholder traits)
traits_out: list[dict] = []
trait_by_name: dict[str, dict] = {}
for row in traits_rows:
    tname_raw = row["trait_name"].strip()
    if not tname_raw:
        continue
    tname = TRAIT_NAME_FIXES.get(norm(tname_raw), tname_raw)
    rec = idx_traits_by_name.get(norm(tname))
    tid = rec["id"] if rec else f"trait:{slugify(tname)}"
    local_text = local_trait_text.get(norm(tname))
    text = local_text or clean_text(row["description"])
    # Prefer the 2.0 Creatures sheet's material for new creatures (the Compendium Traits tab has
    # a few copy errors there), then canonicalize against the installed 2.0 game item names.
    sheet_row = sheet20_by_name.get(norm(row["creature"]))
    material_name = resolve_material_name(row["material"], sheet_row["material"] if sheet_row else "")
    mat = get_material(material_name, row["creature"], tname, tid)
    trait = {
        "id": tid,
        "name": rec["name"] if rec else tname,
        "text": text,
        "textConfidence": "verified" if local_text else "community",
        "class": row["class"].strip() if row["class"].strip() in CLASSES else "",
        "family": row["family"].strip(),
        "creature": row["creature"].strip(),
        "materialName": material_name,
        "materialId": mat["id"] if mat else "",
        "slots": rec.get("slots", []) if rec else [],
        "doesNotStack": bool(DOES_NOT_STACK_RE.search(text)),
        "tags": compact_tags(rec),
        "acquisition": [],
    }
    traits_out.append(trait)
    if norm(tname) not in trait_by_name:
        trait_by_name[norm(tname)] = trait

# Add traits that exist in the structured index or the 2.0 game strings but are not in the compendium sheet
comp_trait_names = set(trait_by_name.keys())
for rec in idx_traits_by_name.values():
    if norm(rec["name"]) not in comp_trait_names:
        meta = rec.get("meta", {})
        local_text = local_trait_text.get(norm(rec["name"]))
        material_name = canonical_material_name(meta.get("material", ""))
        trait = {
            "id": rec["id"], "name": rec["name"], "text": local_text or rec["text"],
            "textConfidence": "verified" if local_text else "community",
            "class": meta.get("class", "") if meta.get("class") in CLASSES else "",
            "family": meta.get("family", ""), "creature": meta.get("creature", ""),
            "materialName": material_name, "materialId": "", "slots": rec.get("slots", []),
            "doesNotStack": bool(DOES_NOT_STACK_RE.search(local_text or rec["text"])),
            "tags": compact_tags(rec), "acquisition": [],
        }
        if trait["materialName"]:
            mat = get_material(trait["materialName"], trait["creature"], trait["name"], trait["id"])
            trait["materialId"] = mat["id"] if mat else ""
        traits_out.append(trait)
        trait_by_name[norm(rec["name"])] = trait
        comp_trait_names.add(norm(rec["name"]))

# Build material acquisition, then trait acquisition
for mat in material_index.values():
    claims: list[dict] = []
    for row in traitmat_by_item.get(mat_key(mat["name"]), []):
        claims.append(god_shop_claim(row, "Trait"))
    if mat["owners"]:
        owner = mat["owners"][0]
        claims.append(claim(
            "mission", f"Assassination Mission — target {owner}",
            "Assassination missions grant the trait material of the targeted creature. Assassination for a creature unlocks at Knowledge Rank S (>10,000 Knowledge); special boss/NPC traits may not be targetable.",
            evidence="wiki", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Creatures", prerequisites="Unlock Missions (Projects); reach Knowledge Rank S for the target creature",
        ))
    else:
        claims.append(unknown_claim(
            "This material belongs to a Rodian Mastery, Backer, or special boss trait. No standard creature, shop, or mission target is documented for it in our sources; verify how to obtain it in-game. Its use in the Artifact Trait Slot is still documented below."
        ))
    claims.append(claim(
        "traitSlot", "Blacksmith — Trait Slot",
        "Socket this material into an Artifact's Trait Slot at the Blacksmith to grant that trait as an extra trait. Unsocketing destroys the material.",
        evidence="game-files", confidence="verified",
    ))
    mat["acquisition"] = dedupe_claims(claims)
    mat["searchBlob"] = " ".join([mat["name"], *mat["owners"], *mat["traits"]])

for trait in traits_out:
    claims: list[dict] = []
    owner = trait["creature"]
    if trait["family"] == "Rodian Master" or owner == "Mastery Trait":
        claims.append(claim("special", "Rodian Creature Master mastery trait", "One of the Rodian Creature Master mastery traits (one per family). See the Rodian Masters in the Codex / Reference.", evidence="compendium-v2", confidence="community"))
    elif owner == "Backer Trait":
        claims.append(claim("special", "Backer / boss trait", "A Backer or special boss trait from the Compendium. Not tied to a normal summonable creature; treat its acquisition as special/unknown unless listed on a creature.", evidence="compendium-v2", confidence="community"))
    elif owner:
        claims.append(claim("innate", f"Innate trait of {owner}", f"Obtain {owner}; its innate trait is {trait['name']}.", evidence="compendium-v2"))
        claims.append(claim("fusion", "Fused trait", f"Fuse a creature with {trait['name']} as the secondary parent into your primary creature. The partner's innate trait becomes the Fused trait.", evidence="game-files", confidence="verified"))
    mat = material_index.get(trait.get("materialId", ""))
    if mat:
        claims.append(claim("traitSlot", f"Artifact Trait Slot — material: {mat['name']}", f"Socket {mat['name']} into the Artifact Trait Slot to grant {trait['name']}. Material sources are listed below.", evidence="game-files", confidence="verified"))
        for mc in mat["acquisition"]:
            if mc["kind"] == "traitSlot":
                continue
            c2 = dict(mc)
            c2["label"] = f"{mat['name']}: {mc['label']}"
            claims.append(c2)
    claims.append(claim("nether", "Random Nether Stone trait roll", "Nether Stones can roll a random extra trait (up to 3). This is a random roll and cannot be targeted, so use it only as a bonus plan.", evidence="wiki", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Nether_Stones"))
    trait["acquisition"] = dedupe_claims(claims)

materials_out = sorted(material_index.values(), key=lambda m: m["name"].lower())

# ---------------------------------------------------------------------------
# Creatures
# ---------------------------------------------------------------------------
# One creature per name (prefer first non-placeholder trait row)
creature_rows_by_name: dict[str, dict] = {}
for row in traits_rows:
    c = row["creature"].strip()
    if not c or c in ("Mastery Trait", "Backer Trait"):
        continue
    if norm(c) not in creature_rows_by_name:
        creature_rows_by_name[norm(c)] = row

# sheet20 realm for base-game rows too: the 2.0 sheet only lists new creatures; map it anyway.
creatures_out: list[dict] = []
for cname_norm, row in creature_rows_by_name.items():
    cname = row["creature"].strip()
    api_key = api_creature_aliases.get(cname_norm, cname_norm)
    api_row = api_creature_by_name.get(api_key) or api_creature_by_name.get(cname_norm)
    sheet_row = sheet20_by_name.get(cname_norm)
    trait = trait_by_name.get(norm(row["trait_name"]))
    klass = ""
    race = ""
    base_stats = None
    sprite = None
    if api_row:
        race = api_row.get("race", "").strip()
        klass = api_row.get("klass", "").strip()
        try:
            stats = {
                "health": int(api_row["health"]), "attack": int(api_row["attack"]),
                "intelligence": int(api_row["intelligence"]), "defense": int(api_row["defense"]),
                "speed": int(api_row["speed"]), "total": int(api_row["total"]),
            }
            base_stats = stats
        except Exception:
            base_stats = None
        sprite_file = (api_row.get("battle_sprite") or "").strip()
        if sprite_file:
            sprite = f"sprites/{sprite_file}"
    if sheet_row:
        if sheet_row["race"] and not race:
            race = sheet_row["race"]
        if sheet_row["class"] and not klass:
            klass = sheet_row["class"]
    if not race:
        race = row["family"].strip()
    if not klass or klass not in CLASSES:
        klass = row["class"].strip() if row["class"].strip() in CLASSES else klass or ""
    is_new = sheet_row is not None
    acquisition = build_creature_acquisition(cname, race, api_row, sheet_row)
    creature = {
        "id": f"creature:{slugify(cname)}",
        "name": cname,
        "family": row["family"].strip(),
        "race": race,
        "klass": klass,
        "baseStats": base_stats,
        "traitName": trait["name"] if trait else row["trait_name"].strip(),
        "traitId": trait["id"] if trait else "",
        "materialName": trait["materialName"] if trait else resolve_material_name(row["material"]),
        "materialId": trait["materialId"] if trait else "",
        "sprite": sprite,
        "isNew2_0": is_new,
        "masteryTrait": sheet_row["mastery_trait"] if sheet_row else "",
        "acquisition": acquisition,
        "hasStats": base_stats is not None,
    }
    creatures_out.append(creature)

creatures_out.sort(key=lambda c: c["name"].lower())

# Add creature names that exist in the API but not in the compendium sheet (if any useful)
creature_name_set = {norm(c["name"]) for c in creatures_out}
for api_row in api_creatures:
    n = norm(api_row["name"])
    if n in creature_name_set or n in API_ALIAS_TARGETS:
        continue
    trait = trait_by_name.get(norm(api_row.get("trait", "")))
    if not trait:
        continue
    stats = None
    try:
        stats = {k: int(api_row[k]) for k in ("health", "attack", "intelligence", "defense", "speed", "total")}
    except Exception:
        pass
    mat = material_index.get(trait.get("materialId", ""))
    creatures_out.append({
        "id": f"creature:{slugify(api_row['name'])}", "name": api_row["name"], "family": api_row.get("race", ""),
        "race": api_row.get("race", ""), "klass": api_row.get("klass", ""), "baseStats": stats,
        "traitName": trait["name"], "traitId": trait["id"], "materialName": mat["name"] if mat else "",
        "materialId": mat["id"] if mat else "", "sprite": f"sprites/{api_row['battle_sprite']}" if api_row.get("battle_sprite") else None,
        "isNew2_0": False, "masteryTrait": "", "acquisition": build_creature_acquisition(api_row["name"], api_row.get("race", ""), api_row, None),
        "hasStats": stats is not None,
    })
creatures_out.sort(key=lambda c: c["name"].lower())

# ---------------------------------------------------------------------------
# Spells
# ---------------------------------------------------------------------------
SPELL_SOURCE_GUILD_HINT = "Sold by this class Guild once Guilds are unlocked in the post-game. Guild stock is tied to Guild rank."
SPELLSOURCE_DEFAULT = "Found in treasure chests and Inscription Obelisks in realms; each inscription is a permanent crafting recipe used at Rhea the Enchanter."


def spell_acqui_for_source(raw: str | None, name: str) -> list[dict]:
    raw = (raw or "").strip()
    claims: list[dict] = []
    if not raw:
        return claims
    if raw.startswith("Standard Spell"):
        claims.append(claim("inscription", "Standard inscription", SPELLSOURCE_DEFAULT + " In the late game they can also come from False Gods.", evidence="wiki", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Spell_Gems"))
        if "Backer" in raw:
            claims[0]["detail"] += " Marked as a Backer spell in the Rover API."
        return claims
    if raw == "Starter Spell":
        return [claim("starter", "Starter spell", "Granted as one of the starting spells for certain specializations. See the Rover API notes.", evidence="rover-api")]
    if raw == "Arena Shop":
        return [claim("arena", "Arena Shop", "Purchase the inscription from the Arena Shop using Glory.", evidence="rover-api")]
    if raw == "Gambling Dwarves":
        return [claim("special", "Gambling Dwarves", "Obtained from the Gambling Dwarves side activity (random).", evidence="rover-api")]
    if raw in ("Spellweaver", "Rune Knight"):
        return [claim("special", f"{raw} unique Ethereal spell", f"Unique Ethereal spell tied to the {raw} specialization. Ethereal spells have no inscription, cannot be crafted, and are only cast from Ethereal Spell Gems granted by the specialization (wiki: Spell Gems); the Rover API lists {raw} as the source.", evidence="rover-api", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Spell_Gems")]
    if "False Gods" in raw:
        m = re.search(r"False Gods \((.+)\)", raw)
        who = m.group(1) if m else raw
        return [claim("falseGod", f"False God bounty — {who}", "Inscription obtained from this False God's bounty/reward pool (Guilds, post-game).", evidence="rover-api", prerequisites="Unlock Guilds and take the bounty")]
    if raw.startswith("Avatar of "):
        return [claim("special", raw, "Ultimate Spell tied to this Avatar. Ultimate Spells come from Avatar/Godspawn sources rather than standard inscriptions.", evidence="rover-api")]
    if raw.startswith("Gambling"):
        return [claim("special", raw, f"Listed source: {raw}.", evidence="rover-api")]
    # Split combos like "Anneltha Shop + Nature Guild"
    parts = [p.strip() for p in raw.split("+") if p.strip()]
    for part in parts:
        if part.endswith(" Guild"):
            claims.append(claim("guild", f"{part} shop", SPELL_SOURCE_GUILD_HINT, evidence="rover-api", prerequisites="Unlock Guilds in the post-game"))
        elif part.endswith("Shop"):
            shop_name = part[: -len(" Shop")].strip()
            # Match known God Shop inscriptions for this spell, even if shop name differs.
            matched = False
            for row in inscription_by_item.get(norm(name), []):
                claims.append(god_shop_claim(row, "Inscription"))
                matched = True
            if not matched:
                claims.append(claim("shop", raw, f"Sold by {part}. Exact Favor tier/price is not recorded in the God Shops sheet for this spell.", evidence="rover-api"))
        else:
            claims.append(claim("special", raw, f"Listed source: {raw}.", evidence="rover-api"))
    return claims


spells_out: list[dict] = []
matched_api_names: set[str] = set()
matched_comp_names: set[str] = set()

# The Compendium 2.0 Spells tab has a few name typos / omitted class suffixes that the
# installed 2.0 game strings resolve. Map those to the canonical in-game names.
SPELL_NAME_FIXES = {
    "chaos channelling": "Chaos Channeling",
    "flame strike": "Flamestrike",
    "iceicle rain": "Icicle Rain",
    "ignus fatuus": "Ignis Fatuus",
    "prismatic channelling": "Prismatic Channeling",
    "usery": "Usury",
    "villify": "Vilify",
    "whitchcraft": "Witchcraft",
}

for row in spells_rows:
    orig_name = row.get("Spell Name", "").strip()
    if not orig_name:
        continue
    klass_row = (row.get("Class") or "").strip()
    if norm(orig_name) == "colorwave":
        name = f"Colorwave ({klass_row})"
    else:
        name = SPELL_NAME_FIXES.get(norm(orig_name), orig_name)
    n = norm(name)
    matched_comp_names.add(norm(orig_name))
    matched_comp_names.add(n)
    rec = idx_spells_by_name.get(n) or idx_spells_by_name.get(norm(orig_name))
    api_row = api_spell_by_name.get(n) or api_spell_by_name.get(norm(orig_name))
    if api_row:
        matched_api_names.add(norm(api_row["name"]))
    local_text = local_spell_text.get(n) or local_spell_text.get(norm(orig_name))
    text = local_text or (rec["text"] if rec else clean_text(row.get("Spell Description", "")))
    klass = (klass_row or (rec["meta"].get("class") if rec else "") or (api_row and api_row.get("klass")) or "").strip()
    charges = parse_num(row.get("Charges"))
    if charges is None and rec:
        charges = rec.get("meta", {}).get("charges")
    if charges is None and api_row:
        charges = parse_num(api_row.get("charges"))
    claims = spell_acqui_for_source(api_row.get("source") if api_row else None, name)
    # Always add exact God Shop inscription offers if present and not already included
    for grow in inscription_by_item.get(n, []):
        claims.append(god_shop_claim(grow, "Inscription"))
    claims = dedupe_claims(claims)
    if not claims:
        claims = [unknown_claim(
            "This spell is in the 2.0 data, but its specific inscription source is not documented in our sources yet. Standard inscriptions come from realm treasure/obelisks, Gods, the Arena, or False Gods; unique spells are granted by specializations or Avatars."
        )]
    display_name = rec["name"] if rec else name
    spells_out.append({
        "id": rec["id"] if rec else f"spell:{slugify(name)}",
        "name": display_name,
        "text": text,
        "textConfidence": "verified" if local_text else "community",
        "klass": klass,
        "charges": charges,
        "isNew2_0": api_row is None,
        "tags": compact_tags(rec),
        "acquisition": claims,
    })

# Add API-only spells that are not represented in the Compendium Spells tab at all.
# Only keep those whose name actually exists in the captured 2.0 game strings (e.g. Overheat);
# stale 1.1.1 names that vanished from 2.0 are not added as separate entries.
for api_row in api_spells:
    n = norm(api_row["name"])
    if n in matched_api_names or n in matched_comp_names:
        continue
    base = re.sub(r"\s*\([A-Za-z]+\)$", "", api_row["name"]).strip()
    if norm(base) in matched_comp_names or norm(api_row["name"]) in matched_comp_names:
        continue
    local_text = local_spell_text.get(n)
    if not local_text:
        continue
    claims = spell_acqui_for_source(api_row.get("source"), api_row["name"])
    claims = dedupe_claims(claims) or [unknown_claim("Found in the 2.0 game strings and Rover API; no verified 2.0 source yet.")]
    spells_out.append({
        "id": f"spell:{slugify(api_row['name'])}", "name": api_row["name"],
        "text": local_text,
        "textConfidence": "verified",
        "klass": api_row.get("klass", "").strip(), "charges": parse_num(api_row.get("charges")),
        "isNew2_0": False, "tags": {}, "acquisition": claims, "apiOnly": True,
    })
spells_out.sort(key=lambda s: s["name"].lower())

# ---------------------------------------------------------------------------
# Specializations + Perks
# ---------------------------------------------------------------------------
NEW_SPEC_PERKS = {
    "Antiquarian": [
        "Abandoned Altar", "Ancient Synchronicity", "Archaic Warspear", "Bygone Enhancement", "Corrupted Warhammer",
        "Derelict Blockade", "Epigraphy", "Forgotten Blessing", "Forsaken Wonder", "Fossilized Shield",
        "Idolatry", "Last of the Ancients", "Primeval Spellblade", "Primordial Curse", "Timeworn Attunement",
        "Divine Dualwield",
    ],
    "Mermaid": [
        "Bountiful Seas", "Happy As A Clam", "High Tide", "Hums Of Encouragement", "Impenetrable Shell",
        "Kill 'Em With Kindness", "Low Tide", "Mermaid's Embrace", "Pearl Keeper", "Refractive Shell",
        "Rising Tide Raises All Boats", "Slam Shut", "So Happy I Could Die", "Taste For Treasure",
        "Welcome Gift", "Jubilation",
    ],
    "Mesmerist": [
        "Anagnorisis", "Beyond The Veil", "Confident Facade", "Displacement", "Dream Eater", "Escamotage",
        "Fractionation", "Gestalt Intelligence", "Oneirophrenia", "Psychometry", "Pusillanimity", "Scapegoat",
        "Sensory Deprivation", "Superstition", "Traumatism", "Alveary",
    ],
}
NEW_SPEC_PERK_LOOKUP = {norm(name): spec for spec, names in NEW_SPEC_PERKS.items() for name in names}
# The wiki specialization pages mark these as Ascension perks (1 point, cannot be Anointments).
NEW_SPEC_ASCENSION = {norm("Divine Dualwield"), norm("Jubilation"), norm("Alveary")}
ANOINTMENT_EXCLUSIONS = {norm(x) for x in core["anointmentRules"]["excludedPerks"]}
# Non-Ascension perks that are still not Anointment-eligible (Royal's Master of All).
NON_ANOINTMENT_PERKS = {norm(x) for x in core["anointmentRules"].get("nonAnointmentPerks", [])}
PATCH_URL = "https://www.thylacinestudios.com/blog/siralim-ultimate-2-0-patch-notes"

specs_raw = [r for r in idx_records if r["type"] == "specs"]
spec_by_name: dict[str, dict] = {}
specs_out: list[dict] = []

# Local project texts for unlock descriptions
project_desc = {k: resolve_tokens(v.get("english", "")) for k, v in game.get("projects", {}).items() if k.startswith("L_PROJD_SPECIALIZATION_")}


def spec_unlock_key(spec_name: str) -> str:
    key = "L_PROJD_SPECIALIZATION_" + re.sub(r"[^A-Z0-9]+", "_", spec_name.upper()).strip("_")
    return key


for rec in specs_raw:
    name = rec["name"]
    unlock_key = spec_unlock_key(name)
    unlock_desc = project_desc.get(unlock_key, "")
    # Some keys don't line up perfectly (e.g. T'Mere etc. not specs); clean token residue.
    unlock_desc = re.sub(r"\s+\d+\s*$", "", unlock_desc).strip()
    unlock_desc = re.sub(r"\s+\d+\s*$", "", unlock_desc).strip()
    # Keep the first paragraph only, before the boilerplate "After completing..."
    claims: list[dict] = []
    # Requirements that are NOT in the installed game's project text come from community/official
    # sources and get their own claim with matching evidence.
    extra_req = ""
    extra_evidence = "wiki"
    extra_conf = "community"
    extra_url = ""
    lower_name = name.lower()
    if lower_name == "antiquarian":
        extra_req = "Requires at least 10 Relics awakened at the Reliquary before the project becomes available (wiki: Antiquarian)."
        extra_url = "https://siralimultimate.wiki.gg/wiki/Antiquarian"
    elif lower_name == "royal":
        extra_req = "Requires all other specializations unlocked and at least one Anointment owned before the project can be started (official 2.0 patch notes)."
        extra_evidence, extra_conf, extra_url = "patch-2.0", "official", PATCH_URL
    elif lower_name == "fanatic":
        extra_req = "Requires an Avatar creature in your party when speaking to Everett to start the project, unless Fanatic was your starting specialization (wiki: Fanatic)."
        extra_url = "https://siralimultimate.wiki.gg/wiki/Fanatic"
    if lower_name == "royal":
        claims.append(claim("starter", "Starting specialization — Royal Mode only", "Royal can be chosen as a starting specialization only through the Royal Mode New Game option (starter creatures: Legion and Nguruvilu). In a normal game it is unlocked after every other specialization.", evidence="patch-2.0", confidence="official", evidenceUrl=PATCH_URL))
    elif lower_name != "antiquarian":
        claims.append(claim("starter", "Starting specialization", "2.0 lets you start a new game with any specialization except Antiquarian. Every specialization now starts with a unique primary and secondary creature and a unique starting spell recipe (official 2.0 patch notes).", evidence="patch-2.0", confidence="official", evidenceUrl=PATCH_URL))
    claims.append(claim(
        "project", f'Unlock project — "Specialization: {name}"',
        ("Complete the Everett project to switch to this specialization at the Wardrobe." + (f' In-game project text: "{unlock_desc}"' if unlock_desc else " Bring the required project items to Everett.")).strip(),
        evidence="game-files" if unlock_desc else "compendium-v2", confidence="verified" if unlock_desc else "community",
        prerequisites="Reach Everett's specialization projects",
    ))
    if extra_req:
        claims.append(claim(
            "requirement", f"Project requirement — {name}", extra_req,
            evidence=extra_evidence, confidence=extra_conf, evidenceUrl=extra_url,
            prerequisites=extra_req,
        ))
    spec = {
        "id": rec["id"], "name": name, "abbreviation": rec.get("meta", {}).get("abbreviation", ""),
        "description": rec.get("text", ""), "unlockText": unlock_desc, "unlock": claims,
        "perkIds": [], "isNew2_0": name in NEW_SPEC_PERKS, "isChallenge": lower_name in ("pariah", "deprived"),
        "starterAllowed": lower_name != "antiquarian",
    }
    specs_out.append(spec)
    spec_by_name[norm(name)] = spec

false_gods_by_spec: dict[str, list[str]] = defaultdict(list)
for fg in reference_curated.get("falseGods", []):
    for sname in fg.get("specs", []):
        false_gods_by_spec[norm(sname)].append(fg["name"])

perks_out: list[dict] = []
for rec in idx_perks:
    meta = rec.get("meta", {})
    spec_name = (meta.get("specialization") or "").strip()
    if not spec_name or spec_name == "unassigned":
        spec_name = NEW_SPEC_PERK_LOOKUP.get(norm(rec["name"]), spec_name or "")
    if spec_name == "unassigned":
        spec_name = "Unassigned"
    spec = spec_by_name.get(norm(spec_name))
    excluded = norm(rec["name"]) in ANOINTMENT_EXCLUSIONS
    asc = bool(meta.get("ascension")) or (spec_name in NEW_SPEC_PERKS and norm(rec["name"]) in NEW_SPEC_ASCENSION)
    # Official 2.0 rule: every standard perk is Anointment-eligible except the 12 excluded perks and
    # Royal's Master of All. (The Structured Compendium's per-perk 'anointment' flag predates 2.0.36
    # and is missing many perks, including all Animator/Grovetender/new-spec ones, so it is not used.)
    anoint = not excluded and not asc and norm(rec["name"]) not in NON_ANOINTMENT_PERKS
    # Use the installed 2.0 game description as canonical; see pick_perk_text for how the
    # Structured Compendium's per-rank scaling annotations are kept when the base wording matches.
    local_perk = local_perks.get(norm(rec["name"]))
    game_perk_text = local_perk[1] if local_perk else ""
    perk_text, perk_text_conf = pick_perk_text(game_perk_text, rec["text"])
    perk_verified = perk_text_conf == "verified"
    claims = []
    if spec:
        spec_detail = f"Available in the {spec['name']} perk tree once that specialization is unlocked. Spend perk points on ranks here."
        if perk_verified:
            build_id = game_meta.get("steamBuildId", "")
            spec_detail += f" Perk text is verified from the installed 2.0 game build{f' (Steam build {build_id})' if build_id else ''}."
        claims.append(claim(
            "spec", f"{spec['name']} specialization perk", spec_detail,
            evidence="game-files" if perk_verified else "compendium-v2",
            confidence="verified" if perk_verified else "community",
        ))
        spec["perkIds"].append(rec["id"])
    if anoint:
        claims.append(claim("anointment", "Anointment reward — False God bounty", "This perk is eligible to be equipped as an Anointment (from False God bounty rewards, once Guilds are unlocked). Using it does not require its home specialization.", evidence="game-files", confidence="verified", prerequisites="Unlock Guilds; defeat a False God and choose this Anointment"))
        fg_names = false_gods_by_spec.get(norm(spec_name), [])
        if fg_names:
            claims.append(claim("falseGod", f"False God Anointment pool — {', '.join(fg_names)}", f"Bounties against these False Gods list {spec_name} among their Anointment reward specializations. You normally see 3 choices and keep 1; empowering the False God with runes expands the pool.", evidence="wiki", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Guilds", prerequisites="Unlock Guilds (post-game) and take the bounty"))
    cost_per_rank = int(meta.get("costPerRank") or 0)
    # The Structured Compendium carries the 48 new 2.0 perks without spec/cost metadata.
    # Their specialization pages on the wiki list 1 rank each: 100 points for regular perks
    # and 1 point for Ascension perks.
    if spec_name in NEW_SPEC_PERKS and cost_per_rank == 0:
        cost_per_rank = 1 if asc else 100
    perk = {
        "id": rec["id"], "name": rec["name"], "text": perk_text,
        "textConfidence": perk_text_conf,
        "specName": spec_name,
        "specId": spec["id"] if spec else "",
        "ranks": int(meta.get("ranks") or 1), "costPerRank": cost_per_rank,
        "ascension": asc, "anointmentEligible": anoint,
        "anointmentExcludedBy2_0": excluded, "tags": compact_tags(rec), "acquisition": claims,
    }
    perks_out.append(perk)
perks_out.sort(key=lambda p: (p["specName"], p["name"]))
specs_out.sort(key=lambda s: (s["name"] == "Unassigned", s["name"]))

# unassigned spec for any leftovers (should be none)
if not spec_by_name.get("unassigned"):
    leftover = [p for p in perks_out if p["specName"] == "Unassigned"]
    if leftover:
        specs_out.append({"id": "spec:unassigned", "name": "Unassigned", "abbreviation": "?", "description": "Perks that could not be assigned to a specialization in the source data.", "unlockText": "", "unlock": [unknown_claim("Specialization assignment pending.")], "perkIds": [p["id"] for p in leftover], "isNew2_0": False, "isChallenge": False, "starterAllowed": False})

# ---------------------------------------------------------------------------
# Relics
# ---------------------------------------------------------------------------
relic_groups: dict[str, dict] = {}
RELIC_GOD_GAME_ALIASES = {"4080": "ROBO"}


def relic_game_key(god: str, rank_index: int) -> str:
    token = re.sub(r"[^A-Za-z0-9]", "", god or "").upper()
    token = RELIC_GOD_GAME_ALIASES.get(token, token)
    return f"L_RELIC_{token}{rank_index}"


relic_rank_text_stats = {"verified": 0, "total": 0}
for rec in idx_relics:
    meta = rec.get("meta", {})
    short = meta.get("shortName") or meta.get("relic", "Unknown")
    key = norm(short)
    g = relic_groups.setdefault(key, {
        "id": f"relic:{slugify(short)}", "name": short, "title": meta.get("relic", short),
        "god": meta.get("god", ""), "statBonus": meta.get("statBonus", ""), "ranks": [], "acquisition": [],
    })
    rank_index = int(meta.get("unlock") or max(1, int(meta.get("rank") or 0) // 10))
    relic_rank_text = resolve_tokens(game_ui.get(relic_game_key(meta.get("god", ""), rank_index), {}).get("english", ""))
    relic_rank_text_stats["total"] += 1
    if relic_rank_text:
        relic_rank_text_stats["verified"] += 1
    g["ranks"].append({"rank": int(meta.get("rank") or 0), "text": relic_rank_text or rec["text"]})
    if meta.get("relic") and len(meta.get("relic", "")) > len(g["title"]):
        g["title"] = meta["relic"]
relics_out = []
for g in relic_groups.values():
    g["ranks"].sort(key=lambda r: r["rank"])
    g["acquisition"] = dedupe_claims([
        claim("relic", "Reliquary — awaken Relic", f"Complete the Reliquary project, then pay 25,000 Piety at the Reliquary to unlock {g['name']}.", cost="25,000 Piety", evidence="wiki", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Reliquary", prerequisites="Complete the Reliquary project (post-game)", confidence="community"),
        claim("relic", "Reliquary — upgrade with Piety", "Rank 1→2 costs 200 Piety; each next rank costs 100 more ((target rank) × 100). Every 10 ranks (up to 100) unlocks the next listed effect; ranks past 100 only add stat bonus.", evidence="wiki", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Reliquary", cost="Ranks 1–100: 504,900 Piety in upgrades (plus 25,000 unlock = 529,900 total)", confidence="community"),
        claim("attune", "Attune at the Reliquary", "Attune the Relic to one creature for free. You cannot enter a Realm if the same Relic is attuned to more than one creature in your party. The bearer gains +0.1% of the Relic's stat bonus per rank.", evidence="game-files", confidence="verified"),
    ])
    relics_out.append(g)
relics_out.sort(key=lambda r: r["name"].lower())

# ---------------------------------------------------------------------------
# Cards
# ---------------------------------------------------------------------------
comp_card_thresholds: dict[str, list[int]] = {}
for row in cards_rows:
    nums = [int(x) for x in re.findall(r"\d+", str(row.get("Tiers", "")))]
    if norm(row.get("Family", "")) and len(nums) >= 3:
        comp_card_thresholds[norm(row["Family"])] = nums[:3]

# The 2.0-updated wiki Cards table (snapshot under wiki/cards.json) is the canonical source for
# card-set collection counts: it includes the new 2.0 families and matches the 2.0 creature roster,
# while the Compendium sheet's counts are older and missing for 18+ sets.
wiki_cards = load(SNAP / "wiki" / "cards.json")
wiki_card_thresholds = {norm(k): [int(n) for n in v[:3]] for k, v in wiki_cards["thresholds"].items()}

card_groups: dict[str, dict] = {}
game_cards = game.get("cards", {})
card_tier_text_stats = {"verified": 0, "total": 0}
for rec in idx_cards:
    meta = rec.get("meta", {})
    fam = meta.get("family", "")
    if not fam:
        continue
    g = card_groups.setdefault(norm(fam), {
        "id": f"cardset:{slugify(fam)}", "family": fam, "tiers": [], "acquisition": [],
    })
    tier_num = int(meta.get("unlock") or 1)
    wiki_nums = wiki_card_thresholds.get(norm(fam), [])
    required = int(meta.get("tierRequired") or 0)
    if 1 <= tier_num <= len(wiki_nums):
        required = wiki_nums[tier_num - 1]
    elif required == 0:
        nums = comp_card_thresholds.get(norm(fam), [])
        if 1 <= tier_num <= len(nums):
            required = nums[tier_num - 1]
    card_game_key = f"L_CARD_{re.sub(r'[^A-Za-z0-9]', '', fam).upper()}{tier_num}"
    card_game_text = resolve_tokens(game_cards.get(card_game_key, {}).get("english", ""))
    card_tier_text_stats["total"] += 1
    if card_game_text:
        card_tier_text_stats["verified"] += 1
    g["tiers"].append({"tier": tier_num, "required": required, "text": card_game_text or rec["text"]})
cards_out = []
for g in card_groups.values():
    g["tiers"].sort(key=lambda t: t["tier"])
    g["acquisition"] = dedupe_claims([
        claim("card", f"{g['family']} card drops", f"Cards from the {g['family']} set drop rarely from battles against {g['family']} creatures, and very rarely from treasure. Higher creature Knowledge improves card drop odds (Rank A is best). Duplicate cards still give their small stat bonus.", evidence="wiki", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Cards"),
        claim("cardSet", "Card set completion", "Collecting the listed number of cards in this set unlocks each tier's account-wide bonus. Card set effects can be toggled at the Cards menu. Counts come from the 2.0-updated wiki Cards table (the Compendium sheet has older or missing counts for many sets).", evidence="wiki", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Cards"),
    ])
    cards_out.append(g)
cards_out.sort(key=lambda c: c["family"].lower())

# ---------------------------------------------------------------------------
# Artifact Mods
# ---------------------------------------------------------------------------
artifact_mods_raw = load(SNAP / "structured" / "source_game" / "artifact-mods.json")
STAT_KEYS = {
    "SPEED": ["Speed"], "ATTACK": ["Attack"], "INTELLIGENCE": ["Intelligence"], "DEFENSE": ["Defense"], "HEALTH": ["Health"],
    "HEALTHATTACK": ["Health", "Attack"], "HEALTHINTELLIGENCE": ["Health", "Intelligence"], "HEALTHDEFENSE": ["Health", "Defense"],
    "HEALTHSPEED": ["Health", "Speed"], "ATTACKINTELLIGENCE": ["Attack", "Intelligence"], "ATTACKDEFENSE": ["Attack", "Defense"],
    "ATTACKSPEED": ["Attack", "Speed"], "INTELLIGENCEDEFENSE": ["Intelligence", "Defense"],
    "INTELLIGENCESPEED": ["Intelligence", "Speed"], "DEFENSESPEED": ["Defense", "Speed"],
}
TRICK_MATERIALS = {
    "ATTACKDAMAGE": "Whetstone", "CRITICALCHANCE": "Jagged Rock", "DAMAGEREDUCTION": "Armor Scrap",
    "DODGECHANCE": "Slippery Stone", "SPELLGEMSLOTS": "Pump Drill", "SPELLPOTENCY": "Arcane Sigil",
    "CHAOSSTRENGTH": "Chaos Crippler", "DEATHSTRENGTH": "Death Crippler", "LIFESTRENGTH": "Life Crippler",
    "NATURESTRENGTH": "Nature Crippler", "SORCERYSTRENGTH": "Sorcery Crippler",
}
# "On damage" trick modifiers use one specific Slate (buff) or Curio (debuff) per status; names
# verified against the installed 2.0 game item strings (L_MAT_SLATEOF* / L_MAT_CURIOOF*).
ON_DAMAGE_MATERIALS = {
    "SAVAGEONDAMAGE": "Slate of Savagery", "BERSERKONDAMAGE": "Slate of Berserking",
    "WARDEDONDAMAGE": "Slate of Warding", "SHELLEDONDAMAGE": "Slate of Sheltering",
    "INVISIBLEONDAMAGE": "Slate of Invisibility", "MENDINGONDAMAGE": "Slate of Mending",
    "LEECHINGONDAMAGE": "Slate of Leeching", "AGILEONDAMAGE": "Slate of Grace",
    "IMMUNEONDAMAGE": "Slate of Immunity", "REBIRTHONDAMAGE": "Slate of Rebirth",
    "TAUNTINGONDAMAGE": "Slate of Taunting", "PROTECTEDONDAMAGE": "Slate of Protection",
    "SPLASHINGONDAMAGE": "Slate of Splashing", "BARRIERONDAMAGE": "Slate of Barriers",
    "ARCANEONDAMAGE": "Slate of Arcana", "REPELLINGONDAMAGE": "Slate of Resistance",
    "DEFENSIVEONDAMAGE": "Slate of Defensiveness", "PROFICIENTONDAMAGE": "Slate of Proficiency",
    "CURSEDONDAMAGE": "Curio of Cursing", "VULNERABLEONDAMAGE": "Curio of Vulnerability",
    "BLINDONDAMAGE": "Curio of Blindness", "BURNINGONDAMAGE": "Curio of Burning",
    "CONFUSEDONDAMAGE": "Curio of Confusion", "SNAREDONDAMAGE": "Curio of Ensnaring",
    "FROZENONDAMAGE": "Curio of Freezing", "POISONEDONDAMAGE": "Curio of Poisoning",
    "SCORNEDONDAMAGE": "Curio of Scorning", "SILENCEDONDAMAGE": "Curio of Silencing",
    "SLEEPONDAMAGE": "Curio of Slumbering", "STONEONDAMAGE": "Curio of Stone",
    "WEAKONDAMAGE": "Curio of Weakness", "BLEEDINGONDAMAGE": "Curio of Bleeding",
    "BLIGHTEDONDAMAGE": "Curio of Blighting", "DISARMEDONDAMAGE": "Curio of Disarming",
    "FEAREDONDAMAGE": "Curio of Fearfulness", "BOMBONDAMAGE": "Curio of Bombing",
}
ARTIFACT_MOD_FALLBACK_TEXT = {
    "DODGECHANCE": "Creature has an increased chance to dodge attacks.",
    "CRITICALCHANCE": "Creature has an increased chance to deal critical damage.",
    "SPELLGEMSLOTS": "Creature has additional Spell Gem slots.",
    "CHAOSSTRENGTH": "Creature deals more damage to, and takes less damage from, Chaos creatures.",
    "DEATHSTRENGTH": "Creature deals more damage to, and takes less damage from, Death creatures.",
    "LIFESTRENGTH": "Creature deals more damage to, and takes less damage from, Life creatures.",
    "NATURESTRENGTH": "Creature deals more damage to, and takes less damage from, Nature creatures.",
    "SORCERYSTRENGTH": "Creature deals more damage to, and takes less damage from, Sorcery creatures.",
}
# Structured artifact-mod keys -> installed 2.0 game UI string keys (L_ARTMOD_*).
# Stat mods use L_ARTMOD_<KEY>; other keys have explicit aliases below.
ARTIFACT_MOD_GAME_KEY_ALIASES = {
    "ATTACKDAMAGE": "L_ARTMOD_ATTACKDAMAGE_DESC",
    "SPELLPOTENCY": "L_ARTMOD_SPELLPOTENCY_DESC",
    "DAMAGEREDUCTION": "L_ARTMOD_DAMAGEREDUCTION_DESC",
    "DODGECHANCE": "L_ARTMOD_DODGE",
    "CRITICALCHANCE": "L_ARTMOD_CRITICAL",
    "SPELLGEMSLOTS": "L_ARTMOD_SPELLSLOTS",
    "CHAOSSTRENGTH": "L_ARTMOD_CLASSPOTENCY_CHAOS",
    "DEATHSTRENGTH": "L_ARTMOD_CLASSPOTENCY_DEATH",
    "LIFESTRENGTH": "L_ARTMOD_CLASSPOTENCY_LIFE",
    "NATURESTRENGTH": "L_ARTMOD_CLASSPOTENCY_NATURE",
    "SORCERYSTRENGTH": "L_ARTMOD_CLASSPOTENCY_SORCERY",
    "TRAIT": "L_ARTMOD_TRAIT",
    "CASTSPELL": "L_ARTMOD_SPELL",
    "SAVAGEONDAMAGE": "L_ARTMOD_BUFFHIT_SAVAGE",
    "BERSERKONDAMAGE": "L_ARTMOD_BUFFHIT_BERSERK",
    "WARDEDONDAMAGE": "L_ARTMOD_BUFFHIT_WARD",
    "SHELLEDONDAMAGE": "L_ARTMOD_BUFFHIT_SHELL",
    "INVISIBLEONDAMAGE": "L_ARTMOD_BUFFHIT_INVISIBLE",
    "MENDINGONDAMAGE": "L_ARTMOD_BUFFHIT_MEND",
    "LEECHINGONDAMAGE": "L_ARTMOD_BUFFHIT_LEECH",
    "AGILEONDAMAGE": "L_ARTMOD_BUFFHIT_AGILE",
    "IMMUNEONDAMAGE": "L_ARTMOD_BUFFHIT_IMMUNITY",
    "REBIRTHONDAMAGE": "L_ARTMOD_BUFFHIT_REBIRTH",
    "TAUNTINGONDAMAGE": "L_ARTMOD_BUFFHIT_TAUNT",
    "PROTECTEDONDAMAGE": "L_ARTMOD_BUFFHIT_PROTECT",
    "SPLASHINGONDAMAGE": "L_ARTMOD_BUFFHIT_SPLASH",
    "BARRIERONDAMAGE": "L_ARTMOD_BUFFHIT_BARRIER",
    "ARCANEONDAMAGE": "L_ARTMOD_BUFFHIT_ARCANE",
    "REPELLINGONDAMAGE": "L_ARTMOD_BUFFHIT_REPELLING",
    "DEFENSIVEONDAMAGE": "L_ARTMOD_BUFFHIT_DEFENSIVE",
    "PROFICIENTONDAMAGE": "L_ARTMOD_BUFFHIT_PROFICIENT",
    "CURSEDONDAMAGE": "L_ARTMOD_DEBUFFHIT_CURSED",
    "VULNERABLEONDAMAGE": "L_ARTMOD_DEBUFFHIT_VULNERABLE",
    "BLINDONDAMAGE": "L_ARTMOD_DEBUFFHIT_BLIND",
    "BURNINGONDAMAGE": "L_ARTMOD_DEBUFFHIT_BURNED",
    "CONFUSEDONDAMAGE": "L_ARTMOD_DEBUFFHIT_CONFUSED",
    "SNAREDONDAMAGE": "L_ARTMOD_DEBUFFHIT_SNARED",
    "FROZENONDAMAGE": "L_ARTMOD_DEBUFFHIT_FROZEN",
    "POISONEDONDAMAGE": "L_ARTMOD_DEBUFFHIT_POISON",
    "SCORNEDONDAMAGE": "L_ARTMOD_DEBUFFHIT_SCORN",
    "SILENCEDONDAMAGE": "L_ARTMOD_DEBUFFHIT_SILENCE",
    "SLEEPONDAMAGE": "L_ARTMOD_DEBUFFHIT_SLEEP",
    "STONEONDAMAGE": "L_ARTMOD_DEBUFFHIT_STONE",
    "WEAKONDAMAGE": "L_ARTMOD_DEBUFFHIT_WEAK",
    "BLEEDINGONDAMAGE": "L_ARTMOD_DEBUFFHIT_BLEED",
    "BLIGHTEDONDAMAGE": "L_ARTMOD_DEBUFFHIT_BLIGHT",
    "DISARMEDONDAMAGE": "L_ARTMOD_DEBUFFHIT_DISARMED",
    "FEAREDONDAMAGE": "L_ARTMOD_DEBUFFHIT_FEAR",
    "BOMBONDAMAGE": "L_ARTMOD_DEBUFFHIT_BOMB",
}
artifact_mod_text_stats = {"verified": 0, "total": 0}
artifact_mods_out: list[dict] = []
for row in artifact_mods_raw:
    key = row["key"]
    name = row["name"]
    game_key = f"L_ARTMOD_{key}" if key in STAT_KEYS else ARTIFACT_MOD_GAME_KEY_ALIASES.get(key)
    game_mod_text = resolve_tokens(game_ui.get(game_key, {}).get("english", "")) if game_key else ""
    structured_mod_text = resolve_tokens(row.get("markup", "")) or ARTIFACT_MOD_FALLBACK_TEXT.get(key, "")
    if key in STAT_KEYS:
        cat = "stat"
        material = "Stat Amber (5 socketed together)"
        stats = STAT_KEYS[key]
        slot_type = "stat"
        curated_text = structured_mod_text
    elif key == "TRAIT":
        cat = "trait"; material = "Trait Material (chosen per trait)"; stats = []; slot_type = "trait"
        curated_text = "Creature gains an additional trait. The socketed trait material determines the trait."
    elif key == "CASTSPELL":
        cat = "spell"; material = "Spell Gem"; stats = []; slot_type = "spell"
        curated_text = "Grants the creature a chance to automatically cast the Spell Gem socketed in this slot, triggered by the Artifact type."
    elif key.endswith("ONDAMAGE"):
        cat = "trick"; stats = []; slot_type = "trick"
        material = ON_DAMAGE_MATERIALS.get(key, "Trick Material")
        curated_text = structured_mod_text
    else:
        cat = "trick"; stats = []; slot_type = "trick"
        material = TRICK_MATERIALS.get(key, "Trick Material")
        curated_text = structured_mod_text
    text = game_mod_text or curated_text
    artifact_mod_text_stats["total"] += 1
    if game_mod_text:
        artifact_mod_text_stats["verified"] += 1
    claims: list[dict] = []
    if cat == "stat":
        claims.append(claim("material", "Stat material — Amber", "Stat Slots use 5 Amber. Stat materials are the most common artifact material; socketed Amber boosts one stat or a weaker hybrid of two stats, scaling with Artifact tier.", evidence="wiki", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Artifacts"))
        claims.append(claim("lookup", "Rolled value depends on Artifact tier", "The exact percentage depends on the Artifact tier and which Amber is used. The planner records the stat target; check the Blacksmith for the roll at your tier.", evidence="wiki", confidence="community"))
    elif cat == "trick":
        claims.append(claim("material", f"Trick material — {material}", "Trick materials are found as loot in realms and from shops/chests, and are socketed into Artifact Trick Slots at the Blacksmith. Unsocketing destroys them.", evidence="wiki", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Artifacts"))
    elif cat == "trait":
        claims.append(claim("slot", "Artifact Trait Slot", "Unlocked at Artifact tier 15. Socket the trait material of the trait you want; see that trait's material card for how to get it.", evidence="game-files", confidence="verified"))
    elif cat == "spell":
        claims.append(claim("slot", "Artifact Spell Slot", "Unlocked at Artifact tier 50. Socket a Spell Gem; the Artifact type sets the trigger and proc chance. The gem's tier and properties are ignored in this slot.", evidence="game-files", confidence="verified"))
    artifact_mods_out.append({
        "id": f"artmod:{key.lower()}", "key": key, "name": name, "text": text, "category": cat,
        "slotType": slot_type, "materialName": material, "stats": stats, "acquisition": dedupe_claims(claims) if claims else [],
    })
_bad_trick_mats = sorted({
    m["materialName"] for m in artifact_mods_out
    if m["category"] == "trick" and re.sub(r"[^a-z0-9]", "", m["materialName"].lower()) not in game_materials_by_key
})
print("Trick materials not in 2.0 game item strings:", _bad_trick_mats)
print("Wiki card thresholds loaded:", len(wiki_card_thresholds))
_community_perks = sorted(p["name"] for p in perks_out if p["textConfidence"] != "verified")
print("Perks not verified against game strings:", len(_community_perks), _community_perks[:8])

# ---------------------------------------------------------------------------
# Spell Gem Properties
# ---------------------------------------------------------------------------
GEM_PROP_DISPLAY = {
    "DEFENSEPENETRATION": "Defense Penetration", "POTENCYHEALTH": "Potency Based on Current Health",
    "CASTSONEXTRAENEMY": "Casts on Extra Target", "CASTSTWICE": "Chance to Cast Twice",
    "SHARED": "Generous (Shared)", "MORECHARGES": "More Charges", "DURATION": "Increased Duration",
    "INCREASEDDAMAGE": "Increased Damage", "INCREASEDHEALING": "Increased Healing",
    "STATPOTENCY": "Increased Stat Potency", "SWAPCHAOS": "Class Swap: Chaos", "SWAPDEATH": "Class Swap: Death",
    "SWAPLIFE": "Class Swap: Life", "SWAPSORCERY": "Class Swap: Sorcery", "SWAPNATURE": "Class Swap: Nature",
    "DEFENDAFTER": "Chance to Defend", "PROVOKEAFTER": "Chance to Provoke", "ATTACKAFTER": "Chance to Attack",
    "MAGNETIC": "Magnetic", "CASCADING": "Cascading", "SINGULAR": "Singular",
    "POTENCYDEFENSE": "Potency Based on Defense", "POTENCYSPEED": "Potency Based on Speed",
    "POTENCYATTACK": "Potency Based on Attack", "CASTONATTACK": "Chance to Cast After Attack",
    "CASTONDEFEND": "Chance to Cast After Defend", "CASTONPROVOKE": "Chance to Cast After Provoke",
    "CASTONHEAL": "Chance to Cast After Healing",
}
# Mapping from God Shops Crafting Material descriptions -> gem property keys
GEM_MAT_TO_KEYS = [
    ("casts on extra target", ["CASTSONEXTRAENEMY"]),
    ("class swap", ["SWAPCHAOS", "SWAPDEATH", "SWAPLIFE", "SWAPSORCERY", "SWAPNATURE"]),
    ("increased damage", ["INCREASEDDAMAGE"]),
    ("increased duration", ["DURATION"]),
    ("generous", ["SHARED"]),
    ("increased healing", ["INCREASEDHEALING"]),
    ("magnetic", ["MAGNETIC"]),
    ("singular", ["SINGULAR"]),
    ("increased stat potency", ["STATPOTENCY"]),
    ("chance to attack after use", ["ATTACKAFTER"]),
    ("chance to cast after action", ["CASTONATTACK", "CASTONDEFEND", "CASTONPROVOKE", "CASTONHEAL"]),
    ("chance to cast twice", ["CASTSTWICE"]),
    ("chance to defend after use", ["DEFENDAFTER"]),
    ("chance to provoke after use", ["PROVOKEAFTER"]),
    ("defense penetration", ["DEFENSEPENETRATION"]),
    ("more charges", ["MORECHARGES"]),
    ("potency based on attack", ["POTENCYATTACK"]),
    ("potency based on defense", ["POTENCYDEFENSE"]),
    ("potency based on speed", ["POTENCYSPEED"]),
    ("potency based on health", ["POTENCYHEALTH"]),
    ("cascading", ["CASCADING"]),
]
craft_rows = [r for r in godshop_rows if r["type"] == "Crafting Material"]
craft_for_key: dict[str, dict] = {}
for row in craft_rows:
    desc = row["description"].lower()
    for phrase, keys in GEM_MAT_TO_KEYS:
        if phrase in desc:
            for k in keys:
                craft_for_key.setdefault(k, row)
            break

gem_props_raw = load(SNAP / "structured" / "source_game" / "spell-gem-props.json")
gem_prop_text_stats = {"verified": 0, "total": 0}
gem_props_out: list[dict] = []
for row in gem_props_raw:
    key = row["key"]
    if key == "BOTHPROPS":  # pragma: no cover
        continue
    name = GEM_PROP_DISPLAY.get(key, row["name"])
    game_prop_text = resolve_tokens(game_ui.get("L_SPELLMOD_" + key, {}).get("english", ""))
    text = resolve_tokens(row.get("markup", ""))
    if key == "SHARED":
        text = "At the start of battle, your other creatures gain an [temporary] Ethereal copy of the Spell Gem, but it has only 1 Charge."
        text = text.replace("[temporary] ", "")
    if game_prop_text:
        text = game_prop_text
    gem_prop_text_stats["total"] += 1
    if game_prop_text:
        gem_prop_text_stats["verified"] += 1
    craft = craft_for_key.get(key)
    claims = []
    if craft:
        mat = craft["item"]
        claims.append(claim("gemMaterial", f"Enchanter jewel — {mat}", craft["description"], evidence="compendium-v2", location=f"{craft['god']} God Shop", cost="1 Emblem in 2.0 (official patch notes; Compendium sheet still lists 10)", prerequisites=f"Unlock {craft['god']} God Shop tier {craft['tier']} through Favor."))
        claims.append(claim("gemMaterial", "2.0 God Shop change — 1 Emblem each", "Spell Gem Crafting Materials (dust) can now only be found in God Shops, and their cost was reduced from 10 Emblems to 1 Emblem. They can also still be obtained from Experiment Missions. The Favor tier and god shown here come from the Compendium God Shops sheet.", evidence="patch-2.0", confidence="official"))
        claims.append(claim("enchanter", "Enchanter — apply property", "Take the jewel to Rhea the Enchanter and pay Crystal to add this property to a compatible Spell Gem. The property's numbers scale with the Spell Gem's tier.", evidence="wiki", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Spell_Gems"))
        mat_name = mat
    else:
        mat_name = "Gem dust / jewel (not documented)"
        claims.append(claim("enchanter", "Enchanter — apply property", "Can be applied at Rhea the Enchanter if the Spell Gem is compatible. The specific God Shop jewel for this property is not documented in our sources yet; jewels are bought from God Shops with Emblems or come from Experiment missions.", evidence="wiki", evidenceUrl="https://siralimultimate.wiki.gg/wiki/Spell_Gems", confidence="unknown"))
    gem_props_out.append({
        "id": f"gemprop:{key.lower()}", "key": key, "name": name, "text": text, "materialName": mat_name,
        "god": craft["god"] if craft else "", "acquisition": dedupe_claims(claims),
    })
gem_props_out.sort(key=lambda g: g["name"].lower())
print("Text from local game strings:",
      f"perks {sum(1 for p in perks_out if p['textConfidence'] == 'verified')}/{len(perks_out)},",
      f"cardEffects {card_tier_text_stats['verified']}/{card_tier_text_stats['total']},",
      f"relicRanks {relic_rank_text_stats['verified']}/{relic_rank_text_stats['total']},",
      f"artifactMods {artifact_mod_text_stats['verified']}/{artifact_mod_text_stats['total']},",
      f"gemProps {gem_prop_text_stats['verified']}/{gem_prop_text_stats['total']}")

# ---------------------------------------------------------------------------
# Reference extras
# ---------------------------------------------------------------------------
def clean_ref_id(v) -> str:
    """Compendium numeric IDs come through as floats ('4080.0'); render them as plain text."""
    s = str(v if v is not None else "").strip()
    if re.fullmatch(r"\d+\.0", s):
        s = s[:-2]
    return "" if s.lower() == "none" else s


def clean_realm(v) -> str:
    s = str(v if v is not None else "").strip()
    return "" if s.lower() in ("none", "n/a", "na") else REALM_ALIASES.get(s, s)


gods_realms = [{"god": clean_ref_id(r.get("God", "")), "realm": clean_realm(r.get("Realm", ""))} for r in riddles]
avatars = [{
    "avatar": clean_ref_id(r.get("Avatar", "")), "godspawn": clean_ref_id(r.get("Godspawn", "")), "realm": clean_realm(r.get("Realm Name", "")),
    "ultimateSpell": clean_ref_id(r.get("Ultimate Spell", "")), "dumplingSkin": clean_ref_id(r.get("Dumpling Skin", "")),
} for r in avatars_ref]
# Anneltha is missing from the Compendium Avatar Reference Sheet but exists in the 2.0 game data
# (trait Grandiose, relic Vitreous), Rover API spell (Tectonic Upheaval) and wiki Avatar page.
# Its godspawn and dumpling skin are not documented in the available snapshot sources, so leave blank.
if not any(a["avatar"].lower() == "anneltha" for a in avatars):
    avatars.append({
        "avatar": "Anneltha", "godspawn": "", "realm": "Forbidden Depths",
        "ultimateSpell": "Tectonic Upheaval", "dumplingSkin": "",
    })
avatars.sort(key=lambda a: (a["avatar"].lower() != "4080", a["avatar"].lower()))
realm_props = [{
    "target": r.get("Target", ""), "name": r.get("Modifier", ""), "text": r.get("Description", ""),
    "hidden": str(r.get("Hidden?", "")).strip().lower() == "yes",
} for r in realm_props_sheet]
if not realm_props:
    realm_props = [{
        "target": rec.get("meta", {}).get("target", ""), "name": rec["name"], "text": rec["text"],
        "hidden": bool(rec.get("meta", {}).get("hidden")),
    } for rec in idx_records if rec["type"] == "realm"]
nemesis = [{"name": r.get("Modifier", ""), "text": r.get("Description", "")} for r in nemesis_sheet]
statuses = []
for rec in idx_records:
    if rec["type"] in ("buffs", "debuffs"):
        statuses.append({
            "id": rec["id"], "name": rec["name"], "kind": rec["type"][:-1] if rec["type"].endswith("s") else rec["type"],
            "text": rec["text"], "meta": rec.get("meta", {}),
        })
minions = [{"id": rec["id"], "name": rec["name"], "text": rec["text"], "meta": rec.get("meta", {})} for rec in idx_records if rec["type"] == "minions"]
statuses.sort(key=lambda s: s["name"])
minions.sort(key=lambda s: s["name"])

reference = {
    **reference_curated,
    "godsAndRealms": gods_realms,
    "avatars": avatars,
    "realmProperties": realm_props,
    "nemesisModifiers": nemesis,
    "statuses": statuses,
    "minions": minions,
    "favorRanks": [{"rank": parse_num(r.get("Rank")), "favorNeeded": parse_num(r.get("Favor needed")), "totalFavor": parse_num(r.get("Total Favor"))} for r in favor_ranks],
}

# ---------------------------------------------------------------------------
# Coverage + meta
# ---------------------------------------------------------------------------
def coverage_for(items: list[dict], key: str = "acquisition", usage_kinds: tuple[str, ...] = ()) -> dict:
    """A record is sourced only if it has a known way to obtain it, not merely a known use."""
    total = len(items)
    sourced = sum(
        1 for x in items
        if any(c.get("confidence") != "unknown" and c.get("kind") not in usage_kinds for c in x.get(key, []))
    )
    unknown_only = total - sourced
    return {"total": total, "sourced": sourced, "unknownOnly": unknown_only}


coverage = {
    "creatures": coverage_for(creatures_out),
    "traits": coverage_for(traits_out),
    "materials": coverage_for(materials_out, usage_kinds=("traitSlot",)),
    "spells": coverage_for(spells_out),
    "specs": coverage_for(specs_out, "unlock"),
    "perks": coverage_for(perks_out),
    "relics": coverage_for(relics_out),
    "cards": coverage_for(cards_out),
    "artifactMods": coverage_for(artifact_mods_out),
    "gemProps": coverage_for(gem_props_out),
}
text_confidence = {
    "traitsVerified": sum(1 for t in traits_out if t["textConfidence"] == "verified"),
    "traitsTotal": len(traits_out),
    "spellsVerified": sum(1 for s in spells_out if s["textConfidence"] == "verified"),
    "spellsTotal": len(spells_out),
    "perksVerified": sum(1 for p in perks_out if p["textConfidence"] == "verified"),
    "perksTotal": len(perks_out),
    "cardEffectsVerified": card_tier_text_stats["verified"],
    "cardEffectsTotal": sum(len(c["tiers"]) for c in cards_out),
    "relicRanksVerified": relic_rank_text_stats["verified"],
    "relicRanksTotal": sum(len(r["ranks"]) for r in relics_out),
    "artifactModsVerified": artifact_mod_text_stats["verified"],
    "artifactModsTotal": len(artifact_mods_out),
    "gemPropsVerified": gem_prop_text_stats["verified"],
    "gemPropsTotal": len(gem_props_out),
}
gaps = [
    "Artifact fourth Stat Slot: the 2.0 in-game Codex says maximum-tier Artifacts can have up to 4 Stat Slots, but the documented tier schedule lists three. The 4th slot is not enabled until its unlock condition is verified.",
    "New 2.0 spells without a Rover API source: listed with an explicit 'no verified source yet' card where no specific inscription source is documented.",
    "Card-set collection counts: the Compendium sheet is stale or missing for most sets (it differs from the 2.0-updated wiki Cards table on 136 of 155 sets and leaves 18 sets unlisted). The planner uses the wiki's 2.0 table, which covers all 155 sets and includes the new 2.0 families.",
    "290 trait materials belong to Rodian Mastery, Backer or special boss traits with no documented standard creature/shop/mission source. Their Trait Slot use is known, but acquisition shows an explicit Unknown card instead of a guessed Assassination target.",
    "Some legacy Compendium trait-material names (mostly older Backer/boss traits) do not exist in the 2.0 game item strings; their names are kept as printed in the Compendium and flagged Community.",
    "Anneltha (added from game data, Rover API and wiki) has no documented Godspawn, Dumpling skin or starter details in the snapshot sources, so those cells are blank rather than guessed.",
    "The Compendium God Shops sheet still lists dust/jewels at 10 Emblems, but the official 2.0 patch notes lowered Spell Gem Crafting Materials to 1 Emblem each; the planner shows the 2.0 price.",
    "Some new 2.0 creatures do not have base stats in the available public data; their stat block is shown as not documented rather than guessed.",
    "Exact Artifact socket values and Nether Stone generation odds are not fixed data; the planner records targets and uses only the documented hard caps.",
    "The wiki still mixes pre-2.0 numbers in places. Text and rules from the installed 2.0 build and official patch notes take precedence; community-only claims carry a Community badge.",
    "Rover API is pinned to base version 1.1.1; its sources are enriched with the 2.0 Creature sheet, Compendium God Shops, and wiki, and never treated as proof of a 2.0 change on their own.",
]

counts = {
    "creatures": len(creatures_out), "creaturesWithStats": sum(1 for c in creatures_out if c["hasStats"]),
    "creaturesNew2_0": sum(1 for c in creatures_out if c["isNew2_0"]),
    "traits": len(traits_out), "materials": len(materials_out), "spells": len(spells_out), "spellsNew2_0": sum(1 for s in spells_out if s["isNew2_0"]),
    "specs": len(specs_out), "perks": len(perks_out), "relics": len(relics_out), "relicRankRows": sum(len(r["ranks"]) for r in relics_out),
    "cards": len(cards_out), "cardEffects": sum(len(c["tiers"]) for c in cards_out), "artifactMods": len(artifact_mods_out),
    "gemProps": len(gem_props_out), "gods": len(gods_realms), "avatars": len(avatars), "statuses": len(statuses), "minions": len(minions),
}

meta = {
    "name": "Siralim Atlas",
    "version": "0.1.0",
    "ruleset": "Siralim Ultimate 2.0",
    "snapshot": "2026-12-19",
    "generatedAt": datetime.now(timezone.utc).isoformat(),
    "steamBuildId": game_meta.get("steamBuildId", ""),
    "gameCapturedAt": game_meta.get("capturedAt", ""),
    "gameTables": game_meta.get("tables", {}),
    "counts": counts,
    "coverage": coverage,
    "textConfidence": text_confidence,
    "gaps": gaps,
    "sourceRegistry": SOURCE_LIST,
    "snapshotNotes": {
        "compendium": "Siralim Ultimate Compendium spreadsheet, Version 2.0 (downloaded 2026-12-19).",
        "creatures20": "Siralim 2.0 Creatures spreadsheet (downloaded 2026-12-19).",
        "structured": "Structured Compendium commit snapshot; index rebuilt for 4164 records.",
        "roverApi": "Rover Microver Siralim Ultimate API base-game CSVs (v1.1.1).",
        "wikiCards": "Siralim Ultimate Wiki Cards table (action=raw, retrieved 2026-12-19) — 2.0 card-set collection counts for all 155 sets.",
        "curated": "data/curated/*.json — rules and summaries with evidence noted per claim.",
    },
}

# ---------------------------------------------------------------------------
# Write shards
# ---------------------------------------------------------------------------
def write(name: str, obj):
    path = OUT / name
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"  {name}: {path.stat().st_size / 1024:.0f} KB")


shards = {
    "meta.json": meta,
    "creatures.json": creatures_out,
    "traits.json": traits_out,
    "materials.json": materials_out,
    "spells.json": spells_out,
    "specs.json": specs_out,
    "perks.json": perks_out,
    "relics.json": relics_out,
    "cards.json": cards_out,
    "artifactMods.json": artifact_mods_out,
    "gemProps.json": gem_props_out,
    "reference.json": reference,
    "rules.json": {
        **core,
        "sourceRegistry": SOURCE_LIST,
    },
}
for fname, obj in shards.items():
    write(fname, obj)

print("\nCounts:", json.dumps(counts, indent=2))
print("Coverage:", json.dumps(coverage, indent=2))
print("Text confidence:", json.dumps(text_confidence, indent=2))
# sanity checks
unassigned_specs = [s["name"] for s in specs_out if not s["perkIds"]]
print("Specs without perks:", unassigned_specs)
bad_creatures = [c["name"] for c in creatures_out if not c["acquisition"]]
print("Creatures without acquisition:", bad_creatures[:10], len(bad_creatures))
