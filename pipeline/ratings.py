"""Finishes and Valorant player numbers, built from what the other steps already saved.

Finishes: every placing of an Indian org over the last two years, with the event's tier and
prize money, read from team pages, our tournament copies and players' own result pages.
Valorant players: VLR's own rating, ACS, KAST and ADR, averaged over the maps on file.
No ranking of ours; the rankings on the site are the publishers' own (see official.py).

Writes site/data/ratings.json.
"""
import datetime as dt
import json
import os
import re
import time

import valo
import vlr

DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site", "data")
NOT_COUNTED = re.compile(r"^(show|misc|weekly|monthly|daily|scrim)", re.I)
REACH = {"world": 1.0, "asia": 0.5}  # a world event abroad counts double a regional one
STAFF = re.compile(r"coach|analyst|manager|owner|caster|host", re.I)


def load(name, default):
    try:
        with open(os.path.join(DATA, name), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def save(name, data):
    with open(os.path.join(DATA, name), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def key(s):
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def tier_of(t):
    """'S-Tier', '1', 'A-Tier', 'Qualifier' ... to 1 (top) .. 5."""
    t = (t or "").strip().lower()
    if t[:1] in "1234" and t[:1]:
        return int(t[0])
    return {"s": 1, "a": 2, "b": 3, "c": 4, "d": 5}.get(t[:1], 5 if t.startswith(("qual", "show", "misc", "weekly")) else 4)


def place_of(p):
    m = re.match(r"\D*(\d+)", p or "")
    return int(m.group(1)) if m else 0


def place_w(n):
    return {1: 1.0, 2: 0.62, 3: 0.42, 4: 0.3}.get(n, 0.18 if n and n <= 8 else 0.08 if n and n <= 16 else 0.03)


HOME = re.compile(r"\b(india|indian|bharat|bgmi|bgis|jio|skyesports|upthrust|nodwin|rooter|loco|thug|trident|villager|penta|"
                  r"campus|college|lan party|diwali)\b", re.I)
WORLD = re.compile(r"\b(world|global|international|esports world cup|ewc|olympic|iesf|wec|pmgc|pmwc|pmwi|ffws|msc|worlds|"
                   r"vct masters|valorant masters|champions tour|vct champions|major)\b|world cup|global championship", re.I)
AWAY = re.compile(r"\b(asia|asian|apac|pacific|sea|emea|nations|south asia|pmsl|pmpl|ffcs|continental)\b", re.I)


def scope(event, location=""):
    """'world', 'asia' (regional) or '' (domestic) for an event."""
    loc = (location or "").strip().lower()
    name = event or ""
    home = HOME.search(name) and not re.search(r"global championship", name, re.I)
    # South Asia is India's own region (online, mostly Indian sides), so it counts as home
    if home or re.search(r"south asian?\b|asia south\b", name, re.I):
        return ""
    if WORLD.search(name):
        return "world"
    if AWAY.search(name):
        return "asia"
    if loc and loc not in ("india", "in"):
        return "asia"
    return ""


def abroad(f):
    """Counts as India abroad: an international event of B-tier or above.
    Small online cups with 'international' in the name don't."""
    return bool(f["scope"]) and f["tier"] <= 3


def counted(r):
    return not NOT_COUNTED.match(r.get("tier") or "") and not re.search(r"\bscrims?\b|showmatch|show match", r.get("event") or "", re.I)


def finishes(orgs, tdocs):
    """Every finish we know of, one per org and event: team-page results plus our tournament copies."""
    out, seen = [], set()
    loc = {t["id"]: t.get("location", "") for t in load("tournaments.json", [])}
    for o in orgs:
        for s in o["teams"]:
            if not s.get("page"):
                continue
            doc = tdocs(s["game"], s["page"])
            for r in doc.get("results", []):
                if not re.match(r"\d{4}-\d\d-\d\d", r.get("date", "")) or not r.get("event") or not counted(r):
                    continue
                k = (o["slug"], s["game"], key(r["event"]))
                if k in seen:
                    continue
                seen.add(k)
                out.append({"org": o["slug"], "game": s["game"], "date": r["date"], "event": r["event"], "place": place_of(r.get("place")),
                            "label": r.get("place", ""), "tier": tier_of(r.get("tier")), "usd": usd(r.get("prize")), "scope": scope(r["event"])})
    for r in load("results.json", []):
        if not counted(r):
            continue
        k = (r["org"], r["game"], key(r["event"]))
        if k in seen:
            continue
        seen.add(k)
        out.append({"org": r["org"], "game": r["game"], "date": r["date"], "event": r["event"], "place": place_of(r.get("place")),
                    "label": r.get("place", ""), "tier": tier_of(r.get("tier")), "usd": usd(r.get("prize")), "scope": scope(r["event"], loc.get(r["tid"], ""))})
    return out


def usd(p):
    v = re.sub(r"[^0-9.]", "", (p or "").split("₹")[0])
    try:
        return float(v) if v else 0.0
    except ValueError:
        return 0.0


def build(orgs, tdocs, today=None):
    today = today or dt.date.today()
    now = time.time()
    matches = sorted(load("matches.json", []), key=lambda m: m["time"])
    cut = now - 730 * 86400
    matches = [m for m in matches if m["time"] >= cut]
    tindex = load("tournaments.json", [])
    tier_by = {t["id"]: tier_of(t.get("tier")) for t in tindex}
    names = {o["slug"]: o for o in orgs}

    def ev_id(m):
        url = (m.get("event_url") or "").split("#")[0]
        if "liquipedia.net/" not in url:
            return ""
        page = url.split("liquipedia.net/", 1)[1].split("/", 1)[-1]
        return m["game"] + "--" + re.sub(r"[^a-z0-9]+", "-", page.replace("_", " ").lower()).strip("-")

    def tiers(m):
        e = ev_id(m)
        for tid, t in tier_by.items():
            if e and (e == tid or e.startswith(tid + "-") or tid.startswith(e + "-")):
                return t
        return 5 if re.search(r"qualifier|qualifiers", m.get("event", ""), re.I) else 3

    fin = finishes(orgs, tdocs)
    careers = load("careers.json", {})
    fin += career_finishes(orgs, careers, fin)
    players = valorant_players(matches, orgs, now)
    # every finish of the last two years, tier included, so stats and compare can filter and weight by tier
    since = (today - dt.timedelta(days=740)).isoformat()
    fin_rows = [[f["org"], f["game"], f["date"][:7], f["place"], f["tier"], round(f["usd"])] for f in fin
                if f["date"] >= since and f["org"] in names]
    save("ratings.json", {"at": int(now), "players": {"valorant": players}, "fin": fin_rows})
    return fin_rows


def team_index(orgs):
    """(game, team name) -> org slug, for every squad name and page we know."""
    out = {}
    for o in orgs:
        for s in o["teams"]:
            for n in (s.get("page"), s.get("name"), o.get("name")):
                if n:
                    out.setdefault((s["game"], key(n)), o["slug"])
    return out


def career_rows(game, rows, team_org):
    """A player's Results page rows as finishes; showmatches and weeklies left out."""
    out = []
    for date, label, tier, event, team, prize in rows:
        n = place_of(label)
        if not counted({"tier": tier, "event": event}) or (tier or "").lower() == "undefined" or not n or not "2000" < date < "2100":
            continue
        try:
            dt.date.fromisoformat(date)
        except ValueError:
            continue
        out.append({"org": team_org.get((game, key(team)), ""), "team": team, "game": game, "date": date, "event": event,
                    "place": n, "label": label, "tier": tier_of(tier), "usd": float(prize or 0), "scope": scope(event)})
    return out


def career_finishes(orgs, careers, fin):
    """Finishes of our orgs that only show on their players' pages (team pages list recent results only)."""
    team_org = team_index(orgs)
    seen = {(f["org"], f["game"], key(f["event"])) for f in fin}
    out = []
    for k, c in careers.items():
        game = k.split("~", 1)[0]
        for f in career_rows(game, c.get("rows") or [], team_org):
            t = (f["org"], game, key(f["event"]))
            if f["org"] and t not in seen:
                seen.add(t)
                out.append({x: f[x] for x in f if x != "team"})
    return out


def valorant_players(matches, orgs, now):
    """Per-player numbers from VLR match pages of Indian Valorant matches (cached, a few new pages per run)."""
    cache = load("vlr-maps.json", {})
    indian = {o["slug"] for o in orgs}
    # scorecards from our nightly VLR export first, VLR pages only for what it doesn't have
    for m in matches:
        if m["game"] == "valorant" and m.get("vlr") and m.get("done"):
            sc = valo.card(m["vlr"])
            got = valo.players(sc) if sc else []
            if got:
                cache[str(m["vlr"])] = got
    todo = [m for m in matches if m["game"] == "valorant" and m.get("vlr") and m.get("done")
            and any(t.get("org") in indian for t in m["teams"])
            and not all(p.get("team_name") for p in cache.get(str(m["vlr"])) or [{}])]
    for m in todo[-260:]:
        try:
            cache[str(m["vlr"])] = vlr.match_players(m["vlr"])
        except Exception as e:  # one page failing shouldn't stop the rest
            print("vlr match failed", m["vlr"], e)
    keep = {str(m["vlr"]) for m in matches if m.get("vlr")}
    cache = {k: v for k, v in cache.items() if k in keep}
    save("vlr-maps.json", cache)

    by_id = {str(m["vlr"]): m for m in matches if m.get("vlr")}
    agg = {}
    for mid, rows in cache.items():
        m = by_id.get(mid)
        if not m:
            continue
        sides = {key(t["name"]): (t.get("org") or "~" + key(t["name"])) for t in m["teams"]}
        abroad = scope(m.get("event", "")) != ""
        for p in rows:
            team_k = sides.get(key(p.get("team_name"))) or next((v for k, v in sides.items() if k.startswith(key(p["team"]))), None)
            org = team_k if team_k and not team_k.startswith("~") else ""
            # Indian players on foreign teams count too (their country comes from our VLR export)
            if (not org or org not in indian) and p.get("country") != "in":
                continue
            if org not in indian:
                org = ""
            maps = max(1, p.get("maps", 1))
            a = agg.setdefault(p["name"], {"name": p["name"], "org": org, "team": p.get("team_name") or p.get("team") or "", "maps": 0, "r": 0.0, "acs": 0.0, "kast": 0.0,
                                           "adr": 0.0, "k": 0, "d": 0, "fk": 0, "fd": 0, "abroad": 0, "last": 0})
            if m["time"] > a["last"]:
                a["last"], a["org"], a["team"] = m["time"], org, p.get("team_name") or p.get("team") or a["team"]
            a["maps"] += maps
            a["abroad"] += maps if abroad else 0
            for f in ("r", "acs", "kast", "adr"):
                a[f] += p[f] * maps
            for f in ("k", "d", "fk", "fd"):
                a[f] += p[f]
    out = []
    for a in agg.values():
        if a["maps"] < 4:
            continue
        out.append({"name": a["name"], "org": a["org"], "team": a["team"] if not a["org"] else "", "maps": a["maps"], "abroad": a["abroad"],
                    "r": round(a["r"] / a["maps"], 2), "acs": round(a["acs"] / a["maps"]), "kast": round(a["kast"] / a["maps"]),
                    "adr": round(a["adr"] / a["maps"]), "kd": round(a["k"] / max(1, a["d"]), 2), "fkd": a["fk"] - a["fd"]})
    out.sort(key=lambda x: -x["r"])
    return out[:120]


if __name__ == "__main__":
    # rebuild from the files on disk, e.g. after new player careers came in
    import deep
    build(load("orgs.json", []), lambda g, pg: deep.load(os.path.join(deep.TEAMDIR, deep.fid(g, pg) + ".json"), {}))
