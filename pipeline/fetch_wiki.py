"""Fetch the Siralim Wiki pages used as the app's creature / spell / material source data.

Only reads the public wiki.gg MediaWiki API and writes the cached wikitext snapshot under
data/snapshots/<date>/wiki/ so downstream builds stay reproducible offline.

Usage:
    python pipeline/fetch_wiki.py            # uses the snapshot date in data/snapshots (latest)
"""
from __future__ import annotations

import json
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SNAPSHOT = ROOT / "data" / "snapshots" / "2026-12-19"
WIKI_DIR = SNAPSHOT / "wiki"
DATA = ROOT / "public" / "data"
API = "https://siralimultimate.wiki.gg/api.php"
UA = {"User-Agent": "SiralimAtlas/0.2 (personal offline build planner)"}

# Names whose wiki page uses a different title (typos / disambiguation pages).
CREATURE_ALIASES = {
    "Avaritia Sin": "Avarita Sin",
    "Gloopdiator": "Gloopidator",
    "Grom'Met": "Grom\u2019met",
    "Manticore Conqueror": "Manticore Conquerer",
    "Nightmare": "Nightmare (Creature)",
    "Phenominal Possum": "Phenomenal Possum",
}

MATERIAL_CATEGORIES = [
    "Category:Trait_Materials",
    "Category:Mastery_Sigils",
    "Category:Nether_Boss_materials",
]
MATERIAL_EXTRA_PAGES = [
    "Nethermancer",
    "Rodian Creature Masters",
    "Lord Zantai",
    "Mega Magic",
    "Pandemonium Shrine",
]


def api(params: dict) -> dict:
    url = f"{API}?{urllib.parse.urlencode(params)}"
    for attempt in range(4):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=45) as res:
                return json.load(res)
        except Exception as exc:  # pragma: no cover - network retry
            print(f"  retry {attempt + 1}: {exc}", file=sys.stderr)
            time.sleep(2 + attempt)
    return {}


def fetch_pages(titles: list[str]) -> tuple[dict[str, str | None], dict[str, str]]:
    """Returns ({title: wikitext or None if missing}, {requested: resolvedTitle})."""
    pages: dict[str, str | None] = {}
    resolved: dict[str, str] = {}
    wanted = list(dict.fromkeys(titles))
    for i in range(0, len(wanted), 40):
        batch = wanted[i:i + 40]
        data = api({
            "action": "query", "prop": "revisions", "rvprop": "content", "rvslots": "main",
            "titles": "|".join(batch), "format": "json", "formatversion": "2", "redirects": "1",
        })
        q = data.get("query", {})
        norm = {n["from"]: n["to"] for n in q.get("normalized", []) or []}
        redir = {n["from"]: n["to"] for n in q.get("redirects", []) or []}
        by_title: dict[str, str | None] = {}
        for p in q.get("pages", []) or []:
            title = p.get("title", "")
            if p.get("missing"):
                by_title[title] = None
            else:
                rev = (p.get("revisions") or [{}])[0]
                by_title[title] = ((rev.get("slots") or {}).get("main") or {}).get("content") or ""
        for t in batch:
            cur = t
            cur = norm.get(cur, cur)
            cur = redir.get(cur, cur)
            resolved[t] = cur
            pages[t] = by_title.get(cur)
        time.sleep(0.35)
    return pages, resolved


def fetch_category_members(category: str) -> list[str]:
    members: list[str] = []
    cont: str | None = None
    while True:
        params = {
            "action": "query", "list": "categorymembers", "cmtitle": category, "cmlimit": "500",
            "cmnamespace": "0", "format": "json", "formatversion": "2",
        }
        if cont:
            params["cmcontinue"] = cont
        data = api(params)
        members.extend(m["title"] for m in data.get("query", {}).get("categorymembers", []) or [])
        cont = data.get("continue", {}).get("cmcontinue")
        if not cont:
            break
        time.sleep(0.35)
    return list(dict.fromkeys(members))


def has_template(text: str | None, name: str) -> bool:
    return bool(text and re.search(r"\{\{\s*" + re.escape(name) + r"\b", text, re.I))


def creature_has_infobox(text: str | None) -> bool:
    return has_template(text, "Creature infobox") or has_template(text, "Avatar infobox")


def spell_has_infobox(text: str | None) -> bool:
    return has_template(text, "Spell")


def main() -> int:
    WIKI_DIR.mkdir(parents=True, exist_ok=True)
    creatures = json.loads((DATA / "creatures.json").read_text(encoding="utf-8"))
    spells = json.loads((DATA / "spells.json").read_text(encoding="utf-8"))
    creature_names = [c["name"] for c in creatures]
    spell_names = [s["name"] for s in spells]
    now = datetime.now(timezone.utc).isoformat()

    # --- creatures: main page, alias fallback, and Name/Avatar for Avatars (or main lacking an infobox) ---
    print(f"Fetching {len(creature_names)} creature pages...")
    c_pages, c_res = fetch_pages(creature_names)
    aliases: dict[str, str] = {}

    need_alias = [n for n in creature_names if not creature_has_infobox(c_pages.get(n))]
    alias_pairs = [(n, CREATURE_ALIASES[n]) for n in need_alias if n in CREATURE_ALIASES]
    if alias_pairs:
        alt_titles = [alt for _, alt in alias_pairs]
        e_pages, e_res = fetch_pages(alt_titles)
        for name, alt in alias_pairs:
            if not creature_has_infobox(c_pages.get(name)) and creature_has_infobox(e_pages.get(alt)):
                c_pages[name] = e_pages[alt]
                c_res[name] = e_res.get(alt, alt)
                aliases[name] = e_res.get(alt, alt)

    avatar_family = {c["name"] for c in creatures if c.get("family") == "Avatar"}
    need_avatar = sorted(
        avatar_family | {n for n in creature_names if not creature_has_infobox(c_pages.get(n))}
    )
    if need_avatar:
        print(f"  trying {len(need_avatar)} '<name>/Avatar' pages...")
        avatar_titles = [f"{n}/Avatar" for n in need_avatar]
        a_pages, a_res = fetch_pages(avatar_titles)
        for name in need_avatar:
            alt = f"{name}/Avatar"
            avatar_text = a_pages.get(alt)
            if not has_template(avatar_text, "Avatar infobox") and not has_template(avatar_text, "Creature infobox"):
                continue
            if name in avatar_family or not creature_has_infobox(c_pages.get(name)):
                c_pages[name] = avatar_text
                c_res[name] = a_res.get(alt, alt)
                aliases[name] = a_res.get(alt, alt)

    (WIKI_DIR / "creatures_wiki.json").write_text(json.dumps({
        "fetchedAt": now,
        "source": API,
        "pageUrl": "https://siralimultimate.wiki.gg/wiki/{title}",
        "aliases": aliases,
        "pages": {name: {"title": c_res.get(name, name), "wikitext": c_pages.get(name)} for name in creature_names},
    }, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"  creature pages present: {sum(1 for v in c_pages.values() if v is not None)} / {len(creature_names)} "
          f"({sum(1 for v in c_pages.values() if creature_has_infobox(v))} with Creature/Avatar infobox)")

    # --- spells: exact page, '<name> (spell)', then base title before ' (' for multi-template pages ---
    print(f"Fetching {len(spell_names)} spell pages...")
    s_pages, s_res = fetch_pages(spell_names)
    spell_aliases: dict[str, str] = {}
    need_fallback = [n for n in spell_names if not spell_has_infobox(s_pages.get(n))]
    if need_fallback:
        fallback_titles = [f"{n} (spell)" for n in need_fallback]
        print(f"  trying {len(fallback_titles)} '<name> (spell)' pages...")
        f_pages, f_res = fetch_pages(fallback_titles)
        for name in need_fallback:
            alt = f"{name} (spell)"
            if spell_has_infobox(f_pages.get(alt)):
                s_pages[name] = f_pages[alt]
                s_res[name] = f_res.get(alt, alt)
                spell_aliases[name] = f_res.get(alt, alt)
    need_base = [n for n in spell_names if " (" in n and not spell_has_infobox(s_pages.get(n))]
    base_titles = sorted({n.split(" (", 1)[0] for n in need_base})
    if base_titles:
        print(f"  trying {len(base_titles)} base spell titles (multi-template pages)...")
        b_pages, b_res = fetch_pages(base_titles)
        for name in need_base:
            base = name.split(" (", 1)[0]
            if spell_has_infobox(b_pages.get(base)):
                s_pages[name] = b_pages[base]
                s_res[name] = b_res.get(base, base)
                spell_aliases[name] = b_res.get(base, base)
    (WIKI_DIR / "spells_wiki.json").write_text(json.dumps({
        "fetchedAt": now,
        "source": API,
        "pageUrl": "https://siralimultimate.wiki.gg/wiki/{title}",
        "aliases": spell_aliases,
        "pages": {name: {"title": s_res.get(name, name), "wikitext": s_pages.get(name)} for name in spell_names},
    }, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"  spell pages present: {sum(1 for v in s_pages.values() if v is not None)} / {len(spell_names)} "
          f"({sum(1 for v in s_pages.values() if spell_has_infobox(v))} with Spell template)")

    # --- Spell Gems page (properties, jewels, god shops) ---
    sg, _ = fetch_pages(["Spell Gems"])
    (WIKI_DIR / "spell_gems_wiki.json").write_text(json.dumps({
        "fetchedAt": now, "source": API, "title": "Spell Gems",
        "wikitext": sg.get("Spell Gems"),
    }, ensure_ascii=False, indent=0), encoding="utf-8")
    print("  Spell Gems page saved:", bool(sg.get("Spell Gems")))

    # --- Gods, realms, False Gods and Gate / Nether Boss rule pages ---
    reference = json.loads((DATA / "reference.json").read_text(encoding="utf-8"))
    god_names = [g["god"] for g in reference.get("godsAndRealms", [])]
    realm_names = [g["realm"] for g in reference.get("godsAndRealms", [])]
    false_god_names = [f["name"] for f in reference.get("falseGods", [])]
    page_groups = {
        "gods_wiki.json": god_names,
        "realms_wiki.json": realm_names,
        "false_gods_wiki.json": false_god_names,
    }
    for filename, titles in page_groups.items():
        print(f"Fetching {len(titles)} pages for {filename}...")
        group_pages, group_res = fetch_pages(titles)
        (WIKI_DIR / filename).write_text(json.dumps({
            "fetchedAt": now,
            "source": API,
            "pageUrl": "https://siralimultimate.wiki.gg/wiki/{title}",
            "pages": {name: {"title": group_res.get(name, name), "wikitext": group_pages.get(name)} for name in titles},
        }, ensure_ascii=False, indent=0), encoding="utf-8")
        print(f"  {filename}: present {sum(1 for v in group_pages.values() if v is not None)} / {len(titles)}")

    for filename, title in (
        ("gate_wiki.json", "Gate of the Gods"),
        ("nether_bosses_wiki.json", "Nether Bosses"),
    ):
        saved, saved_res = fetch_pages([title])
        (WIKI_DIR / filename).write_text(json.dumps({
            "fetchedAt": now,
            "source": API,
            "pageUrl": "https://siralimultimate.wiki.gg/wiki/{title}",
            "title": saved_res.get(title, title),
            "pages": {title: {"title": saved_res.get(title, title), "wikitext": saved.get(title)}},
            "wikitext": saved.get(title),
        }, ensure_ascii=False, indent=0), encoding="utf-8")
        print(f"  {title} page saved:", bool(saved.get(title)))

    # --- Trait material categories + rule pages (cached for offline wiki_refresh.py) ---
    print("Fetching trait material categories...")
    categories: dict[str, list[str]] = {}
    for cat in MATERIAL_CATEGORIES:
        members = fetch_category_members(cat)
        categories[cat] = members
        print(f"  {cat}: {len(members)} pages")
        time.sleep(0.35)
    all_material_titles = sorted(
        set().union(*[set(v) for v in categories.values()]) | set(MATERIAL_EXTRA_PAGES)
    )
    print(f"Fetching {len(all_material_titles)} trait material / rule pages...")
    m_pages, m_res = fetch_pages(all_material_titles)
    cat_sets = {cat: set(v) for cat, v in categories.items()}
    material_pages = {}
    for title in all_material_titles:
        wikitext = m_pages.get(title)
        material_pages[title] = {
            "title": m_res.get(title, title),
            "wikitext": wikitext,
            "categories": [cat for cat in MATERIAL_CATEGORIES if title in cat_sets[cat]],
        }
    (WIKI_DIR / "trait_materials_wiki.json").write_text(json.dumps({
        "fetchedAt": now,
        "source": API,
        "pageUrl": "https://siralimultimate.wiki.gg/wiki/{title}",
        "categories": categories,
        "pages": material_pages,
    }, ensure_ascii=False, indent=0), encoding="utf-8")
    with_infobox = sum(1 for p in material_pages.values()
                       if has_template(p.get("wikitext"), "Trait Material infobox"))
    print(f"  trait material pages present: {with_infobox} with Trait Material infobox / {len(all_material_titles)} titles")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
