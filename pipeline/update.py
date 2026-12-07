"""Pull Indian esports data from Liquipedia and write the site's JSON files.

python pipeline/update.py            everything
python pipeline/update.py --quick    skip the slow match pages
"""
import datetime as dt
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(__file__))
import lp  # noqa: E402
import wiki  # noqa: E402
import deep  # noqa: E402
from titles import TITLES  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "site", "data")
ALIASES = os.path.join(os.path.dirname(__file__), "aliases.json")
MONTHS = ["January", "February", "March", "April", "May", "June", "July",
          "August", "September", "October", "November", "December"]
DROP = {"esports", "esport", "gaming", "team", "club", "gg", "official", "india", "in"}


def log(*a):
    print(*a, flush=True)


_COMPACT = {}


def slug(name, aliases):
    words = re.sub(r"[^a-z0-9 ]", "", name.lower()).split()
    core = [w for w in words if w not in DROP] or words
    s = "-".join(core)
    s = aliases.get(s, s)
    # "4 Ends" and "4Ends" are the same team
    return _COMPACT.setdefault(s.replace("-", ""), s)


def url(t, page):
    return "https://liquipedia.net/{}/{}".format(t["wiki"], page.replace(" ", "_"))


# ----- teams -----

def first_date(v):
    m = re.search(r"(19|20)\d\d(-\d\d)?(-\d\d)?", wiki.plain(v))
    return m.group(0) if m else ""


def teams(t, aliases):
    pages = lp.category(t["wiki"], "Indian Teams")
    texts = lp.wikitext(t["wiki"], pages)
    out = []
    for page in pages:
        box = wiki.templates(texts.get(page, ""), "Infobox team")
        b = box[0] if box else {}
        name = wiki.plain(b.get("name")) or page
        links = {}
        for k in ("website", "twitter", "instagram", "youtube", "discord"):
            if b.get(k):
                links[k] = b[k]
        logo = re.sub(r"<!--.*?(-->|$)", "", b.get("image") or "", flags=re.S).strip()
        dark = re.sub(r"<!--.*?(-->|$)", "", b.get("imagedark") or "", flags=re.S).strip()
        if slug(name, {}) == "india":
            continue  # national teams aren't orgs
        out.append({
            "org": slug(name, aliases),
            "name": name,
            "page": page,
            "url": url(t, page),
            "created": first_date(b.get("created")),
            "disbanded": first_date(b.get("disbanded")),
            "links": links,
            "logo_src": logo,
            "dark_src": dark if dark != logo else "",
        })
    return out


# ----- logos -----

LOGOS = os.path.join(ROOT, "site", "assets", "logos")


def logos(orgs):
    """One small logo per org, kept once downloaded (dark-theme copy when there is one)."""
    os.makedirs(LOGOS, exist_ok=True)
    want = {}
    for o in orgs.values():
        team = next((s for s in o["teams"] if s.get("logo_src")), None)
        if not team:
            continue
        for kind, src in (("", team["logo_src"]), ("-dark", team.get("dark_src", ""))):
            if src:
                want[o["slug"] + kind] = src.replace("_", " ")
    missing = {k: v for k, v in want.items() if not os.path.exists(os.path.join(LOGOS, k + ".png"))}
    urls = lp.image_urls(missing.values(), 128) if missing else {}
    for k, src in missing.items():
        url = urls.get(src) or urls.get(src[:1].upper() + src[1:])
        if not url:
            continue
        try:
            lp.download(url, os.path.join(LOGOS, k + ".png"))
            log("logo", k)
        except Exception as e:  # a missing logo isn't worth failing the run
            log("no logo", k, e)
    for o in orgs.values():
        for kind, field in (("", "logo"), ("-dark", "logo_dark")):
            if os.path.exists(os.path.join(LOGOS, o["slug"] + kind + ".png")):
                o[field] = "/assets/logos/{}{}.png".format(o["slug"], kind)
        if o.get("logo") and not o.get("logo_dark") and dark_logo(os.path.join(LOGOS, o["slug"] + ".png")):
            o["logo_plate"] = True  # a dark logo vanishes on the dark theme, give it a light plate


def dark_logo(path):
    """True when most of the logo's visible pixels are dark."""
    from PIL import Image
    try:
        im = Image.open(path).convert("RGBA").resize((32, 32))
    except OSError:
        return False
    px = im.tobytes()
    seen = [(px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 255000
            for i in range(0, len(px), 4) if px[i + 3] > 128]
    return bool(seen) and sum(seen) / len(seen) < 0.18


# ----- transfers and rosters -----

def transfer_rows(t, today):
    """Every transfer row of this year and last year, oldest first."""
    pages = []
    for y in (today.year - 1, today.year):
        pages += [p for p in lp.prefix(t["wiki"], "Player Transfers/{}".format(y)) if "nosource" not in p]
    rows, seen = [], set()
    for text in lp.wikitext(t["wiki"], pages).values():
        for r in wiki.templates(text, "Transfer Row"):
            date = (r.get("date") or "")[:10]
            if not re.match(r"\d{4}-\d{2}-\d{2}$", date):
                continue
            names = []
            for n in ("", "2", "3", "4", "5", "6"):
                who = wiki.plain(r.get("name" + n))
                if who:
                    names.append({"name": who, "flag": (r.get("flag" + n) or "").strip().lower()})
            if not names:
                continue
            row = {
                "game": t["id"], "date": date, "players": names,
                "from": wiki.plain(r.get("team1")), "to": wiki.plain(r.get("team2")),
                "from_role": wiki.plain(r.get("role1")), "to_role": wiki.plain(r.get("role2")),
            }
            sig = (date, names[0]["name"].lower(), wiki.key(row["from"]), wiki.key(row["to"]))
            if sig in seen:
                continue
            seen.add(sig)
            ref = wiki.templates(r.get("ref", ""), "TRef")
            row["source"] = ref[0].get("url", "") if ref else ""
            rows.append(row)
    rows.sort(key=lambda r: r["date"])
    return rows


def rosters(rows):
    """Where everyone is now: the last move of each player decides it."""
    now = {}
    for r in rows:
        for p in r["players"]:
            now[p["name"].lower()] = (r["to"], {"name": p["name"], "flag": p["flag"], "role": r["to_role"], "since": r["date"]})
    teams = {}
    for team, who in now.values():
        if team:
            teams.setdefault(wiki.key(team), []).append(who)
    return teams


def pageless(rows, squads, known):
    """Teams with no Liquipedia page whose current players are Indian."""
    names = {}
    for r in rows:
        for side in ("from", "to"):
            k = wiki.key(r[side])
            if k and k not in known:
                # keep the nicest spelling: capitals beat a lowercase template id
                if k not in names or (r[side] != r[side].lower() and names[k] == names[k].lower()):
                    names[k] = r[side]
    for k, n in names.items():
        if n == n.lower():
            names[k] = n.upper() if len(n) <= 5 else n.title()
    out = {}
    for k, players in squads.items():
        if k in known or k not in names:
            continue
        flags = [p["flag"] for p in players if p["flag"]]
        if sum(f in ("in", "india") for f in flags) >= 2 and all(f in ("in", "india") for f in flags):
            out[k] = names[k]
    return out


def recent_moves(rows, today, team_keys):
    since = (today - dt.timedelta(days=62)).isoformat()
    out = []
    for r in rows:
        if r["date"] < since:
            continue
        f, to = team_keys.get(wiki.key(r["from"]), ""), team_keys.get(wiki.key(r["to"]), "")
        if not (f or to or any(p["flag"] in ("in", "india") for p in r["players"])):
            continue
        out.append(dict(r, from_org=f, to_org=to))
    return out


# ----- events -----

def events(t, today):
    text = lp.wikitext(t["wiki"], ["Liquipedia:Tournaments"]).get("Liquipedia:Tournaments", "")
    out, state = [], ""
    for line in text.splitlines():
        line = line.strip()
        if line.startswith("*") and not line.startswith("**"):
            state = line.lstrip("*").strip().lower()
            continue
        if not line.startswith("**"):
            continue
        bits = [b.strip() for b in line.lstrip("*").split("|")]
        if len(bits) < 2:
            continue
        opts = dict(b.split("=", 1) for b in bits[2:] if "=" in b)
        state = {"concluded": "completed", "finished": "completed", "past": "completed"}.get(state, state)
        if state not in ("ongoing", "upcoming", "completed"):
            continue
        out.append({"game": t["id"], "page": bits[0].replace("_", " "), "name": bits[1],
                    "state": state, "start": opts.get("startdate", ""), "end": opts.get("enddate", ""),
                    "url": url(t, bits[0])})
    boxes = lp.wikitext(t["wiki"], [e["page"] for e in out])
    for e in out:
        box = wiki.templates(boxes.get(e["page"], ""), "Infobox league")
        b = box[0] if box else {}
        e["country"] = wiki.plain(b.get("country"))
        e["tier"] = wiki.plain(b.get("liquipediatier"))
        e["prize"] = re.sub(r"[^0-9.]", "", wiki.plain(b.get("prizepoolusd")))
        e["india"] = e["country"].lower() in ("india", "in") or "india" in e["name"].lower()
        e["start"] = full_date(b.get("sdate") or b.get("startdate"), e["start"], today)
        e["end"] = full_date(b.get("edate") or b.get("enddate"), e["end"], today)
        del e["page"]
    return out


def full_date(boxed, short, today):
    boxed = wiki.plain(boxed)
    if re.match(r"\d{4}-\d{2}-\d{2}$", boxed):
        return boxed
    m = re.match(r"([A-Za-z]{3})\w* (\d{1,2})", short or "")
    if not m:
        return ""
    best = None
    for y in (today.year - 1, today.year, today.year + 1):
        try:
            d = dt.datetime.strptime("{} {} {}".format(m.group(1), m.group(2), y), "%b %d %Y").date()
        except ValueError:
            continue
        if best is None or abs((d - today).days) < abs((best - today).days):
            best = d
    return best.isoformat() if best else ""


# ----- matches -----

TICKER = ("{{#invoke:Lua|invoke|module=MatchTicker/Custom|fn=mainPage|type=%s|limit=%d"
          "|filterGroupPrefix=fb|fb-liquipediatier=1,2,3,4,5|additionalConditions=%s}}")


def matches(t, team_keys, pages):
    """Recent and upcoming matches of the Indian teams, every tier."""
    if not pages:
        return []
    cond = " AND (" + " OR ".join("[[opponent::%s]]" % p.replace(" ", "_") for p in pages) + ")"
    cards = []
    for kind, limit in (("upcoming", 60), ("recent", 100)):
        cards += wiki.match_cards(lp.render(t["wiki"], TICKER % (kind, limit, cond)))
    out, seen = [], set()
    for m in cards:
        sig = (m["time"], m["teams"][0]["name"], m["teams"][1]["name"])
        if sig in seen:
            continue
        seen.add(sig)
        orgs = [team_keys.get(wiki.key(o["page"])) or team_keys.get(wiki.key(o["name"])) or "" for o in m["teams"]]
        if not any(orgs):
            continue
        for o, org in zip(m["teams"], orgs):
            o["org"] = org
            del o["page"]
        m["game"] = t["id"]
        out.append(m)
    return out


def save(name, data):
    path = os.path.join(DATA, name)
    old = None
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            old = f.read()
    new = json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True) + "\n"
    if new != old:
        with open(path, "w", encoding="utf-8", newline="\n") as f:
            f.write(new)
        log("wrote", name)


def load(name, default):
    try:
        with open(os.path.join(DATA, name), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def main():
    quick = "--quick" in sys.argv
    only = [a for a in sys.argv[1:] if not a.startswith("--")]
    today = dt.datetime.now(dt.timezone.utc).date()
    with open(ALIASES, encoding="utf-8") as f:
        aliases = json.load(f)
    os.makedirs(DATA, exist_ok=True)
    run = [t for t in TITLES if not only or t["id"] in only]
    done = {t["id"] for t in run}

    # whatever this run doesn't touch is kept as it was
    keep = lambda rows: [r for r in rows if r["game"] not in done]
    old_matches = load("matches.json", [])
    all_transfers, all_events, all_matches = keep(load("transfers.json", [])), keep(load("events.json", [])), keep(old_matches)
    squads = [dict(t, org=o["slug"]) for o in load("orgs.json", []) for t in o["teams"] if t["game"] not in done]

    keys_by_game, all_rows = {}, []
    for t in run:
        log("--", t["name"])
        found = teams(t, aliases)
        rows = transfer_rows(t, today)
        now = rosters(rows)
        known = {}
        for s in found:
            known[wiki.key(s["page"])] = s
            known[wiki.key(s["name"])] = s
        for k, name in pageless(rows, now, known).items():
            s = {"org": slug(name, aliases), "name": name, "page": "", "url": "", "created": "",
                 "disbanded": "", "links": {}}
            found.append(s)
            known[k] = s
        team_keys = {}
        for k, s in known.items():
            team_keys[k] = s["org"]
        keys_by_game[t["id"]] = team_keys
        for r in rows:
            if team_keys.get(wiki.key(r["from"])) or team_keys.get(wiki.key(r["to"])) or \
                    any(p["flag"] in ("in", "india") for p in r["players"]):
                all_rows.append(dict(r, from_org=team_keys.get(wiki.key(r["from"]), ""),
                                     to_org=team_keys.get(wiki.key(r["to"]), "")))
        for s in found:
            players = now.get(wiki.key(s["page"]), []) + (now.get(wiki.key(s["name"]), []) if wiki.key(s["name"]) != wiki.key(s["page"]) else [])
            s["roster"] = sorted(players, key=lambda p: (bool(p["role"]), p["name"].lower()))
            squads.append(dict(s, game=t["id"]))
        all_transfers += recent_moves(rows, today, team_keys)
        all_events += events(t, today)
        if t["h2h"] and not quick:
            all_matches += matches(t, team_keys, [s["page"] for s in found if s["page"] and not s["disbanded"]])
        else:
            all_matches += [m for m in old_matches if m["game"] == t["id"]]
        log("  teams", len(found))

    orgs = {}
    for s in squads:
        o = orgs.setdefault(s["org"], {"slug": s["org"], "teams": []})
        o["teams"].append({k: v for k, v in s.items() if k != "org"})
    with open(os.path.join(os.path.dirname(__file__), "short.json"), encoding="utf-8") as f:
        short = json.load(f)
    order = [t["id"] for t in TITLES]
    for o in orgs.values():
        o["teams"].sort(key=lambda s: order.index(s["game"]) if s["game"] in order else 99)
        # the shortest name reads best across titles ("S8UL Esports" over "S8UL Esports BGMI")
        names = [s["name"] for s in o["teams"]]
        own = [n for n in names if slug(n, {}) == o["slug"]]
        o["name"] = min(own or names, key=len)
        o["active"] = any(not s["disbanded"] for s in o["teams"])
        o["short"] = short.get(o["slug"], "")
    logos(orgs)
    for o in orgs.values():
        for s in o["teams"]:
            s.pop("logo_src", None)
            s.pop("dark_src", None)
        o["games"] = sorted({s["game"] for s in o["teams"]}, key=lambda g: order.index(g) if g in order else 99)

    all_transfers.sort(key=lambda r: (r["date"], r["game"]), reverse=True)
    all_matches.sort(key=lambda m: m["time"])
    save("titles.json", [{"id": t["id"], "name": t["name"]} for t in TITLES])
    save("orgs.json", sorted(orgs.values(), key=lambda o: (not o["active"], -len(o["games"]), o["name"].lower())))
    save("transfers.json", all_transfers)
    save("events.json", all_events)
    save("matches.json", all_matches)

    if not quick and not only:
        deep.tournaments(TITLES, all_events, all_matches, keys_by_game, today,
                         int(os.environ.get("TOURNEY_BUDGET", "16")))
        deep.teams(TITLES, squads, int(os.environ.get("TEAM_BUDGET", "18")))
    if not only:
        players(orgs, all_rows)
        stats(orgs, all_rows, today)


def players(orgs, rows):
    """Everyone on an Indian roster now, with their moves from our transfer logs."""
    out = {}
    for o in orgs.values():
        for s in o["teams"]:
            doc = deep.load(os.path.join(deep.TEAMDIR, deep.fid(s["game"], s["page"]) + ".json"), {}) if s.get("page") else {}
            people = doc.get("roster") or [{"id": p["name"], "role": p["role"], "joined": p["since"]} for p in s.get("roster", [])]
            for p in people:
                if not p.get("id"):
                    continue
                key = s["game"] + "|" + p["id"].lower()
                out[key] = {"id": p["id"], "game": s["game"], "org": o["slug"], "team": s["name"],
                            "role": p.get("role", ""), "joined": p.get("joined", ""), "moves": []}
    for r in rows:
        for p in r["players"]:
            key = r["game"] + "|" + p["name"].lower()
            if key not in out:
                if p["flag"] not in ("in", "india"):
                    continue
                out[key] = {"id": p["name"], "game": r["game"], "org": "", "team": "", "role": "", "joined": "", "moves": []}
            out[key]["moves"].append([r["date"], r["from"], r["from_org"], r["to"], r["to_org"], r["to_role"]])
    for p in out.values():
        p["moves"].sort(reverse=True)
    save("players.json", sorted(out.values(), key=lambda p: (p["game"], p["id"].lower())))


def stats(orgs, rows, today):
    """Numbers behind the charts."""
    months = []
    d = today.replace(day=1)
    for _ in range(12):
        months.append(d.strftime("%Y-%m"))
        d = (d - dt.timedelta(days=1)).replace(day=1)
    months.reverse()
    by_month = {m: {} for m in months}
    flow = {}
    half = (today - dt.timedelta(days=182)).isoformat()
    for r in rows:
        m = r["date"][:7]
        if m in by_month:
            by_month[m][r["game"]] = by_month[m].get(r["game"], 0) + len(r["players"])
        if r["date"] >= half:
            for side, kind in (("to_org", "in"), ("from_org", "out")):
                if r[side] and r[side] != r[("from_org" if side == "to_org" else "to_org")]:
                    f = flow.setdefault(r[side], {"in": 0, "out": 0})
                    f[kind] += len(r["players"])
    year = (today - dt.timedelta(days=365)).isoformat()
    prize, podiums = {}, {}
    for o in orgs.values():
        for s in o["teams"]:
            if not s.get("page"):
                continue
            doc = deep.load(os.path.join(deep.TEAMDIR, deep.fid(s["game"], s["page"]) + ".json"), {})
            for res in doc.get("results", []):
                if res["date"] < year:
                    continue
                usd = re.sub(r"[^0-9.]", "", res.get("prize", "").split("₹")[0])
                if usd:
                    prize.setdefault(o["slug"], {}).setdefault(s["game"], 0)
                    prize[o["slug"]][s["game"]] += float(usd)
                place = re.match(r"(\d+)", res.get("place", ""))
                if place and int(place.group(1)) <= 3:
                    podiums[o["slug"]] = podiums.get(o["slug"], 0) + 1
    save("stats.json", {"months": months, "moves_by_month": by_month, "flow": flow,
                        "prize": prize, "podiums": podiums})


if __name__ == "__main__":
    main()
