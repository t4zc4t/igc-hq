"""VLR.gg for Valorant: Indian teams, their fixtures, results and maps.

VLR has no API, so this reads its pages (robots.txt allows them, /search is left alone)
one request a second. Live scores and full match stats come from the site's own
/api/valo function instead, which reads VLR when someone is looking.
"""
import datetime as dt
import html
import json
import os
import re
import time
import urllib.request
from zoneinfo import ZoneInfo

BASE = "https://www.vlr.gg"
UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140 Safari/537.36"
# VLR prints list times in the visitor's own zone (worked out from the IP), while the
# data-utc-ts stamp on a match page is always US Eastern; one match page tells us the gap
STAMP_TZ = ZoneInfo("America/New_York")
_last = [0.0]
_gap = []


def page(path):
    wait = 1.0 - (time.time() - _last[0])
    if wait > 0:
        time.sleep(wait)
    req = urllib.request.Request(BASE + path, headers={"User-Agent": UA, "Accept": "text/html"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.read().decode("utf-8", "replace")
    finally:
        _last[0] = time.time()


def text(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", " ", s or ""))).strip()


def norm(s):
    return re.sub(r"[^a-z0-9]", "", (s or "").lower())


def indian_teams():
    """Every Indian team on VLR's Asia-Pacific and Game Changers rankings: {id: name}."""
    out = {}
    for region in ("asia-pacific", "gc"):
        s = page("/rankings/" + region)
        for m in re.finditer(r'href="/team/(\d+)/[^"]+" class="rank-item-team.*?alt="([^"]*)".*?rank-item-team-country">([^<]+)<', s, re.S):
            if m.group(3).strip() == "India":
                out[int(m.group(1))] = html.unescape(m.group(2)).strip()
    return out


def list_time(day, clock):
    """'Wed, December 16, 2026' or '2026/11/29' plus '2:00 AM' as wall clock read as if UTC; real() fixes the zone."""
    day = re.sub(r"\s*Today|\s*Yesterday", "", day).strip()
    for fmt in ("%a, %B %d, %Y", "%Y/%m/%d"):
        try:
            d = dt.datetime.strptime(day, fmt)
            break
        except ValueError:
            continue
    else:
        return 0
    try:
        t = dt.datetime.strptime(clock.strip().upper(), "%I:%M %p")
        d = d.replace(hour=t.hour, minute=t.minute)
    except ValueError:
        pass  # TBD time
    return int(d.replace(tzinfo=dt.timezone.utc).timestamp())


def stamp(s):
    m = re.search(r'data-utc-ts="(\d{4}-\d\d-\d\d \d\d:\d\d):\d\d"', s)
    return int(dt.datetime.strptime(m.group(1), "%Y-%m-%d %H:%M").replace(tzinfo=STAMP_TZ).timestamp()) if m else 0


def gap(vid, wall):
    """How far VLR's list clock is from UTC for us, from one match whose list time we know."""
    if not _gap:
        true = stamp(page("/%d" % vid))
        if not true:
            raise ValueError("no stamp on match %d" % vid)
        _gap.append(round((wall - true) / 900) * 900)
    return _gap[0]


def schedule(path):
    """Rows of /matches (upcoming and live) or /matches/results."""
    s = page(path)
    out = []
    for part in re.split(r'<div class="wf-label mod-large">', s)[1:]:
        day = text(part.split("</div>", 1)[0])
        for a in re.finditer(r'<a href="/(\d+)/[^"]*" class="wf-module-item match-item(.*?)</a>', part, re.S):
            b = a.group(2)
            names = [text(x) for x in re.findall(r'match-item-vs-team-name">(.*?)</div>\s*</div>', b, re.S)]
            scores = [text(x) for x in re.findall(r'match-item-vs-team-score[^>]*>(.*?)</div>', b, re.S)]
            wins = re.findall(r'class="match-item-vs-team ([^"]*)"', b)
            status = text((re.findall(r'ml-status">(.*?)</div>', b, re.S) or [""])[0]).lower()
            ev = re.search(r'match-item-event text-of">\s*<div class="match-item-event-series text-of">(.*?)</div>(.*?)</div>', b, re.S)
            if len(names) != 2:
                continue
            clock = text((re.findall(r'match-item-time">(.*?)</div>', b, re.S) or [""])[0])
            out.append({"vlr": int(a.group(1)), "wall": list_time(day, clock), "tbd": not re.match(r"\d", clock),
                        "status": status, "names": names, "scores": [x if x not in ("–", "-") else "" for x in scores],
                        "won": ["mod-winner" in w for w in wins] or [False, False],
                        "stage": text(ev.group(1)) if ev else "", "event": text(ev.group(2)) if ev else ""})
    return out


def team_results(tid):
    """Last ~50 matches on a team's VLR page, with each map's score."""
    s = page("/team/matches/%d/x/" % tid)
    out = []
    for a in re.finditer(r'<a href="/(\d+)/[^"]*" class="wf-card fc-flex m-item">(.*?)</a>\s*<div class="m-item-games[^"]*"(.*?)(?=<div>\s*<a href="/\d+/|<div class="action-container|$)', s, re.S):
        b, games = a.group(2), a.group(3)
        ev = re.search(r'm-item-event[^>]*>(.*?)</div>(.*?)</div>', b, re.S)
        names = [text(x) for x in re.findall(r'm-item-team-name">(.*?)</span>', b, re.S)]
        tags = [text(x) for x in re.findall(r'm-item-team-tag">(.*?)</span>', b, re.S)]
        res = re.search(r'm-item-result([^"]*)"[^>]*>(.*?)</div>\s*</div>|m-item-result([^"]*)"[^>]*>(.*?)<i', b, re.S)
        cls = (res.group(1) or res.group(3) or "") if res else ""
        nums = re.findall(r"<span>(\d+)</span>", (res.group(2) or res.group(4) or "") if res else "")
        when = re.search(r'm-item-date">\s*<div>\s*([\d/]+)\s*</div>\s*([^<]+)<', b)
        if len(names) != 2:
            continue
        maps = []
        for g in re.finditer(r'class="map">(.*?)</div>\s*<div class="score">(.*?)</div>', games, re.S):
            sc = re.findall(r"\d+", text(g.group(2)))
            if len(sc) == 2:
                maps.append({"map": text(g.group(1)), "score": [int(sc[0]), int(sc[1])]})
        out.append({"vlr": int(a.group(1)), "wall": list_time(when.group(1), when.group(2)) if when else 0,
                    "done": len(nums) == 2, "names": names, "tags": tags + [""] * (2 - len(tags)),
                    "scores": nums if len(nums) == 2 else ["", ""], "win": "mod-win" in cls,
                    "event": text(ev.group(1)) if ev else "", "stage": text(ev.group(2)) if ev else "", "maps": maps})
    return out


def upcoming_events(teams):
    """VLR events starting soon or running now with an Indian team in them. teams: {name: vlr id}."""
    s = page("/events/?tier=all")
    by_id = {tid: name for name, tid in teams.items()}
    try:
        first = {}
        got = schedule("/matches")
        timed = [r for r in got if not r["tbd"]]
        off = gap(timed[0]["vlr"], timed[0]["wall"]) if timed else 0
        for r in got:
            t = r["wall"] - off
            first[r["event"]] = min(first.get(r["event"], t), t)
    except Exception:
        first = {}
    out, looked = [], 0
    for m in re.finditer(r'href="/event/(\d+)/[^"]*"[^>]*>.*?event-item-title">(.*?)</div>.*?item-status mod-(upcoming|ongoing)', s, re.S):
        eid, name, state = int(m.group(1)), text(m.group(2)), m.group(3)
        looked += 1
        if looked > 25:
            break
        e = page("/event/%d/x" % eid)
        ours = sorted({by_id[int(x)] for x in re.findall(r'href="/team/(\d+)/', e) if int(x) in by_id})
        if not ours:
            continue
        dates = text((re.findall(r'Dates\s*</div>\s*<div class="value"[^>]*>(.*?)</div>', e, re.S) or [""])[0])
        start = first.get(name, 0)
        if not start:
            d = re.match(r"(\w{3}) (\d+)\D.*?(\d{4})", dates)
            if d:
                start = int(dt.datetime.strptime(" ".join(d.groups()), "%b %d %Y").replace(tzinfo=ZoneInfo("Asia/Kolkata")).timestamp())
        out.append({"vlr": eid, "name": name, "state": state, "dates": dates, "start": start, "teams": ours})
    return out


def rows(orgs, key):
    """Our match rows for Valorant from VLR. key(name) gives the org slug of a team name or ''."""
    teams = indian_teams()
    out = {}
    real = lambda r: r["wall"] - gap(r["vlr"], r["wall"])
    for tid, name in teams.items():
        try:
            got = team_results(tid)
        except Exception as e:  # one team's page failing shouldn't cost the rest
            print("vlr team failed", name, e)
            continue
        for r in got:
            if r["vlr"] in out or not r["done"] or not r["wall"]:
                continue
            r["time"] = real(r)
            if r["time"] < time.time() - 400 * 86400:
                continue
            a, b = r["names"]
            out[r["vlr"]] = {"time": r["time"], "done": True, "live": False, "game": "valorant",
                             "format": "", "event": r["event"], "stage": r["stage"],
                             "event_url": "", "vlr": r["vlr"], "source": "vlr",
                             "maps": [{"map": m["map"], "score": m["score"]} for m in r["maps"]],
                             "teams": [{"name": a, "short": r["tags"][0] or a, "org": key(a), "score": r["scores"][0], "won": r["win"]},
                                       {"name": b, "short": r["tags"][1] or b, "org": key(b), "score": r["scores"][1], "won": not r["win"]}]}
    names = {norm(n) for n in teams.values()}
    for path in ("/matches", "/matches/results"):
        try:
            for r in schedule(path):
                if r["vlr"] in out or not ({norm(n) for n in r["names"]} & names):
                    continue
                r["time"] = real(r)
                done = r["status"] == "completed" or "results" in path
                live = r["status"] == "live"
                out[r["vlr"]] = {"time": r["time"], "done": done, "live": live, "game": "valorant", "format": "",
                                 "event": r["event"], "stage": r["stage"], "event_url": "", "vlr": r["vlr"], "source": "vlr",
                                 "teams": [{"name": n, "short": n, "org": key(n), "score": s if (done or live) else "", "won": w and done}
                                           for n, s, w in zip(r["names"], r["scores"] + ["", ""], r["won"] + [False, False])]}
        except Exception as e:
            print("vlr schedule failed", path, e)
    return list(out.values()), teams


def merge(liquipedia, vlr):
    """Valorant: VLR's row wins where both have the match (fresher, has maps); Liquipedia keeps the rest."""
    def sig(m):
        return frozenset(norm(x["name"]) for x in m["teams"])
    by = {}
    for m in vlr:
        by.setdefault(sig(m), []).append(m)
    out = []
    for m in liquipedia:
        if m["game"] == "valorant" and not m.get("ffa"):
            same = [v for v in by.get(sig(m), []) if abs(v["time"] - m["time"]) < 6 * 3600]
            if same:
                v = same[0]
                for x, y in zip(sorted(v["teams"], key=lambda t: norm(t["name"])), sorted(m["teams"], key=lambda t: norm(t["name"]))):
                    x["org"] = x["org"] or y["org"]
                v["event_url"] = m.get("event_url", "")
                v["event"] = m.get("event") or v["event"]
                continue
        out.append(m)
    out += vlr
    out.sort(key=lambda m: m["time"])
    return out


def _side(cell):
    m = re.search(r'<span class="side mod-both[^"]*">(.*?)</span>', cell or "", re.S)
    return text(m.group(1)) if m else ""


def _num(v):
    try:
        return float(re.sub(r"[^0-9.\-]", "", v) or 0)
    except ValueError:
        return 0.0


def match_players(vid):
    """Each player's numbers over the whole match (VLR's 'all maps' table), plus how many maps were played."""
    s = page("/%d" % vid)
    maps = len([g for g in re.findall(r'class="vm-stats-game(?: [^"]*)?"\s*data-game-id="([^"]+)"', s) if g != "all"]) or 1
    at = re.search(r'class="vm-stats-game(?: [^"]*)?"\s*data-game-id="all"', s)
    block = re.split(r'class="vm-stats-game(?: [^"]*)?"\s*data-game-id=', s[at.end():], maxsplit=1)[0] if at else ""
    head = s[s.find("match-header-super"):s.find("vm-stats-container")]
    names = [text(x) for x in re.findall(r'class="match-header-link wf-link-hover mod-\d"\s+href="/team/\d+/[^"]*".*?wf-title-med[^>]*>(.*?)</div>', head, re.S)]
    tags = []
    out = []
    for row in block.split('<div class="ovw-row">')[1:]:
        name = text((re.findall(r'ovw-player-name[^>]*>(.*?)</div>', row, re.S) or [""])[0])
        if not name:
            continue

        def col(c):
            m = re.search(r'data-col="%s">(.*?)</span></span>' % c, row, re.S)
            return _num(_side(m.group(1) + "</span>")) if m else 0.0
        kda = [text(x) for x in re.findall(r'<span class="side mod-both[^"]*">(.*?)</span>',
                                           (re.findall(r'stats-sq mod-kda">(.*?)</span>\s*</div>', row, re.S) or [""])[0], re.S)]
        kda = [_num(x) for x in kda] + [0, 0, 0]
        tag = text((re.findall(r'ovw-player-tag[^>]*>(.*?)</div>', row, re.S) or [""])[0])
        if tag not in tags:
            tags.append(tag)
        out.append({"name": name, "team": tag, "team_name": names[tags.index(tag)] if tags.index(tag) < len(names) else "",
                    "maps": maps, "r": col("rating2"), "acs": col("acs"), "kast": col("kast"), "adr": col("adr"),
                    "k": int(kda[0]), "d": int(kda[1]), "fk": int(col("fb")), "fd": int(col("fd"))})
    return out
