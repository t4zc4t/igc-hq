"""Our own copies of tournament and team pages, refreshed a few at a time.

Tournaments: India events plus every event an Indian team is playing now or soon.
Teams: every active Indian team page, oldest copy first.
"""
import datetime as dt
import json
import os
import re
import time

import lp
import scrape
import wiki

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "site", "data")
TDIR = os.path.join(DATA, "t")
TEAMDIR = os.path.join(DATA, "teams")
SKIP = {"Country Representation", "Broadcast Talents", "Streams", "Game Statistics", "Talents",
        "Broadcast", "References", "Statistics", "Hero Statistics"}
REF = re.compile(r"\s*\[\s*\d+\s*\]")


def fid(game, page):
    return game + "--" + re.sub(r"[^a-z0-9]+", "-", page.lower()).strip("-")


def load(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def save(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    new = json.dumps(data, ensure_ascii=False, separators=(",", ":"), sort_keys=True) + "\n"
    try:
        with open(path, encoding="utf-8") as f:
            if f.read() == new:
                return
    except OSError:
        pass
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(new)


def clean(parts, keys):
    """Drop noise, strip footnote marks, tag cells with our org slugs."""
    out = []
    for p in parts:
        if p["title"] in SKIP or (p["kind"] in ("table", "prize") and not p["heads"]):
            continue
        if p["kind"] in ("table", "prize"):
            rows = []
            for r in p["rows"]:
                if not any(c["v"] for c in r):
                    continue
                for c in r:
                    c["v"] = REF.sub("", c["v"]).strip()
                    if c.get("page"):
                        c["page"] = c["page"].replace(" (page does not exist)", "")
                    if c.get("team"):
                        c["v"] = c["team"]
                        org = keys.get(wiki.key(c["team"]))
                        if org:
                            c["org"] = org
                rows.append(r)
            p["rows"] = rows
            if not rows:
                continue
        elif p["kind"] == "br":
            for r in p["rows"]:
                org = keys.get(wiki.key(r["team"]))
                if org:
                    r["org"] = org
        elif p["kind"] == "bracket":
            for g in p["games"]:
                for s in g:
                    org = keys.get(wiki.key(s["team"]))
                    if org:
                        s["org"] = org
        out.append(p)
    return out


# ----- tournaments -----

def candidates(events, matches, today):
    """(game, page, state) for every event worth a copy, most urgent first."""
    soon = today + dt.timedelta(days=21)
    recent = today - dt.timedelta(days=30)
    want = {}
    for e in events:
        page = e["url"].split("liquipedia.net/", 1)[-1].split("/", 1)[-1]
        start = e.get("start") or ""
        end = e.get("end") or start
        if not e.get("india") and not e.get("orgs"):
            continue
        if e["state"] == "ongoing" or (e["state"] == "upcoming" and start <= soon.isoformat()) \
                or (e["state"] == "completed" and end >= recent.isoformat()):
            want[(e["game"], page)] = e["state"]
    now = time.time()
    for m in matches:
        if not m.get("event_url") or not (now - 30 * 86400 < m["time"] < now + 21 * 86400):
            continue
        page = m["event_url"].split("#")[0].split("liquipedia.net/", 1)[-1].split("/", 1)[-1]
        state = "ongoing" if not m["done"] and m["time"] < now + 2 * 86400 else ("upcoming" if not m["done"] else "ongoing")
        key = (m["game"], page)
        if want.get(key) != "ongoing":
            want[key] = state
    rank = {"ongoing": 0, "upcoming": 1, "completed": 2}
    return sorted(want.items(), key=lambda kv: rank.get(kv[1], 3))


def tournaments(titles, events, matches, keys_by_game, today, budget):
    wikis = {t["id"]: t["wiki"] for t in titles}
    index = {x["id"]: x for x in load(os.path.join(DATA, "tournaments.json"), [])}
    want = candidates(events, matches, today)
    now = time.time()
    due = []
    for (game, page), state in want:
        old = index.get(fid(game, page), {})
        age = now - old.get("fetched", 0)
        if age > (2.5 * 3600 if state == "ongoing" else 20 * 3600):
            due.append((game, page, state))
    # infoboxes are cheap, read them for everything due in one go per wiki
    boxes = {}
    for game in {g for g, _, _ in due[:budget]}:
        pages = [p.replace("_", " ") for g, p, _ in due[:budget] if g == game]
        boxes[game] = lp.wikitext(wikis[game], pages)
    for game, page, state in due[:budget]:
        try:
            html = lp.render_page(wikis[game], page)
        except Exception as e:  # one bad page shouldn't stop the rest
            print("skip", game, page, e, flush=True)
            continue
        if not html:
            continue
        got = scrape.page(html)
        box = wiki.templates(boxes.get(game, {}).get(page.replace("_", " "), ""), "Infobox league")
        b = box[0] if box else {}
        parts = page.replace("_", " ").split("/")
        name = wiki.plain(b.get("tickername") or b.get("name")) or parts[-1]
        full = wiki.plain(b.get("name"))
        if not full or (len(parts) > 1 and full.lower() == parts[-1].lower()):
            # stage pages carry no infobox name: "Call of Duty Mobile World Championship 2026 · Group Stage"
            full = " ".join(p for p in parts[:-1] if not p.isdigit() or True) + " · " + parts[-1] if len(parts) > 1 else parts[0]
            name = full
        keys = keys_by_game.get(game, {})
        teams = []
        for c in got["teams"]:
            c["org"] = keys.get(wiki.key(c["team"]), "")
            teams.append(c)
        doc = {
            "id": fid(game, page), "game": game, "page": page.replace("_", " "),
            "url": "https://liquipedia.net/{}/{}".format(wikis[game], page.replace(" ", "_")),
            "name": name, "full": full, "state": state,
            "start": wiki.plain(b.get("sdate") or b.get("startdate"))[:10],
            "end": wiki.plain(b.get("edate") or b.get("enddate"))[:10],
            "tier": wiki.plain(b.get("liquipediatier")), "prize": re.sub(r"[^0-9.]", "", wiki.plain(b.get("prizepoolusd"))),
            "prize_local": wiki.plain(b.get("localcurrency")) and wiki.plain(b.get("prizepool")),
            "currency": wiki.plain(b.get("localcurrency")).upper(),
            "location": wiki.plain(b.get("city") or b.get("location") or b.get("country")),
            "organizer": wiki.plain(b.get("organizer")), "format": wiki.plain(b.get("format"))[:120],
            "teams": teams, "sections": clean(got["sections"], keys), "fetched": int(time.time()),
        }
        save(os.path.join(TDIR, doc["id"] + ".json"), doc)
        orgs = ({t["org"] for t in teams if t["org"]} |
                      {c.get("org") for s in doc["sections"] for r in s.get("rows", []) if isinstance(r, list) for c in r if c.get("org")} |
                      {r.get("org") for s in doc["sections"] if s["kind"] == "br" for r in s["rows"] if r.get("org")} |
                      {s.get("org") for p in doc["sections"] if p["kind"] == "bracket" for g in p["games"] for s in g})
        orgs.discard(None)
        index[doc["id"]] = {k: doc[k] for k in ("id", "game", "name", "full", "state", "start", "end", "tier", "prize", "location", "fetched")}
        listed = next((e.get("orgs", []) for e in events if fid(e["game"], e["url"].split("liquipedia.net/", 1)[-1].split("/", 1)[-1]) == doc["id"]), [])
        index[doc["id"]]["orgs"] = sorted({o for o in orgs if o} | set(listed))
        index[doc["id"]]["teams"] = len(teams)
        print("tournament", doc["id"], len(doc["sections"]), "parts", flush=True)
    # stage pages have no infobox dates, they take their event's
    for k, x in index.items():
        if not x.get("start"):
            parent = max((p for p in index.values() if p is not x and k.startswith(p["id"] + "-") and p.get("start")),
                         key=lambda p: len(p["id"]), default=None)
            if parent:
                x["start"], x["end"] = parent["start"], parent.get("end", "")
    # still nothing: the event list or the matches played there know when it ran
    known = {fid(e["game"], e["url"].split("liquipedia.net/", 1)[-1].split("/", 1)[-1]): e for e in events}
    for k, x in index.items():
        if x.get("start"):
            continue
        e = known.get(k)
        if e and e.get("start"):
            x["start"], x["end"] = e["start"], e.get("end", "")
            continue
        when = sorted(m["time"] for m in matches if of(m) and (k.startswith(of(m)) or of(m).startswith(k)))
        if when:
            day = lambda t: dt.datetime.fromtimestamp(t + 19800, dt.timezone.utc).date().isoformat()
            x["start"], x["end"] = day(when[0]), day(when[-1])
    # forget copies nobody needs any more (ended over six weeks ago)
    cut = (today - dt.timedelta(days=42)).isoformat()
    keep = {fid(g, p) for (g, p), _ in want}
    for k in list(index):
        x = index[k]
        if k not in keep and x.get("end") and x["end"] < cut:
            del index[k]
            try:
                os.remove(os.path.join(TDIR, k + ".json"))
            except OSError:
                pass
    # a start but no end: the last match played there closes it
    for k, x in index.items():
        if x.get("start") and not x.get("end"):
            when = [m["time"] for m in matches if of(m) and (k.startswith(of(m)) or of(m).startswith(k))]
            if when:
                last = dt.datetime.fromtimestamp(max(when) + 19800, dt.timezone.utc).date().isoformat()
                if last >= x["start"]:
                    x["end"] = last
    # states move on with the calendar; an event with no dates at all counts as over once
    # nothing of it has been played for a week
    week = 7 * 86400
    now = time.time()
    for k, x in index.items():
        if not x.get("end") and x.get("state") != "completed" and (not x.get("start") or x["start"] < today.isoformat()):
            near = [m for m in matches if m.get("event_url") and abs(m["time"] - now) < week
                    and (k.startswith(of(m)) or of(m).startswith(k))]
            if not near:
                x["state"] = "completed"
    for x in index.values():
        if x.get("start") and x.get("end"):
            if x["end"] < today.isoformat():
                x["state"] = "completed"
            elif x["start"] <= today.isoformat():
                x["state"] = "ongoing"
    save(os.path.join(DATA, "tournaments.json"), sorted(index.values(), key=lambda x: (x.get("start") or "", x["id"])))
    placings(index, today)


def of(m):
    """Copy id of the event a match row was played in."""
    return fid(m["game"], m["event_url"].split("#")[0].split("liquipedia.net/", 1)[-1].split("/", 1)[-1]) if m.get("event_url") else ""


def nth(p):
    if not p.isdigit():
        return p
    n = int(p)
    return p + ("th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th"))


NOISE = re.compile(r"\b(team|esports?|gaming|official|the|club|e ?sports)\b|\(.*?\)|[^a-z0-9 ]")


def loose(name):
    """'Gladiator Esports' and 'Gladiators', 'Wild Fangs' and 'Wyld Fangs' end up close enough to compare."""
    s = NOISE.sub(" ", (name or "").lower())
    s = re.sub(r"\s+", "", s).replace("y", "i")
    return s[:-1] if s.endswith("s") and len(s) > 4 else s


def name_index():
    """Every way we know an org by, per title, loosened."""
    out = {}
    for o in load(os.path.join(DATA, "orgs.json"), []):
        for t in o["teams"]:
            for n in (t["name"], t.get("page") or "", o["name"], o.get("short", "")):
                k = loose(n)
                if len(k) >= 3:
                    out.setdefault((t["game"], k), o["slug"])
    return out


def placings(index, today):
    """Where our orgs finished, read off each copy's prize pool table, kept for two years in results.json.
    Team pages on Liquipedia lag behind and don't exist for every team, these fill the gap."""
    path = os.path.join(DATA, "results.json")
    old = {(r["org"], r["tid"]): r for r in load(path, [])}
    names = name_index()
    for tid, x in index.items():
        if x.get("state") != "completed":
            continue  # half-filled tables would read as finishes
        doc = load(os.path.join(TDIR, tid + ".json"), {})
        for sec in doc.get("sections", []):
            if sec.get("kind") != "prize" or not sec.get("heads") or sec["heads"][0].lower() != "place":
                continue
            usd = next((i for i, h in enumerate(sec["heads"]) if "usd" in h.lower()), -1)
            for row in sec.get("rows", []):
                place = re.match(r"\d+", row[0].get("v", "")) if row else None
                for c in row[1:]:
                    if place and not c.get("org") and c.get("v") and not c["v"].startswith(("$", "-", "₹")):
                        c = dict(c, org=names.get((x["game"], loose(c["v"]))))  # a spelling the link didn't catch
                    if c.get("org") and place:
                        n = int(place.group(0))
                        old[(c["org"], tid)] = {
                            "org": c["org"], "tid": tid, "game": x["game"], "date": x.get("end") or x.get("start") or today.isoformat(),
                            "event": x.get("full") or x.get("name"), "tier": x.get("tier", ""), "place": nth(row[0]["v"].strip() or str(n)),
                            "prize": row[usd]["v"] if 0 <= usd < len(row) and row[usd].get("v", "").startswith("$") else ""}
    cut = (today - dt.timedelta(days=730)).isoformat()
    seen = {}
    for r in old.values():  # an event copied under two page names counts once
        seen.setdefault((r["org"], r["event"]), r)
    old = {k: r for k, r in old.items() if seen[(r["org"], r["event"])] is r}
    save(path, sorted((r for r in old.values() if r["date"] >= cut), key=lambda r: (r["date"], r["org"]), reverse=True))


# ----- teams -----

def team_doc(html):
    got = scrape.page(html)
    parts = [p for p in got["sections"] if p["kind"] == "table"]
    out = {"roster": [], "staff": [], "former": [], "results": [], "matches": []}
    active_seen = 0
    for p in parts:
        heads = [h.lower() for h in p["heads"]]
        rows = p["rows"]
        if p["title"] == "Active" and "id" in heads:
            role_col = heads.index("") if "" in heads else None
            people = []
            for r in rows:
                cell = lambda name: r[heads.index(name)]["v"] if name in heads and heads.index(name) < len(r) else ""
                people.append({"id": cell("id"), "name": cell("name"), "joined": REF.sub("", cell("join date"))[:10],
                               "role": r[role_col]["v"] if role_col is not None and role_col < len(r) else ""})
            out["roster" if active_seen == 0 else "staff"] += people
            active_seen += 1
        elif p["title"] == "Former" and "id" in heads and not out["former"]:
            for r in rows[:40]:
                get = lambda name: r[heads.index(name)]["v"] if name in heads and heads.index(name) < len(r) else ""
                out["former"].append({"id": get("id"), "joined": REF.sub("", get("join date"))[:10],
                                      "left": REF.sub("", get("leave date"))[:10], "to": get("new team")})
        elif "place" in heads and "tournament" in heads:
            for r in rows:
                get = lambda name: r[heads.index(name)] if name in heads and heads.index(name) < len(r) else {"v": ""}
                if not get("date")["v"]:
                    continue
                out["results"].append({"date": get("date")["v"][:10], "place": get("place")["v"], "tier": get("tier")["v"],
                                       "event": get("tournament")["v"] or get("tournament").get("page", ""),
                                       "result": " vs ".join(x for x in (r[heads.index("result") - 1]["v"] if "result" in heads and 1 <= heads.index("result") <= len(r) else "",
                                                                         get("result")["v"]) if x),
                                       "prize": get("prize")["v"]})
        elif "vs. opponent" in heads:
            for r in rows:
                get = lambda name: r[heads.index(name)] if name in heads and heads.index(name) < len(r) else {"v": ""}
                out["matches"].append({"date": get("date")["v"], "event": get("tournament")["v"],
                                       "score": get("score")["v"], "vs": get("vs. opponent")["v"]})
    return out


def teams(titles, squads, budget):
    wikis = {t["id"]: t["wiki"] for t in titles}
    state = load(os.path.join(DATA, "teams-fetched.json"), {})
    pages = [(s["game"], s["page"]) for s in squads if s.get("page") and not s.get("disbanded")]
    pages.sort(key=lambda gp: state.get(fid(*gp), 0))
    done = 0
    for game, page in pages:
        if done >= budget:
            break
        if time.time() - state.get(fid(game, page), 0) < 20 * 3600:
            break
        try:
            html = lp.render_page(wikis[game], page)
        except Exception as e:
            print("skip team", game, page, e, flush=True)
            state[fid(game, page)] = int(time.time())
            continue
        done += 1
        state[fid(game, page)] = int(time.time())
        if html:
            try:
                doc = team_doc(html)
            except Exception as e:  # one odd page shouldn't stop the run
                print("skip team", game, page, e, flush=True)
                continue
            doc.update({"game": game, "page": page, "fetched": int(time.time())})
            save(os.path.join(TEAMDIR, fid(game, page) + ".json"), doc)
    save(os.path.join(DATA, "teams-fetched.json"), state)
    print("team pages", done, flush=True)
