"""Our own VLR export (the nightly valo-api run) as match rows and player numbers.

The export lives in site/data/vlr/: matches.json (Indian matches back to the history start),
scorecards/<id>.json, event-/leaderboard-<id>.json, rosters.json and index.json. It fills the
history and per-player stats so the Python side no longer scrapes VLR match pages for them.
"""
import glob
import json
import os

DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "site", "data", "vlr")


def _read(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def ready():
    return bool(_read(os.path.join(DIR, "index.json"), {}).get("ok"))


def _num(v):
    try:
        return float(str(v).replace("%", "").replace("+", "").strip())
    except (TypeError, ValueError):
        return 0.0


def card(vid):
    return _read(os.path.join(DIR, "scorecards", "%s.json" % vid), None)


def players(sc):
    """A scorecard's whole-match player rows, shaped like vlr.match_players()."""
    tags = {}
    for t in sc.get("teams") or []:
        if t.get("tag"):
            tags[t["tag"]] = t.get("name", "")
    played = [g for g in sc.get("maps") or [] if g.get("players")]
    maps = len(played) or 1
    out = []
    rows = sc.get("series_players") or []
    if not rows and len(played) == 1:
        rows = played[0]["players"]
    for p in rows:
        s = p.get("stats") or {}
        tag = p.get("team_tag") or ""
        out.append({"name": p.get("name", ""), "team": tag, "team_name": tags.get(tag, ""), "country": p.get("country"),
                    "maps": maps, "r": _num(s.get("rating2")), "acs": _num(s.get("acs")), "kast": _num(s.get("kast")),
                    "adr": _num(s.get("adr")), "k": int(_num(s.get("kills"))), "d": int(_num(s.get("deaths"))),
                    "fk": int(_num(s.get("first_kills") or s.get("fb"))), "fd": int(_num(s.get("first_deaths") or s.get("fd")))})
    return [p for p in out if p["name"]]


def rows(key):
    """Every exported match as one of our rows. key(name) gives the org slug of a team name or ''."""
    out = []
    for m in _read(os.path.join(DIR, "matches.json"), []):
        if not m.get("starts_at") or len(m.get("teams") or []) != 2:
            continue
        done = m.get("status") == "completed"
        live = m.get("status") == "live"
        sc = card(m["id"]) if done else None
        a, b = m["teams"]
        sa, sb = a.get("score"), b.get("score")
        won = [done and sa is not None and sb is not None and sa > sb, done and sa is not None and sb is not None and sb > sa]
        maps = []
        for g in (sc or {}).get("maps") or []:
            s = [x.get("score") for x in g.get("scores") or []]
            if len(s) == 2 and all(str(v or "").isdigit() for v in s):
                maps.append({"map": g.get("map", ""), "score": [int(s[0]), int(s[1])]})
        out.append({"time": int(m["starts_at"]), "done": done, "live": live, "game": "valorant", "format": "",
                    "event": m.get("event", ""), "stage": m.get("stage") or "", "event_url": "", "vlr": m["id"],
                    "source": "vlr", "maps": maps,
                    "teams": [{"name": t["name"], "short": t.get("tag") or t["name"], "org": key(t["name"]),
                               "score": "" if t.get("score") is None else str(t["score"]), "won": w}
                              for t, w in zip((a, b), won)]})
    return out


def add(found, key):
    """Our export's rows that the live VLR read doesn't already have (by VLR id)."""
    have = {m.get("vlr") for m in found}
    return found + [r for r in rows(key) if r["vlr"] not in have]


def leaderboards():
    return {os.path.basename(f)[12:-5]: _read(f, {}) for f in glob.glob(os.path.join(DIR, "leaderboard-*.json"))}
