"""PandaScore's free plan as a second match feed for the PC and big-league titles.

Fills in live scores and fixtures Liquipedia hasn't got yet. Needs PANDASCORE_TOKEN
(a GitHub secret); without it this does nothing. Free plan: 1000 requests an hour.
"""
import datetime as dt
import json
import os
import re
import time
import urllib.parse
import urllib.request

API = "https://api.pandascore.co"
# our title id -> PandaScore videogame slug
GAMES = {"cs2": "csgo", "valorant": "valorant", "mlbb": "mlbb", "dota2": "dota2", "rl": "rl", "fc": "fifa"}
IDS = os.path.join(os.path.dirname(__file__), "..", "site", "data", "panda-teams.json")


def get(path, params):
    token = os.environ.get("PANDASCORE_TOKEN", "")
    url = API + path + "?" + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + token, "Accept": "application/json",
                                               "User-Agent": "IGCHQ/1.0 (https://igc-hq.pages.dev)"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 2:
                time.sleep(30 * (attempt + 1))
                continue
            raise


def norm(s):
    return re.sub(r"[^a-z0-9]", "", (s or "").lower().replace("esports", "").replace("gaming", ""))


def team_ids(orgs, today):
    """PandaScore id for each live squad in the titles it covers, looked up once a month."""
    try:
        with open(IDS, encoding="utf-8") as f:
            cache = json.load(f)
    except (OSError, ValueError):
        cache = {}
    stale = (today - dt.timedelta(days=30)).isoformat()
    for o in orgs:
        for s in o["teams"]:
            slug = GAMES.get(s["game"])
            if not slug or s.get("disbanded"):
                continue
            k = s["game"] + ":" + s["name"]
            if k in cache and cache[k]["at"] >= stale:
                continue
            found = get("/" + slug + "/teams", {"search[name]": s["name"], "per_page": 20})
            # same name, and Indian when PandaScore knows the country
            pick = [t for t in found if norm(t["name"]) == norm(s["name"])]
            pick.sort(key=lambda t: t.get("location") != "IN")
            cache[k] = {"id": pick[0]["id"] if pick else 0, "org": o["slug"], "at": today.isoformat()}
    with open(IDS, "w", encoding="utf-8", newline="\n") as f:
        json.dump(cache, f, indent=1, sort_keys=True, ensure_ascii=False)
    return cache


def stamp(iso):
    return int(dt.datetime.fromisoformat(iso.replace("Z", "+00:00")).timestamp())


def row(m, game, org_of):
    opps = [o["opponent"] for o in m.get("opponents", []) if o.get("opponent")]
    if len(opps) != 2 or not (m.get("begin_at") or m.get("scheduled_at")):
        return None
    score = {r["team_id"]: r["score"] for r in m.get("results", [])}
    done = m["status"] in ("finished", "canceled")
    teams = []
    for t in opps:
        teams.append({"name": t["name"], "short": t.get("acronym") or t["name"], "org": org_of.get(t["id"], ""),
                      "score": str(score.get(t["id"], "")) if m["status"] != "not_started" else "",
                      "won": m.get("winner_id") == t["id"]})
    league = (m.get("league") or {}).get("name", "")
    serie = (m.get("serie") or {}).get("full_name", "")
    return {"time": stamp(m.get("begin_at") or m["scheduled_at"]), "done": done, "game": game,
            "live": m["status"] == "running", "format": "Bo%d" % m["number_of_games"] if m.get("number_of_games") else "",
            "event": (league + " " + serie).strip(), "event_url": "", "teams": teams, "source": "pandascore"}


def matches(orgs, today):
    """Upcoming, live and last month's matches of Indian squads, per covered title."""
    if not os.environ.get("PANDASCORE_TOKEN"):
        return []
    cache = team_ids(orgs, today)
    out = []
    since = (today - dt.timedelta(days=30)).isoformat()
    for game, slug in GAMES.items():
        ids = {v["id"]: v["org"] for k, v in cache.items() if k.startswith(game + ":") and v["id"]}
        if not ids:
            continue
        keys = sorted(ids)
        for i in range(0, len(keys), 50):
            chunk = ",".join(str(k) for k in keys[i:i + 50])
            for kind, extra in (("upcoming", {"sort": "begin_at"}), ("running", {}),
                                ("past", {"sort": "-begin_at", "range[begin_at]": since + "," + today.isoformat() + "T23:59:59Z"})):
                got = get("/" + slug + "/matches/" + kind, dict({"filter[opponent_id]": chunk, "per_page": 100}, **extra))
                out += [r for r in (row(m, game, ids) for m in got) if r]
    return out


def merge(liquipedia, panda):
    """Liquipedia rows stay; PandaScore adds matches it lacks and fresher scores for ones both have."""
    def sig(m):
        return (m["game"], frozenset(x["name"].lower() for x in m["teams"]))
    by = {}
    for m in liquipedia:
        if not m.get("ffa"):
            by.setdefault(sig(m), []).append(m)
    out = list(liquipedia)
    for p in panda:
        same = [m for m in by.get(sig(p), []) if abs(m["time"] - p["time"]) < 6 * 3600]
        if not same:
            out.append(p)
            continue
        m = same[0]
        if p.get("live") or (p["done"] and not m["done"]):
            names = {x["name"].lower(): x for x in p["teams"]}
            for x in m["teams"]:
                y = names.get(x["name"].lower())
                if y:
                    x["score"], x["won"] = y["score"], y["won"]
            m["done"] = p["done"]
            m["live"] = p.get("live", False)
    out.sort(key=lambda m: m["time"])
    return out
