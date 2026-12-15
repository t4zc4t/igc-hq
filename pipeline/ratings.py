"""Ratings and India-abroad numbers, built from what the other steps already saved.

Team rating, per title:
  head-to-head titles  Elo over every match on file (Indian and foreign sides both rated),
                       K grows with the event's tier, so a win at an S-tier event moves more
  battle royale titles points from finishes: tier weight x place weight, halving every 180 days
Player rating (Valorant, the one title with per-player stats): VLR's rating, ACS, KAST and ADR
blended, scaled by how strong the opponents were, and pulled toward average until a player
has enough maps behind it.
India abroad, per player: every finish abroad over the whole career, read from the player's
own Liquipedia results where we have them (so teams since gone still count), tier weight x
place weight, regional events at half the weight of world events. South Asia is home, and only B-tier
and bigger events count.

Writes site/data/ratings.json and site/data/intl.json.
"""
import datetime as dt
import json
import math
import os
import re
import time

import valo
import vlr

DATA = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site", "data")
BR = {"bgmi", "freefire", "apex"}
TIER_W = {1: 10, 2: 5, 3: 2.5, 4: 1.2, 5: 0.6}
HALF_LIFE = 180 * 86400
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


def points(f, now):
    """What one finish is worth today."""
    age = max(0, now - dt.datetime.fromisoformat(f["date"]).timestamp())
    return TIER_W[f["tier"]] * place_w(f["place"]) * 100 * 0.5 ** (age / HALF_LIFE)


def elo(matches, game, tiers, now, until=None):
    """Elo over a title's head-to-head matches. Teams are keyed by org slug, or by name when foreign."""
    r, n, w, l = {}, {}, {}, {}
    for m in matches:
        if m["game"] != game or not m.get("done") or m.get("ffa") or len(m.get("teams") or []) != 2:
            continue
        if until and m["time"] > until:
            break
        a, b = m["teams"]
        if not (a.get("won") or b.get("won")):
            continue
        ka, kb = a.get("org") or "~" + key(a["name"]), b.get("org") or "~" + key(b["name"])
        if ka == kb:
            continue
        ra, rb = r.get(ka, 1500.0), r.get(kb, 1500.0)
        exp = 1 / (1 + 10 ** ((rb - ra) / 400))
        tier = tiers(m)
        k = 16 + 8 * (5 - tier)  # 48 at S-tier down to 16
        res = 1.0 if a.get("won") else 0.0
        r[ka], r[kb] = ra + k * (res - exp), rb - k * (res - exp)
        for x, won in ((ka, res), (kb, 1 - res)):
            n[x] = n.get(x, 0) + 1
            (w if won else l)[x] = (w if won else l).get(x, 0) + 1
    return r, n, w, l


def build(orgs, tdocs, today=None):
    today = today or dt.date.today()
    now = time.time()
    matches = sorted(load("matches.json", []), key=lambda m: m["time"])
    cut = now - 730 * 86400
    matches = [m for m in matches if m["time"] >= cut]
    tindex = load("tournaments.json", [])
    tier_by = {t["id"]: tier_of(t.get("tier")) for t in tindex}
    loc_by = {t["id"]: t.get("location", "") for t in tindex}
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
    games = sorted({s["game"] for o in orgs for s in o["teams"]})
    teams = {}
    for g in games:
        rows = []
        if g in BR:
            pts = {}
            for f in fin:
                if f["game"] == g and f["date"] >= dt.date.fromtimestamp(cut).isoformat():
                    pts[f["org"]] = pts.get(f["org"], 0) + points(f, now)
            old = {}
            for f in fin:
                if f["game"] == g and f["date"] <= (today - dt.timedelta(days=30)).isoformat():
                    old[f["org"]] = old.get(f["org"], 0) + points(f, now - 30 * 86400)
            for slug, p in pts.items():
                if slug in names and p >= 1:
                    rows.append({"org": slug, "r": round(p), "d": round(p - old.get(slug, 0))})
        else:
            r, n, w, l = elo(matches, g, tiers, now)
            r30, *_ = elo(matches, g, tiers, now, until=now - 30 * 86400)
            for k, v in r.items():
                if k.startswith("~") or k not in names or n.get(k, 0) < 3:
                    continue
                rows.append({"org": k, "r": round(v), "d": round(v - r30.get(k, 1500)), "w": w.get(k, 0), "l": l.get(k, 0)})
        rows.sort(key=lambda x: -x["r"])
        if rows:
            teams[g] = rows[:60]

    players = valorant_players(matches, orgs, now)
    # every finish of the last two years, tier included, so stats and compare can filter and weight by tier
    since = (today - dt.timedelta(days=740)).isoformat()
    fin_rows = [[f["org"], f["game"], f["date"][:7], f["place"], f["tier"], round(f["usd"])] for f in fin
                if f["date"] >= since and f["org"] in names]
    folk = people(orgs, tdocs, [f for f in fin if f["org"] in names], players, now, careers)
    achievers = {}
    for row in sorted(folk, key=lambda r: -r["pts"]):
        if row["pts"] >= 5 and len(achievers.setdefault(row["game"], [])) < 40:
            achievers[row["game"]].append({k: row[k] for k in row if k not in ("events", "wins", "pods", "best", "usd", "abroad")})
    save("ratings.json", {"at": int(now), "teams": teams, "players": {"valorant": players}, "achievers": achievers, "fin": fin_rows})
    out = intl(fin, matches, orgs, players, loc_by, ev_id, now)
    out["carriers"] = sorted((r for r in folk if r["abroad"] > 0 and r["events"]), key=lambda r: (-r["abroad"], -r["wins"], -r["pods"]))[:150]
    save("intl.json", out)
    return teams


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


def people(orgs, tdocs, fin, vstats, now, careers=None):
    """Player credit from their teams: every finish a team had while the player was on its roster.
    'all' counts every finish (decayed), 'abroad' only international ones. Valorant players
    also carry their VLR numbers when the names line up."""
    today = dt.date.fromtimestamp(now).isoformat()
    stints = {}  # (org, game) -> [(id, start, end)]
    for o in orgs:
        for s in o["teams"]:
            if not s.get("page"):
                continue
            doc = tdocs(s["game"], s["page"])
            rows = stints.setdefault((o["slug"], s["game"]), [])
            for r in doc.get("roster", []):
                if r.get("id"):
                    rows.append((r["id"], r.get("joined") or "2000-01-01", today))
            for r in doc.get("former", []):
                left = re.sub(r"\?\?", "28", (r.get("left") or "").replace("-??-", "-12-"))
                if not r.get("id") or not re.match(r"\d{4}-\d\d-\d\d$", left):
                    continue
                joined = (r.get("joined") or "").replace("?", "0")
                if not re.match(r"\d{4}-\d\d-\d\d$", joined):
                    joined = (dt.date.fromisoformat(left) - dt.timedelta(days=540)).isoformat()
                rows.append((r["id"], joined, left))
    vby = {key(p["name"]): p for p in vstats}
    careers = careers or {}
    team_org = team_index(orgs)
    roster = {}  # (game, id) -> what players.json says about them now
    for p in load("players.json", []):
        roster.setdefault((p["game"], key(p["id"])), p)
    own = {}  # (game, id) -> finishes from the player's own Results page
    for k, c in careers.items():
        game, pid = k.split("~", 1)
        if c.get("rows"):
            own[(game, pid)] = career_rows(game, c["rows"], team_org)
    acc = {}

    def credit(game, pid, f, team):
        a = acc.setdefault((game, pid), {"id": pid, "game": game, "org": f["org"], "team": team, "last": "", "pts": 0.0, "abroad": 0.0,
                                         "events": 0, "wins": 0, "pods": 0, "best": 0, "best_k": 0, "big": "", "usd": 0.0, "titles": 0, "teams": set()})
        if f["date"] > a["last"]:
            a["last"], a["org"], a["team"] = f["date"], f["org"], team
        a["pts"] += points(f, now)
        a["titles"] += f["place"] == 1
        if abroad(f):
            # going abroad is judged over the whole career, so old deep runs still count
            v = TIER_W[f["tier"]] * place_w(f["place"]) * 100 * REACH[f["scope"]]
            a["abroad"] += v
            a["events"] += 1
            a["wins"] += f["place"] == 1
            a["pods"] += 0 < f["place"] <= 3
            if team:
                a["teams"].add(team)
            if v > a["best_k"]:  # their biggest run abroad, by the same points
                a["best"], a["best_k"], a["big"] = f["place"], v, f"{f['event']} ({f['date'][:4]})"
            a["usd"] += f["usd"] / 5  # a five-player share of the prize

    for (game, pid), rows in own.items():
        for f in rows:
            credit(game, pid, f, f["team"])
    for f in fin:
        for pid, start, end in stints.get((f["org"], f["game"]), []):
            if (f["game"], pid) in own or not (start <= f["date"] <= end):
                continue
            credit(f["game"], pid, f, "")
    out = []
    for a in acc.values():
        now_p = roster.get((a["game"], key(a["id"])))
        if now_p and STAFF.search(now_p.get("role") or ""):
            continue
        row = {k: a[k] for k in ("id", "game", "org", "events", "wins", "pods", "best", "titles", "big")}
        if now_p:  # show the team they're on today, or none
            row["org"] = now_p.get("org") or ""
            row["team"] = now_p.get("team") or ""
        else:
            row["team"] = a["team"]
        row["teams"] = len(a["teams"])
        row["pts"], row["abroad"], row["usd"] = round(a["pts"]), round(a["abroad"]), round(a["usd"])
        v = vby.get(key(a["id"])) if a["game"] == "valorant" else None
        if v:
            row.update({"rating": v["rating"], "maps": v["maps"], "acs": v["acs"], "kd": v["kd"]})
        out.append(row)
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

    r, *_ = elo(matches, "valorant", lambda m: 3, now)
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
            opp = next((v for v in sides.values() if v != team_k), None)
            strength = max(0.85, min(1.15, (r.get(opp, 1500) / 1500) ** 2))
            maps = max(1, p.get("maps", 1))
            a = agg.setdefault(p["name"], {"name": p["name"], "org": org, "team": p.get("team_name") or p.get("team") or "", "maps": 0, "sum": 0.0, "r": 0.0, "acs": 0.0, "kast": 0.0,
                                           "adr": 0.0, "k": 0, "d": 0, "fk": 0, "fd": 0, "abroad": 0, "last": 0})
            if m["time"] > a["last"]:
                a["last"], a["org"], a["team"] = m["time"], org, p.get("team_name") or p.get("team") or a["team"]
            score = 0.45 * p["r"] + 0.25 * p["acs"] / 220 + 0.15 * p["kast"] / 72 + 0.15 * p["adr"] / 140
            a["sum"] += score * strength * maps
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
        m0 = 10  # pull toward 1.0 until there are enough maps
        rating = (a["sum"] + 1.0 * m0) / (a["maps"] + m0)
        out.append({"name": a["name"], "org": a["org"], "team": a["team"] if not a["org"] else "", "maps": a["maps"], "abroad": a["abroad"], "rating": round(rating, 3),
                    "r": round(a["r"] / a["maps"], 2), "acs": round(a["acs"] / a["maps"]), "kast": round(a["kast"] / a["maps"]),
                    "adr": round(a["adr"] / a["maps"]), "kd": round(a["k"] / max(1, a["d"]), 2), "fkd": a["fk"] - a["fd"]})
    out.sort(key=lambda x: -x["rating"])
    return out[:120]


def intl(fin, matches, orgs, players, loc_by, ev_id, now):
    """India away from home: finishes at international events and results against foreign sides."""
    indian = {o["slug"] for o in orgs}
    away = [f for f in fin if abroad(f) and f["org"] in indian]
    games = {}
    for f in away:
        g = games.setdefault(f["game"], {"finishes": [], "record": {}, "totals": {"events": 0, "wins": 0, "podiums": 0, "usd": 0}})
        g["finishes"].append({k: f[k] for k in ("org", "date", "event", "place", "label", "tier", "usd", "scope")})
        t = g["totals"]
        t["events"] += 1
        t["wins"] += f["place"] == 1
        t["podiums"] += 0 < f["place"] <= 3
        t["usd"] += f["usd"]
    for m in matches:
        if not m.get("done") or m.get("ffa") or len(m.get("teams") or []) != 2:
            continue
        a, b = m["teams"]
        ia, ib = a.get("org") in indian, b.get("org") in indian
        if ia == ib or not (a.get("won") or b.get("won")) or not scope(m.get("event", "")):
            continue
        me = a if ia else b
        g = games.setdefault(m["game"], {"finishes": [], "record": {}, "totals": {"events": 0, "wins": 0, "podiums": 0, "usd": 0}})
        rec = g["record"].setdefault(me["org"], [0, 0])
        rec[0 if me.get("won") else 1] += 1
    for g in games.values():
        g["finishes"].sort(key=lambda f: f["date"], reverse=True)
        g["totals"]["usd"] = round(g["totals"]["usd"])
        w = sum(v[0] for v in g["record"].values())
        lo = sum(v[1] for v in g["record"].values())
        g["totals"]["w"], g["totals"]["l"] = w, lo
    stars = sorted((p for p in players if p["abroad"] >= 2), key=lambda p: -p["rating"])[:15]
    return {"at": int(now), "games": games, "players": {"valorant": stars}}


if __name__ == "__main__":
    # rebuild from the files on disk, e.g. after new player careers came in
    import deep
    build(load("orgs.json", []), lambda g, pg: deep.load(os.path.join(deep.TEAMDIR, deep.fid(g, pg) + ".json"), {}))
