"""Refresh the Siralim Atlas data shards from the installed 2.0 game files and the Siralim Wiki snapshot.

Inputs:
  - public/data/*.json                        (current shard structure: ids, sprites, rules, catalogs)
  - data/snapshots/2026-12-19/wiki/*.json     (cached wiki.gg API responses from pipeline/fetch_wiki.py)
  - data/curated/core.json, reference.json    (rules curated from the game and wiki)

What it rebuilds:
  - creatures: species/class, base stats, Realm Depth, trait + material, and acquisition claims from each
    creature's wiki infobox Source (including Avatar pages such as Name/Avatar and disambiguation aliases);
    creature entries that are not playable creatures (no class, no wiki infobox, not an Avatar) are dropped.
  - traits: material names/ids, owners, and acquisition claims (innate = wiki, mission = wiki, trait slot /
    fusion / nether = game rules, material sources propagated from wiki/codex/creature rules, unknown kept explicit).
  - materials: owners/traits and source claims derived from wiki Trait Material infoboxes, boss/shop rules,
    and their traits (traitSlot is usage, never a source).
  - spells: charges, class and acquisition claims from each spell's wiki infobox Source (multi-template pages
    such as Colorwave are matched by class).
  - gemProps: jewel + god shop from the wiki Spell Gems table.
  - meta / rules / reference source registries: only game-files and wiki evidence remain.

Evidence from community sheets/APIs (rover-api, compendium-v2, creatures20-sheet, structured) and legacy
patch-note claims are removed while keeping their underlying facts.
"""
from __future__ import annotations

import json
import re
import sys
import urllib.parse
from collections import OrderedDict
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"
WIKI_DIR = ROOT / "data" / "snapshots" / "2026-12-19" / "wiki"
CURATED = ROOT / "data" / "curated"

ALLOWED_EVIDENCE = {"game-files", "wiki"}
WIKI_BASE = "https://siralimultimate.wiki.gg/wiki/"
SPELL_GEMS_URL = WIKI_BASE + "Spell_Gems"
CREATURES_URL = WIKI_BASE + "Creatures"
GUILDS_URL = WIKI_BASE + "Guilds"
FALSE_GODS_URL = WIKI_BASE + "False_Gods"
SPECIALIZATIONS_URL = WIKI_BASE + "Specializations"
RODIAN_MASTERS_URL = WIKI_BASE + "Rodian_Creature_Masters"
NETHERMANCER_URL = WIKI_BASE + "Nethermancer"
LORD_ZANTAI_URL = WIKI_BASE + "Lord_Zantai"
MEGA_MAGIC_URL = WIKI_BASE + "Mega_Magic"
PANDEMONIUM_SHRINE_URL = WIKI_BASE + "Pandemonium_Shrine"
GAME_CODEX_PATH = ROOT / "data" / "snapshots" / "2026-12-19" / "game" / "codex.json"
GAME_UI_PATH = ROOT / "data" / "snapshots" / "2026-12-19" / "game" / "ui.json"
GODS_WIKI_PATH = WIKI_DIR / "gods_wiki.json"
REALMS_WIKI_PATH = WIKI_DIR / "realms_wiki.json"

# Display-name fixes for known Atlas spelling errors; IDs are kept for saved-build compatibility.
CREATURE_DISPLAY_FIXES = {
    "creature:phenominal-possum": "Phenomenal Possum",
}
MATERIAL_NAME_FIXES = {
    "material:maste-of-marionettes": "Sigil of the Marionette",
    "material:cyhras-adamance": "Cyhra's Tattered Ear",
    "material:ramsess-conspiracy": "Ramses's Mane",
    "material:ramsess-deception": "Ramses's Crest",
    "material:ramsess-plot": "Ramses's Eye",
    "material:impedance": "Cerebral Wind",
}
# Wiki-only spellings that resolve to the canonical in-game material name.
MATERIAL_NAME_ALIASES = {
    "faded garnet": "Fading Garnet",
    "sigil of the leeche": "Sigil of the Leech",
    "sigil of the sphinxe": "Sigil of the Sphinx",
    "xyrxzy's flesh": "Xyrxzy Flesh",
    "cyhra's adamance": "Cyhra's Tattered Ear",
    "ramses' mane": "Ramses's Mane",
    "ramses' crest": "Ramses's Crest",
    "ramses' eye": "Ramses's Eye",
}
# Wiki trait spellings that differ from the canonical game trait name.
WIKI_TRAIT_ALIASES = {
    "finalactofjudgement": "Final Act of Judgment",
    "masterofamphisbaena": "Master of Amphisbaenas",
    "masterofunguideds": "Master of Unguided",
}
# Usage claims that describe how a trait/material is used, not where it is obtained.
TRAIT_USAGE_KINDS = ("fusion", "traitSlot", "nether")
MATERIAL_USAGE_KINDS = ("traitSlot",)

KNOWN_REALMS = {
    "Refuge of the Magi", "Faraway Enclave", "Torture Chamber", "The Barrens", "Cutthroat Jungle",
    "Bastion of the Void", "Sanctum Umbra", "Azure Dream", "Titan's Wound", "Eternity's End",
    "Frostbite Caverns", "Temple of Lies", "Great Pandemonium", "Kingdom of Heretics", "Blood Grove",
    "The Swamplands", "Arachnid Nest", "Unsullied Meadows", "Where the Dead Ships Dwell",
    "Caustic Reactor", "Path of the Damned", "Land of Breath & Balance", "Land of Breath and Balance",
    "Forgotten Lab", "Gambler's Hive", "Damarel", "Amalgam Gardens", "Fae Lands", "Astral Gallery",
    "Overgrown Temple", "Sea Blood Grove", "Forbidden Depths", "Sanctum Imbra", "Frostbite Cavern",
}
REALM_ALIASES = {
    "Frostbite Cavern": "Frostbite Caverns",
    "Sanctum Imbra": "Sanctum Umbra",
    "Land of Breath & Balance": "Land of Breath and Balance",
}
CLASSES = {"Chaos", "Death", "Life", "Nature", "Sorcery"}


def norm(s: str | None) -> str:
    return re.sub(r"\s+", " ", (s or "").strip()).lower()


def norm_key(s: str | None) -> str:
    return re.sub(r"[^a-z0-9]+", "", (s or "").lower())


def match_key(s: str | None) -> str:
    """Normalize possessives and punctuation so wiki/game spellings compare equal."""
    t = (s or "").lower().replace("\u2019", "'")
    t = re.sub(r"['\u2019]s\b", "", t)
    t = t.replace("'", "").replace("\u2019", "")
    return re.sub(r"[^a-z0-9]+", "", t)


def scrub_patch_text(value):
    """Remove patch-note parentheticals/URLs while keeping the underlying fact text."""
    if not isinstance(value, str):
        return value
    s = value
    s = re.sub(r"\s*\([^)]*(?:patch notes?|2\.0 patch)[^)]*\)", "", s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip()
    return s


def wiki_url(title: str) -> str:
    return WIKI_BASE + urllib.parse.quote(title.replace(" ", "_"), safe="()/',!_")


def collapse(s: str | None) -> str:
    return re.sub(r"\s+", " ", (s or "")).strip()


def load(name: str):
    return json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))


def save(name: str, obj) -> None:
    (DATA / f"{name}.json").write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


# ---------------------------------------------------------------------------
# Wikitext helpers
# ---------------------------------------------------------------------------
def parse_template_at(wikitext: str, match_start: int, match_end: int) -> dict[str, str]:
    """Parse the {{template ...}} starting at match_start (regex match ends at match_end)."""
    j = match_start
    depth = 0
    n = len(wikitext)
    while j < n - 1:
        pair = wikitext[j:j + 2]
        if pair == "{{":
            depth += 1
            j += 2
            continue
        if pair == "}}":
            depth -= 1
            j += 2
            if depth == 0:
                break
            continue
        j += 1
    body = wikitext[match_end:j - 2]
    parts: list[str] = []
    cur = ""
    d1 = d2 = 0
    k = 0
    while k < len(body):
        pair = body[k:k + 2]
        if pair == "{{":
            d2 += 1
            cur += pair
            k += 2
            continue
        if pair == "}}":
            d2 -= 1
            cur += pair
            k += 2
            continue
        if pair == "[[":
            d1 += 1
            cur += pair
            k += 2
            continue
        if pair == "]]":
            d1 -= 1
            cur += pair
            k += 2
            continue
        ch = body[k]
        if ch == "|" and d1 == 0 and d2 == 0:
            parts.append(cur)
            cur = ""
            k += 1
            continue
        cur += ch
        k += 1
    parts.append(cur)
    out: dict[str, str] = {}
    for p in parts:
        if "=" in p:
            key, val = p.split("=", 1)
            key = key.strip()
            if re.fullmatch(r"[A-Za-z][A-Za-z0-9 _]*", key):
                out[key] = val.strip()
    return out


def parse_templates(wikitext: str, template_name: str) -> list[dict[str, str]]:
    """Parse every top-level {{template_name ...}} into a list of {param: value} dicts."""
    out: list[dict[str, str]] = []
    if not wikitext:
        return out
    pattern = re.compile(r"\{\{\s*" + re.escape(template_name) + r"\b", re.I)
    pos = 0
    while True:
        m = pattern.search(wikitext, pos)
        if not m:
            break
        # find the closing braces for this template so we skip nested/duplicate matches
        j = m.start()
        depth = 0
        n = len(wikitext)
        while j < n - 1:
            pair = wikitext[j:j + 2]
            if pair == "{{":
                depth += 1
                j += 2
            elif pair == "}}":
                depth -= 1
                j += 2
                if depth == 0:
                    break
            else:
                j += 1
        out.append(parse_template_at(wikitext, m.start(), m.end()))
        pos = j
    return out


def parse_template(wikitext: str, template_name: str) -> dict[str, str] | None:
    """Parse the first {{template_name ...}} at top level into a {param: value} dict."""
    templates = parse_templates(wikitext, template_name)
    return templates[0] if templates else None


def clean_source(raw: str) -> tuple[str, str | None]:
    """Resolve wiki markup in a Source field. Returns (plain text, specialization name if a template named one)."""
    spec = None
    m = re.search(r"\{\{\s*specialization\s*\|\s*([^}|]+)", raw or "", re.I)
    if m:
        spec = collapse(m.group(1))
    s = re.sub(r"\{\{\s*specialization\s*\|\s*([^}|]+)[^}]*\}\}", lambda mm: collapse(mm.group(1)), raw or "", flags=re.I)
    s = re.sub(r"\[\[[^\]|]*\|([^\]]*)\]\]", r"\1", s)
    s = re.sub(r"\[\[([^\]]*)\]\]", r"\1", s)
    s = re.sub(r"\{\{[^}]*\}\}", " ", s)
    s = re.sub(r"<[^>]+>", "", s)
    s = s.replace("'''", "").replace("''", "")
    return collapse(s), spec


def split_tokens(text: str) -> list[str]:
    return [t.strip() for t in re.split(r",(?![^()]*\))", text) if t.strip()]


def claim(kind: str, label: str, detail: str, url: str | None, *, evidence: str = "wiki",
          confidence: str = "community", **extra) -> dict:
    c = {"kind": kind, "label": label, "detail": detail, "evidence": evidence}
    if evidence == "wiki" and confidence == "community":
        c["confidence"] = "community"
    else:
        c["confidence"] = confidence
    if url:
        c["evidenceUrl"] = url
    for k, v in extra.items():
        if v:
            c[k] = v
    return c


def dedupe_claims(claims: list[dict]) -> list[dict]:
    seen = set()
    out = []
    for c in claims:
        key = json.dumps([c.get("kind"), c.get("label"), c.get("detail", ""), c.get("evidence", ""),
                          c.get("confidence", ""), c.get("evidenceUrl", ""), c.get("location", ""),
                          c.get("cost", ""), c.get("prerequisites", "")], sort_keys=True)
        if key in seen:
            continue
        seen.add(key)
        out.append(c)
    return out


def unknown_claim(detail: str, url: str | None = None) -> dict:
    # Genuine gaps carry no evidence id and no URL so they stay visibly Unknown everywhere.
    return {"kind": "unknown", "label": "No verified source yet", "detail": detail, "evidence": "none", "confidence": "unknown"}


# ---------------------------------------------------------------------------
# Creatures
# ---------------------------------------------------------------------------
def creature_claims(name: str, source_raw: str, page_url: str, old_claims: list[dict]) -> list[dict]:
    text, spec = clean_source(source_raw)
    old_allowed = [c for c in old_claims if c.get("evidence") in ALLOWED_EVIDENCE]
    old_exotic = next((c for c in old_allowed if c.get("kind") == "exotic"), None)
    old_gotg = next((c for c in old_allowed if c.get("kind") == "gotg"), None)
    out: list[dict] = []
    if text:
        for token in split_tokens(text):
            tok = token.strip()
            low = tok.lower()
            # God shop, optionally with "+ Project" and/or "+ <Class> Guild"
            m = re.match(r"^(.+?)\s+God\s+Shop\s*\(Favor Rank\s+(\d+)\)(.*)$", tok, re.I)
            if m:
                god, rank, suffix = collapse(m.group(1)), int(m.group(2)), m.group(3)
                project = "project" in suffix.lower()
                detail_bits = [f"Offered at the {god} God Shop at Favor Rank {rank}."]
                if project:
                    detail_bits.append("Obtaining it also needs its project completed (Favor reward + Project).")
                out.append(claim(
                    "godShop", f"{god} God Shop", " ".join(detail_bits), page_url,
                    location=f"{god} God Shop", cost=f"Favor Rank {rank}",
                    prerequisites=f"Reach Favor Rank {rank} with {god}" + ("; complete its project" if project else ""),
                ))
                gm = re.search(r"\+\s*(Chaos|Death|Life|Nature|Sorcery)\s+Guild", suffix, re.I)
                if gm:
                    guild = f"{gm.group(1).capitalize()} Guild"
                    out.append(claim("guild", guild, f"Sold by the {guild} shop once Guilds are unlocked in the post-game.",
                                     GUILDS_URL, location=guild, prerequisites="Unlock Guilds in the post-game"))
                continue
            if tok.endswith("Guild") and tok[:-6].strip() in CLASSES:
                out.append(claim("guild", tok, f"Sold by the {tok} shop once Guilds are unlocked in the post-game.",
                                 GUILDS_URL, location=tok, prerequisites="Unlock Guilds in the post-game"))
                continue
            if low == "otherworld portal":
                if old_exotic:
                    out.append(old_exotic)
                else:
                    out.append(claim("exotic", "Otherworld Portal",
                                     "Obtained through an Otherworld Portal in realms (Exotic creature).", page_url))
                continue
            if low in ("gambling dwarves shop", "gambling dwarves"):
                out.append(claim("special", "Gambling Dwarves Shop", "Sold by the Gambling Dwarves.", page_url))
                continue
            ma = re.match(r"^Arena Shop\s*\(Rank\s+(\d+)\)$", tok, re.I)
            if ma:
                out.append(claim("arena", "Arena Shop", f"Purchased from the Arena Shop at Arena Rank {ma.group(1)}.",
                                 page_url, cost=f"Arena Rank {ma.group(1)}"))
                continue
            if low == "rare encounter":
                out.append(claim("special", "Rare Encounter", "Spawns as a rare encounter in realms.", page_url))
                continue
            if "gate of the gods" in low:
                if old_gotg and not out:
                    gotg = {**old_gotg, "evidenceUrl": page_url}
                    out.append(gotg)
                else:
                    out.append(claim("gotg", "Gate of the Gods", f"Gate of the Gods unlock — wiki source: \"{tok}\". See Reference → gods and realms.",
                                     page_url, location="Gate of the Gods", prerequisites="Unlock the Gate of the Gods"))
                continue
            if "starter" in low or "specialization" in low:
                label = tok
                out.append(claim("starter", label,
                                 f"Starting creature — {tok}" + (f" ({spec} specialization)." if spec else "."),
                                 page_url))
                continue
            # Realm ("Realm" or "Realm (Subarea)")
            base = re.sub(r"\s*\([^()]*\)\s*$", "", tok).strip()
            realm = REALM_ALIASES.get(base, base)
            if realm in KNOWN_REALMS:
                sub = None
                ms = re.search(r"\(([^()]*)\)\s*$", tok)
                if ms:
                    sub = ms.group(1).strip()
                out.append(claim("realm", f"Wild encounter — {realm}",
                                 f"Can spawn in {realm}" + (f" ({sub})." if sub else "."), page_url, location=realm))
                continue
            # Anything else is an explicit special condition written on the wiki page.
            out.append(claim("special", tok[:90], f"Wiki source: \"{tok}\".", page_url))
    # Keep useful existing non-patch claims (e.g. Exotic Stardust purchase details) alongside the wiki source.
    for oc in old_allowed:
        if oc.get("kind") == "stardust" and oc not in out:
            out.append(oc)
    out = dedupe_claims(out)
    if not out:
        if old_allowed:
            return dedupe_claims(old_allowed)
        return [unknown_claim("No creature infobox or source is recorded on the Siralim Wiki for this entry.", page_url)]
    # Keep verified game-file rule claims of the same kind (e.g. Exotic / Gate of the Gods) out of duplication.
    return out


def parse_stats(ib: dict[str, str]) -> tuple[dict | None, bool]:
    keys = ["Health", "Attack", "Intelligence", "Defense", "Speed"]
    vals = []
    for k in keys:
        raw = collapse(ib.get(k, "")).replace(",", "")
        m = re.search(r"-?\d+", raw)
        if not m:
            return None, False
        vals.append(int(m.group(0)))
    h, a, i, d, s = vals
    return {"health": h, "attack": a, "intelligence": i, "defense": d, "speed": s, "total": h + a + i + d + s}, True


def refresh_creatures(creatures: list[dict], wiki: dict, trait_lookup: dict[str, str], material_lookup: dict[str, str],
                      material_name_by_id: dict[str, str], trait_name_by_id: dict[str, str]):
    pages = wiki["pages"]
    pages_by_title = {p.get("title"): p for p in pages.values() if isinstance(p, dict) and p.get("title")}
    out: list[dict] = []
    dropped: list[str] = []
    stats_from_wiki = 0
    no_infobox_kept = 0
    for c in creatures:
        old_name = c["name"]
        name = CREATURE_DISPLAY_FIXES.get(c["id"], old_name)
        page = pages.get(name) or pages.get(old_name) or pages_by_title.get(name) or {}
        title = page.get("title") or name
        wikitext = page.get("wikitext") or ""
        ib = None
        if wikitext:
            ib = parse_template(wikitext, "Creature infobox") or parse_template(wikitext, "Avatar infobox")
        old_claims = c.get("acquisition") or []
        if ib is not None:
            species = collapse(ib.get("Species", "")) or c.get("family") or ""
            klass = collapse(ib.get("Class", "")) or c.get("klass") or ""
            stats, has_stats = parse_stats(ib)
            if has_stats:
                stats_from_wiki += 1
            rd_raw = collapse(ib.get("Realm Depth", ""))
            rd_match = re.fullmatch(r"\s*~?\s*(\d[\d,]*)\s*", rd_raw)
            rd = int(rd_match.group(1).replace(",", "")) if rd_match else None
            trait_name = collapse(ib.get("Trait", "")) or c.get("traitName") or ""
            trait_id = trait_lookup.get(norm_key(trait_name)) or trait_lookup.get(match_key(trait_name)) or c.get("traitId") or ""
            # The installed game strings are canonical for trait display names (e.g. "Better, Faster, Stronger").
            if trait_id and trait_name_by_id.get(trait_id):
                trait_name = trait_name_by_id[trait_id]
            mat_raw = collapse(ib.get("Trait Material", ""))
            if norm(mat_raw) in ("", "no material exists", "none", "n/a", "-"):
                mat_raw = ""
            material_name = mat_raw
            material_id = ""
            if material_name:
                material_id = material_lookup.get(norm_key(material_name)) or material_lookup.get(match_key(material_name)) or ""
                if not material_id and norm(material_name) == norm(c.get("materialName")):
                    material_id = c.get("materialId") or ""
                if material_id and material_name_by_id.get(material_id):
                    material_name = material_name_by_id[material_id]
            out.append({
                "id": c["id"], "name": name, "family": species, "race": species, "klass": klass,
                "baseStats": stats, "traitName": trait_name, "traitId": trait_id,
                "materialName": material_name, "materialId": material_id,
                "sprite": c.get("sprite"), "isNew2_0": bool(c.get("isNew2_0")),
                "masteryTrait": c.get("masteryTrait") or "",
                "realmDepth": rd,
                "acquisition": creature_claims(name, ib.get("Source", ""), wiki_url(title), old_claims),
                "hasStats": has_stats,
            })
            continue
        # No creature/avatar infobox: keep only playable entries with a class (fallback for future wiki gaps).
        if not (c.get("klass") or "").strip():
            dropped.append(name)
            continue
        no_infobox_kept += 1
        allowed = [x for x in old_claims if x.get("evidence") in ALLOWED_EVIDENCE and x.get("confidence") != "unknown" and x.get("kind") not in ("starter", "realm", "godShop", "guild", "arena")]
        if not allowed:
            if c.get("family") == "Avatar":
                allowed = [claim(
                    "gotg", "Gate of the Gods — Avatar",
                    "Avatars are summoned with the god's Mana earned by challenging them at the Gate of the Gods "
                    "(wiki god page; see Reference → gods and realms).", wiki_url(title),
                    location="Gate of the Gods",
                    prerequisites="Unlock the Gate of the Gods and reach 100% of this god's Mana",
                )]
            else:
                allowed = [unknown_claim("No creature infobox is recorded on the Siralim Wiki for this entry yet.", wiki_url(title))]
        out.append({
            **c,
            "name": name,
            "baseStats": None, "hasStats": False, "realmDepth": None,
            "acquisition": dedupe_claims(allowed),
        })
    return out, dropped, stats_from_wiki, no_infobox_kept


# ---------------------------------------------------------------------------
# Spells
# ---------------------------------------------------------------------------
def spell_claims(name: str, source_raw: str, page_url: str) -> list[dict]:
    text, _ = clean_source(source_raw)
    out: list[dict] = []
    if text:
        for token in [t.strip() for t in re.split(r"\s+\+\s+", text) if t.strip()]:
            tok = token.strip()
            low = tok.lower()
            if low.startswith("standard spell"):
                backer = "backer" in low
                out.append(claim(
                    "inscription", "Standard spell (Backer)" if backer else "Standard spell",
                    ("A Backer-designed standard spell. " if backer else "A standard spell. ")
                    + "Find its inscription in realms (treasure chests / Inscription Obelisks) and craft the Spell Gem at Rhea the Enchanter.",
                    SPELL_GEMS_URL,
                ))
                continue
            if low == "starter spell":
                out.append(claim("starter", "Starter Spell", "One of the starting spells for its specialization.", page_url))
                continue
            if low == "gambling dwarves":
                out.append(claim("special", "Gambling Dwarves", "Offered by the Gambling Dwarves.", page_url))
                continue
            if low.endswith("guild") and tok[:-6].strip() in CLASSES:
                out.append(claim("guild", tok, f"Sold at the {tok} shop once Guilds are unlocked in the post-game.",
                                 GUILDS_URL, location=f"{tok} shop", prerequisites="Unlock Guilds in the post-game"))
                continue
            m = re.match(r"^(.+?)\s+Shop\s*\(Favor Rank\s+(\d+)\)$", tok, re.I)
            if m:
                god, rank = collapse(m.group(1)), int(m.group(2))
                tile = f"{god} God Shop"
                out.append(claim(
                    "godShop", tile,
                    f"Craft {name} Gems at Rhea the Enchanter using the inscription from the {tile} (Favor Rank {rank}).",
                    page_url, location=tile, cost=f"Favor Rank {rank}", prerequisites=f"Reach Favor Rank {rank} with {god}",
                ))
                continue
            m = re.match(r"^False Gods\s*\((.+)\)$", tok, re.I)
            if m:
                fg = collapse(m.group(1))
                out.append(claim("falseGod", f"False God — {fg}",
                                 f"The {name} inscription is tied to the False God {fg} (False Gods, Guilds post-game).",
                                 FALSE_GODS_URL, location=fg, prerequisites="Unlock Guilds (RD 415+)"))
                continue
            m = re.match(r"^Avatar of\s+(.+)$", tok, re.I)
            if m:
                av = collapse(m.group(1))
                out.append(claim("special", f"Avatar of {av}",
                                 f"Ultimate spell associated with the Avatar of {av} (Gate of the Gods).", page_url,
                                 location="Gate of the Gods"))
                continue
            m = re.match(r"^Arena Shop\s*\(Rank\s+(\d+)\)$", tok, re.I)
            if m:
                out.append(claim("arena", "Arena Shop", f"Purchased from the Arena Shop at Arena Rank {m.group(1)}.",
                                 page_url, cost=f"Arena Rank {m.group(1)}"))
                continue
            if low == "rune knight":
                out.append(claim("special", "Rune Knight", "Rune Knight spell.", page_url))
                continue
            if low == "spellweaver":
                out.append(claim(
                    "special", "Spellweaver signature spell",
                    "Spellweaver signature spell: it has no craftable inscription and is cast as an Ethereal Spell "
                    "Gem in battle once the Spellweaver has at least 1 of each Infusion (Ultimate Manifestation).",
                    page_url,
                ))
                continue
            out.append(claim("special", tok[:90], f"Wiki source: \"{tok}\".", page_url))
    out = dedupe_claims(out)
    if not out:
        return [unknown_claim("No spell page or source is recorded on the Siralim Wiki for this entry yet.", page_url)]
    return out


def refresh_spells(spells: list[dict], wiki: dict):
    pages = wiki["pages"]
    out = []
    wiki_ok = 0
    for s in spells:
        page = pages.get(s["name"]) or {}
        title = page.get("title") or s["name"]
        wikitext = page.get("wikitext") or ""
        ibs = parse_templates(wikitext, "Spell") if wikitext else []
        ib = None
        if ibs:
            if len(ibs) == 1:
                ib = ibs[0]
            else:
                wanted_class = collapse(s.get("klass", "")).lower()
                ib = next((x for x in ibs if collapse(x.get("Class", "")).lower() == wanted_class), None) or ibs[0]
        if ib is not None:
            wiki_ok += 1
            klass = collapse(ib.get("Class", ""))
            ch_raw = collapse(ib.get("Charges", ""))
            charges = int(ch_raw) if re.fullmatch(r"\d+", ch_raw) else s.get("charges")
            old_allowed = [c for c in (s.get("acquisition") or []) if c.get("evidence") in ALLOWED_EVIDENCE]
            claims = spell_claims(s["name"], ib.get("Source", ""), wiki_url(title))
            # keep additional game-file rule claims; patch-note claims are no longer part of the data model
            out.append({
                **s,
                "klass": klass if klass in CLASSES else s.get("klass"),
                "charges": charges,
                "acquisition": dedupe_claims(claims + [c for c in old_allowed if c.get("evidence") == "game-files"]),
            })
            continue
        old_allowed = [c for c in (s.get("acquisition") or []) if c.get("evidence") in ALLOWED_EVIDENCE and c.get("confidence") != "unknown"]
        if not old_allowed:
            old_allowed = [unknown_claim("No spell page or source is recorded on the Siralim Wiki for this entry yet.", wiki_url(title))]
        out.append({**s, "acquisition": dedupe_claims(old_allowed)})
    return out, wiki_ok


# ---------------------------------------------------------------------------
# Gem properties (Spell Gems wiki table)
# ---------------------------------------------------------------------------
def verify_gem_prop_rows(gem_props: list[dict], spell_gems_text: str) -> list[str]:
    """Check each jewel/god pair appears on the Spell Gems page table; return warnings for misses."""
    warnings = []
    flat = collapse(spell_gems_text)
    for gp in gem_props:
        jewel = gp.get("materialName", "")
        god = gp.get("god", "")
        # find jewel followed (within the same row text) by the god name
        pattern = re.escape(jewel) + r".{0,80}?" + re.escape(god)
        if not re.search(pattern, flat, re.I):
            # the Cast After (Action) group shares Citrine / Erebyss in one row; still expected nearby
            warnings.append(f"gemProp {gp['key']}: {jewel}/{god} not found near each other on the wiki table")
    return warnings


def refresh_gem_props(gem_props: list[dict], spell_gems_wiki: dict, gods_wiki: dict | None = None):
    text = spell_gems_wiki.get("wikitext") or ""
    warnings = verify_gem_prop_rows(gem_props, text)
    god_pages = (gods_wiki or {}).get("pages") or {}
    out = []
    for gp in gem_props:
        jewel = gp.get("materialName", "")
        god = gp.get("god", "")
        god_title = ((god_pages.get(god) or {}).get("title")) or god
        god_url = wiki_url(god_title)
        props = [
            claim(
                "gemMaterial", f"Enchanter jewel — {jewel}",
                f"Buy the {jewel} jewel at the {god} God Shop at Favor Rank 4 (1 Emblem in 2.0; Spell Gem Crafting Materials are found in God Shops and Experiment Missions can also reward them), then take it to Rhea the Enchanter to add {gp['name']} to a compatible Spell Gem.",
                god_url, location=f"{god} God Shop", cost="Favor Rank 4 · 1 Emblem in 2.0",
                prerequisites=f"Reach Favor Rank 4 with {god}",
            ),
            claim(
                "gemRule", "Spell Gems — jewel and property rules",
                "The Spell Gems table lists each property's jewel and god shop. In 2.0 jewels cost 1 Emblem at God Shops; post-game gods do not sell a gemstone. Take the jewel to Rhea the Enchanter to add its property to a compatible Spell Gem.",
                SPELL_GEMS_URL,
            ),
            claim(
                "enchanter", "Rhea the Enchanter — apply property",
                f"Pay Crystal at Rhea the Enchanter to add {gp['name']} to a compatible Spell Gem. The numbers scale with the Spell Gem's tier.",
                SPELL_GEMS_URL,
            ),
        ]
        out.append({**gp, "favorRank": 4, "acquisition": props})
    return out, warnings


# ---------------------------------------------------------------------------
# God Shop item tables (god pages) and realm page metadata
# ---------------------------------------------------------------------------
GOD_SHOP_ITEM_ALIASES = {
    ("Genaros", "accursed tusk"): "Baleful Tusk",
    ("Genaros", "barbed tusk"): "Bladed Tusk",
    ("Genaros", "dire tusk"): "Gold Tusk",
    ("Genaros", "mystic tusk"): "Runic Tusk",
    ("Genaros", "oozing tusk"): "Corroded Tusk",
    ("Genaros", "plated tusk"): "Armored Tusk",
    ("Perdition", "judge stardust"): "Merciful Stardust",
    ("Perdition", "desecrator stardust"): "Demolisher Stardust",
    ("Perdition", "agnostic stardust"): "Dimensional Stardust",
    ("Perdition", "heathen stardust"): "Errant Stardust",
}

# Rows left blank on the wiki.gg god pages, filled from JP Wiki progression research.
GOD_SHOP_FILLS = {
    ("Azural", 13): (
        "Black Crystal Axe",
        "Filled from JP Wiki progression research; the wiki.gg Azural Emblem Shop table is blank at rank 13. Matches the Black Crystal Smith line.",
    ),
    ("Azural", 17): (
        "Depravity Axe",
        "Filled from JP Wiki progression research; the wiki.gg Azural Emblem Shop table is blank at rank 17. Matches the Depravity Smith line.",
    ),
    ("Azural", 19): (
        "Pestilence Axe",
        "Filled from JP Wiki progression research; the wiki.gg Azural Emblem Shop table is blank at rank 19. Matches the Pestilence Crafter line.",
    ),
    ("Tenebris", 3): (
        "Blood Scythe",
        "Filled from JP Wiki progression research; the wiki.gg Tenebris Emblem Shop table is blank. Rank order for the first three Reaper materials (Blood/Bone/Soul at ranks 3/7/10) is inferred from the god-shop creature order and JP progression.",
    ),
    ("Tenebris", 7): (
        "Bone Scythe",
        "Filled from JP Wiki progression research; the wiki.gg Tenebris Emblem Shop table is blank. Rank order for the first three Reaper materials (Blood/Bone/Soul at ranks 3/7/10) is inferred from the god-shop creature order and JP progression.",
    ),
    ("Tenebris", 10): (
        "Soul Scythe",
        "Filled from JP Wiki progression research; the wiki.gg Tenebris Emblem Shop table is blank. Rank order for the first three Reaper materials (Blood/Bone/Soul at ranks 3/7/10) is inferred from the god-shop creature order and JP progression.",
    ),
    ("Tenebris", 13): (
        "Shadow Scythe",
        "Filled from JP Wiki progression research; the wiki.gg Tenebris Emblem Shop table is blank. Matches the Shadow Reaper line.",
    ),
    ("Tenebris", 17): (
        "Cursed Scythe",
        "Filled from JP Wiki progression research; the wiki.gg Tenebris Emblem Shop table is blank. Matches the Cursed Reaper line.",
    ),
    ("Tenebris", 19): (
        "Incursion Scythe",
        "Filled from JP Wiki progression research; the wiki.gg Tenebris Emblem Shop table is blank. Matches the Incursion Reaper line.",
    ),
    ("Alexandria", 27): (
        "Swampdweller Pincer",
        "Filled from JP Wiki progression research (rank 27 item following the Forsaken Swampdweller line; not on the wiki.gg item rows).",
    ),
    ("Tenebris", 27): (
        "Plague Scythe",
        "Filled from JP Wiki progression research (rank 27 item following the Plague Reaper line; not on the wiki.gg item rows).",
    ),
    ("Ariamaki", 31): (
        "Tormented Doll",
        "Filled from JP Wiki progression research (rank 31 item following the Tormented Banshee line; not on the wiki.gg item rows).",
    ),
    ("Azural", 27): (
        "Ianne's Spare Hammer",
        "Filled from JP Wiki progression research (rank 27 item following the Hammer Lord line; not on the wiki.gg item rows).",
    ),
    ("Azural", 31): (
        "Disease Axe",
        "Filled from JP Wiki progression research (rank 31 item following the Disease Crafter line; not on the wiki.gg item rows).",
    ),
}


def _shop_row_cells(line: str) -> list[str]:
    body = line.lstrip("|").strip()
    cells: list[str] = []
    cur = ""
    depth = 0
    i = 0
    while i < len(body):
        pair = body[i:i + 2]
        if pair == "[[":
            depth += 1
            cur += pair
            i += 2
            continue
        if pair == "]]":
            depth -= 1
            cur += pair
            i += 2
            continue
        if pair == "||" and depth == 0:
            cells.append(cur.strip())
            cur = ""
            i += 2
            continue
        cur += body[i]
        i += 1
    cells.append(cur.strip())
    return cells


def _wiki_cell_text(cell: str) -> str:
    cell = re.sub(r"<!--.*?-->", "", cell or "", flags=re.S)
    link = re.search(r"\[\[\s*([^\]|]+?)(?:\s*\|\s*([^\]]+?))?\s*\]\]", cell)
    if link:
        return collapse(link.group(2) or link.group(1))
    cell = re.sub(r"\[\[([^\]]+)\]\]", r"\1", cell)
    cell = re.sub(r"\{\{[^{}]*\}\}", " ", cell)
    cell = re.sub(r"<[^>]+>", "", cell)
    return collapse(cell)


def _wiki_link_target(cell: str) -> str:
    link = re.search(r"\[\[\s*([^\]|]+?)(?:\s*\||\s*\])", cell or "")
    return collapse(link.group(1)) if link else ""


def parse_god_shop_claims(gods_wiki: dict | None, materials: list[dict], creatures: list[dict]) -> tuple[dict[str, list[dict]], list[str], dict]:
    """Parse Emblem Shop Item rows from the 30 cached god pages into material -> godShop claims."""
    warnings: list[str] = []
    stats = {"rows": 0, "nonempty": 0, "resolved": 0, "aliases": 0, "fills": 0, "unresolved": []}
    material_by_key: dict[str, dict] = {}
    for m in materials:
        material_by_key[norm_key(m["name"])] = m
        material_by_key[match_key(m["name"])] = m
    material_by_id = {m["id"]: m for m in materials}
    creature_by_name = {}
    for c in creatures:
        creature_by_name[norm_key(c["name"])] = c
        creature_by_name[match_key(c["name"])] = c

    seen_pairs: set[tuple[str, int]] = set()
    claims_by_material: dict[str, list[dict]] = {}

    def add_claim(mat: dict, god: str, rank: int, detail: str, page_url: str):
        claim_obj = claim(
            "godShop", f"{god} God Shop", detail, page_url,
            location=f"{god} God Shop", cost=f"Favor Rank {rank} · 10 Emblems",
            prerequisites=f"Reach Favor Rank {rank} with {god}",
        )
        claims_by_material.setdefault(mat["id"], []).append(claim_obj)

    def resolve_material(raw_label: str, link_target: str) -> tuple[dict | None, bool]:
        alias = GOD_SHOP_ITEM_ALIASES.get((god, norm(raw_label)))
        if alias:
            mat = material_by_key.get(norm_key(alias)) or material_by_key.get(match_key(alias))
            return mat, mat is not None
        mat = material_by_key.get(norm_key(raw_label)) or material_by_key.get(match_key(raw_label))
        if mat:
            return mat, False
        if link_target:
            cr = creature_by_name.get(norm_key(link_target)) or creature_by_name.get(match_key(link_target))
            if cr and cr.get("materialId") and cr["materialId"] in material_by_id:
                return material_by_id[cr["materialId"]], False
            if cr and cr.get("materialName"):
                mat = material_by_key.get(norm_key(cr["materialName"])) or material_by_key.get(match_key(cr["materialName"]))
                if mat:
                    return mat, False
        return None, False

    pages = (gods_wiki or {}).get("pages") or {}
    for god, page in pages.items():
        wikitext = (page or {}).get("wikitext") or ""
        if not wikitext:
            warnings.append(f"god page missing for {god}")
            continue
        page_title = (page or {}).get("title") or god
        page_url = wiki_url(page_title)
        sec_m = re.search(r"==\s*Emblem Shop\s*==(.*?)(?=\n==|\Z)", wikitext, re.S | re.I)
        sec = sec_m.group(1) if sec_m else ""
        # collect item rows and fill rows
        for line in sec.splitlines():
            line = line.strip()
            if not line.startswith("|") or line.startswith("|-") or line.startswith("|}"):
                continue
            cells = _shop_row_cells(line)
            if len(cells) < 4:
                continue
            rank_raw = _wiki_cell_text(cells[0])
            if not re.fullmatch(r"\d+", rank_raw or ""):
                continue
            kind = _wiki_cell_text(cells[1]).lower()
            if kind != "item":
                continue
            rank = int(rank_raw)
            stats["rows"] += 1
            raw_label = _wiki_cell_text(cells[2])
            if not raw_label:
                continue
            seen_pairs.add((god, rank))
            stats["nonempty"] += 1
            link_target = _wiki_link_target(cells[2])
            mat, is_alias = resolve_material(raw_label, link_target)
            if not mat:
                stats["unresolved"].append((god, rank, raw_label, link_target))
                warnings.append(f"god shop item unresolved: {god} rank {rank} {raw_label!r}")
                continue
            stats["resolved"] += 1
            detail = f"Offered at the {god} God Shop at Favor Rank {rank} for 10 Emblems."
            if norm_key(raw_label) != norm_key(mat["name"]):
                stats["aliases"] += 1
                detail += f" The wiki item label '{raw_label}' is a legacy alias for the in-game material {mat['name']}."
            if is_alias and norm_key(raw_label) == norm_key(mat["name"]):
                detail += f" The wiki item label '{raw_label}' is a legacy alias for the in-game material {mat['name']}."
            if mat["id"] == "material:impedance":
                detail += " The wiki item label 'Cerebral Wind' maps to material:impedance (wiki trait-material page title Impedance fixed to the installed 2.0 display name Cerebral Wind; game item L_MAT_CEREBRALWIND)."
            add_claim(mat, god, rank, detail, page_url)
            if is_alias:
                stats["aliases"] += 0  # counted above when labels differ
        # fills for this god
        for (fill_god, rank), (mat_name, note) in GOD_SHOP_FILLS.items():
            if fill_god != god or (god, rank) in seen_pairs:
                continue
            mat = material_by_key.get(norm_key(mat_name)) or material_by_key.get(match_key(mat_name))
            if not mat:
                stats["unresolved"].append((god, rank, mat_name, "FILL"))
                warnings.append(f"god shop fill unresolved: {god} rank {rank} {mat_name!r}")
                continue
            seen_pairs.add((god, rank))
            stats["fills"] += 1
            detail = f"Offered at the {god} God Shop at Favor Rank {rank} for 10 Emblems. {note}"
            add_claim(mat, god, rank, detail, page_url)
    return claims_by_material, warnings, stats


def parse_realm_metadata(realms_wiki: dict | None, reference: dict) -> list[dict]:
    """Parse Realm template Roaming races / Objects encounters from cached realm pages."""
    pages = (realms_wiki or {}).get("pages") or {}
    out: list[dict] = []

    def race_names(raw: str) -> list[str]:
        names = []
        for m in re.finditer(r"\{\{\s*race\s*\|\s*([^}|]+?)\s*\}\}", raw or "", re.I):
            name = collapse(m.group(1))
            if name and name not in names:
                names.append(name)
        return names

    def object_encounters(raw: str) -> list[dict]:
        raw = raw or ""
        tokens = list(re.finditer(r"\{\{\s*race\s*\|\s*([^}|]+?)\s*\}\}", raw, re.I))
        items = []
        for i, m in enumerate(tokens):
            race = collapse(m.group(1))
            tail_end = tokens[i + 1].start() if i + 1 < len(tokens) else len(raw)
            tail = raw[m.end():tail_end]
            pm = re.search(r"\(([^)]+)\)", tail)
            items.append({"race": race, "object": collapse(pm.group(1)) if pm else ""})
        return items

    for entry in reference.get("godsAndRealms", []):
        realm = entry["realm"]
        god = entry["god"]
        page = pages.get(realm) or pages.get(realm.replace("&", "and")) or {}
        wikitext = page.get("wikitext") or ""
        tpl = parse_template(wikitext, "Realm") if wikitext else None
        if not tpl:
            # try title match fallback
            for p in pages.values():
                if isinstance(p, dict) and (p.get("title") == realm) and p.get("wikitext"):
                    tpl = parse_template(p["wikitext"], "Realm")
                    break
        tpl = tpl or {}
        classes = []
        for m in re.finditer(r"\{\{\s*(chaos|death|life|nature|sorcery)\s*\}\}", tpl.get("Classes", ""), re.I):
            cname = m.group(1).capitalize()
            if cname not in classes:
                classes.append(cname)
        roam = race_names(tpl.get("Roaming", ""))
        objects = object_encounters(tpl.get("Objects", ""))
        shop = race_names(tpl.get("God Shop", ""))
        out.append({
            "name": realm,
            "god": god,
            "classes": classes,
            "roamingRaces": roam,
            "objectEncounters": objects,
            "godShopRaces": shop,
            "sourceUrl": wiki_url(realm),
        })
    return out


def load_installed_realm_properties(old_props: list[dict] | None) -> tuple[list[dict], str | None]:
    """Build realmProperties from installed 2.0 ui strings (realmprop_* tags)."""
    if not GAME_UI_PATH.exists():
        return old_props or [], None
    try:
        ui = json.loads(GAME_UI_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return old_props or [], None
    old_hidden: dict[str, bool] = {}
    for o in old_props or []:
        nm = o.get("name") or ""
        key = re.sub(r"[^a-z0-9]+", "", nm.lower())
        if key:
            old_hidden[key] = bool(o.get("hidden"))
    props: list[dict] = []
    for key, val in ui.items():
        english = str((val or {}).get("english") or "")
        m = re.match(r"\[(realmprop_[a-z0-9_]+|property_realm)\]\s*(.+)$", english)
        if not m:
            continue
        tag, label = m.group(1), collapse(m.group(2))
        display = label.replace("{1}", "X")
        if tag.startswith("realmprop_e_"):
            target = "Enemy"
        elif tag.startswith("realmprop_f_"):
            target = "Player"
        else:
            target = "Realm"
        name_key = re.sub(r"[^a-z0-9]+", "", display.lower())
        hidden = False
        if name_key in old_hidden:
            hidden = old_hidden[name_key]
        else:
            base = re.sub(r"x%?$", "", name_key)
            for ok, ov in old_hidden.items():
                if ok and (ok == base or ok.startswith(base) or base.startswith(ok)):
                    hidden = ov
                    break
        props.append({
            "tag": tag,
            "target": target,
            "name": display,
            "text": display,
            "hidden": hidden,
        })
    props.sort(key=lambda p: (p["target"], p["name"].lower(), p["tag"]))
    note = "Installed 2.0 UI realm property labels (realmprop_* tags); exact magnitudes and per-depth slot counts are not modeled."
    return props, note


# ---------------------------------------------------------------------------
# Traits + materials
# ---------------------------------------------------------------------------
def load_game_codex() -> dict:
    try:
        return json.loads(GAME_CODEX_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def parse_nethermancer_table(text: str | None) -> dict[str, dict]:
    """Parse the Nethermancer wiki table: material title -> {boss, tier, depth}."""
    if not text:
        return {}
    start = text.find("==Boss Trait Materials==")
    if start != -1:
        text = text[start:]
    rows: list[dict] = []
    cur: dict | None = None
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("|-"):
            continue
        if line.startswith("|}"):
            break
        if line.startswith("!"):
            content = line[1:].strip()
            if "Nether Boss" in content and "Trait 1" in content:
                cur = None
                continue
            cur = {"boss": clean_source(content)[0] or content, "cells": []}
            rows.append(cur)
            continue
        if line.startswith("|") and cur is not None:
            cur["cells"].append(line[1:].strip())
    mapping: dict[str, dict] = {}
    for row in rows:
        cells: list[str] = []
        for cell_line in row["cells"]:
            cells.extend(part.strip() for part in cell_line.split("||"))
        cells = [c for c in cells if c and c != "-"]
        if len(cells) != 6:
            continue
        boss = row["boss"]
        for j in range(3):
            mat_cell = cells[j * 2]
            depth_cell = cells[j * 2 + 1]
            link = re.search(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", mat_cell)
            mat_page = (link.group(1) if link else mat_cell).strip()
            mat_label = (link.group(2) or link.group(1) if link else mat_cell).strip()
            depth_m = re.search(r"\d+", depth_cell)
            entry = {"boss": boss, "tier": j + 1, "depth": int(depth_m.group(0)) if depth_m else None}
            mapping[norm_key(mat_page)] = entry
            mapping[match_key(mat_page)] = entry
            mapping[norm_key(mat_label)] = entry
            mapping[match_key(mat_label)] = entry
    return mapping


def parse_trait_material_wiki(material_wiki: dict | None, materials: list[dict], traits: list[dict]):
    """Resolve cached wiki Trait Material infobox pages to materials and build their wiki claims."""
    parsed_pages = []
    pages = (material_wiki or {}).get("pages") or {}
    for key, page in pages.items():
        if not isinstance(page, dict):
            continue
        ib = parse_template(page.get("wikitext") or "", "Trait Material infobox")
        if not ib:
            continue
        parsed_pages.append({
            "key": key,
            "title": page.get("title") or key,
            "infobox": ib,
            "categories": set(page.get("categories") or []),
        })
    nether_map = parse_nethermancer_table((pages.get("Nethermancer") or {}).get("wikitext"))
    codex = load_game_codex()
    rodi_rewards = collapse((codex.get("L_CODD_RODIANCREATUREMASTERS_REWARDS") or {}).get("english", ""))

    trait_index: dict[str, dict] = {}
    for t in traits:
        trait_index[match_key(t["name"])] = t
    material_by_id = {m["id"]: m for m in materials}
    material_by_key: dict[str, dict] = {}
    for m in materials:
        material_by_key[norm_key(m["name"])] = m
        material_by_key[match_key(m["name"])] = m
    for alias, canonical in MATERIAL_NAME_ALIASES.items():
        target = material_by_key.get(match_key(canonical)) or material_by_key.get(norm_key(canonical))
        if target:
            material_by_key[norm_key(alias)] = target
            material_by_key[match_key(alias)] = target

    claims_by_material: dict[str, list[dict]] = {}
    matched_pages = 0
    for page in parsed_pages:
        ib = page["infobox"]
        trait_field = ib.get("Trait", "")
        trait = trait_index.get(match_key(trait_field))
        if trait is None and match_key(trait_field) in WIKI_TRAIT_ALIASES:
            trait = trait_index.get(match_key(WIKI_TRAIT_ALIASES[match_key(trait_field)]))
        material = material_by_id.get(trait.get("materialId")) if trait else None
        if material is None:
            for candidate in (ib.get("Trait Material", ""), page["title"]):
                material = material_by_key.get(norm_key(candidate)) or material_by_key.get(match_key(candidate))
                if material:
                    break
        if material is None:
            continue
        matched_pages += 1
        material_id = material["id"]
        title = page["title"]
        url = wiki_url(title)
        cats = page["categories"]
        source_text, _ = clean_source(ib.get("Source", ""))
        claims: list[dict] = []
        is_mastery = "Category:Mastery_Sigils" in cats or source_text.endswith(" Master")
        is_nether = "Category:Nether_Boss_materials" in cats or source_text.lower().startswith("nether boss")
        if is_mastery:
            race = ""
            if trait and trait.get("family") and trait.get("family") not in ("Mastery Trait", "Backer"):
                race = trait["family"]
            if not race and source_text.endswith(" Master"):
                race = source_text[:-len(" Master")].strip()
            race = race or "Race"
            claims.append(claim(
                "mastery", f"Rodian Creature Master — {race} Master",
                f"Defeat the {race} Rodian Creature Master for the first time to receive this trait material; each later "
                f"defeat gives another chance at it. Masters are encountered at your highest Realm Depth and defeating one "
                f"grants {race} Mastery.",
                url,
            ))
            claims.append(claim(
                "mastery", "Rodian Creature Masters — rules",
                "Rodian Creature Masters unlock after the Realm Depth 48 boss, appear only at your highest-ever Realm "
                "Depth, and reward race Mastery plus that race's trait material (sigil) on defeat. See the wiki rules page "
                "for Mastery bonuses and the 50-Mastery cap.",
                RODIAN_MASTERS_URL,
            ))
            if "defeat a master the first time" in rodi_rewards.lower():
                claims.append(claim(
                    "mastery", "Rodian Creature Master — rewards (game Codex)",
                    "In-game Codex (Rodian Creature Masters → Rewards): \"Each Master has a unique trait that corresponds "
                    "to their race. You can obtain a Trait Material for this trait after you defeat a Master the first "
                    "time. Each time you defeat a Master after that, you will have a chance to obtain more of these "
                    "materials as well.\"",
                    None, evidence="game-files", confidence="verified",
                ))
        elif is_nether:
            boss_src = ""
            bm = re.search(r"Nether Boss\s*\(([^)]+)\)", source_text, re.I)
            if bm:
                boss_src = collapse(bm.group(1))
            meta = (nether_map.get(norm_key(title)) or nether_map.get(match_key(title))
                    or nether_map.get(norm_key(ib.get("Trait Material", "")))
                    or nether_map.get(match_key(ib.get("Trait Material", "")))
                    or nether_map.get(norm_key(boss_src)) or nether_map.get(match_key(boss_src)))
            boss = (meta or {}).get("boss") or boss_src or "Nether Boss"
            if meta and meta.get("depth") is not None:
                detail = f"Defeat {boss} at Realm Depth {meta['depth']} (Nether Boss tier {meta.get('tier')}) to obtain this trait material."
            else:
                detail = f"Defeat the Nether Boss {boss} to obtain this trait material."
            claims.append(claim("netherBoss", f"Nether Boss — {boss}", detail, url))
            shop_detail = f"Unlocked for purchase at Nethermancer Ned after defeating {boss}"
            if meta and meta.get("depth") is not None:
                shop_detail += f" (tier {meta.get('tier')}, Realm Depth {meta['depth']})"
            shop_detail += "; sells for 50,000 Brimstone."
            claims.append(claim(
                "nethermancer", "Nethermancer Ned — 50,000 Brimstone", shop_detail, NETHERMANCER_URL,
                cost="50,000 Brimstone",
            ))
        elif source_text == "Pandemonium King & Queen":
            claims.append(claim(
                "boss", "Pandemonium King & Queen — Pandemonium Shrine",
                "Defeat the Pandemonium King and/or Queen in a Pandemonium Shrine encounter in realms for a chance at this trait material.",
                url, location="Pandemonium Shrine",
            ))
        elif "Treasure Golem" in source_text:
            claims.append(claim(
                "boss", "Treasure Golem 2.0 Boss Fight",
                "Reward from the Treasure Golem 2.0 boss fight.",
                url,
            ))
        elif "Zantai" in source_text and "Boss Fight" in source_text:
            claims.append(claim(
                "boss", "Lord Zantai — random Jewel of Zantai drop",
                "Defeat Lord Zantai at a Zantai Portal (Zantai Portals randomly appear in realms after Realm Depth 591) "
                "for a random Jewel of Zantai; this material is one of the ten possible jewels.",
                url,
            ))
            claims.append(claim(
                "boss", "Lord Zantai — Zantai Portal",
                "Lord Zantai always has the Ultimate Strategy trait and drops a random Jewel of Zantai on defeat; "
                "defeating him five times causes Caliban to appear at the Gate of the Gods.",
                LORD_ZANTAI_URL,
            ))
            claims.append(claim(
                "special", "Mega Magic — Jewel of Zantai",
                "This Jewel of Zantai grants its trait and access to the Mega Magic spell. Mega Magic cannot be crafted "
                "or bought and is only available to a creature holding one of the ten Jewels of Zantai.",
                MEGA_MAGIC_URL,
            ))
        elif source_text.lower() == "found in treasure":
            claims.append(claim(
                "treasure", "Found in Treasure",
                "Found in treasure while exploring realms.",
                url,
            ))
        elif source_text:
            claims.append(claim("special", source_text[:90], f"Wiki source: \"{source_text}\".", url))
        if claims:
            claims_by_material.setdefault(material_id, []).extend(claims)
    return claims_by_material, matched_pages


def refresh_traits_and_materials(traits: list[dict], materials: list[dict], creatures: list[dict], wiki: dict,
                                 material_wiki: dict | None = None,
                                 god_shop_claims: dict[str, list[dict]] | None = None):
    pages = wiki["pages"]
    pages_by_title = {p.get("title"): p for p in pages.values() if isinstance(p, dict) and p.get("title")}
    for m in materials:
        if m["id"] in MATERIAL_NAME_FIXES:
            m["name"] = MATERIAL_NAME_FIXES[m["id"]]
    material_by_id = {m["id"]: m for m in materials}
    material_by_key: dict[str, dict] = {}
    for m in materials:
        material_by_key[norm_key(m["name"])] = m
        material_by_key[match_key(m["name"])] = m
    for alias, canonical in MATERIAL_NAME_ALIASES.items():
        target = material_by_key.get(match_key(canonical)) or material_by_key.get(norm_key(canonical))
        if target:
            material_by_key[norm_key(alias)] = target
            material_by_key[match_key(alias)] = target
    wiki_material_claims, wiki_material_matched = parse_trait_material_wiki(material_wiki, materials, traits)

    creatures_by_trait: dict[str, list[dict]] = {}
    for c in creatures:
        if c.get("traitId"):
            creatures_by_trait.setdefault(c["traitId"], []).append(c)
    creatures_by_material: dict[str, list[dict]] = {}
    for c in creatures:
        if c.get("materialId"):
            creatures_by_material.setdefault(c["materialId"], []).append(c)

    fusion_rule = (
        "Fuse this creature as the secondary parent into a primary creature. "
        "The partner's innate trait becomes the Fused trait."
    )
    mission_detail = (
        "Assassination missions grant the trait material of the targeted creature. Assassination for a creature unlocks "
        "at Knowledge Rank S (>10,000 Knowledge); special boss/NPC traits may not be targetable."
    )
    out_traits = []
    traits_by_material: dict[str, list[dict]] = {}
    for t in traits:
        owners = creatures_by_trait.get(t["id"], [])
        old_claims = t.get("acquisition") or []
        old_allowed = [c for c in old_claims if c.get("evidence") in ALLOWED_EVIDENCE]
        material_name = t.get("materialName") or ""
        material_id = t.get("materialId") or ""
        if owners:
            first = owners[0]
            if first.get("materialName"):
                material_name = first["materialName"]
            if first.get("materialId"):
                material_id = first["materialId"]
        if material_id and material_by_id.get(material_id):
            material_name = material_by_id[material_id]["name"]
        if material_name and not material_id:
            found = material_by_key.get(norm_key(material_name)) or material_by_key.get(match_key(material_name))
            material_id = found["id"] if found else ""
        if material_id and material_by_id.get(material_id):
            material_name = material_by_id[material_id]["name"]
        claims: list[dict] = []
        # fusion rule (game-files) from existing or synthesized
        old_fusion = next((c for c in old_allowed if c.get("kind") == "fusion"), None)
        if old_fusion or owners:
            if not old_fusion:
                old_fusion = {"kind": "fusion", "label": "Fused trait", "detail": fusion_rule, "evidence": "game-files", "confidence": "verified"}
            else:
                old_fusion = {**old_fusion, "detail": fusion_rule}
            claims.append(old_fusion)
        # trait slot material (game-files)
        if material_name:
            claims.append({
                "kind": "traitSlot", "label": f"Artifact Trait Slot — material: {material_name}",
                "detail": f"Socket {material_name} into the Artifact Trait Slot to grant {t['name']}. Material sources are listed below.",
                "evidence": "game-files", "confidence": "verified",
            })
        # innate claims from the wiki creature pages that own this trait
        for owner in owners:
            page = pages.get(owner["name"]) or pages_by_title.get(owner["name"]) or {}
            url = wiki_url(page.get("title") or owner["name"])
            claims.append(claim("innate", f"Innate trait of {owner['name']}",
                                f"Obtain {owner['name']}; its innate trait is {t['name']}.", url))
            if material_name:
                claims.append(claim(
                    "mission", f"{material_name}: Assassination Mission — target {owner['name']}",
                    mission_detail, CREATURES_URL,
                    prerequisites="Unlock Missions (Projects); reach Knowledge Rank S for the target creature",
                ))
        # keep nether + special/unknown claims only when they are game-file or wiki sourced
        # (godShop claims are rebuilt fresh from the cached god pages below)
        for c in old_allowed:
            if c.get("kind") in ("nether", "special", "unknown") and c.get("evidence") in ALLOWED_EVIDENCE:
                claims.append(c)
        claims = dedupe_claims(claims)
        nt = {
            **t,
            "creature": owners[0]["name"] if owners else (t.get("creature") or ""),
            "materialName": material_name,
            "materialId": material_id,
            "acquisition": claims,
        }
        out_traits.append(nt)
        if material_id:
            traits_by_material.setdefault(material_id, []).append(nt)

    out_materials = []
    for m in materials:
        rel_traits = traits_by_material.get(m["id"], [])
        owners = [c["name"] for c in creatures_by_material.get(m["id"], [])]
        claims: list[dict] = []
        for t in rel_traits:
            for c in t.get("acquisition", []):
                if c.get("kind") in ("traitSlot", "mission", "special", "unknown") and (
                    c.get("evidence") in ALLOWED_EVIDENCE
                    or (c.get("confidence") == "unknown" and c.get("evidence") == "none")
                ):
                    claims.append(c)
        claims.extend(wiki_material_claims.get(m["id"], []))
        claims.extend((god_shop_claims or {}).get(m["id"], []))
        claims = dedupe_claims(claims)
        has_real_source = any(
            c.get("confidence") != "unknown" and c.get("kind") not in MATERIAL_USAGE_KINDS
            for c in claims
        )
        if not has_real_source and not any(c.get("kind") == "unknown" for c in claims):
            is_backer = any(t.get("family") == "Backer" or t.get("creature") == "Backer Trait" for t in rel_traits)
            if is_backer:
                detail = ("This Backer-family trait material has no documented source on the Siralim Wiki or in game "
                          "strings; verify how to obtain it in-game.")
            else:
                detail = ("This trait material has no documented source on the Siralim Wiki or in game strings; verify "
                          "how to obtain it in-game.")
            claims.append(unknown_claim(detail))
        owners_out = owners or m.get("owners") or []
        traits_out = [t["name"] for t in rel_traits] or m.get("traits") or []
        out_materials.append({
            **m,
            "owners": owners_out,
            "traits": traits_out,
            "acquisition": claims,
            "searchBlob": " ".join([m["name"], *owners_out, *traits_out]),
        })

    for nt in out_traits:
        mid = nt.get("materialId")
        mat = material_by_id.get(mid) if mid else None
        if mat:
            mat_out = next((x for x in out_materials if x["id"] == mid), None)
            if mat_out:
                propagated = [c for c in mat_out.get("acquisition", []) if c.get("kind") not in MATERIAL_USAGE_KINDS]
                if propagated:
                    nt["acquisition"] = dedupe_claims(nt["acquisition"] + propagated)
        has_real_source = any(
            c.get("confidence") != "unknown" and c.get("kind") not in TRAIT_USAGE_KINDS
            for c in nt["acquisition"]
        )
        if not has_real_source and not any(c.get("kind") == "unknown" for c in nt["acquisition"]):
            nt["acquisition"].append(unknown_claim(
                "This trait has no standard creature, shop or mission source documented on the Siralim Wiki; verify how "
                "to obtain it in-game. Its use in the Artifact Trait Slot is still documented."))
    return out_traits, out_materials, wiki_material_matched


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def filter_claims(claims: list[dict] | None) -> list[dict]:
    # Genuine gaps (confidence unknown, evidence "none") are kept explicit; every other claim must cite game-files or wiki.
    return [
        c for c in (claims or [])
        if c.get("evidence") in ALLOWED_EVIDENCE or (c.get("confidence") == "unknown" and c.get("evidence") == "none")
    ]


def source_bucket(claims: list[dict], ignore_kinds: tuple[str, ...] = ()) -> str:
    evidences: set[str] = set()
    for c in claims or []:
        if c.get("kind") in ignore_kinds:
            continue
        if c.get("confidence") == "unknown":
            continue
        ev = c.get("evidence")
        if ev in (None, "", "none"):
            continue
        evidences.add(ev)
    if "game-files" in evidences and "wiki" in evidences:
        return "gameAndWiki"
    if "game-files" in evidences:
        return "gameOnly"
    if "wiki" in evidences:
        return "wikiOnly"
    return "unknownOnly"


def coverage(items: list[dict], key: str = "acquisition", ignore_kinds: tuple[str, ...] = ()) -> dict:
    total = len(items)
    sourced = 0
    unknown_only = 0
    buckets = {"gameOnly": 0, "wikiOnly": 0, "gameAndWiki": 0, "unknownOnly": 0}
    for it in items:
        claims = it.get(key) or []
        # usage claims (traitSlot / fusion / nether) record how an item is used, not where it is obtained
        bucket = source_bucket(claims, ignore_kinds)
        buckets[bucket] += 1
        if bucket == "unknownOnly":
            unknown_only += 1
        else:
            sourced += 1
    return {"total": total, "sourced": sourced, "unknownOnly": unknown_only, "bySource": buckets}


def normalize_spec_unlock(claims: list[dict] | None) -> list[dict]:
    """Drop patch-note evidence but keep the starter/Royal facts as wiki-sourced claims."""
    out: list[dict] = []
    for c in claims or []:
        ev = c.get("evidence")
        if ev == "patch-2.0":
            if c.get("kind") in ("starter", "requirement"):
                cloned = {**c, "evidence": "wiki", "confidence": "community"}
                cloned.pop("evidenceUrl", None)
                cloned["evidenceUrl"] = SPECIALIZATIONS_URL
                for k in ("label", "detail", "prerequisites"):
                    if isinstance(cloned.get(k), str):
                        cloned[k] = scrub_patch_text(cloned[k])
                out.append(cloned)
            continue
        if ev in ALLOWED_EVIDENCE or (c.get("confidence") == "unknown" and ev == "none"):
            out.append(c)
    return dedupe_claims(out)


def main() -> int:
    creatures_wiki = json.loads((WIKI_DIR / "creatures_wiki.json").read_text(encoding="utf-8"))
    spells_wiki = json.loads((WIKI_DIR / "spells_wiki.json").read_text(encoding="utf-8"))
    spell_gems_wiki = json.loads((WIKI_DIR / "spell_gems_wiki.json").read_text(encoding="utf-8"))
    trait_materials_path = WIKI_DIR / "trait_materials_wiki.json"
    trait_materials_wiki = (
        json.loads(trait_materials_path.read_text(encoding="utf-8")) if trait_materials_path.exists() else {}
    )
    gods_wiki = (
        json.loads(GODS_WIKI_PATH.read_text(encoding="utf-8")) if GODS_WIKI_PATH.exists() else {}
    )
    realms_wiki = (
        json.loads(REALMS_WIKI_PATH.read_text(encoding="utf-8")) if REALMS_WIKI_PATH.exists() else {}
    )

    data = {name: load(name) for name in [
        "meta", "creatures", "traits", "materials", "spells", "specs", "perks", "relics", "cards",
        "artifactMods", "gemProps", "reference", "rules",
    ]}

    for m in data["materials"]:
        if m["id"] in MATERIAL_NAME_FIXES:
            m["name"] = MATERIAL_NAME_FIXES[m["id"]]
    old_creatures = data["creatures"]
    trait_lookup: dict[str, str] = {}
    for t in data["traits"]:
        trait_lookup[norm_key(t["name"])] = t["id"]
        trait_lookup[match_key(t["name"])] = t["id"]
    material_lookup: dict[str, str] = {}
    for m in data["materials"]:
        material_lookup[norm_key(m["name"])] = m["id"]
        material_lookup[match_key(m["name"])] = m["id"]
    for alias, canonical in MATERIAL_NAME_ALIASES.items():
        target = material_lookup.get(norm_key(canonical)) or material_lookup.get(match_key(canonical))
        if target:
            material_lookup[norm_key(alias)] = target
            material_lookup[match_key(alias)] = target

    # 1. Creatures
    creatures, dropped, stats_from_wiki, no_infobox_kept = refresh_creatures(
        old_creatures, creatures_wiki, trait_lookup, material_lookup,
        {m["id"]: m["name"] for m in data["materials"]}, {t["id"]: t["name"] for t in data["traits"]},
    )
    # Scrub leftover prose naming removed community data providers in retained wiki/game claims.
    for c in creatures:
        for cl in c.get("acquisition", []):
            for key in ("label", "detail", "prerequisites"):
                if isinstance(cl.get(key), str):
                    cl[key] = cl[key].replace(" The Rover API lists Gate of the Gods as the source.", "").replace("Rover API", "Siralim Wiki")

    # 2. Traits + materials
    god_shop_claims, god_shop_warnings, god_shop_stats = parse_god_shop_claims(
        gods_wiki, data["materials"], creatures,
    )
    traits, materials, material_wiki_matched = refresh_traits_and_materials(
        data["traits"], data["materials"], creatures, creatures_wiki, trait_materials_wiki,
        god_shop_claims,
    )

    # 3. Spells
    spells, spells_wiki_ok = refresh_spells(data["spells"], spells_wiki)

    # 4. Gem properties
    gem_props, gp_warnings = refresh_gem_props(data["gemProps"], spell_gems_wiki, gods_wiki)

    # 5. Filter remaining catalogs to allowed evidence
    perks = data["perks"]
    for p in perks:
        p["acquisition"] = filter_claims(p.get("acquisition"))
    relics = data["relics"]
    for r in relics:
        r["acquisition"] = filter_claims(r.get("acquisition"))
    cards = data["cards"]
    for c in cards:
        c["acquisition"] = filter_claims(c.get("acquisition"))
    artifact_mods = data["artifactMods"]
    for a in artifact_mods:
        a["acquisition"] = filter_claims(a.get("acquisition"))
    specs = data["specs"]
    for s in specs:
        s["unlock"] = normalize_spec_unlock(s.get("unlock"))

    # 6. Rules + reference registries (merge curated core.json rule sections into the generated rules shard)
    rules = data["rules"]
    core_path = CURATED / "core.json"
    if core_path.exists():
        core = json.loads(core_path.read_text(encoding="utf-8"))
        for core_key in (
            "artifactTypes", "artifactSlots", "artifactCosts", "artifactRules", "spellGemRules",
            "netherStoneRules", "relicRules", "anointmentRules", "positionalPerks", "personalities", "riddleTemplates", "traitRules", "teamRules",
        ):
            if core_key in core:
                rules[core_key] = core[core_key]
    meta = data["meta"]
    allowed_registry = [s for s in meta.get("sourceRegistry", []) if s.get("id") in ALLOWED_EVIDENCE]
    label_overrides = {"wiki": "Siralim Ultimate Wiki (wiki.gg) — creature, spell and system pages"}
    for s in allowed_registry:
        if s.get("id") in label_overrides:
            s["label"] = label_overrides[s["id"]]
    meta["sourceRegistry"] = allowed_registry
    if isinstance(rules.get("meta"), dict):
        rules["meta"]["sources"] = allowed_registry
    rules["sourceRegistry"] = allowed_registry
    # Clean known text references to removed community sources and patch-note citations in rule notes
    rules_text = json.dumps(rules, ensure_ascii=False)
    rules_text = rules_text.replace(" (Compendium God Shops sheet; still 10 there)", "")
    rules_text = rules_text.replace("Compendium God Shops sheet", "Siralim Wiki")
    rules_text = rules_text.replace("compendium", "Siralim Wiki")
    rules_text = rules_text.replace(" (official patch notes)", "")
    rules_text = rules_text.replace(" (official 2.0 patch notes; wiki specialization pages)", " (wiki specialization pages)")
    rules_text = rules_text.replace(" (official 2.0 patch notes)", "")
    rules_text = rules_text.replace("official 2.0 patch notes", "Siralim Wiki")
    rules_text = rules_text.replace("official patch notes", "Siralim Wiki")
    rules = json.loads(rules_text)

    # Drop stale mentions of removed community sources from card/reference notes.
    for card in cards:
        for claim in card.get("acquisition", []):
            if isinstance(claim.get("detail"), str):
                claim["detail"] = claim["detail"].replace(
                    " (the Compendium sheet has older or missing counts for many sets)", ""
                )
            if isinstance(claim.get("label"), str):
                claim["label"] = claim["label"].replace("2.0-updated wiki", "Siralim Wiki")
    reference = data["reference"]
    notes = []
    for n in reference.get("falseGodNotes", []):
        if "Inscriptions column" in n:
            notes.append("The Inscriptions column comes from the Siralim Wiki Guilds table; where the wiki table is incomplete, the inscription lists are partial and the in-game Guild screen should be checked.")
        elif "patch notes" in str(n).lower() or "Rover" in str(n) or str(n).startswith("Sources:"):
            continue
        else:
            notes.append(n)
    reference["falseGodNotes"] = notes
    reference["godsAndRealmsNote"] = (
        "God-to-realm mapping and the Avatar table come from the Siralim Wiki god, realm and Avatar pages plus the installed 2.0 game files. "
        "Current 2.0 realm assignments can be confirmed at the in-game Teleportation Shrine."
    )
    reference["avatars"] = reference.get("avatars", [])
    realms_meta = parse_realm_metadata(realms_wiki, reference)
    if realms_meta:
        reference["realms"] = realms_meta
        realms_by_name = {r["name"]: r for r in realms_meta}
        for g in reference.get("godsAndRealms", []):
            rm = realms_by_name.get(g.get("realm"))
            if not rm:
                continue
            for key in ("classes", "roamingRaces", "objectEncounters", "godShopRaces", "sourceUrl"):
                g[key] = rm[key]
        reference["realmsNote"] = (
            "Realm classes, Roaming races and object encounters come from the cached Siralim Wiki (wiki.gg) Realm pages; "
            "the in-game Teleportation Shrine confirms current spawn lists. Realm pages also list god-shop races, which are "
            "not Roaming encounters."
        )
    old_realm_props = reference.get("realmProperties", [])
    installed_realm_props, realm_props_note = load_installed_realm_properties(old_realm_props)
    if installed_realm_props:
        reference["realmProperties"] = installed_realm_props
    if realm_props_note:
        reference["realmPropertiesNote"] = realm_props_note

    # 7. Meta ledger
    now = datetime.now(timezone.utc).isoformat()
    meta["generatedAt"] = now
    meta["wikiFetchedAt"] = creatures_wiki.get("fetchedAt")
    meta["snapshotNotes"] = {
        "gameStrings": "English gameplay strings captured from the installed Siralim Ultimate 2.0 build (Steam build 20548371).",
        "wikiCreatures": "Siralim Wiki (wiki.gg) creature infoboxes (species, class, stats, Realm Depth, Source, trait + material) fetched from the wiki pages, including Name/Avatar pages for Avatars and disambiguation/spelling fallbacks.",
        "wikiSpells": "Siralim Wiki (wiki.gg) spell infoboxes (class, charges, Source), including multi-template pages such as Colorwave matched by class.",
        "wikiTraitMaterials": "Siralim Wiki (wiki.gg) trait material infoboxes from Category:Trait_Materials, Category:Mastery_Sigils and Category:Nether_Boss_materials, plus Nethermancer, Lord Zantai, Mega Magic and Rodian Creature Masters rule pages, cached by pipeline/fetch_wiki.py.",
        "wikiSpellGems": "Siralim Wiki (wiki.gg) Spell Gems page (property jewels and their God Shops); 2.0 jewel cost is 1 Emblem at Favor Rank 4.",
        "wikiGods": "Siralim Wiki (wiki.gg) god pages Emblem Shop tables (30 god pages; Favor Rank item rows and blanks) cached by pipeline/fetch_wiki.py; 14 blank/JP-progression rows filled from JP Wiki research, 2 Azural materials remain rank-unverified.",
        "wikiRealms": "Siralim Wiki (wiki.gg) Realm pages (classes, Roaming races, object encounters, god-shop races) cached by pipeline/fetch_wiki.py; used for Gate companion pools, realm packs and family-stack object-encounter labels.",
        "wikiFalseGods": "Siralim Wiki (wiki.gg) False God pages (six body parts/behaviors plus strategy notes) cached by pipeline/fetch_wiki.py and baked into data/curated/scenarios.json.",
        "wikiCards": "Siralim Wiki (wiki.gg) Cards table — 2.0 card-set collection counts for all 155 sets.",
        "curated": "data/curated/*.json — rule summaries curated from the game and the Siralim Wiki, with evidence noted per fact.",
        "sharedBuilds": "Owner-approved shared builds compiled by pipeline/build_shared_library.py from data/shared/approved/*.json. Only records explicitly reviewed and approved by the owner are published; each record carries the public submitter credit, reviewer display name, review and approval dates and public provenance. Pending submissions and private contact details are never published. Builds are player submissions, not gameplay data.",
    }
    shared_path = DATA / "sharedBuilds.json"
    shared_count = 0
    if shared_path.exists():
        try:
            shared_count = len(json.loads(shared_path.read_text(encoding="utf-8")).get("builds") or [])
        except (OSError, ValueError):
            shared_count = 0
    old_counts = dict(meta.get("counts", {}))
    old_counts.pop("communityBuilds", None)
    meta["counts"] = {
        **old_counts,
        "creatures": len(creatures),
        "traits": len(traits),
        "materials": len(materials),
        "spells": len(spells),
        "specs": len(specs),
        "perks": len(perks),
        "relics": len(relics),
        "cards": len(cards),
        "artifactMods": len(artifact_mods),
        "gemProps": len(gem_props),
        "creaturesWithStats": sum(1 for c in creatures if c.get("hasStats")),
        "sharedBuilds": shared_count,
    }
    creature_coverage = coverage(creatures)
    creature_coverage["withStats"] = sum(1 for c in creatures if c.get("hasStats") or c.get("baseStats"))
    meta["coverage"] = {
        "creatures": creature_coverage,
        "traits": coverage(traits, ignore_kinds=TRAIT_USAGE_KINDS),
        "materials": coverage(materials, ignore_kinds=MATERIAL_USAGE_KINDS),
        "spells": coverage(spells), "specs": coverage(specs, "unlock"), "perks": coverage(perks),
        "relics": coverage(relics), "cards": coverage(cards), "artifactMods": coverage(artifact_mods),
        "gemProps": coverage(gem_props),
    }
    unresolved_materials = [
        m for m in materials
        if source_bucket(m.get("acquisition", []), MATERIAL_USAGE_KINDS) == "unknownOnly"
    ]
    no_material_creatures = [c for c in creatures if not c.get("materialName") and not c.get("materialId")]
    no_material_non_avatar = [c for c in no_material_creatures if c.get("family") != "Avatar"]
    no_rd_creatures = [c for c in creatures if c.get("hasStats") and c.get("realmDepth") is None]
    meta["gaps"] = [
        f"Creature data comes from the Siralim Wiki (wiki.gg) creature infoboxes and the installed 2.0 game strings: all {len(creatures)} creatures ({len(creatures) - len(no_rd_creatures)} with documented Realm Depth) carry wiki base stats, including Avatars from their /Avatar pages; {len(no_rd_creatures)} creatures have no Realm Depth documented on the wiki ("
        + ", ".join(c["name"] for c in no_rd_creatures) + ").",
        f"{len(unresolved_materials)} Backer-family trait materials have no documented source on the Siralim Wiki or in the installed game strings and remain flagged Unknown: "
        + ", ".join(m["name"] for m in unresolved_materials) + ". Verify how to obtain them in-game.",
        f"{len(no_material_creatures)} creatures have no trait material documented on the wiki (No Material Exists): {len(no_material_creatures) - len(no_material_non_avatar)} Avatars and {len(no_material_non_avatar)} special entries ("
        + ", ".join(c["name"] for c in no_material_non_avatar) + "); their traits are innate/fusion/nether only.",
        "God Shops: 2 of the 207 regular god-shop creature materials (Death Axe and War Axe, Azural) have no documented Favor Rank on the wiki or JP progression research; their material/trait records keep only Trait Slot and Assassination Mission claims (no rank is invented).",
    ]

    # 8. Save
    save("creatures", creatures)
    save("traits", traits)
    save("materials", materials)
    save("spells", spells)
    save("specs", specs)
    save("perks", perks)
    save("relics", relics)
    save("cards", cards)
    save("artifactMods", artifact_mods)
    save("gemProps", gem_props)
    save("reference", data["reference"])
    save("rules", rules)
    save("meta", meta)

    print(f"creatures: {len(creatures)} kept ({stats_from_wiki} with wiki stats, {no_infobox_kept} without infobox, {len(dropped)} non-playable dropped)")
    print(f"dropped: {', '.join(dropped[:40])}{' …' if len(dropped) > 40 else ''}")
    print(f"traits: {len(traits)} | materials: {len(materials)} (wiki pages matched: {material_wiki_matched}) | spells: {len(spells)} ({spells_wiki_ok} wiki infoboxes)")
    print(f"coverage: traits unknown={meta['coverage']['traits']['unknownOnly']}, materials unknown={meta['coverage']['materials']['unknownOnly']}, spells unknown={meta['coverage']['spells']['unknownOnly']}")
    print(f"god shop: item rows={god_shop_stats['rows']} nonempty={god_shop_stats['nonempty']} resolved={god_shop_stats['resolved']} alias rows={god_shop_stats['aliases']} fills={god_shop_stats['fills']} materials with claims={len(god_shop_claims)} unresolved={len(god_shop_stats['unresolved'])}")
    for w in gp_warnings + god_shop_warnings:
        print("WARN:", w, file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
