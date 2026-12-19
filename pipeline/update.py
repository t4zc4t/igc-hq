"""Pull Indian esports data from Liquipedia and write the site's JSON files.

python pipeline/update.py            everything
python pipeline/update.py --quick    skip the slow match pages
"""
import datetime as dt
import json
import os
import re
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
import lp  # noqa: E402
import wiki  # noqa: E402
import deep  # noqa: E402
import changes  # noqa: E402
import valo  # noqa: E402
import panda  # noqa: E402
import vlr  # noqa: E402
import ratings  # noqa: E402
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


with open(os.path.join(os.path.dirname(__file__), "groups.json"), encoding="utf-8") as _f:
    NOT_INDIAN = set(json.load(_f).get("not_indian", []))


def teams(t, aliases):
    pages = lp.category(t["wiki"], "Indian Teams")
    texts = lp.wikitext(t["wiki"], pages)
    out = []
    for page in pages:
        box = wiki.templates(texts.get(page, ""), "Infobox team")
        b = box[0] if box else {}
        name = re.sub(r"\s*\([^)]*\bteam\)$", "", wiki.plain(b.get("name")) or page, flags=re.I)
        links = {}
        for k in ("website", "twitter", "instagram", "youtube", "discord"):
            if b.get(k):
                links[k] = b[k]
        family = []
        for tabs in wiki.templates(texts.get(page, ""), "Tabs static"):
            for k, v in tabs.items():
                if k.startswith("name"):
                    family += re.findall(r"\{\{\s*[Tt]eam\s*\|\s*([^}|]+)", v) + re.findall(r"\[\[([^\]|]+)", v)
        logo = re.sub(r"<!--.*?(-->|$)", "", b.get("image") or "", flags=re.S).strip()
        dark = re.sub(r"<!--.*?(-->|$)", "", b.get("imagedark") or b.get("imagedarkmode") or "", flags=re.S).strip()
        if slug(name, {}) == "india":
            continue  # national teams aren't orgs
        if page in NOT_INDIAN or name in NOT_INDIAN:
            continue  # filed under Indian Teams on Liquipedia without being Indian (groups.json not_indian)
        out.append({
            "org": slug(name, aliases),
            "name": name,
            "page": page,
            "url": url(t, page),
            "created": first_date(b.get("created")),
            "disbanded": first_date(b.get("disbanded")),
            "links": links,
            "family": sorted({wiki.key(f) for f in family} - {wiki.key(page), wiki.key(name)}),
            "logo_src": logo,
            "dark_src": dark if dark != logo else "",
        })
    return out


# ----- logos -----

LOGOS = os.path.join(ROOT, "site", "assets", "logos")


def logos(orgs):
    """One small logo per org from its main squad, re-fetched when that squad's logo file changes."""
    os.makedirs(LOGOS, exist_ok=True)
    seen_path = os.path.join(LOGOS, "sources.json")
    try:
        with open(seen_path, encoding="utf-8") as f:
            seen = json.load(f)
    except (OSError, ValueError):
        seen = {}
    want = {}
    pick = lambda teams: min(teams, key=lambda s: (bool(s.get("disbanded")), s["name"] != o["name"], len(s["name"])))
    # many infoboxes leave the image empty; Liquipedia's team icon template still knows the logo
    icons = deep.load(os.path.join(LOGOS, "icons.json"), {})
    today = time.strftime("%Y-%m-%d")
    ask = {}
    for o in orgs.values():
        if any(s.get("logo_src") and s.get("dark_src") for s in o["teams"]) or not o["teams"]:
            continue
        team = pick(o["teams"])
        q = [team["game"], team.get("page") or team["name"]]
        got = icons.get(o["slug"])
        if not got or got["q"] != q or got["at"] < time.strftime("%Y-%m-%d", time.gmtime(time.time() - 30 * 86400)):
            ask.setdefault(team["game"], {})[q[1]] = o["slug"]
    wikis = {t["id"]: t["wiki"] for t in TITLES}
    for game, names in ask.items():
        try:
            found = lp.icons(wikis[game], list(names))
        except Exception as e:
            log("no icons", game, e)
            continue
        for name, slug in names.items():
            light, dark = found.get(name, ("", ""))
            # unknown teams come back with the game's own logo or a default placeholder
            if re.search(r"default|battlegrounds mobile india|free fire|call of duty|valorant|pok.mon|brawl stars|mobile legends|^flag of", light, re.I):
                light = dark = ""
            icons[slug] = {"q": [game, name], "light": light, "dark": dark, "at": today}
    with open(os.path.join(LOGOS, "icons.json"), "w", encoding="utf-8", newline="\n") as f:
        json.dump(icons, f, indent=1, sort_keys=True)
    # logos Liquipedia has under another name, picked by hand
    with open(os.path.join(os.path.dirname(__file__), "logo_files.json"), encoding="utf-8") as f:
        picked = json.load(f)
    for o in orgs.values():
        # main squad: carries the org's own name, still active, earliest title
        teams = [s for s in o["teams"] if s.get("logo_src")]
        icon = icons.get(o["slug"], {})
        team = pick(teams) if teams else None
        if team and (team.get("dark_src") or not icon.get("dark")):
            light, dark = team["logo_src"], team.get("dark_src", "")
        elif icon.get("light"):
            light, dark = icon["light"], icon.get("dark", "")
        elif o["slug"] in picked:
            light, dark = picked[o["slug"]]
        else:
            continue
        want[o["slug"]] = light.replace("_", " ")
        if dark:
            want[o["slug"] + "-dark"] = dark.replace("_", " ")
        else:
            old = os.path.join(LOGOS, o["slug"] + "-dark.png")
            if os.path.exists(old):
                os.remove(old)
            seen.pop(o["slug"] + "-dark", None)
    for o in orgs.values():
        for k in (o["slug"], o["slug"] + "-dark"):
            if k not in want and os.path.exists(os.path.join(LOGOS, k + ".png")):
                os.remove(os.path.join(LOGOS, k + ".png"))  # no source any more, so no stale logo either
                seen.pop(k, None)
    missing = {k: v for k, v in want.items() if seen.get(k) != v or not os.path.exists(os.path.join(LOGOS, k + ".png"))}
    urls = lp.image_urls(missing.values(), 128) if missing else {}
    for k, src in missing.items():
        url = urls.get(src) or urls.get(src[:1].upper() + src[1:])
        if not url:
            continue
        try:
            path = os.path.join(LOGOS, k + ".png")
            lp.download(url, path)
            try:
                from PIL import Image
                Image.open(path).verify()
            except Exception:
                os.remove(path)  # svg or broken file, browsers can't show it as png
                log("bad logo", k)
                continue
            seen[k] = src
            log("logo", k)
        except Exception as e:  # a missing logo isn't worth failing the run
            log("no logo", k, e)
    with open(seen_path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(seen, f, indent=1, sort_keys=True)
    logo_fields(orgs)


def logo_fields(orgs):
    """Point each org at the logo files on disk and work out plate, dim and colour."""
    for o in orgs.values():
        for kind, field in (("", "logo"), ("-dark", "logo_dark")):
            if os.path.exists(os.path.join(LOGOS, o["slug"] + kind + ".png")):
                o[field] = "/assets/logos/{}{}.png".format(o["slug"], kind)
        # teams with no logo anywhere on Liquipedia: their own logo, saved by hand in logos/extra
        if not o.get("logo") and os.path.exists(os.path.join(LOGOS, "extra", o["slug"] + ".png")):
            o["logo"] = "/assets/logos/extra/{}.png".format(o["slug"])
        o.pop("logo_plate", None)
        o.pop("logo_dim", None)
        if o.get("logo") and not o.get("logo_dark"):
            light = logo_light(os.path.join(LOGOS, o["logo"].split("/assets/logos/", 1)[1]))
            if light < 0.18:
                o["logo_plate"] = True  # a dark logo vanishes on the dark theme, give it a light plate
            elif light < 0.3:
                o["logo_dim"] = True  # dim but coloured, lift it a little on the dark theme
        if o.get("logo"):
            c = main_colour(os.path.join(LOGOS, o["logo"].split("/assets/logos/", 1)[1]))
            if c:
                o["color"] = c
    # black and white logos have no colour to take, so these orgs get their brand colour by hand
    with open(os.path.join(os.path.dirname(__file__), "colours.json"), encoding="utf-8") as f:
        for slug, c in json.load(f).items():
            if slug in orgs:
                orgs[slug]["color"] = c


def main_colour(path):
    """The logo's strongest colour, used to tint the team across the site."""
    import colorsys
    from PIL import Image
    try:
        im = Image.open(path).convert("RGBA").resize((48, 48))
    except OSError:
        return ""
    px = im.tobytes()
    buckets = {}
    for i in range(0, len(px), 4):
        r, g, b, a = px[i:i + 4]
        if a < 160:
            continue
        h, s, v = colorsys.rgb_to_hsv(r / 255, g / 255, b / 255)
        if s < 0.35 or v < 0.3:
            continue
        k = int(h * 12) % 12
        n, rs, gs, bs = buckets.get(k, (0, 0, 0, 0))
        buckets[k] = (n + 1, rs + r, gs + g, bs + b)
    if not buckets:
        return ""
    n, r, g, b = max(buckets.values())
    if n < 20:
        return ""
    return "#{:02X}{:02X}{:02X}".format(r // n, g // n, b // n)


def logo_light(path):
    """Average brightness of the logo's visible pixels, 0 black to 1 white."""
    from PIL import Image
    try:
        im = Image.open(path).convert("RGBA").resize((32, 32))
    except OSError:
        return 1.0
    px = im.tobytes()
    seen = [(px[i] * 299 + px[i + 1] * 587 + px[i + 2] * 114) / 255000
            for i in range(0, len(px), 4) if px[i + 3] > 128]
    return sum(seen) / len(seen) if seen else 1.0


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

# participants show up in event pages as template values: team=, opponent=, TeamCard|Name, TeamOpponent|Name ...
PART = re.compile(r"\{\{\s*(?:TeamOpponent|Opponent|TeamCard|TeamParticipant|Team)\s*\|\s*([^|}=\n]+)|\|\s*(?:team|opponent|t\d+|team\d+|p\d+team)\s*=\s*([^|}\n]+)", re.I)


def participants(text, team_keys):
    found = set()
    for a, b in PART.findall(text or ""):
        org = team_keys.get(wiki.key(wiki.plain(a or b)))
        if org:
            found.add(org)
    return sorted(found)


def events(t, today, team_keys=None):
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
        # Indian teams named on the page, even before any match is scheduled
        e["orgs"] = participants(boxes.get(e["page"], ""), team_keys or {})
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

SITTING = 4 * 3600  # battle royale maps this close together are one sitting
TICKER = ("{{#invoke:Lua|invoke|module=MatchTicker/Custom|fn=mainPage|type=%s|limit=%d"
          "|filterGroupPrefix=fb|fb-liquipediatier=1,2,3,4,5|additionalConditions=%s}}")


def matches(t, team_keys, pages):
    """Recent and upcoming matches of the Indian teams, every tier."""
    if not pages:
        return []
    # Liquipedia trims the leading space and now stores opponents with spaces, not underscores
    cond = "AND (" + " OR ".join("[[opponent::%s]]" % p.replace("_", " ") for p in pages) + ")"
    cards = []
    for kind, limit in (("upcoming", 80), ("recent", 200)):
        cards += wiki.match_cards(lp.render(t["wiki"], TICKER % (kind, limit, cond)))
    out, seen, days, last = [], set(), {}, {}
    for m in sorted(cards, key=lambda m: m["time"]):
        if m.get("ffa"):
            # one row per event stage and sitting instead of one per map; a sitting that runs past
            # midnight stays one row, the next day's maps start a new one
            stage = re.sub(r"\s*-\s*Game #\d+.*$", "", m["stage"]) or m["format"]
            k = (m["event"], stage)
            if k not in days or m["time"] - last[k] > SITTING:
                days[k] = dict(m, stage=stage, games=0, game=t["id"])
                for o in m["places"]:
                    o["org"] = team_keys.get(wiki.key(o["page"])) or team_keys.get(wiki.key(o["name"])) or ""
                    del o["page"]
                out.append(days[k])
            elif m["time"] == last[k] and m["stage"] in days[k].setdefault("_maps", set()):
                continue  # the same map from both lists
            d = days[k]
            d.setdefault("_maps", set()).add(m["stage"])
            last[k] = m["time"]
            d["games"] += 1
            d["done"] = d["done"] and m["done"]
            d["time"] = min(d["time"], m["time"])
            continue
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
    for d in out:
        d.pop("_maps", None)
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


def read_title(t, aliases, today, quick, old_matches):
    """Everything one title needs from Liquipedia, so a failure leaves nothing half added."""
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
    if t["id"] == "valorant":
        try:
            ids = vlr.indian_teams()
            save("vlr-teams.json", {name: tid for tid, name in sorted(ids.items())})
            for name in ids.values():
                if wiki.key(name) not in known:
                    s = {"org": slug(name, aliases), "name": name, "page": "", "url": "", "created": "",
                         "disbanded": "", "links": {}}
                    found.append(s)
                    known[wiki.key(name)] = s
        except Exception as e:
            log("vlr teams skipped:", e)
    team_keys = {k: s["org"] for k, s in known.items()}
    kept = []
    for r in rows:
        if team_keys.get(wiki.key(r["from"])) or team_keys.get(wiki.key(r["to"])) or \
                any(p["flag"] in ("in", "india") for p in r["players"]):
            kept.append(dict(r, from_org=team_keys.get(wiki.key(r["from"]), ""),
                             to_org=team_keys.get(wiki.key(r["to"]), "")))
    for s in found:
        people = now.get(wiki.key(s["page"]), []) + (now.get(wiki.key(s["name"]), []) if wiki.key(s["name"]) != wiki.key(s["page"]) else [])
        s["roster"] = sorted(people, key=lambda p: (bool(p["role"]), p["name"].lower()))
    if not quick:  # battle royale titles too, their lobbies come back as one row per stage and day
        ms = matches(t, team_keys, sorted({s["page"] or s["name"] for s in found if not s["disbanded"]}))
    else:
        ms = [m for m in old_matches if m["game"] == t["id"]]
    return found, team_keys, kept, recent_moves(rows, today, team_keys), events(t, today, {wiki.key(s["page"] or s["name"]): s["org"] for s in found}), ms


def with_panda(rows, orgs):
    """PandaScore's fixtures and live scores on top of Liquipedia's; Liquipedia alone if it fails."""
    try:
        got = panda.matches(orgs, dt.datetime.now(dt.timezone.utc).date())
        if got:
            log("pandascore", len(got))
        return panda.merge(rows, got)
    except Exception as e:
        log("pandascore skipped:", e)
        return rows


def with_vlr(rows, orgs):
    """Valorant from VLR on top: its results come with maps, its fixtures and live scores land first."""
    keys = {}
    for o in orgs:
        for s in o["teams"]:
            for k in (s["name"], s.get("page") or ""):
                if k and (s["game"] == "valorant" or vlr.norm(k) not in keys):
                    keys[vlr.norm(k)] = o["slug"]
    key = lambda n: keys.get(vlr.norm(n), "")
    try:
        got, _ = vlr.rows(orgs, key)
        log("vlr", len(got))
    except Exception as e:
        log("vlr skipped:", e)
        got = []
    # history and scorecards from our nightly VLR export
    got = valo.add(got, key)
    log("vlr with export", len(got))
    return vlr.merge(rows, got) if got else rows


def tidy(rows):
    """Only well-formed rows reach the site: a head-to-head needs its two teams, each match appears once."""
    out, seen = [], set()
    for m in sorted(rows, key=lambda m: m.get("source") != "vlr"):
        teams = m.get("teams")
        if not m.get("ffa") and not (isinstance(teams, list) and len(teams) == 2 and all(isinstance(t, dict) and t.get("name") for t in teams)):
            continue
        if m.get("vlr"):
            if m["vlr"] in seen:
                continue
            seen.add(m["vlr"])
        out.append(m)
    # the same match from two feeds (tags on one, full names on the other) shows once
    return wiki.collapse(out)


def feeds(rows, orgs):
    out = tidy(with_vlr(with_panda(tidy(rows), orgs), orgs))
    # between Liquipedia reads its row is gone, but the event name and link it gave a VLR match stay
    known = {m["vlr"]: m for m in load("matches.json", []) if m.get("vlr") and m.get("event_url")}
    for m in out:
        k = known.get(m.get("vlr"))
        if k and not m.get("event_url"):
            m["event"], m["event_url"] = k["event"], k["event_url"]
    return out


def live_matches():
    """Only the match feed, from the squads already on file; the live loop runs this between full updates."""
    orgs = load("orgs.json", [])
    out = []
    on_file = [m for m in load("matches.json", []) if m.get("source") not in ("pandascore", "vlr")]
    listed = load("events.json", [])
    state = changes.load()
    for t in TITLES:
        keys, names = {}, set()
        for o in orgs:
            for s in o["teams"]:
                if s["game"] != t["id"]:
                    continue
                for k in (s["name"], s.get("page") or ""):
                    if k:
                        keys[wiki.key(k)] = o["slug"]
                if not s.get("disbanded"):
                    names.add(s.get("page") or s["name"])
        if not names:
            continue
        mine = [m for m in on_file if m["game"] == t["id"]]
        go, why = changes.due(t, mine, changes.tracked(on_file, listed, t["id"]), state)
        log(t["id"], "read" if go else "kept", "-", why)
        if not go:
            out += mine
            continue
        try:
            got = matches(t, keys, sorted(names))
            state[t["id"]]["read"] = int(time.time())
        except Exception as e:  # keep what we had for this title
            log("matches failed", t["id"], e)
            old = [m for m in load("matches.json", []) if m.get("source") not in ("pandascore", "vlr")]
            if "429" in str(e) and not out:
                # Liquipedia is turning this machine away, PandaScore can still freshen what we have
                save("matches.json", feeds(old, orgs))
                changes.save(state)
                sys.exit(3)
            got = [m for m in old if m["game"] == t["id"]]
        log(t["id"], len(got))
        out += got
    out.sort(key=lambda m: m["time"])
    save("matches.json", feeds(out, orgs))
    changes.save(state)


def main():
    if "--matches" in sys.argv:
        return live_matches()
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
    old_matches = [m for m in load("matches.json", []) if m.get("source") not in ("pandascore", "vlr")]
    all_transfers, all_events, all_matches = keep(load("transfers.json", [])), keep(load("events.json", [])), keep(old_matches)
    squads = [dict(t, org=o["slug"]) for o in load("orgs.json", []) for t in o["teams"] if t["game"] not in done]

    keys_by_game, all_rows, failed = {}, [], set()
    old_squads = [dict(t, org=o["slug"]) for o in load("orgs.json", []) for t in o["teams"]]
    for t in run:
        log("--", t["name"])
        try:
            got = read_title(t, aliases, today, quick, old_matches)
        except Exception as e:
            # Liquipedia turned us away mid-run: this title keeps what it had and the rest carry on
            log("  kept old data for", t["id"], "-", e)
            failed.add(t["id"])
            mine = [s for s in old_squads if s["game"] == t["id"]]
            squads += mine
            keys = {}
            for sq in mine:
                for k in (sq["name"], sq.get("page") or ""):
                    if k:
                        keys[wiki.key(k)] = sq["org"]
            keys_by_game[t["id"]] = keys
            for name, rows in (("transfers.json", all_transfers), ("events.json", all_events), ("matches.json", all_matches)):
                rows += [r for r in load(name, []) if r["game"] == t["id"]]
            continue
        found, team_keys, rows, transfers, evs, ms = got
        keys_by_game[t["id"]] = team_keys
        all_rows += rows
        squads += [dict(sq, game=t["id"]) for sq in found]
        all_transfers += transfers
        all_events += evs
        all_matches += ms
        log("  teams", len(found))
    if run and failed == done:
        log("Liquipedia refused every title, nothing written")
        sys.exit(0)

    remap, joint_of = merges(squads, keys_by_game)
    moved = load("moved.json", {})
    moved.update(remap)
    live_slugs = {remap.get(s["org"], s["org"]) for s in squads}
    save("moved.json", {k: remap.get(v, v) for k, v in moved.items() if k != remap.get(v, v) and k not in live_slugs})
    for s in squads:
        if s["org"] in joint_of or s.get("joint_of") in joint_of:
            child = s["org"] if s["org"] in joint_of else s["joint_of"]
            s["joint"] = joint_of[child].get("tag") or joint_of[child]["name"]
            s["joint_of"] = child
    m = lambda s: remap.get(s, s) if s else s
    for s in squads:
        s["org"] = m(s["org"])
    for k in keys_by_game.values():
        for key in k:
            k[key] = m(k[key])
    for r in all_transfers + all_rows:
        r["from_org"], r["to_org"] = m(r.get("from_org", "")), m(r.get("to_org", ""))
    for x in all_matches:
        for t in x["teams"]:
            t["org"] = m(t.get("org", ""))
    # retired orgs (Revenant and XSpark now only play as RNTX) hand their live squads to the brand that replaced them
    with open(os.path.join(os.path.dirname(__file__), "groups.json"), encoding="utf-8") as f:
        retired = json.load(f).get("retired", {})
    handed = set()
    for s in squads:
        if s["org"] in retired and not s.get("disbanded"):
            handed.add((s["game"], s["org"]))
            s["org"] = retired[s["org"]]
    if handed:
        for game, k in keys_by_game.items():
            for key, v in k.items():
                if (game, v) in handed:
                    k[key] = retired[v]
        for r in all_transfers + all_rows:
            for side in ("from_org", "to_org"):
                if (r["game"], r.get(side)) in handed:
                    r[side] = retired[r[side]]
        for x in all_matches:
            for t in x["teams"]:
                if (x["game"], t.get("org")) in handed:
                    t["org"] = retired[t["org"]]

    orgs = {}
    for s in squads:
        o = orgs.setdefault(s["org"], {"slug": s["org"], "teams": []})
        o["teams"].append({k: v for k, v in s.items() if k not in ("org", "family")})
    with open(os.path.join(os.path.dirname(__file__), "groups.json"), encoding="utf-8") as f:
        leads = set(json.load(f).get("lead", []))
    for o in orgs.values():
        o["teams"] = dedupe(o["teams"])
        if o["slug"] in leads:
            # one squad per title under the brand; old parent squads only show where nothing replaced them
            best = {}
            for t in o["teams"]:
                score = (not t.get("disbanded"), bool(t.get("page")), len(t.get("roster", [])))
                if t["game"] not in best or score > best[t["game"]][0]:
                    best[t["game"]] = (score, t)
            o["teams"] = [t for _, t in best.values()]
    for child, info in joint_of.items():
        owners = [x for x in info["owners"] if x in orgs]
        for x in owners:
            orgs[x].setdefault("joint", []).append({"name": info["name"], "tag": info.get("tag", ""),
                                                   "with": [y for y in owners if y != x], "home": owners[0]})
    with open(os.path.join(os.path.dirname(__file__), "short.json"), encoding="utf-8") as f:
        short = json.load(f)
    order = [t["id"] for t in TITLES]
    for o in orgs.values():
        o["teams"].sort(key=lambda s: order.index(s["game"]) if s["game"] in order else 99)
        # the shortest name reads best across titles ("S8UL Esports" over "S8UL Esports BGMI")
        for s in o["teams"]:
            s["name"] = re.sub(r"\s*\([^)]*\bteam\)$", "", s["name"], flags=re.I)
        names = [s["name"] for s in o["teams"]]
        own = [n for n in names if slug(n, {}) == o["slug"]]
        o["name"] = min(own or names, key=len)
        o["active"] = any(not s["disbanded"] for s in o["teams"]) and o["slug"] not in retired
        if o["slug"] in retired:
            o["successor"] = retired[o["slug"]]
        o["short"] = short.get(o["slug"], "")
    try:
        logos(orgs)
    except Exception as e:
        log("logos stopped, keeping the ones on file:", e)
        logo_fields(orgs)
    for o in orgs.values():
        for s in o["teams"]:
            s.pop("logo_src", None)
            s.pop("dark_src", None)
        # titles it plays now; a disbanded org keeps the titles it used to play
        live = [s for s in o["teams"] if not s.get("disbanded")] if o["active"] else o["teams"]
        o["games"] = sorted({s["game"] for s in live}, key=lambda g: order.index(g) if g in order else 99)

    all_transfers.sort(key=lambda r: (r["date"], r["game"]), reverse=True)
    all_matches.sort(key=lambda m: m["time"])
    save("titles.json", [{"id": t["id"], "name": t["name"]} for t in TITLES])
    save("orgs.json", sorted(orgs.values(), key=lambda o: (not o["active"], -len(o["games"]), o["name"].lower())))
    save("transfers.json", all_transfers)
    save("events.json", all_events)
    save("matches.json", feeds(all_matches, list(orgs.values())))
    try:
        save("vlr-events.json", vlr.upcoming_events(load("vlr-teams.json", {})))
    except Exception as e:
        log("vlr events skipped:", e)

    if not quick and not only:
        # page copies are extras: if Liquipedia stops answering, the rest of the run still lands
        for step in (lambda: deep.tournaments(TITLES, all_events, all_matches, keys_by_game, today,
                                              int(os.environ.get("TOURNEY_BUDGET", "16"))),
                     lambda: deep.teams(TITLES, squads, int(os.environ.get("TEAM_BUDGET", "18")))):
            try:
                step()
            except Exception as e:
                log("page copies stopped:", e)
    # Mark squads whose full team copy exists so the site only asks for files it has
    for o in orgs.values():
        for t in o["teams"]:
            t["doc"] = bool(t.get("page")) and os.path.exists(
                os.path.join(deep.TEAMDIR, deep.fid(t["game"], t["page"]) + ".json"))
    save("orgs.json", sorted(orgs.values(), key=lambda o: (not o["active"], -len(o["games"]), o["name"].lower())))
    if not only:
        players(orgs, all_rows)
        stats(orgs, all_rows, today, failed)
    try:
        ratings.build(list(orgs.values()), lambda g, pg: deep.load(os.path.join(deep.TEAMDIR, deep.fid(g, pg) + ".json"), {}), today)
    except Exception as e:  # ratings are extra, the rest of the data still goes out
        log("ratings skipped:", e)


def merges(squads, keys_by_game):
    """Sister squads (Liquipedia's team tabs, groups.json) fold into one org; joint brands sit under their first owner,
    unless groups.json lists the brand as the lead (RNTX replaced Revenant and XSpark)."""
    with open(os.path.join(os.path.dirname(__file__), "groups.json"), encoding="utf-8") as f:
        groups = json.load(f)
    parent = {}

    def find(s):
        while parent.get(s, s) != s:
            s = parent[s]
        return s

    def join(a, b):
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[rb] = ra

    for child, p in groups.get("merge", {}).items():
        join(p, child)
    for s in squads:
        keys = keys_by_game.get(s["game"], {})
        for fam in s.get("family", []):
            other = keys.get(fam)
            # only sister squads that carry the parent's name ("global-academy" under "global");
            # collabs like "Orangutan x Elite" would chain unrelated orgs together
            if other and other != s["org"] and (other.startswith(s["org"] + "-") or s["org"].startswith(other + "-")) \
                    and "-x-" not in other and "-x-" not in s["org"] \
                    and not {other, s["org"]} & set(groups.get("retired", {})):
                join(s["org"], other)
    joint_of = {}
    for child, info in groups.get("joint", {}).items():
        names = [s["name"] for s in squads if s["org"] == child or s.get("joint_of") == child]
        joint_of[child] = dict(info, name=min(names, key=len) if names else child)
        join(info["owners"][0], child)
    # the member playing the most titles names the group
    titles = {}
    for s in squads:
        titles.setdefault(s["org"], set()).add(s["game"])
    sets = {}
    for slug in titles:
        sets.setdefault(find(slug), []).append(slug)
    remap = {}
    for members in sets.values():
        if len(members) < 2:
            continue
        # a brand that replaced its parents (RNTX over Revenant and XSpark) leads, then joint owners
        owners = groups.get("lead", []) + [o for c in joint_of.values() for o in c["owners"][:1]]
        best = next((x for x in owners if x in members), None) or \
            max(members, key=lambda x: (len(titles[x]), -len(x)))
        for x in members:
            if x != best:
                remap[x] = best
    return remap, joint_of


def dedupe(teams):
    """One squad per title and name: the live one with a roster beats an old page."""
    keep = {}
    for t in teams:
        k = (t["game"], t.get("joint") or re.sub(r"[^a-z0-9]", "", t["name"].lower().replace("esports", "")))
        old = keep.get(k)
        score = (not t.get("disbanded"), len(t.get("roster", [])), bool(t.get("page")))
        if old is None or score > old[0]:
            keep[k] = (score, t)
    out = [t for _, t in keep.values()]
    # a squad known only from match lists ("GODL") is the same team as the org's real page in that title
    paged = {t["game"] for t in out if t.get("page") and not t.get("disbanded")}
    return [t for t in out if t.get("page") or t["game"] not in paged]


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


def stats(orgs, rows, today, failed=()):
    """Numbers behind the charts, kept per month so the page can filter by period."""
    months = []
    d = today.replace(day=1)
    for _ in range(24):
        months.append(d.strftime("%Y-%m"))
        d = (d - dt.timedelta(days=1)).replace(day=1)
    months.reverse()
    first = months[0]
    by_month = {mo: {} for mo in months}
    flow = {}
    for r in rows:
        mo = r["date"][:7]
        if mo < first:
            continue
        if mo in by_month:
            by_month[mo][r["game"]] = by_month[mo].get(r["game"], 0) + len(r["players"])
        for side, idx in (("to_org", 0), ("from_org", 1)):
            other = r["from_org"] if side == "to_org" else r["to_org"]
            if r[side] and r[side] != other:
                cell = flow.setdefault(r[side], {}).setdefault(r["game"], {}).setdefault(mo, [0, 0])
                cell[idx] += len(r["players"])
    prize, podiums = {}, {}
    done = set()
    finishes = []
    for o in orgs.values():
        for s in o["teams"]:
            if not s.get("page"):
                continue
            doc = deep.load(os.path.join(deep.TEAMDIR, deep.fid(s["game"], s["page"]) + ".json"), {})
            for res in doc.get("results", []):
                if re.match(r"\d{4}-\d\d", res.get("date", "")):
                    finishes.append((o["slug"], s["game"], res))
                    done.add((o["slug"], wiki.key(res.get("event", ""))))
    # our own tournament copies add finishes Liquipedia's team pages haven't caught up with yet
    for res in load("results.json", []):
        if (res["org"], wiki.key(res["event"])) not in done and res["org"] in orgs:
            finishes.append((res["org"], res["game"], res))
    for slug, game, res in finishes:
        mo = res["date"][:7]
        if mo < first:
            continue
        usd = re.sub(r"[^0-9.]", "", res.get("prize", "").split("₹")[0])
        if usd:
            g = prize.setdefault(slug, {}).setdefault(game, {})
            g[mo] = round(g.get(mo, 0) + float(usd), 2)
        place = re.match(r"(\d+)", res.get("place", ""))
        if place and int(place.group(1)) <= 3:
            g = podiums.setdefault(slug, {}).setdefault(game, {})
            g[mo] = g.get(mo, 0) + 1
    # titles Liquipedia refused this run keep last run's transfer counts
    old = load("stats.json", {})
    for game in failed:
        for mo, games in old.get("moves_by_month", {}).items():
            if mo in by_month and game in games:
                by_month[mo][game] = games[game]
        for org, games in old.get("flow", {}).items():
            if game in games:
                flow.setdefault(org, {})[game] = games[game]
    # wins and losses per org, title and month, and matches played per title, so the stats page
    # doesn't have to pull the whole match list
    record, played = {}, {}
    for m in load("matches.json", []):
        if not m.get("done") or m.get("ffa") or len(m.get("teams") or []) != 2:
            continue
        mo = dt.datetime.fromtimestamp(m["time"] + 19800, dt.timezone.utc).strftime("%Y-%m")
        if mo < first:
            continue
        played.setdefault(m["game"], {})[mo] = played.get(m["game"], {}).get(mo, 0) + 1
        a, b = m["teams"]
        if not (a.get("won") or b.get("won")) or (a.get("org") and a.get("org") == b.get("org")):
            continue
        for t in (a, b):
            if t.get("org"):
                wl = record.setdefault(t["org"], {}).setdefault(m["game"], {}).setdefault(mo, [0, 0])
                wl[0 if t.get("won") else 1] += 1
    save("stats.json", {"months": months, "moves_by_month": by_month, "flow": flow,
                        "prize": prize, "podiums": podiums, "record": record, "played": played})


if __name__ == "__main__":
    main()
