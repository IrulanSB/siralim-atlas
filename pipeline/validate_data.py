"""Validate the generated public/data shards. Exits non-zero on hard failures."""
from __future__ import annotations

import json
import os
import re
import sys
from collections import Counter
from pathlib import Path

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

print(f"Validated {sum(len(v) for v in shards.values())} records across {len(shards)} shards + {len(cbuilds)} community builds.")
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
