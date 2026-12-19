"""Fetch the Siralim Wiki pages used as the app's creature / spell source data.

Only reads the public wiki.gg MediaWiki API and writes the cached wikitext snapshot under
data/snapshots/<date>/wiki/ so downstream builds stay reproducible offline.

Usage:
    python pipeline/fetch_wiki.py            # uses the snapshot date in data/snapshots (latest)
"""
from __future__ import annotations

import json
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
}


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


def main() -> int:
    WIKI_DIR.mkdir(parents=True, exist_ok=True)
    creatures = json.loads((DATA / "creatures.json").read_text(encoding="utf-8"))
    spells = json.loads((DATA / "spells.json").read_text(encoding="utf-8"))
    creature_names = [c["name"] for c in creatures]
    spell_names = [s["name"] for s in spells]
    now = datetime.now(timezone.utc).isoformat()

    # --- creatures ---
    print(f"Fetching {len(creature_names)} creature pages...")
    c_pages, c_res = fetch_pages(creature_names)
    extra_titles = [t for t in CREATURE_ALIASES.values() if t]
    e_pages, e_res = fetch_pages(extra_titles)
    aliases: dict[str, str] = {}
    for name, alt in CREATURE_ALIASES.items():
        if c_pages.get(name) is None and e_pages.get(alt):
            c_pages[name] = e_pages[alt]
            c_res[name] = alt
            aliases[name] = alt
    (WIKI_DIR / "creatures_wiki.json").write_text(json.dumps({
        "fetchedAt": now,
        "source": API,
        "pageUrl": "https://siralimultimate.wiki.gg/wiki/{title}",
        "aliases": aliases,
        "pages": {name: {"title": c_res.get(name, name), "wikitext": c_pages.get(name)} for name in creature_names},
    }, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"  creature pages present: {sum(1 for v in c_pages.values() if v is not None)} / {len(creature_names)}")

    # --- spells (plus '<name> (spell)' fallback for disambiguation pages) ---
    print(f"Fetching {len(spell_names)} spell pages...")
    s_pages, s_res = fetch_pages(spell_names)
    need_fallback = [n for n in spell_names if s_pages.get(n) is None or "{{Spell" not in (s_pages.get(n) or "")]
    fallback_titles = [f"{n} (spell)" for n in need_fallback]
    print(f"  trying {len(fallback_titles)} '<name> (spell)' pages...")
    f_pages, f_res = fetch_pages(fallback_titles)
    spell_aliases: dict[str, str] = {}
    for name in need_fallback:
        alt = f"{name} (spell)"
        if f_pages.get(alt) and "{{Spell" in (f_pages.get(alt) or ""):
            s_pages[name] = f_pages[alt]
            s_res[name] = alt
            spell_aliases[name] = alt
    (WIKI_DIR / "spells_wiki.json").write_text(json.dumps({
        "fetchedAt": now,
        "source": API,
        "pageUrl": "https://siralimultimate.wiki.gg/wiki/{title}",
        "aliases": spell_aliases,
        "pages": {name: {"title": s_res.get(name, name), "wikitext": s_pages.get(name)} for name in spell_names},
    }, ensure_ascii=False, indent=0), encoding="utf-8")
    print(f"  spell pages present: {sum(1 for v in s_pages.values() if v is not None)} / {len(spell_names)}")

    # --- Spell Gems page (properties, jewels, god shops) ---
    sg, _ = fetch_pages(["Spell Gems"])
    (WIKI_DIR / "spell_gems_wiki.json").write_text(json.dumps({
        "fetchedAt": now, "source": API, "title": "Spell Gems",
        "wikitext": sg.get("Spell Gems"),
    }, ensure_ascii=False, indent=0), encoding="utf-8")
    print("  Spell Gems page saved:", bool(sg.get("Spell Gems")))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
