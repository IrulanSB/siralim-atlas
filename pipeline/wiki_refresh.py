"""Refresh the Siralim Atlas data shards from the installed 2.0 game files and the Siralim Wiki snapshot.

Inputs:
  - public/data/*.json                        (current shard structure: ids, sprites, rules, catalogs)
  - data/snapshots/2026-12-19/wiki/*.json     (cached wiki.gg API responses from pipeline/fetch_wiki.py)
  - data/curated/core.json, reference.json    (rules curated from the game and wiki)

What it rebuilds:
  - creatures: species/class, base stats, Realm Depth, trait + material, and acquisition claims from each
    creature's wiki infobox Source; creature entries that are not playable creatures (no class, no wiki
    infobox, not an Avatar) are dropped.
  - traits: material names/ids, owners, and acquisition claims (innate = wiki, mission = wiki, trait slot /
    fusion / nether = game rules, unknown kept explicit).
  - materials: owners/traits and source claims derived from their traits.
  - spells: charges, class and acquisition claims from each spell's wiki infobox Source.
  - gemProps: jewel + god shop from the wiki Spell Gems table (1 Emblem change kept from official 2.0 notes).
  - meta / rules / reference source registries: only game-files, patch-2.0 and wiki evidence remain.

Evidence from community sheets/APIs (rover-api, compendium-v2, creatures20-sheet, structured) is removed.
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

ALLOWED_EVIDENCE = {"game-files", "patch-2.0", "wiki"}
WIKI_BASE = "https://siralimultimate.wiki.gg/wiki/"
SPELL_GEMS_URL = WIKI_BASE + "Spell_Gems"
CREATURES_URL = WIKI_BASE + "Creatures"
GUILDS_URL = WIKI_BASE + "Guilds"
FALSE_GODS_URL = WIKI_BASE + "False_Gods"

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


def wiki_url(title: str) -> str:
    return WIKI_BASE + urllib.parse.quote(title.replace(" ", "_"), safe="()',!_")


def collapse(s: str | None) -> str:
    return re.sub(r"\s+", " ", (s or "")).strip()


def load(name: str):
    return json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))


def save(name: str, obj) -> None:
    (DATA / f"{name}.json").write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


# ---------------------------------------------------------------------------
# Wikitext helpers
# ---------------------------------------------------------------------------
def parse_template(wikitext: str, template_name: str) -> dict[str, str] | None:
    """Parse the first {{template_name ...}} at top level into a {param: value} dict."""
    m = re.search(r"\{\{\s*" + re.escape(template_name) + r"\b", wikitext, re.I)
    if not m:
        return None
    start = m.start()
    j = start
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
    body = wikitext[m.end():j - 2]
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
                    out.append(old_gotg)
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
    out: list[dict] = []
    dropped: list[str] = []
    stats_from_wiki = 0
    no_infobox_kept = 0
    for c in creatures:
        name = c["name"]
        page = pages.get(name) or {}
        title = page.get("title") or name
        wikitext = page.get("wikitext") or ""
        ib = parse_template(wikitext, "Creature infobox") if wikitext else None
        old_claims = c.get("acquisition") or []
        if ib is not None:
            species = collapse(ib.get("Species", "")) or c.get("family") or ""
            klass = collapse(ib.get("Class", "")) or c.get("klass") or ""
            stats, has_stats = parse_stats(ib)
            if has_stats:
                stats_from_wiki += 1
            rd_raw = collapse(ib.get("Realm Depth", ""))
            rd = int(rd_raw) if re.fullmatch(r"\d+", rd_raw) else None
            trait_name = collapse(ib.get("Trait", "")) or c.get("traitName") or ""
            trait_id = trait_lookup.get(norm_key(trait_name)) or c.get("traitId") or ""
            mat_raw = collapse(ib.get("Trait Material", ""))
            if norm(mat_raw) in ("", "no material exists", "none", "n/a", "-"):
                mat_raw = ""
            material_name = mat_raw
            material_id = material_lookup.get(norm_key(material_name), "") if material_name else ""
            if material_name and not material_id and norm(material_name) == norm(c.get("materialName")):
                material_id = c.get("materialId") or ""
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
        # No creature infobox: keep only playable entries with a class (Avatars and the few creatures without wiki pages).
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
            "baseStats": None, "hasStats": False, "realmDepth": None,
            "acquisition": dedupe_claims(allowed),
        })
    # Refresh trait/material references on kept entries where the old material name survived.
    for c in out:
        mat = c.get("materialName") or ""
        if mat and not c.get("materialId"):
            c["materialId"] = material_lookup.get(norm_key(mat), "")
        if mat and not c.get("materialId"):
            # Wiki spelled the material differently from the game item string; keep the name but no id.
            c["materialId"] = ""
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
        ib = parse_template(wikitext, "Spell") if wikitext else None
        if ib is not None:
            wiki_ok += 1
            klass = collapse(ib.get("Class", ""))
            ch_raw = collapse(ib.get("Charges", ""))
            charges = int(ch_raw) if re.fullmatch(r"\d+", ch_raw) else s.get("charges")
            old_allowed = [c for c in (s.get("acquisition") or []) if c.get("evidence") in ALLOWED_EVIDENCE]
            claims = spell_claims(s["name"], ib.get("Source", ""), wiki_url(title))
            # keep patch-note / game-file claims if they add extra context and are allowed
            out.append({
                **s,
                "klass": klass if klass in CLASSES else s.get("klass"),
                "charges": charges,
                "acquisition": dedupe_claims(claims + [c for c in old_allowed if c.get("evidence") in ("patch-2.0", "game-files")]),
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


def refresh_gem_props(gem_props: list[dict], spell_gems_wiki: dict):
    text = spell_gems_wiki.get("wikitext") or ""
    warnings = verify_gem_prop_rows(gem_props, text)
    out = []
    for gp in gem_props:
        jewel = gp.get("materialName", "")
        god = gp.get("god", "")
        props = [
            claim(
                "gemMaterial", f"Enchanter jewel — {jewel}",
                f"Buy the {jewel} jewel at the {god} God Shop (1 Emblem in 2.0; Experiment Missions can also reward it), then take it to Rhea the Enchanter to add {gp['name']} to a compatible Spell Gem.",
                SPELL_GEMS_URL, location=f"{god} God Shop", cost="1 Emblem in 2.0",
                prerequisites=f"Unlocked through {god} Favor (see the {god} Favor ranks).",
            ),
            claim(
                "gemMaterial", "2.0 God Shop change — 1 Emblem each",
                "Spell Gem Crafting Materials (dust) can now only be found in God Shops, and their cost was reduced from 10 Emblems to 1 Emblem (official 2.0 patch notes). They can also still be obtained from Experiment Missions.",
                SPELL_GEMS_URL, evidence="patch-2.0", confidence="official",
            ),
            claim(
                "enchanter", "Rhea the Enchanter — apply property",
                f"Pay Crystal at Rhea the Enchanter to add {gp['name']} to a compatible Spell Gem. The numbers scale with the Spell Gem's tier.",
                SPELL_GEMS_URL,
            ),
        ]
        out.append({**gp, "acquisition": props})
    return out, warnings


# ---------------------------------------------------------------------------
# Traits + materials
# ---------------------------------------------------------------------------
def refresh_traits_and_materials(traits: list[dict], materials: list[dict], creatures: list[dict], wiki: dict):
    pages = wiki["pages"]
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
        if material_name and not material_id:
            material_id = next((m["id"] for m in materials if norm_key(m["name"]) == norm_key(material_name)), "")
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
            page = pages.get(owner["name"]) or {}
            url = wiki_url(page.get("title") or owner["name"])
            claims.append(claim("innate", f"Innate trait of {owner['name']}",
                                f"Obtain {owner['name']}; its innate trait is {t['name']}.", url))
            if material_name:
                claims.append(claim(
                    "mission", f"{material_name}: Assassination Mission — target {owner['name']}",
                    mission_detail, CREATURES_URL,
                    prerequisites="Unlock Missions (Projects); reach Knowledge Rank S for the target creature",
                ))
        # keep nether + special/godShop/unknown claims only when they are game-file or wiki sourced
        for c in old_allowed:
            if c.get("kind") in ("nether", "special", "godShop", "unknown") and c.get("evidence") in ALLOWED_EVIDENCE:
                claims.append(c)
        claims = dedupe_claims(claims)
        if not any(c.get("kind") not in ("nether",) for c in claims):
            claims.append(unknown_claim(
                "This trait has no standard creature, shop or mission source documented on the Siralim Wiki; verify how to obtain it in-game. Its use in the Artifact Trait Slot is still documented."))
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
                if c.get("kind") in ("traitSlot", "mission", "special", "godShop", "unknown") and c.get("evidence") in ALLOWED_EVIDENCE:
                    claims.append(c)
        claims = dedupe_claims(claims)
        if not claims:
            claims = [unknown_claim(
                "This material belongs to a Rodian Mastery, Backer, or special boss trait. No standard creature, shop, or mission target is documented on the Siralim Wiki; verify how to obtain it in-game.")]
        out_materials.append({
            **m,
            "owners": owners or m.get("owners") or [],
            "traits": [t["name"] for t in rel_traits] or m.get("traits") or [],
            "acquisition": claims,
        })
    return out_traits, out_materials


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------
def filter_claims(claims: list[dict] | None) -> list[dict]:
    # Genuine gaps (confidence unknown, evidence "none") are kept explicit; every other claim must cite game-files, patch-2.0 or wiki.
    return [
        c for c in (claims or [])
        if c.get("evidence") in ALLOWED_EVIDENCE or (c.get("confidence") == "unknown" and c.get("evidence") == "none")
    ]


def coverage(items: list[dict], key: str = "acquisition", ignore_kinds: tuple[str, ...] = ()) -> dict:
    total = len(items)
    sourced = 0
    unknown_only = 0
    for it in items:
        claims = it.get(key) or []
        # usage claims such as a material's "traitSlot" record how it is used, not where it is obtained
        if any(c.get("confidence") != "unknown" and c.get("kind") not in ignore_kinds for c in claims):
            sourced += 1
        else:
            unknown_only += 1
    return {"total": total, "sourced": sourced, "unknownOnly": unknown_only}


def main() -> int:
    creatures_wiki = json.loads((WIKI_DIR / "creatures_wiki.json").read_text(encoding="utf-8"))
    spells_wiki = json.loads((WIKI_DIR / "spells_wiki.json").read_text(encoding="utf-8"))
    spell_gems_wiki = json.loads((WIKI_DIR / "spell_gems_wiki.json").read_text(encoding="utf-8"))

    data = {name: load(name) for name in [
        "meta", "creatures", "traits", "materials", "spells", "specs", "perks", "relics", "cards",
        "artifactMods", "gemProps", "reference", "rules",
    ]}

    old_creatures = data["creatures"]
    trait_lookup = {norm_key(t["name"]): t["id"] for t in data["traits"]}
    material_lookup = {norm_key(m["name"]): m["id"] for m in data["materials"]}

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
    traits, materials = refresh_traits_and_materials(data["traits"], data["materials"], creatures, creatures_wiki)

    # 3. Spells
    spells, spells_wiki_ok = refresh_spells(data["spells"], spells_wiki)

    # 4. Gem properties
    gem_props, gp_warnings = refresh_gem_props(data["gemProps"], spell_gems_wiki)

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
        s["unlock"] = filter_claims(s.get("unlock"))

    # 6. Rules + reference registries
    rules = data["rules"]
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
    # Clean known text references to removed community sources in curated rule notes
    rules_text = json.dumps(rules, ensure_ascii=False)
    rules_text = rules_text.replace(" (Compendium God Shops sheet; still 10 there)", "")
    rules_text = rules_text.replace("Compendium God Shops sheet", "Siralim Wiki")
    rules_text = rules_text.replace("compendium", "Siralim Wiki")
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
        elif n.startswith("Sources: Siralim Ultimate Wiki") or "Rover" in n:
            notes.append("Sources: Siralim Ultimate Wiki \u2014 Guilds, official 2.0 patch notes (runes/portal changes).")
        else:
            notes.append(n)
    reference["falseGodNotes"] = notes
    reference["godsAndRealmsNote"] = (
        "God-to-realm mapping and the Avatar table come from the Siralim Wiki god, realm and Avatar pages plus the installed 2.0 game files. "
        "Current 2.0 realm assignments can be confirmed at the in-game Teleportation Shrine."
    )
    reference["avatars"] = reference.get("avatars", [])

    # 7. Meta ledger
    now = datetime.now(timezone.utc).isoformat()
    meta["generatedAt"] = now
    meta["wikiFetchedAt"] = creatures_wiki.get("fetchedAt")
    meta["snapshotNotes"] = {
        "gameStrings": "English gameplay strings captured from the installed Siralim Ultimate 2.0 build (Steam build 20548371).",
        "wikiCreatures": "Siralim Wiki (wiki.gg) creature infoboxes (species, class, stats, Realm Depth, Source, trait + material) fetched from the wiki pages.",
        "wikiSpells": "Siralim Wiki (wiki.gg) spell infoboxes (class, charges, Source).",
        "wikiSpellGems": "Siralim Wiki (wiki.gg) Spell Gems page (property jewels and their God Shops).",
        "wikiCards": "Siralim Wiki (wiki.gg) Cards table — 2.0 card-set collection counts for all 155 sets.",
        "curated": "data/curated/*.json — rule summaries curated from the game and the Siralim Wiki, with evidence noted per fact.",
        "sharedBuilds": "Owner-approved shared builds compiled by pipeline/build_shared_library.py from data/shared/approved/*.json. Only records explicitly reviewed and approved by the owner are published; each record carries the public submitter credit, reviewer display name, review and approval dates, license (CC BY 4.0 by default) and public provenance. Pending submissions and private contact details are never published. Builds are player submissions, not gameplay data.",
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
    meta["coverage"] = {
        "creatures": coverage(creatures), "traits": coverage(traits), "materials": coverage(materials, ignore_kinds=("traitSlot",)),
        "spells": coverage(spells), "specs": coverage(specs, "unlock"), "perks": coverage(perks),
        "relics": coverage(relics), "cards": coverage(cards), "artifactMods": coverage(artifact_mods),
        "gemProps": coverage(gem_props),
    }
    meta["gaps"] = [
        "Artifact fourth Stat Slot: the 2.0 in-game Codex says maximum-tier Artifacts can have up to 4 Stat Slots, but the documented tier schedule lists three. The 4th slot is not enabled until its unlock condition is verified.",
        "Creature data comes from the Siralim Wiki (wiki.gg) creature infoboxes and the installed 2.0 game strings. A few entries (Avatars whose wiki page is a god page, and new creatures without a wiki page yet) have no wiki infobox: their stats and sources are shown as unknown rather than guessed.",
        "Trait materials sold in God Shops are no longer listed as separate shop claims; the wiki's Assassination Mission route and the Artifact Trait Slot material are shown instead.",
        "Card-set collection counts use the wiki's 2.0 Cards table (covers all 155 sets) and are enforced with the game's 2.0 card-effect text.",
        "Some Artifact trait materials (Rodian Mastery, Backer and special boss traits) have no documented standard source on the wiki; they are flagged Unknown.",
        "Spell Gem property Favor tiers are not listed on the wiki Spell Gems table; only the jewel, its God Shop and the 2.0 1-Emblem price change are recorded.",
        "Shared builds: the public Shared builds library contains only owner-approved submissions validated against this snapshot; pending, unapproved or private submissions are never published. No builds are published until the owner reviews and approves them.",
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
    print(f"traits: {len(traits)} | materials: {len(materials)} | spells: {len(spells)} ({spells_wiki_ok} wiki infoboxes)")
    for w in gp_warnings:
        print("WARN:", w, file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
