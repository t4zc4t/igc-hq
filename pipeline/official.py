"""Official rankings only: Krafton India Esports for BGMI, VLR for Valorant, Valve's regional standings for CS2.

Each source is read as it is published; nothing here scores teams on its own. A source that
fails keeps its last copy, so one bad read never empties a title.
"""
import datetime as dt
import html
import json
import os
import re
import sys
import time
import urllib.request

sys.path.insert(0, os.path.dirname(__file__))
import wiki  # noqa: E402

DATA = os.path.join(os.path.dirname(__file__), "..", "site", "data")
UA = "IGCHQ/1.0 (+https://igc-hq.pages.dev/bot)"
KIE = "https://api.v1.kraftonindiaesports.com/v1/leaderboard/"
VRS = "https://api.github.com/repos/ValveSoftware/counter-strike_regional_standings/"
# sponsor names in front of a team name ("iQOO SOUL") don't change who the team is
SPONSOR = re.compile(r"^(iqoo|realme|oneplus|lenovo|legion|tecno|vivo|oppo|asus|rog)\s+", re.I)


def fetch(url, accept="application/json"):
    head = {"User-Agent": UA, "Accept": accept}
    # GitHub's API turns shared runner addresses away without the job's own token
    if url.startswith("https://api.github.com/") and os.environ.get("GITHUB_TOKEN"):
        head["Authorization"] = "Bearer " + os.environ["GITHUB_TOKEN"]
    req = urllib.request.Request(url, headers=head)
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "replace")


def read(name, default):
    try:
        with open(os.path.join(DATA, name), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def org_index(orgs, game):
    """Name, short tag and squad name of every org in a title, as core names."""
    idx = {}
    for o in orgs:
        if game not in o.get("games", []):
            continue
        names = [o["name"], o.get("short") or ""] + [t["name"] for t in o["teams"] if t["game"] == game]
        for n in names:
            if n:
                idx.setdefault(wiki.core(n), o["slug"])
    return idx


def org_of(idx, *names):
    for n in names:
        if not n:
            continue
        k = wiki.core(SPONSOR.sub("", n.strip()))
        if k in idx:
            return idx[k]
    return ""


def kie(kind, limit=50, cap=400):
    rows, page = [], 1
    while len(rows) < cap:
        d = json.loads(fetch(f"{KIE}{kind}/paginated?page={page}&limit={limit}"))
        rows += d.get("leaderboard") or []
        pg = d.get("pagination") or {}
        if not pg.get("hasNextPage") or not d.get("leaderboard"):
            break
        page += 1
        time.sleep(1)
    return rows[:cap]


def roster_ids(game):
    """Players we follow in a title, by org: Krafton prints sponsor tags in front of names (iQOOSoulLeGIT)."""
    try:
        with open(os.path.join(DATA, "players.json"), encoding="utf-8") as f:
            players = json.load(f)
    except (OSError, ValueError):
        return {}
    out = {}
    for x in players:
        if x.get("game") == game:
            out.setdefault(x.get("org") or "", []).append(x["id"])
    return out


def _core(v):
    """Letters and digits only, no trailing number, no doubled letters (MAFIAA, JONATHAN16)."""
    v = re.sub(r"[^a-z0-9]", "", v.lower())
    v = re.sub(r"\d+$", "", v) or v
    return re.sub(r"(.)\1+", r"\1", v)


def our_id(name, org, rosters):
    """The roster id inside a ranked name, longest first, on the same org, else on any team."""
    low = _core(name)
    for pool in (rosters.get(org or "", []), [i for ids in rosters.values() for i in ids]):
        hits = [i for i in pool if len(_core(i)) >= 3 and (low.endswith(_core(i)) or (pool is not None and _core(i) in low and len(_core(i)) >= 5))]
        if hits:
            return max(hits, key=lambda i: len(_core(i)))
    return ""


def bgmi(orgs):
    idx = org_index(orgs, "bgmi")
    teams = [{"rank": r["rank"], "name": r["teamName"].strip(), "tag": r.get("teamShortName") or "",
              "org": org_of(idx, r["teamName"], r.get("teamShortName")),
              # the decayed total is what Krafton ranks by and shows as global points
              "pts": r.get("totalDecayPoints") or r.get("currentGlobalPoints") or 0,
              "wwcd": r.get("wwcd") or 0, "years": r.get("yearlyGlobalPoints") or {},
              "active": (r.get("status") or "").lower() == "active"} for r in kie("teams")]
    rosters = roster_ids("bgmi")
    players = [{"rank": r["rank"], "name": r["playerName"].strip(), "team": (r.get("teamName") or "").strip(),
                "org": org_of(idx, r.get("teamName"), r.get("teamShortName")),
                "pts": r.get("totalDecayPoints") or r.get("currentGlobalPoints") or 0,
                "finishes": r.get("totalFinishes") or 0} for r in kie("players", cap=300)]
    for x in players:
        x["id"] = our_id(x["name"], x["org"], rosters)
    return {"source": "Krafton India Esports", "url": "https://kraftonindiaesports.com/rankings/allTeams",
            "teams": teams, "players": players}


def valorant(orgs):
    idx = org_index(orgs, "valorant")
    s = fetch("https://www.vlr.gg/rankings/asia-pacific", "text/html")
    teams = []
    for block in s.split('class="rank-item wf-card')[1:]:
        country = re.search(r'rank-item-team-country">([^<]+)<', block)
        if not country or country.group(1).strip() != "India":
            continue
        rank = re.search(r'rank-item-rank-num">\s*(\d+)', block)
        team = re.search(r'href="/team/(\d+)/[^"]*" class="rank-item-team[^"]*">.*?alt="([^"]*)"', block, re.S)
        rating = re.search(r'rank-item-rating">\s*([\d.]+)', block)
        record = re.search(r'rank-item-record">\s*([^<]+)<', block)
        money = re.search(r'rank-item-earnings[^"]*">\s*([^<]+)<', block)
        if not (rank and team):
            continue
        name = html.unescape(team.group(2)).strip()
        teams.append({"rank": int(rank.group(1)), "name": name, "vlr": int(team.group(1)), "org": org_of(idx, name),
                      "pts": int(float(rating.group(1))) if rating else 0,
                      "record": re.sub(r"\s+", "", record.group(1)).replace("–", "-") if record else "",
                      "prize": money.group(1).strip() if money else ""})
    # players: VLR's own rating from the scorecards we already keep, averaged over their maps
    rt = read("ratings.json", {})
    players = [{"name": p["name"], "org": p.get("org") or "", "team": p.get("team") or "", "maps": p["maps"], "r": p["r"],
                "acs": p["acs"], "kd": p["kd"], "kast": p["kast"], "adr": p["adr"]}
               for p in (rt.get("players") or {}).get("valorant", []) if p.get("maps", 0) >= 10]
    players.sort(key=lambda p: -p["r"])
    for i, p in enumerate(players):
        p["rank"] = i + 1
    return {"source": "VLR.gg", "url": "https://www.vlr.gg/rankings/asia-pacific", "region": "Asia-Pacific",
            "teams": teams, "players": players[:60]}


def cs2(orgs):
    idx = org_index(orgs, "cs2")
    # the newest dated Asia file under live/<year>/, else the one at the top of the repo
    path = "standings_asia.md"
    try:
        years = sorted(x["name"] for x in json.loads(fetch(VRS + "contents/live")) if x["type"] == "dir")
        files = sorted(x["path"] for x in json.loads(fetch(VRS + "contents/live/" + years[-1])) if "asia" in x["name"] and x["name"].endswith(".md"))
        path = files[-1] if files else path
    except Exception as e:  # the folder layout is Valve's to change
        print("vrs folder read failed:", e)
    md = fetch("https://raw.githubusercontent.com/ValveSoftware/counter-strike_regional_standings/main/" + path, "text/plain")
    date = re.search(r"(\d{4})_(\d\d)_(\d\d)", path)
    teams = []
    for line in md.splitlines():
        cells = [c.strip() for c in line.strip().strip("|").split("|")]
        if len(cells) < 3 or not cells[0].isdigit():
            continue
        name = re.sub(r"[*_`]", "", cells[2]).strip()
        teams.append({"rank": int(cells[0]), "name": name, "pts": int(float(cells[1] or 0)), "org": org_of(idx, name)})
    # Asia runs long; keep the top 30 plus every Indian team further down
    keep = [t for t in teams if t["rank"] <= 30 or t["org"]]
    print("vrs", path, len(teams), "rows, Indian:", [t["name"] for t in teams if t["org"]])
    return {"source": "Valve Regional Standings", "url": "https://github.com/ValveSoftware/counter-strike_regional_standings",
            "region": "Asia", "date": "-".join(date.groups()) if date else "", "teams": keep, "players": []}


def main():
    orgs = read("orgs.json", [])
    old = read("rankings.json", {})
    out = {"updated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%MZ")}
    for game, fn in (("bgmi", bgmi), ("valorant", valorant), ("cs2", cs2)):
        try:
            got = fn(orgs)
            if not got["teams"]:
                raise ValueError("no rows")
            out[game] = got
            print(game, len(got["teams"]), "teams,", len(got["players"]), "players,", sum(1 for t in got["teams"] if t["org"]), "teams matched")
        except Exception as e:
            print(game, "kept last copy:", e)
            if game in old:
                out[game] = old[game]
    with open(os.path.join(DATA, "rankings.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, separators=(",", ":"))
    return 0 if any(g in out for g in ("bgmi", "valorant", "cs2")) else 1


if __name__ == "__main__":
    sys.exit(main())
