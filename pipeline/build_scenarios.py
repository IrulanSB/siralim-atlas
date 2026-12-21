"""Build public/data/scenarios.json from the curated scenario source.

Reads (offline only):
  data/curated/scenarios.json     curated scenario metadata, wiki-sourced team/trait tables, profiles
  public/data/creatures.json      real creature IDs, base stats and realm acquisition claims
  public/data/traits.json         real trait IDs (for validation of team/provenance references)
  public/data/spells.json         real spell IDs (validation of optional gems)
  public/data/gemProps.json       real Spell Gem property IDs
  public/data/reference.json      god -> realm mapping and False God metadata
  public/data/meta.json           snapshot / ruleset / game build id

Writes:
  public/data/scenarios.json      the scenario library shard
  public/data/meta.json           updates counts.scenarios, coverage.scenarios, snapshotNotes.scenarios and scenario gaps

What is generated:
  - realm: 5 real family six-stacks + deterministic representative packs (3-4 depths per realm)
  - story: 21 profile-only story boss profiles (no waves)
  - nether: 35 Nether Bosses x 3 tiers = 105 profile-only profiles (no waves)
  - gate: 30 gods x 10 difficulties = 300 template/proxy scenarios (proxy god + 5 real realm creatures;
          the proxy uses average statted-creature base stats scaled at enemy level and is marked isBoss=true,
          so the engine applies benchmark boss multipliers: health x25, attack x1.25, intelligence x1.25,
          defense x1.15, speed x0.9. God challenge trait/orbs/mechanics are unmodeled and disclosed per scenario.)
  - master: 156 Rodian Creature Master teams (legacy/community wiki table -> confidence 'template';
          33 teams intentionally repeat creature IDs as printed in the wiki table - allowed and documented)
  - falsegod: 10 profile-only False God profiles (no waves, six-part boss note)
"""
from __future__ import annotations

import hashlib
import json
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"
CURATED = ROOT / "data" / "curated" / "scenarios.json"

WIKI_BASE = "https://siralimultimate.wiki.gg/wiki/"
GATE_ENEMY_LEVELS = {1: 100, 2: 150, 3: 200, 4: 250, 5: 300, 6: 400, 7: 500, 8: 700, 9: 1000, 10: 1500}
CATEGORY_ORDER = ["realm", "story", "nether", "gate", "master", "falsegod"]
PROXY_LABEL = "Gate god proxy (stats assumed)"
PROXY_CLASS = "Chaos"
PROXY_BOSS_MULTIPLIERS = "health x25, attack x1.25, intelligence x1.25, defense x1.15, speed x0.9"


def load(name: str):
    return json.loads((DATA / f"{name}.json").read_text(encoding="utf-8"))


def save(name: str, obj) -> None:
    (DATA / f"{name}.json").write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (s or "").lower()).strip("-")


def stable_digest(key: str) -> str:
    return hashlib.sha256(key.encode("utf-8")).hexdigest()


def creature_has_realm_claim(c: dict, realm: str) -> bool:
    return any(a.get("kind") == "realm" and a.get("location") == realm for a in c.get("acquisition", []))


def realm_pool(creatures: list[dict], realm: str, max_depth: int | None = None) -> list[dict]:
    pool = []
    for c in creatures:
        if not c.get("hasStats") or not c.get("baseStats"):
            continue
        rd = c.get("realmDepth")
        if rd is None:
            continue
        if max_depth is not None and rd > max_depth:
            continue
        if creature_has_realm_claim(c, realm):
            pool.append(c)
    return sorted(pool, key=lambda c: c["id"])


def average_base_stats(creatures: list[dict]) -> dict:
    statted = [c for c in creatures if c.get("baseStats")]
    keys = ["health", "attack", "intelligence", "defense", "speed"]
    n = max(1, len(statted))
    return {k: round(sum(c["baseStats"][k] for c in statted) / n, 6) for k in keys}


def main() -> int:
    curated = json.loads(CURATED.read_text(encoding="utf-8"))
    creatures = load("creatures")
    traits = load("traits")
    spells = load("spells")
    gem_props = load("gemProps")
    reference = load("reference")
    meta = load("meta")

    creature_by_name = {c["name"]: c for c in creatures}
    creature_by_id = {c["id"]: c for c in creatures}
    trait_ids = {t["id"] for t in traits}
    spell_ids = {s["id"] for s in spells}
    gem_prop_ids = {g["id"] for g in gem_props}

    def resolve_creature_id(name: str) -> str:
        c = creature_by_name.get(name)
        if not c:
            raise ValueError(f"Unresolved creature name: {name}")
        return c["id"]

    def require_stats(cid: str) -> dict:
        c = creature_by_id.get(cid)
        if not c:
            raise ValueError(f"Unknown creature id: {cid}")
        if not c.get("hasStats") or not c.get("baseStats"):
            raise ValueError(f"Creature has no base stats: {cid}")
        return c

    scenarios: list[dict] = []

    # ------------------------------------------------------------------
    # Realm: exact family six-stacks
    # ------------------------------------------------------------------
    for fam in curated["familyStacks"]:
        ids = [resolve_creature_id(n) for n in fam["creatures"]]
        for cid in ids:
            require_stats(cid)
        scenarios.append({
            "id": fam["id"],
            "name": fam["name"],
            "category": "realm",
            "group": fam["group"],
            "realm": fam["realm"],
            "realmDepth": fam["realmDepth"],
            "description": fam["description"],
            "confidence": fam["confidence"],
            "statsPolicy": "data-backed",
            "objective": "clear",
            "allyLevel": None,
            "enemyLevel": None,
            "waves": [{"label": "Family stack", "enemies": [{"creatureId": cid} for cid in ids]}],
            "tags": fam["tags"],
            "provenance": fam["provenance"],
            "unmodeled": fam["unmodeled"],
            "notes": fam["notes"],
        })

    # ------------------------------------------------------------------
    # Realm: representative packs (derived, deterministic)
    # ------------------------------------------------------------------
    rules = curated["realmPackRules"]
    starts = rules["storyStartByRealm"]
    milestones = list(rules["milestoneDepths"])
    per_pack = int(rules.get("creaturesPerPack", 6))
    realms = [g["realm"] for g in reference["godsAndRealms"]]
    pack_count = 0
    for realm in realms:
        start = int(starts.get(realm, 64))
        depths = sorted({start, *[int(d) for d in milestones if int(d) >= start]})
        for depth in depths:
            pool = realm_pool(creatures, realm, depth)
            if len(pool) < per_pack:
                raise ValueError(f"Realm {realm} has only {len(pool)} statted creatures <= RD {depth}")
            picked = sorted(pool, key=lambda c: stable_digest(f"{realm}|{depth}|{c['id']}"))[:per_pack]
            ids = [c["id"] for c in picked]
            slug = slugify(realm)
            scenarios.append({
                "id": f"realm:pack:{slug}:rd{depth}",
                "name": f"{realm} — representative pack (RD {depth})",
                "category": "realm",
                "group": f"{realm} Representative Packs",
                "realm": realm,
                "realmDepth": depth,
                "description": (
                    f"Representative roster-derived pack for {realm} at Realm Depth {depth}: six distinct statted "
                    f"creatures available in {realm} with realm depth <= {depth} (real realm acquisition claims). "
                    "This is a deterministic sample, not an exact game encounter."
                ),
                "confidence": "derived",
                "statsPolicy": "data-backed",
                "objective": "clear",
                "allyLevel": None,
                "enemyLevel": None,
                "waves": [{"label": f"Representative pack (RD {depth})", "enemies": [{"creatureId": cid} for cid in ids]}],
                "tags": ["realm", "realm-pack", "representative", f"realm:{slug}", f"depth:{depth}", f"rd:{depth}"],
                "provenance": [
                    {
                        "kind": "derived-roster",
                        "label": "Derived from creature realm acquisition claims",
                        "detail": (
                            f"6 statted creatures with a kind=realm claim for {realm} and realmDepth <= {depth}; "
                            f"sha256(\"{realm}|{depth}|{{creatureId}}\") ascending, first 6."
                        ),
                        "evidence": "derived",
                        "confidence": "derived",
                        "sourceRef": "creatures.json",
                    },
                    {
                        "kind": "creature-catalog",
                        "label": "Siralim Wiki creature infoboxes via creatures.json",
                        "detail": "Names, base stats, realm depth and realm claims come from public/data/creatures.json.",
                        "evidence": "wiki",
                        "confidence": "community",
                        "sourceUrl": WIKI_BASE + "Creatures",
                    },
                ],
                "unmodeled": [
                    "Deterministic roster sample, not an exact encounter table; real encounters are random and can include fusions, elites or Realm Instability.",
                    "Enemy levels, traits, gems and realm modifiers are unspecified.",
                ],
                "notes": "Derived representative pack; not an exact game encounter.",
            })
            pack_count += 1

    # ------------------------------------------------------------------
    # Story boss profiles (profile-only, no waves)
    # ------------------------------------------------------------------
    for boss in curated["storyBosses"]:
        scenarios.append({
            "id": boss["id"],
            "name": boss["name"],
            "category": "story",
            "group": "Story Bosses",
            "realm": boss["realm"],
            "realmDepth": boss["realmDepth"],
            "description": boss["description"],
            "confidence": "profile",
            "statsPolicy": "profile-only",
            "objective": "clear",
            "allyLevel": None,
            "enemyLevel": None,
            "waves": [],
            "tags": boss["tags"],
            "provenance": boss["provenance"],
            "unmodeled": boss["unmodeled"],
            "notes": boss["notes"],
        })

    # ------------------------------------------------------------------
    # Nether Boss profiles (35 x 3 tiers, profile-only, no waves)
    # ------------------------------------------------------------------
    for idx, boss in enumerate(curated["netherBosses"]):
        name = boss["name"]
        trait_name = boss["traitName"]
        texts = boss["traitTexts"]
        for tier in (1, 2, 3):
            depth = (70 + 5 * idx) if tier == 1 else ((245 + 5 * idx) if tier == 2 else (420 + 5 * idx))
            trait_text = texts[tier - 1] if tier - 1 < len(texts) else texts[-1]
            scenarios.append({
                "id": f"nether:{boss['key']}:t{tier}",
                "name": f"{name} — Nether Boss (Tier {tier})",
                "category": "nether",
                "group": "Nether Bosses",
                "realm": None,
                "realmDepth": depth,
                "tier": tier,
                "description": (
                    f"Nether Boss {name} at Realm Depth {depth} (Tier {tier} of 3). "
                    f"Documented boss trait: {trait_name}. {trait_text}"
                ),
                "confidence": "profile",
                "statsPolicy": "profile-only",
                "objective": "clear",
                "allyLevel": None,
                "enemyLevel": None,
                "waves": [],
                "tags": ["nether", "boss", "nether-boss", f"tier:{tier}", f"rd:{depth}", f"boss:{boss['key']}"],
                "provenance": [
                    {
                        "kind": "wiki-nether-boss",
                        "label": f"Siralim Wiki — Nether Bosses ({name}, Tier {tier})",
                        "detail": f"Trait '{trait_name}' and Tier {tier} effect text from the wiki Nether Bosses page; depth {depth} from the wiki tier order (T1 70+5i, T2 245+5i, T3 420+5i).",
                        "evidence": "wiki",
                        "confidence": "community",
                        "sourceRef": name,
                        "sourceUrl": WIKI_BASE + "Nether_Bosses",
                    },
                ],
                "unmodeled": [
                    "Boss base stats, level and fixed companions are undocumented; no wave is invented.",
                    f"Trait '{trait_name}' (Tier {tier}) is documented but not simulated.",
                    "Reward drops and special multi-boss variants are not modeled.",
                ],
                "notes": f"Profile-only Nether Boss; Tier {tier} at RD {depth}; no waves.",
            })

    # ------------------------------------------------------------------
    # Gate of the Gods (30 gods x 10 difficulties = 300)
    # ------------------------------------------------------------------
    proxy_stats = average_base_stats(creatures)
    statted_count = sum(1 for c in creatures if c.get("baseStats"))
    gate_companion_cap = int(rules.get("maxDepthForGateCompanions", 240))
    for god_entry in curated["gateGods"]:
        god = god_entry["god"]
        realm = god_entry["realm"]
        trait_name = god_entry["traitName"]
        trait_summary = god_entry["traitSummary"]
        proxy_class = god_entry.get("proxyClass") or PROXY_CLASS
        god_slug = slugify(god)
        realm_slug = slugify(realm)
        pool = realm_pool(creatures, realm, gate_companion_cap)
        if len(pool) < 5:
            raise ValueError(f"Realm pool for gate {god}/{realm} has only {len(pool)} statted creatures")
        for difficulty in range(1, 11):
            enemy_level = GATE_ENEMY_LEVELS[difficulty]
            picked = sorted(
                pool,
                key=lambda c: stable_digest(f"{god}|d{difficulty}|{realm}|{c['id']}"),
            )[:5]
            enemies = [
                {
                    "creatureId": None,
                    "isBoss": True,
                    "label": PROXY_LABEL,
                    "proxyStats": dict(proxy_stats),
                    "proxyClass": proxy_class,
                }
            ] + [{"creatureId": c["id"]} for c in picked]
            scenarios.append({
                "id": f"gate:{god_slug}:d{difficulty}",
                "name": f"{god} — Gate of the Gods (Difficulty {difficulty})",
                "category": "gate",
                "group": f"{god} — {realm}",
                "realm": realm,
                "realmDepth": 240,
                "difficulty": difficulty,
                "description": (
                    f"Gate of the Gods: {god} of {realm}, Difficulty {difficulty} (allies level 100; enemy level {enemy_level}, wiki table). "
                    f"Enemy 1 is a clearly labelled proxy god: base stats = average base stats of {statted_count} statted creatures, "
                    f"proxy class {proxy_class}, scaled at enemy level {enemy_level} and then multiplied by the benchmark boss multipliers "
                    f"applied to isBoss=true ({PROXY_BOSS_MULTIPLIERS}). Enemies 2-6 are real {realm} creatures. "
                    "God challenge trait, Nether Orbs and other god-specific mechanics are unmodeled. "
                    f"Documented challenge trait: {trait_name} — {trait_summary}"
                ),
                "confidence": "template",
                "statsPolicy": "proxy",
                "objective": "clear",
                "allyLevel": 100,
                "enemyLevel": enemy_level,
                "waves": [{"label": "Gate of the Gods", "enemies": enemies}],
                "tags": [
                    "gate", "gotg", f"god:{god_slug}", f"realm:{realm_slug}", f"difficulty:{difficulty}", "rd:240",
                ],
                "provenance": [
                    {
                        "kind": "wiki-gate-god",
                        "label": f"Siralim Wiki — Gate of the Gods ({god})",
                        "detail": f"Documented challenge trait '{trait_name}' (recorded, not simulated): {trait_summary}",
                        "evidence": "wiki",
                        "confidence": "community",
                        "sourceRef": god,
                        "sourceUrl": WIKI_BASE + "Gate_of_the_Gods",
                    },
                    {
                        "kind": "wiki-gate-difficulty",
                        "label": f"Difficulty {difficulty} enemy level {enemy_level}",
                        "detail": "Allies scale to level 100; Difficulty 1-10 enemy levels: 100,150,200,250,300,400,500,700,1000,1500.",
                        "evidence": "wiki",
                        "confidence": "community",
                        "sourceRef": "Difficulty table",
                        "sourceUrl": WIKI_BASE + "Gate_of_the_Gods#Difficulty",
                    },
                    {
                        "kind": "proxy-stats",
                        "label": "Proxy god stats assumed — average base stats + benchmark boss multipliers",
                        "detail": (
                            f"Proxy god base stats = average base stats of {statted_count} statted creatures "
                            f"(health {proxy_stats['health']}, attack {proxy_stats['attack']}, "
                            f"intelligence {proxy_stats['intelligence']}, defense {proxy_stats['defense']}, "
                            f"speed {proxy_stats['speed']}). At enemy level {enemy_level} the engine scales level x base x 30% "
                            f"neutral personality, then applies the benchmark boss multipliers because the proxy is isBoss=true: "
                            f"{PROXY_BOSS_MULTIPLIERS}. Proxy class {proxy_class}; god stats are not documented."
                        ),
                        "evidence": "derived",
                        "confidence": "proxy",
                        "sourceRef": "creatures.json",
                    },
                    {
                        "kind": "realm-companions",
                        "label": f"Deterministic {realm} companions",
                        "detail": f"5 real statted creatures with {realm} realm claims (RD <= {gate_companion_cap}), sha256(god|difficulty|realm|creatureId) selection.",
                        "evidence": "derived",
                        "confidence": "derived",
                        "sourceRef": "creatures.json",
                    },
                ],
                "unmodeled": [
                    f"Gate god stats/class not documented: enemy 1 is a labelled proxy using average base stats of {statted_count} statted creatures ({proxy_class} class), scaled at enemy level and then multiplied by the benchmark boss multipliers for isBoss=true ({PROXY_BOSS_MULTIPLIERS}).",
                    f"Gate god challenge trait '{trait_name}' is documented but not simulated.",
                    "God-specific Gate mechanics (challenge trait, Nether Orbs, unique orbs/abilities) are unmodeled; only the proxy stat line and representative realm creatures are simulated.",
                    "Companions are deterministic realm-pool samples, not the game's random 5-creature roll (Realm Instability can change them).",
                ],
                "notes": (
                    f"Template/proxy: enemy 1 is a labelled proxy god (base stats = average of {statted_count} statted creatures, "
                    f"proxy class {proxy_class}, scaled at enemy level {enemy_level} and then multiplied by the benchmark boss multipliers "
                    f"for isBoss=true: {PROXY_BOSS_MULTIPLIERS}); enemies 2-6 are real {realm} creatures. "
                    "God challenge trait/orbs/mechanics are unmodeled."
                ),
            })

    # ------------------------------------------------------------------
    # Rodian Creature Masters (156 fixed teams, legacy/community template)
    # ------------------------------------------------------------------
    master_aliases: list[str] = []
    master_duplicate_teams = 0
    master_duplicate_names: list[str] = []
    for team in curated["masterTeams"]:
        race = team["race"]
        ids = [resolve_creature_id(n) for n in team["creatures"]]
        for cid in ids:
            require_stats(cid)
        id_counts = Counter(ids)
        dupe_parts = [f"{cid} x{count}" for cid, count in sorted(id_counts.items()) if count > 1]
        duplicate_note = ""
        if dupe_parts:
            master_duplicate_teams += 1
            master_duplicate_names.append(team["name"])
            duplicate_note = " Intentional duplicate creature IDs kept from the wiki team table: " + ", ".join(dupe_parts) + "."
        aliases = team.get("aliases") or []
        alias_note = ""
        if aliases:
            alias_note = " Wiki spelling aliases resolved: " + "; ".join(
                f"'{a['wikiName']}' -> '{a['resolvedName']}'" for a in aliases
            ) + "."
            for a in aliases:
                master_aliases.append(f"{a['wikiName']} -> {a['resolvedName']} ({race})")
        author = team.get("author") or ""
        name = team["name"]
        author_bit = f" {author}" if author else ""
        scenarios.append({
            "id": team["id"],
            "name": name,
            "category": "master",
            "group": name,
            "realm": None,
            "realmDepth": 49,
            "description": (
                f"Rodian Creature Master{author_bit} fields a six-creature {race} team from the Siralim Wiki's "
                "community-maintained Rodian Creature Masters table (legacy/community template, not verified against "
                "2.0 game files; Masters appear from RD 49 and Realm Instability can fuse them in game)."
            ),
            "confidence": "template",
            "statsPolicy": "data-backed",
            "objective": "clear",
            "allyLevel": None,
            "enemyLevel": None,
            "waves": [{"label": "Master team", "enemies": [{"creatureId": cid} for cid in ids]}],
            "tags": ["master", "rodian-master", f"race:{slugify(race)}", "unlock-rd:49"],
            "provenance": [
                {
                    "kind": "wiki-team",
                    "label": f"Siralim Wiki — Rodian Creature Masters: {race}{(' (' + author + ')') if author else ''}",
                    "detail": "Community-maintained table (wiki credits Aster's Steam guide) with the wiki's caveat that teams/names may have changed; treated as a legacy/community template.",
                    "evidence": "wiki",
                    "confidence": "community",
                    "sourceRef": race,
                    "sourceUrl": WIKI_BASE + "Rodian_Creature_Masters",
                },
                {
                    "kind": "unlock-depth",
                    "label": "Rodian Creature Masters unlock — Realm Depth 49+",
                    "detail": "Wiki: after beating the boss at Realm Depth 48, Masters can appear at your highest-ever Realm Depth.",
                    "evidence": "wiki",
                    "confidence": "community",
                    "sourceRef": "Rodian Creature Masters — introduction",
                    "sourceUrl": WIKI_BASE + "Rodian_Creature_Masters",
                },
            ],
            "unmodeled": [
                "Team composition is a community/legacy table; enemy levels, traits, gems and stat scaling are unspecified.",
                "Realm Instability fusions are not modeled in this fixed template.",
            ],
            "notes": "Template for a legacy/community wiki team; all six names resolved to real creature IDs with base stats." + alias_note + duplicate_note,
        })

    # ------------------------------------------------------------------
    # False Gods (10 profile-only, no waves, six-part boss note)
    # ------------------------------------------------------------------
    for fg in curated["falseGods"]:
        scenarios.append({
            "id": fg["id"],
            "name": fg["name"],
            "category": "falsegod",
            "group": "False Gods",
            "realm": None,
            "realmDepth": None,
            "description": fg["description"],
            "confidence": "profile",
            "statsPolicy": "profile-only",
            "objective": "clear",
            "allyLevel": None,
            "enemyLevel": None,
            "waves": [],
            "tags": fg["tags"],
            "provenance": fg["provenance"],
            "unmodeled": fg["unmodeled"],
            "notes": fg["notes"],
        })

    # ------------------------------------------------------------------
    # Meta, counts, notes, shard write
    # ------------------------------------------------------------------
    category_counts = Counter(s["category"] for s in scenarios)
    counts = {"total": len(scenarios), **{cat: category_counts.get(cat, 0) for cat in CATEGORY_ORDER}}
    family_count = len(curated["familyStacks"])
    story_count = category_counts.get("story", 0)
    nether_count = category_counts.get("nether", 0)
    gate_count = category_counts.get("gate", 0)
    master_count = category_counts.get("master", 0)
    falsegod_count = category_counts.get("falsegod", 0)

    shard_notes = [
        "Generated offline by pipeline/build_scenarios.py from data/curated/scenarios.json and public/data catalogs. No network access at build or runtime.",
        f"Counts: {counts['total']} scenarios — realm {counts['realm']} ({family_count} family six-stacks + {pack_count} representative packs), story {story_count}, nether {nether_count}, gate {gate_count}, master {master_count}, falsegod {falsegod_count}.",
        "Profile-only scenarios (story, Nether, False Gods) intentionally have zero waves because boss base stats, levels and fixed companions are not documented in structured data.",
        f"Gate of the Gods scenarios use a clearly labelled proxy god: base stats = average base stats of {statted_count} statted creatures, scaled at enemy level and then multiplied by the benchmark boss multipliers applied to isBoss=true ({PROXY_BOSS_MULTIPLIERS}); proxy class Chaos. Enemies 2-6 are five deterministic real realm creatures. God challenge trait, Nether Orbs and other god-specific mechanics are recorded/flagged but not simulated.",
        f"Rodian Master teams resolve 156/156 to real creature IDs; wiki spelling aliases resolved: {'; '.join(master_aliases)}. No unresolved names remain. The wiki table is treated as a legacy/community template (confidence 'template'), not verified 2.0 game data.",
        f"Intentional duplicate creature IDs in Rodian Master waves are allowed and documented: {master_duplicate_teams} of {master_count} teams repeat one or more creature IDs exactly as listed in the wiki table (unlike realm family stacks and representative packs, which require six distinct creatures).",
        "Realm representative packs and family stacks are roster-derived from real statted creatures; they are not exact game encounter tables.",
        "Provenance claims cite only installed 2.0 game strings, the Siralim Wiki (wiki.gg), the Siralim Ultimate JP Wiki story walkthrough, or explicit derivation from the atlas catalogs.",
    ]
    payload = {
        "meta": {
            "snapshot": meta.get("snapshot", "2026-12-19"),
            "ruleset": meta.get("ruleset", "Siralim Ultimate 2.0"),
            "gameBuildId": meta.get("steamBuildId", ""),
            "counts": counts,
            "notes": [
                "Scenario library compiled from data/curated/scenarios.json and public/data catalogs; fully offline.",
                "Confidence labels: verified = complete family/roster backed by real creature data; derived = deterministic roster selection/sample; template = legacy/community fixed team or Gate difficulty template; proxy = assumed proxy stats; profile = profile-only entry with no invented enemy data.",
                f"statsPolicy labels: data-backed = real creature IDs with wiki base stats; proxy = Gate god proxy (average statted-creature base stats scaled at enemy level plus benchmark isBoss boss multipliers: {PROXY_BOSS_MULTIPLIERS}) plus real realm creatures; profile-only = no waves.",
                "Intentional duplicate creature IDs in Rodian Master waves are allowed and documented per team; realm family stacks and representative packs require six distinct creatures.",
            ],
        },
        "scenarios": scenarios,
        "notes": shard_notes,
    }
    save("scenarios", payload)

    # ------------------------------------------------------------------
    # Update meta.json ledger (counts, coverage, snapshotNotes, gaps)
    # ------------------------------------------------------------------
    def scenario_sourced(s: dict) -> bool:
        return any(
            c.get("confidence") != "unknown" and c.get("evidence") not in ("none", None, "")
            for c in s.get("provenance", [])
        )

    sourced = sum(1 for s in scenarios if scenario_sourced(s))
    meta.setdefault("counts", {})["scenarios"] = len(scenarios)
    meta.setdefault("coverage", {})["scenarios"] = {
        "total": len(scenarios),
        "sourced": sourced,
        "unknownOnly": len(scenarios) - sourced,
    }
    meta.setdefault("snapshotNotes", {})["scenarios"] = (
        "data/curated/scenarios.json compiled by pipeline/build_scenarios.py — real family six-stacks and realm "
        "representative packs, 156 Siralim Wiki Rodian Master teams (legacy/community template; 33 preserve intentional "
        "duplicate creature IDs from the wiki table), 21 story boss profiles, 105 Nether Boss profiles, 300 Gate of the "
        "Gods template/proxy encounters (wiki trait + difficulty level table; proxy god base stats = average statted-creature "
        "base stats scaled at enemy level, then benchmark isBoss boss multipliers: health x25, attack x1.25, intelligence x1.25, "
        "defense x1.15, speed x0.9; challenge trait/orbs/mechanics unmodeled), and 10 False God profiles. Confidence, stats "
        "policy, provenance and unmodeled notes are stored per scenario."
    )
    scenario_gaps = [
        "Scenarios: Story bosses, Nether Bosses and False Gods have no documented base stats, levels, traits or fixed companions in structured data; their scenarios are profile-only (no waves) and the simulator falls back to the training dummy with a warning.",
        f"Scenarios: Gate of the Gods god stats/classes are not documented; the god is a clearly labelled proxy using the average base stats of statted creatures (proxy class Chaos), scaled at enemy level and then multiplied by the benchmark boss multipliers for isBoss=true ({PROXY_BOSS_MULTIPLIERS}), plus five deterministic real realm creatures. The god's unique challenge trait, Nether Orbs and other mechanics are recorded/flagged but not simulated.",
        f"Scenarios: Rodian Creature Master teams come from the Siralim Wiki's community/legacy table (sourced from a Steam guide); two spelling errors were resolved to canonical creature names, and teams/fusions may differ in 2.0 or under Realm Instability. Labeled confidence 'template'. {master_duplicate_teams} of {master_count} teams intentionally repeat creature IDs as listed in the wiki table; duplicates are preserved and allowed in Master waves.",
        "Scenarios: Realm representative packs and family stacks are deterministic roster-derived samples of real statted creatures, not exact game encounter tables; enemy levels, traits, gems, fusions and realm modifiers are not specified.",
        "Scenarios: Gate companion creatures are sampled deterministically from the god's realm pool (realmDepth <= 240) rather than reproducing the game's random 5-creature roll; Nether Boss and story multi-part mechanics are not simulated.",
    ]
    gaps = [g for g in meta.get("gaps", []) if not str(g).startswith("Scenarios: ")]
    meta["gaps"] = gaps + scenario_gaps
    save("meta", meta)

    print(
        f"scenarios written: {len(scenarios)} "
        + ", ".join(f"{k}={v}" for k, v in counts.items() if k != "total")
        + f" | realm packs={pack_count} family stacks={family_count} | coverage sourced={sourced}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
