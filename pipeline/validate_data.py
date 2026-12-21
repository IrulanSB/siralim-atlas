"""Validate the generated public/data shards. Exits non-zero on hard failures."""
from __future__ import annotations

import ipaddress
import json
import os
import re
import sys
from collections import Counter
from datetime import datetime, timezone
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
shared_shard = load("sharedBuilds.json")
scenarios_shard = load("scenarios.json")
atlas_guides_shard = load("atlasGuides.json")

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
    if name == "materials":
        usage_kinds = {"traitSlot"}
    elif name == "traits":
        usage_kinds = {"fusion", "traitSlot", "nether"}
    else:
        usage_kinds = set()

    def claim_bucket(claims):
        evidences = set()
        for c in claims:
            if c.get("kind") in usage_kinds or c.get("confidence") == "unknown":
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

    buckets = {"gameOnly": 0, "wikiOnly": 0, "gameAndWiki": 0, "unknownOnly": 0}
    for x in arr:
        buckets[claim_bucket(x.get("acquisition", x.get("unlock", [])))] += 1
    sourced = len(arr) - buckets["unknownOnly"]
    unknown = buckets["unknownOnly"]
    if (cov.get("total"), cov.get("sourced"), cov.get("unknownOnly")) != (len(arr), sourced, unknown):
        err(f"{name}: coverage mismatch meta={cov} actual={(len(arr), sourced, unknown)}")
    if "bySource" in cov:
        if cov["bySource"] != buckets:
            err(f"{name}: bySource mismatch meta={cov['bySource']} actual={buckets}")
        if sum(cov["bySource"].values()) != len(arr):
            err(f"{name}: bySource partition does not sum to {len(arr)}")
    if name == "creatures":
        with_stats = sum(1 for x in arr if x.get("hasStats") or x.get("baseStats"))
        if "withStats" in cov and cov["withStats"] != with_stats:
            err(f"creatures: coverage.withStats {cov['withStats']} != actual {with_stats}")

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

# ---------------------------------------------------------------------------
# Resolved data checks: Artifact 4th stat slot, God Shop materials, gem favor,
# realm metadata / installed realm properties
# ---------------------------------------------------------------------------
ar = rules.get("artifactRules", {})
if ar.get("innateStatSlot") != 1 or ar.get("statSlotsSocketable") != 3 or ar.get("statSlotsTotal") != 4:
    err("artifactRules: expected innateStatSlot=1, statSlotsSocketable=3, statSlotsTotal=4")
if "Innate artifact stat + 3 socketed Stat Slots" not in str(ar.get("statSlotExplanation", "")):
    err("artifactRules.statSlotExplanation missing resolved innate+3 explanation")
if "unresolved" in str(ar.get("statSlotDiscrepancy", "")).lower():
    err("artifactRules.statSlotDiscrepancy still describes an unresolved gap")

SHOP_COST_RE = re.compile(r"^Favor Rank (\d+) \u00b7 10 Emblems$")
god_shop_mat_count = 0
god_shop_mat_claims = 0
for m in materials:
    shop_claims = [c for c in m.get("acquisition", []) if c.get("kind") == "godShop"]
    if shop_claims:
        god_shop_mat_count += 1
        god_shop_mat_claims += len(shop_claims)
    for c in shop_claims:
        lbl = str(c.get("label", ""))
        if not lbl.endswith(" God Shop"):
            err(f"material {m['name']}: godShop label must be '<God> God Shop', got {lbl!r}")
            continue
        god = lbl[:-len(" God Shop")]
        cm = SHOP_COST_RE.match(str(c.get("cost", "")))
        if not cm:
            err(f"material {m['name']}: bad godShop cost {c.get('cost')!r}")
        else:
            rank = cm.group(1)
            if c.get("location") != f"{god} God Shop":
                err(f"material {m['name']}: godShop location mismatch {c.get('location')!r}")
            if c.get("prerequisites") != f"Reach Favor Rank {rank} with {god}":
                err(f"material {m['name']}: godShop prerequisites mismatch {c.get('prerequisites')!r}")
            if f"Favor Rank {rank}" not in str(c.get("detail", "")):
                err(f"material {m['name']}: godShop detail missing Favor Rank {rank}")
        pu = urlparse(str(c.get("evidenceUrl", "")))
        if c.get("evidence") != "wiki" or pu.scheme != "https" or pu.hostname != "siralimultimate.wiki.gg" or not pu.path.startswith("/wiki/"):
            err(f"material {m['name']}: godShop must cite a wiki.gg god page URL, got {c.get('evidenceUrl')!r}")
        if str(c.get("evidenceUrl", "")).rstrip("/").endswith("/Spell_Gems"):
            err(f"material {m['name']}: godShop evidenceUrl must be the god page, not Spell_Gems")
traits_with_god_shop = sum(1 for t in traits if any(c.get("kind") == "godShop" for c in t.get("acquisition", [])))
if god_shop_mat_count != 205 or god_shop_mat_claims != 205:
    err(f"materials: expected 205 materials with one godShop claim each, got {god_shop_mat_count} materials / {god_shop_mat_claims} claims")
if traits_with_god_shop != 205:
    err(f"traits: expected 205 traits with godShop claim, got {traits_with_god_shop}")
for unresolved_name in ("Death Axe", "War Axe"):
    m = next((x for x in materials if x["name"] == unresolved_name), None)
    if not m:
        err(f"materials: missing {unresolved_name}")
    elif any(c.get("kind") == "godShop" for c in m.get("acquisition", [])):
        err(f"materials: {unresolved_name} must not have an invented godShop rank claim")
    elif not any(c.get("kind") == "mission" for c in m.get("acquisition", [])):
        err(f"materials: {unresolved_name} should keep its Assassination Mission claim")
imp = next((x for x in materials if x["id"] == "material:impedance"), None)
if not imp or imp.get("name") != "Cerebral Wind":
    err("materials: material:impedance display name must be fixed to Cerebral Wind")
cerebral = next((c for c in creatures if c["name"] == "Cerebral Vortex"), None)
if not cerebral or cerebral.get("materialId") != "material:impedance":
    err("creatures: Cerebral Vortex must resolve materialId material:impedance")
fill_detail_claims = sum(
    1 for m in materials for c in m.get("acquisition", [])
    if c.get("kind") == "godShop" and "JP Wiki progression research" in str(c.get("detail", ""))
)
if fill_detail_claims != 14:
    err(f"godShop: expected 14 JP-progression fill claims (9 blank rows + 5 extra progression), got {fill_detail_claims}")
for mat_name, legacy in (
    ("Baleful Tusk", "Accursed Tusk"), ("Bladed Tusk", "Barbed Tusk"), ("Gold Tusk", "Dire Tusk"),
    ("Runic Tusk", "Mystic Tusk"), ("Corroded Tusk", "Oozing Tusk"), ("Armored Tusk", "Plated Tusk"),
    ("Merciful Stardust", "Judge Stardust"), ("Demolisher Stardust", "Desecrator Stardust"),
    ("Dimensional Stardust", "Agnostic Stardust"), ("Errant Stardust", "Heathen Stardust"),
):
    m = next((x for x in materials if x["name"] == mat_name), None)
    if not m:
        err(f"godShop alias target missing: {mat_name}")
    elif not any(c.get("kind") == "godShop" and legacy in str(c.get("detail", "")) for c in m.get("acquisition", [])):
        err(f"godShop alias {legacy} -> {mat_name}: raw legacy label must be preserved in detail")
azural_shop = [m for m in materials if any(
    c.get("kind") == "godShop" and str(c.get("label")) == "Azural God Shop" for c in m.get("acquisition", [])
)]
if len(azural_shop) != 8:
    err(f"godShop: expected 8 Azural materials with rank claims (6 base + 2 progression fills), got {len(azural_shop)}")

gem_pairs = set()
for g in gem_props:
    if g.get("favorRank") != 4:
        err(f"gemProp {g['id']}: favorRank must be 4, got {g.get('favorRank')!r}")
    gem_pairs.add((g.get("materialName"), g.get("god")))
    gm = next((c for c in g.get("acquisition", []) if c.get("kind") == "gemMaterial"), None)
    if not gm:
        err(f"gemProp {g['id']}: missing gemMaterial claim")
        continue
    if gm.get("cost") != "Favor Rank 4 \u00b7 1 Emblem in 2.0":
        err(f"gemProp {g['id']}: bad cost {gm.get('cost')!r}")
    if gm.get("prerequisites") != f"Reach Favor Rank 4 with {g.get('god')}":
        err(f"gemProp {g['id']}: bad prerequisites {gm.get('prerequisites')!r}")
    if gm.get("location") != f"{g.get('god')} God Shop":
        err(f"gemProp {g['id']}: bad location {gm.get('location')!r}")
    gu = urlparse(str(gm.get("evidenceUrl", "")))
    if gu.scheme != "https" or gu.hostname != "siralimultimate.wiki.gg" or not gu.path.startswith("/wiki/") or gu.path.rstrip("/").endswith("/Spell_Gems"):
        err(f"gemProp {g['id']}: gemMaterial must cite the god page, got {gm.get('evidenceUrl')!r}")
    if "Favor Rank 4" not in str(gm.get("detail", "")) or "1 Emblem" not in str(gm.get("detail", "")):
        err(f"gemProp {g['id']}: gemMaterial detail must state Favor Rank 4 and 1 Emblem")
    if not any(str(c.get("evidenceUrl", "")).rstrip("/").endswith("/Spell_Gems") for c in g.get("acquisition", [])):
        err(f"gemProp {g['id']}: must keep a Spell_Gems rule claim")
if len(gem_pairs) != 21:
    err(f"gemProps: expected 21 unique jewel/god pairs, got {len(gem_pairs)}")

ref_realms = reference.get("realms") or []
if len(ref_realms) != 30:
    err(f"reference.realms: expected 30 realm metadata entries, got {len(ref_realms)}")
else:
    expected_map = {g["god"]: g["realm"] for g in reference.get("godsAndRealms", [])}
    for rr in ref_realms:
        if expected_map.get(rr.get("god")) != rr.get("name"):
            err(f"reference.realms: god/realm mismatch {rr.get('god')!r}/{rr.get('name')!r}")
        if not isinstance(rr.get("roamingRaces"), list) or not rr.get("roamingRaces"):
            err(f"reference.realms {rr.get('name')}: roamingRaces must be a non-empty list")
        if not isinstance(rr.get("objectEncounters"), list):
            err(f"reference.realms {rr.get('name')}: objectEncounters must be a list")
    tort = next((r for r in ref_realms if r.get("name") == "Torture Chamber"), None)
    if not tort or "Underdweller" not in (tort.get("roamingRaces") or []):
        err("reference.realms Torture Chamber missing Underdweller roaming race")
if not isinstance(reference.get("realmProperties"), list) or len(reference.get("realmProperties")) < 60:
    err(f"reference.realmProperties: expected installed 2.0 realm property labels (>=60), got {len(reference.get('realmProperties') or [])}")
else:
    for rp in reference["realmProperties"]:
        if rp.get("target") not in ("Enemy", "Player", "Realm"):
            err(f"reference.realmProperties bad target {rp.get('target')!r}")
        if not str(rp.get("name", "")).strip() or not str(rp.get("text", "")).strip():
            err(f"reference.realmProperties empty name/text for {rp!r}")
        if not isinstance(rp.get("hidden"), bool):
            err(f"reference.realmProperties hidden must be bool for {rp.get('name')!r}")
for g in reference.get("godsAndRealms", []):
    if not isinstance(g.get("roamingRaces"), list) or not g.get("roamingRaces"):
        err(f"reference.godsAndRealms {g.get('god')}: missing roamingRaces metadata")
    if not isinstance(g.get("objectEncounters"), list):
        err(f"reference.godsAndRealms {g.get('god')}: missing objectEncounters metadata")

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

# No patch-note registry or patch-derived citations may remain in generated gameplay data.
for registry_owner, reg in (("meta", meta.get("sourceRegistry")), ("rules", rules.get("sourceRegistry")), ("rules.meta", (rules.get("meta") or {}).get("sources"))):
    if any(s.get("id") == "patch-2.0" for s in (reg or [])):
        err(f"{registry_owner}: patch-2.0 source entry must be removed")
for name in ("meta", "rules", "reference", "creatures", "traits", "materials", "spells", "specs", "perks", "relics", "cards", "artifactMods", "gemProps"):
    shard = load(f"{name}.json")
    blob = json.dumps(shard, ensure_ascii=False)
    if "patch-2.0" in blob:
        err(f"{name}: still contains patch-2.0 evidence")
    if "thylacinestudios.com" in blob.lower():
        err(f"{name}: still contains patch-note URL")
    if re.search(r"patch[- ]notes?", blob, re.I):
        err(f"{name}: still mentions patch notes")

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

# ---------------------------------------------------------------------------
# Shared builds library shard (public/data/sharedBuilds.json)
# Owner-approved public records only; empty is valid.
# ---------------------------------------------------------------------------
SHARED_SCHEMA_VERSION = 1
SHARED_REVIEW_POLICY = "owner-approved-shared-builds"
SHARED_STAGES = ("story", "post-story", "gotg", "guilds", "unknown")
SHARED_STAGE_LABELS = {
    "story": "Story · RD 1–64",
    "post-story": "Post-story · RD 65+",
    "gotg": "Gate of the Gods · RD 240+",
    "guilds": "Guilds · RD 415+",
    "unknown": "Stage not stated",
}
SHARED_TITLE_MIN, SHARED_TITLE_MAX = 3, 70
SHARED_CREDIT_MIN, SHARED_CREDIT_MAX = 2, 60
SHARED_SUMMARY_MIN, SHARED_SUMMARY_MAX = 20, 160
SHARED_STRATEGY_MIN, SHARED_STRATEGY_MAX = 80, 4000
SHARED_OPTIONAL_STRATEGY_MAX = 1200
SHARED_COMMENTARY_TOTAL_MAX = 12000
SHARED_COMMENTARY_LIMITS = {
    "setup": (80, 4000),
    "turnOrder": (1, 1200),
    "macros": (1, 1200),
    "statPriorities": (1, 800),
    "matchups": (1, 800),
    "weakness": (1, 600),
    "whenToUse": (1, 500),
    "gate": (1, 800),
    "mandatory": (1, 800),
    "anointNotes": (1, 800),
    "relicNotes": (1, 800),
    "changelog": (1, 400),
}
SHARED_RD_MIN, SHARED_RD_MAX = 1, 600
SHARED_TAGS_MAX = 4
SHARED_URL_MAX = 500
SHARED_BUILD_NAME_MAX = 120
SHARED_NOTES_MAX = 2000
SHARED_SLOT_NOTES_MAX = 500
SHARED_ID_MAX = 120
SHARED_MAX_REVIEWER = 60
SHARED_MAX_REVIEWER_NOTE = 1000
SHARED_MAX_PROVENANCE_NOTE = 500
SHARED_MAX_CONTENT_WARNINGS = 10
SHARED_CONTENT_WARNING_MAX = 200
SHARED_MAX_ISO_LEN = 40
SHARED_SUBMISSION_TAGS = (
    "beginner-friendly", "budget", "no-relics", "endgame", "boss-killer", "speed-farm",
    "auto-battler", "tanky", "glass-cannon", "combo", "low-apm", "high-apm", "realm-push",
    "experimental", "thematic",
)
SHARED_TAGS_SET = set(SHARED_SUBMISSION_TAGS)
SHARED_REQUIRED_FIELDS = {
    "id", "slug", "name", "buildName", "specId", "specName", "anySpec", "stage", "stageLabel",
    "rd", "experimental", "tags", "author", "credit", "description", "reviewer",
    "reviewedAt", "approvedAt", "publishedRevision", "provenanceNote", "build", "extras",
}
SHARED_OPTIONAL_FIELDS = {
    "submissionId", "whenToUse", "mandatory", "gate", "weakness", "setup", "anointNotes",
    "relicNotes", "turnOrder", "macros", "statPriorities", "matchups", "changelog",
    "contentWarnings", "reviewerNote", "sourceUrl", "plannerUrl",
}
SHARED_FIELDS = SHARED_REQUIRED_FIELDS | SHARED_OPTIONAL_FIELDS
SHARED_STRATEGY_FIELDS = (
    "whenToUse", "mandatory", "gate", "weakness", "setup", "anointNotes", "relicNotes",
    "turnOrder", "macros", "statPriorities", "matchups", "changelog",
)
SHARED_BUILD_FIELDS = {
    "id", "name", "createdAt", "updatedAt", "dataVersion", "notes", "specializationId", "party",
    "perkRanks", "anointments", "ascensionAllSpecs", "relics", "cardTargets", "guildTargets",
}
SHARED_SLOT_FIELDS = {"id", "creatureId", "fusionId", "artifact", "artifactTraitId", "nether", "gems", "notes"}
SHARED_ARTIFACT_FIELDS = {"typeId", "tier", "extraUpgrade", "statSlots", "trickSlots", "spellSlotId"}
SHARED_NETHER_FIELDS = {"enabled", "rarity", "traitIds", "spellIds", "extraGemSlots", "note"}
SHARED_GEM_FIELDS = {"spellId", "tier", "propertyIds"}
SHARED_RELIC_FIELDS = {"id", "relicId", "bearer", "rank"}
SHARED_EXTRAS_FIELDS = {
    "fusionCount", "anointmentCount", "relicCount", "netherTraitCount", "artifactTraitCount",
    "creatureCount", "missing",
}
SHARED_MISSING_VALUES = {"Artifacts", "Spell Gems", "Specialization perks", "Cards"}
SHARED_FORBIDDEN_RE = re.compile(
    r"rover-api|compendium-v2|creatures20-sheet|structured-compendium|Rover API|Structured Compendium|Compendium",
    re.I,
)
SHARED_LEGACY_RE = re.compile(r"originCommunityId|communityBuilds|build_community_library|data/community|community:")
SHARED_EMAIL_RE = re.compile(r"\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b", re.I)
SHARED_HTML_TAG_RE = re.compile(r"<\s*/?\s*[a-zA-Z!?][^>]*>")
SHARED_SCRIPT_TEXT_RE = re.compile(r"\b(?:javascript|vbscript)\s*:", re.I)
SHARED_CONTROL_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


def shared_is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def shared_parse_iso(value):
    if not isinstance(value, str) or not value.strip():
        return None
    raw = value.strip()
    if raw.endswith("Z") or raw.endswith("z"):
        raw = raw[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(raw)
    except ValueError:
        return None
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def shared_nonempty_str(v) -> bool:
    return isinstance(v, str) and bool(v.strip())


def shared_normalize_text(text: str) -> str:
    return text.replace("\r\n", "\n").replace("\r", "\n").strip()


def shared_text_problem(text: str) -> str | None:
    if SHARED_CONTROL_RE.search(text):
        return "contains unsupported control characters"
    if SHARED_HTML_TAG_RE.search(text) or SHARED_SCRIPT_TEXT_RE.search(text):
        return "contains HTML or script markup; plain text only"
    if SHARED_EMAIL_RE.search(text):
        return "contains an email address; remove personal contact details"
    return None


def shared_is_blank_ref(value) -> bool:
    return value is None or (isinstance(value, str) and not value.strip())


def shared_all_blank_refs(values) -> bool:
    if values is None:
        return True
    if not isinstance(values, list):
        return False
    return all(shared_is_blank_ref(v) for v in values)


def shared_is_pristine_empty_slot(slot) -> bool:
    """True when a slot has null creatureId and no artifact, gem, nether, notes, trait, or fusion content."""
    if not isinstance(slot, dict):
        return False
    if slot.get("creatureId") is not None:
        return False
    if not shared_is_blank_ref(slot.get("fusionId")):
        return False
    if not shared_is_blank_ref(slot.get("artifactTraitId")):
        return False
    notes = slot.get("notes", "")
    if not isinstance(notes, str) or notes.strip():
        return False
    art = slot.get("artifact")
    if art is not None:
        if not isinstance(art, dict):
            return False
        if not shared_is_blank_ref(art.get("typeId")):
            return False
        if art.get("tier", 1) != 1:
            return False
        if art.get("extraUpgrade", False) is not False:
            return False
        if not shared_all_blank_refs(art.get("statSlots")):
            return False
        if not shared_all_blank_refs(art.get("trickSlots")):
            return False
        if not shared_is_blank_ref(art.get("spellSlotId")):
            return False
    nether = slot.get("nether")
    if nether is not None:
        if not isinstance(nether, dict):
            return False
        if nether.get("enabled", False) is not False:
            return False
        if nether.get("rarity", 0) != 0:
            return False
        if not shared_all_blank_refs(nether.get("traitIds")):
            return False
        if not shared_all_blank_refs(nether.get("spellIds")):
            return False
        if nether.get("extraGemSlots", 0) != 0:
            return False
        note = nether.get("note", "")
        if not isinstance(note, str) or note.strip():
            return False
    gems = slot.get("gems")
    if gems is not None:
        if not isinstance(gems, list):
            return False
        for gem in gems:
            if not isinstance(gem, dict):
                return False
            if not shared_is_blank_ref(gem.get("spellId")):
                return False
            if gem.get("tier", 1) != 1:
                return False
            if not shared_all_blank_refs(gem.get("propertyIds")):
                return False
    return True


def check_shared_public_text(owner: str, label: str, value, *, min_len: int = 0, max_len: int,
                             single_line: bool = False, required: bool = True) -> str:
    if not isinstance(value, str):
        err(f"sharedBuilds:{owner}: {label} must be a string")
        return ""
    text = shared_normalize_text(value)
    if not text:
        if required:
            err(f"sharedBuilds:{owner}: {label} is required")
        return ""
    if single_line and "\n" in text:
        err(f"sharedBuilds:{owner}: {label} must be a single line")
    n = len(text)
    if n < min_len:
        err(f"sharedBuilds:{owner}: {label} must be at least {min_len} characters (currently {n})")
    elif n > max_len:
        err(f"sharedBuilds:{owner}: {label} must be at most {max_len} characters (currently {n})")
    problem = shared_text_problem(text)
    if problem:
        err(f"sharedBuilds:{owner}: {label} {problem}")
    return text


def shared_prop_slots_for_tier(tier: int) -> int:
    if tier >= 15:
        return 3
    if tier >= 10:
        return 2
    if tier >= 5:
        return 1
    return 0


def check_shared_url(owner: str, field: str, url, *, planner: bool):
    if url is None:
        return
    if not isinstance(url, str) or not url.strip():
        err(f"sharedBuilds:{owner}: {field} must be a non-empty https URL or null")
        return
    url = url.strip()
    if len(url) > SHARED_URL_MAX:
        err(f"sharedBuilds:{owner}: {field} must be at most {SHARED_URL_MAX} characters")
        return
    problem = shared_text_problem(url)
    if problem:
        err(f"sharedBuilds:{owner}: {field} {problem}")
        return
    parsed = urlparse(url)
    if parsed.scheme != "https":
        err(f"sharedBuilds:{owner}: {field} must use https")
    if parsed.username or parsed.password:
        err(f"sharedBuilds:{owner}: {field} must not contain credentials")
    host = (parsed.hostname or "").lower()
    if not host:
        err(f"sharedBuilds:{owner}: {field} missing host")
        return
    if (
        host == "localhost"
        or host.endswith(".localhost")
        or host.endswith(".local")
        or host.endswith(".internal")
    ):
        err(f"sharedBuilds:{owner}: {field} must be a public host")
    try:
        ip = ipaddress.ip_address(host.strip("[]"))
        if not ip.is_global:
            err(f"sharedBuilds:{owner}: {field} must be a public host")
    except ValueError:
        if "." not in host:
            err(f"sharedBuilds:{owner}: {field} must be a public host")
    if SHARED_FORBIDDEN_RE.search(url):
        err(f"sharedBuilds:{owner}: {field} references a forbidden provider")
    if planner:
        if host != "berated-bert.github.io" or not (
            parsed.path == "/siralim-planner" or parsed.path.startswith("/siralim-planner/")
        ):
            err(f"sharedBuilds:{owner}: {field} must be a berated-bert.github.io/siralim-planner/ link")


shared_spec_by_id = {s["id"]: s for s in specs}
shared_perk_by_id = {p["id"]: p for p in perks}
shared_relic_by_id = {r["id"]: r for r in relics}
shared_card_by_id = {c["id"]: c for c in cards}
shared_guild_ids = {g["id"] for g in reference.get("guilds", [])}
shared_creature_ids = {c["id"] for c in creatures}
shared_trait_ids = {t["id"] for t in traits}
shared_spell_ids = {s["id"] for s in spells}
shared_gem_prop_ids = {g["id"] for g in gem_props}
shared_art_mod_by_id = {m["id"]: m for m in artifact_mods}
shared_artifact_type_ids = {t["id"] for t in rules["artifactTypes"]}
shared_max_tier = rules["artifactRules"]["maxTier"]
shared_slot_rules = rules["artifactSlots"]
shared_stat_tiers = [s["tier"] for s in shared_slot_rules if s.get("type") == "stat"]
shared_trick_tiers = [s["tier"] for s in shared_slot_rules if s.get("type") == "trick"]
shared_trait_tier = next((s["tier"] for s in shared_slot_rules if s.get("type") == "trait"), 15)
shared_spell_tier = next((s["tier"] for s in shared_slot_rules if s.get("type") == "spell"), 50)
shared_nether_tier = next((s["tier"] for s in shared_slot_rules if s.get("type") == "nether"), 50)
shared_nether_needs_extra = next(
    (bool(s.get("requiresExtraUpgrade")) for s in shared_slot_rules if s.get("type") == "nether"), True
)
shared_default_gem_slots = rules["spellGemRules"]["defaultSlots"]
shared_max_gem_tier = rules["spellGemRules"]["maxTier"]
shared_max_nether_traits = rules["netherStoneRules"]["maxTraits"]
shared_max_nether_spells = rules["netherStoneRules"]["maxSpells"]
shared_max_nether_extra_gems = rules["netherStoneRules"].get("estimatedMaxSpellSlots", 8)
shared_anoint_base_cap = rules["anointmentRules"]["baseCap"]
shared_royal_rules = rules["anointmentRules"].get("royal", {})
shared_highborn = next(
    (p for p in perks if p.get("specName") == "Royal" and p.get("name") == "Highborn"), None
)
shared_master_of_all = next(
    (p for p in perks if p.get("specName") == "Royal" and p.get("name") == "Master of All"), None
)


def shared_anointment_cap(spec_id, perk_ranks: dict, ascension_all: bool) -> int:
    cap = shared_anoint_base_cap
    spec = shared_spec_by_id.get(spec_id) if spec_id else None
    if spec and spec.get("name") == "Royal":
        if shared_highborn and perk_ranks.get(shared_highborn["id"], 0) > 0:
            cap += shared_royal_rules.get(
                "highbornAscensionExtra" if ascension_all else "highbornExtra", 0
            )
        if shared_master_of_all and perk_ranks.get(shared_master_of_all["id"], 0) > 0:
            cap += shared_royal_rules.get("masterOfAllExtra", 0)
    return cap


def validate_shared_build(owner: str, slug: str, build, record_extras):
    """Validate a canonical approved Build and return its recomputed extras (or None)."""
    if not isinstance(build, dict):
        err(f"sharedBuilds:{owner}: build must be an object")
        return None
    extra_keys = set(build.keys()) - SHARED_BUILD_FIELDS
    if extra_keys:
        err(f"sharedBuilds:{owner}: build unexpected keys {sorted(extra_keys)}")
    missing_keys = SHARED_BUILD_FIELDS - set(build.keys())
    if missing_keys:
        err(f"sharedBuilds:{owner}: build missing keys {sorted(missing_keys)}")
        return None
    if build.get("id") != f"shared-{slug}":
        err(f"sharedBuilds:{owner}: build.id must be shared-{slug}")
    if not shared_nonempty_str(build.get("name")):
        err(f"sharedBuilds:{owner}: build.name empty")
    for field in ("createdAt", "updatedAt"):
        raw_date = build.get(field)
        if (
            not isinstance(raw_date, str)
            or len(raw_date.strip()) > SHARED_MAX_ISO_LEN
            or shared_parse_iso(raw_date) is None
        ):
            err(f"sharedBuilds:{owner}: build.{field} must be ISO (at most {SHARED_MAX_ISO_LEN} characters)")
    if build.get("dataVersion") != meta.get("snapshot"):
        err(f"sharedBuilds:{owner}: build.dataVersion {build.get('dataVersion')!r} != snapshot {meta.get('snapshot')!r}")
    check_shared_public_text(f"{owner} build", "notes", build.get("notes"), min_len=1,
                             max_len=SHARED_NOTES_MAX, required=True)
    spec_id = build.get("specializationId")
    if spec_id is not None and spec_id not in shared_spec_by_id:
        err(f"sharedBuilds:{owner}: build.specializationId unresolved {spec_id!r}")

    party = build.get("party")
    if not isinstance(party, list) or len(party) != 6:
        err(f"sharedBuilds:{owner}: build.party must have exactly 6 slots")
        party = []
    for i, slot in enumerate(party):
        slot_owner = f"{owner}: party[{i + 1}]"
        if not isinstance(slot, dict):
            err(f"sharedBuilds:{slot_owner}: slot must be an object")
            continue
        extra = set(slot.keys()) - SHARED_SLOT_FIELDS
        if extra:
            err(f"sharedBuilds:{slot_owner}: unexpected keys {sorted(extra)}")
        missing = SHARED_SLOT_FIELDS - set(slot.keys())
        if missing:
            err(f"sharedBuilds:{slot_owner}: missing keys {sorted(missing)}")
            continue
        if slot.get("id") != f"ssl-{slug}-{i + 1}":
            err(f"sharedBuilds:{slot_owner}: id must be ssl-{slug}-{i + 1}")
        cid = slot.get("creatureId")
        empty_pristine = False
        if cid is None:
            if shared_is_pristine_empty_slot(slot):
                empty_pristine = True
            else:
                err(
                    f"sharedBuilds:{slot_owner}: empty party slot (creatureId null) must be pristine; "
                    "remove artifact, gems, nether, notes, fusion, or artifactTrait content"
                )
        elif cid not in shared_creature_ids:
            err(f"sharedBuilds:{slot_owner}: unresolved creatureId {cid!r}")
        fusion = slot.get("fusionId")
        if fusion is not None and fusion not in shared_creature_ids:
            err(f"sharedBuilds:{slot_owner}: unresolved fusionId {fusion!r}")
        trait_id = slot.get("artifactTraitId")
        if trait_id is not None and trait_id not in shared_trait_ids:
            err(f"sharedBuilds:{slot_owner}: unresolved artifactTraitId {trait_id!r}")

        artifact = slot.get("artifact")
        tier = 1
        extra_upgrade = False
        trick_slots = []
        if not isinstance(artifact, dict):
            err(f"sharedBuilds:{slot_owner}: artifact must be an object")
        else:
            extra = set(artifact.keys()) - SHARED_ARTIFACT_FIELDS
            if extra:
                err(f"sharedBuilds:{slot_owner}: artifact unexpected keys {sorted(extra)}")
            missing = SHARED_ARTIFACT_FIELDS - set(artifact.keys())
            if missing:
                err(f"sharedBuilds:{slot_owner}: artifact missing keys {sorted(missing)}")
            type_id = artifact.get("typeId")
            if type_id is not None and type_id not in shared_artifact_type_ids:
                err(f"sharedBuilds:{slot_owner}: artifact.typeId unresolved {type_id!r}")
            tier = artifact.get("tier")
            if not shared_is_int(tier) or not (1 <= tier <= shared_max_tier):
                err(f"sharedBuilds:{slot_owner}: artifact.tier must be 1..{shared_max_tier}")
                tier = 1
            extra_upgrade = artifact.get("extraUpgrade")
            if not isinstance(extra_upgrade, bool):
                err(f"sharedBuilds:{slot_owner}: artifact.extraUpgrade must be bool")
                extra_upgrade = False
            if extra_upgrade and tier < shared_max_tier:
                err(f"sharedBuilds:{slot_owner}: artifact.extraUpgrade requires tier {shared_max_tier}")
            stat_slots = artifact.get("statSlots")
            if not isinstance(stat_slots, list) or len(stat_slots) != len(shared_stat_tiers):
                err(f"sharedBuilds:{slot_owner}: artifact.statSlots must have {len(shared_stat_tiers)} entries")
                stat_slots = []
            for si, mod_id in enumerate(stat_slots):
                if mod_id is None:
                    continue
                if mod_id not in shared_art_mod_by_id:
                    err(f"sharedBuilds:{slot_owner}: statSlots[{si + 1}] unresolved {mod_id!r}")
                    continue
                if shared_art_mod_by_id[mod_id].get("category") != "stat":
                    err(f"sharedBuilds:{slot_owner}: statSlots[{si + 1}] is not a stat material")
                if si < len(shared_stat_tiers) and tier < shared_stat_tiers[si]:
                    err(f"sharedBuilds:{slot_owner}: statSlots[{si + 1}] locked until tier {shared_stat_tiers[si]}")
            trick_slots = artifact.get("trickSlots")
            if not isinstance(trick_slots, list) or len(trick_slots) != len(shared_trick_tiers):
                err(f"sharedBuilds:{slot_owner}: artifact.trickSlots must have {len(shared_trick_tiers)} entries")
                trick_slots = []
            for ti, mod_id in enumerate(trick_slots):
                if mod_id is None:
                    continue
                if mod_id not in shared_art_mod_by_id:
                    err(f"sharedBuilds:{slot_owner}: trickSlots[{ti + 1}] unresolved {mod_id!r}")
                    continue
                if shared_art_mod_by_id[mod_id].get("category") != "trick":
                    err(f"sharedBuilds:{slot_owner}: trickSlots[{ti + 1}] is not a trick material")
                if ti < len(shared_trick_tiers) and tier < shared_trick_tiers[ti]:
                    err(f"sharedBuilds:{slot_owner}: trickSlots[{ti + 1}] locked until tier {shared_trick_tiers[ti]}")
            spell_slot_id = artifact.get("spellSlotId")
            if spell_slot_id is not None:
                if spell_slot_id not in shared_spell_ids:
                    err(f"sharedBuilds:{slot_owner}: artifact.spellSlotId unresolved {spell_slot_id!r}")
                if isinstance(tier, int) and tier < shared_spell_tier:
                    err(f"sharedBuilds:{slot_owner}: artifact.spellSlotId locked until tier {shared_spell_tier}")
        if trait_id and isinstance(tier, int) and tier < shared_trait_tier:
            err(f"sharedBuilds:{slot_owner}: artifactTraitId locked until tier {shared_trait_tier}")

        nether = slot.get("nether")
        nether_enabled = False
        nether_extra_slots = 0
        if not isinstance(nether, dict):
            err(f"sharedBuilds:{slot_owner}: nether must be an object")
        else:
            extra = set(nether.keys()) - SHARED_NETHER_FIELDS
            if extra:
                err(f"sharedBuilds:{slot_owner}: nether unexpected keys {sorted(extra)}")
            missing = SHARED_NETHER_FIELDS - set(nether.keys())
            if missing:
                err(f"sharedBuilds:{slot_owner}: nether missing keys {sorted(missing)}")
            nether_enabled = nether.get("enabled")
            if not isinstance(nether_enabled, bool):
                err(f"sharedBuilds:{slot_owner}: nether.enabled must be bool")
                nether_enabled = False
            rarity = nether.get("rarity")
            if not shared_is_int(rarity) or rarity < 0:
                err(f"sharedBuilds:{slot_owner}: nether.rarity must be >= 0")
            nether_trait_ids = nether.get("traitIds")
            if not isinstance(nether_trait_ids, list) or len(nether_trait_ids) != shared_max_nether_traits:
                err(f"sharedBuilds:{slot_owner}: nether.traitIds must have {shared_max_nether_traits} entries")
                nether_trait_ids = []
            for ni, nid in enumerate(nether_trait_ids):
                if nid is not None and nid not in shared_trait_ids:
                    err(f"sharedBuilds:{slot_owner}: nether.traitIds[{ni + 1}] unresolved {nid!r}")
            nether_spell_ids = nether.get("spellIds")
            if not isinstance(nether_spell_ids, list) or len(nether_spell_ids) != shared_max_nether_spells:
                err(f"sharedBuilds:{slot_owner}: nether.spellIds must have {shared_max_nether_spells} entries")
                nether_spell_ids = []
            for ni, nid in enumerate(nether_spell_ids):
                if nid is not None and nid not in shared_spell_ids:
                    err(f"sharedBuilds:{slot_owner}: nether.spellIds[{ni + 1}] unresolved {nid!r}")
            nether_extra_slots = nether.get("extraGemSlots")
            if not shared_is_int(nether_extra_slots) or not (0 <= nether_extra_slots <= shared_max_nether_extra_gems):
                err(f"sharedBuilds:{slot_owner}: nether.extraGemSlots must be 0..{shared_max_nether_extra_gems}")
                nether_extra_slots = 0
            check_shared_public_text(slot_owner, "nether.note", nether.get("note"), min_len=0,
                                     max_len=SHARED_SLOT_NOTES_MAX, required=False)
            nether_has_content = (
                any(x for x in nether_trait_ids) or any(x for x in nether_spell_ids) or nether_extra_slots > 0
            )
            if (nether_enabled or nether_has_content) and not (
                tier == shared_nether_tier and (extra_upgrade or not shared_nether_needs_extra)
            ):
                err(f"sharedBuilds:{slot_owner}: Nether Stone requires artifact tier {shared_nether_tier} plus extra upgrade")

        gems = slot.get("gems")
        allowed_gems = shared_default_gem_slots
        if isinstance(trick_slots, list):
            for mod_id in trick_slots:
                if mod_id and shared_art_mod_by_id.get(mod_id, {}).get("key") == "SPELLGEMSLOTS":
                    allowed_gems += 1
        if nether_enabled:
            allowed_gems += nether_extra_slots
        if not isinstance(gems, list):
            err(f"sharedBuilds:{slot_owner}: gems must be a list")
        else:
            if len(gems) > allowed_gems:
                err(f"sharedBuilds:{slot_owner}: {len(gems)} gems exceeds {allowed_gems} slots")
            if len(gems) < shared_default_gem_slots and not empty_pristine:
                err(f"sharedBuilds:{slot_owner}: gems must include at least {shared_default_gem_slots} slots")
            for gi, gem in enumerate(gems):
                gem_owner = f"{slot_owner}: gems[{gi + 1}]"
                if not isinstance(gem, dict):
                    err(f"sharedBuilds:{gem_owner}: gem must be an object")
                    continue
                extra = set(gem.keys()) - SHARED_GEM_FIELDS
                if extra:
                    err(f"sharedBuilds:{gem_owner}: unexpected keys {sorted(extra)}")
                missing = SHARED_GEM_FIELDS - set(gem.keys())
                if missing:
                    err(f"sharedBuilds:{gem_owner}: missing keys {sorted(missing)}")
                    continue
                spell_id = gem.get("spellId")
                if spell_id is not None and spell_id not in shared_spell_ids:
                    err(f"sharedBuilds:{gem_owner}: unresolved spellId {spell_id!r}")
                gem_tier = gem.get("tier")
                if not shared_is_int(gem_tier) or not (1 <= gem_tier <= shared_max_gem_tier):
                    err(f"sharedBuilds:{gem_owner}: tier must be 1..{shared_max_gem_tier}")
                    gem_tier = 1
                props = gem.get("propertyIds")
                if not isinstance(props, list) or len(props) != 3:
                    err(f"sharedBuilds:{gem_owner}: propertyIds must have 3 entries")
                    props = []
                seen_props = set()
                filled = 0
                for pi, prop_id in enumerate(props):
                    if prop_id is None:
                        continue
                    if prop_id not in shared_gem_prop_ids:
                        err(f"sharedBuilds:{gem_owner}: propertyIds[{pi + 1}] unresolved {prop_id!r}")
                        continue
                    if prop_id in seen_props:
                        err(f"sharedBuilds:{gem_owner}: duplicate property {prop_id}")
                    seen_props.add(prop_id)
                    filled += 1
                if filled > shared_prop_slots_for_tier(gem_tier):
                    err(f"sharedBuilds:{gem_owner}: tier {gem_tier} allows {shared_prop_slots_for_tier(gem_tier)} properties")
        check_shared_public_text(slot_owner, "notes", slot.get("notes"), min_len=0,
                                 max_len=SHARED_SLOT_NOTES_MAX, required=False)

    resolving_creatures = sum(
        1 for s in party
        if isinstance(s, dict) and isinstance(s.get("creatureId"), str) and s.get("creatureId") in shared_creature_ids
    )
    if party and not (1 <= resolving_creatures <= 6):
        err(f"sharedBuilds:{owner}: build.party must include 1..6 resolving creatures (got {resolving_creatures})")

    perk_ranks = build.get("perkRanks")
    if not isinstance(perk_ranks, dict):
        err(f"sharedBuilds:{owner}: build.perkRanks must be an object")
        perk_ranks = {}
    else:
        for pid, rank in perk_ranks.items():
            if pid not in shared_perk_by_id:
                err(f"sharedBuilds:{owner}: perkRanks unresolved perk {pid!r}")
                continue
            if not shared_is_int(rank) or not (0 <= rank <= shared_perk_by_id[pid]["ranks"]):
                err(f"sharedBuilds:{owner}: perkRanks[{pid}] out of range 0..{shared_perk_by_id[pid]['ranks']}")

    anointments = build.get("anointments")
    if not isinstance(anointments, list) or any(not isinstance(x, str) for x in anointments):
        err(f"sharedBuilds:{owner}: build.anointments must be a list of perk ids")
        anointments = []
    else:
        seen_anoints = set()
        for pid in anointments:
            if pid not in shared_perk_by_id:
                err(f"sharedBuilds:{owner}: anointments unknown perk {pid!r}")
                continue
            if pid in seen_anoints:
                err(f"sharedBuilds:{owner}: anointments duplicate {pid}")
            seen_anoints.add(pid)
            if not shared_perk_by_id[pid].get("anointmentEligible"):
                err(f"sharedBuilds:{owner}: anointments ineligible perk {pid!r}")
    ascension_all = build.get("ascensionAllSpecs")
    if not isinstance(ascension_all, bool):
        err(f"sharedBuilds:{owner}: ascensionAllSpecs must be bool")
        ascension_all = False
    cap = shared_anointment_cap(spec_id, perk_ranks if isinstance(perk_ranks, dict) else {}, ascension_all)
    if isinstance(anointments, list) and len(anointments) > cap:
        err(f"sharedBuilds:{owner}: {len(anointments)} anointments exceed cap {cap}")

    relics = build.get("relics")
    seen_relic_ids = set()
    seen_bearers = set()
    relics_ok = True
    if not isinstance(relics, list):
        err(f"sharedBuilds:{owner}: build.relics must be a list")
        relics = []
        relics_ok = False
    else:
        for i, relic in enumerate(relics):
            rel_owner = f"{owner}: relics[{i + 1}]"
            if not isinstance(relic, dict):
                err(f"sharedBuilds:{rel_owner}: relic must be an object")
                relics_ok = False
                continue
            extra = set(relic.keys()) - SHARED_RELIC_FIELDS
            if extra:
                err(f"sharedBuilds:{rel_owner}: unexpected keys {sorted(extra)}")
                relics_ok = False
            missing = SHARED_RELIC_FIELDS - set(relic.keys())
            if missing:
                err(f"sharedBuilds:{rel_owner}: missing keys {sorted(missing)}")
                relics_ok = False
                continue
            if relic.get("id") != f"srl-{slug}-{i + 1}":
                err(f"sharedBuilds:{rel_owner}: id must be srl-{slug}-{i + 1}")
            rid = relic.get("relicId")
            if rid is not None:
                if rid not in shared_relic_by_id:
                    err(f"sharedBuilds:{rel_owner}: unresolved relicId {rid!r}")
                if rid in seen_relic_ids:
                    err(f"sharedBuilds:{rel_owner}: duplicate relicId {rid!r}")
                seen_relic_ids.add(rid)
            bearer = relic.get("bearer")
            if bearer is not None:
                if not shared_is_int(bearer) or not (0 <= bearer <= 5):
                    err(f"sharedBuilds:{rel_owner}: bearer must be null or 0..5")
                else:
                    if bearer in seen_bearers:
                        err(f"sharedBuilds:{rel_owner}: duplicate bearer slot {bearer}")
                    seen_bearers.add(bearer)
                    target_slot = party[bearer] if bearer < len(party) else None
                    if isinstance(target_slot, dict) and target_slot.get("creatureId") is None:
                        err(f"sharedBuilds:{rel_owner}: relic bearer slot {bearer + 1} has no creature")
            rank = relic.get("rank")
            if not shared_is_int(rank) or not (1 <= rank <= 100):
                err(f"sharedBuilds:{rel_owner}: rank must be 1..100")

    card_targets = build.get("cardTargets")
    if not isinstance(card_targets, dict):
        err(f"sharedBuilds:{owner}: build.cardTargets must be an object")
        card_targets = {}
    else:
        for cid, target in card_targets.items():
            if cid not in shared_card_by_id:
                err(f"sharedBuilds:{owner}: cardTargets unresolved card set {cid!r}")
                continue
            max_tier = len(shared_card_by_id[cid].get("tiers", [])) or 3
            if not shared_is_int(target) or not (0 <= target <= max_tier):
                err(f"sharedBuilds:{owner}: cardTargets[{cid}] out of range 0..{max_tier}")

    guild_targets = build.get("guildTargets")
    if not isinstance(guild_targets, dict):
        err(f"sharedBuilds:{owner}: build.guildTargets must be an object")
        guild_targets = {}
    else:
        for gid, rank in guild_targets.items():
            if gid not in shared_guild_ids:
                err(f"sharedBuilds:{owner}: guildTargets unresolved guild {gid!r}")
            if not shared_is_int(rank) or not (0 <= rank <= 50):
                err(f"sharedBuilds:{owner}: guildTargets[{gid}] out of range 0..50")

    if not isinstance(record_extras, dict):
        err(f"sharedBuilds:{owner}: extras must be an object")
        return None
    extra = set(record_extras.keys()) - SHARED_EXTRAS_FIELDS
    if extra:
        err(f"sharedBuilds:{owner}: extras unexpected keys {sorted(extra)}")
    missing = SHARED_EXTRAS_FIELDS - set(record_extras.keys())
    if missing:
        err(f"sharedBuilds:{owner}: extras missing keys {sorted(missing)}")
        return None
    for field in SHARED_EXTRAS_FIELDS - {"missing"}:
        if not shared_is_int(record_extras.get(field)) or record_extras.get(field) < 0:
            err(f"sharedBuilds:{owner}: extras.{field} must be a non-negative integer")
    missing_list = record_extras.get("missing")
    if not isinstance(missing_list, list) or any(not isinstance(x, str) or x not in SHARED_MISSING_VALUES for x in missing_list):
        err(f"sharedBuilds:{owner}: extras.missing must be a list of known missing-piece labels")
        missing_list = []

    if party and len(party) == 6 and all(isinstance(s, dict) and isinstance(s.get("artifact"), dict) and isinstance(s.get("nether"), dict) and isinstance(s.get("gems"), list) for s in party):
        fusion_count = sum(1 for s in party if s.get("fusionId"))
        nether_trait_count = sum(
            1 for s in party for t in (s.get("nether", {}).get("traitIds") or []) if t
        )
        artifact_trait_count = sum(1 for s in party if s.get("artifactTraitId"))
        creature_count = sum(1 for s in party if s.get("creatureId"))
        relic_count = sum(1 for r in relics if isinstance(r, dict) and r.get("relicId"))
        has_artifact = any(
            s["artifact"].get("typeId")
            or (isinstance(s["artifact"].get("tier"), int) and s["artifact"].get("tier", 1) > 1)
            or s["artifact"].get("extraUpgrade")
            or s["artifact"].get("spellSlotId")
            or any(s["artifact"].get("statSlots") or [])
            or any(s["artifact"].get("trickSlots") or [])
            or s.get("artifactTraitId")
            for s in party
        )
        has_gems = any(g.get("spellId") for s in party for g in s["gems"] if isinstance(g, dict))
        expected_missing = []
        if not has_artifact:
            expected_missing.append("Artifacts")
        if not has_gems:
            expected_missing.append("Spell Gems")
        if not perk_ranks:
            expected_missing.append("Specialization perks")
        if not any(card_targets.values()):
            expected_missing.append("Cards")
        expected = {
            "fusionCount": fusion_count,
            "anointmentCount": len(anointments) if isinstance(anointments, list) else 0,
            "relicCount": relic_count,
            "netherTraitCount": nether_trait_count,
            "artifactTraitCount": artifact_trait_count,
            "creatureCount": creature_count,
            "missing": expected_missing,
        }
        if record_extras != expected:
            err(f"sharedBuilds:{owner}: extras {record_extras!r} mismatch recomputed {expected!r}")
        return expected
    return None


# Shared shard shape + meta ledger checks
sb_meta_ok = True
sb_builds = []
if not isinstance(shared_shard, dict):
    err("sharedBuilds: top-level must be an object")
    sb_meta_ok = False
else:
    extra = set(shared_shard.keys()) - {"meta", "builds"}
    if extra:
        err(f"sharedBuilds: unexpected top-level keys {sorted(extra)}")
    sb_meta = shared_shard.get("meta")
    if not isinstance(sb_meta, dict):
        err("sharedBuilds: missing meta object")
        sb_meta = {}
        sb_meta_ok = False
    else:
        extra = set(sb_meta.keys()) - {"schemaVersion", "generatedAt", "count", "reviewPolicy", "note"}
        if extra:
            err(f"sharedBuilds: unexpected meta keys {sorted(extra)}")
            sb_meta_ok = False
        missing = {"schemaVersion", "generatedAt", "count", "reviewPolicy", "note"} - set(sb_meta.keys())
        if missing:
            err(f"sharedBuilds: meta missing keys {sorted(missing)}")
            sb_meta_ok = False
        if sb_meta.get("schemaVersion") != SHARED_SCHEMA_VERSION:
            err(f"sharedBuilds: schemaVersion {sb_meta.get('schemaVersion')!r} != {SHARED_SCHEMA_VERSION}")
            sb_meta_ok = False
        if sb_meta.get("reviewPolicy") != SHARED_REVIEW_POLICY:
            err(f"sharedBuilds: reviewPolicy {sb_meta.get('reviewPolicy')!r} != {SHARED_REVIEW_POLICY!r}")
            sb_meta_ok = False
        if not shared_nonempty_str(sb_meta.get("note")):
            err("sharedBuilds: meta.note must be a non-empty string")
            sb_meta_ok = False
        if shared_parse_iso(sb_meta.get("generatedAt")) is None:
            err("sharedBuilds: meta.generatedAt must be an ISO date/datetime")
            sb_meta_ok = False
        if not shared_is_int(sb_meta.get("count")):
            err("sharedBuilds: meta.count must be an integer")
            sb_meta_ok = False
    builds_raw = shared_shard.get("builds")
    if not isinstance(builds_raw, list):
        err("sharedBuilds: builds must be a list")
        sb_meta_ok = False
    else:
        sb_builds = builds_raw
    if isinstance(sb_meta, dict) and sb_meta.get("count") != len(sb_builds):
        err(f"sharedBuilds: meta.count {sb_meta.get('count')!r} != actual {len(sb_builds)}")

if meta.get("counts", {}).get("sharedBuilds") != len(sb_builds):
    err(f"meta.counts.sharedBuilds {meta.get('counts', {}).get('sharedBuilds')!r} != {len(sb_builds)}")
if "communityBuilds" in meta.get("counts", {}):
    err("meta.counts: legacy communityBuilds key must be removed")
if "communityBuilds" in (meta.get("snapshotNotes") or {}):
    err("meta.snapshotNotes: legacy communityBuilds note must be removed")
if not shared_nonempty_str((meta.get("snapshotNotes") or {}).get("sharedBuilds")):
    err("meta.snapshotNotes missing sharedBuilds note")
for gap in meta.get("gaps", []):
    gap_l = str(gap).lower()
    if gap_l.startswith("shared builds: "):
        err("meta.gaps must not contain a Shared builds gap entry")
    if "community build library" in gap_l or "planner share links used for the community" in gap_l:
        err("meta.gaps still contains a removed community build library gap")
if (DATA / "communityBuilds.json").exists():
    err("legacy public/data/communityBuilds.json must be removed")
if (ROOT / "data" / "community").exists():
    err("legacy data/community directory must be removed")

sb_ids = [b.get("id") for b in sb_builds if isinstance(b, dict)]
if len(set(sb_ids)) != len(sb_ids):
    err("sharedBuilds: duplicate ids")
sb_slugs = [b.get("slug") for b in sb_builds if isinstance(b, dict)]
if len(set(sb_slugs)) != len(sb_slugs):
    err("sharedBuilds: duplicate slugs")

for b in sb_builds:
    if not isinstance(b, dict):
        err("sharedBuilds: entry is not an object")
        continue
    owner = str(b.get("id", "?"))
    extra = set(b.keys()) - SHARED_FIELDS
    if extra:
        err(f"sharedBuilds:{owner}: unexpected/private fields {sorted(extra)}")
    missing = SHARED_REQUIRED_FIELDS - set(b.keys())
    if missing:
        err(f"sharedBuilds:{owner}: missing required fields {sorted(missing)}")
        continue
    slug = b.get("slug")
    if not isinstance(slug, str) or not re.match(r"^[a-z0-9]+(?:-[a-z0-9]+)*$", slug) or len(slug) > 80:
        err(f"sharedBuilds:{owner}: slug must be lowercase kebab-case (at most 80 characters)")
        slug = ""
    if b.get("id") != f"shared:{slug}":
        err(f"sharedBuilds:{owner}: id must be shared:{slug}")
    check_shared_public_text(owner, "name", b.get("name"), min_len=SHARED_TITLE_MIN,
                             max_len=SHARED_TITLE_MAX, single_line=True, required=True)
    check_shared_public_text(owner, "buildName", b.get("buildName"), min_len=1,
                             max_len=SHARED_BUILD_NAME_MAX, single_line=True, required=True)
    spec_id = b.get("specId")
    spec_name = b.get("specName")
    if spec_id is not None:
        if spec_id not in shared_spec_by_id:
            err(f"sharedBuilds:{owner}: specId unresolved {spec_id!r}")
        else:
            if spec_name != shared_spec_by_id[spec_id]["name"]:
                err(f"sharedBuilds:{owner}: specName {spec_name!r} != {shared_spec_by_id[spec_id]['name']!r}")
    elif spec_name is not None:
        err(f"sharedBuilds:{owner}: specName must be null when specId is null")
    any_spec = b.get("anySpec")
    if not isinstance(any_spec, bool) or any_spec != (spec_id is None):
        err(f"sharedBuilds:{owner}: anySpec must be boolean and match specId")
    expected_build_name = f"{spec_name if spec_id else 'Any spec'} — {b.get('name')}"
    if b.get("buildName") != expected_build_name:
        err(f"sharedBuilds:{owner}: buildName must be {expected_build_name!r}")
    stage = b.get("stage")
    if stage not in SHARED_STAGES:
        err(f"sharedBuilds:{owner}: invalid stage {stage!r}")
    elif b.get("stageLabel") != SHARED_STAGE_LABELS[stage]:
        err(f"sharedBuilds:{owner}: stageLabel {b.get('stageLabel')!r} != {SHARED_STAGE_LABELS[stage]!r}")
    rd = b.get("rd")
    if rd is not None and (not shared_is_int(rd) or not (SHARED_RD_MIN <= rd <= SHARED_RD_MAX)):
        err(f"sharedBuilds:{owner}: rd must be null or an integer {SHARED_RD_MIN}..{SHARED_RD_MAX}")
    if not isinstance(b.get("experimental"), bool):
        err(f"sharedBuilds:{owner}: experimental must be bool")
    tags = b.get("tags")
    if not isinstance(tags, list):
        err(f"sharedBuilds:{owner}: tags must be a list of tag strings")
    else:
        if len(tags) > SHARED_TAGS_MAX:
            err(f"sharedBuilds:{owner}: tags must have at most {SHARED_TAGS_MAX} tags (got {len(tags)})")
        if any(not isinstance(t, str) for t in tags):
            err(f"sharedBuilds:{owner}: tags must contain non-empty strings")
        else:
            if len(set(tags)) != len(tags):
                err(f"sharedBuilds:{owner}: tags must not repeat a tag")
            for t in tags:
                if not t.strip():
                    err(f"sharedBuilds:{owner}: tags must contain non-empty strings")
                elif t not in SHARED_TAGS_SET:
                    err(f"sharedBuilds:{owner}: tags contains unknown tag {t!r}")
    check_shared_public_text(owner, "credit", b.get("credit"), min_len=SHARED_CREDIT_MIN,
                             max_len=SHARED_CREDIT_MAX, single_line=True, required=True)
    check_shared_public_text(owner, "author", b.get("author"), min_len=SHARED_CREDIT_MIN,
                             max_len=SHARED_CREDIT_MAX, single_line=True, required=True)
    if b.get("author") != b.get("credit"):
        err(f"sharedBuilds:{owner}: author and credit must be the public credit name")
    check_shared_public_text(owner, "description", b.get("description"), min_len=SHARED_SUMMARY_MIN,
                             max_len=SHARED_SUMMARY_MAX, required=True)
    commentary_total = 0
    for field in SHARED_STRATEGY_FIELDS:
        if field in b:
            min_len, max_len = SHARED_COMMENTARY_LIMITS[field]
            check_shared_public_text(owner, field, b.get(field), min_len=min_len,
                                     max_len=max_len, required=True)
            if isinstance(b.get(field), str):
                commentary_total += len(shared_normalize_text(b[field]))
    if "contentWarnings" in b:
        cw = b.get("contentWarnings")
        if not isinstance(cw, list) or not cw or len(cw) > SHARED_MAX_CONTENT_WARNINGS:
            err(f"sharedBuilds:{owner}: contentWarnings must be a non-empty list of at most {SHARED_MAX_CONTENT_WARNINGS} strings")
        else:
            for i, item in enumerate(cw):
                check_shared_public_text(owner, f"contentWarnings[{i + 1}]", item, min_len=1,
                                         max_len=SHARED_CONTENT_WARNING_MAX, required=True)
                if isinstance(item, str):
                    commentary_total += len(shared_normalize_text(item))
    if commentary_total > SHARED_COMMENTARY_TOTAL_MAX:
        err(
            f"sharedBuilds:{owner}: commentary is too long (currently {commentary_total} characters; "
            f"combined limit {SHARED_COMMENTARY_TOTAL_MAX} across setup and optional guide fields)"
        )
    check_shared_public_text(owner, "reviewer", b.get("reviewer"), min_len=1,
                             max_len=SHARED_MAX_REVIEWER, required=True)
    if "reviewerNote" in b:
        check_shared_public_text(owner, "reviewerNote", b.get("reviewerNote"), min_len=1,
                                 max_len=SHARED_MAX_REVIEWER_NOTE, required=True)
    check_shared_public_text(owner, "provenanceNote", b.get("provenanceNote"), min_len=1,
                             max_len=SHARED_MAX_PROVENANCE_NOTE, required=True)
    reviewed_raw = b.get("reviewedAt")
    approved_raw = b.get("approvedAt")
    if (
        not isinstance(reviewed_raw, str)
        or len(reviewed_raw.strip()) > SHARED_MAX_ISO_LEN
        or shared_parse_iso(reviewed_raw) is None
    ):
        err(f"sharedBuilds:{owner}: reviewedAt must be ISO (at most {SHARED_MAX_ISO_LEN} characters)")
    if (
        not isinstance(approved_raw, str)
        or len(approved_raw.strip()) > SHARED_MAX_ISO_LEN
        or shared_parse_iso(approved_raw) is None
    ):
        err(f"sharedBuilds:{owner}: approvedAt must be ISO (at most {SHARED_MAX_ISO_LEN} characters)")
    reviewed_dt = shared_parse_iso(reviewed_raw)
    approved_dt = shared_parse_iso(approved_raw)
    if reviewed_dt is not None and approved_dt is not None and approved_dt < reviewed_dt:
        err(f"sharedBuilds:{owner}: approvedAt must not be earlier than reviewedAt")
    if not shared_is_int(b.get("publishedRevision")) or b.get("publishedRevision") < 1:
        err(f"sharedBuilds:{owner}: publishedRevision must be an integer >= 1")
    if "submissionId" in b and b.get("submissionId") is not None:
        check_shared_public_text(owner, "submissionId", b.get("submissionId"), min_len=1,
                                 max_len=SHARED_ID_MAX, single_line=True, required=True)
    check_shared_url(owner, "sourceUrl", b.get("sourceUrl"), planner=False)
    check_shared_url(owner, "plannerUrl", b.get("plannerUrl"), planner=True)
    build = b.get("build")
    expected_extras = validate_shared_build(owner, slug, build, b.get("extras"))
    if isinstance(build, dict) and isinstance(expected_extras, dict):
        if build.get("specializationId") != spec_id:
            err(f"sharedBuilds:{owner}: build.specializationId != specId")
        if build.get("name") != b.get("buildName"):
            err(f"sharedBuilds:{owner}: build.name != buildName")

shared_blob = json.dumps(shared_shard, ensure_ascii=False)
match = SHARED_FORBIDDEN_RE.search(shared_blob)
if match:
    err(f"sharedBuilds: forbidden provider mention {match.group(0)!r}")
match = SHARED_LEGACY_RE.search(shared_blob)
if match:
    err(f"sharedBuilds: legacy community-library reference {match.group(0)!r}")
if "\ufffd" in shared_blob:
    err("sharedBuilds: replacement character present")

# ---------------------------------------------------------------------------
# Scenario library shard (public/data/scenarios.json)
# ---------------------------------------------------------------------------
SCENARIO_CATEGORIES = ["realm", "story", "nether", "gate", "master", "falsegod"]
SCENARIO_CONFIDENCE = {"verified", "template", "profile", "derived", "proxy"}
SCENARIO_STATS_POLICY = {"data-backed", "mixed", "proxy", "profile-only"}
SCENARIO_PROV_CONFIDENCE = {"verified", "official", "community", "profile", "template", "derived", "proxy"}
SCENARIO_PROV_EVIDENCE = {"game-files", "wiki", "derived"}
GATE_ENEMY_LEVELS = {1: 100, 2: 150, 3: 200, 4: 250, 5: 300, 6: 400, 7: 500, 8: 700, 9: 1000, 10: 1500}
GATE_LABEL = "Gate god — Avatar-backed template"
GATE_INDIRECT_DR_PCT = 65
# Hosts actually used by scenario provenance (Siralim Wiki wiki.gg + Siralim Ultimate JP Wiki walkthrough/Nether Boss).
SCENARIO_SOURCE_URL_HOSTS = {"siralimultimate.wiki.gg", "wikiwiki.jp"}
EXPECTED_DUPLICATE_MASTER_TEAMS = 33
CANONICAL_MASTER_NAMES = {
    "master:asura": ("Apok", "Jin"),
    "master:construct": ("Monos", "Construct Master, Monos"),
    "master:devil": ("Ashton", "Aston"),
    "master:diabolic-horde": ("Woovie", "Darrius"),
    "master:djinn": ("Connor", "Gowsin"),
    "master:golem": ("Orvus, Best Golemancer", "Labonte"),
    "master:leper": ("Big Ed", "Bid Ed"),
    "master:shapeshifter": ("Rensole", "Daemn"),
    "master:voidlord": ("Shuulmoth", "Harro"),
    "master:wight": ("Jawack", "Shad"),
}
NETHER_CLASS_RACE = {
    "kiichi": ("Nature", "Eft"),
    "blacksmith-ianne": ("Sorcery", "Smith"),
    "ceaseless-gladiator": ("Death", "Pit Worm"),
    "myrtle": ("Sorcery", "Cruncher"),
    "nerlyx": ("Life", "Ophan"),
    "king-andrick": ("Death", "Lich"),
    "loid": ("Chaos", "Maniac"),
    "zenpang": ("Nature", "Pilwiz"),
    "phobos": ("Sorcery", "Masochist"),
    "giran": ("Death", "Ossein"),
    "chroma": ("Life", "Paragon"),
    "flubris": ("Sorcery", "Slime"),
    "vlora": ("Death", "Banshee"),
    "sarea": ("Sorcery", "Occultist"),
    "shackler": ("Death", "Shade"),
    "furness": ("Nature", "Wolpertinger"),
    "aspect-of-meraxis": ("Nature", "Aspect"),
    "vext": ("Sorcery", "Yeti"),
    "xyrxzys": ("Sorcery", "Soulflayer"),
    "katarina": ("Life", "Siren"),
    "medierra": ("Sorcery", "Watcher"),
    "spoonor": ("Chaos", "Toxdweller"),
    "deathwalker": ("Death", "Forsaken"),
    "qila": ("Life", "Unicorn"),
    "scylla-charybdis": ("Death / Chaos", "Revenant / Apocalypse"),
    "vitja": ("Sorcery", "Carbuncle"),
    "imp-impington": ("Nature", "Imp"),
    "judgment-and-mercy": ("Life", "Angel"),
    "etta": ("Nature", "Dryad"),
    "tellur": ("Sorcery", "Dragon"),
    "noetherian": ("Life", "Demigod"),
    "ramses": ("Life", "Sphinx"),
    "kraynaks": ("Chaos", "Mimic"),
    "cyhra": ("Life", "Vulpes"),
    "inner-darkness": ("Death", "Shadow"),
}
FAMILY_EXPECTED = {
    "realm:family:luckmantria": ("Gambler's Hive", "House of Cards", "Luckmantria"),
    "realm:family:unicorn": ("Azure Dream", "Wishing Stars (Glory)", "Unicorn"),
    "realm:family:wyvern": ("Faraway Enclave", "Drake Eggs", "Wyvern"),
    "realm:family:pit-wraith": ("Where the Dead Ships Dwell", "Masks", "Pit Wraith"),
    "realm:family:arachnalisk": ("Arachnid Nest", "Spider Eggs", "Arachnalisk"),
}
STORY_MECHANICS_EXPECTED = {
    "story:kiichi": "Bleeding",
    "story:loid": "Scorned",
    "story:meraxis-trial": "indirect",
    "story:qila": "Barrier",
    "story:vitja-gemlings": "Gemling",
    "story:tartarith": "Tenebris",
    "story:caliban-final": "revive",
}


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
    extra_meta = set(smeta.keys()) - {"snapshot", "ruleset", "gameBuildId", "counts", "notes", "gateModifiers", "gateSpecialFoes"}
    if extra_meta:
        err(f"scenarios: unexpected meta keys {sorted(extra_meta)}")
    if smeta.get("gateModifiers") != {"indirectDamageReductionPct": GATE_INDIRECT_DR_PCT}:
        err(f"scenarios: meta.gateModifiers must be {{'indirectDamageReductionPct': {GATE_INDIRECT_DR_PCT}}}, got {smeta.get('gateModifiers')!r}")
    special_foes = smeta.get("gateSpecialFoes")
    if not isinstance(special_foes, list) or not any(
        isinstance(x, dict) and x.get("name") == "Caliban" and x.get("traitId") == "gotg:total-nightmare"
        and "Nether Orbs" in str(x.get("note", "")) and "not one of the 30 Realm gods" in str(x.get("note", ""))
        for x in (special_foes or [])
    ):
        err("scenarios: meta.gateSpecialFoes must record Caliban (Total Nightmare) as an extra fight outside the 30-god Ascension set")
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

    realm_meta_by_name = {r["name"]: r for r in (reference.get("realms") or [])}

    def norm_key_v(s: str) -> str:
        return re.sub(r"[^a-z0-9]+", "", (s or "").lower())

    def roaming_pool_ids(realm: str) -> list[str]:
        rm = realm_meta_by_name.get(realm) or {}
        roaming = {norm_key_v(r) for r in rm.get("roamingRaces", [])}
        out = []
        for c in creatures:
            if not c.get("hasStats") or not c.get("baseStats"):
                continue
            fam = norm_key_v(c.get("family"))
            race = norm_key_v(c.get("race"))
            if fam in ("dumpling", "exotic") or race in ("dumpling", "exotic"):
                continue
            if not roaming or (fam not in roaming and race not in roaming):
                continue
            if not has_realm_claim(c, realm):
                continue
            out.append(c["id"])
        return sorted(out)

    scenario_fields = {
        "id", "name", "category", "group", "realm", "realmDepth", "tier", "difficulty", "description",
        "confidence", "statsPolicy", "objective", "allyLevel", "enemyLevel", "waves", "tags",
        "provenance", "unmodeled", "notes",
        "mechanics", "parts", "bodyPartCount", "strategy", "sourceUrl", "encounterSource", "packPoolKind",
        "klass", "race", "members", "fixedTeamNotes", "traitName", "traitTiers", "traitMaterials", "tierMaterial",
        "avatarBacked", "avatarCreatureId", "avatarName", "avatarClass", "avatarBaseStats",
        "ultimateSpell", "ultimateSpellId", "traitId", "traitText", "gateModifiers",
        "companionPool", "companionPoolSize", "companionSample",
        "masterName", "wikiAuthor", "masteryTraitId", "masteryTraitName",
        "duplicateCreatureIds", "duplicateGroups", "duplicateCount",
        "offRaceGuests", "guestCount", "raceChangeTraitIds",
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
            if sid in STORY_MECHANICS_EXPECTED:
                mech_text = " ".join(s.get("mechanics") or []).lower()
                if STORY_MECHANICS_EXPECTED[sid].lower() not in mech_text:
                    err(f"scenario {owner}: missing documented mechanics keyword {STORY_MECHANICS_EXPECTED[sid]!r}")
                if not any(c.get("kind") == "jp-wiki-mechanics" for c in (s.get("provenance") or [])):
                    err(f"scenario {owner}: missing JP-wiki-mechanics provenance source note")
            if sid == "story:caliban-final":
                if s.get("realmDepth") != 63:
                    err(f"scenario {owner}: final Caliban realmDepth must be 63 per installed achievement, got {s.get('realmDepth')!r}")
                if "rd:63" not in (tags or []):
                    err(f"scenario {owner}: final Caliban tags must carry rd:63")
                if not any(c.get("kind") == "achievement-realm-depth" and c.get("evidence") == "game-files" for c in (s.get("provenance") or [])):
                    err(f"scenario {owner}: final Caliban must carry an installed-achievement realm depth source note")
            if "mechanics" in s and (not isinstance(s["mechanics"], list) or any(not isinstance(m, str) or not m.strip() for m in s["mechanics"])):
                err(f"scenario {owner}: mechanics must be a list of non-empty strings")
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
            nm = re.match(r"^nether:(.+):t([123])$", sid or "")
            nkey = nm.group(1) if nm else ""
            expected_cr = NETHER_CLASS_RACE.get(nkey)
            if not expected_cr:
                err(f"scenario {owner}: unknown Nether Boss key {nkey!r}")
            else:
                if s.get("klass") != expected_cr[0]:
                    err(f"scenario {owner}: klass {s.get('klass')!r} != {expected_cr[0]!r}")
                if s.get("race") != expected_cr[1]:
                    err(f"scenario {owner}: race {s.get('race')!r} != {expected_cr[1]!r}")
            if not isinstance(s.get("traitName"), str) or not s.get("traitName").strip():
                err(f"scenario {owner}: nether missing traitName")
            tt = s.get("traitTiers")
            if not isinstance(tt, list) or len(tt) != 3 or [x.get("tier") for x in tt if isinstance(x, dict)] != [1, 2, 3]:
                err(f"scenario {owner}: nether traitTiers must be 3 tier objects 1..3")
            if not isinstance(s.get("traitMaterials"), list) or len(s.get("traitMaterials")) != 3:
                err(f"scenario {owner}: nether must list 3 traitMaterials")
            tm = s.get("tierMaterial")
            if not isinstance(tm, dict) or tm.get("tier") != s.get("tier") or not tm.get("id") or not tm.get("name"):
                err(f"scenario {owner}: nether tierMaterial missing/mismatched for tier {s.get('tier')!r}")
            if not isinstance(s.get("strategy"), str) or not s.get("strategy", "").strip():
                err(f"scenario {owner}: nether missing strategy")
            mech_text = " ".join(s.get("mechanics") or [])
            if nkey == "phobos" and "all six enemies are Phobos" not in mech_text:
                err(f"scenario {owner}: Phobos fixed-team note required")
            if nkey == "flubris" and s.get("tier") == 3 and "all six enemies are Flubris" not in mech_text:
                err(f"scenario {owner}: Flubris Tier 3 fixed-team note required")
            if nkey == "vitja" and ("Gemling" not in mech_text or "immune to damage while any Gemling" not in mech_text):
                err(f"scenario {owner}: Vitja Gemling fixed-team note required")
            if nkey == "aspect-of-meraxis" and "six Aspect" not in mech_text:
                err(f"scenario {owner}: Aspect of Meraxis six-Aspects note required")
            if nkey == "scylla-charybdis" and ("two named bosses" not in mech_text or not isinstance(s.get("members"), list) or len(s.get("members")) != 2):
                err(f"scenario {owner}: Scylla & Charybdis pair metadata required")
            if nkey == "judgment-and-mercy" and ("two named bosses" not in mech_text or not isinstance(s.get("members"), list) or len(s.get("members")) != 2):
                err(f"scenario {owner}: Judgment & Mercy pair metadata required")
            if nkey == "kraynaks" and s.get("tier") == 3 and "all six enemies are Kraynaks" not in mech_text:
                err(f"scenario {owner}: Kraynaks Tier 3 fixed-team note required")
            if not any(c.get("kind") == "jp-wiki-nether-boss" and str(c.get("sourceUrl", "")).startswith("https://wikiwiki.jp/") for c in (s.get("provenance") or [])):
                err(f"scenario {owner}: missing JP Wiki Nether Boss provenance URL")
        elif cat == "falsegod":
            if s.get("group") != "False Gods":
                err(f"scenario {owner}: falsegod group must be 'False Gods'")
            if "six-part" not in (s.get("notes") or "").lower():
                err(f"scenario {owner}: falsegod notes must include the six-part boss note")
            if s.get("bodyPartCount") != 6:
                err(f"scenario {owner}: falsegod bodyPartCount must be 6")
            parts = s.get("parts")
            if not isinstance(parts, list) or len(parts) != 6:
                err(f"scenario {owner}: falsegod parts must be a list of 6 body parts")
            else:
                for pi, part in enumerate(parts):
                    if not isinstance(part, dict) or not str(part.get("name", "")).strip() or not str(part.get("behavior", "")).strip():
                        err(f"scenario {owner}: falsegod part {pi + 1} needs non-empty name and behavior")
            mech = s.get("mechanics")
            if not isinstance(mech, list) or not mech or any(not isinstance(x, str) or not x.strip() for x in mech):
                err(f"scenario {owner}: falsegod mechanics must be a non-empty string list")
            mech_text = " ".join(mech or []).lower()
            notes_text = (s.get("notes") or "").lower()
            all_text = mech_text + " " + notes_text
            if "torso can revive up to two times" in all_text or "torso only takes damage after the other parts are destroyed" in all_text:
                err(f"scenario {owner}: falsegod must not repeat the old blanket torso-gating/revival claim")
            if s.get("name") == "Caliban the Unredeemed":
                if "revives twice" not in mech_text or "heart" not in mech_text:
                    err(f"scenario {owner}: Caliban must record its Heart gating and two revivals")
            elif s.get("name") == "Jotun":
                if "immune to damage" not in mech_text or "timewalk" not in mech_text:
                    err(f"scenario {owner}: Jotun must record immune parts and disabled Timewalk")
            elif s.get("name") == "Loid Prime":
                if "resurrects loid's body parts" not in mech_text:
                    err(f"scenario {owner}: Loid Prime must record head reviving body parts")
            elif s.get("name") == "Nebodar":
                if "burning" not in mech_text:
                    err(f"scenario {owner}: Nebodar must record Burning mechanics")
            if not isinstance(s.get("strategy"), str) or not s.get("strategy", "").strip():
                err(f"scenario {owner}: falsegod missing strategy")
            if not isinstance(s.get("sourceUrl"), str) or "siralimultimate.wiki.gg/wiki/" not in s.get("sourceUrl", ""):
                err(f"scenario {owner}: falsegod missing wiki sourceUrl")
            if not any(c.get("kind") == "wiki-falsegod-page" and "siralimultimate.wiki.gg/wiki/" in str(c.get("sourceUrl", "")) for c in (s.get("provenance") or [])):
                err(f"scenario {owner}: falsegod missing wiki-falsegod-page provenance URL")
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
            if "avatar-backed" not in gate_desc:
                err(f"scenario {owner}: gate description/notes must disclose the Avatar-backed template")
            if "benchmark boss multipliers" not in gate_desc:
                err(f"scenario {owner}: gate description/notes must disclose the benchmark boss multipliers applied to the isBoss template")
            if "representative draw from pool" not in gate_desc:
                err(f"scenario {owner}: gate description/notes must label companions as a representative draw from pool")
            if "average base" in gate_desc or "proxy god" in gate_desc:
                err(f"scenario {owner}: gate description/notes still use old average-stat/Chaos proxy wording")
            proxy_claim = next((c for c in s.get("provenance", []) if c.get("kind") == "proxy-stats"), None)
            if (not proxy_claim or "avatar-backed" not in (proxy_claim.get("detail") or "").lower()
                    or "benchmark boss multipliers" not in (proxy_claim.get("detail") or "").lower()):
                err(f"scenario {owner}: proxy-stats provenance must disclose Avatar-backed template and benchmark boss multipliers")
            companions_claim = next((c for c in s.get("provenance", []) if c.get("kind") == "realm-companions"), None)
            if (not companions_claim or "representative draw from pool" not in (companions_claim.get("detail") or "").lower()
                    or "representative draw from pool" not in (companions_claim.get("label") or "").lower()):
                err(f"scenario {owner}: realm-companions provenance must be labeled representative draw from pool")
            gate_mod_claim = next((c for c in s.get("provenance", []) if c.get("kind") == "gate-modifier"), None)
            if not gate_mod_claim or "65%" not in (gate_mod_claim.get("detail") or ""):
                err(f"scenario {owner}: gate missing 65% indirect damage reduction provenance")
            elif "applied" not in (gate_mod_claim.get("detail") or "").lower():
                err(f"scenario {owner}: gate 65% indirect damage reduction provenance must state it is applied in simulation")
            unmodeled_text = " ".join(s.get("unmodeled") or []).lower()
            if "benchmark boss multipliers" not in unmodeled_text or "avatar-backed" not in unmodeled_text:
                err(f"scenario {owner}: gate unmodeled notes must disclose Avatar-backed template + benchmark boss multipliers")
            if "representative draw from pool" not in unmodeled_text:
                err(f"scenario {owner}: gate unmodeled notes must disclose representative draw from pool")
            if "nether orb" in gate_desc or "nether orb" in unmodeled_text:
                err(f"scenario {owner}: gate must not use generic Nether Orbs wording")
            if s.get("gateModifiers") != {"indirectDamageReductionPct": GATE_INDIRECT_DR_PCT}:
                err(f"scenario {owner}: gateModifiers must be {{'indirectDamageReductionPct': {GATE_INDIRECT_DR_PCT}}}")
            if s.get("avatarBacked") is not True:
                err(f"scenario {owner}: avatarBacked must be true")
            g_god = god_realm and next((g["god"] for g in reference["godsAndRealms"] if g["realm"] == s.get("realm")), None)
            avatar_ref = next((a for a in reference.get("avatars", []) if g_god and norm_key_v(a.get("avatar")) == norm_key_v(g_god)), None)
            avatar_cid = next((c["id"] for c in creatures if norm_key_v(c["name"]) == norm_key_v(g_god)), None)
            avatar_cr = creature_by_id_v.get(avatar_cid) if avatar_cid else None
            if not avatar_ref or not avatar_cr or not avatar_cr.get("baseStats"):
                err(f"scenario {owner}: cannot resolve Avatar-backed data for god {g_god!r}")
            else:
                if s.get("avatarCreatureId") != avatar_cr["id"]:
                    err(f"scenario {owner}: avatarCreatureId {s.get('avatarCreatureId')!r} != {avatar_cr['id']!r}")
                if s.get("avatarClass") != avatar_cr.get("klass"):
                    err(f"scenario {owner}: avatarClass {s.get('avatarClass')!r} != Avatar class {avatar_cr.get('klass')!r}")
                if s.get("ultimateSpell") != avatar_ref.get("ultimateSpell"):
                    err(f"scenario {owner}: ultimateSpell {s.get('ultimateSpell')!r} != Avatar ultimate {avatar_ref.get('ultimateSpell')!r}")
                if s.get("ultimateSpellId") and s.get("ultimateSpellId") not in id_sets["spell"]:
                    err(f"scenario {owner}: ultimateSpellId unresolved {s.get('ultimateSpellId')!r}")
                abs_stats = s.get("avatarBaseStats") or {}
                for k in ("health", "attack", "intelligence", "defense", "speed"):
                    if abs_stats.get(k) != avatar_cr["baseStats"].get(k):
                        err(f"scenario {owner}: avatarBaseStats.{k} != Avatar base stat")
            tid = s.get("traitId")
            if not isinstance(tid, str) or not tid.startswith("gotg:") or not str(s.get("traitName", "")).strip() or not str(s.get("traitText", "")).strip():
                err(f"scenario {owner}: gate must record challenge traitId/traitName/traitText")
            pool = s.get("companionPool")
            expected_pool = roaming_pool_ids(s.get("realm"))
            if not isinstance(pool, list) or not all(isinstance(x, str) for x in pool):
                err(f"scenario {owner}: companionPool must be a list of creature ids")
            else:
                if pool != expected_pool:
                    err(f"scenario {owner}: companionPool does not match documented Roaming-race pool for {s.get('realm')!r}")
                if len(set(pool)) != len(pool):
                    err(f"scenario {owner}: companionPool has duplicates")
                if s.get("companionPoolSize") != len(pool):
                    err(f"scenario {owner}: companionPoolSize {s.get('companionPoolSize')!r} != {len(pool)}")
            sample = s.get("companionSample")
            if not isinstance(sample, list) or len(sample) != 5 or len(set(sample)) != 5:
                err(f"scenario {owner}: companionSample must contain 5 distinct creature ids")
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
                        err(f"scenario {owner}: gate enemy 1 must be the template enemy (creatureId null)")
                    else:
                        if first.get("label") != GATE_LABEL:
                            err(f"scenario {owner}: gate template label must be {GATE_LABEL!r}")
                        if avatar_cr and first.get("proxyClass") != avatar_cr.get("klass"):
                            err(f"scenario {owner}: gate proxyClass {first.get('proxyClass')!r} != Avatar class {avatar_cr.get('klass')!r}")
                        ps = first.get("proxyStats") or {}
                        if avatar_cr and avatar_cr.get("baseStats"):
                            for k in ("health", "attack", "intelligence", "defense", "speed"):
                                if ps.get(k) != avatar_cr["baseStats"].get(k):
                                    err(f"scenario {owner}: proxyStats.{k}={ps.get(k)!r} does not match Avatar base stat {avatar_cr['baseStats'].get(k)!r}")
                    resolved = check_scenario_enemies(owner, w, allow_proxy=True, proxy_index=0)
                    if len(resolved) != 5 or len(set(resolved)) != 5:
                        err(f"scenario {owner}: gate needs 5 distinct real companions")
                    if isinstance(sample, list) and resolved != sample:
                        err(f"scenario {owner}: companionSample {sample} != gate enemies 2-6 {resolved}")
                    for cid in resolved:
                        c = creature_by_id_v.get(cid)
                        if not c:
                            continue
                        if not has_realm_claim(c, s.get("realm")):
                            err(f"scenario {owner}: companion {cid} has no realm claim for {s.get('realm')}")
                        if isinstance(pool, list) and cid not in pool:
                            err(f"scenario {owner}: companion {cid} is not in companionPool")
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
            master_name = s.get("masterName")
            if not isinstance(master_name, str) or not master_name.strip():
                err(f"scenario {owner}: master missing canonical masterName")
            if "<!--" in (s.get("description") or "") or "<!--" in (master_name or "") or "<!--" in str(s.get("wikiAuthor", "")):
                err(f"scenario {owner}: HTML comment remains in master metadata")
            if sid in CANONICAL_MASTER_NAMES:
                exp_name, exp_wiki = CANONICAL_MASTER_NAMES[sid]
                if master_name != exp_name:
                    err(f"scenario {owner}: canonical masterName {master_name!r} != {exp_name!r}")
                if s.get("wikiAuthor") != exp_wiki:
                    err(f"scenario {owner}: wikiAuthor {s.get('wikiAuthor')!r} != {exp_wiki!r}")
            if sid == "master:familiar" and master_name != "Bayaz":
                err(f"scenario {owner}: canonical masterName must be 'Bayaz' (comment stripped)")
            if sid == "master:ghoul" and master_name != "Glokta":
                err(f"scenario {owner}: canonical masterName must be 'Glokta' (comment stripped)")
            if master_name and master_name not in (s.get("description") or ""):
                err(f"scenario {owner}: master description must use canonical masterName")
            mtid = s.get("masteryTraitId")
            mtname = s.get("masteryTraitName")
            if not isinstance(mtid, str) or mtid not in id_sets["trait"]:
                err(f"scenario {owner}: masteryTraitId unresolved {mtid!r}")
            else:
                mt = next((t for t in traits if t["id"] == mtid), None)
                if mt and mtname != mt.get("name"):
                    err(f"scenario {owner}: masteryTraitName {mtname!r} != {mt.get('name')!r}")
            dgroups = s.get("duplicateGroups")
            dcount = s.get("duplicateCount")
            dids = s.get("duplicateCreatureIds")
            if not isinstance(dgroups, list) or not isinstance(dcount, int) or not isinstance(dids, list):
                err(f"scenario {owner}: master duplicate metadata malformed")
            else:
                calc_dup = sum(int(g.get("count", 0)) - 1 for g in dgroups if isinstance(g, dict))
                if calc_dup != dcount:
                    err(f"scenario {owner}: duplicateCount {dcount!r} != {calc_dup}")
                if sorted(g.get("creatureId") for g in dgroups) != sorted(dids):
                    err(f"scenario {owner}: duplicateCreatureIds != duplicateGroups ids")
            guests = s.get("offRaceGuests")
            gcount = s.get("guestCount")
            race = next((t[len("race:"):] for t in (s.get("tags") or []) if t.startswith("race:")), "")
            if not isinstance(guests, list) or not isinstance(gcount, int):
                err(f"scenario {owner}: master guest metadata malformed")
            else:
                if gcount != sum(int(g.get("count", 0)) for g in guests if isinstance(g, dict)):
                    err(f"scenario {owner}: guestCount {gcount!r} != sum of offRaceGuests counts")
                for g in guests:
                    if not isinstance(g, dict) or not g.get("creatureId") or not g.get("name"):
                        err(f"scenario {owner}: malformed offRaceGuests entry")
                        continue
                    c = creature_by_id_v.get(g.get("creatureId"))
                    if not c:
                        err(f"scenario {owner}: offRaceGuest unresolved {g.get('creatureId')!r}")
            rct = s.get("raceChangeTraitIds")
            if not isinstance(rct, list) or any(t not in id_sets["trait"] for t in rct):
                err(f"scenario {owner}: raceChangeTraitIds must be unresolved-free trait id list")
            master_names.append(s.get("name"))
        elif cat == "realm":
            if not isinstance(waves, list):
                continue
            if isinstance(sid, str) and sid.startswith("realm:family:"):
                family_stack_count += 1
                if s.get("confidence") != "derived":
                    err(f"scenario {owner}: family stack confidence must be derived (roster sample, not exact encounter)")
                if s.get("statsPolicy") != "data-backed":
                    err(f"scenario {owner}: family stack must be data-backed")
                if len(waves) != 1:
                    err(f"scenario {owner}: family stack must have 1 wave")
                elif isinstance(waves[0], dict):
                    resolved = check_scenario_enemies(owner, waves[0], allow_proxy=False)
                    if len(resolved) != 6 or len(set(resolved)) != 6:
                        err(f"scenario {owner}: family stack needs 6 distinct real creature IDs")
                fam_text = f"{s.get('description') or ''} {s.get('notes') or ''}".lower()
                if "exact six-variant" in fam_text or "exact six " in fam_text or "exact six-" in fam_text or (s.get("description") or "").strip().lower().startswith("exact"):
                    err(f"scenario {owner}: family stack must not claim an exact six-variant encounter")
                if "derived" not in (s.get("description") or "").lower():
                    err(f"scenario {owner}: family stack description must label it a derived roster sample")
                es = s.get("encounterSource")
                exp_fam = FAMILY_EXPECTED.get(sid)
                if not exp_fam:
                    err(f"scenario {owner}: unexpected family stack id")
                elif not isinstance(es, dict) or es.get("kind") != "realm-object" or es.get("realm") != exp_fam[0] or es.get("object") != exp_fam[1] or es.get("race") != exp_fam[2] or es.get("count") != 6:
                    err(f"scenario {owner}: encounterSource must record {exp_fam} as a 6-of-race realm object encounter")
                if not any(c.get("kind") == "realm-object-encounter" for c in (s.get("provenance") or [])):
                    err(f"scenario {owner}: family stack missing realm-object-encounter provenance")
                if sid == "realm:family:unicorn" and "pegasus" not in fam_text:
                    err(f"scenario {owner}: Unicorn stack must note possible Pegasus")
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
                pkind = s.get("packPoolKind")
                if pkind not in ("roaming", "realm-claims-fallback"):
                    err(f"scenario {owner}: realm pack pool kind must be roaming or realm-claims-fallback, got {pkind!r}")
                rm_meta = realm_meta_by_name.get(s.get("realm")) or {}
                roaming_norm = {norm_key_v(r) for r in rm_meta.get("roamingRaces", [])}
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
                            if crd is not None and (not isinstance(rd, int) or crd > rd):
                                err(f"scenario {owner}: pack creature {cid} realmDepth {crd!r} > target {rd!r}")
                            fam = norm_key_v(c.get("family"))
                            rac = norm_key_v(c.get("race"))
                            if fam in ("dumpling", "exotic") or rac in ("dumpling", "exotic"):
                                err(f"scenario {owner}: pack contains excluded Dumpling/Exotic {cid}")
                            if pkind == "roaming" and (not roaming_norm or (fam not in roaming_norm and rac not in roaming_norm)):
                                err(f"scenario {owner}: roaming pack creature {cid} is not in documented Roaming races")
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
    scenario_cov = meta.get("coverage", {}).get("scenarios") or {}
    if any(scenario_cov.get(k) != v for k, v in expected_cov.items()):
        err(f"meta.coverage.scenarios {scenario_cov} != {expected_cov}")
    allowed_scenario_cov = set(expected_cov) | {"bySource", "readiness"}
    extra_scenario_cov = set(scenario_cov) - allowed_scenario_cov
    if extra_scenario_cov:
        err(f"meta.coverage.scenarios unexpected keys {sorted(extra_scenario_cov)}")
    if "bySource" in scenario_cov:
        sb = {"gameOnly": 0, "wikiOnly": 0, "gameAndWiki": 0, "unknownOnly": 0}
        for s in scenario_list:
            evidences = {
                c.get("evidence") for c in s.get("provenance", [])
                if c.get("confidence") != "unknown" and c.get("evidence") not in (None, "", "none")
            }
            if "game-files" in evidences and "wiki" in evidences:
                sb["gameAndWiki"] += 1
            elif "game-files" in evidences:
                sb["gameOnly"] += 1
            elif "wiki" in evidences:
                sb["wikiOnly"] += 1
            else:
                sb["unknownOnly"] += 1
        if scenario_cov["bySource"] != sb:
            err(f"meta.coverage.scenarios.bySource {scenario_cov['bySource']} != {sb}")
    if "readiness" in scenario_cov:
        expected_readiness = {
            "dataBacked": sum(1 for s in scenario_list if s.get("statsPolicy") == "data-backed"),
            "proxy": sum(1 for s in scenario_list if s.get("statsPolicy") == "proxy"),
            "profileOnly": sum(1 for s in scenario_list if s.get("statsPolicy") == "profile-only"),
        }
        if scenario_cov["readiness"] != expected_readiness:
            err(f"meta.coverage.scenarios.readiness {scenario_cov['readiness']} != {expected_readiness}")
    if "scenarios" not in (meta.get("snapshotNotes") or {}):
        err("meta.snapshotNotes missing scenarios note")
    scenario_gaps_meta = [g for g in meta.get("gaps", []) if str(g).startswith("Scenarios: ")]
    if not scenario_gaps_meta:
        err("meta.gaps missing Scenarios entries")
    if len(scenario_gaps_meta) != len(set(scenario_gaps_meta)):
        err("meta.gaps has duplicate Scenarios entries")
    all_gaps_meta = [str(g) for g in meta.get("gaps", [])]
    if len(all_gaps_meta) != len(set(all_gaps_meta)):
        err("meta.gaps has duplicate entries")
    if sum(1 for g in all_gaps_meta if g.startswith("Simulator:")) > 1:
        err("meta.gaps has duplicate Simulator entries")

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

# ---------------------------------------------------------------------------
# Atlas build guides shard (public/data/atlasGuides.json)
# Curated Atlas build guides; separate from owner-approved Shared builds.
# Empty shard (0 guides) is valid.
# ---------------------------------------------------------------------------
A_SCHEMA_VERSION = 1
A_REVIEW_POLICY = "atlas-curated-build-guides"
A_STAGE_ORDER = ("early", "mid", "late", "gate", "endgame")
A_STAGE_LABELS = {
    "early": "Early", "mid": "Mid", "late": "Late",
    "gate": "Gate of the Gods", "endgame": "Endgame",
}
A_STAGE_BANDS = {
    "early": (1, 25), "mid": (26, 64), "late": (65, 239),
    "gate": (240, 414), "endgame": (415, 600),
}
A_STAGE_ENVELOPES = {
    "early": {
        "maxArtifactTier": 5, "allowExtraUpgrade": False, "maxGemTier": 5,
        "maxRelicRank": 0, "maxCardTier": 0, "allowNether": False,
        "allowGuilds": False, "allowAnointments": False, "allowAscension": False,
    },
    "mid": {
        "maxArtifactTier": 15, "allowExtraUpgrade": False, "maxGemTier": 10,
        "maxRelicRank": 0, "maxCardTier": 0, "allowNether": False,
        "allowGuilds": False, "allowAnointments": False, "allowAscension": False,
    },
    "late": {
        "maxArtifactTier": 35, "allowExtraUpgrade": False, "maxGemTier": 15,
        "maxRelicRank": 100, "maxCardTier": 1, "allowNether": False,
        "allowGuilds": False, "allowAnointments": False, "allowAscension": False,
    },
    "gate": {
        "maxArtifactTier": 50, "allowExtraUpgrade": True, "maxGemTier": 15,
        "maxRelicRank": 100, "maxCardTier": 2, "allowNether": True,
        "allowGuilds": False, "allowAnointments": False, "allowAscension": False,
    },
    "endgame": {
        "maxArtifactTier": 50, "allowExtraUpgrade": True, "maxGemTier": 15,
        "maxRelicRank": 100, "maxCardTier": 3, "allowNether": True,
        "allowGuilds": True, "allowAnointments": True, "allowAscension": True,
    },
}
A_TAGS = {
    "beginner-friendly", "budget", "no-relics", "endgame", "boss-killer", "speed-farm",
    "auto-battler", "tanky", "glass-cannon", "combo", "low-apm", "high-apm", "realm-push",
    "experimental", "thematic",
}
A_DIFFICULTIES = ("beginner", "intermediate", "advanced")
A_VERIFICATIONS = ("simulated", "in-game", "mixed")
A_ENGINE_SUPPORT = ("strong", "moderate", "partial", "design-first")
A_COMMENTARY_FIELDS = (
    "turnOrder", "macros", "statPriorities", "matchups", "weakness", "whenToUse", "gate",
    "mandatory", "anointNotes", "relicNotes", "changelog",
)
A_COMMENTARY_LIMITS = {
    "turnOrder": (1, 1200), "macros": (1, 1200), "statPriorities": (1, 800),
    "matchups": (1, 800), "weakness": (1, 600), "whenToUse": (1, 500),
    "gate": (1, 800), "mandatory": (1, 800), "anointNotes": (1, 800),
    "relicNotes": (1, 800), "changelog": (1, 400),
}
A_TERMINOLOGY_RE = re.compile(r"\bofficial\b|\bapproved\s+builds?\b", re.I)
A_TOP_REQUIRED = {
    "id", "slug", "name", "specializationId", "specName", "tags", "difficulty", "summary",
    "overview", "commentary", "stages", "evidence", "curator", "revision", "createdAt", "updatedAt",
}
A_STAGE_REQUIRED = {"id", "rdTarget", "headline", "summary", "goals", "build"}
A_STAGE_OPTIONAL = {"changes", "tips", "commentary", "upgradePriority"}
A_EVIDENCE_REQUIRED = {"verification", "dataVersion", "summary"}
A_EVIDENCE_OPTIONAL = {"rd", "scenarioIds", "engineSupport", "knownModelGaps", "optimizer", "sim"}
A_BUILD_REQUIRED = {
    "id", "name", "createdAt", "updatedAt", "dataVersion", "notes", "specializationId", "party",
    "perkRanks", "anointments", "ascensionAllSpecs", "relics", "cardTargets", "guildTargets",
}
A_BUILD_ALLOWED = A_BUILD_REQUIRED | {"perkOrder"}
A_SLOT_ALLOWED = {"id", "creatureId", "fusionId", "artifact", "artifactTraitId", "nether", "gems", "notes"}
A_ARTIFACT_ALLOWED = {"typeId", "tier", "extraUpgrade", "statSlots", "trickSlots", "spellSlotId"}
A_NETHER_ALLOWED = {"enabled", "rarity", "traitIds", "spellIds", "extraGemSlots", "note"}
A_GEM_ALLOWED = {"spellId", "tier", "propertyIds"}
A_RELIC_ALLOWED = {"id", "relicId", "bearer", "rank"}


def a_text_problem(text: str) -> str | None:
    problem = shared_text_problem(text)
    if problem:
        return problem
    if SHARED_FORBIDDEN_RE.search(text):
        return "mentions a forbidden provider"
    if SHARED_LEGACY_RE.search(text):
        return "contains a legacy community reference"
    if A_TERMINOLOGY_RE.search(text):
        return "uses disallowed terminology (use Atlas builds / Atlas curated / Atlas build guide)"
    return None


def a_check_text(owner: str, label: str, value, *, min_len: int = 0, max_len: int,
                 single_line: bool = False, required: bool = True) -> str:
    if not isinstance(value, str):
        err(f"atlasGuides:{owner}: {label} must be a string")
        return ""
    text = shared_normalize_text(value)
    if not text:
        if required:
            err(f"atlasGuides:{owner}: {label} is required")
        return ""
    if single_line and "\n" in text:
        err(f"atlasGuides:{owner}: {label} must be a single line")
    n = len(text)
    if n < min_len:
        err(f"atlasGuides:{owner}: {label} must be at least {min_len} characters (currently {n})")
    elif n > max_len:
        err(f"atlasGuides:{owner}: {label} must be at most {max_len} characters (currently {n})")
    problem = a_text_problem(text)
    if problem:
        err(f"atlasGuides:{owner}: {label} {problem}")
    return text


def a_check_string_list(owner: str, label: str, value, *, min_items: int, max_items: int,
                        min_len: int, max_len: int):
    if not isinstance(value, list):
        err(f"atlasGuides:{owner}: {label} must be a list")
        return []
    if len(value) < min_items:
        err(f"atlasGuides:{owner}: {label} must have at least {min_items} entries")
    if len(value) > max_items:
        err(f"atlasGuides:{owner}: {label} must have at most {max_items} entries (got {len(value)})")
    out = []
    for i, item in enumerate(value):
        text = a_check_text(owner, f"{label}[{i + 1}]", item, min_len=min_len, max_len=max_len)
        if text:
            out.append(text)
    return out


a_scenario_ids = {s.get("id") for s in scenario_list if isinstance(s, dict)}


def a_check_scenario_list(owner: str, label: str, value):
    if not isinstance(value, list):
        err(f"atlasGuides:{owner}: {label} must be a list of scenario ids")
        return
    if len(value) > 20:
        err(f"atlasGuides:{owner}: {label} must have at most 20 entries")
    seen = set()
    for i, item in enumerate(value):
        if not isinstance(item, str) or item not in a_scenario_ids:
            err(f"atlasGuides:{owner}: {label}[{i + 1}] unresolved scenario id {item!r}")
            continue
        if item in seen:
            err(f"atlasGuides:{owner}: {label} repeats scenario id {item!r}")
        seen.add(item)


def a_check_commentary(owner: str, label: str, value, *, require_all: bool):
    if not isinstance(value, dict):
        err(f"atlasGuides:{owner}: {label} must be an object")
        return {}
    extra = sorted(set(value.keys()) - set(A_COMMENTARY_FIELDS))
    if extra:
        err(f"atlasGuides:{owner}: {label} unexpected keys {extra}")
    out = {}
    for key in A_COMMENTARY_FIELDS:
        if key not in value:
            if require_all:
                err(f"atlasGuides:{owner}: {label}.{key} is required")
            continue
        min_len, max_len = A_COMMENTARY_LIMITS[key]
        text = a_check_text(owner, f"{label}.{key}", value.get(key), min_len=min_len, max_len=max_len)
        if text:
            out[key] = text
    return out


a_creature_ids = {c["id"] for c in creatures}
a_trait_ids = {t["id"] for t in traits}
a_spell_ids = {s["id"] for s in spells}
a_gem_prop_ids = {g["id"] for g in gem_props}
a_art_mods = {m["id"]: m for m in artifact_mods}
a_artifact_types = {t["id"] for t in rules["artifactTypes"]}
a_max_tier = rules["artifactRules"]["maxTier"]
a_slot_rules = rules["artifactSlots"]
a_stat_tiers = [s["tier"] for s in a_slot_rules if s.get("type") == "stat"] or [3, 10, 35]
a_trick_tiers = [s["tier"] for s in a_slot_rules if s.get("type") == "trick"] or [5, 25]
a_trait_tier = next((s["tier"] for s in a_slot_rules if s.get("type") == "trait"), 15)
a_spell_tier = next((s["tier"] for s in a_slot_rules if s.get("type") == "spell"), 50)
a_nether_tier = next((s["tier"] for s in a_slot_rules if s.get("type") == "nether"), 50)
a_nether_needs_extra = next(
    (bool(s.get("requiresExtraUpgrade")) for s in a_slot_rules if s.get("type") == "nether"), True
)
a_default_gems = rules["spellGemRules"]["defaultSlots"]
a_max_gem_tier = rules["spellGemRules"]["maxTier"]
a_max_nether_traits = rules["netherStoneRules"]["maxTraits"]
a_max_nether_spells = rules["netherStoneRules"]["maxSpells"]
a_max_nether_extra_gems = rules["netherStoneRules"].get("estimatedMaxSpellSlots", 8)
a_card_max_tiers = {c["id"]: (len(c.get("tiers", [])) or 3) for c in cards}


def a_check_build(owner: str, slug: str, guide_name: str, stage_id: str, spec_id: str, spec_name: str,
                  build, guide_created_at: str, guide_updated_at: str):
    """Validate a canonical Atlas guide stage Build (and return its creature count or None)."""
    if not isinstance(build, dict):
        err(f"atlasGuides:{owner}: build must be an object")
        return None
    extra = sorted(set(build.keys()) - A_BUILD_ALLOWED)
    if extra:
        err(f"atlasGuides:{owner}: build unexpected keys {extra}")
    missing = sorted(A_BUILD_REQUIRED - set(build.keys()))
    if missing:
        err(f"atlasGuides:{owner}: build missing keys {missing}")
        return None
    env = A_STAGE_ENVELOPES[stage_id]
    if build.get("id") != f"atlasg:{slug}:{stage_id}":
        err(f"atlasGuides:{owner}: build.id must be atlasg:{slug}:{stage_id}")
    spec_prefix = f"{spec_name} — "
    stage_label = A_STAGE_LABELS[stage_id]
    expected_name = f"{guide_name} · {stage_label}" if guide_name.lower().startswith(spec_prefix.lower()) else f"{spec_prefix}{guide_name} · {stage_label}"
    if build.get("name") != expected_name:
        err(f"atlasGuides:{owner}: build.name must be {expected_name!r}")
    if build.get("dataVersion") != meta.get("snapshot"):
        err(f"atlasGuides:{owner}: build.dataVersion {build.get('dataVersion')!r} != snapshot {meta.get('snapshot')!r}")
    for field in ("createdAt", "updatedAt"):
        raw_date = build.get(field)
        if not isinstance(raw_date, str) or len(raw_date.strip()) > 40 or shared_parse_iso(raw_date) is None:
            err(f"atlasGuides:{owner}: build.{field} must be ISO (at most 40 characters)")
    if build.get("specializationId") != spec_id:
        err(f"atlasGuides:{owner}: build.specializationId must equal guide specializationId {spec_id!r}")
    a_check_text(owner, "build.notes", build.get("notes"), min_len=0, max_len=2000, required=False)

    party = build.get("party")
    if not isinstance(party, list) or len(party) != 6:
        err(f"atlasGuides:{owner}: build.party must have exactly 6 slots")
        party = []
    creature_count = 0
    for i, slot in enumerate(party):
        s_owner = f"{owner} party[{i + 1}]"
        if not isinstance(slot, dict):
            err(f"atlasGuides:{s_owner}: slot must be an object")
            continue
        extra = sorted(set(slot.keys()) - A_SLOT_ALLOWED)
        if extra:
            err(f"atlasGuides:{s_owner}: unexpected keys {extra}")
        missing_slot = A_SLOT_ALLOWED - set(slot.keys())
        if missing_slot:
            err(f"atlasGuides:{s_owner}: missing keys {sorted(missing_slot)}")
            continue
        if slot.get("id") != f"ags-{slug}-{stage_id}-{i + 1}":
            err(f"atlasGuides:{s_owner}: id must be ags-{slug}-{stage_id}-{i + 1}")
        cid = slot.get("creatureId")
        if cid is None:
            if not shared_is_pristine_empty_slot(slot):
                err(f"atlasGuides:{s_owner}: empty slot must be pristine")
            else:
                gems = slot.get("gems")
                if not isinstance(gems, list) or len(gems) != a_default_gems:
                    err(f"atlasGuides:{s_owner}: empty slot must have {a_default_gems} empty gems")
            continue
        creature_count += 1
        if not isinstance(cid, str) or cid not in a_creature_ids:
            err(f"atlasGuides:{s_owner}: unresolved creatureId {cid!r}")
        fusion = slot.get("fusionId")
        if fusion is not None:
            if not isinstance(fusion, str) or fusion not in a_creature_ids:
                err(f"atlasGuides:{s_owner}: unresolved fusionId {fusion!r}")
            elif fusion == cid:
                err(f"atlasGuides:{s_owner}: self-fusion is illegal")
        trait_id = slot.get("artifactTraitId")
        if trait_id is not None and (not isinstance(trait_id, str) or trait_id not in a_trait_ids):
            err(f"atlasGuides:{s_owner}: unresolved artifactTraitId {trait_id!r}")

        artifact = slot.get("artifact")
        tier = 1
        extra_upgrade = False
        trick_slots = []
        if not isinstance(artifact, dict):
            err(f"atlasGuides:{s_owner}: artifact must be an object")
            artifact = {}
        else:
            extra = sorted(set(artifact.keys()) - A_ARTIFACT_ALLOWED)
            if extra:
                err(f"atlasGuides:{s_owner}: artifact unexpected keys {extra}")
        type_id = artifact.get("typeId")
        if type_id is not None and (not isinstance(type_id, str) or type_id not in a_artifact_types):
            err(f"atlasGuides:{s_owner}: artifact.typeId unresolved {type_id!r}")
        tier = artifact.get("tier")
        if not shared_is_int(tier) or not (1 <= tier <= a_max_tier):
            err(f"atlasGuides:{s_owner}: artifact.tier must be 1..{a_max_tier}")
            tier = 1
        elif tier > env["maxArtifactTier"]:
            err(f"atlasGuides:{s_owner}: artifact tier T{tier} exceeds the {stage_id} planning envelope (max T{env['maxArtifactTier']})")
        extra_upgrade = artifact.get("extraUpgrade")
        if not isinstance(extra_upgrade, bool):
            err(f"atlasGuides:{s_owner}: artifact.extraUpgrade must be bool")
            extra_upgrade = False
        if extra_upgrade and not env["allowExtraUpgrade"]:
            err(f"atlasGuides:{s_owner}: artifact extra upgrade is outside the {stage_id} planning envelope")
        if extra_upgrade and isinstance(tier, int) and tier < a_nether_tier:
            err(f"atlasGuides:{s_owner}: artifact.extraUpgrade requires tier {a_nether_tier}")
        stat_slots = artifact.get("statSlots")
        if not isinstance(stat_slots, list) or len(stat_slots) != len(a_stat_tiers):
            err(f"atlasGuides:{s_owner}: artifact.statSlots must have {len(a_stat_tiers)} entries")
            stat_slots = [None] * len(a_stat_tiers)
        for si, mod_id in enumerate(stat_slots):
            if mod_id is None:
                continue
            if not isinstance(mod_id, str) or mod_id not in a_art_mods:
                err(f"atlasGuides:{s_owner}: statSlots[{si + 1}] unresolved {mod_id!r}")
                continue
            if a_art_mods[mod_id].get("category") != "stat":
                err(f"atlasGuides:{s_owner}: statSlots[{si + 1}] is not a stat material")
            if isinstance(tier, int) and si < len(a_stat_tiers) and tier < a_stat_tiers[si]:
                err(f"atlasGuides:{s_owner}: statSlots[{si + 1}] locked until tier {a_stat_tiers[si]}")
        trick_slots = artifact.get("trickSlots")
        if not isinstance(trick_slots, list) or len(trick_slots) != len(a_trick_tiers):
            err(f"atlasGuides:{s_owner}: artifact.trickSlots must have {len(a_trick_tiers)} entries")
            trick_slots = [None] * len(a_trick_tiers)
        for ti, mod_id in enumerate(trick_slots):
            if mod_id is None:
                continue
            if not isinstance(mod_id, str) or mod_id not in a_art_mods:
                err(f"atlasGuides:{s_owner}: trickSlots[{ti + 1}] unresolved {mod_id!r}")
                continue
            if a_art_mods[mod_id].get("category") != "trick":
                err(f"atlasGuides:{s_owner}: trickSlots[{ti + 1}] is not a trick material")
            if isinstance(tier, int) and ti < len(a_trick_tiers) and tier < a_trick_tiers[ti]:
                err(f"atlasGuides:{s_owner}: trickSlots[{ti + 1}] locked until tier {a_trick_tiers[ti]}")
        spell_slot_id = artifact.get("spellSlotId")
        if spell_slot_id is not None:
            if not isinstance(spell_slot_id, str) or spell_slot_id not in a_spell_ids:
                err(f"atlasGuides:{s_owner}: artifact.spellSlotId unresolved {spell_slot_id!r}")
            if isinstance(tier, int) and tier < a_spell_tier:
                err(f"atlasGuides:{s_owner}: artifact.spellSlotId locked until tier {a_spell_tier}")
        if trait_id and isinstance(tier, int) and tier < a_trait_tier:
            err(f"atlasGuides:{s_owner}: artifactTraitId locked until tier {a_trait_tier}")

        nether = slot.get("nether")
        nether_enabled = False
        nether_extra_slots = 0
        if not isinstance(nether, dict):
            err(f"atlasGuides:{s_owner}: nether must be an object")
            nether = {}
        else:
            extra = sorted(set(nether.keys()) - A_NETHER_ALLOWED)
            if extra:
                err(f"atlasGuides:{s_owner}: nether unexpected keys {extra}")
            missing_n = A_NETHER_ALLOWED - set(nether.keys())
            if missing_n:
                err(f"atlasGuides:{s_owner}: nether missing keys {sorted(missing_n)}")
        nether_enabled = nether.get("enabled")
        if not isinstance(nether_enabled, bool):
            err(f"atlasGuides:{s_owner}: nether.enabled must be bool")
            nether_enabled = False
        rarity = nether.get("rarity")
        if not shared_is_int(rarity) or rarity < 0:
            err(f"atlasGuides:{s_owner}: nether.rarity must be >= 0")
        nether_trait_ids = nether.get("traitIds")
        if not isinstance(nether_trait_ids, list) or len(nether_trait_ids) != a_max_nether_traits:
            err(f"atlasGuides:{s_owner}: nether.traitIds must have {a_max_nether_traits} entries")
            nether_trait_ids = [None] * a_max_nether_traits
        for ni, nid in enumerate(nether_trait_ids):
            if nid is not None and (not isinstance(nid, str) or nid not in a_trait_ids):
                err(f"atlasGuides:{s_owner}: nether.traitIds[{ni + 1}] unresolved {nid!r}")
        nether_spell_ids = nether.get("spellIds")
        if not isinstance(nether_spell_ids, list) or len(nether_spell_ids) != a_max_nether_spells:
            err(f"atlasGuides:{s_owner}: nether.spellIds must have {a_max_nether_spells} entries")
            nether_spell_ids = [None] * a_max_nether_spells
        for ni, nid in enumerate(nether_spell_ids):
            if nid is not None and (not isinstance(nid, str) or nid not in a_spell_ids):
                err(f"atlasGuides:{s_owner}: nether.spellIds[{ni + 1}] unresolved {nid!r}")
        nether_extra_slots = nether.get("extraGemSlots")
        if not shared_is_int(nether_extra_slots) or not (0 <= nether_extra_slots <= a_max_nether_extra_gems):
            err(f"atlasGuides:{s_owner}: nether.extraGemSlots must be 0..{a_max_nether_extra_gems}")
            nether_extra_slots = 0
        nether_note = nether.get("note")
        if not isinstance(nether_note, str):
            err(f"atlasGuides:{s_owner}: nether.note must be a string")
            nether_note = ""
        else:
            a_check_text(s_owner, "nether.note", nether_note, min_len=0, max_len=500, required=False)
        nether_has_content = (
            any(x for x in nether_trait_ids if isinstance(x, str) and x)
            or any(x for x in nether_spell_ids if isinstance(x, str) and x)
            or (isinstance(nether_extra_slots, int) and nether_extra_slots > 0)
        )
        nether_any = (
            nether_enabled or nether_has_content or (isinstance(rarity, int) and rarity > 0)
            or bool(isinstance(nether_note, str) and nether_note.strip())
        )
        if not env["allowNether"] and nether_any:
            err(f"atlasGuides:{s_owner}: Nether content is outside the {stage_id} planning envelope")
        if nether_has_content and not nether_enabled:
            err(f"atlasGuides:{s_owner}: Nether content present while Nether Stone is disabled")
        if (nether_enabled or nether_has_content) and not (
            tier == a_nether_tier and (extra_upgrade or not a_nether_needs_extra)
        ):
            err(f"atlasGuides:{s_owner}: Nether Stone requires artifact tier {a_nether_tier} plus extra upgrade")

        gems = slot.get("gems")
        allowed_gems = a_default_gems
        for mod_id in trick_slots:
            if mod_id and a_art_mods.get(mod_id, {}).get("key") == "SPELLGEMSLOTS":
                allowed_gems += 1
        if nether_enabled:
            allowed_gems += nether_extra_slots
        if not isinstance(gems, list):
            err(f"atlasGuides:{s_owner}: gems must be a list")
        else:
            if len(gems) != allowed_gems:
                err(f"atlasGuides:{s_owner}: gems must have {allowed_gems} entries (got {len(gems)})")
            for gi, gem in enumerate(gems):
                gem_owner = f"{s_owner} gems[{gi + 1}]"
                if not isinstance(gem, dict):
                    err(f"atlasGuides:{gem_owner}: gem must be an object")
                    continue
                extra = sorted(set(gem.keys()) - A_GEM_ALLOWED)
                if extra:
                    err(f"atlasGuides:{gem_owner}: unexpected keys {extra}")
                if A_GEM_ALLOWED - set(gem.keys()):
                    err(f"atlasGuides:{gem_owner}: missing keys {sorted(A_GEM_ALLOWED - set(gem.keys()))}")
                    continue
                spell_id = gem.get("spellId")
                if spell_id is not None and (not isinstance(spell_id, str) or spell_id not in a_spell_ids):
                    err(f"atlasGuides:{gem_owner}: unresolved spellId {spell_id!r}")
                gem_tier = gem.get("tier")
                if not shared_is_int(gem_tier) or not (1 <= gem_tier <= a_max_gem_tier):
                    err(f"atlasGuides:{gem_owner}: tier must be 1..{a_max_gem_tier}")
                    gem_tier = 1
                elif gem_tier > env["maxGemTier"]:
                    err(f"atlasGuides:{gem_owner}: gem tier {gem_tier} exceeds the {stage_id} planning envelope (max T{env['maxGemTier']})")
                props = gem.get("propertyIds")
                if not isinstance(props, list) or len(props) != 3:
                    err(f"atlasGuides:{gem_owner}: propertyIds must have 3 entries")
                    props = []
                seen_props = set()
                filled = 0
                allowed_props = shared_prop_slots_for_tier(gem_tier)
                for pi, prop_id in enumerate(props):
                    if prop_id is None:
                        continue
                    if not isinstance(prop_id, str) or prop_id not in a_gem_prop_ids:
                        err(f"atlasGuides:{gem_owner}: propertyIds[{pi + 1}] unresolved {prop_id!r}")
                        continue
                    if prop_id in seen_props:
                        err(f"atlasGuides:{gem_owner}: duplicate property {prop_id}")
                    if pi >= allowed_props:
                        err(f"atlasGuides:{gem_owner}: property slot {pi + 1} locked at tier {gem_tier}")
                    seen_props.add(prop_id)
                    filled += 1
                if filled > allowed_props:
                    err(f"atlasGuides:{gem_owner}: tier {gem_tier} allows {allowed_props} properties")
                if filled > 0 and spell_id is None:
                    err(f"atlasGuides:{gem_owner}: properties on an empty Spell Gem")
        a_check_text(s_owner, "notes", slot.get("notes"), min_len=0, max_len=500, required=False)

    if party and not (1 <= creature_count <= 6):
        err(f"atlasGuides:{owner}: build.party must include 1..6 resolving creatures (got {creature_count})")
    if stage_id == "endgame" and party and creature_count != 6:
        err(f"atlasGuides:{owner}: endgame build must field 6/6 creatures (got {creature_count})")

    perk_ranks = build.get("perkRanks")
    if not isinstance(perk_ranks, dict):
        err(f"atlasGuides:{owner}: build.perkRanks must be an object")
        perk_ranks = {}
    else:
        for pid, rank in perk_ranks.items():
            perk = shared_perk_by_id.get(pid)
            if not perk:
                err(f"atlasGuides:{owner}: perkRanks unresolved perk {pid!r}")
                continue
            if perk.get("specId") != spec_id:
                err(f"atlasGuides:{owner}: perkRanks perk {pid!r} does not belong to specialization {spec_id!r}")
            if not shared_is_int(rank) or rank < 1 or rank > shared_perk_by_id[pid]["ranks"]:
                err(f"atlasGuides:{owner}: perkRanks[{pid}] out of range 1..{shared_perk_by_id[pid]['ranks']}")
            if perk.get("ascension") and not env["allowAscension"] and isinstance(rank, int) and rank > 0:
                err(f"atlasGuides:{owner}: Ascension perk {perk.get('name', pid)!r} is outside the {stage_id} planning envelope")

    if "perkOrder" in build:
        po = build.get("perkOrder")
        if not isinstance(po, list) or any(not isinstance(x, str) for x in po):
            err(f"atlasGuides:{owner}: build.perkOrder must be a list of perk ids")
        else:
            seen_po = set()
            for pid in po:
                perk = shared_perk_by_id.get(pid)
                if not perk:
                    err(f"atlasGuides:{owner}: perkOrder unresolved perk {pid!r}")
                    continue
                if perk.get("specId") != spec_id:
                    err(f"atlasGuides:{owner}: perkOrder perk {pid!r} does not belong to specialization {spec_id!r}")
                if not (isinstance(perk_ranks.get(pid), int) and perk_ranks.get(pid, 0) > 0):
                    err(f"atlasGuides:{owner}: perkOrder perk {pid!r} has no ranks")
                if pid in seen_po:
                    err(f"atlasGuides:{owner}: perkOrder repeats perk {pid!r}")
                seen_po.add(pid)

    anointments = build.get("anointments")
    if not isinstance(anointments, list) or any(not isinstance(x, str) for x in anointments):
        err(f"atlasGuides:{owner}: build.anointments must be a list of perk ids")
        anointments = []
    else:
        seen_an = set()
        for pid in anointments:
            perk = shared_perk_by_id.get(pid)
            if not perk:
                err(f"atlasGuides:{owner}: anointments unknown perk {pid!r}")
                continue
            if pid in seen_an:
                err(f"atlasGuides:{owner}: anointments duplicate {pid!r}")
            seen_an.add(pid)
            if not perk.get("anointmentEligible"):
                err(f"atlasGuides:{owner}: anointments ineligible perk {pid!r}")
    if not env["allowAnointments"] and anointments:
        err(f"atlasGuides:{owner}: Anointments are outside the {stage_id} planning envelope")
    ascension_all = build.get("ascensionAllSpecs")
    if not isinstance(ascension_all, bool):
        err(f"atlasGuides:{owner}: build.ascensionAllSpecs must be bool")
        ascension_all = False
    if not env["allowAscension"] and ascension_all:
        err(f"atlasGuides:{owner}: ascensionAllSpecs is outside the {stage_id} planning envelope")
    cap = shared_anointment_cap(spec_id, perk_ranks if isinstance(perk_ranks, dict) else {}, ascension_all)
    if isinstance(anointments, list) and len(anointments) > cap:
        err(f"atlasGuides:{owner}: {len(anointments)} anointments exceed cap {cap}")

    relics = build.get("relics")
    if not isinstance(relics, list):
        err(f"atlasGuides:{owner}: build.relics must be a list")
        relics = []
    if relics and env["maxRelicRank"] <= 0:
        err(f"atlasGuides:{owner}: Relics are outside the {stage_id} planning envelope")
    seen_relic_ids = set()
    seen_bearers = set()
    rank_cap = min(100, env["maxRelicRank"]) if env["maxRelicRank"] > 0 else 0
    for i, relic in enumerate(relics):
        r_owner = f"{owner} relics[{i + 1}]"
        if not isinstance(relic, dict):
            err(f"atlasGuides:{r_owner}: relic must be an object")
            continue
        extra = sorted(set(relic.keys()) - A_RELIC_ALLOWED)
        if extra:
            err(f"atlasGuides:{r_owner}: unexpected keys {extra}")
        if A_RELIC_ALLOWED - set(relic.keys()):
            err(f"atlasGuides:{r_owner}: missing keys {sorted(A_RELIC_ALLOWED - set(relic.keys()))}")
            continue
        if relic.get("id") != f"agr-{slug}-{stage_id}-{i + 1}":
            err(f"atlasGuides:{r_owner}: id must be agr-{slug}-{stage_id}-{i + 1}")
        rid = relic.get("relicId")
        if not isinstance(rid, str) or rid not in shared_relic_by_id:
            err(f"atlasGuides:{r_owner}: unresolved relicId {rid!r}")
            continue
        if rid in seen_relic_ids:
            err(f"atlasGuides:{r_owner}: duplicate relicId {rid!r}")
        seen_relic_ids.add(rid)
        bearer = relic.get("bearer")
        if bearer is not None:
            if not shared_is_int(bearer) or not (0 <= bearer <= 5):
                err(f"atlasGuides:{r_owner}: bearer must be null or 0..5")
            else:
                if bearer in seen_bearers:
                    err(f"atlasGuides:{r_owner}: duplicate bearer slot {bearer}")
                seen_bearers.add(bearer)
                if party and bearer < len(party) and isinstance(party[bearer], dict) and party[bearer].get("creatureId") is None:
                    err(f"atlasGuides:{r_owner}: relic bearer slot {bearer + 1} has no creature")
        rank = relic.get("rank")
        if not shared_is_int(rank) or rank < 1 or rank > rank_cap:
            err(f"atlasGuides:{r_owner}: rank must be 1..{rank_cap} in the {stage_id} planning envelope")

    card_targets = build.get("cardTargets")
    if not isinstance(card_targets, dict):
        err(f"atlasGuides:{owner}: build.cardTargets must be an object")
    else:
        for cid, target in card_targets.items():
            if cid not in a_card_max_tiers:
                err(f"atlasGuides:{owner}: cardTargets unresolved card set {cid!r}")
                continue
            if not shared_is_int(target) or not (0 <= target <= a_card_max_tiers[cid]):
                err(f"atlasGuides:{owner}: cardTargets[{cid}] out of range 0..{a_card_max_tiers[cid]}")
                continue
            if target > 0 and target > env["maxCardTier"]:
                err(f"atlasGuides:{owner}: card target {cid} tier {target} exceeds the {stage_id} planning envelope (max T{env['maxCardTier']})")

    guild_targets = build.get("guildTargets")
    if not isinstance(guild_targets, dict):
        err(f"atlasGuides:{owner}: build.guildTargets must be an object")
    else:
        for gid, rank in guild_targets.items():
            if gid not in shared_guild_ids:
                err(f"atlasGuides:{owner}: guildTargets unresolved guild {gid!r}")
            if not shared_is_int(rank) or not (0 <= rank <= 50):
                err(f"atlasGuides:{owner}: guildTargets[{gid}] out of range 0..50")
                continue
            if rank > 0 and not env["allowGuilds"]:
                err(f"atlasGuides:{owner}: guild target {gid} is outside the {stage_id} planning envelope")
    return creature_count


a_meta_ok = True
a_guides = []
if not isinstance(atlas_guides_shard, dict):
    err("atlasGuides: top-level must be an object")
    a_meta_ok = False
else:
    extra = set(atlas_guides_shard.keys()) - {"meta", "guides"}
    if extra:
        err(f"atlasGuides: unexpected top-level keys {sorted(extra)}")
    a_meta = atlas_guides_shard.get("meta")
    if not isinstance(a_meta, dict):
        err("atlasGuides: missing meta object")
        a_meta = {}
        a_meta_ok = False
    else:
        extra = set(a_meta.keys()) - {"schemaVersion", "generatedAt", "count", "reviewPolicy", "note"}
        if extra:
            err(f"atlasGuides: unexpected meta keys {sorted(extra)}")
            a_meta_ok = False
        missing = {"schemaVersion", "generatedAt", "count", "reviewPolicy", "note"} - set(a_meta.keys())
        if missing:
            err(f"atlasGuides: meta missing keys {sorted(missing)}")
            a_meta_ok = False
        if a_meta.get("schemaVersion") != A_SCHEMA_VERSION:
            err(f"atlasGuides: schemaVersion {a_meta.get('schemaVersion')!r} != {A_SCHEMA_VERSION}")
        if a_meta.get("reviewPolicy") != A_REVIEW_POLICY:
            err(f"atlasGuides: reviewPolicy {a_meta.get('reviewPolicy')!r} != {A_REVIEW_POLICY!r}")
        if not shared_nonempty_str(a_meta.get("note")):
            err("atlasGuides: meta.note must be a non-empty string")
        if shared_parse_iso(a_meta.get("generatedAt")) is None:
            err("atlasGuides: meta.generatedAt must be an ISO date/datetime")
        if not shared_is_int(a_meta.get("count")):
            err("atlasGuides: meta.count must be an integer")
    guides_raw = atlas_guides_shard.get("guides")
    if not isinstance(guides_raw, list):
        err("atlasGuides: guides must be a list")
        a_meta_ok = False
    else:
        a_guides = guides_raw
    if isinstance(a_meta, dict) and a_meta.get("count") != len(a_guides):
        err(f"atlasGuides: meta.count {a_meta.get('count')!r} != actual {len(a_guides)}")

if meta.get("counts", {}).get("atlasGuides") != len(a_guides):
    err(f"meta.counts.atlasGuides {meta.get('counts', {}).get('atlasGuides')!r} != {len(a_guides)}")
if not shared_nonempty_str((meta.get("snapshotNotes") or {}).get("atlasGuides")):
    err("meta.snapshotNotes missing atlasGuides note")

a_ids = [g.get("id") for g in a_guides if isinstance(g, dict)]
if len(set(a_ids)) != len(a_ids):
    err("atlasGuides: duplicate ids")
a_slugs = [g.get("slug") for g in a_guides if isinstance(g, dict)]
if len(set(a_slugs)) != len(a_slugs):
    err("atlasGuides: duplicate slugs")

for g in a_guides:
    if not isinstance(g, dict):
        err("atlasGuides: entry is not an object")
        continue
    owner = str(g.get("id", "?"))
    extra = set(g.keys()) - A_TOP_REQUIRED
    if extra:
        err(f"atlasGuides:{owner}: unexpected/private fields {sorted(extra)}")
    missing = A_TOP_REQUIRED - set(g.keys())
    if missing:
        err(f"atlasGuides:{owner}: missing required fields {sorted(missing)}")
        continue
    slug = g.get("slug")
    if not isinstance(slug, str) or not re.match(r"^[a-z0-9]+(?:-[a-z0-9]+)*$", slug) or len(slug) > 80:
        err(f"atlasGuides:{owner}: slug must be lowercase kebab-case (at most 80 characters)")
        slug = ""
    if g.get("id") != f"atlas:{slug}":
        err(f"atlasGuides:{owner}: id must be atlas:{slug}")
    name = a_check_text(owner, "name", g.get("name"), min_len=3, max_len=70, single_line=True)
    spec_id = g.get("specializationId")
    spec = shared_spec_by_id.get(spec_id) if isinstance(spec_id, str) else None
    if not spec:
        err(f"atlasGuides:{owner}: specializationId unresolved {spec_id!r}")
        spec_name = ""
        spec_id = ""
    else:
        spec_name = spec["name"]
        if g.get("specName") != spec_name:
            err(f"atlasGuides:{owner}: specName {g.get('specName')!r} != {spec_name!r}")
    tags = g.get("tags")
    if not isinstance(tags, list):
        err(f"atlasGuides:{owner}: tags must be a list of tag strings")
    else:
        if len(tags) > 4:
            err(f"atlasGuides:{owner}: tags must have at most 4 tags (got {len(tags)})")
        if any(not isinstance(t, str) for t in tags):
            err(f"atlasGuides:{owner}: tags must contain strings")
        else:
            if len(set(tags)) != len(tags):
                err(f"atlasGuides:{owner}: tags must not repeat a tag")
            for t in tags:
                if t not in A_TAGS:
                    err(f"atlasGuides:{owner}: tags contains unknown tag {t!r}")
    if g.get("difficulty") not in A_DIFFICULTIES:
        err(f"atlasGuides:{owner}: difficulty must be one of {list(A_DIFFICULTIES)}")
    summary = a_check_text(owner, "summary", g.get("summary"), min_len=20, max_len=160, single_line=True)
    overview = a_check_text(owner, "overview", g.get("overview"), min_len=80, max_len=4000)
    commentary = a_check_commentary(owner, "commentary", g.get("commentary"), require_all=True)
    combined = len(overview) + sum(len(v) for v in commentary.values())
    if combined > 12000:
        err(f"atlasGuides:{owner}: commentary is too long ({combined} characters; combined limit 12000 across overview and commentary fields)")
    a_check_text(owner, "curator", g.get("curator"), min_len=2, max_len=60, single_line=True)
    if not shared_is_int(g.get("revision")) or g.get("revision") < 1:
        err(f"atlasGuides:{owner}: revision must be an integer >= 1")
    created_at = g.get("createdAt")
    updated_at = g.get("updatedAt")
    created_dt = shared_parse_iso(created_at)
    updated_dt = shared_parse_iso(updated_at)
    if not isinstance(created_at, str) or len(created_at.strip()) > 40 or created_dt is None:
        err(f"atlasGuides:{owner}: createdAt must be ISO (at most 40 characters)")
    if not isinstance(updated_at, str) or len(updated_at.strip()) > 40 or updated_dt is None:
        err(f"atlasGuides:{owner}: updatedAt must be ISO (at most 40 characters)")
    if created_dt is not None and updated_dt is not None and updated_dt < created_dt:
        err(f"atlasGuides:{owner}: updatedAt must not be earlier than createdAt")

    evidence = g.get("evidence")
    if not isinstance(evidence, dict):
        err(f"atlasGuides:{owner}: evidence must be an object")
    else:
        extra = set(evidence.keys()) - (A_EVIDENCE_REQUIRED | A_EVIDENCE_OPTIONAL)
        if extra:
            err(f"atlasGuides:{owner}: evidence unexpected keys {sorted(extra)}")
        missing_e = A_EVIDENCE_REQUIRED - set(evidence.keys())
        if missing_e:
            err(f"atlasGuides:{owner}: evidence missing keys {sorted(missing_e)}")
        if evidence.get("verification") not in A_VERIFICATIONS:
            err(f"atlasGuides:{owner}: evidence.verification must be one of {list(A_VERIFICATIONS)}")
        if evidence.get("dataVersion") != meta.get("snapshot"):
            err(f"atlasGuides:{owner}: evidence.dataVersion must equal snapshot {meta.get('snapshot')!r}")
        a_check_text(owner, "evidence.summary", evidence.get("summary"), min_len=20, max_len=800)
        if "rd" in evidence and evidence.get("rd") is not None:
            rd = evidence.get("rd")
            if not shared_is_int(rd) or not (1 <= rd <= 600):
                err(f"atlasGuides:{owner}: evidence.rd must be 1..600 or null")
        if "scenarioIds" in evidence:
            a_check_scenario_list(owner, "evidence.scenarioIds", evidence.get("scenarioIds"))
        if "engineSupport" in evidence and evidence.get("engineSupport") not in A_ENGINE_SUPPORT:
            err(f"atlasGuides:{owner}: evidence.engineSupport must be one of {list(A_ENGINE_SUPPORT)}")
        if "knownModelGaps" in evidence:
            a_check_string_list(owner, "evidence.knownModelGaps", evidence.get("knownModelGaps"),
                                min_items=0, max_items=10, min_len=1, max_len=240)
        if "optimizer" in evidence:
            opt = evidence.get("optimizer")
            if not isinstance(opt, dict):
                err(f"atlasGuides:{owner}: evidence.optimizer must be an object")
            else:
                extra = set(opt.keys()) - {"dummyDamage", "enemySurvivabilityPct", "coveragePct", "objectives", "notes"}
                if extra:
                    err(f"atlasGuides:{owner}: evidence.optimizer unexpected keys {sorted(extra)}")
                if "dummyDamage" in opt and (isinstance(opt["dummyDamage"], bool) or not isinstance(opt["dummyDamage"], (int, float)) or opt["dummyDamage"] < 0):
                    err(f"atlasGuides:{owner}: evidence.optimizer.dummyDamage must be >= 0")
                for key in ("enemySurvivabilityPct", "coveragePct"):
                    if key in opt and (isinstance(opt[key], bool) or not isinstance(opt[key], (int, float)) or not (0 <= opt[key] <= 100)):
                        err(f"atlasGuides:{owner}: evidence.optimizer.{key} must be 0..100")
                for key in ("objectives", "notes"):
                    if key in opt:
                        a_check_string_list(owner, f"evidence.optimizer.{key}", opt.get(key),
                                            min_items=0, max_items=8, min_len=1, max_len=120 if key == "objectives" else 240)
        if "sim" in evidence:
            sim = evidence.get("sim")
            if not isinstance(sim, dict):
                err(f"atlasGuides:{owner}: evidence.sim must be an object")
            else:
                extra = set(sim.keys()) - {"horizonTurns", "clearedScenarios", "failedScenarios", "notes"}
                if extra:
                    err(f"atlasGuides:{owner}: evidence.sim unexpected keys {sorted(extra)}")
                if "horizonTurns" in sim and (not shared_is_int(sim["horizonTurns"]) or not (1 <= sim["horizonTurns"] <= 50)):
                    err(f"atlasGuides:{owner}: evidence.sim.horizonTurns must be 1..50")
                for key in ("clearedScenarios", "failedScenarios"):
                    if key in sim:
                        a_check_scenario_list(owner, f"evidence.sim.{key}", sim.get(key))
                if "notes" in sim:
                    a_check_string_list(owner, "evidence.sim.notes", sim.get("notes"),
                                        min_items=0, max_items=8, min_len=1, max_len=240)

    stages = g.get("stages")
    if not isinstance(stages, list):
        err(f"atlasGuides:{owner}: stages must be a list")
        continue
    if len(stages) > 5:
        err(f"atlasGuides:{owner}: stages must have at most 5 entries")
    last_idx = -1
    seen_stage_ids = set()
    for i, stage in enumerate(stages):
        s_owner = f"{owner} stages[{i + 1}]"
        if not isinstance(stage, dict):
            err(f"atlasGuides:{s_owner}: stage must be an object")
            continue
        extra = set(stage.keys()) - (A_STAGE_REQUIRED | A_STAGE_OPTIONAL)
        if extra:
            err(f"atlasGuides:{s_owner}: unexpected fields {sorted(extra)}")
        missing_s = A_STAGE_REQUIRED - set(stage.keys())
        if missing_s:
            err(f"atlasGuides:{s_owner}: missing required fields {sorted(missing_s)}")
            continue
        sid = stage.get("id")
        if sid not in A_STAGE_ORDER:
            err(f"atlasGuides:{s_owner}: invalid stage id {sid!r}")
            continue
        idx = A_STAGE_ORDER.index(sid)
        if sid in seen_stage_ids:
            err(f"atlasGuides:{s_owner}: duplicate stage id {sid!r}")
        if idx <= last_idx:
            err(f"atlasGuides:{s_owner}: stages must be in canonical order {list(A_STAGE_ORDER)}")
        seen_stage_ids.add(sid)
        last_idx = max(last_idx, idx)
        lo, hi = A_STAGE_BANDS[sid]
        rd_target = stage.get("rdTarget")
        if not shared_is_int(rd_target) or not (lo <= rd_target <= hi):
            err(f"atlasGuides:{s_owner}: rdTarget must be an integer {lo}..{hi} for stage {sid}")
        a_check_text(s_owner, "headline", stage.get("headline"), min_len=3, max_len=120, single_line=True)
        a_check_text(s_owner, "summary", stage.get("summary"), min_len=20, max_len=800)
        a_check_string_list(s_owner, "goals", stage.get("goals"), min_items=1, max_items=6, min_len=1, max_len=200)
        if "changes" in stage:
            a_check_string_list(s_owner, "changes", stage.get("changes"), min_items=0, max_items=8, min_len=1, max_len=200)
        if "tips" in stage:
            a_check_string_list(s_owner, "tips", stage.get("tips"), min_items=0, max_items=8, min_len=1, max_len=240)
        if "commentary" in stage:
            a_check_commentary(s_owner, "commentary", stage.get("commentary"), require_all=False)
        if "upgradePriority" in stage:
            a_check_string_list(s_owner, "upgradePriority", stage.get("upgradePriority"),
                                min_items=0, max_items=8, min_len=1, max_len=160)
        build = stage.get("build")
        a_check_build(s_owner, slug, name, sid, spec_id, spec_name, build,
                      created_at if isinstance(created_at, str) else "",
                      updated_at if isinstance(updated_at, str) else "")
        if isinstance(build, dict) and build.get("createdAt") != created_at:
            err(f"atlasGuides:{s_owner}: build.createdAt must match guide createdAt")
        if isinstance(build, dict) and build.get("updatedAt") != updated_at:
            err(f"atlasGuides:{s_owner}: build.updatedAt must match guide updatedAt")
    if "early" not in seen_stage_ids:
        err(f"atlasGuides:{owner}: stages must include the early stage")
    if "endgame" not in seen_stage_ids:
        err(f"atlasGuides:{owner}: stages must include the endgame stage")

a_blob = json.dumps(atlas_guides_shard, ensure_ascii=False)
match = SHARED_FORBIDDEN_RE.search(a_blob)
if match:
    err(f"atlasGuides: forbidden provider mention {match.group(0)!r}")
match = SHARED_LEGACY_RE.search(a_blob)
if match:
    err(f"atlasGuides: legacy community-library reference {match.group(0)!r}")
match = A_TERMINOLOGY_RE.search(a_blob)
if match:
    err(f"atlasGuides: disallowed terminology {match.group(0)!r} (use Atlas builds / Atlas curated / Atlas build guide)")
if "\ufffd" in a_blob:
    err("atlasGuides: replacement character present")

print(f"Validated {sum(len(v) for v in shards.values())} records across {len(shards)} shards + {len(sb_builds)} shared builds + {len(a_guides)} Atlas guides + {len(scenario_list)} scenarios.")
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
