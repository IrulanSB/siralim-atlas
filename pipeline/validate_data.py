"""Validate the generated public/data shards. Exits non-zero on hard failures."""
from __future__ import annotations

import json
import os
import re
import sys
from collections import Counter
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"
ERRORS: list[str] = []
WARNINGS: list[str] = []


def load(name: str):
    return json.loads((DATA / name).read_text(encoding="utf-8"))


def err(msg: str):
    ERRORS.append(msg)


def warn(msg: str):
    WARNINGS.append(msg)


meta = load("meta.json")
rules = load("rules.json")
creatures = load("creatures.json")
traits = load("traits.json")
materials = load("materials.json")
spells = load("spells.json")
specs = load("specs.json")
perks = load("perks.json")
relics = load("relics.json")
cards = load("cards.json")
artifact_mods = load("artifactMods.json")
gem_props = load("gemProps.json")
reference = load("reference.json")
community = load("communityBuilds.json")
scenarios_shard = load("scenarios.json")

shards = {
    "creatures": creatures, "traits": traits, "materials": materials, "spells": spells, "specs": specs,
    "perks": perks, "relics": relics, "cards": cards, "artifactMods": artifact_mods, "gemProps": gem_props,
}
for name, arr in shards.items():
    ids = [x["id"] for x in arr]
    dupes = [k for k, v in Counter(ids).items() if v > 1]
    if dupes:
        err(f"{name}: duplicate ids {dupes[:5]}")
    if len(arr) != meta["counts"].get(name):
        err(f"{name}: count {len(arr)} != meta {meta['counts'].get(name)}")
    cov = meta["coverage"].get(name)
    if not cov:
        err(f"{name}: missing coverage")
        continue
    usage_kinds = {"traitSlot"} if name == "materials" else set()
    sourced = sum(
        1 for x in arr
        if any(c.get("confidence") != "unknown" and c.get("kind") not in usage_kinds for c in x.get("acquisition", x.get("unlock", [])))
    )
    unknown = len(arr) - sourced
    if (cov["total"], cov["sourced"], cov["unknownOnly"]) != (len(arr), sourced, unknown):
        err(f"{name}: coverage mismatch meta={cov} actual={(len(arr), sourced, unknown)}")

id_sets = {
    "creature": {c["id"] for c in creatures}, "trait": {t["id"] for t in traits}, "material": {m["id"] for m in materials},
    "spell": {s["id"] for s in spells}, "spec": {s["id"] for s in specs}, "perk": {p["id"] for p in perks},
    "relic": {r["id"] for r in relics}, "cardset": {c["id"] for c in cards}, "artmod": {a["id"] for a in artifact_mods},
    "gemprop": {g["id"] for g in gem_props},
}

for c in creatures:
    if c["traitId"] and c["traitId"] not in id_sets["trait"]:
        err(f"creature {c['name']}: traitId {c['traitId']} unresolved")
    if c["materialId"] and c["materialId"] not in id_sets["material"]:
        err(f"creature {c['name']}: materialId {c['materialId']} unresolved")
    if c["hasStats"] and not c["baseStats"]:
        err(f"creature {c['name']}: hasStats without baseStats")
    if not c["acquisition"]:
        err(f"creature {c['name']}: empty acquisition")
    if c["klass"] and c["klass"] not in ("Chaos", "Death", "Life", "Nature", "Sorcery"):
        err(f"creature {c['name']}: bad class {c['klass']}")

for t in traits:
    if t["materialId"] and t["materialId"] not in id_sets["material"]:
        err(f"trait {t['name']}: material unresolved")
    if not t["text"]:
        err(f"trait {t['name']}: empty text")
    if not t["acquisition"]:
        err(f"trait {t['name']}: empty acquisition")

for p in perks:
    if not p["specId"] or p["specId"] not in id_sets["spec"]:
        err(f"perk {p['name']}: specId unresolved ({p['specId']})")
    if p["ranks"] < 1 or p["costPerRank"] < 0:
        err(f"perk {p['name']}: invalid ranks/cost")
    if p["anointmentEligible"] and p["anointmentExcludedBy2_0"]:
        err(f"perk {p['name']}: anointmentEligible and excluded")

perk_ids = {p["id"] for p in perks}
for s in specs:
    if not s["perkIds"]:
        err(f"spec {s['name']}: no perks")
    for pid in s["perkIds"]:
        if pid not in perk_ids:
            err(f"spec {s['name']}: unknown perk {pid}")
if len(specs) != 43:
    err(f"specs: expected 43, got {len(specs)}")
if sum(1 for p in perks if p["specName"] == "Unassigned"):
    err("perks: unassigned perks remain")

for r in relics:
    ranks = [x["rank"] for x in r["ranks"]]
    if ranks != [10, 20, 30, 40, 50, 60, 70, 80, 90, 100]:
        err(f"relic {r['name']}: unexpected ranks {ranks}")
for c in cards:
    if len(c["tiers"]) != 3:
        err(f"cardset {c['family']}: expected 3 tiers")
if len(relics) != 31:
    warn(f"relics: expected 31, got {len(relics)}")
if len(cards) != 155:
    warn(f"cards: expected 155, got {len(cards)}")
if len(artifact_mods) != 64:
    err(f"artifactMods: expected 64, got {len(artifact_mods)}")
if len(gem_props) != 28:
    err(f"gemProps: expected 28, got {len(gem_props)}")

# Evidence consistency + text hygiene across every claim/record
allowed_conf = {"verified", "official", "community", "unknown"}
allowed_evidence = {s["id"] for s in rules["sourceRegistry"]} | {"none"}

def check_claims(owner: str, claims: list[dict]):
    for c in claims:
        if c.get("confidence") not in allowed_conf:
            err(f"{owner}: bad confidence {c.get('confidence')}")
        if c.get("evidence") not in allowed_evidence:
            err(f"{owner}: unknown evidence id {c.get('evidence')}")
        if c.get("confidence") == "unknown" and c.get("evidence") != "none":
            err(f"{owner}: unknown confidence must use evidence=none")
        if c.get("confidence") != "unknown" and c.get("evidence") == "none":
            err(f"{owner}: non-unknown claim has no evidence")
        if not c.get("label"):
            err(f"{owner}: claim without label")


for name, arr in shards.items():
    for x in arr:
        check_claims(f"{name}:{x.get('name', x['id'])}", x.get("acquisition", x.get("unlock", [])))

TOKEN_RE = re.compile(r"\{[^{}]+\}|\[[a-z_]+(?:,[0-9]+)?\]")
for name, arr in shards.items():
    for x in arr:
        for field in ("name", "text", "description", "unlockText"):
            v = x.get(field) or ""
            if "\ufffd" in v:
                err(f"{name}:{x.get('name')}: replacement character in {field}")
            if TOKEN_RE.search(v):
                err(f"{name}:{x.get('name')}: unresolved markup in {field}: {TOKEN_RE.search(v).group(0)}")

# Source claims sanity: JSON has no NaN, rule costs sum correctly
tier_costs = {1: rules["artifactCosts"]["craft"]}
running = rules["artifactCosts"]["craft"]
for row in rules["artifactCosts"]["tierUpgrade"]:
    running += row["cost"]
    tier_costs[row["to"]] = running
if tier_costs[50] != rules["artifactCosts"]["cumulativeTo50"]:
    err(f"artifactCosts: tier 50 total {tier_costs[50]} != {rules['artifactCosts']['cumulativeTo50']}")
if tier_costs[50] + rules["artifactCosts"]["extraUpgrade"] != rules["artifactCosts"]["cumulativeAll"]:
    err("artifactCosts: cumulativeAll mismatch")
if len(rules["artifactCosts"]["tierUpgrade"]) != 49:
    err("artifactCosts: expected 49 tier upgrades")

# Community build library (player builds; not part of the record coverage ledger).
cbuilds = community.get("builds") or []
if len(cbuilds) != meta["counts"].get("communityBuilds"):
    err(f"communityBuilds: count {len(cbuilds)} != meta {meta['counts'].get('communityBuilds')}")
cb_ids = [b.get("id") for b in cbuilds]
if len(set(cb_ids)) != len(cb_ids):
    err("communityBuilds: duplicate ids")
for b in cbuilds:
    if not b.get("plannerUrl", "").startswith("https://"):
        err(f"communityBuilds:{b.get('id')}: missing plannerUrl")
    if not isinstance(b.get("build"), dict) or len(b["build"].get("party", [])) != 6:
        err(f"communityBuilds:{b.get('id')}: build must have six party slots")

# ---------------------------------------------------------------------------
# Scenario library shard (public/data/scenarios.json)
# ---------------------------------------------------------------------------
SCENARIO_CATEGORIES = ["realm", "story", "nether", "gate", "master", "falsegod"]
SCENARIO_CONFIDENCE = {"verified", "template", "profile", "derived", "proxy"}
SCENARIO_STATS_POLICY = {"data-backed", "mixed", "proxy", "profile-only"}
SCENARIO_PROV_CONFIDENCE = {"verified", "official", "community", "profile", "template", "derived", "proxy"}
SCENARIO_PROV_EVIDENCE = {"game-files", "patch-2.0", "wiki", "derived"}
GATE_ENEMY_LEVELS = {1: 100, 2: 150, 3: 200, 4: 250, 5: 300, 6: 400, 7: 500, 8: 700, 9: 1000, 10: 1500}
PROXY_LABEL = "Gate god proxy (stats assumed)"
# Hosts actually used by scenario provenance (Siralim Wiki wiki.gg + Siralim Ultimate JP Wiki walkthrough).
SCENARIO_SOURCE_URL_HOSTS = {"siralimultimate.wiki.gg", "wikiwiki.jp"}
EXPECTED_DUPLICATE_MASTER_TEAMS = 33


def check_scenario_provenance(owner: str, claims):
    if not isinstance(claims, list) or not claims:
        err(f"scenario {owner}: missing provenance claims")
        return
    for c in claims:
        if not isinstance(c, dict):
            err(f"scenario {owner}: provenance claim is not an object")
            continue
        for key in ("kind", "label", "evidence", "confidence"):
            if not isinstance(c.get(key), str) or not c.get(key).strip():
                err(f"scenario {owner}: provenance missing {key}")
        if c.get("evidence") not in SCENARIO_PROV_EVIDENCE:
            err(f"scenario {owner}: bad provenance evidence {c.get('evidence')}")
        if c.get("confidence") not in SCENARIO_PROV_CONFIDENCE:
            err(f"scenario {owner}: bad provenance confidence {c.get('confidence')}")
        if c.get("sourceUrl"):
            raw_url = str(c["sourceUrl"])
            parsed_url = urlparse(raw_url)
            if parsed_url.scheme != "https":
                err(f"scenario {owner}: provenance sourceUrl must use https")
            if not parsed_url.hostname or parsed_url.hostname.lower() not in SCENARIO_SOURCE_URL_HOSTS:
                err(f"scenario {owner}: provenance sourceUrl host {parsed_url.hostname!r} is not in allowed hosts {sorted(SCENARIO_SOURCE_URL_HOSTS)}")
        allowed_keys = {"kind", "label", "detail", "evidence", "confidence", "sourceRef", "sourceUrl"}
        extra = set(c.keys()) - allowed_keys
        if extra:
            err(f"scenario {owner}: unexpected provenance keys {sorted(extra)}")


def check_scenario_enemies(owner: str, wave: dict, *, allow_proxy: bool, proxy_index: int | None = None):
    enemies = wave.get("enemies")
    if not isinstance(enemies, list):
        err(f"scenario {owner}: wave enemies must be a list")
        return []
    if len(enemies) > 6:
        err(f"scenario {owner}: wave has {len(enemies)} enemies (max 6)")
    resolved = []
    for idx, e in enumerate(enemies):
        if not isinstance(e, dict):
            err(f"scenario {owner}: enemy {idx + 1} is not an object")
            continue
        allowed_keys = {"creatureId", "fusionId", "traitIds", "gems", "level", "statScale", "isBoss", "label", "proxyStats", "proxyClass"}
        extra = set(e.keys()) - allowed_keys
        if extra:
            err(f"scenario {owner}: enemy {idx + 1} unexpected keys {sorted(extra)}")
        cid = e.get("creatureId")
        if "proxyStats" in e and (cid is not None or not allow_proxy):
            err(f"scenario {owner}: proxyStats is only allowed on a proxy enemy (creatureId null) in a Gate proxy scenario")
        if cid is None:
            if not allow_proxy:
                err(f"scenario {owner}: enemy {idx + 1} has null creatureId outside a Gate proxy")
                continue
            if proxy_index is not None and idx != proxy_index:
                err(f"scenario {owner}: proxy enemy must be at index {proxy_index + 1}")
            ps = e.get("proxyStats")
            if not isinstance(ps, dict):
                err(f"scenario {owner}: proxy enemy missing proxyStats")
            else:
                for k in ("health", "attack", "intelligence", "defense", "speed"):
                    if not isinstance(ps.get(k), (int, float)) or not (ps.get(k) > 0):
                        err(f"scenario {owner}: proxyStats.{k} invalid")
                extra_ps = set(ps.keys()) - {"health", "attack", "intelligence", "defense", "speed"}
                if extra_ps:
                    err(f"scenario {owner}: proxyStats unexpected keys {sorted(extra_ps)}")
            if not isinstance(e.get("proxyClass"), str) or not e.get("proxyClass").strip():
                err(f"scenario {owner}: proxy enemy missing proxyClass")
            if not isinstance(e.get("label"), str) or not e.get("label").strip():
                err(f"scenario {owner}: proxy enemy missing label")
            if e.get("isBoss") is not True:
                err(f"scenario {owner}: proxy enemy must set isBoss true")
            continue
        if not isinstance(cid, str) or cid not in id_sets["creature"]:
            err(f"scenario {owner}: enemy {idx + 1} unresolved creatureId {cid!r}")
            continue
        cr = next((c for c in creatures if c["id"] == cid), None)
        if not cr or not cr.get("hasStats") or not cr.get("baseStats"):
            err(f"scenario {owner}: enemy creature {cid} has no base stats")
        resolved.append(cid)
        fusion = e.get("fusionId")
        if fusion is not None and (not isinstance(fusion, str) or fusion not in id_sets["creature"]):
            err(f"scenario {owner}: enemy {idx + 1} unresolved fusionId {fusion!r}")
        trait_ids_e = e.get("traitIds")
        if trait_ids_e is not None:
            if not isinstance(trait_ids_e, list) or len(trait_ids_e) > 6:
                err(f"scenario {owner}: enemy {idx + 1} traitIds must be a list of <=6")
            else:
                for tid in trait_ids_e:
                    if tid not in id_sets["trait"]:
                        err(f"scenario {owner}: enemy {idx + 1} unresolved traitId {tid!r}")
        gems = e.get("gems")
        if gems is not None:
            if not isinstance(gems, list) or len(gems) > 6:
                err(f"scenario {owner}: enemy {idx + 1} gems must be a list of <=6")
            else:
                for g in gems:
                    if not isinstance(g, dict):
                        err(f"scenario {owner}: enemy {idx + 1} gem is not an object")
                        continue
                    if g.get("spellId") not in id_sets["spell"]:
                        err(f"scenario {owner}: enemy {idx + 1} unresolved gem spellId {g.get('spellId')!r}")
                    tier = g.get("tier")
                    if not isinstance(tier, int) or not (1 <= tier <= 15):
                        err(f"scenario {owner}: enemy {idx + 1} gem tier invalid {tier!r}")
                    props = g.get("propertyIds") or []
                    if not isinstance(props, list) or len(props) > 3:
                        err(f"scenario {owner}: enemy {idx + 1} gem propertyIds must be <=3")
                    else:
                        for pid in props:
                            if pid not in id_sets["gemprop"]:
                                err(f"scenario {owner}: enemy {idx + 1} unresolved gem propertyId {pid!r}")
        level = e.get("level")
        if level is not None and (not isinstance(level, int) or level < 1):
            err(f"scenario {owner}: enemy {idx + 1} invalid level {level!r}")
        scale = e.get("statScale")
        if scale is not None and (not isinstance(scale, (int, float)) or scale <= 0):
            err(f"scenario {owner}: enemy {idx + 1} invalid statScale {scale!r}")
        label = e.get("label")
        if label is not None and (not isinstance(label, str) or not label.strip()):
            err(f"scenario {owner}: enemy {idx + 1} empty label")
    return resolved


scenario_list = scenarios_shard.get("scenarios")
if not isinstance(scenario_list, list):
    err("scenarios: missing scenarios array")
    scenario_list = []
else:
    smeta = scenarios_shard.get("meta") or {}
    if smeta.get("snapshot") != meta.get("snapshot"):
        err(f"scenarios: meta.snapshot {smeta.get('snapshot')} != meta.json {meta.get('snapshot')}")
    if smeta.get("ruleset") != meta.get("ruleset"):
        err(f"scenarios: meta.ruleset {smeta.get('ruleset')} != meta.json {meta.get('ruleset')}")
    if smeta.get("gameBuildId") != meta.get("steamBuildId"):
        err(f"scenarios: meta.gameBuildId {smeta.get('gameBuildId')} != meta.json steamBuildId {meta.get('steamBuildId')}")
    extra_top = set(scenarios_shard.keys()) - {"meta", "scenarios", "notes"}
    if extra_top:
        err(f"scenarios: unexpected top-level keys {sorted(extra_top)}")
    extra_meta = set(smeta.keys()) - {"snapshot", "ruleset", "gameBuildId", "counts", "notes"}
    if extra_meta:
        err(f"scenarios: unexpected meta keys {sorted(extra_meta)}")
    if not isinstance(scenarios_shard.get("notes", []), list):
        err("scenarios: notes must be a list")

    sids = [s.get("id") for s in scenario_list]
    sdupes = [k for k, v in Counter(sids).items() if v > 1]
    if sdupes:
        err(f"scenarios: duplicate ids {sdupes[:5]}")
    cat_counts = Counter(s.get("category") for s in scenario_list)
    expected_counts = {"total": len(scenario_list), **{c: cat_counts.get(c, 0) for c in SCENARIO_CATEGORIES}}
    scounts = smeta.get("counts") or {}
    if scounts != expected_counts:
        err(f"scenarios: meta.counts {scounts} != actual {expected_counts}")
    expected_category_totals = {"realm": 116, "story": 21, "nether": 105, "gate": 300, "master": 156, "falsegod": 10}
    if dict(cat_counts) != expected_category_totals:
        err(f"scenarios: category counts {dict(cat_counts)} != expected {expected_category_totals}")

    realm_set = {g["realm"] for g in reference["godsAndRealms"]}
    god_realm = {g["god"]: g["realm"] for g in reference["godsAndRealms"]}
    creature_by_id_v = {c["id"]: c for c in creatures}
    statted = [c for c in creatures if c.get("baseStats")]
    avg = {
        k: sum(c["baseStats"][k] for c in statted) / max(1, len(statted))
        for k in ("health", "attack", "intelligence", "defense", "speed")
    }

    def has_realm_claim(c: dict, realm: str) -> bool:
        return any(a.get("kind") == "realm" and a.get("location") == realm for a in c.get("acquisition", []))

    scenario_fields = {
        "id", "name", "category", "group", "realm", "realmDepth", "tier", "difficulty", "description",
        "confidence", "statsPolicy", "objective", "allyLevel", "enemyLevel", "waves", "tags",
        "provenance", "unmodeled", "notes",
    }
    family_stack_count = 0
    realm_pack_count = 0
    gate_keys = set()
    master_names = []
    master_duplicate_teams = 0
    nether_seen = {}
    nether_order_keys = []

    for s in scenario_list:
        if not isinstance(s, dict):
            err("scenarios: entry is not an object")
            continue
        sid = s.get("id")
        owner = str(sid)
        extra = set(s.keys()) - scenario_fields
        if extra:
            err(f"scenario {owner}: unexpected fields {sorted(extra)}")
        if not isinstance(sid, str) or not sid.strip():
            err("scenarios: empty id")
        if not isinstance(s.get("name"), str) or not s.get("name", "").strip():
            err(f"scenario {owner}: empty name")
        if not isinstance(s.get("description"), str) or not s.get("description", "").strip():
            err(f"scenario {owner}: empty description")
        cat = s.get("category")
        if cat not in SCENARIO_CATEGORIES:
            err(f"scenario {owner}: bad category {cat!r}")
        if s.get("confidence") not in SCENARIO_CONFIDENCE:
            err(f"scenario {owner}: bad confidence {s.get('confidence')!r}")
        if s.get("statsPolicy") not in SCENARIO_STATS_POLICY:
            err(f"scenario {owner}: bad statsPolicy {s.get('statsPolicy')!r}")
        if s.get("objective") != "clear":
            err(f"scenario {owner}: objective must be 'clear'")
        if s.get("statsPolicy") == "profile-only" and s.get("waves") != []:
            err(f"scenario {owner}: profile-only scenario must have empty waves")
        waves = s.get("waves")
        if not isinstance(waves, list):
            err(f"scenario {owner}: waves must be a list")
            waves = []
        if len(waves) > 10:
            err(f"scenario {owner}: too many waves ({len(waves)} > 10)")
        tags = s.get("tags", [])
        if tags is not None and (not isinstance(tags, list) or any(not isinstance(t, str) for t in tags)):
            err(f"scenario {owner}: tags must be a list of strings")
        unmodeled = s.get("unmodeled", [])
        if unmodeled is not None and (not isinstance(unmodeled, list) or any(not isinstance(t, str) for t in unmodeled)):
            err(f"scenario {owner}: unmodeled must be a list of strings")
        check_scenario_provenance(owner, s.get("provenance"))
        # Optional numeric fields: validate positive integer ranges (null is allowed where the contract permits it).
        for field, lo, hi in (("realmDepth", 1, 99999), ("allyLevel", 1, 100000), ("enemyLevel", 1, 100000)):
            v = s.get(field)
            if v is not None and (isinstance(v, bool) or not isinstance(v, int) or not (lo <= v <= hi)):
                err(f"scenario {owner}: {field} must be an integer in {lo}..{hi} or null, got {v!r}")
        for field, lo, hi in (("tier", 1, 3), ("difficulty", 1, 10)):
            v = s.get(field)
            if v is not None and (isinstance(v, bool) or not isinstance(v, int) or not (lo <= v <= hi)):
                err(f"scenario {owner}: {field} must be an integer in {lo}..{hi} or null, got {v!r}")

        tag_set = set(tags or [])
        if cat in ("story", "nether", "falsegod"):
            if s.get("confidence") != "profile" or s.get("statsPolicy") != "profile-only":
                err(f"scenario {owner}: {cat} scenario must be confidence=profile statsPolicy=profile-only")
            if waves:
                err(f"scenario {owner}: {cat} profile scenario must have no waves")

        if cat == "story":
            if s.get("realm") not in realm_set:
                err(f"scenario {owner}: unknown story realm {s.get('realm')!r}")
            rd = s.get("realmDepth")
            if not isinstance(rd, int) or not (1 <= rd <= 64):
                err(f"scenario {owner}: invalid story realmDepth {rd!r}")
        elif cat == "nether":
            if s.get("tier") not in (1, 2, 3):
                err(f"scenario {owner}: bad nether tier {s.get('tier')!r}")
            m = re.match(r"^nether:(.+):t([123])$", sid or "")
            if not m:
                err(f"scenario {owner}: nether id must look like nether:<key>:t<tier>")
            else:
                key, t = m.group(1), int(m.group(2))
                if s.get("tier") != t:
                    err(f"scenario {owner}: nether id tier {t} != tier field {s.get('tier')}")
                if key not in nether_seen:
                    nether_seen[key] = {}
                    nether_order_keys.append(key)
                nether_seen[key][t] = s
            if s.get("confidence") != "profile" or s.get("statsPolicy") != "profile-only":
                err(f"scenario {owner}: nether scenario must be profile-only")
        elif cat == "falsegod":
            if s.get("group") != "False Gods":
                err(f"scenario {owner}: falsegod group must be 'False Gods'")
            if "six-part" not in (s.get("notes") or "").lower():
                err(f"scenario {owner}: falsegod notes must include the six-part boss note")
        elif cat == "gate":
            d = s.get("difficulty")
            if not isinstance(d, int) or d not in GATE_ENEMY_LEVELS:
                err(f"scenario {owner}: bad gate difficulty {d!r}")
                continue
            if s.get("confidence") != "template" or s.get("statsPolicy") != "proxy":
                err(f"scenario {owner}: gate scenario must be confidence=template statsPolicy=proxy")
            if s.get("realmDepth") != 240:
                err(f"scenario {owner}: gate realmDepth must be 240")
            if s.get("allyLevel") != 100:
                err(f"scenario {owner}: gate allyLevel must be 100")
            if s.get("enemyLevel") != GATE_ENEMY_LEVELS[d]:
                err(f"scenario {owner}: gate enemyLevel {s.get('enemyLevel')} != {GATE_ENEMY_LEVELS[d]}")
            if s.get("realm") not in realm_set:
                err(f"scenario {owner}: unknown gate realm {s.get('realm')!r}")
            gate_desc = f"{s.get('description') or ''} {s.get('notes') or ''}".lower()
            if "benchmark boss multipliers" not in gate_desc:
                err(f"scenario {owner}: gate description/notes must disclose the benchmark boss multipliers applied to the isBoss proxy")
            proxy_claim = next((c for c in s.get("provenance", []) if c.get("kind") == "proxy-stats"), None)
            if not proxy_claim or "benchmark boss multipliers" not in (proxy_claim.get("detail") or "").lower():
                err(f"scenario {owner}: proxy-stats provenance must disclose the benchmark boss multipliers")
            unmodeled_text = " ".join(s.get("unmodeled") or []).lower()
            if "benchmark boss multipliers" not in unmodeled_text:
                err(f"scenario {owner}: gate unmodeled notes must disclose the benchmark boss multipliers")
            if "orbs" not in unmodeled_text or "unmodeled" not in unmodeled_text:
                err(f"scenario {owner}: gate unmodeled notes must flag god challenge trait/orbs/mechanics as unmodeled")
            m = re.match(r"^gate:(.+):d(\d+)$", sid or "")
            if not m:
                err(f"scenario {owner}: gate id must look like gate:<god>:d<difficulty>")
            else:
                if int(m.group(2)) != d:
                    err(f"scenario {owner}: gate id difficulty != difficulty field")
                gate_keys.add((m.group(1), d))
            if len(waves) != 1:
                err(f"scenario {owner}: gate must have exactly 1 wave")
            elif isinstance(waves[0], dict):
                w = waves[0]
                if set(w.keys()) - {"label", "enemies"}:
                    err(f"scenario {owner}: unexpected wave keys {sorted(set(w.keys()) - {'label', 'enemies'})}")
                enemies = w.get("enemies")
                if not isinstance(enemies, list) or len(enemies) != 6:
                    err(f"scenario {owner}: gate wave must have 6 enemies")
                else:
                    first = enemies[0]
                    if not isinstance(first, dict) or first.get("creatureId") is not None:
                        err(f"scenario {owner}: gate enemy 1 must be the proxy (creatureId null)")
                    else:
                        if first.get("label") != PROXY_LABEL:
                            err(f"scenario {owner}: gate proxy label must be {PROXY_LABEL!r}")
                        if first.get("proxyClass") not in ("Chaos", "neutral", "Neutral"):
                            err(f"scenario {owner}: gate proxyClass must be Chaos or neutral, got {first.get('proxyClass')!r}")
                        ps = first.get("proxyStats") or {}
                        for k, v in avg.items():
                            if not isinstance(ps.get(k), (int, float)) or abs(ps[k] - v) > 2e-6:
                                err(f"scenario {owner}: proxyStats.{k}={ps.get(k)!r} does not match average {v:.6f}")
                    resolved = check_scenario_enemies(owner, w, allow_proxy=True, proxy_index=0)
                    if len(resolved) != 5 or len(set(resolved)) != 5:
                        err(f"scenario {owner}: gate needs 5 distinct real companions")
                    for cid in resolved:
                        c = creature_by_id_v.get(cid)
                        if not c:
                            continue
                        if not has_realm_claim(c, s.get("realm")):
                            err(f"scenario {owner}: companion {cid} has no realm claim for {s.get('realm')}")
                        rd = c.get("realmDepth")
                        if rd is None or rd > 240:
                            err(f"scenario {owner}: companion {cid} realmDepth {rd!r} > 240 or missing")
        elif cat == "master":
            if not isinstance(s.get("name"), str) or not s.get("name", "").startswith("Master of "):
                err(f"scenario {owner}: master name must start with 'Master of '")
            if s.get("group") != s.get("name"):
                err(f"scenario {owner}: master group must equal name")
            if s.get("confidence") != "template" or s.get("statsPolicy") != "data-backed":
                err(f"scenario {owner}: master must be confidence=template statsPolicy=data-backed")
            if len(waves) != 1:
                err(f"scenario {owner}: master must have 1 wave")
            elif isinstance(waves[0], dict):
                if set(waves[0].keys()) - {"label", "enemies"}:
                    err(f"scenario {owner}: unexpected wave keys")
                resolved = check_scenario_enemies(owner, waves[0], allow_proxy=False)
                if len(resolved) != 6:
                    err(f"scenario {owner}: master wave must resolve 6 creature IDs, got {len(resolved)}")
                elif len(set(resolved)) < 6:
                    # Intentional duplicate creature IDs from the wiki team table are allowed for Masters only.
                    master_duplicate_teams += 1
                    if "intentional duplicate" not in (s.get("notes") or "").lower():
                        err(f"scenario {owner}: Master team repeats creature IDs (allowed); notes must document the intentional duplicate")
            master_names.append(s.get("name"))
        elif cat == "realm":
            if not isinstance(waves, list):
                continue
            if isinstance(sid, str) and sid.startswith("realm:family:"):
                family_stack_count += 1
                if s.get("confidence") not in ("verified", "derived"):
                    err(f"scenario {owner}: family stack confidence must be verified or derived")
                if s.get("statsPolicy") != "data-backed":
                    err(f"scenario {owner}: family stack must be data-backed")
                if len(waves) != 1:
                    err(f"scenario {owner}: family stack must have 1 wave")
                elif isinstance(waves[0], dict):
                    resolved = check_scenario_enemies(owner, waves[0], allow_proxy=False)
                    if len(resolved) != 6 or len(set(resolved)) != 6:
                        err(f"scenario {owner}: family stack needs 6 distinct real creature IDs")
            elif isinstance(sid, str) and sid.startswith("realm:pack:"):
                realm_pack_count += 1
                if s.get("confidence") != "derived" or s.get("statsPolicy") != "data-backed":
                    err(f"scenario {owner}: realm pack must be confidence=derived statsPolicy=data-backed")
                if s.get("realm") not in realm_set:
                    err(f"scenario {owner}: realm pack unknown realm {s.get('realm')!r}")
                rd = s.get("realmDepth")
                if not isinstance(rd, int) or rd < 1:
                    err(f"scenario {owner}: realm pack invalid realmDepth {rd!r}")
                if "representative pack" not in (s.get("name") or "").lower():
                    err(f"scenario {owner}: realm pack name must include 'representative pack'")
                if len(waves) != 1:
                    err(f"scenario {owner}: realm pack must have 1 wave")
                else:
                    if isinstance(waves[0], dict):
                        resolved = check_scenario_enemies(owner, waves[0], allow_proxy=False)
                        if len(resolved) != 6 or len(set(resolved)) != 6:
                            err(f"scenario {owner}: realm pack needs 6 distinct real creature IDs")
                        for cid in resolved:
                            c = creature_by_id_v.get(cid)
                            if not c:
                                continue
                            if not has_realm_claim(c, s.get("realm")):
                                err(f"scenario {owner}: pack creature {cid} has no realm claim for {s.get('realm')}")
                            crd = c.get("realmDepth")
                            if crd is None or not isinstance(rd, int) or crd > rd:
                                err(f"scenario {owner}: pack creature {cid} realmDepth {crd!r} > target {rd!r}")
                if not any(isinstance(t, str) and t.startswith("realm:") for t in (tags or [])):
                    err(f"scenario {owner}: realm pack tags must include realm filter")
                if not any(isinstance(t, str) and (t.startswith("depth:") or t.startswith("rd:")) for t in (tags or [])):
                    err(f"scenario {owner}: realm pack tags must include depth filter")
            else:
                err(f"scenario {owner}: realm scenario must be a family stack or representative pack")
        else:
            # validate waves for any category generically (defensive)
            for wave in waves:
                if isinstance(wave, dict):
                    check_scenario_enemies(owner, wave, allow_proxy=False)

        if cat not in ("realm", "gate", "master") and not isinstance(s.get("waves"), list):
            err(f"scenario {owner}: waves must be a list")
        # generic wave shape validation for story/nether/falsegod (empty) plus anything non-empty already covered
        if cat in ("story", "nether", "falsegod") and s.get("waves") != []:
            err(f"scenario {owner}: profile scenario waves must be []")

    # category-specific totals / cross-checks
    if family_stack_count != 5:
        err(f"scenarios: expected 5 family stacks, got {family_stack_count}")
    if realm_pack_count != 111:
        err(f"scenarios: expected 111 realm representative packs, got {realm_pack_count}")
    if cat_counts.get("story", 0) != 21:
        err(f"scenarios: expected 21 story profiles, got {cat_counts.get('story', 0)}")
    if cat_counts.get("nether", 0) != 105:
        err(f"scenarios: expected 105 nether profiles, got {cat_counts.get('nether', 0)}")
    if cat_counts.get("gate", 0) != 300:
        err(f"scenarios: expected 300 gate scenarios, got {cat_counts.get('gate', 0)}")
    if cat_counts.get("master", 0) != 156:
        err(f"scenarios: expected 156 master scenarios, got {cat_counts.get('master', 0)}")
    if cat_counts.get("falsegod", 0) != 10:
        err(f"scenarios: expected 10 falsegod profiles, got {cat_counts.get('falsegod', 0)}")

    if len(nether_order_keys) != 35:
        err(f"scenarios: expected 35 distinct Nether Boss keys, got {len(nether_order_keys)}")
    for idx, key in enumerate(nether_order_keys):
        tiers_present = nether_seen[key]
        if set(tiers_present.keys()) != {1, 2, 3}:
            err(f"scenarios: nether boss {key} missing tiers: has {sorted(tiers_present.keys())}")
            continue
        for tier in (1, 2, 3):
            expected_depth = (70 + 5 * idx) if tier == 1 else ((245 + 5 * idx) if tier == 2 else (420 + 5 * idx))
            actual = tiers_present[tier].get("realmDepth")
            if actual != expected_depth:
                err(f"scenarios: nether boss {key} tier {tier} depth {actual!r} != expected {expected_depth}")

    def slugify(s: str) -> str:
        return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
    expected_gate_keys = {(slugify(g["god"]), d) for g in reference["godsAndRealms"] for d in range(1, 11)}
    if gate_keys != expected_gate_keys:
        missing = sorted(expected_gate_keys - gate_keys)[:3]
        extra = sorted(gate_keys - expected_gate_keys)[:3]
        err(f"scenarios: gate god/difficulty coverage mismatch (missing {missing}, extra {extra})")

    if len([n for n in master_names if n]) != 156:
        err(f"scenarios: expected 156 master names, got {len([n for n in master_names if n])}")
    if len(set(master_names)) != len(master_names):
        err("scenarios: duplicate master names")
    if master_duplicate_teams != EXPECTED_DUPLICATE_MASTER_TEAMS:
        err(f"scenarios: expected {EXPECTED_DUPLICATE_MASTER_TEAMS} Master teams with intentional duplicate creature IDs, got {master_duplicate_teams}")
    if not any("intentional duplicate" in str(n).lower() for n in (scenarios_shard.get("notes") or [])):
        err("scenarios: top-level notes must document intentional duplicate creature IDs in Master team waves")
    # false god names must match reference false gods
    fg_expected = {f["name"] for f in reference["falseGods"]}
    fg_actual = {s.get("name") for s in scenario_list if s.get("category") == "falsegod"}
    if fg_actual != fg_expected:
        err(f"scenarios: false god set mismatch {sorted(fg_actual ^ fg_expected)}")

    # meta ledger consistency
    if meta.get("counts", {}).get("scenarios") != len(scenario_list):
        err(f"meta.counts.scenarios {meta.get('counts', {}).get('scenarios')} != {len(scenario_list)}")
    sourced_count = sum(
        1 for s in scenario_list
        if any(c.get("confidence") != "unknown" and c.get("evidence") not in ("none", None, "") for c in s.get("provenance", []))
    )
    expected_cov = {"total": len(scenario_list), "sourced": sourced_count, "unknownOnly": len(scenario_list) - sourced_count}
    if meta.get("coverage", {}).get("scenarios") != expected_cov:
        err(f"meta.coverage.scenarios {meta.get('coverage', {}).get('scenarios')} != {expected_cov}")
    if "scenarios" not in (meta.get("snapshotNotes") or {}):
        err("meta.snapshotNotes missing scenarios note")
    scenario_gaps_meta = [g for g in meta.get("gaps", []) if str(g).startswith("Scenarios: ")]
    if not scenario_gaps_meta:
        err("meta.gaps missing Scenarios entries")
    if len(scenario_gaps_meta) != len(set(scenario_gaps_meta)):
        err("meta.gaps has duplicate Scenarios entries")

    # forbidden community providers must not appear in the scenario shard or scenario meta notes
    forbidden_scen = re.compile(r"rover-api|compendium-v2|creatures20-sheet|structured-compendium|Rover API|Structured Compendium|Compendium", re.I)
    scan_blob = json.dumps(
        {"scenarios": scenario_list, "notes": scenarios_shard.get("notes"), "metaNotes": (scenarios_shard.get("meta") or {}).get("notes"), "scenarioGaps": scenario_gaps_meta, "snapshotNote": (meta.get("snapshotNotes") or {}).get("scenarios")},
        ensure_ascii=False,
    )
    m_forbidden = forbidden_scen.search(scan_blob)
    if m_forbidden:
        err(f"scenarios: forbidden provider mention {m_forbidden.group(0)!r}")
    # text hygiene
    if "\ufffd" in scan_blob:
        err("scenarios: replacement character present")

print(f"Validated {sum(len(v) for v in shards.values())} records across {len(shards)} shards + {len(cbuilds)} community builds + {len(scenario_list)} scenarios.")
print(f"Counts: " + ", ".join(f"{k}={len(v)}" for k, v in shards.items()))
if WARNINGS:
    print("Warnings:")
    for w in WARNINGS:
        print("  -", w)
if ERRORS:
    print(f"FAILED with {len(ERRORS)} errors:")
    for e in ERRORS[:50]:
        print("  -", e)
    sys.exit(1)
print("OK — no hard errors.")
